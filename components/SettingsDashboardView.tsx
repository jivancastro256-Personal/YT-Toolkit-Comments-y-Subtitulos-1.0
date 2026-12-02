'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ChevronRight,
  Cpu,
  Download,
  Upload,
  Trash2,
  Sliders,
  AlertTriangle,
  Database,
  Check,
  AlertCircle,
  Loader2,
  Plus,
  Pencil,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  Palette,
  PanelLeftClose,
  Shield,
  CheckCircle2,
  Search,
  ChevronDown,
  ChevronUp,
  Sparkles,
  X,
  Smartphone,
  Monitor,
  BatteryCharging,
  Volume2,
  ShieldCheck,
} from 'lucide-react';
import { App as CapacitorApp } from '@capacitor/app';
import {
  AppErrorLogRecord,
  CustomAiProviderPublicItem,
  MobilePlayerSkinRecord,
  ScriptAiProvider,
  ScriptIntelligencePublicConfig,
} from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import {
  refreshSupabaseSettingsCache,
  useSupabaseSettingBoolean,
} from '@/lib/useSupabaseSettings';
import { emitMobileSkinChanged } from '@/lib/useMobilePlayerSkin';
import { APP_ERROR_EVENT } from '@/lib/error-logger';
import { readApiJson } from '@/lib/safe-fetch-json';
import { SUPABASE_SCHEMA_SQL } from '@/lib/supabase-schema';
import { PROVIDER_MODEL_PRESETS } from '@/components/script-intelligence/ModelExecutionSelector';
import { PWAInstallButton } from '@/components/PWAInstallButton';
import { TopicMenusManager } from '@/components/settings/TopicMenusManager';
import {
  isCapacitorAndroid,
  getNativePermissionStatus,
  requestNativeOverlayPermission,
  requestNativeNotificationPermission,
  requestNativeBatteryUnrestricted,
  openNativeBatterySettings,
  openNativeFloatingWindow,
  type NativePermissionStatus,
} from '@/lib/native-android';

export type SettingsSubTab =
  | 'preferences'
  | 'topic-menus'
  | 'providers'
  | 'backup'
  | 'errors'
  | 'migration';

interface SettingsDashboardViewProps {
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  mobileTheme: string;
  onChangeMobileTheme: (theme: string) => void;
  desktopTheme: string;
  onChangeDesktopTheme: (theme: string) => void;
  autoAnalyze: boolean;
  onToggleAutoAnalyze: (value: boolean) => void;
  isSidebarCollapsed: boolean;
  onToggleSidebarCollapse: () => void;
  onClearAllData: () => Promise<void>;
  onDataRestored: () => Promise<void>;
  onNavigateHome: () => void;
  initialSubTab?: SettingsSubTab;
  resetSignal?: number;
}

// Presets por proveedor para compatibilidad rápida
const PROVIDER_CARDS: Array<{
  id: ScriptAiProvider;
  name: string;
  badge?: string;
  description: string;
  placeholderKey: string;
  presets: Array<{ value: string; label: string }>;
}> = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    badge: 'Por defecto',
    description: 'Proveedor predeterminado del sistema mediante @google/genai (servidor).',
    placeholderKey: 'AIzaSy...',
    presets: PROVIDER_MODEL_PRESETS.gemini,
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    description: 'Modelos DeepSeek Chat y DeepSeek Reasoner vía API oficial.',
    placeholderKey: 'sk-...',
    presets: PROVIDER_MODEL_PRESETS.deepseek,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'Modelos GPT-4.1, GPT-4.1 Mini y GPT-4o vía API oficial.',
    placeholderKey: 'sk-proj-...',
    presets: PROVIDER_MODEL_PRESETS.openai,
  },
];

const BUILTIN_MODEL_PRESETS = PROVIDER_CARDS;

const LAST_BACKUP_STORAGE_KEY = 'yt_last_backup_at';

