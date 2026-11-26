'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Check, Copy, ExternalLink } from 'lucide-react';
import {
  ILLUSTRATIVE_PIPELINE_EXAMPLES,
  type IllustrativePipelineExample,
} from '@/lib/ledger/illustrative-preview';

export interface PipelinePreviewRowsProps {
  testIdPrefix?: string;
  items?: readonly IllustrativePipelineExample[];
}

/**
 * Renders the 4 Incubator Pipeline showcase tokens (`$LITY`, `$BC400`, `$WATER`, `$AZUKI`)
 * strictly in the 6-column Ledger table/list format (`Ticker | Entry MCAP | Exit MCAP | Multiplier | PnL | DexScreener`)
 * without adding them to authoritative resolved counts or win-rate statistics.
 */
export const PipelinePreviewRows: React.FC<PipelinePreviewRowsProps> = ({
  testIdPrefix = 'ledger-pipeline-row',
  items = ILLUSTRATIVE_PIPELINE_EXAMPLES,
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
    <>
      {items.map((token) => {
        const isCopied = copiedCa === token.contractAddress;
        const shortCa = `${token.contractAddress.slice(0, 6)}...${token.contractAddress.slice(-4)}`;

        return (
          <tr
            key={token.id}
            data-testid={`${testIdPrefix}-${token.id}`}
            className="border-b border-subtle hover:bg-elevated transition-colors"
          >
            {/* Column 1 — Ticker, Token Identity, CA, Milestones & Summary */}
            <td className="px-4 py-4 text-left align-top min-w-[280px] max-w-md">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Image
                    src={token.logoUrl}
                    alt={`${token.name} logo`}
                    width={24}
                    height={24}
                    unoptimized
                    className="w-6 h-6 rounded-input border border-default object-cover bg-graphite-850 shrink-0"
                  />
                  <span className="font-sans text-sm font-bold text-text-primary tracking-tight">
                    {token.name}
                  </span>
                  <span className="font-mono text-xs font-bold text-mint-400">
                    {token.ticker}
                  </span>
                  <span className="font-sans text-[10px] font-semibold text-mint-300 bg-mint-900/40 px-2 py-0.5 rounded-badge border border-mint-700 uppercase tracking-[0.05em]">
                    {token.chain}
                  </span>
                  <span className="font-mono text-[11px] text-text-secondary">
                    Call: {token.callDate}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="text-text-secondary">CA: {shortCa}</span>
                  <button
                    type="button"
                    onClick={(e) => handleCopyCa(token.contractAddress, e)}
                    className="text-mint-400 hover:text-mint-300 font-sans text-[11px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer transition-colors rounded tl-focus-ring"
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
                  <span className="text-mint-400 font-semibold">{token.tpMilestones}</span>
                </div>

                <p className="font-sans text-xs text-text-secondary leading-relaxed">
                  {token.summary}
                </p>
              </div>
            </td>

            {/* Column 2 — Entry MCAP */}
            <td className="px-4 py-4 text-right align-top font-mono text-xs sm:text-sm text-text-primary font-medium tnum whitespace-nowrap">
              {token.entryMc}
            </td>

            {/* Column 3 — Peak / Exit MCAP */}
            <td className="px-4 py-4 text-right align-top font-mono text-xs sm:text-sm font-medium tnum whitespace-nowrap">
              <div>
                <span className="text-mint-400 font-bold">{token.peakMc}</span>
                <span className="block text-[10px] font-normal text-text-secondary">
                  Peak market cap
                </span>
              </div>
            </td>

            {/* Column 4 — Multiplier */}
            <td className="px-4 py-4 text-right align-top font-mono text-xs sm:text-sm tnum whitespace-nowrap">
              <div>
                <span className="inline-block px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-semibold font-mono">
                  {token.profitMultiple}
                </span>
                <span className="block text-[10px] font-normal text-text-secondary mt-1">
                  Peak multiple
                </span>
              </div>
            </td>

            {/* Column 5 — PnL / Gain */}
            <td className="px-4 py-4 text-right align-top font-mono text-xs sm:text-sm tnum whitespace-nowrap">
              <div>
                <span className="text-mint-400 font-bold">{token.netGain}</span>
                <span className="block text-[10px] font-normal text-text-secondary">
                  Max recorded run
                </span>
              </div>
            </td>

            {/* Column 6 — DexScreener */}
            <td className="px-4 py-4 text-right align-top whitespace-nowrap">
              <a
                href={token.dexUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`View ${token.ticker} on DexScreener`}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-input bg-surface hover:bg-elevated border border-default hover:border-strong text-xs font-sans font-bold text-text-primary hover:text-mint-400 transition-colors cursor-pointer group tl-focus-ring"
              >
                <span>View</span>
                <ExternalLink className="w-3 h-3 text-text-secondary group-hover:text-mint-400 transition-colors" />
              </a>
            </td>
          </tr>
        );
      })}
    </>
  );
};
