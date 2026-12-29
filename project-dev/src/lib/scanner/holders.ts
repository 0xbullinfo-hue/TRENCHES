import {
  EVM_DEAD_ADDRESS,
  EVM_ZERO_ADDRESS,
  normalizeGoPlusRatioPercent,
  parseStrictFiniteNumber,
} from './normalizers';
import type {
  ClassifiedHolder,
  HolderAnalysisSummary,
  HolderClassification,
  HolderSampleState,
} from './types';

export const SOLANA_BURN_ADDRESSES = new Set<string>([
  '1nc1nerator11111111111111111111111111111111',
  '11111111111111111111111111111111',
]);

export const EVM_BURN_ADDRESSES = new Set<string>([EVM_ZERO_ADDRESS, EVM_DEAD_ADDRESS]);

const VERIFIED_BURN_TAG_PATTERN = /\b(burn|burned|dead|null\s*address|black\s*hole|incinerator)\b/i;
const VERIFIED_LP_TAG_PATTERN = /\b(uniswap|pancakeswap|aerodrome|velodrome|sushiswap|raydium|orca|meteora)\b.*\b(v[234]|pair|pool|lp|liquidity)\b/i;
const VERIFIED_LOCKER_TAG_PATTERN = /\b(unicrypt|uncx|team\s*finance|pinklock|flokifi|mudra|streamflow|locker|liquidity\s*lock)\b/i;
const VERIFIED_INFRA_TAG_PATTERN = /\b(binance|coinbase|okx|bybit|kraken|kucoin|gate\.io|cex|bridge|router)\b/i;

function isExcludedClassification(c: HolderClassification): boolean {
  return (
    c === 'verified_burn' ||
    c === 'verified_liquidity_pool' ||
    c === 'verified_locker' ||
    c === 'verified_infrastructure'
  );
}

/**
 * Selects top retained ordinary wallets and unknown contracts sorted descending by percentage.
 * Never excludes `unknown_contract` accounts.
 */
export function selectRetainedTopHolders(
  holders: ClassifiedHolder[],
  limit = 10
): ClassifiedHolder[] {
  return holders
    .filter(
      (holder) =>
        holder.classification === 'ordinary_wallet' || holder.classification === 'unknown_contract'
    )
    .sort((a, b) => b.percentage - a.percentage)
    .slice(0, limit);
}

function emptySummary(
  sampleState: HolderSampleState,
  providerReturnedCount = 0,
  truncated = false
): HolderAnalysisSummary {
  return {
    sampleState,
    providerReturnedCount,
    classifiedCount: 0,
    excludedCount: 0,
    retainedCount: 0,
    truncated,
    fewerThanEightRetained: false,
    ordinaryWalletPct: null,
    unknownContractPct: null,
    top10RetainedPct: null,
    retainedHolders: [],
    excludedHolders: [],
  };
}

function buildSummaryFromClassified(
  classified: ClassifiedHolder[],
  providerReturnedCount: number,
  sampleState: HolderSampleState,
  truncated: boolean
): HolderAnalysisSummary {
  const excludedHolders = classified.filter((h) => isExcludedClassification(h.classification));
  const retainedHolders = selectRetainedTopHolders(classified, 10);

  let ordinaryWalletPct: number | null = null;
  let unknownContractPct: number | null = null;
  let top10RetainedPct: number | null = null;

  if (retainedHolders.length > 0) {
    const ordSum = retainedHolders
      .filter((h) => h.classification === 'ordinary_wallet')
      .reduce((acc, h) => acc + h.percentage, 0);
    const unkSum = retainedHolders
      .filter((h) => h.classification === 'unknown_contract')
      .reduce((acc, h) => acc + h.percentage, 0);
    ordinaryWalletPct = Number(Math.min(100, ordSum).toFixed(4));
    unknownContractPct = Number(Math.min(100, unkSum).toFixed(4));
    top10RetainedPct = Number(Math.min(100, ordSum + unkSum).toFixed(4));
  }

  return {
    sampleState,
    providerReturnedCount,
    classifiedCount: classified.length,
    excludedCount: excludedHolders.length,
    retainedCount: retainedHolders.length,
    truncated,
    fewerThanEightRetained: retainedHolders.length > 0 && retainedHolders.length < 8,
    ordinaryWalletPct,
    unknownContractPct,
    top10RetainedPct,
    retainedHolders,
    excludedHolders,
  };
}

