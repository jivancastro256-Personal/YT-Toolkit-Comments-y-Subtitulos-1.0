import { NextRequest, NextResponse } from 'next/server';
import { ChannelDetails, YouTubeSearchResultItem } from '@/lib/types';
import { configureYoutubei, Innertube } from '@/lib/youtubei';
import { getResolvedServerSecrets } from '@/lib/server-script-config';

export const dynamic = 'force-dynamic';

type ChannelVideoItem = YouTubeSearchResultItem & {
  viewsNumber: number;
  publishedTimestamp: number;
  durationSeconds: number;
};

interface ChannelIdentifier {
  type: 'handle' | 'id' | 'customUrl' | 'query';
  value: string;
  pathHint?: 'c' | 'user';
}

function extractChannelIdentifier(input: string): ChannelIdentifier {
  const trimmed = input.trim();

  // Caso 1: Channel ID directo UC... (24 caracteres)
  if (/^UC[a-zA-Z0-9_-]{22}$/.test(trimmed)) {
    return { type: 'id', value: trimmed };
  }

  // Caso 2: Handle directo ej. @jose.andonaire o @DIGITALSHOP-z4n
  if (trimmed.startsWith('@')) {
    const cleanHandle = decodeURIComponent(trimmed.replace(/^@+/, '').split(/[/?#\s]/)[0]);
    return { type: 'handle', value: cleanHandle };
  }

  // Caso 3: URL completa o parcial de YouTube
  if (
    /youtube\.com\//i.test(trimmed) ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    try {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      const pathname = decodeURIComponent(url.pathname);

      // youtube.com/@username (incluye puntos, guiones, guiones bajos y subrutas /videos, /shorts, /streams)
      const handleMatch = pathname.match(/\/@([^/?#]+)/);
      if (handleMatch) {
        return { type: 'handle', value: handleMatch[1] };
      }

      // youtube.com/channel/UC...
      const channelMatch = pathname.match(/\/channel\/(UC[a-zA-Z0-9_-]{22})/);
      if (channelMatch) {
        return { type: 'id', value: channelMatch[1] };
      }

      // youtube.com/c/nombre o youtube.com/user/nombre
      const customMatch = pathname.match(/\/(c|user)\/([^/?#]+)/i);
      if (customMatch) {
        return {
          type: 'customUrl',
          value: customMatch[2],
          pathHint: customMatch[1].toLowerCase() as 'c' | 'user',
        };
      }

      // youtube.com/NombrePersonalizado (legacy sin /c/)
      const segs = pathname.split('/').filter(Boolean);
      const reservedPaths = new Set(['watch', 'shorts', 'playlist', 'results', 'feed', 'live', 'clip']);
      if (segs.length >= 1 && !reservedPaths.has(segs[0].toLowerCase())) {
        return { type: 'handle', value: segs[0] };
      }
    } catch {
      const rawHandle = trimmed.match(/youtube\.com\/@([^/?#\s]+)/i);
      if (rawHandle) return { type: 'handle', value: decodeURIComponent(rawHandle[1]) };
      const rawChannel = trimmed.match(/\/channel\/(UC[a-zA-Z0-9_-]{22})/i);
      if (rawChannel) return { type: 'id', value: rawChannel[1] };
    }
  }

  // Caso 4: Handle sin @ (ej. jose.andonaire, DIGITALSHOP-z4n)
  if (/^[a-zA-Z0-9_.-]{3,60}$/.test(trimmed) && !trimmed.includes(' ')) {
    return { type: 'handle', value: trimmed };
  }

  return { type: 'query', value: trimmed };
}

function parseIsoDuration(isoDuration?: string): { seconds: number; text: string } {
  if (!isoDuration) return { seconds: 0, text: '0:00' };
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return { seconds: 0, text: '0:00' };

  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseInt(match[3] || '0', 10);

  const totalSeconds = hours * 3600 + minutes * 60 + seconds;
  const text =
    hours > 0
      ? `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
      : `${minutes}:${seconds.toString().padStart(2, '0')}`;
  return { seconds: totalSeconds, text };
}

function formatViewsCompact(viewsCount?: string | number): string {
  if (viewsCount === undefined || viewsCount === null || viewsCount === '') {
    return '0 vistas';
  }
  const n =
    typeof viewsCount === 'string'
      ? parseInt(viewsCount.replace(/[^0-9]/g, ''), 10)
      : viewsCount;
  if (isNaN(n)) return '0 vistas';
  if (n === 0) return '0 vistas';

  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(1).replace('.0', '')} M de vistas`;
  }
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace('.0', '')} K vistas`;
  }
  return `${n.toLocaleString('es-ES')} vistas`;
}

function formatSubscribersCompact(subs?: string | number): string {
  if (!subs) return 'Suscriptores ocultos';
  const n = typeof subs === 'string' ? parseInt(subs.replace(/[^0-9]/g, ''), 10) : subs;
  if (isNaN(n) || n === 0) return 'Canal de YouTube';

  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(2).replace('.00', '')} M suscriptores`;
  }
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace('.0', '')} K suscriptores`;
  }
  return `${n} suscriptores`;
}

function parseDurationToSec(dur: string): number {
  if (!dur) return 0;
  const parts = dur
    .trim()
    .split(':')
    .map((p) => parseInt(p, 10));
  if (parts.some((n) => isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function parseViewsToNumber(viewsStr: string): number {
  if (!viewsStr) return 0;
  const lower = viewsStr.toLowerCase().trim();
  const numMatch = lower.match(/([0-9]+(?:[.,][0-9]+)*)/);
  if (!numMatch) return 0;

  const rawNum = numMatch[1];
  const hasMultiplier =
    /\bm\b|\bmill|\bmillion/i.test(lower) || /\bk\b|\bmil\b/i.test(lower);

  let val = 0;
  if (hasMultiplier) {
    val = parseFloat(rawNum.replace(/,/g, '.'));
    if (/\bm\b|\bmill|\bmillion/i.test(lower)) val *= 1_000_000;
    else if (/\bk\b|\bmil\b/i.test(lower)) val *= 1_000;
  } else {
    val = parseInt(rawNum.replace(/[.,\s]/g, ''), 10);
  }
  return isNaN(val) ? 0 : Math.round(val);
}

function parseRelativeTimeToTimestamp(text: string, nowMs = Date.now()): number {
  if (!text) return 0;
  const lower = text.toLowerCase().trim();
  if (
    lower.includes('ahora') ||
    lower.includes('just now') ||
    lower.includes('en vivo') ||
    lower.includes('un momento')
  ) {
    return nowMs;
  }

  let hoursAgo: number | null = null;
  const secMatch = lower.match(/(\d+)\s*(?:seg(?:undo)?s?|seconds?|s\b)/i);
  const minMatch = lower.match(/(\d+)\s*(?:min(?:uto)?s?|minutes?)/i);
  const hourMatch = lower.match(/(\d+)\s*(?:horas?|hours?|hrs?|h\b)/i);
  const dayMatch = lower.match(/(\d+)\s*(?:d[ií]as?|days?|d\b)/i);
  const weekMatch = lower.match(/(\d+)\s*(?:semanas?|sem\.?|weeks?|wks?|w\b)/i);
  const monthMatch = lower.match(/(\d+)\s*(?:mes(?:es)?|months?|mo\b|m\b)/i);
  const yearMatch = lower.match(/(\d+)\s*(?:a[ñn]os?|years?|yrs?|y\b|a\b)/i);

  if (secMatch) hoursAgo = parseInt(secMatch[1], 10) / 3600;
  else if (minMatch) hoursAgo = parseInt(minMatch[1], 10) / 60;
  else if (hourMatch) hoursAgo = parseInt(hourMatch[1], 10);
  else if (dayMatch) hoursAgo = parseInt(dayMatch[1], 10) * 24;
  else if (weekMatch) hoursAgo = parseInt(weekMatch[1], 10) * 24 * 7;
  else if (monthMatch) hoursAgo = parseInt(monthMatch[1], 10) * 24 * 30;
  else if (yearMatch) hoursAgo = parseInt(yearMatch[1], 10) * 24 * 365;

  if (hoursAgo === null || isNaN(hoursAgo)) return 0;
  return Math.max(0, Math.round(nowMs - hoursAgo * 3600 * 1000));
}

function sortVideos(videos: ChannelVideoItem[], sortBy: string) {
  if (sortBy === 'views_desc') {
    videos.sort((a, b) => (b.viewsNumber || 0) - (a.viewsNumber || 0));
  } else if (sortBy === 'views_asc') {
    videos.sort((a, b) => (a.viewsNumber || 0) - (b.viewsNumber || 0));
  } else if (sortBy === 'date_desc') {
    videos.sort((a, b) => (b.publishedTimestamp || 0) - (a.publishedTimestamp || 0));
  } else if (sortBy === 'date_asc') {
    videos.sort((a, b) => (a.publishedTimestamp || 0) - (b.publishedTimestamp || 0));
  }
}

function normalizeTextForMatch(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^@+/, '')
    .trim();
}

function normalizeInnertubeChannelVideo(
  node: any,
  channelTitle: string,
  channelId: string,
  nowMs: number,
  forceShort = false
): ChannelVideoItem | null {
  if (!node) return null;

  const item = node.type === 'RichItem' && node.content ? node.content : node;

  // Caso A: ShortsLockupView / ReelItem
  if (item.type === 'ShortsLockupView' || item.type === 'ReelItem') {
    const vId =
      item.on_tap_endpoint?.payload?.videoId ||
      item.video_id ||
      (typeof item.entity_id === 'string'
        ? item.entity_id.replace(/^shorts-shelf-item-/, '')
        : '') ||
      item.id;
    if (!vId || typeof vId !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(vId)) return null;

    const vTitle =
      item.overlay_metadata?.primary_text?.text ||
      item.title?.text ||
      item.title?.toString?.() ||
      item.accessibility_text?.split(',')[0]?.trim() ||
      'Short';
    const rawViews =
      item.overlay_metadata?.secondary_text?.text ||
      item.views?.text ||
      '';
    const viewsNum = parseViewsToNumber(rawViews);
    const thumbUrl =
      item.thumbnail_view_model?.image?.[0]?.url ||
      item.thumbnail?.[0]?.url ||
      item.thumbnails?.[0]?.url ||
      `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;

    return {
      id: vId,
      title: vTitle,
      description: '',
      channelTitle,
      channelId,
      publishedAt: 'Short',
      publishedTimestamp: nowMs,
      thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
      itemType: 'video',
      durationText: 'Short',
      durationSeconds: 45,
      viewCountText: rawViews ? formatViewsCompact(viewsNum || rawViews) : '0 vistas',
      viewsNumber: viewsNum,
      badges: ['Shorts'],
    };
  }

  // Caso B: Formato moderno LockupView
  if (item.type === 'LockupView' || item.content_id) {
    const vId = item.content_id;
    if (!vId || typeof vId !== 'string') return null;

    const vTitle = item.metadata?.title?.text || item.metadata?.title?.toString?.() || 'Video';
    const rows = item.metadata?.metadata?.metadata_rows || [];
    const parts: string[] = [];
    for (const row of rows) {
      for (const p of row?.metadata_parts || []) {
        const txt = p?.text?.text || p?.text?.toString?.();
        if (txt) parts.push(String(txt).trim());
      }
    }

    let rawViews = '';
    let publishedAt = '';
    for (const part of parts) {
      const low = part.toLowerCase();
      if (low.includes('hace ') || low.includes('ago') || low.includes('emitido') || low.includes('streamed')) {
        publishedAt = part;
      } else if (
        /\d/.test(part) &&
        (low.includes('vista') || low.includes('visualiz') || low.includes('view') || /^[\d.,]+\s*[km]?$/i.test(part))
      ) {
        rawViews = part;
      }
    }
    if (!rawViews && parts[0]) rawViews = parts[0];
    if (!publishedAt && parts[1]) publishedAt = parts[1];

    const viewsNum = parseViewsToNumber(rawViews);
    const viewCountText = rawViews
      ? /\bvista|\bvisual|\bview/i.test(rawViews)
        ? rawViews
        : formatViewsCompact(viewsNum)
      : '0 vistas';

    let durationText = '';
    const overlays = item.content_image?.overlays || [];
    for (const ov of overlays) {
      const badges = ov?.badges || [];
      for (const b of badges) {
        if (b?.text && /\d+:\d+/.test(b.text)) {
          durationText = b.text;
          break;
        }
        if (b?.text && (b.text.toUpperCase() === 'LIVE' || b.text.toUpperCase() === 'EN VIVO')) {
          durationText = 'EN VIVO';
        }
      }
      if (durationText) break;
    }

    const durSec = parseDurationToSec(durationText);
    const thumbs = item.content_image?.image || [];
    const thumbUrl = thumbs[0]?.url || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
    const isShort =
      forceShort || (durSec > 0 && durSec <= 60) || vTitle.toLowerCase().includes('#shorts');

    return {
      id: vId,
      title: vTitle,
      description: '',
      channelTitle,
      channelId,
      publishedAt: publishedAt || 'Reciente',
      publishedTimestamp: parseRelativeTimeToTimestamp(publishedAt, nowMs),
      thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
      itemType: 'video',
      durationText: durationText || '0:00',
      durationSeconds: durSec,
      viewCountText,
      viewsNumber: viewsNum,
      badges: isShort ? ['Shorts'] : [],
    };
  }

  // Caso C: Formato clásico Video / GridVideo / CompactVideo
  const vId = item.video_id || item.id;
  if (!vId || typeof vId !== 'string') return null;

  const vTitle = item.title?.text || item.title?.toString?.() || 'Video';
  const rawViews = item.view_count?.text || item.short_view_count?.text || '';
  const publishedAt = item.published?.text || item.published?.toString?.() || '';
  const durationText = item.duration?.text || item.length_text?.text || '';
  const durSec =
    typeof item.duration?.seconds === 'number'
      ? item.duration.seconds
      : parseDurationToSec(durationText);
  const viewsNum = parseViewsToNumber(rawViews);
  const thumbs = item.thumbnails || [];
  const thumbUrl = thumbs[0]?.url || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
  const isShort = forceShort || (durSec > 0 && durSec <= 60) || vTitle.toLowerCase().includes('#shorts');

  return {
    id: vId,
    title: vTitle,
    description: item.description_snippet?.toString?.() || '',
    channelTitle,
    channelId,
    publishedAt: publishedAt || 'Reciente',
    publishedTimestamp: parseRelativeTimeToTimestamp(publishedAt, nowMs),
    thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
    itemType: 'video',
    durationText: durationText || '0:00',
    durationSeconds: durSec,
    viewCountText: rawViews ? formatViewsCompact(viewsNum || rawViews) : '0 vistas',
    viewsNumber: viewsNum,
    badges: isShort ? ['Shorts'] : [],
  };
}

async function resolveChannelIdFromHtmlPage(urlPath: string): Promise<string> {
  try {
    const res = await fetch(`https://www.youtube.com/${urlPath.replace(/^\/+/, '')}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return '';
    const html = await res.text();
    const externalMatch =
      html.match(/"externalId"\s*:\s*"(UC[a-zA-Z0-9_-]{22})"/) ||
      html.match(/"channelId"\s*:\s*"(UC[a-zA-Z0-9_-]{22})"/) ||
      html.match(/<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/channel\/(UC[a-zA-Z0-9_-]{22})"/i);
    return externalMatch?.[1] || '';
  } catch {
    return '';
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const input =
    searchParams.get('channel') ||
    searchParams.get('handle') ||
    searchParams.get('id') ||
    searchParams.get('q') ||
    '';
  const sortBy = searchParams.get('sortBy') || 'views_desc';

  const resolvedSecrets = await getResolvedServerSecrets();
  const apiKey =
    searchParams.get('apiKey') ||
    req.headers.get('x-youtube-api-key') ||
    resolvedSecrets.youtubeApiKey;

  if (!input.trim()) {
    return NextResponse.json(
      { error: 'Proporciona un usuario (@handle), URL o nombre de canal para buscar.' },
      { status: 400 }
    );
  }

  const identifier = extractChannelIdentifier(input);

  // 1. Con YouTube Data API v3 oficial (si hay clave configurada y válida)
  if (apiKey) {
    try {
      let channelItem: any = null;

      if (identifier.type === 'handle') {
        const handleUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics,brandingSettings&forHandle=${encodeURIComponent(
          identifier.value
        )}&key=${encodeURIComponent(apiKey)}`;
        const handleRes = await fetch(handleUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        if (handleRes.ok) {
          const handleData = await handleRes.json();
          if (handleData.items && handleData.items.length > 0) {
            channelItem = handleData.items[0];
          }
        }
      }

      if (!channelItem && identifier.type === 'id') {
        const idUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics,brandingSettings&id=${encodeURIComponent(
          identifier.value
        )}&key=${encodeURIComponent(apiKey)}`;
        const idRes = await fetch(idUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        if (idRes.ok) {
          const idData = await idRes.json();
          if (idData.items && idData.items.length > 0) {
            channelItem = idData.items[0];
          }
        }
      }

      if (!channelItem && identifier.type === 'query') {
        const searchUrl = `https://www.googleapis.com/youtube/v3/search?part=snippet&type=channel&q=${encodeURIComponent(
          identifier.value
        )}&maxResults=1&key=${encodeURIComponent(apiKey)}`;
        const searchRes = await fetch(searchUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        if (searchRes.ok) {
          const searchData = await searchRes.json();
          const foundChannelId =
            searchData.items?.[0]?.snippet?.channelId ||
            searchData.items?.[0]?.id?.channelId;

          if (foundChannelId) {
            const idUrl = `https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails,statistics,brandingSettings&id=${foundChannelId}&key=${encodeURIComponent(
              apiKey
            )}`;
            const idRes = await fetch(idUrl, {
              cache: 'no-store',
              signal: AbortSignal.timeout(6000),
            });
            if (idRes.ok) {
              const idData = await idRes.json();
              if (idData.items && idData.items.length > 0) {
                channelItem = idData.items[0];
              }
            }
          }
        }
      }

      if (channelItem) {
        const snippet = channelItem.snippet || {};
        const stats = channelItem.statistics || {};
        const branding = channelItem.brandingSettings || {};
        const uploadsPlaylistId = channelItem.contentDetails?.relatedPlaylists?.uploads;

        const channelId = channelItem.id;
        const title = snippet.title || identifier.value;
        const handle =
          snippet.customUrl ||
          (identifier.type === 'handle'
            ? `@${identifier.value}`
            : `@${title.replace(/\s+/g, '').toLowerCase()}`);
        const description = snippet.description || '';
        const avatarUrl =
          snippet.thumbnails?.high?.url ||
          snippet.thumbnails?.medium?.url ||
          snippet.thumbnails?.default?.url ||
          '';
        const bannerUrl =
          branding.image?.bannerExternalUrl ||
          branding.image?.bannerMobileHdImageUrl ||
          '';

        const subCountNum = parseInt(stats.subscriberCount || '0', 10);
        const videoCountNum = parseInt(stats.videoCount || '0', 10);
        const viewCountNum = parseInt(stats.viewCount || '0', 10);

        let videos: ChannelVideoItem[] = [];

        if (uploadsPlaylistId) {
          const allItems: any[] = [];
          let nextToken: string | undefined;
          let page = 0;

          do {
            let playlistUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${uploadsPlaylistId}&maxResults=50&key=${encodeURIComponent(
              apiKey
            )}`;
            if (nextToken) playlistUrl += `&pageToken=${encodeURIComponent(nextToken)}`;
            const pRes = await fetch(playlistUrl, {
              cache: 'no-store',
              signal: AbortSignal.timeout(7000),
            });
            if (!pRes.ok) break;
            const pData = await pRes.json();
            allItems.push(...(pData.items || []));
            nextToken = pData.nextPageToken;
            page++;
          } while (nextToken && page < 3);

          const videoIds = allItems
            .map((item: any) => item.snippet?.resourceId?.videoId)
            .filter(Boolean);

          const videoDetailsMap = new Map<
            string,
            { durationText: string; durationSec: number; viewCountText: string; viewsNum: number }
          >();

          for (let i = 0; i < videoIds.length; i += 50) {
            const chunk = videoIds.slice(i, i + 50);
            try {
              const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics&id=${chunk.join(
                ','
              )}&key=${encodeURIComponent(apiKey)}`;
              const vRes = await fetch(vUrl, {
                cache: 'no-store',
                signal: AbortSignal.timeout(6000),
              });
              const vData = await vRes.json();
              if (vData.items) {
                for (const v of vData.items) {
                  const dur = parseIsoDuration(v.contentDetails?.duration);
                  const views = parseInt(v.statistics?.viewCount || '0', 10);
                  videoDetailsMap.set(v.id, {
                    durationText: dur.text,
                    durationSec: dur.seconds,
                    viewCountText: formatViewsCompact(views),
                    viewsNum: views,
                  });
                }
              }
            } catch {
              // fallback suave
            }
          }

          videos = allItems
            .map((item: any) => {
              const vSnippet = item.snippet || {};
              const vId = vSnippet.resourceId?.videoId || '';
              const thumbs = vSnippet.thumbnails || {};
              const thumb =
                thumbs.high?.url ||
                thumbs.medium?.url ||
                `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
              const details = videoDetailsMap.get(vId);
              const isShort =
                (details?.durationSec || 0) > 0 &&
                (details?.durationSec || 0) <= 60;

              return {
                id: vId,
                title: vSnippet.title || 'Video de canal',
                description: vSnippet.description || '',
                channelTitle: title,
                channelId,
                publishedAt: vSnippet.publishedAt
                  ? new Date(vSnippet.publishedAt).toLocaleDateString('es-ES')
                  : 'Reciente',
                publishedTimestamp: vSnippet.publishedAt
                  ? new Date(vSnippet.publishedAt).getTime()
                  : Date.now(),
                thumbnailUrl: thumb,
                durationText: details?.durationText || '0:00',
                durationSeconds: details?.durationSec || 0,
                viewCountText: details?.viewCountText || '0 vistas',
                viewsNumber: details?.viewsNum || 0,
                badges: isShort ? ['Shorts'] : [],
              };
            })
            .filter((v: any) => Boolean(v.id));
        }

        sortVideos(videos, sortBy);

        const channelData: ChannelDetails = {
          channelId,
          title,
          handle,
          customUrl: handle,
          description,
          avatarUrl,
          bannerUrl,
          subscriberCount: formatSubscribersCompact(subCountNum),
          subscriberCountNumber: subCountNum,
          videoCount: `${videoCountNum.toLocaleString('es-ES')} videos`,
          videoCountNumber: videoCountNum,
          viewCount: formatViewsCompact(viewCountNum),
          joinedDate: snippet.publishedAt
            ? new Date(snippet.publishedAt).toLocaleDateString('es-ES', {
                month: 'long',
                year: 'numeric',
              })
            : undefined,
          country: snippet.country || undefined,
          videos,
        };

        return NextResponse.json(channelData, { headers: { 'Cache-Control': 'no-store' } });
      }
    } catch (err: unknown) {
      console.warn(
        'Fallo llamada de canal con API Key, recurriendo a Innertube:',
        (err as Error).message
      );
    }
  }

  // 2. Extracción Pública Real Universal mediante Innertube (youtubei.js)
  try {
    configureYoutubei();
    const yt = await Innertube.create({ lang: 'es', location: 'ES' });
    let resolvedBrowseId = identifier.type === 'id' ? identifier.value : '';

    // 2A. Resolver por @handle o URL personalizada (/c/, /user/)
    if (!resolvedBrowseId && (identifier.type === 'handle' || identifier.type === 'customUrl')) {
      const cleanVal = identifier.value.replace(/^@+/, '');
      const candidateUrls =
        identifier.type === 'customUrl' && identifier.pathHint
          ? [`https://www.youtube.com/${identifier.pathHint}/${cleanVal}`, `https://www.youtube.com/@${cleanVal}`]
          : [`https://www.youtube.com/@${cleanVal}`];

      for (const targetUrl of candidateUrls) {
        try {
          const resolved = await yt.resolveURL(targetUrl);
          if (resolved?.payload?.browseId && String(resolved.payload.browseId).startsWith('UC')) {
            resolvedBrowseId = resolved.payload.browseId;
            break;
          }
        } catch {
          // Intentar siguiente formato o HTML canonical
        }
      }

      if (!resolvedBrowseId) {
        const htmlPath =
          identifier.type === 'customUrl' && identifier.pathHint
            ? `${identifier.pathHint}/${cleanVal}`
            : `@${cleanVal}`;
        resolvedBrowseId = await resolveChannelIdFromHtmlPage(htmlPath);
      }
    }

    // 2B. Búsqueda por nombre de canal (o fallback si el handle no se pudo resolver directamente)
    if (!resolvedBrowseId) {
      const cleanQuery =
        identifier.type === 'handle'
          ? `@${identifier.value.replace(/^@+/, '')}`
          : identifier.value;
      const searchRes: any = await yt.search(cleanQuery, { type: 'channel' });
      const candidates = [
        ...(searchRes?.channels || []),
        ...(searchRes?.results || []),
      ];

      const normTarget = normalizeTextForMatch(identifier.value);
      let bestId = '';
      let bestScore = -1;

      for (const c of candidates) {
        const cid = c?.id || c?.author?.id || c?.endpoint?.payload?.browseId;
        if (!cid || typeof cid !== 'string' || !cid.startsWith('UC')) continue;

        const cName = normalizeTextForMatch(c?.author?.name || c?.title?.text || '');
        const cUrl = normalizeTextForMatch(c?.author?.url || c?.endpoint?.metadata?.url || '');
        const cHandle = cUrl.includes('@') ? cUrl.split('@')[1].split(/[/?#]/)[0] : '';

        let score = 1;
        if (cHandle && cHandle === normTarget) score = 100;
        else if (cName && cName === normTarget) score = 90;
        else if (cHandle && cHandle.includes(normTarget)) score = 50;
        else if (cName && cName.includes(normTarget)) score = 30;

        if (score > bestScore) {
          bestScore = score;
          bestId = cid;
        }
      }

      if (bestId) {
        resolvedBrowseId = bestId;
      }
    }

    if (resolvedBrowseId) {
      const ch: any = await yt.getChannel(resolvedBrowseId);
      const meta = ch?.metadata;
      const header = ch?.header;
      const headerContent = header?.content;

      const title =
        meta?.title ||
        header?.page_title ||
        headerContent?.title?.text?.text ||
        header?.title?.text ||
        identifier.value;

      const channelId = meta?.external_id || resolvedBrowseId;

      let handle = '';
      if (meta?.vanity_channel_url && meta.vanity_channel_url.includes('@')) {
        handle = `@${meta.vanity_channel_url.split('@')[1].split(/[/?#]/)[0]}`;
      }

      let subscriberText = '';
      let videoCountText = '';

      const metaRows = headerContent?.metadata?.metadata_rows;
      if (Array.isArray(metaRows)) {
        for (const row of metaRows) {
          for (const part of row?.metadata_parts || []) {
            const txt = (part?.text?.text || part?.text?.toString?.() || '').trim();
            if (!txt) continue;
            if (txt.startsWith('@') && !handle) {
              handle = txt;
            } else if (/suscriptor|subscriber/i.test(txt)) {
              subscriberText = txt;
            } else if (/v[ií]deo/i.test(txt)) {
              videoCountText = txt;
            }
          }
        }
      }

      if (!subscriberText && header?.subscribers?.text) {
        subscriberText = header.subscribers.text;
      }
      if (!videoCountText && header?.videos_count?.text) {
        videoCountText = header.videos_count.text;
      }
      if (!handle) {
        handle =
          identifier.type === 'handle'
            ? `@${identifier.value.replace(/^@+/, '')}`
            : `@${title.replace(/\s+/g, '').toLowerCase()}`;
      }

      const description = meta?.description || '';
      const avatarUrl =
        meta?.avatar?.[0]?.url ||
        headerContent?.image?.avatar?.image?.[0]?.url ||
        header?.author?.thumbnails?.[0]?.url ||
        '';
      const bannerUrl =
        headerContent?.banner?.image?.[0]?.url ||
        header?.banner?.[0]?.url ||
        '';

      const nowMs = Date.now();
      const videoMap = new Map<string, ChannelVideoItem>();
      const startedAt = Date.now();

      const ingestFeed = (feed: any, forceShort = false) => {
        const list = feed?.videos || feed?.contents || [];
        for (const node of list) {
          const norm = normalizeInnertubeChannelVideo(node, title, channelId, nowMs, forceShort);
          if (norm && !videoMap.has(norm.id)) {
            videoMap.set(norm.id, norm);
          }
        }
      };

      // 2C. Cargar múltiples páginas de Videos reales del canal (hasta ~150 videos o 6s)
      try {
        let vidsFeed: any = await ch.getVideos();
        ingestFeed(vidsFeed, false);

        let page = 1;
        while (
          vidsFeed?.has_continuation &&
          videoMap.size < 150 &&
          page < 5 &&
          Date.now() - startedAt < 5500
        ) {
          try {
            vidsFeed = await vidsFeed.getContinuation();
            const before = videoMap.size;
            ingestFeed(vidsFeed, false);
            if (videoMap.size === before) break;
            page++;
          } catch {
            break;
          }
        }
      } catch {
        // El canal puede no tener pestaña Videos (p. ej. solo Shorts o Directos)
      }

      // 2D. Complementar con Shorts si tiene pocos videos largos o ninguno
      if (videoMap.size < 30 && Date.now() - startedAt < 6500) {
        try {
          const shortsFeed: any = await ch.getShorts();
          ingestFeed(shortsFeed, true);
        } catch {
          // Canal sin pestaña Shorts
        }
      }

      // 2E. Complementar con Directos si aún no hay videos encontrados
      if (videoMap.size === 0 && Date.now() - startedAt < 7000) {
        try {
          const streamsFeed: any = await ch.getLiveStreams();
          ingestFeed(streamsFeed, false);
        } catch {
          // Canal sin pestaña En Vivo
        }
      }

      const videos = Array.from(videoMap.values());
      sortVideos(videos, sortBy);

      const channelData: ChannelDetails = {
        channelId,
        title,
        handle,
        customUrl: handle,
        description,
        avatarUrl,
        bannerUrl,
        subscriberCount: subscriberText || 'Suscriptores no disponibles',
        subscriberCountNumber: parseViewsToNumber(subscriberText),
        videoCount: videoCountText || `${videos.length} ${videos.length === 1 ? 'video' : 'videos'}`,
        videoCountNumber: parseViewsToNumber(videoCountText) || videos.length,
        videos,
      };

      return NextResponse.json(channelData, { headers: { 'Cache-Control': 'no-store' } });
    }
  } catch (err: unknown) {
    console.warn('Error resolviendo canal con Innertube:', (err as Error).message);
  }

  return NextResponse.json(
    {
      error: `No se pudo encontrar o cargar el canal "${input.trim()}". Verifica que la URL o @handle sea válido en YouTube.`,
    },
    { status: 404 }
  );
}
