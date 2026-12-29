import { getLedgerEntries } from '@/server/db';
import { loadCallsRegistry, type AlphaRecord } from '@/server/alphas-data';
import {
  getReliableLastUpdated,
  isExplicitlyPublishedAlphaRecord,
  mergeAuthoritativeLedgerEntries,
  normalizeLedgerChain,
  type PublicLedgerRecord,
} from '@/lib/ledger/eligibility';
import {
  computePerformanceStats,
  type PerformanceCalculationResult,
} from '@/lib/ledger/performance-stats';

export type PublicLedgerPublicationState = 'AWAITING_PUBLICATION' | 'LIVE';

export interface PublicLedgerQueryResult {
  entries: PublicLedgerRecord[];
  total: number;
  has_more: boolean;
  resolvedTotal: number;
  activeCallsCount: number;
  stats: PerformanceCalculationResult;
  lastUpdated: string | null;
  publicationState: PublicLedgerPublicationState;
}

function sortLedgerRecords(
  records: PublicLedgerRecord[],
  sort: 'newest' | 'multi'
): PublicLedgerRecord[] {
  const list = [...records];
  if (sort === 'multi') {
    list.sort((a, b) => {
      const mA = Number(a.multiplier);
      const mB = Number(b.multiplier);
      const valA = Number.isFinite(mA) ? mA : -1;
      const valB = Number.isFinite(mB) ? mB : -1;
      return valB - valA;
    });
    return list;
  }

  list.sort((a, b) => {
    const tA = a.closed_at ? Date.parse(a.closed_at) : 0;
    const tB = b.closed_at ? Date.parse(b.closed_at) : 0;
    const safeA = Number.isFinite(tA) ? tA : 0;
    const safeB = Number.isFinite(tB) ? tB : 0;
    return safeB - safeA;
  });
  return list;
}

/**
 * Loads the authoritative public ledger dataset by combining eligible `db.ledger_entries`
 * and published, resolved non-watchlist Alpha Calls. Never includes unpublished drafts,
 * active live calls (which remain gated), or illustrative preview cards.
 */
export async function getPublicLedgerData(options?: {
  chain?: string;
  sort?: 'newest' | 'multi';
  limit?: number;
  offset?: number;
}): Promise<PublicLedgerQueryResult> {
  const chain = options?.chain || 'all';
  const sort = options?.sort === 'multi' ? 'multi' : 'newest';
  const limit = Math.max(1, options?.limit ?? 12);
  const offset = Math.max(0, options?.offset ?? 0);

  let dbEntries: PublicLedgerRecord[] = [];
  try {
    const dbRes = await getLedgerEntries({
      chain: 'all',
      sort: 'newest',
      limit: 1000,
      offset: 0,
    });
    dbEntries = dbRes.entries;
  } catch {
    dbEntries = [];
  }

  let calls: AlphaRecord[] = [];
  try {
    calls = await loadCallsRegistry();
  } catch {
    calls = [];
  }

  const allResolved = mergeAuthoritativeLedgerEntries(dbEntries, calls);
  const sortedAll = sortLedgerRecords(allResolved, sort);

  const normalizedChain = normalizeLedgerChain(chain);
  const filtered =
    !normalizedChain || normalizedChain === 'all'
      ? sortedAll
      : sortedAll.filter((e) => normalizeLedgerChain(e.chain) === normalizedChain);

  const total = filtered.length;
  const entries = filtered.slice(offset, offset + limit);
  const has_more = offset + limit < total;

  const publishedCalls = calls.filter((c) => isExplicitlyPublishedAlphaRecord(c));
  const stats = computePerformanceStats(allResolved, publishedCalls);
  const lastUpdated = getReliableLastUpdated(allResolved);
  const publicationState: PublicLedgerPublicationState =
    allResolved.length > 0 ? 'LIVE' : 'AWAITING_PUBLICATION';

  return {
    entries,
    total,
    has_more,
    resolvedTotal: allResolved.length,
    activeCallsCount: stats.openCalls,
    stats,
    lastUpdated,
    publicationState,
  };
}

/**
 * Safe homepage server helper for PipelineGrid. Returns empty array if persistence
 * is unavailable (e.g. during isolated build without KV/file persistence).
 */
export async function getHomepagePipelineEntries(limit = 4): Promise<PublicLedgerRecord[]> {
  try {
    const data = await getPublicLedgerData({
      chain: 'all',
      sort: 'newest',
      limit,
      offset: 0,
    });
    return data.entries;
  } catch {
    return [];
  }
}
