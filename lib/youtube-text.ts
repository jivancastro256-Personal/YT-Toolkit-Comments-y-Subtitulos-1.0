/**
 * Utilidades compartidas para reconstruir enlaces completos en descripciones y
 * comentarios de YouTube (Innertube runs, AttributedText commandRuns y HTML API v3)
 * y tokenizar texto seguro para renderizado interactivo.
 */

export interface RichTextSegment {
  type: 'text' | 'link' | 'timestamp';
  value: string;
  href?: string;
}

const YOUTUBE_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Valida que una URL use exclusivamente http: o https: y no esquemas peligrosos.
 */
export function sanitizeExternalUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Rechazar esquemas inseguros de inmediato
  if (/^(?:javascript|data|vbscript|file):/i.test(trimmed)) {
    return null;
  }

  let candidate = trimmed;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  } else if (candidate.startsWith('/')) {
    candidate = `https://www.youtube.com${candidate}`;
  } else if (!/^https?:\/\//i.test(candidate)) {
    if (/^(?:www\.|m\.|music\.)?[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:[/:?#]|$)/.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return null;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Desenvuelve enlaces intermedios de redirección de YouTube (/redirect?...&q=URL_REAL)
 * devolviendo la URL de destino real validada.
 */
export function unwrapYouTubeRedirectUrl(rawUrl?: string | null): string | null {
  const safe = sanitizeExternalUrl(rawUrl);
  if (!safe) return null;

  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    if (
      (host === 'www.youtube.com' ||
        host === 'youtube.com' ||
        host === 'm.youtube.com' ||
        host === 'music.youtube.com') &&
      parsed.pathname === '/redirect'
    ) {
      const target = parsed.searchParams.get('q');
      if (target) {
        const unwrapped = sanitizeExternalUrl(target);
        if (unwrapped) return unwrapped;
      }
    }
    return safe;
  } catch {
    return safe;
  }
}

/**
 * Determina si un texto visible de run corresponde a una URL (completa o recortada con ... / …)
 * o a texto truncado por YouTube que debe sustituirse por la URL real del endpoint.
 */
function shouldReplaceVisibleRunWithUrl(visibleText: string, resolvedUrl: string): boolean {
  const trimmed = visibleText.trim();
  if (!trimmed) return false;

  // Mantener intactos timestamps (02:15), menciones (@canal) y hashtags (#tema)
  if (/^\d{1,2}:\d{2}(?::\d{2})?$/.test(trimmed)) return false;
  if (/^[@#]/.test(trimmed)) return false;

  // Si YouTube recortó el enlace visualmente con '...' o '…'
  if (trimmed.endsWith('...') || trimmed.endsWith('…')) {
    return true;
  }

  // Si el texto visible ya parece una URL o dominio (ej: http://..., www...., bit.ly/..., youtube.com/...)
  if (
    /^https?:\/\//i.test(trimmed) ||
    /^www\./i.test(trimmed) ||
    /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+\//.test(trimmed)
  ) {
    // Evitar sustituir un dominio completamente distinto si la URL resuelta apunta a YouTube interno sin relación,
    // pero en redirecciones o enlaces directos siempre usar la URL completa resuelta.
    return resolvedUrl.length >= trimmed.length || trimmed.includes('...');
  }

  return false;
}

/**
 * Extrae una URL resoluble desde un NavigationEndpoint o un nodo raw de onTap/navigationEndpoint de YouTube.
 */
export function resolveEndpointUrl(endpointOrCommand: any): string | null {
  if (!endpointOrCommand || typeof endpointOrCommand !== 'object') return null;

  const candidates: Array<string | undefined | null> = [];

  // 1. Formato NavigationEndpoint de youtubei.js
  if (typeof endpointOrCommand.toURL === 'function') {
    try {
      const u = endpointOrCommand.toURL();
      if (u) candidates.push(u);
    } catch {
      // ignorar
    }
  }

  const payload = endpointOrCommand.payload;
  if (payload && typeof payload === 'object') {
    if (typeof payload.url === 'string') candidates.push(payload.url);
    if (typeof payload.urlEndpoint?.url === 'string') candidates.push(payload.urlEndpoint.url);
    if (typeof payload.videoId === 'string' && YOUTUBE_VIDEO_ID_RE.test(payload.videoId)) {
      const t = payload.startTimeSeconds ? `&t=${payload.startTimeSeconds}s` : '';
      candidates.push(`https://www.youtube.com/watch?v=${payload.videoId}${t}`);
    }
    if (typeof payload.canonicalBaseUrl === 'string') {
      candidates.push(`https://www.youtube.com${payload.canonicalBaseUrl.startsWith('/') ? '' : '/'}${payload.canonicalBaseUrl}`);
    }
  }

  if (typeof endpointOrCommand.metadata?.url === 'string') {
    candidates.push(endpointOrCommand.metadata.url);
  }

  // 2. Formato crudo de ytInitialData / commandRuns.onTap
  const inner =
    endpointOrCommand.innertubeCommand ||
    endpointOrCommand.command ||
    endpointOrCommand;

  if (inner && typeof inner === 'object') {
    if (typeof inner.urlEndpoint?.url === 'string') {
      candidates.push(inner.urlEndpoint.url);
    }
    if (typeof inner.watchEndpoint?.videoId === 'string' && YOUTUBE_VIDEO_ID_RE.test(inner.watchEndpoint.videoId)) {
      const t = inner.watchEndpoint.startTimeSeconds
        ? `&t=${inner.watchEndpoint.startTimeSeconds}s`
        : '';
      candidates.push(`https://www.youtube.com/watch?v=${inner.watchEndpoint.videoId}${t}`);
    }
    if (typeof inner.browseEndpoint?.canonicalBaseUrl === 'string') {
      const base = inner.browseEndpoint.canonicalBaseUrl;
      candidates.push(`https://www.youtube.com${base.startsWith('/') ? '' : '/'}${base}`);
    }
    if (typeof inner.commandMetadata?.webCommandMetadata?.url === 'string') {
      candidates.push(inner.commandMetadata.webCommandMetadata.url);
    }
  }

  for (const raw of candidates) {
    const unwrapped = unwrapYouTubeRedirectUrl(raw);
    if (unwrapped) return unwrapped;
  }

  return null;
}

/**
 * Reconstruye texto completo desde un objeto Text de youtubei.js preservando URLs completas
 * de sus runs/endpoints en lugar del texto recortado visualmente ('...').
 */
export function extractFullTextFromInnertubeText(textNode: any): string {
  if (!textNode) return '';
  if (typeof textNode === 'string') return textNode;

  const runs = Array.isArray(textNode.runs) ? textNode.runs : null;
  if (runs && runs.length > 0) {
    return runs
      .map((run: any) => {
        const visible = typeof run?.text === 'string' ? run.text : String(run?.toString?.() ?? '');
        if (!visible) return '';

        const resolvedUrl = resolveEndpointUrl(run?.endpoint || run?.navigationEndpoint);
        if (resolvedUrl && shouldReplaceVisibleRunWithUrl(visible, resolvedUrl)) {
          // Conservar espacios iniciales/finales que pudiera incluir el run
          const leading = visible.match(/^\s*/)?.[0] || '';
          const trailing = visible.match(/\s*$/)?.[0] || '';
          return `${leading}${resolvedUrl}${trailing}`;
        }
        return visible;
      })
      .join('');
  }

  if (typeof textNode.text === 'string') return textNode.text;
  if (typeof textNode.simpleText === 'string') return textNode.simpleText;
  if (typeof textNode.toString === 'function') {
    const s = textNode.toString();
    return s === 'N/A' ? '' : s;
  }
  return '';
}

/**
 * Reconstruye texto completo desde un objeto AttributedText de YouTube (content + commandRuns)
 * sustituyendo enlaces truncados por la URL real contenida en commandRuns.onTap.
 */
export function extractFullTextFromAttributedText(attributed: any): string {
  if (!attributed) return '';
  if (typeof attributed === 'string') return attributed;

  const content = typeof attributed.content === 'string' ? attributed.content : '';
  if (!content) return '';

  const commandRuns = Array.isArray(attributed.commandRuns) ? attributed.commandRuns : [];
  if (commandRuns.length === 0) return content;

  const validRuns = commandRuns
    .filter(
      (r: any) =>
        typeof r?.startIndex === 'number' &&
        typeof r?.length === 'number' &&
        r.length > 0 &&
        r.startIndex >= 0 &&
        r.startIndex < content.length
    )
    .sort((a: any, b: any) => a.startIndex - b.startIndex);

  if (validRuns.length === 0) return content;

  let cursor = 0;
  let out = '';

  for (const run of validRuns) {
    if (run.startIndex < cursor) continue;
    if (run.startIndex > cursor) {
      out += content.slice(cursor, run.startIndex);
    }
    const end = Math.min(content.length, run.startIndex + run.length);
    const segment = content.slice(run.startIndex, end);
    const resolvedUrl = resolveEndpointUrl(run.onTap);
    if (resolvedUrl && shouldReplaceVisibleRunWithUrl(segment, resolvedUrl)) {
      const leading = segment.match(/^\s*/)?.[0] || '';
      const trailing = segment.match(/\s*$/)?.[0] || '';
      out += `${leading}${resolvedUrl}${trailing}`;
    } else {
      out += segment;
    }
    cursor = end;
  }

  if (cursor < content.length) {
    out += content.slice(cursor);
  }

  return out;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&nbsp;/gi, ' ');
}

/**
 * Extrae texto plano con URLs completas desde el HTML `textDisplay` de YouTube Data API v3,
 * preservando el atributo href real en lugar del texto truncado visible dentro de <a>...</a>.
 */
export function extractTextFromYtApiHtml(html?: string | null): string {
  if (!html || typeof html !== 'string') return '';

  const withNewlines = html.replace(/<br\s*\/?>/gi, '\n');

  const withFullLinks = withNewlines.replace(
    /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_fullMatch, rawHref: string, innerHtml: string) => {
      const decodedHref = decodeHtmlEntities(rawHref);
      const innerText = decodeHtmlEntities(innerHtml.replace(/<[^>]+>/g, '')).trim();
      const resolvedUrl = unwrapYouTubeRedirectUrl(decodedHref);
      if (resolvedUrl && shouldReplaceVisibleRunWithUrl(innerText, resolvedUrl)) {
        return resolvedUrl;
      }
      return innerText;
    }
  );

  return decodeHtmlEntities(withFullLinks.replace(/<[^>]+>/g, '')).trim();
}

/**
 * Separa un texto en segmentos de texto plano, URLs limpias (sin puntuación final suelta)
 * y marcas de tiempo (opcional).
 */
export function tokenizeYouTubeText(
  text: string,
  options: { detectTimestamps?: boolean } = {}
): RichTextSegment[] {
  if (!text) return [];

  const urlRegex = /(https?:\/\/[^\s<>"']+|www\.[^\s<>"']+)/gi;
  const segments: RichTextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = urlRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      pushPlainOrTimestampSegments(
        text.slice(lastIndex, match.index),
        segments,
        options.detectTimestamps
      );
    }

    let rawToken = match[0];
    let trailing = '';

    // Limpiar puntuación final común (.,;:!?"') cuando no forma parte de un paréntesis balanceado
    while (rawToken.length > 0) {
      const lastChar = rawToken[rawToken.length - 1];
      if (/[.,;:!?'"\]>]/.test(lastChar)) {
        trailing = lastChar + trailing;
        rawToken = rawToken.slice(0, -1);
      } else if (lastChar === ')') {
        const openCount = (rawToken.match(/\(/g) || []).length;
        const closeCount = (rawToken.match(/\)/g) || []).length;
        if (closeCount > openCount) {
          trailing = lastChar + trailing;
          rawToken = rawToken.slice(0, -1);
        } else {
          break;
        }
      } else {
        break;
      }
    }

    const safeHref = unwrapYouTubeRedirectUrl(rawToken);
    if (safeHref) {
      segments.push({
        type: 'link',
        value: rawToken,
        href: safeHref,
      });
    } else {
      pushPlainOrTimestampSegments(rawToken, segments, options.detectTimestamps);
    }

    if (trailing) {
      pushPlainOrTimestampSegments(trailing, segments, options.detectTimestamps);
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    pushPlainOrTimestampSegments(text.slice(lastIndex), segments, options.detectTimestamps);
  }

  return segments;
}

export interface VideoChapter {
  timeText: string;
  seconds: number;
  title: string;
}

/**
 * Convierte una marca de tiempo ('00:00', '05:30', '1:12:05') en segundos totales.
 * Devuelve null si el formato no es una marca de tiempo válida.
 */
export function parseTimestampToSeconds(rawTimestamp?: string | null): number | null {
  if (!rawTimestamp || typeof rawTimestamp !== 'string') return null;
  const clean = rawTimestamp.trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;

  if (match[3] !== undefined) {
    const hours = parseInt(match[1], 10);
    const mins = parseInt(match[2], 10);
    const secs = parseInt(match[3], 10);
    if (mins >= 60 || secs >= 60) return null;
    return hours * 3600 + mins * 60 + secs;
  }

  const mins = parseInt(match[1], 10);
  const secs = parseInt(match[2], 10);
  if (secs >= 60) return null;
  return mins * 60 + secs;
}

/**
 * Extrae el índice de capítulos cuando la descripción contiene 2 o más líneas
 * con marcas de tiempo (ej: "00:00 Introducción", "05:30 - Módulo 1", "Módulo 2 (12:10)").
 * Si no hay capítulos reales, devuelve un arreglo vacío.
 */
export function extractChaptersFromDescription(description?: string | null): VideoChapter[] {
  if (!description || typeof description !== 'string') return [];

  const chapters: VideoChapter[] = [];
  const seenSeconds = new Set<number>();
  const lines = description.split(/\r?\n/);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // 1. Marca de tiempo al inicio (opcionalmente tras viñetas como '-', '•', '1.')
    const leadingMatch = line.match(
      /^(?:[-•*▪▸►➤]|\d+[.)])?\s*[(\[]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?(?:\s*[-–—|:•.]\s*|\s+)(.+)$/
    );

    let timeText: string | null = null;
    let rawTitle = '';

    if (leadingMatch) {
      timeText = leadingMatch[1];
      rawTitle = leadingMatch[2];
    } else {
      // 2. Marca de tiempo al final de la línea (ej: "Módulo 1 - 05:30" o "Introducción (00:00)")
      const trailingMatch = line.match(
        /^(.+?)(?:\s*[-–—|:•]\s*|\s+)[(\[]?(\d{1,2}:\d{2}(?::\d{2})?)[)\]]?$/
      );
      if (trailingMatch) {
        timeText = trailingMatch[2];
        rawTitle = trailingMatch[1];
      }
    }

    if (!timeText) continue;
    const seconds = parseTimestampToSeconds(timeText);
    if (seconds === null) continue;

    const cleanTitle = rawTitle
      .replace(/^[-–—|:•.\s]+/, '')
      .replace(/[-–—|:•.\s]+$/, '')
      .trim();
    if (!cleanTitle) continue;

    // Evitar confundir URLs o rangos horarios con capítulos
    if (/https?:\/\//i.test(cleanTitle) && cleanTitle.startsWith('http')) continue;

    if (!seenSeconds.has(seconds)) {
      seenSeconds.add(seconds);
      chapters.push({
        timeText,
        seconds,
        title: cleanTitle,
      });
    }
  }

  // Solo considerarlo índice/capítulos si hay al menos 2 marcas reales
  return chapters.length >= 2 ? chapters : [];
}

function pushPlainOrTimestampSegments(
  chunk: string,
  target: RichTextSegment[],
  detectTimestamps?: boolean
) {
  if (!chunk) return;
  if (!detectTimestamps) {
    target.push({ type: 'text', value: chunk });
    return;
  }

  const tsRegex = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;
  let cursor = 0;
  let m: RegExpExecArray | null;
  while ((m = tsRegex.exec(chunk)) !== null) {
    const validSeconds = parseTimestampToSeconds(m[1]);
    if (validSeconds === null) continue;
    if (m.index > cursor) {
      target.push({ type: 'text', value: chunk.slice(cursor, m.index) });
    }
    target.push({ type: 'timestamp', value: m[1] });
    cursor = m.index + m[0].length;
  }
  if (cursor < chunk.length) {
    target.push({ type: 'text', value: chunk.slice(cursor) });
  }
}
