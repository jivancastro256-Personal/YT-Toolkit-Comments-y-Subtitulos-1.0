'use client';

import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  Sparkles,
  Youtube,
  Loader2,
  CheckCircle2,
  Clock,
  Save,
  Download,
  Copy,
  Check,
  Wand2,
  Pencil,
  Eye,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  BookMarked,
  FilePlus2,
} from 'lucide-react';
import {
  ScriptAiProvider,
  ScriptIntelligencePublicConfig,
  ScriptStructureRecord,
  ScriptStructureAnalysisTabs,
} from '@/lib/types';
import { stampApprovedVersionInMarkdown } from '@/lib/script-phase1-parser';
import { formatDateSafe } from '@/lib/youtube';
import { readApiJson } from '@/lib/safe-fetch-json';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ModelExecutionSelector, PROVIDER_MODEL_PRESETS } from './ModelExecutionSelector';

interface Phase1StructuresViewProps {
  config: ScriptIntelligencePublicConfig | null;
  initialRecord: ScriptStructureRecord | null;
  libraryCount: number;
  onSaveRecord: (record: ScriptStructureRecord) => Promise<void>;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
}

type ResultTabKey =
  | 'structureSheet'
  | 'scriptCard'
  | 'blockMap'
  | 'hooksLoops'
  | 'techniques'
  | 'offerCtaClosing'
  | 'limitations'
  | 'userDecision';

const RESULT_TABS: Array<{ key: ResultTabKey; label: string }> = [
  { key: 'structureSheet', label: 'Ficha de Estructura' },
  { key: 'scriptCard', label: 'Ficha del guion' },
  { key: 'blockMap', label: 'Mapa de bloques' },
  { key: 'hooksLoops', label: 'Hook y open loops' },
  { key: 'techniques', label: 'Técnicas y triggers' },
  { key: 'offerCtaClosing', label: 'Puente, CTA y cierre' },
  { key: 'limitations', label: 'Limitaciones' },
  { key: 'userDecision', label: 'Resumen y decisión' },
];

