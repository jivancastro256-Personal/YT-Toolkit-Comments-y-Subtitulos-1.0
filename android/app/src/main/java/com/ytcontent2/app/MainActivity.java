package com.ytcontent2.app;

import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private boolean currentAppDarkTheme = false;
    private boolean currentNativeFullscreen = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(YTNativePlayerPlugin.class);
        super.onCreate(savedInstanceState);

        int nightMask = getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK;
        currentAppDarkTheme = (nightMask == Configuration.UI_MODE_NIGHT_YES);

        setupNativeSystemBarInsets();
        applySystemBarsTheme(currentAppDarkTheme);

        // Re-apply after Capacitor's SystemBars.load() main-thread runnable completes
        View decorView = getWindow().getDecorView();
        decorView.post(() -> applySystemBarsTheme(currentAppDarkTheme));
    }

    private void setupNativeSystemBarInsets() {
        View contentView = findViewById(android.R.id.content);
        if (contentView == null) {
            return;
        }

        ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
            if (currentNativeFullscreen) {
                v.setPadding(0, 0, 0, 0);
                return new WindowInsetsCompat.Builder(insets)
                    .setInsets(
                        WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                        Insets.NONE
                    )
                    .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                    .build();
            }

            Insets systemBarsInsets = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets imeInsets = insets.getInsets(WindowInsetsCompat.Type.ime());
            boolean imeVisible = insets.isVisible(WindowInsetsCompat.Type.ime());
            int bottomInset = imeVisible
                ? Math.max(systemBarsInsets.bottom, imeInsets.bottom)
                : systemBarsInsets.bottom;

            v.setPadding(
                systemBarsInsets.left,
                systemBarsInsets.top,
                systemBarsInsets.right,
                bottomInset
            );

            return new WindowInsetsCompat.Builder(insets)
                .setInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout(),
                    Insets.NONE
                )
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build();
        });

        ViewCompat.requestApplyInsets(contentView);
    }

    public void setNativeFullscreen(boolean fullscreen) {
        currentNativeFullscreen = fullscreen;
        runOnUiThread(() -> {
            Window window = getWindow();
            if (window == null) {
                return;
            }
            View decorView = window.getDecorView();
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);

            if (fullscreen) {
                decorView.setBackgroundColor(Color.BLACK);
                if (Build.VERSION.SDK_INT < 35) {
                    window.setStatusBarColor(Color.BLACK);
                    window.setNavigationBarColor(Color.BLACK);
                }
                if (controller != null) {
                    controller.setSystemBarsBehavior(
                        WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                    );
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                }
            } else {
                if (controller != null) {
                    controller.show(WindowInsetsCompat.Type.systemBars());
                }
                applySystemBarsTheme(currentAppDarkTheme);
            }

            View contentView = findViewById(android.R.id.content);
            if (contentView != null) {
                if (fullscreen) {
                    contentView.setPadding(0, 0, 0, 0);
                }
                ViewCompat.requestApplyInsets(contentView);
            }
        });
    }

    public void applySystemBarsTheme(boolean isDark) {
        currentAppDarkTheme = isDark;
        runOnUiThread(() -> {
            Window window = getWindow();
            if (window == null) {
                return;
            }
            View decorView = window.getDecorView();
            if (currentNativeFullscreen) {
                decorView.setBackgroundColor(Color.BLACK);
                return;
            }

            int barBgColor = isDark
                ? Color.parseColor("#0F0F0F")
                : Color.parseColor("#FFFFFF");

            decorView.setBackgroundColor(barBgColor);

            if (Build.VERSION.SDK_INT < 35) {
                window.setStatusBarColor(barBgColor);
                window.setNavigationBarColor(barBgColor);
            }

            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decorView);
            if (controller != null) {
                controller.setAppearanceLightStatusBars(!isDark);
                controller.setAppearanceLightNavigationBars(!isDark);
            }
        });
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        View decorView = getWindow().getDecorView();
        decorView.post(() -> {
            if (currentNativeFullscreen) {
                setNativeFullscreen(true);
            } else {
                applySystemBarsTheme(currentAppDarkTheme);
            }
        });
    }

    @Override
    public void onUserLeaveHint() {
        super.onUserLeaveHint();
        YTNativePlayerPlugin plugin = PlaybackStateHolder.getInstance().getPlugin();
        if (plugin != null) {
            plugin.onAppUserLeaveHint();
        }
    }

    @Override
    public void onPause() {
        YTNativePlayerPlugin plugin = PlaybackStateHolder.getInstance().getPlugin();
        if (plugin != null) {
            plugin.onAppPause();
        }
        super.onPause();
    }

    @Override
    public void onStop() {
        super.onStop();
        YTNativePlayerPlugin plugin = PlaybackStateHolder.getInstance().getPlugin();
        if (plugin != null) {
            plugin.onAppStop();
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        applySystemBarsTheme(currentAppDarkTheme);
        YTNativePlayerPlugin plugin = PlaybackStateHolder.getInstance().getPlugin();
        if (plugin != null) {
            plugin.onAppResume();
        }
    }
}
