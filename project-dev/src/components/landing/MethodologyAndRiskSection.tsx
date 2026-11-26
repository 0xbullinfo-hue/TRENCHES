'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, FileCheck2, Scale, ShieldAlert } from 'lucide-react';

const METHODOLOGY_PILLARS = [
  {
    title: 'RESOLVED CALLS ONLY',
    icon: FileCheck2,
    description:
      'Win-rate and ledger totals strictly count published, post-close Alpha Calls with explicit outcomes. Active calls, drafts, watchlist items, and illustrative previews are excluded.',
  },
  {
    title: 'PEAK VALUATION ≠ REALISED P&L',
    icon: Scale,
    description:
      'Recorded peak valuations measure the highest tracked valuation following a call, not guaranteed execution price or realised return. Individual results vary with liquidity and slippage.',
  },
  {
    title: 'NON-CUSTODIAL & INDEPENDENT',
    icon: ShieldAlert,
    description:
      'TRENCHLABS publishes educational research parameters and contract provenance. The platform never executes trades, custodies funds, or offers financial guarantees.',
  },
] as const;

/**
 * Section 7: Consolidated Research Methodology & Risk Information section.
 * Keeps methodology rules and integrity disclosures clear without duplicating ledger tables.
 */
export const MethodologyAndRiskSection: React.FC = () => {
  return (
    <section
      id="methodology-and-risk"
      data-testid="methodology-and-risk-section"
      className="border-b border-default bg-canvas py-12 sm:py-16 scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-default">
          <div>
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              STANDARDS &amp; DISCLOSURES
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
              RESEARCH METHODOLOGY &amp; RISK INFORMATION
            </h2>
            <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
              How calls are classified, verified, and bounded before and after publication.
            </p>
          </div>

          <Link
            href="/ledger"
            className="self-start md:self-auto h-10 px-4 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase tracking-wider inline-flex items-center gap-2 transition-colors shrink-0 tl-focus-ring"
          >
            <span>READ FULL LEDGER RULES</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {METHODOLOGY_PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="p-5 sm:p-6 rounded-card bg-surface border border-default space-y-3 min-w-0"
              >
                <div className="flex items-center gap-2.5 text-mint-400 font-mono text-xs font-bold uppercase">
                  <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{item.title}</span>
                </div>
                <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>

        <div className="rounded-card bg-surface border border-default p-5 sm:p-6 space-y-2.5">
          <div className="font-mono text-xs font-extrabold uppercase text-mint-400 tracking-wider">
            INSTITUTIONAL INTEGRITY &amp; RISK DISCLOSURE
          </div>
          <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
            TRENCHLABS is committed to zero fabrication: illustrative layout examples are explicitly
            marked as non-live samples and never enter resolved win-rate calculations. Digital asset
            markets carry severe risk of capital loss; always conduct independent verification (DYOR)
            and never risk capital you cannot afford to lose.
          </p>
        </div>
      </div>
    </section>
  );
};
