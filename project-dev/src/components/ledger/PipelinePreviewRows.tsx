// Table elements receive display overrides to become stacked cards below `md`. Explicit ARIA
// table roles preserve table semantics for assistive tech when CSS changes `display`, so this
// jsx-a11y rule (which does not understand that case) is disabled for this file only.
/* eslint-disable jsx-a11y/no-interactive-element-to-noninteractive-role */
import React from 'react';
import Image from 'next/image';
import { ExternalLink } from 'lucide-react';
import {
  ILLUSTRATIVE_PIPELINE_EXAMPLES,
  type IllustrativePipelineExample,
} from '@/lib/ledger/illustrative-preview';
import { getLedgerRecordStatus, PEAK_DISCLOSURE } from '@/lib/ledger/record-status';
import { normalizeLedgerRecordChain, trackPublicEvent } from '@/lib/analytics/public-events';
import { CaCopyLine } from './CaCopyLine';
import { LedgerContext } from './LedgerContext';
import { LedgerStatusBadge } from './LedgerStatusBadge';
import { LEDGER_CELL, LEDGER_ROW_CLASS } from './LedgerResponsiveTable';

export interface PipelinePreviewRowsProps {
  testIdPrefix?: string;
  items?: readonly IllustrativePipelineExample[];
}

/**
 * Renders the 4 Incubator Pipeline showcase tokens (`$LITY`, `$BC400`, `$WATER`, `$AZUKI`)
 * with the same row/card structure as authoritative records (see LedgerResponsiveTable),
 * each explicitly badged ILLUSTRATIVE. They share the single `ILLUSTRATIVE_PIPELINE_EXAMPLES`
 * data source with the homepage cards and are never added to resolved counts or win rate.
 */
export const PipelinePreviewRows: React.FC<PipelinePreviewRowsProps> = ({
  testIdPrefix = 'ledger-pipeline-row',
  items = ILLUSTRATIVE_PIPELINE_EXAMPLES,
}) => {
  return (
    <>
      {items.map((token) => (
        <tr
          key={token.id}
          role="row"
          data-testid={`${testIdPrefix}-${token.id}`}
          data-status={getLedgerRecordStatus(token) ?? 'ILLUSTRATIVE'}
          className={LEDGER_ROW_CLASS}
        >
          {/* Column 1 — identity, status, CA, milestones & context */}
          <td role="cell" className={LEDGER_CELL.identity}>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Image
                  src={token.logoUrl}
                  alt={`${token.name} logo`}
                  width={24}
                  height={24}
                  unoptimized
                  loading="eager"
                  className="w-6 h-6 rounded-input border border-default object-cover bg-graphite-850 shrink-0"
                />
                <span className="font-sans text-sm font-bold text-text-primary tracking-tight">
                  {token.name}
                </span>
                <span className="font-mono text-xs font-bold text-mint-400">{token.ticker}</span>
                <span className="font-sans text-[10px] font-semibold text-mint-300 bg-mint-900/40 px-2 py-0.5 rounded-badge border border-mint-700 uppercase tracking-[0.05em]">
                  {token.chain}
                </span>
                <LedgerStatusBadge status="ILLUSTRATIVE" />
                <span className="font-mono text-[11px] text-text-secondary">
                  Call: {token.callDate}
                </span>
              </div>

              <CaCopyLine address={token.contractAddress} label={token.name} chain={token.chain} />

              <p className="font-mono text-[11px] font-semibold text-mint-400">
                {token.tpMilestones}
              </p>

              <LedgerContext text={token.summary} />
            </div>
          </td>

          {/* Column 2 — Entry valuation */}
          <td
            role="cell"
            data-label="Entry valuation"
            className={`${LEDGER_CELL.numeric} text-text-primary font-medium`}
          >
            <span className="whitespace-nowrap">{token.entryMc}</span>
          </td>

          {/* Column 3 — Peak valuation */}
          <td role="cell" data-label="Peak valuation" className={`${LEDGER_CELL.numeric} font-medium`}>
            <div>
              <span className="text-mint-400 font-bold whitespace-nowrap">{token.peakMc}</span>
              <span className="hidden md:block text-[10px] font-normal text-text-secondary whitespace-normal leading-tight">
                Peak market cap
              </span>
            </div>
          </td>

          {/* Column 4 — Peak multiple */}
          <td role="cell" data-label="Peak multiple" className={LEDGER_CELL.numeric}>
            <div>
              <span className="inline-block whitespace-nowrap px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-semibold font-mono">
                {token.profitMultiple}
              </span>
              <span className="hidden md:block text-[10px] font-normal text-text-secondary mt-1 whitespace-normal leading-tight">
                Peak multiple
              </span>
            </div>
          </td>

          {/* Column 5 — Peak gain (explicitly not realized) */}
          <td role="cell" data-label="Peak gain" className={LEDGER_CELL.numeric}>
            <div>
              <span className="text-mint-400 font-bold whitespace-nowrap">{token.netGain}</span>
              <span className="block text-[10px] font-normal text-text-secondary whitespace-normal leading-tight md:max-w-[125px] md:ml-auto lg:max-w-none">
                {PEAK_DISCLOSURE}
              </span>
            </div>
          </td>

          {/* Column 6 — DexScreener */}
          <td role="cell" data-label="Source" className={LEDGER_CELL.source}>
            <a
              href={token.dexUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`View ${token.ticker} on DexScreener`}
              onClick={() =>
                trackPublicEvent('ledger_external_click', {
                  chain: normalizeLedgerRecordChain(token.chain),
                })
              }
              className="inline-flex items-center gap-1 min-h-[40px] md:min-h-0 px-2.5 py-1 rounded-input bg-surface hover:bg-elevated border border-default hover:border-strong text-xs font-sans font-bold text-text-primary hover:text-mint-400 transition-colors cursor-pointer group tl-focus-ring"
            >
              <span>View</span>
              <ExternalLink
                className="w-3 h-3 text-text-secondary group-hover:text-mint-400 transition-colors"
                aria-hidden="true"
              />
            </a>
          </td>
        </tr>
      ))}
    </>
  );
};
