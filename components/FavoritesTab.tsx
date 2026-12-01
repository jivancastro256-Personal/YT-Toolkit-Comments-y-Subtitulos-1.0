'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Star,
  Users,
  Video,
  Play,
  Music2,
  Trash2,
  Search,
  Calendar,
  Clock,
  ArrowRight,
  Loader2,
  AlertCircle,
  X,
  RotateCcw,
  ChevronDown,
} from 'lucide-react';
import { FavoriteChannel, YouTubeVideoMetadata, YouTubeSearchResultItem } from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import {
  extractYouTubeVideoId,
  formatDateSafe,
  formatDuration,
  parseDurationTextToSeconds,
} from '@/lib/youtube';

interface FavoritesTabProps {
  onOpenChannel: (channelQuery: string) => void;
  onOpenVideoWatch: (video: YouTubeSearchResultItem) => void;
  onInspectVideo?: (videoId: string) => void;
  onDownloadAudioVideo: (videoId: string) => void;
  onNavigateToSearch: () => void;
  onFavoriteChanged?: () => void;
  apiKey?: string;
}

type DateSortOrder = 'newest' | 'oldest';
type DurationSortOrder = 'none' | 'desc' | 'asc';
type DurationRangeFilter = 'all' | 'shorts' | 'under5' | '5to20' | 'over20';

const PAGE_SIZE = 24;

function getResolvedDurationLabel(vid: YouTubeVideoMetadata): string | null {
  if (
    vid.duration &&
    vid.duration.trim() &&
    vid.duration.trim() !== '0:00' &&
    vid.duration.trim() !== '00:00' &&
    !/^n\/a$/i.test(vid.duration.trim())
  ) {
    return vid.duration.trim();
  }
  if (vid.durationSeconds && vid.durationSeconds > 0) {
    return formatDuration(vid.durationSeconds);
  }
  return null;
}

function getResolvedDurationSeconds(vid: YouTubeVideoMetadata): number {
  if (typeof vid.durationSeconds === 'number' && vid.durationSeconds > 0) {
    return vid.durationSeconds;
  }
  if (vid.duration) {
    return parseDurationTextToSeconds(vid.duration);
  }
  return 0;
}

function getChannelFilterKey(vid: YouTubeVideoMetadata): string {
  if (vid.channelId && vid.channelId.trim()) return `id:${vid.channelId.trim()}`;
  const title = (vid.channelTitle || '').trim().toLowerCase();
  return title ? `name:${title}` : '';
}

