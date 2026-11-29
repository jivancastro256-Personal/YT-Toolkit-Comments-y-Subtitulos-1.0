'use client';

import React, { useState, useRef } from 'react';
import {
  UploadCloud,
  Youtube,
  Loader2,
  Sparkles,
  Copy,
  Check,
  Download,
  Eye,
  Pencil,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  CheckCircle2,
  FilePlus2,
  History,
  Trash2,
  Wand2,
  Info,
  FileDown,
} from 'lucide-react';
import {
  ScriptAiProvider,
  ScriptAvatarRunItem,
  ScriptIntelligencePublicConfig,
  ScriptPersuaderRunItem,
  ScriptWorkspaceDoc,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';
import { markdownToPlainText } from '@/lib/markdown-to-plain-text';
import { downloadMarkdownAsPdf } from '@/lib/markdown-pdf';
import { readApiJson } from '@/lib/safe-fetch-json';
import { validatePersuaderInputLength } from '@/lib/script-persuader-utils';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ModelExecutionSelector, PROVIDER_MODEL_PRESETS } from './ModelExecutionSelector';
import { Phase2PersuaderPanel } from './Phase2PersuaderPanel';
import { Phase2AvatarPanel } from './Phase2AvatarPanel';

interface Phase2FormatterViewProps {
  config: ScriptIntelligencePublicConfig | null;
  savedDocs: ScriptWorkspaceDoc[];
  initialDoc: ScriptWorkspaceDoc | null;
  onSaveDoc: (doc: ScriptWorkspaceDoc) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
  onOpenSettings: () => void;
}

interface Phase2ResultState {
  id: string;
  title: string;
  formattedDocument: string;
  formattedNote: string;
  refinedDocument: string;
  refinedNote: string;
  refineApplied: boolean;
  providerUsed: string;
  modelUsed: string;
  appliedParams: {
    interventionLevel: 1 | 2 | 3;
    timestamps: 'keep' | 'remove';
    refineAfter: boolean;
    intensity: 'suave' | 'intermedia';
    preserveParagraphs: 'auto' | 'yes' | 'no';
    targetLanguage: string;
  };
  persuaderLatest?: ScriptPersuaderRunItem | null;
  persuaderHistory?: ScriptPersuaderRunItem[];
  avatarLatest?: ScriptAvatarRunItem | null;
  avatarHistory?: ScriptAvatarRunItem[];
  updatedAt: number;
}

function docToResultState(doc: ScriptWorkspaceDoc): Phase2ResultState {
  const meta = (doc.metadata || {}) as Record<string, any>;
  const hasRefined = Boolean(doc.secondaryOutput && doc.secondaryOutput.trim());
  const persuaderLatest = (meta.persuaderLatest as ScriptPersuaderRunItem | undefined) || null;
  const persuaderHistory = Array.isArray(meta.persuaderHistory)
    ? (meta.persuaderHistory as ScriptPersuaderRunItem[])
    : persuaderLatest
      ? [persuaderLatest]
      : [];
  const avatarLatest = (meta.avatarLatest as ScriptAvatarRunItem | undefined) || null;
  const avatarHistory = Array.isArray(meta.avatarHistory)
    ? (meta.avatarHistory as ScriptAvatarRunItem[])
    : avatarLatest
      ? [avatarLatest]
      : [];
  return {
    id: doc.id,
    title: doc.title,
    formattedDocument: doc.primaryOutput,
    formattedNote: String(meta.formattedNote || ''),
    refinedDocument: doc.secondaryOutput || '',
    refinedNote: doc.controlNotes || '',
    refineApplied: hasRefined,
    providerUsed: String(meta.providerUsed || ''),
    modelUsed: String(meta.modelUsed || ''),
    appliedParams: {
      interventionLevel: (meta.interventionLevel as 1 | 2 | 3) || 2,
      timestamps: (meta.timestamps as 'keep' | 'remove') || 'keep',
      refineAfter: hasRefined,
      intensity: (meta.intensity as 'suave' | 'intermedia') || 'suave',
      preserveParagraphs: (meta.preserveParagraphs as 'auto' | 'yes' | 'no') || 'auto',
      targetLanguage: String(meta.targetLanguage || 'Español latinoamericano'),
    },
    persuaderLatest,
    persuaderHistory,
    avatarLatest,
    avatarHistory,
    updatedAt: doc.updatedAt,
  };
}

