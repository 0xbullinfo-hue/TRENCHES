import { formatMembershipStripLabel, type AuthSessionState } from '@/lib/auth/sessionState';
import type { AlphaItem, Campaign } from '@/lib/types';

export interface OverviewContextualNotice {
  id: string;
  title: string;
  message: string;
  actionLabel?: string;
  targetTab?: 'STAKE' | 'SOCIAL' | 'ALPHA';
  tone: 'info' | 'brand' | 'amber';
}

export interface OverviewRaidsTeaser {
  activeCount: number;
  featuredRaid: Campaign;
}

export interface OverviewModel {
  showVerificationBanner: boolean;
  membershipLabel: string;
  latestAlpha: AlphaItem | null;
  raidsTeaser: OverviewRaidsTeaser | null;
  contextualNotice: OverviewContextualNotice | null;
  /** Dynamic persistent block count (Blocks 1..3; range 1..3). Block 0 and Block 4 are excluded. */
  persistentBlockCount: 1 | 2 | 3;
}

const RESTRICTED_MAX_ALPHA_PATTERN = /\bmax[\s_-]*alpha\b/i;

function isMaxAlphaItem(item: AlphaItem): boolean {
  return Boolean(
    item.callType === 'MAX_ALPHA' ||
      item.isMaxAlpha ||
      (item.destinations?.includes('MAX_ALPHA') && !item.destinations?.includes('ALPHA'))
  );
}

/**
 * Prevents exposing Max Alpha existence, status, tickers, or metadata to Free,
 * Guest, Unverified, or Member users via Overview contextual notices (Amendment 04 §7.2).
 */
export function sanitizeContextualNoticeForTier(
  notice: OverviewContextualNotice | null,
  authSession: Pick<AuthSessionState, 'walletConnected' | 'cryptoVerified' | 'tier'>
): OverviewContextualNotice | null {
  if (!notice) return null;
  const isProOrAdmin =
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    (authSession.tier === 'pro' || authSession.tier === 'admin');

  if (isProOrAdmin) {
    return notice;
  }

  const combinedText = `${notice.title} ${notice.message}`;
  if (RESTRICTED_MAX_ALPHA_PATTERN.test(combinedText)) {
    return {
      id: notice.id,
      title: 'Research Update',
      message: 'Research has been updated.',
      tone: 'info',
    };
  }

  return notice;
}

/**
 * Resolves the simplified Overview block model cleanly and deterministically (Amendment 03 + Amendment 04 §§7.2, 7.3, 9).
 */
export function buildOverviewModel(params: {
  authSession: AuthSessionState;
  hasExpiredProStake?: boolean;
  isVerificationDismissed?: boolean;
  alphas?: AlphaItem[];
  campaigns?: Campaign[];
  pendingSubmissionCount?: number;
  customNotice?: OverviewContextualNotice | null;
  now?: number;
}): OverviewModel {
  const {
    authSession,
    hasExpiredProStake = false,
    isVerificationDismissed = false,
    alphas = [],
    campaigns = [],
    pendingSubmissionCount = 0,
    customNotice = null,
    now = Date.now(),
  } = params;

  // Block 0: Wallet verification banner ONLY when wallet is connected, unverified, and not dismissed in-session.
  const showVerificationBanner = Boolean(
    authSession.walletConnected &&
      authSession.walletAddress &&
      !authSession.cryptoVerified &&
      !isVerificationDismissed
  );

  // Block 1: Canonical membership strip (always present -> persistent block count >= 1).
  const membershipLabel = formatMembershipStripLabel(authSession, {
    hasExpiredProStake,
  });

  // Block 2: Latest Alpha teaser (strictly scoped by server-verified entitlement).
  const isVerifiedEntitled =
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    (authSession.tier === 'member' ||
      authSession.tier === 'pro' ||
      authSession.tier === 'admin');
  const isProOrAdmin =
    isVerifiedEntitled &&
    (authSession.tier === 'pro' || authSession.tier === 'admin');

  let latestAlpha: AlphaItem | null = null;
  if (isVerifiedEntitled) {
    const eligible = alphas
      .filter((item) => {
        if (item.callType === 'WATCHLIST') return false;
        if (item.publishStatus && item.publishStatus !== 'PUBLISHED') return false;
        if (!isProOrAdmin && isMaxAlphaItem(item)) return false;
        return true;
      })
      .sort((a, b) => a.ageMinutes - b.ageMinutes);

    latestAlpha = eligible[0] ?? null;
  }

  // Block 3: Raids Available teaser (derived from active, non-expired campaigns).
  const activeRaids = campaigns.filter(
    (c) => c.status === 'ACTIVE' && (!c.expiresAt || new Date(c.expiresAt).getTime() > now)
  );
  const raidsTeaser: OverviewRaidsTeaser | null =
    activeRaids.length > 0
      ? {
          activeCount: activeRaids.length,
          featuredRaid: activeRaids[0],
        }
      : null;

  // Block 4: Optional secondary contextual notice (renders below Block 3; never leaks Max Alpha to non-PRO).
  let resolvedNotice: OverviewContextualNotice | null = customNotice;

  if (!resolvedNotice && authSession.walletConnected && authSession.cryptoVerified) {
    if (pendingSubmissionCount > 0) {
      resolvedNotice = {
        id: 'submission-status-update',
        title: 'Submission Activity Updated',
        message: 'Check your Account Drawer History tab for recent submission status updates.',
        tone: 'info',
      };
    } else if (authSession.tier === 'guest' && hasExpiredProStake) {
      resolvedNotice = {
        id: 'pro-expired-notice',
        title: 'PRO Stake Expired',
        message: 'Your 90-day stake position has expired. Restake $250 in $H42 to restore PRO access.',
        actionLabel: 'Manage Stake',
        targetTab: 'STAKE',
        tone: 'amber',
      };
    } else if (authSession.tier === 'guest') {
      resolvedNotice = {
        id: 'upgrade-member-notice',
        title: 'Unlock Alpha Feeds',
        message: 'Hold ~$20 in $H42 for Alpha Calls or stake $250 on StakePoint for full PRO access.',
        actionLabel: 'View Staking',
        targetTab: 'STAKE',
        tone: 'amber',
      };
    } else if (authSession.tier === 'member') {
      resolvedNotice = {
        id: 'upgrade-pro-notice',
        title: 'Upgrade to PRO Available',
        message: 'Stake $250 in $H42 via StakePoint (90d lock) for priority research desk access and instant Telegram alerts.',
        actionLabel: 'Stake for PRO',
        targetTab: 'STAKE',
        tone: 'brand',
      };
    }
  }

  const contextualNotice = sanitizeContextualNoticeForTier(resolvedNotice, authSession);
  const countNum = 1 + (latestAlpha ? 1 : 0) + (raidsTeaser ? 1 : 0);
  const persistentBlockCount = (countNum === 3 ? 3 : countNum === 2 ? 2 : 1) as 1 | 2 | 3;

  return {
    showVerificationBanner,
    membershipLabel,
    latestAlpha,
    raidsTeaser,
    contextualNotice,
    persistentBlockCount,
  };
}
