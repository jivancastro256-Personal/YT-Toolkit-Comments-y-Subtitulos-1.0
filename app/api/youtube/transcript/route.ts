import { NextRequest, NextResponse } from 'next/server';
import {
  listLanguages,
  fetchTranscript,
  YoutubeTranscriptDisabledError,
  YoutubeTranscriptVideoUnavailableError,
  YoutubeTranscriptInvalidVideoIdError,
} from 'youtube-transcript-plus';
import { configureYoutubei, createInnertube, ClientType } from '@/lib/youtubei';
import { AvailableCaptionTrack, TranscriptSegment, VideoTranscript } from '@/lib/types';

export const maxDuration = 60;

// ============================================================================
// Cache en memoria para instancias saludables de Invidious
// ============================================================================
const STATIC_CAPTION_HOSTS = [
  'https://yt.chocolatemoo53.com',
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://invidious.tiekoetter.com',
];

const STATIC_LIST_HOSTS = [
  'https://inv.nadeko.net',
  'https://invidious.nerdvpn.de',
  'https://yt.chocolatemoo53.com',
];

let cachedDynamicHosts: string[] = [];
let lastHostsFetchAt = 0;

async function getDynamicInvidiousHosts(): Promise<string[]> {
  const now = Date.now();
  if (cachedDynamicHosts.length > 0 && now - lastHostsFetchAt < 10 * 60 * 1000) {
    return cachedDynamicHosts;
  }

  try {
    const res = await fetch('https://api.invidious.io/instances.json?sort_by=health', {
      signal: AbortSignal.timeout(4000),
      headers: { 'User-Agent': 'Mozilla/5.0' },
    });
    if (res.ok) {
      const json = (await res.json()) as Array<[string, { type?: string; api?: boolean; uri?: string }]>;
      const uris = json
        .filter(([, meta]) => meta?.type === 'https' && meta?.uri?.startsWith('https://'))
        .map(([, meta]) => meta.uri!.replace(/\/$/, ''));
      if (uris.length > 0) {
        cachedDynamicHosts = uris;
        lastHostsFetchAt = now;
        return uris;
      }
    }
  } catch {
    // Usar lista estática si api.invidious.io no responde
  }

  return [];
}

function uniqueUrls(urls: string[]): string[] {
  return Array.from(new Set(urls.map((u) => u.replace(/\/$/, ''))));
}

// ============================================================================
// Decodificación HTML y parsers de WebVTT / XML
// ============================================================================
function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)));
}

function parseTimestampToSeconds(ts: string): number {
  const clean = ts.trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return (
      parseInt(parts[0], 10) * 3600 +
      parseInt(parts[1], 10) * 60 +
      parseFloat(parts[2])
    );
  }
  if (parts.length === 2) {
    return parseInt(parts[0], 10) * 60 + parseFloat(parts[1]);
  }
  return parseFloat(clean) || 0;
}

/**
 * Parser robusto de WebVTT (y SRT) que limpia etiquetas karaoke (<c>, timestamps inline)
 * y deduplica las líneas deslizantes características del reconocimiento automático (ASR) de YouTube.
 */
