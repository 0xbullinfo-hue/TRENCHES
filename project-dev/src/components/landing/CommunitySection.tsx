'use client';

import React from 'react';
import { SOCIAL_LINKS } from '@/lib/config';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { ExpeditionBanner } from '@/components/brand/ExpeditionBanner';
import { GregCharacterArtwork } from '@/components/brand/GregCharacterArtwork';
import { ArrowUpRight, Send } from 'lucide-react';

function XIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export const CommunitySection: React.FC = () => {
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  return (
    <>
      <ExpeditionBanner />

      <section id="community-section" className="border-b border-default bg-canvas py-16 sm:py-20">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-card bg-surface border border-default p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8">
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
              <GregCharacterArtwork
                variant="portrait"
                sizes="112px"
                className="w-24 h-24 sm:w-28 sm:h-28 shrink-0 border-[#5A6340]/80"
              />
              <div className="space-y-2.5 max-w-2xl">
                <span className="font-mono text-xs font-bold uppercase tracking-widest text-[#B8923A]">
                  JOIN THE HERD
                </span>
                <h2 className="font-sans text-3xl sm:text-4xl lg:text-5xl font-black uppercase tracking-tight text-text-primary">
                  BUILD WITH THE LAB.
                </h2>
                <p className="font-sans text-sm sm:text-base text-text-secondary leading-relaxed">
                  Join Greg and the expedition community on Telegram and X to follow field logs, experiment unsealings, and public research updates.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 shrink-0">
              <a
                href={communityUrl}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  trackPublicEvent('community_click', { placement: 'community_section' })
                }
                className="w-full sm:w-auto h-12 min-h-[44px] px-8 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 text-mint-400 border border-accent hover:border-mint-500 font-sans font-medium text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
              >
                <Send className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>JOIN TELEGRAM</span>
                <ArrowUpRight className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
              </a>

              <a
                href={SOCIAL_LINKS.x}
                target="_blank"
                rel="noreferrer"
                className="w-full sm:w-auto h-12 min-h-[44px] px-8 rounded-input bg-transparent hover:bg-elevated border border-default hover:border-strong text-text-primary font-sans font-bold text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
              >
                <XIcon className="w-4 h-4 text-mint-400 shrink-0" />
                <span>FOLLOW ON X</span>
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
};

