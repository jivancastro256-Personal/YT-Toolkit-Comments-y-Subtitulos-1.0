import { NextRequest, NextResponse } from 'next/server';
import { listAudioTracks } from '@/lib/youtube-audio-source';

export const maxDuration = 25;
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const videoId = searchParams.get('videoId')?.trim();

  if (!videoId || !/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return NextResponse.json(
      { error: 'videoId inválido o faltante', tracks: [] },
      { status: 400 }
    );
  }

  const result = await listAudioTracks({ videoId });
  return NextResponse.json(result, {
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
