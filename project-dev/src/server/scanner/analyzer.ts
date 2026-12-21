import {
  computeScanConfidence,
  detectCandidateP5ConfidenceTriggers,
  type ConfidenceInput,
} from '@/lib/scanner/confidence';
import { verifyMarketSnapshotPair } from '@/lib/scanner/pair-verification';
import {
  classifyEvmOwnerAddress,
  evaluateCreatorExposureFactor,
  evaluateEvmTaxFactor,
  evaluateHolderConcentrationFactor,
  evaluateLiquidityDepthFactor,
  evaluateLpLockFactor,
  evaluateMcapRatioFactor,
  evaluatePoolAgeFactor,
  evaluatePoolShareFactor,
  evaluateSolanaInsiderFactor,
  evaluateSolanaTransferFeeFactor,
  resolveOwnershipState,
  roundHalfUp,
  SOLANA_TOKEN_2022_PROGRAM,
  type FactorEvalResult,
} from '@/lib/scanner/normalizers';
import {
  APPLICABLE_WEIGHTS,
  assertWeightTotals,
  CANONICAL_SCORING_CHECKS,
} from '@/lib/scanner/scoring-ledger';
import type {
  DexScreenerMarketSnapshot,
  EvmGoPlusObservations,
  HolderSampleState,
  LiquidityDiscrepancyState,
  LpScopeState,
  OwnershipState,
  ParsedScannerInput,
  PolicyGapRecord,
  PoolIdentificationConfidence,
  ProviderOutcome,
  RiskClassificationBand,
  ScanConfidence,
  ScannerChain,
  ScoringCategoryId,
  SecurityReconciliationMetadata,
  SolanaRugCheckObservations,
} from '@/lib/scanner/types';

export interface ScannerPolicyGates {
  enableCandidateR1R5Ownership: boolean;
  enableUniversalReclaimMediumCap: boolean;
  enableEvmOptionF2: boolean;
  enableStrictLpFallbackUnavailable: boolean;
  enableDeterministicConfidencePolicy: boolean;
  goPlusTaxUnitContractVerified: boolean;
}

export const DEFAULT_SCANNER_POLICY_GATES: Readonly<ScannerPolicyGates> = Object.freeze({
  enableCandidateR1R5Ownership: false,
  enableUniversalReclaimMediumCap: false,
  enableEvmOptionF2: false,
  enableStrictLpFallbackUnavailable: false,
  enableDeterministicConfidencePolicy: false,
  goPlusTaxUnitContractVerified: false,
});

export const CANDIDATE_OWNER_APPROVAL_GATES: Readonly<ScannerPolicyGates> = Object.freeze({
  enableCandidateR1R5Ownership: true,
  enableUniversalReclaimMediumCap: true,
  enableEvmOptionF2: true,
  enableStrictLpFallbackUnavailable: true,
  enableDeterministicConfidencePolicy: true,
  goPlusTaxUnitContractVerified: true,
});

/**
 * Returns a fresh immutable ScannerPolicyGates object defaulting every unapproved gate to false.
 * Prevents callers or tests from mutating shared default/candidate gate objects.
 */
export function createScannerPolicyGates(
  overrides: Partial<ScannerPolicyGates> = {}
): Readonly<ScannerPolicyGates> {
  return Object.freeze({
    enableCandidateR1R5Ownership: overrides.enableCandidateR1R5Ownership === true,
    enableUniversalReclaimMediumCap: overrides.enableUniversalReclaimMediumCap === true,
    enableEvmOptionF2: overrides.enableEvmOptionF2 === true,
    enableStrictLpFallbackUnavailable: overrides.enableStrictLpFallbackUnavailable === true,
    enableDeterministicConfidencePolicy: overrides.enableDeterministicConfidencePolicy === true,
    goPlusTaxUnitContractVerified: overrides.goPlusTaxUnitContractVerified === true,
  });
}

export interface AnalyzeTokenSecurityInput {
  chain: ScannerChain;
  resolvedFrom: ParsedScannerInput['kind'];
  market: DexScreenerMarketSnapshot;
  marketFetchedAt: string;
  sameChainPoolCount: number | null;
  sameChainAggregateLiquidityUsd: number | null;
  primaryPoolSharePct: number | null;
  securityOutcome:
    | { provider: 'rugcheck'; outcome: ProviderOutcome<SolanaRugCheckObservations> }
    | { provider: 'goplus'; outcome: ProviderOutcome<EvmGoPlusObservations> };
  // Post-v1 RPC verification hooks (strictly unavailable/false in v1)
  verifiedCallableSelfdestructPath?: boolean;
  verifiedActiveController?: boolean;
  // Optional pre-verified metadata/transfer risk classification override (only for unit tests of verified enums)
  verifiedSolanaMetadataRiskLevel?: 'none' | 'warn' | 'danger' | null;
  verifiedSolanaTransferRestrictionRiskLevel?: 'none' | 'warn' | 'danger' | null;
  // Optional Solana insider supply % if computed from full holder list
  solanaInsiderSupplyPct?: number | null;
  duplicatePairConflict?: boolean;
  reconciliation?: SecurityReconciliationMetadata | null;
  nowMs?: number;
}

export interface EvaluatedCheckResult {
  checkId: string;
  category: ScoringCategoryId;
  weight: number;
  state: 'PASS' | 'WARN' | 'FAIL' | 'UNAVAILABLE';
  factor: number | null;
  contribution: number;
  note: string | null;
}

export interface CriticalOverrideFinding {
  code:
    | 'CRIT_HONEYPOT_CONFIRMED'
    | 'CRIT_PUNITIVE_TAX'
    | 'CRIT_HIDDEN_OWNER_WITH_PRIVILEGE'
    | 'CRIT_SELFDESTRUCT_ACTIVE';
  findingConfidence: 'HIGH' | 'MEDIUM';
  reason: string;
}

export interface SecurityAnalysisReport {
  classificationStatus: 'SCORED' | 'CRITICAL_OVERRIDE' | 'UNVERIFIED';
  classification: RiskClassificationBand;
  finalScore: number | null;
  rawEvaluatedScore: number | null;
  coverageAdjustedScore: number | null;
  confidence: ScanConfidence;
  coverage: {
    weightEvaluated: number;
    weightApplicable: number;
    ratio: number;
    byCategory: Record<ScoringCategoryId, { evaluated: number; applicable: number; ratio: number }>;
  };
  ownershipState: OwnershipState | null;
  lpScopeState: LpScopeState;
  liquidityDiscrepancyState: LiquidityDiscrepancyState;
  poolIdentificationConfidence: PoolIdentificationConfidence;
  appliedCeilings: Array<{ reason: string; maxScore: number }>;
  criticalOverrides: CriticalOverrideFinding[];
  unverifiedReasons: string[];
  policyGaps: PolicyGapRecord[];
  policyGapNotices: string[];
  limitations: string[];
  checks: EvaluatedCheckResult[];
}

function bandFromScore(score: number): Exclude<RiskClassificationBand, 'UNVERIFIED'> {
  if (score >= 90) return 'LOW RISK';
  if (score >= 70) return 'MEDIUM';
  if (score >= 40) return 'HIGH';
  return 'CRITICAL';
}

