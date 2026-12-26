import express from 'express';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  ClientMessage,
  ClientRole,
  ConnectedPeer,
  MediaItem,
  MediaType,
  PlaybackState,
  RoomSnapshot,
  ServerMessage,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const MAX_ROOMS = 200;
const ROOM_IDLE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB
const MAX_FILES_PER_UPLOAD = 10;

const UPLOAD_DIR = path.resolve(os.tmpdir(), 'telecast-uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

interface AllowedMediaSpec {
  ext: string;
  mediaType: Exclude<MediaType, 'youtube' | 'stream'>;
  mime: string;
}

const MIME_ALLOWLIST: Record<string, AllowedMediaSpec> = {
  'video/mp4': { ext: '.mp4', mediaType: 'video', mime: 'video/mp4' },
  'video/webm': { ext: '.webm', mediaType: 'video', mime: 'video/webm' },
  'video/ogg': { ext: '.ogv', mediaType: 'video', mime: 'video/ogg' },
  'video/quicktime': { ext: '.mp4', mediaType: 'video', mime: 'video/mp4' },
  'video/x-m4v': { ext: '.m4v', mediaType: 'video', mime: 'video/mp4' },
  'video/3gpp': { ext: '.3gp', mediaType: 'video', mime: 'video/3gpp' },
  'audio/mpeg': { ext: '.mp3', mediaType: 'audio', mime: 'audio/mpeg' },
  'audio/mp3': { ext: '.mp3', mediaType: 'audio', mime: 'audio/mpeg' },
  'audio/mp4': { ext: '.m4a', mediaType: 'audio', mime: 'audio/mp4' },
  'audio/x-m4a': { ext: '.m4a', mediaType: 'audio', mime: 'audio/mp4' },
  'audio/aac': { ext: '.aac', mediaType: 'audio', mime: 'audio/aac' },
  'audio/wav': { ext: '.wav', mediaType: 'audio', mime: 'audio/wav' },
  'audio/x-wav': { ext: '.wav', mediaType: 'audio', mime: 'audio/wav' },
  'audio/ogg': { ext: '.ogg', mediaType: 'audio', mime: 'audio/ogg' },
  'audio/webm': { ext: '.webm', mediaType: 'audio', mime: 'audio/webm' },
  'audio/flac': { ext: '.flac', mediaType: 'audio', mime: 'audio/flac' },
  'image/jpeg': { ext: '.jpg', mediaType: 'image', mime: 'image/jpeg' },
  'image/jpg': { ext: '.jpg', mediaType: 'image', mime: 'image/jpeg' },
  'image/png': { ext: '.png', mediaType: 'image', mime: 'image/png' },
  'image/gif': { ext: '.gif', mediaType: 'image', mime: 'image/gif' },
  'image/webp': { ext: '.webp', mediaType: 'image', mime: 'image/webp' },
  'image/bmp': { ext: '.bmp', mediaType: 'image', mime: 'image/bmp' },
};

const EXT_FALLBACK_ALLOWLIST: Record<string, AllowedMediaSpec> = {
  '.mp4': MIME_ALLOWLIST['video/mp4'],
  '.m4v': MIME_ALLOWLIST['video/x-m4v'],
  '.mov': MIME_ALLOWLIST['video/quicktime'],
  '.webm': MIME_ALLOWLIST['video/webm'],
  '.ogv': MIME_ALLOWLIST['video/ogg'],
  '.mp3': MIME_ALLOWLIST['audio/mpeg'],
  '.m4a': MIME_ALLOWLIST['audio/mp4'],
  '.aac': MIME_ALLOWLIST['audio/aac'],
  '.wav': MIME_ALLOWLIST['audio/wav'],
  '.ogg': MIME_ALLOWLIST['audio/ogg'],
  '.flac': MIME_ALLOWLIST['audio/flac'],
  '.jpg': MIME_ALLOWLIST['image/jpeg'],
  '.jpeg': MIME_ALLOWLIST['image/jpeg'],
  '.png': MIME_ALLOWLIST['image/png'],
  '.gif': MIME_ALLOWLIST['image/gif'],
  '.webp': MIME_ALLOWLIST['image/webp'],
  '.bmp': MIME_ALLOWLIST['image/bmp'],
};

interface StoredFileMeta {
  fileId: string;
  diskPath: string;
  mimeType: string;
  size: number;
  originalTitle: string;
  mediaType: Exclude<MediaType, 'youtube' | 'stream'>;
}

interface LiveClient {
  id: string;
  role: ClientRole;
  name: string;
  connectedAt: number;
  ws: WebSocket;
  isAlive: boolean;
}

interface RoomRecord {
  code: string;
  createdAt: number;
  lastActiveAt: number;
  queue: MediaItem[];
  playback: PlaybackState;
  clients: Map<string, LiveClient>;
  files: Map<string, StoredFileMeta>;
}

const rooms = new Map<string, RoomRecord>();

function isValidCode(code: string): boolean {
  return /^\d{4}$/.test(code);
}

function createInitialPlayback(): PlaybackState {
  return {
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
    updatedAt: Date.now(),
  };
}

function generateUniqueRoomCode(): string {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const num = crypto.randomInt(1000, 10000);
    const code = String(num);
    if (!rooms.has(code)) return code;
  }
  return String(crypto.randomInt(1000, 10000));
}

