'use client';

import React, { useState } from 'react';
import {
  KeyRound,
  Cpu,
  Sliders,
  FileCode2,
  Save,
  RotateCcw,
  Check,
  AlertCircle,
  Loader2,
  Trash2,
  ArrowLeft,
  Download,
} from 'lucide-react';
import {
  ScriptAiProvider,
  ScriptDefaultParams,
  ScriptIntelligencePublicConfig,
  ScriptPromptId,
} from '@/lib/types';
import { PERSUADER_WORD_THRESHOLD_DEFAULTS } from '@/lib/script-persuader-utils';
import { readApiJson } from '@/lib/safe-fetch-json';
import { syncPromptLibraryWithSupabase } from '@/lib/prompt-library';
import {
  buildYouTubeScriptGasJsonBundle,
  buildYouTubeScriptGasMarkdownKit,
  triggerTextFileDownload,
} from '@/lib/youtube-script-gas-export';

interface ScriptIntelligenceSettingsProps {
  config: ScriptIntelligencePublicConfig | null;
  onConfigUpdated: (updated: ScriptIntelligencePublicConfig) => void;
  onBack: () => void;
}

const PROVIDER_META: Array<{
  id: ScriptAiProvider;
  label: string;
  subtitle: string;
  modelPresets: string[];
}> = [
  {
    id: 'openai',
    label: 'OpenAI (predeterminado)',
    subtitle: 'API oficial de OpenAI · Máxima precisión estructural',
    modelPresets: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o'],
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    subtitle: 'API de DeepSeek · Modelos de razonamiento y chat',
    modelPresets: ['deepseek-chat', 'deepseek-reasoner'],
  },
  {
    id: 'gemini',
    label: 'Gemini integrado',
    subtitle: 'SDK @google/genai del servidor · Sin clave adicional en navegador',
    modelPresets: ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'],
  },
];

