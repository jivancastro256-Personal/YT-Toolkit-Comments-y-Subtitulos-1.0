'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  GripHorizontal,
  Maximize2,
  PictureInPicture2,
  Play,
  Pause,
  X,
  Loader2,
} from 'lucide-react';
import { useMobileMiniPlayer } from './MobileMiniPlayerContext';

export function MobileFloatingMiniPlayer() {
  const ctx = useMobileMiniPlayer();
  const minimizedPayload = ctx?.minimizedPayload || null;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isBuffering, setIsBuffering] = useState(true);
  const [streamFailed, setStreamFailed] = useState(false);

  // Posición arrastrable libremente por toda la pantalla
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const dragStateRef = useRef<{
    dragging: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  }>({
    dragging: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  // Reset state cleanly on video change
  const currentVideoId = minimizedPayload?.video.id || '';
  const [prevVideoId, setPrevVideoId] = useState(currentVideoId);
  if (currentVideoId !== prevVideoId) {
    setPrevVideoId(currentVideoId);
    setIsPlaying(true);
    setIsBuffering(Boolean(currentVideoId));
    setStreamFailed(false);
  }

  // Configurar MediaSession para control en pantalla bloqueada y reproducción continua con pantalla apagada
  useEffect(() => {
    if (!minimizedPayload || typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
      return;
    }

    const { video } = minimizedPayload;
    const thumb =
      video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: video.title,
        artist: video.channelTitle || 'YT Content',
        album: 'YT Content',
        artwork: [
          { src: thumb, sizes: '480x360', type: 'image/jpeg' },
          { src: `https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`, sizes: '1280x720', type: 'image/jpeg' },
        ],
      });

      navigator.mediaSession.setActionHandler('play', () => {
        void videoRef.current?.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        videoRef.current?.pause();
      });
      navigator.mediaSession.setActionHandler('seekbackward', (details) => {
        if (videoRef.current) {
          videoRef.current.currentTime = Math.max(
            0,
            videoRef.current.currentTime - (details.seekOffset || 10)
          );
        }
      });
      navigator.mediaSession.setActionHandler('seekforward', (details) => {
        if (videoRef.current) {
          videoRef.current.currentTime = Math.min(
            videoRef.current.duration || Infinity,
            videoRef.current.currentTime + (details.seekOffset || 10)
          );
        }
      });
      navigator.mediaSession.setActionHandler('enterpictureinpicture' as MediaSessionAction, () => {
        if (videoRef.current && typeof videoRef.current.requestPictureInPicture === 'function') {
          void videoRef.current.requestPictureInPicture().catch(() => {});
        }
      });
    } catch {
      // Algunos navegadores restringen handlers específicos de MediaSession
    }
  }, [minimizedPayload]);

  // Posición inicial abajo a la derecha con ancho de 3/4 de pantalla
  useEffect(() => {
    if (!minimizedPayload || typeof window === 'undefined') return;
    if (position) return;
    const w = Math.min(window.innerWidth * 0.75, 340);
    const h = Math.round((w * 9) / 16) + 34;
    const initX = Math.max(8, window.innerWidth - w - 12);
    const initY = Math.max(8, window.innerHeight - h - 20);
    const timer = setTimeout(() => {
      setPosition({ x: initX, y: initY });
    }, 0);
    return () => clearTimeout(timer);
  }, [minimizedPayload, position]);

  if (!minimizedPayload || !ctx) return null;

  const { video, startTime } = minimizedPayload;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.dragging || !containerRef.current) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    const rect = containerRef.current.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    const nextX = Math.min(maxX, Math.max(8, dragStateRef.current.originX + dx));
    const nextY = Math.min(maxY, Math.max(8, dragStateRef.current.originY + dy));
    setPosition({ x: nextX, y: nextY });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStateRef.current.dragging) {
      dragStateRef.current.dragging = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleOpenSystemPiP = async () => {
    const el = videoRef.current as (HTMLVideoElement & {
      webkitSetPresentationMode?: (mode: string) => void;
    }) | null;
    if (!el) return;
    try {
      if (typeof el.requestPictureInPicture === 'function') {
        await el.requestPictureInPicture();
      } else if (typeof el.webkitSetPresentationMode === 'function') {
        el.webkitSetPresentationMode('picture-in-picture');
      }
    } catch {
      // Silencioso si el navegador no soporta PiP externo en este dispositivo
    }
  };

  const togglePlayPause = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
    } else {
      el.pause();
    }
  };

  return (
    <div
      ref={containerRef}
      style={
        position
          ? { left: `${position.x}px`, top: `${position.y}px` }
          : { right: '12px', bottom: '20px' }
      }
      className="fixed z-50 w-[75vw] max-w-[340px] rounded-2xl overflow-hidden bg-[#121212] border border-red-600/40 shadow-2xl shadow-black/70 select-none"
    >
      {/* Barra superior arrastrable (negro con detalles rojos de la skin) */}
      <div
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="flex items-center justify-between gap-1.5 bg-[#181818] px-2.5 py-1.5 border-b border-white/10 touch-none cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <GripHorizontal className="h-3.5 w-3.5 text-red-500 shrink-0" />
          <span className="text-[11px] font-semibold text-white truncate">
            {video.title}
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={togglePlayPause}
            aria-label={isPlaying ? 'Pausar' : 'Reproducir'}
            className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/10 hover:bg-red-600 text-white transition-colors cursor-pointer"
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={() => void handleOpenSystemPiP()}
            title="Ventana flotante del sistema (PiP)"
            aria-label="Ventana flotante del sistema"
            className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/10 hover:bg-red-600 text-white transition-colors cursor-pointer"
          >
            <PictureInPicture2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={ctx.expandMinimizedVideo}
            title="Expandir reproductor"
            aria-label="Expandir reproductor"
            className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/10 hover:bg-red-600 text-white transition-colors cursor-pointer"
          >
            <Maximize2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={ctx.clearMinimized}
            title="Cerrar mini-reproductor"
            aria-label="Cerrar mini-reproductor"
            className="flex h-6 w-6 items-center justify-center rounded-lg bg-white/10 hover:bg-red-600 text-white transition-colors cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Área de video 16:9 con soporte de reproducción en segundo plano y auto-PiP */}
      <div className="relative aspect-video w-full bg-black">
        {!streamFailed ? (
          <video
            ref={videoRef}
            src={`/api/youtube/stream?videoId=${encodeURIComponent(video.id)}`}
            poster={video.thumbnailUrl || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
            controls
            playsInline
            autoPlay
            autoPictureInPicture
            onLoadedMetadata={(e) => {
              if (startTime > 0 && Number.isFinite(startTime)) {
                e.currentTarget.currentTime = startTime;
              }
            }}
            onCanPlay={() => setIsBuffering(false)}
            onWaiting={() => setIsBuffering(true)}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
            }}
            onPause={() => setIsPlaying(false)}
            onError={() => {
              setIsBuffering(false);
              setStreamFailed(true);
            }}
            className="h-full w-full bg-black object-contain"
          />
        ) : (
          <iframe
            src={`https://www.youtube.com/embed/${video.id}?autoplay=1&playsinline=1&rel=0${
              startTime > 0 ? `&start=${Math.floor(startTime)}` : ''
            }`}
            title={video.title}
            className="h-full w-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        )}

        {isBuffering && !streamFailed && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
            <Loader2 className="h-6 w-6 animate-spin text-red-500" />
          </div>
        )}
      </div>
    </div>
  );
}
