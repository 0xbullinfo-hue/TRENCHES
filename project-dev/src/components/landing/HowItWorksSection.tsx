'use client';

import React from 'react';
import { Compass, LineChart, ShieldCheck, Users } from 'lucide-react';

const STAGES = [
  {
    step: '01',
    title: 'TRENCHLABS FINDS & INVESTIGATES',
    icon: Compass,
    description:
      'TRENCHLABS monitors on-chain trenches and emerging liquidity to investigate contract fundamentals, distribution, and catalysts firsthand.',
  },
  {
    step: '02',
    title: 'CURATES & FRAMES RISK',
    icon: LineChart,
    description:
      'Findings are filtered through TRENCHLABS evaluation standards, establishing an entry valuation baseline, risk rating (1–5), and stop-loss invalidation.',
  },
  {
    step: '03',
    title: 'PUBLISHES BY ACCESS TIER',
    icon: ShieldCheck,
    description:
      'Curated Alpha calls publish to GENESIS ($H42) members with research thesis and guided entry context — never auto-traded or algorithmically scraped.',
  },
  {
    step: '04',
    title: 'LOGS VERIFIED OUTCOMES',
    icon: Users,
    description:
      'Completed calls and documented outcomes move onto the public performance ledger for independent verification alongside community engagement.',
  },
];

export const HowItWorksSection: React.FC = () => {
  return (
    <section id="how-it-works" className="border-b border-default bg-canvas py-12 sm:py-16 scroll-mt-20 sm:scroll-mt-24">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Header */}
        <div className="pb-6 border-b border-default">
          <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
            CURATED ALPHA RESEARCH PROCESS
          </span>
          <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
            HOW CURATED RESEARCH WORKS
          </h2>
          <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
            Every published Alpha call follows TRENCHLABS&apos; internal discovery, investigation,
            curation, and outcome-documentation workflow.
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