function combineWorstFactor(factors: FactorEvalResult[]): FactorEvalResult {
  const nonNull = factors.filter((f) => f.state !== 'UNAVAILABLE' && f.factor !== null);
  if (nonNull.length === 0) return { state: 'UNAVAILABLE', factor: null };
  if (nonNull.some((f) => f.state === 'FAIL')) return { state: 'FAIL', factor: 0.0 };
  const warns = nonNull.filter((f) => f.state === 'WARN');
  if (warns.length > 0) {
    const minFactor = Math.min(...warns.map((w) => w.factor as number));
    return { state: 'WARN', factor: minFactor };
  }
  return { state: 'PASS', factor: 1.0 };
}

function resolvePoolIdentificationConfidence(input: {
  market: DexScreenerMarketSnapshot;
  resolvedFrom: ParsedScannerInput['kind'];
  primaryPoolSharePct: number | null;
  liquidityDiscrepancyState: LiquidityDiscrepancyState;
  lpScopeState: LpScopeState;
  isEvm: boolean;
}): PoolIdentificationConfidence {
  if (input.market.liquidityUsd === null || !Number.isFinite(input.market.liquidityUsd)) {
    return 'UNKNOWN';
  }
  if (input.liquidityDiscrepancyState === 'confirmed_contradiction') {
    return 'LOW';
  }
  if (input.resolvedFrom === 'dexscreener_pair_url') {
    return 'MEDIUM';
  }
  if (
    input.primaryPoolSharePct === null ||
    !Number.isFinite(input.primaryPoolSharePct) ||
    input.primaryPoolSharePct < 0 ||
    input.primaryPoolSharePct > 1
  ) {
    return 'LOW';
  }
  if (input.primaryPoolSharePct < 0.6) {
    return 'MEDIUM';
  }
  if (!input.isEvm && input.lpScopeState !== 'exact_primary_match') {
    return 'MEDIUM';
  }
  return 'HIGH';
}

/**
 * Pure deterministic Stage 3.2.9 token security analyzer.
 * Contains zero I/O, zero unapproved compound overrides, zero `CRIT_BALANCE_MUTATION`,
 * zero permanent-delegate HIGH cap, enforces HIGH 69 ceiling for confirmed `ownerChangeBalance`,
 * and keeps all unapproved policy/evidence gates immutable and disabled by default.
 */
