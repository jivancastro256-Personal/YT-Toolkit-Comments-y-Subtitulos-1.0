'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MoreVertical,
  Play,
  Download,
  Copy,
  Check,
  User,
  Star,
  RefreshCw,
  AlertCircle,
} from 'lucide-react';
import {
  HomeTopicFreshness,
  HomeTopicMenu,
  UserPlaylist,
  YouTubeSearchResultItem,
  YouTubeVideoMetadata,
} from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import {
  DEFAULT_HOME_TOPIC_MENUS,
  HOME_TOPIC_MENUS_CHANGED_EVENT,
  ResolvedHomeTopicChip,
  areTopicsEquivalent,
  normalizeTopicText,
  resolveHomeTopicChips,
  resolveSearchParamsForFreshness,
} from '@/lib/home-topic-menus';

interface HomeFeedTabProps {
  savedVideos: YouTubeVideoMetadata[];
  apiKey?: string;
  onOpenVideoWatch: (video: YouTubeSearchResultItem) => void;
  onDownloadAudioVideo: (videoId: string) => void;
  onOpenChannel?: (channelQuery: string) => void;
}

interface HomeFeedItem extends YouTubeSearchResultItem {
  categories: string[];
  isSavedOrFavorite?: boolean;
  isFavorite?: boolean;
}

function formatCompactViews(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'Vistas no disponibles') return '';
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')} M de vistas`;
    if (n >= 1_000) return `${Math.round(n / 1_000)} K vistas`;
    return `${n.toLocaleString('es-ES')} vistas`;
  }
  return trimmed;
}

