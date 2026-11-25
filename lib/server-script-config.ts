import fs from 'fs';
import path from 'path';
import {
  CustomAiProviderConfig,
  CustomAiProviderPublicItem,
  ScriptAiProvider,
  ScriptDefaultParams,
  ScriptIntelligencePublicConfig,
  ScriptPromptConfigItem,
  ScriptPromptId,
  ScriptSecretMaskStatus,
} from './types';
import { getDefaultPromptText, SCRIPT_PROMPT_DEFINITIONS } from './script-intelligence-prompts';
import { PERSUADER_WORD_THRESHOLD_DEFAULTS } from './script-persuader-utils';

export interface StoredScriptServerConfig {
  activeProvider: ScriptAiProvider;
  activeCustomProviderId?: string | null;
  modelsByProvider: Record<ScriptAiProvider, string>;
  secrets: {
    openaiApiKey?: string;
    deepseekApiKey?: string;
    youtubeApiKey?: string;
    geminiApiKey?: string;
  };
  customProviders: CustomAiProviderConfig[];
  defaults: ScriptDefaultParams;
  promptOverrides: Partial<Record<ScriptPromptId, string>>;
  updatedAt: number;
}

const DEFAULT_CONFIG: StoredScriptServerConfig = {
  activeProvider: 'gemini',
  activeCustomProviderId: null,
  modelsByProvider: {
    openai: 'gpt-4.1',
    deepseek: 'deepseek-chat',
    gemini: 'gemini-4-hydrogen',
  },
  secrets: {},
  customProviders: [],
  defaults: {
    interventionLevel: 2,
    timestamps: 'keep',
    refineAfter: true,
    intensity: 'suave',
    preserveParagraphs: 'auto',
    targetLanguage: 'Español latinoamericano',
    persuaderMinWordPct: PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct,
    persuaderMaxWordPct: PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct,
  },
  promptOverrides: {},
  updatedAt: Date.now(),
};

const DATA_DIR = path.join(process.cwd(), '.script-intelligence-data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

let memoryFallbackConfig: StoredScriptServerConfig | null = null;

function cloneDefaults(): StoredScriptServerConfig {
  return {
    activeProvider: DEFAULT_CONFIG.activeProvider,
    activeCustomProviderId: null,
    modelsByProvider: { ...DEFAULT_CONFIG.modelsByProvider },
    secrets: {},
    customProviders: [],
    defaults: { ...DEFAULT_CONFIG.defaults },
    promptOverrides: {},
    updatedAt: Date.now(),
  };
}

export function maskSecret(raw?: string): string {
  if (!raw || !raw.trim()) return '';
  const trimmed = raw.trim();
  if (trimmed.length <= 8) {
    return `${trimmed.slice(0, 2)}••••`;
  }
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

export function readStoredServerConfig(): StoredScriptServerConfig {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<StoredScriptServerConfig>;
      const merged: StoredScriptServerConfig = {
        activeProvider: parsed.activeProvider || 'gemini',
        activeCustomProviderId: parsed.activeCustomProviderId ?? null,
        modelsByProvider: {
          ...DEFAULT_CONFIG.modelsByProvider,
          ...(parsed.modelsByProvider || {}),
        },
        secrets: { ...(parsed.secrets || {}) },
        customProviders: Array.isArray(parsed.customProviders) ? parsed.customProviders : [],
        defaults: {
          ...DEFAULT_CONFIG.defaults,
          ...(parsed.defaults || {}),
        },
        promptOverrides: { ...(parsed.promptOverrides || {}) },
        updatedAt: parsed.updatedAt || Date.now(),
      };
      memoryFallbackConfig = merged;
      return merged;
    }
  } catch {
    // Usar memoria si falla lectura en disco
  }

  if (memoryFallbackConfig) return memoryFallbackConfig;
  const fresh = cloneDefaults();
  memoryFallbackConfig = fresh;
  return fresh;
}

function writeStoredServerConfig(config: StoredScriptServerConfig): void {
  memoryFallbackConfig = config;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    }
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch (err) {
    console.warn('No se pudo persistir config en disco, manteniendo en memoria del servidor:', (err as Error).message);
  }
}

export function getEffectivePromptText(promptId: ScriptPromptId): string {
  const cfg = readStoredServerConfig();
  const override = cfg.promptOverrides[promptId];
  if (override && override.trim().length > 0) {
    return override;
  }
  return getDefaultPromptText(promptId);
}

