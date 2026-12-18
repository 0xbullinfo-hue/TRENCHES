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
import { LedgerResponsiveTable } from './LedgerResponsiveTable';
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

  const hasPipelineRows = matchingPipelineCards.length > 0;
  const resultCountLabel =
    entries.length > 0
      ? `Showing ${entries.length} of ${total} resolved`
      : hasPipelineRows
        ? `0 resolved · ${matchingPipelineCards.length} illustrative shown`
        : currentChain !== 'all'
          ? '0 records match this filter'
          : '0 resolved';

  const chainButtonClass = (active: boolean) =>
    `font-sans text-xs font-bold uppercase tracking-wider ${
      active
        ? 'bg-mint-900/40 text-mint-300 border-mint-700'
        : 'text-text-secondary hover:text-text-primary border-default'
    }`;

  return (
    <div className="space-y-6">
      {/* Filters Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-default">
        {/* Chain Filter Pills (Canonical 4-chain set) */}
        <div role="group" aria-label="Filter by chain" className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleFilterChain('all')}
            aria-pressed={currentChain === 'all'}
            className={chainButtonClass(currentChain === 'all')}
          >
            All
          </Button>
          {PUBLIC_LEDGER_CHAINS.map((c) => (
            <Button
              key={c.value}
              variant="secondary"
              size="sm"
              onClick={() => handleFilterChain(c.value)}
              aria-pressed={currentChain === c.value}
              className={chainButtonClass(currentChain === c.value)}
            >
              {c.label}
            </Button>
          ))}
        </div>

        {/* Result count + Sort Selector (Only on full /ledger page) */}
        {!isDashboardEmbed ? (
          <div className="flex flex-wrap items-center gap-3">
            <span
              data-testid="ledger-result-count"
              role="status"
              aria-live="polite"
              className="font-mono text-xs text-text-secondary tnum"
            >
              {resultCountLabel}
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
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      {/* Error state with retry */}
      {error && (
        <div
          role="alert"
          className="p-3 rounded-input bg-status-error/10 border border-status-error/40 text-status-error text-xs font-mono flex items-center justify-between"
        >
          <span>{error}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fetchLedger(currentChain, currentSort, 0, false)}
            className="h-auto p-0 inline-flex items-center gap-1 font-bold text-status-error hover:text-text-primary underline"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </div>
      )}

      {/* Structured records: table on desktop, stacked cards on mobile (same DOM) */}
      {loading ? (
        <LedgerCardSkeleton />
      ) : entries.length > 0 ? (
        <LedgerResponsiveTable
          footer={
            <div className="p-3 text-center border-t border-default text-2xs font-mono text-text-secondary">
              Recorded by the TrenchLabs team · {total} resolved result{total === 1 ? '' : 's'} shown · Peak or exit valuations are recorded market caps, not guaranteed realized P&amp;L.
            </div>
          }
        >
          {entries.map((entry) => (
            <LedgerTableRow key={entry.id} entry={entry} />
          ))}
        </LedgerResponsiveTable>
      ) : hasPipelineRows ? (
        <div className="space-y-3">
          <div
            data-testid="ledger-no-resolved-notice"
            role="note"
            className="rounded-card border border-default bg-surface px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2"
          >
            <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
              <strong className="text-text-primary">
                {resolvedTotal > 0
                  ? 'No resolved calls match this filter.'
                  : 'No resolved calls have been published yet.'}
              </strong>{' '}
              The rows below are illustrative examples, not verified results.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {currentChain !== 'all' && resolvedTotal > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid="ledger-clear-chain-filter"
                  onClick={() => handleFilterChain('all')}
                >
                  CLEAR FILTER
                </Button>
              )}
              <Link
                href="/#pipeline-section"
                className="inline-flex items-center gap-1 font-mono text-xs text-mint-400 hover:text-mint-300 underline underline-offset-2 rounded tl-focus-ring"
              >
                <span>See the Incubator Pipeline</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          <LedgerResponsiveTable
            testId="ledger-illustrative-table"
            label="Illustrative pipeline examples"
            footer={
              <div className="p-3 text-center border-t border-default text-2xs font-mono text-text-secondary">
                Incubator Pipeline showcase list ({matchingPipelineCards.length} calls) · Excluded from authoritative resolved call counts and win-rate calculations.
              </div>
            }
          >
            <PipelinePreviewRows
              testIdPrefix="ledger-pipeline-row"
              items={matchingPipelineCards}
            />
          </LedgerResponsiveTable>
        </div>
      ) : (
        <div
          data-testid="ledger-empty-state"
          className="rounded-card bg-surface border border-default text-center space-y-4 p-8 sm:p-12"
        >
          <FolderOpen className="w-8 h-8 text-text-secondary mx-auto stroke-[1.5]" aria-hidden="true" />
          <div className="space-y-1.5 max-w-xl mx-auto">
            <h2 className="font-sans text-base sm:text-lg font-bold text-text-primary">
              {currentChain !== 'all'
                ? `No records match the ${selectedChainLabel} filter`
                : 'No Resolved Calls Recorded Yet'}
            </h2>
            <p className="font-sans text-sm text-text-secondary leading-relaxed">
              {currentChain !== 'all'
                ? resolvedTotal > 0
                  ? `No records match the selected filter. Other chains have ${resolvedTotal} resolved call${resolvedTotal === 1 ? '' : 's'}.`
                  : 'No records match the selected filter, and no resolved calls have been published yet.'
                : 'No resolved calls have been published yet. Closed calls appear here once they are published and resolved.'}
            </p>
            {activeCallsCount > 0 && currentChain === 'all' && (
              <p className="font-mono text-xs text-status-warning tnum pt-1">
                {activeCallsCount} active call{activeCallsCount === 1 ? '' : 's'} currently in progress — excluded from public ledger results until resolved.
              </p>
            )}
          </div>

          {currentChain !== 'all' && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="ledger-clear-chain-filter"
                onClick={() => handleFilterChain('all')}
              >
                CLEAR FILTER
              </Button>
            </div>
          )}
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
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}
    </div>
  );
}
