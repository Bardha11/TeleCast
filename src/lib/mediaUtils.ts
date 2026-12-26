import type { MediaType } from '../shared/types.ts';

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const sStr = s < 10 ? `0${s}` : `${s}`;
  if (h > 0) {
    const mStr = m < 10 ? `0${m}` : `${m}`;
    return `${h}:${mStr}:${sStr}`;
  }
  return `${m}:${sStr}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function isValidRoomCode(code: string): boolean {
  return /^\d{4}$/.test(code.trim());
}

export function extractYouTubeId(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  let candidate: string | null = null;

  if (host === 'youtu.be') {
    candidate = parsed.pathname.split('/').filter(Boolean)[0] || null;
  } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch') {
      candidate = parsed.searchParams.get('v');
    } else if (parsed.pathname.startsWith('/embed/')) {
      candidate = parsed.pathname.split('/')[2] || null;
    } else if (parsed.pathname.startsWith('/shorts/')) {
      candidate = parsed.pathname.split('/')[2] || null;
    } else if (parsed.pathname.startsWith('/live/')) {
      candidate = parsed.pathname.split('/')[2] || null;
    }
  }

  if (candidate && /^[A-Za-z0-9_-]{11}$/.test(candidate)) {
    return candidate;
  }
  return null;
}

export function sanitizeHttpUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function inferMediaFromUrl(rawUrl: string): {
  type: MediaType;
  url: string;
  youtubeId?: string;
  title: string;
} | null {
  const cleanUrl = sanitizeHttpUrl(rawUrl);
  if (!cleanUrl) return null;

  const ytId = extractYouTubeId(cleanUrl);
  if (ytId) {
    return {
      type: 'youtube',
      url: `https://www.youtube-nocookie.com/embed/${ytId}`,
      youtubeId: ytId,
      title: 'Video de YouTube',
    };
  }

  let pathname = '';
  let hostname = '';
  try {
    const parsed = new URL(cleanUrl);
    pathname = parsed.pathname.toLowerCase();
    hostname = parsed.hostname.replace(/^www\./, '');
  } catch {
    return null;
  }

  const lastSegment = pathname.split('/').filter(Boolean).pop() || '';
  const decodedName = (() => {
    try {
      return decodeURIComponent(lastSegment).replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
    } catch {
      return '';
    }
  })();

  if (/\.(jpg|jpeg|png|gif|webp|bmp|avif)$/i.test(pathname)) {
    return {
      type: 'image',
      url: cleanUrl,
      title: decodedName || `Imagen de ${hostname}`,
    };
  }

  if (/\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(pathname)) {
    return {
      type: 'audio',
      url: cleanUrl,
      title: decodedName || `Audio de ${hostname}`,
    };
  }

  return {
    type: 'video',
    url: cleanUrl,
    title: decodedName || `Video de ${hostname}`,
  };
}

export function mediaTypeLabel(type: MediaType): string {
  switch (type) {
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'image':
      return 'Foto';
    case 'youtube':
      return 'YouTube';
    case 'stream':
      return 'En vivo';
  }
}

export function getOrCreateDeviceName(role: 'tv' | 'mobile'): string {
  const key = `telecast_device_name_${role}`;
  try {
    const existing = window.localStorage.getItem(key);
    if (existing && existing.trim().length > 0) return existing.trim();
  } catch {
    // ignore storage errors on restricted browsers
  }
  const fallback = role === 'tv' ? 'Smart TV Android' : 'Mi celular';
  try {
    window.localStorage.setItem(key, fallback);
  } catch {
    // ignore
  }
  return fallback;
}

export function saveDeviceName(role: 'tv' | 'mobile', name: string): void {
  const clean = name.trim().slice(0, 40);
  if (!clean) return;
  try {
    window.localStorage.setItem(`telecast_device_name_${role}`, clean);
  } catch {
    // ignore
  }
}
