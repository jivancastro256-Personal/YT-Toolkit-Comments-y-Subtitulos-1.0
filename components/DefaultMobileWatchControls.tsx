'use client';

import React, { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  Home,
  Maximize2,
  Menu,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import {
  FloatingPipRect,
  PIP_EDGE_MARGIN,
  PIP_MIN_WIDTH_RATIO,
  clampPipRect,
  getDefaultPipRect,
  installGhostClickShield,
} from '@/lib/floating-pip';

interface DefaultMobilePipOverlayProps {
  pipRect: FloatingPipRect | null;
  onPipRectChange: React.Dispatch<React.SetStateAction<FloatingPipRect | null>>;
  isPlaying: boolean;
  onTogglePlayPause: () => void;
  onPrevTrack: () => void;
  onNextTrack: () => void;
  onMaximize: () => void;
  onClose: () => void;
}

export function DefaultMobilePipOverlay({
  pipRect,
  onPipRectChange,
  isPlaying,
  onTogglePlayPause,
  onPrevTrack,
  onNextTrack,
  onMaximize,
  onClose,
}: DefaultMobilePipOverlayProps) {
  const pipRectRef = useRef<FloatingPipRect | null>(pipRect);
  pipRectRef.current = pipRect;

  const [showPipControls, setShowPipControls] = useState(false);
  const [pipControlsTick, setPipControlsTick] = useState(0);
  const pipControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pipSingleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPipTapUpAtRef = useRef(0);
  const lastCompactPipWidthRef = useRef<number | null>(null);
  const lastPipTouchAtRef = useRef(0);
  const pendingMouseMaximizeRef = useRef(false);

  const pipGestureRef = useRef<{
    mode: 'none' | 'drag' | 'pinch';
    hasMoved: boolean;
    wasMultiTouch: boolean;
    startTouchX: number;
    startTouchY: number;
    startRect: FloatingPipRect;
    initialDistance: number;
    anchorRatioX: number;
    anchorRatioY: number;
  }>({
    mode: 'none',
    hasMoved: false,
    wasMultiTouch: false,
    startTouchX: 0,
    startTouchY: 0,
    startRect: { x: 12, y: 12, width: 240 },
    initialDistance: 100,
    anchorRatioX: 0.5,
    anchorRatioY: 0.5,
  });

  // Auto-ocultar controles del mini reproductor tras 2 segundos sin interacción
  useEffect(() => {
    if (pipControlsTimerRef.current) {
      clearTimeout(pipControlsTimerRef.current);
      pipControlsTimerRef.current = null;
    }
    if (!showPipControls) return;
    pipControlsTimerRef.current = setTimeout(() => {
      setShowPipControls(false);
    }, 2000);
    return () => {
      if (pipControlsTimerRef.current) {
        clearTimeout(pipControlsTimerRef.current);
        pipControlsTimerRef.current = null;
      }
    };
  }, [showPipControls, pipControlsTick]);

  useEffect(() => {
    return () => {
      if (pipControlsTimerRef.current) {
        clearTimeout(pipControlsTimerRef.current);
      }
      if (pipSingleTapTimerRef.current) {
        clearTimeout(pipSingleTapTimerRef.current);
      }
    };
  }, []);

  const togglePipDoubleTapWidth = () => {
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const current = pipRectRef.current || getDefaultPipRect(vw, vh);
    const minW = Math.round(Math.max(280, vw) * PIP_MIN_WIDTH_RATIO);
    const maxW = Math.max(minW, Math.max(280, vw) - PIP_EDGE_MARGIN * 2);
    const isAlreadyMax = current.width >= maxW - 8;

    setShowPipControls(false);
    if (!isAlreadyMax) {
      lastCompactPipWidthRef.current = current.width;
      onPipRectChange(clampPipRect(PIP_EDGE_MARGIN, current.y, maxW, vw, vh));
    } else {
      const targetW =
        lastCompactPipWidthRef.current &&
        lastCompactPipWidthRef.current >= minW &&
        lastCompactPipWidthRef.current < maxW - 10
          ? lastCompactPipWidthRef.current
          : minW;
      const targetX = Math.max(PIP_EDGE_MARGIN, vw - targetW - PIP_EDGE_MARGIN);
      onPipRectChange(clampPipRect(targetX, current.y, targetW, vw, vh));
    }
  };

  const handlePipCleanTap = () => {
    const now = Date.now();
    if (now - lastPipTapUpAtRef.current <= 235) {
      lastPipTapUpAtRef.current = 0;
      if (pipSingleTapTimerRef.current) {
        clearTimeout(pipSingleTapTimerRef.current);
        pipSingleTapTimerRef.current = null;
      }
      togglePipDoubleTapWidth();
      return;
    }

    lastPipTapUpAtRef.current = now;
    if (pipSingleTapTimerRef.current) {
      clearTimeout(pipSingleTapTimerRef.current);
      pipSingleTapTimerRef.current = null;
    }
    pipSingleTapTimerRef.current = setTimeout(() => {
      pipSingleTapTimerRef.current = null;
      setShowPipControls((prev) => {
        const next = !prev;
        if (next) {
          setPipControlsTick((t) => t + 1);
        }
        return next;
      });
    }, 235);
  };

  const handlePipTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    lastPipTouchAtRef.current = Date.now();
    if (typeof window === 'undefined') return;
    const currentRect =
      pipRectRef.current || getDefaultPipRect(window.innerWidth, window.innerHeight);

    if (e.touches.length >= 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;
      const currH = Math.round((currentRect.width * 9) / 16);

      if (pipSingleTapTimerRef.current) {
        clearTimeout(pipSingleTapTimerRef.current);
        pipSingleTapTimerRef.current = null;
      }
      setShowPipControls(false);

      pipGestureRef.current = {
        mode: 'pinch',
        hasMoved: true,
        wasMultiTouch: true,
        startTouchX: midX,
        startTouchY: midY,
        startRect: currentRect,
        initialDistance: Math.max(12, dist),
        anchorRatioX: Math.max(
          0,
          Math.min(1, (midX - currentRect.x) / Math.max(1, currentRect.width))
        ),
        anchorRatioY: Math.max(0, Math.min(1, (midY - currentRect.y) / Math.max(1, currH))),
      };
    } else if (e.touches.length === 1) {
      const t = e.touches[0];
      pipGestureRef.current = {
        mode: 'drag',
        hasMoved: false,
        wasMultiTouch: false,
        startTouchX: t.clientX,
        startTouchY: t.clientY,
        startRect: currentRect,
        initialDistance: 100,
        anchorRatioX: 0.5,
        anchorRatioY: 0.5,
      };
    }
  };

  const handlePipTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    lastPipTouchAtRef.current = Date.now();
    if (typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const st = pipGestureRef.current;

    if (e.touches.length >= 2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const dist = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
      const midX = (t1.clientX + t2.clientX) / 2;
      const midY = (t1.clientY + t2.clientY) / 2;

      if (st.mode !== 'pinch') {
        const currentRect = pipRectRef.current || st.startRect;
        const currH = Math.round((currentRect.width * 9) / 16);
        st.mode = 'pinch';
        st.hasMoved = true;
        st.wasMultiTouch = true;
        st.startRect = currentRect;
        st.initialDistance = Math.max(12, dist);
        st.anchorRatioX = Math.max(
          0,
          Math.min(1, (midX - currentRect.x) / Math.max(1, currentRect.width))
        );
        st.anchorRatioY = Math.max(0, Math.min(1, (midY - currentRect.y) / Math.max(1, currH)));
        setShowPipControls(false);
        return;
      }

      const scale = dist / Math.max(18, st.initialDistance);
      const targetWidth = st.startRect.width * scale;
      const minW = Math.round(Math.max(280, vw) * PIP_MIN_WIDTH_RATIO);
      const maxW = Math.max(minW, Math.max(280, vw) - PIP_EDGE_MARGIN * 2);
      const clampedW = Math.max(minW, Math.min(maxW, targetWidth));
      const clampedH = (clampedW * 9) / 16;

      const targetX =
        clampedW >= maxW - 2 ? PIP_EDGE_MARGIN : midX - st.anchorRatioX * clampedW;
      const targetY = midY - st.anchorRatioY * clampedH;
      onPipRectChange(clampPipRect(targetX, targetY, clampedW, vw, vh));
      return;
    }

    if (e.touches.length === 1 && st.mode === 'drag') {
      const t = e.touches[0];
      const dx = t.clientX - st.startTouchX;
      const dy = t.clientY - st.startTouchY;
      if (!st.hasMoved && Math.hypot(dx, dy) > 6) {
        st.hasMoved = true;
        if (pipSingleTapTimerRef.current) {
          clearTimeout(pipSingleTapTimerRef.current);
          pipSingleTapTimerRef.current = null;
        }
        setShowPipControls(false);
      }
      if (st.hasMoved) {
        onPipRectChange(
          clampPipRect(
            st.startRect.x + dx,
            st.startRect.y + dy,
            st.startRect.width,
            vw,
            vh
          )
        );
      }
    }
  };

  const handlePipTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    lastPipTouchAtRef.current = Date.now();
    if (typeof window === 'undefined') return;
    const st = pipGestureRef.current;

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const currentRect =
        pipRectRef.current || getDefaultPipRect(window.innerWidth, window.innerHeight);
      st.mode = 'drag';
      st.startTouchX = t.clientX;
      st.startTouchY = t.clientY;
      st.startRect = currentRect;
      st.wasMultiTouch = true;
      st.hasMoved = true;
      return;
    }

    if (e.touches.length === 0) {
      const changed = e.changedTouches[0];
      installGhostClickShield(changed?.clientX, changed?.clientY);
      const isCleanTap = st.mode === 'drag' && !st.hasMoved && !st.wasMultiTouch;
      st.mode = 'none';
      if (isCleanTap) {
        handlePipCleanTap();
      }
    }
  };

  const handlePipMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (Date.now() - lastPipTouchAtRef.current < 500) return;
    if (typeof window === 'undefined') return;
    pendingMouseMaximizeRef.current = false;
    const currentRect =
      pipRectRef.current || getDefaultPipRect(window.innerWidth, window.innerHeight);
    pipGestureRef.current = {
      mode: 'drag',
      hasMoved: false,
      wasMultiTouch: false,
      startTouchX: e.clientX,
      startTouchY: e.clientY,
      startRect: currentRect,
      initialDistance: 100,
      anchorRatioX: 0.5,
      anchorRatioY: 0.5,
    };
  };

  const handlePipMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (Date.now() - lastPipTouchAtRef.current < 500) return;
    if (typeof window === 'undefined') return;
    const st = pipGestureRef.current;
    if (st.mode !== 'drag') return;
    const dx = e.clientX - st.startTouchX;
    const dy = e.clientY - st.startTouchY;
    if (!st.hasMoved && Math.hypot(dx, dy) > 5) {
      st.hasMoved = true;
      setShowPipControls(false);
    }
    if (st.hasMoved) {
      onPipRectChange(
        clampPipRect(
          st.startRect.x + dx,
          st.startRect.y + dy,
          st.startRect.width,
          window.innerWidth,
          window.innerHeight
        )
      );
    }
  };

  const handlePipMouseUp = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (Date.now() - lastPipTouchAtRef.current < 500) return;
    const st = pipGestureRef.current;
    if (st.mode !== 'drag') return;
    const isCleanTap = !st.hasMoved && !st.wasMultiTouch;
    st.mode = 'none';
    pendingMouseMaximizeRef.current = isCleanTap;
  };

  const handlePipClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (Date.now() - lastPipTouchAtRef.current < 500) {
      pendingMouseMaximizeRef.current = false;
      return;
    }
    const isCleanTap = pendingMouseMaximizeRef.current;
    pendingMouseMaximizeRef.current = false;
    if (isCleanTap) {
      handlePipCleanTap();
    }
  };

  return (
    <>
      <div
        onTouchStart={handlePipTouchStart}
        onTouchMove={handlePipTouchMove}
        onTouchEnd={handlePipTouchEnd}
        onTouchCancel={handlePipTouchEnd}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onMouseDown={handlePipMouseDown}
        onMouseMove={handlePipMouseMove}
        onMouseUp={handlePipMouseUp}
        onClick={handlePipClick}
        onMouseLeave={() => {
          if (pipGestureRef.current.mode === 'drag') {
            pipGestureRef.current.mode = 'none';
            pendingMouseMaximizeRef.current = false;
          }
        }}
        aria-label="Reproductor flotante: toca para controles, doble toque para ancho completo, arrastra para mover o pellizca para cambiar tamaño"
        className="absolute inset-0 z-10 pointer-events-auto touch-none select-none cursor-grab active:cursor-grabbing"
      />

      <div
        className={`absolute inset-0 z-20 flex flex-col justify-between p-1.5 pointer-events-none transition-opacity duration-200 bg-black/40 ${
          showPipControls ? 'opacity-100' : 'opacity-0'
        }`}
      >
        {/* Arriba derecha: Maximizar y Cerrar */}
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              lastPipTouchAtRef.current = Date.now();
            }}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => {
              e.stopPropagation();
              e.preventDefault();
              lastPipTouchAtRef.current = Date.now();
              const t = e.changedTouches[0];
              installGhostClickShield(t?.clientX, t?.clientY);
              setShowPipControls(false);
              onMaximize();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (Date.now() - lastPipTouchAtRef.current < 500) return;
              setShowPipControls(false);
              onMaximize();
            }}
            aria-label="Maximizar reproductor"
            title="Maximizar"
            className={`${
              showPipControls ? 'pointer-events-auto' : 'pointer-events-none'
            } flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15 active:scale-90 transition-transform cursor-pointer`}
          >
            <Maximize2 className="h-[18px] w-[18px] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
          </button>

          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              lastPipTouchAtRef.current = Date.now();
            }}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => {
              e.stopPropagation();
              e.preventDefault();
              lastPipTouchAtRef.current = Date.now();
              const t = e.changedTouches[0];
              installGhostClickShield(t?.clientX, t?.clientY);
              onClose();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (Date.now() - lastPipTouchAtRef.current < 500) return;
              onClose();
            }}
            aria-label="Cerrar reproductor"
            title="Cerrar"
            className={`${
              showPipControls ? 'pointer-events-auto' : 'pointer-events-none'
            } flex h-8 w-8 items-center justify-center rounded-full text-white hover:bg-white/15 active:scale-90 transition-transform cursor-pointer`}
          >
            <X className="h-5 w-5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
          </button>
        </div>

        {/* Abajo centro: Anterior, Play/Pausa, Siguiente */}
        <div className="flex items-center justify-center gap-4 pb-0.5">
          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              lastPipTouchAtRef.current = Date.now();
            }}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => {
              e.stopPropagation();
              e.preventDefault();
              lastPipTouchAtRef.current = Date.now();
              const t = e.changedTouches[0];
              installGhostClickShield(t?.clientX, t?.clientY);
              setPipControlsTick((tick) => tick + 1);
              onPrevTrack();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (Date.now() - lastPipTouchAtRef.current < 500) return;
              setPipControlsTick((tick) => tick + 1);
              onPrevTrack();
            }}
            aria-label="Video anterior o reiniciar"
            title="Anterior"
            className={`${
              showPipControls ? 'pointer-events-auto' : 'pointer-events-none'
            } flex h-8 w-9 items-center justify-center rounded-full text-white hover:bg-white/15 active:scale-90 transition-transform cursor-pointer`}
          >
            <SkipBack className="h-4 w-4 fill-current drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
          </button>

          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              lastPipTouchAtRef.current = Date.now();
            }}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => {
              e.stopPropagation();
              e.preventDefault();
              lastPipTouchAtRef.current = Date.now();
              const t = e.changedTouches[0];
              installGhostClickShield(t?.clientX, t?.clientY);
              setPipControlsTick((tick) => tick + 1);
              onTogglePlayPause();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (Date.now() - lastPipTouchAtRef.current < 500) return;
              setPipControlsTick((tick) => tick + 1);
              onTogglePlayPause();
            }}
            aria-label={isPlaying ? 'Pausar video' : 'Reproducir video'}
            title={isPlaying ? 'Pausar' : 'Reproducir'}
            className={`${
              showPipControls ? 'pointer-events-auto' : 'pointer-events-none'
            } flex h-9 w-9 items-center justify-center rounded-full text-white hover:bg-white/15 active:scale-90 transition-transform cursor-pointer`}
          >
            {isPlaying ? (
              <Pause className="h-5 w-5 fill-current drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
            )}
          </button>

          <button
            type="button"
            onTouchStart={(e) => {
              e.stopPropagation();
              lastPipTouchAtRef.current = Date.now();
            }}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => {
              e.stopPropagation();
              e.preventDefault();
              lastPipTouchAtRef.current = Date.now();
              const t = e.changedTouches[0];
              installGhostClickShield(t?.clientX, t?.clientY);
              setPipControlsTick((tick) => tick + 1);
              onNextTrack();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (Date.now() - lastPipTouchAtRef.current < 500) return;
              setPipControlsTick((tick) => tick + 1);
              onNextTrack();
            }}
            aria-label="Siguiente video"
            title="Siguiente"
            className={`${
              showPipControls ? 'pointer-events-auto' : 'pointer-events-none'
            } flex h-8 w-9 items-center justify-center rounded-full text-white hover:bg-white/15 active:scale-90 transition-transform cursor-pointer`}
          >
            <SkipForward className="h-4 w-4 fill-current drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]" />
          </button>
        </div>
      </div>
    </>
  );
}

