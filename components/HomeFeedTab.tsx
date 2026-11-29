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
import { YouTubeSearchResultItem, YouTubeVideoMetadata } from '@/lib/types';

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

const CURATED_TOPIC_RULES: { label: string; keywords: string[]; searchQuery: string }[] = [
  {
    label: 'Inteligencia Artificial',
    keywords: ['ia', 'ai', 'inteligencia artificial', 'gpt', 'gemini', 'claude', 'llm', 'chatgpt', 'automatizacion', 'agentes'],
    searchQuery: 'inteligencia artificial herramientas 2025',
  },
  {
    label: 'Mercadeo Digital',
    keywords: ['marketing', 'mercadeo', 'ventas', 'embudo', 'funnel', 'ads', 'negocio', 'emprendimiento', 'youtube', 'contenido', 'creador'],
    searchQuery: 'marketing digital estrategias negocios',
  },
  {
    label: 'Música',
    keywords: ['musica', 'música', 'lofi', 'beats', 'mix', 'cancion', 'jazz', 'instrumental', 'concierto', 'music'],
    searchQuery: 'musica instrumental para trabajar lofi',
  },
  {
    label: 'Podcasts',
    keywords: ['podcast', 'entrevista', 'charla', 'episodio', 'conversacion'],
    searchQuery: 'podcast negocios tecnologia español',
  },
  {
    label: 'Programación',
    keywords: ['codigo', 'código', 'programacion', 'programación', 'react', 'nextjs', 'python', 'javascript', 'software', 'dev'],
    searchQuery: 'programacion desarrollo web moderno',
  },
  {
    label: 'Productividad',
    keywords: ['productividad', 'habitos', 'hábitos', 'tiempo', 'enfoque', 'notion', 'sistema'],
    searchQuery: 'productividad sistemas enfoque',
  },
];

const INITIAL_FEED_TOPICS = [
  'inteligencia artificial contenido creadores',
  'marketing digital youtube estrategia',
  'musica lofi concentracion',
];

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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

function extractCategoriesFromVideo(
  title: string,
  description: string,
  tags?: string[],
  badges?: string[],
  isFavoriteOrSaved?: boolean
): string[] {
  const cats = new Set<string>();
  if (isFavoriteOrSaved) {
    cats.add('Aportes');
  }

  const haystack = normalizeText(
    [title, description, ...(tags || []), ...(badges || [])].join(' ')
  );

  for (const rule of CURATED_TOPIC_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(normalizeText(kw)))) {
      cats.add(rule.label);
    }
  }

  // Extract clean tags from video tags if present
  if (Array.isArray(tags)) {
    for (const rawTag of tags) {
      const clean = rawTag.trim();
      if (
        clean.length >= 3 &&
        clean.length <= 24 &&
        !clean.includes('#') &&
        !/^\d+$/.test(clean)
      ) {
        const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1);
        cats.add(capitalized);
        if (cats.size >= 6) break;
      }
    }
  }

  return Array.from(cats);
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
    categories: extractCategoriesFromVideo(
      v.title,
      v.description || '',
      v.tags,
      undefined,
      true
    ),
    isSavedOrFavorite: true,
    isFavorite: Boolean(v.isFavorite),
  };
}

