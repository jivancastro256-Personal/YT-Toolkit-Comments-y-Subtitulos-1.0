'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Star,
  Video,
  Eye,
  Calendar,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  ArrowUpDown,
  Play,
  Download,
  Check,
  Loader2,
  ShieldCheck,
  Share2,
  Home,
  Clapperboard,
  Radio,
  ListVideo,
  Link2,
  Globe,
  MapPin,
  Info,
  PlaySquare,
} from 'lucide-react';
import {
  ChannelDetails,
  ChannelHomeSection,
  ChannelPlaylistItem,
  ChannelTabKey,
  UserPlaylist,
  WatchPlaylistContext,
  YouTubeSearchResultItem,
} from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import { YouTubeWatchViewer } from '@/components/YouTubeWatchViewer';

type SortOption = 'views_desc' | 'views_asc' | 'date_desc' | 'date_asc';

type ChannelSortableVideo = YouTubeSearchResultItem & {
  viewsNumber?: number;
  publishedTimestamp?: number;
  durationSeconds?: number;
};

interface ChannelDashboardProps {
  channel: ChannelDetails;
  onBack: () => void;
  onSelectVideoForWatch?: (
    video: YouTubeSearchResultItem,
    playlistContext?: WatchPlaylistContext
  ) => void;
  onDownloadAudioVideo: (videoId: string) => void;
  apiKey?: string;
  onChannelFavoriteChanged?: () => void;
}

function getDefaultChannelTab(ch: ChannelDetails): ChannelTabKey {
  if (ch.videos && ch.videos.length > 0) return 'videos';
  if (ch.liveStreams && ch.liveStreams.length > 0) return 'live';
  if (ch.shorts && ch.shorts.length > 0) return 'shorts';
  if (ch.homeSections && ch.homeSections.length > 0) return 'home';
  if (ch.playlists && ch.playlists.length > 0) return 'playlists';
  return 'home';
}

function sortVideoList(
  items: YouTubeSearchResultItem[],
  sortBy: SortOption
): ChannelSortableVideo[] {
  const sorted = [...(items as ChannelSortableVideo[])];
  if (sortBy === 'views_desc') {
    sorted.sort((a, b) => (b.viewsNumber || 0) - (a.viewsNumber || 0));
  } else if (sortBy === 'views_asc') {
    sorted.sort((a, b) => (a.viewsNumber || 0) - (b.viewsNumber || 0));
  } else if (sortBy === 'date_desc') {
    sorted.sort((a, b) => (b.publishedTimestamp || 0) - (a.publishedTimestamp || 0));
  } else if (sortBy === 'date_asc') {
    sorted.sort((a, b) => (a.publishedTimestamp || 0) - (b.publishedTimestamp || 0));
  }
  return sorted;
}

function formatLinkDisplayUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const cleanHost = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    return `${cleanHost}${path}`.slice(0, 60);
  } catch {
    return url.replace(/^https?:\/\//i, '').slice(0, 60);
  }
}

function buildPlaylistWatchContext(
  playlistId: string,
  playlistTitle: string,
  items: YouTubeSearchResultItem[],
  initialIndex: number
): WatchPlaylistContext {
  const now = Date.now();
  const userPlaylist: UserPlaylist = {
    id: `yt-channel-pl-${playlistId}`,
    name: playlistTitle || 'Lista del canal',
    createdAt: now,
    updatedAt: now,
    items: items.map((v) => ({
      id: v.id,
      title: v.title,
      channelTitle: v.channelTitle,
      thumbnailUrl: v.thumbnailUrl,
      durationText: v.durationText,
      durationSeconds: (v as ChannelSortableVideo).durationSeconds,
    })),
  };

  return {
    playlist: userPlaylist,
    initialIndex: Math.max(0, Math.min(initialIndex, items.length - 1)),
    shuffle: false,
    autoplayNext: true,
  };
}