interface DefaultMobileBottomFabsProps {
  onGoHome: () => void;
  onBackToResults: () => void;
  onNavigateToSearch: (searchTerm?: string) => void;
}

export function DefaultMobileBottomFabs({
  onGoHome,
  onBackToResults,
  onNavigateToSearch,
}: DefaultMobileBottomFabsProps) {
  const [isFabOpen, setIsFabOpen] = useState(false);
  const [isQuickSearchOpen, setIsQuickSearchOpen] = useState(false);
  const [quickSearchText, setQuickSearchText] = useState('');
  const quickSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isQuickSearchOpen) return;
    const timer = setTimeout(() => {
      quickSearchInputRef.current?.focus();
    }, 40);
    return () => clearTimeout(timer);
  }, [isQuickSearchOpen]);

  return (
    <>
      {/* Botón flotante inferior izquierdo: Casita (va a Inicio minimizando el reproductor a PiP) */}
      <div className="fixed bottom-5 left-5 z-[45]">
        <button
          type="button"
          onClick={() => {
            setIsFabOpen(false);
            onGoHome();
          }}
          aria-label="Ir al inicio"
          title="Ir al inicio"
          className="flex h-12 w-12 items-center justify-center rounded-full border shadow-2xl transition-all cursor-pointer bg-white/95 hover:bg-neutral-100 text-[#0F0F0F] border-black/15 dark:bg-[#212121]/90 dark:hover:bg-[#2F2F2F] dark:text-white dark:border-white/20 backdrop-blur-md"
        >
          <Home className="h-5 w-5" />
        </button>
      </div>

      {/* Botón flotante inferior derecho: Hamburguesa con Atrás y Lupita de búsqueda */}
      <div className="fixed bottom-5 right-5 z-[45]">
        {isFabOpen && (
          <div
            onClick={() => setIsFabOpen(false)}
            className="fixed inset-0 bg-black/50 dark:bg-black/65 backdrop-blur-xs -z-10"
          />
        )}

        <div className="relative flex items-center justify-center">
          {isFabOpen && (
            <button
              type="button"
              onClick={() => {
                setIsFabOpen(false);
                onBackToResults();
              }}
              aria-label="Volver atrás"
              className="absolute bottom-16 right-0 flex items-center gap-2 group cursor-pointer animate-in fade-in slide-in-from-bottom-2 duration-150"
            >
              <span className="rounded-full bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#212121] dark:border-white/15 px-2.5 py-1 text-[11px] font-semibold dark:text-white shadow-md whitespace-nowrap">
                Atrás
              </span>
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white hover:bg-neutral-100 border border-black/15 text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:border-white/20 dark:text-white shadow-xl">
                <ArrowLeft className="h-5 w-5" />
              </span>
            </button>
          )}

          {isFabOpen && (
            <button
              type="button"
              onClick={() => {
                flushSync(() => {
                  setIsFabOpen(false);
                  setIsQuickSearchOpen(true);
                });
                quickSearchInputRef.current?.focus();
              }}
              aria-label="Abrir buscador rápido"
              className="absolute right-16 bottom-0.5 flex flex-col items-center gap-1 cursor-pointer animate-in fade-in slide-in-from-right-2 duration-150"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] border border-white/20 text-white shadow-xl">
                <Search className="h-5 w-5" />
              </span>
              <span className="rounded-full bg-white border border-black/10 text-[#0F0F0F] dark:bg-[#212121] dark:border-white/15 px-2 py-0.5 text-[10px] font-semibold dark:text-white shadow-md whitespace-nowrap">
                Buscar
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsFabOpen((prev) => !prev)}
            aria-label={isFabOpen ? 'Cerrar menú flotante' : 'Abrir menú rápido'}
            className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-2xl transition-all cursor-pointer ${
              isFabOpen
                ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:border-[#F1F1F1]'
                : 'bg-white/95 hover:bg-neutral-100 text-[#0F0F0F] border-black/15 dark:bg-[#212121]/90 dark:hover:bg-[#2F2F2F] dark:text-white dark:border-white/20 backdrop-blur-md'
            }`}
          >
            {isFabOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {/* Popup de búsqueda rápida desde el botón hamburguesa */}
      {isQuickSearchOpen && (
        <div
          onClick={() => setIsQuickSearchOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/80 backdrop-blur-md px-5 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#212121] border border-black/10 dark:border-white/15 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]">
                  <Search className="h-4 w-4" />
                </span>
                <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                  Buscar en YouTube
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsQuickSearchOpen(false)}
                aria-label="Cerrar buscador rápido"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#606060] hover:text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] dark:hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const term = quickSearchText.trim();
                if (!term) return;
                setIsQuickSearchOpen(false);
                if (typeof document !== 'undefined') {
                  const doc = document as Document & { webkitFullscreenElement?: Element | null };
                  if (doc.fullscreenElement && typeof doc.exitFullscreen === 'function') {
                    void doc.exitFullscreen().catch(() => {});
                  }
                }
                onNavigateToSearch(term);
              }}
              className="space-y-3"
            >
              <div className="relative">
                <input
                  ref={quickSearchInputRef}
                  type="search"
                  enterKeyHint="search"
                  autoFocus
                  value={quickSearchText}
                  onChange={(e) => setQuickSearchText(e.target.value)}
                  placeholder="Escribe un tema, título o canal..."
                  className="w-full rounded-xl bg-[#F8F8F8] border border-black/15 px-3.5 py-3 pr-9 text-sm text-[#0F0F0F] placeholder-[#606060] dark:bg-[#121212] dark:border-[#303030] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:border-[#0F0F0F] dark:focus:border-[#1C62B9] focus:outline-none"
                />
                {quickSearchText && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSearchText('');
                      quickSearchInputRef.current?.focus();
                    }}
                    aria-label="Limpiar texto"
                    className="absolute inset-y-0 right-2.5 flex items-center text-[#606060] hover:text-[#0F0F0F] dark:text-[#9999A1] dark:hover:text-white cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={!quickSearchText.trim()}
                aria-label="Buscar ahora"
                className="w-full flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] disabled:opacity-40 py-2.5 px-4 text-sm font-semibold text-white shadow-lg transition-colors cursor-pointer"
              >
                <span>Buscar</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
