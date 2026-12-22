'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { BUY_LINKS, BUY_LOCK, GENESIS_MINT, SOCIAL_LINKS, SOLSCAN } from '@/lib/config';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { HexCubeLogo } from '@/components/HexCubeLogo';
import { ArrowUp, ArrowUpRight } from 'lucide-react';

export const Footer: React.FC = () => {
  const pathname = usePathname();
  const isHomePage = pathname === '/';
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;

  const handleBackToTop = (e: React.MouseEvent) => {
    if (isHomePage) {
      e.preventDefault();
      const el = document.getElementById('hero-section');
      if (el) {
        const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth' });
        window.history.pushState(null, '', '#hero-section');
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  return (
    <footer className="w-full bg-canvas border-t border-default font-sans text-xs text-text-secondary mt-auto">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 space-y-10">
        {/* Multi-Column Technical Structure */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10">
          {/* Brand (4 cols) */}
          <div className="lg:col-span-4 space-y-4">
            <Link
              href="/"
              aria-label="TrenchLabsHQ Home"
              className="inline-flex items-center gap-2.5 rounded-input tl-focus-ring"
            >
              <HexCubeLogo />
              <span className="font-sans font-extrabold tracking-tight text-xl text-text-primary">
                Trench<span className="text-mint-400">Labs</span>HQ
              </span>
            </Link>
            <p className="font-sans text-xs text-text-secondary leading-relaxed max-w-sm">
              The premier crypto intelligence terminal in the trenches. Multi-chain curation, disciplined take-profit milestones, and community reward campaigns.
            </p>
            <div className="flex items-center gap-2 font-mono text-[11px] text-text-tertiary">
              <span className="w-2 h-2 rounded-full bg-status-success" aria-hidden="true" />
              <span>Token: $H42 • Solana Native</span>
            </div>
          </div>

          {/* Platform (3 cols) */}
          <div className="lg:col-span-3 space-y-3">
            <div className="font-sans text-xs font-bold uppercase tracking-wider text-text-primary">
              PLATFORM
            </div>
            <ul className="space-y-2">
              <li>
                <Link href="/#hero-section" className="inline-flex items-center py-0.5 hover:text-mint-400 transition-colors rounded tl-focus-ring">
                  Home
                </Link>
              </li>
              <li>
                <Link href="/#how-it-works" className="inline-flex items-center py-0.5 hover:text-mint-400 transition-colors rounded tl-focus-ring">
                  How The Lab Works
                </Link>
              </li>
              <li>
                <Link href="/#pipeline-section" className="inline-flex items-center py-0.5 hover:text-mint-400 transition-colors rounded tl-focus-ring">
                  Incubator Pipeline
                </Link>
              </li>
              <li>
                <Link href="/#choose-your-access" className="inline-flex items-center py-0.5 hover:text-mint-400 transition-colors rounded tl-focus-ring">
                  Membership Tiers
                </Link>
              </li>
              <li>
                <Link href="/ledger" className="py-0.5 hover:text-mint-400 transition-colors inline-flex items-center gap-1 rounded tl-focus-ring">
                  <span>Performance Ledger</span>
                  <ArrowUpRight className="w-3 h-3 text-mint-400" aria-hidden="true" />
                </Link>
              </li>
              <li>
                <Link href="/scanner" className="py-0.5 hover:text-mint-400 transition-colors inline-flex items-center gap-1 rounded tl-focus-ring">
                  <span>CA Security Scanner</span>
                  <ArrowUpRight className="w-3 h-3 text-mint-400" aria-hidden="true" />
                </Link>
              </li>
            </ul>
          </div>

          {/* Community (2 cols) */}
          <div className="lg:col-span-2 space-y-3">
            <div className="font-sans text-xs font-bold uppercase tracking-wider text-text-primary">
              COMMUNITY
            </div>
            <ul className="space-y-2">
              <li>
                <a
                  href={communityUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => trackPublicEvent('community_click', { placement: 'footer' })}
                  className="py-0.5 hover:text-mint-400 transition-colors inline-flex items-center gap-1 rounded tl-focus-ring"
                >
                  <span>Telegram</span>
                  <ArrowUpRight className="w-3 h-3 text-text-tertiary" aria-hidden="true" />
                </a>
              </li>
              <li>
                <a
                  href={SOCIAL_LINKS.x}
                  target="_blank"
                  rel="noreferrer"
                  className="py-0.5 hover:text-mint-400 transition-colors inline-flex items-center gap-1 rounded tl-focus-ring"
                >
                  <span>X (Twitter)</span>
                  <ArrowUpRight className="w-3 h-3 text-text-tertiary" aria-hidden="true" />
                </a>
              </li>
            </ul>
          </div>

          {/* Resources & Contracts (3 cols) */}
          <div className="lg:col-span-3 space-y-3">
            <div className="font-sans text-xs font-bold uppercase tracking-wider text-text-primary">
              RESOURCES
            </div>
            <ul className="space-y-2">
              <li>
                {BUY_LOCK ? (
                  <span
                    className="inline-flex items-center gap-1 text-text-disabled cursor-not-allowed"
                    aria-disabled="true"
                    title="Available soon"
                  >
                    Buy on Pump.fun<span className="sr-only"> (available soon)</span>
                  </span>
                ) : (
                  <a
                    href={BUY_LINKS.pump}
                    target="_blank"
                    rel="noreferrer"
                    className="py-0.5 hover:text-mint-400 transition-colors inline-flex items-center gap-1 rounded tl-focus-ring"
                  >
                    <span>Buy on Pump.fun</span>
                    <ArrowUpRight className="w-3 h-3 text-mint-400" aria-hidden="true" />
                  </a>
                )}
              </li>
              <li>
                <a
                  href={SOLSCAN.token(GENESIS_MINT)}
                  target="_blank"
                  rel="noreferrer"
                  className="py-0.5 hover:text-mint-400 transition-colors inline-flex items-center gap-1 rounded tl-focus-ring"
                >
                  <span>Solscan SPL Explorer</span>
                  <ArrowUpRight className="w-3 h-3 text-text-tertiary" aria-hidden="true" />
                </a>
              </li>
              <li>
                <Link href="/dashboard" prefetch={false} className="inline-flex items-center py-0.5 hover:text-mint-400 transition-colors rounded tl-focus-ring">
                  Terminal Login
                </Link>
              </li>
            </ul>
          </div>
        </div>

        {/* Legal & Risk Disclosures (Section 3.10) */}
        <div className="pt-8 border-t border-default space-y-3">
          <div className="font-sans text-[11px] font-bold uppercase tracking-wider text-text-tertiary">
            LEGAL &amp; RISK DISCLOSURE
          </div>
          <p className="font-sans text-[11px] text-text-secondary leading-relaxed">
            TrenchLabsHQ is an experimental crypto research and intelligence incubator. All information, trade signals, risk parameters, and take-profit milestones provided on this platform or associated community channels are strictly for educational and informational purposes. TrenchLabs does not execute trades, manage funds, or provide personalized financial or investment advice. Trading digital assets involves severe risk of loss. Always conduct independent research (DYOR) and never trade capital you cannot afford to lose.
          </p>
        </div>

        {/* Bottom Copyright & Back to Top Row */}
        <div className="pt-6 border-t border-default flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" aria-hidden="true" />
            <span className="text-text-primary font-medium">
              TrenchLabsHQ © 2026 — Built in the Trenches. All rights reserved.
            </span>
          </div>

          <Link
            href={isHomePage ? '#hero-section' : '/#hero-section'}
            onClick={handleBackToTop}
            className="inline-flex items-center gap-1 py-1 text-text-secondary hover:text-mint-400 font-bold uppercase transition-colors rounded tl-focus-ring"
          >
            <span>BACK TO TOP</span>
            <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </footer>
  );
};