export function getResolvedServerSecrets(): {
  openaiApiKey: string;
  deepseekApiKey: string;
  youtubeApiKey: string;
  geminiApiKey: string;
} {
  const cfg = readStoredServerConfig();
  return {
    openaiApiKey: cfg.secrets.openaiApiKey?.trim() || process.env.OPENAI_API_KEY?.trim() || '',
    deepseekApiKey: cfg.secrets.deepseekApiKey?.trim() || process.env.DEEPSEEK_API_KEY?.trim() || '',
    youtubeApiKey: cfg.secrets.youtubeApiKey?.trim() || process.env.YOUTUBE_API_KEY?.trim() || '',
    geminiApiKey: cfg.secrets.geminiApiKey?.trim() || process.env.GEMINI_API_KEY?.trim() || '',
  };
}

function buildSecretStatus(stored?: string, envVal?: string): ScriptSecretMaskStatus {
  if (stored && stored.trim()) {
    return {
      configured: true,
      masked: maskSecret(stored),
      source: 'stored',
    };
  }
  if (envVal && envVal.trim()) {
    return {
      configured: true,
      masked: maskSecret(envVal),
      source: 'env',
    };
  }
  return {
    configured: false,
    masked: '',
    source: 'none',
  };
}

export function getPublicScriptConfig(): ScriptIntelligencePublicConfig {
  const cfg = readStoredServerConfig();

  const prompts: ScriptPromptConfigItem[] = SCRIPT_PROMPT_DEFINITIONS.map((def) => {
    const defaultText = getDefaultPromptText(def.id);
    const override = cfg.promptOverrides[def.id];
    const hasOverride = Boolean(override && override.trim().length > 0 && override.trim() !== defaultText.trim());
    return {
      id: def.id,
      code: def.code,
      name: def.name,
      version: def.version,
      fileName: def.fileName,
      description: def.description,
      text: hasOverride ? override! : defaultText,
      defaultText,
      isCustomized: hasOverride,
    };
  });

  const customProviders: CustomAiProviderPublicItem[] = (cfg.customProviders || []).map((cp) => ({
    id: cp.id,
    name: cp.name,
    baseUrl: cp.baseUrl,
    model: cp.model,
    apiKeyStatus: buildSecretStatus(cp.apiKey),
    createdAt: cp.createdAt,
    updatedAt: cp.updatedAt,
  }));

  const geminiStatus = buildSecretStatus(cfg.secrets.geminiApiKey, process.env.GEMINI_API_KEY);

  return {
    activeProvider: cfg.activeProvider,
    activeCustomProviderId: cfg.activeCustomProviderId ?? null,
    modelsByProvider: cfg.modelsByProvider,
    secretsStatus: {
      openai: buildSecretStatus(cfg.secrets.openaiApiKey, process.env.OPENAI_API_KEY),
      deepseek: buildSecretStatus(cfg.secrets.deepseekApiKey, process.env.DEEPSEEK_API_KEY),
      youtube: buildSecretStatus(cfg.secrets.youtubeApiKey, process.env.YOUTUBE_API_KEY),
      gemini: geminiStatus,
      geminiServerConfigured: geminiStatus.configured,
    },
    customProviders,
    defaults: cfg.defaults,
    prompts,
  };
}

export interface UpdateScriptConfigInput {
  activeProvider?: ScriptAiProvider;
  activeCustomProviderId?: string | null;
  modelsByProvider?: Partial<Record<ScriptAiProvider, string>>;
  secrets?: {
    openaiApiKey?: string;
    deepseekApiKey?: string;
    youtubeApiKey?: string;
    geminiApiKey?: string;
  };
  clearSecrets?: {
    openai?: boolean;
    deepseek?: boolean;
    youtube?: boolean;
    gemini?: boolean;
  };
  upsertCustomProvider?: {
    id?: string;
    name: string;
    baseUrl: string;
    model: string;
    apiKey?: string;
    activate?: boolean;
  };
  deleteCustomProviderId?: string;
  defaults?: Partial<ScriptDefaultParams>;
  promptOverride?: {
    id: ScriptPromptId;
    text: string | null; // null para restaurar el original
  };
}

