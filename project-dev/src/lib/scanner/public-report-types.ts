import type {
  ParsedScannerInput,
  RiskClassificationBand,
  RugCheckRating,
  RugCheckScoreSource,
  RugCheckScoreStatus,
  ScanAmbiguousResponse,
  ScanConfidence,
  ScanErrorResponse,
  ScannerChain,
} from './types';

export type PublicCheckStatus = 'PASS' | 'WARN' | 'FAIL' | 'UNAVAILABLE';

export type PublicFindingCategory =
  | 'contract_security'
  | 'liquidity'
  | 'holders'
  | 'trading_risks';

export interface PublicFindingCard {
  id: string;
  category: PublicFindingCategory;
  status: PublicCheckStatus;
  title: string;
  summary: string;
  whatDetected: string;
  whyItMatters: string;
  potentialRisk: string;
}

export interface PublicIndicatorRow {
  id: string;
  label: string;
  value: string;
  status: PublicCheckStatus;
}

export interface PublicCriticalAlert {
  title: string;
  whatDetected: string;
  whyItMatters: string;
  potentialRisk: string;
}

export interface PublicUnavailableArea {
  title: string;
  category: string;
  reason: string;
}

export type TradeDecisionVerdict =
  | 'TRADEABLE'
  | 'PROCEED WITH CAUTION'
  | 'AVOID THIS TOKEN'
  | 'INSUFFICIENT DATA';

export type PublicDecisionSignalTone = 'RISK' | 'WARNING' | 'PASS' | 'INFO';

export interface PublicDecisionSignal {
  tone: PublicDecisionSignalTone;
  label: string;
}

export interface PublicTradeDecision {
  verdict: TradeDecisionVerdict;
  explanation: string;
  primaryReason: string;
  riskSummary: string;
  signals?: PublicDecisionSignal[];
  confidence: ScanConfidence;
  completeness: 'complete' | 'partial';
}

export interface PublicBondingCurveStatus {
  status: 'bonding_curve' | 'migrated' | 'not_applicable' | 'unavailable';
  label: string;
  launchpad: string | null;
  detail: string | null;
}

export interface PublicTokenOverview {
  name: string | null;
  symbol: string | null;
  contractAddress: string;
  chain: ScannerChain;
  chainLabel: string;
  ecosystem: 'solana' | 'evm';
  pairCreatedAt: string | null;
  pairAgeSeconds: number | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  priceChange24hPct: number | null;
  primaryPairAddress: string;
  primaryPairUrl: string | null;
  quoteSymbol: string | null;
  dexName: string | null;
  imageUrl: string | null;
  websites: string[];
  socials: Array<{ type: string; url: string }>;
}

export interface PublicRiskAssessment {
  classification: RiskClassificationBand;
  classificationStatus: 'SCORED' | 'CRITICAL_OVERRIDE' | 'UNVERIFIED';
  score: number | null;
  confidence: ScanConfidence;
  completeness: 'complete' | 'partial';
  summaryText: string;
  lowRiskNotice: string | null;
  providerNotice: string | null;
  counts: {
    pass: number;
    warn: number;
    fail: number;
    unavailable: number;
  };
  criticalAlerts: PublicCriticalAlert[];
  keyFindings: PublicFindingCard[];
  unavailableAreas: PublicUnavailableArea[];
  disclaimer: string;
}

export interface PublicHolderAnalysis {
  totalHolders: number | null;
  top10ConcentrationPct: number | null;
  largestHolderPct: number | null;
  creatorConcentrationPct: number | null;
  creatorState: 'verified_known' | 'below_top_holders' | 'unavailable';
  creatorAttribution?:
    | 'creator_wallet_only'
    | 'creator_or_owner_partial'
    | 'below_top_holders_estimate'
    | 'unavailable';
  creatorUpperBoundPct: number | null;
  sampleStatus: 'complete' | 'partial_sample' | 'unavailable';
  excludedSystemHoldersCount: number | null;
  insiderNetworksDetected: number | null;
  bundlerHolderCount: number | null;
  bundlerHoldingPct: number | null;
  checks: PublicFindingCard[];
}

export interface PublicDexPaidStatus {
  status: 'paid' | 'not_detected' | 'unavailable';
  approvedOrderCount: number | null;
  disclaimer: string;
}

export interface PublicLiquidityIntelligence {
  dexName: string | null;
  primaryPairAddress: string;
  primaryPairUrl: string | null;
  quoteSymbol: string | null;
  pairLabel?: string | null;
  quoteDenomination?: string | null;
  denominationKind?: 'native' | 'stablecoin' | 'other_known' | 'unknown';
  pairStatus?: 'verified' | 'unresolved';
  pairFailureReason?: string | null;
  scannedTokenReserve?: number | null;
  rawQuoteReserve?: number | null;
  usdValuationSource?: 'dexscreener' | 'snapshot' | null;
  usdConversionStatus?: 'verified' | 'missing_conversion' | 'unavailable';
  liquidityReportedIn?: 'usd_equivalent' | 'native_reserve_only' | 'unavailable';
  liquidityUsd: number | null;
  marketCapUsd: number | null;
  liquidityToMcapRatioPct: number | null;
  lpLockedPct: number | null;
  lpScope: 'primary_pool_matched' | 'fallback_pool' | 'unmatched' | 'unavailable';
  poolConsistency:
    | 'consistent'
    | 'discrepancy_detected'
    | 'incomplete_indexing'
    | 'unmatched_pool'
    | 'stale_data'
    | 'unavailable';
  sameChainPoolCount: number | null;
  primaryPoolSharePct: number | null;
  dexPaidStatus: PublicDexPaidStatus;
  bondingCurve: PublicBondingCurveStatus;
  checks: PublicFindingCard[];
}

export interface PublicContractSecurity {
  ecosystem: 'solana' | 'evm';
  indicators: PublicIndicatorRow[];
  checks: PublicFindingCard[];
}

export interface PublicTradingRisks {
  ecosystem: 'solana' | 'evm';
  indicators: PublicIndicatorRow[];
  checks: PublicFindingCard[];
}

export interface PublicRugCheckAssessment {
  rugCheckScore: number | null;
  rugCheckScoreNormalised: number | null;
  rugCheckRating: RugCheckRating | null;
  rugCheckStatus: RugCheckScoreStatus;
  rugCheckSource: RugCheckScoreSource | null;
  scaleDescription: string;
  disclaimer: string;
}

export interface PublicScanReportOkResponse {
  ok: true;
  status: 'ok';
  chain: ScannerChain;
  chainLabel: string;
  ecosystem: 'solana' | 'evm';
  canonicalAddress: string;
  resolvedFrom: ParsedScannerInput['kind'];
  cache: {
    hit: boolean;
    ttlSeconds: number;
  };
  scannedAt: string;
  overview: PublicTokenOverview;
  decision: PublicTradeDecision;
  assessment: PublicRiskAssessment;
  rugCheck?: PublicRugCheckAssessment;
  holders: PublicHolderAnalysis;
  liquidity: PublicLiquidityIntelligence;
  contractSecurity: PublicContractSecurity;
  tradingRisks: PublicTradingRisks;
}

export type PublicScanReportResponse =
  | PublicScanReportOkResponse
  | ScanAmbiguousResponse
  | ScanErrorResponse;
