import { NextRequest, NextResponse } from 'next/server';
import {
  ChannelDetails,
  ChannelExternalLink,
  ChannelHomeSection,
  ChannelPlaylistItem,
  YouTubeSearchResultItem,
} from '@/lib/types';
import { configureYoutubei, getSharedInnertube } from '@/lib/youtubei';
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

function normalizeExternalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate.replace(/^\/+/, '')}`;
  }
  try {
    const parsed = new URL(candidate);
    if (
      /youtube\.com$/i.test(parsed.hostname) &&
      parsed.pathname === '/redirect'
    ) {
      const q = parsed.searchParams.get('q');
      if (q && /^https?:\/\//i.test(q)) {
        return q;
      }
    }
    return parsed.toString();
  } catch {
    return /^https?:\/\//i.test(candidate) ? candidate : '';
  }
}

function extractFallbackLinksFromDescription(description: string): ChannelExternalLink[] {
  if (!description) return [];
  const matches = description.match(/https?:\/\/[^\s<>"')\]}]+/gi) || [];
  const seen = new Set<string>();
  const out: ChannelExternalLink[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/[.,;:!?]+$/, '');
    const normalized = normalizeExternalUrl(clean);
    if (!normalized || seen.has(normalized.toLowerCase())) continue;
    seen.add(normalized.toLowerCase());
    try {
      const host = new URL(normalized).hostname.replace(/^www\./, '');
      out.push({ title: host, url: normalized });
    } catch {
      out.push({ title: clean, url: normalized });
    }
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeInnertubeChannelVideo(
  node: any,
  channelTitle: string,
  channelId: string,
  nowMs: number,
  options?: { forceShort?: boolean; forceLive?: boolean }
): ChannelVideoItem | null {
  if (!node) return null;

  const forceShort = Boolean(options?.forceShort);
  const forceLive = Boolean(options?.forceLive);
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
    if (
      item.content_type &&
      item.content_type !== 'VIDEO' &&
      item.content_type !== 'SHORT' &&
      item.content_type !== 'UNSPECIFIED'
    ) {
      return null;
    }
    const vId = item.content_id;
    if (!vId || typeof vId !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(vId)) return null;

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
      if (
        low.includes('hace ') ||
        low.includes('ago') ||
        low.includes('emitido') ||
        low.includes('streamed') ||
        low.includes('transmitido')
      ) {
        publishedAt = part;
      } else if (
        /\d/.test(part) &&
        (low.includes('vista') ||
          low.includes('visualiz') ||
          low.includes('view') ||
          low.includes('viendo') ||
          low.includes('watching') ||
          /^[\d.,]+\s*[km]?$/i.test(part))
      ) {
        rawViews = part;
      }
    }
    if (!rawViews && parts[0]) rawViews = parts[0];
    if (!publishedAt && parts[1]) publishedAt = parts[1];

    const viewsNum = parseViewsToNumber(rawViews);
    const isCurrentlyLiveText = /viendo|watching|en vivo|live now/i.test(rawViews);
    const viewCountText = rawViews
      ? /\bvista|\bvisual|\bview|\bviendo|\bwatching/i.test(rawViews)
        ? rawViews
        : formatViewsCompact(viewsNum)
      : '0 vistas';

    let durationText = '';
    const overlays = item.content_image?.overlays || [];
    for (const ov of overlays) {
      const badges = ov?.badges || [];
      for (const b of badges) {
        const bText = String(b?.text || '').trim();
        if (!bText) continue;
        if (/\d+:\d+/.test(bText)) {
          durationText = bText;
          break;
        }
        if (bText.toUpperCase() === 'LIVE' || bText.toUpperCase() === 'EN VIVO') {
          durationText = 'EN VIVO';
        }
      }
      if (durationText) break;
    }

    const durSec = parseDurationToSec(durationText);
    const thumbs = item.content_image?.image || [];
    const thumbUrl = thumbs[0]?.url || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
    const isShort =
      forceShort ||
      item.content_type === 'SHORT' ||
      (durSec > 0 && durSec <= 60) ||
      vTitle.toLowerCase().includes('#shorts');
    const isLiveNow = durationText === 'EN VIVO' || isCurrentlyLiveText;
    const isRecordedStream =
      forceLive ||
      /emitido|streamed|transmitido/i.test(publishedAt);

    const badges: string[] = [];
    if (isLiveNow) {
      badges.push('EN VIVO');
    } else if (isRecordedStream) {
      badges.push('Directo');
    } else if (isShort) {
      badges.push('Shorts');
    }

    return {
      id: vId,
      title: vTitle,
      description: '',
      channelTitle,
      channelId,
      publishedAt: publishedAt || (isLiveNow ? 'Transmitiendo ahora' : 'Reciente'),
      publishedTimestamp: isLiveNow ? nowMs : parseRelativeTimeToTimestamp(publishedAt, nowMs),
      thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
      itemType: 'video',
      durationText: isLiveNow ? 'EN VIVO' : durationText || '0:00',
      durationSeconds: durSec,
      viewCountText,
      viewsNumber: viewsNum,
      badges,
    };
  }

  // Caso C: Formato clásico Video / GridVideo / CompactVideo / PlaylistVideo / ChannelVideoPlayer
  const vId = item.video_id || item.id;
  if (!vId || typeof vId !== 'string' || !/^[a-zA-Z0-9_-]{11}$/.test(vId)) return null;

  const vTitle = item.title?.text || item.title?.toString?.() || 'Video';
  const rawViews = item.view_count?.text || item.short_view_count?.text || '';
  const publishedAt =
    item.published?.text ||
    item.published?.toString?.() ||
    item.published_time?.text ||
    '';
  const durationText = item.duration?.text || item.length_text?.text || '';
  const durSec =
    typeof item.duration?.seconds === 'number'
      ? item.duration.seconds
      : parseDurationToSec(durationText);
  const viewsNum = parseViewsToNumber(rawViews);
  const thumbs = item.thumbnails || [];
  const thumbUrl = thumbs[0]?.url || `https://i.ytimg.com/vi/${vId}/hqdefault.jpg`;
  const isShort =
    forceShort || (durSec > 0 && durSec <= 60) || vTitle.toLowerCase().includes('#shorts');

  const nodeBadges: string[] = Array.isArray(item.badges)
    ? item.badges.map((b: any) => String(b?.label || b?.text || '')).filter(Boolean)
    : [];
  const isLiveNow =
    item.is_live === true ||
    /en vivo|live/i.test(durationText) ||
    nodeBadges.some((b) => /en vivo|live/i.test(b)) ||
    /viendo|watching/i.test(rawViews);
  const isRecordedStream =
    forceLive || /emitido|streamed|transmitido/i.test(publishedAt);

  const badges: string[] = [];
  if (isLiveNow) {
    badges.push('EN VIVO');
  } else if (isRecordedStream) {
    badges.push('Directo');
  } else if (isShort) {
    badges.push('Shorts');
  }

  return {
    id: vId,
    title: vTitle,
    description: item.description_snippet?.toString?.() || item.description?.text || '',
    channelTitle,
    channelId,
    publishedAt: publishedAt || (isLiveNow ? 'Transmitiendo ahora' : 'Reciente'),
    publishedTimestamp: isLiveNow ? nowMs : parseRelativeTimeToTimestamp(publishedAt, nowMs),
    thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
    itemType: 'video',
    durationText: isLiveNow ? 'EN VIVO' : durationText || '0:00',
    durationSeconds: durSec,
    viewCountText: rawViews
      ? /\bviendo|\bwatching/i.test(rawViews)
        ? rawViews
        : formatViewsCompact(viewsNum || rawViews)
      : '0 vistas',
    viewsNumber: viewsNum,
    badges,
  };
}

