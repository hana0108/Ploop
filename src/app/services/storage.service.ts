import { Injectable } from '@angular/core';
import { PloopConversation, PloopMessage, PloopProfile } from '../models/ploop.models';
import { createUuid } from '../utils/uuid';

@Injectable({ providedIn: 'root' })
export class StorageService {
  private readonly profileKey = 'ploop.profile';
  private readonly messagesKey = 'ploop.messages';
  private readonly deviceIdKey = 'ploop.deviceId';
  private readonly lastPeerIdKey = 'ploop.lastPeerId';

  constructor() {
    this.migrateSingleAccountData();
    this.getOrCreateDeviceId();
  }

  getProfile(): PloopProfile | null {
    const value = localStorage.getItem(this.profileKey);
    if (!value) return null;

    const profile = JSON.parse(value) as Partial<PloopProfile>;
    const deviceId = profile.deviceId || this.getOrCreateDeviceId();
    if (profile.deviceId !== deviceId) {
      this.saveProfile({ name: profile.name ?? '', image: profile.image ?? '', deviceId });
    }
    return { name: profile.name ?? '', image: profile.image ?? '', deviceId };
  }

  saveProfile(profile: PloopProfile): void {
    localStorage.setItem(this.profileKey, JSON.stringify({
      ...profile,
      deviceId: profile.deviceId || this.getOrCreateDeviceId(),
    }));
  }

  getLastPeerId(): string | null {
    return localStorage.getItem(this.lastPeerIdKey);
  }

  saveLastPeerId(peerId: string): void {
    localStorage.setItem(this.lastPeerIdKey, peerId);
  }

  clearLastPeerId(): void {
    localStorage.removeItem(this.lastPeerIdKey);
  }

  getMessages(conversationId?: string): PloopMessage[] {
    const value = localStorage.getItem(this.messagesKey);
    const messages = value ? JSON.parse(value) as PloopMessage[] : [];
    return conversationId
      ? messages.filter(message => message.conversationId === conversationId)
      : messages;
  }

  getConversations(): PloopConversation[] {
    const conversations = new Map<string, PloopConversation>();

    for (const message of this.getMessages()) {
      const current = conversations.get(message.conversationId);
      if (!current || message.timestamp > current.timestamp) {
        conversations.set(message.conversationId, {
          conversationId: message.conversationId,
          displayName: message.outgoing ? message.recipient : message.sender,
          lastMessage: message.content,
          timestamp: message.timestamp,
          outgoing: message.outgoing,
        });
      }
    }

    return [...conversations.values()].sort((a, b) => b.timestamp - a.timestamp);
  }

  saveMessage(message: PloopMessage): void {
    const messages = this.getMessages();
    const index = messages.findIndex(item => item.id === message.id);
    if (index >= 0) {
      messages[index] = message;
    } else {
      messages.push(message);
    }
    localStorage.setItem(this.messagesKey, JSON.stringify(messages));
  }

  getOrCreateDeviceId(): string {
    const existing = localStorage.getItem(this.deviceIdKey);
    if (existing) return existing;

    const deviceId = createUuid();
    localStorage.setItem(this.deviceIdKey, deviceId);
    return deviceId;
  }

  private migrateSingleAccountData(): void {
    const profilePrefix = `${this.profileKey}.`;
    const messagesPrefix = `${this.messagesKey}.`;
    const accountIds = new Set<string>();

    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key?.startsWith(profilePrefix)) accountIds.add(key.slice(profilePrefix.length));
      if (key?.startsWith(messagesPrefix)) accountIds.add(key.slice(messagesPrefix.length));
    }

    if (accountIds.size !== 1) return;
    const accountId = [...accountIds][0];
    this.migratePrefixedValue(`${profilePrefix}${accountId}`, this.profileKey);
    this.migratePrefixedValue(`${messagesPrefix}${accountId}`, this.messagesKey);
  }

  private migratePrefixedValue(source: string, destination: string): void {
    if (localStorage.getItem(destination) !== null) return;
    const value = localStorage.getItem(source);
    if (value !== null) {
      localStorage.setItem(destination, value);
      localStorage.removeItem(source);
    }
  }
}
