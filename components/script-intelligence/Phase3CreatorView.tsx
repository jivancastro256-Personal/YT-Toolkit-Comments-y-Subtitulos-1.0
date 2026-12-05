'use client';

import React, { useState, useRef, useMemo } from 'react';
import {
  UploadCloud,
  Youtube,
  Loader2,
  Sparkles,
  Copy,
  Check,
  Download,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  CheckCircle2,
  FilePlus2,
  History,
  Trash2,
  Wand2,
  BookMarked,
  FileText,
  Layers,
} from 'lucide-react';
import {
  ScriptAiProvider,
  ScriptIntelligencePublicConfig,
  ScriptStructureRecord,
  ScriptWorkspaceDoc,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';
import { markdownToPlainText } from '@/lib/markdown-to-plain-text';
import {
  countPersonalizationMarks,
  MarkPreservationAudit,
} from '@/lib/script-phase3-parser';
import { readApiJson } from '@/lib/safe-fetch-json';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ModelExecutionSelector, PROVIDER_MODEL_PRESETS } from './ModelExecutionSelector';
import { InteractiveScriptEditor } from './InteractiveScriptEditor';

interface Phase3CreatorViewProps {
  config: ScriptIntelligencePublicConfig | null;
  structures: ScriptStructureRecord[];
  selectedStructureId: string | null;
  onSelectStructureId: (id: string | null) => void;
  savedDocs: ScriptWorkspaceDoc[];
  onSaveDoc: (doc: ScriptWorkspaceDoc) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
  onOpenLibrary: () => void;
  onOpenSettings: () => void;
}

interface Phase3ResultState {
  id: string;
  title: string;
  structureId?: string;
  structureTitle: string;
  adaptationMap: string;
  draftScript: string;
  draftControlNote: string;
  polishedScript: string;
  polishedControlNote: string;
  polishApplied: boolean;
  marksAudit?: MarkPreservationAudit;
  providerUsed: string;
  modelUsed: string;
  appliedParams: {
    polishAfter: boolean;
    intensity: 'suave' | 'intermedia';
    preserveParagraphs: 'auto' | 'yes' | 'no';
    targetLanguage: string;
    ctaOrOffer?: string;
    targetLength?: string;
  };
  updatedAt: number;
}

function docToPhase3Result(doc: ScriptWorkspaceDoc): Phase3ResultState {
  const meta = (doc.metadata || {}) as Record<string, any>;
  const hasPolished = Boolean(doc.secondaryOutput && doc.secondaryOutput.trim());
  return {
    id: doc.id,
    title: doc.title,
    structureId: doc.structureId,
    structureTitle: String(meta.structureTitle || 'Estructura A'),
    adaptationMap: String(meta.adaptationMap || ''),
    draftScript: doc.primaryOutput || '',
    draftControlNote: String(meta.draftControlNote || ''),
    polishedScript: doc.secondaryOutput || '',
    polishedControlNote: doc.controlNotes || '',
    polishApplied: hasPolished,
    marksAudit: meta.marksAudit as MarkPreservationAudit | undefined,
    providerUsed: String(meta.providerUsed || ''),
    modelUsed: String(meta.modelUsed || ''),
    appliedParams: {
      polishAfter: hasPolished,
      intensity: (meta.intensity as 'suave' | 'intermedia') || 'suave',
      preserveParagraphs: (meta.preserveParagraphs as 'auto' | 'yes' | 'no') || 'auto',
      targetLanguage: String(meta.targetLanguage || 'Español latinoamericano'),
      ctaOrOffer: meta.ctaOrOffer ? String(meta.ctaOrOffer) : undefined,
      targetLength: meta.targetLength ? String(meta.targetLength) : undefined,
    },
    updatedAt: doc.updatedAt,
  };
}

