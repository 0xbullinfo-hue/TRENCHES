import { NextRequest, NextResponse } from 'next/server';
import { isAdminWallet, isBase58Address } from '@/lib/config';
import {
  MEMBER_USD_THRESHOLD,
  PRO_STAKE_MIN_LOCK_DAYS,
  PRO_STAKE_USD_THRESHOLD,
  resolveUserEntitlement,
} from '@/server/entitlements';
import { getAuthSession, verifyWalletAuth } from '@/server/auth';
import { rateLimit } from '@/server/ratelimit';
import { createLinkCode, isLinked, telegramConfigured, unlinkWallet } from '@/server/telegram';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, error: string, message: string) =>
  NextResponse.json({ ok: false, error, message }, { status, headers: NO_STORE });

/** Every call must be authorized by session or signed wallet headers. */
async function authed(req: NextRequest): Promise<{ wallet: string } | NextResponse> {
  if (!telegramConfigured()) return fail(503, 'NOT_CONFIGURED', 'Telegram alerts are not enabled.');
  const session = await getAuthSession(req);
  if (session?.wallet && isBase58Address(session.wallet)) {
    return { wallet: session.wallet };
  }
  const auth = verifyWalletAuth(req);
  if (!auth.ok || !auth.wallet || !isBase58Address(auth.wallet)) {
    return fail(401, 'UNAUTHORIZED', auth.error || 'Invalid wallet.');
  }
  const limit = await rateLimit(`tg:${auth.wallet}`, 30, 60);
  if (!limit.ok) return fail(429, 'RATE_LIMITED', 'Too many requests.');
  return { wallet: auth.wallet };
}

/** GET — is this wallet linked? Authoritative server check. */
export async function GET(req: NextRequest) {
  if (!telegramConfigured()) return fail(503, 'NOT_CONFIGURED', 'Telegram alerts are not enabled.');

  const queryWallet = req.nextUrl.searchParams.get('wallet')?.trim();
  if (queryWallet && !isBase58Address(queryWallet)) {
    return fail(400, 'BAD_REQUEST', 'Invalid Solana wallet address format.');
  }

  const a = await authed(req);
  if (a instanceof NextResponse) return a; // returns 401 if unauthenticated

  // Reject mismatched wallet
  if (queryWallet && queryWallet !== a.wallet) {
    return fail(403, 'FORBIDDEN', 'Authenticated wallet does not match requested wallet.');
  }

  try {
    return NextResponse.json({ ok: true, linked: await isLinked(a.wallet) }, { headers: NO_STORE });
  } catch {
    return fail(502, 'STORE_UNAVAILABLE', 'Store unavailable.');
  }
}

/** POST — start linking: returns a one-time t.me deep link (holders only). */
export async function POST(req: NextRequest) {
  if (!telegramConfigured()) return fail(503, 'NOT_CONFIGURED', 'Telegram alerts are not enabled.');

  const queryWallet = req.nextUrl.searchParams.get('wallet')?.trim();
  if (queryWallet && !isBase58Address(queryWallet)) {
    return fail(400, 'BAD_REQUEST', 'Invalid Solana wallet address format.');
  }

  const a = await authed(req);
  if (a instanceof NextResponse) return a;

  if (queryWallet && queryWallet !== a.wallet) {
    return fail(403, 'FORBIDDEN', 'Authenticated wallet does not match requested wallet.');
  }

  try {
    if (!isAdminWallet(a.wallet)) {
      const entitlement = await resolveUserEntitlement(a.wallet);
      if (entitlement.tier === 'unknown') {
        return fail(503, 'ENTITLEMENT_UNAVAILABLE', 'On-chain eligibility check is temporarily unavailable. Retry shortly.');
      }
      if (entitlement.tier === 'free') {
        return fail(403, 'ACCESS_DENIED_ZERO_BALANCE', `Holding at least $${MEMBER_USD_THRESHOLD} worth of the qualifying access token or staking at least $${PRO_STAKE_USD_THRESHOLD} USD through StakePoint for ${PRO_STAKE_MIN_LOCK_DAYS} days is required for alerts.`);
      }
    }
    const { url } = await createLinkCode(a.wallet);
    return NextResponse.json({ ok: true, url }, { headers: NO_STORE });
  } catch {
    return fail(502, 'UPSTREAM_UNAVAILABLE', 'Could not start linking. Retry shortly.');
  }
}

/** DELETE — turn alerts off. */
export async function DELETE(req: NextRequest) {
  const a = await authed(req);
  if (a instanceof NextResponse) return a;
  try {
    await unlinkWallet(a.wallet);
    return NextResponse.json({ ok: true, linked: false }, { headers: NO_STORE });
  } catch {
    return fail(502, 'STORE_UNAVAILABLE', 'Store unavailable.');
  }
}
