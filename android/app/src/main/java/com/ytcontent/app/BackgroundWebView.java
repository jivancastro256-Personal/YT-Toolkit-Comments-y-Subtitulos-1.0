package com.ytcontent.app;

import android.content.Context;
import android.util.AttributeSet;
import android.view.View;
import com.getcapacitor.CapacitorWebView;

public class BackgroundWebView extends CapacitorWebView {

    private boolean keepPlayingInBackground = true;

    public BackgroundWebView(Context context, AttributeSet attrs) {
        super(context, attrs);
    }

    public void setKeepPlayingInBackground(boolean keepPlaying) {
        this.keepPlayingInBackground = keepPlaying;
    }

    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (visibility != View.VISIBLE && keepPlayingInBackground) {
            super.onWindowVisibilityChanged(View.VISIBLE);
            return;
        }
        super.onWindowVisibilityChanged(visibility);
    }
}
