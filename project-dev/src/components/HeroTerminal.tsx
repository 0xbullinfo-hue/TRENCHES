'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BUY_LINKS, BUY_LOCK, SOCIAL_LINKS, WALLET_LOCK } from '@/lib/config';
import { ArrowUpRight, Send, ShieldCheck } from 'lucide-react';

export const HeroTerminal: React.FC = () => {
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  return (
    <section
      id="hero-section"
      className="relative border-b border-default bg-graphite-950 overflow-hidden scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="relative z-10 max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-10 sm:pb-14">
        {/* Launch Readiness & Positioning Status Strip */}
        <div className="mb-5 sm:mb-6 flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
            <span className="text-text-secondary">INCUBATOR:</span>
            <span className="text-mint-400">CURATED RESEARCH</span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
            <span className="text-text-secondary">COMMUNITY:</span>
            <span className="text-text-primary">OPEN</span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                WALLET_LOCK ? 'bg-status-warning' : 'bg-status-success'
              }`}
            />
            <span className="text-text-secondary">WALLET ACCESS:</span>
            <span className="text-text-primary">
              {WALLET_LOCK ? 'PRE-LAUNCH' : 'AVAILABLE'}
            </span>
          </div>
        </div>

        {/* Main 12-Column Hero Grid: Value & CTAs Left, Product Preview & Brand Mascot Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 lg:items-center">
          {/* Left Column (6 cols): Clear Positioning Headline, Supporting Copy & Action Hierarchy */}
          <div className="lg:col-span-6 flex flex-col justify-between space-y-5 min-w-0">
            <h1 className="font-sans font-bold text-text-primary text-[28px] xs:text-4xl sm:text-5xl lg:text-[46px] xl:text-[56px] leading-[1.04] tracking-tight break-words">
              ON-CHAIN RESEARCH.{' '}
              <span className="text-mint-400">BUILT IN THE TRENCHES.</span>
            </h1>

            <p className="font-sans text-sm sm:text-base lg:text-lg font-medium text-text-secondary leading-relaxed max-w-xl">
              TRENCHLABS is a curated research incubator where on-chain communities discover,
              investigate and document opportunities through structured research and transparent
              outcomes.
            </p>

            <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed max-w-xl">
              The GENESIS (<span className="text-mint-400 font-bold">$H42</span>) token is the
              platform&apos;s access key — not a trading terminal, signal bot, or guaranteed-profit
              service.
            </p>

            {/* CTA Hierarchy: Single Primary Action + Single Secondary Navigation Action */}
            <div className="space-y-3 pt-1">
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <a
                  href={communityUrl}
                  target="_blank"
                  rel="noreferrer"
                  role="button"
                  className="w-full sm:w-auto h-12 px-6 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-semibold text-sm tracking-wide uppercase inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                >
                  <Send className="w-4 h-4 fill-current shrink-0" />
                  <span>JOIN THE COMMUNITY</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2.5] shrink-0" />
                </a>

                <Link
                  href="/ledger"
                  className="w-full sm:w-auto h-12 px-5 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans font-medium text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors tl-focus-ring"
                >
                  <ShieldCheck className="w-4 h-4 text-mint-400 shrink-0" />
                  <span>VIEW PUBLIC LEDGER</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2] shrink-0" />
                </Link>
              </div>

              {/* Honest Launch Readiness & Token Status (No Disabled Fake Wallet Buttons) */}
              <div className="font-sans text-xs text-text-secondary leading-relaxed">
                <span>Public ledger and Telegram channels are active. </span>
                {WALLET_LOCK
                  ? 'Wallet verification is unavailable until public launch. '
                  : 'Wallet verification is available in the dashboard. '}
                {BUY_LOCK ? (
                  <span>GENESIS ($H42) swap links open at launch. </span>
                ) : (
                  <a
                    href={BUY_LINKS.pump}
                    target="_blank"
                    rel="noreferrer"
                    className="text-mint-400 hover:text-mint-300 underline underline-offset-2 tl-focus-ring rounded"
                  >
                    View $H42 on Pump.fun
                  </a>
                )}
                <a
                  href={SOCIAL_LINKS.x}
                  target="_blank"
                  rel="noreferrer"
                  className="text-text-primary hover:text-mint-400 underline underline-offset-2 tl-focus-ring rounded"
                >
                  Follow @Trenchlabshq on X
                </a>
                .
              </div>
            </div>
          </div>

          {/* Right Column (6 cols): Sanitized Alpha Research Product Preview + Compact Mascot Brand Mark */}
          <div className="lg:col-span-6 flex flex-col gap-3 w-full min-w-0">
            <div
              data-testid="hero-product-preview"
              className="rounded-card bg-surface border border-default p-4 sm:p-5 space-y-4 min-w-0"
            >
              {/* Preview Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-default">
                <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                  PRODUCT PREVIEW · RESEARCH FORMAT
                </span>
                <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                  SANITIZED SAMPLE
                </span>
              </div>

              {/* Research Workspace Context Strip */}
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                <span className="px-2.5 py-1 rounded-input bg-elevated border border-accent text-mint-400 font-semibold">
                  Alpha Calls
                </span>
                <span className="px-2.5 py-1 rounded-input bg-graphite-850 border border-default text-text-secondary">
                  Max Alpha (Pro)
                </span>
                <span className="px-2.5 py-1 rounded-input bg-graphite-850 border border-default text-text-secondary">
                  Review Queue
                </span>
              </div>

              {/* Sanitized Representative Call Record */}
              <div className="rounded-input bg-graphite-850 border border-default p-3.5 sm:p-4 space-y-3 min-w-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-sm sm:text-base font-extrabold text-text-primary">
                      $A*** <span className="text-text-secondary font-normal text-xs">· Masked Live Format</span>
                    </div>
                    <div className="font-sans text-xs text-text-secondary mt-0.5">
                      Curated research setup with explicit invalidation &amp; milestones
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-badge bg-canvas border border-default font-mono text-[10px] font-semibold text-text-secondary uppercase shrink-0">
                    SOL · SAMPLE
                  </span>
                </div>

                <div className="grid grid-cols-1 xs:grid-cols-3 gap-2 font-mono text-xs">
                  <div className="p-2.5 rounded bg-canvas border border-default">
                    <div className="text-[10px] text-text-tertiary uppercase">ENTRY BASELINE</div>
                    <div className="text-text-primary font-bold mt-0.5">$XXXK MC</div>
                  </div>
                  <div className="p-2.5 rounded bg-canvas border border-default">
                    <div className="text-[10px] text-text-tertiary uppercase">INVALIDATION</div>
                    <div className="text-status-warning font-bold mt-0.5">-25% SL</div>
                  </div>
                  <div className="p-2.5 rounded bg-canvas border border-default">
                    <div className="text-[10px] text-text-tertiary uppercase">TP STRUCTURE</div>
                    <div className="text-mint-400 font-bold mt-0.5">2x · 5x · 10x</div>
                  </div>
                </div>

                <div className="px-3 py-2 rounded bg-canvas border border-default flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] min-w-0">
                  <span className="text-text-secondary break-all">CA: So11•••••••MASKED</span>
                  <span className="text-text-tertiary">Post-close outcomes logged on /ledger</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs font-mono">
                <a
                  href="#product-preview"
                  className="text-mint-400 hover:text-mint-300 underline underline-offset-2 tl-focus-ring rounded"
                >
                  Inspect call anatomy below ↓
                </a>
                <Link
                  href="/ledger"
                  className="text-text-secondary hover:text-mint-400 transition-colors tl-focus-ring rounded"
                >
                  Public performance ledger →
                </Link>
              </div>
            </div>

            {/* Compact Brand Mascot Anchor (Preserved Brand Identity Without Competing Hero Footprint) */}
            <div className="flex items-center gap-3 p-3 rounded-card bg-surface border border-default">
              <Image
                src="/images/trenchlabs-hero-removebg.png"
                alt="TrenchLabs Mascot"
                width={64}
                height={64}
                priority
                className="w-12 h-12 sm:w-14 sm:h-14 rounded-input bg-canvas border border-default object-contain shrink-0 select-none"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-sans text-xs font-extrabold uppercase tracking-wider text-text-primary">
                    TRENCHLABS HQ
                  </span>
                  <span className="font-mono text-[10px] font-semibold uppercase text-mint-400">
                    CURATED INCUBATOR
                  </span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-snug">
                  Structured on-chain research curated with community discipline. Access keyed by GENESIS ($H42).
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
