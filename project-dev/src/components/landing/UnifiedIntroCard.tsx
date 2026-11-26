'use client';

import React from 'react';
import Link from 'next/link';
import { SOCIAL_LINKS } from '@/lib/config';
import { ArrowUpRight, CheckCircle2, FileText, Send, Shield, Target } from 'lucide-react';

/**
 * Section 2: Unified Introduction and Product Preview Card directly below the Hero image.
 * Combines TRENCHLABS HQ / CURATED INCUBATOR identity, a spacious sanitized Product Preview
 * showing all six elements of a curated Alpha call, and the primary JOIN THE COMMUNITY CTA.
 */
export const UnifiedIntroCard: React.FC = () => {
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  return (
    <section
      id="unified-intro-card"
      data-testid="unified-intro-card"
      className="border-b border-default bg-canvas py-10 sm:py-12 scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="rounded-card bg-surface border border-default p-5 sm:p-7 lg:p-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
            {/* Left Identity & Primary CTA (4 cols) */}
            <div className="lg:col-span-4 flex flex-col justify-between space-y-5 min-w-0">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-sans text-xs font-extrabold uppercase tracking-wider text-text-primary">
                    TRENCHLABS HQ
                  </span>
                  <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                    CURATED INCUBATOR
                  </span>
                </div>

                <h2 className="font-sans text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-text-primary leading-snug">
                  STRUCTURED ALPHA RESEARCH, DOCUMENTED END-TO-END.
                </h2>

                <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
                  TRENCHLABS discovers Alpha from the trenches, researches opportunities, curates
                  findings, and publishes structured Alpha calls so members review guided entry
                  context and risk boundaries before acting independently.
                </p>
              </div>

              <div className="space-y-3 pt-1">
                <a
                  href={communityUrl}
                  target="_blank"
                  rel="noreferrer"
                  role="button"
                  className="w-full h-12 px-5 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-semibold text-sm tracking-wide uppercase inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                >
                  <Send className="w-4 h-4 fill-current shrink-0" />
                  <span>JOIN THE COMMUNITY</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2.5] shrink-0" />
                </a>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <Link
                    href="/ledger"
                    className="text-mint-400 hover:text-mint-300 underline underline-offset-2 tl-focus-ring rounded"
                  >
                    Inspect public ledger ↗
                  </Link>
                  <a
                    href="#curated-incubator"
                    className="text-text-secondary hover:text-text-primary transition-colors tl-focus-ring rounded"
                  >
                    How curation works ↓
                  </a>
                </div>
              </div>
            </div>

            {/* Right Wide Product Preview (8 cols) */}
            <div
              data-testid="hero-product-preview"
              className="lg:col-span-8 rounded-card bg-graphite-950 border border-default p-4 sm:p-6 space-y-4 min-w-0"
            >
              {/* Product Preview Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-default">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                    PRODUCT PREVIEW · RESEARCH FORMAT
                  </span>
                  <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                    SANITIZED STRUCTURE
                  </span>
                </div>
                <span className="font-mono text-[10px] text-text-tertiary uppercase">
                  ALPHA FEED · WORKSPACE SPEC
                </span>
              </div>

              {/* Project & Contract Header */}
              <div className="rounded-input bg-surface border border-default p-4 space-y-3 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-base sm:text-lg font-extrabold text-text-primary">
                        $A***
                      </span>
                      <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-default font-mono text-[10px] font-semibold text-mint-400 uppercase">
                        CURATED ALPHA FORMAT
                      </span>
                      <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-default font-mono text-[10px] text-text-secondary uppercase">
                        SOLANA
                      </span>
                    </div>
                    <p className="font-mono text-[11px] text-text-secondary break-all">
                      Project &amp; Contract: Masked in preview (So11•••••••MASKED) · Unmasked only in verified tier workspaces
                    </p>
                  </div>
                  <div className="font-mono text-left sm:text-right shrink-0">
                    <div className="text-[10px] text-text-tertiary uppercase font-semibold">
                      ACCESS TIER
                    </div>
                    <div className="text-xs font-bold text-mint-400">$H42 MEMBER / PRO</div>
                  </div>
                </div>

                {/* Research Thesis + Supporting Evidence */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                  <div className="p-3 rounded-input bg-graphite-850 border border-default space-y-1.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-mint-400">
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>RESEARCH THESIS</span>
                    </div>
                    <p className="font-sans text-xs text-text-secondary leading-relaxed">
                      Concise summary of the catalyst, on-chain accumulation trend, liquidity depth,
                      and positioning discovered and evaluated by TRENCHLABS.
                    </p>
                  </div>

                  <div className="p-3 rounded-input bg-graphite-850 border border-default space-y-1.5">
                    <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-mint-400">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>SUPPORTING RESEARCH &amp; EVIDENCE</span>
                    </div>
                    <p className="font-sans text-xs text-text-secondary leading-relaxed">
                      Contract verification links, DEX pair telemetry provenance (LIVE / CACHED /
                      UNAVAILABLE), and source attribution retained on the call record.
                    </p>
                  </div>
                </div>

                {/* Entry Guidance + Risk Management + Documented Outcomes */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3 rounded-input bg-graphite-850 border border-default space-y-1 font-mono">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-text-primary">
                      <Target className="w-3.5 h-3.5 text-mint-400 shrink-0" />
                      <span>ENTRY GUIDANCE</span>
                    </div>
                    <div className="text-xs font-bold text-text-primary pt-0.5">$XXXK Baseline MC</div>
                    <p className="font-sans text-[11px] text-text-secondary">
                      Recorded entry valuation and tier window for structured evaluation.
                    </p>
                  </div>

                  <div className="p-3 rounded-input bg-graphite-850 border border-default space-y-1 font-mono">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase text-status-warning">
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span>RISK MANAGEMENT</span>
                    </div>
                    <div className="text-xs font-bold text-status-warning pt-0.5">
                      Risk 2/5 · -25% SL · TP 2x/5x
                    </div>
                    <p className="font-sans text-[11px] text-text-secondary">
                      Explicit invalidation stop-loss and milestone targets before independent execution.
                    </p>
                  </div>

                  <div className="p-3 rounded-input bg-graphite-850 border border-default space-y-1 font-mono">
                    <div className="text-[10px] font-bold uppercase text-mint-400">
                      UPDATES &amp; OUTCOMES
                    </div>
                    <div className="text-xs font-bold text-text-primary pt-0.5">
                      CURATED → CLOSED → /ledger
                    </div>
                    <p className="font-sans text-[11px] text-text-secondary">
                      Milestone updates and post-close outcomes logged on the public ledger.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-text-tertiary">
                <span>Illustrative sanitized call format. No unpublished or gated Alpha is exposed here.</span>
                <span>Peak valuation is never realised P&amp;L.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
