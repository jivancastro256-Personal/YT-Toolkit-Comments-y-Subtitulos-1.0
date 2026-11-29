'use client';

import React, { useState } from 'react';
import {
  Sparkles,
  Copy,
  Check,
  Save,
  Loader2,
  Twitter,
  Linkedin,
  Film,
  Mail,
} from 'lucide-react';
import {
  RepurposedContentType,
  GeneratedContentItem,
  YouTubeVideoMetadata,
  VideoTranscript,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';

interface RepurposingStudioTabProps {
  metadata: YouTubeVideoMetadata;
  transcript: VideoTranscript | null;
  savedDrafts: GeneratedContentItem[];
  onSaveToLibrary: (item: Omit<GeneratedContentItem, 'id'>) => Promise<void>;
}

const CONTENT_TYPES: {
  id: RepurposedContentType;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  description: string;
}[] = [
  {
    id: 'shorts_script',
    label: 'Guion Short / Reel',
    icon: Film,
    description: 'Guion de 60s con gancho en 3s, cortes de cámara y llamada a la acción.',
  },
  {
    id: 'twitter_thread',
    label: 'Hilo de X (Twitter)',
    icon: Twitter,
    description: '5 a 7 publicaciones de alto valor diseñadas para retención y retuits.',
  },
  {
    id: 'linkedin_post',
    label: 'Post de LinkedIn',
    icon: Linkedin,
    description: 'Narrativa profesional con espaciado optimizado y preguntas de debate.',
  },
  {
    id: 'newsletter_summary',
    label: 'Boletín / Newsletter',
    icon: Mail,
    description: 'Resumen ejecutivo, puntos clave, cita destacada y aprendizajes clave.',
  },
];

const TONE_OPTIONS = [
  'Dinámico y persuasivo',
  'Educativo y claro',
  'Directo, conciso y audaz',
  'Cercano y amigable',
  'Analítico y profesional',
];

export function RepurposingStudioTab({
  metadata,
  transcript,
  savedDrafts,
  onSaveToLibrary,
}: RepurposingStudioTabProps) {
  const [selectedType, setSelectedType] = useState<RepurposedContentType>('shorts_script');
  const [selectedTone, setSelectedTone] = useState(TONE_OPTIONS[0]);
  const [customInstructions, setCustomInstructions] = useState('');
  const [generatedText, setGeneratedText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleGenerate = async () => {
    if (!transcript?.fullText && !metadata.description) {
      setError('Se requiere una transcripción o descripción del video para procesar con IA.');
      return;
    }

    setIsGenerating(true);
    setError(null);
    setSavedSuccess(false);

    try {
      const res = await fetch('/api/gemini/repurpose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoTitle: metadata.title,
          transcriptText: transcript?.fullText || metadata.description,
          type: selectedType,
          tone: selectedTone,
          instructions: customInstructions,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Error al generar contenido con Gemini');
      }

      setGeneratedText(data.content);
    } catch (err: unknown) {
      const errorObj = err as Error;
      setError(errorObj.message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSave = async () => {
    if (!generatedText) return;
    try {
      const typeLabel = CONTENT_TYPES.find((c) => c.id === selectedType)?.label || selectedType;
      await onSaveToLibrary({
        videoId: metadata.videoId,
        videoTitle: metadata.title,
        type: selectedType,
        title: `${typeLabel} — ${metadata.title.slice(0, 45)}...`,
        content: generatedText,
        modelUsed: 'gemini-4-hydrogen',
        createdAt: Date.now(),
        isSaved: true,
      });
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err: unknown) {
      const errObj = err as Error;
      setError(errObj.message);
    }
  };

  return (
    <div className="space-y-8">
      {/* Encabezado */}
      <div className="border-b border-neutral-200/80 dark:border-white/10 pb-4">
        <h2 className="text-xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">Estudio de Repurposing con IA</h2>
        <p className="text-xs text-[#606060] dark:text-[#AAAAAA] mt-0.5">
          Transforma la transcripción real de este video en formatos listos para publicar mediante Gemini 3.8 Flash.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Panel izquierdo de configuración */}
        <div className="lg:col-span-5 space-y-5">
          {/* Selector de formato */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              1. Selecciona el formato:
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CONTENT_TYPES.map((type) => {
                const IconComponent = type.icon;
                const isSelected = selectedType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    onClick={() => setSelectedType(type.id)}
                    className={`flex flex-col items-start p-3.5 rounded-2xl border text-left transition-all ${
                      isSelected
                        ? 'border-[#0F0F0F] bg-[#F2F2F2] text-[#0F0F0F] shadow-2xs dark:border-white/25 dark:bg-[#272727] dark:text-[#F1F1F1]'
                        : 'border-neutral-200 bg-white text-[#606060] hover:border-neutral-300 hover:bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] dark:text-[#AAAAAA] dark:hover:border-white/20 dark:hover:bg-[#272727]'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <IconComponent className={`h-4 w-4 ${isSelected ? 'text-[#0F0F0F] dark:text-[#F1F1F1]' : 'text-[#606060] dark:text-[#AAAAAA]'}`} />
                      <span className="text-xs font-bold font-heading">{type.label}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-[#606060] dark:text-[#AAAAAA] line-clamp-2 leading-relaxed">{type.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Tono de comunicación */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              2. Tono de comunicación:
            </label>
            <select
              value={selectedTone}
              onChange={(e) => setSelectedTone(e.target.value)}
              className="w-full rounded-xl border border-[#CCCCCC] bg-white dark:border-[#303030] dark:bg-[#121212] px-3 py-2.5 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#1C62B9] dark:focus:border-[#1C62B9] focus:outline-none shadow-xs"
            >
              {TONE_OPTIONS.map((t) => (
                <option key={t} value={t} className="dark:bg-[#181818]">
                  {t}
                </option>
              ))}
            </select>
          </div>

          {/* Instrucciones adicionales opcionales */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              3. Instrucciones adicionales (opcional):
            </label>
            <textarea
              value={customInstructions}
              onChange={(e) => setCustomInstructions(e.target.value)}
              placeholder="Ej: Incluye una mención al enlace en la descripción, enfatiza el segundo consejo..."
              rows={3}
              className="w-full rounded-xl border border-[#CCCCCC] bg-white dark:border-[#303030] dark:bg-[#121212] p-3 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] placeholder-[#606060]/70 dark:placeholder-[#AAAAAA] focus:border-[#1C62B9] dark:focus:border-[#1C62B9] focus:outline-none shadow-xs leading-relaxed"
            />
          </div>

          {/* Botón generar */}
          <button
            onClick={handleGenerate}
            disabled={isGenerating || (!transcript && !metadata.description)}
            className="w-full flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] py-3 px-4 text-xs font-bold text-white shadow-xs hover:shadow-md disabled:opacity-50 disabled:pointer-events-none transition-all cursor-pointer"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Generando con Gemini 3.8 Flash...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Generar Contenido</span>
              </>
            )}
          </button>

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-[#FF8983]/30 dark:bg-[#2A1517] p-3 text-xs font-medium text-rose-700 dark:text-[#FF8983]">
              {error}
            </div>
          )}

          {/* Borradores previos para este video */}
          {savedDrafts.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-neutral-200/80 dark:border-white/10">
              <span className="text-[11px] font-bold text-[#606060] dark:text-[#AAAAAA] font-heading">
                Borradores creados para este video ({savedDrafts.length}):
              </span>
              <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                {savedDrafts.map((draft) => (
                  <button
                    key={draft.id}
                    onClick={() => {
                      setGeneratedText(draft.content);
                      setSelectedType(draft.type);
                    }}
                    className="w-full text-left p-2.5 rounded-xl border border-neutral-200 bg-white hover:border-[#0F0F0F] hover:bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] dark:hover:bg-[#272727] dark:hover:border-white/20 transition-all shadow-2xs"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] truncate">{draft.title}</span>
                      <span className="text-[#606060] dark:text-[#AAAAAA] font-mono text-[10px]">
                        {formatDateSafe(draft.createdAt)}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Panel derecho de resultado y edición */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Resultado generado {generatedText && '(Editable)'}:
            </span>

            {generatedText && (
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-white dark:border-white/10 dark:bg-[#272727] px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#FAFAFA] dark:hover:bg-[#3F3F3F] transition-colors shadow-2xs"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied ? 'Copiado' : 'Copiar'}</span>
                </button>

                <button
                  onClick={handleSave}
                  className="flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition-colors"
                >
                  {savedSuccess ? <Check className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}
                  <span>{savedSuccess ? '¡Guardado!' : 'Guardar en Biblioteca'}</span>
                </button>
              </div>
            )}
          </div>

          <div className="relative rounded-2xl border border-neutral-200/90 bg-white shadow-xs dark:border-white/10 dark:bg-[#181818] overflow-hidden min-h-[480px] flex flex-col">
            {generatedText ? (
              <textarea
                value={generatedText}
                onChange={(e) => setGeneratedText(e.target.value)}
                className="w-full flex-1 p-5 bg-transparent text-xs sm:text-sm text-[#0F0F0F] dark:text-[#F1F1F1] font-mono leading-relaxed resize-none focus:outline-none"
                placeholder="El contenido generado aparecerá aquí..."
              />
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-[#606060] dark:text-[#AAAAAA] space-y-3">
                <div className="h-12 w-12 rounded-2xl bg-[#F2F2F2] dark:bg-[#272727] flex items-center justify-center text-[#0F0F0F] dark:text-[#F1F1F1] border border-neutral-200 dark:border-white/10">
                  <Sparkles className="h-6 w-6 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs text-[#0F0F0F] dark:text-[#F1F1F1] font-bold font-heading">No se ha generado contenido todavía</p>
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-sm">
                    Selecciona un formato en el panel izquierdo y pulsa &quot;Generar Contenido&quot; para iniciar la transformación.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
