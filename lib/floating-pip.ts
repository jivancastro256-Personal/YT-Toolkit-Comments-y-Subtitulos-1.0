'use client';

export const PIP_EDGE_MARGIN = 10;
export const PIP_BOTTOM_MARGIN = 16;
export const PIP_MIN_WIDTH_RATIO = 0.55;

export interface FloatingPipRect {
  x: number;
  y: number;
  width: number;
}

export function getDefaultPipRect(vw: number, vh: number): FloatingPipRect {
  const safeVw = Math.max(280, vw);
  const safeVh = Math.max(360, vh);
  const minW = Math.round(safeVw * PIP_MIN_WIDTH_RATIO);
  const maxW = Math.max(minW, safeVw - PIP_EDGE_MARGIN * 2);
  const width = Math.min(maxW, minW);
  const height = Math.round((width * 9) / 16);
  return {
    x: Math.max(PIP_EDGE_MARGIN, safeVw - width - PIP_EDGE_MARGIN),
    y: Math.max(PIP_EDGE_MARGIN, safeVh - height - PIP_BOTTOM_MARGIN),
    width,
  };
}

export function clampPipRect(
  x: number,
  y: number,
  width: number,
  vw: number,
  vh: number
): FloatingPipRect {
  const safeVw = Math.max(280, vw);
  const safeVh = Math.max(360, vh);
  const minW = Math.round(safeVw * PIP_MIN_WIDTH_RATIO);
  const maxW = Math.max(minW, safeVw - PIP_EDGE_MARGIN * 2);
  const clampedW = Math.max(minW, Math.min(maxW, Math.round(width)));
  const clampedH = Math.round((clampedW * 9) / 16);
  const maxX = Math.max(PIP_EDGE_MARGIN, safeVw - clampedW - PIP_EDGE_MARGIN);
  const maxY = Math.max(PIP_EDGE_MARGIN, safeVh - clampedH - PIP_EDGE_MARGIN);
  return {
    x: Math.max(PIP_EDGE_MARGIN, Math.min(maxX, Math.round(x))),
    y: Math.max(PIP_EDGE_MARGIN, Math.min(maxY, Math.round(y))),
    width: clampedW,
  };
}

/**
 * Escudo temporal en fase de captura para bloquear cualquier clic sintético/fantasma
 * tras arrastrar, tocar o cerrar el mini reproductor flotante.
 */
export function installGhostClickShield(clientX?: number, clientY?: number) {
  if (typeof window === 'undefined') return;
  const hasCoords = typeof clientX === 'number' && typeof clientY === 'number';
  const expiresAt = Date.now() + 450;
  const eventTypes = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'] as const;

  const cleanup = () => {
    for (const type of eventTypes) {
      window.removeEventListener(type, handleCapture, true);
    }
  };

  const handleCapture = (ev: Event) => {
    if (Date.now() > expiresAt) {
      cleanup();
      return;
    }
    const pointerEv = ev as MouseEvent;
    if (
      hasCoords &&
      typeof pointerEv.clientX === 'number' &&
      typeof pointerEv.clientY === 'number' &&
      Math.hypot(pointerEv.clientX - clientX!, pointerEv.clientY - clientY!) > 48
    ) {
      return;
    }
    ev.preventDefault();
    ev.stopPropagation();
    if (typeof ev.stopImmediatePropagation === 'function') {
      ev.stopImmediatePropagation();
    }
  };

  for (const type of eventTypes) {
    window.addEventListener(type, handleCapture, { capture: true, passive: false });
  }
  window.setTimeout(cleanup, 460);
}