export function Phase3CreatorView({
  config,
  structures,
  selectedStructureId,
  onSelectStructureId,
  savedDocs,
  onSaveDoc,
  onDeleteDoc,
  onOpenLibrary,
  onOpenSettings,
}: Phase3CreatorViewProps) {
  const defaults = config?.defaults;

  // Estructura A: biblioteca o archivo/texto subido
  const [structureSourceMode, setStructureSourceMode] = useState<'library' | 'upload'>('library');
  const [uploadedStructureTitle, setUploadedStructureTitle] = useState('');
  const [uploadedStructureText, setUploadedStructureText] = useState('');
  const [showStructurePreview, setShowStructurePreview] = useState(false);

  // Contenido B
  const [contentBText, setContentBText] = useState('');
  const [contentBTitle, setContentBTitle] = useState('');
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [extractInfo, setExtractInfo] = useState<string | null>(null);
  const [isDraggingB, setIsDraggingB] = useState(false);

  // Parámetros Prompt 3 y Prompt 3.1
  const [ctaOrOffer, setCtaOrOffer] = useState('');
  const [targetLength, setTargetLength] = useState('');
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [polishAfter, setPolishAfter] = useState(true);
  const [intensity, setIntensity] = useState<'suave' | 'intermedia'>(
    () => defaults?.intensity || 'suave'
  );
  const [preserveParagraphs, setPreserveParagraphs] = useState<'auto' | 'yes' | 'no'>(
    () => defaults?.preserveParagraphs || 'auto'
  );
  const [targetLanguage, setTargetLanguage] = useState<string>(
    () => defaults?.targetLanguage || 'Español latinoamericano'
  );

  // Estados de UI y carga
  const [showInputPanel, setShowInputPanel] = useState(true);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);
  const [isExtractingStructure, setIsExtractingStructure] = useState(false);
  const [isExtractingB, setIsExtractingB] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [isPolishingOnDemand, setIsPolishingOnDemand] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Resultado actual
  const [result, setResult] = useState<Phase3ResultState | null>(null);
  const [activeTab, setActiveTab] = useState<'editor' | 'draft' | 'map' | 'notes'>('editor');
  const [copiedDoc, setCopiedDoc] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Selector de proveedor y modelo por ejecución
  const [providerOverride, setProviderOverride] = useState<ScriptAiProvider | null>(null);
  const [modelOverride, setModelOverride] = useState<string | null>(null);

  const structureFileRef = useRef<HTMLInputElement | null>(null);
  const contentBFileRef = useRef<HTMLInputElement | null>(null);

  // Valores derivados (antes de los handlers para cumplir reglas de React Compiler)
  const effectiveProvider: ScriptAiProvider =
    providerOverride ?? config?.activeProvider ?? 'gemini';
  const effectiveModel: string =
    modelOverride !== null
      ? modelOverride
      : config?.modelsByProvider[effectiveProvider] ||
        PROVIDER_MODEL_PRESETS[effectiveProvider]?.[0]?.value ||
        '';

  const availableLibraryStructures = useMemo(() => {
    const active = structures.filter((s) => s.status !== 'archived');
    return [...active].sort((a, b) => {
      if (a.status === 'approved' && b.status !== 'approved') return -1;
      if (a.status !== 'approved' && b.status === 'approved') return 1;
      return b.updatedAt - a.updatedAt;
    });
  }, [structures]);

  const selectedLibraryStructure = useMemo(() => {
    if (selectedStructureId) {
      const found = structures.find((s) => s.id === selectedStructureId);
      if (found) return found;
    }
    return availableLibraryStructures[0] || null;
  }, [selectedStructureId, structures, availableLibraryStructures]);

  const effectiveStructureMarkdown =
    structureSourceMode === 'library'
      ? selectedLibraryStructure?.structureSheetMarkdown || ''
      : uploadedStructureText;

  const effectiveStructureTitle =
    structureSourceMode === 'library'
      ? selectedLibraryStructure?.name || ''
      : uploadedStructureTitle.trim() || 'Estructura subida manualmente';

  const wordCountB = contentBText.trim() ? contentBText.trim().split(/\s+/).length : 0;
  const charCountB = contentBText.length;

  const activeFinalScriptText = result
    ? result.polishApplied
      ? result.polishedScript
      : result.draftScript
    : '';

  const pendingCounts = useMemo(
    () => countPersonalizationMarks(activeFinalScriptText),
    [activeFinalScriptText]
  );

  // Handlers de carga de archivos y YouTube
  const handleUploadStructureFile = async (file: File) => {
    setIsExtractingStructure(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/script-intelligence/extract', {
        method: 'POST',
        body: formData,
      });
      const data = await readApiJson(res, 'Lectura de estructura');
      if (!res.ok) throw new Error(data.error || 'No se pudo leer la ficha de estructura');
      setUploadedStructureText(data.text);
      setUploadedStructureTitle(file.name.replace(/\.[^.]+$/, ''));
      setStructureSourceMode('upload');
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error leyendo la ficha subida');
    } finally {
      setIsExtractingStructure(false);
    }
  };

  const handleUploadContentBFile = async (file: File) => {
    setIsExtractingB(true);
    setErrorMsg(null);
    setExtractInfo(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/script-intelligence/extract', {
        method: 'POST',
        body: formData,
      });
      const data = await readApiJson(res, 'Lectura de Contenido B');
      if (!res.ok) throw new Error(data.error || 'No se pudo leer el archivo del Contenido B');
      setContentBText(data.text);
      if (!contentBTitle.trim() && data.sourceTitleOrUrl) {
        setContentBTitle(data.sourceTitleOrUrl);
      }
      setExtractInfo(
        `${data.fileName} (${String(data.sourceType).toUpperCase()}) · ${data.wordCount} palabras`
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error leyendo Contenido B');
    } finally {
      setIsExtractingB(false);
    }
  };

  const handleExtractYouTubeB = async () => {
    if (!youtubeUrlInput.trim()) return;
    setIsExtractingB(true);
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
        if (data.sourceTitle && !contentBTitle.trim()) {
          setContentBTitle(data.sourceTitle);
        }
        throw new Error(data.error || 'No se pudo obtener la transcripción del video');
      }
      setContentBText(data.text);
      if (data.sourceTitle) setContentBTitle(data.sourceTitle);
      setExtractInfo(
        `YouTube · ${data.sourceTitle || data.videoId} · ${data.wordCount} palabras`
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error extrayendo transcripción de YouTube');
    } finally {
      setIsExtractingB(false);
    }
  };

  const persistResultToSupabase = async (nextRes: Phase3ResultState) => {
    const doc: ScriptWorkspaceDoc = {
      id: nextRes.id,
      phase: 'phase3',
      title: nextRes.title,
      sourceText: contentBText,
      primaryOutput: nextRes.draftScript,
      secondaryOutput: nextRes.polishedScript || undefined,
      controlNotes: nextRes.polishedControlNote || nextRes.draftControlNote,
      structureId: nextRes.structureId,
      metadata: {
        structureTitle: nextRes.structureTitle,
        adaptationMap: nextRes.adaptationMap,
        draftControlNote: nextRes.draftControlNote,
        polishedControlNote: nextRes.polishedControlNote,
        marksAudit: nextRes.marksAudit,
        providerUsed: nextRes.providerUsed,
        modelUsed: nextRes.modelUsed,
        ...nextRes.appliedParams,
      },
      createdAt: savedDocs.find((d) => d.id === nextRes.id)?.createdAt || nextRes.updatedAt,
      updatedAt: nextRes.updatedAt,
    };
    await onSaveDoc(doc);
  };

  const handleRunPhase3 = async () => {
    if (!effectiveStructureMarkdown.trim() || effectiveStructureMarkdown.trim().length < 40) {
      setErrorMsg(
        'Selecciona una Estructura A guardada en la Biblioteca o sube una ficha .md/.txt antes de crear el guion.'
      );
      return;
    }
    if (!contentBText.trim() || contentBText.trim().length < 40) {
      setErrorMsg('Pega o sube el Contenido B (mínimo 40 caracteres).');
      return;
    }

    setIsRunning(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    try {
      const res = await fetch('/api/script-intelligence/phase3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'full',
          structureSheetMarkdown: effectiveStructureMarkdown.trim(),
          structureTitle: effectiveStructureTitle,
          structureStatus:
            structureSourceMode === 'library'
              ? selectedLibraryStructure?.status
              : 'manual',
          contentBText: contentBText.trim(),
          contentBTitle: contentBTitle.trim(),
          ctaOrOffer: ctaOrOffer.trim(),
          targetLength: targetLength.trim(),
          additionalInstructions: additionalInstructions.trim(),
          polishAfter,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Creación de guion (Fase 3)');
      if (!res.ok) {
        throw new Error(data.error || 'Error ejecutando la Fase 3');
      }

      const now = Date.now();
      const nextRes: Phase3ResultState = {
        id: result?.id || `doc3_${now}_${Math.random().toString(36).slice(2, 7)}`,
        title: contentBTitle.trim() || data.suggestedTitle || 'Guion Creado',
        structureId:
          structureSourceMode === 'library' ? selectedLibraryStructure?.id : undefined,
        structureTitle: effectiveStructureTitle || 'Estructura A',
        adaptationMap: data.adaptationMap || '',
        draftScript: data.draftScript || '',
        draftControlNote: data.draftControlNote || '',
        polishedScript: data.polishedScript || '',
        polishedControlNote: data.polishedControlNote || '',
        polishApplied: Boolean(data.polishApplied),
        marksAudit: data.marksAudit,
        providerUsed: data.providerUsed,
        modelUsed: data.modelUsed,
        appliedParams: {
          ...data.appliedParams,
          ctaOrOffer: ctaOrOffer.trim() || undefined,
          targetLength: targetLength.trim() || undefined,
        },
        updatedAt: now,
      };

      setResult(nextRes);
      setActiveTab('editor');
      setShowInputPanel(false);
      await persistResultToSupabase(nextRes);
      setFeedbackMsg(
        nextRes.polishApplied
          ? 'Pipeline completado: Prompt 3 (Replicación) → Prompt 3.1 (Pulido hablado) ejecutados. Reemplaza las marcas pendientes en el editor.'
          : 'Guion base generado con Prompt 3 y guardado en Supabase.'
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error al crear el guion en Fase 3');
    } finally {
      setIsRunning(false);
    }
  };

  const handlePolishNow = async () => {
    if (!result || !result.draftScript.trim()) return;
    setIsPolishingOnDemand(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    try {
      const res = await fetch('/api/script-intelligence/phase3', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'polish_only',
          draftScriptOverride: result.draftScript,
          existingAdaptationMap: result.adaptationMap,
          contentBTitle: result.title,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Pulido de guion (Prompt 3.1)');
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo ejecutar el Prompt 3.1');
      }

      const now = Date.now();
      const updated: Phase3ResultState = {
        ...result,
        polishedScript: data.polishedScript || '',
        polishedControlNote: data.polishedControlNote || '',
        polishApplied: true,
        marksAudit: data.marksAudit,
        providerUsed: data.providerUsed,
        modelUsed: data.modelUsed,
        appliedParams: {
          ...result.appliedParams,
          polishAfter: true,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
        },
        updatedAt: now,
      };

      setResult(updated);
      setActiveTab('editor');
      await persistResultToSupabase(updated);
      setFeedbackMsg('Pulido con Prompt 3.1 aplicado conservando las marcas de personalización.');
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error al pulir con Prompt 3.1');
    } finally {
      setIsPolishingOnDemand(false);
    }
  };

  const handleUpdateFinalScript = (nextScript: string) => {
    if (!result) return;
    const now = Date.now();
    const updated: Phase3ResultState = result.polishApplied
      ? { ...result, polishedScript: nextScript, updatedAt: now }
      : { ...result, draftScript: nextScript, updatedAt: now };
    setResult(updated);
    void persistResultToSupabase(updated);
  };

  const handleCopyPlainText = async () => {
    if (!activeFinalScriptText) return;
    const plain = markdownToPlainText(activeFinalScriptText);
    await navigator.clipboard.writeText(plain);
    setCopiedDoc(true);
    setFeedbackMsg(
      'Texto plano copiado al portapapeles (sin marcas Markdown, listo para pegar en Word o Docs).'
    );
    setTimeout(() => setCopiedDoc(false), 2000);
  };

  const handleDownloadMd = () => {
    if (!result || !activeFinalScriptText) return;
    const slug =
      result.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'guion-creado';
    const blob = new Blob([activeFinalScriptText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-guion.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleLoadSavedDoc = (doc: ScriptWorkspaceDoc) => {
    setContentBText(doc.sourceText || '');
    setContentBTitle(doc.title);
    if (doc.structureId) {
      onSelectStructureId(doc.structureId);
    }
    const converted = docToPhase3Result(doc);
    setResult(converted);
    setActiveTab('editor');
    setShowInputPanel(false);
    setShowHistoryDrawer(false);
    setErrorMsg(null);
    setFeedbackMsg(null);
  };

  const handleNewScript = () => {
    setResult(null);
    setContentBText('');
    setContentBTitle('');
    setYoutubeUrlInput('');
    setExtractInfo(null);
    setCtaOrOffer('');
    setTargetLength('');
    setAdditionalInstructions('');
    setShowInputPanel(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
  };

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/10 pb-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F0F0F] dark:text-white font-heading">
            3. Crear guion — Script Replicator &amp; Polisher (Prompts 3 y 3.1)
          </h2>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            Aplica una Estructura A aprobada sobre un Contenido B nuevo (Prompt 3), pule la voz hablada (Prompt 3.1) y personaliza las marcas <code className="font-mono">(CAMBIAR)</code> en su lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {result && (
            <button
              type="button"
              onClick={handleNewScript}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Nuevo guion</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHistoryDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap shrink-0"
          >
            <History className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <span>Guiones creados ({savedDocs.length})</span>
          </button>
        </div>
      </div>

      {/* Historial de guiones creados en Supabase */}
      {showHistoryDrawer && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
              Guiones creados guardados en Supabase
            </h3>
            <button
              type="button"
              onClick={() => setShowHistoryDrawer(false)}
              className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
            >
              Cerrar
            </button>
          </div>

          {savedDocs.length === 0 ? (
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] py-2">
              Aún no hay guiones guardados en Fase 3.
            </p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-white/10 max-h-64 overflow-y-auto">
              {savedDocs.map((doc) => {
                const counts = countPersonalizationMarks(
                  doc.secondaryOutput || doc.primaryOutput || ''
                );
                const isConfirming = confirmDeleteId === doc.id;
                return (
                  <div
                    key={doc.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => handleLoadSavedDoc(doc)}
                      className="text-left min-w-0 flex-1 hover:text-[#065FD4] dark:hover:text-[#3EA6FF] cursor-pointer"
                    >
                      <p className="font-bold text-[#0F0F0F] dark:text-white truncate">
                        {doc.title}
                      </p>
                      <p className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                        {doc.secondaryOutput ? '3 + 3.1' : 'Solo 3'} ·{' '}
                        {counts.totalCount === 0
                          ? 'Sin marcas pendientes'
                          : `${counts.cambiarCount} CAMBIAR · ${counts.optionalCount} OPCIONAL`}{' '}
                        · {formatDateSafe(doc.updatedAt)}
                      </p>
                    </button>

                    {isConfirming ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            setConfirmDeleteId(null);
                            await onDeleteDoc(doc.id);
                            if (result?.id === doc.id) setResult(null);
                          }}
                          className="px-2 py-0.5 rounded bg-rose-600 dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white text-[11px] font-bold cursor-pointer"
                        >
                          Borrar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-1.5 py-0.5 rounded border border-neutral-200 dark:border-white/10 dark:text-[#F1F1F1] text-[11px] cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        className="p-1.5 rounded-lg text-[#606060] hover:text-rose-600 hover:bg-rose-50 dark:text-[#AAAAAA] dark:hover:text-[#FF8983] dark:hover:bg-[#2A1517] cursor-pointer"
                        title="Eliminar guion"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Alertas */}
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
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-950/30 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Toggle de entradas cuando ya existe resultado */}
      {result && (
        <button
          type="button"
          onClick={() => setShowInputPanel((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
        >
          {showInputPanel ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
          <span>
            {showInputPanel
              ? 'Ocultar entradas (Estructura A + Contenido B)'
              : 'Mostrar Estructura A, Contenido B y parámetros'}
          </span>
        </button>
      )}

      {/* PANEL DE ENTRADAS: ESTRUCTURA A + CONTENIDO B + PARÁMETROS */}
      {showInputPanel && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-6">
          {/* BLOQUE 1: ESTRUCTURA A */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F0F0F] dark:text-white">
                  1. Estructura A (Guía persuasiva)
                </h3>
              </div>

              <div className="flex items-center gap-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setStructureSourceMode('library')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    structureSourceMode === 'library'
                      ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                      : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                  }`}
                >
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>Biblioteca ({availableLibraryStructures.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStructureSourceMode('upload')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-semibold cursor-pointer ${
                    structureSourceMode === 'upload'
                      ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                      : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                  }`}
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Subir archivo / pegar</span>
                </button>
              </div>
            </div>

            {structureSourceMode === 'library' ? (
              availableLibraryStructures.length === 0 ? (
                <div className="rounded-xl border border-dashed border-neutral-200 dark:border-white/10 bg-neutral-50/60 dark:bg-[#0F0F0F] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-[#606060] dark:text-[#AAAAAA]">
                    No tienes estructuras guardadas en la Biblioteca todavía. Crea una en Fase 1 o sube un archivo <code className="font-mono">.md</code>.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStructureSourceMode('upload')}
                      className="px-3 py-1.5 rounded-lg border border-neutral-200 dark:border-white/10 font-semibold text-[#0F0F0F] dark:text-white dark:hover:bg-[#272727] cursor-pointer"
                    >
                      Subir archivo .md
                    </button>
                    <button
                      type="button"
                      onClick={onOpenLibrary}
                      className="px-3.5 py-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] font-bold text-white cursor-pointer transition-colors"
                    >
                      Ir a Biblioteca
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Seleccionar Estructura A de la biblioteca"
                      value={selectedLibraryStructure?.id || ''}
                      onChange={(e) => onSelectStructureId(e.target.value)}
                      className="flex-1 min-w-[240px] rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
                    >
                      {availableLibraryStructures.map((s) => (
                        <option key={s.id} value={s.id} className="dark:bg-[#181818]">
                          {s.name} · {s.status === 'approved' ? 'Aprobada' : 'Borrador'} ·{' '}
                          {s.versionLabel}
                        </option>
                      ))}
                    </select>

                    {selectedLibraryStructure && (
                      <button
                        type="button"
                        onClick={() => setShowStructurePreview((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        <span>{showStructurePreview ? 'Ocultar ficha' : 'Ver ficha A'}</span>
                      </button>
                    )}
                  </div>

                  {selectedLibraryStructure && selectedLibraryStructure.status === 'draft' && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      Nota: Esta ficha está en estado Borrador ({selectedLibraryStructure.versionLabel}). Puedes usarla directamente o validarla primero en Fase 1.
                    </p>
                  )}

                  {showStructurePreview && selectedLibraryStructure && (
                    <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] p-4 max-h-72 overflow-y-auto">
                      <MarkdownRenderer content={selectedLibraryStructure.structureSheetMarkdown} />
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    ref={structureFileRef}
                    type="file"
                    accept=".md,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadStructureFile(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => structureFileRef.current?.click()}
                    disabled={isExtractingStructure}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
                  >
                    {isExtractingStructure ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UploadCloud className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    )}
                    <span>Subir ficha (.md / .txt)</span>
                  </button>
                  <input
                    type="text"
                    value={uploadedStructureTitle}
                    onChange={(e) => setUploadedStructureTitle(e.target.value)}
                    placeholder="Nombre opcional de esta estructura..."
                    className="flex-1 min-w-[200px] rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                  />
                </div>
                <textarea
                  value={uploadedStructureText}
                  onChange={(e) => setUploadedStructureText(e.target.value)}
                  rows={5}
                  placeholder="Pega aquí la Ficha de Estructura (A-H) si prefieres no cargarla desde la biblioteca..."
                  className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-3 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
                />
              </div>
            )}
          </div>

          {/* BLOQUE 2: CONTENIDO B */}
          <div className="space-y-3 pt-4 border-t border-neutral-100 dark:border-white/10">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#0F0F0F] dark:text-white">
              2. Contenido B (Material fuente del nuevo guion)
            </h3>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Subida archivo */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingB(true);
                }}
                onDragLeave={() => setIsDraggingB(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingB(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleUploadContentBFile(f);
                }}
                onClick={() => contentBFileRef.current?.click()}
                className={`rounded-xl border border-dashed p-4 flex items-center gap-3 cursor-pointer transition-colors ${
                  isDraggingB
                    ? 'border-[#0F0F0F] bg-[#F2F2F2]/60 dark:border-white/30 dark:bg-[#272727]'
                    : 'border-neutral-300 dark:border-white/15 hover:bg-neutral-50 dark:hover:bg-[#212121]'
                }`}
              >
                <input
                  ref={contentBFileRef}
                  type="file"
                  accept=".txt,.md,.srt,.pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadContentBFile(f);
                    e.target.value = '';
                  }}
                />
                <div className="h-9 w-9 rounded-lg bg-[#F2F2F2] dark:bg-[#272727] flex items-center justify-center shrink-0">
                  {isExtractingB ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  ) : (
                    <UploadCloud className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                    Subir archivo del Contenido B
                  </p>
                  <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                    Transcripción, clase o borrador (TXT, MD, SRT, PDF)
                  </p>
                </div>
              </div>

              {/* URL YouTube */}
              <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] p-4 flex flex-col justify-center gap-2">
                <label className="text-xs font-bold text-[#0F0F0F] dark:text-white flex items-center gap-1.5">
                  <Youtube className="h-3.5 w-3.5 text-rose-600 dark:text-[#FF0000]" />
                  <span>O extraer transcripción de un video de YouTube</span>
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={youtubeUrlInput}
                    onChange={(e) => setYoutubeUrlInput(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="flex-1 min-w-0 rounded-full border border-[#CCCCCC] dark:border-[#303030] bg-white dark:bg-[#121212] px-3.5 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
                  />
                  <button
                    type="button"
                    onClick={handleExtractYouTubeB}
                    disabled={isExtractingB || !youtubeUrlInput.trim()}
                    className="px-3.5 py-1.5 rounded-full bg-[#0F0F0F] dark:bg-[#272727] hover:bg-[#272727] dark:hover:bg-[#3F3F3F] text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                  >
                    {isExtractingB ? 'Extrayendo...' : 'Extraer'}
                  </button>
                </div>
              </div>
            </div>

            {extractInfo && (
              <p className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                Cargado: {extractInfo}
              </p>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="md:col-span-2 space-y-1">
                <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                  Título o tema para el nuevo guion (opcional)
                </label>
                <input
                  type="text"
                  value={contentBTitle}
                  onChange={(e) => setContentBTitle(e.target.value)}
                  placeholder="Ej: Cómo automatizar tu flujo de clientes sin contratar equipo"
                  className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                  Duración o extensión objetivo (opcional)
                </label>
                <input
                  type="text"
                  value={targetLength}
                  onChange={(e) => setTargetLength(e.target.value)}
                  placeholder="Ej: ~8 minutos o 1400 palabras"
                  className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Texto del Contenido B (notas, transcripción o guion fuente)
                </label>
                <span className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                  {wordCountB.toLocaleString()} palabras · {charCountB.toLocaleString()} caracteres
                </span>
              </div>
              <textarea
                value={contentBText}
                onChange={(e) => setContentBText(e.target.value)}
                rows={8}
                placeholder="Pega aquí las ideas, transcripción o material de Contenido B. Recuerda: lo que el autor de B cuente como experiencia suya quedará marcado automáticamente con (CAMBIAR)..."
                className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-3.5 text-xs leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
              />
            </div>
          </div>

          {/* BLOQUE 3: PARÁMETROS DE PROMPT 3 Y PROMPT 3.1 */}
          <div className="pt-4 border-t border-neutral-100 dark:border-white/10 space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
              3. Oferta, instrucciones y parámetros de pulido (Prompts 3 y 3.1)
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  CTA u oferta propia (opcional)
                </label>
                <input
                  type="text"
                  value={ctaOrOffer}
                  onChange={(e) => setCtaOrOffer(e.target.value)}
                  placeholder="Si lo dejas vacío, incluirá una CTA genérica con marca (CAMBIAR)"
                  className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Instrucciones adicionales (opcional)
                </label>
                <input
                  type="text"
                  value={additionalInstructions}
                  onChange={(e) => setAdditionalInstructions(e.target.value)}
                  placeholder="Ej: Prioriza los 3 errores iniciales y mantén un tono directo"
                  className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Pulir después (Prompt 3.1)
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setPolishAfter(true)}
                    className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                      polishAfter
                        ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA]'
                    }`}
                  >
                    Sí (3 → 3.1)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPolishAfter(false)}
                    className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                      !polishAfter
                        ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA]'
                    }`}
                  >
                    No (Solo 3)
                  </button>
                </div>
              </div>

              {polishAfter && (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      Intensidad (3.1)
                    </label>
                    <select
                      value={intensity}
                      onChange={(e) => setIntensity(e.target.value as 'suave' | 'intermedia')}
                      className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
                    >
                      <option value="suave" className="dark:bg-[#181818]">Suave (predeterminada)</option>
                      <option value="intermedia" className="dark:bg-[#181818]">Intermedia</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      Conservar párrafos y oraciones
                    </label>
                    <select
                      value={preserveParagraphs}
                      onChange={(e) =>
                        setPreserveParagraphs(e.target.value as 'auto' | 'yes' | 'no')
                      }
                      className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
                    >
                      <option value="auto" className="dark:bg-[#181818]">Automático</option>
                      <option value="yes" className="dark:bg-[#181818]">Sí (conservar cantidad)</option>
                      <option value="no" className="dark:bg-[#181818]">No (permitir ajuste)</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      Idioma de destino (3.1)
                    </label>
                    <input
                      type="text"
                      value={targetLanguage}
                      onChange={(e) => setTargetLanguage(e.target.value)}
                      placeholder="Español latinoamericano"
                      className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Barra de ejecución */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-neutral-100 dark:border-white/10">
            <ModelExecutionSelector
              config={config}
              provider={effectiveProvider}
              model={effectiveModel}
              onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
              onChangeModel={(nextModel) => setModelOverride(nextModel)}
              disabled={isRunning}
            />

            <button
              type="button"
              onClick={handleRunPhase3}
              disabled={
                isRunning ||
                !effectiveStructureMarkdown.trim() ||
                !contentBText.trim()
              }
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {polishAfter
                      ? 'Creando (Prompt 3) → Puliendo (3.1)...'
                      : 'Creando guion con Prompt 3...'}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {polishAfter
                      ? 'Crear y Pulir Guion (Prompt 3 → 3.1)'
                      : 'Crear Guion Base (Prompt 3)'}
                  </span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* RESULTADO Y EDITOR INTERACTIVO DE MARCAS */}
      {result && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden">
          {/* Cabecera */}
          <div className="p-5 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/40 dark:bg-[#212121] flex flex-wrap items-center justify-between gap-4">
            <div className="flex-1 min-w-[240px] space-y-1">
              <input
                type="text"
                value={result.title}
                onChange={(e) => {
                  const nextTitle = e.target.value;
                  const updated = { ...result, title: nextTitle, updatedAt: Date.now() };
                  setResult(updated);
                  void persistResultToSupabase(updated);
                }}
                className="w-full bg-transparent text-base font-bold text-[#0F0F0F] dark:text-white font-heading focus:outline-none border-b border-transparent focus:border-[#1C62B9] dark:focus:border-[#1C62B9]"
              />
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                <span>Estructura A: {result.structureTitle}</span>
                <span>·</span>
                <span>
                  {result.polishApplied
                    ? `Pulido (${result.appliedParams.intensity} · ${result.appliedParams.targetLanguage})`
                    : 'Solo Prompt 3 (sin pulido 3.1)'}
                </span>
                <span>·</span>
                <span>
                  {result.providerUsed} / {result.modelUsed}
                </span>
                <span>·</span>
                <span
                  className={
                    pendingCounts.totalCount === 0
                      ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                      : 'text-amber-700 dark:text-amber-300 font-bold'
                  }
                >
                  {pendingCounts.totalCount === 0
                    ? '0 marcas pendientes'
                    : `${pendingCounts.cambiarCount} CAMBIAR · ${pendingCounts.optionalCount} OPCIONAL`}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopyPlainText}
                title="Copiar como texto plano limpio listo para pegar en Word o Docs"
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedDoc ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Texto copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar texto</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleDownloadMd}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Descargar .md</span>
              </button>
            </div>
          </div>

          {/* Barra de pestañas */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] px-3">
            <div className="flex overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('editor')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'editor'
                    ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                    : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                }`}
              >
                {result.polishApplied ? 'Guion final (Prompt 3.1)' : 'Guion generado (Prompt 3)'}
              </button>

              {result.polishApplied && (
                <button
                  type="button"
                  onClick={() => setActiveTab('draft')}
                  className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === 'draft'
                      ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                      : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  Borrador base (Prompt 3)
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveTab('map')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'map'
                    ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                    : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                }`}
              >
                Mapa de adaptación A → B
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('notes')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'notes'
                    ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                    : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                }`}
              >
                Nota de control y marcas
              </button>
            </div>

            {!result.polishApplied && (
              <div className="flex flex-wrap items-center gap-2 py-1.5">
                <button
                  type="button"
                  onClick={handlePolishNow}
                  disabled={isPolishingOnDemand}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isPolishingOnDemand ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isPolishingOnDemand ? 'Puliendo (3.1)...' : 'Pulir ahora con Prompt 3.1'}
                  </span>
                </button>
                <ModelExecutionSelector
                  config={config}
                  provider={effectiveProvider}
                  model={effectiveModel}
                  onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
                  onChangeModel={(nextModel) => setModelOverride(nextModel)}
                  disabled={isPolishingOnDemand}
                />
              </div>
            )}
          </div>

          {/* Contenido de la pestaña seleccionada */}
          <div className="p-5 sm:p-6">
            {activeTab === 'editor' && (
              <InteractiveScriptEditor
                scriptText={activeFinalScriptText}
                onChangeScript={handleUpdateFinalScript}
                onCommitManualEdit={async () => {
                  await persistResultToSupabase(result);
                  setFeedbackMsg('Cambios en el guion guardados en Supabase.');
                }}
              />
            )}

            {activeTab === 'draft' && (
              <div className="space-y-3">
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Versión original producida por el <strong>Prompt 3 (Script Replicator)</strong> en el idioma del Contenido B antes de pasar al Prompt 3.1.
                </p>
                <MarkdownRenderer content={result.draftScript} />
              </div>
            )}

            {activeTab === 'map' && (
              <div className="space-y-3">
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Correspondencia entre las etapas persuasivas de la Estructura A y el material aportado en el Contenido B.
                </p>
                <MarkdownRenderer content={result.adaptationMap} />
              </div>
            )}

            {activeTab === 'notes' && (
              <div className="space-y-5">
                {result.marksAudit && (
                  <div
                    className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-start gap-2.5 ${
                      result.marksAudit.exactMatch
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300'
                        : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-300'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{result.marksAudit.summaryLine}</span>
                  </div>
                )}

                {result.polishApplied && result.polishedControlNote && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                      Nota de control del Pulido (Prompt 3.1)
                    </h4>
                    <MarkdownRenderer content={result.polishedControlNote} />
                  </div>
                )}

                {result.draftControlNote && (
                  <div className="space-y-2 pt-3 border-t border-neutral-200 dark:border-white/10">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                      Nota de control estructural (Prompt 3 · Bloque C)
                    </h4>
                    <MarkdownRenderer content={result.draftControlNote} />
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
