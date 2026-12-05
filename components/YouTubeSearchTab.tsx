'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Loader2,
  Calendar,
  User,
  X,
  AlertCircle,
  SlidersHorizontal,
  Check,
  RotateCcw,
  Clock,
  Eye,
  ArrowUpDown,
  Play,
  Flame,
  Radio,
  Copy,
  MessageSquare,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { YouTubeSearchResultItem } from '@/lib/types';
import { extractYouTubeVideoIdFromSearchQuery } from '@/lib/youtube';
import { YouTubeWatchViewer } from '@/components/YouTubeWatchViewer';

interface YouTubeSearchTabProps {
  apiKey?: string;
  hasApiKey: boolean;
  onOpenSettings: () => void;
  initialType?: 'video' | 'short' | 'live' | 'video_and_shorts' | 'channel' | 'all';
  onAnalyzeVideo?: (videoId: string) => Promise<void>;
  onDownloadAudioVideo?: (videoId: string) => void;
  onOpenChannel?: (channelQuery: string) => void;
  channelError?: string | null;
  resetSignal?: number; // Señal para volver al Buscador de Videos principal (#1)
  homeResetSignal?: number; // Señal para restablecer por completo la página principal desde el logo
  externalSearchRequest?: { query: string; nonce: number } | null;
  onFavoriteChanged?: () => void;
  onOpenVideoWatch?: (video: YouTubeSearchResultItem) => void;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

export interface SearchFiltersState {
  type: 'video' | 'short' | 'live' | 'video_and_shorts' | 'channel' | 'playlist' | 'movie' | 'all';
  duration: 'all' | 'short' | 'medium' | 'long' | 'over60';
  uploadDate: 'all' | 'today' | 'week' | 'month' | '3months' | '6months' | 'year';
  features: string[]; // live, 4k, hd, subtitles, cc, 360, vr180, 3d, hdr, location, shopping
  sortBy: 'relevance' | 'viewCount' | 'commentCount' | 'date' | 'duration_desc' | 'duration_asc';
}

const DEFAULT_FILTERS: SearchFiltersState = {
  type: 'video', // POR DEFECTO #1 VIDEOS
  duration: 'all',
  uploadDate: 'all',
  features: [],
  sortBy: 'relevance',
};

export function YouTubeSearchTab({
  apiKey,
  onOpenChannel,
  channelError,
  initialType,
  resetSignal,
  homeResetSignal,
  externalSearchRequest,
  onFavoriteChanged,
  onOpenVideoWatch,
  searchInputRef,
}: YouTubeSearchTabProps) {
  const localSearchInputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(externalSearchRequest?.query ?? '');
  const [results, setResults] = useState<YouTubeSearchResultItem[]>([]);
  const [isDirectMatchResult, setIsDirectMatchResult] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Video seleccionado para la vista detallada estilo YouTube Watch
  const [selectedVideo, setSelectedVideo] = useState<YouTubeSearchResultItem | null>(null);

  // Paginación con botón "Mostrar más"
  const [visibleCount, setVisibleCount] = useState(12);
  const [copiedVideoId, setCopiedVideoId] = useState<string | null>(null);

  const handleCopyLink = async (videoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(`https://www.youtube.com/watch?v=${videoId}`);
      setCopiedVideoId(videoId);
      setTimeout(() => setCopiedVideoId(null), 2000);
    } catch {
      // ignore
    }
  };

  const handleSelectVideo = (video: YouTubeSearchResultItem) => {
    if (onOpenVideoWatch) {
      onOpenVideoWatch(video);
      return;
    }
    setSelectedVideo(video);
    window.scrollTo({ top: 0, behavior: 'instant' });
    document.documentElement.scrollTo({ top: 0, behavior: 'instant' });
  };

