'use client';

import React, { useState, useEffect, useCallback, useSyncExternalStore } from 'react';
import { Sidebar, TabType } from '@/components/Sidebar';
import { useMobileMiniPlayer } from '@/components/MobileMiniPlayerContext';
import { Navbar } from '@/components/Navbar';
import { RepurposingStudioTab } from '@/components/RepurposingStudioTab';
import { LibraryTab } from '@/components/LibraryTab';
import { YouTubeSearchTab } from '@/components/YouTubeSearchTab';
import { ChannelDashboard } from '@/components/ChannelDashboard';
import { FavoritesTab } from '@/components/FavoritesTab';
import { DownloadsHubTab } from '@/components/DownloadsHubTab';
import { PlaylistsTab } from '@/components/PlaylistsTab';
import { YouTubeWatchViewer } from '@/components/YouTubeWatchViewer';
import { SettingsDashboardView } from '@/components/SettingsDashboardView';
import { PromptManagementTab } from '@/components/PromptManagementTab';
import { PromptOutputsTab } from '@/components/PromptOutputsTab';
import { ScriptIntelligenceTab } from '@/components/ScriptIntelligenceTab';
import { getContentRepository } from '@/lib/repository';
import { recordAppError } from '@/lib/error-logger';
import { readApiJson } from '@/lib/safe-fetch-json';
import {
  YouTubeVideoMetadata,
  VideoTranscript,
  GeneratedContentItem,
  StorageEstimateInfo,
  VideoCommentsData,
  ChannelDetails,
  YouTubeSearchResultItem,
} from '@/lib/types';
import {
  useSupabaseSettingString,
  useSupabaseSettingBoolean,
} from '@/lib/useSupabaseSettings';
import {
  Search,
  Sparkles,
  Loader2,
} from 'lucide-react';

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<TabType>('search');
  const [resetSearchSignal, setResetSearchSignal] = useState(0);
  const [pendingQuickSearch, setPendingQuickSearch] = useState<{
    query: string;
    nonce: number;
  } | null>(null);

  const [metadata, setMetadata] = useState<YouTubeVideoMetadata | null>(null);
  const [transcript, setTranscript] = useState<VideoTranscript | null>(null);
  const [commentsData, setCommentsData] = useState<VideoCommentsData | null>(null);
  const [activeWatchVideo, setActiveWatchVideo] = useState<YouTubeSearchResultItem | null>(null);

  const [savedVideos, setSavedVideos] = useState<YouTubeVideoMetadata[]>([]);
  const [savedAiDrafts, setSavedAiDrafts] = useState<GeneratedContentItem[]>([]);
  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo>({
    quotaBytes: 0,
    usageBytes: 0,
    percentageUsed: 0,
    quotaFormatted: 'Calculando...',
    usageFormatted: '0 B',
  });

  const [isLoading, setIsLoading] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Estados de Canal / Usuario (renderizado dentro del Buscador unificado #1)
  const [activeChannel, setActiveChannel] = useState<ChannelDetails | null>(null);
  const [isChannelLoading, setIsChannelLoading] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  // Preferencias persistentes en Supabase (app_settings) separadas por dispositivo: móvil oscuro / escritorio claro
  const [apiKey, setApiKey] = useSupabaseSettingString('yt_api_key', '');
  const [mobileTheme, setMobileTheme] = useSupabaseSettingString('yt_theme_mobile', 'dark');
  const [desktopTheme, setDesktopTheme] = useSupabaseSettingString('yt_theme_desktop', 'light');
  const [autoAnalyze, setAutoAnalyze] = useSupabaseSettingBoolean('yt_auto_analyze', true);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useSupabaseSettingBoolean(
    'yt_sidebar_collapsed',
    false
  );

  const isMobileViewport = useSyncExternalStore(
    (cb) => {
      if (typeof window === 'undefined') return () => {};
      const mq = window.matchMedia('(max-width: 767px)');
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => (typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false),
    () => false
  );

  const theme = isMobileViewport ? mobileTheme : desktopTheme;

  const miniPlayer = useMobileMiniPlayer();
  const clearMinimized = miniPlayer?.clearMinimized;
  const registerExpandHandler = miniPlayer?.registerExpandHandler;

  useEffect(() => {
    if (!registerExpandHandler) return;
    return registerExpandHandler((video) => {
      setActiveWatchVideo(video);
    });
  }, [registerExpandHandler]);

  const repository = getContentRepository();

  // Sincronizar clase dark y colorScheme sin parpadeo
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.documentElement.style.colorScheme = 'dark';
    } else {
      document.documentElement.classList.remove('dark');
      document.documentElement.style.colorScheme = 'light';
    }
  }, [theme]);

  // Capturar errores globales de ejecución y promesas no controladas para Registro de errores
  useEffect(() => {
    const onWindowError = (event: ErrorEvent) => {
      void recordAppError({
        source: event.filename ? `JS · ${event.filename.split('/').pop()}` : 'Ejecución JS',
        errorCode: 'ERR-JS',
        message: event.message || 'Error de ejecución en el navegador',
        details: event.error?.stack || `Línea ${event.lineno}:${event.colno}`,
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      const msg =
        reason instanceof Error
          ? reason.message
          : typeof reason === 'string'
            ? reason
            : 'Promesa rechazada sin controlar';
      void recordAppError({
        source: 'Promesa / Red',
        errorCode: 'ERR-PROMISE',
        message: msg,
        details: reason instanceof Error ? reason.stack : undefined,
      });
    };

    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  // Refrescar datos del historial y Supabase
  const refreshLibraryData = useCallback(async () => {
    try {
      const [videos, drafts, storage] = await Promise.all([
        repository.getHistoryVideos(),
        repository.getAllGeneratedContent(),
        repository.getStorageEstimate(),
      ]);
      setSavedVideos(videos);
      setSavedAiDrafts(drafts);
      setStorageInfo(storage);
    } catch {
      // Manejo silencioso
    }
  }, [repository]);

  // Cargar datos guardados inicialmente
  useEffect(() => {
    let isMounted = true;

    void (async () => {
      try {
        const [videos, drafts, storage] = await Promise.all([
          repository.getHistoryVideos(),
          repository.getAllGeneratedContent(),
          repository.getStorageEstimate(),
        ]);
        if (!isMounted) return;
        setSavedVideos(videos);
        setSavedAiDrafts(drafts);
        setStorageInfo(storage);
      } catch {
        // Manejo silencioso inicial
      }
    })();

    return () => {
      isMounted = false;
    };
  }, [repository]);

  const handleChangeTheme = (newTheme: string) => {
    if (isMobileViewport) {
      setMobileTheme(newTheme);
    } else {
      setDesktopTheme(newTheme);
    }
  };

  const handleSaveApiKey = (newKey: string) => {
    setApiKey(newKey);
  };

  // Reiniciar dashboard al estado limpio
  const handleResetDashboard = () => {
    setMetadata(null);
    setTranscript(null);
    setCommentsData(null);
  };

  // Abrir reproductor detallado de video tipo YouTube Watch
  const handleOpenWatchVideo = (video: YouTubeSearchResultItem) => {
    clearMinimized?.();
    setActiveWatchVideo(video);
  };

  // Manejador de navegación de pestañas en la barra lateral
  const handleSelectTab = (tab: TabType) => {
    setActiveWatchVideo(null);
    setPendingQuickSearch(null);
    if (tab === 'search') {
      // Volver al Buscador de Videos (#1) cerrando cualquier vista de canal o reproductor abierto
      setActiveChannel(null);
      setChannelError(null);
      setResetSearchSignal((prev) => prev + 1);
    }
    setActiveTab(tab);
  };

  // Flujo principal de análisis y carga de video
  const handleAnalyze = async (videoId: string, targetTab?: TabType) => {
    setIsLoading(true);

    // Limpiar estados de transcripción y comentarios previos
    setTranscript(null);
    setCommentsData(null);

    try {
      // 1. Consultar metadatos al backend
      const queryParams = new URLSearchParams({ videoId });
      if (apiKey) queryParams.set('apiKey', apiKey);

      const res = await fetch(`/api/youtube/metadata?${queryParams.toString()}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Error al obtener metadatos de YouTube');
      }

      setMetadata(data);
      if (targetTab) {
        setActiveTab(targetTab);
      } else {
        setActiveTab('downloads');
      }

      // 2. Guardar metadatos y registrar en historial cronológico (watch_history)
      await repository.recordWatchHistory(data);

      // 3. Consultar transcripción en caché o solicitarla
      const cachedTranscript = await repository.getTranscript(videoId);
      if (cachedTranscript) {
        setTranscript(cachedTranscript);
      } else {
        void fetchTranscriptForVideo(videoId, apiKey);
      }

      // 4. Consultar comentarios en caché para este video
      const cachedComments = await repository.getComments(videoId);
      if (cachedComments && cachedComments.videoId === videoId) {
        setCommentsData(cachedComments);
      } else if (apiKey) {
        void fetchCommentsForVideo(videoId, apiKey);
      }

      await refreshLibraryData();
    } finally {
      setIsLoading(false);
    }
  };

  // Abrir y cargar datos completos del canal / usuario dentro del Buscador unificado
  const handleOpenChannel = async (channelQuery: string) => {
    if (!channelQuery.trim()) return;
    setIsChannelLoading(true);
    setChannelError(null);
    setActiveWatchVideo(null);
    setActiveTab('search');

    try {
      const q = new URLSearchParams({ channel: channelQuery.trim() });
      if (apiKey) q.set('apiKey', apiKey);

      const res = await fetch(`/api/youtube/channel?${q.toString()}`);
      const data = await readApiJson<ChannelDetails & { error?: string }>(
        res,
        'Canal de YouTube'
      );

      if (res.ok && data.channelId) {
        setActiveChannel(data);
      } else {
        setChannelError(data.error || 'No se pudo encontrar el canal solicitado.');
      }
    } catch (err: unknown) {
      setChannelError((err as Error).message || 'Error de conexión al cargar el canal');
    } finally {
      setIsChannelLoading(false);
    }
  };

  const fetchTranscriptForVideo = async (videoId: string, keyToUse?: string) => {
    try {
      const q = new URLSearchParams({ videoId });
      const key = keyToUse || apiKey;
      if (key) q.set('apiKey', key);

      const res = await fetch(`/api/youtube/transcript?${q.toString()}`);
      const data = await res.json();

      if (res.ok && data.segments) {
        setTranscript(data);
        await repository.saveTranscript(data);
      }
    } catch {
      // Manejo silencioso
    }
  };

  const fetchCommentsForVideo = async (videoId: string, keyToUse?: string) => {
    try {
      const q = new URLSearchParams({ videoId });
      const key = keyToUse || apiKey;
      if (key) q.set('apiKey', key);

      const res = await fetch(`/api/youtube/comments?${q.toString()}`);
      const data = await res.json();
      if (res.ok && data.comments) {
        setCommentsData(data);
        await repository.saveComments(data);
      }
    } catch {
      // Manejo silencioso
    }
  };

  const handleSaveAiDraft = async (item: Omit<GeneratedContentItem, 'id'>) => {
    await repository.saveGeneratedContent(item);
    await refreshLibraryData();
  };

  const handleSelectVideoFromLibrary = async (videoId: string) => {
    const video = savedVideos.find((v) => v.videoId === videoId);
    if (video) {
      setMetadata(video);
      setTranscript(null);
      setCommentsData(null);

      const [cachedTranscript, cachedComments] = await Promise.all([
        repository.getTranscript(videoId),
        repository.getComments(videoId),
      ]);
      setTranscript(cachedTranscript || null);
      if (cachedComments && cachedComments.videoId === videoId) {
        setCommentsData(cachedComments);
      } else {
        setCommentsData(null);
      }
      setActiveTab('downloads');
    }
  };

  const handleDeleteVideo = async (videoId: string, historyEntryId?: number) => {
    if (typeof historyEntryId === 'number') {
      await repository.deleteHistoryEntry(historyEntryId);
    } else {
      await repository.deleteVideo(videoId);
      if (metadata?.videoId === videoId) {
        handleResetDashboard();
      }
    }
    await refreshLibraryData();
  };

  const handleDeleteDraft = async (id: number) => {
    await repository.deleteGeneratedContent(id);
    await refreshLibraryData();
  };

  const handleClearHistory = async () => {
    await repository.clearVideoHistory();
    setSavedVideos([]);
    await refreshLibraryData();
  };

  const handleClearAllData = async () => {
    await repository.clearAllData();
    handleResetDashboard();
    setSavedVideos([]);
    setSavedAiDrafts([]);
    await refreshLibraryData();
  };

  return (
    <div className="min-h-screen bg-white text-[#121111] dark:bg-slate-950 dark:text-slate-100 flex transition-colors duration-200">
      {/* 1. BARRA LATERAL IZQUIERDA (Sidebar sin inspector, con Historial al final y tarjeta de usuario al pie) */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        metadata={metadata}
        savedVideosCount={savedVideos.length}
        storageUsageFormatted={storageInfo.usageFormatted}
        theme={theme}
        onToggleTheme={() => handleChangeTheme(theme === 'dark' ? 'light' : 'dark')}
        onOpenSettings={() => handleSelectTab('settings')}
        onResetDashboard={handleResetDashboard}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        isOpenMobile={isMobileSidebarOpen}
        onCloseMobile={() => setIsMobileSidebarOpen(false)}
      />

      {/* 2. ÁREA CENTRAL DE TRABAJO */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        {/* Barra superior visible únicamente en móvil (en escritorio eliminada por completo para evitar redundancia) */}
        <Navbar onOpenMobileMenu={() => setIsMobileSidebarOpen(true)} />

        {/* Contenido principal según la pestaña activa o reproductor activo */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6">
          {activeWatchVideo ? (
            <YouTubeWatchViewer
              video={activeWatchVideo}
              onBackToResults={() => setActiveWatchVideo(null)}
              apiKey={apiKey}
              onOpenChannel={handleOpenChannel}
              onFavoriteChanged={refreshLibraryData}
              onNavigateToSearch={(searchTerm?: string) => {
                if (searchTerm && searchTerm.trim()) {
                  setActiveWatchVideo(null);
                  setActiveChannel(null);
                  setChannelError(null);
                  setActiveTab('search');
                  setPendingQuickSearch((prev) => ({
                    query: searchTerm.trim(),
                    nonce: (prev?.nonce || 0) + 1,
                  }));
                } else {
                  handleSelectTab('search');
                }
              }}
            />
          ) : (
            <>
              {/* TAB 1 UNIFICADA: Buscador de Videos (#1 predominante) + Shorts + Por Usuario / Canal */}
              {activeTab === 'search' && (
                isChannelLoading ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
                    <Loader2 className="h-8 w-8 animate-spin text-[#2848F0] dark:text-rose-500" />
                    <h3 className="text-sm font-bold text-[#121111] dark:text-slate-200 font-heading">
                      Cargando perfil y videos del canal...
                    </h3>
                    <p className="text-xs text-[#5B5B66] dark:text-slate-400 max-w-md">
                      Obteniendo avatar, portada, suscriptores y catálogo de videos ordenables.
                    </p>
                  </div>
                ) : activeChannel ? (
                  <ChannelDashboard
                    channel={activeChannel}
                    onBack={() => {
                      setActiveChannel(null);
                    }}
                    onDownloadAudioVideo={(vid) => handleAnalyze(vid, 'downloads')}
                    apiKey={apiKey}
                    onChannelFavoriteChanged={refreshLibraryData}
                  />
                ) : (
                  <YouTubeSearchTab
                    key="search-tab"
                    initialType="video"
                    onAnalyzeVideo={handleAnalyze}
                    onDownloadAudioVideo={(vid) => handleAnalyze(vid, 'downloads')}
                    onOpenChannel={handleOpenChannel}
                    channelError={channelError}
                    apiKey={apiKey}
                    hasApiKey={Boolean(apiKey)}
                    onOpenSettings={() => handleSelectTab('settings')}
                    resetSignal={resetSearchSignal}
                    externalSearchRequest={pendingQuickSearch}
                    onFavoriteChanged={refreshLibraryData}
                  />
                )
              )}

          {/* TAB 4: Centro Unificado de Descargas */}
          {activeTab === 'downloads' && (
            <DownloadsHubTab
              metadata={metadata}
              transcript={transcript}
              commentsData={commentsData}
              onAnalyzeVideo={handleAnalyze}
              onInspectVideo={(vid) => handleAnalyze(vid, 'downloads')}
              onFetchTranscript={() => fetchTranscriptForVideo(metadata?.videoId || '')}
              onTranscriptSuccess={(newTranscript) => {
                setTranscript(newTranscript);
                void repository.saveTranscript(newTranscript);
              }}
              onNavigateToRepurpose={() => setActiveTab('repurpose')}
              onFetchComments={() => fetchCommentsForVideo(metadata?.videoId || '')}
              onOpenSettings={() => handleSelectTab('settings')}
              hasApiKey={Boolean(apiKey)}
              isLoadingVideo={isLoading}
            />
          )}

          {/* TAB 5: Listas de Reproducción (Reproducción continua y gestión) */}
          {activeTab === 'playlists' && (
            <PlaylistsTab
              onNavigateToSearch={() => {
                setResetSearchSignal((prev) => prev + 1);
                setActiveTab('search');
              }}
              onOpenVideoWatch={handleOpenWatchVideo}
            />
          )}

          {/* TAB 6: Repurposing con IA (Al final) */}
          {activeTab === 'repurpose' && (
            <div>
              {metadata ? (
                <RepurposingStudioTab
                  metadata={metadata}
                  transcript={transcript}
                  savedDrafts={savedAiDrafts.filter((d) => d.videoId === metadata.videoId)}
                  onSaveToLibrary={handleSaveAiDraft}
                />
              ) : (
                <div className="rounded-3xl border border-dashed border-neutral-200 bg-[#FAFAFA] dark:border-slate-800 dark:bg-slate-900/30 p-8 sm:p-12 text-center space-y-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200/50 dark:border-rose-800/40 shadow-xs">
                    <Sparkles className="h-7 w-7" />
                  </div>
                  <div className="space-y-1.5 max-w-md mx-auto">
                    <h3 className="text-base font-bold text-[#121111] dark:text-slate-200 font-heading">
                      Repurposing de Contenido con IA
                    </h3>
                    <p className="text-xs text-[#5B5B66] dark:text-slate-400 leading-relaxed">
                      Selecciona o analiza un video desde el <strong>Buscador</strong> o <strong>Historial</strong> para generar guiones virales de Shorts, hilos de X, posts de LinkedIn y boletines con Gemini.
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('search')}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#2848F0] hover:bg-[#1E3AC7] dark:bg-rose-600 dark:hover:bg-rose-500 px-5 py-2.5 text-xs font-bold text-white shadow-xs cursor-pointer"
                  >
                    <Search className="h-4 w-4" />
                    <span>Ir al Buscador de Videos</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: Pestaña Unificada de Favoritos (Canales y Videos) */}
          {activeTab === 'favorites' && (
            <FavoritesTab
              onOpenChannel={handleOpenChannel}
              onOpenVideoWatch={handleOpenWatchVideo}
              onDownloadAudioVideo={(vid) => handleAnalyze(vid, 'downloads')}
              onNavigateToSearch={() => {
                setResetSearchSignal((prev) => prev + 1);
                setActiveTab('search');
              }}
              onFavoriteChanged={refreshLibraryData}
            />
          )}

          {/* TAB 7: Historial (Antes Biblioteca y Guardados, al final de la navegación) */}
          {activeTab === 'history' && (
            <LibraryTab
              videos={savedVideos}
              aiDrafts={savedAiDrafts}
              storageInfo={storageInfo}
              onSelectVideo={handleSelectVideoFromLibrary}
              onOpenVideoWatch={handleOpenWatchVideo}
              onDeleteVideo={handleDeleteVideo}
              onDeleteDraft={handleDeleteDraft}
              onToggleFavorite={async (vid) => {
                await repository.toggleFavorite(vid);
                await refreshLibraryData();
              }}
              onClearHistory={handleClearHistory}
            />
          )}

          {/* TAB 8: Salidas de Prompts (Historial y reportes de IA) */}
          {activeTab === 'outputs' && (
            <PromptOutputsTab
              onOpenVideoWatch={handleOpenWatchVideo}
              onNavigateToSearch={() => setActiveTab('search')}
            />
          )}

          {/* TAB 9: Gestión de Prompts (Almacén centralizado de prompts de IA) */}
          {activeTab === 'prompts' && <PromptManagementTab />}

          {/* TAB 10: Módulo Script Intelligence */}
          {activeTab === 'script-intelligence' && <ScriptIntelligenceTab />}

          {/* TAB 11: Configuración en panel central */}
          {activeTab === 'settings' && (
            <SettingsDashboardView
              apiKey={apiKey}
              onSaveApiKey={handleSaveApiKey}
              theme={theme}
              onChangeTheme={handleChangeTheme}
              mobileTheme={mobileTheme}
              desktopTheme={desktopTheme}
              onChangeMobileTheme={setMobileTheme}
              onChangeDesktopTheme={setDesktopTheme}
              isMobileViewport={isMobileViewport}
              autoAnalyze={autoAnalyze}
              onToggleAutoAnalyze={setAutoAnalyze}
              isSidebarCollapsed={isSidebarCollapsed}
              onToggleSidebarCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              onClearAllData={handleClearAllData}
              onDataRestored={refreshLibraryData}
              onNavigateHome={() => handleSelectTab('search')}
            />
          )}
            </>
          )}
        </main>

        {/* Footer minimalista */}
        <footer className="mt-auto border-t border-neutral-200/80 bg-white py-4 px-6 text-xs text-[#5B5B66] dark:border-slate-800/80 dark:bg-slate-950 dark:text-slate-500 transition-colors">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>YouTube Content Toolkit · Persistencia en Supabase (PostgreSQL) activa</span>
            <span className="text-[#5B5B66] dark:text-slate-400 font-mono text-[11px]">
              Conectado a Supabase Cloud
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
