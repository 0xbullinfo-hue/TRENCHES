import { ADMIN_WALLET, isAdminWallet, TOKEN_DECIMALS, TOKEN_SYMBOL } from '@/lib/config';
import type { EntitlementResult, StakeEntitlementStatus } from '@/lib/telegram-types';

export type { StakeEntitlementStatus };
import { loadDb, StakeRow } from '@/server/db';
import {
  GenesisRpcError,
  readGenesisRawBalanceCached,
  type GenesisRpcErrorCode,
} from '@/server/genesis';
import { getGenesisPrice } from '@/server/price';
import {
  getStakePointIntegrationStatus,
  verifyLiveOnChainStakePointPosition,
  type LiveStakePointPositionResult,
} from '@/server/stakepoint';

export type MembershipTier = 'free' | 'member' | 'pro' | 'unknown';
export type UserTier = MembershipTier;

export const MEMBER_USD_THRESHOLD = 25;
export const PRO_STAKE_USD_THRESHOLD = 100;
export const PRO_STAKE_MIN_LOCK_DAYS = 60;

function decimalToFraction(value: number): {
  numerator: bigint;
  denominator: bigint;
} {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('Invalid decimal value');
  }

  const text = value.toString().toLowerCase();
  const [coefficient, exponentText] = text.split('e');

  const exponent = exponentText ? Number(exponentText) : 0;
  const [whole, fraction = ''] = coefficient.split('.');

  const digits = `${whole}${fraction}`;

  let numerator = BigInt(digits);
  const scale = fraction.length - exponent;

  let denominator = BigInt(1);

  if (scale >= 0) {
    denominator = BigInt(10) ** BigInt(scale);
  } else {
    numerator *= BigInt(10) ** BigInt(-scale);
  }

  return { numerator, denominator };
}

function decimalTokensToRawUnits(
  tokens: number,
  decimals: number
): bigint {
  if (!Number.isFinite(tokens) || tokens < 0) {
    throw new Error('Invalid token quantity');
  }

  const { numerator, denominator } = decimalToFraction(tokens);

  return (
    numerator * (BigInt(10) ** BigInt(decimals))
  ) / denominator;
}

export function rawTokenValueMeetsUsdThreshold(
  rawAmount: bigint,
  priceUsd: number,
  thresholdUsd: number,
  tokenDecimals: number
): boolean {
  if (
    rawAmount < BigInt(0) ||
    !Number.isFinite(priceUsd) ||
    priceUsd <= 0 ||
    !Number.isFinite(thresholdUsd) ||
    thresholdUsd < 0
  ) {
    return false;
  }

  const { numerator, denominator } = decimalToFraction(priceUsd);

  const tokenScale = BigInt(10) ** BigInt(tokenDecimals);

  return (
    rawAmount * numerator >=
    BigInt(thresholdUsd) * tokenScale * denominator
  );
}

export interface FeaturePermissions {
  canAccessTerminal: boolean;
  canAccessProSignals: boolean;
  canViewUnmaskedCA: boolean;
  canReceiveTelegramAlerts: boolean;
  canAccessAdmin: boolean;
}

export type EntitlementVerificationStatus = 'VERIFIED' | 'NOT_ELIGIBLE' | 'UNAVAILABLE';
export type EntitlementDiagnosticCode =
  | GenesisRpcErrorCode
  | 'price_oracle_unavailable'
  | 'stakepoint_unavailable';

export interface WalletEntitlement {
  walletAddress: string;
  tier: MembershipTier;
  membershipTier: MembershipTier;
  stakeStatus: StakeEntitlementStatus;
  verificationStatus: EntitlementVerificationStatus;
  diagnosticCode: EntitlementDiagnosticCode | null;
  isAdmin: boolean;
  memberEligibility: {
    eligible: boolean;
    balanceTokens: number;
    balanceRaw: string;
    balanceUsd: number;
    requiredUsd: number;
    thresholdTokens: number;
  };
  proEligibility: {
    eligible: boolean;
    stakedTokens: number;
    stakedRaw: string;
    stakedUsd: number;
    requiredUsd: number;
    activeStakeCount: number;
    stakedAt?: string | null;
    lockupSeconds?: string | null;
    earliestUnlockAt: string | null;
    latestUnlockAt: string | null;
    daysRemaining: number;
    isExpired: boolean;
  };
  price: {
    /** null when the price oracle is unavailable (entitlement is then 'unknown' for non-admin wallets). */
    usd: number | null;
    source: string;
    isFresh: boolean;
    timestamp: string;
  };
  permissions: FeaturePermissions;
  downgradeReason?: string;
  resolvedAt: string;
}

