package com.ytcontent2.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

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
                    if ("none".equals(holder.activeMode)
                        && holder.hasActiveVideo
                        && holder.isPlaying
                        && !holder.audioStreamUrl.isEmpty()) {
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

        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        boolean videoChanged = holder.updateFromJs(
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
            hasPrev
        );

        if (videoChanged && "audio".equals(holder.activeMode)) {
            MediaPlaybackService.updateTrack(getContext());
        } else if (videoChanged && "overlay".equals(holder.activeMode)) {
            FloatingVideoService.start(getContext());
        }

        call.resolve();
    }

    @PluginMethod
    public void clearPlayerState(PluginCall call) {
        PlaybackStateHolder.getInstance().clear();
        FloatingVideoService.stop(getContext());
        MediaPlaybackService.stop(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || Settings.canDrawOverlays(ctx);
        boolean notificationsGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;

        JSObject res = new JSObject();
        res.put("overlayGranted", overlayGranted);
        res.put("notificationsGranted", notificationsGranted);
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
    public void openBatteryOptimizationSettings(PluginCall call) {
        Context ctx = getContext();
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + ctx.getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
            } catch (Exception ignored) {}
        }
        call.resolve();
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
    public void getNativePlaybackPosition(PluginCall call) {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        JSObject res = new JSObject();
        res.put("active", holder.hasActiveVideo);
        res.put("videoId", holder.videoId);
        res.put("currentTime", holder.currentTimeSec);
        res.put("isPlaying", holder.isPlaying);
        res.put("mode", holder.activeMode);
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

    public void onAppPause() {
        PlaybackStateHolder.getInstance().markBackgroundTransition();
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
            boolean recentlyTurnedScreenOff = (System.currentTimeMillis() - screenOffAtMs) < 2500L;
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
        holder.handoffFromOverlay = false;

        if (hadNativeActive) {
            FloatingVideoService.stop(ctx);
            MediaPlaybackService.stop(ctx);
            holder.activeMode = "none";
            if (holder.hasActiveVideo && !holder.videoId.isEmpty()) {
                emitSeekSync(holder.videoId, holder.currentTimeSec, holder.isPlaying);
                if ("overlay".equals(previousMode)) {
                    emitTransportAction("maximize", holder.videoId, holder.currentTimeSec);
                }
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
        if (!holder.hasActiveVideo || !holder.isPlaying) {
            return;
        }
        if (!"none".equals(holder.activeMode)) {
            return;
        }

        Context ctx = getContext();
        boolean canOverlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || Settings.canDrawOverlays(ctx);

        if (preferOverlayForSkin1 && holder.isFloatingOverlaySkin() && canOverlay && isScreenInteractive()) {
            MediaPlaybackService.stop(ctx);
            holder.activeMode = "overlay";
            FloatingVideoService.start(ctx);
        } else if (!holder.audioStreamUrl.isEmpty()) {
            FloatingVideoService.stop(ctx);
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
}
