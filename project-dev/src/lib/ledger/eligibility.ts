import { getDexScreenerUrl, validateContractAddress } from './format';
import { ILLUSTRATIVE_PREVIEW_IDS } from './illustrative-preview';

export type LedgerRecordClassification = 'RESOLVED' | 'ACTIVE' | 'ILLUSTRATIVE';

export const CANONICAL_LEDGER_CHAINS = ['solana', 'ethereum', 'base', 'bsc'] as const;
export type CanonicalLedgerChain = (typeof CANONICAL_LEDGER_CHAINS)[number];

export interface PublicLedgerRecord {
  id: string;
  ticker: string;
  chain: string;
  contract_address: string;
  multiplier: string | number | null;
  entry_price?: string | null;
  exit_price?: string | null;
  proof_url?: string | null;
  verification_status?: 'REPORTED' | 'EVIDENCE_SUPPLIED' | 'ONCHAIN_VERIFIED';
  notes?: string | null;
  closed_at: string;
  posted_at: string;
  updated_at?: string | null;
  edited?: boolean;
  resolution_status?: 'RESOLVED';
  outcome?: 'PROFIT' | 'LOSS' | string | null;
  tp_sl_outcome?: string | null;
  valuation_kind?: 'EXIT' | 'PEAK';
  source_type?: 'LEDGER_ENTRY' | 'ALPHA_CALL';
  sourceCallId?: string | null;
  sourceSubmissionId?: string | null;
  publishStatus?: string | null;
  name?: string | null;
}

export interface AlphaCallCandidate {
  id?: string;
  name?: string | null;
  ticker?: string | null;
  chain?: string | null;
  ca?: string | null;
  status?: string | null;
  callType?: string | null;
  isMaxAlpha?: boolean;
  publishStatus?: string | null;
  outcome?: 'PROFIT' | 'LOSS' | 'PENDING' | string | null;
  lifecycleState?: string | null;
  entryMarketCap?: string | null;
  entryMarketCapUsd?: number | null;
  marketCap?: string | null;
  marketCapUsd?: number | null;
  stopLoss?: string | null;
  takeProfits?: Array<{ label?: string; multiple?: number; hit?: boolean }> | null;
  links?: Array<{ label?: string; href?: string }> | null;
  summary?: string | null;
  publishedAt?: string | null;
  updatedAt?: string | null;
  sourceSubmissionId?: string | null;
  isIllustrative?: boolean;
  illustrative?: boolean;
  recordStatus?: string | null;
}

const CHAIN_ALIAS_MAP: Record<string, string> = {
  sol: 'solana',
  solana: 'solana',
  eth: 'ethereum',
  ethereum: 'ethereum',
  base: 'base',
  bsc: 'bsc',
  binance: 'bsc',
  bnb: 'bsc',
  other: 'other',
};

/** Normalizes ledger chain names and boundary aliases ('SOL' -> 'solana', 'ETH' -> 'ethereum'). */
export function normalizeLedgerChain(chain?: string | null): string {
  if (!chain || typeof chain !== 'string') return '';
  const lower = chain.trim().toLowerCase();
  return CHAIN_ALIAS_MAP[lower] ?? lower;
}

/** Returns true if a record represents an illustrative/example preview rather than real data. */
export function isIllustrativeRecord(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  if (r.isIllustrative === true || r.illustrative === true) return true;
  if (typeof r.recordStatus === 'string' && r.recordStatus.toUpperCase() === 'ILLUSTRATIVE') return true;
  if (typeof r.classification === 'string' && r.classification.toUpperCase() === 'ILLUSTRATIVE') return true;
  if (typeof r.resolution_status === 'string' && r.resolution_status.toUpperCase() === 'ILLUSTRATIVE') return true;
  if (typeof r.id === 'string' && ILLUSTRATIVE_PREVIEW_IDS.has(r.id)) return true;
  return false;
}

/** Returns true if a record is explicitly unpublished (DRAFT or ARCHIVED). */
export function isDraftOrArchivedRecord(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  if (typeof r.publishStatus !== 'string') return false;
  const upper = r.publishStatus.trim().toUpperCase();
  return upper === 'DRAFT' || upper === 'ARCHIVED';
}

