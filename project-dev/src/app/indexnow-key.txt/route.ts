import { NextResponse } from 'next/server';
import { getConfiguredIndexNowKey } from '@/server/seo/indexnow';

export const dynamic = 'force-dynamic';

export async function GET() {
  const key = getConfiguredIndexNowKey();
  if (!key) {
    return new NextResponse('Not Found', {
      status: 404,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    });
  }

  return new NextResponse(key, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
}
