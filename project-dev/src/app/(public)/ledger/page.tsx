import React, { Suspense } from 'react';
import Link from 'next/link';
import { getPublicLedgerData } from '@/server/ledger';
import { formatLedgerDate } from '@/lib/ledger/format';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '@/lib/ledger/illustrative-preview';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LedgerGrid } from '@/components/ledger/LedgerGrid';
import { LedgerCardSkeleton } from '@/components/ledger/LedgerCardSkeleton';
import { LedgerMethodologyExplainer } from '@/components/ledger/LedgerMethodologyExplainer';
import { PipelinePreviewCards } from '@/components/ledger/PipelinePreviewCards';
import { TrustStrip } from '@/components/trust/TrustStrip';
import { AlertCircle, ArrowUpRight, ShieldCheck } from 'lucide-react';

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
    stats,
    lastUpdated,
  } = await getPublicLedgerData({
    chain,
    sort,
    limit: 12,
    offset: 0,
  });

  const trustMetrics =
    stats.resolvedCalls > 0 && stats.winRate !== null
      ? {
          signalCount: stats.resolvedCalls,
          winRate: Math.round(stats.winRate),
        }
      : null;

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

        {/* Status Classification Strip: RESOLVED vs ACTIVE vs ILLUSTRATIVE */}
        <div
          data-testid="ledger-status-classification"
          className="grid grid-cols-1 md:grid-cols-3 gap-3"
        >
          <div className="p-4 rounded-card bg-surface border border-default space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                RESOLVED
              </span>
              <span className="font-mono text-xs font-bold text-text-primary tnum">
                {resolvedTotal}
              </span>
            </div>
            <p className="font-sans text-xs text-text-secondary">
              Closed published calls with recorded outcome and contract address; included in win-rate stats.
            </p>
          </div>

          <div className="p-4 rounded-card bg-surface border border-default space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-badge bg-status-warning/10 border border-status-warning/40 text-status-warning font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                ACTIVE
              </span>
              <span className="font-mono text-xs font-bold text-text-primary tnum">
                {activeCallsCount}
              </span>
            </div>
            <p className="font-sans text-xs text-text-secondary">
              Live published calls in progress; gated to verified members and excluded until resolved.
            </p>
          </div>

          <div className="p-4 rounded-card bg-surface border border-default space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                ILLUSTRATIVE
              </span>
              <span className="font-mono text-xs font-bold text-text-secondary tnum">
                {ILLUSTRATIVE_PIPELINE_EXAMPLES.length} preview cards
              </span>
            </div>
            <p className="font-sans text-xs text-text-secondary">
              Homepage format examples (&quot;EXAMPLE / NOT A LIVE RESULT&quot;); never counted in ledger metrics.
            </p>
          </div>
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
              initialResolvedTotal={resolvedTotal}
              initialActiveCallsCount={activeCallsCount}
              initialLastUpdated={lastUpdated}
              hasInitialData={true}
              isDashboardEmbed={false}
            />
          </Suspense>
        </ErrorBoundary>

        {/* Mirrored Homepage Incubator Pipeline Preview (never counted in resolved ledger stats) */}
        {resolvedTotal === 0 && (
          <section
            id="ledger-pipeline-preview"
            data-testid="ledger-illustrative-pipeline"
            className="pt-8 border-t border-default space-y-6"
          >
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
                  ILLUSTRATIVE PIPELINE PREVIEW
                </span>
                <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
                  INCUBATOR PIPELINE
                </h2>
                <p className="font-sans text-sm text-text-secondary mt-1.5 max-w-2xl">
                  Same four project cards displayed in the homepage Incubator Pipeline section.
                  These cards are illustrative preview examples—not authoritative resolved calls—and
                  remain excluded from resolved ledger totals and win-rate metrics.
                </p>
              </div>

              <Link
                href="/#pipeline-section"
                className="self-start md:self-auto h-10 px-4 rounded-input bg-transparent hover:bg-mint-900/40 border border-default hover:border-strong text-text-primary hover:text-mint-400 font-mono text-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors shrink-0 tl-focus-ring"
              >
                <span>View on Homepage</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </div>

            <PipelinePreviewCards testIdPrefix="ledger-illustrative-card" />

            <div className="rounded-card bg-surface border border-default p-5 flex items-start gap-3">
              <AlertCircle className="w-4 h-4 text-text-secondary shrink-0 mt-0.5" />
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                <strong className="text-text-primary">ILLUSTRATIVE PREVIEW NOTICE:</strong> The
                four cards above mirror the homepage Incubator Pipeline preview examples. They are
                not published closed calls in the authoritative ledger registry and do not contribute
                to resolved call counts or win-rate calculations. Peak valuation, not realised
                P&amp;L.
              </p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
