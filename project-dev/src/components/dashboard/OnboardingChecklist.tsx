'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  ExternalLink,
  Sparkles,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { GenesisContext } from '@/context/GenesisContext';
import { useOptionalAccountDrawer } from '@/context/AccountDrawerContext';
import { BUY_LINKS, BUY_LOCK } from '@/lib/config';

export interface OnboardingChecklistProps {
  className?: string;
  compact?: boolean;
  onExploreCalls?: () => void;
  onVerifyWallet?: () => void;
  onConnectTelegram?: () => void;
  onOpenStake?: () => void;
  onDismissComplete?: () => void;
  // Optional test/dependency injection overrides
  walletAddress?: string;
  isWalletConnected?: boolean;
  isVerified?: boolean;
  isUnlockedOverride?: boolean;
  telegramConnectedOverride?: boolean;
  alphaExploredOverride?: boolean;
}

const getStorageKey = (wallet: string) => `trenchlabs_onboarding_dismissed_v1:${wallet || 'anon'}`;

export const OnboardingChecklist: React.FC<OnboardingChecklistProps> = ({
  className,
  compact = false,
  onExploreCalls,
  onVerifyWallet,
  onConnectTelegram,
  onOpenStake,
  onDismissComplete,
  walletAddress,
  isWalletConnected,
  isVerified,
  isUnlockedOverride,
  telegramConnectedOverride,
  alphaExploredOverride,
}) => {
  const context = React.useContext(GenesisContext);
  const drawer = useOptionalAccountDrawer();
  const connected = isWalletConnected ?? context?.connected ?? false;
  const activeWallet = walletAddress ?? context?.publicKeyBase58 ?? '';
  const isUnlocked = isUnlockedOverride ?? context?.isUnlocked ?? false;
  const cryptoVerified =
    isVerified ?? context?.authSession?.cryptoVerified ?? Boolean(connected && isUnlocked);
  const isAdmin = Boolean(cryptoVerified && context?.authSession?.isAdmin);
  const isPro = Boolean(cryptoVerified && context?.tier?.id === 'PRO');
  const isMember = Boolean(cryptoVerified && (context?.tier?.id === 'LAB_MEMBER' || isUnlocked));
  const telegramConnected =
    telegramConnectedOverride ??
    drawer?.telegramConnected ??
    context?.authSession?.telegramConnected ??
    false;
  const alphaExplored =
    alphaExploredOverride ??
    drawer?.alphaExplored ??
    context?.authSession?.onboardingComplete ??
    false;

  const [localDismissed, setLocalDismissed] = useState<boolean>(true);

  useEffect(() => {
    if (!activeWallet) {
      queueMicrotask(() => setLocalDismissed(true));
      return;
    }
    try {
      const isDismissed = window.localStorage.getItem(getStorageKey(activeWallet)) === 'true';
      queueMicrotask(() => setLocalDismissed(isDismissed));
    } catch {
      queueMicrotask(() => setLocalDismissed(false));
    }
  }, [activeWallet]);

  const dismissed = drawer ? drawer.onboardingDismissed : localDismissed;

  if (!connected || !activeWallet || dismissed) {
    return null;
  }

  // 5 synchronized steps (never report wallet verification completed before cryptoVerified === true):
  const step1Done = Boolean(connected && activeWallet);
  const step2Done = Boolean(connected && cryptoVerified);
  const step3Done = isMember || isPro || isAdmin;
  const step4Done = Boolean(cryptoVerified && telegramConnected);
  const step5Done = Boolean(alphaExplored);

  const completedCount = [step1Done, step2Done, step3Done, step4Done, step5Done].filter(
    Boolean
  ).length;

  const handleDismiss = () => {
    setLocalDismissed(true);
    if (drawer) {
      drawer.markOnboardingDismissed(activeWallet);
    } else {
      try {
        if (activeWallet) {
          window.localStorage.setItem(getStorageKey(activeWallet), 'true');
        }
      } catch {
        // ignore
      }
    }
    onDismissComplete?.();
  };

  return (
    <div
      data-testid="onboarding-checklist"
      className={cn(
        compact
          ? 'p-4 rounded-input bg-graphite-850 border border-default space-y-3'
          : 'p-5 rounded-card bg-surface border border-default space-y-4 transition-colors',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3 pb-2.5 border-b border-default">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-input bg-graphite-800 flex items-center justify-center text-mint-400 shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-sans text-section-title uppercase tracking-wide text-text-primary">
                Getting Started in TrenchLabs HQ
              </h2>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 tabular-nums">
                {completedCount} of 5 Complete
              </span>
            </div>
            <p className="font-sans text-xs text-text-secondary">
              Complete these 5 steps for verified access, Telegram alerts, and curated research.
            </p>
          </div>
        </div>

        <Button
          type="button"
          theme="ink"
          variant="ghost"
          size="sm"
          onClick={handleDismiss}
          className="w-8 h-8 p-0 text-text-secondary hover:text-text-primary shrink-0"
          title="Dismiss onboarding checklist"
          aria-label="Dismiss onboarding checklist"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* 5 Synchronized Steps Grid */}
      <div
        className={cn(
          'grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-xs',
          compact ? 'xl:grid-cols-5' : 'lg:grid-cols-2'
        )}
      >
        {/* Step 1: Wallet Connected */}
        <div className="p-3 rounded-input bg-surface border border-default space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary font-semibold">STEP 1</span>
            {step1Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-text-secondary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-text-primary font-sans text-xs">
            Connect Solana Wallet
          </div>
          <p className="font-sans text-xs text-text-secondary">
            Solana wallet connected.
          </p>
        </div>

        {/* Step 2: Wallet Verified */}
        <div className="p-3 rounded-input bg-surface border border-default space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary font-semibold">STEP 2</span>
            {step2Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-text-secondary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-text-primary font-sans text-xs">
            Verify Wallet
          </div>
          <p className="font-sans text-xs text-text-secondary">
            {step2Done
              ? 'Server signature verified.'
              : 'Wallet connected — sign once in Overview to verify.'}
          </p>
          {!step2Done && onVerifyWallet && (
            <button
              type="button"
              onClick={onVerifyWallet}
              className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs rounded tl-focus-ring"
            >
              <span>Verify Wallet</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Step 3: Membership / Staking / PRO (Admin exempt from balance verification) */}
        <div className="p-3 rounded-input bg-surface border border-default space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary font-semibold">STEP 3</span>
            {isAdmin || isPro || step3Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-text-secondary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-text-primary font-sans text-xs">
            {isAdmin ? 'Admin Access Granted' : 'Hold ~$25 USD / Stake for Pro ($100, 60d)'}
          </div>
          <p className="font-sans text-xs text-text-secondary">
            {isAdmin
              ? 'Full Dashboard & Telegram access active — no token balance check required.'
              : isPro
              ? 'Pro tier unlocked (all Alpha Calls, MAX Alpha & Submit Alpha).'
              : step3Done
              ? 'Member active — stake $100 for 60 days for PRO.'
              : 'Hold ~$25 for Member or stake $100 for 60 days for PRO.'}
          </p>
          {!isAdmin && !isPro && (
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              {!step3Done && (
                BUY_LOCK ? (
                  <span
                    className="font-mono text-[11px] text-text-secondary"
                    title="Token details will be announced after contract deployment"
                  >
                    Access Token (Available at launch)
                  </span>
                ) : (
                  <a
                    href={BUY_LINKS.pump}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs rounded tl-focus-ring"
                  >
                    <span>Acquire Access Token</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )
              )}
              {onOpenStake ? (
                <button
                  type="button"
                  onClick={onOpenStake}
                  className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs rounded tl-focus-ring"
                >
                  <span>Stake for Pro ($100 / 60d)</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              ) : (
                <Link
                  href="/dashboard/stake"
                  onClick={() => drawer?.closeDrawer()}
                  className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs rounded tl-focus-ring"
                >
                  <span>Stake on StakePoint</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              )}
            </div>
          )}
        </div>

        {/* Step 4: Telegram Connected */}
        <div className="p-3 rounded-input bg-surface border border-default space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary font-semibold">STEP 4</span>
            {step4Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-text-secondary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-text-primary font-sans text-xs">
            Connect Telegram
          </div>
          <p className="font-sans text-xs text-text-secondary">
            {step4Done ? 'Telegram alerts connected.' : 'Link Telegram for call & TP/SL alerts.'}
          </p>
          {!step4Done && (
            <button
              type="button"
              onClick={() => {
                if (onConnectTelegram) {
                  onConnectTelegram();
                } else if (drawer) {
                  drawer.openDrawer('NOTIFICATIONS');
                }
              }}
              className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs rounded tl-focus-ring"
            >
              <span>Connect Telegram</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Step 5: First Alpha Exploration */}
        <div className="p-3 rounded-input bg-surface border border-default space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-text-secondary font-semibold">STEP 5</span>
            {step5Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-text-secondary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-text-primary font-sans text-xs">
            Explore Curated Alpha
          </div>
          <p className="font-sans text-xs text-text-secondary">
            {step5Done
              ? 'First Alpha research explored.'
              : 'Review trade milestones, CAs & TP/SL.'}
          </p>
          <Button
            type="button"
            theme="ink"
            variant="ghost"
            size="sm"
            onClick={() => {
              if (activeWallet) {
                drawer?.markAlphaExplored(activeWallet);
              }
              onExploreCalls?.();
            }}
            className="p-0 h-auto font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs text-left"
          >
            <span>Browse Calls &rarr;</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
