import {
  SCANNER_SUPPORTED_CHAINS,
  type ScannerChain,
  type ScoringCategoryId,
} from './types';

export const APPLICABLE_WEIGHTS: Record<ScannerChain, number> = {
  SOLANA: 100,
  ETHEREUM: 94,
  BSC: 94,
  BASE: 94,
} as const;

export const EVM_MAX_EVALUABLE_WEIGHT = 88;

export const SCORE_BANDS = {
  LOW_RISK: [90, 100],
  MEDIUM: [70, 89],
  HIGH: [40, 69],
  CRITICAL: [0, 39],
} as const;

export interface ScoringCheckDefinition {
  checkId: string;
  category: ScoringCategoryId;
  weights: Record<ScannerChain, number | null>;
  providerSource: string;
  primaryFields: string[];
  criticalEligibility: string[];
  ceilings: string[];
  unavailableBehavior: string;
}

export interface InformationalCheckDefinition {
  checkId: string;
  category: ScoringCategoryId;
  applicableChains: ScannerChain[];
  weight: 0;
  providerSource: string;
  primaryFields: string[];
}

export const CANONICAL_SCORING_CHECKS: readonly ScoringCheckDefinition[] = [
  {
    checkId: 'auth_mint_control',
    category: 'contract_authority',
    weights: { SOLANA: 9, ETHEREUM: 9, BSC: 9, BASE: 9 },
    providerSource: 'rugcheck / goplus',
    primaryFields: ['rugcheck.mintAuthority', 'goplus.is_mintable'],
    criticalEligibility: ['CRIT_HIDDEN_OWNER_CO_FACTOR_EVM'],
    ceilings: ['HIGH_69_ACTIVE_MINT', 'MEDIUM_89_UNAVAILABLE'],
    unavailableBehavior: 'exclude_w_eval_cap_medium_89',
  },
  {
    checkId: 'auth_freeze_authority',
    category: 'contract_authority',
    weights: { SOLANA: 8, ETHEREUM: null, BSC: null, BASE: null },
    providerSource: 'rugcheck',
    primaryFields: ['rugcheck.freezeAuthority'],
    criticalEligibility: [],
    ceilings: ['HIGH_69_ACTIVE_FREEZE', 'MEDIUM_89_UNAVAILABLE'],
    unavailableBehavior: 'exclude_w_eval_unverified_if_mint_also_missing',
  },
  {
    checkId: 'auth_program_metadata_mutability',
    category: 'contract_authority',
    weights: { SOLANA: 8, ETHEREUM: null, BSC: null, BASE: null },
    providerSource: 'rugcheck',
    primaryFields: ['rugcheck.risks[metadata_and_program]'],
    criticalEligibility: [],
    ceilings: [],
    unavailableBehavior: 'exclude_w_eval_when_outage_or_unknown_risk',
  },
  {
    checkId: 'auth_ownership_control',
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 6, BSC: 6, BASE: 6 },
    providerSource: 'goplus',
    primaryFields: ['goplus.owner_address', 'goplus.can_take_back_ownership'],
    criticalEligibility: ['CRIT_HIDDEN_OWNER_CO_FACTOR_EVM'],
    ceilings: ['PROPOSED_MEDIUM_89_RECLAIM_TRUE'],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'auth_source_verification',
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    providerSource: 'goplus',
    primaryFields: ['goplus.is_open_source'],
    criticalEligibility: ['CRIT_HIDDEN_OWNER_CO_FACTOR_EVM'],
    ceilings: ['MEDIUM_89_FALSE_OR_UNAVAILABLE'],
    unavailableBehavior: 'exclude_w_eval_cap_medium_89',
  },
  {
    checkId: 'auth_proxy_and_hidden_admin',
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    providerSource: 'goplus',
    primaryFields: [
      'goplus.is_proxy',
      'goplus.hidden_owner',
      'goplus.selfdestruct',
      'goplus.owner_change_balance',
    ],
    criticalEligibility: ['CRIT_HIDDEN_OWNER_WITH_PRIVILEGE', 'CRIT_SELFDESTRUCT_ACTIVE_RPC_ONLY'],
    ceilings: [
      'MEDIUM_89_PROXY',
      'HIGH_69_HIDDEN_OWNER_OR_SELFDESTRUCT',
      'HIGH_69_OWNER_CHANGE_BALANCE',
    ],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'liq_usd_depth',
    category: 'liquidity_security',
    weights: { SOLANA: 7, ETHEREUM: 7, BSC: 7, BASE: 7 },
    providerSource: 'dexscreener',
    primaryFields: ['dexscreener.market.liquidityUsd'],
    criticalEligibility: [],
    ceilings: [],
    unavailableBehavior: 'exclude_w_eval_low_confidence',
  },
  {
    checkId: 'liq_lock_burn_ratio',
    category: 'liquidity_security',
    weights: { SOLANA: 8, ETHEREUM: 8, BSC: 8, BASE: 8 },
    providerSource: 'rugcheck / goplus',
    primaryFields: ['rugcheck.markets[].lp', 'goplus.lp_holders[]'],
    criticalEligibility: [],
    ceilings: ['HIGH_69_BELOW_50', 'MEDIUM_89_UNAVAILABLE_OR_FALLBACK'],
    unavailableBehavior: 'exclude_w_eval_cap_medium_89',
  },
  {
    checkId: 'liq_mcap_ratio',
    category: 'liquidity_security',
    weights: { SOLANA: 4, ETHEREUM: 4, BSC: 4, BASE: 4 },
    providerSource: 'dexscreener',
    primaryFields: ['dexscreener.market.marketCapUsd'],
    criticalEligibility: [],
    ceilings: [],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'liq_primary_pool_and_consistency',
    category: 'liquidity_security',
    weights: { SOLANA: 6, ETHEREUM: 6, BSC: 6, BASE: 6 },
    providerSource: 'dexscreener + rugcheck',
    primaryFields: ['dexscreener.pairs[]', 'rugcheck.totalMarketLiquidity'],
    criticalEligibility: [],
    ceilings: ['OPTION_A_SINGLE_OWNER_LOW_CONF'],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'hold_top10_concentration',
    category: 'holder_distribution',
    weights: { SOLANA: 10, ETHEREUM: 10, BSC: 10, BASE: 10 },
    providerSource: 'rugcheck / goplus',
    primaryFields: ['rugcheck.topHolders[]', 'goplus.holders[]'],
    criticalEligibility: [],
    ceilings: ['MEDIUM_CONF_EVM_LT8_RETAINED'],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'hold_creator_deployer',
    category: 'holder_distribution',
    weights: { SOLANA: 10, ETHEREUM: 10, BSC: 10, BASE: 10 },
    providerSource: 'rugcheck / goplus',
    primaryFields: ['rugcheck.creator', 'goplus.creator_percent', 'goplus.owner_percent'],
    criticalEligibility: [],
    ceilings: [],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'trade_honeypot_execution',
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 8, BSC: 8, BASE: 8 },
    providerSource: 'goplus',
    primaryFields: ['goplus.is_honeypot', 'goplus.cannot_sell_all', 'goplus.cannot_buy'],
    criticalEligibility: ['CRIT_HONEYPOT_CONFIRMED'],
    ceilings: ['UNVERIFIED_ON_NULL_UNLESS_OVERRIDE'],
    unavailableBehavior: 'triggers_unverified_unless_override',
  },
  {
    checkId: 'trade_tax_anomaly',
    category: 'trading_risks',
    weights: { SOLANA: 10, ETHEREUM: 7, BSC: 7, BASE: 7 },
    providerSource: 'rugcheck / goplus',
    primaryFields: [
      'rugcheck.transferFee',
      'goplus.buy_tax',
      'goplus.sell_tax',
      'goplus.slippage_modifiable',
    ],
    criticalEligibility: ['CRIT_PUNITIVE_TAX'],
    ceilings: ['HIGH_69_GTE_10_OR_NON_RENOUNCED_SLIPPAGE_MOD', 'MEDIUM_89_SOL_UNKNOWN_ENABLED'],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'trade_transfer_restrictions',
    category: 'trading_risks',
    weights: { SOLANA: 10, ETHEREUM: 5, BSC: 5, BASE: 5 },
    providerSource: 'rugcheck / goplus',
    primaryFields: [
      'rugcheck.risks[transfer_restrictions]',
      'goplus.transfer_pausable',
      'goplus.anti_whale_modifiable',
      'goplus.is_blacklisted',
      'goplus.is_whitelisted',
      'goplus.trading_cooldown',
      'goplus.is_anti_whale',
    ],
    criticalEligibility: ['CRIT_HIDDEN_OWNER_CO_FACTOR_EVM'],
    ceilings: ['HIGH_69_PAUSE_OR_NON_RENOUNCED_ANTIWHALE_MOD'],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'launch_insider_networks',
    category: 'launch_insider',
    weights: { SOLANA: 6, ETHEREUM: null, BSC: null, BASE: null },
    providerSource: 'rugcheck',
    primaryFields: ['rugcheck.insiderNetworks', 'rugcheck.topHolders[].bundler'],
    criticalEligibility: [],
    ceilings: [],
    unavailableBehavior: 'exclude_w_eval',
  },
  {
    checkId: 'launch_pool_age_maturity',
    category: 'launch_insider',
    weights: { SOLANA: 4, ETHEREUM: 4, BSC: 4, BASE: 4 },
    providerSource: 'dexscreener',
    primaryFields: ['dexscreener.market.pairAgeSeconds'],
    criticalEligibility: [],
    ceilings: [],
    unavailableBehavior: 'exclude_w_eval',
  },
] as const;

