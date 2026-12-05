'use client';

import { useState, useEffect } from 'react';
import { getContentRepository } from './repository';
import { MobilePlayerSkinRecord } from './types';

export const MOBILE_SKIN_CHANGED_EVENT = 'yt_mobile_skin_changed';

export function emitMobileSkinChanged(skinId: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(MOBILE_SKIN_CHANGED_EVENT, { detail: { skinId } }));
}

export function useMobilePlayerSkin() {
  const [activeSkin, setActiveSkin] = useState<MobilePlayerSkinRecord | null>(null);
  const [activeSkinId, setActiveSkinId] = useState<string>('default');
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(false);
  const [isLandscape, setIsLandscape] = useState<boolean>(false);
  const [isSkinLoaded, setIsSkinLoaded] = useState<boolean>(false);

  // Detectar viewport móvil (< 768px) y orientación horizontal
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const updateViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const mobileByWidth = w < 768;
      // En celular girado horizontalmente, el ancho puede subir a ~850px pero la altura es <= 520px y w > h
      const mobileLandscape = w > h && h <= 540 && ('ontouchstart' in window || navigator.maxTouchPoints > 0 || w < 960);
      setIsMobileViewport(mobileByWidth || mobileLandscape);
      setIsLandscape(w > h && (mobileByWidth || mobileLandscape));
    };

    updateViewport();
    window.addEventListener('resize', updateViewport);
    window.addEventListener('orientationchange', updateViewport);
    return () => {
      window.removeEventListener('resize', updateViewport);
      window.removeEventListener('orientationchange', updateViewport);
    };
  }, []);

  // Cargar skin activa desde Supabase (mobile_player_skins) y escuchar cambios en tiempo real
  useEffect(() => {
    let mounted = true;
    const repo = getContentRepository();

    const loadActive = async () => {
      try {
        const skin = await repo.getActiveMobilePlayerSkin();
        if (!mounted) return;
        if (skin) {
          setActiveSkin(skin);
          setActiveSkinId(skin.id);
        }
      } catch {
        // Fallback silencioso a 'default'
      } finally {
        if (mounted) setIsSkinLoaded(true);
      }
    };

    void loadActive();

    const handleSkinChange = () => {
      void loadActive();
    };

    window.addEventListener(MOBILE_SKIN_CHANGED_EVENT, handleSkinChange);
    return () => {
      mounted = false;
      window.removeEventListener(MOBILE_SKIN_CHANGED_EVENT, handleSkinChange);
    };
  }, []);

  return {
    activeSkin,
    activeSkinId,
    isMobileViewport,
    isLandscape,
    isSkinLoaded,
    isYoutubeMobileSkinActive: isMobileViewport && activeSkinId === 'youtube_mobile',
    isReproductorMobileSkinActive: isMobileViewport && activeSkinId === 'skin_reproductor',
    isSpotifyMobileSkinActive: isMobileViewport && activeSkinId === 'skin_spotify',
  };
}
