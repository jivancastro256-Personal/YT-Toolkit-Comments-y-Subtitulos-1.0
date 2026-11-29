'use client';

import { useEffect, useRef, useState } from 'react';
import { YTPlayerInstance } from '@/lib/youtube-iframe-api';

const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const isBackgroundAudioActiveRef = useRef(false);
  const explicitUserPauseRef = useRef(false);
  const wasPlayingWhileVisibleRef = useRef(false);
  const lastPlayingStateAtRef = useRef(0);
  const lastKnownTimeRef = useRef(0);
  const currentBgVideoIdRef = useRef<string | null>(null);
  const lastPreparedVideoIdRef = useRef<string | null>(null);
  const retryPlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refs actualizadas para callbacks sin reiniciar listeners
  const videoIdRef = useRef(videoId);
  const titleRef = useRef(title);
  const channelTitleRef = useRef(channelTitle);
  const thumbnailUrlRef = useRef(thumbnailUrl);
  const durationSecRef = useRef(durationSec);
  const onSyncForegroundRef = useRef(onSyncForegroundState);
  const onNextTrackRef = useRef(onNextTrack);
  const onPrevTrackRef = useRef(onPrevTrack);
  const onTrackEndedRef = useRef(onTrackEndedInBackground);

  videoIdRef.current = videoId;
  titleRef.current = title;
  channelTitleRef.current = channelTitle;
  thumbnailUrlRef.current = thumbnailUrl;
  durationSecRef.current = durationSec;
  onSyncForegroundRef.current = onSyncForegroundState;
  onNextTrackRef.current = onNextTrack;
  onPrevTrackRef.current = onPrevTrack;
  onTrackEndedRef.current = onTrackEndedInBackground;

  // Sincronizar prop isPlaying si la skin lo provee
  useEffect(() => {
    if (typeof isPlaying !== 'boolean') return;
    if (isPlaying) {
      explicitUserPauseRef.current = false;
      wasPlayingWhileVisibleRef.current = true;
      lastPlayingStateAtRef.current = Date.now();
    } else if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      wasPlayingWhileVisibleRef.current = false;
    }
  }, [isPlaying]);

  const unlockAudioElement = () => {
    const audio = audioRef.current;
    if (!audio || audioUnlockedRef.current || isBackgroundAudioActiveRef.current) return;
    try {
      audio.src = SILENT_WAV_DATA_URI;
      audio.muted = true;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        void playPromise
          .then(() => {
            if (!isBackgroundAudioActiveRef.current) {
              audio.pause();
              audio.muted = false;
              audio.removeAttribute('src');
              audio.load();
            } else {
              audio.muted = false;
            }
            audioUnlockedRef.current = true;
          })
          .catch(() => {
            audio.muted = false;
          });
      }
    } catch {
      // ignore
    }
  };

  const notifyExplicitPause = () => {
    explicitUserPauseRef.current = true;
    wasPlayingWhileVisibleRef.current = false;
    if (isBackgroundAudioActiveRef.current && audioRef.current) {
      audioRef.current.pause();
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'paused';
      }
    }
  };

  const notifyExplicitPlay = () => {
    explicitUserPauseRef.current = false;
    wasPlayingWhileVisibleRef.current = true;
    lastPlayingStateAtRef.current = Date.now();
    unlockAudioElement();
    if (isBackgroundAudioActiveRef.current && audioRef.current) {
      void audioRef.current.play().catch(() => {});
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    }
  };

  const notifyExplicitSeek = (seconds: number) => {
    if (Number.isFinite(seconds) && seconds >= 0) {
      lastKnownTimeRef.current = seconds;
      if (isBackgroundAudioActiveRef.current && audioRef.current) {
        try {
          audioRef.current.currentTime = seconds;
        } catch {
          // ignore
        }
      }
    }
  };

  const updateMediaSession = (playbackState: 'playing' | 'paused' | 'none', positionSec?: number) => {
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
            { src: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`, sizes: '480x360', type: 'image/jpeg' },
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
            : isBackgroundAudioActiveRef.current && audio
            ? audio.currentTime
            : lastKnownTimeRef.current;

        if (dur > 0 && Number.isFinite(pos) && pos >= 0 && pos <= dur) {
          ms.setPositionState({
            duration: dur,
            playbackRate: 1,
            position: pos,
          });
        }
      }
    } catch {
      // Algunos navegadores lanzan errores si MediaMetadata o setPositionState no es soportado parcialmente
    }
  };

  const startBackgroundAudioForVideo = (vid: string, startAtSeconds: number) => {
    const audio = audioRef.current;
    if (!audio || !/^[a-zA-Z0-9_-]{11}$/.test(vid)) return;

    const streamUrl = `/api/youtube/audio-stream?videoId=${encodeURIComponent(vid)}`;
    const needsNewSrc =
      currentBgVideoIdRef.current !== vid || !audio.src.includes(encodeURIComponent(vid));

    currentBgVideoIdRef.current = vid;
    audio.muted = false;

    const seekAndPlay = () => {
      if (!isBackgroundAudioActiveRef.current) return;
      if (Number.isFinite(startAtSeconds) && startAtSeconds > 0.5) {
        try {
          if (
            !Number.isFinite(audio.duration) ||
            audio.duration <= 0 ||
            startAtSeconds < audio.duration - 0.5
          ) {
            audio.currentTime = startAtSeconds;
          }
        } catch {
          // ignore if not yet seekable
        }
      }
      void audio.play().catch(() => {});
      updateMediaSession('playing', startAtSeconds);
    };

    if (needsNewSrc) {
      const onLoadedMeta = () => {
        audio.removeEventListener('loadedmetadata', onLoadedMeta);
        seekAndPlay();
      };
      audio.addEventListener('loadedmetadata', onLoadedMeta, { once: true });
      audio.src = streamUrl;
      audio.load();
      void audio.play().catch(() => {});
    } else {
      seekAndPlay();
    }
  };

  // Inicializar único elemento <audio> y listeners de Media Session + Visibility
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof document === 'undefined') return;

    const audio = new window.Audio();
    audio.preload = 'auto';
    audio.setAttribute('playsinline', '');
    audioRef.current = audio;

    // Desbloquear <audio> con el primer gesto táctil/clic del usuario en la vista del reproductor
    const handleGestureUnlock = () => {
      unlockAudioElement();
    };
    window.addEventListener('pointerdown', handleGestureUnlock, { passive: true });
    window.addEventListener('touchstart', handleGestureUnlock, { passive: true });
    window.addEventListener('keydown', handleGestureUnlock, { passive: true });

    const handleAudioEnded = () => {
      if (!isBackgroundAudioActiveRef.current) return;
      if (onTrackEndedRef.current) {
        onTrackEndedRef.current();
      } else if (onNextTrackRef.current) {
        onNextTrackRef.current();
      }
    };

    const handleAudioTimeUpdate = () => {
      if (!isBackgroundAudioActiveRef.current) return;
      if (Number.isFinite(audio.currentTime) && audio.currentTime >= 0) {
        lastKnownTimeRef.current = audio.currentTime;
      }
    };

    const handleAudioPlay = () => {
      if (!isBackgroundAudioActiveRef.current) return;
      explicitUserPauseRef.current = false;
      updateMediaSession('playing', audio.currentTime);
    };

    const handleAudioPause = () => {
      if (!isBackgroundAudioActiveRef.current) return;
      if (document.visibilityState === 'hidden') {
        updateMediaSession('paused', audio.currentTime);
      }
    };

    audio.addEventListener('ended', handleAudioEnded);
    audio.addEventListener('timeupdate', handleAudioTimeUpdate);
    audio.addEventListener('play', handleAudioPlay);
    audio.addEventListener('pause', handleAudioPause);

    // Handlers globales de Media Session (pantalla bloqueada / controles del sistema)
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
        if (isBackgroundAudioActiveRef.current) {
          void audio.play().catch(() => {});
          updateMediaSession('playing', audio.currentTime);
        } else {
          ytPlayerRef.current?.playVideo?.();
          updateMediaSession('playing');
        }
      });

      safeSetHandler('pause', () => {
        explicitUserPauseRef.current = true;
        wasPlayingWhileVisibleRef.current = false;
        if (isBackgroundAudioActiveRef.current) {
          audio.pause();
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
        if (isBackgroundAudioActiveRef.current) {
          const next = Math.max(0, audio.currentTime - delta);
          audio.currentTime = next;
          lastKnownTimeRef.current = next;
          updateMediaSession('playing', next);
        } else {
          const curr = ytPlayerRef.current?.getCurrentTime?.() ?? lastKnownTimeRef.current;
          const next = Math.max(0, curr - delta);
          ytPlayerRef.current?.seekTo?.(next, true);
          lastKnownTimeRef.current = next;
        }
      });

      safeSetHandler('seekforward', (details) => {
        const delta = details.seekOffset ?? 10;
        if (isBackgroundAudioActiveRef.current) {
          const max = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : Infinity;
          const next = Math.min(max, audio.currentTime + delta);
          audio.currentTime = next;
          lastKnownTimeRef.current = next;
          updateMediaSession('playing', next);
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
        if (isBackgroundAudioActiveRef.current) {
          audio.currentTime = target;
          lastKnownTimeRef.current = target;
          updateMediaSession(audio.paused ? 'paused' : 'playing', target);
        } else {
          ytPlayerRef.current?.seekTo?.(target, true);
          lastKnownTimeRef.current = target;
        }
      });
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        const ytState = ytPlayerRef.current?.getPlayerState?.();
        const isYtPlayingNow = ytState === 1 || ytState === 3;
        const playedVeryRecently =
          wasPlayingWhileVisibleRef.current || Date.now() - lastPlayingStateAtRef.current < 1200;

        if (explicitUserPauseRef.current || (!isYtPlayingNow && !playedVeryRecently)) {
          return;
        }

        const ytCurrentTime = ytPlayerRef.current?.getCurrentTime?.();
        const resumeSec =
          typeof ytCurrentTime === 'number' && Number.isFinite(ytCurrentTime) && ytCurrentTime >= 0
            ? ytCurrentTime
            : lastKnownTimeRef.current;
        lastKnownTimeRef.current = resumeSec;

        try {
          ytPlayerRef.current?.pauseVideo?.();
        } catch {
          // ignore
        }

        isBackgroundAudioActiveRef.current = true;
        setIsBackgroundAudioActive(true);
        startBackgroundAudioForVideo(videoIdRef.current, resumeSec);
      } else if (document.visibilityState === 'visible') {
        if (!isBackgroundAudioActiveRef.current) return;

        const audioTime =
          Number.isFinite(audio.currentTime) && audio.currentTime >= 0
            ? audio.currentTime
            : lastKnownTimeRef.current;
        const wasPlayingBg = !audio.paused && !audio.ended;

        audio.pause();
        isBackgroundAudioActiveRef.current = false;
        setIsBackgroundAudioActive(false);

        if (retryPlayTimerRef.current) {
          clearTimeout(retryPlayTimerRef.current);
        }

        // Devolver posición exacta al reproductor visual de YouTube
        const syncVideo = () => {
          const player = ytPlayerRef.current;
          if (!player) return;
          try {
            player.seekTo?.(audioTime, true);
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

        syncVideo();
        retryPlayTimerRef.current = setTimeout(syncVideo, 280);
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
      if (retryPlayTimerRef.current) {
        clearTimeout(retryPlayTimerRef.current);
      }
      try {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
      } catch {
        // ignore
      }
      audioRef.current = null;
      isBackgroundAudioActiveRef.current = false;
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.playbackState = 'none';
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  // Sondeo ligero en primer plano para mantener estado y tiempo listos en todas las skins (incluso sin UI custom)
  useEffect(() => {
    if (!enabled || !ytReady) return;
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
      if (isBackgroundAudioActiveRef.current) return;
      const player = ytPlayerRef.current;
      if (!player) return;

      const state = player.getPlayerState?.();
      const t = player.getCurrentTime?.();
      const d = player.getDuration?.();

      if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
        durationSecRef.current = d;
      }
      if (typeof t === 'number' && Number.isFinite(t) && t >= 0) {
        lastKnownTimeRef.current = t;
      }

      if (state === 1 || state === 3) {
        explicitUserPauseRef.current = false;
        wasPlayingWhileVisibleRef.current = true;
        lastPlayingStateAtRef.current = Date.now();
        updateMediaSession('playing', t);
      } else if (state === 2 || state === 0) {
        wasPlayingWhileVisibleRef.current = false;
        if (state === 2) {
          updateMediaSession('paused', t);
        }
      }
    }, 450);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, ytReady]);

  // Al cambiar de canción: precalentar caché del servidor y, si estamos en segundo plano, cambiar audio en vivo
  useEffect(() => {
    if (!enabled || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return;

    if (lastPreparedVideoIdRef.current !== videoId) {
      lastPreparedVideoIdRef.current = videoId;
      void fetch(`/api/youtube/audio-stream?videoId=${encodeURIComponent(videoId)}&prepare=1`).catch(
        () => {}
      );
    }

    if (
      isBackgroundAudioActiveRef.current &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden'
    ) {
      lastKnownTimeRef.current = 0;
      startBackgroundAudioForVideo(videoId, 0);
    } else {
      lastKnownTimeRef.current = 0;
      explicitUserPauseRef.current = false;
      updateMediaSession('playing', 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, videoId]);

  // Actualizar metadatos de MediaSession si llegan metadatos enriquecidos (título/canal)
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const state = isBackgroundAudioActiveRef.current
      ? audioRef.current?.paused
        ? 'paused'
        : 'playing'
      : wasPlayingWhileVisibleRef.current
      ? 'playing'
      : 'paused';
    updateMediaSession(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, channelTitle, thumbnailUrl]);

  return {
    isBackgroundAudioActive,
    notifyExplicitPause,
    notifyExplicitPlay,
    notifyExplicitSeek,
  };
}
