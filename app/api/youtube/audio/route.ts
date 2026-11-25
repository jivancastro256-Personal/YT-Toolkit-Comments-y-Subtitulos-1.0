import { NextRequest, NextResponse } from 'next/server';
import {
  Innertube,
  ClientType,
  loadStoredOAuthTokens,
  saveStoredOAuthTokens,
  clearStoredOAuthTokens,
} from '@/lib/youtubei';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const maxDuration = 120;

const execFileAsync = promisify(execFile);

type AudioFormat = 'mp3' | 'm4a' | 'wav';

interface ResolvedAudioSource {
  url: string;
  headers?: Record<string, string>;
  sourceLabel: string;
  inputExt: string;
  alreadyEncoded?: boolean;
  contentLength?: number;
}

const STATIC_PIPED_HOSTS = [
  'https://pipedapi.kavin.rocks',
  'https://api.piped.private.coffee',
  'https://pipedapi.ducks.party',
  'https://pipedapi.adminforge.de',
  'https://pipedapi.leptons.xyz',
  'https://pipedapi.owo.si',
];

const STATIC_INVIDIOUS_HOSTS = [
  'https://inv.nadeko.net',
  'https://yt.chocolatemoo53.com',
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
];

function sanitizeFilename(name: string, fallback: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100);
  return cleaned || fallback;
}

/**
 * Convierte cookies en formato Netscape (cookies.txt) o cadena Cookie estándar
 * en un header Cookie válido para YouTube.
 */
function normalizeCookieHeader(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();

  // Detectar si es formato Netscape cookies.txt (múltiples líneas con tabuladores)
  if (trimmed.includes('\n') || trimmed.includes('\t')) {
    const pairs: string[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      const cleanLine = line.trim();
      if (!cleanLine || cleanLine.startsWith('#')) continue;
      const parts = cleanLine.split('\t');
      if (parts.length >= 7) {
        const domain = parts[0].toLowerCase();
        const name = parts[5]?.trim();
        const value = parts[6]?.trim();
        if (name && value !== undefined && (domain.includes('youtube.com') || domain.includes('google.com'))) {
          pairs.push(`${name}=${value}`);
        }
      } else if (cleanLine.includes('=') && !cleanLine.includes('\t')) {
        pairs.push(cleanLine.replace(/^Cookie:\s*/i, ''));
      }
    }
    if (pairs.length > 0) {
      return pairs.join('; ');
    }
  }

  return trimmed.replace(/^Cookie:\s*/i, '').trim() || undefined;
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

async function verifyAudioStreamUrl(
  url: string,
  headers?: Record<string, string>
): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Range: 'bytes=0-2047',
        'User-Agent':
          headers?.['User-Agent'] ||
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        ...headers,
      },
      signal: AbortSignal.timeout(7000),
    });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok && res.status !== 206) return false;
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
      return false;
    }
    const buf = await res.arrayBuffer();
    return buf.byteLength > 0;
  } catch {
    return false;
  }
}

async function tryCobaltStrategy(
  videoId: string,
  format: AudioFormat,
  bitrate: '320k' | '256k' | '128k',
  cobaltUrl?: string,
  cobaltApiKey?: string
): Promise<ResolvedAudioSource | null> {
  const endpoint = (cobaltUrl || process.env.COBALT_API_URL || '').trim();
  if (!endpoint) return null;

  try {
    const normalizedEndpoint = endpoint.replace(/\/$/, '') + '/';
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    };
    const apiKey = (cobaltApiKey || process.env.COBALT_API_KEY || '').trim();
    if (apiKey) {
      headers['Authorization'] = `Api-Key ${apiKey}`;
    }

    const res = await fetch(normalizedEndpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        url: `https://www.youtube.com/watch?v=${videoId}`,
        downloadMode: 'audio',
        audioFormat: format === 'wav' ? 'wav' : format === 'm4a' ? 'best' : 'mp3',
        audioBitrate: bitrate.replace('k', ''),
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return null;
    const data = await res.json();
    if ((data?.status === 'tunnel' || data?.status === 'redirect') && typeof data?.url === 'string') {
      return {
        url: data.url,
        sourceLabel: 'Cobalt API',
        inputExt: format,
        alreadyEncoded: format === 'mp3' || format === 'wav',
      };
    }
  } catch {
    // Continuar con siguientes estrategias
  }
  return null;
}

