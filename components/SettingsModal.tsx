'use client';

import React, { useState, useEffect } from 'react';
import { X, Key, Database, Copy, Check, Shield, Palette, Sparkles, RotateCcw, AlertCircle } from 'lucide-react';
import { SUPABASE_SCHEMA_SQL } from '@/lib/supabase-schema';
import { DEFAULT_PAU_DETECTOR_PROMPT } from '@/lib/pau-prompt';
import { getContentRepository } from '@/lib/repository';
import { persistPromptInAllStores, syncPromptLibraryWithSupabase } from '@/lib/prompt-library';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  apiKey: string;
  onSaveApiKey: (key: string) => void;
  theme: string;
  onChangeTheme: (theme: string) => void;
  autoAnalyze: boolean;
  onToggleAutoAnalyze: (value: boolean) => void;
}

export function SettingsModal({
  isOpen,
  onClose,
  apiKey,
  onSaveApiKey,
  theme,
  onChangeTheme,
}: SettingsModalProps) {
  const [tempApiKey, setTempApiKey] = useState(apiKey);
  const [copiedSql, setCopiedSql] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'preferences' | 'prompts' | 'supabase'>('preferences');

  // Estado del Prompt PAU persistente en Supabase
  const [pauPrompt, setPauPrompt] = useState<string>(DEFAULT_PAU_DETECTOR_PROMPT);
  const [savedPromptSuccess, setSavedPromptSuccess] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    void (async () => {
      const repo = getContentRepository();
      const stored = await repo.getSetting<string>('pau_detector_prompt');
      if (mounted && stored && stored.trim().length > 50) {
        setPauPrompt(stored);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSavePrompt = async () => {
    const repo = getContentRepository();
    await repo.setSetting('pau_detector_prompt', pauPrompt);
    const list = await syncPromptLibraryWithSupabase();
    const activeId = (await repo.getSetting<string>('active_pau_prompt_id')) || 'prompt-pau-v2';
    const target = list.find((p) => p.id === activeId) || list.find((p) => p.id === 'prompt-pau-v2');
    if (target) {
      await persistPromptInAllStores({
        ...target,
        promptText: pauPrompt,
        updatedAt: Date.now(),
      });
    }
    setSavedPromptSuccess(true);
    setTimeout(() => setSavedPromptSuccess(false), 2500);
  };

  const handleRestoreDefaultPrompt = async () => {
    setPauPrompt(DEFAULT_PAU_DETECTOR_PROMPT);
    const repo = getContentRepository();
    await repo.setSetting('pau_detector_prompt', DEFAULT_PAU_DETECTOR_PROMPT);
    const list = await syncPromptLibraryWithSupabase();
    const activeId = (await repo.getSetting<string>('active_pau_prompt_id')) || 'prompt-pau-v2';
    const target = list.find((p) => p.id === activeId) || list.find((p) => p.id === 'prompt-pau-v2');
    if (target) {
      await persistPromptInAllStores({
        ...target,
        promptText: DEFAULT_PAU_DETECTOR_PROMPT,
        updatedAt: Date.now(),
      });
    }
    setSavedPromptSuccess(true);
    setTimeout(() => setSavedPromptSuccess(false), 2500);
  };

  const handleSavePreferences = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveApiKey(tempApiKey.trim());
    onClose();
  };

  const handleCopySql = () => {
    navigator.clipboard.writeText(SUPABASE_SCHEMA_SQL);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl rounded-2xl border border-neutral-200 bg-white p-6 shadow-2xl space-y-6 max-h-[90vh] flex flex-col dark:border-white/15 dark:bg-[#212121]">
        {/* Encabezado */}
        <div className="flex items-center justify-between border-b border-neutral-100 dark:border-white/10 pb-4">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
              Configuración del Toolkit
            </h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#606060] hover:bg-neutral-100 hover:text-[#0F0F0F] dark:text-[#AAAAAA] dark:hover:bg-[#3F3F3F] dark:hover:text-[#F1F1F1] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Selector de subpestañas */}
        <div className="flex items-center gap-1.5 border-b border-neutral-100 dark:border-white/10 pb-2.5 overflow-x-auto">
          <button
            onClick={() => setActiveSubTab('preferences')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all whitespace-nowrap ${
              activeSubTab === 'preferences'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-transparent dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
            }`}
          >
            Preferencias Locales
          </button>
          <button
            onClick={() => setActiveSubTab('prompts')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeSubTab === 'prompts'
                ? 'bg-[#0F0F0F] text-white shadow-xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-transparent dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Configuración de Prompts (PAU)</span>
          </button>
          <button
            onClick={() => setActiveSubTab('supabase')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all flex items-center gap-1.5 whitespace-nowrap ${
              activeSubTab === 'supabase'
                ? 'bg-[#0F0F0F] text-white shadow-2xs dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                : 'bg-[#F2F2F2] text-[#0F0F0F] hover:bg-[#E5E5E5] dark:bg-transparent dark:text-[#AAAAAA] dark:hover:text-[#F1F1F1]'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>Migración a Supabase (SQL DDL)</span>
          </button>
        </div>

        {/* Contenido de la subpestaña activa */}
        <div className="flex-1 overflow-y-auto pr-1">
          {activeSubTab === 'preferences' ? (
            <form onSubmit={handleSavePreferences} className="space-y-5">
              {/* Tema visual */}
              <div className="space-y-2.5 rounded-2xl border border-neutral-200/90 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#181818] p-4.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  <Palette className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF]" />
                  <span>Tema de la interfaz</span>
                </div>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  Elige entre el estilo claro oficial tipo YouTube o el modo oscuro cinematográfico.
                </p>
                <div className="flex items-center gap-2.5 pt-1">
                  {[
                    { id: 'light', label: 'Modo Claro (YouTube)' },
                    { id: 'dark', label: 'Modo Oscuro' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onChangeTheme(t.id)}
                      className={`px-4 py-2 rounded-full border text-xs font-semibold transition-all shadow-2xs ${
                        theme === t.id
                          ? 'border-[#0F0F0F] bg-[#0F0F0F] text-white dark:border-[#F1F1F1] dark:bg-[#F1F1F1] dark:text-[#0F0F0F]'
                          : 'border-neutral-200 bg-white text-[#606060] hover:text-[#0F0F0F] hover:border-neutral-300 dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* YouTube Data API Key opcional */}
              <div className="space-y-2.5 rounded-2xl border border-neutral-200/90 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#181818] p-4.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                  <Key className="h-4 w-4 text-[#0F0F0F] dark:text-[#F1F1F1]" />
                  <span>Clave de YouTube Data API v3 (Opcional)</span>
                </div>
                <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                  El toolkit funciona perfectamente de forma gratuita con endpoints públicos. Si deseas acceder a cuotas de consulta muy elevadas o estadísticas avanzadas, puedes ingresar tu propia clave de Google Cloud Console.
                </p>
                <input
                  type="password"
                  value={tempApiKey}
                  onChange={(e) => setTempApiKey(e.target.value)}
                  placeholder="AIzaSy..."
                  className="w-full rounded-xl border border-neutral-200 bg-white px-3.5 py-2.5 text-xs text-[#0F0F0F] font-mono placeholder-[#606060]/60 focus:border-[#0F0F0F] focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:placeholder-[#AAAAAA] dark:focus:border-[#1C62B9] shadow-2xs"
                />
                <p className="text-[11px] text-[#606060] dark:text-[#AAAAAA]">
                  Esta clave se almacena de forma persistente en tu tabla app_settings de Supabase.
                </p>
              </div>

              {/* Guardar cambios */}
              <div className="flex items-center justify-end gap-3 pt-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-full border border-neutral-200 bg-white px-4 py-2.5 text-xs font-semibold text-[#606060] hover:bg-neutral-100 hover:text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors"
                >
                  Cerrar
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] px-5 py-2.5 text-xs font-semibold text-white shadow-xs hover:shadow-md transition-all"
                >
                  Guardar Preferencias
                </button>
              </div>
            </form>
          ) : activeSubTab === 'prompts' ? (
            <div className="space-y-4">
              {/* Información del Prompt PAU */}
              <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8F8] p-4 space-y-2 dark:border-white/10 dark:bg-[#181818]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                    <Sparkles className="h-4 w-4 text-[#0F0F0F] dark:text-[#3EA6FF]" />
                    <span>Prompt: “Detector de Problemas Urgentes PAU”</span>
                  </div>
                  <span className="text-[11px] px-2.5 py-0.5 rounded-full font-semibold bg-white text-[#0F0F0F] border border-black/[0.1] shadow-2xs dark:bg-[#272727] dark:text-[#3EA6FF] dark:border-white/10">
                    Guardado persistente
                  </span>
                </div>
                <p className="text-xs text-[#0F0F0F]/80 dark:text-[#AAAAAA] leading-relaxed">
                  Este prompt se envía a Gemini al presionar <strong>“✨ Analizar comentarios con IA”</strong> en la ficha de un video. Reemplaza dinámicamente el marcador <code className="font-mono bg-white dark:bg-[#121212] px-1 py-0.5 rounded text-[#0F0F0F] dark:text-[#3EA6FF] font-bold">{`{{COMENTARIOS}}`}</code> por los comentarios ya limpios y ordenados por likes.
                </p>
                <div className="flex items-center gap-2 pt-1 text-[11px]">
                  {pauPrompt.includes('{{COMENTARIOS}}') ? (
                    <span className="flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                      <Check className="h-3.5 w-3.5" /> Marcador {`{{COMENTARIOS}}`} detectado correctamente
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium">
                      <AlertCircle className="h-3.5 w-3.5" /> Marcador no encontrado: los comentarios se anexarán automáticamente al final.
                    </span>
                  )}
                </div>
              </div>

              {/* Editor del Prompt */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[#606060] dark:text-[#AAAAAA]">
                  <span className="font-semibold">Cuerpo del Prompt (Editable)</span>
                  <span className="font-mono text-[11px]">{pauPrompt.length.toLocaleString()} caracteres</span>
                </div>
                <textarea
                  value={pauPrompt}
                  onChange={(e) => setPauPrompt(e.target.value)}
                  rows={14}
                  placeholder="Pega aquí tu prompt..."
                  className="w-full rounded-2xl border border-neutral-200 bg-[#FAFAFA] p-4 text-xs font-mono text-[#0F0F0F] leading-relaxed placeholder-[#606060]/60 dark:placeholder-[#AAAAAA] focus:border-[#0F0F0F] focus:bg-white focus:outline-none dark:border-[#303030] dark:bg-[#121212] dark:text-[#F1F1F1] dark:focus:border-[#1C62B9] shadow-inner resize-y"
                  spellCheck={false}
                />
              </div>

              {/* Barra de Acciones del Prompt */}
              <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-white/10">
                <button
                  type="button"
                  onClick={handleRestoreDefaultPrompt}
                  className="flex items-center gap-1.5 rounded-full border border-neutral-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#606060] hover:bg-neutral-100 hover:text-[#0F0F0F] dark:border-white/10 dark:bg-[#272727] dark:text-[#AAAAAA] dark:hover:text-[#FF8983] dark:hover:bg-[#3F3F3F] transition-colors shadow-2xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restaurar prompt por defecto</span>
                </button>

                <div className="flex items-center gap-3">
                  {savedPromptSuccess && (
                    <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 animate-pulse">
                      <Check className="h-4 w-4" /> ¡Guardado con éxito!
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleSavePrompt}
                    className="flex items-center gap-1.5 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#CC0000] dark:hover:bg-[#B00000] text-white px-5 py-2 text-xs font-semibold shadow-xs hover:shadow-md transition-all"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Guardar Prompt</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4.5 space-y-2 dark:border-emerald-900/40 dark:bg-emerald-950/20">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 font-heading">
                  <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Capa de Acceso a Datos lista para Supabase</span>
                </div>
                <p className="text-xs text-emerald-900/80 dark:text-[#AAAAAA] leading-relaxed">
                  Hemos conectado la lógica de datos mediante <code className="font-semibold text-emerald-800 dark:text-emerald-300">IContentRepository</code> hacia Supabase. Copia y ejecuta este script SQL en el Editor SQL de tu panel para crear las 16 tablas completas (incluyendo <code className="font-semibold text-emerald-800 dark:text-emerald-300">watch_history</code>, <code className="font-semibold text-emerald-800 dark:text-emerald-300">app_settings</code>, <code className="font-semibold text-emerald-800 dark:text-emerald-300">pau_video_states</code> y <code className="font-semibold text-emerald-800 dark:text-emerald-300">mobile_player_skins</code>) con sus llaves foráneas y RLS desactivado temporalmente para pruebas.
                </p>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-medium text-[#606060] dark:text-[#AAAAAA]">supabase_schema.sql</span>
                <button
                  onClick={handleCopySql}
                  className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F0F0F] hover:bg-[#FAFAFA] dark:border-white/10 dark:bg-[#272727] dark:text-[#F1F1F1] dark:hover:bg-[#3F3F3F] transition-colors shadow-2xs"
                >
                  {copiedSql ? <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedSql ? 'Copiado al portapapeles' : 'Copiar SQL DDL'}</span>
                </button>
              </div>

              <div className="rounded-2xl border border-neutral-200 bg-[#FAFAFA] dark:border-white/10 dark:bg-[#121212] p-4 max-h-72 overflow-y-auto">
                <pre className="font-mono text-[11px] text-[#0F0F0F] dark:text-[#F1F1F1] leading-relaxed">
                  {SUPABASE_SCHEMA_SQL}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
