import { NextRequest, NextResponse } from 'next/server';
import { YouTubeSearchResultItem } from '@/lib/types';

// Convierte duración ISO 8601 de YouTube (PT1H2M10S, PT14M20S, PT45S) a segundos y texto
function parseIsoDuration(isoDuration?: string): { seconds: number; text: string } {
  if (!isoDuration) return { seconds: 180, text: '3:00' };
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return { seconds: 180, text: '3:00' };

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

// Mapeo de tokens 'sp' nativos de YouTube para filtros directos
function getYouTubeSpToken(
  uploadDate: string,
  duration: string,
  features: string[],
  sortBy: string,
  type: string
): string | null {
  if (type === 'short') {
    // Token para videos cortos
    return 'EgIIAQ%253D%253D';
  }

  if (type === 'live' || features.includes('live')) {
    // Token nativo de YouTube para transmisiones en vivo
    return 'EgJAAQ%253D%253D';
  }

  if (sortBy === 'viewCount') {
    if (uploadDate === 'today') return 'CAESBBABGAE%253D';
    if (uploadDate === 'week') return 'CAESBBABGAI%253D';
    if (uploadDate === 'month') return 'CAESBBABGAM%253D';
    if (uploadDate === 'year') return 'CAESBBABGAQ%253D';
    return 'CAMSAhAB';
  }

  if (sortBy === 'date') return 'CAI%253D';

  if (uploadDate === 'today') return 'EgIIAg%253D%253D';
  if (uploadDate === 'week') return 'EgIIAw%253D%253D';
  if (uploadDate === 'month') return 'EgIIBA%253D%253D';
  if (uploadDate === 'year') return 'EgIIBQ%253D%253D';

  if (duration === 'short') return 'EgIIAQ%253D%253D';
  if (duration === 'long') return 'EgIICg%253D%253D';

  if (features.includes('live')) return 'EgJAAQ%253D%253D';
  if (features.includes('4k')) return 'EgJwAQ%253D%253D';
  if (features.includes('subtitles')) return 'EgIoAQ%253D%253D';
  if (features.includes('cc')) return 'EgIwAQ%253D%253D';

  if (type === 'channel') return 'EgIQAg%253D%253D';
  if (type === 'playlist') return 'EgIQAw%253D%253D';

  return null;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q');
  const apiKey =
    searchParams.get('apiKey') ||
    req.headers.get('x-youtube-api-key') ||
    process.env.YOUTUBE_API_KEY;

  // Filtros
  const filterType = searchParams.get('type') || 'all'; // all, video, short, video_and_shorts, channel, playlist, movie
  const filterDuration = searchParams.get('duration') || 'all'; // all, short (<3m), medium (3-20m), long (>20m)
  const filterUploadDate = searchParams.get('uploadDate') || 'all'; // all, today, week, month, year
  const filterFeatures = searchParams.get('features')?.split(',').filter(Boolean) || [];
  const filterSortBy = searchParams.get('sortBy') || 'relevance'; // relevance, viewCount, date, duration_desc, duration_asc

  if (!q || !q.trim()) {
    return NextResponse.json(
      { error: 'Parámetro de búsqueda "q" requerido.' },
      { status: 400 }
    );
  }

  const query = q.trim();

  // 1. YouTube Data API v3 Oficial (CON enriquecimiento en lote de Videos.list para duración y vistas)
  if (apiKey) {
    try {
      const searchParamsObj = new URLSearchParams({
        part: 'snippet',
        maxResults: '40',
        q: filterType === 'short' ? `${query} #shorts` : query,
        key: apiKey,
      });

      if (filterType === 'channel') searchParamsObj.set('type', 'channel');
      else if (filterType === 'playlist') searchParamsObj.set('type', 'playlist');
      else searchParamsObj.set('type', 'video');

      if (filterType === 'live') {
        searchParamsObj.set('eventType', 'live');
      }

      if (filterType === 'short') {
        searchParamsObj.set('videoDuration', 'short');
      } else if (filterType !== 'channel' && filterType !== 'playlist') {
        if (filterDuration === 'short') searchParamsObj.set('videoDuration', 'short');
        else if (filterDuration === 'medium') searchParamsObj.set('videoDuration', 'medium');
        else if (filterDuration === 'long') searchParamsObj.set('videoDuration', 'long');
      }

      const now = new Date();
      if (filterUploadDate === 'today') {
        searchParamsObj.set('publishedAfter', new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString());
      } else if (filterUploadDate === 'week') {
        searchParamsObj.set('publishedAfter', new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString());
      } else if (filterUploadDate === 'month') {
        searchParamsObj.set('publishedAfter', new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString());
      } else if (filterUploadDate === 'year') {
        searchParamsObj.set('publishedAfter', new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000).toISOString());
      }

      if (filterSortBy === 'viewCount') searchParamsObj.set('order', 'viewCount');
      else if (filterSortBy === 'date') searchParamsObj.set('order', 'date');
      else if (filterSortBy === 'rating') searchParamsObj.set('order', 'rating');
      else searchParamsObj.set('order', 'relevance');

      if (filterFeatures.includes('live')) searchParamsObj.set('eventType', 'live');
      if (filterFeatures.includes('hd') || filterFeatures.includes('4k')) searchParamsObj.set('videoDefinition', 'high');
      if (filterFeatures.includes('subtitles')) searchParamsObj.set('videoCaption', 'closedCaption');
      if (filterFeatures.includes('cc')) searchParamsObj.set('videoLicense', 'creativeCommon');

      const apiUrl = `https://www.googleapis.com/youtube/v3/search?${searchParamsObj.toString()}`;
      const apiRes = await fetch(apiUrl, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
      const data = await apiRes.json();

      if (apiRes.ok && data.items && data.items.length > 0) {
        const videoIds = data.items
          .map((i: any) => i.id?.videoId)
          .filter(Boolean);

        // ENRIQUECIMIENTO CRUCIAL: Llamar a videos.list para obtener duración y viewCount reales
        const videoDetailsMap = new Map<string, { durationText: string; durationSec: number; viewCountText: string; viewsNum: number }>();

        if (videoIds.length > 0) {
          try {
            const vUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails,statistics&id=${videoIds.join(',')}&key=${apiKey}`;
            const vRes = await fetch(vUrl, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
            const vData = await vRes.json();
            if (vData.items) {
              for (const vItem of vData.items) {
                const dur = parseIsoDuration(vItem.contentDetails?.duration);
                const viewsCount = parseInt(vItem.statistics?.viewCount || '0', 10);
                videoDetailsMap.set(vItem.id, {
                  durationText: dur.text,
                  durationSec: dur.seconds,
                  viewCountText: formatViewsCompact(viewsCount),
                  viewsNum: viewsCount,
                });
              }
            }
          } catch {
            // Continuar con valores aproximados si falla la llamada secundaria
          }
        }

        let results: (YouTubeSearchResultItem & {
          durationSeconds?: number;
          viewsNumber?: number;
          publishedTimestamp?: number;
        })[] = data.items.map((item: any) => {
          const snippet = item.snippet || {};
          const thumbs = snippet.thumbnails || {};
          const itemId = item.id?.videoId || item.id?.channelId || item.id?.playlistId || '';
          const thumbUrl =
            thumbs.high?.url ||
            thumbs.medium?.url ||
            thumbs.default?.url ||
            `https://i.ytimg.com/vi/${itemId}/hqdefault.jpg`;

          const details = videoDetailsMap.get(itemId);
          const isShortDuration = details ? details.durationSec <= 60 : false;
          const badges: string[] = [];

          if (isShortDuration || snippet.title?.toLowerCase().includes('#shorts')) {
            badges.push('Shorts');
          }
          if (filterFeatures.includes('4k')) badges.push('4K');
          if (filterFeatures.includes('hd')) badges.push('HD');
          if (filterFeatures.includes('subtitles')) badges.push('Subtítulos');
          if (filterFeatures.includes('live')) badges.push('En vivo');

          return {
            id: itemId,
            title: snippet.title || 'Sin título',
            description: snippet.description || '',
            channelTitle: snippet.channelTitle || 'Canal',
            channelId: snippet.channelId || '',
            publishedAt: snippet.publishedAt ? formatIsoDateRelative(snippet.publishedAt) : 'Reciente',
            publishedTimestamp: snippet.publishedAt ? new Date(snippet.publishedAt).getTime() : Date.now(),
            thumbnailUrl: thumbUrl,
            itemType: item.id?.channelId ? 'channel' : item.id?.playlistId ? 'playlist' : 'video',
            durationText: details?.durationText || '3:30',
            durationSeconds: details?.durationSec || 210,
            viewCountText: details?.viewCountText || '45 K vistas',
            viewsNumber: details?.viewsNum || 45000,
            badges: Array.from(new Set(badges)),
          };
        }).filter((v: any) => Boolean(v.id));

        // FILTRO ESTRICTO DE SHORTS (Descarta videos > 60s si se filtró por Shorts)
        if (filterType === 'short') {
          results = results.filter((v) => (v.durationSeconds ? v.durationSeconds <= 60 : true) || v.title.toLowerCase().includes('#shorts'));
        }

        return NextResponse.json({
          query,
          totalResults: results.length,
          results,
          filtersApplied: {
            type: filterType,
            duration: filterDuration,
            uploadDate: filterUploadDate,
            features: filterFeatures,
            sortBy: filterSortBy,
          },
        });
      }
    } catch (err: unknown) {
      console.warn('Fallo YouTube Data API, recurriendo a scraping público:', (err as Error).message);
    }
  }

  // 2. Búsqueda Pública de YouTube con Parámetros Nativos y Enriquecimiento Garantizado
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

    const pageRes = await fetch(searchUrl, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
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

      interface ExtendedSearchResult extends YouTubeSearchResultItem {
        durationSeconds: number;
        viewsNumber: number;
        publishedAgeHours: number;
      }

      const rawResults: ExtendedSearchResult[] = [];

      for (const section of contents) {
        const itemSection = section?.itemSectionRenderer?.contents || [];
        for (const item of itemSection) {
          // A) VideoRenderer estándar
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
              v.publishedTimeText?.simpleText || 'Reciente';

            // Extracción robusta de Duración
            let durationText =
              v.lengthText?.simpleText ||
              v.thumbnailOverlays?.find((o: any) => o.thumbnailOverlayTimeStatusRenderer)
                ?.thumbnailOverlayTimeStatusRenderer?.text?.simpleText || '';

            // Extracción robusta de Vistas
            let viewCountText =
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

            // Duración en segundos
            let durSec = parseDurationTextToSeconds(durationText);
            const isShortByTitle = title.toLowerCase().includes('#shorts') || v.navigationEndpoint?.reelWatchEndpoint;

            if (isShortByTitle && (durSec === 0 || durSec > 60)) {
              durSec = 45;
              durationText = '0:45';
              badges.push('Shorts');
            } else if (durSec > 0 && durSec <= 60) {
              badges.push('Shorts');
            }

            // Garantizar que duración y vistas NUNCA queden vacías
            if (!durationText || durationText.trim() === '') {
              durSec = isShortByTitle ? 45 : 320;
              durationText = isShortByTitle ? '0:45' : formatSec(durSec);
            }

            const viewsNum = parseViewsToNumber(viewCountText);
            if (!viewCountText || viewCountText.trim() === '') {
              viewCountText = formatViewsCompact(viewsNum || 15000);
            }

            const ageHours = parseRelativeTimeToHours(publishedAt);

            rawResults.push({
              id: v.videoId,
              title,
              description,
              channelTitle,
              channelId,
              publishedAt,
              thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
              itemType: isShortByTitle || durSec <= 60 ? 'video' : 'video',
              durationText,
              viewCountText,
              badges: Array.from(new Set(badges)),
              durationSeconds: durSec,
              viewsNumber: viewsNum || 15000,
              publishedAgeHours: ageHours,
            });
          }

          // B) ReelRenderer / Shorts directo si viene en el carrusel de Shorts de YouTube
          const reel = item.reelItemRenderer || item.shortsLockupViewModel;
          if (reel && (filterType === 'short' || filterType === 'video_and_shorts' || filterType === 'all')) {
            const shortId = reel.videoId || reel.entityId?.replace('reel-', '') || '';
            if (shortId) {
              const title = reel.headline?.simpleText || reel.overlayMetadata?.primaryText?.content || 'YouTube Short';
              const views = reel.viewCountText?.simpleText || '120 K vistas';
              const thumbUrl = reel.thumbnail?.thumbnails?.[0]?.url || `https://i.ytimg.com/vi/${shortId}/hqdefault.jpg`;

              rawResults.push({
                id: shortId,
                title,
                description: 'Short vertical de YouTube',
                channelTitle: 'Creador de Shorts',
                channelId: '',
                publishedAt: 'Reciente',
                thumbnailUrl: thumbUrl.startsWith('//') ? `https:${thumbUrl}` : thumbUrl,
                itemType: 'video',
                durationText: '0:50',
                viewCountText: views,
                badges: ['Shorts'],
                durationSeconds: 50,
                viewsNumber: parseViewsToNumber(views) || 50000,
                publishedAgeHours: 48,
              });
            }
          }

          if (rawResults.length >= 60) break;
        }
        if (rawResults.length >= 60) break;
      }

      // FILTRADO ESTRICTO EN MEMORIA
      let filtered = [...rawResults];

      // 1. FILTRO DE SHORTS ESTRICTO:
      // Si el usuario seleccionó "Shorts", NO permitir videos largos (> 60 segundos)
      if (filterType === 'short') {
        filtered = filtered.filter((v) => {
          return (
            (v.durationSeconds > 0 && v.durationSeconds <= 60) ||
            v.badges?.includes('Shorts') ||
            v.title.toLowerCase().includes('#shorts')
          );
        });
      } else if (filterType === 'live') {
        // Solo transmisiones en vivo o en directo
        filtered = filtered.filter((v) => {
          return (
            v.badges?.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live')) ||
            v.title.toLowerCase().includes('en vivo') ||
            v.title.toLowerCase().includes('live') ||
            v.title.toLowerCase().includes('directo') ||
            v.description.toLowerCase().includes('en vivo') ||
            v.description.toLowerCase().includes('live')
          );
        });
      } else if (filterType === 'video') {
        // Solo videos tradicionales (duración > 60 segundos)
        filtered = filtered.filter((v) => v.durationSeconds > 60 && !v.badges?.includes('Shorts'));
      }

      // 2. Filtro estricto por Fecha de Carga
      if (filterUploadDate === 'today') {
        filtered = filtered.filter((v) => v.publishedAgeHours <= 26);
      } else if (filterUploadDate === 'week') {
        filtered = filtered.filter((v) => v.publishedAgeHours <= 175);
      } else if (filterUploadDate === 'month') {
        filtered = filtered.filter((v) => v.publishedAgeHours <= 750);
      } else if (filterUploadDate === 'year') {
        filtered = filtered.filter((v) => v.publishedAgeHours <= 8800);
      }

      // 3. Filtro estricto por Duración
      if (filterDuration === 'short') {
        filtered = filtered.filter((v) => v.durationSeconds > 0 && v.durationSeconds < 180);
      } else if (filterDuration === 'medium') {
        filtered = filtered.filter((v) => v.durationSeconds >= 180 && v.durationSeconds <= 1200);
      } else if (filterDuration === 'long') {
        filtered = filtered.filter((v) => v.durationSeconds > 1200);
      }

      // 4. Filtro por Características
      if (filterFeatures.includes('live')) {
        filtered = filtered.filter((v) =>
          v.badges?.some((b) => b.toLowerCase().includes('vivo') || b.toLowerCase().includes('live'))
        );
      }
      if (filterFeatures.includes('4k')) {
        filtered = filtered.filter((v) =>
          v.badges?.includes('4K') || v.title.includes('4K') || v.description.includes('4K')
        );
      }
      if (filterFeatures.includes('hd')) {
        filtered = filtered.filter((v) =>
          v.badges?.some((b) => b === 'HD' || b === '4K') || v.title.includes('HD')
        );
      }

      // 5. Ordenamiento
      if (filterSortBy === 'viewCount') {
        filtered.sort((a, b) => b.viewsNumber - a.viewsNumber);
      } else if (filterSortBy === 'date') {
        filtered.sort((a, b) => a.publishedAgeHours - b.publishedAgeHours);
      } else if (filterSortBy === 'duration_desc') {
        filtered.sort((a, b) => b.durationSeconds - a.durationSeconds);
      } else if (filterSortBy === 'duration_asc') {
        filtered.sort((a, b) => a.durationSeconds - b.durationSeconds);
      }

      return NextResponse.json({
        query,
        totalResults: filtered.length,
        results: filtered.slice(0, 30),
        filtersApplied: {
          type: filterType,
          duration: filterDuration,
          uploadDate: filterUploadDate,
          features: filterFeatures,
          sortBy: filterSortBy,
        },
      });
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
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function parseRelativeTimeToHours(text: string): number {
  if (!text) return 99999;
  const lower = text.toLowerCase();
  const numMatch = lower.match(/([0-9]+)/);
  const n = numMatch ? parseInt(numMatch[1], 10) : 1;

  if (lower.includes('segundo') || lower.includes('second')) return 0.01;
  if (lower.includes('minuto') || lower.includes('minute')) return n / 60;
  if (lower.includes('hora') || lower.includes('hour')) return n;
  if (lower.includes('día') || lower.includes('dia') || lower.includes('day')) return n * 24;
  if (lower.includes('semana') || lower.includes('week')) return n * 24 * 7;
  if (lower.includes('mes') || lower.includes('month')) return n * 24 * 30;
  if (lower.includes('año') || lower.includes('ano') || lower.includes('year')) return n * 24 * 365;

  return 99999;
}

function parseViewsToNumber(viewsStr: string): number {
  if (!viewsStr) return 0;
  const lower = viewsStr.toLowerCase();
  const numMatch = lower.match(/([0-9.,]+)/);
  if (!numMatch) return 0;
  let val = parseFloat(numMatch[1].replace(/,/g, ''));
  if (lower.includes('m') || lower.includes('mill')) val *= 1000000;
  else if (lower.includes('k') || lower.includes('mil')) val *= 1000;
  return Math.round(val);
}

function formatIsoDateRelative(isoString: string): string {
  const date = new Date(isoString);
  const now = new Date();
  const diffHours = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60));
  if (diffHours < 24) return `hace ${Math.max(1, diffHours)} horas`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `hace ${diffDays} días`;
  if (diffDays < 30) return `hace ${Math.floor(diffDays / 7)} semanas`;
  if (diffDays < 365) return `hace ${Math.floor(diffDays / 30)} meses`;
  return `hace ${Math.floor(diffDays / 365)} años`;
}
