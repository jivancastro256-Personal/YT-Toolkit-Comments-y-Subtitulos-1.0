'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ListMusic,
  Plus,
  Play,
  Trash2,
  Clock,
  ArrowLeft,
  SkipForward,
  SkipBack,
  Shuffle,
  Repeat,
  ExternalLink,
  Search,
  Check,
  AlertCircle,
  X,
  Music2,
  Video,
  ListPlus,
  Layers,
  Loader2,
  ArrowUp,
  ArrowDown,
  GripVertical,
} from 'lucide-react';
import {
  UserPlaylist,
  PlaylistItem,
  YouTubeSearchResultItem,
  WatchPlaylistContext,
} from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import { extractVideoId } from '@/lib/youtube';

interface PlaylistsTabProps {
  onOpenVideoWatch?: (
    video: YouTubeSearchResultItem,
    playlistContext?: WatchPlaylistContext
  ) => void;
  onNavigateToSearch: () => void;
  initialPlaylistId?: string | null;
  onActivePlaylistChange?: (playlistId: string | null) => void;
  resetSignal?: number;
}

const PLAYLIST_COLORS = [
  { id: '#0F0F0F', label: 'Negro YouTube', bg: 'bg-[#0F0F0F]' },
  { id: '#CC0000', label: 'Rojo YouTube', bg: 'bg-[#CC0000]' },
  { id: '#606060', label: 'Gris Estudio', bg: 'bg-[#606060]' },
  { id: '#059669', label: 'Esmeralda', bg: 'bg-emerald-600' },
  { id: '#D97706', label: 'Ámbar Dorado', bg: 'bg-amber-600' },
];

function resolvePlaylistBannerColor(color?: string): string {
  const cleaned = typeof color === 'string' ? color.trim().toUpperCase() : '';
  if (!cleaned || cleaned === '#2848F0' || cleaned === '#0284C7') {
    return '#0F0F0F';
  }
  return color!.trim();
}

