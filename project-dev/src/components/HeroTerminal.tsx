'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BUY_LINKS, BUY_LOCK, SOCIAL_LINKS, WALLET_LOCK } from '@/lib/config';
import { ArrowDown, ArrowUpRight, ShieldCheck } from 'lucide-react';

export const HeroTerminal: React.FC = () => {
  return (
    <section
      id="hero-section"
      className="relative border-b border-default bg-graphite-950 overflow-hidden scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="relative z-10 max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-10 sm:pb-12">
        {/* Status Strip */}
        <div className="mb-5 sm:mb-6 flex flex-wrap items-center gap-2 sm:gap-2.5">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
            <span className="text-text-secondary">INCUBATOR:</span>
            <span className="text-mint-400">CURATED RESEARCH</span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
            <span className="text-text-secondary">ACCESS KEY:</span>
            <span className="text-text-primary">GENESIS ($H42)</span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                WALLET_LOCK ? 'bg-status-warning' : 'bg-status-success'
              }`}
            />
            <span className="text-text-secondary">WALLET ACCESS:</span>
            <span className="text-text-primary">
              {WALLET_LOCK ? 'PRE-LAUNCH' : 'AVAILABLE'}
            </span>
          </div>
        </div>

        {/* Bold Hero Composition: Positioning Copy Left + Restored Bold Mascot Visual Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 lg:items-center">
          {/* Left Column (6 cols) */}
          <div className="lg:col-span-6 flex flex-col justify-center space-y-4 sm:space-y-5 min-w-0">
            <h1 className="font-sans font-bold text-text-primary text-[30px] xs:text-4xl sm:text-5xl lg:text-[48px] xl:text-[58px] leading-[1.03] tracking-tight break-words">
              ON-CHAIN RESEARCH.{' '}
              <span className="text-mint-400">BUILT IN THE TRENCHES.</span>
            </h1>

            <p className="font-sans text-sm sm:text-base lg:text-lg font-medium text-text-secondary leading-relaxed max-w-xl">
              TRENCHLABS discovers Alpha from the trenches, researches opportunities, curates
              findings and publishes structured Alpha calls for members to review.
            </p>

            <div className="p-3.5 rounded-input bg-surface border border-default max-w-xl space-y-1">
              <div className="font-sans text-xs sm:text-sm font-extrabold uppercase tracking-wide text-mint-400">
                GENESIS (<span className="text-text-primary">$H42</span>) IS YOUR ACCESS KEY.
              </div>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                The exclusive access asset for TRENCHLABS curated Alpha calls — not a trading
                terminal, token-discovery firehose, or guaranteed-profit service.
              </p>
            </div>

            {/* Restrained Navigation Links (Single Primary bg-mint-400 CTA sits inside Unified Intro Card below) */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
              <a
                href="#unified-intro-card"
                className="w-full sm:w-auto h-11 px-5 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans font-medium text-xs sm:text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors tl-focus-ring"
              >
                <span>EXPLORE RESEARCH PREVIEW</span>
                <ArrowDown className="w-4 h-4 shrink-0" />
              </a>

              <Link
                href="/ledger"
                className="w-full sm:w-auto h-11 px-5 rounded-input bg-transparent hover:bg-elevated border border-default hover:border-strong text-text-primary font-sans font-medium text-xs sm:text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors tl-focus-ring"
              >
                <ShieldCheck className="w-4 h-4 text-mint-400 shrink-0" />
                <span>VIEW PUBLIC LEDGER</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </Link>
            </div>

            <div className="font-sans text-xs text-text-secondary leading-relaxed">
              {WALLET_LOCK
                ? 'Public ledger & community channels are active; wallet verification opens at public launch. '
                : 'Wallet verification is available in the dashboard. '}
              {BUY_LOCK ? (
                <span>$H42 swap links open at launch. </span>
              ) : (
                <a
                  href={BUY_LINKS.pump}
                  target="_blank"
                  rel="noreferrer"
                  className="text-mint-400 hover:text-mint-300 underline underline-offset-2 tl-focus-ring rounded"
                >
                  View $H42 on Pump.fun
                </a>
              )}
              <a
                href={SOCIAL_LINKS.x}
                target="_blank"
                rel="noreferrer"
                className="text-text-primary hover:text-mint-400 underline underline-offset-2 tl-focus-ring rounded"
              >
                Follow @Trenchlabshq on X
              </a>
              .
            </div>
          </div>

          {/* Right Column (6 cols): Restored Bold Hero Mascot Artwork */}
          <div className="lg:col-span-6 flex items-center justify-center w-full min-w-0">
            <div className="relative w-full max-w-[280px] xs:max-w-[340px] sm:max-w-[440px] lg:max-w-[540px] xl:max-w-[580px] flex items-center justify-center">
              <Image
                src="/images/trenchlabs-hero-removebg.png"
                alt="TrenchLabs Mascot"
                width={620}
                height={620}
                priority
                className="relative z-10 w-full h-auto max-h-[280px] xs:max-h-[340px] sm:max-h-[420px] lg:max-h-[500px] xl:max-h-[560px] object-contain block select-none"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
