'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { SOCIAL_LINKS } from '@/lib/config';
import { useGenesisBalance } from '@/context/GenesisContext';
import { useOptionalAccountDrawer } from '@/context/AccountDrawerContext';
import { DASHBOARD_TAB_EVENT, useDashboardNavigation } from '@/components/dashboard/DashboardNavigationContext';
import { ArrowUpRight, Command, LogOut, Search, Send, User, Wallet } from 'lucide-react';

function readIsOnStakeWorkspace(pathname: string | null): boolean {
  const effectivePath =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : null);
  if (effectivePath === '/dashboard/stake') return true;
  if (effectivePath !== '/dashboard' || typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('tab')?.toUpperCase() === 'STAKE';
}

export const TerminalHeader: React.FC = () => {
  const pathname = usePathname();
  const drawer = useOptionalAccountDrawer();
  const navCtx = useDashboardNavigation();
  const {
    authSession,
    connected,
    shortAddress,
    tier,
    isAdmin,
    connectWallet,
    switchWallet,
    disconnectDemoOrWallet,
  } = useGenesisBalance();

  const [isStakeRoute, setIsStakeRoute] = useState<boolean>(false);

  useEffect(() => {
    const sync = () => setIsStakeRoute(readIsOnStakeWorkspace(pathname));
    queueMicrotask(sync);
    window.addEventListener('popstate', sync);
    window.addEventListener(DASHBOARD_TAB_EVENT, sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener(DASHBOARD_TAB_EVENT, sync);
    };
  }, [pathname]);

  const handleOpenCommandPalette = () => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
  };

  const handleDashboardClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    drawer?.closeDrawer();
    if (pathname === '/dashboard' && navCtx) {
      e.preventDefault();
      navCtx.selectWorkspace('OVERVIEW');
    }
  };

  const handleDisconnect = async (e: React.MouseEvent) => {
    e.preventDefault();
    await disconnectDemoOrWallet();
  };

  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;
  const isDashboardRoute = pathname?.startsWith('/dashboard');

  const accountInitials =
    connected && authSession.cryptoVerified
      ? authSession.isAdmin || isAdmin
        ? 'AD'
        : tier.id === 'PRO'
          ? 'PR'
          : tier.id === 'LAB_MEMBER'
            ? 'MB'
            : 'FR'
      : null;

  return (
    <header className="sticky top-0 z-40 w-full bg-canvas border-b border-default pt-[env(safe-area-inset-top,0px)]">
      <div className="max-w-terminal mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Restrained Greg Emblem + TRENCHLABSHQ */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2 sm:gap-2.5 min-w-0 group cursor-pointer rounded-input focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
            title="Go to TrenchLabs Home"
          >
            <Image
              src="/images/brand/greg/greg-hero.webp"
              alt="Greg emblem"
              width={32}
              height={32}
              className="w-8 h-8 rounded-full border border-[#263B2A] object-cover object-top shrink-0 bg-[#FFFDF2]"
            />
            <span className="heading-section font-bold tracking-wide text-sm sm:text-xl text-text-primary truncate">
              TRENCHLABS<span className="text-mint-400">HQ</span>
            </span>
          </Link>
        </div>

        {/* Center: Quick Jump Palette Trigger & Primary App Routes (Desktop) */}
        <div className="hidden md:flex items-center gap-2 sm:gap-3 flex-1 justify-end max-w-xl mx-4">
          <button
            type="button"
            onClick={handleOpenCommandPalette}
            className="flex-1 max-w-[260px] h-10 px-3 rounded-input bg-input hover:bg-elevated border border-default hover:border-accent text-xs text-text-secondary hover:text-text-primary inline-flex items-center justify-between gap-2 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
            title="Open quick jump & call lookup (Ctrl+K)"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 text-mint-400 shrink-0" />
              <span className="truncate">Quick jump &amp; token lookup...</span>
            </span>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold text-text-tertiary shrink-0">
              <Command className="w-2.5 h-2.5" />K
            </kbd>
          </button>

          <Link
            href="/dashboard"
            onClick={handleDashboardClick}
            title="Open Lab Analysis terminal"
            className={`h-10 px-3.5 rounded-input border font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors shrink-0 focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring ${pathname === '/dashboard'
              ? 'bg-elevated border-accent text-mint-400'
              : 'bg-surface hover:bg-elevated border-default hover:border-strong text-text-primary'
              }`}
          >
            <span>Dashboard</span>
          </Link>

          {!isDashboardRoute && (
            <Link
              href="/experiments"
              className={`h-10 px-3.5 rounded-input border font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors shrink-0 focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring ${pathname?.startsWith('/experiments')
                ? 'bg-elevated border-accent text-mint-400'
                : 'bg-surface hover:bg-elevated border-default hover:border-strong text-text-primary'
                }`}
            >
              <span>Experiments</span>
            </Link>
          )}

          <a
            href={communityUrl}
            target="_blank"
            rel="noreferrer"
            className="h-10 px-3.5 rounded-input bg-surface hover:bg-elevated border border-default hover:border-strong text-text-secondary hover:text-text-primary font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors shrink-0 focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
          >
            <Send className="w-3.5 h-3.5 text-text-secondary" />
            <span>Community</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
        </div>

        {/* Right: Wallet & Account Drawer Avatar */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {connected ? (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <Button
                theme="ink"
                variant="secondary"
                size="sm"
                data-testid="header-wallet-control"
                data-stake-secondary={isStakeRoute ? 'true' : 'false'}
                onClick={switchWallet}
                className={`h-10 px-2.5 sm:px-3 font-mono text-[11px] sm:text-xs flex items-center gap-1.5 sm:gap-2 tabular-nums ${isStakeRoute
                  ? 'bg-transparent border-default text-text-secondary hover:text-text-primary'
                  : 'border-mint-700 text-text-primary'
                  }`}
                title="Switch Solana Wallet"
              >
                <span
                  className={`w-2 h-2 rounded-full ${!authSession.cryptoVerified
                    ? 'bg-status-warning'
                    : !authSession.isAdmin && tier.id === 'LOCKED'
                      ? 'bg-graphite-500'
                      : 'bg-status-success'
                    }`}
                />
                <span className="font-semibold max-w-[92px] sm:max-w-none truncate">{shortAddress}</span>
                <span className="hidden sm:inline-block px-2 py-0.5 rounded-badge text-[10px] font-mono font-semibold uppercase tracking-[0.05em] border border-mint-700 bg-mint-900/40 text-mint-300">
                  {!authSession.cryptoVerified
                    ? 'UNVERIFIED'
                    : authSession.isAdmin
                      ? 'ADMIN'
                      : tier.id === 'PRO'
                        ? 'PRO'
                        : tier.id === 'LAB_MEMBER'
                          ? 'MEMBER'
                          : 'FREE'}
                </span>
              </Button>

              <Button
                theme="ink"
                variant="ghost"
                size="sm"
                onClick={handleDisconnect}
                className="hidden sm:inline-flex w-10 h-10 p-0 border border-default text-text-secondary hover:text-status-error hover:border-status-error/30"
                title="Disconnect Wallet"
                aria-label="Disconnect Wallet"
              >
                <LogOut className="w-4 h-4" />
              </Button>
            </div>
          ) : (
            <Button
              theme="ink"
              variant="ghost"
              size="sm"
              data-testid="header-wallet-control"
              data-stake-secondary={isStakeRoute ? 'true' : 'false'}
              onClick={connectWallet}
              className="h-10 border border-mint-700 hover:border-mint-500 text-mint-400 text-xs font-mono font-semibold uppercase tracking-wide gap-1.5 shrink-0"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>CONNECT</span>
            </Button>
          )}

          <button
            id="account-drawer-trigger"
            type="button"
            data-testid="account-drawer-trigger"
            onClick={() => drawer?.openDrawer()}
            title="Account Drawer"
            className="relative h-10 w-10 rounded-full border border-mint-700 bg-surface hover:bg-elevated hover:border-mint-500 text-text-primary inline-flex items-center justify-center transition-colors shrink-0 focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
          >
            {accountInitials ? (
              <>
                <span aria-hidden="true" className="font-mono text-xs font-bold text-mint-400 uppercase">
                  {accountInitials}
                </span>
                <span className="sr-only">Open Account Drawer</span>
              </>
            ) : (
              <>
                <User className="w-4 h-4 text-text-secondary" />
                <span className="sr-only">Open Account Drawer</span>
              </>
            )}
            {drawer?.hasPendingSubmissionNotification && (
              <span
                data-testid="account-drawer-notification-dot"
                aria-label="Pending submission notification"
                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-status-success border border-default"
              />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Sub-bar: Quick Jump + Route Shortcuts on Mobile */}
      <div className="md:hidden px-3 py-2 border-t border-default bg-canvas flex items-center gap-2">
        <button
          type="button"
          onClick={handleOpenCommandPalette}
          className="flex-1 h-10 px-3 rounded-input bg-input border border-default hover:border-accent text-xs text-text-secondary hover:text-text-primary inline-flex items-center gap-2 font-sans cursor-pointer truncate focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
          title="Quick jump and token lookup"
        >
          <Search className="w-3.5 h-3.5 text-mint-400 shrink-0" />
          <span className="truncate">Quick jump...</span>
        </button>
        <Link
          href="/dashboard"
          onClick={handleDashboardClick}
          className={`h-10 px-3 rounded-input border font-sans text-xs font-semibold uppercase inline-flex items-center shrink-0 transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring ${pathname === '/dashboard'
            ? 'bg-elevated border-accent text-mint-400'
            : 'bg-surface border-default text-text-primary'
            }`}
        >
          Dashboard
        </Link>
        {!isDashboardRoute && (
          <Link
            href="/experiments"
            className={`h-10 px-3 rounded-input border font-sans text-xs font-semibold uppercase inline-flex items-center shrink-0 transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring ${pathname?.startsWith('/experiments')
              ? 'bg-elevated border-accent text-mint-400'
              : 'bg-surface border-default text-text-primary'
              }`}
          >
            Experiments
          </Link>
        )}
      </div>
    </header>
  );
};
