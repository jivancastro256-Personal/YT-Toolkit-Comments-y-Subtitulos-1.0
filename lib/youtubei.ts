import { Innertube, ClientType, Log, Parser, YTNodes } from 'youtubei.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

let configured = false;

export function configureYoutubei(): void {
  if (configured) return;
  configured = true;
  Log.setLevel(Log.Level.NONE);
  Parser.setParserErrorHandler(() => {
    // Ignorar nodos YTNode desconocidos (p. ej. PlayerErrorCommand, CommentFilterContextView) para evitar ruido en stderr
  });
}

configureYoutubei();

const MAX_HTTP_HEADER_SIZE = 131072; // 128 KB (YouTube /iframe_api supera el límite por defecto de 16 KB en Node/undici)
const YOUTUBE_FETCH_TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 5;

function decompressBody(buf: Buffer, encodingHeader?: string | string[]): Buffer {
  if (buf.length === 0) return buf;
  const encoding = (Array.isArray(encodingHeader) ? encodingHeader[0] : encodingHeader || '')
    .toLowerCase()
    .trim();
  try {
    if (encoding === 'gzip') return zlib.gunzipSync(buf);
    if (encoding === 'deflate') return zlib.inflateSync(buf);
    if (encoding === 'br') return zlib.brotliDecompressSync(buf);
  } catch {
    // Si la descompresión falla o el cuerpo no está comprimido, devolver tal cual
  }
  return buf;
}

export async function youtubeFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const isReq = typeof Request !== 'undefined' && input instanceof Request;
  const initialUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;

  const initialMethod = (init?.method || (isReq ? input.method : 'GET')).toUpperCase();
  const mergedHeaders = new Headers(isReq ? input.headers : undefined);
  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => {
      mergedHeaders.set(key, value);
    });
  }

  let bodyBuf: Buffer | undefined;
  const rawBody =
    init?.body !== undefined
      ? init.body
      : isReq && initialMethod !== 'GET' && initialMethod !== 'HEAD'
        ? await input.clone().arrayBuffer()
        : undefined;

  if (rawBody !== undefined && rawBody !== null) {
    if (typeof rawBody === 'string') {
      bodyBuf = Buffer.from(rawBody);
    } else if (rawBody instanceof ArrayBuffer) {
      bodyBuf = Buffer.from(rawBody);
    } else if (ArrayBuffer.isView(rawBody)) {
      bodyBuf = Buffer.from(rawBody.buffer, rawBody.byteOffset, rawBody.byteLength);
    } else {
      bodyBuf = Buffer.from(await new Response(rawBody as BodyInit).arrayBuffer());
    }
  }

  const signal = init?.signal || (isReq ? input.signal : undefined);

  const performRequest = (
    targetUrl: string,
    method: string,
    body: Buffer | undefined,
    redirectCount: number
  ): Promise<Response> => {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        return reject(signal.reason || new DOMException('Aborted', 'AbortError'));
      }

      const parsedUrl = new URL(targetUrl);
      const transport = parsedUrl.protocol === 'http:' ? http : https;
      const reqHeaders: Record<string, string> = {};
      mergedHeaders.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (lower === 'host' || lower === 'content-length') return;
        reqHeaders[key] = value;
      });
      if (body && method !== 'GET' && method !== 'HEAD') {
        reqHeaders['content-length'] = String(body.length);
      }

      let settled = false;
      const finishReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        reject(err);
      };

      const req = transport.request(
        parsedUrl,
        {
          method,
          headers: reqHeaders,
          maxHeaderSize: MAX_HTTP_HEADER_SIZE,
          timeout: YOUTUBE_FETCH_TIMEOUT_MS,
        },
        (res) => {
          const status = res.statusCode || 200;
          const location = res.headers.location;

          if (
            [301, 302, 303, 307, 308].includes(status) &&
            location &&
            redirectCount < MAX_REDIRECTS
          ) {
            res.resume();
            const nextUrl = new URL(location, parsedUrl).toString();
            const shouldSwitchToGet =
              status === 303 || ((status === 301 || status === 302) && method === 'POST');
            const nextMethod = shouldSwitchToGet ? 'GET' : method;
            const nextBody = shouldSwitchToGet ? undefined : body;
            signal?.removeEventListener('abort', onAbort);
            settled = true;
            performRequest(nextUrl, nextMethod, nextBody, redirectCount + 1).then(
              resolve,
              reject
            );
            return;
          }

          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer | string) => {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          });
          res.on('error', finishReject);
          res.on('end', () => {
            if (settled) return;
            settled = true;
            signal?.removeEventListener('abort', onAbort);

            const rawBuffer = Buffer.concat(chunks);
            const decodedBuffer = decompressBody(rawBuffer, res.headers['content-encoding']);

            const resHeaders = new Headers();
            for (const [key, val] of Object.entries(res.headers)) {
              if (val === undefined) continue;
              if (Array.isArray(val)) {
                for (const item of val) resHeaders.append(key, item);
              } else {
                resHeaders.set(key, val);
              }
            }
            resHeaders.delete('content-encoding');
            resHeaders.delete('content-length');

            const isNullBodyStatus = status === 204 || status === 205 || status === 304;
            const response = new Response(
              isNullBodyStatus ? null : new Uint8Array(decodedBuffer),
              {
                status,
                statusText: res.statusMessage || '',
                headers: resHeaders,
              }
            );
            try {
              Object.defineProperty(response, 'url', { value: parsedUrl.toString() });
            } catch {
              // Ignorar si la propiedad no es redefinible
            }
            resolve(response);
          });
        }
      );

      const onAbort = () => {
        req.destroy(
          signal?.reason instanceof Error
            ? signal.reason
            : new DOMException('Aborted', 'AbortError')
        );
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      req.on('timeout', () => {
        req.destroy(new Error(`Timeout al conectar con ${parsedUrl.hostname}`));
      });
      req.on('error', finishReject);

      if (body && method !== 'GET' && method !== 'HEAD') {
        req.write(body);
      }
      req.end();
    });
  };

  return performRequest(initialUrl, initialMethod, bodyBuf, 0);
}

