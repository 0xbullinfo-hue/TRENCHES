'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { AlphaItem, Campaign, Chain } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { MetricText } from '@/components/primitives/formats';
import { TradeWorkspaceSkeleton } from '@/components/skeletons/TradeWorkspaceSkeleton';
import { toast } from '@/lib/ui/toast';
import {
  MembershipRestrictionScreen,
  type UserMembershipTier,
  type RestrictedCategory,
} from './MembershipRestrictionScreen';
import { useGenesisBalance, useOptionalVerificationDismissal } from '@/context/GenesisContext';
import { useOptionalAccountDrawer } from '@/context/AccountDrawerContext';
import { canFetchSessionEndpoints } from '@/lib/auth/sessionGate';
import {
  consumeVerificationReturnTo,
  hasMembershipForReturnTarget,
  initiateVerifiedNavigationOrRedirect,
} from '@/lib/verification-gate';
import { TokenArtwork } from './TokenArtwork';
import { AlphaCallCard } from './AlphaCallCard';
import { MarketDataBadge, compareChangeDesc, formatChangePct } from './MarketDataBadge';
import { SignalsGridSkeleton } from '@/components/dashboard/skeletons/SignalsGridSkeleton';
import { StakeFormSkeleton } from '@/components/dashboard/skeletons/StakeFormSkeleton';
import { StakeClientView, type InitialStakeData } from '@/components/stake/StakeClientView';
import { AlphaInspectorModal, getPrimaryMarketUrl } from './AlphaInspectorModal';
import { AlphaResearchDrawer } from './AlphaResearchDrawer';
import { CampaignSection } from '@/components/campaigns/CampaignSection';
import { ReviewQueueWorkspace } from '@/components/admin/ReviewQueueWorkspace';
import { SubmitAlphaWorkspace } from './SubmitAlphaWorkspace';
import { DashboardOverview } from './DashboardOverview';
import {
  DASHBOARD_TAB_EVENT,
  readNavigationFromSearch,
  useDashboardNavigation,
  type AlphaFeedTab,
  type DashboardWorkspace,
  type Workspace,
} from './DashboardNavigationContext';
import {
  FILTER_CHAINS,
  WorkspaceFilterBar,
  createDefaultFilterState,
  type WorkspaceFilterState,
} from './WorkspaceFilterBar';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  Pin,
  RefreshCw,
  ShieldAlert,
  Star,
} from 'lucide-react';

export type DashboardTab = Workspace;
type FilterableWorkspace = AlphaFeedTab;

const WORKSPACE_TITLES: Record<Workspace, { title: string; subtitle: string }> = {
  OVERVIEW: { title: 'Overview', subtitle: 'Membership status, live Alpha teaser, and active Raids' },
  ALPHA_FEED: { title: 'Alpha Feed', subtitle: 'Curated multi-chain Alpha Calls and Max Alpha research setups' },
  SUBMIT_ALPHA: { title: 'Submit Alpha', subtitle: 'PRO research submissions and editorial status tracker' },
  RAIDS: { title: 'Raids', subtitle: 'Community X reward campaigns and proof submissions' },
  STAKE: { title: 'Stake $H42', subtitle: 'StakePoint 60-day staking, transaction verification and PRO access' },
  REVIEW_QUEUE: { title: 'Review Queue', subtitle: 'Submission triage, content publishing, drafts and campaign management' },
};

const FILTER_PLACEHOLDERS: Record<FilterableWorkspace, string> = {
  ALPHA: 'Search Alpha Calls (token, ticker, CA, caller)...',
  MAX_ALPHA: 'Search Max Alpha calls (token, ticker, CA, caller)...',
};

