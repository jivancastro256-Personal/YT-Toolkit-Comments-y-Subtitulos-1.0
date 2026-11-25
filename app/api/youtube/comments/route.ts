import { NextRequest, NextResponse } from 'next/server';
import { YouTubeCommentItem, VideoCommentsData, YouTubeCommentReply } from '@/lib/types';
import { configureYoutubei, Innertube } from '@/lib/youtubei';
import { getResolvedServerSecrets } from '@/lib/server-script-config';

export const dynamic = 'force-dynamic';

function parseCompactCount(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return isNaN(raw) ? 0 : Math.max(0, Math.round(raw));
  if (!raw) return 0;
  const clean = String(raw).trim();
  const compactMatch = clean.match(/^([\d.,]+)\s*([kmbKMB])(?:\s|$)/);
  if (compactMatch) {
    const num = parseFloat(compactMatch[1].replace(',', '.'));
    const mult = compactMatch[2].toLowerCase();
    if (!isNaN(num)) {
      if (mult === 'k') return Math.round(num * 1_000);
      if (mult === 'm') return Math.round(num * 1_000_000);
      if (mult === 'b') return Math.round(num * 1_000_000_000);
    }
  }
  const digitsOnly = clean.replace(/[^\d]/g, '');
  return digitsOnly ? parseInt(digitsOnly, 10) || 0 : 0;
}