export function Phase2FormatterView({
  config,
  savedDocs,
  initialDoc,
  onSaveDoc,
  onDeleteDoc,
  onOpenSettings,
}: Phase2FormatterViewProps) {
  const defaults = config?.defaults;

  // Entradas
  const [transcriptText, setTranscriptText] = useState(() => initialDoc?.sourceText || '');
  const [sourceTitle, setSourceTitle] = useState(() => initialDoc?.title || '');
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [extractInfo, setExtractInfo] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [showInputPanel, setShowInputPanel] = useState(() => !initialDoc);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState(false);

  // Parámetros
  const [interventionLevel, setInterventionLevel] = useState<1 | 2 | 3>(
    () => defaults?.interventionLevel || 2
  );
  const [timestamps, setTimestamps] = useState<'keep' | 'remove'>(
    () => defaults?.timestamps || 'keep'
  );
  const [refineAfter, setRefineAfter] = useState<boolean>(
    () => defaults?.refineAfter ?? true
  );
  const [intensity, setIntensity] = useState<'suave' | 'intermedia'>(
    () => defaults?.intensity || 'suave'
  );
  const [preserveParagraphs, setPreserveParagraphs] = useState<'auto' | 'yes' | 'no'>(
    () => defaults?.preserveParagraphs || 'auto'
  );
  const [targetLanguage, setTargetLanguage] = useState<string>(
    () => defaults?.targetLanguage || 'Español latinoamericano'
  );

  // Estados de ejecución
  const [isExtracting, setIsExtracting] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [runningStepLabel, setRunningStepLabel] = useState<string>('');
  const [isRefiningOnDemand, setIsRefiningOnDemand] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Resultado actual (Fase 2: Formatter/Refiner)
  const initialIsStandalonePersuader = Boolean(
    initialDoc && (initialDoc.metadata as Record<string, any> | undefined)?.mode === 'persuader_standalone'
  );
  const initialPersuaderLatest =
    ((initialDoc?.metadata as Record<string, any> | undefined)?.persuaderLatest as
      | ScriptPersuaderRunItem
      | undefined) || null;
  const initialPersuaderHistory = Array.isArray(
    (initialDoc?.metadata as Record<string, any> | undefined)?.persuaderHistory
  )
    ? ((initialDoc?.metadata as Record<string, any>).persuaderHistory as ScriptPersuaderRunItem[])
    : initialPersuaderLatest
      ? [initialPersuaderLatest]
      : [];

  const [result, setResult] = useState<Phase2ResultState | null>(() =>
    initialDoc && !initialIsStandalonePersuader ? docToResultState(initialDoc) : null
  );
  const [activeDocTab, setActiveDocTab] = useState<'refined' | 'formatted' | 'persuader'>(() => {
    if (initialIsStandalonePersuader) return 'persuader';
    return initialDoc?.secondaryOutput ? 'refined' : 'formatted';
  });
  const [isEditingManually, setIsEditingManually] = useState(false);
  const [copiedDoc, setCopiedDoc] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Estados específicos de Script Persuader (Prompt 2.2)
  const [persuaderTitle, setPersuaderTitle] = useState(
    () => (initialIsStandalonePersuader ? initialDoc?.title || '' : '')
  );
  const [persuaderInputText, setPersuaderInputText] = useState(
    () => initialPersuaderLatest?.inputText || initialDoc?.secondaryOutput || ''
  );
  const [standalonePersuaderDocId, setStandalonePersuaderDocId] = useState<string | null>(
    () => (initialIsStandalonePersuader && initialDoc ? initialDoc.id : null)
  );
  const [standalonePersuaderRun, setStandalonePersuaderRun] =
    useState<ScriptPersuaderRunItem | null>(() =>
      initialIsStandalonePersuader ? initialPersuaderLatest : null
    );
  const [standalonePersuaderHistory, setStandalonePersuaderHistory] = useState<
    ScriptPersuaderRunItem[]
  >(() => (initialIsStandalonePersuader ? initialPersuaderHistory : []));
  const [underlineEnabled, setUnderlineEnabled] = useState(false);
  const [includeMaestroSystem, setIncludeMaestroSystem] = useState(false);
  const [isPersuaderRunning, setIsPersuaderRunning] = useState(false);
  const [persuaderErrorMsg, setPersuaderErrorMsg] = useState<string | null>(null);
  const [persuaderFeedbackMsg, setPersuaderFeedbackMsg] = useState<string | null>(null);
  const persuaderAbortRef = useRef<AbortController | null>(null);

  // Estados específicos de Extractor de Avatar (Prompt 2.3)
  const [avatarIncludeMaestroSystem, setAvatarIncludeMaestroSystem] = useState(false);
  const [isAvatarRunning, setIsAvatarRunning] = useState(false);
  const [avatarErrorMsg, setAvatarErrorMsg] = useState<string | null>(null);
  const [avatarFeedbackMsg, setAvatarFeedbackMsg] = useState<string | null>(null);
  const avatarAbortRef = useRef<AbortController | null>(null);

  // Selector de proveedor y modelo por ejecución
  const [providerOverride, setProviderOverride] = useState<ScriptAiProvider | null>(null);
  const [modelOverride, setModelOverride] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveProvider: ScriptAiProvider =
    providerOverride ?? config?.activeProvider ?? 'openai';
  const effectiveModel: string =
    modelOverride !== null
      ? modelOverride
      : config?.modelsByProvider[effectiveProvider] ||
        PROVIDER_MODEL_PRESETS[effectiveProvider]?.[0]?.value ||
        '';

  const wordCount = transcriptText.trim() ? transcriptText.trim().split(/\s+/).length : 0;
  const charCount = transcriptText.length;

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
      setTranscriptText(data.text);
      if (!sourceTitle.trim() && data.sourceTitleOrUrl) {
        setSourceTitle(data.sourceTitleOrUrl);
      }
      setExtractInfo(
        `${data.fileName} (${String(data.sourceType).toUpperCase()}) · ${data.wordCount} palabras${
          data.hasTimestamps ? ' · con timestamps' : ''
        }`
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error procesando el archivo');
    } finally {
      setIsExtracting(false);
    }
  };

  const extractYouTubeTranscript = async (rawUrl: string): Promise<{
    text: string;
    title: string;
  }> => {
    const res = await fetch('/api/script-intelligence/extract', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ youtubeUrl: rawUrl.trim() }),
    });
    const data = await readApiJson(res, 'Extracción de YouTube');
    if (!res.ok) {
      if (data.sourceTitle && !sourceTitle.trim()) {
        setSourceTitle(data.sourceTitle);
      }
      throw new Error(data.error || 'No se pudo obtener la transcripción del video de YouTube');
    }
    setTranscriptText(data.text);
    const resolvedTitle = data.sourceTitle || sourceTitle.trim() || '';
    if (data.sourceTitle) setSourceTitle(data.sourceTitle);
    setExtractInfo(
      `YouTube · ${data.sourceTitle || data.videoId} · ${data.wordCount} palabras · ${data.extraInfo || ''}`
    );
    return { text: data.text, title: resolvedTitle };
  };

  const handleExtractYouTube = async () => {
    if (!youtubeUrlInput.trim()) return;
    setIsExtracting(true);
    setErrorMsg(null);
    setExtractInfo(null);
    try {
      await extractYouTubeTranscript(youtubeUrlInput);
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error extrayendo transcripción de YouTube');
    } finally {
      setIsExtracting(false);
    }
  };

  const persistResultToSupabase = async (nextRes: Phase2ResultState) => {
    const doc: ScriptWorkspaceDoc = {
      id: nextRes.id,
      phase: 'phase2',
      title: nextRes.title,
      sourceText: transcriptText,
      primaryOutput: nextRes.formattedDocument,
      secondaryOutput: nextRes.refinedDocument || undefined,
      controlNotes: nextRes.refinedNote || nextRes.formattedNote,
      metadata: {
        formattedNote: nextRes.formattedNote,
        refinedNote: nextRes.refinedNote,
        providerUsed: nextRes.providerUsed,
        modelUsed: nextRes.modelUsed,
        ...nextRes.appliedParams,
        ...(nextRes.persuaderLatest ? { persuaderLatest: nextRes.persuaderLatest } : {}),
        ...(nextRes.persuaderHistory && nextRes.persuaderHistory.length > 0
          ? { persuaderHistory: nextRes.persuaderHistory }
          : {}),
        ...(nextRes.avatarLatest ? { avatarLatest: nextRes.avatarLatest } : {}),
        ...(nextRes.avatarHistory && nextRes.avatarHistory.length > 0
          ? { avatarHistory: nextRes.avatarHistory }
          : {}),
      },
      createdAt: savedDocs.find((d) => d.id === nextRes.id)?.createdAt || nextRes.updatedAt,
      updatedAt: nextRes.updatedAt,
    };
    await onSaveDoc(doc);
  };

  const persistStandalonePersuaderToSupabase = async (params: {
    docId: string;
    title: string;
    latest: ScriptPersuaderRunItem;
    history: ScriptPersuaderRunItem[];
  }) => {
    const now = Date.now();
    const doc: ScriptWorkspaceDoc = {
      id: params.docId,
      phase: 'phase2',
      title: params.title || 'Guion Persuasivo',
      sourceText: params.latest.inputText,
      primaryOutput: '',
      secondaryOutput: undefined,
      controlNotes: params.latest.observations || undefined,
      metadata: {
        mode: 'persuader_standalone',
        providerUsed: params.latest.providerUsed,
        modelUsed: params.latest.modelUsed,
        persuaderLatest: params.latest,
        persuaderHistory: params.history,
      },
      createdAt: savedDocs.find((d) => d.id === params.docId)?.createdAt || now,
      updatedAt: now,
    };
    await onSaveDoc(doc);
  };

  const handleRunPhase2 = async () => {
    let workingTranscript = transcriptText.trim();
    let workingTitle = sourceTitle.trim();

    setIsRunning(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    try {
      // Si el usuario pegó una URL de YouTube y dio clic directo sin pulsar "Extraer", extraer primero
      if (!workingTranscript && youtubeUrlInput.trim()) {
        setRunningStepLabel('Extrayendo transcripción de YouTube...');
        const extracted = await extractYouTubeTranscript(youtubeUrlInput);
        workingTranscript = extracted.text.trim();
        if (!workingTitle && extracted.title) {
          workingTitle = extracted.title;
        }
      }

      if (!workingTranscript || workingTranscript.length < 30) {
        setErrorMsg(
          'Pega una transcripción, sube un archivo o extrae una URL de YouTube válida (mínimo 30 caracteres).'
        );
        return;
      }

      // Paso 1: Ejecutar Prompt 2 en su propia petición HTTP (evita timeouts del proxy al encadenar 2+2.1 en una sola llamada)
      setRunningStepLabel(
        refineAfter
          ? 'Paso 1/2 · Formateando con Prompt 2...'
          : 'Formateando con Prompt 2...'
      );

      const step1Res = await fetch('/api/script-intelligence/phase2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'full',
          transcriptText: workingTranscript,
          sourceTitle: workingTitle,
          interventionLevel,
          timestamps,
          refineAfter: false,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const step1Data = await readApiJson(step1Res, 'Prompt 2 (Formatear guion)');
      if (!step1Res.ok) {
        throw new Error(step1Data.error || 'Error ejecutando el Prompt 2');
      }

      let refinedDoc = '';
      let refinedNote = '';
      let refineDone = false;
      let finalProvider = step1Data.providerUsed;
      let finalModel = step1Data.modelUsed;
      let finalTitle = workingTitle || step1Data.suggestedTitle || 'Guion Formateado';

      // Paso 2 opcional: Encadenar Prompt 2.1 pasando únicamente el documento limpio (sin nota)
      if (refineAfter && step1Data.formattedDocument) {
        setRunningStepLabel('Paso 2/2 · Refinando con Prompt 2.1...');
        const step2Res = await fetch('/api/script-intelligence/phase2', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'refine_only',
            formattedDocumentOverride: step1Data.formattedDocument,
            sourceTitle: finalTitle,
            intensity,
            preserveParagraphs,
            targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
            providerOverride: effectiveProvider,
            modelOverride: effectiveModel.trim() || undefined,
          }),
        });
        const step2Data = await readApiJson(step2Res, 'Prompt 2.1 (Refinar guion)');
        if (!step2Res.ok) {
          throw new Error(step2Data.error || 'Error ejecutando el Prompt 2.1');
        }
        refinedDoc = step2Data.refinedDocument || '';
        refinedNote = step2Data.refinedNote || '';
        refineDone = true;
        finalProvider = step2Data.providerUsed || finalProvider;
        finalModel = step2Data.modelUsed || finalModel;
        if (!workingTitle && step2Data.suggestedTitle) {
          finalTitle = step2Data.suggestedTitle;
        }
      }

      const now = Date.now();
      const nextRes: Phase2ResultState = {
        id: result?.id || `doc2_${now}_${Math.random().toString(36).slice(2, 7)}`,
        title: finalTitle,
        formattedDocument: step1Data.formattedDocument || '',
        formattedNote: step1Data.formattedNote || '',
        refinedDocument: refinedDoc,
        refinedNote,
        refineApplied: refineDone,
        providerUsed: finalProvider,
        modelUsed: finalModel,
        appliedParams: {
          interventionLevel,
          timestamps,
          refineAfter: refineDone,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
        },
        updatedAt: now,
      };

      setResult(nextRes);
      setActiveDocTab(nextRes.refineApplied ? 'refined' : 'formatted');
      setIsEditingManually(false);
      setShowInputPanel(false);
      await persistResultToSupabase(nextRes);
      setFeedbackMsg(
        nextRes.refineApplied
          ? 'Pipeline completado: Prompt 2 (Formateo) → Prompt 2.1 (Refinamiento) ejecutados y guardados en Supabase.'
          : 'Formateo completado con Prompt 2 y guardado en Supabase.'
      );
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error al formatear el guion');
    } finally {
      setRunningStepLabel('');
      setIsRunning(false);
    }
  };

  const handleRefineFormattedNow = async () => {
    if (!result || !result.formattedDocument.trim()) return;
    setIsRefiningOnDemand(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    try {
      const res = await fetch('/api/script-intelligence/phase2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'refine_only',
          formattedDocumentOverride: result.formattedDocument,
          sourceTitle: result.title,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Prompt 2.1 (Refinar guion)');
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo ejecutar el Prompt 2.1');
      }

      const now = Date.now();
      const updated: Phase2ResultState = {
        ...result,
        refinedDocument: data.refinedDocument || '',
        refinedNote: data.refinedNote || '',
        refineApplied: true,
        providerUsed: data.providerUsed,
        modelUsed: data.modelUsed,
        appliedParams: {
          ...result.appliedParams,
          refineAfter: true,
          intensity,
          preserveParagraphs,
          targetLanguage: targetLanguage.trim() || 'Español latinoamericano',
        },
        updatedAt: now,
      };

      setResult(updated);
      setActiveDocTab('refined');
      setIsEditingManually(false);
      await persistResultToSupabase(updated);
      setFeedbackMsg('Refinamiento con Prompt 2.1 aplicado sobre el documento formateado.');
    } catch (err: unknown) {
      setErrorMsg((err as Error).message || 'Error al refinar con Prompt 2.1');
    } finally {
      setIsRefiningOnDemand(false);
    }
  };

  const activeDocumentText = result
    ? activeDocTab === 'refined' && result.refineApplied
      ? result.refinedDocument
      : result.formattedDocument
    : '';

  const handleUpdateActiveDocumentText = (newText: string) => {
    if (!result) return;
    setResult((prev) => {
      if (!prev) return prev;
      if (activeDocTab === 'refined' && prev.refineApplied) {
        return { ...prev, refinedDocument: newText, updatedAt: Date.now() };
      }
      return { ...prev, formattedDocument: newText, updatedAt: Date.now() };
    });
  };

  const handleCopyActiveDoc = async () => {
    if (!activeDocumentText) return;
    const plainText = markdownToPlainText(activeDocumentText);
    await navigator.clipboard.writeText(plainText);
    setCopiedDoc(true);
    setFeedbackMsg(
      'Texto plano copiado al portapapeles (sin marcas Markdown, listo para pegar en Word o Docs).'
    );
    setTimeout(() => setCopiedDoc(false), 2000);
  };

  const handleDownloadActiveMd = () => {
    if (!result || !activeDocumentText) return;
    const slug =
      result.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'guion';
    const suffix = activeDocTab === 'refined' && result.refineApplied ? 'refinado' : 'formateado';
    const blob = new Blob([activeDocumentText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-${suffix}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadActivePdf = () => {
    if (!result || !activeDocumentText) return;
    const slug =
      result.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'guion';
    const isRefined = activeDocTab === 'refined' && result.refineApplied;
    const suffix = isRefined ? 'refinado' : 'formateado';
    const stepLabel = isRefined
      ? 'Document Refiner (Prompt 2.1)'
      : 'Document Formatter (Prompt 2)';
    downloadMarkdownAsPdf({
      title: result.title || 'Guion',
      subtitle: `${stepLabel} · ${result.providerUsed || ''} ${result.modelUsed ? `/ ${result.modelUsed}` : ''} · ${formatDateSafe(result.updatedAt)}`,
      markdown: activeDocumentText,
      filename: `${slug}-${suffix}.pdf`,
    });
    setFeedbackMsg('PDF descargado correctamente.');
  };

  const handleLoadSavedDoc = (doc: ScriptWorkspaceDoc) => {
    const meta = (doc.metadata || {}) as Record<string, any>;
    const isStandalonePers = meta.mode === 'persuader_standalone';
    const persLatest = (meta.persuaderLatest as ScriptPersuaderRunItem | undefined) || null;
    const persHistory = Array.isArray(meta.persuaderHistory)
      ? (meta.persuaderHistory as ScriptPersuaderRunItem[])
      : persLatest
        ? [persLatest]
        : [];

    if (isStandalonePers) {
      setResult(null);
      setStandalonePersuaderDocId(doc.id);
      setStandalonePersuaderRun(persLatest);
      setStandalonePersuaderHistory(persHistory);
      setPersuaderTitle(doc.title);
      setPersuaderInputText(persLatest?.inputText || doc.sourceText || '');
      setActiveDocTab('persuader');
      setShowInputPanel(false);
    } else {
      setTranscriptText(doc.sourceText || '');
      setSourceTitle(doc.title);
      const converted = docToResultState(doc);
      setResult(converted);
      setStandalonePersuaderDocId(null);
      setStandalonePersuaderRun(null);
      setStandalonePersuaderHistory([]);
      setPersuaderInputText(
        converted.persuaderLatest?.inputText || converted.refinedDocument || ''
      );
      setActiveDocTab(
        converted.persuaderLatest
          ? 'persuader'
          : converted.refineApplied
            ? 'refined'
            : 'formatted'
      );
      setShowInputPanel(false);
    }

    setIsEditingManually(false);
    setShowHistoryDrawer(false);
    setErrorMsg(null);
    setFeedbackMsg(null);
    setPersuaderErrorMsg(null);
    setPersuaderFeedbackMsg(null);
    setAvatarErrorMsg(null);
    setAvatarFeedbackMsg(null);
  };

  const handleNewFormatting = () => {
    setResult(null);
    setTranscriptText('');
    setSourceTitle('');
    setYoutubeUrlInput('');
    setExtractInfo(null);
    setStandalonePersuaderDocId(null);
    setStandalonePersuaderRun(null);
    setStandalonePersuaderHistory([]);
    setPersuaderTitle('');
    setPersuaderInputText('');
    setActiveDocTab('formatted');
    setShowInputPanel(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    setPersuaderErrorMsg(null);
    setPersuaderFeedbackMsg(null);
    setAvatarErrorMsg(null);
    setAvatarFeedbackMsg(null);
  };

  const handleExecutePersuader = async (overrideInputText?: string): Promise<boolean> => {
    const textToRun = (overrideInputText ?? persuaderInputText).trim();
    if (!textToRun || textToRun.length < 20) {
      setPersuaderErrorMsg(
        'Pega un texto o sube un archivo .md/.txt (mínimo 20 caracteres) antes de convertir.'
      );
      return false;
    }

    const persuaderPromptLen =
      config?.prompts.find((p) => p.id === '02-2-script-persuader')?.text.length ?? 7900;
    const maestroPromptLen = includeMaestroSystem
      ? config?.prompts.find((p) => p.id === '00-prompt-maestro')?.text.length ?? 11000
      : 0;

    const preflight = validatePersuaderInputLength({
      inputText: textToRun,
      systemPromptChars: persuaderPromptLen + maestroPromptLen,
      provider: effectiveProvider,
      model: effectiveModel,
    });

    if (!preflight.ok) {
      setPersuaderErrorMsg(
        preflight.warningMessage ||
          'El texto es demasiado largo para este modelo. Cambia de modelo o divídelo.'
      );
      return false;
    }

    if (persuaderAbortRef.current) {
      persuaderAbortRef.current.abort();
    }
    const controller = new AbortController();
    persuaderAbortRef.current = controller;

    setIsPersuaderRunning(true);
    setPersuaderErrorMsg(null);
    setPersuaderFeedbackMsg(null);

    try {
      const res = await fetch('/api/script-intelligence/persuader', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          inputText: textToRun,
          underlineEnabled,
          includeMaestroSystem,
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Script Persuader (Prompt 2.2)');
      if (!res.ok) {
        throw new Error(data.error || 'Error ejecutando Script Persuader (Prompt 2.2)');
      }

      const now = Date.now();
      const newRun: ScriptPersuaderRunItem = {
        id: `pers_${now}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: now,
        providerUsed: data.providerUsed || effectiveProvider,
        modelUsed: data.modelUsed || effectiveModel,
        underlineEnabled: Boolean(data.underlineEnabled),
        includeMaestroSystem: Boolean(data.includeMaestroSystem),
        inputText: textToRun,
        persuasiveText: data.persuasiveText || '',
        observations: data.observations || '',
        truncated: Boolean(data.truncated),
        hasSeparator: Boolean(data.hasSeparator),
      };

      if (result) {
        const nextHistory = [newRun, ...(result.persuaderHistory || [])].slice(0, 15);
        const updatedResult: Phase2ResultState = {
          ...result,
          persuaderLatest: newRun,
          persuaderHistory: nextHistory,
          updatedAt: now,
        };
        setResult(updatedResult);
        await persistResultToSupabase(updatedResult);
      } else {
        const docId =
          standalonePersuaderDocId ||
          `doc2p_${now}_${Math.random().toString(36).slice(2, 7)}`;
        const resolvedTitle =
          persuaderTitle.trim() || data.suggestedTitle || 'Guion Persuasivo';
        const nextHistory = [newRun, ...standalonePersuaderHistory].slice(0, 15);
        setStandalonePersuaderDocId(docId);
        setPersuaderTitle(resolvedTitle);
        setStandalonePersuaderRun(newRun);
        setStandalonePersuaderHistory(nextHistory);
        await persistStandalonePersuaderToSupabase({
          docId,
          title: resolvedTitle,
          latest: newRun,
          history: nextHistory,
        });
      }

      setPersuaderFeedbackMsg(
        data.truncated
          ? 'Se recibió una respuesta parcial cortada por límite de tokens. Revisa el aviso superior.'
          : 'Versión persuasiva generada con Prompt 2.2 y guardada en Supabase.'
      );
      return true;
    } catch (err: unknown) {
      const error = err as Error;
      if (error?.name === 'AbortError' || controller.signal.aborted) {
        setPersuaderFeedbackMsg('Ejecución de Persuader cancelada por el usuario.');
      } else {
        setPersuaderErrorMsg(error.message || 'No se pudo completar Script Persuader.');
      }
      return false;
    } finally {
      if (persuaderAbortRef.current === controller) {
        persuaderAbortRef.current = null;
      }
      setIsPersuaderRunning(false);
    }
  };

  const handleCancelPersuader = () => {
    if (persuaderAbortRef.current) {
      persuaderAbortRef.current.abort();
    }
  };

  const handleLaunchPersuaderFromRefiner = async () => {
    if (!result || !result.refinedDocument.trim()) return;
    // Toma el texto exacto tal como está en pantalla en ese momento, incluidas ediciones manuales
    const liveRefinedText = result.refinedDocument;
    setPersuaderInputText(liveRefinedText);
    setActiveDocTab('persuader');
    setIsEditingManually(false);
    await handleExecutePersuader(liveRefinedText);
  };

  const handleExecuteAvatar = async () => {
    if (!result) return;
    const useRefined = Boolean(result.refineApplied && result.refinedDocument.trim());
    const sourceTab: 'refined' | 'formatted' = useRefined ? 'refined' : 'formatted';
    const textToAnalyze = (useRefined ? result.refinedDocument : result.formattedDocument).trim();

    if (!textToAnalyze || textToAnalyze.length < 30) {
      setAvatarErrorMsg(
        'No hay suficiente texto en el guion para extraer el avatar (mínimo 30 caracteres).'
      );
      return;
    }

    if (avatarAbortRef.current) {
      avatarAbortRef.current.abort();
    }
    const controller = new AbortController();
    avatarAbortRef.current = controller;

    setIsAvatarRunning(true);
    setAvatarErrorMsg(null);
    setAvatarFeedbackMsg(null);

    try {
      const res = await fetch('/api/script-intelligence/avatar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          inputText: textToAnalyze,
          sourceTitle: result.title,
          sourceTab,
          includeMaestroSystem: avatarIncludeMaestroSystem,
          providerOverride: effectiveProvider,
          modelOverride: effectiveModel.trim() || undefined,
        }),
      });
      const data = await readApiJson(res, 'Extractor de Avatar (Prompt 2.3)');
      if (!res.ok) {
        throw new Error(data.error || 'Error ejecutando el Extractor de Avatar (Prompt 2.3)');
      }

      const now = Date.now();
      const newAvatarRun: ScriptAvatarRunItem = {
        id: `avt_${now}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: now,
        providerUsed: data.providerUsed || effectiveProvider,
        modelUsed: data.modelUsed || effectiveModel,
        includeMaestroSystem: Boolean(data.includeMaestroSystem),
        sourceTab,
        inputText: textToAnalyze,
        avatarMarkdown: data.avatarMarkdown || '',
        truncated: Boolean(data.truncated),
      };

      const nextHistory = [newAvatarRun, ...(result.avatarHistory || [])].slice(0, 15);
      const updatedResult: Phase2ResultState = {
        ...result,
        avatarLatest: newAvatarRun,
        avatarHistory: nextHistory,
        updatedAt: now,
      };
      setResult(updatedResult);
      await persistResultToSupabase(updatedResult);
      setAvatarFeedbackMsg(
        data.truncated
          ? 'Se recibió un análisis parcial por límite de tokens. Revisa el aviso superior.'
          : 'Avatar y cliente ideal extraídos con Prompt 2.3 y guardados en Supabase.'
      );
    } catch (err: unknown) {
      const error = err as Error;
      if (error?.name === 'AbortError' || controller.signal.aborted) {
        setAvatarFeedbackMsg('Extracción de avatar cancelada por el usuario.');
      } else {
        setAvatarErrorMsg(error.message || 'No se pudo completar el Extractor de Avatar.');
      }
    } finally {
      if (avatarAbortRef.current === controller) {
        avatarAbortRef.current = null;
      }
      setIsAvatarRunning(false);
    }
  };

  const handleCancelAvatar = () => {
    if (avatarAbortRef.current) {
      avatarAbortRef.current.abort();
    }
  };

  const activePersuaderRun = result
    ? result.persuaderLatest || null
    : standalonePersuaderRun;
  const activePersuaderHistory = result
    ? result.persuaderHistory || []
    : standalonePersuaderHistory;
  const activePersuaderTitle = result ? result.title : persuaderTitle;

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/10 pb-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F0F0F] dark:text-white font-heading">
            2. Formatear guion — Formatter, Refiner &amp; Persuader (Prompts 2, 2.1 y 2.2)
          </h2>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            Convierte transcripciones en documentos editoriales limpios (Prompt 2), refínalos (Prompt 2.1) y púlelos en versión persuasiva (Prompt 2.2).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => {
                if (activeDocTab === 'persuader') {
                  setActiveDocTab(result?.refineApplied ? 'refined' : 'formatted');
                }
              }}
              className={`px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeDocTab !== 'persuader'
                  ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                  : 'text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
              }`}
            >
              Formatter y Refiner (2 / 2.1)
            </button>
            <button
              type="button"
              onClick={() => setActiveDocTab('persuader')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                activeDocTab === 'persuader'
                  ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                  : 'text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Persuader (2.2)</span>
            </button>
          </div>

          {(result || activePersuaderRun) && (
            <button
              type="button"
              onClick={handleNewFormatting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              <span>Nuevo documento</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowHistoryDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap shrink-0"
          >
            <History className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <span>Documentos ({savedDocs.length})</span>
          </button>
        </div>
      </div>

      {/* Historial rápido de documentos de Fase 2 */}
      {showHistoryDrawer && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
              Historial de transcripciones formateadas (Supabase)
            </h3>
            <button
              type="button"
              onClick={() => setShowHistoryDrawer(false)}
              className="text-xs font-semibold text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white cursor-pointer"
            >
              Cerrar
            </button>
          </div>
          {savedDocs.length === 0 ? (
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] py-2">
              Aún no hay documentos guardados en Fase 2.
            </p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-white/10">
              {savedDocs.map((doc) => {
                const isConfirming = confirmDeleteId === doc.id;
                const docMeta = (doc.metadata || {}) as Record<string, any>;
                const isStandalonePers = docMeta.mode === 'persuader_standalone';
                const hasPers = Boolean(docMeta.persuaderLatest);
                const hasAvatar = Boolean(docMeta.avatarLatest);
                const hasRef = Boolean(doc.secondaryOutput?.trim());
                const baseLabel = isStandalonePers
                  ? 'Persuader (2.2)'
                  : hasRef && hasPers
                    ? 'Formateado + Refinado + Persuader'
                    : hasRef
                      ? 'Formateado + Refinado'
                      : hasPers
                        ? 'Formateado + Persuader'
                        : 'Solo Formateado';
                const labelText = hasAvatar ? `${baseLabel} + Avatar` : baseLabel;
                return (
                  <div key={doc.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => handleLoadSavedDoc(doc)}
                      className="font-bold text-[#0F0F0F] dark:text-white hover:text-[#065FD4] dark:hover:text-[#3EA6FF] text-left truncate cursor-pointer"
                    >
                      {doc.title}
                    </button>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                        {labelText} · {formatDateSafe(doc.updatedAt)}
                      </span>
                      {isConfirming ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void onDeleteDoc(doc.id);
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
                          className="p-1 rounded-lg text-[#606060] hover:text-rose-600 dark:text-[#AAAAAA] dark:hover:text-[#FF8983] dark:hover:bg-[#2A1517] cursor-pointer"
                          title="Eliminar documento"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* VISTA AUTÓNOMA O ENCADENADA DE SCRIPT PERSUADER (PROMPT 2.2) */}
      {activeDocTab === 'persuader' ? (
        <Phase2PersuaderPanel
          key={result?.id || standalonePersuaderDocId || 'persuader-standalone'}
          config={config}
          documentTitle={activePersuaderTitle}
          onChangeTitle={(nextTitle) => {
            if (result) {
              setResult((prev) => (prev ? { ...prev, title: nextTitle } : prev));
            } else {
              setPersuaderTitle(nextTitle);
            }
          }}
          inputText={persuaderInputText}
          onChangeInputText={setPersuaderInputText}
          currentRun={activePersuaderRun}
          historyRuns={activePersuaderHistory}
          hasEditorialRefined={Boolean(result?.refineApplied && result.refinedDocument.trim())}
          onSwitchToEditorial={() => {
            setActiveDocTab('refined');
            setIsEditingManually(false);
          }}
          underlineEnabled={underlineEnabled}
          onChangeUnderlineEnabled={setUnderlineEnabled}
          includeMaestroSystem={includeMaestroSystem}
          onChangeIncludeMaestroSystem={setIncludeMaestroSystem}
          provider={effectiveProvider}
          model={effectiveModel}
          onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
          onChangeModel={(nextModel) => setModelOverride(nextModel)}
          isRunning={isPersuaderRunning}
          errorMsg={persuaderErrorMsg}
          feedbackMsg={persuaderFeedbackMsg}
          onExecute={handleExecutePersuader}
          onCancel={handleCancelPersuader}
          onUpdatePersuasiveText={(nextText) => {
            if (result && result.persuaderLatest) {
              setResult((prev) =>
                prev && prev.persuaderLatest
                  ? {
                      ...prev,
                      persuaderLatest: { ...prev.persuaderLatest, persuasiveText: nextText },
                      updatedAt: Date.now(),
                    }
                  : prev
              );
            } else if (standalonePersuaderRun) {
              setStandalonePersuaderRun((prev) =>
                prev ? { ...prev, persuasiveText: nextText } : prev
              );
            }
          }}
          onSaveManualEdit={async () => {
            if (result && result.persuaderLatest) {
              await persistResultToSupabase(result);
              setPersuaderFeedbackMsg('Edición manual guardada en Supabase.');
            } else if (standalonePersuaderRun && standalonePersuaderDocId) {
              await persistStandalonePersuaderToSupabase({
                docId: standalonePersuaderDocId,
                title: persuaderTitle || 'Guion Persuasivo',
                latest: standalonePersuaderRun,
                history: standalonePersuaderHistory,
              });
              setPersuaderFeedbackMsg('Edición manual guardada en Supabase.');
            }
          }}
          onSelectHistoryRun={(run) => {
            setPersuaderInputText(run.inputText);
            if (result) {
              setResult((prev) => (prev ? { ...prev, persuaderLatest: run } : prev));
            } else {
              setStandalonePersuaderRun(run);
            }
            setPersuaderFeedbackMsg('Versión histórica de Persuader restaurada en pantalla.');
          }}
          onOpenSettings={onOpenSettings}
        />
      ) : (
        <>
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

          {/* Toggle para ocultar/mostrar entrada si ya existe resultado */}
          {result && (
            <button
              type="button"
              onClick={() => setShowInputPanel((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
            >
              {showInputPanel ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span>{showInputPanel ? 'Ocultar transcripción de entrada y parámetros' : 'Mostrar transcripción original y re-ejecutar'}</span>
            </button>
          )}

          {/* PANEL DE ENTRADA Y PARÁMETROS */}
          {showInputPanel && (
            <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-5">
          {/* Archivo o URL YouTube */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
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
                  : 'border-neutral-300 dark:border-white/15 hover:bg-neutral-50 dark:hover:bg-[#212121]'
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
                  Arrastra o selecciona archivo de transcripción
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  TXT, MD, SRT o PDF (máx. 15 MB)
                </p>
              </div>
            </div>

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
                  className="flex-1 min-w-0 rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-3 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
                />
                <button
                  type="button"
                  onClick={handleExtractYouTube}
                  disabled={isExtracting || !youtubeUrlInput.trim()}
                  className="px-3 py-1.5 rounded-lg bg-neutral-900 dark:bg-[#272727] hover:bg-neutral-800 dark:hover:bg-[#3F3F3F] text-xs font-semibold text-white disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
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

          {/* Título opcional + Transcripción */}
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                Título del documento (opcional)
              </label>
              <input
                type="text"
                value={sourceTitle}
                onChange={(e) => setSourceTitle(e.target.value)}
                placeholder="Si se deja vacío, se conservará el original o se asignará uno descriptivo"
                className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Transcripción en bruto
                </label>
                <span className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                  {wordCount.toLocaleString()} palabras · {charCount.toLocaleString()} caracteres
                </span>
              </div>
              <textarea
                value={transcriptText}
                onChange={(e) => setTranscriptText(e.target.value)}
                rows={8}
                placeholder="Pega aquí la transcripción en bruto (de YouTube, podcast, webinar, clase o entrevista)..."
                className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-3.5 text-xs leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
              />
            </div>
          </div>

          {/* Parámetros de Prompt 2 y Prompt 2.1 */}
          <div className="border-t border-neutral-100 dark:border-white/10 pt-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {/* Nivel de intervención */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Nivel de intervención (Prompt 2)
                </label>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-1 text-xs">
                  {([1, 2, 3] as const).map((lvl) => {
                    const active = interventionLevel === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setInterventionLevel(lvl)}
                        className={`py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                            : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                        }`}
                      >
                        Nivel {lvl}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  {interventionLevel === 1 && 'Transcripción fiel: ortografía y párrafos mínimos.'}
                  {interventionLevel === 2 && 'Predeterminado: limpia muletillas, ordena y añade encabezados.'}
                  {interventionLevel === 3 && 'Estructurado: títulos jerárquicos y formato visual de reporte.'}
                </p>
              </div>

              {/* Timestamps */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Timestamps en Formateado (Prompt 2)
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setTimestamps('keep')}
                    className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                      timestamps === 'keep'
                        ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                    }`}
                  >
                    Conservar
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimestamps('remove')}
                    className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                      timestamps === 'remove'
                        ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                    }`}
                  >
                    Retirar
                  </button>
                </div>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Nota: el paso de Refinado (2.1) siempre entrega lectura limpia sin timestamps.
                </p>
              </div>

              {/* Refinar después */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Refinar después con Prompt 2.1
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setRefineAfter(true)}
                    className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                      refineAfter
                        ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                    }`}
                  >
                    Sí (2 → 2.1)
                  </button>
                  <button
                    type="button"
                    onClick={() => setRefineAfter(false)}
                    className={`py-1.5 rounded-lg font-semibold cursor-pointer ${
                      !refineAfter
                        ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs'
                        : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                    }`}
                  >
                    No (Solo 2)
                  </button>
                </div>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Encadena automáticamente el Prompt 2.1 pasando solo el documento limpio.
                </p>
              </div>
            </div>

            {/* Parámetros específicos de Prompt 2.1 */}
            {refineAfter && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-neutral-100 dark:border-white/10">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                    Intensidad de refinamiento (2.1)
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
                    <option value="yes" className="dark:bg-[#181818]">Sí (conservar cantidad exacta)</option>
                    <option value="no" className="dark:bg-[#181818]">No (permitir ajuste editorial)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                    Idioma de destino (2.1)
                  </label>
                  <input
                    type="text"
                    value={targetLanguage}
                    onChange={(e) => setTargetLanguage(e.target.value)}
                    placeholder="Español latinoamericano"
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none dark:focus:border-[#1C62B9]"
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
              disabled={isRunning}
            />

            <button
              type="button"
              onClick={handleRunPhase2}
              disabled={isRunning || isExtracting || (!transcriptText.trim() && !youtubeUrlInput.trim())}
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>
                    {runningStepLabel ||
                      (refineAfter
                        ? 'Ejecutando Prompt 2 → Prompt 2.1...'
                        : 'Formateando con Prompt 2...')}
                  </span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>
                    {refineAfter
                      ? 'Formatear y Refinar (Prompt 2 → 2.1)'
                      : 'Formatear transcripción (Prompt 2)'}
                  </span>
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* RESULTADO: PESTAÑAS FORMATEADO / REFINADO + NOTA DE CONTROL APARTE */}
      {result && (
        <div className="space-y-4">
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden">
            {/* Cabecera del documento resultante */}
            <div className="p-5 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/40 dark:bg-[#212121] flex flex-wrap items-center justify-between gap-4">
              <div className="flex-1 min-w-[220px] space-y-1">
                <input
                  type="text"
                  value={result.title}
                  onChange={(e) =>
                    setResult((prev) => (prev ? { ...prev, title: e.target.value } : prev))
                  }
                  className="w-full bg-transparent text-base font-bold text-[#0F0F0F] dark:text-white font-heading focus:outline-none border-b border-transparent focus:border-[#1C62B9] dark:focus:border-[#1C62B9]"
                />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                  <span>Nivel {result.appliedParams.interventionLevel}</span>
                  <span>·</span>
                  <span>
                    Timestamps: {result.appliedParams.timestamps === 'keep' ? 'conservados' : 'retirados'}
                  </span>
                  {result.refineApplied && (
                    <>
                      <span>·</span>
                      <span>
                        Refinado ({result.appliedParams.intensity} · {result.appliedParams.targetLanguage})
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span>
                    {result.providerUsed} / {result.modelUsed}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyActiveDoc}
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
                  onClick={handleDownloadActivePdf}
                  title="Descargar el documento actual en formato PDF"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span>Descargar PDF</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadActiveMd}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar .md</span>
                </button>
              </div>
            </div>

            {/* Pestañas Formateado / Refinado + toggle lectura/edición */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] px-3">
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    setActiveDocTab('formatted');
                    setIsEditingManually(false);
                  }}
                  className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeDocTab === 'formatted'
                      ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                      : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                  }`}
                >
                  Formateado (Prompt 2)
                </button>

                {result.refineApplied ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDocTab('refined');
                      setIsEditingManually(false);
                    }}
                    className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      activeDocTab === 'refined'
                        ? 'border-[#0F0F0F] text-[#0F0F0F] dark:border-[#F1F1F1] dark:text-[#F1F1F1]'
                        : 'border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                    }`}
                  >
                    Refinado (Prompt 2.1)
                  </button>
                ) : (
                  <div className="ml-2 flex flex-wrap items-center gap-2 py-1">
                    <button
                      type="button"
                      onClick={handleRefineFormattedNow}
                      disabled={isRefiningOnDemand}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {isRefiningOnDemand ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {isRefiningOnDemand ? 'Refinando (2.1)...' : 'Refinar ahora con Prompt 2.1'}
                      </span>
                    </button>
                    <ModelExecutionSelector
                      config={config}
                      provider={effectiveProvider}
                      model={effectiveModel}
                      onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
                      onChangeModel={(nextModel) => setModelOverride(nextModel)}
                      disabled={isRefiningOnDemand}
                    />
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (result.refinedDocument.trim() && !persuaderInputText.trim()) {
                      setPersuaderInputText(result.refinedDocument);
                    }
                    setActiveDocTab('persuader');
                    setIsEditingManually(false);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold border-b-2 border-transparent text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span>Persuader (Prompt 2.2)</span>
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 p-0.5 bg-white dark:bg-[#181818] text-xs my-1.5">
                <button
                  type="button"
                  onClick={() => setIsEditingManually(false)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    !isEditingManually
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#272727] dark:text-white'
                      : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Lectura</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingManually(true)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    isEditingManually
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#272727] dark:text-white'
                      : 'text-[#606060] dark:text-[#AAAAAA] hover:dark:text-[#F1F1F1]'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Editar</span>
                </button>
              </div>
            </div>

            {/* Contenido limpio del documento */}
            <div className="p-5 sm:p-6">
              {isEditingManually ? (
                <div className="space-y-3">
                  <textarea
                    value={activeDocumentText}
                    onChange={(e) => handleUpdateActiveDocumentText(e.target.value)}
                    rows={20}
                    className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-4 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        await persistResultToSupabase(result);
                        setFeedbackMsg('Edición manual guardada en Supabase.');
                      }}
                      className="px-4 py-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] dark:text-[#0F0F0F] text-xs font-bold text-white cursor-pointer transition-colors"
                    >
                      Guardar edición manual
                    </button>
                  </div>
                </div>
              ) : (
                <MarkdownRenderer content={activeDocumentText} />
              )}
            </div>

            {/* Botón contextual debajo del Refiner (2.1) para convertir directamente con Prompt 2.2 */}
            {activeDocTab === 'refined' && result.refineApplied && result.refinedDocument.trim() && (
              <div className="px-5 sm:px-6 py-4 border-t border-neutral-200 dark:border-white/10 bg-[#F8F8F8] dark:bg-[#212121] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                    ¿Listo para dar ritmo persuasivo estilo carta de ventas o advertorial?
                  </p>
                  <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                    Envía el texto actual del Refiner tal como está en pantalla (incluidas tus ediciones manuales) al Prompt 2.2.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleLaunchPersuaderFromRefiner()}
                  disabled={isPersuaderRunning}
                  className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>Convertir a versión persuasiva</span>
                </button>
              </div>
            )}
          </section>

          {/* NOTA DE CONTROL APARTE (siempre separada del documento) */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-neutral-50/60 dark:bg-[#181818] p-5 space-y-4">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
              <Info className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <span>Nota de control editorial (separada del documento)</span>
            </div>

            {activeDocTab === 'refined' && result.refineApplied ? (
              <div className="space-y-4">
                <MarkdownRenderer content={result.refinedNote || 'Sin incidencias relevantes.'} />
                {result.formattedNote && (
                  <details className="pt-3 border-t border-neutral-200 dark:border-white/10">
                    <summary className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] cursor-pointer hover:text-[#0F0F0F] dark:hover:text-white">
                      Ver también nota de edición del paso Formateado (Prompt 2)
                    </summary>
                    <div className="pt-3">
                      <MarkdownRenderer content={result.formattedNote} />
                    </div>
                  </details>
                )}
              </div>
            ) : (
              <MarkdownRenderer content={result.formattedNote || 'Sin incidencias relevantes.'} />
            )}
          </section>

          {/* EXTRACTOR DE AVATAR Y CLIENTE IDEAL (PROMPT 2.3) */}
          <Phase2AvatarPanel
            config={config}
            documentTitle={result.title}
            sourceLabel={
              result.refineApplied && result.refinedDocument.trim()
                ? 'usando el guion refinado del Prompt 2.1 con tus ediciones en pantalla'
                : 'usando el guion formateado del Prompt 2'
            }
            hasSourceText={Boolean(
              (result.refineApplied ? result.refinedDocument : result.formattedDocument).trim()
            )}
            currentRun={result.avatarLatest || null}
            historyRuns={result.avatarHistory || []}
            provider={effectiveProvider}
            model={effectiveModel}
            onChangeProvider={(nextProv) => setProviderOverride(nextProv)}
            onChangeModel={(nextModel) => setModelOverride(nextModel)}
            includeMaestroSystem={avatarIncludeMaestroSystem}
            onChangeIncludeMaestroSystem={setAvatarIncludeMaestroSystem}
            isRunning={isAvatarRunning}
            errorMsg={avatarErrorMsg}
            feedbackMsg={avatarFeedbackMsg}
            onExecute={handleExecuteAvatar}
            onCancel={handleCancelAvatar}
            onUpdateAvatarMarkdown={(nextMd) => {
              setResult((prev) =>
                prev && prev.avatarLatest
                  ? {
                      ...prev,
                      avatarLatest: { ...prev.avatarLatest, avatarMarkdown: nextMd },
                      updatedAt: Date.now(),
                    }
                  : prev
              );
            }}
            onSaveManualEdit={async () => {
              if (result && result.avatarLatest) {
                await persistResultToSupabase(result);
                setAvatarFeedbackMsg('Edición manual del Avatar guardada en Supabase.');
              }
            }}
            onSelectHistoryRun={(run) => {
              setResult((prev) => (prev ? { ...prev, avatarLatest: run } : prev));
              setAvatarFeedbackMsg('Versión histórica del análisis de Avatar restaurada.');
            }}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}
        </>
      )}
    </div>
  );
}
