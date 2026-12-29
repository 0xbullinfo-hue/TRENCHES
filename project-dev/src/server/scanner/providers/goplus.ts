import { classifyEvmHolders, EVM_BURN_ADDRESSES } from '@/lib/scanner/holders';
import {
  normalizeGoPlusRatioPercent,
  normalizeGoPlusTax,
  parseStrictFiniteNumber,
} from '@/lib/scanner/normalizers';
import {
  goPlusTokenSecurityResponseSchema,
  parseNonNegativeNumber,
  parseProviderFlag,
} from '@/lib/scanner/schemas';
import {
  SCANNER_CHAIN_SPECS,
  type EvmGoPlusObservations,
  type LpScopeState,
  type ProviderOutcome,
  type ScannerChain,
} from '@/lib/scanner/types';
import {
  fetchValidatedProviderJson,
  recordProviderRateLimit,
  type ProviderHttpDeps,
} from './http';

const GOPLUS_BASE = 'https://api.gopluslabs.io/api/v1/token_security';
const CLMM_DEX_PATTERN = /\b(v3|v4|clmm|concentrated|aerodrome|velodrome)\b|_(v3|v4|cl)/i;
const BURN_TAG_PATTERN = /\b(burn|burned|dead|null\s*address|black\s*hole)\b/i;

export interface GoPlusAdapterDeps extends ProviderHttpDeps {
  primaryPairAddress?: string | null;
  dexId?: string | null;
}

/**
 * Fetches verified EVM contract security observations from GoPlus (`/api/v1/token_security/{chain_id}`).
 * Supports Ethereum (1), BNB Chain (56), and Base (8453) only. Never called for Solana.
 */
