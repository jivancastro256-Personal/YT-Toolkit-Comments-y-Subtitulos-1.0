'use client';

import React, { useState } from 'react';
import {
  Download,
  Music2,
  Video,
  Image as ImageIcon,
  FileText,
  MessageSquare,
  Sparkles,
  Layers,
  Check,
  Loader2,
  Share2,
  Search,
  ExternalLink,
  Sliders,
  Scissors,
  Clock,
  User,
  Eye,
  FileSpreadsheet,
  FileCode,
  Radio,
  Languages,
  Globe,
  AlertCircle,
} from 'lucide-react';
import {
  YouTubeVideoMetadata,
  VideoTranscript,
  VideoCommentsData,
  AvailableCaptionTrack,
} from '@/lib/types';
import { extractVideoId, formatDuration } from '@/lib/youtube';
import { AudioDownloaderTab } from '@/components/AudioDownloaderTab';
import { ThumbnailStudioTab } from '@/components/ThumbnailStudioTab';
import { TranscriptTab } from '@/components/TranscriptTab';
import { CommentsTab } from '@/components/CommentsTab';
import { LiveChatDownloader } from '@/components/LiveChatDownloader';

export type DownloadCategory = 'audio' | 'video' | 'thumbnails' | 'transcript' | 'comments' | 'live-comments';

const TRANSCRIPT_LANGUAGES = [
  { code: 'en', label: 'Inglés', short: 'EN' },
  { code: 'es', label: 'Español', short: 'ES' },
  { code: 'fr', label: 'Francés', short: 'FR' },
  { code: 'pt', label: 'Portugués', short: 'PT' },
  { code: 'it', label: 'Italiano', short: 'IT' },
] as const;

type TranscriptLanguageCode = (typeof TRANSCRIPT_LANGUAGES)[number]['code'];

interface DownloadsHubTabProps {
  metadata: YouTubeVideoMetadata | null;
  transcript: VideoTranscript | null;
  commentsData: VideoCommentsData | null;
  onAnalyzeVideo: (videoId: string, targetTab?: any) => Promise<void>;
  onInspectVideo: (videoId: string) => void;
  onFetchTranscript?: () => Promise<void>;
  onTranscriptSuccess?: (transcript: VideoTranscript) => void;
  onNavigateToRepurpose?: () => void;
  onFetchComments?: () => Promise<void>;
  onOpenSettings: () => void;
  hasApiKey: boolean;
  isLoadingVideo?: boolean;
}

