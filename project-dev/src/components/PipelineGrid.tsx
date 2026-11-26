'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Check, Copy, AlertCircle, ShieldCheck } from 'lucide-react';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '@/lib/ledger/illustrative-preview';
import { isEligiblePublicLedgerEntry, type PublicLedgerRecord } from '@/lib/ledger/eligibility';
import {
  formatChainLabel,
  formatLedgerDate,
  formatMarketCap,
  formatMultiplier,
  formatTicker,
  getDexScreenerUrl,
  truncateAddress,
} from '@/lib/ledger/format';

export interface PipelineGridProps {
  resolvedEntries?: PublicLedgerRecord[];
  embeddedInLedgerPreview?: boolean;
}

export const PipelineGrid: React.FC<PipelineGridProps> = ({
  resolvedEntries = [],
  embeddedInLedgerPreview = false,
}) => {
  const [copiedCa, setCopiedCa] = useState<string | null>(null);
  const [copyFailedCa, setCopyFailedCa] = useState<string | null>(null);

  const authoritativeEntries = (Array.isArray(resolvedEntries) ? resolvedEntries : [])
    .filter((entry) => isEligiblePublicLedgerEntry(entry))
    .slice(0, 4);
  const hasResolvedCalls = authoritativeEntries.length > 0;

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
    <section
      id="pipeline-section"
      data-testid="pipeline-section"
      data-publication-state={hasResolvedCalls ? 'LIVE' : 'ILLUSTRATIVE_PREVIEW'}
      className={`border-b border-default bg-canvas scroll-mt-20 sm:scroll-mt-24 ${
        embeddedInLedgerPreview ? 'pt-4 pb-12 sm:pb-16' : 'py-14 sm:py-16'
      }`}
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Section Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-default">
          <div>
            <span className="font-sans text-xs font-bold uppercase tracking-widest text-mint-400">
              {hasResolvedCalls ? 'PUBLIC PERFORMANCE LEDGER' : 'ILLUSTRATIVE PIPELINE PREVIEW'}
            </span>
            <h2 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
              {hasResolvedCalls ? 'RESOLVED RESEARCH CALLS' : 'INCUBATOR PIPELINE ($LITY · $BC400 · $WATER · $AZUKI)'}
            </h2>
            <p className="font-sans text-sm sm:text-base text-text-secondary mt-1.5 max-w-2xl">
              {hasResolvedCalls
                ? 'Authoritative closed research calls published to the public performance ledger. Peak valuation, not realised P&L.'
                : 'These four original pipeline cards ($LITY, $BC400, $WATER, $AZUKI) retain recovered BSC contracts and cited mock-seed values as illustrative examples while awaiting verifiable closed-call records on the public ledger.'}
            </p>
          </div>

          <Link
            href="/ledger"
            className="self-start md:self-auto h-10 px-5 rounded-input bg-transparent hover:bg-mint-900/40 active:bg-mint-900/60 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0 tl-focus-ring"
          >
            <ShieldCheck className="w-4 h-4 text-mint-400" />
            <span>{hasResolvedCalls ? 'VIEW FULL PERFORMANCE LEDGER' : 'VIEW PERFORMANCE LEDGER'}</span>
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>

        {hasResolvedCalls ? (
          /* Authoritative Resolved Records */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {authoritativeEntries.map((entry) => {
              const ca = entry.contract_address?.trim() || '';
              const isCopied = ca && copiedCa === ca;
              const shortCa = ca ? truncateAddress(ca) : 'Unavailable';
              const callDate = formatLedgerDate(entry.closed_at) || formatLedgerDate(entry.posted_at);
              const entryMc = formatMarketCap(entry.entry_price);
              const peakMc = formatMarketCap(entry.exit_price);
              const hasMultiplier =
                entry.multiplier !== null &&
                entry.multiplier !== undefined &&
                String(entry.multiplier).trim() !== '';
              const formattedMult = hasMultiplier ? formatMultiplier(entry.multiplier!) : '—';
              const evidenceUrl =
                entry.proof_url?.trim() || getDexScreenerUrl(entry.chain, ca) || null;
              const tickerLabel = formatTicker(entry.ticker);

              return (
                <article
                  key={entry.id}
                  data-testid={`resolved-pipeline-card-${entry.id}`}
                  className="rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 flex flex-col justify-between overflow-hidden"
                >
                  <div>
                    <div className="px-5 py-2.5 bg-canvas border-b border-default flex items-center justify-between gap-2 text-xs font-semibold">
                      <span className="text-text-secondary font-mono text-[11px] truncate">
                        {callDate ? `Closed: ${callDate}` : 'Timestamp unavailable'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="px-2 py-0.5 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                          RESOLVED
                        </span>
                        <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-[0.05em]">
                          {formatChainLabel(entry.chain)}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="font-sans text-base sm:text-lg font-extrabold text-text-primary leading-tight truncate">
                            {entry.name || tickerLabel}
                          </h3>
                          <div className="font-mono text-sm text-mint-400 font-bold mt-0.5">
                            {tickerLabel}
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="inline-flex items-center gap-1 px-2.5 py-1 rounded-badge bg-mint-900/40 border border-mint-700 text-mint-300 font-sans text-base font-black tnum">
                            <span>{formattedMult}</span>
                          </div>
                          <div className="font-sans text-[10px] text-text-secondary font-bold uppercase mt-1 tracking-wider">
                            {entry.valuation_kind === 'PEAK' ? 'PEAK MULTIPLE' : 'MULTIPLE'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-input bg-graphite-850 font-mono text-xs">
                        <span className="text-text-secondary text-[11px] uppercase font-bold shrink-0">
                          CA:
                        </span>
                        <span className="text-text-primary font-medium truncate tnum">{shortCa}</span>
                        {ca ? (
                          <button
                            type="button"
                            onClick={(e) => handleCopyCa(ca, e)}
                            className="text-mint-400 hover:text-mint-300 font-sans text-[11px] font-bold uppercase inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors rounded tl-focus-ring"
                            title="Copy Contract Address"
                            aria-label={`Copy ${tickerLabel} contract address`}
                          >
                            {copyFailedCa === ca ? (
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
                        ) : (
                          <span className="text-text-tertiary text-[11px]">—</span>
                        )}
                      </div>

                      <div className="text-[11px] font-mono text-text-secondary">
                        {entry.tp_sl_outcome
                          ? entry.tp_sl_outcome
                          : entry.outcome === 'PROFIT'
                            ? 'Outcome: Profitable close'
                            : entry.outcome === 'LOSS'
                              ? 'Outcome: Loss / SL close'
                              : 'TP / SL outcome not recorded'}
                      </div>

                      {entry.notes ? (
                        <p className="font-sans text-xs text-text-secondary leading-relaxed line-clamp-3 min-h-[3.5rem]">
                          {entry.notes}
                        </p>
                      ) : (
                        <p className="font-sans text-xs text-text-tertiary leading-relaxed min-h-[3.5rem]">
                          No call summary recorded on this ledger entry.
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="px-5 pb-5 space-y-3">
                    <div className="bg-graphite-850 rounded-input divide-y divide-border-subtle font-sans text-xs">
                      <div className="px-3.5 py-2.5 flex items-center justify-between">
                        <span className="text-text-secondary font-medium">ENTRY VALUATION</span>
                        <span className="text-text-primary font-bold tnum">{entryMc}</span>
                      </div>
                      <div className="px-3.5 py-2.5 flex items-center justify-between">
                        <span className="text-text-secondary font-medium">PEAK VALUATION</span>
                        <span className="text-mint-400 font-black tnum">{peakMc}</span>
                      </div>
                      <div className="px-3.5 py-2.5 flex items-center justify-between">
                        <span className="text-text-secondary font-medium">RECORDED MULTIPLE</span>
                        <span className="text-mint-400 font-extrabold tnum">{formattedMult}</span>
                      </div>
                    </div>

                    <p className="font-mono text-[10px] text-text-secondary text-center">
                      Peak valuation, not realised P&amp;L.
                    </p>

                    {evidenceUrl ? (
                      <a
                        href={evidenceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-10 px-4 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-medium uppercase inline-flex items-center justify-center gap-1.5 transition-colors tl-focus-ring"
                      >
                        <span>VIEW SOURCE / EVIDENCE</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-mint-400" />
                      </a>
                    ) : (
                      <div className="w-full h-10 px-4 rounded-input bg-graphite-850 border border-default text-text-tertiary font-mono text-xs inline-flex items-center justify-center">
                        Source link unavailable
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          /* Illustrative Preview Cards (State B + State C: Ledger Awaiting Publication) */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 items-stretch">
            {ILLUSTRATIVE_PIPELINE_EXAMPLES.map((token) => {
              const isCopied = copiedCa === token.contractAddress;
              const shortCa = `${token.contractAddress.slice(0, 6)}...${token.contractAddress.slice(-4)}`;

              return (
                <article
                  key={token.id}
                  data-testid={`illustrative-pipeline-card-${token.id}`}
                  className="rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong transition-colors duration-150 flex flex-col justify-between overflow-hidden group"
                >
                  <div>
                    {/* Top Header Strip: Illustrative Status + Chain */}
                    <div className="px-4 sm:px-5 py-2.5 bg-canvas border-b border-default flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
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
        )}

        {/* Disclosure Note */}
        <div className="rounded-card bg-surface border border-default p-5 flex items-start gap-3">
          <AlertCircle className="w-4 h-4 text-text-secondary shrink-0 mt-0.5" />
          <p className="font-sans text-xs text-text-secondary leading-relaxed">
            {hasResolvedCalls ? (
              <>
                <strong className="text-text-primary">PERFORMANCE DISCLOSURE:</strong> Peak
                valuation reflects the highest recorded valuation following the research call and is
                not realised P&amp;L. Actual investor returns depend on individual trade timing,
                execution, slippage, liquidity, and risk management.
              </>
            ) : (
              <>
                <strong className="text-text-primary">HISTORICAL RECONCILIATION NOTICE:</strong>{' '}
                Historical audit confirmed $LITY, $BC400, $WATER, and $AZUKI existed only in
                pre-launch seed examples without authoritative closed outcomes, timestamps, or
                sourceSubmissionId provenance. They remain illustrative preview examples, not live
                results, and are excluded from resolved performance ledger counts. Peak valuation,
                not realised P&amp;L.
              </>
            )}
          </p>
        </div>
      </div>
    </section>
  );
};
