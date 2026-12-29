'use client';

import React from 'react';
import { GregCharacterArtwork } from './GregCharacterArtwork';
import { ExperimentStatus } from './ExperimentStatus';
import {
  getFeaturedExperiment,
  TOTAL_DOCUMENTED_EXPERIMENTS,
} from '@/lib/brand/experiments';
import { ArrowUpRight, FileText, Mountain } from 'lucide-react';
import Link from 'next/link';

/**
 * Reusable editorial showcase presenting Greg's two core worlds:
 * the EXP01 underground laboratory containment specimen and the mountain expedition herd.
 */
export const ExpeditionBanner: React.FC = () => {
  const exp01 = getFeaturedExperiment();

  return (
    <section
      aria-label="TRENCHLABS Laboratory and Expedition Overview"
      className="border-b border-default bg-[#0E1210] py-14 sm:py-16"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Title Strip */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#5A6340]/40">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#B8923A]">
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>FIELD ARCHIVE // {TOTAL_DOCUMENTED_EXPERIMENTS} EXPERIMENT SLOTS</span>
            </div>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-[#F2E5C6]">
              THE BUNKER &amp; THE EXPEDITION
            </h2>
            <p className="font-sans text-sm sm:text-base text-[#D8C89E]/85 max-w-2xl leading-relaxed">
              Every experiment begins locked inside the underground bunker under Greg&apos;s watch. Live chapters run openly, and closed experiments are sealed permanently into the public record.
            </p>
          </div>

          <ExperimentStatus id={exp01.id} status={exp01.status} />
        </div>

        {/* Two-Panel Editorial World Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left Panel: The Laboratory & EXP01 */}
          <article className="lg:col-span-6 rounded-card bg-[#141615] border border-[#5A6340]/60 overflow-hidden flex flex-col">
            <GregCharacterArtwork
              variant="exp01-sealed"
              framed={false}
              sizes="(max-width: 1023px) 100vw, 50vw"
              className="aspect-[16/9] border-b border-[#5A6340]/50"
            />
            <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#57C97B]">
                    A. THE LABORATORY
                  </span>
                  <ExperimentStatus id={exp01.id} status={exp01.status} compact />
                </div>
                <h3 className="font-sans text-lg sm:text-xl font-extrabold uppercase tracking-tight text-[#F2E5C6]">
                  {exp01.headline} — EXPERIMENT 01
                </h3>
                <p className="font-sans text-xs sm:text-sm text-[#D8C89E]/80 leading-relaxed">
                  {exp01.summary}
                </p>
              </div>

              <div className="pt-3 border-t border-[#5A6340]/35 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#D8C89E]/75">
                <span>EXP02–EXP50: LOCKED IN BUNKER</span>
                <Link
                  href="/scanner"
                  className="text-mint-400 hover:text-mint-300 font-semibold inline-flex items-center gap-1 rounded tl-focus-ring"
                >
                  <span>OPEN LAB SCANNER</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </article>

          {/* Right Panel: The Mountain Expedition & Herd */}
          <article className="lg:col-span-6 rounded-card bg-[#141615] border border-[#5A6340]/60 overflow-hidden flex flex-col">
            <GregCharacterArtwork
              variant="expedition-summit"
              framed={false}
              sizes="(max-width: 1023px) 100vw, 50vw"
              className="aspect-[16/9] border-b border-[#5A6340]/50"
            />
            <div className="p-6 flex-1 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#B8923A] inline-flex items-center gap-1.5">
                    <Mountain className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>B. THE EXPEDITION</span>
                  </span>
                  <ExperimentStatus id="HERD" status="LIVE" compact />
                </div>
                <h3 className="font-sans text-lg sm:text-xl font-extrabold uppercase tracking-tight text-[#F2E5C6]">
                  LED BY GREG. CLIMBED AS A HERD.
                </h3>
                <p className="font-sans text-xs sm:text-sm text-[#D8C89E]/80 leading-relaxed">
                  No hype, no shortcuts up the ridge. Greg leads the expedition column through volatile terrain with coffee in hand, recording every open chapter and sealed outcome permanently.
                </p>
              </div>

              <div className="pt-3 border-t border-[#5A6340]/35 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#D8C89E]/75">
                <span>EXPERIMENTS ARCHIVE: LIVE &amp; SEALED</span>
                <Link
                  href="/experiments"
                  className="text-mint-400 hover:text-mint-300 font-semibold inline-flex items-center gap-1 rounded tl-focus-ring"
                >
                  <span>INSPECT EXPERIMENTS</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
};
