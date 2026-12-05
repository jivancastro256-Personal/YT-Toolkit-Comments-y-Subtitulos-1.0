package com.ytcontent2.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.ContextCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

@UnstableApi
@CapacitorPlugin(
    name = "YTNativePlayer",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class YTNativePlayerPlugin extends Plugin {

    private boolean appInBackground = false;
    private boolean userLeftApp = false;
    private long screenOffAtMs = 0L;
    private android.content.BroadcastReceiver screenOffReceiver;
    private boolean screenOffRegistered = false;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService bgExecutor = Executors.newSingleThreadExecutor();
    private ExoPlayer dubPlayer;
    private volatile String dubUserAgent = "";
    private String dubVideoId = "";
    private String dubTrackId = "";
    private String lastRequestedDubVideoId = "";
    private String lastRequestedDubTrackId = "";
    private volatile String lastPrefetchedAudioKey = "";
    private final AtomicInteger dubLoadGen = new AtomicInteger(0);
    private boolean dubPrepared = false;
    private double dubPendingSeekSec = 0.0;
    private float dubPendingRate = 1.0f;
    private boolean dubPendingPlaying = false;

    @Override
    public void load() {
        super.load();
        PlaybackStateHolder.getInstance().setPlugin(this);
        registerScreenOffReceiver();
    }

    private void registerScreenOffReceiver() {
        if (screenOffRegistered) return;
        Context ctx = getContext();
        if (ctx == null) return;
        screenOffReceiver = new android.content.BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent != null && Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {
                    screenOffAtMs = System.currentTimeMillis();
                    PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                    if (holder.backgroundAudioEnabled
                        && "none".equals(holder.activeMode)
                        && holder.hasActiveVideo
                        && (holder.isEffectivelyPlaying(6000L) || dubPendingPlaying)
                        && !holder.videoId.isEmpty()) {
                        acquireTransitionWakeLock();
                        holder.markPlayingConfirmed();
                        handleEnterBackground(false);
                    }
                }
            }
        };
        android.content.IntentFilter filter = new android.content.IntentFilter(Intent.ACTION_SCREEN_OFF);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.registerReceiver(screenOffReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                ctx.registerReceiver(screenOffReceiver, filter);
            }
            screenOffRegistered = true;
        } catch (Exception ignored) {}
    }

    @Override
    protected void handleOnDestroy() {
        if (screenOffRegistered && screenOffReceiver != null) {
            try {
                getContext().unregisterReceiver(screenOffReceiver);
            } catch (Exception ignored) {}
            screenOffRegistered = false;
        }
        releaseDubPlayer();
        bgExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void syncPlayerState(PluginCall call) {
        boolean hasActiveVideo = Boolean.TRUE.equals(call.getBoolean("hasActiveVideo", false));
        String videoId = call.getString("videoId", "");
        String title = call.getString("title", "YT Content 2");
        String channelTitle = call.getString("channelTitle", "");
        String thumbnailUrl = call.getString("thumbnailUrl", "");
        String audioStreamUrl = call.getString("audioStreamUrl", "");
        Double currentTimeObj = call.getDouble("currentTime", 0.0);
        Double durationObj = call.getDouble("duration", 0.0);
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        String skinId = call.getString("skinId", "default");
        boolean hasNext = Boolean.TRUE.equals(call.getBoolean("hasNext", false));
        boolean hasPrev = Boolean.TRUE.equals(call.getBoolean("hasPrev", false));
        String audioTrackId = call.getString("audioTrackId", "");
        boolean floatingOverlayEnabled = Boolean.TRUE.equals(call.getBoolean("floatingOverlayEnabled", true));
        boolean backgroundAudioEnabled = Boolean.TRUE.equals(call.getBoolean("backgroundAudioEnabled", true));
        boolean isMobileViewport = Boolean.TRUE.equals(call.getBoolean("isMobileViewport", false));
        boolean audioOnlyMode = Boolean.TRUE.equals(call.getBoolean("audioOnlyMode", false));

        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        String prevVideoId = holder.videoId;
        boolean stateChanged = holder.updateFromJs(
            hasActiveVideo,
            videoId,
            title,
            channelTitle,
            thumbnailUrl,
            audioStreamUrl,
            currentTimeObj != null ? currentTimeObj : 0.0,
            durationObj != null ? durationObj : 0.0,
            isPlaying,
            skinId,
            hasNext,
            hasPrev,
            audioTrackId,
            floatingOverlayEnabled,
            backgroundAudioEnabled,
            isMobileViewport,
            audioOnlyMode
        );
        boolean videoChanged = videoId != null && !videoId.equals(prevVideoId);

        if (holder.hasActiveVideo && holder.isPlaying && holder.backgroundAudioEnabled && !holder.videoId.isEmpty()) {
            String prefetchKey = holder.videoId + "|" + (holder.audioTrackId != null ? holder.audioTrackId : "");
            if (!prefetchKey.equals(lastPrefetchedAudioKey)) {
                lastPrefetchedAudioKey = prefetchKey;
                final String targetVid = holder.videoId;
                final String targetTrack = holder.audioTrackId;
                bgExecutor.execute(() -> NativeYouTubeExtractor.prefetch(targetVid, targetTrack));
            }
        }

        if (stateChanged && "audio".equals(holder.activeMode)) {
            if (!MediaPlaybackService.updateTrack(getContext()) && holder.audioOnlyMode) {
                holder.audioFallbackActive = true;
                holder.activeMode = "none";
                emitAudioFallback(holder.videoId, holder.currentTimeSec, holder.isPlaying);
            }
        } else if (videoChanged && holder.audioOnlyMode && !holder.audioFallbackActive && "none".equals(holder.activeMode) && holder.hasActiveVideo && !holder.videoId.isEmpty()) {
            FloatingVideoService.stop(getContext());
            holder.markBackgroundTransition();
            holder.audioReady = false;
            holder.activeMode = "audio";
            if (!MediaPlaybackService.start(getContext(), false)) {
                holder.audioFallbackActive = true;
                holder.activeMode = "none";
                emitAudioFallback(holder.videoId, holder.currentTimeSec, holder.isPlaying);
            }
        } else if (stateChanged && "overlay".equals(holder.activeMode)) {
            FloatingVideoService.start(getContext());
        }

        call.resolve();
    }

    @PluginMethod
    public void clearPlayerState(PluginCall call) {
        PlaybackStateHolder.getInstance().clear();
        stopDubPlayerInternal(true);
        FloatingVideoService.stop(getContext());
        MediaPlaybackService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void resolveAudioTracks(PluginCall call) {
        final String videoId = call.getString("videoId", "");
        if (videoId == null || videoId.trim().isEmpty()) {
            JSObject empty = new JSObject();
            empty.put("tracks", new JSArray());
            call.resolve(empty);
            return;
        }
        bgExecutor.execute(() -> {
            List<NativeYouTubeExtractor.TrackInfo> tracks =
                NativeYouTubeExtractor.getAudioTracks(videoId.trim());
            JSArray arr = new JSArray();
            for (NativeYouTubeExtractor.TrackInfo t : tracks) {
                JSObject item = new JSObject();
                item.put("trackId", t.trackId);
                item.put("languageCode", t.languageCode);
                item.put("label", t.label);
                item.put("isOriginal", t.isOriginal);
                item.put("isSpanish", t.isSpanish);
                arr.put(item);
            }
            JSObject res = new JSObject();
            res.put("tracks", arr);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void startDubAudio(PluginCall call) {
        final String videoId = call.getString("videoId", "");
        final String trackId = call.getString("trackId", "");
        Double ctObj = call.getDouble("currentTime", 0.0);
        Double rateObj = call.getDouble("playbackRate", 1.0);
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));

        if (videoId == null || videoId.trim().isEmpty()
            || trackId == null || trackId.trim().isEmpty()
            || "original".equalsIgnoreCase(trackId.trim())) {
            stopDubPlayerInternal(true);
            JSObject res = new JSObject();
            res.put("started", false);
            call.resolve(res);
            return;
        }

        final String cleanVideoId = videoId.trim();
        final String cleanTrackId = trackId.trim();
        dubPendingSeekSec = ctObj != null ? Math.max(0.0, ctObj) : 0.0;
        dubPendingRate = rateObj != null ? clampRate(rateObj.floatValue()) : 1.0f;
        dubPendingPlaying = isPlaying;
        lastRequestedDubVideoId = cleanVideoId;
        lastRequestedDubTrackId = cleanTrackId;

        loadAndStartDubOnBackground(cleanVideoId, cleanTrackId, call);
    }

    private void loadAndStartDubOnBackground(
        final String videoId,
        final String trackId,
        final PluginCall call
    ) {
        final int gen = dubLoadGen.incrementAndGet();
        bgExecutor.execute(() -> {
            NativeYouTubeExtractor.ResolvedStream resolved =
                NativeYouTubeExtractor.resolveStream(videoId, trackId, false);
            if (resolved == null || resolved.url == null || resolved.url.isEmpty()) {
                if (call != null) {
                    JSObject res = new JSObject();
                    res.put("started", false);
                    call.resolve(res);
                }
                return;
            }
            mainHandler.post(() -> {
                if (gen != dubLoadGen.get()
                    || appInBackground
                    || !"none".equals(PlaybackStateHolder.getInstance().activeMode)) {
                    if (call != null) {
                        JSObject res = new JSObject();
                        res.put("started", false);
                        call.resolve(res);
                    }
                    return;
                }
                ensureDubPlayer();
                if (dubPlayer == null) {
                    if (call != null) {
                        JSObject res = new JSObject();
                        res.put("started", false);
                        call.resolve(res);
                    }
                    return;
                }
                dubUserAgent = resolved.userAgent != null ? resolved.userAgent : "";
                dubVideoId = videoId;
                dubTrackId = trackId;
                dubPrepared = true;
                dubPlayer.setMediaItem(MediaItem.fromUri(resolved.url));
                long seekMs = Math.max(0L, Math.round(dubPendingSeekSec * 1000.0));
                if (seekMs > 0) {
                    dubPlayer.seekTo(seekMs);
                }
                dubPlayer.setPlaybackSpeed(dubPendingRate);
                dubPlayer.prepare();
                dubPlayer.setPlayWhenReady(dubPendingPlaying);

                if (call != null) {
                    JSObject res = new JSObject();
                    res.put("started", true);
                    call.resolve(res);
                }
            });
        });
    }

    @PluginMethod
    public void syncDubAudio(PluginCall call) {
        final Double currentTime = call.hasOption("currentTime") ? call.getDouble("currentTime") : null;
        final Boolean isPlaying = call.hasOption("isPlaying") ? call.getBoolean("isPlaying") : null;
        final Double playbackRate = call.hasOption("playbackRate") ? call.getDouble("playbackRate") : null;
        final boolean forceSeek = Boolean.TRUE.equals(call.getBoolean("forceSeek", false));

        mainHandler.post(() -> {
            if (currentTime != null && Double.isFinite(currentTime) && currentTime >= 0) {
                dubPendingSeekSec = currentTime;
            }
            if (isPlaying != null) {
                dubPendingPlaying = isPlaying;
            }
            if (playbackRate != null && Double.isFinite(playbackRate)) {
                dubPendingRate = clampRate(playbackRate.floatValue());
            }

            if (dubPlayer == null || !dubPrepared) {
                if (!appInBackground
                    && "none".equals(PlaybackStateHolder.getInstance().activeMode)
                    && !lastRequestedDubVideoId.isEmpty()
                    && !lastRequestedDubTrackId.isEmpty()
                    && lastRequestedDubVideoId.equals(PlaybackStateHolder.getInstance().videoId)) {
                    loadAndStartDubOnBackground(lastRequestedDubVideoId, lastRequestedDubTrackId, null);
                }
                call.resolve();
                return;
            }

            if (currentTime != null && Double.isFinite(currentTime) && currentTime >= 0) {
                double playerSec = dubPlayer.getCurrentPosition() / 1000.0;
                if (forceSeek || Math.abs(playerSec - currentTime) > 0.38) {
                    dubPlayer.seekTo(Math.max(0L, Math.round(currentTime * 1000.0)));
                }
            }
            if (playbackRate != null && Double.isFinite(playbackRate)) {
                dubPlayer.setPlaybackSpeed(dubPendingRate);
            }
            if (isPlaying != null) {
                dubPlayer.setPlayWhenReady(isPlaying);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void stopDubAudio(PluginCall call) {
        stopDubPlayerInternal(true);
        call.resolve();
    }

    private float clampRate(float r) {
        return Math.max(0.25f, Math.min(4.0f, r));
    }

    private void ensureDubPlayer() {
        if (dubPlayer != null) return;
        Context ctx = getContext();
        if (ctx == null) return;
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();
        DefaultMediaSourceFactory msFactory = new DefaultMediaSourceFactory(
            (DataSource.Factory) () -> {
                DefaultHttpDataSource.Factory f = new DefaultHttpDataSource.Factory()
                    .setAllowCrossProtocolRedirects(true)
                    .setConnectTimeoutMs(15000)
                    .setReadTimeoutMs(15000);
                String ua = dubUserAgent;
                if (ua != null && !ua.isEmpty()) {
                    f.setUserAgent(ua);
                }
                return f.createDataSource();
            }
        );
        // handleAudioFocus = false para no pausar el iframe muteado de YouTube
        dubPlayer = new ExoPlayer.Builder(ctx)
            .setMediaSourceFactory(msFactory)
            .setAudioAttributes(attrs, false)
            .build();
    }

    private void stopDubPlayerInternal(boolean clearRequested) {
        dubLoadGen.incrementAndGet();
        if (clearRequested) {
            lastRequestedDubVideoId = "";
            lastRequestedDubTrackId = "";
            dubPendingPlaying = false;
        }
        mainHandler.post(() -> {
            dubPrepared = false;
            dubVideoId = "";
            dubTrackId = "";
            if (dubPlayer != null) {
                try {
                    dubPlayer.pause();
                    dubPlayer.stop();
                    dubPlayer.clearMediaItems();
                } catch (Exception ignored) {}
            }
        });
    }

    private void releaseDubPlayer() {
        dubLoadGen.incrementAndGet();
        mainHandler.post(() -> {
            dubPrepared = false;
            if (dubPlayer != null) {
                try {
                    dubPlayer.release();
                } catch (Exception ignored) {}
                dubPlayer = null;
            }
        });
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || Settings.canDrawOverlays(ctx);
        boolean notificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
        boolean batteryUnrestricted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            batteryUnrestricted = pm == null || pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        JSObject res = new JSObject();
        res.put("overlayGranted", overlayGranted);
        res.put("notificationsGranted", notificationsGranted);
        res.put("batteryUnrestricted", batteryUnrestricted);
        res.put("androidSdk", Build.VERSION.SDK_INT);
        call.resolve(res);
    }

    @PluginMethod
    public void requestOverlayPermission(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(ctx)) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + ctx.getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject res = new JSObject();
            res.put("granted", true);
            call.resolve(res);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermissionCallback");
    }

    @PermissionCallback
    private void notificationPermissionCallback(PluginCall call) {
        boolean granted = getPermissionState("notifications") == PermissionState.GRANTED;
        JSObject res = new JSObject();
        res.put("granted", granted);
        call.resolve(res);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                try {
                    Intent directIntent = new Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + ctx.getPackageName())
                    );
                    directIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(directIntent);
                    call.resolve();
                    return;
                } catch (Exception ignored) {}
            }
        }
        openBatterySettingsFallback(ctx);
        call.resolve();
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        openBatterySettingsFallback(getContext());
        call.resolve();
    }

    private void openBatterySettingsFallback(Context ctx) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception e) {
            try {
                Intent listIntent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                listIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(listIntent);
            } catch (Exception ignored) {}
        }
    }

    @PluginMethod
    public void openFloatingWindowNow(PluginCall call) {
        Context ctx = getContext();
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        JSObject res = new JSObject();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(ctx)) {
            res.put("started", false);
            res.put("reason", "overlay_permission_required");
            call.resolve(res);
            return;
        }
        if (!holder.hasActiveVideo || holder.videoId.isEmpty()) {
            res.put("started", false);
            res.put("reason", "no_active_video");
            call.resolve(res);
            return;
        }

        MediaPlaybackService.stop(ctx);
        FloatingVideoService.start(ctx);
        res.put("started", true);
        call.resolve(res);
    }

    @PluginMethod
    public void closeFloatingWindow(PluginCall call) {
        FloatingVideoService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setAudioOnlyMode(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Context ctx = getContext();
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();

        if (enabled) {
            if (call.hasOption("videoId")) {
                String videoId = call.getString("videoId", holder.videoId);
                String title = call.getString("title", holder.title);
                String channelTitle = call.getString("channelTitle", holder.channelTitle);
                String thumbnailUrl = call.getString("thumbnailUrl", holder.thumbnailUrl);
                String audioStreamUrl = call.getString("audioStreamUrl", holder.audioStreamUrl);
                String audioTrackId = call.getString("audioTrackId", holder.audioTrackId);
                Double ctObj = call.hasOption("currentTime") ? call.getDouble("currentTime") : null;
                Double durObj = call.hasOption("duration") ? call.getDouble("duration") : null;
                boolean isPlaying = call.hasOption("isPlaying")
                    ? Boolean.TRUE.equals(call.getBoolean("isPlaying", holder.isPlaying))
                    : holder.isPlaying;
                boolean hasNext = call.hasOption("hasNext")
                    ? Boolean.TRUE.equals(call.getBoolean("hasNext", holder.hasNext))
                    : holder.hasNext;
                boolean hasPrev = call.hasOption("hasPrev")
                    ? Boolean.TRUE.equals(call.getBoolean("hasPrev", holder.hasPrev))
                    : holder.hasPrev;

                holder.updateFromJs(
                    videoId != null && !videoId.isEmpty(),
                    videoId,
                    title,
                    channelTitle,
                    thumbnailUrl,
                    audioStreamUrl,
                    ctObj != null ? ctObj : holder.currentTimeSec,
                    durObj != null ? durObj : holder.durationSec,
                    isPlaying,
                    holder.skinId.isEmpty() ? "skin_spotify" : holder.skinId,
                    hasNext,
                    hasPrev,
                    audioTrackId,
                    holder.floatingOverlayEnabled,
                    holder.backgroundAudioEnabled,
                    true,
                    true
                );
            } else {
                holder.audioOnlyMode = true;
            }

            holder.audioFallbackActive = false;
            holder.audioReady = false;
            holder.handoffFromOverlay = false;
            holder.clearResumeProtection();
            holder.markBackgroundTransition();
            if (holder.isPlaying) {
                holder.markPlayingConfirmed();
            }
            stopDubPlayerInternal(false);
            FloatingVideoService.stop(ctx);

            boolean startedAudio = false;
            boolean enteredFallback = false;
            if (holder.hasActiveVideo && !holder.videoId.isEmpty()) {
                holder.activeMode = "audio";
                startedAudio = MediaPlaybackService.start(ctx, false);
                if (!startedAudio) {
                    holder.audioFallbackActive = true;
                    holder.activeMode = "none";
                    enteredFallback = true;
                }
            }

            JSObject res = new JSObject();
            res.put("active", startedAudio);
            res.put("audioReady", holder.audioReady);
            res.put("fallback", enteredFallback);
            res.put("mode", holder.activeMode);
            res.put("currentTime", holder.currentTimeSec);
            res.put("isPlaying", holder.isPlaying);
            res.put("videoId", holder.videoId);
            call.resolve(res);
            return;
        }

        // Volver a modo Video normal conservando el minuto y segundo exacto actual
        if ("audio".equals(holder.activeMode)) {
            MediaPlaybackService.syncLivePositionNow();
        }
        double exactTime = Math.max(0.0, holder.currentTimeSec);
        boolean wasPlaying = holder.isPlaying;

        holder.audioOnlyMode = false;
        holder.audioReady = false;
        holder.audioFallbackActive = false;
        holder.handoffFromOverlay = false;

        if ("audio".equals(holder.activeMode)) {
            if (holder.hasActiveVideo && !holder.videoId.isEmpty() && exactTime > 0.0) {
                holder.markResumeProtection(holder.videoId, exactTime);
            }
            MediaPlaybackService.stop(ctx);
            holder.activeMode = "none";
        }

        JSObject res = new JSObject();
        res.put("active", false);
        res.put("audioReady", false);
        res.put("fallback", false);
        res.put("mode", holder.activeMode);
        res.put("currentTime", exactTime);
        res.put("isPlaying", wasPlaying);
        res.put("videoId", holder.videoId);
        call.resolve(res);
    }

    @PluginMethod
    public void controlNativeAudio(PluginCall call) {
        String action = call.getString("action", "");
        Double seekSec = call.hasOption("currentTime") ? call.getDouble("currentTime") : null;
        Context ctx = getContext();
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();

        if (holder.audioFallbackActive) {
            if ("play".equals(action)) {
                holder.markPlayingConfirmed();
            } else if ("pause".equals(action)) {
                holder.markExplicitPause();
            } else if ("seek".equals(action) && seekSec != null && Double.isFinite(seekSec)) {
                holder.currentTimeSec = Math.max(0.0, seekSec);
            }
            JSObject res = new JSObject();
            res.put("active", false);
            res.put("audioReady", false);
            res.put("fallback", true);
            res.put("mode", holder.activeMode);
            res.put("currentTime", holder.currentTimeSec);
            res.put("isPlaying", holder.isPlaying);
            call.resolve(res);
            return;
        }

        if ("play".equals(action)) {
            holder.markPlayingConfirmed();
            holder.markBackgroundTransition();
            if (!"audio".equals(holder.activeMode)
                && holder.audioOnlyMode
                && holder.hasActiveVideo
                && !holder.videoId.isEmpty()) {
                holder.activeMode = "audio";
                holder.audioReady = false;
                if (!MediaPlaybackService.start(ctx, false)) {
                    holder.audioFallbackActive = true;
                    holder.activeMode = "none";
                }
            } else if ("audio".equals(holder.activeMode)) {
                if (!MediaPlaybackService.play(ctx)) {
                    holder.audioFallbackActive = true;
                    holder.audioReady = false;
                    holder.activeMode = "none";
                }
            }
        } else if ("pause".equals(action)) {
            holder.markExplicitPause();
            MediaPlaybackService.pause(ctx);
        } else if ("seek".equals(action) && seekSec != null && Double.isFinite(seekSec)) {
            double target = Math.max(0.0, seekSec);
            holder.currentTimeSec = target;
            if ("audio".equals(holder.activeMode)) {
                MediaPlaybackService.seekTo(ctx, target);
            }
        }

        JSObject res = new JSObject();
        res.put("active", "audio".equals(holder.activeMode) && !holder.audioFallbackActive);
        res.put("audioReady", holder.audioReady);
        res.put("fallback", holder.audioFallbackActive);
        res.put("mode", holder.activeMode);
        res.put("currentTime", holder.currentTimeSec);
        res.put("isPlaying", holder.isPlaying);
        call.resolve(res);
    }

    @PluginMethod
    public void getNativePlaybackPosition(PluginCall call) {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if ("audio".equals(holder.activeMode)) {
            MediaPlaybackService.syncLivePositionNow();
        } else if ("overlay".equals(holder.activeMode)) {
            FloatingVideoService.syncLivePositionNow();
        }
        JSObject res = new JSObject();
        res.put("active", holder.hasActiveVideo);
        res.put("videoId", holder.videoId);
        res.put("currentTime", holder.currentTimeSec);
        res.put("duration", holder.durationSec);
        res.put("isPlaying", holder.isPlaying);
        res.put("mode", holder.activeMode);
        res.put("audioOnly", holder.audioOnlyMode);
        res.put("audioReady", holder.audioReady);
        res.put("audioFallback", holder.audioFallbackActive);
        call.resolve(res);
    }

    @PluginMethod
    public void setSystemBarsTheme(PluginCall call) {
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", false));
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).applySystemBarsTheme(isDark);
        }
        call.resolve();
    }

    @PluginMethod
    public void setNativeFullscreen(PluginCall call) {
        boolean fullscreen = Boolean.TRUE.equals(call.getBoolean("fullscreen", false));
        if (getActivity() instanceof MainActivity) {
            ((MainActivity) getActivity()).setNativeFullscreen(fullscreen);
        }
        call.resolve();
    }

    private void acquireTransitionWakeLock() {
        try {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "YTContent2:ScreenOffTransitionLock"
                );
                wl.setReferenceCounted(false);
                wl.acquire(4500L);
            }
        } catch (Exception ignored) {}
    }

    public void onAppPause() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.markBackgroundTransition();
        boolean effectivelyPlaying = holder.isEffectivelyPlaying(6000L) || dubPendingPlaying;
        if (holder.audioOnlyMode
            && holder.backgroundAudioEnabled
            && holder.hasActiveVideo
            && !holder.videoId.isEmpty()
            && effectivelyPlaying) {
            acquireTransitionWakeLock();
            holder.markPlayingConfirmed();
            if ("none".equals(holder.activeMode)) {
                handleEnterBackground(false);
            }
            return;
        }
        if (!isScreenInteractive()
            && holder.backgroundAudioEnabled
            && "none".equals(holder.activeMode)
            && holder.hasActiveVideo
            && !holder.videoId.isEmpty()
            && effectivelyPlaying) {
            acquireTransitionWakeLock();
            holder.markPlayingConfirmed();
            handleEnterBackground(false);
        }
    }

    public void onAppUserLeaveHint() {
        appInBackground = true;
        userLeftApp = true;
        PlaybackStateHolder.getInstance().markBackgroundTransition();
        handleEnterBackground(true);
    }

    public void onAppStop() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (!appInBackground || "none".equals(holder.activeMode)) {
            appInBackground = true;
            boolean recentlyTurnedScreenOff = (System.currentTimeMillis() - screenOffAtMs) < 3500L;
            boolean preferOverlay = userLeftApp && !recentlyTurnedScreenOff && isScreenInteractive();
            handleEnterBackground(preferOverlay);
        }
    }

    public void onAppResume() {
        appInBackground = false;
        userLeftApp = false;
        Context ctx = getContext();
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.clearBackgroundTransition();
        String previousMode = holder.activeMode;
        boolean hadNativeActive = !"none".equals(previousMode);

        if (!hadNativeActive) {
            holder.handoffFromOverlay = false;
            return;
        }

        // 1. Capturar primero el tiempo exacto real antes de detener/resincronizar servicios
        if ("overlay".equals(previousMode)) {
            FloatingVideoService.syncLivePositionNow();
        } else if ("audio".equals(previousMode)) {
            MediaPlaybackService.syncLivePositionNow();
        }

        double capturedTime = Math.max(0.0, holder.currentTimeSec);
        boolean capturedPlaying = holder.isPlaying;

        // 2. En Solo Audio, mantener MediaPlaybackService sonando sin corte ni reinicio al volver a la app
        if (holder.audioOnlyMode && "audio".equals(previousMode)) {
            holder.handoffFromOverlay = false;
            if (holder.hasActiveVideo && !holder.videoId.isEmpty()) {
                emitSeekSync(holder.videoId, capturedTime, capturedPlaying);
            }
            return;
        }

        // 3. En modo Video, proteger el segundo real capturado para que no se pise con 0:00 al despertar el IFrame
        if (holder.hasActiveVideo && !holder.videoId.isEmpty() && capturedTime > 0.0) {
            holder.markResumeProtection(holder.videoId, capturedTime);
        }

        FloatingVideoService.stop(ctx);
        MediaPlaybackService.stop(ctx);
        holder.activeMode = "none";
        holder.handoffFromOverlay = false;

        if (holder.hasActiveVideo && !holder.videoId.isEmpty()) {
            emitSeekSync(holder.videoId, capturedTime, capturedPlaying);
            if ("overlay".equals(previousMode)) {
                emitTransportAction("maximize", holder.videoId, capturedTime);
            }
        }
    }

    private boolean isScreenInteractive() {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        if (pm == null) return true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT_WATCH) {
            return pm.isInteractive();
        }
        return true;
    }

    private void handleEnterBackground(boolean preferOverlayForSkin1) {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (!holder.hasActiveVideo
            || holder.videoId.isEmpty()
            || (!holder.isEffectivelyPlaying(6000L) && !dubPendingPlaying)) {
            return;
        }

        // Si ya está sonando en Solo Audio nativo, mantener sin cortes ni ventana flotante
        if (holder.audioOnlyMode && "audio".equals(holder.activeMode)) {
            return;
        }

        if (!"none".equals(holder.activeMode)) {
            return;
        }

        if (dubPlayer != null && dubPrepared) {
            long posMs = dubPlayer.getCurrentPosition();
            if (posMs > 0) {
                holder.currentTimeSec = posMs / 1000.0;
            }
        }
        stopDubPlayerInternal(false);

        Context ctx = getContext();
        boolean canOverlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || Settings.canDrawOverlays(ctx);

        // En Solo Audio nunca abrir ventana flotante; reintentar audio nativo incluso si antes había caído en respaldo
        if (holder.audioOnlyMode) {
            FloatingVideoService.stop(ctx);
            holder.audioFallbackActive = false;
            holder.audioReady = false;
            holder.markPlayingConfirmed();
            holder.activeMode = "audio";
            if (!MediaPlaybackService.start(ctx, false)) {
                holder.audioFallbackActive = true;
                holder.activeMode = "none";
            }
            return;
        }

        if (preferOverlayForSkin1 && holder.isFloatingOverlaySkin() && canOverlay && isScreenInteractive()) {
            MediaPlaybackService.stop(ctx);
            holder.activeMode = "overlay";
            FloatingVideoService.start(ctx);
        } else if (holder.backgroundAudioEnabled) {
            FloatingVideoService.stop(ctx);
            holder.markPlayingConfirmed();
            holder.activeMode = "audio";
            MediaPlaybackService.start(ctx, false);
        }
    }

    public void emitSeekSync(String videoId, double currentTime, boolean isPlaying) {
        if (getBridge() == null) return;
        JSObject data = new JSObject();
        data.put("videoId", videoId != null ? videoId : "");
        data.put("currentTime", currentTime);
        data.put("isPlaying", isPlaying);
        getBridge().executeOnMainThread(() -> notifyListeners("nativeSeekSync", data));
    }

    public void emitTransportAction(String action, String videoId, double currentTime) {
        if (getBridge() == null) return;
        JSObject data = new JSObject();
        data.put("action", action);
        data.put("videoId", videoId != null ? videoId : "");
        data.put("currentTime", currentTime);
        getBridge().executeOnMainThread(() -> notifyListeners("nativeTransportAction", data));
    }

    public void emitAudioFallback(String videoId, double currentTime, boolean isPlaying) {
        if (getBridge() == null) return;
        JSObject data = new JSObject();
        data.put("videoId", videoId != null ? videoId : "");
        data.put("currentTime", currentTime);
        data.put("isPlaying", isPlaying);
        getBridge().executeOnMainThread(() -> notifyListeners("nativeAudioFallback", data));
    }

    public void emitAudioReady(String videoId, double currentTime, boolean isPlaying) {
        if (getBridge() == null) return;
        JSObject data = new JSObject();
        data.put("videoId", videoId != null ? videoId : "");
        data.put("currentTime", currentTime);
        data.put("isPlaying", isPlaying);
        getBridge().executeOnMainThread(() -> notifyListeners("nativeAudioReady", data));
    }
}
