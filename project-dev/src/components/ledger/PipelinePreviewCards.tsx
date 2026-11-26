'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '@/lib/ledger/illustrative-preview';

export interface PipelinePreviewCardsProps {
  testIdPrefix?: string;
}

/**
 * Shared 4-card grid rendering the hardcoded illustrative Incubator Pipeline
 * preview examples (`$LITY`, `$BC400`, `$WATER`, `$AZUKI`). Shared 1:1 between
 * the homepage `INCUBATOR PIPELINE` section and `/ledger` preview display
 * without entering resolved ledger records or performance statistics.
 */
export const PipelinePreviewCards: React.FC<PipelinePreviewCardsProps> = ({
  testIdPrefix = 'illustrative-pipeline-card',
}) => {
  const [copiedCa, setCopiedCa] = useState<string | null>(null);
  const [copyFailedCa, setCopyFailedCa] = useState<string | null>(null);

  const handleCopyCa = async (ca: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(ca);
      setCopiedCa(ca);
      setCopyFailedCa(null);
      setTimeout(() => setCopiedCa(null), 2000);
    } catch {
      setCopyFailedCa(ca);
      setTimeout(() => setCopyFailedCa(null), 2500);
    }
  };

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
      {ILLUSTRATIVE_PIPELINE_EXAMPLES.map((token) => {
        const isCopied = copiedCa === token.contractAddress;
        const shortCa = `${token.contractAddress.slice(0, 6)}...${token.contractAddress.slice(-4)}`;

        return (
          <article
            key={token.id}
            data-testid={`${testIdPrefix}-${token.id}`}
            className="rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 flex flex-col justify-between overflow-hidden group"
          >
            <div>
              {/* Top Header Strip: Illustrative Status + Chain */}
              <div className="px-5 py-2.5 bg-canvas border-b border-default flex items-center justify-between gap-2 text-xs font-semibold">
                <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                  EXAMPLE / NOT A LIVE RESULT
                </span>
                <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em] shrink-0">
                  {token.chain}
                </span>
              </div>

              {/* Token Identity & Example Peak Multiple */}
              <div className="p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Image
                      src={token.logoUrl}
                      alt={`${token.name} example icon`}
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

                  {/* Reference Multiple (Illustrative) */}
                  <div className="text-right shrink-0">
                    <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-badge bg-graphite-750 border border-graphite-600 text-text-primary font-sans text-base font-black tnum">
                      <span>{token.peakMultiple}</span>
                    </div>
                    <div className="font-sans text-[10px] text-text-secondary font-bold uppercase mt-1 tracking-wider">
                      EXAMPLE PEAK
                    </div>
                  </div>
                </div>

                {/* Contract Address Bar with Copy Action */}
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-input bg-graphite-850 font-mono text-xs">
                  <span className="text-text-secondary text-[11px] uppercase font-bold shrink-0">
                    CA:
                  </span>
                  <span className="text-text-primary font-medium truncate tnum">{shortCa}</span>
                  <button
                    type="button"
                    onClick={(e) => handleCopyCa(token.contractAddress, e)}
                    className="text-mint-400 hover:text-mint-300 font-sans text-[11px] font-bold uppercase inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors rounded tl-focus-ring"
                    title="Copy Contract Address"
                    aria-label={`Copy ${token.name} contract address`}
                  >
                    {copyFailedCa === token.contractAddress ? (
                      <span className="text-status-error font-bold">FAILED</span>
                    ) : isCopied ? (
                      <>
                        <Check className="w-3 h-3 text-mint-300" />
                        <span className="text-mint-300">COPIED</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>COPY</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Illustrative format note */}
                <div className="text-[11px] font-mono text-text-secondary font-semibold">
                  Illustrative layout · No recorded TP/SL outcome
                </div>

                {/* Context Explanation */}
                <p className="font-sans text-xs text-text-secondary leading-relaxed line-clamp-3 min-h-[3.5rem]">
                  {token.summary}
                </p>
              </div>
            </div>

            {/* Metrics Table: Example Entry MC, Example Peak Valuation */}
            <div className="px-5 pb-5 space-y-3">
              <div className="bg-graphite-850 rounded-input divide-y divide-border-subtle font-sans text-xs">
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-text-secondary font-medium">EXAMPLE ENTRY MCAP</span>
                  <span className="text-text-primary font-bold tnum">{token.entryMc}</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-text-secondary font-medium">EXAMPLE PEAK VALUATION</span>
                  <span className="text-text-primary font-bold tnum">{token.peakMc}</span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between">
                  <span className="text-text-secondary font-medium">PEAK MULTIPLE (EXAMPLE)</span>
                  <span className="text-text-primary font-bold tnum">{token.peakMultiple}</span>
                </div>
              </div>

              <p className="font-mono text-[10px] text-text-secondary text-center">
                Peak valuation, not realised P&amp;L.
              </p>

              {/* DexScreener Chart Reference Link */}
              <a
                href={token.dexUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-10 px-4 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase inline-flex items-center justify-center gap-1.5 transition-colors tl-focus-ring"
              >
                <span>VIEW ON DEXSCREENER</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-mint-400" />
              </a>
            </div>
          </article>
        );
      })}
    </div>
  );
};
