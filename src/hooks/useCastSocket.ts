import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ClientMessage,
  ClientRole,
  MediaItem,
  PlaybackState,
  RemoteAction,
  RoomSnapshot,
  ServerMessage,
} from '../shared/types.ts';

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface UseCastSocketOptions {
  code: string | null;
  role: ClientRole;
  name: string;
  onRemoteExecute?: (action: RemoteAction, fromPeerId: string) => void;
  onRtcSignal?: (
    msg: Extract<
      ServerMessage,
      { type: 'rtc:start' | 'rtc:stop' | 'rtc:offer' | 'rtc:answer' | 'rtc:ice' }
    >
  ) => void;
  onError?: (message: string) => void;
}

const DEFAULT_PLAYBACK: PlaybackState = {
  currentItemId: null,
  status: 'idle',
  currentTime: 0,
  duration: 0,
  volume: 1,
  muted: false,
  rotation: 0,
  slideshowAuto: true,
  slideshowIntervalSec: 8,
  mirrorActive: false,
  mirrorLabel: null,
  mirrorFromPeerId: null,
  updatedAt: 0,
};

export function useCastSocket({
  code,
  role,
  name,
  onRemoteExecute,
  onRtcSignal,
  onError,
}: UseCastSocketOptions) {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [selfPeerId, setSelfPeerId] = useState<string | null>(null);
  const [queue, setQueue] = useState<MediaItem[]>([]);
  const [playback, setPlayback] = useState<PlaybackState>(DEFAULT_PLAYBACK);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const unmountedRef = useRef(false);

  const onRemoteExecuteRef = useRef(onRemoteExecute);
  const onRtcSignalRef = useRef(onRtcSignal);
  const onErrorRef = useRef(onError);
  const nameRef = useRef(name);

  useEffect(() => {
    onRemoteExecuteRef.current = onRemoteExecute;
  }, [onRemoteExecute]);

  useEffect(() => {
    onRtcSignalRef.current = onRtcSignal;
  }, [onRtcSignal]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    nameRef.current = name;
  }, [name]);

  const send = useCallback((msg: ClientMessage): boolean => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    unmountedRef.current = false;

    if (!code || !/^\d{4}$/.test(code)) {
      setStatus('disconnected');
      setRoom(null);
      return;
    }

    const connect = () => {
      if (unmountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      setStatus(attemptRef.current === 0 ? 'connecting' : 'reconnecting');

      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      wsRef.current = ws;

      ws.onopen = () => {
        if (unmountedRef.current) {
          ws.close();
          return;
        }
        attemptRef.current = 0;
        setStatus('connected');
        ws.send(
          JSON.stringify({
            type: 'join',
            code,
            role,
            name: nameRef.current,
          } satisfies ClientMessage)
        );

        if (pingTimerRef.current) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'room:state':
            setSelfPeerId(msg.selfPeerId);
            setRoom(msg.room);
            setQueue(msg.room.queue);
            setPlayback(msg.room.playback);
            break;
          case 'room:presence':
            setRoom((prev) =>
              prev ? { ...prev, peers: msg.peers, tvConnected: msg.tvConnected } : prev
            );
            break;
          case 'queue:updated':
            setQueue(msg.queue);
            setPlayback(msg.playback);
            setRoom((prev) =>
              prev ? { ...prev, queue: msg.queue, playback: msg.playback } : prev
            );
            break;
          case 'playback:updated':
            setPlayback(msg.playback);
            setRoom((prev) => (prev ? { ...prev, playback: msg.playback } : prev));
            break;
          case 'remote:execute':
            onRemoteExecuteRef.current?.(msg.action, msg.fromPeerId);
            break;
          case 'rtc:start':
          case 'rtc:stop':
          case 'rtc:offer':
          case 'rtc:answer':
          case 'rtc:ice':
            onRtcSignalRef.current?.(msg);
            break;
          case 'error':
            onErrorRef.current?.(msg.message);
            break;
          case 'pong':
            break;
        }
      };

      ws.onclose = () => {
        if (pingTimerRef.current) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (!unmountedRef.current) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        // onclose will trigger reconnection
      };
    };

    const scheduleReconnect = () => {
      if (unmountedRef.current) return;
      setStatus('reconnecting');
      const delay = Math.min(8000, 1000 * Math.pow(1.6, attemptRef.current));
      attemptRef.current += 1;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = window.setTimeout(connect, delay);
    };

    connect();

    return () => {
      unmountedRef.current = true;
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (pingTimerRef.current) {
        window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [code, role]);

  const sendCommand = useCallback(
    (action: RemoteAction) => send({ type: 'remote:command', action }),
    [send]
  );

  const addQueueItem = useCallback(
    (item: Omit<MediaItem, 'addedAt'>, playNow = true) =>
      send({ type: 'queue:add', item, playNow }),
    [send]
  );

  const removeQueueItem = useCallback(
    (itemId: string) => send({ type: 'queue:remove', itemId }),
    [send]
  );

  const reorderQueue = useCallback(
    (fromIndex: number, toIndex: number) =>
      send({ type: 'queue:reorder', fromIndex, toIndex }),
    [send]
  );

  const clearQueue = useCallback(() => send({ type: 'queue:clear' }), [send]);

  const currentItem = queue.find((item) => item.id === playback.currentItemId) || null;
  const mobilePeers = room?.peers.filter((p) => p.role === 'mobile') || [];
  const tvConnected = room?.tvConnected ?? false;

  return {
    status,
    room,
    selfPeerId,
    queue,
    playback,
    currentItem,
    mobilePeers,
    tvConnected,
    send,
    sendCommand,
    addQueueItem,
    removeQueueItem,
    reorderQueue,
    clearQueue,
  };
}
