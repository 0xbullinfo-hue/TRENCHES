'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ChevronLeft,
  ChevronRight,
  Coins,
  History,
  LayoutDashboard,
  Menu,
  RadioTower,
  Shield,
  ShieldCheck,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { GenesisContext } from '@/context/GenesisContext';
import { useOptionalAccountDrawer } from '@/context/AccountDrawerContext';
import type { AuthSessionState } from '@/lib/auth/sessionState';
import { getFocusableElements, handleFocusTrapKeyDown } from '@/lib/ui/focusTrap';
import {
  useDashboardNavigation,
  workspaceHref,
  type AlphaFeedTab,
  type DashboardWorkspace,
  type SidebarItemStateMap,
  type Workspace,
} from './DashboardNavigationContext';

export type {
  AlphaFeedTab,
  DashboardWorkspace,
  SidebarItemState,
  SidebarItemStateMap,
  Workspace,
} from './DashboardNavigationContext';

export type SidebarNavId = Workspace | 'ACCOUNT_HISTORY';

interface NavItem {
  id: SidebarNavId;
  label: string;
  description: string;
  icon: React.ElementType;
  testId: string;
}

export const DASHBOARD_NAV_ITEMS: NavItem[] = [
  {
    id: 'OVERVIEW',
    label: 'Overview',
    description: 'Membership status, live Alpha teaser & Raids',
    icon: LayoutDashboard,
    testId: 'tab-overview',
  },
  {
    id: 'RAIDS',
    label: 'Raids',
    description: 'Community X reward campaigns & proof review',
    icon: RadioTower,
    testId: 'tab-raids',
  },
  {
    id: 'STAKE',
    label: 'Stake / Go PRO',
    description: 'StakePoint staking & PRO access',
    icon: Coins,
    testId: 'tab-stake',
  },
  {
    id: 'ALPHA_FEED',
    label: 'Alpha Feed',
    description: 'Curated Alpha Calls & Max Alpha research',
    icon: Target,
    testId: 'tab-alpha-feed',
  },
  {
    id: 'SUBMIT_ALPHA',
    label: 'Submit Alpha',
    description: 'PRO research submissions & status tracker',
    icon: Sparkles,
    testId: 'tab-submit-alpha',
  },
  {
    id: 'REVIEW_QUEUE',
    label: 'Review Queue',
    description: 'Admin submission review & content management',
    icon: ShieldCheck,
    testId: 'tab-review-queue',
  },
  {
    id: 'ACCOUNT_HISTORY',
    label: 'Account & History',
    description: 'Account settings, Telegram alerts & call history',
    icon: History,
    testId: 'tab-account-history',
  },
];

const COLLAPSE_STORAGE_KEY = 'trench_dashboard_sidebar_collapsed';

interface DashboardSidebarProps {
  active?: Workspace;
  onSelect?: (workspace: Workspace) => void;
  itemState?: SidebarItemStateMap;
  isAdmin?: boolean;
  canAccessAlphaFeed?: boolean;
  canAccessSubmitAlpha?: boolean;
  canAccessAccountHistory?: boolean;
  onOpenAccountHistory?: () => void;
}

export function resolveSidebarEntitlements(authSession?: Partial<AuthSessionState> | null): {
  isVerifiedSession: boolean;
  isAdmin: boolean;
  canAccessAlphaFeed: boolean;
  canAccessSubmitAlpha: boolean;
  canAccessAccountHistory: boolean;
} {
  const isVerifiedSession = Boolean(
    authSession?.walletConnected && authSession?.cryptoVerified
  );
  const membership = authSession?.membershipTier;
  const isMember =
    isVerifiedSession &&
    (authSession?.tier === 'member' ||
      authSession?.tier === 'pro' ||
      membership === 'member' ||
      membership === 'pro');
  const isPro =
    isVerifiedSession && (authSession?.tier === 'pro' || membership === 'pro');
  const isAdmin = isVerifiedSession && Boolean(authSession?.isAdmin);
  return {
    isVerifiedSession,
    isAdmin,
    canAccessAlphaFeed: isMember || isAdmin,
    canAccessSubmitAlpha: isPro || isAdmin,
    canAccessAccountHistory: isVerifiedSession,
  };
}

