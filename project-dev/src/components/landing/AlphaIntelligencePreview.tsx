'use client';

import React, { useState } from 'react';
import { Target, Shield, Activity, Info, ChevronDown, ChevronUp } from 'lucide-react';

export const AlphaIntelligencePreview: React.FC = () => {
  const [expanded, setExpanded] = useState(false);

  return (
    <section id="alpha-intelligence" className="border-b border-default bg-canvas py-12">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Section Header with Progressive Disclosure Toggle */}
        <div className="pb-5 border-b border-default flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              INTELLIGENCE TELEMETRY
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
              WHAT INSIDE AN ALPHA CALL LOOKS LIKE
            </h2>
            <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
              Every trade call published by TrenchLabs contains structured risk and execution parameters so members trade with clarity.
            </p>
          </div>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="alpha-anatomy-details"
            onClick={() => setExpanded((prev) => !prev)}
            className="self-start sm:self-auto h-10 min-h-[44px] px-4 rounded-input bg-surface hover:bg-elevated border border-default hover:border-strong text-text-primary font-sans text-xs font-bold uppercase tracking-wide inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 tl-focus-ring"
          >
            <span>{expanded ? 'Hide call anatomy' : 'Inspect call anatomy'}</span>
            {expanded ? (
              <ChevronUp className="w-4 h-4 text-mint-400" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-mint-400" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* 2-Column Showcase (collapsed by default to simplify initial decision path) */}
        {expanded && (
        <div id="alpha-anatomy-details" className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left: Key Dimensions List */}
          <div className="lg:col-span-6 space-y-4">
            <div className="space-y-3">
              <div className="p-5 rounded-card bg-surface border border-default space-y-1">
                <div className="flex items-center gap-2 text-mint-400 font-mono text-xs font-bold uppercase">
                  <Target className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Entry &amp; Target Valuation</span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Clear Entry Market Cap recorded at call time, paired with mathematical Take-Profit multipliers (2x, 5x, 10x) and target market caps.
                </p>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-1">
                <div className="flex items-center gap-2 text-mint-400 font-mono text-xs font-bold uppercase">
                  <Shield className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Risk Parameter &amp; Invalidation (SL)</span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Standardized Risk Level (1 to 5), calculated 1:4 Risk:Reward ratio, and exact invalidation stop-loss percentage (-25% SL) to protect capital.
                </p>
              </div>

              <div className="p-5 rounded-card bg-surface border border-default space-y-1">
                <div className="flex items-center gap-2 text-text-primary font-mono text-xs font-bold uppercase">
                  <Activity className="w-4 h-4 text-mint-400 shrink-0" aria-hidden="true" />
                  <span>Verified Contract Address &amp; Provider Freshness</span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  Single-click verified Contract Address copy, direct links to DexScreener/Photon charts, and explicit LIVE / CACHED / UNAVAILABLE telemetry badges.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Representative Visual Card (Explicitly labeled as Illustrative Example) */}
          <div className="lg:col-span-6">
            <div className="relative rounded-card bg-surface border border-default p-6 space-y-5">
              {/* Illustrative Example Header Strip */}
              <div className="flex items-center justify-between pb-3 border-b border-default">
                <div className="flex items-center gap-2">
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
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-sans font-black text-xl text-text-primary">
                    SYNTHETIC LAB PROTOCOL <span className="text-mint-400 font-mono text-base">($SAMPLE)</span>
                  </h3>
                  <p className="font-sans text-xs text-text-secondary mt-0.5">
                    Illustrative early-stage token model • Standardized Call Anatomy
                  </p>
                </div>
                <div className="text-right font-mono">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">ENTRY MC</div>
                  <div className="text-base font-black text-text-primary">$400K</div>
                </div>
              </div>

              {/* 2x2 Parameters: Mathematically Consistent (25% risk vs 100% gain = 1:4 R:R) */}
              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
                <div className="p-3 rounded-input bg-graphite-850 space-y-1">
                  <div className="text-[10px] text-text-secondary uppercase font-bold">RISK RATING</div>
                  <div className="text-text-primary font-bold">Level 2 / 5 <span className="text-mint-400 text-[11px]">(1:4 R:R)</span></div>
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
              <div className="px-3 py-2 rounded-input bg-graphite-850 flex items-center justify-between gap-2 font-mono text-xs min-w-0">
                <span className="text-text-secondary text-[11px] truncate min-w-0">
                  CA: SAMPLE1111111111111111111111111111111111111
                </span>
                <span className="text-mint-400 text-[11px] font-bold shrink-0">FORMAT SPEC</span>
              </div>

              {/* Bottom Notice */}
              <div className="pt-2 flex items-center gap-2 text-[11px] font-sans text-text-secondary">
                <Info className="w-3.5 h-3.5 text-text-secondary shrink-0" aria-hidden="true" />
                <span>Illustrative call anatomy representation. Not live advice or active recommendations.</span>
              </div>
            </div>
          </div>
        </div>
        )}
      </div>
    </section>
  );
};
