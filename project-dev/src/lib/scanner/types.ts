import type { SubmissionChain } from '@/lib/chains';

/**
 * First-release Public CA Scanner supported networks.
 * Strictly aligned with canonical chains in `src/lib/chains.ts`:
 * Arbitrum, Polygon, Avalanche, Optimism, and Robinhood chain are excluded.
 */
export const SCANNER_SUPPORTED_CHAINS = ['SOLANA', 'ETHEREUM', 'BSC', 'BASE'] as const;
export type ScannerChain = SubmissionChain;

export type ScannerDexSlug = 'solana' | 'ethereum' | 'bsc' | 'base';
export type ScannerGoPlusChainId = '1' | '56' | '8453';

export interface ScannerChainSpec {
  chain: ScannerChain;
  cacheKeyPrefix: ScannerDexSlug;
  dexScreenerSlug: ScannerDexSlug;
  goPlusChainId: ScannerGoPlusChainId | null;
  ecosystem: 'solana' | 'evm';
  label: string;
}

export const SCANNER_CHAIN_SPECS: Record<ScannerChain, ScannerChainSpec> = {
  SOLANA: {
    chain: 'SOLANA',
    cacheKeyPrefix: 'solana',
    dexScreenerSlug: 'solana',
    goPlusChainId: null,
    ecosystem: 'solana',
    label: 'Solana',
  },
  ETHEREUM: {
    chain: 'ETHEREUM',
    cacheKeyPrefix: 'ethereum',
    dexScreenerSlug: 'ethereum',
    goPlusChainId: '1',
    ecosystem: 'evm',
    label: 'Ethereum',
  },
  BSC: {
    chain: 'BSC',
    cacheKeyPrefix: 'bsc',
    dexScreenerSlug: 'bsc',
    goPlusChainId: '56',
    ecosystem: 'evm',
    label: 'BNB Chain',
  },
  BASE: {
    chain: 'BASE',
    cacheKeyPrefix: 'base',
    dexScreenerSlug: 'base',
    goPlusChainId: '8453',
    ecosystem: 'evm',
    label: 'Base',
  },
};

export const DEX_SLUG_TO_SCANNER_CHAIN: Record<string, ScannerChain | undefined> = {
  solana: 'SOLANA',
  ethereum: 'ETHEREUM',
  bsc: 'BSC',
  base: 'BASE',
};

/** Discriminated provider outcome preserving failures distinctly instead of collapsing to null. */
export type ProviderOutcome<T> =
  | { status: 'ok'; data: T; fetchedAt: string }
  | { status: 'no_match' }
  | { status: 'unavailable'; reason?: string }
  | { status: 'rate_limited'; retryAfter?: number }
  | { status: 'timeout' }
  | { status: 'oversized'; provider?: string; maxBytes: number }
  | { status: 'malformed' }
  | { status: 'http_error'; statusCode?: number };

export type ParsedScannerInput =
  | {
      kind: 'solana_address';
      ca: string;
      explicitChain: 'SOLANA' | null;
    }
  | {
      kind: 'evm_address';
      ca: string;
      explicitChain: Exclude<ScannerChain, 'SOLANA'> | null;
    }
  | {
      kind: 'dexscreener_token_url';
      chain: ScannerChain;
      ca: string;
      sourceUrl: string;
    }
  | {
      kind: 'dexscreener_pair_url';
      chain: ScannerChain;
      pairAddress: string;
      sourceUrl: string;
    };

export type PairQuoteDenominationKind = 'native' | 'stablecoin' | 'other_known' | 'unknown';
export type PairMatchSide = 'baseToken' | 'quoteToken';
export type PairVerificationStatus = 'verified' | 'unresolved';
export type PairVerificationFailureReason =
  | 'missing_pair_metadata'
  | 'wrong_chain'
  | 'token_contract_mismatch'
  | 'identical_pair_assets'
  | 'ambiguous_multiple_pairs'
  | 'duplicate_pair_conflict'
  | 'unknown_quote_asset'
  | 'missing_liquidity_valuation'
  | 'missing_usd_conversion'
  | null;