export interface RawSolanaHolderInput {
  address?: string;
  owner?: string;
  pct?: number | string | null;
  isLocked?: boolean | null;
  isProgram?: boolean | null;
  label?: string | null;
  name?: string | null;
}

export interface SolanaHolderClassificationContext {
  marketPubkeys?: Set<string>;
  lockerAddresses?: Set<string>;
  knownAccounts?: Record<string, unknown> | null;
}

function getKnownAccountType(
  knownAccounts: Record<string, unknown> | null | undefined,
  ...candidates: Array<string | undefined>
): string | null {
  if (!knownAccounts || typeof knownAccounts !== 'object') return null;
  for (const key of candidates) {
    if (!key) continue;
    const entry = knownAccounts[key];
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as { type?: unknown; name?: unknown };
    const t = typeof rec.type === 'string' ? rec.type.trim().toLowerCase() : '';
    const n = typeof rec.name === 'string' ? rec.name.trim() : '';
    if (t || n) return `${t} ${n}`.trim();
  }
  return null;
}

function classifySingleSolanaHolder(
  raw: RawSolanaHolderInput,
  ctx: SolanaHolderClassificationContext
): ClassifiedHolder | null {
  const pct = parseStrictFiniteNumber(raw.pct);
  if (pct === null || pct < 0 || pct > 100) return null;

  const owner = typeof raw.owner === 'string' && raw.owner.trim() ? raw.owner.trim() : undefined;
  const addr = typeof raw.address === 'string' && raw.address.trim() ? raw.address.trim() : undefined;
  const canonicalAddr = owner ?? addr ?? '';
  if (!canonicalAddr) return null;

  const label = [raw.label, raw.name]
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    .join(' ');
  const knownType = getKnownAccountType(ctx.knownAccounts, owner, addr);
  const combinedLabel = `${label} ${knownType ?? ''}`.trim();

  if (
    SOLANA_BURN_ADDRESSES.has(canonicalAddr) ||
    (addr && SOLANA_BURN_ADDRESSES.has(addr)) ||
    VERIFIED_BURN_TAG_PATTERN.test(combinedLabel)
  ) {
    return { address: canonicalAddr, percentage: pct, classification: 'verified_burn', verified: true };
  }

  if (
    (owner && ctx.marketPubkeys?.has(owner)) ||
    (addr && ctx.marketPubkeys?.has(addr)) ||
    (knownType !== null && /\bamm\b|\bpool\b|\bliquidity\b|\braydium\b|\borca\b|\bmeteora\b/i.test(knownType)) ||
    VERIFIED_LP_TAG_PATTERN.test(combinedLabel)
  ) {
    return {
      address: canonicalAddr,
      percentage: pct,
      classification: 'verified_liquidity_pool',
      verified: true,
    };
  }

  if (
    raw.isLocked === true ||
    (owner && ctx.lockerAddresses?.has(owner)) ||
    (addr && ctx.lockerAddresses?.has(addr)) ||
    VERIFIED_LOCKER_TAG_PATTERN.test(combinedLabel)
  ) {
    return { address: canonicalAddr, percentage: pct, classification: 'verified_locker', verified: true };
  }

  if (
    (knownType !== null && /\bcex\b|\bexchange\b|\bbridge\b|\bvau?lt\b|\bprogram\b/i.test(knownType) && VERIFIED_INFRA_TAG_PATTERN.test(knownType)) ||
    VERIFIED_INFRA_TAG_PATTERN.test(combinedLabel)
  ) {
    return {
      address: canonicalAddr,
      percentage: pct,
      classification: 'verified_infrastructure',
      verified: true,
    };
  }

  if (raw.isProgram === true) {
    return {
      address: canonicalAddr,
      percentage: pct,
      classification: 'unknown_contract',
      verified: false,
    };
  }

  return {
    address: canonicalAddr,
    percentage: pct,
    classification: 'ordinary_wallet',
    verified: false,
  };
}

