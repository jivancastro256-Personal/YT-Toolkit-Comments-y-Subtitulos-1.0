import { NextRequest, NextResponse } from 'next/server';
import { YouTubeLiveCommentItem, VideoLiveChatData } from '@/lib/types';

export const maxDuration = 60; // Permite suficiente tiempo para paginación profunda

function formatSecondsToTimestamp(sec: number): string {
  const isNeg = sec < 0;
  const abs = Math.abs(sec);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  const prefix = isNeg ? '-' : '';
  if (h > 0) {
    return `${prefix}${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${prefix}${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
}

function parseTimeOffset(timeStr: string, videoOffsetMsec?: number): {
  offsetSeconds: number;
  minute: number;
  formatted: string;
} {
  if (timeStr) {
    const clean = timeStr.trim();
    const isNegative = clean.startsWith('-');
    const parts = clean.replace(/^-/, '').split(':').map((p) => parseInt(p, 10));
    if (parts.every((p) => !isNaN(p))) {
      let sec = 0;
      if (parts.length === 3) {
        sec = parts[0] * 3600 + parts[1] * 60 + parts[2];
      } else if (parts.length === 2) {
        sec = parts[0] * 60 + parts[1];
      } else if (parts.length === 1) {
        sec = parts[0];
      }
      if (isNegative) sec = -sec;
      return {
        offsetSeconds: sec,
        minute: Math.floor(sec / 60),
        formatted: formatSecondsToTimestamp(sec),
      };
    }
  }

  if (typeof videoOffsetMsec === 'number' && videoOffsetMsec > 0) {
    const sec = Math.floor(videoOffsetMsec / 1000);
    return {
      offsetSeconds: sec,
      minute: Math.floor(sec / 60),
      formatted: formatSecondsToTimestamp(sec),
    };
  }

  return { offsetSeconds: 0, minute: 0, formatted: '00:00' };
}

function detectIsQuestion(text: string): boolean {
  if (/[?¿]/.test(text)) return true;
  const lower = text.toLowerCase();
  return /\b(como|cómo|cuanto|cuánto|precio|costo|donde|dónde|cuando|cuándo|cual|cuál|por que|por qué|puedo|link|enlace|info|informacion|información|duda|pregunta|inscribir|comprar|pagar|método|metodo)\b/i.test(
    lower
  );
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId');
  const continuation = searchParams.get('continuation') || null;
  const maxCommentsParam = parseInt(searchParams.get('max') || '5000', 10);
  const targetMax = isNaN(maxCommentsParam) ? 5000 : Math.min(Math.max(maxCommentsParam, 50), 25000);

  return handleLiveChatRequest(videoId, targetMax, continuation);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const videoId = body.videoId || body.id;
    const continuation = body.continuation || null;
    const maxCommentsParam = parseInt(body.max || body.maxComments || '5000', 10);
    const targetMax = isNaN(maxCommentsParam) ? 5000 : Math.min(Math.max(maxCommentsParam, 50), 25000);

    return handleLiveChatRequest(videoId, targetMax, continuation);
  } catch {
    return NextResponse.json({ error: 'Cuerpo de solicitud inválido.' }, { status: 400 });
  }
}

async function handleLiveChatRequest(
  videoId: string | null,
  targetMax: number,
  initialContinuation: string | null = null
) {
  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  try {
    let continuation: string | null = initialContinuation;
    let innertubeApiKey = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';
    let isReplay = true;

    // Si NO se proporcionó token de continuación inicial, buscarlo en la página del video
    if (!continuation) {
      const pageRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        },
        cache: 'no-store',
        signal: AbortSignal.timeout(12000),
      });

      if (!pageRes.ok) {
        return NextResponse.json(
          { error: `No se pudo conectar con YouTube para el video ${videoId}. Código: ${pageRes.status}` },
          { status: pageRes.status }
        );
      }

      const html = await pageRes.text();

      // Extraer clave de Innertube API
      const keyMatch = html.match(/"INNERTUBE_API_KEY":\s*"([^"]+)"/);
      if (keyMatch && keyMatch[1]) {
        innertubeApiKey = keyMatch[1];
      }

      // Regex en reloadContinuationData o liveChatReplayContinuationData (para directos finalizados)
      const replayMatch = html.match(
        /"(?:reloadContinuationData|liveChatReplayContinuationData)":\s*\{\s*"continuation":\s*"([^"]+)"/
      );
      if (replayMatch && replayMatch[1]) {
        continuation = replayMatch[1];
        isReplay = true;
      }

      // Regex en timedContinuationData o invalidationContinuationData (para transmisiones activas en vivo)
      if (!continuation) {
        const activeMatch = html.match(
          /"(?:timedContinuationData|invalidationContinuationData)":\s*\{\s*"continuation":\s*"([^"]+)"/
        );
        if (activeMatch && activeMatch[1]) {
          continuation = activeMatch[1];
          isReplay = false;
        }
      }

      // Fallback analizando ytInitialData
      if (!continuation) {
        const ytDataMatch =
          html.match(/var ytInitialData = (\{[\s\S]*?\});<\/script>/) ||
          html.match(/ytInitialData\s*=\s*(\{[\s\S]+?\});/);
        if (ytDataMatch) {
          try {
            const ytData = JSON.parse(ytDataMatch[1]);
            const conv = ytData.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer;
            const contList = conv?.continuations || [];
            for (const c of contList) {
              if (c.reloadContinuationData?.continuation) {
                continuation = c.reloadContinuationData.continuation;
                isReplay = true;
                break;
              }
              if (c.liveChatReplayContinuationData?.continuation) {
                continuation = c.liveChatReplayContinuationData.continuation;
                isReplay = true;
                break;
              }
              if (c.timedContinuationData?.continuation || c.invalidationContinuationData?.continuation) {
                continuation = c.timedContinuationData?.continuation || c.invalidationContinuationData?.continuation;
                isReplay = false;
                break;
              }
            }
          } catch {
            // Silencioso
          }
        }
      }
    }

    // Si el video no tiene ningún rastro de chat en vivo
    if (!continuation) {
      const response: VideoLiveChatData = {
        videoId,
        isLiveStream: false,
        hasLiveChat: false,
        totalComments: 0,
        comments: [],
        fetchedAt: Date.now(),
        message: 'Este video no tiene repetición de chat en vivo ni transmisión activa registrada.',
      };
      return NextResponse.json(response);
    }

    // Bucle de extracción continua de mensajes de Live Chat vía Innertube
    const extractedComments: YouTubeLiveCommentItem[] = [];
    const seenCommentIds = new Set<string>();
    let page = 0;
    let consecutiveEmptyPages = 0;
    const MAX_PAGES = Math.max(Math.ceil(targetMax / 25), 20); // Asegura suficientes páginas
    const startTime = Date.now();
    const MAX_EXECUTION_TIME_MS = 40000; // Máximo 40 segundos por lote para evitar cortes de gateway

    const endpointUrl = isReplay
      ? `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat_replay?key=${innertubeApiKey}`
      : `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${innertubeApiKey}`;

    let lastNextCont: string | null = null;
    let lastTimeOffset = '';
    let lastOffsetSeconds = 0;

    while (
      continuation &&
      page < MAX_PAGES &&
      extractedComments.length < targetMax &&
      Date.now() - startTime < MAX_EXECUTION_TIME_MS
    ) {
      page++;

      let chatRes: Response;
      try {
        chatRes = await fetch(endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: '2.20240101.00.00',
                hl: 'es',
                gl: 'ES',
              },
            },
            continuation,
          }),
          signal: AbortSignal.timeout(10000),
        });
      } catch {
        // En caso de timeout en una página intermedia, salir y retornar lo acumulado
        break;
      }

      if (!chatRes.ok) {
        break;
      }

      const chatData = await chatRes.json();
      const actions = chatData.continuationContents?.liveChatContinuation?.actions || [];

      let newItemsThisPage = 0;

      for (const actionItem of actions) {
        // En transmisiones replay, los items vienen envueltos en replayChatItemAction
        const subActions = actionItem.replayChatItemAction?.actions || [actionItem];
        const rawVideoOffsetMsec = actionItem.replayChatItemAction?.videoOffsetTimeMsec;
        const videoOffsetMsec =
          typeof rawVideoOffsetMsec === 'string'
            ? parseInt(rawVideoOffsetMsec, 10)
            : typeof rawVideoOffsetMsec === 'number'
            ? rawVideoOffsetMsec
            : undefined;

        for (const sub of subActions) {
          const item = sub.addChatItemAction?.item;
          if (!item) continue;

          // A) Mensaje de texto normal de Live Chat
          if (item.liveChatTextMessageRenderer) {
            const r = item.liveChatTextMessageRenderer;
            const id = r.id || `live-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
            if (seenCommentIds.has(id)) continue;
            seenCommentIds.add(id);

            const author = r.authorName?.simpleText || 'Usuario de YouTube';
            const authorPhoto = r.authorPhoto?.thumbnails?.[0]?.url || '';
            const channelId = r.authorEndpoint?.browseEndpoint?.browseId || '';
            const authorUrl = channelId ? `https://www.youtube.com/channel/${channelId}` : '';

            const runs = r.message?.runs || [];
            const text = runs
              .map(
                (chunk: any) =>
                  chunk.text ||
                  chunk.emoji?.shortcuts?.[0] ||
                  chunk.emoji?.image?.accessibility?.accessibilityData?.label ||
                  ''
              )
              .join('')
              .trim();

            const rawTimeOffset = r.timestampText?.simpleText || '';
            const { offsetSeconds, minute, formatted } = parseTimeOffset(rawTimeOffset, videoOffsetMsec);
            lastTimeOffset = formatted;
            lastOffsetSeconds = offsetSeconds;

            const timestampUsec = r.timestampUsec || '';
            let publishedAt = formatted;
            if (timestampUsec) {
              const ms = parseInt(timestampUsec.slice(0, 13), 10);
              if (!isNaN(ms) && ms > 0) {
                publishedAt = new Date(ms).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                });
              }
            }

            extractedComments.push({
              id,
              authorName: author,
              authorProfileImageUrl: authorPhoto,
              authorChannelUrl: authorUrl,
              text: text || '💬 [Mensaje con stickers/emojis]',
              timeOffset: rawTimeOffset || formatted,
              timeOffsetFormatted: formatted,
              offsetSeconds,
              videoMinute: minute,
              timestampUsec,
              publishedAt: publishedAt || formatted || 'En vivo',
              isSuperChat: false,
              isQuestion: detectIsQuestion(text),
            });
            newItemsThisPage++;
          }

          // B) Mensaje de SuperChat / Donación pagada
          else if (item.liveChatPaidMessageRenderer) {
            const r = item.liveChatPaidMessageRenderer;
            const id = r.id || `sc-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
            if (seenCommentIds.has(id)) continue;
            seenCommentIds.add(id);

            const author = r.authorName?.simpleText || 'Donador SuperChat';
            const authorPhoto = r.authorPhoto?.thumbnails?.[0]?.url || '';
            const purchaseAmount = r.purchaseAmountText?.simpleText || '';

            const runs = r.message?.runs || [];
            const text = runs.map((chunk: any) => chunk.text || '').join('').trim();
            const rawTimeOffset = r.timestampText?.simpleText || '';
            const { offsetSeconds, minute, formatted } = parseTimeOffset(rawTimeOffset, videoOffsetMsec);
            lastTimeOffset = formatted;
            lastOffsetSeconds = offsetSeconds;

            extractedComments.push({
              id,
              authorName: author,
              authorProfileImageUrl: authorPhoto,
              text: text || `[SuperChat de ${purchaseAmount}]`,
              timeOffset: rawTimeOffset || formatted,
              timeOffsetFormatted: formatted,
              offsetSeconds,
              videoMinute: minute,
              publishedAt: formatted || 'SuperChat',
              isSuperChat: true,
              purchaseAmount,
              isQuestion: detectIsQuestion(text),
            });
            newItemsThisPage++;
          }

          // C) Membresías de canal
          else if (item.liveChatMembershipItemRenderer) {
            const r = item.liveChatMembershipItemRenderer;
            const id = r.id || `member-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
            if (seenCommentIds.has(id)) continue;
            seenCommentIds.add(id);

            const author = r.authorName?.simpleText || 'Nuevo Miembro';
            const authorPhoto = r.authorPhoto?.thumbnails?.[0]?.url || '';
            const headerRuns = r.headerSubtext?.runs || [];
            const headerText = headerRuns.map((chunk: any) => chunk.text || '').join('').trim();
            const rawTimeOffset = r.timestampText?.simpleText || '';
            const { offsetSeconds, minute, formatted } = parseTimeOffset(rawTimeOffset, videoOffsetMsec);

            extractedComments.push({
              id,
              authorName: author,
              authorProfileImageUrl: authorPhoto,
              text: headerText || '¡Se ha unido como miembro del canal!',
              timeOffset: rawTimeOffset || formatted,
              timeOffsetFormatted: formatted,
              offsetSeconds,
              videoMinute: minute,
              publishedAt: formatted || 'Membresía',
              isMembership: true,
            });
            newItemsThisPage++;
          }
        }
      }

      // Encontrar el siguiente token de continuación para seguir paginando
      const continuations = chatData.continuationContents?.liveChatContinuation?.continuations || [];
      const nextReplayCont = continuations.find(
        (c: any) => c.liveChatReplayContinuationData
      )?.liveChatReplayContinuationData?.continuation;
      const nextActiveCont =
        continuations.find((c: any) => c.invalidationContinuationData)?.invalidationContinuationData?.continuation ||
        continuations.find((c: any) => c.timedContinuationData)?.timedContinuationData?.continuation;

      const nextCont = nextReplayCont || nextActiveCont;

      if (newItemsThisPage === 0) {
        consecutiveEmptyPages++;
      } else {
        consecutiveEmptyPages = 0;
      }

      if (!nextCont || nextCont === continuation || consecutiveEmptyPages >= 4) {
        lastNextCont = null;
        break;
      }

      lastNextCont = nextCont;
      continuation = nextCont;
    }

    const result: VideoLiveChatData = {
      videoId,
      isLiveStream: true,
      hasLiveChat: extractedComments.length > 0,
      totalComments: extractedComments.length,
      comments: extractedComments,
      nextContinuation: lastNextCont,
      hasMore: Boolean(lastNextCont),
      lastTimeOffset,
      lastOffsetSeconds,
      fetchedAt: Date.now(),
    };

    return NextResponse.json(result);
  } catch (err: unknown) {
    const errorObj = err as Error;
    return NextResponse.json(
      {
        videoId,
        isLiveStream: false,
        hasLiveChat: false,
        totalComments: 0,
        comments: [],
        fetchedAt: Date.now(),
        error: `Error al extraer comentarios de chat en vivo: ${errorObj.message}`,
      },
      { status: 500 }
    );
  }
}
