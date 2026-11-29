import { NextRequest, NextResponse } from 'next/server';
import { invalidateCachedAudioSource, resolveAudioSource } from '@/lib/youtube-audio-source';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function fetchUpstreamAudioStream(params: {
  videoId: string;
  rangeHeader: string | null;
  method: 'GET' | 'HEAD';
  bypassCache?: boolean;
}) {
  const resolved = await resolveAudioSource({
    videoId: params.videoId,
    format: 'm4a',
    bitrate: '128k',
    bypassCache: params.bypassCache,
  });

  if (!resolved.source) {
    return {
      ok: false as const,
      status: resolved.botBlocked ? 422 : 502,
      error: resolved.reason || 'No se pudo obtener el flujo de audio.',
    };
  }

  const upstreamHeaders: Record<string, string> = {
    'User-Agent': resolved.source.headers?.['User-Agent'] || DEFAULT_UA,
    ...resolved.source.headers,
  };
  if (params.rangeHeader) {
    upstreamHeaders['Range'] = params.rangeHeader;
  }

  const upstreamRes = await fetch(resolved.source.url, {
    method: params.method,
    headers: upstreamHeaders,
    signal: AbortSignal.timeout(25000),
  });

  return {
    ok: true as const,
    resolved: resolved.source,
    upstreamRes,
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId') || '';
  const isPrepareOnly = searchParams.get('prepare') === '1';

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json({ error: 'ID de video inválido.' }, { status: 400 });
  }

  if (isPrepareOnly) {
    const resolved = await resolveAudioSource({
      videoId,
      format: 'm4a',
      bitrate: '128k',
    });
    return NextResponse.json(
      {
        ready: Boolean(resolved.source),
        source: resolved.source?.sourceLabel || null,
        mimeType: resolved.source?.mimeType || null,
        contentLength: resolved.source?.contentLength || null,
        botBlocked: Boolean(resolved.botBlocked),
        reason: resolved.reason || null,
      },
      { status: 200 }
    );
  }

  const rangeHeader = req.headers.get('range');

  try {
    let attempt = await fetchUpstreamAudioStream({
      videoId,
      rangeHeader,
      method: 'GET',
    });

    // Si la URL en caché expiró (403/404/410), invalidar y re-resolver una vez
    if (
      attempt.ok &&
      !attempt.upstreamRes.ok &&
      attempt.upstreamRes.status !== 206 &&
      [403, 404, 410].includes(attempt.upstreamRes.status)
    ) {
      invalidateCachedAudioSource(videoId);
      attempt = await fetchUpstreamAudioStream({
        videoId,
        rangeHeader,
        method: 'GET',
        bypassCache: true,
      });
    }

    if (!attempt.ok) {
      return NextResponse.json({ error: attempt.error }, { status: attempt.status });
    }

    const { upstreamRes, resolved } = attempt;
    if (!upstreamRes.ok && upstreamRes.status !== 206) {
      return NextResponse.json(
        { error: `Upstream audio devolvió HTTP ${upstreamRes.status}` },
        { status: upstreamRes.status }
      );
    }

    const responseHeaders = new Headers();
    const contentType =
      upstreamRes.headers.get('content-type') || resolved.mimeType || 'audio/mp4';
    responseHeaders.set('Content-Type', contentType);
    responseHeaders.set('Accept-Ranges', 'bytes');
    responseHeaders.set('Cache-Control', 'private, no-store');
    responseHeaders.set('X-Audio-Source', resolved.sourceLabel);

    const contentLength = upstreamRes.headers.get('content-length');
    if (contentLength) {
      responseHeaders.set('Content-Length', contentLength);
    } else if (!rangeHeader && resolved.contentLength) {
      responseHeaders.set('Content-Length', String(resolved.contentLength));
    }

    const contentRange = upstreamRes.headers.get('content-range');
    if (contentRange) {
      responseHeaders.set('Content-Range', contentRange);
    }

    return new NextResponse(upstreamRes.body, {
      status: upstreamRes.status === 206 ? 206 : 200,
      headers: responseHeaders,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error)?.message || 'Error transmitiendo audio en segundo plano.' },
      { status: 500 }
    );
  }
}

export async function HEAD(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId') || '';
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return new NextResponse(null, { status: 400 });
  }

  try {
    const resolved = await resolveAudioSource({
      videoId,
      format: 'm4a',
      bitrate: '128k',
    });
    if (!resolved.source) {
      return new NextResponse(null, { status: 404 });
    }

    const headers = new Headers();
    headers.set('Content-Type', resolved.source.mimeType || 'audio/mp4');
    headers.set('Accept-Ranges', 'bytes');
    headers.set('Cache-Control', 'private, no-store');
    if (resolved.source.contentLength) {
      headers.set('Content-Length', String(resolved.source.contentLength));
    }
    return new NextResponse(null, { status: 200, headers });
  } catch {
    return new NextResponse(null, { status: 500 });
  }
}
