import { inject, Injectable, InjectionToken, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject } from 'rxjs';
import { PloopDevice, PloopMessage, TransportStatus } from '../models/ploop.models';
import { StorageService } from './storage.service';
import { PloopTransport } from './transport.interface';

function resolvePloopServerUrl(): string {
  if (typeof window === 'undefined') {
    return 'ws://127.0.0.1:3000';
  }

  const hostname = window.location.hostname.trim();
  if (hostname && hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    return `ws://${hostname}:3000`;
  }

  return 'ws://127.0.0.1:3000';
}

export const PLOOP_SERVER_URL = resolvePloopServerUrl();

export type WebSocketFactory = (url: string) => WebSocket;

export const PLOOP_WEBSOCKET_FACTORY = new InjectionToken<WebSocketFactory>(
  'PLOOP_WEBSOCKET_FACTORY',
  {
    providedIn: 'root',
    factory: () => (url: string) => new WebSocket(url),
  },
);

interface ServerPeer {
  id: string;
  name: string;
  available?: boolean;
}

interface PendingConnection {
  peerId: string;
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

interface PendingSend {
  messageId: string | null;
  resolve: () => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Injectable({ providedIn: 'root' })
export class WebSocketTransport implements PloopTransport, OnDestroy {
  readonly kind = 'local-wifi' as const;

  private readonly devicesState = new BehaviorSubject<PloopDevice[]>([]);
  private readonly connectedState = new BehaviorSubject(false);
  private readonly connectedDeviceState = new BehaviorSubject<PloopDevice | null>(null);
  private readonly errorsState = new BehaviorSubject<string | null>(null);
  private readonly receivedMessagesState = new Subject<PloopMessage>();

  readonly devices$ = this.devicesState.asObservable();
  readonly connected$ = this.connectedState.asObservable();
  readonly connectedDevice$ = this.connectedDeviceState.asObservable();
  readonly errors$ = this.errorsState.asObservable();
  readonly receivedMessages$ = this.receivedMessagesState.asObservable();

  private socket: WebSocket | null = null;
  private registered = false;
  private discovering = false;
  private shouldReconnect = false;
  private reconnectDelayMs = 1_000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private registrationPromise: Promise<void> | null = null;
  private registrationResolve: (() => void) | null = null;
  private registrationReject: ((error: Error) => void) | null = null;
  private registrationTimeout: ReturnType<typeof setTimeout> | null = null;
  private expectedDeviceId: string | null = null;
  private activeSessionId: string | null = null;
  private pendingConnection: PendingConnection | null = null;
  private pendingSend: PendingSend | null = null;
  private preferredPeerId: string | null = null;
  private recoveringSession = false;
  private resumingSession = false;
  private lastResumeCheckAt = 0;

  private readonly storage = inject(StorageService);
  private readonly createSocket = inject(PLOOP_WEBSOCKET_FACTORY);
  private readonly visibilityHandler = () => this.resumePreferredSession();

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
      window.addEventListener('pageshow', this.visibilityHandler);
    }
  }