function playlistItemToWatchVideo(item: PlaylistItem): YouTubeSearchResultItem {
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

export function PlaylistsTab({
  onOpenVideoWatch,
  onNavigateToSearch,
  initialPlaylistId = null,
  onActivePlaylistChange,
  resetSignal,
}: PlaylistsTabProps) {
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(initialPlaylistId);
  const [currentPlayingIndex, setCurrentPlayingIndex] = useState(0);
  const [isAutoPlayNext, setIsAutoPlayNext] = useState(true);
  const [isShuffle, setIsShuffle] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [isReordering, setIsReordering] = useState(false);

  // Modales
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [newPlaylistColor, setNewPlaylistColor] = useState(PLAYLIST_COLORS[0].id);

  const [playlistToDelete, setPlaylistToDelete] = useState<{ id: string; name: string } | null>(null);

  const [isAddVideoModalOpen, setIsAddVideoModalOpen] = useState(false);
  const [addVideoInput, setAddVideoInput] = useState('');
  const [addVideoError, setAddVideoError] = useState<string | null>(null);
  const [isAddingVideo, setIsAddingVideo] = useState(false);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [prevResetSignal, setPrevResetSignal] = useState(resetSignal);
  if (resetSignal !== prevResetSignal) {
    setPrevResetSignal(resetSignal);
    if (activePlaylistId !== null) {
      setActivePlaylistId(null);
    }
    setIsCreateModalOpen(false);
    setIsAddVideoModalOpen(false);
    setPlaylistToDelete(null);
  }

  const repository = getContentRepository();

  const loadPlaylists = useCallback(async () => {
    try {
      const list = await repository.getAllPlaylists();
      setPlaylists(list);
      setErrorMessage(null);
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Error al cargar las listas de reproducción.');
    }
  }, [repository]);

  useEffect(() => {
    let isMounted = true;
    void (async () => {
      try {
        const list = await repository.getAllPlaylists();
        if (isMounted) {
          setPlaylists(list);
          setErrorMessage(null);
          setIsLoading(false);
        }
      } catch (err: unknown) {
        if (isMounted) {
          setErrorMessage((err as Error).message || 'Error al cargar las listas de reproducción.');
          setIsLoading(false);
        }
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [repository]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;

    try {
      const pl = await repository.createPlaylist(
        newPlaylistName.trim(),
        newPlaylistDesc.trim(),
        newPlaylistColor
      );
      setNewPlaylistName('');
      setNewPlaylistDesc('');
      setIsCreateModalOpen(false);
      await loadPlaylists();
      showToast(`¡Lista "${pl.name}" creada con éxito!`);
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Error al crear la lista en Supabase.');
    }
  };

  const handleDeletePlaylist = (id: string, name: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setPlaylistToDelete({ id, name });
  };

  const selectActivePlaylist = (id: string | null) => {
    setActivePlaylistId(id);
    onActivePlaylistChange?.(id);
  };

  const confirmDeletePlaylist = async () => {
    if (!playlistToDelete) return;
    const { id, name } = playlistToDelete;
    try {
      await repository.deletePlaylist(id);
      if (activePlaylistId === id) selectActivePlaylist(null);
      await loadPlaylists();
      setPlaylistToDelete(null);
      showToast(`Lista "${name}" eliminada`);
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Error al eliminar la lista.');
      setPlaylistToDelete(null);
    }
  };

  const handleAddVideoToActive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addVideoInput.trim() || !activePlaylistId) return;

    setIsAddingVideo(true);
    setAddVideoError(null);

    try {
      const id = extractVideoId(addVideoInput.trim()) || addVideoInput.trim();
      if (!/^[a-zA-Z0-9_-]{11}$/.test(id)) {
        throw new Error('ID o enlace de video de YouTube no válido.');
      }

      // Obtener metadatos básicos
      let metaData: Record<string, any> = {};
      try {
        const res = await fetch(`/api/youtube/metadata?videoId=${id}`);
        if (res.ok) {
          metaData = await res.json();
        }
      } catch {
        // Usar valores por defecto si falla metadata
      }

      const item: PlaylistItem = {
        id,
        title: metaData.title || `Video (${id})`,
        channelTitle: metaData.channelTitle || 'YouTube',
        thumbnailUrl:
          metaData.thumbnails?.hq?.url || `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        durationText: metaData.duration || '04:00',
        durationSeconds: metaData.durationSeconds || 240,
        addedAt: Date.now(),
      };

      await repository.addVideoToPlaylist(activePlaylistId, item);
      await loadPlaylists();
      setAddVideoInput('');
      setIsAddVideoModalOpen(false);
      showToast(`¡Video añadido a la lista!`);
    } catch (err: unknown) {
      setAddVideoError((err as Error).message || 'Error al añadir video');
    } finally {
      setIsAddingVideo(false);
    }
  };

  const handleRemoveItem = async (playlistId: string, videoId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const currentLen = activePlaylist?.items.length || 0;
      await repository.removeVideoFromPlaylist(playlistId, videoId);
      setCurrentPlayingIndex((prev) => Math.max(0, Math.min(prev, Math.max(0, currentLen - 2))));
      await loadPlaylists();
      showToast('Video retirado de la lista');
    } catch (err: unknown) {
      setErrorMessage((err as Error).message || 'Error al retirar el video de la lista.');
    }
  };

  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) || null;
  const currentVideo = activePlaylist?.items[currentPlayingIndex] || null;

  const handlePlayItemInWatch = (
    index: number,
    options?: { shuffleOverride?: boolean; autoplayOverride?: boolean }
  ) => {
    if (!activePlaylist || activePlaylist.items.length === 0) return;
    const safeIdx = Math.max(0, Math.min(index, activePlaylist.items.length - 1));
    setCurrentPlayingIndex(safeIdx);
    const targetItem = activePlaylist.items[safeIdx];
    if (!targetItem) return;

    if (onOpenVideoWatch) {
      onOpenVideoWatch(playlistItemToWatchVideo(targetItem), {
        playlist: activePlaylist,
        initialIndex: safeIdx,
        shuffle: options?.shuffleOverride ?? isShuffle,
        autoplayNext: options?.autoplayOverride ?? isAutoPlayNext,
      });
    }
  };

  const handlePlayAll = (forceShuffle?: boolean) => {
    if (!activePlaylist || activePlaylist.items.length === 0) return;
    const useShuffle = forceShuffle ?? isShuffle;
    if (typeof forceShuffle === 'boolean') {
      setIsShuffle(forceShuffle);
    }
    const startIdx =
      useShuffle && activePlaylist.items.length > 1
        ? Math.floor(Math.random() * activePlaylist.items.length)
        : 0;
    handlePlayItemInWatch(startIdx, {
      shuffleOverride: useShuffle,
      autoplayOverride: isAutoPlayNext,
    });
  };

  const handleMovePlaylistItem = async (fromIndex: number, toIndex: number) => {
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

    // Ajustar índice seleccionado si sigue abierto en vista
    setCurrentPlayingIndex((prev) => {
      if (prev === fromIndex) return toIndex;
      if (fromIndex < prev && toIndex >= prev) return prev - 1;
      if (fromIndex > prev && toIndex <= prev) return prev + 1;
      return prev;
    });

    // Actualización optimista local
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === activePlaylist.id
          ? { ...pl, items: nextItems, updatedAt: Date.now() }
          : pl
      )
    );

    setIsReordering(true);
    try {
      await repository.reorderPlaylistItems(activePlaylist.id, nextItems);
    } catch (err: unknown) {
      // Revertir si falla el guardado en Supabase
      setPlaylists((prev) =>
        prev.map((pl) =>
          pl.id === activePlaylist.id ? { ...pl, items: previousItems } : pl
        )
      );
      setErrorMessage((err as Error).message || 'No se pudo guardar el nuevo orden en Supabase.');
    } finally {
      setIsReordering(false);
    }
  };

  // Control de reproducción siguiente / previa (respaldo si no hay onOpenVideoWatch)
  const handleNextVideo = () => {
    if (!activePlaylist || activePlaylist.items.length === 0) return;
    if (isShuffle && activePlaylist.items.length > 1) {
      let nextIdx = Math.floor(Math.random() * activePlaylist.items.length);
      if (nextIdx === currentPlayingIndex) {
        nextIdx = (nextIdx + 1) % activePlaylist.items.length;
      }
      setCurrentPlayingIndex(nextIdx);
    } else {
      setCurrentPlayingIndex((prev) => (prev + 1) % activePlaylist.items.length);
    }
  };

  const handlePrevVideo = () => {
    if (!activePlaylist || activePlaylist.items.length === 0) return;
    setCurrentPlayingIndex((prev) =>
      prev === 0 ? activePlaylist.items.length - 1 : prev - 1
    );
  };

  // Calcular duración total de la lista
  const formatTotalDuration = (items: PlaylistItem[]) => {
    const totalSec = items.reduce((acc, curr) => acc + (curr.durationSeconds || 240), 0);
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    if (hours > 0) return `${hours} h ${minutes} min`;
    return `${minutes} min`;
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Toast de confirmación */}
      {toastMessage && (
        <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 animate-in fade-in duration-200 shadow-xs">
          <Check className="h-4 w-4 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-3 rounded-2xl bg-rose-50 dark:bg-[#2A1517] border border-rose-200 dark:border-[#FF8983]/30 text-xs font-semibold text-rose-700 dark:text-[#FF8983] flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </span>
          <button type="button" onClick={() => setErrorMessage(null)} className="cursor-pointer">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* VISTA 1: Lista detallada de una Playlist abierta */}
      {activePlaylist ? (
        <div className="space-y-6">
          {/* Navegación y Encabezado de la Playlist */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <button
              onClick={() => selectActivePlaylist(null)}
              className="inline-flex items-center gap-2 rounded-full border border-neutral-200 bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-4 py-2 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs transition-all cursor-pointer self-start"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Volver a todas las listas</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDeletePlaylist(activePlaylist.id, activePlaylist.name)}
                className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-white hover:bg-rose-50 dark:border-[#FF8983]/30 dark:bg-[#2A1517] dark:hover:bg-[#3A1B1E] text-rose-600 dark:text-[#FF8983] px-3.5 py-2 text-xs font-bold transition-colors shadow-2xs cursor-pointer"
                title="Eliminar esta lista"
              >
                <Trash2 className="h-4 w-4" />
                <span className="hidden sm:inline">Eliminar lista</span>
              </button>

              <button
                type="button"
                onClick={() => setIsAddVideoModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-4 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Añadir Video a esta lista</span>
              </button>
            </div>
          </div>

          {/* Banner de la lista activa */}
          <div className="rounded-3xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="flex items-center gap-4">
              <div
                className="flex h-16 w-16 items-center justify-center rounded-2xl text-white shadow-md shrink-0"
                style={{ backgroundColor: resolvePlaylistBannerColor(activePlaylist.color) }}
              >
                <ListMusic className="h-8 w-8" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  {activePlaylist.name}
                </h2>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  {activePlaylist.description || 'Lista de reproducción con reproducción continua'}
                </p>
                <div className="flex items-center gap-3 text-xs font-mono text-[#606060] dark:text-[#AAAAAA] pt-1">
                  <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                    {activePlaylist.items.length} {activePlaylist.items.length === 1 ? 'video' : 'videos'}
                  </span>
                  <span>·</span>
                  <span className="flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    <span>Duración total: {formatTotalDuration(activePlaylist.items)}</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Controles globales de reproducción continua y acceso al reproductor */}
            {activePlaylist.items.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {onOpenVideoWatch && (
                  <button
                    type="button"
                    onClick={() => handlePlayAll()}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white text-xs font-bold shadow-xs transition-all cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>Reproducir lista</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setIsShuffle(!isShuffle)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                    isShuffle
                      ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1]'
                      : 'bg-[#F2F2F2] text-[#606060] border-transparent hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] dark:hover:text-[#F1F1F1]'
                  }`}
                  title="Modo aleatorio"
                >
                  <Shuffle className="h-3.5 w-3.5" />
                  <span>Aleatorio: {isShuffle ? 'Activado' : 'Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAutoPlayNext(!isAutoPlayNext)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold border transition-all cursor-pointer ${
                    isAutoPlayNext
                      ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1]'
                      : 'bg-[#F2F2F2] text-[#606060] border-transparent hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] dark:hover:text-[#F1F1F1]'
                  }`}
                  title="Reproducir automáticamente el siguiente video al terminar"
                >
                  <Repeat className="h-3.5 w-3.5" />
                  <span>Continuo: {isAutoPlayNext ? 'Activado' : 'Manual'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Estado vacío si no hay videos o reproductor fallback si no hay onOpenVideoWatch */}
          {activePlaylist.items.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-12 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                <Music2 className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Esta lista de reproducción está vacía
                </h3>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
                  Añade videos o canciones pegando su enlace de YouTube o buscando desde el buscador general.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddVideoModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-4.5 py-2.5 text-xs font-bold shadow-xs cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Añadir primer video</span>
              </button>
            </div>
          ) : !onOpenVideoWatch && currentVideo ? (
            <div className="space-y-4 rounded-3xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-5 sm:p-6 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-neutral-100 dark:border-white/10">
                <div className="space-y-0.5 min-w-0">
                  <span className="text-[10px] font-bold tracking-wider text-[#0F0F0F] dark:text-[#3EA6FF] uppercase block font-mono">
                    Reproduciendo {currentPlayingIndex + 1} de {activePlaylist.items.length}
                  </span>
                  <h3 className="text-sm sm:text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] truncate font-heading">
                    {currentVideo.title}
                  </h3>
                  <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                    {currentVideo.channelTitle}
                  </span>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handlePrevVideo}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-50 dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                    title="Video anterior"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                    <span>Anterior</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleNextVideo}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] dark:text-[#0F0F0F] text-xs font-bold transition-colors cursor-pointer"
                    title="Siguiente video"
                  >
                    <span>Siguiente</span>
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="relative aspect-video w-full rounded-2xl overflow-hidden bg-black shadow-md border border-neutral-200 dark:border-white/10">
                <iframe
                  key={currentVideo.id}
                  src={`https://www.youtube.com/embed/${currentVideo.id}?autoplay=1&enablejsapi=1&rel=0`}
                  title={currentVideo.title}
                  className="absolute inset-0 h-full w-full"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                />
              </div>
            </div>
          ) : null}

          {/* LISTA DE VIDEOS DE LA PLAYLIST (Reordenables con flechas o arrastrar y soltar) */}
          {activePlaylist.items.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h4 className="text-xs font-bold tracking-wider text-[#606060] dark:text-[#AAAAAA] uppercase font-mono">
                  Pistas y Videos en la Lista ({activePlaylist.items.length})
                </h4>
                <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA] flex items-center gap-1.5">
                  {isReordering && <Loader2 className="h-3 w-3 animate-spin" />}
                  <span>Haz clic en un video para reproducir · Arrastra o usa ↑ ↓ para reordenar</span>
                </span>
              </div>

              <div className="space-y-2">
                {activePlaylist.items.map((item, index) => {
                  const isCurrent = !onOpenVideoWatch && index === currentPlayingIndex;
                  const isDragging = draggedIndex === index;
                  const isDropTarget = dragOverIndex === index && draggedIndex !== null && draggedIndex !== index;

                  return (
                    <div
                      key={`${item.id}-${index}`}
                      draggable
                      onDragStart={(e) => {
                        setDraggedIndex(index);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', String(index));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverIndex !== index) {
                          setDragOverIndex(index);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverIndex === index) {
                          setDragOverIndex(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from = draggedIndex ?? Number(e.dataTransfer.getData('text/plain'));
                        setDraggedIndex(null);
                        setDragOverIndex(null);
                        if (!Number.isNaN(from)) {
                          void handleMovePlaylistItem(from, index);
                        }
                      }}
                      onDragEnd={() => {
                        setDraggedIndex(null);
                        setDragOverIndex(null);
                      }}
                      onClick={() => handlePlayItemInWatch(index)}
                      className={`group flex items-center justify-between gap-3 p-3 rounded-2xl border transition-all cursor-pointer select-none ${
                        isDragging
                          ? 'opacity-50 border-dashed border-[#0F0F0F] dark:border-white/40'
                          : isDropTarget
                          ? 'border-[#0F0F0F] ring-2 ring-[#0F0F0F]/20 bg-[#F8F8F8] dark:border-[#3EA6FF] dark:ring-[#3EA6FF]/25 dark:bg-[#272727]'
                          : isCurrent
                          ? 'border-[#0F0F0F] bg-[#F8F8F8] dark:border-white/25 dark:bg-[#272727] shadow-xs'
                          : 'border-neutral-200/90 bg-white hover:bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] dark:hover:bg-[#272727]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                        {/* Handle para arrastrar */}
                        <span
                          title="Arrastrar para reordenar"
                          onClick={(e) => e.stopPropagation()}
                          className="text-neutral-400 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] cursor-grab active:cursor-grabbing shrink-0"
                        >
                          <GripVertical className="h-4 w-4" />
                        </span>

                        {/* Número o Indicador de reproducción */}
                        <div className="flex h-7 w-7 items-center justify-center rounded-xl font-mono text-xs font-bold shrink-0">
                          {isCurrent ? (
                            <Play className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1] fill-current animate-pulse" />
                          ) : (
                            <span className="text-[#606060] dark:text-[#AAAAAA]">{index + 1}</span>
                          )}
                        </div>

                        {/* Miniatura */}
                        <div className="relative h-12 w-20 rounded-lg overflow-hidden bg-neutral-900 shrink-0">
                          <img
                            src={
                              item.thumbnailUrl ||
                              `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg`
                            }
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute inset-0 bg-black/0 group-hover:bg-black/30 flex items-center justify-center transition-colors">
                            <Play className="h-4 w-4 text-white opacity-0 group-hover:opacity-100 fill-current transition-opacity" />
                          </span>
                        </div>

                        {/* Info */}
                        <div className="min-w-0 space-y-0.5">
                          <h5
                            className={`text-xs font-bold truncate leading-tight ${
                              isCurrent
                                ? 'text-[#0F0F0F] dark:text-[#3EA6FF]'
                                : 'text-[#0F0F0F] dark:text-[#F1F1F1] group-hover:text-[#0F0F0F] dark:group-hover:text-white'
                            }`}
                            title={item.title}
                          >
                            {item.title}
                          </h5>
                          <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                            {item.channelTitle}
                          </p>
                        </div>
                      </div>

                      {/* Duración, Flechas Subir/Bajar y Botón eliminar */}
                      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                        <span className="hidden sm:inline text-xs font-mono text-[#606060] dark:text-[#AAAAAA] mr-1">
                          {item.durationText || '04:00'}
                        </span>

                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMovePlaylistItem(index, index - 1);
                            }}
                            className="p-1.5 rounded-lg border border-neutral-200/80 bg-white text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 disabled:opacity-30 disabled:pointer-events-none dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
                            title="Subir en la lista"
                            aria-label="Subir en la lista"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            disabled={index === activePlaylist.items.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMovePlaylistItem(index, index + 1);
                            }}
                            className="p-1.5 rounded-lg border border-neutral-200/80 bg-white text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 disabled:opacity-30 disabled:pointer-events-none dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
                            title="Bajar en la lista"
                            aria-label="Bajar en la lista"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => handleRemoveItem(activePlaylist.id, item.id, e)}
                          className="p-1.5 rounded-lg text-[#606060] hover:text-rose-600 hover:bg-rose-50 dark:text-[#AAAAAA] dark:hover:text-[#FF8983] dark:hover:bg-[#2A1517] transition-colors cursor-pointer"
                          title="Eliminar de la lista"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* VISTA 2: Cuadrícula con todas las Listas de Reproducción creadas */
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-6 shadow-xs">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                  <ListMusic className="h-4 w-4" />
                </div>
                <h2 className="text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Listas de Reproducción Continuas
                </h2>
              </div>
              <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                Organiza tus videos y música en playlists personalizadas con reproducción continua automática uno tras otro.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setIsCreateModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-4.5 py-2.5 text-xs font-bold shadow-xs transition-all cursor-pointer self-start sm:self-auto"
            >
              <Plus className="h-4 w-4" />
              <span>Crear Nueva Lista</span>
            </button>
          </div>

          {/* Cuadrícula de Playlists */}
          {isLoading ? (
            <div className="rounded-3xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-14 text-center space-y-3">
              <Loader2 className="h-7 w-7 animate-spin mx-auto text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <p className="text-xs font-medium text-[#606060] dark:text-[#AAAAAA]">
                Cargando listas de reproducción desde Supabase...
              </p>
            </div>
          ) : playlists.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-12 text-center space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                <ListMusic className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  No tienes listas de reproducción todavía
                </h3>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
                  Crea tu primera lista para organizar tus videos y reproducirlos de forma continua.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2.5 text-xs font-bold shadow-xs cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Crear Primera Lista</span>
              </button>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {playlists.map((playlist) => {
              const videoCount = playlist.items.length;
              const firstThumb = playlist.items[0]?.thumbnailUrl;

              return (
                <div
                  key={playlist.id}
                  onClick={() => {
                    selectActivePlaylist(playlist.id);
                    setCurrentPlayingIndex(0);
                  }}
                  className="group flex flex-col justify-between rounded-3xl border border-neutral-200/90 bg-white overflow-hidden shadow-xs hover:shadow-md transition-all hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20 cursor-pointer"
                >
                  {/* Cabecera / Portada */}
                  <div
                    className="relative h-32 w-full p-4 flex flex-col justify-between text-white overflow-hidden"
                    style={{ backgroundColor: resolvePlaylistBannerColor(playlist.color) }}
                  >
                    {firstThumb && (
                      <img
                        src={firstThumb}
                        alt={playlist.name}
                        referrerPolicy="no-referrer"
                        className="absolute inset-0 h-full w-full object-cover opacity-35 group-hover:scale-105 transition-transform duration-500"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-black/35 pointer-events-none" />

                    <div className="flex items-center justify-between relative z-10">
                      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-black/40 backdrop-blur-xs">
                        <ListMusic className="h-4 w-4" />
                      </span>

                      <button
                        type="button"
                        onClick={(e) => handleDeletePlaylist(playlist.id, playlist.name, e)}
                        className="p-1.5 rounded-lg bg-black/30 hover:bg-black/60 text-white/85 hover:text-white transition-colors cursor-pointer"
                        title="Eliminar lista"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="relative z-10 flex items-center justify-between">
                      <span className="text-[11px] font-mono font-bold bg-black/50 px-2 py-0.5 rounded-md backdrop-blur-xs">
                        {videoCount} {videoCount === 1 ? 'canción/video' : 'canciones/videos'}
                      </span>
                    </div>
                  </div>

                  {/* Contenido */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div className="space-y-1">
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading group-hover:text-[#0F0F0F] dark:group-hover:text-white transition-colors">
                        {playlist.name}
                      </h3>
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA] line-clamp-2">
                        {playlist.description || 'Sin descripción'}
                      </p>
                    </div>

                    <div className="pt-2 border-t border-neutral-100 dark:border-white/10 flex items-center justify-between text-xs text-[#0F0F0F] dark:text-[#3EA6FF] font-bold">
                      <span className="flex items-center gap-1.5">
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>Abrir y reproducir</span>
                      </span>
                      <span className="group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </div>
      )}

      {/* MODAL: Crear Nueva Lista de Reproducción */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-[#212121] border border-neutral-200 dark:border-white/15 shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100 dark:border-white/10">
              <div className="flex items-center gap-2">
                <ListPlus className="h-5 w-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Crear Lista de Reproducción
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreatePlaylist} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Nombre de la lista
                </label>
                <input
                  type="text"
                  required
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="ej. Mis Canciones Favoritas, Mix de Rock, Tutoriales..."
                  className="w-full rounded-xl border border-[#CCCCCC] bg-white py-2.5 px-3 text-xs text-[#0F0F0F] placeholder-[#606060]/70 focus:border-[#1C62B9] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9] shadow-2xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Descripción (Opcional)
                </label>
                <textarea
                  rows={2}
                  value={newPlaylistDesc}
                  onChange={(e) => setNewPlaylistDesc(e.target.value)}
                  placeholder="Descripción de la lista de canciones o videos..."
                  className="w-full rounded-xl border border-[#CCCCCC] bg-white py-2 px-3 text-xs text-[#0F0F0F] placeholder-[#606060]/70 focus:border-[#1C62B9] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9] shadow-2xs"
                />
              </div>

              <div className="space-y-1.5">
                <label className="font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Color distintivo
                </label>
                <div className="flex items-center gap-2">
                  {PLAYLIST_COLORS.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => setNewPlaylistColor(col.id)}
                      className={`h-7 w-7 rounded-full transition-transform cursor-pointer flex items-center justify-center ${
                        col.bg
                      } ${newPlaylistColor === col.id ? 'ring-2 ring-offset-2 ring-[#0F0F0F] dark:ring-white scale-110' : ''}`}
                    >
                      {newPlaylistColor === col.id && <Check className="h-3.5 w-3.5 text-white" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-full border border-neutral-200 bg-white hover:bg-[#F2F2F2] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!newPlaylistName.trim()}
                  className="px-5 py-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  Crear Lista
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Añadir Video a la Lista Activa */}
      {isAddVideoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-md rounded-3xl bg-white dark:bg-[#212121] border border-neutral-200 dark:border-white/15 shadow-2xl p-6 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100 dark:border-white/10">
              <div className="flex items-center gap-2">
                <Plus className="h-5 w-5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Añadir Video a {activePlaylist?.name || 'la lista'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddVideoModalOpen(false)}
                className="text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddVideoToActive} className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <label className="font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Enlace de YouTube o ID del video
                </label>
                <input
                  type="text"
                  required
                  value={addVideoInput}
                  onChange={(e) => setAddVideoInput(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... o ID"
                  className="w-full rounded-xl border border-[#CCCCCC] bg-white py-2.5 px-3 text-xs text-[#0F0F0F] placeholder-[#606060]/70 focus:border-[#1C62B9] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9] shadow-2xs"
                />
              </div>

              {addVideoError && (
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-[#2A1517] border border-rose-200 dark:border-[#FF8983]/30 text-[11px] text-rose-700 dark:text-[#FF8983] flex items-center gap-1.5 font-medium">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{addVideoError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setIsAddVideoModalOpen(false)}
                  className="px-4 py-2 rounded-full border border-neutral-200 bg-white hover:bg-[#F2F2F2] dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={!addVideoInput.trim() || isAddingVideo}
                  className="px-5 py-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white font-bold cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                >
                  {isAddingVideo ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Añadiendo...</span>
                    </>
                  ) : (
                    <span>Añadir Video</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: Confirmar Eliminación de Lista */}
      {playlistToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="relative w-full max-w-sm rounded-3xl bg-white dark:bg-[#212121] border border-neutral-200 dark:border-white/15 shadow-2xl p-6 space-y-4">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-[#2A1517] dark:text-[#FF8983] shrink-0">
                <Trash2 className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  ¿Eliminar lista?
                </h3>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Esta acción no se puede deshacer.
                </p>
              </div>
            </div>

            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
              ¿Deseas eliminar permanentemente la lista de reproducción <strong className="text-[#0F0F0F] dark:text-[#F1F1F1]">&quot;{playlistToDelete.name}&quot;</strong>?
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setPlaylistToDelete(null)}
                className="px-4 py-2 rounded-xl border border-neutral-200 dark:border-white/10 dark:bg-[#272727] text-xs font-semibold text-[#606060] hover:bg-neutral-100 dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDeletePlaylist}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
              >
                Sí, eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
