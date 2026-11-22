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
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: null,
    };
  }

  const rawTier = params.membershipTier ?? params.entitlementTier;
  return {
    walletAddress: connectedWallet,
    walletConnected: true,
    cryptoVerified: true,
    tier: resolveDashboardTier({ entitlementTier: rawTier }),
    membershipTier: normalizeClientMembershipTier(rawTier),
    isAdmin: Boolean(params.isAdmin),
    tierExpiresAt: params.tierExpiresAt ?? null,
    telegramConnected: Boolean(params.telegramConnected),
    onboardingComplete: Boolean(params.onboardingComplete),
    expiresAt: params.expiresAt ?? null,
  };
}

/**
 * Canonical Block 1 membership status strip text (Part 2.14 / 5.1 & D1).
 */
export function formatMembershipStripLabel(
  state: Pick<AuthSession, 'walletConnected' | 'walletAddress' | 'cryptoVerified' | 'tier' | 'isAdmin'>,
  options?: { hasExpiredProStake?: boolean }
): string {
  if (!state.walletConnected || !state.walletAddress) {
    return 'CONNECT WALLET · VIEW MEMBERSHIP';
  }
  if (!state.cryptoVerified) {
    return 'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP';
  }
  const membershipBase =
    state.tier === 'pro'
      ? 'PRO MEMBER · FULL ALPHA ACCESS'
      : state.tier === 'member'
      ? 'MEMBER · STANDARD ALPHA ACCESS'
      : options?.hasExpiredProStake
      ? 'PRO EXPIRED · RESTAKE TO UNLOCK ALPHA FEED'
      : 'FREE · PUBLIC & RAIDS ACCESS';
  return state.isAdmin ? `${membershipBase} · ADMIN` : membershipBase;
}
