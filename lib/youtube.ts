import { YouTubeThumbnailItem, TranscriptSegment } from './types';

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Normaliza y extrae el ID de video desde una URL de YouTube (con o sin protocolo,
 * con o sin parámetros adicionales como &si=, &t=, &list=, etc.).
 */
function parseVideoIdFromUrlCandidate(rawInput: string): string | null {
  if (!rawInput) return null;

  let candidate = rawInput.trim();
  // Si el texto viene envuelto o acompañado de espacios, extraer el primer token tipo URL si aplica
  const urlTokenMatch = candidate.match(/((?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)\/[^\s<>"']+)/i);
  if (urlTokenMatch && urlTokenMatch[1]) {
    candidate = urlTokenMatch[1];
  }

  // Intentar decodificar si viene doblemente codificado (por ejemplo desde parámetros URL)
  if (!/youtube\.com|youtu\.be/i.test(candidate) && /%2f|%3a/i.test(candidate)) {
    try {
      candidate = decodeURIComponent(candidate);
    } catch {
      // ignorar
    }
  }

  // Asegurar protocolo para parsear con URL()
  const withProto = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  try {
    const parsed = new URL(withProto);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

    if (host === 'youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      if (seg && YOUTUBE_ID_REGEX.test(seg)) return seg;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      // 1. Parámetro ?v=... o &v=... en cualquier orden de parámetros
      const vParam = parsed.searchParams.get('v') || parsed.searchParams.get('vi');
      if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
        return vParam;
      }

      // 2. Rutas /shorts/ID, /live/ID, /embed/ID, /v/ID, /e/ID
      const pathParts = parsed.pathname.split('/').filter(Boolean);
      if (
        pathParts.length >= 2 &&
        ['shorts', 'live', 'embed', 'v', 'e'].includes(pathParts[0].toLowerCase()) &&
        YOUTUBE_ID_REGEX.test(pathParts[1])
      ) {
        return pathParts[1];
      }

      // 3. Caso enlace /attribution_link?u=/watch?v=...
      const uParam = parsed.searchParams.get('u');
      if (uParam) {
        const nested = parseVideoIdFromUrlCandidate(
          uParam.startsWith('/') ? `https://www.youtube.com${uParam}` : uParam
        );
        if (nested) return nested;
      }
    }
  } catch {
    // Continuar al respaldo con expresiones regulares
  }

  // Respaldo con expresiones regulares (por si el usuario pegó una URL parcial o malformada)
  const patterns = [
    /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)\/(?:watch|attribution_link)\?(?:[^#\s]*?&)?v=([a-zA-Z0-9_-]{11})/i,
    /(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)\/(?:embed|shorts|live|v|e)\/([a-zA-Z0-9_-]{11})/i,
    /(?:https?:\/\/)?youtu\.be\/([a-zA-Z0-9_-]{11})/i,
  ];

  for (const pattern of patterns) {
    const match = candidate.match(pattern);
    if (match && match[1]) {
      return match[1];
    }
  }

  return null;
}

/**
 * Extrae el ID de video de YouTube a partir de cualquier formato de URL soportado (con o sin parámetros &) o ID directo.
 */
export function extractYouTubeVideoId(input: string): string | null {
  if (!input) return null;
  const cleanInput = input.trim();

  // Si ya es un ID de 11 caracteres alfanuméricos directos
  if (YOUTUBE_ID_REGEX.test(cleanInput)) {
    return cleanInput;
  }

  return parseVideoIdFromUrlCandidate(cleanInput);
}

/**
 * Variante pensada para la barra de búsqueda general:
 * - Si el usuario pegó una URL de YouTube, extrae el videoId sin importar parámetros (&si=, &t=, &list=, etc.).
 * - Si pegó un token suelto de 11 caracteres, solo lo trata como ID probable si contiene mayúsculas, dígitos, '-' o '_'
 *   (evitando confundir palabras normales de 11 letras como "programming" o "consultoria").
 */
export function extractYouTubeVideoIdFromSearchQuery(input: string): {
  videoId: string;
  isFromUrl: boolean;
} | null {
  if (!input) return null;
  const cleanInput = input.trim();

  const fromUrl = parseVideoIdFromUrlCandidate(cleanInput);
  if (fromUrl) {
    return { videoId: fromUrl, isFromUrl: true };
  }

  if (YOUTUBE_ID_REGEX.test(cleanInput) && /[A-Z0-9_-]/.test(cleanInput)) {
    return { videoId: cleanInput, isFromUrl: false };
  }

  return null;
}

export const extractVideoId = extractYouTubeVideoId;

/**
 * Genera la estructura completa de miniaturas oficiales para un videoId
 */
export function generateThumbnailItems(videoId: string): {
  maxres: YouTubeThumbnailItem;
  sd: YouTubeThumbnailItem;
  hq: YouTubeThumbnailItem;
  mq: YouTubeThumbnailItem;
  default: YouTubeThumbnailItem;
} {
  return {
    maxres: {
      quality: 'maxres',
      label: 'Máxima Resolución (HD 1080p/720p)',
      url: `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
      width: 1280,
      height: 720,
    },
    sd: {
      quality: 'sd',
      label: 'Resolución Estándar (SD)',
      url: `https://img.youtube.com/vi/${videoId}/sddefault.jpg`,
      width: 640,
      height: 480,
    },
    hq: {
      quality: 'hq',
      label: 'Alta Calidad (HQ)',
      url: `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      width: 480,
      height: 360,
    },
    mq: {
      quality: 'mq',
      label: 'Calidad Media (MQ)',
      url: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
      width: 320,
      height: 180,
    },
    default: {
      quality: 'default',
      label: 'Baja Calidad (Default)',
      url: `https://img.youtube.com/vi/${videoId}/default.jpg`,
      width: 120,
      height: 90,
    },
  };
}

/**
 * Formatea segundos a formato HH:MM:SS o MM:SS
 */
export function formatDuration(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  const minsStr = mins.toString().padStart(2, '0');
  const secsStr = secs.toString().padStart(2, '0');

  if (hrs > 0) {
    return `${hrs}:${minsStr}:${secsStr}`;
  }
  return `${minsStr}:${secsStr}`;
}

/**
 * Convierte una duración en texto (MM:SS o HH:MM:SS) a segundos totales
 */
export function parseDurationTextToSeconds(durationText?: string | null): number {
  if (!durationText || typeof durationText !== 'string') return 0;
  const trimmed = durationText.trim();
  if (!trimmed || /^n\/a$/i.test(trimmed) || /^en vivo$/i.test(trimmed) || /^live$/i.test(trimmed)) {
    return 0;
  }
  const parts = trimmed.split(':').map((p) => parseInt(p.trim(), 10));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

/**
 * Formatea números grandes (vistas, likes) de forma legible
 */
export function formatCompactNumber(numStrOrNum?: string | number): string {
  if (!numStrOrNum) return '0';
  const num = typeof numStrOrNum === 'string' ? parseInt(numStrOrNum.replace(/[^0-9]/g, ''), 10) : numStrOrNum;
  if (isNaN(num)) return numStrOrNum.toString();

  return new Intl.NumberFormat('es-ES', { notation: 'compact', compactDisplay: 'short' }).format(num);
}

/**
 * Convierte segundos a formato de tiempo SRT: 00:01:23,456
 */
function toSrtTime(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = Math.floor(totalSeconds % 60);
  const millis = Math.floor((totalSeconds % 1) * 1000);

  return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
}

/**
 * Convierte segmentos de transcripción a formato estándar de subtítulos SRT
 */
export function segmentsToSrt(segments: TranscriptSegment[]): string {
  return segments
    .map((seg, index) => {
      const start = toSrtTime(seg.start);
      const end = toSrtTime(seg.start + (seg.duration || 2));
      return `${index + 1}\n${start} --> ${end}\n${seg.text.trim()}\n`;
    })
    .join('\n');
}

/**
 * Convierte segmentos de transcripción a formato WebVTT
 */
export function segmentsToVtt(segments: TranscriptSegment[]): string {
  const header = 'WEBVTT\n\n';
  const body = segments
    .map((seg) => {
      const start = toSrtTime(seg.start).replace(',', '.');
      const end = toSrtTime(seg.start + (seg.duration || 2)).replace(',', '.');
      return `${start} --> ${end}\n${seg.text.trim()}\n`;
    })
    .join('\n');
  return header + body;
}

/**
 * Convierte segmentos de transcripción a texto plano limpio (sin marcas de tiempo)
 */
export function segmentsToPlainText(segments: TranscriptSegment[]): string {
  return segments.map((seg) => seg.text.trim()).filter(Boolean).join('\n');
}

/**
 * Convierte segmentos de transcripción a texto legible con marcas de tiempo [MM:SS]
 */
export function segmentsToTimestampedText(segments: TranscriptSegment[]): string {
  return segments
    .map((seg) => `[${formatDuration(seg.start)}] ${seg.text.trim()}`)
    .filter(Boolean)
    .join('\n');
}

/**
 * Formatea fechas de forma determinista para evitar discrepancias de hidratación entre SSR y cliente
 */
export function formatDateSafe(dateInput: string | number | undefined | null): string {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return String(dateInput);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}
