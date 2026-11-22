export type DashboardTier = 'guest' | 'member' | 'pro' | 'admin';

export interface AuthSessionState {
  walletAddress: string | null;
  walletConnected: boolean;
  cryptoVerified: boolean;
  tier: DashboardTier;
  expiresAt: string | null;
}

export const DISCONNECTED_AUTH_SESSION: AuthSessionState = {
  walletAddress: null,
  walletConnected: false,
  cryptoVerified: false,
  tier: 'guest',
  expiresAt: null,
};

/**
 * Single adapter mapping internal server entitlement representations
 * ('free' | 'member' | 'pro' | 'unknown' | 'LAB_MEMBER' | 'PRO' | 'LOCKED' + isAdmin)
 * to the canonical client-facing DashboardTier.
 */
export function resolveDashboardTier(params: {
  isAdmin?: boolean;
  entitlementTier?: string | null;
}): DashboardTier {
  if (params.isAdmin) {
    return 'admin';
  }
  const normalized = (params.entitlementTier ?? '').trim().toLowerCase();
  if (normalized === 'admin') return 'admin';
  if (normalized === 'pro') return 'pro';
  if (normalized === 'member' || normalized === 'lab_member') return 'member';
  return 'guest';
}

/**
 * Builds a fail-closed AuthSessionState.
 * cryptoVerified is true ONLY when the server confirmed cryptographic verification
 * AND the server wallet matches the currently connected wallet address.
 */
export function buildAuthSessionState(params: {
  connectedWallet: string | null;
  walletConnected: boolean;
  serverAuthenticated?: boolean;
  serverCryptoVerified?: boolean;
  serverWallet?: string | null;
  isAdmin?: boolean;
  entitlementTier?: string | null;
  expiresAt?: string | null;
}): AuthSessionState {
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
      expiresAt: null,
    };
  }

  return {
    walletAddress: connectedWallet,
    walletConnected: true,
    cryptoVerified: true,
    tier: resolveDashboardTier({
      isAdmin: params.isAdmin,
      entitlementTier: params.entitlementTier,
    }),
    expiresAt: params.expiresAt ?? null,
  };
}

/**
 * Canonical Block 1 membership status strip text (Amendment 04 §9).
 */
export function formatMembershipStripLabel(
  state: AuthSessionState,
  options?: { hasExpiredProStake?: boolean }
): string {
  if (!state.walletConnected || !state.walletAddress) {
    return 'CONNECT WALLET · VIEW MEMBERSHIP';
  }
  if (!state.cryptoVerified) {
    return 'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP';
  }
  switch (state.tier) {
    case 'admin':
      return 'ADMIN ACCESS · FULL RESEARCH DESK ACCESS';
    case 'pro':
      return 'PRO MEMBER · FULL ALPHA ACCESS';
    case 'member':
      return 'MEMBER · STANDARD ALPHA ACCESS';
    case 'guest':
    default:
      return options?.hasExpiredProStake
        ? 'PRO EXPIRED · RESTAKE TO UNLOCK ALPHA FEED'
        : 'FREE · PUBLIC & RAIDS ACCESS';
  }
}
