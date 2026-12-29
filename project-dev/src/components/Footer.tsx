'use client';

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { SOCIAL_LINKS } from '@/lib/config';
import { getTokenLaunchState, POST_LAUNCH, tokenConfig } from '@/lib/config/token';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { ArrowUp, ArrowUpRight } from 'lucide-react';

export const Footer: React.FC = () => {
  const pathname = usePathname();
  const isHomePage = pathname === '/';
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;
  const xUrl = 'https://x.com/TrenchLabsHQ';
  const tokenState = getTokenLaunchState();

  const handleBackToTop = (e: React.MouseEvent) => {
    if (isHomePage && typeof window !== 'undefined') {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <footer className="w-full bg-[#142015] text-[#F7F0D9] border-t-2 border-[#263B2A] font-sans text-xs mt-auto">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8">
          {/* Brand Column */}
          <div className="lg:col-span-5 space-y-3">
            <Link
              href="/"
              aria-label="TrenchLabsHQ Home"
              className="inline-flex items-center gap-2.5 rounded-[10px] tl-focus-ring"
            >
              <div className="w-8 h-8 rounded-full border border-[#F7F0D9]/40 overflow-hidden bg-[#FFFDF2] shrink-0">
                <Image
                  src="/images/brand/greg/greg-hero.webp"
                  alt="Greg the Goat icon"
                  width={32}
                  height={32}
                  className="w-full h-full object-cover object-top"
                />
              </div>
              <span className="heading-section text-lg font-bold tracking-wide text-[#F7F0D9]">
                TRENCHLABSHQ
              </span>
            </Link>

            <p className="font-sans text-sm text-[#F7F0D9]/85 max-w-sm">
              {POST_LAUNCH ? `${tokenConfig.ticker} · ` : ''}Greg checks the rock. Then climbs. Fifty experiments. One direction: up the rock.
            </p>
          </div>

          {/* Explore Links */}
          <div className="lg:col-span-3 space-y-2.5">
            <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#F7D7A8]">
              EXPLORE
            </div>
            <ul className="space-y-2 text-[#F7F0D9]/85">
              <li>
                <Link href="/#about" className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                  About Greg
                </Link>
              </li>
              <li>
                <Link href="/#the-rock" className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                  The Rock
                </Link>
              </li>
              <li>
                <Link href="/experiments" className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                  Experiments (EXP01–EXP50)
                </Link>
              </li>
              <li>
                <Link href="/scanner" className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                  CA Analyst
                </Link>
              </li>
              <li>
                <Link href="/#roadmap" className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                  Roadmap
                </Link>
              </li>
              <li>
                <Link href="/#faq" className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                  FAQ
                </Link>
              </li>
              {POST_LAUNCH && (
                <li>
                  <Link href="/dashboard" prefetch={false} className="hover:text-[#E67E22] transition-colors tl-focus-ring">
                    Member Dashboard
                  </Link>
                </li>
              )}
            </ul>
          </div>

          {/* Official Channels */}
          <div className="lg:col-span-4 space-y-2.5">
            <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#F7D7A8]">
              THE HERD
            </div>
            <ul className="space-y-2 text-[#F7F0D9]/85">
              <li>
                <a
                  href={xUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:text-[#E67E22] transition-colors tl-focus-ring"
                >
                  <span>X (Twitter)</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </li>
              <li>
                <a
                  href={communityUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => trackPublicEvent('community_click', { placement: 'footer' })}
                  className="inline-flex items-center gap-1 hover:text-[#E67E22] transition-colors tl-focus-ring"
                >
                  <span>Telegram</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </li>
              <li>
                <a
                  href="https://www.trenchlabshq.xyz"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 hover:text-[#E67E22] transition-colors tl-focus-ring"
                >
                  <span>trenchlabshq.xyz</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </li>
              {POST_LAUNCH && tokenState.isBuyLive && tokenState.pumpFunUrl ? (
                <li>
                  <a
                    href={tokenState.pumpFunUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#E67E22] hover:underline font-semibold tl-focus-ring"
                  >
                    <span>Pump.fun ({tokenConfig.ticker})</span>
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </li>
              ) : null}
            </ul>
          </div>
        </div>

        {/* Disclosure & Bottom Bar */}
        <div className="pt-6 border-t border-[#F7F0D9]/15 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="font-sans text-[11px] text-[#F7F0D9]/70 max-w-2xl leading-relaxed">
            TRENCHLABS is a community meme project built around Greg the Grinding Goat, the Herd, and the public EXP01–EXP50 series. Public CA Analyst checks are informational only — not financial advice. Always DYOR.
          </p>

          <a
            href="#hero-section"
            onClick={handleBackToTop}
            className="inline-flex items-center gap-1 font-mono text-[11px] font-bold uppercase text-[#F7F0D9] hover:text-[#E67E22] transition-colors tl-focus-ring shrink-0"
          >
            <span>Back to Top</span>
            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  );
};
