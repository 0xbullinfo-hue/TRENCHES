// Table elements receive display overrides to become stacked cards below `md`. Explicit ARIA
// table roles preserve table semantics for assistive tech when CSS changes `display`, so this
// jsx-a11y rule (which does not understand that case) is disabled for this file only.
/* eslint-disable jsx-a11y/no-interactive-element-to-noninteractive-role */
import React from 'react';
import { ExternalLink } from 'lucide-react';
import {
  calculatePnL,
  formatChainLabel,
  formatLedgerDate,
  formatMarketCap,
  formatMultiplier,
  formatTicker,
  getDexScreenerUrl,
} from '@/lib/ledger/format';
import type { PublicLedgerRecord } from '@/lib/ledger/eligibility';
import { getLedgerRecordStatus, PEAK_DISCLOSURE } from '@/lib/ledger/record-status';
import { normalizeLedgerRecordChain, trackPublicEvent } from '@/lib/analytics/public-events';
import { CaCopyLine } from './CaCopyLine';
import { LedgerContext } from './LedgerContext';
import { LedgerStatusBadge } from './LedgerStatusBadge';
import { LEDGER_CELL, LEDGER_ROW_CLASS } from './LedgerResponsiveTable';

export type LedgerCardData = PublicLedgerRecord;

/**
 * One authoritative ledger record. Renders as a table row on desktop and a stacked
 * card on mobile (see LedgerResponsiveTable). Entry valuation, peak/exit valuation and
 * outcome are kept as separate labelled fields; peak values never read as realized P&L.
 */
