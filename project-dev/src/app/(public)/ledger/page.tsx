import React, { Suspense } from 'react';
import { getLedgerEntries } from '@/server/db';
import { computePerformanceStats } from '@/lib/ledger/performance-stats';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LedgerGrid } from '@/components/ledger/LedgerGrid';
import { LedgerCardSkeleton } from '@/components/ledger/LedgerCardSkeleton';
import { LedgerMethodologyExplainer } from '@/components/ledger/LedgerMethodologyExplainer';
import { TrustStrip } from '@/components/trust/TrustStrip';
import { ShieldCheck } from 'lucide-react';

export const revalidate = 60;

export default async function PublicLedgerPage(props: {
  searchParams?: Promise<{ chain?: string; sort?: 'newest' | 'multi' }>;
}) {
  const params = await props.searchParams;
  const chain = params?.chain || 'all';
  const sort = params?.sort || 'newest';

  const { entries: allEntries } = await getLedgerEntries({
    chain: 'all',
    sort,
    limit: 500,
    offset: 0,
  });
  const filtered = chain === 'all' ? allEntries : allEntries.filter((e) => e.chain.toLowerCase() === chain.toLowerCase());
  const entries = filtered.slice(0, 12);
  const total = filtered.length;
  const has_more = filtered.length > 12;
  const stats = computePerformanceStats(allEntries);
  const trustMetrics =
    stats.totalRecordedCalls > 0 && stats.winRate !== null
      ? {
          signalCount: stats.totalRecordedCalls,
          winRate: Math.round(stats.winRate),
        }
      : null;

  return (
    <div className="py-12 sm:py-16 bg-canvas text-text-primary min-h-[calc(100vh-140px)]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Page Header */}
        <div className="pb-6 border-b border-default max-w-3xl space-y-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-[10px] font-semibold bg-mint-900/40 text-mint-300 border border-mint-700 font-sans uppercase tracking-[0.05em]">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified Call History</span>
            </span>
            <span className="font-mono text-xs text-text-secondary">
              {total} Total Results
            </span>
          </div>

          <h1 className="font-sans text-3xl sm:text-4xl font-extrabold uppercase text-text-primary tracking-tight">
            Official Performance Ledger
          </h1>
          <p className="font-sans text-sm sm:text-base text-text-secondary leading-relaxed">
            Every closed early-access call recorded by the TrenchLabs team. All results display
            verified multipliers, timestamps, and contract addresses.
          </p>
        </div>

        {/* Trust summary + Dismissible Methodology Explainer (Instruction 35) */}
        <TrustStrip metrics={trustMetrics} />
        <LedgerMethodologyExplainer />

        {/* Ledger Table wrapped in Suspense for useSearchParams */}
        <ErrorBoundary panelName="Performance Ledger">
          <Suspense fallback={<LedgerCardSkeleton />}>
            <LedgerGrid
              initialEntries={entries}
              initialTotal={total}
              initialHasMore={has_more}
              initialChain={chain}
              initialSort={sort}
              isDashboardEmbed={false}
            />
          </Suspense>
        </ErrorBoundary>
      </div>
    </div>
  );
}

