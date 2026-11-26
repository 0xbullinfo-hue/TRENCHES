'use client';

import React from 'react';
import { Compass, KeyRound, Layers, ShieldCheck } from 'lucide-react';

const VALUE_PILLARS = [
  {
    title: 'CURATED RESEARCH PIPELINE',
    eyebrow: 'NOT A SIGNAL FIREHOSE',
    icon: Layers,
    summary:
      'Setups are submitted, reviewed, and structured through an editorial incubator pipeline rather than scraped automatically.',
  },
  {
    title: 'DEFINED RISK FRAMING',
    eyebrow: 'STRUCTURED CALLS',
    icon: Compass,
    summary:
      'Every published research record states an entry valuation baseline, risk rating (1–5), invalidation stop-loss, and target milestones.',
  },
  {
    title: 'PUBLIC OUTCOME ACCOUNTABILITY',
    eyebrow: 'OPEN VERIFICATION',
    icon: ShieldCheck,
    summary:
      'Completed calls are documented on the public ledger with contract provenance, wins and losses alike — never hidden behind curated cherry-picks.',
  },
  {
    title: 'GENESIS ($H42) ACCESS KEY',
    eyebrow: 'NON-CUSTODIAL ACCESS',
    icon: KeyRound,
    summary:
      'Community updates and the public ledger are free. Holding or staking GENESIS ($H42) unlocks gated research workspaces without platform custody.',
  },
] as const;

/**
 * Section 2: Concise platform positioning and value proposition directly below the Hero.
 * Establishes what TRENCHLABS is (a curated research incubator) and what it is not.
 */
export const ValuePropositionSection: React.FC = () => {
  return (
    <section
      id="value-proposition"
      data-testid="value-proposition-section"
      className="border-b border-default bg-canvas py-12 sm:py-16 scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-default">
          <div className="space-y-1.5 max-w-2xl">
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              PLATFORM POSITIONING
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary">
              CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES
            </h2>
          </div>
          <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed max-w-md">
            Built for independent evaluation — not a trading terminal, generic signal-selling channel,
            token-discovery feed, or guaranteed-profit service.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {VALUE_PILLARS.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="p-5 sm:p-6 rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 flex flex-col justify-between gap-4 min-w-0"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-400">
                      {pillar.eyebrow}
                    </span>
                    <div className="w-8 h-8 rounded-input bg-graphite-850 border border-default flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-mint-400" aria-hidden="true" />
                    </div>
                  </div>
                  <h3 className="font-sans text-base font-extrabold uppercase tracking-tight text-text-primary break-words">
                    {pillar.title}
                  </h3>
                  <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
                    {pillar.summary}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