export function analyzeTokenSecurity(
  input: AnalyzeTokenSecurityInput,
  gates: Readonly<ScannerPolicyGates> = DEFAULT_SCANNER_POLICY_GATES
): SecurityAnalysisReport {
  assertWeightTotals(CANONICAL_SCORING_CHECKS);
  const resolvedGates = createScannerPolicyGates(gates);

  const isEvm = input.chain !== 'SOLANA';
  const weightApplicable = APPLICABLE_WEIGHTS[input.chain];
  const secOk = input.securityOutcome.outcome.status === 'ok';
  const solObs =
    !isEvm && input.securityOutcome.provider === 'rugcheck' && input.securityOutcome.outcome.status === 'ok'
      ? input.securityOutcome.outcome.data
      : null;
  const evmObs =
    isEvm && input.securityOutcome.provider === 'goplus' && input.securityOutcome.outcome.status === 'ok'
      ? input.securityOutcome.outcome.data
      : null;

  const checks: EvaluatedCheckResult[] = [];
  const appliedCeilings: Array<{ reason: string; maxScore: number }> = [];
  const criticalOverrides: CriticalOverrideFinding[] = [];
  const unverifiedReasons: string[] = [];
  const policyGaps: PolicyGapRecord[] = [];
  const limitations: string[] = [];

  function addPolicyGap(gap: PolicyGapRecord): void {
    policyGaps.push(gap);
  }

  // Ownership state (EVM only — never populated on SOLANA)
  let ownershipState: OwnershipState | null = null;
  if (isEvm) {
    if (evmObs && resolvedGates.enableCandidateR1R5Ownership) {
      ownershipState = resolveOwnershipState({
        ownerType: classifyEvmOwnerAddress(evmObs.ownerAddress),
        canTakeBackOwnership: evmObs.canTakeBackOwnership,
        isProxy: evmObs.isProxy,
        hiddenOwner: evmObs.hiddenOwner,
        ownerChangeBalance: evmObs.ownerChangeBalance,
        isMintable: evmObs.isMintable,
        transferPausable: evmObs.transferPausable ?? null,
        slippageModifiable: evmObs.slippageModifiable ?? null,
        antiWhaleModifiable: evmObs.antiWhaleModifiable ?? null,
      });
    } else {
      ownershipState = 'unknown_ownership';
      if (evmObs && !resolvedGates.enableCandidateR1R5Ownership) {
        addPolicyGap({
          policyId: 'P1',
          disabledPolicy: 'enableCandidateR1R5Ownership',
          affectedCheck: 'auth_ownership_control',
          reason:
            'Candidate R1-R5 ownership precedence is gated off pending owner approval; ownershipState remains unknown_ownership.',
          resultIncomplete: true,
          classificationRestricted: true,
        });
      }
    }
  }

  // Step 0: Mandatory Pair-First Verification Gate (validate pair & denomination before liquidity)
  const pairVerification = verifyMarketSnapshotPair(input.market, input.chain);
  const isPairVerified = pairVerification.status === 'verified';
  const hasVerifiedUsdLiquidity =
    isPairVerified && pairVerification.usdConversionStatus === 'verified';

  // LP Scope state
  const lpScopeState: LpScopeState = !isPairVerified
    ? 'unavailable'
    : solObs
      ? (solObs.lpScopeState ?? (solObs.lpLockedPct !== null ? 'exact_primary_match' : 'unavailable'))
      : evmObs
        ? (evmObs.lpScopeState ?? (evmObs.lpLockedPct !== null ? 'exact_primary_match' : 'unavailable'))
        : 'unavailable';

  // Liquidity discrepancy state (Option A single-owner; no Delta_contra penalty or 79 cap)
  let liquidityDiscrepancyState: LiquidityDiscrepancyState = 'unavailable_liquidity_evidence';
  const primaryLiqUsd = hasVerifiedUsdLiquidity ? input.market.liquidityUsd : null;
  const pairAge = isPairVerified ? input.market.pairAgeSeconds : null;

  if (!isPairVerified) {
    liquidityDiscrepancyState =
      pairVerification.failureReason === 'duplicate_pair_conflict' ||
      input.duplicatePairConflict === true
        ? 'confirmed_contradiction'
        : 'unavailable_liquidity_evidence';
    limitations.push(
      `Pair verification unresolved (${pairVerification.failureReason ?? 'unknown'}): liquidity findings withheld until pair and denomination are confirmed.`
    );
  } else if (
    input.duplicatePairConflict === true ||
    input.reconciliation?.hasLiquidityConflict === true
  ) {
    liquidityDiscrepancyState = 'confirmed_contradiction';
    limitations.push('Contradictory pool liquidity evidence detected across provider records.');
  } else if (!hasVerifiedUsdLiquidity || primaryLiqUsd === null || !Number.isFinite(primaryLiqUsd)) {
    liquidityDiscrepancyState = 'unavailable_liquidity_evidence';
    if (pairVerification.usdConversionStatus === 'missing_conversion') {
      limitations.push(
        `USD liquidity conversion unavailable for ${pairVerification.pairLabel ?? pairVerification.denomination ?? 'pair'}; retaining raw denomination only.`
      );
    }
  } else if (isEvm) {
    if (input.resolvedFrom === 'dexscreener_pair_url') {
      liquidityDiscrepancyState = 'missing_pool_match';
      limitations.push('Single-pair URL lookup: sibling pools on chain not scanned.');
    } else if (pairAge !== null && pairAge < 900) {
      liquidityDiscrepancyState = 'stale_provider_data';
    } else {
      liquidityDiscrepancyState = 'unavailable_liquidity_evidence';
      limitations.push('No independent second USD liquidity provider available on EVM in v1.');
    }
  } else if (solObs) {
    if (input.resolvedFrom === 'dexscreener_pair_url') {
      liquidityDiscrepancyState = 'missing_pool_match';
      limitations.push('Single-pair URL lookup: sibling pools on chain not scanned.');
    } else if (pairAge !== null && pairAge < 900) {
      liquidityDiscrepancyState = 'stale_provider_data';
    } else if (lpScopeState === 'liquidity_fallback' || lpScopeState === 'unmatched') {
      liquidityDiscrepancyState = 'missing_pool_match';
    } else if (
      lpScopeState === 'exact_primary_match' &&
      typeof solObs.matchedPrimaryMarketLiquidityUsd === 'number' &&
      Number.isFinite(solObs.matchedPrimaryMarketLiquidityUsd)
    ) {
      const a = primaryLiqUsd;
      const b = solObs.matchedPrimaryMarketLiquidityUsd;
      const absDelta = Math.abs(a - b);
      const relSpread = Math.max(a, b) > 0 ? absDelta / Math.max(a, b) : 0;
      if (relSpread > 0.5 && absDelta > 10_000) {
        liquidityDiscrepancyState = 'confirmed_contradiction';
      } else {
        liquidityDiscrepancyState = 'consistent';
      }
    } else if (
      input.sameChainAggregateLiquidityUsd !== null &&
      solObs.totalMarketLiquidityUsd !== null &&
      Number.isFinite(solObs.totalMarketLiquidityUsd)
    ) {
      const a = input.sameChainAggregateLiquidityUsd;
      const b = solObs.totalMarketLiquidityUsd;
      const absDelta = Math.abs(a - b);
      const relSpread = Math.max(a, b) > 0 ? absDelta / Math.max(a, b) : 0;
      if (relSpread > 0.5 && absDelta > 10_000) {
        liquidityDiscrepancyState =
          input.sameChainPoolCount !== null && input.sameChainPoolCount > 1 && b > 0 && b < a
            ? 'incomplete_indexing'
            : 'confirmed_contradiction';
      } else {
        liquidityDiscrepancyState = 'consistent';
      }
    } else {
      liquidityDiscrepancyState = 'unavailable_liquidity_evidence';
    }
  }

  const poolIdentificationConfidence = resolvePoolIdentificationConfidence({
    market: input.market,
    resolvedFrom: input.resolvedFrom,
    primaryPoolSharePct: input.primaryPoolSharePct,
    liquidityDiscrepancyState,
    lpScopeState,
    isEvm,
  });

  function pushCheck(
    checkId: string,
    res: FactorEvalResult,
    note: string | null = null
  ): void {
    const def = CANONICAL_SCORING_CHECKS.find((c) => c.checkId === checkId);
    if (!def) throw new Error(`Unknown checkId: ${checkId}`);
    const weight = def.weights[input.chain];
    if (weight === null) return;
    const contribution =
      res.state === 'UNAVAILABLE' || res.factor === null ? 0 : weight * res.factor;
    checks.push({
      checkId,
      category: def.category,
      weight,
      state: res.state,
      factor: res.factor,
      contribution,
      note,
    });
  }

  function addCeiling(reason: string, maxScore: number): void {
    appliedCeilings.push({ reason, maxScore });
  }

  function addLimitation(msg: string): void {
    if (!limitations.includes(msg)) limitations.push(msg);
  }

  function evaluateSolanaRiskEvidenceCheck(
    verifiedLevel: 'none' | 'warn' | 'danger' | null | undefined,
    warnFactor: number
  ): { result: FactorEvalResult; note: string | null } {
    if (!solObs) {
      return { result: { state: 'UNAVAILABLE', factor: null }, note: null };
    }
    if (verifiedLevel === 'danger') {
      return { result: { state: 'FAIL', factor: 0.0 }, note: null };
    }
    if (verifiedLevel === 'warn') {
      return { result: { state: 'WARN', factor: warnFactor }, note: null };
    }
    if (verifiedLevel === 'none') {
      return { result: { state: 'PASS', factor: 1.0 }, note: null };
    }

    const ev = solObs.riskEvidence;
    if (!ev) {
      addLimitation('RugCheck riskEvidence object missing; refusing implicit PASS.');
      return {
        result: { state: 'UNAVAILABLE', factor: null },
        note: 'RugCheck riskEvidence missing; refusing implicit PASS.',
      };
    }

    switch (ev.state) {
      case 'missing':
        addLimitation('RugCheck risks property omitted; cannot award PASS.');
        return {
          result: { state: 'UNAVAILABLE', factor: null },
          note: 'RugCheck risks property omitted; cannot award PASS.',
        };
      case 'null':
        addLimitation('RugCheck risks property is null; cannot award PASS.');
        return {
          result: { state: 'UNAVAILABLE', factor: null },
          note: 'RugCheck risks property is null; cannot award PASS.',
        };
      case 'malformed':
        addLimitation('RugCheck risks payload malformed or contained invalid entries; cannot award PASS.');
        return {
          result: { state: 'UNAVAILABLE', factor: null },
          note: 'RugCheck risks payload malformed or contained invalid entries; cannot award PASS.',
        };
      case 'truncated':
        addLimitation(
          `RugCheck risks payload exceeded processing limit (${ev.retainedCount}/${ev.totalObserved ?? 'unknown'}); cannot award PASS.`
        );
        return {
          result: { state: 'UNAVAILABLE', factor: null },
          note: 'RugCheck risks payload exceeded processing limit (truncated); cannot award PASS.',
        };
      case 'empty':
        addLimitation(
          'RugCheck empty risks[] semantics are not yet approved as proof of zero risk; kept UNAVAILABLE.'
        );
        return {
          result: { state: 'UNAVAILABLE', factor: null },
          note: 'RugCheck empty risks[] semantics not verified as proof of zero risk; kept UNAVAILABLE.',
        };
      case 'present':
        addLimitation('Unrecognized RugCheck risks[] entries surfaced verbatim and kept UNAVAILABLE.');
        return {
          result: { state: 'UNAVAILABLE', factor: null },
          note: 'Unmapped/unverified RugCheck risks[] entries preserved verbatim and kept UNAVAILABLE.',
        };
    }
  }

  // -------------------------------------------------------------------------------------------
  // Evaluate Scoring Checks (Single Primary Owner Per Field)
  // -------------------------------------------------------------------------------------------

  // 1. auth_mint_control
  const mintPresent = !isEvm ? (solObs?.mintAuthorityPresent ?? null) : (evmObs?.isMintable ?? null);
  if (mintPresent === null) {
    pushCheck('auth_mint_control', { state: 'UNAVAILABLE', factor: null });
    addCeiling('missing_mint_control_evidence', 89);
  } else if (mintPresent === true) {
    pushCheck('auth_mint_control', { state: 'FAIL', factor: 0.0 });
    addCeiling('active_mint_authority', 69);
  } else {
    pushCheck('auth_mint_control', { state: 'PASS', factor: 1.0 });
  }

  // 2. auth_freeze_authority (SOLANA)
  if (!isEvm) {
    const freeze = solObs?.freezeAuthorityPresent ?? null;
    if (freeze === null) {
      pushCheck('auth_freeze_authority', { state: 'UNAVAILABLE', factor: null });
      addCeiling('missing_freeze_authority_evidence', 89);
    } else if (freeze === true) {
      pushCheck('auth_freeze_authority', { state: 'FAIL', factor: 0.0 });
      addCeiling('active_freeze_authority', 69);
    } else {
      pushCheck('auth_freeze_authority', { state: 'PASS', factor: 1.0 });
    }
  }

  // 3. auth_program_metadata_mutability (SOLANA)
  if (!isEvm) {
    const metaEval = evaluateSolanaRiskEvidenceCheck(input.verifiedSolanaMetadataRiskLevel, 0.5);
    pushCheck('auth_program_metadata_mutability', metaEval.result, metaEval.note);
  }

  // 4. auth_ownership_control (EVM)
  if (isEvm) {
    if (!evmObs) {
      pushCheck('auth_ownership_control', { state: 'UNAVAILABLE', factor: null });
    } else {
      const ownerType = classifyEvmOwnerAddress(evmObs.ownerAddress);
      const reclaim = evmObs.canTakeBackOwnership;
      if (reclaim === true) {
        pushCheck(
          'auth_ownership_control',
          { state: 'FAIL', factor: 0.0 },
          'findingConfidence: MEDIUM — GoPlus reports can_take_back_ownership = true without identifying the reclaim controller address or timelock via EVM RPC.'
        );
        if (resolvedGates.enableUniversalReclaimMediumCap) {
          addCeiling('reclaim_ownership_capability', 89);
        } else if (ownerType === 'BURN') {
          addCeiling('reclaim_ownership_on_burn_owner', 89);
        } else {
          addPolicyGap({
            policyId: 'P2',
            disabledPolicy: 'enableUniversalReclaimMediumCap',
            affectedCheck: 'auth_ownership_control',
            reason:
              'canTakeBackOwnership === true with non-burn owner has universal MEDIUM 89 ceiling gated off pending owner approval.',
            resultIncomplete: false,
            classificationRestricted: false,
          });
        }
      } else if (ownerType === 'NULL' || ownerType === 'MALFORMED') {
        pushCheck('auth_ownership_control', { state: 'UNAVAILABLE', factor: null });
      } else if (ownerType === 'NONZERO') {
        pushCheck('auth_ownership_control', { state: 'WARN', factor: 0.35 });
      } else if (reclaim === false) {
        pushCheck(
          'auth_ownership_control',
          { state: 'PASS', factor: 1.0 },
          'Primary owner_address is a burn/zero address and GoPlus reports can_take_back_ownership = false; does not independently verify absence of proxy admins or other privileged roles.'
        );
      } else {
        pushCheck('auth_ownership_control', { state: 'UNAVAILABLE', factor: null });
      }
    }
  }

  // 5. auth_source_verification (EVM)
  if (isEvm) {
    const os = evmObs?.isOpenSource ?? null;
    if (os === null) {
      pushCheck('auth_source_verification', { state: 'UNAVAILABLE', factor: null });
      addCeiling('missing_source_verification', 89);
    } else if (os === false) {
      pushCheck('auth_source_verification', { state: 'FAIL', factor: 0.0 });
      addCeiling('unverified_contract_source', 89);
    } else {
      pushCheck('auth_source_verification', { state: 'PASS', factor: 1.0 });
    }
  }

  // 6. auth_proxy_and_hidden_admin (EVM)
  if (isEvm) {
    if (!evmObs) {
      pushCheck('auth_proxy_and_hidden_admin', { state: 'UNAVAILABLE', factor: null });
    } else {
      const sub: FactorEvalResult[] = [];
      if (evmObs.hiddenOwner === true) {
        sub.push({ state: 'FAIL', factor: 0.0 });
        addCeiling('hidden_owner_detected', 69);
      } else if (evmObs.hiddenOwner === false) {
        sub.push({ state: 'PASS', factor: 1.0 });
      }

      if (evmObs.selfdestruct === true) {
        sub.push({ state: 'FAIL', factor: 0.0 });
        addCeiling('selfdestruct_pattern_unverified_callable_path', 69);
      } else if (evmObs.selfdestruct === false) {
        sub.push({ state: 'PASS', factor: 1.0 });
      }

      if (evmObs.ownerChangeBalance === true) {
        sub.push({ state: 'FAIL', factor: 0.0 });
        addCeiling('owner_change_balance_capability', 69);
        // Explicitly do NOT activate CRIT_BALANCE_MUTATION; cap at HIGH 69 as confirmed ordinary FAIL.
        addPolicyGap({
          policyId: 'P6',
          disabledPolicy: 'CRIT_BALANCE_MUTATION',
          affectedCheck: 'auth_proxy_and_hidden_admin',
          reason:
            'ownerChangeBalance === true scored as ordinary FAIL (0/5) with HIGH 69 ceiling; CRIT_BALANCE_MUTATION remains disabled pending owner approval and verified callable-exploitability evidence.',
          resultIncomplete: false,
          classificationRestricted: true,
        });
      } else if (evmObs.ownerChangeBalance === false) {
        sub.push({ state: 'PASS', factor: 1.0 });
      }

      if (evmObs.isProxy === true) {
        sub.push({ state: 'WARN', factor: 0.35 });
        addCeiling('upgradeable_proxy_detected', 89);
        limitations.push(
          'Upgradeable proxy detected (is_proxy: true); ProxyAdmin owner and implementation require EVM RPC inspection.'
        );
      } else if (evmObs.isProxy === false) {
        sub.push({ state: 'PASS', factor: 1.0 });
      }

      const anyFailed = sub.some((s) => s.state === 'FAIL');
      const allFourPresent =
        evmObs.isProxy !== null &&
        evmObs.hiddenOwner !== null &&
        evmObs.selfdestruct !== null &&
        evmObs.ownerChangeBalance !== null;

      if (anyFailed || evmObs.isProxy === true || allFourPresent) {
        pushCheck('auth_proxy_and_hidden_admin', combineWorstFactor(sub));
      } else {
        pushCheck('auth_proxy_and_hidden_admin', { state: 'UNAVAILABLE', factor: null });
      }
    }
  }

  // 7-10: Pair-Gated Liquidity Checks (never emitted before pair & denomination verification succeeds)
  if (!isPairVerified) {
    const unresolvedNote = `Pair verification unresolved (${pairVerification.failureReason ?? 'unavailable'}): cannot report liquidity findings without a validated trading pair and quote denomination.`;
    pushCheck('liq_usd_depth', { state: 'UNAVAILABLE', factor: null }, unresolvedNote);
    pushCheck('liq_lock_burn_ratio', { state: 'UNAVAILABLE', factor: null }, unresolvedNote);
    pushCheck('liq_mcap_ratio', { state: 'UNAVAILABLE', factor: null }, unresolvedNote);
    pushCheck('liq_primary_pool_and_consistency', { state: 'UNAVAILABLE', factor: null }, unresolvedNote);
  } else {
    // 7. liq_usd_depth (requires verified USD conversion — never treats raw native units as USD)
    if (!hasVerifiedUsdLiquidity) {
      pushCheck(
        'liq_usd_depth',
        { state: 'UNAVAILABLE', factor: null },
        `USD conversion unavailable for ${pairVerification.denomination ?? 'pair'}; raw pair liquidity retained without USD valuation.`
      );
    } else {
      pushCheck('liq_usd_depth', evaluateLiquidityDepthFactor(primaryLiqUsd));
    }

    // 8. liq_lock_burn_ratio
    if (!isEvm && lpScopeState === 'liquidity_fallback' && !resolvedGates.enableStrictLpFallbackUnavailable) {
      addPolicyGap({
        policyId: 'P4',
        disabledPolicy: 'enableStrictLpFallbackUnavailable',
        affectedCheck: 'liq_lock_burn_ratio',
        reason:
          'Strict fallback-LP-unavailable policy is gated off pending owner approval; fallback pool LP lock is scored descriptively via default compatibility mode rather than treated as UNAVAILABLE.',
        resultIncomplete: true,
        classificationRestricted: false,
      });
    }
    const eligibleLpLockedPct = !isEvm
      ? resolvedGates.enableStrictLpFallbackUnavailable
        ? lpScopeState === 'exact_primary_match'
          ? (solObs?.primaryPoolLpLockedPct ?? null)
          : null
        : (solObs?.lpLockedPct ?? null)
      : evmObs?.lpEmptyOnClmm
        ? null
        : (evmObs?.lpLockedPct ?? null);

    if (eligibleLpLockedPct === null) {
      pushCheck(
        'liq_lock_burn_ratio',
        { state: 'UNAVAILABLE', factor: null },
        lpScopeState === 'liquidity_fallback' && resolvedGates.enableStrictLpFallbackUnavailable
          ? 'Fallback pool LP lock is shown descriptively only and not scored as exact primary-pool LP.'
          : evmObs?.lpEmptyOnClmm
            ? 'Empty lp_holders[] on CLMM/V3 pool treated as UNAVAILABLE.'
            : null
      );
      addCeiling('missing_lp_lock_evidence', 89);
    } else {
      const lpRes = evaluateLpLockFactor(eligibleLpLockedPct);
      pushCheck('liq_lock_burn_ratio', lpRes);
      if (lpRes.state === 'FAIL') {
        addCeiling('lp_locked_below_50_pct', 69);
      }
    }

    // 9. liq_mcap_ratio (requires compatible verified USD denominations for both liquidity & mcap)
    if (!hasVerifiedUsdLiquidity) {
      pushCheck(
        'liq_mcap_ratio',
        { state: 'UNAVAILABLE', factor: null },
        'Cannot compute Liquidity/MCap ratio without a verified USD liquidity conversion.'
      );
    } else {
      pushCheck(
        'liq_mcap_ratio',
        evaluateMcapRatioFactor(primaryLiqUsd, input.market.marketCapUsd)
      );
    }

    // 10. liq_primary_pool_and_consistency (Option A — single owner, zero Delta_contra, zero 79 cap)
    if (isEvm) {
      if (resolvedGates.enableEvmOptionF2) {
        pushCheck(
          'liq_primary_pool_and_consistency',
          { state: 'UNAVAILABLE', factor: null },
          'Option F2: no independent second EVM USD liquidity provider verified in v1.'
        );
      } else {
        addPolicyGap({
          policyId: 'P3',
          disabledPolicy: 'enableEvmOptionF2',
          affectedCheck: 'liq_primary_pool_and_consistency',
          reason:
            'EVM Option F2 is gated off pending owner approval; primary pool share is evaluated using DexScreener single-provider data without an independent second EVM liquidity provider.',
          resultIncomplete: true,
          classificationRestricted: false,
        });
        if (liquidityDiscrepancyState === 'stale_provider_data') {
          pushCheck('liq_primary_pool_and_consistency', { state: 'WARN', factor: 0.5 });
        } else if (input.resolvedFrom === 'dexscreener_pair_url') {
          pushCheck('liq_primary_pool_and_consistency', { state: 'WARN', factor: 0.5 });
        } else if (input.primaryPoolSharePct !== null) {
          pushCheck(
            'liq_primary_pool_and_consistency',
            evaluatePoolShareFactor(input.primaryPoolSharePct)
          );
        } else {
          pushCheck('liq_primary_pool_and_consistency', { state: 'UNAVAILABLE', factor: null });
        }
      }
    } else {
      if (!solObs || primaryLiqUsd === null) {
        pushCheck('liq_primary_pool_and_consistency', { state: 'UNAVAILABLE', factor: null });
      } else if (liquidityDiscrepancyState === 'confirmed_contradiction') {
        pushCheck('liq_primary_pool_and_consistency', { state: 'FAIL', factor: 0.0 });
      } else if (
        liquidityDiscrepancyState === 'incomplete_indexing' ||
        liquidityDiscrepancyState === 'missing_pool_match' ||
        liquidityDiscrepancyState === 'stale_provider_data' ||
        input.resolvedFrom === 'dexscreener_pair_url' ||
        (input.primaryPoolSharePct !== null && input.primaryPoolSharePct < 0.6)
      ) {
        pushCheck('liq_primary_pool_and_consistency', { state: 'WARN', factor: 0.5 });
      } else if (liquidityDiscrepancyState === 'consistent') {
        const shareFactor =
          input.primaryPoolSharePct !== null
            ? evaluatePoolShareFactor(input.primaryPoolSharePct)
            : ({ state: 'WARN', factor: 0.5 } as const);
        pushCheck('liq_primary_pool_and_consistency', shareFactor);
      } else {
        pushCheck('liq_primary_pool_and_consistency', { state: 'UNAVAILABLE', factor: null });
      }
    }
  }

  // 11. hold_top10_concentration
  if (!isEvm) {
    const pct = solObs?.holderSummary?.top10RetainedPct ?? solObs?.topHoldersPct ?? null;
    pushCheck('hold_top10_concentration', evaluateHolderConcentrationFactor(pct));
  } else {
    const hs = evmObs?.holderSummary;
    const pct = hs?.top10RetainedPct ?? evmObs?.topHoldersPct ?? null;
    pushCheck(
      'hold_top10_concentration',
      evaluateHolderConcentrationFactor(pct, {
        isEvm: true,
        retainedCount: hs?.retainedCount,
      })
    );
    if (hs?.fewerThanEightRetained) {
      limitations.push(
        `GoPlus native top-10 sample yielded ${hs.retainedCount} retained non-infrastructure holders after excluding ${hs.excludedCount}.`
      );
    }
  }

  // 12. hold_creator_deployer
  if (!isEvm) {
    if (solObs?.creatorState === 'creator_below_top_k') {
      pushCheck(
        'hold_creator_deployer',
        { state: 'PASS', factor: 1.0 },
        `Creator absent from top-K sample (<= ${solObs.creatorUpperBoundPct ?? 2}% upper bound; never 0%).`
      );
    } else {
      pushCheck(
        'hold_creator_deployer',
        evaluateCreatorExposureFactor(solObs?.creatorHoldingPct ?? null)
      );
    }
  } else {
    const vals = [evmObs?.creatorPercent ?? null, evmObs?.ownerPercent ?? null].filter(
      (v): v is number => v !== null && Number.isFinite(v)
    );
    const maxCreatorPct = vals.length > 0 ? Math.max(...vals) : null;
    pushCheck('hold_creator_deployer', evaluateCreatorExposureFactor(maxCreatorPct));
  }

  // 13. trade_honeypot_execution (EVM)
  if (isEvm) {
    if (!evmObs || evmObs.isHoneypot === null) {
      pushCheck('trade_honeypot_execution', { state: 'UNAVAILABLE', factor: null });
    } else if (evmObs.isHoneypot === true || evmObs.cannotSellAll === true) {
      pushCheck('trade_honeypot_execution', { state: 'FAIL', factor: 0.0 });
    } else if (evmObs.cannotBuy === true) {
      pushCheck('trade_honeypot_execution', { state: 'WARN', factor: 0.25 });
    } else {
      pushCheck('trade_honeypot_execution', { state: 'PASS', factor: 1.0 });
      if (evmObs.cannotSellAll === null || evmObs.cannotBuy === null) {
        limitations.push('Optional GoPlus flags cannot_sell_all / cannot_buy not reported.');
      }
    }
  }

  // 14. trade_tax_anomaly
  if (!isEvm) {
    const t22 = solObs?.token2022TransferFee;
    if (t22 && solObs?.tokenProgram === SOLANA_TOKEN_2022_PROGRAM) {
      if (t22.topLevelConflict && t22.limitation) {
        addLimitation(t22.limitation);
      }
      if (t22.state === 'verified_enabled' && t22.activePercent !== null) {
        const authMutable =
          t22.transferFeeConfigAuthority !== null &&
          t22.transferFeeConfigAuthority !== '11111111111111111111111111111111';
        const feeRes = evaluateSolanaTransferFeeFactor(
          'enabled',
          t22.activePercent,
          authMutable
        );
        pushCheck(
          'trade_tax_anomaly',
          feeRes,
          `Token-2022 ${t22.selectedConfiguration} epoch ${t22.activeEpoch}: ${t22.activeBasisPoints} bps (${t22.activePercent}%), maxFee=${t22.activeMaximumFee} atomic units.`
        );
        if (t22.activePercent >= 10 && t22.activePercent < 50) {
          addCeiling('solana_transfer_fee_gte_10_pct', 69);
        }
      } else if (t22.state === 'verified_zero_fee') {
        pushCheck(
          'trade_tax_anomaly',
          { state: 'PASS', factor: 1.0 },
          `Token-2022 ${t22.selectedConfiguration} epoch ${t22.activeEpoch}: 0 bps (0%), maxFee=${t22.activeMaximumFee} atomic units.`
        );
        if (t22.transferFeeConfigAuthority !== null) {
          addLimitation(
            'Token-2022 active transfer fee is 0 bps, but transferFeeConfigAuthority remains non-null and can update future epochs.'
          );
        }
      } else {
        pushCheck(
          'trade_tax_anomaly',
          { state: 'UNAVAILABLE', factor: null },
          t22.limitation ?? `Token-2022 transferFeeConfig state is ${t22.state}; cannot award PASS.`
        );
        if (t22.limitation) addLimitation(t22.limitation);
      }
    } else {
      const feeState = solObs?.transferFeeState ?? 'unavailable';
      const feePct = solObs?.transferFeePct ?? null;
      const tfEv = solObs?.transferFeeEvidence;
      if (
        tfEv &&
        (tfEv.state === 'missing' ||
          tfEv.state === 'null' ||
          tfEv.state === 'malformed' ||
          tfEv.state === 'conflicting' ||
          tfEv.state === 'unknown')
      ) {
        pushCheck(
          'trade_tax_anomaly',
          { state: 'UNAVAILABLE', factor: null },
          tfEv.limitation ?? `Transfer-fee evidence state is ${tfEv.state}; cannot award PASS.`
        );
        if (tfEv.limitation) addLimitation(tfEv.limitation);
        if (feeState === 'unknown_enabled') {
          addCeiling('solana_transfer_fee_unknown_enabled', 89);
        }
      } else {
        const feeRes = evaluateSolanaTransferFeeFactor(
          feeState,
          feePct,
          solObs?.transferFeeAuthorityMutable ?? null
        );
        pushCheck('trade_tax_anomaly', feeRes);
        if (feeState === 'unknown_enabled') {
          addCeiling('solana_transfer_fee_unknown_enabled', 89);
        }
        if (feeState === 'enabled' && feePct !== null && feePct >= 10 && feePct < 50) {
          addCeiling('solana_transfer_fee_gte_10_pct', 69);
        }
      }
    }
  } else {
    if (!resolvedGates.goPlusTaxUnitContractVerified) {
      if (evmObs) {
        addPolicyGap({
          policyId: 'E1',
          disabledPolicy: 'goPlusTaxUnitContractVerified',
          affectedCheck: 'trade_tax_anomaly',
          reason:
            'GoPlus [0, 1] tax-unit contract is not yet verified against captured live payloads; EVM buy_tax and sell_tax observations remain UNAVAILABLE and cannot produce PASS or trigger CRIT_PUNITIVE_TAX.',
          resultIncomplete: true,
          classificationRestricted: true,
        });
      }
      if (evmObs?.slippageModifiable === true) {
        pushCheck('trade_tax_anomaly', { state: 'FAIL', factor: 0.0 });
        if (ownershipState !== 'verified_renounced_ownership') {
          addCeiling('slippage_modifiable_active_or_unknown_owner', 69);
        }
      } else {
        pushCheck(
          'trade_tax_anomaly',
          { state: 'UNAVAILABLE', factor: null },
          'GoPlus [0, 1] tax unit contract not yet verified against live payloads.'
        );
      }
    } else {
      const taxRes = evaluateEvmTaxFactor(
        evmObs?.buyTaxPct ?? null,
        evmObs?.sellTaxPct ?? null,
        evmObs?.slippageModifiable ?? null
      );
      pushCheck('trade_tax_anomaly', taxRes);
      const maxTax = Math.max(evmObs?.buyTaxPct ?? -1, evmObs?.sellTaxPct ?? -1);
      if (maxTax >= 10 && maxTax < 50) {
        addCeiling('evm_tax_gte_10_pct', 69);
      }
      if (evmObs?.slippageModifiable === true && ownershipState !== 'verified_renounced_ownership') {
        addCeiling('slippage_modifiable_active_or_unknown_owner', 69);
      }
    }
  }

  // 15. trade_transfer_restrictions
  if (!isEvm) {
    const transferEval = evaluateSolanaRiskEvidenceCheck(
      input.verifiedSolanaTransferRestrictionRiskLevel,
      0.4
    );
    pushCheck('trade_transfer_restrictions', transferEval.result, transferEval.note);
  } else if (!evmObs) {
    pushCheck('trade_transfer_restrictions', { state: 'UNAVAILABLE', factor: null });
  } else {
    const pause = evmObs.transferPausable ?? null;
    const antiWhaleMod = evmObs.antiWhaleModifiable ?? null;
    const blacklisted = evmObs.isBlacklisted ?? null;
    const whitelisted = evmObs.isWhitelisted ?? null;
    const cooldown = evmObs.tradingCooldown ?? null;
    const antiWhale = evmObs.isAntiWhale ?? null;

    const sub: FactorEvalResult[] = [];
    if (pause === true) {
      sub.push({ state: 'FAIL', factor: 0.0 });
      addCeiling('transfer_pausable_detected', 69);
    } else if (pause === false) {
      sub.push({ state: 'PASS', factor: 1.0 });
    }

    if (antiWhaleMod === true) {
      sub.push({ state: 'FAIL', factor: 0.0 });
      if (ownershipState !== 'verified_renounced_ownership') {
        addCeiling('anti_whale_modifiable_active_or_unknown_owner', 69);
      }
    } else if (antiWhaleMod === false) {
      sub.push({ state: 'PASS', factor: 1.0 });
    }

    if (blacklisted === true) {
      if (ownershipState === 'verified_renounced_ownership') {
        sub.push({ state: 'WARN', factor: 0.4 });
      } else {
        sub.push({ state: 'FAIL', factor: 0.0 });
      }
    } else if (blacklisted === false) {
      sub.push({ state: 'PASS', factor: 1.0 });
    }

    if (whitelisted === true || cooldown === true || antiWhale === true) {
      sub.push({ state: 'WARN', factor: 0.4 });
    }

    const anyFailed = sub.some((s) => s.state === 'FAIL');
    const corePresent = pause !== null && blacklisted !== null;
    if (anyFailed || corePresent) {
      pushCheck('trade_transfer_restrictions', combineWorstFactor(sub));
    } else {
      pushCheck('trade_transfer_restrictions', { state: 'UNAVAILABLE', factor: null });
    }
  }

  // 16. launch_insider_networks (SOLANA)
  if (!isEvm) {
    pushCheck(
      'launch_insider_networks',
      evaluateSolanaInsiderFactor({
        insiderNetworksDetected: solObs?.insiderNetworksDetected ?? null,
        bundlerHolderCount: solObs?.bundlerHolderCount ?? null,
        insiderSupplyPct: input.solanaInsiderSupplyPct ?? null,
      })
    );
  }

  // 17. launch_pool_age_maturity
  pushCheck('launch_pool_age_maturity', evaluatePoolAgeFactor(input.market.pairAgeSeconds));

  // -------------------------------------------------------------------------------------------
  // Coverage, Raw Score & Adjusted Score
  // -------------------------------------------------------------------------------------------
  const categories: ScoringCategoryId[] = [
    'contract_authority',
    'liquidity_security',
    'holder_distribution',
    'trading_risks',
    'launch_insider',
  ];

  const byCategory = {} as SecurityAnalysisReport['coverage']['byCategory'];
  for (const cat of categories) {
    const applicable = CANONICAL_SCORING_CHECKS.filter((c) => c.category === cat).reduce(
      (sum, c) => sum + (c.weights[input.chain] ?? 0),
      0
    );
    const evaluated = checks
      .filter((c) => c.category === cat && c.state !== 'UNAVAILABLE')
      .reduce((sum, c) => sum + c.weight, 0);
    byCategory[cat] = {
      evaluated,
      applicable,
      ratio: applicable > 0 ? Number((evaluated / applicable).toFixed(6)) : 0,
    };
  }

  const weightEvaluated = checks
    .filter((c) => c.state !== 'UNAVAILABLE')
    .reduce((sum, c) => sum + c.weight, 0);
  const coverageRatio = weightApplicable > 0 ? weightEvaluated / weightApplicable : 0;
  const weightedFactorSum = checks
    .filter((c) => c.state !== 'UNAVAILABLE')
    .reduce((sum, c) => sum + c.contribution, 0);

  const rawEvaluatedScore =
    weightEvaluated > 0 ? roundHalfUp((100 * weightedFactorSum) / weightEvaluated) : null;
  const coverageAdjustedScore =
    rawEvaluatedScore !== null
      ? Math.max(0, roundHalfUp(rawEvaluatedScore * (0.85 + 0.15 * coverageRatio)))
      : null;

  // Global coverage & category-floor ordinary ceilings
  if (coverageRatio >= 0.55 && coverageRatio < 0.65) {
    addCeiling('global_coverage_55_to_64_pct', 69);
  } else if (coverageRatio >= 0.65 && coverageRatio < 0.85) {
    addCeiling('global_coverage_65_to_84_pct', 89);
  }
  if (byCategory.liquidity_security.ratio < 0.4) {
    addCeiling('liquidity_category_below_40_pct', 69);
  }
  if (byCategory.holder_distribution.ratio === 0) {
    addCeiling('holder_category_zero_coverage', 69);
  }

  // -------------------------------------------------------------------------------------------
  // Accepted Critical Overrides ONLY (zero unapproved compounds, zero CRIT_BALANCE_MUTATION)
  // -------------------------------------------------------------------------------------------
  if (isEvm && evmObs) {
    if (evmObs.isHoneypot === true) {
      criticalOverrides.push({
        code: 'CRIT_HONEYPOT_CONFIRMED',
        findingConfidence: 'HIGH',
        reason: 'GoPlus verified honeypot sell restriction.',
      });
    }

    if (
      resolvedGates.goPlusTaxUnitContractVerified &&
      ((evmObs.buyTaxPct !== null &&
        Number.isFinite(evmObs.buyTaxPct) &&
        evmObs.buyTaxPct >= 50 &&
        evmObs.buyTaxPct <= 100) ||
        (evmObs.sellTaxPct !== null &&
          Number.isFinite(evmObs.sellTaxPct) &&
          evmObs.sellTaxPct >= 50 &&
          evmObs.sellTaxPct <= 100))
    ) {
      criticalOverrides.push({
        code: 'CRIT_PUNITIVE_TAX',
        findingConfidence: 'HIGH',
        reason: 'Verified EVM buy or sell tax >= 50%.',
      });
    }

    if (
      evmObs.hiddenOwner === true &&
      (evmObs.isOpenSource === false ||
        evmObs.isMintable === true ||
        evmObs.transferPausable === true ||
        evmObs.slippageModifiable === true ||
        evmObs.antiWhaleModifiable === true ||
        evmObs.canTakeBackOwnership === true)
    ) {
      criticalOverrides.push({
        code: 'CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
        findingConfidence: 'MEDIUM',
        reason: 'Verified hidden owner combined with a verified privileged or unverified-source flag.',
      });
    }

    if (
      evmObs.selfdestruct === true &&
      input.verifiedCallableSelfdestructPath === true &&
      input.verifiedActiveController === true
    ) {
      criticalOverrides.push({
        code: 'CRIT_SELFDESTRUCT_ACTIVE',
        findingConfidence: 'HIGH',
        reason: 'Verified callable self-destruct path with verified active controller.',
      });
    }
  } else if (solObs) {
    if (
      solObs.transferFeeState === 'enabled' &&
      solObs.transferFeePct !== null &&
      Number.isFinite(solObs.transferFeePct) &&
      solObs.transferFeePct >= 50 &&
      solObs.transferFeePct <= 100
    ) {
      criticalOverrides.push({
        code: 'CRIT_PUNITIVE_TAX',
        findingConfidence: 'HIGH',
        reason: 'Verified enabled Solana Token-2022 transfer fee >= 50%.',
      });
    }
  }

  // -------------------------------------------------------------------------------------------
  // UNVERIFIED precedence (Critical Overrides supersede UNVERIFIED)
  // -------------------------------------------------------------------------------------------
  if (!secOk) {
    unverifiedReasons.push(`security_provider_${input.securityOutcome.outcome.status}`);
  }
  if (coverageRatio < 0.55) {
    unverifiedReasons.push('global_coverage_below_55_pct');
  }
  if (byCategory.contract_authority.ratio < 0.35) {
    unverifiedReasons.push('contract_authority_coverage_below_35_pct');
  }
  if (byCategory.trading_risks.ratio === 0) {
    unverifiedReasons.push('trading_category_zero_coverage');
  }
  if (isEvm && (!evmObs || evmObs.isHoneypot === null)) {
    unverifiedReasons.push('evm_honeypot_evidence_unavailable');
  }

  let classificationStatus: SecurityAnalysisReport['classificationStatus'];
  let classification: RiskClassificationBand;
  let finalScore: number | null;

  if (criticalOverrides.length > 0) {
    classificationStatus = 'CRITICAL_OVERRIDE';
    classification = 'CRITICAL';
    finalScore = Math.min(coverageAdjustedScore ?? 0, 35);
    appliedCeilings.push({ reason: 'critical_override_ceiling', maxScore: 35 });
  } else if (unverifiedReasons.length > 0 || coverageAdjustedScore === null) {
    classificationStatus = 'UNVERIFIED';
    classification = 'UNVERIFIED';
    finalScore = null;
  } else {
    classificationStatus = 'SCORED';
    const minCeiling = appliedCeilings.reduce((min, c) => Math.min(min, c.maxScore), 100);
    finalScore = Math.min(coverageAdjustedScore, minCeiling);
    classification = bandFromScore(finalScore);
  }

  const holderSampleState: HolderSampleState = solObs
    ? (solObs.holderSummary?.sampleState ?? (solObs.topHoldersPct !== null ? 'complete' : 'unavailable'))
    : evmObs
      ? (evmObs.holderSummary?.sampleState ?? (evmObs.topHoldersPct !== null ? 'provider_truncated' : 'unavailable'))
      : 'unavailable';

  if (input.reconciliation?.conflictNotices?.length) {
    for (const notice of input.reconciliation.conflictNotices) {
      addLimitation(notice);
    }
  }

  const confidenceInput: ConfidenceInput = {
    classification,
    isEvm,
    securityProviderStatus: input.securityOutcome.outcome.status,
    globalCoverage: coverageRatio,
    liquidityDiscrepancyState,
    primaryLiquidityUsd: primaryLiqUsd,
    primaryPoolSharePct: input.primaryPoolSharePct,
    poolIdentificationConfidence: isPairVerified ? poolIdentificationConfidence : 'UNKNOWN',
    lpScopeState,
    holderSampleState,
    resolvedFrom: input.resolvedFrom,
    isOpenSource: evmObs?.isOpenSource ?? null,
    fewerThanEightRetained: evmObs?.holderSummary?.fewerThanEightRetained ?? false,
    isProxy: evmObs?.isProxy ?? null,
    ownershipState,
    canTakeBackOwnership: evmObs?.canTakeBackOwnership ?? null,
    transferFeeState: !isEvm ? (solObs?.transferFeeState ?? 'unavailable') : null,
    isFallbackProvider: !isEvm && solObs?.reportSource === 'goplus_solana_fallback',
    hasMaterialConflict: input.reconciliation?.hasMaterialConflict === true,
    hasStaleOrMalformedSecondary:
      input.reconciliation?.hasStaleSource === true ||
      input.reconciliation?.hasMalformedSource === true,
    deterministicPolicyEnabled: resolvedGates.enableDeterministicConfidencePolicy,
  };

  const confidence = computeScanConfidence(confidenceInput);

  if (!resolvedGates.enableDeterministicConfidencePolicy && confidence === 'HIGH') {
    const p5Triggers = detectCandidateP5ConfidenceTriggers(confidenceInput);
    if (p5Triggers.length > 0) {
      addPolicyGap({
        policyId: 'P5',
        disabledPolicy: 'enableDeterministicConfidencePolicy',
        affectedCheck: 'overall_scan_confidence',
        reason: `Candidate P5 deterministic confidence policy is gated off pending approval; active triggers (${p5Triggers.join(', ')}) would downgrade confidence from HIGH to MEDIUM.`,
        resultIncomplete: true,
        classificationRestricted: false,
      });
    }
  }

  // §8.3: Never allow LOW RISK when applicable confidence policy evaluates to MEDIUM or LOW.
  if (
    classificationStatus === 'SCORED' &&
    confidence !== 'HIGH' &&
    finalScore !== null &&
    finalScore >= 90
  ) {
    appliedCeilings.push({ reason: 'non_high_confidence_blocks_low_risk', maxScore: 89 });
    finalScore = 89;
    classification = 'MEDIUM';
  }

  const policyGapNotices = policyGaps.map((g) => `[${g.policyId}] ${g.reason}`);

  return {
    classificationStatus,
    classification,
    finalScore,
    rawEvaluatedScore,
    coverageAdjustedScore,
    confidence,
    coverage: {
      weightEvaluated,
      weightApplicable,
      ratio: Number(coverageRatio.toFixed(6)),
      byCategory,
    },
    ownershipState,
    lpScopeState,
    liquidityDiscrepancyState,
    poolIdentificationConfidence,
    appliedCeilings,
    criticalOverrides,
    unverifiedReasons,
    policyGaps,
    policyGapNotices,
    limitations,
    checks,
  };
}
