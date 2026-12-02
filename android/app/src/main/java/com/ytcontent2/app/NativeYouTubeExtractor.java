package com.ytcontent2.app;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Extractor nativo de pistas y flujos de audio directo desde YouTube Innertube
 * ejecutado desde la IP del dispositivo móvil (evitando bloqueos anti-bots de servidores).
 */
public class NativeYouTubeExtractor {

    private static final long CACHE_TTL_MS = 20L * 60L * 1000L;
    private static final int TIMEOUT_MS = 12000;

    private static volatile String cachedVisitorData = "";
    private static volatile long visitorFetchedAtMs = 0L;

    private static final String[] PIPED_HOSTS = new String[] {
        "https://pipedapi.kavin.rocks",
        "https://api.piped.private.coffee",
        "https://pipedapi.ducks.party",
        "https://pipedapi.adminforge.de",
        "https://pipedapi.leptons.xyz",
        "https://pipedapi.owo.si"
    };

    public static class TrackInfo {
        public final String trackId;
        public final String languageCode;
        public final String label;
        public final boolean isOriginal;
        public final boolean isSpanish;

        public TrackInfo(
            String trackId,
            String languageCode,
            String label,
            boolean isOriginal,
            boolean isSpanish
        ) {
            this.trackId = trackId;
            this.languageCode = languageCode;
            this.label = label;
            this.isOriginal = isOriginal;
            this.isSpanish = isSpanish;
        }
    }

    public static class ResolvedStream {
        public final String url;
        public final String userAgent;
        public final String mimeType;
        public final String trackId;
        public final long contentLength;
        public final boolean isHls;

        public ResolvedStream(
            String url,
            String userAgent,
            String mimeType,
            String trackId,
            long contentLength,
            boolean isHls
        ) {
            this.url = url;
            this.userAgent = userAgent;
            this.mimeType = mimeType;
            this.trackId = trackId;
            this.contentLength = contentLength;
            this.isHls = isHls;
        }
    }

    private static class CandidateFormat {
        final String url;
        final String mimeType;
        final String trackId;
        final String languageCode;
        final String displayName;
        final boolean isOriginal;
        final int bitrate;
        final boolean isMp4;
        final boolean isHls;
        final long contentLength;
        final String userAgent;

        CandidateFormat(
            String url,
            String mimeType,
            String trackId,
            String languageCode,
            String displayName,
            boolean isOriginal,
            int bitrate,
            boolean isMp4,
            boolean isHls,
            long contentLength,
            String userAgent
        ) {
            this.url = url;
            this.mimeType = mimeType;
            this.trackId = trackId;
            this.languageCode = languageCode;
            this.displayName = displayName;
            this.isOriginal = isOriginal;
            this.bitrate = bitrate;
            this.isMp4 = isMp4;
            this.isHls = isHls;
            this.contentLength = contentLength;
            this.userAgent = userAgent;
        }
    }

    private static class ExtractionCacheEntry {
        final List<TrackInfo> tracks;
        final List<CandidateFormat> candidates;
        final long expiresAtMs;

        ExtractionCacheEntry(List<TrackInfo> tracks, List<CandidateFormat> candidates) {
            this.tracks = tracks;
            this.candidates = candidates;
            this.expiresAtMs = System.currentTimeMillis() + CACHE_TTL_MS;
        }
    }

    private static final ConcurrentHashMap<String, ExtractionCacheEntry> VIDEO_CACHE =
        new ConcurrentHashMap<>();

    private enum ClientSpec {
        ANDROID_VR(
            "ANDROID_VR",
            "1.65.10",
            "28",
            "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
            32,
            "Oculus",
            "Quest 3",
            "Android",
            "12L"
        ),
        IOS(
            "iOS",
            "20.11.6",
            "5",
            "com.google.ios.youtube/20.11.6 (iPhone10,4; U; CPU iOS 16_7_7 like Mac OS X)",
            0,
            "Apple",
            "iPhone10,4",
            "iOS",
            "16.7.7.20H330"
        ),
        ANDROID(
            "ANDROID",
            "21.03.36",
            "3",
            "com.google.android.youtube/21.03.36(Linux; U; Android 16; en_US; SM-S908E Build/TP1A.220624.014) gzip",
            36,
            "Samsung",
            "SM-S908E",
            "Android",
            "16"
        ),
        TV_EMBEDDED(
            "TVHTML5_SIMPLY_EMBEDDED_PLAYER",
            "2.0",
            "85",
            "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version",
            0,
            "",
            "",
            "",
            ""
        );

