import { NextRequest, NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SEC,
  REPLAY_LOCK_TTL_SEC,
  canPersistSecurityState,
  consumeReplayLock,
  getAuthSession,
  isRejectedLegacySessionToken,
  isTimestampWithinWindow,
  parseCookieHeader,
  revokeSessionToken,
  signSession,
  verifySessionTokenWithExpiry,
  verifySolanaSignature,
} from '@/server/auth';
import { resolveDashboardTier } from '@/lib/auth/sessionState';
import { TOKEN_SYMBOL } from '@/lib/config';
import { hasPublishedAlphaRecords } from '@/server/alphas-data';
import { resolveWalletEntitlement } from '@/server/entitlements';
import { getTelegramMember } from '@/server/db';
import { clientIp, rateLimit } from '@/server/ratelimit';

export const dynamic = 'force-dynamic';

function isHttpsRequest(req: NextRequest): boolean {
  const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (fwdProto === 'https') return true;
  if (fwdProto === 'http') return false;
  try {
    return req.nextUrl.protocol === 'https:';
  } catch {
    return false;
  }
}

async function readSessionTelegramStatus(wallet: string): Promise<boolean> {
  try {
    const member = await getTelegramMember(wallet);
    return Boolean(member && member.identity_status === 'connected');
  } catch {
    return false;
  }
}

function buildSessionCookieOptions(req: NextRequest, maxAge: number) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' && isHttpsRequest(req),
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
  };
}

export async function GET(req: NextRequest) {
  const [session, hasPublishedAlpha] = await Promise.all([
    getAuthSession(req),
    hasPublishedAlphaRecords().catch(() => false),
  ]);
  if (!session) {
    const rawCookie = parseCookieHeader(req.headers.get('cookie'))[SESSION_COOKIE_NAME];
    const legacySessionRejected = Boolean(rawCookie && isRejectedLegacySessionToken(rawCookie));
    const res = NextResponse.json(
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
        ...(legacySessionRejected
          ? {
              legacySessionRejected: true,
              sessionExpiredReason: 'legacy_session_rejected',
            }
          : {}),
      },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
    // Clear deterministically rejected legacy cookies cleanly without touching valid cookies during KV outages
    if (legacySessionRejected) {
      res.cookies.set({
        ...buildSessionCookieOptions(req, 0),
        value: '',
      });
    }
    return res;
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
      verificationStatus: entitlement.verificationStatus,
      diagnosticCode: entitlement.diagnosticCode,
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

  if (!isTimestampWithinWindow(ts)) {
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

  if (!canPersistSecurityState()) {
    return NextResponse.json({ ok: false, error: 'Replay store unavailable' }, { status: 503 });
  }

  // A signature may mint a session cookie only once for the full timestamp validity window (fail closed on outage)
  const replayRes = await consumeReplayLock('session-replay', sig, REPLAY_LOCK_TTL_SEC);
  if (!replayRes.ok) {
    if (replayRes.reason === 'replayed') {
      return NextResponse.json({ ok: false, error: 'Signature already used' }, { status: 401 });
    }
    return NextResponse.json({ ok: false, error: 'Replay store unavailable' }, { status: 503 });
  }

  // Revoke any existing session cookie when rotating/switching wallets at the API layer
  const prevCookie = parseCookieHeader(req.headers.get('cookie'))[SESSION_COOKIE_NAME];
  if (prevCookie) {
    const revRes = await revokeSessionToken(prevCookie);
    if (!revRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: 'REVOCATION_STORE_UNAVAILABLE',
          retryable: true,
          message: 'Revocation store unavailable. Retry shortly.',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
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
    hasPublishedAlphaRecords().catch(() => false),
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
      verificationStatus: entitlement.verificationStatus,
      diagnosticCode: entitlement.diagnosticCode,
      entitlement,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  res.cookies.set({
    ...buildSessionCookieOptions(req, SESSION_MAX_AGE_SEC),
    value: token,
  });

  return res;
}

export async function DELETE(req: NextRequest) {
  const existingToken = parseCookieHeader(req.headers.get('cookie'))[SESSION_COOKIE_NAME];
  if (existingToken) {
    const resRevoke = await revokeSessionToken(existingToken);
    if (!resRevoke.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: 'REVOCATION_STORE_UNAVAILABLE',
          retryable: true,
          message: 'Unable to complete logout because the session revocation store is unavailable. Retry shortly.',
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  }

  const res = NextResponse.json(
    { ok: true },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
  res.cookies.set({
    ...buildSessionCookieOptions(req, 0),
    value: '',
  });
  return res;
}