export function getFeaturePermissions(tier: MembershipTier, isAdmin = false): FeaturePermissions {
  if (isAdmin) {
    return {
      canAccessTerminal: true,
      canAccessProSignals: true,
      canViewUnmaskedCA: true,
      canReceiveTelegramAlerts: true,
      canAccessAdmin: true,
    };
  }
  switch (tier) {
    case 'pro':
      return {
        canAccessTerminal: true,
        canAccessProSignals: true,
        canViewUnmaskedCA: true,
        canReceiveTelegramAlerts: true,
        canAccessAdmin: false,
      };
    case 'member':
      return {
        canAccessTerminal: true,
        canAccessProSignals: false,
        canViewUnmaskedCA: true,
        canReceiveTelegramAlerts: true,
        canAccessAdmin: false,
      };
    case 'free':
    case 'unknown':
    default:
      return {
        canAccessTerminal: false,
        canAccessProSignals: false,
        canViewUnmaskedCA: false,
        canReceiveTelegramAlerts: false,
        canAccessAdmin: false,
      };
  }
}

/**
 * Authoritative, centralized entitlement evaluation for any Solana wallet.
 * Validates real on-chain balance, active verified StakePoint stakes, and live oracle pricing.
 * Never trusts client-submitted tier assertions or parameters.
 */
