'use client';

import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  Youtube,
  Search,
  X,
  Plus,
  Bell,
  Download,
  BrainCircuit,
  ListMusic,
  Sparkles,
} from 'lucide-react';
import { TabType } from './Sidebar';
import { PWAInstallButton } from './PWAInstallButton';

interface NavbarProps {
  activeTab?: TabType;
  onOpenMobileMenu?: () => void;
  onToggleSidebarCollapse?: () => void;
  onGoHome?: () => void;
  onSubmitSearch?: (query: string) => void;
  onNavigateTab?: (tab: TabType) => void;
  onOpenSettings?: () => void;
  storageUsageFormatted?: string;
  theme?: string;
  onToggleTheme?: () => void;
  hasActiveVideo?: boolean;
  onResetDashboard?: () => void;
}

export function Navbar({
  onOpenMobileMenu,
  onToggleSidebarCollapse,
  onGoHome,
  onSubmitSearch,
  onNavigateTab,
  onOpenSettings,
}: NavbarProps) {
  const [searchInput, setSearchInput] = useState('');
  const [isActionMenuOpen, setIsActionMenuOpen] = useState(false);
  const [isMobileSearchExpanded, setIsMobileSearchExpanded] = useState(false);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (actionMenuRef.current && !actionMenuRef.current.contains(event.target as Node)) {
        setIsActionMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleHamburgerClick = () => {
    if (typeof window !== 'undefined' && window.matchMedia('(min-width: 768px)').matches) {
      onToggleSidebarCollapse?.();
    } else {
      onOpenMobileMenu?.();
    }
  };

  const handleSearchFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = searchInput.trim();
    if (!clean) {
      onNavigateTab?.('search');
      return;
    }
    onSubmitSearch?.(clean);
    setIsMobileSearchExpanded(false);
  };

  return (
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md border-b border-black/[0.08] dark:bg-slate-950/95 dark:border-slate-800/80 transition-colors">
      <div className="flex h-14 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-4">
        {/* Izquierda: Menú hamburguesa + Logo YouTube Content Kit */}
        {!isMobileSearchExpanded && (
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={handleHamburgerClick}
              className="flex items-center justify-center h-10 w-10 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:bg-[#E5E5E5] dark:text-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Colapsar o expandir menú lateral"
              title="Menú"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={onGoHome}
              title="Ir a Inicio · YouTube Content Kit"
              aria-label="Ir a Inicio"
              className="group flex items-center gap-2 rounded-xl px-1.5 py-1 hover:bg-[#F2F2F2]/70 dark:hover:bg-slate-900/80 active:scale-[0.98] transition-all cursor-pointer"
            >
              <div className="flex h-7 w-9 items-center justify-center rounded-lg bg-[#FF0000] text-white shadow-2xs transition-transform group-hover:scale-[1.04]">
                <Youtube className="h-4.5 w-4.5 fill-current" />
              </div>
              <div className="flex items-baseline gap-1">
                <span className="text-[15px] sm:text-[17px] font-bold tracking-tight text-[#0F0F0F] dark:text-white font-heading leading-none">
                  YouTube Content Kit
                </span>
              </div>
            </button>
          </div>
        )}

        {/* Centro: Barra de búsqueda estilo YouTube */}
        <form
          onSubmit={handleSearchFormSubmit}
          className={`${
            isMobileSearchExpanded
              ? 'flex flex-1 items-center gap-2'
              : 'hidden md:flex flex-1 max-w-[580px] mx-auto items-center'
          }`}
        >
          {isMobileSearchExpanded && (
            <button
              type="button"
              onClick={() => setIsMobileSearchExpanded(false)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Cerrar buscador"
            >
              <X className="h-5 w-5" />
            </button>
          )}

          <div className="flex flex-1 items-center h-10 rounded-full border border-[#CCCCCC] bg-white dark:border-slate-700 dark:bg-slate-900 overflow-hidden focus-within:border-[#CC0000] dark:focus-within:border-rose-500 shadow-[inset_0_1px_2px_rgba(0,0,0,0.04)] transition-colors">
            <div className="flex items-center pl-4 pr-2 flex-1 min-w-0">
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar videos, canales o pegar enlace de YouTube..."
                className="w-full bg-transparent text-sm text-[#0F0F0F] placeholder-[#606060] dark:text-slate-100 dark:placeholder-slate-400 focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#606060] hover:bg-[#F2F2F2] hover:text-[#0F0F0F] dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Limpiar búsqueda"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              aria-label="Buscar"
              title="Buscar"
              className="flex h-full w-14 sm:w-16 items-center justify-center bg-[#F8F8F8] hover:bg-[#F0F0F0] border-l border-[#CCCCCC] text-[#0F0F0F] dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-slate-200 transition-colors cursor-pointer shrink-0"
            >
              <Search className="h-4.5 w-4.5" />
            </button>
          </div>
        </form>

        {/* Derecha: Botón móvil de búsqueda + Acción personalizada + Campana decorativa + Avatar */}
        {!isMobileSearchExpanded && (
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsMobileSearchExpanded(true)}
              className="md:hidden flex h-9 w-9 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Buscar"
            >
              <Search className="h-5 w-5" />
            </button>

            <div className="hidden sm:block">
              <PWAInstallButton variant="navbar" />
            </div>

            {/* Botón de acción personalizado (reemplaza el botón "+ Crear") */}
            <div className="relative" ref={actionMenuRef}>
              <button
                type="button"
                onClick={() => setIsActionMenuOpen((prev) => !prev)}
                className="flex items-center gap-1.5 h-9 px-3 sm:px-3.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] active:scale-[0.98] text-[#0F0F0F] dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-100 text-[13px] font-medium transition-all cursor-pointer"
                title="Acciones rápidas del Toolkit"
              >
                <Plus className="h-4 w-4 text-[#CC0000] dark:text-rose-400 stroke-[2.5]" />
                <span className="hidden sm:inline">Analizar</span>
              </button>

              {isActionMenuOpen && (
                <div className="absolute right-0 top-11 z-50 w-60 rounded-2xl border border-black/10 bg-white dark:bg-slate-900 dark:border-slate-800 shadow-xl py-2 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#606060] dark:text-slate-400">
                    Acciones rápidas
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('downloads');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-slate-200 hover:bg-[#F2F2F2] dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <Download className="h-4 w-4 text-[#CC0000]" />
                    <span>Inspeccionar o descargar URL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('search');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-slate-200 hover:bg-[#F2F2F2] dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <Search className="h-4 w-4 text-sky-600" />
                    <span>Buscador avanzado</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('script-intelligence');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-slate-200 hover:bg-[#F2F2F2] dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <BrainCircuit className="h-4 w-4 text-emerald-600" />
                    <span>Script Intelligence Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('playlists');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-slate-200 hover:bg-[#F2F2F2] dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <ListMusic className="h-4 w-4 text-[#606060]" />
                    <span>Mis listas de reproducción</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('repurpose');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-slate-200 hover:bg-[#F2F2F2] dark:hover:bg-slate-800 text-left cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4 text-[#CC0000]" />
                    <span>Repurposing con IA</span>
                  </button>
                </div>
              )}
            </div>

            {/* Campana decorativa (clicable pero sin acción) */}
            <button
              type="button"
              onClick={() => {}}
              aria-label="Notificaciones"
              title="Notificaciones"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:scale-95 dark:text-slate-200 dark:hover:bg-slate-800 transition-all cursor-pointer"
            >
              <Bell className="h-5 w-5" />
            </button>

            {/* Avatar circular de la cuenta */}
            <button
              type="button"
              onClick={onOpenSettings}
              title="Iván Castro · Configuración"
              aria-label="Cuenta de Iván Castro"
              className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[#CC0000] hover:bg-[#B00000] text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer shrink-0"
            >
              <span>IC</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
