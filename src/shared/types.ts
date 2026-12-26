export type ClientRole = 'tv' | 'mobile';

export type MediaType = 'video' | 'audio' | 'image' | 'youtube' | 'stream';

export interface MediaItem {
  id: string;
  type: MediaType;
  title: string;
  url: string;
  mimeType?: string;
  size?: number;
  youtubeId?: string;
  fileId?: string;
  addedBy?: string;
  addedAt: number;
}

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'buffering';

export interface PlaybackState {
  currentItemId: string | null;
  status: PlaybackStatus;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  rotation: number;
  slideshowAuto: boolean;
  slideshowIntervalSec: number;
  mirrorActive: boolean;
  mirrorLabel: string | null;
  mirrorFromPeerId: string | null;
  updatedAt: number;
}

export interface ConnectedPeer {
  id: string;
  role: ClientRole;
  name: string;
  connectedAt: number;
}

export interface RoomSnapshot {
  code: string;
  createdAt: number;
  tvConnected: boolean;
  peers: ConnectedPeer[];
  queue: MediaItem[];
  playback: PlaybackState;
}

export type RemoteAction =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'toggle' }
  | { type: 'stop' }
  | { type: 'seek'; time: number }
  | { type: 'seekRelative'; delta: number }
  | { type: 'volume'; volume: number }
  | { type: 'mute'; muted: boolean }
  | { type: 'next' }
  | { type: 'prev' }
  | { type: 'rotate'; delta: number }
  | { type: 'slideshow'; auto: boolean; intervalSec?: number }
  | { type: 'select'; itemId: string }
  | { type: 'fullscreen' }
  | { type: 'reloadTv' };

export type ClientMessage =
  | { type: 'join'; code: string; role: ClientRole; name: string }
  | { type: 'remote:command'; action: RemoteAction }
  | { type: 'queue:add'; item: Omit<MediaItem, 'addedAt'>; playNow?: boolean }
  | { type: 'queue:remove'; itemId: string }
  | { type: 'queue:reorder'; fromIndex: number; toIndex: number }
  | { type: 'queue:clear' }
  | {
      type: 'tv:telemetry';
      currentTime: number;
      duration: number;
      status: PlaybackStatus;
      currentItemId: string | null;
    }
  | { type: 'tv:ended'; itemId: string | null }
  | { type: 'rtc:start'; label: string }
  | { type: 'rtc:stop' }
  | { type: 'rtc:offer'; targetPeerId?: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:answer'; targetPeerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; targetPeerId?: string; candidate: RTCIceCandidateInit }
  | { type: 'ping' };

export type ServerMessage =
  | { type: 'room:state'; room: RoomSnapshot; selfPeerId: string }
  | { type: 'room:presence'; peers: ConnectedPeer[]; tvConnected: boolean }
  | { type: 'queue:updated'; queue: MediaItem[]; playback: PlaybackState }
  | { type: 'playback:updated'; playback: PlaybackState }
  | { type: 'remote:execute'; action: RemoteAction; fromPeerId: string }
  | { type: 'rtc:start'; fromPeerId: string; label: string }
  | { type: 'rtc:stop'; fromPeerId: string }
  | { type: 'rtc:offer'; fromPeerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:answer'; fromPeerId: string; sdp: RTCSessionDescriptionInit }
  | { type: 'rtc:ice'; fromPeerId: string; candidate: RTCIceCandidateInit }
  | { type: 'error'; message: string }
  | { type: 'pong' };
