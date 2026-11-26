'use client';

import React from 'react';
import { BookOpen, Compass, Eye, FileCheck2, KeyRound, Layers, ShieldAlert } from 'lucide-react';

const OPERATING_STAGES = [
  {
    step: '01',
    title: 'DISCOVERY FROM ON-CHAIN ECOSYSTEMS',
    eyebrow: 'TRENCHES DISCOVERY',
    icon: Compass,
    summary:
      'TRENCHLABS continuously tracks emerging on-chain narratives, token launches, liquidity migrations, and community ecosystem activity across supported networks.',
  },
  {
    step: '02',
    title: 'RESEARCH & INVESTIGATION',
    eyebrow: 'DEEP DUE DILIGENCE',
    icon: BookOpen,
    summary:
      'Candidate opportunities undergo contract checks, liquidity and holder concentration inspection, and catalyst verification before ever being considered for members.',
  },
  {
    step: '03',
    title: 'CURATION & EVALUATION PROCESS',
    eyebrow: 'TRENCHLABS CURATES',
    icon: Layers,
    summary:
      'TRENCHLABS evaluates and selects the highest-conviction setups internally. User submissions never bypass editorial review or drive primary published Alpha.',
  },
  {
    step: '04',
    title: 'PUBLICATION OF STRUCTURED ALPHA',
    eyebrow: 'STRUCTURED CALLS',
    icon: FileCheck2,
    summary:
      'Approved calls are published cleanly by TRENCHLABS with contract address, thesis, entry valuation baseline, risk rating, invalidation stop-loss, and milestone targets.',
  },
  {
    step: '05',
    title: 'MEMBER THESIS & EVIDENCE REVIEW',
    eyebrow: 'MEMBERS REVIEW',
    icon: Eye,
    summary:
      'GENESIS ($H42) members review the full thesis, supporting links, and provider data-freshness provenance inside the research workspace rather than blind copy-trading.',
  },
  {
    step: '06',
    title: 'GUIDED ENTRY & RISK MANAGEMENT',
    eyebrow: 'RISK-MANAGED DECISIONS',
    icon: ShieldAlert,
    summary:
      'Members use guided entry zones, invalidation levels (-25% SL framing), and documented ledger outcomes to make independent, non-custodial risk decisions.',
  },
] as const;

/**
 * Section 3: Retained and improved CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES section.
 * Clearly communicates TRENCHLABS' curation-first operating model and six-step research flow.
 */
export const ValuePropositionSection: React.FC = () => {
  return (
    <section
      id="curated-incubator"
      data-testid="value-proposition-section"
      className="border-b border-default bg-canvas py-12 sm:py-16 scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-default">
          <div className="space-y-1.5 max-w-2xl">
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              CORE IDENTITY · OPERATING MODEL
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary">
              CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES
            </h2>
            <p className="font-sans text-sm text-text-secondary leading-relaxed pt-1">
              TRENCHLABS discovers Alpha from the trenches, researches opportunities, curates
              findings and publishes structured Alpha calls for members to review. It is not a
              trading terminal, generic signal-selling feed, or guaranteed-profit service.
            </p>
          </div>

          <div className="rounded-input bg-surface border border-default p-4 max-w-md space-y-1.5 shrink-0">
            <div className="flex items-center gap-2 font-mono text-xs font-bold text-mint-400 uppercase">
              <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>GENESIS ($H42) ACCESS MODEL</span>
            </div>
            <p className="font-sans text-xs text-text-secondary leading-relaxed">
              GENESIS ($H42) is the exclusive access key for TRENCHLABS curated Alpha calls.
              Members retain full wallet custody and execute every decision independently.
            </p>
          </div>
        </div>

        {/* Operating Model Ribbon */}
        <div className="rounded-card bg-surface border border-accent px-4 py-3.5 sm:px-6">
          <div className="font-mono text-[10px] font-bold uppercase tracking-widest text-text-secondary mb-1">
            CENTRAL CURATION WORKFLOW
          </div>
          <div className="font-mono text-xs sm:text-sm font-bold text-mint-400 tracking-tight break-words">
            TRENCHLABS FINDS → RESEARCHES → CURATES → PUBLISHES → MEMBERS REVIEW → GUIDED,
            RISK-MANAGED DECISIONS
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
          {OPERATING_STAGES.map((stage) => {
            const Icon = stage.icon;
            return (
              <div
                key={stage.step}
                className="p-5 sm:p-6 rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 flex flex-col justify-between gap-4 min-w-0"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-default">
                    <div className="space-y-0.5 min-w-0">
                      <span className="font-mono text-xs font-black text-mint-400">
                        {stage.step}
                      </span>
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-tertiary">
                        {stage.eyebrow}
                      </div>
                    </div>
                    <div className="w-8 h-8 rounded-input bg-graphite-850 border border-default flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-mint-400" aria-hidden="true" />
                    </div>
                  </div>
                  <h3 className="font-sans text-sm sm:text-base font-extrabold uppercase tracking-tight text-text-primary break-words">
                    {stage.title}
                  </h3>
                  <p className="font-sans text-xs sm:text-sm text-text-secondary leading-relaxed">
                    {stage.summary}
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
