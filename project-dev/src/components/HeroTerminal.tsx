'use client';

import React, { useContext } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BUY_LINKS, BUY_LOCK, SOCIAL_LINKS, WALLET_LOCK } from '@/lib/config';
import { GenesisContext } from '@/context/GenesisContext';
import { LaunchLockedButton } from '@/components/LaunchLockedButton';
import { TrenchScannerCard } from '@/components/scanner/TrenchScannerCard';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { ArrowRight, ArrowUpRight, Send, Wallet } from 'lucide-react';

export interface HeroPrimaryAction {
  label: string;
  helperText: string;
  href: string;
  triggerWalletConnect?: boolean;
}

/**
 * Resolves the single primary landing CTA from the visitor's actual state:
 * - Admin -> Open dashboard
 * - Verified PRO -> Open MAX Alpha
 * - Verified Member -> Open Alpha Feed
 * - Wallet connected awaiting signature / wallet connect enabled -> Connect wallet / Open dashboard
 * - Unconnected visitor -> Check access requirements
 */
export function resolveHeroPrimaryAction(params?: {
  connected?: boolean;
  cryptoVerified?: boolean;
  tier?: string | null;
  isAdmin?: boolean;
  walletConnectEnabled?: boolean;
}): HeroPrimaryAction {
  if (params?.cryptoVerified && params?.isAdmin) {
    return {
      label: 'Open dashboard',
      helperText: 'Admin session active — open the workspace, review queue, and ledger tools.',
      href: '/dashboard',
    };
  }
  if (params?.cryptoVerified && params?.tier === 'pro') {
    return {
      label: 'Open MAX Alpha',
      helperText: 'PRO access verified — open full Alpha Calls and MAX Alpha research.',
      href: '/dashboard?tab=MAX_ALPHA',
    };
  }
  if (params?.cryptoVerified && params?.tier === 'member') {
    return {
      label: 'Open Alpha Feed',
      helperText: 'Member access verified — open your 40% cohort Alpha Calls workspace.',
      href: '/dashboard?tab=ALPHA',
    };
  }
  if (params?.connected) {
    return {
      label: 'Connect wallet',
      helperText: 'Wallet connected — open Overview to complete free signature verification.',
      href: '/dashboard',
    };
  }
  if (params?.walletConnectEnabled) {
    return {
      label: 'Connect wallet',
      helperText: 'Connect your Solana wallet to check Member ($25 $H42) or PRO eligibility.',
      href: '/dashboard',
      triggerWalletConnect: true,
    };
  }
  return {
    label: 'Check access requirements',
    helperText: '',
    href: '#choose-your-access',
  };
}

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

