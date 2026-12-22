import type {
  HolderSampleState,
  LiquidityDiscrepancyState,
  LpScopeState,
  OwnershipState,
  ParsedScannerInput,
  PoolIdentificationConfidence,
  ProviderOutcome,
  RiskClassificationBand,
  ScanConfidence,
  SolanaTransferFeeState,
} from './types';

export interface ConfidenceInput {
  classification: RiskClassificationBand;
  isEvm: boolean;
  securityProviderStatus: ProviderOutcome<unknown>['status'];
  globalCoverage: number;
  liquidityDiscrepancyState: LiquidityDiscrepancyState;
  primaryLiquidityUsd: number | null;
  primaryPoolSharePct: number | null;
  poolIdentificationConfidence: PoolIdentificationConfidence;
  lpScopeState: LpScopeState;
  holderSampleState: HolderSampleState;
  resolvedFrom: ParsedScannerInput['kind'];
  isOpenSource: boolean | null;
  fewerThanEightRetained: boolean;
  isProxy: boolean | null;
  ownershipState: OwnershipState | null;
  canTakeBackOwnership: boolean | null;
  transferFeeState: SolanaTransferFeeState | null;
  isFallbackProvider?: boolean;
  hasMaterialConflict?: boolean;
  hasStaleOrMalformedSecondary?: boolean;
  deterministicPolicyEnabled?: boolean;
}

const VALID_CLASSIFICATIONS = new Set<RiskClassificationBand>([
  'LOW RISK',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
  'UNVERIFIED',
]);

const VALID_POOL_CONF = new Set<PoolIdentificationConfidence>([
  'HIGH',
  'MEDIUM',
  'LOW',
  'UNKNOWN',
]);

const VALID_LP_SCOPES = new Set<LpScopeState>([
  'exact_primary_match',
  'liquidity_fallback',
  'unmatched',
  'unavailable',
]);

const VALID_HOLDER_SAMPLE_STATES = new Set<HolderSampleState>([
  'complete',
  'provider_truncated',
  'empty',
  'unavailable',
  'malformed',
]);

const VALID_LIQ_DISCREPANCY_STATES = new Set<LiquidityDiscrepancyState>([
  'consistent',
  'confirmed_contradiction',
  'incomplete_indexing',
  'missing_pool_match',
  'stale_provider_data',
  'unavailable_liquidity_evidence',
]);

const VALID_OWNERSHIP_STATES = new Set<OwnershipState>([
  'verified_active_ownership',
  'remaining_privileged_roles',
  'verified_renounced_ownership',
  'unknown_ownership',
]);

const VALID_SOL_FEE_STATES = new Set<SolanaTransferFeeState>([
  'enabled',
  'disabled',
  'not_supported_spl',
  'unknown_enabled',
  'unavailable',
  'malformed',
  'conflicting',
]);

const VALID_RESOLVED_FROM = new Set<ParsedScannerInput['kind']>([
  'solana_address',
  'evm_address',
  'dexscreener_token_url',
  'dexscreener_pair_url',
]);

/**
 * Identifies candidate P5 deterministic confidence triggers that would downgrade
 * overall scan confidence from HIGH to MEDIUM when P5 is enabled.
 */
export function detectCandidateP5ConfidenceTriggers(input: ConfidenceInput): string[] {
  const triggers: string[] = [];

  if (input.fewerThanEightRetained === true) {
    triggers.push('fewer_than_eight_retained_holders');
  }
  if (input.holderSampleState === 'empty' || input.holderSampleState === 'unavailable') {
    triggers.push(`holder_sample_${input.holderSampleState}`);
  }
  if (input.isEvm && input.canTakeBackOwnership === true) {
    triggers.push('evm_reclaim_capability_unverified_controller');
  }
  if (
    !input.isEvm &&
    (input.transferFeeState === null ||
      !VALID_SOL_FEE_STATES.has(input.transferFeeState) ||
      (input.transferFeeState !== 'not_supported_spl' &&
        input.transferFeeState !== 'enabled' &&
        input.transferFeeState !== 'disabled'))
  ) {
    triggers.push(`solana_transfer_fee_${input.transferFeeState ?? 'null'}`);
  }

  return triggers;
}

