import { NextRequest, NextResponse } from 'next/server';
import { SUBMISSION_STATUSES, type AlphaSubmissionStatus } from '@/lib/alpha-submissions';
import { isAdminWallet } from '@/lib/config';
import { getAuthSession, verifyAdminAuth } from '@/server/auth';
import { rateLimit } from '@/server/ratelimit';
import { getSubmissionConfig, listAdminSubmissions } from '@/server/alpha-submissions';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

/** GET /api/admin/alpha-submissions — Admin-only submission queue with persisted counts & pagination */
export async function GET(req: NextRequest) {
  try {
    let authorized = false;
    if (req.headers.get('x-admin-signature')) {
      const adminAuth = await verifyAdminAuth(req, '');
      authorized = adminAuth.authorized;
    } else {
      const session = await getAuthSession(req);
      authorized = Boolean(session && session.cryptoVerified && isAdminWallet(session.wallet));
    }

    if (!authorized) {
      return NextResponse.json(
        { ok: false, error: 'UNAUTHORIZED_ADMIN', message: 'Admin authorization required.' },
        { status: 403, headers: NO_STORE }
      );
    }

    const cfg = getSubmissionConfig();
    const rl = await rateLimit('admin:alpha-submissions:queue', cfg.rateLimitAdminQueue, 60);
    if (!rl.ok) {
      return NextResponse.json(
        { ok: false, error: 'RATE_LIMITED', message: 'Admin queue rate limit exceeded.' },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(rl.retryAfter) } }
      );
    }

    const url = new URL(req.url);
    const rawStatus = url.searchParams.get('status')?.trim().toUpperCase();
    const status: AlphaSubmissionStatus | 'ALL' =
      rawStatus && SUBMISSION_STATUSES.includes(rawStatus as AlphaSubmissionStatus)
        ? (rawStatus as AlphaSubmissionStatus)
        : 'ALL';
    const page = Number.parseInt(url.searchParams.get('page') || '1', 10);
    const pageSize = Number.parseInt(url.searchParams.get('pageSize') || '20', 10);

    const data = await listAdminSubmissions({
      status,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
    });

    return NextResponse.json({ ok: true, ...data }, { headers: NO_STORE });
  } catch (e) {
    console.error('[Admin AlphaSubmissions GET] Failed:', (e as Error).message);
    return NextResponse.json(
      { ok: false, error: 'STORE_UNAVAILABLE', message: 'Submissions store unavailable.' },
      { status: 503, headers: NO_STORE }
    );
  }
}
