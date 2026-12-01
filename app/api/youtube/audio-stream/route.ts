import { NextRequest, NextResponse } from 'next/server';
import {
  invalidateCachedAudioSource,
  resolveAudioSource,
} from '@/lib/youtube-audio-source';

export const maxDuration = 30;
export const dynamic = 'force-dynamic';

const MAX_CHUNK_BYTES = 768 * 1024; // 768 KB por respuesta (compatible con Vercel Hobby 4.5 MB)

function parseRangeHeader(
  rangeHeader: string | null
): { start: number; end?: number } | null {
  if (!rangeHeader) return null;
  const match = rangeHeader.trim().match(/^bytes=(\d+)-(\d*)$/i);
  if (!match) return null;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : undefined;
  if (!Number.isFinite(start) || start < 0) return null;
  if (end !== undefined && (!Number.isFinite(end) || end < start)) return null;
  return { start, end };
}

function buildCorsHeaders(extra?: Record<string, string>): Headers {
  const headers = new Headers({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, Content-Type',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges, Content-Type',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      headers.set(k, v);
    }
  }
  return headers;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders() });
}

async function handleAudioStream(req: NextRequest, isHead: boolean) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId')?.trim();
  const trackId = searchParams.get('trackId')?.trim() || undefined;

  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'videoId inválido o faltante' },
      { status: 400, headers: buildCorsHeaders() }
    );
  }

  let resolved = await resolveAudioSource({
    videoId,
    format: 'm4a',
    bitrate: '128k',
    trackId,
  });

  if (!resolved.source) {
    return NextResponse.json(
      {
        error:
          resolved.reason ||
          'No se pudo obtener el flujo de audio de este video.',
        botBlocked: resolved.botBlocked,
      },
      { status: resolved.botBlocked ? 422 : 502, headers: buildCorsHeaders() }
    );
  }

  const parsedRange = parseRangeHeader(req.headers.get('range'));
  const startByte = parsedRange?.start ?? 0;
  const requestedEnd =
    parsedRange?.end !== undefined
      ? Math.min(parsedRange.end, startByte + MAX_CHUNK_BYTES - 1)
      : startByte + MAX_CHUNK_BYTES - 1;

  const fetchUpstream = async (
    url: string,
    extraHeaders?: Record<string, string>
  ) => {
    const reqHeaders: Record<string, string> = {
      'User-Agent':
        extraHeaders?.['User-Agent'] ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      ...extraHeaders,
      Range: `bytes=${startByte}-${requestedEnd}`,
    };

    return fetch(url, {
      method: isHead ? 'HEAD' : 'GET',
      headers: reqHeaders,
      signal: AbortSignal.timeout(15000),
    });
  };

  let activeSource = resolved.source;

  let upstreamRes = await fetchUpstream(
    activeSource.url,
    activeSource.headers
  );

  // Si la URL firmada de YouTube caducó o fue rechazada, invalidar caché y re-resolver una vez
  if (upstreamRes.status === 403 || upstreamRes.status === 410) {
    invalidateCachedAudioSource(videoId);
    const refreshed = await resolveAudioSource({
      videoId,
      format: 'm4a',
      bitrate: '128k',
      trackId,
      bypassCache: true,
    });
    if (!refreshed.source) {
      return NextResponse.json(
        { error: refreshed.reason || 'No se pudo refrescar el flujo de audio.' },
        { status: 502, headers: buildCorsHeaders() }
      );
    }
    activeSource = refreshed.source;
    upstreamRes = await fetchUpstream(activeSource.url, activeSource.headers);
  }

  if (!upstreamRes.ok && upstreamRes.status !== 206) {
    return NextResponse.json(
      { error: `Error upstream al transmitir audio (${upstreamRes.status})` },
      { status: 502, headers: buildCorsHeaders() }
    );
  }

  const contentType =
    upstreamRes.headers.get('content-type') ||
    activeSource.mimeType ||
    'audio/mp4';
  const upstreamContentRange = upstreamRes.headers.get('content-range');
  const upstreamContentLength = upstreamRes.headers.get('content-length');

  const headers = buildCorsHeaders({
    'Content-Type': contentType,
  });

  if (upstreamContentRange) {
    headers.set('Content-Range', upstreamContentRange);
  } else if (activeSource.contentLength && upstreamRes.status === 206) {
    const end = Math.min(requestedEnd, activeSource.contentLength - 1);
    headers.set(
      'Content-Range',
      `bytes ${startByte}-${end}/${activeSource.contentLength}`
    );
  }

  if (upstreamContentLength) {
    headers.set('Content-Length', upstreamContentLength);
  } else if (isHead && activeSource.contentLength) {
    headers.set('Content-Length', String(activeSource.contentLength));
  }

  if (isHead) {
    return new NextResponse(null, {
      status: parsedRange ? 206 : 200,
      headers,
    });
  }

  const rawBytes = await upstreamRes.arrayBuffer();
  let outBytes = rawBytes;
  if (
    upstreamRes.status === 200 &&
    !upstreamContentRange &&
    rawBytes.byteLength > MAX_CHUNK_BYTES
  ) {
    const endIdx = Math.min(rawBytes.byteLength, requestedEnd + 1);
    outBytes = rawBytes.slice(startByte, endIdx);
    headers.set(
      'Content-Range',
      `bytes ${startByte}-${Math.max(startByte, endIdx - 1)}/${rawBytes.byteLength}`
    );
    headers.set('Content-Length', String(outBytes.byteLength));
  } else if (!headers.get('Content-Length')) {
    headers.set('Content-Length', String(outBytes.byteLength));
  }

  const responseStatus =
    upstreamRes.status === 206 ||
    Boolean(headers.get('Content-Range')) ||
    Boolean(parsedRange)
      ? 206
      : 200;

  return new NextResponse(outBytes, {
    status: responseStatus,
    headers,
  });
}

export async function GET(req: NextRequest) {
  return handleAudioStream(req, false);
}

export async function HEAD(req: NextRequest) {
  return handleAudioStream(req, true);
}
