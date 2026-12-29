'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useGenesisBalance } from './GenesisContext';
import type { Campaign, SubmissionStatus } from '@/lib/types';

export type AccountDrawerTab =
  | 'CONTENT'
  | 'HISTORY'
  | 'NOTIFICATIONS'
  | 'WALLET'
  | 'GETTING_STARTED';

export interface SubmissionNotificationItem {
  id: string;
  campaignId: string;
  campaignTitle: string;
  status: SubmissionStatus;
  updatedAt: string;
  acknowledged: boolean;
}

export interface AccountDrawerContextValue {
  isOpen: boolean;
  activeTab: AccountDrawerTab;
  openDrawer: (explicitTab?: AccountDrawerTab) => void;
  closeDrawer: () => void;
  setActiveTab: (tab: AccountDrawerTab) => void;
  showGettingStartedTab: boolean;
  telegramConnected: boolean;
  setTelegramConnected: (connected: boolean) => void;
  alphaExplored: boolean;
  markAlphaExplored: (wallet?: string | null) => void;
  onboardingDismissed: boolean;
  markOnboardingDismissed: (wallet?: string | null) => void;
  showFirstOpenHelper: boolean;
  dismissFirstOpenHelper: () => void;
  actionableNotifications: SubmissionNotificationItem[];
  hasPendingSubmissionNotification: boolean;
  acknowledgeSubmissionNotifications: () => void;
  refreshDrawerActivity: () => Promise<void>;
}

const AccountDrawerContext = createContext<AccountDrawerContextValue | undefined>(
  undefined
);

const ONBOARDING_DISMISSED_KEY = (wallet: string) =>
  `trenchlabs_onboarding_dismissed_v1:${wallet}`;
const ALPHA_EXPLORED_KEY = (wallet: string) =>
  `trenchlabs_alpha_explored_v1:${wallet}`;
const FIRST_OPEN_HELPER_SESSION_KEY = (wallet: string) =>
  `trenchlabs:drawer_helper_dismissed:${wallet.toLowerCase()}`;

export const SUBMISSION_UPDATED_EVENT = 'trenchlabs:submission-updated';

function readOnboardingDismissed(wallet: string | null | undefined): boolean {
  if (!wallet || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ONBOARDING_DISMISSED_KEY(wallet)) === 'true';
  } catch {
    return false;
  }
}

function readAlphaExplored(wallet: string | null | undefined): boolean {
  if (!wallet || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ALPHA_EXPLORED_KEY(wallet)) === 'true';
  } catch {
    return false;
  }
}

function readHelperDismissedInSession(walletKey: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(FIRST_OPEN_HELPER_SESSION_KEY(walletKey)) === 'true';
  } catch {
    return false;
  }
}

