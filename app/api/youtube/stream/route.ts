import { NextRequest, NextResponse } from 'next/server';
import {
  configureYoutubei,
  Innertube,
  ClientType,
  loadStoredOAuthTokens,
  saveStoredOAuthTokens,
  clearStoredOAuthTokens,
} from '@/lib/youtubei';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface CachedStreamEntry {
  url: string;
  contentType: string;
  contentLength?: number;
  source: string;
  expiresAt: number;
}

const STREAM_CACHE = new Map<string, CachedStreamEntry>();
const STREAM_CACHE_TTL_MS = 12 * 60 * 1000;

const PIPED_FALLBACK_HOSTS = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
  'https://pipedapi.adminforge.de',
];

const INVIDIOUS_FALLBACK_HOSTS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
];

async function verifyRangePlayable(
  url: string
): Promise<{ ok: boolean; contentType?: string; totalLength?: number }> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: 'bytes=0-1023',
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok && res.status !== 206) return { ok: false };
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
      return { ok: false };
    }
    const contentRange = res.headers.get('content-range') || '';
    const match = contentRange.match(/\/(\d+)$/);
    const totalLength = match
      ? Number(match[1])
      : Number(res.headers.get('content-length') || 0) || undefined;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return { ok: false };
    return {
      ok: true,
      contentType: ct.split(';')[0] || 'video/mp4',
      totalLength,
    };
  } catch {
    return { ok: false };
  }
}

