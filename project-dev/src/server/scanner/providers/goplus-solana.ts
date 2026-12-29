import { classifySolanaHolders, type RawSolanaHolderInput } from '@/lib/scanner/holders';
import {
  normalizeGoPlusRatioPercent,
  parseStrictNonNegativeAmount,
} from '@/lib/scanner/normalizers';
import {
  goPlusSolanaTokenSecurityResponseSchema,
  parseNonNegativeNumber,
  parsePositiveNumber,
  parseProviderFlag,
} from '@/lib/scanner/schemas';
import type {
  CreatorExposureState,
  LpScopeState,
  ProviderOutcome,
  ScannerChain,
  SolanaRugCheckObservations,
  SolanaTransferFeeState,
} from '@/lib/scanner/types';
import {
  fetchValidatedProviderJson,
  recordProviderRateLimit,
  type ProviderHttpDeps,
} from './http';

const GOPLUS_SOLANA_BASE = 'https://api.gopluslabs.io/api/v1/solana/token_security';

export interface GoPlusSolanaAdapterDeps extends ProviderHttpDeps {
  /** Verified primary liquidity pool address (e.g., from DexScreener pairAddress) when available. */
  primaryPairAddress?: string | null;
}

function parseBurnPercent(raw: unknown): number | null {
  const n = parseNonNegativeNumber(raw);
  if (n === null || n > 100) return null;
  return Number(n.toFixed(4));
}

function extractAuthorityFlag(
  block: { status?: string | number | boolean | null; authority?: unknown[] | string | null } | null | undefined
): boolean | null {
  if (!block || typeof block !== 'object') return null;
  const flag = parseProviderFlag(block.status);
  if (flag === false && Array.isArray(block.authority) && block.authority.length > 0) {
    return null;
  }
  return flag;
}

/**
 * Fallback Solana token safety adapter backed by GoPlus (`/api/v1/solana/token_security`).
 * Invoked ONLY when primary RugCheck fails (e.g. oversized, timeout, rate-limited, unavailable).
 * Maps strictly verified fields and leaves unverified RugCheck-specific signals
 * (insider networks, bundler metrics, risk flags, transfer fees) explicitly null/missing so the
 * analyzer never fabricates safe scores.
 */
