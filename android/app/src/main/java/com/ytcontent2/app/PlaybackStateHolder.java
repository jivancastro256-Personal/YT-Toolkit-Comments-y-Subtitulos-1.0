package com.ytcontent2.app;

import java.lang.ref.WeakReference;

public class PlaybackStateHolder {
    private static volatile PlaybackStateHolder instance;

    public volatile boolean hasActiveVideo = false;
    public volatile String videoId = "";
    public volatile String title = "";
    public volatile String channelTitle = "";
    public volatile String thumbnailUrl = "";
    public volatile String audioStreamUrl = "";
    public volatile double currentTimeSec = 0.0;
    public volatile double durationSec = 0.0;
    public volatile boolean isPlaying = false;
    public volatile String skinId = "default";
    public volatile String audioTrackId = "";
    public volatile boolean hasNext = false;
    public volatile boolean hasPrev = false;
    public volatile boolean floatingOverlayEnabled = true;
    public volatile boolean backgroundAudioEnabled = true;
    public volatile boolean isMobileViewport = false;

    // Marca de tiempo de reproducción confirmada para resistir falsas pausas del WebView al apagar pantalla
    public volatile long lastActivePlayingAtMs = 0L;

    // "none" | "overlay" | "audio"
    public volatile String activeMode = "none";
    public volatile boolean handoffFromOverlay = false;
    public volatile long transitionLockUntilMs = 0L;

    // Modo Solo Audio (Skin #3) y respaldo automático si falla la extracción directa
    public volatile boolean audioOnlyMode = false;
    public volatile boolean audioReady = false;
    public volatile boolean audioFallbackActive = false;

    // Protección temporal del segundo exacto al volver a la app para evitar que el IFrame al despertar lo pise con 0:00
    public volatile long resumeSeekLockUntilMs = 0L;
    public volatile double resumeProtectedTimeSec = 0.0;
    public volatile String resumeProtectedVideoId = "";

    private volatile WeakReference<YTNativePlayerPlugin> pluginRef = new WeakReference<>(null);

    private PlaybackStateHolder() {}

    public static PlaybackStateHolder getInstance() {
        if (instance == null) {
            synchronized (PlaybackStateHolder.class) {
                if (instance == null) {
                    instance = new PlaybackStateHolder();
                }
            }
        }
        return instance;
    }

    public void setPlugin(YTNativePlayerPlugin plugin) {
        this.pluginRef = new WeakReference<>(plugin);
    }

    public YTNativePlayerPlugin getPlugin() {
        return pluginRef != null ? pluginRef.get() : null;
    }

    /**
     * Habilita la ventana flotante nativa al pulsar Home para:
     * - Vista Original móvil ("default") cuando está activada en Preferencias.
     * - Skin #1 ("youtube_mobile") y Skin #3 ("skin_spotify") en modo Video.
     * En modo Solo Audio nunca se abre ventana flotante.
     */
    public boolean isFloatingOverlaySkin() {
        if (audioOnlyMode) {
            return false;
        }
        if ("youtube_mobile".equals(skinId) || "skin_spotify".equals(skinId)) {
            return true;
        }
        return "default".equals(skinId) && floatingOverlayEnabled && isMobileViewport;
    }

    public void markBackgroundTransition() {
        this.transitionLockUntilMs = System.currentTimeMillis() + 3000L;
    }

    public void clearBackgroundTransition() {
        this.transitionLockUntilMs = 0L;
    }

    public synchronized void markResumeProtection(String videoId, double timeSec) {
        this.resumeProtectedVideoId = videoId != null ? videoId : "";
        this.resumeProtectedTimeSec = Math.max(0.0, timeSec);
        this.resumeSeekLockUntilMs = System.currentTimeMillis() + 4000L;
    }

    public synchronized void clearResumeProtection() {
        this.resumeSeekLockUntilMs = 0L;
        this.resumeProtectedTimeSec = 0.0;
        this.resumeProtectedVideoId = "";
    }

    public synchronized void markPlayingConfirmed() {
        this.isPlaying = true;
        this.lastActivePlayingAtMs = System.currentTimeMillis();
    }

    public synchronized void markExplicitPause() {
        this.isPlaying = false;
        this.lastActivePlayingAtMs = 0L;
    }

    public boolean isEffectivelyPlaying(long graceWindowMs) {
        if (this.isPlaying) {
            return true;
        }
        long last = this.lastActivePlayingAtMs;
        return last > 0L && (System.currentTimeMillis() - last) <= graceWindowMs;
    }

