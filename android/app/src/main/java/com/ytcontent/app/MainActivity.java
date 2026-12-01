package com.ytcontent.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final int REQUEST_POST_NOTIFICATIONS = 1001;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        requestNotificationPermissionIfNeeded();
        configureWebViewForMediaPlayback();
    }

    @Override
    public void onStart() {
        super.onStart();
        configureWebViewForMediaPlayback();
        startBackgroundPlaybackService();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (bridge != null && bridge.getWebView() instanceof BackgroundWebView) {
            ((BackgroundWebView) bridge.getWebView()).setKeepPlayingInBackground(true);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        keepWebViewActiveInBackground();
    }

    @Override
    public void onStop() {
        super.onStop();
        keepWebViewActiveInBackground();
    }

    @Override
    public void onDestroy() {
        if (bridge != null && bridge.getWebView() instanceof BackgroundWebView) {
            ((BackgroundWebView) bridge.getWebView()).setKeepPlayingInBackground(false);
        }
        if (isFinishing()) {
            stopService(new Intent(this, BackgroundPlaybackService.class));
        }
        super.onDestroy();
    }

    private void configureWebViewForMediaPlayback() {
        if (bridge == null || bridge.getWebView() == null) {
            return;
        }
        WebView webView = bridge.getWebView();
        WebSettings settings = webView.getSettings();
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDomStorageEnabled(true);
    }

    private void keepWebViewActiveInBackground() {
        if (isFinishing() || bridge == null || bridge.getWebView() == null) {
            return;
        }
        WebView webView = bridge.getWebView();
        webView.onResume();
        webView.resumeTimers();
    }

    private void startBackgroundPlaybackService() {
        try {
            Intent serviceIntent = new Intent(this, BackgroundPlaybackService.class);
            ContextCompat.startForegroundService(this, serviceIntent);
        } catch (Exception ignored) {
            // Ignorar si el sistema restringe el inicio del servicio en algún estado intermedio
        }
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (
                ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(
                    this,
                    new String[] { Manifest.permission.POST_NOTIFICATIONS },
                    REQUEST_POST_NOTIFICATIONS
                );
            }
        }
    }
}
