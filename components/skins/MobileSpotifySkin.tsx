'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FastForward,
  Languages,
  ListMusic,
  ListPlus,
  Loader2,
  Maximize,
  Maximize2,
  Minimize2,
  MoreVertical,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  Rewind,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Star,
  Timer,
  User,
  X,
} from 'lucide-react';
import {
  AvailableCaptionTrack,
  TranscriptSegment,
  UserPlaylist,
  YouTubeSearchResultItem,
  YouTubeVideoMetadata,
} from '@/lib/types';
import { ensureYouTubeIframeApi, YTPlayerInstance } from '@/lib/youtube-iframe-api';
import { parseDurationTextToSeconds } from '@/lib/youtube';
import { useMediaSessionMetadata } from '@/lib/useMediaSessionMetadata';
import { useNativeAndroidPlaybackSync } from '@/lib/useNativeAndroidPlaybackSync';
import {
  buildAudioStreamUrl,
  controlNativeAudio,
  getNativePlaybackPosition,
  isCapacitorAndroid,
  setNativeAudioOnlyMode,
} from '@/lib/native-android';
import { useSupabaseSettingString } from '@/lib/useSupabaseSettings';
import { getContentRepository } from '@/lib/repository';

const MAX_SPOTIFY_QUEUE_ITEMS = 25;

export type SpotifyPaletteId =
  | 'crimson'
  | 'navy'
  | 'slate'
  | 'emerald'
  | 'amethyst'
  | 'amber';

interface SpotifyPaletteTheme {
  id: SpotifyPaletteId;
  name: string;
  subtitle: string;
  gradient: string;
  lyricsBg: string;
  miniBg: string;
  swatchHex: string;
  accentHex: string;
}

const SPOTIFY_PALETTES: SpotifyPaletteTheme[] = [
  {
    id: 'crimson',
    name: 'Carmesí Profundo',
    subtitle: 'Por defecto',
    gradient: 'linear-gradient(180deg, #6E1319 0%, #4A0D11 55%, #2B0709 100%)',
    lyricsBg: '#7D161D',
    miniBg: '#520E13',
    swatchHex: '#8B1820',
    accentHex: '#1ED760',
  },
  {
    id: 'navy',
    name: 'Azul Medianoche',
    subtitle: 'Clásico profundo',
    gradient: 'linear-gradient(180deg, #173452 0%, #0E2034 55%, #081320 100%)',
    lyricsBg: '#143B6D',
    miniBg: '#112842',
    swatchHex: '#1D4B86',
    accentHex: '#1ED760',
  },
  {
    id: 'slate',
    name: 'Gris Pizarra',
    subtitle: 'Minimalista oscuro',
    gradient: 'linear-gradient(180deg, #434748 0%, #2C2F30 55%, #1A1C1D 100%)',
    lyricsBg: '#373E40',
    miniBg: '#2B2E2F',
    swatchHex: '#4D5558',
    accentHex: '#1ED760',
  },
  {
    id: 'emerald',
    name: 'Verde Esmeralda',
    subtitle: 'Bosque nocturno',
    gradient: 'linear-gradient(180deg, #125238 0%, #0B3624 55%, #061E14 100%)',
    lyricsBg: '#156343',
    miniBg: '#0E3D29',
    swatchHex: '#197A53',
    accentHex: '#1ED760',
  },
  {
    id: 'amethyst',
    name: 'Púrpura Amatista',
    subtitle: 'Violeta envolvente',
    gradient: 'linear-gradient(180deg, #4B236E 0%, #32164B 55%, #1D0B2D 100%)',
    lyricsBg: '#5C2B87',
    miniBg: '#3B1A57',
    swatchHex: '#6F35A3',
    accentHex: '#1ED760',
  },
  {
    id: 'amber',
    name: 'Ámbar Bronce',
    subtitle: 'Cálido tostado',
    gradient: 'linear-gradient(180deg, #704114 0%, #4B2A0C 55%, #2B1706 100%)',
    lyricsBg: '#854D17',
    miniBg: '#55310E',
    swatchHex: '#9E5C1B',
    accentHex: '#1ED760',
  },
];

interface LyricTextColorOption {
  id: string;
  label: string;
  hex: string;
  darkCheck: boolean;
}

const LYRIC_TEXT_COLORS: LyricTextColorOption[] = [
  { id: 'white', label: 'Blanco', hex: '#FFFFFF', darkCheck: true },
  { id: 'yellow', label: 'Amarillo', hex: '#FDE047', darkCheck: true },
  { id: 'red', label: 'Rojo', hex: '#FF4D4D', darkCheck: false },
  { id: 'blue', label: 'Azul', hex: '#3B82F6', darkCheck: false },
  { id: 'green', label: 'Verde', hex: '#1ED760', darkCheck: true },
  { id: 'gold', label: 'Dorado', hex: '#D4AF37', darkCheck: true },
  { id: 'sky', label: 'Celeste', hex: '#38BDF8', darkCheck: true },
  { id: 'orange', label: 'Naranja', hex: '#FB923C', darkCheck: true },
  { id: 'pink', label: 'Rosa', hex: '#F472B6', darkCheck: true },
  { id: 'lavender', label: 'Lavanda', hex: '#C084FC', darkCheck: true },
];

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

export interface MobileSpotifySkinProps {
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

export function MobileSpotifySkin({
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
  onOpenChannel,
  onToggleFavorite,
  onOpenPlaylistModal,
  onCopyVideoLink,
  playlist,
  playlistIndex = -1,
  isMinimized: controlledMinimized,
  onMinimizedChange,
  onClosePlayer,
}: MobileSpotifySkinProps) {
  const fullscreenRootRef = useRef<HTMLDivElement | null>(null);
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);

  const [paletteId, setPaletteId] = useSupabaseSettingString(
    'yt_skin3_spotify_palette',
    'crimson'
  );
  const activePalette = useMemo(
    () => SPOTIFY_PALETTES.find((p) => p.id === paletteId) || SPOTIFY_PALETTES[0],
    [paletteId]
  );

  const [lyricColorHex, setLyricColorHex] = useSupabaseSettingString(
    'yt_skin3_spotify_lyric_color',
    '#FFFFFF'
  );
  const activeLyricColor = useMemo(
    () => LYRIC_TEXT_COLORS.find((c) => c.hex === lyricColorHex)?.hex || '#FFFFFF',
    [lyricColorHex]
  );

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

  // Modo Solo Audio (Portada): conserva preferencia al cambiar de canción en la cola
  const [isAudioOnlyMode, setIsAudioOnlyMode] = useState(false);
  const [isAudioFallbackIframe, setIsAudioFallbackIframe] = useState(false);
  const [isNativeAudioReady, setIsNativeAudioReady] = useState(false);
  const isAndroidNative = useMemo(() => isCapacitorAndroid(), []);
  const isNativeAudioOnlyActive = isAndroidNative && isAudioOnlyMode && !isAudioFallbackIframe;
  const isAudioOnlyModeRef = useRef(isAudioOnlyMode);
  isAudioOnlyModeRef.current = isAudioOnlyMode;
  const isNativeAudioOnlyActiveRef = useRef(isNativeAudioOnlyActive);
  isNativeAudioOnlyActiveRef.current = isNativeAudioOnlyActive;
  const isNativeAudioReadyRef = useRef(isNativeAudioReady);
  isNativeAudioReadyRef.current = isNativeAudioReady;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const currentTimeSecRef = useRef(currentTimeSec);
  currentTimeSecRef.current = currentTimeSec;
  const audioTransitionUntilRef = useRef(0);

  const resumeGuardRef = useRef<{
    videoId: string;
    targetSec: number;
    expiresAt: number;
  } | null>(null);
  const pendingStartSecRef = useRef<{
    videoId: string;
    sec: number;
    shouldPlay: boolean;
  } | null>(null);
  const verifySeekTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const [uncontrolledMinimized, setUncontrolledMinimized] = useState(false);
  const isMinimized =
    controlledMinimized !== undefined ? controlledMinimized : uncontrolledMinimized;

  const setMinimizedState = (next: boolean) => {
    if (controlledMinimized === undefined) {
      setUncontrolledMinimized(next);
    }
    onMinimizedChange?.(next);
  };

