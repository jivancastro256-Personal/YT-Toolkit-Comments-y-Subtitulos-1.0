import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { YouTubeCommentItem, VideoCommentsData, YouTubeCommentReply } from '@/lib/types';
import { configureYoutubei, getSharedInnertube, Innertube } from '@/lib/youtubei';
import { getResolvedServerSecrets } from '@/lib/server-script-config';
import {
  extractFullTextFromAttributedText,
  extractFullTextFromInnertubeText,
  extractTextFromYtApiHtml,
} from '@/lib/youtube-text';

export const dynamic = 'force-dynamic';

type InnertubeCommentsFeed = Awaited<ReturnType<Innertube['getComments']>>;
type InnertubeCommentThread = InnertubeCommentsFeed['contents'][number];

interface InnertubeSession {
  provider: 'innertube';
  videoId: string;
  feed: InnertubeCommentsFeed;
  bufferedThreads: InnertubeCommentThread[];
  seenIds: Set<string>;
  officialHeaderCount: number;
  createdAt: number;
}

interface YtApiSession {
  provider: 'ytapi';
  videoId: string;
  nextPageToken?: string;
  bufferedComments: YouTubeCommentItem[];
  seenIds: Set<string>;
  officialCommentCount: number;
  createdAt: number;
}

type CommentPaginationSession = InnertubeSession | YtApiSession;

const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_SESSIONS = 60;
const paginationCache = new Map<string, CommentPaginationSession>();

function cleanupPaginationCache() {
  const now = Date.now();
  for (const [key, session] of paginationCache.entries()) {
    if (now - session.createdAt > SESSION_TTL_MS) {
      paginationCache.delete(key);
    }
  }
  while (paginationCache.size >= MAX_SESSIONS) {
    const oldestKey = paginationCache.keys().next().value;
    if (!oldestKey) break;
    paginationCache.delete(oldestKey);
  }
}

function saveSession(session: CommentPaginationSession, preferredCursor?: string): string {
  cleanupPaginationCache();
  const cursor = preferredCursor || randomUUID();
  session.createdAt = Date.now();
  paginationCache.set(cursor, session);
  return cursor;
}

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

function appendValidUniqueThreads(
  source: InnertubeCommentThread[],
  target: InnertubeCommentThread[],
  seenIds: Set<string>
) {
  for (const thread of source) {
    const c = thread.comment;
    if (!c) continue;
    const text = extractFullTextFromInnertubeText(c.content);
    if (!text) continue;
    const commentId = c.comment_id;
    if (!commentId) continue;
    if (seenIds.has(commentId)) continue;
    seenIds.add(commentId);
    target.push(thread);
  }
}

