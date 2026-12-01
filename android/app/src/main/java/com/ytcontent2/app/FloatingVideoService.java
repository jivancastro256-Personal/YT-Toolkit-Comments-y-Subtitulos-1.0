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
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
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

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONObject;

public class FloatingVideoService extends Service {

    public static final String CHANNEL_ID = "yt_content_2_overlay_channel";
    public static final int NOTIFICATION_ID = 2002;
    public static final String ACTION_START = "com.ytcontent2.app.action.OVERLAY_START";
    public static final String ACTION_STOP = "com.ytcontent2.app.action.OVERLAY_STOP";

    private WindowManager windowManager;
    private WindowManager.LayoutParams layoutParams;
    private FrameLayout rootContainer;
    private WebView webView;
    private View gestureOverlay;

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

    private BroadcastReceiver screenOffReceiver;
    private boolean screenOffRegistered = false;
    private boolean viewAttached = false;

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

    @Override
    public void onCreate() {
        super.onCreate();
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
                    if (webView != null) {
                        webView.evaluateJavascript("if(window.__ytFloatPause){window.__ytFloatPause();}", null);
                    }
                    if (holder.isPlaying && holder.hasActiveVideo && !holder.audioStreamUrl.isEmpty()) {
                        holder.handoffFromOverlay = true;
                        hideCloseDropZone();
                        removeOverlayView();
                        stopForegroundCompat();
                        stopSelf();
                        MediaPlaybackService.start(context, true);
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

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void createOverlayWindow() {
        if (windowManager == null) return;
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();

        DisplayMetrics metrics = getResources().getDisplayMetrics();
        screenWidth = metrics.widthPixels;
        screenHeight = metrics.heightPixels;

        // Ventana limpia 16:9 al 60% del ancho de la pantalla en la esquina inferior derecha
        int initialWidth = Math.max(dp(180), Math.round(screenWidth * 0.60f));
        int initialHeight = Math.round(initialWidth * 9f / 16f);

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
        layoutParams.x = Math.max(dp(8), screenWidth - initialWidth - dp(10));
        layoutParams.y = Math.max(dp(40), screenHeight - initialHeight - dp(86));

        // Contenedor 100% limpio sin barra superior ni barra inferior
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

        // Capa transparente sobre todo el video: 1 toque maximiza, 1 dedo mueve, 2 dedos estira/achica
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

        windowManager.addView(rootContainer, layoutParams);
        viewAttached = true;

        loadVideoHtml(holder.videoId, holder.currentTimeSec, holder.isPlaying);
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
        loadVideoHtml(holder.videoId, holder.currentTimeSec, holder.isPlaying);
    }

    private void loadVideoHtml(String videoId, double startSec, boolean autoplay) {
        if (webView == null || videoId == null || videoId.isEmpty()) return;
        int start = Math.max(0, (int) Math.floor(startSec));
        int auto = autoplay ? 1 : 0;
        String safeId = JSONObject.quote(videoId);

        String html = "<!DOCTYPE html><html><head>"
            + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no\"/>"
            + "<style>html,body,#player{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}</style>"
            + "</head><body><div id=\"player\"></div>"
            + "<script src=\"https://www.youtube.com/iframe_api\"></script>"
            + "<script>"
            + "var p=null,isPlaying=" + (autoplay ? "true" : "false") + ";"
            + "function onYouTubeIframeAPIReady(){"
            + "  p=new YT.Player('player',{"
            + "    videoId:" + safeId + ","
            + "    width:'100%',height:'100%',"
            + "    playerVars:{autoplay:" + auto + ",controls:0,cc_load_policy:0,fs:0,disablekb:1,iv_load_policy:3,start:" + start + ",playsinline:1,rel:0,modestbranding:1,enablejsapi:1,origin:'https://yt-toolkit-gamma.vercel.app'},"
            + "    events:{"
            + "      onReady:function(e){if(" + auto + "){try{e.target.playVideo();}catch(_){}}},"
            + "      onStateChange:function(e){"
            + "        if(e.data===1||e.data===3){isPlaying=true;}"
            + "        else if(e.data===2){isPlaying=false;}"
            + "        else if(e.data===0){isPlaying=false;if(window.AndroidOverlay){AndroidOverlay.onEnded();}}"
            + "        if(window.AndroidOverlay && p && p.getCurrentTime){AndroidOverlay.onTimeUpdate(p.getCurrentTime()||0,isPlaying);}"
            + "      }"
            + "    }"
            + "  });"
            + "}"
            + "setInterval(function(){"
            + "  if(p && p.getCurrentTime && window.AndroidOverlay){"
            + "    try{AndroidOverlay.onTimeUpdate(p.getCurrentTime()||0,isPlaying);}catch(_){}"
            + "  }"
            + "},250);"
            + "window.__ytFloatToggle=function(){if(!p)return;if(isPlaying){p.pauseVideo();}else{p.playVideo();}};"
            + "window.__ytFloatPause=function(){if(p&&p.pauseVideo){try{p.pauseVideo();}catch(_){}}};"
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
            if (sec >= 0) {
                holder.currentTimeSec = sec;
            }
            holder.isPlaying = playing;
        }

        @JavascriptInterface
        public void onEnded() {
            PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
            holder.isPlaying = false;
            if (holder.hasNext) {
                holder.notifyTransportAction("next", holder.videoId, holder.currentTimeSec);
            }
        }
    }

    /**
     * Gestos unificados idénticos a Skin #1 sobre toda la superficie del video:
     * - 1 toque corto: maximiza inmediatamente a YT Content 2 sin cortar el video.
     * - 1 dedo arrastrando: mueve la ventana libremente (y muestra zona inferior para cerrar).
     * - 2 dedos pellizcando/separando: cambia el tamaño 16:9 suavemente en tiempo real.
     */
    private class FloatingPipTouchListener implements View.OnTouchListener {
        private static final int MODE_NONE = 0;
        private static final int MODE_DRAG = 1;
        private static final int MODE_PINCH = 2;

        private int mode = MODE_NONE;
        private boolean hasMoved = false;
        private boolean wasMultiTouch = false;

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
                        int minW = Math.max(dp(140), Math.round(screenWidth * 0.35f));
                        int maxW = Math.round(screenWidth * 0.96f);
                        int newW = Math.max(minW, Math.min(maxW, Math.round(startWinW * scale)));
                        int newH = Math.round(newW * 9f / 16f);

                        int targetX = (newW >= maxW - 2)
                            ? Math.max(0, (screenWidth - newW) / 2)
                            : Math.round(midX - anchorRatioX * newW);
                        int targetY = Math.round(midY - anchorRatioY * newH);
                        int maxX = Math.max(0, screenWidth - newW);
                        int maxY = Math.max(0, screenHeight - newH);

                        layoutParams.width = newW;
                        layoutParams.height = newH;
                        layoutParams.x = Math.max(0, Math.min(maxX, targetX));
                        layoutParams.y = Math.max(0, Math.min(maxY, targetY));
                        windowManager.updateViewLayout(rootContainer, layoutParams);
                        return true;
                    }

                    if (mode == MODE_DRAG && event.getPointerCount() == 1) {
                        float dx = event.getRawX() - startTouchX;
                        float dy = event.getRawY() - startTouchY;
                        if (!hasMoved && Math.hypot(dx, dy) > dp(7)) {
                            hasMoved = true;
                            showCloseDropZone();
                        }
                        if (hasMoved) {
                            int maxX = Math.max(0, screenWidth - layoutParams.width);
                            int maxY = Math.max(0, screenHeight - layoutParams.height);
                            layoutParams.x = Math.max(0, Math.min(maxX, startWinX + Math.round(dx)));
                            layoutParams.y = Math.max(0, Math.min(maxY, startWinY + Math.round(dy)));
                            windowManager.updateViewLayout(rootContainer, layoutParams);

                            // Detectar si el usuario arrastró a la zona inferior central de cierre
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
                    boolean shouldMaximize = mode == MODE_DRAG && !hasMoved && !wasMultiTouch;
                    mode = MODE_NONE;
                    hideCloseDropZone();

                    if (shouldClose) {
                        closeOverlayAndSync();
                    } else if (shouldMaximize) {
                        maximizeIntoApp();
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

    private void maximizeIntoApp() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.handoffFromOverlay = true;
        // Pausamos el audio del overlay justo al abrir la app para evitar doble sonido;
        // mantenemos activeMode="overlay" hasta que MainActivity.onResume() tome el relevo y sincronice el segundo exacto.
        if (webView != null) {
            webView.evaluateJavascript("if(window.__ytFloatPause){window.__ytFloatPause();}", null);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        startActivity(openIntent);

        // Respaldo por si MainActivity tardara o fuera recreada desde cero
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
        if (screenOffRegistered && screenOffReceiver != null) {
            try {
                unregisterReceiver(screenOffReceiver);
            } catch (Exception ignored) {}
            screenOffRegistered = false;
        }
        hideCloseDropZone();
        removeOverlayView();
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
