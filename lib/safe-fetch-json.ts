import { recordAppError } from './error-logger';

/**
 * Lee una respuesta fetch de forma segura evitando errores crudos del tipo
 * `Unexpected token '<', "<!doctype "... is not valid JSON` cuando un proxy
 * o ruta del servidor devuelve HTML (p. ej. timeout 504, 502 o error HTML 500).
 * Además registra automáticamente cualquier error HTTP o de formato en Registro de errores.
 */
export async function readApiJson<T = Record<string, any>>(
  res: Response,
  contextLabel = 'La solicitud'
): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  const rawText = await res.text();

  if (!rawText.trim()) {
    if (!res.ok) {
      const msg = `${contextLabel}: el servidor devolvió una respuesta vacía (HTTP ${res.status}).`;
      void recordAppError({
        source: contextLabel,
        errorCode: `HTTP-${res.status}`,
        message: msg,
        details: `URL: ${res.url || 'desconocida'}`,
      });
      throw new Error(msg);
    }
    return {} as T;
  }

  try {
    const parsed = JSON.parse(rawText) as T & { error?: string };
    if (!res.ok) {
      void recordAppError({
        source: contextLabel,
        errorCode: `HTTP-${res.status}`,
        message: parsed?.error || `${contextLabel}: error HTTP ${res.status}`,
        details: `URL: ${res.url || 'desconocida'}\nPayload: ${rawText.slice(0, 1200)}`,
      });
    }
    return parsed as T;
  } catch {
    const looksLikeHtml =
      contentType.includes('text/html') || /^\s*<!doctype|^\s*<html/i.test(rawText);

    if (looksLikeHtml) {
      if (res.status === 504 || res.status === 502 || res.status === 408) {
        const msg = `${contextLabel}: la operación tardó más del tiempo permitido por el servidor proxy (HTTP ${res.status}). Prueba de nuevo o cambia a un modelo más rápido.`;
        void recordAppError({
          source: contextLabel,
          errorCode: `HTTP-${res.status}`,
          message: msg,
          details: `Respuesta HTML del proxy (${rawText.slice(0, 400)})`,
        });
        throw new Error(msg);
      }
      const msg = `${contextLabel}: el servidor devolvió una página HTML (HTTP ${res.status}) en lugar de JSON. Recarga la página o verifica el enlace/archivo e intenta nuevamente.`;
      void recordAppError({
        source: contextLabel,
        errorCode: `HTTP-${res.status}`,
        message: msg,
        details: `Respuesta HTML recibida (${rawText.slice(0, 400)})`,
      });
      throw new Error(msg);
    }

    const msg = `${contextLabel}: respuesta no válida del servidor (HTTP ${res.status}).`;
    void recordAppError({
      source: contextLabel,
      errorCode: `JSON-${res.status}`,
      message: msg,
      details: rawText.slice(0, 600),
    });
    throw new Error(msg);
  }
}
