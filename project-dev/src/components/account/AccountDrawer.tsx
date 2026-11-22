'use client';

import React, { useEffect, useState } from 'react';
import {
  DASHBOARD_TAB_EVENT,
  useDashboardNavigation,
} from '@/components/dashboard/DashboardNavigationContext';
import {
  Bell,
  Bookmark,
  CheckCircle2,
  Circle,
  History,
  LogOut,
  Rocket,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useGenesisBalance } from '@/context/GenesisContext';
import {
  useOptionalAccountDrawer,
  type AccountDrawerTab,
} from '@/context/AccountDrawerContext';
import { formatMembershipStripLabel } from '@/lib/auth/sessionState';
import { Button } from '@/components/ui/Button';
import { MyPinnedPosts } from '@/components/dashboard/MyPinnedPosts';
import { UserCallHistoryPanel } from '@/components/dashboard/UserCallHistoryPanel';
import { WeeklyPerformanceDigest } from '@/components/dashboard/WeeklyPerformanceDigest';
import { TelegramVerificationCard } from '@/components/telegram/TelegramVerificationCard';
import { ProProgressBar } from '@/components/dashboard/ProProgressBar';
import { OnboardingChecklist } from '@/components/dashboard/OnboardingChecklist';
import type { AlphaItem, Campaign, FavoritePostKind } from '@/lib/types';

export interface AccountDrawerProps {
  campaignsOverride?: Campaign[];
  onNavigateWorkspace?: (
    workspace: 'OVERVIEW' | 'ALPHA_FEED' | 'RAIDS' | 'STAKE' | 'REVIEW_QUEUE' | 'SUBMIT_ALPHA',
    feed?: 'ALPHA' | 'MAX_ALPHA'
  ) => void;
}

