'use client';

import React from 'react';
import { GregCharacterArtwork } from './GregCharacterArtwork';
import { ExperimentStatus } from './ExperimentStatus';
import { getFeaturedExperiment, isPrelaunchBrandMode } from '@/lib/brand/experiments';

export interface ExperimentHeroProps {
  /** Primary + secondary CTA buttons & status content supplied by HeroTerminal */
  actionsSlot: React.ReactNode;
}

/**
 * Official TRENCHLABS Expedition Hero:
 * - Desktop: wide 3-zone composition (Greg foreground left, 50 lab vessels center, mountain herd right)
 *   paired with crisp HTML typography and controls.
 * - Mobile: dedicated close portrait crop prioritizing Greg's face, helmet, coffee cup, and EXP01 flask,
 *   with required HTML copy cleanly stacked below the artwork.
 */
export const ExperimentHero: React.FC<ExperimentHeroProps> = ({ actionsSlot }) => {
  const exp01 = getFeaturedExperiment();
  const prelaunch = isPrelaunchBrandMode();

  const heroHeadingBlock = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ExperimentStatus
          id={exp01.id}
          status={exp01.status}
          className="font-sans tracking-[0.05em] whitespace-nowrap"
        />
        <span className="inline-flex items-center px-2.5 py-1 rounded-badge bg-[#141615] border border-[#5A6340]/60 font-sans text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.05em] text-[#D8C89E] whitespace-nowrap">
          {prelaunch ? 'PRE-LAUNCH ARCHIVE' : 'LIVE ARCHIVE'}
        </span>
      </div>

      <div className="space-y-2.5">
        <p className="font-mono text-xs sm:text-sm font-bold uppercase tracking-[0.14em] text-[#B8923A]">
          TRENCHLABS HQ
        </p>
        <h1 className="font-sans font-black uppercase tracking-tight text-[#F2E5C6] text-3xl xs:text-4xl sm:text-5xl lg:text-[44px] xl:text-[52px] leading-[1.02] break-words">
          50 EXPERIMENTS. DOCUMENTED IN PUBLIC.
        </h1>
        <p className="font-mono text-xs sm:text-sm font-bold uppercase tracking-[0.12em] text-[#57C97B]">
          {exp01.headline}
        </p>
      </div>

      <p className="font-sans text-sm sm:text-base text-[#D8C89E]/85 leading-relaxed">
        An underground research laboratory and mountain expedition led by Greg. Fifty vessels sit on the bunker racks — {exp01.id} stands in laboratory green while the remaining forty-nine stay locked until verified field deployment, and closed chapters are sealed permanently into the archive.
      </p>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Desktop Hero Layout (lg+): Left expedition copy + Right 3-zone panoramic artwork */}
      <div className="hidden lg:grid lg:grid-cols-12 gap-8 xl:gap-10 lg:items-center">
        <div className="lg:col-span-5 flex flex-col justify-between space-y-6 min-w-0">
          {heroHeadingBlock}
          {actionsSlot}
        </div>

        <div className="lg:col-span-7 min-w-0">
          <div className="rounded-card bg-[#141615] border border-[#5A6340]/75 overflow-hidden">
            <GregCharacterArtwork
              variant="hero-desktop"
              framed={false}
              priority
              sizes="(min-width: 1280px) 760px, 58vw"
              className="aspect-[16/9] w-full"
            />
            <div className="px-4 py-2.5 bg-[#1C2B22]/90 border-t border-[#5A6340]/60 flex items-center justify-between gap-4 font-mono text-[10px] uppercase tracking-[0.08em] text-[#D8C89E]">
              <span>FIELD PLATE 01 // GREG, 50 LAB CONTAINERS, ALPINE HERD</span>
              <span className="text-[#57C97B] font-bold shrink-0">{exp01.headline}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile & Tablet Hero Layout (< lg): Dedicated crop first, HTML copy & controls below */}
      <div className="lg:hidden space-y-6">
        <div className="max-w-[440px] mx-auto">
          <GregCharacterArtwork
            variant="hero-mobile"
            priority
            sizes="(max-width: 479px) 92vw, 440px"
            className="aspect-[4/5] w-full border-[#5A6340]/80"
          />
        </div>

        <div className="space-y-5">
          {heroHeadingBlock}
          {actionsSlot}
        </div>
      </div>
    </div>
  );
};