export interface VerifiedPairInfo {
  status: PairVerificationStatus;
  failureReason: PairVerificationFailureReason;
  chain: ScannerChain;
  pairAddress: string | null;
  pairLabel: string | null;
  matchedSide: PairMatchSide | null;
  scannedTokenSymbol: string | null;
  counterpartyAddress: string | null;
  counterpartySymbol: string | null;
  denomination: string | null;
  denominationKind: PairQuoteDenominationKind;
  scannedTokenReserve?: number | null;
  counterpartyReserve: number | null;
  rawBaseReserve: number | null;
  usdEquivalent: number | null;
  usdValuationSource?: 'dexscreener' | 'snapshot' | null;
  usdConversionStatus: 'verified' | 'missing_conversion' | 'unavailable';
  liquidityReportedIn: 'usd_equivalent' | 'native_reserve_only' | 'unavailable';
}

export interface DexScreenerMarketSnapshot {
  chain: ScannerChain;
  dexScreenerSlug: ScannerDexSlug;
  tokenAddress: string;
  pairAddress: string;
  pairUrl: string | null;
  dexId: string | null;
  name: string | null;
  symbol: string | null;
  quoteAddress: string | null;
  quoteSymbol: string | null;
  priceUsd: number | null;
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  pairCreatedAt: string | null;
  pairAgeSeconds: number | null;
  imageUrl: string | null;
  websites: string[];
  socials: Array<{ type: string; url: string }>;
  pairVerification?: VerifiedPairInfo;
}

/** Optional descriptive market intelligence only — never used for future security scoring. */
export interface DexScreenerPaidStatus {
  descriptiveOnly: true;
  hasApprovedOrder: boolean | null;
  approvedCount?: number | null;
  orders: Array<{
    type: string;
    status: string;
    paymentTimestamp: number | null;
  }>;
}

export type NormalizedTax = {
  rawValue: string | number | null;
  percent: number | null;
  status: 'verified' | 'unavailable' | 'malformed';
};

export type HolderClassification =
  | 'verified_burn'
  | 'verified_liquidity_pool'
  | 'verified_locker'
  | 'verified_infrastructure'
  | 'ordinary_wallet'
  | 'unknown_contract';

export type ClassifiedHolder = {
  address: string;
  percentage: number;
  classification: HolderClassification;
  verified: boolean;
};

export type HolderSampleState =
  | 'complete'
  | 'provider_truncated'
  | 'empty'
  | 'unavailable'
  | 'malformed';

export interface HolderAnalysisSummary {
  sampleState: HolderSampleState;
  providerReturnedCount: number;
  classifiedCount: number;
  excludedCount: number;
  retainedCount: number;
  truncated: boolean;
  fewerThanEightRetained: boolean;
  ordinaryWalletPct: number | null;
  unknownContractPct: number | null;
  top10RetainedPct: number | null;
  retainedHolders: ClassifiedHolder[];
  excludedHolders: ClassifiedHolder[];
}

export type CreatorExposureState = 'verified_known' | 'creator_below_top_k' | 'unavailable';

/** EVM-only canonical ownership-state enum (never applied to SOLANA). */
export type OwnershipState =
  | 'verified_active_ownership'
  | 'remaining_privileged_roles'
  | 'verified_renounced_ownership'
  | 'unknown_ownership';

export type EvmOwnerAddressType = 'NONZERO' | 'BURN' | 'NULL' | 'MALFORMED';

export type LpScopeState = 'exact_primary_match' | 'liquidity_fallback' | 'unmatched' | 'unavailable';

export type PoolIdentificationConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'UNKNOWN';

export type ScanConfidence = 'HIGH' | 'MEDIUM' | 'LOW';

export type SolanaTransferFeeState =
  | 'enabled'
  | 'disabled'
  | 'not_supported_spl'
  | 'unknown_enabled'
  | 'unavailable'
  | 'malformed'
  | 'conflicting';

export type LiquidityDiscrepancyState =
  | 'consistent'
  | 'confirmed_contradiction'
  | 'incomplete_indexing'
  | 'missing_pool_match'
  | 'stale_provider_data'
  | 'unavailable_liquidity_evidence';

export type RiskClassificationBand =
  | 'LOW RISK'
  | 'MEDIUM'
  | 'HIGH'
  | 'CRITICAL'
  | 'UNVERIFIED';

export type ScoringCategoryId =
  | 'contract_authority'
  | 'liquidity_security'
  | 'holder_distribution'
  | 'trading_risks'
  | 'launch_insider';

export interface ScannerRiskItem {
  name: string;
  level: string | null;
  description: string | null;
  value: string | null;
}

