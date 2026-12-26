import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  Music,
  Pause,
  Play,
  RefreshCw,
  Smartphone,
  Square,
  Volume2,
  VolumeX,
  ArrowLeft,
  Radio,
} from 'lucide-react';
import { useCastSocket } from '../hooks/useCastSocket.ts';
import { QrCodeBox } from './QrCodeBox.tsx';
import { formatTime, getOrCreateDeviceName, mediaTypeLabel } from '../lib/mediaUtils.ts';
import type { RemoteAction, ServerMessage } from '../shared/types.ts';

const AMBIENT_IMAGES = [
  '/src/assets/images/ambient_horizon_1798304587793.jpg',
  '/src/assets/images/ambient_architecture_1798304588601.jpg',
  '/src/assets/images/tv_ambient_cinema_1798304587490.jpg',
];

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

interface TvReceiverViewProps {
  roomCode: string;
  onRegenerateCode: () => void;
  onBackHome: () => void;
}

export function TvReceiverView({
  roomCode,
  onRegenerateCode,
  onBackHome,
}: TvReceiverViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mirrorVideoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const mirrorSenderIdRef = useRef<string | null>(null);
  const osdTimerRef = useRef<number | null>(null);

  const [deviceName] = useState(() => getOrCreateDeviceName('tv'));
  const [ambientIdx, setAmbientIdx] = useState(0);
  const [clock, setClock] = useState(() => new Date());
  const [osdVisible, setOsdVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [mirrorStream, setMirrorStream] = useState<MediaStream | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const wakeOsd = useCallback(() => {
    setOsdVisible(true);
    if (osdTimerRef.current) window.clearTimeout(osdTimerRef.current);
    osdTimerRef.current = window.setTimeout(() => {
      setOsdVisible(false);
    }, 4500);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const el = (containerRef.current || document.documentElement) as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };

    const active = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
    try {
      if (active) {
        if (doc.exitFullscreen) void doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) void doc.webkitExitFullscreen();
      } else {
        if (el.requestFullscreen) void el.requestFullscreen();
        else if (el.webkitRequestFullscreen) void el.webkitRequestFullscreen();
      }
    } catch {
      showToast('Usa el botón de pantalla completa del navegador de tu TV.');
    }
  }, [showToast]);

  const closeMirrorConnection = useCallback(() => {
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    mirrorSenderIdRef.current = null;
    setMirrorStream(null);
  }, []);

  const postYouTubeCommand = useCallback((func: string, args: unknown[] = []) => {
    const iframe = youtubeIframeRef.current;
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        'https://www.youtube-nocookie.com'
      );
    } catch {
      // ignore
    }
  }, []);

  const handleRemoteActionRef = useRef<(action: RemoteAction) => void>(() => {});
  const handleRtcSignalRef = useRef<
    (
      msg: Extract<
        ServerMessage,
        { type: 'rtc:start' | 'rtc:stop' | 'rtc:offer' | 'rtc:answer' | 'rtc:ice' }
      >
    ) => void
  >(() => {});

  const {
    status,
    queue,
    playback,
    currentItem,
    mobilePeers,
    send,
    sendCommand,
  } = useCastSocket({
    code: roomCode,
    role: 'tv',
    name: deviceName,
    onRemoteExecute: (action) => {
      handleRemoteActionRef.current(action);
    },
    onRtcSignal: (msg) => {
      handleRtcSignalRef.current(msg);
    },
    onError: (msg) => showToast(msg),
  });

  // Update handler refs with latest DOM refs
  useEffect(() => {
    handleRemoteActionRef.current = (action: RemoteAction) => {
      wakeOsd();
      const mediaEl =
        currentItem?.type === 'audio' ? audioRef.current : videoRef.current;

      switch (action.type) {
        case 'play':
          setAutoplayBlocked(false);
          if (currentItem?.type === 'youtube') {
            postYouTubeCommand('playVideo');
          } else if (mediaEl) {
            mediaEl.play().catch(() => setAutoplayBlocked(true));
          }
          break;
        case 'pause':
          if (currentItem?.type === 'youtube') {
            postYouTubeCommand('pauseVideo');
          } else if (mediaEl) {
            mediaEl.pause();
          }
          break;
        case 'toggle':
          if (currentItem?.type === 'youtube') {
            postYouTubeCommand(playback.status === 'playing' ? 'pauseVideo' : 'playVideo');
          } else if (mediaEl) {
            if (mediaEl.paused) {
              mediaEl.play().catch(() => setAutoplayBlocked(true));
            } else {
              mediaEl.pause();
            }
          }
          break;
        case 'seek':
          if (currentItem?.type === 'youtube') {
            postYouTubeCommand('seekTo', [action.time, true]);
          } else if (mediaEl && Number.isFinite(action.time)) {
            try {
              mediaEl.currentTime = Math.max(0, action.time);
            } catch {
              // ignore seek errors before metadata load
            }
          }
          break;
        case 'seekRelative':
          if (mediaEl && Number.isFinite(action.delta)) {
            try {
              const target = Math.max(0, mediaEl.currentTime + action.delta);
              mediaEl.currentTime =
                Number.isFinite(mediaEl.duration) && mediaEl.duration > 0
                  ? Math.min(mediaEl.duration, target)
                  : target;
            } catch {
              // ignore
            }
          }
          break;
        case 'volume':
          if (mediaEl) {
            mediaEl.volume = Math.max(0, Math.min(1, action.volume));
            if (action.volume > 0) mediaEl.muted = false;
          }
          if (currentItem?.type === 'youtube') {
            postYouTubeCommand('setVolume', [Math.round(action.volume * 100)]);
          }
          break;
        case 'mute':
          if (mediaEl) mediaEl.muted = action.muted;
          if (currentItem?.type === 'youtube') {
            postYouTubeCommand(action.muted ? 'mute' : 'unMute');
          }
          break;
        case 'stop':
          closeMirrorConnection();
          setMediaError(null);
          setAutoplayBlocked(false);
          break;
        case 'fullscreen':
          toggleFullscreen();
          break;
        case 'reloadTv':
          window.location.reload();
          break;
        default:
          break;
      }
    };
  }, [currentItem, playback.status, postYouTubeCommand, closeMirrorConnection, toggleFullscreen, wakeOsd]);

  useEffect(() => {
    handleRtcSignalRef.current = async (msg) => {
      if (msg.type === 'rtc:stop') {
        closeMirrorConnection();
        return;
      }
      if (msg.type === 'rtc:start') {
        wakeOsd();
        showToast(`Recibiendo transmisión en vivo de ${msg.label}`);
        return;
      }
      if (msg.type === 'rtc:offer') {
        closeMirrorConnection();
        mirrorSenderIdRef.current = msg.fromPeerId;
        try {
          const pc = new RTCPeerConnection(RTC_CONFIG);
          pcRef.current = pc;

          pc.ontrack = (event) => {
            const [stream] = event.streams;
            if (stream) {
              setMirrorStream(stream);
            }
          };

          pc.onicecandidate = (event) => {
            if (event.candidate && mirrorSenderIdRef.current) {
              send({
                type: 'rtc:ice',
                targetPeerId: mirrorSenderIdRef.current,
                candidate: event.candidate.toJSON(),
              });
            }
          };

          pc.onconnectionstatechange = () => {
            if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected' || pc.connectionState === 'closed') {
              closeMirrorConnection();
            }
          };

          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          send({
            type: 'rtc:answer',
            targetPeerId: msg.fromPeerId,
            sdp: answer,
          });
        } catch {
          showToast('No se pudo iniciar la transmisión en vivo en este navegador.');
          closeMirrorConnection();
        }
        return;
      }
      if (msg.type === 'rtc:ice' && pcRef.current) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // ignore stale ice candidates
        }
      }
    };
  }, [closeMirrorConnection, send, showToast, wakeOsd]);

  // Attach mirror stream to video tag
  useEffect(() => {
    if (mirrorVideoRef.current && mirrorStream) {
      mirrorVideoRef.current.srcObject = mirrorStream;
      mirrorVideoRef.current.play().catch(() => setAutoplayBlocked(true));
    }
  }, [mirrorStream]);

  // Sync volume & mute to active HTML5 element
  useEffect(() => {
    const mediaEl = currentItem?.type === 'audio' ? audioRef.current : videoRef.current;
    if (mediaEl) {
      mediaEl.volume = Math.max(0, Math.min(1, playback.volume));
      mediaEl.muted = playback.muted;
    }
    if (mirrorVideoRef.current) {
      mirrorVideoRef.current.volume = Math.max(0, Math.min(1, playback.volume));
      mirrorVideoRef.current.muted = playback.muted;
    }
  }, [playback.volume, playback.muted, currentItem]);

  // Reset error & trigger autoplay on item change
  useEffect(() => {
    setMediaError(null);
    setAutoplayBlocked(false);
    wakeOsd();
  }, [currentItem?.id, wakeOsd]);

  // Auto-advance photo slideshow
  useEffect(() => {
    if (
      !currentItem ||
      currentItem.type !== 'image' ||
      !playback.slideshowAuto ||
      playback.status !== 'playing' ||
      queue.length < 2
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      sendCommand({ type: 'next' });
    }, playback.slideshowIntervalSec * 1000);
    return () => window.clearTimeout(timer);
  }, [currentItem, playback.slideshowAuto, playback.slideshowIntervalSec, playback.status, queue.length, sendCommand]);

  // Ambient backdrop rotation + clock
  useEffect(() => {
    const clockTimer = window.setInterval(() => setClock(new Date()), 15000);
    const bgTimer = window.setInterval(() => {
      setAmbientIdx((prev) => (prev + 1) % AMBIENT_IMAGES.length);
    }, 18000);
    return () => {
      window.clearInterval(clockTimer);
      window.clearInterval(bgTimer);
    };
  }, []);

  // Track fullscreen changes
  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Keyboard / Android TV D-Pad remote support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      wakeOsd();
      switch (e.key) {
        case ' ':
        case 'MediaPlayPause':
          if (currentItem) {
            e.preventDefault();
            sendCommand({ type: 'toggle' });
          }
          break;
        case 'ArrowRight':
          if (currentItem && (currentItem.type === 'video' || currentItem.type === 'audio')) {
            e.preventDefault();
            sendCommand({ type: 'seekRelative', delta: 10 });
          } else if (currentItem && currentItem.type === 'image') {
            sendCommand({ type: 'next' });
          }
          break;
        case 'ArrowLeft':
          if (currentItem && (currentItem.type === 'video' || currentItem.type === 'audio')) {
            e.preventDefault();
            sendCommand({ type: 'seekRelative', delta: -10 });
          } else if (currentItem && currentItem.type === 'image') {
            sendCommand({ type: 'prev' });
          }
          break;
        case 'ArrowUp':
          if (currentItem) {
            e.preventDefault();
            sendCommand({ type: 'volume', volume: Math.min(1, playback.volume + 0.1) });
          }
          break;
        case 'ArrowDown':
          if (currentItem) {
            e.preventDefault();
            sendCommand({ type: 'volume', volume: Math.max(0, playback.volume - 0.1) });
          }
          break;
        case 'm':
        case 'M':
          sendCommand({ type: 'mute', muted: !playback.muted });
          break;
        case 'f':
        case 'F':
          toggleFullscreen();
          break;
        case 'Escape':
          if (currentItem) sendCommand({ type: 'stop' });
          break;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentItem, playback.muted, playback.volume, sendCommand, toggleFullscreen, wakeOsd]);

  // Periodic telemetry sync from TV back to server
  const lastTelemetryRef = useRef(0);
  const handleTimeUpdate = useCallback(
    (el: HTMLMediaElement) => {
      const now = Date.now();
      if (now - lastTelemetryRef.current < 850) return;
      lastTelemetryRef.current = now;
      send({
        type: 'tv:telemetry',
        currentTime: el.currentTime || 0,
        duration: Number.isFinite(el.duration) ? el.duration : 0,
        status: el.paused ? 'paused' : 'playing',
        currentItemId: currentItem?.id ?? null,
      });
    },
    [send, currentItem?.id]
  );

  // Pair URL for QR code
  const pairUrl = useMemo(() => {
    const origin = window.location.origin;
    return `${origin}/?mode=mobile&code=${roomCode}`;
  }, [roomCode]);

  const hostDisplay = useMemo(() => window.location.host, []);

  const formattedClock = useMemo(() => {
    const time = clock.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', hour12: false });
    const date = clock.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'short' });
    return { time, date };
  }, [clock]);

  const spacedCode = roomCode.split('').join(' ');

  const isPlayingMedia = Boolean(playback.mirrorActive || mirrorStream || currentItem);
  const progressPct =
    playback.duration > 0 ? Math.min(100, (playback.currentTime / playback.duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      onMouseMove={wakeOsd}
      onClick={wakeOsd}
      className="relative w-full h-screen min-h-[540px] bg-[#0B0C0F] text-[#F4F3EF] overflow-hidden select-none"
    >
      {/* STANDBY / AMBIENT MODE */}
      {!isPlayingMedia && (
        <>
          {AMBIENT_IMAGES.map((src, idx) => (
            <img
              key={src}
              src={src}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-1000 ${
                idx === ambientIdx ? 'opacity-65' : 'opacity-0'
              }`}
            />
          ))}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0F] via-[#0B0C0F]/55 to-[#0B0C0F]/65" />

          {/* Top subtle TV bar */}
          <div className="relative z-10 flex items-center justify-between px-8 md:px-14 pt-8 md:pt-10">
            <div className="flex items-center gap-6">
              <button
                type="button"
                onClick={onBackHome}
                className="flex items-center gap-2 text-sm text-[#F4F3EF]/80 hover:text-[#F4F3EF] transition-colors whitespace-nowrap shrink-0 min-h-[44px] px-2 -ml-2 rounded-lg"
                title="Volver al inicio"
              >
                <ArrowLeft className="w-4 h-4" />
                <span className="font-display font-semibold text-lg tracking-tight text-[#F4F3EF]">
                  TeleCast
                </span>
              </button>
              <span className="hidden sm:inline text-sm text-[#9DA3AE] whitespace-nowrap">
                Receptor para Smart TV
              </span>
            </div>

            <div className="flex items-center gap-6">
              <div className="text-right">
                <div className="font-mono tabular-nums text-2xl md:text-3xl font-medium tracking-tight text-[#F4F3EF]">
                  {formattedClock.time}
                </div>
                <div className="text-xs md:text-sm text-[#9DA3AE] capitalize">
                  {formattedClock.date}
                </div>
              </div>
              <button
                type="button"
                onClick={toggleFullscreen}
                className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#13151B]/80 border border-white/10 text-[#F4F3EF] hover:border-[#E59F3D] transition-colors shrink-0"
                aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                title={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
              >
                {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {/* Main pairing anchor */}
          <div className="relative z-10 flex flex-col justify-end h-[calc(100%-120px)] px-8 md:px-14 pb-10 md:pb-14">
            <div className="flex flex-col md:flex-row md:items-end gap-8 md:gap-12 max-w-5xl">
              <QrCodeBox value={pairUrl} size={184} />

              <div className="space-y-4">
                <div className="flex items-center gap-2.5 text-sm text-[#F4F3EF]/85">
                  <span
                    className={`inline-block w-2 h-2 rounded-full ${
                      status === 'connected'
                        ? mobilePeers.length > 0
                          ? 'bg-emerald-400'
                          : 'bg-[#E59F3D]'
                        : 'bg-red-400'
                    }`}
                  />
                  <span>
                    {status !== 'connected'
                      ? 'Conectando con el servidor…'
                      : mobilePeers.length > 0
                        ? `${mobilePeers.length} ${mobilePeers.length === 1 ? 'celular conectado' : 'celulares conectados'}`
                        : 'Listo para recibir desde tu celular'}
                  </span>
                </div>

                <h1 className="font-display text-3xl md:text-5xl font-semibold tracking-tight text-[#F4F3EF] max-w-xl">
                  Escanea o ingresa este código en tu celular
                </h1>

                <div className="flex flex-wrap items-baseline gap-x-8 gap-y-2 pt-1">
                  <div
                    className="font-mono tabular-nums text-5xl md:text-7xl font-semibold tracking-[0.18em] text-[#E59F3D]"
                    aria-label={`Código de sala ${roomCode}`}
                  >
                    {spacedCode}
                  </div>
                  <div className="text-sm md:text-base text-[#9DA3AE] max-w-xs leading-relaxed">
                    Abre <span className="text-[#F4F3EF] font-medium break-all">{hostDisplay}</span> en tu celular y elige <span className="text-[#F4F3EF]">Celular</span>.
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={onRegenerateCode}
                    className="flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[#F4F3EF] bg-[#13151B]/85 border border-white/15 rounded-lg hover:border-[#E59F3D] transition-colors whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Nuevo código
                  </button>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[#0B0C0F] bg-[#E59F3D] rounded-lg hover:bg-[#EEAC4E] transition-colors whitespace-nowrap shrink-0"
                  >
                    {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                    {isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                  </button>
                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => sendCommand({ type: 'select', itemId: queue[0].id })}
                      className="flex items-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-[#F4F3EF] bg-[#13151B]/85 border border-white/15 rounded-lg hover:border-[#E59F3D] transition-colors whitespace-nowrap shrink-0"
                    >
                      <Play className="w-4 h-4" />
                      Reanudar cola ({queue.length})
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* LIVE WEBRTC MIRROR */}
      {(playback.mirrorActive || mirrorStream) && (
        <div className="relative w-full h-full bg-black flex items-center justify-center">
          <video
            ref={mirrorVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-contain"
          />
          {!mirrorStream && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-6">
              <Radio className="w-10 h-10 text-[#E59F3D]" />
              <p className="font-display text-2xl font-medium">
                Conectando transmisión en vivo…
              </p>
              <p className="text-sm text-[#9DA3AE]">
                {playback.mirrorLabel || 'Esperando señal de video desde tu celular'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* ACTIVE MEDIA PLAYBACK */}
      {!playback.mirrorActive && !mirrorStream && currentItem && (
        <div className="relative w-full h-full bg-black flex items-center justify-center">
          {currentItem.type === 'video' && (
            <video
              key={currentItem.id}
              ref={videoRef}
              src={currentItem.url}
              autoPlay
              playsInline
              preload="auto"
              onPlay={() => {
                setAutoplayBlocked(false);
                if (videoRef.current) handleTimeUpdate(videoRef.current);
              }}
              onPause={() => {
                if (videoRef.current) handleTimeUpdate(videoRef.current);
                setOsdVisible(true);
              }}
              onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget)}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                el.volume = playback.volume;
                el.muted = playback.muted;
                if (playback.currentTime > 1 && Number.isFinite(el.duration) && playback.currentTime < el.duration) {
                  try {
                    el.currentTime = playback.currentTime;
                  } catch {
                    // ignore
                  }
                }
                el.play().catch(() => setAutoplayBlocked(true));
                handleTimeUpdate(el);
              }}
              onEnded={() => send({ type: 'tv:ended', itemId: currentItem.id })}
              onError={() =>
                setMediaError(
                  'Este formato de video no se pudo reproducir en el navegador del TV. Prueba con MP4 (H.264).'
                )
              }
              className="w-full h-full object-contain"
              style={{
                transform: playback.rotation ? `rotate(${playback.rotation}deg)` : undefined,
              }}
            />
          )}

          {currentItem.type === 'image' && (
            <img
              key={currentItem.id}
              src={currentItem.url}
              alt={currentItem.title}
              referrerPolicy="no-referrer"
              onError={() => setMediaError('No se pudo cargar esta imagen.')}
              className="w-full h-full object-contain transition-transform duration-300"
              style={{
                transform: playback.rotation ? `rotate(${playback.rotation}deg)` : undefined,
              }}
            />
          )}

          {currentItem.type === 'audio' && (
            <div className="relative w-full h-full flex flex-col items-center justify-center px-8">
              <img
                src={AMBIENT_IMAGES[ambientIdx]}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-35 blur-md scale-105"
              />
              <div className="absolute inset-0 bg-[#0B0C0F]/65" />
              <div className="relative z-10 max-w-2xl text-center space-y-6">
                <div className="w-24 h-24 rounded-2xl bg-[#13151B]/90 border border-white/10 flex items-center justify-center mx-auto">
                  <Music className="w-11 h-11 text-[#E59F3D]" />
                </div>
                <div className="space-y-2">
                  <p className="text-sm text-[#9DA3AE]">
                    Reproduciendo audio · {currentItem.addedBy || 'Mi celular'}
                  </p>
                  <h2 className="font-display text-3xl md:text-5xl font-semibold text-[#F4F3EF]">
                    {currentItem.title}
                  </h2>
                </div>
                <audio
                  key={currentItem.id}
                  ref={audioRef}
                  src={currentItem.url}
                  autoPlay
                  onPlay={() => {
                    setAutoplayBlocked(false);
                    if (audioRef.current) handleTimeUpdate(audioRef.current);
                  }}
                  onPause={() => {
                    if (audioRef.current) handleTimeUpdate(audioRef.current);
                    setOsdVisible(true);
                  }}
                  onTimeUpdate={(e) => handleTimeUpdate(e.currentTarget)}
                  onLoadedMetadata={(e) => {
                    const el = e.currentTarget;
                    el.volume = playback.volume;
                    el.muted = playback.muted;
                    el.play().catch(() => setAutoplayBlocked(true));
                    handleTimeUpdate(el);
                  }}
                  onEnded={() => send({ type: 'tv:ended', itemId: currentItem.id })}
                  onError={() =>
                    setMediaError('No se pudo reproducir este archivo de audio en el TV.')
                  }
                />
              </div>
            </div>
          )}

          {currentItem.type === 'youtube' && currentItem.youtubeId && (
            <iframe
              key={currentItem.id}
              ref={youtubeIframeRef}
              src={`https://www.youtube-nocookie.com/embed/${currentItem.youtubeId}?autoplay=1&rel=0&modestbranding=1&enablejsapi=1&playsinline=1`}
              title={currentItem.title}
              allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
              allowFullScreen
              className="w-full h-full border-0"
            />
          )}

          {/* Autoplay blocked helper for Android 7 Chrome */}
          {autoplayBlocked && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0B0C0F]/80 px-6 text-center gap-5">
              <p className="font-display text-2xl font-medium max-w-md">
                Pulsa OK o toca la pantalla para activar video y audio en el TV
              </p>
              <button
                type="button"
                onClick={() => {
                  const el = currentItem.type === 'audio' ? audioRef.current : videoRef.current;
                  if (el) {
                    el.play()
                      .then(() => setAutoplayBlocked(false))
                      .catch(() => {
                        el.muted = true;
                        el.play().catch(() => {});
                        setAutoplayBlocked(false);
                      });
                  }
                }}
                className="flex items-center gap-2 min-h-[52px] px-7 py-3 bg-[#E59F3D] text-[#0B0C0F] rounded-xl font-semibold text-base hover:bg-[#EEAC4E] transition-colors"
              >
                <Play className="w-5 h-5 fill-current" />
                Iniciar reproducción
              </button>
            </div>
          )}

          {/* Media load error */}
          {mediaError && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0B0C0F]/90 px-8 text-center gap-4">
              <p className="font-display text-2xl font-medium text-[#F4F3EF]">
                No se pudo reproducir este archivo
              </p>
              <p className="text-sm text-[#9DA3AE] max-w-md">{mediaError}</p>
              <div className="flex items-center gap-3 pt-2">
                {queue.length > 1 && (
                  <button
                    type="button"
                    onClick={() => sendCommand({ type: 'next' })}
                    className="min-h-[44px] px-5 py-2 bg-[#E59F3D] text-[#0B0C0F] rounded-lg font-semibold text-sm"
                  >
                    Siguiente en la cola
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => sendCommand({ type: 'stop' })}
                  className="min-h-[44px] px-5 py-2 bg-[#13151B] border border-white/15 text-[#F4F3EF] rounded-lg text-sm font-medium"
                >
                  Volver a espera
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* AUTO-HIDING OSD OVERLAY DURING PLAYBACK */}
      {isPlayingMedia && (
        <div
          className={`absolute inset-x-0 bottom-0 z-20 transition-opacity duration-300 ${
            osdVisible || playback.status === 'paused'
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="bg-gradient-to-t from-[#0B0C0F]/95 via-[#0B0C0F]/75 to-transparent pt-20 pb-8 px-8 md:px-14">
            <div className="max-w-5xl mx-auto space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#9DA3AE] mb-1">
                    <span>
                      {playback.mirrorActive || mirrorStream
                        ? 'En vivo'
                        : currentItem
                          ? mediaTypeLabel(currentItem.type)
                          : ''}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>Sala {roomCode}</span>
                    {currentItem?.addedBy && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{currentItem.addedBy}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-xl md:text-3xl font-semibold text-[#F4F3EF] truncate">
                    {playback.mirrorActive || mirrorStream
                      ? playback.mirrorLabel || 'Transmisión desde celular'
                      : currentItem?.title}
                  </h2>
                </div>

                {!playback.mirrorActive &&
                  !mirrorStream &&
                  currentItem &&
                  (currentItem.type === 'video' || currentItem.type === 'audio') && (
                    <div className="font-mono tabular-nums text-sm text-[#F4F3EF]/85 whitespace-nowrap shrink-0">
                      {formatTime(playback.currentTime)} / {formatTime(playback.duration)}
                    </div>
                  )}
              </div>

              {/* Thin progress bar */}
              {!playback.mirrorActive &&
                !mirrorStream &&
                currentItem &&
                (currentItem.type === 'video' || currentItem.type === 'audio') && (
                  <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-[#E59F3D] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                )}

              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  {queue.length > 1 && (
                    <button
                      type="button"
                      onClick={() => sendCommand({ type: 'prev' })}
                      className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#13151B]/85 border border-white/10 hover:border-[#E59F3D]"
                      aria-label="Anterior"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => sendCommand({ type: 'toggle' })}
                    className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#E59F3D] text-[#0B0C0F] hover:bg-[#EEAC4E]"
                    aria-label={playback.status === 'playing' ? 'Pausar' : 'Reproducir'}
                  >
                    {playback.status === 'playing' ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current" />
                    )}
                  </button>
                  {queue.length > 1 && (
                    <button
                      type="button"
                      onClick={() => sendCommand({ type: 'next' })}
                      className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#13151B]/85 border border-white/10 hover:border-[#E59F3D]"
                      aria-label="Siguiente"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => sendCommand({ type: 'mute', muted: !playback.muted })}
                    className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#13151B]/85 border border-white/10 hover:border-[#E59F3D]"
                    aria-label={playback.muted ? 'Activar sonido' : 'Silenciar'}
                  >
                    {playback.muted ? (
                      <VolumeX className="w-5 h-5" />
                    ) : (
                      <Volume2 className="w-5 h-5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendCommand({ type: 'stop' })}
                    className="flex items-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#13151B]/85 border border-white/10 hover:border-[#E59F3D] text-sm font-medium whitespace-nowrap"
                  >
                    <Square className="w-4 h-4 fill-current" />
                    Detener
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <span className="hidden sm:flex items-center gap-1.5 text-xs text-[#9DA3AE] whitespace-nowrap">
                    <Smartphone className="w-4 h-4" />
                    {mobilePeers.length}
                  </span>
                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#13151B]/85 border border-white/10 hover:border-[#E59F3D]"
                    aria-label={isFullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
                  >
                    {isFullscreen ? (
                      <Minimize2 className="w-5 h-5" />
                    ) : (
                      <Maximize2 className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subtle toast notification */}
      {toast && (
        <div
          role="status"
          className="fixed top-6 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-lg bg-[#191C24] border border-white/15 text-sm text-[#F4F3EF] shadow-xl max-w-[90vw] text-center"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