export async function createInnertube(
  options?: Parameters<typeof Innertube.create>[0]
): Promise<Innertube> {
  configureYoutubei();
  return Innertube.create({
    ...options,
    fetch: options?.fetch || youtubeFetch,
  });
}

export type StoredOAuthTokens = NonNullable<Parameters<Innertube['session']['signIn']>[0]>;

export interface PendingDeviceFlow {
  device_code: string;
  client_id: string;
  client_secret: string;
  expires_at: number;
}

const OAUTH_TOKENS_FILE = path.join(os.tmpdir(), 'yt-studio-oauth-tokens.json');
const OAUTH_PENDING_FILE = path.join(os.tmpdir(), 'yt-studio-oauth-pending.json');

export async function loadStoredOAuthTokens(): Promise<StoredOAuthTokens | null> {
  try {
    const raw = await fs.promises.readFile(OAUTH_TOKENS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredOAuthTokens;
    if (parsed?.access_token && parsed?.refresh_token && parsed?.expiry_date) {
      return parsed;
    }
  } catch {
    // No hay tokens guardados aún
  }
  return null;
}

export async function saveStoredOAuthTokens(tokens: StoredOAuthTokens): Promise<void> {
  await fs.promises.writeFile(OAUTH_TOKENS_FILE, JSON.stringify(tokens), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export async function clearStoredOAuthTokens(): Promise<void> {
  await fs.promises.unlink(OAUTH_TOKENS_FILE).catch(() => {});
}

async function readPendingFlowsMap(): Promise<Record<string, PendingDeviceFlow>> {
  try {
    const raw = await fs.promises.readFile(OAUTH_PENDING_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, PendingDeviceFlow>;
    const now = Date.now();
    const cleaned: Record<string, PendingDeviceFlow> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (v && v.expires_at > now) {
        cleaned[k] = v;
      }
    }
    return cleaned;
  } catch {
    return {};
  }
}

export async function savePendingDeviceFlow(flowId: string, data: PendingDeviceFlow): Promise<void> {
  const map = await readPendingFlowsMap();
  map[flowId] = data;
  await fs.promises.writeFile(OAUTH_PENDING_FILE, JSON.stringify(map), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

export async function loadPendingDeviceFlow(flowId: string): Promise<PendingDeviceFlow | null> {
  const map = await readPendingFlowsMap();
  return map[flowId] || null;
}

export async function deletePendingDeviceFlow(flowId: string): Promise<void> {
  const map = await readPendingFlowsMap();
  delete map[flowId];
  await fs.promises.writeFile(OAUTH_PENDING_FILE, JSON.stringify(map), {
    encoding: 'utf8',
    mode: 0o600,
  });
}

const INNERTUBE_CACHE_TTL_MS = 15 * 60 * 1000;
const innertubeInstanceCache = new Map<
  string,
  { instance: Innertube; createdAt: number }
>();
const innertubePendingCache = new Map<string, Promise<Innertube>>();

function buildSharedCacheKey(options?: {
  lang?: string;
  location?: string;
  retrievePlayer?: boolean;
}): string {
  const lang = options?.lang || 'es';
  const location = options?.location || 'ES';
  const retrievePlayer = options?.retrievePlayer ?? false;
  return `${lang}:${location}:${retrievePlayer ? 'player' : 'light'}`;
}

export function invalidateSharedInnertube(options?: {
  lang?: string;
  location?: string;
  retrievePlayer?: boolean;
}): void {
  if (!options) {
    innertubeInstanceCache.clear();
    return;
  }
  const cacheKey = buildSharedCacheKey(options);
  innertubeInstanceCache.delete(cacheKey);
}

export async function getSharedInnertube(options?: {
  lang?: string;
  location?: string;
  retrievePlayer?: boolean;
}): Promise<Innertube> {
  configureYoutubei();
  const lang = options?.lang || 'es';
  const location = options?.location || 'ES';
  const retrievePlayer = options?.retrievePlayer ?? false;
  const cacheKey = buildSharedCacheKey({ lang, location, retrievePlayer });
  const now = Date.now();

  const cached = innertubeInstanceCache.get(cacheKey);
  if (cached && now - cached.createdAt < INNERTUBE_CACHE_TTL_MS) {
    return cached.instance;
  }

  const pending = innertubePendingCache.get(cacheKey);
  if (pending) {
    return pending;
  }

  const promise = createInnertube({
    lang,
    location,
    retrieve_player: retrievePlayer,
  })
    .then((instance) => {
      innertubeInstanceCache.set(cacheKey, { instance, createdAt: Date.now() });
      return instance;
    })
    .finally(() => {
      innertubePendingCache.delete(cacheKey);
    });

  innertubePendingCache.set(cacheKey, promise);
  return promise;
}

export { Innertube, ClientType, YTNodes };