/**
 * Explicit publication allowlist for Alpha records entering the public Ledger.
 * `publishStatus` must be a string whose normalized value equals `'PUBLISHED'`.
 * Missing, null, empty, malformed, draft, archived, pending, review, or unpublished
 * statuses are all rejected.
 */
export function isExplicitlyPublishedAlphaRecord(record: unknown): boolean {
  if (!record || typeof record !== 'object') return false;
  const r = record as Record<string, unknown>;
  if (typeof r.publishStatus !== 'string') return false;
  return r.publishStatus.trim().toUpperCase() === 'PUBLISHED';
}

/** Validates whether a stored ledger_entries row is eligible for public ledger display. */
export function isEligiblePublicLedgerEntry(entry: unknown): entry is PublicLedgerRecord {
  if (!entry || typeof entry !== 'object') return false;
  if (isIllustrativeRecord(entry) || isDraftOrArchivedRecord(entry)) return false;

  const r = entry as Record<string, unknown>;
  const isAlphaDerived =
    (typeof r.source_type === 'string' && r.source_type.trim().toUpperCase() === 'ALPHA_CALL') ||
    (typeof r.sourceCallId === 'string' && r.sourceCallId.trim().length > 0) ||
    Object.prototype.hasOwnProperty.call(r, 'publishStatus');
  if (isAlphaDerived && !isExplicitlyPublishedAlphaRecord(r)) {
    return false;
  }

  if (typeof r.ticker !== 'string' || !r.ticker.trim()) return false;
  if (typeof r.status === 'string') {
    const st = r.status.trim().toUpperCase();
    if (st === 'CANCELLED' || st === 'LIVE' || st === 'ACTIVE') return false;
  }
  if (typeof r.callType === 'string' && r.callType.trim().toUpperCase() === 'WATCHLIST') {
    return false;
  }
  if (typeof r.outcome === 'string' && r.outcome.trim().toUpperCase() === 'PENDING') {
    return false;
  }
  return true;
}

function formatCompactValuation(val?: number | null): string | null {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return null;
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2).replace(/\.00$/, '')}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return `$${val.toFixed(0)}`;
}

function normalizeDisplayValuation(str?: string | null, usd?: number | null): string | null {
  if (typeof str === 'string') {
    const trimmed = str.trim();
    if (trimmed && trimmed !== '—' && trimmed !== '$0') {
      return trimmed;
    }
  }
  return formatCompactValuation(usd);
}

function isCanonicalLedgerChain(chain: string): chain is CanonicalLedgerChain {
  return (CANONICAL_LEDGER_CHAINS as readonly string[]).includes(chain);
}

function parseIsoTimeMs(iso?: string | null): number | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Determines whether a call from the Alpha registry is published, resolved,
 * non-watchlist, non-illustrative, and backed by a valid contract address on a canonical chain.
 */
export function isEligibleClosedAlphaForLedger(call: unknown): call is AlphaCallCandidate {
  if (!call || typeof call !== 'object') return false;
  if (isIllustrativeRecord(call) || isDraftOrArchivedRecord(call)) return false;
  if (!isExplicitlyPublishedAlphaRecord(call)) return false;

  const c = call as AlphaCallCandidate;
  if (typeof c.id !== 'string' || !c.id.trim()) return false;
  if (typeof c.ticker !== 'string' || !c.ticker.trim()) return false;
  if (typeof c.callType === 'string' && c.callType.trim().toUpperCase() === 'WATCHLIST') return false;

  const statusUpper = typeof c.status === 'string' ? c.status.trim().toUpperCase() : '';
  if (statusUpper === 'CANCELLED') return false;

  const lifecycleUpper =
    typeof c.lifecycleState === 'string' ? c.lifecycleState.trim().toUpperCase() : '';
  const outcomeUpper = typeof c.outcome === 'string' ? c.outcome.trim().toUpperCase() : '';

  const isClosedLifecycle =
    lifecycleUpper === 'CLOSED_PROFIT' ||
    lifecycleUpper === 'CLOSED_LOSS' ||
    lifecycleUpper === 'INVALIDATED';
  const isResolvedOutcome =
    outcomeUpper === 'PROFIT' ||
    outcomeUpper === 'LOSS' ||
    Boolean(c.takeProfits?.some((tp) => tp.hit));

  // Must be explicitly closed and resolved (never show active/pending live calls on public ledger)
  if (!(statusUpper === 'CLOSED' && (isResolvedOutcome || isClosedLifecycle))) {
    return false;
  }

  const normalizedChain = normalizeLedgerChain(c.chain);
  if (!isCanonicalLedgerChain(normalizedChain)) return false;

  if (typeof c.ca !== 'string' || !c.ca.trim()) return false;
  const caCheck = validateContractAddress(normalizedChain, c.ca.trim());
  return caCheck.valid;
}