function formatBackupTimestamp(ts: number | null): string {
  if (!ts || Number.isNaN(ts)) return 'Ninguno todavía';
  try {
    return new Intl.DateTimeFormat('es-ES', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

function formatErrorDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat('es-ES', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(ts));
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function SettingsDashboardView({
  apiKey,
  onSaveApiKey,
  mobileTheme,
  onChangeMobileTheme,
  desktopTheme,
  onChangeDesktopTheme,
  autoAnalyze,
  onToggleAutoAnalyze,
  isSidebarCollapsed,
  onToggleSidebarCollapse,
  onClearAllData,
  onDataRestored,
  onNavigateHome,
  initialSubTab = 'preferences',
  resetSignal = 0,
}: SettingsDashboardViewProps) {
  const repository = getContentRepository();
  const [subTab, setSubTab] = useState<SettingsSubTab>(initialSubTab);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab, resetSignal]);

  // Estado de capacidades nativas en APK Android (YT Content 2)
  const [isAndroidApk, setIsAndroidApk] = useState(false);
  const [androidPerms, setAndroidPerms] = useState<NativePermissionStatus | null>(null);
  const [androidApkMessage, setAndroidApkMessage] = useState<string | null>(null);

  const refreshAndroidPermissions = useCallback(async () => {
    if (!isCapacitorAndroid()) return;
    const status = await getNativePermissionStatus();
    setAndroidPerms(status);
  }, []);

  useEffect(() => {
    const insideApk = isCapacitorAndroid();
    setIsAndroidApk(insideApk);
    if (!insideApk) return;
    let mounted = true;
    let removeAppState: (() => Promise<void>) | null = null;
    void refreshAndroidPermissions();

    const onFocusOrVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshAndroidPermissions();
      }
    };

    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    void (async () => {
      try {
        const handle = await CapacitorApp.addListener('appStateChange', ({ isActive }) => {
          if (mounted && isActive) {
            void refreshAndroidPermissions();
          }
        });
        if (!mounted) {
          void handle.remove();
        } else {
          removeAppState = () => handle.remove();
        }
      } catch {
        // ignore outside Capacitor runtime
      }
    })();

    return () => {
      mounted = false;
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      if (removeAppState) {
        void removeAppState();
      }
    };
  }, [refreshAndroidPermissions]);

  // Estado de Proveedores de IA (servidor)
  const [serverConfig, setServerConfig] = useState<ScriptIntelligencePublicConfig | null>(null);
  const [isLoadingConfig, setIsLoadingConfig] = useState(true);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [providerBanner, setProviderBanner] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  const [activeProvider, setActiveProvider] = useState<ScriptAiProvider>('gemini');
  const [activeCustomProviderId, setActiveCustomProviderId] = useState<string | null>(null);
  const [modelsByProvider, setModelsByProvider] = useState<Record<ScriptAiProvider, string>>({
    gemini: 'gemini-4-hydrogen',
    deepseek: 'deepseek-chat',
    openai: 'gpt-4.1',
  });

  // Campos de claves (solo entrada nueva; las guardadas se muestran enmascaradas)
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [deepseekKeyInput, setDeepseekKeyInput] = useState('');
  const [openaiKeyInput, setOpenaiKeyInput] = useState('');
  const [youtubeKeyInput, setYoutubeKeyInput] = useState(apiKey || '');
  const [showKeyField, setShowKeyField] = useState<Record<string, boolean>>({});

  // Proveedor personalizado (crear / editar)
  const [isCustomFormOpen, setIsCustomFormOpen] = useState(false);
  const [editingCustomId, setEditingCustomId] = useState<string | null>(null);
  const [customName, setCustomName] = useState('');
  const [customBaseUrl, setCustomBaseUrl] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [customApiKey, setCustomApiKey] = useState('');
  const [customActivateNow, setCustomActivateNow] = useState(true);

  // Estado de Respaldo & Limpieza (persistido en Supabase app_settings)
  const [lastBackupAt, setLastBackupAt] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isClearingDb, setIsClearingDb] = useState(false);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  // Estado de Registro de errores
  const [errorLogs, setErrorLogs] = useState<AppErrorLogRecord[]>([]);
  const [errorSearch, setErrorSearch] = useState('');
  const [expandedErrorIds, setExpandedErrorIds] = useState<Record<number, boolean>>({});
  const [copiedErrors, setCopiedErrors] = useState(false);

  // Estado de Migración SQL
  const [copiedSql, setCopiedSql] = useState(false);

  // Estado de Skins del Reproductor en Móvil (mobile_player_skins)
  const [mobileSkins, setMobileSkins] = useState<MobilePlayerSkinRecord[]>([]);
  const [isLoadingMobileSkins, setIsLoadingMobileSkins] = useState(true);
  const [isSavingMobileSkin, setIsSavingMobileSkin] = useState(false);
  const [mobileSkinFeedback, setMobileSkinFeedback] = useState<string | null>(null);
  const [defaultMobileFloatingPip, setDefaultMobileFloatingPip] = useSupabaseSettingBoolean(
    'yt_default_mobile_floating_pip',
    true
  );
  const [defaultMobileScreenOffAudio, setDefaultMobileScreenOffAudio] = useSupabaseSettingBoolean(
    'yt_default_mobile_screen_off_audio',
    true
  );

  const loadServerConfig = useCallback(async (showSpinner = false) => {
    if (showSpinner) {
      setIsLoadingConfig(true);
    }
    try {
      const res = await fetch('/api/script-intelligence/config', { cache: 'no-store' });
      const data = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
        res,
        'Configuración · Cargar proveedores'
      );
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo cargar la configuración del servidor');
      }
      setServerConfig(data);
      setActiveProvider(data.activeProvider || 'gemini');
      setActiveCustomProviderId(data.activeCustomProviderId || null);
      if (data.modelsByProvider) {
        setModelsByProvider(data.modelsByProvider);
      }
    } catch (err: unknown) {
      setProviderBanner({
        type: 'err',
        text: (err as Error).message || 'No se pudo obtener la configuración de proveedores.',
      });
    } finally {
      setIsLoadingConfig(false);
    }
  }, []);

  const loadErrorLogs = useCallback(async () => {
    try {
      const list = await repository.getAllAppErrors();
      setErrorLogs(list);
    } catch {
      // Silencioso
    }
  }, [repository]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/script-intelligence/config', { cache: 'no-store' });
        const data = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
          res,
          'Configuración · Cargar proveedores'
        );
        if (active && res.ok) {
          setServerConfig(data);
          setActiveProvider(data.activeProvider || 'gemini');
          setActiveCustomProviderId(data.activeCustomProviderId || null);
          if (data.modelsByProvider) {
            setModelsByProvider(data.modelsByProvider);
          }
        }
      } catch (err: unknown) {
        if (active) {
          setProviderBanner({
            type: 'err',
            text: (err as Error).message || 'No se pudo obtener la configuración de proveedores.',
          });
        }
      } finally {
        if (active) {
          setIsLoadingConfig(false);
        }
      }
    })();

    void (async () => {
      try {
        const [list, storedBackupAt, skinsList] = await Promise.all([
          repository.getAllAppErrors(),
          repository.getSetting<number | string>(LAST_BACKUP_STORAGE_KEY),
          repository.getMobilePlayerSkins(),
        ]);
        if (active) {
          setErrorLogs(list);
          setMobileSkins(skinsList);
          setIsLoadingMobileSkins(false);
          if (storedBackupAt) {
            const parsedTs = Number(storedBackupAt);
            if (Number.isFinite(parsedTs) && parsedTs > 0) {
              setLastBackupAt(parsedTs);
            }
          }
        }
      } catch {
        if (active) {
          setIsLoadingMobileSkins(false);
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [repository]);

  const handleSelectMobileSkin = async (skinId: string) => {
    setIsSavingMobileSkin(true);
    setMobileSkinFeedback(null);
    setMobileSkins((prev) =>
      prev.map((skin) => ({
        ...skin,
        isActive: skin.id === skinId,
      }))
    );

    try {
      const updated = await repository.setActiveMobilePlayerSkin(skinId);
      emitMobileSkinChanged(skinId);
      setMobileSkins(updated);
      const selected = updated.find((s) => s.id === skinId);
      setMobileSkinFeedback(
        `Skin móvil "${selected?.name || skinId}" activada en Supabase.`
      );
      setTimeout(() => setMobileSkinFeedback(null), 3500);
    } catch {
      setMobileSkinFeedback('No se pudo actualizar la skin móvil en Supabase.');
    } finally {
      setIsSavingMobileSkin(false);
    }
  };

  // Escuchar nuevos errores registrados en tiempo real
  useEffect(() => {
    const handler = () => {
      void loadErrorLogs();
    };
    window.addEventListener(APP_ERROR_EVENT, handler);
    return () => window.removeEventListener(APP_ERROR_EVENT, handler);
  }, [loadErrorLogs]);

  const handleSaveProvidersConfig = async (options?: {
    overrideActiveProvider?: ScriptAiProvider;
    overrideCustomId?: string | null;
    clearSecret?: 'gemini' | 'deepseek' | 'openai' | 'youtube';
  }) => {
    setIsSavingConfig(true);
    setProviderBanner(null);

    const nextActiveProvider = options?.overrideActiveProvider ?? activeProvider;
    const nextCustomId =
      options?.overrideCustomId !== undefined ? options.overrideCustomId : activeCustomProviderId;

    try {
      const payload: Record<string, unknown> = {
        activeProvider: nextActiveProvider,
        activeCustomProviderId: nextCustomId,
        modelsByProvider,
      };

      const secretsPayload: Record<string, string> = {};
      if (geminiKeyInput.trim()) secretsPayload.geminiApiKey = geminiKeyInput.trim();
      if (deepseekKeyInput.trim()) secretsPayload.deepseekApiKey = deepseekKeyInput.trim();
      if (openaiKeyInput.trim()) secretsPayload.openaiApiKey = openaiKeyInput.trim();

      const cleanYoutube = youtubeKeyInput.trim();
      if (cleanYoutube && cleanYoutube !== apiKey) {
        secretsPayload.youtubeApiKey = cleanYoutube;
      } else if (cleanYoutube && !serverConfig?.secretsStatus.youtube.configured) {
        secretsPayload.youtubeApiKey = cleanYoutube;
      }

      if (Object.keys(secretsPayload).length > 0) {
        payload.secrets = secretsPayload;
      }

      if (options?.clearSecret) {
        payload.clearSecrets = { [options.clearSecret]: true };
      }

      const res = await fetch('/api/script-intelligence/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const updated = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
        res,
        'Configuración · Guardar proveedores'
      );
      if (!res.ok) {
        throw new Error(updated.error || 'Error guardando proveedores de IA');
      }

      // Sincronizar clave de YouTube Data API v3 con el estado local de la app
      if (options?.clearSecret === 'youtube') {
        setYoutubeKeyInput('');
        onSaveApiKey('');
      } else if (cleanYoutube) {
        onSaveApiKey(cleanYoutube);
      } else if (youtubeKeyInput === '' && apiKey !== '') {
        onSaveApiKey('');
      }

      setServerConfig(updated);
      setActiveProvider(updated.activeProvider);
      setActiveCustomProviderId(updated.activeCustomProviderId || null);
      setModelsByProvider(updated.modelsByProvider);

      setGeminiKeyInput('');
      setDeepseekKeyInput('');
      setOpenaiKeyInput('');

      setProviderBanner({
        type: 'ok',
        text: options?.clearSecret
          ? 'Clave eliminada correctamente del servidor.'
          : 'Proveedores de IA, modelos y claves guardados correctamente.',
      });
    } catch (err: unknown) {
      setProviderBanner({
        type: 'err',
        text: (err as Error).message || 'No se pudieron guardar los cambios.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const openCreateCustomForm = () => {
    setEditingCustomId(null);
    setCustomName('');
    setCustomBaseUrl('');
    setCustomModel('');
    setCustomApiKey('');
    setCustomActivateNow(true);
    setIsCustomFormOpen(true);
  };

  const openEditCustomForm = (item: CustomAiProviderPublicItem) => {
    setEditingCustomId(item.id);
    setCustomName(item.name);
    setCustomBaseUrl(item.baseUrl);
    setCustomModel(item.model);
    setCustomApiKey('');
    setCustomActivateNow(activeCustomProviderId === item.id);
    setIsCustomFormOpen(true);
  };

  const handleSaveCustomProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim() || !customBaseUrl.trim() || !customModel.trim()) {
      setProviderBanner({
        type: 'err',
        text: 'Completa el nombre, URL base compatible con OpenAI y modelo.',
      });
      return;
    }

    setIsSavingConfig(true);
    setProviderBanner(null);
    try {
      const res = await fetch('/api/script-intelligence/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          upsertCustomProvider: {
            id: editingCustomId || undefined,
            name: customName.trim(),
            baseUrl: customBaseUrl.trim(),
            model: customModel.trim(),
            apiKey: customApiKey.trim() || undefined,
            activate: customActivateNow,
          },
        }),
      });
      const updated = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
        res,
        'Configuración · Proveedor personalizado'
      );
      if (!res.ok) {
        throw new Error(updated.error || 'No se pudo guardar el proveedor personalizado');
      }
      setServerConfig(updated);
      setActiveProvider(updated.activeProvider);
      setActiveCustomProviderId(updated.activeCustomProviderId || null);
      setIsCustomFormOpen(false);
      setEditingCustomId(null);
      setCustomApiKey('');
      setProviderBanner({
        type: 'ok',
        text: editingCustomId
          ? 'Proveedor personalizado actualizado correctamente.'
          : 'Nuevo proveedor personalizado agregado.',
      });
    } catch (err: unknown) {
      setProviderBanner({
        type: 'err',
        text: (err as Error).message || 'Error guardando proveedor personalizado.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleDeleteCustomProvider = async (id: string) => {
    setIsSavingConfig(true);
    setProviderBanner(null);
    try {
      const res = await fetch('/api/script-intelligence/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deleteCustomProviderId: id }),
      });
      const updated = await readApiJson<ScriptIntelligencePublicConfig & { error?: string }>(
        res,
        'Configuración · Eliminar proveedor'
      );
      if (!res.ok) {
        throw new Error(updated.error || 'No se pudo eliminar el proveedor');
      }
      setServerConfig(updated);
      setActiveProvider(updated.activeProvider);
      setActiveCustomProviderId(updated.activeCustomProviderId || null);
      setProviderBanner({
        type: 'ok',
        text: 'Proveedor personalizado eliminado.',
      });
    } catch (err: unknown) {
      setProviderBanner({
        type: 'err',
        text: (err as Error).message || 'Error al eliminar el proveedor.',
      });
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Exportar respaldo completo JSON
  const handleExportBackup = async () => {
    setIsExporting(true);
    setBackupFeedback(null);
    try {
      const [tables, allSettings] = await Promise.all([
        repository.exportFullBackupData(),
        repository.getAllSettings(),
      ]);
      const now = Date.now();

      const localSettings: Record<string, unknown> = {
        yt_theme_mobile: allSettings.yt_theme_mobile ?? null,
        yt_theme_desktop: allSettings.yt_theme_desktop ?? null,
        yt_auto_analyze: allSettings.yt_auto_analyze ?? null,
        yt_sidebar_collapsed: allSettings.yt_sidebar_collapsed ?? null,
        pau_detector_prompt: allSettings.pau_detector_prompt ?? null,
        active_pau_prompt_id: allSettings.active_pau_prompt_id ?? null,
        pau_preferred_model: allSettings.pau_preferred_model ?? null,
        mobile_player_skin: allSettings.mobile_player_skin ?? null,
        mobile_autoplay_next: allSettings.mobile_autoplay_next ?? null,
      };

      const backupPayload = {
        format: 'youtube-content-toolkit-backup',
        version: 3,
        exportedAt: now,
        exportedAtIso: new Date(now).toISOString(),
        tables,
        localSettings,
        serverPreferences: serverConfig
          ? {
              activeProvider: serverConfig.activeProvider,
              activeCustomProviderId: serverConfig.activeCustomProviderId || null,
              modelsByProvider: serverConfig.modelsByProvider,
              defaults: serverConfig.defaults,
            }
          : null,
      };

      const totalRows = Object.values(tables).reduce(
        (acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0),
        0
      );

      const blob = new Blob([JSON.stringify(backupPayload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date(now).toISOString().slice(0, 10);
      a.href = url;
      a.download = `youtube-toolkit-respaldo-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      await repository.setSetting(LAST_BACKUP_STORAGE_KEY, now);
      setLastBackupAt(now);
      setBackupFeedback({
        type: 'ok',
        text: `Respaldo JSON exportado con éxito (${totalRows.toLocaleString()} registros de Supabase).`,
      });
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'err',
        text: (err as Error).message || 'No se pudo exportar el respaldo JSON.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  // Importar respaldo completo JSON
  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setBackupFeedback(null);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as {
        format?: string;
        tables?: Record<string, unknown[]>;
        localSettings?: Record<string, unknown>;
        serverPreferences?: {
          activeProvider?: ScriptAiProvider;
          activeCustomProviderId?: string | null;
          modelsByProvider?: Record<ScriptAiProvider, string>;
          defaults?: ScriptIntelligencePublicConfig['defaults'];
        } | null;
      };

      const tablesToImport: Record<string, unknown[]> =
        parsed && typeof parsed.tables === 'object' && parsed.tables !== null
          ? parsed.tables
          : (parsed as unknown as Record<string, unknown[]>);

      if (!tablesToImport || typeof tablesToImport !== 'object') {
        throw new Error('El archivo JSON no contiene tablas válidas de respaldo.');
      }

      const importedCounts = await repository.importFullBackupData(tablesToImport);
      const totalImported = Object.values(importedCounts).reduce((sum, n) => sum + n, 0);

      if (parsed.localSettings && typeof parsed.localSettings === 'object') {
        const settingsToRestore: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(parsed.localSettings)) {
          if (v !== null && v !== undefined && k !== 'yt_prompts_library') {
            settingsToRestore[k] = v;
            if (k === 'yt_theme_mobile' && typeof v === 'string') onChangeMobileTheme(v);
            if (k === 'yt_theme_desktop' && typeof v === 'string') onChangeDesktopTheme(v);
            if (k === 'yt_auto_analyze') onToggleAutoAnalyze(v === true || v === 'true');
          }
        }
        if (Object.keys(settingsToRestore).length > 0) {
          await repository.setSettingsBulk(settingsToRestore);
          await refreshSupabaseSettingsCache();
        }
      }

      if (parsed.serverPreferences) {
        await fetch('/api/script-intelligence/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(parsed.serverPreferences),
        }).catch(() => null);
        await loadServerConfig();
      }

      await onDataRestored();
      await loadErrorLogs();

      setBackupFeedback({
        type: 'ok',
        text: `Respaldo importado correctamente (${totalImported.toLocaleString()} registros restaurados en Supabase).`,
      });
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'err',
        text: (err as Error).message || 'Archivo de respaldo inválido o dañado.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  // Zona de limpieza: eliminar todos los datos en Supabase
  const handleConfirmClearAll = async () => {
    setIsClearingDb(true);
    setBackupFeedback(null);
    try {
      await onClearAllData();
      setConfirmClearOpen(false);
      await loadErrorLogs();
      setBackupFeedback({
        type: 'ok',
        text: 'Se eliminaron todos los registros guardados en Supabase.',
      });
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'err',
        text: (err as Error).message || 'No se pudieron limpiar los datos de Supabase.',
      });
    } finally {
      setIsClearingDb(false);
    }
  };

  const handleClearErrorLogs = async () => {
    await repository.clearAllAppErrors();
    setErrorLogs([]);
  };

  const handleCopyErrorReport = () => {
    const text = errorLogs
      .map(
        (err) =>
          `#${String(err.errorNumber).padStart(3, '0')} [${err.errorCode}] (${formatErrorDate(err.timestamp)}) · ${err.source}\nMensaje: ${err.message}${err.details ? `\nDetalles: ${err.details}` : ''}`
      )
      .join('\n\n---\n\n');
    navigator.clipboard.writeText(text || 'Sin errores registrados.');
    setCopiedErrors(true);
    setTimeout(() => setCopiedErrors(false), 2000);
  };

  const handleExportErrorLogs = () => {
    const blob = new Blob([JSON.stringify(errorLogs, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `registro-errores-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const filteredErrors = errorLogs.filter((err) => {
    if (!errorSearch.trim()) return true;
    const q = errorSearch.toLowerCase();
    return (
      String(err.errorNumber).includes(q) ||
      err.errorCode.toLowerCase().includes(q) ||
      err.source.toLowerCase().includes(q) ||
      err.message.toLowerCase().includes(q)
    );
  });

  const tabs: Array<{ id: SettingsSubTab; label: string; badge?: number }> = [
    { id: 'preferences', label: 'Preferencias' },
    { id: 'topic-menus', label: 'Menú de temas' },
    { id: 'providers', label: 'Proveedores de IA' },
    { id: 'backup', label: 'Respaldo' },
    {
      id: 'errors',
      label: 'Registro de errores',
      badge: errorLogs.length > 0 ? errorLogs.length : undefined,
    },
    { id: 'migration', label: 'Migración' },
  ];

  return (
    <div className="space-y-6 pb-10">
      {/* Encabezado limpio estilo Dashboard (Inicio > Configuración) */}
      <header className="border-b border-neutral-200 dark:border-white/10 pb-5 space-y-2">
        <nav
          aria-label="Ruta de navegación"
          className="flex items-center gap-1.5 text-xs text-[#606060] dark:text-[#AAAAAA]"
        >
          <button
            type="button"
            onClick={onNavigateHome}
            className="hover:text-[#0F0F0F] dark:hover:text-white transition-colors cursor-pointer font-medium"
          >
            Inicio
          </button>
          <ChevronRight className="h-3.5 w-3.5 opacity-60" />
          <span className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
            Configuración
          </span>
        </nav>

        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0F0F0F] dark:text-white font-heading">
            Configuración
          </h1>
          <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] mt-1">
            Proveedores de IA, claves de API, respaldos locales, preferencias de interfaz y registro de errores.
          </p>
        </div>
      </header>

      {/* Barra de pestañas segmentada estilo referencia */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200/90 dark:border-white/10 bg-neutral-100/75 dark:bg-[#181818] p-1">
        {tabs.map((tab) => {
          const isActive = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-white shadow-xs'
                  : 'text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="inline-flex items-center justify-center rounded-md bg-rose-100 dark:bg-[#2A1517] px-1.5 py-0.5 text-[10px] font-mono font-bold text-rose-700 dark:text-[#FF8983]">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ===================================================================== */}
      {/* TAB 0: MENÚ DE TEMAS (Barra de inicio estilo WordPress)               */}
      {/* ===================================================================== */}
      {subTab === 'topic-menus' && (
        <TopicMenusManager onOpenMigrationTab={() => setSubTab('migration')} />
      )}

      {/* ===================================================================== */}
      {/* TAB 1: PROVEEDORES DE IA Y CLAVES                                     */}
      {/* ===================================================================== */}
      {subTab === 'providers' && (
        <div className="space-y-6 max-w-5xl">
          {providerBanner && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                providerBanner.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-[#FF8983]/30 dark:bg-[#2A1517] dark:text-[#FF8983]'
              }`}
            >
              {providerBanner.type === 'ok' ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{providerBanner.text}</span>
            </div>
          )}

          {/* Barra superior de acciones */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-4 sm:p-5">
            <div className="space-y-0.5">
              <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <span>Proveedores de IA principales</span>
              </h2>
              <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                Gemini viene configurado por defecto. Puedes editar modelos, claves de Gemini, DeepSeek, OpenAI y YouTube Data API v3, o añadir proveedores personalizados.
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleSaveProvidersConfig()}
              disabled={isSavingConfig || isLoadingConfig}
              className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2.5 text-xs font-semibold text-white shadow-2xs transition-colors disabled:opacity-50 cursor-pointer shrink-0"
            >
              {isSavingConfig ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>Guardar configuración</span>
            </button>
          </div>

          {isLoadingConfig ? (
            <div className="flex items-center justify-center py-12 text-xs text-[#606060] dark:text-[#AAAAAA] gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Cargando configuración de proveedores...</span>
            </div>
          ) : (
            <>
              {/* Grid de proveedores integrados: Gemini (default), DeepSeek, OpenAI */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {BUILTIN_MODEL_PRESETS.map((prov) => {
                  const isActive = !activeCustomProviderId && activeProvider === prov.id;
                  const keyValue =
                    prov.id === 'gemini'
                      ? geminiKeyInput
                      : prov.id === 'deepseek'
                        ? deepseekKeyInput
                        : openaiKeyInput;
                  const setKeyValue =
                    prov.id === 'gemini'
                      ? setGeminiKeyInput
                      : prov.id === 'deepseek'
                        ? setDeepseekKeyInput
                        : setOpenaiKeyInput;
                  const secretStatus = serverConfig?.secretsStatus?.[prov.id];
                  const showKey = Boolean(showKeyField[prov.id]);

                  return (
                    <div
                      key={prov.id}
                      className={`rounded-2xl border bg-white dark:bg-[#181818] p-5 flex flex-col justify-between gap-4 transition-all ${
                        isActive
                          ? 'border-[#0F0F0F] ring-2 ring-black/10 dark:border-white/30 dark:ring-white/15'
                          : 'border-neutral-200 dark:border-white/10'
                      }`}
                    >
                      <div className="space-y-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                                {prov.name}
                              </h3>
                              {prov.badge && (
                                <span className="rounded-md bg-[#F2F2F2] dark:bg-[#272727] px-2 py-0.5 text-[10px] font-semibold text-[#0F0F0F] dark:text-[#3EA6FF] border border-black/[0.08] dark:border-white/10">
                                  {prov.badge}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-1 leading-relaxed">
                              {prov.description}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setActiveCustomProviderId(null);
                              setActiveProvider(prov.id);
                              void handleSaveProvidersConfig({
                                overrideActiveProvider: prov.id,
                                overrideCustomId: null,
                              });
                            }}
                            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition-colors shrink-0 cursor-pointer ${
                              isActive
                                ? 'bg-[#0F0F0F] text-white dark:bg-[#CC0000]'
                                : 'bg-[#F2F2F2] dark:border dark:border-white/10 dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F]'
                            }`}
                          >
                            {isActive ? 'Activo' : 'Activar'}
                          </button>
                        </div>

                        {/* Campo Modelo */}
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                            Modelo activo
                          </label>
                          <input
                            type="text"
                            value={modelsByProvider[prov.id] || ''}
                            onChange={(e) =>
                              setModelsByProvider((prev) => ({
                                ...prev,
                                [prov.id]: e.target.value,
                              }))
                            }
                            placeholder={prov.presets[0]?.value}
                            className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                          />
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {prov.presets.map((preset) => (
                              <button
                                key={preset.value}
                                type="button"
                                onClick={() =>
                                  setModelsByProvider((prev) => ({
                                    ...prev,
                                    [prov.id]: preset.value,
                                  }))
                                }
                                className={`rounded-md px-2 py-0.5 text-[10px] font-mono border cursor-pointer transition-colors ${
                                  modelsByProvider[prov.id] === preset.value
                                    ? 'border-[#0F0F0F] bg-[#0F0F0F] text-white dark:border-[#F1F1F1] dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                                    : 'border-neutral-200 dark:border-white/10 text-[#606060] dark:text-[#AAAAAA] hover:bg-neutral-100 dark:hover:bg-[#272727]'
                                }`}
                              >
                                {preset.value}
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Campo API Key */}
                        <div className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-white/10">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <label className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                              API Key de {prov.name}
                            </label>
                            {secretStatus?.configured ? (
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                                  {secretStatus.masked}
                                  {secretStatus.source === 'env' ? ' (env)' : ''}
                                </span>
                                {secretStatus.source === 'stored' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSaveProvidersConfig({ clearSecret: prov.id })
                                    }
                                    className="text-rose-600 dark:text-[#FF8983] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                    title="Quitar clave guardada"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-[#606060] dark:text-[#717171]">
                                Sin clave
                              </span>
                            )}
                          </div>

                          <div className="relative">
                            <input
                              type={showKey ? 'text' : 'password'}
                              value={keyValue}
                              onChange={(e) => setKeyValue(e.target.value)}
                              placeholder={
                                secretStatus?.configured
                                  ? 'Nueva clave para reemplazar...'
                                  : prov.placeholderKey
                              }
                              autoComplete="off"
                              className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] pl-3 pr-9 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setShowKeyField((prev) => ({
                                  ...prev,
                                  [prov.id]: !prev[prov.id],
                                }))
                              }
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white cursor-pointer"
                              aria-label="Mostrar u ocultar clave"
                            >
                              {showKey ? (
                                <EyeOff className="h-3.5 w-3.5" />
                              ) : (
                                <Eye className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Bloque YouTube Data API v3 (Google) */}
              <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <KeyRound className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                      YouTube Data API v3 (Google Cloud)
                    </h3>
                  </div>

                  {serverConfig?.secretsStatus.youtube.configured ? (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        Servidor: {serverConfig.secretsStatus.youtube.masked}
                      </span>
                      {serverConfig.secretsStatus.youtube.source === 'stored' && (
                        <button
                          type="button"
                          onClick={() => handleSaveProvidersConfig({ clearSecret: 'youtube' })}
                          className="text-xs text-rose-600 dark:text-[#FF8983] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Quitar</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                      {apiKey ? 'Configurada en navegador' : 'Opcional (cuotas ampliadas de YouTube)'}
                    </span>
                  )}
                </div>

                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Coloca tu clave de Google Data API v3 para búsquedas intensivas, comentarios y estadísticas extendidas de canales. Se guarda sincronizada para servidor y navegador.
                </p>

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1">
                    <input
                      type={showKeyField.youtube ? 'text' : 'password'}
                      value={youtubeKeyInput}
                      onChange={(e) => setYoutubeKeyInput(e.target.value)}
                      placeholder="AIzaSy..."
                      autoComplete="off"
                      className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] pl-3.5 pr-9 py-2.5 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowKeyField((prev) => ({ ...prev, youtube: !prev.youtube }))
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white cursor-pointer"
                      aria-label="Mostrar u ocultar API Key de YouTube"
                    >
                      {showKeyField.youtube ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSaveProvidersConfig()}
                    disabled={isSavingConfig}
                    className="rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] px-4 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer whitespace-nowrap"
                  >
                    Aplicar clave Google
                  </button>
                </div>
              </div>

              {/* Bloque Otros Proveedores Personalizados (Editables) */}
              <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                      Otros proveedores de IA (Personalizados / Compatibles con OpenAI)
                    </h3>
                    <p className="text-xs text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                      Agrega y edita otros proveedores como OpenRouter, Groq, Anthropic proxy, Together o servidores locales.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={openCreateCustomForm}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Agregar proveedor</span>
                  </button>
                </div>

                {isCustomFormOpen && (
                  <form
                    onSubmit={handleSaveCustomProvider}
                    className="rounded-xl border border-black/[0.12] dark:border-white/10 bg-[#F8F8F8] dark:bg-[#212121] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                        {editingCustomId ? 'Editar proveedor personalizado' : 'Nuevo proveedor personalizado'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsCustomFormOpen(false)}
                        className="text-[#606060] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:text-white cursor-pointer"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                          Nombre del proveedor
                        </label>
                        <input
                          type="text"
                          value={customName}
                          onChange={(e) => setCustomName(e.target.value)}
                          placeholder="Ej. OpenRouter / Groq / Ollama"
                          required
                          className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                          URL Base API (OpenAI-compatible)
                        </label>
                        <input
                          type="url"
                          value={customBaseUrl}
                          onChange={(e) => setCustomBaseUrl(e.target.value)}
                          placeholder="https://openrouter.ai/api/v1"
                          required
                          className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                          ID del Modelo
                        </label>
                        <input
                          type="text"
                          value={customModel}
                          onChange={(e) => setCustomModel(e.target.value)}
                          placeholder="anthropic/claude-sonnet-4"
                          required
                          className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                          API Key {editingCustomId ? '(dejar vacío para conservar actual)' : ''}
                        </label>
                        <input
                          type="password"
                          value={customApiKey}
                          onChange={(e) => setCustomApiKey(e.target.value)}
                          placeholder="sk-..."
                          autoComplete="off"
                          className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#121212] px-3 py-2 text-xs font-mono text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customActivateNow}
                          onChange={(e) => setCustomActivateNow(e.target.checked)}
                          className="rounded border-neutral-300 text-[#0F0F0F] accent-[#0F0F0F]"
                        />
                        <span>Establecer como proveedor activo al guardar</span>
                      </label>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setIsCustomFormOpen(false)}
                          className="rounded-full border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-3.5 py-1.5 text-xs font-semibold text-[#606060] dark:text-[#F1F1F1] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingConfig}
                          className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                        >
                          {editingCustomId ? 'Actualizar proveedor' : 'Guardar proveedor'}
                        </button>
                      </div>
                    </div>
                  </form>
                )}

                {serverConfig?.customProviders && serverConfig.customProviders.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {serverConfig.customProviders.map((cp) => {
                      const isCustomActive = activeCustomProviderId === cp.id;
                      return (
                        <div
                          key={cp.id}
                          className={`rounded-xl border p-4 space-y-2.5 ${
                            isCustomActive
                              ? 'border-[#0F0F0F] bg-[#F2F2F2] dark:border-white/30 dark:bg-[#272727]'
                              : 'border-neutral-200 dark:border-white/10 bg-neutral-50/50 dark:bg-[#0F0F0F]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold text-[#0F0F0F] dark:text-white truncate">
                                  {cp.name}
                                </span>
                                {isCustomActive && (
                                  <span className="rounded-full bg-[#0F0F0F] dark:bg-[#CC0000] px-2 py-0.5 text-[10px] font-semibold text-white">
                                    Activo
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA] truncate mt-0.5">
                                {cp.model}
                              </p>
                              <p className="text-[10px] font-mono text-[#606060]/80 dark:text-[#717171] truncate">
                                {cp.baseUrl}
                              </p>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {!isCustomActive && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSaveProvidersConfig({ overrideCustomId: cp.id })
                                  }
                                  className="rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-2.5 py-1 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-100 dark:hover:bg-[#3F3F3F] cursor-pointer"
                                >
                                  Activar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditCustomForm(cp)}
                                className="rounded-lg p-1.5 text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:text-white dark:hover:bg-[#272727] cursor-pointer"
                                title="Editar proveedor"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomProvider(cp.id)}
                                className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-[#FF8983] dark:hover:bg-[#2A1517] cursor-pointer"
                                title="Eliminar proveedor"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                            Clave:{' '}
                            {cp.apiKeyStatus.configured ? (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                {cp.apiKeyStatus.masked}
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400">Sin clave</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] italic">
                    Aún no has agregado proveedores personalizados. Haz clic en “Agregar proveedor” para configurar uno.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: RESPALDO (Basado directamente en la referencia visual)         */}
      {/* ===================================================================== */}
      {subTab === 'backup' && (
        <div className="space-y-5 max-w-4xl">
          {backupFeedback && (
            <div
              className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
                backupFeedback.type === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-[#FF8983]/30 dark:bg-[#2A1517] dark:text-[#FF8983]'
              }`}
            >
              {backupFeedback.type === 'ok' ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{backupFeedback.text}</span>
            </div>
          )}

          {/* Card 1: Exportar e importar respaldo */}
          <section className="rounded-2xl border border-neutral-200/90 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden shadow-2xs">
            <div className="border-b border-neutral-200/80 dark:border-white/10 px-6 py-4">
              <h2 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                Exportar e importar respaldo
              </h2>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] leading-relaxed max-w-2xl">
                Descarga una copia completa en JSON con todos tus videos, transcripciones, borradores IA, favoritos, listas de reproducción, prompts, estructuras de guiones y configuración guardados en Supabase.
              </p>

              <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                Último respaldo registrado:{' '}
                <strong className="text-[#0F0F0F] dark:text-[#F1F1F1] font-semibold">
                  {formatBackupTimestamp(lastBackupAt)}
                </strong>
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  disabled={isExporting || isImporting}
                  className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isExporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>Exportar respaldo JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  disabled={isExporting || isImporting}
                  className="inline-flex items-center gap-2 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] px-4 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {isImporting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span>Importar respaldo JSON</span>
                </button>

                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportBackupFile}
                  className="hidden"
                />
              </div>
            </div>
          </section>

          {/* Card 2: Zona de limpieza */}
          <section className="rounded-2xl border border-neutral-200/90 dark:border-white/10 bg-white dark:bg-[#181818] overflow-hidden shadow-2xs">
            <div className="border-b border-neutral-200/80 dark:border-white/10 px-6 py-4">
              <h2 className="text-base font-bold text-[#C63B2F] dark:text-[#FF8983] font-heading">
                Zona de limpieza
              </h2>
            </div>

            <div className="p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] leading-relaxed max-w-xl">
                  Elimina todos los componentes, videos, transcripciones, listas, prompts, estructuras, guiones y registros guardados en Supabase.
                </p>

                {!confirmClearOpen && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearOpen(true)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#C63B2F] hover:bg-[#AD2F24] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                    <span>Borrar todo</span>
                  </button>
                )}
              </div>

              {confirmClearOpen && (
                <div className="rounded-xl border border-rose-200 dark:border-[#FF8983]/30 bg-rose-50 dark:bg-[#2A1517] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="h-4 w-4 text-[#C63B2F] dark:text-[#FF8983] shrink-0 mt-0.5" />
                    <div className="text-xs text-rose-900 dark:text-[#FF8983]">
                      <p className="font-bold">¿Confirmas el borrado definitivo en Supabase?</p>
                      <p className="mt-0.5 opacity-90">
                        Esta acción eliminará toda la información almacenada en tus tablas de Supabase. Si deseas conservar una copia, exporta primero un respaldo JSON.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmClearOpen(false)}
                      disabled={isClearingDb}
                      className="rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmClearAll}
                      disabled={isClearingDb}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#C63B2F] hover:bg-[#AD2F24] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      {isClearingDb && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>Sí, borrar todo</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: PREFERENCIAS                                                   */}
      {/* ===================================================================== */}
      {subTab === 'preferences' && (
        <div className="space-y-5 max-w-4xl">
          {/* Tema visual por dispositivo */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-6 space-y-6">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                  Tema de la interfaz por dispositivo
                </h2>
              </div>
              <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                Configura de forma independiente el tema para teléfonos/PWA y para escritorio. Se guarda en Supabase y en este navegador para aplicarse antes de pintar la pantalla.
              </p>
            </div>

            {/* Selector 1: Tema en Móvil / PWA */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <h3 className="text-xs font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Tema en Móvil / PWA
                  </h3>
                </div>
                <span className="rounded-md bg-[#F2F2F2] dark:bg-[#272727] px-2 py-0.5 text-[10px] font-medium text-[#606060] dark:text-[#AAAAAA] border border-black/[0.06] dark:border-white/10">
                  Por defecto: Claro (≤ 767px)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    id: 'light',
                    title: 'Modo Claro',
                    desc: 'Superficies blancas YouTube de alto contraste predeterminadas en móvil.',
                  },
                  {
                    id: 'dark',
                    title: 'Modo Oscuro',
                    desc: 'Paleta oscura cinematográfica opcional para sesiones nocturnas en móvil y PWA.',
                  },
                ].map((option) => {
                  const selected = mobileTheme === option.id;
                  return (
                    <button
                      key={`mobile-${option.id}`}
                      type="button"
                      onClick={() => onChangeMobileTheme(option.id)}
                      className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#0F0F0F] bg-[#F2F2F2] ring-2 ring-black/10 dark:border-white/30 dark:bg-[#272727] dark:ring-white/15'
                          : 'border-neutral-200 dark:border-white/10 hover:bg-neutral-50 dark:hover:bg-[#272727]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                          {option.title}
                        </span>
                        {selected && (
                          <CheckCircle2 className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-1">
                        {option.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="border-t border-neutral-100 dark:border-white/10" />

            {/* Selector 2: Tema en Escritorio (PC) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Monitor className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <h3 className="text-xs font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Tema en Escritorio (PC)
                  </h3>
                </div>
                <span className="rounded-md bg-[#F2F2F2] dark:bg-[#272727] px-2 py-0.5 text-[10px] font-medium text-[#606060] dark:text-[#AAAAAA] border border-black/[0.06] dark:border-white/10">
                  Por defecto: Claro (≥ 768px)
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  {
                    id: 'light',
                    title: 'Modo Claro',
                    desc: 'Superficies blancas editoriales predeterminadas en escritorio.',
                  },
                  {
                    id: 'dark',
                    title: 'Modo Oscuro',
                    desc: 'Paleta oscura con baja fatiga visual para sesiones en PC.',
                  },
                ].map((option) => {
                  const selected = desktopTheme === option.id;
                  return (
                    <button
                      key={`desktop-${option.id}`}
                      type="button"
                      onClick={() => onChangeDesktopTheme(option.id)}
                      className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-[#0F0F0F] bg-[#F2F2F2] ring-2 ring-black/10 dark:border-white/30 dark:bg-[#272727] dark:ring-white/15'
                          : 'border-neutral-200 dark:border-white/10 hover:bg-neutral-50 dark:hover:bg-[#272727]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                          {option.title}
                        </span>
                        {selected && (
                          <CheckCircle2 className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-1">
                        {option.desc}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Skin del reproductor en móvil */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                  Skin del reproductor en móvil
                </h2>
              </div>
              {isSavingMobileSkin && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#606060] dark:text-[#AAAAAA]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  <span>Guardando en Supabase...</span>
                </span>
              )}
            </div>

            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
              Elige la máscara visual que se aplicará automáticamente al reproducir un video desde teléfonos móviles. En escritorio se mantiene siempre el diseño original.
            </p>

            {mobileSkinFeedback && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-300 flex items-center gap-2">
                <Check className="h-3.5 w-3.5 shrink-0" />
                <span>{mobileSkinFeedback}</span>
              </div>
            )}

            {isLoadingMobileSkins ? (
              <div className="flex items-center gap-2 py-4 text-xs text-[#606060] dark:text-[#AAAAAA]">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Cargando skins disponibles desde Supabase...</span>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {mobileSkins.map((skin) => (
                  <button
                    key={skin.id}
                    type="button"
                    disabled={isSavingMobileSkin}
                    onClick={() => handleSelectMobileSkin(skin.id)}
                    className={`rounded-xl border p-4 text-left transition-all cursor-pointer flex flex-col justify-between gap-2.5 disabled:opacity-70 ${
                      skin.isActive
                        ? 'border-[#0F0F0F] bg-[#F2F2F2] ring-2 ring-black/10 dark:border-white/30 dark:bg-[#272727] dark:ring-white/15'
                        : 'border-neutral-200 dark:border-white/10 hover:bg-neutral-50 dark:hover:bg-[#272727]/60'
                    }`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                            {skin.name}
                          </span>
                          <span className="rounded-md bg-white dark:bg-[#181818] px-2 py-0.5 text-[10px] font-mono font-semibold text-[#606060] dark:text-[#AAAAAA] border border-neutral-200/70 dark:border-white/10">
                            {skin.badgeLabel}
                          </span>
                        </div>
                        {skin.isActive && (
                          <CheckCircle2 className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
                        )}
                      </div>
                      <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                        {skin.description}
                      </p>
                    </div>

                    <div className="pt-1 flex items-center justify-between text-[11px] font-semibold">
                      <span
                        className={
                          skin.isActive
                            ? 'text-[#0F0F0F] dark:text-[#F1F1F1]'
                            : 'text-[#606060] dark:text-[#717171]'
                        }
                      >
                        {skin.isActive ? 'Activa en móvil' : 'Activar esta skin'}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Aplicación Instalable (PWA) */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <img
                  src="/pwa-192x192.png"
                  alt="Icono de YT Content"
                  className="h-12 w-12 rounded-2xl shrink-0 shadow-xs"
                />
                <div className="space-y-0.5">
                  <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Aplicación Instalable (PWA) · YT Content
                  </h2>
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                    Lleva YT Content en la pantalla de inicio de tu celular o escritorio como aplicación independiente sin barra de navegador.
                  </p>
                </div>
              </div>

              <div className="shrink-0">
                <PWAInstallButton variant="settings" />
              </div>
            </div>
          </section>

          {/* APK Android (YT Content 2) */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#FF0000]/10 text-[#FF0000] shrink-0">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div className="space-y-0.5">
                  <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                    APK Android · YT Content 2
                  </h2>
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                    {isAndroidApk
                      ? 'Ventana flotante limpia (60%–100% en esquina superior derecha) y audio continuo en la Vista Original móvil.'
                      : 'Disponible al abrir la aplicación instalada desde el APK Android YT Content 2.'}
                  </p>
                </div>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold shrink-0 ${
                  isAndroidApk
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-neutral-100 text-[#606060] dark:bg-white/10 dark:text-[#AAAAAA]'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isAndroidApk ? 'bg-emerald-500' : 'bg-neutral-400'
                  }`}
                />
                {isAndroidApk ? 'Ejecutando en APK' : 'Modo Web / PWA'}
              </span>
            </div>

            {/* Preferencia persistente para Vista Original móvil al pulsar Home del teléfono */}
            <div className="flex items-center justify-between gap-4 rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/70 dark:bg-[#121212] p-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Ventana flotante al pulsar Home (Vista Original móvil)
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Al reproducir en la vista móvil por defecto y pulsar Home en el teléfono, abre la pantallita limpia arriba a la derecha (60%). Muévela con 1 dedo, estírala con 2 dedos hasta el ancho completo y tócala 1 vez para ver controles.
                </p>
                {mobileSkins.length > 0 &&
                  mobileSkins.find((s) => s.isActive)?.id !== 'default' && (
                    <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300 pt-0.5">
                      Nota: Tienes activa &ldquo;{mobileSkins.find((s) => s.isActive)?.name}&rdquo;. Selecciona &ldquo;Vista Original del Software&rdquo; arriba para usar la vista móvil por defecto.
                    </p>
                  )}
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={defaultMobileFloatingPip}
                aria-label="Activar ventana flotante al pulsar Home en vista móvil por defecto"
                onClick={() => setDefaultMobileFloatingPip(!defaultMobileFloatingPip)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  defaultMobileFloatingPip
                    ? 'bg-[#0F0F0F] dark:bg-[#CC0000]'
                    : 'bg-neutral-300 dark:bg-[#303030]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    defaultMobileFloatingPip ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Switch: Audio continuo con pantalla apagada (Vista Original móvil) */}
            <div className="flex items-center justify-between gap-4 rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/70 dark:bg-[#121212] p-4">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-1.5">
                  <Volume2 className="h-3.5 w-3.5 text-[#FF0000]" />
                  <span>Audio continuo con pantalla apagada (Vista Original móvil)</span>
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Mantiene reproduciendo solo el audio en segundo plano cuando apagas la pantalla con el botón de encendido, tanto desde el reproductor normal como desde la ventana flotante.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={defaultMobileScreenOffAudio}
                aria-label="Activar audio continuo con pantalla apagada en vista móvil por defecto"
                onClick={() => setDefaultMobileScreenOffAudio(!defaultMobileScreenOffAudio)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  defaultMobileScreenOffAudio
                    ? 'bg-[#0F0F0F] dark:bg-[#CC0000]'
                    : 'bg-neutral-300 dark:bg-[#303030]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    defaultMobileScreenOffAudio ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Switch: Batería Sin restricciones (Verificación global de Android) */}
            <div className="flex items-center justify-between gap-4 rounded-xl border border-neutral-200/80 dark:border-white/10 bg-neutral-50/70 dark:bg-[#121212] p-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-1.5">
                    <BatteryCharging className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>Batería: Sin restricciones (Segundo plano)</span>
                  </p>
                  {isAndroidApk && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        androidPerms?.batteryUnrestricted
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {androidPerms?.batteryUnrestricted ? 'Sin restricciones activo' : 'Pendiente'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Activa este interruptor para pedir a Android excluir YT Content 2 del ahorro de batería (<strong className="text-[#0F0F0F] dark:text-[#F1F1F1]">Sin restricciones</strong>) y evitar cortes tras apagar la pantalla.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={Boolean(isAndroidApk && androidPerms?.batteryUnrestricted)}
                aria-label="Activar batería sin restricciones en Android"
                onClick={() => {
                  if (!isAndroidApk) {
                    setAndroidApkMessage('Disponible al abrir la app desde el APK Android YT Content 2.');
                    setTimeout(() => setAndroidApkMessage(null), 4000);
                    return;
                  }
                  if (androidPerms?.batteryUnrestricted) {
                    void openNativeBatterySettings();
                  } else {
                    void requestNativeBatteryUnrestricted().then(() => {
                      setTimeout(() => void refreshAndroidPermissions(), 700);
                    });
                  }
                }}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  isAndroidApk && androidPerms?.batteryUnrestricted
                    ? 'bg-[#0F0F0F] dark:bg-[#CC0000]'
                    : 'bg-neutral-300 dark:bg-[#303030]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    isAndroidApk && androidPerms?.batteryUnrestricted
                      ? 'translate-x-6'
                      : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Verificación global de segundo plano y pantalla apagada */}
            <div className="rounded-xl border border-neutral-200/80 dark:border-white/10 bg-white dark:bg-[#141414] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                    Verificación global · Audio con pantalla apagada
                  </p>
                </div>
                <span className="text-[11px] font-medium text-[#606060] dark:text-[#AAAAAA]">
                  {isAndroidApk
                    ? 'Estado en tiempo real del dispositivo'
                    : 'Vista previa de requisitos del APK'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 dark:bg-[#1C1C1C] px-3 py-2">
                  <span className="text-[#0F0F0F] dark:text-[#E5E5E5] font-medium">
                    1. Audio con pantalla apagada
                  </span>
                  <span
                    className={`font-semibold ${
                      defaultMobileScreenOffAudio
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {defaultMobileScreenOffAudio ? 'Activado' : 'Desactivado'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 dark:bg-[#1C1C1C] px-3 py-2">
                  <span className="text-[#0F0F0F] dark:text-[#E5E5E5] font-medium">
                    2. Vista móvil por defecto
                  </span>
                  <span
                    className={`font-semibold ${
                      mobileSkins.length === 0 ||
                      mobileSkins.find((s) => s.isActive)?.id === 'default'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {mobileSkins.length === 0 ||
                    mobileSkins.find((s) => s.isActive)?.id === 'default'
                      ? 'Vista Original'
                      : 'Usando Skin'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 dark:bg-[#1C1C1C] px-3 py-2">
                  <span className="text-[#0F0F0F] dark:text-[#E5E5E5] font-medium">
                    3. Batería Sin restricciones
                  </span>
                  <span
                    className={`font-semibold ${
                      isAndroidApk && androidPerms?.batteryUnrestricted
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {!isAndroidApk
                      ? 'Requiere APK'
                      : androidPerms?.batteryUnrestricted
                      ? 'Sin restricciones'
                      : 'Pendiente'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 rounded-lg bg-neutral-50 dark:bg-[#1C1C1C] px-3 py-2">
                  <span className="text-[#0F0F0F] dark:text-[#E5E5E5] font-medium">
                    4. Notificaciones y Flotante
                  </span>
                  <span
                    className={`font-semibold ${
                      isAndroidApk &&
                      androidPerms?.notificationsGranted &&
                      androidPerms?.overlayGranted
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {!isAndroidApk
                      ? 'Requiere APK'
                      : androidPerms?.notificationsGranted && androidPerms?.overlayGranted
                      ? 'Listo'
                      : 'Revisar permisos'}
                  </span>
                </div>
              </div>
            </div>

            {isAndroidApk ? (
              <div className="divide-y divide-neutral-100 dark:divide-white/10 pt-1">
                <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      Mostrar sobre otras apps (Ventana flotante)
                    </p>
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                      Permiso obligatorio de Android para que la ventana flotante aparezca sobre otras apps al pulsar Home (60% arriba a la derecha, movible y redimensionable hasta el ancho).
                    </p>
                  </div>
                  {androidPerms?.overlayGranted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Permitido
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void requestNativeOverlayPermission()}
                      className="rounded-full bg-[#FF0000] hover:bg-[#D90000] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer shrink-0"
                    >
                      Activar permiso
                    </button>
                  )}
                </div>

                <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      Notificaciones multimedia y pantalla apagada
                    </p>
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                      Mantiene vivo el reproductor en segundo plano con controles en pantalla bloqueada.
                    </p>
                  </div>
                  {androidPerms?.notificationsGranted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 shrink-0">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Permitido
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        void requestNativeNotificationPermission().then(() =>
                          refreshAndroidPermissions()
                        );
                      }}
                      className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] px-3.5 py-1.5 text-xs font-semibold text-white dark:text-[#0F0F0F] transition-colors cursor-pointer shrink-0"
                    >
                      Permitir notificaciones
                    </button>
                  )}
                </div>

                <div className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                      Ajustes del sistema (Batería) y prueba flotante
                    </p>
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                      Si el sistema no aplica &ldquo;Sin restricciones&rdquo; automático, abre Información de app &gt; Batería &gt; Sin restricciones.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void openNativeBatterySettings()}
                      className="rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border dark:border-white/10 dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3.5 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                    >
                      Ajustar batería manual
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void openNativeFloatingWindow().then((res) => {
                          if (res.started) {
                            setAndroidApkMessage('Ventana flotante iniciada.');
                          } else if (res.reason === 'overlay_permission_required') {
                            setAndroidApkMessage('Primero activa el permiso "Mostrar sobre otras apps".');
                          } else {
                            setAndroidApkMessage('Reproduce primero un video en el visor para probar la ventana flotante.');
                          }
                          setTimeout(() => setAndroidApkMessage(null), 4000);
                        });
                      }}
                      className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] px-3.5 py-1.5 text-xs font-semibold text-white dark:text-[#0F0F0F] transition-colors cursor-pointer"
                    >
                      Probar flotante
                    </button>
                  </div>
                </div>

                {androidApkMessage && (
                  <p className="pt-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                    {androidApkMessage}
                  </p>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-[#F9F9F9] dark:bg-[#121212] p-3.5 text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed space-y-1.5">
                <p>
                  Cuando instales el APK <strong className="text-[#0F0F0F] dark:text-white">YT Content 2</strong> en tu celular (generado desde GitHub Actions), aquí podrás activar con un toque el permiso de ventana flotante libre, notificaciones en segundo plano y batería en modo <strong className="text-[#0F0F0F] dark:text-white">Sin restricciones</strong>.
                </p>
                {androidApkMessage && (
                  <p className="text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1]">
                    {androidApkMessage}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Barra lateral y comportamiento */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                Navegación y flujo de trabajo
              </h2>
            </div>

            <div className="divide-y divide-neutral-100 dark:divide-white/10">
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-1.5">
                    <PanelLeftClose className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
                    <span>Barra lateral izquierda retraída</span>
                  </p>
                  <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                    Reduce la barra de navegación a solo iconos para ampliar el espacio central de lectura y edición.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onToggleSidebarCollapse}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                    isSidebarCollapsed
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                      : 'bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border dark:border-white/10 dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  {isSidebarCollapsed ? 'Retraída' : 'Expandida'}
                </button>
              </div>

              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA]" />
                    <span>Análisis automático al cargar video</span>
                  </p>
                  <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                    Extrae metadatos, transcripción y prepara la ficha de descarga automáticamente al abrir un video.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleAutoAnalyze(!autoAnalyze)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                    autoAnalyze
                      ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                      : 'bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:border dark:border-white/10 dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                  }`}
                >
                  {autoAnalyze ? 'Activado' : 'Desactivado'}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: REGISTRO DE ERRORES                                            */}
      {/* ===================================================================== */}
      {subTab === 'errors' && (
        <div className="space-y-4 max-w-5xl">
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>Registro de errores del software</span>
                </h2>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] mt-0.5">
                  Cada fallo de API, análisis o ejecución JS se registra automáticamente en Supabase con su número secuencial, código y origen.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyErrorReport}
                  disabled={errorLogs.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] disabled:opacity-40 cursor-pointer"
                >
                  {copiedErrors ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedErrors ? 'Copiado' : 'Copiar reporte'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportErrorLogs}
                  disabled={errorLogs.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] disabled:opacity-40 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exportar JSON</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearErrorLogs}
                  disabled={errorLogs.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-[#FF8983]/30 bg-rose-50/70 dark:bg-[#2A1517] px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-[#FF8983] hover:bg-rose-100 dark:hover:bg-[#3A1B1E] disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Limpiar registro</span>
                </button>
              </div>
            </div>

            {errorLogs.length > 0 && (
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={errorSearch}
                  onChange={(e) => setErrorSearch(e.target.value)}
                  placeholder="Buscar por # número, código (HTTP-500), módulo o mensaje..."
                  className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] pl-9 pr-3.5 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                />
              </div>
            )}

            {filteredErrors.length === 0 ? (
              <div className="rounded-xl border border-dashed border-neutral-200 dark:border-white/10 bg-neutral-50/50 dark:bg-[#0F0F0F] py-10 px-4 text-center space-y-2">
                <CheckCircle2 className="h-7 w-7 text-emerald-600 dark:text-emerald-400 mx-auto" />
                <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  {errorLogs.length === 0
                    ? 'No hay errores registrados hasta el momento.'
                    : 'Ningún error coincide con tu búsqueda.'}
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Cualquier error futuro en APIs o ejecución aparecerá aquí con su código y detalles técnicos.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredErrors.map((item) => {
                  const keyId = item.id ?? item.errorNumber;
                  const isExpanded = Boolean(expandedErrorIds[keyId]);
                  return (
                    <div
                      key={keyId}
                      className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/40 dark:bg-[#0F0F0F] p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-md bg-neutral-900 dark:bg-[#272727] px-2 py-0.5 text-[11px] font-mono font-bold text-white">
                            #{String(item.errorNumber).padStart(3, '0')}
                          </span>
                          <span className="rounded-md bg-rose-100 dark:bg-[#2A1517] border border-rose-200 dark:border-[#FF8983]/30 px-2 py-0.5 text-[11px] font-mono font-semibold text-rose-800 dark:text-[#FF8983]">
                            {item.errorCode}
                          </span>
                          <span className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                            {item.source}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                            {formatErrorDate(item.timestamp)}
                          </span>
                          {item.details && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedErrorIds((prev) => ({
                                  ...prev,
                                  [keyId]: !prev[keyId],
                                }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:underline cursor-pointer"
                            >
                              <span>{isExpanded ? 'Ocultar' : 'Detalles'}</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed break-words">
                        {item.message}
                      </p>

                      {isExpanded && item.details && (
                        <pre className="rounded-lg border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-3 text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA] overflow-x-auto whitespace-pre-wrap break-all">
                          {item.details}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 5: MIGRACIÓN SUPABASE (Esquema SQL actualizado)                   */}
      {/* ===================================================================== */}
      {subTab === 'migration' && (
        <div className="space-y-4 max-w-5xl">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-2 dark:border-emerald-900/40 dark:bg-emerald-950/20">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 font-heading">
              <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Esquema SQL completo de Supabase (17 tablas + Relaciones FK)</span>
            </div>
            <p className="text-xs text-emerald-900/80 dark:text-[#F1F1F1] leading-relaxed">
              Incluye todas las tablas migradas desde IndexedDB y localStorage: <code className="font-mono font-semibold">videos</code>, <code className="font-mono font-semibold">watch_history</code>, <code className="font-mono font-semibold">transcripts</code>, <code className="font-mono font-semibold">comments</code>, <code className="font-mono font-semibold">generated_content</code>, <code className="font-mono font-semibold">operations</code>, <code className="font-mono font-semibold">favorite_channels</code>, <code className="font-mono font-semibold">playlists</code>, <code className="font-mono font-semibold">prompt_library</code>, <code className="font-mono font-semibold">prompt_outputs</code>, <code className="font-mono font-semibold">script_structures</code>, <code className="font-mono font-semibold">script_workspace_docs</code>, <code className="font-mono font-semibold">error_logs</code>, <code className="font-mono font-semibold">app_settings</code>, <code className="font-mono font-semibold">pau_video_states</code>, <code className="font-mono font-semibold">mobile_player_skins</code> y <code className="font-mono font-semibold">home_topic_menus</code>.
            </p>
          </div>

          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono font-semibold text-[#606060] dark:text-[#AAAAAA]">
                <Database className="h-4 w-4 text-[#0F0F0F] dark:text-emerald-400" />
                <span>supabase_schema.sql</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
                    setCopiedSql(true);
                    setTimeout(() => setCopiedSql(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] cursor-pointer"
                >
                  {copiedSql ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedSql ? 'Copiado al portapapeles' : 'Copiar SQL DDL'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([SUPABASE_SCHEMA_SQL], {
                      type: 'application/sql;charset=utf-8',
                    });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'supabase_schema.sql';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar .sql</span>
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-[#FAFAFA] dark:bg-[#0F0F0F] p-4 max-h-[480px] overflow-y-auto">
              <pre className="font-mono text-[11px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed">
                {SUPABASE_SCHEMA_SQL}
              </pre>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
