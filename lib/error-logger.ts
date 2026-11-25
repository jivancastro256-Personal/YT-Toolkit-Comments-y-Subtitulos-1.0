import { getContentRepository } from './repository';
import { AppErrorLogRecord } from './types';

export const APP_ERROR_EVENT = 'yt-toolkit-app-error-logged';

let lastSignature = '';
let lastTimestamp = 0;

export async function recordAppError(params: {
  source: string;
  errorCode?: string;
  message: string;
  details?: string;
}): Promise<AppErrorLogRecord | null> {
  if (typeof window === 'undefined') return null;

  const cleanMsg = (params.message || 'Error desconocido').trim().slice(0, 600);
  const cleanSource = (params.source || 'Aplicación').trim().slice(0, 120);
  const signature = `${cleanSource}:${cleanMsg}`;
  const now = Date.now();

  // Evitar duplicados exactos en ráfaga (< 1500 ms)
  if (signature === lastSignature && now - lastTimestamp < 1500) {
    return null;
  }
  lastSignature = signature;
  lastTimestamp = now;

  try {
    const saved = await getContentRepository().logAppError({
      errorCode: (params.errorCode || 'ERR-APP').trim().slice(0, 40),
      source: cleanSource,
      message: cleanMsg,
      details: params.details ? params.details.slice(0, 4000) : undefined,
      timestamp: now,
    });
    window.dispatchEvent(new CustomEvent(APP_ERROR_EVENT, { detail: saved }));
    return saved;
  } catch {
    return null;
  }
}