/**
 * Classifies the ENTIRE RugCheck holder array before selecting the top 10 retained holders.
 * Never truncates before classification and never coerces missing percentages to 0.
 */
export function classifySolanaHolders(
  rawHolders: RawSolanaHolderInput[] | null | undefined,
  ctx: SolanaHolderClassificationContext = {}
): HolderAnalysisSummary {
  if (rawHolders === null || rawHolders === undefined) {
    return emptySummary('unavailable', 0, false);
  }
  if (!Array.isArray(rawHolders)) {
    return emptySummary('malformed', 0, false);
  }
  if (rawHolders.length === 0) {
    return emptySummary('empty', 0, false);
  }

  const classified: ClassifiedHolder[] = [];
  const seenAccountRecords = new Map<string, { pct: number; isLocked: boolean | null; isProgram: boolean | null }>();
  for (const raw of rawHolders) {
    if (!raw || typeof raw !== 'object') {
      return emptySummary('malformed', rawHolders.length, false);
    }
    if (raw.pct !== undefined && raw.pct !== null) {
      const n = parseStrictFiniteNumber(raw.pct);
      if (n === null || n < 0 || n > 100) {
        return emptySummary('malformed', rawHolders.length, false);
      }
    }
    const item = classifySingleSolanaHolder(raw, ctx);
    if (!item) continue;

    const owner = typeof raw.owner === 'string' && raw.owner.trim() ? raw.owner.trim() : undefined;
    const addr = typeof raw.address === 'string' && raw.address.trim() ? raw.address.trim() : undefined;
    // Deduplicate identical token-account rows (or identical owner-only rows when token_account is omitted);
    // fail closed if duplicate records for the same account report conflicting balances/flags.
    const dedupKey = addr ? `acct:${addr}` : owner ? `owner:${owner}` : `id:${item.address}`;
    const prev = seenAccountRecords.get(dedupKey);
    const curLocked = raw.isLocked ?? null;
    const curProg = raw.isProgram ?? null;
    if (prev) {
      if (
        Math.abs(prev.pct - item.percentage) > 0.0001 ||
        (prev.isLocked !== null && curLocked !== null && prev.isLocked !== curLocked) ||
        (prev.isProgram !== null && curProg !== null && prev.isProgram !== curProg)
      ) {
        return emptySummary('malformed', rawHolders.length, false);
      }
      continue;
    }
    seenAccountRecords.set(dedupKey, {
      pct: item.percentage,
      isLocked: curLocked,
      isProgram: curProg,
    });
    classified.push(item);
  }

  if (classified.length === 0) {
    return emptySummary('malformed', rawHolders.length, false);
  }

  const retainedPoolSize = classified.filter(
    (h) => h.classification === 'ordinary_wallet' || h.classification === 'unknown_contract'
  ).length;
  const truncated = retainedPoolSize < 10 && rawHolders.length >= 20;
  const sampleState: HolderSampleState = truncated ? 'provider_truncated' : 'complete';

  return buildSummaryFromClassified(classified, rawHolders.length, sampleState, truncated);
}

export interface RawEvmHolderInput {
  address?: string;
  percent?: string | number | null;
  is_locked?: string | number | boolean | null;
  tag?: string | null;
  is_contract?: string | number | boolean | null;
  locked_detail?: Array<{
    amount?: string | number | null;
    opt_time?: string | number | null;
    end_time?: string | number | null;
  }> | null;
}

export interface EvmHolderClassificationContext {
  primaryPairAddress?: string | null;
}

function parseBoolFlag(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (v === 1 || v === '1' || v === 'true') return true;
  if (v === 0 || v === '0' || v === 'false') return false;
  return null;
}

