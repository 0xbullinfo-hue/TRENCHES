import {
  formatMembershipExpiryDate,
  formatMembershipStripLabel,
  type AuthSessionState,
} from '@/lib/auth/sessionState';
import type { AlphaItem, Campaign } from '@/lib/types';

export interface OverviewContextualNotice {
  id: string;
  title: string;
  message: string;
  actionLabel?: string;
  targetTab?: 'STAKE' | 'RAIDS' | 'ALPHA_FEED';
  targetFeed?: 'ALPHA' | 'MAX_ALPHA';
  tone: 'info' | 'brand' | 'amber';
}

export interface OverviewSubmissionEvent {
  id: string;
  campaignId?: string;
  campaignTitle?: string;
  ticker?: string;
  status: string;
  updatedAt?: string;
  moreInfoRequired?: boolean;
}

export interface OverviewRaidsTeaser {
  activeCount: number;
  featuredRaid: Campaign;
}

export interface OverviewModel {
  showVerificationBanner: boolean;
  membershipLabel: string;
  latestAlpha: AlphaItem | null;
  showUnentitledAlphaTeaser: boolean;
  raidsTeaser: OverviewRaidsTeaser | null;
  contextualNotice: OverviewContextualNotice | null;
  /** Dynamic persistent block count (Blocks 1..3; range 1..3). Block 0 and Block 4 are excluded. */
  persistentBlockCount: 1 | 2 | 3;
}

const RESTRICTED_MAX_ALPHA_PATTERN = /\bmax[\s_-]*alpha\b/i;
const OVERVIEW_NOTICE_DISMISSED_PREFIX = 'trenchlabs:overview_notice_dismissed:';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const SYNTHETIC_TEST_TWEET_URL_RE =
  /^https:\/\/x\.com\/TrenchLabsHQ\/status\/1000000000000000\d{3}$/i;

/**
 * Identifies test-harness campaign fixtures strictly by provenance (explicit flag
 * or synthetic 1000000000000000xxx status URL), never by title keywords.
 */
export function isTestFixtureCampaign(
  campaign: Pick<Campaign, 'tweetUrl' | 'isTestFixture'>
): boolean {
  if (campaign.isTestFixture === true) return true;
  return SYNTHETIC_TEST_TWEET_URL_RE.test((campaign.tweetUrl ?? '').trim());
}

export function formatMembershipCountdown(
  tierExpiresAt?: string | null,
  now = Date.now()
): string | null {
  if (!tierExpiresAt) return null;
  const expMs = new Date(tierExpiresAt).getTime();
  if (!Number.isFinite(expMs)) return null;
  const dateStr = formatMembershipExpiryDate(tierExpiresAt);
  const diffMs = expMs - now;
  if (diffMs <= 0) {
    return dateStr ? `Expired ${dateStr}` : 'Expired';
  }
  const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (daysLeft <= 1) {
    const hoursLeft = Math.max(1, Math.ceil(diffMs / (60 * 60 * 1000)));
    return `Expires in ${hoursLeft}h${dateStr ? ` · ${dateStr}` : ''}`;
  }
  return `Expires in ${daysLeft}d${dateStr ? ` · ${dateStr}` : ''}`;
}

export function getRaidParticipationLabel(
  campaign: Pick<Campaign, 'userSubmission'>
): 'APPROVED' | 'PENDING REVIEW' | 'REJECTED' | 'NOT ENTERED' {
  const status = campaign.userSubmission?.status;
  if (status === 'AIRDROPPED') return 'APPROVED';
  if (status === 'REJECTED') return 'REJECTED';
  if (status === 'PENDING' || status === 'VERIFIED') return 'PENDING REVIEW';
  return 'NOT ENTERED';
}

export function getOverviewNoticeDismissedStorageKey(walletAddress?: string | null): string {
  const normalized = walletAddress?.trim().toLowerCase() || 'guest';
  return `${OVERVIEW_NOTICE_DISMISSED_PREFIX}${normalized}`;
}

