'use client';

import React, { useEffect, useRef } from 'react';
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

  const walletMismatch = Boolean(
    expectedWallet &&
      authSession.walletConnected &&
      authSession.walletAddress &&
      authSession.walletAddress !== expectedWallet
  );

  const requiresRedirect = Boolean(
    authSession.walletConnected &&
      authSession.walletAddress &&
      (!authSession.cryptoVerified || walletMismatch)
  );

  useEffect(() => {
    if (authChecking || !requiresRedirect || !authSession.walletAddress) return;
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
  }, [authChecking, authSession, dismissal, requiresRedirect, router, walletMismatch]);

  if (requiresRedirect) {
    return (
      <div className="p-6" data-testid="stake-route-guard-loading">
        <StakeFormSkeleton />
      </div>
    );
  }

  return <>{children}</>;
}
