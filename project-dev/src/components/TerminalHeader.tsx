'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { HexCubeLogo } from '@/components/HexCubeLogo';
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

  const [isStakeRoute, setIsStakeRoute] = useState<boolean>(() =>
    readIsOnStakeWorkspace(pathname)
  );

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

  return (
    <header className="sticky top-0 z-40 w-full bg-ink-900/95 border-b border-ink-700">
      <div className="max-w-terminal mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
        {/* Left: Hex Cube Icon + Bold TrenchLabsHQ Wordmark */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-1.5 sm:gap-3 min-w-0 group cursor-pointer rounded-lg tl-focus-ring"
            title="Go to TrenchLabs Landing Page"
          >
            <HexCubeLogo />
            <span className="font-sans font-extrabold tracking-tight text-sm sm:text-xl text-tl-primary truncate">
              Trench<span className="text-mint-400">Labs</span>HQ
            </span>
          </Link>
        </div>

        {/* Center: Quick Jump Palette Trigger & Primary App Routes (Desktop) */}
        <div className="hidden md:flex items-center gap-2 sm:gap-3 flex-1 justify-end max-w-xl mx-4">
          <button
            type="button"
            onClick={handleOpenCommandPalette}
            className="flex-1 max-w-[260px] h-10 px-3 rounded-lg bg-ink-850 hover:bg-ink-800 border border-ink-700 hover:border-mint-500 text-xs text-tl-secondary hover:text-tl-primary inline-flex items-center justify-between gap-2 transition-colors cursor-pointer tl-focus-ring"
            title="Open quick jump & call lookup (Ctrl+K)"
            aria-label="Quick jump and call lookup"
          >
            <span className="inline-flex items-center gap-2 truncate">
              <Search className="w-3.5 h-3.5 text-mint-400 shrink-0" />
              <span className="truncate">Quick jump &amp; token lookup...</span>
            </span>
            <kbd className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-ink-800 border border-ink-600 font-mono text-[10px] font-semibold text-tl-tertiary shrink-0">
              <Command className="w-2.5 h-2.5" />K
            </kbd>
          </button>

          <Link
            href="/dashboard"
            onClick={handleDashboardClick}
            title="Open Lab Analysis terminal"
            className={`h-10 px-3.5 rounded-lg border font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors shrink-0 tl-focus-ring ${pathname === '/dashboard'
              ? 'bg-ink-800 border-mint-500/60 text-mint-400'
              : 'bg-ink-850 hover:bg-ink-800 border-ink-700 hover:border-ink-500 text-tl-primary'
              }`}
          >
            <span>Dashboard</span>
          </Link>

          {!isDashboardRoute && (
            <Link
              href="/ledger"
              className={`h-10 px-3.5 rounded-lg border font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors shrink-0 tl-focus-ring ${pathname === '/ledger'
                ? 'bg-ink-800 border-mint-500/60 text-mint-400'
                : 'bg-ink-850 hover:bg-ink-800 border-ink-700 hover:border-ink-500 text-tl-primary'
                }`}
            >
              <span>Ledger</span>
            </Link>
          )}

          <a
            href={communityUrl}
            target="_blank"
            rel="noreferrer"
            className="h-10 px-3.5 rounded-lg bg-ink-850 hover:bg-ink-800 border border-ink-600 hover:border-ink-500 text-tl-secondary hover:text-tl-primary font-sans text-xs font-semibold uppercase tracking-wide inline-flex items-center gap-1.5 transition-colors shrink-0 tl-focus-ring"
          >
            <Send className="w-3.5 h-3.5 text-tl-secondary" />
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
                className={`h-9 sm:h-10 px-2.5 sm:px-3 font-mono text-[11px] sm:text-xs flex items-center gap-1.5 sm:gap-2 tabular-nums ${isStakeRoute
                  ? 'bg-transparent border-ink-700 text-tl-secondary hover:text-tl-primary'
                  : 'text-tl-primary'
                  }`}
                title="Switch Solana Wallet"
                aria-label="Switch Solana Wallet"
              >
                <span
                  className={`w-2 h-2 rounded-full ${!authSession.cryptoVerified
                    ? 'bg-status-warning'
                    : tier.id === 'LOCKED'
                      ? 'bg-ink-500'
                      : 'bg-mint-400'
                    }`}
                />
                <span className="font-semibold">{shortAddress}</span>
                <span className="hidden sm:inline-block px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold bg-ink-900 border border-ink-600 uppercase text-tl-secondary">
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
                className="w-9 h-9 sm:w-10 sm:h-10 p-0 border border-ink-700 text-tl-secondary hover:text-status-error hover:border-status-error/50"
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
              className="border border-ink-700 hover:border-ink-500 text-xs font-mono font-semibold uppercase tracking-wide gap-1.5 shrink-0"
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
            aria-label="Open Account Drawer"
            title="Account Drawer"
            className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-full border border-ink-600 bg-ink-850 hover:bg-ink-800 hover:border-mint-400 text-tl-primary inline-flex items-center justify-center transition-colors shrink-0 tl-focus-ring"
          >
            {connected && authSession.cryptoVerified ? (
              <span className="font-mono text-xs font-bold text-mint-400 uppercase">
                {authSession.isAdmin || isAdmin
                  ? 'AD'
                  : tier.id === 'PRO'
                    ? 'PR'
                    : tier.id === 'LAB_MEMBER'
                      ? 'MB'
                      : 'FR'}
              </span>
            ) : (
              <User className="w-4 h-4 text-tl-secondary" />
            )}
            {drawer?.hasPendingSubmissionNotification && (
              <span
                data-testid="account-drawer-notification-dot"
                aria-label="Pending submission notification"
                className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-mint-400 border border-ink-900"
              />
            )}
          </button>
        </div>
      </div>

      {/* Mobile Sub-bar: Quick Jump + Route Shortcuts on Mobile */}
      <div className="md:hidden px-3 py-2 border-t border-ink-700 bg-ink-900 flex items-center gap-2">
        <button
          type="button"
          onClick={handleOpenCommandPalette}
          className="flex-1 h-10 px-3 rounded-lg bg-ink-850 border border-ink-700 hover:border-mint-500 text-xs text-tl-secondary hover:text-tl-primary inline-flex items-center gap-2 font-sans cursor-pointer truncate tl-focus-ring"
          aria-label="Quick jump and token lookup"
        >
          <Search className="w-3.5 h-3.5 text-mint-400 shrink-0" />
          <span className="truncate">Quick jump...</span>
        </button>
        <Link
          href="/dashboard"
          onClick={handleDashboardClick}
          className={`h-10 px-3 rounded-lg border font-sans text-xs font-semibold uppercase inline-flex items-center shrink-0 transition-colors tl-focus-ring ${pathname === '/dashboard'
            ? 'bg-ink-800 border-mint-500/60 text-mint-400'
            : 'bg-ink-850 border-ink-700 text-tl-primary'
            }`}
        >
          Dashboard
        </Link>
        {!isDashboardRoute && (
          <Link
            href="/ledger"
            className={`h-10 px-3 rounded-lg border font-sans text-xs font-semibold uppercase inline-flex items-center shrink-0 transition-colors tl-focus-ring ${pathname === '/ledger'
              ? 'bg-ink-800 border-mint-500/60 text-mint-400'
              : 'bg-ink-850 border-ink-700 text-tl-primary'
              }`}
          >
            Ledger
          </Link>
        )}
      </div>
    </header>
  );
};
