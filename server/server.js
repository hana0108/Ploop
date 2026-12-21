'use strict';

const { randomUUID } = require('node:crypto');
const { WebSocket, WebSocketServer } = require('ws');

const HOST = '0.0.0.0';
const PORT = 3000;
const MAX_FRAME_BYTES = 16 * 1024;
const MAX_ID_BYTES = 128;
const MAX_NAME_BYTES = 256;
const MAX_MESSAGE_BYTES = 8 * 1024;
const HEARTBEAT_INTERVAL_MS = 30_000;

function createPloopServer(options = {}) {
  const host = options.host || HOST;
  const port = options.port === undefined ? PORT : options.port;
  const logger = options.logger || console;
  const clientsById = new Map();
  const aliveSockets = new WeakMap();

  const server = new WebSocketServer({
    host,
    port,
    maxPayload: MAX_FRAME_BYTES,
    perMessageDeflate: false,
  });

  function send(client, payload) {
    if (!client || client.socket.readyState !== WebSocket.OPEN) {
      return false;
    }

    try {
      client.socket.send(JSON.stringify(payload), (error) => {
        if (error) {
          logger.error(`[ws] Error enviando datos al dispositivo ${client.id || '(sin registrar)'}.`, error);
          client.socket.terminate();
        }
      });
      return true;
    } catch (error) {
      logger.error(`[ws] Error serializando o enviando datos al dispositivo ${client.id || '(sin registrar)'}.`, error);
      client.socket.terminate();
      return false;
    }
  }

  function sendError(client, code, message) {
    send(client, { type: 'error', code, message });
  }

  function getDevicesFor(client) {
    return [...clientsById.values()]
      .filter((peer) => peer !== client)
      .map((peer) => ({
        id: peer.id,
        name: peer.name,
        available: peer.sessionId === null,
      }));
  }

  function sendDevices(client) {
    if (client.id === null) {
      sendError(client, 'not_registered', 'Registra este dispositivo antes de solicitar la lista.');
      return;
    }

    send(client, { type: 'devices', devices: getDevicesFor(client) });
  }

  function broadcastDevices() {
    for (const client of clientsById.values()) {
      sendDevices(client);
    }
  }

  function cleanupClient(client, code, reason) {
    if (client.cleanedUp) {
      return;
    }
    client.cleanedUp = true;

    if (client.id !== null && clientsById.get(client.id) === client) {
      clientsById.delete(client.id);
    }

    if (client.sessionId !== null) {
      const peer = clientsById.get(client.sessionPeerId);
      const sessionId = client.sessionId;

      if (peer && peer.sessionId === sessionId) {
        peer.sessionId = null;
        peer.sessionPeerId = null;
        peer.pendingMessageAcks.clear();
        send(peer, {
          type: 'disconnected',
          peer: { id: client.id, name: client.name },
          sessionId,
          reason: 'peer-disconnected',
        });
      }

      client.sessionId = null;
      client.sessionPeerId = null;
    }
    client.pendingMessageAcks.clear();

    logger.info(
      `[ws] Dispositivo ${client.id || '(sin registrar)'} desconectado ` +
      `(code=${code}, reason=${reason || 'sin motivo'}).`,
    );

    if (client.id !== null) {
      broadcastDevices();
    }
  }

  function register(client, payload) {
    if (client.id !== null) {
      sendError(client, 'already_registered', 'Este WebSocket ya tiene un dispositivo registrado.');
      return;
    }

    const id = typeof payload.id === 'string' ? payload.id.trim() : '';
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';

    if (
      id.length === 0 ||
      Buffer.byteLength(id, 'utf8') > MAX_ID_BYTES ||
      /[\u0000-\u001f\u007f]/u.test(id)
    ) {
      sendError(client, 'invalid_id', `El ID debe tener entre 1 y ${MAX_ID_BYTES} bytes y no contener caracteres de control.`);
      return;
    }

    if (
      name.length === 0 ||
      Buffer.byteLength(name, 'utf8') > MAX_NAME_BYTES ||
      /[\u0000-\u001f\u007f]/u.test(name)
    ) {
      sendError(client, 'invalid_name', `El nombre debe tener entre 1 y ${MAX_NAME_BYTES} bytes y no contener caracteres de control.`);
      return;
    }

    if (clientsById.has(id)) {
      sendError(client, 'duplicate_id', 'Ya hay un dispositivo conectado con ese ID.');
      client.socket.close(1008, 'ID duplicado');
      return;
    }

    client.id = id;
    client.name = name;
    clientsById.set(id, client);

    if (!send(client, { type: 'registered', id, name })) {
      client.socket.terminate();
      return;
    }

    logger.info(`[ws] Dispositivo registrado: ${id} (${name}).`);
    broadcastDevices();
  }

  function connectToPeer(client, payload) {
    if (client.id === null) {
      sendError(client, 'not_registered', 'Registra este dispositivo antes de solicitar una sesión.');
      return;
    }

    const peerId = typeof payload.peerId === 'string' ? payload.peerId.trim() : '';
    if (peerId.length === 0 || Buffer.byteLength(peerId, 'utf8') > MAX_ID_BYTES) {
      sendError(client, 'invalid_peer_id', 'Indica un peerId válido.');
      return;
    }

    if (peerId === client.id) {
      sendError(client, 'self_connection', 'No puedes establecer una sesión contigo mismo.');
      return;
    }

    const peer = clientsById.get(peerId);
    if (!peer || peer.socket.readyState !== WebSocket.OPEN) {
      sendError(client, 'peer_not_found', 'El dispositivo solicitado no está conectado al servidor.');
      return;
    }

    if (client.sessionId !== null) {
      if (
        client.sessionPeerId === peer.id &&
        peer.sessionId === client.sessionId &&
        peer.sessionPeerId === client.id
      ) {
        send(client, {
          type: 'session',
          sessionId: client.sessionId,
          peer: { id: peer.id, name: peer.name },
        });
        return;
      }

      sendError(client, 'already_in_session', 'Este dispositivo ya tiene una sesión activa.');
      return;
    }

    if (peer.sessionId !== null) {
      sendError(client, 'peer_busy', 'El dispositivo solicitado ya tiene una sesión activa.');
      return;
    }

    const sessionId = randomUUID();
    client.sessionId = sessionId;
    client.sessionPeerId = peer.id;
    peer.sessionId = sessionId;
    peer.sessionPeerId = client.id;

    send(client, {
      type: 'session',
      sessionId,
      peer: { id: peer.id, name: peer.name },
    });
    send(peer, {
      type: 'session',
      sessionId,
      peer: { id: client.id, name: client.name },
    });

    logger.info(`[ws] Sesión ${sessionId} creada entre ${client.id} y ${peer.id}.`);
    broadcastDevices();
  }

  function relayMessage(client, payload) {
    if (client.id === null) {
      sendError(client, 'not_registered', 'Registra este dispositivo antes de enviar mensajes.');
      return;
    }

    if (client.sessionId === null) {
      sendError(client, 'no_active_session', 'No hay una sesión activa para este dispositivo.');
      return;
    }

    if (typeof payload.text !== 'string' || payload.text.trim().length === 0) {
      sendError(client, 'invalid_message', 'El texto del mensaje debe ser una cadena no vacía.');
      return;
    }

    if (Buffer.byteLength(payload.text, 'utf8') > MAX_MESSAGE_BYTES) {
      sendError(client, 'message_too_large', `El mensaje supera el límite de ${MAX_MESSAGE_BYTES} bytes.`);
      return;
    }

    const peer = clientsById.get(client.sessionPeerId);
    if (
      !peer ||
      peer.sessionId !== client.sessionId ||
      peer.sessionPeerId !== client.id ||
      peer.socket.readyState !== WebSocket.OPEN
    ) {
      sendError(client, 'peer_disconnected', 'El otro dispositivo ya no está conectado.');
      if (peer) {
        peer.socket.terminate();
      }
      return;
    }

    const messageId = randomUUID();
    peer.pendingMessageAcks.set(messageId, {
      senderId: client.id,
      sessionId: client.sessionId,
    });

    if (!send(client, { type: 'message-queued', messageId })) {
      peer.pendingMessageAcks.delete(messageId);
      return;
    }

    const forwarded = send(peer, {
      type: 'message',
      sessionId: client.sessionId,
      messageId,
      from: { id: client.id, name: client.name },
      text: payload.text,
      sentAt: new Date().toISOString(),
    });

    if (!forwarded) {
      peer.pendingMessageAcks.delete(messageId);
      sendError(client, 'peer_unavailable', 'No se pudo entregar el mensaje porque el otro dispositivo no está disponible.');
      return;
    }

    logger.info(`[ws] Mensaje encolado de ${client.id} para ${peer.id} (${messageId}).`);
  }

  function acknowledgeMessage(client, payload) {
    const messageId = typeof payload.messageId === 'string' ? payload.messageId : '';
    const pending = client.pendingMessageAcks.get(messageId);
    if (!pending || pending.sessionId !== client.sessionId) {
      sendError(client, 'invalid_message_ack', 'No se encontró un mensaje pendiente para confirmar.');
      return;
    }

    client.pendingMessageAcks.delete(messageId);
    const sender = clientsById.get(pending.senderId);
    if (
      !sender ||
      sender.sessionId !== pending.sessionId ||
      sender.sessionPeerId !== client.id
    ) {
      return;
    }

    send(sender, { type: 'message-delivered', messageId });
    logger.info(`[ws] Mensaje confirmado por ${client.id} para ${pending.senderId} (${messageId}).`);
  }

  function handleMessage(client, data, isBinary) {
    if (isBinary) {
      sendError(client, 'binary_not_supported', 'Solo se aceptan mensajes JSON de texto.');
      return;
    }

    let payload;
    try {
      payload = JSON.parse(data.toString('utf8'));
    } catch {
      sendError(client, 'invalid_json', 'El contenido recibido no es JSON válido.');
      return;
    }

    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.type !== 'string') {
      sendError(client, 'invalid_payload', 'Cada mensaje debe ser un objeto JSON con un campo type.');
      return;
    }

    switch (payload.type) {
      case 'register':
        register(client, payload);
        break;
      case 'devices':
        sendDevices(client);
        break;
      case 'connect':
        connectToPeer(client, payload);
        break;
      case 'message':
        relayMessage(client, payload);
        break;
      case 'message-ack':
        acknowledgeMessage(client, payload);
        break;
      default:
        sendError(client, 'unsupported_type', 'Tipo de mensaje no admitido.');
    }
  }

  server.on('connection', (socket) => {
    logger.info('[ws] Nueva conexión WebSocket recibida.');

    const client = {
      socket,
      id: null,
      name: null,
      sessionId: null,
      sessionPeerId: null,
      pendingMessageAcks: new Map(),
      cleanedUp: false,
    };

    aliveSockets.set(socket, true);
    socket.on('pong', () => {
      aliveSockets.set(socket, true);
    });

    socket.on('message', (data, isBinary) => {
      handleMessage(client, data, isBinary);
    });

    socket.on('error', (error) => {
      logger.error(`[ws] Error en conexión ${client.id || '(sin registrar)'}.`, error);
    });

    socket.on('close', (code, reason) => {
      cleanupClient(client, code, reason.toString('utf8'));
    });
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      logger.error(`[ws] El puerto ${port} ya está ocupado.`, error);
    } else {
      logger.error('[ws] Error del servidor WebSocket.', error);
    }
  });

  server.on('listening', () => {
    logger.info(`[ws] Servidor escuchando en ws://${host}:${port}.`);
  });

  const heartbeat = setInterval(() => {
    for (const socket of server.clients) {
      if (socket.readyState !== WebSocket.OPEN) {
        continue;
      }

      if (aliveSockets.get(socket) === false) {
        socket.terminate();
        continue;
      }

      aliveSockets.set(socket, false);
      socket.ping();
    }
  }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();

  server.on('close', () => {
    clearInterval(heartbeat);
  });

  return server;
}

if (require.main === module) {
  const server = createPloopServer();
  server.once('error', () => {
    process.exitCode = 1;
  });
}

module.exports = { createPloopServer };
