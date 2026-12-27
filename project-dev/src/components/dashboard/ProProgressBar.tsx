'use client';

import React, { useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, CheckCircle2, Lock, Sparkles } from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { GenesisContext } from '@/context/GenesisContext';
import { useOptionalAccountDrawer } from '@/context/AccountDrawerContext';
import { canFetchSessionEndpoints } from '@/lib/auth/sessionGate';
import { PercentValue, UsdAmount } from '@/components/primitives/formats';
import { MarketDataBadge } from './MarketDataBadge';
import {
  toGenesisProvenanceItem,
  type GenesisThresholdProvenanceInput,
} from '@/lib/stake/provenance';

interface StakeStatusResponse {
  ok?: boolean;
  current_tier?: string;
  gap_to_pro_usd?: number;
  eligible_for_pro?: boolean;
  thresholds?: {
    pro?: {
      usd_target?: number;
    };
    twap_source?: string;
    recalculated_at?: string;
    stale?: boolean;
  };
}

interface ProProgressBarProps {
  className?: string;
  isPro?: boolean;
  telegramConnected?: boolean;
}

export const ProProgressBar: React.FC<ProProgressBarProps> = ({
  className,
  isPro = false,
  telegramConnected: telegramConnectedProp,
}) => {
  const genesis = useContext(GenesisContext);
  const drawer = useOptionalAccountDrawer();
  const canFetchStatus = canFetchSessionEndpoints(genesis, true);
  const authSession = genesis?.authSession;
  const sessionVerifiedPro = Boolean(
    authSession?.walletConnected && authSession?.cryptoVerified && authSession?.tier === 'pro'
  );
  const sessionVerifiedAdmin = Boolean(
    authSession?.walletConnected && authSession?.cryptoVerified && authSession?.isAdmin
  );
  const sessionMembershipUnknown = Boolean(
    authSession?.walletConnected &&
      authSession?.cryptoVerified &&
      !sessionVerifiedAdmin &&
      authSession?.membershipTier === 'unknown'
  );
  const authoritativePro = isPro || sessionVerifiedPro;
  const authoritativeFullAccess = sessionVerifiedAdmin || authoritativePro;
  const isTelegramActive =
    telegramConnectedProp ??
    Boolean(drawer?.telegramConnected || authSession?.telegramConnected);

  const [loading, setLoading] = useState<boolean>(true);
  const [gapToPro, setGapToPro] = useState<number | null>(null);
  const [targetUsd, setTargetUsd] = useState<number>(100);
  const [unlocked, setUnlocked] = useState<boolean>(authoritativeFullAccess);
  const [oracleUnavailable, setOracleUnavailable] = useState<boolean>(false);
  const [provenance, setProvenance] = useState<GenesisThresholdProvenanceInput | null>(null);

  useEffect(() => {
    if (authoritativeFullAccess) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setUnlocked(true);
      setGapToPro(0);
      setOracleUnavailable(false);
      setLoading(false);
      return;
    }
    if (!canFetchStatus) {
      setUnlocked(false);
      setLoading(false);
      return;
    }
    let mounted = true;
    const controller = new AbortController();

    async function fetchStakeStatus() {
      try {
        setLoading(true);
        const res = await fetch('/api/stake/status', {
          signal: controller.signal,
          credentials: 'same-origin',
        });

        if (!res.ok) {
          if (mounted) setLoading(false);
          return;
        }

        const data: StakeStatusResponse = await res.json();
        if (mounted) {
          const proTarget = data.thresholds?.pro?.usd_target ?? 100;
          setTargetUsd(proTarget);
          const isStaleOracle = Boolean(
            data.thresholds?.stale ||
              data.thresholds?.twap_source === 'unavailable' ||
              data.current_tier === 'unknown'
          );
          setOracleUnavailable(isStaleOracle);
          setProvenance({
            twap_source: data.thresholds?.twap_source,
            recalculated_at: data.thresholds?.recalculated_at,
            stale: data.thresholds?.stale,
          });

          // Only mark unlocked if server session/stake tier actually confirms 'pro' without stale oracle fallback
          if (!isStaleOracle && data.current_tier === 'pro') {
            setUnlocked(true);
            setGapToPro(0);
          } else {
            setUnlocked(false);
            if (!isStaleOracle && typeof data.gap_to_pro_usd === 'number') {
              setGapToPro(data.gap_to_pro_usd);
            } else {
              setGapToPro(proTarget);
            }
          }
          setLoading(false);
        }
      } catch (err: unknown) {
        if ((err as Error)?.name !== 'AbortError' && mounted) {
          setLoading(false);
        }
      }
    }

    fetchStakeStatus();

    return () => {
      mounted = false;
      controller.abort();
    };
  }, [authoritativeFullAccess, canFetchStatus]);

  // If loading and we don't have full access or known unavailable state yet, render subtle skeleton placeholder
  if (loading && gapToPro === null && !authoritativeFullAccess && !sessionMembershipUnknown) {
    return (
      <div className={cn('p-5 rounded-card bg-surface border border-default animate-pulse space-y-2', className)}>
        <div className="h-4 w-48 bg-graphite-850 rounded-input" />
        <div className="h-2.5 w-full bg-graphite-850 rounded-full" />
      </div>
    );
  }

  const effectiveUnavailable = !authoritativeFullAccess && (sessionMembershipUnknown || oracleUnavailable);
  const showUnlocked = sessionVerifiedAdmin || (!effectiveUnavailable && (authoritativePro || unlocked));
  const effectiveGap = showUnlocked ? 0 : gapToPro ?? targetUsd;
  const currentStakedUsd = Math.max(0, targetUsd - effectiveGap);
  const percent = showUnlocked
    ? 100
    : effectiveUnavailable
    ? 0
    : Math.min(100, Math.max(0, Math.round((currentStakedUsd / targetUsd) * 100)));

  return (
    <div
      data-testid="pro-progress-bar"
      className={cn(
        'p-5 rounded-card bg-surface border border-default space-y-3 transition-colors',
        className
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {showUnlocked ? (
            <CheckCircle2 className="w-4 h-4 text-mint-400 shrink-0" aria-hidden="true" />
          ) : (
            <Lock className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
          )}
          <span className="font-sans text-xs font-semibold uppercase tracking-wider text-text-primary">
            {sessionVerifiedAdmin
              ? 'ADMIN ACCESS · FULL PLATFORM ACCESS'
              : effectiveUnavailable
              ? 'PRO VERIFICATION UNAVAILABLE'
              : showUnlocked
              ? 'PRO TIER UNLOCKED'
              : 'PRO TIER UNLOCK PROGRESS'}
          </span>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 tabular-nums">
            <PercentValue value={percent} />
          </span>
        </div>

        <div className="font-mono text-xs text-text-secondary flex items-center gap-2 flex-wrap">
          {sessionVerifiedAdmin ? (
            <span className="text-mint-400 font-semibold inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              No token holding or stake required · Full Dashboard &amp; Telegram access
            </span>
          ) : effectiveUnavailable ? (
            <span>Price oracle unavailable — PRO entitlement unverified</span>
          ) : showUnlocked ? (
            <span className="text-mint-400 font-semibold inline-flex items-center gap-1">
              <Sparkles className="w-3 h-3" aria-hidden="true" />
              {isTelegramActive
                ? 'Maximum Alpha & Instant Telegram Calls Active'
                : 'Maximum Alpha Active · Link Telegram for Alerts'}
            </span>
          ) : (
            <span>
              <strong className="text-text-primary font-bold">
                <UsdAmount value={effectiveGap} />
              </strong>{' '}
              remaining of ${targetUsd} target
            </span>
          )}
          <MarketDataBadge item={toGenesisProvenanceItem(provenance)} />
        </div>
      </div>

      {/* Progress Track */}
      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Pro tier unlock progress"
        className="w-full h-2.5 bg-input rounded-full overflow-hidden border border-default"
      >
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            showUnlocked ? 'bg-status-success' : 'bg-mint-500'
          )}
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* Footer guidance / Stake CTA */}
      {!showUnlocked && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
          <p className="font-sans text-xs text-text-secondary">
            Stake $100 USD of the qualifying access token for 60 days on StakePoint to unlock all Alpha Calls, MAX Alpha, Submit Alpha and full Telegram access.
          </p>
          <Link
            href="/dashboard/stake"
            onClick={() => drawer?.closeDrawer()}
            className="font-mono text-xs font-semibold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 shrink-0 self-start sm:self-auto transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring rounded px-1"
          >
            <span>Stake to unlock Pro</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
};
