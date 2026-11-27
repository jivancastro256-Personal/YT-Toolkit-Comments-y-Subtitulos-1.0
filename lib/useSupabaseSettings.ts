'use client';

import { useSyncExternalStore, useCallback, useEffect } from 'react';
import { getContentRepository } from './repository';

const settingsCache = new Map<string, unknown>();
const listeners = new Set<() => void>();
let hydrationStarted = false;
let hydrationPromise: Promise<void> | null = null;

const THEME_LOCAL_STORAGE_KEYS = new Set(['yt_theme_mobile', 'yt_theme_desktop']);

function readThemeFromLocalStorage(key: string): string | null {
  if (typeof window === 'undefined' || !THEME_LOCAL_STORAGE_KEYS.has(key)) return null;
  try {
    const val = window.localStorage.getItem(key);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function writeThemeToLocalStorage(key: string, val: string): void {
  if (typeof window === 'undefined' || !THEME_LOCAL_STORAGE_KEYS.has(key)) return;
  if (val !== 'light' && val !== 'dark') return;
  try {
    window.localStorage.setItem(key, val);
  } catch {
    // Ignorar errores de almacenamiento (modo privado / cuota)
  }
}

function notifyListeners() {
  for (const listener of listeners) {
    listener();
  }
}

export async function refreshSupabaseSettingsCache(): Promise<Record<string, unknown>> {
  try {
    const all = await getContentRepository().getAllSettings();
    settingsCache.clear();
    for (const [k, v] of Object.entries(all)) {
      settingsCache.set(k, v);
      if (THEME_LOCAL_STORAGE_KEYS.has(k) && typeof v === 'string') {
        writeThemeToLocalStorage(k, v);
      }
    }
    for (const themeKey of THEME_LOCAL_STORAGE_KEYS) {
      if (!settingsCache.has(themeKey)) {
        const localVal = readThemeFromLocalStorage(themeKey);
        if (localVal) {
          settingsCache.set(themeKey, localVal);
        }
      }
    }
    notifyListeners();
    return all;
  } catch {
    return {};
  }
}

function ensureHydrated() {
  if (typeof window === 'undefined' || hydrationStarted) return;
  hydrationStarted = true;
  hydrationPromise = refreshSupabaseSettingsCache().then(() => undefined);
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export async function waitForSettingsHydration(): Promise<void> {
  ensureHydrated();
  if (hydrationPromise) {
    await hydrationPromise;
  }
}

/**
 * Hook reactivo conectado a la tabla `app_settings` en Supabase.
 */
export function useSupabaseSettingString(
  key: string,
  defaultValue: string
): [string, (val: string) => void] {
  useEffect(() => {
    ensureHydrated();
  }, []);

  const getSnapshot = () => {
    if (!settingsCache.has(key)) {
      const localTheme = readThemeFromLocalStorage(key);
      if (localTheme) return localTheme;
      return defaultValue;
    }
    const raw = settingsCache.get(key);
    if (typeof raw === 'string') return raw;
    if (raw === null || raw === undefined) {
      const localTheme = readThemeFromLocalStorage(key);
      if (localTheme) return localTheme;
      return defaultValue;
    }
    return String(raw);
  };

  const getServerSnapshot = () => defaultValue;

  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setValue = useCallback(
    (newVal: string) => {
      writeThemeToLocalStorage(key, newVal);
      settingsCache.set(key, newVal);
      notifyListeners();
      void getContentRepository().setSetting(key, newVal);
    },
    [key]
  );

  return [value, setValue];
}

export function useSupabaseSettingBoolean(
  key: string,
  defaultValue: boolean
): [boolean, (val: boolean) => void] {
  useEffect(() => {
    ensureHydrated();
  }, []);

  const getSnapshot = () => {
    if (!settingsCache.has(key)) return defaultValue;
    const raw = settingsCache.get(key);
    if (typeof raw === 'boolean') return raw;
    if (typeof raw === 'string') return raw === 'true';
    return defaultValue;
  };

  const getServerSnapshot = () => defaultValue;

  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setValue = useCallback(
    (newVal: boolean) => {
      settingsCache.set(key, newVal);
      notifyListeners();
      void getContentRepository().setSetting(key, newVal);
    },
    [key]
  );

  return [value, setValue];
}