  // Fullscreen states
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isManualFullscreen, setIsManualFullscreen] = useState(false);
  const [showFullscreenHud, setShowFullscreenHud] = useState(true);
  const fullscreenHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Subtle corner overlay on video square card
  const [showSquareOverlay, setShowSquareOverlay] = useState(false);
  const squareOverlayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Seek scrubbing & accumulative jump feedback
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTimeSec, setScrubTimeSec] = useState(0);
  const [seekFeedbackText, setSeekFeedbackText] = useState<string | null>(null);
  const seekStateRef = useRef<{ targetTime: number; expiresAt: number; totalDelta: number }>({
    targetTime: 0,
    expiresAt: 0,
    totalDelta: 0,
  });
  const seekFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Swipe horizontal dismiss in mini-player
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
  }>({
    active: false,
    lockedHorizontal: false,
    wasSwipeDrag: false,
    startX: 0,
    startY: 0,
    lastDx: 0,
  });

  // Modals / Bottom sheets
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [isTimerOpen, setIsTimerOpen] = useState(false);
  const [isHeaderMenuOpen, setIsHeaderMenuOpen] = useState(false);
  const [isLyricsPreviewCollapsed, setIsLyricsPreviewCollapsed] = useState(false);

  // Sleep Timer state (minutes or 'end_of_track')
  const [sleepTimerEndsAt, setSleepTimerEndsAt] = useState<number | null>(null);
  const [sleepAtEndOfTrack, setSleepAtEndOfTrack] = useState(false);
  const [selectedSleepKey, setSelectedSleepKey] = useState<'off' | '15' | '30' | '45' | '60' | 'end'>('off');
  const [sleepRemainingText, setSleepRemainingText] = useState<string | null>(null);
  const sleepAtEndRef = useRef(false);
  useEffect(() => {
    sleepAtEndRef.current = sleepAtEndOfTrack;
  }, [sleepAtEndOfTrack]);

  // Queue state (up to 25 related/playlist items)
  const [mixRootVideo, setMixRootVideo] = useState<YouTubeSearchResultItem>(video);
  const [orderedQueue, setOrderedQueue] = useState<YouTubeSearchResultItem[]>([video]);
  const [shuffledQueue, setShuffledQueue] = useState<YouTubeSearchResultItem[] | null>(null);
  const [isShuffled, setIsShuffled] = useState(false);
  const internalQueueChangeIdRef = useRef<string | null>(null);

  // Transcript / Lyrics state
  const [segments, setSegments] = useState<TranscriptSegment[]>([]);
  const [sourceLang, setSourceLang] = useState<string>('und');
  const [isLoadingTranscript, setIsLoadingTranscript] = useState(false);
  const [hasNoCaptions, setHasNoCaptions] = useState(false);
  const [translatedTexts, setTranslatedTexts] = useState<string[] | null>(null);
  const [isTranslatedToEs, setIsTranslatedToEs] = useState(false);
  const [isTranslating, setIsTranslating] = useState(false);
  const transcriptCacheRef = useRef<
    Map<string, { segments: TranscriptSegment[]; lang: string; hasNoCaptions: boolean }>
  >(new Map());
  const activeLyricRowRef = useRef<HTMLButtonElement | null>(null);

  // Handle video changes from outside queue
  const [prevVideoId, setPrevVideoId] = useState(video.id);
  if (video.id !== prevVideoId) {
    setPrevVideoId(video.id);
    setCurrentTimeSec(0);
    setIsAudioFallbackIframe(false);
    setIsNativeAudioReady(false);
    isNativeAudioReadyRef.current = false;
    if (isAudioOnlyMode) {
      setIsPlaying(true);
    }
    resumeGuardRef.current = null;
    setSeekFeedbackText(null);
    seekStateRef.current = { targetTime: 0, expiresAt: 0, totalDelta: 0 };
    setTranslatedTexts(null);
    setIsTranslatedToEs(false);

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

  useEffect(() => {
    if (isAudioOnlyModeRef.current) {
      audioTransitionUntilRef.current = Math.max(
        audioTransitionUntilRef.current,
        Date.now() + 20000
      );
    }
  }, [video.id]);

  // Playlist items
  const playlistQueueItems = useMemo<YouTubeSearchResultItem[] | null>(() => {
    if (!playlist || !Array.isArray(playlist.items) || playlist.items.length === 0) {
      return null;
    }
    return playlist.items.slice(0, MAX_SPOTIFY_QUEUE_ITEMS).map((item) => ({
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
      if (prev.length >= MAX_SPOTIFY_QUEUE_ITEMS && prev.some((v) => v.id === mixRootVideo.id)) {
        return prev;
      }

      const seen = new Set<string>();
      const next: YouTubeSearchResultItem[] = [];
      const pushUnique = (item: YouTubeSearchResultItem) => {
        if (!item?.id || seen.has(item.id) || next.length >= MAX_SPOTIFY_QUEUE_ITEMS) return;
        seen.add(item.id);
        next.push(item);
      };

      pushUnique(mixRootVideo);
      prev.forEach(pushUnique);
      relatedVideos.forEach(pushUnique);
      return next;
    });
  }, [relatedVideos, mixRootVideo, playlistQueueItems, isShuffled, video.id]);

  useEffect(() => {
    if (!isShuffled) return;
    setShuffledQueue((prev) => {
      if (!prev || prev.length === 0) {
        return shuffleWithAnchorFirst(orderedQueue, video.id);
      }
      const existingIds = new Set(prev.map((item) => item.id));
      const newItems = orderedQueue.filter((item) => !existingIds.has(item.id));
      if (newItems.length === 0) return prev;
      return [...prev, ...newItems].slice(0, MAX_SPOTIFY_QUEUE_ITEMS);
    });
  }, [orderedQueue, isShuffled, video.id]);

  const displayQueue = useMemo(() => {
    const base = isShuffled && shuffledQueue && shuffledQueue.length > 0 ? shuffledQueue : orderedQueue;
    return base.slice(0, MAX_SPOTIFY_QUEUE_ITEMS);
  }, [isShuffled, shuffledQueue, orderedQueue]);

  const currentQueueIndex = useMemo(() => {
    const idx = displayQueue.findIndex((item) => item.id === video.id);
    if (idx >= 0) return idx;
    if (playlistQueueItems && playlistIndex >= 0 && playlistIndex < displayQueue.length) {
      return playlistIndex;
    }
    return 0;
  }, [displayQueue, video.id, playlistQueueItems, playlistIndex]);

  const clearVerifySeekTimers = () => {
    for (const t of verifySeekTimersRef.current) clearTimeout(t);
    verifySeekTimersRef.current = [];
  };

  useEffect(() => {
    return () => {
      clearVerifySeekTimers();
    };
  }, []);

  const verifyIframeSeek = (targetVideoId: string, targetSec: number, shouldPlay: boolean) => {
    clearVerifySeekTimers();
    const safeSec = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0);
    resumeGuardRef.current = {
      videoId: targetVideoId,
      targetSec: safeSec,
      expiresAt: Date.now() + 3500,
    };
    setCurrentTimeSec(safeSec);
    setIsPlaying(shouldPlay);

    for (const delayMs of [180, 450, 850, 1400, 2100]) {
      const timer = setTimeout(() => {
        if (loadedVideoIdRef.current !== targetVideoId || isNativeAudioOnlyActiveRef.current) {
          return;
        }
        const player = ytPlayerRef.current;
        if (!player) return;
        try {
          const cur = player.getCurrentTime?.();
          const state = player.getPlayerState?.();
          const curValid = typeof cur === 'number' && Number.isFinite(cur);
          const fellBackToZero = safeSec > 1.5 && (!curValid || cur < safeSec - 1.8);
          if (fellBackToZero) {
            player.seekTo?.(safeSec, true);
          }
          if (shouldPlay && state !== 1) {
            player.playVideo?.();
          } else if (!shouldPlay && state === 1) {
            player.pauseVideo?.();
          }
          if (!fellBackToZero && (!shouldPlay || state === 1) && delayMs >= 850) {
            resumeGuardRef.current = null;
          }
        } catch {
          // ignore
        }
      }, delayMs);
      verifySeekTimersRef.current.push(timer);
    }
  };

  const completeNativeAudioHandoff = (targetSec?: number, playing?: boolean) => {
    audioTransitionUntilRef.current = 0;
    isNativeAudioReadyRef.current = true;
    setIsNativeAudioReady(true);
    try {
      ytPlayerRef.current?.pauseVideo?.();
    } catch {
      // ignore
    }
    if (typeof targetSec === 'number' && Number.isFinite(targetSec) && targetSec >= 0) {
      setCurrentTimeSec(targetSec);
    }
    if (typeof playing === 'boolean') {
      setIsPlaying(playing);
    }
  };

  const activateAudioIframeFallback = (targetSec: number, shouldPlay: boolean) => {
    const safeSec = Math.max(0, Number.isFinite(targetSec) ? targetSec : 0);
    audioTransitionUntilRef.current = 0;
    isNativeAudioOnlyActiveRef.current = false;
    isNativeAudioReadyRef.current = false;
    setIsNativeAudioReady(false);
    setIsAudioFallbackIframe(true);
    setCurrentTimeSec(safeSec);
    setIsPlaying(shouldPlay);
    if (loadedVideoIdRef.current !== video.id) {
      pendingStartSecRef.current = { videoId: video.id, sec: safeSec, shouldPlay };
      return;
    }
    const player = ytPlayerRef.current;
    try {
      const cur = player?.getCurrentTime?.();
      const state = player?.getPlayerState?.();
      const alreadyAligned =
        typeof cur === 'number' &&
        Number.isFinite(cur) &&
        Math.abs(cur - safeSec) < 2.0;
      const alreadyInDesiredState = shouldPlay ? state === 1 || state === 3 : state === 2;
      if (alreadyAligned && alreadyInDesiredState) {
        return;
      }
      player?.unMute?.();
      if (!alreadyAligned) {
        player?.seekTo?.(safeSec, true);
      }
      if (shouldPlay) {
        player?.playVideo?.();
      } else {
        player?.pauseVideo?.();
      }
    } catch {
      // ignore
    }
    verifyIframeSeek(video.id, safeSec, shouldPlay);
  };

  const seekPlaybackTo = (targetSeconds: number, shouldPlay?: boolean) => {
    const clamped = Math.max(0, Number.isFinite(targetSeconds) ? targetSeconds : 0);
    setCurrentTimeSec(clamped);
    if (isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current) {
      void controlNativeAudio({ action: 'seek', currentTime: clamped }).then((res) => {
        if (!isAudioOnlyModeRef.current) return;
        if (!res || res.fallback) {
          activateAudioIframeFallback(clamped, shouldPlay ?? isPlayingRef.current);
          return;
        }
        if (shouldPlay === true) {
          setIsPlaying(true);
          audioTransitionUntilRef.current = Date.now() + 2000;
          void controlNativeAudio({ action: 'play' }).then((playRes) => {
            if (!isAudioOnlyModeRef.current) return;
            if (!playRes || playRes.fallback || (playRes.mode && playRes.mode !== 'audio')) {
              activateAudioIframeFallback(clamped, true);
            }
          });
        } else if (shouldPlay === false) {
          setIsPlaying(false);
          void controlNativeAudio({ action: 'pause' });
        }
      });
      return;
    }

    if (isNativeAudioOnlyActiveRef.current && !isNativeAudioReadyRef.current) {
      void controlNativeAudio({ action: 'seek', currentTime: clamped });
      if (shouldPlay === true) {
        void controlNativeAudio({ action: 'play' });
      } else if (shouldPlay === false) {
        void controlNativeAudio({ action: 'pause' });
      }
    }

    if (loadedVideoIdRef.current === video.id && ytPlayerRef.current) {
      const player = ytPlayerRef.current;
      player?.seekTo?.(clamped, true);
      if (shouldPlay === true) {
        player?.unMute?.();
        player?.playVideo?.();
        setIsPlaying(true);
      } else if (shouldPlay === false) {
        player?.pauseVideo?.();
        setIsPlaying(false);
      }
    }
  };

  const selectQueueVideo = (nextItem: YouTubeSearchResultItem) => {
    if (!nextItem) return;
    if (nextItem.id === video.id) {
      seekPlaybackTo(0, true);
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
    const actualTime =
      isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current
        ? currentTimeSec
        : (ytPlayerRef.current?.getCurrentTime?.() ?? currentTimeSec);
    if (actualTime > 4) {
      seekPlaybackTo(0);
      return;
    }
    if (displayQueue.length <= 1) {
      seekPlaybackTo(0);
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

  // Auto-load original transcript for live lyrics line + preview card
  useEffect(() => {
    const vid = video.id;
    if (!vid) return;

    const memCached = transcriptCacheRef.current.get(vid);
    if (memCached) {
      setSegments(memCached.segments);
      setSourceLang(memCached.lang);
      setHasNoCaptions(memCached.hasNoCaptions);
      setIsLoadingTranscript(false);
      return;
    }

    let cancelled = false;
    setIsLoadingTranscript(true);
    setHasNoCaptions(false);
    setSegments([]);

    void (async () => {
      try {
        const repo = getContentRepository();
        const dbCached = await repo.getTranscript(vid);
        if (cancelled) return;
        if (dbCached && Array.isArray(dbCached.segments) && dbCached.segments.length > 0) {
          transcriptCacheRef.current.set(vid, {
            segments: dbCached.segments,
            lang: dbCached.language || 'und',
            hasNoCaptions: false,
          });
          setSegments(dbCached.segments);
          setSourceLang(dbCached.language || 'und');
          setHasNoCaptions(false);
          setIsLoadingTranscript(false);
          return;
        }

        const langRes = await fetch(
          `/api/youtube/transcript?action=languages&videoId=${encodeURIComponent(vid)}`
        );
        if (cancelled) return;

        let chosenTrack: AvailableCaptionTrack | undefined;
        if (langRes.ok) {
          const langData = (await langRes.json().catch(() => null)) as {
            languages?: AvailableCaptionTrack[];
          } | null;
          const tracks = langData?.languages || [];
          chosenTrack = tracks.find((t) => t.isOriginal) || tracks[0];
        } else if (langRes.status === 404) {
          transcriptCacheRef.current.set(vid, {
            segments: [],
            lang: 'und',
            hasNoCaptions: true,
          });
          setSegments([]);
          setHasNoCaptions(true);
          setIsLoadingTranscript(false);
          return;
        }

        const qp = new URLSearchParams({ videoId: vid });
        if (chosenTrack?.languageCode && chosenTrack.languageCode !== 'und') {
          qp.set('lang', chosenTrack.languageCode);
        }
        if (chosenTrack?.label || chosenTrack?.languageName) {
          qp.set('label', chosenTrack.label || chosenTrack.languageName);
        }
        if (chosenTrack) {
          qp.set('kind', chosenTrack.isAutoGenerated ? 'asr' : 'manual');
        }

        const trRes = await fetch(`/api/youtube/transcript?${qp.toString()}`);
        if (cancelled) return;

        if (!trRes.ok) {
          const noCap = trRes.status === 404;
          transcriptCacheRef.current.set(vid, {
            segments: [],
            lang: 'und',
            hasNoCaptions: noCap,
          });
          setSegments([]);
          setHasNoCaptions(noCap);
          return;
        }

        const trData = (await trRes.json().catch(() => null)) as {
          segments?: TranscriptSegment[];
          language?: string;
          languageName?: string;
          isAutoGenerated?: boolean;
          fullText?: string;
          createdAt?: number;
        } | null;

        const nextSegs = Array.isArray(trData?.segments) ? trData.segments : [];
        const lang = trData?.language || chosenTrack?.languageCode || 'und';
        transcriptCacheRef.current.set(vid, {
          segments: nextSegs,
          lang,
          hasNoCaptions: nextSegs.length === 0,
        });
        setSegments(nextSegs);
        setSourceLang(lang);
        setHasNoCaptions(nextSegs.length === 0);

        if (nextSegs.length > 0) {
          void repo.saveTranscript({
            videoId: vid,
            language: lang,
            languageName: trData?.languageName || lang.toUpperCase(),
            isAutoGenerated: Boolean(trData?.isAutoGenerated),
            segments: nextSegs,
            fullText: trData?.fullText || nextSegs.map((s) => s.text).join(' '),
            createdAt: trData?.createdAt || Date.now(),
          });
        }
      } catch {
        if (!cancelled) {
          setSegments([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingTranscript(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [video.id]);

  // Translate segments to Spanish on demand
  const handleToggleTranslateLyrics = async () => {
    if (segments.length === 0 || isTranslating) return;
    if (isTranslatedToEs) {
      setIsTranslatedToEs(false);
      return;
    }
    if (translatedTexts && translatedTexts.length === segments.length) {
      setIsTranslatedToEs(true);
      return;
    }

    setIsTranslating(true);
    try {
      const batchTexts: string[] = [];
      const chunkSize = 200;
      for (let i = 0; i < segments.length; i += chunkSize) {
        const slice = segments.slice(i, i + chunkSize).map((s) => s.text);
        const res = await fetch('/api/youtube/transcript', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'translate',
            segments: slice,
            targetLang: 'es',
            sourceLang: sourceLang !== 'und' ? sourceLang : undefined,
          }),
        });
        if (!res.ok) throw new Error('Error de traducción');
        const data = (await res.json()) as { translations?: string[] };
        const translatedSlice = Array.isArray(data.translations) ? data.translations : slice;
        batchTexts.push(...translatedSlice);
      }
      setTranslatedTexts(batchTexts);
      setIsTranslatedToEs(true);
    } catch {
      // Fallback silencioso mantiene idioma original
    } finally {
      setIsTranslating(false);
    }
  };

  // Determine active segment index matching playback time
  const displayTimeSec = isScrubbing ? scrubTimeSec : currentTimeSec;
  const activeSegmentIndex = useMemo(() => {
    if (segments.length === 0) return -1;
    let found = -1;
    for (let i = 0; i < segments.length; i++) {
      if (segments[i].start <= displayTimeSec + 0.35) {
        found = i;
      } else {
        break;
      }
    }
    return found >= 0 ? found : 0;
  }, [segments, displayTimeSec]);

  const getSegmentText = (idx: number): string => {
    if (idx < 0 || idx >= segments.length) return '';
    if (isTranslatedToEs && translatedTexts && translatedTexts[idx]) {
      return translatedTexts[idx];
    }
    return segments[idx].text;
  };

  // Auto-scroll full lyrics modal to active line when open
  useEffect(() => {
    if (!isLyricsOpen || activeSegmentIndex < 0) return;
    activeLyricRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [isLyricsOpen, activeSegmentIndex]);

  // Sleep timer countdown monitor
  useEffect(() => {
    if (!sleepTimerEndsAt) {
      setSleepRemainingText(null);
      return;
    }

    const tick = () => {
      const leftMs = sleepTimerEndsAt - Date.now();
      if (leftMs <= 0) {
        setSleepTimerEndsAt(null);
        setSleepRemainingText(null);
        setSelectedSleepKey('off');
        if (isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current) {
          void controlNativeAudio({ action: 'pause' });
        } else {
          if (isNativeAudioOnlyActiveRef.current) {
            void controlNativeAudio({ action: 'pause' });
          }
          ytPlayerRef.current?.pauseVideo?.();
        }
        setIsPlaying(false);
        return;
      }
      const totalSec = Math.ceil(leftMs / 1000);
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      setSleepRemainingText(`${mins}:${String(secs).padStart(2, '0')}`);
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [sleepTimerEndsAt]);

  // Refs for YT.Player callbacks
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

  // Lock body scroll when expanded or fullscreen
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

  // Fullscreen management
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
    const el = fullscreenRootRef.current as
      | (HTMLDivElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!el) return;
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
      } else if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Visual fallback handled via isManualFullscreen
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

  // Initialize continuous YouTube IFrame Player ONCE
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
            if (isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current) {
              try {
                event.target?.pauseVideo?.();
              } catch {
                // ignore
              }
              return;
            }
            const targetId = loadedVideoIdRef.current;
            const pending = pendingStartSecRef.current;
            if (targetId && pending && pending.videoId === targetId) {
              pendingStartSecRef.current = null;
              const startSec = Math.max(0, pending.sec);
              ytPlayerRef.current?.loadVideoById?.({
                videoId: targetId,
                startSeconds: Math.floor(startSec),
              });
              verifyIframeSeek(targetId, startSec, pending.shouldPlay);
            } else if (targetId && targetId !== initialId) {
              ytPlayerRef.current?.loadVideoById?.(targetId);
            }
          },
          onStateChange: (event) => {
            if (!active || (isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current)) return;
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
              if (sleepAtEndRef.current) {
                setSleepAtEndOfTrack(false);
                setSelectedSleepKey('off');
                return;
              }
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

  // Load new video without unmounting YT.Player (en Solo Audio nativo no cargamos el video IFrame innecesariamente)
  useEffect(() => {
    if (isNativeAudioOnlyActive) {
      if (loadedVideoIdRef.current && loadedVideoIdRef.current !== video.id) {
        try {
          ytPlayerRef.current?.pauseVideo?.();
        } catch {
          // ignore
        }
      }
      return;
    }
    if (loadedVideoIdRef.current === video.id) return;
    loadedVideoIdRef.current = video.id;
    if (ytReady && ytPlayerRef.current?.loadVideoById) {
      const pending = pendingStartSecRef.current;
      if (pending && pending.videoId === video.id) {
        pendingStartSecRef.current = null;
        const startSec = Math.max(0, pending.sec);
        ytPlayerRef.current.loadVideoById({
          videoId: video.id,
          startSeconds: Math.floor(startSec),
        });
        verifyIframeSeek(video.id, startSec, pending.shouldPlay);
      } else {
        ytPlayerRef.current.loadVideoById(video.id);
        setIsPlaying(true);
      }
    }
  }, [video.id, ytReady, isNativeAudioOnlyActive]);

  // Poll player time & state smoothly (desde ExoPlayer en Solo Audio nativo o desde YT IFrame en Video/Respaldo)
  useEffect(() => {
    if (isNativeAudioOnlyActive) {
      let active = true;
      const pollNative = async () => {
        if (!active || isScrubbing) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        const pos = await getNativePlaybackPosition();
        if (!active || !pos) return;
        if (pos.videoId && pos.videoId !== video.id) return;

        const inGraceWindow = Date.now() < audioTransitionUntilRef.current;
        if (pos.audioFallback) {
          const fallbackSec =
            typeof pos.currentTime === 'number' && Number.isFinite(pos.currentTime) && pos.currentTime > 0
              ? pos.currentTime
              : currentTimeSecRef.current;
          activateAudioIframeFallback(fallbackSec, Boolean(pos.isPlaying || isPlayingRef.current));
          return;
        }
        if (pos.mode !== 'audio' && !inGraceWindow) {
          const fallbackSec =
            typeof pos.currentTime === 'number' && Number.isFinite(pos.currentTime) && pos.currentTime > 0
              ? pos.currentTime
              : currentTimeSecRef.current;
          activateAudioIframeFallback(fallbackSec, Boolean(pos.isPlaying));
          return;
        }

        if (pos.mode === 'audio') {
          if (pos.audioReady) {
            if (!isNativeAudioReadyRef.current) {
              completeNativeAudioHandoff(pos.currentTime, Boolean(pos.isPlaying));
              return;
            }
            if (typeof pos.currentTime === 'number' && Number.isFinite(pos.currentTime) && pos.currentTime >= 0) {
              setCurrentTimeSec(pos.currentTime);
            }
            if (typeof pos.duration === 'number' && Number.isFinite(pos.duration) && pos.duration > 0) {
              setDurationSec(pos.duration);
            }
            setIsPlaying(Boolean(pos.isPlaying));
          } else if (loadedVideoIdRef.current === video.id && ytPlayerRef.current) {
            // Mientras ExoPlayer prepara el stream, el IFrame sigue sonando en vivo detrás de la portada
            const player = ytPlayerRef.current;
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
          }
        }
      };
      void pollNative();
      const timer = setInterval(() => {
        void pollNative();
      }, 250);
      return () => {
        active = false;
        clearInterval(timer);
      };
    }

    if (!ytReady) return;
    const timer = setInterval(() => {
      if (isScrubbing) return;
      const player = ytPlayerRef.current;
      if (!player) return;
      const t = player.getCurrentTime?.();
      const d = player.getDuration?.();
      const state = player.getPlayerState?.();
      if (typeof t === 'number' && Number.isFinite(t) && t >= 0) {
        const guard = resumeGuardRef.current;
        const blockedZero =
          guard &&
          guard.videoId === video.id &&
          Date.now() < guard.expiresAt &&
          guard.targetSec > 2.0 &&
          t < Math.max(1.5, guard.targetSec - 2.5);
        if (!blockedZero) {
          setCurrentTimeSec(t);
          if (guard && guard.videoId === video.id && t >= guard.targetSec - 1.5) {
            resumeGuardRef.current = null;
          }
        }
      }
      if (typeof d === 'number' && Number.isFinite(d) && d > 0) {
        setDurationSec(d);
      }
      if (typeof state === 'number') {
        if (state === 1 || state === 3) setIsPlaying(true);
        else if (state === 2 || state === 0) setIsPlaying(false);
      }
    }, 300);
    return () => clearInterval(timer);
  }, [ytReady, isScrubbing, isNativeAudioOnlyActive, video.id]);

  const title = fullMetadata?.title || video.title;
  const channelTitle = fullMetadata?.channelTitle || video.channelTitle || 'Canal de YouTube';
  const coverArtUrl =
    fullMetadata?.thumbnails?.maxres?.url ||
    fullMetadata?.thumbnails?.hq?.url ||
    video.thumbnailUrl ||
    (video.id ? `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg` : '');
  const effectiveDurationSec = durationSec > 0 ? durationSec : 0;
  const progressPercent =
    effectiveDurationSec > 0
      ? Math.max(0, Math.min(100, (displayTimeSec / effectiveDurationSec) * 100))
      : 0;
  const isFullscreenView = isLandscape || isNativeFullscreen || isManualFullscreen;

  // Media Session + Native Android Floating Overlay / Background Audio
  useMediaSessionMetadata({
    enabled: !(isNativeAudioOnlyActive && isNativeAudioReady),
    videoId: video.id,
    title,
    channelTitle,
    thumbnailUrl: coverArtUrl,
    ytPlayerRef,
    isPlaying,
    onNextTrack: handleNextTrack,
    onPrevTrack: handlePrevTrack,
  });

  useNativeAndroidPlaybackSync({
    enabled: true,
    videoId: video.id,
    title,
    channelTitle,
    thumbnailUrl: coverArtUrl,
    durationSec: effectiveDurationSec,
    currentTimeSec,
    isPlaying,
    skinId: 'skin_spotify',
    floatingOverlayEnabled: true,
    backgroundAudioEnabled: true,
    isMobileViewport: true,
    audioOnlyMode: isAudioOnlyMode,
    audioReady: isNativeAudioReady,
    audioFallbackActive: isAudioFallbackIframe,
    hasNext: displayQueue.length > 1 || relatedVideos.length > 0,
    hasPrev: displayQueue.length > 1,
    ytPlayerRef,
    onSyncTimeFromNative: (sec, playing) => {
      if (typeof sec === 'number' && Number.isFinite(sec) && sec >= 0) {
        if (!(isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current) && sec > 1.5) {
          resumeGuardRef.current = {
            videoId: video.id,
            targetSec: sec,
            expiresAt: Date.now() + 3500,
          };
        }
        setCurrentTimeSec(sec);
      }
      setIsPlaying(playing);
    },
    onAudioReady: (ev) => {
      completeNativeAudioHandoff(ev.currentTime, ev.isPlaying);
    },
    onAudioFallback: (ev) => {
      // Respaldo automático: si el video tiene restricción extrema para flujo directo, mantener el audio detrás de la portada
      const targetSec =
        typeof ev.currentTime === 'number' && Number.isFinite(ev.currentTime)
          ? Math.max(0, ev.currentTime)
          : currentTimeSecRef.current;
      const shouldPlay = Boolean(ev.isPlaying);
      activateAudioIframeFallback(targetSec, shouldPlay);
    },
    onNextTrack: handleNextTrack,
    onPrevTrack: handlePrevTrack,
    onClosePlayer: () => {
      if (onClosePlayer) {
        onClosePlayer();
      } else {
        onBackToResults();
      }
    },
    onMaximizePlayer: () => {
      setMinimizedState(false);
    },
  });

  const handleToggleAudioOnly = async () => {
    if (!isAudioOnlyMode) {
      const playerState = ytPlayerRef.current?.getPlayerState?.();
      const exactSec = Math.max(
        0,
        ytPlayerRef.current?.getCurrentTime?.() ?? currentTimeSecRef.current
      );
      const wasPlaying =
        playerState === 1 ||
        playerState === 3 ||
        (playerState === undefined && isPlayingRef.current);

      if (isAndroidNative) {
        audioTransitionUntilRef.current = Date.now() + 20000;
        isAudioOnlyModeRef.current = true;
        isNativeAudioOnlyActiveRef.current = true;
        isNativeAudioReadyRef.current = false;
        setIsNativeAudioReady(false);
        setIsAudioFallbackIframe(false);
        setIsAudioOnlyMode(true);
        setCurrentTimeSec(exactSec);
        setIsPlaying(wasPlaying);

        // No pausar el IFrame todavía: sigue sonando sin cortes debajo de la portada hasta que ExoPlayer esté listo
        const res = await setNativeAudioOnlyMode({
          enabled: true,
          videoId: video.id,
          title,
          channelTitle,
          thumbnailUrl: coverArtUrl,
          audioStreamUrl: buildAudioStreamUrl(video.id),
          currentTime: exactSec,
          duration: effectiveDurationSec,
          isPlaying: wasPlaying,
          hasNext: displayQueue.length > 1 || relatedVideos.length > 0,
          hasPrev: displayQueue.length > 1,
        });

        if (!isAudioOnlyModeRef.current) return;

        if (!res || res.fallback || !res.active || (res.mode && res.mode !== 'audio')) {
          activateAudioIframeFallback(exactSec, wasPlaying);
        } else if (res.audioReady) {
          completeNativeAudioHandoff(
            typeof res.currentTime === 'number' && Number.isFinite(res.currentTime)
              ? res.currentTime
              : exactSec,
            typeof res.isPlaying === 'boolean' ? res.isPlaying : wasPlaying
          );
        }
      } else {
        setIsAudioFallbackIframe(false);
        setIsNativeAudioReady(false);
        setIsAudioOnlyMode(true);
        setCurrentTimeSec(exactSec);
      }
      return;
    }

    // Volver al modo Video normal continuando justo en el minuto y segundo exacto donde iba el audio
    audioTransitionUntilRef.current = 0;
    const hadNativeReady = isNativeAudioReadyRef.current;
    isNativeAudioReadyRef.current = false;
    setIsNativeAudioReady(false);

    if (isAndroidNative && !isAudioFallbackIframe) {
      const res = await setNativeAudioOnlyMode({ enabled: false });
      const iframeLoadedSame = loadedVideoIdRef.current === video.id && Boolean(ytPlayerRef.current);

      if (!hadNativeReady && iframeLoadedSame) {
        // El IFrame siguió reproduciendo sin cortes detrás de la portada; solo quitar la portada y mantener su estado vivo
        const liveSec = Math.max(
          0,
          ytPlayerRef.current?.getCurrentTime?.() ?? currentTimeSecRef.current
        );
        const liveState = ytPlayerRef.current?.getPlayerState?.();
        const livePlaying = liveState === 1 || liveState === 3 || isPlayingRef.current;
        isAudioOnlyModeRef.current = false;
        isNativeAudioOnlyActiveRef.current = false;
        setCurrentTimeSec(liveSec);
        setIsPlaying(livePlaying);
        setIsAudioFallbackIframe(false);
        setIsAudioOnlyMode(false);
        return;
      }

      const exactSec =
        typeof res?.currentTime === 'number' && Number.isFinite(res.currentTime)
          ? Math.max(0, res.currentTime)
          : currentTimeSecRef.current;
      const wasPlaying = typeof res?.isPlaying === 'boolean' ? res.isPlaying : isPlayingRef.current;

      isAudioOnlyModeRef.current = false;
      isNativeAudioOnlyActiveRef.current = false;
      setCurrentTimeSec(exactSec);
      setIsPlaying(wasPlaying);

      if (loadedVideoIdRef.current !== video.id) {
        pendingStartSecRef.current = {
          videoId: video.id,
          sec: exactSec,
          shouldPlay: wasPlaying,
        };
        setIsAudioFallbackIframe(false);
        setIsAudioOnlyMode(false);
        return;
      }

      setIsAudioFallbackIframe(false);
      setIsAudioOnlyMode(false);
      ytPlayerRef.current?.unMute?.();
      ytPlayerRef.current?.seekTo?.(exactSec, true);
      if (wasPlaying) {
        ytPlayerRef.current?.playVideo?.();
      } else {
        ytPlayerRef.current?.pauseVideo?.();
      }
      verifyIframeSeek(video.id, exactSec, wasPlaying);
      return;
    }

    isAudioOnlyModeRef.current = false;
    isNativeAudioOnlyActiveRef.current = false;
    setIsAudioFallbackIframe(false);
    setIsAudioOnlyMode(false);
  };

  const handleTogglePlayPause = () => {
    const player = ytPlayerRef.current;
    const iframeHasCurrentVideo = loadedVideoIdRef.current === video.id && Boolean(player);

    if (isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current) {
      const nextPlaying = !isPlayingRef.current;
      setIsPlaying(nextPlaying);
      if (nextPlaying) {
        audioTransitionUntilRef.current = Date.now() + 2000;
      }
      void controlNativeAudio({ action: nextPlaying ? 'play' : 'pause' }).then((res) => {
        if (!isAudioOnlyModeRef.current) return;
        if (!res || res.fallback || (nextPlaying && res.mode && res.mode !== 'audio')) {
          const resumeSec =
            typeof res?.currentTime === 'number' && Number.isFinite(res.currentTime) && res.currentTime > 0
              ? Math.max(0, res.currentTime)
              : currentTimeSecRef.current;
          activateAudioIframeFallback(resumeSec, nextPlaying);
        }
      });
      return;
    }

    if (isNativeAudioOnlyActiveRef.current && !isNativeAudioReadyRef.current) {
      const playerState = iframeHasCurrentVideo ? player?.getPlayerState?.() : undefined;
      const currentlyPlaying =
        iframeHasCurrentVideo && typeof playerState === 'number'
          ? playerState === 1 || playerState === 3
          : isPlayingRef.current;
      const nextPlaying = !currentlyPlaying;
      setIsPlaying(nextPlaying);
      if (iframeHasCurrentVideo) {
        if (nextPlaying) {
          player?.unMute?.();
          player?.playVideo?.();
        } else {
          player?.pauseVideo?.();
        }
      }
      void controlNativeAudio({ action: nextPlaying ? 'play' : 'pause' });
      return;
    }

    const playerState = player?.getPlayerState?.();
    const currentlyPlaying =
      typeof playerState === 'number' ? playerState === 1 || playerState === 3 : isPlayingRef.current;
    if (currentlyPlaying) {
      player?.pauseVideo?.();
      setIsPlaying(false);
    } else {
      player?.unMute?.();
      player?.playVideo?.();
      setIsPlaying(true);
    }
  };

  const handleAccumulativeSeek = (deltaSeconds: number) => {
    const player = ytPlayerRef.current;
    const nativeReady = isNativeAudioOnlyActiveRef.current && isNativeAudioReadyRef.current;
    const rawDur = nativeReady
      ? durationSec
      : (player?.getDuration?.() ?? 0) > 0
      ? (player?.getDuration?.() ?? durationSec)
      : durationSec;
    const maxCap = rawDur > 0 ? rawDur : Number.MAX_SAFE_INTEGER;

    const now = Date.now();
    const prevSeek = seekStateRef.current;
    const isChained = now < prevSeek.expiresAt;
    const liveBase = nativeReady
      ? currentTimeSec
      : (player?.getCurrentTime?.() ?? currentTimeSec);
    const baseTime = isChained ? prevSeek.targetTime : liveBase;
    const nextTarget = Math.max(0, Math.min(maxCap, baseTime + deltaSeconds));
    const nextTotalDelta = isChained ? prevSeek.totalDelta + deltaSeconds : deltaSeconds;

    seekStateRef.current = {
      targetTime: nextTarget,
      expiresAt: now + 950,
      totalDelta: nextTotalDelta,
    };

    seekPlaybackTo(nextTarget);
    setSeekFeedbackText(nextTotalDelta > 0 ? `+${nextTotalDelta}s` : `${nextTotalDelta}s`);
    if (seekFeedbackTimerRef.current) clearTimeout(seekFeedbackTimerRef.current);
    seekFeedbackTimerRef.current = setTimeout(() => setSeekFeedbackText(null), 950);
  };

  const revealSquareControlsTemporarily = () => {
    setShowSquareOverlay(true);
    if (squareOverlayTimerRef.current) clearTimeout(squareOverlayTimerRef.current);
    squareOverlayTimerRef.current = setTimeout(() => {
      setShowSquareOverlay(false);
    }, 2600);
  };

  const scheduleHideFullscreenHud = () => {
    if (fullscreenHudTimerRef.current) clearTimeout(fullscreenHudTimerRef.current);
    fullscreenHudTimerRef.current = setTimeout(() => setShowFullscreenHud(false), 3000);
  };

  useEffect(() => {
    if (!isFullscreenView) return;
    setShowFullscreenHud(true);
    if (isPlaying && !isScrubbing) scheduleHideFullscreenHud();
    return () => {
      if (fullscreenHudTimerRef.current) clearTimeout(fullscreenHudTimerRef.current);
    };
  }, [isFullscreenView, isPlaying, isScrubbing]);

  const handleCloseMiniPlayer = () => {
    try {
      if (isNativeAudioOnlyActiveRef.current) {
        void controlNativeAudio({ action: 'pause' });
      }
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
      setTimeout(() => handleCloseMiniPlayer(), 180);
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

  const miniSwipeStyle: React.CSSProperties | undefined =
    isMinimized && !isFullscreenView
      ? {
          transform: `translateX(${swipeOffsetX}px)`,
          opacity: isDismissingSwipe ? 0 : Math.max(0.2, 1 - Math.abs(swipeOffsetX) / 220),
          transition: isDraggingSwipe
            ? 'none'
            : 'transform 200ms ease-out, opacity 200ms ease-out',
        }
      : undefined;

  const activeLyricText = activeSegmentIndex >= 0 ? getSegmentText(activeSegmentIndex) : '';
  const previewIndices = useMemo(() => {
    if (segments.length === 0) return [];
    const startIdx = Math.max(0, activeSegmentIndex);
    return segments.slice(startIdx, startIdx + 4).map((_, offset) => startIdx + offset);
  }, [segments, activeSegmentIndex]);

  const sleepActive = Boolean(sleepTimerEndsAt || sleepAtEndOfTrack);
  const contextLabel = playlist ? 'Reproduciendo desde Lista' : 'Reproduciendo desde Canal';
  const contextValue = playlist ? playlist.name : channelTitle;

  return (
    <div
      ref={fullscreenRootRef}
      style={
        !isFullscreenView && !isMinimized ? { background: activePalette.gradient } : undefined
      }
      className={
        isFullscreenView
          ? 'fixed inset-0 z-50 h-[100dvh] w-screen bg-black flex items-center justify-center overflow-hidden text-white'
          : isMinimized
          ? 'fixed inset-x-0 bottom-0 z-40 h-[76px] pointer-events-none'
          : 'fixed inset-x-0 top-14 bottom-0 z-30 text-white flex flex-col overflow-hidden transition-[background] duration-300'
      }
    >
      {/* =====================================================================
          CAPA A: REPRODUCTOR YOUTUBE PERSISTENTE (NUNCA SE DESMONTA)
         ===================================================================== */}
      <div
        style={miniSwipeStyle}
        className={
          isFullscreenView
            ? 'absolute inset-0 z-30 bg-black overflow-hidden pointer-events-auto'
            : isMinimized
            ? 'absolute left-3.5 bottom-[15px] z-30 w-[76px] h-[44px] rounded-md overflow-hidden bg-black shadow-md pointer-events-auto'
            : 'absolute top-[48px] left-0 right-0 z-20 aspect-video bg-black overflow-hidden pointer-events-auto'
        }
      >
        <div
          ref={playerWrapperRef}
          className="w-full h-full bg-black [&_iframe]:block [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:border-0 [&_iframe]:outline-none"
        />

        {/* Portada limpia de YouTube cuando Solo Audio está activado */}
        {isAudioOnlyMode && coverArtUrl && (
          <div className="absolute inset-0 z-[5] bg-black pointer-events-none select-none overflow-hidden">
            <img
              src={coverArtUrl}
              alt={title}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        )}

        {/* Mini-player swipe + tap to expand */}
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
            aria-label="Expandir reproductor Spotify"
            className="absolute inset-0 z-10 cursor-pointer bg-transparent touch-pan-y"
          />
        )}

        {/* Expanded square video tap surface */}
        {!isFullscreenView && !isMinimized && (
          <>
            <button
              type="button"
              onClick={() => {
                if (!showSquareOverlay) {
                  revealSquareControlsTemporarily();
                } else {
                  handleTogglePlayPause();
                  revealSquareControlsTemporarily();
                }
              }}
              aria-label={
                showSquareOverlay
                  ? isPlaying
                    ? 'Pausar video'
                    : 'Reproducir video'
                  : 'Mostrar controles del video'
              }
              className="absolute inset-0 z-10 cursor-pointer bg-transparent"
            />

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void enterFullscreen();
              }}
              aria-label="Pantalla completa"
              title="Pantalla completa"
              className={`absolute bottom-2 right-2 z-20 flex h-10 w-10 items-center justify-center rounded-lg bg-black/60 hover:bg-black/85 text-white backdrop-blur-xs transition-opacity duration-300 cursor-pointer ${
                showSquareOverlay
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <Maximize className="h-4.5 w-4.5" />
            </button>
          </>
        )}

        {/* Fullscreen HUD */}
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
                  <p className="text-sm font-semibold text-white truncate drop-shadow">{title}</p>
                  <button
                    type="button"
                    onClick={() => void exitFullscreen()}
                    aria-label="Salir de pantalla completa"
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
                    aria-label="Retroceder 5 segundos"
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
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-[#121212] cursor-pointer shadow-lg"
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
                    aria-label="Adelantar 5 segundos"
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
                        className="h-full bg-white transition-[width] duration-150"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute h-3.5 w-3.5 -ml-1.75 rounded-full bg-white shadow-md"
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
                        seekPlaybackTo(val);
                        setIsScrubbing(false);
                        scheduleHideFullscreenHud();
                      }}
                      onTouchEnd={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        seekPlaybackTo(val);
                        setIsScrubbing(false);
                        scheduleHideFullscreenHud();
                      }}
                      aria-label="Posición del video"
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
          CAPA B1: ESTRUCTURA SPOTIFY VERTICAL EXPANDIDA (BAJO NAVBAR)
         ===================================================================== */}
      {!isFullscreenView && !isMinimized && (
        <div className="flex flex-col flex-1 min-h-0 overflow-hidden justify-between">
          {/* 1. Cabecera: v minimizar | Reproduciendo desde ... | ⋮ */}
          <div className="h-[48px] shrink-0 px-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setMinimizedState(true)}
              aria-label="Minimizar reproductor"
              title="Minimizar reproductor"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/95 hover:bg-white/10 active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <ChevronDown className="h-6 w-6" />
            </button>

            <div className="min-w-0 flex-1 text-center px-1">
              <p className="text-[11px] text-white/75 font-medium truncate leading-tight">
                {contextLabel}
              </p>
              <p className="text-[13px] font-bold text-white truncate leading-tight mt-0.5">
                {contextValue}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsHeaderMenuOpen(true)}
              aria-label="Opciones del reproductor"
              title="Opciones"
              className="flex h-11 w-11 items-center justify-center rounded-full text-white/95 hover:bg-white/10 active:scale-95 transition-all cursor-pointer shrink-0"
            >
              <MoreVertical className="h-5 w-5" />
            </button>
          </div>

          {/* 2. Reserva exacta para el video 16:9 a lo ancho completo sin márgenes */}
          <div className="w-full aspect-video shrink-0 pointer-events-none" />

          {/* 3. Zona inferior desplazable: Letra activa + Info + Controles centrados + Paletas + Vista previa plegable */}
          <div className="flex-1 min-h-0 flex flex-col justify-between overflow-y-auto overscroll-y-contain">
            <div className="flex-1 flex flex-col justify-between px-5 pt-2.5 pb-1">
              <div className="space-y-2 shrink-0">
                {/* Línea sincronizada en vivo debajo del video */}
                <button
                  type="button"
                  onClick={() => setIsLyricsOpen(true)}
                  className="w-full text-left min-h-[26px] flex items-center cursor-pointer group"
                >
                  {isLoadingTranscript ? (
                    <span className="text-[13px] text-white/60 italic truncate">
                      Cargando letra sincronizada...
                    </span>
                  ) : activeLyricText ? (
                    <p
                      style={{ color: activeLyricColor }}
                      className="text-[14px] sm:text-[15px] font-bold leading-snug line-clamp-2 group-hover:underline transition-colors"
                    >
                      {activeLyricText}
                    </p>
                  ) : hasNoCaptions ? (
                    <span className="text-[12px] text-white/55 truncate">
                      Letra no disponible para este video
                    </span>
                  ) : (
                    <span className="text-[12px] text-white/60 truncate">
                      Toca para abrir la transcripción
                    </span>
                  )}
                </button>

                {/* Título, canal y botón circular (+) */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h1 className="text-[18px] sm:text-[20px] font-bold text-white leading-tight truncate">
                      {title}
                    </h1>
                    <button
                      type="button"
                      onClick={handleOpenVideoChannel}
                      disabled={!onOpenChannel}
                      className={`mt-0.5 text-[13px] text-white/75 truncate max-w-full block ${
                        onOpenChannel ? 'hover:text-white cursor-pointer text-left' : ''
                      }`}
                    >
                      {channelTitle}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onOpenPlaylistModal}
                    aria-label="Añadir a lista de reproducción"
                    title="Añadir a lista"
                    className="flex h-11 w-11 items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform"
                  >
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-colors ${
                        isFavorite
                          ? 'bg-[#1ED760] border-[#1ED760] text-[#121212]'
                          : 'border-white/85 text-white hover:border-white'
                      }`}
                    >
                      {isFavorite ? (
                        <Check className="h-4 w-4 stroke-[3]" />
                      ) : (
                        <Plus className="h-4 w-4 stroke-[2.5]" />
                      )}
                    </span>
                  </button>
                </div>

                {/* Barra de progreso + tiempos */}
                <div className="space-y-0.5 pt-0.5">
                  <div className="relative w-full h-6 flex items-center">
                    <div className="w-full h-[3.5px] rounded-full bg-white/25 overflow-hidden">
                      <div
                        className="h-full bg-white transition-[width] duration-150"
                        style={{ width: `${progressPercent}%` }}
                      />
                    </div>
                    <div
                      className="pointer-events-none absolute h-3 w-3 -ml-1.5 rounded-full bg-white shadow"
                      style={{ left: `${progressPercent}%` }}
                    />
                    <input
                      type="range"
                      min={0}
                      max={effectiveDurationSec > 0 ? effectiveDurationSec : 100}
                      step={1}
                      value={
                        effectiveDurationSec > 0 ? Math.min(effectiveDurationSec, displayTimeSec) : 0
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
                        seekPlaybackTo(val);
                        setIsScrubbing(false);
                      }}
                      onTouchEnd={(e) => {
                        const val = Number((e.target as HTMLInputElement).value);
                        seekPlaybackTo(val);
                        setIsScrubbing(false);
                      }}
                      aria-label="Posición del video"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-white/70">
                    <span>{formatTimeMMSS(displayTimeSec)}</span>
                    <span>{formatTimeMMSS(effectiveDurationSec)}</span>
                  </div>
                </div>
              </div>

              {/* Bloque central equilibrado: Controles de reproducción + fila de Paletas */}
              <div className="flex-1 flex flex-col justify-evenly py-2 min-h-[128px]">
                {/* Controles centrales de transporte */}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={handleToggleShuffle}
                    aria-label="Modo aleatorio"
                    title="Al azar"
                    className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                  >
                    <Shuffle
                      className={`h-5 w-5 ${isShuffled ? 'text-[#1ED760]' : 'text-white/80'}`}
                    />
                    {isShuffled && (
                      <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[#1ED760]" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handlePrevTrack}
                    aria-label="Anterior"
                    title="Anterior"
                    className="flex h-[52px] w-[52px] items-center justify-center rounded-full text-white hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                  >
                    <SkipBack className="h-8 w-8 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={handleTogglePlayPause}
                    aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
                    title={isPlaying ? 'Pausar' : 'Reproducir'}
                    className="flex h-[70px] w-[70px] items-center justify-center rounded-full bg-white text-[#121212] shadow-xl hover:scale-[1.03] active:scale-95 transition-transform cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="h-8 w-8 fill-current" />
                    ) : (
                      <Play className="h-8 w-8 fill-current ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleNextTrack}
                    disabled={displayQueue.length <= 1}
                    aria-label="Siguiente"
                    title="Siguiente"
                    className="flex h-[52px] w-[52px] items-center justify-center rounded-full text-white hover:bg-white/10 disabled:opacity-40 active:scale-95 transition-all cursor-pointer"
                  >
                    <SkipForward className="h-8 w-8 fill-current" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsTimerOpen(true)}
                    aria-label="Temporizador de apagado"
                    title="Temporizador"
                    className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                  >
                    <Timer className={`h-5 w-5 ${sleepActive ? 'text-[#1ED760]' : 'text-white/85'}`} />
                    {sleepRemainingText && (
                      <span className="absolute -bottom-0.5 rounded bg-black/75 px-1 text-[9px] font-mono font-bold text-[#1ED760]">
                        {sleepRemainingText}
                      </span>
                    )}
                    {!sleepRemainingText && sleepAtEndOfTrack && (
                      <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[#1ED760]" />
                    )}
                  </button>
                </div>

                {/* Fila inferior de utilidades: Paletas (izquierda) | Solo Audio + Compartir + Cola (derecha) */}
                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setIsPaletteOpen(true)}
                    aria-label="Cambiar paleta de colores"
                    title="Cambiar paleta de colores"
                    className="flex h-11 items-center gap-2 rounded-full px-3.5 -ml-2 bg-white/10 hover:bg-white/20 text-white active:scale-95 transition-all cursor-pointer"
                  >
                    <Palette className="h-4.5 w-4.5" />
                    <span
                      className="h-3 w-3 rounded-full border border-white/70 shadow-xs"
                      style={{ backgroundColor: activePalette.swatchHex }}
                    />
                    <span className="text-[11px] font-semibold">Paletas</span>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handleToggleAudioOnly()}
                      aria-label={isAudioOnlyMode ? 'Cambiar a modo video' : 'Activar solo audio'}
                      aria-pressed={isAudioOnlyMode}
                      title={isAudioOnlyMode ? 'Solo Audio activo' : 'Solo Audio'}
                      className="relative flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                    >
                      <Music
                        className={`h-5 w-5 ${
                          isAudioOnlyMode ? 'text-[#1ED760]' : 'text-white'
                        }`}
                      />
                      {isAudioOnlyMode && (
                        <span className="absolute bottom-1.5 h-1 w-1 rounded-full bg-[#1ED760]" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={onCopyVideoLink}
                      aria-label="Compartir o copiar enlace"
                      title="Copiar enlace"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-white/90 hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                    >
                      {copiedVideoLink ? (
                        <Check className="h-5 w-5 text-[#1ED760]" />
                      ) : (
                        <Share2 className="h-5 w-5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsQueueOpen(true)}
                      aria-label="Abrir cola de reproducción"
                      title="Cola de reproducción"
                      className="flex h-11 w-11 items-center justify-center rounded-full text-white/90 hover:bg-white/10 active:scale-95 transition-all cursor-pointer"
                    >
                      <ListMusic className="h-5 w-5" />
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* 4. Tarjeta inferior plegable: "Vista previa de la letra" */}
            <div className="px-3.5 pb-3 pt-1 shrink-0">
              {isLyricsPreviewCollapsed ? (
                <div className="flex justify-center pt-1 pb-1">
                  <button
                    type="button"
                    onClick={() => setIsLyricsPreviewCollapsed(false)}
                    style={{ backgroundColor: activePalette.lyricsBg }}
                    aria-label="Mostrar vista previa de la letra"
                    title="Mostrar vista previa de la letra"
                    className="inline-flex items-center justify-center gap-1.5 rounded-full border border-white/20 px-5 py-2 text-xs font-bold text-white shadow-xl hover:brightness-110 active:scale-95 transition-all cursor-pointer min-h-[40px]"
                  >
                    <ChevronUp className="h-4.5 w-4.5" />
                    <span>Letra</span>
                  </button>
                </div>
              ) : (
                <div
                  onClick={() => setIsLyricsOpen(true)}
                  style={{ backgroundColor: activePalette.lyricsBg }}
                  className="rounded-2xl px-4 pt-2.5 pb-3 shadow-xl border border-white/10 cursor-pointer active:brightness-105 transition-all"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsLyricsPreviewCollapsed(true);
                        }}
                        aria-label="Ocultar vista previa de la letra"
                        title="Ocultar letra"
                        className="flex h-9 w-9 -ml-1.5 items-center justify-center rounded-full bg-black/25 hover:bg-black/45 text-white cursor-pointer shrink-0"
                      >
                        <ChevronDown className="h-4.5 w-4.5" />
                      </button>
                      <span className="text-[13.5px] font-bold text-white truncate">
                        Vista previa de la letra
                      </span>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => void handleToggleTranslateLyrics()}
                        disabled={segments.length === 0 || isTranslating}
                        aria-label="Traducir letra a español"
                        title={isTranslatedToEs ? 'Ver idioma original' : 'Traducir a español'}
                        className={`flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
                          isTranslatedToEs
                            ? 'bg-white text-[#121212]'
                            : 'bg-black/25 hover:bg-black/40 text-white'
                        }`}
                      >
                        {isTranslating ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Languages className="h-4 w-4" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setIsLyricsOpen(true)}
                        aria-label="Ampliar letra"
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-black/25 hover:bg-black/40 text-white cursor-pointer"
                      >
                        <Maximize2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {isLoadingTranscript ? (
                    <p className="text-[13px] font-semibold text-white/75 line-clamp-2">
                      Extrayendo transcripción en el idioma original...
                    </p>
                  ) : previewIndices.length > 0 ? (
                    <div className="space-y-0.5 max-h-[48px] overflow-hidden">
                      {previewIndices.slice(0, 2).map((segIdx, offset) => (
                        <p
                          key={`${segments[segIdx]?.start}-${segIdx}`}
                          style={offset === 0 ? { color: activeLyricColor } : undefined}
                          className={`text-[13.5px] font-bold leading-snug truncate ${
                            offset === 0 ? '' : 'text-white/65'
                          }`}
                        >
                          {getSegmentText(segIdx)}
                        </p>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[12.5px] font-medium text-white/70">
                      {hasNoCaptions
                        ? 'Este video no tiene subtítulos disponibles.'
                        : 'Toca aquí para ver las opciones de letra.'}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Avisos flotantes breves de favorito / lista / copiar */}
          {(favoriteToast || playlistToast) && (
            <div className="pointer-events-none fixed top-16 inset-x-4 z-50 flex flex-col items-center gap-1.5">
              {favoriteToast && (
                <div className="rounded-full bg-black/85 border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg flex items-center gap-1.5 backdrop-blur-md">
                  <Star className="h-3.5 w-3.5 fill-current text-amber-400" />
                  <span>{favoriteToast}</span>
                </div>
              )}
              {playlistToast && (
                <div className="rounded-full bg-black/85 border border-white/15 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg flex items-center gap-1.5 backdrop-blur-md">
                  <Check className="h-3.5 w-3.5 text-[#1ED760]" />
                  <span>{playlistToast}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          CAPA B2: MINI REPRODUCTOR INFERIOR ESTILO SPOTIFY (DENTRO DE LA APP)
         ===================================================================== */}
      {!isFullscreenView && isMinimized && (
        <div
          style={{
            ...miniSwipeStyle,
            backgroundColor: activePalette.miniBg,
          }}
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
          className="relative z-20 mx-2 mb-2 h-[64px] rounded-xl pointer-events-auto border border-white/12 shadow-[0_10px_30px_rgba(0,0,0,0.45)] flex items-center pl-[94px] pr-1.5 text-white select-none touch-pan-y overflow-hidden"
        >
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
            <p className="text-[13px] font-bold text-white truncate">{title}</p>
            <p className="text-[11px] text-white/75 truncate">{channelTitle}</p>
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
              className="flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 cursor-pointer"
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
              className="flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/10 disabled:opacity-40 cursor-pointer"
            >
              <SkipForward className="h-5 w-5 fill-current" />
            </button>

            <button
              type="button"
              onClick={handleCloseMiniPlayer}
              aria-label="Cerrar reproductor"
              className="flex h-10 w-10 items-center justify-center rounded-full text-white/75 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="h-4.5 w-4.5" />
            </button>
          </div>

          {/* Barra de progreso fina en la base de la mini barra */}
          <div className="absolute bottom-0 left-2 right-2 h-[2.5px] rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full bg-white transition-[width] duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* =====================================================================
          SHEET 1: SELECTOR DE COLOR DE LETRA (10) Y PALETAS DEL TEMA (6)
         ===================================================================== */}
      {!isMinimized && !isFullscreenView && isPaletteOpen && (
        <div
          onClick={() => setIsPaletteOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[76dvh] overflow-y-auto rounded-t-3xl bg-[#181818] border-t border-white/15 p-5 pb-8 text-white shadow-2xl space-y-5"
          >
            <div className="w-10 h-1.5 rounded-full bg-white/25 mx-auto" />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Palette className="h-5 w-5 text-white" />
                <div>
                  <h2 className="text-base font-bold text-white">Paletas</h2>
                  <p className="text-[11px] text-white/65">
                    Personaliza el color de la letra y del tema
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPaletteOpen(false)}
                aria-label="Cerrar selector de paletas"
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            {/* Sección superior: Paleta de colores de la letra (2 filas de 5 circulitos = 10 colores) */}
            <div className="space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-white/80">
                Paleta de colores de la letra
              </p>
              <div className="grid grid-cols-5 gap-3.5 justify-items-center py-1">
                {LYRIC_TEXT_COLORS.map((colorOpt) => {
                  const selected = colorOpt.hex === activeLyricColor;
                  return (
                    <button
                      key={colorOpt.id}
                      type="button"
                      onClick={() => setLyricColorHex(colorOpt.hex)}
                      aria-label={`Color de letra ${colorOpt.label}`}
                      title={colorOpt.label}
                      style={{ backgroundColor: colorOpt.hex }}
                      className={`flex h-11 w-11 items-center justify-center rounded-full border transition-all cursor-pointer active:scale-95 ${
                        selected
                          ? 'border-white ring-2 ring-white ring-offset-2 ring-offset-[#181818] scale-105 shadow-lg'
                          : 'border-white/25 hover:scale-105'
                      }`}
                    >
                      {selected && (
                        <Check
                          className={`h-5 w-5 stroke-[3] ${
                            colorOpt.darkCheck ? 'text-[#121212]' : 'text-white'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sección inferior: Paleta de colores del tema (6 paletas existentes) */}
            <div className="space-y-2.5 pt-1 border-t border-white/10">
              <p className="text-xs font-bold uppercase tracking-wider text-white/80 pt-2">
                Paleta de colores del tema
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {SPOTIFY_PALETTES.map((pal) => {
                  const selected = pal.id === activePalette.id;
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      onClick={() => {
                        setPaletteId(pal.id);
                        setIsPaletteOpen(false);
                      }}
                      className={`flex items-center gap-3 rounded-2xl p-3 text-left border transition-all cursor-pointer min-h-[60px] ${
                        selected
                          ? 'border-white bg-white/15 ring-1 ring-white/40'
                          : 'border-white/10 bg-white/5 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="h-9 w-9 rounded-xl border border-white/25 shrink-0 shadow-md flex items-center justify-center"
                        style={{ background: pal.gradient }}
                      >
                        {selected && <Check className="h-4 w-4 text-white stroke-[3]" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-white truncate">{pal.name}</p>
                        <p className="text-[10px] text-white/65 truncate">{pal.subtitle}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SHEET 2: LETRA SINCRONIZADA EXPANDIDA (TAP PARA SALTAR EN EL VIDEO)
         ===================================================================== */}
      {!isMinimized && !isFullscreenView && isLyricsOpen && (
        <div
          style={{ backgroundColor: activePalette.lyricsBg }}
          className="fixed inset-x-0 top-14 bottom-0 z-50 flex flex-col text-white animate-in slide-in-from-bottom-4 duration-200"
        >
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/15 shrink-0">
            <button
              type="button"
              onClick={() => setIsLyricsOpen(false)}
              aria-label="Cerrar letra"
              className="flex h-11 w-11 items-center justify-center rounded-full bg-black/20 hover:bg-black/35 text-white cursor-pointer"
            >
              <ChevronDown className="h-5 w-5" />
            </button>

            <div className="min-w-0 flex-1 text-center">
              <p className="text-xs font-bold text-white truncate">{title}</p>
              <p className="text-[11px] text-white/75 truncate">{channelTitle}</p>
            </div>

            <button
              type="button"
              onClick={() => void handleToggleTranslateLyrics()}
              disabled={segments.length === 0 || isTranslating}
              aria-label="Traducir letra"
              className={`flex h-10 px-3 items-center gap-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 ${
                isTranslatedToEs
                  ? 'bg-white text-[#121212]'
                  : 'bg-black/25 hover:bg-black/40 text-white'
              }`}
            >
              {isTranslating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Languages className="h-3.5 w-3.5" />
              )}
              <span>{isTranslatedToEs ? 'ES' : 'Traducir'}</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto px-5 py-5 space-y-4">
            {isLoadingTranscript ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3 text-white/80">
                <Loader2 className="h-6 w-6 animate-spin" />
                <p className="text-sm font-medium">Cargando transcripción...</p>
              </div>
            ) : segments.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center space-y-2">
                <p className="text-base font-bold text-white">
                  No hay transcripción disponible
                </p>
                <p className="text-xs text-white/75 max-w-xs">
                  Este video no cuenta con subtítulos en YouTube para sincronizar la letra.
                </p>
              </div>
            ) : (
              segments.map((seg, idx) => {
                const isActive = idx === activeSegmentIndex;
                const isPast = idx < activeSegmentIndex;
                return (
                  <button
                    key={`${seg.start}-${idx}`}
                    ref={isActive ? activeLyricRowRef : null}
                    type="button"
                    onClick={() => {
                      seekPlaybackTo(seg.start, true);
                    }}
                    style={isActive ? { color: activeLyricColor } : undefined}
                    className={`w-full text-left rounded-xl px-2 py-1.5 transition-all cursor-pointer block ${
                      isActive
                        ? 'text-[20px] font-extrabold leading-snug bg-black/15'
                        : isPast
                        ? 'text-white/55 text-[18px] font-bold leading-snug hover:text-white/85'
                        : 'text-white/80 text-[18px] font-bold leading-snug hover:text-white'
                    }`}
                  >
                    <span className="block text-[10px] font-mono tabular-nums text-white/50 mb-0.5">
                      {formatTimeMMSS(seg.start)}
                    </span>
                    {getSegmentText(idx)}
                  </button>
                );
              })
            )}
          </div>

          {/* Mini barra de control dentro de la vista de letra */}
          <div className="border-t border-white/15 bg-black/25 px-5 py-3 flex items-center justify-between gap-4 shrink-0">
            <span className="text-xs font-mono tabular-nums text-white/80">
              {formatTimeMMSS(displayTimeSec)} / {formatTimeMMSS(effectiveDurationSec)}
            </span>
            <button
              type="button"
              onClick={handleTogglePlayPause}
              aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#121212] shadow-lg cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-5 w-5 fill-current" />
              ) : (
                <Play className="h-5 w-5 fill-current ml-0.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          SHEET 3: COLA DE REPRODUCCIÓN (HASTA 25 VIDEOS RELACIONADOS / LISTA)
         ===================================================================== */}
      {!isMinimized && !isFullscreenView && isQueueOpen && (
        <div
          onClick={() => setIsQueueOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[78dvh] rounded-t-3xl bg-[#181818] border-t border-white/15 text-white shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="pt-3 px-5 pb-3 border-b border-white/10 shrink-0 space-y-2">
              <div className="w-10 h-1.5 rounded-full bg-white/25 mx-auto" />
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-white">Cola de reproducción</h2>
                  <p className="text-[11px] text-white/65">
                    {currentQueueIndex + 1} de {displayQueue.length} ·{' '}
                    {isShuffled ? 'Modo aleatorio activo' : 'Orden continuo'}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleToggleShuffle}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      isShuffled
                        ? 'bg-[#1ED760] text-[#121212]'
                        : 'bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    <span>Al azar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsQueueOpen(false)}
                    aria-label="Cerrar cola"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                  >
                    <X className="h-4.5 w-4.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1">
              {isLoadingRelated && displayQueue.length <= 1 ? (
                <div className="flex items-center justify-center py-12 gap-2 text-xs text-white/70">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Cargando recomendaciones...</span>
                </div>
              ) : (
                displayQueue.map((item, idx) => {
                  const isCurrent = item.id === video.id;
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        selectQueueVideo(item);
                        setIsQueueOpen(false);
                      }}
                      className={`w-full flex items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors cursor-pointer min-h-[58px] ${
                        isCurrent ? 'bg-white/15' : 'hover:bg-white/8'
                      }`}
                    >
                      <div className="relative w-14 h-10 rounded-md overflow-hidden bg-black shrink-0">
                        <img
                          src={item.thumbnailUrl || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                        {isCurrent && (
                          <span className="absolute inset-0 bg-black/50 flex items-center justify-center">
                            <Play className="h-4 w-4 text-[#1ED760] fill-current" />
                          </span>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-bold truncate ${
                            isCurrent ? 'text-[#1ED760]' : 'text-white'
                          }`}
                        >
                          {item.title}
                        </p>
                        <p className="text-[11px] text-white/65 truncate">{item.channelTitle}</p>
                      </div>
                      {item.durationText && item.durationText !== '0:00' && (
                        <span className="text-[10px] font-mono tabular-nums text-white/60 shrink-0">
                          {item.durationText}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          SHEET 4: TEMPORIZADOR DE APAGADO (SLEEP TIMER)
         ===================================================================== */}
      {!isMinimized && !isFullscreenView && isTimerOpen && (
        <div
          onClick={() => setIsTimerOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl bg-[#181818] border-t border-white/15 p-5 pb-8 text-white shadow-2xl space-y-2"
          >
            <div className="w-10 h-1.5 rounded-full bg-white/25 mx-auto mb-2" />
            <h2 className="text-base font-bold text-white px-2 pb-1">
              Temporizador de reproducción
            </h2>
            {(
              [
                { key: 'off', label: 'Desactivado', minutes: 0, endOfTrack: false },
                { key: '15', label: '15 minutos', minutes: 15, endOfTrack: false },
                { key: '30', label: '30 minutos', minutes: 30, endOfTrack: false },
                { key: '45', label: '45 minutos', minutes: 45, endOfTrack: false },
                { key: '60', label: '60 minutos', minutes: 60, endOfTrack: false },
                { key: 'end', label: 'Al finalizar este video', minutes: 0, endOfTrack: true },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setSelectedSleepKey(opt.key);
                  if (opt.endOfTrack) {
                    setSleepTimerEndsAt(null);
                    setSleepAtEndOfTrack(true);
                  } else if (opt.minutes > 0) {
                    setSleepAtEndOfTrack(false);
                    setSleepTimerEndsAt(Date.now() + opt.minutes * 60 * 1000);
                  } else {
                    setSleepAtEndOfTrack(false);
                    setSleepTimerEndsAt(null);
                  }
                  setIsTimerOpen(false);
                }}
                className="w-full flex items-center justify-between rounded-xl px-3.5 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
              >
                <span>{opt.label}</span>
                {selectedSleepKey === opt.key && (
                  <Check className="h-4 w-4 text-[#1ED760]" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          SHEET 5: MENÚ DE OPCIONES (⋮ CABECERA)
         ===================================================================== */}
      {!isMinimized && !isFullscreenView && isHeaderMenuOpen && (
        <div
          onClick={() => setIsHeaderMenuOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-xs animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-t-3xl bg-[#181818] border-t border-white/15 p-4 pb-8 text-white shadow-2xl space-y-1.5"
          >
            <div className="w-10 h-1.5 rounded-full bg-white/25 mx-auto mb-2" />
            <div className="px-3 pb-2 border-b border-white/10">
              <p className="text-xs font-bold text-white truncate">{title}</p>
              <p className="text-[11px] text-white/65 truncate">{channelTitle}</p>
            </div>

            <button
              type="button"
              onClick={() => {
                setIsHeaderMenuOpen(false);
                setIsPaletteOpen(true);
              }}
              className="w-full flex items-center justify-between rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
            >
              <span className="flex items-center gap-3">
                <Palette className="h-4.5 w-4.5" />
                <span>Paleta de colores</span>
              </span>
              <span className="text-xs text-white/65">{activePalette.name}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsHeaderMenuOpen(false);
                void enterFullscreen();
              }}
              className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
            >
              <Maximize className="h-4.5 w-4.5" />
              <span>Pantalla completa</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIsHeaderMenuOpen(false);
                setMinimizedState(true);
              }}
              className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
            >
              <ChevronDown className="h-4.5 w-4.5" />
              <span>Minimizar al reproductor inferior</span>
            </button>

            <button
              type="button"
              disabled={isSavingFavorite}
              onClick={() => {
                setIsHeaderMenuOpen(false);
                onToggleFavorite();
              }}
              className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 disabled:opacity-50 cursor-pointer min-h-[46px]"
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
              className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
            >
              <ListPlus className="h-4.5 w-4.5" />
              <span>Añadir a lista de reproducción</span>
            </button>

            {onOpenChannel && (
              <button
                type="button"
                onClick={() => {
                  setIsHeaderMenuOpen(false);
                  handleOpenVideoChannel();
                }}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
              >
                <User className="h-4.5 w-4.5" />
                <span>Ver canal</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onCopyVideoLink();
                setIsHeaderMenuOpen(false);
              }}
              className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium text-white hover:bg-white/10 cursor-pointer min-h-[46px]"
            >
              <Copy className="h-4.5 w-4.5" />
              <span>{copiedVideoLink ? '¡Enlace copiado!' : 'Copiar enlace del video'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
