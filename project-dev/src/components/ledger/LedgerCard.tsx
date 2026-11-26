import React from 'react';
import { ExternalLink } from 'lucide-react';
import {
  calculatePnL,
  formatChainLabel,
  formatMarketCap,
  formatMultiplier,
  formatTicker,
  getDexScreenerUrl,
} from '@/lib/ledger/format';
import type { PublicLedgerRecord } from '@/lib/ledger/eligibility';

export type LedgerCardData = PublicLedgerRecord;

export function LedgerTableRow({ entry }: { entry: LedgerCardData }) {
  const exitMc = formatMarketCap(entry.exit_price);
  const hasMultiplier =
    entry.multiplier !== null &&
    entry.multiplier !== undefined &&
    String(entry.multiplier).trim() !== '';
  const pnl = calculatePnL(entry.multiplier);
  const dexUrl = entry.proof_url?.trim() || getDexScreenerUrl(entry.chain, entry.contract_address);
  const tickerFormatted = formatTicker(entry.ticker);
  const isPeakValuation = entry.valuation_kind === 'PEAK';

  return (
    <tr
      key={entry.id}
      className="border-b border-subtle hover:bg-elevated transition-colors"
    >
      {/* Column 1 — Ticker */}
      <td className="px-4 py-3.5 text-left whitespace-nowrap">
        <div className="flex items-center gap-2">
          <span className="font-sans text-sm font-bold text-text-primary tracking-tight">
            {tickerFormatted}
          </span>
          {entry.chain && (
            <span className="font-sans text-[10px] font-semibold text-text-secondary bg-graphite-750 px-2 py-0.5 rounded-badge border border-graphite-600 uppercase tracking-[0.05em]">
              {formatChainLabel(entry.chain)}
            </span>
          )}
          <span className="font-mono text-[10px] font-semibold text-mint-300 bg-mint-900/40 px-2 py-0.5 rounded-badge border border-mint-700 uppercase tracking-[0.05em]">
            {entry.resolution_status || 'RESOLVED'}
          </span>
        </div>
      </td>

      {/* Column 2 — Entry MCAP */}
      <td className="px-4 py-3.5 text-right font-mono text-xs sm:text-sm text-text-primary font-medium tnum whitespace-nowrap">
        {formatMarketCap(entry.entry_price)}
      </td>

      {/* Column 3 — Exit MCAP */}
      <td className="px-4 py-3.5 text-right font-mono text-xs sm:text-sm font-medium tnum whitespace-nowrap">
        {exitMc !== '—' ? (
          <div>
            <span className="text-mint-400 font-bold">{exitMc}</span>
            {isPeakValuation && (
              <span className="block text-[10px] font-normal text-text-secondary">
                Peak valuation
              </span>
            )}
          </div>
        ) : (
          <span className="text-text-secondary">—</span>
        )}
      </td>

      {/* Column 4 — Multiplier */}
      <td className="px-4 py-3.5 text-right font-mono text-xs sm:text-sm tnum whitespace-nowrap">
        {hasMultiplier ? (
          <span className="inline-block px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-semibold font-mono">
            {formatMultiplier(entry.multiplier!)}
          </span>
        ) : (
          <span className="text-text-secondary">—</span>
        )}
      </td>

      {/* Column 5 — PnL */}
      <td className="px-4 py-3.5 text-right font-mono text-xs sm:text-sm tnum whitespace-nowrap">
        {isPeakValuation ? (
          <div>
            <span className="text-text-primary font-medium">
              {pnl.sign !== 'invalid' ? `${pnl.formatted} peak` : '—'}
            </span>
            <span className="block text-[10px] text-text-secondary">
              Peak valuation, not realised P&amp;L.
            </span>
          </div>
        ) : (
          <>
            {pnl.sign === 'positive' && (
              <span className="text-mint-400 font-bold">{pnl.formatted}</span>
            )}
            {pnl.sign === 'negative' && (
              <span className="text-status-error font-bold">{pnl.formatted}</span>
            )}
            {pnl.sign === 'zero' && (
              <span className="text-text-secondary font-medium">{pnl.formatted}</span>
            )}
            {pnl.sign === 'invalid' && (
              <span className="text-text-secondary">{pnl.formatted}</span>
            )}
          </>
        )}
      </td>

      {/* Column 6 — DexScreener */}
      <td className="px-4 py-3.5 text-right whitespace-nowrap">
        {dexUrl ? (
          <a
            href={dexUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`View ${tickerFormatted} on DexScreener`}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-input bg-surface hover:bg-elevated border border-default hover:border-strong text-xs font-sans font-bold text-text-primary hover:text-mint-400 transition-colors cursor-pointer group tl-focus-ring"
          >
            <span>View</span>
            <ExternalLink className="w-3 h-3 text-text-secondary group-hover:text-mint-400 transition-colors" />
          </a>
        ) : (
          <span className="text-text-secondary font-mono text-xs">—</span>
        )}
      </td>
    </tr>
  );
}

export const LedgerCard = LedgerTableRow;
