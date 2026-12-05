package com.ytcontent2.app;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

@UnstableApi
public class FloatingVideoService extends Service {

    public static final String CHANNEL_ID = "yt_content_2_overlay_channel";
    public static final int NOTIFICATION_ID = 2002;
    public static final String ACTION_START = "com.ytcontent2.app.action.OVERLAY_START";
    public static final String ACTION_STOP = "com.ytcontent2.app.action.OVERLAY_STOP";

    private static final long CONTROLS_AUTO_HIDE_MS = 2000L;
    private static final long DOUBLE_TAP_WINDOW_MS = 235L;
    private static final int SIDE_MARGIN_DP = 10;

    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private FrameLayout rootContainer;
    private WebView webView;
    private View gestureOverlay;

    // Capa de controles limpia activada con 1 toque (se oculta a los 2 segundos)
    private FrameLayout controlsLayer;
    private OverlayIconView maximizeIconView;
    private OverlayIconView closeIconView;
    private OverlayIconView prevIconView;
    private OverlayIconView playPauseIconView;
    private OverlayIconView nextIconView;
    private boolean controlsVisible = false;

    // Zona inferior discreta para cerrar al arrastrar la ventana flotante
    private FrameLayout closeDropZoneContainer;
    private LinearLayout closeDropBadge;
    private TextView closeDropIcon;
    private TextView closeDropLabel;
    private WindowManager.LayoutParams closeDropZoneParams;
    private boolean closeDropZoneAttached = false;
    private boolean isHoveringCloseZone = false;

    private Handler mainHandler;
    private int screenWidth;
    private int screenHeight;
    private int lastCompactWidth = 0;

    private BroadcastReceiver screenOffReceiver;
    private boolean screenOffRegistered = false;
    private boolean viewAttached = false;

    private static volatile FloatingVideoService activeInstance = null;

    // Pista de audio doblada nativa cuando el video usa un idioma distinto al original
    private ExoPlayer dubPlayer;
    private ExecutorService dubExecutor;
    private final AtomicInteger dubLoadGen = new AtomicInteger(0);
    private volatile String dubUserAgent = "";
    private boolean dubPrepared = false;
    private String loadedDubVideoId = "";
    private String loadedDubTrackId = "";

    private volatile double initialStartSec = 0.0;
    private volatile boolean overlayPlaybackReady = false;
    private volatile String overlayVideoId = "";

    private final Runnable hideControlsRunnable = this::hideControls;
    private final Runnable pendingSingleTapRunnable = this::toggleControlsVisibility;

    public static void start(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(context)) {
            return;
        }
        Intent intent = new Intent(context, FloatingVideoService.class);
        intent.setAction(ACTION_START);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void stop(Context context) {
        Intent intent = new Intent(context, FloatingVideoService.class);
        context.stopService(intent);
    }

    public static void syncLivePositionNow() {
        FloatingVideoService svc = activeInstance;
        if (svc != null) {
            svc.captureLivePositionBeforeStop();
        }
    }

    private void captureLivePositionBeforeStop() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.handoffFromOverlay = true;
        if (dubPlayer != null && dubPrepared) {
            try {
                long posMs = dubPlayer.getCurrentPosition();
                double dubSec = posMs / 1000.0;
                if (posMs > 0 && (initialStartSec <= 1.5 || dubSec >= Math.max(0.5, initialStartSec - 2.5))) {
                    holder.currentTimeSec = dubSec;
                }
            } catch (Exception ignored) {}
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        activeInstance = this;
        mainHandler = new Handler(Looper.getMainLooper());
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        createNotificationChannel();
        registerScreenOffReceiver();
    }

