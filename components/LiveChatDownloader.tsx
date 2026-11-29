'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Radio,
  MessageSquare,
  Download,
  Copy,
  Check,
  FileSpreadsheet,
  FileText,
  FileCode,
  Search,
  Filter,
  Clock,
  User,
  Sparkles,
  AlertCircle,
  Loader2,
  Coins,
  ArrowUpDown,
  RefreshCw,
  Play,
  Square,
  HelpCircle,
  ShoppingBag,
  SlidersHorizontal,
  ChevronDown,
  Calendar,
  X,
  Layers,
  ArrowRight,
} from 'lucide-react';
import { YouTubeVideoMetadata, YouTubeLiveCommentItem, VideoLiveChatData } from '@/lib/types';

interface LiveChatDownloaderProps {
  metadata: YouTubeVideoMetadata;
  onOpenSettings?: () => void;
  autoLoad?: boolean;
}

interface TimeBlock {
  id: string;
  label: string;
  shortLabel: string;
  startSec: number;
  endSec: number;
  startMin: number;
  endMin: number;
  count: number;
}

// Helper para parsear la duración del video (ISO 8601 o HH:MM:SS) a segundos
function parseVideoDurationToSeconds(duration?: string, durationSeconds?: number): number {
  if (typeof durationSeconds === 'number' && durationSeconds > 0) {
    return durationSeconds;
  }
  if (!duration) return 0;

  // Formato ISO 8601 (ej. PT2H13M14S)
  const isoMatch = duration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i);
  if (isoMatch && (isoMatch[1] || isoMatch[2] || isoMatch[3])) {
    const h = parseInt(isoMatch[1] || '0', 10);
    const m = parseInt(isoMatch[2] || '0', 10);
    const s = parseInt(isoMatch[3] || '0', 10);
    return h * 3600 + m * 60 + s;
  }

  // Formato estándar HH:MM:SS o MM:SS
  const parts = duration.split(':').map((p) => parseInt(p, 10));
  if (parts.every((p) => !isNaN(p))) {
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
  }

  return 0;
}

