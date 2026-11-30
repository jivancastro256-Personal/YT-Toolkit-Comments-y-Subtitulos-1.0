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
import android.text.TextUtils;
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
import android.widget.ImageButton;
import android.widget.ImageView;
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
    private LinearLayout rootContainer;
    private FrameLayout webViewContainer;
    private WebView webView;
    private ImageButton playPauseBtn;
    private TextView titleView;

    private Handler mainHandler;
    private int screenWidth;
    private int screenHeight;
    private int topBarHeightPx;
    private int bottomBarHeightPx;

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

        topBarHeightPx = dp(34);
        bottomBarHeightPx = dp(20);

        // Inicia exactamente al 60% del ancho de la pantalla en la esquina inferior derecha
        int initialWidth = Math.max(dp(180), Math.round(screenWidth * 0.60f));
        int videoHeight = Math.round(initialWidth * 9f / 16f);
        int initialHeight = topBarHeightPx + videoHeight + bottomBarHeightPx;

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

        rootContainer = new LinearLayout(this);
        rootContainer.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#0F0F12"));
        bg.setCornerRadius(dp(12));
        bg.setStroke(dp(1), Color.parseColor("#333640"));
        rootContainer.setBackground(bg);
        rootContainer.setClipToOutline(true);
        rootContainer.setElevation(dp(12));

        // 1. Barra superior movible + botones Play/Pause, Maximizar, Cerrar
        LinearLayout topBar = new LinearLayout(this);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setPadding(dp(8), 0, dp(4), 0);
        topBar.setBackgroundColor(Color.parseColor("#181920"));
        LinearLayout.LayoutParams topBarLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            topBarHeightPx
        );

        titleView = new TextView(this);
        titleView.setText(holder.title.isEmpty() ? "YT Content 2" : holder.title);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(11f);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        titleView.setSingleLine(true);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0,
            ViewGroup.LayoutParams.WRAP_CONTENT,
            1f
        );
        topBar.addView(titleView, titleLp);

        // Arrastrar cualquier zona libre del título/barra superior mueve la ventana
        topBar.setOnTouchListener(new DragWindowTouchListener());
        titleView.setOnTouchListener(new DragWindowTouchListener());

        playPauseBtn = createControlButton(
            holder.isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
            "Reproducir / Pausar"
        );
        playPauseBtn.setOnClickListener(v -> {
            if (webView != null) {
                webView.evaluateJavascript("if(window.__ytFloatToggle){window.__ytFloatToggle();}", null);
            }
        });
        topBar.addView(playPauseBtn);

        ImageButton maximizeBtn = createControlButton(
            android.R.drawable.ic_menu_crop,
            "Maximizar en YT Content 2"
        );
        maximizeBtn.setOnClickListener(v -> maximizeIntoApp());
        topBar.addView(maximizeBtn);

        ImageButton closeBtn = createControlButton(
            android.R.drawable.ic_menu_close_clear_cancel,
            "Cerrar ventana flotante"
        );
        closeBtn.setOnClickListener(v -> closeOverlayAndSync());
        topBar.addView(closeBtn);

        rootContainer.addView(topBar, topBarLp);

        // 2. Contenedor 16:9 del reproductor WebView YouTube
        webViewContainer = new FrameLayout(this);
        webViewContainer.setBackgroundColor(Color.BLACK);
        LinearLayout.LayoutParams webLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            0,
            1f
        );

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

        webViewContainer.addView(
            webView,
            new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        );
        rootContainer.addView(webViewContainer, webLp);

        // 3. Franja inferior para estirar / redimensionar libremente sin tapar controles del video
        LinearLayout resizeBar = new LinearLayout(this);
        resizeBar.setOrientation(LinearLayout.HORIZONTAL);
        resizeBar.setGravity(Gravity.CENTER_VERTICAL | Gravity.END);
        resizeBar.setBackgroundColor(Color.parseColor("#14151B"));
        resizeBar.setPadding(dp(8), 0, dp(8), 0);

        TextView resizeHint = new TextView(this);
        resizeHint.setText("⋮⋮ Mover / Estirar ⤢");
        resizeHint.setTextColor(Color.parseColor("#A1A1AA"));
        resizeHint.setTextSize(9.5f);
        resizeBar.addView(resizeHint);

        resizeBar.setOnTouchListener(new ResizeWindowTouchListener());
        resizeHint.setOnTouchListener(new ResizeWindowTouchListener());

        LinearLayout.LayoutParams resizeLp = new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            bottomBarHeightPx
        );
        rootContainer.addView(resizeBar, resizeLp);

        windowManager.addView(rootContainer, layoutParams);
        viewAttached = true;

        loadVideoHtml(holder.videoId, holder.currentTimeSec, holder.isPlaying);
    }

    private ImageButton createControlButton(int iconRes, String desc) {
        ImageButton btn = new ImageButton(this);
        btn.setImageResource(iconRes);
        btn.setColorFilter(Color.WHITE);
        btn.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
        btn.setBackgroundColor(Color.TRANSPARENT);
        btn.setContentDescription(desc);
        int size = dp(28);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(size, size);
        lp.setMarginStart(dp(2));
        btn.setLayoutParams(lp);
        btn.setPadding(dp(5), dp(5), dp(5), dp(5));
        return btn;
    }

    private void reloadVideoInOverlay() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (titleView != null) {
            titleView.setText(holder.title.isEmpty() ? "YT Content 2" : holder.title);
        }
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
            + "    playerVars:{autoplay:" + auto + ",start:" + start + ",playsinline:1,rel:0,modestbranding:1,enablejsapi:1,origin:'https://yt-toolkit-gamma.vercel.app'},"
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
            + "},400);"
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
            if (mainHandler != null && playPauseBtn != null) {
                mainHandler.post(() -> {
                    if (playPauseBtn != null) {
                        playPauseBtn.setImageResource(
                            playing
                                ? android.R.drawable.ic_media_pause
                                : android.R.drawable.ic_media_play
                        );
                    }
                });
            }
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

    private class DragWindowTouchListener implements View.OnTouchListener {
        private int initialX;
        private int initialY;
        private float initialTouchX;
        private float initialTouchY;

        @Override
        public boolean onTouch(View v, MotionEvent event) {
            if (layoutParams == null || windowManager == null || rootContainer == null) return false;
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    initialX = layoutParams.x;
                    initialY = layoutParams.y;
                    initialTouchX = event.getRawX();
                    initialTouchY = event.getRawY();
                    return true;
                case MotionEvent.ACTION_MOVE:
                    int dx = Math.round(event.getRawX() - initialTouchX);
                    int dy = Math.round(event.getRawY() - initialTouchY);
                    int maxX = Math.max(0, screenWidth - layoutParams.width);
                    int maxY = Math.max(0, screenHeight - layoutParams.height);
                    layoutParams.x = Math.max(0, Math.min(maxX, initialX + dx));
                    layoutParams.y = Math.max(0, Math.min(maxY, initialY + dy));
                    windowManager.updateViewLayout(rootContainer, layoutParams);
                    return true;
            }
            return false;
        }
    }

    private class ResizeWindowTouchListener implements View.OnTouchListener {
        private int startWidth;
        private float startRawX;
        private float startRawY;

        @Override
        public boolean onTouch(View v, MotionEvent event) {
            if (layoutParams == null || windowManager == null || rootContainer == null) return false;
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    startWidth = layoutParams.width;
                    startRawX = event.getRawX();
                    startRawY = event.getRawY();
                    return true;
                case MotionEvent.ACTION_MOVE:
                    float dx = event.getRawX() - startRawX;
                    float dy = event.getRawY() - startRawY;
                    float delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy * 1.5f;
                    int minW = Math.max(dp(160), Math.round(screenWidth * 0.38f));
                    int maxW = Math.round(screenWidth * 0.96f);
                    int newWidth = Math.max(minW, Math.min(maxW, Math.round(startWidth + delta)));
                    int videoH = Math.round(newWidth * 9f / 16f);
                    int newHeight = topBarHeightPx + videoH + bottomBarHeightPx;

                    layoutParams.width = newWidth;
                    layoutParams.height = newHeight;
                    if (layoutParams.x + newWidth > screenWidth) {
                        layoutParams.x = Math.max(0, screenWidth - newWidth);
                    }
                    if (layoutParams.y + newHeight > screenHeight) {
                        layoutParams.y = Math.max(0, screenHeight - newHeight);
                    }
                    windowManager.updateViewLayout(rootContainer, layoutParams);
                    return true;
            }
            return false;
        }
    }

    private void maximizeIntoApp() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.activeMode = "none";
        holder.handoffFromOverlay = false;
        holder.notifySeekSync(holder.videoId, holder.currentTimeSec, holder.isPlaying);
        holder.notifyTransportAction("maximize", holder.videoId, holder.currentTimeSec);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        startActivity(openIntent);

        removeOverlayView();
        stopForegroundCompat();
        stopSelf();
    }

    private void closeOverlayAndSync() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        holder.isPlaying = false;
        holder.activeMode = "none";
        holder.handoffFromOverlay = false;
        holder.notifySeekSync(holder.videoId, holder.currentTimeSec, false);
        holder.notifyTransportAction("close", holder.videoId, holder.currentTimeSec);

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
            .setContentText("Ventana flotante activa")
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