function parseWebVttOrSrt(vttText: string): TranscriptSegment[] {
  const normalized = vttText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const segments: TranscriptSegment[] = [];
  let lastLine = '';

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;

    const timeLine = lines[timeIdx];
    const match = timeLine.match(
      /(\d{1,2}:?\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3})\s*-->\s*(\d{1,2}:?\d{2}:\d{2}[.,]\d{3}|\d{1,2}:\d{2}[.,]\d{3})/
    );
    if (!match) continue;

    const start = parseTimestampToSeconds(match[1]);
    const end = parseTimestampToSeconds(match[2]);
    const duration = Math.max(0, end - start);

    // YouTube ASR inserta cues congelados de ~0.01s entre líneas; omitirlos evita duplicados
    if (duration > 0 && duration <= 0.05) {
      continue;
    }

    const rawTextLines = lines
      .slice(timeIdx + 1)
      .map((l) =>
        decodeHtmlEntities(l)
          .replace(/<[^>]+>/g, '')
          .replace(/\s+/g, ' ')
          .trim()
      )
      .filter(Boolean);

    if (rawTextLines.length === 0) continue;

    // Eliminar la primera línea si coincide exactamente con la última emitida (efecto rolling ASR)
    let dedupedLines = rawTextLines;
    if (lastLine && rawTextLines[0] === lastLine) {
      dedupedLines = rawTextLines.slice(1);
    }
    if (dedupedLines.length === 0) continue;

    const cleanText = dedupedLines.join(' ').replace(/\s+/g, ' ').trim();
    if (!cleanText || cleanText === lastLine) continue;

    lastLine = dedupedLines[dedupedLines.length - 1];
    segments.push({
      start: Number(start.toFixed(2)),
      duration: Number((duration || 2).toFixed(2)),
      text: cleanText,
    });
  }

  return segments;
}

function parseTimedTextXml(xmlText: string): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  const regex = /<text\s+start="([\d.]+)"(?:\s+dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/g;
  let match;

  while ((match = regex.exec(xmlText)) !== null) {
    const start = parseFloat(match[1]);
    const duration = match[2] ? parseFloat(match[2]) : 2;
    const text = decodeHtmlEntities(match[3])
      .replace(/<[^>]+>/g, '')
      .replace(/[\r\n]+/g, ' ')
      .trim();
    if (text) {
      segments.push({
        start: Number(start.toFixed(2)),
        duration: Number(duration.toFixed(2)),
        text,
      });
    }
  }

  return segments;
}

// ============================================================================
// Descubrimiento multi-estrategia de pistas e idiomas disponibles
// ============================================================================
function markOriginalAndSort(tracks: AvailableCaptionTrack[]): AvailableCaptionTrack[] {
  if (tracks.length === 0) return [];

  // Deduplicar por (languageCode + isAutoGenerated + languageName)
  const seen = new Set<string>();
  const unique: AvailableCaptionTrack[] = [];
  for (const t of tracks) {
    const key = `${t.languageCode.toLowerCase()}::${t.isAutoGenerated ? 'asr' : 'manual'}::${(t.label || t.languageName).toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push({ ...t });
    }
  }

  // Determinar idioma original:
  // En YouTube, si existe una pista ASR, su idioma suele corresponder al audio original del video.
  const asrTrack = unique.find((t) => t.isAutoGenerated);
  const manualMatchingAsr = asrTrack
    ? unique.find(
        (t) =>
          !t.isAutoGenerated &&
          t.languageCode.split('-')[0].toLowerCase() ===
            asrTrack.languageCode.split('-')[0].toLowerCase()
      )
    : undefined;
  const originalCandidate = manualMatchingAsr || unique.find((t) => !t.isAutoGenerated) || asrTrack || unique[0];

  for (const t of unique) {
    t.isOriginal =
      t.languageCode === originalCandidate.languageCode &&
      t.isAutoGenerated === originalCandidate.isAutoGenerated &&
      (t.label || t.languageName) === (originalCandidate.label || originalCandidate.languageName);
  }

  // Ordenar: original primero, luego manuales, luego auto-generados
  unique.sort((a, b) => {
    if (a.isOriginal && !b.isOriginal) return -1;
    if (!a.isOriginal && b.isOriginal) return 1;
    if (!a.isAutoGenerated && b.isAutoGenerated) return -1;
    if (a.isAutoGenerated && !b.isAutoGenerated) return 1;
    return a.languageName.localeCompare(b.languageName);
  });

  return unique;
}

/**
 * Decodifica el protobuf base64 de serializedTranscriptRequestParams para extraer kind (asr) y langCode
 */
function parseAndroidTranscriptParams(serializedParams: string): {
  languageCode: string;
  isAutoGenerated: boolean;
} {
  try {
    const outer = Buffer.from(decodeURIComponent(serializedParams), 'base64').toString('utf8');
    // El segundo campo protobuf contiene otro base64 (ej. CgNhc3ISAmVuGgA%3D)
    const innerMatch = outer.match(/[A-Za-z0-9+/=_%]{8,}/g);
    if (innerMatch) {
      for (const candidate of innerMatch) {
        const decodedInner = Buffer.from(decodeURIComponent(candidate), 'base64').toString('utf8');
        const isAsr = decodedInner.includes('asr');
        // Buscar código ISO 2-3 letras o BCP-47 (ej. en, es, pt-BR)
        const langMatch = decodedInner.match(/\b([a-z]{2,3}(?:-[A-Za-z]{2,4})?)\b/g);
        const filteredLang = langMatch?.find((l) => l !== 'asr');
        if (filteredLang) {
          return { languageCode: filteredLang, isAutoGenerated: isAsr };
        }
      }
    }
  } catch {
    // fallback silencioso
  }
  return { languageCode: 'und', isAutoGenerated: false };
}

async function fetchLanguagesViaInvidious(videoId: string): Promise<AvailableCaptionTrack[]> {
  const dynamicHosts = await getDynamicInvidiousHosts();
  const hosts = uniqueUrls([...STATIC_LIST_HOSTS, ...dynamicHosts]).slice(0, 4);

  for (const host of hosts) {
    try {
      const res = await fetch(`${host}/api/v1/captions/${videoId}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(3500),
      });
      if (!res.ok) continue;
      const data = await res.json().catch(() => null);
      const captions = data?.captions;
      if (Array.isArray(captions) && captions.length > 0) {
        return captions.map((c: any) => {
          const label = String(c.label || c.languageCode || 'Idioma');
          const isAuto = /auto-generated|automático|generado automáticamente|\(asr\)/i.test(label);
          return {
            languageCode: String(c.languageCode || 'und'),
            languageName: label,
            label,
            isAutoGenerated: isAuto,
            isTranslatable: true,
          };
        });
      }
    } catch {
      // Probar siguiente host
    }
  }

  return [];
}