export const INFORMATIONAL_CHECKS: readonly InformationalCheckDefinition[] = [
  {
    checkId: 'launch_dex_paid_context',
    category: 'launch_insider',
    applicableChains: ['SOLANA', 'ETHEREUM', 'BSC', 'BASE'],
    weight: 0,
    providerSource: 'dexscreener',
    primaryFields: ['dexscreener.orders'],
  },
  {
    checkId: 'contract_external_call_context',
    category: 'contract_authority',
    applicableChains: ['ETHEREUM', 'BSC', 'BASE'],
    weight: 0,
    providerSource: 'goplus',
    primaryFields: ['goplus.external_call'],
  },
] as const;

const VALID_CATEGORIES = new Set<ScoringCategoryId>([
  'contract_authority',
  'liquidity_security',
  'holder_distribution',
  'trading_risks',
  'launch_insider',
]);

/**
 * Validates canonical weight totals, unique check IDs, non-negative weights, category ownership,
 * supported chains, and single primary field ownership.
 */
export function assertWeightTotals(checks: readonly ScoringCheckDefinition[]): void {
  const seenIds = new Set<string>();
  const seenFields = new Map<string, string>();
  const totals: Record<ScannerChain, number> = {
    SOLANA: 0,
    ETHEREUM: 0,
    BSC: 0,
    BASE: 0,
  };

  for (const check of checks) {
    if (seenIds.has(check.checkId)) {
      throw new Error(`Duplicate scoring checkId: ${check.checkId}`);
    }
    seenIds.add(check.checkId);

    if (!VALID_CATEGORIES.has(check.category)) {
      throw new Error(`Invalid scoring category for ${check.checkId}: ${String(check.category)}`);
    }

    for (const key of Object.keys(check.weights)) {
      if (!(SCANNER_SUPPORTED_CHAINS as readonly string[]).includes(key)) {
        throw new Error(`Unsupported chain ${key} in check ${check.checkId}`);
      }
    }

    for (const chain of SCANNER_SUPPORTED_CHAINS) {
      const w = check.weights[chain];
      if (w === null) continue;
      if (!Number.isFinite(w) || w < 0) {
        throw new Error(`Invalid weight ${String(w)} for ${check.checkId} on ${chain}`);
      }
      totals[chain] += w;
    }

    for (const field of check.primaryFields) {
      const existingOwner = seenFields.get(field);
      if (existingOwner) {
        throw new Error(
          `Duplicate primary scoring ownership for field "${field}": ${existingOwner} and ${check.checkId}`
        );
      }
      seenFields.set(field, check.checkId);
    }
  }

  for (const chain of SCANNER_SUPPORTED_CHAINS) {
    if (totals[chain] !== APPLICABLE_WEIGHTS[chain]) {
      throw new Error(
        `Weight total mismatch for ${chain}: expected ${APPLICABLE_WEIGHTS[chain]}, got ${totals[chain]}`
      );
    }
  }
}

