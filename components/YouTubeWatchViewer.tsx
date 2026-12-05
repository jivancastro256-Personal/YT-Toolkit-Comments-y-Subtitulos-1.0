'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Eye,
  User,
  Tag,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Download,
  ThumbsUp,
  Loader2,
  FileText,
  FileSpreadsheet,
  FileCode,
  CheckSquare,
  Square,
  CornerDownRight,
  ExternalLink,
  Star,
  ListPlus,
  ListMusic,
  Plus,
  CheckCircle2,
  X,
  Sparkles,
  AlertTriangle,
  Cpu,
  Radio,
  Play,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  ArrowUp,
  ArrowDown,
  GripVertical,
  MoreVertical,
  RefreshCw,
  Pin,
  Lock,
  Unlock,
} from 'lucide-react';
import {
  YouTubeSearchResultItem,
  YouTubeCommentItem,
  VideoCommentsData,
  YouTubeVideoMetadata,
  UserPlaylist,
  PlaylistItem,
  WatchPlaylistContext,
  PauAnalysisResult,
  PauCommentsLimit,
  PromptExecutionRecord,
} from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import { PauDetectorModal } from './PauDetectorModal';
import { PauContinuousView } from './PauContinuousView';
import { LiveChatDownloader } from './LiveChatDownloader';
import { AVAILABLE_GEMINI_MODELS, AvailableGeminiModelId } from '@/lib/pau-prompt';
import {
  INITIAL_DEFAULT_PROMPTS,
  StoredPrompt,
  fetchActivePauPromptIdFromSupabase,
  syncPromptLibraryWithSupabase,
} from '@/lib/prompt-library';
import { useMobilePlayerSkin } from '@/lib/useMobilePlayerSkin';
import { MobileYouTubeWatchSkin } from '@/components/skins/MobileYouTubeWatchSkin';
import { MobileReproductorSkin } from '@/components/skins/MobileReproductorSkin';
import { MobileSpotifySkin } from '@/components/skins/MobileSpotifySkin';
import { ensureYouTubeIframeApi, YTPlayerInstance } from '@/lib/youtube-iframe-api';
import { formatDuration, parseDurationTextToSeconds } from '@/lib/youtube';
import { useMediaSessionMetadata } from '@/lib/useMediaSessionMetadata';
import { FormattedYouTubeText } from '@/components/FormattedYouTubeText';
import { extractChaptersFromDescription } from '@/lib/youtube-text';
import { useNativeAndroidPlaybackSync } from '@/lib/useNativeAndroidPlaybackSync';
import { DefaultMobileBottomFabs, DefaultMobilePipOverlay } from './DefaultMobileWatchControls';
import { FloatingPipRect, clampPipRect, getDefaultPipRect } from '@/lib/floating-pip';
import { setNativeAndroidFullscreen } from '@/lib/native-android';
import { useSupabaseSettingBoolean } from '@/lib/useSupabaseSettings';

interface YouTubeWatchViewerProps {
  video: YouTubeSearchResultItem;
  onBackToResults: () => void;
  onGoHome?: () => void;
  apiKey?: string;
  onOpenChannel?: (channelQuery: string) => void;
  onFavoriteChanged?: () => void;
  onNavigateToSearch?: (searchTerm?: string) => void;
  playlistContext?: WatchPlaylistContext | null;
  isMinimized?: boolean;
  onMinimizedChange?: (minimized: boolean) => void;
  onClosePlayer?: () => void;
}

function playlistItemToSearchResult(item: PlaylistItem): YouTubeSearchResultItem {
  return {
    id: item.id,
    title: item.title,
    description: '',
    channelTitle: item.channelTitle || 'YouTube',
    publishedAt: 'Reciente',
    thumbnailUrl: item.thumbnailUrl || `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`,
    itemType: 'video',
    durationText: item.durationText,
  };
}