async function fetchLanguagesViaAndroidNext(videoId: string): Promise<AvailableCaptionTrack[]> {
  try {
    configureYoutubei();
    const yt = await createInnertube({
      client_type: ClientType.ANDROID,
      retrieve_player: false,
      generate_session_locally: true,
    });
    const nextRes = await yt.actions.execute('/next', { videoId });
    const panels = (nextRes.data as any)?.engagementPanels || [];
    const transcriptPanel = panels.find(
      (p: any) =>
        p?.engagementPanelSectionListRenderer?.panelIdentifier ===
        'engagement-panel-searchable-transcript'
    );
    if (!transcriptPanel) return [];

    const options: AvailableCaptionTrack[] = [];
    const walk = (node: unknown) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      const obj = node as Record<string, any>;
      if (obj.trackSelectionSheetOptionModel) {
        const model = obj.trackSelectionSheetOptionModel;
        const label = model?.listOption?.attributedOptionText?.content;
        const serializedParams =
          obj?.serializedTranscriptRequestParams ||
          JSON.stringify(obj).match(/"serializedTranscriptRequestParams":"([^"]+)"/)?.[1];
        if (label) {
          const parsed = serializedParams
            ? parseAndroidTranscriptParams(serializedParams)
            : { languageCode: 'und', isAutoGenerated: /auto-generated/i.test(label) };
          const isAuto =
            parsed.isAutoGenerated || /auto-generated|automático/i.test(label);
          options.push({
            languageCode: parsed.languageCode !== 'und' ? parsed.languageCode : inferLangCodeFromLabel(label),
            languageName: label,
            label,
            isAutoGenerated: isAuto,
            isTranslatable: true,
          });
        }
        return;
      }
      for (const v of Object.values(obj)) {
        walk(v);
      }
    };

    walk(transcriptPanel);
    return options;
  } catch {
    return [];
  }
}

