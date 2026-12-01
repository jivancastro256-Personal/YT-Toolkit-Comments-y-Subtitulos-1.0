import { NextRequest, NextResponse } from 'next/server';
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

function formatDurationSeconds(seconds: number): string {
  if (!seconds || seconds <= 0) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m}:${s.toString().padStart(2, '0')}`;
}

async function resolveDurationFromHtml(videoId: string): Promise<number> {
  try {
    const res = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(4500),
    });

    if (!res.ok) return 0;
    const html = await res.text();

    const lenMatch = html.match(/"lengthSeconds"\s*:\s*"(\d+)"/);
    if (lenMatch && lenMatch[1]) {
      const sec = parseInt(lenMatch[1], 10);
      if (sec > 0) return sec;
    }

    const metaDurMatch = html.match(/<meta\s+itemprop="duration"\s+content="(PT[^"]+)"/i);
    if (metaDurMatch && metaDurMatch[1]) {
      const sec = parseDurationISO(metaDurMatch[1]);
      if (sec > 0) return sec;
    }

    const approxMsMatch = html.match(/"approxDurationMs"\s*:\s*"(\d+)"/);
    if (approxMsMatch && approxMsMatch[1]) {
      const sec = Math.round(parseInt(approxMsMatch[1], 10) / 1000);
      if (sec > 0) return sec;
    }
  } catch {
    // Fallback silencioso a Innertube
  }
  return 0;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawIds: unknown[] = Array.isArray(body?.videoIds) ? body.videoIds : [];
    const validIds: string[] = Array.from(
      new Set<string>(
        rawIds
          .filter((id): id is string => typeof id === 'string')
          .map((id) => id.trim())
          .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id))
      )
    ).slice(0, 50);

    if (validIds.length === 0) {
      return NextResponse.json({ durations: {} });
    }

    const resolvedSecrets = await getResolvedServerSecrets();
    const customApiKey =
      (typeof body?.apiKey === 'string' && body.apiKey.trim()) ||
      req.headers.get('x-youtube-api-key') ||
      resolvedSecrets.youtubeApiKey;

    const durations: Record<string, { duration: string; durationSeconds: number }> = {};

    // 1. Batch vía YouTube Data API v3 si hay clave configurada (una sola petición para hasta 50 IDs)
    if (customApiKey) {
      try {
        const apiUrl = `https://www.googleapis.com/youtube/v3/videos?part=contentDetails&id=${encodeURIComponent(
          validIds.join(',')
        )}&key=${encodeURIComponent(customApiKey)}`;
        const apiRes = await fetch(apiUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(6000),
        });
        if (apiRes.ok) {
          const apiData = await apiRes.json();
          const items = Array.isArray(apiData.items) ? apiData.items : [];
          for (const item of items) {
            const id = item?.id;
            const iso = item?.contentDetails?.duration;
            if (id && iso) {
              const sec = parseDurationISO(iso);
              if (sec > 0) {
                durations[id] = {
                  duration: formatDurationSeconds(sec),
                  durationSeconds: sec,
                };
              }
            }
          }
        }
      } catch {
        // Continuar con fallback HTML / Innertube
      }
    }

    // 2. Resolver IDs restantes con HTML watch ligero (concurrencia acotada) + Innertube getBasicInfo
    const remainingIds = validIds.filter((id) => !durations[id]);
    if (remainingIds.length > 0) {
      let ytInstance: any = null;
      const concurrency = 4;

      for (let i = 0; i < remainingIds.length; i += concurrency) {
        const chunk = remainingIds.slice(i, i + concurrency);
        await Promise.all(
          chunk.map(async (id) => {
            let sec = await resolveDurationFromHtml(id);
            if (sec <= 0) {
              try {
                if (!ytInstance) {
                  configureYoutubei();
                  ytInstance = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
                }
                const info: any = await Promise.race([
                  ytInstance.getBasicInfo(id),
                  new Promise<null>((resolve) => setTimeout(() => resolve(null), 4500)),
                ]);
                const rawDur = info?.basic_info?.duration;
                if (typeof rawDur === 'number' && rawDur > 0) {
                  sec = Math.round(rawDur);
                }
              } catch {
                // Ignorar error individual
              }
            }
            if (sec > 0) {
              durations[id] = {
                duration: formatDurationSeconds(sec),
                durationSeconds: sec,
              };
            }
          })
        );
      }
    }

    return NextResponse.json({ durations }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error).message || 'Error al resolver duraciones' },
      { status: 500 }
    );
  }
}
