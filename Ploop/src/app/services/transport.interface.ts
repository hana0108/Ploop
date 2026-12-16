import { Observable } from 'rxjs';
import { PloopDevice, PloopMessage, TransportKind, TransportStatus } from '../models/ploop.models';

export interface DeviceDiscovery {
  readonly devices$: Observable<PloopDevice[]>;

  startDiscovery(): Promise<void>;
  stopDiscovery(): Promise<void>;
}

export interface PeerAuthorization {
  authorizePeer(peerId: string): Promise<void>;
}

export interface PloopSession {
  readonly connected$: Observable<boolean>;
  readonly connectedDevice$: Observable<PloopDevice | null>;

  connect(peerId: string): Promise<void>;
  disconnect(): Promise<void>;
}

export interface MessageChannel {
  readonly errors$: Observable<string | null>;
  readonly receivedMessages$: Observable<PloopMessage>;

  sendMessage(text: string): Promise<void>;
}

export interface PloopTransport extends DeviceDiscovery, PeerAuthorization, PloopSession, MessageChannel {
  readonly kind: TransportKind;
  getStatus(): Promise<TransportStatus>;
}