function inferLangCodeFromLabel(label: string): string {
  const lower = label.toLowerCase();
  if (lower.includes('spanish') || lower.includes('español')) return 'es';
  if (lower.includes('english') || lower.includes('inglés')) return 'en';
  if (lower.includes('french') || lower.includes('francés')) return 'fr';
  if (lower.includes('portuguese') || lower.includes('portugués')) return 'pt';
  if (lower.includes('italian') || lower.includes('italiano')) return 'it';
  if (lower.includes('russian') || lower.includes('ruso')) return 'ru';
  if (lower.includes('german') || lower.includes('alemán')) return 'de';
  if (lower.includes('japanese') || lower.includes('japonés')) return 'ja';
  if (lower.includes('korean') || lower.includes('coreano')) return 'ko';
  if (lower.includes('chinese') || lower.includes('chino')) return 'zh';
  if (lower.includes('arabic') || lower.includes('árabe')) return 'ar';
  return 'und';
}

async function getAvailableCaptionTracks(videoId: string): Promise<AvailableCaptionTrack[]> {
  // 1. Intentar Invidious + ANDROID /next primero (muy rápidos y no bloqueados en GCP)
  const [invTracks, androidTracks] = await Promise.all([
    fetchLanguagesViaInvidious(videoId),
    fetchLanguagesViaAndroidNext(videoId),
  ]);

  const combined = [...invTracks, ...androidTracks];
  if (combined.length > 0) {
    return markOriginalAndSort(combined);
  }

  // 2. Fallback a youtube-transcript-plus (útil en entornos no bloqueados por IP)
  try {
    const rawTracks = await Promise.race([
      listLanguages(videoId),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('timeout')), 3500)
      ),
    ]);
    if (Array.isArray(rawTracks) && rawTracks.length > 0) {
      return markOriginalAndSort(
        rawTracks.map((track) => ({
          languageCode: track.languageCode || 'unknown',
          languageName: track.languageName || track.languageCode || 'Idioma',
          label: track.languageName || track.languageCode || 'Idioma',
          isAutoGenerated: Boolean(track.isAutoGenerated),
          isTranslatable: (track as any).isTranslatable ?? true,
        }))
      );
    }
  } catch {
    // Continuar
  }

  return [];
}

// ============================================================================
// Extracción de segmentos de subtítulos con múltiples estrategias
// ============================================================================
function pickBestTrack(
  tracks: AvailableCaptionTrack[],
  requestedLang?: string,
  requestedLabel?: string,
  requestedKind?: string
): AvailableCaptionTrack | undefined {
  if (tracks.length === 0) return undefined;

  if (requestedLabel) {
    const exactLabel = tracks.find(
      (t) =>
        (t.label || t.languageName).toLowerCase() === requestedLabel.toLowerCase()
    );
    if (exactLabel) return exactLabel;
  }

  if (requestedLang) {
    const normReq = requestedLang.toLowerCase();
    const baseReq = normReq.split('-')[0];

    const matchingLang = tracks.filter(
      (t) =>
        t.languageCode.toLowerCase() === normReq ||
        t.languageCode.split('-')[0].toLowerCase() === baseReq
    );

    if (matchingLang.length > 0) {
      if (requestedKind === 'asr') {
        return matchingLang.find((t) => t.isAutoGenerated) || matchingLang[0];
      }
      if (requestedKind === 'manual') {
        return matchingLang.find((t) => !t.isAutoGenerated) || matchingLang[0];
      }
      return matchingLang.find((t) => !t.isAutoGenerated) || matchingLang[0];
    }
  }

  return (
    tracks.find((t) => t.isOriginal) ||
    tracks.find((t) => !t.isAutoGenerated) ||
    tracks[0]
  );
}