export function ChannelDashboard({
  channel,
  onBack,
  onSelectVideoForWatch,
  onDownloadAudioVideo,
  apiKey,
  onChannelFavoriteChanged,
}: ChannelDashboardProps) {
  const [isFavorite, setIsFavorite] = useState(false);
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const [isLinksExpanded, setIsLinksExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<ChannelTabKey>(() => getDefaultChannelTab(channel));
  const [sortByTab, setSortByTab] = useState<Record<'videos' | 'shorts' | 'live', SortOption>>({
    videos: 'views_desc',
    shorts: 'views_desc',
    live: 'date_desc',
  });
  const [copiedShare, setCopiedShare] = useState(false);
  const [favoriteSuccessToast, setFavoriteSuccessToast] = useState<string | null>(null);

  // Estado de Listas de Reproducción del canal
  const [selectedPlaylist, setSelectedPlaylist] = useState<ChannelPlaylistItem | null>(null);
  const [playlistCache, setPlaylistCache] = useState<
    Record<string, { title: string; videos: YouTubeSearchResultItem[] }>
  >({});
  const [isPlaylistLoading, setIsPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);

  // Video seleccionado para la vista directa de ficha tipo YouTube Watch (fallback si no hay callback padre)
  const [activeWatchVideo, setActiveWatchVideo] = useState<YouTubeSearchResultItem | null>(null);
  const [activeWatchPlaylist, setActiveWatchPlaylist] = useState<WatchPlaylistContext | null>(null);

  const repository = getContentRepository();

  // Verificar si el canal ya está guardado en favoritos de Supabase
  useEffect(() => {
    let isMounted = true;
    void (async () => {
      const fav = await repository.isFavoriteChannel(channel.channelId);
      if (isMounted) setIsFavorite(fav);
    })();
    return () => {
      isMounted = false;
    };
  }, [channel.channelId, repository]);

  // Reiniciar estados visuales cuando cambia el canal según el patrón recomendado de React
  const [prevChannelId, setPrevChannelId] = useState(channel.channelId);
  if (channel.channelId !== prevChannelId) {
    setPrevChannelId(channel.channelId);
    setActiveTab(getDefaultChannelTab(channel));
    setIsDescExpanded(false);
    setIsLinksExpanded(false);
    setSelectedPlaylist(null);
    setPlaylistError(null);
    setActiveWatchVideo(null);
    setActiveWatchPlaylist(null);
  }

  const rawVideos = useMemo(() => channel.videos || [], [channel.videos]);
  const rawShorts = useMemo(() => channel.shorts || [], [channel.shorts]);
  const rawLiveStreams = useMemo(() => channel.liveStreams || [], [channel.liveStreams]);
  const channelPlaylists = useMemo(() => channel.playlists || [], [channel.playlists]);
  const channelLinks = useMemo(() => channel.links || [], [channel.links]);
  const channelHomeSections = useMemo(() => channel.homeSections || [], [channel.homeSections]);

  const sortedVideos = useMemo(
    () => sortVideoList(rawVideos, sortByTab.videos),
    [rawVideos, sortByTab.videos]
  );
  const sortedShorts = useMemo(
    () => sortVideoList(rawShorts, sortByTab.shorts),
    [rawShorts, sortByTab.shorts]
  );
  const sortedLiveStreams = useMemo(
    () => sortVideoList(rawLiveStreams, sortByTab.live),
    [rawLiveStreams, sortByTab.live]
  );

  const hasActiveLiveNow = useMemo(
    () => rawLiveStreams.some((v) => v.badges?.includes('EN VIVO')),
    [rawLiveStreams]
  );

  // Fallback para Inicio si Innertube no devolvió estanterías dedicadas
  const effectiveHomeSections = useMemo<Array<ChannelHomeSection & { targetTab?: ChannelTabKey }>>(() => {
    if (channelHomeSections.length > 0) return channelHomeSections;
    const sections: Array<ChannelHomeSection & { targetTab?: ChannelTabKey }> = [];
    if (rawLiveStreams.length > 0) {
      sections.push({
        title: 'Directos y emisiones recientes',
        items: sortedLiveStreams.slice(0, 6),
        targetTab: 'live',
      });
    }
    if (rawVideos.length > 0) {
      sections.push({
        title: 'Videos populares del canal',
        items: sortedVideos.slice(0, 6),
        targetTab: 'videos',
      });
    }
    if (rawShorts.length > 0) {
      sections.push({
        title: 'Shorts',
        items: sortedShorts.slice(0, 6),
        targetTab: 'shorts',
      });
    }
    return sections;
  }, [
    channelHomeSections,
    rawLiveStreams.length,
    rawShorts.length,
    rawVideos.length,
    sortedLiveStreams,
    sortedShorts,
    sortedVideos,
  ]);

  const canonicalChannelUrl = `https://www.youtube.com/${
    channel.handle || `channel/${channel.channelId}`
  }`;

  // Alternar favorito del canal
  const handleToggleFavorite = async () => {
    try {
      if (isFavorite) {
        await repository.removeFavoriteChannel(channel.channelId);
        setIsFavorite(false);
        setFavoriteSuccessToast('Canal eliminado de tus favoritos');
      } else {
        await repository.saveFavoriteChannel({
          channelId: channel.channelId,
          title: channel.title,
          handle: channel.handle,
          customUrl: channel.customUrl,
          avatarUrl: channel.avatarUrl,
          bannerUrl: channel.bannerUrl,
          subscriberCount: channel.subscriberCount,
          videoCount: channel.videoCount,
          description: channel.description,
          addedAt: Date.now(),
        });
        setIsFavorite(true);
        setFavoriteSuccessToast(`¡${channel.title} añadido a Canales Favoritos!`);
      }
      if (onChannelFavoriteChanged) onChannelFavoriteChanged();
      setTimeout(() => setFavoriteSuccessToast(null), 3000);
    } catch {
      // Manejo silencioso
    }
  };

  const handleChangeSort = (tab: 'videos' | 'shorts' | 'live', newSort: SortOption) => {
    setSortByTab((prev) => ({
      ...prev,
      [tab]: newSort,
    }));
  };

  const handleShareChannel = () => {
    navigator.clipboard.writeText(canonicalChannelUrl);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  const handleOpenVideoFicha = (
    video: YouTubeSearchResultItem,
    playlistContext?: WatchPlaylistContext
  ) => {
    if (onSelectVideoForWatch) {
      onSelectVideoForWatch(video, playlistContext);
    } else {
      setActiveWatchVideo(video);
      setActiveWatchPlaylist(playlistContext ?? null);
    }
  };

  const handleOpenChannelPlaylist = async (playlist: ChannelPlaylistItem) => {
    setSelectedPlaylist(playlist);
    setPlaylistError(null);

    if (playlistCache[playlist.id]) {
      return;
    }

    setIsPlaylistLoading(true);
    try {
      const q = new URLSearchParams({ playlistId: playlist.id });
      if (apiKey) q.set('apiKey', apiKey);
      const res = await fetch(`/api/youtube/channel?${q.toString()}`);
      const data = await res.json();

      if (!res.ok || !Array.isArray(data.videos)) {
        throw new Error(data.error || 'No se pudo cargar los videos de esta lista.');
      }

      setPlaylistCache((prev) => ({
        ...prev,
        [playlist.id]: {
          title: data.title || playlist.title,
          videos: data.videos,
        },
      }));
    } catch (err: unknown) {
      setPlaylistError(
        (err as Error)?.message || 'Error al cargar los videos de la lista de reproducción.'
      );
    } finally {
      setIsPlaylistLoading(false);
    }
  };

  // Si hay un video activo seleccionado dentro del canal (modo fallback local), renderizar su ficha
  if (activeWatchVideo) {
    return (
      <YouTubeWatchViewer
        video={activeWatchVideo}
        playlistContext={activeWatchPlaylist}
        onBackToResults={() => {
          setActiveWatchVideo(null);
          setActiveWatchPlaylist(null);
        }}
        apiKey={apiKey}
        onFavoriteChanged={onChannelFavoriteChanged}
      />
    );
  }

  const renderVideoCard = (
    video: YouTubeSearchResultItem,
    options?: {
      isLiveSection?: boolean;
      isShortSection?: boolean;
      playlistContext?: WatchPlaylistContext;
    }
  ) => {
    const isLiveNow = Boolean(video.badges?.includes('EN VIVO'));
    const isRecordedLive =
      !isLiveNow &&
      (Boolean(options?.isLiveSection) || Boolean(video.badges?.includes('Directo')));
    const isShortCard =
      Boolean(options?.isShortSection) || Boolean(video.badges?.includes('Shorts'));

    return (
      <div
        key={`${options?.isLiveSection ? 'live' : options?.isShortSection ? 'short' : 'vid'}-${video.id}`}
        className="group flex flex-col rounded-2xl border border-neutral-200/90 bg-white overflow-hidden shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20"
      >
        {/* Miniatura con duración / badge -> Abre la ficha del video */}
        <div
          onClick={() => handleOpenVideoFicha(video, options?.playlistContext)}
          className="relative aspect-video w-full overflow-hidden bg-neutral-900 cursor-pointer"
        >
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0F0F0F] shadow-lg">
              <Play className="h-5 w-5 fill-current ml-0.5" />
            </div>
          </div>

          {/* Badges arriba izquierda (En directo / Directo grabado / Short) */}
          {isLiveNow && (
            <div className="absolute top-2 left-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm">
                <Radio className="h-3 w-3 animate-pulse" />
                <span>EN VIVO</span>
              </span>
            </div>
          )}
          {isRecordedLive && (
            <div className="absolute top-2 left-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-neutral-900/90 border border-white/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white backdrop-blur-xs">
                <Radio className="h-3 w-3 text-red-400" />
                <span>Directo</span>
              </span>
            </div>
          )}
          {!isLiveNow && !isRecordedLive && isShortCard && (
            <div className="absolute top-2 left-2">
              <span className="inline-flex items-center gap-1 rounded-md bg-[#CC0000] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm">
                <Clapperboard className="h-3 w-3" />
                <span>Short</span>
              </span>
            </div>
          )}

          {/* Duración abajo derecha */}
          {!isLiveNow && (
            <div className="absolute bottom-2 right-2">
              <span className="rounded-md bg-black/85 px-2 py-0.5 text-[11px] font-mono font-bold text-white backdrop-blur-xs">
                {video.durationText && video.durationText !== '0:00'
                  ? video.durationText
                  : isShortCard
                    ? 'Short'
                    : '0:00'}
              </span>
            </div>
          )}
        </div>

        {/* Contenido -> Abre la ficha del video */}
        <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
          <div className="space-y-1.5">
            <h4
              onClick={() => handleOpenVideoFicha(video, options?.playlistContext)}
              className="text-xs sm:text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading line-clamp-2 leading-snug transition-colors cursor-pointer"
              title={video.title}
            >
              {video.title}
            </h4>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono text-[#606060] dark:text-[#AAAAAA]">
              <span className="flex items-center gap-1 font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                <Eye className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
                <span>{video.viewCountText || '0 vistas'}</span>
              </span>

              {video.publishedAt && (
                <span className="flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  <span>{video.publishedAt}</span>
                </span>
              )}
            </div>
          </div>

          {/* Acciones del video: Ver Ficha (Directo) y Descargar */}
          <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-neutral-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => handleOpenVideoFicha(video, options?.playlistContext)}
              className="flex items-center justify-center gap-1.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] py-1.5 px-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
              title="Ver ficha del video, reproducir y comentarios"
            >
              <Play className="h-3 w-3 text-[#0F0F0F] dark:text-[#F1F1F1] fill-current" />
              <span>Ver Ficha</span>
            </button>

            <button
              type="button"
              onClick={() => onDownloadAudioVideo(video.id)}
              className="flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] py-1.5 px-2 text-xs font-bold text-white transition-colors cursor-pointer"
              title="Descargar audio MP3 o video"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Descargar</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderSortBar = (tabKey: 'videos' | 'shorts' | 'live') => {
    const activeSort = sortByTab[tabKey];
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <span className="text-[#606060] dark:text-[#AAAAAA] font-medium flex items-center gap-1 mr-1">
          <ArrowUpDown className="h-3.5 w-3.5" />
          <span>Ordenar:</span>
        </span>

        {[
          { id: 'views_desc', label: 'Más vistos' },
          { id: 'views_asc', label: 'Menos vistos' },
          { id: 'date_desc', label: 'Más nuevos' },
          { id: 'date_asc', label: 'Más antiguos' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => handleChangeSort(tabKey, opt.id as SortOption)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              activeSort === opt.id
                ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F] shadow-2xs'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    );
  };

  const channelTabs: Array<{
    key: ChannelTabKey;
    label: string;
    count?: number;
    icon: React.ReactNode;
    highlightLive?: boolean;
  }> = [
    {
      key: 'home',
      label: 'Inicio',
      icon: <Home className="h-4 w-4" />,
    },
    {
      key: 'videos',
      label: 'Videos',
      count: rawVideos.length,
      icon: <Video className="h-4 w-4" />,
    },
    {
      key: 'shorts',
      label: 'Shorts',
      count: rawShorts.length,
      icon: <Clapperboard className="h-4 w-4" />,
    },
    {
      key: 'live',
      label: 'En directo',
      count: rawLiveStreams.length,
      icon: <Radio className="h-4 w-4" />,
      highlightLive: hasActiveLiveNow,
    },
    {
      key: 'playlists',
      label: 'Listas',
      count: channelPlaylists.length,
      icon: <ListVideo className="h-4 w-4" />,
    },
  ];

  const activeLoadedPlaylist = selectedPlaylist ? playlistCache[selectedPlaylist.id] : null;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* 1. Barra de Navegación "Atrás" */}
      <div className="flex items-center justify-between gap-2">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-4 py-2 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs hover:shadow-xs transition-all cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Volver al Buscador de Canales</span>
        </button>

        <div className="flex items-center gap-2">
          <button
            onClick={handleShareChannel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] transition-colors shadow-2xs cursor-pointer"
            title="Copiar enlace del canal"
          >
            {copiedShare ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Share2 className="h-3.5 w-3.5" />}
            <span>{copiedShare ? 'Enlace copiado' : 'Compartir'}</span>
          </button>

          <a
            href={canonicalChannelUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] transition-colors"
          >
            <span>Ver en YouTube</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Toast de confirmación de Favoritos */}
      {favoriteSuccessToast && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 animate-in fade-in zoom-in-95 duration-200 shadow-xs">
          <Check className="h-4 w-4 shrink-0" />
          <span>{favoriteSuccessToast}</span>
        </div>
      )}

      {/* 2. Banner de Portada del Canal */}
      <div className="relative rounded-3xl overflow-hidden border border-neutral-200/90 dark:border-white/10 shadow-xs bg-neutral-900 dark:bg-[#181818]">
        <div className="h-36 sm:h-48 md:h-56 w-full relative">
          {channel.bannerUrl ? (
            <img
              src={channel.bannerUrl}
              alt={`Banner de ${channel.title}`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="h-full w-full bg-gradient-to-r from-neutral-900 via-neutral-800 to-[#1e293b] dark:bg-none dark:bg-[#212121] flex items-center justify-center">
              <span className="text-white/20 text-4xl sm:text-6xl font-bold font-heading select-none">
                {channel.title}
              </span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
        </div>

        {/* 3. Encabezado del Perfil (Avatar + Info + Botones) */}
        <div className="p-5 sm:p-6 bg-white dark:bg-[#181818] flex flex-col md:flex-row md:items-end justify-between gap-5 -mt-12 sm:-mt-14 relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-end gap-4">
            {/* Avatar del canal */}
            <div className="relative h-24 w-24 sm:h-28 sm:w-28 rounded-full p-1 bg-white dark:bg-[#181818] shadow-xl shrink-0">
              <img
                src={channel.avatarUrl}
                alt={channel.title}
                referrerPolicy="no-referrer"
                className="h-full w-full rounded-full object-cover border border-neutral-200 dark:border-white/10"
              />
            </div>

            {/* Datos del Canal */}
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading leading-tight truncate">
                  {channel.title}
                </h1>
                <span title="Canal Verificado">
                  <ShieldCheck className="h-5 w-5 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#606060] dark:text-[#AAAAAA]">
                <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] font-mono">
                  {channel.handle || `@${channel.title.replace(/\s+/g, '').toLowerCase()}`}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  {channel.subscriberCount || 'Suscriptores no revelados'}
                </span>
                <span aria-hidden="true">·</span>
                <span>{channel.videoCount || `${rawVideos.length} videos`}</span>
              </div>
            </div>
          </div>

          {/* Botón de Favoritos y Acciones Principales */}
          <div className="flex items-center gap-2.5 self-start md:self-auto shrink-0">
            <button
              onClick={handleToggleFavorite}
              className={`flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold transition-all shadow-xs cursor-pointer ${
                isFavorite
                  ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20'
                  : 'bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F]'
              }`}
            >
              <Star className={`h-4 w-4 ${isFavorite ? 'fill-current text-white' : ''}`} />
              <span>{isFavorite ? 'En Favoritos' : 'Agregar a Canales Favoritos'}</span>
            </button>
          </div>
        </div>

        {/* 4. Descripción Expandible + Desplegable de "Enlaces y más información" (oculto por defecto) */}
        <div className="px-5 pb-5 sm:px-6 sm:pb-6 bg-white dark:bg-[#181818] border-t border-neutral-100 dark:border-white/10 pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-[#606060] dark:text-[#AAAAAA]">
              {channel.viewCount && (
                <span className="flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
                  <span>{channel.viewCount}</span>
                </span>
              )}
              {channel.joinedDate && (
                <span className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Se unió en {channel.joinedDate}</span>
                </span>
              )}
              {channel.country && (
                <span className="flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  <span>{channel.country}</span>
                </span>
              )}
            </div>

            {channel.description && (
              <button
                type="button"
                onClick={() => setIsDescExpanded(!isDescExpanded)}
                className="flex items-center gap-1 text-xs font-semibold text-[#0F0F0F] dark:text-[#3EA6FF] hover:underline cursor-pointer"
              >
                <span>{isDescExpanded ? 'Menos info' : 'Ver descripción completa'}</span>
                {isDescExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>

          {channel.description && isDescExpanded && (
            <div className="p-4 rounded-2xl bg-[#FAFAFA] dark:bg-[#272727] border border-neutral-200/80 dark:border-white/10 text-xs text-[#606060] dark:text-[#F1F1F1] leading-relaxed whitespace-pre-wrap animate-in fade-in duration-150">
              {channel.description}
            </div>
          )}

          {/* Desplegable: Enlaces y más información (oculto por defecto) */}
          <div className="pt-1 border-t border-neutral-100 dark:border-white/10">
            <button
              type="button"
              onClick={() => setIsLinksExpanded((prev) => !prev)}
              aria-expanded={isLinksExpanded}
              className="w-full flex items-center justify-between gap-2 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:text-[#3EA6FF] dark:hover:text-[#3EA6FF] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Link2 className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
                <span>Enlaces y más información</span>
                {channelLinks.length > 0 && (
                  <span className="rounded-md bg-[#F2F2F2] dark:bg-[#272727] px-1.5 py-0.5 text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                    {channelLinks.length}
                  </span>
                )}
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                <span>{isLinksExpanded ? 'Ocultar' : 'Mostrar más'}</span>
                {isLinksExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
              </span>
            </button>

            {isLinksExpanded && (
              <div className="mt-2 p-4 rounded-2xl bg-[#FAFAFA] dark:bg-[#212121] border border-neutral-200/80 dark:border-white/10 space-y-4 animate-in fade-in duration-150">
                {/* Enlaces del canal */}
                <div className="space-y-2">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" />
                    <span>Enlaces del canal</span>
                  </h4>

                  {channelLinks.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {channelLinks.map((lnk, idx) => (
                        <a
                          key={`${lnk.url}-${idx}`}
                          href={lnk.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between gap-2 rounded-xl border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-50 dark:hover:bg-[#303030] px-3 py-2 text-xs transition-colors group"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                              {lnk.title || 'Enlace'}
                            </div>
                            <div className="text-[11px] text-[#065FD4] dark:text-[#3EA6FF] truncate font-mono">
                              {formatLinkDisplayUrl(lnk.url)}
                            </div>
                          </div>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA] group-hover:text-[#0F0F0F] dark:group-hover:text-white" />
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                      Este canal no tiene enlaces externos públicos registrados.
                    </p>
                  )}
                </div>

                {/* Más información del canal */}
                <div className="space-y-2 pt-2 border-t border-neutral-200/70 dark:border-white/10">
                  <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5">
                    <Info className="h-3.5 w-3.5" />
                    <span>Más información</span>
                  </h4>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-[#606060] dark:text-[#CCCCCC]">
                    <div className="flex items-center gap-2">
                      <Globe className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                      <a
                        href={canonicalChannelUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-[#065FD4] dark:text-[#3EA6FF] hover:underline truncate font-mono"
                      >
                        {formatLinkDisplayUrl(canonicalChannelUrl)}
                      </a>
                    </div>

                    {channel.viewCount && (
                      <div className="flex items-center gap-2">
                        <Eye className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                        <span>{channel.viewCount}</span>
                      </div>
                    )}

                    {channel.joinedDate && (
                      <div className="flex items-center gap-2">
                        <Calendar className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                        <span>Se unió en {channel.joinedDate}</span>
                      </div>
                    )}

                    {channel.country && (
                      <div className="flex items-center gap-2">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                        <span>País: {channel.country}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 5. MENÚ DE NAVEGACIÓN DEL CANAL (Inicio · Videos · Shorts · En directo · Listas) */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label={`Secciones del canal ${channel.title}`}
          className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-1.5 shadow-xs flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {channelTabs.map((tab) => {
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  isActive
                    ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F] shadow-xs'
                    : 'text-[#606060] hover:text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] dark:hover:bg-[#272727]'
                }`}
              >
                <span className={tab.highlightLive && !isActive ? 'text-red-500' : ''}>
                  {tab.icon}
                </span>
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-mono ${
                      isActive
                        ? 'bg-white/20 text-white dark:bg-black/15 dark:text-[#0F0F0F]'
                        : 'bg-[#F2F2F2] text-[#606060] dark:bg-[#272727] dark:text-[#AAAAAA]'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* CONTENIDO SEGÚN PESTAÑA ACTIVA */}

        {/* TAB: INICIO */}
        {activeTab === 'home' && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 shadow-xs flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Home className="h-4 w-4 text-[#0F0F0F] dark:text-[#FF0000]" />
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Inicio de {channel.title}
                </h3>
              </div>
              <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                Resumen y destacados del canal
              </span>
            </div>

            {effectiveHomeSections.length > 0 ? (
              <div className="space-y-6">
                {effectiveHomeSections.map((section, idx) => (
                  <div key={`${section.title}-${idx}`} className="space-y-3">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <h4 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                        {section.title}
                      </h4>
                      {section.targetTab && (
                        <button
                          type="button"
                          onClick={() => setActiveTab(section.targetTab!)}
                          className="text-xs font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:underline cursor-pointer"
                        >
                          Ver todo
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {section.items.map((item) =>
                        renderVideoCard(item, {
                          isLiveSection: item.badges?.some((b) =>
                            /vivo|directo/i.test(b)
                          ),
                          isShortSection: item.badges?.includes('Shorts'),
                        })
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 text-xs text-[#606060] dark:text-[#AAAAAA]">
                No se encontraron secciones destacadas en la portada de este canal.
              </div>
            )}
          </div>
        )}

        {/* TAB: VIDEOS */}
        {activeTab === 'videos' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Video className="h-4 w-4 text-[#0F0F0F] dark:text-[#FF0000]" />
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Videos de {channel.title} ({sortedVideos.length})
                </h3>
              </div>

              {renderSortBar('videos')}
            </div>

            {sortedVideos.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {sortedVideos.map((video) => renderVideoCard(video))}
              </div>
            ) : (
              <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 text-xs text-[#606060] dark:text-[#AAAAAA]">
                No se encontraron videos disponibles para este canal.
              </div>
            )}
          </div>
        )}

        {/* TAB: SHORTS */}
        {activeTab === 'shorts' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clapperboard className="h-4 w-4 text-[#CC0000]" />
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Shorts de {channel.title} ({sortedShorts.length})
                </h3>
              </div>

              {sortedShorts.length > 0 && renderSortBar('shorts')}
            </div>

            {sortedShorts.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {sortedShorts.map((shortItem) =>
                  renderVideoCard(shortItem, { isShortSection: true })
                )}
              </div>
            ) : (
              <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 text-xs text-[#606060] dark:text-[#AAAAAA]">
                Este canal no tiene Shorts publicados.
              </div>
            )}
          </div>
        )}

        {/* TAB: EN DIRECTO (Transmisiones en vivo y grabadas) */}
        {activeTab === 'live' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-[#CC0000]" />
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  En directo · {channel.title} ({sortedLiveStreams.length})
                </h3>
              </div>

              {sortedLiveStreams.length > 0 && renderSortBar('live')}
            </div>

            {sortedLiveStreams.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {sortedLiveStreams.map((streamItem) =>
                  renderVideoCard(streamItem, { isLiveSection: true })
                )}
              </div>
            ) : (
              <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 text-xs text-[#606060] dark:text-[#AAAAAA]">
                Este canal no tiene transmisiones en directo ni directos grabados disponibles.
              </div>
            )}
          </div>
        )}

        {/* TAB: LISTAS DE REPRODUCCIÓN */}
        {activeTab === 'playlists' && (
          <div className="space-y-4">
            {selectedPlaylist ? (
              <div className="space-y-4">
                {/* Barra superior de la lista seleccionada */}
                <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlaylist(null);
                        setPlaylistError(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3 py-1.5 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors shrink-0 cursor-pointer"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      <span>Volver a listas</span>
                    </button>

                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading truncate">
                        {activeLoadedPlaylist?.title || selectedPlaylist.title}
                      </h3>
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                        {activeLoadedPlaylist
                          ? `${activeLoadedPlaylist.videos.length} videos cargados`
                          : selectedPlaylist.videoCountText || 'Lista de reproducción'}
                      </p>
                    </div>
                  </div>

                  {activeLoadedPlaylist && activeLoadedPlaylist.videos.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const ctx = buildPlaylistWatchContext(
                          selectedPlaylist.id,
                          activeLoadedPlaylist.title || selectedPlaylist.title,
                          activeLoadedPlaylist.videos,
                          0
                        );
                        handleOpenVideoFicha(activeLoadedPlaylist.videos[0], ctx);
                      }}
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F] px-4 py-2 text-xs font-bold shadow-xs transition-colors shrink-0 cursor-pointer"
                    >
                      <PlaySquare className="h-4 w-4" />
                      <span>Reproducir toda la lista</span>
                    </button>
                  )}
                </div>

                {isPlaylistLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 space-y-2">
                    <Loader2 className="h-7 w-7 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                      Cargando videos de la lista...
                    </span>
                  </div>
                ) : playlistError ? (
                  <div className="py-10 px-4 text-center rounded-2xl border border-red-200 dark:border-red-900/50 bg-red-50/70 dark:bg-red-950/20 space-y-3">
                    <p className="text-xs text-red-700 dark:text-red-300">{playlistError}</p>
                    <button
                      type="button"
                      onClick={() => void handleOpenChannelPlaylist(selectedPlaylist)}
                      className="rounded-xl bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F] px-4 py-1.5 text-xs font-bold cursor-pointer"
                    >
                      Reintentar
                    </button>
                  </div>
                ) : activeLoadedPlaylist && activeLoadedPlaylist.videos.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {activeLoadedPlaylist.videos.map((plVideo, idx) => {
                      const ctx = buildPlaylistWatchContext(
                        selectedPlaylist.id,
                        activeLoadedPlaylist.title || selectedPlaylist.title,
                        activeLoadedPlaylist.videos,
                        idx
                      );
                      return renderVideoCard(plVideo, { playlistContext: ctx });
                    })}
                  </div>
                ) : (
                  <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 text-xs text-[#606060] dark:text-[#AAAAAA]">
                    Esta lista no contiene videos públicos disponibles.
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 shadow-xs flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ListVideo className="h-4 w-4 text-[#0F0F0F] dark:text-[#FF0000]" />
                    <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                      Listas de reproducción de {channel.title} ({channelPlaylists.length})
                    </h3>
                  </div>
                </div>

                {channelPlaylists.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                    {channelPlaylists.map((pl) => (
                      <div
                        key={pl.id}
                        onClick={() => void handleOpenChannelPlaylist(pl)}
                        className="group flex flex-col rounded-2xl border border-neutral-200/90 bg-white overflow-hidden shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20 cursor-pointer"
                      >
                        <div className="relative aspect-video w-full overflow-hidden bg-neutral-900">
                          {pl.thumbnailUrl ? (
                            <img
                              src={pl.thumbnailUrl}
                              alt={pl.title}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : (
                            <div className="h-full w-full flex items-center justify-center bg-neutral-800 text-white/40">
                              <ListVideo className="h-10 w-10" />
                            </div>
                          )}

                          <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0F0F0F] shadow-lg">
                              <Play className="h-5 w-5 fill-current ml-0.5" />
                            </div>
                          </div>

                          <div className="absolute bottom-2 right-2">
                            <span className="inline-flex items-center gap-1 rounded-md bg-black/85 px-2 py-0.5 text-[11px] font-mono font-bold text-white backdrop-blur-xs">
                              <ListVideo className="h-3 w-3" />
                              <span>{pl.videoCountText || 'Lista'}</span>
                            </span>
                          </div>
                        </div>

                        <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                          <h4
                            className="text-xs sm:text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading line-clamp-2 leading-snug"
                            title={pl.title}
                          >
                            {pl.title}
                          </h4>

                          <div className="pt-2 border-t border-neutral-100 dark:border-white/10 flex items-center justify-between text-xs font-semibold text-[#065FD4] dark:text-[#3EA6FF]">
                            <span>Ver lista completa</span>
                            <ExternalLink className="h-3.5 w-3.5" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-12 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 text-xs text-[#606060] dark:text-[#AAAAAA]">
                    Este canal no tiene listas de reproducción públicas disponibles.
                  </div>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