/**
 * Single centralized deterministic confidence engine.
 * - Never deducts numeric score points.
 * - Explicit enum allowlists ensure no undefined/null/unrecognized input can fall through to HIGH.
 * - Exact boundaries: coverage 0.65 (LOW vs MEDIUM), 0.85 (MEDIUM vs HIGH),
 *   pool share 0.60 (MEDIUM vs HIGH-eligible).
 * - Overall scan confidence is independent of individual critical-finding confidence.
 */
export function computeScanConfidence(input: ConfidenceInput): ScanConfidence {
  // Priority 1 — Baseline LOW conditions (always active)
  if (!VALID_CLASSIFICATIONS.has(input.classification) || input.classification === 'UNVERIFIED') {
    return 'LOW';
  }
  if (input.securityProviderStatus !== 'ok') {
    return 'LOW';
  }
  if (!Number.isFinite(input.globalCoverage) || input.globalCoverage < 0.65) {
    return 'LOW';
  }
  if (
    !VALID_LIQ_DISCREPANCY_STATES.has(input.liquidityDiscrepancyState) ||
    input.liquidityDiscrepancyState === 'confirmed_contradiction'
  ) {
    return 'LOW';
  }
  if (input.hasMaterialConflict === true) {
    return 'LOW';
  }
  if (
    input.primaryLiquidityUsd === null ||
    !Number.isFinite(input.primaryLiquidityUsd) ||
    input.primaryLiquidityUsd < 0
  ) {
    return 'LOW';
  }
  if (
    !VALID_POOL_CONF.has(input.poolIdentificationConfidence) ||
    input.poolIdentificationConfidence === 'LOW' ||
    input.poolIdentificationConfidence === 'UNKNOWN'
  ) {
    return 'LOW';
  }
  if (
    input.primaryPoolSharePct === null ||
    !Number.isFinite(input.primaryPoolSharePct) ||
    input.primaryPoolSharePct < 0 ||
    input.primaryPoolSharePct > 1
  ) {
    return 'LOW';
  }
  if (
    !VALID_HOLDER_SAMPLE_STATES.has(input.holderSampleState) ||
    input.holderSampleState === 'malformed'
  ) {
    return 'LOW';
  }
  if (!VALID_LP_SCOPES.has(input.lpScopeState)) {
    return 'LOW';
  }
  if (!VALID_RESOLVED_FROM.has(input.resolvedFrom)) {
    return 'LOW';
  }
  if (
    input.isEvm &&
    input.ownershipState !== null &&
    !VALID_OWNERSHIP_STATES.has(input.ownershipState)
  ) {
    return 'LOW';
  }

  // Priority 2A — Baseline MEDIUM conditions (always active)
  if (input.isFallbackProvider === true) return 'MEDIUM';
  if (input.hasStaleOrMalformedSecondary === true) return 'MEDIUM';
  if (input.globalCoverage < 0.85) return 'MEDIUM';
  if (input.isEvm && input.isOpenSource !== true) return 'MEDIUM';
  if (input.resolvedFrom === 'dexscreener_pair_url') return 'MEDIUM';
  if (input.primaryPoolSharePct < 0.6) return 'MEDIUM';
  if (input.poolIdentificationConfidence !== 'HIGH') return 'MEDIUM';
  if (input.lpScopeState !== 'exact_primary_match') return 'MEDIUM';
  if (
    input.liquidityDiscrepancyState === 'incomplete_indexing' ||
    input.liquidityDiscrepancyState === 'missing_pool_match' ||
    input.liquidityDiscrepancyState === 'stale_provider_data'
  ) {
    return 'MEDIUM';
  }
  if (
    input.isEvm &&
    (input.isProxy !== false ||
      input.ownershipState === 'unknown_ownership' ||
      input.ownershipState === null)
  ) {
    return 'MEDIUM';
  }

  // Priority 2B — Candidate P5 deterministic extensions (active when P5 is enabled)
  if (input.deterministicPolicyEnabled === true) {
    const p5Triggers = detectCandidateP5ConfidenceTriggers(input);
    if (p5Triggers.length > 0) {
      return 'MEDIUM';
    }
  }

  // Priority 3 — HIGH only when every required check is verified and clean
  return 'HIGH';
}
