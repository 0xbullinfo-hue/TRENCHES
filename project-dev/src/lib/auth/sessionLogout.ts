'use client';

export interface LogoutClientState {
  pendingLogout: boolean;
  logoutError: string | null;
}

export interface LogoutAttemptResult {
  ok: boolean;
  retryable: boolean;
  error: string | null;
}

type LogoutListener = (state: LogoutClientState) => void;

const DEFAULT_PENDING_LOGOUT_ERROR =
  'Unable to complete server logout right now. Your session remains active until server revocation succeeds.';

let currentState: LogoutClientState = {
  pendingLogout: false,
  logoutError: null,
};

let inFlightLogout: Promise<LogoutAttemptResult> | null = null;
let lastFetcher: (() => Promise<Response>) | null = null;
let onlineListenerAttached = false;
const listeners = new Set<LogoutListener>();

function notifyListeners(): void {
  const snapshot: LogoutClientState = { ...currentState };
  for (const listener of listeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore subscriber failure
    }
  }
}

function handleOnlineRetry(): void {
  if (!currentState.pendingLogout) {
    detachOnlineListener();
    return;
  }
  void executeServerLogout(lastFetcher ?? undefined);
}

function attachOnlineListener(): void {
  if (onlineListenerAttached || typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
    return;
  }
  window.addEventListener('online', handleOnlineRetry);
  onlineListenerAttached = true;
}

function detachOnlineListener(): void {
  if (!onlineListenerAttached || typeof window === 'undefined' || typeof window.removeEventListener !== 'function') {
    return;
  }
  window.removeEventListener('online', handleOnlineRetry);
  onlineListenerAttached = false;
}

export function getLogoutState(): LogoutClientState {
  return { ...currentState };
}

export function subscribeLogoutState(listener: LogoutListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Single-flight client coordinator for `DELETE /api/auth/session`.
 * Never swallows failures: retains `pendingLogout` + error state on non-OK HTTP
 * or network errors and retries when browser connectivity returns (`online`).
 */
export async function executeServerLogout(
  fetcher?: () => Promise<Response>
): Promise<LogoutAttemptResult> {
  if (inFlightLogout) {
    return inFlightLogout;
  }

  const runFetch =
    fetcher ??
    (() =>
      fetch('/api/auth/session', {
        method: 'DELETE',
        credentials: 'same-origin',
      }));
  lastFetcher = runFetch;

  inFlightLogout = (async (): Promise<LogoutAttemptResult> => {
    try {
      const res = await runFetch();
      if (res.ok) {
        currentState = { pendingLogout: false, logoutError: null };
        detachOnlineListener();
        notifyListeners();
        return { ok: true, retryable: false, error: null };
      }

      const body = (await res.json().catch(() => null)) as
        | { message?: string; error?: string; retryable?: boolean }
        | null;
      const errMsg =
        (typeof body?.message === 'string' && body.message.trim()) ||
        DEFAULT_PENDING_LOGOUT_ERROR;
      currentState = { pendingLogout: true, logoutError: errMsg };
      attachOnlineListener();
      notifyListeners();
      return {
        ok: false,
        retryable: body?.retryable ?? res.status >= 500,
        error: errMsg,
      };
    } catch {
      currentState = {
        pendingLogout: true,
        logoutError: DEFAULT_PENDING_LOGOUT_ERROR,
      };
      attachOnlineListener();
      notifyListeners();
      return {
        ok: false,
        retryable: true,
        error: DEFAULT_PENDING_LOGOUT_ERROR,
      };
    } finally {
      inFlightLogout = null;
    }
  })();

  return inFlightLogout;
}

export function resetLogoutCoordinatorForTests(): void {
  detachOnlineListener();
  inFlightLogout = null;
  lastFetcher = null;
  currentState = { pendingLogout: false, logoutError: null };
  listeners.clear();
}