function normalizeInnertubePlaylist(node: any): ChannelPlaylistItem | null {
  if (!node) return null;
  const item = node.type === 'RichItem' && node.content ? node.content : node;

  // LockupView de tipo PLAYLIST
  if (item.type === 'LockupView' || item.content_id) {
    const id = String(item.content_id || '');
    if (!id) return null;
    if (
      item.content_type &&
      item.content_type !== 'PLAYLIST' &&
      item.content_type !== 'COURSE' &&
      item.content_type !== 'PODCAST' &&
      item.content_type !== 'ALBUM' &&
      !/^(PL|OL|UU|LL|FL|RD)/.test(id)
    ) {
      return null;
    }

    const title =
      item.metadata?.title?.text || item.metadata?.title?.toString?.() || 'Lista de reproducción';

    const thumbUrl =
      item.content_image?.primary_thumbnail?.image?.[0]?.url ||
      item.content_image?.image?.[0]?.url ||
      `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

    let videoCountText = '';
    const overlays = item.content_image?.primary_thumbnail?.overlays || item.content_image?.overlays || [];
    for (const ov of overlays) {
      for (const b of ov?.badges || []) {
        const t = String(b?.text || '').trim();
        if (t && /\d/.test(t)) {
          videoCountText = t;
          break;
        }
      }
      if (videoCountText) break;
    }

    if (!videoCountText) {
      const rows = item.metadata?.metadata?.metadata_rows || [];
      for (const row of rows) {
        for (const p of row?.metadata_parts || []) {
          const t = String(p?.text?.text || p?.text?.toString?.() || '').trim();
          if (/\d+\s*(?:v[ií]deo|episodio|pista)/i.test(t)) {
            videoCountText = t;
            break;
          }
        }
        if (videoCountText) break;
      }
    }

    const countMatch = videoCountText.match(/\d+/);
    const videoCount = countMatch ? parseInt(countMatch[0], 10) : undefined;

    return {
      id,
      title,
      thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
      videoCountText: videoCountText || (videoCount ? `${videoCount} videos` : 'Lista'),
      videoCount,
      url: `https://www.youtube.com/playlist?list=${id}`,
    };
  }

  // GridPlaylist / Playlist clásico
  const id = String(item.id || item.playlist_id || '');
  if (!id) return null;
  const title = item.title?.text || item.title?.toString?.() || 'Lista de reproducción';
  const thumbUrl =
    item.thumbnails?.[0]?.url ||
    item.thumbnail_renderer?.thumbnails?.[0]?.url ||
    item.sidebar_thumbnails?.[0]?.url ||
    '';
  const rawCount =
    item.video_count?.text ||
    item.video_count_short?.text ||
    item.video_count?.toString?.() ||
    '';
  const countNum = parseInt(String(rawCount).replace(/[^0-9]/g, ''), 10);

  return {
    id,
    title,
    thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
    videoCountText:
      rawCount && /\d/.test(rawCount)
        ? /video/i.test(rawCount)
          ? rawCount
          : `${countNum} videos`
        : 'Lista',
    videoCount: Number.isFinite(countNum) && countNum > 0 ? countNum : undefined,
    url: `https://www.youtube.com/playlist?list=${id}`,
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

interface InnertubeChannelTabsBundle {
  links: ChannelExternalLink[];
  extraViewCount?: string;
  extraJoinedDate?: string;
  extraCountry?: string;
  availableTabs: {
    home: boolean;
    videos: boolean;
    shorts: boolean;
    live: boolean;
    playlists: boolean;
  };
  videos: ChannelVideoItem[];
  shorts: ChannelVideoItem[];
  liveStreams: ChannelVideoItem[];
  playlists: ChannelPlaylistItem[];
  homeSections: ChannelHomeSection[];
}

function extractAboutInfo(aboutData: any): {
  links: ChannelExternalLink[];
  viewCount?: string;
  joinedDate?: string;
  country?: string;
  description?: string;
} {
  if (!aboutData) return { links: [] };
  const links: ChannelExternalLink[] = [];
  const seenUrls = new Set<string>();

  const pushLink = (title: string, rawUrl: string) => {
    const cleanUrl = normalizeExternalUrl(rawUrl);
    if (!cleanUrl || seenUrls.has(cleanUrl.toLowerCase())) return;
    seenUrls.add(cleanUrl.toLowerCase());
    let fallbackTitle = title.trim();
    if (!fallbackTitle) {
      try {
        fallbackTitle = new URL(cleanUrl).hostname.replace(/^www\./, '');
      } catch {
        fallbackTitle = cleanUrl;
      }
    }
    links.push({ title: fallbackTitle, url: cleanUrl });
  };

  // Formato moderno: AboutChannel -> metadata (AboutChannelView)
  const aboutView = aboutData?.metadata || aboutData;
  if (aboutView) {
    const viewLinks = aboutView.links;
    if (Array.isArray(viewLinks)) {
      for (const l of viewLinks) {
        const lTitle = l?.title?.text || l?.title?.toString?.() || '';
        const lUrl =
          l?.link?.runs?.[0]?.endpoint?.payload?.url ||
          l?.link?.endpoint?.payload?.url ||
          l?.link?.text ||
          l?.link?.toString?.() ||
          '';
        pushLink(lTitle, lUrl);
      }
    }

    // Formato clásico: ChannelAboutFullMetadata -> primary_links
    const primaryLinks = aboutView.primary_links;
    if (Array.isArray(primaryLinks)) {
      for (const l of primaryLinks) {
        const lTitle = l?.title?.text || l?.title?.toString?.() || '';
        const lUrl =
          l?.endpoint?.payload?.url ||
          l?.endpoint?.metadata?.url ||
          '';
        pushLink(lTitle, lUrl);
      }
    }

    const joinedRaw =
      aboutView.joined_date?.text ||
      aboutView.joined_date?.toString?.() ||
      '';
    const joinedDate = joinedRaw
      ? joinedRaw.replace(/^Se unió el\s+/i, '').replace(/^Joined\s+/i, '').trim()
      : undefined;

    const viewCount =
      (typeof aboutView.view_count === 'string'
        ? aboutView.view_count
        : aboutView.view_count?.text || aboutView.view_count?.toString?.()) || undefined;

    const country =
      (typeof aboutView.country === 'string'
        ? aboutView.country
        : aboutView.country?.text || aboutView.country?.toString?.()) || undefined;

    const description =
      (typeof aboutView.description === 'string'
        ? aboutView.description
        : aboutView.description?.text || aboutView.description?.toString?.()) || undefined;

    return { links, viewCount, joinedDate, country, description };
  }

  return { links };
}

function extractHomeSectionsFromChannel(
  chObj: any,
  channelTitle: string,
  channelId: string,
  nowMs: number
): ChannelHomeSection[] {
  if (!chObj) return [];
  const sections: ChannelHomeSection[] = [];
  const globalSeen = new Set<string>();

  try {
    const featuredPlayers = chObj.memo?.getType?.('ChannelVideoPlayer') || [];
    if (Array.isArray(featuredPlayers) && featuredPlayers.length > 0) {
      const featuredItems: ChannelVideoItem[] = [];
      for (const fp of featuredPlayers) {
        const norm = normalizeInnertubeChannelVideo(fp, channelTitle, channelId, nowMs);
        if (norm && !globalSeen.has(norm.id)) {
          globalSeen.add(norm.id);
          featuredItems.push(norm);
        }
      }
      if (featuredItems.length > 0) {
        sections.push({ title: 'Video destacado', items: featuredItems });
      }
    }
  } catch {
    // ignore
  }

  const shelves = chObj.shelves || [];
  for (const shelf of shelves) {
    const shelfTitle =
      shelf?.title?.text ||
      shelf?.title?.toString?.() ||
      shelf?.header?.title?.text ||
      'Destacados del canal';
    const rawItems =
      shelf?.items ||
      shelf?.content?.items ||
      shelf?.contents ||
      [];
    if (!Array.isArray(rawItems) || rawItems.length === 0) continue;

    const isShortsShelf =
      shelf?.type === 'ReelShelf' || /shorts/i.test(shelfTitle);
    const isLiveShelf = /directo|en vivo|live/i.test(shelfTitle);
    const items: ChannelVideoItem[] = [];
    for (const raw of rawItems) {
      const norm = normalizeInnertubeChannelVideo(raw, channelTitle, channelId, nowMs, {
        forceShort: isShortsShelf,
        forceLive: isLiveShelf,
      });
      if (norm && !globalSeen.has(norm.id)) {
        globalSeen.add(norm.id);
        items.push(norm);
      }
    }
    if (items.length > 0) {
      sections.push({ title: shelfTitle, items });
    }
  }

  return sections;
}

async function fetchPaginatedChannelVideos(
  starter: () => Promise<any>,
  channelTitle: string,
  channelId: string,
  nowMs: number,
  options: { forceShort?: boolean; forceLive?: boolean; maxItems: number; maxPages: number; maxMs: number }
): Promise<ChannelVideoItem[]> {
  const map = new Map<string, ChannelVideoItem>();
  const startedAt = Date.now();
  try {
    let feed = await Promise.race([
      starter(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), options.maxMs)),
    ]);

    const ingest = (f: any) => {
      const list = f?.videos || f?.contents || [];
      for (const node of list) {
        const norm = normalizeInnertubeChannelVideo(node, channelTitle, channelId, nowMs, {
          forceShort: options.forceShort,
          forceLive: options.forceLive,
        });
        if (norm && !map.has(norm.id)) {
          map.set(norm.id, norm);
        }
      }
    };

    ingest(feed);
    let page = 1;
    while (
      feed?.has_continuation &&
      map.size < options.maxItems &&
      page < options.maxPages &&
      Date.now() - startedAt < options.maxMs
    ) {
      try {
        feed = await feed.getContinuation();
        const before = map.size;
        ingest(feed);
        if (map.size === before) break;
        page++;
      } catch {
        break;
      }
    }
  } catch {
    // Pestaña no disponible en este canal
  }
  return Array.from(map.values());
}

