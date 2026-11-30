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
    public volatile boolean hasNext = false;
    public volatile boolean hasPrev = false;

    // "none" | "overlay" | "audio"
    public volatile String activeMode = "none";
    public volatile boolean handoffFromOverlay = false;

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

    public boolean isSkin2() {
        return "skin_reproductor".equals(skinId);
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
        boolean hasPrev
    ) {
        String safeVideoId = videoId != null ? videoId : "";
        boolean videoChanged = !safeVideoId.equals(this.videoId);

        this.hasActiveVideo = hasActiveVideo && !safeVideoId.isEmpty();
        this.videoId = safeVideoId;
        this.title = title != null && !title.isEmpty() ? title : "YT Content 2";
        this.channelTitle = channelTitle != null ? channelTitle : "";
        this.thumbnailUrl = thumbnailUrl != null ? thumbnailUrl : "";
        this.audioStreamUrl = audioStreamUrl != null ? audioStreamUrl : "";
        this.skinId = skinId != null && !skinId.isEmpty() ? skinId : "default";
        this.hasNext = hasNext;
        this.hasPrev = hasPrev;
        if (durationSec > 0) {
            this.durationSec = durationSec;
        }

        // Solo sobrescribimos posición y estado de reproducción desde JS cuando el servicio
        // nativo no está controlando activamente la reproducción, o cuando cambió de video.
        if ("none".equals(this.activeMode) || videoChanged) {
            this.currentTimeSec = Math.max(0.0, currentTimeSec);
            this.isPlaying = isPlaying;
        }
        return videoChanged;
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
        this.hasNext = false;
        this.hasPrev = false;
        this.activeMode = "none";
        this.handoffFromOverlay = false;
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
