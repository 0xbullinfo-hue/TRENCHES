import { NextRequest, NextResponse, after } from 'next/server';
import crypto from 'crypto';
import { tierFor, allocationCap, calculateRequiredTokens, MEMBER_USD_TARGET, PRO_USD_TARGET, DEFAULT_GENESIS_USD_PRICE, TIERS, TierId } from '@/lib/tiers';
import { resolveWalletEntitlement } from '@/server/entitlements';
import {
  ADMIN_WALLET,
  GENESIS_MINT,
  isAdminWallet,
  isBase58Address,
} from '@/lib/config';
import {
  AlphaRecord,
  alphasForTier,
  appendAlphaLifecycleEvent,
  buildTakeProfits,
  deriveLifecycleState,
  formatCompactUsd,
  loadCallsRegistry,
  resolveDestinations,
  resolvePublishStatus,
  samplePortfolio,
  saveCallsRegistry,
  withRegistryLock,
  buildCallers,
} from '@/server/alphas-data';
import { getAuthSession, verifyAdminAuth, verifyWalletAuth } from '@/server/auth';
import {
  finalizeSubmissionPublication,
  recordPublicationIntent,
  recordSubmissionReconcileMarker,
  verifySourceSubmissionForPublish,
} from '@/server/alpha-submissions';
import { clientIp, rateLimit } from '@/server/ratelimit';
import { notifyNewCall } from '@/server/telegram';
import { getMarketData } from '@/server/market-data';
import { hydrateAlphaItems } from '@/server/market-view';
import type {
  AlphaCategory,
  AlphaLifecycleState,
  AlphasErr,
  AlphasOk,
  ArtMotif,
  CallType,
  Chain,
  PublicationStatus,
  PublishingDestination,
  QuoteToken,
} from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // lets the post-response Telegram fan-out finish on serverless hosts

const NO_STORE = { 'Cache-Control': 'no-store' };

class ConflictError extends Error {
  statusCode = 409 as const;
}

class NotFoundError extends Error {
  statusCode = 404 as const;
}

class BadRequestError extends Error {
  statusCode = 400 as const;
}

const MOTIFS: ArtMotif[] = [
  'pill',
  'baton',
  'bull',
  'swordcat',
  'jubjub',
  'catdog',
  'anteater',
  'stealth',
  'babypump',
  'barron',
  'ape',
  'otcity',
];

const VALID_CHAINS: Chain[] = ['SOL', 'BSC', 'ETH', 'BASE', 'ROBIN', 'AVAX'];
const VALID_CATEGORIES: AlphaCategory[] = ['MOVERS', 'NEW', 'HOLDER_REWARDS', 'AI_AGENT', 'STEALTH', 'CHARITY'];

function normalizePublishStatus(raw: unknown): PublicationStatus | undefined {
  if (typeof raw !== 'string') return undefined;
  const upper = raw.trim().toUpperCase();
  if (upper === 'PUBLISHED' || upper === 'DRAFT' || upper === 'ARCHIVED') {
    return upper;
  }
  return undefined;
}

function normalizeDestinations(raw: unknown): PublishingDestination[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const clean = raw
    .map((d) => String(d).trim().toUpperCase())
    .filter((d): d is PublishingDestination => d === 'ALPHA' || d === 'MAX_ALPHA');
  return clean.length > 0 ? Array.from(new Set(clean)) : undefined;
}

function err(status: number, error: AlphasErr['error'], message: string) {
  const body: AlphasErr = { ok: false, error, message, items: [] };
  return NextResponse.json(body, { status, headers: NO_STORE });
}

function parseShorthandUsd(str: string): number {
  if (!str) return 0;
  const clean = str.replace(/[$,\s]/g, '').toUpperCase();
  const num = parseFloat(clean);
  if (!Number.isFinite(num)) return 0;
  if (clean.endsWith('B')) return num * 1_000_000_000;
  if (clean.endsWith('M')) return num * 1_000_000;
  if (clean.endsWith('K')) return num * 1_000;
  return num;
}

function tooMany(retryAfter: number) {
  const body: AlphasErr = { ok: false, error: 'RATE_LIMITED', message: 'Too many requests. Slow down.', items: [] };
  return NextResponse.json(body, { status: 429, headers: { ...NO_STORE, 'Retry-After': String(retryAfter) } });
}

const storeDown = () => err(502, 'STORE_UNAVAILABLE', 'Calls store unavailable. Retry shortly.');

async function buildAdminMutationAlphasResponse(wallet: string, registry: AlphaRecord[]) {
  const isAdmin = isAdminWallet(wallet);
  const entitlement = await resolveWalletEntitlement(wallet);
  const resolvedTierId: TierId =
    entitlement.membershipTier === 'pro'
      ? 'PRO'
      : entitlement.membershipTier === 'member'
      ? 'LAB_MEMBER'
      : 'LOCKED';
  const items =
    resolvedTierId === 'LOCKED' && !isAdmin
      ? []
      : await hydrateAlphaItems(
          await alphasForTier(resolvedTierId, Date.now(), registry, isAdmin, false)
        );
  const adminItems = await hydrateAlphaItems(
    await alphasForTier('PRO', Date.now(), registry, true, true)
  );
  return { ok: true, items, adminItems };
}

