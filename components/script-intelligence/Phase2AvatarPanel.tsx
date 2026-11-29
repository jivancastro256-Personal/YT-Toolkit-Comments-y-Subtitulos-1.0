'use client';

import React, { useState } from 'react';
import {
  UserCheck,
  Loader2,
  XCircle,
  Copy,
  Check,
  Download,
  FileText,
  Eye,
  Pencil,
  History,
  AlertCircle,
  ShieldAlert,
  ChevronDown,
  ChevronUp,
  FileDown,
} from 'lucide-react';
import {
  ScriptAiProvider,
  ScriptAvatarRunItem,
  ScriptIntelligencePublicConfig,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';
import { markdownToPlainText } from '@/lib/markdown-to-plain-text';
import { downloadMarkdownAsPdf } from '@/lib/markdown-pdf';
import { MarkdownRenderer } from './MarkdownRenderer';
import { ModelExecutionSelector } from './ModelExecutionSelector';

interface Phase2AvatarPanelProps {
  config: ScriptIntelligencePublicConfig | null;
  documentTitle: string;
  sourceLabel: string;
  hasSourceText: boolean;
  currentRun: ScriptAvatarRunItem | null;
  historyRuns: ScriptAvatarRunItem[];
  provider: ScriptAiProvider;
  model: string;
  onChangeProvider: (provider: ScriptAiProvider) => void;
  onChangeModel: (model: string) => void;
  includeMaestroSystem: boolean;
  onChangeIncludeMaestroSystem: (include: boolean) => void;
  isRunning: boolean;
  errorMsg: string | null;
  feedbackMsg: string | null;
  onExecute: () => Promise<void>;
  onCancel: () => void;
  onUpdateAvatarMarkdown: (nextMarkdown: string) => void;
  onSaveManualEdit: () => Promise<void>;
  onSelectHistoryRun: (run: ScriptAvatarRunItem) => void;
  onOpenSettings: () => void;
}

export function Phase2AvatarPanel({
  config,
  documentTitle,
  sourceLabel,
  hasSourceText,
  currentRun,
  historyRuns,
  provider,
  model,
  onChangeProvider,
  onChangeModel,
  includeMaestroSystem,
  onChangeIncludeMaestroSystem,
  isRunning,
  errorMsg,
  feedbackMsg,
  onExecute,
  onCancel,
  onUpdateAvatarMarkdown,
  onSaveManualEdit,
  onSelectHistoryRun,
  onOpenSettings,
}: Phase2AvatarPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSavingManual, setIsSavingManual] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  const handleCopyPlainText = async () => {
    if (!currentRun?.avatarMarkdown) return;
    const plain = markdownToPlainText(currentRun.avatarMarkdown);
    await navigator.clipboard.writeText(plain);
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 2000);
  };

  const handleDownload = (ext: 'md' | 'txt') => {
    if (!currentRun?.avatarMarkdown) return;
    const slug =
      (documentTitle || 'guion')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'guion';
    const mime = ext === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8';
    const blob = new Blob([currentRun.avatarMarkdown], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug}-avatar.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    if (!currentRun?.avatarMarkdown) return;
    const slug =
      (documentTitle || 'guion')
        .toLowerCase()
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/(^-|-$)/g, '') || 'guion';
    downloadMarkdownAsPdf({
      title: `Radiografía de Avatar · ${documentTitle || 'Cliente Ideal'}`,
      subtitle: `Extractor de Avatar (Prompt 2.3) · ${currentRun.providerUsed} / ${currentRun.modelUsed} · ${formatDateSafe(currentRun.createdAt)}`,
      markdown: currentRun.avatarMarkdown,
      filename: `${slug}-avatar.pdf`,
    });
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
      {/* Tarjeta de acción debajo de la Nota de control editorial */}
      <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 flex-1 min-w-[260px]">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
              <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                Extractor de Avatar y Cliente Ideal (Prompt 2.3)
              </h3>
            </div>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
              Analiza este guion ({sourceLabel}) para extraer nicho, subnicho, avatar principal, 2 avatares secundarios, perfiles alternativos, mapa de empatía, los 8 motivadores de <em>Cashvertising</em> y voz del usuario.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {historyRuns.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-neutral-200 dark:border-white/10 dark:bg-[#272727] text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] cursor-pointer whitespace-nowrap"
              >
                <History className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <span className="font-mono tabular-nums">Versiones ({historyRuns.length})</span>
              </button>
            )}

            {isRunning && (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-[#FF8983]/30 dark:bg-[#2A1517] px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:text-[#FF8983] hover:bg-rose-50 dark:hover:bg-[#3A1B1E] cursor-pointer whitespace-nowrap"
              >
                <XCircle className="h-4 w-4" />
                <span>Cancelar</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void onExecute()}
              disabled={isRunning || !hasSourceText}
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Extrayendo avatar (Prompt 2.3)...</span>
                </>
              ) : (
                <>
                  <UserCheck className="h-4 w-4" />
                  <span>{currentRun ? 'Volver a extraer Avatar' : 'Extractor de Avatar'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Selector de modelo + opción avanzada colapsable */}
        <div className="pt-3 border-t border-neutral-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-3">
          <ModelExecutionSelector
            config={config}
            provider={provider}
            model={model}
            onChangeProvider={onChangeProvider}
            onChangeModel={onChangeModel}
            disabled={isRunning}
          />

          <button
            type="button"
            onClick={() => setShowOptions((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
          >
            {showOptions ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>Opciones del Prompt 2.3</span>
          </button>
        </div>

        {showOptions && (
          <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#0F0F0F] p-3 flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs">
              <input
                type="checkbox"
                checked={includeMaestroSystem}
                disabled={isRunning}
                onChange={(e) => onChangeIncludeMaestroSystem(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-neutral-300 accent-[#0F0F0F] text-[#0F0F0F] focus:ring-[#1C62B9]"
              />
              <div>
                <span className="font-bold text-[#0F0F0F] dark:text-white block">
                  Enviar el Prompt Maestro Central como sistema
                </span>
                <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Apagada por defecto (Prompt 2.3 es autosuficiente y editable desde Configuración).
                </span>
              </div>
            </label>

            <button
              type="button"
              onClick={onOpenSettings}
              className="text-[11px] font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:underline cursor-pointer"
            >
              Editar Prompt 2.3 en Configuración
            </button>
          </div>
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
      </section>

      {/* Historial de extracciones de avatar para este documento */}
      {showHistory && historyRuns.length > 0 && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
              Historial de análisis de Avatar vinculados a este guion
            </h4>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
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
                      Base: {run.sourceTab === 'refined' ? 'Refinado 2.1' : 'Formateado 2'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isCurrent}
                    onClick={() => {
                      onSelectHistoryRun(run);
                      setShowHistory(false);
                    }}
                    className={`px-3 py-1 rounded-full text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      isCurrent
                        ? 'bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] cursor-default'
                        : 'border border-neutral-200 dark:border-white/10 hover:bg-[#F2F2F2] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1]'
                    }`}
                  >
                    {isCurrent ? 'Activo' : 'Ver este análisis'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Resultado del Extractor de Avatar */}
      {currentRun && (
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden">
          {currentRun.truncated && (
            <div className="flex items-start gap-2.5 border-b border-rose-200 bg-rose-50 dark:border-[#FF8983]/30 dark:bg-[#2A1517] px-5 py-3 text-xs text-rose-900 dark:text-[#FF8983]">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-rose-600 dark:text-[#FF8983]" />
              <span>
                El análisis de avatar alcanzó el límite de tokens del modelo y pudo quedar incompleto. Prueba con un modelo de mayor salida (ej. <code className="font-mono">gpt-4.1</code> o <code className="font-mono">gemini-3.1-flash-lite</code>).
              </span>
            </div>
          )}

          {/* Cabecera del resultado */}
          <div className="p-5 border-b border-neutral-200 dark:border-white/10 bg-neutral-50/40 dark:bg-[#212121] flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 min-w-[220px]">
              <h4 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                Radiografía de Avatar y Psicología del Cliente Ideal
              </h4>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                <span>Prompt 2.3</span>
                <span>·</span>
                <span>
                  {currentRun.providerUsed} / {currentRun.modelUsed}
                </span>
                <span>·</span>
                <span>
                  Fuente: {currentRun.sourceTab === 'refined' ? 'Refinado 2.1' : 'Formateado 2'}
                </span>
                <span>·</span>
                <span>{formatDateSafe(currentRun.createdAt)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyPlainText()}
                title="Copiar el análisis de avatar en texto plano"
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedText ? (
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
                onClick={() => handleDownload('txt')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Descargar .txt</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                title="Descargar Radiografía de Avatar en formato PDF"
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap shrink-0"
              >
                <FileDown className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <span>Descargar PDF</span>
              </button>

              <button
                type="button"
                onClick={() => handleDownload('md')}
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
              Perfil completo · Nicho, Avatares, Mapa de Empatía, Life-Force 8 y Voz del Usuario
            </span>

            <div className="flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 p-0.5 bg-white dark:bg-[#181818] text-xs">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  !isEditing
                    ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'text-[#606060] dark:text-[#AAAAAA]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Lectura</span>
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                  isEditing
                    ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'text-[#606060] dark:text-[#AAAAAA]'
                }`}
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Editar</span>
              </button>
            </div>
          </div>

          {/* Contenido */}
          <div className="p-5 sm:p-6">
            {isEditing ? (
              <div className="space-y-3">
                <textarea
                  value={currentRun.avatarMarkdown}
                  onChange={(e) => onUpdateAvatarMarkdown(e.target.value)}
                  rows={22}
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
              <MarkdownRenderer content={currentRun.avatarMarkdown} />
            )}
          </div>
        </section>
      )}
    </div>
  );
}
