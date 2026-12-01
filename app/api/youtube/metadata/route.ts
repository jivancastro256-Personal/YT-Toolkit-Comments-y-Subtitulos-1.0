import { NextRequest, NextResponse } from 'next/server';
import { generateThumbnailItems } from '@/lib/youtube';
import {
  extractFullTextFromAttributedText,
  extractFullTextFromInnertubeText,
} from '@/lib/youtube-text';
import { YouTubeVideoMetadata } from '@/lib/types';
import { configureYoutubei, getSharedInnertube } from '@/lib/youtubei';
import { getResolvedServerSecrets } from '@/lib/server-script-config';

export const dynamic = 'force-dynamic';

function parseDurationISO(durationStr: string): number {
  const match = durationStr.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseInt(match[3] || '0', 10);
  return hours * 3600 + minutes * 60 + seconds;
}

function formatDurationSeconds(seconds: number): string | undefined {
  if (!seconds || seconds <= 0) return undefined;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function isGenericYouTubeBoilerplateDescription(desc: string): boolean {
  const clean = desc.trim().toLowerCase();
  if (!clean) return true;
  return (
    clean.startsWith('disfruta de los vídeos y la música que te gustan') ||
    clean.startsWith('disfruta de los videos y la música que te gustan') ||
    clean.startsWith('enjoy the videos and music you love') ||
    clean.startsWith('share your videos with friends, family')
  );
}

const GENERIC_YOUTUBE_META_KEYWORDS = new Set([
  'vídeo',
  'video',
  'compartir',
  'sharing',
  'teléfono con cámara',
  'camera phone',
  'teléfono con vídeo',
  'video phone',
  'gratis',
  'free',
  'subida',
  'upload',
]);

function filterGenericTags(rawTags: string[]): string[] {
  const cleaned = rawTags
    .map((t) => t.trim().replace(/^#+/, ''))
    .filter((t) => t.length > 0 && !GENERIC_YOUTUBE_META_KEYWORDS.has(t.toLowerCase()));
  return Array.from(new Set(cleaned));
}

function extractHashtagsFromDescription(desc: string): string[] {
  if (!desc) return [];
  const found: string[] = [];
  const regex = /#([a-zA-Z0-9_\u00C0-\u024F]{2,60})/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(desc)) !== null) {
    found.push(match[1]);
  }
  return Array.from(new Set(found));
}

function parseDigitsCount(raw: string | number | undefined | null): string {
  if (typeof raw === 'number' && !isNaN(raw)) {
    return String(Math.max(0, Math.round(raw)));
  }
  if (!raw) return '0';
  const digits = String(raw).replace(/[^\d]/g, '');
  return digits || '0';
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId');
  const resolvedSecrets = await getResolvedServerSecrets();
  const customApiKey =
    searchParams.get('apiKey') ||
    req.headers.get('x-youtube-api-key') ||
    resolvedSecrets.youtubeApiKey;

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  try {
    let title = '';
    let authorName = '';
    let channelId = '';
    let authorUrl = '';
    let description = '';
    let durationSeconds = 0;
    let viewCount = '0';
    let likeCount = '0';
    let commentCount = '0';
    let commentCountResolved = false;
    let publishedAt = '';
    let tags: string[] = [];
    let isLive = false;

    // 1. Intentar YouTube Data API v3 oficial (si hay clave configurada y válida)
    if (customApiKey) {
      try {
        const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&id=${videoId}&key=${encodeURIComponent(
          customApiKey
        )}`;
        const apiRes = await fetch(apiUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(7000),
        });
        if (apiRes.ok) {
          const apiData = await apiRes.json();
          if (apiData.items && apiData.items.length > 0) {
            const item = apiData.items[0];
            const snippet = item.snippet || {};
            const stats = item.statistics || {};
            const contentDetails = item.contentDetails || {};

            title = snippet.title || '';
            authorName = snippet.channelTitle || '';
            channelId = snippet.channelId || '';
            authorUrl = channelId ? `https://www.youtube.com/channel/${channelId}` : '';
            description = snippet.description || '';
            publishedAt = snippet.publishedAt || '';
            tags = Array.isArray(snippet.tags) ? snippet.tags : [];
            viewCount = stats.viewCount || '0';
            likeCount = stats.likeCount || '0';
            if (stats.commentCount !== undefined) {
              commentCount = String(stats.commentCount);
              commentCountResolved = true;
            }
            durationSeconds = parseDurationISO(contentDetails.duration || '');
            isLive = snippet.liveBroadcastContent === 'live';
          }
        }
      } catch {
        // Fall through cleanly a Innertube
      }
    }

    // 2. Extracción Real Nativa vía Innertube (youtubei.js) — describe, autor, vistas, likes, fechas y hashtags reales
    let ytInstance: any = null;
    if (!title || !description || viewCount === '0' || !channelId || !publishedAt || !durationSeconds) {
      try {
        configureYoutubei();
        ytInstance = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
        const info: any = await Promise.race([
          ytInstance.getInfo(videoId),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 6500)),
        ]);

        if (info) {
          const pInfo = info.primary_info;
          const sInfo = info.secondary_info;
          const bInfo = info.basic_info;

          const ytTitle = pInfo?.title?.text || bInfo?.title || '';
          if (!title && ytTitle) title = ytTitle;

          const ownerAuthor = sInfo?.owner?.author;
          if (!authorName && ownerAuthor?.name) {
            authorName = ownerAuthor.name;
          }
          if (!channelId && (ownerAuthor?.id || bInfo?.channel_id)) {
            channelId = ownerAuthor?.id || bInfo?.channel_id || '';
          }
          const canonicalBase = ownerAuthor?.endpoint?.payload?.canonicalBaseUrl || ownerAuthor?.url || '';
          if (!authorUrl) {
            if (canonicalBase) {
              authorUrl = canonicalBase.startsWith('http')
                ? canonicalBase
                : `https://www.youtube.com${canonicalBase.startsWith('/') ? '' : '/'}${canonicalBase}`;
            } else if (channelId) {
              authorUrl = `https://www.youtube.com/channel/${channelId}`;
            }
          }

          const richDesc = extractFullTextFromInnertubeText(sInfo?.description);
          const shortDesc = typeof bInfo?.short_description === 'string' ? bInfo.short_description : '';
          const ytDesc =
            richDesc && shortDesc
              ? richDesc.length >= shortDesc.length
                ? richDesc
                : shortDesc
              : richDesc || shortDesc;
          if (ytDesc && !isGenericYouTubeBoilerplateDescription(ytDesc)) {
            if (!description || ytDesc.length > description.length) {
              description = ytDesc;
            }
          }

          const rawViews =
            pInfo?.view_count?.original_view_count ??
            bInfo?.view_count ??
            pInfo?.view_count?.view_count?.text;
          if (viewCount === '0' && rawViews !== undefined && rawViews !== null) {
            const parsedViews = parseDigitsCount(rawViews);
            if (parsedViews !== '0' || pInfo?.view_count?.original_view_count === 0) {
              viewCount = parsedViews;
            }
          }

          if (likeCount === '0' && typeof bInfo?.like_count === 'number') {
            likeCount = String(Math.max(0, bInfo.like_count));
          }

          if (!publishedAt) {
            publishedAt =
              pInfo?.published?.text ||
              pInfo?.relative_date?.text ||
              bInfo?.publish_date ||
              '';
          }

          if (!durationSeconds) {
            const approxMs = info.streaming_data?.formats?.[0]?.approx_duration_ms;
            if (typeof bInfo?.duration === 'number' && bInfo.duration > 0) {
              durationSeconds = Math.round(bInfo.duration);
            } else if (approxMs) {
              durationSeconds = Math.round(Number(approxMs) / 1000);
            }
          }

          if (!isLive) {
            isLive = Boolean(pInfo?.view_count?.is_live || bInfo?.is_live);
          }

          if (tags.length === 0) {
            const rawBt = Array.isArray(bInfo?.tags)
              ? bInfo.tags
              : Array.isArray(bInfo?.keywords)
              ? bInfo.keywords
              : [];
            if (rawBt.length > 0) {
              tags = filterGenericTags(rawBt);
            }
          }

          // Conteo de comentarios si aparece en el encabezado de entrada
          const entryCountText = info.comments_entry_point_header?.comment_count?.text;
          if (!commentCountResolved && entryCountText) {
            const parsed = parseDigitsCount(entryCountText);
            if (parsed) {
              commentCount = parsed;
              commentCountResolved = true;
            }
          }
        }
      } catch {
        // Continuar con oEmbed / HTML fallback
      }
    }

    // 3. Fallback oEmbed oficial público (si aún falta título o autor)
    if (!title || !authorName) {
      try {
        const oEmbedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
        const oEmbedRes = await fetch(oEmbedUrl, {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; YouTubeToolkit/1.0)' },
          cache: 'no-store',
          signal: AbortSignal.timeout(4000),
        });

        if (oEmbedRes.ok) {
          const oEmbedData = await oEmbedRes.json();
          if (!title && oEmbedData.title) title = oEmbedData.title;
          if (!authorName && oEmbedData.author_name) authorName = oEmbedData.author_name;
          if (!authorUrl && oEmbedData.author_url) authorUrl = oEmbedData.author_url;
        }
      } catch {
        // Fallback
      }
    }

    // 4. HTML Watch fallback ÚNICAMENTE para completar campos faltantes (sin aceptar boilerplate genérico)
    if (!title || !description || !durationSeconds || tags.length === 0 || !channelId) {
      try {
        const pageRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          },
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        });

        if (pageRes.ok) {
          const html = await pageRes.text();

          const playerResponseMatch = html.match(
            /ytInitialPlayerResponse\s*=\s*({[\s\S]+?});(?:var|\s*<\/script>)/
          );
          if (playerResponseMatch && playerResponseMatch[1]) {
            try {
              const playerResponse = JSON.parse(playerResponseMatch[1]);
              const details = playerResponse.videoDetails || {};

              if (!title && details.title) title = details.title;
              if (!authorName && details.author) authorName = details.author;
              if (!channelId && details.channelId) channelId = details.channelId;
              if (
                details.shortDescription &&
                !isGenericYouTubeBoilerplateDescription(details.shortDescription) &&
                (!description || details.shortDescription.length > description.length)
              ) {
                description = details.shortDescription;
              }
              if (!description) {
                const attrDescMatch = html.match(/"attributedDescription":\s*({[\s\S]+?}),\s*"(?:defaultTab|channelId|header)/);
                if (attrDescMatch && attrDescMatch[1]) {
                  try {
                    const attrObj = JSON.parse(attrDescMatch[1]);
                    const fullAttr = extractFullTextFromAttributedText(attrObj);
                    if (fullAttr && !isGenericYouTubeBoilerplateDescription(fullAttr)) {
                      description = fullAttr;
                    }
                  } catch {
                    // ignorar JSON parcial
                  }
                }
              }
              if (!durationSeconds && details.lengthSeconds) {
                durationSeconds = parseInt(details.lengthSeconds, 10) || 0;
              }
              if (viewCount === '0' && details.viewCount) {
                viewCount = String(details.viewCount);
              }
              if (tags.length === 0 && Array.isArray(details.keywords)) {
                tags = filterGenericTags(details.keywords);
              }
              if (!isLive && details.isLiveContent) {
                isLive = Boolean(details.isLiveContent);
              }
            } catch {
              // Ignorar JSON parcial
            }
          }

          if (!durationSeconds) {
            const lenMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
            if (lenMatch && lenMatch[1]) {
              durationSeconds = parseInt(lenMatch[1], 10) || 0;
            }
          }

          if (!durationSeconds) {
            const metaDurMatch = html.match(/<meta\s+itemprop="duration"\s+content="(PT[^"]+)"/i);
            if (metaDurMatch && metaDurMatch[1]) {
              durationSeconds = parseDurationISO(metaDurMatch[1]) || 0;
            }
          }

          if (!durationSeconds) {
            const approxMsMatch = html.match(/"approxDurationMs"\s*:\s*"(\d+)"/);
            if (approxMsMatch && approxMsMatch[1]) {
              durationSeconds = Math.round(parseInt(approxMsMatch[1], 10) / 1000) || 0;
            }
          }

          if (!title) {
            const titleMatch =
              html.match(/<meta\s+name="title"\s+content="([^"]+)"/i) ||
              html.match(/<title>([^<]+)<\/title>/i);
            if (titleMatch) {
              const cleanedTitle = titleMatch[1].replace(' - YouTube', '').trim();
              if (cleanedTitle && cleanedTitle.toLowerCase() !== 'youtube') {
                title = cleanedTitle;
              }
            }
          }

          if (!description) {
            const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]*)"/i);
            if (descMatch && descMatch[1] && !isGenericYouTubeBoilerplateDescription(descMatch[1])) {
              description = descMatch[1].trim();
            }
          }

          if (tags.length === 0) {
            const keywordsMatch = html.match(/<meta\s+name="keywords"\s+content="([^"]*)"/i);
            if (keywordsMatch && keywordsMatch[1]) {
              tags = filterGenericTags(keywordsMatch[1].split(','));
            }
          }

          if (!publishedAt) {
            const dateMatch =
              html.match(/<meta\s+itemprop="datePublished"\s+content="([^"]+)"/i) ||
              html.match(/<meta\s+itemprop="uploadDate"\s+content="([^"]+)"/i);
            if (dateMatch) publishedAt = dateMatch[1];
          }
        }
      } catch {
        // Ignorar errores de HTML fallback
      }
    }

    // 5. Si no hay etiquetas oficiales de backend, extraer hashtags reales colocados por el creador en la descripción
    if (tags.length === 0 && description) {
      tags = extractHashtagsFromDescription(description);
    }

    // 6. Conteo oficial de comentarios vía Innertube getComments si aún no está resuelto
    if (!commentCountResolved) {
      try {
        if (!ytInstance) {
          configureYoutubei();
          ytInstance = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
        }
        const feed = await Promise.race([
          ytInstance.getComments(videoId),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
        ]);
        const rawCnt = feed?.header?.comments_count?.toString();
        if (rawCnt) {
          const digits = rawCnt.replace(/[^\d]/g, '');
          commentCount = digits || '0';
        }
      } catch {
        // Ignorar si los comentarios están deshabilitados o timeout
      }
    }

    if (!title) {
      title = `Video de YouTube (${videoId})`;
    }

    if (!authorUrl && channelId) {
      authorUrl = `https://www.youtube.com/channel/${channelId}`;
    }

    const thumbnails = generateThumbnailItems(videoId);

    const metadata: YouTubeVideoMetadata = {
      videoId,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      title,
      description,
      channelTitle: authorName || 'Canal de YouTube',
      channelId: channelId || undefined,
      channelUrl: authorUrl || undefined,
      publishedAt,
      durationSeconds,
      duration: formatDurationSeconds(durationSeconds),
      viewCount,
      likeCount,
      commentCount,
      tags: tags.slice(0, 30),
      thumbnails,
      isLive,
      isShort: durationSeconds > 0 && durationSeconds <= 60,
      createdAt: Date.now(),
    };

    return NextResponse.json(metadata, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: unknown) {
    const error = err as Error;
    return NextResponse.json(
      { error: `Error extrayendo metadatos: ${error.message || 'Desconocido'}` },
      { status: 500 }
    );
  }
}
