'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowUpRight,
  Gift,
  KeyRound,
  ShieldCheck,
  Sparkles,
  Target,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LaunchLockedButton } from '@/components/LaunchLockedButton';
import { GenesisContext, useOptionalVerificationDismissal } from '@/context/GenesisContext';
import { BUY_LINKS, BUY_LOCK } from '@/lib/config';
import { formatTokenTicker } from '@/lib/format-token-ticker';
import { DISCONNECTED_AUTH_SESSION, type AuthSessionState } from '@/lib/auth/sessionState';
import { buildOverviewModel, type OverviewContextualNotice } from '@/lib/dashboard/overviewModel';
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
  pendingSubmissionCount?: number;
  customNotice?: OverviewContextualNotice | null;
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
  onSelectTab?: (tab: 'ALPHA_FEED' | 'RAIDS' | 'STAKE' | 'ALPHA' | 'SOCIAL' | 'MAX_ALPHA', feed?: 'ALPHA' | 'MAX_ALPHA') => void;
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
  pendingSubmissionCount = 0,
  customNotice = null,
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

  const resolvedWallet = walletAddress ?? genesis?.publicKeyBase58 ?? null;
  const resolvedHasExpiredStake =
    hasExpiredProStake ?? genesis?.hasExpiredProStake ?? false;

  const effectiveAuthSession: AuthSessionState = useMemo(() => {
    if (authSessionProp) return authSessionProp;
    if (genesis?.authSession) return genesis.authSession;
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
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: null,
    };
  }, [
    authSessionProp,
    connected,
    genesis?.authSession,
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
        alphas,
        campaigns,
        pendingSubmissionCount,
        customNotice,
      }),
    [
      effectiveAuthSession,
      resolvedHasExpiredStake,
      isDismissed,
      alphas,
      campaigns,
      pendingSubmissionCount,
      customNotice,
    ]
  );

  const handleDismissVerify = () => {
    if (onDismissVerification) {
      onDismissVerification();
    } else if (resolvedWallet) {
      dismissalCtx?.dismissWallet(resolvedWallet);
    }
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
      {/* Block 0: Overview-only wallet verification banner (Amendment 04 §§3, 5, 7.1, 7.3) */}
      {showVerifyBanner && onVerifyWallet && (
        <section
          data-testid="overview-account-alerts"
          aria-label="Wallet verification required"
        >
          <div
            data-testid="overview-alert-verify-wallet"
            className={`rounded-xl bg-surface border p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              verificationError ? 'border-danger/60' : 'border-brand/60'
            }`}
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                  verificationError
                    ? 'bg-danger/10 border-danger/40 text-danger'
                    : 'bg-brand-bg border-brand-border text-brand'
                }`}
              >
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="font-sans text-xs font-black uppercase tracking-wide text-white">
                  {verificationError ? 'Verification Incomplete' : 'Wallet Signature Required'}
                </div>
                <p className="font-sans text-xs text-muted leading-snug">
                  Sign a one-time verification message in {shortAddress} to load gated Alpha calls and confirm stakes.
                </p>
                {verificationError && (
                  <p
                    data-testid="overview-verification-error"
                    role="alert"
                    className="font-mono text-xs text-danger font-semibold pt-1"
                  >
                    {verificationError}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                data-testid="overview-verify-wallet-btn"
                variant="primary"
                size="sm"
                disabled={isVerifying}
                loading={isVerifying}
                onClick={onVerifyWallet}
                className="h-9 px-4 text-xs font-black uppercase shrink-0"
              >
                {verificationError ? 'Retry' : 'Verify Wallet'}
              </Button>
              <button
                type="button"
                data-testid="dismiss-verification-banner"
                aria-label="Dismiss verification banner"
                onClick={handleDismissVerify}
                className="h-9 w-9 rounded-lg border border-border-default bg-surface-card hover:bg-surface-3 text-muted hover:text-white inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Persistent Overview Blocks (Dynamic count: 1..3 per Amendment 04 §7.3) */}
      <div
        data-testid="overview-persistent-blocks"
        data-block-count={model.persistentBlockCount}
        className="space-y-4"
      >
        {/* Block 1: Canonical Membership Status Strip (Amendment 04 §9) */}
        <section
          data-testid="overview-block-membership"
          aria-label="Membership status"
          className="rounded-xl bg-surface border border-border-default p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
        >
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-muted">
                <ShieldCheck className="w-3.5 h-3.5 text-brand" />
                <span>Membership Status</span>
              </span>
              {effectiveAuthSession.walletConnected && shortAddress && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-surface-card border border-border-default font-mono text-[11px] text-white tnum">
                  <Wallet className="w-3 h-3 text-brand" />
                  <span>{shortAddress}</span>
                </span>
              )}
            </div>
            <h1
              data-testid="overview-membership-status"
              className="font-mono text-sm sm:text-base font-black text-white tracking-wide uppercase"
            >
              {model.membershipLabel}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!effectiveAuthSession.walletConnected && onConnectWallet && (
              <Button
                type="button"
                data-testid="overview-connect-wallet-btn"
                variant="primary"
                size="sm"
                onClick={onConnectWallet}
                className="h-9 px-4 text-xs font-black uppercase"
              >
                Connect Wallet
              </Button>
            )}

            {effectiveAuthSession.walletConnected &&
              effectiveAuthSession.tier !== 'pro' &&
              onSelectTab && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => onSelectTab('STAKE')}
                  className="h-9 px-3.5 font-mono text-xs font-bold uppercase gap-1.5"
                >
                  <span>Upgrade on Stake</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Button>
              )}

            {BUY_LOCK ? (
              <LaunchLockedButton className="h-9 px-3.5 rounded-lg font-sans text-xs font-black uppercase inline-flex items-center gap-1.5">
                <span>Buy $H42</span>
              </LaunchLockedButton>
            ) : (
              <a
                href={BUY_LINKS.pump}
                target="_blank"
                rel="noreferrer"
                className="h-9 px-3.5 rounded-lg bg-brand hover:bg-brand-bright text-canvas font-sans text-xs font-black uppercase inline-flex items-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                <span>Buy $H42</span>
                <ArrowUpRight className="w-3.5 h-3.5 stroke-[2.5]" />
              </a>
            )}
          </div>
        </section>

        {/* Block 2: Latest Alpha Teaser (strictly scoped by server-verified entitlement) */}
        {model.latestAlpha && (
          <section
            data-testid="overview-block-latest-alpha"
            aria-label="Latest Alpha teaser"
            className="rounded-xl bg-surface border border-border-default p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-brand-bg border border-brand-border font-mono text-[10px] font-black uppercase text-brand">
                  <Target className="w-3 h-3" />
                  <span>{featuredIsMax ? 'Latest Max Alpha' : 'Latest Alpha'}</span>
                </span>
                <span className="font-mono text-[11px] font-bold text-muted uppercase">
                  {model.latestAlpha.chain} · {model.latestAlpha.statusLabel}
                </span>
              </div>
              <div className="font-sans text-base font-extrabold text-white truncate">
                {model.latestAlpha.ticker} — {model.latestAlpha.name}
              </div>
              <p className="font-mono text-xs text-muted truncate tnum">
                Entry {model.latestAlpha.entryMarketCap} · Current {model.latestAlpha.marketCap} ·{' '}
                {model.latestAlpha.riskRewardRatio}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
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
                className="h-9 px-4 font-mono text-xs font-bold uppercase gap-1.5"
              >
                <span>{featuredIsMax ? 'Open Max Alpha' : 'Open Alpha Calls'}</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Button>
            </div>
          </section>
        )}

        {/* Block 3: Raids Available Teaser (derived from live active eligible campaigns) */}
        {model.raidsTeaser && (
          <section
            data-testid="overview-block-raids-available"
            aria-label="Raids available teaser"
            className="rounded-xl bg-surface border border-raid-border/60 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-raid-bg border border-raid-border font-mono text-[10px] font-black uppercase text-raid-primary">
                  <Gift className="w-3 h-3" />
                  <span>Raids Available ({model.raidsTeaser.activeCount})</span>
                </span>
                <span className="font-mono text-[11px] font-bold text-brand uppercase">
                  Reward {formatTokenTicker(model.raidsTeaser.featuredRaid.rewardAmount)}
                </span>
              </div>
              <div className="font-sans text-base font-extrabold text-white truncate">
                {model.raidsTeaser.featuredRaid.title}
              </div>
              <p className="font-sans text-xs text-muted line-clamp-1">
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
              className="h-9 px-4 rounded-lg bg-ink-850 hover:bg-ink-800 border border-ink-600 text-tl-primary font-mono text-xs font-bold uppercase inline-flex items-center gap-1.5 shrink-0 tl-focus-ring"
            >
              <span>Open Raids</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </section>
        )}
      </div>

      {/* Block 4: Optional Contextual Notice (always renders below Block 3; never counted in 1..3 persistent blocks) */}
      {model.contextualNotice && (
        <section
          data-testid="overview-block-contextual-notice"
          aria-label="Contextual notice"
          className={`rounded-xl bg-surface border p-3.5 sm:px-4 sm:py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            model.contextualNotice.tone === 'amber'
              ? 'border-amber/50'
              : model.contextualNotice.tone === 'brand'
              ? 'border-brand/50'
              : 'border-border-default'
          }`}
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-surface-card border border-border-default flex items-center justify-center shrink-0 text-muted">
              {model.contextualNotice.tone === 'amber' ? (
                <AlertTriangle className="w-4 h-4 text-amber" />
              ) : (
                <Sparkles className="w-4 h-4 text-brand" />
              )}
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="font-sans text-xs font-bold text-white uppercase tracking-wide">
                {model.contextualNotice.title}
              </div>
              <p className="font-sans text-xs text-muted leading-snug">
                {model.contextualNotice.message}
              </p>
            </div>
          </div>

          {model.contextualNotice.actionLabel && model.contextualNotice.targetTab && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onSelectTab?.(model.contextualNotice!.targetTab!)}
              className="h-8 px-3 font-mono text-xs font-bold uppercase shrink-0"
            >
              {model.contextualNotice.actionLabel}
            </Button>
          )}
        </section>
      )}
    </div>
  );
};
