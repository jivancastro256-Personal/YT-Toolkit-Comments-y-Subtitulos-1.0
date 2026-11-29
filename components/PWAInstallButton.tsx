'use client';

import React, { useState } from 'react';
import {
  Download,
  Smartphone,
  Share,
  PlusSquare,
  X,
  CheckCircle2,
} from 'lucide-react';
import { usePWAInstall } from '@/lib/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'navbar' | 'sidebar' | 'settings';
  compact?: boolean;
}

export function PWAInstallButton({
  variant = 'navbar',
  compact = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [showManualGuide, setShowManualGuide] = useState(false);

  const iosModal = showIOSGuide ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={() => setShowIOSGuide(false)}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#212121] border border-neutral-200 dark:border-white/10 p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/apple-touch-icon.png"
              alt="YT Content"
              className="h-11 w-11 rounded-xl border border-neutral-200 dark:border-white/10 shrink-0"
            />
            <div>
              <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                Instalar YT Content en iPhone / iPad
              </h3>
              <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                Acceso directo en pantalla de inicio (Safari)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowIOSGuide(false)}
            className="rounded-lg p-1 text-[#606060] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] cursor-pointer"
            aria-label="Cerrar guía"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ol className="space-y-2.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]">
          <li className="flex items-start gap-2.5 rounded-xl bg-neutral-50 dark:bg-[#272727] p-3">
            <Share className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0 mt-0.5" />
            <span>
              1. Toca el botón <strong>Compartir</strong> en la barra inferior o superior de Safari.
            </span>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl bg-neutral-50 dark:bg-[#272727] p-3">
            <PlusSquare className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0 mt-0.5" />
            <span>
              2. Desliza hacia abajo y elige <strong>Agregar a inicio</strong>.
            </span>
          </li>
        </ol>

        <button
          type="button"
          onClick={() => setShowIOSGuide(false)}
          className="w-full rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
        >
          Entendido
        </button>
      </div>
    </div>
  ) : null;

  const manualModal = showManualGuide ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={() => setShowManualGuide(false)}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#212121] border border-neutral-200 dark:border-white/10 p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="YT Content"
              className="h-11 w-11 rounded-xl shrink-0"
            />
            <div>
              <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                Instalar YT Content en tu dispositivo
              </h3>
              <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                Chrome, Brave, Edge o Samsung Internet
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowManualGuide(false)}
            className="rounded-lg p-1 text-[#606060] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] cursor-pointer"
            aria-label="Cerrar guía"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
          <p>
            • <strong>En Android (Chrome / Brave):</strong> abre el menú <strong>⋮</strong> del navegador y pulsa <strong>&ldquo;Instalar aplicación&rdquo;</strong> o <strong>&ldquo;Agregar a la pantalla principal&rdquo;</strong>.
          </p>
          <p>
            • <strong>En PC (Chrome / Edge):</strong> haz clic en el icono de instalar ubicado en el extremo derecho de la barra de direcciones.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowManualGuide(false)}
          className="w-full rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] py-2.5 text-xs font-semibold text-white transition-colors cursor-pointer"
        >
          Cerrar
        </button>
      </div>
    </div>
  ) : null;

  // En variantes de barra superior/lateral se oculta automáticamente si ya está instalada en modo standalone
  if (isInstalled && variant !== 'settings') {
    return null;
  }

  if (variant === 'settings') {
    if (isInstalled) {
      return (
        <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>YT Content ya está instalada como App</span>
        </div>
      );
    }

    if (isInstallable) {
      return (
        <>
          <button
            type="button"
            onClick={() => void install()}
            className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Instalar YT Content ahora</span>
          </button>
          {iosModal}
          {manualModal}
        </>
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={() => (isIOS ? setShowIOSGuide(true) : setShowManualGuide(true))}
          className="inline-flex items-center gap-2 rounded-full border border-neutral-200 dark:border-white/10 bg-[#F2F2F2] dark:bg-[#272727] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] px-4 py-2.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
        >
          <Smartphone className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <span>{isIOS ? 'Cómo instalar en iPhone / iPad' : 'Cómo instalar en celular o PC'}</span>
        </button>
        {iosModal}
        {manualModal}
      </>
    );
  }

  if (variant === 'navbar') {
    if (isInstallable) {
      return (
        <>
          <button
            type="button"
            onClick={() => void install()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3 py-1.5 text-[11px] font-bold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer shrink-0"
            title="Instalar YT Content como aplicación"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Instalar</span>
          </button>
          {iosModal}
          {manualModal}
        </>
      );
    }

    if (isIOS) {
      return (
        <>
          <button
            type="button"
            onClick={() => setShowIOSGuide(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-black/[0.08] dark:border-white/10 bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3 py-1.5 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] cursor-pointer shrink-0"
            title="Instalar YT Content en iPhone / iPad"
          >
            <Download className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
            <span>Instalar</span>
          </button>
          {iosModal}
          {manualModal}
        </>
      );
    }

    return null;
  }

  // variant === 'sidebar'
  if (isInstallable) {
    return (
      <>
        <button
          type="button"
          onClick={() => void install()}
          title="Instalar YT Content"
          className={`w-full flex items-center justify-center rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer ${
            compact ? 'px-2' : 'gap-2 px-3'
          }`}
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          {!compact && <span>Instalar App</span>}
        </button>
        {iosModal}
        {manualModal}
      </>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Instalar YT Content en iOS"
          className={`w-full flex items-center justify-center rounded-full border border-black/[0.08] dark:border-white/10 bg-[#F2F2F2] dark:bg-[#272727] py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#E5E5E5] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer ${
            compact ? 'px-2' : 'gap-2 px-3'
          }`}
        >
          <Smartphone className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0" />
          {!compact && <span>Instalar en iOS</span>}
        </button>
        {iosModal}
        {manualModal}
      </>
    );
  }

  return null;
}
