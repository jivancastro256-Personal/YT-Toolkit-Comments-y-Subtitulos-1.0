'use client';

import { useSyncExternalStore, useCallback, useEffect } from 'react';
import { getContentRepository } from './repository';

const settingsCache = new Map<string, unknown>();
const listeners = new Set<() => void>();
let hydrationStarted = false;
let hydrationPromise: Promise<void> | null = null;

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
    if (!settingsCache.has(key)) return defaultValue;
    const raw = settingsCache.get(key);
    if (typeof raw === 'string') return raw;
    if (raw === null || raw === undefined) return defaultValue;
    return String(raw);
  };

  const getServerSnapshot = () => defaultValue;

  const value = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const setValue = useCallback(
    (newVal: string) => {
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
