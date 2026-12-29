import { NextRequest, NextResponse } from 'next/server';
import {
  isUuidV4,
  MAX_SUBMISSION_BODY_BYTES,
  normalizeSubmissionTicker,
  validateHttpsWebsiteUrl,
  validateSubmissionNote,
  validateXUrl,
  type SubmissionMarketSnapshot,
} from '@/lib/alpha-submissions';
import {
  normalizeSubmissionChain,
  toInternalAlphaChain,
  validateAndNormalizeSubmissionCa,
} from '@/lib/chains';
import { getAuthSession } from '@/server/auth';
import { resolveWalletEntitlement } from '@/server/entitlements';
import { getMarketData } from '@/server/market-data';
import { rateLimit, trustedClientIp } from '@/server/ratelimit';
import {
  createAlphaSubmission,
  getSubmissionConfig,
  hashSubmissionPayload,
  listContributorSubmissions,
} from '@/server/alpha-submissions';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

function jsonErr(status: number, error: string, message: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, message, ...extra }, { status, headers: NO_STORE });
}

function isSameOriginMutation(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // non-browser / server-to-server calls without Origin
  try {
    const reqUrl = new URL(req.url);
    const originUrl = new URL(origin);
    return originUrl.host === reqUrl.host;
  } catch {
    return false;
  }
}

async function requireVerifiedSession(req: NextRequest) {
  const session = await getAuthSession(req);
  if (!session || !session.cryptoVerified) {
    return { ok: false as const, res: jsonErr(401, 'UNAUTHENTICATED', 'Verified wallet session required.') };
  }
  return { ok: true as const, wallet: session.wallet };
}

async function requireVerifiedProSession(req: NextRequest) {
  const verified = await requireVerifiedSession(req);
  if (!verified.ok) return verified;
  const entitlement = await resolveWalletEntitlement(verified.wallet);
  if (entitlement.membershipTier !== 'pro' && !entitlement.isAdmin) {
    return {
      ok: false as const,
      res: jsonErr(403, 'PRO_REQUIRED', 'Active PRO membership is required for Alpha submissions.'),
    };
  }
  return { ok: true as const, wallet: verified.wallet };
}

/** GET /api/alpha-submissions — Owner-only contributor submission list & timeline (accessible after PRO expiry) */
export async function GET(req: NextRequest) {
  try {
    const auth = await requireVerifiedSession(req);
    if (!auth.ok) return auth.res;
    const items = await listContributorSubmissions(auth.wallet);
    return NextResponse.json({ ok: true, items }, { headers: NO_STORE });
  } catch (e) {
    console.error('[AlphaSubmissions GET] Failed:', (e as Error).message);
    return jsonErr(503, 'STORE_UNAVAILABLE', 'Submissions store unavailable. Retry shortly.');
  }
}

