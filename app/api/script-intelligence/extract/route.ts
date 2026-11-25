import { NextRequest, NextResponse } from 'next/server';
import { extractText } from 'unpdf';
import { extractYouTubeVideoId, segmentsToTimestampedText } from '@/lib/youtube';
import { getResolvedServerSecrets } from '@/lib/server-script-config';
import { TranscriptSegment } from '@/lib/types';
import { GET as getYoutubeMetadataHandler } from '@/app/api/youtube/metadata/route';
import { GET as getYoutubeTranscriptHandler } from '@/app/api/youtube/transcript/route';

export const maxDuration = 60;

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

function detectTimestamps(text: string): boolean {
  return /\b\d{1,2}:\d{2}(?::\d{2})?\b/.test(text);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function formatSrtToReadableText(srtRaw: string): string {
  const normalized = srtRaw.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const linesOut: string[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) {
      linesOut.push(lines.join(' '));
      continue;
    }

    const timeMatch = lines[timeIdx].match(/^(\d{1,2}:\d{2}:\d{2}|\d{1,2}:\d{2})/);
    const ts = timeMatch ? timeMatch[1] : '';
    const textLines = lines
      .slice(timeIdx + 1)
      .map((l) => l.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean);

    if (textLines.length > 0) {
      linesOut.push(ts ? `[${ts}] ${textLines.join(' ')}` : textLines.join(' '));
    }
  }

  return linesOut.join('\n');
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get('content-type') || '';

    // 1. Extracción desde archivo subido (TXT, MD, SRT, PDF)
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const uploaded = formData.get('file');

      if (!uploaded || !(uploaded instanceof File)) {
        return NextResponse.json(
          { error: 'No se recibió ningún archivo válido.' },
          { status: 400 }
        );
      }

      if (uploaded.size > MAX_FILE_BYTES) {
        return NextResponse.json(
          { error: 'El archivo supera el límite máximo permitido de 15 MB.' },
          { status: 400 }
        );
      }

      const fileName = uploaded.name || 'archivo.txt';
      const ext = fileName.split('.').pop()?.toLowerCase() || '';

      if (!['txt', 'md', 'srt', 'pdf'].includes(ext)) {
        return NextResponse.json(
          {
            error: `Formato no compatible (.${ext || 'desconocido'}). Sube un archivo TXT, MD, SRT o PDF.`,
          },
          { status: 400 }
        );
      }

      const arrayBuffer = await uploaded.arrayBuffer();
      let extractedText = '';
      let extraInfo = '';

      if (ext === 'pdf') {
        const pdfResult = await extractText(new Uint8Array(arrayBuffer), { mergePages: true });
        extractedText = (pdfResult.text || '').trim();
        extraInfo = `${pdfResult.totalPages} página${pdfResult.totalPages === 1 ? '' : 's'}`;
        if (!extractedText) {
          return NextResponse.json(
            {
              error:
                'No se encontró texto seleccionable en este PDF (puede ser un documento escaneado como imagen). Convierte o pega el texto manualmente.',
            },
            { status: 422 }
          );
        }
      } else {
        const rawText = new TextDecoder('utf-8').decode(arrayBuffer).trim();
        if (!rawText) {
          return NextResponse.json(
            { error: 'El archivo subido está vacío.' },
            { status: 422 }
          );
        }
        extractedText = ext === 'srt' ? formatSrtToReadableText(rawText) : rawText;
      }

      return NextResponse.json({
        sourceType: ext,
        fileName,
        sourceTitleOrUrl: fileName.replace(/\.(txt|md|srt|pdf)$/i, ''),
        text: extractedText,
        charCount: extractedText.length,
        wordCount: countWords(extractedText),
        hasTimestamps: detectTimestamps(extractedText),
        extraInfo,
      });
    }

    // 2. Extracción desde URL de YouTube
    const body = (await req.json()) as { youtubeUrl?: string };
    const youtubeUrl = (body.youtubeUrl || '').trim();

    if (!youtubeUrl) {
      return NextResponse.json(
        { error: 'Proporciona una URL o ID válido de video de YouTube.' },
        { status: 400 }
      );
    }

    const videoId = extractYouTubeVideoId(youtubeUrl);
    if (!videoId) {
      return NextResponse.json(
        { error: 'No se pudo reconocer un ID de video de YouTube válido en la URL ingresada.' },
        { status: 400 }
      );
    }

    const secrets = getResolvedServerSecrets();

    const metaParams = new URLSearchParams({ videoId });
    if (secrets.youtubeApiKey) metaParams.set('apiKey', secrets.youtubeApiKey);

    const transcriptParams = new URLSearchParams({ videoId });
    if (secrets.youtubeApiKey) transcriptParams.set('apiKey', secrets.youtubeApiKey);

    // Invocación directa en el mismo proceso del servidor (evita cruzar proxies HTTPS externos o auth walls HTML)
    const metaPromise = Promise.race([
      getYoutubeMetadataHandler(
        new NextRequest(`http://127.0.0.1:3000/api/youtube/metadata?${metaParams.toString()}`)
      ).catch(() => null),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 6000)),
    ]);

    const transcriptPromise = getYoutubeTranscriptHandler(
      new NextRequest(`http://127.0.0.1:3000/api/youtube/transcript?${transcriptParams.toString()}`)
    ).catch(() => null);

    const [metaRes, transcriptRes] = await Promise.all([metaPromise, transcriptPromise]);

    const metaData = metaRes && metaRes.ok ? await metaRes.json().catch(() => null) : null;
    const transcriptData = transcriptRes ? await transcriptRes.json().catch(() => null) : null;

    if (!transcriptRes || !transcriptRes.ok || !Array.isArray(transcriptData?.segments) || transcriptData.segments.length === 0) {
      return NextResponse.json(
        {
          error:
            transcriptData?.error ||
            'No hay transcripción accesible para esta URL de YouTube. Pega el guion manualmente o sube un archivo TXT, MD, SRT o PDF (el sistema nunca simula el contenido de un video).',
          videoId,
          sourceTitle: metaData?.title || '',
          channelTitle: metaData?.channelTitle || '',
          hasNoCaptions: true,
        },
        { status: 422 }
      );
    }

    const segments = transcriptData.segments as TranscriptSegment[];
    const formattedText = segmentsToTimestampedText(segments);

    return NextResponse.json({
      sourceType: 'youtube',
      videoId,
      sourceTitleOrUrl: metaData?.title
        ? `${metaData.title} (https://www.youtube.com/watch?v=${videoId})`
        : `https://www.youtube.com/watch?v=${videoId}`,
      sourceTitle: metaData?.title || `Video ${videoId}`,
      channelTitle: metaData?.channelTitle || '',
      language: transcriptData.languageName || transcriptData.language || '',
      text: formattedText,
      charCount: formattedText.length,
      wordCount: countWords(formattedText),
      hasTimestamps: true,
      extraInfo: `${segments.length} segmentos · ${transcriptData.languageName || transcriptData.language || 'Original'}`,
    });
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: `Error al procesar el material: ${error.message || 'Error desconocido'}` },
      { status: 500 }
    );
  }
}
