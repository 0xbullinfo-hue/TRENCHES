import React from 'react';
import Link from 'next/link';
import { ArrowRight, ExternalLink, ShieldAlert } from 'lucide-react';
import { getTokenLaunchState, tokenConfig } from '@/lib/config/token';
import { TokenContractBar } from '@/components/TokenContractBar';

interface BuyStep {
  number: string;
  title: string;
  body: string;
}

export const HowToBuySection: React.FC = () => {
  const tokenState = getTokenLaunchState();
  const tokenLabel = tokenConfig.ticker;

  const steps: ReadonlyArray<BuyStep> = [
    {
      number: '01',
      title: 'GET SOL',
      body: 'Fund a self-custody Solana wallet such as Phantom or Solflare with SOL for the swap and network fees.',
    },
    {
      number: '02',
      title: 'OPEN PUMP.FUN',
      body: tokenState.isBuyLive
        ? `Open Pump.fun using the verified BUY ${tokenLabel} link published right below.`
        : 'Open Pump.fun only via the official verified link published on this page once EXP01 deploys.',
    },
    {
      number: '03',
      title: 'CHECK THE ROCK',
      body: 'Verify the official Solana contract address published here and check liquidity before swapping.',
    },
    {
      number: '04',
      title: 'SWAP & CLIMB',
      body: 'Confirm slippage, verify the destination address, complete your swap, and follow the climb with the Herd.',
    },
  ];

  return (
    <section
      id="buy"
      aria-labelledby="how-to-buy-heading"
      className="py-16 sm:py-20 bg-[#142015] text-[#F7F0D9] border-b border-[#263B2A] scroll-mt-20"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <h2 id="how-to-buy-heading" className="heading-display text-4xl sm:text-5xl text-[#F7F0D9]">
            HOW TO <span className="text-[#E67E22]">BUY</span>
          </h2>
          <p className="font-sans text-sm sm:text-base text-[#F7F0D9]/85">
            Four steps on {tokenConfig.chain}. Verify first before moving.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {steps.map((step) => (
            <article
              key={step.number}
              className="rounded-[16px] bg-[#FFFDF2] text-[#142015] border-2 border-[#142015] shadow-sticker p-5 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <div className="font-mono text-xs font-bold text-[#E67E22]">{step.number}</div>
                <h3 className="heading-section text-xl text-[#142015]">{step.title}</h3>
                <p className="font-sans text-xs sm:text-sm text-[#465547] leading-relaxed">
                  {step.body}
                </p>
              </div>

              {step.number === '03' ? (
                <Link
                  href="/scanner"
                  className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wide text-[#142015] hover:text-[#E67E22] transition-colors rounded tl-focus-ring pt-1"
                >
                  <span>Open CA Analyst</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              ) : null}
            </article>
          ))}
        </div>

        <div className="flex flex-col items-center text-center gap-4 pt-1">
          {tokenState.isBuyLive && tokenState.pumpFunUrl ? (
            <div className="w-full max-w-3xl flex flex-col lg:flex-row items-stretch lg:items-center justify-center gap-3.5">
              <TokenContractBar variant="buy" launchState={tokenState} />

              <a
                href={tokenState.pumpFunUrl}
                target="_blank"
                rel="noreferrer"
                data-testid="buy-section-pump-cta"
                className="w-full lg:w-auto shrink-0 inline-flex items-center justify-center gap-2.5 h-12 lg:h-[76px] px-7 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border-2 border-[#142015] font-heading text-sm sm:text-base tracking-[0.5px] uppercase shadow-sticker transition-colors tl-focus-ring whitespace-nowrap"
              >
                <span>Buy {tokenLabel}</span>
                <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
          ) : null}

          <p className="inline-flex items-center gap-2 font-sans text-xs sm:text-sm text-[#F7D7A8] max-w-xl">
            <ShieldAlert className="w-4 h-4 shrink-0 text-[#E67E22]" aria-hidden="true" />
            <span>
              Always DYOR. Greg checks the rock. Never click unverified links in DMs.
            </span>
          </p>
        </div>
      </div>
    </section>
  );
};