export async function fetchGoPlusTokenSecurity(
  chain: ScannerChain,
  contractAddress: string,
  deps: GoPlusAdapterDeps = {}
): Promise<ProviderOutcome<EvmGoPlusObservations>> {
  if (chain === 'SOLANA') {
    return { status: 'unavailable', reason: 'GoPlus scanner adapter supports EVM only' };
  }

  const spec = SCANNER_CHAIN_SPECS[chain];
  if (!spec.goPlusChainId) {
    return { status: 'unavailable', reason: `Unsupported GoPlus chain: ${chain}` };
  }

  const normalizedCa = contractAddress.trim().toLowerCase();
  const env = deps.env ?? process.env;
  const apiKey = env.GOPLUS_API_KEY?.trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const url = `${GOPLUS_BASE}/${spec.goPlusChainId}?contract_addresses=${encodeURIComponent(normalizedCa)}`;
  const outcome = await fetchValidatedProviderJson(
    'goplus',
    url,
    goPlusTokenSecurityResponseSchema,
    { headers, deps }
  );

  if (outcome.status !== 'ok') return outcome;

  if (outcome.data.code !== 1) {
    if (outcome.data.code === 4029 || outcome.data.code === 429) {
      const retryAfter = await recordProviderRateLimit('goplus', null, deps);
      return { status: 'rate_limited', retryAfter };
    }
    return { status: 'http_error', statusCode: outcome.data.code };
  }

  const resultMap = outcome.data.result;
  if (!resultMap) {
    return { status: 'no_match' };
  }

  const matchedKey = Object.keys(resultMap).find(
    (k) => k.trim().toLowerCase() === normalizedCa
  );
  if (!matchedKey) {
    return { status: 'no_match' };
  }

  const entry = resultMap[matchedKey];

  // Classify complete native GoPlus sample (up to 10 entries) without backfilling
  const holderSummary = classifyEvmHolders(entry.holders, {
    primaryPairAddress: deps.primaryPairAddress ?? null,
  });
  const topHoldersPct = holderSummary.top10RetainedPct;

  // Tax normalization (strict [0, 1] ratio -> [0, 100]%)
  const buyTax = normalizeGoPlusTax(entry.buy_tax);
  const sellTax = normalizeGoPlusTax(entry.sell_tax);

  // LP lock/burn aggregation & CLMM empty-LP detection
  const dexId = typeof deps.dexId === 'string' ? deps.dexId.trim() : '';
  const isClmmDex = dexId !== '' && CLMM_DEX_PATTERN.test(dexId);
  const rawLpHolders = Array.isArray(entry.lp_holders) ? entry.lp_holders : null;
  const lpEmptyOnClmm = isClmmDex && rawLpHolders !== null && rawLpHolders.length === 0;

  let lpLockedPct: number | null = null;
  let lpLockExpiryTimestamp: number | null = null;
  const nowSec = Math.floor((deps.now ?? Date.now)() / 1000);
  if (rawLpHolders && rawLpHolders.length > 0) {
    let hasMalformedOrConflictingLp = false;
    const seenLpHolders = new Map<string, { lockedOrBurned: boolean | null; pct: number | null }>();
    const parsedLp: Array<{ lockedOrBurned: boolean | null; pct: number | null }> = [];

    for (const h of rawLpHolders) {
      const addr = typeof h.address === 'string' ? h.address.trim().toLowerCase() : '';
      const tag = typeof h.tag === 'string' ? h.tag.trim() : '';
      const isBurn = EVM_BURN_ADDRESSES.has(addr) || BURN_TAG_PATTERN.test(tag);
      const lockedFlag = parseProviderFlag(h.is_locked);
      const pct = normalizeGoPlusRatioPercent(h.percent);
      if (h.percent !== undefined && h.percent !== null && pct === null) {
        hasMalformedOrConflictingLp = true;
      }

      let maxEndTimeForHolder: number | null = null;
      if (Array.isArray(h.locked_detail)) {
        for (const d of h.locked_detail) {
          const end = parseStrictFiniteNumber(d?.end_time);
          if (end !== null && end > 0) {
            if (maxEndTimeForHolder === null || end > maxEndTimeForHolder) {
              maxEndTimeForHolder = end;
            }
            if (lpLockExpiryTimestamp === null || end < lpLockExpiryTimestamp) {
              lpLockExpiryTimestamp = end;
            }
          }
        }
      }

      // Expired non-burn LP locks are no longer locked.
      const expiredNonBurn =
        !isBurn && maxEndTimeForHolder !== null && maxEndTimeForHolder <= nowSec;
      const lockedOrBurned = isBurn
        ? true
        : expiredNonBurn
          ? false
          : lockedFlag;

      const dedupKey = addr ? `${addr}:${maxEndTimeForHolder ?? 'none'}` : '';
      if (dedupKey) {
        const prev = seenLpHolders.get(dedupKey);
        if (prev) {
          if (
            (prev.pct !== null && pct !== null && Math.abs(prev.pct - pct) > 0.0001) ||
            (prev.lockedOrBurned !== null &&
              lockedOrBurned !== null &&
              prev.lockedOrBurned !== lockedOrBurned)
          ) {
            hasMalformedOrConflictingLp = true;
          }
          continue;
        }
        seenLpHolders.set(dedupKey, { lockedOrBurned, pct });
      }

      if (lockedOrBurned !== null && pct !== null) {
        parsedLp.push({ lockedOrBurned, pct });
      }
    }

    if (!hasMalformedOrConflictingLp && parsedLp.length > 0) {
      const totalLocked = parsedLp
        .filter((x) => x.lockedOrBurned === true)
        .reduce((acc, x) => acc + (x.pct ?? 0), 0);
      lpLockedPct = totalLocked <= 101 ? Number(Math.min(100, totalLocked).toFixed(4)) : null;
    }
  }

  const lpScopeState: LpScopeState =
    !lpEmptyOnClmm && lpLockedPct !== null ? 'exact_primary_match' : 'unavailable';

  const ownerAddress =
    typeof entry.owner_address === 'string' && entry.owner_address.trim()
      ? entry.owner_address.trim().toLowerCase()
      : null;

  const creatorAddress =
    typeof entry.creator_address === 'string' && entry.creator_address.trim()
      ? entry.creator_address.trim().toLowerCase()
      : null;

  return {
    status: 'ok',
    fetchedAt: outcome.fetchedAt,
    data: {
      chain,
      chainId: spec.goPlusChainId,
      contractAddress: normalizedCa,
      tokenName:
        typeof entry.token_name === 'string' && entry.token_name.trim()
          ? entry.token_name.trim()
          : null,
      tokenSymbol:
        typeof entry.token_symbol === 'string' && entry.token_symbol.trim()
          ? entry.token_symbol.trim()
          : null,
      isOpenSource: parseProviderFlag(entry.is_open_source),
      isProxy: parseProviderFlag(entry.is_proxy),
      isMintable: parseProviderFlag(entry.is_mintable),
      canTakeBackOwnership: parseProviderFlag(entry.can_take_back_ownership),
      ownerChangeBalance: parseProviderFlag(entry.owner_change_balance),
      hiddenOwner: parseProviderFlag(entry.hidden_owner),
      selfdestruct: parseProviderFlag(entry.selfdestruct),
      externalCall: parseProviderFlag(entry.external_call),
      isHoneypot: parseProviderFlag(entry.is_honeypot),
      isBlacklisted: parseProviderFlag(entry.is_blacklisted),
      isWhitelisted: parseProviderFlag(entry.is_whitelisted),
      buyTaxPct: buyTax.status === 'verified' ? buyTax.percent : null,
      sellTaxPct: sellTax.status === 'verified' ? sellTax.percent : null,
      ownerAddress,
      creatorAddress,
      ownerPercent: normalizeGoPlusRatioPercent(entry.owner_percent),
      creatorPercent: normalizeGoPlusRatioPercent(entry.creator_percent),
      holderCount: parseNonNegativeNumber(entry.holder_count),
      topHoldersPct,
      lpHolderCount: parseNonNegativeNumber(entry.lp_holder_count),
      lpLockedPct,
      // Additive Stage 3.2.8 evidence fields
      buyTax,
      sellTax,
      transferPausable: parseProviderFlag(entry.transfer_pausable),
      slippageModifiable: parseProviderFlag(entry.slippage_modifiable),
      antiWhaleModifiable: parseProviderFlag(entry.anti_whale_modifiable),
      cannotBuy: parseProviderFlag(entry.cannot_buy),
      cannotSellAll: parseProviderFlag(entry.cannot_sell_all),
      tradingCooldown: parseProviderFlag(entry.trading_cooldown),
      isAntiWhale: parseProviderFlag(entry.is_anti_whale),
      holderSummary,
      lpScopeState,
      lpLockExpiryTimestamp,
      lpEmptyOnClmm,
    },
  };
}
