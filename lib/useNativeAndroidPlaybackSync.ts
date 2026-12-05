'use client';

import { useEffect, useRef } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import type { YTPlayerInstance } from '@/lib/youtube-iframe-api';
import {
  buildAudioStreamUrl,
  clearNativePlayerState,
  getNativePlaybackPosition,
  isCapacitorAndroid,
  type NativeAudioFallbackEvent,
  type NativeAudioReadyEvent,
  subscribeNativeAudioFallback,
  subscribeNativeAudioReady,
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
  currentTimeSec?: number;
  isPlaying: boolean;
  skinId: 'skin_reproductor' | 'youtube_mobile' | 'skin_spotify' | 'default';
  floatingOverlayEnabled?: boolean;
  backgroundAudioEnabled?: boolean;
  isMobileViewport?: boolean;
  audioOnlyMode?: boolean;
  audioReady?: boolean;
  audioFallbackActive?: boolean;
  hasNext?: boolean;
  hasPrev?: boolean;
  ytPlayerRef: React.MutableRefObject<YTPlayerInstance | null>;
  onSyncTimeFromNative?: (currentTime: number, isPlaying: boolean) => void;
  onAudioFallback?: (ev: NativeAudioFallbackEvent) => void;
  onAudioReady?: (ev: NativeAudioReadyEvent) => void;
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
  currentTimeSec = 0,
  isPlaying,
  skinId,
  floatingOverlayEnabled = true,
  backgroundAudioEnabled = true,
  isMobileViewport = false,
  audioOnlyMode = false,
  audioReady = true,
  audioFallbackActive = false,
  hasNext = false,
  hasPrev = false,
  ytPlayerRef,
  onSyncTimeFromNative,
  onAudioFallback,
  onAudioReady,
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

  const currentTimeSecRef = useRef(currentTimeSec);
  currentTimeSecRef.current = currentTimeSec;

  const audioOnlyModeRef = useRef(audioOnlyMode);
  audioOnlyModeRef.current = audioOnlyMode;

  const audioReadyRef = useRef(audioReady);
  audioReadyRef.current = audioReady;

  const audioFallbackRef = useRef(audioFallbackActive);
  audioFallbackRef.current = audioFallbackActive;

  const lastSeekSyncAtRef = useRef(0);
  const resumeSeekGuardRef = useRef<{
    videoId: string;
    targetSec: number;
    shouldPlay: boolean;
    expiresAt: number;
  } | null>(null);

  const onSyncTimeRef = useRef(onSyncTimeFromNative);
  onSyncTimeRef.current = onSyncTimeFromNative;
  const onAudioFallbackRef = useRef(onAudioFallback);
  onAudioFallbackRef.current = onAudioFallback;
  const onAudioReadyRef = useRef(onAudioReady);
  onAudioReadyRef.current = onAudioReady;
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
    audioOnlyMode,
    audioFallbackActive,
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
    audioOnlyMode,
    audioFallbackActive,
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
      const isNativeAudioOnly = Boolean(p.audioOnlyMode && !p.audioFallbackActive);
      const player = ytPlayerRef.current;
      const rawTime = isNativeAudioOnly
        ? videoChanged
          ? 0
          : currentTimeSecRef.current
        : !isHidden
        ? player?.getCurrentTime?.()
        : 0;
      const rawDuration = player?.getDuration?.();
      let currentTime =
        typeof rawTime === 'number' && Number.isFinite(rawTime) && rawTime >= 0
          ? rawTime
          : 0;
      let effectivePlaying = isHidden && videoChanged ? true : p.isPlaying;

      // Proteger contra lecturas a 0:00 mientras el IFrame de YouTube despierta tras volver a la app
      const guard = resumeSeekGuardRef.current;
      if (
        !isNativeAudioOnly &&
        !videoChanged &&
        guard &&
        guard.videoId === p.videoId &&
        Date.now() < guard.expiresAt &&
        guard.targetSec > 2.0
      ) {
        if (currentTime < Math.max(1.5, guard.targetSec - 2.5)) {
          currentTime = guard.targetSec;
          effectivePlaying = guard.shouldPlay;
        } else if (currentTime >= guard.targetSec - 1.5) {
          resumeSeekGuardRef.current = null;
        }
      }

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
        isPlaying: effectivePlaying,
        skinId: p.skinId,
        floatingOverlayEnabled: p.floatingOverlayEnabled,
        backgroundAudioEnabled: p.backgroundAudioEnabled,
        isMobileViewport: p.isMobileViewport,
        audioOnlyMode: Boolean(p.audioOnlyMode),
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
    audioOnlyMode,
    audioFallbackActive,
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

  // Escuchar eventos nativos (seek al regresar a la app + controles Next/Prev/Play/Pause/Cerrar/Maximizar + Fallback Solo Audio)
  useEffect(() => {
    if (!enabled || !isCapacitorAndroid()) return;
    let mounted = true;
    let unsubSeek = () => {};
    let unsubAction = () => {};
    let unsubFallback = () => {};
    let unsubReady = () => {};
    let removeAppState: (() => Promise<void>) | null = null;
    let seekTimers: Array<ReturnType<typeof setTimeout>> = [];

    const clearSeekTimers = () => {
      for (const t of seekTimers) clearTimeout(t);
      seekTimers = [];
    };

    const applySeekToWebPlayer = (
      targetSec: number,
      shouldPlay: boolean,
      nativeMode?: 'none' | 'overlay' | 'audio'
    ) => {
      // En Solo Audio con MediaPlaybackService activo, no tocar el IFrame: la UI lee el segundo vivo
      if (
        audioOnlyModeRef.current &&
        !audioFallbackRef.current &&
        audioReadyRef.current &&
        (nativeMode === 'audio' || nativeMode === undefined)
      ) {
        onSyncTimeRef.current?.(targetSec, shouldPlay);
        return;
      }

      clearSeekTimers();
      const targetVideoId = videoIdRef.current;
      const safeTarget =
        typeof targetSec === 'number' && Number.isFinite(targetSec) && targetSec >= 0
          ? targetSec
          : 0;

      resumeSeekGuardRef.current = {
        videoId: targetVideoId,
        targetSec: safeTarget,
        shouldPlay,
        expiresAt: Date.now() + 3500,
      };
      onSyncTimeRef.current?.(safeTarget, shouldPlay);

      const enforce = (allowReseek: boolean) => {
        if (!mounted || videoIdRef.current !== targetVideoId) return;
        const player = ytPlayerRef.current;
        if (!player) return;
        try {
          const cur = player.getCurrentTime?.();
          const curValid = typeof cur === 'number' && Number.isFinite(cur);
          if (allowReseek) {
            if (!curValid || (safeTarget > 1.5 && cur < safeTarget - 1.8) || Math.abs(cur - safeTarget) > 2.5) {
              player.seekTo?.(safeTarget, true);
            }
          }
          const state = player.getPlayerState?.();
          if (shouldPlay) {
            if (state !== 1) {
              player.playVideo?.();
            }
          } else if (state === 1) {
            player.pauseVideo?.();
          }
        } catch {
          // ignore if iframe reloading
        }
      };

      enforce(true);

      for (const delayMs of [180, 450, 850, 1400, 2100]) {
        const timer = setTimeout(() => {
          if (!mounted || videoIdRef.current !== targetVideoId) return;
          if (audioOnlyModeRef.current && !audioFallbackRef.current) return;
          const player = ytPlayerRef.current;
          if (!player) return;
          try {
            const cur = player.getCurrentTime?.();
            const state = player.getPlayerState?.();
            const curValid = typeof cur === 'number' && Number.isFinite(cur);
            const fellBackToZero = safeTarget > 1.5 && (!curValid || cur < safeTarget - 1.8);
            if (fellBackToZero) {
              player.seekTo?.(safeTarget, true);
            }
            if (shouldPlay && state !== 1) {
              player.playVideo?.();
            } else if (!shouldPlay && state === 1) {
              player.pauseVideo?.();
            }
            const aligned = !fellBackToZero && (!shouldPlay || state === 1);
            if (aligned && delayMs >= 850) {
              resumeSeekGuardRef.current = null;
            }
          } catch {
            // ignore
          }
        }, delayMs);
        seekTimers.push(timer);
      }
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
          if (!(audioOnlyModeRef.current && !audioFallbackRef.current && audioReadyRef.current)) {
            ytPlayerRef.current?.playVideo?.();
          }
          onSyncTimeRef.current?.(
            typeof ev.currentTime === 'number'
              ? ev.currentTime
              : (ytPlayerRef.current?.getCurrentTime?.() ?? currentTimeSecRef.current),
            true
          );
        } else if (ev.action === 'pause') {
          if (!(audioOnlyModeRef.current && !audioFallbackRef.current && audioReadyRef.current)) {
            ytPlayerRef.current?.pauseVideo?.();
          }
          onSyncTimeRef.current?.(
            typeof ev.currentTime === 'number'
              ? ev.currentTime
              : (ytPlayerRef.current?.getCurrentTime?.() ?? currentTimeSecRef.current),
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

      const s3 = await subscribeNativeAudioFallback((ev) => {
        if (!mounted || !ev.videoId || ev.videoId !== videoIdRef.current) return;
        onAudioFallbackRef.current?.(ev);
      });
      if (!mounted) {
        s3();
      } else {
        unsubFallback = s3;
      }

      const s4 = await subscribeNativeAudioReady((ev) => {
        if (!mounted || !ev.videoId || ev.videoId !== videoIdRef.current) return;
        onAudioReadyRef.current?.(ev);
      });
      if (!mounted) {
        s4();
      } else {
        unsubReady = s4;
      }

      try {
        const handle = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (!mounted || !isActive) return;
          if (Date.now() - lastSeekSyncAtRef.current < 450) return;
          void (async () => {
            const pos = await getNativePlaybackPosition();
            if (!mounted || !pos || !pos.active || pos.videoId !== videoIdRef.current) return;
            if (pos.audioFallback && audioOnlyModeRef.current) {
              onAudioFallbackRef.current?.({
                videoId: pos.videoId,
                currentTime: pos.currentTime,
                isPlaying: pos.isPlaying,
              });
              return;
            }
            if (pos.mode === 'audio' && audioOnlyModeRef.current && !audioFallbackRef.current) {
              if (pos.audioReady) {
                onAudioReadyRef.current?.({
                  videoId: pos.videoId,
                  currentTime: pos.currentTime,
                  isPlaying: pos.isPlaying,
                });
              } else {
                onSyncTimeRef.current?.(pos.currentTime, pos.isPlaying);
              }
              return;
            }
            if (pos.mode !== 'none' || pos.currentTime > 0) {
              applySeekToWebPlayer(pos.currentTime, pos.isPlaying, pos.mode);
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
      clearSeekTimers();
      unsubSeek();
      unsubAction();
      unsubFallback();
      unsubReady();
      if (removeAppState) {
        void removeAppState();
      }
    };
  }, [enabled, ytPlayerRef]);
}