export function LiveChatDownloader({
  metadata,
  onOpenSettings: _onOpenSettings,
  autoLoad = false,
}: LiveChatDownloaderProps) {
  // Estado de comentarios acumulados
  const [comments, setComments] = useState<YouTubeLiveCommentItem[]>([]);
  const [nextContinuation, setNextContinuation] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [_hasLiveChat, setHasLiveChat] = useState<boolean>(true);

  // Estados de carga
  const [isLoadingInitial, setIsLoadingInitial] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isStreamingAll, setIsStreamingAll] = useState(false);
  const [streamProgress, setStreamProgress] = useState<{
    loaded: number;
    currentOffset: string;
    batchesCompleted: number;
  }>({ loaded: 0, currentOffset: '00:00', batchesCompleted: 0 });

  const stopStreamRef = useRef(false);

  // Errores y feedback
  const [error, setError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [_isCopyingAll, _setIsCopyingAll] = useState(false);

  // Total de comentarios descargados en el último archivo exportado
  const [lastDownloadedCount, setLastDownloadedCount] = useState<number>(0);

  // Filtros visuales y de búsqueda
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'questions' | 'purchase' | 'superchat'>('all');
  const [selectedBlockId, setSelectedBlockId] = useState<string>('all');
  const [customStartMin, setCustomStartMin] = useState<string>('0');
  const [customEndMin, setCustomEndMin] = useState<string>('20');
  const [isCustomRangeActive, setIsCustomRangeActive] = useState(false);
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [visibleCount, setVisibleCount] = useState<number>(60);

  // Tamaño de bloque solicitado por el usuario: 5k, 7k, 9k, 10k, 20k
  const [batchSize, setBatchSize] = useState<number>(5000);

  // Modal / Panel de Exportación y Descarga
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportScope, setExportScope] = useState<'all' | 'current-block' | 'custom-range'>('all');
  const [exportLimit, setExportLimit] = useState<number | 'all'>('all');
  const [exportType, setExportType] = useState<'all' | 'questions' | 'purchase' | 'superchat'>('all');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Función núcleo para cargar un lote desde el backend
  const fetchBatch = useCallback(
    async (
      continuationToken: string | null = null,
      targetLimit: number = 5000
    ): Promise<VideoLiveChatData | null> => {
      try {
        const q = new URLSearchParams({
          videoId: metadata.videoId,
          max: targetLimit.toString(),
        });
        if (continuationToken) {
          q.set('continuation', continuationToken);
        }

        const res = await fetch(`/api/youtube/live-chat?${q.toString()}`);
        const data: VideoLiveChatData = await res.json();

        if (!res.ok) {
          throw new Error(data.error || 'Error al conectar con la API de YouTube.');
        }

        return data;
      } catch (err: unknown) {
        throw err;
      }
    },
    [metadata.videoId]
  );

  // Carga inicial (primer bloque)
  const handleLoadInitial = useCallback(
    async (limitToUse?: number) => {
      setIsLoadingInitial(true);
      setError(null);
      stopStreamRef.current = false;
      const limit = limitToUse || batchSize;

      try {
        const data = await fetchBatch(null, limit);
        if (!data) return;

        if (!data.hasLiveChat) {
          setHasLiveChat(false);
          setError(data.message || 'Este video no tiene repetición de chat en vivo disponible.');
          setComments([]);
          setNextContinuation(null);
          setHasMore(false);
          return;
        }

        setHasLiveChat(true);
        setComments(data.comments || []);
        setNextContinuation(data.nextContinuation || null);
        setHasMore(Boolean(data.hasMore && data.nextContinuation));

        showToast(`¡${data.totalComments.toLocaleString()} comentarios cargados exitosamente!`);
      } catch (err: unknown) {
        setError((err as Error).message || 'Error al extraer comentarios en vivo.');
      } finally {
        setIsLoadingInitial(false);
      }
    },
    [fetchBatch, batchSize]
  );

  // Cargar siguiente bloque manual (del tamaño de lote configurado: 5k, 7k, 9k, 10k, 20k)
  const handleLoadNextBatch = async () => {
    if (!nextContinuation || isLoadingMore || isStreamingAll) return;
    setIsLoadingMore(true);
    setError(null);

    try {
      const data = await fetchBatch(nextContinuation, batchSize);
      if (!data) return;

      setComments((prev) => {
        const existingIds = new Set(prev.map((c) => c.id));
        const newItems = (data.comments || []).filter((c) => !existingIds.has(c.id));
        return [...prev, ...newItems];
      });

      setNextContinuation(data.nextContinuation || null);
      setHasMore(Boolean(data.hasMore && data.nextContinuation));
      showToast(`+${data.comments.length.toLocaleString()} comentarios añadidos (Total: ${(comments.length + data.comments.length).toLocaleString()})`);
    } catch (err: unknown) {
      setError((err as Error).message || 'Error al cargar siguiente bloque.');
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Cargar TODO el video completo de forma progresiva
  const handleStreamAllComments = async (targetTotal: number = 30000) => {
    if (isStreamingAll) return;
    setIsStreamingAll(true);
    stopStreamRef.current = false;
    setError(null);

    let currentContinuation = nextContinuation;
    let accumulated = [...comments];
    let batches = 0;

    // Si aún no se ha cargado nada, cargar primero el lote inicial
    if (accumulated.length === 0) {
      try {
        const firstData = await fetchBatch(null, batchSize);
        if (!firstData || !firstData.hasLiveChat) {
          setError(firstData?.message || 'No se encontró chat en vivo.');
          setIsStreamingAll(false);
          return;
        }
        accumulated = firstData.comments || [];
        currentContinuation = firstData.nextContinuation || null;
        setComments(accumulated);
        setNextContinuation(currentContinuation);
        setHasMore(Boolean(firstData.hasMore && currentContinuation));
        batches = 1;
        setStreamProgress({
          loaded: accumulated.length,
          currentOffset: firstData.lastTimeOffset || '00:00',
          batchesCompleted: batches,
        });
      } catch (err: unknown) {
        setError((err as Error).message || 'Error al iniciar la extracción.');
        setIsStreamingAll(false);
        return;
      }
    }

    try {
      while (
        currentContinuation &&
        !stopStreamRef.current &&
        accumulated.length < targetTotal
      ) {
        batches++;
        const data = await fetchBatch(currentContinuation, batchSize);
        if (!data || !data.comments || data.comments.length === 0) {
          break;
        }

        const existingIds = new Set(accumulated.map((c) => c.id));
        const fresh = data.comments.filter((c) => !existingIds.has(c.id));
        accumulated = [...accumulated, ...fresh];

        setComments(accumulated);
        currentContinuation = data.nextContinuation || null;
        setNextContinuation(currentContinuation);
        setHasMore(Boolean(data.hasMore && currentContinuation));

        setStreamProgress({
          loaded: accumulated.length,
          currentOffset: data.lastTimeOffset || 'En progreso',
          batchesCompleted: batches,
        });

        // Pausa breve para estabilidad
        await new Promise((r) => setTimeout(r, 150));

        if (!data.hasMore || !currentContinuation) {
          break;
        }
      }

      if (stopStreamRef.current) {
        showToast(`Carga detenida. Total acumulado: ${accumulated.length.toLocaleString()} comentarios.`);
      } else {
        showToast(`¡Extracción completada! Total: ${accumulated.length.toLocaleString()} comentarios.`);
      }
    } catch (err: unknown) {
      setError((err as Error).message || 'Se produjo una pausa en la carga continua.');
    } finally {
      setIsStreamingAll(false);
    }
  };

  const handleStopStreaming = () => {
    stopStreamRef.current = true;
    showToast('Deteniendo descarga continua...');
  };

  // Carga automática inicial si corresponde
  useEffect(() => {
    let active = true;
    if (metadata.videoId && autoLoad && comments.length === 0 && !isLoadingInitial) {
      const timer = setTimeout(() => {
        if (active) {
          void handleLoadInitial();
        }
      }, 0);
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }
  }, [metadata.videoId, autoLoad, comments.length, isLoadingInitial, handleLoadInitial]);

  // Generación completa de bloques de tiempo de 20 minutos (Pre-en vivo, 0-20, 20-40, 40-60... hasta el fin del video)
  const timeBlocks = useMemo<TimeBlock[]>(() => {
    // 1. Calcular duración total en minutos a partir de los metadatos o comentarios
    const videoDurationSec = parseVideoDurationToSeconds(metadata.duration, metadata.durationSeconds);
    const videoDurationMin = videoDurationSec > 0 ? Math.ceil(videoDurationSec / 60) : 0;

    let maxCommentSec = 0;
    comments.forEach((c) => {
      const s = c.offsetSeconds ?? 0;
      if (s > maxCommentSec) maxCommentSec = s;
    });
    const maxCommentMin = Math.ceil(maxCommentSec / 60);

    // Si el video dura 2h13m, totalMin será 134m. Mínimo 120 minutos (6 bloques de 20 min) para cubrir directos estándar.
    const totalMin = Math.max(videoDurationMin, maxCommentMin, 120);

    const blocks: TimeBlock[] = [];

    // BLOQUE PRE-EN VIVO (SALA DE ESPERA < 00:00) SIEMPRE DISPONIBLE
    const preCount = comments.filter((c) => (c.offsetSeconds ?? 0) < 0).length;
    blocks.push({
      id: 'pre-live',
      label: 'Pre en vivo (< 00:00)',
      shortLabel: 'Pre en vivo',
      startSec: -999999,
      endSec: 0,
      startMin: -999,
      endMin: 0,
      count: preCount,
    });

    // BLOQUES DE 20 EN 20 MINUTOS HASTA QUE TERMINE EL VIDEO: 0-20, 20-40, 40-60, 60-80, etc.
    const CHUNK_SIZE_MIN = 20;
    const numChunks = Math.max(Math.ceil(totalMin / CHUNK_SIZE_MIN), 1);

    for (let i = 0; i < numChunks; i++) {
      const startMin = i * CHUNK_SIZE_MIN;
      const endMin = (i + 1) * CHUNK_SIZE_MIN;
      const startSec = startMin * 60;
      const endSec = endMin * 60;

      const count = comments.filter((c) => {
        const s = c.offsetSeconds ?? 0;
        return s >= startSec && s < endSec;
      }).length;

      blocks.push({
        id: `block-${startMin}-${endMin}`,
        label: `De ${startMin} a ${endMin} min (${startMin}:00 - ${endMin}:00)`,
        shortLabel: `${startMin} a ${endMin} min`,
        startSec,
        endSec,
        startMin,
        endMin,
        count,
      });
    }

    return blocks;
  }, [comments, metadata.duration, metadata.durationSeconds]);

  // Bloque seleccionado actual
  const currentBlock = useMemo(() => {
    if (selectedBlockId === 'all') return null;
    return timeBlocks.find((b) => b.id === selectedBlockId) || null;
  }, [timeBlocks, selectedBlockId]);

  // Máximo conteo en un bloque para el minigráfico
  const maxBlockCount = useMemo(() => {
    return Math.max(...timeBlocks.map((b) => b.count), 1);
  }, [timeBlocks]);

  // Filtrado final de comentarios en pantalla
  const filteredComments = useMemo(() => {
    if (!comments.length) return [];

    let list = [...comments];

    // 1. Filtro por bloque de tiempo o rango personalizado
    if (isCustomRangeActive) {
      const sMin = Math.max(parseInt(customStartMin, 10) || 0, 0);
      const eMin = Math.max(parseInt(customEndMin, 10) || 0, sMin);
      const startSec = sMin * 60;
      const endSec = eMin * 60;
      list = list.filter((c) => {
        const s = c.offsetSeconds ?? 0;
        return s >= startSec && s <= endSec;
      });
    } else if (selectedBlockId !== 'all' && currentBlock) {
      list = list.filter((c) => {
        const s = c.offsetSeconds ?? 0;
        return s >= currentBlock.startSec && s < currentBlock.endSec;
      });
    }

    // 2. Filtro temático / de intención
    if (typeFilter === 'superchat') {
      list = list.filter((c) => c.isSuperChat);
    } else if (typeFilter === 'questions') {
      list = list.filter((c) => c.isQuestion);
    } else if (typeFilter === 'purchase') {
      const purchaseRegex = /\b(precio|costo|cuanto|cuánto|comprar|compra|pago|pagar|link|enlace|dónde compro|donde compro|tarjeta|descuento|oferta|inscribirme|inscripcion|inscripción|acceso)\b/i;
      list = list.filter((c) => purchaseRegex.test(c.text));
    }

    // 3. Filtro por texto / autor
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      list = list.filter(
        (c) =>
          c.text.toLowerCase().includes(q) ||
          c.authorName.toLowerCase().includes(q) ||
          (c.timeOffset && c.timeOffset.includes(q))
      );
    }

    // 4. Ordenamiento cronológico
    list.sort((a, b) => {
      const secA = a.offsetSeconds ?? 0;
      const secB = b.offsetSeconds ?? 0;
      return sortOrder === 'asc' ? secA - secB : secB - secA;
    });

    return list;
  }, [
    comments,
    isCustomRangeActive,
    customStartMin,
    customEndMin,
    selectedBlockId,
    currentBlock,
    typeFilter,
    searchQuery,
    sortOrder,
  ]);

  // Lista visible con paginación en cliente
  const paginatedComments = useMemo(() => {
    return filteredComments.slice(0, visibleCount);
  }, [filteredComments, visibleCount]);

  // Métricas completas solicitadas por el usuario:
  // Total de comentarios, Total descargados, Total autores únicos
  const metrics = useMemo(() => {
    const totalLoaded = comments.length;
    const authors = new Set(comments.map((c) => c.authorName)).size;
    const questionsCount = comments.filter((c) => c.isQuestion).length;
    const superChatCount = comments.filter((c) => c.isSuperChat).length;

    // Duración formateada del video
    let durationFormatted = metadata.duration || '';
    if (!durationFormatted && metadata.durationSeconds) {
      const h = Math.floor(metadata.durationSeconds / 3600);
      const m = Math.floor((metadata.durationSeconds % 3600) / 60);
      durationFormatted = h > 0 ? `${h}h ${m}m` : `${m}m`;
    }

    return {
      totalLoaded,
      authors,
      questionsCount,
      superChatCount,
      durationFormatted: durationFormatted || 'En Vivo',
    };
  }, [comments, metadata.duration, metadata.durationSeconds]);

  // Helper de copia de comentario individual
  const handleCopyComment = async (comment: YouTubeLiveCommentItem) => {
    const time = comment.timeOffsetFormatted || comment.timeOffset || comment.publishedAt || '00:00';
    const textToCopy = `[${time}] ${comment.authorName}: ${comment.text}`;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedId(comment.id);
      setTimeout(() => setCopiedId(null), 2000);
      showToast('Comentario copiado al portapapeles');
    } catch {
      showToast('No se pudo copiar');
    }
  };

  // Preparación de comentarios para exportación
  const getPreparedExportComments = useCallback(() => {
    let list = [...comments];

    // Ámbito de tiempo
    if (exportScope === 'current-block' && currentBlock) {
      list = list.filter((c) => {
        const s = c.offsetSeconds ?? 0;
        return s >= currentBlock.startSec && s < currentBlock.endSec;
      });
    } else if (exportScope === 'custom-range' || isCustomRangeActive) {
      const sMin = Math.max(parseInt(customStartMin, 10) || 0, 0);
      const eMin = Math.max(parseInt(customEndMin, 10) || 0, sMin);
      const startSec = sMin * 60;
      const endSec = eMin * 60;
      list = list.filter((c) => {
        const s = c.offsetSeconds ?? 0;
        return s >= startSec && s <= endSec;
      });
    }

    // Tipo de comentario
    if (exportType === 'superchat') {
      list = list.filter((c) => c.isSuperChat);
    } else if (exportType === 'questions') {
      list = list.filter((c) => c.isQuestion);
    } else if (exportType === 'purchase') {
      const purchaseRegex = /\b(precio|costo|cuanto|cuánto|comprar|compra|pago|pagar|link|enlace|dónde compro|donde compro|tarjeta|descuento|oferta|inscribirme|inscripcion|inscripción|acceso)\b/i;
      list = list.filter((c) => purchaseRegex.test(c.text));
    }

    // Ordenar cronológicamente
    list.sort((a, b) => (a.offsetSeconds ?? 0) - (b.offsetSeconds ?? 0));

    // Límite de cantidad
    if (typeof exportLimit === 'number' && exportLimit > 0) {
      list = list.slice(0, exportLimit);
    }

    return list;
  }, [comments, exportScope, currentBlock, exportType, exportLimit, isCustomRangeActive, customStartMin, customEndMin]);

  // Ejecución de la descarga según formato
  const executeExport = (format: 'csv' | 'txt' | 'json' | 'clipboard') => {
    const list = getPreparedExportComments();
    if (!list.length) {
      showToast('No hay comentarios que coincidan con los filtros seleccionados.');
      return;
    }

    let timeLabel = 'Completo';
    if (exportScope === 'current-block' && currentBlock) {
      timeLabel = currentBlock.id === 'pre-live' ? 'Pre_en_vivo' : `Min_${currentBlock.startMin}-${currentBlock.endMin}`;
    } else if (exportScope === 'custom-range') {
      timeLabel = `Min_${customStartMin}-${customEndMin}`;
    }

    const filenameBase = `LiveChat_${metadata.videoId}_${timeLabel}_${list.length}comentarios`;
    setLastDownloadedCount(list.length);

    if (format === 'clipboard') {
      const content = list
        .map(
          (c) =>
            `[${c.timeOffsetFormatted || c.timeOffset || '00:00'}] ${c.authorName}${
              c.purchaseAmount ? ` (${c.purchaseAmount})` : ''
            }: ${c.text}`
        )
        .join('\n');
      navigator.clipboard
        .writeText(content)
        .then(() => showToast(`¡${list.length.toLocaleString()} comentarios copiados al portapapeles!`))
        .catch(() => showToast('Error al copiar al portapapeles.'));
      return;
    }

    if (format === 'csv') {
      const headers = [
        'Tiempo_Video',
        'Minuto',
        'Segundos_Video',
        'Hora_Publicacion',
        'Autor',
        'Mensaje',
        'Es_SuperChat',
        'Monto_Donacion',
        'Es_Pregunta',
      ];
      const rows = list.map((c) => {
        const escape = (str?: string) => `"${(str || '').replace(/"/g, '""')}"`;
        return [
          escape(c.timeOffsetFormatted || c.timeOffset || ''),
          c.videoMinute ?? 0,
          c.offsetSeconds ?? 0,
          escape(c.publishedAt || ''),
          escape(c.authorName),
          escape(c.text),
          c.isSuperChat ? 'SI' : 'NO',
          escape(c.purchaseAmount || ''),
          c.isQuestion ? 'SI' : 'NO',
        ].join(';');
      });

      const csvContent = '\uFEFF' + [headers.join(';'), ...rows].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${filenameBase}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`¡Descargado CSV con ${list.length.toLocaleString()} comentarios!`);
      setIsExportModalOpen(false);
      return;
    }

    if (format === 'txt') {
      const header = [
        `=============================================================`,
        `REPETICIÓN DE COMENTARIOS EN VIVO (LIVE CHAT YOUTUBE)`,
        `Video: ${metadata.title}`,
        `Canal: ${metadata.channelTitle}`,
        `ID de Video: ${metadata.videoId}`,
        `URL: https://www.youtube.com/watch?v=${metadata.videoId}`,
        `Rango de Tiempo: ${timeLabel}`,
        `Total Comentarios en este archivo: ${list.length.toLocaleString()}`,
        `Fecha de Descarga: ${new Date().toLocaleString()}`,
        `=============================================================\n`,
      ].join('\n');

      const body = list
        .map(
          (c, idx) =>
            `${idx + 1}. [${c.timeOffsetFormatted || c.timeOffset || '00:00'}] ${c.authorName}${
              c.purchaseAmount ? ` (${c.purchaseAmount})` : ''
            }: ${c.text}`
        )
        .join('\n');

      const blob = new Blob([header + body], { type: 'text/plain;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${filenameBase}.txt`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`¡Descargado TXT con ${list.length.toLocaleString()} comentarios!`);
      setIsExportModalOpen(false);
      return;
    }

    if (format === 'json') {
      const exportData = {
        videoId: metadata.videoId,
        videoTitle: metadata.title,
        channelTitle: metadata.channelTitle,
        exportedAt: new Date().toISOString(),
        timeScope: timeLabel,
        totalExtracted: list.length,
        comments: list,
      };

      const blob = new Blob([JSON.stringify(exportData, null, 2)], {
        type: 'application/json;charset=utf-8;',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${filenameBase}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(`¡Descargado JSON con ${list.length.toLocaleString()} comentarios!`);
      setIsExportModalOpen(false);
      return;
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast flotante */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-xl bg-slate-900/95 dark:bg-white/95 px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-900 shadow-xl border border-white/10 dark:border-slate-800 animate-in fade-in slide-in-from-bottom-2">
          <Check className="h-4 w-4 text-emerald-400 dark:text-emerald-600" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 1. Encabezado principal del Live Chat Downloader */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-red-500 to-rose-600 text-white shadow-md shadow-red-500/20">
              <Radio className="h-6 w-6 animate-pulse" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-bold text-[#0F0F0F] dark:text-slate-100">
                  Descargador de Comentarios en Vivo (Live Chat)
                </h3>
                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 dark:bg-red-950/60 px-2.5 py-0.5 text-[10px] font-bold text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900/50">
                  <span className="h-1.5 w-1.5 rounded-full bg-red-600 animate-ping" />
                  Transmisión / Directo
                </span>
              </div>
              <p className="text-xs text-[#606060] dark:text-slate-400 mt-1 max-w-2xl">
                Descarga los comentarios en vivo del video completo o por bloques de 20 en 20 minutos (Pre en vivo, 0-20, 20-40, 40-60...).
                Selecciona el tamaño del bloque: <strong>5k, 7k, 9k, 10k o 20k</strong>.
              </p>
            </div>
          </div>

          {/* Botones de acción rápida de descarga */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setIsExportModalOpen(true)}
              disabled={comments.length === 0}
              className="flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-gradient-to-r dark:from-[#CC0000] dark:to-[#B00000] text-white px-4 py-2.5 text-xs font-medium shadow-xs cursor-pointer disabled:opacity-50 transition-all"
            >
              <Download className="h-4 w-4" />
              <span>Opciones de Descarga</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => executeExport('csv')}
              disabled={comments.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 px-3 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
              title="Descarga rápida en formato CSV para Excel con UTF-8 BOM"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden sm:inline">Excel CSV</span>
            </button>

            <button
              type="button"
              onClick={() => executeExport('txt')}
              disabled={comments.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-100 text-[#0F0F0F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 px-3 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
              title="Descarga rápida en formato TXT con marcas de tiempo [00:15:20]"
            >
              <FileText className="h-4 w-4 text-sky-600" />
              <span className="hidden sm:inline">TXT</span>
            </button>

            <button
              type="button"
              onClick={() => executeExport('clipboard')}
              disabled={comments.length === 0}
              className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white hover:bg-neutral-100 text-[#0F0F0F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 px-3 py-2.5 text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
              title="Copiar comentarios seleccionados al portapapeles"
            >
              <Copy className="h-4 w-4 text-slate-500" />
              <span className="hidden sm:inline">Copiar</span>
            </button>
          </div>
        </div>

        {/* Barra de control de carga y selector de tamaño del bloque: 5k, 7k, 9k, 10k, 20k */}
        <div className="mt-5 pt-4 border-t border-neutral-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-[#0F0F0F] dark:text-slate-200 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-red-500" />
              Tamaño del Bloque:
            </span>

            {/* Opciones solicitadas por el usuario: 5k, 7k, 9k, 10k, 20k */}
            <div className="flex items-center gap-1 bg-[#F2F2F2] dark:bg-slate-800 p-1 rounded-full">
              {[
                { label: '5k', val: 5000 },
                { label: '7k', val: 7000 },
                { label: '9k', val: 9000 },
                { label: '10k', val: 10000 },
                { label: '20k', val: 20000 },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setBatchSize(opt.val)}
                  className={`px-3 py-1 text-xs font-medium rounded-full transition-all cursor-pointer ${
                    batchSize === opt.val
                      ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-red-600'
                      : 'text-[#606060] dark:text-slate-400 hover:text-[#0F0F0F] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Botón de cargar inicial o reiniciar */}
            <button
              type="button"
              onClick={() => handleLoadInitial()}
              disabled={isLoadingInitial || isStreamingAll}
              className="flex items-center gap-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-slate-800 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50 transition-colors"
            >
              {isLoadingInitial ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Cargando...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>{comments.length === 0 ? `Cargar Bloque (${batchSize >= 1000 ? `${batchSize / 1000}k` : batchSize})` : 'Reiniciar'}</span>
                </>
              )}
            </button>
          </div>

          {/* Botones de flujo continuo: Cargar siguiente bloque o Cargar TODO el video */}
          <div className="flex flex-wrap items-center gap-2">
            {isStreamingAll ? (
              <button
                type="button"
                onClick={handleStopStreaming}
                className="flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 text-xs font-bold shadow-xs cursor-pointer animate-pulse transition-colors"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Detener Carga Continua</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleLoadNextBatch}
                  disabled={!hasMore || !nextContinuation || isLoadingMore || isLoadingInitial}
                  className="flex items-center gap-1.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:border dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 px-4 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-40 transition-colors"
                  title="Carga el siguiente bloque de comentarios de YouTube según el tamaño seleccionado"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Cargando Bloque...</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>+ Siguiente Bloque ({batchSize >= 1000 ? `${batchSize / 1000}k` : batchSize})</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleStreamAllComments(30000)}
                  disabled={isLoadingInitial || isStreamingAll}
                  className="flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-red-600 dark:hover:bg-red-700 text-white px-4 py-1.5 text-xs font-medium shadow-xs cursor-pointer disabled:opacity-50 transition-colors"
                  title="Descarga automáticamente todos los comentarios de las 2+ horas del directo en bloques sucesivos"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>⚡ Descargar TODO el Video</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Barra de progreso de carga en vivo continua */}
        {isStreamingAll && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50/70 p-3.5 dark:border-red-900/40 dark:bg-red-950/20 animate-in fade-in">
            <div className="flex items-center justify-between text-xs font-bold text-red-950 dark:text-red-200 mb-2">
              <span className="flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-red-600" />
                Extrayendo comentarios del directo en tiempo real... (Bloque {streamProgress.batchesCompleted})
              </span>
              <span className="font-mono text-red-600 dark:text-red-400">
                {streamProgress.loaded.toLocaleString()} comentarios acumulados • Minuto {streamProgress.currentOffset}
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-red-200/60 dark:bg-red-900/50 overflow-hidden">
              <div className="h-full bg-red-600 rounded-full animate-pulse w-full" />
            </div>
            <p className="text-[11px] text-red-800 dark:text-red-300 mt-2">
              Los comentarios se están acumulando y organizando por bloques de tiempo. Puedes pausar en
              cualquier momento haciendo clic en &quot;Detener Carga Continua&quot;.
            </p>
          </div>
        )}
      </div>

      {/* 2. Tarjetas de Métricas solicitadas:
             - Total de comentarios
             - Total descargados
             - Total de autores únicos
             - Duración del video */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 text-neutral-500 dark:text-slate-400">
            <MessageSquare className="h-4 w-4 text-[#0F0F0F] dark:text-[#CC0000]" />
            <span className="text-xs font-medium">Total Comentarios</span>
          </div>
          <p className="mt-1 text-xl font-black text-[#0F0F0F] dark:text-slate-100">
            {metrics.totalLoaded.toLocaleString()}
          </p>
          <span className="text-[10px] text-neutral-400 dark:text-slate-500">
            {hasMore ? 'Más comentarios en YouTube' : 'Total completo del directo'}
          </span>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 text-neutral-500 dark:text-slate-400">
            <User className="h-4 w-4 text-emerald-500" />
            <span className="text-xs font-medium">Total Autores Únicos</span>
          </div>
          <p className="mt-1 text-xl font-black text-emerald-600 dark:text-emerald-400">
            {metrics.authors.toLocaleString()}
          </p>
          <span className="text-[10px] text-neutral-400 dark:text-slate-500">
            Personas distintas que comentaron
          </span>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 text-neutral-500 dark:text-slate-400">
            <Download className="h-4 w-4 text-purple-500" />
            <span className="text-xs font-medium">Total Descargados</span>
          </div>
          <p className="mt-1 text-xl font-black text-purple-600 dark:text-purple-400">
            {lastDownloadedCount > 0 ? lastDownloadedCount.toLocaleString() : '0'}
          </p>
          <span className="text-[10px] text-neutral-400 dark:text-slate-500">
            {lastDownloadedCount > 0 ? 'En el último archivo exportado' : 'Listo para descargar'}
          </span>
        </div>

        <div className="rounded-xl border border-neutral-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900/60">
          <div className="flex items-center gap-2 text-neutral-500 dark:text-slate-400">
            <Clock className="h-4 w-4 text-[#0F0F0F] dark:text-red-500" />
            <span className="text-xs font-medium">Duración del Video</span>
          </div>
          <p className="mt-1 text-xl font-black text-[#0F0F0F] dark:text-slate-100">
            {metrics.durationFormatted}
          </p>
          <span className="text-[10px] text-neutral-400 dark:text-slate-500">
            {timeBlocks.length} bloques de 20 min
          </span>
        </div>
      </div>

      {/* 3. Selector de Bloques de Tiempo solicitados:
             - Pre en vivo
             - De 0 a 20
             - De 20 a 40
             - De 40 a 60
             - De 60 a 80
             - De 20 minutos en 20 minutos hasta que termine todo el video
             - Bloque maestro: Todos los comentarios (Total del video) */}
      <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold text-[#0F0F0F] dark:text-slate-100 flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-[#0F0F0F] dark:text-red-500" />
              Bloques de Tiempo (Pre en vivo y de 20 en 20 minutos hasta el final)
            </h4>
            <p className="text-[11px] text-[#606060] dark:text-slate-400">
              Selecciona un bloque para visualizar o descargar únicamente los comentarios de esa fase del video.
            </p>
          </div>

          {/* Alternador de Rango Personalizado */}
          <button
            type="button"
            onClick={() => {
              setIsCustomRangeActive(!isCustomRangeActive);
              if (!isCustomRangeActive) setSelectedBlockId('custom');
              else setSelectedBlockId('all');
            }}
            className={`flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
              isCustomRangeActive
                ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-slate-100 dark:text-slate-900'
                : 'bg-neutral-50 text-neutral-700 border-neutral-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>Rango Personalizado</span>
          </button>
        </div>

        {/* Gráfico visual interactivo de intensidad de comentarios por bloque de 20 min */}
        {timeBlocks.length > 0 && (
          <div className="pt-2 pb-1">
            <div className="flex items-end gap-1.5 h-16 w-full pt-1 px-1 bg-neutral-50 dark:bg-slate-950/50 rounded-xl p-2 border border-neutral-100 dark:border-slate-800/80">
              {timeBlocks.map((b) => {
                const heightPercent = b.count > 0 ? Math.max(Math.round((b.count / maxBlockCount) * 100), 10) : 4;
                const isSelected = selectedBlockId === b.id && !isCustomRangeActive;

                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setIsCustomRangeActive(false);
                      setSelectedBlockId(b.id);
                    }}
                    title={`${b.label}: ${b.count.toLocaleString()} comentarios`}
                    className="flex-1 flex flex-col items-center justify-end h-full group relative cursor-pointer focus:outline-none"
                  >
                    <div
                      style={{ height: `${heightPercent}%` }}
                      className={`w-full rounded-t-sm transition-all duration-200 ${
                        isSelected
                          ? 'bg-[#0F0F0F] dark:bg-red-600 shadow-sm'
                          : b.count > 0
                          ? 'bg-neutral-400 dark:bg-red-950/80 group-hover:bg-[#0F0F0F] dark:group-hover:bg-red-700'
                          : 'bg-neutral-200 dark:bg-slate-800 group-hover:bg-neutral-300'
                      }`}
                    />
                    <span className="text-[9px] text-[#606060] dark:text-slate-400 truncate w-full text-center mt-1 font-mono">
                      {b.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between text-[10px] text-neutral-400 dark:text-slate-500 px-1 mt-1">
              <span>Pre en vivo & Inicio</span>
              <span>Picos de interacción: las barras más altas indican momentos de mayor participación</span>
              <span>Fin del video ({metrics.durationFormatted})</span>
            </div>
          </div>
        )}

        {/* Botones / Pestañas de Bloques solicitados */}
        {!isCustomRangeActive ? (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {/* 1. Bloque Maestro: Todos los comentarios */}
            <button
              type="button"
              onClick={() => setSelectedBlockId('all')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                selectedBlockId === 'all'
                  ? 'bg-[#0F0F0F] text-white dark:bg-red-600 shadow-xs'
                  : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Todos los Comentarios ({comments.length.toLocaleString()})</span>
            </button>

            {/* 2. Bloques individuales: Pre en vivo, 0-20, 20-40, 40-60, 60-80, etc. */}
            {timeBlocks.map((b) => {
              const isSelected = selectedBlockId === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedBlockId(b.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-[#0F0F0F] text-white dark:bg-red-600 shadow-xs'
                      : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <span>{b.label.split(' (')[0]}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                      isSelected
                        ? 'bg-white/20 text-white'
                        : b.count > 0
                        ? 'bg-white dark:bg-slate-900 text-[#0F0F0F] dark:text-red-400 font-bold'
                        : 'bg-white/60 dark:bg-slate-900/60 text-neutral-400 dark:text-slate-600'
                    }`}
                  >
                    {b.count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          /* Formulario de Rango de Minutos Personalizado */
          <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-neutral-50 dark:bg-slate-800/60 border border-neutral-200 dark:border-slate-700">
            <span className="text-xs font-bold text-[#0F0F0F] dark:text-slate-200">
              Filtrar por Rango Exacto de Minutos:
            </span>
            <div className="flex items-center gap-2">
              <label className="text-xs text-[#606060] dark:text-slate-400">Desde minuto:</label>
              <input
                type="number"
                min="0"
                max="360"
                value={customStartMin}
                onChange={(e) => setCustomStartMin(e.target.value)}
                className="w-18 px-2 py-1 text-xs font-bold rounded-lg border border-neutral-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center"
              />
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs text-[#606060] dark:text-slate-400">Hasta minuto:</label>
              <input
                type="number"
                min="0"
                max="360"
                value={customEndMin}
                onChange={(e) => setCustomEndMin(e.target.value)}
                className="w-18 px-2 py-1 text-xs font-bold rounded-lg border border-neutral-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-center"
              />
            </div>

            <span className="text-xs font-mono font-bold text-[#0F0F0F] dark:text-red-400">
              Resultado: {filteredComments.length.toLocaleString()} comentarios en este rango
            </span>
          </div>
        )}

        {/* Aviso si se selecciona un bloque que aún no se ha alcanzado en la extracción */}
        {currentBlock && currentBlock.count === 0 && hasMore && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-xs text-amber-900 dark:text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="font-bold">
                Aún no se han extraído comentarios para este bloque ({currentBlock.label})
              </p>
              <p className="text-[11px] opacity-80">
                Los comentarios cargados actualmente llegan hasta el minuto {streamProgress.currentOffset || 'inicial'}.
                Puedes continuar la extracción para alcanzar este punto.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadNextBatch}
              disabled={isLoadingMore}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 cursor-pointer transition-colors"
            >
              <Play className="h-3 w-3 fill-current" />
              <span>Cargar Siguiente Bloque</span>
            </button>
          </div>
        )}
      </div>

      {/* 4. Barra de Filtros de Contenido y Buscador */}
      {comments.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {/* Pestañas de tipo / intención */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTypeFilter('all')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                typeFilter === 'all'
                  ? 'bg-neutral-900 text-white dark:bg-white dark:text-slate-900 font-bold shadow-2xs'
                  : 'bg-neutral-100 text-[#606060] hover:bg-neutral-200/80 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Todos ({filteredComments.length.toLocaleString()})
            </button>

            <button
              type="button"
              onClick={() => setTypeFilter('questions')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                typeFilter === 'questions'
                  ? 'bg-amber-600 text-white font-bold shadow-2xs'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 hover:bg-amber-100'
              }`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
              <span>Dudas y Preguntas ({metrics.questionsCount.toLocaleString()})</span>
            </button>

            <button
              type="button"
              onClick={() => setTypeFilter('purchase')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                typeFilter === 'purchase'
                  ? 'bg-emerald-600 text-white font-bold shadow-2xs'
                  : 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 hover:bg-emerald-100'
              }`}
            >
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>Intención de Compra</span>
            </button>

            {metrics.superChatCount > 0 && (
              <button
                type="button"
                onClick={() => setTypeFilter('superchat')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  typeFilter === 'superchat'
                    ? 'bg-purple-600 text-white font-bold shadow-2xs'
                    : 'bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 hover:bg-purple-100'
                }`}
              >
                <Coins className="h-3.5 w-3.5" />
                <span>SuperChats ({metrics.superChatCount.toLocaleString()})</span>
              </button>
            )}
          </div>

          {/* Buscador y orden */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 sm:w-60">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-[#606060] dark:text-slate-400" />
              <input
                type="text"
                placeholder="Buscar en comentarios..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full rounded-full border border-[#CCCCCC] bg-white py-1.5 pl-8 pr-3 text-xs text-[#0F0F0F] placeholder-[#606060]/70 focus:border-[#1C62B9] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="button"
              onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-neutral-200 bg-white text-xs font-semibold text-[#0F0F0F] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 hover:bg-neutral-50 transition-colors cursor-pointer"
              title={sortOrder === 'asc' ? 'Orden: De inicio a fin del video' : 'Orden: De final a inicio'}
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-neutral-500" />
              <span>{sortOrder === 'asc' ? 'Cronológico' : 'Más Reciente'}</span>
            </button>
          </div>
        </div>
      )}

      {/* 5. Estado de error o información */}
      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 dark:border-red-900/40 dark:bg-red-950/30 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
          <div className="text-xs text-red-900 dark:text-red-300">
            <p className="font-bold">Aviso sobre el chat en vivo:</p>
            <p className="mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* 6. Lista de Comentarios del Live Chat */}
      {comments.length === 0 && !isLoadingInitial ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#FAFAFA] dark:border-slate-800 dark:bg-slate-900/40 p-12 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-red-950 dark:text-red-400">
            <Radio className="h-6 w-6 text-red-600 dark:text-red-400" />
          </div>
          <h4 className="text-sm font-bold text-[#0F0F0F] dark:text-slate-100">
            Listo para extraer comentarios del Chat en Vivo
          </h4>
          <p className="text-xs text-[#606060] dark:text-slate-400 max-w-md mx-auto">
            Selecciona el tamaño del bloque ({batchSize >= 1000 ? `${batchSize / 1000}k` : batchSize} comentarios) y haz clic
            en &quot;Cargar Bloque&quot; o en &quot;⚡ Descargar TODO el Video&quot; para iniciar la extracción.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => handleLoadInitial()}
              className="flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-red-600 dark:hover:bg-red-700 text-white px-5 py-2.5 text-xs font-medium shadow-xs cursor-pointer transition-colors"
            >
              <Radio className="h-4 w-4" />
              <span>Cargar Primer Bloque ({batchSize >= 1000 ? `${batchSize / 1000}k` : batchSize})</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Contador de resultados */}
          <div className="flex items-center justify-between text-xs text-[#606060] dark:text-slate-400 px-1">
            <span>
              Mostrando <strong className="text-[#0F0F0F] dark:text-slate-200">{paginatedComments.length.toLocaleString()}</strong> de{' '}
              <strong className="text-[#0F0F0F] dark:text-slate-200">{filteredComments.length.toLocaleString()}</strong> comentarios
              {currentBlock && ` (${currentBlock.label})`}
            </span>
            <span>Usa las opciones de descarga para exportar en bloques</span>
          </div>

          {/* Tarjetas de comentarios individuales */}
          <div className="space-y-2">
            {paginatedComments.map((comment, index) => {
              const timeDisplay =
                comment.timeOffsetFormatted || comment.timeOffset || comment.publishedAt || '00:00';

              return (
                <div
                  key={comment.id || index}
                  className={`rounded-xl border p-3.5 transition-all text-xs flex items-start justify-between gap-3 ${
                    comment.isSuperChat
                      ? 'border-purple-200 bg-purple-50/50 dark:border-purple-900/50 dark:bg-purple-950/20'
                      : comment.isQuestion
                      ? 'border-amber-200 bg-amber-50/30 dark:border-amber-900/40 dark:bg-amber-950/15'
                      : 'border-neutral-200 bg-white dark:border-slate-800 dark:bg-slate-900/60 hover:border-neutral-300'
                  }`}
                >
                  <div className="flex items-start gap-3 flex-1 min-w-0">
                    {/* Foto de perfil o avatar */}
                    {comment.authorProfileImageUrl ? (
                      <img
                        src={comment.authorProfileImageUrl}
                        alt={comment.authorName}
                        className="h-8 w-8 rounded-full object-cover shrink-0 border border-neutral-200 dark:border-slate-700 mt-0.5"
                      />
                    ) : (
                      <div className="h-8 w-8 rounded-full bg-neutral-200 dark:bg-slate-800 text-neutral-600 dark:text-slate-300 flex items-center justify-center font-bold text-xs shrink-0 mt-0.5">
                        {comment.authorName.charAt(0).toUpperCase()}
                      </div>
                    )}

                    <div className="space-y-1 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {/* Marca de tiempo exacta del video */}
                        <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#F2F2F2] dark:bg-slate-800 text-[#065FD4] dark:text-red-400 border border-black/[0.06] dark:border-slate-700">
                          {timeDisplay}
                        </span>

                        <span className="font-bold text-[#0F0F0F] dark:text-slate-100 truncate">
                          {comment.authorName}
                        </span>

                        {comment.isSuperChat && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-purple-600 text-white text-[10px] font-extrabold px-2 py-0.5 shadow-2xs">
                            <Coins className="h-3 w-3" />
                            {comment.purchaseAmount || 'SuperChat'}
                          </span>
                        )}

                        {comment.isQuestion && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 text-[10px] font-bold px-2 py-0.5 border border-amber-300 dark:border-amber-800">
                            <HelpCircle className="h-3 w-3" />
                            Pregunta
                          </span>
                        )}
                      </div>

                      {/* Texto del comentario */}
                      <p className="text-xs text-[#0F0F0F] dark:text-slate-200 leading-relaxed break-words">
                        {comment.text}
                      </p>
                    </div>
                  </div>

                  {/* Botón copiar comentario individual */}
                  <button
                    type="button"
                    onClick={() => handleCopyComment(comment)}
                    className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 dark:text-slate-500 dark:hover:text-slate-300 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
                    title="Copiar este comentario con marca de tiempo"
                  >
                    {copiedId === comment.id ? (
                      <Check className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Botón mostrar más en pantalla */}
          {filteredComments.length > visibleCount && (
            <div className="pt-3 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + 60)}
                className="px-5 py-2 rounded-xl border border-neutral-200 bg-white text-xs font-bold text-[#0F0F0F] hover:bg-neutral-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 shadow-2xs transition-colors cursor-pointer"
              >
                Mostrar más comentarios en pantalla ({filteredComments.length - visibleCount} restantes)
              </button>
            </div>
          )}
        </div>
      )}

      {/* 7. MODAL / CONFIGURADOR DE DESCARGA AVANZADA */}
      {isExportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-xl rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900 text-xs space-y-5 animate-in zoom-in-95 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F0F0F] dark:bg-red-600 text-white shadow-xs">
                  <Download className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-slate-100">
                    Opciones de Descarga de Comentarios
                  </h3>
                  <p className="text-[11px] text-[#606060] dark:text-slate-400">
                    Personaliza el bloque de tiempo, la cantidad y el formato
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsExportModalOpen(false)}
                className="p-1 rounded-lg text-neutral-400 hover:text-neutral-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Configuración 1: Rango de Tiempo a Exportar (Todos, Pre en vivo, o por bloque de 20 min) */}
            <div className="space-y-2">
              <label className="font-bold text-[#0F0F0F] dark:text-slate-200 flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-red-500" />
                1. ¿Qué bloque de tiempo deseas exportar?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setExportScope('all')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    exportScope === 'all'
                      ? 'border-[#0F0F0F] bg-[#F2F2F2] dark:border-red-600 dark:bg-red-950/20 font-bold text-[#0F0F0F] dark:text-red-200'
                      : 'border-neutral-200 dark:border-slate-800 bg-neutral-50 dark:bg-slate-800/40 text-[#606060] dark:text-slate-300'
                  }`}
                >
                  <span className="block font-bold">Todo el Video Completo</span>
                  <span className="text-[10px] opacity-80">Todos los minutos acumulados</span>
                </button>

                <button
                  type="button"
                  onClick={() => setExportScope('current-block')}
                  disabled={!currentBlock}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-40 ${
                    exportScope === 'current-block'
                      ? 'border-[#0F0F0F] bg-[#F2F2F2] dark:border-red-600 dark:bg-red-950/20 font-bold text-[#0F0F0F] dark:text-red-200'
                      : 'border-neutral-200 dark:border-slate-800 bg-neutral-50 dark:bg-slate-800/40 text-[#606060] dark:text-slate-300'
                  }`}
                >
                  <span className="block font-bold">Bloque Actual</span>
                  <span className="text-[10px] opacity-80">
                    {currentBlock ? currentBlock.label : 'Selecciona un bloque arriba'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setExportScope('custom-range')}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    exportScope === 'custom-range'
                      ? 'border-[#0F0F0F] bg-[#F2F2F2] dark:border-red-600 dark:bg-red-950/20 font-bold text-[#0F0F0F] dark:text-red-200'
                      : 'border-neutral-200 dark:border-slate-800 bg-neutral-50 dark:bg-slate-800/40 text-[#606060] dark:text-slate-300'
                  }`}
                >
                  <span className="block font-bold">Rango Personalizado</span>
                  <span className="text-[10px] opacity-80">Min {customStartMin} a {customEndMin}</span>
                </button>
              </div>
            </div>

            {/* Configuración 2: Límite de Comentarios a Exportar:
                 Todos, 500, 1k, 2k, 5k, 7k, 9k, 10k, 20k */}
            <div className="space-y-2">
              <label className="font-bold text-[#0F0F0F] dark:text-slate-200 flex items-center gap-1.5">
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#CC0000]" />
                2. ¿Cuántos comentarios deseas descargar?
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { label: 'Todos', val: 'all' },
                  { label: '500', val: 500 },
                  { label: '1k (1.000)', val: 1000 },
                  { label: '2k (2.000)', val: 2000 },
                  { label: '5k (5.000)', val: 5000 },
                  { label: '7k (7.000)', val: 7000 },
                  { label: '9k (9.000)', val: 9000 },
                  { label: '10k (10.000)', val: 10000 },
                  { label: '20k (20.000)', val: 20000 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setExportLimit(opt.val as any)}
                    className={`px-3 py-1.5 rounded-lg border font-bold transition-all cursor-pointer ${
                      exportLimit === opt.val
                        ? 'border-neutral-900 bg-neutral-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900 shadow-xs'
                        : 'border-neutral-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-neutral-600 dark:text-slate-300 hover:bg-neutral-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Configuración 3: Tipo de Contenido */}
            <div className="space-y-2">
              <label className="font-bold text-[#0F0F0F] dark:text-slate-200 flex items-center gap-1.5">
                <Filter className="h-3.5 w-3.5 text-amber-600" />
                3. Filtro de contenido a incluir:
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'questions', label: 'Solo Preguntas' },
                  { id: 'purchase', label: 'Solo Compras/Precios' },
                  { id: 'superchat', label: 'Solo SuperChats' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setExportType(t.id as any)}
                    className={`p-2 rounded-lg border text-center font-semibold transition-all cursor-pointer ${
                      exportType === t.id
                        ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 font-bold'
                        : 'border-neutral-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-neutral-600 dark:text-slate-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resumen de Comentarios que se van a exportar */}
            <div className="p-3.5 rounded-xl bg-neutral-100 dark:bg-slate-800/80 border border-neutral-200 dark:border-slate-700 flex items-center justify-between">
              <div>
                <span className="text-[11px] text-[#606060] dark:text-slate-400 block">Total a Descargar:</span>
                <span className="text-base font-black text-[#0F0F0F] dark:text-red-400">
                  {getPreparedExportComments().length.toLocaleString()} comentarios seleccionados
                </span>
              </div>
              <span className="text-[10px] text-neutral-500 dark:text-slate-400">
                Con minutos y segundos exactos
              </span>
            </div>

            {/* Botones de Exportación Final */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
              <button
                type="button"
                onClick={() => executeExport('csv')}
                className="flex items-center justify-center gap-2 p-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer transition-colors shadow-xs"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Descargar CSV (Excel)</span>
              </button>

              <button
                type="button"
                onClick={() => executeExport('txt')}
                className="flex items-center justify-center gap-2 p-3 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white font-medium cursor-pointer transition-colors shadow-xs"
              >
                <FileText className="h-4 w-4" />
                <span>Descargar TXT</span>
              </button>

              <button
                type="button"
                onClick={() => executeExport('json')}
                className="flex items-center justify-center gap-2 p-3 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold cursor-pointer transition-colors shadow-xs"
              >
                <FileCode className="h-4 w-4" />
                <span>Descargar JSON</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
