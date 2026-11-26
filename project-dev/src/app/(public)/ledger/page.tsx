import React, { Suspense } from 'react';
import { getPublicLedgerData } from '@/server/ledger';
import { formatLedgerDate } from '@/lib/ledger/format';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LedgerGrid } from '@/components/ledger/LedgerGrid';
import { LedgerCardSkeleton } from '@/components/ledger/LedgerCardSkeleton';
import { ShieldCheck } from 'lucide-react';

export const revalidate = 60;

export default async function PublicLedgerPage(props: {
  searchParams?: Promise<{ chain?: string; sort?: 'newest' | 'multi' }>;
}) {
  const params = await props.searchParams;
  const chain = params?.chain || 'all';
  const sort = params?.sort === 'multi' ? 'multi' : 'newest';

  const {
    entries,
    total,
    has_more,
    resolvedTotal,
    activeCallsCount,
    lastUpdated,
  } = await getPublicLedgerData({
    chain,
    sort,
    limit: 12,
    offset: 0,
  });

  const formattedLastUpdated = lastUpdated ? formatLedgerDate(lastUpdated) : '';

  return (
    <div className="py-12 sm:py-16 bg-canvas text-text-primary min-h-[calc(100vh-140px)]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header */}
        <div className="pb-6 border-b border-default max-w-3xl space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-[10px] font-semibold font-sans uppercase tracking-[0.05em] border ${
                resolvedTotal > 0
                  ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                  : 'bg-graphite-750 text-text-secondary border-graphite-600'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{resolvedTotal > 0 ? 'Resolved Call Ledger' : 'Awaiting Publication'}</span>
            </span>
            <span className="font-mono text-xs text-text-secondary tnum">
              {resolvedTotal > 0
                ? `${resolvedTotal} Resolved Call${resolvedTotal === 1 ? '' : 's'}${chain !== 'all' ? ` · ${total} matching` : ''}`
                : '0 Resolved Calls · Awaiting Publication'}
            </span>
            {formattedLastUpdated && (
              <span className="font-mono text-xs text-text-tertiary">
                · Last updated {formattedLastUpdated}
              </span>
            )}
          </div>

          <h1 className="font-sans text-3xl sm:text-4xl font-extrabold uppercase text-text-primary tracking-tight">
            Official Performance Ledger
          </h1>
          <p className="font-sans text-sm sm:text-base text-text-secondary leading-relaxed">
            Every closed early-access call recorded by the TrenchLabs team. Only resolved outcomes
            with verified contract addresses and entry baselines appear here.
          </p>
        </div>

        {/* Ledger Table wrapped in Suspense for useSearchParams */}
        <ErrorBoundary panelName="Performance Ledger">
          <Suspense fallback={<LedgerCardSkeleton />}>
            <LedgerGrid
              initialEntries={entries}
              initialTotal={total}
              initialHasMore={has_more}
              initialChain={chain}
              initialSort={sort}
              initialResolvedTotal={resolvedTotal}
              initialActiveCallsCount={activeCallsCount}
              initialLastUpdated={lastUpdated}
              hasInitialData={true}
              isDashboardEmbed={false}
            />
          </Suspense>
        </ErrorBoundary>
      </div>
    </div>
  );
}
