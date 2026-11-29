'use client';

import React, { useState } from 'react';
import {
  Home,
  Youtube,
  Search,
  Sparkles,
  History,
  Sun,
  Moon,
  Settings,
  X,
  RotateCcw,
  Star,
  Download,
  LogOut,
  Check,
  CheckCircle2,
  ListMusic,
  Terminal,
  Layers,
  BrainCircuit,
} from 'lucide-react';
import { YouTubeVideoMetadata } from '@/lib/types';
import { formatDuration } from '@/lib/youtube';
import { PWAInstallButton } from './PWAInstallButton';

export type TabType =
  | 'home'
  | 'search'
  | 'downloads'
  | 'playlists'
  | 'favorites'
  | 'history'
  | 'repurpose'
  | 'outputs'
  | 'prompts'
  | 'script-intelligence'
  | 'settings';

interface SidebarProps {
  activeTab: TabType;
  onSelectTab: (tab: TabType) => void;
  metadata: YouTubeVideoMetadata | null;
  savedVideosCount: number;
  storageUsageFormatted?: string;
  theme: string;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onResetDashboard: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  isOpenMobile?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  activeTab,
  onSelectTab,
  metadata,
  storageUsageFormatted,
  theme,
  onToggleTheme,
  onOpenSettings,
  onResetDashboard,
  isCollapsed = false,
  isOpenMobile,
  onCloseMobile,
}: SidebarProps) {
  const isDark = theme === 'dark';
  const [logoutToast, setLogoutToast] = useState<string | null>(null);

  const navItems = [
    {
      id: 'home' as TabType,
      label: 'Inicio',
      shortLabel: 'Inicio',
      icon: Home,
    },
    {
      id: 'search' as TabType,
      label: 'Buscador de videos',
      shortLabel: 'Buscador',
      icon: Search,
    },
    {
      id: 'downloads' as TabType,
      label: 'Centro de descargas',
      shortLabel: 'Descargas',
      icon: Download,
    },
    {
      id: 'playlists' as TabType,
      label: 'Lista de reproducción',
      shortLabel: 'Listas',
      icon: ListMusic,
    },
    {
      id: 'favorites' as TabType,
      label: 'Favoritos',
      shortLabel: 'Favoritos',
      icon: Star,
    },
    {
      id: 'history' as TabType,
      label: 'Historial',
      shortLabel: 'Historial',
      icon: History,
    },
    {
      id: 'outputs' as TabType,
      label: 'Salidas de prompts',
      shortLabel: 'Salidas',
      icon: Layers,
    },
    {
      id: 'prompts' as TabType,
      label: 'Gestión de prompts',
      shortLabel: 'Prompts',
      icon: Terminal,
    },
    {
      id: 'script-intelligence' as TabType,
      label: 'Script Intelligence',
      shortLabel: 'Guiones',
      icon: BrainCircuit,
    },
  ];

  const handleItemClick = (tab: TabType) => {
    onSelectTab(tab);
    if (onCloseMobile) onCloseMobile();
  };

  const handleSimulateLogout = () => {
    setLogoutToast('Sesión lista para conectar con Firebase Authentication');
    setTimeout(() => setLogoutToast(null), 3500);
  };

  const sidebarContent = (compact: boolean, showMobileHeader: boolean) => (
    <div className="flex flex-col h-full bg-white dark:bg-slate-950 select-none transition-all duration-200">
      {/* Header únicamente en el drawer móvil para cerrar */}
      {showMobileHeader && (
        <div className="border-b border-black/[0.06] dark:border-slate-800/80 px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-9 items-center justify-center rounded-lg bg-[#FF0000] text-white shadow-2xs shrink-0">
              <Youtube className="h-4.5 w-4.5 fill-current" />
            </div>
            <div className="min-w-0">
              <span className="text-sm font-bold tracking-tight text-[#0F0F0F] dark:text-white font-heading block truncate">
                YouTube Content Kit
              </span>
            </div>
          </div>

          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="flex items-center justify-center h-8 w-8 rounded-full text-[#606060] hover:bg-[#F2F2F2] dark:text-slate-400 dark:hover:bg-slate-900 cursor-pointer"
              aria-label="Cerrar barra lateral"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      {/* Lista de Navegación */}
      <div className={`flex-1 overflow-y-auto no-scrollbar py-2 space-y-0.5 ${compact ? 'px-1' : 'px-3'}`}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleItemClick(item.id)}
              title={item.label}
              aria-label={item.label}
              className={`w-full flex items-center rounded-xl transition-colors cursor-pointer ${
                compact
                  ? 'flex-col justify-center py-3 px-1 gap-1'
                  : 'gap-4 px-3 py-2.5 text-left text-[14px]'
              } ${
                isActive
                  ? 'bg-[#F2F2F2] text-[#0F0F0F] font-medium dark:bg-slate-800/90 dark:text-white'
                  : 'text-[#0F0F0F] font-normal hover:bg-[#F2F2F2] dark:text-slate-300 dark:hover:bg-slate-900/60'
              }`}
            >
              <Icon
                className={`h-5 w-5 shrink-0 transition-colors ${
                  isActive
                    ? 'text-[#0F0F0F] dark:text-white stroke-[2.2]'
                    : 'text-[#0F0F0F] dark:text-slate-400 stroke-[1.75]'
                }`}
              />
              {compact ? (
                <span className="text-[10px] leading-tight text-center truncate w-full">
                  {item.shortLabel}
                </span>
              ) : (
                <span className="truncate">{item.label}</span>
              )}
            </button>
          );
        })}

        {/* Tarjeta de Video en Curso (únicamente cuando la barra está expandida) */}
        {!compact && metadata && (
          <div className="pt-3 mt-3 border-t border-black/[0.06] dark:border-slate-800/80">
            <div className="px-2 pb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold tracking-wide text-[#606060] dark:text-slate-400 uppercase">
                Video en curso
              </span>
              <button
                type="button"
                onClick={onResetDashboard}
                className="text-[11px] text-[#606060] hover:text-[#0F0F0F] dark:text-rose-400 hover:underline flex items-center gap-1 cursor-pointer"
                title="Cerrar video actual"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                <span>Limpiar</span>
              </button>
            </div>

            <div className="p-2.5 rounded-xl bg-[#F8F8F8] dark:border dark:border-slate-800 dark:bg-slate-900/40 space-y-2">
              <div className="relative aspect-video w-full rounded-lg overflow-hidden bg-black">
                <img
                  src={metadata.thumbnails.hq.url}
                  alt={metadata.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-1 right-1 bg-black/80 px-1 py-0.2 rounded text-[9px] font-mono text-white">
                  {metadata.duration || formatDuration(metadata.durationSeconds || 0)}
                </span>
              </div>

              <div className="space-y-0.5">
                <h4
                  className="text-xs font-semibold text-[#0F0F0F] dark:text-slate-200 line-clamp-1"
                  title={metadata.title}
                >
                  {metadata.title}
                </h4>
                <p className="text-[11px] text-[#606060] dark:text-slate-400 truncate">
                  {metadata.channelTitle}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleItemClick('downloads')}
                  className="w-full flex items-center justify-center gap-1 rounded-lg bg-[#F2F2F2] hover:bg-[#E5E5E5] text-[#0F0F0F] dark:bg-emerald-950/60 dark:text-emerald-300 dark:border dark:border-emerald-800/40 py-1.5 text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Download className="h-3 w-3" />
                  <span>Descargas</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleItemClick('repurpose')}
                  className="w-full flex items-center justify-center gap-1 rounded-lg bg-[#0F0F0F] hover:bg-[#272727] text-white dark:bg-rose-950/60 dark:text-rose-300 dark:border dark:border-rose-800/40 py-1.5 text-[11px] font-medium transition-colors cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  <span>Guiones IA</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer de la Barra Lateral */}
      <div
        className={`border-t border-black/[0.06] dark:border-slate-800/80 bg-white dark:bg-slate-900/40 ${
          compact ? 'p-1.5 space-y-1.5 flex flex-col items-center' : 'p-3 space-y-2.5'
        }`}
      >
        {!compact && (
          <div className="flex items-center justify-between text-[11px] text-[#606060] dark:text-slate-400 px-1 font-mono">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Almacenamiento:</span>
            </span>
            <span className="font-semibold text-[#0F0F0F] dark:text-slate-300">
              {storageUsageFormatted || 'Supabase'}
            </span>
          </div>
        )}

        <PWAInstallButton variant="sidebar" compact={compact} />

        {/* Fila: Tema y Ajustes */}
        <div className={compact ? 'flex flex-col gap-1 w-full items-center' : 'grid grid-cols-2 gap-1.5'}>
          <button
            type="button"
            onClick={onToggleTheme}
            className={`flex items-center justify-center rounded-xl bg-[#F2F2F2] hover:bg-[#E5E5E5] py-2 text-xs font-medium text-[#0F0F0F] dark:border dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white transition-all cursor-pointer ${
              compact ? 'w-10 h-10 p-0' : 'gap-1.5 px-2'
            }`}
            title={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            aria-label={isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
          >
            {isDark ? (
              <>
                <Sun className="h-4 w-4 text-amber-400 shrink-0" />
                {!compact && <span>Claro</span>}
              </>
            ) : (
              <>
                <Moon className="h-4 w-4 text-[#0F0F0F] shrink-0" />
                {!compact && <span>Oscuro</span>}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenSettings();
              if (onCloseMobile) onCloseMobile();
            }}
            className={`flex items-center justify-center rounded-xl py-2 text-xs font-medium transition-colors cursor-pointer ${
              compact ? 'w-10 h-10 p-0' : 'gap-1.5 px-2'
            } ${
              activeTab === 'settings'
                ? 'bg-[#0F0F0F] text-white dark:border dark:border-rose-500 dark:bg-slate-800 dark:text-white'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:border dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
            }`}
            title="Configuración y Ajustes"
            aria-label="Configuración y Ajustes"
          >
            <Settings className="h-4 w-4 shrink-0" />
            {!compact && <span>Ajustes</span>}
          </button>
        </div>

        {/* Cuenta de Usuario */}
        {!compact ? (
          <div className="pt-2 border-t border-black/[0.06] dark:border-slate-800/60">
            <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#F8F8F8] dark:bg-slate-900 dark:border dark:border-slate-800">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="relative h-8 w-8 rounded-full bg-[#0F0F0F] dark:bg-slate-700 text-white flex items-center justify-center font-bold text-xs shrink-0">
                  <span>IC</span>
                  <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-slate-900" />
                </div>

                <div className="min-w-0">
                  <span className="text-xs font-semibold text-[#0F0F0F] dark:text-slate-100 block truncate leading-tight">
                    Iván Castro
                  </span>
                  <span className="text-[10px] text-[#606060] dark:text-slate-400 truncate block">
                    Creador · Plan Pro
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSimulateLogout}
                className="flex items-center justify-center h-7 w-7 rounded-lg text-[#606060] hover:text-[#0F0F0F] hover:bg-[#E5E5E5] dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors shrink-0 cursor-pointer"
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>

            {logoutToast && (
              <div className="mt-1.5 p-2 rounded-lg bg-[#F2F2F2] dark:bg-slate-800 border border-black/[0.08] dark:border-slate-700 text-[10px] text-[#0F0F0F] dark:text-rose-400 font-medium flex items-center gap-1.5 animate-in fade-in duration-150">
                <Check className="h-3 w-3 shrink-0 text-emerald-600" />
                <span>{logoutToast}</span>
              </div>
            )}
          </div>
        ) : (
          <div
            title="Iván Castro · Plan Pro"
            className="relative h-8 w-8 rounded-full bg-[#0F0F0F] dark:bg-slate-700 text-white flex items-center justify-center font-bold text-xs shrink-0"
          >
            <span>IC</span>
            <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-emerald-500 ring-1 ring-white dark:ring-slate-900" />
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Barra lateral fija en Desktop/Tablet (md+), colapsada muestra iconos + etiqueta corta */}
      <aside
        className={`hidden md:flex flex-col shrink-0 dark:border-r dark:border-slate-800/80 h-[calc(100vh-3.5rem)] sticky top-14 z-30 transition-all duration-200 overflow-hidden ${
          isCollapsed ? 'w-[72px]' : 'w-60 lg:w-60'
        }`}
      >
        {sidebarContent(isCollapsed, false)}
      </aside>

      {/* Drawer desplegable en Móvil */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs transition-opacity"
            onClick={onCloseMobile}
          />
          <div className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10 animate-in slide-in-from-left duration-200">
            {sidebarContent(false, true)}
          </div>
        </div>
      )}
    </>
  );
}