export async function fetchGoPlusSolanaSecurity(
  chain: ScannerChain,
  mintAddress: string,
  deps: GoPlusSolanaAdapterDeps = {}
): Promise<ProviderOutcome<SolanaRugCheckObservations>> {
  if (chain !== 'SOLANA') {
    return { status: 'unavailable', reason: 'GoPlus Solana adapter supports Solana only' };
  }

  const trimmedMint = mintAddress.trim();
  const env = deps.env ?? process.env;
  const apiKey = env.GOPLUS_API_KEY?.trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const url = `${GOPLUS_SOLANA_BASE}?contract_addresses=${encodeURIComponent(trimmedMint)}`;
  const outcome = await fetchValidatedProviderJson(
    'goplus_solana',
    url,
    goPlusSolanaTokenSecurityResponseSchema,
    { headers, deps }
  );

  if (outcome.status !== 'ok') return outcome;

  if (outcome.data.code !== 1) {
    if (outcome.data.code === 4029 || outcome.data.code === 429) {
      const retryAfter = await recordProviderRateLimit('goplus_solana', null, deps);
      return { status: 'rate_limited', retryAfter };
    }
    return { status: 'http_error', statusCode: outcome.data.code };
  }

  const resultMap = outcome.data.result;
  if (!resultMap) {
    return { status: 'no_match' };
  }

  // Solana Base58 mints are case-sensitive.
  const entry = resultMap[trimmedMint];
  if (!entry) {
    return { status: 'no_match' };
  }

  const rawEntryObj = entry as Record<string, unknown>;
  for (const idField of ['mint', 'token_address', 'contract_address'] as const) {
    const val = rawEntryObj[idField];
    if (typeof val === 'string' && val.trim() && val.trim() !== trimmedMint) {
      return { status: 'malformed' };
    }
  }

  const marketPubkeys = new Set<string>();
  const marketTypes: string[] = [];
  let totalMarketLiquidityUsd: number | null = null;
  let primaryPoolLpLockedPct: number | null = null;
  let matchedPrimaryMarketLiquidityUsd: number | null = null;
  let lpScopeState: LpScopeState = 'unavailable';

  const expectedPair = deps.primaryPairAddress?.trim() || null;

  if (Array.isArray(entry.dex) && entry.dex.length > 0) {
    let liqSum = 0;
    let liqCount = 0;
    let matchedPrimary = false;
    let primaryPoolConflicted = false;
    const seenPoolIds = new Map<string, { tvl: number | null; burnPct: number | null }>();

    for (const d of entry.dex) {
      const id = typeof d.id === 'string' && d.id.trim() ? d.id.trim() : null;
      if (id) marketPubkeys.add(id);

      const dexName = typeof d.dex_name === 'string' && d.dex_name.trim() ? d.dex_name.trim() : null;
      const dexType = typeof d.type === 'string' && d.type.trim() ? d.type.trim() : null;
      if (dexName) marketTypes.push(dexName);
      else if (dexType) marketTypes.push(dexType);

      const tvl = parsePositiveNumber(d.tvl);
      const burnPct = parseBurnPercent(d.burn_percent);

      if (id && seenPoolIds.has(id)) {
        const prev = seenPoolIds.get(id)!;
        const tvlConflict =
          prev.tvl !== null &&
          tvl !== null &&
          Math.abs(prev.tvl - tvl) > Math.max(10_000, Math.max(prev.tvl, tvl) * 0.5);
        const burnConflict =
          prev.burnPct !== null && burnPct !== null && Math.abs(prev.burnPct - burnPct) > 0.5;
        if (expectedPair && id === expectedPair && (tvlConflict || burnConflict)) {
          primaryPoolConflicted = true;
        }
        // Skip duplicate pool IDs so totalMarketLiquidityUsd is never double-counted
        continue;
      }
      if (id) {
        seenPoolIds.set(id, { tvl, burnPct });
      }

      if (tvl !== null) {
        liqSum += tvl;
        liqCount += 1;
      }

      if (expectedPair && id === expectedPair) {
        matchedPrimary = true;
        matchedPrimaryMarketLiquidityUsd = tvl;
        primaryPoolLpLockedPct = burnPct;
        lpScopeState = primaryPoolLpLockedPct !== null ? 'exact_primary_match' : 'unavailable';
      }
    }

    if (primaryPoolConflicted) {
      matchedPrimaryMarketLiquidityUsd = null;
      primaryPoolLpLockedPct = null;
      lpScopeState = 'unmatched';
    }

    if (liqCount > 0) {
      totalMarketLiquidityUsd = Number(liqSum.toFixed(2));
    }
    if (expectedPair && !matchedPrimary) {
      lpScopeState = 'unmatched';
    }
  }

  const normalizedHolders: RawSolanaHolderInput[] | null = Array.isArray(entry.holders)
    ? entry.holders.map((h) => {
        const pctRatio = normalizeGoPlusRatioPercent(h.percent);
        return {
          owner: typeof h.account === 'string' && h.account.trim() ? h.account.trim() : undefined,
          address:
            typeof h.token_account === 'string' && h.token_account.trim()
              ? h.token_account.trim()
              : undefined,
          pct: pctRatio,
          isLocked: parseProviderFlag(h.is_locked),
          label: typeof h.tag === 'string' && h.tag.trim() ? h.tag.trim() : null,
        };
      })
    : null;

  const holderSummary = classifySolanaHolders(normalizedHolders, {
    marketPubkeys,
  });

  const creatorAddress =
    Array.isArray(entry.creators) &&
    entry.creators.length > 0 &&
    typeof entry.creators[0]?.address === 'string' &&
    entry.creators[0].address.trim()
      ? entry.creators[0].address.trim()
      : null;

  let creatorHoldingPct: number | null = null;
  let creatorState: CreatorExposureState = 'unavailable';
  if (creatorAddress && Array.isArray(normalizedHolders)) {
    const match = normalizedHolders.find(
      (h) => h.owner === creatorAddress || h.address === creatorAddress
    );
    if (match && typeof match.pct === 'number' && Number.isFinite(match.pct)) {
      creatorHoldingPct = match.pct;
      creatorState = 'verified_known';
    }
  }

  let transferFeeState: SolanaTransferFeeState = 'unavailable';
  let transferFeePct: number | null = null;
  let transferFeeMaxFee: string | null = null;
  const transferFeeAuthorityMutable = extractAuthorityFlag(entry.transfer_fee_upgradable);

  const currentFeeRate = entry.transfer_fee?.current_fee_rate;
  if (currentFeeRate && typeof currentFeeRate === 'object') {
    const parsedPct = normalizeGoPlusRatioPercent(currentFeeRate.fee_rate);
    const parsedMaxFee =
      currentFeeRate.maximum_fee !== undefined && currentFeeRate.maximum_fee !== null
        ? parseStrictNonNegativeAmount(currentFeeRate.maximum_fee)
        : null;
    if (parsedPct === null) {
      transferFeeState = 'malformed';
    } else {
      transferFeeState = 'enabled';
      transferFeePct = parsedPct;
      transferFeeMaxFee = parsedMaxFee !== null ? parsedMaxFee.toString() : null;
    }
  }

  return {
    status: 'ok',
    fetchedAt: outcome.fetchedAt,
    data: {
      mint: trimmedMint,
      mintAuthorityPresent: extractAuthorityFlag(entry.mintable),
      freezeAuthorityPresent: extractAuthorityFlag(entry.freezable),
      creatorAddress,
      creatorHoldingPct,
      transferFeePct,
      totalHolders: parseNonNegativeNumber(entry.holder_count),
      topHoldersPct: holderSummary.top10RetainedPct,
      lpLockedPct: primaryPoolLpLockedPct,
      totalMarketLiquidityUsd,
      insiderNetworksDetected: null,
      bundlerHolderCount: null,
      bundlerHoldingPct: null,
      marketTypes: Array.from(new Set(marketTypes)),
      launchpadName: null,
      launchpadPlatform: null,
      risks: [],
      lpScopeState,
      primaryPoolLpLockedPct,
      fallbackPoolLpLockedPct: null,
      matchedPrimaryMarketLiquidityUsd,
      holderSummary,
      creatorState,
      creatorUpperBoundPct: null,
      transferFeeState,
      transferFeeMaxFee,
      transferFeeAuthorityMutable,
      tokenProgram: null,
      unknownRisks: [],
      riskEvidence: {
        state: 'missing',
        items: [],
        totalObserved: null,
        retainedCount: 0,
        rejectedCount: 0,
        truncated: false,
      },
      reportSource: 'goplus_solana_fallback',
    },
  };
}
