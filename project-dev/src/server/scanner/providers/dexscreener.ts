import { validateAndNormalizeSubmissionCa } from '@/lib/chains';
import {
  dexScreenerOrdersResponseSchema,
  dexScreenerPairsResponseSchema,
  parseFiniteNumber,
  parseNonNegativeNumber,
  parsePositiveNumber,
  safeHttpsUrl,
  type RawDexScreenerPair,
} from '@/lib/scanner/schemas';
import {
  DEX_SLUG_TO_SCANNER_CHAIN,
  SCANNER_CHAIN_SPECS,
  type DexScreenerMarketSnapshot,
  type DexScreenerPaidStatus,
  type ProviderOutcome,
  type ScannerChain,
} from '@/lib/scanner/types';
import { fetchValidatedProviderJson, type ProviderHttpDeps } from './http';

const DEXSCREENER_TOKENS_BASE = 'https://api.dexscreener.com/latest/dex/tokens';
const DEXSCREENER_PAIRS_BASE = 'https://api.dexscreener.com/latest/dex/pairs';
const DEXSCREENER_ORDERS_BASE = 'https://api.dexscreener.com/orders/v1';
const MIN_VALID_PAIR_CREATED_AT_MS = 1_420_070_400_000; // 2015-01-01T00:00:00.000Z