export async function GET(req: NextRequest) {
  const ipLimit = await rateLimit(`get:ip:${clientIp(req)}`, 60, 60);
  if (!ipLimit.ok) return tooMany(ipLimit.retryAfter);

  const hasWalletHeaders = Boolean(
    req.headers.get('x-wallet') ||
      req.headers.get('x-signature') ||
      req.headers.get('x-timestamp')
  );
  const auth = verifyWalletAuth(req);
  let wallet = auth.ok ? auth.wallet : undefined;
  if (!wallet && !hasWalletHeaders) {
    const session = await getAuthSession(req);
    if (session?.wallet) {
      wallet = session.wallet;
    }
  }
  if (!wallet) {
    return err(401, 'UNAUTHORIZED', auth.error || 'Cryptographic wallet signature authentication required.');
  }

  if (!isBase58Address(wallet)) {
    return err(400, 'BAD_REQUEST', 'Invalid base58 Solana wallet address');
  }

  const walletLimit = await rateLimit(`get:wallet:${wallet}`, 20, 60);
  if (!walletLimit.ok) return tooMany(walletLimit.retryAfter);

  const isAdmin = isAdminWallet(wallet);
  const scope = req.nextUrl.searchParams.get('scope')?.toLowerCase();
  if (scope === 'admin' && !isAdmin) {
    return err(
      403,
      'UNAUTHORIZED_ADMIN',
      `Only Master Admin (${ADMIN_WALLET}) is authorized for admin scope.`
    );
  }
  const entitlement = await resolveWalletEntitlement(wallet);
  const balance = entitlement.memberEligibility.balanceTokens;
  const userTier = entitlement.membershipTier;
  if (scope !== 'admin' && !isAdmin) {
    if (userTier === 'unknown') {
      return err(
        502,
        'RPC_UNAVAILABLE',
        entitlement.downgradeReason || 'On-chain eligibility verification is temporarily unavailable. Retry shortly.'
      );
    }
    if (userTier === 'free') {
      return NextResponse.json(
        {
          ok: false,
          error: 'ACCESS_DENIED_ZERO_BALANCE',
          message: GENESIS_MINT
            ? `Access restricted. Holding at least $25 worth of the access token (${GENESIS_MINT}) or staking $100 on StakePoint for 60 days is required.`
            : 'Access restricted. Token details will be announced after contract deployment.',
          balance,
          items: [],
        },
        { status: 403, headers: NO_STORE }
      );
    }
  }

  const requestedCallType = req.nextUrl.searchParams.get('callType')?.toUpperCase() as CallType | undefined;
  if (requestedCallType && scope !== 'admin' && !isAdmin) {
    if (requestedCallType === 'WATCHLIST' || requestedCallType === 'MAX_ALPHA') {
      if (userTier !== 'pro') {
        return err(403, 'FORBIDDEN', `Access restricted. PRO membership is required to access ${requestedCallType}.`);
      }
    }
  }

  const resolvedTierId: TierId = userTier === 'pro' ? 'PRO' : userTier === 'member' ? 'LAB_MEMBER' : 'LOCKED';
  const tier = TIERS[resolvedTierId];
  let registry;
  try {
    registry = await loadCallsRegistry();
  } catch {
    return storeDown();
  }
  const baseItems =
    resolvedTierId === 'LOCKED' && !isAdmin
      ? []
      : await alphasForTier(tier.id, Date.now(), registry, isAdmin, false);

  // Wire validated market telemetry into calls. Every item is labelled LIVE / CACHED / STALE /
  // UNAVAILABLE / MANUAL so the UI never presents recorded or stale numbers as live provider data.
  let items = await hydrateAlphaItems(baseItems);
  if (requestedCallType) {
    items = items.filter((it) => it.callType === requestedCallType);
  }

  const adminItems =
    isAdmin && scope === 'admin'
      ? await hydrateAlphaItems(await alphasForTier('PRO', Date.now(), registry, true, true))
      : undefined;

  let verifiedUsersCount = 0;
  try {
    const { countVerifiedUsers } = await import('@/server/db');
    verifiedUsersCount = await countVerifiedUsers();
  } catch {
    verifiedUsersCount = 0;
  }

  const body: AlphasOk = {
    ok: true,
    tier: tier.id,
    tierLabel: tier.label,
    multiplier: tier.multiplier,
    allocationCap: allocationCap(tier),
    balance,
    verified: true,
    isAdmin,
    genesisMint: GENESIS_MINT,
    items,
    ...(adminItems ? { adminItems } : {}),
    callers: buildCallers(registry),
    portfolio: samplePortfolio(),
    serverTime: new Date().toISOString(),
    verifiedUsersCount,
  };

  return NextResponse.json(body, { headers: NO_STORE });
}

