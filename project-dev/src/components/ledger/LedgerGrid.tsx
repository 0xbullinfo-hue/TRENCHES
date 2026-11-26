'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { LedgerTableRow, LedgerCardData } from './LedgerCard';
import { LedgerCardSkeleton } from './LedgerCardSkeleton';
import {
  PUBLIC_LEDGER_CHAINS,
  formatChainLabel,
  formatLedgerDate,
} from '@/lib/ledger/format';
import { isEligiblePublicLedgerEntry, normalizeLedgerChain } from '@/lib/ledger/eligibility';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '@/lib/ledger/illustrative-preview';
import { PipelinePreviewRows } from './PipelinePreviewRows';
import { ArrowUpRight, FolderOpen, RefreshCw } from 'lucide-react';

interface LedgerGridProps {
  initialEntries?: LedgerCardData[];
  initialTotal?: number;
  initialHasMore?: boolean;
  initialChain?: string;
  initialSort?: 'newest' | 'multi';
  initialResolvedTotal?: number;
  initialActiveCallsCount?: number;
  initialLastUpdated?: string | null;
  hasInitialData?: boolean;
  isDashboardEmbed?: boolean;
}

export function LedgerGrid({
  initialEntries = [],
  initialTotal = 0,
  initialHasMore = false,
  initialChain = 'all',
  initialSort = 'newest',
  initialResolvedTotal,
  initialActiveCallsCount = 0,
  initialLastUpdated = null,
  hasInitialData = false,
  isDashboardEmbed = false,
}: LedgerGridProps) {
  const searchParams = useSearchParams();

  const [currentChain, setCurrentChain] = useState<string>(
    searchParams?.get('chain') || initialChain
  );
  const [currentSort, setCurrentSort] = useState<'newest' | 'multi'>(
    ((searchParams?.get('sort') as 'newest' | 'multi') || initialSort)
  );

  const safeInitialEntries = (initialEntries || []).filter((e) =>
    isEligiblePublicLedgerEntry(e)
  );
  const [entries, setEntries] = useState<LedgerCardData[]>(safeInitialEntries);
  const [total, setTotal] = useState(initialTotal);
  const [resolvedTotal, setResolvedTotal] = useState(
    initialResolvedTotal ?? initialTotal
  );
  const [activeCallsCount, setActiveCallsCount] = useState(initialActiveCallsCount);
  const [lastUpdated, setLastUpdated] = useState<string | null>(initialLastUpdated);
  const [hasMore, setHasMore] = useState(initialHasMore);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const hasInitialFetchedRef = useRef(hasInitialData);

  const fetchLedger = useCallback(
    async (chainVal: string, sortVal: string, offset = 0, append = false) => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      const limit = isDashboardEmbed ? 8 : 12;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        const res = await fetch(
          `/api/ledger?chain=${encodeURIComponent(chainVal)}&sort=${encodeURIComponent(
            sortVal
          )}&limit=${limit}&offset=${offset}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          let message = "The ledger couldn't be loaded. Check your connection and try again.";
          if (res.status === 429) {
            message = 'Too many requests. Please wait a moment and try again.';
          } else if (res.status >= 500) {
            message = 'Ledger service temporarily unavailable. Please try again.';
          } else if (res.status === 404) {
            message = 'Ledger records not found.';
          }
          throw new Error(message);
        }
        const data = await res.json();
        if (controller.signal.aborted) return;
        const incoming: LedgerCardData[] = Array.isArray(data.entries)
          ? data.entries.filter((e: unknown) => isEligiblePublicLedgerEntry(e))
          : [];
        if (append) {
          setEntries((prev) => [...prev, ...incoming]);
        } else {
          setEntries(incoming);
        }
        setTotal(typeof data.total === 'number' ? data.total : incoming.length);
        setHasMore(Boolean(data.has_more));
        if (typeof data.resolved_total === 'number') {
          setResolvedTotal(data.resolved_total);
        }
        if (typeof data.active_calls_count === 'number') {
          setActiveCallsCount(data.active_calls_count);
        }
        if (data.last_updated === null || typeof data.last_updated === 'string') {
          setLastUpdated(data.last_updated);
        }
      } catch (err: unknown) {
        if (controller.signal.aborted || (err as Error)?.name === 'AbortError') {
          return;
        }
        const message =
          (err as Error)?.message && !(err as Error)?.message.startsWith('HTTP ')
            ? (err as Error).message
            : "The ledger couldn't be loaded. Check your connection and try again.";
        setError(message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [isDashboardEmbed]
  );

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (entries.length === 0 && !hasInitialFetchedRef.current) {
      hasInitialFetchedRef.current = true;
      fetchLedger(currentChain, currentSort, 0, false);
    }
  }, [fetchLedger, currentChain, currentSort, entries.length]);

  const handleFilterChain = (chain: string) => {
    setCurrentChain(chain);
    fetchLedger(chain, currentSort, 0, false);
    if (typeof window !== 'undefined' && !isDashboardEmbed) {
      const url = new URL(window.location.href);
      if (chain === 'all') url.searchParams.delete('chain');
      else url.searchParams.set('chain', chain);
      window.history.replaceState(null, '', url.pathname + url.search);
    }
  };

  const handleFilterSort = (sort: 'newest' | 'multi') => {
    setCurrentSort(sort);
    fetchLedger(currentChain, sort, 0, false);
    if (typeof window !== 'undefined' && !isDashboardEmbed) {
      const url = new URL(window.location.href);
      if (sort === 'newest') url.searchParams.delete('sort');
      else url.searchParams.set('sort', sort);
      window.history.replaceState(null, '', url.pathname + url.search);
    }
  };

  const handleLoadMore = () => {
    if (loadingMore || !hasMore) return;
    fetchLedger(currentChain, currentSort, entries.length, true);
  };

  const formattedLastUpdated = lastUpdated ? formatLedgerDate(lastUpdated) : '';
  const selectedChainLabel =
    currentChain === 'all' ? 'All Chains' : formatChainLabel(currentChain);
  const normalizedChainFilter = normalizeLedgerChain(currentChain) || 'all';
  const matchingPipelineCards =
    !isDashboardEmbed && entries.length === 0
      ? ILLUSTRATIVE_PIPELINE_EXAMPLES.filter(
          (item) =>
            normalizedChainFilter === 'all' ||
            normalizeLedgerChain(item.chain) === normalizedChainFilter
        ).sort((a, b) =>
          currentSort === 'multi'
            ? parseFloat(b.profitMultiple) - parseFloat(a.profitMultiple)
            : 0
        )
      : [];

  return (
    <div className="space-y-6">
      {/* Filters Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-default">
        {/* Chain Filter Pills (Canonical 4-chain set) */}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleFilterChain('all')}
            className={`font-sans text-xs font-bold uppercase tracking-wider ${
              currentChain === 'all'
                ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                : 'text-text-secondary hover:text-text-primary border-default'
            }`}
          >
            All
          </Button>
          {PUBLIC_LEDGER_CHAINS.map((c) => (
            <Button
              key={c.value}
              variant="secondary"
              size="sm"
              onClick={() => handleFilterChain(c.value)}
              className={`font-sans text-xs font-bold uppercase tracking-wider ${
                currentChain === c.value
                  ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                  : 'text-text-secondary hover:text-text-primary border-default'
              }`}
            >
              {c.label}
            </Button>
          ))}
        </div>

        {/* Sort Selector (Only on full /ledger page) */}
        {!isDashboardEmbed ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-mono text-xs text-text-secondary tnum">
              {resolvedTotal > 0
                ? `${resolvedTotal} Resolved`
                : '0 Resolved · Awaiting Publication'}
              {activeCallsCount > 0 ? ` · ${activeCallsCount} Active (excluded)` : ''}
              {formattedLastUpdated ? ` · Updated ${formattedLastUpdated}` : ''}
            </span>
            <div className="flex items-center gap-2">
              <span className="font-sans text-xs font-bold uppercase tracking-wider text-text-secondary">
                Sort:
              </span>
              <select
                aria-label="Sort ledger entries"
                value={currentSort}
                onChange={(e) => handleFilterSort(e.target.value as 'newest' | 'multi')}
                className="h-8 px-2.5 rounded-input bg-input border border-default text-text-primary font-sans text-xs font-semibold focus:border-accent tl-focus-ring cursor-pointer"
              >
                <option value="newest">Newest ▾</option>
                <option value="multi">Highest multiple ▾</option>
              </select>
            </div>
          </div>
        ) : (
          <Link
            href="/ledger"
            className="font-mono text-xs text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 transition-colors self-start md:self-auto rounded tl-focus-ring"
          >
            <span>View full ledger</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        )}
      </div>

      {/* Error state with retry */}
      {error && (
        <div className="p-3 rounded-input bg-status-error/10 border border-status-error/40 text-status-error text-xs font-mono flex items-center justify-between">
          <span>{error}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fetchLedger(currentChain, currentSort, 0, false)}
            className="h-auto p-0 inline-flex items-center gap-1 font-bold text-status-error hover:text-text-primary underline"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {/* Structured Data Table List Presentation */}
      {loading ? (
        <LedgerCardSkeleton />
      ) : entries.length === 0 ? (
        <div className="space-y-6">
          {matchingPipelineCards.length > 0 && (
            <div className="w-full overflow-x-auto rounded-card border border-default bg-surface">
              <table className="w-full min-w-[680px] border-collapse text-sm">
                <thead>
                  <tr className="border-b border-default bg-canvas text-2xs uppercase tracking-wider font-sans font-bold text-text-secondary">
                    <th scope="col" className="px-4 py-3 text-left">Ticker</th>
                    <th scope="col" className="px-4 py-3 text-right">Entry MCAP</th>
                    <th scope="col" className="px-4 py-3 text-right">Exit MCAP</th>
                    <th scope="col" className="px-4 py-3 text-right">Multiplier</th>
                    <th scope="col" className="px-4 py-3 text-right">PnL</th>
                    <th scope="col" className="px-4 py-3 text-right">DexScreener</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  <PipelinePreviewRows
                    testIdPrefix="ledger-pipeline-row"
                    items={matchingPipelineCards}
                  />
                </tbody>
              </table>
              <div className="p-3 text-center border-t border-default text-2xs font-mono text-text-secondary">
                Incubator Pipeline showcase list ({matchingPipelineCards.length} calls) · Excluded from authoritative resolved call counts and win-rate calculations.
              </div>
            </div>
          )}

          {/* Authoritative Publication Status Notice */}
          <div
            data-testid="ledger-empty-state"
            className={`rounded-card bg-surface border border-default text-center space-y-4 ${
              matchingPipelineCards.length > 0 ? 'p-6' : 'p-8 sm:p-12'
            }`}
          >
            <FolderOpen className="w-8 h-8 text-text-secondary mx-auto stroke-[1.5]" />
            <div className="space-y-1.5 max-w-xl mx-auto">
              <h2 className="font-sans text-base sm:text-lg font-bold text-text-primary">
                {currentChain !== 'all'
                  ? `No Resolved ${selectedChainLabel} Calls Recorded Yet`
                  : 'Public Performance Ledger Awaiting Publication'}
              </h2>
              <p className="font-sans text-sm text-text-secondary leading-relaxed">
                {currentChain !== 'all'
                  ? resolvedTotal > 0
                    ? `There are currently no resolved ${selectedChainLabel} calls matching this filter. Other chains have ${resolvedTotal} resolved call${resolvedTotal === 1 ? '' : 's'}.`
                    : `No published and resolved ${selectedChainLabel} calls exist yet. The public ledger is awaiting its first eligible closed call results.`
                  : 'The authoritative resolved ledger displays closed Alpha Calls with recorded entry valuations and contract addresses once published and closed. The four Incubator Pipeline rows above match the homepage and are excluded from resolved ledger totals.'}
              </p>
              {activeCallsCount > 0 && currentChain === 'all' && (
                <p className="font-mono text-xs text-status-warning tnum pt-1">
                  {activeCallsCount} active call{activeCallsCount === 1 ? '' : 's'} currently in progress — excluded from public ledger results until resolved.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {currentChain !== 'all' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid="ledger-clear-chain-filter"
                  onClick={() => handleFilterChain('all')}
                >
                  Clear filter · Show all chains
                </Button>
              )}
              <Link
                href="/#pipeline-section"
                className="inline-flex items-center gap-1 px-3 py-2 rounded-input border border-default hover:border-strong bg-graphite-850 font-mono text-xs text-text-primary hover:text-mint-400 transition-colors tl-focus-ring"
              >
                <span>View Illustrative Pipeline Preview</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1 font-mono text-xs text-mint-400 hover:text-mint-300 underline underline-offset-2 rounded tl-focus-ring"
              >
                <span>Open Lab Terminal</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <div className="pt-4 border-t border-default text-2xs font-mono text-text-tertiary">
              Recorded by the TrenchLabs team · Resolved outcomes appear here once published and closed.
            </div>
          </div>
        </div>
      ) : (
        <div className="w-full overflow-x-auto rounded-card border border-default bg-surface">
          <table className="w-full min-w-[680px] border-collapse text-sm">
            <thead>
              <tr className="border-b border-default bg-canvas text-2xs uppercase tracking-wider font-sans font-bold text-text-secondary">
                <th scope="col" className="px-4 py-3 text-left">Ticker</th>
                <th scope="col" className="px-4 py-3 text-right">Entry MCAP</th>
                <th scope="col" className="px-4 py-3 text-right">Exit MCAP</th>
                <th scope="col" className="px-4 py-3 text-right">Multiplier</th>
                <th scope="col" className="px-4 py-3 text-right">PnL</th>
                <th scope="col" className="px-4 py-3 text-right">DexScreener</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {entries.map((entry) => (
                <LedgerTableRow key={entry.id} entry={entry} />
              ))}
            </tbody>
          </table>
          <div className="p-3 text-center border-t border-default text-2xs font-mono text-text-secondary">
            Recorded by the TrenchLabs team · {total} resolved result{total === 1 ? '' : 's'} shown · Peak or exit valuation is not guaranteed realised P&amp;L.
          </div>
        </div>
      )}

      {/* Load More Button (Only on full /ledger page) */}
      {!isDashboardEmbed && hasMore && (
        <div className="pt-6 text-center">
          <Button
            variant="secondary"
            size="md"
            onClick={handleLoadMore}
            disabled={loadingMore}
            loading={loadingMore}
            className="h-10 px-8 text-mint-400 font-sans text-xs font-bold uppercase tracking-wider gap-2 disabled:opacity-50"
          >
            <span>Load more ({total - entries.length} remaining)</span>
          </Button>
        </div>
      )}

      {/* Dashboard Embed Footer Link */}
      {isDashboardEmbed && entries.length > 0 && (
        <div className="pt-2 flex justify-end">
          <Link
            href="/ledger"
            className="font-mono text-xs text-mint-400 hover:text-mint-300 inline-flex items-center gap-1 transition-colors rounded tl-focus-ring"
          >
            <span>View full ledger ({total} calls)</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
