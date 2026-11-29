'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  BrainCircuit,
  FileSpreadsheet,
  PenTool,
  Settings,
  ArrowRight,
  BookMarked,
  Clock,
  CheckCircle2,
  Sliders,
} from 'lucide-react';
import { getContentRepository } from '@/lib/repository';
import {
  ScriptIntelligencePublicConfig,
  ScriptStructureRecord,
  ScriptWorkspaceDoc,
} from '@/lib/types';
import { formatDateSafe } from '@/lib/youtube';
import { readApiJson } from '@/lib/safe-fetch-json';
import { syncPromptLibraryWithSupabase } from '@/lib/prompt-library';
import { Phase1StructuresView } from './script-intelligence/Phase1StructuresView';
import { Phase2FormatterView } from './script-intelligence/Phase2FormatterView';
import { Phase3CreatorView } from './script-intelligence/Phase3CreatorView';
import { StructuresLibraryView } from './script-intelligence/StructuresLibraryView';
import { ScriptIntelligenceSettings } from './script-intelligence/ScriptIntelligenceSettings';

type ModuleSubView = 'dashboard' | 'phase1' | 'library' | 'phase2' | 'phase3' | 'settings';

export function ScriptIntelligenceTab() {
  const repository = getContentRepository();

  const [subView, setSubView] = useState<ModuleSubView>('dashboard');
  const [config, setConfig] = useState<ScriptIntelligencePublicConfig | null>(null);
  const [structures, setStructures] = useState<ScriptStructureRecord[]>([]);
  const [phase2Docs, setPhase2Docs] = useState<ScriptWorkspaceDoc[]>([]);
  const [phase3Docs, setPhase3Docs] = useState<ScriptWorkspaceDoc[]>([]);
  const [selectedRecord, setSelectedRecord] = useState<ScriptStructureRecord | null>(null);
  const [selectedPhase2Doc, setSelectedPhase2Doc] = useState<ScriptWorkspaceDoc | null>(null);
  const [phase3StructureId, setPhase3StructureId] = useState<string | null>(null);
  const [phase1LoadKey, setPhase1LoadKey] = useState(0);

  useEffect(() => {
    let isMounted = true;
    void (async () => {
      try {
        const [cfgRes, list, docs2, docs3] = await Promise.all([
          fetch('/api/script-intelligence/config', { cache: 'no-store' }).catch(() => null),
          repository.getAllScriptStructures().catch(() => [] as ScriptStructureRecord[]),
          repository.getAllScriptWorkspaceDocs('phase2').catch(() => [] as ScriptWorkspaceDoc[]),
          repository.getAllScriptWorkspaceDocs('phase3').catch(() => [] as ScriptWorkspaceDoc[]),
        ]);
        if (!isMounted) return;
        if (cfgRes && cfgRes.ok) {
          const data = await readApiJson<ScriptIntelligencePublicConfig>(
            cfgRes,
            'Configuración de Script Intelligence'
          );
          if (isMounted) {
            setConfig(data);
            void syncPromptLibraryWithSupabase(data);
          }
        }
        if (isMounted) {
          setStructures(list);
          setPhase2Docs(docs2);
          setPhase3Docs(docs3);
        }
      } catch {
        // Silencioso en carga inicial
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [repository]);

  const refreshLibrary = useCallback(async () => {
    try {
      const [list, docs2, docs3] = await Promise.all([
        repository.getAllScriptStructures(),
        repository.getAllScriptWorkspaceDocs('phase2'),
        repository.getAllScriptWorkspaceDocs('phase3'),
      ]);
      setStructures(list);
      setPhase2Docs(docs2);
      setPhase3Docs(docs3);
    } catch {
      // Silencioso
    }
  }, [repository]);

  const handleSavePhase2Doc = async (doc: ScriptWorkspaceDoc) => {
    await repository.saveScriptWorkspaceDoc(doc);
    setSelectedPhase2Doc(doc);
    await refreshLibrary();
  };

  const handleDeletePhase2Doc = async (id: string) => {
    await repository.deleteScriptWorkspaceDoc(id);
    if (selectedPhase2Doc?.id === id) {
      setSelectedPhase2Doc(null);
    }
    await refreshLibrary();
  };

  const handleSavePhase3Doc = async (doc: ScriptWorkspaceDoc) => {
    await repository.saveScriptWorkspaceDoc(doc);
    await refreshLibrary();
  };

  const handleDeletePhase3Doc = async (id: string) => {
    await repository.deleteScriptWorkspaceDoc(id);
    await refreshLibrary();
  };

  const handleSaveStructure = async (record: ScriptStructureRecord) => {
    await repository.saveScriptStructure(record);
    setSelectedRecord(record);
    await refreshLibrary();
  };

  const handleDuplicateStructure = async (record: ScriptStructureRecord) => {
    const now = Date.now();
    const copy: ScriptStructureRecord = {
      ...record,
      id: `struct_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${record.name} (Copia)`,
      status: 'draft',
      versionNumber: 1,
      versionLabel: 'v1.0',
      revisionHistory: [
        {
          versionLabel: 'v1.0',
          timestamp: now,
          note: `Duplicada desde ${record.name} (${record.versionLabel})`,
        },
      ],
      createdAt: now,
      updatedAt: now,
    };
    await repository.saveScriptStructure(copy);
    await refreshLibrary();
  };

  const handleToggleArchiveStructure = async (record: ScriptStructureRecord) => {
    const nextStatus = record.status === 'archived' ? 'draft' : 'archived';
    await repository.saveScriptStructure({
      ...record,
      status: nextStatus,
      updatedAt: Date.now(),
    });
    await refreshLibrary();
  };

  const handleDeleteStructure = async (id: string) => {
    await repository.deleteScriptStructure(id);
    if (selectedRecord?.id === id) {
      setSelectedRecord(null);
    }
    await refreshLibrary();
  };

  const activeProvider = config?.activeProvider || 'openai';
  const activeModel = config?.modelsByProvider[activeProvider] || 'gpt-4.1';
  const approvedCount = structures.filter((s) => s.status === 'approved').length;

  return (
    <div className="space-y-6">
      {/* Barra superior del módulo */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'dashboard', label: 'Panel general' },
              { id: 'phase1', label: '1. Estructuras' },
              { id: 'library', label: `Biblioteca (${structures.length})` },
              { id: 'phase2', label: '2. Formatear guion' },
              { id: 'phase3', label: '3. Crear guion' },
              { id: 'settings', label: 'Configuración' },
            ] as Array<{ id: ModuleSubView; label: string }>
          ).map((nav) => {
            const active = subView === nav.id;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={() => {
                  if (nav.id === 'phase1' && subView !== 'phase1') {
                    // Conservar selectedRecord si ya venía de uno, o iniciar limpio si se quiere
                  }
                  setSubView(nav.id);
                }}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#0F0F0F] text-white dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                    : 'text-[#606060] dark:text-[#AAAAAA] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] hover:text-[#0F0F0F] dark:hover:text-[#F1F1F1]'
                }`}
              >
                {nav.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setSubView('settings')}
          className="inline-flex items-center gap-2 text-xs text-[#606060] dark:text-[#AAAAAA] hover:text-[#0F0F0F] dark:hover:text-white cursor-pointer"
          title="Cambiar proveedor, modelo o claves API"
        >
          <Sliders className="h-3.5 w-3.5 text-[#0F0F0F] dark:text-[#F1F1F1]" />
          <span className="font-semibold uppercase">{activeProvider}</span>
          <span className="font-mono text-[11px]">{activeModel}</span>
        </button>
      </div>

      {/* DASHBOARD PRINCIPAL: 3 TARJETAS DE FASES + ACCESO A CONFIGURACIÓN */}
      {subView === 'dashboard' && (
        <div className="space-y-6">
          <div className="space-y-1">
            <h1 className="text-2xl font-bold tracking-tight text-[#0F0F0F] dark:text-white font-heading">
              Script Intelligence
            </h1>
            <p className="text-sm text-[#606060] dark:text-[#AAAAAA] max-w-2xl">
              Sistema por fases para analizar la arquitectura persuasiva de guiones de referencia, refinar transcripciones y crear guiones nuevos manteniendo fidelidad y autoría.
            </p>
          </div>

          {/* 3 Tarjetas de Fases (nombres alineados con los prompts) */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Tarjeta 1: Fase 1 — Script Intelligence */}
            <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 flex flex-col justify-between gap-5 hover:border-neutral-300 dark:hover:border-white/25 transition-colors">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-10 w-10 rounded-xl bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center justify-center">
                    <BrainCircuit className="h-5 w-5" />
                  </div>
                  <span className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                    Fase 1 · Prompt 1
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Script Intelligence — Estructuras
                  </h2>
                  <p className="text-xs leading-relaxed text-[#606060] dark:text-[#AAAAAA]">
                    Extrae la estructura narrativa y persuasiva de un guion de YouTube (Guion A), edítala o pide ajustes a la IA, valídala y guárdala en la biblioteca.
                  </p>
                </div>

                <div className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA] pt-1">
                  {structures.length} guardadas · {approvedCount} aprobadas
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-neutral-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setSubView('phase1')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Abrir Fase 1</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('library')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-full border border-neutral-200 dark:border-white/10 px-3.5 py-2 text-xs font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:bg-[#F2F2F2] dark:hover:bg-[#272727] cursor-pointer whitespace-nowrap"
                >
                  <BookMarked className="h-3.5 w-3.5" />
                  <span>Biblioteca</span>
                </button>
              </div>
            </div>

            {/* Tarjeta 2: Fase 2 — Script Formatter & Refiner */}
            <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 flex flex-col justify-between gap-5 hover:border-neutral-300 dark:hover:border-white/25 transition-colors">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-10 w-10 rounded-xl bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center justify-center">
                    <FileSpreadsheet className="h-5 w-5" />
                  </div>
                  <span className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                    Fase 2 · Prompts 2, 2.1, 2.2 y 2.3
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Formatter, Refiner, Persuader &amp; Avatar — Formatear guion
                  </h2>
                  <p className="text-xs leading-relaxed text-[#606060] dark:text-[#AAAAAA]">
                    Convierte transcripciones en documentos editoriales (Prompt 2), refina lectura (2.1), pule en versión persuasiva (2.2) y extrae el Avatar ideal (2.3).
                  </p>
                </div>

                <div className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA] pt-1">
                  {phase2Docs.length} documentos guardados · pipeline 2 → 2.1 → 2.2 / 2.3 activo
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-neutral-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setSubView('phase2')}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  <span>Abrir Fase 2</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Tarjeta 3: Fase 3 — Script Replicator & Polisher */}
            <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 flex flex-col justify-between gap-5 hover:border-neutral-300 dark:hover:border-white/25 transition-colors">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="h-10 w-10 rounded-xl bg-[#F2F2F2] dark:bg-[#272727] text-[#0F0F0F] dark:text-[#F1F1F1] flex items-center justify-center">
                    <PenTool className="h-5 w-5" />
                  </div>
                  <span className="text-[11px] font-mono text-[#606060] dark:text-[#AAAAAA]">
                    Fase 3 · Prompts 3 y 3.1
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Script Replicator &amp; Polisher — Crear guion
                  </h2>
                  <p className="text-xs leading-relaxed text-[#606060] dark:text-[#AAAAAA]">
                    Aplica una Ficha de Estructura aprobada sobre un Contenido B nuevo y pule el guion hablado final con marcas interactivas <code className="font-mono">(CAMBIAR)</code> y <code className="font-mono">(OPCIONAL)</code>.
                  </p>
                </div>

                <div className="text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA] pt-1">
                  {phase3Docs.length} guiones creados · pipeline 3 → 3.1 activo
                </div>
              </div>

              <div className="flex items-center gap-2 pt-2 border-t border-neutral-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={() => setSubView('phase3')}
                  className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-3.5 py-2 text-xs font-bold text-white transition-colors cursor-pointer"
                >
                  <span>Abrir Fase 3</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Tira inferior: Estructuras recientes + Acceso directo a Configuración */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                  Estructuras recientes en biblioteca
                </h3>
                <button
                  type="button"
                  onClick={() => setSubView('library')}
                  className="text-xs font-semibold text-[#065FD4] dark:text-[#3EA6FF] hover:underline cursor-pointer"
                >
                  Ver todas ({structures.length})
                </button>
              </div>

              {structures.length === 0 ? (
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] py-2">
                  Aún no has guardado ninguna Ficha de Estructura. Empieza en <strong>Abrir Fase 1</strong> subiendo un archivo o pegando una transcripción.
                </p>
              ) : (
                <div className="divide-y divide-neutral-100 dark:divide-white/10">
                  {structures.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedRecord(item);
                          setPhase1LoadKey((k) => k + 1);
                          setSubView('phase1');
                        }}
                        className="font-semibold text-[#0F0F0F] dark:text-[#F1F1F1] hover:text-[#065FD4] dark:hover:text-[#3EA6FF] truncate text-left cursor-pointer"
                      >
                        {item.name}
                      </button>
                      <div className="flex items-center gap-3 shrink-0 text-[11px] font-mono tabular-nums text-[#606060] dark:text-[#AAAAAA]">
                        <span
                          className={`inline-flex items-center gap-1 font-sans font-semibold ${
                            item.status === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {item.status === 'approved' ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {item.status === 'approved' ? 'Aprobada' : 'Borrador'}
                        </span>
                        <span>{item.versionLabel}</span>
                        <span>{formatDateSafe(item.updatedAt)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Tarjeta compacta de Configuración */}
            <div className="rounded-2xl border border-neutral-200 dark:border-white/10 bg-white dark:bg-[#181818] p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Settings className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-white font-heading">
                    Configuración del motor
                  </h3>
                </div>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA]">
                  Administra OpenAI (predeterminado), DeepSeek o Gemini integrado, claves API enmascaradas en servidor y los 8 prompts cargados.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubView('settings')}
                className="inline-flex items-center justify-center gap-1.5 rounded-full border border-neutral-200 dark:border-white/10 hover:bg-[#F2F2F2] dark:bg-[#272727] dark:hover:bg-[#3F3F3F] px-3.5 py-2 text-xs font-bold text-[#0F0F0F] dark:text-white cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Abrir Configuración</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FASE 1: ESTRUCTURAS (siempre montada para no perder trabajo al cambiar a Configuración o Biblioteca) */}
      <div className={subView === 'phase1' ? 'block' : 'hidden'}>
        <Phase1StructuresView
          key={`phase1-${phase1LoadKey}`}
          config={config}
          initialRecord={selectedRecord}
          libraryCount={structures.length}
          onSaveRecord={handleSaveStructure}
          onOpenLibrary={() => setSubView('library')}
          onOpenSettings={() => setSubView('settings')}
        />
      </div>

      {/* BIBLIOTECA */}
      {subView === 'library' && (
        <StructuresLibraryView
          structures={structures}
          onOpenStructure={(rec) => {
            setSelectedRecord(rec);
            setPhase1LoadKey((k) => k + 1);
            setSubView('phase1');
          }}
          onUseInPhase3={(rec) => {
            setPhase3StructureId(rec.id);
            setSubView('phase3');
          }}
          onDuplicateStructure={handleDuplicateStructure}
          onToggleArchiveStructure={handleToggleArchiveStructure}
          onDeleteStructure={handleDeleteStructure}
          onCreateNew={() => {
            setSelectedRecord(null);
            setPhase1LoadKey((k) => k + 1);
            setSubView('phase1');
          }}
        />
      )}

      {/* CONFIGURACIÓN */}
      {subView === 'settings' && (
        <ScriptIntelligenceSettings
          key={config ? 'ready' : 'loading'}
          config={config}
          onConfigUpdated={(updated) => setConfig(updated)}
          onBack={() => setSubView('dashboard')}
        />
      )}

      {/* FASE 2: FORMATEAR GUION (siempre montada para no perder la transcripción al cambiar a Configuración) */}
      <div className={subView === 'phase2' ? 'block' : 'hidden'}>
        <Phase2FormatterView
          key="phase2-workspace"
          config={config}
          savedDocs={phase2Docs}
          initialDoc={selectedPhase2Doc}
          onSaveDoc={handleSavePhase2Doc}
          onDeleteDoc={handleDeletePhase2Doc}
          onOpenSettings={() => setSubView('settings')}
        />
      </div>

      {/* FASE 3: CREAR GUION (siempre montada para no perder el guion o marcas al cambiar de vista) */}
      <div className={subView === 'phase3' ? 'block' : 'hidden'}>
        <Phase3CreatorView
          key="phase3-workspace"
          config={config}
          structures={structures}
          selectedStructureId={phase3StructureId}
          onSelectStructureId={setPhase3StructureId}
          savedDocs={phase3Docs}
          onSaveDoc={handleSavePhase3Doc}
          onDeleteDoc={handleDeletePhase3Doc}
          onOpenLibrary={() => setSubView('library')}
          onOpenSettings={() => setSubView('settings')}
        />
      </div>
    </div>
  );
}