function getOrCreateRoom(code: string): RoomRecord {
  let room = rooms.get(code);
  if (!room) {
    if (rooms.size >= MAX_ROOMS) {
      evictOldestRoom();
    }
    const now = Date.now();
    room = {
      code,
      createdAt: now,
      lastActiveAt: now,
      queue: [],
      playback: createInitialPlayback(),
      clients: new Map(),
      files: new Map(),
    };
    rooms.set(code, room);
  }
  room.lastActiveAt = Date.now();
  return room;
}

function safeUnlinkFile(diskPath: string): void {
  const resolved = path.resolve(diskPath);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) return;
  fs.unlink(resolved, () => {
    // ignore missing files
  });
}

function deleteRoomFiles(room: RoomRecord): void {
  for (const fileMeta of room.files.values()) {
    safeUnlinkFile(fileMeta.diskPath);
  }
  room.files.clear();
}

function evictOldestRoom(): void {
  let oldestCode: string | null = null;
  let oldestTime = Infinity;
  for (const [code, r] of rooms.entries()) {
    if (r.clients.size === 0 && r.lastActiveAt < oldestTime) {
      oldestTime = r.lastActiveAt;
      oldestCode = code;
    }
  }
  if (!oldestCode) {
    for (const [code, r] of rooms.entries()) {
      if (r.lastActiveAt < oldestTime) {
        oldestTime = r.lastActiveAt;
        oldestCode = code;
      }
    }
  }
  if (oldestCode) {
    const target = rooms.get(oldestCode);
    if (target) deleteRoomFiles(target);
    rooms.delete(oldestCode);
  }
}

function getConnectedPeers(room: RoomRecord): ConnectedPeer[] {
  return Array.from(room.clients.values()).map((c) => ({
    id: c.id,
    role: c.role,
    name: c.name,
    connectedAt: c.connectedAt,
  }));
}

function hasTvConnected(room: RoomRecord): boolean {
  for (const c of room.clients.values()) {
    if (c.role === 'tv' && c.ws.readyState === WebSocket.OPEN) {
      return true;
    }
  }
  return false;
}

