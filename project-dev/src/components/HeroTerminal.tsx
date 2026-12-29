'use client';

import React, { useContext, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { BUY_LOCK, WALLET_LOCK } from '@/lib/config';
import { getTokenLaunchState, POST_LAUNCH, PRE_LAUNCH, tokenConfig } from '@/lib/config/token';
import { GenesisContext } from '@/context/GenesisContext';
import { HeroMarketCapBadge } from '@/components/HeroMarketCapBadge';
import { TokenContractBar } from '@/components/TokenContractBar';
import { TrenchScannerCard } from '@/components/scanner/TrenchScannerCard';
import { toast } from 'sonner';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Lock,
} from 'lucide-react';

export interface HeroPrimaryAction {
  label: string;
  helperText: string;
  href: string;
  triggerWalletConnect?: boolean;
}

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
      helperText: BUY_LOCK
        ? 'Connect your Solana wallet to verify membership or PRO eligibility.'
        : 'Connect your Solana wallet to check Member or PRO eligibility.',
      href: '/dashboard',
      triggerWalletConnect: true,
    };
  }
  return {
    label: 'Explore EXP01–EXP50',
    helperText: '',
    href: '/experiments',
  };
}

export const HeroTerminal: React.FC = () => {
  const tokenState = getTokenLaunchState();
  const xUrl = 'https://x.com/TrenchLabsHQ';
  const genesis = useContext(GenesisContext);
  const [copied, setCopied] = useState(false);

  const primaryAction = resolveHeroPrimaryAction({
    connected: genesis?.connected,
    cryptoVerified: genesis?.authSession?.cryptoVerified,
    tier: genesis?.authSession?.tier,
    isAdmin: genesis?.authSession?.isAdmin ?? genesis?.isAdmin,
    walletConnectEnabled: POST_LAUNCH && !WALLET_LOCK && Boolean(genesis?.connectWallet),
  });

  const handleCopyCa = () => {
    if (!tokenState.isContractLive) return;
    navigator.clipboard?.writeText(tokenState.displayCa);
    setCopied(true);
    toast.success(`Copied ${tokenConfig.ticker} Solana contract address`);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section
      id="hero-section"
      className="relative border-b border-[#263B2A]/20 bg-[#F7F0D9] text-[#142015] overflow-hidden scroll-mt-20"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
        {/* First-Screen Single-Character Hero (100svh minus sticky header so TrenchScannerCard sits strictly below the fold) */}
        <div
          data-testid="hero-above-fold"
          className="min-h-[calc(100svh-4rem)] sm:min-h-[calc(100svh-5rem)] flex items-stretch pt-4 pb-4 sm:py-8 lg:py-8 border-b border-[#263B2A]/15"
        >
          <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-8 lg:gap-10 items-stretch">
            {/* Left Column: Top Giant H1 -> Balanced Middle Subtext -> Bottom Buttons matching Greg Height */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-6 sm:gap-8 min-w-0 relative z-10">
              <div>
                {POST_LAUNCH ? (
                  <div className="hero-display-title text-[52px] sm:text-[clamp(62px,7.2vw,106px)] text-[#E67E22] [text-shadow:3px_3px_0_rgba(20,32,21,0.15)] mb-2">
                    {tokenConfig.ticker}
                  </div>
                ) : null}

                <h1 className="hero-display-title text-[52px] sm:text-[clamp(62px,7.2vw,106px)] [text-shadow:3px_3px_0_rgba(20,32,21,0.15)]">
                  <span className="block text-[#142015]">GRINDING </span>
                  <span className="block text-[#E67E22]">GOAT </span>
                  <span className="block text-[#142015] xl:whitespace-nowrap">OF ALL TIME</span>
                </h1>
              </div>

              <div className="space-y-3 sm:space-y-4">
                <p className="font-sans font-bold text-[18px] sm:text-[21px] xl:text-[24px] leading-snug text-[#142015] max-w-[540px]">
                  Greg doesn&apos;t ape. He checks the rock. Then he climbs.
                </p>

                <p className="font-sans font-normal text-[16px] sm:text-[18px] xl:text-[20px] leading-relaxed text-[#465547] max-w-[540px]">
                  TrenchLabs is Greg, the Herd, and 50 experiments worth climbing for. Different adventures, one direction:{' '}
                  <strong className="font-bold text-[#142015]">up the rock.</strong> Every hodler forms the herd.
                </p>
              </div>

              <div className="space-y-3">
                <div className="w-full sm:w-fit max-w-full space-y-3">
                  <HeroMarketCapBadge launchState={tokenState} />

                  {/* Buttons */}
                <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap xl:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-4 lg:gap-2.5 xl:gap-4">
                  {PRE_LAUNCH ? (
                    (() => {
                      const preLaunchCtaBase =
                        'w-full sm:w-auto lg:flex-1 inline-flex items-center justify-center gap-2 lg:gap-1.5 xl:gap-2 whitespace-nowrap h-12 sm:h-14 px-6 sm:px-7 lg:px-3.5 xl:px-7 rounded-[10px] border-2 font-heading text-sm sm:text-base lg:text-[13px] xl:text-base tracking-[0.5px] uppercase';
                      return (
                        <>
                          <a
                            href={xUrl}
                            target="_blank"
                            rel="noreferrer"
                            className={`${preLaunchCtaBase} bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border-[#142015] shadow-sticker transition-colors tl-focus-ring`}
                          >
                            <span>Follow X</span>
                            <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                          </a>
                          <Link
                            href="/#about"
                            className={`${preLaunchCtaBase} bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] border-[#142015] shadow-sticker transition-colors tl-focus-ring`}
                          >
                            <span>Meet Greg</span>
                            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                          </Link>
                          {tokenState.isBuyLive && tokenState.pumpFunUrl ? (
                            <a
                              href={tokenState.pumpFunUrl}
                              target="_blank"
                              rel="noreferrer"
                              data-testid="hero-buy-token"
                              className={`${preLaunchCtaBase} bg-[#142015] hover:bg-[#263B2A] text-[#F7F0D9] border-[#263B2A] shadow-sticker transition-colors tl-focus-ring`}
                            >
                              <span>Buy {tokenConfig.ticker || 'Token'}</span>
                              <ExternalLink className="w-4 h-4 shrink-0 text-[#57C97B]" aria-hidden="true" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              aria-disabled="true"
                              data-testid="hero-buy-token"
                              title="Available once the verified token contract launches"
                              className={`${preLaunchCtaBase} bg-[#142015] text-[#F7F0D9]/75 border-[#263B2A] cursor-not-allowed select-none opacity-90`}
                            >
                              <Lock className="w-4 h-4 shrink-0 text-[#C6DBC1]" aria-hidden="true" />
                              <span>Buy Token</span>
                            </button>
                          )}
                        </>
                      );
                    })()
                  ) : (
                    <>
                      <button
                        type="button"
                        data-testid="hero-copy-ca"
                        disabled={!tokenState.isContractLive}
                        aria-disabled={!tokenState.isContractLive}
                        onClick={handleCopyCa}
                        className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 sm:h-14 px-6 sm:px-7 rounded-[10px] border-2 font-heading text-sm sm:text-base tracking-[0.5px] uppercase transition-colors ${
                          tokenState.isContractLive
                            ? 'bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] border-[#142015] shadow-sticker tl-focus-ring cursor-pointer'
                            : 'bg-[#EEE8D4] text-[#667365] border-[#263B2A]/25 cursor-not-allowed'
                        }`}
                      >
                        {copied ? (
                          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                        ) : (
                          <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                        )}
                        <span>{tokenState.isContractLive ? (copied ? 'Copied CA' : 'Copy CA') : 'Copy CA (Pending)'}</span>
                      </button>

                      {tokenState.isBuyLive && tokenState.pumpFunUrl ? (
                        <a
                          href={tokenState.pumpFunUrl}
                          target="_blank"
                          rel="noreferrer"
                          data-testid="hero-buy-pump"
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 sm:h-14 px-6 sm:px-7 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border-2 border-[#142015] shadow-sticker font-heading text-sm sm:text-base tracking-[0.5px] uppercase transition-colors tl-focus-ring"
                        >
                          <span>Buy {tokenConfig.ticker}</span>
                          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          data-testid="hero-buy-pump"
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 sm:h-14 px-6 sm:px-7 rounded-[10px] bg-[#EEE8D4] text-[#667365] border border-[#263B2A]/25 font-heading text-sm sm:text-base tracking-[0.5px] uppercase cursor-not-allowed"
                        >
                          <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Buy {tokenConfig.ticker} (Pending)</span>
                        </button>
                      )}

                      {primaryAction.href.startsWith('/dashboard') ? (
                        <Link
                          href={primaryAction.href}
                          prefetch={false}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 sm:h-14 px-6 sm:px-7 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] text-[#142015] border border-[#263B2A]/35 font-heading text-sm sm:text-base tracking-[0.5px] uppercase transition-colors tl-focus-ring"
                        >
                          <span>{primaryAction.label}</span>
                          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                        </Link>
                      ) : (
                        <Link
                          href="/experiments"
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-12 sm:h-14 px-6 sm:px-7 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] text-[#142015] border border-[#263B2A]/35 font-heading text-sm sm:text-base tracking-[0.5px] uppercase transition-colors tl-focus-ring"
                        >
                          <span>Explore Experiments</span>
                          <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                        </Link>
                      )}
                    </>
                  )}
                  </div>

                  {PRE_LAUNCH && tokenState.isContractLive ? (
                    <TokenContractBar variant="hero" launchState={tokenState} />
                  ) : null}
                </div>

                {POST_LAUNCH && tokenState.isContractLive ? (
                  <div
                    data-testid="token-ca-status-box"
                    className="rounded-[12px] bg-[#FFFDF2] border border-[#263B2A]/30 px-4 py-3 font-mono text-xs font-semibold text-[#142015] break-all"
                  >
                    CA: {tokenState.displayCa}
                  </div>
                ) : null}
              </div>
            </div>

            {/* Right Column: Prominent Full-Height Single-Character Greg Aligned Top-to-Bottom */}
            <div className="lg:col-span-6 min-w-0 flex items-end justify-center lg:justify-end">
              <Image
                src="/images/brand/greg/greg-hero.webp"
                alt="Greg the Grinding Goat in an olive military helmet with curved goat horns, signature cream beard, olive field jacket, and goat-insignia coffee cup"
                width={920}
                height={1299}
                priority
                sizes="(max-width: 1023px) 92vw, 48vw"
                className="w-auto max-w-full max-h-[50svh] sm:max-h-[56svh] lg:h-[calc(100svh-9rem)] lg:max-h-[720px] object-contain object-bottom block select-none"
              />
            </div>
          </div>
        </div>

        {/* Public CA Analyst Utility (strictly below the initial first-screen viewport) */}
        <div id="check-the-rock" className="scroll-mt-24 py-12 sm:py-16">
          <TrenchScannerCard variant="landing" />
        </div>
      </div>
    </section>
  );
};