export async function resolveWalletEntitlement(
  walletAddress: string,
  overrides?: {
    mockHoldingTokens?: number;
    mockStakedTokens?: number;
    mockPriceUsd?: number;
    mockLockDays?: number;
    verifyLiveStakePosition?: (params: {
      walletAddress: string;
      recordedStakes: StakeRow[];
    }) => Promise<LiveStakePointPositionResult>;
    env?: NodeJS.ProcessEnv;
    nowMs?: () => number;
  }
): Promise<WalletEntitlement> {
  const resolvedAt = new Date().toISOString();
  const isAdmin = isAdminWallet(walletAddress);
  const currentNowMs = (overrides?.nowMs ?? Date.now)();

  // 1. Fetch live or cached verified price (used for Member holding check only; NEVER revalues locked PRO deposits!)
  const priceResult = overrides?.mockPriceUsd !== undefined
    ? { priceUsd: overrides.mockPriceUsd, source: 'TEST' as const, isFresh: true, timestamp: new Date().toISOString() }
    : await getGenesisPrice();
  const priceUsdOrNull = priceResult.priceUsd;
  const priceUnavailable =
    priceUsdOrNull === null || !Number.isFinite(priceUsdOrNull) || priceUsdOrNull <= 0;
  const priceUsd = priceUnavailable ? 0 : (priceUsdOrNull as number);

  // 2. Compute dynamic member threshold in token units (0 when the price is unavailable)
  const thresholdTokens = priceUsd > 0 ? Math.ceil(MEMBER_USD_THRESHOLD / priceUsd) : 0;

  // 3. Read on-chain access token balance (single authoritative RPC lookup — never double-hammer failing RPC)
  let balanceTokens = 0;
  let balanceRaw = '0';
  let balanceUsd = 0;
  let balanceLookupError = false;
  let balanceRpcCode: GenesisRpcErrorCode | null = null;
  let balanceRpcReason: string | undefined;

  if (overrides?.mockHoldingTokens !== undefined) {
    balanceTokens = overrides.mockHoldingTokens;
    balanceRaw = decimalTokensToRawUnits(
      balanceTokens,
      TOKEN_DECIMALS
    ).toString();
    balanceUsd = Number((balanceTokens * priceUsd).toFixed(6));
  } else {
    try {
      const rawBigInt = await readGenesisRawBalanceCached(walletAddress, {
        env: overrides?.env,
      });
      balanceRaw = rawBigInt.toString();
      balanceTokens = Number(rawBigInt) / Math.pow(10, TOKEN_DECIMALS);
      balanceUsd = Number((balanceTokens * priceUsd).toFixed(6));
    } catch (err) {
      balanceLookupError = true;
      if (err instanceof GenesisRpcError) {
        balanceRpcCode = err.code;
        balanceRpcReason = err.message;
      } else {
        balanceRpcCode = 'rpc_unavailable';
        balanceRpcReason = 'Solana RPC balance check failed';
      }
      console.error(
        `[Entitlements] Balance lookup failed for ${walletAddress} (${balanceRpcCode}):`,
        err instanceof Error ? err.message : 'RPC error'
      );
    }
  }

  const isMemberEligible =
    !priceUnavailable &&
    rawTokenValueMeetsUsdThreshold(
      BigInt(balanceRaw),
      priceUsd,
      MEMBER_USD_THRESHOLD,
      TOKEN_DECIMALS
    );

  // 4. SP-03 / SP-05: Continuous On-Chain StakePoint PRO Verification (Option A — deposit-time USD, live Stake PDA)
  let totalStakedRaw = BigInt(0);
  let stakedTokens = 0;
  let stakedUsd = 0;
  let activeStakeCount = 0;
  let earliestUnlockAt: string | null = null;
  let latestUnlockAt: string | null = null;
  let stakedAt: string | null = null;
  let lockupSeconds: string | null = null;
  let daysRemaining = 0;
  let hadStake = false;
  let isProEligible = false;
  let stakeLookupUnknown = false;
  let stakeReason: string | undefined;

  if (overrides?.mockStakedTokens !== undefined) {
    stakedTokens = overrides.mockStakedTokens;
    const mockLockDays = overrides.mockLockDays ?? PRO_STAKE_MIN_LOCK_DAYS;
    const mockRaw = BigInt(Math.round(stakedTokens * Math.pow(10, TOKEN_DECIMALS)));
    if (stakedTokens > 0) {
      hadStake = true;
      if (Number.isFinite(mockLockDays) && mockLockDays >= PRO_STAKE_MIN_LOCK_DAYS) {
        totalStakedRaw = mockRaw;
        stakedUsd = Number((stakedTokens * priceUsd).toFixed(6));
        const futureUnlock = new Date(currentNowMs + mockLockDays * 86400 * 1000).toISOString();
        activeStakeCount = 1;
        stakedAt = new Date(currentNowMs).toISOString();
        lockupSeconds = String(Math.round(mockLockDays * 86400));
        earliestUnlockAt = futureUnlock;
        latestUnlockAt = futureUnlock;
        daysRemaining = Math.ceil(mockLockDays);
        isProEligible =
          !priceUnavailable &&
          rawTokenValueMeetsUsdThreshold(
            totalStakedRaw,
            priceUsd,
            PRO_STAKE_USD_THRESHOLD,
            TOKEN_DECIMALS
          );
      }
    }
  } else {
    const db = await loadDb();
    const userStakes = (db.stakes || []).filter((s) => s.wallet_address === walletAddress);
    hadStake = userStakes.length > 0;

    const finalizedTranches = userStakes.filter(
      (s) =>
        s.status === 'active' &&
        s.staking_provider === 'stakepoint' &&
        s.verification_commitment === 'finalized' &&
        Boolean(s.pool_address && s.stake_pda && s.lockup_seconds && s.deposit_usd_micros)
    );

    if (finalizedTranches.length > 0) {
      const spEnv = overrides?.env ?? process.env;
      const integration = getStakePointIntegrationStatus(spEnv);
      const liveVerifier =
        overrides?.verifyLiveStakePosition ??
        ((p: { walletAddress: string; recordedStakes: StakeRow[] }) =>
          verifyLiveOnChainStakePointPosition(p, { env: spEnv, nowMs: () => currentNowMs }));

      if (!overrides?.verifyLiveStakePosition && integration.status !== 'ACTIVE') {
        isProEligible = false;
        stakeReason = `StakePoint verification is BLOCKED: ${integration.message}`;
      } else {
        const liveResult = await liveVerifier({
          walletAddress,
          recordedStakes: finalizedTranches,
        });

        if (liveResult.status === 'UNKNOWN') {
          stakeLookupUnknown = true;
          isProEligible = false;
          stakeReason = liveResult.reason || 'On-chain StakePoint verification unavailable.';
        } else if (liveResult.status === 'VERIFIED' && liveResult.eligible) {
          isProEligible = true;
          totalStakedRaw = liveResult.stakedRaw;
          stakedTokens = Number(totalStakedRaw) / Math.pow(10, TOKEN_DECIMALS);
          stakedUsd = Number(liveResult.remainingQualifyingUsdMicros) / 1_000_000;
          activeStakeCount = liveResult.activeStakeCount;
          stakedAt = liveResult.authoritativeStakedAtIso;
          lockupSeconds = liveResult.lockupSeconds ?? null;
          earliestUnlockAt = liveResult.authoritativeUnlocksAtIso;
          latestUnlockAt = liveResult.authoritativeUnlocksAtIso;
          daysRemaining = liveResult.daysRemaining;
        } else {
          isProEligible = false;
          totalStakedRaw = liveResult.stakedRaw;
          stakedTokens = Number(totalStakedRaw) / Math.pow(10, TOKEN_DECIMALS);
          stakedUsd = Number(liveResult.remainingQualifyingUsdMicros) / 1_000_000;
          stakedAt = liveResult.authoritativeStakedAtIso;
          lockupSeconds = liveResult.lockupSeconds ?? null;
          earliestUnlockAt = liveResult.authoritativeUnlocksAtIso;
          latestUnlockAt = liveResult.authoritativeUnlocksAtIso;
          stakeReason = liveResult.reason;
        }
      }
    }
  }

  const isExpired = hadStake && !isProEligible && !stakeLookupUnknown;

  // 5. Final Membership Tier Determination (strictly holding/staking, never overwritten by isAdmin):
  // - Live RPC uncertainty on a recorded stake -> UNKNOWN (ACCESS DENIED; sweep skips eviction)
  // - Verified live StakePoint >= $100 deposit-time USD & >= 60d lock -> PRO (even if spot price dropped or oracle is offline!)
  // - RPC balance lookup failure -> UNKNOWN (distinguish RPC outage cleanly before price check)
  // - Price oracle unavailable (and no live verified PRO stake) -> UNKNOWN
  // - Holding >= $25 -> MEMBER
  // - Otherwise -> FREE
  let tier: MembershipTier = 'free';
  let downgradeReason: string | undefined;
  let diagnosticCode: EntitlementDiagnosticCode | null = null;

  if (stakeLookupUnknown) {
    tier = 'unknown';
    diagnosticCode = 'stakepoint_unavailable';
    downgradeReason = stakeReason || 'Live on-chain stake verification unavailable; access denied pending recovery.';
  } else if (isProEligible) {
    tier = 'pro';
  } else if (balanceLookupError) {
    tier = 'unknown';
    diagnosticCode = balanceRpcCode ?? 'rpc_unavailable';
    downgradeReason =
      balanceRpcReason
        ? `Balance lookup temporarily unavailable (${balanceRpcReason}); skipping status changes`
        : 'Balance lookup temporarily unavailable due to RPC error; skipping status changes';
  } else if (priceUnavailable) {
    tier = 'unknown';
    diagnosticCode = 'price_oracle_unavailable';
    downgradeReason = 'Price oracle temporarily unavailable; skipping status changes';
  } else if (isMemberEligible) {
    tier = 'member';
    if (isExpired) {
      downgradeReason =
        stakeReason ||
        `Pro staking position ended or withdrawn. Retained Member access based on $${MEMBER_USD_THRESHOLD} holding balance.`;
    }
  } else {
    tier = 'free';
    if (isExpired) {
      downgradeReason =
        stakeReason ||
        `Pro staking position ended or withdrawn and holding balance is below $${MEMBER_USD_THRESHOLD}.`;
    }
  }

  const permissions = getFeaturePermissions(tier, isAdmin);
  const stakeStatus: StakeEntitlementStatus = stakeLookupUnknown
    ? 'UNKNOWN'
    : isProEligible
    ? 'ELIGIBLE'
    : 'INELIGIBLE';
  const verificationStatus: EntitlementVerificationStatus =
    isAdmin || tier === 'member' || tier === 'pro'
      ? 'VERIFIED'
      : tier === 'unknown'
      ? 'UNAVAILABLE'
      : 'NOT_ELIGIBLE';

  return {
    walletAddress,
    tier,
    membershipTier: tier,
    stakeStatus,
    verificationStatus,
    diagnosticCode,
    isAdmin,
    memberEligibility: {
      eligible: isMemberEligible,
      balanceTokens,
      balanceRaw,
      balanceUsd,
      requiredUsd: MEMBER_USD_THRESHOLD,
      thresholdTokens,
    },
    proEligibility: {
      eligible: isProEligible,
      stakedTokens,
      stakedRaw: totalStakedRaw.toString(),
      stakedUsd,
      requiredUsd: PRO_STAKE_USD_THRESHOLD,
      activeStakeCount,
      stakedAt,
      lockupSeconds,
      earliestUnlockAt,
      latestUnlockAt,
      daysRemaining,
      isExpired,
    },
    price: {
      usd: priceUnavailable ? null : priceUsd,
      source: priceResult.source,
      isFresh: priceResult.isFresh,
      timestamp: priceResult.timestamp,
    },
    permissions,
    downgradeReason,
    resolvedAt,
  };
}

