import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { vi } from 'vitest';
import { PloopMessage } from '../models/ploop.models';
import { StorageService } from './storage.service';
import {
  PLOOP_SERVER_URL,
  PLOOP_WEBSOCKET_FACTORY,
  WebSocketTransport,
} from './websocket-transport.service';

class FakeWebSocket {
  readyState = 0;
  onopen: ((this: WebSocket, event: Event) => unknown) | null = null;
  onmessage: ((this: WebSocket, event: MessageEvent) => unknown) | null = null;
  onerror: ((this: WebSocket, event: Event) => unknown) | null = null;
  onclose: ((this: WebSocket, event: CloseEvent) => unknown) | null = null;
  readonly sent: string[] = [];
  private readonly closeListeners: EventListenerOrEventListenerObject[] = [];

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ''): void {
    this.readyState = 3;
    const event = Object.assign(new Event('close'), { code, reason, wasClean: true }) as CloseEvent;
    this.onclose?.call(this as unknown as WebSocket, event);
    const listeners = [...this.closeListeners];
    this.closeListeners.length = 0;
    listeners.forEach(listener => {
      if (typeof listener === 'function') listener.call(this as unknown as EventTarget, event);
      else listener.handleEvent(event);
    });
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (type === 'close') this.closeListeners.push(listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (type !== 'close') return;
    const index = this.closeListeners.indexOf(listener);
    if (index >= 0) this.closeListeners.splice(index, 1);
  }

  open(): void {
    this.readyState = 1;
    this.onopen?.call(this as unknown as WebSocket, new Event('open'));
  }

  receive(payload: Record<string, unknown>): void {
    const event = new MessageEvent('message', { data: JSON.stringify(payload) });
    this.onmessage?.call(this as unknown as WebSocket, event);
  }
}