/**
 * Converts a genuine published & resolved Alpha call into a public ledger record
 * without fabricating missing timestamps, valuations, or outcomes.
 */
export function mapPublishedClosedCallToLedgerEntry(
  call: AlphaCallCandidate
): PublicLedgerRecord | null {
  if (!isEligibleClosedAlphaForLedger(call)) return null;

  const chain = normalizeLedgerChain(call.chain);
  const ca = String(call.ca).trim();
  const cleanTicker = String(call.ticker).trim().toUpperCase().replace(/^\$/, '');

  const entryUsd =
    typeof call.entryMarketCapUsd === 'number' &&
    Number.isFinite(call.entryMarketCapUsd) &&
    call.entryMarketCapUsd > 0
      ? call.entryMarketCapUsd
      : null;
  const currentUsd =
    typeof call.marketCapUsd === 'number' &&
    Number.isFinite(call.marketCapUsd) &&
    call.marketCapUsd > 0
      ? call.marketCapUsd
      : null;

  const computedMult =
    entryUsd !== null && currentUsd !== null && currentUsd > 0 && entryUsd > 0
      ? currentUsd / entryUsd
      : null;

  const multiplier =
    computedMult !== null && Number.isFinite(computedMult) && computedMult > 0
      ? computedMult.toFixed(4)
      : null;

  const entryPrice = normalizeDisplayValuation(call.entryMarketCap, entryUsd);
  const exitPrice = normalizeDisplayValuation(call.marketCap, currentUsd);

  const lifecycleUpper =
    typeof call.lifecycleState === 'string' ? call.lifecycleState.trim().toUpperCase() : '';
  const outcomeUpper = typeof call.outcome === 'string' ? call.outcome.trim().toUpperCase() : '';

  const resolvedOutcome: 'PROFIT' | 'LOSS' | null =
    outcomeUpper === 'PROFIT' || lifecycleUpper === 'CLOSED_PROFIT'
      ? 'PROFIT'
      : outcomeUpper === 'LOSS' ||
          lifecycleUpper === 'CLOSED_LOSS' ||
          lifecycleUpper === 'INVALIDATED'
        ? 'LOSS'
        : call.takeProfits?.some((tp) => tp.hit)
          ? 'PROFIT'
          : null;

  const hitTargets = (call.takeProfits || [])
    .filter((tp) => tp && tp.hit && tp.label)
    .map((tp) => String(tp.label));

  let tpSlOutcome: string | null = null;
  if (hitTargets.length > 0 && resolvedOutcome === 'LOSS' && call.stopLoss) {
    tpSlOutcome = `${hitTargets.join(' · ')} Hit · Closed ${call.stopLoss}`;
  } else if (hitTargets.length > 0) {
    tpSlOutcome = `${hitTargets.join(' · ')} Hit`;
  } else if (resolvedOutcome === 'LOSS' && call.stopLoss) {
    tpSlOutcome = `SL (${call.stopLoss})`;
  } else if (resolvedOutcome === 'PROFIT') {
    tpSlOutcome = 'Closed in profit';
  } else if (resolvedOutcome === 'LOSS') {
    tpSlOutcome = 'Closed at loss';
  }

  const httpLink = (call.links || []).find(
    (l) => typeof l?.href === 'string' && /^https?:\/\//i.test(l.href.trim())
  )?.href;
  const proofUrl = httpLink?.trim() || getDexScreenerUrl(chain, ca);

  const closedAtMs = parseIsoTimeMs(call.updatedAt) ?? parseIsoTimeMs(call.publishedAt);
  const closedAt =
    closedAtMs !== null ? new Date(closedAtMs).toISOString() : '';
  const postedAtMs = parseIsoTimeMs(call.publishedAt) ?? parseIsoTimeMs(call.updatedAt);
  const postedAt =
    postedAtMs !== null ? new Date(postedAtMs).toISOString() : '';

  return {
    id: String(call.id),
    name: call.name?.trim() || null,
    ticker: cleanTicker,
    chain,
    contract_address: ca,
    multiplier,
    entry_price: entryPrice,
    exit_price: exitPrice,
    proof_url: proofUrl,
    verification_status: proofUrl ? 'EVIDENCE_SUPPLIED' : 'REPORTED',
    notes: call.summary?.trim() || null,
    closed_at: closedAt,
    posted_at: postedAt,
    updated_at: parseIsoTimeMs(call.updatedAt) !== null ? String(call.updatedAt) : null,
    edited: false,
    resolution_status: 'RESOLVED',
    outcome: resolvedOutcome,
    tp_sl_outcome: tpSlOutcome,
    valuation_kind: 'PEAK',
    source_type: 'ALPHA_CALL',
    sourceCallId: String(call.id),
    sourceSubmissionId: call.sourceSubmissionId ?? null,
    publishStatus: 'PUBLISHED',
  };
}

