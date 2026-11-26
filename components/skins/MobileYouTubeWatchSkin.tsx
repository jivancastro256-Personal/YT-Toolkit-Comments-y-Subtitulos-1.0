'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Search,
  Menu,
  X,
  Star,
  ListPlus,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  ThumbsUp,
  CornerDownRight,
  Radio,
  User,
  Loader2,
  ExternalLink,
  CheckCircle2,
  RefreshCw,
  Maximize,
  PictureInPicture2,
  Minimize2,
  Headphones,
} from 'lucide-react';
import {
  YouTubeSearchResultItem,
  YouTubeVideoMetadata,
  YouTubeCommentItem,
} from '@/lib/types';
import { LiveChatDownloader } from '@/components/LiveChatDownloader';
import { getContentRepository } from '@/lib/repository';
import { useMobileMiniPlayer } from '@/components/MobileMiniPlayerContext';

declare global {
  interface Window {
    YT?: {
      Player?: new (
        element: HTMLElement | string,
        options: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById?: (videoId: string) => void;
  getCurrentTime?: () => number;
  pauseVideo?: () => void;
  playVideo?: () => void;
  destroy?: () => void;
}

const ytApiWaiters: Array<() => void> = [];
let ytApiScriptRequested = false;

function ensureYouTubeIframeApi(onReady: () => void) {
  if (typeof window === 'undefined') return;
  if (window.YT && typeof window.YT.Player === 'function') {
    onReady();
    return;
  }

  ytApiWaiters.push(onReady);

  if (!ytApiScriptRequested) {
    ytApiScriptRequested = true;
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') prevReady();
      while (ytApiWaiters.length > 0) {
        const cb = ytApiWaiters.shift();
        if (cb) cb();
      }
    };

    const existingScript = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  }
}

function formatViewsCompact(viewCount?: string, viewCountText?: string): string {
  if (viewCount && /^\d+$/.test(viewCount)) {
    const num = Number(viewCount);
    if (num >= 1_000_000) {
      return `${(num / 1_000_000).toFixed(1).replace(/\.0$/, '')} M de vistas`;
    }
    if (num >= 1_000) {
      return `${(num / 1_000).toFixed(1).replace(/\.0$/, '')} K vistas`;
    }
    return `${num.toLocaleString('es-ES')} vistas`;
  }
  const candidate = (viewCountText || '').trim();
  if (!candidate || candidate === 'Vistas no disponibles') return '';
  return candidate;
}

function renderMobileDescription(text: string) {
  if (!text) return 'Sin descripción disponible para este video.';
  const urlRegex = /(https?:\/\/[^\s]+|www\.[^\s]+)/gi;
  const lines = text.split('\n');

  return (
    <div className="space-y-1.5 text-xs text-[#E5E5E5] leading-relaxed select-text">
      {lines.map((line, lineIdx) => {
        if (!line.trim()) return <div key={lineIdx} className="h-1.5" />;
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
                    className="text-[#3EA6FF] hover:underline inline-flex items-center gap-0.5 mx-0.5"
                  >
                    <span>{part}</span>
                    <ExternalLink className="h-2.5 w-2.5 inline-block opacity-80" />
                  </a>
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

export interface MobileYouTubeWatchSkinProps {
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
  comments: YouTubeCommentItem[];
  sortedComments: YouTubeCommentItem[];
  officialCommentTotal: number;
  isLoadingComments: boolean;
  commentsDisabled: boolean;
  commentsError: string | null;
  commentsViewMode: 'normal' | 'live';
  commentsSortBy: 'top' | 'newest' | 'oldest';
  expandedReplyThreads: Set<string>;
  relatedVideos: YouTubeSearchResultItem[];
  isLoadingRelated: boolean;
  hasMoreRelated: boolean;
  isLoadingMoreRelated: boolean;
  autoplayNext: boolean;
  onToggleAutoplayNext: (next: boolean) => void;
  onLoadMoreRelated: () => void;
  onSelectVideo: (nextVideo: YouTubeSearchResultItem) => void;
  onBackToResults: () => void;
  onNavigateToSearch: (searchTerm?: string) => void;
  onOpenChannel?: (channelQuery: string) => void;
  onToggleFavorite: () => void;
  onOpenPlaylistModal: () => void;
  onCopyVideoLink: () => void;
  onChangeCommentsViewMode: (mode: 'normal' | 'live') => void;
  onChangeCommentsSortBy: (sort: 'top' | 'newest' | 'oldest') => void;
  onToggleReplies: (commentId: string, e: React.MouseEvent) => void;
  onRetryComments: () => void;
}

export function MobileYouTubeWatchSkin({
  video,
  fullMetadata,
  fallbackMetadata,
  isLoadingMetadata,
  isLandscape,
  isFavorite,
  isSavingFavorite,
  favoriteToast,
  playlistToast,
  copiedVideoLink,
  comments,
  sortedComments,
  officialCommentTotal,
  isLoadingComments,
  commentsDisabled,
  commentsError,
  commentsViewMode,
  commentsSortBy,
  expandedReplyThreads,
  relatedVideos,
  isLoadingRelated,
  hasMoreRelated,
  isLoadingMoreRelated,
  autoplayNext,
  onToggleAutoplayNext,
  onLoadMoreRelated,
  onSelectVideo,
  onBackToResults,
  onNavigateToSearch,
  onOpenChannel,
  onToggleFavorite,
  onOpenPlaylistModal,
  onCopyVideoLink,
  onChangeCommentsViewMode,
  onChangeCommentsSortBy,
  onToggleReplies,
  onRetryComments,
}: MobileYouTubeWatchSkinProps) {
  const fullscreenRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);

  const autoplayNextRef = useRef(autoplayNext);
  const relatedVideosRef = useRef(relatedVideos);
  const onSelectVideoRef = useRef(onSelectVideo);

  useEffect(() => {
    autoplayNextRef.current = autoplayNext;
  }, [autoplayNext]);

  useEffect(() => {
    relatedVideosRef.current = relatedVideos;
  }, [relatedVideos]);

  useEffect(() => {
    onSelectVideoRef.current = onSelectVideo;
  }, [onSelectVideo]);

  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [isCommentsExpanded, setIsCommentsExpanded] = useState(false);
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [quickSearchText, setQuickSearchText] = useState('');
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [ytReady, setYtReady] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  // Modo segundo plano (HTML5 stream nativo para audio con pantalla apagada + Picture-in-Picture del sistema)
  const miniPlayerCtx = useMobileMiniPlayer();
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isBackgroundMode, setIsBackgroundMode] = useState(false);
  const [nativeStartOffset, setNativeStartOffset] = useState(0);
  const [nativeStreamBuffering, setNativeStreamBuffering] = useState(false);
  const [nativeStreamFallbackNotice, setNativeStreamFallbackNotice] = useState<string | null>(null);

  // Cargar preferencia de modo segundo plano desde Supabase
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const stored = await getContentRepository().getSetting<boolean>('mobile_background_mode');
        if (mounted && typeof stored === 'boolean' && stored) {
          setIsBackgroundMode(true);
          setNativeStreamBuffering(true);
        }
      } catch {
        // Silencioso
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // Reset UI states cleanly during render when changing video
  const [prevVideoId, setPrevVideoId] = useState(video.id);
  if (video.id !== prevVideoId) {
    setPrevVideoId(video.id);
    setIsDescExpanded(false);
    setIsCommentsExpanded(false);
    setIsFabOpen(false);
    setIsQuickSearchOpen(false);
    setQuickSearchText('');
    setNativeStartOffset(0);
    setNativeStreamFallbackNotice(null);
    if (isBackgroundMode) {
      setNativeStreamBuffering(true);
    }
  }

  useEffect(() => {
    if (!isQuickSearchOpen) return;
    const timer = setTimeout(() => {
      quickSearchInputRef.current?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [isQuickSearchOpen]);

  // Registrar MediaSession cuando el modo segundo plano está activo (controles de pantalla bloqueada + auto-PiP)
  useEffect(() => {
    if (!isBackgroundMode || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const activeTitle = fullMetadata?.title || video.title;
    const activeChannel = fullMetadata?.channelTitle || video.channelTitle || 'YT Content';
    const thumb = video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: activeTitle,
        artist: activeChannel,
        album: 'YT Content',
        artwork: [
          { src: thumb, sizes: '480x360', type: 'image/jpeg' },
          { src: `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`, sizes: '1280x720', type: 'image/jpeg' },
        ],
      });

      navigator.mediaSession.setActionHandler('play', () => {
        void nativeVideoRef.current?.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        nativeVideoRef.current?.pause();
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.currentTime = Math.max(
            0,
            nativeVideoRef.current.currentTime - (details.seekOffset || 10)
          );
        }
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        if (nativeVideoRef.current) {
          nativeVideoRef.current.currentTime = Math.min(
            nativeVideoRef.current.duration || Infinity,
            nativeVideoRef.current.currentTime + (details.seekOffset || 10)
          );
        }
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        const nextItem = relatedVideosRef.current[0];
        if (nextItem) onSelectVideoRef.current(nextItem);
      });
      navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => {
        if (
          nativeVideoRef.current &&
          typeof nativeVideoRef.current.requestPictureInPicture === 'function'
        ) {
          void nativeVideoRef.current.requestPictureInPicture().catch(() => {});
        }
      });
    } catch {
      // Silencioso en navegadores que no soportan algún handler
    }
  }, [isBackgroundMode, video.id, video.title, video.channelTitle, video.thumbnailUrl, fullMetadata?.title, fullMetadata?.channelTitle]);

  // Bloquear scroll/fondo blanco del documento debajo mientras está activa la skin móvil (evita borde superior de 1px y doble scroll)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevBodyBg = document.body.style.backgroundColor;
    const prevBodyOverflow = document.body.style.overflow;

    document.documentElement.style.backgroundColor = '#000000';
    document.body.style.backgroundColor = '#000000';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.backgroundColor = prevHtmlBg;
      document.body.style.backgroundColor = prevBodyBg;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, []);

  // Sincronizar estado nativo de Fullscreen y entrar/salir automáticamente al rotar a horizontal
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsNativeFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  const enterNativeFullscreen = async () => {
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
      // Algunos navegadores móviles requieren gesto directo si expiró el token de activación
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
        void enterNativeFullscreen();
      }
    } else {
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
  }, [isLandscape]);

  // Scroll to top when video changes
  useEffect(() => {
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [video.id]);

  // Inicializar YouTube IFrame Player API una sola vez para soportar ENDED -> Autoplay siguiente sin recargar al rotar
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
          rel: 0,
          playsinline: 1,
          modestbranding: 1,
          enablejsapi: 1,
        },
        events: {
          onReady: () => {
            if (!active) return;
            setYtReady(true);
            if (loadedVideoIdRef.current && loadedVideoIdRef.current !== initialId) {
              ytPlayerRef.current?.loadVideoById?.(loadedVideoIdRef.current);
            }
          },
          onStateChange: (event) => {
            // YT.PlayerState.ENDED === 0
            if (event.data === 0 && autoplayNextRef.current) {
              const nextItem = relatedVideosRef.current[0];
              if (nextItem) {
                onSelectVideoRef.current(nextItem);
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

  // Cambiar de video usando loadVideoById sin destruir el reproductor
  useEffect(() => {
    if (loadedVideoIdRef.current === video.id) return;
    loadedVideoIdRef.current = video.id;
    if (ytReady && ytPlayerRef.current?.loadVideoById) {
      ytPlayerRef.current.loadVideoById(video.id);
    }
  }, [video.id, ytReady]);

  // Pausar iframe de YouTube cuando el reproductor nativo de 2º plano está activo
  useEffect(() => {
    if (isBackgroundMode) {
      ytPlayerRef.current?.pauseVideo?.();
    }
  }, [isBackgroundMode, video.id]);

  const handleToggleBackgroundMode = (enable: boolean) => {
    setNativeStreamFallbackNotice(null);
    if (enable) {
      const currentSec = ytPlayerRef.current?.getCurrentTime?.() || 0;
      setNativeStartOffset(currentSec);
      setNativeStreamBuffering(true);
      ytPlayerRef.current?.pauseVideo?.();
      setIsBackgroundMode(true);
      void getContentRepository().setSetting('mobile_background_mode', true);
    } else {
      setIsBackgroundMode(false);
      setNativeStreamBuffering(false);
      nativeVideoRef.current?.pause();
      ytPlayerRef.current?.playVideo?.();
      void getContentRepository().setSetting('mobile_background_mode', false);
    }
  };

  const handleTriggerSystemPiP = async () => {
    if (!isBackgroundMode) {
      handleToggleBackgroundMode(true);
    }
    const tryPiP = async () => {
      const el = nativeVideoRef.current as (HTMLVideoElement & {
        webkitSetPresentationMode?: (mode: string) => void;
      }) | null;
      if (!el) return;
      try {
        if (typeof el.requestPictureInPicture === 'function') {
          await el.requestPictureInPicture();
        } else if (typeof el.webkitSetPresentationMode === 'function') {
          el.webkitSetPresentationMode('picture-in-picture');
        }
      } catch {
        setNativeStreamFallbackNotice(
          'Pulsa de nuevo una vez inicie el video para abrir la mini-ventana flotante.'
        );
      }
    };
    setTimeout(() => {
      void tryPiP();
    }, isBackgroundMode ? 0 : 450);
  };

  const handleMinimizeToFloating = () => {
    const startTime = isBackgroundMode
      ? nativeVideoRef.current?.currentTime || nativeStartOffset || 0
      : ytPlayerRef.current?.getCurrentTime?.() || 0;
    ytPlayerRef.current?.pauseVideo?.();
    nativeVideoRef.current?.pause();
    miniPlayerCtx?.minimizeVideo({ video, startTime });
    onBackToResults();
  };

  const title = fullMetadata?.title || video.title;
  const channelTitle = fullMetadata?.channelTitle || video.channelTitle || 'Canal de YouTube';
  const viewsText = formatViewsCompact(fullMetadata?.viewCount, video.viewCountText);
  const publishedText =
    fullMetadata?.publishedAt ||
    (video.publishedAt && video.publishedAt !== 'Reciente' ? video.publishedAt : '');
  const durationText =
    video.durationText && video.durationText !== '0:00'
      ? video.durationText
      : fullMetadata?.duration || '';
  const descriptionText =
    fullMetadata?.description?.trim() ||
    video.description?.trim() ||
    (isLoadingMetadata ? 'Cargando descripción...' : 'Este video no tiene descripción.');
  const displayTags =
    fullMetadata?.tags && fullMetadata.tags.length > 0
      ? fullMetadata.tags
      : video.badges && video.badges.length > 0
      ? video.badges
      : [];

  const displayedCommentCount =
    officialCommentTotal > 0 ? officialCommentTotal : comments.length;
  const topPreviewComment = sortedComments[0];

  const handleChannelClick = () => {
    if (!onOpenChannel) return;
    const target =
      fullMetadata?.channelUrl ||
      fullMetadata?.channelId ||
      video.channelUrl ||
      video.channelId ||
      channelTitle;
    onOpenChannel(target);
  };

  return (
    <div
      ref={fullscreenRootRef}
      className={
        isLandscape
          ? 'fixed inset-0 z-40 h-[100dvh] w-screen bg-black flex items-center justify-center overflow-hidden'
          : 'fixed inset-0 z-40 h-[100dvh] w-screen bg-[#0F0F0F] text-white flex flex-col overflow-hidden'
      }
    >
      {/* 1. REPRODUCTOR EDGE-TO-EDGE (0px margen/borde superior, separado del área con scroll para evitar deslizador sobre el video) */}
      <div
        className={
          isLandscape
            ? 'relative w-full h-full bg-black border-0 outline-none overflow-hidden'
            : 'relative w-full aspect-video bg-black shrink-0 border-0 outline-none overflow-hidden'
        }
      >
        <div
          ref={playerWrapperRef}
          className={
            isBackgroundMode
              ? 'hidden'
              : 'w-full h-full bg-black [&_iframe]:block [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:border-0 [&_iframe]:outline-none'
          }
        />

        {isBackgroundMode && (
          <div className="relative w-full h-full bg-black">
            <video
              ref={nativeVideoRef}
              key={`bg-${video.id}`}
              src={`/api/youtube/stream?videoId=${encodeURIComponent(video.id)}`}
              poster={video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
              controls
              playsInline
              autoPlay
              autoPictureInPicture
              onLoadedMetadata={(e) => {
                if (nativeStartOffset > 0 && Number.isFinite(nativeStartOffset)) {
                  e.currentTarget.currentTime = nativeStartOffset;
                }
              }}
              onCanPlay={() => setNativeStreamBuffering(false)}
              onWaiting={() => setNativeStreamBuffering(true)}
              onPlaying={() => setNativeStreamBuffering(false)}
              onEnded={() => {
                if (autoplayNextRef.current) {
                  const nextItem = relatedVideosRef.current[0];
                  if (nextItem) onSelectVideoRef.current(nextItem);
                }
              }}
              onError={() => {
                setNativeStreamBuffering(false);
                setIsBackgroundMode(false);
                setNativeStreamFallbackNotice(
                  'Este video requiere el reproductor estándar en tu dispositivo.'
                );
                ytPlayerRef.current?.playVideo?.();
              }}
              className="w-full h-full bg-black object-contain"
            />
            {nativeStreamBuffering && (
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/50">
                <Loader2 className="h-7 w-7 animate-spin text-red-500" />
                <span className="text-[11px] font-medium text-white/90">
                  Preparando modo 2º plano...
                </span>
              </div>
            )}
          </div>
        )}

        {/* Respaldo discreto si el navegador móvil bloqueó el requestFullscreen automático al rotar */}
        {isLandscape && !isNativeFullscreen && (
          <button
            type="button"
            onClick={() => void enterNativeFullscreen()}
            className="absolute top-3 right-3 z-30 inline-flex items-center gap-1.5 rounded-full bg-black/70 hover:bg-black/90 border border-white/20 px-3 py-1.5 text-[11px] font-semibold text-white backdrop-blur-md shadow-lg cursor-pointer"
          >
            <Maximize className="h-3.5 w-3.5" />
            <span>Pantalla completa</span>
          </button>
        )}
      </div>

      {/* BARRA COMPACTA DE SEGUNDO PLANO (AUDIO) + MINI-VENTANA PiP + MINI 3/4 */}
      {!isLandscape && (
        <div className="shrink-0 bg-[#141414] border-b border-white/10 px-3 py-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={isBackgroundMode}
            onClick={() => handleToggleBackgroundMode(!isBackgroundMode)}
            className="inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Headphones
              className={`h-3.5 w-3.5 ${isBackgroundMode ? 'text-red-500' : 'text-[#AAAAAA]'}`}
            />
            <span className="text-[11px] font-medium text-[#E5E5E5]">2º plano</span>
            <span
              className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                isBackgroundMode ? 'bg-red-600' : 'bg-[#3A3A3A]'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                  isBackgroundMode ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleTriggerSystemPiP()}
              className="inline-flex items-center gap-1 rounded-full bg-[#242424] hover:bg-red-600 border border-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors cursor-pointer"
            >
              <PictureInPicture2 className="h-3 w-3 text-red-500" />
              <span>Ventana PiP</span>
            </button>

            <button
              type="button"
              onClick={handleMinimizeToFloating}
              className="inline-flex items-center gap-1 rounded-full bg-[#242424] hover:bg-red-600 border border-white/10 px-2.5 py-1 text-[11px] font-medium text-white transition-colors cursor-pointer"
            >
              <Minimize2 className="h-3 w-3 text-red-500" />
              <span>Mini 3/4</span>
            </button>
          </div>
        </div>
      )}

      {nativeStreamFallbackNotice && !isLandscape && (
        <div className="shrink-0 bg-[#1B1212] border-b border-red-500/30 px-3 py-1.5 text-[11px] text-red-300 flex items-center justify-between gap-2">
          <span>{nativeStreamFallbackNotice}</span>
          <button
            type="button"
            onClick={() => setNativeStreamFallbackNotice(null)}
            className="text-red-400 hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* CONTENIDO EN MODO VERTICAL (OCULTO EN HORIZONTAL FULLSCREEN; SCROLL SOLO AQUÍ ABAJO) */}
      <div
        ref={scrollContainerRef}
        className={
          isLandscape
            ? 'hidden'
            : 'flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-28 [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.28)_transparent] [&::-webkit-scrollbar]:w-[3px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-white/30'
        }
      >
        {/* 2. TÍTULO + METADATA COMPACTA + "...más" DESPLEGABLE */}
        <div className="px-3.5 pt-3 pb-2 space-y-2">
          <button
            type="button"
            onClick={() => setIsDescExpanded((prev) => !prev)}
            className="w-full text-left cursor-pointer"
          >
            <h1 className="text-[18px] font-bold text-white leading-[1.3] tracking-tight">
              {title}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#AAAAAA]">
              <span className="font-medium text-[#E5E5E5] truncate max-w-[160px]">
                {channelTitle}
              </span>
              {viewsText && (
                <>
                  <span>·</span>
                  <span>{viewsText}</span>
                </>
              )}
              {publishedText && (
                <>
                  <span>·</span>
                  <span>{publishedText}</span>
                </>
              )}
              <span className="font-semibold text-white ml-1">
                {isDescExpanded ? 'menos' : '...más'}
              </span>
            </div>
          </button>

          {/* DESCRIPCIÓN Y ETIQUETAS EXPANDIBLES */}
          {isDescExpanded && (
            <div className="mt-2 rounded-xl bg-[#212121] p-3.5 space-y-3 border border-white/10">
              <div className="flex items-center justify-between text-xs text-[#AAAAAA] border-b border-white/10 pb-2">
                <div className="flex items-center gap-3">
                  {durationText && <span>Duración: {durationText}</span>}
                  {publishedText && <span>Publicado: {publishedText}</span>}
                </div>
                <button
                  type="button"
                  onClick={() => setIsDescExpanded(false)}
                  className="font-semibold text-white cursor-pointer"
                >
                  Ocultar
                </button>
              </div>

              {renderMobileDescription(descriptionText)}

              {displayTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
                  {displayTags.slice(0, 12).map((t, idx) => (
                    <span
                      key={`${t}-${idx}`}
                      className="rounded-md bg-[#2F2F2F] px-2 py-0.5 text-[11px] text-[#E5E5E5]"
                    >
                      #{t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 3. CANAL (CLICKABLE) + FILA DE ACCIONES (SOLO Favorito, Añadir a lista, Copiar enlace) */}
        <div className="px-3.5 py-2 space-y-3">
          <div
            onClick={handleChannelClick}
            className={`flex items-center gap-2.5 ${onOpenChannel ? 'cursor-pointer' : ''}`}
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#272727] text-white font-bold text-sm border border-white/10">
              <User className="h-4 w-4 text-[#E5E5E5]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-white truncate">{channelTitle}</p>
              {onOpenChannel && (
                <p className="text-[11px] text-[#AAAAAA]">Toca para ver videos del canal</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 w-full">
            <button
              type="button"
              onClick={onToggleFavorite}
              disabled={isSavingFavorite}
              className={`flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-full px-2 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                isFavorite
                  ? 'bg-amber-500 text-black font-semibold'
                  : 'bg-[#272727] hover:bg-[#333333] text-white'
              }`}
            >
              <Star className={`h-3.5 w-3.5 shrink-0 ${isFavorite ? 'fill-current text-black' : 'text-amber-400'}`} />
              <span className="truncate">{isFavorite ? 'En Favoritos' : 'Favorito'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenPlaylistModal}
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-full bg-[#272727] hover:bg-[#333333] px-2 py-2 text-[11px] font-medium text-white transition-colors cursor-pointer"
            >
              <ListPlus className="h-3.5 w-3.5 shrink-0 text-[#3EA6FF]" />
              <span className="truncate">Añadir a lista</span>
            </button>

            <button
              type="button"
              onClick={onCopyVideoLink}
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-full bg-[#272727] hover:bg-[#333333] px-2 py-2 text-[11px] font-medium text-white transition-colors cursor-pointer"
            >
              {copiedVideoLink ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span className="truncate text-emerald-400">¡Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 shrink-0 text-[#E5E5E5]" />
                  <span className="truncate">Copiar enlace</span>
                </>
              )}
            </button>
          </div>

          {/* Avisos rápidos de favorito o lista */}
          {favoriteToast && (
            <div className="rounded-xl bg-[#212121] border border-amber-500/40 px-3 py-2 text-xs text-amber-300 flex items-center gap-2">
              <Star className="h-3.5 w-3.5 fill-current shrink-0" />
              <span>{favoriteToast}</span>
            </div>
          )}
          {playlistToast && (
            <div className="rounded-xl bg-[#212121] border border-indigo-500/40 px-3 py-2 text-xs text-indigo-300 flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span>{playlistToast}</span>
            </div>
          )}
        </div>

        {/* 4. COMENTARIOS MINIMIZADOS (SE DESPLIEGAN AL TOCAR) */}
        <div className="px-3.5 py-2">
          {!isCommentsExpanded ? (
            <button
              type="button"
              onClick={() => setIsCommentsExpanded(true)}
              className="w-full text-left rounded-xl bg-[#212121] hover:bg-[#2A2A2A] p-3.5 space-y-2 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">Comentarios</span>
                  <span className="text-xs font-medium text-[#AAAAAA]">
                    {isLoadingComments ? '...' : displayedCommentCount.toLocaleString('es-ES')}
                  </span>
                </div>
                <ChevronDown className="h-4 w-4 text-[#AAAAAA]" />
              </div>

              {isLoadingComments ? (
                <div className="flex items-center gap-2 text-xs text-[#AAAAAA]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Sincronizando comentarios...</span>
                </div>
              ) : topPreviewComment ? (
                <div className="flex items-center gap-2.5">
                  <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#333333] text-[10px] font-bold text-white overflow-hidden">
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
                  <p className="text-xs text-[#E5E5E5] line-clamp-2 leading-snug flex-1">
                    {topPreviewComment.text}
                  </p>
                </div>
              ) : (
                <p className="text-xs text-[#AAAAAA]">
                  {commentsDisabled
                    ? 'Comentarios deshabilitados en este video · Toca para abrir chat Live'
                    : 'Toca para ver los comentarios o el chat en vivo'}
                </p>
              )}
            </button>
          ) : (
            <div className="rounded-xl bg-[#1A1A1A] border border-white/10 overflow-hidden">
              {/* Cabecera del panel desplegado */}
              <div className="flex items-center justify-between px-3.5 py-3 border-b border-white/10 bg-[#212121]">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">Comentarios</span>
                  <span className="text-xs text-[#AAAAAA]">
                    ({displayedCommentCount.toLocaleString('es-ES')})
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsCommentsExpanded(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#2F2F2F] px-2.5 py-1 text-xs font-medium text-white cursor-pointer"
                >
                  <span>Minimizar</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Pestañas Normales vs Live + Orden */}
              <div className="px-3.5 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeCommentsViewMode('normal')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                      commentsViewMode === 'normal'
                        ? 'bg-white text-black'
                        : 'bg-[#272727] text-[#E5E5E5]'
                    }`}
                  >
                    <MessageSquare className="h-3 w-3" />
                    <span>Normales</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onChangeCommentsViewMode('live')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                      commentsViewMode === 'live'
                        ? 'bg-red-600 text-white'
                        : 'bg-[#272727] text-[#E5E5E5]'
                    }`}
                  >
                    <Radio className="h-3 w-3" />
                    <span>En Live</span>
                  </button>
                </div>

                {commentsViewMode === 'normal' && comments.length > 0 && (
                  <select
                    value={commentsSortBy}
                    onChange={(e) =>
                      onChangeCommentsSortBy(e.target.value as 'top' | 'newest' | 'oldest')
                    }
                    className="rounded-lg bg-[#272727] border border-white/10 px-2.5 py-1 text-xs text-white focus:outline-none"
                  >
                    <option value="top">Principales</option>
                    <option value="newest">Más recientes</option>
                    <option value="oldest">Más antiguos</option>
                  </select>
                )}
              </div>

              {/* Contenido de Comentarios */}
              <div className="p-3.5 max-h-[60vh] overflow-y-auto space-y-4">
                {commentsViewMode === 'live' ? (
                  <div className="text-[#121111] dark:text-white rounded-xl overflow-hidden">
                    <LiveChatDownloader
                      metadata={fullMetadata || fallbackMetadata}
                      autoLoad={true}
                    />
                  </div>
                ) : isLoadingComments ? (
                  <div className="flex flex-col items-center justify-center py-8 gap-2 text-xs text-[#AAAAAA]">
                    <Loader2 className="h-5 w-5 animate-spin text-white" />
                    <span>Cargando comentarios sincronizados...</span>
                  </div>
                ) : sortedComments.length > 0 ? (
                  sortedComments.map((comment) => {
                    const hasReplies = comment.replies && comment.replies.length > 0;
                    const replyCount = comment.replyCount || comment.replies?.length || 0;
                    const isRepliesExpanded = expandedReplyThreads.has(comment.id);

                    return (
                      <div
                        key={comment.id}
                        className="border-b border-white/5 pb-3.5 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#333333] text-[11px] font-bold text-white overflow-hidden">
                            {comment.authorProfileImageUrl ? (
                              <img
                                src={comment.authorProfileImageUrl}
                                alt={comment.authorName}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              comment.authorName.slice(0, 1).toUpperCase()
                            )}
                          </div>

                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center gap-2 text-[11px] text-[#AAAAAA]">
                              <span className="font-semibold text-[#E5E5E5] truncate">
                                {comment.authorName}
                              </span>
                              <span>·</span>
                              <span className="shrink-0">{comment.publishedAt}</span>
                            </div>

                            <p className="text-xs text-white leading-relaxed whitespace-pre-wrap break-words">
                              {comment.text}
                            </p>

                            <div className="flex items-center gap-4 pt-1 text-[11px] text-[#AAAAAA]">
                              <span className="inline-flex items-center gap-1">
                                <ThumbsUp className="h-3 w-3" />
                                <span>{comment.likeCount}</span>
                              </span>

                              {replyCount > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => onToggleReplies(comment.id, e)}
                                  className="inline-flex items-center gap-1 font-semibold text-[#3EA6FF] cursor-pointer"
                                >
                                  <CornerDownRight className="h-3 w-3" />
                                  <span>
                                    {isRepliesExpanded
                                      ? 'Ocultar respuestas'
                                      : `${replyCount} ${replyCount === 1 ? 'respuesta' : 'respuestas'}`}
                                  </span>
                                </button>
                              )}
                            </div>

                            {isRepliesExpanded && hasReplies && (
                              <div className="mt-2.5 pl-3 border-l border-white/15 space-y-2.5">
                                {comment.replies!.map((reply) => (
                                  <div key={reply.id} className="flex items-start gap-2">
                                    <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#333333] text-[9px] font-bold text-white overflow-hidden">
                                      {reply.authorProfileImageUrl ? (
                                        <img
                                          src={reply.authorProfileImageUrl}
                                          alt={reply.authorName}
                                          referrerPolicy="no-referrer"
                                          className="h-full w-full object-cover"
                                        />
                                      ) : (
                                        reply.authorName.slice(0, 1).toUpperCase()
                                      )}
                                    </div>
                                    <div className="flex-1 min-w-0 space-y-0.5">
                                      <div className="flex items-center gap-1.5 text-[10px] text-[#AAAAAA]">
                                        <span className="font-semibold text-[#E5E5E5] truncate">
                                          {reply.authorName}
                                        </span>
                                        <span>·</span>
                                        <span>{reply.publishedAt}</span>
                                      </div>
                                      <p className="text-[11px] text-[#E5E5E5] leading-relaxed whitespace-pre-wrap break-words">
                                        {reply.text}
                                      </p>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="py-6 text-center space-y-2">
                    {commentsError ? (
                      <>
                        <p className="text-xs text-rose-400">{commentsError}</p>
                        <button
                          type="button"
                          onClick={onRetryComments}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#272727] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Reintentar</span>
                        </button>
                      </>
                    ) : (
                      <p className="text-xs text-[#AAAAAA]">
                        {commentsDisabled
                          ? 'Los comentarios están deshabilitados por el creador.'
                          : 'Este video aún no tiene comentarios.'}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 5. SIGUIENTE + REPRODUCIR AUTOMÁTICAMENTE + LISTA COMPACTA DE RELACIONADOS */}
        <div className="mt-2 border-t border-white/10 px-3.5 pt-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-white">Siguiente</span>

            <button
              type="button"
              role="switch"
              aria-checked={autoplayNext}
              onClick={() => onToggleAutoplayNext(!autoplayNext)}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <span className="text-xs text-[#AAAAAA]">Reproducir automáticamente</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  autoplayNext ? 'bg-red-600' : 'bg-[#3F3F3F]'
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

          {isLoadingRelated ? (
            <div className="space-y-3">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="flex gap-3 animate-pulse">
                  <div className="w-40 aspect-video rounded-lg bg-[#212121] shrink-0" />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-3.5 bg-[#212121] rounded w-11/12" />
                    <div className="h-3.5 bg-[#212121] rounded w-3/4" />
                    <div className="h-3 bg-[#212121] rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : relatedVideos.length === 0 ? (
            <div className="rounded-xl bg-[#1A1A1A] p-4 text-center text-xs text-[#AAAAAA]">
              No hay videos relacionados disponibles para este elemento.
            </div>
          ) : (
            <div className="space-y-3">
              {relatedVideos.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => onSelectVideo(rel)}
                  className="w-full flex items-start gap-3 text-left group cursor-pointer active:opacity-80 transition-opacity"
                >
                  {/* Miniatura compacta izquierda 16:9 con badge duración */}
                  <div className="relative w-40 aspect-video rounded-lg overflow-hidden bg-[#212121] shrink-0">
                    <img
                      src={rel.thumbnailUrl || `https://i.ytimg.com/vi/${rel.id}/hqdefault.jpg`}
                      alt={rel.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                    {rel.durationText && rel.durationText !== '0:00' && (
                      <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold text-white font-mono">
                        {rel.durationText}
                      </span>
                    )}
                  </div>

                  {/* Info derecha compacta */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <h3 className="text-[13px] font-medium text-white leading-snug line-clamp-2">
                      {rel.title}
                    </h3>
                    <p className="text-xs text-[#AAAAAA] truncate">{rel.channelTitle}</p>
                    {(rel.viewCountText || rel.publishedAt) && (
                      <p className="text-[11px] text-[#AAAAAA] truncate">
                        {[rel.viewCountText, rel.publishedAt].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>
                </button>
              ))}

              {hasMoreRelated && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={onLoadMoreRelated}
                    disabled={isLoadingMoreRelated}
                    className="w-full flex items-center justify-center gap-2 rounded-full bg-[#272727] hover:bg-[#333333] border border-white/10 py-2.5 px-4 text-xs font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {isLoadingMoreRelated ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Cargando más videos...</span>
                      </>
                    ) : (
                      <>
                        <span>Mostrar más</span>
                        <ChevronDown className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 6. BOTÓN FLOTANTE INFERIOR DERECHO ESTILO WORDPRESS (Hamburguesa -> Atrás arriba + Buscar a la izquierda) */}
      <div className="fixed bottom-5 right-5 z-[45]">
        {isFabOpen && (
          <div
            onClick={() => setIsFabOpen(false)}
            className="fixed inset-0 bg-black/65 backdrop-blur-xs -z-10"
          />
        )}

        <div className="relative flex items-center justify-center">
          {/* Botón Atrás (Arriba del hamburguesa) */}
          {isFabOpen && (
            <button
              type="button"
              onClick={() => {
                setIsFabOpen(false);
                onBackToResults();
              }}
              aria-label="Volver atrás"
              className="absolute bottom-16 right-0 flex items-center gap-2 group cursor-pointer animate-in fade-in slide-in-from-bottom-2 duration-150"
            >
              <span className="rounded-full bg-[#212121] border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-white shadow-md whitespace-nowrap">
                Atrás
              </span>
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#272727] hover:bg-[#383838] border border-white/20 text-white shadow-xl">
                <ArrowLeft className="h-5 w-5" />
              </span>
            </button>
          )}

          {/* Botón Lupita / Buscador rápido en popup (A la izquierda del hamburguesa) */}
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
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-600 hover:bg-red-500 border border-white/20 text-white shadow-xl">
                <Search className="h-5 w-5" />
              </span>
              <span className="rounded-full bg-[#181818] border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-white shadow-md whitespace-nowrap">
                Buscar
              </span>
            </button>
          )}

          {/* Botón Hamburguesa Discreto Principal */}
          <button
            type="button"
            onClick={() => setIsFabOpen((prev) => !prev)}
            aria-label={isFabOpen ? 'Cerrar menú flotante' : 'Abrir menú rápido'}
            className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-2xl transition-all cursor-pointer ${
              isFabOpen
                ? 'bg-red-600 text-white border-red-400'
                : isLandscape
                ? 'bg-[#181818]/70 hover:bg-[#181818]/90 text-white/85 border-white/15 backdrop-blur-md'
                : 'bg-[#181818]/90 hover:bg-[#242424] text-white border-white/20 backdrop-blur-md'
            }`}
          >
            {isFabOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* 7. POPUP DE BÚSQUEDA RÁPIDA EN EL CENTRO (colores negro + rojo de la skin) */}
      {isQuickSearchOpen && (
        <div
          onClick={() => setIsQuickSearchOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md px-5 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#121212] border border-white/15 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-red-600/20 text-red-500 border border-red-500/30">
                  <Search className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-white font-heading">
                  Buscar en YouTube
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickSearchOpen(false)}
                aria-label="Cerrar buscador rápido"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#242424] text-[#CCCCCC] hover:text-white cursor-pointer"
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
                if (typeof document !== 'undefined') {
                  const doc = document as Document & { webkitFullscreenElement?: Element | null };
                  if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
                    void doc.exitFullscreen().catch(() => {});
                  }
                }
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
                  className="w-full rounded-xl bg-[#1E1E1E] border border-white/15 px-3.5 py-3 pr-9 text-sm text-white placeholder-[#8E8E93] focus:border-red-500 focus:outline-none"
                />
                {quickSearchText && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSearchText('');
                      quickSearchInputRef.current?.focus();
                    }}
                    aria-label="Limpiar texto"
                    className="absolute inset-y-0 right-2.5 flex items-center text-[#8E8E93] hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={!quickSearchText.trim()}
                aria-label="Buscar ahora"
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 py-2.5 px-4 text-sm font-semibold text-white shadow-lg transition-colors cursor-pointer"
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