/**
 * Evaluates whether a wallet should be transitioned or demoted, recording the lifecycle transition.
 */
export async function evaluateWalletDowngrade(
  walletAddress: string,
  overrides?: {
    mockHoldingTokens?: number;
    mockStakedTokens?: number;
    mockPriceUsd?: number;
    mockLockDays?: number;
  }
): Promise<{
  previousTier?: UserTier;
  newTier: UserTier;
  changed: boolean;
  downgradeReason?: string;
}> {
  const db = await loadDb();
  const memberRow = (db.telegram_members || []).find((m) => m.wallet_address === walletAddress);
  const previousTier = memberRow?.tier;

  const currentEntitlement = await resolveWalletEntitlement(walletAddress, overrides);
  const newTier = currentEntitlement.tier;

  // Never trigger downgrade / eviction when tier is 'unknown' due to temporary network or oracle outage
  const changed = previousTier !== undefined && newTier !== 'unknown' && previousTier !== newTier;

  return {
    previousTier,
    newTier,
    changed,
    downgradeReason: currentEntitlement.downgradeReason,
  };
}

/**
 * Service 1 — Authoritative Entitlement Service.
 * Wraps resolveWalletEntitlement and preserves Admin vs Pro vs Member vs Free vs Unknown semantics.
 * Never trusts client-provided tiers and never converts an unavailable lookup into Free or Pro.
 */
