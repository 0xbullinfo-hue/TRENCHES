import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  getAuthSession,
  signSession,
  verifySessionTokenWithExpiry,
  verifySolanaSignature,
  MAX_TIMESTAMP_DRIFT_MS,
} from '@/server/auth';
import { resolveDashboardTier } from '@/lib/auth/sessionState';
import { TOKEN_SYMBOL } from '@/lib/config';
import { hasPublishedAlphaRecords } from '@/server/alphas-data';
import { resolveWalletEntitlement } from '@/server/entitlements';
import { getTelegramMember } from '@/server/db';
import { KV_CONFIGURED, kvLock } from '@/server/kv';
import { clientIp, rateLimit } from '@/server/ratelimit';

export const dynamic = 'force-dynamic';

const seenSessionSigs = new Map<string, number>();

async function readSessionTelegramStatus(wallet: string): Promise<boolean> {
  try {
    const member = await getTelegramMember(wallet);
    return Boolean(member && member.identity_status === 'connected');
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const [session, hasPublishedAlpha] = await Promise.all([
    getAuthSession(req),
    hasPublishedAlphaRecords(),
  ]);
  if (!session) {
    return NextResponse.json(
      {
        authenticated: false,
        cryptoVerified: false,
        wallet: null,
        tier: 'free',
        membershipTier: 'free',
        dashboardTier: 'guest',
        isAdmin: false,
        stakedAmount: null,
        tokenSymbol: TOKEN_SYMBOL,
        tierExpiresAt: null,
        telegramConnected: false,
        onboardingComplete: false,
        expiresAt: null,
        hasPublishedAlpha,
      },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const entitlement = await resolveWalletEntitlement(session.wallet);
  const telegramConnected = await readSessionTelegramStatus(session.wallet);
  const dashboardTier = resolveDashboardTier({
    entitlementTier: entitlement.membershipTier,
  });
  const stakedAmount =
    entitlement.proEligibility.stakedTokens > 0
      ? entitlement.proEligibility.stakedTokens
      : null;

  return NextResponse.json(
    {
      authenticated: true,
      cryptoVerified: session.cryptoVerified ?? true,
      wallet: session.wallet,
      tier: entitlement.membershipTier,
      membershipTier: entitlement.membershipTier,
      dashboardTier,
      isAdmin: entitlement.isAdmin,
      stakedAmount,
      tokenSymbol: TOKEN_SYMBOL,
      tierExpiresAt: entitlement.proEligibility.latestUnlockAt ?? null,
      telegramConnected,
      onboardingComplete: false,
      expiresAt: session.expiresAt ?? null,
      hasExpiredProStake: entitlement.proEligibility.isExpired,
      hasPublishedAlpha,
      entitlement,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  // Can be called with cryptographic headers or body
  let wallet = req.headers.get('x-wallet')?.trim();
  let sig = req.headers.get('x-signature')?.trim();
  let ts = Number(req.headers.get('x-timestamp'));

  if (!wallet || !sig || !Number.isFinite(ts)) {
    const body = await req.json().catch(() => null);
    if (body) {
      wallet = body.wallet;
      sig = body.signature;
      ts = Number(body.timestamp);
    }
  }

  if (!wallet || !sig || !Number.isFinite(ts)) {
    return NextResponse.json({ ok: false, error: 'Missing wallet authentication' }, { status: 400 });
  }

  if (Math.abs(Date.now() - ts) > MAX_TIMESTAMP_DRIFT_MS) {
    return NextResponse.json({ ok: false, error: 'Signature expired' }, { status: 400 });
  }

  const limit = await rateLimit(`session:${clientIp(req)}`, 20, 60);
  if (!limit.ok) {
    return NextResponse.json({ ok: false, error: 'Too many requests' }, { status: 429 });
  }

  const msg = ['TrenchLabs Access', req.method, new URL(req.url).pathname, ts].join('|');
  const valid = verifySolanaSignature(wallet, sig, msg);

  if (!valid) {
    return NextResponse.json({ ok: false, error: 'Invalid signature' }, { status: 401 });
  }

  // A signature may mint a session cookie only once (shared lock across instances)
  const replayId = crypto.createHash('sha256').update(`session:${sig}`).digest('hex');
  if (KV_CONFIGURED) {
    const first = await kvLock(`session-replay:${replayId}`, '1', Math.ceil(MAX_TIMESTAMP_DRIFT_MS / 1000));
    if (!first) {
      return NextResponse.json({ ok: false, error: 'Signature already used' }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === 'production') {
    return NextResponse.json({ ok: false, error: 'Replay store unavailable' }, { status: 503 });
  } else {
    const now = Date.now();
    if (seenSessionSigs.has(replayId)) {
      return NextResponse.json({ ok: false, error: 'Signature already used' }, { status: 401 });
    }
    seenSessionSigs.set(replayId, now + MAX_TIMESTAMP_DRIFT_MS);
    for (const [k, exp] of seenSessionSigs) {
      if (exp < now) seenSessionSigs.delete(k);
    }
  }

  let token: string;
  try {
    token = signSession(wallet);
  } catch {
    return NextResponse.json({ ok: false, error: 'Sessions are not configured' }, { status: 503 });
  }
  const [entitlement, telegramConnected, hasPublishedAlpha] = await Promise.all([
    resolveWalletEntitlement(wallet),
    readSessionTelegramStatus(wallet),
    hasPublishedAlphaRecords(),
  ]);
  const parsedToken = verifySessionTokenWithExpiry(token);
  const dashboardTier = resolveDashboardTier({
    entitlementTier: entitlement.membershipTier,
  });
  const stakedAmount =
    entitlement.proEligibility.stakedTokens > 0
      ? entitlement.proEligibility.stakedTokens
      : null;

  const res = NextResponse.json(
    {
      ok: true,
      authenticated: true,
      cryptoVerified: true,
      wallet,
      tier: entitlement.membershipTier,
      membershipTier: entitlement.membershipTier,
      dashboardTier,
      isAdmin: entitlement.isAdmin,
      stakedAmount,
      tokenSymbol: TOKEN_SYMBOL,
      tierExpiresAt: entitlement.proEligibility.latestUnlockAt ?? null,
      telegramConnected,
      onboardingComplete: false,
      expiresAt: parsedToken?.expiresAt ?? null,
      hasExpiredProStake: entitlement.proEligibility.isExpired,
      hasPublishedAlpha,
      entitlement,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_MAX_AGE_SEC,
  });

  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(SESSION_COOKIE_NAME);
  return res;
}

