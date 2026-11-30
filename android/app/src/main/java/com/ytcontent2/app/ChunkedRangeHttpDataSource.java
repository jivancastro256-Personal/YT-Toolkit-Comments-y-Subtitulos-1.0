package com.ytcontent2.app;

import android.net.Uri;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.media3.common.C;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.BaseDataSource;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DataSpec;

import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * DataSource HTTP por rangos acotados (512 KB por petición) para que ExoPlayer
 * reproduzca audios largos de forma continua sobre Vercel Hobby sin superar límites
 * de tamaño ni cortar la reproducción al terminar el primer fragmento.
 */
@UnstableApi
public class ChunkedRangeHttpDataSource extends BaseDataSource {

    private static final int CHUNK_SIZE_BYTES = 512 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 15000;
    private static final int MAX_REDIRECTS = 5;
    private static final Pattern CONTENT_RANGE_PATTERN =
        Pattern.compile("bytes\\s+(\\d+)-(\\d+)/(\\d+|\\*)");

    public static class Factory implements DataSource.Factory {
        @NonNull
        @Override
        public DataSource createDataSource() {
            return new ChunkedRangeHttpDataSource();
        }
    }

    @Nullable
    private DataSpec currentDataSpec;
    @Nullable
    private HttpURLConnection connection;
    @Nullable
    private InputStream inputStream;
    private boolean opened = false;

    private long currentOffset = 0L;
    private long remainingInRequest = C.LENGTH_UNSET;
    private long totalResourceLength = -1L;
    private long chunkBytesRemaining = 0L;

    public ChunkedRangeHttpDataSource() {
        super(true);
    }

    @Override
    public long open(@NonNull DataSpec dataSpec) throws IOException {
        this.currentDataSpec = dataSpec;
        this.currentOffset = dataSpec.position;
        this.totalResourceLength = -1L;
        transferInitializing(dataSpec);

        openChunk(this.currentOffset);
        this.opened = true;
        transferStarted(dataSpec);

        if (dataSpec.length != C.LENGTH_UNSET) {
            this.remainingInRequest = dataSpec.length;
        } else if (this.totalResourceLength > 0) {
            this.remainingInRequest = Math.max(0L, this.totalResourceLength - this.currentOffset);
        } else {
            this.remainingInRequest = C.LENGTH_UNSET;
        }
        return this.remainingInRequest;
    }

    private void openChunk(long startByte) throws IOException {
        closeCurrentConnection();
        if (currentDataSpec == null) {
            throw new IOException("DataSpec nulo");
        }

        long requestedEnd = startByte + CHUNK_SIZE_BYTES - 1;
        if (currentDataSpec.length != C.LENGTH_UNSET) {
            long maxSpecEnd = currentDataSpec.position + currentDataSpec.length - 1;
            requestedEnd = Math.min(requestedEnd, maxSpecEnd);
        }
        if (totalResourceLength > 0) {
            requestedEnd = Math.min(requestedEnd, totalResourceLength - 1);
        }
        if (requestedEnd < startByte) {
            chunkBytesRemaining = 0L;
            return;
        }

        URL url = new URL(currentDataSpec.uri.toString());
        HttpURLConnection conn = null;
        int redirects = 0;

        while (true) {
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestMethod("GET");
            conn.setRequestProperty("Range", "bytes=" + startByte + "-" + requestedEnd);
            conn.setRequestProperty("User-Agent", "YTContent2-Android-ExoPlayer/1.0");

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || redirects >= MAX_REDIRECTS) {
                    throw new IOException("Demasiadas redirecciones HTTP");
                }
                url = new URL(url, location);
                redirects++;
                continue;
            }

            if (code < 200 || code >= 300) {
                conn.disconnect();
                if (code == 416) {
                    chunkBytesRemaining = 0L;
                    return;
                }
                throw new IOException("Error HTTP al obtener audio: " + code);
            }
            break;
        }

        this.connection = conn;
        this.inputStream = conn.getInputStream();

        String contentRange = conn.getHeaderField("Content-Range");
        if (contentRange != null) {
            Matcher matcher = CONTENT_RANGE_PATTERN.matcher(contentRange);
            if (matcher.find()) {
                long end = Long.parseLong(matcher.group(2));
                String totalStr = matcher.group(3);
                if (!"*".equals(totalStr)) {
                    totalResourceLength = Long.parseLong(totalStr);
                }
                chunkBytesRemaining = Math.max(0L, end - startByte + 1);
            } else {
                long cl = conn.getContentLengthLong();
                chunkBytesRemaining = cl > 0 ? cl : CHUNK_SIZE_BYTES;
            }
        } else {
            long cl = conn.getContentLengthLong();
            chunkBytesRemaining = cl > 0 ? cl : CHUNK_SIZE_BYTES;
            if (conn.getResponseCode() == HttpURLConnection.HTTP_OK && cl > 0 && totalResourceLength < 0) {
                totalResourceLength = startByte + cl;
            }
        }
    }

    @Override
    public int read(@NonNull byte[] buffer, int offset, int length) throws IOException {
        if (length == 0) {
            return 0;
        }
        if (remainingInRequest == 0L) {
            return C.RESULT_END_OF_INPUT;
        }

        while (true) {
            if (inputStream == null || chunkBytesRemaining == 0L) {
                if (totalResourceLength > 0 && currentOffset >= totalResourceLength) {
                    return C.RESULT_END_OF_INPUT;
                }
                if (remainingInRequest == 0L) {
                    return C.RESULT_END_OF_INPUT;
                }
                openChunk(currentOffset);
                if (inputStream == null || chunkBytesRemaining == 0L) {
                    return C.RESULT_END_OF_INPUT;
                }
            }

            int maxToRead = length;
            if (remainingInRequest != C.LENGTH_UNSET) {
                maxToRead = (int) Math.min(maxToRead, remainingInRequest);
            }
            if (chunkBytesRemaining > 0) {
                maxToRead = (int) Math.min(maxToRead, chunkBytesRemaining);
            }

            int bytesRead = inputStream.read(buffer, offset, maxToRead);
            if (bytesRead == -1) {
                if (totalResourceLength > 0 && currentOffset < totalResourceLength) {
                    closeCurrentConnection();
                    chunkBytesRemaining = 0L;
                    continue;
                }
                if (remainingInRequest != C.LENGTH_UNSET && remainingInRequest > 0) {
                    throw new EOFException("Fin inesperado del flujo de audio");
                }
                return C.RESULT_END_OF_INPUT;
            }

            currentOffset += bytesRead;
            if (chunkBytesRemaining > 0) {
                chunkBytesRemaining = Math.max(0L, chunkBytesRemaining - bytesRead);
            }
            if (remainingInRequest != C.LENGTH_UNSET) {
                remainingInRequest = Math.max(0L, remainingInRequest - bytesRead);
            }
            bytesTransferred(bytesRead);
            return bytesRead;
        }
    }

    @Nullable
    @Override
    public Uri getUri() {
        return currentDataSpec != null ? currentDataSpec.uri : null;
    }

    private void closeCurrentConnection() {
        if (inputStream != null) {
            try {
                inputStream.close();
            } catch (Exception ignored) {}
            inputStream = null;
        }
        if (connection != null) {
            try {
                connection.disconnect();
            } catch (Exception ignored) {}
            connection = null;
        }
    }

    @Override
    public void close() {
        closeCurrentConnection();
        if (opened) {
            opened = false;
            transferEnded();
        }
        currentDataSpec = null;
    }
}
