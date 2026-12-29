import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, Lock } from 'lucide-react';
import {
  PageHeader,
  StatusBadge,
  SurfaceCard,
  type StatusBadgeTone,
} from '@/components/ui';
import type { ResolvedExperiment } from '@/lib/experiments/resolve';

export interface ExperimentsDirectoryClientProps {
  experiments: ResolvedExperiment[];
  progress: {
    total: number;
    live: number;
    inProgress: number;
    sealed: number;
    locked: number;
    activeCount: number;
    progressPct: number;
  };
}

function getOpenedBadge(exp: ResolvedExperiment): { label: string; tone: StatusBadgeTone } {
  if (exp.status === 'LIVE') return { label: 'LIVE', tone: 'live' };
  if (exp.status === 'IN_PROGRESS') return { label: 'PREPARING', tone: 'in_progress' };
  return { label: 'SEALED', tone: 'sealed' };
}

function formatTicker(ticker: string): string {
  const trimmed = ticker.trim();
  return trimmed.startsWith('$') ? trimmed : `$${trimmed}`;
}

export const ExperimentsDirectoryClient: React.FC<ExperimentsDirectoryClientProps> = ({
  experiments,
  progress,
}) => {
  const liveExperiments = experiments.filter(
    (exp) => exp.status === 'LIVE' || exp.status === 'IN_PROGRESS'
  );
  const sealedExperiments = experiments.filter((exp) => exp.status === 'SEALED');
  const lockedSlots = experiments.filter((exp) => exp.status === 'LOCKED');

  const renderCard = (exp: ResolvedExperiment, ctaDefault: string) => {
    const badge = getOpenedBadge(exp);
    const hasEpisode = Boolean(exp.episode);
    const coverSrc = exp.episode?.episode.cover.imageSrc ?? exp.artworkSrc ?? null;
    const coverAlt = exp.episode?.episode.cover.alt ?? exp.artworkAlt ?? exp.title;
    const characterName = exp.episode?.episode.character.name ?? null;
    const resolvedRecord = exp.record.kind === 'RESOLVED' ? exp.record : null;
    const ctaLabel = hasEpisode && exp.status !== 'SEALED' ? 'Read story' : ctaDefault;

    return (
      <article
        key={exp.id}
        data-testid={`experiment-card-${exp.slug}`}
        className="rounded-[16px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker overflow-hidden flex flex-col justify-between"
      >
        <div>
          {coverSrc ? (
            <div className="aspect-[16/10] w-full bg-[#EEE8D4] overflow-hidden border-b border-[#263B2A]/20">
              <Image
                src={coverSrc}
                alt={coverAlt}
                width={800}
                height={500}
                className="w-full h-full object-cover block"
              />
            </div>
          ) : (
            <div className="aspect-[16/10] w-full bg-[#EEE8D4] border-b border-[#263B2A]/20 flex flex-col items-center justify-center gap-1.5 text-[#667365]">
              <Lock className="w-6 h-6" aria-hidden="true" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-[0.08em]">
                {exp.code}
              </span>
            </div>
          )}

          <div className="p-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold uppercase tracking-[0.08em] text-[#142015]">
                {exp.code}
              </span>
              <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            </div>

            <h3 className="heading-section text-xl text-[#142015] break-words">
              {exp.title}
            </h3>

            {characterName ? (
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.05em] text-[#E67E22]">
                Character: {characterName}
              </p>
            ) : null}

            {resolvedRecord ? (
              <dl className="pt-1 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-mono text-[#667365] uppercase">Token</dt>
                  <dd className="font-sans font-semibold text-[#142015] truncate">
                    {resolvedRecord.data.name}{' '}
                    <span className="font-mono font-bold">
                      {formatTicker(resolvedRecord.data.ticker)}
                    </span>
                  </dd>
                </div>
                {resolvedRecord.data.entryMarketCap ? (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="font-mono text-[#667365] uppercase">Entry</dt>
                    <dd className="font-mono font-bold text-[#142015] tabular-nums">
                      {resolvedRecord.data.entryMarketCap}
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between gap-2">
                  <dt className="font-mono text-[#667365] uppercase">Outcome</dt>
                  <dd className="font-sans font-semibold text-[#142015]">
                    {resolvedRecord.outcome.label}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="font-sans text-sm text-[#465547] leading-relaxed">
                {exp.summary}
              </p>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-[#263B2A]/15 flex items-center justify-between gap-3 bg-[#FFFDF2]">
          <span className="font-mono text-[11px] text-[#667365]">
            Slot #{String(exp.number).padStart(2, '0')}
          </span>
          <Link
            href={`/experiments/${exp.slug}`}
            className="inline-flex items-center gap-1.5 font-sans text-xs font-bold uppercase tracking-wide text-[#142015] hover:text-[#E67E22] transition-colors rounded tl-focus-ring"
          >
            <span>{ctaLabel}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </article>
    );
  };

  return (
    <div className="py-10 sm:py-14 bg-[#F7F0D9] text-[#142015] min-h-[75vh]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <PageHeader
          title="TRENCHLABS EXPERIMENTS"
          description="Fifty experiments. One direction: up the rock. Live ones are climbing, sealed ones stay on the wall forever — wins and faceplants."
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

        {/* Expedition Progress Bar */}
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
              style={{
                width: `${Math.max(progress.progressPct, progress.activeCount > 0 ? 4 : 0)}%`,
              }}
            />
          </div>
        </SurfaceCard>

        {/* Live Experiments */}
        <section aria-labelledby="live-experiments-heading" className="space-y-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2
              id="live-experiments-heading"
              className="heading-display text-3xl sm:text-4xl text-[#142015]"
            >
              Live experiments
            </h2>
            <span className="font-mono text-xs font-bold uppercase text-[#667365] tabular-nums">
              {liveExperiments.length} active
            </span>
          </div>

          {liveExperiments.length === 0 ? (
            <SurfaceCard padding="lg" className="text-center space-y-2">
              <p className="heading-section text-lg text-[#142015]">
                No experiments climbing right now
              </p>
              <p className="font-sans text-sm text-[#667365] max-w-lg mx-auto">
                Greg checks the rock before every move. New live chapters appear here as soon as they open.
              </p>
            </SurfaceCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {liveExperiments.map((exp) => renderCard(exp, 'View experiment'))}
            </div>
          )}
        </section>

        {/* Sealed Experiments */}
        <section aria-labelledby="sealed-experiments-heading" className="space-y-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2
              id="sealed-experiments-heading"
              className="heading-display text-3xl sm:text-4xl text-[#142015]"
            >
              Sealed experiments
            </h2>
            <span className="font-mono text-xs font-bold uppercase text-[#667365] tabular-nums">
              {sealedExperiments.length} archived
            </span>
          </div>

          {sealedExperiments.length === 0 ? (
            <SurfaceCard padding="lg" className="text-center space-y-2">
              <p className="heading-section text-lg text-[#142015]">
                Wall is waiting
              </p>
              <p className="font-sans text-sm text-[#667365] max-w-lg mx-auto">
                Nothing sealed yet. Every closed experiment — win or loss — stays here forever.
              </p>
            </SurfaceCard>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {sealedExperiments.map((exp) => renderCard(exp, 'Open archive'))}
            </div>
          )}
        </section>

        {/* Locked Slots */}
        <section aria-labelledby="locked-slots-heading" className="space-y-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2
              id="locked-slots-heading"
              className="heading-display text-2xl sm:text-3xl text-[#142015]"
            >
              Locked slots
            </h2>
            <span className="font-mono text-xs font-bold uppercase text-[#667365] tabular-nums">
              {lockedSlots.length} locked
            </span>
          </div>

          <ul
            aria-label="Locked experiment slots"
            className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 gap-2.5"
          >
            {lockedSlots.map((slot) => (
              <li key={slot.id}>
                <Link
                  href={`/experiments/${slot.slug}`}
                  data-testid={`locked-slot-${slot.slug}`}
                  className="flex flex-col items-start gap-1.5 rounded-[12px] bg-[#FFFDF2]/80 hover:bg-[#EEE8D4] border border-[#263B2A]/25 px-3 py-2.5 transition-colors tl-focus-ring"
                >
                  <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase text-[#142015]">
                    <Lock className="w-3 h-3 text-[#667365]" aria-hidden="true" />
                    <span>{slot.code}</span>
                  </span>
                  <StatusBadge tone="sealed" withDot={false} className="px-2 py-0.5 text-[9px]">
                    LOCKED
                  </StatusBadge>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
};
