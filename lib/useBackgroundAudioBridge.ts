'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { YTPlayerInstance } from '@/lib/youtube-iframe-api';

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export type BackgroundAudioStatus =
  | 'idle'
  | 'preparing'
  | 'ready'
  | 'needs_tap'
  | 'fallback_iframe';

export interface BackgroundAudioBridgeParams {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
  durationSec?: number;
  ytPlayerRef: React.MutableRefObject<YTPlayerInstance | null>;
  ytReady: boolean;
  isPlaying?: boolean;
  onSyncForegroundState?: (timeSec: number, playing: boolean) => void;
  onNextTrack?: () => void;
  onPrevTrack?: () => void;
  onTrackEndedInBackground?: () => void;
  enabled?: boolean;
}

// Singleton HTMLAudioElement compartido entre vistas/skins para conservar el desbloqueo en iOS Safari y Android Chrome
let sharedAudioEl: HTMLAudioElement | null = null;
let sharedAudioUnlocked = false;
let sharedAudioOwnerId = 0;
let ownerSequence = 0;
let globalUnlockInstalled = false;

function getOrCreateSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioEl) {
    const audio = new window.Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audio.setAttribute('webkit-playsinline', '');
    sharedAudioEl = audio;
  }
  return sharedAudioEl;
}

export function unlockSharedAudio(): void {
  const audio = getOrCreateSharedAudio();
  if (!audio) return;
  if (sharedAudioUnlocked) return;

  // Si ya está reproduciendo un stream real, ya está desbloqueado
  if (!audio.paused && audio.src && !audio.src.startsWith('data:')) {
    sharedAudioUnlocked = true;
    return;
  }

  try {
    // Desbloquear con muted=false sobre WAV silencioso para que iOS Safari habilite audio real tras cambiar src
    audio.muted = false;
    audio.src = SILENT_WAV_DATA_URI;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      void playPromise
        .then(() => {
          sharedAudioUnlocked = true;
          if (audio.src.startsWith('data:audio/wav')) {
            audio.pause();
          }
        })
        .catch(() => {
          // Se reintentará en el siguiente gesto táctil/clic del usuario
        });
    }
  } catch {
    // ignorar
  }
}