// Función auxiliar para formatear texto de descripción con enlaces interactivos completos y capítulos clicables
function renderFormattedDescription(
  text: string,
  onSeekToTime?: (seconds: number) => void,
  compactMobile = false
) {
  if (!text) return 'Sin descripción detallada disponible para este video.';

  const lines = text.split('\n');
  const chapters = extractChaptersFromDescription(text);

  return (
    <div
      className={`space-y-3 font-sans leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] select-text ${
        compactMobile ? 'text-[13px]' : 'text-[14px]'
      }`}
    >
      {chapters.length > 0 && onSeekToTime && (
        <div className="rounded-lg border border-black/[0.08] dark:border-white/10 bg-white/80 dark:bg-[#1F1F1F] p-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <span
              className={`inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA] ${
                compactMobile ? 'text-[10px]' : 'text-[11px]'
              }`}
            >
              <Clock className="h-3 w-3 text-[#065FD4] dark:text-[#3EA6FF]" />
              <span>Capítulos ({chapters.length})</span>
            </span>
            <span
              className={`text-[#606060] dark:text-[#888888] ${
                compactMobile ? 'text-[9px]' : 'text-[10px]'
              }`}
            >
              Toca un minuto para saltar
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-56 overflow-y-auto pr-0.5">
            {chapters.map((chapter) => (
              <button
                key={`${chapter.seconds}-${chapter.timeText}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSeekToTime(chapter.seconds);
                }}
                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-[#F2F2F2] dark:hover:bg-[#2C2C2C] transition-colors cursor-pointer group ${
                  compactMobile ? 'text-[11px]' : 'text-xs'
                }`}
                title={`Ir a ${chapter.timeText} - ${chapter.title}`}
              >
                <span
                  className={`shrink-0 rounded bg-[#DEF1FF] dark:bg-[#263850] px-1.5 py-0.5 font-mono font-semibold text-[#065FD4] dark:text-[#3EA6FF] group-hover:underline ${
                    compactMobile ? 'text-[10px]' : 'text-[11px]'
                  }`}
                >
                  {chapter.timeText}
                </span>
                <span className="truncate text-[#0F0F0F] dark:text-[#F1F1F1] font-medium">
                  {chapter.title}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        {lines.map((line, lineIdx) => {
          if (!line.trim()) {
            return <div key={lineIdx} className="h-2" />;
          }

          return (
            <p key={lineIdx} className="break-words">
              <FormattedYouTubeText
                text={line}
                detectTimestamps
                onTimestampClick={onSeekToTime}
                showExternalIcon
                linkClassName="text-[#065FD4] dark:text-[#3EA6FF] font-normal hover:underline break-all mx-0.5 cursor-pointer"
              />
            </p>
          );
        })}
      </div>
    </div>
  );
}

export function YouTubeWatchViewer({
  video,
  onBackToResults,
  onGoHome,
  apiKey,
  onOpenChannel,
  onFavoriteChanged,
  onNavigateToSearch,
  playlistContext = null,
  isMinimized = false,
  onMinimizedChange,
  onClosePlayer,
}: YouTubeWatchViewerProps) {
  const [currentVideo, setCurrentVideo] = useState<YouTubeSearchResultItem>(video);
  const [prevPropVideoId, setPrevPropVideoId] = useState<string>(video.id);
  if (video.id !== prevPropVideoId) {
    setPrevPropVideoId(video.id);
    setCurrentVideo(video);
  }

  // Estado de lista de reproducción activa (si el video se abrió desde una playlist)
  const playlistCtxKey = playlistContext
    ? `${playlistContext.playlist.id}:${playlistContext.initialIndex}`
    : 'none';
  const [prevPlaylistCtxKey, setPrevPlaylistCtxKey] = useState<string>(playlistCtxKey);
  const [activePlaylist, setActivePlaylist] = useState<UserPlaylist | null>(
    playlistContext?.playlist ?? null
  );
  const [playlistIndex, setPlaylistIndex] = useState<number>(
    playlistContext?.initialIndex ?? -1
  );
  const [isPlaylistShuffle, setIsPlaylistShuffle] = useState<boolean>(
    playlistContext?.shuffle ?? false
  );
  const [isPlaylistAutoplay, setIsPlaylistAutoplay] = useState<boolean>(
    playlistContext?.autoplayNext ?? true
  );
  const [isReorderingPlaylist, setIsReorderingPlaylist] = useState(false);
  const [draggedPlaylistIdx, setDraggedPlaylistIdx] = useState<number | null>(null);
  const [dragOverPlaylistIdx, setDragOverPlaylistIdx] = useState<number | null>(null);

  if (playlistCtxKey !== prevPlaylistCtxKey) {
    setPrevPlaylistCtxKey(playlistCtxKey);
    setActivePlaylist(playlistContext?.playlist ?? null);
    setPlaylistIndex(playlistContext?.initialIndex ?? -1);
    setIsPlaylistShuffle(playlistContext?.shuffle ?? false);
    setIsPlaylistAutoplay(playlistContext?.autoplayNext ?? true);
  }

  const {
    activeSkin,
    isMobileViewport,
    isLandscape,
    isYoutubeMobileSkinActive,
    isReproductorMobileSkinActive,
    isSpotifyMobileSkinActive,
  } = useMobilePlayerSkin();
  const isDefaultMobileView =
    isMobileViewport &&
    !isYoutubeMobileSkinActive &&
    !isReproductorMobileSkinActive &&
    !isSpotifyMobileSkinActive;
  const isDefaultMobileMinimized = isDefaultMobileView && isMinimized;
  const isDefaultMobileFullscreen = isDefaultMobileView && isLandscape && !isMinimized;
  const isDefaultMobilePortraitExpanded =
    isDefaultMobileView && !isMinimized && !isLandscape;
  const [defaultMobileFloatingPip] = useSupabaseSettingBoolean(
    'yt_default_mobile_floating_pip',
    true
  );
  const [defaultMobileScreenOffAudio] = useSupabaseSettingBoolean(
    'yt_default_mobile_screen_off_audio',
    true
  );

  // Bloqueo táctil de pantalla completa ("modo bolsillo") solo para vista móvil por defecto
  const [isScreenTouchLocked, setIsScreenTouchLocked] = useState(false);
  const [unlockTapPrompt, setUnlockTapPrompt] = useState(false);
  const [lockedSwitchTop, setLockedSwitchTop] = useState<number | null>(null);
  const lastUnlockTapAtRef = useRef<number>(0);
  const unlockHintTimerRef = useRef<number | null>(null);
  const lockSwitchBtnRef = useRef<HTMLButtonElement | null>(null);

  const [relatedVideos, setRelatedVideos] = useState<YouTubeSearchResultItem[]>([]);
  const [isLoadingRelated, setIsLoadingRelated] = useState<boolean>(false);
  const [hasMoreRelated, setHasMoreRelated] = useState<boolean>(false);
  const [isLoadingMoreRelated, setIsLoadingMoreRelated] = useState<boolean>(false);
  const [autoplayNext, setAutoplayNext] = useState<boolean>(false);
  const currentVideoIdRef = useRef<string>(currentVideo.id);
  const relatedVideosRef = useRef<YouTubeSearchResultItem[]>(relatedVideos);
  const autoplayNextRef = useRef<boolean>(autoplayNext);
  useEffect(() => {
    currentVideoIdRef.current = currentVideo.id;
  }, [currentVideo.id]);
  useEffect(() => {
    relatedVideosRef.current = relatedVideos;
  }, [relatedVideos]);
  useEffect(() => {
    autoplayNextRef.current = autoplayNext;
  }, [autoplayNext]);

  // Índice efectivo del video actual dentro de la lista de reproducción
  const effectivePlaylistIndex = useMemo(() => {
    if (!activePlaylist || activePlaylist.items.length === 0) return -1;
    if (
      playlistIndex >= 0 &&
      playlistIndex < activePlaylist.items.length &&
      activePlaylist.items[playlistIndex]?.id === currentVideo.id
    ) {
      return playlistIndex;
    }
    return activePlaylist.items.findIndex((item) => item.id === currentVideo.id);
  }, [activePlaylist, playlistIndex, currentVideo.id]);

  // Refs para acceso siempre actualizado dentro de YT.Player onStateChange
  const activePlaylistRef = useRef<UserPlaylist | null>(activePlaylist);
  const effectivePlaylistIndexRef = useRef<number>(effectivePlaylistIndex);
  const isPlaylistShuffleRef = useRef<boolean>(isPlaylistShuffle);
  const isPlaylistAutoplayRef = useRef<boolean>(isPlaylistAutoplay);

  useEffect(() => {
    activePlaylistRef.current = activePlaylist;
  }, [activePlaylist]);

  useEffect(() => {
    effectivePlaylistIndexRef.current = effectivePlaylistIndex;
  }, [effectivePlaylistIndex]);

  useEffect(() => {
    isPlaylistShuffleRef.current = isPlaylistShuffle;
  }, [isPlaylistShuffle]);

  useEffect(() => {
    isPlaylistAutoplayRef.current = isPlaylistAutoplay;
  }, [isPlaylistAutoplay]);

  const handleSelectPlaylistIndex = (idx: number) => {
    const pl = activePlaylistRef.current;
    if (!pl || idx < 0 || idx >= pl.items.length) return;
    const item = pl.items[idx];
    if (!item) return;
    setPlaylistIndex(idx);
    setCurrentVideo(playlistItemToSearchResult(item));
  };

  const handlePlaylistNext = () => {
    const pl = activePlaylistRef.current;
    if (!pl || pl.items.length <= 1) return;
    const currIdx = effectivePlaylistIndexRef.current;
    let nextIdx: number;
    if (isPlaylistShuffleRef.current) {
      nextIdx = Math.floor(Math.random() * pl.items.length);
      if (nextIdx === currIdx) {
        nextIdx = (nextIdx + 1) % pl.items.length;
      }
    } else {
      nextIdx = (Math.max(0, currIdx) + 1) % pl.items.length;
    }
    handleSelectPlaylistIndex(nextIdx);
  };

  const handlePlaylistPrev = () => {
    const pl = activePlaylistRef.current;
    if (!pl || pl.items.length <= 1) return;
    const currIdx = effectivePlaylistIndexRef.current;
    const prevIdx = currIdx <= 0 ? pl.items.length - 1 : currIdx - 1;
    handleSelectPlaylistIndex(prevIdx);
  };

  const handlePlaylistEndedNext = (): boolean => {
    const pl = activePlaylistRef.current;
    const currIdx = effectivePlaylistIndexRef.current;
    if (!pl || pl.items.length === 0 || currIdx < 0 || !isPlaylistAutoplayRef.current) {
      return false;
    }
    if (pl.items.length === 1) {
      return true;
    }
    let nextIdx: number;
    if (isPlaylistShuffleRef.current) {
      nextIdx = Math.floor(Math.random() * pl.items.length);
      if (nextIdx === currIdx) {
        nextIdx = (nextIdx + 1) % pl.items.length;
      }
    } else {
      nextIdx = (currIdx + 1) % pl.items.length;
    }
    handleSelectPlaylistIndex(nextIdx);
    return true;
  };

  const handleReorderPlaylistItems = async (fromIndex: number, toIndex: number) => {
    if (!activePlaylist) return;
    const total = activePlaylist.items.length;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= total ||
      toIndex >= total
    ) {
      return;
    }

    const previousItems = activePlaylist.items;
    const nextItems = [...previousItems];
    const [moved] = nextItems.splice(fromIndex, 1);
    nextItems.splice(toIndex, 0, moved);

    setPlaylistIndex((prev) => {
      if (prev === fromIndex) return toIndex;
      if (fromIndex < prev && toIndex >= prev) return prev - 1;
      if (fromIndex > prev && toIndex <= prev) return prev + 1;
      return prev;
    });

    setActivePlaylist((prev) =>
      prev ? { ...prev, items: nextItems, updatedAt: Date.now() } : prev
    );

    setIsReorderingPlaylist(true);
    try {
      await getContentRepository().reorderPlaylistItems(activePlaylist.id, nextItems);
    } catch {
      setActivePlaylist((prev) => (prev ? { ...prev, items: previousItems } : prev));
    } finally {
      setIsReorderingPlaylist(false);
    }
  };

  const [isViewingPauResults, setIsViewingPauResults] = useState(false);

  // Reproductor YT.Player para vista predeterminada (controles 100% nativos de YouTube, soporta playlist continua)
  const desktopPlayerWrapperRef = useRef<HTMLDivElement | null>(null);
  const desktopYtPlayerRef = useRef<YTPlayerInstance | null>(null);
  const desktopLoadedVideoIdRef = useRef<string | null>(null);
  const pendingDesktopSeekRef = useRef<number | null>(null);
  const pendingDefaultPauseTimerRef = useRef<number | null>(null);
  const [desktopYtReady, setDesktopYtReady] = useState(false);
  const [isDefaultPlaying, setIsDefaultPlaying] = useState(true);
  const [relatedFilter, setRelatedFilter] = useState<'all' | 'channel'>('all');
  const [isMobilePauExpanded, setIsMobilePauExpanded] = useState(false);
  const [isMobileCommentsExpanded, setIsMobileCommentsExpanded] = useState(false);
  const [prevMobileWatchVideoId, setPrevMobileWatchVideoId] = useState(currentVideo.id);
  if (currentVideo.id !== prevMobileWatchVideoId) {
    setPrevMobileWatchVideoId(currentVideo.id);
    setIsMobilePauExpanded(false);
    setIsMobileCommentsExpanded(false);
    pendingDesktopSeekRef.current = null;
  }

  const handleSeekToTimestamp = (seconds: number) => {
    const safeSec = Math.max(0, Math.floor(seconds));
    pendingDesktopSeekRef.current = safeSec;
    const player = desktopYtPlayerRef.current;
    if (player && desktopYtReady && typeof player.seekTo === 'function') {
      try {
        player.seekTo(safeSec, true);
        player.playVideo?.();
        setIsDefaultPlaying(true);
        pendingDesktopSeekRef.current = null;
      } catch {
        // se reintentará en onReady si aún está cargando
      }
    }
    if (!isDefaultMobilePortraitExpanded && !isDefaultMobileFullscreen && desktopPlayerWrapperRef.current) {
      const rect = desktopPlayerWrapperRef.current.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        desktopPlayerWrapperRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  };

  const [defaultPipRect, setDefaultPipRect] = useState<FloatingPipRect | null>(null);
  const prevDefaultMinimizedRef = useRef(isDefaultMobileMinimized);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isDefaultMobileMinimized && (!prevDefaultMinimizedRef.current || !defaultPipRect)) {
      setDefaultPipRect(getDefaultPipRect(window.innerWidth, window.innerHeight));
    }
    prevDefaultMinimizedRef.current = isDefaultMobileMinimized;
  }, [isDefaultMobileMinimized, defaultPipRect]);

  useEffect(() => {
    if (!isDefaultMobileMinimized || typeof window === 'undefined') return;
    const handleResize = () => {
      setDefaultPipRect((prev) => {
        if (!prev) return getDefaultPipRect(window.innerWidth, window.innerHeight);
        return clampPipRect(prev.x, prev.y, prev.width, window.innerWidth, window.innerHeight);
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [isDefaultMobileMinimized]);

  useEffect(() => {
    if (!isDefaultMobileView) return;
    void setNativeAndroidFullscreen(isDefaultMobileFullscreen);
    return () => {
      if (isDefaultMobileFullscreen) {
        void setNativeAndroidFullscreen(false);
      }
    };
  }, [isDefaultMobileView, isDefaultMobileFullscreen]);

  const effectiveScreenTouchLocked =
    isScreenTouchLocked &&
    isDefaultMobileView &&
    !isDefaultMobileMinimized &&
    !isViewingPauResults;

  useEffect(() => {
    if (!isScreenTouchLocked) return;
    if (!isDefaultMobileView || isDefaultMobileMinimized || isViewingPauResults) {
      setIsScreenTouchLocked(false);
      setUnlockTapPrompt(false);
      lastUnlockTapAtRef.current = 0;
    }
  }, [isScreenTouchLocked, isDefaultMobileView, isDefaultMobileMinimized, isViewingPauResults]);

  useEffect(() => {
    if (!effectiveScreenTouchLocked || typeof document === 'undefined') return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyTouchAction = document.body.style.touchAction;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    document.body.style.touchAction = 'none';

    const handleResize = () => {
      setLockedSwitchTop((prev) =>
        prev === null ? null : Math.max(16, Math.min(window.innerHeight - 76, prev))
      );
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.touchAction = prevBodyTouchAction;
    };
  }, [effectiveScreenTouchLocked]);

  useEffect(() => {
    return () => {
      if (unlockHintTimerRef.current !== null) {
        window.clearTimeout(unlockHintTimerRef.current);
      }
    };
  }, []);

  const handleActivateScreenTouchLock = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDefaultMobileView || isDefaultMobileMinimized) return;
    const rect = lockSwitchBtnRef.current?.getBoundingClientRect();
    if (rect && typeof window !== 'undefined') {
      const clampedTop = Math.max(16, Math.min(window.innerHeight - 76, Math.round(rect.top)));
      setLockedSwitchTop(clampedTop);
    } else {
      setLockedSwitchTop(null);
    }
    lastUnlockTapAtRef.current = 0;
    setUnlockTapPrompt(false);
    setIsScreenTouchLocked(true);
  };

  const handleUnlockScreenTap = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const now = Date.now();
    if (now - lastUnlockTapAtRef.current <= 1400) {
      if (unlockHintTimerRef.current !== null) {
        window.clearTimeout(unlockHintTimerRef.current);
        unlockHintTimerRef.current = null;
      }
      lastUnlockTapAtRef.current = 0;
      setUnlockTapPrompt(false);
      setIsScreenTouchLocked(false);
      return;
    }
    lastUnlockTapAtRef.current = now;
    setUnlockTapPrompt(true);
    if (unlockHintTimerRef.current !== null) {
      window.clearTimeout(unlockHintTimerRef.current);
    }
    unlockHintTimerRef.current = window.setTimeout(() => {
      unlockHintTimerRef.current = null;
      lastUnlockTapAtRef.current = 0;
      setUnlockTapPrompt(false);
    }, 1400);
  };

  const handlePlaylistEndedNextRef = useRef(handlePlaylistEndedNext);
  handlePlaylistEndedNextRef.current = handlePlaylistEndedNext;

  useEffect(() => {
    if (
      isYoutubeMobileSkinActive ||
      isReproductorMobileSkinActive ||
      isSpotifyMobileSkinActive ||
      isViewingPauResults
    )
      return;
    let active = true;
    const host = desktopPlayerWrapperRef.current;
    if (!host) return;

    ensureYouTubeIframeApi(() => {
      if (!active || !desktopPlayerWrapperRef.current || !window.YT?.Player) return;
      if (desktopYtPlayerRef.current) return;

      desktopPlayerWrapperRef.current.innerHTML = '';
      const mountNode = document.createElement('div');
      mountNode.className = 'w-full h-full';
      desktopPlayerWrapperRef.current.appendChild(mountNode);

      const initialId = desktopLoadedVideoIdRef.current || currentVideoIdRef.current;
      desktopLoadedVideoIdRef.current = initialId;

      desktopYtPlayerRef.current = new window.YT.Player(mountNode, {
        videoId: initialId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          controls: 1,
          fs: 1,
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          enablejsapi: 1,
          cc_load_policy: 0,
        },
        events: {
          onReady: (event) => {
            if (!active) return;
            setDesktopYtReady(true);
            const dur = Math.round(event.target?.getDuration?.() || 0);
            const activeVid = desktopLoadedVideoIdRef.current || currentVideoIdRef.current;
            if (dur > 0 && activeVid) {
              const formatted = formatDuration(dur);
              setFullMetadata((prev) =>
                prev && prev.videoId === activeVid && (!prev.durationSeconds || prev.durationSeconds <= 0)
                  ? { ...prev, duration: prev.duration || formatted, durationSeconds: dur }
                  : prev
              );
              void getContentRepository().updateVideoDuration(activeVid, formatted, dur);
            }
            if (
              desktopLoadedVideoIdRef.current &&
              desktopLoadedVideoIdRef.current !== initialId
            ) {
              desktopYtPlayerRef.current?.loadVideoById?.(desktopLoadedVideoIdRef.current);
            }
            if (pendingDesktopSeekRef.current !== null) {
              const target = pendingDesktopSeekRef.current;
              pendingDesktopSeekRef.current = null;
              try {
                event.target?.seekTo?.(target, true);
                event.target?.playVideo?.();
                setIsDefaultPlaying(true);
              } catch {
                // ignore
              }
            }
          },
          onStateChange: (event) => {
            // YT.PlayerState.ENDED === 0, PLAYING === 1, PAUSED === 2, BUFFERING === 3
            const isHidden =
              typeof document !== 'undefined' && document.visibilityState === 'hidden';
            if (isHidden && (event.data === 1 || event.data === 3)) {
              try {
                event.target?.pauseVideo?.();
              } catch {
                // ignore
              }
              return;
            }
            if (event.data === 1 || event.data === 3) {
              if (pendingDefaultPauseTimerRef.current !== null) {
                window.clearTimeout(pendingDefaultPauseTimerRef.current);
                pendingDefaultPauseTimerRef.current = null;
              }
              setIsDefaultPlaying(true);
            } else if (event.data === 2) {
              const isHiddenOrUnfocused =
                typeof document !== 'undefined' &&
                (document.visibilityState === 'hidden' ||
                  (typeof document.hasFocus === 'function' && !document.hasFocus()));
              if (isHiddenOrUnfocused) {
                if (pendingDefaultPauseTimerRef.current !== null) {
                  window.clearTimeout(pendingDefaultPauseTimerRef.current);
                }
                pendingDefaultPauseTimerRef.current = window.setTimeout(() => {
                  pendingDefaultPauseTimerRef.current = null;
                  if (
                    active &&
                    typeof document !== 'undefined' &&
                    document.visibilityState === 'visible' &&
                    (typeof document.hasFocus !== 'function' || document.hasFocus()) &&
                    desktopYtPlayerRef.current?.getPlayerState?.() === 2
                  ) {
                    setIsDefaultPlaying(false);
                  }
                }, 350);
              } else {
                setIsDefaultPlaying(false);
              }
            } else if (event.data === 0) {
              if (pendingDefaultPauseTimerRef.current !== null) {
                window.clearTimeout(pendingDefaultPauseTimerRef.current);
                pendingDefaultPauseTimerRef.current = null;
              }
              setIsDefaultPlaying(false);
            }
            if (event.data === 0) {
              if (!handlePlaylistEndedNextRef.current() && autoplayNextRef.current) {
                const nextRel = relatedVideosRef.current[0];
                if (nextRel) {
                  setCurrentVideo(nextRel);
                }
              }
            } else if (event.data === 1) {
              const dur = Math.round(event.target?.getDuration?.() || 0);
              const activeVid = currentVideoIdRef.current;
              if (dur > 0 && activeVid) {
                const formatted = formatDuration(dur);
                setFullMetadata((prev) =>
                  prev && prev.videoId === activeVid && (!prev.durationSeconds || prev.durationSeconds <= 0)
                    ? { ...prev, duration: prev.duration || formatted, durationSeconds: dur }
                    : prev
                );
                void getContentRepository().updateVideoDuration(activeVid, formatted, dur);
              }
            }
          },
        },
      });
    });

    return () => {
      active = false;
      if (pendingDefaultPauseTimerRef.current !== null) {
        window.clearTimeout(pendingDefaultPauseTimerRef.current);
        pendingDefaultPauseTimerRef.current = null;
      }
      setDesktopYtReady(false);
      if (desktopYtPlayerRef.current?.destroy) {
        try {
          desktopYtPlayerRef.current.destroy();
        } catch {
          // ignore
        }
      }
      desktopYtPlayerRef.current = null;
      desktopLoadedVideoIdRef.current = null;
    };
  }, [
    isYoutubeMobileSkinActive,
    isReproductorMobileSkinActive,
    isSpotifyMobileSkinActive,
    isViewingPauResults,
  ]);

  const isDefaultPlayerEnabled =
    !isYoutubeMobileSkinActive &&
    !isReproductorMobileSkinActive &&
    !isSpotifyMobileSkinActive &&
    !isViewingPauResults;

  useMediaSessionMetadata({
    enabled: isDefaultPlayerEnabled,
    videoId: currentVideo.id,
    title: currentVideo.title,
    channelTitle: currentVideo.channelTitle || 'Canal de YouTube',
    thumbnailUrl: currentVideo.thumbnailUrl,
    ytPlayerRef: desktopYtPlayerRef,
    isPlaying: isDefaultPlaying,
    onNextTrack: () => {
      if (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) {
        handlePlaylistNext();
      } else if (relatedVideos[0]) {
        setCurrentVideo(relatedVideos[0]);
      }
    },
    onPrevTrack: () => {
      if (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) {
        handlePlaylistPrev();
      } else {
        desktopYtPlayerRef.current?.seekTo?.(0, true);
      }
    },
  });

  useNativeAndroidPlaybackSync({
    enabled: isDefaultPlayerEnabled,
    videoId: currentVideo.id,
    title: currentVideo.title,
    channelTitle: currentVideo.channelTitle || 'Canal de YouTube',
    thumbnailUrl: currentVideo.thumbnailUrl,
    durationSec: parseDurationTextToSeconds(currentVideo.durationText) || 0,
    isPlaying: isDefaultPlaying,
    skinId: 'default',
    floatingOverlayEnabled: isDefaultMobileView && defaultMobileFloatingPip,
    backgroundAudioEnabled: isDefaultMobileView ? defaultMobileScreenOffAudio : true,
    isMobileViewport,
    hasNext: Boolean(
      (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) ||
        relatedVideos.length > 0
    ),
    hasPrev: Boolean(activePlaylistRef.current && activePlaylistRef.current.items.length > 1),
    ytPlayerRef: desktopYtPlayerRef,
    onSyncTimeFromNative: (_sec, playing) => {
      setIsDefaultPlaying(playing);
    },
    onNextTrack: () => {
      if (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) {
        handlePlaylistNext();
      } else if (relatedVideosRef.current[0]) {
        setCurrentVideo(relatedVideosRef.current[0]);
      }
    },
    onPrevTrack: () => {
      if (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) {
        handlePlaylistPrev();
      } else {
        desktopYtPlayerRef.current?.seekTo?.(0, true);
      }
    },
    onClosePlayer: () => {
      if (onClosePlayer) {
        onClosePlayer();
      } else {
        onBackToResults();
      }
    },
    onMaximizePlayer: () => {
      onMinimizedChange?.(false);
    },
  });

  useEffect(() => {
    if (isYoutubeMobileSkinActive || isReproductorMobileSkinActive || isSpotifyMobileSkinActive)
      return;
    if (desktopLoadedVideoIdRef.current === currentVideo.id) return;
    desktopLoadedVideoIdRef.current = currentVideo.id;
    if (desktopYtReady && desktopYtPlayerRef.current?.loadVideoById) {
      const isHidden =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';
      desktopYtPlayerRef.current.loadVideoById(currentVideo.id);
      if (isHidden) {
        try {
          desktopYtPlayerRef.current.pauseVideo?.();
        } catch {
          // ignore
        }
      }
    }
  }, [
    currentVideo.id,
    desktopYtReady,
    isYoutubeMobileSkinActive,
    isReproductorMobileSkinActive,
    isSpotifyMobileSkinActive,
  ]);

  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [copiedTags, setCopiedTags] = useState(false);
  const [copiedVideoLink, setCopiedVideoLink] = useState(false);

  // Ordenamiento de comentarios: Principales (Destacados), Más recientes, Más antiguos
  const [commentsSortBy, setCommentsSortBy] = useState<'top' | 'newest' | 'oldest'>('top');

  const handleCopyVideoLink = async () => {
    try {
      await navigator.clipboard.writeText(`https://www.youtube.com/watch?v=${currentVideo.id}`);
      setCopiedVideoLink(true);
      setTimeout(() => setCopiedVideoLink(false), 2000);
    } catch {
      // ignore
    }
  };

  // Cargar preferencia de autoplay móvil desde Supabase (app_settings) o configuración de skin
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const stored = await getContentRepository().getSetting<boolean>('mobile_autoplay_next');
        if (!mounted) return;
        if (typeof stored === 'boolean') {
          setAutoplayNext(stored);
        } else if (typeof activeSkin?.config?.autoplayDefault === 'boolean') {
          setAutoplayNext(activeSkin.config.autoplayDefault);
        }
      } catch {
        // Silencioso
      }
    })();
    return () => {
      mounted = false;
    };
  }, [activeSkin?.config?.autoplayDefault]);

  const handleToggleAutoplayNext = (next: boolean) => {
    setAutoplayNext(next);
    void getContentRepository().setSetting('mobile_autoplay_next', next);
  };

  // Scroll instantáneo al tope al cargar el visor del video (solo cuando no está minimizado en toda la app)
  useEffect(() => {
    if (isMobileViewport && isMinimized) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentVideo.id, isMobileViewport, isMinimized]);

  // Metadatos profundos (trae la descripción original íntegra y tags completos de YouTube)
  const [fullMetadata, setFullMetadata] = useState<YouTubeVideoMetadata | null>(null);
  const [isLoadingMetadata, setIsLoadingMetadata] = useState(true);

  // Estados de comentarios
  const [comments, setComments] = useState<YouTubeCommentItem[]>([]);
  const [totalCommentsCount, setTotalCommentsCount] = useState<number>(0);
  const [isLoadingComments, setIsLoadingComments] = useState(true);
  const [commentsDisabled, setCommentsDisabled] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [hasMoreComments, setHasMoreComments] = useState(false);
  const [commentsNextCursor, setCommentsNextCursor] = useState<string | null>(null);
  const [isLoadingMoreComments, setIsLoadingMoreComments] = useState(false);
  const [commentsLoadMoreError, setCommentsLoadMoreError] = useState<string | null>(null);
  const [commentsReloadTick, setCommentsReloadTick] = useState(0);
  const [selectedCommentIds, setSelectedCommentIds] = useState<Set<string>>(new Set());
  const [commentsViewMode, setCommentsViewMode] = useState<'normal' | 'live'>('normal');

  const fallbackMetadata: YouTubeVideoMetadata = useMemo(() => {
    return {
      videoId: currentVideo.id,
      title: currentVideo.title,
      channelTitle: currentVideo.channelTitle,
      url: `https://www.youtube.com/watch?v=${currentVideo.id}`,
      description: currentVideo.description || '',
      createdAt: 0,
      thumbnails: {
        hq: { quality: 'hq', label: 'HQ', url: currentVideo.thumbnailUrl, width: 480, height: 360 },
        mq: { quality: 'mq', label: 'MQ', url: currentVideo.thumbnailUrl, width: 320, height: 180 },
        default: { quality: 'default', label: 'Default', url: currentVideo.thumbnailUrl, width: 120, height: 90 },
      },
    };
  }, [currentVideo]);

  // Comentarios ordenados según filtro seleccionado
  const sortedComments = useMemo(() => {
    const list = [...comments];
    if (commentsSortBy === 'newest') {
      return list.sort((a, b) => {
        const timeA = new Date(a.publishedAt || 0).getTime();
        const timeB = new Date(b.publishedAt || 0).getTime();
        if (!isNaN(timeA) && !isNaN(timeB)) return timeB - timeA;
        return 0;
      });
    }
    if (commentsSortBy === 'oldest') {
      return list.sort((a, b) => {
        const timeA = new Date(a.publishedAt || 0).getTime();
        const timeB = new Date(b.publishedAt || 0).getTime();
        if (!isNaN(timeA) && !isNaN(timeB)) return timeA - timeB;
        return 0;
      });
    }
    // 'top': Comentario fijado primero, luego Principales / Destacados por número de 'me gusta'
    return list.sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
        return a.isPinned ? -1 : 1;
      }
      return (b.likeCount || 0) - (a.likeCount || 0);
    });
  }, [comments, commentsSortBy]);

  // Suma de hilos principales + respuestas anidadas y conteo oficial total de YouTube
  const totalWithRepliesLoaded = useMemo(() => {
    return comments.reduce(
      (sum, c) => sum + 1 + Math.max(c.replyCount || 0, c.replies?.length || 0),
      0
    );
  }, [comments]);

  const officialCommentTotal = useMemo(() => {
    const metaCount = parseInt(String(fullMetadata?.commentCount || '0').replace(/[^\d]/g, ''), 10) || 0;
    return Math.max(totalCommentsCount, metaCount, totalWithRepliesLoaded);
  }, [totalCommentsCount, fullMetadata?.commentCount, totalWithRepliesLoaded]);

  // Hilos de respuestas expandidos (set de comment IDs)
  const [expandedReplyThreads, setExpandedReplyThreads] = useState<Set<string>>(new Set());

  // Estado del menú de descarga de comentarios
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const [downloadSuccessMessage, setDownloadSuccessMessage] = useState<string | null>(null);

  // Estados de Favoritos
  const [isFavorite, setIsFavorite] = useState(false);
  const [isSavingFavorite, setIsSavingFavorite] = useState(false);
  const [favoriteToast, setFavoriteToast] = useState<string | null>(null);

  // Estados de Modal para Añadir a Listas de Reproducción
  const [isPlaylistModalOpen, setIsPlaylistModalOpen] = useState(false);
  const [userPlaylists, setUserPlaylists] = useState<UserPlaylist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [isCreatingNewPlaylist, setIsCreatingNewPlaylist] = useState(false);
  const [playlistToast, setPlaylistToast] = useState<string | null>(null);
  const recordedWatchVideoIdRef = useRef<string | null>(null);

  // Estados para el Detector de Problemas Urgentes PAU (IA)
  const [pauLimit, setPauLimit] = useState<PauCommentsLimit>(200);
  const [pauPrompts, setPauPrompts] = useState<StoredPrompt[]>(() =>
    INITIAL_DEFAULT_PROMPTS.filter((p) => p.group === 'Análisis PAU')
  );
  const [activePauPromptId, setActivePauPromptId] = useState<string>('prompt-pau-v2');
  const [selectedPromptId, setSelectedPromptId] = useState<string>('prompt-pau-v2');
  const [isLoadingPauPrompts, setIsLoadingPauPrompts] = useState<boolean>(true);
  const [selectedGeminiModel, setSelectedGeminiModel] = useState<AvailableGeminiModelId>('gemini-4-hydrogen');
  const [isAnalyzingPau, setIsAnalyzingPau] = useState(false);
  const [pauError, setPauError] = useState<string | null>(null);

  // Estados de Confirmación previa y Decisión Post-Análisis
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [previousAnalysisInfo, setPreviousAnalysisInfo] = useState<{ dateText: string } | null>(null);
  const [showPostAnalysisModal, setShowPostAnalysisModal] = useState(false);
  const [pauToastMessage, setPauToastMessage] = useState<string | null>(null);

  const showPauToast = (msg: string) => {
    setPauToastMessage(msg);
    setTimeout(() => setPauToastMessage(null), 3000);
  };

  const handleSelectModel = (modelId: AvailableGeminiModelId) => {
    setSelectedGeminiModel(modelId);
    void getContentRepository().setSetting('pau_preferred_model', modelId);
  };
  const [pauResult, setPauResult] = useState<PauAnalysisResult | null>(null);
  const [isPauModalOpen, setIsPauModalOpen] = useState(false);

  // Sincronizar modelo preferido, prompt activo y análisis PAU desde Supabase
  useEffect(() => {
    let mounted = true;
    const repo = getContentRepository();
    void (async () => {
      try {
        const [storedModel, pauState, syncedPrompts, activeId] = await Promise.all([
          repo.getSetting<AvailableGeminiModelId>('pau_preferred_model'),
          currentVideo.id ? repo.getPauVideoState(currentVideo.id) : Promise.resolve(null),
          syncPromptLibraryWithSupabase(),
          fetchActivePauPromptIdFromSupabase(),
        ]);
        if (!mounted) return;
        const filteredPau = syncedPrompts.filter((p) => p.group === 'Análisis PAU');
        setPauPrompts(
          filteredPau.length > 0
            ? filteredPau
            : INITIAL_DEFAULT_PROMPTS.filter((p) => p.group === 'Análisis PAU')
        );
        setActivePauPromptId(activeId);
        setSelectedPromptId(activeId);
        if (storedModel && AVAILABLE_GEMINI_MODELS.some((m) => m.id === storedModel)) {
          setSelectedGeminiModel(storedModel);
        }
        setPauResult(pauState?.latestAnalysis ?? null);
        setIsViewingPauResults(false);
      } catch {
        // Silencioso
      } finally {
        if (mounted) setIsLoadingPauPrompts(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [currentVideo.id]);

  // Comprobar análisis previo y abrir modal de confirmación
  const handleRequestPauAnalysis = async () => {
    try {
      const repo = getContentRepository();
      const prev = await repo.getPromptOutputsByVideo(currentVideo.id);
      if (prev && prev.length > 0) {
        setPreviousAnalysisInfo({
          dateText: new Date(prev[0].createdAt).toLocaleString('es-ES', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
      } else {
        setPreviousAnalysisInfo(null);
      }
    } catch {
      setPreviousAnalysisInfo(null);
    }
    setIsConfirmModalOpen(true);
  };

  const handleRunPauAnalysis = async () => {
    setIsConfirmModalOpen(false);
    setIsAnalyzingPau(true);
    setPauError(null);

    try {
      let commentsToAnalyze = comments;
      const desiredMax = pauLimit === 'all' ? 10000 : pauLimit;
      const needsMoreComments =
        commentsToAnalyze.length === 0 ||
        (hasMoreComments && commentsToAnalyze.length < desiredMax);

      if (needsMoreComments) {
        const qComments = new URLSearchParams({
          videoId: currentVideo.id,
          max: String(desiredMax),
        });
        if (apiKey) qComments.set('apiKey', apiKey);

        const resComments = await fetch(`/api/youtube/comments?${qComments.toString()}`, {
          cache: 'no-store',
        });
        const dataComments = await resComments.json();
        if (dataComments.comments && dataComments.comments.length > 0) {
          commentsToAnalyze = dataComments.comments;
          if (comments.length === 0) {
            const initialSlice = dataComments.comments.slice(0, 100);
            setComments(initialSlice);
            setHasMoreComments(Boolean(dataComments.hasMore) || dataComments.comments.length > 100);
            setCommentsNextCursor(null);
            setSelectedCommentIds(new Set(initialSlice.map((c: YouTubeCommentItem) => c.id)));
          }
          if (typeof dataComments.totalResults === 'number') {
            setTotalCommentsCount((prev) => Math.max(prev, dataComments.totalResults));
          }
        } else if (commentsToAnalyze.length === 0) {
          throw new Error('No hay comentarios descargados para este video. Asegúrate de cargarlos o verifica que el video tenga comentarios públicos.');
        }
      }

      const repo = getContentRepository();
      const [libraryPrompts, storedPrompt, activeId] = await Promise.all([
        syncPromptLibraryWithSupabase(),
        repo.getSetting<string>('pau_detector_prompt'),
        fetchActivePauPromptIdFromSupabase(),
      ]);
      const currentPrompt =
        libraryPrompts.find((p) => p.id === selectedPromptId) ||
        libraryPrompts.find((p) => p.id === 'prompt-pau-v2') ||
        libraryPrompts[0];

      let customPrompt: string | undefined = currentPrompt?.promptText;
      if (storedPrompt && storedPrompt.trim().length > 50 && selectedPromptId === activeId) {
        customPrompt = storedPrompt;
      }

      const payload = {
        comments: commentsToAnalyze.map((c) => ({
          id: c.id,
          text: c.text,
          authorName: c.authorName,
          likeCount: c.likeCount,
        })),
        customPrompt,
        limit: pauLimit,
        selectedModel: selectedGeminiModel,
        videoTitle: fullMetadata?.title || currentVideo.title,
        videoId: currentVideo.id,
      };

      const res = await fetch('/api/gemini/analyze-comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Ocurrió un error al analizar los comentarios con Gemini.');
      }

      setPauResult(data.data);
      if (currentVideo.id) {
        await repo.savePauVideoState(currentVideo.id, { latestAnalysis: data.data });
      }

      // Guardar el registro en Supabase (Salidas prompt)
      try {
        const record: PromptExecutionRecord = {
          id: `output-${Date.now()}`,
          promptId: currentPrompt?.id || 'prompt-pau-v2',
          promptName: currentPrompt?.title || 'Detector de Problemas Urgentes PAU',
          promptVersion: currentPrompt?.version || 'v2.0',
          videoId: currentVideo.id,
          videoTitle: fullMetadata?.title || currentVideo.title,
          channelTitle: fullMetadata?.channelTitle || currentVideo.channelTitle,
          thumbnailUrl: fullMetadata?.thumbnails?.mq?.url || fullMetadata?.thumbnails?.default?.url || currentVideo.thumbnailUrl || `https://img.youtube.com/vi/${currentVideo.id}/hqdefault.jpg`,
          modelUsed: data.modelUsed || selectedGeminiModel,
          commentsCount: data.data.meta?.comentarios_analizados || commentsToAnalyze.length,
          commentsSelectedQty: pauLimit,
          result: data.data,
          createdAt: Date.now(),
        };
        await repo.savePromptOutput(record);
      } catch (saveErr) {
        console.warn('Error al guardar en historial de Salidas prompt:', saveErr);
      }

      setShowPostAnalysisModal(true);
    } catch (err: any) {
      console.error('Error al analizar PAU:', err);
      setPauError(err.message || 'Error inesperado al conectar con Gemini.');
    } finally {
      setIsAnalyzingPau(false);
    }
  };

  // Cargar estado inicial de favorito
  useEffect(() => {
    let isMounted = true;
    const repo = getContentRepository();
    void repo.isFavoriteVideo(currentVideo.id).then((fav) => {
      if (isMounted) setIsFavorite(fav);
    });
    return () => {
      isMounted = false;
    };
  }, [currentVideo.id]);

  // Manejar alternar favorito
  const handleToggleFavorite = async () => {
    setIsSavingFavorite(true);
    try {
      const repo = getContentRepository();
      const playerDur = Math.round(desktopYtPlayerRef.current?.getDuration?.() || 0);
      const fallbackDurText =
        fullMetadata?.duration ||
        currentVideo.durationText ||
        (playerDur > 0 ? formatDuration(playerDur) : undefined);
      const payloadForFavorite = fullMetadata
        ? {
            ...fullMetadata,
            duration: fallbackDurText,
            durationSeconds:
              fullMetadata.durationSeconds ||
              parseDurationTextToSeconds(fallbackDurText) ||
              playerDur,
          }
        : {
            ...currentVideo,
            durationText: fallbackDurText,
          };
      const newStatus = await repo.saveFavoriteVideo(payloadForFavorite);
      setIsFavorite(newStatus);
      const msg = newStatus ? '¡Video añadido a tus Favoritos!' : 'Video eliminado de Favoritos';
      setFavoriteToast(msg);
      if (onFavoriteChanged) onFavoriteChanged();
      setTimeout(() => setFavoriteToast(null), 3500);
    } catch (err: unknown) {
      setFavoriteToast((err as Error).message || 'No se pudo actualizar Favoritos en Supabase');
      setTimeout(() => setFavoriteToast(null), 4000);
    } finally {
      setIsSavingFavorite(false);
    }
  };

  // Manejar apertura y adición a lista de reproducción
  const handleOpenPlaylistModal = async () => {
    try {
      const repo = getContentRepository();
      const list = await repo.getAllPlaylists();
      setUserPlaylists(list);
      if (list.length > 0) {
        setSelectedPlaylistId(list[0].id);
      }
      setIsPlaylistModalOpen(true);
    } catch (err: unknown) {
      setPlaylistToast((err as Error).message || 'Error al cargar listas desde Supabase');
      setTimeout(() => setPlaylistToast(null), 4000);
    }
  };

  const handleAddToPlaylist = async (playlistId: string, playlistName?: string) => {
    try {
      const repo = getContentRepository();
      const item: PlaylistItem = {
        id: currentVideo.id,
        title: fullMetadata?.title || currentVideo.title,
        channelTitle: fullMetadata?.channelTitle || currentVideo.channelTitle,
        thumbnailUrl:
          currentVideo.thumbnailUrl ||
          fullMetadata?.thumbnails?.hq?.url ||
          `https://i.ytimg.com/vi/${currentVideo.id}/hqdefault.jpg`,
        durationText: currentVideo.durationText || fullMetadata?.duration,
        durationSeconds: fullMetadata?.durationSeconds,
      };
      await repo.addVideoToPlaylist(playlistId, item);
      setUserPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === playlistId && !pl.items.some((i) => i.id === item.id)
            ? { ...pl, items: [...pl.items, item] }
            : pl
        )
      );
      const targetPl = userPlaylists.find((p) => p.id === playlistId);
      setPlaylistToast(`¡Añadido a "${playlistName || targetPl?.name || 'la lista'}"!`);
      setIsPlaylistModalOpen(false);
      setTimeout(() => setPlaylistToast(null), 3500);
    } catch (err: unknown) {
      setPlaylistToast((err as Error).message || 'Error al añadir video a la lista');
      setTimeout(() => setPlaylistToast(null), 4000);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    try {
      const repo = getContentRepository();
      const created = await repo.createPlaylist(newPlaylistName.trim(), 'Lista personalizada');
      setUserPlaylists((prev) => [created, ...prev]);
      await handleAddToPlaylist(created.id, created.name);
      setNewPlaylistName('');
      setIsCreatingNewPlaylist(false);
    } catch (err: unknown) {
      setPlaylistToast((err as Error).message || 'Error al crear la lista en Supabase');
      setTimeout(() => setPlaylistToast(null), 4000);
    }
  };

  // 1. Cargar metadatos completos y registrar automáticamente en Historial (tabla videos en Supabase)
  useEffect(() => {
    let isMounted = true;

    const loadFullMetadataAndRecordHistory = async () => {
      let resolvedMetadata: YouTubeVideoMetadata | null = null;
      try {
        const q = new URLSearchParams({ videoId: currentVideo.id });
        if (apiKey) q.set('apiKey', apiKey);

        const res = await fetch(`/api/youtube/metadata?${q.toString()}`);
        if (res.ok) {
          const data: YouTubeVideoMetadata = await res.json();
          if (isMounted && data) {
            resolvedMetadata = data;
            setFullMetadata(data);
          }
        }
      } catch {
        // Fallback al video de búsqueda
      } finally {
        if (isMounted) setIsLoadingMetadata(false);
      }

      if (!isMounted) return;
      if (recordedWatchVideoIdRef.current === currentVideo.id) return;
      recordedWatchVideoIdRef.current = currentVideo.id;

      try {
        const fallbackThumb =
          currentVideo.thumbnailUrl || `https://img.youtube.com/vi/${currentVideo.id}/hqdefault.jpg`;
        const playerDurationSec = Math.round(desktopYtPlayerRef.current?.getDuration?.() || 0);
        const fallbackDurSec =
          parseDurationTextToSeconds(currentVideo.durationText) || playerDurationSec;
        const resolvedDurationSec =
          (resolvedMetadata?.durationSeconds && resolvedMetadata.durationSeconds > 0
            ? resolvedMetadata.durationSeconds
            : 0) || fallbackDurSec;
        const resolvedDurationText =
          resolvedMetadata?.duration ||
          currentVideo.durationText ||
          (resolvedDurationSec > 0 ? formatDuration(resolvedDurationSec) : undefined);

        const videoToRecord: YouTubeVideoMetadata = resolvedMetadata
          ? {
              ...resolvedMetadata,
              videoId: resolvedMetadata.videoId || currentVideo.id,
              duration: resolvedDurationText,
              durationSeconds: resolvedDurationSec,
              isFavorite: undefined,
              createdAt: Date.now(),
            }
          : {
              videoId: currentVideo.id,
              url: `https://www.youtube.com/watch?v=${currentVideo.id}`,
              title: currentVideo.title || `Video (${currentVideo.id})`,
              description: currentVideo.description || '',
              channelTitle: currentVideo.channelTitle || 'Canal de YouTube',
              channelId: currentVideo.channelId,
              channelUrl: currentVideo.channelUrl,
              publishedAt: currentVideo.publishedAt || 'Reciente',
              duration: resolvedDurationText,
              durationSeconds: resolvedDurationSec,
              viewCount: currentVideo.viewCountText,
              thumbnails: {
                hq: {
                  quality: 'hq',
                  label: 'Alta calidad',
                  url: fallbackThumb,
                  width: 480,
                  height: 360,
                },
                mq: {
                  quality: 'mq',
                  label: 'Media',
                  url: fallbackThumb,
                  width: 320,
                  height: 180,
                },
                default: {
                  quality: 'default',
                  label: 'Estándar',
                  url: fallbackThumb,
                  width: 120,
                  height: 90,
                },
              },
              createdAt: Date.now(),
            };

        await getContentRepository().recordWatchHistory(videoToRecord);
        if (isMounted && onFavoriteChanged) {
          onFavoriteChanged();
        }
      } catch {
        // No bloquear el reproductor si falla el registro en historial
      }
    };

    void loadFullMetadataAndRecordHistory();

    return () => {
      isMounted = false;
    };
  }, [currentVideo, apiKey, onFavoriteChanged]);

  // Reseteo instantáneo durante el render al cambiar de video (patrón oficial de React)
  const [prevVideoIdForComments, setPrevVideoIdForComments] = useState(currentVideo.id);
  if (currentVideo.id !== prevVideoIdForComments) {
    setPrevVideoIdForComments(currentVideo.id);
    setFullMetadata(null);
    setIsLoadingMetadata(true);
    setComments([]);
    setTotalCommentsCount(0);
    setCommentsDisabled(false);
    setCommentsError(null);
    setHasMoreComments(false);
    setCommentsNextCursor(null);
    setIsLoadingMoreComments(false);
    setCommentsLoadMoreError(null);
    setSelectedCommentIds(new Set());
    setIsLoadingComments(true);
    setRelatedVideos([]);
    setHasMoreRelated(false);
    setIsLoadingRelated(true);
    setIsLoadingMoreRelated(false);
    setRelatedFilter('all');
  }

  // 2. Cargar primeros 100 comentarios reales del video garantizando aislamiento por video.id (NUNCA inventar comentarios falsos)
  useEffect(() => {
    let isMounted = true;

    const loadComments = async () => {
      setIsLoadingComments(true);
      setCommentsError(null);
      setCommentsLoadMoreError(null);
      try {
        const q = new URLSearchParams({
          videoId: currentVideo.id,
          limit: '100',
          max: '100',
        });
        if (apiKey) q.set('apiKey', apiKey);

        const res = await fetch(`/api/youtube/comments?${q.toString()}`, { cache: 'no-store' });
        const data: VideoCommentsData & { error?: string } = await res.json();

        if (!isMounted) return;

        if (res.ok) {
          const fetchedComments = (Array.isArray(data.comments) ? data.comments : []).slice(0, 100);
          setComments(fetchedComments);
          setCommentsDisabled(Boolean(data.commentsDisabled));
          setHasMoreComments(Boolean(data.hasMore));
          setCommentsNextCursor(data.nextCursor || null);
          const computedWithReplies = fetchedComments.reduce(
            (sum, c) => sum + 1 + Math.max(c.replyCount || 0, c.replies?.length || 0),
            0
          );
          setTotalCommentsCount(Math.max(data.totalResults || 0, computedWithReplies, fetchedComments.length));
          setSelectedCommentIds(new Set(fetchedComments.map((c) => c.id)));
        } else {
          setComments([]);
          setTotalCommentsCount(0);
          setCommentsDisabled(Boolean(data.commentsDisabled));
          setHasMoreComments(false);
          setCommentsNextCursor(null);
          setCommentsError(data.error || 'No se pudieron cargar los comentarios de este video.');
          setSelectedCommentIds(new Set());
        }
      } catch {
        if (!isMounted) return;
        setComments([]);
        setTotalCommentsCount(0);
        setCommentsDisabled(false);
        setHasMoreComments(false);
        setCommentsNextCursor(null);
        setCommentsError('Error de conexión al consultar los comentarios reales de YouTube.');
        setSelectedCommentIds(new Set());
      } finally {
        if (isMounted) setIsLoadingComments(false);
      }
    };

    void loadComments();

    return () => {
      isMounted = false;
    };
  }, [currentVideo.id, apiKey, commentsReloadTick]);

  const handleLoadMoreComments = async () => {
    if (isLoadingMoreComments || !hasMoreComments) return;
    const targetVideoId = currentVideo.id;
    const currentCommentsCount = comments.length;
    const existingIds = new Set(comments.map((c) => c.id));

    setIsLoadingMoreComments(true);
    setCommentsLoadMoreError(null);

    try {
      const q = new URLSearchParams({
        videoId: targetVideoId,
        limit: '200',
        offset: String(currentCommentsCount),
      });
      if (commentsNextCursor) q.set('cursor', commentsNextCursor);
      if (apiKey) q.set('apiKey', apiKey);

      const res = await fetch(`/api/youtube/comments?${q.toString()}`, { cache: 'no-store' });
      const data: VideoCommentsData & { error?: string } = await res.json();
      if (currentVideoIdRef.current !== targetVideoId) return;

      if (res.ok) {
        const incoming: YouTubeCommentItem[] = Array.isArray(data.comments) ? data.comments : [];
        const uniqueIncoming = incoming.filter((c) => !existingIds.has(c.id));

        if (uniqueIncoming.length > 0) {
          setComments((prev) => {
            const seen = new Set(prev.map((c) => c.id));
            return [...prev, ...uniqueIncoming.filter((c) => !seen.has(c.id))];
          });
          setSelectedCommentIds((prev) => {
            if (prev.size === currentCommentsCount) {
              const next = new Set(prev);
              uniqueIncoming.forEach((c) => next.add(c.id));
              return next;
            }
            return prev;
          });
        }

        if (typeof data.totalResults === 'number') {
          setTotalCommentsCount((prev) => Math.max(prev, data.totalResults));
        }

        const stillHasMore =
          Boolean(data.hasMore) && (uniqueIncoming.length > 0 || Boolean(data.nextCursor));
        setHasMoreComments(stillHasMore);
        setCommentsNextCursor(stillHasMore ? data.nextCursor || null : null);
      } else {
        setCommentsLoadMoreError(data.error || 'No se pudieron cargar más comentarios.');
      }
    } catch {
      if (currentVideoIdRef.current === targetVideoId) {
        setCommentsLoadMoreError('Error de conexión al cargar más comentarios.');
      }
    } finally {
      if (currentVideoIdRef.current === targetVideoId) {
        setIsLoadingMoreComments(false);
      }
    }
  };

  // 3. Cargar videos relacionados reales SIEMPRE (para la columna derecha en escritorio/tablet y para la skin móvil)
  useEffect(() => {
    let isMounted = true;

    const loadRelated = async () => {
      setIsLoadingRelated(true);
      try {
        const q = new URLSearchParams({
          videoId: currentVideo.id,
          q: currentVideo.title || '',
          limit: '25',
        });
        const res = await fetch(`/api/youtube/related?${q.toString()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!isMounted) return;
        const results = Array.isArray(data.results) ? data.results : [];
        setRelatedVideos(results);
        setHasMoreRelated(Boolean(data.hasMore));
      } catch {
        if (isMounted) {
          setRelatedVideos([]);
          setHasMoreRelated(false);
        }
      } finally {
        if (isMounted) setIsLoadingRelated(false);
      }
    };

    void loadRelated();

    return () => {
      isMounted = false;
    };
  }, [currentVideo.id, currentVideo.title]);

  const handleLoadMoreRelated = async () => {
    if (isLoadingMoreRelated || !hasMoreRelated) return;
    const targetVideoId = currentVideo.id;
    const targetTitle = currentVideo.title || '';
    const existingIds = relatedVideos.map((v) => v.id);

    setIsLoadingMoreRelated(true);
    try {
      const q = new URLSearchParams({
        videoId: targetVideoId,
        q: targetTitle,
        limit: '10',
        offset: String(existingIds.length),
        exclude: existingIds.join(','),
      });
      const res = await fetch(`/api/youtube/related?${q.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (currentVideoIdRef.current !== targetVideoId) return;

      const incoming: YouTubeSearchResultItem[] = Array.isArray(data.results) ? data.results : [];
      if (incoming.length > 0) {
        setRelatedVideos((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          const uniqueIncoming = incoming.filter((item) => !seen.has(item.id));
          return [...prev, ...uniqueIncoming];
        });
      }
      setHasMoreRelated(Boolean(data.hasMore) && incoming.length > 0);
    } catch {
      // Silencioso en caso de falla temporal
    } finally {
      if (currentVideoIdRef.current === targetVideoId) {
        setIsLoadingMoreRelated(false);
      }
    }
  };

  // Selección individual de comentario
  const handleToggleSelectComment = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Selección total
  const handleToggleSelectAll = () => {
    if (selectedCommentIds.size === comments.length) {
      setSelectedCommentIds(new Set());
    } else {
      setSelectedCommentIds(new Set(comments.map((c) => c.id)));
    }
  };

  // Alternar expansión de respuestas
  const handleToggleReplies = (commentId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedReplyThreads((prev) => {
      const next = new Set(prev);
      if (next.has(commentId)) next.delete(commentId);
      else next.add(commentId);
      return next;
    });
  };

  // Etiquetas a mostrar: preferir las extraídas completas por metadata de YouTube
  const displayTags =
    (fullMetadata?.tags && fullMetadata.tags.length > 0)
      ? fullMetadata.tags
      : (currentVideo.badges && currentVideo.badges.length > 0)
      ? currentVideo.badges
      : [];

  const handleCopyTags = () => {
    if (displayTags.length === 0) return;
    navigator.clipboard.writeText(displayTags.join(', '));
    setCopiedTags(true);
    setTimeout(() => setCopiedTags(false), 2000);
  };

  // Descripción real completa: preferir la original extraída directamente del video de YouTube
  const descriptionText = fullMetadata
    ? fullMetadata.description?.trim() || 'Este video no tiene descripción.'
    : isLoadingMetadata
    ? currentVideo.description?.trim() || 'Cargando descripción real del video...'
    : currentVideo.description?.trim() || 'Este video no tiene descripción.';

  // Descargas en formatos: TXT, CSV, JSON (INCLUYENDO RESPUESTAS)
  const handleDownload = (format: 'txt' | 'csv' | 'json') => {
    const selectedList = comments.filter((c) => selectedCommentIds.has(c.id));
    if (selectedList.length === 0) return;

    let content = '';
    let mimeType = 'text/plain;charset=utf-8';
    let extension = 'txt';
    const cleanTitle = (fullMetadata?.title || currentVideo.title).replace(/[\\/:*?"<>|]/g, '').slice(0, 40);

    let totalRepliesIncluded = 0;
    selectedList.forEach((c) => {
      totalRepliesIncluded += c.replies?.length || 0;
    });

    if (format === 'txt') {
      extension = 'txt';
      mimeType = 'text/plain;charset=utf-8';
      content = `COMENTARIOS Y RESPUESTAS DE YOUTUBE: ${currentVideo.title}\nCanal: ${currentVideo.channelTitle}\nURL: https://www.youtube.com/watch?v=${currentVideo.id}\nComentarios principales: ${selectedList.length}\nRespuestas incluidas: ${totalRepliesIncluded}\n${'='.repeat(70)}\n\n`;

      selectedList.forEach((c, idx) => {
        content += `[COMENTARIO #${idx + 1}] ${c.authorName} (${c.publishedAt}) - ${c.likeCount} Likes\n`;
        content += `${c.text}\n`;

        if (c.replies && c.replies.length > 0) {
          content += `  └── RESPUESTAS (${c.replies.length}):\n`;
          c.replies.forEach((r, rIdx) => {
            content += `      (${rIdx + 1}) [${r.authorName} - ${r.publishedAt} - ${r.likeCount} Likes]:\n`;
            content += `          ${r.text}\n`;
          });
        }
        content += `${'-'.repeat(60)}\n\n`;
      });
    } else if (format === 'csv') {
      extension = 'csv';
      mimeType = 'text/csv;charset=utf-8';
      content = '\uFEFF"Tipo","ID","ID_Padre","Autor","Likes","Fecha","Respuestas_Total","Texto"\n';
      selectedList.forEach((c) => {
        const safeText = c.text.replace(/"/g, '""').replace(/\n/g, ' ');
        const safeAuthor = c.authorName.replace(/"/g, '""');
        content += `"Comentario","${c.id}","","${safeAuthor}",${c.likeCount},"${c.publishedAt}",${c.replyCount || 0},"${safeText}"\n`;

        if (c.replies && c.replies.length > 0) {
          c.replies.forEach((r) => {
            const rSafeText = r.text.replace(/"/g, '""').replace(/\n/g, ' ');
            const rSafeAuthor = r.authorName.replace(/"/g, '""');
            content += `"Respuesta","${r.id}","${c.id}","${rSafeAuthor}",${r.likeCount},"${r.publishedAt}",0,"${rSafeText}"\n`;
          });
        }
      });
    } else if (format === 'json') {
      extension = 'json';
      mimeType = 'application/json;charset=utf-8';
      const exportData = {
        videoTitle: fullMetadata?.title || currentVideo.title,
        videoId: currentVideo.id,
        channel: fullMetadata?.channelTitle || currentVideo.channelTitle,
        exportedAt: new Date().toISOString(),
        totalCommentsSelected: selectedList.length,
        totalRepliesIncluded,
        comments: selectedList,
      };
      content = JSON.stringify(exportData, null, 2);
    }

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `comentarios-y-respuestas-${cleanTitle}.${extension}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    setIsDownloadMenuOpen(false);
    setDownloadSuccessMessage(
      `¡Descargados ${selectedList.length} comentarios y ${totalRepliesIncluded} respuestas en formato .${extension.toUpperCase()}!`
    );
    setTimeout(() => setDownloadSuccessMessage(null), 4000);
  };

  const isAllSelected = comments.length > 0 && selectedCommentIds.size === comments.length;

  const playlistModalEl = isPlaylistModalOpen ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl dark:bg-[#212121] border border-black/[0.08] dark:border-white/10 space-y-5 animate-in fade-in zoom-in-95 duration-200">
        <div className="flex items-center justify-between border-b border-black/[0.06] pb-3 dark:border-white/10">
          <div className="flex items-center gap-2">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
              <ListPlus className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                Añadir a Lista de Reproducción
              </h3>
              <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                Reproduce en bucle o de forma continua
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsPlaylistModalOpen(false)}
            className="rounded-full p-1.5 text-[#606060] hover:bg-[#F2F2F2] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] dark:hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Listas existentes */}
        <div className="space-y-2">
          <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
            Selecciona una lista existente:
          </label>

          {userPlaylists.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#F8F8F8] dark:bg-[#181818] text-center text-xs text-[#606060] dark:text-[#AAAAAA]">
              No tienes listas creadas aún. Crea la primera abajo:
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {userPlaylists.map((pl) => {
                const alreadyIn = pl.items.some((i) => i.id === currentVideo.id);
                return (
                  <div
                    key={pl.id}
                    className="flex items-center justify-between p-3 rounded-xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] dark:hover:border-white/20 transition-all"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="h-3 w-3 rounded-full shrink-0"
                        style={{ backgroundColor: pl.color || '#0F0F0F' }}
                      />
                      <div className="min-w-0">
                        <span className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] block truncate">
                          {pl.name}
                        </span>
                        <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] font-mono">
                          {pl.items.length} {pl.items.length === 1 ? 'video' : 'videos'}
                        </span>
                      </div>
                    </div>

                    {alreadyIn ? (
                      <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                        <Check className="h-3.5 w-3.5" />
                        <span>Agregado</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAddToPlaylist(pl.id)}
                        className="px-3.5 py-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F] text-xs font-semibold shadow-2xs cursor-pointer transition-colors"
                      >
                        Añadir
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Crear nueva lista directa */}
        <div className="border-t border-black/[0.06] pt-3 dark:border-white/10">
          {!isCreatingNewPlaylist ? (
            <button
              type="button"
              onClick={() => setIsCreatingNewPlaylist(true)}
              className="w-full py-2.5 flex items-center justify-center gap-1.5 rounded-full border border-dashed border-black/20 hover:border-[#0F0F0F] text-xs font-semibold text-[#606060] hover:text-[#0F0F0F] dark:border-white/20 dark:text-[#AAAAAA] dark:hover:text-white dark:hover:border-white/40 transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>Crear nueva lista para este video</span>
            </button>
          ) : (
            <form onSubmit={handleCreateAndAdd} className="space-y-3">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Nombre de la nueva lista (ej. Música para programar)"
                autoFocus
                className="w-full rounded-xl border border-black/15 bg-white p-2.5 text-xs text-[#0F0F0F] placeholder-[#606060]/60 focus:border-[#0F0F0F] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingNewPlaylist(false)}
                  className="px-3.5 py-1.5 rounded-full text-xs font-medium text-[#606060] hover:bg-[#F2F2F2] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!newPlaylistName.trim()}
                  className="px-4 py-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F] text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  Crear y Añadir
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  ) : null;

  if (isViewingPauResults && pauResult) {
    return (
      <div className="space-y-6 max-w-5xl mx-auto">
        <PauContinuousView
          result={pauResult}
          videoTitle={fullMetadata?.title || currentVideo.title}
          videoId={currentVideo.id}
          onBack={() => setIsViewingPauResults(false)}
          backButtonText="Volver al video y comentarios"
        />
      </div>
    );
  }

  if (isYoutubeMobileSkinActive) {
    return (
      <>
        <MobileYouTubeWatchSkin
          video={currentVideo}
          fullMetadata={fullMetadata}
          fallbackMetadata={fallbackMetadata}
          isLoadingMetadata={isLoadingMetadata}
          isLandscape={isLandscape}
          isFavorite={isFavorite}
          isSavingFavorite={isSavingFavorite}
          favoriteToast={favoriteToast}
          playlistToast={playlistToast}
          copiedVideoLink={copiedVideoLink}
          comments={comments}
          sortedComments={sortedComments}
          officialCommentTotal={officialCommentTotal}
          isLoadingComments={isLoadingComments}
          commentsDisabled={commentsDisabled}
          commentsError={commentsError}
          hasMoreComments={hasMoreComments}
          isLoadingMoreComments={isLoadingMoreComments}
          commentsLoadMoreError={commentsLoadMoreError}
          commentsViewMode={commentsViewMode}
          commentsSortBy={commentsSortBy}
          expandedReplyThreads={expandedReplyThreads}
          relatedVideos={relatedVideos}
          isLoadingRelated={isLoadingRelated}
          hasMoreRelated={hasMoreRelated}
          isLoadingMoreRelated={isLoadingMoreRelated}
          autoplayNext={autoplayNext}
          onToggleAutoplayNext={handleToggleAutoplayNext}
          onLoadMoreRelated={handleLoadMoreRelated}
          onLoadMoreComments={handleLoadMoreComments}
          onSelectVideo={(nextVideo) => setCurrentVideo(nextVideo)}
          onBackToResults={onBackToResults}
          onGoHome={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              onBackToResults();
            }
          }}
          onNavigateToSearch={(searchTerm?: string) => {
            if (onNavigateToSearch) {
              onNavigateToSearch(searchTerm);
            } else {
              onBackToResults();
            }
          }}
          onOpenChannel={onOpenChannel}
          onToggleFavorite={handleToggleFavorite}
          onOpenPlaylistModal={handleOpenPlaylistModal}
          onCopyVideoLink={handleCopyVideoLink}
          onChangeCommentsViewMode={setCommentsViewMode}
          onChangeCommentsSortBy={setCommentsSortBy}
          onToggleReplies={handleToggleReplies}
          onRetryComments={() => setCommentsReloadTick((t) => t + 1)}
          playlist={activePlaylist}
          playlistIndex={effectivePlaylistIndex}
          playlistShuffle={isPlaylistShuffle}
          playlistAutoplay={isPlaylistAutoplay}
          isReorderingPlaylist={isReorderingPlaylist}
          onSelectPlaylistItem={handleSelectPlaylistIndex}
          onPlaylistNext={handlePlaylistNext}
          onPlaylistPrev={handlePlaylistPrev}
          onTogglePlaylistShuffle={() => setIsPlaylistShuffle((prev) => !prev)}
          onTogglePlaylistAutoplay={() => setIsPlaylistAutoplay((prev) => !prev)}
          onReorderPlaylistItems={(from, to) => void handleReorderPlaylistItems(from, to)}
          onPlaylistEndedNext={handlePlaylistEndedNext}
          isMinimized={isMinimized}
          onMinimizedChange={onMinimizedChange}
          onClosePlayer={onClosePlayer}
        />
        {playlistModalEl}
      </>
    );
  }

  if (isReproductorMobileSkinActive) {
    return (
      <>
        <MobileReproductorSkin
          video={currentVideo}
          fullMetadata={fullMetadata}
          fallbackMetadata={fallbackMetadata}
          isLoadingMetadata={isLoadingMetadata}
          isLandscape={isLandscape}
          isFavorite={isFavorite}
          isSavingFavorite={isSavingFavorite}
          favoriteToast={favoriteToast}
          playlistToast={playlistToast}
          copiedVideoLink={copiedVideoLink}
          relatedVideos={relatedVideos}
          isLoadingRelated={isLoadingRelated}
          onSelectVideo={(nextVideo) => setCurrentVideo(nextVideo)}
          onBackToResults={onBackToResults}
          onGoHome={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              onBackToResults();
            }
          }}
          onNavigateToSearch={(searchTerm?: string) => {
            if (onNavigateToSearch) {
              onNavigateToSearch(searchTerm);
            } else {
              onBackToResults();
            }
          }}
          onOpenChannel={onOpenChannel}
          onToggleFavorite={handleToggleFavorite}
          onOpenPlaylistModal={handleOpenPlaylistModal}
          onCopyVideoLink={handleCopyVideoLink}
          playlist={activePlaylist}
          playlistIndex={effectivePlaylistIndex}
          onSelectPlaylistItem={handleSelectPlaylistIndex}
          isMinimized={isMinimized}
          onMinimizedChange={onMinimizedChange}
          onClosePlayer={onClosePlayer}
        />
        {playlistModalEl}
      </>
    );
  }

  if (isSpotifyMobileSkinActive) {
    return (
      <>
        <MobileSpotifySkin
          video={currentVideo}
          fullMetadata={fullMetadata}
          fallbackMetadata={fallbackMetadata}
          isLoadingMetadata={isLoadingMetadata}
          isLandscape={isLandscape}
          isFavorite={isFavorite}
          isSavingFavorite={isSavingFavorite}
          favoriteToast={favoriteToast}
          playlistToast={playlistToast}
          copiedVideoLink={copiedVideoLink}
          relatedVideos={relatedVideos}
          isLoadingRelated={isLoadingRelated}
          onSelectVideo={(nextVideo) => setCurrentVideo(nextVideo)}
          onBackToResults={onBackToResults}
          onGoHome={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              onBackToResults();
            }
          }}
          onNavigateToSearch={(searchTerm?: string) => {
            if (onNavigateToSearch) {
              onNavigateToSearch(searchTerm);
            } else {
              onBackToResults();
            }
          }}
          onOpenChannel={onOpenChannel}
          onToggleFavorite={handleToggleFavorite}
          onOpenPlaylistModal={handleOpenPlaylistModal}
          onCopyVideoLink={handleCopyVideoLink}
          playlist={activePlaylist}
          playlistIndex={effectivePlaylistIndex}
          onSelectPlaylistItem={handleSelectPlaylistIndex}
          isMinimized={isMinimized}
          onMinimizedChange={onMinimizedChange}
          onClosePlayer={onClosePlayer}
        />
        {playlistModalEl}
      </>
    );
  }

  const activeChannelName = fullMetadata?.channelTitle || currentVideo.channelTitle || 'Canal';
  const filteredRelatedVideos =
    relatedFilter === 'channel'
      ? relatedVideos.filter(
          (r) => r.channelTitle.toLowerCase() === activeChannelName.toLowerCase()
        )
      : relatedVideos;

  const displayedCommentCount =
    officialCommentTotal > 0 ? officialCommentTotal : comments.length;
  const topPreviewComment = sortedComments[0];

  const activePipRect =
    defaultPipRect ||
    (typeof window !== 'undefined'
      ? getDefaultPipRect(window.innerWidth, window.innerHeight)
      : { x: 140, y: 500, width: 234 });
  const activePipHeight = Math.round((activePipRect.width * 9) / 16);
  const floatingPipStyle: React.CSSProperties | undefined = isDefaultMobileMinimized
    ? {
        position: 'fixed',
        left: activePipRect.x,
        top: activePipRect.y,
        width: activePipRect.width,
        height: activePipHeight,
        transition: 'none',
      }
    : undefined;

  return (
    <div
      className={
        isDefaultMobileMinimized
          ? 'fixed inset-0 z-40 pointer-events-none'
          : isDefaultMobileFullscreen
          ? 'fixed inset-0 z-50 h-[100dvh] w-screen bg-black overflow-hidden'
          : isDefaultMobilePortraitExpanded
          ? 'w-full bg-white dark:bg-[#0F0F0F]'
          : 'space-y-3 w-full'
      }
    >
      {/* 1. Barra superior discreta de retorno (oculta en vista móvil por defecto) */}
      {!isDefaultMobileView && (
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToResults}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3 py-1 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>
              {activePlaylist
                ? 'Volver a la lista de reproducción'
                : 'Volver'}
            </span>
          </button>

          <a
            href={`https://www.youtube.com/watch?v=${currentVideo.id}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white transition-colors"
          >
            <span>Abrir en YouTube</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* DISEÑO 2 COLUMNAS (PC) / DISEÑO MÓVIL FIJO POR DEFECTO */}
      <div
        className={
          isDefaultMobileMinimized
            ? 'pointer-events-none'
            : isDefaultMobileFullscreen
            ? 'w-full h-full'
            : 'flex flex-col lg:flex-row gap-6 items-start'
        }
      >
        {/* COLUMNA PRINCIPAL (IZQUIERDA): Reproductor + Título + Canal + Descripción + PAU + Comentarios */}
        <div
          className={
            isDefaultMobileMinimized
              ? 'pointer-events-none'
              : isDefaultMobileFullscreen
              ? 'w-full h-full'
              : isDefaultMobilePortraitExpanded
              ? 'w-full min-w-0'
              : 'flex-1 min-w-0 w-full space-y-3'
          }
        >
          {/* 2. REPRODUCTOR NATIVO ÚNICO CONTINUO (cero máscara en modo expandido; PiP interactivo solo al minimizar) */}
          <div
            style={floatingPipStyle}
            onClick={
              isDefaultMobileMinimized
                ? (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }
                : undefined
            }
            className={
              isDefaultMobileFullscreen
                ? 'fixed inset-0 z-50 h-[100dvh] w-screen bg-black border-0 outline-none overflow-hidden pointer-events-auto'
                : isDefaultMobileMinimized
                ? 'fixed z-40 rounded-xl overflow-hidden bg-black shadow-[0_10px_32px_rgba(0,0,0,0.45)] ring-1 ring-white/15 pointer-events-auto touch-none'
                : isDefaultMobilePortraitExpanded
                ? 'fixed top-14 left-0 right-0 z-30 aspect-video w-full rounded-none bg-black border-0 outline-none overflow-hidden'
                : 'relative aspect-video w-full rounded-xl overflow-hidden bg-black'
            }
          >
            <div
              ref={desktopPlayerWrapperRef}
              className={`h-full w-full bg-black [&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full [&_iframe]:border-0 ${
                isDefaultMobileMinimized ? '[&_iframe]:pointer-events-none' : ''
              }`}
            />

            {isDefaultMobileMinimized && (
              <DefaultMobilePipOverlay
                pipRect={defaultPipRect}
                onPipRectChange={setDefaultPipRect}
                isPlaying={isDefaultPlaying}
                onTogglePlayPause={() => {
                  const player = desktopYtPlayerRef.current;
                  if (isDefaultPlaying) {
                    player?.pauseVideo?.();
                    setIsDefaultPlaying(false);
                  } else {
                    player?.playVideo?.();
                    setIsDefaultPlaying(true);
                  }
                }}
                onPrevTrack={() => {
                  if (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) {
                    handlePlaylistPrev();
                  } else {
                    desktopYtPlayerRef.current?.seekTo?.(0, true);
                  }
                }}
                onNextTrack={() => {
                  if (activePlaylistRef.current && activePlaylistRef.current.items.length > 1) {
                    handlePlaylistNext();
                  } else if (relatedVideosRef.current[0]) {
                    setCurrentVideo(relatedVideosRef.current[0]);
                  }
                }}
                onMaximize={() => onMinimizedChange?.(false)}
                onClose={() => {
                  try {
                    desktopYtPlayerRef.current?.pauseVideo?.();
                  } catch {
                    // ignore
                  }
                  if (onClosePlayer) {
                    onClosePlayer();
                  } else {
                    onBackToResults();
                  }
                }}
              />
            )}
          </div>

          {/* Espaciador exacto 16:9 cuando el reproductor está fijo arriba en móvil vertical */}
          {isDefaultMobilePortraitExpanded && (
            <div className="w-full aspect-video shrink-0" aria-hidden="true" />
          )}

          {/* CONTENIDO DEBAJO DEL VIDEO (Oculto cuando está minimizado flotando o en horizontal fullscreen) */}
          <div
            className={
              isDefaultMobileMinimized || isDefaultMobileFullscreen
                ? 'hidden'
                : isDefaultMobilePortraitExpanded
                ? 'px-3.5 pt-3 space-y-3'
                : 'space-y-3'
            }
          >
            {/* 3. TÍTULO, CANAL Y ACCIONES */}
            <div className="space-y-3">
              <h1
                className={
                  isDefaultMobileView
                    ? 'text-[20px] font-bold text-[#0F0F0F] dark:text-white font-heading leading-[1.3] tracking-tight'
                    : 'text-[18px] sm:text-[20px] font-bold text-[#0F0F0F] dark:text-white font-heading leading-[28px]'
                }
              >
                {fullMetadata?.title || currentVideo.title}
              </h1>

              <div
                className={
                  isDefaultMobileView
                    ? 'flex flex-col gap-2.5'
                    : 'flex flex-wrap items-center justify-between gap-3'
                }
              >
                {/* Fila única de usuario / canal + interruptor de bloqueo táctil en vista móvil por defecto */}
                <div
                  className={
                    isDefaultMobileView
                      ? 'flex items-center justify-between gap-2.5 min-w-0 w-full'
                      : 'min-w-0'
                  }
                >
                  <div
                    onClick={() => {
                      if (!onOpenChannel) return;
                      const target =
                        fullMetadata?.channelUrl ||
                        fullMetadata?.channelId ||
                        currentVideo.channelUrl ||
                        currentVideo.channelId ||
                        activeChannelName;
                      onOpenChannel(target);
                    }}
                    className={`flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1 ${onOpenChannel ? 'cursor-pointer group' : ''}`}
                    title={onOpenChannel ? `Ver canal de ${activeChannelName}` : undefined}
                  >
                    <div
                      className={`flex items-center justify-center rounded-full bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1] font-bold text-sm shrink-0 group-hover:bg-[#D9D9D9] dark:group-hover:bg-[#3F3F3F] transition-colors ${
                        isDefaultMobileView ? 'h-9 w-9' : 'h-10 w-10'
                      }`}
                    >
                      <User
                        className={`${
                          isDefaultMobileView ? 'h-4 w-4' : 'h-5 w-5'
                        } text-[#606060] dark:text-[#F1F1F1]`}
                      />
                    </div>
                    <div className="min-w-0">
                      <span
                        className={`font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] block truncate leading-tight ${
                          isDefaultMobileView ? 'text-sm' : 'text-[16px]'
                        }`}
                      >
                        {activeChannelName}
                      </span>
                      <span className="text-[11px] sm:text-[12px] text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1 mt-0.5 truncate">
                        {isDefaultMobileView && onOpenChannel ? (
                          <span>Toca para ver videos del canal</span>
                        ) : (
                          <>
                            <span>Canal de YouTube</span>
                            {onOpenChannel && (
                              <span className="text-[12px] text-[#606060] group-hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:group-hover:text-white font-medium">
                                · Ver canal
                              </span>
                            )}
                          </>
                        )}
                      </span>
                    </div>
                  </div>

                  {isDefaultMobileView && (
                    <button
                      ref={lockSwitchBtnRef}
                      type="button"
                      role="switch"
                      aria-checked={effectiveScreenTouchLocked}
                      aria-label="Bloquear toda la pantalla táctil (modo bolsillo)"
                      onClick={handleActivateScreenTouchLock}
                      className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-black/10 dark:border-white/15 bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#333333] px-2.5 py-1.5 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                    >
                      <Lock className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                      <span>Bloquear</span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                          effectiveScreenTouchLocked
                            ? 'bg-[#CC0000]'
                            : 'bg-neutral-300 dark:bg-white/20'
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white shadow-2xs transition-transform ${
                            effectiveScreenTouchLocked ? 'translate-x-3.5' : 'translate-x-0.5'
                          }`}
                        />
                      </span>
                    </button>
                  )}
                </div>

                {/* Acciones propias del Toolkit: compactas al ancho en móvil, píldoras estándar en PC */}
                <div
                  className={
                    isDefaultMobileView
                      ? 'flex items-center gap-1.5 w-full'
                      : 'flex flex-wrap items-center gap-2 shrink-0'
                  }
                >
                  <button
                    type="button"
                    onClick={handleToggleFavorite}
                    disabled={isSavingFavorite}
                    className={`inline-flex items-center justify-center transition-all cursor-pointer rounded-full font-medium ${
                      isDefaultMobileView
                        ? 'flex-1 min-w-0 gap-1 px-2 py-2 text-[11px]'
                        : 'gap-1.5 px-4 h-9 text-[14px]'
                    } ${
                      isFavorite
                        ? 'bg-[#0F0F0F] text-white hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9]'
                        : 'bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                    }`}
                    title={isFavorite ? 'Quitar de Favoritos' : 'Agregar a tus videos favoritos'}
                  >
                    <Star
                      className={`shrink-0 ${isDefaultMobileView ? 'h-3.5 w-3.5' : 'h-4 w-4'} ${
                        isFavorite
                          ? 'fill-current text-amber-400 dark:text-amber-500'
                          : 'text-[#0F0F0F] dark:text-[#F1F1F1]'
                      }`}
                    />
                    <span className="truncate">{isFavorite ? 'En Favoritos' : 'Favorito'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleOpenPlaylistModal}
                    className={`inline-flex items-center justify-center rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer ${
                      isDefaultMobileView
                        ? 'flex-[1.15] min-w-0 gap-1 px-1.5 py-2 text-[11px]'
                        : 'gap-1.5 px-4 h-9 text-[14px]'
                    }`}
                    title="Añadir este video a una lista de reproducción continua"
                  >
                    <ListPlus
                      className={`shrink-0 ${
                        isDefaultMobileView ? 'h-3.5 w-3.5' : 'h-4 w-4'
                      } text-[#0F0F0F] dark:text-[#F1F1F1]`}
                    />
                    <span className="truncate">Guardar en lista</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyVideoLink}
                    title="Copiar enlace directo de este video"
                    className={`inline-flex items-center justify-center rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer ${
                      isDefaultMobileView
                        ? 'flex-1 min-w-0 gap-1 px-2 py-2 text-[11px]'
                        : 'gap-1.5 px-4 h-9 text-[14px]'
                    }`}
                  >
                    {copiedVideoLink ? (
                      <>
                        <Check
                          className={`shrink-0 ${
                            isDefaultMobileView ? 'h-3.5 w-3.5' : 'h-4 w-4'
                          } text-emerald-600 dark:text-emerald-400 stroke-[2.5]`}
                        />
                        <span className="truncate text-emerald-600 dark:text-emerald-400">
                          ¡Copiado!
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy
                          className={`shrink-0 ${
                            isDefaultMobileView ? 'h-3.5 w-3.5' : 'h-4 w-4'
                          } text-[#0F0F0F] dark:text-[#F1F1F1]`}
                        />
                        <span className="truncate">Copiar enlace</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

            {/* Notificaciones interactivas de Favorito o Lista */}
            {favoriteToast && (
              <div className="p-3 rounded-xl bg-[#F2F2F2] dark:bg-[#212121] border border-black/[0.08] dark:border-white/10 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-2 animate-in fade-in duration-200">
                <Star className="h-4 w-4 fill-current text-amber-500 shrink-0" />
                <span>{favoriteToast}</span>
              </div>
            )}

            {playlistToast && (
              <div className="p-3 rounded-xl bg-[#F2F2F2] dark:bg-[#212121] border border-black/[0.08] dark:border-white/10 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-2 animate-in fade-in duration-200">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{playlistToast}</span>
              </div>
            )}
          </div>

          {/* 4. DESCRIPCIÓN Y METADATOS COMPACTOS ESTILO YOUTUBE (#F2F2F2 / #272727) */}
          <div className="rounded-xl bg-[#F2F2F2] hover:bg-[#E5E5E5]/65 dark:bg-[#272727] dark:hover:bg-[#333333] p-3.5 space-y-2 transition-colors">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 font-medium text-[#0F0F0F] dark:text-[#F1F1F1] tabular-nums ${
                  isDefaultMobileView ? 'text-[13px]' : 'text-[14px]'
                }`}
              >
                {(fullMetadata?.viewCount ||
                  (currentVideo.viewCountText &&
                    currentVideo.viewCountText !== 'Vistas no disponibles')) && (
                  <span>
                    {fullMetadata?.viewCount && /^\d+$/.test(fullMetadata.viewCount)
                      ? `${Number(fullMetadata.viewCount).toLocaleString('es-ES')} vistas`
                      : currentVideo.viewCountText || fullMetadata?.viewCount}
                  </span>
                )}

                {(fullMetadata?.publishedAt ||
                  (currentVideo.publishedAt && currentVideo.publishedAt !== 'Reciente')) && (
                  <span>{fullMetadata?.publishedAt || currentVideo.publishedAt}</span>
                )}

                {(currentVideo.durationText && currentVideo.durationText !== '0:00'
                  ? currentVideo.durationText
                  : fullMetadata?.duration) && (
                  <span className="text-[#606060] dark:text-[#AAAAAA]">
                    {currentVideo.durationText && currentVideo.durationText !== '0:00'
                      ? currentVideo.durationText
                      : fullMetadata?.duration}
                  </span>
                )}

                {isLoadingMetadata && (
                  <span
                    className={`inline-flex items-center gap-1 font-normal text-[#606060] dark:text-[#AAAAAA] ${
                      isDefaultMobileView ? 'text-[10px]' : 'text-[11px]'
                    }`}
                  >
                    <Loader2 className="h-3 w-3 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Cargando detalles...</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsDescExpanded(!isDescExpanded)}
                className={`inline-flex items-center gap-1 font-semibold text-[#0F0F0F] dark:text-white hover:underline cursor-pointer ${
                  isDefaultMobileView ? 'text-[12px]' : 'text-[13px]'
                }`}
              >
                <span>{isDescExpanded ? 'Mostrar menos' : '...más'}</span>
              </button>
            </div>

            <div className="relative">
              <div
                className={`transition-all duration-300 ease-in-out ${
                  isDescExpanded ? 'max-h-none overflow-visible' : 'max-h-16 overflow-hidden'
                }`}
              >
                {renderFormattedDescription(
                  descriptionText,
                  handleSeekToTimestamp,
                  isDefaultMobileView
                )}
              </div>
            </div>

            {/* Etiquetas colapsables junto a la descripción */}
            {displayTags.length > 0 && (
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`font-semibold text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1 mr-1 shrink-0 ${
                      isDefaultMobileView ? 'text-[10px]' : 'text-[11px]'
                    }`}
                  >
                    <Tag className="h-3 w-3 text-[#606060] dark:text-[#AAAAAA]" />
                    <span>Etiquetas:</span>
                  </span>
                  {displayTags.slice(0, isDescExpanded ? displayTags.length : 6).map((t, idx) => (
                    <span
                      key={`${t}-${idx}`}
                      className={`rounded-md bg-white dark:bg-[#181818] px-2 py-0.5 font-medium text-[#065FD4] dark:text-[#3EA6FF] ${
                        isDefaultMobileView ? 'text-[10px]' : 'text-[11px]'
                      }`}
                    >
                      #{t}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleCopyTags}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white hover:bg-neutral-50 dark:bg-[#181818] dark:hover:bg-[#3F3F3F] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0 cursor-pointer ${
                    isDefaultMobileView ? 'text-[10px]' : 'text-[11px]'
                  }`}
                >
                  {copiedTags ? <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedTags ? 'Copiadas' : 'Copiar etiquetas'}</span>
                </button>
              </div>
            )}
          </div>

          {/* 5. DETECTOR DE PROBLEMAS URGENTES PAU (IA) - Colapsado por defecto en móvil */}
          <div className="rounded-xl border border-black/[0.08] bg-[#F8F8F8] p-3.5 sm:p-5 dark:border-white/10 dark:bg-[#181818] flex flex-col gap-3.5">
            {isDefaultMobileView ? (
              <button
                type="button"
                onClick={() => setIsMobilePauExpanded((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0F0F0F] dark:bg-[#CC0000] text-white shadow-2xs">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-xs sm:text-sm font-bold text-[#0F0F0F] dark:text-white font-heading truncate">
                        Detector de Problemas Urgentes PAU (IA)
                      </h3>
                      <span className="rounded-full bg-[#E5E5E5] dark:bg-[#272727] px-2 py-0.5 text-[10px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0">
                        {AVAILABLE_GEMINI_MODELS.find((m) => m.id === selectedGeminiModel)?.shortName || 'Gemini'}
                      </span>
                    </div>
                  </div>
                </div>
                {isMobilePauExpanded ? (
                  <ChevronUp className="h-4 w-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                )}
              </button>
            ) : (
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#0F0F0F] dark:bg-[#CC0000] text-white shadow-2xs">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Detector de Problemas Urgentes PAU (IA)
                  </h3>
                  <span className="rounded-full bg-[#E5E5E5] dark:bg-[#272727] px-2.5 py-0.5 text-[10px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                    {AVAILABLE_GEMINI_MODELS.find((m) => m.id === selectedGeminiModel)?.shortName || 'Gemini'}
                  </span>
                </div>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Analiza los comentarios de este video para detectar el Avatar, problema urgente, emoción raíz, miedos, deseos, citas textuales y oportunidades PAU ($5 - $47 USD).
                </p>
              </div>
            )}

            {(!isDefaultMobileView || isMobilePauExpanded) && (
              <>
                {isDefaultMobileView && (
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                    Analiza los comentarios de este video para detectar el Avatar, problema urgente, emoción raíz, miedos, deseos, citas textuales y oportunidades PAU ($5 - $47 USD).
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 dark:border-white/10 dark:bg-[#121212]">
                <Sparkles className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">Prompt:</span>
                <select
                  value={selectedPromptId}
                  onChange={(e) => setSelectedPromptId(e.target.value)}
                  disabled={isAnalyzingPau || isLoadingPauPrompts}
                  className="bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer pr-1"
                >
                  {pauPrompts.map((p) => (
                    <option key={p.id} value={p.id} className="dark:bg-[#212121] dark:text-[#F1F1F1]">
                      {p.title} ({p.version || 'v2.0'}) {p.id === activePauPromptId ? '★' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-1.5 rounded-full border border-black/[0.08] bg-white px-3 py-1.5 dark:border-white/10 dark:bg-[#121212]">
                <Cpu className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">Modelo:</span>
                <select
                  value={selectedGeminiModel}
                  onChange={(e) => handleSelectModel(e.target.value as AvailableGeminiModelId)}
                  disabled={isAnalyzingPau}
                  className="bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer pr-1"
                >
                  {AVAILABLE_GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id} className="dark:bg-[#212121] dark:text-[#F1F1F1]">
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-full border border-black/[0.08] bg-white p-1 dark:border-white/10 dark:bg-[#121212]">
                <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] px-2">
                  Cantidad:
                </span>
                {([200, 500, 1000, 3000, 5000, 'all'] as const).map((qty) => (
                  <button
                    key={qty}
                    type="button"
                    onClick={() => setPauLimit(qty)}
                    disabled={isAnalyzingPau}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-full transition-all cursor-pointer ${
                      pauLimit === qty
                        ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                        : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white'
                    }`}
                  >
                    {qty === 'all' ? 'Todos' : qty}
                  </button>
                ))}
              </div>

              {pauResult && (
                <button
                  type="button"
                  onClick={() => setIsViewingPauResults(true)}
                  disabled={isAnalyzingPau}
                  className="flex items-center gap-1.5 rounded-full border border-black/15 bg-white dark:border-white/15 dark:bg-[#272727] px-3.5 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Ver análisis PAU</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRequestPauAnalysis}
                disabled={isAnalyzingPau}
                className="flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-4 py-2 text-xs font-semibold transition-all shadow-2xs cursor-pointer disabled:opacity-60"
              >
                {isAnalyzingPau ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Analizando con Gemini...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Analizar comentarios con IA</span>
                  </>
                )}
              </button>
                </div>
              </>
            )}
          </div>

          {pauError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 dark:border-[#FF8983]/30 dark:bg-[#2A1517] flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-[#CC0000] dark:text-[#FF8983] mt-0.5 shrink-0" />
                <div className="space-y-0.5">
                  <h4 className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                    No se pudo completar el análisis con IA
                  </h4>
                  <p className="text-xs text-[#606060] dark:text-[#FF8983] leading-relaxed">
                    {pauError}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRunPauAnalysis}
                className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* 6. SECCIÓN DE COMENTARIOS Y AUDIENCIA (En móvil: cajetín colapsable con vista previa -> completo al tocar) */}
          {isDefaultMobileView && !isMobileCommentsExpanded ? (
            <button
              type="button"
              onClick={() => setIsMobileCommentsExpanded(true)}
              className="w-full text-left rounded-xl bg-[#F2F2F2] hover:bg-[#EAEAEA] dark:bg-[#272727] dark:hover:bg-[#333333] p-3.5 space-y-2 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#0F0F0F] dark:text-white">
                    Comentarios
                  </span>
                  <span className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA]">
                    {isLoadingComments ? '...' : displayedCommentCount.toLocaleString('es-ES')}
                  </span>
                </div>
                <ChevronDown className="h-4 w-4 text-[#606060] dark:text-[#AAAAAA]" />
              </div>

              {isLoadingComments ? (
                <div className="flex items-center gap-2 text-xs text-[#606060] dark:text-[#AAAAAA]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Sincronizando comentarios...</span>
                </div>
              ) : topPreviewComment ? (
                <div className="flex items-center gap-2.5">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-300 dark:bg-[#3F3F3F] text-[10px] font-bold text-[#0F0F0F] dark:text-white overflow-hidden">
                    {topPreviewComment.authorProfileImageUrl ? (
                      <img
                        src={topPreviewComment.authorProfileImageUrl}
                        alt={topPreviewComment.authorName}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      topPreviewComment.authorName.slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <p className="text-xs text-[#0F0F0F] dark:text-[#F1F1F1] line-clamp-2 leading-snug flex-1">
                    {topPreviewComment.text}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  {commentsDisabled
                    ? 'Comentarios deshabilitados en este video · Toca para abrir chat Live'
                    : 'Toca para ver los comentarios o el chat en vivo'}
                </p>
              )}
            </button>
          ) : (
          <div
            className={
              isDefaultMobileView
                ? 'rounded-xl bg-[#F8F8F8] dark:bg-[#181818] border border-black/10 dark:border-white/10 p-3.5 space-y-4'
                : 'bg-white pt-3 space-y-4 dark:bg-[#0F0F0F] dark:pt-3'
            }
          >
            {isDefaultMobileView && (
              <div className="flex items-center justify-between pb-2.5 border-b border-black/[0.06] dark:border-white/10">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#0F0F0F] dark:text-white">
                    Comentarios
                  </span>
                  <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                    ({displayedCommentCount.toLocaleString('es-ES')})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileCommentsExpanded(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-white hover:bg-neutral-100 border border-black/10 dark:border-transparent dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-2.5 py-1 text-xs font-medium text-[#0F0F0F] dark:text-white cursor-pointer"
                >
                  <span>Minimizar</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/[0.06] dark:border-white/10">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 bg-[#F2F2F2] dark:bg-[#272727] p-1 rounded-full">
                  <button
                    type="button"
                    onClick={() => setCommentsViewMode('normal')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      commentsViewMode === 'normal'
                        ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F] shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white'
                    }`}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>
                      Comentarios ({officialCommentTotal > 0 ? officialCommentTotal : comments.length})
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCommentsViewMode('live')}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                      commentsViewMode === 'live'
                        ? 'bg-[#CC0000] text-white shadow-xs'
                        : 'text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white'
                    }`}
                  >
                    <Radio className="h-3.5 w-3.5" />
                    <span>Comentarios en Live</span>
                  </button>
                </div>

                {commentsViewMode === 'normal' && comments.length > 0 && (
                  <div className="flex items-center gap-1.5 text-xs">
                    <span className="text-[#606060] dark:text-[#AAAAAA] font-medium">Ordenar por:</span>
                    <select
                      value={commentsSortBy}
                      onChange={(e) => setCommentsSortBy(e.target.value as 'top' | 'newest' | 'oldest')}
                      className="rounded-lg border border-black/10 bg-white dark:border-white/10 dark:bg-[#272727] px-2.5 py-1 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer"
                    >
                      <option value="top" className="dark:bg-[#212121]">Principales (Destacados)</option>
                      <option value="newest" className="dark:bg-[#212121]">Más recientes</option>
                      <option value="oldest" className="dark:bg-[#212121]">Más antiguos</option>
                    </select>
                  </div>
                )}
              </div>

              {commentsViewMode === 'normal' && (
                <div className="flex items-center gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    className="flex items-center gap-1.5 text-xs font-medium text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    {isAllSelected ? (
                      <CheckSquare className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    ) : (
                      <Square className="h-4 w-4 text-neutral-400 dark:text-[#717171]" />
                    )}
                    <span>
                      {isAllSelected
                        ? 'Deseleccionar todos'
                        : `Seleccionar todos (${selectedCommentIds.size})`}
                    </span>
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setIsDownloadMenuOpen(!isDownloadMenuOpen)}
                      disabled={selectedCommentIds.size === 0}
                      className="flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F] px-3.5 py-1.5 text-xs font-semibold transition-all disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Descargar ({selectedCommentIds.size})</span>
                      <ChevronDown className="h-3 w-3 ml-0.5" />
                    </button>

                    {isDownloadMenuOpen && (
                      <div className="absolute right-0 top-full mt-1.5 w-60 rounded-xl bg-white dark:bg-[#282828] border border-black/[0.08] dark:border-white/10 shadow-lg p-2 z-20 space-y-1">
                        <div className="px-2.5 py-1 text-[10px] font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase">
                          Selecciona Formato
                        </div>

                        <button
                          type="button"
                          onClick={() => handleDownload('txt')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] transition-colors text-left cursor-pointer"
                        >
                          <FileText className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF] shrink-0" />
                          <div>
                            <span className="block leading-tight">Documento TXT</span>
                            <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] font-normal">
                              Incluye hilos y respuestas
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownload('csv')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] transition-colors text-left cursor-pointer"
                        >
                          <FileSpreadsheet className="h-4 w-4 text-[#0F0F0F] dark:text-emerald-400 shrink-0" />
                          <div>
                            <span className="block leading-tight">Archivo CSV (Excel)</span>
                            <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] font-normal">
                              Filas de comentarios y respuestas
                            </span>
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownload('json')}
                          className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] transition-colors text-left cursor-pointer"
                        >
                          <FileCode className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                          <div>
                            <span className="block leading-tight">Datos JSON Estructurados</span>
                            <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] font-normal">
                              Objetos anidados con replies
                            </span>
                          </div>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {commentsViewMode === 'live' ? (
              <LiveChatDownloader
                metadata={fullMetadata || fallbackMetadata}
                autoLoad={true}
              />
            ) : (
              <>
                {downloadSuccessMessage && (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0" />
                    <span>{downloadSuccessMessage}</span>
                  </div>
                )}

                {isLoadingComments && (
                  <div className="flex flex-col items-center justify-center py-10 text-center space-y-2">
                    <Loader2 className="h-6 w-6 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                      Obteniendo comentarios y respuestas...
                    </p>
                  </div>
                )}

                {!isLoadingComments && sortedComments.length > 0 && (
                  <div className="space-y-4">
                    {sortedComments.map((comment) => {
                      const isSelected = selectedCommentIds.has(comment.id);
                      const hasReplies = comment.replies && comment.replies.length > 0;
                      const replyCount = comment.replyCount || comment.replies?.length || 0;
                      const isRepliesExpanded = expandedReplyThreads.has(comment.id);

                      return (
                        <div
                          key={comment.id}
                          className="py-1.5 transition-colors"
                        >
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={(e) => handleToggleSelectComment(comment.id, e)}
                              className="pt-1 shrink-0 text-left cursor-pointer"
                              title={isSelected ? 'Deseleccionar' : 'Seleccionar'}
                            >
                              {isSelected ? (
                                <CheckSquare className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                              ) : (
                                <Square className="h-4 w-4 text-neutral-300 dark:text-[#717171]" />
                              )}
                            </button>

                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E5E5E5] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] font-bold text-xs uppercase overflow-hidden">
                              {comment.authorProfileImageUrl ? (
                                <img
                                  src={comment.authorProfileImageUrl}
                                  alt={comment.authorName}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                comment.authorName.slice(0, 1)
                              )}
                            </div>

                            <div className="flex-1 space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                {comment.isPinned && (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/10 px-2 py-0.5 text-[10px] font-medium text-[#606060] dark:text-[#CCCCCC]">
                                    <Pin className="h-2.5 w-2.5" />
                                    <span>Fijado</span>
                                  </span>
                                )}
                                <span className="text-[13px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                                  {comment.authorName}
                                </span>
                                <span className="text-[12px] text-[#606060] dark:text-[#AAAAAA]">
                                  {comment.publishedAt}
                                </span>
                              </div>

                              <p className="text-[14px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-[20px] whitespace-pre-wrap break-words">
                                <FormattedYouTubeText
                                  text={comment.text}
                                  detectTimestamps
                                  onTimestampClick={handleSeekToTimestamp}
                                  showExternalIcon
                                />
                              </p>

                              <div className="flex items-center gap-4 text-[12px] text-[#606060] dark:text-[#AAAAAA] pt-1">
                                <span className="flex items-center gap-1 font-sans">
                                  <ThumbsUp className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
                                  <span>{comment.likeCount}</span>
                                </span>

                                {replyCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleToggleReplies(comment.id, e)}
                                    className="flex items-center gap-1 text-xs font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:bg-[#DEF1FF] dark:hover:bg-[#263850] px-2.5 py-1 rounded-full transition-colors cursor-pointer"
                                  >
                                    <CornerDownRight className="h-3 w-3" />
                                    <span>
                                      {isRepliesExpanded
                                        ? 'Ocultar respuestas'
                                        : `${replyCount} ${replyCount === 1 ? 'respuesta' : 'respuestas'}`}
                                    </span>
                                    {isRepliesExpanded ? (
                                      <ChevronUp className="h-3 w-3" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" />
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>

                          {isRepliesExpanded && hasReplies && (
                            <div className="mt-3 ml-10 sm:ml-14 pl-3 border-l-2 border-black/[0.08] dark:border-white/15 space-y-3 pt-1">
                              {comment.replies!.map((reply) => (
                                <div key={reply.id} className="flex items-start gap-2.5 pt-1.5">
                                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E5E5E5] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] font-bold text-[10px] uppercase overflow-hidden">
                                    {reply.authorProfileImageUrl ? (
                                      <img
                                        src={reply.authorProfileImageUrl}
                                        alt={reply.authorName}
                                        referrerPolicy="no-referrer"
                                        className="h-full w-full object-cover"
                                      />
                                    ) : (
                                      reply.authorName.slice(0, 1)
                                    )}
                                  </div>

                                  <div className="flex-1 space-y-0.5 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="text-[12px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                                        {reply.authorName}
                                      </span>
                                      <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                                        {reply.publishedAt}
                                      </span>
                                    </div>

                                    <p className="text-[13px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed whitespace-pre-wrap break-words">
                                      <FormattedYouTubeText
                                        text={reply.text}
                                        detectTimestamps
                                        onTimestampClick={handleSeekToTimestamp}
                                        showExternalIcon
                                      />
                                    </p>

                                    <div className="flex items-center gap-1.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] pt-0.5">
                                      <ThumbsUp className="h-3 w-3 text-[#606060] dark:text-[#AAAAAA]" />
                                      <span>{reply.likeCount}</span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {hasMoreComments && (
                      <div className="pt-4 flex flex-col items-center gap-2">
                        {commentsLoadMoreError && (
                          <p className="text-xs text-[#CC0000] dark:text-[#FF8983] text-center">
                            {commentsLoadMoreError}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={handleLoadMoreComments}
                          disabled={isLoadingMoreComments}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-5 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors disabled:opacity-60 cursor-pointer"
                        >
                          {isLoadingMoreComments ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                              <span>Cargando más comentarios...</span>
                            </>
                          ) : (
                            <>
                              <span>Mostrar más comentarios</span>
                              <ChevronDown className="h-4 w-4" />
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!isLoadingComments && comments.length === 0 && (
                  <div className="py-8 text-center space-y-2.5">
                    {commentsError ? (
                      <>
                        <p className="text-xs text-[#CC0000] dark:text-[#FF8983] font-medium">
                          {commentsError}
                        </p>
                        <button
                          type="button"
                          onClick={() => setCommentsReloadTick((t) => t + 1)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3.5 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                        >
                          Reintentar carga de comentarios
                        </button>
                      </>
                    ) : (
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                        {commentsDisabled
                          ? 'Los comentarios están deshabilitados por el creador en este video.'
                          : 'Este video aún no tiene comentarios.'}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          )}
          </div>
        </div>

        {/* COLUMNA DERECHA: LISTA COMPLETA DE REPRODUCCIÓN (si aplica) + VIDEOS RELACIONADOS AL FINAL */}
        <aside
          className={
            isDefaultMobileMinimized || isDefaultMobileFullscreen
              ? 'hidden'
              : isDefaultMobilePortraitExpanded
              ? 'w-full shrink-0 px-3.5 pt-2 pb-28 space-y-4'
              : 'w-full lg:w-[380px] xl:w-[402px] shrink-0 space-y-4'
          }
        >
          {activePlaylist && activePlaylist.items.length > 0 && (
            <div className="rounded-xl border border-black/[0.08] bg-white p-3.5 space-y-3 dark:border-white/10 dark:bg-[#181818]">
              <div className="space-y-2.5 pb-3 border-b border-black/[0.06] dark:border-white/10">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className="flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-sm shrink-0"
                    style={{ backgroundColor: activePlaylist.color || '#0F0F0F' }}
                  >
                    <ListMusic className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading truncate">
                        {activePlaylist.name}
                      </h3>
                      {isReorderingPlaylist && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA] truncate">
                      {effectivePlaylistIndex >= 0
                        ? `Reproduciendo ${effectivePlaylistIndex + 1} de ${activePlaylist.items.length}`
                        : `${activePlaylist.items.length} videos en esta lista`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePlaylistPrev}
                    disabled={activePlaylist.items.length <= 1}
                    className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] disabled:opacity-40 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-2.5 py-1 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                  >
                    <SkipBack className="h-3 w-3" />
                    <span>Anterior</span>
                  </button>

                  <button
                    type="button"
                    onClick={handlePlaylistNext}
                    disabled={activePlaylist.items.length <= 1}
                    className="inline-flex items-center gap-1 rounded-full bg-[#0F0F0F] hover:bg-[#272727] disabled:opacity-40 dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F] px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <span>Siguiente</span>
                    <SkipForward className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPlaylistShuffle((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-all cursor-pointer ${
                      isPlaylistShuffle
                        ? 'bg-[#0F0F0F] text-white dark:bg-[#CC0000]'
                        : 'bg-[#F2F2F2] text-[#606060] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F]'
                    }`}
                  >
                    <Shuffle className="h-3 w-3" />
                    <span>Aleatorio</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsPlaylistAutoplay((prev) => !prev)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-all cursor-pointer ${
                      isPlaylistAutoplay
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
                        : 'bg-[#F2F2F2] text-[#606060] border-transparent hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F]'
                    }`}
                  >
                    <Repeat className="h-3 w-3" />
                    <span>Continuo: {isPlaylistAutoplay ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {activePlaylist.items.map((item, idx) => {
                  const isCurrent = idx === effectivePlaylistIndex;
                  const isDragging = draggedPlaylistIdx === idx;
                  const isDropTarget =
                    dragOverPlaylistIdx === idx &&
                    draggedPlaylistIdx !== null &&
                    draggedPlaylistIdx !== idx;

                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      draggable
                      onDragStart={(e) => {
                        setDraggedPlaylistIdx(idx);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(idx));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverPlaylistIdx !== idx) {
                          setDragOverPlaylistIdx(idx);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverPlaylistIdx === idx) {
                          setDragOverPlaylistIdx(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from =
                          draggedPlaylistIdx ?? Number(e.dataTransfer.getData('text/plain'));
                        setDraggedPlaylistIdx(null);
                        setDragOverPlaylistIdx(null);
                        if (!Number.isNaN(from)) {
                          void handleReorderPlaylistItems(from, idx);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedPlaylistIdx(null);
                        setDragOverPlaylistIdx(null);
                      }}
                      onClick={() => handleSelectPlaylistIndex(idx)}
                      className={`group flex items-center justify-between gap-2 p-2 rounded-xl border transition-all cursor-pointer select-none ${
                        isDragging
                          ? 'opacity-50 border-dashed border-[#0F0F0F] dark:border-white/40'
                          : isDropTarget
                          ? 'border-[#0F0F0F] ring-2 ring-black/15 bg-[#F2F2F2] dark:border-white/30 dark:ring-white/20 dark:bg-[#272727]'
                          : isCurrent
                          ? 'border-black/15 bg-[#F2F2F2] dark:border-white/15 dark:bg-[#272727]'
                          : 'border-transparent bg-white hover:bg-[#F2F2F2]/70 dark:bg-[#181818] dark:hover:bg-[#272727]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <span
                          onClick={(e) => e.stopPropagation()}
                          title="Arrastrar para reordenar"
                          className="text-neutral-400 hover:text-[#0F0F0F] dark:text-[#717171] dark:hover:text-[#F1F1F1] cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="h-3.5 w-3.5" />
                        </span>

                        <div className="w-5 text-center font-mono text-[11px] font-bold shrink-0">
                          {isCurrent ? (
                            <Play className="h-3 w-3 text-[#0F0F0F] dark:text-[#F1F1F1] fill-current mx-auto" />
                          ) : (
                            <span className="text-[#606060] dark:text-[#AAAAAA]">{idx + 1}</span>
                          )}
                        </div>

                        <div className="relative h-11 w-20 rounded-md overflow-hidden bg-neutral-900 shrink-0">
                          <img
                            src={
                              item.thumbnailUrl ||
                              `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`
                            }
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          {item.durationText && item.durationText !== '0:00' && (
                            <span className="absolute bottom-0.5 right-0.5 rounded bg-black/80 px-1 py-0.5 text-[9px] font-mono text-white leading-none">
                              {item.durationText}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <h4
                            className={`text-xs font-semibold leading-snug line-clamp-2 ${
                              isCurrent
                                ? 'text-[#0F0F0F] dark:text-white'
                                : 'text-[#0F0F0F] dark:text-[#F1F1F1]'
                            }`}
                          >
                            {item.title}
                          </h4>
                          <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                            {item.channelTitle}
                          </p>
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleReorderPlaylistItems(idx, idx - 1);
                          }}
                          title="Subir en la lista"
                          aria-label="Subir en la lista"
                          className="p-1 rounded-md border border-black/10 bg-white hover:bg-[#F2F2F2] text-[#606060] hover:text-[#0F0F0F] disabled:opacity-30 disabled:pointer-events-none dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>

                        <button
                          type="button"
                          disabled={idx === activePlaylist.items.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleReorderPlaylistItems(idx, idx + 1);
                          }}
                          title="Bajar en la lista"
                          aria-label="Bajar en la lista"
                          className="p-1 rounded-md border border-black/10 bg-white hover:bg-[#F2F2F2] text-[#606060] hover:text-[#0F0F0F] disabled:opacity-30 disabled:pointer-events-none dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Videos relacionados (siempre al final, debajo de comentarios y playlist si existe) */}
          <div className="space-y-3">
            {isDefaultMobileView ? (
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-black/[0.06] dark:border-white/10">
                <span className="text-sm font-semibold text-[#0F0F0F] dark:text-white">
                  Siguiente
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoplayNext}
                  onClick={() => handleToggleAutoplayNext(!autoplayNext)}
                  className="flex items-center gap-2 cursor-pointer"
                >
                  <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                    Reproducir automáticamente
                  </span>
                  <span
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      autoplayNext
                        ? 'bg-[#0F0F0F] dark:bg-[#CC0000]'
                        : 'bg-neutral-300 dark:bg-[#3F3F3F]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        autoplayNext ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </span>
                </button>
              </div>
            ) : (
              activePlaylist &&
              activePlaylist.items.length > 0 && (
                <div className="pt-1 border-t border-black/[0.06] dark:border-white/10">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                    Videos relacionados
                  </h3>
                </div>
              )
            )}

            {/* Chips de filtro de videos relacionados */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setRelatedFilter('all')}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-[14px] font-medium transition-colors cursor-pointer ${
                  relatedFilter === 'all'
                    ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                }`}
              >
                Todos
              </button>
              <button
                type="button"
                onClick={() => setRelatedFilter('channel')}
                className={`shrink-0 rounded-lg px-3 py-1.5 text-[14px] font-medium transition-colors cursor-pointer truncate max-w-[200px] ${
                  relatedFilter === 'channel'
                    ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                }`}
              >
                De {activeChannelName}
              </button>
            </div>

            {isLoadingRelated ? (
              <div className="space-y-2.5">
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <div key={idx} className="flex gap-2.5 animate-pulse">
                    <div className="w-[168px] aspect-video rounded-lg bg-[#F2F2F2] dark:bg-[#272727] shrink-0" />
                    <div className="flex-1 space-y-2 py-1">
                      <div className="h-3.5 bg-[#F2F2F2] dark:bg-[#272727] rounded w-11/12" />
                      <div className="h-3.5 bg-[#F2F2F2] dark:bg-[#272727] rounded w-3/4" />
                      <div className="h-3 bg-[#F2F2F2] dark:bg-[#272727] rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredRelatedVideos.length === 0 ? (
              <div className="rounded-xl bg-[#F8F8F8] dark:bg-[#181818] p-6 text-center text-xs text-[#606060] dark:text-[#AAAAAA]">
                {relatedFilter === 'channel'
                  ? 'No se encontraron más videos de este canal en las sugerencias.'
                  : 'No hay videos relacionados disponibles para este video.'}
              </div>
            ) : (
              <div className="space-y-2">
                {filteredRelatedVideos.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => setCurrentVideo(rel)}
                    className="w-full flex items-start gap-2 rounded-xl py-0.5 text-left transition-colors cursor-pointer group"
                  >
                    <div className="relative w-40 sm:w-[168px] aspect-video rounded-lg overflow-hidden bg-[#F2F2F2] dark:bg-[#272727] shrink-0">
                      <img
                        src={
                          rel.thumbnailUrl ||
                          `https://i.ytimg.com/vi/${rel.id}/hqdefault.jpg`
                        }
                        alt={rel.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                      />
                      {rel.durationText && rel.durationText !== '0:00' && (
                        <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 text-[11px] font-medium text-white tabular-nums leading-none">
                          {rel.durationText}
                        </span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 space-y-0.5 pt-0.5">
                      <h4 className="text-[14px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] leading-[20px] line-clamp-2">
                        {rel.title}
                      </h4>
                      <p className="text-[12px] text-[#606060] dark:text-[#AAAAAA] truncate pt-0.5">
                        {rel.channelTitle}
                      </p>
                      {(rel.viewCountText || rel.publishedAt) && (
                        <p className="text-[12px] text-[#606060] dark:text-[#AAAAAA] truncate tabular-nums">
                          {[rel.viewCountText, rel.publishedAt].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>

                    <span className="shrink-0 pt-0.5 text-[#0F0F0F]/70 dark:text-[#AAAAAA] opacity-75 group-hover:opacity-100">
                      <MoreVertical className="h-4 w-4" />
                    </span>
                  </button>
                ))}

                {hasMoreRelated && relatedFilter === 'all' && (
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleLoadMoreRelated}
                      disabled={isLoadingMoreRelated}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-black/10 bg-white hover:bg-[#F2F2F2] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-4 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors disabled:opacity-60 cursor-pointer"
                    >
                      {isLoadingMoreRelated ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                          <span>Cargando más videos...</span>
                        </>
                      ) : (
                        <>
                          <span>Mostrar más videos relacionados</span>
                          <ChevronDown className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Botones flotantes inferiores en vista móvil por defecto: Casita (Inicio + PiP) y Menú (Atrás / Buscar) */}
      {isDefaultMobilePortraitExpanded && (
        <DefaultMobileBottomFabs
          onGoHome={() => {
            if (onGoHome) {
              onGoHome();
            } else {
              onBackToResults();
            }
          }}
          onBackToResults={onBackToResults}
          onNavigateToSearch={(searchTerm?: string) => {
            if (onNavigateToSearch) {
              onNavigateToSearch(searchTerm);
            } else {
              onBackToResults();
            }
          }}
        />
      )}

      {/* Modal para Añadir a Lista de Reproducción */}
      {playlistModalEl}

      {/* Toast Flotante PAU */}
      {pauToastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl bg-[#1C1C1C] dark:bg-[#212121] text-white px-4 py-3 text-xs font-semibold shadow-xl border border-white/10 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{pauToastMessage}</span>
        </div>
      )}

      {/* Modal Seguro de Confirmación Previo al Análisis */}
      {isConfirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl border border-black/10 bg-white p-6 shadow-2xl space-y-4 dark:border-white/10 dark:bg-[#212121]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="space-y-1.5 flex-1">
                <h4 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                  ¿Confirmar análisis de comentarios con IA?
                </h4>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Estás a punto de enviar comentarios a Gemini con el modelo{' '}
                  <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-semibold">
                    {AVAILABLE_GEMINI_MODELS.find((m) => m.id === selectedGeminiModel)?.name || selectedGeminiModel}
                  </strong>.
                </p>

                <div className="rounded-xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-[#606060] dark:text-[#AAAAAA]">
                    <span>Prompt y Versión:</span>
                    <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-mono text-xs">
                      {pauPrompts.find((p) => p.id === selectedPromptId)?.title || 'Detector PAU'}{' '}
                      <span className="text-[#0F0F0F] dark:text-[#3EA6FF] font-bold">
                        ({pauPrompts.find((p) => p.id === selectedPromptId)?.version || 'v2.0'})
                      </span>
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[#606060] dark:text-[#AAAAAA]">
                    <span>Cantidad seleccionada:</span>
                    <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-mono">
                      {pauLimit === 'all' ? 'Todos los comentarios disponibles' : `Primeros ${pauLimit} comentarios`}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[#606060] dark:text-[#AAAAAA]">
                    <span>Filtros aplicados:</span>
                    <span className="text-[#0F0F0F] dark:text-[#F1F1F1]">Limpieza de spam, links y duplicados</span>
                  </div>
                </div>

                {previousAnalysisInfo && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-[#272727] dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                    <p className="leading-relaxed">
                      Ya realizaste un análisis previo de este video el <strong>{previousAnalysisInfo.dateText}</strong>. ¿Deseas volver a hacerlo? Al confirmar, se guardará como un nuevo registro fechado en <strong>Salidas prompt</strong>.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-black/[0.06] dark:border-white/10">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                className="rounded-full border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-[#606060] hover:bg-[#F2F2F2] hover:text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleRunPauAnalysis}
                className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2 text-xs font-semibold transition-all shadow-2xs cursor-pointer flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Confirmar y Analizar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Post-Análisis: Ver ahora o Ver después */}
      {showPostAnalysisModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl border border-black/10 bg-white p-6 shadow-2xl space-y-4 dark:border-white/10 dark:bg-[#212121] text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-[#272727] dark:text-emerald-400 shadow-xs">
              <CheckCircle2 className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h4 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                ¡Análisis de comentarios realizado con éxito!
              </h4>
              <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed max-w-sm mx-auto">
                El Detector PAU ha estructurado el avatar del cliente ideal, los dolores reales y las oportunidades comerciales para este video. El resultado ya quedó guardado en tu base de datos local.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-3 border-t border-black/[0.06] dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setShowPostAnalysisModal(false);
                  showPauToast('Análisis guardado en Salidas prompt para consultar cuando desees');
                }}
                className="w-full sm:w-auto rounded-full border border-black/10 bg-white px-4 py-2.5 text-xs font-semibold text-[#606060] hover:bg-[#F2F2F2] hover:text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                Ver después
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPostAnalysisModal(false);
                  setIsViewingPauResults(true);
                }}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2.5 text-xs font-semibold transition-all shadow-2xs cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Ver ahora</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dedicado del Detector PAU con Gemini (Fallback) */}
      <PauDetectorModal
        isOpen={isPauModalOpen}
        onClose={() => setIsPauModalOpen(false)}
        result={pauResult}
        onRetry={handleRequestPauAnalysis}
        videoTitle={fullMetadata?.title || currentVideo.title}
        videoId={currentVideo.id}
      />

      {/* Capa bloqueadora total para vista móvil por defecto (oscurecido suave + desbloqueo por doble toque) */}
      {effectiveScreenTouchLocked &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9998] bg-black/50 touch-none select-none overscroll-none"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
            }}
            onTouchStart={(e) => {
              e.stopPropagation();
            }}
            onTouchMove={(e) => {
              e.stopPropagation();
            }}
            onTouchEnd={(e) => {
              e.stopPropagation();
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            aria-label="Pantalla bloqueada al tacto"
          >
            <div
              className={`fixed right-3.5 z-[9999] flex flex-col items-end gap-1.5 ${
                lockedSwitchTop === null ? 'top-24' : ''
              }`}
              style={lockedSwitchTop !== null ? { top: `${lockedSwitchTop}px` } : undefined}
            >
              <button
                type="button"
                role="switch"
                aria-checked={true}
                aria-label="Toca dos veces para desbloquear la pantalla"
                onClick={handleUnlockScreenTap}
                onTouchMove={(e) => {
                  e.stopPropagation();
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-2xl backdrop-blur-md transition-all cursor-pointer ${
                  unlockTapPrompt
                    ? 'border-amber-400/80 bg-[#181818]/95 text-amber-300 ring-2 ring-amber-400/40'
                    : 'border-white/25 bg-[#121212]/90 text-white hover:bg-[#1F1F1F]/95'
                }`}
              >
                {unlockTapPrompt ? (
                  <Unlock className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                ) : (
                  <Lock className="h-3.5 w-3.5 text-white shrink-0" />
                )}
                <span>
                  {unlockTapPrompt ? 'Toca otra vez para desbloquear' : 'Pantalla bloqueada'}
                </span>
                <span
                  aria-hidden="true"
                  className="relative inline-flex h-4 w-7 items-center rounded-full bg-[#CC0000] shrink-0"
                >
                  <span className="inline-block h-3 w-3 translate-x-3.5 transform rounded-full bg-white shadow-2xs" />
                </span>
              </button>
              {!unlockTapPrompt && (
                <span className="rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/85 pointer-events-none">
                  Doble toque en el interruptor para desbloquear
                </span>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