  // Estados de filtros y modal
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);
  const [showMobileExtraFilters, setShowMobileExtraFilters] = useState(false);
  const [filters, setFilters] = useState<SearchFiltersState>({
    ...DEFAULT_FILTERS,
    type: initialType || 'video',
  });

  // Filtrado defensivo en frontend para garantizar separación estricta de videos y shorts
  // (excepto cuando el usuario buscó explícitamente un enlace/ID exacto de video)
  const displayedResults = useMemo(() => {
    if (isDirectMatchResult) return results;
    return results.filter((video) => {
      const isShort =
        video.badges?.some((b) => b.toLowerCase().includes('short')) ||
        video.title.toLowerCase().includes('#shorts') ||
        video.title.toLowerCase().includes('#short') ||
        (video.durationText && video.durationText.length <= 4 && video.durationText.startsWith('0:') && parseInt(video.durationText.replace('0:', ''), 10) <= 60);

      if (filters.type === 'video' && isShort) return false;
      if (filters.type === 'short' && !isShort) return false;
      return true;
    });
  }, [results, filters.type, isDirectMatchResult]);

  // Salir inmediatamente del reproductor y volver al modo #1 Videos al recibir resetSignal
  const [prevResetSignal, setPrevResetSignal] = useState(resetSignal);
  if (resetSignal !== prevResetSignal) {
    setPrevResetSignal(resetSignal);
    if (selectedVideo) {
      setSelectedVideo(null);
    }
    if (filters.type !== 'video') {
      setFilters((prev) => ({ ...prev, type: 'video' }));
    }
  }

  // Restablecer vista inicial limpia al hacer clic en el logo principal
  const [prevHomeResetSignal, setPrevHomeResetSignal] = useState(homeResetSignal);
  if (homeResetSignal !== prevHomeResetSignal) {
    setPrevHomeResetSignal(homeResetSignal);
    setSelectedVideo(null);
    setHasSearched(false);
    setResults([]);
    setIsDirectMatchResult(false);
    setQuery('');
    setError(null);
    setVisibleCount(12);
    setIsFilterModalOpen(false);
    setFilters({ ...DEFAULT_FILTERS, type: initialType || 'video' });
  }

  // Sincronizar initialType desde props si cambia
  const [prevInitialType, setPrevInitialType] = useState(initialType);
  if (initialType !== prevInitialType) {
    setPrevInitialType(initialType);
    setFilters((prev) => ({ ...prev, type: initialType || 'video' }));
  }

  // Ejecutar búsqueda rápida solicitada desde el reproductor móvil
  const [prevExternalNonce, setPrevExternalNonce] = useState<number>(
    externalSearchRequest?.nonce ?? 0
  );
  if (externalSearchRequest && externalSearchRequest.nonce !== prevExternalNonce) {
    setPrevExternalNonce(externalSearchRequest.nonce);
    setSelectedVideo(null);
    setQuery(externalSearchRequest.query);
    setFilters({ ...DEFAULT_FILTERS, type: 'video' });
    setIsLoading(true);
    setError(null);
    setHasSearched(true);
  }

  // Conteo de filtros activos
  const activeFiltersCount =
    (filters.type !== 'video' ? 1 : 0) +
    (filters.duration !== 'all' ? 1 : 0) +
    (filters.uploadDate !== 'all' ? 1 : 0) +
    filters.features.length +
    (filters.sortBy !== 'relevance' ? 1 : 0);

  // Función principal de búsqueda
  const handleSearch = async (searchTerm?: string, customFilters?: SearchFiltersState) => {
    const term = searchTerm !== undefined ? searchTerm : query;
    if (!term.trim()) return;

    const filtersToUse = customFilters || filters;

    // Si es búsqueda de canal por @handle, ID UC..., URL de canal o modo 'channel'
    // (descartando primero cualquier URL/ID válido de video)
    const cleanTerm = term.trim();
    const isDirectVideoQuery = Boolean(extractYouTubeVideoIdFromSearchQuery(cleanTerm));
    const isDirectChannelUrl =
      !isDirectVideoQuery &&
      (/youtube\.com\/(?:@|channel\/|c\/|user\/)/i.test(cleanTerm) ||
        (/^https?:\/\/(?:www\.|m\.|music\.)?youtube\.com\/[^/?#\s]+/i.test(cleanTerm) &&
          !/youtube\.com\/(?:watch|shorts\/|playlist|results|live|clip|embed\/|v\/)/i.test(
            cleanTerm
          )));

    if (
      !isDirectVideoQuery &&
      (filtersToUse.type === 'channel' ||
        cleanTerm.startsWith('@') ||
        /^UC[a-zA-Z0-9_-]{22}$/.test(cleanTerm) ||
        isDirectChannelUrl) &&
      onOpenChannel
    ) {
      onOpenChannel(cleanTerm);
      return;
    }

    setIsLoading(true);
    setError(null);
    setHasSearched(true);
    setSelectedVideo(null);
    setIsDirectMatchResult(false);
    setVisibleCount(12);

    try {
      const q = new URLSearchParams({
        q: cleanTerm,
        type: filtersToUse.type,
        duration: filtersToUse.duration,
        uploadDate: filtersToUse.uploadDate,
        sortBy: filtersToUse.sortBy,
      });

      if (filtersToUse.features.length > 0) {
        q.set('features', filtersToUse.features.join(','));
      }

      if (apiKey) q.set('apiKey', apiKey);

      const res = await fetch(`/api/youtube/search?${q.toString()}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Error al buscar en YouTube');
      }

      const directMatch = Boolean(data.directMatch);
      setIsDirectMatchResult(directMatch);
      let fetchedResults: YouTubeSearchResultItem[] = data.results || [];

      if (!directMatch) {
        // Filtro local estricto de garantía para Shorts (< 60 segundos)
        if (filtersToUse.type === 'short') {
          fetchedResults = fetchedResults.filter((v) => {
            const isShortBadge =
              v.badges?.some((b) => b.toLowerCase().includes('short')) ||
              v.title.toLowerCase().includes('#shorts') ||
              v.title.toLowerCase().includes('#short');
            if (v.durationText) {
              const parts = v.durationText.split(':').map((p) => parseInt(p, 10));
              if (parts.length === 2) {
                const sec = parts[0] * 60 + parts[1];
                return sec <= 60;
              }
            }
            return Boolean(isShortBadge);
          });
        } else if (filtersToUse.type === 'video') {
          // Exclusión estricta de shorts en modo "Videos"
          fetchedResults = fetchedResults.filter((v) => {
            const isShort =
              v.badges?.some((b) => b.toLowerCase().includes('short')) ||
              v.title.toLowerCase().includes('#shorts') ||
              v.title.toLowerCase().includes('#short') ||
              (v.durationText &&
                v.durationText.length <= 4 &&
                v.durationText.startsWith('0:') &&
                parseInt(v.durationText.replace('0:', ''), 10) <= 60);
            return !isShort;
          });
        }
      }

      // Ordenamiento por comentarios de mayor a menor si fue solicitado
      if (filtersToUse.sortBy === 'commentCount') {
        fetchedResults.sort((a, b) => {
          const countA = a.commentCountNumber ?? (a.commentCountText ? parseInt(a.commentCountText.replace(/[^0-9]/g, ''), 10) : 0) ?? 0;
          const countB = b.commentCountNumber ?? (b.commentCountText ? parseInt(b.commentCountText.replace(/[^0-9]/g, ''), 10) : 0) ?? 0;
          return countB - countA;
        });
      }

      setResults(fetchedResults);
    } catch (err: unknown) {
      const errObj = err as Error;
      setError(errObj.message || 'Error en la búsqueda');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!externalSearchRequest || !externalSearchRequest.query.trim()) return;
    const term = externalSearchRequest.query;
    const timer = setTimeout(() => {
      void handleSearch(term, { ...DEFAULT_FILTERS, type: 'video' });
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalSearchRequest?.nonce]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSearch(query);
  };

  const handleToggleFeature = (featureKey: string, triggerSearch = false) => {
    const exists = filters.features.includes(featureKey);
    const newFeatures = exists
      ? filters.features.filter((f) => f !== featureKey)
      : [...filters.features, featureKey];
    const updated = { ...filters, features: newFeatures };
    setFilters(updated);
    if (triggerSearch && query.trim()) {
      handleSearch(query, updated);
    }
  };

  const handleResetFilters = () => {
    setFilters(DEFAULT_FILTERS);
    if (query.trim()) {
      handleSearch(query, DEFAULT_FILTERS);
    }
  };

  // Cambio de ordenamiento directo desde la barra externa
  const handleChangeSort = (newSort: SearchFiltersState['sortBy']) => {
    const updated = { ...filters, sortBy: newSort };
    setFilters(updated);
    if (query.trim()) {
      handleSearch(query, updated);
    }
  };

  // Cambio de tipo de contenido (Todos, Videos, Shorts, En vivo, Videos y Shorts, Canales)
  const handleChangeType = (newType: SearchFiltersState['type']) => {
    const updated = { ...filters, type: newType };
    setFilters(updated);
    if (query.trim()) {
      handleSearch(query, updated);
    }
  };

  // Si hay un video seleccionado, mostrar la vista individual tipo YouTube Watch
  if (selectedVideo) {
    return (
      <YouTubeWatchViewer
        video={selectedVideo}
        onBackToResults={() => setSelectedVideo(null)}
        apiKey={apiKey}
        onOpenChannel={onOpenChannel}
        onFavoriteChanged={onFavoriteChanged}
        onNavigateToSearch={(searchTerm?: string) => {
          setSelectedVideo(null);
          if (searchTerm && searchTerm.trim()) {
            const clean = searchTerm.trim();
            const nextFilters: SearchFiltersState = { ...DEFAULT_FILTERS, type: 'video' };
            setQuery(clean);
            setFilters(nextFilters);
            void handleSearch(clean, nextFilters);
          }
        }}
      />
    );
  }

  return (
    <div className="space-y-5">
      {/* 1. Encabezado y Barra de Búsqueda */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-4 sm:p-5 shadow-xs space-y-3.5">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
            {filters.type === 'short'
              ? 'Buscador de YouTube Shorts'
              : filters.type === 'live'
              ? 'Transmisiones en Vivo de YouTube'
              : filters.type === 'channel'
              ? 'Búsqueda por Usuario / Canal'
              : 'Buscador de Videos de YouTube'}
          </h2>
        </div>

        {/* Formulario de búsqueda con botón de Filtros */}
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row items-center gap-2">
          <div className="relative w-full order-1">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[#606060] dark:text-[#AAAAAA]">
              <Search className="h-4 w-4" />
            </div>
            <input
              ref={(el) => {
                localSearchInputRef.current = el;
                if (searchInputRef) {
                  searchInputRef.current = el;
                }
              }}
              type="text"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                filters.type === 'short'
                  ? 'Buscar Shorts virales, tendencias, temas...'
                  : filters.type === 'live'
                  ? 'Buscar transmisiones en vivo, directos, noticias...'
                  : filters.type === 'channel'
                  ? 'Buscar usuario por @handle, URL completa o nombre de canal...'
                  : 'Buscar en YouTube por palabra clave, tema o canal...'
              }
              className="w-full rounded-full border border-[#CCCCCC] bg-white py-3 pl-10 pr-10 text-xs sm:text-sm text-[#0F0F0F] placeholder-[#606060]/70 focus:border-[#1C62B9] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9] shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)]"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  localSearchInputRef.current?.focus();
                }}
                className="absolute right-3 top-3.5 text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Botón de Filtros Modal (en móvil va debajo de Buscar; en tablet/escritorio antes de Buscar) */}
          <button
            type="button"
            onClick={() => setIsFilterModalOpen(true)}
            className={`order-3 sm:order-2 w-full sm:w-auto flex items-center justify-center gap-2 rounded-full border px-4 py-3 text-xs sm:text-sm font-semibold transition-all whitespace-nowrap cursor-pointer shadow-2xs ${
              activeFiltersCount > 0
                ? 'border-[#0F0F0F] bg-[#0F0F0F] text-white dark:border-[#F1F1F1] dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                : 'border-black/[0.08] bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Filtros</span>
            {activeFiltersCount > 0 && (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-white text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#F1F1F1] text-[11px] font-bold">
                {activeFiltersCount}
              </span>
            )}
          </button>

          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className="order-2 sm:order-3 w-full sm:w-auto flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-6 py-3 text-xs sm:text-sm font-bold text-white shadow-xs hover:shadow-md disabled:opacity-50 transition-all whitespace-nowrap cursor-pointer"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Buscando...</span>
              </>
            ) : (
              <>
                <Search className="h-4 w-4" />
                <span>Buscar</span>
              </>
            )}
          </button>
        </form>

        {/* Selector Unificado (Videos · Shorts · En vivo · Por Usuario · Videos y Shorts) */}
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 w-full sm:w-fit max-w-full">
          <button
            type="button"
            onClick={() => handleChangeType('video')}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filters.type === 'video'
                ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] shadow-xs'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Videos</span>
          </button>

          <button
            type="button"
            onClick={() => handleChangeType('short')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filters.type === 'short'
                ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] shadow-xs'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            <Flame className="h-3.5 w-3.5" />
            <span>Shorts</span>
          </button>

          <button
            type="button"
            onClick={() => handleChangeType('live')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filters.type === 'live'
                ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] shadow-xs'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>En vivo</span>
          </button>

          <button
            type="button"
            onClick={() => handleChangeType('channel')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filters.type === 'channel'
                ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] shadow-xs'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            <User className="h-3.5 w-3.5" />
            <span>Por Usuario (@)</span>
          </button>

          <button
            type="button"
            onClick={() => handleChangeType('video_and_shorts')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
              filters.type === 'video_and_shorts'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            Videos y Shorts
          </button>
        </div>

        {/* 2. BARRA EXTERIOR DE ORDENACIÓN Y FILTROS RÁPIDOS (En móvil agrupada y minimizada por defecto en "Filtros adicionales") */}
        <div className="rounded-xl border border-neutral-200/90 bg-[#F9F9F9] dark:border-white/10 dark:bg-[#212121] sm:rounded-none sm:border-0 sm:border-t sm:border-neutral-100 sm:dark:border-white/10 sm:bg-transparent sm:pt-3">
          <button
            type="button"
            onClick={() => setShowMobileExtraFilters((prev) => !prev)}
            aria-expanded={showMobileExtraFilters}
            className="sm:hidden w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
              <span>Filtros adicionales</span>
              {(filters.sortBy !== 'relevance' || filters.duration !== 'all' || filters.uploadDate !== 'all') && (
                <span className="inline-flex h-2 w-2 rounded-full bg-[#CC0000] dark:bg-[#FF0000]" />
              )}
            </span>
            {showMobileExtraFilters ? (
              <ChevronUp className="h-4 w-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
            )}
          </button>

          <div
            className={`${
              showMobileExtraFilters
                ? 'block px-3.5 pb-3.5 pt-2.5 border-t border-neutral-200/80 dark:border-white/10'
                : 'hidden sm:block'
            } sm:p-0 sm:border-0 space-y-2.5`}
          >
            {/* Opciones de Ordenamiento Exterior */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            <span className="sm:w-32 shrink-0 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5">
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0" />
              <span>Ordenar por:</span>
            </span>

            <div className="flex-1 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'relevance', label: 'Relevancia' },
                  { id: 'viewCount', label: 'Número de visitas' },
                  { id: 'commentCount', label: 'Comentarios' },
                  { id: 'date', label: 'Fecha de subida' },
                  { id: 'duration_desc', label: 'Duración' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleChangeSort(opt.id as any)}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer font-semibold ${
                      filters.sortBy === opt.id
                        ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1] shadow-2xs'
                        : 'bg-neutral-100 text-[#606060] border-transparent hover:text-[#0F0F0F] hover:bg-neutral-200/70 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {activeFiltersCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="text-[11px] text-[#065FD4] dark:text-[#3EA6FF] hover:underline flex items-center gap-1 cursor-pointer font-medium shrink-0"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Restablecer filtros ({activeFiltersCount})</span>
                </button>
              )}
            </div>
          </div>

          {/* Filtros rápidos: Duración (<5m, 5-20m, >20m, >60m) */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            <span className="sm:w-32 shrink-0 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 shrink-0" />
              <span>Duración:</span>
            </span>

            <div className="flex-1 flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: 'Cualquier duración', title: 'Sin límite de duración' },
                { id: 'short', label: 'Menos de 5 min', title: 'Videos menores a 5 minutos (< 5 min)' },
                { id: 'medium', label: 'De 5 a 20 min', title: 'Duración media entre 5 y 20 minutos' },
                { id: 'long', label: 'Más de 20 min', title: 'Videos largos mayores a 20 minutos' },
                { id: 'over60', label: 'Más de 60 min', title: 'Videos extensos mayores a 60 minutos' },
              ].map((d) => {
                const isSelected = filters.duration === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    title={d.title}
                    onClick={() => {
                      const nextDur = isSelected && d.id !== 'all' ? 'all' : d.id;
                      const updated = { ...filters, duration: nextDur as SearchFiltersState['duration'] };
                      setFilters(updated);
                      if (query.trim()) handleSearch(query, updated);
                    }}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer font-semibold ${
                      isSelected
                        ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1]'
                        : 'bg-white text-[#606060] border-neutral-200 hover:bg-neutral-50 dark:bg-[#272727] dark:text-[#F1F1F1] dark:border-white/10 dark:hover:bg-[#3F3F3F]'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Grupo de Fecha de subida */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            <span className="sm:w-32 shrink-0 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span>Fecha de subida:</span>
            </span>

            <div className="flex-1 flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: 'Todas', title: 'Cualquier fecha de subida' },
                { id: 'today', label: 'Hoy', title: 'Últimas 24 horas desde ahora' },
                { id: 'week', label: 'Esta semana', title: 'Desde hace 7 días hasta hoy' },
                { id: 'month', label: 'Este mes', title: 'Desde hace 30 días hasta hoy' },
                { id: '3months', label: '3 meses', title: 'Desde hace 3 meses hasta hoy' },
                { id: '6months', label: '6 meses', title: 'Desde hace 6 meses hasta hoy' },
                { id: 'year', label: '1 año', title: 'Desde hace 1 año hasta hoy' },
              ].map((f) => {
                const isActive = filters.uploadDate === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    title={f.title}
                    onClick={() => {
                      const nextDate = isActive && f.id !== 'all' ? 'all' : f.id;
                      const updated = { ...filters, uploadDate: nextDate as SearchFiltersState['uploadDate'] };
                      setFilters(updated);
                      if (query.trim()) handleSearch(query, updated);
                    }}
                    className={`text-[11px] px-2.5 py-1 rounded-lg border transition-all cursor-pointer whitespace-nowrap font-semibold ${
                      isActive
                        ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1] shadow-xs'
                        : 'bg-[#F2F2F2] text-[#0F0F0F] border-transparent hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:border-white/10 dark:hover:bg-[#3F3F3F]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* Alerta de error si ocurre */}
      {(error || channelError) && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-medium text-rose-700 dark:border-[#FF8983]/30 dark:bg-[#2A1517] dark:text-[#FF8983] flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || channelError}</span>
        </div>
      )}

      {/* Estado cargando */}
      {isLoading && (
        <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
          <Loader2 className="h-8 w-8 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
            Obteniendo videos y métricas exactas...
          </h3>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-sm">
            Consultando duración en minutos y número de vistas en tiempo real.
          </p>
        </div>
      )}

      {/* Estado vacío inicial (o accesos rápidos de canal en modo Por Usuario) */}
      {!isLoading && (!hasSearched || filters.type === 'channel') && (
        <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-8 sm:p-10 text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs border border-black/[0.08] dark:border-white/10">
            {filters.type === 'channel' ? (
              <User className="h-6 w-6 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            ) : filters.type === 'short' ? (
              <Flame className="h-6 w-6 text-[#0F0F0F] dark:text-[#FF0000]" />
            ) : (
              <Search className="h-6 w-6 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              {filters.type === 'channel'
                ? 'Búsqueda por Usuario o Canal de YouTube'
                : filters.type === 'short'
                ? 'Buscador de YouTube Shorts (< 60 segundos)'
                : 'Buscador completo con duración, visitas y comentarios'}
            </h3>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
              {filters.type === 'channel'
                ? 'Ingresa un @handle (ej. @MrBeast), URL del canal o elige uno popular para ver todo su catálogo ordenable.'
                : 'Escribe una palabra clave o selecciona 1. Videos (predeterminado), Shorts o Por Usuario (@) debajo del buscador.'}
            </p>
          </div>

          {filters.type === 'channel' && onOpenChannel && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-w-2xl mx-auto pt-2 text-left">
              {[
                { handle: '@MrBeast', name: 'MrBeast', category: 'Entretenimiento' },
                { handle: '@midudev', name: 'midudev', category: 'Desarrollo Web' },
                { handle: '@platzi', name: 'Platzi', category: 'Educación y Tech' },
                { handle: '@FaztCode', name: 'Fazt Code', category: 'Programación' },
              ].map((s) => (
                <button
                  key={s.handle}
                  type="button"
                  onClick={() => onOpenChannel(s.handle)}
                  className="flex flex-col p-3 rounded-xl border border-neutral-200/90 bg-white hover:border-[#0F0F0F]/40 hover:shadow-xs transition-all dark:border-white/10 dark:bg-[#212121] dark:hover:border-white/25 cursor-pointer"
                >
                  <span className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                    {s.name}
                  </span>
                  <span className="text-[11px] font-mono text-[#065FD4] dark:text-[#3EA6FF]">
                    {s.handle}
                  </span>
                  <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                    {s.category}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. RESULTADOS DE BÚSQUEDA */}
      {!isLoading && hasSearched && filters.type !== 'channel' && displayedResults.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#606060] dark:text-[#AAAAAA] px-1">
            <span>
              Resultados encontrados: <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-mono">{displayedResults.length}</strong> {filters.type === 'short' ? 'Shorts' : filters.type === 'live' ? 'transmisiones en vivo' : 'videos'}
            </span>
            <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA] font-medium">
              Haz clic en cualquier video para reproducirlo, ver sus etiquetas, descripción completa y comentarios
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {displayedResults.slice(0, visibleCount).map((video) => {
              const isShort =
                video.badges?.includes('Shorts') ||
                video.title.toLowerCase().includes('#shorts') ||
                (video.durationText && video.durationText.length <= 4 && video.durationText.startsWith('0:'));
              const isLive =
                video.badges?.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live')) ||
                video.title.toLowerCase().includes('en vivo');

              return (
                <div
                  key={video.id}
                  onClick={() => handleSelectVideo(video)}
                  className="group flex flex-col rounded-xl border border-neutral-200/90 bg-white overflow-hidden shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/25 cursor-pointer relative"
                >
                  {/* Miniatura con duración destacada */}
                  <div className="relative aspect-video w-full overflow-hidden bg-neutral-900">
                    <img
                      src={video.thumbnailUrl}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                    />

                    {/* Botón flotante Copiar Enlace en esquina superior derecha */}
                    <button
                      type="button"
                      onClick={(e) => handleCopyLink(video.id, e)}
                      title="Copiar enlace del video"
                      className="absolute top-2 right-2 z-10 flex h-7 w-7 items-center justify-center rounded-lg bg-black/75 hover:bg-black/95 text-white backdrop-blur-md transition-all shadow-md cursor-pointer hover:scale-105 active:scale-95 border border-white/10"
                    >
                      {copiedVideoId === video.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400 stroke-[2.5]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[#F1F1F1]" />
                      )}
                    </button>

                    {/* Botón de reproducción en hover */}
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-[#0F0F0F] shadow-lg backdrop-blur-xs">
                        <Play className="h-4 w-4 fill-current ml-0.5" />
                      </div>
                    </div>

                    {/* Badge de Shorts o En Vivo en esquina superior */}
                    {isShort ? (
                      <div className="absolute top-2 left-2 flex items-center gap-1 rounded-md bg-red-600 px-1.5 py-0.5 text-[9.5px] font-bold text-white shadow-sm">
                        <Flame className="h-2.5 w-2.5 fill-current" />
                        <span>SHORTS</span>
                      </div>
                    ) : isLive ? (
                      <div className="absolute top-2 left-2 flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[9.5px] font-bold text-white shadow-sm">
                        <Radio className="h-2.5 w-2.5 animate-pulse" />
                        <span>EN VIVO</span>
                      </div>
                    ) : null}

                    {/* DURACIÓN VISIBLE SIEMPRE */}
                    <div className="absolute bottom-1.5 right-1.5 flex items-center">
                      <span className="rounded-md bg-black/85 px-1.5 py-0.5 text-[10px] font-mono font-bold text-white backdrop-blur-xs shadow-xs tabular-nums">
                        {video.durationText || '0:00'}
                      </span>
                    </div>
                  </div>

                  {/* Contenido de la tarjeta */}
                  <div className="p-3 xl:p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
                    <div className="space-y-1.5">
                      <h3
                        className="text-xs xl:text-[13px] font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading line-clamp-2 leading-snug transition-colors"
                        title={video.title}
                      >
                        {video.title}
                      </h3>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onOpenChannel) {
                            onOpenChannel(video.channelId || video.channelUrl || video.channelTitle);
                          }
                        }}
                        className="flex items-center gap-1.5 text-[11px] xl:text-xs text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] font-semibold group/ch transition-colors cursor-pointer text-left w-full"
                        title={onOpenChannel ? `Ver canal y todos los videos de ${video.channelTitle}` : undefined}
                      >
                        <User className="h-3 w-3 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                        <span className="truncate group-hover/ch:underline">{video.channelTitle}</span>
                      </button>

                      {/* DATOS DE VISITAS, COMENTARIOS Y DURACIÓN */}
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10.5px] xl:text-[11px] font-mono pt-0.5 text-[#606060] dark:text-[#AAAAAA] tabular-nums">
                        <span className="flex items-center gap-1 font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]" title="Número de visitas">
                          <Eye className="h-3 w-3 shrink-0 text-[#606060] dark:text-[#AAAAAA]" />
                          <span>{video.viewCountText || '0 vistas'}</span>
                        </span>

                        {/* CANTIDAD REAL DE COMENTARIOS (solo cuando está disponible) */}
                        {video.commentCountText && (
                          <span className="flex items-center gap-1 font-semibold text-[#606060] dark:text-[#3EA6FF]" title="Cantidad real de comentarios del video">
                            <MessageSquare className="h-3 w-3 shrink-0 text-[#606060] dark:text-[#3EA6FF]" />
                            <span>
                              {video.commentCountText.toLowerCase().includes('comentario')
                                ? video.commentCountText
                                : `${video.commentCountText} com.`}
                            </span>
                          </span>
                        )}

                        <span className="flex items-center gap-1 font-semibold text-[#606060] dark:text-emerald-400" title="Duración del video">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>{video.durationText || '0:00'}</span>
                        </span>

                        {video.publishedAt && (
                          <span className="flex items-center gap-1" title="Fecha de subida">
                            <Calendar className="h-3 w-3 shrink-0" />
                            <span>{video.publishedAt}</span>
                          </span>
                        )}
                      </div>

                      {video.description && (
                        <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] line-clamp-2 leading-snug pt-0.5">
                          {video.description}
                        </p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-neutral-100 dark:border-white/10 flex items-center justify-between text-[11px] text-[#0F0F0F] dark:text-[#3EA6FF] font-semibold">
                      <span>Ver ficha, tags y comentarios</span>
                      <span className="group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Botón Mostrar Más Videos */}
          {displayedResults.length > visibleCount && (
            <div className="pt-6 pb-2 flex flex-col items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + 12)}
                className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1] border border-black/[0.08] dark:border-white/10 text-xs sm:text-sm font-bold transition-all cursor-pointer group"
              >
                <span>Mostrar más videos</span>
                <span className="text-xs text-[#606060] dark:text-[#AAAAAA] font-normal">
                  ({Math.min(visibleCount, displayedResults.length)} de {displayedResults.length})
                </span>
                <span className="group-hover:translate-y-0.5 transition-transform text-[#0F0F0F] dark:text-[#F1F1F1] font-bold">↓</span>
              </button>
              <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                Mostrando tandas de 12 videos para mantener una navegación rápida y fluida
              </p>
            </div>
          )}
        </div>
      )}

      {/* Estado sin resultados */}
      {!isLoading && hasSearched && filters.type !== 'channel' && displayedResults.length === 0 && !error && (
        <div className="py-14 text-center rounded-2xl border border-dashed border-neutral-200 dark:border-white/10 space-y-3">
          <p className="text-sm font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
            No se encontraron {filters.type === 'short' ? 'Shorts' : filters.type === 'live' ? 'transmisiones en vivo' : 'videos'} para &quot;{query}&quot; con los filtros actuales.
          </p>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-sm mx-auto">
            Prueba seleccionando <strong>Todos</strong> o relajando la fecha de carga.
          </p>
          <button
            onClick={handleResetFilters}
            className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-4 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Restablecer filtros</span>
          </button>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL DE FILTROS DE BÚSQUEDA */}
      {/* ======================================================== */}
      {isFilterModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-[#212121] border border-neutral-200 dark:border-white/10 shadow-2xl p-6 sm:p-8 space-y-6">
            {/* Header del modal */}
            <div className="flex items-center justify-between pb-4 border-b border-neutral-100 dark:border-white/10">
              <div className="flex items-center gap-2.5">
                <SlidersHorizontal className="h-5 w-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <h3 className="text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Filtros de búsqueda
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterModalOpen(false)}
                className="flex items-center justify-center h-8 w-8 rounded-full text-[#606060] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-[#F1F1F1] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Cuadrícula de 5 Columnas */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-6 text-xs">
              {/* Columna 1: TIPO */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase block pb-1 border-b border-neutral-100 dark:border-white/10">
                  TIPO
                </span>
                <div className="space-y-2">
                  {[
                    { id: 'video', label: 'Videos' },
                    { id: 'short', label: 'Shorts (< 60s)' },
                    { id: 'live', label: 'En vivo' },
                    { id: 'video_and_shorts', label: 'Videos y Shorts' },
                    { id: 'channel', label: 'Canales' },
                    { id: 'playlist', label: 'Playlists' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilters({ ...filters, type: item.id as any })}
                      className={`w-full text-left py-1 text-xs transition-colors flex items-center justify-between cursor-pointer ${
                        filters.type === item.id
                          ? 'font-bold text-[#0F0F0F] dark:text-[#F1F1F1]'
                          : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {filters.type === item.id && <Check className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#3EA6FF]" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Columna 2: DURACIÓN */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase block pb-1 border-b border-neutral-100 dark:border-white/10">
                  DURACIÓN
                </span>
                <div className="space-y-2">
                  {[
                    { id: 'all', label: 'Cualquiera' },
                    { id: 'short', label: 'Menos de 5 minutos' },
                    { id: 'medium', label: 'De 5 a 20 minutos' },
                    { id: 'long', label: 'Más de 20 minutos' },
                    { id: 'over60', label: 'Más de 60 minutos' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilters({ ...filters, duration: item.id as SearchFiltersState['duration'] })}
                      className={`w-full text-left py-1 text-xs transition-colors flex items-center justify-between cursor-pointer ${
                        filters.duration === item.id
                          ? 'font-bold text-[#0F0F0F] dark:text-[#F1F1F1]'
                          : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {filters.duration === item.id && <Check className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#3EA6FF]" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Columna 3: FECHA DE CARGA */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase block pb-1 border-b border-neutral-100 dark:border-white/10">
                  FECHA DE CARGA
                </span>
                <div className="space-y-2">
                  {[
                    { id: 'all', label: 'Cualquier fecha' },
                    { id: 'today', label: 'Hoy' },
                    { id: 'week', label: 'Esta semana' },
                    { id: 'month', label: 'Este mes' },
                    { id: '3months', label: '3 meses' },
                    { id: '6months', label: '6 meses' },
                    { id: 'year', label: '1 año' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilters({ ...filters, uploadDate: item.id as any })}
                      className={`w-full text-left py-1 text-xs transition-colors flex items-center justify-between cursor-pointer ${
                        filters.uploadDate === item.id
                          ? 'font-bold text-[#0F0F0F] dark:text-[#F1F1F1]'
                          : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {filters.uploadDate === item.id && <Check className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#3EA6FF]" />}
                    </button>
                  ))}
                </div>
              </div>

              {/* Columna 4: CARACTERÍSTICAS */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase block pb-1 border-b border-neutral-100 dark:border-white/10">
                  CARACTERÍSTICAS
                </span>
                <div className="space-y-2">
                  {[
                    { id: 'live', label: 'En vivo' },
                    { id: '4k', label: '4K' },
                    { id: 'hd', label: 'HD' },
                    { id: 'subtitles', label: 'Subtítulos' },
                    { id: 'cc', label: 'Creative Commons' },
                    { id: '360', label: '360°' },
                    { id: 'vr180', label: 'VR180' },
                    { id: '3d', label: '3D' },
                    { id: 'hdr', label: 'HDR' },
                    { id: 'location', label: 'Ubicación' },
                    { id: 'shopping', label: 'Compras' },
                  ].map((item) => {
                    const isSelected = filters.features.includes(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleToggleFeature(item.id)}
                        className={`w-full text-left py-1 text-xs transition-colors flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'font-bold text-[#0F0F0F] dark:text-[#F1F1F1]'
                            : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                        }`}
                      >
                        <span>{item.label}</span>
                        {isSelected && <Check className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#3EA6FF]" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Columna 5: PRIORIDAD */}
              <div className="space-y-3">
                <span className="text-[11px] font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase block pb-1 border-b border-neutral-100 dark:border-white/10">
                  PRIORIDAD
                </span>
                <div className="space-y-2">
                  {[
                    { id: 'relevance', label: 'Relevancia' },
                    { id: 'viewCount', label: 'Número de vistas' },
                    { id: 'commentCount', label: 'Comentarios' },
                    { id: 'date', label: 'Fecha de subida' },
                    { id: 'duration_desc', label: 'Duración (Mayor a menor)' },
                    { id: 'duration_asc', label: 'Duración (Menor a mayor)' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFilters({ ...filters, sortBy: item.id as any })}
                      className={`w-full text-left py-1 text-xs transition-colors flex items-center justify-between cursor-pointer ${
                        filters.sortBy === item.id
                          ? 'font-bold text-[#0F0F0F] dark:text-[#F1F1F1]'
                          : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                      }`}
                    >
                      <span>{item.label}</span>
                      {filters.sortBy === item.id && <Check className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#3EA6FF]" />}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer del Modal */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-neutral-100 dark:border-white/10">
              <button
                type="button"
                onClick={handleResetFilters}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 px-4 py-2.5 text-xs font-semibold text-[#606060] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restablecer todos los filtros</span>
              </button>

              <div className="w-full sm:w-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsFilterModalOpen(false)}
                  className="w-full sm:w-auto rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 px-5 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsFilterModalOpen(false);
                    if (query.trim()) {
                      handleSearch(query, filters);
                    }
                  }}
                  className="w-full sm:w-auto rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-6 py-2.5 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  Aplicar filtros
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
