import type { AuthSessionState, DashboardTier } from '@/lib/auth/sessionState';

export type ReturnWorkspace = 'STAKE' | 'RAIDS' | 'ALPHA_FEED' | 'SUBMIT_ALPHA';
export type ReturnFeed = 'ALPHA' | 'MAX_ALPHA';

export interface VerificationReturnTo {
  version: 1;
  walletAddress: string;
  workspace: ReturnWorkspace;
  feed?: ReturnFeed;
  raidId?: string;
  createdAt: number;
}

export type GatedActionTarget =
  | { workspace: 'STAKE' }
  | { workspace: 'RAIDS'; raidId?: string }
  | { workspace: 'ALPHA_FEED'; feed: ReturnFeed }
  | { workspace: 'SUBMIT_ALPHA' }
  | { workspace: 'EXTERNAL_POST' };

export interface EntitlementContext {
  tier?: DashboardTier;
  membershipTier?: 'free' | 'member' | 'pro' | 'unknown';
  isMember?: boolean;
  isPro?: boolean;
  isAdmin?: boolean;
}

export const RETURN_TO_TTL_MS = 30 * 60 * 1000;
export const OVERVIEW_VERIFICATION_URL = '/dashboard';

const APPROVED_WORKSPACES: readonly ReturnWorkspace[] = [
  'STAKE',
  'RAIDS',
  'ALPHA_FEED',
  'SUBMIT_ALPHA',
];

const APPROVED_FEEDS: readonly ReturnFeed[] = ['ALPHA', 'MAX_ALPHA'];

/** Canonical wallet-scoped sessionStorage key (Locked Decision D2). */
export const returnToKey = (wallet: string) =>
  `returnTo:${wallet.trim().toLowerCase()}`;

function resolveSessionStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function isValidVerificationReturnTo(
  candidate: unknown,
  expectedWallet: string,
  now = Date.now()
): candidate is VerificationReturnTo {
  if (!candidate || typeof candidate !== 'object') return false;
  const obj = candidate as Record<string, unknown>;

  if (obj.version !== 1) return false;
  if (typeof obj.walletAddress !== 'string' || !obj.walletAddress.trim()) return false;
  if (obj.walletAddress.trim().toLowerCase() !== expectedWallet.trim().toLowerCase()) {
    return false;
  }

  if (
    typeof obj.workspace !== 'string' ||
    !APPROVED_WORKSPACES.includes(obj.workspace as ReturnWorkspace)
  ) {
    return false;
  }

  if (obj.feed !== undefined) {
    if (
      obj.workspace !== 'ALPHA_FEED' ||
      typeof obj.feed !== 'string' ||
      !APPROVED_FEEDS.includes(obj.feed as ReturnFeed)
    ) {
      return false;
    }
  }

  if (obj.raidId !== undefined) {
    if (
      obj.workspace !== 'RAIDS' ||
      typeof obj.raidId !== 'string' ||
      !obj.raidId.trim()
    ) {
      return false;
    }
  }

  if (typeof obj.createdAt !== 'number' || !Number.isFinite(obj.createdAt)) {
    return false;
  }

  if (obj.createdAt > now + 60_000 || now - obj.createdAt > RETURN_TO_TTL_MS) {
    return false;
  }

  return true;
}

/**
 * Determines return target eligibility strictly from actual membership entitlement (D1).
 * Never synthesizes PRO/Member access from `isAdmin`.
 */
export function hasMembershipForReturnTarget(
  target: Exclude<GatedActionTarget, { workspace: 'EXTERNAL_POST' }>,
  entitlement: EntitlementContext
): boolean {
  const tier = entitlement.tier;
  const mTier = entitlement.membershipTier;
  const isAdmin = Boolean(entitlement.isAdmin);
  const isPro = Boolean(entitlement.isPro || tier === 'pro' || mTier === 'pro');
  const isMember = Boolean(isPro || entitlement.isMember || tier === 'member' || mTier === 'member');

  switch (target.workspace) {
    case 'STAKE':
    case 'RAIDS':
      return true;
    case 'ALPHA_FEED':
      if (isAdmin) return true;
      return target.feed === 'MAX_ALPHA' ? isPro : isMember;
    case 'SUBMIT_ALPHA':
      return isPro || isAdmin;
    default:
      return false;
  }
}

export function isReturnDestinationEntitled(
  target: Pick<VerificationReturnTo, 'workspace' | 'feed'>,
  authState: Pick<AuthSessionState, 'cryptoVerified' | 'tier'> & { isAdmin?: boolean }
): boolean {
  if (!authState.cryptoVerified) return false;
  const isAdmin = Boolean(authState.isAdmin);

  switch (target.workspace) {
    case 'STAKE':
    case 'RAIDS':
      return true;
    case 'ALPHA_FEED':
      if (isAdmin) return true;
      if (target.feed === 'MAX_ALPHA') {
        return authState.tier === 'pro';
      }
      return authState.tier === 'member' || authState.tier === 'pro';
    case 'SUBMIT_ALPHA':
      return authState.tier === 'pro' || isAdmin;
    default:
      return false;
  }
}