async function resolveVideoStream(videoId: string): Promise<CachedStreamEntry | null> {
  const existing = STREAM_CACHE.get(videoId);
  if (existing && existing.expiresAt > Date.now()) {
    return existing;
  }

  configureYoutubei();

  // 1. OAuth TV session if configured
  const storedOAuth = await loadStoredOAuthTokens();
  if (storedOAuth) {
    try {
      const ytAuth = await Innertube.create({
        client_type: ClientType.TV,
        generate_session_locally: true,
      });
      ytAuth.session.on('update-credentials', ({ credentials }) => {
        if (credentials) void saveStoredOAuthTokens(credentials);
      });
      await ytAuth.session.signIn(storedOAuth);
      const info = await ytAuth.getBasicInfo(videoId);
      const muxed = (info.streaming_data?.formats || [])
        .filter((f) => f.has_video && f.has_audio)
        .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

      for (const fmt of muxed.slice(0, 2)) {
        const url = await fmt.decipher(ytAuth.session.player);
        if (!url) continue;
        const check = await verifyRangePlayable(url);
        if (check.ok) {
          const entry: CachedStreamEntry = {
            url,
            contentType: check.contentType || 'video/mp4',
            contentLength:
              check.totalLength || (fmt.content_length ? Number(fmt.content_length) : undefined),
            source: 'YouTube OAuth',
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
          };
          STREAM_CACHE.set(videoId, entry);
          return entry;
        }
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || '';
      if (/invalid_grant|revoked|unauthorized|401/i.test(msg)) {
        await clearStoredOAuthTokens();
      }
    }
  }

  // 2. ANDROID client (returns muxed MP4 with video + audio directly)
  try {
    const ytAndroid = await Innertube.create({
      client_type: ClientType.ANDROID,
      generate_session_locally: true,
    });
    const info = await ytAndroid.getBasicInfo(videoId);
    const muxed = (info.streaming_data?.formats || [])
      .filter((f) => f.has_video && f.has_audio)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

    for (const fmt of muxed.slice(0, 2)) {
      const url = await fmt.decipher(ytAndroid.session.player);
      if (!url) continue;
      const check = await verifyRangePlayable(url);
      if (check.ok) {
        const entry: CachedStreamEntry = {
          url,
          contentType: check.contentType || 'video/mp4',
          contentLength:
            check.totalLength || (fmt.content_length ? Number(fmt.content_length) : undefined),
          source: 'YouTube ANDROID',
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        };
        STREAM_CACHE.set(videoId, entry);
        return entry;
      }
    }
  } catch {
    // Fallback to next strategy
  }

  // 3. Piped public streams (muxed mp4 preferred, then audio fallback)
  for (const host of PIPED_FALLBACK_HOSTS) {
    try {
      const res = await fetch(`${host}/streams/${videoId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const videoStreams = (Array.isArray(data?.videoStreams) ? data.videoStreams : [])
        .filter((s: { videoOnly?: boolean; mimeType?: string; url?: string }) => !s.videoOnly && s.url)
        .sort((a: { bitrate?: number }, b: { bitrate?: number }) => (b.bitrate || 0) - (a.bitrate || 0));

      for (const s of videoStreams.slice(0, 2)) {
        const check = await verifyRangePlayable(s.url);
        if (check.ok) {
          const entry: CachedStreamEntry = {
            url: s.url,
            contentType: check.contentType || 'video/mp4',
            contentLength: check.totalLength,
            source: `Piped (${new URL(host).hostname})`,
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
          };
          STREAM_CACHE.set(videoId, entry);
          return entry;
        }
      }
    } catch {
      // continue
    }
  }

  // 4. Invidious public streams
  for (const host of INVIDIOUS_FALLBACK_HOSTS) {
    try {
      const res = await fetch(`${host}/api/v1/videos/${videoId}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const formatStreams = (Array.isArray(data?.formatStreams) ? data.formatStreams : [])
        .filter((f: { url?: string }) => Boolean(f.url))
        .sort((a: { bitrate?: string }, b: { bitrate?: string }) => Number(b.bitrate || 0) - Number(a.bitrate || 0));

      for (const f of formatStreams.slice(0, 2)) {
        const check = await verifyRangePlayable(f.url);
        if (check.ok) {
          const entry: CachedStreamEntry = {
            url: f.url,
            contentType: check.contentType || 'video/mp4',
            contentLength: check.totalLength,
            source: `Invidious (${new URL(host).hostname})`,
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
          };
          STREAM_CACHE.set(videoId, entry);
          return entry;
        }
      }
    } catch {
      // continue
    }
  }

  // 5. Fallback audio-only (iOS) so background screen-off audio still works even if muxed MP4 wasn't exposed
  try {
    const ytIos = await Innertube.create({
      client_type: ClientType.IOS,
      generate_session_locally: true,
    });
    const info = await ytIos.getBasicInfo(videoId);
    const audioOnly = (info.streaming_data?.adaptive_formats || [])
      .filter((f) => f.has_audio && !f.has_video)
      .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));

    for (const fmt of audioOnly.slice(0, 2)) {
      const url = await fmt.decipher(ytIos.session.player);
      if (!url) continue;
      const check = await verifyRangePlayable(url);
      if (check.ok) {
        const entry: CachedStreamEntry = {
          url,
          contentType: check.contentType || 'audio/mp4',
          contentLength:
            check.totalLength || (fmt.content_length ? Number(fmt.content_length) : undefined),
          source: 'YouTube IOS Audio',
          expiresAt: Date.now() + STREAM_CACHE_TTL_MS,
        };
        STREAM_CACHE.set(videoId, entry);
        return entry;
      }
    }
  } catch {
    // ignore
  }

  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId') || '';
  const mode = searchParams.get('mode');

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json({ error: 'ID de video inválido.' }, { status: 400 });
  }

  const resolved = await resolveVideoStream(videoId);
  if (!resolved) {
    return NextResponse.json(
      { error: 'No se pudo obtener el flujo directo para reproducción en segundo plano.' },
      { status: 502 }
    );
  }

  if (mode === 'check') {
    return NextResponse.json({
      available: true,
      contentType: resolved.contentType,
      source: resolved.source,
    });
  }

  const rangeHeader = req.headers.get('range');
  const upstreamHeaders: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  };
  if (rangeHeader) {
    upstreamHeaders['Range'] = rangeHeader;
  }

  let upstreamRes = await fetch(resolved.url, {
    headers: upstreamHeaders,
    signal: AbortSignal.timeout(25000),
  });

  // If cached URL expired upstream, purge cache and retry once
  if (upstreamRes.status === 403 || upstreamRes.status === 410) {
    STREAM_CACHE.delete(videoId);
    const fresh = await resolveVideoStream(videoId);
    if (!fresh) {
      return NextResponse.json({ error: 'Flujo expirado.' }, { status: 502 });
    }
    upstreamRes = await fetch(fresh.url, {
      headers: upstreamHeaders,
      signal: AbortSignal.timeout(25000),
    });
  }

  if ((!upstreamRes.ok && upstreamRes.status !== 206) || !upstreamRes.body) {
    return NextResponse.json(
      { error: `Error de streaming (${upstreamRes.status})` },
      { status: 502 }
    );
  }

  const responseHeaders = new Headers();
  responseHeaders.set(
    'Content-Type',
    upstreamRes.headers.get('content-type') || resolved.contentType || 'video/mp4'
  );
  responseHeaders.set('Accept-Ranges', 'bytes');
  responseHeaders.set('Cache-Control', 'no-store');

  const contentLength = upstreamRes.headers.get('content-length');
  if (contentLength) responseHeaders.set('Content-Length', contentLength);

  const contentRange = upstreamRes.headers.get('content-range');
  if (contentRange) responseHeaders.set('Content-Range', contentRange);

  return new NextResponse(upstreamRes.body, {
    status: upstreamRes.status,
    headers: responseHeaders,
  });
}