function computeTotalWithReplies(comments: YouTubeCommentItem[]): number {
  return comments.reduce(
    (sum, c) => sum + 1 + Math.max(c.replyCount || 0, c.replies?.length || 0),
    0
  );
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId');
  const resolvedSecrets = await getResolvedServerSecrets();
  const apiKey =
    searchParams.get('apiKey') ||
    req.headers.get('x-youtube-api-key') ||
    resolvedSecrets.youtubeApiKey;

  const rawMax = searchParams.get('max');
  const maxCommentsParam = rawMax === 'all' ? 10000 : parseInt(rawMax || '1500', 10);
  const targetMax = isNaN(maxCommentsParam) ? 1500 : Math.min(Math.max(maxCommentsParam, 100), 10000);

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  // 1. Intentar YouTube Data API v3 oficial (si hay clave configurada)
  // Si falla por credenciales/cuota/API key no soportada, continúa automáticamente al paso 2 (Innertube).
  if (apiKey) {
    try {
      let nextPageToken: string | undefined = undefined;
      const allComments: YouTubeCommentItem[] = [];
      let officialCommentCount = 0;
      let pageCount = 0;
      const MAX_PAGES = Math.ceil(targetMax / 100);

      const statsPromise = fetch(
        `https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${videoId}&key=${encodeURIComponent(
          apiKey
        )}`,
        { cache: 'no-store', signal: AbortSignal.timeout(7000) }
      )
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          const cnt = d?.items?.[0]?.statistics?.commentCount;
          return cnt ? parseInt(String(cnt), 10) || 0 : 0;
        })
        .catch(() => 0);

      do {
        let apiUrl = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&videoId=${videoId}&maxResults=100&order=relevance&key=${encodeURIComponent(
          apiKey
        )}`;
        if (nextPageToken) {
          apiUrl += `&pageToken=${encodeURIComponent(nextPageToken)}`;
        }

        const apiRes = await fetch(apiUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(10000),
        });
        const data = await apiRes.json();

        if (!apiRes.ok) {
          const reason = data?.error?.errors?.[0]?.reason;
          if (reason === 'commentsDisabled') {
            return NextResponse.json({
              videoId,
              totalResults: 0,
              comments: [],
              commentsDisabled: true,
              fetchedAt: Date.now(),
            });
          }
          const errorMsg = data?.error?.message || `HTTP ${apiRes.status}`;
          if (pageCount === 0) {
            throw new Error(errorMsg);
          }
          break;
        }

        const items = data.items || [];
        for (const item of items) {
          const top = item.snippet?.topLevelComment?.snippet || {};
          const rawReplies = item.replies?.comments || [];
          const replies: YouTubeCommentReply[] = rawReplies.map((r: any) => {
            const rSnippet = r.snippet || {};
            return {
              id: r.id || Math.random().toString(36).substring(2),
              authorName: rSnippet.authorDisplayName || 'Usuario de YouTube',
              authorProfileImageUrl: rSnippet.authorProfileImageUrl || '',
              authorChannelUrl: rSnippet.authorChannelUrl || '',
              text: rSnippet.textDisplay
                ? rSnippet.textDisplay.replace(/<[^>]+>/g, '').trim()
                : rSnippet.textOriginal || '',
              likeCount: rSnippet.likeCount || 0,
              publishedAt: rSnippet.publishedAt || new Date().toISOString(),
            };
          });

          allComments.push({
            id: item.id || Math.random().toString(36).substring(2),
            authorName: top.authorDisplayName || 'Usuario de YouTube',
            authorProfileImageUrl: top.authorProfileImageUrl || '',
            authorChannelUrl: top.authorChannelUrl || '',
            text: top.textDisplay
              ? top.textDisplay.replace(/<[^>]+>/g, '').trim()
              : top.textOriginal || '',
            likeCount: top.likeCount || 0,
            publishedAt: top.publishedAt || new Date().toISOString(),
            replyCount: item.snippet?.totalReplyCount || replies.length || 0,
            replies,
          });
        }

        nextPageToken = data.nextPageToken;
        pageCount++;

        if (allComments.length >= targetMax) {
          break;
        }
      } while (nextPageToken && pageCount < MAX_PAGES);

      officialCommentCount = await statsPromise;
      const totalWithReplies = computeTotalWithReplies(allComments);

      const commentsData: VideoCommentsData = {
        videoId,
        totalResults: Math.max(officialCommentCount, totalWithReplies, allComments.length),
        comments: allComments,
        fetchedAt: Date.now(),
      };

      return NextResponse.json(commentsData, { headers: { 'Cache-Control': 'no-store' } });
    } catch (err: unknown) {
      console.warn(
        'YouTube Data API comentarios falló, recurriendo a Innertube:',
        (err as Error).message
      );
    }
  }

  // 2. Extracción completa real vía youtubei.js (Innertube)
  try {
    configureYoutubei();
    const yt = await Innertube.create({ lang: 'es', location: 'ES' });
    let commentsFeed = await yt.getComments(videoId);

    const officialHeaderCount = parseCompactCount(commentsFeed.header?.comments_count?.toString());
    const rawThreads = [...(commentsFeed.contents || [])];

    const startedAt = Date.now();
    const maxPages = Math.min(Math.ceil(targetMax / 20), 60);
    let page = 1;

    while (
      commentsFeed.has_continuation &&
      rawThreads.length < targetMax &&
      page < maxPages &&
      Date.now() - startedAt < 10000
    ) {
      try {
        commentsFeed = await commentsFeed.getContinuation();
        if (!commentsFeed.contents || commentsFeed.contents.length === 0) break;
        rawThreads.push(...commentsFeed.contents);
        page++;
      } catch {
        break;
      }
    }

    const threadsWithReplies = rawThreads
      .filter((t) => t.has_replies || parseCompactCount(t.comment?.reply_count?.toString()) > 0)
      .slice(0, 25);

    const repliesMap = new Map<string, YouTubeCommentReply[]>();
    if (threadsWithReplies.length > 0) {
      const repliesDeadline = Date.now() + 2500;
      const batchSize = 8;
      for (let i = 0; i < threadsWithReplies.length && Date.now() < repliesDeadline; i += batchSize) {
        const batch = threadsWithReplies.slice(i, i + batchSize);
        await Promise.allSettled(
          batch.map(async (thread) => {
            const parentId = thread.comment?.comment_id;
            if (!parentId) return;
            const repFeed = await Promise.race([
              thread.getReplies(),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 1800)),
            ]);
            if (repFeed && Array.isArray(repFeed.replies)) {
              const mapped: YouTubeCommentReply[] = [];
              for (const r of repFeed.replies) {
                const rc = r.comment;
                if (!rc) continue;
                const text = rc.content?.toString() || '';
                if (!text) continue;
                mapped.push({
                  id: rc.comment_id || Math.random().toString(36).substring(2),
                  authorName: (rc.author?.name || 'Usuario de YouTube').replace(/^@/, ''),
                  authorProfileImageUrl: rc.author?.avatar_thumbnail_url || rc.author?.thumbnails?.[0]?.url || '',
                  authorChannelUrl: rc.author?.id ? `https://youtube.com/channel/${rc.author.id}` : '',
                  text,
                  likeCount: parseCompactCount(rc.like_count?.toString()),
                  publishedAt: rc.published_time || 'Reciente',
                });
              }
              if (mapped.length > 0) {
                repliesMap.set(parentId, mapped);
              }
            }
          })
        );
      }
    }

    const mappedComments: YouTubeCommentItem[] = [];
    const seenIds = new Set<string>();

    for (const thread of rawThreads) {
      const c = thread.comment;
      if (!c) continue;
      const commentId = c.comment_id || ('c_' + Math.random().toString(36).substring(2));
      if (seenIds.has(commentId)) continue;
      seenIds.add(commentId);

      const text = c.content?.toString() || '';
      if (!text) continue;

      const replyCountParsed = parseCompactCount(c.reply_count?.toString());
      const replies = repliesMap.get(commentId) || [];

      mappedComments.push({
        id: commentId,
        authorName: (c.author?.name || c.author_button_a11y || 'Usuario de YouTube').replace(/^@/, ''),
        authorProfileImageUrl: c.author?.avatar_thumbnail_url || c.author?.thumbnails?.[0]?.url || '',
        authorChannelUrl: c.author?.id ? `https://youtube.com/channel/${c.author.id}` : '',
        text,
        likeCount: parseCompactCount(c.like_count?.toString()),
        publishedAt: c.published_time || 'Reciente',
        replyCount: Math.max(replyCountParsed, replies.length),
        replies,
      });
    }

    // Si yt.getComments respondió correctamente (con header válido), aunque el video tenga 0 comentarios reales,
    // devolvemos 0 comentarios reales en lugar de caer a error/API Key requerida.
    const totalWithReplies = computeTotalWithReplies(mappedComments);
    return NextResponse.json(
      {
        videoId,
        totalResults:
          mappedComments.length === 0 && officialHeaderCount === 0
            ? 0
            : Math.max(officialHeaderCount, totalWithReplies, mappedComments.length),
        comments: mappedComments,
        commentsDisabled: !commentsFeed.header && mappedComments.length === 0,
        fetchedAt: Date.now(),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err: unknown) {
    const errMsg = ((err as Error).message || '').toLowerCase();
    if (errMsg.includes('disabled') || errMsg.includes('turned off')) {
      return NextResponse.json(
        {
          videoId,
          totalResults: 0,
          comments: [],
          commentsDisabled: true,
          fetchedAt: Date.now(),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
    console.warn('youtubei.js comentarios falló, intentando fallback HTML/Invidious:', (err as Error).message);
  }

  // 3. Fallback directo HTML Innertube (Sin API Key)
  try {
    const pageRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });

    if (pageRes.ok) {
      const html = await pageRes.text();
      const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
      const dataMatch = html.match(/var ytInitialData\s*=\s*({.+?});<\/script>/);

      if (apiKeyMatch && dataMatch) {
        const initialData = JSON.parse(dataMatch[1]);
        const results = initialData.contents?.twoColumnWatchNextResults?.results?.results?.contents || [];
        let continuation: string | null = null;
        let hasCommentsSection = false;

        for (const c of results) {
          if (c.itemSectionRenderer?.targetId === 'comments-section') {
            hasCommentsSection = true;
            for (const item of c.itemSectionRenderer.contents || []) {
              if (item.continuationItemRenderer) {
                continuation = item.continuationItemRenderer.continuationEndpoint?.continuationCommand?.token;
              }
            }
          }
        }

        if (hasCommentsSection && !continuation) {
          return NextResponse.json({
            videoId,
            totalResults: 0,
            comments: [],
            fetchedAt: Date.now(),
          });
        }

        if (continuation) {
          const innertubeRes = await fetch(`https://www.youtube.com/youtubei/v1/next?key=${apiKeyMatch[1]}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'X-YouTube-Client-Name': '1',
              'X-YouTube-Client-Version': '2.20240101.01.00',
            },
            body: JSON.stringify({
              context: {
                client: { hl: 'es', gl: 'ES', clientName: 'WEB', clientVersion: '2.20240101.01.00' },
              },
              continuation,
            }),
            signal: AbortSignal.timeout(9000),
          });

          if (innertubeRes.ok) {
            const nextData = await innertubeRes.json();
            const mutations = nextData.frameworkUpdates?.entityBatchUpdate?.mutations || [];
            const directComments: YouTubeCommentItem[] = [];

            for (const m of mutations) {
              const payload = m.payload?.commentEntityPayload;
              if (payload && payload.properties?.content?.content) {
                const text = payload.properties.content.content;
                const author = payload.author?.displayName || payload.properties.authorButtonA11y || 'Usuario de YouTube';
                const avatar = payload.author?.avatarThumbnailUrl || '';
                const publishedAt = payload.properties.publishedTime || 'Reciente';
                const likeCountText = payload.toolbar?.likeCountNotliked || '0';
                const likes = parseCompactCount(likeCountText);
                const replyCountText = payload.toolbar?.replyCount || '0';
                const repliesCount = parseCompactCount(replyCountText);

                directComments.push({
                  id: payload.properties.commentId || ('c_' + Math.random().toString(36).substring(2)),
                  authorName: author.replace(/^@/, ''),
                  authorProfileImageUrl: avatar,
                  authorChannelUrl: payload.author?.channelId ? `https://youtube.com/channel/${payload.author.channelId}` : '',
                  text,
                  likeCount: likes,
                  publishedAt,
                  replyCount: repliesCount,
                  replies: [],
                });
              }
            }

            return NextResponse.json({
              videoId,
              totalResults: computeTotalWithReplies(directComments),
              comments: directComments,
              fetchedAt: Date.now(),
            });
          }
        }
      }
    }
  } catch (err: unknown) {
    console.warn('Extracción directa de comentarios falló, intentando Invidious:', (err as Error).message);
  }

  // 4. Fallback a instancias públicas de Invidious
  const publicInstances = [
    'https://inv.tux.pizza',
    'https://vid.puffyan.us',
    'https://invidious.nerdvpn.de',
  ];

  for (const instance of publicInstances) {
    try {
      const invRes = await fetch(`${instance}/api/v1/comments/${videoId}`, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      });

      if (invRes.ok) {
        const invData = await invRes.json();
        const rawComments = invData.comments || [];

        const comments: YouTubeCommentItem[] = rawComments.map((c: any) => {
          const rawReplies = c.replies?.comments || [];
          const replies: YouTubeCommentReply[] = rawReplies.map((r: any) => ({
            id: r.commentId || Math.random().toString(36).substring(2),
            authorName: r.author || 'Usuario de YouTube',
            authorProfileImageUrl: r.authorThumbnails?.[0]?.url || '',
            authorChannelUrl: r.authorUrl ? `https://youtube.com${r.authorUrl}` : '',
            text: r.content || '',
            likeCount: r.likeCount || 0,
            publishedAt: r.publishedText || 'Reciente',
          }));

          return {
            id: c.commentId || Math.random().toString(36).substring(2),
            authorName: c.author || 'Usuario de YouTube',
            authorProfileImageUrl: c.authorThumbnails?.[0]?.url || '',
            authorChannelUrl: c.authorUrl ? `https://youtube.com${c.authorUrl}` : '',
            text: c.content || '',
            likeCount: c.likeCount || 0,
            publishedAt: c.publishedText || 'Reciente',
            replyCount: c.replyCount || replies.length || 0,
            replies,
          };
        });

        return NextResponse.json({
          videoId,
          totalResults: Math.max(invData.commentCount || 0, computeTotalWithReplies(comments)),
          comments,
          fetchedAt: Date.now(),
        });
      }
    } catch {
      // Intentar siguiente instancia
    }
  }

  // 5. Fallback de error cuando ningún extractor respondió
  return NextResponse.json(
    {
      error:
        'No se pudieron consultar los comentarios reales en este momento. Intenta de nuevo en unos segundos o configura tu clave de YouTube Data API v3 en Configuración.',
      requiresApiKey: true,
      comments: [],
      totalResults: 0,
    },
    { status: 502 }
  );
}