/**
 * Computes the latest reliable timestamp across authoritative records.
 * Returns `null` if no valid record timestamp exists (never invents current wall-clock time).
 */
export function getReliableLastUpdated(
  records: Array<{
    updated_at?: string | null;
    closed_at?: string | null;
    posted_at?: string | null;
    updatedAt?: string | null;
    publishedAt?: string | null;
  }> = []
): string | null {
  let latestMs: number | null = null;
  for (const r of records) {
    if (!r || typeof r !== 'object') continue;
    const candidates = [r.updated_at, r.closed_at, r.posted_at, r.updatedAt, r.publishedAt];
    for (const c of candidates) {
      const ms = parseIsoTimeMs(c);
      if (ms !== null && (latestMs === null || ms > latestMs)) {
        latestMs = ms;
      }
    }
  }
  return latestMs !== null ? new Date(latestMs).toISOString() : null;
}

/**
 * Combines eligible `db.ledger_entries` records and eligible published closed calls
 * without duplicating call IDs or exposing unpublished drafts or illustrative examples.
 */
export function mergeAuthoritativeLedgerEntries(
  dbEntries: PublicLedgerRecord[] = [],
  callRecords: AlphaCallCandidate[] = []
): PublicLedgerRecord[] {
  const seenCallIds = new Set<string>();
  const validDbEntries: PublicLedgerRecord[] = [];

  for (const raw of Array.isArray(dbEntries) ? dbEntries : []) {
    if (!isEligiblePublicLedgerEntry(raw)) continue;
    const rawId = typeof raw.id === 'string' && raw.id ? raw.id : null;
    const srcId = typeof raw.sourceCallId === 'string' && raw.sourceCallId ? raw.sourceCallId : null;
    if ((rawId && seenCallIds.has(rawId)) || (srcId && seenCallIds.has(srcId))) {
      continue;
    }
    if (rawId) seenCallIds.add(rawId);
    if (srcId) seenCallIds.add(srcId);
    validDbEntries.push({
      ...raw,
      chain: normalizeLedgerChain(raw.chain) || raw.chain,
      resolution_status: 'RESOLVED' as const,
      source_type: raw.source_type ?? ('LEDGER_ENTRY' as const),
    });
  }

  const mappedCalls: PublicLedgerRecord[] = [];
  for (const call of Array.isArray(callRecords) ? callRecords : []) {
    const mapped = mapPublishedClosedCallToLedgerEntry(call);
    if (!mapped) continue;
    if (seenCallIds.has(mapped.id)) continue;
    seenCallIds.add(mapped.id);
    mappedCalls.push(mapped);
  }

  return [...validDbEntries, ...mappedCalls];
}