export const IncubatorHub: React.FC = () => {
  const navCtx = useDashboardNavigation();
  const dismissal = useOptionalVerificationDismissal();
  const drawer = useOptionalAccountDrawer();
  const {
    authSession,
    authChecking,
    hasExpiredProStake,
    hasPublishedAlpha,
    verificationError,
    connected,
    connectWallet,
    isUnlocked,
    publicKeyBase58,
    shortAddress,
    tier,
    isAdmin,
    alphas,
    adminAlphas,
    adminActionError,
    watchlist,
    toggleWatchlist,
    favorites = [],
    toggleFavorite,
    favoriteError,
    clearFavoriteError,
    createAlphaCall,
    updateAlphaCall,
    togglePinCall,
    deleteAlphaCall,
    setCallOutcome,
    getAdminHeaders,
    apiLoading,
    apiError,
    needsSignature,
    verificationState,
    demoEnabled,
    demoPreset,
    refreshAll,
    requestUnlockSignature,
  } = useGenesisBalance();

  const [standaloneNav, setStandaloneNav] = useState<{ workspace: Workspace; feed: AlphaFeedTab }>(() =>
    typeof window !== 'undefined'
      ? readNavigationFromSearch(window.location.search)
      : { workspace: 'OVERVIEW', feed: 'ALPHA' }
  );
  const [selectedRaidId, setSelectedRaidId] = useState<string | null>(null);
  const [pendingRaidId, setPendingRaidId] = useState<string | null>(null);
  const currentTab: Workspace = navCtx ? navCtx.activeWorkspace : standaloneNav.workspace;
  const activeFeedTab: AlphaFeedTab = navCtx ? navCtx.alphaFeedTab : standaloneNav.feed;

  // Strictly isolated per-workspace filter states (Section 10)
  const [filtersByWorkspace, setFiltersByWorkspace] = useState<
    Record<FilterableWorkspace, WorkspaceFilterState>
  >(() => ({
    ALPHA: createDefaultFilterState(),
    MAX_ALPHA: createDefaultFilterState(),
  }));

  const updateWorkspaceFilter = useCallback(
    (ws: FilterableWorkspace, patch: Partial<WorkspaceFilterState>) => {
      setFiltersByWorkspace((prev) => ({
        ...prev,
        [ws]: { ...prev[ws], ...patch },
      }));
    },
    []
  );

  const resetWorkspaceFilters = useCallback((ws: FilterableWorkspace) => {
    setFiltersByWorkspace((prev) => ({
      ...prev,
      [ws]: createDefaultFilterState(),
    }));
  }, []);

  const navigateToTab = useCallback(
    (tab: Workspace, options?: { feed?: AlphaFeedTab; raidId?: string | null; explicitTabParam?: boolean }) => {
      if (typeof window !== 'undefined' && options?.raidId !== undefined) {
        const url = new URL(window.location.href);
        if (options.raidId) {
          url.searchParams.set('raidId', options.raidId);
        } else {
          url.searchParams.delete('raidId');
        }
        window.history.replaceState(window.history.state, '', url.toString());
        setSelectedRaidId(options.raidId);
      }

      const targetFeed: AlphaFeedTab =
        tab === 'ALPHA_FEED' ? (options?.feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA') : 'ALPHA';

      if (navCtx) {
        navCtx.selectWorkspace(tab, targetFeed);
        if (tab === 'OVERVIEW' && options?.explicitTabParam && typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          url.pathname = '/dashboard';
          url.searchParams.set('tab', 'OVERVIEW');
          window.history.replaceState({ tab: 'OVERVIEW' }, '', url.toString());
        }
        return;
      }

      setStandaloneNav({ workspace: tab, feed: targetFeed });
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (tab === 'OVERVIEW' && !options?.explicitTabParam) {
          url.searchParams.delete('tab');
          url.searchParams.delete('feed');
        } else if (tab === 'ALPHA_FEED') {
          url.searchParams.set('tab', 'ALPHA_FEED');
          url.searchParams.set('feed', targetFeed);
        } else {
          url.searchParams.set('tab', tab);
          url.searchParams.delete('feed');
        }
        window.history.pushState(
          { tab, ...(tab === 'ALPHA_FEED' ? { feed: targetFeed } : {}) },
          '',
          url.toString()
        );
        window.dispatchEvent(new Event(DASHBOARD_TAB_EVENT));
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      }
    },
    [navCtx]
  );

  const isLiveSessionMode = !demoEnabled || demoPreset === 'live';
  const isDemoSession = Boolean(
    !isLiveSessionMode &&
      demoEnabled &&
      connected &&
      demoPreset !== 'disconnected'
  );

  const isWalletVerified = canFetchSessionEndpoints(
    {
      connected,
      publicKeyBase58,
      needsSignature,
      verificationState,
      demoEnabled,
      demoPreset,
      authSession,
    },
    false
  );

  const isVerifiedAdmin = isLiveSessionMode
    ? Boolean(
        authSession.walletConnected &&
          authSession.cryptoVerified &&
          authSession.isAdmin
      )
    : Boolean(authSession.isAdmin || isAdmin);

  const currentMembershipTier: UserMembershipTier = useMemo(() => {
    if (!connected) return 'FREE';
    if (isLiveSessionMode) {
      if (!isWalletVerified || !authSession.cryptoVerified) return 'FREE';
      if (authSession.tier === 'pro') return 'PRO';
      if (authSession.tier === 'member') return 'MEMBER';
      return 'FREE';
    }
    if (tier.id === 'PRO') return 'PRO';
    if (tier.id === 'LAB_MEMBER') return 'MEMBER';
    return 'FREE';
  }, [connected, isLiveSessionMode, isWalletVerified, authSession.cryptoVerified, authSession.tier, tier.id]);

  // Preview entitlement reflects actual holding/staking tier only (no Admin -> Pro override per D1).
  const previewEntitlement = useMemo(
    () => ({
      isMember: Boolean(connected && (tier.id === 'PRO' || tier.id === 'LAB_MEMBER')),
      isPro: Boolean(connected && tier.id === 'PRO'),
    }),
    [connected, tier.id]
  );

  const handleSelectTab = useCallback(
    (tab: Workspace, feed?: AlphaFeedTab) => {
      const requestedFeed: AlphaFeedTab = feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA';
      if (
        isLiveSessionMode &&
        connected &&
        publicKeyBase58 &&
        !isWalletVerified &&
        !authChecking
      ) {
        if (tab === 'STAKE') {
          initiateVerifiedNavigationOrRedirect({
            target: { workspace: 'STAKE' },
            authSession: { ...authSession, walletConnected: true, walletAddress: publicKeyBase58, cryptoVerified: false },
            entitlement: previewEntitlement,
            clearDismissal: dismissal?.clearWalletDismissal,
            navigateToOverview: () => navigateToTab('OVERVIEW'),
          });
          return;
        }
        if (
          (tab === 'ALPHA_FEED' &&
            hasMembershipForReturnTarget({ workspace: 'ALPHA_FEED', feed: requestedFeed }, previewEntitlement)) ||
          (tab === 'SUBMIT_ALPHA' &&
            hasMembershipForReturnTarget({ workspace: 'SUBMIT_ALPHA' }, previewEntitlement))
        ) {
          const target =
            tab === 'ALPHA_FEED'
              ? ({ workspace: 'ALPHA_FEED', feed: requestedFeed } as const)
              : ({ workspace: 'SUBMIT_ALPHA' } as const);
          initiateVerifiedNavigationOrRedirect({
            target,
            authSession: { ...authSession, walletConnected: true, walletAddress: publicKeyBase58, cryptoVerified: false },
            entitlement: previewEntitlement,
            clearDismissal: dismissal?.clearWalletDismissal,
            navigateToOverview: () => navigateToTab('OVERVIEW'),
          });
          return;
        }
      }
      navigateToTab(tab, tab === 'ALPHA_FEED' ? { feed: requestedFeed } : undefined);
    },
    [
      authChecking,
      authSession,
      connected,
      dismissal,
      isLiveSessionMode,
      isWalletVerified,
      navigateToTab,
      previewEntitlement,
      publicKeyBase58,
    ]
  );

  // Sync standalone URL state when running isolated in tests without DashboardNavigationProvider
  useEffect(() => {
    if (navCtx) return;
    const handleSync = () => {
      setStandaloneNav(readNavigationFromSearch(window.location.search));
    };
    window.addEventListener('popstate', handleSync);
    window.addEventListener(DASHBOARD_TAB_EVENT, handleSync);
    return () => {
      window.removeEventListener('popstate', handleSync);
      window.removeEventListener(DASHBOARD_TAB_EVENT, handleSync);
    };
  }, [navCtx]);

  // Community Campaigns State
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(true);

  // Stake Workspace State (/api/stake/status, session-authenticated)
  const [stakeStatusData, setStakeStatusData] = useState<InitialStakeData | null>(null);
  const [stakeStatusLoading, setStakeStatusLoading] = useState(false);
  const [stakeStatusError, setStakeStatusError] = useState<string | null>(null);
  const [stakeRequiresAuth, setStakeRequiresAuth] = useState(false);

  const [inspectedToken, setInspectedToken] = useState<AlphaItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');

  const toastTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const showToast = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    if (type === 'error') {
      toast.error(msg);
    } else {
      toast.success(msg);
    }
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    toastTimeoutRef.current = setTimeout(() => setToastMessage(null), 3000);
  }, []);

  useEffect(() => {
    if (!favoriteError) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    showToast(favoriteError, 'error');
    clearFavoriteError?.();
  }, [favoriteError, clearFavoriteError, showToast]);

  const fetchCampaigns = useCallback(async () => {
    try {
      const url = publicKeyBase58
        ? `/api/campaigns?wallet=${encodeURIComponent(publicKeyBase58)}`
        : '/api/campaigns';
      const res = await fetch(url);
      const json = await res.json();
      if (res.ok && json.ok && Array.isArray(json.campaigns)) {
        setCampaigns(json.campaigns);
      }
    } catch (err) {
      console.error('[IncubatorHub] fetch campaigns error:', err);
    } finally {
      setCampaignsLoading(false);
    }
  }, [publicKeyBase58]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const url = publicKeyBase58
          ? `/api/campaigns?wallet=${encodeURIComponent(publicKeyBase58)}`
          : '/api/campaigns';
        const res = await fetch(url);
        const json = await res.json();
        if (active && res.ok && json.ok && Array.isArray(json.campaigns)) {
          setCampaigns(json.campaigns);
        }
      } catch (err) {
        console.error('[IncubatorHub] fetch campaigns error:', err);
      } finally {
        if (active) setCampaignsLoading(false);
      }
    };
    run();
    return () => {
      active = false;
    };
  }, [publicKeyBase58]);

  const handleCopyText = async (
    text: string,
    id: string,
    label?: string,
    e?: React.MouseEvent
  ) => {
    e?.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      if (label) {
        showToast(`Copied ${label} CA: ${text}`);
      }
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast('Failed to copy to clipboard. Please copy manually.', 'error');
    }
  };

  // Page-entry guard: connected-but-unverified users landing directly on ?tab=STAKE (or entitled gated tabs)
  // are redirected to Overview before Stake mounts, preserving their approved return destination (Amendment 04 §§2, 6, 10.2).
  useEffect(() => {
    if (!isLiveSessionMode || authChecking || !connected || !publicKeyBase58 || isWalletVerified) {
      return;
    }

    const entitlement = previewEntitlement;

    let active = true;

    if (currentTab === 'STAKE') {
      queueMicrotask(() => {
        if (!active) return;
        initiateVerifiedNavigationOrRedirect({
          target: { workspace: 'STAKE' },
          authSession: { ...authSession, walletConnected: true, walletAddress: publicKeyBase58, cryptoVerified: false },
          entitlement,
          clearDismissal: dismissal?.clearWalletDismissal,
          navigateToOverview: () => navigateToTab('OVERVIEW', { explicitTabParam: true }),
        });
      });
      return () => {
        active = false;
      };
    }

    if (
      (currentTab === 'ALPHA_FEED' &&
        hasMembershipForReturnTarget({ workspace: 'ALPHA_FEED', feed: activeFeedTab }, entitlement)) ||
      (currentTab === 'SUBMIT_ALPHA' && hasMembershipForReturnTarget({ workspace: 'SUBMIT_ALPHA' }, entitlement))
    ) {
      const target =
        currentTab === 'ALPHA_FEED'
          ? ({ workspace: 'ALPHA_FEED', feed: activeFeedTab } as const)
          : ({ workspace: 'SUBMIT_ALPHA' } as const);
      queueMicrotask(() => {
        if (!active) return;
        initiateVerifiedNavigationOrRedirect({
          target,
          authSession: { ...authSession, walletConnected: true, walletAddress: publicKeyBase58, cryptoVerified: false },
          entitlement,
          clearDismissal: dismissal?.clearWalletDismissal,
          navigateToOverview: () => navigateToTab('OVERVIEW'),
        });
      });
    }

    return () => {
      active = false;
    };
  }, [
    activeFeedTab,
    authChecking,
    authSession,
    connected,
    currentTab,
    dismissal,
    isLiveSessionMode,
    isWalletVerified,
    navigateToTab,
    previewEntitlement,
    publicKeyBase58,
  ]);

  // Automatic return after server-confirmed verification (consumed once, never auto-executes actions; D2)
  useEffect(() => {
    if (
      !isLiveSessionMode ||
      authChecking ||
      !authSession.walletConnected ||
      !authSession.cryptoVerified ||
      !authSession.walletAddress
    ) {
      return;
    }

    const returnRecord = consumeVerificationReturnTo(authSession.walletAddress, authSession);
    if (!returnRecord) return;

    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      switch (returnRecord.workspace) {
        case 'STAKE':
          navigateToTab('STAKE');
          break;
        case 'RAIDS':
          navigateToTab('RAIDS', { raidId: returnRecord.raidId ?? null });
          break;
        case 'ALPHA_FEED':
          navigateToTab('ALPHA_FEED', {
            feed: returnRecord.feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA',
          });
          break;
        case 'SUBMIT_ALPHA':
          navigateToTab('SUBMIT_ALPHA');
          break;
        default:
          break;
      }
    });

    return () => {
      active = false;
    };
  }, [authChecking, authSession, isLiveSessionMode, navigateToTab]);

  // Clear pending Raid ID only on a genuine connected -> disconnected transition
  const prevConnectedForPendingRaidRef = useRef(connected);
  useEffect(() => {
    const wasConnected = prevConnectedForPendingRaidRef.current;
    prevConnectedForPendingRaidRef.current = connected;
    if (wasConnected && !connected && pendingRaidId) {
      queueMicrotask(() => setPendingRaidId(null));
    }
  }, [connected, pendingRaidId]);

  // Amendment 04 §10.1: Guest clicks SUBMIT PROOF -> connect in place -> query server auth state
  // -> if verified allow normal flow, else save RAIDS return destination with raidId & redirect to Overview.
  const handleGuestSubmitProof = useCallback(
    (raidId: string) => {
      setSelectedRaidId(raidId);
      setPendingRaidId(raidId);
      connectWallet();
    },
    [connectWallet]
  );

  const handleRequireRaidVerification = useCallback(
    (raidId: string) => {
      if (!isLiveSessionMode || !connected || !publicKeyBase58 || isWalletVerified) return;
      const entitlement = {
        isMember: currentMembershipTier === 'MEMBER' || currentMembershipTier === 'PRO',
        isPro: currentMembershipTier === 'PRO',
      };
      setSelectedRaidId(raidId);
      initiateVerifiedNavigationOrRedirect({
        target: { workspace: 'RAIDS', raidId },
        authSession: { ...authSession, walletConnected: true, walletAddress: publicKeyBase58, cryptoVerified: false },
        entitlement,
        clearDismissal: dismissal?.clearWalletDismissal,
        navigateToOverview: () => navigateToTab('OVERVIEW'),
      });
    },
    [
      authSession,
      connected,
      currentMembershipTier,
      dismissal,
      isLiveSessionMode,
      isWalletVerified,
      navigateToTab,
      publicKeyBase58,
    ]
  );

  useEffect(() => {
    if (
      !pendingRaidId ||
      currentTab !== 'RAIDS' ||
      !isLiveSessionMode ||
      !connected ||
      !publicKeyBase58 ||
      authChecking
    ) {
      return;
    }

    const capturedRaidId = pendingRaidId;
    queueMicrotask(() => {
      setPendingRaidId(null);
      if (isWalletVerified) {
        setSelectedRaidId(capturedRaidId);
        return;
      }
      const entitlement = {
        isMember: currentMembershipTier === 'MEMBER' || currentMembershipTier === 'PRO',
        isPro: currentMembershipTier === 'PRO',
      };
      initiateVerifiedNavigationOrRedirect({
        target: { workspace: 'RAIDS', raidId: capturedRaidId },
        authSession: { ...authSession, walletConnected: true, walletAddress: publicKeyBase58, cryptoVerified: false },
        entitlement,
        clearDismissal: dismissal?.clearWalletDismissal,
        navigateToOverview: () => navigateToTab('OVERVIEW'),
      });
    });
  }, [
    authChecking,
    authSession,
    connected,
    currentMembershipTier,
    currentTab,
    dismissal,
    isLiveSessionMode,
    isWalletVerified,
    navigateToTab,
    pendingRaidId,
    publicKeyBase58,
  ]);

  // Sync raidId highlight/scroll when landing on RAIDS with ?raidId=
  useEffect(() => {
    if (currentTab !== 'RAIDS' || typeof window === 'undefined') return;
    const paramRaidId = new URLSearchParams(window.location.search).get('raidId');
    const targetRaidId = selectedRaidId || paramRaidId;
    if (!targetRaidId) return;
    const timer = setTimeout(() => {
      const el =
        document.querySelector(`[data-raid-id="${targetRaidId}"]`) ||
        document.querySelector(`[data-testid="campaign-card-${targetRaidId}"]`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);
    return () => clearTimeout(timer);
  }, [currentTab, selectedRaidId, campaigns.length]);

  // Legacy ?tab=WATCHLIST links redirect cleanly onto Overview and focus My Pinned Posts
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const rawTab = new URLSearchParams(window.location.search).get('tab')?.toUpperCase();
    if (rawTab === 'WATCHLIST' && currentTab === 'OVERVIEW') {
      const timer = setTimeout(() => {
        document.getElementById('pinned-posts')?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [currentTab]);

  const buildDemoStakeFixture = useCallback(
    (wallet: string): InitialStakeData => ({
      wallet,
      current_tier:
        currentMembershipTier === 'PRO'
          ? 'pro'
          : currentMembershipTier === 'MEMBER'
          ? 'member'
          : 'free',
      stake: {
        amount_raw: '0',
        amount_genesis: 0,
        amount_usd: 0,
        staked_at: null,
        unlocks_at: null,
        days_remaining: 0,
        status: 'none',
      },
      thresholds: {
        pro: {
          genesis_usd_price: 0,
          token_amount: '0',
        },
      },
      eligible_for_pro: false,
      gap_to_pro_usd: 100,
      stakepoint: {
        configured: false,
        program_configured: false,
        pool_configured: false,
      },
    }),
    [currentMembershipTier]
  );

  const syncStakeStatus = useCallback(
    async (isActive: () => boolean = () => true) => {
      if (!isWalletVerified) {
        if (!isLiveSessionMode && demoEnabled && connected && publicKeyBase58) {
          if (isActive()) {
            setStakeStatusData(buildDemoStakeFixture(publicKeyBase58));
            setStakeStatusError(null);
            setStakeRequiresAuth(false);
          }
          return;
        }
        if (isActive()) {
          setStakeStatusData(null);
          setStakeStatusError(null);
          setStakeRequiresAuth(connected);
        }
        return;
      }

      if (isActive()) {
        setStakeStatusLoading(true);
        setStakeStatusError(null);
        setStakeRequiresAuth(false);
      }
      try {
        const res = await fetch('/api/stake/status', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (!isActive()) return;
        if (res.status === 401) {
          setStakeStatusData(null);
          setStakeRequiresAuth(true);
          return;
        }
        if (!res.ok) {
          const json = await res.json().catch(() => ({}));
          throw new Error(json.message || 'Unable to load stake status.');
        }
        const json = (await res.json()) as InitialStakeData;
        if (isActive()) setStakeStatusData(json);
      } catch (err: unknown) {
        if (isActive()) {
          setStakeStatusError((err as Error)?.message || 'Failed to load staking status.');
        }
      } finally {
        if (isActive()) setStakeStatusLoading(false);
      }
    },
    [
      buildDemoStakeFixture,
      connected,
      demoEnabled,
      isLiveSessionMode,
      isWalletVerified,
      publicKeyBase58,
    ]
  );

  const fetchStakeStatus = useCallback(() => syncStakeStatus(), [syncStakeStatus]);

  useEffect(() => {
    if (currentTab !== 'STAKE') return;
    let active = true;
    queueMicrotask(() => {
      void syncStakeStatus(() => active);
    });
    return () => {
      active = false;
    };
  }, [currentTab, syncStakeStatus]);

  const isProTier = currentMembershipTier === 'PRO';

  const isCurrentTabAuthorized = useMemo(() => {
    switch (currentTab) {
      case 'OVERVIEW':
      case 'RAIDS':
      case 'STAKE':
        return true;
      case 'ALPHA_FEED':
        if (isVerifiedAdmin) return true;
        if (activeFeedTab === 'MAX_ALPHA') {
          return currentMembershipTier === 'PRO';
        }
        return currentMembershipTier === 'MEMBER' || currentMembershipTier === 'PRO';
      case 'SUBMIT_ALPHA':
        return currentMembershipTier === 'PRO' || isVerifiedAdmin;
      case 'REVIEW_QUEUE':
        return isVerifiedAdmin;
      default:
        return false;
    }
  }, [activeFeedTab, currentTab, currentMembershipTier, isVerifiedAdmin]);

  // Strictly scoped workspace datasets
  const alphaCallsList = useMemo(() => {
    if (currentMembershipTier === 'FREE' && !isVerifiedAdmin) return [];
    const canSeeProCalls = isProTier || isVerifiedAdmin;
    return alphas.filter((a) => {
      if (a.callType === 'WATCHLIST') return false;
      const isAlphaFeed =
        a.callType === 'ALPHA' ||
        (!a.callType && !a.isMaxAlpha) ||
        (canSeeProCalls && Boolean(a.destinations?.includes('ALPHA')));
      if (!isAlphaFeed) return false;
      if (!canSeeProCalls && (a.isMaxAlpha || a.callType === 'MAX_ALPHA')) return false;
      return true;
    });
  }, [alphas, currentMembershipTier, isProTier, isVerifiedAdmin]);

  const maxAlphaCallsList = useMemo(() => {
    if (currentMembershipTier !== 'PRO' && !isVerifiedAdmin) return [];
    return alphas.filter(
      (a) =>
        a.callType === 'MAX_ALPHA' ||
        Boolean(a.isMaxAlpha) ||
        Boolean(a.destinations?.includes('MAX_ALPHA'))
    );
  }, [alphas, currentMembershipTier, isVerifiedAdmin]);

  const totalPinnedCount = useMemo(() => {
    const savedCallCount =
      currentMembershipTier === 'FREE' && !isVerifiedAdmin
        ? 0
        : alphas.filter(
            (a) =>
              watchlist.includes(a.id) &&
              a.callType !== 'WATCHLIST' &&
              (isProTier || isVerifiedAdmin || (!a.isMaxAlpha && a.callType !== 'MAX_ALPHA'))
          ).length;
    const savedRaidCount = favorites.filter(
      (f) => f.kind === 'RAID' && campaigns.some((c) => c.id === f.id)
    ).length;
    return savedCallCount + savedRaidCount;
  }, [currentMembershipTier, alphas, watchlist, isProTier, isVerifiedAdmin, favorites, campaigns]);

  const alphaCallsCount = alphaCallsList.length;
  const [reviewQueueSubmittedCount, setReviewQueueSubmittedCount] = useState<number | null>(null);

  useEffect(() => {
    if (!isVerifiedAdmin) {
      const t = setTimeout(() => setReviewQueueSubmittedCount(null), 0);
      return () => clearTimeout(t);
    }
    let cancelled = false;
    const loadSubmittedBadge = async () => {
      try {
        const res = await fetch('/api/admin/alpha-submissions?status=SUBMITTED&page=1&pageSize=1', {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
        });
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (res.ok && json?.ok && typeof json.counts?.SUBMITTED === 'number') {
          setReviewQueueSubmittedCount(json.counts.SUBMITTED);
        } else {
          setReviewQueueSubmittedCount(null);
        }
      } catch {
        if (!cancelled) setReviewQueueSubmittedCount(null);
      }
    };
    const t = setTimeout(() => {
      void loadSubmittedBadge();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [isVerifiedAdmin]);

  // Publish live counts & role-based visibility to DashboardSidebar (Part 4.1, 4.4, D1)
  const setSidebarItemState = navCtx?.setItemState;
  useEffect(() => {
    if (!setSidebarItemState) return;
    setSidebarItemState({
      OVERVIEW: {
        count: totalPinnedCount > 0 ? totalPinnedCount : undefined,
      },
      ALPHA_FEED: {
        hidden: currentMembershipTier === 'FREE' && !isVerifiedAdmin,
        count:
          currentMembershipTier === 'FREE' && !isVerifiedAdmin
            ? undefined
            : alphaCallsCount,
      },
      RAIDS: {
        count: campaigns.length,
      },
      SUBMIT_ALPHA: {
        hidden: currentMembershipTier !== 'PRO' && !isVerifiedAdmin,
      },
      REVIEW_QUEUE: {
        hidden: !isVerifiedAdmin,
        count:
          isVerifiedAdmin &&
          typeof reviewQueueSubmittedCount === 'number' &&
          reviewQueueSubmittedCount > 0
            ? reviewQueueSubmittedCount
            : undefined,
      },
    });
  }, [
    setSidebarItemState,
    totalPinnedCount,
    currentMembershipTier,
    alphaCallsCount,
    campaigns.length,
    isVerifiedAdmin,
    reviewQueueSubmittedCount,
  ]);

  const activeFilterableWorkspace: FilterableWorkspace | null =
    currentTab === 'ALPHA_FEED' ? activeFeedTab : null;

  const activeFilterState = useMemo(
    () =>
      activeFilterableWorkspace
        ? filtersByWorkspace[activeFilterableWorkspace]
        : createDefaultFilterState(),
    [activeFilterableWorkspace, filtersByWorkspace]
  );

  const currentTabBaseAlphas = useMemo(() => {
    if (!isCurrentTabAuthorized || currentTab !== 'ALPHA_FEED') return [];
    return activeFeedTab === 'MAX_ALPHA' ? maxAlphaCallsList : alphaCallsList;
  }, [isCurrentTabAuthorized, currentTab, activeFeedTab, alphaCallsList, maxAlphaCallsList]);

  useEffect(() => {
    if (!connected || !authSession.cryptoVerified) {
      queueMicrotask(() => setInspectedToken(null));
    }
  }, [connected, authSession.cryptoVerified]);

  useEffect(() => {
    queueMicrotask(() => setInspectedToken(null));
  }, [publicKeyBase58]);

  useEffect(() => {
    if (typeof window === 'undefined' || currentTab !== 'ALPHA_FEED' || !isCurrentTabAuthorized) return;
    if (currentTabBaseAlphas.length === 0) return;
    const url = new URL(window.location.href);
    const callId = url.searchParams.get('callId') || url.searchParams.get('alphaId');
    if (!callId) return;
    const match = currentTabBaseAlphas.find(
      (item) => item.id === callId && !item.locked && !(item.isMaxAlpha && !isProTier && !isVerifiedAdmin)
    );
    if (match) {
      queueMicrotask(() => setInspectedToken(match));
    } else {
      url.searchParams.delete('callId');
      url.searchParams.delete('alphaId');
      window.history.replaceState(window.history.state, '', url.toString());
    }
  }, [currentTab, isCurrentTabAuthorized, currentTabBaseAlphas, isProTier, isVerifiedAdmin]);

  const chainCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: currentTabBaseAlphas.length };
    for (const ch of FILTER_CHAINS) {
      if (ch === 'ALL') continue;
      counts[ch] = currentTabBaseAlphas.filter((a) => a.chain === ch).length;
    }
    return counts;
  }, [currentTabBaseAlphas]);

  const filteredTokens = useMemo(() => {
    const q = activeFilterState.searchQuery.trim().toLowerCase();
    return currentTabBaseAlphas
      .filter((item) => {
        if (activeFilterState.selectedChain !== 'ALL' && item.chain !== activeFilterState.selectedChain) {
          return false;
        }
        if (q) {
          const matchName = item.name.toLowerCase().includes(q);
          const matchTicker = item.ticker.toLowerCase().includes(q);
          const matchCaller = item.caller.toLowerCase().includes(q);
          const matchChain = item.chain.toLowerCase().includes(q);
          const matchCa = item.ca?.toLowerCase().includes(q) ?? false;
          if (!matchName && !matchTicker && !matchCaller && !matchChain && !matchCa) {
            return false;
          }
        }
        switch (activeFilterState.activeFilter) {
          case 'PINNED':
            return item.pinned;
          case 'MOVERS':
            return item.change24hPct !== null && item.change24hPct >= 200;
          case 'NEW':
            return item.ageMinutes <= 180;
          case 'ALL':
          default:
            return true;
        }
      })
      .sort((a, b) => {
        if (activeFilterState.sortBy === 'PRIORITY') {
          if (a.pinned && !b.pinned) return -1;
          if (!a.pinned && b.pinned) return 1;
          return a.ageMinutes - b.ageMinutes;
        }
        if (activeFilterState.sortBy === 'MCAP') return b.marketCapUsd - a.marketCapUsd;
        if (activeFilterState.sortBy === 'CHANGE') return compareChangeDesc(a, b);
        if (activeFilterState.sortBy === 'TICKER') return a.ticker.localeCompare(b.ticker);
        if (activeFilterState.sortBy === 'STATUS') {
          return (a.lifecycleState || a.statusLabel || '').localeCompare(
            b.lifecycleState || b.statusLabel || ''
          );
        }
        return a.ageMinutes - b.ageMinutes;
      });
  }, [currentTabBaseAlphas, activeFilterState]);

  const pinnedCalls = useMemo(() => {
    if (!isCurrentTabAuthorized || currentTab !== 'ALPHA_FEED') return [];
    if (
      activeFilterState.activeFilter !== 'ALL' ||
      activeFilterState.selectedChain !== 'ALL' ||
      activeFilterState.searchQuery.trim()
    ) {
      return [];
    }
    return currentTabBaseAlphas.filter((a) => a.pinned);
  }, [isCurrentTabAuthorized, currentTab, currentTabBaseAlphas, activeFilterState]);

  const topAlphaMovers = useMemo(
    () => alphaCallsList.filter((a) => a.change24hPct !== null).sort(compareChangeDesc).slice(0, 4),
    [alphaCallsList]
  );

  // User-facing call card renderer (admin controls intentionally excluded outside Review Queue)
  const renderUserAlphaCard = (coin: AlphaItem) => {
    if (coin.isMaxAlpha && !isProTier && !isVerifiedAdmin) return null;
    return (
      <AlphaCallCard
        key={coin.id}
        coin={coin}
        isAdmin={false}
        isStarred={watchlist.includes(coin.id)}
        onInspect={setInspectedToken}
        onToggleWatchlist={toggleWatchlist}
      />
    );
  };

  return (
    <div className="space-y-6 pb-10">
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-card bg-surface border font-sans text-xs font-semibold flex items-center gap-2.5 ${toastType === 'error' ? 'border-status-error/30 text-status-error' : 'border-accent text-text-primary'
            }`}
        >
          {toastType === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-status-error shrink-0" />
          ) : (
            <Check className="w-4 h-4 text-mint-400 shrink-0" />
          )}
          <span className="truncate max-w-md">{toastMessage}</span>
        </div>
      )}

      {/* CONSISTENT LAB ANALYSIS DESTINATION HEADER */}
      {isDemoSession && (
        <div
          role="status"
          data-testid="demo-session-banner"
          className="bg-surface border border-default rounded-card p-5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs font-bold uppercase tracking-wider text-status-warning"
        >
          <span>DEMO / PREVIEW — NOT REAL ACCOUNT DATA</span>
          <span className="text-[11px] text-text-secondary font-normal">
            Preset: {demoPreset.toUpperCase()} · Financial mutations disabled
          </span>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-default">
        <div>
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-text-tertiary mb-1">
            Lab Analysis / {WORKSPACE_TITLES[currentTab].title}
          </div>
          <h2 className="font-sans text-workspace-title text-text-primary tracking-tight">
            {WORKSPACE_TITLES[currentTab].title}
          </h2>
          <p className="font-sans text-xs text-text-secondary mt-0.5">
            {WORKSPACE_TITLES[currentTab].subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {currentTab === 'ALPHA_FEED' && isCurrentTabAuthorized && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-tertiary">
              <AlertTriangle className="w-3.5 h-3.5 text-mint-400 shrink-0" />
              <span>Research only (DYOR)</span>
            </span>
          )}
        </div>
      </div>

      {/* OVERVIEW */}
      {currentTab === 'OVERVIEW' && (
        <DashboardOverview
          connected={connected}
          walletAddress={publicKeyBase58}
          shortAddress={shortAddress}
          tier={tier}
          isUnlocked={isUnlocked}
          isAdmin={isVerifiedAdmin}
          isVerified={
            isLiveSessionMode
              ? authSession.walletConnected && authSession.cryptoVerified
              : isWalletVerified
          }
          needsVerification={
            isLiveSessionMode
              ? authSession.walletConnected && !authSession.cryptoVerified
              : needsSignature ||
                verificationState === 'CONNECTED_UNVERIFIED' ||
                verificationState === 'VERIFICATION_FAILED'
          }
          isVerifying={apiLoading || verificationState === 'VERIFYING'}
          verificationError={verificationError}
          hasExpiredProStake={hasExpiredProStake}
          hasPublishedAlpha={hasPublishedAlpha}
          submissionNotifications={
            drawer?.actionableNotifications.filter((n) => !n.acknowledged) ?? []
          }
          pendingSubmissionCount={
            drawer?.actionableNotifications.filter((n) => !n.acknowledged).length ?? 0
          }
          authSession={isLiveSessionMode ? authSession : undefined}
          alphas={alphas}
          campaigns={campaigns}
          onConnectWallet={connectWallet}
          onVerifyWallet={() => requestUnlockSignature()}
          onOpenAlpha={(coin, destination) => {
            drawer?.markAlphaExplored(publicKeyBase58);
            handleSelectTab('ALPHA_FEED', destination);
            setInspectedToken(coin);
          }}
          onSelectTab={(tab, feed) => {
            if (tab === 'ALPHA' || (tab === 'ALPHA_FEED' && feed !== 'MAX_ALPHA')) {
              drawer?.markAlphaExplored(publicKeyBase58);
              handleSelectTab('ALPHA_FEED', 'ALPHA');
            } else if (tab === 'MAX_ALPHA' || (tab === 'ALPHA_FEED' && feed === 'MAX_ALPHA')) {
              drawer?.markAlphaExplored(publicKeyBase58);
              handleSelectTab('ALPHA_FEED', 'MAX_ALPHA');
            } else if (tab === 'SOCIAL' || tab === 'RAIDS') {
              handleSelectTab('RAIDS');
            } else if (tab === 'STAKE') {
              handleSelectTab('STAKE');
            } else if (tab === 'SUBMIT_ALPHA') {
              handleSelectTab('SUBMIT_ALPHA');
            } else if (tab === 'REVIEW_QUEUE') {
              handleSelectTab('REVIEW_QUEUE');
            }
          }}
        />
      )}

      {/* DEDICATED REVIEW QUEUE / ADMIN WORKSPACE (Strictly fail-closed on client + cryptographically enforced on API) */}
      {currentTab === 'REVIEW_QUEUE' && (
        <div
          role="tabpanel"
          id="tabpanel-review-queue"
          aria-labelledby="tab-review-queue"
          tabIndex={0}
          className="focus:ring-2 focus:ring-focus focus:ring-offset-2 rounded-card"
        >
          {!isVerifiedAdmin ? (
            <div
              data-testid="admin-unauthorized-panel"
              className="bg-surface border border-default rounded-card p-6 text-center space-y-4 max-w-xl mx-auto"
            >
              <div className="w-12 h-12 rounded-card bg-status-error/10 border border-status-error/30 text-status-error flex items-center justify-center mx-auto">
                <ShieldAlert className="w-6 h-6" />
              </div>
              <div className="space-y-1.5">
                <h3 className="font-sans text-lg font-black text-text-primary uppercase tracking-tight">
                  Administrator Access Required
                </h3>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Only the authorized Master Admin wallet can access the Review Queue, publishing controls, drafts, and Raid campaign approvals.
                </p>
              </div>
              <Button
                type="button"
                variant="primary"
                size="md"
                onClick={() => handleSelectTab('OVERVIEW')}
                className="text-xs font-black uppercase"
              >
                Return to Overview
              </Button>
            </div>
          ) : (
            <div data-testid="review-queue-workspace">
              <ErrorBoundary panelName="Review Queue Desk">
                <ReviewQueueWorkspace
                  items={adminAlphas && adminAlphas.length > 0 ? adminAlphas : alphas}
                  campaigns={campaigns}
                  adminActionError={adminActionError}
                  onCreateCall={createAlphaCall}
                  onUpdateCall={updateAlphaCall}
                  onDeleteCall={deleteAlphaCall}
                  onTogglePin={togglePinCall}
                  onSetOutcome={setCallOutcome}
                  onInspect={setInspectedToken}
                  onToast={showToast}
                  getAdminHeaders={
                    getAdminHeaders ??
                    (async () => ({}))
                  }
                  onSubmittedCountChange={setReviewQueueSubmittedCount}
                />
              </ErrorBoundary>
            </div>
          )}
        </div>
      )}

      {/* OTHER FEATURE WORKSPACES */}
      {currentTab !== 'OVERVIEW' && currentTab !== 'REVIEW_QUEUE' && (
        <div id="feed-tabs" className="space-y-5">
          <div
            role="tabpanel"
            id={`tabpanel-${currentTab.toLowerCase()}`}
            aria-labelledby={`tab-${currentTab.toLowerCase()}`}
            tabIndex={0}
            className="min-h-[480px] focus:ring-2 focus:ring-focus focus:ring-offset-2 rounded-card"
          >
            {currentTab === 'STAKE' ? (
              !connected ? (
                <div
                  data-testid="stake-disconnected-card"
                  className="bg-surface border border-default rounded-card p-6 max-w-xl mx-auto space-y-5"
                >
                  <div className="space-y-1">
                    <div className="font-mono text-xs font-bold uppercase tracking-wider text-mint-400">
                      UNLOCK PRO ACCESS
                    </div>
                    <h3 className="font-sans text-xl font-extrabold text-text-primary uppercase tracking-tight">
                      Stake $H42 for PRO Access
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono text-xs">
                    <div className="p-3.5 rounded-input bg-graphite-850 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-text-secondary">CURRENT STATUS</div>
                      <div className="font-bold text-text-primary uppercase">CONNECT WALLET</div>
                    </div>
                    <div className="p-3.5 rounded-input bg-graphite-850 space-y-1">
                      <div className="text-[10px] font-bold uppercase text-text-secondary">PRO REQUIREMENT</div>
                      <div className="font-bold text-mint-400 uppercase">
                        100 USD EQUIVALENT STAKED · 60-DAY LOCK
                      </div>
                    </div>
                  </div>

                  <Button
                    type="button"
                    theme="ink"
                    variant="primary"
                    size="md"
                    data-testid="connect-to-stake-btn"
                    onClick={connectWallet}
                    className="w-full h-10 font-sans text-xs font-bold uppercase tracking-wider"
                  >
                    CONNECT TO STAKE
                  </Button>
                </div>
              ) : isLiveSessionMode && (!isWalletVerified || (authChecking && !stakeStatusData)) ? (
                <div data-testid="stake-premount-guard" className="max-w-[560px] mx-auto py-2">
                  <StakeFormSkeleton />
                </div>
              ) : (
                <div data-testid="stake-workspace" className="max-w-[560px] mx-auto space-y-4">
                  {stakeStatusLoading ? (
                    <StakeFormSkeleton />
                  ) : stakeStatusError ? (
                    <div
                      role="alert"
                      className="bg-surface border border-default rounded-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 text-status-error text-xs font-semibold">
                        <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                        <span>{stakeStatusError}</span>
                      </div>
                      <Button
                        type="button"
                        theme="ink"
                        variant="secondary"
                        size="sm"
                        onClick={fetchStakeStatus}
                        className="font-mono text-xs font-bold shrink-0"
                      >
                        <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
                        Retry
                      </Button>
                    </div>
                  ) : stakeStatusData ? (
                    <div className="space-y-4">
                      <div className="bg-surface border border-default rounded-card p-5 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary">
                          Verify &amp; Confirm StakePoint Transaction
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            theme="ink"
                            variant="ghost"
                            size="sm"
                            onClick={fetchStakeStatus}
                            className="h-10 px-2.5 text-xs font-mono text-text-secondary hover:text-text-primary"
                          >
                            <RefreshCw className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                            Refresh
                          </Button>
                          <Link
                            href="/dashboard/stake"
                            className="inline-flex items-center gap-1 text-xs font-mono font-semibold text-mint-400 hover:text-mint-300 hover:underline rounded px-1 focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
                          >
                            <span>Full view</span>
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                      <ErrorBoundary panelName="Stake Verification">
                        <StakeClientView
                          key={stakeStatusData.wallet}
                          initialData={stakeStatusData}
                          embedded
                        />
                      </ErrorBoundary>
                    </div>
                  ) : stakeRequiresAuth ? (
                    <StakeFormSkeleton />
                  ) : null}
                </div>
              )
            ) : currentTab === 'RAIDS' ? (
              <div className="space-y-4">
                <ErrorBoundary panelName="Raid Campaigns">
                  <CampaignSection
                    userWallet={publicKeyBase58}
                    isAdmin={false}
                    campaigns={campaigns}
                    loading={campaignsLoading}
                    selectedRaidId={selectedRaidId}
                    favoritedIds={favorites.filter((f) => f.kind === 'RAID').map((f) => f.id)}
                    onToggleFavorite={connected && toggleFavorite ? (campaignId) => toggleFavorite('RAID', campaignId) : undefined}
                    onRefresh={fetchCampaigns}
                    onGuestSubmitProof={handleGuestSubmitProof}
                    onRequireVerificationRedirect={handleRequireRaidVerification}
                  />
                </ErrorBoundary>
              </div>
            ) : currentTab === 'ALPHA_FEED' ? (
              <div className="space-y-5">
                {(currentMembershipTier !== 'FREE' || isVerifiedAdmin) && (
                  <div
                    role="tablist"
                    aria-label="Alpha Feed categories"
                    data-testid="alpha-feed-tabs"
                    className="inline-flex items-center gap-1 p-1 rounded-input bg-surface border border-default"
                  >
                    <button
                      type="button"
                      role="tab"
                      data-testid="alpha-feed-tab-alpha"
                      aria-selected={activeFeedTab === 'ALPHA'}
                      onClick={() => handleSelectTab('ALPHA_FEED', 'ALPHA')}
                      className={`h-10 px-4 rounded-badge font-mono text-xs font-bold transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring cursor-pointer ${
                        activeFeedTab === 'ALPHA'
                          ? 'bg-elevated text-mint-400 border border-accent'
                          : 'text-text-secondary hover:text-text-primary border border-transparent'
                      }`}
                    >
                      Alpha Calls
                    </button>
                    <button
                      type="button"
                      role="tab"
                      data-testid="alpha-feed-tab-max-alpha"
                      aria-selected={activeFeedTab === 'MAX_ALPHA'}
                      onClick={() => handleSelectTab('ALPHA_FEED', 'MAX_ALPHA')}
                      className={`h-10 px-4 rounded-badge font-mono text-xs font-bold transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring cursor-pointer ${
                        activeFeedTab === 'MAX_ALPHA'
                          ? 'bg-elevated text-mint-400 border border-accent'
                          : 'text-text-secondary hover:text-text-primary border border-transparent'
                      }`}
                    >
                      MAX Alpha
                    </button>
                  </div>
                )}

                {!isCurrentTabAuthorized ? (
                  <MembershipRestrictionScreen
                    category={activeFeedTab === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA_FEED'}
                    userTier={currentMembershipTier}
                    onUpgradeClick={() => {
                      if (!connected) {
                        connectWallet();
                      } else {
                        handleSelectTab('STAKE');
                      }
                    }}
                  />
                ) : (
                  <ErrorBoundary
                    panelName={activeFeedTab === 'MAX_ALPHA' ? 'Max Alpha Feed' : 'Alpha Calls Feed'}
                  >
                    <div className="space-y-5">
                      {apiError && (
                        <div role="alert" className="bg-surface border border-default rounded-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 font-sans text-xs">
                          <div className="flex items-center gap-2.5 text-status-error font-semibold">
                            <AlertTriangle className="w-4 h-4 shrink-0" />
                            <span>RPC / Telemetry Notice: {apiError}</span>
                          </div>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => refreshAll()}
                            className="font-mono text-xs font-bold shrink-0"
                          >
                            Retry Connection ⟳
                          </Button>
                        </div>
                      )}

                      {/* Pinned Priority Section (Alpha & Max Alpha unfiltered view only) */}
                      {pinnedCalls.length > 0 && (
                        <div className="space-y-3">
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] inline-flex items-center gap-1.5">
                              <Pin className="w-3.5 h-3.5 text-mint-400" />
                              <span>PINNED PRIORITY ({pinnedCalls.length})</span>
                            </span>
                            <span className="font-sans text-xs text-text-secondary">
                              High-priority setups highlighted for this workspace
                            </span>
                          </div>

                          <div className="grid grid-cols-1 gap-5 items-stretch">
                            {pinnedCalls.map(renderUserAlphaCard)}
                          </div>
                        </div>
                      )}

                      {/* Page-Specific Isolated Filter Bar */}
                      {activeFilterableWorkspace && (
                        <WorkspaceFilterBar
                          workspaceId={activeFilterableWorkspace}
                          searchPlaceholder={FILTER_PLACEHOLDERS[activeFilterableWorkspace]}
                          state={activeFilterState}
                          chainCounts={chainCounts}
                          totalFilteredCount={filteredTokens.length}
                          onChange={(patch) => updateWorkspaceFilter(activeFilterableWorkspace, patch)}
                          onReset={() => resetWorkspaceFilters(activeFilterableWorkspace)}
                        />
                      )}

                      {/* Grid vs Table View */}
                      {activeFilterState.viewMode === 'GRID' ? (
                        <Suspense fallback={<SignalsGridSkeleton cols={3} rows={1} />}>
                          {apiLoading && alphas.length === 0 ? (
                            <SignalsGridSkeleton cols={3} rows={1} />
                          ) : filteredTokens.length === 0 ? (
                            <EmptyState
                              message="No calls match active filters in this workspace."
                              actionLabel="Clear filters"
                              onAction={() =>
                                activeFilterableWorkspace && resetWorkspaceFilters(activeFilterableWorkspace)
                              }
                            />
                          ) : (
                            <div className="grid grid-cols-1 gap-5 items-stretch">
                              {filteredTokens.map(renderUserAlphaCard)}
                            </div>
                          )}
                        </Suspense>
                      ) : apiLoading && alphas.length === 0 ? (
                        <TradeWorkspaceSkeleton rows={6} />
                      ) : (
                        <div className="rounded-card bg-surface border border-default overflow-x-auto">
                          <table className="w-full text-left border-collapse min-w-[740px]">
                            <thead>
                              <tr className="border-b border-default bg-surface font-mono text-[11px] text-text-secondary uppercase tracking-wider">
                                <th className="py-3.5 px-4 font-bold">Token &amp; Chain</th>
                                <th className="py-3.5 px-4 font-bold">Contract Address (CA)</th>
                                <th className="py-3.5 px-4 text-right font-bold">Entry MC</th>
                                <th className="py-3.5 px-4 text-right font-bold">Current MC</th>
                                <th className="py-3.5 px-4 text-center font-bold">Risk Ratio</th>
                                <th className="py-3.5 px-4 font-bold">Take Profit</th>
                                <th className="py-3.5 px-4 text-right font-bold">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-default font-sans text-xs">
                              {filteredTokens.length === 0 ? (
                                <tr>
                                  <td colSpan={7} className="py-10 text-center space-y-3">
                                    <p className="text-text-secondary font-mono text-xs">
                                      No calls match active filters in this workspace.
                                    </p>
                                    {activeFilterableWorkspace && (
                                      <Button
                                        type="button"
                                        variant="secondary"
                                        size="sm"
                                        onClick={() => resetWorkspaceFilters(activeFilterableWorkspace)}
                                      >
                                        Clear filters
                                      </Button>
                                    )}
                                  </td>
                                </tr>
                              ) : (
                                filteredTokens.map((token) => {
                                  const marketUrl = getPrimaryMarketUrl(token);
                                  const starred = watchlist.includes(token.id);
                                  return (
                                    <tr
                                      key={token.id}
                                      tabIndex={0}
                                      role="row"
                                      aria-label={`Inspect ${token.name} (${token.ticker})`}
                                      onClick={() => setInspectedToken(token)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          setInspectedToken(token);
                                        }
                                      }}
                                      className="hover:bg-elevated transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                    >
                                      <td className="py-3.5 px-4">
                                        <div className="flex items-center gap-3">
                                          <TokenArtwork
                                            art={token.art}
                                            logoUrl={token.logoUrl}
                                            ticker={token.ticker}
                                            size="sm"
                                            chain={token.chain}
                                            quoteToken={token.quoteToken}
                                          />
                                          <div>
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="font-bold text-text-primary">{token.name}</span>
                                              <span className="font-mono text-xs text-mint-400 font-bold">
                                                {token.ticker}
                                              </span>
                                              {token.outcome === 'PROFIT' && (
                                                <span className="px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                                                  PROFIT ✓
                                                </span>
                                              )}
                                              {token.outcome === 'LOSS' && (
                                                <span className="px-2 py-0.5 rounded-badge border border-status-error/40 bg-status-error/10 text-status-error font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                                                  LOSS ✕
                                                </span>
                                              )}
                                            </div>
                                            <div className="font-mono text-[11px] text-text-secondary flex items-center gap-2 mt-0.5">
                                              <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-tertiary text-[10px] font-semibold uppercase tracking-[0.05em]">
                                                {token.chain}
                                              </span>
                                              <span>&bull;</span>
                                              <span>{token.age}</span>
                                            </div>
                                          </div>
                                        </div>
                                      </td>

                                      <td className="py-3.5 px-4 font-mono text-xs">
                                        {token.ca && (
                                          <Button
                                            type="button"
                                            variant="secondary"
                                            size="sm"
                                            onClick={(e) =>
                                              handleCopyText(token.ca!, `tbl-${token.id}`, token.ticker, e)
                                            }
                                            className="h-8 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-input bg-graphite-850 hover:bg-elevated border border-default text-text-primary font-semibold tnum text-xs"
                                          >
                                            <span>
                                              {token.ca.slice(0, 6)}...{token.ca.slice(-4)}
                                            </span>
                                            {copiedId === `tbl-${token.id}` ? (
                                              <Check className="w-3.5 h-3.5 text-mint-400 shrink-0" />
                                            ) : (
                                              <Copy className="w-3.5 h-3.5 text-mint-400 shrink-0" />
                                            )}
                                          </Button>
                                        )}
                                      </td>

                                      <td className="py-3.5 px-4 text-right font-mono tnum">
                                        <div className="font-bold text-text-primary text-sm">
                                          <MetricText value={token.entryMarketCap || null} />
                                        </div>
                                      </td>

                                      <td className="py-3.5 px-4 text-right font-mono tnum">
                                        <div className="font-black text-mint-400 text-sm">
                                          <MetricText value={token.marketCap || null} />
                                        </div>
                                      </td>

                                      <td className="py-3.5 px-4 text-center font-mono text-xs">
                                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-graphite-750 border border-graphite-600">
                                          <span className="text-text-primary font-bold">Lvl {token.risk}/5</span>
                                          <span className="text-text-tertiary">&bull;</span>
                                          <span className="text-mint-400 font-bold">
                                            {token.riskRewardRatio || '2.5:1'}
                                          </span>
                                        </div>
                                      </td>

                                      <td className="py-3.5 px-4 font-mono text-xs">
                                        <div className="flex flex-wrap items-center gap-1">
                                          {token.takeProfits.map((tp) => (
                                            <span
                                              key={tp.label}
                                              className={`px-2 py-0.5 rounded-badge text-[10px] font-semibold uppercase tracking-[0.05em] border ${tp.hit
                                                ? 'border-mint-700 bg-mint-900/40 text-mint-300'
                                                : 'border-graphite-600 bg-graphite-750 text-text-tertiary'
                                                }`}
                                            >
                                              {tp.label}
                                              {tp.hit ? ' ✓' : ''}
                                            </span>
                                          ))}
                                        </div>
                                      </td>

                                      <td className="py-3.5 px-4 text-right font-sans text-xs">
                                        <div className="inline-flex items-center gap-1.5">
                                          <button
                                            type="button"
                                            aria-label={starred ? 'Remove from Watchlist' : 'Add to Watchlist'}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              toggleWatchlist(token.id);
                                            }}
                                            className="h-8 w-8 rounded-input bg-graphite-850 hover:bg-elevated border border-default inline-flex items-center justify-center cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                            title="Toggle Watchlist"
                                          >
                                            <Star
                                              className={`w-3.5 h-3.5 ${starred ? 'text-status-warning fill-status-warning' : 'text-text-tertiary'
                                                }`}
                                            />
                                          </button>
                                          <a
                                            href={marketUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            onClick={(e) => e.stopPropagation()}
                                            className="h-8 inline-flex items-center gap-1 px-3 rounded-input bg-graphite-850 hover:bg-elevated border border-default hover:border-accent text-text-primary font-extrabold focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                          >
                                            <span>Market</span>
                                            <ExternalLink className="w-3.5 h-3.5 text-mint-400" />
                                          </a>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {/* Top Performing Alpha Calls (exclusive to Alpha inner feed — avoids duplication) */}
                      {activeFeedTab === 'ALPHA' && topAlphaMovers.length > 0 && (
                        <div className="bg-surface border border-default rounded-card p-5 space-y-4">
                          <div className="pb-3 border-b border-default">
                            <h3 className="font-sans text-base font-extrabold text-text-primary">
                              Top Performing Alpha Calls
                            </h3>
                            <p className="font-sans text-xs text-text-secondary">
                              Click any call to inspect setup telemetry or open external market links
                            </p>
                          </div>

                          <div className="divide-y divide-default">
                            {topAlphaMovers.map((coin, idx) => {
                              const marketUrl = getPrimaryMarketUrl(coin);
                              return (
                                <div
                                  key={coin.id}
                                  className="py-3 flex items-center justify-between gap-3 hover:bg-elevated px-2 rounded-input transition-colors"
                                >
                                  <button
                                    type="button"
                                    aria-label={`Inspect ${coin.name} (${coin.ticker})`}
                                    onClick={() => setInspectedToken(coin)}
                                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer rounded-input focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                  >
                                    <span className="font-mono text-xs text-text-tertiary w-4 tnum">
                                      {idx + 1}
                                    </span>
                                    <TokenArtwork
                                      art={coin.art}
                                      logoUrl={coin.logoUrl}
                                      ticker={coin.ticker}
                                      size="sm"
                                      chain={coin.chain}
                                      quoteToken={coin.quoteToken}
                                    />
                                    <div className="min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-sans font-bold text-sm text-text-primary truncate">
                                          {coin.name}
                                        </span>
                                        <span className="font-mono text-xs text-mint-400 font-bold">
                                          {coin.ticker}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                                          {coin.chain}
                                        </span>
                                      </div>

                                      <div className="flex flex-wrap items-center gap-2 mt-1 font-mono text-xs text-text-secondary">
                                        <span className="tnum">
                                          MC {coin.marketCap} &bull; {coin.riskRewardRatio} &bull; TP{' '}
                                          {coin.takeProfits.map((t) => t.label).join('/')}
                                        </span>
                                        <MarketDataBadge item={coin} />
                                      </div>
                                    </div>
                                  </button>

                                  <div className="text-right font-mono tnum shrink-0">
                                    <div
                                      className={`text-sm font-bold ${coin.change24hPct !== null && coin.change24hPct < 0 ? 'text-price-down' : 'text-price-up'
                                        }`}
                                    >
                                      <MetricText value={formatChangePct(coin.change24hPct)} />
                                    </div>
                                    <a
                                      href={marketUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="inline-flex items-center gap-1 text-xs text-mint-400 hover:underline mt-1 font-bold rounded focus:ring-2 focus:ring-focus focus:ring-offset-2"
                                    >
                                      <span>Open Market</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </ErrorBoundary>
                )}
              </div>
            ) : !isCurrentTabAuthorized ? (
              <div className="space-y-5">
                <MembershipRestrictionScreen
                  category="SUBMIT_ALPHA"
                  userTier={currentMembershipTier}
                  onUpgradeClick={() => {
                    if (!connected) {
                      connectWallet();
                    } else {
                      handleSelectTab('STAKE');
                    }
                  }}
                />
                {connected && authSession.cryptoVerified && currentTab === 'SUBMIT_ALPHA' && (
                  <SubmitAlphaWorkspace
                    canSubmit={false}
                    isVerifiedSession={true}
                  />
                )}
              </div>
            ) : (
              <SubmitAlphaWorkspace
                canSubmit={true}
                isVerifiedSession={Boolean(connected && authSession.cryptoVerified)}
              />
            )}
          </div>
        </div>
      )}

      {/* INSPECTOR MODAL / RESEARCH DRAWER */}
      <ErrorBoundary panelName="Call Inspector">
        {currentTab === 'ALPHA_FEED' ? (
          <AlphaResearchDrawer
            token={inspectedToken}
            onClose={() => {
              setInspectedToken(null);
              if (typeof window !== 'undefined') {
                const url = new URL(window.location.href);
                if (url.searchParams.has('callId') || url.searchParams.has('alphaId')) {
                  url.searchParams.delete('callId');
                  url.searchParams.delete('alphaId');
                  window.history.replaceState(window.history.state, '', url.toString());
                }
              }
            }}
            isStarred={inspectedToken ? watchlist.includes(inspectedToken.id) : false}
            onToggleWatchlist={toggleWatchlist}
          />
        ) : (
          <AlphaInspectorModal
            token={inspectedToken}
            onClose={() => setInspectedToken(null)}
            showAdminControls={currentTab === 'REVIEW_QUEUE'}
          />
        )}
      </ErrorBoundary>
    </div>
  );
};
