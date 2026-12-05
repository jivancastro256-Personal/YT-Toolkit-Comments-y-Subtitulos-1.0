'use client';

import React, { useState, useRef, useEffect } from 'react';
import { flushSync } from 'react-dom';
import {
  Menu,
  Search,
  X,
  Plus,
  Download,
  BrainCircuit,
  ListMusic,
  Sparkles,
} from 'lucide-react';
import { TabType } from './Sidebar';
import { PWAInstallButton } from './PWAInstallButton';
import { BrandLogo } from './BrandLogo';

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
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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

  const focusNavbarSearchInput = () => {
    const inputEl = searchInputRef.current;
    if (!inputEl) return;
    inputEl.focus();
    const len = inputEl.value.length;
    try {
      inputEl.setSelectionRange(len, len);
    } catch {
      // ignore selection range errors on unsupported input types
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
    <header className="sticky top-0 z-40 w-full bg-white/95 backdrop-blur-md dark:bg-[#0F0F0F]/95 transition-colors">
      <div className="flex h-14 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-4">
        {/* Izquierda: Menú hamburguesa + Logo YouTube Content Kit */}
        {!isMobileSearchExpanded && (
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={handleHamburgerClick}
              className="flex items-center justify-center h-10 w-10 rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] active:bg-[#E5E5E5] dark:text-[#F1F1F1] dark:hover:bg-[#272727] dark:active:bg-[#3F3F3F] transition-colors cursor-pointer"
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
              className="group flex items-center min-w-0 rounded-xl px-1.5 py-1 hover:bg-[#F2F2F2]/70 dark:hover:bg-[#272727]/80 active:scale-[0.98] transition-all cursor-pointer"
            >
              <BrandLogo variant="navbar" />
            </button>
          </div>
        )}

        {/* Centro: Barra de búsqueda estilo YouTube */}
        <form
          onSubmit={handleSearchFormSubmit}
          className={`${
            isMobileSearchExpanded
              ? 'flex flex-1 items-center gap-2'
              : 'hidden md:flex flex-1 max-w-[600px] mx-auto items-center'
          }`}
        >
          {isMobileSearchExpanded && (
            <button
              type="button"
              onClick={() => setIsMobileSearchExpanded(false)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
              aria-label="Cerrar buscador"
            >
              <X className="h-5 w-5" />
            </button>
          )}

          <div className="flex flex-1 items-center h-10 rounded-full border border-[#CCCCCC] bg-white dark:border-[#303030] dark:bg-[#121212] overflow-hidden focus-within:border-[#1C62B9] dark:focus-within:border-[#1C62B9] shadow-[inset_0_1px_2px_rgba(0,0,0,0.03)] dark:shadow-none transition-colors">
            <div className="flex items-center pl-4 pr-2 flex-1 min-w-0">
              <input
                ref={searchInputRef}
                type="text"
                enterKeyHint="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Buscar"
                className="w-full bg-transparent text-[15px] text-[#0F0F0F] placeholder-[#606060] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    focusNavbarSearchInput();
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#606060] hover:bg-[#F2F2F2] hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white cursor-pointer"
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
              className="flex h-full w-16 items-center justify-center bg-[#F8F8F8] hover:bg-[#F0F0F0] border-l border-[#D3D3D3] text-[#0F0F0F] dark:bg-[#222222] dark:hover:bg-[#2E2E2E] dark:border-[#303030] dark:text-[#F1F1F1] transition-colors cursor-pointer shrink-0"
            >
              <Search className="h-5 w-5 stroke-[1.75]" />
            </button>
          </div>
        </form>

        {/* Derecha: Botón móvil de búsqueda + Acción personalizada + Avatar */}
        {!isMobileSearchExpanded && (
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                flushSync(() => {
                  setIsMobileSearchExpanded(true);
                });
                focusNavbarSearchInput();
              }}
              className="md:hidden flex h-9 w-9 items-center justify-center rounded-full text-[#0F0F0F] hover:bg-[#F2F2F2] dark:text-[#F1F1F1] dark:hover:bg-[#272727] cursor-pointer"
              aria-label="Buscar"
            >
              <Search className="h-5 w-5" />
            </button>

            <div className="hidden sm:block">
              <PWAInstallButton variant="navbar" />
            </div>

            {/* Botón de acción personalizado (estilo "+ Crear" monocromático de YouTube) */}
            <div className="relative hidden sm:block" ref={actionMenuRef}>
              <button
                type="button"
                onClick={() => setIsActionMenuOpen((prev) => !prev)}
                className="hidden sm:flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-[#F2F2F2] hover:bg-[#E5E5E5] active:scale-[0.98] text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] text-[14px] font-medium transition-all cursor-pointer"
                title="Acciones rápidas del Toolkit"
              >
                <Plus className="h-4.5 w-4.5 text-[#0F0F0F] dark:text-[#F1F1F1] stroke-[2]" />
                <span className="hidden sm:inline">Analizar</span>
              </button>

              {isActionMenuOpen && (
                <div className="absolute right-0 top-11 z-50 w-60 rounded-xl border border-black/[0.08] bg-white dark:bg-[#282828] dark:border-white/10 shadow-lg py-2 animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                    Acciones rápidas
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('downloads');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                  >
                    <Download className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Inspeccionar o descargar URL</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('search');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                  >
                    <Search className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Buscador avanzado</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('script-intelligence');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                  >
                    <BrainCircuit className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Script Intelligence Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('playlists');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                  >
                    <ListMusic className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Mis listas de reproducción</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsActionMenuOpen(false);
                      onNavigateTab?.('repurpose');
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-left cursor-pointer"
                  >
                    <Sparkles className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                    <span>Repurposing con IA</span>
                  </button>
                </div>
              )}
            </div>

            {/* Avatar circular de la cuenta */}
            <button
              type="button"
              onClick={onOpenSettings}
              title="Iván Castro · Configuración"
              aria-label="Cuenta de Iván Castro"
              className="relative flex h-8 w-8 items-center justify-center rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer shrink-0"
            >
              <span>IC</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
