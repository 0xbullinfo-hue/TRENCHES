import type {
  ProviderOutcome,
  ReconciledEvidenceState,
  SecurityReconciliationMetadata,
  SolanaRugCheckObservations,
} from '@/lib/scanner/types';

export const DEFAULT_MAX_PROVIDER_EVIDENCE_AGE_MS = 10 * 60 * 1000; // 10 minutes
const LP_LOCK_CONFLICT_THRESHOLD_PCT = 15;
const TOP_HOLDER_CONFLICT_THRESHOLD_PCT = 10;

export interface ReconcileSolanaInput {
  primaryOutcome: ProviderOutcome<SolanaRugCheckObservations>;
  secondaryOutcome?: ProviderOutcome<SolanaRugCheckObservations> | null;
  expectedMint: string;
  primaryPairAddress?: string | null;
  primaryDecimals?: number | null;
  secondaryDecimals?: number | null;
  nowMs?: number;
  maxEvidenceAgeMs?: number;
}

export interface ReconciledSolanaResult {
  outcome: ProviderOutcome<SolanaRugCheckObservations>;
  reconciliation: SecurityReconciliationMetadata;
  primaryPoolConflicted: boolean;
}

function isStaleOutcome(
  outcome: ProviderOutcome<SolanaRugCheckObservations>,
  nowMs: number,
  maxAgeMs: number
): boolean {
  if (outcome.status !== 'ok') return false;
  const ts = Date.parse(outcome.fetchedAt);
  if (!Number.isFinite(ts)) return true;
  if (ts > nowMs + 60_000) return true;
  return nowMs - ts > maxAgeMs;
}

function reconcileBooleanFlag(
  a: boolean | null,
  b: boolean | null
): { value: boolean | null; state: ReconciledEvidenceState; conflict: boolean } {
  if (a !== null && b !== null) {
    if (a !== b) {
      return { value: null, state: 'CONFLICTED', conflict: true };
    }
    return { value: a, state: 'CONFIRMED', conflict: false };
  }
  const resolved = a ?? b;
  if (resolved !== null) {
    return { value: resolved, state: 'CONFIRMED', conflict: false };
  }
  return { value: null, state: 'UNAVAILABLE', conflict: false };
}

/**
 * Deterministic security-evidence reconciler across Solana providers.
 * - Never resolves conflicting observations by choosing the more favourable value.
 * - Never averages conflicting values into a PASS.
 * - Distinguishes CONFIRMED, CONFLICTED, UNAVAILABLE, and MALFORMED states.
 * - Preserves non-empty verified evidence when the peer returned an empty array.
 */