export function saveVerificationReturnTo(
  wallet: string | null | undefined,
  target: Omit<VerificationReturnTo, 'version' | 'walletAddress' | 'createdAt'>,
  options?: { storage?: Storage | null; now?: number }
): VerificationReturnTo | null {
  const cleanWallet = wallet?.trim();
  if (!cleanWallet) return null;

  const storage = resolveSessionStorage(options?.storage);
  if (!storage) return null;

  const now = options?.now ?? Date.now();
  const record: VerificationReturnTo = {
    version: 1,
    walletAddress: cleanWallet,
    workspace: target.workspace,
    ...(target.feed ? { feed: target.feed } : {}),
    ...(target.raidId ? { raidId: target.raidId.trim() } : {}),
    createdAt: now,
  };

  if (!isValidVerificationReturnTo(record, cleanWallet, now)) {
    return null;
  }

  try {
    storage.setItem(returnToKey(cleanWallet), JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

export function peekVerificationReturnTo(
  wallet: string | null | undefined,
  options?: { storage?: Storage | null; now?: number }
): VerificationReturnTo | null {
  const cleanWallet = wallet?.trim();
  if (!cleanWallet) return null;

  const storage = resolveSessionStorage(options?.storage);
  if (!storage) return null;

  try {
    const raw = storage.getItem(returnToKey(cleanWallet));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    const now = options?.now ?? Date.now();
    if (!isValidVerificationReturnTo(parsed, cleanWallet, now)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearVerificationReturnTo(
  wallet: string | null | undefined,
  storageOrOptions?: Storage | { storage?: Storage | null } | null
): void {
  const cleanWallet = wallet?.trim();
  if (!cleanWallet) return;
  const resolved =
    storageOrOptions && typeof storageOrOptions === 'object' && 'storage' in storageOrOptions
      ? storageOrOptions.storage
      : storageOrOptions;
  const targetStorage = resolveSessionStorage(resolved as Storage | null | undefined);
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(returnToKey(cleanWallet));
  } catch {
    // ignore storage errors
  }
}

/**
 * Consumes and deletes the wallet-scoped return record before navigation
 * so it can execute at most once. Never executes any gated action automatically.
 */
export function consumeVerificationReturnTo(
  wallet: string | null | undefined,
  authState: Pick<AuthSessionState, 'cryptoVerified' | 'tier'> & { isAdmin?: boolean },
  options?: { storage?: Storage | null; now?: number }
): VerificationReturnTo | null {
  const cleanWallet = wallet?.trim();
  if (!cleanWallet) return null;

  const storage = resolveSessionStorage(options?.storage);
  if (!storage) return null;

  const key = returnToKey(cleanWallet);
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }

  if (!raw) return null;

  // Delete before validating/returning to enforce strict one-time consumption
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    const now = options?.now ?? Date.now();
    if (!isValidVerificationReturnTo(parsed, cleanWallet, now)) {
      return null;
    }
    if (!isReturnDestinationEntitled(parsed, authState)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/** Maps an approved VerificationReturnTo destination to its canonical dashboard URL. */
export function buildReturnHref(target: VerificationReturnTo): string {
  switch (target.workspace) {
    case 'STAKE':
      return '/dashboard?tab=STAKE';
    case 'RAIDS':
      return target.raidId
        ? `/dashboard?tab=RAIDS&raidId=${encodeURIComponent(target.raidId)}`
        : '/dashboard?tab=RAIDS';
    case 'ALPHA_FEED':
      return target.feed === 'MAX_ALPHA'
        ? '/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA'
        : '/dashboard?tab=ALPHA_FEED&feed=ALPHA';
    case 'SUBMIT_ALPHA':
      return '/dashboard?tab=SUBMIT_ALPHA';
    default:
      return '/dashboard';
  }
}

export interface RouteToOverviewOptions {
  target: GatedActionTarget;
  authSession: Pick<AuthSessionState, 'walletConnected' | 'walletAddress' | 'cryptoVerified' | 'tier'>;
  entitlement?: EntitlementContext;
  clearDismissal?: (wallet: string | null | undefined) => void;
  navigateToOverview: (url: string) => void;
  storage?: Storage | null;
  now?: number;
}

export interface RouteToOverviewResult {
  proceed: boolean;
  redirected: boolean;
  savedReturnTo: VerificationReturnTo | null;
}

export function initiateVerifiedNavigationOrRedirect(
  options: RouteToOverviewOptions
): RouteToOverviewResult {
  const {
    target,
    authSession,
    entitlement,
    clearDismissal,
    navigateToOverview,
    storage,
    now,
  } = options;

  if (!authSession.walletConnected || !authSession.walletAddress) {
    return { proceed: false, redirected: false, savedReturnTo: null };
  }

  if (authSession.cryptoVerified) {
    return { proceed: true, redirected: false, savedReturnTo: null };
  }

  let savedReturnTo: VerificationReturnTo | null = null;

  if (target.workspace !== 'EXTERNAL_POST') {
    const effectiveEntitlement: EntitlementContext = entitlement ?? {
      tier: authSession.tier,
    };

    if (hasMembershipForReturnTarget(target, effectiveEntitlement)) {
      const payload: {
        workspace: ReturnWorkspace;
        feed?: ReturnFeed;
        raidId?: string;
      } =
        target.workspace === 'ALPHA_FEED'
          ? { workspace: 'ALPHA_FEED', feed: target.feed }
          : target.workspace === 'RAIDS'
          ? { workspace: 'RAIDS', ...(target.raidId ? { raidId: target.raidId } : {}) }
          : { workspace: target.workspace };

      savedReturnTo = saveVerificationReturnTo(authSession.walletAddress, payload, {
        storage,
        now,
      });
    }
  }

  clearDismissal?.(authSession.walletAddress);
  navigateToOverview(OVERVIEW_VERIFICATION_URL);

  return {
    proceed: false,
    redirected: true,
    savedReturnTo,
  };
}