/** POST /api/alphas — Admin creates a new trade call (Cryptographically Verified, Request-Bound) */
export async function POST(req: NextRequest) {
  try {
    const adminLimit = await rateLimit(`admin:${clientIp(req)}`, 30, 60);
    if (!adminLimit.ok) return tooMany(adminLimit.retryAfter);
    const raw = await req.text();
    const auth = await verifyAdminAuth(req, raw);
    if (!auth.authorized) {
      return err(
        403,
        'UNAUTHORIZED_ADMIN',
        auth.error || `Only Master Admin (${ADMIN_WALLET}) with valid cryptographic signature is authorized.`
      );
    }

    const payload = JSON.parse(raw || '{}');
    const name = String(payload.name || '').trim().slice(0, 64);
    const rawTicker = String(payload.ticker || '').trim().slice(0, 16);
    const ticker = rawTicker.startsWith('$') ? rawTicker : `$${rawTicker}`;
    const ca = String(payload.ca || '').trim();
    const chainRaw = String(payload.chain || '').toUpperCase() as Chain;
    if (!VALID_CHAINS.includes(chainRaw)) {
      return err(400, 'BAD_REQUEST', `Unsupported chain: ${payload.chain || 'unspecified'}. Supported chains: ${VALID_CHAINS.join(', ')}`);
    }
    const chain = chainRaw;

    if (!name || !rawTicker || !ca) {
      return err(400, 'BAD_REQUEST', 'Token Name, Ticker, and Contract Address (CA) are required.');
    }

    // P2-2 Contract address format validation
    if (chain === 'SOL') {
      if (!isBase58Address(ca) || ca.length < 32 || ca.length > 44) {
        return err(400, 'BAD_REQUEST', 'Invalid Solana token contract address format');
      }
    } else if (chain === 'ETH' || chain === 'BASE' || chain === 'BSC' || chain === 'AVAX') {
      if (!/^0x[a-fA-F0-9]{40}$/.test(ca)) {
        return err(400, 'BAD_REQUEST', `Invalid EVM token contract address for chain ${chain}`);
      }
    } else if (ca.length < 4 || ca.length > 128) {
      return err(400, 'BAD_REQUEST', 'Invalid contract address length');
    }

    // Fetch validated market telemetry when the call is posted (CoinStats if enabled, else DexScreener).
    // Only LIVE/CACHED provider data is used; STALE or missing data never pre-fills call values.
    let liveMcUsd = 0;
    let liveChange24h: number | null = null;
    let liveVolumeUsd: number | null = null;
    let liveLogoUrl = '';
    try {
      const telemetry = await getMarketData({ chain, contractAddress: ca });
      if (telemetry.status === 'LIVE' || telemetry.status === 'CACHED') {
        if (telemetry.imageUrl) liveLogoUrl = telemetry.imageUrl;
        if (telemetry.priceChange24h !== null) liveChange24h = telemetry.priceChange24h;
        if (telemetry.volume24h !== null) liveVolumeUsd = telemetry.volume24h;
        if (telemetry.marketCap && telemetry.marketCap > 0) {
          liveMcUsd = telemetry.marketCap;
        }
      }
    } catch (e) {
      console.warn('[Alphas POST] Failed to fetch live market data:', (e as Error).message);
    }

    const currentMcStr = String(payload.marketCap || '').trim();
    const explicitCurrentMcUsd =
      Number(payload.marketCapUsd) > 0
        ? Number(payload.marketCapUsd)
        : parseShorthandUsd(currentMcStr);

    // Never invent a market cap: it becomes the entry baseline for take-profit / stop-loss monitoring.
    const currentMcUsd = liveMcUsd > 0 ? liveMcUsd : explicitCurrentMcUsd;
    if (!(currentMcUsd > 0)) {
      return err(
        400,
        'BAD_REQUEST',
        'Market cap could not be fetched from a data provider. Enter the market cap manually.'
      );
    }

    const entryMcStr = String(payload.entryMarketCap || '').trim();
    const explicitEntryMcUsd =
      Number(payload.entryMarketCapUsd) > 0
        ? Number(payload.entryMarketCapUsd)
        : parseShorthandUsd(entryMcStr);

    const entryMcUsd = explicitEntryMcUsd > 0 ? explicitEntryMcUsd : currentMcUsd;

    if (currentMcUsd <= 0 || entryMcUsd <= 0) {
      return err(400, 'BAD_REQUEST', 'Market Cap and Entry Market Cap must be positive numbers');
    }

    const risk = Math.min(5, Math.max(1, Number(payload.risk) || 3));
    const riskRewardRatio = String(payload.riskRewardRatio || '').trim().slice(0, 32) || `Risk Lvl ${risk}/5`;
    const stopLoss = String(payload.stopLoss || '-25% SL').trim().slice(0, 32);

    if (stopLoss.startsWith('+') || /^\+?\d+%\s*TP/i.test(stopLoss)) {
      return err(400, 'BAD_REQUEST', 'Stop loss cannot be a positive percentage target');
    }

    const rawMultipliers: number[] = Array.isArray(payload.multipliers)
      ? payload.multipliers.map((m: unknown) => Number(m)).filter((n: number) => n > 0)
      : String(payload.takeProfitInput || '2x, 5x, 10x')
        .split(/[,\s/]+/)
        .map((s) => parseFloat(s.replace(/x/i, '')))
        .filter((n) => Number.isFinite(n) && n > 0);

    const multipliers = rawMultipliers.length > 0 ? rawMultipliers : [2, 5, 10];
    const takeProfits = buildTakeProfits(entryMcUsd, currentMcUsd, multipliers);

    const pinned = Boolean(payload.pinned);
    let publishStatus: PublicationStatus = 'DRAFT';
    if (payload.publishStatus !== undefined) {
      const normalizedPub = normalizePublishStatus(payload.publishStatus);
      if (!normalizedPub) {
        return err(
          400,
          'BAD_REQUEST',
          'Invalid publishStatus; expected PUBLISHED, DRAFT, or ARCHIVED'
        );
      }
      publishStatus = normalizedPub;
    }
    const explicitDestinations = normalizeDestinations(payload.destinations);
    let callType: CallType = 'ALPHA';
    if (explicitDestinations) {
      callType = explicitDestinations.includes('MAX_ALPHA') ? 'MAX_ALPHA' : 'ALPHA';
    } else if (payload.callType === 'ALPHA' || payload.callType === 'MAX_ALPHA' || payload.callType === 'WATCHLIST') {
      callType = payload.callType;
    } else if (payload.isMaxAlpha) {
      callType = 'MAX_ALPHA';
    }
    const isMaxAlpha = callType === 'MAX_ALPHA' || Boolean(payload.isMaxAlpha);
    const destinations =
      explicitDestinations ?? (isMaxAlpha ? ['MAX_ALPHA'] : callType === 'WATCHLIST' ? [] : ['ALPHA']);
    const categoryRaw = String(payload.category || '').trim().toUpperCase() as AlphaCategory;
    const category: AlphaCategory = VALID_CATEGORIES.includes(categoryRaw) ? categoryRaw : 'NEW';
    const nowIso = new Date().toISOString();
    const quoteMap: Record<Chain, QuoteToken> = {
      SOL: 'SOL',
      BSC: 'BNB',
      ETH: 'ETH',
      BASE: 'ETH',
      ROBIN: 'ROBIN',
      AVAX: 'AVAX',
    };
    const quoteToken: QuoteToken = payload.quoteToken || quoteMap[chain] || 'SOL';
    const motif = MOTIFS[Math.floor(Math.random() * MOTIFS.length)];

    const links =
      chain === 'SOL'
        ? [
          { label: 'DexScreener', href: `https://dexscreener.com/solana/${ca}` },
          { label: 'Pump.fun', href: `https://pump.fun/coin/${ca}` },
          { label: 'Photon', href: `https://photon-sol.tinyastro.io/` },
        ]
        : chain === 'BSC'
          ? [
            { label: 'DexScreener', href: `https://dexscreener.com/bsc/${ca}` },
            { label: 'BscScan', href: `https://bscscan.com/token/${ca}` },
          ]
          : chain === 'ETH'
            ? [
              { label: 'DexScreener', href: `https://dexscreener.com/ethereum/${ca}` },
              { label: 'Etherscan', href: `https://etherscan.io/token/${ca}` },
            ]
            : chain === 'BASE'
              ? [
                { label: 'DexScreener', href: `https://dexscreener.com/base/${ca}` },
                { label: 'BaseScan', href: `https://basescan.org/token/${ca}` },
              ]
              : chain === 'AVAX'
                ? [
                  { label: 'DexScreener', href: `https://dexscreener.com/avalanche/${ca}` },
                  { label: 'Snowtrace', href: `https://snowtrace.io/token/${ca}` },
                ]
                : [
                  {
                    label: 'DexScreener',
                    href: `https://dexscreener.com/search?q=${encodeURIComponent(ca)}`,
                  },
                ];

    const sourceSubmissionId =
      typeof payload.sourceSubmissionId === 'string' && payload.sourceSubmissionId.trim()
        ? payload.sourceSubmissionId.trim()
        : null;
    if (sourceSubmissionId) {
      const subCheck = await verifySourceSubmissionForPublish(sourceSubmissionId);
      if (!subCheck.ok) {
        return err(
          subCheck.statusCode,
          'BAD_REQUEST',
          subCheck.message
        );
      }
    }

    const newRecord: AlphaRecord = {
      id: `${rawTicker.toLowerCase().replace(/[^a-z0-9]/g, '')}-${Date.now().toString(36)}`,
      name,
      ticker,
      chain,
      quoteToken,
      status: 'LIVE',
      statusLabel:
        publishStatus === 'DRAFT'
          ? 'DRAFT'
          : publishStatus === 'ARCHIVED'
          ? 'ARCHIVED'
          : pinned
          ? 'PRIORITY CALL'
          : 'LIVE CALL',
      category,
      allocationLabel: 'Allocation',
      allocation: '15.0 SOL',
      timer: { cycleMin: 90, phaseMin: 0 },
      risk,
      riskRewardRatio,
      stopLoss,
      takeProfits,
      pinned,
      pinnedAt: pinned ? new Date().toISOString() : null,
      callType,
      isMaxAlpha,
      destinations,
      publishStatus,
      publishedAt: publishStatus === 'PUBLISHED' ? nowIso : null,
      updatedAt: nowIso,
      logoUrl:
        typeof payload.logoUrl === 'string' && payload.logoUrl.trim().startsWith('http')
          ? payload.logoUrl.trim()
          : liveLogoUrl || undefined,
      entryMarketCap: formatCompactUsd(entryMcUsd),
      entryMarketCapUsd: entryMcUsd,
      minTier:
        callType === 'MAX_ALPHA' || callType === 'WATCHLIST' || isMaxAlpha || payload.minTier === 'PRO'
          ? 'PRO'
          : payload.minTier === 'LOCKED'
          ? 'LOCKED'
          : 'LAB_MEMBER',
      ca,
      links,
      summary:
        String(payload.summary || '').trim().slice(0, 500) ||
        `Admin trade call on ${chain}. Entry MC ${formatCompactUsd(entryMcUsd)} targeting ${multipliers
          .map((m) => `${m}x`)
          .join(' / ')}. Trade at your own risk.`,
      marketCap: formatCompactUsd(currentMcUsd),
      marketCapUsd: currentMcUsd,
      holderRewardsUsd: '—',
      holderRewardsRaw: 0,
      holderRewardsQuote: '—',
      holdersPaid: 0,
      volume24h:
        liveVolumeUsd !== null && liveVolumeUsd >= 0
          ? liveVolumeUsd === 0
            ? '$0'
            : formatCompactUsd(liveVolumeUsd)
          : String(payload.volume24h || '—'),
      netInflow24h: '—',
      change24hPct:
        liveChange24h !== null
          ? liveChange24h
          : typeof payload.change24hPct === 'number' && Number.isFinite(payload.change24hPct)
            ? payload.change24hPct
            : null,
      age: 'Just now',
      ageMinutes: 1,
      caller: String(payload.caller || '@TrenchLabsAdmin').trim().slice(0, 40),
      callerWinRate: '—',
      deployedVia: 'https://trenchlabshq.xyz',
      spotlightRank: pinned ? 1 : undefined,
      serialTag: payload.serialTag ? String(payload.serialTag).trim() : undefined,
      contributorAttribution:
        typeof payload.contributorAttribution === 'string' && payload.contributorAttribution.trim()
          ? payload.contributorAttribution.trim().slice(0, 48)
          : null,
      ...(sourceSubmissionId ? { sourceSubmissionId } : {}),
      lifecycleState: 'ACTIVE',
      lifecycleEvents: [
        {
          id: `init:${Date.now()}`,
          state: 'ACTIVE',
          at: new Date().toISOString(),
          note: publishStatus === 'PUBLISHED' ? 'Published' : 'Created',
          actor: 'ADMIN',
        },
      ],
      sparkline: [],
      art: {
        bgFrom: 'var(--graphite-800)',
        bgTo: 'var(--graphite-900)',
        accent: 'var(--mint-400)',
        secondary: 'var(--mint-300)',
        motif,
        badgeText: pinned ? 'PINNED CALL' : chain,
      },
    };

    const actualPublishStatus = resolvePublishStatus(newRecord);
    if (sourceSubmissionId && actualPublishStatus === 'PUBLISHED') {
      const intentRes = await recordPublicationIntent({
        submissionId: sourceSubmissionId,
        attemptId: crypto.randomUUID(),
        callId: newRecord.id,
      });
      if (!intentRes.ok) {
        return err(
          intentRes.statusCode,
          intentRes.statusCode === 409 ? 'CONFLICT' : 'BAD_REQUEST',
          intentRes.message
        );
      }
    }

    const saveRes = await withRegistryLock(async () => {
      const current = await loadCallsRegistry();
      if (sourceSubmissionId) {
        const duplicateSource = current.find(
          (c) => (c as { sourceSubmissionId?: string | null }).sourceSubmissionId === sourceSubmissionId
        );
        if (duplicateSource) {
          throw new ConflictError(
            `Submission ${sourceSubmissionId} has already been linked to Alpha call ${duplicateSource.id}.`
          );
        }
        const subCheck = await verifySourceSubmissionForPublish(sourceSubmissionId);
        if (!subCheck.ok) {
          if (subCheck.statusCode === 404) {
            throw new NotFoundError(subCheck.message);
          }
          throw new ConflictError(subCheck.message);
        }
      }
      if (!newRecord.serialTag) {
        newRecord.serialTag = `EXP${String(current.length + 1).padStart(2, '0')}`;
      }
      const updated = [newRecord, ...current];
      return await saveCallsRegistry(updated);
    });

    if (!saveRes.success) {
      return err(500, 'STORE_UNAVAILABLE', `Persistence failed: ${saveRes.error}`);
    }

    let reconciliationPending = false;
    if (sourceSubmissionId && actualPublishStatus === 'PUBLISHED') {
      try {
        await recordSubmissionReconcileMarker(sourceSubmissionId, newRecord.id);
        await finalizeSubmissionPublication({
          submissionId: sourceSubmissionId,
          callId: newRecord.id,
          adminWallet: ADMIN_WALLET,
        });
      } catch (finErr) {
        reconciliationPending = true;
        console.error('[Alphas POST] Submission provenance finalization failed after Alpha commit:', finErr);
      }
    }

    const updatedRegistry = await loadCallsRegistry();
    // Push to Telegram subscribers AFTER the response is sent (only when published, never for drafts).
    if (actualPublishStatus === 'PUBLISHED') {
      try {
        after(() =>
          notifyNewCall(newRecord, { registry: updatedRegistry }).catch((e) =>
            console.error('[TrenchLabs] Telegram fan-out failed:', e)
          )
        );
      } catch {
        // Fallback when invoked outside Next.js request async scope (e.g. direct route unit tests)
        void notifyNewCall(newRecord, { registry: updatedRegistry }).catch((e) =>
          console.error('[TrenchLabs] Telegram fan-out failed:', e)
        );
      }
    }

    return NextResponse.json(
      {
        ...(await buildAdminMutationAlphasResponse(ADMIN_WALLET, updatedRegistry)),
        ...(reconciliationPending
          ? {
              reconciliationPending: true,
              warning: 'Alpha call published; submission provenance reconciliation pending.',
            }
          : {}),
      },
      { headers: NO_STORE }
    );
  } catch (e) {
    if (e instanceof BadRequestError) {
      return err(400, 'BAD_REQUEST', e.message);
    }
    if (e instanceof ConflictError) {
      return err(409, 'CONFLICT', e.message);
    }
    if (e instanceof NotFoundError) {
      return err(404, 'BAD_REQUEST', e.message);
    }
    if (e instanceof SyntaxError) {
      return err(400, 'BAD_REQUEST', 'Malformed JSON request body');
    }
    return err(500, 'STORE_UNAVAILABLE', (e as Error).message || 'Persistence error');
  }
}