export async function resolveUserEntitlement(
  walletAddress: string,
  overrides?: {
    mockHoldingTokens?: number;
    mockStakedTokens?: number;
    mockPriceUsd?: number;
    mockLockDays?: number;
  }
): Promise<EntitlementResult> {
  const wallet = String(walletAddress ?? '').trim();
  if (!wallet) {
    return {
      tier: 'unknown',
      membershipTier: 'unknown',
      baseTier: 'unknown',
      stakeStatus: 'UNKNOWN',
      isAdmin: false,
      wallet: '',
      verifiedAt: null,
      reason: 'Missing wallet address',
    };
  }

  try {
    const entitlement = await resolveWalletEntitlement(wallet, overrides);
    return {
      tier: entitlement.tier,
      membershipTier: entitlement.tier,
      baseTier: entitlement.tier,
      stakeStatus: entitlement.stakeStatus,
      isAdmin: entitlement.isAdmin,
      wallet,
      verifiedAt:
        entitlement.tier === 'unknown' && !entitlement.isAdmin ? null : entitlement.resolvedAt,
      reason: entitlement.downgradeReason,
    };
  } catch (err) {
    console.error('[Entitlements] resolveUserEntitlement error:', err);
    const fallbackIsAdmin = isAdminWallet(wallet);
    return {
      tier: 'unknown',
      membershipTier: 'unknown',
      baseTier: 'unknown',
      stakeStatus: 'UNKNOWN',
      isAdmin: fallbackIsAdmin,
      wallet,
      verifiedAt: fallbackIsAdmin ? new Date().toISOString() : null,
      reason: err instanceof Error ? err.message : 'Entitlement check failed',
    };
  }
}
