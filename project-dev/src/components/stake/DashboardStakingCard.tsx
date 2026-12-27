'use client';

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { useGenesisBalance } from '@/context/GenesisContext';
import { canFetchSessionEndpoints } from '@/lib/auth/sessionGate';
import { formatTokenDisplay, formatUsd } from '@/lib/stake/format';
import { ArrowUpRight, ChevronDown, ChevronUp, Lock, RefreshCw, Sparkles } from 'lucide-react';
import { StakePointPool } from '@/lib/stakepoint/types';
import { formatTvlDisplay, formatLockPeriodDisplay } from '@/components/staking/StakePointCard';
import { TelegramVerificationCard } from '@/components/telegram/TelegramVerificationCard';
import { MarketDataBadge } from '@/components/dashboard/MarketDataBadge';
import { toGenesisProvenanceItem } from '@/lib/stake/provenance';

export { TelegramVerificationCard };

interface StakeStatusResponse {
  wallet: string;
  current_tier: 'free' | 'member' | 'pro';
  stake: {
    amount_raw: string;
    amount_genesis: number;
    amount_usd: number;
    staked_at: string | null;
    unlocks_at: string | null;
    days_remaining: number;
    status: 'active' | 'expired' | 'none';
  };
  thresholds: {
    pro: {
      usd_target: number;
      token_amount: string;
      genesis_usd_price: number;
      lock_days: number;
    };
    twap_source?: string;
    recalculated_at?: string;
    stale?: boolean;
  };
  eligible_for_pro: boolean;
  gap_to_pro_usd: number;
  stakepoint?: {
    configured: boolean;
    program_configured: boolean;
    pool_configured: boolean;
  };
}

function StakePointActionButton({
  ready,
  href,
  label,
  className,
}: {
  ready: boolean;
  href: string;
  label: string;
  className: string;
}) {
  if (ready) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={`h-10 px-6 rounded-input bg-transparent hover:bg-mint-900/40 text-mint-400 border border-accent hover:border-mint-500 font-sans font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring ${className}`}
      >
        <span>{label}</span>
        <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
      </a>
    );
  }

  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      title="StakePoint pool and program will be configured after token launch"
      className={`h-10 px-6 rounded-input bg-elevated border border-default text-text-disabled font-sans font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 opacity-60 cursor-not-allowed tl-focus-ring ${className}`}
    >
      <Lock className="w-3.5 h-3.5" />
      <span>{label}</span>
    </button>
  );
}

