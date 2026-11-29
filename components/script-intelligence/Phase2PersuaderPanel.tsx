'use client';

import React, { useState, useRef } from 'react';
import {
  Sparkles,
  UploadCloud,
  Loader2,
  XCircle,
  Copy,
  Check,
  Download,
  Eye,
  Pencil,
  AlertTriangle,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  ArrowLeftRight,
  History,
  FileText,
  Underline,
  ShieldAlert,
} from 'lucide-react';
import {
  ScriptAiProvider,
  ScriptIntelligencePublicConfig,
  ScriptPersuaderRunItem,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';
import { markdownToPlainText } from '@/lib/markdown-to-plain-text';
import {
  PERSUADER_WORD_THRESHOLD_DEFAULTS,
  runPersuaderAudit,
  validatePersuaderInputLength,
} from '@/lib/script-persuader-utils';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ModelExecutionSelector } from './ModelExecutionSelector';

interface Phase2PersuaderPanelProps {
  config: ScriptIntelligencePublicConfig | null;
  documentTitle: string;
  onChangeTitle: (nextTitle: string) => void;
  /** Texto de entrada actual en Persuader (puede venir de Refiner 2.1 o de pegado/archivo) */
  inputText: string;
  onChangeInputText: (nextText: string) => void;
  /** Resultado actual de Persuader y su historial vinculado al documento */
  currentRun: ScriptPersuaderRunItem | null;
  historyRuns: ScriptPersuaderRunItem[];
  /** Información de si existe una versión Editorial (Prompt 2.1) vinculada */
  hasEditorialRefined: boolean;
  onSwitchToEditorial: () => void;
  /** Controles compartidos o locales */
  underlineEnabled: boolean;
  onChangeUnderlineEnabled: (enabled: boolean) => void;
  includeMaestroSystem: boolean;
  onChangeIncludeMaestroSystem: (include: boolean) => void;
  provider: ScriptAiProvider;
  model: string;
  onChangeProvider: (provider: ScriptAiProvider) => void;
  onChangeModel: (model: string) => void;
  /** Ejecución controlada desde padre para soportar auto-arranque desde botón en Refiner */
  isRunning: boolean;
  errorMsg: string | null;
  feedbackMsg: string | null;
  onExecute: (overrideInputText?: string) => Promise<boolean>;
  onCancel: () => void;
  onUpdatePersuasiveText: (nextText: string) => void;
  onSaveManualEdit: () => Promise<void>;
  onSelectHistoryRun: (run: ScriptPersuaderRunItem) => void;
  onOpenSettings: () => void;
}