function mapSearchToFeedItem(v: YouTubeSearchResultItem, fallbackCategory?: string): HomeFeedItem {
  const cats = extractCategoriesFromVideo(
    v.title,
    v.description || '',
    undefined,
    v.badges,
    false
  );
  if (fallbackCategory && !cats.includes(fallbackCategory)) {
    cats.unshift(fallbackCategory);
  }
  return {
    ...v,
    viewCountText: formatCompactViews(v.viewCountText),
    categories: cats,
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
  const [selectedCategory, setSelectedCategory] = useState<string>('Todo');
  const [discoverVideos, setDiscoverVideos] = useState<HomeFeedItem[]>([]);
  const [isLoadingFeed, setIsLoadingFeed] = useState<boolean>(true);
  const [isRefreshingCategory, setIsRefreshingCategory] = useState<boolean>(false);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);

  const chipsScrollRef = useRef<HTMLDivElement | null>(null);
  const fetchedQueriesRef = useRef<Set<string>>(new Set());

  const handleChipsScroll = () => {
    const el = chipsScrollRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 8);
  };

  const fetchFeedByQuery = useCallback(
    async (query: string, fallbackCategory?: string): Promise<HomeFeedItem[]> => {
      const q = new URLSearchParams({
        q: query,
        type: 'video',
        sortBy: 'relevance',
      });
      if (apiKey) q.set('apiKey', apiKey);

      const res = await fetch(`/api/youtube/search?${q.toString()}`);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'No se pudieron cargar los videos recomendados');
      }
      const data = await res.json();
      const rawResults: YouTubeSearchResultItem[] = Array.isArray(data.results) ? data.results : [];
      return rawResults
        .filter((item) => item.itemType !== 'channel' && item.itemType !== 'playlist')
        .map((item) => mapSearchToFeedItem(item, fallbackCategory));
    },
    [apiKey]
  );

  // Cargar feed inicial real desde YouTube combinando con videos guardados
  useEffect(() => {
    let isMounted = true;

    const loadInitialFeed = async () => {
      setIsLoadingFeed(true);
      setFeedError(null);
      try {
        const queryBatches = await Promise.allSettled([
          fetchFeedByQuery(INITIAL_FEED_TOPICS[0], 'Inteligencia Artificial'),
          fetchFeedByQuery(INITIAL_FEED_TOPICS[1], 'Mercadeo Digital'),
          fetchFeedByQuery(INITIAL_FEED_TOPICS[2], 'Música'),
        ]);

        if (!isMounted) return;

        const merged: HomeFeedItem[] = [];
        const seen = new Set<string>();

        // Intercalar resultados para variedad visual en las 4 columnas
        const lists = queryBatches
          .filter((r): r is PromiseFulfilledResult<HomeFeedItem[]> => r.status === 'fulfilled')
          .map((r) => r.value);

        const maxLen = Math.max(0, ...lists.map((l) => l.length));
        for (let i = 0; i < maxLen; i++) {
          for (const list of lists) {
            const item = list[i];
            if (item && !seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
        }

        if (merged.length === 0 && savedVideos.length === 0) {
          setFeedError('No se pudo cargar el feed de descubrimiento en este momento.');
        } else {
          setDiscoverVideos(merged);
        }
      } catch (err: unknown) {
        if (!isMounted) return;
        setFeedError((err as Error).message || 'Error al cargar los videos de inicio.');
      } finally {
        if (isMounted) setIsLoadingFeed(false);
      }
    };

    void loadInitialFeed();

    return () => {
      isMounted = false;
    };
  }, [fetchFeedByQuery, reloadNonce, savedVideos.length]);

  // Combinar videos guardados/favoritos + videos de descubrimiento sin duplicados
  const allCombinedVideos = useMemo(() => {
    const map = new Map<string, HomeFeedItem>();

    for (const sv of savedVideos) {
      if (!sv.videoId) continue;
      map.set(sv.videoId, mapSavedToFeedItem(sv));
    }

    for (const dv of discoverVideos) {
      if (!dv.id) continue;
      const existing = map.get(dv.id);
      if (existing) {
        const mergedCats = Array.from(new Set([...existing.categories, ...dv.categories]));
        map.set(dv.id, { ...existing, categories: mergedCats });
      } else {
        map.set(dv.id, dv);
      }
    }

    return Array.from(map.values());
  }, [savedVideos, discoverVideos]);

  // Construir píldoras de categorías dinámicamente a partir de los videos cargados
  const categoryChips = useMemo(() => {
    const counts = new Map<string, number>();

    for (const v of allCombinedVideos) {
      for (const cat of v.categories) {
        counts.set(cat, (counts.get(cat) || 0) + 1);
      }
    }

    const orderedBase = [
      'Aportes',
      'Inteligencia Artificial',
      'Música',
      'Mercadeo Digital',
      'Podcasts',
      'Programación',
      'Productividad',
    ];

    const dynamicList: string[] = ['Todo'];

    for (const base of orderedBase) {
      if ((counts.get(base) || 0) > 0) {
        dynamicList.push(base);
      }
    }

    // Agregar etiquetas adicionales reales detectadas en los videos
    const extras = Array.from(counts.entries())
      .filter(([label]) => !dynamicList.includes(label))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([label]) => label);

    return [...dynamicList, ...extras];
  }, [allCombinedVideos]);

  // Videos filtrados según el chip activo
  const filteredVideos = useMemo(() => {
    if (selectedCategory === 'Todo') return allCombinedVideos;
    if (selectedCategory === 'Aportes') {
      return allCombinedVideos.filter((v) => v.isSavedOrFavorite || v.categories.includes('Aportes'));
    }
    return allCombinedVideos.filter((v) => v.categories.includes(selectedCategory));
  }, [allCombinedVideos, selectedCategory]);

  // Si se selecciona una categoría con pocos videos, buscar más reales de esa categoría
  const handleSelectCategory = async (category: string) => {
    setSelectedCategory(category);
    if (category === 'Todo' || category === 'Aportes') return;

    const existingMatches = allCombinedVideos.filter((v) => v.categories.includes(category));
    const cacheKey = normalizeText(category);
    if (existingMatches.length >= 8 || fetchedQueriesRef.current.has(cacheKey)) return;

    fetchedQueriesRef.current.add(cacheKey);
    const rule = CURATED_TOPIC_RULES.find((r) => r.label === category);
    const queryStr = rule ? rule.searchQuery : category;

    setIsRefreshingCategory(true);
    try {
      const moreItems = await fetchFeedByQuery(queryStr, category);
      if (moreItems.length > 0) {
        setDiscoverVideos((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          const unique = moreItems.filter((item) => !seen.has(item.id));
          return [...prev, ...unique];
        });
      }
    } catch {
      // Silencioso si ya hay elementos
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
      {/* 1. Barra de Píldoras / Chips de Categorías Dinámicas (continua sobre #FFFFFF / #0F0F0F) */}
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
            className="flex items-center gap-3 overflow-x-auto no-scrollbar py-0.5 pr-10 flex-1"
          >
            {categoryChips.map((chip) => {
              const isSelected = selectedCategory === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void handleSelectCategory(chip)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-[14px] font-medium leading-5 transition-colors cursor-pointer whitespace-nowrap ${
                    isSelected
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                      : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>

          <div className="hidden sm:flex items-center absolute right-0 top-0 bottom-0 z-10 pl-6 bg-gradient-to-l from-white via-white/90 to-transparent dark:from-[#0F0F0F] dark:via-[#0F0F0F]/90">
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

      {/* Indicador sutil al ampliar una categoría */}
      {isRefreshingCategory && (
        <div className="flex items-center gap-2 text-xs text-[#606060] dark:text-[#AAAAAA]">
          <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <span>Cargando más videos de {selectedCategory}...</span>
        </div>
      )}

      {/* 2. Estado de Carga (Skeleton 4 columnas) */}
      {isLoadingFeed && allCombinedVideos.length === 0 ? (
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
            No hay videos en la categoría &ldquo;{selectedCategory}&rdquo; todavía.
          </p>
          <button
            type="button"
            onClick={() => setSelectedCategory('Todo')}
            className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] text-white px-5 py-2 text-xs font-medium transition-colors cursor-pointer"
          >
            Ver todo el inicio
          </button>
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
