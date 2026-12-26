/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { LandingView } from './components/LandingView.tsx';
import { MobileSenderView } from './components/MobileSenderView.tsx';
import { TvReceiverView } from './components/TvReceiverView.tsx';
import { isValidRoomCode } from './lib/mediaUtils.ts';

type AppMode = 'home' | 'tv' | 'mobile';

function generateLocalCode(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

function readInitialRoute(): { mode: AppMode; code: string } {
  const path = window.location.pathname.toLowerCase();
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get('mode')?.toLowerCase();
  const queryCode = (params.get('code') || '').trim();

  if (path === '/tv' || queryMode === 'tv') {
    return {
      mode: 'tv',
      code: isValidRoomCode(queryCode) ? queryCode : '',
    };
  }
  if (path === '/mobile' || path === '/celular' || queryMode === 'mobile' || isValidRoomCode(queryCode)) {
    return {
      mode: 'mobile',
      code: isValidRoomCode(queryCode) ? queryCode : '',
    };
  }
  return { mode: 'home', code: '' };
}

export default function App() {
  const initial = readInitialRoute();
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [roomCode, setRoomCode] = useState<string>(initial.code);
  const [creatingRoom, setCreatingRoom] = useState(false);

  const syncUrl = useCallback((nextMode: AppMode, nextCode: string) => {
    const url = new URL(window.location.href);
    url.pathname = '/';
    url.search = '';
    if (nextMode !== 'home') {
      url.searchParams.set('mode', nextMode);
      if (isValidRoomCode(nextCode)) {
        url.searchParams.set('code', nextCode);
      }
    }
    window.history.replaceState({}, '', url.toString());
  }, []);

  const createTvRoom = useCallback(async () => {
    setCreatingRoom(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      if (res.ok) {
        const data = (await res.json()) as { code?: string };
        if (data.code && isValidRoomCode(data.code)) {
          setRoomCode(data.code);
          syncUrl('tv', data.code);
          setCreatingRoom(false);
          return;
        }
      }
    } catch {
      // fallback to local random 4-digit code; server auto-creates room on WS join
    }
    const fallback = generateLocalCode();
    setRoomCode(fallback);
    syncUrl('tv', fallback);
    setCreatingRoom(false);
  }, [syncUrl]);

  // Ensure TV mode always has a valid room code
  useEffect(() => {
    if (mode === 'tv' && !isValidRoomCode(roomCode) && !creatingRoom) {
      void createTvRoom();
    }
  }, [mode, roomCode, creatingRoom, createTvRoom]);

  const handleOpenTv = useCallback(() => {
    setMode('tv');
    if (!isValidRoomCode(roomCode)) {
      void createTvRoom();
    } else {
      syncUrl('tv', roomCode);
    }
  }, [roomCode, createTvRoom, syncUrl]);

  const handleOpenMobile = useCallback(
    (code?: string) => {
      const valid = code && isValidRoomCode(code) ? code : '';
      setRoomCode(valid);
      setMode('mobile');
      syncUrl('mobile', valid);
    },
    [syncUrl]
  );

  const handleBackHome = useCallback(() => {
    setMode('home');
    syncUrl('home', '');
  }, [syncUrl]);

  const handleMobileCodeChange = useCallback(
    (nextCode: string) => {
      setRoomCode(nextCode);
      syncUrl('mobile', nextCode);
    },
    [syncUrl]
  );

  if (mode === 'tv') {
    if (!isValidRoomCode(roomCode)) {
      return (
        <div className="min-h-screen bg-[#0B0C0F] text-[#F4F3EF] flex items-center justify-center">
          <p className="font-display text-lg text-[#9DA3AE]">Preparando pantalla del TV…</p>
        </div>
      );
    }
    return (
      <TvReceiverView
        roomCode={roomCode}
        onRegenerateCode={() => void createTvRoom()}
        onBackHome={handleBackHome}
      />
    );
  }

  if (mode === 'mobile') {
    return (
      <MobileSenderView
        initialCode={roomCode}
        onCodeChange={handleMobileCodeChange}
        onBackHome={handleBackHome}
      />
    );
  }

  return (
    <LandingView onOpenTv={handleOpenTv} onOpenMobile={handleOpenMobile} />
  );
}
