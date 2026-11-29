'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Search,
  Star,
  Trash2,
  Sparkles,
  Play,
  HardDrive,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  YouTubeVideoMetadata,
  GeneratedContentItem,
  StorageEstimateInfo,
  YouTubeSearchResultItem,
} from '@/lib/types';
import { formatDuration } from '@/lib/youtube';
import { getContentRepository } from '@/lib/repository';

interface LibraryTabProps {
  videos: YouTubeVideoMetadata[];
  aiDrafts: GeneratedContentItem[];
  storageInfo: StorageEstimateInfo;
  apiKey?: string;
  onSelectVideo: (videoId: string) => void;
  onOpenVideoWatch?: (video: YouTubeSearchResultItem) => void;
  onDeleteVideo: (videoId: string, historyEntryId?: number) => Promise<void>;
  onDeleteDraft: (id: number) => Promise<void>;
  onToggleFavorite: (videoId: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
  onVideoDurationsResolved?: (
    updates: Record<string, { duration: string; durationSeconds: number }>
  ) => void;
}

function getResolvedHistoryDuration(video: YouTubeVideoMetadata): string | null {
  if (
    video.duration &&
    video.duration.trim() &&
    video.duration.trim() !== '0:00' &&
    video.duration.trim() !== '00:00' &&
    !/^n\/a$/i.test(video.duration.trim())
  ) {
    return video.duration.trim();
  }
  if (video.durationSeconds && video.durationSeconds > 0) {
    return formatDuration(video.durationSeconds);
  }
  return null;
}

export function LibraryTab({
  videos,
  aiDrafts,
  storageInfo,
  apiKey,
  onSelectVideo,
  onOpenVideoWatch,
  onDeleteVideo,
  onDeleteDraft,
  onToggleFavorite,
  onClearHistory,
  onVideoDurationsResolved,
}: LibraryTabProps) {
  const [filterType, setFilterType] = useState<'all' | 'favorites' | 'videos' | 'ai'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [isClearingHistory, setIsClearingHistory] = useState(false);
  const [localDurations, setLocalDurations] = useState<
    Record<string, { duration: string; durationSeconds: number }>
  >({});
  const attemptedDurationIdsRef = useRef<Set<string>>(new Set());
  const onVideoDurationsResolvedRef = useRef(onVideoDurationsResolved);
  useEffect(() => {
    onVideoDurationsResolvedRef.current = onVideoDurationsResolved;
  }, [onVideoDurationsResolved]);

  useEffect(() => {
    const missingIds = Array.from(
      new Set(
        videos
          .filter(
            (v) =>
              !getResolvedHistoryDuration(v) &&
              !localDurations[v.videoId] &&
              !attemptedDurationIdsRef.current.has(v.videoId)
          )
          .map((v) => v.videoId)
      )
    );

    if (missingIds.length === 0) return;
    missingIds.forEach((id) => attemptedDurationIdsRef.current.add(id));

    let cancelled = false;
    const repo = getContentRepository();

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

        setLocalDurations((prev) => ({ ...prev, ...resolvedMap }));
        onVideoDurationsResolvedRef.current?.(resolvedMap);

        await Promise.all(
          entries.map(([videoId, info]) =>
            repo.updateVideoDuration(videoId, info.duration, info.durationSeconds)
          )
        );
      } catch {
        // Ignorar errores silenciosamente
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [videos, localDurations, apiKey]);

  const filteredVideos = useMemo(() => {
    let result = videos;
    if (filterType === 'favorites') {
      result = result.filter((v) => v.isFavorite);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (v) =>
          v.title.toLowerCase().includes(q) ||
          v.channelTitle.toLowerCase().includes(q) ||
          v.tags?.some((t) => t.toLowerCase().includes(q))
      );
    }
    return result;
  }, [videos, filterType, searchQuery]);

  const filteredDrafts = useMemo(() => {
    let result = aiDrafts;
    if (filterType === 'favorites') {
      result = [];
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          d.content.toLowerCase().includes(q) ||
          d.videoTitle.toLowerCase().includes(q)
      );
    }
    return result;
  }, [aiDrafts, filterType, searchQuery]);