  ngOnDestroy(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.visibilityHandler);
      window.removeEventListener('pageshow', this.visibilityHandler);
    }
    this.clearReconnectTimer();
  }

  async getStatus(): Promise<TransportStatus> {
    const connectedDevice = this.connectedDeviceState.value;
    return {
      discovery: this.discovering ? 'discovering' : 'idle',
      connected: this.connectedState.value,
      deviceName: connectedDevice?.name ?? null,
      detail: connectedDevice
        ? `Sesión local activa con ${connectedDevice.name}.`
        : this.registered
          ? 'Conectado al servidor local; no hay una sesión activa.'
          : `Servidor WebSocket configurado en ${PLOOP_SERVER_URL}.`,
      error: this.errorsState.value,
    };
  }

  async startDiscovery(): Promise<void> {
    this.requireProfile();
    const wasRegistered = this.isSocketRegistered();
    this.discovering = true;
    this.shouldReconnect = true;
    this.clearReconnectTimer();
    this.devicesState.next([]);
    this.errorsState.next(null);

    try {
      await this.ensureRegistered();
      if (wasRegistered) {
        this.sendEnvelope({ type: 'devices' });
      }
    } catch (error) {
      const message = this.getErrorMessage(error);
      this.errorsState.next(message);
      throw error;
    }
  }

  async stopDiscovery(): Promise<void> {
    this.discovering = false;
    this.devicesState.next([]);

    if (!this.connectedState.value && !this.pendingConnection) {
      await this.disconnect();
    }
  }

  async authorizePeer(peerId: string): Promise<void> {
    const peer = this.devicesState.value.find(device => device.id === peerId);
    if (!peer || peer.state !== 'found') {
      throw new Error('El dispositivo ya no está disponible en la lista local.');
    }
  }

  async connect(peerId: string): Promise<void> {
    if (this.connectedState.value) {
      const currentPeer = this.connectedDeviceState.value;
      if (currentPeer?.id === peerId) return;
      throw new Error('Ya existe una sesión con otro dispositivo.');
    }

    const pendingConnection = this.getPendingConnectionPromise(peerId);
    if (pendingConnection) return pendingConnection;

    this.requireProfile();
    this.preferredPeerId = peerId;
    this.storage.saveLastPeerId(peerId);
    this.discovering = false;
    this.shouldReconnect = true;
    this.clearReconnectTimer();
    this.devicesState.next([]);
    this.errorsState.next(null);
    await this.ensureRegistered();

    if (this.connectedState.value) {
      const currentPeer = this.connectedDeviceState.value;
      if (currentPeer?.id === peerId) return;
      throw new Error('Ya existe una sesión con otro dispositivo.');
    }

    const activePendingConnection = this.getPendingConnectionPromise(peerId);
    if (activePendingConnection) return activePendingConnection;

    let resolveConnection!: () => void;
    let rejectConnection!: (error: Error) => void;
    const promise = new Promise<void>((resolve, reject) => {
      resolveConnection = resolve;
      rejectConnection = reject;
    });
    const timeoutHandle = setTimeout(() => {
      const pending = this.pendingConnection;
      if (!pending || pending.promise !== promise) return;

      this.pendingConnection = null;
      const error = new Error('No se recibió confirmación de sesión del servidor.');
      this.errorsState.next(error.message);
      rejectConnection(error);
      void this.disconnect();
    }, 15_000);

    this.pendingConnection = {
      peerId,
      promise,
      resolve: resolveConnection,
      reject: rejectConnection,
      timeout: timeoutHandle,
    };

    try {
      this.sendEnvelope({ type: 'connect', peerId });
    } catch (error) {
      this.rejectPendingConnection(error);
    }

    return promise;
  }

  async disconnect(): Promise<void> {
    this.shouldReconnect = false;
    this.discovering = false;
    this.clearReconnectTimer();
    this.devicesState.next([]);
    this.connectedState.next(false);
    this.connectedDeviceState.next(null);
    this.activeSessionId = null;
    this.preferredPeerId = null;
    this.recoveringSession = false;
    this.resumingSession = false;
    this.storage.clearLastPeerId();
    this.rejectPendingConnection(new Error('La conexión se cerró localmente.'));
    this.rejectPendingSend(new Error('La conexión se cerró antes de confirmar el mensaje.'));
    this.settleRegistration(new Error('La conexión se cerró localmente.'));

    const socket = this.socket;
    if (!socket) {
      this.registered = false;
      return;
    }

    this.registered = false;
    if (socket.readyState === WebSocket.CLOSED) {
      if (this.socket === socket) this.socket = null;
      return;
    }

    await new Promise<void>(resolve => {
      const onClose = () => resolve();
      socket.addEventListener('close', onClose, { once: true });
      try {
        socket.close(1000, 'Ploop disconnect');
      } catch (error) {
        socket.removeEventListener('close', onClose);
        this.errorsState.next(this.getErrorMessage(error));
        resolve();
      }
    });
  }

  private beginSessionRecovery(peerId = this.preferredPeerId): void {
    if (!peerId) return;

    this.preferredPeerId = peerId;
    this.storage.saveLastPeerId(peerId);
    this.activeSessionId = null;
    this.connectedState.next(false);
    this.connectedDeviceState.next(null);
    this.recoveringSession = true;
    this.resumingSession = false;
    this.discovering = true;
    this.shouldReconnect = true;
    this.devicesState.next([]);

    if (!this.isSocketRegistered()) return;
    try {
      this.sendEnvelope({ type: 'devices' });
    } catch (error) {
      this.errorsState.next(this.getErrorMessage(error));
    }
  }

  private resumePreferredSession(): void {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const now = Date.now();
    if (now - this.lastResumeCheckAt < 1_000) return;
    this.lastResumeCheckAt = now;

    const peerId = this.preferredPeerId ?? this.storage.getLastPeerId();
    if (!peerId) return;
    this.preferredPeerId = peerId;
    this.shouldReconnect = true;

    if (this.connectedState.value && this.isSocketRegistered()) {
      try {
        this.sendEnvelope({ type: 'connect', peerId });
      } catch (error) {
        this.errorsState.next(this.getErrorMessage(error));
      }
      return;
    }

    this.beginSessionRecovery(peerId);
    if (this.isSocketRegistered()) return;
    void this.ensureRegistered().catch(error => {
      this.errorsState.next(this.getErrorMessage(error));
      this.scheduleReconnect();
    });
  }

  async sendMessage(text: string): Promise<void> {
    if (!this.connectedState.value || !this.activeSessionId) {
      throw new Error('No hay una sesión local activa.');
    }

    if (!text.trim()) {
      throw new Error('El mensaje no puede estar vacío.');
    }

    if (this.pendingSend) throw new Error('Espera a que se confirme el mensaje anterior.');

    return new Promise<void>((resolve, reject) => {
      const pending: PendingSend = {
        messageId: null,
        resolve,
        reject,
        timeout: setTimeout(() => {
          if (this.pendingSend === pending) {
            this.rejectPendingSend(new Error('El otro dispositivo no confirmó la recepción del mensaje.'));
          }
        }, 15_000),
      };
      this.pendingSend = pending;

      try {
        this.sendEnvelope({ type: 'message', text });
      } catch (error) {
        this.rejectPendingSend(new Error(this.getErrorMessage(error)));
      }
    });
  }

  private isSocketRegistered(): boolean {
    return this.registered && this.socket?.readyState === WebSocket.OPEN;
  }

  private getPendingConnectionPromise(peerId: string): Promise<void> | null {
    const pending = this.pendingConnection;
    if (!pending) return null;
    if (pending.peerId === peerId) return pending.promise;
    throw new Error('Ya hay otra solicitud de conexión en curso.');
  }

  private requireProfile() {
    const profile = this.storage.getProfile();
    if (!profile || !profile.name.trim()) {
      const error = new Error('Configura tu perfil local antes de conectarte.');
      this.errorsState.next(error.message);
      throw error;
    }
    return profile;
  }

  private async ensureRegistered(): Promise<void> {
    if (this.isSocketRegistered()) return;
    if (this.registrationPromise) return this.registrationPromise;

    const currentSocket = this.socket;
    if (currentSocket && currentSocket.readyState !== WebSocket.CLOSED) {
      await new Promise<void>(resolve => {
        currentSocket.addEventListener('close', () => resolve(), { once: true });
      });
      return this.ensureRegistered();
    }

    const profile = this.requireProfile();
    let socket: WebSocket;
    try {
      socket = this.createSocket(PLOOP_SERVER_URL);
    } catch (error) {
      throw new Error(`No se pudo crear el WebSocket: ${this.getErrorMessage(error)}`);
    }

    this.socket = socket;
    this.registered = false;
    this.expectedDeviceId = profile.deviceId;

    const registrationPromise = new Promise<void>((resolve, reject) => {
      this.registrationResolve = resolve;
      this.registrationReject = reject;
    });
    this.registrationPromise = registrationPromise;
    this.registrationTimeout = setTimeout(() => {
      if (this.socket !== socket || !this.registrationPromise) return;
      const error = new Error('Tiempo agotado esperando el registro en el servidor local.');
      this.settleRegistration(error);
      socket.close();
    }, 10_000);

    socket.onopen = () => {
      if (this.socket !== socket) return;
      try {
        socket.send(JSON.stringify({
          type: 'register',
          id: profile.deviceId,
          name: profile.name,
        }));
      } catch (error) {
        this.settleRegistration(new Error(`No se pudo registrar el dispositivo: ${this.getErrorMessage(error)}`));
        socket.close();
      }
    };
    socket.onmessage = event => this.handleSocketMessage(socket, event.data);
    socket.onerror = () => {
      if (this.socket !== socket) return;
      const error = new Error(`No se pudo conectar con ${PLOOP_SERVER_URL}.`);
      this.errorsState.next(error.message);
      if (this.registrationPromise) this.settleRegistration(error);
    };
    socket.onclose = event => this.handleSocketClose(socket, event);

    return registrationPromise;
  }

  private handleSocketMessage(socket: WebSocket, data: unknown): void {
    if (socket !== this.socket) return;
    if (typeof data !== 'string') {
      this.errorsState.next('El servidor envió un mensaje WebSocket que no es texto.');
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(data);
    } catch {
      this.errorsState.next('El servidor envió un mensaje JSON inválido.');
      return;
    }

    if (!isRecord(payload) || typeof payload['type'] !== 'string') {
      this.errorsState.next('El servidor envió un evento con formato inválido.');
      return;
    }

    switch (payload['type']) {
      case 'registered':
        this.handleRegistered(payload);
        break;
      case 'devices':
        this.handleDevices(payload['devices']);
        break;
      case 'session':
        this.handleSession(payload);
        break;
      case 'message':
        this.handleIncomingMessage(payload);
        break;
      case 'message-queued':
        this.handleMessageQueued(payload);
        break;
      case 'message-delivered':
        this.handleMessageDelivered(payload);
        break;
      case 'disconnected':
        this.handlePeerDisconnected(payload);
        break;
      case 'error':
        this.handleServerError(payload);
        break;
      default:
        this.errorsState.next(`Evento del servidor no reconocido: ${payload['type']}.`);
    }
  }

  private handleRegistered(payload: Record<string, unknown>): void {
    if (typeof payload['id'] !== 'string' || payload['id'] !== this.expectedDeviceId) {
      const error = new Error('El servidor confirmó un ID de dispositivo distinto al perfil local.');
      this.errorsState.next(error.message);
      this.settleRegistration(error);
      this.socket?.close(1008, 'Registered ID mismatch');
      return;
    }

    this.registered = true;
    this.reconnectDelayMs = 1_000;
    this.errorsState.next(null);
    this.settleRegistration();

    if (this.discovering) this.sendEnvelope({ type: 'devices' });
  }

  private handleDevices(value: unknown): void {
    if (!this.discovering) return;
    if (!Array.isArray(value)) {
      this.errorsState.next('La lista de dispositivos recibida del servidor no es válida.');
      return;
    }

    const devices = value
      .filter((peer): peer is Record<string, unknown> => isRecord(peer))
      .filter((peer): peer is ServerPeer & Record<string, unknown> =>
        typeof peer['id'] === 'string' &&
        typeof peer['name'] === 'string' &&
        peer['available'] === true,
      )
      .map((peer): PloopDevice => ({
        id: peer.id,
        name: peer.name,
        state: 'found',
      }));

    this.devicesState.next(devices);
    this.tryResumeSession(devices);
  }

  private handleSession(payload: Record<string, unknown>): void {
    if (
      typeof payload['sessionId'] !== 'string' ||
      !isRecord(payload['peer']) ||
      typeof payload['peer']['id'] !== 'string' ||
      typeof payload['peer']['name'] !== 'string'
    ) {
      this.errorsState.next('El evento de sesión recibido del servidor no es válido.');
      return;
    }

    const peer: PloopDevice = {
      id: payload['peer']['id'],
      name: payload['peer']['name'],
      state: 'connected',
    };
    this.activeSessionId = payload['sessionId'];
    this.preferredPeerId = peer.id;
    this.storage.saveLastPeerId(peer.id);
    this.recoveringSession = false;
    this.resumingSession = false;
    this.discovering = false;
    this.devicesState.next([]);
    this.shouldReconnect = true;
    this.connectedDeviceState.next(peer);
    this.connectedState.next(true);
    this.errorsState.next(null);

    if (this.pendingConnection) {
      if (this.pendingConnection.peerId === peer.id) {
        this.resolvePendingConnection();
      } else {
        this.rejectPendingConnection(new Error(`Se recibió una sesión inesperada con ${peer.name}.`));
      }
    }
  }

  private handleIncomingMessage(payload: Record<string, unknown>): void {
    const from = payload['from'];
    if (
      typeof payload['sessionId'] !== 'string' ||
      payload['sessionId'] !== this.activeSessionId ||
      typeof payload['messageId'] !== 'string' ||
      typeof payload['text'] !== 'string' ||
      typeof payload['sentAt'] !== 'string' ||
      !isRecord(from) ||
      typeof from['id'] !== 'string' ||
      typeof from['name'] !== 'string'
    ) {
      this.errorsState.next('El mensaje recibido no coincide con la sesión o tiene un formato inválido.');
      return;
    }

    const timestamp = Date.parse(payload['sentAt']);
    if (!Number.isFinite(timestamp)) {
      this.errorsState.next('El mensaje recibido contiene una fecha inválida.');
      return;
    }

    const profile = this.storage.getProfile();
    if (!profile) {
      this.errorsState.next('No se pudo guardar el mensaje porque falta el perfil local.');
      return;
    }

    const message: PloopMessage = {
      id: payload['messageId'],
      conversationId: from['id'],
      sender: from['name'],
      senderId: from['id'],
      recipient: profile.name,
      recipientId: profile.deviceId,
      content: payload['text'],
      timestamp,
      status: 'delivered',
      outgoing: false,
    };

    try {
      this.storage.saveMessage(message);
    } catch (error) {
      this.errorsState.next(`No se pudo guardar el mensaje localmente: ${this.getErrorMessage(error)}`);
      return;
    }
    this.receivedMessagesState.next(message);
    try {
      this.sendEnvelope({ type: 'message-ack', messageId: message.id });
    } catch (error) {
      this.errorsState.next(`No se pudo confirmar la recepción del mensaje: ${this.getErrorMessage(error)}`);
    }
  }

  private handleMessageQueued(payload: Record<string, unknown>): void {
    if (!this.pendingSend || typeof payload['messageId'] !== 'string') return;
    this.pendingSend.messageId = payload['messageId'];
  }

  private handleMessageDelivered(payload: Record<string, unknown>): void {
    const pending = this.pendingSend;
    if (
      !pending ||
      typeof payload['messageId'] !== 'string' ||
      pending.messageId !== payload['messageId']
    ) {
      return;
    }
    clearTimeout(pending.timeout);
    this.pendingSend = null;
    this.errorsState.next(null);
    pending.resolve();
  }

  private handlePeerDisconnected(payload: Record<string, unknown>): void {
    if (
      typeof payload['sessionId'] !== 'string' ||
      payload['sessionId'] !== this.activeSessionId ||
      !isRecord(payload['peer']) ||
      typeof payload['peer']['id'] !== 'string'
    ) {
      return;
    }

    const peerName = this.connectedDeviceState.value?.name ?? payload['peer']['id'];
    this.rejectPendingSend(new Error(`${peerName} perdió la conexión antes de confirmar el mensaje.`));
    this.beginSessionRecovery(payload['peer']['id']);
    this.errorsState.next(`${peerName} perdió la conexión.`);
  }

  private handleServerError(payload: Record<string, unknown>): void {
    const message = typeof payload['message'] === 'string'
      ? payload['message']
      : 'El servidor informó un error.';
    const code = typeof payload['code'] === 'string' ? payload['code'] : '';
    if (['no_active_session', 'peer_disconnected', 'peer_not_found', 'peer_busy'].includes(code)) {
      this.beginSessionRecovery();
    }
    const error = new Error(message);
    this.errorsState.next(message);

    this.rejectPendingSend(error);
    if (this.registrationPromise) this.settleRegistration(error);
    this.rejectPendingConnection(error);
  }

  private handleSocketClose(socket: WebSocket, event: CloseEvent): void {
    if (this.socket !== socket) return;

    const hadSession = this.connectedState.value;
    const wasRegistered = this.registered;
    const peerToResume = this.connectedDeviceState.value?.id
      ?? this.pendingConnection?.peerId
      ?? this.preferredPeerId
      ?? this.storage.getLastPeerId();
    if (peerToResume) {
      this.preferredPeerId = peerToResume;
      this.storage.saveLastPeerId(peerToResume);
      this.recoveringSession = true;
      this.resumingSession = false;
      this.discovering = true;
    }
    this.socket = null;
    this.registered = false;
    this.activeSessionId = null;
    this.connectedState.next(false);
    this.connectedDeviceState.next(null);
    this.devicesState.next([]);
    this.settleRegistration(new Error('El servidor cerró la conexión antes de completar el registro.'));
    this.rejectPendingConnection(new Error('La conexión se cerró antes de establecer la sesión.'));
    this.rejectPendingSend(new Error('La conexión se cerró antes de confirmar el mensaje.'));

    if (this.shouldReconnect) {
      if (hadSession || wasRegistered || event.code !== 1000) {
        this.errorsState.next('Se perdió la conexión con el servidor local; intentando reconectar.');
      }
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect || this.reconnectTimer) return;

    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 15_000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.shouldReconnect) return;

      void this.ensureRegistered().catch(error => {
        this.errorsState.next(this.getErrorMessage(error));
        this.scheduleReconnect();
      });
    }, delay);
  }

  private tryResumeSession(devices: PloopDevice[]): void {
    if (!this.recoveringSession || this.resumingSession || !this.preferredPeerId) return;

    const profile = this.storage.getProfile();
    if (!profile || profile.deviceId.localeCompare(this.preferredPeerId) > 0) return;
    if (!devices.some(device => device.id === this.preferredPeerId)) return;

    this.resumingSession = true;
    void this.connect(this.preferredPeerId).catch(error => {
      this.resumingSession = false;
      this.recoveringSession = true;
      this.discovering = true;
      this.errorsState.next(`No se pudo reanudar la sesión: ${this.getErrorMessage(error)}`);
      if (this.isSocketRegistered()) this.sendEnvelope({ type: 'devices' });
    });
  }

  private sendEnvelope(payload: Record<string, unknown>): void {
    const socket = this.socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      throw new Error('El WebSocket no está conectado al servidor local.');
    }
    socket.send(JSON.stringify(payload));
  }

  private settleRegistration(error?: Error): void {
    if (!this.registrationResolve && !this.registrationReject) return;

    if (this.registrationTimeout) {
      clearTimeout(this.registrationTimeout);
      this.registrationTimeout = null;
    }

    const resolve = this.registrationResolve;
    const reject = this.registrationReject;
    this.registrationPromise = null;
    this.registrationResolve = null;
    this.registrationReject = null;

    if (error) reject?.(error);
    else resolve?.();
  }

  private resolvePendingConnection(): void {
    const pending = this.pendingConnection;
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pendingConnection = null;
    pending.resolve();
  }

  private rejectPendingConnection(error: unknown): void {
    const pending = this.pendingConnection;
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pendingConnection = null;
    pending.reject(error instanceof Error ? error : new Error(String(error)));
  }

  private rejectPendingSend(error: Error): void {
    const pending = this.pendingSend;
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pendingSend = null;
    pending.reject(error);
  }

  private clearReconnectTimer(): void {
    if (!this.reconnectTimer) return;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
