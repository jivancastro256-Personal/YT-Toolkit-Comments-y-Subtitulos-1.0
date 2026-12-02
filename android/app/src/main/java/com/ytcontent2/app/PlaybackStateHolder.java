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
    public volatile boolean isMobileViewport = false;

    // "none" | "overlay" | "audio"
    public volatile String activeMode = "none";
    public volatile boolean handoffFromOverlay = false;
    public volatile long transitionLockUntilMs = 0L;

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
     * - Skin #1 ("youtube_mobile").
     */
    public boolean isFloatingOverlaySkin() {
        if ("youtube_mobile".equals(skinId)) {
            return true;
        }
        return "default".equals(skinId) && floatingOverlayEnabled && isMobileViewport;
    }

    public void markBackgroundTransition() {
        this.transitionLockUntilMs = System.currentTimeMillis() + 2500L;
    }

    public void clearBackgroundTransition() {
        this.transitionLockUntilMs = 0L;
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
        boolean isMobileViewport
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
        this.isMobileViewport = isMobileViewport;
        if (durationSec > 0) {
            this.durationSec = durationSec;
        }

        boolean inTransition = System.currentTimeMillis() < this.transitionLockUntilMs;

        if ("none".equals(this.activeMode) || videoChanged) {
            this.currentTimeSec = Math.max(0.0, currentTimeSec);
            // Durante onPause/onUserLeaveHint evitamos que WebView sobrescriba isPlaying a false
            if (!inTransition || isPlaying || videoChanged) {
                this.isPlaying = isPlaying;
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
        this.audioTrackId = "";
        this.hasNext = false;
        this.hasPrev = false;
        this.activeMode = "none";
        this.handoffFromOverlay = false;
        this.transitionLockUntilMs = 0L;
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
}
