import { NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { isAdminWallet } from '@/lib/config';
import { getAdminExperimentsOverview } from '@/server/experiments-admin';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(req: Request) {
  const session = await getAuthSession(req);
  if (!session || !isAdminWallet(session.wallet)) {
    return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });
  }

  const overview = await getAdminExperimentsOverview();
  return NextResponse.json({ ok: true, ...overview }, { status: 200, headers: NO_STORE });
}
