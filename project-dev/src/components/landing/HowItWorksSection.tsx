'use client';

import React from 'react';
import { Compass, LineChart, ShieldCheck, Users } from 'lucide-react';

const STAGES = [
  {
    step: '01',
    title: 'DISCOVER & SUBMIT',
    icon: Compass,
    description:
      'Researchers and senior community contributors submit on-chain setups with supporting thesis links into the curated Review Queue.',
  },
  {
    step: '02',
    title: 'STRUCTURE & FRAME',
    icon: LineChart,
    description:
      'Setups are reviewed and standardized with entry valuation baselines, risk ratings (1–5), invalidation stop-losses, and target milestones.',
  },
  {
    step: '03',
    title: 'PUBLISH BY TIER',
    icon: ShieldCheck,
    description:
      'Approved calls dispatch to gated workspaces and Telegram channels according to $H42 membership tier without auto-execution.',
  },
  {
    step: '04',
    title: 'RECORD ON LEDGER',
    icon: Users,
    description:
      'Closed outcomes and contract proof move to the public performance ledger for transparent review alongside community Social Raids.',
  },
];

export const HowItWorksSection: React.FC = () => {
  return (
    <section id="how-it-works" className="border-b border-default bg-canvas py-12 sm:py-16 scroll-mt-20 sm:scroll-mt-24">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Header */}
        <div className="pb-6 border-b border-default">
          <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
            RESEARCH WORKFLOW
          </span>
          <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
            HOW TRENCHLABS WORKS
          </h2>
          <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
            From community discovery and editorial review to non-custodial publication and open post-close ledger tracking.
          </p>
        </div>

        {/* 4 Process Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {STAGES.map((stage) => {
            const Icon = stage.icon;
            return (
              <div
                key={stage.step}
                className="rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 p-6 flex flex-col justify-between min-h-[220px]"
              >
                <div>
                  <div className="flex items-center justify-between pb-4 mb-4 border-b border-default">
                    <span className="font-mono text-2xl font-black text-mint-400 tracking-tight">
                      {stage.step}
                    </span>
                    <div className="w-9 h-9 rounded-input bg-graphite-850 flex items-center justify-center text-text-secondary">
                      <Icon className="w-4 h-4 text-mint-400" />
                    </div>
                  </div>
                  <h3 className="font-sans text-base font-extrabold text-text-primary uppercase tracking-wider mb-2">
                    {stage.title}
                  </h3>
                  <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
                    {stage.description}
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

