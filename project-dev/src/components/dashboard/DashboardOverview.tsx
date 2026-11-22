'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Gift,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { Button, getButtonClass } from '@/components/ui/Button';
import { LaunchLockedButton } from '@/components/LaunchLockedButton';
import { GenesisContext, useOptionalVerificationDismissal } from '@/context/GenesisContext';
import { BUY_LINKS, BUY_LOCK } from '@/lib/config';
import { formatTokenTicker } from '@/lib/format-token-ticker';
import { DISCONNECTED_AUTH_SESSION, type AuthSessionState } from '@/lib/auth/sessionState';
import {
  buildOverviewModel,
  formatAlphaPublishedTime,
  formatRaidTiming,
  persistDismissedOverviewNoticeId,
  readDismissedOverviewNoticeIds,
  type OverviewContextualNotice,
  type OverviewSubmissionEvent,
} from '@/lib/dashboard/overviewModel';
import type {
  AlphaItem,
  Campaign,
  FavoritePostKind,
  FavoritePostRecord,
  Portfolio,
} from '@/lib/types';

export interface DashboardOverviewProps {
  connected: boolean;
  walletAddress?: string | null;
  shortAddress: string;
  tier: { id: string; label?: string; multiplier?: number };
  formattedBalance?: string;
  alphasCount?: number;
  newCallsCount?: number;
  raidsCount?: number;
  isUnlocked: boolean;
  isAdmin?: boolean;
  isVerified?: boolean;
  needsVerification?: boolean;
  isVerifying?: boolean;
  verificationError?: string | null;
  isVerificationDismissed?: boolean;
  onDismissVerification?: () => void;
  hasExpiredProStake?: boolean;
  hasPublishedAlpha?: boolean;
  submissionNotifications?: OverviewSubmissionEvent[];
  pendingSubmissionCount?: number;
  customNotice?: OverviewContextualNotice | null;
  dismissedNoticeIds?: readonly string[];
  onDismissNotice?: (eventId: string) => void;
  authSession?: AuthSessionState;
  telegramConnected?: boolean | null;
  favorites?: FavoritePostRecord[];
  alphas?: AlphaItem[];
  campaigns?: Campaign[];
  portfolio?: Portfolio | null;
  onCopyGenesisCa?: (e: React.MouseEvent) => void;
  copiedGenesisCa?: boolean;
  onConnectWallet?: () => void;
  onVerifyWallet?: () => void;
  onTelegramStatusChange?: (connected: boolean) => void;
  onOpenAlpha?: (coin: AlphaItem, destination: 'ALPHA' | 'MAX_ALPHA') => void;
  onOpenRaid?: (campaignId: string) => void;
  onUnpinPost?: (kind: FavoritePostKind, id: string) => void;
  onSelectFilter?: (filter: 'all' | 'new') => void;
  onSelectTab?: (
    tab: 'ALPHA_FEED' | 'RAIDS' | 'STAKE' | 'ALPHA' | 'SOCIAL' | 'MAX_ALPHA',
    feed?: 'ALPHA' | 'MAX_ALPHA'
  ) => void;
  children?: React.ReactNode;
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  connected,
  walletAddress,
  shortAddress,
  tier,
  isAdmin = false,
  isVerified = false,
  needsVerification = false,
  isVerifying = false,
  verificationError = null,
  isVerificationDismissed,
  onDismissVerification,
  hasExpiredProStake,
  hasPublishedAlpha,
  submissionNotifications = [],
  pendingSubmissionCount = 0,
  customNotice = null,
  dismissedNoticeIds: dismissedNoticeIdsProp,
  onDismissNotice,
  authSession: authSessionProp,
  alphas = [],
  campaigns = [],
  onConnectWallet,
  onVerifyWallet,
  onOpenAlpha,
  onSelectTab,
}) => {
  const genesis = React.useContext(GenesisContext);
  const dismissalCtx = useOptionalVerificationDismissal();

  const contextAuthSession = genesis?.authSession;
  const resolvedWallet = walletAddress ?? genesis?.publicKeyBase58 ?? null;
  const resolvedHasExpiredStake =
    hasExpiredProStake ?? genesis?.hasExpiredProStake ?? false;
  const resolvedHasPublishedAlpha =
    hasPublishedAlpha ?? genesis?.hasPublishedAlpha ?? false;

  const [storedDismissedMap, setStoredDismissedMap] = useState<Record<string, string[]>>({});
  const walletDismissalScope = resolvedWallet?.trim().toLowerCase() || 'guest';

  useEffect(() => {
    if (dismissedNoticeIdsProp !== undefined) return;
    const ids = readDismissedOverviewNoticeIds(resolvedWallet);
    queueMicrotask(() => {
      setStoredDismissedMap((prev) => ({ ...prev, [walletDismissalScope]: ids }));
    });
  }, [dismissedNoticeIdsProp, resolvedWallet, walletDismissalScope]);

  const effectiveDismissedNoticeIds = useMemo(() => {
    if (dismissedNoticeIdsProp !== undefined) return dismissedNoticeIdsProp;
    if (storedDismissedMap[walletDismissalScope] !== undefined) {
      return storedDismissedMap[walletDismissalScope];
    }
    return readDismissedOverviewNoticeIds(resolvedWallet);
  }, [dismissedNoticeIdsProp, resolvedWallet, storedDismissedMap, walletDismissalScope]);

  const effectiveAuthSession: AuthSessionState = useMemo(() => {
    if (authSessionProp) return authSessionProp;
    if (contextAuthSession) return contextAuthSession;
    if (!connected) return DISCONNECTED_AUTH_SESSION;

    const verified = Boolean(isVerified && !needsVerification);
    return {
      walletAddress: resolvedWallet || shortAddress || 'connected-wallet',
      walletConnected: true,
      cryptoVerified: verified,
      tier: verified
        ? tier.id === 'PRO'
          ? 'pro'
          : tier.id === 'LAB_MEMBER' || tier.id === 'MEMBER'
          ? 'member'
          : 'guest'
        : 'guest',
      membershipTier: verified
        ? tier.id === 'PRO'
          ? 'pro'
          : tier.id === 'LAB_MEMBER' || tier.id === 'MEMBER'
          ? 'member'
          : 'free'
        : 'free',
      isAdmin: Boolean(verified && isAdmin),
      stakedAmount: null,
      tokenSymbol: null,
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: null,
    };
  }, [
    authSessionProp,
    connected,
    contextAuthSession,
    isAdmin,
    isVerified,
    needsVerification,
    resolvedWallet,
    shortAddress,
    tier.id,
  ]);

  const isDismissed =
    isVerificationDismissed ??
    (resolvedWallet ? dismissalCtx?.isWalletDismissed(resolvedWallet) ?? false : false);

  const model = useMemo(
    () =>
      buildOverviewModel({
        authSession: effectiveAuthSession,
        hasExpiredProStake: resolvedHasExpiredStake,
        isVerificationDismissed: isDismissed,
        hasPublishedAlpha: resolvedHasPublishedAlpha,
        alphas,
        campaigns,
        submissionNotifications,
        pendingSubmissionCount,
        customNotice,
        dismissedNoticeIds: effectiveDismissedNoticeIds,
      }),
    [
      effectiveAuthSession,
      resolvedHasExpiredStake,
      isDismissed,
      resolvedHasPublishedAlpha,
      alphas,
      campaigns,
      submissionNotifications,
      pendingSubmissionCount,
      customNotice,
      effectiveDismissedNoticeIds,
    ]
  );

  const handleDismissVerify = () => {
    if (onDismissVerification) {
      onDismissVerification();
    } else if (resolvedWallet) {
      dismissalCtx?.dismissWallet(resolvedWallet);
    }
  };

  const handleDismissContextualNotice = (eventId: string) => {
    if (onDismissNotice) {
      onDismissNotice(eventId);
      return;
    }
    const next = persistDismissedOverviewNoticeId(resolvedWallet, eventId);
    setStoredDismissedMap((prev) => ({ ...prev, [walletDismissalScope]: next }));
  };

  const featuredIsMax = Boolean(
    model.latestAlpha &&
      (model.latestAlpha.callType === 'MAX_ALPHA' ||
        model.latestAlpha.isMaxAlpha ||
        (model.latestAlpha.destinations?.includes('MAX_ALPHA') &&
          !model.latestAlpha.destinations?.includes('ALPHA')))
  );

  const showVerifyBanner = model.showVerificationBanner && Boolean(onVerifyWallet);

  return (
    <div className="space-y-4">
      {/* Block 0: Overview-only wallet verification banner (Part 4.7 / 5.1) */}
      {showVerifyBanner && onVerifyWallet && (
        <section
          data-testid="overview-account-alerts"
          aria-label="Wallet verification required"
        >
          <div
            data-testid="overview-alert-verify-wallet"
            className={`rounded-xl bg-ink-850 border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-none ${
              verificationError ? 'border-status-error/60' : 'border-mint-500/45'
            }`}
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 ${
                  verificationError
                    ? 'bg-status-error/10 border-status-error/40 text-status-error'
                    : 'bg-ink-800 border-ink-600 text-mint-400'
                }`}
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="font-sans text-xs font-semibold uppercase tracking-wide text-tl-primary">
                  {verificationError ? 'Verification Incomplete' : 'Wallet Signature Required'}
                </div>
                <p className="font-sans text-xs text-tl-secondary leading-snug">
                  Sign a one-time verification message in {shortAddress} to load gated Alpha calls and confirm stakes.
                </p>
                {verificationError && (
                  <p
                    data-testid="overview-verification-error"
                    role="alert"
                    className="font-mono text-xs text-status-error font-semibold pt-1"
                  >
                    {verificationError}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                theme="ink"
                variant="primary"
                size="sm"
                data-testid="overview-verify-wallet-btn"
                disabled={isVerifying}
                loading={isVerifying}
                onClick={onVerifyWallet}
                className="uppercase tracking-wide shrink-0"
              >
                {verificationError ? 'Retry' : 'Verify Wallet'}
              </Button>
              <button
                type="button"
                data-testid="dismiss-verification-banner"
                aria-label="Dismiss verification banner"
                onClick={handleDismissVerify}
                className="h-10 w-10 rounded-lg border border-ink-600 bg-ink-800 hover:bg-ink-750 hover:border-mint-500 text-tl-secondary hover:text-tl-primary inline-flex items-center justify-center transition-colors tl-focus-ring"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Persistent Overview Blocks (Dynamic count: 1..3 per Part 2.7 & 5.1) */}
      <div
        data-testid="overview-persistent-blocks"
        data-block-count={model.persistentBlockCount}
        className="space-y-4"
      >
        {/* Block 1: Canonical Membership Status Strip */}
        <section
          data-testid="overview-block-membership"
          aria-label="Membership status"
          className="rounded-xl bg-ink-850 border border-ink-700 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-none"
        >
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-tl-secondary">
                <ShieldCheck className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
                <span>Membership Status</span>
              </span>
              {effectiveAuthSession.walletConnected && shortAddress && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-ink-800 border border-ink-600 font-mono text-[11px] text-tl-primary tabular-nums">
                  <Wallet className="w-3 h-3 text-mint-400" aria-hidden="true" />
                  <span>{shortAddress}</span>
                </span>
              )}
            </div>
            <h1
              data-testid="overview-membership-status"
              className="font-mono text-sm sm:text-base font-bold text-tl-primary tracking-wide uppercase tabular-nums"
            >
              {model.membershipLabel}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!effectiveAuthSession.walletConnected && onConnectWallet && (
              <Button
                type="button"
                theme="ink"
                variant="primary"
                size="sm"
                data-testid="overview-connect-wallet-btn"
                onClick={onConnectWallet}
                className="uppercase tracking-wide"
              >
                Connect Wallet
              </Button>
            )}

            {effectiveAuthSession.walletConnected &&
              effectiveAuthSession.cryptoVerified &&
              effectiveAuthSession.tier !== 'pro' &&
              onSelectTab && (
                <Button
                  type="button"
                  theme="ink"
                  variant="secondary"
                  size="sm"
                  data-testid="overview-stake-nav-btn"
                  onClick={() => onSelectTab('STAKE')}
                  className="font-mono uppercase tracking-wide"
                >
                  <span>View Stake</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              )}

            {BUY_LOCK ? (
              <LaunchLockedButton
                theme="ink"
                className="h-10 px-3.5 rounded-lg font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5"
              >
                <span>Buy $H42</span>
              </LaunchLockedButton>
            ) : (
              <a
                href={BUY_LINKS.pump}
                target="_blank"
                rel="noreferrer"
                className={getButtonClass({
                  theme: 'ink',
                  variant: 'secondary',
                  size: 'sm',
                  className: 'uppercase tracking-wide',
                })}
              >
                <span>Buy $H42</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        </section>

        {/* Block 2: Latest Alpha Teaser (Entitled OR concise unentitled availability notice; collapsed when empty) */}
        {(model.latestAlpha || model.showUnentitledAlphaTeaser) && (
          <section
            data-testid="overview-block-latest-alpha"
            aria-label="Latest Alpha teaser"
            className="rounded-xl bg-ink-850 border border-ink-700 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-none"
          >
            {model.latestAlpha ? (
              <>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-ink-800 border border-ink-600 font-mono text-[11px] font-semibold uppercase tracking-wide text-tl-primary">
                      {featuredIsMax ? (
                        <Zap className="w-3 h-3 text-tl-secondary" aria-hidden="true" />
                      ) : (
                        <Target className="w-3 h-3 text-tl-secondary" aria-hidden="true" />
                      )}
                      <span>{featuredIsMax ? 'Latest Max Alpha' : 'Latest Alpha'}</span>
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-ink-800 border border-ink-600 font-mono text-[11px] font-semibold uppercase text-tl-secondary">
                      {model.latestAlpha.chain}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-tl-tertiary tabular-nums">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>{formatAlphaPublishedTime(model.latestAlpha)}</span>
                    </span>
                  </div>
                  <div className="font-sans text-section-title text-tl-primary truncate">
                    {model.latestAlpha.ticker} — {model.latestAlpha.name}
                  </div>
                  <p className="font-sans text-research-body text-tl-secondary line-clamp-1">
                    {model.latestAlpha.summary}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    theme="ink"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const dest = featuredIsMax ? 'MAX_ALPHA' : 'ALPHA';
                      if (onOpenAlpha && model.latestAlpha) {
                        onOpenAlpha(model.latestAlpha, dest);
                      } else {
                        onSelectTab?.('ALPHA_FEED', dest);
                      }
                    }}
                    className="font-mono uppercase tracking-wide"
                  >
                    <span>{featuredIsMax ? 'Open Max Alpha' : 'Open Alpha Calls'}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </>
            ) : (
              <div
                data-testid="overview-latest-alpha-unentitled"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full"
              >
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-ink-800 border border-ink-600 font-mono text-[11px] font-semibold uppercase tracking-wide text-tl-primary">
                    <Target className="w-3 h-3 text-tl-secondary" aria-hidden="true" />
                    <span>Latest Alpha</span>
                  </span>
                  <p className="font-sans text-research-body text-tl-primary">
                    New research has been published.
                  </p>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Block 3: Raids Available Teaser (derived from live active eligible campaigns; neutral Ink D6 styling) */}
        {model.raidsTeaser && (
          <section
            data-testid="overview-block-raids-available"
            aria-label="Raids available teaser"
            className="rounded-xl bg-ink-850 border border-ink-700 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-none"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-ink-800 border border-ink-600 font-mono text-[11px] font-semibold uppercase tracking-wide text-tl-primary">
                  <Gift className="w-3 h-3 text-tl-secondary" aria-hidden="true" />
                  <span>Raids Available ({model.raidsTeaser.activeCount})</span>
                </span>
                <span className="font-mono text-xs font-semibold text-tl-primary tabular-nums">
                  Reward {formatTokenTicker(model.raidsTeaser.featuredRaid.rewardAmount)}
                </span>
                <span
                  data-testid="overview-raid-timing"
                  className="inline-flex items-center gap-1 font-mono text-xs text-tl-tertiary tabular-nums"
                >
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{formatRaidTiming(model.raidsTeaser.featuredRaid)}</span>
                </span>
              </div>
              <div className="font-sans text-section-title text-tl-primary truncate">
                {model.raidsTeaser.featuredRaid.title}
              </div>
              <p className="font-sans text-research-body text-tl-secondary line-clamp-1">
                {model.raidsTeaser.featuredRaid.description}
              </p>
            </div>

            <Link
              href="/dashboard?tab=RAIDS"
              onClick={(e) => {
                if (onSelectTab) {
                  e.preventDefault();
                  onSelectTab('RAIDS');
                }
              }}
              className={getButtonClass({
                theme: 'ink',
                variant: 'secondary',
                size: 'sm',
                className: 'font-mono uppercase tracking-wide shrink-0',
              })}
            >
              <span>Open Raids</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </section>
        )}
      </div>

      {/* Block 4: Optional Contextual Notice (real events only; sticky dismissal by event ID) */}
      {model.contextualNotice && (
        <section
          data-testid="overview-block-contextual-notice"
          data-event-id={model.contextualNotice.id}
          aria-label="Contextual notice"
          className={`rounded-xl bg-ink-850 border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-none ${
            model.contextualNotice.tone === 'amber'
              ? 'border-status-warning/50'
              : model.contextualNotice.tone === 'brand'
              ? 'border-mint-600/50'
              : 'border-ink-600'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-ink-800 border border-ink-600 flex items-center justify-center shrink-0">
              {model.contextualNotice.tone === 'amber' ? (
                <AlertTriangle className="w-4 h-4 text-status-warning" aria-hidden="true" />
              ) : model.contextualNotice.tone === 'brand' ? (
                <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 text-status-info" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="font-sans text-xs font-semibold uppercase tracking-wide text-tl-primary">
                {model.contextualNotice.title}
              </div>
              <p className="font-sans text-xs text-tl-secondary leading-snug">
                {model.contextualNotice.message}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {model.contextualNotice.actionLabel && model.contextualNotice.targetTab && (
              <Button
                type="button"
                theme="ink"
                variant="secondary"
                size="sm"
                onClick={() =>
                  onSelectTab?.(
                    model.contextualNotice!.targetTab!,
                    model.contextualNotice!.targetFeed
                  )
                }
                className="font-mono uppercase tracking-wide shrink-0"
              >
                {model.contextualNotice.actionLabel}
              </Button>
            )}
            <button
              type="button"
              data-testid="dismiss-contextual-notice"
              aria-label="Dismiss contextual notice"
              onClick={() => handleDismissContextualNotice(model.contextualNotice!.id)}
              className="h-10 w-10 rounded-lg border border-ink-600 bg-ink-800 hover:bg-ink-750 hover:border-mint-500 text-tl-secondary hover:text-tl-primary inline-flex items-center justify-center transition-colors tl-focus-ring shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