export type RugCheckRiskEvidenceState =
  | 'present'
  | 'empty'
  | 'missing'
  | 'null'
  | 'malformed'
  | 'truncated';

export interface InternalRugCheckRiskItem extends ScannerRiskItem {
  score: number | null;
}

export interface RugCheckRiskEvidence {
  state: RugCheckRiskEvidenceState;
  items: InternalRugCheckRiskItem[];
  totalObserved: number | null;
  retainedCount: number;
  rejectedCount: number;
  truncated: boolean;
}

export type ProviderFieldEvidenceStatus =
  | 'verified_documentation_and_live_payload'
  | 'verified_live_payload_only'
  | 'verified_documentation_only'
  | 'unverified'
  | 'conflicting';

export type TransferFeeEvidenceState =
  | 'verified_enabled'
  | 'verified_disabled'
  | 'not_supported_spl'
  | 'unknown'
  | 'missing'
  | 'null'
  | 'malformed'
  | 'conflicting';

export interface RugCheckTransferFeeEvidence {
  state: TransferFeeEvidenceState;
  rawPct: number | string | null;
  normalizedPercent: number | null;
  rawMaxAmount: number | string | null;
  rawAuthority: string | null;
  authorityMutable: boolean | null;
  sourceFields: string[];
  schemaVariant: 'legacy_enable' | 'live_current' | 'mixed_conflicting' | 'none' | 'unknown';
  limitation: string | null;
}

export type Token2022FeeState =
  | 'verified_enabled'
  | 'verified_zero_fee'
  | 'unknown'
  | 'missing'
  | 'null'
  | 'malformed'
  | 'conflicting'
  | 'unsupported';

export interface Token2022TransferFeeSnapshot {
  epoch: string;
  basisPoints: number;
  maximumFee: string;
}

export interface Token2022TransferFeeEvidence {
  state: Token2022FeeState;
  currentEpoch: string | null;
  selectedConfiguration: 'older' | 'newer' | null;
  activeEpoch: string | null;
  activeBasisPoints: number | null;
  activePercent: number | null;
  activeMaximumFee: string | null;
  olderTransferFee: Token2022TransferFeeSnapshot | null;
  newerTransferFee: Token2022TransferFeeSnapshot | null;
  transferFeeConfigAuthority: string | null;
  withdrawWithheldAuthority: string | null;
  withheldAmount: string | null;
  topLevelConflict: boolean;
  limitation: string | null;
}

export type RugCheckRating = 'GOOD' | 'FAIR' | 'RUG';
export type RugCheckScoreStatus = 'AVAILABLE' | 'UNAVAILABLE' | 'INVALID';
export type RugCheckScoreSource = 'rugcheck';

export interface RugCheckScoreNormalization {
  rugCheckScore: number | null;
  rugCheckScoreNormalised: number | null;
  rugCheckRating: RugCheckRating | null;
  rugCheckStatus: RugCheckScoreStatus;
  rugCheckSource: RugCheckScoreSource | null;
}

export interface SolanaRugCheckObservations {
  mint: string;
  mintAuthorityPresent: boolean | null;
  freezeAuthorityPresent: boolean | null;
  creatorAddress: string | null;
  creatorHoldingPct: number | null;
  transferFeePct: number | null;
  totalHolders: number | null;
  topHoldersPct: number | null;
  lpLockedPct: number | null;
  totalMarketLiquidityUsd: number | null;
  insiderNetworksDetected: number | null;
  bundlerHolderCount: number | null;
  bundlerHoldingPct?: number | null;
  marketTypes: string[];
  launchpadName?: string | null;
  launchpadPlatform?: string | null;
  risks: ScannerRiskItem[];
  rugCheckScore?: number | null;
  rugCheckScoreNormalised?: number | null;
  rugCheckRating?: RugCheckRating | null;
  rugCheckStatus?: RugCheckScoreStatus;
  rugCheckSource?: RugCheckScoreSource | null;
  // Additive Stage 3.2.8 evidence fields
  lpScopeState?: LpScopeState;
  primaryPoolLpLockedPct?: number | null;
  fallbackPoolLpLockedPct?: number | null;
  matchedPrimaryMarketLiquidityUsd?: number | null;
  holderSummary?: HolderAnalysisSummary;
  creatorState?: CreatorExposureState;
  creatorUpperBoundPct?: number | null;
  transferFeeState?: SolanaTransferFeeState;
  transferFeeMaxFee?: string | number | null;
  transferFeeAuthorityMutable?: boolean | null;
  tokenProgram?: string | null;
  unknownRisks?: ScannerRiskItem[];
  riskEvidence?: RugCheckRiskEvidence;
  transferFeeEvidence?: RugCheckTransferFeeEvidence;
  token2022TransferFee?: Token2022TransferFeeEvidence;
  reportSource?: 'full_report' | 'goplus_solana_fallback';
}

