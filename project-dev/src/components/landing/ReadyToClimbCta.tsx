'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, ExternalLink, Send } from 'lucide-react';
import { SOCIAL_LINKS } from '@/lib/config';
import { getTokenLaunchState, POST_LAUNCH, tokenConfig } from '@/lib/config/token';

export const ReadyToClimbCta: React.FC = () => {
  const tokenState = getTokenLaunchState();
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  return (
    <section
      aria-labelledby="ready-to-climb-heading"
      className="py-14 sm:py-16 bg-[#142015] text-[#F7F0D9]"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-5">
        <h2
          id="ready-to-climb-heading"
          className="heading-display text-4xl sm:text-6xl text-[#F7F0D9]"
        >
          READY TO <span className="text-[#E67E22]">CLIMB?</span>
        </h2>
        <p className="font-sans text-sm sm:text-base text-[#F7F0D9]/80 max-w-xl mx-auto">
          Greg doesn&apos;t ape. Greg checks the rock. Then climbs. Follow the climb. Join the Herd.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <a
            href={communityUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 h-11 px-6 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] font-sans text-xs sm:text-sm font-bold uppercase tracking-wide transition-colors tl-focus-ring"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>Join the Herd</span>
          </a>

          {POST_LAUNCH && tokenState.isBuyLive && tokenState.pumpFunUrl ? (
            <a
              href={tokenState.pumpFunUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 h-11 px-6 rounded-[10px] bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] border-2 border-[#263B2A] font-sans text-xs sm:text-sm font-bold uppercase tracking-wide transition-colors tl-focus-ring"
            >
              <span>Buy {tokenConfig.ticker}</span>
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
            </a>
          ) : null}

          <Link
            href="/experiments"
            className="inline-flex items-center gap-2 h-11 px-6 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] text-[#142015] font-sans text-xs sm:text-sm font-bold uppercase tracking-wide transition-colors tl-focus-ring"
          >
            <span>Explore Experiments</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
};