async function tryInnertubeStrategy(
  videoId: string,
  cookieHeader?: string
): Promise<{ source: ResolvedAudioSource | null; botBlocked: boolean; reason?: string }> {
  let botBlocked = false;
  let lastReason = '';

  // 0. Si hay sesión YouTube TV OAuth vinculada en el servidor, usarla primero
  const storedOAuth = await loadStoredOAuthTokens();
  if (storedOAuth) {
    try {
      const ytAuth = await Innertube.create({
        client_type: ClientType.TV,
        generate_session_locally: true,
      });

      ytAuth.session.on('update-credentials', ({ credentials }) => {
        if (credentials) {
          void saveStoredOAuthTokens(credentials);
        }
      });

      await ytAuth.session.signIn(storedOAuth);
      const info = await ytAuth.getBasicInfo(videoId);
      const adaptiveFormats = info.streaming_data?.adaptive_formats || [];
      const audioOnly = adaptiveFormats
        .filter((f) => f.has_audio && !f.has_video)
        .sort((a, b) => {
          const aIsMp4 = (a.mime_type || '').includes('audio/mp4') ? 1 : 0;
          const bIsMp4 = (b.mime_type || '').includes('audio/mp4') ? 1 : 0;
          if (aIsMp4 !== bIsMp4) return bIsMp4 - aIsMp4;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });

      for (const fmt of audioOnly.slice(0, 3)) {
        const streamUrl = await fmt.decipher(ytAuth.session.player);
        if (!streamUrl) continue;
        const ok = await verifyAudioStreamUrl(streamUrl);
        if (ok) {
          const isWebm = (fmt.mime_type || '').includes('webm');
          return {
            source: {
              url: streamUrl,
              sourceLabel: 'YouTube (Cuenta vinculada)',
              inputExt: isWebm ? 'webm' : 'm4a',
              contentLength: fmt.content_length ? Number(fmt.content_length) : undefined,
            },
            botBlocked: false,
          };
        }
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || '';
      if (/invalid_grant|revoked|unauthorized|401/i.test(msg)) {
        await clearStoredOAuthTokens();
      }
    }
  }

  const clients: ClientType[] = [
    ClientType.IOS,
    ClientType.ANDROID,
    ClientType.TV,
    ClientType.MWEB,
    ClientType.WEB,
  ];

  for (const clientType of clients) {
    try {
      const yt = await Innertube.create({
        client_type: clientType,
        cookie: cookieHeader,
        generate_session_locally: !cookieHeader,
      });

      const info = await yt.getBasicInfo(videoId);
      const status = info.playability_status?.status;
      const reason = info.playability_status?.reason || '';

      if (status === 'LOGIN_REQUIRED' || /bot|sign in|inicia sesión/i.test(reason)) {
        botBlocked = true;
        lastReason = reason || 'YouTube solicitó verificación anti-bots (Sign in to confirm you are not a bot).';
        continue;
      }

      const adaptiveFormats = info.streaming_data?.adaptive_formats || [];
      const audioOnly = adaptiveFormats
        .filter((f) => f.has_audio && !f.has_video)
        .sort((a, b) => {
          const aIsMp4 = (a.mime_type || '').includes('audio/mp4') ? 1 : 0;
          const bIsMp4 = (b.mime_type || '').includes('audio/mp4') ? 1 : 0;
          if (aIsMp4 !== bIsMp4) return bIsMp4 - aIsMp4;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });

      for (const fmt of audioOnly.slice(0, 3)) {
        const streamUrl = await fmt.decipher(yt.session.player);
        if (!streamUrl) continue;

        const reqHeaders: Record<string, string> = {};
        if (cookieHeader) {
          reqHeaders['Cookie'] = cookieHeader;
        }
        const ok = await verifyAudioStreamUrl(streamUrl, reqHeaders);
        if (ok) {
          const isWebm = (fmt.mime_type || '').includes('webm');
          return {
            source: {
              url: streamUrl,
              headers: reqHeaders,
              sourceLabel: `YouTube (${clientType})`,
              inputExt: isWebm ? 'webm' : 'm4a',
              contentLength: fmt.content_length ? Number(fmt.content_length) : undefined,
            },
            botBlocked: false,
          };
        }
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || '';
      if (/bot|login_required|sign in/i.test(msg)) {
        botBlocked = true;
        lastReason = msg;
      }
    }
  }

  return { source: null, botBlocked, reason: lastReason };
}

async function tryPipedStrategy(videoId: string): Promise<{ source: ResolvedAudioSource | null; botBlocked: boolean }> {
  let hosts = [...STATIC_PIPED_HOSTS];
  let botBlocked = false;

  try {
    const docRes = await fetch(
      'https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md',
      { signal: AbortSignal.timeout(3500) }
    );
    if (docRes.ok) {
      const md = await docRes.text();
      const discovered = Array.from(new Set(md.match(/https:\/\/[a-z0-9.-]+piped[a-z0-9.-]*/gi) || []));
      if (discovered.length > 0) {
        hosts = Array.from(new Set([...discovered, ...hosts]));
      }
    }
  } catch {
    // usar lista estática
  }

  for (const host of hosts.slice(0, 8)) {
    try {
      const res = await fetch(`${host.replace(/\/$/, '')}/streams/${videoId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        if (/SignInConfirmNotBot|not a bot/i.test(text)) {
          botBlocked = true;
        }
        continue;
      }

      const data = await res.json();
      const audioStreams = (Array.isArray(data?.audioStreams) ? data.audioStreams : []).sort(
        (a: { bitrate?: number }, b: { bitrate?: number }) => (b.bitrate || 0) - (a.bitrate || 0)
      );

      for (const stream of audioStreams.slice(0, 2)) {
        if (!stream?.url) continue;
        const ok = await verifyAudioStreamUrl(stream.url);
        if (ok) {
          const isWebm = String(stream.mimeType || '').includes('webm');
          return {
            source: {
              url: stream.url,
              sourceLabel: `Piped (${new URL(host).hostname})`,
              inputExt: isWebm ? 'webm' : 'm4a',
            },
            botBlocked: false,
          };
        }
      }
    } catch {
      // continuar
    }
  }

  return { source: null, botBlocked };
}

async function tryInvidiousStrategy(videoId: string): Promise<ResolvedAudioSource | null> {
  let hosts = [...STATIC_INVIDIOUS_HOSTS];
  try {
    const listRes = await fetch('https://api.invidious.io/instances.json?sort_by=health', {
      signal: AbortSignal.timeout(3500),
    });
    if (listRes.ok) {
      const json = (await listRes.json()) as Array<[string, { type?: string; uri?: string }]>;
      const uris = json
        .filter(([, meta]) => meta?.type === 'https' && meta?.uri?.startsWith('https://'))
        .map(([, meta]) => meta.uri!.replace(/\/$/, ''));
      if (uris.length > 0) {
        hosts = Array.from(new Set([...uris, ...hosts]));
      }
    }
  } catch {
    // usar lista estática
  }

  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

  for (const host of hosts.slice(0, 6)) {
    const cleanHost = host.replace(/\/$/, '');
    try {
      const res = await fetch(`${cleanHost}/api/v1/videos/${videoId}`, {
        headers: { 'User-Agent': ua, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const data = await res.json();
        const audioFormats = (Array.isArray(data?.adaptiveFormats) ? data.adaptiveFormats : [])
          .filter((f: { type?: string; url?: string }) => String(f.type || '').startsWith('audio/') && f.url)
          .sort((a: { bitrate?: string }, b: { bitrate?: string }) => Number(b.bitrate || 0) - Number(a.bitrate || 0));

        for (const af of audioFormats.slice(0, 2)) {
          if (await verifyAudioStreamUrl(af.url)) {
            return {
              url: af.url,
              sourceLabel: `Invidious (${new URL(cleanHost).hostname})`,
              inputExt: String(af.type || '').includes('webm') ? 'webm' : 'm4a',
            };
          }
          const localProxy = `${cleanHost}/latest_version?id=${videoId}&itag=${af.itag}&local=true`;
          if (await verifyAudioStreamUrl(localProxy, { 'User-Agent': ua })) {
            return {
              url: localProxy,
              headers: { 'User-Agent': ua },
              sourceLabel: `Invidious Proxy (${new URL(cleanHost).hostname})`,
              inputExt: String(af.type || '').includes('webm') ? 'webm' : 'm4a',
            };
          }
        }
      }
    } catch {
      // continuar
    }
  }

  return null;
}

async function resolveAudioSource(params: {
  videoId: string;
  format: AudioFormat;
  bitrate: '320k' | '256k' | '128k';
  cookies?: string;
  cobaltUrl?: string;
  cobaltApiKey?: string;
}): Promise<{ source: ResolvedAudioSource | null; botBlocked: boolean; reason?: string }> {
  const cookieHeader = normalizeCookieHeader(params.cookies || process.env.YOUTUBE_COOKIES);

  // 1. Cobalt opcional (si hay instancia configurada por env o petición)
  const cobaltSource = await tryCobaltStrategy(
    params.videoId,
    params.format,
    params.bitrate,
    params.cobaltUrl,
    params.cobaltApiKey
  );
  if (cobaltSource) {
    return { source: cobaltSource, botBlocked: false };
  }

  // 2. YouTube Innertube multi-cliente (con cookies si están disponibles)
  const innertubeResult = await tryInnertubeStrategy(params.videoId, cookieHeader);
  if (innertubeResult.source) {
    return { source: innertubeResult.source, botBlocked: false };
  }

  // 3. Piped APIs públicas
  const pipedResult = await tryPipedStrategy(params.videoId);
  if (pipedResult.source) {
    return { source: pipedResult.source, botBlocked: false };
  }

  // 4. Invidious APIs públicas
  const invidiousSource = await tryInvidiousStrategy(params.videoId);
  if (invidiousSource) {
    return { source: invidiousSource, botBlocked: false };
  }

  return {
    source: null,
    botBlocked: innertubeResult.botBlocked || pipedResult.botBlocked,
    reason: innertubeResult.reason,
  };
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