/** POST /api/alpha-submissions — PRO-only Alpha submission creation with idempotency, dedup & cooldown */
export async function POST(req: NextRequest) {
  try {
    if (!isSameOriginMutation(req)) {
      return jsonErr(403, 'CSRF_REJECTED', 'Cross-origin submission rejected.');
    }

    const auth = await requireVerifiedProSession(req);
    if (!auth.ok) return auth.res;

    const cfg = getSubmissionConfig();
    const ip = trustedClientIp(req);
    const [walletLimit, ipLimit] = await Promise.all([
      rateLimit(`sub:wallet:${auth.wallet}`, cfg.rateLimitSubmitPerWallet, 3600),
      rateLimit(`sub:ip:${ip}`, cfg.rateLimitSubmitPerIp, 3600),
    ]);
    if (!walletLimit.ok || !ipLimit.ok) {
      const retryAfter = Math.max(walletLimit.retryAfter, ipLimit.retryAfter);
      return NextResponse.json(
        { ok: false, error: 'RATE_LIMITED', message: 'Submission rate limit exceeded. Try again later.' },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(retryAfter) } }
      );
    }

    const idemKey = req.headers.get('idempotency-key')?.trim();
    if (!isUuidV4(idemKey)) {
      return jsonErr(400, 'INVALID_IDEMPOTENCY_KEY', 'Valid UUIDv4 Idempotency-Key header is required.');
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_SUBMISSION_BODY_BYTES) {
      return jsonErr(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 8 KB maximum.');
    }

    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonErr(400, 'BAD_REQUEST', 'Invalid JSON object payload.');
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      return jsonErr(400, 'BAD_REQUEST', 'Malformed JSON body.');
    }

    const chain = normalizeSubmissionChain(payload.chain);
    if (!chain) {
      return jsonErr(400, 'INVALID_CHAIN', 'Chain must be one of SOLANA, ETHEREUM, BASE, BSC.');
    }

    const caCheck = validateAndNormalizeSubmissionCa(chain, payload.ca);
    if (!caCheck.ok) {
      return jsonErr(400, 'INVALID_CA', caCheck.error);
    }

    const ticker = normalizeSubmissionTicker(payload.ticker);
    if (!ticker) {
      return jsonErr(400, 'INVALID_TICKER', 'Ticker must be 1–16 alphanumeric characters.');
    }

    const noteCheck = validateSubmissionNote(payload.note);
    if (!noteCheck.ok) {
      return jsonErr(400, 'INVALID_NOTE', noteCheck.error);
    }

    const xCheck = validateXUrl(payload.xUrl);
    if (!xCheck.ok) {
      return jsonErr(400, 'INVALID_X_URL', xCheck.error);
    }

    const webCheck = validateHttpsWebsiteUrl(payload.websiteUrl);
    if (!webCheck.ok) {
      return jsonErr(400, 'INVALID_WEBSITE_URL', webCheck.error);
    }

    const canonicalPayload = {
      chain,
      normalizedCa: caCheck.normalizedCa,
      ticker,
      note: noteCheck.note ?? null,
      xUrl: xCheck.url,
      websiteUrl: webCheck.url,
    };
    const payloadHash = hashSubmissionPayload(canonicalPayload);

    // Best-effort read-only market snapshot; never blocks submission if provider is unavailable
    let marketSnapshot: SubmissionMarketSnapshot | null = null;
    try {
      const md = await getMarketData({
        chain: toInternalAlphaChain(chain),
        contractAddress: caCheck.ca,
      });
      if (md.status === 'LIVE' || md.status === 'CACHED' || md.status === 'STALE') {
        marketSnapshot = {
          marketCap: md.marketCap ?? null,
          volume24h: md.volume24h ?? null,
          priceChange24h: md.priceChange24h ?? null,
          liquidity: md.liquidity ?? null,
          source: md.provider ?? null,
          stale: md.status === 'STALE',
          capturedAt: new Date().toISOString(),
        };
      }
    } catch {
      marketSnapshot = null;
    }

    const result = await createAlphaSubmission({
      wallet: auth.wallet,
      chain,
      ca: caCheck.ca,
      normalizedCa: caCheck.normalizedCa,
      dedupKey: caCheck.dedupKey,
      ticker,
      note: noteCheck.note,
      xUrl: xCheck.url,
      websiteUrl: webCheck.url,
      idempotencyKey: idemKey,
      payloadHash,
      marketSnapshot,
    });

    if (!result.ok) {
      return jsonErr(result.statusCode, result.error, result.message, {
        ...(result.cooldownUntil ? { cooldownUntil: result.cooldownUntil } : {}),
      });
    }

    return NextResponse.json(
      { ok: true, replayed: result.replayed, submission: result.submission },
      { status: result.statusCode, headers: NO_STORE }
    );
  } catch (e) {
    console.error('[AlphaSubmissions POST] Failed:', (e as Error).message);
    return jsonErr(503, 'STORE_UNAVAILABLE', 'Submissions store unavailable. Retry shortly.');
  }
}
