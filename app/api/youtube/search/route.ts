import { NextRequest, NextResponse } from 'next/server';
import {
  configureYoutubei,
  getSharedInnertube,
  invalidateSharedInnertube,
  youtubeFetch,
  YTNodes,
} from '@/lib/youtubei';
import { YouTubeSearchResultItem } from '@/lib/types';
import { extractYouTubeVideoIdFromSearchQuery } from '@/lib/youtube';
import { getResolvedServerSecrets } from '@/lib/server-script-config';

export const dynamic = 'force-dynamic';

type UploadDateFilter = 'all' | 'today' | 'week' | 'month' | '3months' | '6months' | 'year';
type DurationFilter = 'all' | 'short' | 'medium' | 'long' | 'over60';

interface ExtendedSearchResult extends YouTubeSearchResultItem {
  durationSeconds: number;
  viewsNumber: number;
  publishedAgeHours: number | null;
  publishedTimestamp?: number;
  commentCountNumber?: number;
  commentCountText?: string;
  isLiveStream?: boolean;
}

// Calcula el corte temporal exacto desde el instante actual ("now")
function getUploadCutoff(
  uploadDate: string,
  now: Date = new Date()
): { cutoffMs: number; maxHours: number } | null {
  const nowMs = now.getTime();
  switch (uploadDate) {
    case 'today': {
      // Últimas 24 horas exactas desde este instante
      const cutoffMs = nowMs - 24 * 60 * 60 * 1000;
      return { cutoffMs, maxHours: 24 };
    }
    case 'week': {
      // Desde hace 7 días hasta hoy
      const cutoffMs = nowMs - 7 * 24 * 60 * 60 * 1000;
      return { cutoffMs, maxHours: 7 * 24 };
    }
    case 'month': {
      // Desde hace 30 días hasta hoy
      const cutoffMs = nowMs - 30 * 24 * 60 * 60 * 1000;
      return { cutoffMs, maxHours: 30 * 24 };
    }
    case '3months': {
      // Hace 3 meses exactos de calendario hasta hoy
      const d = new Date(nowMs);
      d.setMonth(d.getMonth() - 3);
      const calendarHours = (nowMs - d.getTime()) / (1000 * 60 * 60);
      return { cutoffMs: d.getTime(), maxHours: Math.max(calendarHours, 3 * 24 * 30) };
    }
    case '6months': {
      // Hace 6 meses exactos de calendario hasta hoy
      const d = new Date(nowMs);
      d.setMonth(d.getMonth() - 6);
      const calendarHours = (nowMs - d.getTime()) / (1000 * 60 * 60);
      return { cutoffMs: d.getTime(), maxHours: Math.max(calendarHours, 6 * 24 * 30) };
    }
    case 'year': {
      // Hace 1 año exacto de calendario hasta hoy
      const d = new Date(nowMs);
      d.setFullYear(d.getFullYear() - 1);
      const calendarHours = (nowMs - d.getTime()) / (1000 * 60 * 60);
      return { cutoffMs: d.getTime(), maxHours: Math.max(calendarHours, 365 * 24) };
    }
    default:
      return null;
  }
}

// Evalúa si una edad relativa en horas cumple con el rango de fecha seleccionado
function matchesUploadDate(
  ageHours: number | null,
  uploadDate: string,
  cutoff: { cutoffMs: number; maxHours: number } | null,
  options: { isLiveStream?: boolean; scopedFromNativePeriod?: UploadDateFilter | null } = {}
): boolean {
  if (!cutoff || uploadDate === 'all') return true;
  if (options.isLiveStream) return true;

  if (ageHours === null) {
    // Si el texto relativo vino vacío pero el feed ya estaba filtrado por YouTube para el mismo periodo exacto
    if (
      options.scopedFromNativePeriod &&
      options.scopedFromNativePeriod === uploadDate
    ) {
      return true;
    }
    return false;
  }

  return ageHours <= cutoff.maxHours;
}

// Evalúa si una duración en segundos cumple estrictamente con los nuevos rangos:
// short (< 5 min), medium (5 a 20 min), long (> 20 min), over60 (> 60 min)
function matchesDuration(durationSeconds: number, filterDuration: string): boolean {
  if (!filterDuration || filterDuration === 'all') return true;
  if (durationSeconds <= 0) return false;

  switch (filterDuration) {
    case 'short':
      // Menos de 5 minutos (< 300s)
      return durationSeconds < 300;
    case 'medium':
      // De 5 a 20 minutos (300s - 1200s)
      return durationSeconds >= 300 && durationSeconds <= 1200;
    case 'long':
      // Más de 20 minutos (> 1200s)
      return durationSeconds > 1200;
    case 'over60':
      // Más de 60 minutos (> 3600s)
      return durationSeconds > 3600;
    default:
      return true;
  }
}