export function Phase1StructuresView({
  config,
  initialRecord,
  libraryCount,
  onSaveRecord,
  onOpenLibrary,
  onOpenSettings,
}: Phase1StructuresViewProps) {
  // Estados de entrada
  const [scriptText, setScriptText] = useState('');
  const [sourceTitleOrUrl, setSourceTitleOrUrl] = useState(
    () => initialRecord?.sourceTitleOrUrl || ''
  );
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [likedAspect, setLikedAspect] = useState(
    () => initialRecord?.optionalContext?.likedAspect || ''
  );
  const [performanceNotes, setPerformanceNotes] = useState(
    () => initialRecord?.optionalContext?.performanceNotes || ''
  );
  const [channelContext, setChannelContext] = useState(
    () => initialRecord?.optionalContext?.channelContext || ''
  );
  const [showOptionalContext, setShowOptionalContext] = useState(false);
  const [showInputPanel, setShowInputPanel] = useState(() => !initialRecord);
  const [extractInfo, setExtractInfo] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Estados de carga y errores
  const [isExtracting, setIsExtracting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAdjusting, setIsAdjusting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Registro en edición / resultado
  const [activeRecord, setActiveRecord] = useState<ScriptStructureRecord | null>(
    () => initialRecord
  );
  const [activeTab, setActiveTab] = useState<ResultTabKey>('structureSheet');
  const [isEditingSheetManually, setIsEditingSheetManually] = useState(false);
  const [tagsInput, setTagsInput] = useState(() =>
    initialRecord ? initialRecord.tags.join(', ') : ''
  );
  const [adjustInstruction, setAdjustInstruction] = useState('');
  const [copiedSheet, setCopiedSheet] = useState(false);

  // Selector de proveedor y modelo por ejecución (sin perder trabajo al ir a Configuración)
  const [providerOverride, setProviderOverride] = useState<ScriptAiProvider | null>(null);
  const [modelOverride, setModelOverride] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveProvider: ScriptAiProvider =
    providerOverride ?? config?.activeProvider ?? 'gemini';
  const effectiveModel: string =
    modelOverride !== null
      ? modelOverride
      : config?.modelsByProvider[effectiveProvider] ||
        PROVIDER_MODEL_PRESETS[effectiveProvider]?.[0]?.value ||
        '';

  const wordCount = scriptText.trim() ? scriptText.trim().split(/\s+/).length : 0;
  const charCount = scriptText.length;

  const handleFileUpload = async (file: File) => {
    setIsExtracting(true);
    setErrorMsg(null);
    setExtractInfo(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/script-intelligence/extract', {
        method: 'POST',
        body: formData,
      });
      const data = await readApiJson(res, 'Lectura de archivo');
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo leer el archivo');
      }
      setScriptText(data.text);
      if (!sourceTitleOrUrl.trim() && data.sourceTitleOrUrl) {
        setSourceTitleOrUrl(data.sourceTitleOrUrl);
      }
      setExtractInfo(
        `${data.fileName} (${String(data.sourceType).toUpperCase()}) · ${data.wordCount} palabras${
          data.extraInfo ? ` · ${data.extraInfo}` : ''
        }${data.hasTimestamps ? ' · con timestamps' : ''}`
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error al procesar el archivo');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleExtractYouTube = async () => {
    if (!youtubeUrlInput.trim()) return;
    setIsExtracting(true);
    setErrorMsg(null);
    setExtractInfo(null);
    try {
      const res = await fetch('/api/script-intelligence/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtubeUrl: youtubeUrlInput.trim() }),
      });
      const data = await readApiJson(res, 'Extracción de YouTube');
      if (!res.ok) {
        if (data.sourceTitle && !sourceTitleOrUrl.trim()) {
          setSourceTitleOrUrl(`${data.sourceTitle} (${youtubeUrlInput.trim()})`);
        }
        throw new Error(data.error || 'No se pudo obtener la transcripción del video');
      }
      setScriptText(data.text);
      setSourceTitleOrUrl(data.sourceTitleOrUrl || youtubeUrlInput.trim());
      setExtractInfo(
        `YouTube · ${data.sourceTitle || data.videoId} · ${data.wordCount} palabras · ${data.extraInfo || ''}`
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error extrayendo transcripción de YouTube');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleRunPhase1 = async () => {
    if (!scriptText.trim() || scriptText.trim().length < 30) {
      setErrorMsg('Pega un guion o sube un archivo (TXT, MD, SRT, PDF) de al menos 30 caracteres.');
      return;
    }

    setIsAnalyzing(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    try {
      const res = await fetch('/api/script-intelligence/phase1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scriptText: scriptText.trim(),
          sourceTitleOrUrl: sourceTitleOrUrl.trim(),
          likedAspect: likedAspect.trim(),
          performanceNotes: performanceNotes.trim(),
          channelContext: channelContext.trim(),
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Análisis de estructura (Prompt 1)');
      if (!res.ok) {
        throw new Error(data.error || 'Error ejecutando el Prompt 1');
      }

      const parsed = data.parsed as {
        summaryLine: string;
        structureSheetMarkdown: string;
        analysisTabs: ScriptStructureAnalysisTabs;
        suggestedName: string;
        suggestedTags: string[];
      };

      const now = Date.now();
      const newRecord: ScriptStructureRecord = {
        id: `struct_${now}_${Math.random().toString(36).slice(2, 7)}`,
        name: parsed.suggestedName || sourceTitleOrUrl.trim() || 'Nueva Estructura',
        sourceTitleOrUrl: sourceTitleOrUrl.trim() || 'Guion pegado manualmente',
        status: 'draft',
        versionNumber: 1,
        versionLabel: 'v1.0',
        tags: parsed.suggestedTags || [],
        structureSheetMarkdown: parsed.structureSheetMarkdown,
        analysisTabs: parsed.analysisTabs,
        rawMarkdownResponse: data.rawMarkdown,
        optionalContext: {
          likedAspect: likedAspect.trim() || undefined,
          performanceNotes: performanceNotes.trim() || undefined,
          channelContext: channelContext.trim() || undefined,
        },
        providerUsed: data.providerUsed,
        modelUsed: data.modelUsed,
        revisionHistory: [
          {
            versionLabel: 'v1.0',
            timestamp: now,
            note: `Análisis inicial (Prompt 1 · ${data.providerUsed} / ${data.modelUsed})`,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };

      setActiveRecord(newRecord);
      setTagsInput(newRecord.tags.join(', '));
      setActiveTab('structureSheet');
      setIsEditingSheetManually(false);
      setShowInputPanel(false);
      await onSaveRecord(newRecord);
      setFeedbackMsg('Análisis completado y guardado como borrador en la biblioteca.');
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error ejecutando el análisis');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const parseTagsFromInput = (raw: string): string[] => {
    return Array.from(
      new Set(
        raw
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
  };

  const handleSaveDraft = async () => {
    if (!activeRecord) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const updated: ScriptStructureRecord = {
        ...activeRecord,
        tags: parseTagsFromInput(tagsInput),
        updatedAt: Date.now(),
      };
      setActiveRecord(updated);
      await onSaveRecord(updated);
      setFeedbackMsg('Cambios guardados en tu biblioteca.');
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'No se pudo guardar');
    } finally {
      setIsSaving(false);
    }
  };

  const handleValidateApprove = async () => {
    if (!activeRecord) return;
    setIsSaving(true);
    setErrorMsg(null);
    try {
      const now = Date.now();
      const nextVersionNum =
        activeRecord.status === 'approved' ? activeRecord.versionNumber + 1 : activeRecord.versionNumber;
      const nextVersionLabel =
        activeRecord.status === 'approved'
          ? `v1.${nextVersionNum - 1}`
          : activeRecord.versionLabel || 'v1.0';
      const dateStr = formatDateSafe(now);

      const stampedSheet = stampApprovedVersionInMarkdown(
        activeRecord.structureSheetMarkdown,
        nextVersionLabel,
        dateStr
      );

      const updated: ScriptStructureRecord = {
        ...activeRecord,
        status: 'approved',
        versionNumber: nextVersionNum,
        versionLabel: nextVersionLabel,
        tags: parseTagsFromInput(tagsInput),
        structureSheetMarkdown: stampedSheet,
        revisionHistory: [
          ...activeRecord.revisionHistory,
          {
            versionLabel: nextVersionLabel,
            timestamp: now,
            note: `Validada y aprobada por el usuario (${dateStr})`,
          },
        ],
        updatedAt: now,
      };

      setActiveRecord(updated);
      await onSaveRecord(updated);
      setFeedbackMsg(`Ficha validada como Aprobada (${nextVersionLabel}) y guardada en la biblioteca.`);
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'No se pudo validar la ficha');
    } finally {
      setIsSaving(false);
    }
  };

  const handleRequestAiAdjustment = async () => {
    if (!activeRecord || !adjustInstruction.trim()) return;
    setIsAdjusting(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    try {
      const supportContext = [
        activeRecord.analysisTabs.scriptCard,
        activeRecord.analysisTabs.blockMap,
        activeRecord.analysisTabs.hooksLoops,
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await fetch('/api/script-intelligence/phase1/adjust', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentStructureSheet: activeRecord.structureSheetMarkdown,
          analysisContext: supportContext,
          instruction: adjustInstruction.trim(),
          sourceTitleOrUrl: activeRecord.sourceTitleOrUrl,
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Ajuste de estructura');
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo aplicar el ajuste');
      }

      const now = Date.now();
      const updated: ScriptStructureRecord = {
        ...activeRecord,
        structureSheetMarkdown: data.structureSheetMarkdown,
        providerUsed: data.providerUsed,
        modelUsed: data.modelUsed,
        revisionHistory: [
          ...activeRecord.revisionHistory,
          {
            versionLabel: activeRecord.versionLabel,
            timestamp: now,
            note: `Ajuste IA: ${adjustInstruction.trim()}`,
          },
        ],
        updatedAt: now,
      };

      setActiveRecord(updated);
      setAdjustInstruction('');
      setIsEditingSheetManually(false);
      await onSaveRecord(updated);
      setFeedbackMsg('Ajuste aplicado a la Ficha de Estructura y guardado en borrador.');
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error al solicitar ajuste a la IA');
    } finally {
      setIsAdjusting(false);
    }
  };

  const handleCopySheet = async () => {
    if (!activeRecord) return;
    await navigator.clipboard.writeText(activeRecord.structureSheetMarkdown);
    setCopiedSheet(true);
    setTimeout(() => setCopiedSheet(false), 2000);
  };

  const handleExportMd = () => {
    if (!activeRecord) return;
    const slug =
      activeRecord.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'ficha-estructura';
    const blob = new Blob([activeRecord.structureSheetMarkdown], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-${activeRecord.versionLabel}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleResetNewAnalysis = () => {
    setActiveRecord(null);
    setScriptText('');
    setSourceTitleOrUrl('');
    setYoutubeUrlInput('');
    setLikedAspect('');
    setPerformanceNotes('');
    setChannelContext('');
    setExtractInfo(null);
    setShowInputPanel(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
  };

  return (
    <div className="space-y-5">
      {/* Barra superior de fase */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/10 pb-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F0F0F] dark:text-white font-heading">
            1. Estructuras — Script Intelligence (Prompt 1)
          </h2>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            Extrae la arquitectura narrativa de un Guion A, ajústala a mano o con IA y valídala para reutilizarla en Fase 3.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeRecord && (
            <button
              type="button"
              onClick={handleResetNewAnalysis}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Nuevo análisis</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenLibrary}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer whitespace-nowrap shrink-0"
          >
            <BookMarked className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <span>Biblioteca ({libraryCount})</span>
          </button>
        </div>
      </div>

      {/* Alertas inline */}
      {errorMsg && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 dark:border-[#FF8983]/30 dark:bg-[#2A1517] px-4 py-3 text-xs text-rose-800 dark:text-[#FF8983]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="flex-1 space-y-1">
            <p className="font-medium">{errorMsg}</p>
            {(errorMsg.includes('Configuración') || errorMsg.includes('clave')) && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="font-bold underline hover:opacity-80 cursor-pointer"
              >
                Abrir Configuración ahora
              </button>
            )}
          </div>
        </div>
      )}

      {feedbackMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Botón para mostrar/ocultar material cuando ya hay resultado */}
      {activeRecord && (
        <button
          type="button"
          onClick={() => setShowInputPanel((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
        >
          {showInputPanel ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>{showInputPanel ? 'Ocultar material de entrada' : 'Mostrar material de entrada y re-analizar'}</span>
        </button>
      )}

      {/* PANEL DE ENTRADA DEL GUION A */}
      {showInputPanel && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
          {/* Fila superior: Dropzone + URL YouTube */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Subida de archivo */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleFileUpload(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-xl border border-dashed p-4 flex items-center gap-3 cursor-pointer transition-colors ${
                isDraggingFile
                  ? 'border-[#0F0F0F] bg-[#F2F2F2]/60 dark:border-white/30 dark:bg-[#272727]'
                  : 'border-neutral-300 dark:border-white/15 hover:bg-neutral-50 dark:hover:bg-[#272727]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.md,.srt,.pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                  e.target.value = '';
                }}
              />
              <div className="h-9 w-9 rounded-lg bg-[#F2F2F2] dark:bg-[#272727] flex items-center justify-center shrink-0">
                {isExtracting ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                ) : (
                  <UploadCloud className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                  Arrastra o selecciona un archivo
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Formatos compatibles: TXT, MD, SRT o PDF (máx. 15 MB)
                </p>
              </div>
            </div>

            {/* Importar por URL de YouTube */}
            <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] p-4 flex flex-col justify-center gap-2">
              <label className="text-xs font-bold text-[#0F0F0F] dark:text-white flex items-center gap-1.5">
                <Youtube className="h-3.5 w-3.5 text-rose-600 dark:text-[#FF0000]" />
                <span>O extraer transcripción desde URL de YouTube</span>
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={youtubeUrlInput}
                  onChange={(e) => setYoutubeUrlInput(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                  className="flex-1 min-w-0 rounded-full border border-[#CCCCCC] dark:border-[#303030] bg-white dark:bg-[#121212] px-3.5 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
                />
                <button
                  type="button"
                  onClick={handleExtractYouTube}
                  disabled={isExtracting || !youtubeUrlInput.trim()}
                  className="px-3.5 py-1.5 rounded-full bg-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] hover:bg-[#272727] dark:hover:bg-[#D9D9D9] text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  {isExtracting ? 'Extrayendo...' : 'Extraer'}
                </button>
              </div>
            </div>
          </div>

          {extractInfo && (
            <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
              Cargado: {extractInfo}
            </p>
          )}

          {/* Textarea principal */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                Texto o transcripción del Guion A
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                {wordCount.toLocaleString()} palabras · {charCount.toLocaleString()} caracteres
              </span>
            </div>
            <textarea
              value={scriptText}
              onChange={(e) => setScriptText(e.target.value)}
              rows={9}
              placeholder="Pega aquí el guion o transcripción completa del video de referencia (con o sin timestamps)..."
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-3.5 text-xs leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>

          {/* Contexto opcional */}
          <div className="border-t border-neutral-100 dark:border-white/10 pt-3 space-y-3">
            <button
              type="button"
              onClick={() => setShowOptionalContext((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
            >
              {showOptionalContext ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
              <span>Campos opcionales: Qué me gustó, origen y contexto del canal</span>
            </button>

            {showOptionalContext && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Título o URL de origen
                  </label>
                  <input
                    type="text"
                    value={sourceTitleOrUrl}
                    onChange={(e) => setSourceTitleOrUrl(e.target.value)}
                    placeholder="Ej: Video sobre productividad o URL"
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Qué me gustó (priorizar en el análisis)
                  </label>
                  <input
                    type="text"
                    value={likedAspect}
                    onChange={(e) => setLikedAspect(e.target.value)}
                    placeholder="Ej: El ritmo del hook y la transición suave a la oferta"
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Datos de rendimiento (solo contexto)
                  </label>
                  <input
                    type="text"
                    value={performanceNotes}
                    onChange={(e) => setPerformanceNotes(e.target.value)}
                    placeholder="Ej: 290K vistas, retención alta en primeros 2 minutos"
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Contexto del canal o audiencia
                  </label>
                  <input
                    type="text"
                    value={channelContext}
                    onChange={(e) => setChannelContext(e.target.value)}
                    placeholder="Ej: Canal B2B para fundadores SaaS en español"
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Barra de ejecución */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100 dark:border-white/10">
            <ModelExecutionSelector
              config={config}
              provider={effectiveProvider}
              model={effectiveModel}
              onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
              onChangeModel={(nextModel) => setModelOverride(nextModel)}
              disabled={isAnalyzing}
            />

            <button
              type="button"
              onClick={handleRunPhase1}
              disabled={isAnalyzing || !scriptText.trim()}
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analizando estructura (Prompt 1)...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Ejecutar Prompt 1 · Extraer Estructura</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* RESULTADO Y WORKSPACE DE LA FICHA DE ESTRUCTURA */}
      {activeRecord && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden">
          {/* Cabecera editable de la estructura */}
          <div className="p-5 border-b border-neutral-200 dark:border-white/10 space-y-4 bg-neutral-50/40 dark:bg-[#212121]">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex-1 min-w-[260px] grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Nombre en biblioteca
                  </label>
                  <input
                    type="text"
                    value={activeRecord.name}
                    onChange={(e) =>
                      setActiveRecord((prev) => (prev ? { ...prev, name: e.target.value } : prev))
                    }
                    className="w-full rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-2.5 py-1.5 text-xs font-bold text-[#0F0F0F] dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Origen / URL
                  </label>
                  <input
                    type="text"
                    value={activeRecord.sourceTitleOrUrl}
                    onChange={(e) =>
                      setActiveRecord((prev) =>
                        prev ? { ...prev, sourceTitleOrUrl: e.target.value } : prev
                      )
                    }
                    className="w-full rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-2.5 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Etiquetas (separadas por coma)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="tutorial, respuesta directa, storytelling"
                    className="w-full rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-2.5 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Guardar</span>
                </button>

                <button
                  type="button"
                  onClick={handleValidateApprove}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {activeRecord.status === 'approved' ? 'Aprobar nueva revisión' : 'Validar y aprobar'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleExportMd}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
                  title="Descargar Ficha de Estructura en formato Markdown"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>.md</span>
                </button>
              </div>
            </div>

            {/* Línea de metadatos editoriales (sin pill clutter) */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
              <span
                className={`inline-flex items-center gap-1 font-bold ${
                  activeRecord.status === 'approved'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {activeRecord.status === 'approved' ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Clock className="h-3.5 w-3.5" />
                )}
                <span>
                  {activeRecord.status === 'approved'
                    ? 'Aprobada'
                    : activeRecord.status === 'archived'
                      ? 'Archivada'
                      : 'BORRADOR — no aprobada'}
                </span>
              </span>
              <span className="font-mono tabular-nums">Versión: {activeRecord.versionLabel}</span>
              <span className="font-mono">
                {activeRecord.providerUsed} / {activeRecord.modelUsed}
              </span>
              <span className="font-mono tabular-nums">
                Actualizada: {formatDateSafe(activeRecord.updatedAt)}
              </span>
            </div>
          </div>

          {/* Barra de pestañas del análisis */}
          <div className="flex overflow-x-auto border-b border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] px-3">
            {RESULT_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`px-3.5 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                      : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Contenido de la pestaña seleccionada */}
          <div className="p-5 space-y-4">
            {activeTab === 'structureSheet' ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-white/10">
                  <div className="flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 p-0.5 bg-neutral-50 dark:bg-[#0F0F0F] text-xs">
                    <button
                      type="button"
                      onClick={() => setIsEditingSheetManually(false)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        !isEditingSheetManually
                          ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                          : 'text-[#606060] dark:text-[#AAAAAA]'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Vista lectura</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingSheetManually(true)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                        isEditingSheetManually
                          ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                          : 'text-[#606060] dark:text-[#AAAAAA]'
                      }`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>Editar a mano</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopySheet}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:bg-neutral-100 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] cursor-pointer"
                  >
                    {copiedSheet ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>Copiada</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>Copiar ficha</span>
                      </>
                    )}
                  </button>
                </div>

                {isEditingSheetManually ? (
                  <textarea
                    value={activeRecord.structureSheetMarkdown}
                    onChange={(e) =>
                      setActiveRecord((prev) =>
                        prev ? { ...prev, structureSheetMarkdown: e.target.value } : prev
                      )
                    }
                    rows={18}
                    className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-4 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
                  />
                ) : (
                  <MarkdownRenderer content={activeRecord.structureSheetMarkdown} />
                )}

                {/* Acción: Pedir ajuste a la IA */}
                <div className="pt-4 mt-4 border-t border-neutral-200 dark:border-white/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#0F0F0F] dark:text-white flex items-center gap-1.5">
                      <Wand2 className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                      <span>Pedir ajuste a la IA sobre esta Ficha de Estructura</span>
                    </label>
                    <ModelExecutionSelector
                      config={config}
                      provider={effectiveProvider}
                      model={effectiveModel}
                      onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
                      onChangeModel={(nextModel) => setModelOverride(nextModel)}
                      disabled={isAdjusting}
                    />
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={adjustInstruction}
                      onChange={(e) => setAdjustInstruction(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !isAdjusting) {
                          void handleRequestAiAdjustment();
                        }
                      }}
                      placeholder="Ej: Haz más abstracta la etapa 3, separa mejor el puente a la oferta o añade un ejemplo de finanzas personales..."
                      className="flex-1 rounded-full border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-4 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
                    />
                    <button
                      type="button"
                      onClick={handleRequestAiAdjustment}
                      disabled={isAdjusting || !adjustInstruction.trim()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] hover:bg-[#272727] dark:hover:bg-[#D9D9D9] px-4 py-2 text-xs font-bold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                    >
                      {isAdjusting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Ajustando...</span>
                        </>
                      ) : (
                        <>
                          <Wand2 className="h-3.5 w-3.5" />
                          <span>Pedir ajuste a la IA</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <MarkdownRenderer content={activeRecord.analysisTabs[activeTab] || ''} />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