export interface ProviderFieldOwnershipAuditEntry {
  provider: 'dexscreener' | 'rugcheck' | 'goplus';
  providerField: string;
  normalizedObservation: string;
  ownerCheckId: string;
  informationalOnly: boolean;
  category: ScoringCategoryId;
  weights: Record<ScannerChain, number | null>;
  riskRule: string;
  capPolicyStatus: string;
}

export const PROVIDER_FIELD_OWNERSHIP_AUDIT: readonly ProviderFieldOwnershipAuditEntry[] = [
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.mintAuthority',
    normalizedObservation: 'mintAuthorityPresent',
    ownerCheckId: 'auth_mint_control',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: 9, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'FAIL when active; PASS when revoked; UNAVAILABLE when absent',
    capPolicyStatus: 'active_mint_authority=69; missing=89',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_mintable',
    normalizedObservation: 'isMintable',
    ownerCheckId: 'auth_mint_control',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 9, BSC: 9, BASE: 9 },
    riskRule: 'FAIL when true; co-factor for CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
    capPolicyStatus: 'active_mint_authority=69; missing=89',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.freezeAuthority',
    normalizedObservation: 'freezeAuthorityPresent',
    ownerCheckId: 'auth_freeze_authority',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: 8, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'FAIL when active; PASS when revoked; UNAVAILABLE when absent',
    capPolicyStatus: 'active_freeze_authority=69; missing=89',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.risks[metadata_and_program]',
    normalizedObservation: 'unknownRisks / verifiedSolanaMetadataRiskLevel',
    ownerCheckId: 'auth_program_metadata_mutability',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: 8, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'Unrecognized risks[] stay UNAVAILABLE until live RugCheck enums verified',
    capPolicyStatus: 'none (unavailable_when_unknown)',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.owner_address',
    normalizedObservation: 'ownerAddress / classifyEvmOwnerAddress',
    ownerCheckId: 'auth_ownership_control',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 6, BSC: 6, BASE: 6 },
    riskRule: 'NONZERO=WARN(0.35); NULL/MALFORMED=UNAVAILABLE; BURN+reclaim=false=PASS (narrow)',
    capPolicyStatus: 'P1 candidate R1-R5 ownershipState gated off by default',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.can_take_back_ownership',
    normalizedObservation: 'canTakeBackOwnership',
    ownerCheckId: 'auth_ownership_control',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 6, BSC: 6, BASE: 6 },
    riskRule: 'FAIL when true; co-factor for CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
    capPolicyStatus: 'burn_owner=89; P2 universal non-burn reclaim=89 gated off by default',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_open_source',
    normalizedObservation: 'isOpenSource',
    ownerCheckId: 'auth_source_verification',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'FAIL when false; co-factor for CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
    capPolicyStatus: 'false_or_missing=89',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_proxy',
    normalizedObservation: 'isProxy',
    ownerCheckId: 'auth_proxy_and_hidden_admin',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'WARN(0.35) when true; single owner worst-factor aggregation',
    capPolicyStatus: 'upgradeable_proxy_detected=89',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.hidden_owner',
    normalizedObservation: 'hiddenOwner',
    ownerCheckId: 'auth_proxy_and_hidden_admin',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'FAIL when true; CRIT_HIDDEN_OWNER_WITH_PRIVILEGE when paired with privilege/closed-source',
    capPolicyStatus: 'hidden_owner_detected=69',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.selfdestruct',
    normalizedObservation: 'selfdestruct',
    ownerCheckId: 'auth_proxy_and_hidden_admin',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'FAIL when true; CRIT_SELFDESTRUCT_ACTIVE requires RPC-verified callable path & controller',
    capPolicyStatus: 'selfdestruct_pattern_unverified_callable_path=69',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.owner_change_balance',
    normalizedObservation: 'ownerChangeBalance',
    ownerCheckId: 'auth_proxy_and_hidden_admin',
    informationalOnly: false,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'Confirmed ordinary FAIL (0/5); CRIT_BALANCE_MUTATION remains disabled',
    capPolicyStatus: 'owner_change_balance_capability=69 (active in Stage 3.2.9); P6 CRIT disabled',
  },
  {
    provider: 'dexscreener',
    providerField: 'dexscreener.market.liquidityUsd',
    normalizedObservation: 'market.liquidityUsd',
    ownerCheckId: 'liq_usd_depth',
    informationalOnly: false,
    category: 'liquidity_security',
    weights: { SOLANA: 7, ETHEREUM: 7, BSC: 7, BASE: 7 },
    riskRule: 'PASS>=100k; WARN(0.6)>=25k; WARN(0.25)>=5k; FAIL<5k',
    capPolicyStatus: 'none (low_confidence_when_missing)',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.markets[].lp',
    normalizedObservation: 'lpScopeState / primaryPoolLpLockedPct / fallbackPoolLpLockedPct / lpLockedPct',
    ownerCheckId: 'liq_lock_burn_ratio',
    informationalOnly: false,
    category: 'liquidity_security',
    weights: { SOLANA: 8, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'PASS>=90%; WARN(0.45)>=50%; FAIL<50%',
    capPolicyStatus: 'below_50=69; missing=89; P4 strict fallback unavailable gated off by default',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.lp_holders[]',
    normalizedObservation: 'lpLockedPct / lpScopeState / lpEmptyOnClmm',
    ownerCheckId: 'liq_lock_burn_ratio',
    informationalOnly: false,
    category: 'liquidity_security',
    weights: { SOLANA: null, ETHEREUM: 8, BSC: 8, BASE: 8 },
    riskRule: 'CLMM empty lp_holders[] treated as UNAVAILABLE; burn/locked aggregated',
    capPolicyStatus: 'below_50=69; missing=89',
  },
  {
    provider: 'dexscreener',
    providerField: 'dexscreener.market.marketCapUsd',
    normalizedObservation: 'market.marketCapUsd',
    ownerCheckId: 'liq_mcap_ratio',
    informationalOnly: false,
    category: 'liquidity_security',
    weights: { SOLANA: 4, ETHEREUM: 4, BSC: 4, BASE: 4 },
    riskRule: 'PASS>=0.05; WARN(0.5)>=0.015; FAIL<0.015; UNAVAILABLE when mcap<=0/null',
    capPolicyStatus: 'none',
  },
  {
    provider: 'dexscreener',
    providerField: 'dexscreener.pairs[]',
    normalizedObservation: 'sameChainPoolCount / sameChainAggregateLiquidityUsd / primaryPoolSharePct',
    ownerCheckId: 'liq_primary_pool_and_consistency',
    informationalOnly: false,
    category: 'liquidity_security',
    weights: { SOLANA: 6, ETHEREUM: 6, BSC: 6, BASE: 6 },
    riskRule: 'Option A single owner; no Delta_contra=15; no 79 cap; P3 Option F2 on EVM',
    capPolicyStatus: 'P3 EVM Option F2 gated off by default (W_eval max 88 when enabled)',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.totalMarketLiquidity',
    normalizedObservation: 'matchedPrimaryMarketLiquidityUsd / totalMarketLiquidityUsd / liquidityDiscrepancyState',
    ownerCheckId: 'liq_primary_pool_and_consistency',
    informationalOnly: false,
    category: 'liquidity_security',
    weights: { SOLANA: 6, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'Option A confirmed contradiction -> FAIL(0) + LOW confidence',
    capPolicyStatus: 'no_extra_delta_contra; non_high_conf blocks LOW RISK at 89',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.topHolders[]',
    normalizedObservation: 'holderSummary (full array classified before top-10 slice)',
    ownerCheckId: 'hold_top10_concentration',
    informationalOnly: false,
    category: 'holder_distribution',
    weights: { SOLANA: 10, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'PASS<25%; WARN(0.4)<50%; FAIL>=50%; unknown_contract retained',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.holders[]',
    normalizedObservation: 'holderSummary (native top-10, no backfill)',
    ownerCheckId: 'hold_top10_concentration',
    informationalOnly: false,
    category: 'holder_distribution',
    weights: { SOLANA: null, ETHEREUM: 10, BSC: 10, BASE: 10 },
    riskRule: 'PASS<25% (>=8 retained); WARN(0.6)<25% (<8 retained); 0 retained=UNAVAILABLE',
    capPolicyStatus: 'P5 fewerThanEightRetained MEDIUM conf gated off by default',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.creator',
    normalizedObservation: 'creatorHoldingPct / creatorState / creatorUpperBoundPct',
    ownerCheckId: 'hold_creator_deployer',
    informationalOnly: false,
    category: 'holder_distribution',
    weights: { SOLANA: 10, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'Missing creator stays unavailable (never 0%); below top-K <=2% = PASS',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.creator_percent',
    normalizedObservation: 'creatorPercent',
    ownerCheckId: 'hold_creator_deployer',
    informationalOnly: false,
    category: 'holder_distribution',
    weights: { SOLANA: null, ETHEREUM: 10, BSC: 10, BASE: 10 },
    riskRule: 'Combined max(creatorPercent, ownerPercent): PASS<5%; WARN(0.4)<15%; FAIL>=15%',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.owner_percent',
    normalizedObservation: 'ownerPercent',
    ownerCheckId: 'hold_creator_deployer',
    informationalOnly: false,
    category: 'holder_distribution',
    weights: { SOLANA: null, ETHEREUM: 10, BSC: 10, BASE: 10 },
    riskRule: 'Combined max(creatorPercent, ownerPercent): PASS<5%; WARN(0.4)<15%; FAIL>=15%',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_honeypot',
    normalizedObservation: 'isHoneypot',
    ownerCheckId: 'trade_honeypot_execution',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 8, BSC: 8, BASE: 8 },
    riskRule: 'FAIL + CRIT_HONEYPOT_CONFIRMED when true; null triggers UNVERIFIED unless override',
    capPolicyStatus: 'critical_override_ceiling=35',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.cannot_sell_all',
    normalizedObservation: 'cannotSellAll',
    ownerCheckId: 'trade_honeypot_execution',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 8, BSC: 8, BASE: 8 },
    riskRule: 'FAIL when true; optional when absent',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.cannot_buy',
    normalizedObservation: 'cannotBuy',
    ownerCheckId: 'trade_honeypot_execution',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 8, BSC: 8, BASE: 8 },
    riskRule: 'WARN(0.25) when true; optional when absent',
    capPolicyStatus: 'none',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.transferFee',
    normalizedObservation: 'transferFeeState / transferFeePct / transferFeeAuthorityMutable',
    ownerCheckId: 'trade_tax_anomaly',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: 10, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: '7-state normalizer; enabled>=50% triggers CRIT_PUNITIVE_TAX; null enable never CRIT',
    capPolicyStatus: 'unknown_enabled=89; enabled_10_to_49=69; enabled_gte_50=CRIT(35)',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.buy_tax',
    normalizedObservation: 'buyTax / buyTaxPct',
    ownerCheckId: 'trade_tax_anomaly',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 7, BSC: 7, BASE: 7 },
    riskRule: 'Strict [0,1] ratio; requires E1 goPlusTaxUnitContractVerified===true',
    capPolicyStatus: 'E1 evidence gate unverified (disabled by default)',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.sell_tax',
    normalizedObservation: 'sellTax / sellTaxPct',
    ownerCheckId: 'trade_tax_anomaly',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 7, BSC: 7, BASE: 7 },
    riskRule: 'Strict [0,1] ratio; requires E1 goPlusTaxUnitContractVerified===true',
    capPolicyStatus: 'E1 evidence gate unverified (disabled by default)',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.slippage_modifiable',
    normalizedObservation: 'slippageModifiable',
    ownerCheckId: 'trade_tax_anomaly',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 7, BSC: 7, BASE: 7 },
    riskRule: 'FAIL when true; co-factor for CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
    capPolicyStatus: 'active_or_unknown_owner=69',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.risks[transfer_restrictions]',
    normalizedObservation: 'unknownRisks / verifiedSolanaTransferRestrictionRiskLevel',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: 10, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'Unrecognized risks[] stay UNAVAILABLE until live RugCheck enums verified',
    capPolicyStatus: 'none (unavailable_when_unknown)',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.transfer_pausable',
    normalizedObservation: 'transferPausable',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'FAIL when true; co-factor for CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
    capPolicyStatus: 'transfer_pausable_detected=69',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.anti_whale_modifiable',
    normalizedObservation: 'antiWhaleModifiable',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'FAIL when true; co-factor for CRIT_HIDDEN_OWNER_WITH_PRIVILEGE',
    capPolicyStatus: 'active_or_unknown_owner=69',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_blacklisted',
    normalizedObservation: 'isBlacklisted',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'WARN(0.4) if verified_renounced_ownership; FAIL otherwise',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_whitelisted',
    normalizedObservation: 'isWhitelisted',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'WARN(0.4) when true (worst-factor aggregation)',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.trading_cooldown',
    normalizedObservation: 'tradingCooldown',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'WARN(0.4) when true (worst-factor aggregation)',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.is_anti_whale',
    normalizedObservation: 'isAntiWhale',
    ownerCheckId: 'trade_transfer_restrictions',
    informationalOnly: false,
    category: 'trading_risks',
    weights: { SOLANA: null, ETHEREUM: 5, BSC: 5, BASE: 5 },
    riskRule: 'WARN(0.4) when true (worst-factor aggregation)',
    capPolicyStatus: 'none',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.insiderNetworks',
    normalizedObservation: 'insiderNetworksDetected',
    ownerCheckId: 'launch_insider_networks',
    informationalOnly: false,
    category: 'launch_insider',
    weights: { SOLANA: 6, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'FAIL if >0 networks; combined worst-factor with bundler/supply',
    capPolicyStatus: 'none',
  },
  {
    provider: 'rugcheck',
    providerField: 'rugcheck.topHolders[].bundler',
    normalizedObservation: 'bundlerHolderCount',
    ownerCheckId: 'launch_insider_networks',
    informationalOnly: false,
    category: 'launch_insider',
    weights: { SOLANA: 6, ETHEREUM: null, BSC: null, BASE: null },
    riskRule: 'PASS=0; WARN(0.4) 1..4; FAIL>=5',
    capPolicyStatus: 'none',
  },
  {
    provider: 'dexscreener',
    providerField: 'dexscreener.market.pairAgeSeconds',
    normalizedObservation: 'market.pairAgeSeconds',
    ownerCheckId: 'launch_pool_age_maturity',
    informationalOnly: false,
    category: 'launch_insider',
    weights: { SOLANA: 4, ETHEREUM: 4, BSC: 4, BASE: 4 },
    riskRule: 'PASS>=7d; WARN(0.5)>=24h; FAIL<24h',
    capPolicyStatus: 'none',
  },
  {
    provider: 'dexscreener',
    providerField: 'dexscreener.orders',
    normalizedObservation: 'paidStatus',
    ownerCheckId: 'launch_dex_paid_context',
    informationalOnly: true,
    category: 'launch_insider',
    weights: { SOLANA: 0, ETHEREUM: 0, BSC: 0, BASE: 0 },
    riskRule: 'Informational only (weight 0; excluded from score and coverage)',
    capPolicyStatus: 'none',
  },
  {
    provider: 'goplus',
    providerField: 'goplus.external_call',
    normalizedObservation: 'externalCall',
    ownerCheckId: 'contract_external_call_context',
    informationalOnly: true,
    category: 'contract_authority',
    weights: { SOLANA: null, ETHEREUM: 0, BSC: 0, BASE: 0 },
    riskRule: 'Informational only (weight 0; excluded from score and coverage)',
    capPolicyStatus: 'none',
  },
] as const;