export const AccountDrawer: React.FC<AccountDrawerProps> = ({
  campaignsOverride,
  onNavigateWorkspace,
}) => {
  const drawer = useOptionalAccountDrawer();
  const genesis = useGenesisBalance();
  const navCtx = useDashboardNavigation();

  const {
    authSession,
    hasExpiredProStake,
    connected,
    publicKeyBase58,
    shortAddress,
    isAdmin,
    isUnlocked,
    alphas,
    favorites = [],
    toggleFavorite,
    portfolio,
    boundEvmAddress,
    setBoundEvmAddress,
    connectWallet,
    switchWallet,
    disconnectDemoOrWallet,
  } = genesis;

  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [evmDraft, setEvmDraft] = useState<string | null>(null);
  const [evmMessage, setEvmMessage] = useState<string | null>(null);

  const effectiveCampaigns = campaignsOverride ?? campaigns;
  const effectiveEvmDraft = evmDraft ?? boundEvmAddress ?? '';

  useEffect(() => {
    if (campaignsOverride || !drawer?.isOpen) return;
    let active = true;
    const url = publicKeyBase58
      ? `/api/campaigns?wallet=${encodeURIComponent(publicKeyBase58)}`
      : '/api/campaigns';
    fetch(url, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.ok && Array.isArray(json.campaigns)) {
          setCampaigns(json.campaigns);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [campaignsOverride, drawer?.isOpen, publicKeyBase58]);

  useEffect(() => {
    if (!drawer?.isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        drawer.closeDrawer();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawer]);

  if (!drawer || !drawer.isOpen) {
    return null;
  }

  const isPro =
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    authSession.tier === 'pro';
  const isMember =
    !isPro &&
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    authSession.tier === 'member';
  const membershipTier: 'FREE' | 'MEMBER' | 'PRO' = isPro
    ? 'PRO'
    : isMember
      ? 'MEMBER'
      : 'FREE';

  const needsVerification = Boolean(
    authSession.walletConnected && !authSession.cryptoVerified
  );
  const membershipLabel = formatMembershipStripLabel(authSession, {
    hasExpiredProStake,
  });

  const navigateTo = (
    ws: 'OVERVIEW' | 'ALPHA_FEED' | 'RAIDS' | 'STAKE' | 'REVIEW_QUEUE' | 'SUBMIT_ALPHA',
    feed?: 'ALPHA' | 'MAX_ALPHA'
  ) => {
    drawer.closeDrawer();
    if (onNavigateWorkspace) {
      onNavigateWorkspace(ws, feed);
      return;
    }
    if (navCtx) {
      navCtx.selectWorkspace(ws, feed);
      return;
    }
    if (typeof window !== 'undefined') {
      const targetHref =
        ws === 'OVERVIEW'
          ? '/dashboard'
          : ws === 'ALPHA_FEED'
          ? `/dashboard?tab=ALPHA_FEED&feed=${feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA'}`
          : `/dashboard?tab=${ws}`;
      if (window.location.pathname === '/dashboard') {
        const targetUrl = new URL(targetHref, window.location.origin);
        window.history.pushState({ tab: ws, ...(feed ? { feed } : {}) }, '', targetUrl.toString());
        window.dispatchEvent(new Event(DASHBOARD_TAB_EVENT));
        if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: 'auto' });
      } else {
        window.location.assign(targetHref);
      }
    }
  };

  const handleSaveEvm = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = setBoundEvmAddress(effectiveEvmDraft.trim());
    setEvmMessage(
      ok
        ? 'EVM address bound locally.'
        : 'Invalid EVM address: must start with 0x followed by 40 hex characters.'
    );
  };

  const tabs: Array<{
    id: AccountDrawerTab;
    label: string;
    testId: string;
    icon: React.ElementType;
    badge?: number;
  }> = [
    { id: 'CONTENT', label: 'Content', testId: 'drawer-tab-content', icon: Bookmark },
    {
      id: 'HISTORY',
      label: 'History',
      testId: 'drawer-tab-history',
      icon: History,
      badge: drawer.actionableNotifications.filter((n) => !n.acknowledged).length || undefined,
    },
    { id: 'NOTIFICATIONS', label: 'Notifications', testId: 'drawer-tab-notifications', icon: Bell },
    { id: 'WALLET', label: 'Wallet', testId: 'drawer-tab-wallet', icon: Wallet },
    ...(drawer.showGettingStartedTab
      ? [
          {
            id: 'GETTING_STARTED' as const,
            label: 'Getting Started',
            testId: 'drawer-tab-getting-started',
            icon: Rocket,
          },
        ]
      : []),
  ];

  const resolvedTierIdForDigest = isPro ? 'PRO' : isMember ? 'LAB_MEMBER' : 'LOCKED';

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-testid="account-drawer-backdrop"
        onClick={drawer.closeDrawer}
        className="fixed inset-0 bg-canvas/75 backdrop-blur-xs"
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Account Drawer"
        data-testid="account-drawer"
        className="relative z-10 w-full max-w-xl h-full bg-canvas border-l border-border-default flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-border-default bg-surface flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-brand">
              Account Drawer
            </div>
            <div className="font-mono text-xs font-bold text-white truncate tnum">
              {authSession.walletConnected && shortAddress
                ? shortAddress
                : 'Guest Session'}
            </div>
            <div
              data-testid="drawer-membership-strip"
              className="font-mono text-[11px] font-bold text-muted uppercase truncate"
            >
              {membershipLabel}
            </div>
          </div>

          <button
            type="button"
            data-testid="close-account-drawer"
            aria-label="Close Account Drawer"
            onClick={drawer.closeDrawer}
            className="h-9 w-9 rounded-lg border border-border-default bg-surface-card hover:bg-surface-3 text-muted hover:text-white inline-flex items-center justify-center transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Optional dismissible first-open helper (Amendment 04 §5.3) */}
        {drawer.showFirstOpenHelper && (
          <div
            data-testid="drawer-first-open-helper"
            className="mx-5 mt-3 px-3.5 py-2.5 rounded-lg bg-brand-bg border border-brand-border flex items-center justify-between gap-2"
          >
            <span className="font-sans text-xs text-white">
              Your account settings, wallet, and Telegram are here.
            </span>
            <button
              type="button"
              data-testid="dismiss-first-open-helper"
              aria-label="Dismiss helper"
              onClick={drawer.dismissFirstOpenHelper}
              className="text-muted hover:text-white p-1 rounded"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Five-tab bar */}
        <div
          role="tablist"
          aria-label="Account drawer sections"
          className="px-4 sm:px-5 pt-3 pb-2 border-b border-border-default flex items-center gap-1 overflow-x-auto bg-surface/60"
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = drawer.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                data-testid={tab.testId}
                aria-selected={selected}
                onClick={() => drawer.setActiveTab(tab.id)}
                className={`h-8 px-2.5 rounded-lg border font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 whitespace-nowrap transition-colors shrink-0 ${
                  selected
                    ? 'bg-brand-bg border-brand text-brand'
                    : 'bg-surface-card border-border-default text-muted hover:text-white hover:border-brand/50'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-brand text-canvas text-[10px] font-black leading-none">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {drawer.activeTab === 'CONTENT' && (
            <div data-testid="drawer-panel-content" className="space-y-4">
              <MyPinnedPosts
                favorites={favorites}
                alphas={alphas}
                campaigns={effectiveCampaigns}
                membershipTier={membershipTier}
                isAdmin={authSession.cryptoVerified && (authSession.isAdmin || isAdmin)}
                onOpenAlpha={(_coin: AlphaItem, destination) => {
                  navigateTo('ALPHA_FEED', destination);
                }}
                onOpenRaid={() => {
                  navigateTo('RAIDS');
                }}
                onUnpin={(kind: FavoritePostKind, id: string) => {
                  toggleFavorite?.(kind, id);
                }}
                onBrowseWorkspace={(ws) => {
                  if (ws === 'SOCIAL' || ws === 'RAIDS') navigateTo('RAIDS');
                  else if (ws === 'MAX_ALPHA') navigateTo('ALPHA_FEED', 'MAX_ALPHA');
                  else navigateTo('ALPHA_FEED', 'ALPHA');
                }}
              />
            </div>
          )}

          {drawer.activeTab === 'HISTORY' && (
            <div data-testid="drawer-panel-history" className="space-y-4">
              {drawer.actionableNotifications.length > 0 && (
                <section
                  data-testid="drawer-submission-notifications"
                  className="rounded-xl bg-surface border border-brand/40 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-xs font-bold uppercase text-brand">
                      Submission Status Updates
                    </div>
                    {drawer.hasPendingSubmissionNotification && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        data-testid="acknowledge-submission-notifications"
                        onClick={drawer.acknowledgeSubmissionNotifications}
                        className="h-7 px-2.5 text-[11px] font-mono text-muted hover:text-white"
                      >
                        Mark reviewed
                      </Button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {drawer.actionableNotifications.map((notif) => (
                      <div
                        key={notif.id}
                        className="p-2.5 rounded-lg bg-surface-card border border-border-default flex items-center justify-between gap-2 text-xs font-mono"
                      >
                        <div className="min-w-0">
                          <div className="font-sans font-bold text-white truncate">
                            {notif.campaignTitle}
                          </div>
                          <div className="text-[11px] text-muted">
                            Status: <strong className="text-brand">{notif.status}</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateTo('RAIDS')}
                          className="text-[11px] font-bold text-brand hover:underline shrink-0"
                        >
                          View Raid →
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <UserCallHistoryPanel
                portfolio={portfolio}
                connected={connected}
                onExploreAlpha={isUnlocked ? () => navigateTo('ALPHA_FEED', 'ALPHA') : undefined}
              />

              <WeeklyPerformanceDigest
                tierId={resolvedTierIdForDigest}
                isUnlocked={isUnlocked}
              />
            </div>
          )}

          {drawer.activeTab === 'NOTIFICATIONS' && (
            <div data-testid="drawer-panel-notifications" className="space-y-4">
              {needsVerification && (
                <div className="rounded-xl bg-surface border border-border-default p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="font-sans text-xs text-muted">
                    Verify your wallet on Overview first to connect or manage Telegram alerts.
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('OVERVIEW')}
                    className="font-mono text-xs font-bold text-brand hover:underline shrink-0 text-left"
                  >
                    Go to Overview →
                  </button>
                </div>
              )}

              <TelegramVerificationCard
                connected={connected}
                isPro={isPro}
                isVerified={authSession.cryptoVerified}
                needsVerification={needsVerification}
                hideVerifyButton
                walletAddress={publicKeyBase58}
                onConnectWallet={connectWallet}
                onStatusChange={(linked) => drawer.setTelegramConnected(linked)}
              />
            </div>
          )}

          {drawer.activeTab === 'WALLET' && (
            <div data-testid="drawer-panel-wallet" className="space-y-4">
              <section className="rounded-xl bg-surface border border-border-default p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono text-xs font-bold uppercase text-white">
                    Wallet &amp; Session Status
                  </div>
                  <span className="font-mono text-[11px] font-bold uppercase text-brand">
                    {authSession.cryptoVerified ? 'Server Verified' : connected ? 'Unverified' : 'Guest'}
                  </span>
                </div>

                <div className="font-mono text-xs text-muted break-all">
                  {authSession.walletConnected && publicKeyBase58
                    ? publicKeyBase58
                    : 'No Solana wallet connected.'}
                </div>

                {authSession.expiresAt && (
                  <div className="font-mono text-[11px] text-dim">
                    Session expires: {new Date(authSession.expiresAt).toLocaleString()}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!connected ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        drawer.closeDrawer();
                        connectWallet();
                      }}
                    >
                      <Wallet className="w-3.5 h-3.5 mr-1.5" />
                      Connect Wallet
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => switchWallet()}
                      >
                        Switch Wallet
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void disconnectDemoOrWallet()}
                        className="text-muted hover:text-danger"
                      >
                        <LogOut className="w-3.5 h-3.5 mr-1.5" />
                        Disconnect
                      </Button>
                    </>
                  )}
                </div>
              </section>

              <section
                data-testid="drawer-evm-binding"
                className="rounded-xl bg-surface border border-border-default p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-sans text-sm font-extrabold text-white">
                    Multi-Chain EVM Binding
                  </h3>
                  <span className="font-mono text-[11px] text-dim uppercase">
                    {boundEvmAddress ? 'EVM MAPPED' : 'OPTIONAL'}
                  </span>
                </div>
                <p className="font-sans text-xs text-muted leading-relaxed">
                  Optionally bind a 0x EVM address for ETH, Base, BSC, and AVAX call notifications.
                </p>

                {!boundEvmAddress ? (
                  <form onSubmit={handleSaveEvm} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={effectiveEvmDraft}
                      onChange={(e) => setEvmDraft(e.target.value)}
                      placeholder="0x... (EVM address)"
                      className="flex-1 h-9 px-3 rounded-lg bg-surface-card border border-border-default font-mono text-xs text-white placeholder:text-dim focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    />
                    <Button type="submit" variant="secondary" size="sm" className="h-9 px-4 shrink-0">
                      MAP 0x
                    </Button>
                  </form>
                ) : (
                  <div className="flex items-center justify-between w-full px-3 py-2 rounded-lg bg-brand-bg border border-brand-border font-mono text-xs">
                    <span className="text-white truncate">{boundEvmAddress}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setBoundEvmAddress('');
                        setEvmDraft(null);
                        setEvmMessage(null);
                      }}
                      className="text-muted hover:text-danger ml-2 text-xs underline shrink-0"
                    >
                      Change
                    </button>
                  </div>
                )}
                {evmMessage && (
                  <p className="font-mono text-[11px] text-muted">{evmMessage}</p>
                )}
              </section>

              <ProProgressBar isPro={isPro} />
            </div>
          )}

          {drawer.activeTab === 'GETTING_STARTED' && drawer.showGettingStartedTab && (
            <div data-testid="drawer-panel-getting-started" className="space-y-4">
              <section className="rounded-xl bg-surface border border-border-default p-4 space-y-2.5">
                <div className="font-mono text-xs font-bold uppercase text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-brand" />
                  <span>Setup Requirements</span>
                </div>
                <ul className="space-y-2 font-mono text-xs">
                  <li className="flex items-center gap-2 text-muted">
                    {authSession.walletConnected ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-brand shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-dim shrink-0" />
                    )}
                    <span>1. Solana wallet connected</span>
                  </li>
                  <li className="flex items-center gap-2 text-muted">
                    {authSession.cryptoVerified ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-brand shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-dim shrink-0" />
                    )}
                    <span>
                      2. Wallet verified via Overview{' '}
                      {!authSession.cryptoVerified && (
                        <button
                          type="button"
                          onClick={() => navigateTo('OVERVIEW')}
                          className="text-brand underline ml-1"
                        >
                          Open Overview
                        </button>
                      )}
                    </span>
                  </li>
                  <li className="flex items-center gap-2 text-muted">
                    {drawer.telegramConnected ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-brand shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-dim shrink-0" />
                    )}
                    <span>
                      3. Telegram connected{' '}
                      {!drawer.telegramConnected && (
                        <button
                          type="button"
                          onClick={() => drawer.setActiveTab('NOTIFICATIONS')}
                          className="text-brand underline ml-1"
                        >
                          Open Notifications
                        </button>
                      )}
                    </span>
                  </li>
                  <li className="flex items-center gap-2 text-muted">
                    {drawer.onboardingDismissed ||
                    (authSession.cryptoVerified && authSession.tier === 'pro') ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-brand shrink-0" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-dim shrink-0" />
                    )}
                    <span>4. Onboarding completed or dismissed</span>
                  </li>
                </ul>
              </section>

              <OnboardingChecklist
                walletAddress={publicKeyBase58 ?? undefined}
                isWalletConnected={connected}
                isUnlockedOverride={isUnlocked}
                onDismissComplete={() => drawer.markOnboardingDismissed(publicKeyBase58)}
                onExploreCalls={() => navigateTo('ALPHA_FEED', 'ALPHA')}
              />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