function classifySingleEvmHolder(
  raw: RawEvmHolderInput,
  ctx: EvmHolderClassificationContext
): ClassifiedHolder | null {
  const pct = normalizeGoPlusRatioPercent(raw.percent);
  if (pct === null) return null;

  const addr = typeof raw.address === 'string' && raw.address.trim() ? raw.address.trim().toLowerCase() : '';
  if (!addr) return null;

  const tag = typeof raw.tag === 'string' ? raw.tag.trim() : '';
  const isLocked = parseBoolFlag(raw.is_locked);
  const isContract = parseBoolFlag(raw.is_contract);
  const hasLockedDetail = Array.isArray(raw.locked_detail) && raw.locked_detail.length > 0;
  const primaryPair =
    typeof ctx.primaryPairAddress === 'string' && ctx.primaryPairAddress.trim()
      ? ctx.primaryPairAddress.trim().toLowerCase()
      : null;

  if (EVM_BURN_ADDRESSES.has(addr) || VERIFIED_BURN_TAG_PATTERN.test(tag)) {
    return { address: addr, percentage: pct, classification: 'verified_burn', verified: true };
  }

  if ((primaryPair && addr === primaryPair) || VERIFIED_LP_TAG_PATTERN.test(tag)) {
    return {
      address: addr,
      percentage: pct,
      classification: 'verified_liquidity_pool',
      verified: true,
    };
  }

  if ((isLocked === true && hasLockedDetail) || VERIFIED_LOCKER_TAG_PATTERN.test(tag)) {
    return { address: addr, percentage: pct, classification: 'verified_locker', verified: true };
  }

  if (VERIFIED_INFRA_TAG_PATTERN.test(tag)) {
    return {
      address: addr,
      percentage: pct,
      classification: 'verified_infrastructure',
      verified: true,
    };
  }

  if (isContract === true) {
    return { address: addr, percentage: pct, classification: 'unknown_contract', verified: false };
  }

  return { address: addr, percentage: pct, classification: 'ordinary_wallet', verified: false };
}

/**
 * Classifies the complete native GoPlus holder sample (up to 10 entries) without backfilling.
 * Retains unknown contracts and marks fewer-than-8 retained slots cleanly.
 */
export function classifyEvmHolders(
  rawHolders: RawEvmHolderInput[] | null | undefined,
  ctx: EvmHolderClassificationContext = {}
): HolderAnalysisSummary {
  if (rawHolders === null || rawHolders === undefined) {
    return emptySummary('unavailable', 0, false);
  }
  if (!Array.isArray(rawHolders)) {
    return emptySummary('malformed', 0, false);
  }
  if (rawHolders.length === 0) {
    return emptySummary('empty', 0, false);
  }

  const classified: ClassifiedHolder[] = [];
  const seenEvmAddrs = new Map<string, { pct: number; locked: boolean | null; isContract: boolean | null }>();
  for (const raw of rawHolders) {
    if (!raw || typeof raw !== 'object') {
      return emptySummary('malformed', rawHolders.length, false);
    }
    if (raw.percent !== undefined && raw.percent !== null) {
      if (normalizeGoPlusRatioPercent(raw.percent) === null) {
        return emptySummary('malformed', rawHolders.length, false);
      }
    }
    const item = classifySingleEvmHolder(raw, ctx);
    if (!item) continue;

    const curLocked = parseBoolFlag(raw.is_locked);
    const curContract = parseBoolFlag(raw.is_contract);
    const prev = seenEvmAddrs.get(item.address);
    if (prev) {
      if (
        Math.abs(prev.pct - item.percentage) > 0.0001 ||
        (prev.locked !== null && curLocked !== null && prev.locked !== curLocked) ||
        (prev.isContract !== null && curContract !== null && prev.isContract !== curContract)
      ) {
        return emptySummary('malformed', rawHolders.length, false);
      }
      continue;
    }
    seenEvmAddrs.set(item.address, {
      pct: item.percentage,
      locked: curLocked,
      isContract: curContract,
    });
    classified.push(item);
  }

  if (classified.length === 0) {
    return emptySummary('malformed', rawHolders.length, false);
  }

  const excludedCount = classified.filter((h) => isExcludedClassification(h.classification)).length;
  // GoPlus natively caps token_security holders[] at top 10 pre-filter.
  const truncated = rawHolders.length >= 10 || excludedCount > 0;
  const sampleState: HolderSampleState = truncated ? 'provider_truncated' : 'complete';

  return buildSummaryFromClassified(classified, rawHolders.length, sampleState, truncated);
}
