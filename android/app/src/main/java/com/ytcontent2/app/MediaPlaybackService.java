package com.ytcontent2.app;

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
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import androidx.media.app.NotificationCompat.MediaStyle;
import androidx.media.session.MediaButtonReceiver;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MediaPlaybackService extends Service {

    public static final String CHANNEL_ID = "yt_content_2_media_channel";
    public static final int NOTIFICATION_ID = 2001;

    public static final String ACTION_START = "com.ytcontent2.app.action.MEDIA_START";
    public static final String ACTION_PLAY_PAUSE = "com.ytcontent2.app.action.MEDIA_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.ytcontent2.app.action.MEDIA_NEXT";
    public static final String ACTION_PREV = "com.ytcontent2.app.action.MEDIA_PREV";
    public static final String ACTION_STOP = "com.ytcontent2.app.action.MEDIA_STOP";
    public static final String ACTION_UPDATE_TRACK = "com.ytcontent2.app.action.MEDIA_UPDATE_TRACK";

    private ExoPlayer player;
    private MediaSessionCompat mediaSession;
    private Handler mainHandler;
    private ExecutorService artExecutor;
    private Bitmap cachedArtwork;
    private String cachedArtworkUrl = "";
    private String loadedVideoId = "";
    private BroadcastReceiver screenUnlockReceiver;
    private boolean receiverRegistered = false;

    private final Runnable progressSyncRunnable = new Runnable() {
        @Override
        public void run() {
            if (player != null) {
                PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                long posMs = player.getCurrentPosition();
                long durMs = player.getDuration();
                if (posMs >= 0) {
                    holder.currentTimeSec = posMs / 1000.0;
                }
                if (durMs > 0) {
                    holder.durationSec = durMs / 1000.0;
                }
                holder.isPlaying = player.isPlaying();
                updateMediaSessionState();
            }
            if (mainHandler != null) {
                mainHandler.postDelayed(this, 500);
            }
        }
    };

    public static void start(Context context, boolean handoffFromOverlay) {
        PlaybackStateHolder.getInstance().handoffFromOverlay = handoffFromOverlay;
        Intent intent = new Intent(context, MediaPlaybackService.class);
        intent.setAction(ACTION_START);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void updateTrack(Context context) {
        if (!"audio".equals(PlaybackStateHolder.getInstance().activeMode)) return;
        Intent intent = new Intent(context, MediaPlaybackService.class);
        intent.setAction(ACTION_UPDATE_TRACK);
        ContextCompat.startForegroundService(context, intent);
    }

    public static void stop(Context context) {
        Intent intent = new Intent(context, MediaPlaybackService.class);
        context.stopService(intent);
    }

    @Override
    public void onCreate() {
        super.onCreate();
        mainHandler = new Handler(Looper.getMainLooper());
        artExecutor = Executors.newSingleThreadExecutor();
        createNotificationChannel();
        initMediaSession();
        initPlayer();
        registerUnlockReceiver();
    }

    private void registerUnlockReceiver() {
        screenUnlockReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                if (Intent.ACTION_USER_PRESENT.equals(intent.getAction())) {
                    PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                    if (holder.handoffFromOverlay && holder.isFloatingOverlaySkin() && holder.hasActiveVideo) {
                        boolean canOverlay = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                            || Settings.canDrawOverlays(context);
                        if (canOverlay) {
                            syncCurrentPositionToHolder();
                            holder.handoffFromOverlay = false;
                            holder.activeMode = "overlay";
                            stopForegroundCompat();
                            stopSelf();
                            FloatingVideoService.start(context);
                        }
                    }
                }
            }
        };
        IntentFilter filter = new IntentFilter(Intent.ACTION_USER_PRESENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(screenUnlockReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(screenUnlockReceiver, filter);
        }
        receiverRegistered = true;
    }

    private void initMediaSession() {
        mediaSession = new MediaSessionCompat(this, "YTContent2MediaSession");
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                if (player != null) {
                    player.play();
                    PlaybackStateHolder.getInstance().isPlaying = true;
                    updateMediaSessionState();
                    refreshNotification();
                }
            }

            @Override
            public void onPause() {
                if (player != null) {
                    player.pause();
                    PlaybackStateHolder.getInstance().isPlaying = false;
                    updateMediaSessionState();
                    refreshNotification();
                }
            }

            @Override
            public void onSkipToNext() {
                PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                syncCurrentPositionToHolder();
                holder.notifyTransportAction("next", holder.videoId, holder.currentTimeSec);
            }

            @Override
            public void onSkipToPrevious() {
                PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                syncCurrentPositionToHolder();
                holder.notifyTransportAction("prev", holder.videoId, holder.currentTimeSec);
            }

            @Override
            public void onSeekTo(long pos) {
                if (player != null) {
                    player.seekTo(pos);
                    PlaybackStateHolder.getInstance().currentTimeSec = pos / 1000.0;
                    updateMediaSessionState();
                }
            }

            @Override
            public void onStop() {
                handleStopService();
            }
        });
        mediaSession.setActive(true);
    }

    private void initPlayer() {
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build();

        DefaultMediaSourceFactory mediaSourceFactory =
            new DefaultMediaSourceFactory(new ChunkedRangeHttpDataSource.Factory());

        player = new ExoPlayer.Builder(this)
            .setMediaSourceFactory(mediaSourceFactory)
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .build();

        player.setWakeMode(C.WAKE_MODE_NETWORK);
        player.addListener(new Player.Listener() {
            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                PlaybackStateHolder.getInstance().isPlaying = isPlaying;
                updateMediaSessionState();
                refreshNotification();
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_ENDED) {
                    PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                    holder.isPlaying = false;
                    if (holder.hasNext) {
                        holder.notifyTransportAction("next", holder.videoId, holder.currentTimeSec);
                    } else {
                        updateMediaSessionState();
                        refreshNotification();
                    }
                } else if (playbackState == Player.STATE_READY) {
                    long durMs = player.getDuration();
                    if (durMs > 0) {
                        PlaybackStateHolder.getInstance().durationSec = durMs / 1000.0;
                        updateMediaMetadata();
                    }
                }
            }

            @Override
            public void onPlayerError(PlaybackException error) {
                PlaybackStateHolder.getInstance().isPlaying = false;
                updateMediaSessionState();
                refreshNotification();
            }
        });
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && intent.getAction() != null) {
            MediaButtonReceiver.handleIntent(mediaSession, intent);
            String action = intent.getAction();
            switch (action) {
                case ACTION_START:
                    startInForeground(buildNotification());
                    PlaybackStateHolder.getInstance().activeMode = "audio";
                    loadAndPlayFromHolder(false);
                    break;
                case ACTION_UPDATE_TRACK:
                    startInForeground(buildNotification());
                    PlaybackStateHolder.getInstance().activeMode = "audio";
                    loadAndPlayFromHolder(true);
                    break;
                case ACTION_PLAY_PAUSE:
                    togglePlayPause();
                    break;
                case ACTION_NEXT: {
                    PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                    syncCurrentPositionToHolder();
                    holder.notifyTransportAction("next", holder.videoId, holder.currentTimeSec);
                    break;
                }
                case ACTION_PREV: {
                    PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
                    syncCurrentPositionToHolder();
                    holder.notifyTransportAction("prev", holder.videoId, holder.currentTimeSec);
                    break;
                }
                case ACTION_STOP:
                    handleStopService();
                    break;
            }
        } else {
            startInForeground(buildNotification());
            PlaybackStateHolder.getInstance().activeMode = "audio";
            loadAndPlayFromHolder(false);
        }

        return START_NOT_STICKY;
    }

    private void loadAndPlayFromHolder(boolean forceReload) {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (!holder.hasActiveVideo || holder.audioStreamUrl.isEmpty() || player == null) {
            return;
        }

        boolean sameVideo = holder.videoId.equals(loadedVideoId);
        if (!sameVideo || forceReload) {
            loadedVideoId = holder.videoId;
            MediaItem item = MediaItem.fromUri(holder.audioStreamUrl);
            player.setMediaItem(item);
            long seekMs = Math.max(0L, Math.round(holder.currentTimeSec * 1000.0));
            if (seekMs > 0) {
                player.seekTo(seekMs);
            }
            player.prepare();
        }
        player.setPlayWhenReady(true);
        holder.isPlaying = true;
        loadArtworkIfNeeded(holder.thumbnailUrl);
        updateMediaMetadata();
        updateMediaSessionState();
        refreshNotification();

        mainHandler.removeCallbacks(progressSyncRunnable);
        mainHandler.postDelayed(progressSyncRunnable, 500);
    }

    private void togglePlayPause() {
        if (player == null) return;
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        if (player.isPlaying()) {
            player.pause();
            holder.isPlaying = false;
        } else {
            player.play();
            holder.isPlaying = true;
        }
        updateMediaSessionState();
        refreshNotification();
    }

    private void handleStopService() {
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        syncCurrentPositionToHolder();
        holder.isPlaying = false;
        holder.activeMode = "none";
        holder.handoffFromOverlay = false;
        holder.notifySeekSync(holder.videoId, holder.currentTimeSec, false);
        holder.notifyTransportAction("pause", holder.videoId, holder.currentTimeSec);
        stopForegroundCompat();
        stopSelf();
    }

    private void syncCurrentPositionToHolder() {
        if (player != null) {
            long posMs = player.getCurrentPosition();
            if (posMs >= 0) {
                PlaybackStateHolder.getInstance().currentTimeSec = posMs / 1000.0;
            }
        }
    }

    private void loadArtworkIfNeeded(final String urlStr) {
        if (urlStr == null || urlStr.isEmpty() || urlStr.equals(cachedArtworkUrl)) {
            return;
        }
        cachedArtworkUrl = urlStr;
        artExecutor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                conn.connect();
                try (InputStream is = conn.getInputStream()) {
                    Bitmap raw = BitmapFactory.decodeStream(is);
                    if (raw != null) {
                        Bitmap scaled = Bitmap.createScaledBitmap(raw, 256, 256, true);
                        if (scaled != raw) {
                            raw.recycle();
                        }
                        cachedArtwork = scaled;
                        if (mainHandler != null) {
                            mainHandler.post(() -> {
                                updateMediaMetadata();
                                refreshNotification();
                            });
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void updateMediaMetadata() {
        if (mediaSession == null) return;
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        MediaMetadataCompat.Builder builder = new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, holder.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, holder.channelTitle)
            .putLong(
                MediaMetadataCompat.METADATA_KEY_DURATION,
                Math.max(0L, Math.round(holder.durationSec * 1000.0))
            );
        if (cachedArtwork != null && !cachedArtwork.isRecycled()) {
            builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, cachedArtwork);
        }
        mediaSession.setMetadata(builder.build());
    }

    private void updateMediaSessionState() {
        if (mediaSession == null) return;
        PlaybackStateHolder holder = PlaybackStateHolder.getInstance();
        int state = holder.isPlaying
            ? PlaybackStateCompat.STATE_PLAYING
            : PlaybackStateCompat.STATE_PAUSED;
        long posMs = Math.max(0L, Math.round(holder.currentTimeSec * 1000.0));
        long actions = PlaybackStateCompat.ACTION_PLAY
            | PlaybackStateCompat.ACTION_PAUSE
            | PlaybackStateCompat.ACTION_PLAY_PAUSE
            | PlaybackStateCompat.ACTION_SEEK_TO
            | PlaybackStateCompat.ACTION_STOP;
        if (holder.hasNext) actions |= PlaybackStateCompat.ACTION_SKIP_TO_NEXT;
        if (holder.hasPrev) actions |= PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS;

        PlaybackStateCompat playbackState = new PlaybackStateCompat.Builder()
            .setActions(actions)
            .setState(state, posMs, holder.isPlaying ? 1.0f : 0.0f)
            .build();
        mediaSession.setPlaybackState(playbackState);
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "Reproducción en segundo plano",
                NotificationManager.IMPORTANCE_LOW
            );
            channel.setDescription("Mantiene el audio continuo al minimizar o apagar la pantalla.");
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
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
        PendingIntent contentPendingIntent = PendingIntent.getActivity(
            this,
            100,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(holder.title.isEmpty() ? "YT Content 2" : holder.title)
            .setContentText(
                holder.channelTitle.isEmpty() ? "Audio activo en segundo plano" : holder.channelTitle
            )
            .setContentIntent(contentPendingIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(holder.isPlaying);

        if (cachedArtwork != null && !cachedArtwork.isRecycled()) {
            builder.setLargeIcon(cachedArtwork);
        }

        int actionCount = 0;
        int compactPlayIndex = 0;

        if (holder.hasPrev) {
            builder.addAction(
                android.R.drawable.ic_media_previous,
                "Anterior",
                servicePendingIntent(ACTION_PREV, 101)
            );
            compactPlayIndex = actionCount;
            actionCount++;
        }

        compactPlayIndex = actionCount;
        builder.addAction(
            holder.isPlaying
                ? android.R.drawable.ic_media_pause
                : android.R.drawable.ic_media_play,
            holder.isPlaying ? "Pausar" : "Reproducir",
            servicePendingIntent(ACTION_PLAY_PAUSE, 102)
        );
        actionCount++;

        if (holder.hasNext) {
            builder.addAction(
                android.R.drawable.ic_media_next,
                "Siguiente",
                servicePendingIntent(ACTION_NEXT, 103)
            );
            actionCount++;
        }

        builder.addAction(
            android.R.drawable.ic_menu_close_clear_cancel,
            "Cerrar",
            servicePendingIntent(ACTION_STOP, 104)
        );
        actionCount++;

        int[] compactIndices;
        if (actionCount >= 3) {
            compactIndices = new int[] { 0, 1, 2 };
        } else if (actionCount == 2) {
            compactIndices = new int[] { 0, 1 };
        } else {
            compactIndices = new int[] { compactPlayIndex };
        }

        MediaStyle mediaStyle = new MediaStyle()
            .setMediaSession(mediaSession.getSessionToken())
            .setShowActionsInCompactView(compactIndices);
        builder.setStyle(mediaStyle);

        return builder.build();
    }

    private PendingIntent servicePendingIntent(String action, int requestCode) {
        Intent intent = new Intent(this, MediaPlaybackService.class);
        intent.setAction(action);
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private void refreshNotification() {
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(NOTIFICATION_ID, buildNotification());
        }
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
        if (mainHandler != null) {
            mainHandler.removeCallbacks(progressSyncRunnable);
        }
        if (receiverRegistered && screenUnlockReceiver != null) {
            try {
                unregisterReceiver(screenUnlockReceiver);
            } catch (Exception ignored) {}
            receiverRegistered = false;
        }
        if (player != null) {
            syncCurrentPositionToHolder();
            player.release();
            player = null;
        }
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (artExecutor != null) {
            artExecutor.shutdownNow();
        }
        if ("audio".equals(PlaybackStateHolder.getInstance().activeMode)) {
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