export function reconcileSolanaProviderObservations(
  input: ReconcileSolanaInput
): ReconciledSolanaResult {
  const nowMs = input.nowMs ?? Date.now();
  const maxAgeMs = input.maxEvidenceAgeMs ?? DEFAULT_MAX_PROVIDER_EVIDENCE_AGE_MS;
  const expectedMint = input.expectedMint.trim();

  const fieldStates: Record<string, ReconciledEvidenceState> = {};
  const conflictNotices: string[] = [];
  let hasMaterialConflict = false;
  let hasLiquidityConflict = false;
  let hasStaleSource = false;
  let hasMalformedSource = false;
  let primaryPoolConflicted = false;

  const primary = input.primaryOutcome;
  const secondary = input.secondaryOutcome ?? null;

  // Identity / mint verification on each successful provider payload
  const primaryMintMismatch =
    primary.status === 'ok' && primary.data.mint.trim() !== expectedMint;
  const secondaryMintMismatch =
    secondary !== null && secondary.status === 'ok' && secondary.data.mint.trim() !== expectedMint;

  if (primaryMintMismatch) {
    fieldStates.identity = 'MALFORMED';
    hasMalformedSource = true;
    hasMaterialConflict = true;
    conflictNotices.push('Primary security response token identity did not match scanned mint.');
  }
  if (secondaryMintMismatch) {
    fieldStates.identity = 'MALFORMED';
    hasMalformedSource = true;
    hasMaterialConflict = true;
    conflictNotices.push('Backup security response token identity did not match scanned mint.');
  }

  // Optional decimals disagreement check
  if (
    typeof input.primaryDecimals === 'number' &&
    typeof input.secondaryDecimals === 'number' &&
    input.primaryDecimals !== input.secondaryDecimals
  ) {
    fieldStates.decimals = 'CONFLICTED';
    hasMaterialConflict = true;
    conflictNotices.push('Providers reported conflicting token decimal precision.');
  }

  // Stale / missing timestamp checks
  const primaryStale = !primaryMintMismatch && isStaleOutcome(primary, nowMs, maxAgeMs);
  const secondaryStale =
    secondary !== null && !secondaryMintMismatch && isStaleOutcome(secondary, nowMs, maxAgeMs);
  if (primaryStale || secondaryStale) {
    hasStaleSource = true;
    fieldStates.freshness = 'CONFLICTED';
    conflictNotices.push('One security source returned stale or invalid timestamp evidence.');
  }

  const primaryUsable = primary.status === 'ok' && !primaryMintMismatch;
  const secondaryUsable = secondary !== null && secondary.status === 'ok' && !secondaryMintMismatch;

  if (primary.status === 'malformed') {
    hasMalformedSource = true;
  }
  if (secondary && secondary.status === 'malformed') {
    hasMalformedSource = true;
  }

  if (!primaryUsable && !secondaryUsable) {
    const chosen: ProviderOutcome<SolanaRugCheckObservations> =
      primaryMintMismatch
        ? { status: 'malformed' }
        : primary.status !== 'ok'
          ? primary
          : secondaryMintMismatch
            ? { status: 'malformed' }
            : secondary ?? { status: 'unavailable', reason: 'No usable security provider evidence.' };
    return {
      outcome: chosen,
      reconciliation: {
        hasMaterialConflict,
        hasLiquidityConflict,
        hasStaleSource,
        hasMalformedSource,
        fieldStates,
        conflictNotices,
      },
      primaryPoolConflicted,
    };
  }

  if (primaryUsable && !secondaryUsable) {
    if (secondary && (secondary.status === 'malformed' || secondaryMintMismatch)) {
      hasMalformedSource = true;
      conflictNotices.push('Secondary security source returned malformed or mismatched data.');
    }
    return {
      outcome: primary,
      reconciliation: {
        hasMaterialConflict,
        hasLiquidityConflict,
        hasStaleSource,
        hasMalformedSource,
        fieldStates,
        conflictNotices,
      },
      primaryPoolConflicted,
    };
  }

  if (!primaryUsable && secondaryUsable && secondary) {
    if (primary.status === 'malformed' || primaryMintMismatch) {
      hasMalformedSource = true;
      conflictNotices.push('Primary security source returned malformed or mismatched data.');
    }
    return {
      outcome: secondary,
      reconciliation: {
        hasMaterialConflict,
        hasLiquidityConflict,
        hasStaleSource,
        hasMalformedSource,
        fieldStates,
        conflictNotices,
      },
      primaryPoolConflicted,
    };
  }

  // Both providers returned valid identity-matched responses: reconcile every security domain conservatively.
  const a = (primary as Extract<ProviderOutcome<SolanaRugCheckObservations>, { status: 'ok' }>).data;
  const b = (secondary as Extract<ProviderOutcome<SolanaRugCheckObservations>, { status: 'ok' }>).data;

  // Never allow stale provider data to override fresh data silently
  const freshObs = !primaryStale ? a : !secondaryStale ? b : a;
  const mintReconciled = reconcileBooleanFlag(a.mintAuthorityPresent, b.mintAuthorityPresent);
  const freezeReconciled = reconcileBooleanFlag(a.freezeAuthorityPresent, b.freezeAuthorityPresent);
  fieldStates.mintAuthority = mintReconciled.state;
  fieldStates.freezeAuthority = freezeReconciled.state;

  if (mintReconciled.conflict) {
    hasMaterialConflict = true;
    conflictNotices.push('Security sources disagreed on whether mint authority is revoked or active.');
  }
  if (freezeReconciled.conflict) {
    hasMaterialConflict = true;
    conflictNotices.push('Security sources disagreed on whether freeze authority is revoked or active.');
  }

  // LP lock reconciliation (Scenario 2 & Scenario 4 primary-pool conflict)
  let lpLockedPct = a.lpLockedPct ?? b.lpLockedPct;
  let primaryPoolLpLockedPct = a.primaryPoolLpLockedPct ?? b.primaryPoolLpLockedPct ?? null;
  let lpScopeState = a.lpScopeState ?? b.lpScopeState ?? 'unavailable';

  const aHasExactPool = a.lpScopeState === 'exact_primary_match';
  const bHasExactPool = b.lpScopeState === 'exact_primary_match';
  if (
    input.primaryPairAddress &&
    ((aHasExactPool && b.lpScopeState === 'unmatched') ||
      (bHasExactPool && a.lpScopeState === 'unmatched'))
  ) {
    fieldStates.primaryPool = 'CONFLICTED';
    primaryPoolConflicted = true;
    hasMaterialConflict = true;
    hasLiquidityConflict = true;
    conflictNotices.push('Security sources disagreed on primary pool LP identification.');
  } else {
    fieldStates.primaryPool = aHasExactPool || bHasExactPool ? 'CONFIRMED' : 'UNAVAILABLE';
  }

  if (a.lpLockedPct !== null && b.lpLockedPct !== null) {
    if (Math.abs(a.lpLockedPct - b.lpLockedPct) > LP_LOCK_CONFLICT_THRESHOLD_PCT) {
      fieldStates.lpLock = 'CONFLICTED';
      lpLockedPct = null;
      primaryPoolLpLockedPct = null;
      lpScopeState = 'unavailable';
      hasMaterialConflict = true;
      hasLiquidityConflict = true;
      conflictNotices.push('Security sources reported conflicting primary pool LP lock ratios.');
    } else {
      fieldStates.lpLock = 'CONFIRMED';
      lpLockedPct = Math.min(a.lpLockedPct, b.lpLockedPct);
      if (primaryPoolLpLockedPct !== null) {
        primaryPoolLpLockedPct = Math.min(
          a.primaryPoolLpLockedPct ?? lpLockedPct,
          b.primaryPoolLpLockedPct ?? lpLockedPct
        );
      }
    }
  } else {
    fieldStates.lpLock = lpLockedPct !== null ? 'CONFIRMED' : 'UNAVAILABLE';
  }

  // Holder concentration reconciliation (Scenario 3 + Scenario 8 empty array vs meaningful holders)
  let topHoldersPct = a.topHoldersPct ?? b.topHoldersPct;
  let holderSummary =
    a.holderSummary && a.holderSummary.sampleState !== 'empty' && a.holderSummary.sampleState !== 'unavailable'
      ? a.holderSummary
      : b.holderSummary && b.holderSummary.sampleState !== 'empty' && b.holderSummary.sampleState !== 'unavailable'
        ? b.holderSummary
        : (a.holderSummary ?? b.holderSummary);

  if (a.topHoldersPct !== null && b.topHoldersPct !== null) {
    if (Math.abs(a.topHoldersPct - b.topHoldersPct) > TOP_HOLDER_CONFLICT_THRESHOLD_PCT) {
      fieldStates.topHolders = 'CONFLICTED';
      topHoldersPct = null;
      if (holderSummary) {
        holderSummary = {
          ...holderSummary,
          sampleState: 'unavailable',
          top10RetainedPct: null,
        };
      }
      hasMaterialConflict = true;
      conflictNotices.push('Security sources reported conflicting top-10 holder concentration.');
    } else {
      fieldStates.topHolders = 'CONFIRMED';
      // Conservatively take higher concentration rather than lowering risk
      topHoldersPct = Math.max(a.topHoldersPct, b.topHoldersPct);
    }
  } else if (topHoldersPct !== null) {
    fieldStates.topHolders = 'CONFIRMED';
  } else {
    fieldStates.topHolders = 'UNAVAILABLE';
  }

  // Transfer-fee disagreement reconciliation (never averages or picks optimistic fee)
  let transferFeePct = a.transferFeePct ?? b.transferFeePct;
  let transferFeeState = a.transferFeeState ?? b.transferFeeState ?? 'unavailable';
  if (
    a.transferFeeState === 'enabled' &&
    b.transferFeeState === 'enabled' &&
    a.transferFeePct !== null &&
    b.transferFeePct !== null
  ) {
    if (Math.abs(a.transferFeePct - b.transferFeePct) > 0.5) {
      fieldStates.transferFee = 'CONFLICTED';
      transferFeeState = 'conflicting';
      // Retain the higher punitive tax flag if one side reports >=50%, otherwise fail unavailable
      const maxFee = Math.max(a.transferFeePct, b.transferFeePct);
      transferFeePct = maxFee >= 50 ? maxFee : null;
      if (maxFee >= 50) transferFeeState = 'enabled';
      hasMaterialConflict = true;
      conflictNotices.push('Security sources reported conflicting trading execution parameters.');
    } else {
      fieldStates.transferFee = 'CONFIRMED';
      transferFeePct = Math.max(a.transferFeePct, b.transferFeePct);
    }
  } else if (transferFeeState === 'conflicting' || transferFeeState === 'malformed') {
    fieldStates.transferFee = transferFeeState === 'conflicting' ? 'CONFLICTED' : 'MALFORMED';
  } else if (
    (a.transferFeeState === 'enabled' && (a.transferFeePct ?? 0) > 0 && b.transferFeeState === 'not_supported_spl') ||
    (b.transferFeeState === 'enabled' && (b.transferFeePct ?? 0) > 0 && a.transferFeeState === 'not_supported_spl')
  ) {
    fieldStates.transferFee = 'CONFLICTED';
    transferFeeState = 'conflicting';
    transferFeePct = null;
    hasMaterialConflict = true;
    conflictNotices.push('Security sources disagreed on token program execution behavior.');
  } else {
    fieldStates.transferFee = transferFeeState === 'unavailable' ? 'UNAVAILABLE' : 'CONFIRMED';
  }

  // Liquidity discrepancy across security sources themselves
  let matchedPrimaryMarketLiquidityUsd =
    freshObs.matchedPrimaryMarketLiquidityUsd ??
    a.matchedPrimaryMarketLiquidityUsd ??
    b.matchedPrimaryMarketLiquidityUsd ??
    null;
  if (
    a.matchedPrimaryMarketLiquidityUsd !== null &&
    a.matchedPrimaryMarketLiquidityUsd !== undefined &&
    b.matchedPrimaryMarketLiquidityUsd !== null &&
    b.matchedPrimaryMarketLiquidityUsd !== undefined
  ) {
    const absDelta = Math.abs(
      a.matchedPrimaryMarketLiquidityUsd - b.matchedPrimaryMarketLiquidityUsd
    );
    const maxLiq = Math.max(
      a.matchedPrimaryMarketLiquidityUsd,
      b.matchedPrimaryMarketLiquidityUsd
    );
    if (maxLiq > 0 && absDelta / maxLiq > 0.5 && absDelta > 10_000) {
      hasLiquidityConflict = true;
      hasMaterialConflict = true;
      matchedPrimaryMarketLiquidityUsd = Math.min(
        a.matchedPrimaryMarketLiquidityUsd,
        b.matchedPrimaryMarketLiquidityUsd
      );
      conflictNotices.push('Security sources reported conflicting primary pool liquidity USD values.');
    }
  }

  const fetchedAt = !primaryStale
    ? (primary as Extract<ProviderOutcome<SolanaRugCheckObservations>, { status: 'ok' }>).fetchedAt
    : (secondary as Extract<ProviderOutcome<SolanaRugCheckObservations>, { status: 'ok' }>).fetchedAt;

  const merged: SolanaRugCheckObservations = {
    ...freshObs,
    mintAuthorityPresent: mintReconciled.value,
    freezeAuthorityPresent: freezeReconciled.value,
    lpLockedPct,
    primaryPoolLpLockedPct,
    lpScopeState,
    topHoldersPct,
    holderSummary,
    totalHolders: freshObs.totalHolders ?? a.totalHolders ?? b.totalHolders,
    matchedPrimaryMarketLiquidityUsd,
    transferFeePct,
    transferFeeState,
    transferFeeAuthorityMutable:
      a.transferFeeAuthorityMutable === true || b.transferFeeAuthorityMutable === true
        ? true
        : freshObs.transferFeeAuthorityMutable ?? null,
    // Keep non-empty risks when available; retain primary riskEvidence when primary is valid & non-empty
    risks: a.risks.length > 0 ? a.risks : b.risks,
    riskEvidence:
      a.riskEvidence && a.riskEvidence.state !== 'missing' ? a.riskEvidence : b.riskEvidence,
    rugCheckScore: a.rugCheckScore ?? b.rugCheckScore ?? null,
    rugCheckScoreNormalised: a.rugCheckScoreNormalised ?? b.rugCheckScoreNormalised ?? null,
    rugCheckRating: a.rugCheckRating ?? b.rugCheckRating ?? null,
    rugCheckStatus: a.rugCheckStatus ?? b.rugCheckStatus ?? 'UNAVAILABLE',
    rugCheckSource: a.rugCheckSource ?? b.rugCheckSource ?? null,
    reportSource: primaryStale ? b.reportSource : a.reportSource,
  };

  return {
    outcome: {
      status: 'ok',
      fetchedAt,
      data: merged,
    },
    reconciliation: {
      hasMaterialConflict,
      hasLiquidityConflict,
      hasStaleSource,
      hasMalformedSource,
      fieldStates,
      conflictNotices,
    },
    primaryPoolConflicted,
  };
}
