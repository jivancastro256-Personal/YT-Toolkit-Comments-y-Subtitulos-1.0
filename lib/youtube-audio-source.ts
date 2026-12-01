import {
  createInnertube,
  ClientType,
  loadStoredOAuthTokens,
  saveStoredOAuthTokens,
  clearStoredOAuthTokens,
} from '@/lib/youtubei';

export type AudioFormat = 'mp3' | 'm4a' | 'wav';

export interface ResolvedAudioSource {
  url: string;
  headers?: Record<string, string>;
  sourceLabel: string;
  inputExt: string;
  mimeType: string;
  alreadyEncoded?: boolean;
  contentLength?: number;
}

export interface AudioTrackOption {
  trackId: string;
  languageCode: string;
  label: string;
  isOriginal: boolean;
  isSpanish: boolean;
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

interface CachedSourceEntry {
  source: ResolvedAudioSource;
  expiresAt: number;
}

const AUDIO_SOURCE_CACHE_TTL_MS = 20 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const audioSourceCache = new Map<string, CachedSourceEntry>();

interface CachedTracksEntry {
  tracks: AudioTrackOption[];
  expiresAt: number;
}

const audioTracksCache = new Map<string, CachedTracksEntry>();

function isSpanishTrack(languageCode?: string | null, label?: string | null): boolean {
  const code = (languageCode || '').trim();
  const text = (label || '').trim();
  return /^es(?:[-_]|$)/i.test(code) || /\b(español|spanish)\b/i.test(text);
}

function formatLanguageLabel(languageCode?: string | null, fallbackName?: string | null): string {
  const cleanName = (fallbackName || '').trim();
  if (cleanName) return cleanName;
  const code = (languageCode || '').trim();
  if (!code || code === 'und') return 'Original';
  try {
    const display = new Intl.DisplayNames(['es'], { type: 'language' });
    const resolved = display.of(code);
    if (resolved) {
      return resolved.charAt(0).toUpperCase() + resolved.slice(1);
    }
  } catch {
    // fallback
  }
  return code.toUpperCase();
}

function sortAudioTracks(tracks: AudioTrackOption[]): AudioTrackOption[] {
  return [...tracks].sort((a, b) => {
    if (a.isOriginal !== b.isOriginal) return a.isOriginal ? -1 : 1;
    if (a.isSpanish !== b.isSpanish) return a.isSpanish ? -1 : 1;
    return a.label.localeCompare(b.label, 'es');
  });
}

type InnertubeAudioFormatLike = {
  has_audio?: boolean;
  has_video?: boolean;
  language?: string | null;
  is_original?: boolean;
  is_dubbed?: boolean;
  is_auto_dubbed?: boolean;
  is_descriptive?: boolean;
  audio_track?: {
    id?: string;
    display_name?: string;
    audio_is_default?: boolean;
  };
};

function extractAudioTracksFromInnertubeFormats(
  formats: InnertubeAudioFormatLike[]
): AudioTrackOption[] {
  const audioFormats = formats.filter((f) => f.has_audio && !f.has_video && !f.is_descriptive);
  if (audioFormats.length === 0) return [];

  const hasExplicitOriginal = audioFormats.some((f) => Boolean(f.is_original));
  const map = new Map<string, AudioTrackOption>();

  for (const fmt of audioFormats) {
    const rawTrackId = fmt.audio_track?.id?.trim();
    const rawLang = (fmt.language || '').trim() || (rawTrackId ? rawTrackId.split('.')[0] : '');
    const rawDisplayName = fmt.audio_track?.display_name?.trim() || '';
    const key = rawTrackId || rawLang || 'original';

    const isOriginal = hasExplicitOriginal
      ? Boolean(fmt.is_original)
      : Boolean(fmt.audio_track?.audio_is_default) ||
        /original/i.test(rawDisplayName) ||
        (!rawTrackId && !fmt.is_dubbed && !fmt.is_auto_dubbed);

    let label = formatLanguageLabel(rawLang, rawDisplayName);
    if (isOriginal && !/original/i.test(label)) {
      label = label === 'Original' ? 'Original' : `${label} (Original)`;
    }

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        trackId: key,
        languageCode: rawLang || 'und',
        label,
        isOriginal,
        isSpanish: isSpanishTrack(rawLang, label),
      });
    } else if (isOriginal && !existing.isOriginal) {
      existing.isOriginal = true;
      if (!/original/i.test(existing.label)) {
        existing.label = `${existing.label} (Original)`;
      }
    }
  }

  const list = Array.from(map.values());
  if (list.length > 0 && !list.some((t) => t.isOriginal)) {
    list[0].isOriginal = true;
  }
  return sortAudioTracks(list);
}

