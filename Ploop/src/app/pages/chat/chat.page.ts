import { ChangeDetectorRef, Component, inject, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { IonContent, IonIcon } from '@ionic/angular';
import { combineLatest, Subscription } from 'rxjs';
import { CommunicationService } from '../../services/communication.service';
import { StorageService } from '../../services/storage.service';
import { PloopMessage } from '../../models/ploop.models';
import { createUuid } from '../../utils/uuid';

@Component({
  standalone: true,
  imports: [IonContent, IonIcon, CommonModule, RouterModule],
  templateUrl: './chat.page.html',
  styleUrl: './chat.page.scss',
})
export class ChatPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly communication = inject(CommunicationService);
  private readonly storage = inject(StorageService);
  private readonly changeDetector = inject(ChangeDetectorRef);
  deviceId = '';
  deviceName = 'Dispositivo Ploop';
  draft = '';
  connected = false;
  sending = false;
  messages: PloopMessage[] = [];
  private subs: Subscription[] = [];

  ngOnInit(): void {
    this.deviceId = decodeURIComponent(this.route.snapshot.paramMap.get('deviceId') ?? 'recent');
    this.messages = this.storage.getMessages(this.deviceId);
    const firstMessage = this.messages[0];
    if (firstMessage) {
      this.deviceName = firstMessage.outgoing ? firstMessage.recipient : firstMessage.sender;
    }
    this.subs.push(combineLatest([
      this.communication.connected$,
      this.communication.connectedDevice$,
    ]).subscribe(([connected, device]) => {
      this.connected = connected && device?.id === this.deviceId;
      if (device?.id === this.deviceId) this.deviceName = device.name;
    }));
    this.subs.push(this.communication.receivedMessages$.subscribe(message => {
      if (message.conversationId !== this.deviceId || this.messages.some(item => item.id === message.id)) return;
      this.messages = [...this.messages, message].sort((a, b) => a.timestamp - b.timestamp);
      this.changeDetector.markForCheck();
    }));
    this.subs.push(this.communication.errors$.subscribe(message => {
      this.errorMessage = message ?? '';
      this.changeDetector.markForCheck();
    }));
    if (!this.connected && this.deviceId !== 'recent') void this.resumeConversation();
  }

  ngOnDestroy(): void { this.subs.forEach(sub => sub.unsubscribe()); }

  updateDraft(event: Event): void {
    this.draft = (event.target as HTMLInputElement).value;
  }

  submitMessage(event: Event, value: string): void {
    event.preventDefault();
    void this.send(value);
  }

  async send(value: string = this.draft): Promise<void> {
    const content = value.trim();
    if (this.sending) return;
    if (!content) {
      this.errorMessage = 'Escribe un mensaje antes de enviarlo.';
      this.changeDetector.markForCheck();
      return;
    }
    this.draft = content;
    if (!this.connected) {
      this.errorMessage = 'La sesiÃ³n no estÃ¡ activa. Intentando reconectarâ€¦';
      this.changeDetector.markForCheck();
      void this.resumeConversation();
      return;
    }

    this.sending = true;
    this.errorMessage = '';
    const profile = this.storage.getProfile();
    const message: PloopMessage = {
      id: createUuid(),
      conversationId: this.deviceId,
      sender: profile?.name ?? 'Yo',
      senderId: profile?.deviceId,
      recipient: this.deviceName,
      recipientId: this.deviceId,
      content,
      timestamp: Date.now(),
      status: 'sending',
      outgoing: true,
    };
    this.messages = [...this.messages, message];
    this.storage.saveMessage(message);
    try {
      await this.communication.sendMessage(content);
      message.status = 'delivered';
      if (this.draft.trim() === content) this.draft = '';
    } catch (error) {
      message.status = 'failed';
      this.errorMessage = error instanceof Error ? error.message : String(error);
      if (!this.draft.trim()) this.draft = content;
    } finally {
      this.sending = false;
      this.messages = [...this.messages];
      this.storage.saveMessage(message);
      this.changeDetector.markForCheck();
    }
  }

  private async resumeConversation(): Promise<void> {
    try {
      await this.communication.connect(this.deviceId);
    } catch (error) {
      this.errorMessage = error instanceof Error ? error.message : String(error);
      this.changeDetector.markForCheck();
    }
  }

  errorMessage = '';

  formatTime(timestamp: number): string {
    return new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit' }).format(timestamp);
  }
}