export function AccountDrawerProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { authSession, isUnlocked, demoEnabled, demoPreset } =
    useGenesisBalance();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTabState] = useState<AccountDrawerTab>('CONTENT');
  const [telegramConnected, setTelegramConnected] = useState(false);
  const [alphaExplored, setAlphaExplored] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [acknowledgedKeys, setAcknowledgedKeys] = useState<Set<string>>(() => new Set());
  const [campaignsSnapshot, setCampaignsSnapshot] = useState<Campaign[]>([]);
  const [helperDismissedWallets, setHelperDismissedWallets] = useState<Set<string>>(
    () => new Set()
  );

  const activeWallet = authSession.walletConnected ? authSession.walletAddress : null;
  const walletSessionKey = activeWallet ? activeWallet.toLowerCase() : 'guest';
  const isLive = !demoEnabled || demoPreset === 'live';
  const activityGenerationRef = useRef(0);
  const activeWalletRef = useRef<string | null>(activeWallet);
  useEffect(() => {
    activeWalletRef.current = activeWallet;
  }, [activeWallet]);

  // Clear stale campaign notifications/activity immediately on wallet switch or disconnect
  useEffect(() => {
    activityGenerationRef.current += 1;
    queueMicrotask(() => {
      setCampaignsSnapshot([]);
      setOnboardingDismissed(readOnboardingDismissed(activeWallet));
      setAlphaExplored(readAlphaExplored(activeWallet));
    });
  }, [activeWallet]);

  // Fetch authoritative Telegram connected state strictly when server-verified
  const syncTelegramStatus = useCallback(async () => {
    if (!isLive || !authSession.walletConnected || !authSession.cryptoVerified) {
      setTelegramConnected(false);
      return;
    }
    const targetWallet = authSession.walletAddress;
    try {
      const res = await fetch('/api/verification/status', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (activeWalletRef.current !== targetWallet) return;
      if (!res.ok) {
        setTelegramConnected(false);
        return;
      }
      const data = await res.json().catch(() => null);
      if (activeWalletRef.current !== targetWallet) return;
      const isTgLinked = Boolean(
        data?.telegram?.connected || data?.telegram?.identity_status === 'connected'
      );
      setTelegramConnected(isTgLinked);
    } catch {
      // preserve false on failure rather than falling back to optimistic storage
      if (activeWalletRef.current === targetWallet) {
        setTelegramConnected(false);
      }
    }
  }, [authSession.cryptoVerified, authSession.walletAddress, authSession.walletConnected, isLive]);

  // Fetch user submission activity for pending actionable notification detection (guarded against wallet switches)
  const refreshDrawerActivity = useCallback(async () => {
    const targetWallet = activeWallet;
    const gen = ++activityGenerationRef.current;
    if (!targetWallet) {
      setCampaignsSnapshot([]);
      return;
    }
    try {
      const res = await fetch(`/api/campaigns?wallet=${encodeURIComponent(targetWallet)}`, {
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (activityGenerationRef.current !== gen || activeWalletRef.current !== targetWallet) {
        return;
      }
      if (res.ok && json?.ok && Array.isArray(json.campaigns)) {
        setCampaignsSnapshot(json.campaigns);
      }
    } catch {
      // ignore network glitches
    }
  }, [activeWallet]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      void syncTelegramStatus();
      void refreshDrawerActivity();
    });

    const onSubUpdated = () => {
      if (!active) return;
      void refreshDrawerActivity();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener(SUBMISSION_UPDATED_EVENT, onSubUpdated);
    }
    return () => {
      active = false;
      if (typeof window !== 'undefined') {
        window.removeEventListener(SUBMISSION_UPDATED_EVENT, onSubUpdated);
      }
    };
  }, [syncTelegramStatus, refreshDrawerActivity]);

  const markAlphaExplored = useCallback(
    (walletOverride?: string | null) => {
      const targetWallet = walletOverride ?? activeWallet;
      if (!targetWallet) return;
      try {
        window.localStorage.setItem(ALPHA_EXPLORED_KEY(targetWallet), 'true');
      } catch {
        // ignore
      }
      setAlphaExplored(true);
    },
    [activeWallet]
  );

  // Listen to storage dismissal updates cleanly across OnboardingChecklist and Drawer
  const markOnboardingDismissed = useCallback(
    (walletOverride?: string | null) => {
      const targetWallet = walletOverride ?? activeWallet;
      if (!targetWallet) return;
      try {
        window.localStorage.setItem(ONBOARDING_DISMISSED_KEY(targetWallet), 'true');
      } catch {
        // ignore
      }
      setOnboardingDismissed(true);
    },
    [activeWallet]
  );

  // Derive pending actionable submission notifications strictly from current wallet submissions
  const actionableNotifications = useMemo<SubmissionNotificationItem[]>(() => {
    if (!authSession.walletConnected || !authSession.cryptoVerified || !activeWallet) {
      return [];
    }

    const items: SubmissionNotificationItem[] = [];
    for (const camp of campaignsSnapshot) {
      const sub = camp.userSubmission;
      if (!sub || sub.walletAddress !== activeWallet) continue;
      if (sub.status !== 'AIRDROPPED' && sub.status !== 'REJECTED') {
        continue;
      }
      const key = `${activeWallet}:${sub.id}:${sub.status}`;
      items.push({
        id: key,
        campaignId: camp.id,
        campaignTitle: camp.title,
        status: sub.status,
        updatedAt: sub.airdroppedAt || sub.submittedAt,
        acknowledged: acknowledgedKeys.has(key),
      });
    }
    return items;
  }, [authSession.walletConnected, authSession.cryptoVerified, activeWallet, campaignsSnapshot, acknowledgedKeys]);

  const hasPendingSubmissionNotification = useMemo(
    () => actionableNotifications.some((n) => !n.acknowledged),
    [actionableNotifications]
  );

  const acknowledgeSubmissionNotifications = useCallback(() => {
    setAcknowledgedKeys((prev) => {
      const next = new Set(prev);
      for (const n of actionableNotifications) {
        next.add(n.id);
      }
      return next;
    });
  }, [actionableNotifications]);

  // Exact Amendment 04 §5.1 visibility criteria:
  // Hidden ONLY when ALL 4 conditions hold:
  // (1) wallet connected, (2) server cryptoVerified === true,
  // (3) telegramConnected === true, (4) onboarding completed OR explicitly dismissed.
  const onboardingCompleted = Boolean(
    authSession.walletConnected &&
      authSession.cryptoVerified &&
      (authSession.onboardingComplete ||
        authSession.isAdmin ||
        (isUnlocked && authSession.tier === 'pro'))
  );
  const onboardingDoneOrDismissed = onboardingDismissed || onboardingCompleted;

  const showGettingStartedTab = !(
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    telegramConnected &&
    onboardingDoneOrDismissed
  );

  const showFirstOpenHelper = useMemo(() => {
    if (!isOpen) return false;
    if (helperDismissedWallets.has(walletSessionKey)) return false;
    return !readHelperDismissedInSession(walletSessionKey);
  }, [isOpen, helperDismissedWallets, walletSessionKey]);

  const dismissFirstOpenHelper = useCallback(() => {
    setHelperDismissedWallets((prev) => {
      const next = new Set(prev);
      next.add(walletSessionKey);
      return next;
    });
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.setItem(FIRST_OPEN_HELPER_SESSION_KEY(walletSessionKey), 'true');
      } catch {
        // ignore
      }
    }
  }, [walletSessionKey]);

  const openDrawer = useCallback(
    (explicitTab?: AccountDrawerTab) => {
      if (explicitTab) {
        if (explicitTab === 'GETTING_STARTED' && !showGettingStartedTab) {
          setActiveTabState('CONTENT');
        } else {
          setActiveTabState(explicitTab);
        }
      } else if (hasPendingSubmissionNotification) {
        setActiveTabState('HISTORY');
      } else {
        setActiveTabState('CONTENT');
      }
      setIsOpen(true);
    },
    [hasPendingSubmissionNotification, showGettingStartedTab]
  );

  const closeDrawer = useCallback(() => {
    if (activeTab === 'HISTORY' && hasPendingSubmissionNotification) {
      acknowledgeSubmissionNotifications();
    }
    setIsOpen(false);
  }, [activeTab, acknowledgeSubmissionNotifications, hasPendingSubmissionNotification]);

  const setActiveTab = useCallback(
    (tab: AccountDrawerTab) => {
      if (tab === 'GETTING_STARTED' && !showGettingStartedTab) {
        setActiveTabState('CONTENT');
        return;
      }
      setActiveTabState(tab);
    },
    [showGettingStartedTab]
  );

  // If Getting Started becomes hidden while active, reset to CONTENT
  useEffect(() => {
    if (activeTab === 'GETTING_STARTED' && !showGettingStartedTab) {
      queueMicrotask(() => setActiveTabState('CONTENT'));
    }
  }, [activeTab, showGettingStartedTab]);

  const value = useMemo<AccountDrawerContextValue>(
    () => ({
      isOpen,
      activeTab,
      openDrawer,
      closeDrawer,
      setActiveTab,
      showGettingStartedTab,
      telegramConnected,
      setTelegramConnected,
      alphaExplored,
      markAlphaExplored,
      onboardingDismissed,
      markOnboardingDismissed,
      showFirstOpenHelper,
      dismissFirstOpenHelper,
      actionableNotifications,
      hasPendingSubmissionNotification,
      acknowledgeSubmissionNotifications,
      refreshDrawerActivity,
    }),
    [
      isOpen,
      activeTab,
      openDrawer,
      closeDrawer,
      setActiveTab,
      showGettingStartedTab,
      telegramConnected,
      alphaExplored,
      markAlphaExplored,
      onboardingDismissed,
      markOnboardingDismissed,
      showFirstOpenHelper,
      dismissFirstOpenHelper,
      actionableNotifications,
      hasPendingSubmissionNotification,
      acknowledgeSubmissionNotifications,
      refreshDrawerActivity,
    ]
  );

  return (
    <AccountDrawerContext.Provider value={value}>
      {children}
    </AccountDrawerContext.Provider>
  );
}

export function useAccountDrawer(): AccountDrawerContextValue {
  const ctx = useContext(AccountDrawerContext);
  if (!ctx) {
    throw new Error('useAccountDrawer must be used inside AccountDrawerProvider');
  }
  return ctx;
}

export function useOptionalAccountDrawer(): AccountDrawerContextValue | null {
  return useContext(AccountDrawerContext) ?? null;
}