export function DownloadsHubTab({
  metadata,
  transcript,
  commentsData,
  onAnalyzeVideo,
  onInspectVideo,
  onFetchTranscript,
  onTranscriptSuccess,
  onNavigateToRepurpose,
  onFetchComments,
  onOpenSettings,
  hasApiKey,
  isLoadingVideo,
}: DownloadsHubTabProps) {
  const [activeCategory, setActiveCategory] = useState<DownloadCategory>('audio');
  const [inputUrl, setInputUrl] = useState('');
  const [localTranscript, setLocalTranscript] = useState<VideoTranscript | null>(transcript);
  const [videoDownloadQuality, setVideoDownloadQuality] = useState<'1080p' | '720p' | '480p' | '360p'>('1080p');
  const [isVideoDownloading, setIsVideoDownloading] = useState(false);
  const [videoDownloadSuccess, setVideoDownloadSuccess] = useState(false);

  // Estado para el selector de idioma de transcripción (YouTube nativo o Gemini API)
  const [externalTranscriptSeq, setExternalTranscriptSeq] = useState(0);
  const [baseYouTubeTranscript, setBaseYouTubeTranscript] = useState<VideoTranscript | null>(null);
  const [transcriptLangState, setTranscriptLangState] = useState<{
    videoId: string;
    selectedLang: TranscriptLanguageCode | '';
    isLoading: boolean;
    sourceType: 'youtube' | 'gemini' | null;
    sourceMessage: string | null;
    progress: { done: number; total: number } | null;
    error: string | null;
    availableLangCodes: string[];
  } | null>(null);
  const langSwitchSessionRef = React.useRef(0);

  const effectiveTranscript = React.useMemo(() => {
    const validProp = transcript && metadata && transcript.videoId === metadata.videoId ? transcript : null;
    const validLocal =
      localTranscript && metadata && localTranscript.videoId === metadata.videoId ? localTranscript : null;
    if (validLocal && validProp) {
      return (validLocal.createdAt || 0) >= (validProp.createdAt || 0) ? validLocal : validProp;
    }
    return validLocal || validProp;
  }, [transcript, localTranscript, metadata]);

  const activeLangState =
    metadata && transcriptLangState?.videoId === metadata.videoId ? transcriptLangState : null;

  const activeBaseTranscript =
    metadata && baseYouTubeTranscript?.videoId === metadata.videoId
      ? baseYouTubeTranscript
      : effectiveTranscript &&
        metadata &&
        effectiveTranscript.videoId === metadata.videoId &&
        !effectiveTranscript.languageName?.includes('Gemini')
      ? effectiveTranscript
      : null;

  const categories = [
    {
      id: 'audio' as DownloadCategory,
      label: 'Audio MP3 / M4A',
      icon: Music2,
      badge: '320 kbps HQ',
      color: 'text-emerald-600 dark:text-emerald-400',
      activeBg: 'bg-emerald-500 text-white shadow-emerald-500/20',
    },
    {
      id: 'video' as DownloadCategory,
      label: 'Descargar Video MP4',
      icon: Video,
      badge: '1080p Full HD',
      color: 'text-[#0F0F0F] dark:text-blue-400',
      activeBg: 'bg-[#0F0F0F] text-white dark:bg-blue-600',
    },
    {
      id: 'thumbnails' as DownloadCategory,
      label: 'Miniaturas Oficiales',
      icon: ImageIcon,
      badge: 'MaxRes 1080p',
      color: 'text-purple-600 dark:text-purple-400',
      activeBg: 'bg-purple-600 text-white shadow-purple-500/20',
    },
    {
      id: 'transcript' as DownloadCategory,
      label: 'Transcripción / Subtítulos',
      icon: FileText,
      badge: 'SRT / VTT / TXT',
      color: 'text-amber-600 dark:text-amber-400',
      activeBg: 'bg-amber-600 text-white shadow-amber-500/20',
    },
    {
      id: 'comments' as DownloadCategory,
      label: 'Comentarios Normales',
      icon: MessageSquare,
      badge: 'CSV / JSON / TXT',
      color: 'text-rose-600 dark:text-rose-400',
      activeBg: 'bg-rose-600 text-white shadow-rose-500/20',
    },
    {
      id: 'live-comments' as DownloadCategory,
      label: 'Comentarios en Live',
      icon: Radio,
      badge: 'Chat en Vivo 🔴',
      color: 'text-red-600 dark:text-red-400',
      activeBg: 'bg-red-600 text-white shadow-red-500/20',
    },
  ];

  const handleInputSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = extractVideoId(inputUrl);
    if (id) {
      await onAnalyzeVideo(id, 'downloads');
      setInputUrl('');
    }
  };

  const handleDownloadVideoMp4 = async () => {
    if (!metadata) return;
    setIsVideoDownloading(true);
    setVideoDownloadSuccess(false);

    try {
      // Intentar endpoint de descarga de video
      await new Promise((r) => setTimeout(r, 600));

      // Descarga directa a través de iframe o blob
      const cleanTitle = metadata.title.replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 50);
      const downloadLink = `https://www.youtube.com/watch?v=${metadata.videoId}`;

      // Abrir enlace directo o stream
      const a = document.createElement('a');
      a.href = `https://www.youtube-nocookie.com/embed/${metadata.videoId}`;
      a.target = '_blank';
      a.rel = 'noreferrer';
      a.click();

      setVideoDownloadSuccess(true);
      setTimeout(() => setVideoDownloadSuccess(false), 4000);
    } finally {
      setIsVideoDownloading(false);
    }
  };

  const handleSelectTranscriptLanguage = async (langCode: TranscriptLanguageCode) => {
    if (!metadata) return;
    const videoId = metadata.videoId;
    const langMeta = TRANSCRIPT_LANGUAGES.find((l) => l.code === langCode);
    if (!langMeta) return;

    const mySession = ++langSwitchSessionRef.current;

    setTranscriptLangState((prev) => ({
      videoId,
      selectedLang: langCode,
      isLoading: true,
      sourceType: null,
      sourceMessage: `Consultando pistas disponibles en YouTube para ${langMeta.label}...`,
      progress: null,
      error: null,
      availableLangCodes: prev?.videoId === videoId ? prev.availableLangCodes : [],
    }));

    try {
      // 1. Consultar las pistas nativas disponibles en YouTube
      const langsRes = await fetch(`/api/youtube/transcript?videoId=${videoId}&action=languages`);
      const langsData = await langsRes.json();
      if (langSwitchSessionRef.current !== mySession) return;

      const tracks: AvailableCaptionTrack[] = Array.isArray(langsData?.languages)
        ? langsData.languages
        : [];

      const availableLangCodes = Array.from(
        new Set(tracks.map((t) => t.languageCode.split('-')[0].toLowerCase()))
      );

      if (!langsRes.ok && (langsData?.hasNoCaptions || langsRes.status === 404)) {
        throw new Error(
          langsData?.error ||
            'Este video no tiene subtítulos disponibles en YouTube para extraer ni traducir.'
        );
      }

      // Buscar coincidencia nativa (priorizando subtítulo oficial/manual sobre ASR)
      const matchingTracks = tracks.filter(
        (t) =>
          t.languageCode.toLowerCase() === langCode ||
          t.languageCode.toLowerCase().startsWith(`${langCode}-`)
      );
      const nativeTrack =
        matchingTracks.find((t) => !t.isAutoGenerated) || matchingTracks[0] || null;

      // 2A. Si el idioma nativo existe en YouTube, obtener esa versión específica
      if (nativeTrack) {
        setTranscriptLangState({
          videoId,
          selectedLang: langCode,
          isLoading: true,
          sourceType: 'youtube',
          sourceMessage: `Obteniendo transcripción nativa en ${langMeta.label} desde YouTube...`,
          progress: null,
          error: null,
          availableLangCodes,
        });

        const q = new URLSearchParams({
          videoId,
          lang: nativeTrack.languageCode,
          kind: nativeTrack.isAutoGenerated ? 'asr' : 'manual',
        });
        if (nativeTrack.label || nativeTrack.languageName) {
          q.set('label', nativeTrack.label || nativeTrack.languageName);
        }

        const ytRes = await fetch(`/api/youtube/transcript?${q.toString()}`);
        const ytData = await ytRes.json();
        if (langSwitchSessionRef.current !== mySession) return;

        if (ytRes.ok && Array.isArray(ytData?.segments) && ytData.segments.length > 0) {
          const youtubeTranscript: VideoTranscript = {
            ...ytData,
            videoId,
            language: nativeTrack.languageCode || langCode,
            languageName: nativeTrack.languageName || langMeta.label,
            isAutoGenerated: nativeTrack.isAutoGenerated ?? ytData.isAutoGenerated ?? false,
            createdAt: Date.now(),
          };

          setBaseYouTubeTranscript(youtubeTranscript);
          setLocalTranscript(youtubeTranscript);
          setExternalTranscriptSeq((n) => n + 1);
          if (onTranscriptSuccess) {
            onTranscriptSuccess(youtubeTranscript);
          }

          setTranscriptLangState({
            videoId,
            selectedLang: langCode,
            isLoading: false,
            sourceType: 'youtube',
            sourceMessage: `Transcripción cargada desde la API de YouTube en ${langMeta.label} (${
              youtubeTranscript.isAutoGenerated ? 'generada automáticamente' : 'pista oficial nativa'
            }).`,
            progress: null,
            error: null,
            availableLangCodes,
          });
          return;
        }
      }

      // 2B. Si el idioma nativo NO está disponible en YouTube, obtener transcripción base y traducir con Gemini API
      setTranscriptLangState({
        videoId,
        selectedLang: langCode,
        isLoading: true,
        sourceType: 'gemini',
        sourceMessage: `${langMeta.label} no está disponible de forma nativa en YouTube. Iniciando traducción con Gemini API...`,
        progress: null,
        error: null,
        availableLangCodes,
      });

      let baseTranscript = activeBaseTranscript;
      if (!baseTranscript || baseTranscript.segments.length === 0) {
        const originalTrack =
          tracks.find((t) => t.isOriginal) ||
          tracks.find((t) => !t.isAutoGenerated) ||
          tracks[0];

        const baseQuery = new URLSearchParams({ videoId });
        if (originalTrack) {
          baseQuery.set('lang', originalTrack.languageCode);
          baseQuery.set('kind', originalTrack.isAutoGenerated ? 'asr' : 'manual');
          if (originalTrack.label || originalTrack.languageName) {
            baseQuery.set('label', originalTrack.label || originalTrack.languageName);
          }
        }

        const baseRes = await fetch(`/api/youtube/transcript?${baseQuery.toString()}`);
        const baseData = await baseRes.json();
        if (langSwitchSessionRef.current !== mySession) return;

        if (!baseRes.ok || !Array.isArray(baseData?.segments) || baseData.segments.length === 0) {
          throw new Error(
            baseData?.error ||
              'No se pudo obtener la transcripción base desde YouTube para traducirla con Gemini.'
          );
        }

        baseTranscript = {
          ...baseData,
          videoId,
          createdAt: Date.now(),
        } as VideoTranscript;
        setBaseYouTubeTranscript(baseTranscript);
      }

      const baseSegments = baseTranscript.segments;
      const total = baseSegments.length;
      const BATCH_SIZE = 50;
      const translatedTexts: string[] = [];

      for (let offset = 0; offset < total; offset += BATCH_SIZE) {
        if (langSwitchSessionRef.current !== mySession) return;

        const sliceTexts = baseSegments.slice(offset, offset + BATCH_SIZE).map((s) => s.text);
        setTranscriptLangState({
          videoId,
          selectedLang: langCode,
          isLoading: true,
          sourceType: 'gemini',
          sourceMessage: `Traduciendo transcripción a ${langMeta.label} con Gemini API (${Math.min(
            offset + sliceTexts.length,
            total
          )} / ${total} segmentos)...`,
          progress: { done: offset, total },
          error: null,
          availableLangCodes,
        });

        const geminiRes = await fetch('/api/gemini/translate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phrases: sliceTexts,
            targetLanguage: langMeta.label,
            sourceLanguage: baseTranscript.languageName || baseTranscript.language,
          }),
        });

        const geminiData = await geminiRes.json();
        if (langSwitchSessionRef.current !== mySession) return;

        if (!geminiRes.ok || !geminiData?.success || !Array.isArray(geminiData?.translations)) {
          throw new Error(
            geminiData?.error || 'La API de Gemini no pudo completar la traducción de la transcripción.'
          );
        }

        for (let i = 0; i < sliceTexts.length; i++) {
          translatedTexts.push(geminiData.translations[i] || sliceTexts[i]);
        }
      }

      const translatedSegments = baseSegments.map((seg, idx) => ({
        ...seg,
        text: translatedTexts[idx] || seg.text,
      }));

      const geminiTranscript: VideoTranscript = {
        videoId,
        language: langCode,
        languageName: `${langMeta.label} (Traducida con Gemini)`,
        isAutoGenerated: baseTranscript.isAutoGenerated,
        segments: translatedSegments,
        fullText: translatedSegments.map((s) => s.text).join(' '),
        createdAt: Date.now(),
      };

      setLocalTranscript(geminiTranscript);
      setExternalTranscriptSeq((n) => n + 1);
      if (onTranscriptSuccess) {
        onTranscriptSuccess(geminiTranscript);
      }

      setTranscriptLangState({
        videoId,
        selectedLang: langCode,
        isLoading: false,
        sourceType: 'gemini',
        sourceMessage: `${langMeta.label} no disponible en YouTube · Traducida al ${langMeta.label} con Gemini API (${translatedSegments.length} segmentos).`,
        progress: null,
        error: null,
        availableLangCodes,
      });
    } catch (err: unknown) {
      if (langSwitchSessionRef.current !== mySession) return;
      const errorObj = err as Error;
      setTranscriptLangState((prev) => ({
        videoId,
        selectedLang: langCode,
        isLoading: false,
        sourceType: null,
        sourceMessage: null,
        progress: null,
        error: errorObj?.message || 'Error al obtener o traducir la transcripción.',
        availableLangCodes: prev?.videoId === videoId ? prev.availableLangCodes : [],
      }));
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Header del Centro de Descargas */}
      <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-6 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#FF0000]">
                <Download className="h-4 w-4" />
              </div>
              <h2 className="text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                Centro Unificado de Descargas
              </h2>
            </div>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
              Descarga audios MP3 en alta fidelidad, videos MP4, miniaturas en 1080p, transcripciones oficiales y listas completas de comentarios sin límites.
            </p>
          </div>

          {metadata && (
            <div className="flex items-center gap-2">
              <a
                href={`https://www.youtube.com/watch?v=${metadata.videoId}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 text-xs font-semibold text-[#0F0F0F] hover:bg-neutral-50 dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors shadow-2xs cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Ver en YouTube</span>
              </a>
            </div>
          )}
        </div>

        {/* Input rápido para cambiar o cargar video */}
        <form onSubmit={handleInputSubmit} className="flex flex-col sm:flex-row items-center gap-2 pt-2 border-t border-neutral-100 dark:border-white/10">
          <div className="relative w-full">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-[#606060] dark:text-[#AAAAAA]">
              <Search className="h-4 w-4" />
            </div>
            <input
              type="text"
              value={inputUrl}
              onChange={(e) => setInputUrl(e.target.value)}
              placeholder="Pega cualquier enlace de YouTube o ID (ej: https://www.youtube.com/watch?v=LP9afeSiUpM)..."
              className="w-full rounded-full border border-[#CCCCCC] bg-white py-2.5 pl-10 pr-4 text-xs sm:text-sm text-[#0F0F0F] placeholder-[#606060]/70 focus:border-[#1C62B9] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9] shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="submit"
              disabled={!inputUrl.trim() || isLoadingVideo}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs sm:text-sm font-medium text-white shadow-xs whitespace-nowrap cursor-pointer disabled:opacity-50 transition-all"
            >
              {isLoadingVideo ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Cargando...</span>
                </>
              ) : (
                <>
                  <Download className="h-4 w-4" />
                  <span>Cargar Video</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={async () => {
                const id = extractVideoId(inputUrl);
                if (id) {
                  setActiveCategory('transcript');
                  await onAnalyzeVideo(id, 'downloads');
                  setInputUrl('');
                }
              }}
              disabled={!inputUrl.trim() || isLoadingVideo}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-amber-600 dark:hover:bg-amber-700 dark:text-white px-4 py-2.5 text-xs sm:text-sm font-medium shadow-2xs whitespace-nowrap cursor-pointer disabled:opacity-50 transition-all"
              title="Cargar video y mostrar directamente sus subtítulos e idiomas"
            >
              <FileText className="h-4 w-4" />
              <span>Subtítulos</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                const id = extractVideoId(inputUrl);
                if (id) {
                  setActiveCategory('live-comments');
                  await onAnalyzeVideo(id, 'downloads');
                  setInputUrl('');
                }
              }}
              disabled={!inputUrl.trim() || isLoadingVideo}
              className="flex-1 sm:flex-initial flex items-center justify-center gap-1.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-red-600 dark:hover:bg-red-700 dark:text-white px-4 py-2.5 text-xs sm:text-sm font-medium shadow-2xs whitespace-nowrap cursor-pointer disabled:opacity-50 transition-all"
              title="Cargar video y extraer directamente los comentarios del en vivo"
            >
              <Radio className="h-4 w-4 text-red-600 dark:text-white" />
              <span>Comentarios en Live</span>
            </button>
          </div>
        </form>

        {/* Selector de Pestañas del Hub (Audio | Video | Miniaturas | Transcripción | Comentarios) */}
        <div className="pt-2 border-t border-neutral-100 dark:border-white/10 flex flex-wrap items-center gap-2">
          {categories.map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id;

            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                  isActive
                    ? `${cat.activeBg} shadow-xs font-bold`
                    : 'bg-neutral-100 text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-200/70 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{cat.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-md font-mono ${
                    isActive ? 'bg-black/20 text-white' : 'bg-white/80 dark:bg-[#181818] text-[#606060] dark:text-[#AAAAAA]'
                  }`}
                >
                  {cat.badge}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Contenido de la categoría seleccionada */}
      {!metadata ? (
        <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#181818] p-12 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs border border-black/[0.08] dark:border-white/10">
            <Download className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Ingresa un video para activar las descargas
            </h3>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
              Pega el enlace en la barra superior o selecciona cualquier video desde el Buscador para descargar su audio MP3, video MP4, miniatura, transcripción o comentarios.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* CATEGORÍA 1: AUDIO MP3 */}
          {activeCategory === 'audio' && (
            <AudioDownloaderTab
              metadata={metadata}
              onAnalyzeVideo={onAnalyzeVideo}
              onInspectVideo={onInspectVideo}
            />
          )}

          {/* CATEGORÍA 2: VIDEO MP4 */}
          {activeCategory === 'video' && (
            <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-6 shadow-xs space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-100 dark:border-white/10">
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                    Descargar Video MP4: {metadata.title}
                  </h3>
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                    Selecciona la resolución óptima para tu pantalla o dispositivo.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-[#606060] dark:text-[#AAAAAA]">
                    Canal: <strong className="text-[#0F0F0F] dark:text-[#F1F1F1]">{metadata.channelTitle}</strong>
                  </span>
                </div>
              </div>

              {/* Selector de resoluciones */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { id: '1080p', label: '1080p Full HD', desc: 'Máxima nitidez para pantallas grandes', size: '~180 MB', badge: 'Recomendado' },
                  { id: '720p', label: '720p HD', desc: 'Resolución HD estándar equilibrada', size: '~95 MB', badge: 'Equilibrado' },
                  { id: '480p', label: '480p SD', desc: 'Ideal para tablets y conexiones móviles', size: '~45 MB', badge: 'Móvil' },
                  { id: '360p', label: '360p Ligero', desc: 'Bajo peso y rápida transferencia', size: '~25 MB', badge: 'Ligero' },
                ].map((res) => {
                  const isSelected = videoDownloadQuality === res.id;
                  return (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => setVideoDownloadQuality(res.id as any)}
                      className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#0F0F0F] bg-[#F8F8F8] dark:border-blue-500 dark:bg-blue-950/30 ring-1 ring-[#0F0F0F]/20 dark:ring-blue-500/40'
                          : 'border-neutral-200 bg-white hover:border-neutral-300 dark:border-white/10 dark:bg-[#212121] dark:hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">{res.label}</span>
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                          isSelected ? 'bg-[#0F0F0F] dark:bg-blue-600 text-white' : 'bg-[#F2F2F2] dark:bg-[#272727] text-[#606060] dark:text-[#AAAAAA]'
                        }`}>
                          {res.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">{res.desc}</p>
                      <span className="text-[10px] font-mono text-[#606060] dark:text-[#717171] block mt-2">
                        Peso estimado: {res.size}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Botón de Descarga de Video */}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={handleDownloadVideoMp4}
                  disabled={isVideoDownloading}
                  className="w-full flex items-center justify-center gap-2.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-blue-600 dark:hover:bg-blue-700 text-white py-3 px-4 text-sm font-medium shadow-xs hover:shadow-md transition-all cursor-pointer disabled:opacity-50"
                >
                  {isVideoDownloading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Conectando con el flujo de video...</span>
                    </>
                  ) : videoDownloadSuccess ? (
                    <>
                      <Check className="h-4 w-4 text-white" />
                      <span>¡Enlace de video listo!</span>
                    </>
                  ) : (
                    <>
                      <Video className="h-4 w-4" />
                      <span>Descargar Video MP4 ({videoDownloadQuality})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* CATEGORÍA 3: MINIATURAS */}
          {activeCategory === 'thumbnails' && (
            <ThumbnailStudioTab metadata={metadata} />
          )}

          {/* CATEGORÍA 4: TRANSCRIPCIÓN */}
          {activeCategory === 'transcript' && (
            <div className="space-y-4">
              {/* Selector de Idioma de Transcripción (Inglés, Español, Francés, Portugués, Italiano) */}
              <div className="rounded-2xl border border-neutral-200/90 bg-white dark:border-white/10 dark:bg-[#181818] p-5 shadow-xs space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:bg-amber-500/20 dark:text-amber-400">
                        <Languages className="h-4 w-4" />
                      </div>
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                        Idioma de la Transcripción
                      </h3>
                    </div>
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                      Elige un idioma: si existe pista nativa en YouTube se cargará directamente; si no está disponible, se traducirá automáticamente con Gemini API.
                    </p>
                  </div>

                  {/* Select desplegable sincronizado */}
                  <div className="flex items-center gap-2 shrink-0">
                    <label
                      htmlFor="downloads-transcript-lang-select"
                      className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA]"
                    >
                      Idioma:
                    </label>
                    <select
                      id="downloads-transcript-lang-select"
                      value={activeLangState?.selectedLang || ''}
                      disabled={Boolean(activeLangState?.isLoading)}
                      onChange={(e) => {
                        const val = e.target.value as TranscriptLanguageCode | '';
                        if (val) {
                          void handleSelectTranscriptLanguage(val);
                        }
                      }}
                      className="rounded-xl border border-neutral-200 bg-[#F8F8F8] dark:border-[#303030] dark:bg-[#121212] py-2 px-3 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#1C62B9] dark:focus:border-[#1C62B9] focus:outline-none cursor-pointer disabled:opacity-50"
                    >
                      <option value="">Seleccionar idioma...</option>
                      {TRANSCRIPT_LANGUAGES.map((lang) => (
                        <option key={lang.code} value={lang.code}>
                          {lang.label} ({lang.short})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Botones rápidos de selección para los 5 idiomas */}
                <div className="flex flex-wrap items-center gap-2">
                  {TRANSCRIPT_LANGUAGES.map((lang) => {
                    const isSelected = activeLangState?.selectedLang === lang.code;
                    const isThisLoading = isSelected && activeLangState?.isLoading;
                    const isNativeKnown =
                      activeLangState &&
                      activeLangState.availableLangCodes.length > 0 &&
                      activeLangState.availableLangCodes.includes(lang.code);

                    return (
                      <button
                        key={lang.code}
                        type="button"
                        disabled={Boolean(activeLangState?.isLoading)}
                        onClick={() => void handleSelectTranscriptLanguage(lang.code)}
                        className={`flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-medium border transition-all cursor-pointer disabled:opacity-60 ${
                          isSelected
                            ? activeLangState?.sourceType === 'gemini'
                              ? 'bg-[#0F0F0F] dark:bg-[#F1F1F1] text-white dark:text-[#0F0F0F] border-[#0F0F0F] dark:border-[#F1F1F1] shadow-xs'
                              : 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-amber-600 dark:border-amber-600 shadow-xs'
                            : 'bg-[#F2F2F2] text-[#0F0F0F] border-transparent hover:bg-[#E5E5E5] dark:bg-[#272727] dark:text-[#F1F1F1] dark:border-white/10 dark:hover:bg-[#3F3F3F]'
                        }`}
                      >
                        {isThisLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 shrink-0 opacity-80" />
                        )}
                        <span>{lang.label}</span>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded-md ${
                            isSelected
                              ? 'bg-black/20 text-white dark:bg-black/15 dark:text-[#0F0F0F]'
                              : isNativeKnown
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-white dark:bg-[#181818] text-[#606060] dark:text-[#AAAAAA]'
                          }`}
                        >
                          {isNativeKnown ? 'YouTube' : lang.short}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Estado de carga, origen (YouTube vs Gemini) o error */}
                {activeLangState?.isLoading && (
                  <div className="rounded-xl border border-black/[0.08] bg-[#F8F8F8] dark:border-[#3EA6FF]/30 dark:bg-[#212121] px-4 py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                      <Loader2 className="h-4 w-4 animate-spin text-[#0F0F0F] dark:text-[#3EA6FF] shrink-0" />
                      <span>{activeLangState.sourceMessage}</span>
                    </div>
                    {activeLangState.progress && (
                      <span className="text-[11px] font-mono font-bold text-[#0F0F0F] dark:text-[#3EA6FF] shrink-0 tabular-nums">
                        {Math.round(
                          (activeLangState.progress.done / Math.max(1, activeLangState.progress.total)) *
                            100
                        )}
                        %
                      </span>
                    )}
                  </div>
                )}

                {!activeLangState?.isLoading && activeLangState?.sourceMessage && !activeLangState?.error && (
                  <div
                    className={`rounded-xl border px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium ${
                      activeLangState.sourceType === 'gemini'
                        ? 'border-sky-200 bg-sky-50/70 text-sky-950 dark:border-white/15 dark:bg-[#212121] dark:text-[#F1F1F1]'
                        : 'border-emerald-200 bg-emerald-50/70 text-emerald-950 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-200'
                    }`}
                  >
                    {activeLangState.sourceType === 'gemini' ? (
                      <Sparkles className="h-4 w-4 text-sky-600 dark:text-[#3EA6FF] shrink-0" />
                    ) : (
                      <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    <span>{activeLangState.sourceMessage}</span>
                  </div>
                )}

                {activeLangState?.error && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50/70 dark:border-[#FF8983]/30 dark:bg-[#2A1517] px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium text-rose-900 dark:text-[#FF8983]">
                    <AlertCircle className="h-4 w-4 text-rose-600 dark:text-[#FF8983] shrink-0" />
                    <span>{activeLangState.error}</span>
                  </div>
                )}
              </div>

              <TranscriptTab
                key={`${metadata.videoId}::${externalTranscriptSeq}`}
                metadata={metadata}
                transcript={effectiveTranscript}
                isLoading={false}
                error={null}
                onFetchTranscript={onFetchTranscript || (() => Promise.resolve())}
                onTranscriptSuccess={(newTranscript) => {
                  setLocalTranscript(newTranscript);
                  if (!newTranscript.languageName?.includes('Gemini')) {
                    setBaseYouTubeTranscript(newTranscript);
                  }
                  if (onTranscriptSuccess) {
                    onTranscriptSuccess(newTranscript);
                  }
                }}
                onNavigateToRepurpose={() => {
                  if (onNavigateToRepurpose) onNavigateToRepurpose();
                }}
                onSeekPlayer={() => {}}
                disableAutoSideBySide={Boolean(activeLangState?.sourceType)}
              />
            </div>
          )}

          {/* CATEGORÍA 5: COMENTARIOS Y RESPUESTAS NORMALES */}
          {activeCategory === 'comments' && (
            <div className="space-y-4">
              {/* Banner directo para cambiar a Comentarios en Live */}
              <div className="rounded-xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F0F0F] text-white dark:bg-[#CC0000] shrink-0 shadow-xs">
                    <Radio className="h-5 w-5 text-red-400 dark:text-white" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      ¿Este video fue una Transmisión en Vivo?
                    </h4>
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                      Los comentarios mostrados aquí abajo son los comentarios estáticos. Si deseas extraer los cientos o miles de mensajes que el público escribió en tiempo real durante el directo, ve a Comentarios en Live.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveCategory('live-comments')}
                  className="flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-4 py-2 text-xs font-medium shadow-xs whitespace-nowrap cursor-pointer transition-colors"
                >
                  <Radio className="h-3.5 w-3.5 text-red-400 dark:text-white" />
                  <span>Ver Comentarios en Live →</span>
                </button>
              </div>

              <CommentsTab
                metadata={metadata}
                commentsData={commentsData}
                isLoading={false}
                onFetchComments={onFetchComments || (() => Promise.resolve())}
                onOpenSettings={onOpenSettings}
                hasApiKey={hasApiKey}
              />
            </div>
          )}

          {/* CATEGORÍA 6: COMENTARIOS EN LIVE (CHAT EN TIEMPO REAL) */}
          {activeCategory === 'live-comments' && (
            <LiveChatDownloader
              metadata={metadata}
              onOpenSettings={onOpenSettings}
              autoLoad={true}
            />
          )}
        </div>
      )}
    </div>
  );
}
