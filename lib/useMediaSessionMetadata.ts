'use client';

import { useEffect, useRef } from 'react';
import { YTPlayerInstance } from '@/lib/youtube-iframe-api';

export interface MediaSessionMetadataParams {
  videoId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl?: string;
  isPlaying?: boolean;
  ytPlayerRef?: React.MutableRefObject<YTPlayerInstance | null>;
  onNextTrack?: () => void;
  onPrevTrack?: () => void;
  enabled?: boolean;
}

/**
 * Hook ligero de MediaSession únicamente para informar título, canal y carátula
 * del video actual a la notificación multimedia del sistema (sin elementos <audio> paralelos).
 */
export function useMediaSessionMetadata({
  videoId,
  title,
  channelTitle,
  thumbnailUrl,
  isPlaying = true,
  ytPlayerRef,
  onNextTrack,
  onPrevTrack,
  enabled = true,
}: MediaSessionMetadataParams): void {
  const ytPlayerLatestRef = useRef(ytPlayerRef);
  ytPlayerLatestRef.current = ytPlayerRef;

  const onNextTrackRef = useRef(onNextTrack);
  onNextTrackRef.current = onNextTrack;

  const onPrevTrackRef = useRef(onPrevTrack);
  onPrevTrackRef.current = onPrevTrack;

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const fallbackThumb = videoId
      ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      : '';
    const artSrc = thumbnailUrl || fallbackThumb;

    try {
      if (typeof window !== 'undefined' && 'MediaMetadata' in window) {
        const artwork: MediaImage[] = artSrc
          ? [
              { src: artSrc, sizes: '96x96', type: 'image/jpeg' },
              { src: artSrc, sizes: '128x128', type: 'image/jpeg' },
              { src: artSrc, sizes: '192x192', type: 'image/jpeg' },
              { src: artSrc, sizes: '256x256', type: 'image/jpeg' },
              { src: artSrc, sizes: '384x384', type: 'image/jpeg' },
              { src: artSrc, sizes: '512x512', type: 'image/jpeg' },
            ]
          : [];

        navigator.mediaSession.metadata = new window.MediaMetadata({
          title: title || 'Reproduciendo video',
          artist: channelTitle || 'YouTube',
          album: 'YouTube',
          artwork,
        });
      }
    } catch {
      // Ignorar si el navegador/WebView restringe MediaMetadata
    }
  }, [enabled, videoId, title, channelTitle, thumbnailUrl]);

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore
    }
  }, [enabled, isPlaying]);

  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const setHandler = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Algunos WebViews no soportan todas las acciones
      }
    };

    setHandler('play', () => {
      ytPlayerLatestRef.current?.current?.playVideo?.();
    });
    setHandler('pause', () => {
      ytPlayerLatestRef.current?.current?.pauseVideo?.();
    });
    setHandler('previoustrack', () => {
      onPrevTrackRef.current?.();
    });
    setHandler('nexttrack', () => {
      onNextTrackRef.current?.();
    });

    return () => {
      setHandler('play', null);
      setHandler('pause', null);
      setHandler('previoustrack', null);
      setHandler('nexttrack', null);
      try {
        navigator.mediaSession.playbackState = 'none';
      } catch {
        // ignore
      }
    };
  }, [enabled]);
}
