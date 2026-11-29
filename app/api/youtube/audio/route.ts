import { NextRequest, NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { resolveAudioSource, AudioFormat } from '@/lib/youtube-audio-source';

export const maxDuration = 120;

const execFileAsync = promisify(execFile);

function sanitizeFilename(name: string, fallback: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

function parseTimeToSeconds(timeStr?: string): number | null {
  if (!timeStr || !timeStr.trim()) return null;
  const parts = timeStr.trim().split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

function normalizeBitrate(bitrate?: string): '320k' | '256k' | '128k' {
  if (bitrate === '256k' || bitrate === '256') return '256k';
  if (bitrate === '128k' || bitrate === '128') return '128k';
  return '320k';
}

function normalizeFormat(format?: string): AudioFormat {
  if (format === 'm4a') return 'm4a';
  if (format === 'wav') return 'wav';
  return 'mp3';
}

async function processAudioDownload(params: {
  videoId: string;
  format: AudioFormat;
  bitrate: '320k' | '256k' | '128k';
  title: string;
  artist: string;
  start?: string;
  end?: string;
  cookies?: string;
  cobaltUrl?: string;
  cobaltApiKey?: string;
  mode?: string | null;
}) {
  const { videoId, format, bitrate, title, artist, start, end, mode } = params;
  const safeFilename = sanitizeFilename(title, `audio-${videoId}`);

  const resolved = await resolveAudioSource({
    videoId,
    format,
    bitrate,
    cookies: params.cookies,
    cobaltUrl: params.cobaltUrl,
    cobaltApiKey: params.cobaltApiKey,
  });

  if (!resolved.source) {
    const status = resolved.botBlocked ? 422 : 502;
    return NextResponse.json(
      {
        error: resolved.botBlocked
          ? 'YouTube solicitó verificación anti-bots en la IP del servidor ("Sign in to confirm you\'re not a bot").'
          : 'No se pudo obtener el flujo de audio desde YouTube ni desde servidores espejo en este momento.',
        detail: resolved.reason || undefined,
        botBlocked: resolved.botBlocked,
        videoId,
      },
      { status }
    );
  }

  if (mode === 'info') {
    return NextResponse.json({
      success: true,
      videoId,
      source: resolved.source.sourceLabel,
      format,
      bitrate,
    });
  }

  const uid = `${videoId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpDir = os.tmpdir();
  const inputPath = path.join(tmpDir, `yt-in-${uid}.${resolved.source.inputExt}`);
  const outputPath = path.join(tmpDir, `yt-out-${uid}.${format}`);

  const cleanupTemp = async () => {
    await fs.promises.unlink(inputPath).catch(() => {});
    await fs.promises.unlink(outputPath).catch(() => {});
  };

  const downloadUrlToFile = async (
    url: string,
    destPath: string,
    headers?: Record<string, string>,
    knownLength?: number
  ) => {
    const baseHeaders: Record<string, string> = {
      'User-Agent':
        headers?.['User-Agent'] ||
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      ...headers,
    };

    const CHUNK_SIZE = 1024 * 1024; // 1 MB por bloque para evitar throttling/hangs en googlevideo.com
    const firstRes = await fetch(url, {
      headers: {
        ...baseHeaders,
        Range: `bytes=0-${CHUNK_SIZE - 1}`,
      },
      signal: AbortSignal.timeout(20000),
    });

    if (firstRes.status === 200 && firstRes.body) {
      const nodeReadable = Readable.fromWeb(
        firstRes.body as unknown as import('node:stream/web').ReadableStream
      );
      await pipeline(nodeReadable, fs.createWriteStream(destPath));
      return;
    }

    if (!firstRes.ok && firstRes.status !== 206) {
      throw new Error(`El servidor de medios devolvió HTTP ${firstRes.status}`);
    }

    const firstBuf = Buffer.from(await firstRes.arrayBuffer());
    await fs.promises.writeFile(destPath, firstBuf);

    const contentRange = firstRes.headers.get('content-range') || '';
    const matchTotal = contentRange.match(/\/(\d+)$/);
    const totalSize = matchTotal ? Number(matchTotal[1]) : knownLength;

    if (firstRes.status !== 206 || (totalSize && firstBuf.length >= totalSize)) {
      return;
    }

    const fh = await fs.promises.open(destPath, 'a');
    try {
      let offset = firstBuf.length;
      while (!totalSize || offset < totalSize) {
        const endByte = totalSize
          ? Math.min(offset + CHUNK_SIZE - 1, totalSize - 1)
          : offset + CHUNK_SIZE - 1;

        const chunkRes = await fetch(url, {
          headers: {
            ...baseHeaders,
            Range: `bytes=${offset}-${endByte}`,
          },
          signal: AbortSignal.timeout(20000),
        });

        if (chunkRes.status === 416) break;
        if (!chunkRes.ok && chunkRes.status !== 206) {
          throw new Error(`Error descargando fragmento de audio (HTTP ${chunkRes.status})`);
        }

        const chunkBuf = Buffer.from(await chunkRes.arrayBuffer());
        if (chunkBuf.length === 0) break;

        await fh.write(chunkBuf);
        offset += chunkBuf.length;

        if (!totalSize && chunkBuf.length < CHUNK_SIZE) break;
      }
    } finally {
      await fh.close();
    }
  };

  try {
    // Descargar el stream fuente al archivo temporal usando bloques HTTP Range (evita bloqueos de CDN)
    await downloadUrlToFile(
      resolved.source.url,
      inputPath,
      resolved.source.headers,
      resolved.source.contentLength
    );

    const startSec = parseTimeToSeconds(start);
    const endSec = parseTimeToSeconds(end);
    const hasTrim =
      (startSec !== null && startSec > 0) ||
      (endSec !== null && endSec > (startSec ?? 0));

    let finalPath = outputPath;

    if (resolved.source.alreadyEncoded && !hasTrim && resolved.source.inputExt === format) {
      finalPath = inputPath;
    } else {
      const ffmpegArgs: string[] = ['-y', '-i', inputPath];

      if (startSec !== null && startSec > 0) {
        ffmpegArgs.push('-ss', String(startSec));
      }
      if (endSec !== null && endSec > (startSec ?? 0)) {
        ffmpegArgs.push('-to', String(endSec));
      }

      ffmpegArgs.push('-vn');

      if (format === 'mp3') {
        ffmpegArgs.push('-c:a', 'libmp3lame', '-b:a', bitrate, '-id3v2_version', '3');
      } else if (format === 'm4a') {
        if (resolved.source.inputExt === 'm4a' && !hasTrim) {
          ffmpegArgs.push('-c:a', 'copy', '-movflags', '+faststart');
        } else {
          ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart');
        }
      } else {
        ffmpegArgs.push('-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2');
      }

      ffmpegArgs.push(
        '-metadata',
        `title=${title.slice(0, 120)}`,
        '-metadata',
        `artist=${artist.slice(0, 120)}`,
        '-metadata',
        'album=YouTube Content Toolkit',
        outputPath
      );

      await execFileAsync('ffmpeg', ffmpegArgs, { timeout: 90000 });
    }

    const stat = await fs.promises.stat(finalPath);
    if (stat.size <= 0) {
      throw new Error('El archivo de audio generado resultó vacío.');
    }

    const contentType =
      format === 'm4a' ? 'audio/mp4' : format === 'wav' ? 'audio/wav' : 'audio/mpeg';

    const readStream = fs.createReadStream(finalPath);
    readStream.once('close', () => {
      void cleanupTemp();
    });
    readStream.once('error', () => {
      void cleanupTemp();
    });

    const webStream = Readable.toWeb(readStream) as unknown as ReadableStream;
    return new NextResponse(webStream, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `attachment; filename="${encodeURIComponent(safeFilename)}.${format}"`,
        'Content-Length': String(stat.size),
        'X-Audio-Source': resolved.source.sourceLabel,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    await cleanupTemp();
    const errorObj = err as Error;
    return NextResponse.json(
      {
        error: `Error al procesar/convertir el audio: ${errorObj.message}`,
        videoId,
      },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId') || '';

  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json({ error: 'ID de video de YouTube inválido.' }, { status: 400 });
  }

  return processAudioDownload({
    videoId,
    format: normalizeFormat(searchParams.get('format') || undefined),
    bitrate: normalizeBitrate(searchParams.get('bitrate') || undefined),
    title: searchParams.get('title') || `audio-${videoId}`,
    artist: searchParams.get('artist') || 'YouTube',
    start: searchParams.get('start') || undefined,
    end: searchParams.get('end') || undefined,
    mode: searchParams.get('mode'),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const videoId = String(body?.videoId || '');

    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return NextResponse.json({ error: 'ID de video de YouTube inválido.' }, { status: 400 });
    }

    return processAudioDownload({
      videoId,
      format: normalizeFormat(body?.format),
      bitrate: normalizeBitrate(body?.bitrate),
      title: String(body?.title || `audio-${videoId}`),
      artist: String(body?.artist || 'YouTube'),
      start: body?.start ? String(body.start) : undefined,
      end: body?.end ? String(body.end) : undefined,
      cookies: body?.cookies ? String(body.cookies) : undefined,
      cobaltUrl: body?.cobaltUrl ? String(body.cobaltUrl) : undefined,
      cobaltApiKey: body?.cobaltApiKey ? String(body.cobaltApiKey) : undefined,
      mode: body?.mode ? String(body.mode) : undefined,
    });
  } catch (err: unknown) {
    const errorObj = err as Error;
    return NextResponse.json(
      { error: `Solicitud inválida: ${errorObj.message}` },
      { status: 400 }
    );
  }
}
