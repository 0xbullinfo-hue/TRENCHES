import { NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { clientIp, rateLimit } from '@/server/ratelimit';
import { verifyAndRecordStakePointPosition } from '@/server/stakepoint';
import { canonicalizeSolanaSignature } from '@/server/stakepoint-idl';
import { resolveWalletEntitlement } from '@/server/entitlements';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

const ALLOWED_REQUEST_KEYS = new Set(['tx_signature']);

const FORBIDDEN_CLIENT_FIELDS = [
  'lock_days',
  'lockDays',
  'lockup_seconds',
  'pool_id',
  'poolId',
  'pool_address',
  'amount_raw',
  'amountRaw',
  'amount_usd',
  'amountUsd',
  'unlocks_at',
  'unlocksAt',
  'expires_at',
  'expiresAt',
  'staked_at',
  'stakedAt',
  'status',
  'tier',
  'membershipTier',
] as const;

export async function POST(req: Request) {
  const rl = await rateLimit(`stake-confirm:ip:${clientIp(req)}`, 20, 60);
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests', retryAfter: rl.retryAfter },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(rl.retryAfter) } }
    );
  }

  const session = await getAuthSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'unauthorized', message: 'Session required' },
      { status: 401, headers: NO_STORE }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: 'bad_request', message: 'Invalid JSON body' },
        { status: 400, headers: NO_STORE }
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'bad_request', message: 'Invalid JSON body' },
      { status: 400, headers: NO_STORE }
    );
  }

  // SP-01: Strictly accept only `{ tx_signature }`. Reject any client-authored entitlement assertions.
  const suppliedKeys = Object.keys(body);
  const hasForbiddenField =
    FORBIDDEN_CLIENT_FIELDS.some((k) => k in body && body[k] !== undefined) ||
    suppliedKeys.some((k) => !ALLOWED_REQUEST_KEYS.has(k));

  if (hasForbiddenField) {
    return NextResponse.json(
      {
        error: 'bad_request',
        message:
          'Only tx_signature is accepted; lock duration, pool, amount, valuation, status, and expiry are derived exclusively from finalized on-chain state.',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const canonicalSig = canonicalizeSolanaSignature(body.tx_signature);
  if (!canonicalSig) {
    return NextResponse.json(
      {
        error: 'bad_request',
        message: 'Invalid Solana transaction signature (must be canonical 64-byte base58).',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  const result = await verifyAndRecordStakePointPosition({
    walletAddress: session.wallet,
    txSignature: canonicalSig,
  });

  if (!result.success) {
    if (result.status === 'BLOCKED') {
      return NextResponse.json(
        {
          error: 'stakepoint_not_configured',
          status: 'BLOCKED',
          message: result.error || 'StakePoint verification is not configured on the server.',
        },
        { status: 503, headers: NO_STORE }
      );
    }

    return NextResponse.json(
      {
        error: 'verification_failed',
        status: result.status,
        message: result.error || 'Transaction verification failed',
      },
      { status: 400, headers: NO_STORE }
    );
  }

  // Authoritatively re-evaluate wallet entitlement (continuous on-chain Stake PDA check)
  const entitlement = await resolveWalletEntitlement(session.wallet);

  if (entitlement.tier === 'unknown') {
    return NextResponse.json(
      {
        error: 'entitlement_unknown',
        status: 'UNKNOWN',
        message: entitlement.downgradeReason || 'Unable to confirm live on-chain stake status.',
      },
      { status: 503, headers: NO_STORE }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      tier: entitlement.tier,
      entitlement,
      stake: result.stake,
      details: result.details,
    },
    { headers: NO_STORE }
  );
}
