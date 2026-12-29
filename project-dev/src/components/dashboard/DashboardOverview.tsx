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
import { OnboardingChecklist } from '@/components/dashboard/OnboardingChecklist';
import { ProProgressBar } from '@/components/dashboard/ProProgressBar';
import { useOptionalAccountDrawer } from '@/context/AccountDrawerContext';
import { GenesisContext, useOptionalVerificationDismissal } from '@/context/GenesisContext';
import { BUY_LINKS, BUY_LOCK } from '@/lib/config';
import { formatTokenTicker } from '@/lib/format-token-ticker';
import { DISCONNECTED_AUTH_SESSION, type AuthSessionState } from '@/lib/auth/sessionState';
import {
  buildOverviewModel,
  formatAlphaPublishedTime,
  formatMembershipCountdown,
  formatRaidTiming,
  getRaidParticipationLabel,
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
    tab:
      | 'ALPHA_FEED'
      | 'RAIDS'
      | 'STAKE'
      | 'SUBMIT_ALPHA'
      | 'REVIEW_QUEUE'
      | 'ALPHA'
      | 'SOCIAL'
      | 'MAX_ALPHA',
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
  const drawer = useOptionalAccountDrawer();
  const dismissalCtx = useOptionalVerificationDismissal();

  const contextAuthSession = genesis?.authSession;
  const resolvedWallet = walletAddress ?? genesis?.publicKeyBase58 ?? null;
  const resolvedHasExpiredStake =
    hasExpiredProStake ?? genesis?.hasExpiredProStake ?? false;
  const resolvedHasPublishedAlpha =
    hasPublishedAlpha ?? genesis?.hasPublishedAlpha ?? false;
  const legacySessionRejected = Boolean(genesis?.legacySessionRejected);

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
  const isVerifiedAdmin = Boolean(
    effectiveAuthSession.walletConnected &&
      effectiveAuthSession.cryptoVerified &&
      effectiveAuthSession.isAdmin
  );
  const isVerifiedEntitled =
    effectiveAuthSession.walletConnected &&
    effectiveAuthSession.cryptoVerified &&
    (effectiveAuthSession.tier === 'member' ||
      effectiveAuthSession.tier === 'pro' ||
      isVerifiedAdmin);
  const isVerifiedPro =
    effectiveAuthSession.walletConnected &&
    effectiveAuthSession.cryptoVerified &&
    effectiveAuthSession.tier === 'pro';
  const isPendingAdminWallet = Boolean(isAdmin || genesis?.isAdmin);
  const expiryCountdown = effectiveAuthSession.cryptoVerified
    ? formatMembershipCountdown(effectiveAuthSession.tierExpiresAt)
    : null;
  const showCompactOnboarding = Boolean(
    effectiveAuthSession.walletConnected &&
      resolvedWallet &&
      (drawer ? drawer.showGettingStartedTab && !drawer.onboardingDismissed : true)
  );
  const raidParticipation = model.raidsTeaser
    ? getRaidParticipationLabel(model.raidsTeaser.featuredRaid)
    : null;
  const pendingActivityCount = drawer
    ? drawer.actionableNotifications.filter((n) => !n.acknowledged).length
    : pendingSubmissionCount;

  const overviewPrimaryCta:
    | { label: string; kind: 'verify' | 'buy' | 'stake' | 'alpha' | 'max_alpha' | 'admin' }
    | null = !effectiveAuthSession.walletConnected
    ? null
    : !effectiveAuthSession.cryptoVerified
    ? onVerifyWallet
      ? { label: 'Verify Wallet', kind: 'verify' }
      : null
    : isVerifiedAdmin && effectiveAuthSession.tier !== 'pro' && onSelectTab
    ? { label: 'Open Admin Workspace', kind: 'admin' }
    : isVerifiedPro && onSelectTab
    ? { label: 'Open MAX Alpha', kind: 'max_alpha' }
    : effectiveAuthSession.tier === 'member' && onSelectTab
    ? { label: 'Explore Alpha Calls', kind: 'alpha' }
    : !BUY_LOCK
    ? { label: 'Acquire Access Token', kind: 'buy' }
    : onSelectTab
    ? { label: 'Stake for PRO', kind: 'stake' }
    : null;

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
            className={`bg-surface border rounded-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              verificationError
                ? 'border-status-error/30 border-l-[3px]'
                : 'border-accent border-l-[3px]'
            }`}
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div
                className={`w-9 h-9 rounded-input flex items-center justify-center shrink-0 ${
                  verificationError
                    ? 'bg-status-error/10 text-status-error'
                    : 'bg-graphite-850 text-mint-400'
                }`}
              >
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <div className="font-sans text-xs font-semibold uppercase tracking-wide text-text-primary">
                  {verificationError
                    ? 'Verification Incomplete'
                    : isVerifying
                      ? 'Verification In Progress'
                      : 'Wallet Signature Required'}
                </div>
                <p className="font-sans text-xs text-text-secondary leading-snug">
                  {legacySessionRejected
                    ? `Your previous session expired — sign a free, read-only message in ${shortAddress} to issue a fresh session.`
                    : isPendingAdminWallet
                    ? `Sign a free, read-only verification message in ${shortAddress} to authenticate Admin access for the Dashboard and Telegram. No token balance verification is required.`
                    : `Sign a free, read-only verification message in ${shortAddress} to check your qualifying balance and load gated research. Signing does not submit a transaction or transfer funds.`}
                </p>
                <div
                  data-testid="overview-verification-steps"
                  className="flex flex-wrap items-center gap-1.5 pt-0.5 font-mono text-[10px] text-text-secondary"
                >
                  <span className="px-1.5 py-0.5 rounded bg-mint-900/40 border border-mint-700 text-mint-300">
                    1. Wallet Connected
                  </span>
                  <span aria-hidden="true">→</span>
                  <span
                    className={`px-1.5 py-0.5 rounded border ${
                      isVerifying
                        ? 'bg-status-info/10 border-status-info/40 text-status-info'
                        : 'bg-graphite-850 border-default text-text-primary'
                    }`}
                  >
                    2.{' '}
                    {isVerifying
                      ? isPendingAdminWallet
                        ? 'Signing & Verifying Admin...'
                        : 'Signing & Checking Eligibility...'
                      : 'Sign Free Message'}
                  </span>
                  <span aria-hidden="true">→</span>
                  <span className="px-1.5 py-0.5 rounded bg-graphite-850 border border-default">
                    {isPendingAdminWallet
                      ? '3. Unlock Dashboard & Telegram Access'
                      : '3. Verify Eligibility & Unlock Access'}
                  </span>
                </div>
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
                className="h-10 w-10 rounded-input bg-transparent hover:bg-elevated text-text-secondary hover:text-text-primary inline-flex items-center justify-center transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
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
        {/* Block 1: Welcome, Personalized Account Summary & Compact Onboarding */}
        <section
          data-testid="overview-block-membership"
          aria-label="Membership status"
          className="bg-surface border border-default rounded-card p-5 space-y-4"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                {effectiveAuthSession.walletConnected && shortAddress && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300 tabular-nums">
                    <Wallet className="w-3 h-3 text-mint-400" aria-hidden="true" />
                    <span>{shortAddress}</span>
                  </span>
                )}
                <span
                  data-testid="overview-verification-pill"
                  className={`inline-flex items-center px-2 py-0.5 rounded-badge border font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${
                    !effectiveAuthSession.walletConnected
                      ? 'border-graphite-600 bg-graphite-750 text-text-secondary'
                      : effectiveAuthSession.cryptoVerified
                      ? 'border-mint-700 bg-mint-900/40 text-mint-300'
                      : 'border-status-warning/40 bg-status-warning/10 text-status-warning'
                  }`}
                >
                  {!effectiveAuthSession.walletConnected
                    ? 'GUEST'
                    : effectiveAuthSession.cryptoVerified
                    ? 'VERIFIED'
                    : 'UNVERIFIED'}
                </span>
                {isVerifiedAdmin && (
                  <span
                    data-testid="overview-admin-pill"
                    className="inline-flex items-center px-2 py-0.5 rounded-badge border border-graphite-600 bg-graphite-750 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary"
                  >
                    ADMIN
                  </span>
                )}
              </div>

              <h1
                data-testid="overview-membership-status"
                className="font-mono text-sm sm:text-base font-bold text-text-primary tracking-wide uppercase tabular-nums"
              >
                {model.membershipLabel}
              </h1>

              {effectiveAuthSession.walletConnected && effectiveAuthSession.cryptoVerified && (
                <div
                  data-testid="overview-account-details"
                  className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-text-secondary tabular-nums"
                >
                  <span>
                    Stake:{' '}
                    {effectiveAuthSession.stakedAmount && effectiveAuthSession.stakedAmount > 0
                      ? `${effectiveAuthSession.stakedAmount.toLocaleString()} Tokens`
                      : 'No active stake'}
                  </span>
                  {expiryCountdown && (
                    <span data-testid="overview-expiry-countdown">{expiryCountdown}</span>
                  )}
                  <span>
                    Telegram: {drawer?.telegramConnected || effectiveAuthSession.telegramConnected ? 'Connected' : 'Not linked'}
                  </span>
                </div>
              )}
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

              {overviewPrimaryCta && !showVerifyBanner && (
                overviewPrimaryCta.kind === 'buy' ? (
                  <a
                    href={BUY_LINKS.pump}
                    target="_blank"
                    rel="noreferrer"
                    data-testid="overview-primary-action"
                    className={getButtonClass({
                      theme: 'ink',
                      variant: 'primary',
                      size: 'sm',
                      className: 'uppercase tracking-wide',
                    })}
                  >
                    <span>{overviewPrimaryCta.label}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <Button
                    type="button"
                    theme="ink"
                    variant={showVerifyBanner ? 'secondary' : 'primary'}
                    size="sm"
                    data-testid="overview-primary-action"
                    onClick={() => {
                      if (overviewPrimaryCta.kind === 'verify') onVerifyWallet?.();
                      else if (overviewPrimaryCta.kind === 'admin') onSelectTab?.('REVIEW_QUEUE');
                      else if (overviewPrimaryCta.kind === 'max_alpha')
                        onSelectTab?.('ALPHA_FEED', 'MAX_ALPHA');
                      else if (overviewPrimaryCta.kind === 'alpha') {
                        drawer?.markAlphaExplored(resolvedWallet);
                        onSelectTab?.('ALPHA_FEED', 'ALPHA');
                      } else if (overviewPrimaryCta.kind === 'stake') {
                        onSelectTab?.('STAKE');
                      }
                    }}
                    className="uppercase tracking-wide"
                  >
                    <span>{overviewPrimaryCta.label}</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Button>
                )
              )}

              {effectiveAuthSession.walletConnected &&
                effectiveAuthSession.cryptoVerified &&
                effectiveAuthSession.tier === 'member' &&
                overviewPrimaryCta?.kind !== 'stake' &&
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
                    <span>Stake for PRO</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </Button>
                )}

              {BUY_LOCK ? (
                <LaunchLockedButton
                  theme="ink"
                  className="h-10 px-3.5 rounded-input font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5"
                >
                  <span>Token Pending Deployment</span>
                </LaunchLockedButton>
              ) : (
                overviewPrimaryCta?.kind !== 'buy' && (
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
                    <span>Acquire Access Token</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                )
              )}
            </div>
          </div>

          {genesis && effectiveAuthSession.walletConnected && effectiveAuthSession.cryptoVerified && !isVerifiedPro && !isVerifiedAdmin && (
            <ProProgressBar isPro={isVerifiedPro} className="p-4 bg-graphite-850" />
          )}

          {showCompactOnboarding && (
            <OnboardingChecklist
              compact
              walletAddress={resolvedWallet ?? undefined}
              isWalletConnected={effectiveAuthSession.walletConnected}
              isVerified={effectiveAuthSession.cryptoVerified}
              isUnlockedOverride={isVerifiedEntitled}
              telegramConnectedOverride={
                drawer?.telegramConnected ?? effectiveAuthSession.telegramConnected
              }
              onVerifyWallet={showVerifyBanner ? undefined : onVerifyWallet}
              onConnectTelegram={() => drawer?.openDrawer('NOTIFICATIONS')}
              onOpenStake={onSelectTab ? () => onSelectTab('STAKE') : undefined}
              onExploreCalls={() => {
                drawer?.markAlphaExplored(resolvedWallet);
                onSelectTab?.('ALPHA_FEED', 'ALPHA');
              }}
              onDismissComplete={() => drawer?.markOnboardingDismissed(resolvedWallet)}
            />
          )}
        </section>

        {/* Block 2: Latest Alpha Teaser (Entitled OR concise unentitled availability notice; collapsed when empty) */}
        {(model.latestAlpha || model.showUnentitledAlphaTeaser) && (
          <section
            data-testid="overview-block-latest-alpha"
            aria-label="Latest Alpha teaser"
            className="bg-surface border border-default rounded-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            {model.latestAlpha ? (
              <>
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
                      {featuredIsMax ? (
                        <Zap className="w-3 h-3 text-mint-300" aria-hidden="true" />
                      ) : (
                        <Target className="w-3 h-3 text-mint-300" aria-hidden="true" />
                      )}
                      <span>{featuredIsMax ? 'Latest Max Alpha' : 'Latest Alpha'}</span>
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-badge border border-graphite-600 bg-graphite-750 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                      {model.latestAlpha.chain}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-xs text-text-tertiary tabular-nums">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>{formatAlphaPublishedTime(model.latestAlpha)}</span>
                    </span>
                  </div>
                  <div className="font-sans text-section-title text-text-primary truncate">
                    {model.latestAlpha.ticker} — {model.latestAlpha.name}
                  </div>
                  <p className="font-sans text-research-body text-text-secondary line-clamp-1">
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
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
                    <Target className="w-3 h-3 text-mint-300" aria-hidden="true" />
                    <span>Latest Alpha</span>
                  </span>
                  <p className="font-sans text-research-body text-text-primary">
                    New research has been published.
                  </p>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Block 3: Raids Available Teaser (derived from live active eligible campaigns; neutral Graphite × Mint styling) */}
        {model.raidsTeaser && (
          <section
            data-testid="overview-block-raids-available"
            aria-label="Raids available teaser"
            className="bg-surface border border-default rounded-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center px-2 py-0.5 rounded-badge border border-graphite-600 bg-graphite-750 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                  Raids Available ({model.raidsTeaser.activeCount})
                </span>
                {raidParticipation && (
                  <span
                    data-testid="overview-raid-participation"
                    className={`inline-flex items-center px-2 py-0.5 rounded-badge border font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${
                      raidParticipation === 'APPROVED'
                        ? 'border-mint-700 bg-mint-900/40 text-mint-300'
                        : raidParticipation === 'PENDING REVIEW'
                        ? 'border-status-warning/40 bg-status-warning/10 text-status-warning'
                        : raidParticipation === 'REJECTED'
                        ? 'border-status-error/40 bg-status-error/10 text-status-error'
                        : 'border-graphite-600 bg-graphite-750 text-text-secondary'
                    }`}
                  >
                    {raidParticipation}
                  </span>
                )}
                <span className="font-mono text-xs font-semibold text-text-primary tabular-nums">
                  Reward {formatTokenTicker(model.raidsTeaser.featuredRaid.rewardAmount)}
                </span>
                <span
                  data-testid="overview-raid-timing"
                  className="inline-flex items-center gap-1 font-mono text-xs text-text-tertiary tabular-nums"
                >
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{formatRaidTiming(model.raidsTeaser.featuredRaid)}</span>
                </span>
              </div>
              <div className="font-sans text-section-title text-text-primary truncate">
                {model.raidsTeaser.featuredRaid.title}
              </div>
              <p className="font-sans text-research-body text-text-secondary line-clamp-1">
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

      {/* Block 4: Optional Contextual Notice & Activity Summary */}
      {model.contextualNotice ? (
        <section
          data-testid="overview-block-contextual-notice"
          data-event-id={model.contextualNotice.id}
          aria-label="Contextual notice"
          className="bg-surface border border-default rounded-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-input bg-graphite-850 flex items-center justify-center shrink-0">
              {model.contextualNotice.tone === 'amber' ? (
                <AlertTriangle className="w-4 h-4 text-status-warning" aria-hidden="true" />
              ) : model.contextualNotice.tone === 'brand' ? (
                <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4 text-status-info" aria-hidden="true" />
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="font-sans text-xs font-semibold uppercase tracking-wide text-text-primary">
                {model.contextualNotice.title}
              </div>
              <p className="font-sans text-xs text-text-secondary leading-snug">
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
              className="h-10 w-10 rounded-input bg-transparent hover:bg-elevated text-text-secondary hover:text-text-primary inline-flex items-center justify-center transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </section>
      ) : (
        pendingActivityCount > 0 &&
        drawer && (
          <section
            data-testid="overview-activity-summary"
            aria-label="Account activity summary"
            className="bg-surface border border-default rounded-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="font-mono text-xs text-text-secondary">
              {pendingActivityCount} unacknowledged account{' '}
              {pendingActivityCount === 1 ? 'notification' : 'notifications'} in History.
            </div>
            <Button
              type="button"
              theme="ink"
              variant="secondary"
              size="sm"
              onClick={() => drawer.openDrawer('HISTORY')}
              className="font-mono text-xs uppercase tracking-wide shrink-0"
            >
              Review Activity
            </Button>
          </section>
        )
      )}
    </div>
  );
};