export function readDismissedOverviewNoticeIds(walletAddress?: string | null): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(getOverviewNoticeDismissedStorageKey(walletAddress));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string' && v.length > 0)
      : [];
  } catch {
    return [];
  }
}

export function persistDismissedOverviewNoticeId(
  walletAddress: string | null | undefined,
  eventId: string
): string[] {
  if (!eventId) return readDismissedOverviewNoticeIds(walletAddress);
  const existing = readDismissedOverviewNoticeIds(walletAddress);
  if (existing.includes(eventId)) return existing;
  const next = [...existing, eventId];
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        getOverviewNoticeDismissedStorageKey(walletAddress),
        JSON.stringify(next)
      );
    } catch {
      // ignore storage quota errors cleanly
    }
  }
  return next;
}

function isMaxAlphaItem(item: AlphaItem): boolean {
  return Boolean(
    item.callType === 'MAX_ALPHA' ||
      item.isMaxAlpha ||
      (item.destinations?.includes('MAX_ALPHA') && !item.destinations?.includes('ALPHA'))
  );
}

/**
 * Prevents exposing Max Alpha existence, status, tickers, or metadata to Free,
 * Guest, Unverified, or Member users via Overview contextual notices.
 */
export function sanitizeContextualNoticeForTier(
  notice: OverviewContextualNotice | null,
  authSession: Pick<AuthSessionState, 'walletConnected' | 'cryptoVerified' | 'tier'>
): OverviewContextualNotice | null {
  if (!notice) return null;
  const isProTier =
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    authSession.tier === 'pro';

  if (isProTier) {
    return notice;
  }

  const combinedText = `${notice.title} ${notice.message}`;
  if (RESTRICTED_MAX_ALPHA_PATTERN.test(combinedText) || notice.targetFeed === 'MAX_ALPHA') {
    return {
      id: notice.id,
      title: 'Research Update',
      message: 'Research has been updated.',
      tone: 'info',
    };
  }

  return notice;
}

export function formatAlphaPublishedTime(
  alpha: Pick<AlphaItem, 'publishedAt' | 'age'>
): string {
  if (alpha.publishedAt) {
    const parsed = new Date(alpha.publishedAt);
    if (Number.isFinite(parsed.getTime())) {
      const dateStr = formatMembershipExpiryDate(alpha.publishedAt);
      const hh = String(parsed.getUTCHours()).padStart(2, '0');
      const mm = String(parsed.getUTCMinutes()).padStart(2, '0');
      if (dateStr) return `${dateStr} · ${hh}:${mm} UTC`;
    }
  }
  const age = alpha.age?.trim();
  if (!age) return 'Recently published';
  return /ago$/i.test(age) ? age : `${age} ago`;
}

export function formatRaidTiming(
  campaign: Pick<Campaign, 'expiresAt' | 'durationHours'>,
  now = Date.now()
): string {
  if (campaign.expiresAt) {
    const expMs = new Date(campaign.expiresAt).getTime();
    if (Number.isFinite(expMs)) {
      const dateStr = formatMembershipExpiryDate(campaign.expiresAt);
      const diffMs = expMs - now;
      if (diffMs <= 0) {
        return dateStr ? `Ended ${dateStr}` : 'Ended';
      }
      const hoursLeft = Math.ceil(diffMs / (60 * 60 * 1000));
      if (hoursLeft < 24) {
        return `${hoursLeft}h left${dateStr ? ` · Ends ${dateStr}` : ''}`;
      }
      const daysLeft = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
      return `${daysLeft}d left${dateStr ? ` · Ends ${dateStr}` : ''}`;
    }
  }
  if (typeof campaign.durationHours === 'number' && campaign.durationHours > 0) {
    return `${campaign.durationHours}h window`;
  }
  return 'Live now';
}

/**
 * Resolves the simplified Overview block model cleanly and deterministically (Parts 2.6, 2.7, 5.1, D1, D3, D8).
 */
