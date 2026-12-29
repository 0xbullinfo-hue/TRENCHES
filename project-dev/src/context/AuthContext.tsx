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
import { usePathname } from 'next/navigation';
import { useWallet } from '@solana/wallet-adapter-react';
import { ADMIN_WALLET } from '@/lib/config';
import type { TierId } from '@/lib/tiers';
import type {
  AlphaCategory,
  AlphaItem,
  AlphasErr,
  AlphasResponse,
  CallType,
  Chain,
  FavoritePostKind,
  FavoritePostRecord,
  Portfolio,
  PublicationStatus,
  PublishingDestination,
  SyndicateCaller,
} from '@/lib/types';
import {
  DEFAULT_MEMBER_TOKENS,
  DEMO_ENABLED,
  useWalletState,
} from './WalletContext';
import {
  DISCONNECTED_AUTH_SESSION,
  buildAuthSessionState,
  resolveDashboardTier,
  type AuthSessionState,
} from '@/lib/auth/sessionState';
import { cleanupLegacyVerificationStorage } from '@/lib/auth/legacyCleanup';
import { clearVerificationReturnTo } from '@/lib/verification-gate';
import {
  executeServerLogout,
  getLogoutState,
  subscribeLogoutState,
  type LogoutAttemptResult,
} from '@/lib/auth/sessionLogout';
import { useOptionalVerificationDismissal } from './VerificationDismissalContext';

export interface CreateCallPayload {
  name: string;
  ticker: string;
  ca: string;
  chain: Chain;
  marketCap: string;
  entryMarketCap?: string;
  risk: number;
  riskRewardRatio?: string;
  stopLoss: string;
  takeProfitInput: string;
  pinned: boolean;
  callType?: CallType;
  isMaxAlpha?: boolean;
  destinations?: PublishingDestination[];
  publishStatus?: PublicationStatus;
  category?: AlphaCategory;
  caller?: string;
  minTier?: TierId;
  summary?: string;
  serialTag?: string;
  logoUrl?: string;
  sourceSubmissionId?: string;
}

export type VerificationState =
  | 'DISCONNECTED'
  | 'CONNECTED_UNVERIFIED'
  | 'VERIFYING'
  | 'VERIFIED'
  | 'VERIFICATION_FAILED'
  | 'INSUFFICIENT_MEMBERSHIP';

export interface AuthContextValue {
  authSession: AuthSessionState;
  authChecking: boolean;
  hasExpiredProStake: boolean;
  hasPublishedAlpha: boolean;
  legacySessionRejected?: boolean;
  pendingLogout?: boolean;
  logoutError?: string | null;
  retryPendingLogout?: () => Promise<boolean>;
  verificationError: string | null;
  clearVerificationError: () => void;
  refreshAuthSession: () => Promise<AuthSessionState>;
  alphas: AlphaItem[];
  adminAlphas: AlphaItem[];
  adminActionError: string | null;
  callers: SyndicateCaller[];
  portfolio: Portfolio | null;
  verifiedUsersCount: number;
  apiLoading: boolean;
  apiError: string | null;
  needsSignature: boolean;
  verificationState: VerificationState;
  isUnlocked: boolean;
  refreshAll: () => Promise<void>;
  requestUnlockSignature: () => Promise<void>;
  /** Wallet-signed headers for an arbitrary API call (message bound to method + path). Cached ~4 min. */
  signRequestHeaders: (method: string, path: string) => Promise<Record<string, string> | null>;

  createAlphaCall: (payload: CreateCallPayload) => Promise<boolean>;
  updateAlphaCall: (id: string, updates: Record<string, unknown>) => Promise<boolean>;
  togglePinCall: (id: string, nextPinned: boolean) => Promise<boolean>;
  toggleMaxAlpha: (id: string, isMaxAlpha: boolean) => Promise<boolean>;
  updateCallCategory: (id: string, callType: CallType) => Promise<boolean>;
  toggleTpHit: (id: string, tpIndex: number) => Promise<boolean>;
  setCallOutcome: (id: string, outcome: 'PROFIT' | 'LOSS' | 'PENDING') => Promise<boolean>;
  updateCallMarketCap: (id: string, marketCap: string) => Promise<boolean>;
  deleteAlphaCall: (id: string) => Promise<boolean>;
  getAdminHeaders?: (method: string, urlPath: string, bodyStr: string) => Promise<Record<string, string>>;

  watchlist: string[];
  toggleWatchlist: (tokenId: string) => void;
  favorites: FavoritePostRecord[];
  toggleFavorite: (kind: FavoritePostKind, id: string) => void;
  isFavorited: (kind: FavoritePostKind, id: string) => boolean;
  favoriteError: string | null;
  clearFavoriteError: () => void;
  recordAllocation: (ticker: string, chain: Chain, amountSol: string) => void;

  searchQuery: string;
  setSearchQuery: (q: string) => void;
  resetAuthState: () => void;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const WATCHLIST_STORAGE_KEY = 'trenchlabs_watchlist_v3';
const getWatchlistStorageKey = (addr: string | null) =>
  addr ? `trenchlabs_watchlist_v4:${addr}` : 'trenchlabs_watchlist_anon_v4';
const getFavoritesStorageKey = (addr: string | null) =>
  addr ? `trenchlabs_favorites_v1:${addr}` : 'trenchlabs_favorites_anon_v1';
const getFavoritesMigratedKey = (addr: string) =>
  `trenchlabs_favorites_server_migrated_v1:${addr}`;
const ACCESS_STORAGE_KEY = 'trenchlabs_access_v1';

function favoriteIdentityKey(kind: FavoritePostKind, id: string): string {
  return `${kind === 'RAID' ? 'RAID' : 'CALL'}:${id}`;
}

function readLocalFavoritesSnapshot(addr: string | null): FavoritePostRecord[] {
  if (typeof window === 'undefined') return [];
  const merged = new Map<string, FavoritePostRecord>();

  try {
    const favRaw = window.localStorage.getItem(getFavoritesStorageKey(addr));
    if (favRaw) {
      const parsed = JSON.parse(favRaw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (!item || typeof item !== 'object') continue;
          const id = typeof item.id === 'string' ? item.id.trim() : '';
          const kind = String(item.kind || '').toUpperCase() as FavoritePostKind;
          if (!id || (kind !== 'ALPHA' && kind !== 'MAX_ALPHA' && kind !== 'RAID')) continue;
          const key = favoriteIdentityKey(kind, id);
          if (!merged.has(key)) {
            merged.set(key, {
              id,
              kind,
              createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date().toISOString(),
            });
          }
        }
      }
    }

    const v4Key = getWatchlistStorageKey(addr);
    const v4Raw = window.localStorage.getItem(v4Key);
    const v3Raw = addr ? window.localStorage.getItem(WATCHLIST_STORAGE_KEY) : null;
    const legacySources = [v4Raw, v3Raw];

    for (const raw of legacySources) {
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const tokenId of parsed) {
        if (typeof tokenId !== 'string' || !tokenId.trim()) continue;
        const cleanId = tokenId.trim();
        const key = favoriteIdentityKey('ALPHA', cleanId);
        if (!merged.has(key)) {
          merged.set(key, {
            id: cleanId,
            kind: 'ALPHA',
            createdAt: new Date().toISOString(),
          });
        }
      }
    }