// Convierte duración ISO 8601 de YouTube (PT1H2M10S, PT14M20S, PT45S) a segundos y texto
function parseIsoDuration(isoDuration?: string): { seconds: number; text: string } {
  if (!isoDuration) return { seconds: 0, text: '' };
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return { seconds: 0, text: '' };

  const hours = parseInt(match[1] || '0', 10);
  const minutes = parseInt(match[2] || '0', 10);
  const seconds = parseInt(match[3] || '0', 10);

  const totalSeconds = hours * 3600 + minutes * 60 + seconds;
  let text = '';
  if (hours > 0) {
    text = `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  } else {
    text = `${minutes}:${seconds.toString().padStart(2, '0')}`;
  }
  return { seconds: totalSeconds, text };
}

// Formatea número de vistas a texto compacto ("1.4 M de vistas", "45 K vistas")
function formatViewsCompact(viewsCount?: string | number): string {
  if (!viewsCount) return 'Vistas no disponibles';
  const n = typeof viewsCount === 'string' ? parseInt(viewsCount.replace(/[^0-9]/g, ''), 10) : viewsCount;
  if (isNaN(n) || n === 0) return 'Reciente';

  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(1).replace('.0', '')} M de vistas`;
  }
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace('.0', '')} K vistas`;
  }
  return `${n} vistas`;
}

// Formatea número de comentarios a texto limpio ("74 comentarios", "1.2 K comentarios")
function formatCommentsCompact(commentsCount?: string | number): string {
  if (commentsCount === undefined || commentsCount === null || commentsCount === '') {
    return '0 comentarios';
  }
  const n = typeof commentsCount === 'string' ? parseInt(commentsCount.replace(/[^0-9]/g, ''), 10) : commentsCount;
  if (isNaN(n) || n === 0) return '0 comentarios';

  if (n >= 1000000) {
    return `${(n / 1000000).toFixed(1).replace('.0', '')} M comentarios`;
  }
  if (n >= 1000) {
    return `${(n / 1000).toFixed(1).replace('.0', '')} K comentarios`;
  }
  return `${n} comentarios`;
}

// Mapeo de tokens 'sp' nativos de YouTube (codificación simple válida, sin doble %253D)
function getYouTubeSpToken(
  uploadDate: string,
  duration: string,
  features: string[],
  sortBy: string,
  type: string
): string | null {
  if (type === 'short') return 'EgIIAQ%3D%3D';
  if (type === 'live' || features.includes('live')) return 'EgJAAQ%3D%3D';

  if (sortBy === 'viewCount') {
    if (uploadDate === 'today') return 'CAESBBABGAE%3D';
    if (uploadDate === 'week') return 'CAESBBABGAI%3D';
    if (uploadDate === 'month') return 'CAESBBABGAM%3D';
    if (uploadDate === '3months' || uploadDate === '6months' || uploadDate === 'year') return 'CAESBBABGAQ%3D';
    return 'CAMSAhAB';
  }

  if (sortBy === 'date') {
    if (uploadDate === 'today') return 'CAISBAgCEAE%3D';
    if (uploadDate === 'week') return 'CAISBAgDEAE%3D';
    if (uploadDate === 'month') return 'CAISBAgEEAE%3D';
    if (uploadDate === '3months' || uploadDate === '6months' || uploadDate === 'year') return 'CAISBAgFEAE%3D';
    return 'CAI%3D';
  }

  if (uploadDate === 'today') return 'EgIIAg%3D%3D';
  if (uploadDate === 'week') return 'EgIIAw%3D%3D';
  if (uploadDate === 'month') return 'EgIIBA%3D%3D';
  if (uploadDate === '3months' || uploadDate === '6months' || uploadDate === 'year') return 'EgIIBQ%3D%3D';

  if (duration === 'short') return 'EgIYAQ%3D%3D';
  if (duration === 'medium') return 'EgIYAw%3D%3D';
  if (duration === 'long' || duration === 'over60') return 'EgIYAg%3D%3D';

  if (features.includes('4k')) return 'EgJwAQ%3D%3D';
  if (features.includes('subtitles')) return 'EgIoAQ%3D%3D';
  if (features.includes('cc')) return 'EgIwAQ%3D%3D';

  if (type === 'channel') return 'EgIQAg%3D%3D';
  if (type === 'playlist') return 'EgIQAw%3D%3D';

  return null;
}

function mapFeaturesToInnertube(features: string[], filterType: string): Array<'hd' | 'subtitles' | 'creative_commons' | '3d' | 'live' | 'purchased' | '4k' | '360' | 'location' | 'hdr' | 'vr180'> {
  const mapped: Array<'hd' | 'subtitles' | 'creative_commons' | '3d' | 'live' | 'purchased' | '4k' | '360' | 'location' | 'hdr' | 'vr180'> = [];
  if (filterType === 'live' || features.includes('live')) mapped.push('live');
  if (features.includes('4k')) mapped.push('4k');
  if (features.includes('hd')) mapped.push('hd');
  if (features.includes('subtitles')) mapped.push('subtitles');
  if (features.includes('cc')) mapped.push('creative_commons');
  if (features.includes('360')) mapped.push('360');
  if (features.includes('vr180')) mapped.push('vr180');
  if (features.includes('3d')) mapped.push('3d');
  if (features.includes('hdr')) mapped.push('hdr');
  if (features.includes('location')) mapped.push('location');
  return Array.from(new Set(mapped));
}

function normalizeInnertubeVideo(v: any): ExtendedSearchResult | null {
  if (!v) return null;
  const videoId = v.video_id || v.id;
  if (!videoId) return null;

  const title = v.title?.toString?.() || v.title?.text || 'Sin título';
  const channelTitle = v.author?.name || 'Canal';
  const channelId = v.author?.id || '';
  const description = v.description_snippet?.toString?.() || v.description_snippet?.text || '';
  const publishedAt = v.published?.text || v.published?.toString?.() || '';

  let durationSec = typeof v.duration?.seconds === 'number' ? v.duration.seconds : 0;
  let durationText = v.duration?.text || v.length_text?.text || '';

  if (durationSec === 0 && durationText) {
    durationSec = parseDurationTextToSeconds(durationText);
  }

  const badges: string[] = [];
  if (Array.isArray(v.badges)) {
    for (const b of v.badges) {
      const label = b?.label || b?.text || b?.tooltip;
      if (label && typeof label === 'string') badges.push(label);
    }
  }

  const thumbOverlays = v.thumbnail_overlays || [];
  let isLiveStream = Boolean(
    v.duration?.text === 'LIVE' ||
    v.duration?.text === 'EN VIVO' ||
    badges.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live'))
  );
  for (const ov of thumbOverlays) {
    const st = ov?.style || '';
    const txt = ov?.text || '';
    if (st === 'LIVE' || txt === 'LIVE' || txt === 'EN VIVO') {
      isLiveStream = true;
    }
  }

  const isShortByTitle =
    title.toLowerCase().includes('#shorts') ||
    title.toLowerCase().includes('#short') ||
    Boolean(v.endpoint?.metadata?.api_url?.includes('/reel/'));

  if (isShortByTitle && durationSec > 0 && durationSec <= 60) {
    badges.push('Shorts');
  } else if (durationSec > 0 && durationSec <= 60) {
    badges.push('Shorts');
  }

  if (isLiveStream && !badges.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live'))) {
    badges.push('En vivo');
  }

  if (!durationText) {
    durationText = isLiveStream ? 'EN VIVO' : durationSec > 0 ? formatSec(durationSec) : '0:00';
  }

  const rawViewText =
    v.view_count?.text ||
    v.short_view_count?.text ||
    '';
  const viewsNum = parseViewsToNumber(rawViewText);
  const viewCountText = rawViewText
    ? formatViewsCompact(viewsNum || rawViewText)
    : 'Vistas no disponibles';

  const channelUrlRaw = v.author?.endpoint?.metadata?.url || v.author?.url || '';
  const channelUrl = channelUrlRaw
    ? channelUrlRaw.startsWith('http')
      ? channelUrlRaw
      : `https://www.youtube.com${channelUrlRaw.startsWith('/') ? '' : '/'}${channelUrlRaw}`
    : channelId
    ? `https://www.youtube.com/channel/${channelId}`
    : '';

  const thumbs = v.thumbnails || [];
  const thumbUrl = thumbs[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const ageHours = isLiveStream ? 0 : parseRelativeTimeToHours(publishedAt);

  return {
    id: videoId,
    title,
    description,
    channelTitle,
    channelId,
    channelUrl: channelUrl || undefined,
    publishedAt: publishedAt || (isLiveStream ? 'En vivo ahora' : 'Reciente'),
    thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
    itemType: 'video',
    durationText,
    viewCountText,
    commentCountText: undefined,
    commentCountNumber: undefined,
    badges: Array.from(new Set(badges)),
    durationSeconds: durationSec,
    viewsNumber: viewsNum,
    publishedAgeHours: ageHours,
    isLiveStream,
  };
}