/** PATCH /api/alphas — Admin pins/unpins or updates a trade call (Cryptographically Verified, Request-Bound) */
export async function PATCH(req: NextRequest) {
  try {
    const adminLimit = await rateLimit(`admin:${clientIp(req)}`, 30, 60);
    if (!adminLimit.ok) return tooMany(adminLimit.retryAfter);
    const raw = await req.text();
    const auth = await verifyAdminAuth(req, raw);
    if (!auth.authorized) {
      return err(
        403,
        'UNAUTHORIZED_ADMIN',
        auth.error || `Only Master Admin (${ADMIN_WALLET}) with valid cryptographic signature is authorized.`
      );
    }

    const payload = JSON.parse(raw || '{}');
    const id = String(payload.id || '');
    if (!id) return err(400, 'BAD_REQUEST', 'Call id is required');

    const lockResult = await withRegistryLock(async () => {
      const registry = await loadCallsRegistry();
      const idx = registry.findIndex((r) => r.id === id);
      if (idx === -1) {
        throw new Error('Call not found');
      }

      const target = { ...registry[idx] };
      const wasPublished = resolvePublishStatus(target) === 'PUBLISHED';

      if (typeof payload.name === 'string' && payload.name.trim()) {
        target.name = payload.name.trim().slice(0, 64);
      }

      if (typeof payload.ticker === 'string' && payload.ticker.trim()) {
        target.ticker = payload.ticker.trim().startsWith('$')
          ? payload.ticker.trim().slice(0, 16)
          : `$${payload.ticker.trim().slice(0, 15)}`;
      }

      if (typeof payload.chain === 'string') {
        const c = payload.chain.toUpperCase() as Chain;
        if (VALID_CHAINS.includes(c)) {
          target.chain = c;
        }
      }

      if (typeof payload.ca === 'string' && payload.ca.trim()) {
        const newCa = payload.ca.trim();
        if (target.chain === 'SOL' && !isBase58Address(newCa)) {
          throw new Error('Invalid Solana token contract address format');
        }
        if (
          ['ETH', 'BASE', 'BSC', 'AVAX'].includes(target.chain) &&
          !/^0x[a-fA-F0-9]{40}$/.test(newCa)
        ) {
          throw new Error(`Invalid EVM token contract address for chain ${target.chain}`);
        }
        target.ca = newCa;
        // Regenerate default DEX links for new CA
        if (target.chain === 'SOL') {
          target.links = [
            { label: 'DexScreener', href: `https://dexscreener.com/solana/${newCa}` },
            { label: 'Pump.fun', href: `https://pump.fun/coin/${newCa}` },
            { label: 'Photon', href: 'https://photon-sol.tinyastro.io/' },
          ];
        } else if (target.chain === 'BSC') {
          target.links = [
            { label: 'DexScreener', href: `https://dexscreener.com/bsc/${newCa}` },
            { label: 'BscScan', href: `https://bscscan.com/token/${newCa}` },
          ];
        } else if (target.chain === 'ETH') {
          target.links = [
            { label: 'DexScreener', href: `https://dexscreener.com/ethereum/${newCa}` },
            { label: 'Etherscan', href: `https://etherscan.io/token/${newCa}` },
          ];
        } else if (target.chain === 'BASE') {
          target.links = [
            { label: 'DexScreener', href: `https://dexscreener.com/base/${newCa}` },
            { label: 'BaseScan', href: `https://basescan.org/token/${newCa}` },
          ];
        } else if (target.chain === 'AVAX') {
          target.links = [
            { label: 'DexScreener', href: `https://dexscreener.com/avalanche/${newCa}` },
            { label: 'Snowtrace', href: `https://snowtrace.io/token/${newCa}` },
          ];
        }
      }

      if (typeof payload.summary === 'string') {
        target.summary = payload.summary.trim().slice(0, 500);
      }

      if (typeof payload.logoUrl === 'string') {
        target.logoUrl = payload.logoUrl.trim() || undefined;
      }

      if (typeof payload.risk === 'number') {
        target.risk = Math.min(5, Math.max(1, payload.risk));
        target.riskRewardRatio = `Risk Lvl ${target.risk}/5`;
      }

      if (typeof payload.stopLoss === 'string' && payload.stopLoss.trim()) {
        const nextSl = payload.stopLoss.trim().slice(0, 32);
        if (nextSl.startsWith('+') || /^\+?\d+%\s*TP/i.test(nextSl)) {
          throw new Error('Stop loss cannot be a positive percentage target');
        }
        target.stopLoss = nextSl;
      }

      if (typeof payload.status === 'string') {
        const s = payload.status.toUpperCase();
        if (s === 'LIVE' || s === 'CLOSED') {
          target.status = s;
        }
      }

      if (typeof payload.statusLabel === 'string') {
        target.statusLabel = payload.statusLabel.trim().slice(0, 32);
      }

      if (typeof payload.allocation === 'string' && payload.allocation.trim()) {
        target.allocation = payload.allocation.trim().slice(0, 32);
      }

      if (typeof payload.pinned === 'boolean') {
        target.pinned = payload.pinned;
        target.pinnedAt = payload.pinned ? (target.pinnedAt || new Date().toISOString()) : null;
        target.statusLabel = payload.pinned ? 'PRIORITY CALL' : 'LIVE CALL';
      }

      if (payload.entryMarketCap || payload.entryMarketCapUsd) {
        const entryUsd = Number(payload.entryMarketCapUsd) > 0
          ? Number(payload.entryMarketCapUsd)
          : parseShorthandUsd(String(payload.entryMarketCap));
        if (entryUsd > 0) {
          target.entryMarketCapUsd = entryUsd;
          target.entryMarketCap = formatCompactUsd(entryUsd);
        }
      }

      if (payload.marketCap || payload.marketCapUsd) {
        const mcUsd = Number(payload.marketCapUsd) > 0
          ? Number(payload.marketCapUsd)
          : parseShorthandUsd(String(payload.marketCap));
        if (mcUsd > 0) {
          target.marketCapUsd = mcUsd;
          target.marketCap = formatCompactUsd(mcUsd);
        }
      }

      if (payload.takeProfitInput || Array.isArray(payload.multipliers)) {
        const rawMultipliers: number[] = Array.isArray(payload.multipliers)
          ? payload.multipliers.map((m: unknown) => Number(m)).filter((n: number) => n > 0)
          : String(payload.takeProfitInput || '')
            .split(/[,\s/]+/)
            .map((s) => parseFloat(s.replace(/x/i, '')))
            .filter((n) => Number.isFinite(n) && n > 0);
        if (rawMultipliers.length > 0) {
          target.takeProfits = buildTakeProfits(target.entryMarketCapUsd, target.marketCapUsd, rawMultipliers);
        }
      } else if (target.marketCapUsd > 0 && target.takeProfits) {
        target.takeProfits = target.takeProfits.map((tp) => ({
          ...tp,
          hit:
            tp.hit ||
            (target.entryMarketCapUsd > 0 &&
              target.marketCapUsd >= target.entryMarketCapUsd * tp.multiple),
        }));
      }

      if (typeof payload.toggleTpIndex === 'number') {
        const tpIdx = payload.toggleTpIndex;
        if (target.takeProfits[tpIdx]) {
          target.takeProfits = target.takeProfits.map((tp, i) =>
            i === tpIdx ? { ...tp, hit: !tp.hit } : tp
          );
        }
      }

      const nextDestinations = normalizeDestinations(payload.destinations);
      if (nextDestinations) {
        target.destinations = nextDestinations;
        if (nextDestinations.includes('MAX_ALPHA')) {
          target.callType = 'MAX_ALPHA';
          target.isMaxAlpha = true;
          target.minTier = 'PRO';
        } else {
          target.callType = 'ALPHA';
          target.isMaxAlpha = false;
          if (!payload.minTier) {
            target.minTier = 'LAB_MEMBER';
          }
        }
      } else if (typeof payload.callType === 'string') {
        const ct = payload.callType.toUpperCase() as CallType;
        if (ct === 'ALPHA' || ct === 'MAX_ALPHA' || ct === 'WATCHLIST') {
          target.callType = ct;
          if (ct === 'MAX_ALPHA') {
            target.isMaxAlpha = true;
            target.minTier = 'PRO';
            target.destinations = ['MAX_ALPHA'];
          } else if (ct === 'WATCHLIST') {
            target.isMaxAlpha = false;
            target.minTier = 'PRO';
            target.destinations = [];
          } else if (ct === 'ALPHA') {
            target.isMaxAlpha = false;
            target.destinations = ['ALPHA'];
            if (!payload.minTier) {
              target.minTier = 'LAB_MEMBER';
            }
          }
        }
      } else if (typeof payload.isMaxAlpha === 'boolean') {
        target.isMaxAlpha = payload.isMaxAlpha;
        if (payload.isMaxAlpha) {
          target.callType = 'MAX_ALPHA';
          target.minTier = 'PRO';
          target.destinations = resolveDestinations({ ...target, callType: 'MAX_ALPHA', isMaxAlpha: true });
        } else if (target.callType === 'MAX_ALPHA') {
          target.callType = 'ALPHA';
          target.minTier = 'LAB_MEMBER';
          target.destinations = ['ALPHA'];
        }
      }

      if (payload.minTier === 'PRO' || payload.minTier === 'LAB_MEMBER' || payload.minTier === 'LOCKED') {
        target.minTier = payload.minTier;
      }

      if (typeof payload.category === 'string') {
        const cat = payload.category.trim().toUpperCase() as AlphaCategory;
        if (VALID_CATEGORIES.includes(cat)) {
          target.category = cat;
        }
      }

      if (typeof payload.caller === 'string' && payload.caller.trim()) {
        target.caller = payload.caller.trim().slice(0, 40);
      }

      if (typeof payload.serialTag === 'string' && payload.serialTag.trim()) {
        target.serialTag = payload.serialTag.trim().slice(0, 16);
      }

      if (
        payload.outcome === 'PROFIT' ||
        payload.outcome === 'LOSS' ||
        payload.outcome === 'PENDING'
      ) {
        target.outcome = payload.outcome;
      }

      if (typeof payload.contributorAttribution === 'string') {
        target.contributorAttribution = payload.contributorAttribution.trim().slice(0, 48) || null;
      }

      const validLifecycleStates: AlphaLifecycleState[] = [
        'ACTIVE',
        'TP_PARTIAL',
        'CLOSED_PROFIT',
        'CLOSED_LOSS',
        'INVALIDATED',
      ];
      const requestedLifecycle =
        typeof payload.lifecycleState === 'string' &&
        validLifecycleStates.includes(payload.lifecycleState.toUpperCase() as AlphaLifecycleState)
          ? (payload.lifecycleState.toUpperCase() as AlphaLifecycleState)
          : undefined;
      const nextLifecycleState =
        requestedLifecycle ??
        deriveLifecycleState({
          outcome: target.outcome,
          status: target.status,
          takeProfits: target.takeProfits,
        });
      const prevLifecycleState = deriveLifecycleState(registry[idx]);
      if (
        requestedLifecycle ||
        nextLifecycleState !== prevLifecycleState ||
        typeof payload.toggleTpIndex === 'number' ||
        payload.outcome !== undefined
      ) {
        target.lifecycleState = nextLifecycleState;
        target.lifecycleEvents = appendAlphaLifecycleEvent(
          target,
          nextLifecycleState,
          typeof payload.lifecycleNote === 'string' && payload.lifecycleNote.trim()
            ? payload.lifecycleNote.trim().slice(0, 140)
            : undefined,
          'ADMIN'
        );
      }

      let nextPubStatus: PublicationStatus | undefined = undefined;
      if (payload.publishStatus !== undefined) {
        nextPubStatus = normalizePublishStatus(payload.publishStatus);
        if (!nextPubStatus) {
          throw new BadRequestError(
            'Invalid publishStatus; expected PUBLISHED, DRAFT, or ARCHIVED'
          );
        }
      }
      let newlyPublished: AlphaRecord | null = null;
      if (nextPubStatus) {
        target.publishStatus = nextPubStatus;
        if (nextPubStatus === 'PUBLISHED') {
          if (!wasPublished && target.sourceSubmissionId) {
            const conflictingPublished = registry.find(
              (c) =>
                c.id !== target.id &&
                (c as { sourceSubmissionId?: string | null }).sourceSubmissionId ===
                  target.sourceSubmissionId &&
                resolvePublishStatus(c) === 'PUBLISHED'
            );
            if (conflictingPublished) {
              throw new ConflictError(
                `Submission ${target.sourceSubmissionId} has already been published as ${conflictingPublished.id}.`
              );
            }
            const subCheck = await verifySourceSubmissionForPublish(target.sourceSubmissionId);
            if (!subCheck.ok) {
              if (subCheck.statusCode === 404) throw new NotFoundError(subCheck.message);
              throw new ConflictError(subCheck.message);
            }
            const intentRes = await recordPublicationIntent({
              submissionId: target.sourceSubmissionId,
              attemptId: crypto.randomUUID(),
              callId: target.id,
            });
            if (!intentRes.ok) {
              if (intentRes.statusCode === 404) throw new NotFoundError(intentRes.message);
              throw new ConflictError(intentRes.message);
            }
          }
          if (!target.publishedAt) target.publishedAt = new Date().toISOString();
          if (!payload.statusLabel) {
            target.statusLabel = target.pinned ? 'PRIORITY CALL' : 'LIVE CALL';
          }
          if (!wasPublished) {
            newlyPublished = target;
          }
        } else if (nextPubStatus === 'DRAFT' && !payload.statusLabel) {
          target.statusLabel = 'DRAFT';
        } else if (nextPubStatus === 'ARCHIVED' && !payload.statusLabel) {
          target.statusLabel = 'ARCHIVED';
        }
      }
      target.updatedAt = new Date().toISOString();

      registry[idx] = target;
      const saveRes = await saveCallsRegistry(registry);
      return { saveRes, newlyPublished };
    });

    if (!lockResult.saveRes.success) {
      return err(500, 'STORE_UNAVAILABLE', `Persistence failed: ${lockResult.saveRes.error}`);
    }

    let reconciliationPending = false;
    const updatedRegistry = await loadCallsRegistry();
    if (lockResult.newlyPublished) {
      const recordToNotify = lockResult.newlyPublished;
      if (recordToNotify.sourceSubmissionId) {
        try {
          await recordSubmissionReconcileMarker(recordToNotify.sourceSubmissionId, recordToNotify.id);
          await finalizeSubmissionPublication({
            submissionId: recordToNotify.sourceSubmissionId,
            callId: recordToNotify.id,
            adminWallet: ADMIN_WALLET,
          });
        } catch (finErr) {
          reconciliationPending = true;
          console.error('[Alphas PATCH/PUT] Submission provenance finalization failed after commit:', finErr);
        }
      }
      try {
        after(() =>
          notifyNewCall(recordToNotify, { registry: updatedRegistry }).catch((e) =>
            console.error('[TrenchLabs] Telegram fan-out failed:', e)
          )
        );
      } catch {
        void notifyNewCall(recordToNotify, { registry: updatedRegistry }).catch((e) =>
          console.error('[TrenchLabs] Telegram fan-out failed:', e)
        );
      }
    }

    return NextResponse.json(
      {
        ...(await buildAdminMutationAlphasResponse(ADMIN_WALLET, updatedRegistry)),
        ...(reconciliationPending
          ? {
              reconciliationPending: true,
              warning: 'Alpha call published; submission provenance reconciliation pending.',
            }
          : {}),
      },
      { headers: NO_STORE }
    );
  } catch (e) {
    if (e instanceof BadRequestError) {
      return err(400, 'BAD_REQUEST', e.message);
    }
    if (e instanceof ConflictError) {
      return err(409, 'CONFLICT', e.message);
    }
    if (e instanceof NotFoundError) {
      return err(404, 'BAD_REQUEST', e.message);
    }
    if (e instanceof SyntaxError) {
      return err(400, 'BAD_REQUEST', 'Malformed JSON request body');
    }
    return err(500, 'STORE_UNAVAILABLE', (e as Error).message || 'Invalid PATCH payload');
  }
}

