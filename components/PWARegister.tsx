'use client';

import { useEffect } from 'react';
import { installGlobalAudioUnlock } from '@/lib/useBackgroundAudioBridge';

export function PWARegister() {
  useEffect(() => {
    installGlobalAudioUnlock();
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;

    const registerSw = async () => {
      try {
        await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      } catch {
        // Registro silencioso en caso de restricción del navegador o entorno embebido
      }
    };

    if (document.readyState === 'complete') {
      void registerSw();
    } else {
      window.addEventListener('load', registerSw, { once: true });
      return () => window.removeEventListener('load', registerSw);
    }
  }, []);

  return null;
}
