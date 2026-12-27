'use client';

import React, { useEffect, useRef, useState } from 'react';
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
import { handleFocusTrapKeyDown } from '@/lib/ui/focusTrap';
import { INK_INPUT_RECIPES } from '@/lib/theme/inkTokens';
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
    pendingLogout,
    logoutError,
    retryPendingLogout,
  } = genesis;

  const [campaignsState, setCampaignsState] = useState<{
    wallet: string | null;
    items: Campaign[];
  }>({ wallet: publicKeyBase58, items: [] });
  const [evmState, setEvmState] = useState<{
    wallet: string | null;
    draft: string | null;
    message: string | null;
  }>({ wallet: publicKeyBase58, draft: null, message: null });

  const drawerRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const tabRefs = useRef<Partial<Record<AccountDrawerTab, HTMLButtonElement | null>>>({});
  const wasOpenRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const campaignsWalletRef = useRef<string | null>(publicKeyBase58);
  useEffect(() => {
    campaignsWalletRef.current = publicKeyBase58;
  }, [publicKeyBase58]);

  const activeCampaigns = campaignsState.wallet === publicKeyBase58 ? campaignsState.items : [];
  const effectiveCampaigns = campaignsOverride ?? activeCampaigns;
  const activeEvmDraft = evmState.wallet === publicKeyBase58 ? evmState.draft : null;
  const evmMessage = evmState.wallet === publicKeyBase58 ? evmState.message : null;
  const effectiveEvmDraft = activeEvmDraft ?? boundEvmAddress ?? '';

  useEffect(() => {
    if (campaignsOverride || !drawer?.isOpen) return;
    let active = true;
    const targetWallet = publicKeyBase58;
    const controller = new AbortController();
    const url = targetWallet
      ? `/api/campaigns?wallet=${encodeURIComponent(targetWallet)}`
      : '/api/campaigns';
    fetch(url, { cache: 'no-store', signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (
          active &&
          campaignsWalletRef.current === targetWallet &&
          json?.ok &&
          Array.isArray(json.campaigns)
        ) {
          setCampaignsState({ wallet: targetWallet, items: json.campaigns });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [campaignsOverride, drawer?.isOpen, publicKeyBase58]);

  // Body scroll lock, initial focus entry, Escape close, and focus restoration to avatar trigger (Part 6.5)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const findTrigger = (): HTMLElement | null => {
      const root = document as unknown as {
        querySelector?: (sel: string) => Element | null;
      };
      if (typeof root.querySelector === 'function') {
        return root.querySelector('[data-testid="account-drawer-trigger"]') as HTMLElement | null;
      }
      if (typeof document.body?.querySelector === 'function') {
        return document.body.querySelector('[data-testid="account-drawer-trigger"]') as HTMLElement | null;
      }
      return null;
    };

    const isOpen = Boolean(drawer?.isOpen);

    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const activeEl = document.activeElement as HTMLElement | null;
      const triggerEl = findTrigger();
      previousFocusRef.current =
        activeEl && activeEl !== document.body ? activeEl : triggerEl;

      queueMicrotask(() => {
        if (closeButtonRef.current) {
          closeButtonRef.current.focus();
        } else {
          drawerRef.current?.focus();
        }
      });
    } else if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      const prevEl = previousFocusRef.current;
      previousFocusRef.current = null;
      queueMicrotask(() => {
        const triggerEl = findTrigger();
        const restoreTarget =
          prevEl && typeof document.body?.contains === 'function' && document.body.contains(prevEl)
            ? prevEl
            : triggerEl;
        restoreTarget?.focus?.();
      });
    }
  }, [drawer?.isOpen]);

  const closeDrawer = drawer?.closeDrawer;
  useEffect(() => {
    if (!drawer?.isOpen || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow ?? '';
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeDrawer?.();
        return;
      }
      if (e.key === 'Tab' && drawerRef.current) {
        handleFocusTrapKeyDown(e, drawerRef.current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [drawer?.isOpen, closeDrawer]);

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
    feed?: 'ALPHA' | 'MAX_ALPHA',
    raidId?: string,
    alphaId?: string
  ) => {
    drawer.closeDrawer();
    if (onNavigateWorkspace) {
      onNavigateWorkspace(ws, feed);
      return;
    }
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (ws === 'RAIDS' && raidId) {
        url.searchParams.set('raidId', raidId);
      } else {
        url.searchParams.delete('raidId');
      }
      if (ws === 'ALPHA_FEED' && alphaId) {
        url.searchParams.set('callId', alphaId);
      } else {
        url.searchParams.delete('callId');
      }
      url.searchParams.delete('alphaId');
      window.history.replaceState(window.history.state, '', url.toString());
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
            ? `/dashboard?tab=ALPHA_FEED&feed=${feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA'}${
                alphaId ? `&callId=${encodeURIComponent(alphaId)}` : ''
              }`
            : ws === 'RAIDS' && raidId
              ? `/dashboard?tab=RAIDS&raidId=${encodeURIComponent(raidId)}`
              : `/dashboard?tab=${ws}`;
      if (window.location.pathname === '/dashboard') {
        const targetUrl = new URL(targetHref, window.location.href);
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
    setEvmState({
      wallet: publicKeyBase58,
      draft: effectiveEvmDraft,
      message: ok
        ? 'EVM address bound locally.'
        : 'Invalid EVM address: must start with 0x followed by 40 hex characters.',
    });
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

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (tabs.length === 0) return;
    let nextIndex = -1;
    if (e.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = tabs.length - 1;
    }
    if (nextIndex === -1) return;
    e.preventDefault();
    const nextTab = tabs[nextIndex];
    drawer.setActiveTab(nextTab.id);
    tabRefs.current[nextTab.id]?.focus();
  };

  const isVerifiedAdmin = Boolean(
    authSession.walletConnected &&
      authSession.cryptoVerified &&
      (authSession.isAdmin || isAdmin)
  );
  const resolvedTierIdForDigest =
    isPro || isVerifiedAdmin ? 'PRO' : isMember ? 'LAB_MEMBER' : 'LOCKED';
  const onboardingComplete =
    drawer.onboardingDismissed ||
    (authSession.cryptoVerified &&
      (authSession.onboardingComplete ||
        isVerifiedAdmin ||
        (isUnlocked && authSession.tier === 'pro')));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        data-testid="account-drawer-backdrop"
        onClick={drawer.closeDrawer}
        className="fixed inset-0 bg-canvas/80"
        aria-hidden="true"
      />

      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Account Drawer"
        tabIndex={-1}
        data-testid="account-drawer"
        className="relative z-10 w-full sm:max-w-xl h-full bg-surface border-l border-default flex flex-col overflow-hidden focus:outline-none"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-4 border-b border-default bg-canvas flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-mint-400">
              Account Drawer
            </div>
            <div className="font-mono text-xs font-bold text-text-primary truncate tabular-nums">
              {authSession.walletConnected && shortAddress
                ? shortAddress
                : 'Guest Session'}
            </div>
            <div
              data-testid="drawer-membership-strip"
              className="font-mono text-[11px] font-semibold text-text-secondary uppercase truncate tabular-nums"
            >
              {membershipLabel}
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            data-testid="close-account-drawer"
            aria-label="Close Account Drawer"
            onClick={drawer.closeDrawer}
            className="h-10 w-10 rounded-input border border-default bg-elevated hover:border-strong text-text-secondary hover:text-text-primary inline-flex items-center justify-center transition-colors shrink-0 tl-focus-ring"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Optional dismissible first-open helper */}
        {drawer.showFirstOpenHelper && (
          <div
            data-testid="drawer-first-open-helper"
            className="mx-4 sm:mx-5 mt-3 px-3.5 py-2.5 rounded-input bg-elevated border border-accent flex items-center justify-between gap-2"
          >
            <span className="font-sans text-xs text-text-primary">
              Your account settings, wallet, and Telegram are here.
            </span>
            <button
              type="button"
              data-testid="dismiss-first-open-helper"
              aria-label="Dismiss helper"
              onClick={drawer.dismissFirstOpenHelper}
              className="text-text-secondary hover:text-text-primary p-1.5 rounded-md tl-focus-ring"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Five-tab bar with complete WAI-ARIA tablist keyboard semantics */}
        <div
          role="tablist"
          aria-label="Account drawer sections"
          className="px-4 sm:px-5 pt-3 pb-2.5 border-b border-default flex items-center gap-1.5 overflow-x-auto bg-canvas/70"
        >
          {tabs.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = drawer.activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                id={`drawer-tab-btn-${tab.id}`}
                type="button"
                role="tab"
                data-testid={tab.testId}
                aria-selected={selected}
                aria-controls={`drawer-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => drawer.setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`h-9 px-3 rounded-input border font-mono text-[11px] font-semibold uppercase inline-flex items-center gap-1.5 whitespace-nowrap transition-colors shrink-0 tl-focus-ring ${selected
                  ? 'bg-elevated border-accent text-mint-400'
                  : 'bg-surface border-default text-text-secondary hover:text-text-primary hover:border-strong'
                  }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
                {typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 text-[10px] font-bold leading-none tabular-nums">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {drawer.activeTab === 'CONTENT' && (
            <div
              role="tabpanel"
              id="drawer-panel-CONTENT"
              aria-labelledby="drawer-tab-btn-CONTENT"
              tabIndex={0}
              data-testid="drawer-panel-content"
              className="space-y-4 tl-focus-ring rounded-lg"
            >
              <MyPinnedPosts
                favorites={favorites}
                alphas={alphas}
                campaigns={effectiveCampaigns}
                membershipTier={membershipTier}
                isAdmin={authSession.cryptoVerified && (authSession.isAdmin || isAdmin)}
                onOpenAlpha={(coin: AlphaItem, destination) => {
                  navigateTo('ALPHA_FEED', destination, undefined, coin.id);
                }}
                onOpenRaid={(raidId) => {
                  navigateTo('RAIDS', undefined, raidId);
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
            <div
              role="tabpanel"
              id="drawer-panel-HISTORY"
              aria-labelledby="drawer-tab-btn-HISTORY"
              tabIndex={0}
              data-testid="drawer-panel-history"
              className="space-y-4 tl-focus-ring rounded-lg"
            >
              {drawer.actionableNotifications.length > 0 && (
                <section
                  data-testid="drawer-submission-notifications"
                  className="rounded-card bg-surface border border-accent p-5 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono text-xs font-semibold uppercase text-mint-400">
                      Submission Status Updates
                    </div>
                    {drawer.hasPendingSubmissionNotification && (
                      <Button
                        type="button"
                        theme="ink"
                        variant="ghost"
                        size="sm"
                        data-testid="acknowledge-submission-notifications"
                        onClick={drawer.acknowledgeSubmissionNotifications}
                        className="h-8 px-2.5 text-[11px] font-mono"
                      >
                        Mark reviewed
                      </Button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {drawer.actionableNotifications.map((notif) => (
                      <div
                        key={notif.id}
                        className="p-2.5 rounded-input bg-graphite-850 flex items-center justify-between gap-2 text-xs font-mono"
                      >
                        <div className="min-w-0">
                          <div className="font-sans font-semibold text-text-primary truncate">
                            {notif.campaignTitle}
                          </div>
                          <div className="text-[11px] text-text-secondary">
                            Status: <strong className="text-mint-400">{notif.status}</strong>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigateTo('RAIDS', undefined, notif.campaignId)}
                          className="text-[11px] font-semibold text-mint-400 hover:underline shrink-0 tl-focus-ring rounded px-1"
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
            <div
              role="tabpanel"
              id="drawer-panel-NOTIFICATIONS"
              aria-labelledby="drawer-tab-btn-NOTIFICATIONS"
              tabIndex={0}
              data-testid="drawer-panel-notifications"
              className="space-y-4 tl-focus-ring rounded-lg"
            >
              {needsVerification && (
                <div className="rounded-card bg-surface border border-default p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="font-sans text-xs text-text-secondary">
                    Verify your wallet on Overview first to connect or manage Telegram alerts.
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('OVERVIEW')}
                    className="font-mono text-xs font-semibold text-mint-400 hover:underline shrink-0 text-left tl-focus-ring rounded px-1"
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
            <div
              role="tabpanel"
              id="drawer-panel-WALLET"
              aria-labelledby="drawer-tab-btn-WALLET"
              tabIndex={0}
              data-testid="drawer-panel-wallet"
              className="space-y-4 tl-focus-ring rounded-lg"
            >
              <section className="rounded-card bg-surface border border-default p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-mono text-xs font-semibold uppercase text-text-primary">
                    Wallet &amp; Session Status
                  </div>
                  <span className="font-mono text-[11px] font-semibold uppercase text-mint-400">
                    {authSession.cryptoVerified ? 'Server Verified' : connected ? 'Unverified' : 'Guest'}
                  </span>
                </div>

                <div className="font-mono text-xs text-text-secondary break-all tabular-nums">
                  {authSession.walletConnected && publicKeyBase58
                    ? publicKeyBase58
                    : 'No Solana wallet connected.'}
                </div>

                {authSession.expiresAt && (
                  <div className="font-mono text-[11px] text-text-tertiary tabular-nums">
                    Session expires: {new Date(authSession.expiresAt).toLocaleString()}
                  </div>
                )}

                {pendingLogout && (
                  <div
                    role="alert"
                    data-testid="pending-logout-alert"
                    className="rounded-input bg-status-error/10 border border-status-error/30 p-3 space-y-2"
                  >
                    <p className="font-sans text-xs text-status-error leading-snug">
                      {logoutError || 'Logout pending — server session remains active until revocation succeeds.'}
                    </p>
                    {retryPendingLogout && (
                      <Button
                        type="button"
                        theme="ink"
                        variant="secondary"
                        size="sm"
                        data-testid="retry-logout-btn"
                        onClick={() => void retryPendingLogout()}
                      >
                        Retry Logout
                      </Button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {!connected ? (
                    <Button
                      type="button"
                      theme="ink"
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        drawer.closeDrawer();
                        connectWallet();
                      }}
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>Connect Wallet</span>
                    </Button>
                  ) : (
                    <>
                      <Button
                        type="button"
                        theme="ink"
                        variant="secondary"
                        size="sm"
                        onClick={() => switchWallet()}
                      >
                        Switch Wallet
                      </Button>
                      <Button
                        type="button"
                        theme="ink"
                        variant="ghost"
                        size="sm"
                        onClick={() => void disconnectDemoOrWallet()}
                        className="text-text-secondary hover:text-status-error"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>{pendingLogout ? 'Retry Disconnect' : 'Disconnect'}</span>
                      </Button>
                    </>
                  )}
                </div>
              </section>

              <section
                data-testid="drawer-evm-binding"
                className="rounded-card bg-surface border border-default p-5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-sans text-section-title text-text-primary">
                    Multi-Chain EVM Binding
                  </h3>
                  <span className="font-mono text-[11px] text-text-tertiary uppercase">
                    {boundEvmAddress ? 'EVM MAPPED' : 'OPTIONAL'}
                  </span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Optionally bind a 0x EVM address for ETH, Base, BSC, and AVAX call notifications.
                </p>

                {!boundEvmAddress ? (
                  <form onSubmit={handleSaveEvm} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={effectiveEvmDraft}
                      onChange={(e) =>
                        setEvmState((prev) => ({
                          wallet: publicKeyBase58,
                          draft: e.target.value,
                          message: prev.wallet === publicKeyBase58 ? prev.message : null,
                        }))
                      }
                      placeholder="0x... (EVM address)"
                      aria-label="EVM address"
                      className={INK_INPUT_RECIPES.base}
                    />
                    <Button
                      type="submit"
                      theme="ink"
                      variant="secondary"
                      size="sm"
                      className="px-4 shrink-0"
                    >
                      MAP 0x
                    </Button>
                  </form>
                ) : (
                  <div className="flex items-center justify-between w-full px-3 py-2 rounded-input bg-graphite-850 font-mono text-xs">
                    <span className="text-text-primary truncate">{boundEvmAddress}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setBoundEvmAddress('');
                        setEvmState({ wallet: publicKeyBase58, draft: null, message: null });
                      }}
                      className="text-text-secondary hover:text-status-error ml-2 text-xs underline shrink-0 tl-focus-ring rounded px-1"
                    >
                      Change
                    </button>
                  </div>
                )}
                {evmMessage && (
                  <p className="font-mono text-[11px] text-text-secondary">{evmMessage}</p>
                )}
              </section>

              <ProProgressBar isPro={isPro} />
            </div>
          )}

          {drawer.activeTab === 'GETTING_STARTED' && drawer.showGettingStartedTab && (
            <div
              role="tabpanel"
              id="drawer-panel-GETTING_STARTED"
              aria-labelledby="drawer-tab-btn-GETTING_STARTED"
              tabIndex={0}
              data-testid="drawer-panel-getting-started"
              className="space-y-4 tl-focus-ring rounded-lg"
            >
              <section className="rounded-card bg-surface border border-default p-5 space-y-2.5">
                <div className="font-mono text-xs font-semibold uppercase text-text-primary flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-mint-400" aria-hidden="true" />
                  <span>Setup Requirements</span>
                </div>
                <ul className="space-y-2 font-mono text-xs">
                  <li className="flex items-center gap-2 text-text-secondary">
                    {authSession.walletConnected ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-text-tertiary shrink-0" aria-hidden="true" />
                    )}
                    <span>1. Solana wallet connected</span>
                  </li>
                  <li className="flex items-center gap-2 text-text-secondary">
                    {authSession.cryptoVerified ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-text-tertiary shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      2. Wallet verified via Overview{' '}
                      {!authSession.cryptoVerified && (
                        <button
                          type="button"
                          onClick={() => navigateTo('OVERVIEW')}
                          className="text-mint-400 underline ml-1 tl-focus-ring rounded px-0.5"
                        >
                          Open Overview
                        </button>
                      )}
                    </span>
                  </li>
                  <li className="flex items-center gap-2 text-text-secondary">
                    {isVerifiedAdmin ||
                    (authSession.walletConnected &&
                      (authSession.tier === 'member' || authSession.tier === 'pro')) ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-text-secondary shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {isVerifiedAdmin
                        ? '3. Admin access active (no access token balance required)'
                        : '3. Member holding or PRO stake '}
                      {!isVerifiedAdmin && authSession.tier !== 'pro' && (
                        <button
                          type="button"
                          onClick={() => navigateTo('STAKE')}
                          className="text-mint-400 underline ml-1 tl-focus-ring rounded px-0.5"
                        >
                          Open Stake
                        </button>
                      )}
                    </span>
                  </li>
                  <li className="flex items-center gap-2 text-text-secondary">
                    {drawer.telegramConnected ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-text-secondary shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      4. Telegram connected{' '}
                      {!drawer.telegramConnected && (
                        <button
                          type="button"
                          onClick={() => drawer.setActiveTab('NOTIFICATIONS')}
                          className="text-mint-400 underline ml-1 tl-focus-ring rounded px-0.5"
                        >
                          Open Notifications
                        </button>
                      )}
                    </span>
                  </li>
                  <li className="flex items-center gap-2 text-text-secondary">
                    {drawer.alphaExplored || onboardingComplete ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-text-secondary shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      5. First Alpha explored{' '}
                      {!drawer.alphaExplored && !onboardingComplete && (
                        <button
                          type="button"
                          onClick={() => {
                            drawer.markAlphaExplored(publicKeyBase58);
                            navigateTo('ALPHA_FEED', 'ALPHA');
                          }}
                          className="text-mint-400 underline ml-1 tl-focus-ring rounded px-0.5"
                        >
                          Browse Calls
                        </button>
                      )}
                    </span>
                  </li>
                </ul>
              </section>

              <OnboardingChecklist
                walletAddress={publicKeyBase58 ?? undefined}
                isWalletConnected={connected}
                isVerified={authSession.cryptoVerified}
                isUnlockedOverride={isUnlocked}
                onVerifyWallet={() => navigateTo('OVERVIEW')}
                onConnectTelegram={() => drawer.setActiveTab('NOTIFICATIONS')}
                onDismissComplete={() => drawer.markOnboardingDismissed(publicKeyBase58)}
                onExploreCalls={() => {
                  drawer.markAlphaExplored(publicKeyBase58);
                  navigateTo('ALPHA_FEED', 'ALPHA');
                }}
              />
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