export const PUT = PATCH;

/** DELETE /api/alphas — Admin deletes a trade call (Cryptographically Verified, Request-Bound) */
export async function DELETE(req: NextRequest) {
  try {
    const adminLimit = await rateLimit(`admin:${clientIp(req)}`, 30, 60);
    if (!adminLimit.ok) return tooMany(adminLimit.retryAfter);
    const raw = await req.text();
    const auth = await verifyAdminAuth(req, raw);
    if (!auth.authorized) {
      return err(
        403,
        'UNAUTHORIZED_ADMIN',
        auth.error || `Only Master Admin (${ADMIN_WALLET}) with valid cryptographic signature is authorized.`
      );
    }

    const { searchParams } = req.nextUrl;
    const id = searchParams.get('id');
    if (!id) return err(400, 'BAD_REQUEST', 'Provide ?id=');

    const saveRes = await withRegistryLock(async () => {
      const registry = await loadCallsRegistry();
      const filtered = registry.filter((r) => r.id !== id);
      return await saveCallsRegistry(filtered);
    });

    if (!saveRes.success) {
      return err(500, 'STORE_UNAVAILABLE', `Persistence failed: ${saveRes.error}`);
    }

    const updatedRegistry = await loadCallsRegistry();
    return NextResponse.json(
      await buildAdminMutationAlphasResponse(ADMIN_WALLET, updatedRegistry),
      { headers: NO_STORE }
    );
  } catch (e) {
    return err(400, 'BAD_REQUEST', (e as Error).message || 'Delete failed');
  }
}