  const handleOpenWatch = (video: YouTubeVideoMetadata) => {
    const durationText =
      getResolvedHistoryDuration(video) || localDurations[video.videoId]?.duration;
    if (onOpenVideoWatch) {
      onOpenVideoWatch({
        id: video.videoId,
        title: video.title,
        description: video.description || '',
        channelTitle: video.channelTitle || '',
        publishedAt: video.publishedAt || 'Reciente',
        thumbnailUrl:
          video.thumbnails?.hq?.url ||
          video.thumbnails?.mq?.url ||
          video.thumbnails?.default?.url ||
          `https://img.youtube.com/vi/${video.videoId}/hqdefault.jpg`,
        durationText,
        viewCountText: video.viewCount,
      });
    } else {
      onSelectVideo(video.videoId);
    }
  };

  return (
    <div className="space-y-6">
      {/* Encabezado y estadísticas de almacenamiento */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-neutral-200/80 dark:border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-bold text-[#0F0F0F] dark:text-slate-100 font-heading">Historial de Actividad y Análisis</h2>
          <p className="text-xs text-[#606060] dark:text-slate-400 mt-0.5">
            Registro de todos los videos que has abierto, visto o analizado y borradores de contenido sincronizados en Supabase.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowClearConfirm(true)}
            disabled={videos.length === 0}
            className="flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/60 dark:border-rose-900/50 dark:bg-rose-950/30 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100/80 dark:hover:bg-rose-900/40 transition-colors shadow-2xs disabled:opacity-50 disabled:pointer-events-none cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Eliminar historial</span>
          </button>
        </div>
      </div>

      {/* Monitor de cuota de almacenamiento */}
      <div className="rounded-2xl border border-neutral-200/90 bg-[#F8F8F8] dark:border-slate-800 dark:bg-slate-900/50 p-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-[#0F0F0F] dark:text-slate-300 font-semibold font-heading">
            <HardDrive className="h-4 w-4 text-[#0F0F0F] dark:text-slate-400" />
            <span>Uso de Datos en Supabase</span>
          </div>
          <div className="font-mono text-[#606060] dark:text-slate-400 tabular-nums">
            Uso: <span className="text-[#0F0F0F] dark:text-slate-200 font-bold">{storageInfo.usageFormatted}</span> / {storageInfo.quotaFormatted} ({storageInfo.percentageUsed}%)
          </div>
        </div>
        <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-neutral-200/80 dark:bg-slate-800">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              storageInfo.percentageUsed > 80 ? 'bg-amber-500' : 'bg-[#0F0F0F] dark:bg-rose-500'
            }`}
            style={{ width: `${Math.min(100, Math.max(2, storageInfo.percentageUsed))}%` }}
          />
        </div>
      </div>

      {/* Barra de filtros y búsqueda */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-1 bg-[#F2F2F2] dark:bg-slate-900 p-1 rounded-full border border-neutral-200/60 dark:border-slate-800 shadow-2xs overflow-x-auto max-w-full">
          <button
            onClick={() => setFilterType('all')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
              filterType === 'all'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-[#606060] hover:text-[#0F0F0F] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Todos ({videos.length + aiDrafts.length})
          </button>
          <button
            onClick={() => setFilterType('favorites')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
              filterType === 'favorites'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-[#606060] hover:text-[#0F0F0F] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Favoritos ({videos.filter((v) => v.isFavorite).length})
          </button>
          <button
            onClick={() => setFilterType('videos')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
              filterType === 'videos'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-[#606060] hover:text-[#0F0F0F] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Videos ({videos.length})
          </button>
          <button
            onClick={() => setFilterType('ai')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
              filterType === 'ai'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-slate-800 dark:text-white'
                : 'text-[#606060] hover:text-[#0F0F0F] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Borradores IA ({aiDrafts.length})
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[#606060] dark:text-slate-500">
            <Search className="h-3.5 w-3.5" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar en la biblioteca..."
            className="w-full rounded-full border border-[#CCCCCC] bg-white dark:border-slate-800 dark:bg-slate-900/90 py-2 pl-9 pr-4 text-xs text-[#0F0F0F] dark:text-slate-200 placeholder-[#606060]/70 focus:border-[#1C62B9] dark:focus:border-rose-500 focus:outline-none shadow-xs"
          />
        </div>
      </div>

      {/* Listado de Videos guardados */}
      {(filterType === 'all' || filterType === 'favorites' || filterType === 'videos') && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-[#0F0F0F] dark:text-slate-300 font-heading">
            <span>Videos en Historial ({filteredVideos.length})</span>
          </div>

          {filteredVideos.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredVideos.map((video, idx) => (
                <div
                  key={
                    video.historyEntryId !== undefined
                      ? `hist-${video.historyEntryId}`
                      : `vid-${video.videoId}-${idx}`
                  }
                  className="flex flex-col overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-xs transition-all hover:shadow-sm dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700"
                >
                  <div
                    onClick={() => handleOpenWatch(video)}
                    className="relative aspect-video w-full bg-neutral-900 cursor-pointer overflow-hidden group/thumb"
                  >
                    <img
                      src={video.thumbnails?.hq?.url || `https://img.youtube.com/vi/${video.videoId}/mqdefault.jpg`}
                      alt={video.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover/thumb:scale-105"
                    />
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover/thumb:opacity-100 transition-opacity flex items-center justify-center">
                      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-[#0F0F0F] shadow-lg">
                        <Play className="h-5 w-5 fill-current ml-0.5" />
                      </div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(video.videoId);
                      }}
                      className="absolute top-2.5 right-2.5 rounded-lg bg-black/70 p-1.5 text-white hover:text-amber-400 transition-colors shadow-xs z-10"
                      title={video.isFavorite ? 'Quitar de favoritos' : 'Marcar favorito'}
                    >
                      <Star className={`h-4 w-4 ${video.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                    </button>
                    {(getResolvedHistoryDuration(video) || localDurations[video.videoId]?.duration) && (
                      <span className="absolute bottom-2.5 right-2.5 rounded-md bg-black/80 px-2 py-0.5 font-mono text-[10px] text-white tabular-nums">
                        {getResolvedHistoryDuration(video) || localDurations[video.videoId]?.duration}
                      </span>
                    )}
                  </div>

                  <div className="p-4 flex flex-col flex-1 justify-between gap-3">
                    <div className="space-y-1">
                      <h4
                        onClick={() => handleOpenWatch(video)}
                        className="text-xs font-bold text-[#0F0F0F] dark:text-slate-100 line-clamp-2 leading-snug font-heading cursor-pointer hover:text-[#0F0F0F] dark:hover:text-rose-400 transition-colors"
                        title={video.title}
                      >
                        {video.title}
                      </h4>
                      <p className="text-[11px] text-[#606060] dark:text-slate-400">{video.channelTitle}</p>
                      {(video.watchedAt || video.createdAt) && (
                        <p className="text-[10px] font-mono text-[#606060]/80 dark:text-slate-500 tabular-nums">
                          Visto:{' '}
                          {new Date(video.watchedAt || video.createdAt).toLocaleString('es-ES', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-slate-800/80">
                      <button
                        onClick={() => handleOpenWatch(video)}
                        className="flex items-center gap-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-rose-400 hover:underline transition-colors cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Reproducir video</span>
                      </button>

                      <button
                        onClick={() => onDeleteVideo(video.videoId, video.historyEntryId)}
                        className="text-[#606060] hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 transition-colors p-1 cursor-pointer"
                        title="Eliminar del historial"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-[#606060] dark:text-slate-500 rounded-2xl border border-dashed border-neutral-200 dark:border-slate-800/80 bg-[#FAFAFA] dark:bg-transparent">
              No hay videos guardados que coincidan con el filtro actual.
            </div>
          )}
        </div>
      )}

      {/* Listado de Borradores IA */}
      {(filterType === 'all' || filterType === 'ai') && (
        <div className="space-y-3 pt-4">
          <div className="flex items-center justify-between text-xs font-bold text-[#0F0F0F] dark:text-slate-300 font-heading">
            <span>Contenido Generado con IA ({filteredDrafts.length})</span>
          </div>

          {filteredDrafts.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredDrafts.map((draft) => (
                <div
                  key={draft.id}
                  className="rounded-2xl border border-neutral-200/90 bg-white p-4.5 space-y-3.5 shadow-xs transition-all dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-[#0F0F0F] dark:text-rose-400 font-bold uppercase tracking-wider font-heading">
                        <Sparkles className="h-3 w-3" />
                        <span>{draft.type.replace('_', ' ')}</span>
                      </div>
                      <h4 className="text-xs font-bold text-[#0F0F0F] dark:text-slate-100 font-heading">{draft.title}</h4>
                      <p className="text-[10px] text-[#606060] dark:text-slate-500">Video: {draft.videoTitle}</p>
                    </div>

                    {draft.id && (
                      <button
                        onClick={() => onDeleteDraft(draft.id!)}
                        className="text-[#606060] hover:text-rose-600 dark:text-slate-500 dark:hover:text-rose-400 transition-colors p-1"
                        title="Eliminar borrador"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="rounded-xl bg-[#F8F8F8] dark:bg-slate-950 p-3.5 font-mono text-[11px] text-[#0F0F0F] dark:text-slate-300 line-clamp-4 leading-relaxed border border-neutral-200/60 dark:border-slate-800/60">
                    {draft.content}
                  </div>

                  <div className="flex items-center justify-between pt-1 text-[10px] text-[#606060] dark:text-slate-500">
                    <span className="font-mono tabular-nums">
                      {new Date(draft.createdAt).toLocaleString('es-ES')}
                    </span>
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(draft.content);
                      }}
                      className="text-[#065FD4] hover:underline font-semibold dark:text-slate-400 dark:hover:text-white transition-colors"
                    >
                      Copiar texto
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-[#606060] dark:text-slate-500 rounded-2xl border border-dashed border-neutral-200 dark:border-slate-800/80 bg-[#FAFAFA] dark:bg-transparent">
              No hay borradores de IA guardados. Ve a la pestaña &quot;Repurposing IA&quot; para crear uno.
            </div>
          )}
        </div>
      )}

      {/* Diálogo de confirmación para eliminar únicamente el historial */}
      {showClearConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl space-y-4 dark:border-slate-800 dark:bg-slate-950">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-6 w-6 shrink-0" />
              <h3 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                ¿Eliminar todo el historial de videos?
              </h3>
            </div>
            <p className="text-xs text-[#606060] dark:text-slate-300 leading-relaxed">
              Esta acción borrará únicamente los videos registrados en tu historial. Tus videos y canales en <strong>Favoritos</strong>, tus <strong>Listas de Reproducción</strong>, borradores de IA y configuraciones permanecerán intactos.
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isClearingHistory}
                onClick={() => setShowClearConfirm(false)}
                className="rounded-xl border border-neutral-200 bg-[#FAFAFA] px-4 py-2 text-xs font-semibold text-[#0F0F0F] hover:bg-neutral-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isClearingHistory}
                onClick={async () => {
                  setIsClearingHistory(true);
                  try {
                    await onClearHistory();
                    setShowClearConfirm(false);
                  } finally {
                    setIsClearingHistory(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors shadow-2xs cursor-pointer disabled:opacity-50"
              >
                {isClearingHistory ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Eliminando...</span>
                  </>
                ) : (
                  <span>Sí, eliminar historial</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
