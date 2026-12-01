'use client';

import React, { useState } from 'react';
import {
  ExternalLink,
  Eye,
  Clock,
  Calendar,
  Tag,
  Copy,
  Check,
  Star,
  ChevronDown,
  ChevronUp,
  Image as ImageIcon,
  FileText,
  Sparkles,
  MessageSquare,
  Music2,
} from 'lucide-react';
import { YouTubeVideoMetadata } from '@/lib/types';
import { formatCompactNumber, formatDuration, formatDateSafe } from '@/lib/youtube';
import { FormattedYouTubeText } from '@/components/FormattedYouTubeText';

interface VideoInspectorTabProps {
  metadata: YouTubeVideoMetadata;
  onToggleFavorite: () => Promise<void>;
  onNavigateTab: (tab: 'thumbnails' | 'transcript' | 'comments' | 'repurpose' | 'audio') => void;
}

export function VideoInspectorTab({
  metadata,
  onToggleFavorite,
  onNavigateTab,
}: VideoInspectorTabProps) {
  const [copiedAllTags, setCopiedAllTags] = useState(false);
  const [copiedTagIndex, setCopiedTagIndex] = useState<number | null>(null);
  const [isDescExpanded, setIsDescExpanded] = useState(false);

  const handleCopyAllTags = () => {
    if (!metadata.tags || metadata.tags.length === 0) return;
    navigator.clipboard.writeText(metadata.tags.join(', '));
    setCopiedAllTags(true);
    setTimeout(() => setCopiedAllTags(false), 2000);
  };

  const handleCopySingleTag = (tag: string, index: number) => {
    navigator.clipboard.writeText(tag);
    setCopiedTagIndex(index);
    setTimeout(() => setCopiedTagIndex(null), 1500);
  };

  return (
    <div className="space-y-6">
      {/* Grid principal: Reproductor + Metadatos clave */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Reproductor de video incrustado */}
        <div className="lg:col-span-7 space-y-3">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-neutral-200 bg-black shadow-sm dark:border-white/10 dark:bg-black">
            <iframe
              id="yt-main-player"
              src={`https://www.youtube.com/embed/${metadata.videoId}?enablejsapi=1`}
              title={metadata.title}
              className="absolute inset-0 h-full w-full"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>

          {/* Acciones directas del reproductor */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2 text-xs text-[#606060] dark:text-[#AAAAAA]">
              <span>ID: <code className="font-mono text-[#0F0F0F] dark:text-[#F1F1F1] font-medium">{metadata.videoId}</code></span>
              <span aria-hidden="true">·</span>
              <a
                href={metadata.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#065FD4] hover:underline dark:text-[#3EA6FF] dark:hover:text-[#65B8FF] font-medium"
              >
                <span>Abrir en YouTube</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            <button
              onClick={onToggleFavorite}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                metadata.isFavorite
                  ? 'border-amber-400/60 bg-amber-50 text-amber-800 dark:border-amber-500/50 dark:bg-amber-950/40 dark:text-amber-300'
                  : 'border-neutral-200 bg-white text-[#606060] hover:text-[#0F0F0F] hover:border-neutral-300 dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${metadata.isFavorite ? 'fill-amber-400 text-amber-500' : ''}`} />
              <span>{metadata.isFavorite ? 'En favoritos' : 'Guardar en favoritos'}</span>
            </button>
          </div>
        </div>

        {/* Panel lateral: Metadatos y métricas */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-neutral-200/90 bg-white p-5 space-y-4 shadow-xs dark:border-white/10 dark:bg-[#181818]">
            <div>
              <h2 className="text-lg font-bold text-[#0F0F0F] dark:text-[#F1F1F1] leading-snug font-heading">
                {metadata.title}
              </h2>
              <div className="mt-2 flex items-center gap-2 text-xs text-[#606060] dark:text-[#AAAAAA]">
                <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">{metadata.channelTitle}</span>
                {metadata.channelUrl && (
                  <>
                    <span aria-hidden="true">·</span>
                    <a
                      href={metadata.channelUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#065FD4] hover:underline dark:text-[#3EA6FF] dark:hover:text-[#65B8FF] font-medium"
                    >
                      Canal
                    </a>
                  </>
                )}
              </div>
            </div>

            {/* Tira de métricas en formato tabular */}
            <div className="grid grid-cols-3 gap-2 border-y border-neutral-100 py-3.5 dark:border-white/10">
              <div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] font-medium">
                  <Eye className="h-3 w-3" />
                  <span>Vistas</span>
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] tabular-nums">
                  {formatCompactNumber(metadata.viewCount)}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] font-medium">
                  <Clock className="h-3 w-3" />
                  <span>Duración</span>
                </div>
                <div className="mt-1 font-mono text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] tabular-nums">
                  {metadata.durationSeconds ? formatDuration(metadata.durationSeconds) : 'N/A'}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#606060] dark:text-[#AAAAAA] font-medium">
                  <Calendar className="h-3 w-3" />
                  <span>Fecha</span>
                </div>
                <div className="mt-1 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">
                  {metadata.publishedAt ? formatDateSafe(metadata.publishedAt) : 'Disponible'}
                </div>
              </div>
            </div>

            {/* Accesos rápidos a los otros módulos */}
            <div className="space-y-2 pt-1">
              <span className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] uppercase tracking-wider">
                Herramientas para este video:
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <button
                  onClick={() => onNavigateTab('audio')}
                  className="flex items-center justify-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/80 px-2.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50 transition-all shadow-2xs cursor-pointer"
                >
                  <Music2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Audio MP3</span>
                </button>

                <button
                  onClick={() => onNavigateTab('thumbnails')}
                  className="flex items-center justify-center gap-1.5 rounded-full border border-transparent bg-[#F2F2F2] px-2.5 py-2 text-xs font-medium text-[#0F0F0F] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-all cursor-pointer"
                >
                  <ImageIcon className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#3EA6FF]" />
                  <span>Miniaturas</span>
                </button>

                <button
                  onClick={() => onNavigateTab('transcript')}
                  className="flex items-center justify-center gap-1.5 rounded-full border border-transparent bg-[#F2F2F2] px-2.5 py-2 text-xs font-medium text-[#0F0F0F] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-all cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-emerald-400" />
                  <span>Subtítulos</span>
                </button>

                <button
                  onClick={() => onNavigateTab('comments')}
                  className="flex items-center justify-center gap-1.5 rounded-full border border-transparent bg-[#F2F2F2] px-2.5 py-2 text-xs font-medium text-[#0F0F0F] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-all cursor-pointer"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span>Comentarios</span>
                </button>

                <button
                  onClick={() => onNavigateTab('repurpose')}
                  className="flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] px-2.5 py-2 text-xs font-medium text-white hover:bg-[#272727] dark:border dark:border-[#CC0000] dark:bg-[#CC0000] dark:text-white dark:hover:bg-[#B00000] transition-all cursor-pointer col-span-2 sm:col-span-1"
                >
                  <Sparkles className="h-3.5 w-3.5 text-white" />
                  <span>Repurpose</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Sección inferior: Etiquetas (SEO) y Descripción */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Nube de etiquetas para SEO */}
        <div className="lg:col-span-6 rounded-2xl border border-neutral-200/90 bg-white p-5 space-y-3.5 shadow-xs dark:border-white/10 dark:bg-[#181818]">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                Etiquetas y Palabras Clave ({metadata.tags?.length || 0})
              </h3>
            </div>
            {metadata.tags && metadata.tags.length > 0 && (
              <button
                onClick={handleCopyAllTags}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#606060] hover:bg-neutral-100 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-[#F1F1F1] transition-colors"
              >
                {copiedAllTags ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedAllTags ? 'Copiadas' : 'Copiar todas'}</span>
              </button>
            )}
          </div>

          {metadata.tags && metadata.tags.length > 0 ? (
            <div className="flex flex-wrap gap-1.5 pt-1 max-h-48 overflow-y-auto pr-1">
              {metadata.tags.map((tag, idx) => (
                <button
                  key={idx}
                  onClick={() => handleCopySingleTag(tag, idx)}
                  className="group flex items-center gap-1 rounded-full border border-transparent bg-[#F2F2F2] px-3 py-1 text-xs text-[#0F0F0F] hover:bg-[#E5E5E5] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-all"
                  title="Haz clic para copiar"
                >
                  <span>#{tag}</span>
                  {copiedTagIndex === idx ? (
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity text-[#606060] dark:text-[#AAAAAA]" />
                  )}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#606060] dark:text-[#717171] italic py-2">
              El creador no ha configurado etiquetas públicas visibles en este video.
            </p>
          )}
        </div>

        {/* Descripción del video con botón de expansión */}
        <div className="lg:col-span-6 rounded-2xl border border-neutral-200/90 bg-white p-5 space-y-3.5 shadow-xs dark:border-white/10 dark:bg-[#181818]">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">Descripción del Video</h3>
            <button
              onClick={() => setIsDescExpanded(!isDescExpanded)}
              className="flex items-center gap-1 text-xs font-semibold text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] transition-colors"
            >
              <span>{isDescExpanded ? 'Contraer' : 'Expandir'}</span>
              {isDescExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div
            className={`text-xs text-[#606060] dark:text-[#F1F1F1] whitespace-pre-wrap break-words leading-relaxed overflow-hidden transition-all ${
              isDescExpanded ? 'max-h-96 overflow-y-auto pr-2' : 'max-h-32'
            }`}
          >
            {metadata.description ? (
              <FormattedYouTubeText
                text={metadata.description}
                detectTimestamps
                showExternalIcon
              />
            ) : (
              'Sin descripción disponible.'
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
