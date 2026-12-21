'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { ArrowUpRight, Check, Copy, TrendingUp } from 'lucide-react';
import {
  ILLUSTRATIVE_PIPELINE_EXAMPLES,
  type IllustrativePipelineExample,
} from '@/lib/ledger/illustrative-preview';
import { normalizeLedgerRecordChain, trackPublicEvent } from '@/lib/analytics/public-events';

export interface PipelinePreviewCardsProps {
  testIdPrefix?: string;
  items?: readonly IllustrativePipelineExample[];
}

/**
 * Shared 4-card Incubator Pipeline showcase matching `https://www.trenchlabshq.xyz/#pipeline-section`.
 * Shared 1:1 between the homepage `INCUBATOR PIPELINE` section and `/ledger` without entering
 * resolved ledger records or performance statistics.
 */
export const PipelinePreviewCards: React.FC<PipelinePreviewCardsProps> = ({
  testIdPrefix = 'illustrative-pipeline-card',
  items = ILLUSTRATIVE_PIPELINE_EXAMPLES,
}) => {
  const [copiedCa, setCopiedCa] = useState<string | null>(null);
  const [copyFailedCa, setCopyFailedCa] = useState<string | null>(null);

  const handleCopyCa = async (ca: string, chain: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(ca);
      setCopiedCa(ca);
      setCopyFailedCa(null);
      setTimeout(() => setCopiedCa(null), 2000);
      trackPublicEvent('ledger_ca_copy', {
        chain: normalizeLedgerRecordChain(chain),
      });
    } catch {
      setCopyFailedCa(ca);
      setTimeout(() => setCopyFailedCa(null), 2500);
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
      {items.map((token) => {
        const isCopied = copiedCa === token.contractAddress;
        const shortCa = `${token.contractAddress.slice(0, 6)}...${token.contractAddress.slice(-4)}`;

        return (
          <article
            key={token.id}
            data-testid={`${testIdPrefix}-${token.id}`}
            className="rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 flex flex-col justify-between overflow-hidden group"
          >
            <div>
              {/* Top Header Strip: Original Call Date + Chain */}
              <div className="px-5 py-2.5 bg-canvas border-b border-default flex items-center justify-between text-xs font-semibold">
                <span className="text-text-secondary font-mono text-[11px]">
                  Call: {token.callDate}
                </span>
                <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] shrink-0">
                  {token.chain}
                </span>
              </div>

              {/* Token Identity & Peak X Multiple Banner */}
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Image
                      src={token.logoUrl}
                      alt={`${token.name} logo`}
                      width={44}
                      height={44}
                      unoptimized
                      className="w-11 h-11 rounded-input border border-default object-cover bg-graphite-850 shrink-0"
                    />
                    <div className="min-w-0">
                      <h3 className="font-sans text-base sm:text-lg font-extrabold text-text-primary leading-tight">
                        {token.name}
                      </h3>
                      <div className="font-mono text-sm text-mint-400 font-bold mt-0.5">
                        {token.ticker}
                      </div>
                    </div>
                  </div>

                  {/* Max Recorded Multiple */}
                  <div className="text-right shrink-0">
                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-sans text-base font-black tnum">
                      <TrendingUp className="w-3.5 h-3.5 stroke-[3]" aria-hidden="true" />
                      <span>{token.profitMultiple}</span>
                    </div>
                    <div className="font-sans text-[10px] text-mint-400 font-bold uppercase mt-1 tracking-wider">
                      PEAK MULTIPLE
                    </div>
                  </div>
                </div>

                {/* Contract Address Bar with Copy Action */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-input bg-graphite-850 font-mono text-xs">
                  <span className="text-text-secondary text-[11px] uppercase font-bold shrink-0">
                    CA:
                  </span>
                  <span className="text-text-primary font-medium truncate tnum" title={token.contractAddress}>
                    {shortCa}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => handleCopyCa(token.contractAddress, token.chain, e)}
                    className="min-h-[32px] px-1.5 -mx-1.5 text-mint-400 hover:text-mint-300 font-sans text-[11px] font-bold uppercase inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors rounded tl-focus-ring"
                    title="Copy Contract Address"
                    aria-label={`Copy ${token.name} contract address`}
                  >
                    {copyFailedCa === token.contractAddress ? (
                      <span className="text-status-error font-bold">FAILED</span>
                    ) : isCopied ? (
                      <>
                        <Check className="w-3 h-3 text-mint-300" aria-hidden="true" />
                        <span className="text-mint-300">COPIED</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" aria-hidden="true" />
                        <span>COPY</span>
                      </>
                    )}
                  </button>
                  <span role="status" aria-live="polite" className="sr-only">
                    {copyFailedCa === token.contractAddress
                      ? 'Copy failed'
                      : isCopied
                        ? 'Contract address copied'
                        : ''}
                  </span>
                </div>

                {/* Milestone notes */}
                <div className="text-[11px] font-mono text-mint-400 font-semibold">
                  {token.tpMilestones}
                </div>

                {/* Context Explanation */}
                <p className="font-sans text-xs text-text-secondary leading-relaxed line-clamp-3 min-h-[3.5rem]">
                  {token.summary}
                </p>
              </div>
            </div>

            {/* Metrics Table: Entry MC, Peak MC, Max Recorded Multiple */}
            <div className="px-5 pb-5 space-y-3">
              <div className="bg-graphite-850 rounded-input divide-y divide-border-subtle font-sans text-xs">
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-text-secondary font-medium">ENTRY MARKET CAP</span>
                  <span className="text-text-primary font-bold tnum">{token.entryMc}</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-text-secondary font-medium">PEAK MARKET CAP</span>
                  <span className="text-mint-400 font-black tnum">{token.peakMc}</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-text-secondary font-medium">MAX RECORDED MULTIPLE</span>
                  <span className="text-mint-400 font-extrabold tnum">
                    {token.profitMultiple} ({token.netGain})
                  </span>
                </div>
              </div>

              {/* DexScreener Chart Verification Link */}
              <a
                href={token.dexUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View ${token.name} (${token.ticker}) on DexScreener`}
                onClick={() =>
                  trackPublicEvent('ledger_external_click', {
                    chain: normalizeLedgerRecordChain(token.chain),
                  })
                }
                className="w-full h-10 px-4 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase inline-flex items-center justify-center gap-1.5 transition-colors tl-focus-ring"
              >
                <span>VIEW ON DEXSCREENER</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
              </a>
            </div>
          </article>
        );
      })}
    </div>
  );
};
