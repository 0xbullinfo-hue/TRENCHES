'use client';

import React from 'react';
import { Target, Shield, Activity, Info } from 'lucide-react';

export const AlphaIntelligencePreview: React.FC = () => {
  return (
    <section
      id="product-preview"
      data-testid="product-preview-section"
      className="border-b border-default bg-canvas py-12 sm:py-16 scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Header */}
        <div className="pb-6 border-b border-default">
          <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
            MEMBER EVALUATION GUIDE
          </span>
          <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
            HOW MEMBERS REVIEW ALPHA &amp; EVALUATE GUIDED ENTRY
          </h2>
          <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
            Members never blindly chase alerts. Each published call pairs curated thesis context
            with guided entry parameters, invalidation bounds, and live telemetry freshness so you
            assess risk independently.
          </p>
        </div>

        {/* 2-Column Showcase: Breakdown Explanations on Left, Representative Card on Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left: Key Dimensions List */}
          <div className="lg:col-span-6 space-y-4 min-w-0">
            <div className="space-y-3">
              <div className="p-5 rounded-card bg-surface border border-default space-y-1">
                <div className="flex items-center gap-2 text-mint-400 font-mono text-xs font-bold uppercase">
                  <Target className="w-4 h-4 shrink-0" />
                  <span>Entry &amp; Target Valuation</span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Clear Entry Market Cap recorded at publication time, paired with explicit
                  Take-Profit milestone multiples (2x, 5x, 10x) and corresponding valuation levels.
                </p>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-1">
                <div className="flex items-center gap-2 text-mint-400 font-mono text-xs font-bold uppercase">
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>Risk Parameter &amp; Invalidation (SL)</span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Standardized Risk Level (1 to 5), structured 1:4 Risk:Reward framing, and an
                  explicit downside invalidation stop-loss (-25% SL).
                </p>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-1">
                <div className="flex items-center gap-2 text-text-primary font-mono text-xs font-bold uppercase">
                  <Activity className="w-4 h-4 text-mint-400 shrink-0" />
                  <span>Verified Contract &amp; Provider Freshness</span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Validated Contract Address formatting with direct explorer inspection and explicit
                  LIVE / CACHED / UNAVAILABLE telemetry provenance labels.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Representative Visual Card (Explicitly labeled as Illustrative Example) */}
          <div className="lg:col-span-6 min-w-0">
            <div className="relative rounded-card bg-surface border border-default p-4 sm:p-6 space-y-5 min-w-0">
              {/* Illustrative Example Header Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-default">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                    ILLUSTRATIVE EXAMPLE
                  </span>
                  <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                    SOL CHAIN
                  </span>
                </div>
                <span className="font-mono text-[10px] font-semibold text-text-secondary bg-graphite-750 px-2 py-0.5 rounded-badge border border-graphite-600 uppercase tracking-[0.05em]">
                  SAMPLE ANATOMY
                </span>
              </div>

              {/* Token Info */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="font-sans font-black text-lg sm:text-xl text-text-primary">
                    SYNTHETIC LAB PROTOCOL{' '}
                    <span className="text-mint-400 font-mono text-sm sm:text-base">($SAMPLE)</span>
                  </h3>
                  <p className="font-sans text-xs text-text-secondary mt-0.5">
                    Illustrative early-stage token model • Standardized Call Anatomy
                  </p>
                </div>
                <div className="text-left sm:text-right font-mono shrink-0">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">ENTRY MC</div>
                  <div className="text-base font-black text-text-primary">$400K</div>
                </div>
              </div>

              {/* 2x2 Parameters */}
              <div className="grid grid-cols-1 xs:grid-cols-2 gap-2.5 font-mono text-xs">
                <div className="p-3 rounded-input bg-graphite-850 space-y-1">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">RISK RATING</div>
                  <div className="text-text-primary font-bold">
                    Level 2 / 5 <span className="text-mint-400 text-[11px]">(1:4 R:R)</span>
                  </div>
                </div>

                <div className="p-3 rounded-input bg-graphite-850 space-y-1">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">STOP LOSS (SL)</div>
                  <div className="text-status-warning font-extrabold">-25% SL ($300K MC)</div>
                </div>

                <div className="p-3 rounded-input bg-graphite-850 space-y-1">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">TARGET 1 &amp; 2</div>
                  <div className="text-mint-400 font-bold">2x ($800K) • 5x ($2.0M)</div>
                </div>

                <div className="p-3 rounded-input bg-graphite-850 space-y-1">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">TARGET 3</div>
                  <div className="text-mint-400 font-black">10x ($4.0M MC)</div>
                </div>
              </div>

              {/* CA Row */}
              <div className="px-3 py-2 rounded-input bg-graphite-850 flex flex-wrap items-center justify-between gap-2 font-mono text-xs min-w-0">
                <span className="text-text-secondary text-[11px] break-all min-w-0">
                  CA: SAMPLE1111111111111111111111111111111111111
                </span>
                <span className="text-mint-400 text-[11px] font-bold shrink-0">FORMAT SPEC</span>
              </div>

              {/* Bottom Notice */}
              <div className="pt-2 flex items-center gap-2 text-[11px] font-sans text-text-secondary">
                <Info className="w-3.5 h-3.5 text-text-secondary shrink-0" />
                <span>
                  Illustrative call anatomy representation. Private/active calls remain gated; not financial advice.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
