'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Home,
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
  Play,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  ListMusic,
  ArrowUp,
  ArrowDown,
  GripVertical,
} from 'lucide-react';
import {
  YouTubeSearchResultItem,
  YouTubeVideoMetadata,
  YouTubeCommentItem,
  UserPlaylist,
} from '@/lib/types';
import { LiveChatDownloader } from '@/components/LiveChatDownloader';
import { ensureYouTubeIframeApi, YTPlayerInstance } from '@/lib/youtube-iframe-api';
import { useBackgroundAudioBridge } from '@/lib/useBackgroundAudioBridge';
import { parseDurationTextToSeconds } from '@/lib/youtube';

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
    <div className="space-y-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed select-text">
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
                    className="text-sky-600 dark:text-[#3EA6FF] hover:underline inline-flex items-center gap-0.5 mx-0.5"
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
  hasMoreComments: boolean;
  isLoadingMoreComments: boolean;
  commentsLoadMoreError?: string | null;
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
  onLoadMoreComments: () => void;
  onSelectVideo: (nextVideo: YouTubeSearchResultItem) => void;
  onBackToResults: () => void;
  onGoHome?: () => void;
  onNavigateToSearch: (searchTerm?: string) => void;
  onOpenChannel?: (channelQuery: string) => void;
  onToggleFavorite: () => void;
  onOpenPlaylistModal: () => void;
  onCopyVideoLink: () => void;
  onChangeCommentsViewMode: (mode: 'normal' | 'live') => void;
  onChangeCommentsSortBy: (sort: 'top' | 'newest' | 'oldest') => void;
  onToggleReplies: (commentId: string, e: React.MouseEvent) => void;
  onRetryComments: () => void;
  playlist?: UserPlaylist | null;
  playlistIndex?: number;
  playlistShuffle?: boolean;
  playlistAutoplay?: boolean;
  isReorderingPlaylist?: boolean;
  onSelectPlaylistItem?: (index: number) => void;
  onPlaylistNext?: () => void;
  onPlaylistPrev?: () => void;
  onTogglePlaylistShuffle?: () => void;
  onTogglePlaylistAutoplay?: () => void;
  onReorderPlaylistItems?: (fromIndex: number, toIndex: number) => void;
  onPlaylistEndedNext?: () => boolean;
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
  hasMoreComments,
  isLoadingMoreComments,
  commentsLoadMoreError,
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
  onLoadMoreComments,
  onSelectVideo,
  onBackToResults,
  onGoHome,
  onNavigateToSearch,
  onOpenChannel,
  onToggleFavorite,
  onOpenPlaylistModal,
  onCopyVideoLink,
  onChangeCommentsViewMode,
  onChangeCommentsSortBy,
  onToggleReplies,
  onRetryComments,
  playlist,
  playlistIndex = -1,
  playlistShuffle = false,
  playlistAutoplay = true,
  isReorderingPlaylist = false,
  onSelectPlaylistItem,
  onPlaylistNext,
  onPlaylistPrev,
  onTogglePlaylistShuffle,
  onTogglePlaylistAutoplay,
  onReorderPlaylistItems,
  onPlaylistEndedNext,
}: MobileYouTubeWatchSkinProps) {
  const fullscreenRootRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const playerWrapperRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);

  const autoplayNextRef = useRef(autoplayNext);
  const relatedVideosRef = useRef(relatedVideos);
  const onSelectVideoRef = useRef(onSelectVideo);
  const onPlaylistEndedNextRef = useRef(onPlaylistEndedNext);

  useEffect(() => {
    autoplayNextRef.current = autoplayNext;
  }, [autoplayNext]);

  useEffect(() => {
    relatedVideosRef.current = relatedVideos;
  }, [relatedVideos]);

  useEffect(() => {
    onSelectVideoRef.current = onSelectVideo;
  }, [onSelectVideo]);

  useEffect(() => {
    onPlaylistEndedNextRef.current = onPlaylistEndedNext;
  }, [onPlaylistEndedNext]);

  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [isCommentsExpanded, setIsCommentsExpanded] = useState(false);
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [quickSearchText, setQuickSearchText] = useState('');
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [ytReady, setYtReady] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [draggedPlaylistIdx, setDraggedPlaylistIdx] = useState<number | null>(null);
  const [dragOverPlaylistIdx, setDragOverPlaylistIdx] = useState<number | null>(null);

  // Reset UI states cleanly during render when changing video
  const [prevVideoId, setPrevVideoId] = useState(video.id);
  if (video.id !== prevVideoId) {
    setPrevVideoId(video.id);
    setIsDescExpanded(false);
    setIsCommentsExpanded(false);
    setIsFabOpen(false);
    setIsQuickSearchOpen(false);
    setQuickSearchText('');
  }

  useEffect(() => {
    if (!isQuickSearchOpen) return;
    const timer = setTimeout(() => {
      quickSearchInputRef.current?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [isQuickSearchOpen]);

  // Bloquear scroll/fondo debajo mientras está activa la skin móvil (evita borde superior de 1px y doble scroll)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevHtmlBg = document.documentElement.style.backgroundColor;
    const prevBodyBg = document.body.style.backgroundColor;
    const prevBodyOverflow = document.body.style.overflow;
    const isDark = document.documentElement.classList.contains('dark');
    const bgHex = isDark ? '#000000' : '#FFFFFF';

    document.documentElement.style.backgroundColor = bgHex;
    document.body.style.backgroundColor = bgHex;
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
            if (event.data === 0) {
              if (onPlaylistEndedNextRef.current?.()) {
                return;
              }
              if (autoplayNextRef.current) {
                const nextItem = relatedVideosRef.current[0];
                if (nextItem) {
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
  const durationSeconds =
    fullMetadata?.durationSeconds ||
    parseDurationTextToSeconds(video.durationText) ||
    0;

  const { isBackgroundAudioActive } = useBackgroundAudioBridge({
    videoId: video.id,
    title,
    channelTitle,
    thumbnailUrl: video.thumbnailUrl || fullMetadata?.thumbnails?.hq?.url,
    durationSec: durationSeconds,
    ytPlayerRef,
    ytReady,
    onNextTrack: () => {
      if (playlist && playlist.items.length > 0 && onPlaylistNext) {
        onPlaylistNext();
        return;
      }
      const nextItem = relatedVideosRef.current[0];
      if (nextItem) {
        onSelectVideoRef.current(nextItem);
      }
    },
    onPrevTrack: () => {
      if (playlist && playlist.items.length > 0 && onPlaylistPrev) {
        onPlaylistPrev();
        return;
      }
      ytPlayerRef.current?.seekTo?.(0, true);
    },
    onTrackEndedInBackground: () => {
      if (onPlaylistEndedNextRef.current?.()) {
        return;
      }
      if (autoplayNextRef.current) {
        const nextItem = relatedVideosRef.current[0];
        if (nextItem) {
          onSelectVideoRef.current(nextItem);
        }
      }
    },
  });

  // Cambiar de video usando loadVideoById sin destruir el reproductor
  useEffect(() => {
    if (isBackgroundAudioActive) return;
    if (loadedVideoIdRef.current === video.id) return;
    loadedVideoIdRef.current = video.id;
    if (ytReady && ytPlayerRef.current?.loadVideoById) {
      ytPlayerRef.current.loadVideoById(video.id);
    }
  }, [video.id, ytReady, isBackgroundAudioActive]);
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
          : 'fixed inset-0 z-40 h-[100dvh] w-screen bg-white text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-white flex flex-col overflow-hidden'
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
          className="w-full h-full bg-black [&_iframe]:block [&_iframe]:w-full [&_iframe]:h-full [&_iframe]:border-0 [&_iframe]:outline-none"
        />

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

      {/* CONTENIDO EN MODO VERTICAL (OCULTO EN HORIZONTAL FULLSCREEN; SCROLL SOLO AQUÍ ABAJO) */}
      <div
        ref={scrollContainerRef}
        className={
          isLandscape
            ? 'hidden'
            : 'flex-1 min-h-0 overflow-y-auto overscroll-y-contain pb-28 [scrollbar-width:thin] [scrollbar-color:rgba(15,15,15,0.22)_transparent] dark:[scrollbar-color:rgba(255,255,255,0.28)_transparent] [&::-webkit-scrollbar]:w-[3px] [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-black/20 dark:[&::-webkit-scrollbar-thumb]:bg-white/30'
        }
      >
        {/* 2. TÍTULO + METADATA COMPACTA + "...más" DESPLEGABLE */}
        <div className="px-3.5 pt-3 pb-2 space-y-2">
          <button
            type="button"
            onClick={() => setIsDescExpanded((prev) => !prev)}
            className="w-full text-left cursor-pointer"
          >
            <h1 className="text-[18px] font-bold text-[#0F0F0F] dark:text-white leading-[1.3] tracking-tight">
              {title}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#606060] dark:text-[#AAAAAA]">
              <span className="font-medium text-[#0F0F0F] dark:text-[#F1F1F1] truncate max-w-[160px]">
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
              <span className="font-semibold text-[#0F0F0F] dark:text-white ml-1">
                {isDescExpanded ? 'menos' : '...más'}
              </span>
            </div>
          </button>

          {/* DESCRIPCIÓN Y ETIQUETAS EXPANDIBLES */}
          {isDescExpanded && (
            <div className="mt-2 rounded-xl bg-[#F2F2F2] dark:bg-[#272727] p-3.5 space-y-3 border border-black/10 dark:border-white/10">
              <div className="flex items-center justify-between text-xs text-[#606060] dark:text-[#AAAAAA] border-b border-black/10 dark:border-white/10 pb-2">
                <div className="flex items-center gap-3">
                  {durationText && <span>Duración: {durationText}</span>}
                  {publishedText && <span>Publicado: {publishedText}</span>}
                </div>
                <button
                  type="button"
                  onClick={() => setIsDescExpanded(false)}
                  className="font-semibold text-[#0F0F0F] dark:text-white cursor-pointer"
                >
                  Ocultar
                </button>
              </div>

              {renderMobileDescription(descriptionText)}

              {displayTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-black/10 dark:border-white/10">
                  {displayTags.slice(0, 12).map((t, idx) => (
                    <span
                      key={`${t}-${idx}`}
                      className="rounded-md bg-white dark:bg-[#181818] border border-black/5 dark:border-transparent px-2 py-0.5 text-[11px] text-[#0F0F0F] dark:text-[#3EA6FF]"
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
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-white font-bold text-sm border border-black/10 dark:border-white/10">
              <User className="h-4 w-4 text-[#606060] dark:text-[#F1F1F1]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-[#0F0F0F] dark:text-white truncate">{channelTitle}</p>
              {onOpenChannel && (
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">Toca para ver videos del canal</p>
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
                  ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F] font-semibold'
                  : 'bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 shrink-0 ${isFavorite ? 'fill-current text-amber-400 dark:text-amber-500' : 'text-[#0F0F0F] dark:text-[#F1F1F1]'}`} />
              <span className="truncate">{isFavorite ? 'En Favoritos' : 'Favorito'}</span>
            </button>

            <button
              type="button"
              onClick={onOpenPlaylistModal}
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] px-2 py-2 text-[11px] font-medium text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
            >
              <ListPlus className="h-3.5 w-3.5 shrink-0 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <span className="truncate">Añadir a lista</span>
            </button>

            <button
              type="button"
              onClick={onCopyVideoLink}
              className="flex-1 min-w-0 inline-flex items-center justify-center gap-1 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] px-2 py-2 text-[11px] font-medium text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
            >
              {copiedVideoLink ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span className="truncate text-emerald-600 dark:text-emerald-400">¡Copiado!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 shrink-0 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span className="truncate">Copiar enlace</span>
                </>
              )}
            </button>
          </div>

          {/* Avisos rápidos de favorito o lista */}
          {favoriteToast && (
            <div className="rounded-xl bg-amber-50 border border-amber-300 text-amber-800 dark:bg-[#212121] dark:border-white/10 px-3 py-2 text-xs dark:text-[#F1F1F1] flex items-center gap-2">
              <Star className="h-3.5 w-3.5 fill-current text-amber-500 shrink-0" />
              <span>{favoriteToast}</span>
            </div>
          )}
          {playlistToast && (
            <div className="rounded-xl bg-red-50 border border-red-200 text-[#CC0000] dark:bg-[#212121] dark:border-white/10 px-3 py-2 text-xs dark:text-[#F1F1F1] flex items-center gap-2">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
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
              className="w-full text-left rounded-xl bg-[#F2F2F2] hover:bg-[#EAEAEA] dark:bg-[#272727] dark:hover:bg-[#333333] p-3.5 space-y-2 transition-colors cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#0F0F0F] dark:text-white">Comentarios</span>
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
            <div className="rounded-xl bg-[#F8F8F8] dark:bg-[#181818] border border-black/10 dark:border-white/10 overflow-hidden">
              {/* Cabecera del panel desplegado */}
              <div className="flex items-center justify-between px-3.5 py-3 border-b border-black/10 dark:border-white/10 bg-[#F2F2F2] dark:bg-[#212121]">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-[#0F0F0F] dark:text-white">Comentarios</span>
                  <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                    ({displayedCommentCount.toLocaleString('es-ES')})
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setIsCommentsExpanded(false)}
                  className="inline-flex items-center gap-1 rounded-full bg-white hover:bg-neutral-100 border border-black/10 dark:border-transparent dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-2.5 py-1 text-xs font-medium text-[#0F0F0F] dark:text-white cursor-pointer"
                >
                  <span>Minimizar</span>
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Pestañas Normales vs Live + Orden */}
              <div className="px-3.5 py-2.5 border-b border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChangeCommentsViewMode('normal')}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold cursor-pointer ${
                      commentsViewMode === 'normal'
                        ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                        : 'bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]'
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
                        : 'bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]'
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
                    className="rounded-lg bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#272727] dark:border-white/10 px-2.5 py-1 text-xs dark:text-white focus:outline-none"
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
                  <div className="text-[#0F0F0F] dark:text-white rounded-xl overflow-hidden">
                    <LiveChatDownloader
                      metadata={fullMetadata || fallbackMetadata}
                      autoLoad={true}
                    />
                  </div>
                ) : isLoadingComments ? (
                  <div className="flex flex-col items-center justify-center py-8 gap-2 text-xs text-[#606060] dark:text-[#AAAAAA]">
                    <Loader2 className="h-5 w-5 animate-spin text-[#0F0F0F] dark:text-white" />
                    <span>Cargando comentarios sincronizados...</span>
                  </div>
                ) : sortedComments.length > 0 ? (
                  <>
                  {sortedComments.map((comment) => {
                    const hasReplies = comment.replies && comment.replies.length > 0;
                    const replyCount = comment.replyCount || comment.replies?.length || 0;
                    const isRepliesExpanded = expandedReplyThreads.has(comment.id);

                    return (
                      <div
                        key={comment.id}
                        className="border-b border-black/5 dark:border-white/5 pb-3.5 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-neutral-200 dark:bg-[#333333] text-[11px] font-bold text-[#0F0F0F] dark:text-white overflow-hidden">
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
                            <div className="flex items-center gap-2 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                              <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                                {comment.authorName}
                              </span>
                              <span>·</span>
                              <span className="shrink-0">{comment.publishedAt}</span>
                            </div>

                            <p className="text-xs text-[#0F0F0F] dark:text-white leading-relaxed whitespace-pre-wrap break-words">
                              {comment.text}
                            </p>

                            <div className="flex items-center gap-4 pt-1 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                              <span className="inline-flex items-center gap-1">
                                <ThumbsUp className="h-3 w-3" />
                                <span>{comment.likeCount}</span>
                              </span>

                              {replyCount > 0 && (
                                <button
                                  type="button"
                                  onClick={(e) => onToggleReplies(comment.id, e)}
                                  className="inline-flex items-center gap-1 font-semibold text-sky-600 dark:text-[#3EA6FF] cursor-pointer"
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
                              <div className="mt-2.5 pl-3 border-l border-black/15 dark:border-white/15 space-y-2.5">
                                {comment.replies!.map((reply) => (
                                  <div key={reply.id} className="flex items-start gap-2">
                                    <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-neutral-200 dark:bg-[#272727] text-[9px] font-bold text-[#0F0F0F] dark:text-white overflow-hidden">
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
                                      <div className="flex items-center gap-1.5 text-[10px] text-[#606060] dark:text-[#AAAAAA]">
                                        <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                                          {reply.authorName}
                                        </span>
                                        <span>·</span>
                                        <span>{reply.publishedAt}</span>
                                      </div>
                                      <p className="text-[11px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed whitespace-pre-wrap break-words">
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
                  })}

                  {hasMoreComments && (
                    <div className="pt-2 flex flex-col items-center gap-2">
                      {commentsLoadMoreError && (
                        <p className="text-[11px] text-rose-600 dark:text-[#FF8983] text-center">
                          {commentsLoadMoreError}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={onLoadMoreComments}
                        disabled={isLoadingMoreComments}
                        className="w-full flex items-center justify-center gap-2 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] border border-black/10 text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:border-white/10 py-2.5 px-4 text-xs font-semibold dark:text-white transition-colors disabled:opacity-60 cursor-pointer"
                      >
                        {isLoadingMoreComments ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-white" />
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
                  </>
                ) : (
                  <div className="py-6 text-center space-y-2">
                    {commentsError ? (
                      <>
                        <p className="text-xs text-rose-600 dark:text-[#FF8983]">{commentsError}</p>
                        <button
                          type="button"
                          onClick={onRetryComments}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#E5E5E5] text-[#0F0F0F] dark:bg-[#272727] px-3.5 py-1.5 text-xs font-semibold dark:text-white cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Reintentar</span>
                        </button>
                      </>
                    ) : (
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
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

        {/* 4.5 LISTA DE REPRODUCCIÓN ACTIVA */}
        {playlist && playlist.items.length > 0 && (
          <div className="mt-2 px-3.5 py-3 border-t border-black/10 dark:border-white/10">
            <div className="rounded-xl bg-[#F8F8F8] dark:bg-[#181818] border border-black/10 dark:border-white/10 overflow-hidden">
              {/* Cabecera de la playlist */}
              <div className="px-3.5 py-3 bg-[#F2F2F2] dark:bg-[#212121] border-b border-black/10 dark:border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0F0F0F] dark:bg-[#CC0000] text-white shrink-0 shadow-xs">
                      <ListMusic className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white truncate">
                        {playlist.name}
                      </h3>
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] font-mono">
                        {playlistIndex >= 0
                          ? `Video ${playlistIndex + 1} de ${playlist.items.length}`
                          : `${playlist.items.length} videos en la lista`}
                      </p>
                    </div>
                  </div>

                  {isReorderingPlaylist && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-red-500 shrink-0" />
                  )}
                </div>

                {/* Controles de reproducción continua, aleatoria y anterior/siguiente */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPlaylistPrev?.()}
                      disabled={playlist.items.length <= 1}
                      className="inline-flex items-center gap-1 rounded-full bg-white hover:bg-neutral-100 border border-black/10 dark:border-transparent dark:bg-[#272727] dark:hover:bg-[#3F3F3F] disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F0F0F] dark:text-white cursor-pointer"
                    >
                      <SkipBack className="h-3 w-3" />
                      <span>Anterior</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onPlaylistNext?.()}
                      disabled={playlist.items.length <= 1}
                      className="inline-flex items-center gap-1 rounded-full bg-white hover:bg-neutral-100 border border-black/10 dark:border-transparent dark:bg-[#272727] dark:hover:bg-[#3F3F3F] disabled:opacity-40 px-2.5 py-1.5 text-[11px] font-semibold text-[#0F0F0F] dark:text-white cursor-pointer"
                    >
                      <span>Siguiente</span>
                      <SkipForward className="h-3 w-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onTogglePlaylistShuffle?.()}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        playlistShuffle
                          ? 'bg-[#0F0F0F] dark:bg-[#CC0000] text-white'
                          : 'bg-white border border-black/10 text-[#0F0F0F] hover:bg-neutral-100 dark:border-transparent dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                      }`}
                    >
                      <Shuffle className="h-3 w-3" />
                      <span>Aleatorio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onTogglePlaylistAutoplay?.()}
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                        playlistAutoplay
                          ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                          : 'bg-white border border-black/10 text-[#606060] hover:bg-neutral-100 dark:border-transparent dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F]'
                      }`}
                    >
                      <Repeat className="h-3 w-3" />
                      <span>Continuo</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Lista completa de videos dentro de la playlist */}
              <div className="divide-y divide-black/5 dark:divide-white/5">
                {playlist.items.map((item, idx) => {
                  const isCurrent = idx === playlistIndex;
                  const isDragging = draggedPlaylistIdx === idx;
                  const isDropTarget =
                    dragOverPlaylistIdx === idx &&
                    draggedPlaylistIdx !== null &&
                    draggedPlaylistIdx !== idx;

                  return (
                    <div
                      key={`${item.id}-${idx}`}
                      draggable={Boolean(onReorderPlaylistItems)}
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
                        if (!Number.isNaN(from) && onReorderPlaylistItems) {
                          onReorderPlaylistItems(from, idx);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedPlaylistIdx(null);
                        setDragOverPlaylistIdx(null);
                      }}
                      onClick={() => onSelectPlaylistItem?.(idx)}
                      className={`flex items-center justify-between gap-2.5 px-3 py-2.5 transition-colors cursor-pointer select-none ${
                        isDragging
                          ? 'opacity-45 bg-[#EAEAEA] dark:bg-[#212121]'
                          : isDropTarget
                          ? 'bg-[#E5E5E5] border-y border-[#0F0F0F] dark:bg-red-500/15 dark:border-red-500'
                          : isCurrent
                          ? 'bg-[#F2F2F2] dark:bg-[#272727]'
                          : 'hover:bg-neutral-100 dark:hover:bg-[#272727]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {onReorderPlaylistItems && (
                          <span
                            onClick={(e) => e.stopPropagation()}
                            className="text-neutral-400 hover:text-[#0F0F0F] dark:text-[#717171] dark:hover:text-white cursor-grab shrink-0"
                            title="Arrastrar para reordenar"
                          >
                            <GripVertical className="h-3.5 w-3.5" />
                          </span>
                        )}

                        <span className="w-5 text-center font-mono text-[11px] font-bold shrink-0">
                          {isCurrent ? (
                            <Play className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-white fill-current mx-auto" />
                          ) : (
                            <span className="text-[#606060] dark:text-[#AAAAAA]">{idx + 1}</span>
                          )}
                        </span>

                        <div className="relative w-20 aspect-video rounded-md overflow-hidden bg-neutral-200 dark:bg-[#272727] shrink-0">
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
                            <span className="absolute bottom-0.5 right-0.5 rounded bg-black/85 px-1 py-0.2 text-[9px] font-mono text-white">
                              {item.durationText}
                            </span>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs font-semibold truncate ${
                              isCurrent ? 'text-[#0F0F0F] dark:text-white' : 'text-[#0F0F0F] dark:text-[#F1F1F1]'
                            }`}
                          >
                            {item.title}
                          </p>
                          <p className="text-[10px] text-[#606060] dark:text-[#AAAAAA] truncate">
                            {item.channelTitle}
                          </p>
                        </div>
                      </div>

                      {onReorderPlaylistItems && (
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              onReorderPlaylistItems(idx, idx - 1);
                            }}
                            aria-label="Subir en la lista"
                            className="p-1.5 rounded-md bg-white hover:bg-neutral-100 border border-black/10 text-[#0F0F0F] dark:border-transparent dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === playlist.items.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              onReorderPlaylistItems(idx, idx + 1);
                            }}
                            aria-label="Bajar en la lista"
                            className="p-1.5 rounded-md bg-white hover:bg-neutral-100 border border-black/10 text-[#0F0F0F] dark:border-transparent dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] disabled:opacity-30 disabled:pointer-events-none cursor-pointer"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 5. SIGUIENTE + REPRODUCIR AUTOMÁTICAMENTE + LISTA COMPACTA DE RELACIONADOS */}
        <div className="mt-2 border-t border-black/10 dark:border-white/10 px-3.5 pt-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[#0F0F0F] dark:text-white">Siguiente</span>

            <button
              type="button"
              role="switch"
              aria-checked={autoplayNext}
              onClick={() => onToggleAutoplayNext(!autoplayNext)}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">Reproducir automáticamente</span>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  autoplayNext ? 'bg-[#0F0F0F] dark:bg-[#CC0000]' : 'bg-neutral-300 dark:bg-[#3F3F3F]'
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
                  <div className="w-40 aspect-video rounded-lg bg-[#F2F2F2] dark:bg-[#272727] shrink-0" />
                  <div className="flex-1 space-y-2 py-1">
                    <div className="h-3.5 bg-[#F2F2F2] dark:bg-[#272727] rounded w-11/12" />
                    <div className="h-3.5 bg-[#F2F2F2] dark:bg-[#272727] rounded w-3/4" />
                    <div className="h-3 bg-[#F2F2F2] dark:bg-[#272727] rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : relatedVideos.length === 0 ? (
            <div className="rounded-xl bg-[#F8F8F8] dark:bg-[#181818] p-4 text-center text-xs text-[#606060] dark:text-[#AAAAAA]">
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
                  <div className="relative w-40 aspect-video rounded-lg overflow-hidden bg-neutral-200 dark:bg-[#272727] shrink-0">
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
                    <h3 className="text-[13px] font-medium text-[#0F0F0F] dark:text-[#F1F1F1] leading-snug line-clamp-2">
                      {rel.title}
                    </h3>
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA] truncate">{rel.channelTitle}</p>
                    {(rel.viewCountText || rel.publishedAt) && (
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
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
                    className="w-full flex items-center justify-center gap-2 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] border border-black/10 text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:border-white/10 py-2.5 px-4 text-xs font-semibold dark:text-white transition-colors disabled:opacity-60 cursor-pointer"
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

      {/* BOTÓN FLOTANTE INFERIOR IZQUIERDO: IR AL HOME */}
      <div className="fixed bottom-5 left-5 z-[45]">
        <button
          type="button"
          onClick={() => {
            setIsFabOpen(false);
            if (onGoHome) {
              onGoHome();
            } else {
              onBackToResults();
            }
          }}
          aria-label="Ir al inicio"
          title="Ir al inicio"
          className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-2xl transition-all cursor-pointer ${
            isLandscape
              ? 'bg-[#212121]/60 hover:bg-[#212121]/90 text-white/85 border-white/15 backdrop-blur-md'
              : 'bg-white/95 hover:bg-neutral-100 text-[#0F0F0F] border-black/15 dark:bg-[#212121]/90 dark:hover:bg-[#2F2F2F] dark:text-white dark:border-white/20 backdrop-blur-md'
          }`}
        >
          <Home className="h-5 w-5" />
        </button>
      </div>

      {/* 6. BOTÓN FLOTANTE INFERIOR DERECHO */}
      <div className="fixed bottom-5 right-5 z-[45]">
        {isFabOpen && (
          <div
            onClick={() => setIsFabOpen(false)}
            className="fixed inset-0 bg-black/50 dark:bg-black/65 backdrop-blur-xs -z-10"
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
              <span className="rounded-full bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#212121] dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold dark:text-white shadow-md whitespace-nowrap">
                Atrás
              </span>
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white hover:bg-neutral-100 border border-black/15 text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:border-white/20 dark:text-white shadow-xl">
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
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] border border-white/20 text-white shadow-xl">
                <Search className="h-5 w-5" />
              </span>
              <span className="rounded-full bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#212121] dark:border-white/15 px-2 py-0.5 text-[10px] font-semibold dark:text-white shadow-md whitespace-nowrap">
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
                ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1]'
                : isLandscape
                ? 'bg-[#212121]/60 hover:bg-[#212121]/90 text-white/85 border-white/15 backdrop-blur-md'
                : 'bg-white/95 hover:bg-neutral-100 text-[#0F0F0F] border-black/15 dark:bg-[#212121]/90 dark:hover:bg-[#2F2F2F] dark:text-white dark:border-white/20 backdrop-blur-md'
            }`}
          >
            {isFabOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* 7. POPUP DE BÚSQUEDA RÁPIDA EN EL CENTRO (al tocar la lupita) */}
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