async function fetchChannelTabsBundle(
  ch: any,
  channelTitle: string,
  channelId: string,
  description: string,
  nowMs: number,
  options: { includeVideos: boolean }
): Promise<InnertubeChannelTabsBundle> {
  const initialHomeSections = extractHomeSectionsFromChannel(ch, channelTitle, channelId, nowMs);

  const [aboutRes, videosRes, shortsRes, liveRes, playlistsRes, homeRes] =
    await Promise.allSettled([
      ch.getAbout(),
      options.includeVideos
        ? fetchPaginatedChannelVideos(() => ch.getVideos(), channelTitle, channelId, nowMs, {
            maxItems: 120,
            maxPages: 4,
            maxMs: 4500,
          })
        : Promise.resolve([]),
      ch.has_shorts !== false
        ? fetchPaginatedChannelVideos(() => ch.getShorts(), channelTitle, channelId, nowMs, {
            forceShort: true,
            maxItems: 60,
            maxPages: 2,
            maxMs: 3800,
          })
        : Promise.resolve([]),
      ch.has_live_streams !== false
        ? fetchPaginatedChannelVideos(() => ch.getLiveStreams(), channelTitle, channelId, nowMs, {
            forceLive: true,
            maxItems: 90,
            maxPages: 3,
            maxMs: 4200,
          })
        : Promise.resolve([]),
      ch.has_playlists !== false
        ? Promise.race([
            ch.getPlaylists(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3800)),
          ])
        : Promise.resolve(null),
      initialHomeSections.length === 0 && ch.has_home
        ? Promise.race([
            ch.getHome(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500)),
          ])
        : Promise.resolve(null),
    ]);

  const aboutInfo =
    aboutRes.status === 'fulfilled' ? extractAboutInfo(aboutRes.value) : { links: [] };
  const mergedDescription = aboutInfo.description || description;
  const links =
    aboutInfo.links.length > 0
      ? aboutInfo.links
      : extractFallbackLinksFromDescription(mergedDescription);

  const videos = videosRes.status === 'fulfilled' ? videosRes.value : [];
  const shorts = shortsRes.status === 'fulfilled' ? shortsRes.value : [];
  const liveStreams = liveRes.status === 'fulfilled' ? liveRes.value : [];

  const playlistMap = new Map<string, ChannelPlaylistItem>();
  if (playlistsRes.status === 'fulfilled' && playlistsRes.value) {
    const pFeed: any = playlistsRes.value;
    const rawLists = [...(pFeed?.playlists || []), ...(pFeed?.contents || [])];
    for (const node of rawLists) {
      const pl = normalizeInnertubePlaylist(node);
      if (pl && !playlistMap.has(pl.id)) {
        playlistMap.set(pl.id, pl);
      }
    }
  }

  let homeSections = initialHomeSections;
  if (homeSections.length === 0 && homeRes.status === 'fulfilled' && homeRes.value) {
    homeSections = extractHomeSectionsFromChannel(homeRes.value, channelTitle, channelId, nowMs);
  }

  const playlists = Array.from(playlistMap.values());

  return {
    links,
    extraViewCount: aboutInfo.viewCount,
    extraJoinedDate: aboutInfo.joinedDate,
    extraCountry: aboutInfo.country,
    availableTabs: {
      home: Boolean(ch?.has_home) || homeSections.length > 0,
      videos: Boolean(ch?.has_videos) || videos.length > 0,
      shorts: Boolean(ch?.has_shorts) || shorts.length > 0,
      live: Boolean(ch?.has_live_streams) || liveStreams.length > 0,
      playlists: Boolean(ch?.has_playlists) || playlists.length > 0,
    },
    videos,
    shorts,
    liveStreams,
    playlists,
    homeSections,
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const playlistIdParam = searchParams.get('playlistId')?.trim() || '';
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

  // 0. Carga puntual de videos dentro de una Lista de Reproducción del canal
  if (playlistIdParam) {
    try {
      configureYoutubei();
      const yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
      const pl: any = await yt.getPlaylist(playlistIdParam);
      const nowMs = Date.now();
      const chTitle = pl?.info?.author?.name || '';
      const chId = pl?.info?.author?.id || '';
      const rawItems = [...(pl?.items || []), ...(pl?.videos || [])];
      const videoMap = new Map<string, ChannelVideoItem>();
      for (const node of rawItems) {
        const norm = normalizeInnertubeChannelVideo(node, chTitle, chId, nowMs);
        if (norm && !videoMap.has(norm.id)) {
          videoMap.set(norm.id, norm);
        }
      }
      return NextResponse.json(
        {
          playlistId: playlistIdParam,
          title: pl?.info?.title || 'Lista de reproducción',
          videos: Array.from(videoMap.values()),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    } catch {
      if (apiKey) {
        try {
          const plUrl = `https://www.googleapis.com/youtube/v3/playlistItems?part=snippet&playlistId=${encodeURIComponent(
            playlistIdParam
          )}&maxResults=50&key=${encodeURIComponent(apiKey)}`;
          const res = await fetch(plUrl, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
          if (res.ok) {
            const data = await res.json();
            const videos: ChannelVideoItem[] = (data.items || [])
              .map((it: any) => {
                const sn = it.snippet || {};
                const vid = sn.resourceId?.videoId || '';
                if (!vid) return null;
                return {
                  id: vid,
                  title: sn.title || 'Video',
                  description: sn.description || '',
                  channelTitle: sn.videoOwnerChannelTitle || sn.channelTitle || 'YouTube',
                  channelId: sn.videoOwnerChannelId || sn.channelId || '',
                  publishedAt: sn.publishedAt
                    ? new Date(sn.publishedAt).toLocaleDateString('es-ES')
                    : 'Reciente',
                  publishedTimestamp: sn.publishedAt ? new Date(sn.publishedAt).getTime() : 0,
                  thumbnailUrl:
                    sn.thumbnails?.high?.url ||
                    sn.thumbnails?.medium?.url ||
                    `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
                  itemType: 'video' as const,
                  durationText: '0:00',
                  durationSeconds: 0,
                  viewCountText: '',
                  viewsNumber: 0,
                  badges: [],
                };
              })
              .filter(Boolean);
            return NextResponse.json(
              { playlistId: playlistIdParam, title: 'Lista de reproducción', videos },
              { headers: { 'Cache-Control': 'no-store' } }
            );
          }
        } catch {
          // ignore
        }
      }
      return NextResponse.json(
        { error: 'No se pudo cargar los videos de esta lista de reproducción.' },
        { status: 404 }
      );
    }
  }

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

        // Enriquecer con enlaces, pestañas (Inicio, Shorts, En directo, Listas) vía Innertube
        let bundle: InnertubeChannelTabsBundle | null = null;
        try {
          configureYoutubei();
          const yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
          const ch: any = await yt.getChannel(channelId);
          bundle = await fetchChannelTabsBundle(ch, title, channelId, description, Date.now(), {
            includeVideos: videos.length === 0,
          });
        } catch {
          // Respaldo con links de descripción si Innertube falla
        }

        if (bundle && videos.length === 0 && bundle.videos.length > 0) {
          videos = bundle.videos;
        }
        sortVideos(videos, sortBy);

        const shorts =
          bundle && bundle.shorts.length > 0
            ? bundle.shorts
            : videos.filter((v) => v.badges?.includes('Shorts'));
        const liveStreams = bundle ? bundle.liveStreams : [];
        sortVideos(liveStreams, 'date_desc');
        const playlists = bundle ? bundle.playlists : [];
        const links =
          bundle && bundle.links.length > 0
            ? bundle.links
            : extractFallbackLinksFromDescription(description);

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
            : bundle?.extraJoinedDate,
          country: snippet.country || bundle?.extraCountry || undefined,
          links,
          availableTabs: bundle?.availableTabs ?? {
            home: true,
            videos: videos.length > 0,
            shorts: shorts.length > 0,
            live: liveStreams.length > 0,
            playlists: playlists.length > 0,
          },
          videos,
          homeSections: bundle?.homeSections || [],
          shorts,
          liveStreams,
          playlists,
        };

        return NextResponse.json(channelData, { headers: { 'Cache-Control': 'no-store' } });
      }
    } catch {
      // Continuar limpiamente con Innertube
    }
  }

  // 2. Extracción Pública Real Universal mediante Innertube (youtubei.js)
  try {
    configureYoutubei();
    const yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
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
      const bundle = await fetchChannelTabsBundle(ch, title, channelId, description, nowMs, {
        includeVideos: true,
      });

      const videos = [...bundle.videos];
      sortVideos(videos, sortBy);
      const liveStreams = [...bundle.liveStreams];
      sortVideos(liveStreams, 'date_desc');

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
        viewCount: bundle.extraViewCount,
        joinedDate: bundle.extraJoinedDate,
        country: bundle.extraCountry,
        links: bundle.links,
        availableTabs: bundle.availableTabs,
        videos,
        homeSections: bundle.homeSections,
        shorts: bundle.shorts,
        liveStreams,
        playlists: bundle.playlists,
      };

      return NextResponse.json(channelData, { headers: { 'Cache-Control': 'no-store' } });
    }
  } catch {
    // Retornar respuesta 404 limpia si ninguna estrategia encontró el canal
  }

  return NextResponse.json(
    {
      error: `No se pudo encontrar o cargar el canal "${input.trim()}". Verifica que la URL o @handle sea válido en YouTube.`,
    },
    { status: 404 }
  );
}
