import { inject, Injectable, InjectionToken } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { EMPTY, Observable, of } from 'rxjs';
import { CommunicationStatus, PloopDevice, PloopMessage } from '../models/ploop.models';
import { PloopTransport } from './transport.interface';

export const PLOOP_TRANSPORT = new InjectionToken<PloopTransport | null>('PLOOP_TRANSPORT', {
  providedIn: 'root',
  factory: () => null,
});

@Injectable({ providedIn: 'root' })
export class CommunicationService {
  private readonly transport = inject(PLOOP_TRANSPORT);
  readonly devices$: Observable<PloopDevice[]> = this.transport?.devices$ ?? of([]);
  readonly connected$: Observable<boolean> = this.transport?.connected$ ?? of(false);
  readonly connectedDevice$: Observable<PloopDevice | null> = this.transport?.connectedDevice$ ?? of(null);
  readonly errors$: Observable<string | null> = this.transport?.errors$ ?? of(null);
  readonly receivedMessages$: Observable<PloopMessage> = this.transport?.receivedMessages$ ?? EMPTY;

  async getStatus(): Promise<CommunicationStatus> {
    if (!this.transport) {
      return {
        platform: Capacitor.getPlatform(),
        transport: null,
        available: false,
        discovery: 'unavailable',
        connected: false,
        deviceName: null,
        detail: 'La comunicación por Wi-Fi local todavía no está implementada.',
        error: null,
      };
    }

    return {
      platform: Capacitor.getPlatform(),
      transport: this.transport.kind,
      available: true,
      ...await this.transport.getStatus(),
    };
  }

  async startDiscovery(): Promise<void> { return this.requireTransport().startDiscovery(); }
  async stopDiscovery(): Promise<void> { return this.requireTransport().stopDiscovery(); }
  async authorizePeer(peerId: string): Promise<void> {
    return this.requireTransport().authorizePeer(peerId);
  }
  async connect(peerId: string): Promise<void> { return this.requireTransport().connect(peerId); }
  async disconnect(): Promise<void> { return this.requireTransport().disconnect(); }
  async sendMessage(text: string): Promise<void> { return this.requireTransport().sendMessage(text); }

  private requireTransport(): PloopTransport {
    if (!this.transport) {
      throw new Error('El transporte por Wi-Fi local todavía no está implementado.');
    }
    return this.transport;
  }
}