export const HeroTerminal: React.FC = () => {
  const communityUrl = process.env.NEXT_PUBLIC_COMMUNITY_TG_URL?.trim() || SOCIAL_LINKS.telegram;
  const genesis = useContext(GenesisContext);
  const primaryAction = resolveHeroPrimaryAction({
    connected: genesis?.connected,
    cryptoVerified: genesis?.authSession?.cryptoVerified,
    tier: genesis?.authSession?.tier,
    isAdmin: genesis?.authSession?.isAdmin ?? genesis?.isAdmin,
    walletConnectEnabled: !WALLET_LOCK && Boolean(genesis?.connectWallet),
  });

  return (
    <section
      id="hero-section"
      className="relative border-b border-default bg-graphite-950 overflow-hidden scroll-mt-20 sm:scroll-mt-24"
    >
      <div className="relative z-10 max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 pb-14">
        {/* Research Platform Status Strip */}
        <div className="mb-6 flex flex-wrap items-center gap-1.5 sm:gap-3">
          <div className="inline-flex items-center gap-1.5 px-2 xs:px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.01em] xs:tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" aria-hidden="true" />
            <span className="text-text-secondary">TOKEN:</span>
            <span className="text-text-primary">$H42</span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2 xs:px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.01em] xs:tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" aria-hidden="true" />
            <span className="text-text-secondary">SCANNER:</span>
            <span className="text-text-primary">FREE PUBLIC ACCESS</span>
          </div>

          <div className="inline-flex items-center gap-1.5 px-2 xs:px-2.5 py-1 rounded-badge bg-surface border border-default font-mono text-[10px] font-semibold uppercase tracking-[0.01em] xs:tracking-[0.05em]">
            <span className="w-1.5 h-1.5 rounded-full bg-status-success" aria-hidden="true" />
            <span className="text-text-secondary">PLATFORM:</span>
            <span className="text-mint-400">RESEARCH INCUBATOR</span>
          </div>
        </div>

        {/* Main Aligned 12-Column Hero Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 lg:items-center">
          {/* Left Column (6 cols): Headline + Subtext + State-Based Primary CTA */}
          <div className="lg:col-span-6 flex flex-col justify-between space-y-5 sm:space-y-6 min-w-0">
            <h1 className="font-sans font-bold tracking-tight text-text-primary text-3xl xs:text-4xl sm:text-6xl md:text-7xl lg:text-[54px] xl:text-[68px] 2xl:text-[82px] leading-[0.96] tracking-[0.015em] break-words">
              A research platform for{' '}
              <span className="text-mint-400 whitespace-nowrap">on-chain</span> communities
            </h1>

            <p className="font-sans text-sm sm:text-lg lg:text-xl font-medium text-text-secondary leading-relaxed">
              Building the strongest community in the Trenches. TrenchLabs HQ is the lab — the platform. The GENESIS (<span className="text-mint-400 font-bold">$H42</span>) is your access key. TrenchLabs is a research and analytical Lab. Holding GENESIS ($H42) unlocks membership tiers and tools.
            </p>

            {/* Primary Conversion Unit (single bg-mint-400 action determined by visitor state) */}
            <div className="w-full space-y-3 pt-2">
              <div>
                {primaryAction.triggerWalletConnect && genesis?.connectWallet ? (
                  <button
                    type="button"
                    data-testid="hero-primary-cta"
                    onClick={() => {
                      trackPublicEvent('hero_cta_click', { placement: 'hero' });
                      genesis.connectWallet();
                    }}
                    className="w-full h-12 px-6 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-semibold text-sm sm:text-base tracking-wide uppercase flex items-center justify-center gap-2.5 transition-colors cursor-pointer tl-focus-ring"
                  >
                    <Wallet className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{primaryAction.label}</span>
                    <ArrowRight className="w-5 h-5 stroke-[2.5] shrink-0" aria-hidden="true" />
                  </button>
                ) : (
                  <Link
                    href={primaryAction.href}
                    prefetch={primaryAction.href.startsWith('/dashboard') ? false : undefined}
                    data-testid="hero-primary-cta"
                    onClick={() => trackPublicEvent('hero_cta_click', { placement: 'hero' })}
                    className="w-full h-12 px-6 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-semibold text-sm sm:text-base tracking-wide uppercase flex items-center justify-center gap-2.5 transition-colors cursor-pointer tl-focus-ring"
                  >
                    <span>{primaryAction.label}</span>
                    <ArrowRight className="w-5 h-5 stroke-[2.5] shrink-0" aria-hidden="true" />
                  </Link>
                )}
                {primaryAction.helperText ? (
                  <p className="font-sans text-xs text-text-secondary text-center pt-2">
                    {primaryAction.helperText}
                  </p>
                ) : null}
              </div>

              {/* Secondary Actions: Telegram + Follow on X + View $H42 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <a
                  href={communityUrl}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => trackPublicEvent('community_click', { placement: 'hero' })}
                  className="h-12 min-h-[44px] px-3 sm:px-4 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans font-medium text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                >
                  <Send className="w-4 h-4 fill-current shrink-0" aria-hidden="true" />
                  <span>TELEGRAM</span>
                  <ArrowUpRight className="w-4 h-4 stroke-[2] shrink-0" aria-hidden="true" />
                </a>

                <a
                  href={SOCIAL_LINKS.x}
                  target="_blank"
                  rel="noreferrer"
                  className="h-12 min-h-[44px] px-3 sm:px-4 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-default hover:border-strong text-text-primary font-sans font-medium text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                >
                  <XIcon className="w-4 h-4 text-mint-400 shrink-0" />
                  <span>FOLLOW ON X</span>
                </a>

                {BUY_LOCK ? (
                  <LaunchLockedButton className="h-12 min-h-[44px] px-3 sm:px-4 rounded-input font-sans font-bold text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2">
                    <span className="text-text-secondary" aria-hidden="true">⚡</span>
                    <span>VIEW $H42</span>
                  </LaunchLockedButton>
                ) : (
                  <a
                    href={BUY_LINKS.pump}
                    target="_blank"
                    rel="noreferrer"
                    className="h-12 min-h-[44px] px-3 sm:px-4 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans font-medium text-xs sm:text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
                  >
                    <span className="text-mint-400" aria-hidden="true">⚡</span>
                    <span>VIEW $H42</span>
                    <ArrowUpRight className="w-4 h-4 text-mint-400 stroke-[2] shrink-0" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Right Column (6 cols): Mascot Illustration */}
          <div className="lg:col-span-6 flex items-center justify-center w-full min-w-0">
            <div className="relative w-full max-w-[320px] xs:max-w-[380px] sm:max-w-[460px] lg:max-w-none flex items-center justify-center">
              <Image
                src="/images/trenchlabs-hero.webp"
                alt="TrenchLabs Mascot"
                width={620}
                height={620}
                sizes="(max-width: 479px) 320px, (max-width: 639px) 380px, (max-width: 1023px) 460px, 620px"
                priority
                className="relative z-10 w-full h-auto max-h-[320px] xs:max-h-[380px] sm:max-h-[460px] lg:max-h-[560px] xl:max-h-[620px] object-contain block select-none"
              />
            </div>
          </div>
        </div>

        {/* Public CA Scanner (replaces previous 4-card feature strip) */}
        <div className="mt-12">
          <TrenchScannerCard variant="landing" />
        </div>
      </div>
    </section>
  );
};