export function ScriptIntelligenceSettings({
  config,
  onConfigUpdated,
  onBack,
}: ScriptIntelligenceSettingsProps) {
  const [activeProvider, setActiveProvider] = useState<ScriptAiProvider>(
    () => config?.activeProvider || 'gemini'
  );
  const [modelsByProvider, setModelsByProvider] = useState<Record<ScriptAiProvider, string>>(
    () =>
      config?.modelsByProvider || {
        openai: 'gpt-4.1',
        deepseek: 'deepseek-chat',
        gemini: 'gemini-4-hydrogen',
      }
  );

  // Inputs transitorios para claves (nunca pre-cargamos el valor real)
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [deepseekKeyInput, setDeepseekKeyInput] = useState('');
  const [youtubeKeyInput, setYoutubeKeyInput] = useState('');

  const [defaults, setDefaults] = useState<ScriptDefaultParams>(() => ({
    interventionLevel: config?.defaults?.interventionLevel || 2,
    timestamps: config?.defaults?.timestamps || 'keep',
    refineAfter: config?.defaults?.refineAfter ?? true,
    intensity: config?.defaults?.intensity || 'suave',
    preserveParagraphs: config?.defaults?.preserveParagraphs || 'auto',
    targetLanguage: config?.defaults?.targetLanguage || 'Español latinoamericano',
    persuaderMinWordPct:
      config?.defaults?.persuaderMinWordPct ?? PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct,
    persuaderMaxWordPct:
      config?.defaults?.persuaderMaxWordPct ?? PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct,
  }));

  const [selectedPromptId, setSelectedPromptId] = useState<ScriptPromptId>('00-prompt-maestro');
  const [promptDraftText, setPromptDraftText] = useState(
    () => config?.prompts.find((p) => p.id === '00-prompt-maestro')?.text || config?.prompts[0]?.text || ''
  );

  const [isSavingGeneral, setIsSavingGeneral] = useState(false);
  const [isSavingPrompt, setIsSavingPrompt] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const selectedPrompt = config?.prompts.find((p) => p.id === selectedPromptId);

  const handleSaveGeneral = async (clearTarget?: 'openai' | 'deepseek' | 'youtube') => {
    setIsSavingGeneral(true);
    setStatusMsg(null);
    try {
      const payload: Record<string, unknown> = {
        activeProvider,
        modelsByProvider,
        defaults,
      };

      const secretsPayload: Record<string, string> = {};
      if (openaiKeyInput.trim()) secretsPayload.openaiApiKey = openaiKeyInput.trim();
      if (deepseekKeyInput.trim()) secretsPayload.deepseekApiKey = deepseekKeyInput.trim();
      if (youtubeKeyInput.trim()) secretsPayload.youtubeApiKey = youtubeKeyInput.trim();
      if (Object.keys(secretsPayload).length > 0) {
        payload.secrets = secretsPayload;
      }

      if (clearTarget) {
        payload.clearSecrets = { [clearTarget]: true };
      }

      const res = await fetch('/api/script-intelligence/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
        res,
        'Guardar configuración'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Error guardando configuración');
      }

      onConfigUpdated(data);
      setOpenaiKeyInput('');
      setDeepseekKeyInput('');
      setYoutubeKeyInput('');
      setStatusMsg({
        type: 'ok',
        text: clearTarget
          ? 'Clave eliminada del servidor correctamente.'
          : 'Configuración, claves enmascaradas y parámetros guardados en servidor.',
      });
    } catch (err: unknown) {
      setStatusMsg({
        type: 'err',
        text: (err as Error).message || 'No se pudo guardar la configuración.',
      });
    } finally {
      setIsSavingGeneral(false);
    }
  };

  const handleSavePromptOverride = async (restoreDefault = false) => {
    if (!selectedPrompt) return;
    setIsSavingPrompt(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/script-intelligence/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promptOverride: {
            id: selectedPrompt.id,
            text: restoreDefault ? null : promptDraftText,
          },
        }),
      });
      const data = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
        res,
        'Guardar prompt'
      );
      if (!res.ok) {
        throw new Error(data.error || 'Error guardando prompt');
      }
      onConfigUpdated(data);
      void syncPromptLibraryWithSupabase(data);
      if (restoreDefault) {
        setPromptDraftText(selectedPrompt.defaultText);
      }
      setStatusMsg({
        type: 'ok',
        text: restoreDefault
          ? `${selectedPrompt.code} restaurado a la versión original (${selectedPrompt.version}) y sincronizado en Gestión de prompts.`
          : `${selectedPrompt.code} actualizado en el servidor y sincronizado en Gestión de prompts.`,
      });
    } catch (err: unknown) {
      setStatusMsg({
        type: 'err',
        text: (err as Error).message || 'No se pudo actualizar el prompt.',
      });
    } finally {
      setIsSavingPrompt(false);
    }
  };

  const activeProviderMeta = PROVIDER_META.find((p) => p.id === activeProvider) || PROVIDER_META[0];

  return (
    <div className="space-y-6">
      {/* Encabezado de Configuración */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 dark:border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Volver</span>
          </button>
          <div>
            <h2 className="text-lg font-bold text-[#0F0F0F] dark:text-white font-heading">
              Configuración de Script Intelligence
            </h2>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
              Proveedor activo, modelos editables, claves en servidor (enmascaradas) y prompts del sistema
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleSaveGeneral()}
          disabled={isSavingGeneral}
          className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-bold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
        >
          {isSavingGeneral ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          <span>Guardar configuración</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            statusMsg.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-[#FF8983]/30 dark:bg-[#2A1517] dark:text-[#FF8983]'
          }`}
        >
          {statusMsg.type === 'ok' ? (
            <Check className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Grid 2 columnas: Proveedor/Modelo y Claves API */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bloque 1: Proveedor activo y modelo */}
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
              Proveedor activo y modelo
            </h3>
          </div>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            Cada ejecución llama únicamente al proveedor seleccionado aquí.
          </p>

          <div className="space-y-2">
            {PROVIDER_META.map((prov) => {
              const selected = activeProvider === prov.id;
              return (
                <button
                  key={prov.id}
                  type="button"
                  onClick={() => setActiveProvider(prov.id)}
                  className={`w-full text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                    selected
                      ? 'border-[#0F0F0F] bg-[#F2F2F2]/70 dark:border-white/30 dark:bg-[#272727]'
                      : 'border-neutral-200 dark:border-white/10 hover:bg-neutral-50 dark:hover:bg-[#212121]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                      {prov.label}
                    </span>
                    <span className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                      {modelsByProvider[prov.id]}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                    {prov.subtitle}
                  </p>
                </button>
              );
            })}
          </div>

          <div className="pt-2 space-y-2 border-t border-neutral-100 dark:border-white/10">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Modelo editable para {activeProviderMeta.label}
            </label>
            <input
              type="text"
              value={modelsByProvider[activeProvider] || ''}
              onChange={(e) =>
                setModelsByProvider((prev) => ({
                  ...prev,
                  [activeProvider]: e.target.value,
                }))
              }
              placeholder={activeProviderMeta.modelPresets[0]}
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
              <span>Sugeridos:</span>
              {activeProviderMeta.modelPresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() =>
                    setModelsByProvider((prev) => ({
                      ...prev,
                      [activeProvider]: preset,
                    }))
                  }
                  className="font-mono underline decoration-dotted hover:text-[#065FD4] dark:hover:text-[#3EA6FF] cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Bloque 2: Claves de API en servidor (enmascaradas) */}
        <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
              Claves de API (seguridad en servidor)
            </h3>
          </div>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            Las claves se envían al servidor y nunca regresan al navegador: solo se muestra su estado enmascarado.
          </p>

          {/* OpenAI Key */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                Clave de OpenAI
              </label>
              {config?.secretsStatus.openai.configured ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    {config.secretsStatus.openai.masked}
                  </span>
                  {config.secretsStatus.openai.source === 'stored' && (
                    <button
                      type="button"
                      onClick={() => handleSaveGeneral('openai')}
                      className="text-[11px] text-rose-600 dark:text-[#FF8983] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      title="Eliminar clave de OpenAI guardada"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-[11px] text-[#606060] dark:text-[#717171]">Sin configurar</span>
              )}
            </div>
            <input
              type="password"
              value={openaiKeyInput}
              onChange={(e) => setOpenaiKeyInput(e.target.value)}
              placeholder={
                config?.secretsStatus.openai.configured
                  ? 'Ingresa una nueva clave para reemplazar la guardada'
                  : 'sk-...'
              }
              autoComplete="off"
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>

          {/* DeepSeek Key */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                Clave de DeepSeek
              </label>
              {config?.secretsStatus.deepseek.configured ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    {config.secretsStatus.deepseek.masked}
                  </span>
                  {config.secretsStatus.deepseek.source === 'stored' && (
                    <button
                      type="button"
                      onClick={() => handleSaveGeneral('deepseek')}
                      className="text-[11px] text-rose-600 dark:text-[#FF8983] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-[11px] text-[#606060] dark:text-[#717171]">Sin configurar</span>
              )}
            </div>
            <input
              type="password"
              value={deepseekKeyInput}
              onChange={(e) => setDeepseekKeyInput(e.target.value)}
              placeholder={
                config?.secretsStatus.deepseek.configured
                  ? 'Ingresa una nueva clave para reemplazar la guardada'
                  : 'sk-...'
              }
              autoComplete="off"
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>

          {/* YouTube API Key */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                Clave de YouTube Data API (opcional)
              </label>
              {config?.secretsStatus.youtube.configured ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                    {config.secretsStatus.youtube.masked}
                  </span>
                  {config.secretsStatus.youtube.source === 'stored' && (
                    <button
                      type="button"
                      onClick={() => handleSaveGeneral('youtube')}
                      className="text-[11px] text-rose-600 dark:text-[#FF8983] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>
              ) : (
                <span className="text-[11px] text-[#606060] dark:text-[#717171]">Sin configurar</span>
              )}
            </div>
            <input
              type="password"
              value={youtubeKeyInput}
              onChange={(e) => setYoutubeKeyInput(e.target.value)}
              placeholder={
                config?.secretsStatus.youtube.configured
                  ? 'Ingresa una nueva clave para reemplazar la guardada'
                  : 'AIza...'
              }
              autoComplete="off"
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>

          {/* Gemini integrado status */}
          <div className="pt-2 border-t border-neutral-100 dark:border-white/10 flex items-center justify-between text-xs">
            <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Gemini integrado (servidor)
            </span>
            <span
              className={`font-mono text-[11px] ${
                config?.secretsStatus.geminiServerConfigured
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {config?.secretsStatus.geminiServerConfigured
                ? 'Listo en entorno del servidor'
                : 'No disponible en servidor'}
            </span>
          </div>
        </section>
      </div>

      {/* Bloque 3: Valores predeterminados de parámetros (Fases 2 y 3) */}
      <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
            Valores predeterminados de parámetros (Fases 2 y 3)
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Nivel de intervención (Prompt 2)
            </label>
            <select
              value={defaults.interventionLevel}
              onChange={(e) =>
                setDefaults((d) => ({ ...d, interventionLevel: Number(e.target.value) as 1 | 2 | 3 }))
              }
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            >
              <option value={1} className="dark:bg-[#181818]">Nivel 1 · Conservador</option>
              <option value={2} className="dark:bg-[#181818]">Nivel 2 · Estándar (predeterminado)</option>
              <option value={3} className="dark:bg-[#181818]">Nivel 3 · Reestructuración clara</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Timestamps en Formatear guion
            </label>
            <select
              value={defaults.timestamps}
              onChange={(e) =>
                setDefaults((d) => ({ ...d, timestamps: e.target.value as 'keep' | 'remove' }))
              }
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            >
              <option value="keep" className="dark:bg-[#181818]">Conservar timestamps</option>
              <option value="remove" className="dark:bg-[#181818]">Retirar timestamps</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Refinar después automáticamente (2 → 2.1)
            </label>
            <select
              value={defaults.refineAfter ? 'yes' : 'no'}
              onChange={(e) =>
                setDefaults((d) => ({ ...d, refineAfter: e.target.value === 'yes' }))
              }
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            >
              <option value="yes" className="dark:bg-[#181818]">Sí (encadenar Prompt 2.1)</option>
              <option value="no" className="dark:bg-[#181818]">No (solo Prompt 2)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Intensidad de refinamiento (2.1 / 3.1)
            </label>
            <select
              value={defaults.intensity}
              onChange={(e) =>
                setDefaults((d) => ({ ...d, intensity: e.target.value as 'suave' | 'intermedia' }))
              }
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
              value={defaults.preserveParagraphs}
              onChange={(e) =>
                setDefaults((d) => ({
                  ...d,
                  preserveParagraphs: e.target.value as 'auto' | 'yes' | 'no',
                }))
              }
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            >
              <option value="auto" className="dark:bg-[#181818]">Automático</option>
              <option value="yes" className="dark:bg-[#181818]">Sí (conservar estructura exacta)</option>
              <option value="no" className="dark:bg-[#181818]">No (permitir ajuste libre)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Idioma de destino (2.1 / 3.1)
            </label>
            <input
              type="text"
              value={defaults.targetLanguage}
              onChange={(e) => setDefaults((d) => ({ ...d, targetLanguage: e.target.value }))}
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Umbral mínimo de palabras · Persuader 2.2 (%)
            </label>
            <input
              type="number"
              min={10}
              max={200}
              value={defaults.persuaderMinWordPct}
              onChange={(e) =>
                setDefaults((d) => ({
                  ...d,
                  persuaderMinWordPct: Number(e.target.value) || PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct,
                }))
              }
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono tabular-nums text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            />
            <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
              Predeterminado: {PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct} %. Solo muestra aviso si baja de este %.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
              Umbral máximo de palabras · Persuader 2.2 (%)
            </label>
            <input
              type="number"
              min={50}
              max={500}
              value={defaults.persuaderMaxWordPct}
              onChange={(e) =>
                setDefaults((d) => ({
                  ...d,
                  persuaderMaxWordPct: Number(e.target.value) || PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct,
                }))
              }
              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono tabular-nums text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none dark:focus:border-[#1C62B9]"
            />
            <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
              Predeterminado: {PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct} %. No bloquea copiar ni guardar.
            </p>
          </div>
        </div>
      </section>

      {/* Bloque 4: Prompts del sistema y versiones */}
      <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
              Prompts del módulo y control de versiones
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerTextFileDownload(
                  'youtube-script-gas-kit.md',
                  buildYouTubeScriptGasMarkdownKit(config),
                  'text/markdown;charset=utf-8'
                );
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-neutral-200 dark:border-white/10 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#272727] cursor-pointer"
              title="Descargar los prompts 00, 2, 2.1 y 2.2 con parámetros y plantilla Code.gs para Google Apps Script"
            >
              <Download className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <span>Exportar YouTube Script (.md + GAS)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                triggerTextFileDownload(
                  'youtube-script-gas-bundle.json',
                  buildYouTubeScriptGasJsonBundle(config),
                  'application/json;charset=utf-8'
                );
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-neutral-200 dark:border-white/10 text-[11px] font-semibold text-[#606060] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#272727] cursor-pointer"
              title="Descargar JSON con los 4 prompts y parámetros para importar directo en Apps Script"
            >
              <Download className="h-3.5 w-3.5" />
              <span>JSON</span>
            </button>
          </div>
        </div>
        <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
          Sincronizados con la pestaña principal <strong>Gestión de prompts</strong> y la base de datos en Supabase.
        </p>

        {/* Selector horizontal de prompts */}
        <div className="flex flex-wrap gap-1.5 border-b border-neutral-200 dark:border-white/10 pb-3">
          {config?.prompts.map((p) => {
            const active = p.id === selectedPromptId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setSelectedPromptId(p.id);
                  setPromptDraftText(p.text);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'border-[#0F0F0F] bg-[#0F0F0F] text-white dark:border-[#F1F1F1] dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'border-neutral-200 dark:border-white/10 text-[#606060] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727]'
                }`}
              >
                <span>{p.code}</span>
                <span className="ml-1.5 font-mono text-[10px] opacity-80">v{p.version}</span>
                {p.isCustomized && (
                  <span className={`ml-1.5 text-[10px] ${active ? 'text-amber-300 dark:text-amber-700' : 'text-amber-600 dark:text-amber-400'}`}>
                    · editado
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {selectedPrompt && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-bold text-[#0F0F0F] dark:text-white">
                  {selectedPrompt.code} — {selectedPrompt.name}
                </span>
                <span className="mx-2 text-[#606060] dark:text-[#717171]">·</span>
                <span className="font-mono text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  {selectedPrompt.fileName} (v{selectedPrompt.version})
                </span>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                  {selectedPrompt.description}
                </p>
              </div>

              <div className="flex items-center gap-2">
                {selectedPrompt.isCustomized && (
                  <button
                    type="button"
                    onClick={() => handleSavePromptOverride(true)}
                    disabled={isSavingPrompt}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 dark:border-white/10 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] hover:bg-neutral-100 dark:hover:bg-[#272727] cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restaurar v{selectedPrompt.version}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSavePromptOverride(false)}
                  disabled={isSavingPrompt}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] hover:bg-[#272727] dark:hover:bg-[#D9D9D9] text-xs font-semibold text-white cursor-pointer transition-colors"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>Guardar prompt</span>
                </button>
              </div>
            </div>

            <textarea
              value={promptDraftText}
              onChange={(e) => setPromptDraftText(e.target.value)}
              rows={12}
              className="w-full rounded-xl border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] p-3.5 text-xs font-mono leading-relaxed text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:border-[#1C62B9] dark:focus:ring-[#1C62B9]"
            />
          </div>
        )}
      </section>
    </div>
  );
}
