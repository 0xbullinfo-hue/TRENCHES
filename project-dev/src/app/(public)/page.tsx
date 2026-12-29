import React from 'react';
import type { Metadata } from 'next';
import { HeroTerminal } from '@/components/HeroTerminal';
import { MeetGregSection } from '@/components/landing/MeetGregSection';
import { HowToBuySection } from '@/components/landing/HowToBuySection';
import { StickerWallSection } from '@/components/landing/StickerWallSection';
import { RoadmapFaqSection } from '@/components/landing/RoadmapFaqSection';
import { ReadyToClimbCta } from '@/components/landing/ReadyToClimbCta';
import { JsonLd } from '@/components/seo/JsonLd';
import { getAllExperiments } from '@/lib/experiments/data';
import { canonicalUrl } from '@/lib/seo/config';
import { buildHomeJsonLd } from '@/lib/seo/structured-data';
import { POST_LAUNCH, tokenConfig } from '@/lib/config/token';

export const revalidate = 60;

const ACTIVE_TICKER = tokenConfig.ticker;

export const metadata: Metadata = {
  title:
    POST_LAUNCH && ACTIVE_TICKER
      ? `${ACTIVE_TICKER} | Greg the Grinding Goat — TRENCHLABS EXP01`
      : 'TRENCHLABS | Greg the Grinding Goat — EXP01–EXP50',
  description:
    POST_LAUNCH && ACTIVE_TICKER
      ? `Meet Greg the Grinding Goat, join the Herd community, and explore ${ACTIVE_TICKER} alongside the EXP01–EXP50 TRENCHLABS public experiment series.`
      : 'TRENCHLABS is built around Greg the Grinding Goat, the Herd, The Rock, and a series of 50 public experiments (EXP01–EXP50). Fifty experiments. One direction: up the rock.',
  alternates: {
    canonical: canonicalUrl('/'),
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title:
      POST_LAUNCH && ACTIVE_TICKER
        ? `${ACTIVE_TICKER} | Greg the Grinding Goat — TRENCHLABS EXP01`
        : 'TRENCHLABS | Greg the Grinding Goat — EXP01–EXP50',
    description:
      'TRENCHLABS is built around Greg the Grinding Goat, the Herd, and the EXP01–EXP50 public experiment series.',
    url: canonicalUrl('/'),
    type: 'website',
    images: [
      {
        url: canonicalUrl('/images/brand/banners/hero-desktop.webp'),
        width: 1200,
        height: 900,
        alt: 'Greg the Grinding Goat climbing The Rock with Pip and the Herd',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title:
      POST_LAUNCH && ACTIVE_TICKER
        ? `${ACTIVE_TICKER} | Greg the Grinding Goat — TRENCHLABS EXP01`
        : 'TRENCHLABS | Greg the Grinding Goat — EXP01–EXP50',
    description:
      'TRENCHLABS is built around Greg the Grinding Goat, the Herd, and the EXP01–EXP50 experiment series.',
    images: [canonicalUrl('/images/brand/banners/hero-desktop.webp')],
  },
};

export default function LandingPage() {
  const roadmapExperiments = getAllExperiments().slice(0, 3);

  return (
    <div className="flex flex-col bg-[#F7F0D9] text-[#142015]">
      <JsonLd data={buildHomeJsonLd()} />

      {/* 1. Meme-First Hero (Greg Rock Climb, CA Status, Public CA Analyst) */}
      <HeroTerminal />

      {/* 2. Meet Greg (#about) & The Rock (#the-rock) */}
      <MeetGregSection />

      {/* 3. How to Buy (#buy) */}
      <HowToBuySection />

      {/* 4. Herd Sticker Wall (#stickers) */}
      <StickerWallSection />

      {/* 5. EXP Roadmap (#roadmap) & FAQ Accordion (#faq) */}
      <RoadmapFaqSection roadmapExperiments={roadmapExperiments} />

      {/* 6. Final CTA Band */}
      <ReadyToClimbCta />
    </div>
  );
}
