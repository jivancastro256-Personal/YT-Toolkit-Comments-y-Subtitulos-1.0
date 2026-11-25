import { Innertube, ClientType, Log, Parser, YTNodes } from 'youtubei.js';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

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

export { Innertube, ClientType, YTNodes };
