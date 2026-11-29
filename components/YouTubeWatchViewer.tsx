'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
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
  Captions,
  Settings,
  Maximize2,
  Minimize2,
  MoreVertical,
  Headphones,
  Pause,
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
import { ensureYouTubeIframeApi, YTPlayerInstance } from '@/lib/youtube-iframe-api';
import { formatDuration, parseDurationTextToSeconds } from '@/lib/youtube';
import { useBackgroundAudioBridge } from '@/lib/useBackgroundAudioBridge';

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

// Función auxiliar para formatear texto de descripción con enlaces interactivos
function renderFormattedDescription(text: string) {
  if (!text) return 'Sin descripción detallada disponible para este video.';

  // Expresión regular para detectar URLs (http, https, www)
  const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;

  const lines = text.split('\n');

  return (
    <div className="space-y-1.5 font-sans leading-relaxed text-[14px] text-[#0F0F0F] dark:text-[#F1F1F1] select-text">
      {lines.map((line, lineIdx) => {
        if (!line.trim()) {
          return <div key={lineIdx} className="h-2" />;
        }

        const parts = line.split(urlRegex);

        return (
          <p key={lineIdx} className="break-words">
            {parts.map((part, partIdx) => {
              if (part.match(urlRegex)) {
                const href = part.startsWith('www.') ? `https://${part}` : part;
                return (
                  <a
                    key={partIdx}
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#065FD4] dark:text-[#3EA6FF] font-normal hover:underline inline-flex items-center gap-0.5 mx-0.5 cursor-pointer"
                  >
                    <span>{part}</span>
                    <ExternalLink className="h-2.5 w-2.5 inline-block opacity-70" />
                  </a>
                );
              }

              // Detectar timestamps como 02:15 o 1:20:45
              const timestampRegex = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;
              if (timestampRegex.test(part)) {
                const subParts = part.split(timestampRegex);
                return (
                  <span key={partIdx}>
                    {subParts.map((sub, sIdx) => {
                      if (sub.match(timestampRegex)) {
                        return (
                          <span
                            key={sIdx}
                            className="text-[#065FD4] dark:text-[#3EA6FF] font-mono font-medium mx-0.5"
                          >
                            {sub}
                          </span>
                        );
                      }
                      return sub;
                    })}
                  </span>
                );
              }

              return part;
            })}
          </p>
        );
      })}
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

  const { activeSkin, isLandscape, isYoutubeMobileSkinActive, isReproductorMobileSkinActive } =
    useMobilePlayerSkin();
  const [relatedVideos, setRelatedVideos] = useState<YouTubeSearchResultItem[]>([]);
  const [isLoadingRelated, setIsLoadingRelated] = useState<boolean>(false);
  const [hasMoreRelated, setHasMoreRelated] = useState<boolean>(false);
  const [isLoadingMoreRelated, setIsLoadingMoreRelated] = useState<boolean>(false);
  const [autoplayNext, setAutoplayNext] = useState<boolean>(false);
  const currentVideoIdRef = useRef<string>(currentVideo.id);
  useEffect(() => {
    currentVideoIdRef.current = currentVideo.id;
  }, [currentVideo.id]);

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

  // Reproductor YT.Player para Skin Predeterminada (soporta detección de ENDED -> siguiente video de playlist)
  const desktopPlayerContainerRef = useRef<HTMLDivElement | null>(null);
  const desktopPlayerWrapperRef = useRef<HTMLDivElement | null>(null);
  const desktopYtPlayerRef = useRef<YTPlayerInstance | null>(null);
  const desktopLoadedVideoIdRef = useRef<string | null>(null);
  const [desktopYtReady, setDesktopYtReady] = useState(false);
  const [ccEnabled, setCcEnabled] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isPlayerSettingsOpen, setIsPlayerSettingsOpen] = useState(false);
  const [isPlayerFullscreen, setIsPlayerFullscreen] = useState(false);
  const [isDefaultPlaying, setIsDefaultPlaying] = useState(true);
  const [relatedFilter, setRelatedFilter] = useState<'all' | 'channel'>('all');
  const handlePlaylistEndedNextRef = useRef(handlePlaylistEndedNext);
  handlePlaylistEndedNextRef.current = handlePlaylistEndedNext;

  useEffect(() => {
    const onFsChange = () => {
      setIsPlayerFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleCaptions = () => {
    const next = !ccEnabled;
    setCcEnabled(next);
    const player = desktopYtPlayerRef.current;
    if (player) {
      try {
        if (next) {
          player.loadModule?.('captions');
          player.setOption?.('captions', 'track', { languageCode: 'es' });
        } else {
          player.unloadModule?.('captions');
        }
      } catch {
        // ignore if player module not yet available
      }
    }
  };

  const handleChangePlaybackRate = (rate: number) => {
    setPlaybackRate(rate);
    setIsPlayerSettingsOpen(false);
    try {
      desktopYtPlayerRef.current?.setPlaybackRate?.(rate);
    } catch {
      // ignore
    }
  };

  const handleTogglePlayerFullscreen = async () => {
    const el = desktopPlayerContainerRef.current;
    if (!el) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await el.requestFullscreen();
      }
    } catch {
      // ignore fullscreen restrictions in iframe
    }
  };

  useEffect(() => {
    if (isYoutubeMobileSkinActive || isReproductorMobileSkinActive || isViewingPauResults) return;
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
          },
          onStateChange: (event) => {
            // YT.PlayerState.ENDED === 0, PLAYING === 1, PAUSED === 2, BUFFERING === 3
            if (event.data === 1 || event.data === 3) {
              setIsDefaultPlaying(true);
            } else if (event.data === 2 || event.data === 0) {
              setIsDefaultPlaying(false);
            }
            if (event.data === 0) {
              handlePlaylistEndedNextRef.current();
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
  }, [isYoutubeMobileSkinActive, isReproductorMobileSkinActive, isViewingPauResults]);

  const isDefaultPlayerEnabled =
    !isYoutubeMobileSkinActive && !isReproductorMobileSkinActive && !isViewingPauResults;

  const {
    isBackgroundAudioActive,
    isAudioMasterActive,
    audioOnlyMode,
    audioStatus,
    toggleAudioOnlyMode,
    retryAudioMaster,
    notifyExplicitPause,
    notifyExplicitPlay,
    getAudioResumeTime,
  } = useBackgroundAudioBridge({
    enabled: isDefaultPlayerEnabled,
    videoId: currentVideo.id,
    title: currentVideo.title,
    channelTitle: currentVideo.channelTitle || 'Canal de YouTube',
    thumbnailUrl: currentVideo.thumbnailUrl,
    durationSec: parseDurationTextToSeconds(currentVideo.durationText) || 0,
    ytPlayerRef: desktopYtPlayerRef,
    ytReady: desktopYtReady,
    isPlaying: isDefaultPlaying,
    onSyncForegroundState: (_timeSec, playing) => {
      setIsDefaultPlaying(playing);
    },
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
    onTrackEndedInBackground: () => {
      if (handlePlaylistEndedNextRef.current()) {
        return;
      }
      if (autoplayNext && relatedVideos[0]) {
        setCurrentVideo(relatedVideos[0]);
      }
    },
  });

  useEffect(() => {
    if (isYoutubeMobileSkinActive || isReproductorMobileSkinActive || isBackgroundAudioActive) return;
    if (desktopLoadedVideoIdRef.current === currentVideo.id) return;
    desktopLoadedVideoIdRef.current = currentVideo.id;
    if (desktopYtReady && desktopYtPlayerRef.current?.loadVideoById) {
      const startSec = Math.floor(getAudioResumeTime());
      desktopYtPlayerRef.current.loadVideoById(
        startSec > 1 ? { videoId: currentVideo.id, startSeconds: startSec } : currentVideo.id
      );
    }
  }, [
    currentVideo.id,
    desktopYtReady,
    isYoutubeMobileSkinActive,
    isReproductorMobileSkinActive,
    isBackgroundAudioActive,
    getAudioResumeTime,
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
    if ((isReproductorMobileSkinActive || isYoutubeMobileSkinActive) && isMinimized) return;
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTo({ top: 0, behavior: 'instant' });
  }, [currentVideo.id, isReproductorMobileSkinActive, isYoutubeMobileSkinActive, isMinimized]);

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
    // 'top': Principales / Destacados por número de 'me gusta'
    return list.sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0));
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

  const activeChannelName = fullMetadata?.channelTitle || currentVideo.channelTitle || 'Canal';
  const filteredRelatedVideos =
    relatedFilter === 'channel'
      ? relatedVideos.filter(
          (r) => r.channelTitle.toLowerCase() === activeChannelName.toLowerCase()
        )
      : relatedVideos;

  return (
    <div className="space-y-3 w-full">
      {/* 1. Barra superior discreta de retorno */}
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

      {/* DISEÑO 2 COLUMNAS ESTILO IMAGEN 2 (YouTube Watch PC) */}
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* COLUMNA PRINCIPAL (IZQUIERDA): Reproductor + Título + Canal + Descripción + PAU + Comentarios */}
        <div className="flex-1 min-w-0 w-full space-y-3">
          {/* 2. REPRODUCTOR CON CONTROLES DISCRETOS AL HOVER (CC, Configuración y Maximizar) */}
          <div
            ref={desktopPlayerContainerRef}
            className="group relative aspect-video w-full rounded-xl overflow-hidden bg-black"
          >
            <div
              ref={desktopPlayerWrapperRef}
              className="absolute inset-0 h-full w-full bg-black [&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full [&_iframe]:border-0"
            />

            {/* Portada limpia cuando está activo el modo Solo Audio */}
            {audioOnlyMode && (
              <div className="absolute inset-0 z-15 flex flex-col items-center justify-center bg-black/85 backdrop-blur-md p-4 text-center">
                <img
                  src={currentVideo.thumbnailUrl || `https://i.ytimg.com/vi/${currentVideo.id}/hqdefault.jpg`}
                  alt={currentVideo.title}
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 h-full w-full object-cover opacity-25 blur-sm pointer-events-none"
                />
                <div className="relative z-10 flex flex-col items-center gap-3 max-w-sm">
                  <button
                    type="button"
                    onClick={() => {
                      if (isDefaultPlaying) {
                        notifyExplicitPause();
                        setIsDefaultPlaying(false);
                      } else {
                        notifyExplicitPlay();
                        setIsDefaultPlaying(true);
                      }
                    }}
                    aria-label={isDefaultPlaying ? 'Pausar audio' : 'Reproducir audio'}
                    className="flex h-14 w-14 items-center justify-center rounded-full bg-[#CC0000] hover:bg-[#B00000] text-white shadow-xl transition-transform active:scale-95 cursor-pointer"
                  >
                    {isDefaultPlaying ? (
                      <Pause className="h-6 w-6 fill-current" />
                    ) : (
                      <Play className="h-6 w-6 fill-current ml-0.5" />
                    )}
                  </button>
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-400 flex items-center justify-center gap-1.5">
                      <Headphones className="h-3.5 w-3.5" />
                      <span>Modo Solo Audio · 2º plano activo</span>
                    </p>
                    <p className="text-xs text-white/80 line-clamp-1">
                      {fullMetadata?.title || currentVideo.title}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={toggleAudioOnlyMode}
                    className="rounded-full bg-white/15 hover:bg-white/25 border border-white/20 px-4 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer"
                  >
                    Volver a ver video
                  </button>
                </div>
              </div>
            )}

            {/* Aviso táctil discreto solo si el navegador móvil pidió un toque para activar 2º plano */}
            {audioStatus === 'needs_tap' && !audioOnlyMode && (
              <button
                type="button"
                onClick={retryAudioMaster}
                className="absolute bottom-14 left-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/80 hover:bg-black border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md cursor-pointer"
              >
                <Headphones className="h-3.5 w-3.5 text-amber-400" />
                <span>Toca para asegurar audio con pantalla apagada</span>
              </button>
            )}

            {/* Controles rápidos visibles al pasar el cursor (mantiene limpio el video en reposo como Imagen 2) */}
            <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
              <button
                type="button"
                onClick={toggleAudioOnlyMode}
                title={
                  audioOnlyMode
                    ? 'Volver a mostrar video'
                    : isAudioMasterActive
                    ? 'Audio en 2º plano listo · Activar modo Solo Audio'
                    : 'Activar modo Solo Audio'
                }
                aria-label="Modo Solo Audio"
                className={`relative flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer ${
                  audioOnlyMode
                    ? 'bg-[#CC0000] text-white'
                    : 'bg-black/65 hover:bg-black/85 text-white/95'
                }`}
              >
                <Headphones className="h-4 w-4" />
                <span className="hidden sm:inline text-[11px]">
                  {audioOnlyMode ? 'Solo audio' : 'Audio'}
                </span>
                {isAudioMasterActive && !audioOnlyMode && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>

              <button
                type="button"
                onClick={handleToggleCaptions}
                title={ccEnabled ? 'Desactivar subtítulos' : 'Activar subtítulos'}
                aria-label="Subtítulos"
                className={`flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold backdrop-blur-md transition-colors cursor-pointer ${
                  ccEnabled
                    ? 'bg-[#FF0000] text-white'
                    : 'bg-black/65 hover:bg-black/85 text-white/95'
                }`}
              >
                <Captions className="h-4 w-4" />
                <span className="hidden sm:inline text-[11px]">CC</span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsPlayerSettingsOpen((prev) => !prev)}
                  title="Configuración del reproductor"
                  aria-label="Configuración del reproductor"
                  className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 hover:bg-black/85 text-white/95 backdrop-blur-md transition-colors cursor-pointer"
                >
                  <Settings className="h-4 w-4" />
                </button>

                {isPlayerSettingsOpen && (
                  <div className="absolute right-0 top-10 z-30 w-48 rounded-xl border border-white/15 bg-[#1C1C1C]/95 backdrop-blur-md p-2 text-white shadow-xl space-y-1.5">
                    <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                      Velocidad ({playbackRate}x)
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {[0.75, 1, 1.25, 1.5, 1.75, 2].map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => handleChangePlaybackRate(rate)}
                          className={`rounded-lg py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            playbackRate === rate
                              ? 'bg-[#FF0000] text-white'
                              : 'bg-white/10 hover:bg-white/20 text-neutral-200'
                          }`}
                        >
                          {rate}x
                        </button>
                      ))}
                    </div>
                    <div className="border-t border-white/10 pt-1.5 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          handleToggleCaptions();
                          setIsPlayerSettingsOpen(false);
                        }}
                        className="w-full flex items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-medium hover:bg-white/10 cursor-pointer"
                      >
                        <span>Subtítulos (CC)</span>
                        <span className={ccEnabled ? 'text-emerald-400 font-bold' : 'text-neutral-400'}>
                          {ccEnabled ? 'ON' : 'OFF'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          toggleAudioOnlyMode();
                          setIsPlayerSettingsOpen(false);
                        }}
                        className="w-full flex items-center justify-between rounded-lg px-2 py-1.5 text-[11px] font-medium hover:bg-white/10 cursor-pointer"
                      >
                        <span>Modo Solo Audio</span>
                        <span className={audioOnlyMode ? 'text-emerald-400 font-bold' : 'text-neutral-400'}>
                          {audioOnlyMode ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleTogglePlayerFullscreen()}
                title={isPlayerFullscreen ? 'Salir de pantalla completa' : 'Maximizar reproductor'}
                aria-label="Maximizar reproductor"
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-black/65 hover:bg-black/85 text-white/95 backdrop-blur-md transition-colors cursor-pointer"
              >
                {isPlayerFullscreen ? (
                  <Minimize2 className="h-4 w-4" />
                ) : (
                  <Maximize2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {/* 3. TÍTULO Y DATOS DEL CANAL (Monocromático estilo Imagen 2, sin Me gusta / Compartir) */}
          <div className="space-y-3">
            <h1 className="text-[18px] sm:text-[20px] font-bold text-[#0F0F0F] dark:text-white font-heading leading-[28px]">
              {fullMetadata?.title || currentVideo.title}
            </h1>

            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Fila única de usuario / canal */}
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
                className={`flex items-center gap-3 min-w-0 ${onOpenChannel ? 'cursor-pointer group' : ''}`}
                title={onOpenChannel ? `Ver canal de ${activeChannelName}` : undefined}
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1] font-bold text-sm shrink-0 group-hover:bg-[#D9D9D9] dark:group-hover:bg-[#3F3F3F] transition-colors">
                  <User className="h-5 w-5 text-[#606060] dark:text-[#F1F1F1]" />
                </div>
                <div className="min-w-0">
                  <span className="text-[16px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] block truncate leading-tight">
                    {activeChannelName}
                  </span>
                  <span className="text-[12px] text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1 mt-0.5">
                    <span>Canal de YouTube</span>
                    {onOpenChannel && (
                      <span className="text-[12px] text-[#606060] group-hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:group-hover:text-white font-medium">
                        · Ver canal
                      </span>
                    )}
                  </span>
                </div>
              </div>

              {/* Acciones propias del Toolkit en píldoras #F2F2F2 monocromáticas */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleFavorite}
                  disabled={isSavingFavorite}
                  className={`inline-flex items-center gap-1.5 px-4 h-9 rounded-full text-[14px] font-medium transition-all cursor-pointer ${
                    isFavorite
                      ? 'bg-[#0F0F0F] text-white hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9]'
                      : 'bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                  }`}
                  title={isFavorite ? 'Quitar de Favoritos' : 'Agregar a tus videos favoritos'}
                >
                  <Star className={`h-4 w-4 ${isFavorite ? 'fill-current text-amber-400 dark:text-amber-500' : 'text-[#0F0F0F] dark:text-[#F1F1F1]'}`} />
                  <span>{isFavorite ? 'En Favoritos' : 'Favorito'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenPlaylistModal}
                  className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[14px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                  title="Añadir este video a una lista de reproducción continua"
                >
                  <ListPlus className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span>Guardar en lista</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyVideoLink}
                  title="Copiar enlace directo de este video"
                  className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[14px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                >
                  {copiedVideoLink ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 stroke-[2.5]" />
                      <span className="text-emerald-600 dark:text-emerald-400">¡Copiado!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                      <span>Copiar enlace</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={audioStatus === 'needs_tap' ? retryAudioMaster : toggleAudioOnlyMode}
                  title={
                    audioStatus === 'needs_tap'
                      ? 'Toca para asegurar reproducción con pantalla apagada'
                      : audioOnlyMode
                      ? 'Volver a ver video'
                      : isAudioMasterActive
                      ? 'Audio en 2º plano activo (toca para modo Solo Audio)'
                      : 'Modo Solo Audio (2º plano)'
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${
                    audioOnlyMode
                      ? 'bg-[#0F0F0F] text-white hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9]'
                      : 'bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  <Headphones className="h-4 w-4" />
                  <span>
                    {audioOnlyMode
                      ? 'Solo audio'
                      : audioStatus === 'needs_tap'
                      ? 'Activar 2º plano'
                      : 'Solo audio'}
                  </span>
                  {isAudioMasterActive && !audioOnlyMode && (
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 rounded-full bg-emerald-500 shrink-0"
                    />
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
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] tabular-nums">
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
                  <span className="inline-flex items-center gap-1 text-[11px] font-normal text-[#606060] dark:text-[#AAAAAA]">
                    <Loader2 className="h-3 w-3 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Cargando detalles...</span>
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsDescExpanded(!isDescExpanded)}
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-[#0F0F0F] dark:text-white hover:underline cursor-pointer"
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
                {renderFormattedDescription(descriptionText)}
              </div>
            </div>

            {/* Etiquetas colapsables junto a la descripción */}
            {displayTags.length > 0 && (
              <div className="pt-2 border-t border-black/[0.06] dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1 mr-1 shrink-0">
                    <Tag className="h-3 w-3 text-[#606060] dark:text-[#AAAAAA]" />
                    <span>Etiquetas:</span>
                  </span>
                  {displayTags.slice(0, isDescExpanded ? displayTags.length : 6).map((t, idx) => (
                    <span
                      key={`${t}-${idx}`}
                      className="rounded-md bg-white dark:bg-[#181818] px-2 py-0.5 text-[11px] font-medium text-[#065FD4] dark:text-[#3EA6FF]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleCopyTags}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white hover:bg-neutral-50 dark:bg-[#181818] dark:hover:bg-[#3F3F3F] text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0 cursor-pointer"
                >
                  {copiedTags ? <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedTags ? 'Copiadas' : 'Copiar etiquetas'}</span>
                </button>
              </div>
            )}
          </div>

          {/* 5. DETECTOR DE PROBLEMAS URGENTES PAU (IA) - Color sólido neutro sin degradado */}
          <div className="rounded-xl border border-black/[0.08] bg-[#F8F8F8] p-4 sm:p-5 dark:border-white/10 dark:bg-[#181818] flex flex-col gap-3.5">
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

          {/* 6. SECCIÓN DE COMENTARIOS Y AUDIENCIA (Fondo continuo #0F0F0F estilo YouTube) */}
          <div className="bg-white pt-3 space-y-4 dark:bg-[#0F0F0F] dark:pt-3">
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
                              <div className="flex items-center gap-2">
                                <span className="text-[13px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                                  {comment.authorName}
                                </span>
                                <span className="text-[12px] text-[#606060] dark:text-[#AAAAAA]">
                                  {comment.publishedAt}
                                </span>
                              </div>

                              <p className="text-[14px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-[20px] whitespace-pre-wrap">
                                {comment.text}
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

                                    <p className="text-[13px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed whitespace-pre-wrap">
                                      {reply.text}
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
        </div>

        {/* COLUMNA DERECHA: LISTA COMPLETA DE REPRODUCCIÓN (si aplica) + VIDEOS RELACIONADOS AL FINAL */}
        <aside className="w-full lg:w-[380px] xl:w-[402px] shrink-0 space-y-4">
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

          {/* Videos relacionados (siempre al final, después de la lista de reproducción si existe) */}
          <div className="space-y-3">
            {activePlaylist && activePlaylist.items.length > 0 && (
              <div className="pt-1 border-t border-black/[0.06] dark:border-white/10">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                  Videos relacionados
                </h3>
              </div>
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
    </div>
  );
}
