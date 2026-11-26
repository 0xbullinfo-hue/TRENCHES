'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Skeleton } from '@/components/ui/Skeleton';
import { CountValue } from '@/components/primitives/formats';
import { formatLedgerDate } from '@/lib/ledger/format';
import { ArrowUpRight, CheckCircle2, ShieldCheck, AlertCircle, RefreshCw } from 'lucide-react';
import type { PerformanceCalculationResult } from '@/lib/ledger/performance-stats';

export interface PerformanceTrustSectionProps {
  showIntegrityPledge?: boolean;
  compactBottom?: boolean;
}

export const PerformanceTrustSection: React.FC<PerformanceTrustSectionProps> = ({
  showIntegrityPledge = true,
  compactBottom = false,
}) => {
  const [stats, setStats] = useState<PerformanceCalculationResult | null>(null);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/ledger/stats');
      if (!res.ok) {
        throw new Error('Unable to retrieve performance data');
      }
      const data = await res.json();
      if (!data.ok || !data.stats) {
        throw new Error(data.error || 'Invalid statistics payload');
      }
      setStats(data.stats);
      setLastUpdated(typeof data.lastUpdated === 'string' ? data.lastUpdated : null);
    } catch (err) {
      setError((err as Error).message || 'Failed to load telemetry');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/ledger/stats')
      .then((res) => {
        if (!res.ok) throw new Error('Unable to retrieve performance data');
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        if (!data.ok || !data.stats) throw new Error(data.error || 'Invalid statistics payload');
        setStats(data.stats);
        setLastUpdated(typeof data.lastUpdated === 'string' ? data.lastUpdated : null);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError((err as Error).message || 'Failed to load telemetry');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const hasResolvedRecords = Boolean(stats && stats.resolvedCalls > 0);
  const formattedLastUpdated = lastUpdated ? formatLedgerDate(lastUpdated) : '';

  return (
    <section
      id="ledger-section"
      className={`${
        compactBottom ? 'pt-12 pb-6 sm:pt-14 sm:pb-6' : 'border-b border-default py-12 sm:py-16'
      } bg-canvas scroll-mt-20 sm:scroll-mt-24`}
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-default">
          <div>
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              PUBLIC LEDGER
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
              PERFORMANCE &amp; TRUST
            </h2>
            <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
              Authoritative public ledger records matching the homepage state — documenting wins
              and losses when verified closed evidence exists, without retroactive edits or mock
              backfills.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {error && (
              <button
                type="button"
                onClick={fetchStats}
                className="h-10 px-4 rounded-input bg-transparent hover:bg-elevated border border-default text-text-secondary hover:text-text-primary font-sans text-xs font-bold uppercase inline-flex items-center gap-1.5 transition-colors cursor-pointer tl-focus-ring"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            )}

            <Link
              href="/ledger"
              className="self-start md:self-auto h-10 px-5 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 tl-focus-ring"
            >
              <span>EXPLORE FULL LEDGER</span>
              <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
            </Link>
          </div>
        </div>

        {/* State 1: Error State */}
        {error ? (
          <div className="p-6 rounded-card bg-surface border border-status-error/40 text-center space-y-3">
            <AlertCircle className="w-6 h-6 text-status-error mx-auto" />
            <div className="font-sans text-sm font-bold text-text-primary">Performance Telemetry Unavailable</div>
            <p className="font-sans text-xs text-text-secondary max-w-md mx-auto">
              Authoritative ledger metrics could not be loaded at this time. Live ledger records remain directly accessible.
            </p>
            <button
              type="button"
              onClick={fetchStats}
              className="px-4 py-2 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent text-mint-400 font-sans text-xs font-bold uppercase inline-flex items-center gap-2 cursor-pointer tl-focus-ring"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Request</span>
            </button>
          </div>
        ) : loading ? (
          /* State 2: Loading Skeleton */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="p-5 rounded-card bg-surface border border-default space-y-3 min-h-[120px]">
                <Skeleton className="h-3 w-28" />
                <Skeleton className="h-8 w-16" />
                <Skeleton className="h-3 w-36" />
              </div>
            ))}
          </div>
        ) : !hasResolvedRecords ? (
          /* State 3: Empty State (Zero Resolved Records — Consistent Awaiting Publication State) */
          <div className="p-8 rounded-card bg-surface border border-default text-center space-y-3">
            <div className="font-mono text-xs font-bold uppercase text-text-secondary tracking-wider">
              PUBLIC LEDGER STATUS · AWAITING PUBLICATION
            </div>
            <h3 className="font-sans text-lg font-bold text-text-primary">
              Public Performance Ledger Awaiting Publication
            </h3>
            <p className="font-sans text-xs text-text-secondary max-w-lg mx-auto">
              No eligible published calls have resolved yet. Illustrative pipeline preview cards are excluded from performance metrics — closed outcomes will appear here once published and resolved.
            </p>
            {stats && stats.openCalls > 0 && (
              <p className="font-mono text-xs text-status-warning tnum">
                {stats.openCalls} active call{stats.openCalls === 1 ? '' : 's'} currently in progress (excluded from win rate until resolved)
              </p>
            )}
            <div className="pt-2">
              <Link
                href="/ledger"
                className="px-4 py-2 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent text-mint-400 font-sans text-xs font-medium uppercase inline-flex items-center gap-1.5 transition-colors tl-focus-ring"
              >
                <span>View Public Ledger</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          /* State 4: Successful Data Response */
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-card bg-surface border border-default space-y-2">
                <div className="font-sans text-xs font-bold uppercase text-text-secondary tracking-wider">
                  RESOLVED CALLS
                </div>
                <div className="font-sans text-3xl font-black text-text-primary tnum">
                  <CountValue value={stats!.resolvedCalls} />
                </div>
                <div className="font-sans text-xs text-text-secondary">
                  Authoritative closed calls on public ledger
                </div>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-2">
                <div className="font-sans text-xs font-bold uppercase text-mint-400 tracking-wider flex items-center justify-between">
                  <span>PROFITABLE CALLS</span>
                  <CheckCircle2 className="w-4 h-4 text-mint-400" />
                </div>
                <div className="font-sans text-3xl font-black text-mint-400 tnum">
                  <CountValue value={stats!.profitableCalls} />
                </div>
                <div className="font-sans text-xs text-text-secondary">
                  Authoritative TP milestone or profitable close
                </div>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-2">
                <div className="font-sans text-xs font-bold uppercase text-text-secondary tracking-wider">
                  RECORDED LOSSES / SL
                </div>
                <div className="font-sans text-3xl font-black text-text-primary tnum">
                  <CountValue value={stats!.losses} />
                </div>
                <div className="font-sans text-xs text-text-secondary">
                  Authoritative SL invalidation or loss close
                </div>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-2">
                <div className="font-sans text-xs font-bold uppercase text-status-warning tracking-wider flex items-center justify-between">
                  <span>ACTIVE / OPEN CALLS</span>
                  {stats!.winRateFormatted !== '—' && (
                    <span className="text-xs text-text-secondary font-mono">{stats!.winRateFormatted} WR</span>
                  )}
                </div>
                <div className="font-sans text-3xl font-black text-status-warning tnum">
                  <CountValue value={stats!.openCalls > 0 ? stats!.openCalls : 0} />
                </div>
                <div className="font-sans text-xs text-text-secondary">
                  Excluded from resolved win-rate denominator
                </div>
              </div>
            </div>

            {formattedLastUpdated && (
              <div className="text-right font-mono text-2xs text-text-tertiary">
                Latest authoritative record: {formattedLastUpdated}
              </div>
            )}
          </div>
        )}

        {/* Institutional Trust & Non-Guarantee Statement */}
        {showIntegrityPledge && (
          <div className="rounded-card bg-surface border border-default p-6 space-y-3">
            <div className="flex items-center gap-2 text-mint-400 font-mono text-xs font-extrabold uppercase">
              <ShieldCheck className="w-4 h-4" />
              <span>INSTITUTIONAL INTEGRITY PLEDGE</span>
            </div>
            <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
              TrenchLabs is committed to zero fabrication. Illustrative preview examples and pending or open calls are never counted as completed wins or losses. Historical performance reflects past outcomes under specific market regimes and does not guarantee future results. Cryptocurrency trading carries substantial risk of loss; never trade capital you cannot afford to lose completely.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
