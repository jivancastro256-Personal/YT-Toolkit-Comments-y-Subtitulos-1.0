import { NextRequest, NextResponse } from 'next/server';
import { YouTubeCommentItem, VideoCommentsData, YouTubeCommentReply } from '@/lib/types';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId');
  const apiKey =
    searchParams.get('apiKey') ||
    req.headers.get('x-youtube-api-key') ||
    process.env.YOUTUBE_API_KEY;

  // Parámetro para limitar o permitir paginación continua total
  const maxCommentsParam = parseInt(searchParams.get('max') || '1500', 10);
  const targetMax = isNaN(maxCommentsParam) ? 1500 : Math.min(Math.max(maxCommentsParam, 100), 3000);

  if (!videoId || !/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'ID de video de YouTube inválido o no proporcionado.' },
      { status: 400 }
    );
  }

  // 1. Si hay clave de YouTube Data API v3 (oficial) con paginación automática continua
  if (apiKey) {
    try {
      let nextPageToken: string | undefined = undefined;
      const allComments: YouTubeCommentItem[] = [];
      let totalResultsReported = 0;
      let pageCount = 0;
      const MAX_PAGES = Math.ceil(targetMax / 100); // e.g. 15 páginas = 1500 comentarios

      do {
        let apiUrl = `https://www.googleapis.com/youtube/v3/commentThreads?part=snippet,replies&videoId=${videoId}&maxResults=100&order=relevance&key=${encodeURIComponent(
          apiKey
        )}`;
        if (nextPageToken) {
          apiUrl += `&pageToken=${encodeURIComponent(nextPageToken)}`;
        }

        const apiRes = await fetch(apiUrl, {
          cache: 'no-store',
          signal: AbortSignal.timeout(12000),
        });
        const data = await apiRes.json();

        if (!apiRes.ok) {
          const errorMsg = data?.error?.message || 'Error en la API de YouTube';
          if (data?.error?.errors?.[0]?.reason === 'commentsDisabled') {
            return NextResponse.json(
              {
                error: 'Los comentarios están deshabilitados por el creador en este video.',
                commentsDisabled: true,
                comments: [],
                totalResults: 0,
              },
              { status: 403 }
            );
          }
          if (pageCount === 0) {
            throw new Error(errorMsg);
          }
          // Si falló una página posterior, detenemos el bucle pero entregamos lo recopilado
          break;
        }

        if (totalResultsReported === 0 && data.pageInfo?.totalResults) {
          totalResultsReported = data.pageInfo.totalResults;
        }

        const items = data.items || [];
        for (const item of items) {
          const top = item.snippet?.topLevelComment?.snippet || {};

          // Extraer respuestas anidadas del hilo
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

      const commentsData: VideoCommentsData = {
        videoId,
        totalResults: Math.max(totalResultsReported, allComments.length),
        comments: allComments,
        fetchedAt: Date.now(),
      };

      return NextResponse.json(commentsData);
    } catch (err: unknown) {
      const errorObj = err as Error;
      return NextResponse.json(
        {
          error: `Error al obtener comentarios con YouTube Data API: ${errorObj.message}`,
        },
        { status: 502 }
      );
    }
  }

  // 2. Si no hay clave de API configurada, consultar instancias públicas de Invidious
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

        if (rawComments.length > 0) {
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
            totalResults: invData.commentCount || comments.length,
            comments,
            fetchedAt: Date.now(),
          });
        }
      }
    } catch {
      // Intentar siguiente instancia
    }
  }

  // 3. Fallback amigable
  return NextResponse.json(
    {
      error:
        'Para descargar la lista completa de comentarios (más de 100, 200 o miles) y todas sus respuestas oficiales, ingresa tu clave gratuita de YouTube Data API v3 en Configuración.',
      requiresApiKey: true,
      comments: [],
      totalResults: 0,
    },
    { status: 401 }
  );
}