export function Phase2PersuaderPanel({
  config,
  documentTitle,
  onChangeTitle,
  inputText,
  onChangeInputText,
  currentRun,
  historyRuns,
  hasEditorialRefined,
  onSwitchToEditorial,
  underlineEnabled,
  onChangeUnderlineEnabled,
  includeMaestroSystem,
  onChangeIncludeMaestroSystem,
  provider,
  model,
  onChangeProvider,
  onChangeModel,
  isRunning,
  errorMsg,
  feedbackMsg,
  onExecute,
  onCancel,
  onUpdatePersuasiveText,
  onSaveManualEdit,
  onSelectHistoryRun,
  onOpenSettings,
}: Phase2PersuaderPanelProps) {
  const [showInputBox, setShowInputBox] = useState(() => !currentRun && !isRunning);
  const [isEditingOutput, setIsEditingOutput] = useState(false);
  const [showObservations, setShowObservations] = useState(true);
  const [showRunHistory, setShowRunHistory] = useState(false);
  const [copiedMain, setCopiedMain] = useState(false);
  const [copiedObs, setCopiedObs] = useState(false);
  const [localUploadInfo, setLocalUploadInfo] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const minWordPct =
    config?.defaults?.persuaderMinWordPct ?? PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct;
  const maxWordPct =
    config?.defaults?.persuaderMaxWordPct ?? PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct;

  const persuaderPromptLen =
    config?.prompts.find((p) => p.id === '02-2-script-persuader')?.text.length ?? 7900;
  const maestroPromptLen = includeMaestroSystem
    ? config?.prompts.find((p) => p.id === '00-prompt-maestro')?.text.length ?? 11000
    : 0;

  const preflight = inputText.trim()
    ? validatePersuaderInputLength({
        inputText,
        systemPromptChars: persuaderPromptLen + maestroPromptLen,
        provider,
        model,
      })
    : null;

  const inputWordCount = inputText.trim() ? inputText.trim().split(/\s+/).length : 0;
  const inputCharCount = inputText.length;

  const audit = currentRun
    ? runPersuaderAudit(
        currentRun.inputText,
        currentRun.persuasiveText,
        minWordPct,
        maxWordPct
      )
    : null;

  const obsLinesCount = currentRun?.observations.trim()
    ? currentRun.observations.trim().split('\n').length
    : 0;

  const handleLoadLocalFile = async (file: File) => {
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (ext !== 'md' && ext !== 'txt') {
      setLocalUploadInfo('Solo se admiten archivos .md o .txt en Persuader.');
      return;
    }
    const content = await file.text();
    onChangeInputText(content);
    if (!documentTitle.trim()) {
      onChangeTitle(file.name.replace(/\.(md|txt)$/i, ''));
    }
    const words = content.trim() ? content.trim().split(/\s+/).length : 0;
    setLocalUploadInfo(`${file.name} cargado · ${words.toLocaleString()} palabras`);
  };

  const handleCopyPlainText = async () => {
    if (!currentRun?.persuasiveText) return;
    const plain = markdownToPlainText(currentRun.persuasiveText);
    await navigator.clipboard.writeText(plain);
    setCopiedMain(true);
    setTimeout(() => setCopiedMain(false), 2000);
  };

  const handleCopyObservations = async () => {
    if (!currentRun?.observations) return;
    await navigator.clipboard.writeText(currentRun.observations);
    setCopiedObs(true);
    setTimeout(() => setCopiedObs(false), 2000);
  };

  const handleDownloadMarkdown = (ext: 'md' | 'txt') => {
    if (!currentRun?.persuasiveText) return;
    const slug =
      (documentTitle || 'guion-persuasivo')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'guion-persuasivo';
    const mime = ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([currentRun.persuasiveText], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-persuasivo.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveEdits = async () => {
    setIsSavingManual(true);
    try {
      await onSaveManualEdit();
    } finally {
      setIsSavingManual(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra superior contextual: Cambio Editorial <-> Persuasivo + Historial Persuader */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          {hasEditorialRefined && (
            <div className="inline-flex items-center rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#0F0F0F] p-0.5 text-xs">
              <button
                type="button"
                onClick={onSwitchToEditorial}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" />
                <span>Editorial (2.1)</span>
              </button>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-2xs whitespace-nowrap">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Persuasiva (2.2)</span>
              </span>
            </div>
          )}

          <div className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            <span className="font-bold text-[#0F0F0F] dark:text-white">
              Script Persuader (Prompt 2.2)
            </span>
            <span className="mx-1.5">·</span>
            <span>Pulido persuasivo línea por línea sin omitir ni inventar contenido</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {historyRuns.length > 0 && (
            <button
              type="button"
              onClick={() => setShowRunHistory((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer whitespace-nowrap shrink-0"
            >
              <History className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <span className="font-mono tabular-nums">
                Versiones ({historyRuns.length})
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowInputBox((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-white/10 dark:bg-[#272727] text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] cursor-pointer whitespace-nowrap shrink-0"
          >
            {showInputBox ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>{showInputBox ? 'Ocultar entrada y opciones' : 'Entrada, archivo .md/.txt y opciones'}</span>
          </button>
        </div>
      </div>

      {/* Historial de versiones Persuader para este documento */}
      {showRunHistory && historyRuns.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
              Historial de versiones persuasivas vinculadas
            </h4>
            <button
              type="button"
              onClick={() => setShowRunHistory(false)}
              className="text-xs font-semibold text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white cursor-pointer"
            >
              Cerrar
            </button>
          </div>
          <div className="divide-y divide-neutral-100 dark:divide-white/10">
            {historyRuns.map((run) => {
              const isCurrent = currentRun?.id === run.id;
              return (
                <div
                  key={run.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="font-mono tabular-nums text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                      {formatDateSafe(run.createdAt)}
                    </span>
                    <span className="font-mono text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      {run.providerUsed} / {run.modelUsed}
                    </span>
                    <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                      Subrayado: {run.underlineEnabled ? 'sí' : 'no'}
                    </span>
                    {run.truncated && (
                      <span className="text-[11px] font-semibold text-rose-600 dark:text-[#FF8983]">
                        · Cortado
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      onSelectHistoryRun(run);
                      setShowRunHistory(false);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      isCurrent
                        ? 'bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] cursor-default'
                        : 'border border-neutral-200 dark:border-white/10 hover:bg-[#F2F2F2] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1]'
                    }`}
                  >
                    {isCurrent ? 'Activa' : 'Restaurar esta versión'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Alertas de ejecución */}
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
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Estado de carga visible + Botón Cancelar */}
      {isRunning && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/[0.12] bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] px-4 py-3.5">
          <div className="flex items-center gap-3 text-xs">
            <Loader2 className="h-4 w-4 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
            <div>
              <p className="font-bold text-[#0F0F0F] dark:text-white">
                Puliendo línea por línea con Prompt 2.2 ({provider} / {model || 'predeterminado'})...
              </p>
              <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                Subrayado: {underlineEnabled ? 'sí' : 'no'} · Prompt Maestro:{' '}
                {includeMaestroSystem ? 'incluido' : 'solo Prompt 2.2'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-[#FF8983]/30 bg-white dark:bg-[#2A1517] hover:bg-rose-50 dark:hover:bg-[#3A1B1E] px-3.5 py-2 text-xs font-bold text-rose-700 dark:text-[#FF8983] cursor-pointer whitespace-nowrap shrink-0"
          >
            <XCircle className="h-3.5 w-3.5" />
            <span>Cancelar ejecución</span>
          </button>
        </div>
      )}

      {/* Panel de entrada autónoma y controles */}
      {showInputBox && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
            {/* Carga de .md / .txt */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleLoadLocalFile(file);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-xl border border-dashed p-3.5 flex items-center gap-3 cursor-pointer transition-colors ${
                isDragging
                  ? 'border-[#0F0F0F] bg-[#F2F2F2]/60 dark:border-white/30 dark:bg-[#272727]'
                  : 'border-neutral-300 dark:border-white/15 hover:bg-neutral-50 dark:hover:bg-[#272727]/60'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".md,.txt"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleLoadLocalFile(file);
                  e.target.value = '';
                }}
              />
              <div className="h-9 w-9 rounded-lg bg-[#F2F2F2] dark:bg-[#272727] flex items-center justify-center shrink-0">
                <UploadCloud className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                  Subir borrador (.md o .txt)
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                  {localUploadInfo || 'O pega el texto limpio directamente abajo'}
                </p>
              </div>
            </div>

            {/* Control Subrayado (sí/no) */}
            <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] p-3.5 flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F0F0F] dark:text-white">
                  <Underline className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span>Subrayado (&lt;u&gt;)</span>
                </div>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Envía <code className="font-mono">Subrayado: {underlineEnabled ? 'sí' : 'no'}</code>
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={underlineEnabled}
                onClick={() => onChangeUnderlineEnabled(!underlineEnabled)}
                disabled={isRunning}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
                  underlineEnabled
                    ? 'bg-[#0F0F0F] dark:bg-[#CC0000]'
                    : 'bg-neutral-300 dark:bg-[#3F3F3F]'
                }`}
              >
                <span
                  className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition ${
                    underlineEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Casilla Prompt Maestro Central */}
            <label className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] p-3.5 flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={includeMaestroSystem}
                disabled={isRunning}
                onChange={(e) => onChangeIncludeMaestroSystem(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 accent-[#0F0F0F] text-[#0F0F0F] focus:ring-[#1C62B9]"
              />
              <div className="space-y-0.5">
                <span className="block text-xs font-bold text-[#0F0F0F] dark:text-white">
                  Enviar el Prompt Maestro Central como sistema
                </span>
                <span className="block text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Apagada por defecto (Prompt 2.2 es autosuficiente).
                </span>
              </div>
            </label>
          </div>

          {/* Título + Textarea de entrada */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1]">
                Texto limpio de entrada (normalmente salida del Refiner 2.1 o borrador propio)
              </label>
              <span className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                {inputWordCount.toLocaleString()} palabras · {inputCharCount.toLocaleString()} caracteres
                {preflight ? ` · ~${preflight.estimatedInputTokens.toLocaleString()} tokens` : ''}
              </span>
            </div>

            <textarea
              value={inputText}
              onChange={(e) => onChangeInputText(e.target.value)}
              rows={9}
              disabled={isRunning}
              placeholder="Pega aquí un texto en Markdown o texto limpio (o pulsa «Convertir a versión persuasiva» desde la pestaña Refinado 2.1)..."
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-3.5 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>

          {/* Advertencia pre-flight antes de ejecutar si excede límites del modelo */}
          {preflight && !preflight.ok && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 dark:border-amber-800/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <div className="space-y-1">
                <p className="font-bold">Texto demasiado largo para este modelo (aviso previo)</p>
                <p className="leading-relaxed">{preflight.warningMessage}</p>
              </div>
            </div>
          )}

          {/* Barra de modelo y botón Convertir */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100 dark:border-white/10">
            <ModelExecutionSelector
              config={config}
              provider={provider}
              model={model}
              onChangeProvider={onChangeProvider}
              onChangeModel={onChangeModel}
              disabled={isRunning}
            />

            <div className="flex items-center gap-2">
              {isRunning && (
                <button
                  type="button"
                  onClick={onCancel}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-[#FF8983]/30 dark:bg-[#2A1517] px-4 py-2.5 text-xs font-bold text-rose-700 dark:text-[#FF8983] hover:bg-rose-50 dark:hover:bg-[#3A1B1E] cursor-pointer whitespace-nowrap"
                >
                  <XCircle className="h-4 w-4" />
                  <span>Cancelar</span>
                </button>
              )}

              <button
                type="button"
                onClick={async () => {
                  const ok = await onExecute();
                  if (ok) {
                    setShowInputBox(false);
                  }
                }}
                disabled={isRunning || !inputText.trim() || Boolean(preflight && !preflight.ok)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {isRunning ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Convirtiendo (Prompt 2.2)...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>{currentRun ? 'Volver a convertir' : 'Convertir'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* RESULTADO DE PERSUADER */}
      {currentRun && (
        <div className="space-y-4">
          {/* Aviso CRÍTICO si la respuesta quedó cortada por límite de tokens */}
          {currentRun.truncated && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 dark:border-[#FF8983]/30 dark:bg-[#2A1517] px-4 py-3 text-xs text-rose-900 dark:text-[#FF8983]">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-[#FF8983]" />
              <div className="space-y-1">
                <p className="font-bold">
                  Respuesta incompleta: el modelo alcanzó el límite máximo de tokens de salida
                </p>
                <p>
                  El texto recibido se cortó antes de terminar. No lo consideres completo; prueba cambiar a un modelo con mayor límite de salida o dividir el texto en dos partes.
                </p>
              </div>
            </div>
          )}

          {/* Aviso suave si el modelo omitió la línea separadora === OBSERVACIONES === */}
          {currentRun.hasSeparator === false && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                El modelo no incluyó la línea exacta <code className="font-mono">=== OBSERVACIONES ===</code>; se muestra toda la respuesta en el editor principal.
              </span>
            </div>
          )}

          {/* Auditorías automáticas comparativas (siempre NO bloqueantes) */}
          {audit && (
            <section
              className={`rounded-2xl border px-4 py-3 text-xs space-y-2 ${
                audit.hasAnyWarning
                  ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/20 text-amber-900 dark:text-amber-200'
                  : 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/20 text-emerald-900 dark:text-emerald-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold">
                  {audit.hasAnyWarning ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <Check className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span>
                    {audit.hasAnyWarning
                      ? 'Revisión comparativa automática (aviso no bloqueante)'
                      : 'Auditoría comparativa automática correcta'}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px]">
                  <span>
                    Palabras: {audit.inputWords.toLocaleString()} →{' '}
                    {audit.outputWords.toLocaleString()} ({audit.wordRatioPct} % · rango{' '}
                    {audit.minWordPct}–{audit.maxWordPct} %)
                  </span>
                  <span>
                    Encabezados (#): {audit.inputHeadingsCount} → {audit.outputHeadingsCount}
                  </span>
                </div>
              </div>

              {audit.hasAnyWarning && (
                <ul className="list-disc pl-5 space-y-1 text-xs">
                  {audit.wordRatioStatus === 'too_short' && (
                    <li>
                      El texto resultante tiene{' '}
                      <strong className="font-mono tabular-nums">{audit.wordRatioPct} %</strong> de las palabras originales (por debajo del mínimo configurado de{' '}
                      <span className="font-mono tabular-nums">{audit.minWordPct} %</span>). Revisa que no falten oraciones.
                    </li>
                  )}
                  {audit.wordRatioStatus === 'too_long' && (
                    <li>
                      El texto resultante tiene{' '}
                      <strong className="font-mono tabular-nums">{audit.wordRatioPct} %</strong> de las palabras originales (por encima del máximo configurado de{' '}
                      <span className="font-mono tabular-nums">{audit.maxWordPct} %</span>). Revisa que no haya añadidos no solicitados.
                    </li>
                  )}
                  {audit.missingNumbers.length > 0 && (
                    <li>
                      Cifras de entrada ausentes en la salida:{' '}
                      <span className="font-mono font-bold">
                        {audit.missingNumbers.join(', ')}
                      </span>
                    </li>
                  )}
                  {audit.addedNumbers.length > 0 && (
                    <li>
                      Cifras nuevas detectadas que no estaban en la entrada:{' '}
                      <span className="font-mono font-bold">
                        {audit.addedNumbers.join(', ')}
                      </span>
                    </li>
                  )}
                  {audit.hasHeadingsMismatch && (
                    <li>
                      La cantidad de encabezados (<code className="font-mono"># / ## / ###</code>) cambió de{' '}
                      <strong className="font-mono tabular-nums">{audit.inputHeadingsCount}</strong> a{' '}
                      <strong className="font-mono tabular-nums">{audit.outputHeadingsCount}</strong>.
                    </li>
                  )}
                </ul>
              )}
            </section>
          )}

          {/* Tarjeta principal del texto persuasivo */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden">
            {/* Cabecera del resultado con título + botones de copiar/descargar */}
            <div className="p-5 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/40 dark:bg-[#212121] flex flex-wrap items-center justify-between gap-4">
              <div className="flex-1 min-w-[220px] space-y-1">
                <input
                  type="text"
                  value={documentTitle}
                  onChange={(e) => onChangeTitle(e.target.value)}
                  placeholder="Título del documento..."
                  className="w-full bg-transparent text-base font-bold text-[#0F0F0F] dark:text-white font-heading focus:outline-none border-b border-transparent focus:border-[#1C62B9] dark:focus:border-[#1C62B9]"
                />
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                  <span>Prompt 2.2</span>
                  <span>·</span>
                  <span>
                    {currentRun.providerUsed} / {currentRun.modelUsed}
                  </span>
                  <span>·</span>
                  <span>Subrayado: {currentRun.underlineEnabled ? 'sí' : 'no'}</span>
                  <span>·</span>
                  <span>{formatDateSafe(currentRun.createdAt)}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyPlainText()}
                  title="Copiar únicamente el texto persuasivo en texto plano (sin Markdown ni observaciones)"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedMain ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Texto plano copiado</span>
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
                  onClick={() => handleDownloadMarkdown('txt')}
                  title="Descargar versión persuasiva en .txt con formato Markdown (sin observaciones)"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span>Descargar .txt</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadMarkdown('md')}
                  title="Descargar versión persuasiva en .md con formato Markdown (sin observaciones)"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar .md</span>
                </button>
              </div>
            </div>

            {/* Sub-barra Lectura / Editar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] px-4 py-2">
              <span className="text-xs font-semibold text-[#606060] dark:text-[#AAAAAA]">
                Texto persuasivo (sin observaciones)
              </span>

              <div className="flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 p-0.5 bg-white dark:bg-[#181818] text-xs">
                <button
                  type="button"
                  onClick={() => setIsEditingOutput(false)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    !isEditingOutput
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                      : 'text-[#606060] dark:text-[#AAAAAA]'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  <span>Lectura</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditingOutput(true)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                    isEditingOutput
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                      : 'text-[#606060] dark:text-[#AAAAAA]'
                  }`}
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Editar</span>
                </button>
              </div>
            </div>

            {/* Visor / Editor del texto persuasivo */}
            <div className="p-5 sm:p-6">
              {isEditingOutput ? (
                <div className="space-y-3">
                  <textarea
                    value={currentRun.persuasiveText}
                    onChange={(e) => onUpdatePersuasiveText(e.target.value)}
                    rows={20}
                    className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-4 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => void handleSaveEdits()}
                      disabled={isSavingManual}
                      className="px-4 py-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] text-xs font-bold text-white cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {isSavingManual ? 'Guardando...' : 'Guardar edición manual'}
                    </button>
                  </div>
                </div>
              ) : (
                <MarkdownRenderer content={currentRun.persuasiveText} />
              )}
            </div>
          </section>

          {/* Caja plegable separada para Observaciones */}
          {currentRun.observations.trim() && (
            <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-neutral-50/60 dark:bg-[#181818] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-neutral-200/70 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setShowObservations((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA] cursor-pointer"
                >
                  {showObservations ? (
                    <ChevronUp className="h-4 w-4" />
                  ) : (
                    <ChevronDown className="h-4 w-4" />
                  )}
                  <span>
                    Observaciones del Persuader ({obsLinesCount}{' '}
                    {obsLinesCount === 1 ? 'línea' : 'líneas'})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyObservations()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] cursor-pointer"
                >
                  {copiedObs ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                      <span>Observaciones copiadas</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copiar observaciones</span>
                    </>
                  )}
                </button>
              </div>

              {showObservations && (
                <div className="p-5">
                  <MarkdownRenderer content={currentRun.observations} />
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