function matchesRequestedTrack(fmt: InnertubeAudioFormatLike, requestedTrackId?: string): boolean {
  if (!requestedTrackId) return true;
  const req = requestedTrackId.trim();
  if (!req || req === 'default') return true;
  const rawTrackId = fmt.audio_track?.id?.trim();
  const rawLang = (fmt.language || '').trim() || (rawTrackId ? rawTrackId.split('.')[0] : '');
  if (rawTrackId && rawTrackId === req) return true;
  if (rawLang && rawLang.toLowerCase() === req.toLowerCase()) return true;
  if (req === 'original' && fmt.is_original) return true;
  return false;
}

export function invalidateCachedAudioSource(videoId: string): void {
  for (const key of audioSourceCache.keys()) {
    if (key.startsWith(`${videoId}:`)) {
      audioSourceCache.delete(key);
    }
  }
}

function getCachedAudioSource(cacheKey: string): ResolvedAudioSource | null {
  const entry = audioSourceCache.get(cacheKey);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    audioSourceCache.delete(cacheKey);
    return null;
  }
  return entry.source;
}

function setCachedAudioSource(cacheKey: string, source: ResolvedAudioSource): void {
  if (audioSourceCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = audioSourceCache.keys().next().value;
    if (oldestKey) audioSourceCache.delete(oldestKey);
  }
  audioSourceCache.set(cacheKey, {
    source,
    expiresAt: Date.now() + AUDIO_SOURCE_CACHE_TTL_MS,
  });
}

/**
 * Convierte cookies en formato Netscape (cookies.txt) o cadena Cookie estándar
 * en un header Cookie válido para YouTube.
 */
export function normalizeCookieHeader(raw?: string): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  const trimmed = raw.trim();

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
        if (
          name &&
          value !== undefined &&
          (domain.includes('youtube.com') || domain.includes('google.com'))
        ) {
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

async function verifyAudioStreamUrl(
  url: string,
  headers?: Record<string, string>
): Promise<{ ok: boolean; contentLength?: number }> {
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
    if (!res.ok && res.status !== 206) return { ok: false };
    if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
      return { ok: false };
    }
    const contentRange = res.headers.get('content-range') || '';
    const matchTotal = contentRange.match(/\/(\d+)$/);
    const totalFromRange = matchTotal ? Number(matchTotal[1]) : undefined;
    const clHeader = res.headers.get('content-length');
    const totalLength = totalFromRange || (clHeader ? Number(clHeader) : undefined);

    const buf = await res.arrayBuffer();
    return {
      ok: buf.byteLength > 0,
      contentLength: Number.isFinite(totalLength) ? totalLength : undefined,
    };
  } catch {
    return { ok: false };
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
      const mimeType =
        format === 'wav' ? 'audio/wav' : format === 'm4a' ? 'audio/mp4' : 'audio/mpeg';
      return {
        url: data.url,
        sourceLabel: 'Cobalt API',
        inputExt: format,
        mimeType,
        alreadyEncoded: format === 'mp3' || format === 'wav',
      };
    }
  } catch {
    // Continuar con siguientes estrategias
  }
  return null;
}