async function fetchRepliesForBatch(
  batchThreads: InnertubeCommentThread[]
): Promise<Map<string, YouTubeCommentReply[]>> {
  const threadsWithReplies = batchThreads
    .filter((t) => t.has_replies || parseCompactCount(t.comment?.reply_count?.toString()) > 0)
    .slice(0, 25);

  const repliesMap = new Map<string, YouTubeCommentReply[]>();
  if (threadsWithReplies.length === 0) return repliesMap;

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
            const text = extractFullTextFromInnertubeText(rc.content);
            if (!text) continue;
            mapped.push({
              id: rc.comment_id || Math.random().toString(36).substring(2),
              authorName: (rc.author?.name || 'Usuario de YouTube').replace(/^@/, ''),
              authorProfileImageUrl:
                rc.author?.avatar_thumbnail_url || rc.author?.thumbnails?.[0]?.url || '',
              authorChannelUrl: rc.author?.id
                ? `https://youtube.com/channel/${rc.author.id}`
                : '',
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
  return repliesMap;
}

function mapInnertubeThreads(
  threads: InnertubeCommentThread[],
  repliesMap: Map<string, YouTubeCommentReply[]>
): YouTubeCommentItem[] {
  const mappedComments: YouTubeCommentItem[] = [];
  for (const thread of threads) {
    const c = thread.comment;
    if (!c) continue;
    const commentId = c.comment_id || 'c_' + Math.random().toString(36).substring(2);
    const text = extractFullTextFromInnertubeText(c.content);
    if (!text) continue;

    const replyCountParsed = parseCompactCount(c.reply_count?.toString());
    const replies = repliesMap.get(commentId) || [];

    mappedComments.push({
      id: commentId,
      authorName: (c.author?.name || c.author_button_a11y || 'Usuario de YouTube').replace(
        /^@/,
        ''
      ),
      authorProfileImageUrl:
        c.author?.avatar_thumbnail_url || c.author?.thumbnails?.[0]?.url || '',
      authorChannelUrl: c.author?.id ? `https://youtube.com/channel/${c.author.id}` : '',
      text,
      likeCount: parseCompactCount(c.like_count?.toString()),
      publishedAt: c.published_time || 'Reciente',
      isPinned: Boolean(c.is_pinned),
      replyCount: Math.max(replyCountParsed, replies.length),
      replies,
    });
  }
  return mappedComments;
}

function mapYtApiItems(items: any[]): YouTubeCommentItem[] {
  const result: YouTubeCommentItem[] = [];
  for (const item of items) {
    const top = item.snippet?.topLevelComment?.snippet || {};
    const rawReplies = item.replies?.comments || [];
    const replies: YouTubeCommentReply[] = rawReplies.map((r: any) => {
      const rSnippet = r.snippet || {};
      const fullReplyText =
        (typeof rSnippet.textOriginal === 'string' && rSnippet.textOriginal.trim()) ||
        extractTextFromYtApiHtml(rSnippet.textDisplay);
      return {
        id: r.id || Math.random().toString(36).substring(2),
        authorName: rSnippet.authorDisplayName || 'Usuario de YouTube',
        authorProfileImageUrl: rSnippet.authorProfileImageUrl || '',
        authorChannelUrl: rSnippet.authorChannelUrl || '',
        text: fullReplyText,
        likeCount: rSnippet.likeCount || 0,
        publishedAt: rSnippet.publishedAt || new Date().toISOString(),
      };
    });

    const fullTopText =
      (typeof top.textOriginal === 'string' && top.textOriginal.trim()) ||
      extractTextFromYtApiHtml(top.textDisplay);

    result.push({
      id: item.id || Math.random().toString(36).substring(2),
      authorName: top.authorDisplayName || 'Usuario de YouTube',
      authorProfileImageUrl: top.authorProfileImageUrl || '',
      authorChannelUrl: top.authorChannelUrl || '',
      text: fullTopText,
      likeCount: top.likeCount || 0,
      publishedAt: top.publishedAt || new Date().toISOString(),
      replyCount: item.snippet?.totalReplyCount || replies.length || 0,
      replies,
    });
  }
  return result;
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
  const rawLimit = searchParams.get('limit');
  const rawOffset = searchParams.get('offset');
  const cursor = searchParams.get('cursor');

  const maxCommentsParam = rawMax === 'all' ? 10000 : parseInt(rawMax || '1500', 10);
  const targetMax = isNaN(maxCommentsParam)
    ? 1500
    : Math.min(Math.max(maxCommentsParam, 1), 10000);

  const parsedLimit = rawLimit ? parseInt(rawLimit, 10) : NaN;
  const pageLimit = !isNaN(parsedLimit)
    ? Math.min(Math.max(parsedLimit, 1), 10000)
    : targetMax;

  const parsedOffset = rawOffset ? parseInt(rawOffset, 10) : 0;
  const offset = !isNaN(parsedOffset) && parsedOffset > 0 ? parsedOffset : 0;

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  // 0. Continuación directa desde sesión en caché si hay cursor válido
  if (cursor) {
    const existingSession = paginationCache.get(cursor);
    if (existingSession && existingSession.videoId === videoId) {
      if (existingSession.provider === 'ytapi' && apiKey) {
        try {
          const collected = [...existingSession.bufferedComments];
          let nextPageToken = existingSession.nextPageToken;
          let pageCount = 0;
          const MAX_PAGES = Math.ceil(pageLimit / 100) + 2;

          while (collected.length < pageLimit && nextPageToken && pageCount < MAX_PAGES) {
            const apiUrl = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&videoId=${videoId}&maxResults=100&order=relevance&pageToken=${encodeURIComponent(
              nextPageToken
            )}&key=${encodeURIComponent(apiKey)}`;
            const apiRes = await fetch(apiUrl, {
              cache: 'no-store',
              signal: AbortSignal.timeout(10000),
            });
            if (!apiRes.ok) break;
            const data = await apiRes.json();
            const mapped = mapYtApiItems(data.items || []);
            for (const c of mapped) {
              if (!existingSession.seenIds.has(c.id)) {
                existingSession.seenIds.add(c.id);
                collected.push(c);
              }
            }
            nextPageToken = data.nextPageToken;
            pageCount++;
          }

          const batch = collected.slice(0, pageLimit);
          const leftover = collected.slice(pageLimit);
          const hasMore = leftover.length > 0 || Boolean(nextPageToken);

          let nextCursor: string | null = null;
          if (hasMore) {
            existingSession.bufferedComments = leftover;
            existingSession.nextPageToken = nextPageToken;
            nextCursor = saveSession(existingSession, cursor);
          } else {
            paginationCache.delete(cursor);
          }

          return NextResponse.json(
            {
              videoId,
              totalResults: Math.max(
                existingSession.officialCommentCount,
                computeTotalWithReplies(batch)
              ),
              comments: batch,
              hasMore,
              nextCursor,
              fetchedAt: Date.now(),
            } satisfies VideoCommentsData,
            { headers: { 'Cache-Control': 'no-store' } }
          );
        } catch {
          // Si falla cursor ytapi, caerá al flujo con offset
        }
      } else if (existingSession.provider === 'innertube') {
        try {
          const collectedThreads: InnertubeCommentThread[] = [...existingSession.bufferedThreads];
          let feed = existingSession.feed;
          const startedAt = Date.now();
          const maxPages = Math.min(Math.ceil(pageLimit / 20) + 5, 60);
          let page = 0;

          while (
            feed.has_continuation &&
            collectedThreads.length < pageLimit &&
            page < maxPages &&
            Date.now() - startedAt < 11000
          ) {
            try {
              feed = await feed.getContinuation();
              if (!feed.contents || feed.contents.length === 0) break;
              appendValidUniqueThreads(feed.contents, collectedThreads, existingSession.seenIds);
              page++;
            } catch {
              break;
            }
          }

          const batchThreads = collectedThreads.slice(0, pageLimit);
          const leftoverThreads = collectedThreads.slice(pageLimit);
          const hasMore = leftoverThreads.length > 0 || Boolean(feed.has_continuation);

          let nextCursor: string | null = null;
          if (hasMore) {
            existingSession.feed = feed;
            existingSession.bufferedThreads = leftoverThreads;
            nextCursor = saveSession(existingSession, cursor);
          } else {
            paginationCache.delete(cursor);
          }

          const repliesMap = await fetchRepliesForBatch(batchThreads);
          const mappedBatch = mapInnertubeThreads(batchThreads, repliesMap);

          return NextResponse.json(
            {
              videoId,
              totalResults: Math.max(
                existingSession.officialHeaderCount,
                computeTotalWithReplies(mappedBatch),
                mappedBatch.length
              ),
              comments: mappedBatch,
              hasMore,
              nextCursor,
              fetchedAt: Date.now(),
            } satisfies VideoCommentsData,
            { headers: { 'Cache-Control': 'no-store' } }
          );
        } catch {
          // Si falla cursor innertube, caerá al flujo con offset
        }
      }
    }
  }

  const needTotal = offset + pageLimit;

  // 1. Intentar YouTube Data API v3 oficial (si hay clave configurada)
  // Si falla por credenciales/cuota/API key no soportada, continúa automáticamente al paso 2 (Innertube).
  if (apiKey) {
    try {
      let nextPageToken: string | undefined = undefined;
      const allComments: YouTubeCommentItem[] = [];
      const seenIds = new Set<string>();
      let officialCommentCount = 0;
      let pageCount = 0;
      const MAX_PAGES = Math.ceil(needTotal / 100) + 1;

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
              hasMore: false,
              nextCursor: null,
              fetchedAt: Date.now(),
            });
          }
          const errorMsg = data?.error?.message || `HTTP ${apiRes.status}`;
          if (pageCount === 0) {
            throw new Error(errorMsg);
          }
          break;
        }

        const mapped = mapYtApiItems(data.items || []);
        for (const c of mapped) {
          if (!seenIds.has(c.id)) {
            seenIds.add(c.id);
            allComments.push(c);
          }
        }

        nextPageToken = data.nextPageToken;
        pageCount++;

        if (allComments.length >= needTotal) {
          break;
        }
      } while (nextPageToken && pageCount < MAX_PAGES);

      officialCommentCount = await statsPromise;
      const batch = allComments.slice(offset, offset + pageLimit);
      const leftover = allComments.slice(offset + pageLimit);
      const hasMore = leftover.length > 0 || Boolean(nextPageToken);

      const nextCursor = hasMore
        ? saveSession({
            provider: 'ytapi',
            videoId,
            nextPageToken,
            bufferedComments: leftover,
            seenIds,
            officialCommentCount,
            createdAt: Date.now(),
          })
        : null;

      const totalWithReplies = computeTotalWithReplies(batch);

      const commentsData: VideoCommentsData = {
        videoId,
        totalResults: Math.max(officialCommentCount, totalWithReplies, batch.length),
        comments: batch,
        hasMore,
        nextCursor,
        fetchedAt: Date.now(),
      };

      return NextResponse.json(commentsData, { headers: { 'Cache-Control': 'no-store' } });
    } catch {
      // Continuar limpiamente con Innertube
    }
  }

  // 2. Extracción completa real vía youtubei.js (Innertube)
  try {
    configureYoutubei();
    const yt = await getSharedInnertube({ lang: 'es', location: 'ES', retrievePlayer: false });
    let commentsFeed = await yt.getComments(videoId);

    const officialHeaderCount = parseCompactCount(commentsFeed.header?.comments_count?.toString());
    const collectedThreads: InnertubeCommentThread[] = [];
    const seenIds = new Set<string>();
    appendValidUniqueThreads(commentsFeed.contents || [], collectedThreads, seenIds);

    const startedAt = Date.now();
    const maxPages = Math.min(Math.ceil(needTotal / 20) + 5, 120);
    let page = 1;

    while (
      commentsFeed.has_continuation &&
      collectedThreads.length < needTotal &&
      page < maxPages &&
      Date.now() - startedAt < 11000
    ) {
      try {
        commentsFeed = await commentsFeed.getContinuation();
        if (!commentsFeed.contents || commentsFeed.contents.length === 0) break;
        appendValidUniqueThreads(commentsFeed.contents, collectedThreads, seenIds);
        page++;
      } catch {
        break;
      }
    }

    const batchThreads = collectedThreads.slice(offset, offset + pageLimit);
    const leftoverThreads = collectedThreads.slice(offset + pageLimit);
    const hasMore = leftoverThreads.length > 0 || Boolean(commentsFeed.has_continuation);

    const nextCursor = hasMore
      ? saveSession({
          provider: 'innertube',
          videoId,
          feed: commentsFeed,
          bufferedThreads: leftoverThreads,
          seenIds,
          officialHeaderCount,
          createdAt: Date.now(),
        })
      : null;

    const repliesMap = await fetchRepliesForBatch(batchThreads);
    const mappedComments = mapInnertubeThreads(batchThreads, repliesMap);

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
        commentsDisabled: !commentsFeed.header && mappedComments.length === 0 && offset === 0,
        hasMore,
        nextCursor,
        fetchedAt: Date.now(),
      } satisfies VideoCommentsData,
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
          hasMore: false,
          nextCursor: null,
          fetchedAt: Date.now(),
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }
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
            hasMore: false,
            nextCursor: null,
            fetchedAt: Date.now(),
          });
        }

        if (continuation) {
          const innertubeRes = await fetch(
            `https://www.youtube.com/youtubei/v1/next?key=${apiKeyMatch[1]}`,
            {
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
            }
          );

          if (innertubeRes.ok) {
            const nextData = await innertubeRes.json();
            const mutations = nextData.frameworkUpdates?.entityBatchUpdate?.mutations || [];
            const directComments: YouTubeCommentItem[] = [];

            for (const m of mutations) {
              const payload = m.payload?.commentEntityPayload;
              if (payload && payload.properties?.content?.content) {
                const text = extractFullTextFromAttributedText(payload.properties.content);
                const author =
                  payload.author?.displayName ||
                  payload.properties.authorButtonA11y ||
                  'Usuario de YouTube';
                const avatar = payload.author?.avatarThumbnailUrl || '';
                const publishedAt = payload.properties.publishedTime || 'Reciente';
                const likeCountText = payload.toolbar?.likeCountNotliked || '0';
                const likes = parseCompactCount(likeCountText);
                const replyCountText = payload.toolbar?.replyCount || '0';
                const repliesCount = parseCompactCount(replyCountText);
                const isPinned = Boolean(
                  payload.properties?.isPinned ||
                    payload.pinnedCommentBadge ||
                    payload.pinnedText
                );

                directComments.push({
                  id: payload.properties.commentId || 'c_' + Math.random().toString(36).substring(2),
                  authorName: author.replace(/^@/, ''),
                  authorProfileImageUrl: avatar,
                  authorChannelUrl: payload.author?.channelId
                    ? `https://youtube.com/channel/${payload.author.channelId}`
                    : '',
                  text,
                  likeCount: likes,
                  publishedAt,
                  isPinned,
                  replyCount: repliesCount,
                  replies: [],
                });
              }
            }

            const batch = directComments.slice(offset, offset + pageLimit);
            return NextResponse.json({
              videoId,
              totalResults: computeTotalWithReplies(directComments),
              comments: batch,
              hasMore: directComments.length > offset + pageLimit,
              nextCursor: null,
              fetchedAt: Date.now(),
            });
          }
        }
      }
    }
  } catch {
    // Continuar limpiamente con Invidious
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

        const batch = comments.slice(offset, offset + pageLimit);
        return NextResponse.json({
          videoId,
          totalResults: Math.max(invData.commentCount || 0, computeTotalWithReplies(comments)),
          comments: batch,
          hasMore: comments.length > offset + pageLimit,
          nextCursor: null,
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
      hasMore: false,
      nextCursor: null,
    },
    { status: 502 }
  );
}