async function fetchVttFromInvidious(
  videoId: string,
  track: AvailableCaptionTrack
): Promise<TranscriptSegment[]> {
  const dynamicHosts = await getDynamicInvidiousHosts();
  const hosts = uniqueUrls([...STATIC_CAPTION_HOSTS, ...dynamicHosts]).slice(0, 4);

  const labelCandidate = track.label || track.languageName;
  const labelsToTry = Array.from(
    new Set(
      [
        labelCandidate,
        track.isAutoGenerated && !labelCandidate.toLowerCase().includes('auto-generated')
          ? `${labelCandidate} (auto-generated)`
          : '',
      ].filter(Boolean)
    )
  );

  for (const host of hosts) {
    for (const lbl of labelsToTry) {
      try {
        const url = `${host}/api/v1/captions/${videoId}?label=${encodeURIComponent(lbl)}`;
        const res = await fetch(url, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (!res.ok) continue;
        const body = await res.text();
        if (body && body.includes('-->')) {
          const parsed = parseWebVttOrSrt(body);
          if (parsed.length > 0) {
            return parsed;
          }
        }
        if (body && body.includes('<text')) {
          const parsedXml = parseTimedTextXml(body);
          if (parsedXml.length > 0) {
            return parsedXml;
          }
        }
      } catch {
        // Probar siguiente combinación
      }
    }

    // Intentar también por parámetro lang si el host lo soporta
    if (track.languageCode && track.languageCode !== 'und') {
      try {
        const url = `${host}/api/v1/captions/${videoId}?lang=${encodeURIComponent(track.languageCode)}`;
        const res = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0' },
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const body = await res.text();
          if (body && body.includes('-->')) {
            const parsed = parseWebVttOrSrt(body);
            if (parsed.length > 0) return parsed;
          }
        }
      } catch {
        // Continuar
      }
    }
  }

  return [];
}

// ============================================================================
// Traducción por lotes conservando sincronización 1:1 de marcas de tiempo
// ============================================================================
async function translateBatchWithGtx(
  texts: string[],
  targetLang: string,
  sourceLang?: string
): Promise<string[]> {
  if (texts.length === 0) return [];

  const CHUNK_SIZE = 40;
  const results: string[] = new Array(texts.length);

  // Procesar en lotes con concurrencia controlada de 3
  const chunks: Array<{ startIdx: number; items: string[] }> = [];
  for (let i = 0; i < texts.length; i += CHUNK_SIZE) {
    chunks.push({ startIdx: i, items: texts.slice(i, i + CHUNK_SIZE) });
  }

  const CONCURRENCY = 3;
  for (let c = 0; c < chunks.length; c += CONCURRENCY) {
    const group = chunks.slice(c, c + CONCURRENCY);
    await Promise.all(
      group.map(async ({ startIdx, items }) => {
        const payload = items.map((t, idx) => `[[${idx}]] ${t}`).join('\n');
        const sl = sourceLang && sourceLang !== 'und' ? sourceLang.split('-')[0] : 'auto';
        const res = await fetch(
          `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(targetLang)}&dt=t`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              'User-Agent': 'Mozilla/5.0',
            },
            body: new URLSearchParams({ q: payload }),
            signal: AbortSignal.timeout(10000),
          }
        );

        if (!res.ok) {
          throw new Error(`HTTP ${res.status} al traducir`);
        }

        const data = await res.json();
        const combined = Array.isArray(data?.[0])
          ? data[0].map((part: any) => part?.[0] || '').join('')
          : '';

        // Extraer por marcador [[idx]]
        const parsedMap = new Map<number, string>();
        const markerRegex = /\[\[(\d+)\]\]\s*([\s\S]*?)(?=\[\[\d+\]\]|$)/g;
        let m;
        while ((m = markerRegex.exec(combined)) !== null) {
          const idx = parseInt(m[1], 10);
          const val = m[2].replace(/\s+/g, ' ').trim();
          if (!isNaN(idx) && val) {
            parsedMap.set(idx, val);
          }
        }

        // Fallback por líneas si algún marcador faltó
        const fallbackLines = combined.split('\n').map((l: string) => l.replace(/^\[\[\d+\]\]\s*/, '').trim());

        for (let i = 0; i < items.length; i++) {
          results[startIdx + i] = parsedMap.get(i) || fallbackLines[i] || items[i];
        }
      })
    );
  }

  return results;
}