export interface ScoringLedgerOwnershipAuditResult {
  valid: boolean;
  duplicateOwners: string[];
  unmappedCanonicalFields: string[];
  unmappedInformationalFields: string[];
  extraAuditFields: string[];
  chainTotals: Record<ScannerChain, number>;
  evmMaxEvaluableWeight: number;
}

/**
 * Audits canonical provider field -> scoring check ownership completeness and uniqueness.
 */
export function auditScoringLedgerOwnership(
  checks: readonly ScoringCheckDefinition[] = CANONICAL_SCORING_CHECKS,
  infoChecks: readonly InformationalCheckDefinition[] = INFORMATIONAL_CHECKS,
  auditEntries: readonly ProviderFieldOwnershipAuditEntry[] = PROVIDER_FIELD_OWNERSHIP_AUDIT
): ScoringLedgerOwnershipAuditResult {
  const duplicateOwners: string[] = [];
  const auditMap = new Map<string, ProviderFieldOwnershipAuditEntry>();

  for (const entry of auditEntries) {
    if (auditMap.has(entry.providerField)) {
      duplicateOwners.push(entry.providerField);
    } else {
      auditMap.set(entry.providerField, entry);
    }
  }

  const canonicalFieldOwner = new Map<string, string>();
  const chainTotals: Record<ScannerChain, number> = {
    SOLANA: 0,
    ETHEREUM: 0,
    BSC: 0,
    BASE: 0,
  };
  for (const check of checks) {
    for (const chain of SCANNER_SUPPORTED_CHAINS) {
      const w = check.weights[chain];
      if (w !== null) chainTotals[chain] += w;
    }
    for (const field of check.primaryFields) {
      if (canonicalFieldOwner.has(field) && !duplicateOwners.includes(field)) {
        duplicateOwners.push(field);
      }
      canonicalFieldOwner.set(field, check.checkId);
    }
  }

  const infoFieldOwner = new Map<string, string>();
  for (const check of infoChecks) {
    for (const field of check.primaryFields) {
      if (infoFieldOwner.has(field) && !duplicateOwners.includes(field)) {
        duplicateOwners.push(field);
      }
      infoFieldOwner.set(field, check.checkId);
    }
  }

  const unmappedCanonicalFields: string[] = [];
  for (const [field, owner] of canonicalFieldOwner.entries()) {
    const a = auditMap.get(field);
    if (!a || a.ownerCheckId !== owner || a.informationalOnly) {
      unmappedCanonicalFields.push(field);
    }
  }

  const unmappedInformationalFields: string[] = [];
  for (const [field, owner] of infoFieldOwner.entries()) {
    const a = auditMap.get(field);
    if (!a || a.ownerCheckId !== owner || !a.informationalOnly) {
      unmappedInformationalFields.push(field);
    }
  }

  const extraAuditFields: string[] = [];
  for (const field of auditMap.keys()) {
    if (!canonicalFieldOwner.has(field) && !infoFieldOwner.has(field)) {
      extraAuditFields.push(field);
    }
  }

  const valid =
    duplicateOwners.length === 0 &&
    unmappedCanonicalFields.length === 0 &&
    unmappedInformationalFields.length === 0 &&
    extraAuditFields.length === 0 &&
    SCANNER_SUPPORTED_CHAINS.every((c) => chainTotals[c] === APPLICABLE_WEIGHTS[c]);

  return {
    valid,
    duplicateOwners,
    unmappedCanonicalFields,
    unmappedInformationalFields,
    extraAuditFields,
    chainTotals,
    evmMaxEvaluableWeight: EVM_MAX_EVALUABLE_WEIGHT,
  };
}

assertWeightTotals(CANONICAL_SCORING_CHECKS);
const _ledgerOwnershipAudit = auditScoringLedgerOwnership();
if (!_ledgerOwnershipAudit.valid) {
  throw new Error(
    `Scoring ledger ownership audit failed: ${JSON.stringify(_ledgerOwnershipAudit)}`
  );
}