    public synchronized boolean updateFromJs(
        boolean hasActiveVideo,
        String videoId,
        String title,
        String channelTitle,
        String thumbnailUrl,
        String audioStreamUrl,
        double currentTimeSec,
        double durationSec,
        boolean isPlaying,
        String skinId,
        boolean hasNext,
        boolean hasPrev,
        String audioTrackId,
        boolean floatingOverlayEnabled,
        boolean backgroundAudioEnabled,
        boolean isMobileViewport,
        boolean audioOnlyMode
    ) {
        String safeVideoId = videoId != null ? videoId : "";
        String safeTrackId = audioTrackId != null ? audioTrackId.trim() : "";
        boolean videoChanged = !safeVideoId.equals(this.videoId);
        boolean trackChanged = !safeTrackId.equals(this.audioTrackId);

        this.hasActiveVideo = hasActiveVideo && !safeVideoId.isEmpty();
        this.videoId = safeVideoId;
        this.title = title != null && !title.isEmpty() ? title : "YT Content 2";
        this.channelTitle = channelTitle != null ? channelTitle : "";
        this.thumbnailUrl = thumbnailUrl != null ? thumbnailUrl : "";
        this.audioStreamUrl = audioStreamUrl != null ? audioStreamUrl : "";
        this.skinId = skinId != null && !skinId.isEmpty() ? skinId : "default";
        this.audioTrackId = safeTrackId;
        this.hasNext = hasNext;
        this.hasPrev = hasPrev;
        this.floatingOverlayEnabled = floatingOverlayEnabled;
        this.backgroundAudioEnabled = backgroundAudioEnabled;
        this.isMobileViewport = isMobileViewport;
        this.audioOnlyMode = audioOnlyMode;
        if (durationSec > 0) {
            this.durationSec = durationSec;
        }

        if (videoChanged) {
            this.lastActivePlayingAtMs = 0L;
            this.audioFallbackActive = false;
            this.audioReady = false;
            clearResumeProtection();
        }

        boolean inTransition = System.currentTimeMillis() < this.transitionLockUntilMs;
        boolean awaitingNativeAudioReady = "audio".equals(this.activeMode) && !this.audioReady;

        if ("none".equals(this.activeMode) || videoChanged || awaitingNativeAudioReady) {
            boolean resumeProtected =
                !videoChanged
                    && System.currentTimeMillis() < this.resumeSeekLockUntilMs
                    && safeVideoId.equals(this.resumeProtectedVideoId)
                    && this.resumeProtectedTimeSec > 2.0;

            if (resumeProtected && currentTimeSec < Math.max(1.5, this.resumeProtectedTimeSec - 2.5)) {
                // El IFrame está despertando desde 0:00: no pisar el segundo real recuperado
            } else if (currentTimeSec > 0.0 || videoChanged || this.currentTimeSec <= 0.0) {
                this.currentTimeSec = Math.max(0.0, currentTimeSec);
                if (resumeProtected && currentTimeSec >= Math.max(1.5, this.resumeProtectedTimeSec - 2.0)) {
                    clearResumeProtection();
                }
            }

            // Durante onPause/onUserLeaveHint, apagado de pantalla o transición a Solo Audio evitamos falsas pausas del WebView
            if (isPlaying) {
                this.isPlaying = true;
                this.lastActivePlayingAtMs = System.currentTimeMillis();
            } else if (!inTransition && !(audioOnlyMode && !audioFallbackActive && videoChanged)) {
                this.isPlaying = false;
            }
        }
        return videoChanged || trackChanged;
    }

    public synchronized void clear() {
        this.hasActiveVideo = false;
        this.videoId = "";
        this.title = "";
        this.channelTitle = "";
        this.thumbnailUrl = "";
        this.audioStreamUrl = "";
        this.currentTimeSec = 0.0;
        this.durationSec = 0.0;
        this.isPlaying = false;
        this.lastActivePlayingAtMs = 0L;
        this.audioTrackId = "";
        this.hasNext = false;
        this.hasPrev = false;
        this.activeMode = "none";
        this.handoffFromOverlay = false;
        this.transitionLockUntilMs = 0L;
        this.audioOnlyMode = false;
        this.audioReady = false;
        this.audioFallbackActive = false;
        clearResumeProtection();
    }

    public void notifySeekSync(String videoId, double currentTime, boolean isPlaying) {
        YTNativePlayerPlugin plugin = getPlugin();
        if (plugin != null) {
            plugin.emitSeekSync(videoId, currentTime, isPlaying);
        }
    }

    public void notifyTransportAction(String action, String videoId, double currentTime) {
        YTNativePlayerPlugin plugin = getPlugin();
        if (plugin != null) {
            plugin.emitTransportAction(action, videoId, currentTime);
        }
    }

    public void notifyAudioFallback(String videoId, double currentTime, boolean shouldPlay) {
        YTNativePlayerPlugin plugin = getPlugin();
        if (plugin != null) {
            plugin.emitAudioFallback(videoId, currentTime, shouldPlay);
        }
    }

    public void notifyAudioReady(String videoId, double currentTime, boolean isPlaying) {
        YTNativePlayerPlugin plugin = getPlugin();
        if (plugin != null) {
            plugin.emitAudioReady(videoId, currentTime, isPlaying);
        }
    }
}
