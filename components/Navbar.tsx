'use client';

import React from 'react';
import { Menu, Youtube } from 'lucide-react';
import { TabType } from './Sidebar';
import { PWAInstallButton } from './PWAInstallButton';

interface NavbarProps {
  activeTab?: TabType;
  onOpenMobileMenu?: () => void;
  onGoHome?: () => void;
  onOpenSettings?: () => void;
  storageUsageFormatted?: string;
  theme?: string;
  onToggleTheme?: () => void;
  hasActiveVideo?: boolean;
  onResetDashboard?: () => void;
}

/**
 * Barra superior simplificada:
 * En pantallas de escritorio (md y superior), esta barra se oculta completamente (md:hidden)
 * para evitar redundancia con la barra lateral izquierda y maximizar el espacio útil.
 * En móviles se mantiene como barra compacta para desplegar el drawer de navegación.
 */
export function Navbar({ onOpenMobileMenu, onGoHome }: NavbarProps) {
  return (
    <header className="md:hidden sticky top-0 z-20 w-full border-b border-neutral-200/80 bg-white/90 backdrop-blur-md dark:border-slate-800/80 dark:bg-slate-950/85 transition-colors">
      <div className="flex h-14 items-center justify-between px-4">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="flex items-center justify-center h-9 w-9 rounded-xl border border-neutral-200 text-[#5B5B66] hover:text-[#121111] hover:bg-neutral-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Abrir menú lateral"
          >
            <Menu className="h-5 w-5" />
          </button>
        )}

        <button
          type="button"
          onClick={onGoHome}
          title="Ir a la página principal"
          aria-label="Ir a la página principal"
          className="group flex items-center gap-2 rounded-xl px-2 py-1 hover:bg-neutral-100/80 dark:hover:bg-slate-900/80 active:scale-[0.98] transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2848F0]/50 dark:focus-visible:ring-rose-500/50"
        >
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2848F0] dark:bg-rose-600 text-white shadow-2xs transition-transform group-hover:scale-[1.04]">
            <Youtube className="h-4 w-4 fill-current" />
          </div>
          <span className="text-xs font-bold text-[#121111] dark:text-white font-heading group-hover:text-[#2848F0] dark:group-hover:text-rose-400 transition-colors">
            YouTube Content Toolkit
          </span>
        </button>

        <div className="min-w-9 flex items-center justify-end">
          <PWAInstallButton variant="navbar" />
        </div>
      </div>
    </header>
  );
}
