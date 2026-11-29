'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Star,
  Users,
  Video,
  Play,
  Layers,
  Music2,
  Trash2,
  ExternalLink,
  Search,
  Sparkles,
  Calendar,
  Eye,
  Clock,
  ArrowRight,
  Flame,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { FavoriteChannel, YouTubeVideoMetadata, YouTubeSearchResultItem } from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import { formatDuration } from '@/lib/youtube';

interface FavoritesTabProps {
  onOpenChannel: (channelQuery: string) => void;
  onOpenVideoWatch: (video: YouTubeSearchResultItem) => void;
  onInspectVideo?: (videoId: string) => void;
  onDownloadAudioVideo: (videoId: string) => void;
  onNavigateToSearch: () => void;
  onFavoriteChanged?: () => void;
  apiKey?: string;
}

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

  return (
    <div className="space-y-6">
      {/* 1. Header con Pestañas Sub-Filtros: Canales Favoritos / Videos Favoritos */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-6 shadow-xs">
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
              onClick={() => setSubTab('videos')}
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
              onClick={() => setSubTab('channels')}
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
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {channels.map((ch) => (
                    <div
                      key={ch.channelId}
                      onClick={() => onOpenChannel(ch.channelId || ch.handle || ch.title)}
                      className="group relative flex flex-col justify-between rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20 cursor-pointer overflow-hidden"
                    >
                      <div className="space-y-4">
                        {/* Fila Avatar y Botón Eliminar */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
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
                        onClick={(e) => handleRemoveChannel(ch.channelId, e)}
                        className="p-1.5 rounded-lg text-neutral-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-[#2A1517] dark:hover:text-[#FF8983] transition-colors cursor-pointer"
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
                  </div>

                  <div className="pt-4 mt-2 border-t border-neutral-100 dark:border-white/10 flex items-center justify-between text-xs font-bold text-[#065FD4] dark:text-[#3EA6FF]">
                    <span>Ver canal y todos sus videos</span>
                    <ArrowRight className="h-3.5 w-3.5 group-hover:translate-x-1 transition-transform" />
                  </div>
                </div>
              ))}
            </div>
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
                  Busca cualquier creador por su usuario (@handle) o URL y pulsa <strong>&quot;Agregar a Favoritos&quot;</strong> para fijarlo aquí.
                </p>
              </div>
              <button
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
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {favoriteVideos.map((vid) => (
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

                      {getResolvedDurationLabel(vid) && (
                        <div className="absolute bottom-2 right-2">
                          <span className="rounded-md bg-black/85 px-2 py-0.5 text-[11px] font-mono font-bold text-white backdrop-blur-xs">
                            {getResolvedDurationLabel(vid)}
                          </span>
                        </div>
                      )}

                      <button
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
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA] font-medium truncate">
                        {vid.channelTitle}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 pt-0 grid grid-cols-2 gap-1.5">
                    <button
                      onClick={() => handleOpenWatch(vid)}
                      className="flex items-center justify-center gap-1.5 rounded-full border border-transparent bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] py-2 px-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] fill-current" />
                      <span>Ver Video</span>
                    </button>

                    <button
                      onClick={() => onDownloadAudioVideo(vid.videoId)}
                      className="flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] py-2 px-2 text-xs font-bold text-white transition-colors cursor-pointer"
                    >
                      <Music2 className="h-3.5 w-3.5" />
                      <span>Descargar</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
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
