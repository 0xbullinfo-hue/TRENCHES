import type { AuthSessionState, DashboardTier } from './sessionState';
import {
  saveVerificationReturnTo,
  type ReturnFeed,
  type ReturnWorkspace,
  type VerificationReturnTo,
} from './returnNavigation';

export type GatedActionTarget =
  | { workspace: 'STAKE' }
  | { workspace: 'RAIDS'; raidId?: string }
  | { workspace: 'ALPHA_FEED'; feed: ReturnFeed }
  | { workspace: 'SUBMIT_ALPHA' }
  | { workspace: 'EXTERNAL_POST' };

export interface EntitlementContext {
  tier?: DashboardTier;
  isMember?: boolean;
  isPro?: boolean;
  isAdmin?: boolean;
}

export const OVERVIEW_VERIFICATION_URL = '/dashboard?tab=OVERVIEW';

export function hasMembershipForReturnTarget(
  target: Exclude<GatedActionTarget, { workspace: 'EXTERNAL_POST' }>,
  entitlement: EntitlementContext
): boolean {
  const tier = entitlement.tier;
  const isAdmin = Boolean(entitlement.isAdmin || tier === 'admin');
  const isPro = Boolean(isAdmin || entitlement.isPro || tier === 'pro');
  const isMember = Boolean(isPro || entitlement.isMember || tier === 'member');

  switch (target.workspace) {
    case 'STAKE':
    case 'RAIDS':
      return true;
    case 'ALPHA_FEED':
      return target.feed === 'MAX_ALPHA' ? isPro : isMember;
    case 'SUBMIT_ALPHA':
      return isPro;
    default:
      return false;
  }
}

export interface RouteToOverviewOptions {
  target: GatedActionTarget;
  authSession: Pick<AuthSessionState, 'walletConnected' | 'walletAddress' | 'cryptoVerified' | 'tier'>;
  entitlement?: EntitlementContext;
  clearDismissal?: (wallet: string | null | undefined) => void;
  navigateToOverview: (url: string) => void;
  storage?: Storage | null;
  now?: number;
}

export interface RouteToOverviewResult {
  proceed: boolean;
  redirected: boolean;
  savedReturnTo: VerificationReturnTo | null;
}

/**
 * Centralises Verification Routing (Amendment 04 §2 & §6):
 * - When wallet is connected and already server-verified, returns { proceed: true }.
 * - When wallet is connected and unverified:
 *   - Saves returnTo ONLY for approved, entitled destinations (never for external post links or unentitled tiers).
 *   - Clears any session dismissal for that wallet so the Overview banner re-appears.
 *   - Navigates to /dashboard?tab=OVERVIEW.
 */
export function initiateVerifiedNavigationOrRedirect(
  options: RouteToOverviewOptions
): RouteToOverviewResult {
  const {
    target,
    authSession,
    entitlement,
    clearDismissal,
    navigateToOverview,
    storage,
    now,
  } = options;

  if (!authSession.walletConnected || !authSession.walletAddress) {
    return { proceed: false, redirected: false, savedReturnTo: null };
  }

  if (authSession.cryptoVerified) {
    return { proceed: true, redirected: false, savedReturnTo: null };
  }

  let savedReturnTo: VerificationReturnTo | null = null;

  if (target.workspace !== 'EXTERNAL_POST') {
    const effectiveEntitlement: EntitlementContext = entitlement ?? {
      tier: authSession.tier,
    };

    if (hasMembershipForReturnTarget(target, effectiveEntitlement)) {
      const payload: {
        workspace: ReturnWorkspace;
        feed?: ReturnFeed;
        raidId?: string;
      } =
        target.workspace === 'ALPHA_FEED'
          ? { workspace: 'ALPHA_FEED', feed: target.feed }
          : target.workspace === 'RAIDS'
          ? { workspace: 'RAIDS', ...(target.raidId ? { raidId: target.raidId } : {}) }
          : { workspace: target.workspace };

      savedReturnTo = saveVerificationReturnTo(authSession.walletAddress, payload, {
        storage,
        now,
      });
    }
  }

  clearDismissal?.(authSession.walletAddress);
  navigateToOverview(OVERVIEW_VERIFICATION_URL);

  return {
    proceed: false,
    redirected: true,
    savedReturnTo,
  };
}