describe('WebSocketTransport', () => {
  let storage: StorageService;
  let transport: WebSocketTransport;
  let sockets: FakeWebSocket[];

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal('WebSocket', { OPEN: 1, CLOSED: 3 });
    sockets = [];
    TestBed.configureTestingModule({
      providers: [
        StorageService,
        WebSocketTransport,
        {
          provide: PLOOP_WEBSOCKET_FACTORY,
          useValue: (url: string) => {
            expect(url).toBe(PLOOP_SERVER_URL);
            const socket = new FakeWebSocket();
            sockets.push(socket);
            return socket as unknown as WebSocket;
          },
        },
      ],
    });
    storage = TestBed.inject(StorageService);
    storage.saveProfile({ name: 'Ana', image: '', deviceId: 'device-local' });
    transport = TestBed.inject(WebSocketTransport);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('registers, discovers, connects, sends, and persists received messages', async () => {
    const received: PloopMessage[] = [];
    transport.receivedMessages$.subscribe(message => received.push(message));

    const discovery = transport.startDiscovery();
    const socket = sockets[0];
    socket.open();
    expect(JSON.parse(socket.sent[0])).toEqual({
      type: 'register',
      id: 'device-local',
      name: 'Ana',
    });
    socket.receive({ type: 'registered', id: 'device-local', name: 'Ana' });
    await discovery;
    expect(JSON.parse(socket.sent[1])).toEqual({ type: 'devices' });

    socket.receive({
      type: 'devices',
      devices: [
        { id: 'device-peer', name: 'Leo', available: true },
        { id: 'device-busy', name: 'Busy', available: false },
      ],
    });
    const devices = await firstValueFrom(transport.devices$);
    expect(devices).toEqual([{ id: 'device-peer', name: 'Leo', state: 'found' }]);

    const connection = transport.connect('device-peer');
    await Promise.resolve();
    expect(JSON.parse(socket.sent[2])).toEqual({ type: 'connect', peerId: 'device-peer' });
    socket.receive({
      type: 'session',
      sessionId: 'session-1',
      peer: { id: 'device-peer', name: 'Leo' },
    });
    await connection;
    expect(await firstValueFrom(transport.connected$)).toBe(true);

    const send = transport.sendMessage('Hola');
    expect(JSON.parse(socket.sent[3])).toEqual({ type: 'message', text: 'Hola' });
    socket.receive({ type: 'message-queued', messageId: 'message-outgoing-1' });
    socket.receive({ type: 'message-delivered', messageId: 'message-outgoing-1' });
    await send;
    socket.receive({
      type: 'message',
      sessionId: 'session-1',
      messageId: 'message-1',
      from: { id: 'device-peer', name: 'Leo' },
      text: 'Hola, Ana',
      sentAt: '2026-01-02T03:04:05.000Z',
    });

    expect(received).toEqual([{
      id: 'message-1',
      conversationId: 'device-peer',
      sender: 'Leo',
      senderId: 'device-peer',
      recipient: 'Ana',
      recipientId: 'device-local',
      content: 'Hola, Ana',
      timestamp: Date.parse('2026-01-02T03:04:05.000Z'),
      status: 'delivered',
      outgoing: false,
    }]);
    expect(storage.getMessages('device-peer')).toEqual(received);
    expect(JSON.parse(socket.sent[4])).toEqual({
      type: 'message-ack',
      messageId: 'message-1',
    });
    socket.receive({
      type: 'disconnected',
      sessionId: 'session-1',
      peer: { id: 'device-peer', name: 'Leo' },
      reason: 'peer-disconnected',
    });
    expect(await firstValueFrom(transport.connected$)).toBe(false);
    await transport.disconnect();
  });

  it('surfaces the server error when a connection request is rejected', async () => {
    const discovery = transport.startDiscovery();
    const socket = sockets[0];
    socket.open();
    socket.receive({ type: 'registered', id: 'device-local', name: 'Ana' });
    await discovery;
    socket.receive({
      type: 'devices',
      devices: [{ id: 'device-peer', name: 'Leo', available: true }],
    });

    const connection = transport.connect('device-peer');
    await Promise.resolve();
    socket.receive({ type: 'error', code: 'peer_busy', message: 'El dispositivo solicitado ya tiene una sesión activa.' });

    await expect(connection).rejects.toThrow('El dispositivo solicitado ya tiene una sesión activa.');
    await transport.disconnect();
  });

  it('re-establishes the last session after an unexpected socket close', async () => {
    vi.useFakeTimers();
    const discovery = transport.startDiscovery();
    const firstSocket = sockets[0];
    firstSocket.open();
    firstSocket.receive({ type: 'registered', id: 'device-local', name: 'Ana' });
    await discovery;
    firstSocket.receive({
      type: 'devices',
      devices: [{ id: 'device-peer', name: 'Leo', available: true }],
    });

    const connection = transport.connect('device-peer');
    await Promise.resolve();
    firstSocket.receive({
      type: 'session',
      sessionId: 'session-1',
      peer: { id: 'device-peer', name: 'Leo' },
    });
    await connection;
    expect(storage.getLastPeerId()).toBe('device-peer');

    firstSocket.close(1006, 'network interruption');
    await vi.advanceTimersByTimeAsync(1_000);
    const resumedSocket = sockets[1];
    resumedSocket.open();
    resumedSocket.receive({ type: 'registered', id: 'device-local', name: 'Ana' });
    resumedSocket.receive({
      type: 'devices',
      devices: [{ id: 'device-peer', name: 'Leo', available: true }],
    });
    await Promise.resolve();
    await Promise.resolve();

    expect(JSON.parse(resumedSocket.sent[2])).toEqual({
      type: 'connect',
      peerId: 'device-peer',
    });
    resumedSocket.receive({
      type: 'session',
      sessionId: 'session-2',
      peer: { id: 'device-peer', name: 'Leo' },
    });
    expect(await firstValueFrom(transport.connected$)).toBe(true);
    await transport.disconnect();
  });
});