        final String clientName;
        final String clientVersion;
        final String clientNameId;
        final String userAgent;
        final int androidSdkVersion;
        final String deviceMake;
        final String deviceModel;
        final String osName;
        final String osVersion;

        ClientSpec(
            String clientName,
            String clientVersion,
            String clientNameId,
            String userAgent,
            int androidSdkVersion,
            String deviceMake,
            String deviceModel,
            String osName,
            String osVersion
        ) {
            this.clientName = clientName;
            this.clientVersion = clientVersion;
            this.clientNameId = clientNameId;
            this.userAgent = userAgent;
            this.androidSdkVersion = androidSdkVersion;
            this.deviceMake = deviceMake;
            this.deviceModel = deviceModel;
            this.osName = osName;
            this.osVersion = osVersion;
        }
    }

    public static List<TrackInfo> getAudioTracks(String videoId) {
        if (videoId == null || videoId.trim().isEmpty()) {
            return Collections.emptyList();
        }
        ExtractionCacheEntry entry = getOrFetch(videoId.trim(), false);
        if (entry != null && !entry.tracks.isEmpty()) {
            return entry.tracks;
        }
        return Collections.emptyList();
    }

    public static void prefetch(String videoId, String requestedTrackId) {
        if (videoId == null || videoId.trim().isEmpty()) {
            return;
        }
        resolveStream(videoId.trim(), requestedTrackId, false);
    }

    public static ResolvedStream resolveStream(
        String videoId,
        String requestedTrackId,
        boolean forceRefresh
    ) {
        if (videoId == null || videoId.trim().isEmpty()) {
            return null;
        }
        String cleanId = videoId.trim();
        ExtractionCacheEntry entry = getOrFetch(cleanId, forceRefresh);
        if (entry == null || entry.candidates.isEmpty()) {
            return null;
        }

        String req = requestedTrackId != null ? requestedTrackId.trim() : "";
        boolean hasSpecificReq =
            !req.isEmpty() && !"default".equalsIgnoreCase(req);

        List<CandidateFormat> matched = new ArrayList<>();
        if (hasSpecificReq) {
            for (CandidateFormat c : entry.candidates) {
                if (matchesTrack(c, req)) {
                    matched.add(c);
                }
            }
        } else {
            // Priorizar pista original cuando no se especificó pista concreta
            for (CandidateFormat c : entry.candidates) {
                if (c.isOriginal) {
                    matched.add(c);
                }
            }
            if (matched.isEmpty()) {
                matched.addAll(entry.candidates);
            }
        }

        if (matched.isEmpty()) {
            if (hasSpecificReq) {
                // Si se pidió idioma específico y solo hay HLS general, caer a los disponibles solo si no hay pista específica
                for (CandidateFormat c : entry.candidates) {
                    if (!c.isHls && c.isOriginal) {
                        matched.add(c);
                    }
                }
                if (matched.isEmpty()) {
                    return null;
                }
            } else {
                matched.addAll(entry.candidates);
            }
        }

        // Preferir audio directo no-HLS (audio/mp4 AAC primero, luego bitrate más alto), y HLS como respaldo sólido
        Collections.sort(matched, (a, b) -> {
            if (a.isHls != b.isHls) {
                return a.isHls ? 1 : -1;
            }
            if (a.isMp4 != b.isMp4) {
                return b.isMp4 ? 1 : -1;
            }
            return Integer.compare(b.bitrate, a.bitrate);
        });

        CandidateFormat best = matched.get(0);
        return new ResolvedStream(
            best.url,
            best.userAgent,
            best.mimeType,
            best.trackId,
            best.contentLength,
            best.isHls
        );
    }

    private static boolean matchesTrack(CandidateFormat c, String req) {
        if (c.trackId != null && c.trackId.equalsIgnoreCase(req)) {
            return true;
        }
        if (c.languageCode != null && !c.languageCode.isEmpty()) {
            String lc = c.languageCode.toLowerCase(Locale.ROOT);
            String rl = req.toLowerCase(Locale.ROOT);
            if (lc.equals(rl)) return true;
            String baseLc = lc.split("[-_.]")[0];
            String baseRl = rl.split("[-_.]")[0];
            if (!baseLc.isEmpty() && baseLc.equals(baseRl)) return true;
        }
        if ("original".equalsIgnoreCase(req) && c.isOriginal) {
            return true;
        }
        return false;
    }