function mapSavedToFeedItem(v: YouTubeVideoMetadata): HomeFeedItem {
  const thumb =
    v.thumbnails?.maxres?.url ||
    v.thumbnails?.sd?.url ||
    v.thumbnails?.hq?.url ||
    v.thumbnails?.mq?.url ||
    `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

  return {
    id: v.videoId,
    title: v.title,
    description: v.description || '',
    channelTitle: v.channelTitle || 'YouTube',
    channelId: v.channelId,
    channelUrl: v.channelUrl,
    publishedAt: v.publishedAt || 'Reciente',
    thumbnailUrl: thumb,
    itemType: 'video',
    durationText: v.duration || '',
    viewCountText: formatCompactViews(v.viewCount),
    badges: v.tags?.slice(0, 4) || [],
    categories: Array.isArray(v.tags) ? v.tags.slice(0, 5) : [],
    isSavedOrFavorite: true,
    isFavorite: Boolean(v.isFavorite),
  };
}

function mapSearchToFeedItem(v: YouTubeSearchResultItem, topicLabel?: string): HomeFeedItem {
  return {
    ...v,
    viewCountText: formatCompactViews(v.viewCountText),
    categories: topicLabel ? [topicLabel] : [],
    isSavedOrFavorite: false,
  };
}

function getInitials(name: string): string {
  const cleaned = (name || 'YT').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function HomeFeedTab({
  savedVideos,
  apiKey,
  onOpenVideoWatch,
  onDownloadAudioVideo,
  onOpenChannel,
}: HomeFeedTabProps) {
  const repository = getContentRepository();

  const [activeMenu, setActiveMenu] = useState<HomeTopicMenu>(DEFAULT_HOME_TOPIC_MENUS[0]);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [isMenuLoaded, setIsMenuLoaded] = useState<boolean>(false);

  const [selectedCategory, setSelectedCategory] = useState<string>('Todo');
  const [discoverVideos, setDiscoverVideos] = useState<HomeFeedItem[]>([]);
  const [chipVideosMap, setChipVideosMap] = useState<Record<string, HomeFeedItem[]>>({});
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(true);
  const [isRefreshingCategory, setIsRefreshingCategory] = useState<boolean>(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);

  const chipsScrollRef = useRef<HTMLDivElement | null>(null);
  const fetchedQueriesRef = useRef<Set<string>>(new Set());

  // Cargar menú de temas activo y playlists del usuario (y escuchar cambios desde Ajustes)
  const loadMenuAndPlaylists = useCallback(async () => {
    try {
      const [menu, userPlaylists] = await Promise.all([
        repository.getActiveHomeTopicMenu(),
        repository.getAllPlaylists(),
      ]);
      setActiveMenu(menu);
      setPlaylists(userPlaylists);
    } catch {
      // Mantiene menú por defecto si falla la lectura inicial
    } finally {
      setIsMenuLoaded(true);
    }
  }, [repository]);

  useEffect(() => {
    void loadMenuAndPlaylists();
  }, [loadMenuAndPlaylists]);

  useEffect(() => {
    const handleMenusUpdated = () => {
      fetchedQueriesRef.current.clear();
      setChipVideosMap({});
      setDiscoverVideos([]);
      setSelectedCategory('Todo');
      void loadMenuAndPlaylists().then(() => {
        setReloadNonce((n) => n + 1);
      });
    };

    window.addEventListener(HOME_TOPIC_MENUS_CHANGED_EVENT, handleMenusUpdated);
    return () => {
      window.removeEventListener(HOME_TOPIC_MENUS_CHANGED_EVENT, handleMenusUpdated);
    };
  }, [loadMenuAndPlaylists]);

  // Resolver chips del menú activo (fijos + autocompletados sin duplicados/sinónimos)
  const resolvedTopicChips: ResolvedHomeTopicChip[] = useMemo(() => {
    return resolveHomeTopicChips({
      menu: activeMenu,
      savedVideos,
      playlists,
    });
  }, [activeMenu, savedVideos, playlists]);

  const categoryChips = useMemo(() => {
    const list: Array<{
      key: string;
      label: string;
      chip?: ResolvedHomeTopicChip;
    }> = [{ key: 'Todo', label: 'Todo' }];

    for (const chip of resolvedTopicChips) {
      list.push({
        key: chip.label,
        label: chip.label,
        chip,
      });
    }

    return list;
  }, [resolvedTopicChips]);

  const handleChipsScroll = () => {
    const el = chipsScrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
  };

  // Búsqueda con criterio real de actualidad / relevancia y fallback si hay pocos resultados recientes
  const fetchFeedByTopic = useCallback(
    async (
      query: string,
      topicLabel: string,
      freshness?: HomeTopicFreshness,
      signal?: AbortSignal
    ): Promise<HomeFeedItem[]> => {
      const preset = resolveSearchParamsForFreshness(freshness);

      const runSearch = async (
        uploadDate: string,
        sortBy: string
      ): Promise<HomeFeedItem[]> => {
        const q = new URLSearchParams({
          q: query,
          type: 'video',
          sortBy,
          uploadDate,
          skipComments: '1',
        });
        if (apiKey) q.set('apiKey', apiKey);

        const res = await fetch(`/api/youtube/search?${q.toString()}`, { signal });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'No se pudieron cargar los videos recomendados');
        }
        const data = await res.json();
        const rawResults: YouTubeSearchResultItem[] = Array.isArray(data.results)
          ? data.results
          : [];
        return rawResults
          .filter((item) => item.itemType !== 'channel' && item.itemType !== 'playlist')
          .map((item) => mapSearchToFeedItem(item, topicLabel));
      };

      const primary = await runSearch(preset.uploadDate, preset.sortBy);
      if (primary.length >= 6 || !preset.fallbackUploadDate || signal?.aborted) {
        return primary;
      }

      try {
        const fallback = await runSearch(preset.fallbackUploadDate, 'relevance');
        const seen = new Set(primary.map((v) => v.id));
        const extra = fallback.filter((v) => !seen.has(v.id));
        return [...primary, ...extra];
      } catch {
        return primary;
      }
    },
    [apiKey]
  );

  // Cargar feed inicial de "Todo" usando los 4 primeros temas del menú activo
  const initialSeeds = useMemo(() => {
    const top = resolvedTopicChips.slice(0, 4);
    if (top.length > 0) return top;
    return [
      {
        id: 'fallback-ia',
        label: 'Inteligencia Artificial',
        query: 'inteligencia artificial herramientas novedades',
        freshness: activeMenu.defaultFreshness,
        source: 'auto' as const,
      },
      {
        id: 'fallback-mkt',
        label: 'Marketing Digital',
        query: 'marketing digital estrategias actuales',
        freshness: activeMenu.defaultFreshness,
        source: 'auto' as const,
      },
      {
        id: 'fallback-music',
        label: 'Música',
        query: 'musica instrumental lofi concentracion',
        freshness: activeMenu.defaultFreshness,
        source: 'auto' as const,
      },
      {
        id: 'fallback-prog',
        label: 'Programación',
        query: 'programacion desarrollo web software moderno',
        freshness: activeMenu.defaultFreshness,
        source: 'auto' as const,
      },
    ];
  }, [resolvedTopicChips, activeMenu.defaultFreshness]);

  const initialSeedSignature = useMemo(
    () =>
      `${activeMenu.id}::${activeMenu.defaultFreshness}::${initialSeeds
        .map((s) => `${s.label}:${s.query}:${s.freshness}`)
        .join('|')}`,
    [activeMenu.id, activeMenu.defaultFreshness, initialSeeds]
  );

  const initialSeedsRef = useRef(initialSeeds);
  initialSeedsRef.current = initialSeeds;
  const savedVideosCountRef = useRef(savedVideos.length);
  savedVideosCountRef.current = savedVideos.length;

  useEffect(() => {
    if (!isMenuLoaded) return;
    let isMounted = true;
    const controller = new AbortController();

    const loadInitialFeed = async () => {
      setIsLoadingFeed(true);
      setFeedError(null);
      fetchedQueriesRef.current.clear();

      try {
        const seedsSnapshot = initialSeedsRef.current;
        const queryBatches = await Promise.allSettled(
          seedsSnapshot.map((seed) =>
            fetchFeedByTopic(seed.query, seed.label, seed.freshness, controller.signal).then((items) => ({
              label: seed.label,
              items,
            }))
          )
        );

        if (!isMounted || controller.signal.aborted) return;

        const merged: HomeFeedItem[] = [];
        const seen = new Set<string>();
        const fulfilled = queryBatches
          .filter(
            (r): r is PromiseFulfilledResult<{ label: string; items: HomeFeedItem[] }> =>
              r.status === 'fulfilled'
          )
          .map((r) => r.value);

        const nextChipMap: Record<string, HomeFeedItem[]> = {};
        for (const batch of fulfilled) {
          const key = normalizeTopicText(batch.label);
          nextChipMap[key] = batch.items;
          if (batch.items.length > 0) {
            fetchedQueriesRef.current.add(key);
          }
        }

        const maxLen = Math.max(0, ...fulfilled.map((b) => b.items.length));
        for (let i = 0; i < maxLen; i++) {
          for (const batch of fulfilled) {
            const item = batch.items[i];
            if (item && !seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
        }

        if (merged.length === 0 && savedVideosCountRef.current === 0) {
          setFeedError('No se pudo cargar el feed de descubrimiento en este momento.');
        } else {
          setDiscoverVideos(merged);
          setChipVideosMap((prev) => ({ ...prev, ...nextChipMap }));
        }
      } catch (err: unknown) {
        if (!isMounted || controller.signal.aborted) return;
        setFeedError((err as Error).message || 'Error al cargar los videos de inicio.');
      } finally {
        if (isMounted && !controller.signal.aborted) setIsLoadingFeed(false);
      }
    };

    void loadInitialFeed();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [isMenuLoaded, initialSeedSignature, reloadNonce, fetchFeedByTopic]);

  // Mapear videos guardados / favoritos para Aportes y mezcla en Todo
  const savedFeedItems = useMemo(() => {
    const map = new Map<string, HomeFeedItem>();
    for (const sv of savedVideos) {
      if (!sv.videoId || map.has(sv.videoId)) continue;
      map.set(sv.videoId, mapSavedToFeedItem(sv));
    }
    return Array.from(map.values());
  }, [savedVideos]);

  // Combinación para la vista "Todo": primero lo actual descubierto del menú activo, luego guardados únicos
  const allCombinedForTodo = useMemo(() => {
    const map = new Map<string, HomeFeedItem>();
    for (const dv of discoverVideos) {
      if (!dv.id) continue;
      map.set(dv.id, dv);
    }
    for (const sv of savedFeedItems) {
      if (!sv.id) continue;
      const existing = map.get(sv.id);
      if (existing) {
        map.set(sv.id, {
          ...existing,
          isSavedOrFavorite: true,
          isFavorite: sv.isFavorite,
          categories: Array.from(new Set([...existing.categories, ...sv.categories])),
        });
      } else {
        map.set(sv.id, sv);
      }
    }
    return Array.from(map.values());
  }, [discoverVideos, savedFeedItems]);

  // Videos filtrados según la etiqueta seleccionada
  const filteredVideos = useMemo(() => {
    if (selectedCategory === 'Todo') return allCombinedForTodo;

    const normSelected = normalizeTopicText(selectedCategory);
    const chipItems = chipVideosMap[normSelected] || [];

    // Complementar con guardados cuyo título/tags coincidan con el tema seleccionado (sin duplicar ID)
    const savedMatching = savedFeedItems.filter((sv) => {
      const text = `${sv.title} ${(sv.badges || []).join(' ')}`;
      return (
        sv.categories.some((c) => areTopicsEquivalent(c, selectedCategory)) ||
        normalizeTopicText(text).includes(normSelected)
      );
    });

    const seen = new Set<string>();
    const combined: HomeFeedItem[] = [];
    for (const item of chipItems) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    for (const item of savedMatching) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        combined.push(item);
      }
    }
    return combined;
  }, [selectedCategory, allCombinedForTodo, savedFeedItems, chipVideosMap]);

  // Al presionar cualquier chip temático, consultar resultados actuales/relevantes en YouTube
  const handleSelectCategory = async (category: string, forceRefresh = false) => {
    setSelectedCategory(category);
    if (category === 'Todo') {
      if (forceRefresh) setReloadNonce((n) => n + 1);
      return;
    }

    const cacheKey = normalizeTopicText(category);
    const cachedList = chipVideosMap[cacheKey];
    if (!forceRefresh && fetchedQueriesRef.current.has(cacheKey) && cachedList && cachedList.length >= 6) {
      return;
    }

    const chipConfig = resolvedTopicChips.find(
      (c) => normalizeTopicText(c.label) === cacheKey
    );
    const queryStr = chipConfig?.query || category;
    const freshness = chipConfig?.freshness || activeMenu.defaultFreshness;

    fetchedQueriesRef.current.add(cacheKey);
    setIsRefreshingCategory(true);

    try {
      const moreItems = await fetchFeedByTopic(queryStr, category, freshness);
      setChipVideosMap((prev) => ({
        ...prev,
        [cacheKey]: moreItems,
      }));
      if (moreItems.length > 0) {
        setDiscoverVideos((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          const unique = moreItems.filter((item) => !seen.has(item.id));
          return [...prev, ...unique];
        });
      }
    } catch {
      fetchedQueriesRef.current.delete(cacheKey);
    } finally {
      setIsRefreshingCategory(false);
    }
  };

  const scrollChips = (direction: 'left' | 'right') => {
    if (!chipsScrollRef.current) return;
    const offset = direction === 'left' ? -240 : 240;
    chipsScrollRef.current.scrollBy({ left: offset, behavior: 'smooth' });
  };

  const handleCopyVideoUrl = async (videoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(`https://www.youtube.com/watch?v=${videoId}`);
      setCopiedId(videoId);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore
    } finally {
      setOpenMenuId(null);
    }
  };

  return (
    <div className="w-full space-y-4" onClick={() => openMenuId && setOpenMenuId(null)}>
      {/* 1. Barra de Etiquetas / Chips del Menú de Temas Activo */}
      <div className="sticky top-14 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2.5 bg-white/95 backdrop-blur-sm dark:bg-[#0F0F0F]/95">
        <div className="relative flex items-center">
          {canScrollLeft && (
            <div className="hidden sm:flex items-center absolute left-0 top-0 bottom-0 z-10 pr-4 bg-gradient-to-r from-white via-white/90 to-transparent dark:from-[#0F0F0F] dark:via-[#0F0F0F]/90">
              <button
                type="button"
                onClick={() => scrollChips('left')}
                aria-label="Desplazar categorías a la izquierda"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white hover:bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-colors cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>
          )}

          <div
            ref={chipsScrollRef}
            onScroll={handleChipsScroll}
            className="flex items-center gap-3 overflow-x-auto no-scrollbar py-0.5 pr-20 flex-1"
          >
            {categoryChips.map((item) => {
              const isSelected = selectedCategory === item.key;
              const tooltip = item.chip
                ? item.chip.source === 'auto'
                  ? `${item.chip.reason || 'Recomendado'} · Búsqueda: ${item.chip.query}`
                  : `Fijo en "${activeMenu.name}" · Búsqueda: ${item.chip.query}`
                : undefined;

              return (
                <button
                  key={item.key}
                  type="button"
                  title={tooltip}
                  onClick={() => void handleSelectCategory(item.key)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-[14px] font-medium leading-5 transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                      : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center gap-1 absolute right-0 top-0 bottom-0 z-10 pl-6 bg-gradient-to-l from-white via-white/95 to-transparent dark:from-[#0F0F0F] dark:via-[#0F0F0F]/95">
            <button
              type="button"
              onClick={() => void handleSelectCategory(selectedCategory, true)}
              title={`Actualizar videos de "${selectedCategory}"`}
              aria-label="Actualizar videos del tema activo"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white hover:bg-[#F2F2F2] text-[#606060] hover:text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] dark:hover:bg-[#272727] transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingCategory || isLoadingFeed ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => scrollChips('right')}
              aria-label="Desplazar categorías a la derecha"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white hover:bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Indicador sutil al cargar/actualizar una categoría */}
      {isRefreshingCategory && (
        <div className="flex items-center gap-2 text-xs text-[#606060] dark:text-[#AAAAAA]">
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <span>Buscando lo más relevante y actual sobre {selectedCategory}...</span>
        </div>
      )}

      {/* 2. Estado de Carga (Skeleton 4 columnas) */}
      {(isLoadingFeed || isRefreshingCategory) && filteredVideos.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-8">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="space-y-3 animate-pulse">
              <div className="aspect-video w-full rounded-xl bg-[#F2F2F2] dark:bg-[#272727]" />
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-full bg-[#F2F2F2] dark:bg-[#272727] shrink-0" />
                <div className="flex-1 space-y-2 pt-0.5">
                  <div className="h-4 bg-[#F2F2F2] dark:bg-[#272727] rounded w-11/12" />
                  <div className="h-4 bg-[#F2F2F2] dark:bg-[#272727] rounded w-3/4" />
                  <div className="h-3 bg-[#F2F2F2] dark:bg-[#272727] rounded w-1/2" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : feedError && filteredVideos.length === 0 ? (
        <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-8 text-center space-y-3 max-w-lg mx-auto my-8">
          <AlertCircle className="h-8 w-8 text-[#CC0000] dark:text-[#FF0000] mx-auto" />
          <p className="text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">{feedError}</p>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] text-white px-5 py-2 text-xs font-medium transition-colors cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Reintentar carga</span>
          </button>
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-10 text-center space-y-3 max-w-lg mx-auto my-8">
          <p className="text-sm font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
            No se encontraron videos recientes para &ldquo;{selectedCategory}&rdquo;.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void handleSelectCategory(selectedCategory, true)}
              className="inline-flex items-center gap-2 rounded-full border border-black/15 dark:border-white/15 px-4 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-black/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reintentar búsqueda</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedCategory('Todo')}
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] text-white px-5 py-2 text-xs font-medium transition-colors cursor-pointer"
            >
              Ver todo el inicio
            </button>
          </div>
        </div>
      ) : (
        /* 3. Cuadrícula principal de 4 videos por fila (Estilo YouTube Inicio) */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-8">
          {filteredVideos.map((video) => {
            const isMenuOpen = openMenuId === video.id;
            const metaParts = [video.viewCountText, video.publishedAt].filter(Boolean);

            return (
              <article
                key={video.id}
                onClick={() => onOpenVideoWatch(video)}
                className="group flex flex-col cursor-pointer"
              >
                {/* Miniatura 16:9 */}
                <div className="relative aspect-video w-full rounded-xl overflow-hidden bg-[#F2F2F2] dark:bg-[#181818]">
                  <img
                    src={video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.01]"
                  />

                  {video.durationText && video.durationText !== '0:00' && (
                    <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 text-[12px] font-medium text-white tabular-nums leading-4">
                      {video.durationText}
                    </span>
                  )}

                  {video.isFavorite && (
                    <span
                      title="En Favoritos"
                      className="absolute top-2 left-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 text-amber-400"
                    >
                      <Star className="h-3.5 w-3.5 fill-current" />
                    </span>
                  )}
                </div>

                {/* Metadata debajo de la miniatura */}
                <div className="mt-3 flex items-start gap-3 relative">
                  {/* Avatar circular del canal */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (onOpenChannel) {
                        onOpenChannel(video.channelUrl || video.channelId || video.channelTitle);
                      }
                    }}
                    title={video.channelTitle}
                    className="h-9 w-9 rounded-full bg-[#E5E5E5] hover:bg-[#D9D9D9] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center justify-center text-xs font-bold shrink-0 transition-colors cursor-pointer"
                  >
                    {getInitials(video.channelTitle)}
                  </button>

                  {/* Título, canal, vistas y fecha */}
                  <div className="min-w-0 flex-1 pr-1">
                    <h3
                      title={video.title}
                      className="text-[15px] sm:text-[16px] font-medium leading-[22px] text-[#0F0F0F] dark:text-[#F1F1F1] line-clamp-2 transition-colors"
                    >
                      {video.title}
                    </h3>

                    <p
                      onClick={(e) => {
                        if (!onOpenChannel) return;
                        e.stopPropagation();
                        onOpenChannel(video.channelUrl || video.channelId || video.channelTitle);
                      }}
                      className="mt-1 text-[13px] sm:text-[14px] leading-[19px] text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] truncate"
                    >
                      {video.channelTitle}
                    </p>

                    {metaParts.length > 0 && (
                      <p className="text-[13px] sm:text-[14px] leading-[19px] text-[#606060] dark:text-[#AAAAAA] truncate tabular-nums">
                        {metaParts.join(' · ')}
                      </p>
                    )}
                  </div>

                  {/* Menú contextual 3 puntos */}
                  <div className="relative shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId(isMenuOpen ? null : video.id);
                      }}
                      aria-label="Opciones del video"
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] transition-colors cursor-pointer"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>

                    {isMenuOpen && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-9 z-30 w-52 rounded-xl border border-black/[0.08] bg-white dark:bg-[#282828] dark:border-white/10 shadow-lg py-1.5 animate-in fade-in zoom-in-95 duration-100"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onOpenVideoWatch(video);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                        >
                          <Play className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                          <span>Reproducir y analizar</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenuId(null);
                            onDownloadAudioVideo(video.id);
                          }}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                          <span>Centro de descargas</span>
                        </button>

                        {onOpenChannel && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId(null);
                              onOpenChannel(video.channelUrl || video.channelId || video.channelTitle);
                            }}
                            className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                          >
                            <User className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                            <span>Ver canal</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => void handleCopyVideoUrl(video.id, e)}
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                        >
                          {copiedId === video.id ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-[#2BA640]" />
                              <span className="text-emerald-600 dark:text-[#2BA640]">¡Enlace copiado!</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                              <span>Copiar enlace</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
