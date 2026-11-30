'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  ArrowUp,
  ArrowDown,
  Sparkles,
  CheckCircle2,
  Copy,
  AlertCircle,
  Loader2,
  Tag,
  Search,
  SlidersHorizontal,
  Layers,
  RefreshCw,
} from 'lucide-react';
import {
  HomeTopicFreshness,
  HomeTopicMenu,
  HomeTopicMenuItem,
  UserPlaylist,
  YouTubeVideoMetadata,
} from '@/lib/types';
import { getContentRepository } from '@/lib/repository';
import { getSupabaseClient } from '@/lib/supabase';
import { HOME_TOPIC_MENUS_TABLE_SQL } from '@/lib/supabase-schema';
import {
  HOME_TOPIC_FRESHNESS_OPTIONS,
  areTopicsEquivalent,
  getRecommendedTopicSuggestions,
  resolveHomeTopicChips,
} from '@/lib/home-topic-menus';

interface TopicMenusManagerProps {
  onOpenMigrationTab?: () => void;
}

export function TopicMenusManager({ onOpenMigrationTab }: TopicMenusManagerProps) {
  const repository = getContentRepository();

  const [menus, setMenus] = useState<HomeTopicMenu[]>([]);
  const [selectedMenuId, setSelectedMenuId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Datos del usuario para autocompletado y sugerencias
  const [savedVideos, setSavedVideos] = useState<YouTubeVideoMetadata[]>([]);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>([]);

  // Detectar si la tabla home_topic_menus ya fue creada en Supabase
  const [tableMissingInSupabase, setTableMissingInSupabase] = useState(false);
  const [copiedTableSql, setCopiedTableSql] = useState(false);

  // Crear / Renombrar / Eliminar menú
  const [isCreatingMenu, setIsCreatingMenu] = useState(false);
  const [newMenuName, setNewMenuName] = useState('');
  const [isRenamingMenu, setIsRenamingMenu] = useState(false);
  const [renameMenuValue, setRenameMenuValue] = useState('');
  const [confirmDeleteMenuId, setConfirmDeleteMenuId] = useState<string | null>(null);

  // Agregar nuevo ítem al menú seleccionado
  const [newLabel, setNewLabel] = useState('');
  const [newQuery, setNewQuery] = useState('');
  const [newFreshness, setNewFreshness] = useState<HomeTopicFreshness | ''>('');

  // Editar ítem existente
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editQuery, setEditQuery] = useState('');
  const [editFreshness, setEditFreshness] = useState<HomeTopicFreshness | ''>('');

  const showBanner = (type: 'ok' | 'err', text: string) => {
    setBanner({ type, text });
    setTimeout(() => {
      setBanner((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  };

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const supabase = getSupabaseClient();
      const [loadedMenus, videos, userPlaylists, tableProbe] = await Promise.all([
        repository.getHomeTopicMenus(),
        repository.getHistoryVideos(),
        repository.getAllPlaylists(),
        supabase.from('home_topic_menus').select('id').limit(1),
      ]);

      setMenus(loadedMenus);
      setSavedVideos(videos);
      setPlaylists(userPlaylists);

      if (tableProbe.error) {
        const msg = (tableProbe.error.message || '').toLowerCase();
        setTableMissingInSupabase(
          tableProbe.error.code === '42P01' ||
            tableProbe.error.code === 'PGRST205' ||
            msg.includes('does not exist') ||
            msg.includes('could not find the table')
        );
      } else {
        setTableMissingInSupabase(false);
      }

      setSelectedMenuId((prev) => {
        if (prev && loadedMenus.some((m) => m.id === prev)) return prev;
        return (loadedMenus.find((m) => m.isActive) || loadedMenus[0])?.id || '';
      });
    } catch (err: unknown) {
      showBanner('err', (err as Error).message || 'No se pudieron cargar los menús de temas.');
    } finally {
      setIsLoading(false);
    }
  }, [repository]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const selectedMenu = useMemo(
    () => menus.find((m) => m.id === selectedMenuId) || menus.find((m) => m.isActive) || menus[0] || null,
    [menus, selectedMenuId]
  );

  const persistMenu = async (updated: HomeTopicMenu, successMsg?: string) => {
    setIsSaving(true);
    try {
      const nextMenus = await repository.saveHomeTopicMenu(updated);
      setMenus(nextMenus);
      if (successMsg) showBanner('ok', successMsg);
    } catch (err: unknown) {
      showBanner('err', (err as Error).message || 'Error guardando los cambios del menú.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleActivateMenu = async (menuId: string) => {
    setIsSaving(true);
    try {
      const nextMenus = await repository.setActiveHomeTopicMenu(menuId);
      setMenus(nextMenus);
      const target = nextMenus.find((m) => m.id === menuId);
      showBanner('ok', `Menú "${target?.name || ''}" activado en la barra de Inicio.`);
    } catch (err: unknown) {
      showBanner('err', (err as Error).message || 'No se pudo activar el menú.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateMenu = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newMenuName.trim();
    if (!cleanName) return;

    const id = `menu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();
    const created: HomeTopicMenu = {
      id,
      name: cleanName,
      isActive: false,
      autoFillToMin: true,
      minItems: 8,
      defaultFreshness: 'recent_relevant',
      items: [],
      createdAt: now,
      updatedAt: now,
    };

    setIsSaving(true);
    try {
      const nextMenus = await repository.saveHomeTopicMenu(created);
      setMenus(nextMenus);
      setSelectedMenuId(id);
      setNewMenuName('');
      setIsCreatingMenu(false);
      showBanner('ok', `Menú "${cleanName}" creado. Ya puedes añadir sus etiquetas.`);
    } catch (err: unknown) {
      showBanner('err', (err as Error).message || 'Error al crear el menú.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDuplicateMenu = async () => {
    if (!selectedMenu) return;
    const id = `menu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = Date.now();
    const duplicated: HomeTopicMenu = {
      ...selectedMenu,
      id,
      name: `${selectedMenu.name} (Copia)`,
      isActive: false,
      items: selectedMenu.items.map((it, idx) => ({
        ...it,
        id: `topic-${now}-${idx}`,
      })),
      createdAt: now,
      updatedAt: now,
    };

    setIsSaving(true);
    try {
      const nextMenus = await repository.saveHomeTopicMenu(duplicated);
      setMenus(nextMenus);
      setSelectedMenuId(id);
      showBanner('ok', `Menú duplicado como "${duplicated.name}".`);
    } catch (err: unknown) {
      showBanner('err', (err as Error).message || 'Error duplicando el menú.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMenu) return;
    const clean = renameMenuValue.trim();
    if (!clean) return;
    setIsRenamingMenu(false);
    await persistMenu({ ...selectedMenu, name: clean }, `Menú renombrado a "${clean}".`);
  };

  const handleDeleteMenu = async (menuId: string) => {
    setIsSaving(true);
    try {
      const nextMenus = await repository.deleteHomeTopicMenu(menuId);
      setMenus(nextMenus);
      setConfirmDeleteMenuId(null);
      const nextSelected = nextMenus.find((m) => m.isActive) || nextMenus[0];
      if (nextSelected) setSelectedMenuId(nextSelected.id);
      showBanner('ok', 'Menú eliminado correctamente.');
    } catch (err: unknown) {
      showBanner('err', (err as Error).message || 'Error al eliminar el menú.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMenu) return;
    const label = newLabel.trim();
    if (!label) return;

    const duplicate = selectedMenu.items.find((it) => areTopicsEquivalent(it.label, label));
    if (duplicate) {
      showBanner(
        'err',
        `El tema "${label}" es equivalente o repetido respecto a "${duplicate.label}" en este menú.`
      );
      return;
    }

    const newItem: HomeTopicMenuItem = {
      id: `topic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      query: newQuery.trim() || label,
      ...(newFreshness ? { freshness: newFreshness } : {}),
    };

    const updated: HomeTopicMenu = {
      ...selectedMenu,
      items: [...selectedMenu.items, newItem],
    };

    setNewLabel('');
    setNewQuery('');
    setNewFreshness('');
    await persistMenu(updated, `Etiqueta "${label}" añadida al menú.`);
  };

  const handleAddSuggestedItem = async (label: string, query: string) => {
    if (!selectedMenu) return;
    if (selectedMenu.items.some((it) => areTopicsEquivalent(it.label, label))) {
      showBanner('err', `"${label}" ya forma parte de este menú.`);
      return;
    }
    const newItem: HomeTopicMenuItem = {
      id: `topic-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      query: query.trim() || label,
    };
    await persistMenu(
      { ...selectedMenu, items: [...selectedMenu.items, newItem] },
      `"${label}" fijado en "${selectedMenu.name}".`
    );
  };

  const handleMoveItem = async (index: number, direction: 'up' | 'down') => {
    if (!selectedMenu) return;
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= selectedMenu.items.length) return;

    const nextItems = [...selectedMenu.items];
    const [moved] = nextItems.splice(index, 1);
    nextItems.splice(targetIndex, 0, moved);
    await persistMenu({ ...selectedMenu, items: nextItems });
  };

  const handleDeleteItem = async (itemId: string) => {
    if (!selectedMenu) return;
    const nextItems = selectedMenu.items.filter((it) => it.id !== itemId);
    await persistMenu({ ...selectedMenu, items: nextItems }, 'Etiqueta eliminada del menú.');
  };

  const startEditingItem = (item: HomeTopicMenuItem) => {
    setEditingItemId(item.id);
    setEditLabel(item.label);
    setEditQuery(item.query || item.label);
    setEditFreshness(item.freshness || '');
  };

  const handleSaveEditItem = async (itemId: string) => {
    if (!selectedMenu) return;
    const label = editLabel.trim();
    if (!label) return;

    const duplicate = selectedMenu.items.find(
      (it) => it.id !== itemId && areTopicsEquivalent(it.label, label)
    );
    if (duplicate) {
      showBanner(
        'err',
        `Ya existe una etiqueta equivalente ("${duplicate.label}") en este menú.`
      );
      return;
    }

    const nextItems = selectedMenu.items.map((it) =>
      it.id === itemId
        ? {
            ...it,
            label,
            query: editQuery.trim() || label,
            freshness: editFreshness || undefined,
          }
        : it
    );
    setEditingItemId(null);
    await persistMenu({ ...selectedMenu, items: nextItems }, 'Etiqueta actualizada.');
  };

  const recommendedPool = useMemo(() => {
    if (!selectedMenu) return [];
    return getRecommendedTopicSuggestions({
      savedVideos,
      playlists,
      existingItems: selectedMenu.items,
      limit: 10,
    });
  }, [selectedMenu, savedVideos, playlists]);

  const previewChips = useMemo(() => {
    if (!selectedMenu) return [];
    return resolveHomeTopicChips({
      menu: selectedMenu,
      savedVideos,
      playlists,
    });
  }, [selectedMenu, savedVideos, playlists]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-xs text-[#606060] dark:text-[#AAAAAA]">
        <Loader2 className="h-5 w-5 animate-spin mr-2" />
        Cargando menús de temas...
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {banner && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.type === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
              : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-[#FF8983]/30 dark:bg-[#2A1517] dark:text-[#FF8983]'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'ok' ? (
              <Check className="h-4 w-4 shrink-0" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {tableMissingInSupabase && (
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="text-xs font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>Tabla <code className="font-mono">home_topic_menus</code> pendiente en tu Supabase</span>
            </p>
            <p className="text-[11px] text-amber-800/90 dark:text-amber-200/80 leading-relaxed">
              Mientras ejecutas el SQL en Supabase, tus menús se guardan de forma segura en <code className="font-mono">app_settings</code>. Copia el SQL de la nueva tabla y ejecútalo cuando gustes.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(HOME_TOPIC_MENUS_TABLE_SQL);
                setCopiedTableSql(true);
                setTimeout(() => setCopiedTableSql(false), 2000);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-[#181818] px-3 py-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-[#272727] cursor-pointer"
            >
              {copiedTableSql ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedTableSql ? 'SQL copiado' : 'Copiar SQL'}</span>
            </button>
            {onOpenMigrationTab && (
              <button
                type="button"
                onClick={onOpenMigrationTab}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-900 dark:bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 cursor-pointer"
              >
                <span>Ver esquema</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 1. CABECERA ESTILO WORDPRESS: SELECTOR DE MENÚS Y ACCIONES */}
      <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF]" />
              <span>Menú de Temas (Barra de Inicio)</span>
            </h2>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed max-w-2xl">
              Crea distintos menús temáticos (por ejemplo: <em>Trabajo e IA</em>, <em>Solo Música</em> o <em>Marketing</em>), fija el orden exacto de tus etiquetas y elige cuál está activo en la pantalla de Inicio.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setIsCreatingMenu((prev) => !prev);
                setIsRenamingMenu(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] px-3.5 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nuevo menú</span>
            </button>
            <button
              type="button"
              onClick={() => void loadAll()}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] px-3 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-neutral-50 dark:hover:bg-[#3F3F3F] cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSaving ? 'animate-spin' : ''}`} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* Formulario inline: Crear nuevo menú */}
        {isCreatingMenu && (
          <form
            onSubmit={handleCreateMenu}
            className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50 dark:bg-[#121212] p-3.5 flex flex-wrap items-center gap-2.5"
          >
            <input
              type="text"
              value={newMenuName}
              onChange={(e) => setNewMenuName(e.target.value)}
              placeholder="Ej: Solo Música y Conciertos, Negocios e IA..."
              autoFocus
              className="flex-1 min-w-[220px] rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-3.5 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#3EA6FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newMenuName.trim() || isSaving}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] dark:bg-[#CC0000] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Crear menú</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsCreatingMenu(false);
                setNewMenuName('');
              }}
              className="rounded-xl border border-neutral-200 dark:border-white/10 px-3 py-2 text-xs font-semibold text-[#606060] dark:text-[#AAAAAA] cursor-pointer"
            >
              Cancelar
            </button>
          </form>
        )}

        {/* Lista de menús disponibles para seleccionar / editar / activar */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {menus.map((menu) => {
            const isSelected = selectedMenu?.id === menu.id;
            return (
              <button
                key={menu.id}
                type="button"
                onClick={() => {
                  setSelectedMenuId(menu.id);
                  setEditingItemId(null);
                  setIsRenamingMenu(false);
                  setConfirmDeleteMenuId(null);
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                  isSelected
                    ? 'border-[#0F0F0F] bg-[#0F0F0F] text-white dark:border-white dark:bg-[#272727] dark:text-white shadow-xs'
                    : 'border-neutral-200 bg-neutral-50 text-[#0F0F0F] hover:bg-neutral-100 dark:border-white/10 dark:bg-[#121212] dark:text-[#F1F1F1] dark:hover:bg-[#212121]'
                }`}
              >
                <span>{menu.name}</span>
                <span className="text-[10px] opacity-75 font-mono">
                  ({menu.items.length})
                </span>
                {menu.isActive && (
                  <span className="rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-bold">
                    Activo
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Barra de acciones sobre el menú seleccionado */}
        {selectedMenu && (
          <div className="border-t border-neutral-100 dark:border-white/10 pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {isRenamingMenu ? (
                <form onSubmit={handleSaveRename} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={renameMenuValue}
                    onChange={(e) => setRenameMenuValue(e.target.value)}
                    autoFocus
                    className="rounded-xl border border-neutral-200 dark:border-[#303030] bg-neutral-50 dark:bg-[#121212] px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#0F0F0F] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] text-white px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Guardar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsRenamingMenu(false)}
                    className="rounded-lg px-2 py-1.5 text-xs text-[#606060] dark:text-[#AAAAAA] cursor-pointer"
                  >
                    Cancelar
                  </button>
                </form>
              ) : (
                <>
                  <span className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                    Editando: <strong className="text-[#0F0F0F] dark:text-white">{selectedMenu.name}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameMenuValue(selectedMenu.name);
                      setIsRenamingMenu(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 py-1 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Renombrar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDuplicateMenu()}
                    className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 py-1 text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Duplicar</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedMenu.isActive ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Activo actualmente en Inicio</span>
                </span>
              ) : (
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => void handleActivateMenu(selectedMenu.id)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 px-4 py-1.5 text-xs font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Activar este menú</span>
                </button>
              )}

              {menus.length > 1 && (
                confirmDeleteMenuId === selectedMenu.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleDeleteMenu(selectedMenu.id)}
                      className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                    >
                      Confirmar borrar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMenuId(null)}
                      className="rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 py-1.5 text-xs text-[#606060] dark:text-[#AAAAAA] cursor-pointer"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteMenuId(selectedMenu.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 dark:border-[#FF8983]/30 px-2.5 py-1.5 text-xs font-semibold text-rose-700 dark:text-[#FF8983] hover:bg-rose-50 dark:hover:bg-[#2A1517] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Eliminar</span>
                  </button>
                )
              )}
            </div>
          </div>
        )}
      </section>

      {selectedMenu && (
        <>
          {/* 2. REGLAS DE AUTOCOMPLETADO Y CRITERIO DE ACTUALIDAD */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
              <SlidersHorizontal className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF]" />
              <span>Comportamiento del menú &ldquo;{selectedMenu.name}&rdquo;</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Toggle autocompletado hasta mínimo 8 */}
              <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#121212] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                      Autocompletar con mi historial y listas
                    </p>
                    <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                      Si pones menos de {selectedMenu.minItems} etiquetas fijas, la app rellena los espacios restantes recomendando temas de tus favoritos, historial y playlists (sin sinónimos repetidos). Desactívalo si quieres un menú estricto (ej. solo Música).
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={selectedMenu.autoFillToMin}
                    onClick={() =>
                      void persistMenu({
                        ...selectedMenu,
                        autoFillToMin: !selectedMenu.autoFillToMin,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      selectedMenu.autoFillToMin
                        ? 'bg-[#0F0F0F] dark:bg-[#3EA6FF]'
                        : 'bg-neutral-300 dark:bg-[#3F3F3F]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        selectedMenu.autoFillToMin ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {selectedMenu.autoFillToMin && (
                  <div className="flex items-center justify-between pt-2 border-t border-neutral-200/70 dark:border-white/10">
                    <label className="text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                      Mínimo de etiquetas en barra:
                    </label>
                    <select
                      value={selectedMenu.minItems}
                      onChange={(e) =>
                        void persistMenu({
                          ...selectedMenu,
                          minItems: Number(e.target.value) || 8,
                        })
                      }
                      className="rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-2.5 py-1 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]"
                    >
                      {[4, 6, 8, 10, 12].map((n) => (
                        <option key={n} value={n}>
                          {n} temas
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Selector de criterio de actualidad / relevancia */}
              <div className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/70 dark:bg-[#121212] p-4 space-y-2.5">
                <label className="block text-xs font-bold text-[#0F0F0F] dark:text-white">
                  Criterio de actualidad y relevancia por defecto
                </label>
                <select
                  value={selectedMenu.defaultFreshness}
                  onChange={(e) =>
                    void persistMenu({
                      ...selectedMenu,
                      defaultFreshness: e.target.value as HomeTopicFreshness,
                    })
                  }
                  className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-3 py-2 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#3EA6FF] focus:outline-none"
                >
                  {HOME_TOPIC_FRESHNESS_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  {
                    HOME_TOPIC_FRESHNESS_OPTIONS.find(
                      (o) => o.id === selectedMenu.defaultFreshness
                    )?.description
                  }
                </p>
              </div>
            </div>
          </section>

          {/* 3. EDITOR DE ETIQUETAS FIJAS + AGREGAR NUEVO TEMA */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading flex items-center gap-2">
                  <Tag className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF]" />
                  <span>Etiquetas fijas de este menú ({selectedMenu.items.length})</span>
                </h3>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Añade la etiqueta visible y, si quieres afinar lo que busca en YouTube, escribe una consulta específica. Usa las flechas para fijar cuál aparece 1.º, 2.º, 3.º...
                </p>
              </div>
            </div>

            {/* Formulario para agregar nueva etiqueta */}
            <form
              onSubmit={handleAddItem}
              className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/80 dark:bg-[#121212] p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Etiqueta visible (Chip)
                  </label>
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                    placeholder="Ej: Inteligencia Artificial"
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#3EA6FF] focus:outline-none"
                  />
                </div>

                <div className="sm:col-span-5 space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Consulta de búsqueda en YouTube (opcional)
                  </label>
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-[#606060] dark:text-[#AAAAAA] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={newQuery}
                      onChange={(e) => setNewQuery(e.target.value)}
                      placeholder="Ej: agentes ia automatizacion n8n novedades"
                      className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] pl-8 pr-3 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#0F0F0F] dark:focus:border-[#3EA6FF] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="sm:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-[#606060] dark:text-[#AAAAAA]">
                    Actualidad (opcional)
                  </label>
                  <select
                    value={newFreshness}
                    onChange={(e) => setNewFreshness(e.target.value as HomeTopicFreshness | '')}
                    className="w-full rounded-xl border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-2.5 py-2 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                  >
                    <option value="">Usar criterio del menú</option>
                    {HOME_TOPIC_FRESHNESS_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!newLabel.trim() || isSaving}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Agregar al menú</span>
                </button>
              </div>
            </form>

            {/* Lista ordenada de etiquetas fijas */}
            {selectedMenu.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-neutral-200 dark:border-white/10 bg-neutral-50/50 dark:bg-[#0F0F0F] p-8 text-center space-y-1.5">
                <p className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1]">
                  Este menú todavía no tiene etiquetas fijas.
                </p>
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Añade tus temas arriba o haz clic en alguna sugerencia de abajo. Si activaste el autocompletado, la app rellenará hasta {selectedMenu.minItems} temas por ti.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {selectedMenu.items.map((item, idx) => {
                  const isEditing = editingItemId === item.id;
                  const freshnessMeta = item.freshness
                    ? HOME_TOPIC_FRESHNESS_OPTIONS.find((o) => o.id === item.freshness)
                    : null;

                  return (
                    <div
                      key={item.id}
                      className="rounded-xl border border-neutral-200 dark:border-white/10 bg-neutral-50/40 dark:bg-[#121212] p-3 transition-colors"
                    >
                      {isEditing ? (
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                          <input
                            type="text"
                            value={editLabel}
                            onChange={(e) => setEditLabel(e.target.value)}
                            placeholder="Etiqueta"
                            className="sm:col-span-3 rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-3 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                          />
                          <input
                            type="text"
                            value={editQuery}
                            onChange={(e) => setEditQuery(e.target.value)}
                            placeholder="Consulta de búsqueda"
                            className="sm:col-span-4 rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-3 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                          />
                          <select
                            value={editFreshness}
                            onChange={(e) =>
                              setEditFreshness(e.target.value as HomeTopicFreshness | '')
                            }
                            className="sm:col-span-3 rounded-lg border border-neutral-200 dark:border-[#303030] bg-white dark:bg-[#181818] px-2.5 py-1.5 text-xs text-[#0F0F0F] dark:text-[#F1F1F1]"
                          >
                            <option value="">Criterio del menú</option>
                            {HOME_TOPIC_FRESHNESS_OPTIONS.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.shortLabel}
                              </option>
                            ))}
                          </select>
                          <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleSaveEditItem(item.id)}
                              className="rounded-lg bg-[#0F0F0F] dark:bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingItemId(null)}
                              className="rounded-lg border border-neutral-200 dark:border-white/10 px-2.5 py-1.5 text-xs text-[#606060] dark:text-[#AAAAAA] cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-neutral-200/80 dark:bg-[#272727] text-[11px] font-mono font-bold text-[#0F0F0F] dark:text-[#F1F1F1] shrink-0">
                              {idx + 1}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                                  {item.label}
                                </span>
                                {freshnessMeta && (
                                  <span className="rounded-md bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                                    {freshnessMeta.shortLabel}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA] truncate">
                                Consulta: <span className="font-mono">{item.query || item.label}</span>
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={idx === 0 || isSaving}
                              onClick={() => void handleMoveItem(idx, 'up')}
                              title="Subir posición"
                              className="rounded-lg p-1.5 text-[#606060] hover:bg-neutral-200/70 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === selectedMenu.items.length - 1 || isSaving}
                              onClick={() => void handleMoveItem(idx, 'down')}
                              title="Bajar posición"
                              className="rounded-lg p-1.5 text-[#606060] hover:bg-neutral-200/70 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white disabled:opacity-30 cursor-pointer"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditingItem(item)}
                              title="Editar etiqueta y consulta"
                              className="rounded-lg p-1.5 text-[#606060] hover:bg-neutral-200/70 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#272727] dark:hover:text-white cursor-pointer"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => void handleDeleteItem(item.id)}
                              title="Quitar etiqueta"
                              className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50 dark:text-[#FF8983] dark:hover:bg-[#2A1517] cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. SUGERENCIAS PERSONALIZADAS (HISTORIAL, FAVORITOS Y LISTAS) */}
          {recommendedPool.length > 0 && (
            <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF]" />
                  <span>Sugerencias detectadas de tus videos, favoritos y listas</span>
                </h3>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Haz clic en cualquiera para fijarla en &ldquo;{selectedMenu.name}&rdquo; (sin duplicar temas ni sinónimos que ya tengas).
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {recommendedPool.map((sug) => (
                  <button
                    key={sug.label}
                    type="button"
                    disabled={isSaving}
                    onClick={() => void handleAddSuggestedItem(sug.label, sug.query)}
                    title={`${sug.reason} · Consulta: ${sug.query}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-white/10 bg-neutral-50 hover:bg-neutral-100 dark:bg-[#222222] dark:hover:bg-[#2E2E2E] px-3 py-1.5 text-xs font-medium text-[#0F0F0F] dark:text-[#F1F1F1] transition-colors cursor-pointer"
                  >
                    <Plus className="h-3 w-3 text-[#606060] dark:text-[#3EA6FF]" />
                    <span>{sug.label}</span>
                    <span className="text-[10px] text-[#606060] dark:text-[#AAAAAA]">
                      · {sug.reason.replace('Basado en tu ', '').replace('Basado en tus ', '')}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 5. VISTA PREVIA EN VIVO DE LA BARRA DE INICIO */}
          <section className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#606060] dark:text-[#AAAAAA]">
                Vista previa en la barra de Inicio ({previewChips.length} temas)
              </h3>
              <div className="flex items-center gap-3 text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-[#F2F2F2] dark:bg-[#272727] border border-neutral-300 dark:border-white/20" />
                  Fijos ({previewChips.filter((c) => c.source === 'manual').length})
                </span>
                {selectedMenu.autoFillToMin && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm border border-dashed border-neutral-400 dark:border-white/30" />
                    Autocompletados ({previewChips.filter((c) => c.source === 'auto').length})
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className="shrink-0 rounded-lg bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F] px-3 py-1.5 text-xs font-medium">
                Todo
              </span>
              {previewChips.map((chip) => (
                <span
                  key={chip.id}
                  title={
                    chip.source === 'auto'
                      ? `${chip.reason || 'Recomendado'} · Consulta: ${chip.query}`
                      : `Fijo · Consulta: ${chip.query}`
                  }
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
                    chip.source === 'manual'
                      ? 'bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1]'
                      : 'border border-dashed border-neutral-300 bg-white text-[#606060] dark:border-white/20 dark:bg-[#141414] dark:text-[#CCCCCC]'
                  }`}
                >
                  {chip.label}
                </span>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