    private void registerScreenOffReceiver() {
        screenOffReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                if (Intent.ACTION_SCREEN_OFF.equals(intent.getAction())) {
                    PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                    boolean wasPlaying = holder.isEffectivelyPlaying(2500L);
                    if (dubPlayer != null && dubPrepared) {
                        long posMs = dubPlayer.getCurrentPosition();
                        if (posMs > 0) {
                            holder.currentTimeSec = posMs / 1000.0;
                        }
                    }
                    stopFloatingDubAudio();
                    if (webView != null) {
                        webView.evaluateJavascript("if(window.__ytFloatPause){window.__ytFloatPause();}", null);
                    }
                    if (wasPlaying
                        && holder.backgroundAudioEnabled
                        && holder.hasActiveVideo
                        && !holder.videoId.isEmpty()) {
                        try {
                            PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                            if (pm != null) {
                                PowerManager.WakeLock wl = pm.newWakeLock(
                                    PowerManager.PARTIAL_WAKE_LOCK,
                                    "YTContent2:OverlayToAudioLock"
                                );
                                wl.setReferenceCounted(false);
                                wl.acquire(4000L);
                            }
                        } catch (Exception ignored) {}

                        holder.handoffFromOverlay = true;
                        holder.markPlayingConfirmed();
                        holder.activeMode = "audio";
                        // Iniciar el servicio de audio mientras FloatingVideoService sigue activo en primer plano
                        MediaPlaybackService.start(context, true);

                        if (mainHandler != null) {
                            mainHandler.postDelayed(() -> {
                                if ("audio".equals(PlaybackStateHolder.getInstance().activeMode)) {
                                    hideCloseDropZone();
                                    removeOverlayView();
                                    stopForegroundCompat();
                                    stopSelf();
                                }
                            }, 220L);
                        } else {
                            hideCloseDropZone();
                            removeOverlayView();
                            stopForegroundCompat();
                            stopSelf();
                        }
                    }
                }
            }
        };
        IntentFilter filter = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenOffReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(screenOffReceiver, filter);
        }
        screenOffRegistered = true;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            closeOverlayAndSync();
            return START_NOT_STICKY;
        }

        startInForeground(buildNotification());
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.activeMode = "overlay";
        holder.handoffFromOverlay = false;

        if (!viewAttached) {
            createOverlayWindow();
        } else {
            reloadVideoInOverlay();
        }
        return START_NOT_STICKY;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private int getStatusBarHeight() {
        int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        if (resId > 0) {
            return getResources().getDimensionPixelSize(resId);
        }
        return dp(28);
    }

    private int getMinTopY() {
        return Math.max(dp(10), getStatusBarHeight() + dp(8));
    }

    private void refreshScreenMetrics() {
        DisplayMetrics metrics = getResources().getDisplayMetrics();
        screenWidth = Math.max(dp(240), metrics.widthPixels);
        screenHeight = Math.max(dp(240), metrics.heightPixels);
    }

    private int getMaxOverlayWidth() {
        return Math.max(dp(180), screenWidth - dp(SIDE_MARGIN_DP * 2));
    }

    private int getMinOverlayWidth() {
        int maxW = getMaxOverlayWidth();
        return Math.min(maxW, Math.max(dp(150), Math.round(screenWidth * 0.50f)));
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        refreshScreenMetrics();
        if (!viewAttached || windowManager == null || rootContainer == null || layoutParams == null) {
            return;
        }
        int minW = getMinOverlayWidth();
        int maxW = getMaxOverlayWidth();
        boolean wasExpanded = layoutParams.width >= (maxW - dp(8));

        int clampedW = Math.max(minW, Math.min(maxW, layoutParams.width));
        if (wasExpanded) {
            clampedW = maxW;
        }
        int clampedH = Math.round(clampedW * 9f / 16f);

        layoutParams.width = clampedW;
        layoutParams.height = clampedH;

        int minX = Math.min(dp(SIDE_MARGIN_DP), Math.max(0, (screenWidth - clampedW) / 2));
        int maxX = Math.max(minX, screenWidth - clampedW - minX);
        int minY = getMinTopY();
        int maxY = Math.max(minY, screenHeight - clampedH - dp(SIDE_MARGIN_DP));
        if (wasExpanded) {
            layoutParams.x = Math.max(0, (screenWidth - clampedW) / 2);
        } else {
            layoutParams.x = Math.max(minX, Math.min(maxX, layoutParams.x));
        }
        layoutParams.y = Math.max(minY, Math.min(maxY, layoutParams.y));

        try {
            windowManager.updateViewLayout(rootContainer, layoutParams);
        } catch (Exception ignored) {}
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void createOverlayWindow() {
        if (windowManager == null) return;
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();

        refreshScreenMetrics();
        int minW = getMinOverlayWidth();
        int maxW = getMaxOverlayWidth();
        int initialWidth = Math.max(minW, Math.min(maxW, Math.round(screenWidth * 0.60f)));
        int initialHeight = Math.round(initialWidth * 9f / 16f);
        lastCompactWidth = initialWidth;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
            initialWidth,
            initialHeight,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.START;
        layoutParams.x = Math.max(dp(SIDE_MARGIN_DP), screenWidth - initialWidth - dp(SIDE_MARGIN_DP));
        int minTopY = getMinTopY();
        int maxBottomY = Math.max(minTopY, screenHeight - initialHeight - dp(SIDE_MARGIN_DP));
        layoutParams.y = Math.min(maxBottomY, minTopY);

        // Contenedor 100% limpio por defecto con bordes redondeados y proporción 16:9
        rootContainer = new FrameLayout(this);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.BLACK);
        bg.setCornerRadius(dp(12));
        bg.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
        rootContainer.setBackground(bg);
        rootContainer.setClipToOutline(true);
        rootContainer.setElevation(dp(12));

        webView = new WebView(this);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        webView.setBackgroundColor(Color.BLACK);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient());
        webView.addJavascriptInterface(new AndroidOverlayBridge(), "AndroidOverlay");

        rootContainer.addView(
            webView,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );

        // Capa transparente de gestos sobre todo el video:
        // 1 toque muestra controles (2s), doble toque maximiza al ancho, 1 dedo mueve, 2 dedos escala
        gestureOverlay = new View(this);
        gestureOverlay.setBackgroundColor(Color.TRANSPARENT);
        gestureOverlay.setClickable(true);
        gestureOverlay.setOnTouchListener(new FloatingPipTouchListener());
        rootContainer.addView(
            gestureOverlay,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );

        buildControlsOverlay(holder.isPlaying);
        rootContainer.addView(
            controlsLayer,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );

        windowManager.addView(rootContainer, layoutParams);
        viewAttached = true;

        loadVideoHtml(holder.videoId, holder.currentTimeSec, holder.isPlaying, isDubTrackSelected(holder));
        syncFloatingDubAudioFromHolder();
    }

    private void buildControlsOverlay(boolean initialPlaying) {
        controlsLayer = new FrameLayout(this);
        controlsLayer.setBackgroundColor(Color.parseColor("#66000000"));
        controlsLayer.setVisibility(View.GONE);
        controlsLayer.setAlpha(0f);
        controlsLayer.setClickable(false);
        controlsLayer.setFocusable(false);
        controlsVisible = false;

        // Fila superior derecha: únicamente Maximizar (⤢) y Cerrar (✕)
        LinearLayout topRightBar = new LinearLayout(this);
        topRightBar.setOrientation(LinearLayout.HORIZONTAL);
        topRightBar.setGravity(Gravity.CENTER_VERTICAL);

        maximizeIconView = new OverlayIconView(this, OverlayIconView.IconType.MAXIMIZE);
        maximizeIconView.setOnClickListener(v -> {
            hideControls();
            maximizeIntoApp();
        });

        closeIconView = new OverlayIconView(this, OverlayIconView.IconType.CLOSE);
        closeIconView.setOnClickListener(v -> closeOverlayAndSync());

        int topBtnW = dp(34);
        int topBtnH = dp(34);
        LinearLayout.LayoutParams maxLp = new LinearLayout.LayoutParams(topBtnW, topBtnH);
        maxLp.rightMargin = dp(2);
        topRightBar.addView(maximizeIconView, maxLp);
        topRightBar.addView(closeIconView, new LinearLayout.LayoutParams(topBtnW, topBtnH));

        FrameLayout.LayoutParams topRightLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP | Gravity.END
        );
        topRightLp.topMargin = dp(4);
        topRightLp.rightMargin = dp(4);
        controlsLayer.addView(topRightBar, topRightLp);

        // Fila inferior centrada: Anterior (⏮), Play/Pausa (⏸ / ▶), Siguiente (⏭)
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBar.setOrientation(LinearLayout.HORIZONTAL);
        bottomBar.setGravity(Gravity.CENTER);

        prevIconView = new OverlayIconView(this, OverlayIconView.IconType.PREV);
        prevIconView.setOnClickListener(v -> {
            resetAutoHideControls();
            handleOverlayPrev();
        });

        playPauseIconView = new OverlayIconView(
            this,
            initialPlaying ? OverlayIconView.IconType.PAUSE : OverlayIconView.IconType.PLAY
        );
        playPauseIconView.setOnClickListener(v -> {
            resetAutoHideControls();
            handleOverlayTogglePlayPause();
        });

        nextIconView = new OverlayIconView(this, OverlayIconView.IconType.NEXT);
        nextIconView.setOnClickListener(v -> {
            resetAutoHideControls();
            handleOverlayNext();
        });

        int transportBtnW = dp(44);
        int transportBtnH = dp(36);
        LinearLayout.LayoutParams prevLp = new LinearLayout.LayoutParams(transportBtnW, transportBtnH);
        prevLp.rightMargin = dp(10);
        LinearLayout.LayoutParams playLp = new LinearLayout.LayoutParams(dp(48), transportBtnH);
        playLp.rightMargin = dp(10);

        bottomBar.addView(prevIconView, prevLp);
        bottomBar.addView(playPauseIconView, playLp);
        bottomBar.addView(nextIconView, new LinearLayout.LayoutParams(transportBtnW, transportBtnH));

        FrameLayout.LayoutParams bottomLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
        );
        bottomLp.bottomMargin = dp(4);
        controlsLayer.addView(bottomBar, bottomLp);
    }

    private void syncPlayPauseIcon(boolean playing) {
        if (playPauseIconView == null) return;
        playPauseIconView.setIconType(
            playing ? OverlayIconView.IconType.PAUSE : OverlayIconView.IconType.PLAY
        );
    }

    private void toggleControlsVisibility() {
        if (controlsVisible) {
            hideControls();
        } else {
            showControlsWithAutoHide();
        }
    }

    private void showControlsWithAutoHide() {
        if (controlsLayer == null) return;
        syncPlayPauseIcon(PlaybackStateHolder.getInstance().isPlaying);
        controlsVisible = true;
        controlsLayer.animate().cancel();
        controlsLayer.setVisibility(View.VISIBLE);
        controlsLayer.animate().alpha(1f).setDuration(150L).start();
        resetAutoHideControls();
    }

    private void resetAutoHideControls() {
        if (mainHandler == null) return;
        mainHandler.removeCallbacks(hideControlsRunnable);
        mainHandler.postDelayed(hideControlsRunnable, CONTROLS_AUTO_HIDE_MS);
    }

    private void hideControls() {
        if (mainHandler != null) {
            mainHandler.removeCallbacks(hideControlsRunnable);
        }
        controlsVisible = false;
        if (controlsLayer == null || controlsLayer.getVisibility() != View.VISIBLE) return;
        controlsLayer.animate().cancel();
        controlsLayer
            .animate()
            .alpha(0f)
            .setDuration(160L)
            .withEndAction(() -> {
                if (!controlsVisible && controlsLayer != null) {
                    controlsLayer.setVisibility(View.GONE);
                }
            })
            .start();
    }

    private void handleOverlayTogglePlayPause() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        boolean nextPlaying = !holder.isPlaying;
        if (nextPlaying) {
            holder.markPlayingConfirmed();
        } else {
            holder.markExplicitPause();
        }
        syncPlayPauseIcon(nextPlaying);
        if (dubPlayer != null && dubPrepared) {
            dubPlayer.setPlayWhenReady(nextPlaying);
        }
        if (webView != null) {
            webView.evaluateJavascript("if(window.__ytFloatToggle){window.__ytFloatToggle();}", null);
        }
    }

    private void handleOverlayPrev() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (holder.hasPrev) {
            holder.notifyTransportAction("prev", holder.videoId, holder.currentTimeSec);
        } else {
            holder.currentTimeSec = 0;
            if (dubPlayer != null && dubPrepared) {
                dubPlayer.seekTo(0L);
            }
            if (webView != null) {
                webView.evaluateJavascript("if(window.__ytFloatSeekZero){window.__ytFloatSeekZero();}", null);
            }
        }
    }

    private void handleOverlayNext() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (holder.hasNext) {
            holder.notifyTransportAction("next", holder.videoId, holder.currentTimeSec);
        }
    }

    private void toggleDoubleTapWidth() {
        if (layoutParams == null || windowManager == null || rootContainer == null) return;
        hideControls();

        int minW = getMinOverlayWidth();
        int maxW = getMaxOverlayWidth();
        boolean isAlreadyExpanded = layoutParams.width >= (maxW - dp(8));

        int targetW;
        int targetX;
        if (!isAlreadyExpanded) {
            lastCompactWidth = Math.max(minW, Math.min(maxW - dp(10), layoutParams.width));
            targetW = maxW;
            targetX = Math.max(0, (screenWidth - targetW) / 2);
        } else {
            int fallbackCompact = Math.max(minW, Math.min(maxW - dp(12), Math.round(screenWidth * 0.60f)));
            targetW = (lastCompactWidth >= minW && lastCompactWidth < maxW - dp(12))
                ? lastCompactWidth
                : fallbackCompact;
            targetX = Math.max(dp(SIDE_MARGIN_DP), screenWidth - targetW - dp(SIDE_MARGIN_DP));
        }

        int targetH = Math.round(targetW * 9f / 16f);
        int minX = Math.min(dp(SIDE_MARGIN_DP), Math.max(0, (screenWidth - targetW) / 2));
        int maxX = Math.max(minX, screenWidth - targetW - minX);
        int minY = getMinTopY();
        int maxY = Math.max(minY, screenHeight - targetH - dp(SIDE_MARGIN_DP));

        layoutParams.width = targetW;
        layoutParams.height = targetH;
        layoutParams.x = Math.max(minX, Math.min(maxX, targetX));
        layoutParams.y = Math.max(minY, Math.min(maxY, layoutParams.y));

        try {
            windowManager.updateViewLayout(rootContainer, layoutParams);
        } catch (Exception ignored) {}
    }

    private void showCloseDropZone() {
        if (windowManager == null || closeDropZoneAttached) return;

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        closeDropZoneParams = new WindowManager.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            dp(116),
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        );
        closeDropZoneParams.gravity = Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL;
        closeDropZoneParams.y = dp(18);

        closeDropZoneContainer = new FrameLayout(this);
        closeDropZoneContainer.setBackgroundColor(Color.TRANSPARENT);

        closeDropBadge = new LinearLayout(this);
        closeDropBadge.setOrientation(LinearLayout.VERTICAL);
        closeDropBadge.setGravity(Gravity.CENTER);

        GradientDrawable circleBg = new GradientDrawable();
        circleBg.setShape(GradientDrawable.OVAL);
        circleBg.setColor(Color.parseColor("#CC141418"));
        circleBg.setStroke(dp(1), Color.parseColor("#66FFFFFF"));

        closeDropIcon = new TextView(this);
        closeDropIcon.setText("✕");
        closeDropIcon.setTextColor(Color.WHITE);
        closeDropIcon.setTextSize(18f);
        closeDropIcon.setTypeface(Typeface.DEFAULT_BOLD);
        closeDropIcon.setGravity(Gravity.CENTER);
        closeDropIcon.setBackground(circleBg);

        int circleSize = dp(48);
        closeDropBadge.addView(closeDropIcon, new LinearLayout.LayoutParams(circleSize, circleSize));

        closeDropLabel = new TextView(this);
        closeDropLabel.setText("Arrastra aquí para cerrar");
        closeDropLabel.setTextColor(Color.parseColor("#E5FFFFFF"));
        closeDropLabel.setTextSize(11f);
        closeDropLabel.setTypeface(Typeface.DEFAULT_BOLD);
        closeDropLabel.setShadowLayer(dp(4), 0, dp(1), Color.BLACK);
        LinearLayout.LayoutParams labelLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT
        );
        labelLp.topMargin = dp(6);
        closeDropBadge.addView(closeDropLabel, labelLp);

        FrameLayout.LayoutParams badgeLp = new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL
        );
        badgeLp.bottomMargin = dp(12);
        closeDropZoneContainer.addView(closeDropBadge, badgeLp);

        try {
            windowManager.addView(closeDropZoneContainer, closeDropZoneParams);
            closeDropZoneAttached = true;
            updateCloseDropHighlight(false);
        } catch (Exception ignored) {}
    }

    private void updateCloseDropHighlight(boolean hovered) {
        if (isHoveringCloseZone == hovered && closeDropIcon != null) {
            return;
        }
        isHoveringCloseZone = hovered;
        if (closeDropIcon != null) {
            GradientDrawable circleBg = new GradientDrawable();
            circleBg.setShape(GradientDrawable.OVAL);
            if (hovered) {
                circleBg.setColor(Color.parseColor("#EA3323"));
                circleBg.setStroke(dp(2), Color.WHITE);
                closeDropIcon.setScaleX(1.16f);
                closeDropIcon.setScaleY(1.16f);
            } else {
                circleBg.setColor(Color.parseColor("#CC141418"));
                circleBg.setStroke(dp(1), Color.parseColor("#66FFFFFF"));
                closeDropIcon.setScaleX(1f);
                closeDropIcon.setScaleY(1f);
            }
            closeDropIcon.setBackground(circleBg);
        }
        if (closeDropLabel != null) {
            closeDropLabel.setText(hovered ? "Suelta para cerrar" : "Arrastra aquí para cerrar");
        }
        if (rootContainer != null) {
            rootContainer.setAlpha(hovered ? 0.65f : 1f);
        }
    }

    private void hideCloseDropZone() {
        isHoveringCloseZone = false;
        if (rootContainer != null) {
            rootContainer.setAlpha(1f);
        }
        if (closeDropZoneAttached && windowManager != null && closeDropZoneContainer != null) {
            try {
                windowManager.removeView(closeDropZoneContainer);
            } catch (Exception ignored) {}
        }
        closeDropZoneAttached = false;
        closeDropZoneContainer = null;
        closeDropBadge = null;
        closeDropIcon = null;
        closeDropLabel = null;
    }

    private void reloadVideoInOverlay() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        syncPlayPauseIcon(holder.isPlaying);
        loadVideoHtml(holder.videoId, holder.currentTimeSec, holder.isPlaying, isDubTrackSelected(holder));
        syncFloatingDubAudioFromHolder();
    }

    private boolean isDubTrackSelected(PlaybackStateHolder holder) {
        return holder != null
            && holder.audioTrackId != null
            && !holder.audioTrackId.trim().isEmpty()
            && !"original".equalsIgnoreCase(holder.audioTrackId.trim());
    }

    private void syncFloatingDubAudioFromHolder() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (!isDubTrackSelected(holder)) {
            stopFloatingDubAudio();
            if (webView != null) {
                webView.evaluateJavascript("if(window.__ytFloatSetMuted){window.__ytFloatSetMuted(false);}", null);
            }
            return;
        }
        final String videoId = holder.videoId;
        final String trackId = holder.audioTrackId.trim();
        final double startSec = Math.max(0.0, holder.currentTimeSec);
        final boolean shouldPlay = holder.isPlaying;

        if (dubPrepared && videoId.equals(loadedDubVideoId) && trackId.equals(loadedDubTrackId) && dubPlayer != null) {
            dubPlayer.setPlayWhenReady(shouldPlay);
            return;
        }

        if (dubExecutor == null) {
            dubExecutor = Executors.newSingleThreadExecutor();
        }
        final int gen = dubLoadGen.incrementAndGet();
        dubExecutor.execute(() -> {
            NativeYouTubeExtractor.ResolvedStream resolved =
                NativeYouTubeExtractor.resolveStream(videoId, trackId, false);
            if (resolved == null || resolved.url == null || resolved.url.isEmpty() || mainHandler == null) {
                return;
            }
            mainHandler.post(() -> {
                if (gen != dubLoadGen.get() || !viewAttached) return;
                PlaybackStateHolder h = PlaybackStateHolder.getInstance();
                if (!"overlay".equals(h.activeMode)) return;
                if (dubPlayer == null) {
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
                            if (dubUserAgent != null && !dubUserAgent.isEmpty()) {
                                f.setUserAgent(dubUserAgent);
                            }
                            return f.createDataSource();
                        }
                    );
                    dubPlayer = new ExoPlayer.Builder(FloatingVideoService.this)
                        .setMediaSourceFactory(msFactory)
                        .setAudioAttributes(attrs, false)
                        .build();
                }
                dubUserAgent = resolved.userAgent != null ? resolved.userAgent : "";
                loadedDubVideoId = videoId;
                loadedDubTrackId = trackId;
                dubPrepared = true;
                dubPlayer.setMediaItem(MediaItem.fromUri(resolved.url));
                long seekMs = Math.max(0L, Math.round(startSec * 1000.0));
                if (seekMs > 0) {
                    dubPlayer.seekTo(seekMs);
                }
                dubPlayer.prepare();
                dubPlayer.setPlayWhenReady(PlaybackStateHolder.getInstance().isPlaying);
                if (webView != null) {
                    webView.evaluateJavascript("if(window.__ytFloatSetMuted){window.__ytFloatSetMuted(true);}", null);
                }
            });
        });
    }

    private void stopFloatingDubAudio() {
        dubLoadGen.incrementAndGet();
        dubPrepared = false;
        loadedDubVideoId = "";
        loadedDubTrackId = "";
        if (dubPlayer != null) {
            try {
                dubPlayer.pause();
                dubPlayer.stop();
                dubPlayer.clearMediaItems();
            } catch (Exception ignored) {}
        }
    }

    private void loadVideoHtml(String videoId, double startSec, boolean autoplay, boolean muteIframe) {
        if (webView == null || videoId == null || videoId.isEmpty()) return;
        this.overlayVideoId = videoId;
        this.initialStartSec = Math.max(0.0, startSec);
        this.overlayPlaybackReady = (this.initialStartSec <= 1.5);

        int start = Math.max(0, (int) Math.floor(this.initialStartSec));
        int auto = autoplay ? 1 : 0;
        String safeId = JSONObject.quote(videoId);
        String exactStartJs = String.format(java.util.Locale.US, "%.2f", this.initialStartSec);

        String html = "<!DOCTYPE html><html><head>"
            + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\"/>"
            + "<style>html,body,#player{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}</style>"
            + "</head><body><div id=\"player\"></div>"
            + "<script src=\"https://www.youtube.com/iframe_api\"></script>"
            + "<script>"
            + "var p=null,isPlaying=" + (autoplay ? "true" : "false") + ",shouldMute=" + (muteIframe ? "true" : "false") + ",targetStart=" + exactStartJs + ",hasReachedTarget=(targetStart<=1.5),seekVerifyCount=0;"
            + "function clearCC(t){try{if(!t)return;if(t.setOption)t.setOption('captions','track',{});if(t.unloadModule){t.unloadModule('captions');t.unloadModule('cc');}}catch(_){}}"
            + "function syncMute(t){try{if(!t)return;if(shouldMute&&t.mute)t.mute();else if(!shouldMute&&t.unMute)t.unMute();}catch(_){}}"
            + "function onYouTubeIframeAPIReady(){"
            + "  p=new YT.Player('player',{"
            + "    videoId:" + safeId + ","
            + "    width:'100%',height:'100%',"
            + "    playerVars:{autoplay:" + auto + ",controls:0,cc_load_policy:0,fs:0,disablekb:1,iv_load_policy:3,start:" + start + ",playsinline:1,rel:0,modestbranding:1,enablejsapi:1,origin:'https://yt-toolkit-gamma.vercel.app'},"
            + "    events:{"
            + "      onReady:function(e){clearCC(e.target);syncMute(e.target);setTimeout(function(){clearCC(e.target);syncMute(e.target);},350);if(targetStart>1.5&&e.target.seekTo){try{e.target.seekTo(targetStart,true);}catch(_){}}if(" + auto + "){try{e.target.playVideo();}catch(_){}}},"
            + "      onApiChange:function(e){clearCC(e.target);},"
            + "      onStateChange:function(e){"
            + "        if(e.data===1||e.data===3){isPlaying=true;syncMute(e.target);if(e.data===1){clearCC(e.target);var ct=(p&&p.getCurrentTime)?(p.getCurrentTime()||0):0;if(!hasReachedTarget){if(ct>=Math.max(0,targetStart-2.5)){hasReachedTarget=true;}else if(targetStart>1.5&&seekVerifyCount<4){seekVerifyCount++;try{p.seekTo(targetStart,true);}catch(_){}}}}}"
            + "        else if(e.data===2){isPlaying=false;}"
            + "        else if(e.data===0){isPlaying=false;if(window.AndroidOverlay){AndroidOverlay.onEnded();}}"
            + "        if(window.AndroidOverlay && p && p.getCurrentTime && hasReachedTarget){var cur=p.getCurrentTime()||0;if(cur>0||targetStart<=0.5){AndroidOverlay.onTimeUpdate(cur,isPlaying);}}"
            + "      }"
            + "    }"
            + "  });"
            + "}"
            + "setInterval(function(){"
            + "  if(p && p.getCurrentTime && window.AndroidOverlay){"
            + "    try{"
            + "      var cur=p.getCurrentTime()||0;"
            + "      if(!hasReachedTarget){"
            + "        if(cur>=Math.max(0,targetStart-2.5)){hasReachedTarget=true;}"
            + "        else if(targetStart>1.5&&isPlaying&&seekVerifyCount<4){seekVerifyCount++;if(p.seekTo){p.seekTo(targetStart,true);}}"
            + "      }"
            + "      if(hasReachedTarget && (cur>0 || targetStart<=0.5)){"
            + "        AndroidOverlay.onTimeUpdate(cur,isPlaying);"
            + "      }"
            + "    }catch(_){}"
            + "  }"
            + "},300);"
            + "window.__ytFloatToggle=function(){if(!p)return;if(isPlaying){p.pauseVideo();}else{p.playVideo();}};"
            + "window.__ytFloatPause=function(){if(p&&p.pauseVideo){try{p.pauseVideo();}catch(_){}}};"
            + "window.__ytFloatSeekZero=function(){hasReachedTarget=true;targetStart=0;if(p&&p.seekTo){try{p.seekTo(0,true);if(p.playVideo)p.playVideo();}catch(_){}}};"
            + "window.__ytFloatSetMuted=function(m){shouldMute=!!m;syncMute(p);};"
            + "</script></body></html>";

        webView.loadDataWithBaseURL(
            "https://yt-toolkit-gamma.vercel.app",
            html,
            "text/html",
            "UTF-8",
            null
        );
    }

    private class AndroidOverlayBridge {
        @JavascriptInterface
        public void onTimeUpdate(double sec, boolean playing) {
            PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
            if (holder.handoffFromOverlay || !"overlay".equals(holder.activeMode)) {
                return;
            }
            if (!overlayVideoId.equals(holder.videoId)) {
                return;
            }
            if (!overlayPlaybackReady) {
                if (playing && (initialStartSec <= 1.5 || sec >= Math.max(0.5, initialStartSec - 2.5))) {
                    overlayPlaybackReady = true;
                } else {
                    return;
                }
            }
            if (sec > 0 || initialStartSec <= 0.5) {
                holder.currentTimeSec = sec;
            }
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            boolean screenInteractive = pm == null
                || Build.VERSION.SDK_INT < Build.VERSION_CODES.KITKAT_WATCH
                || pm.isInteractive();
            if (!playing && !screenInteractive) {
                return;
            }
            boolean changed = holder.isPlaying != playing;
            if (playing) {
                holder.markPlayingConfirmed();
            } else {
                holder.isPlaying = false;
            }
            if (mainHandler != null) {
                mainHandler.post(() -> {
                    if (changed) {
                        syncPlayPauseIcon(playing);
                    }
                    if (dubPlayer != null && dubPrepared) {
                        if (dubPlayer.getPlayWhenReady() != playing) {
                            dubPlayer.setPlayWhenReady(playing);
                        }
                        if (sec >= 0 && Math.abs((dubPlayer.getCurrentPosition() / 1000.0) - sec) > 0.55) {
                            dubPlayer.seekTo(Math.round(sec * 1000.0));
                        }
                    }
                });
            }
        }

        @JavascriptInterface
        public void onEnded() {
            PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
            holder.isPlaying = false;
            if (mainHandler != null) {
                mainHandler.post(() -> {
                    syncPlayPauseIcon(false);
                    if (dubPlayer != null && dubPrepared) {
                        dubPlayer.setPlayWhenReady(false);
                    }
                });
            }
            if (holder.hasNext) {
                holder.notifyTransportAction("next", holder.videoId, holder.currentTimeSec);
            }
        }
    }

    /**
     * Gestos sobre toda la ventana flotante limpia:
     * - 1 toque corto: muestra/oculta controles (Maximizar, Cerrar, Anterior, Play/Pausa, Siguiente) con auto-ocultado en 2s.
     * - Doble toque: expande al 100% del ancho con márgenes (o restaura al tamaño compacto).
     * - 1 dedo arrastrando: mueve la ventana 1:1 libremente (y muestra zona inferior para cerrar).
     * - 2 dedos pellizcando/separando: escala 16:9 suavemente entre 55% y ancho completo con márgenes.
     */
    private class FloatingPipTouchListener implements View.OnTouchListener {
        private static final int MODE_NONE = 0;
        private static final int MODE_DRAG = 1;
        private static final int MODE_PINCH = 2;

        private int mode = MODE_NONE;
        private boolean hasMoved = false;
        private boolean wasMultiTouch = false;
        private long lastTapUpMs = 0L;

        private int startWinX;
        private int startWinY;
        private int startWinW;
        private float startTouchX;
        private float startTouchY;

        private float initialPinchDist = 100f;
        private float anchorRatioX = 0.5f;
        private float anchorRatioY = 0.5f;

        private float screenX(MotionEvent event, int index) {
            return event.getRawX() + (event.getX(index) - event.getX(0));
        }

        private float screenY(MotionEvent event, int index) {
            return event.getRawY() + (event.getY(index) - event.getY(0));
        }

        private void startPinchFromEvent(MotionEvent event) {
            float x1 = screenX(event, 0);
            float y1 = screenY(event, 0);
            float x2 = screenX(event, 1);
            float y2 = screenY(event, 1);

            float dist = (float) Math.hypot(x2 - x1, y2 - y1);
            float midX = (x1 + x2) / 2f;
            float midY = (y1 + y2) / 2f;

            mode = MODE_PINCH;
            hasMoved = true;
            wasMultiTouch = true;
            if (mainHandler != null) {
                mainHandler.removeCallbacks(pendingSingleTapRunnable);
            }
            hideControls();
            hideCloseDropZone();

            startWinX = layoutParams.x;
            startWinY = layoutParams.y;
            startWinW = layoutParams.width;
            initialPinchDist = Math.max(18f, dist);
            anchorRatioX = Math.max(0f, Math.min(1f, (midX - startWinX) / Math.max(1f, startWinW)));
            anchorRatioY = Math.max(0f, Math.min(1f, (midY - startWinY) / Math.max(1f, layoutParams.height)));
        }

        @Override
        public boolean onTouch(View v, MotionEvent event) {
            if (layoutParams == null || windowManager == null || rootContainer == null) {
                return false;
            }

            int action = event.getActionMasked();
            switch (action) {
                case MotionEvent.ACTION_DOWN: {
                    mode = MODE_DRAG;
                    hasMoved = false;
                    wasMultiTouch = false;
                    startWinX = layoutParams.x;
                    startWinY = layoutParams.y;
                    startWinW = layoutParams.width;
                    startTouchX = event.getRawX();
                    startTouchY = event.getRawY();
                    return true;
                }

                case MotionEvent.ACTION_POINTER_DOWN: {
                    if (event.getPointerCount() >= 2) {
                        startPinchFromEvent(event);
                    }
                    return true;
                }

                case MotionEvent.ACTION_MOVE: {
                    if (event.getPointerCount() >= 2) {
                        if (mode != MODE_PINCH) {
                            startPinchFromEvent(event);
                            return true;
                        }
                        float x1 = screenX(event, 0);
                        float y1 = screenY(event, 0);
                        float x2 = screenX(event, 1);
                        float y2 = screenY(event, 1);
                        float dist = (float) Math.hypot(x2 - x1, y2 - y1);
                        float midX = (x1 + x2) / 2f;
                        float midY = (y1 + y2) / 2f;

                        float scale = dist / Math.max(18f, initialPinchDist);
                        int minW = getMinOverlayWidth();
                        int maxW = getMaxOverlayWidth();
                        int newW = Math.max(minW, Math.min(maxW, Math.round(startWinW * scale)));
                        int newH = Math.round(newW * 9f / 16f);

                        int targetX = (newW >= maxW - dp(3))
                            ? Math.max(0, (screenWidth - newW) / 2)
                            : Math.round(midX - anchorRatioX * newW);
                        int targetY = Math.round(midY - anchorRatioY * newH);
                        int minX = Math.min(dp(SIDE_MARGIN_DP), Math.max(0, (screenWidth - newW) / 2));
                        int maxX = Math.max(minX, screenWidth - newW - minX);
                        int minY = getMinTopY();
                        int maxY = Math.max(minY, screenHeight - newH - dp(SIDE_MARGIN_DP));

                        layoutParams.width = newW;
                        layoutParams.height = newH;
                        layoutParams.x = Math.max(minX, Math.min(maxX, targetX));
                        layoutParams.y = Math.max(minY, Math.min(maxY, targetY));
                        windowManager.updateViewLayout(rootContainer, layoutParams);
                        return true;
                    }

                    if (mode == MODE_DRAG && event.getPointerCount() == 1) {
                        float dx = event.getRawX() - startTouchX;
                        float dy = event.getRawY() - startTouchY;
                        if (!hasMoved && Math.hypot(dx, dy) > dp(7)) {
                            hasMoved = true;
                            if (mainHandler != null) {
                                mainHandler.removeCallbacks(pendingSingleTapRunnable);
                            }
                            hideControls();
                            showCloseDropZone();
                        }
                        if (hasMoved) {
                            int minX = Math.min(dp(SIDE_MARGIN_DP), Math.max(0, (screenWidth - layoutParams.width) / 2));
                            int maxX = Math.max(minX, screenWidth - layoutParams.width - minX);
                            int minY = getMinTopY();
                            int maxY = Math.max(minY, screenHeight - layoutParams.height - dp(SIDE_MARGIN_DP));
                            layoutParams.x = Math.max(minX, Math.min(maxX, startWinX + Math.round(dx)));
                            layoutParams.y = Math.max(minY, Math.min(maxY, startWinY + Math.round(dy)));
                            windowManager.updateViewLayout(rootContainer, layoutParams);

                            float rawX = event.getRawX();
                            float rawY = event.getRawY();
                            float winCenterX = layoutParams.x + (layoutParams.width / 2f);
                            float winBottomY = layoutParams.y + layoutParams.height;
                            boolean inHorizontalZone =
                                Math.abs(rawX - (screenWidth / 2f)) <= dp(95)
                                    || Math.abs(winCenterX - (screenWidth / 2f)) <= dp(95);
                            boolean inBottomZone =
                                rawY >= (screenHeight - dp(125))
                                    || winBottomY >= (screenHeight - dp(90));
                            updateCloseDropHighlight(inHorizontalZone && inBottomZone);
                        }
                    }
                    return true;
                }

                case MotionEvent.ACTION_POINTER_UP: {
                    int remaining = event.getPointerCount() - 1;
                    if (remaining == 1) {
                        int upIndex = event.getActionIndex();
                        int remainIndex = upIndex == 0 ? 1 : 0;
                        mode = MODE_DRAG;
                        hasMoved = true;
                        wasMultiTouch = true;
                        startWinX = layoutParams.x;
                        startWinY = layoutParams.y;
                        startTouchX = screenX(event, remainIndex);
                        startTouchY = screenY(event, remainIndex);
                    }
                    return true;
                }

                case MotionEvent.ACTION_UP: {
                    boolean shouldClose = mode == MODE_DRAG && hasMoved && isHoveringCloseZone;
                    boolean isCleanTap = mode == MODE_DRAG && !hasMoved && !wasMultiTouch;
                    mode = MODE_NONE;
                    hideCloseDropZone();

                    if (shouldClose) {
                        closeOverlayAndSync();
                    } else if (isCleanTap && mainHandler != null) {
                        long now = System.currentTimeMillis();
                        if (now - lastTapUpMs <= DOUBLE_TAP_WINDOW_MS) {
                            lastTapUpMs = 0L;
                            mainHandler.removeCallbacks(pendingSingleTapRunnable);
                            toggleDoubleTapWidth();
                        } else {
                            lastTapUpMs = now;
                            mainHandler.removeCallbacks(pendingSingleTapRunnable);
                            mainHandler.postDelayed(pendingSingleTapRunnable, DOUBLE_TAP_WINDOW_MS);
                        }
                    }
                    return true;
                }

                case MotionEvent.ACTION_CANCEL: {
                    mode = MODE_NONE;
                    hideCloseDropZone();
                    return true;
                }
            }
            return false;
        }
    }

    /**
     * Íconos vectoriales nativos dibujados en Canvas para una nitidez exacta (sin emojis).
     */
    private static class OverlayIconView extends View {
        enum IconType {
            MAXIMIZE,
            CLOSE,
            PREV,
            PLAY,
            PAUSE,
            NEXT
        }

        private IconType iconType;
        private final Paint strokePaint;
        private final Paint fillPaint;
        private final float density;

        OverlayIconView(Context context, IconType iconType) {
            super(context);
            this.iconType = iconType;
            this.density = context.getResources().getDisplayMetrics().density;
            setClickable(true);
            setFocusable(false);

            strokePaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            strokePaint.setColor(Color.WHITE);
            strokePaint.setStyle(Paint.Style.STROKE);
            strokePaint.setStrokeCap(Paint.Cap.ROUND);
            strokePaint.setStrokeJoin(Paint.Join.ROUND);
            strokePaint.setStrokeWidth(2.0f * density);
            strokePaint.setShadowLayer(2.5f * density, 0f, 1f * density, Color.argb(190, 0, 0, 0));

            fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
            fillPaint.setColor(Color.WHITE);
            fillPaint.setStyle(Paint.Style.FILL);
            fillPaint.setShadowLayer(2.5f * density, 0f, 1f * density, Color.argb(190, 0, 0, 0));

            setLayerType(LAYER_TYPE_SOFTWARE, null);
        }

        void setIconType(IconType type) {
            if (this.iconType != type) {
                this.iconType = type;
                invalidate();
            }
        }

        @Override
        public void setPressed(boolean pressed) {
            super.setPressed(pressed);
            setAlpha(pressed ? 0.65f : 1f);
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float cx = getWidth() / 2f;
            float cy = getHeight() / 2f;

            switch (iconType) {
                case MAXIMIZE: {
                    float r = 6.2f * density;
                    float arm = 4.2f * density;
                    // Diagonal line
                    canvas.drawLine(cx - r, cy + r, cx + r, cy - r, strokePaint);
                    // Top-right arrowhead
                    Path tr = new Path();
                    tr.moveTo(cx + r - arm, cy - r);
                    tr.lineTo(cx + r, cy - r);
                    tr.lineTo(cx + r, cy - r + arm);
                    canvas.drawPath(tr, strokePaint);
                    // Bottom-left arrowhead
                    Path bl = new Path();
                    bl.moveTo(cx - r, cy + r - arm);
                    bl.lineTo(cx - r, cy + r);
                    bl.lineTo(cx - r + arm, cy + r);
                    canvas.drawPath(bl, strokePaint);
                    break;
                }
                case CLOSE: {
                    float r = 5.5f * density;
                    canvas.drawLine(cx - r, cy - r, cx + r, cy + r, strokePaint);
                    canvas.drawLine(cx + r, cy - r, cx - r, cy + r, strokePaint);
                    break;
                }
                case PLAY: {
                    float w = 6.5f * density;
                    float h = 7.5f * density;
                    Path tri = new Path();
                    tri.moveTo(cx - w * 0.55f, cy - h);
                    tri.lineTo(cx + w * 0.95f, cy);
                    tri.lineTo(cx - w * 0.55f, cy + h);
                    tri.close();
                    canvas.drawPath(tri, fillPaint);
                    break;
                }
                case PAUSE: {
                    float barW = 3.2f * density;
                    float barH = 13.5f * density;
                    float gap = 3.8f * density;
                    float rad = 1.1f * density;
                    RectF left = new RectF(
                        cx - gap / 2f - barW,
                        cy - barH / 2f,
                        cx - gap / 2f,
                        cy + barH / 2f
                    );
                    RectF right = new RectF(
                        cx + gap / 2f,
                        cy - barH / 2f,
                        cx + gap / 2f + barW,
                        cy + barH / 2f
                    );
                    canvas.drawRoundRect(left, rad, rad, fillPaint);
                    canvas.drawRoundRect(right, rad, rad, fillPaint);
                    break;
                }
                case PREV: {
                    float barW = 2.2f * density;
                    float h = 6.0f * density;
                    float leftX = cx - 6.2f * density;
                    canvas.drawRoundRect(
                        new RectF(leftX, cy - h, leftX + barW, cy + h),
                        0.8f * density,
                        0.8f * density,
                        fillPaint
                    );
                    Path tri = new Path();
                    tri.moveTo(leftX + barW + 1.0f * density, cy);
                    tri.lineTo(cx + 6.4f * density, cy - h);
                    tri.lineTo(cx + 6.4f * density, cy + h);
                    tri.close();
                    canvas.drawPath(tri, fillPaint);
                    break;
                }
                case NEXT: {
                    float barW = 2.2f * density;
                    float h = 6.0f * density;
                    float rightX = cx + 6.2f * density;
                    canvas.drawRoundRect(
                        new RectF(rightX - barW, cy - h, rightX, cy + h),
                        0.8f * density,
                        0.8f * density,
                        fillPaint
                    );
                    Path tri = new Path();
                    tri.moveTo(rightX - barW - 1.0f * density, cy);
                    tri.lineTo(cx - 6.4f * density, cy - h);
                    tri.lineTo(cx - 6.4f * density, cy + h);
                    tri.close();
                    canvas.drawPath(tri, fillPaint);
                    break;
                }
            }
        }
    }

    private void maximizeIntoApp() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        boolean wasPlaying = holder.isPlaying;
        captureLivePositionBeforeStop();
        holder.isPlaying = wasPlaying;
        if (holder.hasActiveVideo && !holder.videoId.isEmpty() && holder.currentTimeSec > 0.0) {
            holder.markResumeProtection(holder.videoId, holder.currentTimeSec);
        }
        stopFloatingDubAudio();
        if (webView != null) {
            webView.evaluateJavascript(
                "if(window.__ytFloatSetMuted){window.__ytFloatSetMuted(true);}if(window.__ytFloatPause){window.__ytFloatPause();}",
                null
            );
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        startActivity(openIntent);

        mainHandler.postDelayed(() -> {
            if ("overlay".equals(PlaybackStateHolder.getInstance().activeMode)) {
                PlaybackStateHolder.getInstance().activeMode = "none";
                hideCloseDropZone();
                removeOverlayView();
                stopForegroundCompat();
                stopSelf();
            }
        }, 700);
    }

    private void closeOverlayAndSync() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        captureLivePositionBeforeStop();
        holder.isPlaying = false;
        holder.activeMode = "none";
        holder.handoffFromOverlay = false;
        holder.notifySeekSync(holder.videoId, holder.currentTimeSec, false);
        holder.notifyTransportAction("close", holder.videoId, holder.currentTimeSec);

        hideCloseDropZone();
        removeOverlayView();
        stopForegroundCompat();
        stopSelf();
    }

    private void removeOverlayView() {
        stopFloatingDubAudio();
        if (dubPlayer != null) {
            try {
                dubPlayer.release();
            } catch (Exception ignored) {}
            dubPlayer = null;
        }
        if (mainHandler != null) {
            mainHandler.removeCallbacks(hideControlsRunnable);
            mainHandler.removeCallbacks(pendingSingleTapRunnable);
        }
        if (webView != null) {
            try {
                webView.loadUrl("about:blank");
                webView.destroy();
            } catch (Exception ignored) {}
            webView = null;
        }
        if (viewAttached && windowManager != null && rootContainer != null) {
            try {
                windowManager.removeView(rootContainer);
            } catch (Exception ignored) {}
        }
        viewAttached = false;
        rootContainer = null;
        gestureOverlay = null;
        controlsLayer = null;
        maximizeIconView = null;
        closeIconView = null;
        prevIconView = null;
        playPauseIconView = null;
        nextIconView = null;
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Ventana flotante de video",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Mantiene la ventana flotante activa sobre otras apps.");
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private Notification buildNotification() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        PendingIntent contentPending = PendingIntent.getActivity(
            this,
            201,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, FloatingVideoService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(
            this,
            202,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentTitle(holder.title.isEmpty() ? "YT Content 2" : holder.title)
            .setContentText("Toca para volver al reproductor")
            .setContentIntent(contentPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Cerrar", stopPending)
            .setOnlyAlertOnce(true)
            .build();
    }

    private void startInForeground(Notification notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void stopForegroundCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
    }

    @Override
    public void onDestroy() {
        captureLivePositionBeforeStop();
        if (activeInstance == this) {
            activeInstance = null;
        }
        if (screenOffRegistered && screenOffReceiver != null) {
            try {
                unregisterReceiver(screenOffReceiver);
            } catch (Exception ignored) {}
            screenOffRegistered = false;
        }
        hideCloseDropZone();
        removeOverlayView();
        if (dubExecutor != null) {
            dubExecutor.shutdownNow();
            dubExecutor = null;
        }
        if ("overlay".equals(PlaybackStateHolder.getInstance().activeMode)) {
            PlaybackStateHolder.getInstance().activeMode = "none";
        }
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