function toSnapshot(room: RoomRecord): RoomSnapshot {
  return {
    code: room.code,
    createdAt: room.createdAt,
    tvConnected: hasTvConnected(room),
    peers: getConnectedPeers(room),
    queue: room.queue,
    playback: room.playback,
  };
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: RoomRecord, msg: ServerMessage, excludePeerId?: string): void {
  const payload = JSON.stringify(msg);
  for (const client of room.clients.values()) {
    if (excludePeerId && client.id === excludePeerId) continue;
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function broadcastToRole(room: RoomRecord, role: ClientRole, msg: ServerMessage): void {
  const payload = JSON.stringify(msg);
  for (const client of room.clients.values()) {
    if (client.role === role && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function resolveAllowedSpec(file: Express.Multer.File): AllowedMediaSpec | null {
  const mimeLower = (file.mimetype || '').toLowerCase().split(';')[0].trim();
  if (MIME_ALLOWLIST[mimeLower]) return MIME_ALLOWLIST[mimeLower];
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (EXT_FALLBACK_ALLOWLIST[ext]) return EXT_FALLBACK_ALLOWLIST[ext];
  return null;
}

function sanitizeTitle(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

function sanitizeExternalUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function advanceQueue(room: RoomRecord, direction: 1 | -1): void {
  if (room.queue.length === 0) {
    room.playback.currentItemId = null;
    room.playback.status = 'idle';
    room.playback.currentTime = 0;
    room.playback.duration = 0;
    room.playback.updatedAt = Date.now();
    return;
  }
  const currentIdx = room.queue.findIndex((i) => i.id === room.playback.currentItemId);
  const nextIdx =
    currentIdx === -1
      ? 0
      : (currentIdx + direction + room.queue.length) % room.queue.length;
  room.playback.currentItemId = room.queue[nextIdx].id;
  room.playback.currentTime = 0;
  room.playback.duration = 0;
  room.playback.rotation = 0;
  room.playback.status = 'playing';
  room.playback.mirrorActive = false;
  room.playback.mirrorLabel = null;
  room.playback.mirrorFromPeerId = null;
  room.playback.updatedAt = Date.now();
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const spec = resolveAllowedSpec(file);
    const safeExt = spec ? spec.ext : '.bin';
    const fileId = crypto.randomUUID();
    cb(null, `${fileId}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES_PER_UPLOAD,
  },
  fileFilter: (_req, file, cb) => {
    const spec = resolveAllowedSpec(file);
    if (!spec) {
      cb(new Error('Formato no compatible. Usa MP4, WebM, MP3, M4A, WAV, JPG, PNG, GIF o WebP.'));
      return;
    }
    cb(null, true);
  },
});

// Cleanup idle rooms periodically
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (room.clients.size === 0 && now - room.lastActiveAt > ROOM_IDLE_TTL_MS) {
      deleteRoomFiles(room);
      rooms.delete(code);
    }
  }
}, 15 * 60 * 1000).unref();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/rooms', (_req, res) => {
    const code = generateUniqueRoomCode();
    const room = getOrCreateRoom(code);
    res.status(201).json({ code: room.code, room: toSnapshot(room) });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').trim();
    if (!isValidCode(code)) {
      res.status(400).json({ error: 'Código inválido. Debe tener 4 dígitos.' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Sala no encontrada. Abre TeleCast en tu TV para ver el código.' });
      return;
    }
    res.json({ room: toSnapshot(room) });
  });

  app.post('/api/rooms/:code/upload', (req, res) => {
    const code = String(req.params.code || '').trim();
    if (!isValidCode(code)) {
      res.status(400).json({ error: 'Código de sala inválido.' });
      return;
    }

    upload.array('files', MAX_FILES_PER_UPLOAD)(req, res, (err: unknown) => {
      if (err) {
        const message =
          err instanceof multer.MulterError
            ? err.code === 'LIMIT_FILE_SIZE'
              ? 'El archivo supera el límite de 200 MB.'
              : 'No se pudieron subir los archivos.'
            : err instanceof Error
              ? err.message
              : 'Error al procesar el archivo.';
        res.status(400).json({ error: message });
        return;
      }

      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'Selecciona al menos un archivo multimedia.' });
        return;
      }

      const room = getOrCreateRoom(code);
      const autoplay = req.body?.autoplay !== 'false';
      const addedBy =
        typeof req.body?.addedBy === 'string'
          ? req.body.addedBy.trim().slice(0, 40) || 'Mi celular'
          : 'Mi celular';

      const createdItems: MediaItem[] = [];

      for (const file of files) {
        const spec = resolveAllowedSpec(file);
        if (!spec) {
          safeUnlinkFile(file.path);
          continue;
        }
        const fileId = path.basename(file.filename, path.extname(file.filename));
        const originalTitle = sanitizeTitle(
          file.originalname || '',
          spec.mediaType === 'image' ? 'Foto' : spec.mediaType === 'audio' ? 'Audio' : 'Video'
        );

        room.files.set(fileId, {
          fileId,
          diskPath: path.resolve(file.path),
          mimeType: spec.mime,
          size: file.size,
          originalTitle,
          mediaType: spec.mediaType,
        });

        const item: MediaItem = {
          id: crypto.randomUUID(),
          type: spec.mediaType,
          title: originalTitle,
          url: `/api/media/${room.code}/${fileId}`,
          mimeType: spec.mime,
          size: file.size,
          fileId,
          addedBy,
          addedAt: Date.now(),
        };

        room.queue.push(item);
        createdItems.push(item);
      }

      if (createdItems.length === 0) {
        res.status(400).json({ error: 'Ningún archivo tenía un formato compatible.' });
        return;
      }

      if (autoplay || !room.playback.currentItemId) {
        room.playback.currentItemId = createdItems[0].id;
        room.playback.status = 'playing';
        room.playback.currentTime = 0;
        room.playback.duration = 0;
        room.playback.rotation = 0;
        room.playback.mirrorActive = false;
        room.playback.mirrorLabel = null;
        room.playback.mirrorFromPeerId = null;
        room.playback.updatedAt = Date.now();
      }

      room.lastActiveAt = Date.now();
      broadcast(room, {
        type: 'queue:updated',
        queue: room.queue,
        playback: room.playback,
      });

      res.status(201).json({
        items: createdItems,
        queue: room.queue,
        playback: room.playback,
      });
    });
  });

  // HTTP Range streaming endpoint (essential for Android 7 HTML5 video/audio seeking)
  app.get('/api/media/:code/:fileId', (req, res) => {
    const code = String(req.params.code || '').trim();
    const fileId = String(req.params.fileId || '').trim();
    if (!isValidCode(code) || !/^[a-f0-9-]{36}$/i.test(fileId)) {
      res.status(400).send('Invalid media reference');
      return;
    }

    const room = rooms.get(code);
    const meta = room?.files.get(fileId);
    if (!room || !meta) {
      res.status(404).send('Media not found');
      return;
    }

    const resolvedPath = path.resolve(meta.diskPath);
    if (!resolvedPath.startsWith(UPLOAD_DIR + path.sep)) {
      res.status(403).send('Forbidden');
      return;
    }

    fs.stat(resolvedPath, (statErr, stats) => {
      if (statErr || !stats.isFile()) {
        res.status(404).send('File missing');
        return;
      }

      room.lastActiveAt = Date.now();
      const fileSize = stats.size;
      const range = req.headers.range;

      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Type', meta.mimeType);

      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range);
        if (!match) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= fileSize) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        const chunkSize = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', String(chunkSize));
        fs.createReadStream(resolvedPath, { start, end }).pipe(res);
        return;
      }

      res.setHeader('Content-Length', String(fileSize));
      fs.createReadStream(resolvedPath).pipe(res);
    });
  });

  app.delete('/api/rooms/:code/queue/:itemId', (req, res) => {
    const code = String(req.params.code || '').trim();
    const itemId = String(req.params.itemId || '').trim();
    if (!isValidCode(code)) {
      res.status(400).json({ error: 'Código inválido.' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ error: 'Sala no encontrada.' });
      return;
    }

    const idx = room.queue.findIndex((i) => i.id === itemId);
    if (idx !== -1) {
      const [removed] = room.queue.splice(idx, 1);
      if (removed.fileId) {
        const fileMeta = room.files.get(removed.fileId);
        if (fileMeta) {
          safeUnlinkFile(fileMeta.diskPath);
          room.files.delete(removed.fileId);
        }
      }
      if (room.playback.currentItemId === itemId) {
        if (room.queue.length > 0) {
          const next = room.queue[Math.min(idx, room.queue.length - 1)];
          room.playback.currentItemId = next.id;
          room.playback.currentTime = 0;
          room.playback.duration = 0;
          room.playback.rotation = 0;
        } else {
          room.playback.currentItemId = null;
          room.playback.status = 'idle';
          room.playback.currentTime = 0;
          room.playback.duration = 0;
        }
        room.playback.updatedAt = Date.now();
      }
      room.lastActiveAt = Date.now();
      broadcast(room, {
        type: 'queue:updated',
        queue: room.queue,
        playback: room.playback,
      });
    }

    res.json({ queue: room.queue, playback: room.playback });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  wss.on('connection', (ws: WebSocket) => {
    const peerId = crypto.randomUUID();
    let joinedRoomCode: string | null = null;
    let joinedRole: ClientRole | null = null;
    let isAlive = true;

    ws.on('pong', () => {
      isAlive = true;
      if (joinedRoomCode) {
        const room = rooms.get(joinedRoomCode);
        const client = room?.clients.get(peerId);
        if (client) client.isAlive = true;
      }
    });

    ws.on('message', (rawData) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(rawData)) as ClientMessage;
      } catch {
        sendJson(ws, { type: 'error', message: 'Mensaje inválido.' });
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        isAlive = true;
        sendJson(ws, { type: 'pong' });
        return;
      }

      if (msg.type === 'join') {
        const code = String(msg.code || '').trim();
        const role: ClientRole = msg.role === 'tv' ? 'tv' : 'mobile';
        const name =
          typeof msg.name === 'string' && msg.name.trim()
            ? msg.name.trim().slice(0, 40)
            : role === 'tv'
              ? 'Smart TV Android'
              : 'Mi celular';

        if (!isValidCode(code)) {
          sendJson(ws, { type: 'error', message: 'El código debe tener 4 dígitos.' });
          return;
        }

        // Leave previous room if switching
        if (joinedRoomCode && joinedRoomCode !== code) {
          const prev = rooms.get(joinedRoomCode);
          if (prev) {
            prev.clients.delete(peerId);
            broadcast(prev, {
              type: 'room:presence',
              peers: getConnectedPeers(prev),
              tvConnected: hasTvConnected(prev),
            });
          }
        }

        const room = getOrCreateRoom(code);
        joinedRoomCode = code;
        joinedRole = role;

        room.clients.set(peerId, {
          id: peerId,
          role,
          name,
          connectedAt: Date.now(),
          ws,
          isAlive: true,
        });

        sendJson(ws, {
          type: 'room:state',
          room: toSnapshot(room),
          selfPeerId: peerId,
        });

        broadcast(
          room,
          {
            type: 'room:presence',
            peers: getConnectedPeers(room),
            tvConnected: hasTvConnected(room),
          },
          peerId
        );
        return;
      }

      if (!joinedRoomCode) {
        sendJson(ws, { type: 'error', message: 'Primero únete a una sala.' });
        return;
      }

      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      room.lastActiveAt = Date.now();

      switch (msg.type) {
        case 'queue:add': {
          const incoming = msg.item;
          if (!incoming || typeof incoming.id !== 'string' || typeof incoming.url !== 'string') {
            return;
          }
          // Idempotent guard
          if (room.queue.some((i) => i.id === incoming.id)) return;

          let safeUrl: string | null = null;
          let youtubeId: string | undefined;

          if (incoming.type === 'youtube') {
            if (typeof incoming.youtubeId === 'string' && /^[A-Za-z0-9_-]{11}$/.test(incoming.youtubeId)) {
              youtubeId = incoming.youtubeId;
              safeUrl = `https://www.youtube-nocookie.com/embed/${youtubeId}`;
            }
          } else {
            safeUrl = sanitizeExternalUrl(incoming.url);
          }

          if (!safeUrl) {
            sendJson(ws, { type: 'error', message: 'Enlace no válido. Usa una dirección http o https.' });
            return;
          }

          const allowedTypes: MediaType[] = ['video', 'audio', 'image', 'youtube', 'stream'];
          const safeType: MediaType = allowedTypes.includes(incoming.type) ? incoming.type : 'video';

          const item: MediaItem = {
            id: incoming.id.slice(0, 64),
            type: safeType,
            title: String(incoming.title || 'Multimedia').trim().slice(0, 100),
            url: safeUrl,
            mimeType: typeof incoming.mimeType === 'string' ? incoming.mimeType.slice(0, 80) : undefined,
            size: typeof incoming.size === 'number' && Number.isFinite(incoming.size) ? incoming.size : undefined,
            youtubeId,
            addedBy: typeof incoming.addedBy === 'string' ? incoming.addedBy.trim().slice(0, 40) : 'Mi celular',
            addedAt: Date.now(),
          };

          room.queue.push(item);
          if (msg.playNow || !room.playback.currentItemId) {
            room.playback.currentItemId = item.id;
            room.playback.status = 'playing';
            room.playback.currentTime = 0;
            room.playback.duration = 0;
            room.playback.rotation = 0;
            room.playback.mirrorActive = false;
            room.playback.mirrorLabel = null;
            room.playback.mirrorFromPeerId = null;
            room.playback.updatedAt = Date.now();
          }

          broadcast(room, {
            type: 'queue:updated',
            queue: room.queue,
            playback: room.playback,
          });
          break;
        }

        case 'queue:remove': {
          const idx = room.queue.findIndex((i) => i.id === msg.itemId);
          if (idx === -1) return;
          const [removed] = room.queue.splice(idx, 1);
          if (removed.fileId) {
            const meta = room.files.get(removed.fileId);
            if (meta) {
              safeUnlinkFile(meta.diskPath);
              room.files.delete(removed.fileId);
            }
          }
          if (room.playback.currentItemId === msg.itemId) {
            if (room.queue.length > 0) {
              const next = room.queue[Math.min(idx, room.queue.length - 1)];
              room.playback.currentItemId = next.id;
              room.playback.currentTime = 0;
              room.playback.duration = 0;
              room.playback.rotation = 0;
            } else {
              room.playback.currentItemId = null;
              room.playback.status = 'idle';
              room.playback.currentTime = 0;
              room.playback.duration = 0;
            }
            room.playback.updatedAt = Date.now();
          }
          broadcast(room, {
            type: 'queue:updated',
            queue: room.queue,
            playback: room.playback,
          });
          break;
        }

        case 'queue:reorder': {
          const { fromIndex, toIndex } = msg;
          if (
            !Number.isInteger(fromIndex) ||
            !Number.isInteger(toIndex) ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= room.queue.length ||
            toIndex >= room.queue.length ||
            fromIndex === toIndex
          ) {
            return;
          }
          const [moved] = room.queue.splice(fromIndex, 1);
          room.queue.splice(toIndex, 0, moved);
          broadcast(room, {
            type: 'queue:updated',
            queue: room.queue,
            playback: room.playback,
          });
          break;
        }

        case 'queue:clear': {
          deleteRoomFiles(room);
          room.queue = [];
          room.playback.currentItemId = null;
          room.playback.status = 'idle';
          room.playback.currentTime = 0;
          room.playback.duration = 0;
          room.playback.rotation = 0;
          room.playback.updatedAt = Date.now();
          broadcast(room, {
            type: 'queue:updated',
            queue: room.queue,
            playback: room.playback,
          });
          break;
        }

        case 'remote:command': {
          const action = msg.action;
          if (!action || typeof action.type !== 'string') return;

          switch (action.type) {
            case 'play':
              room.playback.status = 'playing';
              break;
            case 'pause':
              room.playback.status = 'paused';
              break;
            case 'toggle':
              room.playback.status = room.playback.status === 'playing' ? 'paused' : 'playing';
              break;
            case 'stop':
              room.playback.status = 'idle';
              room.playback.currentItemId = null;
              room.playback.currentTime = 0;
              room.playback.duration = 0;
              room.playback.mirrorActive = false;
              room.playback.mirrorLabel = null;
              room.playback.mirrorFromPeerId = null;
              break;
            case 'seek':
              if (Number.isFinite(action.time)) {
                room.playback.currentTime = Math.max(0, action.time);
              }
              break;
            case 'seekRelative':
              if (Number.isFinite(action.delta)) {
                const target = Math.max(0, room.playback.currentTime + action.delta);
                room.playback.currentTime =
                  room.playback.duration > 0 ? Math.min(room.playback.duration, target) : target;
              }
              break;
            case 'volume':
              if (Number.isFinite(action.volume)) {
                room.playback.volume = Math.max(0, Math.min(1, action.volume));
                if (room.playback.volume > 0 && room.playback.muted) {
                  room.playback.muted = false;
                }
              }
              break;
            case 'mute':
              room.playback.muted = Boolean(action.muted);
              break;
            case 'next':
              advanceQueue(room, 1);
              break;
            case 'prev':
              advanceQueue(room, -1);
              break;
            case 'rotate':
              if (Number.isFinite(action.delta)) {
                room.playback.rotation = (room.playback.rotation + action.delta + 360) % 360;
              }
              break;
            case 'slideshow':
              room.playback.slideshowAuto = Boolean(action.auto);
              if (action.intervalSec && [5, 8, 12, 20].includes(action.intervalSec)) {
                room.playback.slideshowIntervalSec = action.intervalSec;
              }
              break;
            case 'select':
              if (room.queue.some((i) => i.id === action.itemId)) {
                room.playback.currentItemId = action.itemId;
                room.playback.status = 'playing';
                room.playback.currentTime = 0;
                room.playback.duration = 0;
                room.playback.rotation = 0;
                room.playback.mirrorActive = false;
                room.playback.mirrorLabel = null;
                room.playback.mirrorFromPeerId = null;
              }
              break;
            case 'fullscreen':
            case 'reloadTv':
              break;
            default:
              return;
          }

          room.playback.updatedAt = Date.now();
          broadcast(room, {
            type: 'playback:updated',
            playback: room.playback,
          });
          broadcastToRole(room, 'tv', {
            type: 'remote:execute',
            action,
            fromPeerId: peerId,
          });
          break;
        }

        case 'tv:telemetry': {
          if (joinedRole !== 'tv') return;
          if (Number.isFinite(msg.currentTime)) {
            room.playback.currentTime = Math.max(0, msg.currentTime);
          }
          if (Number.isFinite(msg.duration)) {
            room.playback.duration = Math.max(0, msg.duration);
          }
          if (['idle', 'playing', 'paused', 'buffering'].includes(msg.status)) {
            room.playback.status = msg.status;
          }
          if (msg.currentItemId === null || typeof msg.currentItemId === 'string') {
            room.playback.currentItemId = msg.currentItemId;
          }
          room.playback.updatedAt = Date.now();
          broadcast(
            room,
            { type: 'playback:updated', playback: room.playback },
            peerId
          );
          break;
        }

        case 'tv:ended': {
          if (joinedRole !== 'tv') return;
          if (room.queue.length > 1) {
            advanceQueue(room, 1);
            broadcast(room, { type: 'playback:updated', playback: room.playback });
          } else {
            room.playback.status = 'paused';
            room.playback.currentTime = room.playback.duration;
            room.playback.updatedAt = Date.now();
            broadcast(room, { type: 'playback:updated', playback: room.playback });
          }
          break;
        }

        // WebRTC signaling for live camera / screen mirroring
        case 'rtc:start': {
          room.playback.mirrorActive = true;
          room.playback.mirrorLabel = String(msg.label || 'Transmisión en vivo').slice(0, 60);
          room.playback.mirrorFromPeerId = peerId;
          room.playback.status = 'playing';
          room.playback.updatedAt = Date.now();
          broadcast(room, { type: 'playback:updated', playback: room.playback });
          broadcastToRole(room, 'tv', {
            type: 'rtc:start',
            fromPeerId: peerId,
            label: room.playback.mirrorLabel,
          });
          break;
        }

        case 'rtc:stop': {
          if (room.playback.mirrorFromPeerId === peerId || joinedRole === 'tv') {
            room.playback.mirrorActive = false;
            room.playback.mirrorLabel = null;
            room.playback.mirrorFromPeerId = null;
            room.playback.status = room.playback.currentItemId ? 'playing' : 'idle';
            room.playback.updatedAt = Date.now();
            broadcast(room, { type: 'playback:updated', playback: room.playback });
          }
          broadcast(room, { type: 'rtc:stop', fromPeerId: peerId }, peerId);
          break;
        }

        case 'rtc:offer': {
          if (!msg.sdp) return;
          if (msg.targetPeerId) {
            const target = room.clients.get(msg.targetPeerId);
            if (target) {
              sendJson(target.ws, { type: 'rtc:offer', fromPeerId: peerId, sdp: msg.sdp });
            }
          } else {
            broadcastToRole(room, 'tv', { type: 'rtc:offer', fromPeerId: peerId, sdp: msg.sdp });
          }
          break;
        }

        case 'rtc:answer': {
          if (!msg.sdp || !msg.targetPeerId) return;
          const target = room.clients.get(msg.targetPeerId);
          if (target) {
            sendJson(target.ws, { type: 'rtc:answer', fromPeerId: peerId, sdp: msg.sdp });
          }
          break;
        }

        case 'rtc:ice': {
          if (!msg.candidate) return;
          if (msg.targetPeerId) {
            const target = room.clients.get(msg.targetPeerId);
            if (target) {
              sendJson(target.ws, { type: 'rtc:ice', fromPeerId: peerId, candidate: msg.candidate });
            }
          } else {
            broadcast(room, { type: 'rtc:ice', fromPeerId: peerId, candidate: msg.candidate }, peerId);
          }
          break;
        }
      }
    });

    ws.on('close', () => {
      if (!joinedRoomCode) return;
      const room = rooms.get(joinedRoomCode);
      if (!room) return;
      room.clients.delete(peerId);
      if (room.playback.mirrorFromPeerId === peerId) {
        room.playback.mirrorActive = false;
        room.playback.mirrorLabel = null;
        room.playback.mirrorFromPeerId = null;
        room.playback.updatedAt = Date.now();
        broadcast(room, { type: 'rtc:stop', fromPeerId: peerId });
        broadcast(room, { type: 'playback:updated', playback: room.playback });
      }
      broadcast(room, {
        type: 'room:presence',
        peers: getConnectedPeers(room),
        tvConnected: hasTvConnected(room),
      });
    });

    // Heartbeat guard reference
    const heartbeat = setInterval(() => {
      if (!isAlive) {
        clearInterval(heartbeat);
        ws.terminate();
        return;
      }
      isAlive = false;
      try {
        ws.ping();
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    ws.on('close', () => clearInterval(heartbeat));
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/ws') {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TeleCast listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