export function buildOverviewModel(params: {
  authSession: AuthSessionState;
  hasExpiredProStake?: boolean;
  isVerificationDismissed?: boolean;
  hasPublishedAlpha?: boolean;
  alphas?: AlphaItem[];
  campaigns?: Campaign[];
  submissionNotifications?: OverviewSubmissionEvent[];
  pendingSubmissionCount?: number;
  customNotice?: OverviewContextualNotice | null;
  dismissedNoticeIds?: readonly string[];
  now?: number;
}): OverviewModel {
  const {
    authSession,
    hasExpiredProStake = false,
    isVerificationDismissed = false,
    hasPublishedAlpha = false,
    alphas = [],
    campaigns = [],
    submissionNotifications = [],
    pendingSubmissionCount = 0,
    customNotice = null,
    dismissedNoticeIds = [],
    now = Date.now(),
  } = params;

  // Block 0: Wallet verification banner ONLY when wallet is connected, unverified, and not dismissed in-memory.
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

  // Block 2: Latest Alpha teaser (verified Member/PRO, or server-verified Admin override).
  const isVerifiedAdmin = Boolean(
    authSession.walletConnected &&
      authSession.cryptoVerified &&
      authSession.isAdmin
  );
  const isVerifiedEntitled = Boolean(
    (authSession.walletConnected &&
      authSession.cryptoVerified &&
      (authSession.tier === 'member' || authSession.tier === 'pro')) ||
      isVerifiedAdmin
  );
  const isProTier = Boolean(
    (isVerifiedEntitled && authSession.tier === 'pro') || isVerifiedAdmin
  );

  let eligibleAlphas: AlphaItem[] = [];
  let latestAlpha: AlphaItem | null = null;
  if (isVerifiedEntitled) {
    eligibleAlphas = alphas
      .filter((item) => {
        if (item.callType === 'WATCHLIST') return false;
        if (item.publishStatus && item.publishStatus !== 'PUBLISHED') return false;
        if (!isProTier && isMaxAlphaItem(item)) return false;
        return true;
      })
      .sort((a, b) => a.ageMinutes - b.ageMinutes);

    latestAlpha = eligibleAlphas[0] ?? null;
  }

  // Unentitled users (Guest, Free, Unverified, Free Admin) see ONLY a concise availability line when boolean confirms published research exists.
  const showUnentitledAlphaTeaser = !isVerifiedEntitled && Boolean(hasPublishedAlpha);

  // Block 3: Raids Available teaser (derived from genuine active, non-expired campaigns).
  const activeRaids = campaigns.filter(
    (c) =>
      !isTestFixtureCampaign(c) &&
      c.status === 'ACTIVE' &&
      (!c.expiresAt || new Date(c.expiresAt).getTime() > now)
  );
  const raidsTeaser: OverviewRaidsTeaser | null =
    activeRaids.length > 0
      ? {
          activeCount: activeRaids.length,
          featuredRaid: activeRaids[0],
        }
      : null;

  // Block 4: Contextual notice ONLY for real events (no static upgrade promos, no duplicate PRO EXPIRED strip text).
  const candidates: OverviewContextualNotice[] = [];
  if (customNotice) {
    candidates.push(customNotice);
  }

  if (authSession.walletConnected && authSession.cryptoVerified) {
    for (const evt of submissionNotifications) {
      if (evt.status === 'MORE_INFO_REQUIRED' || evt.moreInfoRequired) {
        candidates.push({
          id: `submission-more-info:${evt.id}:${evt.updatedAt || evt.status}`,
          title: 'More Information Requested',
          message: evt.ticker
            ? `Submission for ${evt.ticker} requires additional information in Submit Alpha.`
            : 'A research submission requires additional details.',
          tone: 'amber',
        });
      } else if (evt.status === 'AIRDROPPED') {
        candidates.push({
          id: `raid-reward-approved:${evt.id}`,
          title: 'Raid Reward Approved',
          message: evt.campaignTitle
            ? `Reward approved for "${evt.campaignTitle}".`
            : 'A Raid submission reward has been approved.',
          actionLabel: 'Open Raids',
          targetTab: 'RAIDS',
          tone: 'brand',
        });
      } else {
        candidates.push({
          id: `submission-status:${evt.id}:${evt.status}`,
          title: 'Submission Status Changed',
          message: evt.campaignTitle
            ? `"${evt.campaignTitle}" submission updated to ${evt.status}.`
            : `Submission status updated to ${evt.status}.`,
          actionLabel: evt.campaignTitle ? 'Open Raids' : undefined,
          targetTab: evt.campaignTitle ? 'RAIDS' : undefined,
          tone: 'info',
        });
      }
    }

    if (submissionNotifications.length === 0 && pendingSubmissionCount > 0) {
      candidates.push({
        id: 'submission-status-update',
        title: 'Submission Status Changed',
        message: 'Check your Account Drawer History tab for recent submission status updates.',
        tone: 'info',
      });
    }

    if (authSession.tier === 'pro' && authSession.tierExpiresAt) {
      const expMs = new Date(authSession.tierExpiresAt).getTime();
      const msLeft = expMs - now;
      if (Number.isFinite(expMs) && msLeft > 0 && msLeft <= SEVEN_DAYS_MS) {
        const expLabel = formatMembershipExpiryDate(authSession.tierExpiresAt);
        candidates.push({
          id: `pro-expiring:${authSession.tierExpiresAt}`,
          title: 'PRO Access Expiring Within 7 Days',
          message: expLabel
            ? `Your active PRO stake unlocks on ${expLabel}. Manage your stake before expiry to retain continuous access.`
            : 'Your active PRO stake expires within 7 days. Manage your stake to retain continuous access.',
          actionLabel: 'Manage Stake',
          targetTab: 'STAKE',
          tone: 'amber',
        });
      }
    }

    for (const item of eligibleAlphas) {
      if (item.publishedAt && item.updatedAt) {
        const pubMs = new Date(item.publishedAt).getTime();
        const updMs = new Date(item.updatedAt).getTime();
        if (Number.isFinite(pubMs) && Number.isFinite(updMs) && updMs > pubMs) {
          const itemIsMax = isMaxAlphaItem(item);
          candidates.push({
            id: `alpha-updated:${item.id}:${item.updatedAt}`,
            title: itemIsMax ? 'Max Alpha Updated' : 'Published Alpha Updated',
            message: itemIsMax
              ? `Published Max Alpha call ${item.ticker} has been updated.`
              : `Published Alpha call ${item.ticker} has been updated.`,
            actionLabel: itemIsMax ? 'Open Max Alpha' : 'Open Alpha Calls',
            targetTab: 'ALPHA_FEED',
            targetFeed: itemIsMax ? 'MAX_ALPHA' : 'ALPHA',
            tone: 'info',
          });
        }
      }
    }
  }

  const dismissedSet = new Set(dismissedNoticeIds);
  let contextualNotice: OverviewContextualNotice | null = null;
  for (const candidate of candidates) {
    if (dismissedSet.has(candidate.id)) continue;
    const sanitized = sanitizeContextualNoticeForTier(candidate, authSession);
    if (sanitized && !dismissedSet.has(sanitized.id)) {
      contextualNotice = sanitized;
      break;
    }
  }

  const hasAlphaBlock = Boolean(latestAlpha || showUnentitledAlphaTeaser);
  const countNum = 1 + (hasAlphaBlock ? 1 : 0) + (raidsTeaser ? 1 : 0);
  const persistentBlockCount = (countNum === 3 ? 3 : countNum === 2 ? 2 : 1) as 1 | 2 | 3;

  return {
    showVerificationBanner,
    membershipLabel,
    latestAlpha,
    showUnentitledAlphaTeaser,
    raidsTeaser,
    contextualNotice,
    persistentBlockCount,
  };
}