    private static ExtractionCacheEntry getOrFetch(String videoId, boolean forceRefresh) {
        if (!forceRefresh) {
            ExtractionCacheEntry cached = VIDEO_CACHE.get(videoId);
            if (cached != null && System.currentTimeMillis() < cached.expiresAtMs) {
                return cached;
            }
        } else {
            VIDEO_CACHE.remove(videoId);
        }

        String visitorData = ensureVisitorData();
        ExtractionCacheEntry bestEntry = null;

        ClientSpec[] order = new ClientSpec[] {
            ClientSpec.ANDROID_VR,
            ClientSpec.IOS,
            ClientSpec.ANDROID,
            ClientSpec.TV_EMBEDDED
        };

        for (ClientSpec spec : order) {
            ExtractionCacheEntry fetched = fetchFromInnertubeClient(videoId, spec, visitorData);
            if (fetched != null && !fetched.candidates.isEmpty()) {
                boolean bestOnlyHls = bestEntry != null && hasOnlyHls(bestEntry.candidates);
                boolean fetchedOnlyHls = hasOnlyHls(fetched.candidates);

                if (bestEntry == null
                    || (bestOnlyHls && !fetchedOnlyHls)
                    || (bestOnlyHls == fetchedOnlyHls && fetched.tracks.size() > bestEntry.tracks.size())) {
                    bestEntry = fetched;
                }
                // Si ya encontró audio directo (no solo HLS) con múltiples pistas, terminar de inmediato
                if (!hasOnlyHls(bestEntry.candidates) && bestEntry.tracks.size() > 1) {
                    break;
                }
            }
        }

        if (bestEntry == null || bestEntry.candidates.isEmpty()) {
            ExtractionCacheEntry pipedEntry = fetchFromPipedFallback(videoId);
            if (pipedEntry != null && !pipedEntry.candidates.isEmpty()) {
                bestEntry = pipedEntry;
            }
        }

        if (bestEntry != null) {
            VIDEO_CACHE.put(videoId, bestEntry);
        }
        return bestEntry;
    }

    private static boolean hasOnlyHls(List<CandidateFormat> candidates) {
        for (CandidateFormat c : candidates) {
            if (!c.isHls) return false;
        }
        return true;
    }