export function installGlobalAudioUnlock(): void {
  if (typeof window === 'undefined' || globalUnlockInstalled) return;
  globalUnlockInstalled = true;

  const onFirstGesture = () => {
    unlockSharedAudio();
    if (sharedAudioUnlocked) {
      window.removeEventListener('pointerdown', onFirstGesture, true);
      window.removeEventListener('touchstart', onFirstGesture, true);
      window.removeEventListener('keydown', onFirstGesture, true);
    }
  };

  window.addEventListener('pointerdown', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('touchstart', onFirstGesture, { capture: true, passive: true });
  window.addEventListener('keydown', onFirstGesture, { capture: true, passive: true });
}

export function useBackgroundAudioBridge({
  videoId,
  title,
  channelTitle,
  thumbnailUrl,
  durationSec = 0,
  ytPlayerRef,
  ytReady,
  isPlaying,
  onSyncForegroundState,
  onNextTrack,
  onPrevTrack,
  onTrackEndedInBackground,
  enabled = true,
}: BackgroundAudioBridgeParams) {
  const [isBackgroundAudioActive, setIsBackgroundAudioActive] = useState(false);
  const [isAudioMasterActive, setIsAudioMasterActive] = useState(false);
  const [audioOnlyMode, setAudioOnlyModeState] = useState(false);
  const [audioStatus, setAudioStatus] = useState<BackgroundAudioStatus>('idle');

  const myOwnerIdRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isBackgroundAudioActiveRef = useRef(false);
  const isAudioMasterActiveRef = useRef(false);
  const audioOnlyModeRef = useRef(false);
  const audioStatusRef = useRef<BackgroundAudioStatus>('idle');

  const explicitUserPauseRef = useRef(false);
  const wasPlayingWhileVisibleRef = useRef(false);
  const lastPlayingStateAtRef = useRef(0);
  const lastKnownTimeRef = useRef(0);

  const preparedVideoIdRef = useRef<string | null>(null);
  const streamReadyForVideoRef = useRef<string | null>(null);
  const handoffInFlightRef = useRef<string | null>(null);
  const lastEndedNotifiedVideoRef = useRef<{ id: string; at: number }>({ id: '', at: 0 });

  // Detección y sincronización de acciones directas dentro del iframe (p.ej. skin predeterminada)
  const prevYtStateRef = useRef<number>(-1);
  const prevYtTimeRef = useRef<number>(0);
  const syncGraceUntilRef = useRef<number>(0);
  const ignoreYtPauseUntilRef = useRef<number>(0);
  const lastYtSeekCorrectionAtRef = useRef<number>(0);
  const lastUiTimeEmitAtRef = useRef<number>(0);

  const retryPlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryPlayTimer2Ref = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs actualizadas para callbacks sin reiniciar listeners
  const videoIdRef = useRef(videoId);
  const titleRef = useRef(title);
  const channelTitleRef = useRef(channelTitle);
  const thumbnailUrlRef = useRef(thumbnailUrl);
  const durationSecRef = useRef(durationSec);
  const ytReadyRef = useRef(ytReady);
  const onSyncForegroundRef = useRef(onSyncForegroundState);
  const onNextTrackRef = useRef(onNextTrack);
  const onPrevTrackRef = useRef(onPrevTrack);
  const onTrackEndedRef = useRef(onTrackEndedInBackground);

  videoIdRef.current = videoId;
  titleRef.current = title;
  channelTitleRef.current = channelTitle;
  thumbnailUrlRef.current = thumbnailUrl;
  durationSecRef.current = durationSec;
  ytReadyRef.current = ytReady;
  onSyncForegroundRef.current = onSyncForegroundState;
  onNextTrackRef.current = onNextTrack;
  onPrevTrackRef.current = onPrevTrack;
  onTrackEndedRef.current = onTrackEndedInBackground;

  const setAudioStatusSafe = useCallback((next: BackgroundAudioStatus) => {
    audioStatusRef.current = next;
    setAudioStatus(next);
  }, []);

  const setAudioMasterSafe = useCallback((next: boolean) => {
    isAudioMasterActiveRef.current = next;
    setIsAudioMasterActive(next);
  }, []);

  const setBackgroundAudioSafe = useCallback((next: boolean) => {
    isBackgroundAudioActiveRef.current = next;
    setIsBackgroundAudioActive(next);
  }, []);

  const updateMediaSession = useCallback(
    (playbackState: 'playing' | 'paused' | 'none', positionSec?: number) => {
      if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
      const ms = navigator.mediaSession;
      const vid = videoIdRef.current;
      const thumb =
        thumbnailUrlRef.current || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

      try {
        if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
          ms.metadata = new window.MediaMetadata({
            title: titleRef.current || 'Reproduciendo',
            artist: channelTitleRef.current || 'YouTube',
            album: 'YouTube Content Kit',
            artwork: [
              { src: thumb, sizes: '480x360', type: 'image/jpeg' },
              {
                src: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                sizes: '480x360',
                type: 'image/jpeg',
              },
            ],
          });
        }
        ms.playbackState = playbackState;

        if (typeof ms.setPositionState === 'function') {
          const audio = audioRef.current;
          const dur =
            audio && Number.isFinite(audio.duration) && audio.duration > 0
              ? audio.duration
              : durationSecRef.current;
          const pos =
            typeof positionSec === 'number'
              ? positionSec
              : isAudioMasterActiveRef.current && audio
              ? audio.currentTime
              : lastKnownTimeRef.current;

          if (dur > 0 && Number.isFinite(pos) && pos >= 0 && pos <= dur) {
            ms.setPositionState({
              duration: dur,
              playbackRate: audio?.playbackRate || 1,
              position: pos,
            });
          }
        }
      } catch {
        // Algunos navegadores lanzan errores si MediaMetadata o setPositionState no es soportado
      }
    },
    []
  );

  // Handoff sin cortes en primer plano (silencia iframe y deja <audio> como maestro)
  const attemptAudioMasterHandoff = useCallback(
    async (vid: string, forceImmediatePlay = false) => {
      const audio = audioRef.current;
      if (!audio || !enabled) return false;
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return false;
      if (videoIdRef.current !== vid || !/^[a-zA-Z0-9_-]{11}$/.test(vid)) return false;
      if (streamReadyForVideoRef.current !== vid) return false;
      if (handoffInFlightRef.current === vid) return false;
      if (explicitUserPauseRef.current && !forceImmediatePlay) return false;

      const player = ytPlayerRef.current;
      const ytState = player?.getPlayerState?.();
      const isHidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const shouldBePlaying =
        forceImmediatePlay ||
        audioOnlyModeRef.current ||
        isHidden ||
        ytState === 1 ||
        ytState === 3 ||
        wasPlayingWhileVisibleRef.current ||
        Date.now() - lastPlayingStateAtRef.current < 2500;

      if (!shouldBePlaying) return false;

      const streamPath = `/api/youtube/audio-stream?videoId=${encodeURIComponent(vid)}`;
      if (!audio.src.includes(streamPath)) {
        audio.src = streamPath;
        audio.load();
      }

      if (audio.readyState < 2 && !forceImmediatePlay) {
        return false;
      }

      handoffInFlightRef.current = vid;
      try {
        const ytTime = player?.getCurrentTime?.();
        const targetSec =
          typeof ytTime === 'number' && Number.isFinite(ytTime) && ytTime > 0
            ? ytTime
            : lastKnownTimeRef.current;

        const ytRate = player?.getPlaybackRate?.();
        if (typeof ytRate === 'number' && ytRate >= 0.25 && ytRate <= 2.5) {
          audio.playbackRate = ytRate;
        }

        // Silenciamos temporalmente el <audio> mientras arranca su pipeline, y el iframe sigue sonando esos ~20ms
        const keepAudioMutedUntilReady =
          !audioOnlyModeRef.current && !isHidden && ytState === 1 && !player?.isMuted?.();
        audio.muted = keepAudioMutedUntilReady;

        if (targetSec > 0.35) {
          try {
            if (!Number.isFinite(audio.duration) || audio.duration <= 0 || targetSec < audio.duration - 0.5) {
              audio.currentTime = targetSec;
            }
          } catch {
            // ignorar si aún no es seekable
          }
        }

        await audio.play();

        if (myOwnerIdRef.current !== sharedAudioOwnerId || videoIdRef.current !== vid) {
          audio.pause();
          audio.muted = false;
          return false;
        }

        sharedAudioUnlocked = true;

        // Realinear por si el video avanzó unos milisegundos durante play()
        if (!audioOnlyModeRef.current && !isHidden) {
          const freshYtTime = player?.getCurrentTime?.();
          if (
            typeof freshYtTime === 'number' &&
            Number.isFinite(freshYtTime) &&
            Math.abs(freshYtTime - audio.currentTime) > 0.3
          ) {
            try {
              audio.currentTime = freshYtTime;
              lastKnownTimeRef.current = freshYtTime;
            } catch {
              // ignore
            }
          }
          try {
            player?.mute?.();
          } catch {
            // ignore
          }
          audio.muted = false;
        } else {
          ignoreYtPauseUntilRef.current = Date.now() + 1500;
          try {
            player?.pauseVideo?.();
            player?.mute?.();
          } catch {
            // ignore
          }
          audio.muted = false;
        }

        syncGraceUntilRef.current = Date.now() + 1000;
        prevYtTimeRef.current = audio.currentTime;
        setAudioMasterSafe(true);
        setAudioStatusSafe('ready');
        updateMediaSession('playing', audio.currentTime);
        return true;
      } catch (err: unknown) {
        audio.muted = false;
        const name = (err as Error)?.name || '';
        if (name === 'NotAllowedError') {
          setAudioStatusSafe('needs_tap');
        }
        // Mantener iframe con audio normal para nunca dejar en silencio al usuario
        try {
          player?.unMute?.();
        } catch {
          // ignore
        }
        return false;
      } finally {
        if (handoffInFlightRef.current === vid) {
          handoffInFlightRef.current = null;
        }
      }
    },
    [enabled, setAudioMasterSafe, setAudioStatusSafe, updateMediaSession, ytPlayerRef]
  );

  // Preparar el flujo del video actual apenas se selecciona (siempre automático en primer plano)
  const prepareAndConnectVideoAudio = useCallback(
    async (vid: string, forceImmediatePlay = false) => {
      const audio = audioRef.current;
      if (!audio || !enabled || !/^[a-zA-Z0-9_-]{11}$/.test(vid)) return;

      const streamPath = `/api/youtube/audio-stream?videoId=${encodeURIComponent(vid)}`;
      setAudioStatusSafe('preparing');

      // Asegurar que la URL del stream esté lista y verificar si YouTube permite extraerla
      try {
        const res = await fetch(`${streamPath}&prepare=1`, { cache: 'no-store' });
        if (myOwnerIdRef.current !== sharedAudioOwnerId || videoIdRef.current !== vid) return;
        const data = (await res.json().catch(() => null)) as {
          ready?: boolean;
          botBlocked?: boolean;
        } | null;

        if (!res.ok || !data?.ready) {
          streamReadyForVideoRef.current = null;
          setAudioMasterSafe(false);
          setAudioStatusSafe('fallback_iframe');
          if (!audioOnlyModeRef.current) {
            try {
              ytPlayerRef.current?.unMute?.();
            } catch {
              // ignore
            }
          }
          return;
        }

        streamReadyForVideoRef.current = vid;
      } catch {
        if (videoIdRef.current === vid) {
          setAudioMasterSafe(false);
          setAudioStatusSafe('fallback_iframe');
          try {
            ytPlayerRef.current?.unMute?.();
          } catch {
            // ignore
          }
        }
        return;
      }

      if (myOwnerIdRef.current !== sharedAudioOwnerId || videoIdRef.current !== vid) return;

      // Precargar el audio real inmediatamente en el elemento <audio>
      if (!audio.src.includes(streamPath)) {
        const onCanPlay = () => {
          audio.removeEventListener('canplay', onCanPlay);
          if (videoIdRef.current === vid && myOwnerIdRef.current === sharedAudioOwnerId) {
            void attemptAudioMasterHandoff(vid, forceImmediatePlay);
          }
        };
        audio.addEventListener('canplay', onCanPlay, { once: true });
        audio.src = streamPath;
        audio.load();
      } else if (audio.readyState >= 2) {
        void attemptAudioMasterHandoff(vid, forceImmediatePlay);
      }
    },
    [attemptAudioMasterHandoff, enabled, setAudioMasterSafe, setAudioStatusSafe, ytPlayerRef]
  );

  // Sincronizar prop isPlaying si la skin lo provee
  useEffect(() => {
    if (typeof isPlaying !== 'boolean') return;
    if (isPlaying) {
      explicitUserPauseRef.current = false;
      wasPlayingWhileVisibleRef.current = true;
      lastPlayingStateAtRef.current = Date.now();
    } else if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      !audioOnlyModeRef.current
    ) {
      wasPlayingWhileVisibleRef.current = false;
    }
  }, [isPlaying]);

  const notifyExplicitPause = useCallback(() => {
    explicitUserPauseRef.current = true;
    wasPlayingWhileVisibleRef.current = false;
    ignoreYtPauseUntilRef.current = Date.now() + 900;
    const audio = audioRef.current;
    if (audio && (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current)) {
      audio.pause();
      updateMediaSession('paused', audio.currentTime);
    }
  }, [updateMediaSession]);

  const notifyExplicitPlay = useCallback(() => {
    explicitUserPauseRef.current = false;
    wasPlayingWhileVisibleRef.current = true;
    lastPlayingStateAtRef.current = Date.now();
    unlockSharedAudio();

    const audio = audioRef.current;
    const vid = videoIdRef.current;
    if (audio && (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current)) {
      void audio
        .play()
        .then(() => {
          setAudioStatusSafe('ready');
          updateMediaSession('playing', audio.currentTime);
        })
        .catch(() => {});
    } else if (streamReadyForVideoRef.current === vid) {
      void attemptAudioMasterHandoff(vid, true);
    }
  }, [attemptAudioMasterHandoff, setAudioStatusSafe, updateMediaSession]);

  const notifyExplicitSeek = useCallback(
    (seconds: number) => {
      if (!Number.isFinite(seconds) || seconds < 0) return;
      lastKnownTimeRef.current = seconds;
      prevYtTimeRef.current = seconds;
      syncGraceUntilRef.current = Date.now() + 1100;

      const audio = audioRef.current;
      if (audio && (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current)) {
        try {
          if (!Number.isFinite(audio.duration) || audio.duration <= 0 || seconds < audio.duration - 0.25) {
            audio.currentTime = seconds;
          }
          updateMediaSession(audio.paused ? 'paused' : 'playing', seconds);
        } catch {
          // ignorar
        }
      }
    },
    [updateMediaSession]
  );

  const setAudioOnlyMode = useCallback(
    (next: boolean) => {
      unlockSharedAudio();
      audioOnlyModeRef.current = next;
      setAudioOnlyModeState(next);

      const audio = audioRef.current;
      const player = ytPlayerRef.current;
      const vid = videoIdRef.current;

      if (next) {
        explicitUserPauseRef.current = false;
        wasPlayingWhileVisibleRef.current = true;
        lastPlayingStateAtRef.current = Date.now();

        const ytTime = player?.getCurrentTime?.();
        const resumeSec =
          isAudioMasterActiveRef.current && audio && audio.currentTime > 0
            ? audio.currentTime
            : typeof ytTime === 'number' && Number.isFinite(ytTime) && ytTime >= 0
            ? ytTime
            : lastKnownTimeRef.current;
        lastKnownTimeRef.current = resumeSec;

        ignoreYtPauseUntilRef.current = Date.now() + 1500;
        try {
          player?.pauseVideo?.();
          player?.mute?.();
        } catch {
          // ignore
        }

        setBackgroundAudioSafe(true);

        if (isAudioMasterActiveRef.current && audio && audio.src.includes(encodeURIComponent(vid))) {
          audio.muted = false;
          if (audio.paused) {
            void audio.play().catch(() => {});
          }
          updateMediaSession('playing', audio.currentTime);
        } else if (streamReadyForVideoRef.current === vid) {
          void attemptAudioMasterHandoff(vid, true);
        } else {
          void prepareAndConnectVideoAudio(vid, true);
        }
      } else {
        const isHidden =
          typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (!isHidden) {
          setBackgroundAudioSafe(false);
        }

        const audioTime =
          audio && Number.isFinite(audio.currentTime) && audio.currentTime >= 0
            ? audio.currentTime
            : lastKnownTimeRef.current;
        const shouldPlayVideo =
          !explicitUserPauseRef.current &&
          (audio ? !audio.paused && !audio.ended : wasPlayingWhileVisibleRef.current);

        syncGraceUntilRef.current = Date.now() + 1400;
        prevYtTimeRef.current = audioTime;

        const restoreVideo = () => {
          const p = ytPlayerRef.current;
          if (!p) return;
          try {
            if (isAudioMasterActiveRef.current) {
              p.mute?.();
            } else {
              p.unMute?.();
            }
            p.seekTo?.(audioTime, true);
            if (shouldPlayVideo) {
              p.playVideo?.();
            } else {
              p.pauseVideo?.();
            }
          } catch {
            // ignore
          }
        };

        restoreVideo();
        setTimeout(restoreVideo, 320);
        onSyncForegroundRef.current?.(audioTime, shouldPlayVideo);
      }
    },
    [
      attemptAudioMasterHandoff,
      prepareAndConnectVideoAudio,
      setBackgroundAudioSafe,
      updateMediaSession,
      ytPlayerRef,
    ]
  );

  const toggleAudioOnlyMode = useCallback(() => {
    setAudioOnlyMode(!audioOnlyModeRef.current);
  }, [setAudioOnlyMode]);

  const retryAudioMaster = useCallback(() => {
    unlockSharedAudio();
    const vid = videoIdRef.current;
    if (streamReadyForVideoRef.current === vid) {
      void attemptAudioMasterHandoff(vid, false);
    } else {
      preparedVideoIdRef.current = null;
      void prepareAndConnectVideoAudio(vid, audioOnlyModeRef.current);
    }
  }, [attemptAudioMasterHandoff, prepareAndConnectVideoAudio]);

  // Inicializar único elemento <audio> compartido, Media Session y Visibility
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') return;

    installGlobalAudioUnlock();
    const audio = getOrCreateSharedAudio();
    if (!audio) return;

    const myId = ++ownerSequence;
    myOwnerIdRef.current = myId;
    sharedAudioOwnerId = myId;
    audioRef.current = audio;

    const handleGestureUnlock = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      unlockSharedAudio();
      if (
        (audioStatusRef.current === 'needs_tap' ||
          (!isAudioMasterActiveRef.current &&
            streamReadyForVideoRef.current === videoIdRef.current &&
            !explicitUserPauseRef.current)) &&
        document.visibilityState === 'visible'
      ) {
        void attemptAudioMasterHandoff(videoIdRef.current, audioOnlyModeRef.current);
      }
    };
    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true });
    window.addEventListener('touchstart', handleGestureUnlock, { passive: true });
    window.addEventListener('keydown', handleGestureUnlock, { passive: true });

    const handleAudioEnded = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      if (!isAudioMasterActiveRef.current && !isBackgroundAudioActiveRef.current) return;

      const vid = videoIdRef.current;
      const now = Date.now();
      if (
        lastEndedNotifiedVideoRef.current.id === vid &&
        now - lastEndedNotifiedVideoRef.current.at < 2000
      ) {
        return;
      }
      lastEndedNotifiedVideoRef.current = { id: vid, at: now };

      if (isBackgroundAudioActiveRef.current || audioOnlyModeRef.current) {
        if (onTrackEndedRef.current) {
          onTrackEndedRef.current();
        } else if (onNextTrackRef.current) {
          onNextTrackRef.current();
        }
      }
    };

    const handleAudioTimeUpdate = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      if (!isAudioMasterActiveRef.current && !isBackgroundAudioActiveRef.current) return;
      if (Number.isFinite(audio.currentTime) && audio.currentTime >= 0) {
        lastKnownTimeRef.current = audio.currentTime;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          durationSecRef.current = audio.duration;
        }
        // Si el iframe visual está pausado (Modo Solo Audio o regresando), actualizar la barra del reproductor
        if (
          (isBackgroundAudioActiveRef.current || audioOnlyModeRef.current) &&
          document.visibilityState === 'visible'
        ) {
          const now = Date.now();
          if (now - lastUiTimeEmitAtRef.current >= 250) {
            lastUiTimeEmitAtRef.current = now;
            onSyncForegroundRef.current?.(audio.currentTime, !audio.paused && !audio.ended);
          }
        }
      }
    };

    const handleAudioPlay = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      if (!isAudioMasterActiveRef.current && !isBackgroundAudioActiveRef.current) return;
      explicitUserPauseRef.current = false;
      updateMediaSession('playing', audio.currentTime);
      if (audioOnlyModeRef.current || isBackgroundAudioActiveRef.current) {
        onSyncForegroundRef.current?.(audio.currentTime, true);
      }
    };

    const handleAudioPause = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      if (!isAudioMasterActiveRef.current && !isBackgroundAudioActiveRef.current) return;
      if (document.visibilityState === 'hidden' || audioOnlyModeRef.current) {
        updateMediaSession('paused', audio.currentTime);
        if (document.visibilityState === 'visible' && audioOnlyModeRef.current) {
          onSyncForegroundRef.current?.(audio.currentTime, false);
        }
      }
    };

    const handleAudioError = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      if (!audio.src || audio.src.startsWith('data:')) return;
      setAudioMasterSafe(false);
      setAudioStatusSafe('fallback_iframe');
      if (document.visibilityState === 'visible' && !audioOnlyModeRef.current) {
        try {
          ytPlayerRef.current?.unMute?.();
          if (!explicitUserPauseRef.current) {
            ytPlayerRef.current?.playVideo?.();
          }
        } catch {
          // ignore
        }
      }
    };

    audio.addEventListener('ended', handleAudioEnded);
    audio.addEventListener('timeupdate', handleAudioTimeUpdate);
    audio.addEventListener('play', handleAudioPlay);
    audio.addEventListener('pause', handleAudioPause);
    audio.addEventListener('error', handleAudioError);

    // Handlers globales de Media Session (pantalla apagada / controles de notificación)
    if ('mediaSession' in navigator) {
      const ms = navigator.mediaSession;
      const safeSetHandler = (
        action: MediaSessionAction,
        handler: MediaSessionActionHandler | null
      ) => {
        try {
          ms.setActionHandler(action, handler);
        } catch {
          // Acción no soportada por el navegador actual
        }
      };

      safeSetHandler('play', () => {
        explicitUserPauseRef.current = false;
        wasPlayingWhileVisibleRef.current = true;
        lastPlayingStateAtRef.current = Date.now();
        if (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current) {
          void audio.play().catch(() => {});
          if (
            !isBackgroundAudioActiveRef.current &&
            !audioOnlyModeRef.current &&
            document.visibilityState === 'visible'
          ) {
            ytPlayerRef.current?.playVideo?.();
          }
          updateMediaSession('playing', audio.currentTime);
        } else {
          ytPlayerRef.current?.playVideo?.();
          updateMediaSession('playing');
        }
      });

      safeSetHandler('pause', () => {
        explicitUserPauseRef.current = true;
        wasPlayingWhileVisibleRef.current = false;
        ignoreYtPauseUntilRef.current = Date.now() + 1200;
        if (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current) {
          audio.pause();
          if (!isBackgroundAudioActiveRef.current && !audioOnlyModeRef.current) {
            ytPlayerRef.current?.pauseVideo?.();
          }
          updateMediaSession('paused', audio.currentTime);
        } else {
          ytPlayerRef.current?.pauseVideo?.();
          updateMediaSession('paused');
        }
      });

      safeSetHandler('previoustrack', () => {
        onPrevTrackRef.current?.();
      });

      safeSetHandler('nexttrack', () => {
        onNextTrackRef.current?.();
      });

      safeSetHandler('seekbackward', (details) => {
        const delta = details.seekOffset ?? 10;
        if (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current) {
          const next = Math.max(0, audio.currentTime - delta);
          audio.currentTime = next;
          lastKnownTimeRef.current = next;
          syncGraceUntilRef.current = Date.now() + 1000;
          if (!isBackgroundAudioActiveRef.current && !audioOnlyModeRef.current) {
            ytPlayerRef.current?.seekTo?.(next, true);
          }
          updateMediaSession(audio.paused ? 'paused' : 'playing', next);
        } else {
          const curr = ytPlayerRef.current?.getCurrentTime?.() ?? lastKnownTimeRef.current;
          const next = Math.max(0, curr - delta);
          ytPlayerRef.current?.seekTo?.(next, true);
          lastKnownTimeRef.current = next;
        }
      });

      safeSetHandler('seekforward', (details) => {
        const delta = details.seekOffset ?? 10;
        if (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current) {
          const max =
            Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
          const next = Math.min(max, audio.currentTime + delta);
          audio.currentTime = next;
          lastKnownTimeRef.current = next;
          syncGraceUntilRef.current = Date.now() + 1000;
          if (!isBackgroundAudioActiveRef.current && !audioOnlyModeRef.current) {
            ytPlayerRef.current?.seekTo?.(next, true);
          }
          updateMediaSession(audio.paused ? 'paused' : 'playing', next);
        } else {
          const curr = ytPlayerRef.current?.getCurrentTime?.() ?? lastKnownTimeRef.current;
          const next = curr + delta;
          ytPlayerRef.current?.seekTo?.(next, true);
          lastKnownTimeRef.current = next;
        }
      });

      safeSetHandler('seekto', (details) => {
        if (typeof details.seekTime !== 'number') return;
        const target = Math.max(0, details.seekTime);
        if (isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current) {
          audio.currentTime = target;
          lastKnownTimeRef.current = target;
          syncGraceUntilRef.current = Date.now() + 1000;
          if (!isBackgroundAudioActiveRef.current && !audioOnlyModeRef.current) {
            ytPlayerRef.current?.seekTo?.(target, true);
          }
          updateMediaSession(audio.paused ? 'paused' : 'playing', target);
        } else {
          ytPlayerRef.current?.seekTo?.(target, true);
          lastKnownTimeRef.current = target;
        }
      });
    }

    const handleVisibilityChange = () => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;

      if (document.visibilityState === 'hidden') {
        const ytState = ytPlayerRef.current?.getPlayerState?.();
        const isYtPlayingNow = ytState === 1 || ytState === 3;
        const isAudioPlayingNow =
          isAudioMasterActiveRef.current && !audio.paused && !audio.ended;
        const playedVeryRecently =
          wasPlayingWhileVisibleRef.current || Date.now() - lastPlayingStateAtRef.current < 1500;

        if (
          explicitUserPauseRef.current ||
          (!isAudioPlayingNow && !isYtPlayingNow && !playedVeryRecently)
        ) {
          return;
        }

        const vid = videoIdRef.current;
        const ytCurrentTime = ytPlayerRef.current?.getCurrentTime?.();
        const resumeSec = isAudioPlayingNow
          ? audio.currentTime
          : typeof ytCurrentTime === 'number' && Number.isFinite(ytCurrentTime) && ytCurrentTime >= 0
          ? ytCurrentTime
          : lastKnownTimeRef.current;
        lastKnownTimeRef.current = resumeSec;

        ignoreYtPauseUntilRef.current = Date.now() + 1800;
        try {
          ytPlayerRef.current?.pauseVideo?.();
        } catch {
          // ignore
        }

        setBackgroundAudioSafe(true);

        // Si el <audio> maestro ya estaba sonando en primer plano, NO lo reiniciamos: sigue fluido sin cortes
        if (
          isAudioMasterActiveRef.current &&
          audio.src.includes(encodeURIComponent(vid)) &&
          !audio.error
        ) {
          audio.muted = false;
          if (audio.paused) {
            void audio.play().catch(() => {});
          }
          updateMediaSession('playing', resumeSec);
        } else if (streamReadyForVideoRef.current === vid || audio.src.includes(encodeURIComponent(vid))) {
          // Respaldo de emergencia si apagó la pantalla en los primeros 500ms antes de completar el handoff
          const streamUrl = `/api/youtube/audio-stream?videoId=${encodeURIComponent(vid)}`;
          if (!audio.src.includes(streamUrl)) {
            audio.src = streamUrl;
            audio.load();
          }
          audio.muted = false;
          try {
            if (resumeSec > 0.4) audio.currentTime = resumeSec;
          } catch {
            // ignore
          }
          void audio
            .play()
            .then(() => {
              setAudioMasterSafe(true);
              setAudioStatusSafe('ready');
            })
            .catch(() => {});
          updateMediaSession('playing', resumeSec);
        }
      } else if (document.visibilityState === 'visible') {
        if (!isBackgroundAudioActiveRef.current) return;

        const audioTime =
          Number.isFinite(audio.currentTime) && audio.currentTime >= 0
            ? audio.currentTime
            : lastKnownTimeRef.current;
        const wasPlayingBg = !audio.paused && !audio.ended && !explicitUserPauseRef.current;

        if (audioOnlyModeRef.current) {
          // Seguir en modo Solo Audio: mantener video pausado y sincronizar reloj en UI
          lastKnownTimeRef.current = audioTime;
          onSyncForegroundRef.current?.(audioTime, wasPlayingBg);
          updateMediaSession(wasPlayingBg ? 'playing' : 'paused', audioTime);
          return;
        }

        setBackgroundAudioSafe(false);
        if (retryPlayTimerRef.current) clearTimeout(retryPlayTimerRef.current);
        if (retryPlayTimer2Ref.current) clearTimeout(retryPlayTimer2Ref.current);

        syncGraceUntilRef.current = Date.now() + 1500;
        prevYtTimeRef.current = audioTime;

        const syncVideo = () => {
          const player = ytPlayerRef.current;
          if (!player) return;
          try {
            if (isAudioMasterActiveRef.current && !audio.error) {
              player.mute?.();
            } else {
              player.unMute?.();
            }
            const freshPos =
              isAudioMasterActiveRef.current && Number.isFinite(audio.currentTime)
                ? audio.currentTime
                : audioTime;
            player.seekTo?.(freshPos, true);
            if (wasPlayingBg && !explicitUserPauseRef.current) {
              player.playVideo?.();
              wasPlayingWhileVisibleRef.current = true;
              lastPlayingStateAtRef.current = Date.now();
            } else {
              player.pauseVideo?.();
              wasPlayingWhileVisibleRef.current = false;
            }
          } catch {
            // ignore
          }
        };

        if (!isAudioMasterActiveRef.current) {
          audio.pause();
        }
        syncVideo();
        retryPlayTimerRef.current = setTimeout(syncVideo, 320);
        retryPlayTimer2Ref.current = setTimeout(syncVideo, 850);
        lastKnownTimeRef.current = audioTime;
        onSyncForegroundRef.current?.(audioTime, wasPlayingBg);
        updateMediaSession(wasPlayingBg ? 'playing' : 'paused', audioTime);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pointerdown', handleGestureUnlock);
      window.removeEventListener('touchstart', handleGestureUnlock);
      window.removeEventListener('keydown', handleGestureUnlock);
      audio.removeEventListener('ended', handleAudioEnded);
      audio.removeEventListener('timeupdate', handleAudioTimeUpdate);
      audio.removeEventListener('play', handleAudioPlay);
      audio.removeEventListener('pause', handleAudioPause);
      audio.removeEventListener('error', handleAudioError);
      if (retryPlayTimerRef.current) clearTimeout(retryPlayTimerRef.current);
      if (retryPlayTimer2Ref.current) clearTimeout(retryPlayTimer2Ref.current);

      if (sharedAudioOwnerId === myId) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
        isAudioMasterActiveRef.current = false;
        isBackgroundAudioActiveRef.current = false;
        if ('mediaSession' in navigator) {
          try {
            navigator.mediaSession.playbackState = 'none';
          } catch {
            // ignore
          }
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Sondeo continuo en primer plano:
  // 1) Si el <audio> ya está listo pero aún no hizo handoff, lo activa automáticamente.
  // 2) Sincroniza play/pause/seek/rate desde controles nativos del iframe (skin predeterminada) y evita desfase.
  useEffect(() => {
    if (!enabled || !ytReady) return;

    const interval = setInterval(() => {
      if (myOwnerIdRef.current !== sharedAudioOwnerId) return;
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (isBackgroundAudioActiveRef.current || audioOnlyModeRef.current) return;

      const player = ytPlayerRef.current;
      const audio = audioRef.current;
      if (!player) return;

      const ytState = player.getPlayerState?.();
      const ytTime = player.getCurrentTime?.();
      const ytDur = player.getDuration?.();
      const ytRate = player.getPlaybackRate?.();

      if (typeof ytDur === 'number' && Number.isFinite(ytDur) && ytDur > 0) {
        durationSecRef.current = ytDur;
      }

      // Intentar activar <audio> maestro apenas el video arranque y el buffer esté listo
      if (
        !isAudioMasterActiveRef.current &&
        streamReadyForVideoRef.current === videoIdRef.current &&
        (ytState === 1 || ytState === 3) &&
        !explicitUserPauseRef.current
      ) {
        void attemptAudioMasterHandoff(videoIdRef.current, false);
      }

      if (isAudioMasterActiveRef.current && audio && !audio.error) {
        // Mantener iframe silenciado para evitar doble audio
        try {
          if (typeof player.isMuted === 'function' && !player.isMuted()) {
            player.mute?.();
          }
        } catch {
          // ignore
        }

        // Sincronizar velocidad de reproducción (0.75x - 2x)
        if (
          typeof ytRate === 'number' &&
          ytRate >= 0.25 &&
          ytRate <= 2.5 &&
          Math.abs(audio.playbackRate - ytRate) > 0.01
        ) {
          audio.playbackRate = ytRate;
        }

        // Detectar Play / Pause iniciado directamente dentro del iframe (ej. skin predeterminada)
        if (
          prevYtStateRef.current === 1 &&
          ytState === 2 &&
          Date.now() > ignoreYtPauseUntilRef.current
        ) {
          explicitUserPauseRef.current = true;
          wasPlayingWhileVisibleRef.current = false;
          audio.pause();
          updateMediaSession('paused', audio.currentTime);
        } else if (
          (prevYtStateRef.current === 2 || prevYtStateRef.current === 0 || prevYtStateRef.current === -1) &&
          ytState === 1 &&
          audio.paused &&
          Date.now() > ignoreYtPauseUntilRef.current
        ) {
          explicitUserPauseRef.current = false;
          wasPlayingWhileVisibleRef.current = true;
          lastPlayingStateAtRef.current = Date.now();
          if (typeof ytTime === 'number' && Math.abs(ytTime - audio.currentTime) > 0.45) {
            try {
              audio.currentTime = ytTime;
            } catch {
              // ignore
            }
          }
          void audio.play().catch(() => {});
          updateMediaSession('playing', audio.currentTime);
        }

        // Detectar scrub dentro del iframe vs desfase por buffering
        if (typeof ytTime === 'number' && Number.isFinite(ytTime) && ytTime >= 0) {
          if (Date.now() > syncGraceUntilRef.current) {
            const ytJump = Math.abs(ytTime - prevYtTimeRef.current);
            const audioDiff = Math.abs(ytTime - audio.currentTime);
            if (ytJump > 1.8 && audioDiff > 1.2) {
              // El usuario adelantó/atrasó directamente dentro del iframe de YouTube
              try {
                audio.currentTime = ytTime;
                lastKnownTimeRef.current = ytTime;
                syncGraceUntilRef.current = Date.now() + 1000;
              } catch {
                // ignore
              }
            } else if (
              !audio.paused &&
              audio.readyState >= 3 &&
              ytState === 1 &&
              audioDiff > 0.5 &&
              Date.now() > lastYtSeekCorrectionAtRef.current + 1800
            ) {
              // Video visual se desfasó del maestro <audio>: realinear video suavemente
              lastYtSeekCorrectionAtRef.current = Date.now();
              syncGraceUntilRef.current = Date.now() + 900;
              try {
                player.seekTo?.(audio.currentTime, true);
                prevYtTimeRef.current = audio.currentTime;
              } catch {
                // ignore
              }
            }
          }
          prevYtTimeRef.current = ytTime;
        }

        lastKnownTimeRef.current = audio.currentTime;
        if (ytState === 1 || ytState === 3) {
          wasPlayingWhileVisibleRef.current = true;
          lastPlayingStateAtRef.current = Date.now();
          updateMediaSession('playing', audio.currentTime);
        } else if (ytState === 2) {
          wasPlayingWhileVisibleRef.current = false;
          updateMediaSession('paused', audio.currentTime);
        }
      } else {
        // Modo normal / fallback iframe
        if (typeof ytTime === 'number' && Number.isFinite(ytTime) && ytTime >= 0) {
          lastKnownTimeRef.current = ytTime;
          prevYtTimeRef.current = ytTime;
        }
        if (ytState === 1 || ytState === 3) {
          explicitUserPauseRef.current = false;
          wasPlayingWhileVisibleRef.current = true;
          lastPlayingStateAtRef.current = Date.now();
          updateMediaSession('playing', ytTime);
        } else if (ytState === 2 || ytState === 0) {
          wasPlayingWhileVisibleRef.current = false;
          if (ytState === 2) {
            updateMediaSession('paused', ytTime);
          }
        }
      }

      if (typeof ytState === 'number') {
        prevYtStateRef.current = ytState;
      }
    }, 320);

    return () => clearInterval(interval);
  }, [attemptAudioMasterHandoff, enabled, updateMediaSession, ytReady, ytPlayerRef]);

  // Al cambiar de video: preparar y activar el stream automáticamente en primer o segundo plano
  useEffect(() => {
    if (!enabled || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return;

    const audio = audioRef.current;
    const isHidden =
      typeof document !== 'undefined' && document.visibilityState === 'hidden';
    const inBgOrAudioOnly = isBackgroundAudioActiveRef.current || audioOnlyModeRef.current || isHidden;

    if (preparedVideoIdRef.current !== videoId) {
      preparedVideoIdRef.current = videoId;
      streamReadyForVideoRef.current = null;
      handoffInFlightRef.current = null;
      setAudioMasterSafe(false);
      lastKnownTimeRef.current = 0;
      prevYtTimeRef.current = 0;
      prevYtStateRef.current = -1;
      explicitUserPauseRef.current = false;

      if (audio) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
      }

      if (!inBgOrAudioOnly) {
        try {
          ytPlayerRef.current?.unMute?.();
        } catch {
          // ignore
        }
      }

      updateMediaSession('playing', 0);
      void prepareAndConnectVideoAudio(videoId, inBgOrAudioOnly);
    }
  }, [
    enabled,
    prepareAndConnectVideoAudio,
    setAudioMasterSafe,
    updateMediaSession,
    videoId,
    ytPlayerRef,
  ]);

  // Actualizar metadatos de MediaSession si llegan título/canal enriquecidos
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const audio = audioRef.current;
    const state =
      isAudioMasterActiveRef.current || isBackgroundAudioActiveRef.current
        ? audio?.paused
          ? 'paused'
          : 'playing'
        : wasPlayingWhileVisibleRef.current
        ? 'playing'
        : 'paused';
    updateMediaSession(state);
  }, [enabled, title, channelTitle, thumbnailUrl, updateMediaSession]);

  return {
    isBackgroundAudioActive,
    isAudioMasterActive,
    audioOnlyMode,
    audioStatus,
    setAudioOnlyMode,
    toggleAudioOnlyMode,
    retryAudioMaster,
    notifyExplicitPause,
    notifyExplicitPlay,
    notifyExplicitSeek,
    getAudioResumeTime: () => {
      const a = audioRef.current;
      return a && Number.isFinite(a.currentTime) && a.currentTime > 0
        ? a.currentTime
        : lastKnownTimeRef.current;
    },
  };
}