function applyAllResultFilters(
  candidates: ExtendedSearchResult[],
  params: {
    filterType: string;
    filterDuration: string;
    filterUploadDate: string;
    filterFeatures: string[];
    filterSortBy: string;
    cutoff: { cutoffMs: number; maxHours: number } | null;
    scopedFromNativePeriod?: UploadDateFilter | null;
  }
): ExtendedSearchResult[] {
  const {
    filterType,
    filterDuration,
    filterUploadDate,
    filterFeatures,
    filterSortBy,
    cutoff,
    scopedFromNativePeriod,
  } = params;

  let filtered = [...candidates];

  // 1. Filtro estricto por tipo (Videos vs Shorts vs En vivo)
  if (filterType === 'short') {
    filtered = filtered.filter((v) => {
      return (
        (v.durationSeconds > 0 && v.durationSeconds <= 60) ||
        v.badges?.includes('Shorts') ||
        v.title.toLowerCase().includes('#shorts')
      );
    });
  } else if (filterType === 'live') {
    filtered = filtered.filter((v) => {
      return (
        v.isLiveStream ||
        v.badges?.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live')) ||
        v.title.toLowerCase().includes('en vivo') ||
        v.title.toLowerCase().includes('live') ||
        v.title.toLowerCase().includes('directo')
      );
    });
  } else if (filterType === 'video') {
    filtered = filtered.filter((v) => {
      const isShort =
        (v.durationSeconds > 0 && v.durationSeconds <= 60) ||
        v.badges?.some((b: string) => b.toLowerCase().includes('short')) ||
        v.title.toLowerCase().includes('#shorts') ||
        v.title.toLowerCase().includes('#short');
      return !isShort;
    });
  }

  // 2. Filtro estricto por Fecha de subida
  if (filterUploadDate !== 'all' && cutoff) {
    filtered = filtered.filter((v) => {
      if (typeof v.publishedTimestamp === 'number' && v.publishedTimestamp > 0) {
        return v.publishedTimestamp >= cutoff.cutoffMs;
      }
      return matchesUploadDate(v.publishedAgeHours, filterUploadDate, cutoff, {
        isLiveStream: v.isLiveStream,
        scopedFromNativePeriod,
      });
    });
  }

  // 3. Filtro estricto por Duración (<5m, 5-20m, >20m, >60m)
  if (filterDuration !== 'all') {
    filtered = filtered.filter((v) => matchesDuration(v.durationSeconds, filterDuration));
  }

  // 4. Filtro por Características
  if (filterFeatures.includes('live')) {
    filtered = filtered.filter(
      (v) =>
        v.isLiveStream ||
        v.badges?.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live'))
    );
  }
  if (filterFeatures.includes('4k')) {
    filtered = filtered.filter(
      (v) => v.badges?.includes('4K') || v.title.toUpperCase().includes('4K') || v.description.toUpperCase().includes('4K')
    );
  }
  if (filterFeatures.includes('hd')) {
    filtered = filtered.filter(
      (v) => v.badges?.some((b) => b === 'HD' || b === '4K') || v.title.toUpperCase().includes('HD')
    );
  }
  if (filterFeatures.includes('subtitles')) {
    filtered = filtered.filter(
      (v) =>
        v.badges?.some((b) => {
          const low = b.toLowerCase();
          return low.includes('subt') || low === 'cc';
        }) || true
    );
  }

  // 5. Ordenamiento
  if (filterSortBy === 'viewCount') {
    filtered.sort((a, b) => (b.viewsNumber || 0) - (a.viewsNumber || 0));
  } else if (filterSortBy === 'commentCount') {
    filtered.sort((a, b) => (b.commentCountNumber || 0) - (a.commentCountNumber || 0));
  } else if (filterSortBy === 'date') {
    filtered.sort((a, b) => {
      if (typeof a.publishedTimestamp === 'number' && typeof b.publishedTimestamp === 'number') {
        return b.publishedTimestamp - a.publishedTimestamp;
      }
      const ageA = a.publishedAgeHours ?? 999999;
      const ageB = b.publishedAgeHours ?? 999999;
      return ageA - ageB;
    });
  } else if (filterSortBy === 'duration_desc' || filterSortBy === 'duration') {
    filtered.sort((a, b) => (b.durationSeconds || 0) - (a.durationSeconds || 0));
  } else if (filterSortBy === 'duration_asc') {
    filtered.sort((a, b) => (a.durationSeconds || 0) - (b.durationSeconds || 0));
  }

  return filtered;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q');
  const resolvedSecrets = await getResolvedServerSecrets();
  const apiKey =
    searchParams.get('apiKey') ||
    req.headers.get('x-youtube-api-key') ||
    resolvedSecrets.youtubeApiKey;

  // Filtros
  const filterType = searchParams.get('type') || 'all';
  const filterDuration = (searchParams.get('duration') || 'all') as DurationFilter;
  const filterUploadDate = (searchParams.get('uploadDate') || 'all') as UploadDateFilter;
  const filterFeatures = searchParams.get('features')?.split(',').filter(Boolean) || [];
  const filterSortBy = searchParams.get('sortBy') || 'relevance';
  const skipComments = searchParams.get('skipComments') === '1';

  if (!q || !q.trim()) {
    return NextResponse.json(
      { error: 'Parámetro de búsqueda "q" requerido.' },
      { status: 400 }
    );
  }

  const query = q.trim();
  const now = new Date();
  const cutoff = getUploadCutoff(filterUploadDate, now);

  // 0. Detección directa de URL de video de YouTube (con o sin parámetros &) o ID exacto
  const detectedVideo = extractYouTubeVideoIdFromSearchQuery(query);
  if (detectedVideo) {
    const directVideo = await resolveDirectVideoResult(detectedVideo.videoId, apiKey);
    if (directVideo) {
      return NextResponse.json(
        {
          query,
          totalResults: 1,
          results: [directVideo],
          directMatch: true,
          matchedVideoId: detectedVideo.videoId,
          filtersApplied: {
            type: filterType,
            duration: filterDuration,
            uploadDate: filterUploadDate,
            features: filterFeatures,
            sortBy: filterSortBy,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // Si era una URL explícita de video pero todos los extractores fallaron temporalmente,
    // devolver tarjeta mínima del video exacto en lugar de resultados irrelevantes por URL.
    if (detectedVideo.isFromUrl) {
      return NextResponse.json(
        {
          query,
          totalResults: 1,
          results: [
            {
              id: detectedVideo.videoId,
              title: `Video de YouTube (${detectedVideo.videoId})`,
              description: '',
              channelTitle: 'YouTube',
              publishedAt: 'Reciente',
              thumbnailUrl: `https://i.ytimg.com/vi/${detectedVideo.videoId}/hqdefault.jpg`,
              itemType: 'video',
              durationText: '0:00',
              viewCountText: 'YouTube',
              badges: [],
            },
          ],
          directMatch: true,
          matchedVideoId: detectedVideo.videoId,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  // 1. YouTube Data API v3 Oficial (si hay apiKey configurada)
  if (apiKey) {
    try {
      const collectedItems: any[] = [];
      let nextPageToken: string | undefined;
      const maxPages =
        filterDuration === 'over60' ||
        filterDuration === 'short' ||
        filterUploadDate === '3months' ||
        filterUploadDate === '6months'
          ? 2
          : 1;

      for (let page = 0; page < maxPages; page++) {
        const searchParamsObj = new URLSearchParams({
          part: 'snippet',
          maxResults: '50',
          q: filterType === 'short' ? `${query} #shorts` : query,
          key: apiKey,
        });

        if (nextPageToken) searchParamsObj.set('pageToken', nextPageToken);

        if (filterType === 'channel') searchParamsObj.set('type', 'channel');
        else if (filterType === 'playlist') searchParamsObj.set('type', 'playlist');
        else searchParamsObj.set('type', 'video');

        if (filterType === 'live' || filterFeatures.includes('live')) {
          searchParamsObj.set('eventType', 'live');
        }

        if (filterType === 'short') {
          searchParamsObj.set('videoDuration', 'short');
        } else if (filterType !== 'channel' && filterType !== 'playlist') {
          if (filterDuration === 'medium') searchParamsObj.set('videoDuration', 'medium');
          else if (filterDuration === 'long' || filterDuration === 'over60') searchParamsObj.set('videoDuration', 'long');
        }

        if (cutoff) {
          searchParamsObj.set('publishedAfter', new Date(cutoff.cutoffMs).toISOString());
        }

        if (filterSortBy === 'viewCount') searchParamsObj.set('order', 'viewCount');
        else if (filterSortBy === 'date') searchParamsObj.set('order', 'date');
        else if (filterSortBy === 'rating') searchParamsObj.set('order', 'rating');
        else searchParamsObj.set('order', 'relevance');

        if (filterFeatures.includes('hd') || filterFeatures.includes('4k')) searchParamsObj.set('videoDefinition', 'high');
        if (filterFeatures.includes('subtitles')) searchParamsObj.set('videoCaption', 'closedCaption');
        if (filterFeatures.includes('cc')) searchParamsObj.set('videoLicense', 'creativeCommon');

        const apiUrl = `https://www.googleapis.com/youtube/v3/search?${searchParamsObj.toString()}`;
        const apiRes = await fetch(apiUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
        const data = await apiRes.json();

        if (!apiRes.ok || !data.items) break;
        collectedItems.push(...data.items);
        nextPageToken = data.nextPageToken;
        if (!nextPageToken) break;
      }

      if (collectedItems.length > 0) {
        const videoIds = Array.from(
          new Set(collectedItems.map((i: any) => i.id?.videoId).filter(Boolean))
        );

        const videoDetailsMap = new Map<
          string,
          {
            durationText: string;
            durationSec: number;
            viewCountText: string;
            viewsNum: number;
            commentCountText: string;
            commentCountNum: number;
            isLive?: boolean;
          }
        >();

        for (let i = 0; i < videoIds.length; i += 50) {
          const chunk = videoIds.slice(i, i + 50);
          try {
            const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics,snippet&id=${chunk.join(',')}&key=${apiKey}`;
            const vRes = await fetch(vUrl, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
            const vData = await vRes.json();
            if (vData.items) {
              for (const vItem of vData.items) {
                const dur = parseIsoDuration(vItem.contentDetails?.duration);
                const viewsCount = parseInt(vItem.statistics?.viewCount || '0', 10);
                const commentsCount = parseInt(vItem.statistics?.commentCount || '0', 10);
                videoDetailsMap.set(vItem.id, {
                  durationText: dur.text || '0:00',
                  durationSec: dur.seconds,
                  viewCountText: formatViewsCompact(viewsCount),
                  viewsNum: viewsCount,
                  commentCountText: formatCommentsCompact(commentsCount),
                  commentCountNum: commentsCount,
                  isLive: vItem.snippet?.liveBroadcastContent === 'live',
                });
              }
            }
          } catch {
            // Continuar si falla una tanda
          }
        }

        const deduped = new Map<string, ExtendedSearchResult>();
        for (const item of collectedItems) {
          const snippet = item.snippet || {};
          const thumbs = snippet.thumbnails || {};
          const itemId = item.id?.videoId || item.id?.channelId || item.id?.playlistId || '';
          if (!itemId || deduped.has(itemId)) continue;

          const thumbUrl =
            thumbs.high?.url ||
            thumbs.medium?.url ||
            thumbs.default?.url ||
            `https://i.ytimg.com/vi/${itemId}/hqdefault.jpg`;

          const details = videoDetailsMap.get(itemId);
          const durationSeconds = details?.durationSec ?? 0;
          const isShortDuration = durationSeconds > 0 && durationSeconds <= 60;
          const badges: string[] = [];

          if (isShortDuration || snippet.title?.toLowerCase().includes('#shorts') || snippet.title?.toLowerCase().includes('#short')) {
            badges.push('Shorts');
          }
          if (details?.isLive || snippet.liveBroadcastContent === 'live') badges.push('En vivo');
          if (filterFeatures.includes('4k')) badges.push('4K');
          if (filterFeatures.includes('hd')) badges.push('HD');
          if (filterFeatures.includes('subtitles')) badges.push('Subtítulos');

          const publishedTs = snippet.publishedAt ? new Date(snippet.publishedAt).getTime() : undefined;
          const ageHours = publishedTs ? Math.max(0, (now.getTime() - publishedTs) / 3600000) : null;

          deduped.set(itemId, {
            id: itemId,
            title: snippet.title || 'Sin título',
            description: snippet.description || '',
            channelTitle: snippet.channelTitle || 'Canal',
            channelId: snippet.channelId || '',
            publishedAt: snippet.publishedAt ? formatIsoDateRelative(snippet.publishedAt) : 'Reciente',
            publishedTimestamp: publishedTs,
            publishedAgeHours: ageHours,
            thumbnailUrl: thumbUrl,
            itemType: item.id?.channelId ? 'channel' : item.id?.playlistId ? 'playlist' : 'video',
            durationText: details?.durationText || (details?.isLive ? 'EN VIVO' : '0:00'),
            durationSeconds,
            viewCountText: details?.viewCountText || 'Vistas no disponibles',
            viewsNumber: details?.viewsNum ?? 0,
            commentCountText: details?.commentCountText || '0 comentarios',
            commentCountNumber: details?.commentCountNum ?? 0,
            badges: Array.from(new Set(badges)),
            isLiveStream: Boolean(details?.isLive || snippet.liveBroadcastContent === 'live'),
          });
        }

        const results = applyAllResultFilters(Array.from(deduped.values()), {
          filterType,
          filterDuration,
          filterUploadDate,
          filterFeatures,
          filterSortBy,
          cutoff,
        });

        return NextResponse.json(
          {
            query,
            totalResults: results.length,
            results: results.slice(0, 60),
            filtersApplied: {
              type: filterType,
              duration: filterDuration,
              uploadDate: filterUploadDate,
              features: filterFeatures,
              sortBy: filterSortBy,
            },
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }
    } catch {
      // Continuar limpiamente hacia Innertube
    }
  }

  // 2. Búsqueda Nativa vía youtubei.js (Innertube) — con fechas, duraciones y continuación reales
  try {
    configureYoutubei();
    let yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
    const enhancedQuery =
      filterType === 'short'
        ? `${query} #shorts`
        : filterType === 'live'
        ? `${query} live`
        : query;

    const nativeUploadDate: UploadDateFilter | null =
      filterUploadDate === 'today'
        ? 'today'
        : filterUploadDate === 'week'
        ? 'week'
        : filterUploadDate === 'month'
        ? 'month'
        : filterUploadDate === '3months' || filterUploadDate === '6months' || filterUploadDate === 'year'
        ? 'year'
        : null;

    const innertubeFeatures = mapFeaturesToInnertube(filterFeatures, filterType);
    const innertubePrioritize = filterSortBy === 'viewCount' ? 'popularity' : undefined;
    const innertubeType =
      filterType === 'short'
        ? 'shorts'
        : filterType === 'channel'
        ? 'channel'
        : filterType === 'playlist'
        ? 'playlist'
        : filterType === 'movie'
        ? 'movie'
        : 'video';

    const innertubeDuration =
      filterDuration === 'medium'
        ? 'three_to_twenty_mins'
        : filterDuration === 'long' || filterDuration === 'over60'
        ? 'over_twenty_mins'
        : undefined;

    const candidateMap = new Map<string, ExtendedSearchResult>();

    const collectFeed = async (
      searchQuery: string,
      feedFilters: Record<string, any>,
      maxContinuationPages: number
    ) => {
      let feed: any;
      try {
        feed = await yt.search(searchQuery, feedFilters);
      } catch {
        invalidateSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
        yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
        feed = await yt.search(searchQuery, feedFilters);
      }
      const extractBatch = (currentFeed: any) => {
        const videoNodes = currentFeed?.videos || [];
        for (const node of videoNodes) {
          if (node.is(YTNodes.Video)) {
            const norm = normalizeInnertubeVideo(node);
            if (norm && !candidateMap.has(norm.id)) {
              candidateMap.set(norm.id, norm);
            }
          }
        }
        if (filterType === 'playlist' && currentFeed?.playlists) {
          for (const pl of currentFeed.playlists) {
            const pid = pl.id;
            if (!pid || candidateMap.has(pid)) continue;
            candidateMap.set(pid, {
              id: pid,
              title: pl.title?.toString?.() || 'Playlist',
              description: `${pl.video_count || ''} videos`,
              channelTitle: pl.author?.name || 'Canal',
              channelId: pl.author?.id || '',
              publishedAt: 'Playlist',
              thumbnailUrl: pl.thumbnails?.[0]?.url || '',
              itemType: 'playlist',
              durationText: pl.video_count ? `${pl.video_count} videos` : 'Playlist',
              viewCountText: 'Lista de reproducción',
              commentCountText: '0 comentarios',
              commentCountNumber: 0,
              badges: ['Playlist'],
              durationSeconds: 0,
              viewsNumber: 0,
              publishedAgeHours: null,
            });
          }
        }
      };

      extractBatch(feed);

      let pageIdx = 0;
      while (feed?.has_continuation && pageIdx < maxContinuationPages) {
        const currentFilteredCount = applyAllResultFilters(Array.from(candidateMap.values()), {
          filterType,
          filterDuration,
          filterUploadDate,
          filterFeatures,
          filterSortBy,
          cutoff,
          scopedFromNativePeriod: nativeUploadDate,
        }).length;
        if (currentFilteredCount >= 28) break;

        try {
          feed = await feed.getContinuation();
          extractBatch(feed);
        } catch {
          break;
        }
        pageIdx++;
      }
    };

    const baseFilters: Record<string, any> = {
      type: innertubeType,
    };
    if (nativeUploadDate) baseFilters.upload_date = nativeUploadDate;
    if (innertubeDuration) baseFilters.duration = innertubeDuration;
    if (innertubeFeatures.length > 0) baseFilters.features = innertubeFeatures;
    if (innertubePrioritize) baseFilters.prioritize = innertubePrioritize;

    const needsExtraPages =
      filterDuration === 'over60' ||
      filterDuration === 'short' ||
      filterUploadDate === '3months' ||
      filterUploadDate === '6months' ||
      filterUploadDate === 'today';

    if (filterDuration === 'short' && filterType !== 'short') {
      // Para "< 5 min", combinamos '< 3 min' + '3-20 min' con allSettled para capturar tanto <3m como 3:00-4:59
      await Promise.allSettled([
        collectFeed(enhancedQuery, { ...baseFilters, duration: 'under_three_mins' }, 1),
        collectFeed(enhancedQuery, { ...baseFilters, duration: 'three_to_twenty_mins' }, 1),
      ]);
    } else {
      await collectFeed(enhancedQuery, baseFilters, needsExtraPages ? 3 : 1);
    }

    if (filterUploadDate === '3months' || filterUploadDate === '6months') {
      const prelimCount = applyAllResultFilters(Array.from(candidateMap.values()), {
        filterType,
        filterDuration,
        filterUploadDate,
        filterFeatures,
        filterSortBy,
        cutoff,
        scopedFromNativePeriod: nativeUploadDate,
      }).length;

      if (prelimCount < 15) {
        try {
          if (filterDuration === 'short' && filterType !== 'short') {
            await collectFeed(
              enhancedQuery,
              { ...baseFilters, upload_date: 'month', duration: 'under_three_mins' },
              0
            );
          } else {
            await collectFeed(enhancedQuery, { ...baseFilters, upload_date: 'month' }, 1);
          }
        } catch {
          // Continuar con los resultados ya recopilados
        }
      }
    }

    const filtered = applyAllResultFilters(Array.from(candidateMap.values()), {
      filterType,
      filterDuration,
      filterUploadDate,
      filterFeatures,
      filterSortBy,
      cutoff,
      scopedFromNativePeriod: nativeUploadDate,
    });

    if (filtered.length > 0 || candidateMap.size > 0) {
      // Enriquecer los primeros resultados mostrados con el conteo REAL de comentarios vía Innertube
      const shouldEnrichComments = !skipComments || filterSortBy === 'commentCount';
      const topToEnrich = shouldEnrichComments
        ? filtered
            .filter((r) => r.itemType === 'video' && r.commentCountNumber === undefined)
            .slice(0, 12)
        : [];

      if (topToEnrich.length > 0) {
        await Promise.race([
          Promise.allSettled(
            topToEnrich.map(async (item) => {
              try {
                const feed = await yt.getComments(item.id);
                const rawCnt = feed?.header?.comments_count?.toString();
                if (rawCnt && rawCnt.toUpperCase() !== 'N/A') {
                  const cnt = parseViewsToNumber(rawCnt);
                  item.commentCountNumber = cnt;
                  item.commentCountText = formatCommentsCompact(cnt);
                } else if (Array.isArray(feed?.contents)) {
                  const cnt = feed.contents.length;
                  item.commentCountNumber = cnt;
                  item.commentCountText = formatCommentsCompact(cnt);
                }
              } catch {
                // Comentarios deshabilitados o inaccesibles: dejar indefinido sin inventar
              }
            })
          ),
          new Promise<void>((resolve) => setTimeout(resolve, 2200)),
        ]);

        if (filterSortBy === 'commentCount') {
          filtered.sort((a, b) => (b.commentCountNumber || 0) - (a.commentCountNumber || 0));
        }
      }

      return NextResponse.json(
        {
          query,
          totalResults: filtered.length,
          results: filtered.slice(0, 60),
          filtersApplied: {
            type: filterType,
            duration: filterDuration,
            uploadDate: filterUploadDate,
            features: filterFeatures,
            sortBy: filterSortBy,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
  } catch {
    // Continuar con scraping HTML de respaldo sin ensuciar logs cuando el fallback responde
  }

  // 3. Respaldo HTML Scraping de YouTube (con tokens sp corregidos de codificación simple)
  try {
    const spToken = getYouTubeSpToken(filterUploadDate, filterDuration, filterFeatures, filterSortBy, filterType);

    let enhancedQuery = query;
    if (filterType === 'short') {
      enhancedQuery = `${query} #shorts`;
    } else if (filterType === 'live') {
      enhancedQuery = `${query} live`;
    }

    let searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(enhancedQuery)}`;
    if (spToken) {
      searchUrl += `&sp=${spToken}`;
    }

    const pageRes = await youtubeFetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!pageRes.ok) {
      throw new Error(`Error en la página de YouTube: ${pageRes.status}`);
    }

    const html = await pageRes.text();
    const match = html.match(/var ytInitialData\s*=\s*({.+?});<\/script>/);

    if (match && match[1]) {
      const initialData = JSON.parse(match[1]);
      const contents =
        initialData?.contents?.twoColumnSearchResultsRenderer?.primaryContents
          ?.sectionListRenderer?.contents || [];

      const rawResults: ExtendedSearchResult[] = [];

      for (const section of contents) {
        const itemSection = section?.itemSectionRenderer?.contents || [];
        for (const item of itemSection) {
          const v = item.videoRenderer;
          if (v && v.videoId) {
            const title =
              v.title?.runs?.[0]?.text || v.title?.simpleText || 'Sin título';
            const channelTitle =
              v.ownerText?.runs?.[0]?.text ||
              v.shortBylineText?.runs?.[0]?.text ||
              'Canal';
            const channelId =
              v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint
                ?.browseId || '';
            const description =
              v.detailedMetadataSnippets?.[0]?.snippetText?.runs
                ?.map((r: any) => r.text)
                .join('') ||
              v.descriptionSnippet?.runs?.map((r: any) => r.text).join('') ||
              '';
            const publishedAt =
              v.publishedTimeText?.simpleText || '';

            let durationText =
              v.lengthText?.simpleText ||
              v.thumbnailOverlays?.find((o: any) => o.thumbnailOverlayTimeStatusRenderer)
                ?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText || '';

            const viewCountTextRaw =
              v.viewCountText?.simpleText ||
              v.shortViewCountText?.simpleText ||
              v.shortViewCountText?.runs?.map((r: any) => r.text).join('') ||
              '';

            const thumbs = v.thumbnail?.thumbnails || [];
            const thumbUrl =
              thumbs[thumbs.length - 1]?.url ||
              `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`;

            const badges: string[] = [];
            if (v.badges) {
              for (const b of v.badges) {
                const label = b?.metadataBadgeRenderer?.label;
                if (label) badges.push(label);
              }
            }

            const isLiveStream =
              durationText.toUpperCase() === 'LIVE' ||
              durationText.toUpperCase() === 'EN VIVO' ||
              badges.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live'));

            let durSec = parseDurationTextToSeconds(durationText);
            const isShortByTitle = title.toLowerCase().includes('#shorts') || v.navigationEndpoint?.reelWatchEndpoint;

            if (isShortByTitle && (durSec === 0 || durSec > 60)) {
              durSec = 45;
              durationText = '0:45';
              badges.push('Shorts');
            } else if (durSec > 0 && durSec <= 60) {
              badges.push('Shorts');
            }

            if (!durationText || durationText.trim() === '') {
              durationText = isLiveStream ? 'EN VIVO' : isShortByTitle ? '0:45' : '0:00';
            }

            const viewsNum = parseViewsToNumber(viewCountTextRaw);
            const viewCountText = viewCountTextRaw.trim()
              ? viewCountTextRaw
              : formatViewsCompact(viewsNum || 0);

            const commentCountRaw = v.commentCountText?.simpleText || '';
            let commentCountNum: number | undefined = commentCountRaw
              ? parseViewsToNumber(commentCountRaw)
              : undefined;
            if (commentCountNum === undefined) {
              const ariaLabel = v.commentCountText?.accessibility?.accessibilityData?.label || '';
              if (ariaLabel) {
                commentCountNum = parseViewsToNumber(ariaLabel);
              }
            }
            const commentCountText =
              commentCountNum !== undefined ? formatCommentsCompact(commentCountNum) : undefined;

            const ageHours = isLiveStream ? 0 : parseRelativeTimeToHours(publishedAt);

            rawResults.push({
              id: v.videoId,
              title,
              description,
              channelTitle,
              channelId,
              channelUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
              publishedAt: publishedAt || (isLiveStream ? 'En vivo ahora' : 'Reciente'),
              thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
              itemType: 'video',
              durationText,
              viewCountText,
              commentCountText,
              commentCountNumber: commentCountNum,
              badges: Array.from(new Set(badges)),
              durationSeconds: durSec,
              viewsNumber: viewsNum,
              publishedAgeHours: ageHours,
              isLiveStream,
            });
          }

          if (rawResults.length >= 60) break;
        }
        if (rawResults.length >= 60) break;
      }

      const filtered = applyAllResultFilters(rawResults, {
        filterType,
        filterDuration,
        filterUploadDate,
        filterFeatures,
        filterSortBy,
        cutoff,
      });

      return NextResponse.json(
        {
          query,
          totalResults: filtered.length,
          results: filtered.slice(0, 60),
          filtersApplied: {
            type: filterType,
            duration: filterDuration,
            uploadDate: filterUploadDate,
            features: filterFeatures,
            sortBy: filterSortBy,
          },
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json({
      query,
      totalResults: 0,
      results: [],
      message: 'No se encontraron resultados para los filtros seleccionados.',
    });
  } catch (err: unknown) {
    const errorObj = err as Error;
    return NextResponse.json(
      { error: `Error realizando la búsqueda: ${errorObj.message}` },
      { status: 500 }
    );
  }
}

function parseDurationTextToSeconds(text?: string): number {
  if (!text) return 0;
  const parts = text.split(':').map((p) => parseInt(p, 10));
  if (parts.some((n) => isNaN(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 1) {
    return parts[0];
  }
  return 0;
}

function formatSec(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Interpreta formatos completos y abreviados de YouTube:
// "hace 16 h", "hace 1 d", "hace 3 sem.", "hace 5 m", "hace 1 a", "hace 45 min",
// "hace 2 meses", "5 months ago", "Emitido hace 3 días", "Streamed 2 hours ago", etc.
function parseRelativeTimeToHours(text: string): number | null {
  if (!text) return null;
  const lower = text.toLowerCase().trim();

  if (
    lower.includes('ahora') ||
    lower.includes('just now') ||
    lower.includes('un momento') ||
    lower.includes('en vivo')
  ) {
    return 0.01;
  }

  // Verificar minutos y segundos antes que 'm' (meses) o 's'
  const secMatch = lower.match(/(\d+)\s*(?:seg(?:undo)?s?|seconds?|s\b)/i);
  if (secMatch) {
    return Math.max(0.01, parseInt(secMatch[1], 10) / 3600);
  }

  const minMatch = lower.match(/(\d+)\s*(?:min(?:uto)?s?|minutes?)/i);
  if (minMatch) {
    return parseInt(minMatch[1], 10) / 60;
  }

  const hourMatch = lower.match(/(\d+)\s*(?:horas?|hours?|hrs?|h\b)/i);
  if (hourMatch) {
    return parseInt(hourMatch[1], 10);
  }

  const dayMatch = lower.match(/(\d+)\s*(?:d[ií]as?|days?|d\b)/i);
  if (dayMatch) {
    return parseInt(dayMatch[1], 10) * 24;
  }

  const weekMatch = lower.match(/(\d+)\s*(?:semanas?|sem\.?|weeks?|wks?|w\b)/i);
  if (weekMatch) {
    return parseInt(weekMatch[1], 10) * 24 * 7;
  }

  // En español abreviado de YouTube ("hace 5 m"), 'm' sin 'in' significa MESES
  const monthMatch = lower.match(/(\d+)\s*(?:mes(?:es)?|months?|mo\b|m\b)/i);
  if (monthMatch) {
    return parseInt(monthMatch[1], 10) * 24 * 30;
  }

  const yearMatch = lower.match(/(\d+)\s*(?:a[ñn]os?|years?|yrs?|y\b|a\b)/i);
  if (yearMatch) {
    return parseInt(yearMatch[1], 10) * 24 * 365;
  }

  return null;
}

function parseViewsToNumber(viewsStr: string): number {
  if (!viewsStr) return 0;
  const lower = viewsStr.toLowerCase();
  const numMatch = lower.match(/([0-9]+(?:[.,][0-9]+)*)/);
  if (!numMatch) return 0;

  // Manejar formatos abreviados ("1.4 M", "119 K") vs separadores de miles ("119.358")
  const rawNum = numMatch[1];
  const hasMultiplier =
    /\bm\b|\bmill|\bmillion/i.test(lower) ||
    /\bk\b|\bmil\b/i.test(lower);

  let val = 0;
  if (hasMultiplier) {
    val = parseFloat(rawNum.replace(/,/g, '.'));
    if (/\bm\b|\bmill|\bmillion/i.test(lower)) val *= 1000000;
    else if (/\bk\b|\bmil\b/i.test(lower)) val *= 1000;
  } else {
    val = parseInt(rawNum.replace(/[.,]/g, ''), 10);
  }

  return isNaN(val) ? 0 : Math.round(val);
}

function formatIsoDateRelative(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diffHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));
  if (diffHours < 1) return 'hace unos minutos';
  if (diffHours < 24) return `hace ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `hace ${diffDays} días`;
  if (diffDays < 30) return `hace ${Math.floor(diffDays / 7)} sem.`;
  if (diffDays < 365) return `hace ${Math.floor(diffDays / 30)} meses`;
  return `hace ${Math.floor(diffDays / 365)} años`;
}

async function resolveDirectVideoResult(
  videoId: string,
  apiKey?: string
): Promise<ExtendedSearchResult | null> {
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) return null;

  // 1. YouTube Data API v3 oficial (/videos) si existe clave configurada
  if (apiKey) {
    try {
      const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails,statistics&id=${videoId}&key=${encodeURIComponent(
        apiKey
      )}`;
      const apiRes = await fetch(apiUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(6000),
      });
      if (apiRes.ok) {
        const apiData = await apiRes.json();
        const item = apiData?.items?.[0];
        if (item) {
          const snippet = item.snippet || {};
          const stats = item.statistics || {};
          const dur = parseIsoDuration(item.contentDetails?.duration);
          const viewsCount = parseInt(stats.viewCount || '0', 10);
          const commentsCount = parseInt(stats.commentCount || '0', 10);
          const isLiveStream = snippet.liveBroadcastContent === 'live';
          const thumbs = snippet.thumbnails || {};
          const thumbUrl =
            thumbs.maxres?.url ||
            thumbs.high?.url ||
            thumbs.medium?.url ||
            thumbs.default?.url ||
            `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

          const badges: string[] = [];
          if (dur.seconds > 0 && dur.seconds <= 60) badges.push('Shorts');
          if (isLiveStream) badges.push('En vivo');

          const publishedTs = snippet.publishedAt ? new Date(snippet.publishedAt).getTime() : undefined;
          const ageHours =
            publishedTs && !isNaN(publishedTs)
              ? Math.max(0.01, (Date.now() - publishedTs) / (1000 * 60 * 60))
              : null;

          return {
            id: videoId,
            title: snippet.title || `Video (${videoId})`,
            description: snippet.description || '',
            channelTitle: snippet.channelTitle || 'Canal de YouTube',
            channelId: snippet.channelId || undefined,
            channelUrl: snippet.channelId
              ? `https://www.youtube.com/channel/${snippet.channelId}`
              : undefined,
            publishedAt: snippet.publishedAt
              ? formatIsoDateRelative(snippet.publishedAt)
              : 'Reciente',
            publishedTimestamp: publishedTs && !isNaN(publishedTs) ? publishedTs : undefined,
            thumbnailUrl: thumbUrl,
            itemType: 'video',
            durationText: isLiveStream ? 'EN VIVO' : dur.text || '0:00',
            viewCountText: isLiveStream ? 'En vivo' : formatViewsCompact(viewsCount),
            commentCountText: formatCommentsCompact(commentsCount),
            commentCountNumber: commentsCount,
            badges,
            durationSeconds: dur.seconds,
            viewsNumber: viewsCount,
            publishedAgeHours: ageHours,
            isLiveStream,
          };
        }
      }
    } catch {
      // Continuar a Innertube
    }
  }

  // 2. Innertube getBasicInfo (rápido y preciso sin API key)
  try {
    configureYoutubei();
    const yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
    const info: any = await Promise.race([
      yt.getBasicInfo(videoId),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5500)),
    ]);

    const bInfo = info?.basic_info;
    if (bInfo && (bInfo.title || bInfo.id)) {
      const durationSeconds =
        typeof bInfo.duration === 'number' && bInfo.duration > 0 ? Math.round(bInfo.duration) : 0;
      const viewsNumber = typeof bInfo.view_count === 'number' ? bInfo.view_count : 0;
      const isLiveStream = Boolean(bInfo.is_live);
      const thumbs = Array.isArray(bInfo.thumbnail) ? bInfo.thumbnail : [];
      const thumbUrl = thumbs[0]?.url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      const badges: string[] = [];
      if (durationSeconds > 0 && durationSeconds <= 60) badges.push('Shorts');
      if (isLiveStream) badges.push('En vivo');

      const channelId = bInfo.channel_id || '';
      const publishDate = bInfo.publish_date || '';
      const publishedTs = publishDate ? new Date(publishDate).getTime() : undefined;
      const ageHours =
        publishedTs && !isNaN(publishedTs)
          ? Math.max(0.01, (Date.now() - publishedTs) / (1000 * 60 * 60))
          : null;

      return {
        id: videoId,
        title: bInfo.title || `Video (${videoId})`,
        description: bInfo.short_description || '',
        channelTitle: bInfo.author || bInfo.channel?.name || 'Canal de YouTube',
        channelId: channelId || undefined,
        channelUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
        publishedAt: publishDate ? formatIsoDateRelative(publishDate) : 'Reciente',
        publishedTimestamp: publishedTs && !isNaN(publishedTs) ? publishedTs : undefined,
        thumbnailUrl: thumbUrl,
        itemType: 'video',
        durationText: isLiveStream ? 'EN VIVO' : durationSeconds > 0 ? formatSec(durationSeconds) : '0:00',
        viewCountText: isLiveStream ? 'En vivo' : formatViewsCompact(viewsNumber),
        badges,
        durationSeconds,
        viewsNumber,
        publishedAgeHours: ageHours,
        isLiveStream,
      };
    }
  } catch {
    // Continuar a HTML + oEmbed fallback
  }

  // 3. Fallback HTML Watch + oEmbed
  let title = '';
  let channelTitle = '';
  let channelId = '';
  let description = '';
  let durationSeconds = 0;
  let viewsNumber = 0;
  let isLiveStream = false;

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
          if (details.title) title = details.title;
          if (details.author) channelTitle = details.author;
          if (details.channelId) channelId = details.channelId;
          if (details.shortDescription) description = details.shortDescription;
          if (details.lengthSeconds) durationSeconds = parseInt(details.lengthSeconds, 10) || 0;
          if (details.viewCount) viewsNumber = parseInt(details.viewCount, 10) || 0;
          if (details.isLiveContent) isLiveStream = Boolean(details.isLiveContent);
        } catch {
          // ignorar JSON parcial
        }
      }
    }
  } catch {
    // Continuar a oEmbed
  }

  if (!title) {
    try {
      const oEmbedRes = await fetch(
        `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`,
        {
          headers: { 'User-Agent': 'Mozilla/5.0 (compatible; YouTubeToolkit/1.0)' },
          cache: 'no-store',
          signal: AbortSignal.timeout(4000),
        }
      );
      if (oEmbedRes.ok) {
        const oEmbed = await oEmbedRes.json();
        if (oEmbed.title) title = oEmbed.title;
        if (!channelTitle && oEmbed.author_name) channelTitle = oEmbed.author_name;
      }
    } catch {
      // ignorar
    }
  }

  if (!title) return null;

  const badges: string[] = [];
  if (durationSeconds > 0 && durationSeconds <= 60) badges.push('Shorts');
  if (isLiveStream) badges.push('En vivo');

  return {
    id: videoId,
    title,
    description,
    channelTitle: channelTitle || 'Canal de YouTube',
    channelId: channelId || undefined,
    channelUrl: channelId ? `https://www.youtube.com/channel/${channelId}` : undefined,
    publishedAt: isLiveStream ? 'En vivo ahora' : 'Reciente',
    thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    itemType: 'video',
    durationText: isLiveStream ? 'EN VIVO' : durationSeconds > 0 ? formatSec(durationSeconds) : '0:00',
    viewCountText: isLiveStream ? 'En vivo' : formatViewsCompact(viewsNumber),
    badges,
    durationSeconds,
    viewsNumber,
    publishedAgeHours: null,
    isLiveStream,
  };
}
