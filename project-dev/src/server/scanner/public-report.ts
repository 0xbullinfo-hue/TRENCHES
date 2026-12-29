import { EVM_BURN_ADDRESSES } from '@/lib/scanner/holders';
import { formatTokenReserve, formatUsd } from '@/lib/scanner/metric-presentation';
import { verifyMarketSnapshotPair } from '@/lib/scanner/pair-verification';
import {
  SCANNER_CHAIN_SPECS,
  type DexScreenerMarketSnapshot,
  type DexScreenerPaidStatus,
  type EvmGoPlusObservations,
  type ParsedScannerInput,
  type ProviderOutcome,
  type ScanConfidence,
  type ScannerChain,
  type SolanaRugCheckObservations,
  type VerifiedPairInfo,
} from '@/lib/scanner/types';
import type {
  PublicBondingCurveStatus,
  PublicCheckStatus,
  PublicCriticalAlert,
  PublicDecisionSignal,
  PublicFindingCard,
  PublicFindingCategory,
  PublicIndicatorRow,
  PublicLiquidityIntelligence,
  PublicRugCheckAssessment,
  PublicScanReportOkResponse,
  PublicTradeDecision,
  PublicUnavailableArea,
  TradeDecisionVerdict,
} from '@/lib/scanner/public-report-types';
import type {
  CriticalOverrideFinding,
  EvaluatedCheckResult,
  SecurityAnalysisReport,
} from './analyzer';

export const SCANNER_RESEARCH_DISCLAIMER =
  'TRENCHLABS provides read-only on-chain research for informational purposes only. This report is not financial advice, a trading recommendation, or a guarantee of token safety.';

export const DEX_PAID_DISCLAIMER =
  'Informational context only — a paid DEX profile does not verify token legitimacy and does not improve the security score.';

export const LOW_RISK_NOTICE =
  'A LOW RISK classification reflects currently verified on-chain checks and does not guarantee token safety, liquidity stability, or trading outcomes.';

export const RUGCHECK_ASSESSMENT_DISCLAIMER =
  'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.';

export const RUGCHECK_SCALE_DESCRIPTION =
  'RugCheck raw risk score (0+, lower indicates lower risk; GOOD < 1,000, FAIR 1,000-4,999, RUG >= 5,000)';

const DEX_DISPLAY_NAMES: Record<string, string> = {
  raydium: 'Raydium',
  raydium_cpmm: 'Raydium CPMM',
  orca: 'Orca',
  meteora: 'Meteora',
  pumpswap: 'PumpSwap',
  pumpfun: 'Pump.fun',
  jupiter: 'Jupiter',
  uniswap: 'Uniswap',
  uniswap_v2: 'Uniswap V2',
  uniswap_v3: 'Uniswap V3',
  uniswap_v4: 'Uniswap V4',
  pancakeswap: 'PancakeSwap',
  pancakeswap_v2: 'PancakeSwap V2',
  pancakeswap_v3: 'PancakeSwap V3',
  aerodrome: 'Aerodrome',
  aerodrome_v2: 'Aerodrome V2',
  baseswap: 'BaseSwap',
  sushiswap: 'SushiSwap',
  camelot: 'Camelot',
};

export interface BuildPublicScanReportParams {
  chain: ScannerChain;
  canonicalAddress: string;
  resolvedFrom: ParsedScannerInput['kind'];
  cacheHit: boolean;
  cacheTtlSeconds: number;
  scannedAt: string;
  market: DexScreenerMarketSnapshot;
  sameChainPoolCount: number | null;
  primaryPoolSharePct: number | null; // 0..1 fraction from pair-resolver
  paidStatus: ProviderOutcome<DexScreenerPaidStatus> | { status: 'skipped'; reason: string };
  securityOutcome:
    | { provider: 'rugcheck'; outcome: ProviderOutcome<SolanaRugCheckObservations> }
    | { provider: 'goplus'; outcome: ProviderOutcome<EvmGoPlusObservations> };
  analysis: SecurityAnalysisReport;
}

