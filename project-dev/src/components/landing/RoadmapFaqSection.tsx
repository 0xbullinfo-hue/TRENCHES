'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { StatusBadge } from '@/components/ui';
import { POST_LAUNCH, tokenConfig } from '@/lib/config/token';
import type { ExperimentRecord } from '@/lib/experiments/data';

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

const PRE_LAUNCH_FAQ: ReadonlyArray<FaqItem> = [
  {
    id: 'what-is-trenchlabs',
    question: 'What is TRENCHLABS?',
    answer:
      'TRENCHLABS is an internet-native meme community built around Greg the Grinding Goat, the Herd and a series of 50 public experiments (EXP01–EXP50).',
  },
  {
    id: 'why-goat-helmet',
    question: 'Why a goat in a helmet?',
    answer:
      'Mountain goats keep climbing steep rocks long after hype chasers slip. Greg wears an olive helmet, carries coffee, and checks the terrain before taking every step.',
  },
  {
    id: 'who-is-pip',
    question: 'Who is Pip and the Herd?',
    answer:
      'Pip is the blue-capped kid goat climbing alongside Greg. The Herd is the community moving steadily up The Rock together.',
  },
  {
    id: 'verify-official',
    question: 'Where do official announcements appear?',
    answer:
      'Every official update is published on trenchlabshq.xyz and via our verified social channels linked in the footer. Never trust unsolicited DMs.',
  },
  {
    id: 'how-scanner-works',
    question: 'How does the CA Analyst work?',
    answer:
      'Paste any Solana, Ethereum, BNB Chain, or Base token contract address or DexScreener URL into CA Analyst on the homepage or /scanner for free read-only liquidity, holder, and contract risk checks.',
  },
  {
    id: 'what-is-exp-series',
    question: 'What is EXP01–EXP50?',
    answer:
      'TRENCHLABS tracks fifty numbered experiment slots in public at /experiments: LIVE chapters are climbing now, SEALED experiments stay permanently in the archive once closed, and LOCKED slots remain unopened until verified public deployment.',
  },
  {
    id: 'where-community',
    question: 'Where can I join the Herd?',
    answer:
      'Follow @TrenchLabsHQ on X and join t.me/TrenchLabsHQ using the official links in the header and footer.',
  },
];

const POST_LAUNCH_FAQ: ReadonlyArray<FaqItem> = [
  {
    id: 'what-is-exp01-token',
    question: tokenConfig.ticker ? `What is ${tokenConfig.ticker}?` : 'What is the EXP01 token?',
    answer: tokenConfig.ticker
      ? `${tokenConfig.ticker} is TRENCHLABS Experiment 01 on Solana — led by Greg and backed by verifiable public tools.`
      : 'Token details will be announced after contract deployment.',
  },
  ...PRE_LAUNCH_FAQ.slice(1),
];

const FAQ_ITEMS = POST_LAUNCH ? POST_LAUNCH_FAQ : PRE_LAUNCH_FAQ;

export interface RoadmapFaqSectionProps {
  roadmapExperiments: ExperimentRecord[];
}

export const RoadmapFaqSection: React.FC<RoadmapFaqSectionProps> = ({
  roadmapExperiments,
}) => {
  const [openFaqId, setOpenFaqId] = useState<string>(FAQ_ITEMS[0].id);
  const [exp01, exp02, exp03] = roadmapExperiments;

  return (
    <section
      id="roadmap"
      aria-labelledby="roadmap-heading"
      className="py-16 sm:py-20 bg-[#EEE8D4]/55 text-[#142015] border-b border-[#263B2A]/20 scroll-mt-20"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <h2 id="roadmap-heading" className="heading-display text-4xl sm:text-5xl text-[#142015]">
              EXP <span className="text-[#E67E22]">ROADMAP</span>
            </h2>
            <p className="font-sans text-sm sm:text-base text-[#465547]">
              Fifty experiments. One direction: up the rock.
            </p>
          </div>

          <Link
            href="/experiments"
            className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-[10px] bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] font-sans text-xs font-bold uppercase tracking-wide transition-colors tl-focus-ring shrink-0"
          >
            <span>Explore All 50 Experiments</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {/* EXP01 / EXP02 / EXP03 Roadmap Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
          {exp01 ? (
            <article className="rounded-[16px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker p-6 flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#142015]">{exp01.code}</span>
                  <StatusBadge tone={exp01.status === 'LIVE' ? 'live' : 'in_progress'}>
                    {exp01.status === 'LIVE' ? 'LIVE NOW' : 'PREPARING'}
                  </StatusBadge>
                </div>
                <h3 className="heading-section text-2xl text-[#142015]">{exp01.title}</h3>
                <p className="font-sans text-sm text-[#465547] leading-relaxed">
                  {exp01.summary}
                </p>
              </div>
              <Link
                href={`/experiments/${exp01.slug}`}
                className="inline-flex items-center justify-center gap-2 h-11 px-4 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border border-[#263B2A]/35 font-sans text-xs font-bold uppercase tracking-wide transition-colors tl-focus-ring"
              >
                <span>Inspect {exp01.code}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </article>
          ) : null}

          {[exp02, exp03].filter(Boolean).map((item) => (
            <article
              key={item.id}
              className="rounded-[16px] bg-[#FFFDF2]/90 border border-[#263B2A]/30 p-6 flex flex-col justify-between gap-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-[#667365]">{item.code}</span>
                  <StatusBadge tone="sealed">LOCKED</StatusBadge>
                </div>
                <h3 className="heading-section text-2xl text-[#142015]">{item.title}</h3>
                <p className="font-sans text-sm text-[#465547] leading-relaxed">
                  {item.summary}
                </p>
              </div>
              <Link
                href={`/experiments/${item.slug}`}
                className="inline-flex items-center justify-between h-11 px-4 rounded-[10px] bg-[#EEE8D4] hover:bg-[#E4DDC7] text-[#142015] border border-[#263B2A]/25 font-mono text-xs font-bold uppercase tracking-wide transition-colors tl-focus-ring"
              >
                <span>View {item.code}</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>

        {/* Accessible FAQ Accordion */}
        <div
          id="faq"
          className="scroll-mt-24 pt-6 border-t border-[#263B2A]/20 space-y-6"
        >
          <h2 className="heading-display text-3xl sm:text-4xl text-[#142015]">
            FREQUENTLY ASKED <span className="text-[#E67E22]">QUESTIONS</span>
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            {FAQ_ITEMS.map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div
                  key={item.id}
                  className="rounded-[14px] bg-[#FFFDF2] border border-[#263B2A]/30 overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${item.id}`}
                    onClick={() => setOpenFaqId(isOpen ? '' : item.id)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left font-sans text-sm sm:text-base font-bold text-[#142015] hover:bg-[#EEE8D4]/55 transition-colors tl-focus-ring"
                  >
                    <span>{item.question}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[#142015] transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen ? (
                    <div
                      id={`faq-panel-${item.id}`}
                      className="px-5 pb-4 pt-1 border-t border-[#263B2A]/10 font-sans text-xs sm:text-sm text-[#465547] leading-relaxed"
                    >
                      {item.answer}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
