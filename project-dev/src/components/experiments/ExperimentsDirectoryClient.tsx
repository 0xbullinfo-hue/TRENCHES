'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Lock } from 'lucide-react';
import {
  PageHeader,
  StatusBadge,
  SurfaceCard,
  type StatusBadgeTone,
} from '@/components/ui';
import type { ExperimentRecord, ExperimentStatus } from '@/lib/experiments/data';

export interface ExperimentsDirectoryClientProps {
  experiments: ExperimentRecord[];
  progress: {
    total: number;
    live: number;
    documented: number;
    inProgress: number;
    sealed: number;
    activeCount: number;
    progressPct: number;
  };
}

type FilterOption = 'ALL' | ExperimentStatus;

const STATUS_BADGE_MAP: Record<
  ExperimentStatus,
  { label: string; tone: StatusBadgeTone }
> = {
  LIVE: { label: 'LIVE', tone: 'live' },
  DOCUMENTED: { label: 'DOCUMENTED', tone: 'documented' },
  IN_PROGRESS: { label: 'IN PROGRESS', tone: 'in_progress' },
  SEALED: { label: 'SEALED', tone: 'sealed' },
};

export const ExperimentsDirectoryClient: React.FC<ExperimentsDirectoryClientProps> = ({
  experiments,
  progress,
}) => {
  const [filter, setFilter] = useState<FilterOption>('ALL');

  const filterButtons: Array<{ id: FilterOption; label: string; count: number }> = useMemo(
    () => [
      { id: 'ALL', label: 'All', count: progress.total },
      { id: 'LIVE', label: 'Live', count: progress.live },
      { id: 'DOCUMENTED', label: 'Documented', count: progress.documented },
      { id: 'IN_PROGRESS', label: 'In Progress', count: progress.inProgress },
      { id: 'SEALED', label: 'Sealed', count: progress.sealed },
    ],
    [progress]
  );

  const visibleExperiments = useMemo(() => {
    if (filter === 'ALL') return experiments;
    return experiments.filter((item) => item.status === filter);
  }, [experiments, filter]);

  return (
    <div className="py-10 sm:py-14 bg-[#F7F0D9] text-[#142015] min-h-[75vh]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <PageHeader
          title="TRENCHLABS EXPERIMENTS"
          description="Fifty numbered experiment slots from EXP01 through EXP50. Sealed containers open publicly only when built and verified."
          actions={
            <Link
              href="/scanner"
              className="inline-flex items-center gap-2 h-10 px-4 rounded-[10px] bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] font-sans text-xs font-bold uppercase tracking-wide transition-colors tl-focus-ring"
            >
              <span>Check a Token (CA Analyst)</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          }
        />

        {/* Single Concise Climb Progress Bar */}
        <SurfaceCard padding="sm" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs font-bold uppercase tracking-[0.06em] text-[#465547]">
            <span>Expedition Climb Progress</span>
            <span className="text-[#142015] tabular-nums">
              {progress.activeCount} of {progress.total} opened ({progress.progressPct}%)
            </span>
          </div>
          <div
            role="progressbar"
            aria-valuenow={progress.activeCount}
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-label="Experiments opened out of 50"
            className="h-3 w-full rounded-full bg-[#EEE8D4] border border-[#263B2A]/25 overflow-hidden"
          >
            <div
              className="h-full bg-[#142015] transition-all"
              style={{ width: `${Math.max(progress.progressPct, progress.activeCount > 0 ? 4 : 0)}%` }}
            />
          </div>
        </SurfaceCard>

        {/* Status Filter Bar */}
        <div
          role="tablist"
          aria-label="Filter experiments by status"
          className="flex flex-wrap items-center gap-2"
        >
          {filterButtons.map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(btn.id)}
                className={`inline-flex items-center gap-2 h-10 px-4 rounded-full border font-mono text-xs font-bold uppercase tracking-[0.05em] transition-colors tl-focus-ring ${
                  active
                    ? 'bg-[#142015] border-[#142015] text-[#FFFDF2]'
                    : 'bg-[#FFFDF2] border-[#263B2A]/30 text-[#465547] hover:bg-[#EEE8D4] hover:text-[#142015]'
                }`}
              >
                <span>{btn.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] tabular-nums ${
                    active ? 'bg-[#FFFDF2]/20 text-[#FFFDF2]' : 'bg-[#EEE8D4] text-[#465547]'
                  }`}
                >
                  {btn.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Experiment Grid */}
        {visibleExperiments.length === 0 ? (
          <SurfaceCard padding="lg" className="text-center space-y-2">
            <p className="heading-section text-xl text-[#142015]">
              No experiments in this filter yet
            </p>
            <p className="font-sans text-sm text-[#667365] max-w-lg mx-auto">
              Only verified work moves between states. Select &ldquo;All&rdquo; or &ldquo;In Progress&rdquo; to inspect EXP01.
            </p>
          </SurfaceCard>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleExperiments.map((exp) => {
              const badgeMeta = STATUS_BADGE_MAP[exp.status];
              const isSealed = exp.status === 'SEALED';
              return (
                <article
                  key={exp.id}
                  data-testid={`experiment-card-${exp.slug}`}
                  className={`rounded-[16px] border p-5 flex flex-col justify-between gap-4 transition-colors ${
                    isSealed
                      ? 'bg-[#FFFDF2]/85 border-[#263B2A]/20 hover:border-[#263B2A]/45'
                      : 'bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold uppercase tracking-[0.08em] text-[#142015]">
                        {exp.code}
                      </span>
                      <StatusBadge tone={badgeMeta.tone}>{badgeMeta.label}</StatusBadge>
                    </div>

                    <h2 className="heading-section text-xl text-[#142015] break-words">
                      {exp.title}
                    </h2>

                    <p className="font-sans text-sm text-[#465547] leading-relaxed">
                      {exp.summary}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-[#263B2A]/15 flex items-center justify-between gap-3">
                    <span className="font-mono text-[11px] text-[#667365] inline-flex items-center gap-1.5">
                      {isSealed ? <Lock className="w-3.5 h-3.5" aria-hidden="true" /> : null}
                      <span>Slot #{String(exp.number).padStart(2, '0')}</span>
                    </span>
                    <Link
                      href={`/experiments/${exp.slug}`}
                      className="inline-flex items-center gap-1.5 font-sans text-xs font-bold uppercase tracking-wide text-[#142015] hover:text-[#E67E22] transition-colors rounded tl-focus-ring"
                    >
                      <span>View {exp.code}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
