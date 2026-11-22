import type { AuthSessionState } from './sessionState';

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

export const RETURN_TO_TTL_MS = 30 * 60 * 1000;

const APPROVED_WORKSPACES: readonly ReturnWorkspace[] = [
  'STAKE',
  'RAIDS',
  'ALPHA_FEED',
  'SUBMIT_ALPHA',
];

const APPROVED_FEEDS: readonly ReturnFeed[] = ['ALPHA', 'MAX_ALPHA'];

export const returnToKey = (wallet: string) =>
  `trenchlabs:returnTo:${wallet.toLowerCase()}`;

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

export function isReturnDestinationEntitled(
  target: Pick<VerificationReturnTo, 'workspace' | 'feed'>,
  authState: Pick<AuthSessionState, 'cryptoVerified' | 'tier'>
): boolean {
  if (!authState.cryptoVerified) return false;

  switch (target.workspace) {
    case 'STAKE':
    case 'RAIDS':
      return true;
    case 'ALPHA_FEED':
      if (target.feed === 'MAX_ALPHA') {
        return authState.tier === 'pro' || authState.tier === 'admin';
      }
      return (
        authState.tier === 'member' ||
        authState.tier === 'pro' ||
        authState.tier === 'admin'
      );
    case 'SUBMIT_ALPHA':
      return authState.tier === 'pro' || authState.tier === 'admin';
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
  storage?: Storage | null
): void {
  const cleanWallet = wallet?.trim();
  if (!cleanWallet) return;
  const targetStorage = resolveSessionStorage(storage);
  if (!targetStorage) return;
  try {
    targetStorage.removeItem(returnToKey(cleanWallet));
  } catch {
    // ignore storage errors
  }
}

/**
 * Consumes and deletes the wallet-scoped return record before navigation
 * so it can execute at most once.
 */
export function consumeVerificationReturnTo(
  wallet: string | null | undefined,
  authState: Pick<AuthSessionState, 'cryptoVerified' | 'tier'>,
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

/**
 * Maps an approved VerificationReturnTo destination to an internal dashboard URL.
 */
export function buildReturnHref(target: VerificationReturnTo): string {
  switch (target.workspace) {
    case 'STAKE':
      return '/dashboard?tab=STAKE';
    case 'RAIDS':
      return target.raidId
        ? `/dashboard?tab=SOCIAL&raidId=${encodeURIComponent(target.raidId)}`
        : '/dashboard?tab=SOCIAL';
    case 'ALPHA_FEED':
      return target.feed === 'MAX_ALPHA'
        ? '/dashboard?tab=MAX_ALPHA'
        : '/dashboard?tab=ALPHA';
    case 'SUBMIT_ALPHA':
      return '/dashboard?tab=SUBMIT_ALPHA';
    default:
      return '/dashboard?tab=OVERVIEW';
  }
}
