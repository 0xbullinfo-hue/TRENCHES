import { isIllustrativeRecord, type LedgerRecordClassification } from './eligibility';

/** Concise disclosure shown beside every peak metric on the public ledger. */
export const PEAK_DISCLOSURE = 'Peak valuation, not realized P&L.';

/** Plain-language definitions of the three public ledger record states. */
export const LEDGER_STATUS_DESCRIPTIONS: Record<LedgerRecordClassification, string> = {
  RESOLVED: 'An authoritative published record with a recorded resolution.',
  ACTIVE: 'A published call that is still open. Active calls are not part of resolved results.',
  ILLUSTRATIVE:
    'An example or preview. It is not a verified live or historical result and is never counted.',
};

/**
 * Derives the displayed state of a ledger record from its explicit fields only.
 *
 * - ILLUSTRATIVE: flagged as an example/preview (see `isIllustrativeRecord`).
 * - ACTIVE: explicitly marked live/active/pending.
 * - RESOLVED: carries an explicit `resolution_status === 'RESOLVED'`.
 *
 * A peak valuation or multiplier never implies resolution. Returns `null` when no
 * explicit state exists so the UI can say so honestly instead of guessing.
 */
export function getLedgerRecordStatus(record: unknown): LedgerRecordClassification | null {
  if (!record || typeof record !== 'object') return null;
  if (isIllustrativeRecord(record)) return 'ILLUSTRATIVE';

  const r = record as Record<string, unknown>;
  const status = typeof r.status === 'string' ? r.status.trim().toUpperCase() : '';
  const outcome = typeof r.outcome === 'string' ? r.outcome.trim().toUpperCase() : '';
  if (status === 'LIVE' || status === 'ACTIVE' || outcome === 'PENDING') return 'ACTIVE';

  if (
    typeof r.resolution_status === 'string' &&
    r.resolution_status.trim().toUpperCase() === 'RESOLVED'
  ) {
    return 'RESOLVED';
  }
  return null;
}
