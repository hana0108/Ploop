import { PloopMessage } from '../models/ploop.models';
import { StorageService } from './storage.service';

describe('StorageService conversations', () => {
  let storage: StorageService;

  beforeEach(() => {
    localStorage.clear();
    storage = new StorageService();
  });

  it('builds a newest-first conversation list from saved messages only', () => {
    const messages: PloopMessage[] = [
      {
        id: 'm1',
        conversationId: 'device-a',
        sender: 'Yo',
        recipient: 'Ana',
        content: 'Hola',
        timestamp: 100,
        status: 'sent',
        outgoing: true,
      },
      {
        id: 'm2',
        conversationId: 'device-b',
        sender: 'Leo',
        recipient: 'Yo',
        content: '¿Vienes?',
        timestamp: 300,
        status: 'delivered',
        outgoing: false,
      },
      {
        id: 'm3',
        conversationId: 'device-a',
        sender: 'Ana',
        recipient: 'Yo',
        content: 'Sí',
        timestamp: 200,
        status: 'delivered',
        outgoing: false,
      },
    ];

    messages.forEach(message => storage.saveMessage(message));

    expect(storage.getConversations()).toEqual([
      {
        conversationId: 'device-b',
        displayName: 'Leo',
        lastMessage: '¿Vienes?',
        timestamp: 300,
        outgoing: false,
      },
      {
        conversationId: 'device-a',
        displayName: 'Ana',
        lastMessage: 'Sí',
        timestamp: 200,
        outgoing: false,
      },
    ]);
  });

  it('returns no conversations when no messages have been saved', () => {
    expect(storage.getConversations()).toEqual([]);
  });

  it('persists a stable local device identifier and profile', () => {
    const deviceId = storage.getOrCreateDeviceId();
    storage.saveProfile({ name: 'Ana', image: '', deviceId });

    const reloadedStorage = new StorageService();

    expect(reloadedStorage.getOrCreateDeviceId()).toBe(deviceId);
    expect(reloadedStorage.getProfile()).toEqual({ name: 'Ana', image: '', deviceId });
  });

  it('remembers the last peer selected for session recovery', () => {
    storage.saveLastPeerId('device-peer');

    expect(new StorageService().getLastPeerId()).toBe('device-peer');
    storage.clearLastPeerId();
    expect(storage.getLastPeerId()).toBeNull();
  });

  it('migrates locally saved data from a single previous account namespace', () => {
    const message: PloopMessage = {
      id: 'm1',
      conversationId: 'device-a',
      sender: 'Yo',
      recipient: 'Ana',
      content: 'Hola',
      timestamp: 100,
      status: 'sent',
      outgoing: true,
    };
    localStorage.clear();
    localStorage.setItem('ploop.profile.account-a', JSON.stringify({ name: 'Ana', image: '' }));
    localStorage.setItem('ploop.messages.account-a', JSON.stringify([message]));
    storage = new StorageService();

    expect(storage.getProfile()?.name).toBe('Ana');
    expect(storage.getMessages()).toEqual([message]);
    expect(localStorage.getItem('ploop.profile.account-a')).toBeNull();
    expect(localStorage.getItem('ploop.messages.account-a')).toBeNull();
  });

  it('preserves ambiguous previous account data instead of merging accounts', () => {
    localStorage.clear();
    localStorage.setItem('ploop.profile.account-a', JSON.stringify({ name: 'Ana', image: '' }));
    localStorage.setItem('ploop.profile.account-b', JSON.stringify({ name: 'Leo', image: '' }));
    storage = new StorageService();

    expect(storage.getProfile()).toBeNull();
    expect(localStorage.getItem('ploop.profile.account-a')).not.toBeNull();
    expect(localStorage.getItem('ploop.profile.account-b')).not.toBeNull();
  });
});
