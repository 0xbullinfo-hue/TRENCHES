import { TOKEN_SYMBOL } from '@/lib/config';
import type { AuthSession, AuthSessionState, ClientDashboardTier, ClientMembershipTier } from '@/lib/types';

export type { AuthSession, AuthSessionState, ClientMembershipTier };
export type DashboardTier = ClientDashboardTier;

export const DISCONNECTED_AUTH_SESSION: AuthSession = {
  walletAddress: null,
  walletConnected: false,
  cryptoVerified: false,
  tier: 'guest',
  membershipTier: 'free',
  isAdmin: false,
  stakedAmount: null,
  tokenSymbol: null,
  tierExpiresAt: null,
  telegramConnected: false,
  onboardingComplete: false,
  expiresAt: null,
};

export function normalizeClientMembershipTier(
  entitlementTier?: string | null
): ClientMembershipTier {
  const normalized = (entitlementTier ?? '').trim().toLowerCase();
  if (normalized === 'pro') return 'pro';
  if (normalized === 'member' || normalized === 'lab_member') return 'member';
  if (normalized === 'unknown') return 'unknown';
  return 'free';
}

/**
 * Resolves membership access tier strictly from holding/staking entitlement
 * ('free' | 'member' | 'pro' | 'unknown' | 'LAB_MEMBER' | 'PRO' | 'LOCKED').
 * Never manufactures PRO or elevates tier from `isAdmin` per D1.
 */
export function resolveDashboardTier(params: {
  isAdmin?: boolean;
  entitlementTier?: string | null;
}): DashboardTier {
  const normalized = (params.entitlementTier ?? '').trim().toLowerCase();
  if (normalized === 'pro') return 'pro';
  if (normalized === 'member' || normalized === 'lab_member') return 'member';
  return 'guest';
}

/**
 * Builds a fail-closed canonical AuthSession.
 * cryptoVerified is true ONLY when the server confirmed cryptographic verification
 * AND the server wallet matches the currently connected wallet address.
 * isAdmin is stored independently and never alters membershipTier.
 */
export function buildAuthSessionState(params: {
  connectedWallet: string | null;
  walletConnected: boolean;
  serverAuthenticated?: boolean;
  serverCryptoVerified?: boolean;
  serverWallet?: string | null;
  isAdmin?: boolean;
  entitlementTier?: string | null;
  membershipTier?: string | null;
  stakedAmount?: number | null;
  tokenSymbol?: string | null;
  tierExpiresAt?: string | null;
  telegramConnected?: boolean;
  onboardingComplete?: boolean;
  expiresAt?: string | null;
}): AuthSession {
  const connectedWallet = params.connectedWallet?.trim() || null;
  if (!params.walletConnected || !connectedWallet) {
    return DISCONNECTED_AUTH_SESSION;
  }

  const serverWallet = params.serverWallet?.trim() || null;
  const walletMatchesServer = Boolean(serverWallet && serverWallet === connectedWallet);
  const cryptoVerified = Boolean(
    params.serverAuthenticated &&
      params.serverCryptoVerified &&
      walletMatchesServer
  );

  if (!cryptoVerified) {
    return {
      walletAddress: connectedWallet,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'guest',
      membershipTier: 'free',
      isAdmin: false,
      stakedAmount: null,
      tokenSymbol: null,
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: null,
    };
  }

  const rawTier = params.membershipTier ?? params.entitlementTier;
  const validStakedAmount =
    typeof params.stakedAmount === 'number' &&
    Number.isFinite(params.stakedAmount) &&
    params.stakedAmount > 0
      ? params.stakedAmount
      : null;

  return {
    walletAddress: connectedWallet,
    walletConnected: true,
    cryptoVerified: true,
    tier: resolveDashboardTier({ entitlementTier: rawTier }),
    membershipTier: normalizeClientMembershipTier(rawTier),
    isAdmin: Boolean(params.isAdmin),
    stakedAmount: validStakedAmount,
    tokenSymbol: params.tokenSymbol?.trim() || null,
    tierExpiresAt: params.tierExpiresAt ?? null,
    telegramConnected: Boolean(params.telegramConnected),
    onboardingComplete: Boolean(params.onboardingComplete),
    expiresAt: params.expiresAt ?? null,
  };
}

const UTC_SHORT_MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
] as const;

export function formatMembershipExpiryDate(isoDate: string | null | undefined): string | null {
  if (!isoDate) return null;
  const parsed = new Date(isoDate);
  if (!Number.isFinite(parsed.getTime())) return null;
  const day = parsed.getUTCDate();
  const month = UTC_SHORT_MONTHS[parsed.getUTCMonth()];
  if (!month) return null;
  return `${day} ${month}`;
}

export function formatStakedTokenAmount(amount: number | null | undefined): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(amount);
}

/**
 * Canonical Block 1 membership status strip text (Parts 2.14, 5.1 & Decisions D1, D3).
 * Never manufactures PRO tier from isAdmin and never invents staked balances or expiry dates.
 */
export function formatMembershipStripLabel(
  state: Pick<
    AuthSession,
    'walletConnected' | 'walletAddress' | 'cryptoVerified' | 'tier' | 'isAdmin' | 'stakedAmount' | 'tokenSymbol' | 'tierExpiresAt'
  >,
  options?: { hasExpiredProStake?: boolean; tokenSymbol?: string | null }
): string {
  if (!state.walletConnected || !state.walletAddress) {
    return 'CONNECT WALLET · VIEW MEMBERSHIP';
  }
  if (!state.cryptoVerified) {
    return 'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP';
  }
  if (state.isAdmin) {
    if (state.tier === 'pro') {
      return 'ADMIN + PRO ACTIVE · REVIEW QUEUE & FULL ALPHA ACCESS';
    }
    if (state.tier === 'member') {
      return 'ADMIN + MEMBER ACTIVE · REVIEW QUEUE & ALPHA CALLS';
    }
    return 'ADMIN ACCESS · REVIEW QUEUE ONLY';
  }
  if (state.tier === 'pro') {
    const formattedAmount = formatStakedTokenAmount(state.stakedAmount);
    const symbol = (state.tokenSymbol || options?.tokenSymbol || TOKEN_SYMBOL).trim();
    const expiry = formatMembershipExpiryDate(state.tierExpiresAt);
    if (formattedAmount && symbol && expiry) {
      return `PRO ACTIVE · ${formattedAmount} ${symbol} LOCKED · EXPIRES ${expiry}`;
    }
    if (formattedAmount && symbol) {
      return `PRO ACTIVE · ${formattedAmount} ${symbol} LOCKED`;
    }
    if (expiry) {
      return `PRO ACTIVE · EXPIRES ${expiry}`;
    }
    return 'PRO ACTIVE · FULL ALPHA ACCESS';
  }
  if (state.tier === 'member') {
    return 'MEMBER ACTIVE · ALPHA CALLS UNLOCKED · PRO REQUIRED FOR MAX ALPHA';
  }
  if (options?.hasExpiredProStake) {
    return 'PRO EXPIRED · RESTAKE TO UNLOCK ALPHA FEED';
  }
  return 'NOT PRO · STAKE TO UNLOCK ALPHA FEED';
}