function StakePointLiveSection({
  pools,
  loading,
  error,
  onRetry,
}: {
  pools: StakePointPool[] | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
}) {
  if (loading) {
    return (
      <div className="rounded-input bg-graphite-850 p-3.5 space-y-2">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-7 w-24" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-input bg-status-error/10 border border-status-error/40 p-3 flex items-center justify-between text-xs">
        <span className="text-text-secondary">Couldn&apos;t load staking data.</span>
        <Button
          variant="ghost"
          size="sm"
          onClick={onRetry}
          className="h-auto p-0 text-mint-400 hover:text-mint-300 underline font-bold gap-1"
        >
          <RefreshCw className="w-3 h-3" />
          <span>[Retry]</span>
        </Button>
      </div>
    );
  }

  if (!pools || pools.length === 0) {
    return (
      <div className="rounded-input bg-graphite-850 p-3.5 space-y-1">
        <div className="font-sans text-xs font-bold text-text-primary">
          No staking pool is currently active for the access token.
        </div>
        <div className="font-sans text-2xs text-text-secondary">
          Check back soon or follow us for updates.
        </div>
      </div>
    );
  }

  const pool = pools[0];
  const aprValue = pool.apr;
  const aprIsPositive = aprValue !== null && aprValue > 0;
  const tvl = formatTvlDisplay(pool.tvl);
  const lock = formatLockPeriodDisplay(pool.lockPeriod);

  return (
    <div className="rounded-input bg-graphite-850 p-3.5 space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-sans text-xs font-bold text-text-secondary uppercase tracking-wider">
          LIVE STAKEPOINT APR
        </span>
        {pool.status && (
          <span className="font-sans text-xs font-bold text-mint-400 uppercase">
            ● {pool.status}
          </span>
        )}
      </div>

      <div
        className={`font-mono text-2xl sm:text-3xl font-extrabold leading-tight tnum ${aprIsPositive ? 'text-mint-400' : 'text-text-secondary'
          }`}
      >
        {aprValue !== null ? `${aprValue.toFixed(1)}%` : '0.0%'}
      </div>

      {(tvl || lock) && (
        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-default">
          {tvl && (
            <div>
              <span className="block font-sans text-2xs uppercase text-text-secondary font-bold tracking-wider">
                TVL
              </span>
              <span className="font-sans text-xs sm:text-sm font-semibold text-text-primary tnum">
                {tvl}
              </span>
            </div>
          )}
          {lock && (
            <div>
              <span className="block font-sans text-2xs uppercase text-text-secondary font-bold tracking-wider">
                Lock Period
              </span>
              <span className="font-sans text-xs sm:text-sm font-semibold text-text-primary">
                {lock}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function DashboardStakingCard({
  showTelegram = true,
  hideActionButton = false,
}: {
  showTelegram?: boolean;
  hideActionButton?: boolean;
} = {}) {
  const {
    connected,
    tier,
    publicKeyBase58,
    needsSignature,
    verificationState,
    demoPreset,
    demoEnabled,
  } = useGenesisBalance();

  const canFetchStakeStatus = canFetchSessionEndpoints(
    {
      connected,
      publicKeyBase58,
      needsSignature,
      verificationState,
      demoEnabled,
      demoPreset,
    },
    false
  );

  const [statusData, setStatusData] = useState<StakeStatusResponse | null>(null);
  const [expanded, setExpanded] = useState(false);
  const fetchGenRef = useRef(0);

  // Live StakePoint API pools
  const [pools, setPools] = useState<StakePointPool[] | null>(null);
  const [poolsLoading, setPoolsLoading] = useState(true);
  const [poolsError, setPoolsError] = useState(false);
  const [poolsConfigured, setPoolsConfigured] = useState<boolean>(
    Boolean(
      process.env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID?.trim() &&
        process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID?.trim()
    )
  );

  const loadPools = useCallback(async () => {
    try {
      setPoolsLoading(true);
      setPoolsError(false);
      const res = await fetch('/api/stakepoint/pools');
      const json = await res.json().catch(() => null);
      if (json && typeof json.configured === 'boolean') {
        setPoolsConfigured(json.configured);
      }
      if (res.ok && json) {
        setPools(json.pools || []);
      } else {
        setPoolsError(true);
      }
    } catch {
      setPoolsError(true);
    } finally {
      setPoolsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadPools();
  }, [loadPools]);

  const refreshStakeStatus = useCallback(async () => {
    if (!canFetchStakeStatus || !publicKeyBase58) {
      setStatusData(null);
      return;
    }
    const currentGen = ++fetchGenRef.current;
    try {
      const res = await fetch(`/api/stake/status?wallet=${encodeURIComponent(publicKeyBase58)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        if (currentGen === fetchGenRef.current) {
          setStatusData(json);
        }
      }
    } catch {
      // ignore
    }
  }, [canFetchStakeStatus, publicKeyBase58]);

  useEffect(() => {
    // Immediately clear old wallet data when active wallet or verification state changes
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStatusData(null);
    if (!canFetchStakeStatus || !publicKeyBase58) return;

    let active = true;
    const currentGen = ++fetchGenRef.current;
    fetch(`/api/stake/status?wallet=${encodeURIComponent(publicKeyBase58)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || currentGen !== fetchGenRef.current || !json) return;
        setStatusData(json);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [canFetchStakeStatus, publicKeyBase58]);

  const isPro = statusData?.current_tier === 'pro';
  const hasActiveStake = statusData?.stake?.status === 'active';
  const isFreeTier = statusData?.current_tier === 'free' || tier?.id === 'LOCKED';
  const gapToPro = statusData?.gap_to_pro_usd ?? 0;
  const currentStakedUsd = statusData?.stake?.amount_usd ?? 0;
  const isPartialStake = currentStakedUsd > 0 && gapToPro > 0;

  // StakePoint pool link & readiness
  const stakePointConfigured = statusData?.stakepoint?.configured ?? poolsConfigured;
  const hasPoolTarget = Boolean(
    process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID?.trim() || (pools && pools.length > 0)
  );
  const stakePointReady = Boolean(stakePointConfigured && hasPoolTarget);
  const stakePointPoolUrl =
    process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID
      ? `https://stakepoint.app/pool/${process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID}`
      : pools?.[0]?.poolUrl || 'https://stakepoint.app/pools';

  // Progress percentage for Pro
  const progressPct = useMemo(() => {
    if (!statusData?.stake?.staked_at || !statusData?.stake?.unlocks_at) return 0;
    const daysLeft = statusData.stake.days_remaining ?? 60;
    return Math.min(100, Math.max(0, Math.round(((60 - daysLeft) / 60) * 100)));
  }, [statusData]);

  // 1. Free Tier / Not Connected: Combined Staking & Requirement Card
  if (!connected || (isFreeTier && !hasActiveStake)) {
    const freeCard = (
      <div className="rounded-card bg-surface border border-default p-5 transition-all flex flex-col justify-between h-full">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-sans text-base sm:text-lg font-extrabold text-text-primary uppercase tracking-tight">
              Staking — Access Token
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-2xs font-mono text-text-secondary uppercase">
                $25 USD HELD
              </span>
              {stakePointReady && (
                <a
                  href={stakePointPoolUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-text-secondary hover:text-mint-400 transition-colors rounded tl-focus-ring"
                  title="Open Pool on StakePoint"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </a>
              )}
            </div>
          </div>

          {/* Live StakePoint Pool Data */}
          <StakePointLiveSection
            pools={pools}
            loading={poolsLoading}
            error={poolsError}
            onRetry={loadPools}
          />
        </div>

        <div className="pt-5 mt-auto space-y-4">
          {/* Access Tier Requirements */}
          <div className="space-y-3">
            <div className="space-y-1">
              <span className="font-sans text-xs font-black text-mint-400 uppercase tracking-wider block">
                MEMBER ACCESS
              </span>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                Hold at least $25 USD of the qualifying access token in your connected wallet to unlock Member access (first &amp; last of each 5-post Alpha cohort).
              </p>
            </div>

            <div className="space-y-1">
              <span className="font-sans text-xs font-black text-text-primary uppercase tracking-wider block">
                PRO ACCESS
              </span>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                Stake at least $100 USD of the qualifying access token for 60 days through StakePoint to unlock Pro access. Qualifying stakes are verified independently of your liquid wallet balance.
              </p>
            </div>
          </div>

          {!hideActionButton && (
            <div className="flex flex-wrap items-center gap-2.5">
              <StakePointActionButton
                ready={stakePointReady}
                href={stakePointPoolUrl}
                label="STAKE ON STAKEPOINT"
                className="w-full sm:w-auto"
              />
              <Link
                href="/#choose-your-access"
                className="w-full sm:w-auto h-10 px-5 rounded-input bg-transparent hover:bg-elevated border border-default text-text-primary font-sans text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center transition-colors cursor-pointer tl-focus-ring"
              >
                <span>VIEW TIERS</span>
              </Link>
            </div>
          )}

          {!stakePointReady && (
            <p className="font-sans text-2xs text-text-secondary leading-relaxed">
              Token details and the StakePoint verification pool will be announced after contract deployment.
            </p>
          )}

          {/* Powered by StakePoint. */}
          <p className="font-sans text-2xs text-text-tertiary pt-2.5 border-t border-default">
            Qualifying stake stays locked for 60 days and cannot be withdrawn until unlock. • Powered by StakePoint
          </p>
        </div>
      </div>
    );

    if (!showTelegram) {
      return freeCard;
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-stretch">
        <TelegramVerificationCard connected={connected} isPro={false} />
        {freeCard}
      </div>
    );
  }

  // 2. Pro Tier: Combined Active Status & Live Staking Card
  if (isPro && hasActiveStake) {
    const daysLeft = statusData?.stake?.days_remaining ?? 60;

    const proCard = (
      <div className="rounded-card bg-surface border border-accent hover:border-mint-500 p-5 transition-colors flex flex-col justify-between h-full">
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-sans text-base sm:text-lg font-extrabold text-text-primary uppercase tracking-tight">
              Staking — Access Token
            </h3>
            <div className="flex items-center gap-2">
              <span className="text-text-secondary text-xs font-mono">
                ({daysLeft} days remaining)
              </span>
              {stakePointReady && (
                <a
                  href={stakePointPoolUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-text-secondary hover:text-mint-400 transition-colors rounded tl-focus-ring"
                  title="Open Pool on StakePoint"
                >
                  <ArrowUpRight className="w-4 h-4" />
                </a>
              )}
            </div>
          </div>

          {/* Live StakePoint Pool Data */}
          <StakePointLiveSection
            pools={pools}
            loading={poolsLoading}
            error={poolsError}
            onRetry={loadPools}
          />
        </div>

        <div className="pt-5 mt-auto space-y-3">
          {/* On top of buttons */}
          <div className="space-y-1.5">
            <h4 className="font-sans text-base font-extrabold text-text-primary uppercase tracking-tight">
              PRO STAKE LOCK ACTIVE
            </h4>

            <p className="font-sans text-xs text-text-secondary leading-relaxed flex items-center gap-2 flex-wrap">
              <span>
                {formatUsd(Number(statusData?.stake?.amount_usd || 100))} staked ({formatTokenDisplay(statusData?.stake?.amount_genesis || 0)} Tokens)
              </span>
              <MarketDataBadge item={toGenesisProvenanceItem(statusData?.thresholds)} />
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {!hideActionButton && (
              <StakePointActionButton
                ready={stakePointReady}
                href={stakePointPoolUrl}
                label="STAKE ADDITIONAL"
                className=""
              />
            )}

            <Button
              variant="secondary"
              size="md"
              onClick={() => setExpanded(!expanded)}
              className="h-10 px-4 text-text-primary text-xs font-bold gap-1.5"
            >
              <span>Details</span>
              {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </Button>
          </div>

          {/* Expanded Progress / Details */}
          {expanded && (
            <div className="pt-3 border-t border-default space-y-2 font-sans text-xs">
              <div className="flex justify-between text-2xs font-mono text-text-secondary">
                <span>Lock Duration</span>
                <span>{progressPct}% elapsed</span>
              </div>
              <div className="w-full h-2 bg-canvas rounded-full overflow-hidden border border-default">
                <div
                  className="h-full bg-status-success rounded-full transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Powered by StakePoint. */}
          <p className="font-sans text-2xs text-text-tertiary pt-2.5 border-t border-default">
            Qualifying stake stays locked for 60 days and cannot be withdrawn until unlock. • Powered by StakePoint
          </p>
        </div>
      </div>
    );

    if (!showTelegram) {
      return proCard;
    }

    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-stretch">
        <TelegramVerificationCard connected={connected} isPro={true} />
        {proCard}
      </div>
    );
  }

  // 3. Member Tier: Combined Upgrade to Pro & Live Staking Card
  const title = isPartialStake
    ? `Stake $${gapToPro.toFixed(0)} more to unlock Pro`
    : 'Upgrade to Pro';
  const subtitle = isPartialStake
    ? `You currently have ${formatUsd(currentStakedUsd)} staked. Stake the remaining balance to reach $100.`
    : 'Stake $100 USD worth of the qualifying access token for 60 days to unlock all Alpha Calls, MAX Alpha, Submit Alpha and full Telegram access.';

  const memberCard = (
    <div className="rounded-card bg-surface border border-accent hover:border-mint-500 p-5 transition-all duration-150 flex flex-col justify-between h-full">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-sans text-base sm:text-lg font-extrabold text-text-primary uppercase tracking-tight">
            Staking — Access Token
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-2xs font-mono text-text-secondary uppercase">
              60-DAY LOCK
            </span>
            {stakePointReady && (
              <a
                href={stakePointPoolUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-text-secondary hover:text-mint-400 transition-colors rounded tl-focus-ring"
                title="Open Pool on StakePoint"
              >
                <ArrowUpRight className="w-4 h-4" />
              </a>
            )}
          </div>
        </div>

        {/* Live StakePoint Pool Data */}
        <StakePointLiveSection
          pools={pools}
          loading={poolsLoading}
          error={poolsError}
          onRetry={loadPools}
        />
      </div>

      <div className="pt-5 mt-auto space-y-3">
        {/* On top of the buttons */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h4 className="font-sans text-base sm:text-lg font-extrabold text-text-primary uppercase tracking-tight">
              {title}
            </h4>
            <MarketDataBadge item={toGenesisProvenanceItem(statusData?.thresholds)} />
          </div>

          <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
            {subtitle}
          </p>
        </div>

        {!hideActionButton && (
          <div>
            <StakePointActionButton
              ready={stakePointReady}
              href={stakePointPoolUrl}
              label="STAKE FOR PRO"
              className="w-full sm:w-auto"
            />
          </div>
        )}

        {!stakePointReady && (
          <p className="font-sans text-2xs text-text-secondary leading-relaxed">
            Token details and the StakePoint verification pool will be announced after contract deployment.
          </p>
        )}

        {pools && pools.length > 1 && (
          <div className="pt-1.5 border-t border-default">
            <a
              href="https://stakepoint.app/pools"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-bold text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 transition-colors rounded tl-focus-ring"
            >
              <span>View all pools →</span>
            </a>
          </div>
        )}

        {/* Powered by StakePoint. */}
        <p className="font-sans text-2xs text-text-tertiary pt-2.5 border-t border-default">
          Qualifying stake stays locked for 60 days and cannot be withdrawn until unlock. • Powered by StakePoint
        </p>
      </div>
    </div>
  );

  if (!showTelegram) {
    return memberCard;
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-stretch">
      {/* 1. LEFT CARD: Telegram Call Alerts & Get Verified Button */}
      <TelegramVerificationCard connected={connected} isPro={false} />

      {/* 2. RIGHT CARD: Staking Card */}
      {memberCard}
    </div>
  );
}