function formatDexName(dexId: string | null): string | null {
  if (!dexId || !dexId.trim()) return null;
  const key = dexId.trim().toLowerCase();
  if (DEX_DISPLAY_NAMES[key]) return DEX_DISPLAY_NAMES[key];
  return dexId
    .trim()
    .split(/[_\-\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ');
}

function sanitizeHttpsUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function roundPct(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Number(value.toFixed(2));
}

function mapLpScope(
  lpScope: SecurityAnalysisReport['lpScopeState']
): PublicLiquidityIntelligence['lpScope'] {
  switch (lpScope) {
    case 'exact_primary_match':
      return 'primary_pool_matched';
    case 'liquidity_fallback':
      return 'fallback_pool';
    case 'unmatched':
      return 'unmatched';
    default:
      return 'unavailable';
  }
}

function mapPoolConsistency(
  state: SecurityAnalysisReport['liquidityDiscrepancyState']
): PublicLiquidityIntelligence['poolConsistency'] {
  switch (state) {
    case 'consistent':
      return 'consistent';
    case 'confirmed_contradiction':
      return 'discrepancy_detected';
    case 'incomplete_indexing':
      return 'incomplete_indexing';
    case 'missing_pool_match':
      return 'unmatched_pool';
    case 'stale_provider_data':
      return 'stale_data';
    default:
      return 'unavailable';
  }
}

function buildProviderNotice(
  securityOutcome: BuildPublicScanReportParams['securityOutcome']
): string | null {
  const status = securityOutcome.outcome.status;
  if (status === 'ok') {
    if (
      securityOutcome.provider === 'rugcheck' &&
      securityOutcome.outcome.data.reportSource === 'goplus_solana_fallback'
    ) {
      return 'Primary Solana security report was unavailable; showing verified partial data from a backup security source. Unverified checks are marked Unavailable.';
    }
    return null;
  }
  if (status === 'oversized') {
    return 'The security provider report exceeded the supported size limit (512 KB retained limit). Market data is shown below, and unverified security checks are marked Unavailable.';
  }
  if (status === 'malformed') {
    return 'The security provider response could not be validated. Market data is shown below, and unverified security checks are marked Unavailable.';
  }
  if (status === 'timeout') {
    return 'The security provider timed out before completing analysis. Market data is shown below, and unverified security checks are marked Unavailable.';
  }
  if (status === 'rate_limited') {
    return 'The security provider is temporarily rate-limiting requests. Market data is shown below; please retry shortly for full security verification.';
  }
  return 'Security provider data is temporarily unavailable. Market data is shown below, and unverified security checks are marked Unavailable.';
}

function buildPublicRugCheckAssessment(
  securityOutcome: BuildPublicScanReportParams['securityOutcome']
): PublicRugCheckAssessment {
  if (securityOutcome.provider === 'rugcheck' && securityOutcome.outcome.status === 'ok') {
    const obs = securityOutcome.outcome.data;
    if (obs.reportSource !== 'goplus_solana_fallback' && obs.rugCheckStatus === 'AVAILABLE' && typeof obs.rugCheckScore === 'number' && Number.isFinite(obs.rugCheckScore) && obs.rugCheckRating) {
      return {
        rugCheckScore: obs.rugCheckScore,
        rugCheckScoreNormalised:
          typeof obs.rugCheckScoreNormalised === 'number' && Number.isFinite(obs.rugCheckScoreNormalised)
            ? obs.rugCheckScoreNormalised
            : null,
        rugCheckRating: obs.rugCheckRating,
        rugCheckStatus: 'AVAILABLE',
        rugCheckSource: 'rugcheck',
        scaleDescription: RUGCHECK_SCALE_DESCRIPTION,
        disclaimer: RUGCHECK_ASSESSMENT_DISCLAIMER,
      };
    }

    if (obs.reportSource !== 'goplus_solana_fallback' && obs.rugCheckStatus === 'INVALID') {
      return {
        rugCheckScore: null,
        rugCheckScoreNormalised: null,
        rugCheckRating: null,
        rugCheckStatus: 'INVALID',
        rugCheckSource: null,
        scaleDescription: RUGCHECK_SCALE_DESCRIPTION,
        disclaimer: RUGCHECK_ASSESSMENT_DISCLAIMER,
      };
    }
  }

  return {
    rugCheckScore: null,
    rugCheckScoreNormalised: null,
    rugCheckRating: null,
    rugCheckStatus: 'UNAVAILABLE',
    rugCheckSource: null,
    scaleDescription: RUGCHECK_SCALE_DESCRIPTION,
    disclaimer: RUGCHECK_ASSESSMENT_DISCLAIMER,
  };
}

function buildCriticalAlert(
  chain: ScannerChain,
  finding: CriticalOverrideFinding
): PublicCriticalAlert {
  if (finding.code === 'CRIT_HONEYPOT_CONFIRMED') {
    return {
      title: 'Confirmed Honeypot Behavior',
      whatDetected:
        'Security verification indicates holders are prevented from selling tokens normally.',
      whyItMatters:
        'If selling is blocked or restricted to privileged accounts, buyers cannot exit their positions.',
      potentialRisk:
        'High likelihood of total loss of funds committed to this token.',
    };
  }
  if (finding.code === 'CRIT_HIDDEN_OWNER_WITH_PRIVILEGE') {
    return {
      title: 'Hidden Administrative Control',
      whatDetected:
        'A hidden or obscured administrative control path appears paired with privileged contract capabilities.',
      whyItMatters:
        'Obscured control makes it difficult to verify who can alter token behavior after launch.',
      potentialRisk:
        'Privileged operators could modify contract behavior or restrict trading without warning.',
    };
  }
  if (finding.code === 'CRIT_SELFDESTRUCT_ACTIVE') {
    return {
      title: 'Active Contract Destruction Capability',
      whatDetected:
        'Active administrative control over contract self-destruction logic was detected.',
      whyItMatters:
        'Destroying a token contract can permanently break transfers and liquidity interactions.',
      potentialRisk:
        'Holders could lose the ability to transfer or recover token value.',
    };
  }
  // CRIT_PUNITIVE_TAX — communicate full CRITICAL severity without exposing transfer-fee details.
  if (chain === 'SOLANA') {
    return {
      title: 'Critical Trading Risk Detected',
      whatDetected:
        'Automated security analysis detected a critical trading risk on this token.',
      whyItMatters:
        'Critical trading risks can prevent holders from realizing expected value when moving or selling tokens.',
      potentialRisk:
        'Holders face a severe likelihood of losing most or all token value during transfers or exits.',
    };
  }
  return {
    title: 'Severe Trading Tax Risk',
    whatDetected:
      'Verified buy or sell tax parameters indicate an extreme trading deduction.',
    whyItMatters:
      'Extreme trading taxes prevent ordinary buyers from exiting near market value.',
    potentialRisk:
      'Most or all trade value could be deducted on entry or exit.',
  };
}

interface CopyTemplate {
  title: string;
  category: PublicFindingCategory;
  byStatus: Record<
    PublicCheckStatus,
    {
      summary: string;
      whatDetected: string;
      whyItMatters: string;
      potentialRisk: string;
    }
  >;
}

function getCheckCopy(checkId: string, isEvm: boolean): CopyTemplate | null {
  switch (checkId) {
    case 'auth_mint_control':
      return {
        title: 'Mint Authority',
        category: 'contract_security',
        byStatus: {
          PASS: {
            summary: 'No active mint authority detected.',
            whatDetected: 'Security data indicates new tokens cannot be freely minted.',
            whyItMatters: 'Fixed or revoked mint control limits unexpected supply expansion.',
            potentialRisk: 'Low supply-dilution risk from minting; monitor other contract controls separately.',
          },
          WARN: {
            summary: 'Limited or conditional mint capability detected.',
            whatDetected: 'Mint control could not be confirmed as fully revoked.',
            whyItMatters: 'Conditional mint rights can introduce uncertainty around maximum supply.',
            potentialRisk: 'Unexpected token issuance could dilute existing holders.',
          },
          FAIL: {
            summary: 'Active mint authority retained.',
            whatDetected: 'The token retains an active ability to mint additional supply.',
            whyItMatters: 'An active mint controller can create new tokens beyond the current circulating supply.',
            potentialRisk: 'New issuance can dilute holders and sharply reduce market value.',
          },
          UNAVAILABLE: {
            summary: 'Mint authority status could not be verified.',
            whatDetected: 'Current security data did not provide a verified mint-authority status.',
            whyItMatters: 'Without this check, unexpected supply expansion cannot be ruled out.',
            potentialRisk: 'Unverified mint controls could allow future token dilution.',
          },
        },
      };
    case 'auth_freeze_authority':
      return {
        title: 'Freeze Authority',
        category: 'contract_security',
        byStatus: {
          PASS: {
            summary: 'Freeze authority is revoked.',
            whatDetected: 'No active freeze authority was reported for this token.',
            whyItMatters: 'Revoked freeze authority prevents individual wallets from being locked from transfers.',
            potentialRisk: 'Low risk of unilateral wallet freezing.',
          },
          WARN: {
            summary: 'Freeze authority status requires caution.',
            whatDetected: 'Potential freeze-related control signals were observed.',
            whyItMatters: 'Freeze capabilities allow token accounts to be halted from moving tokens.',
            potentialRisk: 'Affected wallets could be temporarily or permanently blocked from selling.',
          },
          FAIL: {
            summary: 'Active freeze authority detected.',
            whatDetected: 'An active authority can freeze holder token accounts.',
            whyItMatters: 'A freeze controller can stop specific wallets from transferring or selling tokens.',
            potentialRisk: 'Holders could be prevented from exiting positions.',
          },
          UNAVAILABLE: {
            summary: 'Freeze authority could not be verified.',
            whatDetected: 'Security data did not report a verified freeze-authority status.',
            whyItMatters: 'Without verification, account-freezing capability cannot be excluded.',
            potentialRisk: 'Holders may face unverified transfer-blocking risk.',
          },
        },
      };
    case 'auth_program_metadata_mutability':
      return {
        title: 'Metadata & Program Mutability',
        category: 'contract_security',
        byStatus: {
          PASS: {
            summary: 'No mutable metadata or program risks flagged.',
            whatDetected: 'No verified metadata or program-mutability risk flags were triggered.',
            whyItMatters: 'Immutable token metadata reduces the risk of post-launch misrepresentation.',
            potentialRisk: 'Low risk of sudden metadata alteration.',
          },
          WARN: {
            summary: 'Mutable metadata or program configuration noted.',
            whatDetected: 'One or more metadata or program mutability warnings were observed.',
            whyItMatters: 'Mutable metadata can allow token branding or attributes to be changed after launch.',
            potentialRisk: 'Token presentation or program parameters could shift unexpectedly.',
          },
          FAIL: {
            summary: 'High-risk metadata or program mutability detected.',
            whatDetected: 'Verified security findings indicate elevated program or metadata mutability.',
            whyItMatters: 'Privileged upgrade or metadata control changes trust assumptions for holders.',
            potentialRisk: 'Post-launch changes could mislead buyers or alter token behavior.',
          },
          UNAVAILABLE: {
            summary: 'Metadata and program mutability could not be verified.',
            whatDetected: 'Insufficient verified risk-classification data was available for this check.',
            whyItMatters: 'Mutable programs or metadata can affect token behavior after launch.',
            potentialRisk: 'Unverified mutability means future changes cannot be ruled out.',
          },
        },
      };
    case 'auth_ownership_control':
      return {
        title: 'Contract Ownership',
        category: 'contract_security',
        byStatus: {
          PASS: {
            summary: 'Contract ownership appears renounced.',
            whatDetected: 'Verified ownership checks indicate ownership is set to a burn or zero address without reclaim flags.',
            whyItMatters: 'Renounced ownership reduces unilateral control over standard owner-gated functions.',
            potentialRisk: 'Separate proxy or role-based controls, if present, should still be reviewed.',
          },
          WARN: {
            summary: 'Active ownership or reclaim capability detected.',
            whatDetected: 'An active owner address or ownership-reclaim capability remains present.',
            whyItMatters: 'An owner can invoke privileged contract functions or regain control after renouncing.',
            potentialRisk: 'Contract parameters or restrictions could be altered by the controlling account.',
          },
          FAIL: {
            summary: 'Privileged ownership control flagged.',
            whatDetected: 'High-risk ownership retention or reclaim capabilities were reported.',
            whyItMatters: 'Centralized ownership concentrates authority over token mechanics.',
            potentialRisk: 'Holders rely on the owner not to alter trading or supply rules.',
          },
          UNAVAILABLE: {
            summary: 'Ownership status could not be verified.',
            whatDetected: 'Security data did not establish whether contract ownership is active or renounced.',
            whyItMatters: 'Unknown ownership leaves privileged contract control unverified.',
            potentialRisk: 'An undisclosed owner may still retain administrative access.',
          },
        },
      };
    case 'auth_source_verification':
      return {
        title: 'Source Code Verification',
        category: 'contract_security',
        byStatus: {
          PASS: {
            summary: 'Contract source code is verified.',
            whatDetected: 'The deployed contract source code is reported as open source and verified.',
            whyItMatters: 'Verified source code allows independent researchers to inspect contract logic.',
            potentialRisk: 'Verification improves transparency but does not prove the logic is risk-free.',
          },
          WARN: {
            summary: 'Partial source transparency.',
            whatDetected: 'Source verification status requires additional review.',
            whyItMatters: 'Incomplete source visibility makes contract behavior harder to audit.',
            potentialRisk: 'Unexpected contract logic may be harder to spot before interacting.',
          },
          FAIL: {
            summary: 'Contract source code is not verified.',
            whatDetected: 'The deployed contract is reported as closed source or unverified.',
            whyItMatters: 'Without verified source code, privileged functions cannot be independently inspected.',
            potentialRisk: 'Hidden restrictions or unexpected behaviors are harder to detect.',
          },
          UNAVAILABLE: {
            summary: 'Source verification could not be confirmed.',
            whatDetected: 'Security data did not include a verified source-code status.',
            whyItMatters: 'Open-source verification is a baseline transparency signal for EVM contracts.',
            potentialRisk: 'Unverified contracts may contain unreviewed logic.',
          },
        },
      };
    case 'auth_proxy_and_hidden_admin':
      return {
        title: 'Proxy & Privileged Admin Risks',
        category: 'contract_security',
        byStatus: {
          PASS: {
            summary: 'No proxy, hidden-owner, or privileged balance flags detected.',
            whatDetected: 'No upgradeable proxy, hidden owner, self-destruct, or balance-editing flags were triggered.',
            whyItMatters: 'Absence of these controls reduces the likelihood of abrupt contract-level changes.',
            potentialRisk: 'Low contract-override risk based on currently available indicators.',
          },
          WARN: {
            summary: 'Upgradeable proxy pattern detected.',
            whatDetected: 'The contract uses a proxy architecture or shows moderate admin-control indicators.',
            whyItMatters: 'Proxy contracts can be upgraded to new logic by whoever controls the admin slot.',
            potentialRisk: 'Future upgrades could change token rules without holder consent.',
          },
          FAIL: {
            summary: 'Dangerous privileged admin control flagged.',
            whatDetected: 'Hidden-owner, self-destruct, or balance-modification capabilities were reported.',
            whyItMatters: 'Such privileges allow extreme unilateral intervention in holder balances or contract state.',
            potentialRisk: 'Holders could face unexpected balance loss, broken transfers, or abrupt contract changes.',
          },
          UNAVAILABLE: {
            summary: 'Proxy and admin-control checks unavailable.',
            whatDetected: 'Security data did not provide complete proxy or privileged-admin indicators.',
            whyItMatters: 'Upgradeable or hidden administrative paths can override standard token rules.',
            potentialRisk: 'Unverified admin capabilities cannot be excluded.',
          },
        },
      };
    case 'liq_lock_burn_ratio':
      return {
        title: 'LP Lock / Burn Status',
        category: 'liquidity',
        byStatus: {
          PASS: {
            summary: 'Majority of primary-pool LP appears locked or burned.',
            whatDetected: 'Verified liquidity-lock or burn data covers most of the identified pool.',
            whyItMatters: 'Locked or burned LP reduces the risk of sudden developer liquidity removal.',
            potentialRisk: 'Check lock scope and duration; expiring locks can still be unlocked later.',
          },
          WARN: {
            summary: 'Partial LP lock or burn coverage.',
            whatDetected: 'Only part of the observed liquidity appears locked or burned.',
            whyItMatters: 'Unlocked liquidity can be withdrawn by LP holders at any time.',
            potentialRisk: 'Removing unlocked LP would reduce pool depth and harm exit liquidity.',
          },
          FAIL: {
            summary: 'Low or unverified LP lock coverage.',
            whatDetected: 'Less than half of observed liquidity appears locked or burned.',
            whyItMatters: 'When LP is mostly unlocked, liquidity providers can drain the pool abruptly.',
            potentialRisk: 'A sudden liquidity pull can leave holders unable to sell meaningfully.',
          },
          UNAVAILABLE: {
            summary: 'LP lock/burn data unavailable.',
            whatDetected: 'No verified lock or burn percentage was available for the primary pool.',
            whyItMatters: 'LP lock verification helps distinguish durable liquidity from withdrawable capital.',
            potentialRisk: 'Liquidity withdrawal risk cannot be ruled out without verified lock data.',
          },
        },
      };
    case 'liq_mcap_ratio':
      return {
        title: 'Liquidity-to-Market-Cap Ratio',
        category: 'liquidity',
        byStatus: {
          PASS: {
            summary: 'Healthy liquidity relative to market cap.',
            whatDetected: 'The primary pool holds a balanced share of the reported market capitalization.',
            whyItMatters: 'A stronger ratio reduces the gap between headline valuation and realizable exit depth.',
            potentialRisk: 'High volatility remains common in early-stage on-chain tokens.',
          },
          WARN: {
            summary: 'Thin liquidity relative to market cap.',
            whatDetected: 'Reported liquidity is modest compared with the headline market cap.',
            whyItMatters: 'Low liquidity-to-cap ratios amplify price drops when holders take profits.',
            potentialRisk: 'Displayed market cap may overstate how much value can actually exit.',
          },
          FAIL: {
            summary: 'Very low liquidity relative to market cap.',
            whatDetected: 'Liquidity is very small compared with reported market capitalization.',
            whyItMatters: 'Thin liquidity behind a high market cap creates fragile price support.',
            potentialRisk: 'Sharp drawdowns and severe exit slippage are likely under selling pressure.',
          },
          UNAVAILABLE: {
            summary: 'Liquidity-to-market-cap ratio unavailable.',
            whatDetected: 'Either liquidity or market capitalization was missing from market data.',
            whyItMatters: 'This ratio puts headline valuation into context against tradable depth.',
            potentialRisk: 'Valuation fragility cannot be assessed without both values.',
          },
        },
      };
    case 'liq_primary_pool_and_consistency':
      return {
        title: 'Primary Pool & Data Consistency',
        category: 'liquidity',
        byStatus: {
          PASS: {
            summary: 'Primary pool liquidity looks consistent across sources.',
            whatDetected: 'Liquidity concentration and cross-provider pool data appear aligned.',
            whyItMatters: 'Consistent pool reporting increases confidence that metrics reflect the active market.',
            potentialRisk: 'Market fragmentation can still change if new pools launch.',
          },
          WARN: {
            summary: 'Fragmented liquidity or minor pool inconsistency.',
            whatDetected: 'Liquidity is split across pools or cross-source data did not fully align.',
            whyItMatters: 'Fragmented markets can produce differing prices and lock coverage across venues.',
            potentialRisk: 'Metrics from one pool may not reflect overall tradable liquidity.',
          },
          FAIL: {
            summary: 'Material liquidity discrepancy detected.',
            whatDetected: 'Reported liquidity conflicted substantially between market and security sources.',
            whyItMatters: 'Conflicting pool data signals stale indexing, thin liquidity, or pool mismatches.',
            potentialRisk: 'Displayed pool depth or lock coverage may be unreliable.',
          },
          UNAVAILABLE: {
            summary: 'Cross-source pool consistency unavailable.',
            whatDetected: 'Insufficient multi-pool or cross-provider liquidity data was available to verify consistency.',
            whyItMatters: 'Confirming the dominant pool ensures security metrics apply to the active market.',
            potentialRisk: 'Fragmented or alternate pools may carry different liquidity risk.',
          },
        },
      };
    case 'hold_top10_concentration':
      return {
        title: 'Top 10 Holder Concentration',
        category: 'holders',
        byStatus: {
          PASS: {
            summary: 'Supply appears reasonably distributed across top holders.',
            whatDetected: 'The top 10 non-system holders account for a lower share of observed supply.',
            whyItMatters: 'Broader distribution reduces the impact any small group of wallets has on price.',
            potentialRisk: 'Separate wallets can still be controlled by the same entity.',
          },
          WARN: {
            summary: 'Elevated top-holder concentration.',
            whatDetected: 'A notable share of token supply is held by the top 10 retained wallets.',
            whyItMatters: 'Concentrated wallets can create significant downward pressure when selling.',
            potentialRisk: 'Coordinated or large single-wallet exits may trigger sharp drawdowns.',
          },
          FAIL: {
            summary: 'High top-holder concentration.',
            whatDetected: 'The top 10 retained holders control a large portion of total supply.',
            whyItMatters: 'Heavily concentrated ownership gives a few accounts outsized price control.',
            potentialRisk: 'Large holders could drain available liquidity rapidly if they sell.',
          },
          UNAVAILABLE: {
            summary: 'Top-holder concentration unavailable.',
            whatDetected: 'Complete holder distribution data was not available from the security provider.',
            whyItMatters: 'Without holder data, whale concentration cannot be measured.',
            potentialRisk: 'Unseen supply concentration could lead to sudden sell pressure.',
          },
        },
      };
    case 'hold_creator_deployer':
      return {
        title: 'Creator / Deployer Holdings',
        category: 'holders',
        byStatus: {
          PASS: {
            summary: 'Low creator or deployer holdings observed.',
            whatDetected: 'Verified creator/deployer balances appear low relative to total supply.',
            whyItMatters: 'Lower deployer holdings reduce direct sell pressure from the launching wallet.',
            potentialRisk: 'Creators may still hold tokens in separate, unlinked wallets.',
          },
          WARN: {
            summary: 'Noticeable creator or deployer holdings.',
            whatDetected: 'The creator or deployer wallet retains a moderate share of supply.',
            whyItMatters: 'Substantial creator holdings can affect price if sold into limited liquidity.',
            potentialRisk: 'Unexpected deployer selling could depress token value.',
          },
          FAIL: {
            summary: 'High creator or deployer concentration.',
            whatDetected: 'The creator or deployer wallet holds a large portion of supply.',
            whyItMatters: 'Large deployer balances create significant centralization and exit risk.',
            potentialRisk: 'A deployer sell-off could severely impact market price and liquidity.',
          },
          UNAVAILABLE: {
            summary: 'Creator holdings could not be verified.',
            whatDetected: 'The security provider did not report a verified balance for the creator wallet.',
            whyItMatters: 'Unknown creator balances should never be assumed to be zero.',
            potentialRisk: 'The deployer may still retain unverified supply.',
          },
        },
      };
    case 'launch_insider_networks':
      return {
        title: 'Insider & Bundled Activity',
        category: 'holders',
        byStatus: {
          PASS: {
            summary: 'No insider networks or bundled clusters flagged.',
            whatDetected: 'Security analysis did not detect linked insider networks among top holders.',
            whyItMatters: 'Linked launch wallets can disguise concentrated control as separate holders.',
            potentialRisk: 'On-chain heuristics cannot detect every off-chain relationship.',
          },
          WARN: {
            summary: 'Some insider or bundled-wallet signals detected.',
            whatDetected: 'Potential linked wallet clusters or bundled activity were identified.',
            whyItMatters: 'Related wallets often act together during price rallies or exits.',
            potentialRisk: 'Effective supply concentration may be higher than individual wallet rows suggest.',
          },
          FAIL: {
            summary: 'Significant insider or bundled networks detected.',
            whatDetected: 'Multiple linked insider networks or bundled holders were observed.',
            whyItMatters: 'Coordinated wallet networks can dominate early supply and liquidity exits.',
            potentialRisk: 'Simultaneous selling across linked wallets can collapse market price.',
          },
          UNAVAILABLE: {
            summary: 'Insider network analysis unavailable.',
            whatDetected: 'Linked insider-network evidence was not available for this scan.',
            whyItMatters: 'Without this check, coordinated wallet clustering cannot be assessed.',
            potentialRisk: 'Separate wallets could still be controlled by one group.',
          },
        },
      };
    case 'launch_pool_age_maturity':
      return {
        title: 'Pool Age & Market Maturity',
        category: 'liquidity',
        byStatus: {
          PASS: {
            summary: 'Trading pair has established history.',
            whatDetected: 'The primary pool has been active beyond early-launch volatility windows.',
            whyItMatters: 'Longer-lived pairs provide more observable trading and liquidity history.',
            potentialRisk: 'Age alone does not guarantee future safety or liquidity.',
          },
          WARN: {
            summary: 'Relatively new trading pair.',
            whatDetected: 'The primary pool launched recently and has limited trading history.',
            whyItMatters: 'New pools typically experience higher volatility and incomplete indexing.',
            potentialRisk: 'Early liquidity and holder distribution can change rapidly.',
          },
          FAIL: {
            summary: 'Very newly launched trading pair.',
            whatDetected: 'The primary pool has minimal elapsed trading history.',
            whyItMatters: 'Brand-new pools carry elevated rug-pull, volatility, and data-lag risk.',
            potentialRisk: 'Security conditions and liquidity can shift abruptly right after launch.',
          },
          UNAVAILABLE: {
            summary: 'Pair launch age unavailable.',
            whatDetected: 'Market data did not include a verified pool creation timestamp.',
            whyItMatters: 'Launch age helps contextualize how established the market is.',
            potentialRisk: 'Very recent launches may carry elevated early-market risk.',
          },
        },
      };
    case 'trade_honeypot_execution':
      return {
        title: 'Honeypot & Sellability',
        category: 'trading_risks',
        byStatus: {
          PASS: {
            summary: 'No honeypot behavior detected.',
            whatDetected: 'Automated simulation reported normal buy and sell execution without honeypot flags.',
            whyItMatters: 'Sellability checks verify that ordinary holders are not blocked from exiting.',
            potentialRisk: 'Dynamic contract rules can still change if privileged controls remain active.',
          },
          WARN: {
            summary: 'Trading execution restriction warning.',
            whatDetected: 'Buy restrictions or partial execution warnings were observed.',
            whyItMatters: 'Execution restrictions can prevent normal market participation.',
            potentialRisk: 'Traders may encounter blocked orders or asymmetric entry/exit conditions.',
          },
          FAIL: {
            summary: 'Honeypot or sell-block risk detected.',
            whatDetected: 'Security analysis reported honeypot behavior or inability to sell full balances.',
            whyItMatters: 'If tokens cannot be sold normally, market price does not represent recoverable value.',
            potentialRisk: 'High risk of losing funds committed to the token.',
          },
          UNAVAILABLE: {
            summary: 'Honeypot simulation unavailable.',
            whatDetected: 'A verified honeypot check was not returned for this contract.',
            whyItMatters: 'Without sellability verification, exit restrictions cannot be ruled out.',
            potentialRisk: 'Holders could face unverified sell-blocking risk.',
          },
        },
      };
    case 'trade_tax_anomaly':
      // Only reached for EVM (Solana is excluded completely before calling getCheckCopy).
      if (!isEvm) return null;
      return {
        title: 'Buy / Sell Tax & Slippage Controls',
        category: 'trading_risks',
        byStatus: {
          PASS: {
            summary: 'No excessive tax or modifiable tax risk detected.',
            whatDetected: 'Verified buy and sell taxes appear low without modifiable-tax warnings.',
            whyItMatters: 'Predictable, low trading taxes allow ordinary exits close to quoted price.',
            potentialRisk: 'Verify contract ownership to ensure taxes cannot be changed later.',
          },
          WARN: {
            summary: 'Elevated trading tax detected.',
            whatDetected: 'Verified buy or sell tax parameters are elevated above normal levels.',
            whyItMatters: 'Higher taxes reduce net proceeds on every swap.',
            potentialRisk: 'Significant value can be lost entering and exiting positions.',
          },
          FAIL: {
            summary: 'High or modifiable trading tax risk.',
            whatDetected: 'Tax rates appear very high or trading tax/slippage parameters are modifiable.',
            whyItMatters: 'Modifiable or extreme taxes can turn normal trading unfavorable without warning.',
            potentialRisk: 'An operator could raise taxes steeply and trap holders.',
          },
          UNAVAILABLE: {
            summary: 'Buy and sell tax percentages unavailable.',
            whatDetected: 'Buy and sell tax percentages could not be independently verified from current security data.',
            whyItMatters: 'Unexpected trading taxes reduce what holders receive on buy and sell orders.',
            potentialRisk: 'Unverified tax rates may result in higher-than-expected swap losses.',
          },
        },
      };
    case 'trade_transfer_restrictions':
      return {
        title: 'Transfer & Trading Restrictions',
        category: 'trading_risks',
        byStatus: {
          PASS: {
            summary: 'No transfer or trading restrictions detected.',
            whatDetected: 'No pause, blacklist, whitelist, cooldown, or anti-whale restriction flags were triggered.',
            whyItMatters: 'Unrestricted transfers help ensure open market participation.',
            potentialRisk: 'Low restriction risk based on currently verified indicators.',
          },
          WARN: {
            summary: 'Moderate trading restriction controls present.',
            whatDetected: 'One or more transfer controls such as cooldowns, anti-whale rules, or wallet lists were flagged.',
            whyItMatters: 'Configurable limits can restrict how much or how often holders trade.',
            potentialRisk: 'Privileged accounts may be able to limit normal buying or selling.',
          },
          FAIL: {
            summary: 'Restrictive transfer or pause controls detected.',
            whatDetected: 'Trading pause controls or modifiable transaction limits were reported.',
            whyItMatters: 'Pausable or modifiable restrictions allow operators to halt or throttle exits.',
            potentialRisk: 'Holders could be prevented from transferring or selling during volatility.',
          },
          UNAVAILABLE: {
            summary: 'Transfer restriction checks unavailable.',
            whatDetected: 'Insufficient verified evidence was available to confirm transfer restriction controls.',
            whyItMatters: 'Hidden transfer limits or pause flags can restrict holder exits.',
            potentialRisk: 'Unverified transfer controls cannot be ruled out.',
          },
        },
      };
    default:
      return null;
  }
}

const PUBLIC_CHECK_ID_MAP: Record<string, string> = {
  auth_mint_control: 'mint_authority',
  auth_freeze_authority: 'freeze_authority',
  auth_program_metadata_mutability: 'metadata_mutability',
  auth_ownership_control: 'contract_ownership',
  auth_source_verification: 'source_verification',
  auth_proxy_and_hidden_admin: 'proxy_admin_risks',
  liq_usd_depth: 'liquidity_depth',
  liq_lock_burn_ratio: 'lp_lock_burn',
  liq_mcap_ratio: 'liquidity_mcap_ratio',
  liq_primary_pool_and_consistency: 'pool_consistency',
  hold_top10_concentration: 'top_holders',
  hold_creator_deployer: 'creator_holdings',
  launch_insider_networks: 'insider_networks',
  launch_pool_age_maturity: 'pool_age',
  trade_honeypot_execution: 'honeypot_check',
  trade_transfer_restrictions: 'transfer_restrictions',
};

function buildSolanaTradingRiskCard(
  check: EvaluatedCheckResult,
  hasCriticalOverride: boolean
): PublicFindingCard {
  if (hasCriticalOverride) {
    return {
      id: 'solana_trading_risk',
      category: 'trading_risks',
      status: 'FAIL',
      title: 'Trading Execution Risk',
      summary: 'Critical trading risk detected.',
      whatDetected:
        'Critical trading risk was detected by automated token execution analysis.',
      whyItMatters:
        'Critical trading risks can prevent holders from realizing expected value when moving or selling tokens.',
      potentialRisk:
        'Holders face an extreme likelihood of losing most or all token value during transfers or exits.',
    };
  }
  if (check.state === 'FAIL') {
    return {
      id: 'solana_trading_risk',
      category: 'trading_risks',
      status: 'FAIL',
      title: 'Trading Execution Risk',
      summary: 'Significant trading risk detected.',
      whatDetected:
        'Significant trading risk was detected by automated token execution analysis.',
      whyItMatters:
        'Elevated token execution constraints can materially reduce realizable value during normal trading.',
      potentialRisk:
        'Holders may experience substantial unexpected value loss when moving or exiting positions.',
    };
  }
  if (check.state === 'WARN') {
    return {
      id: 'solana_trading_risk',
      category: 'trading_risks',
      status: 'WARN',
      title: 'Trading Execution Risk',
      summary: 'Elevated trading risk detected.',
      whatDetected:
        'Elevated trading risk indicators were detected by automated token execution analysis.',
      whyItMatters:
        'Token-level execution parameters can affect net proceeds or change under privileged control.',
      potentialRisk:
        'Traders may face worse-than-expected execution outcomes or changing trading conditions.',
    };
  }
  if (check.state === 'PASS') {
    return {
      id: 'solana_trading_risk',
      category: 'trading_risks',
      status: 'PASS',
      title: 'Trading Execution Risk',
      summary: 'No elevated trading execution risk detected.',
      whatDetected:
        'Automated token execution checks did not detect elevated trading risk.',
      whyItMatters:
        'Clean execution checks reduce the likelihood of unexpected token-level trading penalties.',
      potentialRisk:
        'Low execution-risk signal based on currently verified checks; always review liquidity and holder data.',
    };
  }
  return {
    id: 'solana_trading_risk',
    category: 'trading_risks',
    status: 'UNAVAILABLE',
    title: 'Trading Execution Risk',
    summary: 'Trading risk could not be fully verified.',
    whatDetected:
      'Trading execution risk could not be fully verified from currently available provider evidence.',
    whyItMatters:
      'Without complete verification, hidden or elevated token-level trading risks cannot be ruled out.',
    potentialRisk:
      'Unverified execution conditions could negatively affect transfers or exits.',
  };
}

function unresolvedPairReasonText(reason: VerifiedPairInfo['failureReason']): string {
  switch (reason) {
    case 'wrong_chain':
      return 'Trading pair network does not match the selected blockchain.';
    case 'token_contract_mismatch':
      return 'Trading pair contract addresses do not match the scanned token.';
    case 'identical_pair_assets':
      return 'Trading pair base and quote assets are identical and cannot represent market liquidity.';
    case 'unknown_quote_asset':
      return 'Quote asset identity could not be verified on this blockchain.';
    case 'ambiguous_multiple_pairs':
      return 'Multiple matching pools lacked verified liquidity valuations for unambiguous primary pair selection.';
    case 'duplicate_pair_conflict':
      return 'Provider records reported conflicting liquidity values for duplicate pool identifiers.';
    case 'missing_liquidity_valuation':
      return 'Primary pool reserve and liquidity valuation were missing or invalid.';
    default:
      return 'Primary trading pair metadata could not be verified.';
  }
}

function buildLiquidityDepthCard(
  check: EvaluatedCheckResult,
  market: DexScreenerMarketSnapshot,
  pairVerification: VerifiedPairInfo
): PublicFindingCard {
  const isPairVerified = pairVerification.status === 'verified';

  if (!isPairVerified) {
    return {
      id: 'liquidity_depth',
      category: 'liquidity',
      status: 'UNAVAILABLE',
      title: 'Pool Liquidity',
      summary: 'Pool liquidity unavailable.',
      whatDetected: `${unresolvedPairReasonText(pairVerification.failureReason)} No definitive pool liquidity finding is issued until pair identity and quote denomination are verified.`,
      whyItMatters:
        'Interpreting pool liquidity requires verifying the exact trading pair, quote asset denomination, and reserve balances.',
      potentialRisk:
        'Unverified or mismatched pair metadata cannot establish pool size or reserve composition.',
    };
  }

  const quoteAsset = pairVerification.denomination ?? market.quoteSymbol ?? 'quote asset';
  const scannedAsset =
    pairVerification.scannedTokenSymbol ?? market.symbol ?? 'token';
  const primaryPair =
    pairVerification.pairLabel ??
    (market.symbol ? `${market.symbol} / ${quoteAsset}` : quoteAsset);

  const scannedReserveLine =
    typeof pairVerification.scannedTokenReserve === 'number' &&
    Number.isFinite(pairVerification.scannedTokenReserve)
      ? `Token reserve: ${formatTokenReserve(pairVerification.scannedTokenReserve)} ${scannedAsset}`
      : null;

  const reserveLine =
    pairVerification.counterpartyReserve !== null
      ? `Paired-asset reserve: ${formatTokenReserve(pairVerification.counterpartyReserve)} ${quoteAsset}`
      : `Paired-asset reserve: Unavailable (${quoteAsset} reserve not reported)`;

  const usdLine =
    pairVerification.usdConversionStatus === 'verified' && pairVerification.usdEquivalent !== null
      ? `Estimated total pool value: ${formatUsd(pairVerification.usdEquivalent)}`
      : 'Estimated total pool value: Unavailable (USD conversion missing)';

  const evidenceLines = [
    `Primary pair: ${primaryPair}`,
    `Quote asset: ${quoteAsset}`,
    ...(scannedReserveLine ? [scannedReserveLine] : []),
    reserveLine,
    usdLine,
  ];

  if (check.state === 'UNAVAILABLE') {
    const hasNativeReserve =
      pairVerification.usdConversionStatus === 'missing_conversion' &&
      pairVerification.counterpartyReserve !== null;
    return {
      id: 'liquidity_depth',
      category: 'liquidity',
      status: 'UNAVAILABLE',
      title: 'Pool Liquidity',
      summary: hasNativeReserve
        ? `Pool liquidity reported in ${quoteAsset} (USD conversion unavailable).`
        : 'Pool liquidity unavailable.',
      whatDetected: [
        ...evidenceLines,
        'Retains verified quote-asset reserves without applying USD thresholds or inferring executable swap depth.',
      ].join('\n'),
      whyItMatters:
        'Quote-asset reserves establish pool composition, while a verified USD equivalent is required before comparing against USD pool-size tiers. Live executable swap depth is not reported without pool curve simulation.',
      potentialRisk:
        'Unconverted reserves prevent standardized USD comparison, and estimated pool value does not establish exact trade impact.',
    };
  }

  const summary =
    check.state === 'PASS'
      ? 'Substantial primary pool liquidity observed.'
      : check.state === 'WARN'
        ? 'Moderate primary pool liquidity.'
        : 'Very low primary pool liquidity.';

  return {
    id: 'liquidity_depth',
    category: 'liquidity',
    status: check.state,
    title: 'Pool Liquidity',
    summary,
    whatDetected: [
      ...evidenceLines,
      'Based on provider-reported total pool reserves; estimated pool value does not establish executable swap depth or guaranteed slippage.',
    ].join('\n'),
    whyItMatters:
      check.state === 'PASS'
        ? 'Larger verified pool reserves reflect greater total capital in the primary pair, though executable depth still depends on pool type and trade size.'
        : check.state === 'WARN'
          ? 'Moderate total pool value limits overall pool capacity across native-asset or stablecoin pairs and does not guarantee executable swap depth.'
          : 'Very small verified pool reserves indicate limited total capital in the primary pair.',
    potentialRisk:
      check.state === 'PASS'
        ? 'Estimated pool value is not a guarantee of fixed execution price, and unlocked liquidity can still be withdrawn.'
        : check.state === 'WARN'
          ? 'Even moderate sells can represent a large fraction of limited pool reserves.'
          : 'Thin pool capital leaves market price highly sensitive to exits and incomplete fills.',
  };
}

function buildFindingCard(
  check: EvaluatedCheckResult,
  isEvm: boolean,
  hasCriticalSolanaTradingRisk: boolean,
  market: DexScreenerMarketSnapshot,
  pairVerification: VerifiedPairInfo
): PublicFindingCard | null {
  if (!isEvm && check.checkId === 'trade_tax_anomaly') {
    return buildSolanaTradingRiskCard(check, hasCriticalSolanaTradingRisk);
  }
  if (check.checkId === 'liq_usd_depth') {
    return buildLiquidityDepthCard(check, market, pairVerification);
  }
  const tpl = getCheckCopy(check.checkId, isEvm);
  if (!tpl) return null;
  const copy = tpl.byStatus[check.state];
  const publicId =
    check.checkId === 'trade_tax_anomaly'
      ? 'evm_trading_tax'
      : PUBLIC_CHECK_ID_MAP[check.checkId] ?? check.checkId;
  return {
    id: publicId,
    category: tpl.category,
    status: check.state,
    title: tpl.title,
    summary: copy.summary,
    whatDetected: copy.whatDetected,
    whyItMatters: copy.whyItMatters,
    potentialRisk: copy.potentialRisk,
  };
}

function boolIndicator(
  id: string,
  label: string,
  value: boolean | null | undefined,
  opts: { trueText: string; falseText: string; trueStatus: PublicCheckStatus; falseStatus: PublicCheckStatus }
): PublicIndicatorRow {
  if (value === true) {
    return { id, label, value: opts.trueText, status: opts.trueStatus };
  }
  if (value === false) {
    return { id, label, value: opts.falseText, status: opts.falseStatus };
  }
  return { id, label, value: 'Unavailable', status: 'UNAVAILABLE' };
}

function formatOwnershipLabel(state: SecurityAnalysisReport['ownershipState']): {
  value: string;
  status: PublicCheckStatus;
} {
  switch (state) {
    case 'verified_renounced_ownership':
      return { value: 'Renounced', status: 'PASS' };
    case 'verified_active_ownership':
      return { value: 'Active Owner', status: 'WARN' };
    case 'remaining_privileged_roles':
      return { value: 'Privileged Roles Active', status: 'WARN' };
    default:
      return { value: 'Unavailable', status: 'UNAVAILABLE' };
  }
}

function buildSummaryText(
  classification: SecurityAnalysisReport['classification'],
  completeness: 'complete' | 'partial',
  counts: { pass: number; warn: number; fail: number; unavailable: number }
): string {
  const unavailableClause =
    counts.unavailable > 0
      ? ` (${counts.unavailable} check${counts.unavailable === 1 ? '' : 's'} unavailable)`
      : '';
  if (classification === 'CRITICAL') {
    return 'Critical verified risk signals were detected. Exercise extreme caution and review the critical alerts below before interacting with this token.';
  }
  if (classification === 'UNVERIFIED') {
    return completeness === 'partial'
      ? 'This token could not be fully verified because security provider data was incomplete or unavailable. No numeric score has been assigned.'
      : 'Available on-chain evidence was insufficient to assign a reliable security score. Review the unavailable areas listed below.';
  }
  if (classification === 'HIGH') {
    return `Elevated risk profile with ${counts.fail} failed and ${counts.warn} warning check${counts.warn === 1 ? '' : 's'}${unavailableClause}. Review each detected issue carefully.`;
  }
  if (classification === 'MEDIUM') {
    return `Moderate risk profile with ${counts.warn} warning and ${counts.fail} failed check${counts.fail === 1 ? '' : 's'}${unavailableClause}. Several areas merit closer review before acting.`;
  }
  return `No critical or high-severity issues were detected across ${counts.pass} passing check${counts.pass === 1 ? '' : 's'}${unavailableClause}. Always verify liquidity and holder details independently.`;
}

function categoryLabel(category: PublicFindingCategory): string {
  switch (category) {
    case 'contract_security':
      return 'Contract Security';
    case 'liquidity':
      return 'DEX & Liquidity';
    case 'holders':
      return 'Holder Analysis';
    case 'trading_risks':
      return 'Trading Risks';
  }
}

const CURVE_MARKET_TYPES = new Set(['pump_fun', 'moonshot', 'boop']);
const MIGRATED_MARKET_TYPES = new Set(['pump_fun_amm']);

function deriveBondingCurveStatus(params: {
  chain: ScannerChain;
  dexName: string | null;
  solObs: SolanaRugCheckObservations | null;
}): PublicBondingCurveStatus {
  // Authoritative launchpad/migration evidence is required; never infer from a DEX slug alone.
  if (params.chain !== 'SOLANA' || !params.solObs) {
    return {
      status: 'unavailable',
      label: 'UNAVAILABLE',
      launchpad: null,
      detail: null,
    };
  }

  const launchpadName = params.solObs.launchpadName ?? null;
  const launchpadPlatform = params.solObs.launchpadPlatform?.trim().toLowerCase() ?? '';
  const marketTypes = params.solObs.marketTypes.map((m) => m.trim().toLowerCase());
  const hasAuthoritativeCurveLaunchpad =
    CURVE_MARKET_TYPES.has(launchpadPlatform) ||
    (launchpadName !== null && /pump\.?fun|moonshot|boop/i.test(launchpadName));

  if (
    hasAuthoritativeCurveLaunchpad &&
    (marketTypes.some((m) => MIGRATED_MARKET_TYPES.has(m)) ||
      marketTypes.some((m) => !CURVE_MARKET_TYPES.has(m)))
  ) {
    return {
      status: 'migrated',
      label: 'Bonded / Migrated',
      launchpad: launchpadName ?? 'Pump.Fun',
      detail: params.dexName ? `Migrated to ${params.dexName}` : 'Migrated to DEX pool',
    };
  }

  if (
    hasAuthoritativeCurveLaunchpad &&
    marketTypes.length > 0 &&
    marketTypes.every((m) => CURVE_MARKET_TYPES.has(m))
  ) {
    return {
      status: 'bonding_curve',
      label: 'On Bonding Curve',
      launchpad: launchpadName ?? 'Pump.Fun',
      detail: 'Active curve before DEX migration',
    };
  }

  return {
    status: 'unavailable',
    label: 'UNAVAILABLE',
    launchpad: null,
    detail: null,
  };
}

export function buildTradeDecision(params: {
  classification: SecurityAnalysisReport['classification'];
  confidence: ScanConfidence;
  completeness: 'complete' | 'partial';
  score: number | null;
  coverageRatio: number;
  liquidityDiscrepancyState: SecurityAnalysisReport['liquidityDiscrepancyState'];
  liquidityUsd: number | null;
  pairVerification?: VerifiedPairInfo;
  marketCapUsd: number | null;
  lpLockedPct: number | null;
  top10ConcentrationPct: number | null;
  counts: { pass: number; warn: number; fail: number; unavailable: number };
  criticalAlerts: PublicCriticalAlert[];
  keyFindings: PublicFindingCard[];
  unavailableAreas: PublicUnavailableArea[];
  providerNotice: string | null;
}): PublicTradeDecision {
  const {
    classification,
    confidence,
    completeness,
    score,
    coverageRatio,
    liquidityDiscrepancyState,
    liquidityUsd,
    marketCapUsd,
    lpLockedPct,
    top10ConcentrationPct,
    counts,
    criticalAlerts,
    keyFindings,
    unavailableAreas,
    providerNotice,
  } = params;

  const verifiedCount = counts.pass + counts.warn + counts.fail;
  const totalCount = verifiedCount + counts.unavailable;

  let verdict: TradeDecisionVerdict;
  let explanation: string;
  let primaryReason: string;
  let riskSummary: string;
  const signals: PublicDecisionSignal[] = [];

  // 1. Critical or HIGH risk always resolves to AVOID THIS TOKEN.
  if (criticalAlerts.length > 0 || classification === 'CRITICAL' || classification === 'HIGH') {
    verdict = 'AVOID THIS TOKEN';
    explanation =
      criticalAlerts.length > 0 || classification === 'CRITICAL'
        ? 'Severe risk signals flagged — do not trade this token.'
        : 'High-impact security or liquidity risks flagged — avoid trading.';

    const topAlert = criticalAlerts[0];
    const topFail = keyFindings.find((f) => f.status === 'FAIL');
    const topWarn = keyFindings.find((f) => f.status === 'WARN');

    primaryReason = topAlert
      ? `${topAlert.title}: ${topAlert.whatDetected}`
      : topFail
        ? `${topFail.title}: ${topFail.summary}`
        : topWarn
          ? `${topWarn.title}: ${topWarn.summary}`
          : 'Risk score fell below acceptable safety thresholds.';

    riskSummary =
      criticalAlerts.length > 0
        ? `${criticalAlerts.length} critical alert${criticalAlerts.length === 1 ? '' : 's'} · ${counts.fail} failed · ${counts.warn} warnings`
        : `${counts.fail} failed · ${counts.warn} warnings across ${verifiedCount} checks`;

    if (topAlert) {
      signals.push({ tone: 'RISK', label: `${topAlert.title} — ${topAlert.whatDetected}` });
    }
    for (const f of keyFindings) {
      if (signals.length >= 3) break;
      signals.push({
        tone: f.status === 'FAIL' ? 'RISK' : 'WARNING',
        label: `${f.title} — ${f.summary}`,
      });
    }
    if (signals.length === 0) {
      signals.push({ tone: 'RISK', label: primaryReason });
    }
    if (counts.pass > 0 && signals.length < 4) {
      signals.push({ tone: 'PASS', label: `${counts.pass} other checks passed` });
    }
  } else if (
    classification === 'UNVERIFIED' ||
    score === null ||
    completeness !== 'complete' ||
    confidence === 'LOW' ||
    liquidityDiscrepancyState === 'confirmed_contradiction' ||
    liquidityDiscrepancyState === 'stale_provider_data' ||
    liquidityUsd === null ||
    liquidityUsd <= 0 ||
    marketCapUsd === null ||
    marketCapUsd <= 0
  ) {
    // 2. Incomplete, missing, or contradictory evidence must resolve to INSUFFICIENT DATA.
    verdict = 'INSUFFICIENT DATA';
    explanation = 'Not enough verified evidence to support a reliable trade call.';

    if (providerNotice) {
      primaryReason = providerNotice;
    } else if (liquidityDiscrepancyState === 'confirmed_contradiction') {
      primaryReason = 'Market and security sources reported conflicting liquidity data.';
    } else if (liquidityUsd === null) {
      primaryReason =
        params.pairVerification?.status === 'verified' &&
        params.pairVerification.usdConversionStatus === 'missing_conversion' &&
        params.pairVerification.denomination
          ? `Primary pool liquidity is reported in ${params.pairVerification.denomination}, but USD conversion is unavailable.`
          : 'Active pool liquidity data is unavailable.';
    } else if (liquidityUsd <= 0) {
      primaryReason = 'Primary trading pool reports zero active liquidity.';
    } else if (marketCapUsd === null || marketCapUsd <= 0) {
      primaryReason = 'Verified market cap data is unavailable.';
    } else if (unavailableAreas.length > 0) {
      primaryReason = `${unavailableAreas[0].title}: ${unavailableAreas[0].reason}`;
    } else {
      primaryReason = 'Security check coverage was too low to verify safety.';
    }

    riskSummary = `${counts.unavailable} of ${totalCount} checks unverified · ${counts.fail} failed · ${counts.warn} warnings`;

    const conciseProviderIssue =
      providerNotice && providerNotice.includes('512 KB')
        ? 'Security report exceeded 512 KB limit — contract checks unverified'
        : providerNotice
          ? providerNotice
          : liquidityDiscrepancyState === 'confirmed_contradiction'
            ? 'Market and security sources reported conflicting liquidity data'
            : null;

    if (conciseProviderIssue) {
      signals.push({ tone: 'WARNING', label: conciseProviderIssue });
    }

    for (const f of keyFindings) {
      if (signals.length >= 2) break;
      signals.push({
        tone: f.status === 'FAIL' ? 'RISK' : 'WARNING',
        label: `${f.title} — ${f.summary}`,
      });
    }

    if (signals.length === 0) {
      signals.push({ tone: 'WARNING', label: primaryReason });
    }

    if (counts.fail > 0 && !keyFindings.some((f) => f.status === 'FAIL')) {
      signals.push({
        tone: 'RISK',
        label: `${counts.fail} failed check${counts.fail === 1 ? '' : 's'} detected`,
      });
    }
    if (counts.pass > 0 && signals.length < 4) {
      signals.push({ tone: 'PASS', label: `${counts.pass} verified checks passed` });
    }
    if (counts.unavailable > 0 && signals.length < 4) {
      signals.push({
        tone: 'INFO',
        label: `${counts.unavailable} check${counts.unavailable === 1 ? '' : 's'} unverified (missing checks do not imply safety)`,
      });
    }
  } else if (
    classification === 'LOW RISK' &&
    confidence === 'HIGH' &&
    counts.fail === 0 &&
    coverageRatio >= 0.85 &&
    lpLockedPct !== null &&
    top10ConcentrationPct !== null
  ) {
    // 3. TRADEABLE requires LOW RISK + complete HIGH-confidence evidence + zero fails + key metrics present.
    verdict = 'TRADEABLE';
    explanation = 'Core contract, liquidity, and holder checks passed without high-severity flags.';
    primaryReason = `Contract authority, trading controls, and primary liquidity passed (${counts.pass} checks).`;
    riskSummary = `${counts.pass} passed · ${counts.warn} warnings · 0 failed`;

    signals.push({
      tone: 'PASS',
      label: `Contract authority and trading checks passed (${counts.pass} passed)`,
    });
    signals.push({ tone: 'PASS', label: 'Primary pool liquidity and holder sample verified' });
    const topWarn = keyFindings.find((f) => f.status === 'WARN');
    if (topWarn) {
      signals.push({ tone: 'WARNING', label: `${topWarn.title} — ${topWarn.summary}` });
    } else {
      signals.push({ tone: 'INFO', label: 'Monitor live liquidity and slippage before trading' });
    }
  } else {
    // 4. MEDIUM risk or LOW RISK missing non-critical metric coverage -> PROCEED WITH CAUTION.
    verdict = 'PROCEED WITH CAUTION';
    explanation =
      counts.warn > 0 || counts.fail > 0
        ? 'Mixed risk warnings detected — verify flagged items and size cautiously.'
        : 'Verification is incomplete in some areas — review unavailable checks and size cautiously.';

    const topFail = keyFindings.find((f) => f.status === 'FAIL');
    const topWarn = keyFindings.find((f) => f.status === 'WARN');
    const firstUnavailable = unavailableAreas[0];

    primaryReason = topFail
      ? `${topFail.title}: ${topFail.summary}`
      : topWarn
        ? `${topWarn.title}: ${topWarn.summary}`
        : firstUnavailable
          ? `${firstUnavailable.title}: ${firstUnavailable.reason}`
          : 'Mixed verification signals require manual review before trading.';

    riskSummary = `${counts.pass} passed · ${counts.warn} warnings · ${counts.fail} failed`;

    for (const f of keyFindings) {
      if (signals.length >= 2) break;
      signals.push({
        tone: f.status === 'FAIL' ? 'RISK' : 'WARNING',
        label: `${f.title} — ${f.summary}`,
      });
    }
    if (signals.length === 0 && firstUnavailable) {
      signals.push({
        tone: 'WARNING',
        label: `${firstUnavailable.title} — could not be fully verified`,
      });
    }
    if (counts.pass > 0) {
      signals.push({ tone: 'PASS', label: `${counts.pass} other checks passed` });
    }
    if (counts.unavailable > 0 && signals.length < 4) {
      signals.push({
        tone: 'INFO',
        label: `${counts.unavailable} check${counts.unavailable === 1 ? '' : 's'} unavailable`,
      });
    }
  }

  return {
    verdict,
    explanation,
    primaryReason,
    riskSummary,
    signals: signals.slice(0, 4),
    confidence,
    completeness,
  };
}

/**
 * Projects internal scanner observations and Stage 3 SecurityAnalysisReport into a safe,
 * strictly allowlisted public research report.
 *
 * Invariants:
 * - Zero transfer-fee percentages, Token-2022 configs, Solana epochs, or fee authorities exposed.
 * - Zero raw provider payloads, RugCheck scores, internal check weights, or policy-gate IDs exposed.
 * - Missing/null values remain null (never coerced to 0% or PASS).
 * - UNVERIFIED results always expose score: null.
 */
export function buildPublicScanReport(
  params: BuildPublicScanReportParams
): PublicScanReportOkResponse {
  const spec = SCANNER_CHAIN_SPECS[params.chain];
  const isEvm = spec.ecosystem === 'evm';
  const { market, analysis } = params;

  const solObs =
    !isEvm && params.securityOutcome.provider === 'rugcheck' && params.securityOutcome.outcome.status === 'ok'
      ? params.securityOutcome.outcome.data
      : null;
  const evmObs =
    isEvm && params.securityOutcome.provider === 'goplus' && params.securityOutcome.outcome.status === 'ok'
      ? params.securityOutcome.outcome.data
      : null;

  const pairVerification = verifyMarketSnapshotPair(market, params.chain);
  const isPairVerified = pairVerification.status === 'verified';
  const hasVerifiedUsdLiquidity =
    isPairVerified && pairVerification.usdConversionStatus === 'verified';

  const hasCriticalSolanaTradingRisk =
    !isEvm && analysis.criticalOverrides.some((ov) => ov.code === 'CRIT_PUNITIVE_TAX');

  const allCards: PublicFindingCard[] = [];
  for (const check of analysis.checks) {
    const card = buildFindingCard(
      check,
      isEvm,
      hasCriticalSolanaTradingRisk,
      market,
      pairVerification
    );
    if (card) allCards.push(card);
  }

  const checkById = new Map(analysis.checks.map((c) => [c.checkId, c]));

  const counts = { pass: 0, warn: 0, fail: 0, unavailable: 0 };
  for (const c of allCards) {
    if (c.status === 'PASS') counts.pass += 1;
    else if (c.status === 'WARN') counts.warn += 1;
    else if (c.status === 'FAIL') counts.fail += 1;
    else counts.unavailable += 1;
  }

  const isFallbackSolana =
    params.securityOutcome.provider === 'rugcheck' &&
    params.securityOutcome.outcome.status === 'ok' &&
    params.securityOutcome.outcome.data.reportSource === 'goplus_solana_fallback';

  const completeness: 'complete' | 'partial' =
    params.securityOutcome.outcome.status === 'ok' && !isFallbackSolana ? 'complete' : 'partial';

  const score = analysis.classification === 'UNVERIFIED' ? null : analysis.finalScore;

  const criticalAlerts = analysis.criticalOverrides.map((ov) =>
    buildCriticalAlert(params.chain, ov)
  );

  const keyFindings = allCards
    .filter((c) => c.status === 'FAIL' || c.status === 'WARN')
    .sort((a, b) => (a.status === 'FAIL' ? -1 : 1) - (b.status === 'FAIL' ? -1 : 1));

  const unavailableAreas: PublicUnavailableArea[] = allCards
    .filter((c) => c.status === 'UNAVAILABLE')
    .map((c) => ({
      title: c.title,
      category: categoryLabel(c.category),
      reason: c.whatDetected,
    }));

  // Holders
  const activeHolderSummary = solObs?.holderSummary ?? evmObs?.holderSummary ?? null;
  const largestHolderPct =
    activeHolderSummary && activeHolderSummary.retainedHolders.length > 0
      ? roundPct(Math.max(...activeHolderSummary.retainedHolders.map((h) => h.percentage)))
      : null;

  let creatorConcentrationPct: number | null = null;
  let creatorState: PublicScanReportOkResponse['holders']['creatorState'] = 'unavailable';
  let creatorAttribution: PublicScanReportOkResponse['holders']['creatorAttribution'] =
    'unavailable';
  let creatorUpperBoundPct: number | null = null;

  if (!isEvm && solObs) {
    if (solObs.creatorState === 'verified_known' && solObs.creatorHoldingPct !== null) {
      creatorConcentrationPct = roundPct(solObs.creatorHoldingPct);
      creatorState = 'verified_known';
      creatorAttribution = 'creator_wallet_only';
    } else if (solObs.creatorState === 'creator_below_top_k') {
      creatorState = 'below_top_holders';
      creatorAttribution = 'below_top_holders_estimate';
      creatorUpperBoundPct = roundPct(solObs.creatorUpperBoundPct);
    }
  } else if (isEvm && evmObs) {
    const creatorAddr = evmObs.creatorAddress?.trim().toLowerCase() ?? null;
    const ownerAddr = evmObs.ownerAddress?.trim().toLowerCase() ?? null;
    const attributedCreatorPct =
      creatorAddr &&
      !EVM_BURN_ADDRESSES.has(creatorAddr) &&
      typeof evmObs.creatorPercent === 'number' &&
      Number.isFinite(evmObs.creatorPercent)
        ? evmObs.creatorPercent
        : null;
    const attributedOwnerPct =
      ownerAddr &&
      !EVM_BURN_ADDRESSES.has(ownerAddr) &&
      typeof evmObs.ownerPercent === 'number' &&
      Number.isFinite(evmObs.ownerPercent)
        ? evmObs.ownerPercent
        : null;

    if (attributedCreatorPct !== null && attributedOwnerPct !== null && creatorAddr !== ownerAddr) {
      creatorConcentrationPct = roundPct(Math.max(attributedCreatorPct, attributedOwnerPct));
      creatorState = 'verified_known';
      creatorAttribution = 'creator_or_owner_partial';
    } else if (attributedCreatorPct !== null) {
      creatorConcentrationPct = roundPct(attributedCreatorPct);
      creatorState = 'verified_known';
      creatorAttribution = 'creator_wallet_only';
    } else if (attributedOwnerPct !== null) {
      creatorConcentrationPct = roundPct(attributedOwnerPct);
      creatorState = 'verified_known';
      creatorAttribution = 'creator_or_owner_partial';
    }
  }

  let sampleStatus: PublicScanReportOkResponse['holders']['sampleStatus'] = 'unavailable';
  if (activeHolderSummary) {
    if (activeHolderSummary.sampleState === 'complete') {
      sampleStatus = activeHolderSummary.fewerThanEightRetained ? 'partial_sample' : 'complete';
    } else if (activeHolderSummary.sampleState === 'provider_truncated') {
      sampleStatus = 'partial_sample';
    }
  }

  // Liquidity — pairVerification already resolved above for Pair-First gating

  const effectiveLiquidityUsd = hasVerifiedUsdLiquidity ? market.liquidityUsd : null;
  const liquidityToMcapRatioPct =
    effectiveLiquidityUsd !== null &&
    market.marketCapUsd !== null &&
    effectiveLiquidityUsd >= 0 &&
    market.marketCapUsd > 0
      ? roundPct((effectiveLiquidityUsd / market.marketCapUsd) * 100)
      : null;

  const lpLockedPct = isPairVerified
    ? roundPct(solObs?.lpLockedPct ?? evmObs?.lpLockedPct ?? null)
    : null;
  const primaryPoolSharePct =
    isPairVerified &&
    typeof params.primaryPoolSharePct === 'number' &&
    Number.isFinite(params.primaryPoolSharePct)
      ? roundPct(Math.min(1, Math.max(0, params.primaryPoolSharePct)) * 100)
      : null;

  let dexPaidStatus: PublicLiquidityIntelligence['dexPaidStatus'];
  if (params.paidStatus.status === 'ok') {
    const approvedCount =
      typeof params.paidStatus.data.approvedCount === 'number' &&
      Number.isFinite(params.paidStatus.data.approvedCount)
        ? params.paidStatus.data.approvedCount
        : params.paidStatus.data.orders.filter(
            (o) => o.status.trim().toLowerCase() === 'approved'
          ).length;

    if (params.paidStatus.data.hasApprovedOrder === true) {
      dexPaidStatus = {
        status: 'paid',
        approvedOrderCount: approvedCount,
        disclaimer: DEX_PAID_DISCLAIMER,
      };
    } else if (params.paidStatus.data.hasApprovedOrder === false) {
      dexPaidStatus = {
        status: 'not_detected',
        approvedOrderCount: 0,
        disclaimer: DEX_PAID_DISCLAIMER,
      };
    } else {
      dexPaidStatus = {
        status: 'unavailable',
        approvedOrderCount: null,
        disclaimer: DEX_PAID_DISCLAIMER,
      };
    }
  } else {
    dexPaidStatus = {
      status: 'unavailable',
      approvedOrderCount: null,
      disclaimer: DEX_PAID_DISCLAIMER,
    };
  }

  // Contract security indicators (strictly normalized, zero raw payloads or transfer-fee fields)
  const contractIndicators: PublicIndicatorRow[] = !isEvm
    ? [
        boolIndicator('mint_authority', 'Mint Authority', solObs?.mintAuthorityPresent, {
          trueText: 'Active',
          falseText: 'Revoked',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('freeze_authority', 'Freeze Authority', solObs?.freezeAuthorityPresent, {
          trueText: 'Active',
          falseText: 'Revoked',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        {
          id: 'metadata_program',
          label: 'Metadata & Program Mutability',
          value: (() => {
            const c = checkById.get('auth_program_metadata_mutability');
            if (!c || c.state === 'UNAVAILABLE') return 'Unavailable';
            if (c.state === 'PASS') return 'No Flags';
            if (c.state === 'WARN') return 'Warning';
            return 'Flagged';
          })(),
          status: checkById.get('auth_program_metadata_mutability')?.state ?? 'UNAVAILABLE',
        },
      ]
    : [
        boolIndicator('open_source', 'Source Code Verified', evmObs?.isOpenSource, {
          trueText: 'Verified',
          falseText: 'Unverified',
          trueStatus: 'PASS',
          falseStatus: 'FAIL',
        }),
        {
          id: 'ownership_state',
          label: 'Contract Ownership',
          ...formatOwnershipLabel(analysis.ownershipState),
        },
        boolIndicator('is_mintable', 'Mintable Supply', evmObs?.isMintable, {
          trueText: 'Mintable',
          falseText: 'Not Mintable',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('is_proxy', 'Upgradeable Proxy', evmObs?.isProxy, {
          trueText: 'Proxy Detected',
          falseText: 'No Proxy',
          trueStatus: 'WARN',
          falseStatus: 'PASS',
        }),
        boolIndicator('hidden_owner', 'Hidden Owner', evmObs?.hiddenOwner, {
          trueText: 'Detected',
          falseText: 'None Detected',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('reclaim_ownership', 'Can Reclaim Ownership', evmObs?.canTakeBackOwnership, {
          trueText: 'Yes',
          falseText: 'No',
          trueStatus: 'WARN',
          falseStatus: 'PASS',
        }),
        boolIndicator('owner_change_balance', 'Owner Can Edit Balances', evmObs?.ownerChangeBalance, {
          trueText: 'Yes',
          falseText: 'No',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('selfdestruct', 'Self-Destruct Logic', evmObs?.selfdestruct, {
          trueText: 'Detected',
          falseText: 'None Detected',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
      ];

  // Trading risk indicators (reflect internal Solana execution risk severity without exposing fee details)
  const tradingIndicators: PublicIndicatorRow[] = !isEvm
    ? [
        {
          id: 'trading_execution_risk',
          label: 'Trading Execution Risk',
          value: (() => {
            if (hasCriticalSolanaTradingRisk) return 'Critical Risk';
            const c = checkById.get('trade_tax_anomaly');
            if (!c || c.state === 'UNAVAILABLE') return 'Unavailable';
            if (c.state === 'FAIL') return 'High Risk';
            if (c.state === 'WARN') return 'Elevated Risk';
            return 'No Risk Flagged';
          })(),
          status: hasCriticalSolanaTradingRisk
            ? 'FAIL'
            : checkById.get('trade_tax_anomaly')?.state ?? 'UNAVAILABLE',
        },
        {
          id: 'transfer_restrictions',
          label: 'Transfer Restrictions',
          value: (() => {
            const c = checkById.get('trade_transfer_restrictions');
            if (!c || c.state === 'UNAVAILABLE') return 'Unavailable';
            if (c.state === 'PASS') return 'None Detected';
            if (c.state === 'WARN') return 'Warning';
            return 'Flagged';
          })(),
          status: checkById.get('trade_transfer_restrictions')?.state ?? 'UNAVAILABLE',
        },
      ]
    : [
        boolIndicator('honeypot', 'Honeypot Status', evmObs?.isHoneypot, {
          trueText: 'Detected',
          falseText: 'Not Detected',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('cannot_sell_all', 'Sell Full Balance', evmObs?.cannotSellAll, {
          trueText: 'Restricted',
          falseText: 'Allowed',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('cannot_buy', 'Buy Restrictions', evmObs?.cannotBuy, {
          trueText: 'Restricted',
          falseText: 'None Detected',
          trueStatus: 'WARN',
          falseStatus: 'PASS',
        }),
        boolIndicator('transfer_pausable', 'Trading Pausable', evmObs?.transferPausable, {
          trueText: 'Pausable',
          falseText: 'Not Pausable',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('slippage_modifiable', 'Modifiable Tax / Slippage', evmObs?.slippageModifiable, {
          trueText: 'Modifiable',
          falseText: 'Fixed',
          trueStatus: 'FAIL',
          falseStatus: 'PASS',
        }),
        boolIndicator('blacklist', 'Blacklist Function', evmObs?.isBlacklisted, {
          trueText: 'Present',
          falseText: 'None Detected',
          trueStatus: 'WARN',
          falseStatus: 'PASS',
        }),
        boolIndicator('whitelist', 'Whitelist Function', evmObs?.isWhitelisted, {
          trueText: 'Present',
          falseText: 'None Detected',
          trueStatus: 'WARN',
          falseStatus: 'PASS',
        }),
        boolIndicator('trading_cooldown', 'Trading Cooldown', evmObs?.tradingCooldown, {
          trueText: 'Present',
          falseText: 'None Detected',
          trueStatus: 'WARN',
          falseStatus: 'PASS',
        }),
      ];

  const dexName = formatDexName(market.dexId);
  const providerNotice = buildProviderNotice(params.securityOutcome);
  const bondingCurve = deriveBondingCurveStatus({
    chain: params.chain,
    dexName,
    solObs,
  });
  const top10ConcentrationPct = roundPct(solObs?.topHoldersPct ?? evmObs?.topHoldersPct ?? null);
  const decision = buildTradeDecision({
    classification: analysis.classification,
    confidence: analysis.confidence,
    completeness,
    score,
    coverageRatio: analysis.coverage.ratio,
    liquidityDiscrepancyState: analysis.liquidityDiscrepancyState,
    liquidityUsd: effectiveLiquidityUsd,
    pairVerification,
    marketCapUsd: market.marketCapUsd,
    lpLockedPct,
    top10ConcentrationPct,
    counts,
    criticalAlerts,
    keyFindings,
    unavailableAreas,
    providerNotice,
  });
  const safePairUrl = sanitizeHttpsUrl(market.pairUrl);
  const safeImageUrl = sanitizeHttpsUrl(market.imageUrl);
  const safeWebsites = market.websites
    .map((w) => sanitizeHttpsUrl(w))
    .filter((w): w is string => w !== null)
    .slice(0, 3);
  const safeSocials = market.socials
    .map((s) => {
      const url = sanitizeHttpsUrl(s.url);
      if (!url) return null;
      return { type: s.type.trim().slice(0, 32), url };
    })
    .filter((s): s is { type: string; url: string } => s !== null)
    .slice(0, 5);

  return {
    ok: true,
    status: 'ok',
    chain: params.chain,
    chainLabel: spec.label,
    ecosystem: spec.ecosystem,
    canonicalAddress: params.canonicalAddress,
    resolvedFrom: params.resolvedFrom,
    cache: {
      hit: params.cacheHit,
      ttlSeconds: params.cacheTtlSeconds,
    },
    scannedAt: params.scannedAt,
    overview: {
      name: market.name ?? evmObs?.tokenName ?? null,
      symbol: market.symbol ?? evmObs?.tokenSymbol ?? null,
      contractAddress: params.canonicalAddress,
      chain: params.chain,
      chainLabel: spec.label,
      ecosystem: spec.ecosystem,
      pairCreatedAt: market.pairCreatedAt,
      pairAgeSeconds: market.pairAgeSeconds,
      priceUsd: market.priceUsd,
      marketCapUsd: market.marketCapUsd,
      fdvUsd: market.fdvUsd,
      liquidityUsd: effectiveLiquidityUsd,
      volume24hUsd: market.volume24hUsd,
      priceChange24hPct: market.priceChange24hPct,
      primaryPairAddress: market.pairAddress,
      primaryPairUrl: safePairUrl,
      quoteSymbol: pairVerification.denomination ?? market.quoteSymbol,
      dexName,
      imageUrl: safeImageUrl,
      websites: safeWebsites,
      socials: safeSocials,
    },
    decision,
    assessment: {
      classification: analysis.classification,
      classificationStatus: analysis.classificationStatus,
      score,
      confidence: analysis.confidence,
      completeness,
      summaryText: buildSummaryText(analysis.classification, completeness, counts),
      lowRiskNotice: analysis.classification === 'LOW RISK' ? LOW_RISK_NOTICE : null,
      providerNotice,
      counts,
      criticalAlerts,
      keyFindings,
      unavailableAreas,
      disclaimer: SCANNER_RESEARCH_DISCLAIMER,
    },
    rugCheck: buildPublicRugCheckAssessment(params.securityOutcome),
    holders: {
      totalHolders: solObs?.totalHolders ?? evmObs?.holderCount ?? null,
      top10ConcentrationPct,
      largestHolderPct,
      creatorConcentrationPct,
      creatorState,
      creatorAttribution,
      creatorUpperBoundPct,
      sampleStatus,
      excludedSystemHoldersCount: activeHolderSummary?.excludedCount ?? null,
      insiderNetworksDetected: !isEvm ? (solObs?.insiderNetworksDetected ?? null) : null,
      bundlerHolderCount: !isEvm ? (solObs?.bundlerHolderCount ?? null) : null,
      bundlerHoldingPct: !isEvm ? roundPct(solObs?.bundlerHoldingPct ?? null) : null,
      checks: allCards.filter((c) => c.category === 'holders'),
    },
    liquidity: {
      dexName,
      primaryPairAddress: market.pairAddress,
      primaryPairUrl: safePairUrl,
      quoteSymbol: pairVerification.denomination ?? market.quoteSymbol,
      pairLabel: pairVerification.pairLabel,
      quoteDenomination: pairVerification.denomination,
      denominationKind: pairVerification.denominationKind,
      pairStatus: pairVerification.status,
      pairFailureReason: pairVerification.failureReason,
      scannedTokenReserve: pairVerification.scannedTokenReserve ?? null,
      rawQuoteReserve: pairVerification.counterpartyReserve,
      usdValuationSource: pairVerification.usdValuationSource ?? null,
      usdConversionStatus: pairVerification.usdConversionStatus,
      liquidityReportedIn: pairVerification.liquidityReportedIn,
      liquidityUsd: effectiveLiquidityUsd,
      marketCapUsd: market.marketCapUsd,
      liquidityToMcapRatioPct,
      lpLockedPct,
      lpScope: mapLpScope(analysis.lpScopeState),
      poolConsistency: mapPoolConsistency(analysis.liquidityDiscrepancyState),
      sameChainPoolCount: params.sameChainPoolCount,
      primaryPoolSharePct,
      dexPaidStatus,
      bondingCurve,
      checks: allCards.filter((c) => c.category === 'liquidity'),
    },
    contractSecurity: {
      ecosystem: spec.ecosystem,
      indicators: contractIndicators,
      checks: allCards.filter((c) => c.category === 'contract_security'),
    },
    tradingRisks: {
      ecosystem: spec.ecosystem,
      indicators: tradingIndicators,
      checks: allCards.filter((c) => c.category === 'trading_risks'),
    },
  };
}