export function DashboardSidebar({
  active: activeProp,
  onSelect: onSelectProp,
  itemState: itemStateProp,
  isAdmin: isAdminProp,
  canAccessAlphaFeed: canAccessAlphaFeedProp,
  canAccessSubmitAlpha: canAccessSubmitAlphaProp,
  canAccessAccountHistory: canAccessAccountHistoryProp,
  onOpenAccountHistory: onOpenAccountHistoryProp,
}: DashboardSidebarProps = {}) {
  const navCtx = useDashboardNavigation();
  const genesis = React.useContext(GenesisContext);
  const drawer = useOptionalAccountDrawer();

  const authSession = genesis?.authSession;
  const derived = resolveSidebarEntitlements(authSession);

  const isAdmin = isAdminProp ?? derived.isAdmin;
  const canAccessAlphaFeed = canAccessAlphaFeedProp ?? derived.canAccessAlphaFeed;
  const canAccessSubmitAlpha = canAccessSubmitAlphaProp ?? derived.canAccessSubmitAlpha;
  const canAccessAccountHistory =
    canAccessAccountHistoryProp ?? derived.canAccessAccountHistory;

  const active = activeProp ?? navCtx?.activeWorkspace ?? 'OVERVIEW';
  const onSelect = onSelectProp ?? navCtx?.selectWorkspace;

  const itemState = useMemo<SidebarItemStateMap>(
    () => itemStateProp ?? navCtx?.itemState ?? {},
    [itemStateProp, navCtx]
  );

  // Strictly hide unauthorized destinations per Part 4.1 & D1 (no lock badges or disabled items).
  const availableItems = useMemo(
    () =>
      DASHBOARD_NAV_ITEMS.filter((item) => {
        if (item.id === 'ACCOUNT_HISTORY') return canAccessAccountHistory;
        if (itemState[item.id]?.hidden) return false;
        if (item.id === 'ALPHA_FEED') return canAccessAlphaFeed;
        if (item.id === 'SUBMIT_ALPHA') return canAccessSubmitAlpha;
        if (item.id === 'REVIEW_QUEUE') return isAdmin;
        return true;
      }),
    [canAccessAccountHistory, canAccessAlphaFeed, canAccessSubmitAlpha, isAdmin, itemState]
  );

  const activeItem = DASHBOARD_NAV_ITEMS.find((i) => i.id === active) ?? availableItems[0];
  const ActiveIcon = activeItem.icon;

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileCloseBtnRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = window.localStorage.getItem(COLLAPSE_STORAGE_KEY);
        if (saved === '1') {
          setCollapsed(true);
        } else if (saved === '0') {
          setCollapsed(false);
        } else if (window.innerWidth >= 768 && window.innerWidth < 1024) {
          setCollapsed(true);
        }
      } catch {
        // ignore storage errors
      }
    });
  }, []);

  useEffect(() => {
    if (mobileOpen) {
      wasMobileOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';

      const focusTimer = window.setTimeout(() => {
        if (mobileCloseBtnRef.current) {
          mobileCloseBtnRef.current.focus();
          return;
        }
        const focusables = getFocusableElements(sidebarRef.current);
        if (focusables.length > 0) {
          focusables[0].focus();
        }
      }, 0);

      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setMobileOpen(false);
          return;
        }
        handleFocusTrapKeyDown(e, sidebarRef.current);
      };

      window.addEventListener('keydown', onKey);
      return () => {
        window.clearTimeout(focusTimer);
        document.body.style.overflow = prevOverflow;
        window.removeEventListener('keydown', onKey);
      };
    }

    if (wasMobileOpenRef.current) {
      wasMobileOpenRef.current = false;
      mobileTriggerRef.current?.focus();
    }
  }, [mobileOpen]);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const labelClass = collapsed ? 'md:hidden' : 'inline';
  const blockClass = collapsed ? 'md:hidden' : 'block';
  const desktopWidthClass = collapsed
    ? 'md:w-[72px] md:min-w-[72px]'
    : 'md:w-[228px] md:min-w-[228px] lg:w-[248px] lg:min-w-[248px]';

  const renderItem = (item: NavItem) => {
    const isAccountHistory = item.id === 'ACCOUNT_HISTORY';
    const isDrawerOpen = Boolean(drawer?.isOpen);
    const isActive = isAccountHistory ? isDrawerOpen : item.id === active && !isDrawerOpen;
    const state = isAccountHistory ? {} : (itemState[item.id as Workspace] ?? {});
    const Icon = item.icon;
    const classes = `group relative flex min-h-[44px] w-full items-center gap-3 rounded-input px-3 text-left font-sans text-[13px] font-semibold transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring ${
      isActive
        ? 'border-l-2 border-accent text-mint-400 bg-elevated'
        : 'border border-transparent text-text-secondary hover:bg-elevated hover:text-text-primary'
    } ${collapsed ? 'md:justify-center md:px-0' : ''}`;

    const showBadge =
      item.id === 'REVIEW_QUEUE'
        ? typeof state.count === 'number' && state.count > 0
        : typeof state.count === 'number';

    const content = (
      <>
        {isActive && (
          <span
            aria-hidden="true"
            className="sr-only"
          />
        )}
        <Icon
          className={`h-[18px] w-[18px] shrink-0 ${
            isActive ? 'text-mint-400' : 'text-text-tertiary group-hover:text-text-primary'
          }`}
        />
        <span className={`min-w-0 flex-1 truncate ${labelClass}`}>{item.label}</span>
        {showBadge && (
          <span className={`ml-auto items-center gap-1.5 ${collapsed ? 'flex md:hidden' : 'flex'}`}>
            <span
              data-testid={`${item.testId}-badge`}
              className={`min-w-[22px] rounded-badge px-2 py-0.5 text-center font-mono text-[10px] font-semibold uppercase tracking-[0.05em] tnum ${
                isActive
                  ? 'border border-mint-700 bg-mint-900/40 text-mint-300'
                  : 'border border-graphite-600 bg-graphite-750 text-text-secondary'
              }`}
            >
              {state.count}
            </span>
          </span>
        )}
      </>
    );

    const title = collapsed ? item.label : item.description;

    if (isAccountHistory) {
      return (
        <button
          key={item.id}
          type="button"
          data-testid={item.testId}
          title={title}
          aria-label={collapsed ? item.label : undefined}
          aria-expanded={isDrawerOpen}
          onClick={() => {
            if (onOpenAccountHistoryProp) {
              onOpenAccountHistoryProp();
            } else {
              drawer?.openDrawer('HISTORY');
            }
            setMobileOpen(false);
          }}
          className={classes}
        >
          {content}
        </button>
      );
    }

    const workspaceId = item.id as Workspace;

    if (!onSelect) {
      return (
        <Link
          key={item.id}
          href={workspaceHref(workspaceId)}
          data-testid={item.testId}
          title={title}
          aria-label={collapsed ? item.label : undefined}
          aria-current={isActive ? 'page' : undefined}
          onClick={() => setMobileOpen(false)}
          className={classes}
        >
          {content}
        </Link>
      );
    }

    return (
      <button
        key={item.id}
        type="button"
        data-testid={item.testId}
        title={title}
        aria-label={collapsed ? item.label : undefined}
        aria-current={isActive ? 'page' : undefined}
        onClick={() => {
          onSelect(workspaceId);
          setMobileOpen(false);
        }}
        className={classes}
      >
        {content}
      </button>
    );
  };

  return (
    <>
      {/* Mobile workspace header bar */}
      <div className="md:hidden flex items-center justify-between gap-3 px-4 py-3 border-b border-default bg-canvas">
        <div className="flex items-center gap-3 min-w-0">
          <button
            ref={mobileTriggerRef}
            type="button"
            data-testid="mobile-nav-trigger"
            onClick={() => setMobileOpen(true)}
            aria-label="Open dashboard navigation"
            aria-expanded={mobileOpen}
            aria-controls="dashboard-sidebar"
            className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-input bg-surface border border-default text-text-primary hover:bg-elevated hover:border-strong focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring cursor-pointer"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="min-w-0 flex items-center gap-2">
            <ActiveIcon className="h-4 w-4 text-mint-400 shrink-0" />
            <div className="min-w-0">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-text-tertiary leading-none">
                Lab Analysis
              </div>
              <div className="font-sans text-sm font-bold text-text-primary truncate mt-0.5">
                {activeItem.label}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile overlay */}
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation overlay"
          onClick={() => setMobileOpen(false)}
          className="md:hidden fixed inset-0 z-[60] bg-canvas/80 focus:ring-2 focus:ring-focus focus:ring-offset-2"
        />
      )}

      {/* Single sidebar instance: accessible modal drawer on mobile, sticky collapsible sidebar on desktop/tablet */}
      <aside
        ref={sidebarRef}
        id="dashboard-sidebar"
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen ? true : undefined}
        aria-label="Dashboard navigation"
        className={`flex flex-col bg-canvas border-r border-default
          max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-[70] max-md:w-[min(84vw,300px)] max-md:transition-transform max-md:duration-200
          ${mobileOpen ? 'max-md:translate-x-0' : 'max-md:-translate-x-full max-md:invisible'}
          md:sticky md:top-20 md:h-[calc(100vh-5rem)] md:shrink-0 md:transition-[width] md:duration-200
          ${desktopWidthClass}`}
      >
        <div className="flex h-14 items-center justify-between gap-2 px-4 border-b border-default">
          <div className={`min-w-0 ${blockClass}`}>
            <div className="font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-text-tertiary">
              TrenchLabs
            </div>
            <div className="font-sans text-sm font-extrabold text-text-primary tracking-tight">
              Lab Analysis
            </div>
          </div>

          <div className={`flex items-center gap-1 ${collapsed ? 'md:mx-auto' : 'ml-auto'}`}>
            <button
              type="button"
              data-testid="sidebar-collapse-toggle"
              onClick={toggleCollapsed}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-expanded={!collapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden md:inline-flex h-10 w-10 items-center justify-center rounded-input border border-transparent text-text-secondary hover:bg-elevated hover:text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring cursor-pointer"
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
            <button
              ref={mobileCloseBtnRef}
              type="button"
              onClick={() => setMobileOpen(false)}
              className="md:hidden h-10 w-10 inline-flex items-center justify-center rounded-input text-text-secondary hover:bg-elevated hover:text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring cursor-pointer"
              aria-label="Close navigation"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <nav aria-label="Dashboard sections" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {availableItems.map(renderItem)}
        </nav>

        <div className={`px-4 pb-5 ${blockClass}`}>
          <div className="rounded-card border border-default bg-surface p-5">
            <div className="flex items-center gap-2 font-sans text-[11px] font-bold text-text-primary">
              <Shield className="h-3.5 w-3.5 text-mint-400" /> Research responsibly
            </div>
            <p className="mt-1 font-sans text-[10px] leading-relaxed text-text-secondary">
              Independent research terminal. Always DYOR and manage risk.
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
