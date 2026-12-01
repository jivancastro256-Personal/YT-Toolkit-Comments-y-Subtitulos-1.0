'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  MessageSquare,
  Search,
  Download,
  Copy,
  Check,
  ThumbsUp,
  MessageCircle,
  FileSpreadsheet,
  FileText,
  Key,
  Loader2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Square,
  CornerDownRight,
  Filter,
  Sparkles,
  AlertTriangle,
  Lightbulb,
  CheckCircle2,
  Eye,
  Cpu,
  Pin,
} from 'lucide-react';
import {
  YouTubeVideoMetadata,
  VideoCommentsData,
  YouTubeCommentItem,
  YouTubeCommentReply,
  PauAnalysisResult,
  PauCommentsLimit,
  PromptExecutionRecord,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';
import { getContentRepository } from '@/lib/repository';
import { FormattedYouTubeText } from '@/components/FormattedYouTubeText';
import { PauDetectorModal } from './PauDetectorModal';
import { PauContinuousView } from './PauContinuousView';
import { AVAILABLE_GEMINI_MODELS, AvailableGeminiModelId } from '@/lib/pau-prompt';
import {
  INITIAL_DEFAULT_PROMPTS,
  StoredPrompt,
  fetchActivePauPromptIdFromSupabase,
  syncPromptLibraryWithSupabase,
} from '@/lib/prompt-library';

interface CommentsTabProps {
  metadata: YouTubeVideoMetadata;
  commentsData: VideoCommentsData | null;
  isLoading: boolean;
  onFetchComments: () => Promise<void>;
  onOpenSettings: () => void;
  hasApiKey: boolean;
}

export function CommentsTab({
  metadata,
  commentsData,
  isLoading,
  onFetchComments,
  onOpenSettings,
  hasApiKey,
}: CommentsTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'relevance' | 'recent' | 'oldest'>('relevance');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Estado de selección individual y por lotes (Set de IDs)
  const [selectedCommentIds, setSelectedCommentIds] = useState<Set<string>>(new Set());

  // Hilos de respuestas desplegados (Set de IDs de comentarios principales)
  const [expandedReplyThreads, setExpandedReplyThreads] = useState<Set<string>>(new Set());

  // Estados para el Detector de Problemas Urgentes PAU (IA)
  const [pauLimit, setPauLimit] = useState<PauCommentsLimit>(200);
  const [pauPrompts, setPauPrompts] = useState<StoredPrompt[]>(() =>
    INITIAL_DEFAULT_PROMPTS.filter((p) => p.group === 'Análisis PAU')
  );
  const [activePauPromptId, setActivePauPromptId] = useState<string>('prompt-pau-v2');
  const [selectedPromptId, setSelectedPromptId] = useState<string>('prompt-pau-v2');
  const [isLoadingPauPrompts, setIsLoadingPauPrompts] = useState<boolean>(true);
  const [selectedGeminiModel, setSelectedGeminiModel] = useState<AvailableGeminiModelId>('gemini-4-hydrogen');
  const [isAnalyzingPau, setIsAnalyzingPau] = useState(false);
  const [pauError, setPauError] = useState<string | null>(null);

  // Estados de Confirmación y Decisión Post-Análisis
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  const [previousAnalysisInfo, setPreviousAnalysisInfo] = useState<{ dateText: string } | null>(null);
  const [showPostAnalysisModal, setShowPostAnalysisModal] = useState(false);
  const [isViewingPauResults, setIsViewingPauResults] = useState(false);
  const [pauToastMessage, setPauToastMessage] = useState<string | null>(null);

  const showPauToast = (msg: string) => {
    setPauToastMessage(msg);
    setTimeout(() => setPauToastMessage(null), 3000);
  };

  const handleSelectModel = (modelId: AvailableGeminiModelId) => {
    setSelectedGeminiModel(modelId);
    void getContentRepository().setSetting('pau_preferred_model', modelId);
  };
  const [pauResult, setPauResult] = useState<PauAnalysisResult | null>(null);
  const [isPauModalOpen, setIsPauModalOpen] = useState(false);

  // Sincronizar modelo preferido, prompt activo y último análisis PAU desde Supabase
  useEffect(() => {
    let mounted = true;
    const repo = getContentRepository();
    void (async () => {
      try {
        const [storedModel, pauState, syncedPrompts, activeId] = await Promise.all([
          repo.getSetting<AvailableGeminiModelId>('pau_preferred_model'),
          metadata.videoId ? repo.getPauVideoState(metadata.videoId) : Promise.resolve(null),
          syncPromptLibraryWithSupabase(),
          fetchActivePauPromptIdFromSupabase(),
        ]);
        if (!mounted) return;
        const filteredPau = syncedPrompts.filter((p) => p.group === 'Análisis PAU');
        setPauPrompts(
          filteredPau.length > 0
            ? filteredPau
            : INITIAL_DEFAULT_PROMPTS.filter((p) => p.group === 'Análisis PAU')
        );
        setActivePauPromptId(activeId);
        setSelectedPromptId(activeId);
        if (storedModel && AVAILABLE_GEMINI_MODELS.some((m) => m.id === storedModel)) {
          setSelectedGeminiModel(storedModel);
        }
        setPauResult(pauState?.latestAnalysis ?? null);
        setIsViewingPauResults(false);
      } catch {
        // Silencioso
      } finally {
        if (mounted) setIsLoadingPauPrompts(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [metadata.videoId]);

  // Comprobar análisis previo y abrir modal de confirmación
  const handleRequestPauAnalysis = async () => {
    try {
      const repo = getContentRepository();
      const prev = await repo.getPromptOutputsByVideo(metadata.videoId);
      if (prev && prev.length > 0) {
        setPreviousAnalysisInfo({
          dateText: new Date(prev[0].createdAt).toLocaleString('es-ES', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }),
        });
      } else {
        setPreviousAnalysisInfo(null);
      }
    } catch {
      setPreviousAnalysisInfo(null);
    }
    setIsConfirmModalOpen(true);
  };

  // Validar estrictamente que los comentarios pertenezcan al video actual
  const isCurrentVideoComments = commentsData?.videoId === metadata.videoId;
  const commentsList: YouTubeCommentItem[] = useMemo(() => {
    if (!isCurrentVideoComments || !commentsData?.comments) return [];
    return commentsData.comments;
  }, [isCurrentVideoComments, commentsData]);

  // Seleccionar automáticamente todos los comentarios al cargarse (sin límite de 100)
  const [prevCommentsCount, setPrevCommentsCount] = useState<number>(0);
  if (commentsList.length !== prevCommentsCount) {
    setPrevCommentsCount(commentsList.length);
    setSelectedCommentIds(new Set(commentsList.map((c) => c.id)));
  }

  // Filtrado y ordenamiento de comentarios
  const filteredComments = useMemo(() => {
    let result = [...commentsList];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (c) =>
          c.text.toLowerCase().includes(q) ||
          c.authorName.toLowerCase().includes(q) ||
          c.replies?.some(
            (r) =>
              r.text.toLowerCase().includes(q) ||
              r.authorName.toLowerCase().includes(q)
          )
      );
    }

    if (sortBy === 'relevance') {
      result.sort((a, b) => (b.likeCount || 0) - (a.likeCount || 0));
    } else if (sortBy === 'recent') {
      result.sort(
        (a, b) =>
          new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
      );
    } else if (sortBy === 'oldest') {
      result.sort(
        (a, b) =>
          new Date(a.publishedAt).getTime() - new Date(b.publishedAt).getTime()
      );
    }

    return result;
  }, [commentsList, searchQuery, sortBy]);

  // Manejo de checkboxes
  const toggleSelectComment = (id: string) => {
    setSelectedCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const isAllSelected =
    filteredComments.length > 0 &&
    filteredComments.every((c) => selectedCommentIds.has(c.id));

  const toggleSelectAll = () => {
    if (isAllSelected) {
      setSelectedCommentIds(new Set());
    } else {
      const allIds = new Set(filteredComments.map((c) => c.id));
      setSelectedCommentIds(allIds);
    }
  };

  // Toggle para expandir/colapsar respuestas
  const toggleExpandReplies = (commentId: string) => {
    setExpandedReplyThreads((prev) => {
      const next = new Set(prev);
      if (next.has(commentId)) {
        next.delete(commentId);
      } else {
        next.add(commentId);
      }
      return next;
    });
  };

  const handleCopyComment = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  // Obtener los comentarios a exportar (seleccionados o todos)
  const getCommentsForExport = (): YouTubeCommentItem[] => {
    if (selectedCommentIds.size > 0) {
      return commentsList.filter((c) => selectedCommentIds.has(c.id));
    }
    return commentsList;
  };

  const handleDownloadCsv = () => {
    const listToExport = getCommentsForExport();
    if (listToExport.length === 0) return;

    const headers = ['Tipo', 'ID', 'Autor', 'Fecha', 'Me Gusta', 'Respuestas', 'Texto'];
    const rows: string[] = [];

    listToExport.forEach((c) => {
      rows.push(
        [
          '"Comentario"',
          `"${c.id}"`,
          `"${c.authorName.replace(/"/g, '""')}"`,
          `"${new Date(c.publishedAt).toLocaleString('es-ES')}"`,
          c.likeCount,
          c.replyCount || 0,
          `"${c.text.replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`,
        ].join(',')
      );

      // Si tiene respuestas, incluirlas ordenadas
      if (c.replies && c.replies.length > 0) {
        c.replies.forEach((r) => {
          rows.push(
            [
              '"Respuesta"',
              `"${r.id}"`,
              `"${r.authorName.replace(/"/g, '""')}"`,
              `"${new Date(r.publishedAt).toLocaleString('es-ES')}"`,
              r.likeCount,
              0,
              `"${r.text.replace(/"/g, '""').replace(/[\r\n]+/g, ' ')}"`,
            ].join(',')
          );
        });
      }
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comentarios-${metadata.videoId}${selectedCommentIds.size > 0 ? '-seleccionados' : ''}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadJson = () => {
    const listToExport = getCommentsForExport();
    if (listToExport.length === 0) return;
    const blob = new Blob([JSON.stringify(listToExport, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comentarios-${metadata.videoId}${selectedCommentIds.size > 0 ? '-seleccionados' : ''}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTxt = () => {
    const listToExport = getCommentsForExport();
    if (listToExport.length === 0) return;
    const textContent = listToExport
      .map((c, idx) => {
        let block = `[${idx + 1}] ${c.authorName} (${new Date(c.publishedAt).toLocaleDateString('es-ES')}) — ${c.likeCount} likes:\n${c.text}\n`;
        if (c.replies && c.replies.length > 0) {
          block += `\n   Respuestas (${c.replies.length}):\n`;
          c.replies.forEach((r, rIdx) => {
            block += `   [${rIdx + 1}] ${r.authorName} (${new Date(r.publishedAt).toLocaleDateString('es-ES')}): ${r.text}\n`;
          });
        }
        return block;
      })
      .join('\n----------------------------------------\n\n');

    const blob = new Blob([textContent], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comentarios-${metadata.videoId}${selectedCommentIds.size > 0 ? '-seleccionados' : ''}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleRunPauAnalysis = async () => {
    if (commentsList.length === 0) return;
    setIsConfirmModalOpen(false);
    setIsAnalyzingPau(true);
    setPauError(null);

    try {
      const repo = getContentRepository();
      const [libraryPrompts, storedPrompt, activeId] = await Promise.all([
        syncPromptLibraryWithSupabase(),
        repo.getSetting<string>('pau_detector_prompt'),
        fetchActivePauPromptIdFromSupabase(),
      ]);
      const currentPrompt =
        libraryPrompts.find((p) => p.id === selectedPromptId) ||
        libraryPrompts.find((p) => p.id === 'prompt-pau-v2') ||
        libraryPrompts[0];

      let customPrompt: string | undefined = currentPrompt?.promptText;
      if (storedPrompt && storedPrompt.trim().length > 50 && selectedPromptId === activeId) {
        customPrompt = storedPrompt;
      }

      const payload = {
        comments: commentsList.map((c) => ({
          id: c.id,
          text: c.text,
          authorName: c.authorName,
          likeCount: c.likeCount,
        })),
        customPrompt,
        limit: pauLimit,
        selectedModel: selectedGeminiModel,
        videoTitle: metadata.title,
        videoId: metadata.videoId,
      };

      const res = await fetch('/api/gemini/analyze-comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Ocurrió un error al analizar los comentarios con Gemini.');
      }

      setPauResult(data.data);
      if (metadata.videoId) {
        await repo.savePauVideoState(metadata.videoId, { latestAnalysis: data.data });
      }

      // Guardar el registro en Supabase (Salidas prompt)
      try {
        const record: PromptExecutionRecord = {
          id: `output-${Date.now()}`,
          promptId: currentPrompt?.id || 'prompt-pau-v2',
          promptName: currentPrompt?.title || 'Detector de Problemas Urgentes PAU',
          promptVersion: currentPrompt?.version || 'v2.0',
          videoId: metadata.videoId,
          videoTitle: metadata.title,
          channelTitle: metadata.channelTitle,
          thumbnailUrl: metadata.thumbnails?.mq?.url || metadata.thumbnails?.default?.url,
          modelUsed: data.modelUsed || selectedGeminiModel,
          commentsCount: data.data.meta?.comentarios_analizados || commentsList.length,
          commentsSelectedQty: pauLimit,
          result: data.data,
          createdAt: Date.now(),
        };
        await repo.savePromptOutput(record);
      } catch (saveErr) {
        console.warn('Error saving prompt output in comments tab:', saveErr);
      }

      setShowPostAnalysisModal(true);
    } catch (err: any) {
      console.error('Error al analizar PAU:', err);
      setPauError(err.message || 'Error inesperado al conectar con Gemini.');
    } finally {
      setIsAnalyzingPau(false);
    }
  };

  if (isViewingPauResults && pauResult) {
    return (
      <div className="space-y-6">
        <PauContinuousView
          result={pauResult}
          videoTitle={metadata.title}
          videoId={metadata.videoId}
          onBack={() => setIsViewingPauResults(false)}
          backButtonText="Volver a los comentarios del video"
        />
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center space-y-3">
        <Loader2 className="h-8 w-8 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
        <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
          Descargando comentarios oficiales y respuestas de YouTube...
        </h3>
        <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md">
          Sincronizando los hilos de comentarios, respuestas anidadas y conteos de me gusta para el video actual.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-neutral-200/80 dark:border-white/10 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Comentarios del Video
            </h2>
            {commentsList.length > 0 && (() => {
              const sumWithReplies = commentsList.reduce(
                (sum, c) => sum + 1 + Math.max(c.replyCount || 0, c.replies?.length || 0),
                0
              );
              const metaCount = parseInt(String(metadata.commentCount || '0').replace(/[^\d]/g, ''), 10) || 0;
              const officialCount = Math.max(commentsData?.totalResults || 0, metaCount, sumWithReplies);
              return (
                <span className="text-xs font-mono font-medium text-[#606060] dark:text-[#AAAAAA] tabular-nums">
                  ({officialCount} totales · {commentsList.length} hilos)
                </span>
              );
            })()}
          </div>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA] mt-0.5">
            Selecciona con casillas los comentarios deseados, visualiza hilos de respuestas y exporta en CSV, JSON o TXT.
          </p>
        </div>

        {/* Botones de acción y descarga */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={onFetchComments}
            disabled={isLoading}
            className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#272727] px-3.5 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-white dark:hover:bg-[#3F3F3F] transition-colors shadow-2xs cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{commentsList.length > 0 ? 'Actualizar' : 'Cargar Comentarios'}</span>
          </button>

          {commentsList.length > 0 && (
            <>
              <button
                onClick={handleDownloadCsv}
                className="flex items-center gap-1.5 rounded-xl bg-[#1C1C1C] hover:bg-[#2E2E2E] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] text-white dark:text-[#0F0F0F] px-3.5 py-2 text-xs font-semibold transition-colors shadow-2xs cursor-pointer"
                title={
                  selectedCommentIds.size > 0
                    ? `Descargar ${selectedCommentIds.size} comentarios seleccionados en CSV`
                    : 'Descargar todos los comentarios en CSV'
                }
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>
                  Descargar CSV {selectedCommentIds.size > 0 ? `(${selectedCommentIds.size})` : ''}
                </span>
              </button>

              <button
                onClick={handleDownloadJson}
                className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-white dark:border-white/10 dark:bg-[#272727] px-2.5 py-2 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:text-[#0F0F0F] hover:bg-[#FAFAFA] dark:hover:bg-[#3F3F3F] dark:hover:text-white transition-colors shadow-2xs cursor-pointer"
                title={
                  selectedCommentIds.size > 0
                    ? `Descargar ${selectedCommentIds.size} comentarios en JSON`
                    : 'Descargar JSON completo'
                }
              >
                <Download className="h-3.5 w-3.5" />
                <span>.JSON {selectedCommentIds.size > 0 ? `(${selectedCommentIds.size})` : ''}</span>
              </button>

              <button
                onClick={handleDownloadTxt}
                className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-white dark:border-white/10 dark:bg-[#272727] px-2.5 py-2 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:text-[#0F0F0F] hover:bg-[#FAFAFA] dark:hover:bg-[#3F3F3F] dark:hover:text-white transition-colors shadow-2xs cursor-pointer"
                title="Descargar archivo .txt"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>.TXT</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Aviso de API Key si no está configurada */}
      {!hasApiKey && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4.5 dark:border-amber-900/40 dark:bg-amber-950/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start gap-3">
            <Key className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
            <div className="space-y-0.5">
              <h4 className="text-xs font-bold text-amber-900 dark:text-amber-300 font-heading">
                Clave de YouTube Data API v3 para comentarios y respuestas
              </h4>
              <p className="text-xs text-amber-800/80 dark:text-amber-400/80 leading-relaxed">
                Para descargar comentarios oficiales y todas sus respuestas anidadas, ingresa tu clave gratuita en Configuración.
              </p>
            </div>
          </div>
          <button
            onClick={onOpenSettings}
            className="rounded-xl bg-amber-600 hover:bg-amber-500 text-white px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors shadow-2xs cursor-pointer"
          >
            Abrir Configuración
          </button>
        </div>
      )}

      {/* Estado vacío antes de cargar los comentarios del video actual */}
      {commentsList.length === 0 && !isLoading ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-12 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs border border-black/[0.08] dark:border-white/10">
            <MessageSquare className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Descargar comentarios de &quot;{metadata.title}&quot;
            </h3>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
              Haz clic en el botón para consultar y extraer los comentarios y respuestas reales de este video.
            </p>
          </div>
          <button
            onClick={onFetchComments}
            className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-medium text-white shadow-xs hover:shadow-md transition-all cursor-pointer"
          >
            <MessageSquare className="h-4 w-4" />
            <span>Descargar Comentarios del Video</span>
          </button>
        </div>
      ) : (
        <>
          {/* Banner de Análisis con IA - Detector de Problemas Urgentes PAU */}
          <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8F8] p-5 dark:border-white/10 dark:bg-[#181818] shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="space-y-1.5 max-w-xl">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#0F0F0F] text-white dark:bg-[#CC0000] shadow-xs">
                  <Sparkles className="h-4 w-4" />
                </span>
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  Detector de Problemas Urgentes PAU (IA)
                </h3>
                <span className="rounded-full bg-[#E5E5E5] dark:bg-[#272727] px-2.5 py-0.5 text-[10px] font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  {AVAILABLE_GEMINI_MODELS.find((m) => m.id === selectedGeminiModel)?.shortName || 'Gemini'}
                </span>
              </div>
              <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                Analiza los comentarios limpios para extraer el Avatar, problema urgente, emoción raíz, miedos, deseos, citas textuales y oportunidades PAU ($5 - $47 USD).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {/* Selector de Prompt y Versión PAU */}
              <div className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-1.5 dark:border-white/10 dark:bg-[#121212] shadow-2xs">
                <Sparkles className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">Prompt:</span>
                <select
                  value={selectedPromptId}
                  onChange={(e) => setSelectedPromptId(e.target.value)}
                  disabled={isAnalyzingPau || isLoadingPauPrompts}
                  className="bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer pr-1"
                >
                  {pauPrompts.map((p) => (
                    <option key={p.id} value={p.id} className="dark:bg-[#212121] dark:text-[#F1F1F1]">
                      {p.title} ({p.version || 'v2.0'}) {p.id === activePauPromptId ? '★' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Desplegable de Modelos Disponibles */}
              <div className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-1.5 dark:border-white/10 dark:bg-[#121212] shadow-2xs">
                <Cpu className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">Modelo:</span>
                <select
                  value={selectedGeminiModel}
                  onChange={(e) => handleSelectModel(e.target.value as AvailableGeminiModelId)}
                  disabled={isAnalyzingPau}
                  className="bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none cursor-pointer pr-1"
                >
                  {AVAILABLE_GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id} className="dark:bg-[#212121] dark:text-[#F1F1F1]">
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Selector de cantidad: 200, 500, 1000, 3000, 5000 o Todos */}
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-neutral-200 bg-white p-1 dark:border-white/10 dark:bg-[#121212] shadow-2xs">
                <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] px-2">
                  Cantidad:
                </span>
                {([200, 500, 1000, 3000, 5000, 'all'] as const).map((qty) => (
                  <button
                    key={qty}
                    type="button"
                    onClick={() => setPauLimit(qty)}
                    disabled={isAnalyzingPau}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                      pauLimit === qty
                        ? 'bg-[#0F0F0F] text-white shadow-2xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                        : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                    }`}
                  >
                    {qty === 'all' ? 'Todos' : qty}
                  </button>
                ))}
              </div>

              {/* Botón Ver guardado si existe */}
              {pauResult && (
                <button
                  type="button"
                  onClick={() => setIsViewingPauResults(true)}
                  disabled={isAnalyzingPau}
                  className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white dark:border-white/10 dark:bg-[#272727] px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] transition-colors shadow-2xs cursor-pointer"
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Ver análisis PAU</span>
                </button>
              )}

              {/* Botón Principal Analizar con IA */}
              <button
                type="button"
                onClick={handleRequestPauAnalysis}
                disabled={isAnalyzingPau}
                className="flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2 text-xs font-medium transition-all shadow-xs hover:shadow-md cursor-pointer disabled:opacity-60"
              >
                {isAnalyzingPau ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Analizando con Gemini...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>✨ Analizar comentarios con IA</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Banner de error de análisis si ocurrió */}
          {pauError && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4 dark:border-[#FF8983]/30 dark:bg-[#2A1517] flex items-start justify-between gap-3 shadow-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-[#FF8983] mt-0.5 shrink-0" />
                <div className="space-y-0.5">
                  <h4 className="text-xs font-bold text-rose-900 dark:text-[#F1F1F1] font-heading">
                    No se pudo completar el análisis con IA
                  </h4>
                  <p className="text-xs text-rose-800/90 dark:text-[#FF8983] leading-relaxed">
                    {pauError}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleRunPauAnalysis}
                className="rounded-xl bg-rose-600 hover:bg-rose-500 dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-3.5 py-1.5 text-xs font-semibold transition-colors shrink-0 shadow-2xs"
              >
                Reintentar
              </button>
            </div>
          )}

          {/* Barra de selección por lotes y filtros */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#181818] shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            {/* Lado izquierdo: Seleccionar todos y contador */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-[#FAFAFA] dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                {isAllSelected ? (
                  <CheckSquare className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                ) : (
                  <Square className="h-4 w-4 text-[#606060] dark:text-[#AAAAAA]" />
                )}
                <span>{isAllSelected ? 'Deseleccionar todos' : `Seleccionar todos (${filteredComments.length})`}</span>
              </button>

              <span className="text-xs text-[#606060] dark:text-[#AAAAAA] font-mono">
                <strong className="text-[#0F0F0F] dark:text-[#F1F1F1]">{selectedCommentIds.size}</strong>{' '}
                seleccionados de {filteredComments.length}
              </span>

              {selectedCommentIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCommentIds(new Set())}
                  className="text-xs text-[#065FD4] hover:underline dark:text-[#3EA6FF] font-medium cursor-pointer"
                >
                  Limpiar selección
                </button>
              )}
            </div>

            {/* Lado derecho: Buscador de texto y orden */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative w-full sm:w-64">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-[#606060] dark:text-[#AAAAAA]">
                  <Search className="h-3.5 w-3.5" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar comentario o autor..."
                  className="w-full rounded-full border border-[#CCCCCC] bg-white dark:border-[#303030] dark:bg-[#121212] py-1.5 pl-9 pr-3 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] placeholder-[#606060]/70 dark:placeholder-[#AAAAAA] focus:border-[#1C62B9] dark:focus:border-[#1C62B9] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-1 bg-[#F5F5F5] dark:bg-[#121212] p-1 rounded-xl border border-neutral-200/60 dark:border-white/10 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setSortBy('relevance')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    sortBy === 'relevance'
                      ? 'bg-white text-[#0F0F0F] shadow-xs dark:bg-[#272727] dark:text-[#F1F1F1]'
                      : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  Principales (Destacados)
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy('recent')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    sortBy === 'recent'
                      ? 'bg-white text-[#0F0F0F] shadow-xs dark:bg-[#272727] dark:text-[#F1F1F1]'
                      : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  Más recientes
                </button>
                <button
                  type="button"
                  onClick={() => setSortBy('oldest')}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    sortBy === 'oldest'
                      ? 'bg-white text-[#0F0F0F] shadow-xs dark:bg-[#272727] dark:text-[#F1F1F1]'
                      : 'text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  Más antiguos
                </button>
              </div>
            </div>
          </div>

          {/* Listado de comentarios con selección y respuestas anidadas */}
          <div className="space-y-3 max-h-[650px] overflow-y-auto pr-1">
            {filteredComments.length > 0 ? (
              filteredComments.map((comment) => {
                const isSelected = selectedCommentIds.has(comment.id);
                const isExpanded = expandedReplyThreads.has(comment.id);
                const hasReplies = Boolean(comment.replies && comment.replies.length > 0);
                const replyCount = comment.replyCount || comment.replies?.length || 0;

                return (
                  <div
                    key={comment.id}
                    className={`rounded-2xl border transition-all p-4 space-y-3 ${
                      isSelected
                        ? 'border-black/[0.18] bg-[#F8F8F8] dark:border-white/25 dark:bg-[#212121] shadow-xs'
                        : 'border-neutral-200/90 bg-white hover:border-neutral-300 dark:border-white/10 dark:bg-[#181818] dark:hover:border-white/20 shadow-2xs'
                    }`}
                  >
                    {/* Fila superior: Checkbox, Autor, Fecha y Copiar */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        {/* Checkbox de selección a la izquierda */}
                        <button
                          type="button"
                          onClick={() => toggleSelectComment(comment.id)}
                          className="mt-1 text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] cursor-pointer transition-colors"
                          title={isSelected ? 'Deseleccionar comentario' : 'Seleccionar comentario'}
                        >
                          {isSelected ? (
                            <CheckSquare className="h-4.5 w-4.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                          ) : (
                            <Square className="h-4.5 w-4.5 text-neutral-400 dark:text-[#717171]" />
                          )}
                        </button>

                        {/* Avatar y Autor */}
                        <div className="flex items-center gap-2.5">
                          {comment.authorProfileImageUrl ? (
                            <img
                              src={comment.authorProfileImageUrl}
                              alt={comment.authorName}
                              referrerPolicy="no-referrer"
                              className="h-8 w-8 rounded-full object-cover border border-neutral-200 dark:border-white/10"
                            />
                          ) : (
                            <div className="h-8 w-8 rounded-full bg-neutral-100 dark:bg-[#272727] flex items-center justify-center text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                              {comment.authorName.slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                                {comment.authorName}
                              </h4>
                              {comment.isPinned && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-[#606060] dark:text-[#CCCCCC]">
                                  <Pin className="h-2.5 w-2.5" />
                                  <span>Fijado</span>
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] font-mono">
                              {formatDateSafe(comment.publishedAt)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Botón copiar comentario */}
                      <button
                        onClick={() => handleCopyComment(comment.text, comment.id)}
                        className="text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] p-1 rounded-md transition-colors cursor-pointer"
                        title="Copiar texto del comentario"
                      >
                        {copiedId === comment.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>

                    {/* Texto del comentario */}
                    <div className="pl-7">
                      <p className="text-xs text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed whitespace-pre-wrap break-words">
                        <FormattedYouTubeText
                          text={comment.text}
                          detectTimestamps
                          showExternalIcon
                        />
                      </p>

                      {/* Metadatos inferiores: Likes y Botón de respuestas */}
                      <div className="flex items-center gap-4 pt-2.5 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                        <div className="flex items-center gap-1 font-mono tabular-nums">
                          <ThumbsUp className="h-3 w-3 text-[#606060] dark:text-[#AAAAAA]" />
                          <span>{comment.likeCount} likes</span>
                        </div>

                        {replyCount > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleExpandReplies(comment.id)}
                            className="flex items-center gap-1 font-medium text-[#065FD4] hover:underline dark:text-[#3EA6FF] cursor-pointer"
                          >
                            <MessageCircle className="h-3 w-3" />
                            <span>
                              {isExpanded ? 'Ocultar respuestas' : `Ver ${replyCount} respuestas`}
                            </span>
                            {isExpanded ? (
                              <ChevronUp className="h-3 w-3" />
                            ) : (
                              <ChevronDown className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>

                      {/* Respuestas anidadas (hilo desplegado) */}
                      {isExpanded && (
                        <div className="mt-3.5 space-y-2.5 border-l-2 border-black/[0.12] dark:border-white/15 pl-3.5 py-1">
                          {comment.replies && comment.replies.length > 0 ? (
                            comment.replies.map((reply: YouTubeCommentReply) => (
                              <div
                                key={reply.id}
                                className="rounded-xl bg-[#FAFAFA] dark:bg-[#272727] p-2.5 space-y-1.5 border border-neutral-200/50 dark:border-white/10"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <CornerDownRight className="h-3 w-3 text-[#606060] dark:text-[#AAAAAA] shrink-0" />
                                    {reply.authorProfileImageUrl ? (
                                      <img
                                        src={reply.authorProfileImageUrl}
                                        alt={reply.authorName}
                                        referrerPolicy="no-referrer"
                                        className="h-5 w-5 rounded-full object-cover"
                                      />
                                    ) : (
                                      <div className="h-5 w-5 rounded-full bg-neutral-200 dark:bg-[#3F3F3F] flex items-center justify-center text-[9px] font-bold dark:text-[#F1F1F1]">
                                        {reply.authorName.slice(0, 1)}
                                      </div>
                                    )}
                                    <span className="text-[11px] font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                                      {reply.authorName}
                                    </span>
                                    <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA] font-mono">
                                      {formatDateSafe(reply.publishedAt)}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1 text-[10px] text-[#606060] dark:text-[#AAAAAA] font-mono">
                                    <ThumbsUp className="h-2.5 w-2.5" />
                                    <span>{reply.likeCount}</span>
                                  </div>
                                </div>

                                <p className="text-xs text-[#0F0F0F] dark:text-[#F1F1F1] pl-5 leading-relaxed whitespace-pre-wrap break-words">
                                  <FormattedYouTubeText
                                    text={reply.text}
                                    detectTimestamps
                                    showExternalIcon
                                  />
                                </p>
                              </div>
                            ))
                          ) : (
                            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] italic py-1">
                              No hay respuestas directas devueltas por la API para este hilo.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="py-12 text-center text-xs text-[#606060] dark:text-[#AAAAAA] rounded-2xl border border-dashed border-neutral-200 dark:border-white/10">
                No se encontraron comentarios que coincidan con &quot;{searchQuery}&quot;.
              </div>
            )}
          </div>
        </>
      )}

      {/* Toast Flotante PAU */}
      {pauToastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl bg-[#1C1C1C] dark:bg-[#212121] text-white px-4 py-3 text-xs font-semibold shadow-xl border border-white/10 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{pauToastMessage}</span>
        </div>
      )}

      {/* Modal Seguro de Confirmación Previo al Análisis */}
      {isConfirmModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-lg rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl space-y-4 dark:border-white/10 dark:bg-[#212121]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                <Sparkles className="h-5 w-5" />
              </div>
              <div className="space-y-1.5 flex-1">
                <h4 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  ¿Confirmar análisis de comentarios con IA?
                </h4>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Estás a punto de enviar comentarios a Gemini con el modelo{' '}
                  <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-semibold">
                    {AVAILABLE_GEMINI_MODELS.find((m) => m.id === selectedGeminiModel)?.name || selectedGeminiModel}
                  </strong>.
                </p>

                <div className="rounded-xl border border-neutral-200 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#181818] p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between text-[#606060] dark:text-[#AAAAAA]">
                    <span>Prompt y Versión:</span>
                    <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-mono text-xs">
                      {pauPrompts.find((p) => p.id === selectedPromptId)?.title || 'Detector PAU'}{' '}
                      <span className="text-[#065FD4] dark:text-[#3EA6FF] font-bold">
                        ({pauPrompts.find((p) => p.id === selectedPromptId)?.version || 'v2.0'})
                      </span>
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[#606060] dark:text-[#AAAAAA]">
                    <span>Cantidad seleccionada:</span>
                    <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-mono">
                      {pauLimit === 'all' ? 'Todos los comentarios disponibles' : `Primeros ${pauLimit} comentarios`}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between text-[#606060] dark:text-[#AAAAAA]">
                    <span>Filtros aplicados:</span>
                    <span className="text-[#0F0F0F] dark:text-[#F1F1F1]">Limpieza de spam, links y duplicados</span>
                  </div>
                </div>

                {previousAnalysisInfo && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                    <p className="leading-relaxed">
                      Ya realizaste un análisis previo de este video el <strong>{previousAnalysisInfo.dateText}</strong>. ¿Deseas volver a hacerlo? Al confirmar, se guardará como un nuevo registro fechado en <strong>Salidas prompt</strong>.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-neutral-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => setIsConfirmModalOpen(false)}
                className="rounded-full border border-neutral-200 bg-white px-4 py-2 text-xs font-medium text-[#0F0F0F] hover:bg-[#F2F2F2] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleRunPauAnalysis}
                className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2 text-xs font-medium transition-all shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Confirmar y Analizar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Post-Análisis: Ver ahora o Ver después */}
      {showPostAnalysisModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl space-y-4 dark:border-white/10 dark:bg-[#212121] text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 dark:bg-emerald-950/70 dark:text-emerald-400 shadow-xs">
              <CheckCircle2 className="h-6 w-6" />
            </div>

            <div className="space-y-1.5">
              <h4 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                ¡Análisis de comentarios realizado con éxito!
              </h4>
              <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed max-w-sm mx-auto">
                El Detector PAU ha estructurado el avatar del cliente ideal, los dolores reales y las oportunidades comerciales para este video. El resultado ya quedó guardado en tu base de datos local.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-3 border-t border-neutral-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => {
                  setShowPostAnalysisModal(false);
                  showPauToast('Análisis guardado en Salidas prompt para consultar cuando desees');
                }}
                className="w-full sm:w-auto rounded-xl border border-neutral-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#606060] hover:bg-neutral-50 hover:text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                Ver después
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPostAnalysisModal(false);
                  setIsViewingPauResults(true);
                }}
                className="w-full sm:w-auto flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2.5 text-xs font-medium transition-all shadow-xs hover:shadow-md cursor-pointer"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Ver ahora</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dedicado del Detector PAU con Gemini (Fallback) */}
      <PauDetectorModal
        isOpen={isPauModalOpen}
        onClose={() => setIsPauModalOpen(false)}
        result={pauResult}
        onRetry={handleRequestPauAnalysis}
        videoTitle={metadata.title}
        videoId={metadata.videoId}
      />
    </div>
  );
}