export function FavoritesTab({
  onOpenChannel,
  onOpenVideoWatch,
  onInspectVideo: _onInspectVideo,
  onDownloadAudioVideo,
  onNavigateToSearch,
  onFavoriteChanged,
  apiKey,
}: FavoritesTabProps) {
  const [subTab, setSubTab] = useState<'videos' | 'channels'>('videos');
  const [channels, setChannels] = useState<FavoriteChannel[]>([]);
  const [favoriteVideos, setFavoriteVideos] = useState<YouTubeVideoMetadata[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const attemptedDurationIdsRef = useRef<Set<string>>(new Set());

  // Buscador interno, filtros y paginación
  const [searchQuery, setSearchQuery] = useState('');
  const [dateSort, setDateSort] = useState<DateSortOrder>('newest');
  const [durationSort, setDurationSort] = useState<DurationSortOrder>('none');
  const [selectedChannelKey, setSelectedChannelKey] = useState<string>('all');
  const [durationRange, setDurationRange] = useState<DurationRangeFilter>('all');
  const [visibleVideosCount, setVisibleVideosCount] = useState(PAGE_SIZE);
  const [visibleChannelsCount, setVisibleChannelsCount] = useState(PAGE_SIZE);

  const repository = getContentRepository();

  useEffect(() => {
    let isMounted = true;
    void (async () => {
      try {
        const [favChannels, favVideos] = await Promise.all([
          repository.getFavoriteChannels(),
          repository.getFavoriteVideos(),
        ]);
        if (isMounted) {
          setChannels(favChannels);
          setFavoriteVideos(favVideos);
          if (favVideos.length === 0 && favChannels.length > 0) {
            setSubTab('channels');
          } else if (favVideos.length > 0) {
            setSubTab('videos');
          }
          setErrorMessage(null);
          setIsLoading(false);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setErrorMessage(
            (err as Error).message || 'No se pudieron cargar los favoritos desde Supabase.'
          );
          setIsLoading(false);
        }
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [repository]);

  // Resolver automáticamente duraciones faltantes para videos existentes en Favoritos
  useEffect(() => {
    const missingIds = favoriteVideos
      .filter((v) => !getResolvedDurationLabel(v) && !attemptedDurationIdsRef.current.has(v.videoId))
      .map((v) => v.videoId);

    if (missingIds.length === 0) return;

    missingIds.forEach((id) => attemptedDurationIdsRef.current.add(id));
    let cancelled = false;

    void (async () => {
      try {
        const res = await fetch('/api/youtube/durations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoIds: missingIds, apiKey }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const resolvedMap: Record<string, { duration: string; durationSeconds: number }> =
          data?.durations || {};
        const entries = Object.entries(resolvedMap);
        if (cancelled || entries.length === 0) return;

        setFavoriteVideos((prev) =>
          prev.map((vid) => {
            const match = resolvedMap[vid.videoId];
            if (!match) return vid;
            return {
              ...vid,
              duration: match.duration,
              durationSeconds: match.durationSeconds,
            };
          })
        );

        await Promise.all(
          entries.map(([videoId, info]) =>
            repository.updateVideoDuration(videoId, info.duration, info.durationSeconds)
          )
        );
      } catch {
        // Ignorar errores silenciosamente
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [favoriteVideos, apiKey, repository]);

  // Lista única de canales disponibles dentro de Videos Favoritos (para filtro rápido por canal)
  const availableChannelOptions = useMemo(() => {
    const map = new Map<string, { key: string; name: string; count: number }>();
    for (const vid of favoriteVideos) {
      const key = getChannelFilterKey(vid);
      if (!key) continue;
      const name = (vid.channelTitle || 'Canal').trim();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { key, name, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'es', { sensitivity: 'base' })
    );
  }, [favoriteVideos]);

  // Videos favoritos filtrados y ordenados
  const filteredAndSortedVideos = useMemo(() => {
    const cleanQuery = searchQuery.trim().toLowerCase();
    const extractedId = searchQuery.trim() ? extractYouTubeVideoId(searchQuery.trim()) : null;

    const filtered = favoriteVideos.filter((vid) => {
      // 1. Buscador interno (título, canal, etiquetas o URL/ID)
      if (cleanQuery) {
        const matchesId = extractedId ? vid.videoId === extractedId : false;
        const matchesTitle = (vid.title || '').toLowerCase().includes(cleanQuery);
        const matchesChannel = (vid.channelTitle || '').toLowerCase().includes(cleanQuery);
        const matchesTags = Array.isArray(vid.tags)
          ? vid.tags.some((t) => t.toLowerCase().includes(cleanQuery))
          : false;
        if (!matchesId && !matchesTitle && !matchesChannel && !matchesTags) {
          return false;
        }
      }

      // 2. Filtro rápido por canal
      if (selectedChannelKey !== 'all') {
        if (getChannelFilterKey(vid) !== selectedChannelKey) {
          return false;
        }
      }

      // 3. Filtro rápido por tipo / rango de duración
      if (durationRange !== 'all') {
        const sec = getResolvedDurationSeconds(vid);
        const hasShortTag =
          Boolean(vid.isShort) ||
          (vid.title || '').toLowerCase().includes('#short') ||
          (sec > 0 && sec <= 60);

        if (durationRange === 'shorts' && !hasShortTag) return false;
        if (durationRange === 'under5' && !(sec > 0 && sec < 300)) return false;
        if (durationRange === '5to20' && !(sec >= 300 && sec <= 1200)) return false;
        if (durationRange === 'over20' && !(sec > 1200)) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      // Si se eligió ordenar por duración (mayor a menor o menor a mayor), priorizar duración
      if (durationSort !== 'none') {
        const durA = getResolvedDurationSeconds(a);
        const durB = getResolvedDurationSeconds(b);
        if (durA !== durB) {
          // Mantener videos sin duración conocida al final
          if (durA === 0) return 1;
          if (durB === 0) return -1;
          return durationSort === 'desc' ? durB - durA : durA - durB;
        }
      }

      // Desempate o criterio principal: fecha en que se agregó (createdAt)
      const timeA = a.createdAt || 0;
      const timeB = b.createdAt || 0;
      return dateSort === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [
    favoriteVideos,
    searchQuery,
    selectedChannelKey,
    durationRange,
    durationSort,
    dateSort,
  ]);

  // Canales favoritos filtrados y ordenados
  const filteredAndSortedChannels = useMemo(() => {
    const cleanQuery = searchQuery.trim().toLowerCase();

    const filtered = channels.filter((ch) => {
      if (!cleanQuery) return true;
      return (
        (ch.title || '').toLowerCase().includes(cleanQuery) ||
        (ch.handle || '').toLowerCase().includes(cleanQuery) ||
        (ch.customUrl || '').toLowerCase().includes(cleanQuery) ||
        (ch.description || '').toLowerCase().includes(cleanQuery)
      );
    });

    return [...filtered].sort((a, b) => {
      const timeA = a.addedAt || 0;
      const timeB = b.addedAt || 0;
      return dateSort === 'newest' ? timeB - timeA : timeA - timeB;
    });
  }, [channels, searchQuery, dateSort]);

  const visibleVideos = useMemo(
    () => filteredAndSortedVideos.slice(0, visibleVideosCount),
    [filteredAndSortedVideos, visibleVideosCount]
  );

  const visibleChannels = useMemo(
    () => filteredAndSortedChannels.slice(0, visibleChannelsCount),
    [filteredAndSortedChannels, visibleChannelsCount]
  );

  const hasActiveVideoFilters =
    Boolean(searchQuery.trim()) ||
    dateSort !== 'newest' ||
    durationSort !== 'none' ||
    selectedChannelKey !== 'all' ||
    durationRange !== 'all';

  const hasActiveChannelFilters = Boolean(searchQuery.trim()) || dateSort !== 'newest';

  const handleResetFilters = () => {
    setSearchQuery('');
    setDateSort('newest');
    setDurationSort('none');
    setSelectedChannelKey('all');
    setDurationRange('all');
    setVisibleVideosCount(PAGE_SIZE);
    setVisibleChannelsCount(PAGE_SIZE);
  };

  const handleSubTabChange = (nextTab: 'videos' | 'channels') => {
    setSubTab(nextTab);
    setVisibleVideosCount(PAGE_SIZE);
    setVisibleChannelsCount(PAGE_SIZE);
  };

  const handleRemoveChannel = async (channelId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await repository.removeFavoriteChannel(channelId);
      setChannels((prev) => prev.filter((c) => c.channelId !== channelId));
      onFavoriteChanged?.();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Error al quitar canal de favoritos.');
    }
  };

  const handleRemoveVideoFavorite = async (videoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await repository.toggleFavorite(videoId);
      setFavoriteVideos((prev) => prev.filter((v) => v.videoId !== videoId));
      onFavoriteChanged?.();
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Error al quitar video de favoritos.');
    }
  };

  const handleOpenWatch = (vid: YouTubeVideoMetadata) => {
    const resolvedDur = getResolvedDurationLabel(vid) || undefined;
    onOpenVideoWatch({
      id: vid.videoId,
      title: vid.title,
      description: vid.description || '',
      channelTitle: vid.channelTitle || 'Canal',
      publishedAt: vid.publishedAt || 'Reciente',
      thumbnailUrl:
        vid.thumbnails?.hq?.url ||
        vid.thumbnails?.mq?.url ||
        vid.thumbnails?.default?.url ||
        `https://img.youtube.com/vi/${vid.videoId}/hqdefault.jpg`,
      durationText: resolvedDur,
      viewCountText: vid.viewCount || '10 K vistas',
    });
  };

  const showToolbar =
    !isLoading &&
    ((subTab === 'videos' && favoriteVideos.length > 0) ||
      (subTab === 'channels' && channels.length > 0));

  return (
    <div className="space-y-5">
      {/* 1. Header con Pestañas Sub-Filtros: Videos Favoritos / Canales Favoritos */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500 dark:bg-amber-500/20">
                <Star className="h-4 w-4 fill-current" />
              </div>
              <h2 className="text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                Colección de Favoritos
              </h2>
            </div>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
              Accede rápidamente a tus videos destacados y creadores de contenido guardados en Supabase.
            </p>
          </div>

          {/* Selector de Sub-Pestaña: Videos vs Canales */}
          <div className="flex items-center gap-1.5 p-1 bg-[#F2F2F2] dark:bg-[#272727] rounded-full border border-neutral-200/60 dark:border-white/10 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => handleSubTabChange('videos')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                subTab === 'videos'
                  ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                  : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              <span>Videos Favoritos ({favoriteVideos.length})</span>
            </button>

            <button
              type="button"
              onClick={() => handleSubTabChange('channels')}
              className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                subTab === 'channels'
                  ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                  : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Canales Favoritos ({channels.length})</span>
            </button>
          </div>
        </div>

        {/* Barra de Buscador Interno (izquierda, estilo Navbar) + Dos Filtros al costado (derecha) */}
        {showToolbar && (
          <div className="pt-3 border-t border-neutral-200/70 dark:border-white/10 space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              {/* Buscador exclusivo dentro de Favoritos (a la izquierda, estilo Navbar) */}
              <form
                onSubmit={(e) => e.preventDefault()}
                className="flex flex-1 min-w-0 items-center h-10 rounded-full border border-[#CCCCCC] bg-white dark:border-[#303030] dark:bg-[#121212] overflow-hidden focus-within:border-[#1C62B9] dark:focus-within:border-[#1C62B9] shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)] dark:shadow-none transition-colors"
              >
                <div className="flex items-center pl-4 pr-2 flex-1 min-w-0">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setVisibleVideosCount(PAGE_SIZE);
                      setVisibleChannelsCount(PAGE_SIZE);
                    }}
                    placeholder={
                      subTab === 'videos'
                        ? 'Buscar en tus favoritos (nombre, canal, etiqueta o URL)...'
                        : 'Buscar en tus canales favoritos (@usuario o nombre)...'
                    }
                    className="w-full bg-transparent text-sm text-[#0F0F0F] placeholder-[#606060] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setVisibleVideosCount(PAGE_SIZE);
                        setVisibleChannelsCount(PAGE_SIZE);
                      }}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#606060] hover:bg-[#F2F2F2] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white cursor-pointer"
                      aria-label="Limpiar búsqueda en favoritos"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <button
                  type="submit"
                  aria-label="Buscar en favoritos"
                  title="Buscar dentro de favoritos"
                  className="flex h-full w-14 items-center justify-center bg-[#F8F8F8] hover:bg-[#F0F0F0] border-l border-[#D3D3D3] text-[#0F0F0F] dark:bg-[#222222] dark:hover:bg-[#2E2E2E] dark:border-[#303030] dark:text-[#F1F1F1] transition-colors cursor-pointer shrink-0"
                >
                  <Search className="h-4.5 w-4.5 stroke-[1.75]" />
                </button>
              </form>

              {/* Dos filtros al costado derecho: Fecha de agregado + Orden por duración */}
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                {/* Filtro 1: Ordenar por fecha de agregado */}
                <label className="relative flex items-center gap-2 h-10 rounded-full border border-neutral-200 dark:border-white/15 bg-[#F8F8F8] dark:bg-[#222222] px-3.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer hover:bg-[#EFEFEF] dark:hover:bg-[#2A2A2A] transition-colors flex-1 sm:flex-initial">
                  <Calendar className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                  <select
                    value={dateSort}
                    onChange={(e) => {
                      setDateSort(e.target.value as DateSortOrder);
                      setVisibleVideosCount(PAGE_SIZE);
                      setVisibleChannelsCount(PAGE_SIZE);
                    }}
                    aria-label="Ordenar por fecha de agregado"
                    className="bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer pr-1 w-full"
                  >
                    <option value="newest" className="bg-white dark:bg-[#1F1F1F]">
                      Agregados: Más recientes
                    </option>
                    <option value="oldest" className="bg-white dark:bg-[#1F1F1F]">
                      Agregados: Más antiguos
                    </option>
                  </select>
                </label>

                {/* Filtro 2: Ordenar por duración (mayor a menor / menor a mayor) */}
                {subTab === 'videos' && (
                  <label className="relative flex items-center gap-2 h-10 rounded-full border border-neutral-200 dark:border-white/15 bg-[#F8F8F8] dark:bg-[#222222] px-3.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer hover:bg-[#EFEFEF] dark:hover:bg-[#2A2A2A] transition-colors flex-1 sm:flex-initial">
                    <Clock className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                    <select
                      value={durationSort}
                      onChange={(e) => {
                        setDurationSort(e.target.value as DurationSortOrder);
                        setVisibleVideosCount(PAGE_SIZE);
                      }}
                      aria-label="Ordenar por duración"
                      className="bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer pr-1 w-full"
                    >
                      <option value="none" className="bg-white dark:bg-[#1F1F1F]">
                        Duración: Según fecha
                      </option>
                      <option value="desc" className="bg-white dark:bg-[#1F1F1F]">
                        Duración: Mayor a menor
                      </option>
                      <option value="asc" className="bg-white dark:bg-[#1F1F1F]">
                        Duración: Menor a mayor
                      </option>
                    </select>
                  </label>
                )}
              </div>
            </div>

            {/* Fila secundaria de filtros rápidos (Canal + Rango de duración/tipo + Contador dinámico) */}
            {subTab === 'videos' ? (
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Filtro rápido por canal */}
                  {availableChannelOptions.length > 1 && (
                    <label className="inline-flex items-center gap-1.5 h-8 rounded-full border border-neutral-200 dark:border-white/10 bg-[#F2F2F2] dark:bg-[#272727] px-3 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer hover:bg-[#E5E5E5] dark:hover:bg-[#333333] transition-colors">
                      <Users className="h-3 w-3 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                      <select
                        value={selectedChannelKey}
                        onChange={(e) => {
                          setSelectedChannelKey(e.target.value);
                          setVisibleVideosCount(PAGE_SIZE);
                        }}
                        aria-label="Filtrar por canal"
                        className="bg-transparent text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer max-w-[190px]"
                      >
                        <option value="all" className="bg-white dark:bg-[#1F1F1F]">
                          Todos los canales ({availableChannelOptions.length})
                        </option>
                        {availableChannelOptions.map((chOpt) => (
                          <option
                            key={chOpt.key}
                            value={chOpt.key}
                            className="bg-white dark:bg-[#1F1F1F]"
                          >
                            {chOpt.name} ({chOpt.count})
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {/* Filtro rápido por rango de duración o tipo */}
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { key: 'all', label: 'Todos' },
                        { key: 'shorts', label: 'Shorts (< 1m)' },
                        { key: 'under5', label: '< 5 min' },
                        { key: '5to20', label: '5–20 min' },
                        { key: 'over20', label: '+20 min' },
                      ] as Array<{ key: DurationRangeFilter; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => {
                          setDurationRange(opt.key);
                          setVisibleVideosCount(PAGE_SIZE);
                        }}
                        className={`h-8 px-3 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
                          durationRange === opt.key
                            ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                            : 'bg-[#F2F2F2] text-[#606060] hover:bg-[#E5E5E5] hover:text-[#0F0F0F] dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:bg-[#3A3A3A] dark:hover:text-[#F1F1F1]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Contador dinámico + Botón Limpiar filtros */}
                <div className="flex items-center gap-2.5 text-xs text-[#606060] dark:text-[#AAAAAA] shrink-0">
                  <span className="font-medium tabular-nums">
                    Mostrando {visibleVideos.length}
                    {filteredAndSortedVideos.length !== visibleVideos.length
                      ? ` de ${filteredAndSortedVideos.length} coincidencias`
                      : ` de ${favoriteVideos.length}`}{' '}
                    {favoriteVideos.length === 1 ? 'favorito' : 'favoritos'}
                  </span>
                  {hasActiveVideoFilters && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1 rounded-full border border-neutral-200 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Limpiar</span>
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 pt-1 text-xs text-[#606060] dark:text-[#AAAAAA]">
                <span className="font-medium tabular-nums">
                  Mostrando {visibleChannels.length}
                  {filteredAndSortedChannels.length !== visibleChannels.length
                    ? ` de ${filteredAndSortedChannels.length} coincidencias`
                    : ` de ${channels.length}`}{' '}
                  {channels.length === 1 ? 'canal favorito' : 'canales favoritos'}
                </span>
                {hasActiveChannelFilters && (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1 rounded-full border border-neutral-200 dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] transition-colors cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Limpiar</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {errorMessage && (
        <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-[#2A1517] border border-rose-200 dark:border-[#FF8983]/30 text-xs font-medium text-rose-700 dark:text-[#FF8983] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {isLoading ? (
        <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-14 text-center space-y-3">
          <Loader2 className="h-7 w-7 animate-spin mx-auto text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <p className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA]">
            Cargando tus favoritos desde Supabase...
          </p>
        </div>
      ) : (
        <>
          {/* 2. SUBTAB: CANALES FAVORITOS */}
          {subTab === 'channels' && (
            <div className="space-y-4">
              {channels.length > 0 ? (
                filteredAndSortedChannels.length > 0 ? (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {visibleChannels.map((ch) => {
                        const savedDateLabel = ch.addedAt ? formatDateSafe(ch.addedAt) : '';
                        return (
                          <div
                            key={ch.channelId}
                            onClick={() => onOpenChannel(ch.channelId || ch.handle || ch.title)}
                            className="group relative flex flex-col justify-between rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20 cursor-pointer overflow-hidden"
                          >
                            <div className="space-y-4">
                              {/* Fila Avatar y Botón Eliminar */}
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  {ch.avatarUrl ? (
                                    <img
                                      src={ch.avatarUrl}
                                      alt={ch.title}
                                      referrerPolicy="no-referrer"
                                      className="h-14 w-14 rounded-full object-cover border border-neutral-200 dark:border-white/10 shrink-0"
                                    />
                                  ) : (
                                    <div className="h-14 w-14 rounded-full border border-neutral-200 dark:border-white/10 bg-neutral-100 dark:bg-[#272727] flex items-center justify-center shrink-0">
                                      <Users className="h-6 w-6 text-neutral-400" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading truncate group-hover:text-[#0F0F0F] dark:group-hover:text-white transition-colors">
                                      {ch.title}
                                    </h3>
                                    <span className="text-xs text-[#606060] dark:text-[#3EA6FF] font-mono font-medium block truncate">
                                      {ch.handle || `@${ch.title.toLowerCase().replace(/\s+/g, '')}`}
                                    </span>
                                    <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA] font-semibold block">
                                      {ch.subscriberCount || 'Suscriptores'}
                                    </span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={(e) => handleRemoveChannel(ch.channelId, e)}
                                  className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-[#2A1517] dark:hover:text-[#FF8983] transition-colors cursor-pointer shrink-0"
                                  title="Quitar de favoritos"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>

                              {ch.description && (
                                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] line-clamp-2 leading-relaxed">
                                  {ch.description}
                                </p>
                              )}

                              {savedDateLabel && (
                                <div className="flex items-center gap-1.5 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                                  <Calendar className="h-3 w-3 shrink-0" />
                                  <span>Guardado: {savedDateLabel}</span>
                                </div>
                              )}
                            </div>

                            <div className="pt-4 mt-2 border-t border-neutral-100 dark:border-white/10 flex items-center justify-between text-xs font-bold text-[#065FD4] dark:text-[#3EA6FF]">
                              <span>Ver canal y todos sus videos</span>
                              <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {filteredAndSortedChannels.length > visibleChannels.length && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setVisibleChannelsCount((prev) => prev + PAGE_SIZE)}
                          className="inline-flex items-center gap-2 rounded-full border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#1F1F1F] hover:bg-[#F2F2F2] dark:hover:bg-[#2A2A2A] px-6 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] shadow-xs transition-colors cursor-pointer"
                        >
                          <span>
                            Mostrar más ({filteredAndSortedChannels.length - visibleChannels.length}{' '}
                            restantes)
                          </span>
                          <ChevronDown className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-10 text-center space-y-3">
                    <Search className="h-7 w-7 mx-auto text-[#606060] dark:text-[#AAAAAA]" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                        Sin canales que coincidan con tu búsqueda
                      </h3>
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                        Prueba otro nombre o limpia el buscador para ver tus {channels.length}{' '}
                        canales favoritos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-white dark:text-[#0F0F0F] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Limpiar búsqueda</span>
                    </button>
                  </div>
                )
              ) : (
                <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-12 text-center space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/50 dark:border-amber-800/40 shadow-xs">
                    <Users className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                      No tienes canales en favoritos todavía
                    </h3>
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
                      Busca cualquier creador por su usuario (@handle) o URL y pulsa{' '}
                      <strong>&quot;Agregar a Favoritos&quot;</strong> para fijarlo aquí.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToSearch}
                    className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs cursor-pointer"
                  >
                    <Search className="h-4 w-4" />
                    <span>Buscar Creadores o Videos</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3. SUBTAB: VIDEOS FAVORITOS */}
          {subTab === 'videos' && (
            <div className="space-y-4">
              {favoriteVideos.length > 0 ? (
                filteredAndSortedVideos.length > 0 ? (
                  <>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                      {visibleVideos.map((vid) => {
                        const resolvedDur = getResolvedDurationLabel(vid);
                        const savedDateLabel = vid.createdAt ? formatDateSafe(vid.createdAt) : '';
                        const channelKey = getChannelFilterKey(vid);
                        const isFilteredToThisChannel =
                          channelKey !== '' && selectedChannelKey === channelKey;

                        return (
                          <div
                            key={vid.videoId}
                            className="group flex flex-col justify-between rounded-2xl border border-neutral-200/90 bg-white overflow-hidden shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20"
                          >
                            <div>
                              {/* Miniatura con duración */}
                              <div
                                onClick={() => handleOpenWatch(vid)}
                                className="relative aspect-video w-full overflow-hidden bg-neutral-900 cursor-pointer"
                              >
                                <img
                                  src={
                                    vid.thumbnails?.hq?.url ||
                                    vid.thumbnails?.mq?.url ||
                                    vid.thumbnails?.default?.url ||
                                    `https://img.youtube.com/vi/${vid.videoId}/hqdefault.jpg`
                                  }
                                  alt={vid.title}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                                />
                                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                  <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0F0F0F] shadow-lg">
                                    <Play className="h-5 w-5 fill-current ml-0.5" />
                                  </div>
                                </div>

                                {resolvedDur && (
                                  <div className="absolute bottom-2 right-2">
                                    <span className="rounded-md bg-black/85 px-2 py-0.5 text-[11px] font-mono font-bold text-white backdrop-blur-xs">
                                      {resolvedDur}
                                    </span>
                                  </div>
                                )}

                                <button
                                  type="button"
                                  onClick={(e) => handleRemoveVideoFavorite(vid.videoId, e)}
                                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/70 hover:bg-rose-600 text-white transition-colors cursor-pointer z-10"
                                  title="Quitar de favoritos"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>

                              <div className="p-4 space-y-2">
                                <h4
                                  onClick={() => handleOpenWatch(vid)}
                                  className="text-xs sm:text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading line-clamp-2 leading-snug group-hover:text-[#0F0F0F] dark:group-hover:text-white transition-colors cursor-pointer"
                                  title={vid.title}
                                >
                                  {vid.title}
                                </h4>

                                <div className="flex items-center justify-between gap-2 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!channelKey) return;
                                      setSelectedChannelKey(
                                        isFilteredToThisChannel ? 'all' : channelKey
                                      );
                                      setVisibleVideosCount(PAGE_SIZE);
                                    }}
                                    className={`font-medium truncate text-left hover:underline cursor-pointer ${
                                      isFilteredToThisChannel
                                        ? 'text-[#065FD4] dark:text-[#3EA6FF] font-semibold'
                                        : 'hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                                    }`}
                                    title={
                                      isFilteredToThisChannel
                                        ? 'Mostrar todos los canales'
                                        : `Filtrar favoritos de ${vid.channelTitle}`
                                    }
                                  >
                                    {vid.channelTitle}
                                  </button>

                                  {savedDateLabel && (
                                    <span
                                      className="inline-flex items-center gap-1 shrink-0 font-mono text-[10px] text-[#606060] dark:text-[#999999]"
                                      title={`Guardado en favoritos el ${savedDateLabel}`}
                                    >
                                      <Calendar className="h-3 w-3" />
                                      <span>{savedDateLabel}</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="p-4 pt-0 grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenWatch(vid)}
                                className="flex items-center justify-center gap-1.5 rounded-full border border-transparent bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] py-2 px-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                              >
                                <Play className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] fill-current" />
                                <span>Ver Video</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => onDownloadAudioVideo(vid.videoId)}
                                className="flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] py-2 px-2 text-xs font-bold text-white transition-colors cursor-pointer"
                              >
                                <Music2 className="h-3.5 w-3.5" />
                                <span>Descargar</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {filteredAndSortedVideos.length > visibleVideos.length && (
                      <div className="flex justify-center pt-2">
                        <button
                          type="button"
                          onClick={() => setVisibleVideosCount((prev) => prev + PAGE_SIZE)}
                          className="inline-flex items-center gap-2 rounded-full border border-neutral-200 dark:border-white/15 bg-white dark:bg-[#1F1F1F] hover:bg-[#F2F2F2] dark:hover:bg-[#2A2A2A] px-6 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] shadow-xs transition-colors cursor-pointer"
                        >
                          <span>
                            Mostrar más ({filteredAndSortedVideos.length - visibleVideos.length}{' '}
                            restantes)
                          </span>
                          <ChevronDown className="h-4 w-4" />
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-10 text-center space-y-3">
                    <Search className="h-7 w-7 mx-auto text-[#606060] dark:text-[#AAAAAA]" />
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                        Sin videos favoritos que coincidan con tu búsqueda o filtros
                      </h3>
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                        Ajusta los filtros o limpia la búsqueda para volver a ver tus{' '}
                        {favoriteVideos.length} videos favoritos.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-white dark:text-[#0F0F0F] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Limpiar búsqueda y filtros</span>
                    </button>
                  </div>
                )
              ) : (
                <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-12 text-center space-y-4">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200/50 dark:border-amber-800/40 shadow-xs">
                    <Star className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                      No tienes videos en favoritos aún
                    </h3>
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
                      En el Inspector o en la Biblioteca, pulsa sobre la estrella de cualquier video para guardarlo aquí y tener acceso inmediato.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onNavigateToSearch}
                    className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs cursor-pointer"
                  >
                    <Search className="h-4 w-4" />
                    <span>Explorar Videos</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