    private static String ensureVisitorData() {
        long now = System.currentTimeMillis();
        if (!cachedVisitorData.isEmpty() && (now - visitorFetchedAtMs) < CACHE_TTL_MS) {
            return cachedVisitorData;
        }

        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://www.youtube.com/youtubei/v1/visitor_id?prettyPrint=false");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("User-Agent", ClientSpec.ANDROID_VR.userAgent);
            conn.setRequestProperty("X-Youtube-Client-Name", ClientSpec.ANDROID_VR.clientNameId);
            conn.setRequestProperty("X-Youtube-Client-Version", ClientSpec.ANDROID_VR.clientVersion);

            JSONObject client = new JSONObject();
            client.put("clientName", ClientSpec.ANDROID_VR.clientName);
            client.put("clientVersion", ClientSpec.ANDROID_VR.clientVersion);
            client.put("hl", "es");
            client.put("gl", "US");

            JSONObject ctx = new JSONObject();
            ctx.put("client", client);
            JSONObject body = new JSONObject();
            body.put("context", ctx);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() >= 200 && conn.getResponseCode() < 300) {
                String text = readStream(conn.getInputStream());
                JSONObject json = new JSONObject(text);
                JSONObject respCtx = json.optJSONObject("responseContext");
                String vd = respCtx != null ? respCtx.optString("visitorData", "") : "";
                if (!vd.isEmpty()) {
                    cachedVisitorData = vd;
                    visitorFetchedAtMs = now;
                    return vd;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return cachedVisitorData;
    }

    private static ExtractionCacheEntry fetchFromInnertubeClient(
        String videoId,
        ClientSpec spec,
        String visitorData
    ) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL("https://www.youtube.com/youtubei/v1/player?prettyPrint=false");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(TIMEOUT_MS);
            conn.setReadTimeout(TIMEOUT_MS);
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("Accept", "*/*");
            conn.setRequestProperty("Accept-Language", "es-419,es;q=0.9,en;q=0.8");
            conn.setRequestProperty("User-Agent", spec.userAgent);
            conn.setRequestProperty("X-Youtube-Client-Name", spec.clientNameId);
            conn.setRequestProperty("X-Youtube-Client-Version", spec.clientVersion);
            if (visitorData != null && !visitorData.isEmpty()) {
                conn.setRequestProperty("X-Goog-Visitor-Id", visitorData);
            }
            if (spec == ClientSpec.ANDROID) {
                conn.setRequestProperty("X-GOOG-API-FORMAT-VERSION", "2");
            }

            JSONObject client = new JSONObject();
            client.put("clientName", spec.clientName);
            client.put("clientVersion", spec.clientVersion);
            client.put("hl", "es");
            client.put("gl", "US");
            if (visitorData != null && !visitorData.isEmpty()) {
                client.put("visitorData", visitorData);
            }
            if (!spec.deviceMake.isEmpty()) client.put("deviceMake", spec.deviceMake);
            if (!spec.deviceModel.isEmpty()) client.put("deviceModel", spec.deviceModel);
            if (!spec.osName.isEmpty()) client.put("osName", spec.osName);
            if (!spec.osVersion.isEmpty()) client.put("osVersion", spec.osVersion);
            if (spec.androidSdkVersion > 0) client.put("androidSdkVersion", spec.androidSdkVersion);
            if (spec != ClientSpec.TV_EMBEDDED) {
                client.put("platform", "MOBILE");
            }

            JSONObject context = new JSONObject();
            context.put("client", client);
            if (spec == ClientSpec.TV_EMBEDDED) {
                JSONObject thirdParty = new JSONObject();
                thirdParty.put("embedUrl", "https://www.youtube.com/watch?v=" + videoId);
                context.put("thirdParty", thirdParty);
            }

            JSONObject payload = new JSONObject();
            payload.put("context", context);
            payload.put("videoId", videoId);
            payload.put("contentCheckOk", true);
            payload.put("racyCheckOk", true);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }

            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                return null;
            }

            String jsonText = readStream(conn.getInputStream());
            JSONObject root = new JSONObject(jsonText);

            JSONObject playability = root.optJSONObject("playabilityStatus");
            String status = playability != null ? playability.optString("status", "") : "";
            if (!"OK".equalsIgnoreCase(status) && root.optJSONObject("streamingData") == null) {
                return null;
            }

            JSONObject streamingData = root.optJSONObject("streamingData");
            if (streamingData == null) {
                return null;
            }

            List<CandidateFormat> candidates = new ArrayList<>();
            boolean hasExplicitDefault = false;

            JSONArray adaptiveFormats = streamingData.optJSONArray("adaptiveFormats");
            if (adaptiveFormats != null) {
                for (int i = 0; i < adaptiveFormats.length(); i++) {
                    JSONObject fmt = adaptiveFormats.optJSONObject(i);
                    if (fmt == null) continue;
                    String mimeType = fmt.optString("mimeType", "");
                    if (!mimeType.startsWith("audio/")) continue;

                    String streamUrl = fmt.optString("url", "");
                    if (streamUrl.isEmpty()) continue;

                    String xtags = fmt.optString("xtags", "");
                    if (xtags.contains("acont=descriptive")) continue;

                    JSONObject audioTrack = fmt.optJSONObject("audioTrack");
                    String rawTrackId = audioTrack != null ? audioTrack.optString("id", "").trim() : "";
                    String rawDisplayName = audioTrack != null
                        ? audioTrack.optString("displayName", "").trim()
                        : "";
                    boolean audioIsDefault = audioTrack != null && audioTrack.optBoolean("audioIsDefault", false);
                    if (audioIsDefault) {
                        hasExplicitDefault = true;
                    }

                    String langCode = extractLangCode(rawTrackId, xtags);
                    boolean isOriginal = audioIsDefault
                        || xtags.contains("acont=original")
                        || rawDisplayName.toLowerCase(Locale.ROOT).contains("original");

                    String trackId = !rawTrackId.isEmpty()
                        ? rawTrackId
                        : (!langCode.isEmpty() ? langCode : "original");

                    int bitrate = fmt.optInt("bitrate", 0);
                    boolean isMp4 = mimeType.contains("audio/mp4");
                    long contentLen = 0L;
                    String clStr = fmt.optString("contentLength", "");
                    if (!clStr.isEmpty()) {
                        try {
                            contentLen = Long.parseLong(clStr);
                        } catch (NumberFormatException ignored) {}
                    }

                    candidates.add(
                        new CandidateFormat(
                            streamUrl,
                            mimeType,
                            trackId,
                            langCode,
                            rawDisplayName,
                            isOriginal,
                            bitrate,
                            isMp4,
                            false,
                            contentLen,
                            spec.userAgent
                        )
                    );
                }
            }

            // Respaldo HLS nativo (ej. cliente iOS o directos en vivo sin formatos progresivos directos)
            String hlsManifestUrl = streamingData.optString("hlsManifestUrl", "").trim();
            if (!hlsManifestUrl.isEmpty()) {
                candidates.add(
                    new CandidateFormat(
                        hlsManifestUrl,
                        "application/x-mpegURL",
                        "original",
                        "",
                        "Original (HLS)",
                        true,
                        128000,
                        false,
                        true,
                        0L,
                        spec.userAgent
                    )
                );
            }

            if (candidates.isEmpty()) {
                return null;
            }

            // Si no había audioIsDefault explícito, marcar primera pista como original
            if (!hasExplicitDefault) {
                boolean marked = false;
                for (CandidateFormat c : candidates) {
                    if (c.isOriginal) {
                        marked = true;
                        break;
                    }
                }
                if (!marked) {
                    String firstKey = candidates.get(0).trackId;
                    List<CandidateFormat> updated = new ArrayList<>(candidates.size());
                    for (CandidateFormat c : candidates) {
                        if (c.trackId.equals(firstKey)) {
                            updated.add(
                                new CandidateFormat(
                                    c.url,
                                    c.mimeType,
                                    c.trackId,
                                    c.languageCode,
                                    c.displayName,
                                    true,
                                    c.bitrate,
                                    c.isMp4,
                                    c.isHls,
                                    c.contentLength,
                                    c.userAgent
                                )
                            );
                        } else {
                            updated.add(c);
                        }
                    }
                    candidates = updated;
                }
            }

            return buildEntryFromCandidates(candidates);
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static ExtractionCacheEntry fetchFromPipedFallback(String videoId) {
        for (String host : PIPED_HOSTS) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(host + "/streams/" + videoId);
                conn = (HttpURLConnection) url.openConnection();
                conn.setConnectTimeout(4500);
                conn.setReadTimeout(4500);
                conn.setRequestMethod("GET");
                conn.setRequestProperty("User-Agent", "Mozilla/5.0");
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) {
                    continue;
                }
                String jsonText = readStream(conn.getInputStream());
                JSONObject data = new JSONObject(jsonText);
                JSONArray audioStreams = data.optJSONArray("audioStreams");
                List<CandidateFormat> candidates = new ArrayList<>();

                if (audioStreams != null) {
                    for (int i = 0; i < audioStreams.length(); i++) {
                        JSONObject s = audioStreams.optJSONObject(i);
                        if (s == null) continue;
                        String streamUrl = s.optString("url", "").trim();
                        if (streamUrl.isEmpty()) continue;

                        String mimeType = s.optString("mimeType", "audio/mp4");
                        String trackId = s.optString("audioTrackId", "").trim();
                        String locale = s.optString("audioTrackLocale", "").trim();
                        String name = s.optString("audioTrackName", "").trim();
                        String trackType = s.optString("audioTrackType", "").trim();
                        boolean isOrig = "ORIGINAL".equalsIgnoreCase(trackType) || trackId.isEmpty();
                        int bitrate = s.optInt("bitrate", 0);
                        long cl = s.optLong("contentLength", 0L);

                        candidates.add(
                            new CandidateFormat(
                                streamUrl,
                                mimeType,
                                !trackId.isEmpty() ? trackId : (!locale.isEmpty() ? locale : "original"),
                                locale,
                                name,
                                isOrig,
                                bitrate,
                                mimeType.contains("mp4"),
                                false,
                                cl,
                                "Mozilla/5.0"
                            )
                        );
                    }
                }

                String hls = data.optString("hls", "").trim();
                if (!hls.isEmpty()) {
                    candidates.add(
                        new CandidateFormat(
                            hls,
                            "application/x-mpegURL",
                            "original",
                            "",
                            "Original (HLS)",
                            true,
                            128000,
                            false,
                            true,
                            0L,
                            "Mozilla/5.0"
                        )
                    );
                }

                if (!candidates.isEmpty()) {
                    return buildEntryFromCandidates(candidates);
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    private static ExtractionCacheEntry buildEntryFromCandidates(List<CandidateFormat> candidates) {
        Map<String, TrackInfo> trackMap = new LinkedHashMap<>();
        for (CandidateFormat c : candidates) {
            TrackInfo existing = trackMap.get(c.trackId);
            if (existing == null) {
                String formattedLabel = buildFriendlyLabel(c.languageCode, c.displayName, c.isOriginal);
                boolean spanish = isSpanishTrack(c.languageCode, formattedLabel);
                trackMap.put(
                    c.trackId,
                    new TrackInfo(
                        c.trackId,
                        c.languageCode.isEmpty() ? "und" : c.languageCode,
                        formattedLabel,
                        c.isOriginal,
                        spanish
                    )
                );
            } else if (c.isOriginal && !existing.isOriginal) {
                String formattedLabel = buildFriendlyLabel(c.languageCode, existing.label, true);
                trackMap.put(
                    c.trackId,
                    new TrackInfo(
                        existing.trackId,
                        existing.languageCode,
                        formattedLabel,
                        true,
                        existing.isSpanish
                    )
                );
            }
        }

        List<TrackInfo> trackList = new ArrayList<>(trackMap.values());
        Collections.sort(trackList, new Comparator<TrackInfo>() {
            @Override
            public int compare(TrackInfo a, TrackInfo b) {
                if (a.isOriginal != b.isOriginal) return a.isOriginal ? -1 : 1;
                if (a.isSpanish != b.isSpanish) return a.isSpanish ? -1 : 1;
                return a.label.compareToIgnoreCase(b.label);
            }
        });

        return new ExtractionCacheEntry(trackList, candidates);
    }

    private static String extractLangCode(String rawTrackId, String xtags) {
        if (rawTrackId != null && !rawTrackId.isEmpty()) {
            int dot = rawTrackId.indexOf('.');
            String prefix = dot > 0 ? rawTrackId.substring(0, dot) : rawTrackId;
            if (!prefix.isEmpty()) return prefix;
        }
        if (xtags != null && !xtags.isEmpty()) {
            for (String part : xtags.split(":")) {
                if (part.startsWith("lang=")) {
                    return part.substring(5).trim();
                }
            }
        }
        return "";
    }

    private static boolean isSpanishTrack(String langCode, String label) {
        String code = langCode != null ? langCode.trim().toLowerCase(Locale.ROOT) : "";
        if (code.equals("es") || code.startsWith("es-") || code.startsWith("es_")) {
            return true;
        }
        String text = label != null ? label.toLowerCase(Locale.ROOT) : "";
        return text.contains("español") || text.contains("spanish");
    }

    private static String buildFriendlyLabel(String langCode, String rawDisplayName, boolean isOriginal) {
        String label = rawDisplayName != null ? rawDisplayName.trim() : "";
        if (label.isEmpty() && langCode != null && !langCode.isEmpty() && !"und".equals(langCode)) {
            try {
                Locale loc = Locale.forLanguageTag(langCode);
                String localized = loc.getDisplayName(new Locale("es"));
                if (localized != null && !localized.isEmpty()) {
                    label = localized.substring(0, 1).toUpperCase(new Locale("es")) + localized.substring(1);
                }
            } catch (Exception ignored) {}
        }
        if (label.isEmpty()) {
            label = "Original";
        }
        // Normalizar nombres comunes si vienen en inglés
        String lower = label.toLowerCase(Locale.ROOT);
        if (lower.equals("spanish")) label = "Español";
        else if (lower.equals("spanish (latin america)")) label = "Español (Latinoamérica)";
        else if (lower.equals("english")) label = "Inglés";
        else if (lower.equals("portuguese")) label = "Portugués";
        else if (lower.equals("portuguese (brazil)")) label = "Portugués (Brasil)";
        else if (lower.equals("french")) label = "Francés";
        else if (lower.equals("italian")) label = "Italiano";
        else if (lower.equals("german")) label = "Alemán";

        if (isOriginal && !label.toLowerCase(Locale.ROOT).contains("original")) {
            label = label.equals("Original") ? "Original" : label + " (Original)";
        }
        return label;
    }

    private static String readStream(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }
}