export function LedgerTableRow({ entry }: { entry: LedgerCardData }) {
  const exitMc = formatMarketCap(entry.exit_price);
  const hasMultiplier =
    entry.multiplier !== null &&
    entry.multiplier !== undefined &&
    String(entry.multiplier).trim() !== '';
  const pnl = calculatePnL(entry.multiplier);
  const proofUrl = entry.proof_url?.trim() || '';
  const dexUrl = proofUrl || getDexScreenerUrl(entry.chain, entry.contract_address);
  const tickerFormatted = formatTicker(entry.ticker);
  const isPeakValuation = entry.valuation_kind === 'PEAK';
  const status = getLedgerRecordStatus(entry);
  const ca = entry.contract_address?.trim() || '';
  const notes = entry.notes?.trim() || '';
  const closedDateLabel = entry.closed_at ? formatLedgerDate(entry.closed_at) : null;
  const verificationLabel =
    entry.verification_status === 'ONCHAIN_VERIFIED'
      ? 'ON-CHAIN VERIFIED'
      : entry.verification_status === 'EVIDENCE_SUPPLIED' || Boolean(proofUrl)
      ? 'PROOF SUPPLIED'
      : 'TEAM REPORTED';

  return (
    <tr
      role="row"
      key={entry.id}
      data-testid={`ledger-row-${entry.id}`}
      data-status={status ?? 'UNCONFIRMED'}
      className={LEDGER_ROW_CLASS}
    >
      {/* Column 1 — Ticker, chain, status, verification provenance, contract address, context */}
      <td role="cell" className={LEDGER_CELL.identity}>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-sans text-sm font-bold text-text-primary tracking-tight [overflow-wrap:anywhere]">
              {tickerFormatted}
            </span>
            {entry.chain && (
              <span className="font-sans text-[10px] font-semibold text-text-secondary bg-graphite-750 px-2 py-0.5 rounded-badge border border-graphite-600 uppercase tracking-[0.05em]">
                {formatChainLabel(entry.chain)}
              </span>
            )}
            <LedgerStatusBadge status={status} />
            <span
              data-testid={`ledger-verification-${entry.id}`}
              className={`font-mono text-[10px] font-semibold px-2 py-0.5 rounded-badge border uppercase tracking-[0.05em] ${
                entry.verification_status === 'ONCHAIN_VERIFIED'
                  ? 'bg-mint-900/40 text-mint-300 border-mint-700'
                  : 'bg-graphite-750 text-text-secondary border-graphite-600'
              }`}
            >
              {verificationLabel}
            </span>
          </div>
          {ca && <CaCopyLine address={ca} label={tickerFormatted} chain={entry.chain} />}
          {closedDateLabel && (
            <div className="font-mono text-[11px] text-text-tertiary tabular-nums">
              Closed {closedDateLabel}
            </div>
          )}
          {notes && <LedgerContext text={notes} />}
        </div>
      </td>

      {/* Column 2 — Entry valuation */}
      <td
        role="cell"
        data-label="Entry valuation"
        className={`${LEDGER_CELL.numeric} text-text-primary font-medium`}
      >
        <span className="whitespace-nowrap">{formatMarketCap(entry.entry_price)}</span>
      </td>

      {/* Column 3 — Exit / peak valuation */}
      <td
        role="cell"
        data-label={isPeakValuation ? 'Peak valuation' : 'Exit valuation'}
        className={`${LEDGER_CELL.numeric} font-medium`}
      >
        {exitMc !== '—' ? (
          <div>
            <span className="text-mint-400 font-bold whitespace-nowrap">{exitMc}</span>
            {isPeakValuation && (
              <span className="hidden md:block text-[10px] font-normal text-text-secondary whitespace-normal leading-tight">
                Peak valuation
              </span>
            )}
          </div>
        ) : (
          <span className="text-text-secondary">—</span>
        )}
      </td>

      {/* Column 4 — Multiplier */}
      <td
        role="cell"
        data-label={isPeakValuation ? 'Peak multiple' : 'Multiplier'}
        className={LEDGER_CELL.numeric}
      >
        {hasMultiplier ? (
          <span className="inline-block whitespace-nowrap px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-semibold font-mono">
            {formatMultiplier(entry.multiplier!)}
          </span>
        ) : (
          <span className="text-text-secondary">—</span>
        )}
      </td>

      {/* Column 5 — PnL / outcome */}
      <td
        role="cell"
        data-label={isPeakValuation ? 'Peak gain' : 'PnL'}
        className={LEDGER_CELL.numeric}
      >
        {isPeakValuation ? (
          <div>
            <span className="text-text-primary font-medium whitespace-nowrap">
              {pnl.sign !== 'invalid' ? `${pnl.formatted} peak` : '—'}
            </span>
            <span className="block text-[10px] text-text-secondary whitespace-normal leading-tight md:max-w-[125px] md:ml-auto lg:max-w-none">
              {PEAK_DISCLOSURE}
            </span>
          </div>
        ) : (
          <>
            {pnl.sign === 'positive' && (
              <span className="text-mint-400 font-bold whitespace-nowrap">{pnl.formatted}</span>
            )}
            {pnl.sign === 'negative' && (
              <span className="text-status-error font-bold whitespace-nowrap">{pnl.formatted}</span>
            )}
            {pnl.sign === 'zero' && (
              <span className="text-text-secondary font-medium whitespace-nowrap">
                {pnl.formatted}
              </span>
            )}
            {pnl.sign === 'invalid' && (
              <span className="text-text-secondary">{pnl.formatted}</span>
            )}
          </>
        )}
      </td>

      {/* Column 6 — Evidence / source link */}
      <td role="cell" data-label="Source" className={LEDGER_CELL.source}>
        {dexUrl ? (
          <a
            href={dexUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={
              proofUrl
                ? `View source evidence for ${tickerFormatted}`
                : `View ${tickerFormatted} on DexScreener`
            }
            onClick={() => {
              if (!proofUrl || dexUrl.includes('dexscreener.com')) {
                trackPublicEvent('ledger_external_click', {
                  chain: normalizeLedgerRecordChain(entry.chain),
                });
              }
            }}
            className="inline-flex items-center gap-1 min-h-[40px] md:min-h-0 px-2.5 py-1 rounded-input bg-surface hover:bg-elevated border border-default hover:border-strong text-xs font-sans font-bold text-text-primary hover:text-mint-400 transition-colors cursor-pointer group tl-focus-ring"
          >
            <span>{proofUrl ? 'Proof' : 'Chart'}</span>
            <ExternalLink
              className="w-3 h-3 text-text-secondary group-hover:text-mint-400 transition-colors"
              aria-hidden="true"
            />
          </a>
        ) : (
          <span className="text-text-secondary font-mono text-xs">—</span>
        )}
      </td>
    </tr>
  );
}

export const LedgerCard = LedgerTableRow;
