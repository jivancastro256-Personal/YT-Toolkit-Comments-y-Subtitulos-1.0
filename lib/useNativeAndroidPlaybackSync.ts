'use client';

import { useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import type { YTPlayerInstance } from '@/lib/youtube-iframe-api';
import {
  buildAudioStreamUrl,
  clearNativePlayerState,
  getNativePlaybackPosition,
  isCapacitorAndroid,
  subscribeNativeSeekSync,
  subscribeNativeTransportAction,
  syncNativePlayerState,
} from '@/lib/native-android';

interface UseNativeAndroidPlaybackSyncParams {
  enabled?: boolean;
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
  audioTrackId?: string;
  durationSec?: number;
  isPlaying: boolean;
  skinId: 'skin_reproductor' | 'youtube_mobile' | 'skin_spotify' | 'default';
  floatingOverlayEnabled?: boolean;
  backgroundAudioEnabled?: boolean;
  isMobileViewport?: boolean;
  hasNext?: boolean;
  hasPrev?: boolean;
  ytPlayerRef: React.MutableRefObject<YTPlayerInstance | null>;
  onSyncTimeFromNative?: (currentTime: number, isPlaying: boolean) => void;
  onNextTrack?: () => void;
  onPrevTrack?: () => void;
  onClosePlayer?: () => void;
  onMaximizePlayer?: () => void;
}

export function useNativeAndroidPlaybackSync({
  enabled = true,
  videoId,
  title,
  channelTitle,
  thumbnailUrl,
  audioTrackId,
  durationSec = 0,
  isPlaying,
  skinId,
  floatingOverlayEnabled = true,
  backgroundAudioEnabled = true,
  isMobileViewport = false,
  hasNext = false,
  hasPrev = false,
  ytPlayerRef,
  onSyncTimeFromNative,
  onNextTrack,
  onPrevTrack,
  onClosePlayer,
  onMaximizePlayer,
}: UseNativeAndroidPlaybackSyncParams) {
  const videoIdRef = useRef(videoId);
  videoIdRef.current = videoId;
  const lastSyncedVideoIdRef = useRef<string>('');

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const lastSeekSyncAtRef = useRef(0);

  const onSyncTimeRef = useRef(onSyncTimeFromNative);
  onSyncTimeRef.current = onSyncTimeFromNative;
  const onNextRef = useRef(onNextTrack);
  onNextRef.current = onNextTrack;
  const onPrevRef = useRef(onPrevTrack);
  onPrevRef.current = onPrevTrack;
  const onCloseRef = useRef(onClosePlayer);
  onCloseRef.current = onClosePlayer;
  const onMaximizeRef = useRef(onMaximizePlayer);
  onMaximizeRef.current = onMaximizePlayer;

  const latestPayloadRef = useRef({
    videoId,
    title,
    channelTitle,
    thumbnailUrl: thumbnailUrl || '',
    audioTrackId,
    durationSec,
    isPlaying,
    skinId,
    floatingOverlayEnabled,
    backgroundAudioEnabled,
    isMobileViewport,
    hasNext,
    hasPrev,
  });

  latestPayloadRef.current = {
    videoId,
    title,
    channelTitle,
    thumbnailUrl: thumbnailUrl || '',
    audioTrackId,
    durationSec,
    isPlaying,
    skinId,
    floatingOverlayEnabled,
    backgroundAudioEnabled,
    isMobileViewport,
    hasNext,
    hasPrev,
  };

  // Sincronizar estado del reproductor con la capa nativa Android (cada cambio + pulso de 500ms)
  useEffect(() => {
    if (!enabled || !videoId || !isCapacitorAndroid()) {
      return;
    }

    const pushState = (forceWhenVideoChanged = false) => {
      const isHidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const hasFocus =
        typeof document !== 'undefined' && typeof document.hasFocus === 'function'
          ? document.hasFocus()
          : true;
      const p = latestPayloadRef.current;
      const videoChanged = p.videoId !== lastSyncedVideoIdRef.current;

      if (isHidden && !(forceWhenVideoChanged && videoChanged)) {
        return;
      }

      // Al pulsar encendido/Home, el Activity pierde foco antes de visibilitychange; no sobrescribir a paused
      if (!hasFocus && !p.isPlaying && !(forceWhenVideoChanged && videoChanged)) {
        return;
      }

      lastSyncedVideoIdRef.current = p.videoId;
      const player = ytPlayerRef.current;
      const rawTime = !isHidden ? player?.getCurrentTime?.() : 0;
      const rawDuration = player?.getDuration?.();
      const currentTime =
        typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime >= 0
          ? rawTime
          : 0;
      const duration =
        typeof rawDuration === 'number' && Number.isFinite(rawDuration) && rawDuration > 0
          ? rawDuration
          : p.durationSec;

      void syncNativePlayerState({
        hasActiveVideo: true,
        videoId: p.videoId,
        title: p.title,
        channelTitle: p.channelTitle,
        thumbnailUrl: p.thumbnailUrl,
        audioStreamUrl: buildAudioStreamUrl(p.videoId, p.audioTrackId),
        audioTrackId: p.audioTrackId || '',
        currentTime,
        duration,
        isPlaying: isHidden && videoChanged ? true : p.isPlaying,
        skinId: p.skinId,
        floatingOverlayEnabled: p.floatingOverlayEnabled,
        backgroundAudioEnabled: p.backgroundAudioEnabled,
        isMobileViewport: p.isMobileViewport,
        hasNext: p.hasNext,
        hasPrev: p.hasPrev,
      });
    };

    pushState(true);
    const timer = setInterval(() => pushState(false), 500);
    return () => {
      clearInterval(timer);
    };
  }, [
    enabled,
    videoId,
    title,
    channelTitle,
    thumbnailUrl,
    audioTrackId,
    durationSec,
    isPlaying,
    skinId,
    floatingOverlayEnabled,
    backgroundAudioEnabled,
    isMobileViewport,
    hasNext,
    hasPrev,
    ytPlayerRef,
  ]);

  // Limpiar estado nativo al cerrar o desmontar completamente el reproductor
  useEffect(() => {
    if (!enabled || !isCapacitorAndroid()) return;
    return () => {
      void clearNativePlayerState();
    };
  }, [enabled]);

  // Escuchar eventos nativos (seek al regresar a la app + controles Next/Prev/Play/Pause/Cerrar/Maximizar)
  useEffect(() => {
    if (!enabled || !isCapacitorAndroid()) return;
    let mounted = true;
    let unsubSeek = () => {};
    let unsubAction = () => {};
    let removeAppState: (() => Promise<void>) | null = null;

    const applySeekToWebPlayer = (targetSec: number, shouldPlay: boolean) => {
      const player = ytPlayerRef.current;
      if (player) {
        try {
          if (typeof targetSec === 'number' && Number.isFinite(targetSec) && targetSec >= 0) {
            player.seekTo?.(targetSec, true);
          }
          if (shouldPlay) {
            player.playVideo?.();
            setTimeout(() => {
              if (!mounted) return;
              try {
                if (ytPlayerRef.current?.getPlayerState?.() !== 1) {
                  ytPlayerRef.current?.playVideo?.();
                }
              } catch {
                // ignore
              }
            }, 220);
            setTimeout(() => {
              if (!mounted) return;
              try {
                if (ytPlayerRef.current?.getPlayerState?.() !== 1) {
                  ytPlayerRef.current?.playVideo?.();
                }
              } catch {
                // ignore
              }
            }, 550);
            setTimeout(() => {
              if (!mounted) return;
              try {
                if (ytPlayerRef.current?.getPlayerState?.() !== 1) {
                  ytPlayerRef.current?.playVideo?.();
                }
              } catch {
                // ignore
              }
            }, 950);
          } else {
            player.pauseVideo?.();
          }
        } catch {
          // ignore if iframe reloading
        }
      }
      onSyncTimeRef.current?.(targetSec, shouldPlay);
    };

    void (async () => {
      const s1 = await subscribeNativeSeekSync((ev) => {
        if (!mounted || !ev.videoId || ev.videoId !== videoIdRef.current) return;
        lastSeekSyncAtRef.current = Date.now();
        applySeekToWebPlayer(ev.currentTime, ev.isPlaying);
      });
      if (!mounted) {
        s1();
      } else {
        unsubSeek = s1;
      }

      const s2 = await subscribeNativeTransportAction((ev) => {
        if (!mounted) return;
        if (ev.action === 'next') {
          onNextRef.current?.();
        } else if (ev.action === 'prev') {
          onPrevRef.current?.();
        } else if (ev.action === 'play') {
          ytPlayerRef.current?.playVideo?.();
          onSyncTimeRef.current?.(
            typeof ev.currentTime === 'number'
              ? ev.currentTime
              : (ytPlayerRef.current?.getCurrentTime?.() ?? 0),
            true
          );
        } else if (ev.action === 'pause') {
          ytPlayerRef.current?.pauseVideo?.();
          onSyncTimeRef.current?.(
            typeof ev.currentTime === 'number'
              ? ev.currentTime
              : (ytPlayerRef.current?.getCurrentTime?.() ?? 0),
            false
          );
        } else if (ev.action === 'close') {
          ytPlayerRef.current?.pauseVideo?.();
          onCloseRef.current?.();
        } else if (ev.action === 'maximize') {
          onMaximizeRef.current?.();
        }
      });
      if (!mounted) {
        s2();
      } else {
        unsubAction = s2;
      }

      try {
        const handle = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (!mounted || !isActive) return;
          if (Date.now() - lastSeekSyncAtRef.current < 500) return;
          void (async () => {
            const pos = await getNativePlaybackPosition();
            if (!mounted || !pos || !pos.active || pos.videoId !== videoIdRef.current) return;
            if (pos.mode !== 'none' || pos.currentTime > 0) {
              applySeekToWebPlayer(pos.currentTime, pos.isPlaying);
            }
          })();
        });
        if (!mounted) {
          void handle.remove();
        } else {
          removeAppState = () => handle.remove();
        }
      } catch {
        // ignore outside Capacitor runtime
      }
    })();

    return () => {
      mounted = false;
      unsubSeek();
      unsubAction();
      if (removeAppState) {
        void removeAppState();
      }
    };
  }, [enabled, ytPlayerRef]);
}