export function updateStoredServerConfig(input: UpdateScriptConfigInput): ScriptIntelligencePublicConfig {
  const current = readStoredServerConfig();

  const next: StoredScriptServerConfig = {
    ...current,
    activeProvider: input.activeProvider || current.activeProvider,
    activeCustomProviderId:
      input.activeCustomProviderId !== undefined
        ? input.activeCustomProviderId
        : current.activeCustomProviderId ?? null,
    modelsByProvider: {
      ...current.modelsByProvider,
      ...(input.modelsByProvider || {}),
    },
    secrets: { ...current.secrets },
    customProviders: [...(current.customProviders || [])],
    defaults: {
      ...current.defaults,
      ...(input.defaults || {}),
      persuaderMinWordPct: clampThreshold(
        input.defaults?.persuaderMinWordPct ?? current.defaults.persuaderMinWordPct,
        10,
        200,
        PERSUADER_WORD_THRESHOLD_DEFAULTS.minPct
      ),
      persuaderMaxWordPct: clampThreshold(
        input.defaults?.persuaderMaxWordPct ?? current.defaults.persuaderMaxWordPct,
        50,
        500,
        PERSUADER_WORD_THRESHOLD_DEFAULTS.maxPct
      ),
    },
    promptOverrides: { ...current.promptOverrides },
    updatedAt: Date.now(),
  };

  // Si se cambió a un proveedor integrado sin custom provider explícito, limpiar activeCustomProviderId
  if (input.activeProvider && input.activeCustomProviderId === undefined) {
    next.activeCustomProviderId = null;
  }

  if (next.defaults.persuaderMaxWordPct < next.defaults.persuaderMinWordPct) {
    next.defaults.persuaderMaxWordPct = next.defaults.persuaderMinWordPct;
  }

  if (input.clearSecrets?.openai) delete next.secrets.openaiApiKey;
  if (input.clearSecrets?.deepseek) delete next.secrets.deepseekApiKey;
  if (input.clearSecrets?.youtube) delete next.secrets.youtubeApiKey;
  if (input.clearSecrets?.gemini) delete next.secrets.geminiApiKey;

  if (input.secrets?.openaiApiKey && input.secrets.openaiApiKey.trim()) {
    next.secrets.openaiApiKey = input.secrets.openaiApiKey.trim();
  }
  if (input.secrets?.deepseekApiKey && input.secrets.deepseekApiKey.trim()) {
    next.secrets.deepseekApiKey = input.secrets.deepseekApiKey.trim();
  }
  if (input.secrets?.youtubeApiKey && input.secrets.youtubeApiKey.trim()) {
    next.secrets.youtubeApiKey = input.secrets.youtubeApiKey.trim();
  }
  if (input.secrets?.geminiApiKey && input.secrets.geminiApiKey.trim()) {
    next.secrets.geminiApiKey = input.secrets.geminiApiKey.trim();
  }

  if (input.upsertCustomProvider) {
    const up = input.upsertCustomProvider;
    const now = Date.now();
    const id = up.id?.trim() || `custom_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const idx = next.customProviders.findIndex((c) => c.id === id);
    const prev = idx >= 0 ? next.customProviders[idx] : undefined;
    const updatedItem: CustomAiProviderConfig = {
      id,
      name: up.name.trim() || 'Proveedor personalizado',
      baseUrl: up.baseUrl.trim(),
      model: up.model.trim(),
      apiKey: up.apiKey && up.apiKey.trim() ? up.apiKey.trim() : prev?.apiKey,
      createdAt: prev?.createdAt || now,
      updatedAt: now,
    };
    if (idx >= 0) {
      next.customProviders[idx] = updatedItem;
    } else {
      next.customProviders.push(updatedItem);
    }
    if (up.activate) {
      next.activeCustomProviderId = id;
    }
  }

  if (input.deleteCustomProviderId) {
    next.customProviders = next.customProviders.filter((c) => c.id !== input.deleteCustomProviderId);
    if (next.activeCustomProviderId === input.deleteCustomProviderId) {
      next.activeCustomProviderId = null;
    }
  }

  if (input.promptOverride) {
    const { id, text } = input.promptOverride;
    if (text === null || !text.trim()) {
      delete next.promptOverrides[id];
    } else {
      next.promptOverrides[id] = text;
    }
  }

  writeStoredServerConfig(next);
  return getPublicScriptConfig();
}

function clampThreshold(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}
