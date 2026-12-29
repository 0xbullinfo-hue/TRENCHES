import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import { GENESIS_MINT } from '@/lib/config';
import { resolveStakePointConfig } from '@/lib/stakepoint/config';
import { fetchGenesisPools } from '@/lib/stakepoint/fetchPools';
import { StakePointPool } from '@/lib/stakepoint/types';
import { StakePointCardError } from './StakePointCardError';

export function formatTvlDisplay(tvl: number | null): string | null {
  if (tvl === null || tvl === undefined || isNaN(tvl)) return null;
  if (tvl >= 1_000_000) {
    return `$${(tvl / 1_000_000).toFixed(1)}M`;
  }
  if (tvl >= 1_000) {
    return `$${(tvl / 1_000).toFixed(1)}K`;
  }
  return `$${tvl.toLocaleString()}`;
}

export function formatLockPeriodDisplay(lock: string | number | null): string | null {
  if (lock === null || lock === undefined) return null;
  const str = String(lock).trim();
  if (!str) return null;
  if (typeof lock === 'number') {
    return lock > 365 ? `${Math.round(lock / 86400)} days` : `${lock} days`;
  }
  return str;
}

interface StakePointCardViewProps {
  pools: StakePointPool[];
  poolConfigured?: boolean;
}

export function StakePointCardView({ pools, poolConfigured }: StakePointCardViewProps) {
  const effectiveConfigured =
    poolConfigured ?? resolveStakePointConfig().status === 'ACTIVE';

  // 1. Zero pools: Informative muted state per §4 & Section 11 honesty rules
  if (!pools || pools.length === 0) {
    return (
      <div
        data-testid="stakepoint-card-empty"
        className="rounded-card bg-surface border border-default p-5 flex flex-col justify-between h-full"
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-sans text-base font-extrabold text-text-primary uppercase tracking-tight">
              Staking — Access Token
            </h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-badge border border-graphite-600 bg-graphite-750 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
              {effectiveConfigured ? 'Pool Pending' : 'Pre-Launch'}
            </span>
          </div>

          <div className="rounded-input bg-graphite-850 p-4 space-y-2">
            <p className="font-sans text-xs sm:text-sm font-semibold text-text-primary">
              No staking pool is currently active for the access token.
            </p>
            <p className="font-sans text-xs text-text-secondary leading-relaxed">
              PRO requires at least <strong className="text-text-primary">$100 USD equivalent</strong> staked in a verified StakePoint pool with a <strong className="text-text-primary">60-day minimum lock</strong>. Withdrawing, closing, or reducing the stake below threshold revokes PRO.
            </p>
          </div>
        </div>

        <div className="pt-5 mt-auto">
          <a
            href="https://stakepoint.app/pools"
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto h-10 px-6 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
          >
            <span>Explore StakePoint Pools</span>
            <ArrowUpRight className="w-4 h-4 text-mint-400" />
          </a>
        </div>
      </div>
    );
  }

  // 2. Multiple or single pools: Pick highest APR pool
  const pool = pools[0];
  const hasMultiple = pools.length > 1;

  const aprValue = pool.apr;
  const aprIsPositive = aprValue !== null && aprValue > 0;
  const aprDisplay = aprValue !== null ? `${aprValue.toFixed(1)}%` : '0.0%';

  const tvlDisplay = formatTvlDisplay(pool.tvl);
  const lockDisplay = formatLockPeriodDisplay(pool.lockPeriod);
  const statusDisplay = pool.status || 'Active';

  const hasStats = Boolean(tvlDisplay || lockDisplay || statusDisplay);

  return (
    <div
      data-testid="stakepoint-card"
      className="rounded-card bg-surface border border-default p-5 flex flex-col justify-between h-full transition-all"
    >
      <div className="space-y-4">
        {/* Title Header with external link */}
        <div className="flex items-center justify-between">
          <h3 className="font-sans text-base font-extrabold text-text-primary uppercase tracking-tight">
            Staking — Access Token
          </h3>
          <a
            href={pool.poolUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="text-text-secondary hover:text-mint-400 transition-colors rounded tl-focus-ring"
            title="Open Pool on StakePoint"
          >
            <ArrowUpRight className="w-4 h-4" />
          </a>
        </div>

        {/* APR Hero Box */}
        <div className="rounded-input bg-graphite-850 p-4 space-y-1">
          <span className="font-sans text-[11px] font-bold text-text-secondary uppercase tracking-wider">
            APR
          </span>
          <div
            className={`font-mono text-[32px] font-bold leading-tight tnum ${
              aprIsPositive ? 'text-mint-400' : 'text-text-secondary'
            }`}
          >
            {aprDisplay}
          </div>
        </div>

        {/* Stats Row: TVL, Lock Period, Status (Omit entire row if TVL is null and no stats, per §4) */}
        {hasStats && (
          <div className="grid grid-cols-3 gap-3 pt-1">
            {tvlDisplay && (
              <div className="space-y-0.5">
                <span className="block font-sans text-xs uppercase text-text-secondary font-bold tracking-wider">
                  TVL
                </span>
                <span className="font-sans text-base font-semibold text-text-primary tnum">
                  {tvlDisplay}
                </span>
              </div>
            )}

            {lockDisplay && (
              <div className="space-y-0.5">
                <span className="block font-sans text-xs uppercase text-text-secondary font-bold tracking-wider">
                  Lock period
                </span>
                <span className="font-sans text-base font-semibold text-text-primary">
                  {lockDisplay}
                </span>
              </div>
            )}

            {statusDisplay && (
              <div className="space-y-0.5">
                <span className="block font-sans text-xs uppercase text-text-secondary font-bold tracking-wider">
                  Status
                </span>
                <span
                  className={`font-sans text-base font-semibold ${
                    statusDisplay.toLowerCase() === 'active' ? 'text-text-primary' : 'text-text-secondary'
                  }`}
                >
                  {statusDisplay}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* CTA Button */}
      <div className="pt-5 mt-auto space-y-3">
        <div>
          <a
            href={pool.poolUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full sm:w-auto h-10 px-6 rounded-input bg-transparent hover:bg-mint-900/40 text-mint-400 border border-accent hover:border-mint-500 font-sans font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
          >
            <span>Stake on StakePoint →</span>
          </a>
        </div>

        {hasMultiple && (
          <div className="pt-2 border-t border-default">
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
      </div>
    </div>
  );
}

// Server Component implementation per §5
export async function StakePointCard() {
  const mint = GENESIS_MINT;
  let pools: StakePointPool[] = [];
  let hasError = false;

  try {
    pools = await fetchGenesisPools();
  } catch (error) {
    console.error(`[StakePointCard] Failed to fetch pools for mint ${mint}:`, error);
    hasError = true;
  }

  if (hasError) {
    return <StakePointCardError />;
  }

  return <StakePointCardView pools={pools} />;
}