// ============================================================================
// HANDLER GET: Consultar idiomas o extraer subtítulos de un video
// ============================================================================
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId');
  const action = searchParams.get('action');
  const lang = searchParams.get('lang') || undefined;
  const label = searchParams.get('label') || undefined;
  const kind = searchParams.get('kind') || undefined; // 'manual' | 'asr'

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado (debe ser de 11 caracteres).' },
      { status: 400 }
    );
  }

  // OPERACIÓN A: Consultar todos los idiomas/pistas disponibles
  if (action === 'languages') {
    try {
      const tracks = await getAvailableCaptionTracks(videoId);

      if (!tracks || tracks.length === 0) {
        return NextResponse.json(
          {
            error: 'Este video no tiene subtítulos ni transcripciones activadas en YouTube.',
            hasNoCaptions: true,
            languages: [],
            totalResults: 0,
          },
          { status: 404 }
        );
      }

      return NextResponse.json({
        videoId,
        totalResults: tracks.length,
        languages: tracks,
      });
    } catch (err: unknown) {
      if (err instanceof YoutubeTranscriptDisabledError) {
        return NextResponse.json(
          {
            error: 'Los subtítulos están deshabilitados por el creador en este video.',
            hasNoCaptions: true,
            disabled: true,
            languages: [],
          },
          { status: 404 }
        );
      }
      if (err instanceof YoutubeTranscriptVideoUnavailableError) {
        return NextResponse.json(
          {
            error: 'El video no está disponible (privado, eliminado o restringido).',
            unavailable: true,
            languages: [],
          },
          { status: 404 }
        );
      }
      if (err instanceof YoutubeTranscriptInvalidVideoIdError) {
        return NextResponse.json({ error: 'ID de video de YouTube inválido.' }, { status: 400 });
      }
      const errorObj = err as Error;
      return NextResponse.json(
        {
          error: `Error al consultar idiomas de subtítulos: ${errorObj.message || 'Error desconocido'}`,
          languages: [],
        },
        { status: 500 }
      );
    }
  }

  // OPERACIÓN B: Extraer la transcripción completa para la pista solicitada
  try {
    // 1. Obtener catálogo real de pistas para resolver etiqueta exacta (Manual vs ASR)
    const availableTracks = await getAvailableCaptionTracks(videoId);
    const chosenTrack = pickBestTrack(availableTracks, lang, label, kind);

    // 2. Si no se pidió explícitamente ASR (cuando también existe manual) o si youtube-transcript-plus responde rápido:
    if (!label && kind !== 'asr') {
      try {
        const rawSegments = await Promise.race([
          fetchTranscript(videoId, { lang: chosenTrack?.languageCode || lang || undefined }),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), 3500)
          ),
        ]);

        if (Array.isArray(rawSegments) && rawSegments.length > 0) {
          const segments: TranscriptSegment[] = rawSegments
            .map((s) => ({
              start: Number(s.offset.toFixed(2)),
              duration: Number(s.duration.toFixed(2)),
              text: decodeHtmlEntities(s.text).replace(/[\r\n]+/g, ' ').trim(),
            }))
            .filter((s) => Boolean(s.text));

          if (segments.length > 0) {
            return NextResponse.json({
              videoId,
              language: chosenTrack?.languageCode || lang || (rawSegments[0] as any).lang || 'und',
              languageName: chosenTrack?.languageName || lang?.toUpperCase() || 'Original',
              isAutoGenerated: chosenTrack?.isAutoGenerated ?? false,
              segments,
              fullText: segments.map((s) => s.text).join(' '),
              createdAt: Date.now(),
            } as VideoTranscript);
          }
        }
      } catch {
        // Fallback inmediato a extracción WebVTT de Invidious
      }
    }

    // 3. Extracción principal confiable desde pistas Invidious (WebVTT real de YouTube)
    if (chosenTrack) {
      const segments = await fetchVttFromInvidious(videoId, chosenTrack);
      if (segments.length > 0) {
        return NextResponse.json({
          videoId,
          language: chosenTrack.languageCode,
          languageName: chosenTrack.languageName,
          isAutoGenerated: chosenTrack.isAutoGenerated,
          segments,
          fullText: segments.map((s) => s.text).join(' '),
          createdAt: Date.now(),
        } as VideoTranscript);
      }
    }

    // 4. Último fallback con timedtext directo de Google/YouTube
    const fallbackLangs = Array.from(
      new Set([lang, chosenTrack?.languageCode, 'es', 'en'].filter((x): x is string => Boolean(x && x !== 'und')))
    );
    for (const fl of fallbackLangs) {
      for (const base of [
        `https://video.google.com/timedtext?v=${videoId}&lang=${fl}`,
        `https://www.youtube.com/api/timedtext?v=${videoId}&lang=${fl}`,
      ]) {
        try {
          const directRes = await fetch(base, { signal: AbortSignal.timeout(3000) });
          if (directRes.ok) {
            const xml = await directRes.text();
            if (xml && xml.includes('<text')) {
              const parsed = parseTimedTextXml(xml);
              if (parsed.length > 0) {
                return NextResponse.json({
                  videoId,
                  language: fl,
                  languageName: fl.startsWith('es') ? 'Español' : fl.toUpperCase(),
                  isAutoGenerated: false,
                  segments: parsed,
                  fullText: parsed.map((p) => p.text).join(' '),
                  createdAt: Date.now(),
                } as VideoTranscript);
              }
            }
          }
        } catch {
          // continuar
        }
      }
    }

    if (availableTracks.length === 0) {
      return NextResponse.json(
        {
          error: 'No se encontraron subtítulos ni transcripción disponible para este video en YouTube.',
          hasNoCaptions: true,
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        error:
          'Se detectaron pistas de subtítulos en YouTube, pero los servidores de extracción respondieron vacíos temporalmente. Intenta de nuevo en unos segundos.',
        retryable: true,
      },
      { status: 502 }
    );
  } catch (err: unknown) {
    const errorObj = err as Error;
    return NextResponse.json(
      {
        error: `Error al extraer la transcripción: ${errorObj.message || 'Error desconocido'}`,
      },
      { status: 500 }
    );
  }
}

// ============================================================================
// HANDLER POST: Traducir segmentos de transcripción preservando marcas de tiempo
// ============================================================================
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, segments, targetLang, sourceLang } = body as {
      action?: string;
      segments?: string[];
      targetLang?: string;
      sourceLang?: string;
    };

    if (action !== 'translate') {
      return NextResponse.json({ error: 'Acción no soportada.' }, { status: 400 });
    }

    if (!Array.isArray(segments) || segments.length === 0 || !targetLang) {
      return NextResponse.json(
        { error: 'Se requieren segmentos de texto y el idioma destino (targetLang).' },
        { status: 400 }
      );
    }

    // Limitar tamaño por petición para respuestas rápidas y confiables
    const safeSegments = segments.slice(0, 200).map((s) => String(s || '').trim());
    const translations = await translateBatchWithGtx(safeSegments, targetLang, sourceLang);

    return NextResponse.json({
      success: true,
      targetLang,
      translations,
    });
  } catch (err: unknown) {
    const errorObj = err as Error;
    return NextResponse.json(
      {
        success: false,
        error: errorObj.message || 'No fue posible traducir este bloque de subtítulos.',
      },
      { status: 502 }
    );
  }
}
