export interface PloopProfile {
  name: string;
  image: string;
  deviceId: string;
}

export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'failed';

export interface PloopMessage {
  id: string;
  conversationId: string;
  sender: string;
  senderId?: string;
  recipient: string;
  recipientId?: string;
  content: string;
  timestamp: number;
  status: MessageStatus;
  outgoing: boolean;
}

export interface PloopDevice {
  id: string;
  name: string;
  rssi?: number;
  state: 'found' | 'connecting' | 'connected' | 'disconnected';
}

export interface PloopConversation {
  conversationId: string;
  displayName: string;
  lastMessage: string;
  timestamp: number;
  outgoing: boolean;
}

export type TransportKind = 'local-wifi';

export type DiscoveryState = 'unavailable' | 'idle' | 'discovering';

export interface TransportStatus {
  discovery: DiscoveryState;
  connected: boolean;
  deviceName: string | null;
  detail: string;
  error: string | null;
}

export interface CommunicationStatus extends TransportStatus {
  platform: string;
  transport: TransportKind | null;
  available: boolean;
}
