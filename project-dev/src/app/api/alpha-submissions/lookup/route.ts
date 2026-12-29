import { NextRequest, NextResponse } from 'next/server';
import {
  normalizeSubmissionChain,
  toInternalAlphaChain,
  validateAndNormalizeSubmissionCa,
} from '@/lib/chains';
import { getAuthSession } from '@/server/auth';
import { resolveWalletEntitlement } from '@/server/entitlements';
import { getMarketData } from '@/server/market-data';
import { rateLimit } from '@/server/ratelimit';
import { getSubmissionConfig } from '@/server/alpha-submissions';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

/** GET /api/alpha-submissions/lookup — PRO-only read-only contract metadata preview */
export async function GET(req: NextRequest) {
  const session = await getAuthSession(req);
  if (!session || !session.cryptoVerified) {
    return NextResponse.json(
      { ok: false, error: 'UNAUTHENTICATED', message: 'Verified wallet session required.' },
      { status: 401, headers: NO_STORE }
    );
  }

  const entitlement = await resolveWalletEntitlement(session.wallet);
  if (entitlement.membershipTier !== 'pro' && !entitlement.isAdmin) {
    return NextResponse.json(
      { ok: false, error: 'PRO_REQUIRED', message: 'Active PRO membership is required.' },
      { status: 403, headers: NO_STORE }
    );
  }

  const cfg = getSubmissionConfig();
  const rl = await rateLimit(`sub:lookup:${session.wallet}`, cfg.rateLimitLookupPerWallet, 3600);
  if (!rl.ok) {
    return NextResponse.json(
      { ok: false, error: 'RATE_LIMITED', message: 'Lookup rate limit exceeded.' },
      { status: 429, headers: { ...NO_STORE, 'Retry-After': String(rl.retryAfter) } }
    );
  }

  const url = new URL(req.url);
  const chain = normalizeSubmissionChain(url.searchParams.get('chain'));
  if (!chain) {
    return NextResponse.json(
      { ok: false, error: 'INVALID_CHAIN', message: 'Valid chain (SOLANA, ETHEREUM, BASE, BSC) is required.' },
      { status: 400, headers: NO_STORE }
    );
  }

  const caCheck = validateAndNormalizeSubmissionCa(chain, url.searchParams.get('ca'));
  if (!caCheck.ok) {
    return NextResponse.json(
      { ok: false, error: 'INVALID_CA', message: caCheck.error },
      { status: 400, headers: NO_STORE }
    );
  }

  try {
    const md = await getMarketData({
      chain: toInternalAlphaChain(chain),
      contractAddress: caCheck.ca,
    });
    if (md.status === 'UNAVAILABLE') {
      return NextResponse.json(
        { ok: true, available: false, snapshot: null },
        { headers: NO_STORE }
      );
    }
    return NextResponse.json(
      {
        ok: true,
        available: true,
        snapshot: {
          marketCap: md.marketCap ?? null,
          volume24h: md.volume24h ?? null,
          priceChange24h: md.priceChange24h ?? null,
          liquidity: md.liquidity ?? null,
          source: md.provider ?? null,
          stale: md.status === 'STALE',
          capturedAt: new Date().toISOString(),
        },
      },
      { headers: NO_STORE }
    );
  } catch {
    return NextResponse.json(
      { ok: true, available: false, snapshot: null },
      { headers: NO_STORE }
    );
  }
}
