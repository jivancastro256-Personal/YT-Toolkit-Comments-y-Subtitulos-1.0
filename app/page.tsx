'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { flushSync } from 'react-dom';
import { Sidebar, TabType } from '@/components/Sidebar';
import { Navbar } from '@/components/Navbar';
import { HomeFeedTab } from '@/components/HomeFeedTab';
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
import { useMobilePlayerSkin, MOBILE_SKIN_CHANGED_EVENT } from '@/lib/useMobilePlayerSkin';
import { setNativeSystemBarsTheme } from '@/lib/native-android';
import {
  YouTubeVideoMetadata,
  VideoTranscript,
  GeneratedContentItem,
  StorageEstimateInfo,
  VideoCommentsData,
  ChannelDetails,
  YouTubeSearchResultItem,
  WatchPlaylistContext,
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
  const [activeTab, setActiveTab] = useState<TabType>('home');
  const [resetSearchSignal, setResetSearchSignal] = useState(0);
  const [pendingQuickSearch, setPendingQuickSearch] = useState<{
    query: string;
    nonce: number;
  } | null>(null);

  const [metadata, setMetadata] = useState<YouTubeVideoMetadata | null>(null);
  const [transcript, setTranscript] = useState<VideoTranscript | null>(null);
  const [commentsData, setCommentsData] = useState<VideoCommentsData | null>(null);
  const [activeWatchVideo, setActiveWatchVideo] = useState<YouTubeSearchResultItem | null>(null);
  const [activeWatchPlaylist, setActiveWatchPlaylist] = useState<WatchPlaylistContext | null>(null);
  const [isWatchMinimized, setIsWatchMinimized] = useState<boolean>(false);
  const [lastOpenedPlaylistId, setLastOpenedPlaylistId] = useState<string | null>(null);
  const [resetPlaylistsSignal, setResetPlaylistsSignal] = useState(0);
  const [resetSettingsSignal, setResetSettingsSignal] = useState(0);
  const {
    isMobileViewport: isMobilePlayerViewport,
    isYoutubeMobileSkinActive,
    isReproductorMobileSkinActive,
    isSpotifyMobileSkinActive,
  } = useMobilePlayerSkin();
  const isMinimizableMobileSkinActive = isMobilePlayerViewport;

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
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const searchTabInputRef = useRef<HTMLInputElement | null>(null);

  const focusSearchTabInput = () => {
    const inputEl = searchTabInputRef.current;
    if (!inputEl) return;
    inputEl.focus();
    const len = inputEl.value.length;
    try {
      inputEl.setSelectionRange(len, len);
    } catch {
      // ignore
    }
  };

  // Estados de Canal / Usuario (renderizado dentro del Buscador unificado #1)
  const [activeChannel, setActiveChannel] = useState<ChannelDetails | null>(null);
  const [isChannelLoading, setIsChannelLoading] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  // Preferencias persistentes en Supabase (app_settings) y localStorage (sin parpadeo inicial)
  const [apiKey, setApiKey] = useSupabaseSettingString('yt_api_key', '');
  const [mobileTheme, setMobileTheme] = useSupabaseSettingString('yt_theme_mobile', 'light');
  const [desktopTheme, setDesktopTheme] = useSupabaseSettingString('yt_theme_desktop', 'light');
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [autoAnalyze, setAutoAnalyze] = useSupabaseSettingBoolean('yt_auto_analyze', true);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useSupabaseSettingBoolean(
    'yt_sidebar_collapsed',
    false
  );

  const repository = getContentRepository();

  // Sincronizar tema según dispositivo (móvil <= 767px vs escritorio >= 768px)
  useEffect(() => {
    const mql = window.matchMedia('(max-width: 767px)');
    const syncViewportAndTheme = () => {
      const isMobile = mql.matches;
      setIsMobileViewport(isMobile);
      const resolved = isMobile ? mobileTheme : desktopTheme;
      const isDark = resolved === 'dark';
      if (isDark) {
        document.documentElement.classList.add('dark');
        document.documentElement.style.colorScheme = 'dark';
      } else {
        document.documentElement.classList.remove('dark');
        document.documentElement.style.colorScheme = 'light';
      }
      void setNativeSystemBarsTheme(isDark);
    };
    syncViewportAndTheme();
    mql.addEventListener('change', syncViewportAndTheme);
    return () => mql.removeEventListener('change', syncViewportAndTheme);
  }, [mobileTheme, desktopTheme]);

  // Si el usuario cambia la skin en Ajustes mientras el mini reproductor está minimizado, desactivarlo
  useEffect(() => {
    const handleSkinChanged = (event: Event) => {
      const custom = event as CustomEvent<{ skinId?: string }>;
      if (
        custom.detail?.skinId &&
        custom.detail.skinId !== 'default' &&
        custom.detail.skinId !== 'skin_reproductor' &&
        custom.detail.skinId !== 'youtube_mobile' &&
        custom.detail.skinId !== 'skin_spotify'
      ) {
        setIsWatchMinimized(false);
        setActiveWatchVideo(null);
        setActiveWatchPlaylist(null);
      }
    };
    window.addEventListener(MOBILE_SKIN_CHANGED_EVENT, handleSkinChanged);
    return () => window.removeEventListener(MOBILE_SKIN_CHANGED_EVENT, handleSkinChanged);
  }, []);

  // Capturar errores globales de ejecución y promesas no controladas para Registro de errores
  useEffect(() => {
    const isExtensionOrigin = (text?: string) =>
      Boolean(
        text &&
          (text.includes('chrome-extension://') ||
            text.includes('moz-extension://') ||
            text.includes('safari-extension://'))
      );

    const onWindowError = (event: ErrorEvent) => {
      if (isExtensionOrigin(event.filename) || isExtensionOrigin(event.error?.stack)) {
        return;
      }
      void recordAppError({
        source: event.filename ? `JS · ${event.filename.split('/').pop()}` : 'Ejecución JS',
        errorCode: 'ERR-JS',
        message: event.message || 'Error de ejecución en el navegador',
        details: event.error?.stack || `Línea ${event.lineno}:${event.colno}`,
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      if (
        reason &&
        typeof reason === 'object' &&
        'name' in reason &&
        (reason as { name?: string }).name === 'AbortError'
      ) {
        return;
      }
      const stack = reason instanceof Error ? reason.stack : undefined;
      if (isExtensionOrigin(stack)) {
        return;
      }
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
        details: stack,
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

  const handleVideoDurationsResolved = useCallback(
    (updates: Record<string, { duration: string; durationSeconds: number }>) => {
      setSavedVideos((prev) =>
        prev.map((v) => {
          const match = updates[v.videoId];
          if (!match) return v;
          return {
            ...v,
            duration: match.duration,
            durationSeconds: match.durationSeconds,
          };
        })
      );
    },
    []
  );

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

  const activeTheme = isMobileViewport ? mobileTheme : desktopTheme;

  const handleToggleCurrentDeviceTheme = () => {
    const isMobile =
      typeof window !== 'undefined'
        ? window.matchMedia('(max-width: 767px)').matches
        : isMobileViewport;
    if (isMobile) {
      setMobileTheme(mobileTheme === 'dark' ? 'light' : 'dark');
    } else {
      setDesktopTheme(desktopTheme === 'dark' ? 'light' : 'dark');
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
  const handleOpenWatchVideo = (
    video: YouTubeSearchResultItem,
    playlistContext?: WatchPlaylistContext
  ) => {
    setActiveWatchVideo(video);
    setActiveWatchPlaylist(playlistContext ?? null);
    setIsWatchMinimized(false);
    if (playlistContext?.playlist.id) {
      setLastOpenedPlaylistId(playlistContext.playlist.id);
    }
  };

  // Manejador de navegación de pestañas en la barra lateral
  const handleSelectTab = (tab: TabType) => {
    if (tab === 'search') {
      flushSync(() => {
        if (isMinimizableMobileSkinActive && activeWatchVideo) {
          setIsWatchMinimized(true);
        } else {
          setActiveWatchVideo(null);
          setActiveWatchPlaylist(null);
          setIsWatchMinimized(false);
        }
        setPendingQuickSearch(null);
        // Volver al Buscador de Videos (#1) cerrando cualquier vista de canal o reproductor abierto
        setActiveChannel(null);
        setChannelError(null);
        setResetSearchSignal((prev) => prev + 1);
        setIsMobileSidebarOpen(false);
        setActiveTab('search');
      });
      focusSearchTabInput();
      return;
    }

    if (isMinimizableMobileSkinActive && activeWatchVideo) {
      setIsWatchMinimized(true);
    } else {
      setActiveWatchVideo(null);
      setActiveWatchPlaylist(null);
      setIsWatchMinimized(false);
    }
    setPendingQuickSearch(null);
    if (tab === 'playlists') {
      // Al hacer clic en Lista de reproducción en la barra lateral, ir siempre a todas las listas
      setLastOpenedPlaylistId(null);
      setResetPlaylistsSignal((prev) => prev + 1);
    }
    if (tab === 'settings') {
      setResetSettingsSignal((prev) => prev + 1);
    }
    setActiveTab(tab);
  };

  // Flujo principal de análisis y carga de video
  const handleAnalyze = async (videoId: string, targetTab?: TabType) => {
    setIsLoading(true);
    setAnalyzeError(null);

    // Limpiar estados de transcripción y comentarios previos
    setTranscript(null);
    setCommentsData(null);

    try {
      // 1. Consultar metadatos al backend
      const queryParams = new URLSearchParams({ videoId });
      if (apiKey) queryParams.set('apiKey', apiKey);

      const res = await fetch(`/api/youtube/metadata?${queryParams.toString()}`);
      const data = await readApiJson<YouTubeVideoMetadata & { error?: string }>(
        res,
        'Metadatos de YouTube'
      );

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
    } catch (err: unknown) {
      const msg = (err as Error)?.message || 'No se pudo analizar el video seleccionado.';
      setAnalyzeError(msg);
      void recordAppError({
        source: 'Análisis de video',
        errorCode: 'ERR-ANALYZE',
        message: msg,
        details: (err as Error)?.stack,
      });
    } finally {
      setIsLoading(false);
    }
  };

  // Abrir y cargar datos completos del canal / usuario dentro del Buscador unificado
  const handleOpenChannel = async (channelQuery: string) => {
    if (!channelQuery.trim()) return;
    setIsChannelLoading(true);
    setChannelError(null);
    if (isMinimizableMobileSkinActive && activeWatchVideo) {
      setIsWatchMinimized(true);
    } else {
      setActiveWatchVideo(null);
      setActiveWatchPlaylist(null);
      setIsWatchMinimized(false);
    }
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

  const handleNavbarSearch = (searchTerm: string) => {
    if (isMinimizableMobileSkinActive && activeWatchVideo) {
      setIsWatchMinimized(true);
    } else {
      setActiveWatchVideo(null);
      setActiveWatchPlaylist(null);
      setIsWatchMinimized(false);
    }
    setActiveChannel(null);
    setChannelError(null);
    setActiveTab('search');
    setPendingQuickSearch((prev) => ({
      query: searchTerm.trim(),
      nonce: (prev?.nonce || 0) + 1,
    }));
  };

  const isExpandedWatchMode = Boolean(
    activeWatchVideo && !(isMinimizableMobileSkinActive && isWatchMinimized)
  );
  const isMiniPlayerDocked = Boolean(
    activeWatchVideo &&
      (isReproductorMobileSkinActive || isSpotifyMobileSkinActive) &&
      isWatchMinimized
  );
  const isDefaultMobileExpandedWatch = Boolean(
    isExpandedWatchMode &&
      isMobilePlayerViewport &&
      !isYoutubeMobileSkinActive &&
      !isReproductorMobileSkinActive &&
      !isSpotifyMobileSkinActive
  );

  return (
    <div className="min-h-screen bg-white text-[#0F0F0F] dark:bg-[#0F0F0F] dark:text-[#F1F1F1] flex flex-col transition-colors duration-200">
      {/* 1. BARRA SUPERIOR UNIVERSAL (Escritorio, Tablet y Móvil) */}
      <Navbar
        activeTab={activeTab}
        onOpenMobileMenu={() => setIsMobileSidebarOpen(true)}
        onToggleSidebarCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        onGoHome={() => handleSelectTab('home')}
        onSubmitSearch={handleNavbarSearch}
        onNavigateTab={handleSelectTab}
        onOpenSettings={() => handleSelectTab('settings')}
      />

      <div className="flex flex-1 min-w-0">
        {/* 2. BARRA LATERAL IZQUIERDA (Solo iconos si está colapsada, iconos+texto si está desplegada) */}
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          metadata={metadata}
          savedVideosCount={savedVideos.length}
          storageUsageFormatted={storageInfo.usageFormatted}
          theme={activeTheme}
          onToggleTheme={handleToggleCurrentDeviceTheme}
          onOpenSettings={() => handleSelectTab('settings')}
          onResetDashboard={handleResetDashboard}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          isOpenMobile={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        {/* 3. ÁREA CENTRAL DE TRABAJO */}
        <div className="flex-1 flex flex-col min-w-0 overflow-x-clip">
          <main
            className={`flex-1 w-full mx-auto ${
              isDefaultMobileExpandedWatch
                ? 'px-0 pt-0 pb-0 max-w-none'
                : activeTab === 'home' && !isExpandedWatchMode
                ? `px-4 sm:px-6 max-w-[2400px] pt-0 ${isMiniPlayerDocked ? 'pb-28' : 'pb-8'}`
                : isExpandedWatchMode
                ? 'px-4 sm:px-6 max-w-[1720px] pt-3 pb-8'
                : `px-4 sm:px-6 max-w-7xl py-5 sm:py-6 ${isMiniPlayerDocked ? 'pb-28' : ''}`
            }`}
          >
            {analyzeError && (
              <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 dark:border-red-900/50 dark:bg-red-950/30 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
                <span>{analyzeError}</span>
                <button
                  type="button"
                  onClick={() => setAnalyzeError(null)}
                  className="font-semibold underline cursor-pointer shrink-0"
                >
                  Cerrar
                </button>
              </div>
            )}
            {activeWatchVideo && (
              <YouTubeWatchViewer
                video={activeWatchVideo}
                playlistContext={activeWatchPlaylist}
                isMinimized={isMinimizableMobileSkinActive ? isWatchMinimized : false}
                onMinimizedChange={setIsWatchMinimized}
                onClosePlayer={() => {
                  setActiveWatchVideo(null);
                  setActiveWatchPlaylist(null);
                  setIsWatchMinimized(false);
                }}
                onBackToResults={() => {
                  if (isMinimizableMobileSkinActive) {
                    setIsWatchMinimized(true);
                  } else {
                    setActiveWatchVideo(null);
                    setActiveWatchPlaylist(null);
                    setIsWatchMinimized(false);
                  }
                }}
                onGoHome={() => handleSelectTab('home')}
                apiKey={apiKey}
                onOpenChannel={handleOpenChannel}
                onFavoriteChanged={refreshLibraryData}
                onNavigateToSearch={(searchTerm?: string) => {
                  if (searchTerm && searchTerm.trim()) {
                    handleNavbarSearch(searchTerm);
                  } else {
                    handleSelectTab('search');
                  }
                }}
              />
            )}

            <div className={isExpandedWatchMode ? 'hidden' : ''}>
                {/* TAB 0: INICIO (Nueva pantalla principal estilo YouTube 4 columnas + chips dinámicos) */}
                {activeTab === 'home' && (
                  <HomeFeedTab
                    savedVideos={savedVideos}
                    apiKey={apiKey}
                    onOpenVideoWatch={(video) => handleOpenWatchVideo(video)}
                    onDownloadAudioVideo={(vid) => handleAnalyze(vid, 'downloads')}
                    onOpenChannel={handleOpenChannel}
                  />
                )}

                {/* TAB 1 UNIFICADA: Buscador de Videos (#1 predominante) + Shorts + Por Usuario / Canal */}
                {activeTab === 'search' && (
                  isChannelLoading ? (
                    <div className="flex flex-col items-center justify-center py-20 text-center space-y-3">
                      <Loader2 className="h-8 w-8 animate-spin text-[#0F0F0F] dark:text-[#F1F1F1]" />
                      <h3 className="text-sm font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                        Cargando perfil y videos del canal...
                      </h3>
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA] max-w-md">
                        Obteniendo avatar, portada, suscriptores y catálogo de videos ordenables.
                      </p>
                    </div>
                  ) : activeChannel ? (
                    <ChannelDashboard
                      channel={activeChannel}
                      onBack={() => {
                        setActiveChannel(null);
                      }}
                      onSelectVideoForWatch={(video, playlistContext) =>
                        handleOpenWatchVideo(video, playlistContext)
                      }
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
                      onOpenVideoWatch={(video) => handleOpenWatchVideo(video)}
                      channelError={channelError}
                      apiKey={apiKey}
                      hasApiKey={Boolean(apiKey)}
                      onOpenSettings={() => handleSelectTab('settings')}
                      resetSignal={resetSearchSignal}
                      externalSearchRequest={pendingQuickSearch}
                      onFavoriteChanged={refreshLibraryData}
                      searchInputRef={searchTabInputRef}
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
                initialPlaylistId={lastOpenedPlaylistId}
                onActivePlaylistChange={setLastOpenedPlaylistId}
                resetSignal={resetPlaylistsSignal}
                onNavigateToSearch={() => handleSelectTab('search')}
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
                  <div className="rounded-2xl border border-black/[0.08] bg-[#F8F8F8] dark:border-white/10 dark:bg-[#181818] p-8 sm:p-12 text-center space-y-4">
                    <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F2F2F2] text-[#0F0F0F] dark:bg-[#272727] dark:text-[#F1F1F1] border border-black/[0.08] dark:border-white/10 shadow-2xs">
                      <Sparkles className="h-7 w-7" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <h3 className="text-base font-bold text-[#0F0F0F] dark:text-[#F1F1F1] font-heading">
                        Repurposing de Contenido con IA
                      </h3>
                      <p className="text-xs text-[#606060] dark:text-[#AAAAAA] leading-relaxed">
                        Selecciona o analiza un video desde el <strong>Buscador</strong> o <strong>Historial</strong> para generar guiones virales de Shorts, hilos de X, posts de LinkedIn y boletines con Gemini.
                      </p>
                    </div>
                    <button
                      onClick={() => handleSelectTab('search')}
                      className="inline-flex items-center gap-2 rounded-full bg-[#0F0F0F] hover:bg-[#272727] dark:bg-[#F1F1F1] dark:text-[#0F0F0F] dark:hover:bg-[#D9D9D9] px-5 py-2.5 text-xs font-semibold text-white shadow-2xs cursor-pointer transition-colors"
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
              onNavigateToSearch={() => handleSelectTab('search')}
              onFavoriteChanged={refreshLibraryData}
              apiKey={apiKey}
            />
          )}

          {/* TAB 7: Historial (Antes Biblioteca y Guardados, al final de la navegación) */}
          {activeTab === 'history' && (
            <LibraryTab
              videos={savedVideos}
              aiDrafts={savedAiDrafts}
              storageInfo={storageInfo}
              apiKey={apiKey}
              onSelectVideo={handleSelectVideoFromLibrary}
              onOpenVideoWatch={handleOpenWatchVideo}
              onDeleteVideo={handleDeleteVideo}
              onDeleteDraft={handleDeleteDraft}
              onToggleFavorite={async (vid) => {
                await repository.toggleFavorite(vid);
                await refreshLibraryData();
              }}
              onClearHistory={handleClearHistory}
              onVideoDurationsResolved={handleVideoDurationsResolved}
            />
          )}

          {/* TAB 8: Salidas de Prompts (Historial y reportes de IA) */}
          {activeTab === 'outputs' && (
            <PromptOutputsTab
              onOpenVideoWatch={handleOpenWatchVideo}
              onNavigateToSearch={() => handleSelectTab('search')}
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
              mobileTheme={mobileTheme}
              onChangeMobileTheme={setMobileTheme}
              desktopTheme={desktopTheme}
              onChangeDesktopTheme={setDesktopTheme}
              autoAnalyze={autoAnalyze}
              onToggleAutoAnalyze={setAutoAnalyze}
              isSidebarCollapsed={isSidebarCollapsed}
              onToggleSidebarCollapse={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              onClearAllData={handleClearAllData}
              onDataRestored={refreshLibraryData}
              onNavigateHome={() => handleSelectTab('home')}
              resetSignal={resetSettingsSignal}
            />
          )}
            </div>
        </main>

        {/* Footer minimalista */}
        <footer className="mt-auto bg-white py-3.5 px-6 text-[11px] text-[#606060] dark:border-t dark:border-white/10 dark:bg-[#0F0F0F] dark:text-[#AAAAAA] transition-colors">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>YouTube Content Kit 2.0 · Persistencia en Supabase (PostgreSQL) activa</span>
            <span className="text-[#606060] dark:text-[#AAAAAA] font-mono text-[11px]">
              Conectado a Supabase Cloud
            </span>
          </div>
        </footer>
        </div>
      </div>
    </div>
  );
}
