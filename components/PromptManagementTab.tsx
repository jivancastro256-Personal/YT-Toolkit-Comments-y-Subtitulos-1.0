'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Sparkles,
  Plus,
  Search,
  Copy,
  Check,
  Edit3,
  Trash2,
  RotateCcw,
  Tag,
  AlertTriangle,
  FileCode,
  Layers,
  Terminal,
  Database,
  Download,
} from 'lucide-react';
import {
  INITIAL_DEFAULT_PROMPTS,
  StoredPrompt,
  fetchActivePauPromptIdFromSupabase,
  setActivePauPromptId,
  PRECONFIGURED_PROMPT_GROUPS,
  syncPromptLibraryWithSupabase,
  persistPromptInAllStores,
  deletePromptInAllStores,
  restorePromptInAllStores,
  mergeScriptIntelligencePrompts,
} from '@/lib/prompt-library';
import { ScriptIntelligencePublicConfig } from '@/lib/types';
import { readApiJson } from '@/lib/safe-fetch-json';
import {
  buildYouTubeScriptGasMarkdownKit,
  triggerTextFileDownload,
} from '@/lib/youtube-script-gas-export';
import { PromptEditorModal } from './PromptEditorModal';

export function PromptManagementTab() {
  const [prompts, setPrompts] = useState<StoredPrompt[]>(() => [...INITIAL_DEFAULT_PROMPTS]);
  const [scriptConfig, setScriptConfig] = useState<ScriptIntelligencePublicConfig | null>(null);
  const [activePauId, setActivePauId] = useState<string>('prompt-pau-v2');
  const [isLoadingPrompts, setIsLoadingPrompts] = useState<boolean>(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string>('all');
  const [editorPrompt, setEditorPrompt] = useState<StoredPrompt | null>(null);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [promptToDelete, setPromptToDelete] = useState<StoredPrompt | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    void (async () => {
      let loadedConfig: ScriptIntelligencePublicConfig | null = null;
      try {
        const res = await fetch('/api/script-intelligence/config', { cache: 'no-store' });
        if (res.ok) {
          loadedConfig = await readApiJson<ScriptIntelligencePublicConfig>(
            res,
            'Cargar prompts de Script Intelligence'
          );
        }
      } catch {
        // Silencioso si no hay respuesta del servidor
      }

      const [synced, activeId] = await Promise.all([
        syncPromptLibraryWithSupabase(loadedConfig),
        fetchActivePauPromptIdFromSupabase(),
      ]);
      if (isMounted) {
        if (loadedConfig) setScriptConfig(loadedConfig);
        setPrompts(synced);
        setActivePauId(activeId);
        setIsLoadingPrompts(false);
      }
    })();

    return () => {
      isMounted = false;
    };
  }, []);

  const showToast = (msg: string) => {
    setActionToast(msg);
    setTimeout(() => {
      setActionToast(null);
    }, 2800);
  };

  const handleSetActivePauPrompt = async (id: string) => {
    await setActivePauPromptId(id);
    setActivePauId(id);
    const target = prompts.find((p) => p.id === id);
    showToast(`"${target?.title || id} (${target?.version || 'v2.0'})" seleccionado como prompt de ejecución`);
  };

  // Grupos únicos disponibles
  const availableGroups = useMemo(() => {
    const fromPrompts = prompts.map((p) => p.group);
    return Array.from(new Set([...PRECONFIGURED_PROMPT_GROUPS, ...fromPrompts]));
  }, [prompts]);

  // Filtrar prompts
  const filteredPrompts = useMemo(() => {
    return prompts.filter((p) => {
      const matchesGroup =
        selectedGroup === 'all' || p.group.toLowerCase() === selectedGroup.toLowerCase();
      if (!matchesGroup) return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      return (
        p.title.toLowerCase().includes(q) ||
        p.group.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.promptText.toLowerCase().includes(q)
      );
    });
  }, [prompts, selectedGroup, searchQuery]);

  const handleOpenNewPrompt = () => {
    setEditorPrompt(null);
    setIsEditorOpen(true);
  };

  const handleOpenEdit = (prompt: StoredPrompt) => {
    setEditorPrompt(prompt);
    setIsEditorOpen(true);
  };

  const handleSavePrompt = async (saved: StoredPrompt) => {
    if (saved.scriptPromptId) {
      try {
        const res = await fetch('/api/script-intelligence/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            promptOverride: {
              id: saved.scriptPromptId,
              text: saved.promptText,
            },
          }),
        });
        if (res.ok) {
          const updatedCfg = await readApiJson<ScriptIntelligencePublicConfig>(
            res,
            'Sincronizar prompt de Script Intelligence'
          );
          setScriptConfig(updatedCfg);
          const merged = mergeScriptIntelligencePrompts(await persistPromptInAllStores(saved), updatedCfg);
          setPrompts([...merged]);
          showToast(`Prompt "${saved.title}" guardado en base de datos y activo en Script Intelligence`);
          return;
        }
      } catch {
        // Continuar guardando en Supabase si falla la sincronización con API del servidor
      }
    }

    const updated = await persistPromptInAllStores(saved);
    setPrompts([...updated]);
    showToast(
      saved.id === editorPrompt?.id
        ? `Prompt "${saved.title}" guardado en base de datos`
        : `Nuevo prompt "${saved.title}" guardado en base de datos`
    );
  };

  const handleConfirmDelete = async () => {
    if (!promptToDelete) return;
    const isPau = promptToDelete.id === 'prompt-pau-default';
    const updated = await deletePromptInAllStores(promptToDelete.id);
    setPrompts([...updated]);
    setPromptToDelete(null);
    showToast(
      isPau
        ? 'El contenido del Detector PAU se ha vaciado en blanco'
        : `Prompt "${promptToDelete.title}" eliminado`
    );
  };

  const handleRestoreDefault = async (id: string) => {
    const target = prompts.find((p) => p.id === id);
    if (target?.scriptPromptId) {
      try {
        const res = await fetch('/api/script-intelligence/config', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            promptOverride: {
              id: target.scriptPromptId,
              text: null,
            },
          }),
        });
        if (res.ok) {
          const updatedCfg = await readApiJson<ScriptIntelligencePublicConfig>(
            res,
            'Restaurar prompt de Script Intelligence'
          );
          setScriptConfig(updatedCfg);
          const serverItem = updatedCfg.prompts.find((p) => p.id === target.scriptPromptId);
          const updated = await restorePromptInAllStores(id, serverItem);
          setPrompts([...updated]);
          showToast(`Prompt "${target.title}" restaurado al archivo original`);
          return;
        }
      } catch {
        // Fallback local si no hay conexión
      }
    }

    const updated = await restorePromptInAllStores(id);
    setPrompts([...updated]);
    const restored = updated.find((p) => p.id === id);
    showToast(`Prompt "${restored?.title || id}" restaurado a versión de fábrica`);
  };

  const handleExportYouTubeScriptGas = () => {
    const kit = buildYouTubeScriptGasMarkdownKit(scriptConfig);
    triggerTextFileDownload(
      'youtube-script-gas-kit.md',
      kit,
      'text/markdown;charset=utf-8'
    );
    showToast('Paquete YouTube Script (Prompts 00, 2, 2.1, 2.2 + GAS) descargado');
  };

  const handleCopyPromptText = (prompt: StoredPrompt) => {
    if (typeof navigator !== 'undefined') {
      navigator.clipboard.writeText(prompt.promptText);
      setCopiedId(prompt.id);
      showToast(`Prompt "${prompt.title}" copiado al portapapeles`);
      setTimeout(() => {
        setCopiedId(null);
      }, 2000);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast de confirmación flotante */}
      {actionToast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2 rounded-2xl bg-[#1C1C1C] dark:bg-[#212121] text-white px-4 py-3 text-xs font-semibold shadow-xl border border-white/15 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Check className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>{actionToast}</span>
        </div>
      )}

      {/* Encabezado Principal */}
      <div className="rounded-3xl border border-black/[0.08] bg-[#F8F8F8] p-6 sm:p-8 dark:border-white/10 dark:bg-none dark:bg-[#181818] shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#0F0F0F] dark:bg-[#272727] text-white shadow-xs">
              <Terminal className="h-5 w-5" />
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Gestión de Prompts de IA
            </h2>
            <span className="text-xs text-[#606060] dark:text-[#AAAAAA] font-mono">
              ({prompts.length} disponibles)
            </span>
          </div>
          <p className="text-xs sm:text-sm text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
            Base de datos centralizada (Supabase + sincronización con el motor). Administra los prompts de Análisis PAU, los 8 prompts reales de Script Intelligence, Guiones, Miniaturas y Edición.
          </p>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
            <Database className="h-3.5 w-3.5" />
            <span>
              {isLoadingPrompts
                ? 'Sincronizando prompts desde Supabase (prompt_library)...'
                : 'Guardado en base de datos Supabase (prompt_library) · Conectado a ejecución real'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {scriptConfig && (
            <button
              type="button"
              onClick={handleExportYouTubeScriptGas}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#272727] hover:bg-[#F2F2F2] dark:hover:bg-[#3F3F3F] text-[#0F0F0F] dark:text-[#F1F1F1] px-4 py-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              title="Descargar los prompts 00, 2, 2.1 y 2.2 con plantilla para Google Apps Script (PDF)"
            >
              <Download className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
              <span>Exportar YouTube Script (GAS)</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenNewPrompt}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] dark:text-[#0F0F0F] text-white px-5 py-2.5 text-xs font-bold transition-all shadow-xs hover:shadow-md cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Crear Nuevo Prompt</span>
          </button>
        </div>
      </div>

      {/* Panel de Selección: Prompt Activo para Ejecución del Detector PAU */}
      <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-none dark:bg-[#181818] p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#0F0F0F] dark:bg-[#272727] text-white">
              <Sparkles className="h-3.5 w-3.5" />
            </span>
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Prompt Predeterminado para Ejecución PAU
            </h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
              <Check className="h-3 w-3" /> Activo en sistema
            </span>
          </div>
          <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
            Selecciona qué versión del detector evaluará los comentarios cuando pulses &quot;Analizar comentarios con IA&quot; en cualquier video.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <label className="text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] whitespace-nowrap">
            Ejecutar versión:
          </label>
          <select
            value={activePauId}
            onChange={(e) => handleSetActivePauPrompt(e.target.value)}
            className="rounded-xl border border-[#CCCCCC] bg-white dark:border-[#303030] dark:bg-[#121212] px-3.5 py-2 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] focus:border-[#1C62B9] focus:outline-none shadow-2xs cursor-pointer"
          >
            {prompts
              .filter((p) => p.group === 'Análisis PAU')
              .map((p) => (
                <option key={p.id} value={p.id} className="dark:bg-[#181818]">
                  {p.title} ({p.version || 'v1.0'}) {p.id === 'prompt-pau-v2' ? '— Recomendado' : ''}
                </option>
              ))}
          </select>
        </div>
      </div>

      {/* Barra de herramientas: Búsqueda y Filtros de Grupo */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Selector interactivo de grupos */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-full">
          <button
            type="button"
            onClick={() => setSelectedGroup('all')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
              selectedGroup === 'all'
                ? 'bg-[#0F0F0F] text-white shadow-2xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                : 'bg-[#F2F2F2] border border-transparent text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:border-white/10 dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
            }`}
          >
            Todos ({prompts.length})
          </button>
          {availableGroups.map((group) => {
            const count = prompts.filter((p) => p.group.toLowerCase() === group.toLowerCase()).length;
            const isActive = selectedGroup.toLowerCase() === group.toLowerCase();
            return (
              <button
                key={group}
                type="button"
                onClick={() => setSelectedGroup(group)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-[#0F0F0F] text-white shadow-2xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'bg-[#F2F2F2] border border-transparent text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-[#272727] dark:border-white/10 dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                }`}
              >
                {group} ({count})
              </button>
            );
          })}
        </div>

        {/* Buscador */}
        <div className="relative w-full md:w-72 shrink-0">
          <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-[#606060] dark:text-[#AAAAAA]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por título, texto o variable..."
            className="w-full rounded-full border border-[#CCCCCC] bg-white py-2 pl-9 pr-4 text-xs text-[#0F0F0F] placeholder-[#606060]/60 dark:placeholder-[#AAAAAA] focus:border-[#1C62B9] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] shadow-2xs font-medium"
          />
        </div>
      </div>

      {/* Grid de Tarjetas de Prompts */}
      {filteredPrompts.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-neutral-200 bg-[#F8F8F8] dark:border-white/15 dark:bg-[#181818] p-12 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] shadow-2xs border border-neutral-200 dark:border-white/10">
            <Layers className="h-6 w-6 text-[#0F0F0F] dark:text-[#3EA6FF]" />
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              No se encontraron prompts en este grupo
            </h3>
            <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md mx-auto">
              Prueba con otro término de búsqueda o crea un nuevo prompt para la categoría seleccionada.
            </p>
          </div>
          <button
            type="button"
            onClick={handleOpenNewPrompt}
            className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:hover:bg-[#D9D9D9] dark:text-[#0F0F0F] px-4.5 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Crear Prompt Nuevo</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredPrompts.map((p) => {
            const isPau = p.id === 'prompt-pau-default' || p.id === 'prompt-pau-v2' || p.id === 'prompt-pau-v1';
            const isPauGroup = p.group === 'Análisis PAU';
            const isActivePau = activePauId === p.id;
            const charCount = p.promptText.length;
            const variables = p.supportedVariables || [];

            return (
              <div
                key={p.id}
                className={`group rounded-2xl border bg-white p-5 hover:border-neutral-300 dark:bg-[#181818] dark:hover:border-white/20 transition-all shadow-xs hover:shadow-md flex flex-col justify-between ${
                  isActivePau
                    ? 'border-[#0F0F0F] ring-1 ring-[#0F0F0F]/20 dark:border-white/30 dark:ring-white/15'
                    : 'border-neutral-200 dark:border-white/10'
                }`}
              >
                <div className="space-y-3">
                  {/* Fila Superior: Grupo, Versión y Caracteres */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-[#0F0F0F] dark:text-[#3EA6FF] flex items-center gap-1">
                        <Tag className="h-3 w-3" />
                        <span>{p.group}</span>
                      </span>
                      {p.version && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#3EA6FF] border border-black/[0.08] dark:border-white/10">
                          {p.version}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-[#606060] dark:text-[#AAAAAA] font-mono">
                      {charCount.toLocaleString()} caracteres
                    </span>
                  </div>

                  {/* Estado de Ejecución para PAU */}
                  {isPauGroup && (
                    <div>
                      {isActivePau ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800">
                          <Check className="h-3 w-3" />
                          <span>✓ Seleccionado para ejecución</span>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleSetActivePauPrompt(p.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F0F0F] dark:text-[#3EA6FF] hover:text-white hover:bg-[#0F0F0F] dark:hover:bg-[#3F3F3F] bg-[#F2F2F2] dark:bg-[#272727] px-3 py-1 rounded-full border border-black/[0.08] dark:border-white/10 transition-colors cursor-pointer"
                        >
                          <span>Usar para ejecución</span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Estado e identificación para Script Intelligence */}
                  {p.scriptPromptId && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800">
                        <Check className="h-3 w-3" />
                        <span>Activo en Script Intelligence</span>
                      </span>
                      {p.scriptFileName && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#606060] dark:text-[#AAAAAA] bg-neutral-100 dark:bg-[#272727] px-2 py-0.5 rounded-md">
                          <FileCode className="h-3 w-3" />
                          <span>{p.scriptFileName}</span>
                        </span>
                      )}
                      {p.isCustomized && (
                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800">
                          Editado
                        </span>
                      )}
                    </div>
                  )}

                  {/* Título */}
                  <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading line-clamp-1">
                    {p.title}
                  </h3>

                  {/* Descripción de uso */}
                  <p className="text-xs text-[#606060] dark:text-[#AAAAAA] line-clamp-2 leading-relaxed">
                    {p.description || 'Sin descripción de uso.'}
                  </p>

                  {/* Variables dinámicas detectadas */}
                  {variables.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 pt-1">
                      {variables.map((v) => (
                        <span
                          key={v}
                          className="font-mono text-[10px] font-semibold text-[#0F0F0F] bg-[#F2F2F2] dark:text-[#3EA6FF] dark:bg-[#272727] rounded px-1.5 py-0.5 border border-black/[0.08] dark:border-white/10"
                        >
                          {v}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Vista previa del prompt */}
                  <div className="rounded-xl border border-neutral-200/70 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#121212] p-3 text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA] line-clamp-3 leading-relaxed select-none">
                    {p.promptText || <span className="italic text-red-500">Prompt vacío (en blanco)</span>}
                  </div>
                </div>

                {/* Acciones de la Tarjeta */}
                <div className="flex items-center justify-between pt-4 mt-4 border-t border-neutral-100 dark:border-white/10">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleCopyPromptText(p)}
                      title="Copiar texto del prompt"
                      className="flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-50 dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer shadow-2xs"
                    >
                      {copiedId === p.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>

                    {p.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => handleRestoreDefault(p.id)}
                        title="Restaurar a versión de fábrica"
                        className="rounded-lg p-1.5 text-[#606060] hover:text-[#0F0F0F] hover:bg-neutral-100 dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1] dark:hover:bg-[#272727] transition-colors cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(p)}
                      title="Editar prompt"
                      className="flex items-center gap-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-[#0F0F0F] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] dark:text-[#F1F1F1] px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>Editar</span>
                    </button>

                    {!p.scriptPromptId && (
                      <button
                        type="button"
                        onClick={() => setPromptToDelete(p)}
                        title={isPau ? 'Vaciar prompt a blanco' : 'Eliminar prompt'}
                        className="rounded-lg p-1.5 text-[#606060] hover:text-red-600 hover:bg-red-50 dark:text-[#AAAAAA] dark:hover:text-[#FF8983] dark:hover:bg-[#2A1517] transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal de Edición / Creación */}
      {isEditorOpen && (
        <PromptEditorModal
          isOpen={isEditorOpen}
          onClose={() => setIsEditorOpen(false)}
          prompt={editorPrompt}
          onSave={handleSavePrompt}
          onRestoreDefault={handleRestoreDefault}
          availableGroups={availableGroups}
        />
      )}

      {/* Modal Seguro de Confirmación de Eliminación */}
      {promptToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl space-y-4 dark:border-white/15 dark:bg-[#212121]">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600 dark:bg-[#2A1517] dark:text-[#FF8983]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  {promptToDelete.id === 'prompt-pau-default'
                    ? '¿Vaciar el Detector de Problemas PAU?'
                    : '¿Eliminar este prompt?'}
                </h4>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  {promptToDelete.id === 'prompt-pau-default'
                    ? 'Al ser el prompt base del sistema, su contenido se dejará completamente en blanco como solicitaste. Podrás restaurarlo en cualquier momento usando el botón de fábrica.'
                    : `Estás a punto de eliminar permanentemente "${promptToDelete.title}". Esta acción no se puede deshacer.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-neutral-100 dark:border-white/10">
              <button
                type="button"
                onClick={() => setPromptToDelete(null)}
                className="rounded-xl border border-neutral-200 bg-white px-4 py-2 text-xs font-semibold text-[#606060] hover:bg-neutral-100 hover:text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="rounded-xl bg-red-600 hover:bg-red-700 dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-4 py-2 text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                {promptToDelete.id === 'prompt-pau-default' ? 'Vaciar a blanco' : 'Eliminar prompt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
