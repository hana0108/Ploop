'use strict';

const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const WebSocket = require('ws');
const { createPloopServer } = require('./server');

function waitForMessage(socket, predicate, timeoutMs = 1_500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for a WebSocket message.'));
    }, timeoutMs);

    function cleanup() {
      clearTimeout(timer);
      socket.off('message', onMessage);
      socket.off('error', onError);
    }

    function onMessage(data, isBinary) {
      if (isBinary) {
        return;
      }

      let payload;
      try {
        payload = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }

      if (predicate(payload)) {
        cleanup();
        resolve(payload);
      }
    }

    function onError(error) {
      cleanup();
      reject(error);
    }

    socket.on('message', onMessage);
    socket.once('error', onError);
  });
}

async function connectClient(port) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`);
  await once(socket, 'open');
  return socket;
}

async function registerClient(socket, id, name) {
  const registered = waitForMessage(socket, (message) => message.type === 'registered');
  const devices = waitForMessage(socket, (message) => message.type === 'devices');
  socket.send(JSON.stringify({ type: 'register', id, name }));
  return Promise.all([registered, devices]);
}

async function closeClient(socket) {
  if (socket.readyState === WebSocket.CLOSED) {
    return;
  }

  await new Promise((resolve) => {
    socket.once('close', resolve);
    if (socket.readyState === WebSocket.CONNECTING) {
      socket.terminate();
    } else {
      socket.close();
    }
  });
}

test('registers peers, pairs one session, relays privately, and cleans up on disconnect', async (t) => {
  const server = createPloopServer({
    host: '0.0.0.0',
    port: 0,
    logger: { info() {}, error: console.error },
  });
  const sockets = [];

  t.after(async () => {
    await Promise.all(sockets.map(closeClient));
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  await once(server, 'listening');
  const port = server.address().port;
  const [alice, bob, cara] = await Promise.all([
    connectClient(port),
    connectClient(port),
    connectClient(port),
  ]);
  sockets.push(alice, bob, cara);

  const [aliceRegistered, aliceDevices] = await registerClient(alice, 'alice-id', 'Alice');
  assert.equal(aliceRegistered.id, 'alice-id');
  assert.deepEqual(aliceDevices.devices, []);

  const aliceSeesBob = waitForMessage(
    alice,
    (message) => message.type === 'devices' && message.devices.some((device) => device.id === 'bob-id'),
  );
  const [bobRegistered, bobDevices] = await registerClient(bob, 'bob-id', 'Bob');
  assert.equal(bobRegistered.id, 'bob-id');
  assert.ok(bobDevices.devices.some((device) => device.id === 'alice-id' && device.available));
  await aliceSeesBob;

  const [caraRegistered, caraDevices] = await registerClient(cara, 'cara-id', 'Cara');
  assert.equal(caraRegistered.id, 'cara-id');
  assert.ok(caraDevices.devices.some((device) => device.id === 'alice-id'));
  assert.ok(caraDevices.devices.some((device) => device.id === 'bob-id'));

  const aliceSession = waitForMessage(alice, (message) => message.type === 'session');
  const bobSession = waitForMessage(bob, (message) => message.type === 'session');
  alice.send(JSON.stringify({ type: 'connect', peerId: 'bob-id' }));
  const [aliceSessionMessage, bobSessionMessage] = await Promise.all([aliceSession, bobSession]);
  assert.equal(aliceSessionMessage.sessionId, bobSessionMessage.sessionId);
  assert.equal(aliceSessionMessage.peer.id, 'bob-id');
  assert.equal(bobSessionMessage.peer.id, 'alice-id');

  const resumedSession = waitForMessage(alice, (message) => message.type === 'session');
  alice.send(JSON.stringify({ type: 'connect', peerId: 'bob-id' }));
  assert.equal((await resumedSession).sessionId, aliceSessionMessage.sessionId);

  const busyError = waitForMessage(cara, (message) => message.type === 'error');
  cara.send(JSON.stringify({ type: 'connect', peerId: 'bob-id' }));
  assert.equal((await busyError).code, 'peer_busy');

  const receivedByBob = waitForMessage(bob, (message) => message.type === 'message');
  const noEchoToAlice = assert.rejects(
    waitForMessage(alice, (message) => message.type === 'message', 100),
    /Timed out/,
  );
  const notBroadcastToCara = assert.rejects(
    waitForMessage(cara, (message) => message.type === 'message', 100),
    /Timed out/,
  );
  const queuedFromServer = waitForMessage(alice, (message) => message.type === 'message-queued');
  const deliveredToAlice = waitForMessage(alice, (message) => message.type === 'message-delivered');
  alice.send(JSON.stringify({ type: 'message', text: 'hola' }));
  const delivered = await receivedByBob;
  assert.equal(delivered.text, 'hola');
  assert.equal(delivered.from.id, 'alice-id');
  assert.equal(delivered.sessionId, aliceSessionMessage.sessionId);
  const queued = await queuedFromServer;
  assert.equal(queued.messageId, delivered.messageId);
  bob.send(JSON.stringify({ type: 'message-ack', messageId: delivered.messageId }));
  assert.equal((await deliveredToAlice).messageId, delivered.messageId);
  await Promise.all([noEchoToAlice, notBroadcastToCara]);

  const disconnected = waitForMessage(bob, (message) => message.type === 'disconnected');
  const bobSeesAliceRemoved = waitForMessage(
    bob,
    (message) => message.type === 'devices' && !message.devices.some((device) => device.id === 'alice-id'),
  );
  await closeClient(alice);
  const disconnectedMessage = await disconnected;
  assert.equal(disconnectedMessage.peer.id, 'alice-id');
  await bobSeesAliceRemoved;
});

test('returns a structured error for invalid JSON without dropping the connection', async (t) => {
  const server = createPloopServer({
    host: '0.0.0.0',
    port: 0,
    logger: { info() {}, error: console.error },
  });
  let socket;

  t.after(async () => {
    if (socket) {
      await closeClient(socket);
    }
    await new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  await once(server, 'listening');
  socket = await connectClient(server.address().port);

  const errorMessage = waitForMessage(socket, (message) => message.type === 'error');
  socket.send('not-json');
  assert.equal((await errorMessage).code, 'invalid_json');
  assert.equal(socket.readyState, WebSocket.OPEN);
});
