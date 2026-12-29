import type { CallType, PublicationStatus } from '@/lib/types';
import type { AlphaRecord } from '@/server/alphas-data';

export const MEMBER_COHORT_SIZE = 5;

export interface MemberCohortEntry {
  id: string;
  cohortIndex: number;
  cohortPosition: 1 | 2 | 3 | 4 | 5;
  eligible: boolean;
  publishedAt: string | null;
  hasValidPublishedAt: boolean;
  publishStatus: PublicationStatus;
}

export interface MemberAlphaSelectionResult<T extends MemberSelectableAlpha = AlphaRecord> {
  selected: T[];
  selectedIds: Set<string>;
  sequence: MemberCohortEntry[];
  missingPublishedAtIds: string[];
}

export type MemberSelectableAlpha = Pick<
  AlphaRecord,
  'id' | 'callType' | 'isMaxAlpha' | 'minTier' | 'publishStatus' | 'publishedAt'
>;

function resolveCallTypePure(r: Pick<MemberSelectableAlpha, 'callType' | 'isMaxAlpha'>): CallType {
  if (r.callType === 'ALPHA' || r.callType === 'MAX_ALPHA' || r.callType === 'WATCHLIST') {
    return r.callType;
  }
  if (r.isMaxAlpha) {
    return 'MAX_ALPHA';
  }
  return 'ALPHA';
}

function resolvePublishStatusPure(r: Pick<MemberSelectableAlpha, 'publishStatus'>): PublicationStatus {
  if (r.publishStatus === 'DRAFT' || r.publishStatus === 'ARCHIVED') {
    return r.publishStatus;
  }
  return 'PUBLISHED';
}

export function isStandardAlphaRecord(
  r: Pick<MemberSelectableAlpha, 'callType' | 'isMaxAlpha' | 'minTier'>
): boolean {
  const callType = resolveCallTypePure(r);
  if (callType === 'MAX_ALPHA' || callType === 'WATCHLIST' || r.isMaxAlpha || r.minTier === 'PRO') {
    return false;
  }
  return true;
}

export function hasValidPublishedAt(r: Pick<MemberSelectableAlpha, 'publishedAt'>): boolean {
  return typeof r.publishedAt === 'string' && r.publishedAt.trim().length > 0 && Number.isFinite(Date.parse(r.publishedAt));
}

/**
 * Pure, deterministic shared Member Alpha selection rule:
 * - Consecutive cohorts of 5 standard published Alpha Calls, ordered oldest -> newest by `publishedAt`.
 * - For each cohort, only positions 1 and 5 are eligible (40%).
 * - Partial cohorts never prematurely select their final position (e.g., A1..A4 selects only A1).
 * - Drafts / unpublished records are strictly excluded.
 * - MAX_ALPHA / WATCHLIST / PRO-only records are strictly excluded from cohort counting.
 * - Previously published records later archived (publishStatus === 'ARCHIVED' with valid `publishedAt`)
 *   retain their cohort slot so archiving never shifts subsequent posts, while remaining excluded from `selected`.
 * - Closed published records remain in the cohort sequence.
 * - Pinning, editing, popularity, and ageMinutes never influence cohort membership.
 * - Deduplicates by `id` (keeping first valid occurrence deterministically).
 */
export function selectMemberAlphaCalls<T extends MemberSelectableAlpha>(
  registry: readonly T[]
): MemberAlphaSelectionResult<T> {
  const deduped = new Map<string, T>();
  for (const record of registry) {
    if (!record || typeof record.id !== 'string' || !record.id) continue;
    if (!deduped.has(record.id)) {
      deduped.set(record.id, record);
    }
  }

  const eligiblePool: Array<{
    record: T;
    publishStatus: PublicationStatus;
    validPublishedAt: boolean;
    publishedAtMs: number;
  }> = [];

  for (const record of deduped.values()) {
    if (!isStandardAlphaRecord(record)) continue;
    const pubStatus = resolvePublishStatusPure(record);
    const validPubAt = hasValidPublishedAt(record);
    if (pubStatus === 'PUBLISHED' || (pubStatus === 'ARCHIVED' && validPubAt)) {
      eligiblePool.push({
        record,
        publishStatus: pubStatus,
        validPublishedAt: validPubAt,
        publishedAtMs: validPubAt ? Date.parse(record.publishedAt as string) : Number.POSITIVE_INFINITY,
      });
    }
  }

  // Chronological oldest -> newest by authoritative publishedAt; deterministic id tie-breaker.
  // Records missing publishedAt are placed deterministically after timestamped records without inventing timestamps.
  eligiblePool.sort((a, b) => {
    if (a.validPublishedAt && b.validPublishedAt) {
      if (a.publishedAtMs !== b.publishedAtMs) {
        return a.publishedAtMs - b.publishedAtMs;
      }
      return a.record.id.localeCompare(b.record.id);
    }
    if (a.validPublishedAt !== b.validPublishedAt) {
      return a.validPublishedAt ? -1 : 1;
    }
    return a.record.id.localeCompare(b.record.id);
  });

  const selected: T[] = [];
  const selectedIds = new Set<string>();
  const sequence: MemberCohortEntry[] = [];
  const missingPublishedAtIds: string[] = [];

  for (let idx = 0; idx < eligiblePool.length; idx++) {
    const entry = eligiblePool[idx];
    const cohortIndex = Math.floor(idx / MEMBER_COHORT_SIZE);
    const cohortPosition = ((idx % MEMBER_COHORT_SIZE) + 1) as 1 | 2 | 3 | 4 | 5;
    const eligible = cohortPosition === 1 || cohortPosition === MEMBER_COHORT_SIZE;

    if (!entry.validPublishedAt) {
      missingPublishedAtIds.push(entry.record.id);
    }

    sequence.push({
      id: entry.record.id,
      cohortIndex,
      cohortPosition,
      eligible,
      publishedAt: entry.validPublishedAt ? (entry.record.publishedAt as string) : null,
      hasValidPublishedAt: entry.validPublishedAt,
      publishStatus: entry.publishStatus,
    });

    if (eligible && entry.publishStatus === 'PUBLISHED') {
      selected.push(entry.record);
      selectedIds.add(entry.record.id);
    }
  }

  return {
    selected,
    selectedIds,
    sequence,
    missingPublishedAtIds,
  };
}

/**
 * Checks whether a specific Alpha Call ID is eligible for Member visibility & Telegram notifications
 * against the authoritative registry sequence.
 */
export function isAlphaCallSelectedForMember<T extends MemberSelectableAlpha>(
  callId: string,
  registry: readonly T[]
): boolean {
  if (!callId) return false;
  return selectMemberAlphaCalls(registry).selectedIds.has(callId);
}
