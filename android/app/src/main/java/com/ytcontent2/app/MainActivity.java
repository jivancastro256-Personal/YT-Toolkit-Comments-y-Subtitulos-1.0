package com.ytcontent2.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(YTNativePlayerPlugin.class);
        super.onCreate(savedInstanceState);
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
        YTNativePlayerPlugin plugin = PlaybackStateHolder.getInstance().getPlugin();
        if (plugin != null) {
            plugin.onAppResume();
        }
    }
}
