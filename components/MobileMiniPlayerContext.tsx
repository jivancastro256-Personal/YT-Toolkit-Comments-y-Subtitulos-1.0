'use client';

import React, { createContext, useContext, useState, useCallback } from 'react';
import { YouTubeSearchResultItem } from '@/lib/types';

export interface MinimizedVideoPayload {
  video: YouTubeSearchResultItem;
  startTime: number;
}

interface MobileMiniPlayerContextValue {
  minimizedPayload: MinimizedVideoPayload | null;
  minimizeVideo: (payload: MinimizedVideoPayload) => void;
  clearMinimized: () => void;
  registerExpandHandler: (fn: (video: YouTubeSearchResultItem) => void) => () => void;
  expandMinimizedVideo: () => void;
}

const MobileMiniPlayerContext = createContext<MobileMiniPlayerContextValue | null>(null);

export function MobileMiniPlayerProvider({ children }: { children: React.ReactNode }) {
  const [minimizedPayload, setMinimizedPayload] = useState<MinimizedVideoPayload | null>(null);
  const [expandHandler, setExpandHandler] = useState<
    ((video: YouTubeSearchResultItem) => void) | null
  >(null);

  const minimizeVideo = useCallback((payload: MinimizedVideoPayload) => {
    setMinimizedPayload(payload);
  }, []);

  const clearMinimized = useCallback(() => {
    setMinimizedPayload(null);
  }, []);

  const registerExpandHandler = useCallback(
    (fn: (video: YouTubeSearchResultItem) => void) => {
      setExpandHandler(() => fn);
      return () => {
        setExpandHandler((prev) => (prev === fn ? null : prev));
      };
    },
    []
  );

  const expandMinimizedVideo = useCallback(() => {
    if (!minimizedPayload) return;
    const target = minimizedPayload.video;
    setMinimizedPayload(null);
    if (expandHandler) {
      expandHandler(target);
    }
  }, [minimizedPayload, expandHandler]);

  return (
    <MobileMiniPlayerContext.Provider
      value={{
        minimizedPayload,
        minimizeVideo,
        clearMinimized,
        registerExpandHandler,
        expandMinimizedVideo,
      }}
    >
      {children}
    </MobileMiniPlayerContext.Provider>
  );
}

export function useMobileMiniPlayer() {
  return useContext(MobileMiniPlayerContext);
}
