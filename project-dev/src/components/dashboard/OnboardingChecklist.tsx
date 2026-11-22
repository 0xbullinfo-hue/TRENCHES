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
import { BUY_LINKS } from '@/lib/config';

export interface OnboardingChecklistProps {
  className?: string;
  onExploreCalls?: () => void;
  onDismissComplete?: () => void;
  // Optional test/dependency injection overrides
  walletAddress?: string;
  isWalletConnected?: boolean;
  isVerified?: boolean;
  isUnlockedOverride?: boolean;
}

const getStorageKey = (wallet: string) => `trenchlabs_onboarding_dismissed_v1:${wallet || 'anon'}`;

export const OnboardingChecklist: React.FC<OnboardingChecklistProps> = ({
  className,
  onExploreCalls,
  onDismissComplete,
  walletAddress,
  isWalletConnected,
  isVerified,
  isUnlockedOverride,
}) => {
  const context = React.useContext(GenesisContext);
  const drawer = useOptionalAccountDrawer();
  const connected = isWalletConnected ?? context?.connected ?? false;
  const activeWallet = walletAddress ?? context?.publicKeyBase58 ?? '';
  const isUnlocked = isUnlockedOverride ?? context?.isUnlocked ?? false;
  const cryptoVerified =
    isVerified ?? context?.authSession?.cryptoVerified ?? Boolean(connected && isUnlocked);
  const isPro = Boolean(cryptoVerified && context?.tier?.id === 'PRO');
  const isMember = Boolean(cryptoVerified && (context?.tier?.id === 'LAB_MEMBER' || isUnlocked));

  const [dismissed, setDismissed] = useState<boolean>(true);

  useEffect(() => {
    if (!activeWallet) {
      queueMicrotask(() => setDismissed(true));
      return;
    }
    try {
      const isDismissed = window.localStorage.getItem(getStorageKey(activeWallet)) === 'true';
      queueMicrotask(() => setDismissed(isDismissed));
    } catch {
      queueMicrotask(() => setDismissed(false));
    }
  }, [activeWallet]);

  if (!connected || !activeWallet || dismissed) {
    return null;
  }

  // 4 steps determination (never report wallet verification completed before cryptoVerified === true):
  const step1Done = Boolean(connected && cryptoVerified);
  const step2Done = isMember || isPro;
  const step3Done = isPro;
  const step4Done = Boolean(cryptoVerified && isUnlocked);

  const completedCount = [step1Done, step2Done, step3Done, step4Done].filter(Boolean).length;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      if (activeWallet) {
        window.localStorage.setItem(getStorageKey(activeWallet), 'true');
      }
    } catch {
      // ignore
    }
    onDismissComplete?.();
  };

  return (
    <div
      data-testid="onboarding-checklist"
      className={cn(
        'p-5 sm:p-6 rounded-xl bg-ink-850 border border-ink-700 space-y-4 transition-colors shadow-none',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-ink-700">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-ink-800 border border-ink-600 flex items-center justify-center text-mint-400 shrink-0">
            <Sparkles className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-sans text-section-title uppercase tracking-wide text-tl-primary">
                Getting Started in TrenchLabs HQ
              </h2>
              <span className="font-mono text-xs px-2 py-0.5 rounded bg-ink-800 border border-ink-600 text-mint-400 font-semibold tabular-nums">
                {completedCount} of 4 Complete
              </span>
            </div>
            <p className="font-sans text-xs text-tl-secondary">
              Complete these 4 steps to get the full research, signal alert, and incubator experience.
            </p>
          </div>
        </div>

        <Button
          type="button"
          theme="ink"
          variant="ghost"
          size="sm"
          onClick={handleDismiss}
          className="w-8 h-8 p-0 text-tl-secondary hover:text-tl-primary"
          title="Dismiss onboarding checklist"
          aria-label="Dismiss onboarding checklist"
        >
          <X className="w-4 h-4" />
        </Button>
      </div>

      {/* 4 Steps Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 font-mono text-xs">
        {/* Step 1 */}
        <div className="p-3.5 rounded-lg bg-ink-800 border border-ink-600 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-tl-secondary font-semibold">STEP 1</span>
            {step1Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-tl-tertiary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-tl-primary font-sans text-xs">Connect Solana Wallet</div>
          <p className="font-sans text-xs text-tl-secondary">
            {step1Done
              ? 'Wallet connected and server-verified.'
              : 'Wallet connected — sign once in Overview to verify.'}
          </p>
        </div>

        {/* Step 2 */}
        <div className="p-3.5 rounded-lg bg-ink-800 border border-ink-600 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-tl-secondary font-semibold">STEP 2</span>
            {step2Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-tl-tertiary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-tl-primary font-sans text-xs">Hold ~$20 in $H42</div>
          <p className="font-sans text-xs text-tl-secondary">
            {step2Done ? 'Member tier holding verified.' : 'Required for standard alpha access.'}
          </p>
          {!step2Done && (
            <a
              href={BUY_LINKS.pump}
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 mt-1 text-xs rounded tl-focus-ring"
            >
              <span>Get $H42</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>

        {/* Step 3 */}
        <div className="p-3.5 rounded-lg bg-ink-800 border border-ink-600 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-tl-secondary font-semibold">STEP 3</span>
            {step3Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-tl-tertiary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-tl-primary font-sans text-xs">Stake for Pro ($250)</div>
          <p className="font-sans text-xs text-tl-secondary">
            {step3Done ? 'Pro tier unlocked (instant calls).' : 'Stake $H42 on StakePoint.'}
          </p>
          {!step3Done && (
            <Link
              href="/dashboard/stake"
              onClick={() => drawer?.closeDrawer()}
              className="font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 mt-1 text-xs rounded tl-focus-ring"
            >
              <span>Stake on StakePoint</span>
              <ArrowRight className="w-3 h-3" />
            </Link>
          )}
        </div>

        {/* Step 4 */}
        <div className="p-3.5 rounded-lg bg-ink-800 border border-ink-600 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-tl-secondary font-semibold">STEP 4</span>
            {step4Done ? (
              <CheckCircle2 className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <Circle className="w-4 h-4 text-tl-tertiary" aria-hidden="true" />
            )}
          </div>
          <div className="font-semibold text-tl-primary font-sans text-xs">Explore Curated Alpha</div>
          <p className="font-sans text-xs text-tl-secondary">Review trade milestones, CAs &amp; TP/SL.</p>
          <Button
            type="button"
            theme="ink"
            variant="ghost"
            size="sm"
            onClick={onExploreCalls}
            className="p-0 h-auto font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 text-xs text-left"
          >
            <span>Browse Calls &rarr;</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
