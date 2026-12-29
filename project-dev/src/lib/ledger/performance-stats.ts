import {
  isDraftOrArchivedRecord,
  isExplicitlyPublishedAlphaRecord,
  isIllustrativeRecord,
} from './eligibility';

export interface PerformanceCalculationResult {
  totalRecordedCalls: number;
  profitableCalls: number;
  losses: number;
  openCalls: number;
  resolvedCalls: number;
  winRate: number | null;
  winRateFormatted: string;
}

export interface LedgerRecordLike {
  id?: string;
  sourceCallId?: string | null;
  ticker?: string;
  multiplier?: string | number | null;
  entry_price?: string | null;
  exit_price?: string | null;
  verification_status?: string | null;
  closed_at?: string | null;
  outcome?: string | null;
  status?: string | null;
  callType?: string | null;
  publishStatus?: string | null;
  isIllustrative?: boolean;
  illustrative?: boolean;
  recordStatus?: string | null;
}

export interface CallRecordLike {
  id?: string;
  ticker?: string;
  status?: string | null;
  callType?: string | null;
  publishStatus?: string | null;
  lifecycleState?: string | null;
  outcome?: 'PROFIT' | 'LOSS' | 'PENDING' | string | null;
  takeProfits?: Array<{ hit?: boolean; multiple?: number }> | null;
  isIllustrative?: boolean;
  illustrative?: boolean;
  recordStatus?: string | null;
}

/**
 * Computes authoritative performance statistics from valid ledger entries and open calls.
 *
 * Rules (§3.2 + Phase 1 Truth & Data Consistency):
 * - Total Recorded Calls: valid resolved records in the performance ledger
 * - Profitable Calls: authoritative profitable/TP outcome (multiplier >= 1.0 or outcome === 'PROFIT')
 * - Losses: authoritative loss/SL outcome (multiplier < 1.0 or outcome === 'LOSS')
 * - Open Calls: published non-watchlist active calls (status === 'LIVE' or outcome === 'PENDING')
 * - Win Rate: profitableCalls / (profitableCalls + losses) * 100
 * - Pending/active calls are strictly EXCLUDED from resolved win rate denominator
 * - Illustrative examples, unpublished drafts, archived posts, WATCHLIST, and CANCELLED records are strictly excluded
 * - Duplicate call IDs present in both ledgerEntries and callRecords are counted once
 * - If resolvedCalls is zero, winRate is null and formatted as "—"
 */
export function computePerformanceStats(
  ledgerEntries: LedgerRecordLike[] = [],
  callRecords: CallRecordLike[] = []
): PerformanceCalculationResult {
  let totalRecordedCalls = 0;
  let profitableCalls = 0;
  let losses = 0;
  let openCalls = 0;
  const seenCallIds = new Set<string>();

  // 1. Process authoritative ledger entries
  if (Array.isArray(ledgerEntries)) {
    for (const entry of ledgerEntries) {
      if (!entry || typeof entry !== 'object') continue;
      if (isIllustrativeRecord(entry) || isDraftOrArchivedRecord(entry)) continue;
      const eRec = entry as Record<string, unknown>;
      const isAlphaDerived =
        (typeof eRec.source_type === 'string' && eRec.source_type.trim().toUpperCase() === 'ALPHA_CALL') ||
        (typeof eRec.sourceCallId === 'string' && eRec.sourceCallId.trim().length > 0) ||
        Object.prototype.hasOwnProperty.call(eRec, 'publishStatus');
      if (isAlphaDerived && !isExplicitlyPublishedAlphaRecord(eRec)) continue;
      if (!entry.ticker || typeof entry.ticker !== 'string') continue;
      if (entry.status === 'CANCELLED') continue;
      if (entry.callType === 'WATCHLIST') continue;

      const entryId = typeof entry.id === 'string' && entry.id ? entry.id : null;
      const sourceId = typeof entry.sourceCallId === 'string' && entry.sourceCallId ? entry.sourceCallId : null;
      if ((entryId && seenCallIds.has(entryId)) || (sourceId && seenCallIds.has(sourceId))) {
        continue;
      }
      if (entryId) seenCallIds.add(entryId);
      if (sourceId) seenCallIds.add(sourceId);

      const rawMult = entry.multiplier;
      const numMult = typeof rawMult === 'number' ? rawMult : parseFloat(String(rawMult || ''));

      // If explicit outcome is provided
      if (entry.outcome === 'PROFIT') {
        totalRecordedCalls++;
        profitableCalls++;
      } else if (entry.outcome === 'LOSS') {
        totalRecordedCalls++;
        losses++;
      } else if (entry.outcome === 'PENDING' || entry.status === 'LIVE') {
        openCalls++;
      } else if (Number.isFinite(numMult) && numMult > 0) {
        totalRecordedCalls++;
        if (numMult >= 1.0) {
          profitableCalls++;
        } else {
          losses++;
        }
      }
    }
  }

  // 2. Process published call records (for active open calls and any closed calls not yet in ledgerEntries)
  if (Array.isArray(callRecords)) {
    for (const call of callRecords) {
      if (!call || typeof call !== 'object') continue;
      if (isIllustrativeRecord(call) || isDraftOrArchivedRecord(call)) continue;
      if (
        Object.prototype.hasOwnProperty.call(call, 'publishStatus') &&
        !isExplicitlyPublishedAlphaRecord(call)
      ) {
        continue;
      }
      if (!call.ticker || typeof call.ticker !== 'string') continue;
      if (call.status === 'CANCELLED') continue;
      if (call.callType === 'WATCHLIST') continue;
      if (typeof call.id === 'string' && call.id && seenCallIds.has(call.id)) continue;
      if (typeof call.id === 'string' && call.id) seenCallIds.add(call.id);

      if (call.status === 'LIVE' || call.outcome === 'PENDING') {
        openCalls++;
      } else if (call.status === 'CLOSED') {
        if (!isExplicitlyPublishedAlphaRecord(call)) continue;
        if (
          call.outcome === 'PROFIT' ||
          call.lifecycleState === 'CLOSED_PROFIT' ||
          call.takeProfits?.some((tp) => tp.hit)
        ) {
          totalRecordedCalls++;
          profitableCalls++;
        } else if (
          call.outcome === 'LOSS' ||
          call.lifecycleState === 'CLOSED_LOSS' ||
          call.lifecycleState === 'INVALIDATED'
        ) {
          totalRecordedCalls++;
          losses++;
        }
      }
    }
  }

  const resolvedCalls = profitableCalls + losses;
  let winRate: number | null = null;
  let winRateFormatted = '—';

  if (resolvedCalls > 0) {
    winRate = Math.round((profitableCalls / resolvedCalls) * 1000) / 10;
    winRateFormatted = Number.isInteger(winRate) ? `${winRate}%` : `${winRate.toFixed(1)}%`;
  }

  return {
    totalRecordedCalls,
    profitableCalls,
    losses,
    openCalls,
    resolvedCalls,
    winRate,
    winRateFormatted,
  };
}
