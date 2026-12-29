import { NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { isAdminWallet } from '@/lib/config';
import {
  getConfiguredIndexNowKey,
  INDEXNOW_KEY_PATH,
  submitIndexNowUrls,
} from '@/server/seo/indexnow';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: Request) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  return NextResponse.json(
    {
      ok: true,
      configured: Boolean(getConfiguredIndexNowKey()),
      keyPath: INDEXNOW_KEY_PATH,
    },
    { headers: NO_STORE }
  );
}

export async function POST(req: Request) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  let candidateUrls: string[] | undefined;
  try {
    const rawText = await req.text();
    if (rawText.trim()) {
      const body = JSON.parse(rawText) as { urls?: unknown };
      if (Array.isArray(body?.urls)) {
        candidateUrls = body.urls.filter((item): item is string => typeof item === 'string');
      }
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: 'bad_request', message: 'Malformed JSON body.' },
      { status: 400, headers: NO_STORE }
    );
  }

  const result = await submitIndexNowUrls(candidateUrls);
  const statusCode = result.ok ? 200 : result.status === 'UNCONFIGURED' ? 503 : 400;
  return NextResponse.json(result, { status: statusCode, headers: NO_STORE });
}
