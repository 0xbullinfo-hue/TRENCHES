'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  useGenesisBalance,
  useOptionalVerificationDismissal,
} from '@/context/GenesisContext';
import { StakeFormSkeleton } from '@/components/dashboard/skeletons/StakeFormSkeleton';
import {
  initiateVerifiedNavigationOrRedirect,
  OVERVIEW_VERIFICATION_URL,
} from '@/lib/auth/verificationRouting';

interface StakeRouteGuardProps {
  expectedWallet?: string | null;
  children: React.ReactNode;
}

/**
 * Page-entry guard for /dashboard/stake (Amendment 04 §10.2).
 * Intercepts connected-but-unverified users (or mismatched active wallet)
 * before StakeClientView mounts, saves STAKE return destination, clears banner
 * dismissal, and redirects to /dashboard?tab=OVERVIEW.
 */
export function StakeRouteGuard({ expectedWallet, children }: StakeRouteGuardProps) {
  const router = useRouter();
  const { authSession, authChecking } = useGenesisBalance();
  const dismissal = useOptionalVerificationDismissal();
  const redirectedKeyRef = useRef<string | null>(null);
  const [hasSeenConnectedWallet, setHasSeenConnectedWallet] = useState<boolean>(
    authSession.walletConnected
  );

  if (authSession.walletConnected && !hasSeenConnectedWallet) {
    setHasSeenConnectedWallet(true);
  }

  const walletMismatch = Boolean(
    expectedWallet &&
      authSession.walletConnected &&
      authSession.walletAddress &&
      authSession.walletAddress !== expectedWallet
  );

  const walletDisconnectedAfterSsr = Boolean(
    hasSeenConnectedWallet && !authChecking && expectedWallet && !authSession.walletConnected
  );

  const requiresRedirect = Boolean(
    authSession.walletConnected &&
      authSession.walletAddress &&
      (!authSession.cryptoVerified || walletMismatch)
  );

  useEffect(() => {
    if (authChecking) return;
    if (walletDisconnectedAfterSsr) {
      const disKey = `disconnected:${expectedWallet}`;
      if (redirectedKeyRef.current === disKey) return;
      redirectedKeyRef.current = disKey;
      router.replace('/dashboard?tab=STAKE');
      return;
    }
    if (!requiresRedirect || !authSession.walletAddress) return;
    const key = `${authSession.walletAddress}:${walletMismatch ? 'mismatch' : 'unverified'}`;
    if (redirectedKeyRef.current === key) return;
    redirectedKeyRef.current = key;

    initiateVerifiedNavigationOrRedirect({
      target: { workspace: 'STAKE' },
      authSession: {
        ...authSession,
        cryptoVerified: false,
      },
      clearDismissal: dismissal?.clearWalletDismissal,
      navigateToOverview: () => {
        router.replace(OVERVIEW_VERIFICATION_URL);
      },
    });
  }, [
    authChecking,
    authSession,
    dismissal,
    expectedWallet,
    requiresRedirect,
    router,
    walletDisconnectedAfterSsr,
    walletMismatch,
  ]);

  if (requiresRedirect || walletDisconnectedAfterSsr) {
    return (
      <div className="p-6 max-w-[560px] mx-auto" data-testid="stake-route-guard-loading">
        <StakeFormSkeleton />
      </div>
    );
  }

  return <>{children}</>;
}