    if (v3Raw && addr) {
      const parsedV3 = JSON.parse(v3Raw);
      if (Array.isArray(parsedV3) && parsedV3.length > 0 && !v4Raw) {
        window.localStorage.setItem(v4Key, JSON.stringify(parsedV3));
      }
      window.localStorage.removeItem(WATCHLIST_STORAGE_KEY);
    }

    const result = Array.from(merged.values());
    if (result.length > 0) {
      window.localStorage.setItem(getFavoritesStorageKey(addr), JSON.stringify(result));
    }
    return result;
  } catch {
    return [];
  }
}

function writeLocalFavoritesSnapshot(addr: string | null, items: FavoritePostRecord[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getFavoritesStorageKey(addr), JSON.stringify(items));
    const callIds = items.filter((f) => f.kind !== 'RAID').map((f) => f.id);
    window.localStorage.setItem(getWatchlistStorageKey(addr), JSON.stringify(callIds));
  } catch {
    // ignore
  }
}

async function sha256Hex(str: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const wallet = useWallet();
  const walletState = useWalletState();
  const {
    connected,
    publicKeyBase58,
    isAdmin,
    balance,
    demoPreset,
    serverTier,
    setOnChainBalance,
    setServerTier,
  } = walletState;

  const [alphas, setAlphas] = useState<AlphaItem[]>([]);
  const [adminAlphas, setAdminAlphas] = useState<AlphaItem[]>([]);
  const [adminActionError, setAdminActionError] = useState<string | null>(null);
  const [callers, setCallers] = useState<SyndicateCaller[]>([]);
  const [portfolio, setPortfolio] = useState<Portfolio | null>(null);
  const [verifiedUsersCount, setVerifiedUsersCount] = useState<number>(0);
  const [apiLoading, setApiLoading] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [needsSignature, setNeedsSignature] = useState<boolean>(false);
  const [verificationState, setVerificationState] = useState<VerificationState>('DISCONNECTED');
  const [authSession, setAuthSession] = useState<AuthSessionState>(DISCONNECTED_AUTH_SESSION);
  const [authChecking, setAuthChecking] = useState<boolean>(false);
  const [hasExpiredProStake, setHasExpiredProStake] = useState<boolean>(false);
  const [hasPublishedAlpha, setHasPublishedAlpha] = useState<boolean>(false);
  const [legacySessionRejected, setLegacySessionRejected] = useState<boolean>(false);
  const [logoutUiState, setLogoutUiState] = useState(() => getLogoutState());
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const clearVerificationError = useCallback(() => setVerificationError(null), []);
  const dismissalCtx = useOptionalVerificationDismissal();
  const pathname = usePathname();
  const skipGuestSessionProbe =
    pathname === '/' ||
    pathname === '/experiments' ||
    Boolean(pathname?.startsWith('/experiments/')) ||
    pathname === '/ledger' ||
    pathname === '/scanner';

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [favorites, setFavorites] = useState<FavoritePostRecord[]>([]);
  const [favoriteError, setFavoriteError] = useState<string | null>(null);
  const clearFavoriteError = useCallback(() => setFavoriteError(null), []);
  const watchlist = useMemo(
    () => favorites.filter((f) => f.kind !== 'RAID').map((f) => f.id),
    [favorites]
  );

  const abortControllerRef = useRef<AbortController | null>(null);
  const requestGenerationRef = useRef(0);
  const signCacheRef = useRef(new Map<string, { ts: number; headers: Record<string, string> }>());
  const prevPublicKeyRef = useRef<string | null>(null);
  const activeWalletRef = useRef<string | null>(publicKeyBase58);
  useEffect(() => {
    activeWalletRef.current = publicKeyBase58;
  }, [publicKeyBase58]);
  const authSessionRef = useRef<AuthSessionState>(authSession);
  useEffect(() => {
    authSessionRef.current = authSession;
  }, [authSession]);
  const pendingSessionClearRef = useRef<Promise<LogoutAttemptResult> | null>(null);
  const pendingWalletTransitionRef = useRef<{
    connected: boolean;
    publicKeyBase58: string | null;
  } | null>(null);
  const fetchAlphasRef = useRef<(interactiveAuth?: boolean, gen?: number) => Promise<void>>(async () => { });

  const applyClearedAuthTransition = useCallback(
    (nextConnected: boolean, nextWallet: string | null) => {
      try {
        sessionStorage.removeItem(ACCESS_STORAGE_KEY);
      } catch {
        // ignore
      }
      setAlphas([]);
      setAdminAlphas([]);
      setAdminActionError(null);
      setFavoriteError(null);
      setCallers([]);
      setPortfolio(null);
      setFavorites([]);
      setApiError(null);
      setVerificationError(null);
      setHasExpiredProStake(false);
      setLegacySessionRejected(false);
      setNeedsSignature(nextConnected);
      setVerificationState(nextConnected ? 'CONNECTED_UNVERIFIED' : 'DISCONNECTED');
      setAuthSession(
        nextConnected && nextWallet
          ? {
              walletAddress: nextWallet,
              walletConnected: true,
              cryptoVerified: false,
              tier: 'guest',
              membershipTier: 'free',
              isAdmin: false,
              stakedAmount: null,
              tokenSymbol: null,
              tierExpiresAt: null,
              telegramConnected: false,
              onboardingComplete: false,
              expiresAt: null,
            }
          : DISCONNECTED_AUTH_SESSION
      );
    },
    []
  );

  useEffect(() => {
    return subscribeLogoutState((next) => {
      setLogoutUiState(next);
      if (!next.pendingLogout && pendingWalletTransitionRef.current) {
        const pending = pendingWalletTransitionRef.current;
        pendingWalletTransitionRef.current = null;
        applyClearedAuthTransition(pending.connected, pending.publicKeyBase58);
        const gen = ++requestGenerationRef.current;
        queueMicrotask(() => {
          void fetchAlphasRef.current(false, gen);
        });
      }
    });
  }, [applyClearedAuthTransition]);

  // Amendment 04 §11: Purge legacy browser verification flags on bootstrap without touching unrelated keys
  useEffect(() => {
    cleanupLegacyVerificationStorage();
  }, []);

  const recordAllocation = useCallback(
    (ticker: string, chain: Chain, amountSol: string) => {
      // Client cannot self-attest realized PnL or mint fake chain signatures;
      // record only a clearly marked unverified entry without fabricated +42.50 SOL PnL.
      setPortfolio((prev) => {
        const base = prev ?? {
          claimedCount: 0,
          totalRealizedPnl: '—',
          isSample: false,
          note: 'Client-recorded entries require on-chain verification',
          history: [],
        };
        const newEntry = {
          ticker,
          chain,
          size: amountSol,
          pnl: 'UNVERIFIED',
          pnlPositive: true,
          slot: 0,
          claimedAt: new Date().toISOString(),
          sig: 'UNVERIFIED',
        };
        return {
          ...base,
          claimedCount: base.claimedCount + 1,
          history: [newEntry, ...base.history],
        };
      });
    },
    []
  );

  // Clear stale state only after server-side session revocation succeeds
  useEffect(() => {
    if (prevPublicKeyRef.current !== publicKeyBase58) {
      const previousWallet = prevPublicKeyRef.current;
      const hadPrevious = previousWallet !== null;
      prevPublicKeyRef.current = publicKeyBase58;
      signCacheRef.current.clear();
      if (hadPrevious) {
        if (previousWallet) {
          clearVerificationReturnTo(previousWallet);
          dismissalCtx?.clearWalletDismissal(previousWallet);
        }
        requestGenerationRef.current += 1;
        if (abortControllerRef.current) abortControllerRef.current.abort();
        const transitionGen = requestGenerationRef.current;
        const targetConnected = connected;
        const targetWallet = publicKeyBase58;

        const clearPromise = executeServerLogout(() =>
          fetch('/api/auth/session', {
            method: 'DELETE',
            credentials: 'same-origin',
          })
        ).finally(() => {
          pendingSessionClearRef.current = null;
        });
        pendingSessionClearRef.current = clearPromise;

        void clearPromise.then((res) => {
          if (transitionGen !== requestGenerationRef.current) return;
          if (!res.ok) {
            pendingWalletTransitionRef.current = {
              connected: targetConnected,
              publicKeyBase58: targetWallet,
            };
            return;
          }
          pendingWalletTransitionRef.current = null;
          applyClearedAuthTransition(targetConnected, targetWallet);
        });
      }
    }
  }, [publicKeyBase58, connected, dismissalCtx, applyClearedAuthTransition]);

  // Load and isolate unified favourites per connected wallet, migrating legacy Watchlist IDs once
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const localSnapshot = readLocalFavoritesSnapshot(publicKeyBase58);
    queueMicrotask(() => setFavorites(localSnapshot));

    const isLiveAuthed =
      (!DEMO_ENABLED || demoPreset === 'live') &&
      connected &&
      Boolean(publicKeyBase58) &&
      !needsSignature &&
      verificationState === 'VERIFIED';

    if (!isLiveAuthed || !publicKeyBase58) return;

    let active = true;
    const syncWithServer = async () => {
      try {
        const migratedFlag = window.localStorage.getItem(getFavoritesMigratedKey(publicKeyBase58));
        if (!migratedFlag && localSnapshot.length > 0) {
          const migrateRes = await fetch('/api/favorites', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ migrate: localSnapshot }),
          });
          if (migrateRes.ok) {
            const json = await migrateRes.json();
            if (active && json?.ok && Array.isArray(json.favorites)) {
              window.localStorage.setItem(getFavoritesMigratedKey(publicKeyBase58), '1');
              setFavorites(json.favorites);
              writeLocalFavoritesSnapshot(publicKeyBase58, json.favorites);
              return;
            }
          }
        } else {
          const getRes = await fetch('/api/favorites', {
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (getRes.ok) {
            const json = await getRes.json();
            if (active && json?.ok && Array.isArray(json.favorites)) {
              setFavorites(json.favorites);
              writeLocalFavoritesSnapshot(publicKeyBase58, json.favorites);
            }
          }
        }
      } catch {
        // Keep local snapshot if offline / network hiccup
      }
    };

    syncWithServer();
    return () => {
      active = false;
    };
  }, [publicKeyBase58, demoPreset, connected, needsSignature, verificationState]);

  const isFavorited = useCallback(
    (kind: FavoritePostKind, id: string) => {
      const targetKey = favoriteIdentityKey(kind, id);
      return favorites.some((f) => favoriteIdentityKey(f.kind, f.id) === targetKey);
    },
    [favorites]
  );

  const toggleFavorite = useCallback(
    (kind: FavoritePostKind, id: string) => {
      const cleanId = id.trim();
      if (!cleanId) return;
      const targetKey = favoriteIdentityKey(kind, cleanId);
      setFavoriteError(null);

      const prevSnapshot = favorites;
      const exists = prevSnapshot.some((f) => favoriteIdentityKey(f.kind, f.id) === targetKey);
      const nextActive = !exists;
      const nextSnapshot = exists
        ? prevSnapshot.filter((f) => favoriteIdentityKey(f.kind, f.id) !== targetKey)
        : [{ id: cleanId, kind, createdAt: new Date().toISOString() }, ...prevSnapshot];
      setFavorites(nextSnapshot);
      writeLocalFavoritesSnapshot(publicKeyBase58, nextSnapshot);

      const isLiveAuthed =
        (!DEMO_ENABLED || demoPreset === 'live') &&
        connected &&
        Boolean(publicKeyBase58) &&
        !needsSignature &&
        verificationState === 'VERIFIED';

      if (isLiveAuthed && publicKeyBase58) {
        const requestWallet = publicKeyBase58;
        fetch('/api/favorites', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ id: cleanId, kind, active: nextActive }),
        })
          .then(async (res) => {
            const json = await res.json().catch(() => null);
            if (prevPublicKeyRef.current !== requestWallet) return;
            if (!res.ok || !json?.ok || !Array.isArray(json.favorites)) {
              throw new Error(json?.message || 'Failed to update pinned post.');
            }
            setFavorites(json.favorites);
            writeLocalFavoritesSnapshot(requestWallet, json.favorites);
          })
          .catch((err: unknown) => {
            if (prevPublicKeyRef.current !== requestWallet) return;
            setFavorites(prevSnapshot);
            writeLocalFavoritesSnapshot(requestWallet, prevSnapshot);
            setFavoriteError(
              err instanceof Error ? err.message : 'Failed to save pinned post.'
            );
          });
      }
    },
    [favorites, publicKeyBase58, demoPreset, connected, needsSignature, verificationState]
  );

  const toggleWatchlist = useCallback(
    (tokenId: string) => {
      const found = alphas.find((a) => a.id === tokenId);
      const kind: FavoritePostKind =
        found && (found.isMaxAlpha || found.callType === 'MAX_ALPHA') ? 'MAX_ALPHA' : 'ALPHA';
      toggleFavorite(kind, tokenId);
    },
    [alphas, toggleFavorite]
  );

  const isUnlocked =
    authSession.walletConnected &&
    authSession.cryptoVerified &&
    (authSession.isAdmin ||
      authSession.tier === 'member' ||
      authSession.tier === 'pro' ||
      serverTier === 'PRO' ||
      serverTier === 'LAB_MEMBER' ||
      balance >= DEFAULT_MEMBER_TOKENS);

  const signRequestHeaders = useCallback(
    async (method: string, path: string): Promise<Record<string, string> | null> => {
      const normalizedMethod = method.trim().toUpperCase();
      if (normalizedMethod !== 'GET' && normalizedMethod !== 'HEAD') {
        return null;
      }
      const activeAdapter = wallet.wallet?.adapter;
      const pubKey = wallet.publicKey || activeAdapter?.publicKey;
      if (!pubKey) return null;
      const addr = pubKey.toBase58();
      const key = `${addr}|${normalizedMethod}|${path}`;
      const hit = signCacheRef.current.get(key);
      if (hit && Date.now() - hit.ts < 4 * 60_000) return hit.headers;

      const activeSignMessage =
        wallet.signMessage ||
        (activeAdapter && typeof (activeAdapter as any).signMessage === 'function'
          ? (activeAdapter as any).signMessage.bind(activeAdapter)
          : null);

      if (!activeSignMessage) return null;

      try {
        const ts = Date.now();
        const sig = await activeSignMessage(
          new TextEncoder().encode(`TrenchLabs Access|${normalizedMethod}|${path}|${ts}`)
        );
        const headers = {
          'x-wallet': addr,
          'x-timestamp': String(ts),
          'x-signature': Array.from(sig)
            .map((b) => (b as number).toString(16).padStart(2, '0'))
            .join(''),
        };
        signCacheRef.current.set(key, { ts, headers });
        return headers;
      } catch {
        return null;
      }
    },
    [wallet]
  );

  const fetchAlphasFromBackend = useCallback(
    async (_interactiveAuth = false, generation?: number): Promise<AuthSessionState> => {
      const targetWallet = publicKeyBase58?.trim() || null;
      if (pendingSessionClearRef.current) {
        await pendingSessionClearRef.current;
      }
      if (getLogoutState().pendingLogout) {
        setAuthChecking(false);
        return authSessionRef.current;
      }
      if (!connected || !targetWallet) {
        setAlphas([]);
        setAdminAlphas([]);
        setAdminActionError(null);
        setCallers([]);
        setPortfolio(null);
        setApiError(null);
        setNeedsSignature(false);
        setVerificationState('DISCONNECTED');
        setHasExpiredProStake(false);
        setLegacySessionRejected(false);
        setAuthChecking(false);
        setAuthSession(DISCONNECTED_AUTH_SESSION);
        if (skipGuestSessionProbe) {
          if (abortControllerRef.current) {
            abortControllerRef.current.abort();
          }
          return DISCONNECTED_AUTH_SESSION;
        }
        if (!DEMO_ENABLED || demoPreset === 'live' || demoPreset === 'disconnected') {
          if (abortControllerRef.current) {
            abortControllerRef.current.abort();
          }
          const guestController = new AbortController();
          abortControllerRef.current = guestController;
          try {
            const guestRes = await fetch('/api/auth/session', {
              credentials: 'same-origin',
              cache: 'no-store',
              signal: guestController.signal,
            });
            const guestData = await guestRes.json().catch(() => null);
            if (
              (typeof generation !== 'number' || generation === requestGenerationRef.current) &&
              !activeWalletRef.current
            ) {
              // Strictly extract public availability boolean; never treat 401/session JSON as authenticated
              setHasPublishedAlpha(Boolean(guestData?.hasPublishedAlpha));
            }
          } catch {
            // preserve false cleanly on abort/network error
          }
        }
        return DISCONNECTED_AUTH_SESSION;
      }

      // In dev mode with an explicit non-live demo preset (never while a real wallet is connected), load fixture
      if (
        DEMO_ENABLED &&
        demoPreset !== 'live' &&
        demoPreset !== 'disconnected' &&
        !(wallet.connected && wallet.publicKey)
      ) {
        const demoTier =
          demoPreset === '1m' || demoPreset === 'admin'
            ? 'member'
            : 'guest';
        const demoMembershipTier =
          demoPreset === '1m' || demoPreset === 'admin'
            ? 'member'
            : 'free';
        const demoAuthState: AuthSessionState = {
          walletAddress: targetWallet,
          walletConnected: true,
          cryptoVerified: true,
          tier: demoTier,
          membershipTier: demoMembershipTier,
          isAdmin: demoPreset === 'admin',
          stakedAmount: null,
          tokenSymbol: null,
          tierExpiresAt: null,
          telegramConnected: false,
          onboardingComplete: false,
          expiresAt: null,
        };
        setAuthSession(demoAuthState);
        setHasExpiredProStake(false);
        setAuthChecking(false);
        setApiLoading(true);
        try {
          const res = await fetch('/api/alphas/fixture', { cache: 'no-store' });
          if (res.ok) {
            const data = await res.json();
            const items = data.items || [];
            setAlphas(items);
            setHasPublishedAlpha(
              Array.isArray(items) &&
                items.some(
                  (it: AlphaItem) =>
                    it.callType !== 'WATCHLIST' && (!it.publishStatus || it.publishStatus === 'PUBLISHED')
                )
            );
            setAdminAlphas(Array.isArray(data.adminItems) ? data.adminItems : isAdmin ? items : []);
            setCallers(data.callers || []);
            setPortfolio(data.portfolio || null);
            setApiError(null);
            setNeedsSignature(false);
            setVerificationState('VERIFIED');
            setApiLoading(false);
            return demoAuthState;
          }
        } catch {
          // fallback
        }
        setApiLoading(false);
        setNeedsSignature(false);
        setVerificationState('VERIFIED');
        return demoAuthState;
      }

      // Live connected wallet: always consult server GET /api/auth/session first (cross-device authoritative)
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), 15_000);
      setAuthChecking(true);

      try {
        if (pendingSessionClearRef.current) {
          await pendingSessionClearRef.current;
        }
        if (
          (typeof generation === 'number' && generation !== requestGenerationRef.current) ||
          activeWalletRef.current !== targetWallet
        ) {
          return DISCONNECTED_AUTH_SESSION;
        }

        const sessionRes = await fetch('/api/auth/session', {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        const sessionData = await sessionRes.json().catch(() => null);

        if (
          (typeof generation === 'number' && generation !== requestGenerationRef.current) ||
          activeWalletRef.current !== targetWallet
        ) {
          return DISCONNECTED_AUTH_SESSION;
        }

        setHasPublishedAlpha(Boolean(sessionData?.hasPublishedAlpha));

        const nextAuth = buildAuthSessionState({
          connectedWallet: targetWallet,
          walletConnected: true,
          serverAuthenticated: Boolean(sessionRes.ok && sessionData?.authenticated),
          serverCryptoVerified: Boolean(sessionData?.cryptoVerified),
          serverWallet: sessionData?.wallet ?? null,
          isAdmin: Boolean(sessionData?.isAdmin ?? sessionData?.entitlement?.isAdmin),
          entitlementTier:
            sessionData?.dashboardTier ??
            sessionData?.membershipTier ??
            sessionData?.entitlement?.membershipTier ??
            sessionData?.entitlement?.tier ??
            sessionData?.tier ??
            null,
          membershipTier:
            sessionData?.membershipTier ??
            sessionData?.entitlement?.membershipTier ??
            sessionData?.entitlement?.tier ??
            sessionData?.tier ??
            null,
          stakedAmount:
            typeof sessionData?.stakedAmount === 'number'
              ? sessionData.stakedAmount
              : typeof sessionData?.entitlement?.proEligibility?.stakedTokens === 'number'
              ? sessionData.entitlement.proEligibility.stakedTokens
              : null,
          tokenSymbol:
            typeof sessionData?.tokenSymbol === 'string' ? sessionData.tokenSymbol : null,
          tierExpiresAt:
            sessionData?.tierExpiresAt ??
            sessionData?.entitlement?.proEligibility?.latestUnlockAt ??
            null,
          telegramConnected: Boolean(sessionData?.telegramConnected),
          onboardingComplete: Boolean(sessionData?.onboardingComplete),
          expiresAt: sessionData?.expiresAt ?? null,
        });

        setAuthSession(nextAuth);

        if (!nextAuth.cryptoVerified) {
          try {
            sessionStorage.removeItem(ACCESS_STORAGE_KEY);
          } catch {
            // ignore
          }
          setOnChainBalance(0);
          setServerTier(null);
          setHasExpiredProStake(false);
          setLegacySessionRejected(Boolean(sessionData?.legacySessionRejected));
          setAlphas([]);
          setAdminAlphas([]);
          setCallers([]);
          setPortfolio(null);
          setNeedsSignature(true);
          setVerificationState('CONNECTED_UNVERIFIED');
          return nextAuth;
        }

        setLegacySessionRejected(false);
        setNeedsSignature(false);
        const bal = sessionData?.entitlement?.memberEligibility?.balanceTokens;
        if (typeof bal === 'number') {
          setOnChainBalance(bal);
        }
        setHasExpiredProStake(
          Boolean(
            sessionData?.hasExpiredProStake ??
            sessionData?.entitlement?.proEligibility?.isExpired
          )
        );
        if (nextAuth.tier === 'pro') {
          setServerTier('PRO');
        } else if (nextAuth.tier === 'member') {
          setServerTier('LAB_MEMBER');
        } else {
          setServerTier('LOCKED');
        }

        if (nextAuth.tier === 'guest' && !nextAuth.isAdmin) {
          setAlphas([]);
          setAdminAlphas([]);
          setCallers([]);
          setPortfolio(null);
          setApiError(null);
          setVerificationState('INSUFFICIENT_MEMBERSHIP');
          return nextAuth;
        }

        setApiLoading(true);
        const alphasUrl = nextAuth.isAdmin ? '/api/alphas?scope=admin' : '/api/alphas';
        const res = await fetch(alphasUrl, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        const data: AlphasResponse = await res.json();
        if (
          (typeof generation === 'number' && generation !== requestGenerationRef.current) ||
          activeWalletRef.current !== targetWallet
        ) {
          return DISCONNECTED_AUTH_SESSION;
        }

        if (!res.ok || !data.ok) {
          if (res.status === 401) {
            try {
              sessionStorage.removeItem(ACCESS_STORAGE_KEY);
            } catch {
              // ignore
            }
            const expiredAuth: AuthSessionState = {
              walletAddress: targetWallet,
              walletConnected: true,
              cryptoVerified: false,
              tier: 'guest',
              membershipTier: 'free',
              isAdmin: false,
              stakedAmount: null,
              tokenSymbol: null,
              tierExpiresAt: null,
              telegramConnected: false,
              onboardingComplete: false,
              expiresAt: null,
            };
            setAuthSession(expiredAuth);
            setNeedsSignature(true);
            setVerificationState('CONNECTED_UNVERIFIED');
            setAlphas([]);
            setAdminAlphas([]);
            setCallers([]);
            setPortfolio(null);
            return expiredAuth;
          }
          if (typeof data.balance === 'number') {
            setOnChainBalance(data.balance);
          }
          setAlphas([]);
          setAdminAlphas([]);
          setCallers([]);
          setPortfolio(null);
          setVerifiedUsersCount(0);
          const errData = data as AlphasErr;
          if (errData.error === 'ACCESS_DENIED_ZERO_BALANCE') {
            setVerificationError(null);
            setVerificationState('INSUFFICIENT_MEMBERSHIP');
            setAuthSession((prev) => ({ ...prev, tier: 'guest', membershipTier: 'free' }));
          } else {
            setVerificationError('Verification unavailable. Try again.');
            setVerificationState('VERIFICATION_FAILED');
          }
          setApiError(!data.ok ? errData.message || errData.error : 'ACCESS_DENIED_ZERO_BALANCE');
          return nextAuth;
        }

        setOnChainBalance(data.balance);
        if (data.tier) {
          setServerTier(data.tier);
          setAuthSession((prev) => ({
            ...prev,
            tier: resolveDashboardTier({
              entitlementTier: data.tier,
            }),
            membershipTier:
              data.tier === 'PRO'
                ? 'pro'
                : data.tier === 'LAB_MEMBER'
                  ? 'member'
                  : 'free',
          }));
        }
        setAlphas(Array.isArray(data.items) ? data.items : []);
        setAdminAlphas(Array.isArray(data.adminItems) ? data.adminItems : []);
        setCallers(data.callers ?? []);
        setPortfolio(data.portfolio);
        setVerifiedUsersCount(typeof data.verifiedUsersCount === 'number' ? data.verifiedUsersCount : 0);
        setApiError(null);
        setVerificationError(null);
        setVerificationState('VERIFIED');
        return nextAuth;
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          if (
            (typeof generation !== 'number' || generation === requestGenerationRef.current) &&
            activeWalletRef.current === targetWallet
          ) {
            const unverifiedFallback: AuthSessionState = {
              walletAddress: targetWallet,
              walletConnected: true,
              cryptoVerified: false,
              tier: 'guest',
              membershipTier: 'free',
              isAdmin: false,
              tierExpiresAt: null,
              telegramConnected: false,
              onboardingComplete: false,
              expiresAt: null,
            };
            setAuthSession(unverifiedFallback);
            setNeedsSignature(true);
            setVerificationError('Verification unavailable. Try again.');
            setVerificationState('VERIFICATION_FAILED');
          }
        }
        return DISCONNECTED_AUTH_SESSION;
      } finally {
        clearTimeout(timeoutId);
        if (
          typeof generation !== 'number' ||
          generation === requestGenerationRef.current
        ) {
          setAuthChecking(false);
          setApiLoading(false);
        }
      }
    },
    [connected, publicKeyBase58, demoPreset, isAdmin, setOnChainBalance, setServerTier, skipGuestSessionProbe, wallet.connected, wallet.publicKey]
  );

  useEffect(() => {
    fetchAlphasRef.current = async (interactiveAuth = false, gen?: number) => {
      await fetchAlphasFromBackend(interactiveAuth, gen);
    };
  }, [fetchAlphasFromBackend]);

  const refreshAuthSession = useCallback(async (): Promise<AuthSessionState> => {
    const gen = ++requestGenerationRef.current;
    return await fetchAlphasFromBackend(false, gen);
  }, [fetchAlphasFromBackend]);

  const requestUnlockSignature = useCallback(async () => {
    if (
      DEMO_ENABLED &&
      demoPreset !== 'live' &&
      demoPreset !== 'disconnected' &&
      !(wallet.connected && wallet.publicKey)
    ) {
      setVerificationError(null);
      setNeedsSignature(false);
      setVerificationState('VERIFIED');
      const gen = ++requestGenerationRef.current;
      await fetchAlphasFromBackend(true, gen);
      return;
    }

    const activeAdapter = wallet.wallet?.adapter;
    const pubKey = wallet.publicKey || activeAdapter?.publicKey;
    if (!pubKey) {
      console.warn('[TrenchLabs] Cannot sign: no active wallet public key');
      setVerificationError('No active wallet connected. Please connect your Solana wallet.');
      setApiError('No active wallet connected. Please connect your Solana wallet.');
      setVerificationState('CONNECTED_UNVERIFIED');
      return;
    }
    const addr = pubKey.toBase58();
    const gen = ++requestGenerationRef.current;

    const activeSignMessage =
      wallet.signMessage ||
      (activeAdapter && typeof (activeAdapter as any).signMessage === 'function'
        ? (activeAdapter as any).signMessage.bind(activeAdapter)
        : null);

    if (!activeSignMessage) {
      console.warn('[TrenchLabs] Active wallet does not support message signing');
      setVerificationError('Verification unavailable. Try again.');
      setApiError(
        'Connected wallet does not support message signing. Please connect with Phantom, Solflare, or Trust Wallet.'
      );
      setVerificationState('VERIFICATION_FAILED');
      return;
    }

    const reqController = new AbortController();
    const timeoutId = setTimeout(() => reqController.abort(), 15_000);

    try {
      setVerificationError(null);
      setApiError(null);
      setVerificationState('VERIFYING');
      setApiLoading(true);
      const ts = Date.now();
      const msg = `TrenchLabs Access|POST|/api/auth/session|${ts}`;

      let rawSigOutput: unknown;
      try {
        rawSigOutput = await activeSignMessage(new TextEncoder().encode(msg));
      } catch (signErr: unknown) {
        if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
          return;
        }
        const errName = (signErr as { name?: string })?.name || '';
        const errMsg = (signErr as { message?: string })?.message || '';
        if (
          errName === 'WalletSignMessageError' ||
          /user rejected|rejected|window closed|cancelled|canceled|denied/i.test(errMsg)
        ) {
          setVerificationError('Verification cancelled. Sign the message to verify your wallet.');
          setVerificationState('CONNECTED_UNVERIFIED');
          return;
        }
        setVerificationError('Verification unavailable. Try again.');
        setVerificationState('VERIFICATION_FAILED');
        return;
      }

      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }

      const sigBytes: Uint8Array | null =
        rawSigOutput instanceof Uint8Array
          ? rawSigOutput
          : rawSigOutput &&
              typeof rawSigOutput === 'object' &&
              'signature' in rawSigOutput &&
              (rawSigOutput as { signature?: unknown }).signature instanceof Uint8Array
            ? (rawSigOutput as { signature: Uint8Array }).signature
            : null;

      if (!sigBytes || sigBytes.byteLength === 0) {
        setVerificationError('Verification unavailable. Try again.');
        setVerificationState('VERIFICATION_FAILED');
        return;
      }

      const sigHex = Array.from(sigBytes)
        .map((b) => (b as number).toString(16).padStart(2, '0'))
        .join('');
      const headers = {
        'x-wallet': addr,
        'x-timestamp': String(ts),
        'x-signature': sigHex,
      };
      if (pendingSessionClearRef.current) {
        await pendingSessionClearRef.current;
      }
      if (getLogoutState().pendingLogout) {
        const retryLogout = await executeServerLogout(() =>
          fetch('/api/auth/session', {
            method: 'DELETE',
            credentials: 'same-origin',
          })
        );
        if (!retryLogout.ok) {
          setVerificationError(
            'Unable to revoke previous session right now. Retry when connection returns.'
          );
          setVerificationState('VERIFICATION_FAILED');
          return;
        }
        if (pendingWalletTransitionRef.current) {
          const pending = pendingWalletTransitionRef.current;
          pendingWalletTransitionRef.current = null;
          applyClearedAuthTransition(pending.connected, pending.publicKeyBase58);
        }
      }
      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }

      const sessionRes = await fetch('/api/auth/session', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        signal: reqController.signal,
      });
      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }
      if (!sessionRes.ok) {
        if (sessionRes.status === 400 || sessionRes.status === 401) {
          setVerificationError('Verification signature expired or invalid. Please sign again.');
          setVerificationState('CONNECTED_UNVERIFIED');
          return;
        }
        if (sessionRes.status === 429) {
          setVerificationError('Too many verification attempts. Wait a minute and retry.');
          setVerificationState('VERIFICATION_FAILED');
          return;
        }
        setVerificationError('Verification unavailable. Try again.');
        setVerificationState('VERIFICATION_FAILED');
        return;
      }

      const postData = await sessionRes.json().catch(() => null);
      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }

      // Refresh canonical auth state directly from GET /api/auth/session (single authoritative source)
      const confirmRes = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: reqController.signal,
      });
      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }

      if (!confirmRes.ok) {
        try {
          sessionStorage.removeItem(ACCESS_STORAGE_KEY);
        } catch {
          // ignore
        }
        setAuthSession({
          walletAddress: addr,
          walletConnected: true,
          cryptoVerified: false,
          tier: 'guest',
          membershipTier: 'free',
          isAdmin: false,
          tierExpiresAt: null,
          telegramConnected: false,
          onboardingComplete: false,
          expiresAt: null,
        });
        setNeedsSignature(true);
        setVerificationError('Verification unavailable. Try again.');
        setVerificationState('CONNECTED_UNVERIFIED');
        return;
      }

      const confirmData = await confirmRes.json().catch(() => postData);
      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }

      setHasPublishedAlpha(Boolean(confirmData?.hasPublishedAlpha));

      const confirmedAuth = buildAuthSessionState({
        connectedWallet: addr,
        walletConnected: true,
        serverAuthenticated: Boolean(confirmData?.authenticated),
        serverCryptoVerified: Boolean(confirmData?.cryptoVerified),
        serverWallet: confirmData?.wallet ?? null,
        isAdmin: Boolean(confirmData?.isAdmin ?? confirmData?.entitlement?.isAdmin),
        entitlementTier:
          confirmData?.dashboardTier ??
          confirmData?.membershipTier ??
          confirmData?.entitlement?.membershipTier ??
          confirmData?.entitlement?.tier ??
          confirmData?.tier ??
          null,
        membershipTier:
          confirmData?.membershipTier ??
          confirmData?.entitlement?.membershipTier ??
          confirmData?.entitlement?.tier ??
          confirmData?.tier ??
          null,
        stakedAmount:
          typeof confirmData?.stakedAmount === 'number'
            ? confirmData.stakedAmount
            : typeof confirmData?.entitlement?.proEligibility?.stakedTokens === 'number'
            ? confirmData.entitlement.proEligibility.stakedTokens
            : null,
        tokenSymbol:
          typeof confirmData?.tokenSymbol === 'string' ? confirmData.tokenSymbol : null,
        tierExpiresAt:
          confirmData?.tierExpiresAt ??
          confirmData?.entitlement?.proEligibility?.latestUnlockAt ??
          null,
        telegramConnected: Boolean(confirmData?.telegramConnected),
        onboardingComplete: Boolean(confirmData?.onboardingComplete),
        expiresAt: confirmData?.expiresAt ?? null,
      });

      if (!confirmedAuth.cryptoVerified) {
        setAuthSession(confirmedAuth);
        setNeedsSignature(true);
        setVerificationError('Verification unavailable. Try again.');
        setVerificationState('CONNECTED_UNVERIFIED');
        return;
      }

      dismissalCtx?.clearWalletDismissal(addr);
      setLegacySessionRejected(false);
      setVerificationError(null);
      setAuthSession(confirmedAuth);
      setNeedsSignature(false);

      const postGen = ++requestGenerationRef.current;
      await fetchAlphasFromBackend(true, postGen);
    } catch (err: unknown) {
      if (activeWalletRef.current !== addr || requestGenerationRef.current !== gen) {
        return;
      }
      console.warn('[TrenchLabs] Sign to unlock error:', err);
      setVerificationError('Verification unavailable. Try again.');
      setVerificationState('VERIFICATION_FAILED');
    } finally {
      clearTimeout(timeoutId);
      if (activeWalletRef.current === addr) {
        setApiLoading(false);
      }
    }
  }, [wallet, demoPreset, fetchAlphasFromBackend, dismissalCtx, applyClearedAuthTransition]);

  useEffect(() => {
    const gen = ++requestGenerationRef.current;
    queueMicrotask(() => { fetchAlphasFromBackend(false, gen); });
    return () => {
      requestGenerationRef.current += 1;
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [fetchAlphasFromBackend]);

  const getAdminHeaders = useCallback(
    async (method: string, urlPath: string, bodyStr: string): Promise<Record<string, string>> => {
      const activeAdapter = wallet.wallet?.adapter;
      const pubKey = wallet.publicKey || activeAdapter?.publicKey;
      const adminAddr = (pubKey ? pubKey.toBase58() : '') || ADMIN_WALLET;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-admin-wallet': adminAddr,
      };

      const activeSignMessage =
        wallet.signMessage ||
        (activeAdapter && typeof (activeAdapter as any).signMessage === 'function'
          ? (activeAdapter as any).signMessage.bind(activeAdapter)
          : null);

      if (
        (wallet.connected || activeAdapter?.connected) &&
        pubKey &&
        activeSignMessage &&
        pubKey.toBase58() === ADMIN_WALLET
      ) {
        const ts = Date.now();
        const bodyHash = await sha256Hex(bodyStr);
        const message = ['TrenchLabs Admin', method, urlPath, ts, bodyHash].join('|');
        const sigBytes = await activeSignMessage(new TextEncoder().encode(message));
        const sigHex = Array.from(sigBytes)
          .map((b) => (b as number).toString(16).padStart(2, '0'))
          .join('');

        headers['x-admin-timestamp'] = String(ts);
        headers['x-admin-signature'] = sigHex;
        return headers;
      }

      throw new Error('Cryptographic signature required: connect Master Admin wallet');
    },
    [wallet]
  );

  const createAlphaCall = useCallback(
    async (payload: CreateCallPayload): Promise<boolean> => {
      try {
        setAdminActionError(null);
        const bodyStr = JSON.stringify(payload);
        const headers = await getAdminHeaders('POST', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'POST',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) {
            setAdminAlphas(json.adminItems);
          }
          return true;
        }
        setAdminActionError(json.message || 'Could not publish call.');
        return false;
      } catch (err) {
        console.error('[TrenchLabs] createAlphaCall error:', err);
        setAdminActionError((err as Error)?.message || 'Admin request failed.');
        return false;
      }
    },
    [getAdminHeaders]
  );

  const updateAlphaCall = useCallback(
    async (id: string, updates: Record<string, unknown>): Promise<boolean> => {
      try {
        setAdminActionError(null);
        const bodyStr = JSON.stringify({ id, ...updates });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) {
            setAdminAlphas(json.adminItems);
          }
          return true;
        }
        setAdminActionError(json.message || 'Could not update call.');
        return false;
      } catch (err) {
        console.error('[TrenchLabs] updateAlphaCall error:', err);
        setAdminActionError((err as Error)?.message || 'Admin update failed.');
        return false;
      }
    },
    [getAdminHeaders]
  );

  const togglePinCall = useCallback(
    async (id: string, nextPinned: boolean): Promise<boolean> => {
      try {
        const bodyStr = JSON.stringify({ id, pinned: nextPinned });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        return false;
      } catch (err) {
        console.error('[TrenchLabs] togglePinCall error:', err);
        return false;
      }
    },
    [getAdminHeaders]
  );

  const toggleMaxAlpha = useCallback(
    async (id: string, nextMaxAlpha: boolean): Promise<boolean> => {
      try {
        const bodyStr = JSON.stringify({ id, isMaxAlpha: nextMaxAlpha });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        return false;
      } catch (err) {
        console.error('[TrenchLabs] toggleMaxAlpha error:', err);
        return false;
      }
    },
    [getAdminHeaders]
  );

  const updateCallCategory = useCallback(
    async (id: string, callType: CallType): Promise<boolean> => {
      try {
        const bodyStr = JSON.stringify({ id, callType });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        return false;
      } catch (err) {
        console.error('[TrenchLabs] updateCallCategory error:', err);
        return false;
      }
    },
    [getAdminHeaders]
  );

  const toggleTpHit = useCallback(
    async (id: string, tpIndex: number): Promise<boolean> => {
      try {
        const bodyStr = JSON.stringify({ id, toggleTpIndex: tpIndex });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        return false;
      } catch (err) {
        console.error('[TrenchLabs] toggleTpHit error:', err);
        return false;
      }
    },
    [getAdminHeaders]
  );

  const setCallOutcome = useCallback(
    async (id: string, outcome: 'PROFIT' | 'LOSS' | 'PENDING'): Promise<boolean> => {
      try {
        const bodyStr = JSON.stringify({ id, outcome });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        return false;
      } catch (err) {
        console.error('[TrenchLabs] setCallOutcome error:', err);
        return false;
      }
    },
    [getAdminHeaders]
  );

  const updateCallMarketCap = useCallback(
    async (id: string, marketCap: string): Promise<boolean> => {
      try {
        const bodyStr = JSON.stringify({ id, marketCap });
        const headers = await getAdminHeaders('PATCH', '/api/alphas', bodyStr);
        const res = await fetch('/api/alphas', {
          method: 'PATCH',
          headers,
          body: bodyStr,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        return false;
      } catch (err) {
        console.error('[TrenchLabs] updateCallMarketCap error:', err);
        return false;
      }
    },
    [getAdminHeaders]
  );

  const deleteAlphaCall = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        setAdminActionError(null);
        const urlPath = `/api/alphas?id=${encodeURIComponent(id)}`;
        const headers = await getAdminHeaders('DELETE', urlPath, '');
        const res = await fetch(urlPath, {
          method: 'DELETE',
          headers,
        });
        const json = await res.json();
        if (res.ok && json.ok && Array.isArray(json.items)) {
          setAlphas(json.items);
          if (Array.isArray(json.adminItems)) setAdminAlphas(json.adminItems);
          return true;
        }
        setAdminActionError(json.message || 'Could not delete call.');
        return false;
      } catch (err) {
        console.error('[TrenchLabs] deleteAlphaCall error:', err);
        setAdminActionError((err as Error)?.message || 'Admin delete failed.');
        return false;
      }
    },
    [getAdminHeaders]
  );

  const resetAuthState = useCallback(() => {
    requestGenerationRef.current += 1;
    if (abortControllerRef.current) abortControllerRef.current.abort();
    signCacheRef.current.clear();
    setAlphas([]);
    setAdminAlphas([]);
    setAdminActionError(null);
    setFavoriteError(null);
    setCallers([]);
    setPortfolio(null);
    setVerifiedUsersCount(0);
    setApiError(null);
    setVerificationError(null);
    setHasExpiredProStake(false);
    setHasPublishedAlpha(false);
    setAuthChecking(false);
    setAuthSession(DISCONNECTED_AUTH_SESSION);
    setNeedsSignature(false);
    setVerificationState('DISCONNECTED');
    try {
      sessionStorage.removeItem(ACCESS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const gen = ++requestGenerationRef.current;
    await fetchAlphasFromBackend(true, gen);
  }, [fetchAlphasFromBackend]);

  const retryPendingLogout = useCallback(async (): Promise<boolean> => {
    const res = await executeServerLogout(() =>
      fetch('/api/auth/session', {
        method: 'DELETE',
        credentials: 'same-origin',
      })
    );
    if (res.ok && pendingWalletTransitionRef.current) {
      const pending = pendingWalletTransitionRef.current;
      pendingWalletTransitionRef.current = null;
      applyClearedAuthTransition(pending.connected, pending.publicKeyBase58);
    }
    return res.ok;
  }, [applyClearedAuthTransition]);

  const value: AuthContextValue = {
    authSession,
    authChecking,
    hasExpiredProStake,
    hasPublishedAlpha,
    legacySessionRejected,
    pendingLogout: logoutUiState.pendingLogout,
    logoutError: logoutUiState.logoutError,
    retryPendingLogout,
    verificationError,
    clearVerificationError,
    refreshAuthSession,
    alphas,
    adminAlphas,
    adminActionError,
    callers,
    portfolio,
    verifiedUsersCount,
    apiLoading,
    apiError,
    needsSignature,
    verificationState,
    isUnlocked,
    refreshAll,
    requestUnlockSignature,
    signRequestHeaders,
    createAlphaCall,
    updateAlphaCall,
    togglePinCall,
    toggleMaxAlpha,
    updateCallCategory,
    toggleTpHit,
    setCallOutcome,
    updateCallMarketCap,
    deleteAlphaCall,
    getAdminHeaders,
    searchQuery,
    setSearchQuery,
    watchlist,
    toggleWatchlist,
    favorites,
    toggleFavorite,
    isFavorited,
    favoriteError,
    clearFavoriteError,
    recordAllocation,
    resetAuthState,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthState(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuthState must be used inside AuthProvider');
  }
  return ctx;
}
