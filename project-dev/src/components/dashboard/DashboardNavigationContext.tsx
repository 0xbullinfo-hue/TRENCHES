'use client';

import React, {
  Suspense,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

export type Workspace =
  | 'OVERVIEW'
  | 'ALPHA_FEED'
  | 'SUBMIT_ALPHA'
  | 'RAIDS'
  | 'STAKE'
  | 'REVIEW_QUEUE';

export type AlphaFeedTab = 'ALPHA' | 'MAX_ALPHA';
export type DashboardWorkspace = Workspace;

export interface SidebarItemState {
  count?: number;
  hidden?: boolean;
}

export type SidebarItemStateMap = Partial<Record<Workspace, SidebarItemState>>;

export const DASHBOARD_WORKSPACES: Workspace[] = [
  'OVERVIEW',
  'ALPHA_FEED',
  'SUBMIT_ALPHA',
  'RAIDS',
  'STAKE',
  'REVIEW_QUEUE',
];

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Single authoritative legacy & canonical query parameter normalizer (Part 4.3).
 */
export function normalizeLegacyWorkspace(
  rawTab?: string | null,
  rawFeed?: string | null
): { workspace: Workspace; feed: AlphaFeedTab } {
  const tabParam = rawTab?.trim().toUpperCase() ?? '';
  const feedParam = rawFeed?.trim().toUpperCase() ?? '';
  const defaultFeed: AlphaFeedTab = feedParam === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA';

  if (tabParam === 'ALPHA') {
    return { workspace: 'ALPHA_FEED', feed: 'ALPHA' };
  }
  if (tabParam === 'MAX_ALPHA') {
    return { workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' };
  }
  if (tabParam === 'ALPHA_FEED') {
    return { workspace: 'ALPHA_FEED', feed: defaultFeed };
  }
  if (tabParam === 'SOCIAL' || tabParam === 'RAIDS') {
    return { workspace: 'RAIDS', feed: 'ALPHA' };
  }
  if (tabParam === 'ADMIN' || tabParam === 'REVIEW_QUEUE') {
    return { workspace: 'REVIEW_QUEUE', feed: 'ALPHA' };
  }
  if (tabParam === 'SUBMIT_ALPHA') {
    return { workspace: 'SUBMIT_ALPHA', feed: 'ALPHA' };
  }
  if (tabParam === 'STAKE') {
    return { workspace: 'STAKE', feed: 'ALPHA' };
  }
  if (tabParam === 'WATCHLIST' || tabParam === 'OVERVIEW' || !tabParam) {
    return { workspace: 'OVERVIEW', feed: 'ALPHA' };
  }
  return { workspace: 'OVERVIEW', feed: 'ALPHA' };
}

export const readNavigationFromSearch = (
  search: string
): { workspace: Workspace; feed: AlphaFeedTab } => {
  const params = new URLSearchParams(search);
  return normalizeLegacyWorkspace(params.get('tab'), params.get('feed'));
};

export const readWorkspaceFromSearch = (search: string): Workspace =>
  readNavigationFromSearch(search).workspace;

export const readAlphaFeedFromSearch = (search: string): AlphaFeedTab =>
  readNavigationFromSearch(search).feed;

export const workspaceHref = (workspace: Workspace, feed?: AlphaFeedTab): string => {
  if (workspace === 'OVERVIEW') return '/dashboard';
  if (workspace === 'ALPHA_FEED') {
    return `/dashboard?tab=ALPHA_FEED&feed=${feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA'}`;
  }
  return `/dashboard?tab=${workspace}`;
};

interface DashboardNavigationContextValue {
  activeWorkspace: Workspace;
  alphaFeedTab: AlphaFeedTab;
  selectWorkspace: (workspace: Workspace, feed?: AlphaFeedTab) => void;
  setAlphaFeedTab: (feed: AlphaFeedTab) => void;
  itemState: SidebarItemStateMap;
  setItemState: React.Dispatch<React.SetStateAction<SidebarItemStateMap>>;
}

const DashboardNavigationContext = createContext<DashboardNavigationContextValue | undefined>(
  undefined
);

export const DASHBOARD_TAB_EVENT = 'trenchlabs:dashboard-tab';

function SearchParamsTabSync({ onSync }: { onSync: () => void }) {
  const searchParams = useSearchParams();
  const searchKey = searchParams?.toString() ?? '';

  useIsomorphicLayoutEffect(() => {
    onSync();
  }, [onSync, searchKey]);

  return null;
}

export function DashboardNavigationProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isStakeRoute = pathname?.startsWith('/dashboard/stake') ?? false;

  const [tabWorkspace, setTabWorkspace] = useState<Workspace>('OVERVIEW');
  const [alphaFeedState, setAlphaFeedState] = useState<AlphaFeedTab>('ALPHA');
  const [itemState, setItemState] = useState<SidebarItemStateMap>({});

  const syncFromUrl = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname.startsWith('/dashboard/stake')) {
      setTabWorkspace('STAKE');
      setAlphaFeedState('ALPHA');
      return;
    }
    const nav = readNavigationFromSearch(window.location.search);
    setTabWorkspace(nav.workspace);
    setAlphaFeedState(nav.feed);
  }, []);

  useIsomorphicLayoutEffect(() => {
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener(DASHBOARD_TAB_EVENT, syncFromUrl);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener(DASHBOARD_TAB_EVENT, syncFromUrl);
    };
  }, [pathname, syncFromUrl]);

  const activeWorkspace: Workspace = isStakeRoute ? 'STAKE' : tabWorkspace;
  const alphaFeedTab: AlphaFeedTab = activeWorkspace === 'ALPHA_FEED' ? alphaFeedState : 'ALPHA';

  const selectWorkspace = useCallback(
    (workspace: Workspace, feed?: AlphaFeedTab) => {
      const targetFeed: AlphaFeedTab =
        workspace === 'ALPHA_FEED' ? (feed === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA') : 'ALPHA';

      if (isStakeRoute) {
        if (workspace === 'STAKE') return;
        router.push(workspaceHref(workspace, targetFeed));
        return;
      }

      setTabWorkspace(workspace);
      if (workspace === 'ALPHA_FEED') {
        setAlphaFeedState(targetFeed);
      }

      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.pathname = '/dashboard';
        if (workspace === 'OVERVIEW') {
          url.searchParams.delete('tab');
          url.searchParams.delete('feed');
          url.searchParams.delete('raidId');
        } else if (workspace === 'ALPHA_FEED') {
          url.searchParams.set('tab', 'ALPHA_FEED');
          url.searchParams.set('feed', targetFeed);
          url.searchParams.delete('raidId');
        } else {
          url.searchParams.set('tab', workspace);
          url.searchParams.delete('feed');
          if (workspace !== 'RAIDS') {
            url.searchParams.delete('raidId');
          }
        }
        window.history.pushState(
          { tab: workspace, ...(workspace === 'ALPHA_FEED' ? { feed: targetFeed } : {}) },
          '',
          url.toString()
        );
        window.dispatchEvent(new Event(DASHBOARD_TAB_EVENT));
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: 'auto' });
        }
      }
    },
    [isStakeRoute, router]
  );

  const setAlphaFeedTab = useCallback(
    (feed: AlphaFeedTab) => {
      selectWorkspace('ALPHA_FEED', feed);
    },
    [selectWorkspace]
  );

  const value = useMemo(
    () => ({
      activeWorkspace,
      alphaFeedTab,
      selectWorkspace,
      setAlphaFeedTab,
      itemState,
      setItemState,
    }),
    [activeWorkspace, alphaFeedTab, selectWorkspace, setAlphaFeedTab, itemState]
  );

  return (
    <DashboardNavigationContext.Provider value={value}>
      <Suspense fallback={null}>
        <SearchParamsTabSync onSync={syncFromUrl} />
      </Suspense>
      {children}
    </DashboardNavigationContext.Provider>
  );
}

export function useDashboardNavigation(): DashboardNavigationContextValue | undefined {
  return useContext(DashboardNavigationContext);
}
