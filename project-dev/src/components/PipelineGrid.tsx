'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, AlertCircle, ShieldCheck } from 'lucide-react';
import { PipelinePreviewCards } from '@/components/ledger/PipelinePreviewCards';
import type { PublicLedgerRecord } from '@/lib/ledger/eligibility';

export interface PipelineGridProps {
  resolvedEntries?: PublicLedgerRecord[];
}

export const PipelineGrid: React.FC<PipelineGridProps> = () => {
  return (
    <section
      id="pipeline-section"
      data-testid="pipeline-section"
      className="border-b border-default bg-canvas py-16 scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-default">
          <div>
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              PROVEN TRACK RECORD
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
              INCUBATOR PIPELINE
            </h2>
            <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
              Recorded research calls verified early for community members — comparing initial entry market cap to peak recorded multiples.
            </p>
          </div>

          <Link
            href="/ledger"
            className="self-start md:self-auto h-10 px-5 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 tl-focus-ring"
          >
            <ShieldCheck className="w-4 h-4 text-mint-400" aria-hidden="true" />
            <span>VIEW FULL PERFORMANCE LEDGER</span>
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {/* 4 Aligned Early-Entry Pipeline Cards */}
        <PipelinePreviewCards testIdPrefix="illustrative-pipeline-card" />

        {/* Realised Profit Disclaimer Note */}
        <div className="rounded-card bg-surface border border-default p-5 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-text-secondary shrink-0 mt-0.5" aria-hidden="true" />
          <p className="font-sans text-xs text-text-secondary leading-relaxed">
            <strong className="text-text-primary">PERFORMANCE DISCLOSURE:</strong> Peak market-cap multiples reflect the highest recorded valuation following the original research call timestamp. Peak multiple performance does not guarantee realized profit; actual investor returns depend on individual trade timing, execution, slippage, liquidity, and risk management.
          </p>
        </div>
      </div>
    </section>
  );
};