export interface EvmGoPlusObservations {
  chain: Exclude<ScannerChain, 'SOLANA'>;
  chainId: ScannerGoPlusChainId;
  contractAddress: string;
  tokenName: string | null;
  tokenSymbol: string | null;
  isOpenSource: boolean | null;
  isProxy: boolean | null;
  isMintable: boolean | null;
  canTakeBackOwnership: boolean | null;
  ownerChangeBalance: boolean | null;
  hiddenOwner: boolean | null;
  selfdestruct: boolean | null;
  externalCall: boolean | null;
  isHoneypot: boolean | null;
  isBlacklisted: boolean | null;
  isWhitelisted: boolean | null;
  buyTaxPct: number | null;
  sellTaxPct: number | null;
  ownerAddress: string | null;
  creatorAddress: string | null;
  ownerPercent: number | null;
  creatorPercent: number | null;
  holderCount: number | null;
  topHoldersPct: number | null;
  lpHolderCount: number | null;
  lpLockedPct: number | null;
  // Additive Stage 3.2.8 evidence fields
  buyTax?: NormalizedTax;
  sellTax?: NormalizedTax;
  transferPausable?: boolean | null;
  slippageModifiable?: boolean | null;
  antiWhaleModifiable?: boolean | null;
  cannotBuy?: boolean | null;
  cannotSellAll?: boolean | null;
  tradingCooldown?: boolean | null;
  isAntiWhale?: boolean | null;
  holderSummary?: HolderAnalysisSummary;
  lpScopeState?: LpScopeState;
  lpLockExpiryTimestamp?: number | null;
  lpEmptyOnClmm?: boolean;
}

export interface AmbiguousChainCandidate {
  chain: ScannerChain;
  chainId: ScannerDexSlug;
  pairAddress: string;
  liquidityUsd: number | null;
  dexId: string | null;
  baseSymbol: string | null;
  quoteSymbol: string | null;
}

export interface ScanAmbiguousResponse {
  ok: true;
  status: 'ambiguous';
  address: string;
  candidates: AmbiguousChainCandidate[];
  fetchedAt: string;
}

export interface ScanOkResponse {
  ok: true;
  status: 'ok';
  chain: ScannerChain;
  ecosystem: 'solana' | 'evm';
  canonicalAddress: string;
  resolvedFrom: ParsedScannerInput['kind'];
  cache: {
    hit: boolean;
    ttlSeconds: number;
    key: string;
  };
  market: DexScreenerMarketSnapshot;
  paidStatus: ProviderOutcome<DexScreenerPaidStatus> | { status: 'skipped'; reason: string };
  security:
    | {
        provider: 'rugcheck';
        outcome: ProviderOutcome<SolanaRugCheckObservations>;
      }
    | {
        provider: 'goplus';
        outcome: ProviderOutcome<EvmGoPlusObservations>;
      };
  completeness: 'complete' | 'partial';
  scannedAt: string;
}

export interface ScanErrorResponse {
  ok: false;
  status:
    | 'invalid_input'
    | 'unsupported_chain'
    | 'no_match'
    | 'rate_limited'
    | 'provider_unavailable'
    | 'malformed_upstream';
  error: string;
  retryAfter?: number;
}

export type ScannerPolicyId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8' | 'E1';

export interface PolicyGapRecord {
  policyId: ScannerPolicyId;
  disabledPolicy: string;
  affectedCheck: string;
  reason: string;
  resultIncomplete: boolean;
  classificationRestricted: boolean;
}

export type ReconciledEvidenceState = 'CONFIRMED' | 'CONFLICTED' | 'UNAVAILABLE' | 'MALFORMED';

export interface SecurityReconciliationMetadata {
  hasMaterialConflict: boolean;
  hasLiquidityConflict?: boolean;
  hasStaleSource?: boolean;
  hasMalformedSource?: boolean;
  fieldStates?: Record<string, ReconciledEvidenceState>;
  conflictNotices?: string[];
}
