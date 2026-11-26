import { NextRequest, NextResponse } from 'next/server';
import { configureYoutubei, Innertube } from '@/lib/youtubei';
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

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  try {
    configureYoutubei();
    const yt = await Innertube.create({ lang: 'es', location: 'ES' });

    const info: any = await Promise.race([
      yt.getInfo(videoId),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000)),
    ]);

    const relatedMap = new Map<string, YouTubeSearchResultItem>();

    if (info && Array.isArray(info.watch_next_feed)) {
      for (const rawItem of info.watch_next_feed) {
        const parsed = parseWatchNextItem(rawItem, videoId);
        if (parsed && !relatedMap.has(parsed.id)) {
          relatedMap.set(parsed.id, parsed);
        }
        if (relatedMap.size >= 16) break;
      }
    }

    // Respaldo por búsqueda temática si watch_next_feed vino vacío
    if (relatedMap.size === 0 && fallbackQuery) {
      try {
        const searchRes: any = await Promise.race([
          yt.search(fallbackQuery, { type: 'video' }),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 5000)),
        ]);
        const feedVideos = searchRes?.videos || [];
        for (const v of feedVideos) {
          const parsed = parseWatchNextItem(v, videoId);
          if (parsed && !relatedMap.has(parsed.id)) {
            relatedMap.set(parsed.id, parsed);
          }
          if (relatedMap.size >= 12) break;
        }
      } catch {
        // Fallback silencioso
      }
    }

    return NextResponse.json({
      videoId,
      results: Array.from(relatedMap.values()),
    });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        videoId,
        results: [],
        error: (err as Error).message || 'No se pudieron obtener videos relacionados.',
      },
      { status: 200 }
    );
  }
}
