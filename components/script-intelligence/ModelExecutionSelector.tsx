'use client';

import React from 'react';
import { Cpu } from 'lucide-react';
import { ScriptAiProvider, ScriptIntelligencePublicConfig } from '@/lib/types';

export const PROVIDER_MODEL_PRESETS: Record<
  ScriptAiProvider,
  Array<{ value: string; label: string }>
> = {
  openai: [
    { value: 'gpt-4.1', label: 'GPT-4.1' },
    { value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini' },
    { value: 'gpt-4o', label: 'GPT-4o' },
  ],
  deepseek: [
    { value: 'deepseek-chat', label: 'DeepSeek Chat' },
    { value: 'deepseek-reasoner', label: 'DeepSeek Reasoner' },
  ],
  gemini: [
    { value: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite' },
    { value: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen' },
  ],
};

interface ModelExecutionSelectorProps {
  config: ScriptIntelligencePublicConfig | null;
  provider: ScriptAiProvider;
  model: string;
  onChangeProvider: (provider: ScriptAiProvider) => void;
  onChangeModel: (model: string) => void;
  disabled?: boolean;
}

export function ModelExecutionSelector({
  config,
  provider,
  model,
  onChangeProvider,
  onChangeModel,
  disabled = false,
}: ModelExecutionSelectorProps) {
  const presets = PROVIDER_MODEL_PRESETS[provider] || [];
  const isPreset = presets.some((p) => p.value === model);

  const keyReady =
    provider === 'openai'
      ? config?.secretsStatus.openai.configured ?? true
      : provider === 'deepseek'
        ? config?.secretsStatus.deepseek.configured ?? true
        : config?.secretsStatus.geminiServerConfigured ?? true;

  const handleProviderSelect = (nextProvider: ScriptAiProvider) => {
    onChangeProvider(nextProvider);
    // Seleccionar el modelo configurado para ese proveedor o el primer preset disponible
    const configuredForNext = config?.modelsByProvider?.[nextProvider];
    const fallbackPreset = PROVIDER_MODEL_PRESETS[nextProvider]?.[0]?.value || '';
    onChangeModel(configuredForNext || fallbackPreset);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="inline-flex items-center gap-1.5 text-[#606060] dark:text-[#AAAAAA] font-semibold whitespace-nowrap">
        <Cpu className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
        <span>Modelo:</span>
      </span>

      <select
        aria-label="Proveedor de IA"
        value={provider}
        disabled={disabled}
        onChange={(e) => handleProviderSelect(e.target.value as ScriptAiProvider)}
        className="rounded-lg border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-2.5 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9] disabled:opacity-50"
      >
        <option value="openai" className="dark:bg-[#181818]">OpenAI</option>
        <option value="deepseek" className="dark:bg-[#181818]">DeepSeek</option>
        <option value="gemini" className="dark:bg-[#181818]">Gemini</option>
      </select>

      <select
        aria-label="Modelo específico"
        value={isPreset ? model : '__custom__'}
        disabled={disabled}
        onChange={(e) => {
          const val = e.target.value;
          if (val !== '__custom__') {
            onChangeModel(val);
          } else if (isPreset) {
            onChangeModel('');
          }
        }}
        className="rounded-lg border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9] disabled:opacity-50"
      >
        {presets.map((p) => (
          <option key={p.value} value={p.value} className="dark:bg-[#181818]">
            {p.label} ({p.value})
          </option>
        ))}
        <option value="__custom__" className="dark:bg-[#181818]">Otro modelo...</option>
      </select>

      {!isPreset && (
        <input
          type="text"
          value={model}
          disabled={disabled}
          onChange={(e) => onChangeModel(e.target.value)}
          placeholder="Nombre del modelo..."
          className="w-40 rounded-lg border border-[#CCCCCC] dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-2.5 py-1.5 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none focus:border-[#1C62B9] focus:ring-1 focus:ring-[#1C62B9] dark:focus:ring-[#1C62B9]"
        />
      )}

      {config && !keyReady && (
        <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap">
          Sin clave configurada para {provider.toUpperCase()}
        </span>
      )}
    </div>
  );
}