function getClientUserAgent(clientType: ClientType): string {
  switch (clientType) {
    case ClientType.IOS:
      return 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X)';
    case ClientType.ANDROID:
    case ClientType.ANDROID_VR:
      return 'com.google.android.youtube/20.10.38 (Linux; U; Android 14; en_US; Pixel 8) gzip';
    case ClientType.TV:
    case ClientType.TV_EMBEDDED:
      return 'Mozilla/5.0 (ChromiumStylePlatform) Cobalt/Version';
    case ClientType.MWEB:
      return 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
    default:
      return 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
  }
}

async function tryInnertubeStrategy(
  videoId: string,
  cookieHeader?: string,
  trackId?: string
): Promise<{ source: ResolvedAudioSource | null; botBlocked: boolean; reason?: string }> {
  let botBlocked = false;
  let lastReason = '';

  const storedOAuth = await loadStoredOAuthTokens();
  if (storedOAuth) {
    try {
      const ytAuth = await createInnertube({
        client_type: ClientType.TV,
        lang: 'es',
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
      const allAudioOnly = adaptiveFormats.filter((f) => f.has_audio && !f.has_video);
      const matchedAudioOnly = trackId
        ? allAudioOnly.filter((f) => matchesRequestedTrack(f, trackId))
        : allAudioOnly;
      const audioOnly = (matchedAudioOnly.length > 0 ? matchedAudioOnly : !trackId ? allAudioOnly : [])
        .sort((a, b) => {
          const aIsMp4 = (a.mime_type || '').includes('audio/mp4') ? 1 : 0;
          const bIsMp4 = (b.mime_type || '').includes('audio/mp4') ? 1 : 0;
          if (aIsMp4 !== bIsMp4) return bIsMp4 - aIsMp4;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });

      const tvHeaders: Record<string, string> = {
        'User-Agent': getClientUserAgent(ClientType.TV),
      };

      for (const fmt of audioOnly.slice(0, 3)) {
        const streamUrl = await fmt.decipher(ytAuth.session.player);
        if (!streamUrl) continue;
        const verified = await verifyAudioStreamUrl(streamUrl, tvHeaders);
        if (verified.ok) {
          const isWebm = (fmt.mime_type || '').includes('webm');
          return {
            source: {
              url: streamUrl,
              headers: tvHeaders,
              sourceLabel: 'YouTube (Cuenta vinculada)',
              inputExt: isWebm ? 'webm' : 'm4a',
              mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
              contentLength:
                (fmt.content_length ? Number(fmt.content_length) : undefined) ||
                verified.contentLength,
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
    ClientType.ANDROID_VR,
    ClientType.ANDROID,
    ClientType.TV,
    ClientType.MWEB,
    ClientType.WEB,
  ];

  for (const clientType of clients) {
    try {
      const yt = await createInnertube({
        client_type: clientType,
        lang: 'es',
        cookie: cookieHeader,
        generate_session_locally: !cookieHeader,
      });

      const info = await yt.getBasicInfo(videoId);
      const status = info.playability_status?.status;
      const reason = info.playability_status?.reason || '';

      if (status === 'LOGIN_REQUIRED' || /bot|sign in|inicia sesión/i.test(reason)) {
        botBlocked = true;
        lastReason =
          reason ||
          'YouTube solicitó verificación anti-bots (Sign in to confirm you are not a bot).';
        continue;
      }

      const adaptiveFormats = info.streaming_data?.adaptive_formats || [];
      const allAudioOnly = adaptiveFormats.filter((f) => f.has_audio && !f.has_video);
      const matchedAudioOnly = trackId
        ? allAudioOnly.filter((f) => matchesRequestedTrack(f, trackId))
        : allAudioOnly;
      const audioOnly = (matchedAudioOnly.length > 0 ? matchedAudioOnly : !trackId ? allAudioOnly : [])
        .sort((a, b) => {
          const aIsMp4 = (a.mime_type || '').includes('audio/mp4') ? 1 : 0;
          const bIsMp4 = (b.mime_type || '').includes('audio/mp4') ? 1 : 0;
          if (aIsMp4 !== bIsMp4) return bIsMp4 - aIsMp4;
          return (b.bitrate || 0) - (a.bitrate || 0);
        });

      const reqHeaders: Record<string, string> = {
        'User-Agent': getClientUserAgent(clientType),
      };
      if (cookieHeader) {
        reqHeaders['Cookie'] = cookieHeader;
      }

      for (const fmt of audioOnly.slice(0, 3)) {
        const streamUrl = await fmt.decipher(yt.session.player);
        if (!streamUrl) continue;

        const verified = await verifyAudioStreamUrl(streamUrl, reqHeaders);
        if (verified.ok) {
          const isWebm = (fmt.mime_type || '').includes('webm');
          return {
            source: {
              url: streamUrl,
              headers: reqHeaders,
              sourceLabel: `YouTube (${clientType})`,
              inputExt: isWebm ? 'webm' : 'm4a',
              mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
              contentLength:
                (fmt.content_length ? Number(fmt.content_length) : undefined) ||
                verified.contentLength,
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

async function tryPipedStrategy(
  videoId: string,
  trackId?: string
): Promise<{ source: ResolvedAudioSource | null; botBlocked: boolean }> {
  let hosts = [...STATIC_PIPED_HOSTS];
  let botBlocked = false;

  try {
    const docRes = await fetch(
      'https://raw.githubusercontent.com/TeamPiped/documentation/main/content/docs/public-instances/index.md',
      { signal: AbortSignal.timeout(3500) }
    );
    if (docRes.ok) {
      const md = await docRes.text();
      const discovered = Array.from(
        new Set(md.match(/https:\/\/[a-z0-9.-]+piped[a-z0-9.-]*/gi) || [])
      );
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
      const rawStreams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      const filteredStreams = trackId
        ? rawStreams.filter(
            (s: {
              audioTrackId?: string;
              audioTrackLocale?: string;
              audioTrackType?: string;
            }) => {
              const req = trackId.trim().toLowerCase();
              if (!req || req === 'default') return true;
              if (s.audioTrackId?.toLowerCase() === req) return true;
              if (s.audioTrackLocale?.toLowerCase() === req) return true;
              if (req === 'original' && String(s.audioTrackType || '').toUpperCase() === 'ORIGINAL') {
                return true;
              }
              return false;
            }
          )
        : rawStreams;

      const audioStreams = (
        filteredStreams.length > 0 ? filteredStreams : !trackId ? rawStreams : []
      ).sort(
        (a: { bitrate?: number; mimeType?: string }, b: { bitrate?: number; mimeType?: string }) => {
          const aIsMp4 = String(a.mimeType || '').includes('mp4') ? 1 : 0;
          const bIsMp4 = String(b.mimeType || '').includes('mp4') ? 1 : 0;
          if (aIsMp4 !== bIsMp4) return bIsMp4 - aIsMp4;
          return (b.bitrate || 0) - (a.bitrate || 0);
        }
      );

      for (const stream of audioStreams.slice(0, 3)) {
        if (!stream?.url) continue;
        const verified = await verifyAudioStreamUrl(stream.url);
        if (verified.ok) {
          const isWebm = String(stream.mimeType || '').includes('webm');
          return {
            source: {
              url: stream.url,
              sourceLabel: `Piped (${new URL(host).hostname})`,
              inputExt: isWebm ? 'webm' : 'm4a',
              mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
              contentLength: verified.contentLength,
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

  const ua =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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
          .sort((a: { bitrate?: string; type?: string }, b: { bitrate?: string; type?: string }) => {
            const aIsMp4 = String(a.type || '').includes('mp4') ? 1 : 0;
            const bIsMp4 = String(b.type || '').includes('mp4') ? 1 : 0;
            if (aIsMp4 !== bIsMp4) return bIsMp4 - aIsMp4;
            return Number(b.bitrate || 0) - Number(a.bitrate || 0);
          });

        for (const af of audioFormats.slice(0, 3)) {
          const isWebm = String(af.type || '').includes('webm');
          const verifiedDirect = await verifyAudioStreamUrl(af.url);
          if (verifiedDirect.ok) {
            return {
              url: af.url,
              sourceLabel: `Invidious (${new URL(cleanHost).hostname})`,
              inputExt: isWebm ? 'webm' : 'm4a',
              mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
              contentLength: verifiedDirect.contentLength,
            };
          }
          const localProxy = `${cleanHost}/latest_version?id=${videoId}&itag=${af.itag}&local=true`;
          const verifiedProxy = await verifyAudioStreamUrl(localProxy, { 'User-Agent': ua });
          if (verifiedProxy.ok) {
            return {
              url: localProxy,
              headers: { 'User-Agent': ua },
              sourceLabel: `Invidious Proxy (${new URL(cleanHost).hostname})`,
              inputExt: isWebm ? 'webm' : 'm4a',
              mimeType: isWebm ? 'audio/webm' : 'audio/mp4',
              contentLength: verifiedProxy.contentLength,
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

export async function resolveAudioSource(params: {
  videoId: string;
  format?: AudioFormat;
  bitrate?: '320k' | '256k' | '128k';
  trackId?: string;
  cookies?: string;
  cobaltUrl?: string;
  cobaltApiKey?: string;
  bypassCache?: boolean;
}): Promise<{ source: ResolvedAudioSource | null; botBlocked: boolean; reason?: string }> {
  const format = params.format || 'm4a';
  const bitrate = params.bitrate || '128k';
  const trackId = params.trackId?.trim() || undefined;
  const cacheKey = `${params.videoId}:${format}:${trackId || 'default'}`;

  if (!params.bypassCache && !params.cookies && !params.cobaltUrl) {
    const cached = getCachedAudioSource(cacheKey);
    if (cached) {
      return { source: cached, botBlocked: false };
    }
  }

  const cookieHeader = normalizeCookieHeader(params.cookies || process.env.YOUTUBE_COOKIES);

  // 1. Cobalt opcional (solo si no pidió una pista doblada específica)
  if (!trackId) {
    const cobaltSource = await tryCobaltStrategy(
      params.videoId,
      format,
      bitrate,
      params.cobaltUrl,
      params.cobaltApiKey
    );
    if (cobaltSource) {
      setCachedAudioSource(cacheKey, cobaltSource);
      return { source: cobaltSource, botBlocked: false };
    }
  }

  // 2. YouTube Innertube multi-cliente (con sesión OAuth o cookies si disponibles)
  const innertubeResult = await tryInnertubeStrategy(params.videoId, cookieHeader, trackId);
  if (innertubeResult.source) {
    setCachedAudioSource(cacheKey, innertubeResult.source);
    return { source: innertubeResult.source, botBlocked: false };
  }

  // 3. Piped APIs públicas
  const pipedResult = await tryPipedStrategy(params.videoId, trackId);
  if (pipedResult.source) {
    setCachedAudioSource(cacheKey, pipedResult.source);
    return { source: pipedResult.source, botBlocked: false };
  }

  // 4. Invidious APIs públicas (solo pista por defecto)
  if (!trackId) {
    const invidiousSource = await tryInvidiousStrategy(params.videoId);
    if (invidiousSource) {
      setCachedAudioSource(cacheKey, invidiousSource);
      return { source: invidiousSource, botBlocked: false };
    }
  }

  return {
    source: null,
    botBlocked: innertubeResult.botBlocked || pipedResult.botBlocked,
    reason: innertubeResult.reason,
  };
}

export async function listAudioTracks(params: {
  videoId: string;
  cookies?: string;
}): Promise<{ tracks: AudioTrackOption[]; botBlocked: boolean; reason?: string }> {
  const cached = audioTracksCache.get(params.videoId);
  if (cached && Date.now() <= cached.expiresAt) {
    return { tracks: cached.tracks, botBlocked: false };
  }

  const cookieHeader = normalizeCookieHeader(params.cookies || process.env.YOUTUBE_COOKIES);
  let botBlocked = false;
  let lastReason = '';

  const storedOAuth = await loadStoredOAuthTokens();
  if (storedOAuth) {
    try {
      const ytAuth = await createInnertube({
        client_type: ClientType.IOS,
        lang: 'es',
        generate_session_locally: true,
      });
      await ytAuth.session.signIn(storedOAuth);
      const info = await ytAuth.getBasicInfo(params.videoId);
      const tracks = extractAudioTracksFromInnertubeFormats(
        (info.streaming_data?.adaptive_formats || []) as InnertubeAudioFormatLike[]
      );
      if (tracks.length > 0) {
        audioTracksCache.set(params.videoId, {
          tracks,
          expiresAt: Date.now() + AUDIO_SOURCE_CACHE_TTL_MS,
        });
        return { tracks, botBlocked: false };
      }
    } catch {
      // continuar con clientes públicos
    }
  }

  const clients: ClientType[] = [
    ClientType.IOS,
    ClientType.ANDROID_VR,
    ClientType.ANDROID,
    ClientType.MWEB,
    ClientType.WEB,
    ClientType.TV,
  ];

  for (const clientType of clients) {
    try {
      const yt = await createInnertube({
        client_type: clientType,
        lang: 'es',
        cookie: cookieHeader,
        generate_session_locally: !cookieHeader,
      });
      const info = await yt.getBasicInfo(params.videoId);
      const status = info.playability_status?.status;
      const reason = info.playability_status?.reason || '';

      if (status === 'LOGIN_REQUIRED' || /bot|sign in|inicia sesión/i.test(reason)) {
        botBlocked = true;
        lastReason = reason;
        continue;
      }

      const tracks = extractAudioTracksFromInnertubeFormats(
        (info.streaming_data?.adaptive_formats || []) as InnertubeAudioFormatLike[]
      );
      if (tracks.length > 0) {
        audioTracksCache.set(params.videoId, {
          tracks,
          expiresAt: Date.now() + AUDIO_SOURCE_CACHE_TTL_MS,
        });
        return { tracks, botBlocked: false };
      }
    } catch (err: unknown) {
      const msg = (err as Error)?.message || '';
      if (/bot|login_required|sign in/i.test(msg)) {
        botBlocked = true;
        lastReason = msg;
      }
    }
  }

  // Fallback Piped
  for (const host of STATIC_PIPED_HOSTS.slice(0, 5)) {
    try {
      const res = await fetch(`${host.replace(/\/$/, '')}/streams/${params.videoId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) continue;
      const data = await res.json();
      const rawStreams = Array.isArray(data?.audioStreams) ? data.audioStreams : [];
      const trackMap = new Map<string, AudioTrackOption>();
      for (const s of rawStreams as Array<{
        audioTrackId?: string;
        audioTrackName?: string;
        audioTrackLocale?: string;
        audioTrackType?: string;
      }>) {
        const key = s.audioTrackId?.trim() || s.audioTrackLocale?.trim() || 'original';
        if (trackMap.has(key)) continue;
        const isOrig =
          String(s.audioTrackType || '').toUpperCase() === 'ORIGINAL' || key === 'original';
        let label = formatLanguageLabel(s.audioTrackLocale, s.audioTrackName);
        if (isOrig && !/original/i.test(label)) {
          label = label === 'Original' ? 'Original' : `${label} (Original)`;
        }
        trackMap.set(key, {
          trackId: key,
          languageCode: s.audioTrackLocale || 'und',
          label,
          isOriginal: isOrig,
          isSpanish: isSpanishTrack(s.audioTrackLocale, label),
        });
      }
      const tracks = sortAudioTracks(Array.from(trackMap.values()));
      if (tracks.length > 0) {
        if (!tracks.some((t) => t.isOriginal)) {
          tracks[0].isOriginal = true;
        }
        audioTracksCache.set(params.videoId, {
          tracks,
          expiresAt: Date.now() + AUDIO_SOURCE_CACHE_TTL_MS,
        });
        return { tracks, botBlocked: false };
      }
    } catch {
      // continuar
    }
  }

  return {
    tracks: [
      {
        trackId: 'original',
        languageCode: 'und',
        label: 'Original',
        isOriginal: true,
        isSpanish: false,
      },
    ],
    botBlocked,
    reason: lastReason || undefined,
  };
}
