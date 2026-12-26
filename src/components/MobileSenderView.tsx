import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  ChevronLeft,
  ChevronRight,
  Film,
  Image as ImageIcon,
  Link2,
  ListVideo,
  Maximize2,
  MonitorUp,
  Music,
  Pause,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCastSocket } from '../hooks/useCastSocket.ts';
import {
  formatFileSize,
  formatTime,
  getOrCreateDeviceName,
  inferMediaFromUrl,
  isValidRoomCode,
  mediaTypeLabel,
  saveDeviceName,
} from '../lib/mediaUtils.ts';
import type { MediaItem, MediaType, ServerMessage } from '../shared/types.ts';

type SenderTab = 'cast' | 'remote' | 'queue';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

interface MobileSenderViewProps {
  initialCode: string;
  onCodeChange: (code: string) => void;
  onBackHome: () => void;
}

function MediaIcon({ type, className = 'w-5 h-5' }: { type: MediaType; className?: string }) {
  switch (type) {
    case 'video':
    case 'youtube':
      return <Film className={className} />;
    case 'audio':
      return <Music className={className} />;
    case 'image':
      return <ImageIcon className={className} />;
    case 'stream':
      return <Radio className={className} />;
  }
}

export function MobileSenderView({
  initialCode,
  onCodeChange,
  onBackHome,
}: MobileSenderViewProps) {
  const [pairedCode, setPairedCode] = useState<string | null>(
    isValidRoomCode(initialCode) ? initialCode : null
  );
  const [codeDraft, setCodeDraft] = useState(isValidRoomCode(initialCode) ? initialCode : '');
  const [pairError, setPairError] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);

  const [deviceName, setDeviceName] = useState(() => getOrCreateDeviceName('mobile'));
  const [activeTab, setActiveTab] = useState<SenderTab>('cast');

  // Upload state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadPlayNow, setUploadPlayNow] = useState(true);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // URL form
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');

  // Local scrub preview
  const [scrubbingTime, setScrubbingTime] = useState<number | null>(null);

  // WebRTC live casting
  const [mirrorMode, setMirrorMode] = useState<'off' | 'camera' | 'screen'>('off');
  const [mirrorSupportedScreen, setMirrorSupportedScreen] = useState(false);
  const localStreamRef = useRef<MediaStream | null>(null);
  const localPreviewRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);

  useEffect(() => {
    setMirrorSupportedScreen(
      typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices)
    );
  }, []);

  const flash = useCallback((kind: 'ok' | 'err', text: string) => {
    setFeedback({ kind, text });
    window.setTimeout(() => {
      setFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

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
    tvConnected,
    send,
    sendCommand,
    addQueueItem,
    removeQueueItem,
    reorderQueue,
    clearQueue,
  } = useCastSocket({
    code: pairedCode,
    role: 'mobile',
    name: deviceName,
    onRtcSignal: (msg) => handleRtcSignalRef.current(msg),
    onError: (msg) => flash('err', msg),
  });

  const stopLiveMirror = useCallback(
    (notifyServer = true) => {
      if (pcRef.current) {
        pcRef.current.close();
        pcRef.current = null;
      }
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          track.stop();
        }
        localStreamRef.current = null;
      }
      setMirrorMode('off');
      if (notifyServer) {
        send({ type: 'rtc:stop' });
      }
    },
    [send]
  );

  useEffect(() => {
    return () => {
      if (pcRef.current) pcRef.current.close();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  useEffect(() => {
    handleRtcSignalRef.current = async (msg) => {
      if (msg.type === 'rtc:answer' && pcRef.current) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        } catch {
          flash('err', 'No se pudo completar la conexión de video en vivo.');
        }
      } else if (msg.type === 'rtc:ice' && pcRef.current) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          // ignore
        }
      } else if (msg.type === 'rtc:stop' && mirrorMode !== 'off') {
        stopLiveMirror(false);
      }
    };
  }, [flash, mirrorMode, stopLiveMirror]);

  useEffect(() => {
    if (localPreviewRef.current && localStreamRef.current) {
      localPreviewRef.current.srcObject = localStreamRef.current;
    }
  }, [mirrorMode]);

  const startLiveMirror = async (kind: 'camera' | 'screen') => {
    if (!pairedCode) return;
    if (!tvConnected) {
      flash('err', 'Abre TeleCast en tu TV antes de iniciar la transmisión en vivo.');
      return;
    }
    stopLiveMirror(true);

    try {
      const stream =
        kind === 'camera'
          ? await navigator.mediaDevices.getUserMedia({
              video: { facingMode: 'environment' },
              audio: true,
            })
          : await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: true,
            });

      localStreamRef.current = stream;
      setMirrorMode(kind);

      const label =
        kind === 'camera'
          ? `Cámara · ${deviceName}`
          : `Pantalla · ${deviceName}`;

      send({ type: 'rtc:start', label });

      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
        track.onended = () => {
          stopLiveMirror(true);
        };
      });

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          send({
            type: 'rtc:ice',
            candidate: event.candidate.toJSON(),
          });
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      send({ type: 'rtc:offer', sdp: offer });

      setActiveTab('remote');
      flash('ok', kind === 'camera' ? 'Transmitiendo cámara al TV.' : 'Compartiendo pantalla en el TV.');
    } catch {
      stopLiveMirror(false);
      flash(
        'err',
        kind === 'camera'
          ? 'Permiso de cámara denegado o no disponible.'
          : 'Este navegador no permite compartir pantalla desde este dispositivo.'
      );
    }
  };

  const handlePairSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeDraft.replace(/\D/g, '').slice(0, 4);
    if (!isValidRoomCode(cleaned)) {
      setPairError('Ingresa los 4 dígitos que muestra tu Smart TV.');
      return;
    }
    setPairError(null);
    setIsJoining(true);
    try {
      const res = await fetch(`/api/rooms/${cleaned}`);
      if (!res.ok) {
        // Still allow joining (creates room if user wants to open TV right after)
        setPairError('Aún no detectamos un TV con ese código, pero abriremos la sala.');
      }
      setPairedCode(cleaned);
      onCodeChange(cleaned);
      saveDeviceName('mobile', deviceName);
    } catch {
      setPairedCode(cleaned);
      onCodeChange(cleaned);
    } finally {
      setIsJoining(false);
    }
  };

  const handleFileUpload = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0 || !pairedCode) return;
    const files = Array.from(fileList).slice(0, 10);

    const formData = new FormData();
    files.forEach((f) => formData.append('files', f));
    formData.append('autoplay', uploadPlayNow ? 'true' : 'false');
    formData.append('addedBy', deviceName);

    setUploading(true);
    setUploadProgress(0);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/rooms/${pairedCode}/upload`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        setUploadProgress(Math.round((event.loaded / event.total) * 100));
      }
    };

    xhr.onload = () => {
      setUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (xhr.status >= 200 && xhr.status < 300) {
        const count = files.length;
        flash(
          'ok',
          count === 1
            ? uploadPlayNow
              ? 'Enviado y reproduciendo en el TV.'
              : 'Archivo agregado a la cola.'
            : `${count} archivos enviados al TV.`
        );
        if (uploadPlayNow) setActiveTab('remote');
      } else {
        try {
          const parsed = JSON.parse(xhr.responseText) as { error?: string };
          flash('err', parsed.error || 'No se pudo subir el archivo.');
        } catch {
          flash('err', 'No se pudo subir el archivo.');
        }
      }
    };

    xhr.onerror = () => {
      setUploading(false);
      setUploadProgress(0);
      flash('err', 'Error de red al subir el archivo.');
    };

    xhr.send(formData);
  };

  const handleUrlCast = (e: React.FormEvent, playNow: boolean) => {
    e.preventDefault();
    const inferred = inferMediaFromUrl(urlInput);
    if (!inferred) {
      flash('err', 'Ingresa un enlace válido (YouTube o dirección http/https directa).');
      return;
    }

    const newItem: Omit<MediaItem, 'addedAt'> = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      type: inferred.type,
      title: titleInput.trim() || inferred.title,
      url: inferred.url,
      youtubeId: inferred.youtubeId,
      addedBy: deviceName,
    };

    const sent = addQueueItem(newItem, playNow);
    if (!sent) {
      flash('err', 'Sin conexión. Espera un momento e inténtalo de nuevo.');
      return;
    }

    setUrlInput('');
    setTitleInput('');
    flash(
      'ok',
      playNow ? `Reproduciendo ${mediaTypeLabel(inferred.type)} en el TV.` : 'Enlace agregado a la cola.'
    );
    if (playNow) setActiveTab('remote');
  };

  const inferredPreview = urlInput.trim() ? inferMediaFromUrl(urlInput) : null;

  // PAIRING VIEW
  if (!pairedCode) {
    return (
      <div className="min-h-screen bg-[#0B0C0F] text-[#F4F3EF] flex flex-col">
        <header className="flex items-center justify-between px-5 sm:px-8 h-14 border-b border-white/[0.08]">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center gap-2 text-sm text-[#9DA3AE] hover:text-[#F4F3EF] min-h-[44px] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="font-display font-semibold text-base text-[#F4F3EF]">TeleCast</span>
          </button>
          <span className="text-xs text-[#9DA3AE] whitespace-nowrap">Emisor móvil</span>
        </header>

        <main className="flex-1 flex items-center justify-center px-5 py-10">
          <div className="w-full max-w-md space-y-8">
            <div className="space-y-2.5 text-center sm:text-left">
              <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#F4F3EF]">
                Conecta con tu Smart TV
              </h1>
              <p className="text-sm sm:text-base text-[#9DA3AE] leading-relaxed">
                Escribe el código de 4 dígitos que aparece en la pantalla del televisor para empezar a transmitir.
              </p>
            </div>

            <form onSubmit={handlePairSubmit} className="space-y-5">
              <div className="space-y-2">
                <label htmlFor="tv-code-input" className="block text-xs font-medium text-[#9DA3AE]">
                  Código del TV
                </label>
                <input
                  id="tv-code-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={4}
                  placeholder="4829"
                  value={codeDraft}
                  onChange={(e) => {
                    setCodeDraft(e.target.value.replace(/\D/g, '').slice(0, 4));
                    if (pairError) setPairError(null);
                  }}
                  className="w-full h-16 px-4 text-center font-mono tabular-nums text-3xl tracking-[0.35em] bg-[#13151B] border border-white/15 rounded-xl text-[#F4F3EF] placeholder:text-white/20 focus:border-[#E59F3D] focus:outline-none"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="device-name-input" className="block text-xs font-medium text-[#9DA3AE]">
                  Nombre de tu celular
                </label>
                <input
                  id="device-name-input"
                  type="text"
                  maxLength={40}
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  className="w-full h-12 px-4 text-sm bg-[#13151B] border border-white/15 rounded-xl text-[#F4F3EF] focus:border-[#E59F3D] focus:outline-none"
                />
              </div>

              {pairError && (
                <p className="text-xs text-[#E59F3D]">{pairError}</p>
              )}

              <button
                type="submit"
                disabled={isJoining || codeDraft.replace(/\D/g, '').length !== 4}
                className="w-full min-h-[48px] px-6 py-3 bg-[#E59F3D] text-[#0B0C0F] font-semibold text-sm rounded-xl hover:bg-[#EEAC4E] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                {isJoining ? 'Conectando…' : 'Conectar al TV'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  const displayedTime = scrubbingTime !== null ? scrubbingTime : playback.currentTime;
  const castPanel = (
    <div className="space-y-6">
      {/* 1. Local file upload */}
      <section className="rounded-2xl bg-[#13151B] border border-white/[0.08] p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
            Archivos de tu celular
          </h2>
          <p className="text-sm text-[#9DA3AE]">
            Videos, fotos y música en MP4, WebM, MP3, M4A, JPG, PNG o WebP (hasta 200 MB).
          </p>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,image/*,audio/*"
          multiple
          onChange={(e) => handleFileUpload(e.target.files)}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="w-full min-h-[96px] px-4 py-6 rounded-xl border border-dashed border-white/20 bg-[#0B0C0F]/60 hover:border-[#E59F3D] hover:bg-[#E59F3D]/[0.04] transition-colors flex flex-col items-center justify-center gap-2 text-center"
        >
          <Upload className="w-6 h-6 text-[#E59F3D]" />
          <span className="text-sm font-medium text-[#F4F3EF]">
            {uploading ? `Subiendo… ${uploadProgress}%` : 'Elegir videos, fotos o música'}
          </span>
          <span className="text-xs text-[#9DA3AE]">
            Puedes seleccionar varias fotos para una presentación
          </span>
        </button>

        {uploading && (
          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-[#E59F3D] transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        <label className="flex items-center gap-3 text-sm text-[#F4F3EF]/85 cursor-pointer min-h-[44px]">
          <input
            type="checkbox"
            checked={uploadPlayNow}
            onChange={(e) => setUploadPlayNow(e.target.checked)}
            className="w-4 h-4 accent-[#E59F3D]"
          />
          <span>Reproducir en el TV apenas termine de subir</span>
        </label>
      </section>

      {/* 2. URL / YouTube */}
      <section className="rounded-2xl bg-[#13151B] border border-white/[0.08] p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
            Enviar enlace
          </h2>
          <p className="text-sm text-[#9DA3AE]">
            Pega un link de YouTube o un enlace directo a un video, audio o imagen.
          </p>
        </div>

        <form onSubmit={(e) => handleUrlCast(e, true)} className="space-y-3">
          <div className="relative">
            <Link2 className="w-4 h-4 text-[#9DA3AE] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://youtube.com/watch?v=…"
              className="w-full h-12 pl-10 pr-4 text-sm bg-[#0B0C0F] border border-white/15 rounded-xl text-[#F4F3EF] placeholder:text-[#9DA3AE]/60 focus:border-[#E59F3D] focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={titleInput}
            onChange={(e) => setTitleInput(e.target.value)}
            maxLength={80}
            placeholder="Título opcional"
            className="w-full h-11 px-4 text-sm bg-[#0B0C0F] border border-white/15 rounded-xl text-[#F4F3EF] placeholder:text-[#9DA3AE]/60 focus:border-[#E59F3D] focus:outline-none"
          />

          {inferredPreview && (
            <p className="text-xs text-[#9DA3AE]">
              Detectado: {mediaTypeLabel(inferredPreview.type)} · {titleInput.trim() || inferredPreview.title}
            </p>
          )}

          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="submit"
              disabled={!inferredPreview}
              className="flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 bg-[#E59F3D] text-[#0B0C0F] font-semibold text-sm rounded-xl hover:bg-[#EEAC4E] disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Send className="w-4 h-4" />
              Transmitir
            </button>
            <button
              type="button"
              disabled={!inferredPreview}
              onClick={(e) => handleUrlCast(e, false)}
              className="flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 bg-[#0B0C0F] border border-white/15 text-[#F4F3EF] font-medium text-sm rounded-xl hover:border-[#E59F3D] disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              Añadir a cola
            </button>
          </div>
        </form>
      </section>

      {/* 3. Live mirror (Camera / Screen) */}
      <section className="rounded-2xl bg-[#13151B] border border-white/[0.08] p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
            Transmisión en vivo
          </h2>
          <p className="text-sm text-[#9DA3AE]">
            Envía tu cámara o pantalla directamente al navegador del Smart TV.
          </p>
        </div>

        {mirrorMode !== 'off' ? (
          <div className="space-y-3">
            <video
              ref={localPreviewRef}
              muted
              autoPlay
              playsInline
              className="w-full max-h-56 rounded-xl bg-black object-cover"
            />
            <button
              type="button"
              onClick={() => stopLiveMirror(true)}
              className="w-full flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 bg-red-500/20 border border-red-400/40 text-red-200 font-medium text-sm rounded-xl hover:bg-red-500/30 transition-colors"
            >
              <Square className="w-4 h-4 fill-current" />
              Detener transmisión en vivo
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => startLiveMirror('camera')}
              className="flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 bg-[#0B0C0F] border border-white/15 text-[#F4F3EF] text-sm font-medium rounded-xl hover:border-[#E59F3D] transition-colors whitespace-nowrap"
            >
              <Camera className="w-4 h-4 text-[#E59F3D]" />
              Transmitir cámara
            </button>
            <button
              type="button"
              onClick={() => startLiveMirror('screen')}
              disabled={!mirrorSupportedScreen}
              className="flex items-center justify-center gap-2 min-h-[46px] px-4 py-2.5 bg-[#0B0C0F] border border-white/15 text-[#F4F3EF] text-sm font-medium rounded-xl hover:border-[#E59F3D] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
            >
              <MonitorUp className="w-4 h-4 text-[#E59F3D]" />
              Compartir pantalla
            </button>
          </div>
        )}
        {!mirrorSupportedScreen && mirrorMode === 'off' && (
          <p className="text-xs text-[#9DA3AE]">
            Tu navegador móvil actual no admite compartir pantalla web; puedes subir videos/fotos o usar la cámara en vivo.
          </p>
        )}
      </section>
    </div>
  );

  const remotePanel = (
    <section className="rounded-2xl bg-[#13151B] border border-white/[0.08] p-5 sm:p-6 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-xs text-[#9DA3AE]">
            {playback.mirrorActive
              ? 'Transmisión en vivo'
              : currentItem
                ? `${mediaTypeLabel(currentItem.type)} · ${playback.status === 'playing' ? 'Reproduciendo' : playback.status === 'paused' ? 'En pausa' : 'Listo'}`
                : 'En espera'}
          </p>
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#F4F3EF] truncate">
            {playback.mirrorActive
              ? playback.mirrorLabel || 'Cámara o pantalla'
              : currentItem
                ? currentItem.title
                : 'Nada reproduciéndose'}
          </h2>
        </div>

        {(currentItem || playback.mirrorActive) && (
          <button
            type="button"
            onClick={() => {
              if (playback.mirrorActive) stopLiveMirror(true);
              sendCommand({ type: 'stop' });
            }}
            className="flex items-center gap-1.5 min-h-[40px] px-3 text-xs font-medium text-[#F4F3EF]/85 bg-[#0B0C0F] border border-white/15 rounded-lg hover:border-[#E59F3D] shrink-0 whitespace-nowrap"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            Detener
          </button>
        )}
      </div>

      {/* Scrub bar for video/audio */}
      {!playback.mirrorActive &&
        currentItem &&
        (currentItem.type === 'video' || currentItem.type === 'audio') && (
          <div className="space-y-2">
            <input
              type="range"
              className="cast-slider w-full"
              min={0}
              max={playback.duration > 0 ? playback.duration : 1}
              step={0.5}
              value={Math.min(displayedTime, playback.duration > 0 ? playback.duration : 1)}
              onChange={(e) => setScrubbingTime(Number(e.target.value))}
              onMouseUp={() => {
                if (scrubbingTime !== null) {
                  sendCommand({ type: 'seek', time: scrubbingTime });
                  setScrubbingTime(null);
                }
              }}
              onTouchEnd={() => {
                if (scrubbingTime !== null) {
                  sendCommand({ type: 'seek', time: scrubbingTime });
                  setScrubbingTime(null);
                }
              }}
              aria-label="Posición de reproducción"
            />
            <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#9DA3AE]">
              <span>{formatTime(displayedTime)}</span>
              <span>{formatTime(playback.duration)}</span>
            </div>
          </div>
        )}

      {/* Main transport buttons */}
      <div className="flex items-center justify-center gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => sendCommand({ type: 'prev' })}
          disabled={queue.length < 2}
          className="flex items-center justify-center w-12 h-12 rounded-xl bg-[#0B0C0F] border border-white/10 hover:border-[#E59F3D] disabled:opacity-35 transition-colors"
          aria-label="Anterior"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => sendCommand({ type: 'seekRelative', delta: -10 })}
          disabled={!currentItem || (currentItem.type !== 'video' && currentItem.type !== 'audio')}
          className="flex items-center justify-center w-12 h-12 rounded-xl bg-[#0B0C0F] border border-white/10 hover:border-[#E59F3D] disabled:opacity-35 transition-colors"
          aria-label="Retroceder 10 segundos"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => sendCommand({ type: 'toggle' })}
          disabled={!currentItem && !playback.mirrorActive}
          className="flex items-center justify-center w-16 h-16 rounded-2xl bg-[#E59F3D] text-[#0B0C0F] hover:bg-[#EEAC4E] disabled:opacity-40 transition-colors"
          aria-label={playback.status === 'playing' ? 'Pausar' : 'Reproducir'}
        >
          {playback.status === 'playing' ? (
            <Pause className="w-7 h-7 fill-current" />
          ) : (
            <Play className="w-7 h-7 fill-current ml-0.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => sendCommand({ type: 'seekRelative', delta: 10 })}
          disabled={!currentItem || (currentItem.type !== 'video' && currentItem.type !== 'audio')}
          className="flex items-center justify-center w-12 h-12 rounded-xl bg-[#0B0C0F] border border-white/10 hover:border-[#E59F3D] disabled:opacity-35 transition-colors"
          aria-label="Adelantar 10 segundos"
        >
          <RotateCw className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => sendCommand({ type: 'next' })}
          disabled={queue.length < 2}
          className="flex items-center justify-center w-12 h-12 rounded-xl bg-[#0B0C0F] border border-white/10 hover:border-[#E59F3D] disabled:opacity-35 transition-colors"
          aria-label="Siguiente"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Photo controls */}
      {currentItem?.type === 'image' && (
        <div className="pt-4 border-t border-white/[0.08] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#9DA3AE]">Opciones de foto</span>
            <button
              type="button"
              onClick={() => sendCommand({ type: 'rotate', delta: 90 })}
              className="flex items-center gap-1.5 min-h-[40px] px-3.5 text-xs font-medium bg-[#0B0C0F] border border-white/15 rounded-lg hover:border-[#E59F3D]"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Girar 90°
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2.5 text-sm text-[#F4F3EF]/85 cursor-pointer min-h-[40px]">
              <input
                type="checkbox"
                checked={playback.slideshowAuto}
                onChange={(e) =>
                  sendCommand({
                    type: 'slideshow',
                    auto: e.target.checked,
                    intervalSec: playback.slideshowIntervalSec,
                  })
                }
                className="w-4 h-4 accent-[#E59F3D]"
              />
              <span>Pasar fotos automáticamente</span>
            </label>
            <div className="flex items-center gap-1 bg-[#0B0C0F] p-1 rounded-lg">
              {[5, 8, 12, 20].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() =>
                    sendCommand({ type: 'slideshow', auto: true, intervalSec: sec })
                  }
                  className={`px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors ${
                    playback.slideshowIntervalSec === sec
                      ? 'bg-[#E59F3D] text-[#0B0C0F] font-semibold'
                      : 'text-[#9DA3AE] hover:text-[#F4F3EF]'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Volume */}
      <div className="pt-4 border-t border-white/[0.08] flex items-center gap-3">
        <button
          type="button"
          onClick={() => sendCommand({ type: 'mute', muted: !playback.muted })}
          className="flex items-center justify-center w-11 h-11 rounded-lg bg-[#0B0C0F] border border-white/10 hover:border-[#E59F3D] shrink-0"
          aria-label={playback.muted ? 'Activar sonido' : 'Silenciar'}
        >
          {playback.muted || playback.volume === 0 ? (
            <VolumeX className="w-5 h-5 text-[#E59F3D]" />
          ) : (
            <Volume2 className="w-5 h-5" />
          )}
        </button>
        <input
          type="range"
          className="cast-slider flex-1"
          min={0}
          max={1}
          step={0.02}
          value={playback.muted ? 0 : playback.volume}
          onChange={(e) => sendCommand({ type: 'volume', volume: Number(e.target.value) })}
          aria-label="Volumen del TV"
        />
        <span className="font-mono tabular-nums text-xs text-[#9DA3AE] w-10 text-right shrink-0">
          {playback.muted ? '0%' : `${Math.round(playback.volume * 100)}%`}
        </span>
      </div>

      {/* Quick TV system commands */}
      <div className="pt-4 border-t border-white/[0.08] grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => sendCommand({ type: 'fullscreen' })}
          className="flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 text-xs font-medium bg-[#0B0C0F] border border-white/10 rounded-xl hover:border-[#E59F3D] whitespace-nowrap"
        >
          <Maximize2 className="w-4 h-4 text-[#9DA3AE]" />
          Pantalla completa TV
        </button>
        <button
          type="button"
          onClick={() => sendCommand({ type: 'reloadTv' })}
          className="flex items-center justify-center gap-2 min-h-[44px] px-3 py-2 text-xs font-medium bg-[#0B0C0F] border border-white/10 rounded-xl hover:border-[#E59F3D] whitespace-nowrap"
        >
          <RefreshCw className="w-4 h-4 text-[#9DA3AE]" />
          Recargar TV
        </button>
      </div>
    </section>
  );

  const queuePanel = (
    <section className="rounded-2xl bg-[#13151B] border border-white/[0.08] p-5 sm:p-6 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-[#F4F3EF]">
            Cola de reproducción
          </h2>
          <p className="text-xs text-[#9DA3AE] tabular-nums">
            {queue.length} {queue.length === 1 ? 'elemento' : 'elementos'}
          </p>
        </div>
        {queue.length > 0 && (
          <button
            type="button"
            onClick={() => {
              clearQueue();
              flash('ok', 'Cola vaciada.');
            }}
            className="text-xs text-[#9DA3AE] hover:text-red-300 min-h-[40px] px-2 transition-colors whitespace-nowrap"
          >
            Vaciar cola
          </button>
        )}
      </div>

      {queue.length === 0 ? (
        <div className="py-10 text-center space-y-2 border-t border-white/[0.06]">
          <ListVideo className="w-8 h-8 text-[#9DA3AE]/60 mx-auto" />
          <p className="text-sm text-[#9DA3AE]">
            Aún no hay archivos en la cola. Sube un video, foto o pega un enlace para empezar.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {queue.map((item, idx) => {
            const isActive = item.id === playback.currentItemId && !playback.mirrorActive;
            return (
              <li key={item.id} className="flex items-center gap-3 py-3">
                <button
                  type="button"
                  onClick={() => {
                    sendCommand({ type: 'select', itemId: item.id });
                    setActiveTab('remote');
                  }}
                  className={`flex items-center justify-center w-10 h-10 rounded-lg shrink-0 transition-colors ${
                    isActive
                      ? 'bg-[#E59F3D] text-[#0B0C0F]'
                      : 'bg-[#0B0C0F] text-[#9DA3AE] hover:text-[#F4F3EF]'
                  }`}
                  aria-label={`Reproducir ${item.title}`}
                >
                  {isActive && playback.status === 'playing' ? (
                    <Play className="w-4 h-4 fill-current" />
                  ) : (
                    <MediaIcon type={item.type} className="w-4 h-4" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    sendCommand({ type: 'select', itemId: item.id });
                    setActiveTab('remote');
                  }}
                  className="flex-1 min-w-0 text-left"
                >
                  <div
                    className={`text-sm font-medium truncate ${
                      isActive ? 'text-[#E59F3D]' : 'text-[#F4F3EF]'
                    }`}
                  >
                    {item.title}
                  </div>
                  <div className="text-xs text-[#9DA3AE] truncate">
                    {mediaTypeLabel(item.type)}
                    {item.size ? ` · ${formatFileSize(item.size)}` : ''}
                    {item.addedBy ? ` · ${item.addedBy}` : ''}
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => reorderQueue(idx, idx - 1)}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-[#9DA3AE] hover:text-[#F4F3EF] disabled:opacity-25"
                    aria-label="Subir en la cola"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === queue.length - 1}
                    onClick={() => reorderQueue(idx, idx + 1)}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-[#9DA3AE] hover:text-[#F4F3EF] disabled:opacity-25"
                    aria-label="Bajar en la cola"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeQueueItem(item.id)}
                    className="w-9 h-9 flex items-center justify-center rounded-lg text-[#9DA3AE] hover:text-red-300"
                    aria-label={`Eliminar ${item.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );

  return (
    <div className="min-h-screen bg-[#0B0C0F] text-[#F4F3EF] flex flex-col">
      {/* Compact mobile-safe sticky header */}
      <header className="sticky top-0 z-30 h-14 bg-[#0B0C0F]/90 backdrop-blur-md border-b border-white/[0.08] px-4 sm:px-6 lg:px-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="flex items-center justify-center w-10 h-10 -ml-2 rounded-lg text-[#9DA3AE] hover:text-[#F4F3EF] shrink-0"
            aria-label="Volver al inicio"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="font-mono tabular-nums text-sm font-semibold text-[#F4F3EF] whitespace-nowrap">
            Sala {pairedCode}
          </span>
          <span className="hidden sm:inline text-[#9DA3AE]" aria-hidden="true">·</span>
          <div className="flex items-center gap-1.5 text-xs text-[#9DA3AE] whitespace-nowrap truncate">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                status !== 'connected'
                  ? 'bg-red-400'
                  : tvConnected
                    ? 'bg-emerald-400'
                    : 'bg-[#E59F3D]'
              }`}
            />
            <span>
              {status !== 'connected'
                ? 'Reconectando…'
                : tvConnected
                  ? 'TV conectado'
                  : 'Esperando TV'}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            stopLiveMirror(true);
            setPairedCode(null);
            onCodeChange('');
          }}
          className="text-xs font-medium text-[#9DA3AE] hover:text-[#F4F3EF] min-h-[40px] px-2 whitespace-nowrap shrink-0"
        >
          Cambiar TV
        </button>
      </header>

      {/* Inline feedback banner */}
      {feedback && (
        <div
          role="status"
          className={`px-4 py-2.5 text-xs sm:text-sm text-center border-b ${
            feedback.kind === 'ok'
              ? 'bg-[#E59F3D]/15 border-[#E59F3D]/30 text-[#F4F3EF]'
              : 'bg-red-500/15 border-red-400/30 text-red-100'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Main content: 2 columns on desktop, tabbed single column on mobile */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-6 pb-24 lg:pb-10">
        {/* Desktop 2-column layout */}
        <div className="hidden lg:grid lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7">{castPanel}</div>
          <div className="lg:col-span-5 space-y-6 lg:sticky lg:top-20">
            {remotePanel}
            {queuePanel}
          </div>
        </div>

        {/* Mobile / tablet tabbed view */}
        <div className="lg:hidden">
          {activeTab === 'cast' && castPanel}
          {activeTab === 'remote' && remotePanel}
          {activeTab === 'queue' && queuePanel}
        </div>
      </main>

      {/* Mobile bottom tab navigation (thumb zone) */}
      <nav
        aria-label="Navegación principal"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-[#0B0C0F]/95 backdrop-blur-md border-t border-white/[0.08] grid grid-cols-3 pb-safe"
      >
        <button
          type="button"
          onClick={() => setActiveTab('cast')}
          className={`flex flex-col items-center justify-center min-h-[56px] gap-1 text-[11px] font-medium transition-colors ${
            activeTab === 'cast' ? 'text-[#E59F3D]' : 'text-[#9DA3AE]'
          }`}
        >
          <Upload className="w-5 h-5" />
          <span>Transmitir</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('remote')}
          className={`flex flex-col items-center justify-center min-h-[56px] gap-1 text-[11px] font-medium transition-colors ${
            activeTab === 'remote' ? 'text-[#E59F3D]' : 'text-[#9DA3AE]'
          }`}
        >
          <SlidersHorizontal className="w-5 h-5" />
          <span>Control</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`flex flex-col items-center justify-center min-h-[56px] gap-1 text-[11px] font-medium transition-colors ${
            activeTab === 'queue' ? 'text-[#E59F3D]' : 'text-[#9DA3AE]'
          }`}
        >
          <ListVideo className="w-5 h-5" />
          <span className="tabular-nums">Cola ({queue.length})</span>
        </button>
      </nav>
    </div>
  );
}
