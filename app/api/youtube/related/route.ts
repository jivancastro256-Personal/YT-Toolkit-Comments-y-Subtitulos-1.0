import { NextRequest, NextResponse } from 'next/server';
import { configureYoutubei, getSharedInnertube } from '@/lib/youtubei';
import { YouTubeSearchResultItem } from '@/lib/types';

export const dynamic = 'force-dynamic';

function normalizeViewsText(raw?: string): string {
  if (!raw) return '';
  const cleaned = raw.replace(/\u00a0/g, ' ').trim();
  if (!cleaned) return '';
  if (/vista/i.test(cleaned)) return cleaned;
  return `${cleaned} vistas`;
}

function parseWatchNextItem(item: any, currentVideoId: string): YouTubeSearchResultItem | null {
  if (!item) return null;

  // 1. Nuevo formato LockupView de youtubei.js
  if (item.type === 'LockupView') {
    const id = item.content_id || item.id || '';
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id) || id === currentVideoId) return null;
    if (item.content_type && item.content_type !== 'VIDEO') return null;

    const title = item.metadata?.title?.text || item.title?.text || '';
    if (!title) return null;

    const rows = item.metadata?.metadata?.metadata_rows || [];
    const channelTitle =
      rows[0]?.metadata_parts?.[0]?.text?.text ||
      'Canal de YouTube';

    const row1Parts = rows[1]?.metadata_parts || [];
    const rawViews = row1Parts[0]?.text?.text || '';
    const publishedAt = row1Parts[1]?.text?.text || '';

    const durationText =
      item.content_image?.overlays?.[0]?.badges?.[0]?.text ||
      undefined;

    const thumbUrl =
      item.content_image?.image?.[0]?.url ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

    return {
      id,
      title,
      description: '',
      channelTitle,
      publishedAt,
      thumbnailUrl: thumbUrl,
      itemType: 'video',
      durationText,
      viewCountText: normalizeViewsText(rawViews),
    };
  }

  // 2. Formato clásico CompactVideo / Video de youtubei.js
  const id = item.id || item.video_id || '';
  if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id) || id === currentVideoId) return null;

  const title = item.title?.text || (typeof item.title === 'string' ? item.title : '');
  if (!title) return null;

  const channelTitle = item.author?.name || 'Canal de YouTube';
  const channelId = item.author?.id || undefined;
  const durationText =
    item.duration?.text ||
    item.thumbnail_overlays?.[0]?.text ||
    undefined;
  const rawViews =
    item.short_view_count?.text ||
    item.view_count?.text ||
    '';
  const publishedAt = item.published?.text || '';
  const thumbUrl =
    item.thumbnails?.[0]?.url ||
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return {
    id,
    title,
    description: '',
    channelTitle,
    channelId,
    publishedAt,
    thumbnailUrl: thumbUrl,
    itemType: 'video',
    durationText,
    viewCountText: normalizeViewsText(rawViews),
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId') || '';
  const fallbackQuery = (searchParams.get('q') || '').trim();
  const limitParam = Number(searchParams.get('limit') || '10');
  const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 25) : 10;
  const offsetParam = Number(searchParams.get('offset') || '0');
  const offset = Number.isFinite(offsetParam) && offsetParam >= 0 ? offsetParam : 0;
  const excludeRaw = (searchParams.get('exclude') || '').trim();
  const excludedIds = new Set(
    excludeRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  excludedIds.add(videoId);

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  try {
    configureYoutubei();
    const yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });

    const relatedMap = new Map<string, YouTubeSearchResultItem>();

    // Si es la carga inicial o el offset aún cabe dentro de watch_next_feed, consultamos getInfo
    let videoTitleForSearch = fallbackQuery;
    let channelTitleForSearch = '';

    const info: any = await Promise.race([
      yt.getInfo(videoId),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000)),
    ]);

    if (info) {
      videoTitleForSearch = videoTitleForSearch || info.basic_info?.title || '';
      channelTitleForSearch = info.basic_info?.author || '';

      if (Array.isArray(info.watch_next_feed)) {
        const feedAll: YouTubeSearchResultItem[] = [];
        const seenFeed = new Set<string>();
        for (const rawItem of info.watch_next_feed) {
          const parsed = parseWatchNextItem(rawItem, videoId);
          if (parsed && !seenFeed.has(parsed.id)) {
            seenFeed.add(parsed.id);
            feedAll.push(parsed);
          }
        }

        const startIdx = offset > 0 && excludeRaw ? 0 : offset;
        for (let i = startIdx; i < feedAll.length; i++) {
          const candidate = feedAll[i];
          if (!excludedIds.has(candidate.id) && !relatedMap.has(candidate.id)) {
            relatedMap.set(candidate.id, candidate);
          }
        }
      }
    }

    // Si aún faltan resultados para completar el lote (por ejemplo, al pulsar "Mostrar más"), ampliamos por búsqueda temática
    if (relatedMap.size < limit + 1 && (videoTitleForSearch || channelTitleForSearch)) {
      const searchTerms = [
        videoTitleForSearch,
        channelTitleForSearch ? `${channelTitleForSearch} ${videoTitleForSearch.split(' ').slice(0, 3).join(' ')}` : '',
      ].filter(Boolean);

      for (const term of searchTerms) {
        if (relatedMap.size >= limit + 4) break;
        try {
          const searchRes: any = await Promise.race([
            yt.search(term, { type: 'video' }),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
          ]);

          const feedVideos = searchRes?.videos || [];
          for (const v of feedVideos) {
            const parsed = parseWatchNextItem(v, videoId);
            if (parsed && !excludedIds.has(parsed.id) && !relatedMap.has(parsed.id)) {
              relatedMap.set(parsed.id, parsed);
            }
          }

          if (relatedMap.size < limit + 1 && typeof searchRes?.getContinuation === 'function') {
            const nextRes: any = await Promise.race([
              searchRes.getContinuation(),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
            ]);
            const moreVideos = nextRes?.videos || [];
            for (const v of moreVideos) {
              const parsed = parseWatchNextItem(v, videoId);
              if (parsed && !excludedIds.has(parsed.id) && !relatedMap.has(parsed.id)) {
                relatedMap.set(parsed.id, parsed);
              }
            }
          }
        } catch {
          // Fallback silencioso
        }
      }
    }

    const collected = Array.from(relatedMap.values());
    const results = collected.slice(0, limit);
    const hasMore = collected.length > limit || (offset === 0 && results.length >= Math.min(limit, 8));

    return NextResponse.json({
      videoId,
      results,
      hasMore,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        videoId,
        results: [],
        hasMore: false,
        error: (err as Error).message || 'No se pudieron obtener videos relacionados.',
      },
      { status: 200 }
    );
  }
}