export function addressesEqualForChain(chain: ScannerChain, a: string, b: string): boolean {
  if (chain === 'SOLANA') {
    return a.trim() === b.trim();
  }
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function normalizeAddressForChain(chain: ScannerChain, addr: string): string {
  const trimmed = addr.trim();
  return chain === 'SOLANA' ? trimmed : trimmed.toLowerCase();
}

/**
 * Converts a validated DexScreener pair into the canonical scanner market snapshot.
 * Missing or invalid numeric fields remain `null` — never coerced to 0.
 */
export function toDexScreenerMarketSnapshot(
  pair: RawDexScreenerPair,
  chain: ScannerChain,
  nowMs: number = Date.now()
): DexScreenerMarketSnapshot {
  const spec = SCANNER_CHAIN_SPECS[chain];

  let pairCreatedAt: string | null = null;
  let pairAgeSeconds: number | null = null;
  const createdMs = parsePositiveNumber(pair.pairCreatedAt);
  if (
    createdMs !== null &&
    createdMs >= MIN_VALID_PAIR_CREATED_AT_MS &&
    createdMs <= nowMs + 60_000
  ) {
    pairCreatedAt = new Date(createdMs).toISOString();
    pairAgeSeconds = Math.max(0, Math.floor((nowMs - createdMs) / 1000));
  }

  const websites: string[] = [];
  if (Array.isArray(pair.info?.websites)) {
    for (const w of pair.info.websites) {
      const clean = safeHttpsUrl(w?.url);
      if (clean) websites.push(clean);
      if (websites.length >= 4) break;
    }
  }

  const socials: Array<{ type: string; url: string }> = [];
  if (Array.isArray(pair.info?.socials)) {
    for (const s of pair.info.socials) {
      const clean = safeHttpsUrl(s?.url);
      if (clean && typeof s?.type === 'string' && s.type.trim()) {
        socials.push({ type: s.type.trim().toLowerCase(), url: clean });
      }
      if (socials.length >= 6) break;
    }
  }

  return {
    chain,
    dexScreenerSlug: spec.dexScreenerSlug,
    tokenAddress: normalizeAddressForChain(chain, pair.baseToken.address),
    pairAddress: normalizeAddressForChain(chain, pair.pairAddress),
    pairUrl: safeHttpsUrl(pair.url, 'dexscreener.com'),
    dexId: typeof pair.dexId === 'string' && pair.dexId.trim() ? pair.dexId.trim() : null,
    name:
      typeof pair.baseToken.name === 'string' && pair.baseToken.name.trim()
        ? pair.baseToken.name.trim()
        : null,
    symbol:
      typeof pair.baseToken.symbol === 'string' && pair.baseToken.symbol.trim()
        ? pair.baseToken.symbol.trim()
        : null,
    quoteAddress: pair.quoteToken?.address
      ? normalizeAddressForChain(chain, pair.quoteToken.address)
      : null,
    quoteSymbol:
      typeof pair.quoteToken?.symbol === 'string' && pair.quoteToken.symbol.trim()
        ? pair.quoteToken.symbol.trim()
        : null,
    priceUsd: parsePositiveNumber(pair.priceUsd),
    liquidityUsd: pair.liquidity ? parseNonNegativeNumber(pair.liquidity.usd) : null,
    marketCapUsd: parsePositiveNumber(pair.marketCap),
    fdvUsd: parsePositiveNumber(pair.fdv),
    volume24hUsd: pair.volume ? parseNonNegativeNumber(pair.volume.h24) : null,
    priceChange24hPct: pair.priceChange ? parseFiniteNumber(pair.priceChange.h24) : null,
    pairCreatedAt,
    pairAgeSeconds,
    imageUrl: pair.info ? safeHttpsUrl(pair.info.imageUrl) : null,
    websites,
    socials,
  };
}

export interface SupportedPairEntry {
  chain: ScannerChain;
  rawPair: RawDexScreenerPair;
  liquidityUsd: number | null;
}

/**
 * Filters DexScreener pairs strictly to supported networks and exact `baseToken.address` matches.
 * Deduplicates duplicate `(chain, pairAddress)` entries so repeated records cannot inflate aggregate liquidity,
 * and flags materially contradictory liquidity values on duplicate pair IDs.
 */
export function filterSupportedBaseTokenPairs(
  rawPairs: RawDexScreenerPair[],
  tokenAddress: string,
  expectedChain?: ScannerChain | null
): {
  supported: SupportedPairEntry[];
  unsupportedChainsFound: string[];
  duplicatePairConflict: boolean;
} {
  const byCanonicalPair = new Map<string, SupportedPairEntry>();
  const unsupportedSet = new Set<string>();
  let duplicatePairConflict = false;

  for (const pair of rawPairs) {
    const slug = pair.chainId.trim().toLowerCase();
    const mappedChain = DEX_SLUG_TO_SCANNER_CHAIN[slug];
    if (!mappedChain) {
      unsupportedSet.add(slug);
      continue;
    }
    if (expectedChain && mappedChain !== expectedChain) {
      continue;
    }
    if (!addressesEqualForChain(mappedChain, pair.baseToken.address, tokenAddress)) {
      continue;
    }
    const baseValid = validateAndNormalizeSubmissionCa(mappedChain, pair.baseToken.address);
    if (!baseValid.ok) {
      continue;
    }
    const cleanPairAddr = pair.pairAddress.trim();
    if (
      !cleanPairAddr ||
      (mappedChain === 'SOLANA' && /^0x[a-fA-F0-9]+$/.test(cleanPairAddr)) ||
      (mappedChain !== 'SOLANA' && !/^0x[a-fA-F0-9]{40}$/.test(cleanPairAddr))
    ) {
      continue;
    }

    const liq = pair.liquidity ? parseNonNegativeNumber(pair.liquidity.usd) : null;
    const dedupKey = `${mappedChain}:${normalizeAddressForChain(mappedChain, pair.pairAddress)}`;
    const existing = byCanonicalPair.get(dedupKey);
    if (existing) {
      if (existing.liquidityUsd !== null && liq !== null) {
        const absDelta = Math.abs(existing.liquidityUsd - liq);
        const relSpread = Math.max(existing.liquidityUsd, liq) > 0
          ? absDelta / Math.max(existing.liquidityUsd, liq)
          : 0;
        if (relSpread > 0.5 && absDelta > 10_000) {
          duplicatePairConflict = true;
          // Conservatively retain the lower reported liquidity on contradictory duplicate pool records
          if (liq < existing.liquidityUsd) {
            byCanonicalPair.set(dedupKey, { chain: mappedChain, rawPair: pair, liquidityUsd: liq });
          }
        }
      }
      continue;
    }

    byCanonicalPair.set(dedupKey, {
      chain: mappedChain,
      rawPair: pair,
      liquidityUsd: liq,
    });
  }

  return {
    supported: Array.from(byCanonicalPair.values()),
    unsupportedChainsFound: Array.from(unsupportedSet),
    duplicatePairConflict,
  };
}

export async function fetchDexScreenerTokenPairs(
  tokenAddress: string,
  deps: ProviderHttpDeps = {}
): Promise<ProviderOutcome<RawDexScreenerPair[]>> {
  const env = deps.env ?? process.env;
  if (env.DEXSCREENER_ENABLED === 'false') {
    return { status: 'unavailable', reason: 'DexScreener is disabled by configuration' };
  }

  const outcome = await fetchValidatedProviderJson(
    'dexscreener',
    `${DEXSCREENER_TOKENS_BASE}/${encodeURIComponent(tokenAddress)}`,
    dexScreenerPairsResponseSchema,
    { deps }
  );

  if (outcome.status !== 'ok') return outcome;

  const list = Array.isArray(outcome.data.pairs)
    ? outcome.data.pairs
    : outcome.data.pair
      ? [outcome.data.pair]
      : [];

  if (list.length === 0) {
    return { status: 'no_match' };
  }

  return {
    status: 'ok',
    data: list,
    fetchedAt: outcome.fetchedAt,
  };
}

export async function fetchDexScreenerPairByAddress(
  chain: ScannerChain,
  pairAddress: string,
  deps: ProviderHttpDeps = {}
): Promise<ProviderOutcome<RawDexScreenerPair>> {
  const env = deps.env ?? process.env;
  if (env.DEXSCREENER_ENABLED === 'false') {
    return { status: 'unavailable', reason: 'DexScreener is disabled by configuration' };
  }

  const slug = SCANNER_CHAIN_SPECS[chain].dexScreenerSlug;
  const outcome = await fetchValidatedProviderJson(
    'dexscreener',
    `${DEXSCREENER_PAIRS_BASE}/${encodeURIComponent(slug)}/${encodeURIComponent(pairAddress)}`,
    dexScreenerPairsResponseSchema,
    { deps }
  );

  if (outcome.status !== 'ok') return outcome;

  const candidates = Array.isArray(outcome.data.pairs)
    ? outcome.data.pairs
    : outcome.data.pair
      ? [outcome.data.pair]
      : [];

  const matched = candidates.find(
    (p) =>
      p.chainId.trim().toLowerCase() === slug &&
      addressesEqualForChain(chain, p.pairAddress, pairAddress)
  );

  if (!matched) {
    return { status: 'no_match' };
  }

  return {
    status: 'ok',
    data: matched,
    fetchedAt: outcome.fetchedAt,
  };
}

/**
 * Optional descriptive lookup against DexScreener /orders/v1 (60 RPM limit).
 * Runs with a tight timeout and isolated rate-limit cooldown so it never blocks a scan.
 */
export async function fetchDexScreenerPaidStatus(
  chain: ScannerChain,
  tokenAddress: string,
  deps: ProviderHttpDeps = {}
): Promise<ProviderOutcome<DexScreenerPaidStatus>> {
  const env = deps.env ?? process.env;
  if (env.DEXSCREENER_ENABLED === 'false') {
    return { status: 'unavailable', reason: 'DexScreener is disabled' };
  }

  const slug = SCANNER_CHAIN_SPECS[chain].dexScreenerSlug;
  const outcome = await fetchValidatedProviderJson(
    'dexscreener_orders',
    `${DEXSCREENER_ORDERS_BASE}/${encodeURIComponent(slug)}/${encodeURIComponent(tokenAddress)}`,
    dexScreenerOrdersResponseSchema,
    { timeoutMs: 2500, deps }
  );

  if (outcome.status !== 'ok') return outcome;

  const rawOrders = Array.isArray(outcome.data) ? outcome.data : outcome.data.orders;
  const rawBoosts = !Array.isArray(outcome.data) && Array.isArray(outcome.data.boosts)
    ? outcome.data.boosts
    : [];

  const approvedOrdersCount = rawOrders.filter(
    (o) => o.status.trim().toLowerCase() === 'approved'
  ).length;
  const totalApprovedCount = approvedOrdersCount + rawBoosts.length;

  const orders = rawOrders.slice(0, 10).map((o) => ({
    type: o.type,
    status: o.status,
    paymentTimestamp: parsePositiveNumber(o.paymentTimestamp),
  }));

  return {
    status: 'ok',
    data: {
      descriptiveOnly: true,
      hasApprovedOrder: totalApprovedCount > 0,
      approvedCount: totalApprovedCount,
      orders,
    },
    fetchedAt: outcome.fetchedAt,
  };
}
