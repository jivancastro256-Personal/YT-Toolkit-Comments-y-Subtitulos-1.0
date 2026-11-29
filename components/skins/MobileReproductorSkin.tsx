'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FastForward,
  Home,
  ListMusic,
  ListPlus,
  Maximize,
  Menu,
  Minimize2,
  MoreVertical,
  Pause,
  Play,
  Rewind,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Star,
  User,
  X,
  Headphones,
} from 'lucide-react';
import {
  UserPlaylist,
  YouTubeSearchResultItem,
  YouTubeVideoMetadata,
} from '@/lib/types';
import { ensureYouTubeIframeApi, YTPlayerInstance } from '@/lib/youtube-iframe-api';
import { parseDurationTextToSeconds } from '@/lib/youtube';
import { useBackgroundAudioBridge } from '@/lib/useBackgroundAudioBridge';

const MAX_MIX_QUEUE_ITEMS = 25;

function formatTimeMMSS(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const rounded = Math.floor(totalSeconds);
  const hours = Math.floor(rounded / 3600);
  const minutes = Math.floor((rounded % 3600) / 60);
  const seconds = rounded % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function shuffleWithAnchorFirst(
  items: YouTubeSearchResultItem[],
  anchorId: string
): YouTubeSearchResultItem[] {
  const anchorItem = items.find((i) => i.id === anchorId);
  const others = items.filter((i) => i.id !== anchorId);
  for (let i = others.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = others[i];
    others[i] = others[j];
    others[j] = tmp;
  }
  return anchorItem ? [anchorItem, ...others] : others;
}

export interface MobileReproductorSkinProps {
  video: YouTubeSearchResultItem;
  fullMetadata: YouTubeVideoMetadata | null;
  fallbackMetadata: YouTubeVideoMetadata;
  isLoadingMetadata: boolean;
  isLandscape: boolean;
  isFavorite: boolean;
  isSavingFavorite: boolean;
  favoriteToast: string | null;
  playlistToast: string | null;
  copiedVideoLink: boolean;
  relatedVideos: YouTubeSearchResultItem[];
  isLoadingRelated: boolean;
  onSelectVideo: (nextVideo: YouTubeSearchResultItem) => void;
  onBackToResults: () => void;
  onGoHome?: () => void;
  onNavigateToSearch: (searchTerm?: string) => void;
  onOpenChannel?: (channelQuery: string) => void;
  onToggleFavorite: () => void;
  onOpenPlaylistModal: () => void;
  onCopyVideoLink: () => void;
  playlist?: UserPlaylist | null;
  playlistIndex?: number;
  onSelectPlaylistItem?: (index: number) => void;
  isMinimized?: boolean;
  onMinimizedChange?: (minimized: boolean) => void;
  onClosePlayer?: () => void;
}

export function MobileReproductorSkin({
  video,
  fullMetadata,
  fallbackMetadata,
  isLandscape,
  isFavorite,
  isSavingFavorite,
  favoriteToast,
  playlistToast,
  copiedVideoLink,
  relatedVideos,
  isLoadingRelated,
  onSelectVideo,
  onBackToResults,
  onGoHome,
  onNavigateToSearch,
  onOpenChannel,
  onToggleFavorite,
  onOpenPlaylistModal,
  onCopyVideoLink,
  playlist,
  playlistIndex = -1,
  isMinimized: controlledMinimized,
  onMinimizedChange,
  onClosePlayer,
}: MobileReproductorSkinProps) {
  const fullscreenRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const queueSectionRef = useRef<HTMLDivElement | null>(null);
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);

  const [ytReady, setYtReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(() => {
    const rawDur =
      video.durationText && video.durationText !== '0:00'
        ? video.durationText
        : fallbackMetadata.duration;
    return parseDurationTextToSeconds(rawDur) || 0;
  });

  const [uncontrolledMinimized, setUncontrolledMinimized] = useState(false);
  const isMinimized =
    controlledMinimized !== undefined ? controlledMinimized : uncontrolledMinimized;

  const setMinimizedState = (next: boolean) => {
    if (controlledMinimized === undefined) {
      setUncontrolledMinimized(next);
    }
    onMinimizedChange?.(next);
  };

  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isManualFullscreen, setIsManualFullscreen] = useState(false);
  const [showFullscreenHud, setShowFullscreenHud] = useState(true);
  const fullscreenHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Botones dentro del video (v minimizar y [⛶] fullscreen) con desvanecimiento suave de 3s
  const [showVideoOverlayControls, setShowVideoOverlayControls] = useState(true);
  const videoOverlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Swipe horizontal para cerrar el mini reproductor (Opción C)
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [isDraggingSwipe, setIsDraggingSwipe] = useState(false);
  const [isDismissingSwipe, setIsDismissingSwipe] = useState(false);
  const swipeGestureRef = useRef<{
    active: boolean;
    lockedHorizontal: boolean;
    wasSwipeDrag: boolean;
    startX: number;
    startY: number;
    lastDx: number;
  }>({ active: false, lockedHorizontal: false, wasSwipeDrag: false, startX: 0, startY: 0, lastDx: 0 });

  // Floating Menu & Search States
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [quickSearchText, setQuickSearchText] = useState('');
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);

  // Action Menu Sheet States (3-dot menu for header or specific track)
  const [actionMenuItem, setActionMenuItem] = useState<YouTubeSearchResultItem | null>(null);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const [copiedItemId, setCopiedItemId] = useState<string | null>(null);

  // Seek accumulative feedback badge
  const [seekFeedbackText, setSeekFeedbackText] = useState<string | null>(null);
  const seekStateRef = useRef<{
    targetTime: number;
    expiresAt: number;
    totalDelta: number;
  }>({ targetTime: 0, expiresAt: 0, totalDelta: 0 });
  const seekFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTimeSec, setScrubTimeSec] = useState(0);

  // Mix / 20-video Queue State
  const [mixRootVideo, setMixRootVideo] = useState<YouTubeSearchResultItem>(video);
  const [orderedQueue, setOrderedQueue] = useState<YouTubeSearchResultItem[]>([video]);
  const [shuffledQueue, setShuffledQueue] = useState<YouTubeSearchResultItem[] | null>(null);
  const [isShuffled, setIsShuffled] = useState(false);
  const internalQueueChangeIdRef = useRef<string | null>(null);

  // Detectar si el video cambió desde fuera de la cola (por ejemplo, nueva búsqueda o clic externo)
  const [prevVideoId, setPrevVideoId] = useState(video.id);
  if (video.id !== prevVideoId) {
    setPrevVideoId(video.id);
    setCurrentTimeSec(0);
    setSeekFeedbackText(null);
    seekStateRef.current = { targetTime: 0, expiresAt: 0, totalDelta: 0 };

    const rawDur =
      video.durationText && video.durationText !== '0:00'
        ? video.durationText
        : fallbackMetadata.duration;
    setDurationSec(parseDurationTextToSeconds(rawDur) || 0);

    const isInternalSwitch =
      internalQueueChangeIdRef.current === video.id ||
      orderedQueue.some((item) => item.id === video.id);

    if (internalQueueChangeIdRef.current === video.id) {
      internalQueueChangeIdRef.current = null;
    }

    if (!isInternalSwitch) {
      setMixRootVideo(video);
      setOrderedQueue([video]);
      setShuffledQueue(null);
      setIsShuffled(false);
    }
  }

  // Sincronizar playlist del usuario si el visor se abrió con una UserPlaylist activa
  const playlistQueueItems = useMemo<YouTubeSearchResultItem[] | null>(() => {
    if (!playlist || !Array.isArray(playlist.items) || playlist.items.length === 0) {
      return null;
    }
    return playlist.items.slice(0, MAX_MIX_QUEUE_ITEMS).map((item) => ({
      id: item.id,
      title: item.title,
      description: '',
      channelTitle: item.channelTitle || 'YouTube',
      publishedAt: 'En lista',
      thumbnailUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
      itemType: 'video',
      durationText: item.durationText,
    }));
  }, [playlist]);

  // Construir y completar la cola de hasta 20 videos relacionados sin perder la cola activa al navegar dentro de ella
  useEffect(() => {
    if (playlistQueueItems && playlistQueueItems.length > 0) {
      setOrderedQueue(playlistQueueItems);
      if (isShuffled) {
        setShuffledQueue(shuffleWithAnchorFirst(playlistQueueItems, video.id));
      }
      return;
    }

    if (relatedVideos.length === 0) return;

    setOrderedQueue((prev) => {
      // Solo poblar / completar la cola del video raíz cuando aún está incompleta (< 20)
      if (prev.length >= MAX_MIX_QUEUE_ITEMS && prev.some((v) => v.id === mixRootVideo.id)) {
        return prev;
      }

      const seen = new Set<string>();
      const next: YouTubeSearchResultItem[] = [];

      const pushUnique = (item: YouTubeSearchResultItem) => {
        if (!item?.id || seen.has(item.id) || next.length >= MAX_MIX_QUEUE_ITEMS) return;
        seen.add(item.id);
        next.push(item);
      };

      pushUnique(mixRootVideo);
      prev.forEach(pushUnique);
      relatedVideos.forEach(pushUnique);
      return next;
    });
  }, [relatedVideos, mixRootVideo, playlistQueueItems, isShuffled, video.id]);

  // Mantener shuffledQueue sincronizado si llegan más videos relacionados mientras Al azar está activo
  useEffect(() => {
    if (!isShuffled) return;
    setShuffledQueue((prev) => {
      if (!prev || prev.length === 0) {
        return shuffleWithAnchorFirst(orderedQueue, video.id);
      }
      const existingIds = new Set(prev.map((item) => item.id));
      const newItems = orderedQueue.filter((item) => !existingIds.has(item.id));
      if (newItems.length === 0) return prev;
      return [...prev, ...newItems].slice(0, MAX_MIX_QUEUE_ITEMS);
    });
  }, [orderedQueue, isShuffled, video.id]);

  const displayQueue = useMemo(() => {
    const base = isShuffled && shuffledQueue && shuffledQueue.length > 0 ? shuffledQueue : orderedQueue;
    return base.slice(0, MAX_MIX_QUEUE_ITEMS);
  }, [isShuffled, shuffledQueue, orderedQueue]);

  const currentQueueIndex = useMemo(() => {
    const idx = displayQueue.findIndex((item) => item.id === video.id);
    if (idx >= 0) return idx;
    if (playlistQueueItems && playlistIndex >= 0 && playlistIndex < displayQueue.length) {
      return playlistIndex;
    }
    return 0;
  }, [displayQueue, video.id, playlistQueueItems, playlistIndex]);

  const bgBridgeActionsRef = useRef<{
    isBackgroundAudioActive: boolean;
    notifyExplicitSeek: (sec: number) => void;
    notifyExplicitPlay: () => void;
    getAudioResumeTime: () => number;
  } | null>(null);

  const selectQueueVideo = (nextItem: YouTubeSearchResultItem) => {
    if (!nextItem) return;
    if (nextItem.id === video.id) {
      if (bgBridgeActionsRef.current?.isBackgroundAudioActive) {
        bgBridgeActionsRef.current.notifyExplicitSeek(0);
        bgBridgeActionsRef.current.notifyExplicitPlay();
      } else {
        ytPlayerRef.current?.seekTo?.(0, true);
        ytPlayerRef.current?.playVideo?.();
        bgBridgeActionsRef.current?.notifyExplicitSeek(0);
        bgBridgeActionsRef.current?.notifyExplicitPlay();
      }
      setCurrentTimeSec(0);
      setIsPlaying(true);
      return;
    }
    internalQueueChangeIdRef.current = nextItem.id;
    onSelectVideo(nextItem);
  };

  const handleNextTrack = () => {
    if (displayQueue.length <= 1) return;
    const nextIdx = (currentQueueIndex + 1) % displayQueue.length;
    const nextItem = displayQueue[nextIdx];
    if (nextItem) selectQueueVideo(nextItem);
  };

  const handlePrevTrack = () => {
    const bg = bgBridgeActionsRef.current;
    const actualTime = bg?.isBackgroundAudioActive
      ? bg.getAudioResumeTime()
      : (ytPlayerRef.current?.getCurrentTime?.() ?? currentTimeSec);
    if (actualTime > 4) {
      if (!bg?.isBackgroundAudioActive) {
        ytPlayerRef.current?.seekTo?.(0, true);
      }
      bg?.notifyExplicitSeek(0);
      setCurrentTimeSec(0);
      return;
    }
    if (displayQueue.length <= 1) {
      if (!bg?.isBackgroundAudioActive) {
        ytPlayerRef.current?.seekTo?.(0, true);
      }
      bg?.notifyExplicitSeek(0);
      setCurrentTimeSec(0);
      return;
    }
    const prevIdx = currentQueueIndex <= 0 ? displayQueue.length - 1 : currentQueueIndex - 1;
    const prevItem = displayQueue[prevIdx];
    if (prevItem) selectQueueVideo(prevItem);
  };

  const handleToggleShuffle = () => {
    setIsShuffled((prev) => {
      const next = !prev;
      if (next) {
        setShuffledQueue(shuffleWithAnchorFirst(orderedQueue, video.id));
      } else {
        setShuffledQueue(null);
      }
      return next;
    });
  };

  // Refs actualizadas para callbacks de YouTube IFrame API
  const displayQueueRef = useRef(displayQueue);
  const currentQueueIndexRef = useRef(currentQueueIndex);
  const onSelectVideoRef = useRef(onSelectVideo);

  useEffect(() => {
    displayQueueRef.current = displayQueue;
  }, [displayQueue]);

  useEffect(() => {
    currentQueueIndexRef.current = currentQueueIndex;
  }, [currentQueueIndex]);

  useEffect(() => {
    onSelectVideoRef.current = onSelectVideo;
  }, [onSelectVideo]);

  useEffect(() => {
    if (!isQuickSearchOpen) return;
    const timer = setTimeout(() => {
      quickSearchInputRef.current?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [isQuickSearchOpen]);

  // Bloquear scroll del documento padre SOLO cuando el reproductor está expandido o en pantalla completa
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (isMinimized && !(isLandscape || isNativeFullscreen || isManualFullscreen)) {
      return;
    }
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [isMinimized, isLandscape, isNativeFullscreen, isManualFullscreen]);

  // Sincronizar estado nativo de Fullscreen y entrar/salir al rotar horizontal
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      const fsActive = Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
      setIsNativeFullscreen(fsActive);
      if (!fsActive) {
        setIsManualFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  const enterFullscreen = async () => {
    setIsManualFullscreen(true);
    const el = fullscreenRootRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    if (!el) return;
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Fallback visual via isManualFullscreen
    }
  };

  const exitFullscreen = async () => {
    setIsManualFullscreen(false);
    if (typeof document === 'undefined') return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
        void doc.webkitExitFullscreen();
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };

    if (isLandscape) {
      if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
        void enterFullscreen();
      }
    } else if (!isManualFullscreen) {
      if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
        void doc.exitFullscreen().catch(() => {});
      } else if (doc.webkitFullscreenElement && typeof doc.webkitExitFullscreen === 'function') {
        try {
          void doc.webkitExitFullscreen();
        } catch {
          // ignore
        }
      }
    }
  }, [isLandscape, isManualFullscreen]);

  // Inicializar YouTube IFrame Player API UNA sola vez (sobrevive minimizar/expandir y rotación)
  useEffect(() => {
    let active = true;
    const host = playerWrapperRef.current;
    if (!host) return;

    ensureYouTubeIframeApi(() => {
      if (!active || !playerWrapperRef.current || !window.YT?.Player) return;
      if (ytPlayerRef.current) return;

      playerWrapperRef.current.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.className = 'w-full h-full';
      playerWrapperRef.current.appendChild(mountNode);

      const initialId = loadedVideoIdRef.current || video.id;
      loadedVideoIdRef.current = initialId;

      ytPlayerRef.current = new window.YT.Player(mountNode, {
        videoId: initialId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          controls: 0,
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          iv_load_policy: 3,
          cc_load_policy: 0,
          fs: 0,
          disablekb: 1,
          enablejsapi: 1,
        },
        events: {
          onReady: (event) => {
            if (!active) return;
            setYtReady(true);
            const dur = event.target?.getDuration?.();
            if (typeof dur === 'number' && dur > 0) {
              setDurationSec(dur);
            }
            if (loadedVideoIdRef.current && loadedVideoIdRef.current !== initialId) {
              ytPlayerRef.current?.loadVideoById?.(loadedVideoIdRef.current);
            }
          },
          onStateChange: (event) => {
            if (!active) return;
            // 1: PLAYING, 2: PAUSED, 3: BUFFERING, 0: ENDED
            if (event.data === 1 || event.data === 3) {
              setIsPlaying(true);
              const dur = event.target?.getDuration?.();
              if (typeof dur === 'number' && dur > 0) {
                setDurationSec(dur);
              }
            } else if (event.data === 2) {
              setIsPlaying(false);
            } else if (event.data === 0) {
              setIsPlaying(false);
              const queue = displayQueueRef.current;
              const idx = currentQueueIndexRef.current;
              if (queue.length > 1) {
                const nextIdx = (idx + 1) % queue.length;
                const nextItem = queue[nextIdx];
                if (nextItem) {
                  internalQueueChangeIdRef.current = nextItem.id;
                  onSelectVideoRef.current(nextItem);
                }
              }
            }
          },
        },
      });
    });

    return () => {
      active = false;
      if (ytPlayerRef.current?.destroy) {
        try {
          ytPlayerRef.current.destroy();
        } catch {
          // ignore
        }
      }
      ytPlayerRef.current = null;
      loadedVideoIdRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = fullMetadata?.title || video.title;
  const channelTitle = fullMetadata?.channelTitle || video.channelTitle || 'Canal de YouTube';
  const effectiveDurationSec = durationSec > 0 ? durationSec : 0;
  const displayTimeSec = isScrubbing ? scrubTimeSec : currentTimeSec;
  const progressPercent =
    effectiveDurationSec > 0
      ? Math.max(0, Math.min(100, (displayTimeSec / effectiveDurationSec) * 100))
      : 0;

  const isFullscreenView = isLandscape || isNativeFullscreen || isManualFullscreen;

  const {
    isBackgroundAudioActive,
    isAudioMasterActive,
    audioOnlyMode,
    audioStatus,
    toggleAudioOnlyMode,
    retryAudioMaster,
    notifyExplicitPause,
    notifyExplicitPlay,
    notifyExplicitSeek,
    getAudioResumeTime,
  } = useBackgroundAudioBridge({
    videoId: video.id,
    title,
    channelTitle,
    thumbnailUrl: video.thumbnailUrl || fullMetadata?.thumbnails?.hq?.url,
    durationSec: effectiveDurationSec,
    ytPlayerRef,
    ytReady,
    isPlaying,
    onSyncForegroundState: (timeSec, playing) => {
      setCurrentTimeSec(timeSec);
      setIsPlaying(playing);
    },
    onNextTrack: handleNextTrack,
    onPrevTrack: handlePrevTrack,
    onTrackEndedInBackground: handleNextTrack,
  });

  bgBridgeActionsRef.current = {
    isBackgroundAudioActive,
    notifyExplicitSeek,
    notifyExplicitPlay,
    getAudioResumeTime,
  };

  // Cambiar de video sin desmontar el reproductor (si cambió en segundo plano, esperar al volver a primer plano)
  useEffect(() => {
    if (isBackgroundAudioActive) return;
    if (loadedVideoIdRef.current === video.id) return;
    loadedVideoIdRef.current = video.id;
    if (ytReady && ytPlayerRef.current?.loadVideoById) {
      const startSec = Math.floor(getAudioResumeTime());
      ytPlayerRef.current.loadVideoById(
        startSec > 1 ? { videoId: video.id, startSeconds: startSec } : video.id
      );
      setIsPlaying(true);
    }
  }, [video.id, ytReady, isBackgroundAudioActive, getAudioResumeTime]);

  // Sondeo ligero para mantener barra de tiempo y reloj sincronizados
  useEffect(() => {
    if (!ytReady) return;
    const timer = setInterval(() => {
      if (isScrubbing || isBackgroundAudioActive) return;
      const player = ytPlayerRef.current;
      if (!player) return;
      const t = player.getCurrentTime?.();
      const d = player.getDuration?.();
      const state = player.getPlayerState?.();
      if (typeof t === 'number' && Number.isFinite(t) && t >= 0) {
        setCurrentTimeSec(t);
      }
      if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
        setDurationSec(d);
      }
      if (typeof state === 'number') {
        if (state === 1 || state === 3) setIsPlaying(true);
        else if (state === 2 || state === 0) setIsPlaying(false);
      }
    }, 350);

    return () => clearInterval(timer);
  }, [ytReady, isScrubbing, isBackgroundAudioActive]);

  const handleTogglePlayPause = () => {
    const player = ytPlayerRef.current;
    if (isPlaying) {
      notifyExplicitPause();
      if (!isBackgroundAudioActive) {
        player?.pauseVideo?.();
      }
      setIsPlaying(false);
    } else {
      notifyExplicitPlay();
      if (!isBackgroundAudioActive) {
        player?.playVideo?.();
      }
      setIsPlaying(true);
    }
  };

  // Saltos rápidos acumulables de ±5s por toque
  const handleAccumulativeSeek = (deltaSeconds: number) => {
    const player = ytPlayerRef.current;
    const effectiveDuration =
      (player?.getDuration?.() ?? 0) > 0 ? (player?.getDuration?.() ?? durationSec) : durationSec;
    const maxCap = effectiveDuration > 0 ? effectiveDuration : Number.MAX_SAFE_INTEGER;

    const now = Date.now();
    const prevSeek = seekStateRef.current;
    const isChained = now < prevSeek.expiresAt;
    const baseTime = isChained
      ? prevSeek.targetTime
      : isBackgroundAudioActive
      ? currentTimeSec
      : (player?.getCurrentTime?.() ?? currentTimeSec);

    const nextTarget = Math.max(0, Math.min(maxCap, baseTime + deltaSeconds));
    const nextTotalDelta = isChained ? prevSeek.totalDelta + deltaSeconds : deltaSeconds;

    seekStateRef.current = {
      targetTime: nextTarget,
      expiresAt: now + 950,
      totalDelta: nextTotalDelta,
    };

    if (!isBackgroundAudioActive) {
      player?.seekTo?.(nextTarget, true);
    }
    notifyExplicitSeek(nextTarget);
    setCurrentTimeSec(nextTarget);

    setSeekFeedbackText(nextTotalDelta > 0 ? `+${nextTotalDelta}s` : `${nextTotalDelta}s`);
    if (seekFeedbackTimerRef.current) {
      clearTimeout(seekFeedbackTimerRef.current);
    }
    seekFeedbackTimerRef.current = setTimeout(() => {
      setSeekFeedbackText(null);
    }, 950);
  };

  const scheduleFadeOutVideoOverlay = () => {
    if (videoOverlayTimerRef.current) {
      clearTimeout(videoOverlayTimerRef.current);
    }
    videoOverlayTimerRef.current = setTimeout(() => {
      setShowVideoOverlayControls(false);
    }, 3000);
  };

  const revealVideoOverlayControls = () => {
    setShowVideoOverlayControls(true);
    scheduleFadeOutVideoOverlay();
  };

  useEffect(() => {
    if (!isMinimized && !isFullscreenView) {
      setShowVideoOverlayControls(true);
      scheduleFadeOutVideoOverlay();
    } else if (videoOverlayTimerRef.current) {
      clearTimeout(videoOverlayTimerRef.current);
    }
    return () => {
      if (videoOverlayTimerRef.current) {
        clearTimeout(videoOverlayTimerRef.current);
      }
    };
  }, [isMinimized, isFullscreenView]);

  const scheduleHideFullscreenHud = () => {
    if (fullscreenHudTimerRef.current) {
      clearTimeout(fullscreenHudTimerRef.current);
    }
    fullscreenHudTimerRef.current = setTimeout(() => {
      setShowFullscreenHud(false);
    }, 3000);
  };

  useEffect(() => {
    if (!isFullscreenView) return;
    setShowFullscreenHud(true);
    if (isPlaying && !isScrubbing) {
      scheduleHideFullscreenHud();
    }
    return () => {
      if (fullscreenHudTimerRef.current) {
        clearTimeout(fullscreenHudTimerRef.current);
      }
    };
  }, [isFullscreenView, isPlaying, isScrubbing]);

  const handleCloseMiniPlayer = () => {
    notifyExplicitPause();
    try {
      ytPlayerRef.current?.pauseVideo?.();
    } catch {
      // ignore
    }
    setSwipeOffsetX(0);
    setIsDraggingSwipe(false);
    setIsDismissingSwipe(false);
    if (onClosePlayer) {
      onClosePlayer();
    } else {
      onBackToResults();
    }
  };

  const handleMiniSwipeStart = (clientX: number, clientY: number) => {
    if (isDismissingSwipe) return;
    swipeGestureRef.current = {
      active: true,
      lockedHorizontal: false,
      wasSwipeDrag: false,
      startX: clientX,
      startY: clientY,
      lastDx: 0,
    };
    setIsDraggingSwipe(true);
  };

  const handleMiniSwipeMove = (clientX: number, clientY: number) => {
    const st = swipeGestureRef.current;
    if (!st.active || isDismissingSwipe) return;
    const dx = clientX - st.startX;
    const dy = clientY - st.startY;
    if (!st.lockedHorizontal) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        st.lockedHorizontal = true;
        st.wasSwipeDrag = true;
      } else if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        st.active = false;
        setIsDraggingSwipe(false);
        setSwipeOffsetX(0);
        return;
      } else {
        return;
      }
    }
    st.lastDx = dx;
    setSwipeOffsetX(dx);
  };

  const handleMiniSwipeEnd = () => {
    const st = swipeGestureRef.current;
    if (!st.active) return;
    st.active = false;
    setIsDraggingSwipe(false);

    const finalDx = Math.abs(st.lastDx) >= Math.abs(swipeOffsetX) ? st.lastDx : swipeOffsetX;
    if (st.lockedHorizontal && Math.abs(finalDx) >= 90) {
      setIsDismissingSwipe(true);
      setSwipeOffsetX(finalDx > 0 ? 420 : -420);
      setTimeout(() => {
        handleCloseMiniPlayer();
      }, 180);
    } else {
      setSwipeOffsetX(0);
    }
  };

  const handleOpenVideoChannel = () => {
    if (!onOpenChannel) return;
    const target =
      fullMetadata?.channelUrl ||
      fullMetadata?.channelId ||
      video.channelUrl ||
      video.channelId ||
      channelTitle;
    onOpenChannel(target);
  };

  const handleCopySpecificLink = (item: YouTubeSearchResultItem) => {
    if (item.id === video.id) {
      onCopyVideoLink();
      setCopiedItemId(item.id);
      setTimeout(() => setCopiedItemId(null), 1800);
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(`https://www.youtube.com/watch?v=${item.id}`);
      setCopiedItemId(item.id);
      setTimeout(() => setCopiedItemId(null), 1800);
    }
  };

  const floatingBottomClass =
    isMinimized && !isFullscreenView ? 'bottom-[80px]' : 'bottom-5';

  const miniSwipeStyle: React.CSSProperties | undefined =
    isMinimized && !isFullscreenView
      ? {
          transform: `translateX(${swipeOffsetX}px)`,
          opacity: isDismissingSwipe
            ? 0
            : Math.max(0.2, 1 - Math.abs(swipeOffsetX) / 220),
          transition: isDraggingSwipe
            ? 'none'
            : 'transform 200ms ease-out, opacity 200ms ease-out',
        }
      : undefined;

  return (
    <div
      ref={fullscreenRootRef}
      className={
        isFullscreenView
          ? 'fixed inset-0 z-50 h-[100dvh] w-screen bg-black flex items-center justify-center overflow-hidden'
          : isMinimized
          ? 'fixed inset-x-0 bottom-0 z-40 h-[68px] pointer-events-none'
          : 'fixed inset-x-0 top-14 bottom-0 z-30 bg-white text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#F1F1F1] flex flex-col overflow-hidden'
      }
    >
      {/* =====================================================================
          CAPA A: CONTENEDOR ÚNICO CONTINUO DEL VIDEO (NUNCA SE DESMONTA)
         ===================================================================== */}
      <div
        style={miniSwipeStyle}
        className={
          isFullscreenView
            ? 'absolute inset-0 z-30 bg-black overflow-hidden pointer-events-auto'
            : isMinimized
            ? 'absolute left-2 bottom-2 z-30 w-[104px] h-[52px] rounded-md overflow-hidden bg-black shadow-md pointer-events-auto'
            : 'absolute top-0 left-0 right-0 z-20 aspect-video bg-black overflow-hidden pointer-events-auto'
        }
      >
        <div
          ref={playerWrapperRef}
          className="w-full h-full bg-black [&_iframe]:block [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:border-0 [&_iframe]:outline-none"
        />

        {/* Portada de Solo Audio cuando el usuario activa el ahorro de video */}
        {audioOnlyMode && !isFullscreenView && (
          <div className="absolute inset-0 z-5 flex flex-col items-center justify-center bg-black/85 backdrop-blur-md pointer-events-none">
            <img
              src={video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
              alt={title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full object-cover opacity-30 blur-xs"
            />
            {!isMinimized && (
              <div className="relative z-10 flex flex-col items-center gap-1.5 px-4 text-center">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#CC0000]/90 text-white shadow-lg">
                  <Headphones className="h-5 w-5" />
                </span>
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Solo audio · 2º plano activo
                </span>
              </div>
            )}
          </div>
        )}

        {/* Overlay transparente en mini reproductor para expandir (y soportar swipe horizontal) */}
        {isMinimized && !isFullscreenView && (
          <button
            type="button"
            onClick={() => {
              if (swipeGestureRef.current.wasSwipeDrag || Math.abs(swipeOffsetX) > 12 || isDismissingSwipe) {
                swipeGestureRef.current.wasSwipeDrag = false;
                return;
              }
              setMinimizedState(false);
            }}
            onTouchStart={(e) => {
              if (e.touches[0]) handleMiniSwipeStart(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchMove={(e) => {
              if (e.touches[0]) handleMiniSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
            }}
            onTouchEnd={handleMiniSwipeEnd}
            onTouchCancel={handleMiniSwipeEnd}
            aria-label="Expandir reproductor"
            title="Expandir reproductor"
            className="absolute inset-0 z-10 cursor-pointer bg-transparent touch-pan-y"
          />
        )}

        {/* Capa táctil limpia sobre el video en vista vertical:
            1er toque si los botones están ocultos -> solo los muestra por 3s;
            toque cuando están visibles -> alterna Play/Pausa y renueva los 3s */}
        {!isFullscreenView && !isMinimized && (
          <button
            type="button"
            onClick={() => {
              if (!showVideoOverlayControls) {
                revealVideoOverlayControls();
              } else {
                handleTogglePlayPause();
                revealVideoOverlayControls();
              }
            }}
            aria-label={
              showVideoOverlayControls
                ? isPlaying
                  ? 'Pausar video'
                  : 'Reproducir video'
                : 'Mostrar controles del video'
            }
            className="absolute inset-0 z-10 cursor-pointer bg-transparent"
          />
        )}

        {/* Controles de esquina sobre video en vista vertical expandida (desvanecimiento suave a los 3s) */}
        {!isFullscreenView && !isMinimized && (
          <>
            {/* Esquina superior izquierda: Flecha hacia abajo para minimizar sin cortar reproducción */}
            <button
              type="button"
              onClick={() => {
                setIsHeaderMenuOpen(false);
                setActionMenuItem(null);
                setMinimizedState(true);
              }}
              aria-label="Minimizar reproductor"
              title="Minimizar reproductor"
              className={`absolute top-2 left-2 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white backdrop-blur-xs transition-opacity duration-500 ease-out cursor-pointer ${
                showVideoOverlayControls
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <ChevronDown className="h-6 w-6" />
            </button>

            {/* Esquina superior derecha: Botón de Audífonos (Solo Audio / Estado 2º plano) */}
            <button
              type="button"
              onClick={() => {
                if (audioStatus === 'needs_tap') {
                  retryAudioMaster();
                } else {
                  toggleAudioOnlyMode();
                }
                revealVideoOverlayControls();
              }}
              aria-label={audioOnlyMode ? 'Volver a mostrar video' : 'Modo Solo Audio'}
              title={
                audioStatus === 'needs_tap'
                  ? 'Toca para asegurar audio con pantalla apagada'
                  : audioOnlyMode
                  ? 'Volver a ver video'
                  : 'Modo Solo Audio (2º plano)'
              }
              className={`absolute top-2 right-2 z-20 flex h-11 w-11 items-center justify-center rounded-full backdrop-blur-xs transition-opacity duration-500 ease-out cursor-pointer ${
                audioOnlyMode
                  ? 'bg-[#CC0000] text-white'
                  : 'bg-black/55 hover:bg-black/80 text-white'
              } ${
                showVideoOverlayControls || audioOnlyMode
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <Headphones className="h-5 w-5" />
              {isAudioMasterActive && !audioOnlyMode && (
                <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-emerald-400 ring-1 ring-black/60" />
              )}
            </button>

            {/* Esquina inferior derecha: Cuadrado para maximizar pantalla completa */}
            <button
              type="button"
              onClick={() => void enterFullscreen()}
              aria-label="Maximizar pantalla completa"
              title="Pantalla completa"
              className={`absolute bottom-2 right-2 z-20 flex h-11 w-11 items-center justify-center rounded-lg bg-black/55 hover:bg-black/80 text-white backdrop-blur-xs transition-opacity duration-500 ease-out cursor-pointer ${
                showVideoOverlayControls
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <Maximize className="h-5 w-5" />
            </button>

            {/* Feedback visual de salto rápido acumulable (-5s / +10s) */}
            {seekFeedbackText && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <span className="rounded-full bg-black/75 border border-white/15 px-4 py-1.5 text-sm font-bold text-white shadow-xl backdrop-blur-sm animate-in fade-in zoom-in-95 duration-100">
                  {seekFeedbackText}
                </span>
              </div>
            )}
          </>
        )}

        {/* Overlay interactivo limpio en Pantalla Completa / Horizontal con barra de avance propia */}
        {isFullscreenView && (
          <div
            onClick={() => {
              setShowFullscreenHud((prev) => {
                const next = !prev;
                if (next && isPlaying) scheduleHideFullscreenHud();
                return next;
              });
            }}
            className="absolute inset-0 z-30"
          >
            {seekFeedbackText && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <span className="rounded-full bg-black/75 border border-white/15 px-4 py-1.5 text-sm font-bold text-white shadow-xl backdrop-blur-sm">
                  {seekFeedbackText}
                </span>
              </div>
            )}

            {showFullscreenHud && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute inset-0 flex flex-col justify-between bg-black/40 px-5 py-4 transition-opacity"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-semibold text-white truncate drop-shadow">
                    {title}
                  </p>
                  <button
                    type="button"
                    onClick={() => void exitFullscreen()}
                    aria-label="Salir de pantalla completa"
                    title="Salir de pantalla completa"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 border border-white/20 text-white backdrop-blur-md shadow-lg cursor-pointer shrink-0"
                  >
                    <Minimize2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-8">
                  <button
                    type="button"
                    onClick={() => {
                      handleAccumulativeSeek(-5);
                      scheduleHideFullscreenHud();
                    }}
                    aria-label="Retroceder"
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 hover:bg-black/75 text-white cursor-pointer"
                  >
                    <Rewind className="h-6 w-6 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleTogglePlayPause();
                      scheduleHideFullscreenHud();
                    }}
                    aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-black/65 hover:bg-black/85 text-white cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="h-7 w-7 fill-current" />
                    ) : (
                      <Play className="h-7 w-7 fill-current ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleAccumulativeSeek(5);
                      scheduleHideFullscreenHud();
                    }}
                    aria-label="Adelantar"
                    className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 hover:bg-black/75 text-white cursor-pointer"
                  >
                    <FastForward className="h-6 w-6 fill-current" />
                  </button>
                </div>

                <div className="flex items-center gap-3 pb-1">
                  <span className="text-[11px] font-mono tabular-nums text-white/90 w-10 shrink-0">
                    {formatTimeMMSS(displayTimeSec)}
                  </span>

                  <div className="relative flex-1 h-8 flex items-center">
                    <div className="w-full h-[3px] rounded-full bg-white/30 overflow-hidden">
                      <div
                        className="h-full bg-[#CC0000] transition-[width] duration-150"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute h-3.5 w-3.5 -ml-1.75 rounded-full bg-[#CC0000] shadow-md"
                      style={{ left: `${progressPercent}%` }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={effectiveDurationSec > 0 ? effectiveDurationSec : 100}
                      step={1}
                      value={
                        effectiveDurationSec > 0
                          ? Math.min(effectiveDurationSec, displayTimeSec)
                          : 0
                      }
                      disabled={effectiveDurationSec <= 0}
                      onMouseDown={() => setIsScrubbing(true)}
                      onTouchStart={() => setIsScrubbing(true)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setScrubTimeSec(val);
                        setCurrentTimeSec(val);
                      }}
                      onMouseUp={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (!isBackgroundAudioActive) {
                          ytPlayerRef.current?.seekTo?.(val, true);
                        }
                        notifyExplicitSeek(val);
                        setIsScrubbing(false);
                        scheduleHideFullscreenHud();
                      }}
                      onTouchEnd={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (!isBackgroundAudioActive) {
                          ytPlayerRef.current?.seekTo?.(val, true);
                        }
                        notifyExplicitSeek(val);
                        setIsScrubbing(false);
                        scheduleHideFullscreenHud();
                      }}
                      aria-label="Posición del video en pantalla completa"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>

                  <span className="text-[11px] font-mono tabular-nums text-white/90 w-10 text-right shrink-0">
                    {formatTimeMMSS(effectiveDurationSec)}
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* =====================================================================
          CAPA B1: VISTA VERTICAL EXPANDIDA (VIDEO ESTÁTICO ARRIBA + COLA ABAJO)
         ===================================================================== */}
      {!isFullscreenView && !isMinimized && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
          {/* Reserva estática exacta para el video 16:9 */}
          <div className="w-full aspect-video shrink-0 pointer-events-none" />

          {/* Área desplazable debajo del video estático */}
          <div
            ref={scrollContainerRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-24 [scrollbar-width:thin] [scrollbar-color:rgba(15,15,15,0.22)_transparent] dark:[scrollbar-color:rgba(255,255,255,0.28)_transparent] [&::-webkit-scrollbar]:w-[3px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-black/20 dark:[&::-webkit-scrollbar-thumb]:bg-white/30"
          >
            {/* Título, canal, barra de tiempo roja y 5 botones de reproducción con espaciado amplio */}
            <div className="min-h-[calc(100%-136px)] px-6 pt-11 pb-10 flex flex-col items-center justify-center">
              <h1 className="text-[19px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] text-center leading-snug line-clamp-2 max-w-md">
                {title}
              </h1>

              <button
                type="button"
                onClick={handleOpenVideoChannel}
                disabled={!onOpenChannel}
                className={`mt-2 text-sm text-[#606060] dark:text-[#AAAAAA] text-center truncate max-w-[280px] ${
                  onOpenChannel ? 'hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer' : ''
                }`}
              >
                {channelTitle}
              </button>

              {/* Slider de progreso con marca roja (#CC0000) */}
              <div className="w-full mt-9 space-y-1.5">
                <div className="flex items-center gap-3">
                  <span className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA] w-10 text-left shrink-0">
                    {formatTimeMMSS(displayTimeSec)}
                  </span>

                  <div className="relative flex-1 h-9 flex items-center">
                    <div className="w-full h-[3px] rounded-full bg-black/15 dark:bg-white/20 overflow-hidden">
                      <div
                        className="h-full bg-[#CC0000] transition-[width] duration-150"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute h-3.5 w-3.5 -ml-1.75 rounded-full bg-[#CC0000] shadow-md ring-2 ring-[#CC0000]/30"
                      style={{ left: `${progressPercent}%` }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={effectiveDurationSec > 0 ? effectiveDurationSec : 100}
                      step={1}
                      value={
                        effectiveDurationSec > 0
                          ? Math.min(effectiveDurationSec, displayTimeSec)
                          : 0
                      }
                      disabled={effectiveDurationSec <= 0}
                      onMouseDown={() => setIsScrubbing(true)}
                      onTouchStart={() => setIsScrubbing(true)}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setScrubTimeSec(val);
                        setCurrentTimeSec(val);
                      }}
                      onMouseUp={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (!isBackgroundAudioActive) {
                          ytPlayerRef.current?.seekTo?.(val, true);
                        }
                        notifyExplicitSeek(val);
                        setIsScrubbing(false);
                      }}
                      onTouchEnd={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        if (!isBackgroundAudioActive) {
                          ytPlayerRef.current?.seekTo?.(val, true);
                        }
                        notifyExplicitSeek(val);
                        setIsScrubbing(false);
                      }}
                      aria-label="Posición del video"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>

                  <span className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA] w-10 text-right shrink-0">
                    {formatTimeMMSS(effectiveDurationSec)}
                  </span>
                </div>
              </div>

              {/* 5 Botones centrales limpios sin etiquetas -5s / +5s */}
              <div className="mt-8 flex items-center justify-between w-full max-w-[320px]">
                <button
                  type="button"
                  onClick={() => handleAccumulativeSeek(-5)}
                  aria-label="Retroceder"
                  title="Retroceder"
                  className="flex items-center justify-center h-12 w-12 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:scale-95 dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-all cursor-pointer"
                >
                  <Rewind className="h-6 w-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={handlePrevTrack}
                  aria-label="Video anterior"
                  title="Anterior"
                  className="flex items-center justify-center h-12 w-12 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:scale-95 dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-all cursor-pointer"
                >
                  <SkipBack className="h-6 w-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                  title={isPlaying ? 'Pausar' : 'Reproducir'}
                  className="flex items-center justify-center h-13 w-13 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:scale-95 dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-all cursor-pointer"
                >
                  {isPlaying ? (
                    <Pause className="h-7 w-7 fill-current" />
                  ) : (
                    <Play className="h-7 w-7 fill-current ml-0.5" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleNextTrack}
                  disabled={displayQueue.length <= 1}
                  aria-label="Siguiente video"
                  title="Siguiente"
                  className="flex items-center justify-center h-12 w-12 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:scale-95 dark:text-[#F1F1F1] dark:hover:bg-[#272727] disabled:opacity-40 transition-all cursor-pointer"
                >
                  <SkipForward className="h-6 w-6 fill-current" />
                </button>

                <button
                  type="button"
                  onClick={() => handleAccumulativeSeek(5)}
                  aria-label="Adelantar"
                  title="Adelantar"
                  className="flex items-center justify-center h-12 w-12 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:scale-95 dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-all cursor-pointer"
                >
                  <FastForward className="h-6 w-6 fill-current" />
                </button>
              </div>
            </div>

            {/* Avisos rápidos de favorito / lista */}
            {(favoriteToast || playlistToast) && (
              <div className="px-4 pb-3 space-y-1.5">
                {favoriteToast && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 text-amber-800 dark:bg-[#212121] dark:border-white/10 px-3 py-2 text-xs dark:text-[#F1F1F1] flex items-center gap-2">
                    <Star className="h-3.5 w-3.5 fill-current text-amber-500 shrink-0" />
                    <span>{favoriteToast}</span>
                  </div>
                )}
                {playlistToast && (
                  <div className="rounded-xl bg-red-50 border border-red-200 text-[#CC0000] dark:bg-[#212121] dark:border-white/10 px-3 py-2 text-xs dark:text-[#F1F1F1] flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                    <span>{playlistToast}</span>
                  </div>
                )}
              </div>
            )}

            {/* Cabecera fija de cola: Flechita arriba + Reproduciendo ahora + 1 / 20 + [Al azar] + ⋮ */}
            <div
              ref={queueSectionRef}
              className="sticky top-0 z-10 border-y border-black/10 dark:border-white/10 bg-[#F8F8F8]/95 dark:bg-[#181818]/95 backdrop-blur-md px-4 pt-1 pb-2.5"
            >
              <button
                type="button"
                onClick={() => queueSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                aria-label="Desplazar a la lista de reproducción"
                className="w-full flex items-center justify-center py-0.5 cursor-pointer"
              >
                <ChevronUp className="h-4 w-4 text-[#CC0000]" />
              </button>

              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold text-[#0F0F0F] dark:text-[#F1F1F1] leading-tight">
                    Reproduciendo ahora
                  </p>
                  <div className="mt-0.5 flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono text-[#606060] dark:text-[#AAAAAA]">
                      {currentQueueIndex + 1} / {displayQueue.length}
                    </span>

                    <button
                      type="button"
                      onClick={handleToggleShuffle}
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        isShuffled
                          ? 'bg-[#CC0000] text-white'
                          : 'bg-black/5 hover:bg-black/10 text-[#606060] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#AAAAAA]'
                      }`}
                    >
                      <Shuffle className="h-3 w-3" />
                      <span>{isShuffled ? 'Al azar activo' : 'Al azar'}</span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsHeaderMenuOpen(true)}
                  aria-label="Opciones del reproductor"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-[#606060] hover:bg-black/5 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white cursor-pointer shrink-0"
                >
                  <MoreVertical className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Lista desplegable de los 20 videos relacionados debajo */}
            <div className="divide-y divide-black/5 dark:divide-white/5 px-2 pt-1">
              {isLoadingRelated && displayQueue.length <= 1 ? (
                <div className="p-3 space-y-3">
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <div key={idx} className="flex items-center gap-3 animate-pulse">
                      <div className="w-24 aspect-video rounded-md bg-[#F2F2F2] dark:bg-[#272727] shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 bg-[#F2F2F2] dark:bg-[#272727] rounded w-5/6" />
                        <div className="h-3 bg-[#F2F2F2] dark:bg-[#272727] rounded w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                displayQueue.map((item, idx) => {
                  const isCurrent = item.id === video.id;
                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      className={`flex items-center gap-2.5 rounded-xl px-2 py-2 transition-colors ${
                        isCurrent
                          ? 'bg-[#F2F2F2] dark:bg-[#212121]'
                          : 'hover:bg-[#F8F8F8] dark:hover:bg-[#181818]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectQueueVideo(item)}
                        className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="relative w-24 aspect-video rounded-md overflow-hidden bg-neutral-200 dark:bg-[#272727] shrink-0">
                          <img
                            src={item.thumbnailUrl || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          {item.durationText && item.durationText !== '0:00' && (
                            <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1 py-0.5 text-[10px] font-mono font-semibold text-white leading-none">
                              {item.durationText}
                            </span>
                          )}
                          {isCurrent && (
                            <span className="absolute top-1 left-1 flex h-4 w-4 items-center justify-center rounded-full bg-[#CC0000] text-white shadow">
                              <Play className="h-2.5 w-2.5 fill-current ml-0.5" />
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-[13px] font-semibold leading-snug line-clamp-2 ${
                              isCurrent
                                ? 'text-[#CC0000] dark:text-[#FF8983]'
                                : 'text-[#0F0F0F] dark:text-[#F1F1F1]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                            {item.channelTitle}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActionMenuItem(item)}
                        aria-label={`Opciones para ${item.title}`}
                        className="flex h-11 w-11 items-center justify-center rounded-full text-[#606060] hover:bg-black/5 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white shrink-0 cursor-pointer"
                      >
                        <MoreVertical className="h-4.5 w-4.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          CAPA B2: MINI REPRODUCTOR PERSISTENTE EN TODA LA APP (SWIPE + X OPCIONAL)
         ===================================================================== */}
      {!isFullscreenView && isMinimized && (
        <div
          style={miniSwipeStyle}
          onTouchStart={(e) => {
            if (e.touches[0]) handleMiniSwipeStart(e.touches[0].clientX, e.touches[0].clientY);
          }}
          onTouchMove={(e) => {
            if (e.touches[0]) handleMiniSwipeMove(e.touches[0].clientX, e.touches[0].clientY);
          }}
          onTouchEnd={handleMiniSwipeEnd}
          onTouchCancel={handleMiniSwipeEnd}
          onMouseDown={(e) => handleMiniSwipeStart(e.clientX, e.clientY)}
          onMouseMove={(e) => {
            if (isDraggingSwipe) handleMiniSwipeMove(e.clientX, e.clientY);
          }}
          onMouseUp={handleMiniSwipeEnd}
          onMouseLeave={() => {
            if (isDraggingSwipe) handleMiniSwipeEnd();
          }}
          className="relative z-20 h-[68px] w-full pointer-events-auto bg-white/95 dark:bg-[#212121]/95 backdrop-blur-md border-t border-black/10 dark:border-white/10 shadow-[0_-6px_24px_rgba(0,0,0,0.18)] flex items-center pl-[116px] pr-1.5 select-none touch-pan-y"
        >
          {/* Línea de progreso superior en rojo de marca */}
          <div className="absolute top-0 left-0 right-0 h-[2.5px] bg-black/10 dark:bg-white/15">
            <div
              className="h-full bg-[#CC0000] transition-[width] duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (swipeGestureRef.current.wasSwipeDrag || Math.abs(swipeOffsetX) > 12 || isDismissingSwipe) {
                swipeGestureRef.current.wasSwipeDrag = false;
                return;
              }
              setMinimizedState(false);
            }}
            className="flex-1 min-w-0 text-left pr-1.5 py-2 cursor-pointer"
            aria-label="Expandir reproductor"
          >
            <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
              {title}
            </p>
            <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
              {channelTitle}
            </p>
          </button>

          <div
            className="flex items-center shrink-0"
            onTouchStart={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={handleTogglePlayPause}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-black/5 dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={handleNextTrack}
              disabled={displayQueue.length <= 1}
              aria-label="Siguiente video"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-black/5 dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] disabled:opacity-40 cursor-pointer"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={handleCloseMiniPlayer}
              aria-label="Cerrar reproductor"
              title="Cerrar reproductor (o desliza la barra)"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#606060]/80 hover:text-[#0F0F0F] hover:bg-black/5 dark:text-[#AAAAAA]/80 dark:hover:text-white dark:hover:bg-[#3F3F3F] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          CAPA C: BOTONES FLOTANTES INFERIORES (ENCIMA DEL MINI REPRODUCTOR SI ESTÁ MINIMIZADO)
         ===================================================================== */}
      {/* Botón Flotante Izquierdo: Casita para ir al Home */}
      <div className={`fixed ${floatingBottomClass} left-5 z-[45] transition-all duration-200`}>
        <button
          type="button"
          onClick={() => {
            setIsFabOpen(false);
            if (isFullscreenView) void exitFullscreen();
            if (onGoHome) {
              onGoHome();
            } else {
              onBackToResults();
            }
          }}
          aria-label="Ir al inicio"
          title="Ir al inicio"
          className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-2xl transition-all cursor-pointer ${
            isFullscreenView
              ? 'bg-[#212121]/60 hover:bg-[#212121]/90 text-white/85 border-white/15 backdrop-blur-md'
              : 'bg-white/95 hover:bg-neutral-100 text-[#0F0F0F] border-black/15 dark:bg-[#212121]/90 dark:hover:bg-[#2F2F2F] dark:text-white dark:border-white/20 backdrop-blur-md'
          }`}
        >
          <Home className="h-5 w-5" />
        </button>
      </div>

      {/* Botón Flotante Derecho: Hamburguesa con Atrás + Buscar */}
      <div className={`fixed ${floatingBottomClass} right-5 z-[45] transition-all duration-200`}>
        {isFabOpen && (
          <div
            onClick={() => setIsFabOpen(false)}
            className="fixed inset-0 bg-black/50 dark:bg-black/65 backdrop-blur-xs -z-10"
          />
        )}

        <div className="relative flex items-center justify-center">
          {isFabOpen && (
            <button
              type="button"
              onClick={() => {
                setIsFabOpen(false);
                if (isFullscreenView) void exitFullscreen();
                onBackToResults();
              }}
              aria-label="Volver atrás"
              className="absolute bottom-16 right-0 flex items-center gap-2 cursor-pointer animate-in fade-in slide-in-from-bottom-2 duration-150"
            >
              <span className="rounded-full bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#212121] dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold dark:text-white shadow-md whitespace-nowrap">
                Atrás
              </span>
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white hover:bg-neutral-100 border border-black/15 text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:border-white/20 dark:text-white shadow-xl">
                <ArrowLeft className="h-5 w-5" />
              </span>
            </button>
          )}

          {isFabOpen && (
            <button
              type="button"
              onClick={() => {
                setIsFabOpen(false);
                setIsQuickSearchOpen(true);
              }}
              aria-label="Abrir buscador rápido"
              className="absolute right-16 bottom-0.5 flex flex-col items-center gap-1 cursor-pointer animate-in fade-in slide-in-from-right-2 duration-150"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] border border-white/20 text-white shadow-xl">
                <Search className="h-5 w-5" />
              </span>
              <span className="rounded-full bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#212121] dark:border-white/15 px-2 py-0.5 text-[10px] font-semibold dark:text-white shadow-md whitespace-nowrap">
                Buscar
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFabOpen((prev) => !prev)}
            aria-label={isFabOpen ? 'Cerrar menú flotante' : 'Abrir menú rápido'}
            className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-2xl transition-all cursor-pointer ${
              isFabOpen
                ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1]'
                : isFullscreenView
                ? 'bg-[#212121]/60 hover:bg-[#212121]/90 text-white/85 border-white/15 backdrop-blur-md'
                : 'bg-white/95 hover:bg-neutral-100 text-[#0F0F0F] border-black/15 dark:bg-[#212121]/90 dark:hover:bg-[#2F2F2F] dark:text-white dark:border-white/20 backdrop-blur-md'
            }`}
          >
            {isFabOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* =====================================================================
          MENÚ DE ACCIONES RÁPIDAS (⋮ CABECERA O ITEM)
         ===================================================================== */}
      {(isHeaderMenuOpen || actionMenuItem) && (
        <div
          onClick={() => {
            setIsHeaderMenuOpen(false);
            setActionMenuItem(null);
          }}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl bg-white dark:bg-[#212121] border-t border-black/10 dark:border-white/10 p-4 pb-7 space-y-2 shadow-2xl"
          >
            <div className="w-10 h-1.5 rounded-full bg-black/15 dark:bg-white/20 mx-auto mb-2" />

            {actionMenuItem ? (
              <>
                <div className="px-2 pb-2 border-b border-black/10 dark:border-white/10">
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] line-clamp-1">
                    {actionMenuItem.title}
                  </p>
                  <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                    {actionMenuItem.channelTitle}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const target = actionMenuItem;
                    setActionMenuItem(null);
                    selectQueueVideo(target);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <Play className="h-4.5 w-4.5" />
                  <span>Reproducir ahora</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopySpecificLink(actionMenuItem)}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  {copiedItemId === actionMenuItem.id ? (
                    <>
                      <Check className="h-4.5 w-4.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">¡Enlace copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4.5 w-4.5" />
                      <span>Copiar enlace del video</span>
                    </>
                  )}
                </button>

                {onOpenChannel && (
                  <button
                    type="button"
                    onClick={() => {
                      const target =
                        actionMenuItem.channelUrl ||
                        actionMenuItem.channelId ||
                        actionMenuItem.channelTitle;
                      setActionMenuItem(null);
                      onOpenChannel(target);
                    }}
                    className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                  >
                    <User className="h-4.5 w-4.5" />
                    <span>Ver canal</span>
                  </button>
                )}
              </>
            ) : (
              <>
                <div className="px-2 pb-2 border-b border-black/10 dark:border-white/10 flex items-center justify-between">
                  <span className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-2">
                    <ListMusic className="h-4 w-4 text-[#CC0000]" />
                    <span>Opciones de Reproduciendo ahora</span>
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    handleToggleShuffle();
                    setIsHeaderMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <Shuffle className={`h-4.5 w-4.5 ${isShuffled ? 'text-[#CC0000]' : ''}`} />
                    <span>{isShuffled ? 'Desactivar modo Al azar' : 'Activar modo Al azar'}</span>
                  </span>
                  {isShuffled && (
                    <span className="text-[11px] font-bold text-[#CC0000]">Activo</span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (audioStatus === 'needs_tap') {
                      retryAudioMaster();
                    } else {
                      toggleAudioOnlyMode();
                    }
                    setIsHeaderMenuOpen(false);
                  }}
                  className="w-full flex items-center justify-between rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <Headphones className={`h-4.5 w-4.5 ${audioOnlyMode ? 'text-[#CC0000]' : ''}`} />
                    <span>{audioOnlyMode ? 'Volver a mostrar video' : 'Modo Solo Audio (2º plano)'}</span>
                  </span>
                  {(audioOnlyMode || isAudioMasterActive) && (
                    <span
                      className={`text-[11px] font-bold ${
                        audioOnlyMode ? 'text-[#CC0000]' : 'text-emerald-500'
                      }`}
                    >
                      {audioOnlyMode ? 'Solo audio' : '2º plano listo'}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    setMinimizedState(true);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <ChevronDown className="h-4.5 w-4.5" />
                  <span>Minimizar al mini reproductor</span>
                </button>

                <button
                  type="button"
                  disabled={isSavingFavorite}
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    onToggleFavorite();
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] disabled:opacity-50 cursor-pointer"
                >
                  <Star className={`h-4.5 w-4.5 ${isFavorite ? 'fill-current text-amber-400' : ''}`} />
                  <span>{isFavorite ? 'Quitar de favoritos' : 'Guardar en favoritos'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsHeaderMenuOpen(false);
                    onOpenPlaylistModal();
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <ListPlus className="h-4.5 w-4.5" />
                  <span>Añadir a lista de reproducción</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onCopyVideoLink();
                    setIsHeaderMenuOpen(false);
                  }}
                  className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
                >
                  <Copy className="h-4.5 w-4.5" />
                  <span>{copiedVideoLink ? '¡Enlace copiado!' : 'Copiar enlace del video'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          POPUP DE BÚSQUEDA RÁPIDA EN EL CENTRO
         ===================================================================== */}
      {isQuickSearchOpen && (
        <div
          onClick={() => setIsQuickSearchOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-md px-5 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#212121] border border-black/10 dark:border-white/15 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                  <Search className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                  Buscar en YouTube
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickSearchOpen(false)}
                aria-label="Cerrar buscador rápido"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#606060] hover:text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const term = quickSearchText.trim();
                if (!term) return;
                setIsQuickSearchOpen(false);
                void exitFullscreen();
                onNavigateToSearch(term);
              }}
              className="space-y-3"
            >
              <div className="relative">
                <input
                  ref={quickSearchInputRef}
                  type="search"
                  enterKeyHint="search"
                  autoFocus
                  value={quickSearchText}
                  onChange={(e) => setQuickSearchText(e.target.value)}
                  placeholder="Escribe un tema, título o canal..."
                  className="w-full rounded-xl bg-[#F8F8F8] border border-black/15 px-3.5 py-3 pr-9 text-sm text-[#0F0F0F] placeholder-[#606060] dark:bg-[#121212] dark:border-[#303030] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                />
                {quickSearchText && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSearchText('');
                      quickSearchInputRef.current?.focus();
                    }}
                    aria-label="Limpiar texto"
                    className="absolute inset-y-0 right-2.5 flex items-center text-[#606060] hover:text-[#0F0F0F] dark:text-[#9999A1] dark:hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={!quickSearchText.trim()}
                aria-label="Buscar ahora"
                className="w-full flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] disabled:opacity-40 py-2.5 px-4 text-sm font-semibold text-white shadow-lg transition-colors cursor-pointer"
              >
                <span>Buscar</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
