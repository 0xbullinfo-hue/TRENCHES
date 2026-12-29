'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';

export interface VerificationDismissalState {
  dismissedWallets: Set<string>;
}

export interface VerificationDismissalContextValue {
  dismissedWallets: Set<string>;
  isWalletDismissed: (wallet: string | null | undefined) => boolean;
  dismissWallet: (wallet: string | null | undefined) => void;
  clearWalletDismissal: (wallet: string | null | undefined) => void;
}

const VerificationDismissalContext = createContext<
  VerificationDismissalContextValue | undefined
>(undefined);

function normalizeWallet(wallet: string | null | undefined): string | null {
  const clean = wallet?.trim().toLowerCase();
  return clean || null;
}

/**
 * Amendment 04 §3: In-memory wallet-scoped verification banner dismissal.
 * Never persisted to localStorage, sessionStorage, cookies, or database.
 * Resets automatically on hard browser refresh or a new browser session.
 */
export function VerificationDismissalProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [dismissedWallets, setDismissedWallets] = useState<Set<string>>(
    () => new Set<string>()
  );

  const isWalletDismissed = useCallback(
    (wallet: string | null | undefined): boolean => {
      const normalized = normalizeWallet(wallet);
      if (!normalized) return false;
      return dismissedWallets.has(normalized);
    },
    [dismissedWallets]
  );

  const dismissWallet = useCallback((wallet: string | null | undefined) => {
    const normalized = normalizeWallet(wallet);
    if (!normalized) return;
    setDismissedWallets((prev) => {
      if (prev.has(normalized)) return prev;
      const next = new Set(prev);
      next.add(normalized);
      return next;
    });
  }, []);

  const clearWalletDismissal = useCallback((wallet: string | null | undefined) => {
    const normalized = normalizeWallet(wallet);
    if (!normalized) return;
    setDismissedWallets((prev) => {
      if (!prev.has(normalized)) return prev;
      const next = new Set(prev);
      next.delete(normalized);
      return next;
    });
  }, []);

  const value = useMemo<VerificationDismissalContextValue>(
    () => ({
      dismissedWallets,
      isWalletDismissed,
      dismissWallet,
      clearWalletDismissal,
    }),
    [dismissedWallets, isWalletDismissed, dismissWallet, clearWalletDismissal]
  );

  return (
    <VerificationDismissalContext.Provider value={value}>
      {children}
    </VerificationDismissalContext.Provider>
  );
}

export function useVerificationDismissal(): VerificationDismissalContextValue {
  const ctx = useContext(VerificationDismissalContext);
  if (!ctx) {
    throw new Error(
      'useVerificationDismissal must be used inside VerificationDismissalProvider'
    );
  }
  return ctx;
}

export function useOptionalVerificationDismissal():
  | VerificationDismissalContextValue
  | undefined {
  return useContext(VerificationDismissalContext);
}
