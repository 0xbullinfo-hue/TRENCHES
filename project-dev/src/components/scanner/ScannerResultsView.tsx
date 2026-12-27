'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Info,
  RefreshCw,
  ShieldX,
} from 'lucide-react';
import type {
  PublicScanReportOkResponse,
  PublicScanReportResponse,
  PublicTradeDecision,
} from '@/lib/scanner/public-report-types';
import {
  SCANNER_CHAIN_SPECS,
  type ScanAmbiguousResponse,
  type ScanErrorResponse,
  type ScannerChain,
} from '@/lib/scanner/types';
import { validateScannerInput } from '@/lib/scanner/input';
import { formatUsd } from '@/lib/scanner/metric-presentation';
import { TrenchScannerCard } from './TrenchScannerCard';
import { ScanReportHeader, type CopyFeedbackState } from './ScanReportHeader';
import { ScanDecisionSignals } from './ScanDecisionSignals';
import { ScanMetricGrids } from './ScanMetricGrids';

type ViewState =
  | { kind: 'idle' }
  | { kind: 'loading'; requestKey: string }
  | { kind: 'ok'; data: PublicScanReportOkResponse }
  | { kind: 'ambiguous'; data: ScanAmbiguousResponse }
  | { kind: 'error'; data: ScanErrorResponse; httpStatus: number | null };

function resolveTradeDecisionFallback(report: PublicScanReportOkResponse): PublicTradeDecision {
  if (report.decision) return report.decision;

  const { assessment, liquidity, holders } = report;
  const counts = assessment.counts;
  const total = counts.pass + counts.warn + counts.fail + counts.unavailable;

  if (
    assessment.criticalAlerts.length > 0 ||
    assessment.classification === 'CRITICAL' ||
    assessment.classification === 'HIGH'
  ) {
    const alert = assessment.criticalAlerts[0];
    const fail = assessment.keyFindings.find((f) => f.status === 'FAIL');
    return {
      verdict: 'AVOID THIS TOKEN',
      explanation:
        'High-severity risk indicators detected across contract, trading, or liquidity checks.',
      primaryReason: alert
        ? `${alert.title}: ${alert.whatDetected}`
        : fail
          ? `${fail.title}: ${fail.summary}`
          : 'Elevated risk classification detected.',
      riskSummary: `${counts.fail} failed and ${counts.warn} warning checks flagged.`,
      confidence: assessment.confidence,
      completeness: assessment.completeness,
    };
  }

  if (
    assessment.classification === 'UNVERIFIED' ||
    assessment.score === null ||
    assessment.completeness !== 'complete' ||
    assessment.confidence === 'LOW' ||
    liquidity.poolConsistency === 'discrepancy_detected' ||
    liquidity.poolConsistency === 'stale_data' ||
    liquidity.liquidityUsd === null ||
    liquidity.liquidityUsd <= 0 ||
    liquidity.marketCapUsd === null ||
    liquidity.marketCapUsd <= 0
  ) {
    return {
      verdict: 'INSUFFICIENT DATA',
      explanation:
        'Available on-chain and market evidence is incomplete or conflicting, so a reliable trade verdict cannot be issued.',
      primaryReason:
        assessment.providerNotice ??
        (assessment.unavailableAreas[0]
          ? `${assessment.unavailableAreas[0].title}: ${assessment.unavailableAreas[0].reason}`
          : 'Required verification data is missing.'),
      riskSummary: `${counts.unavailable} of ${total} checks unavailable (${counts.fail} failed, ${counts.warn} warnings). Missing data does not indicate safety.`,
      confidence: assessment.confidence,
      completeness: assessment.completeness,
    };
  }

  if (
    assessment.classification === 'LOW RISK' &&
    assessment.confidence === 'HIGH' &&
    counts.fail === 0 &&
    liquidity.lpLockedPct !== null &&
    holders.top10ConcentrationPct !== null
  ) {
    return {
      verdict: 'TRADEABLE',
      explanation:
        'Verified contract, liquidity, and distribution checks passed without high-severity flags. This does not guarantee safety or future returns.',
      primaryReason: `Contract controls and primary liquidity passed across ${counts.pass} checks.`,
      riskSummary: `${counts.pass} passed, ${counts.warn} warning${counts.warn === 1 ? '' : 's'}, 0 failed.`,
      confidence: assessment.confidence,
      completeness: assessment.completeness,
    };
  }

  return {
    verdict: 'PROCEED WITH CAUTION',
    explanation:
      'Moderate risk signals or partial metric coverage were observed. Review flagged metrics carefully before trading.',
    primaryReason:
      assessment.keyFindings[0]?.summary ?? 'Moderate risk signals require careful review.',
    riskSummary: `${counts.pass} passed, ${counts.warn} warning${counts.warn === 1 ? '' : 's'}, ${counts.fail} failed.`,
    confidence: assessment.confidence,
    completeness: assessment.completeness,
  };
}

function errorHeading(code: ScanErrorResponse['status']): string {
  switch (code) {
    case 'invalid_input':
      return 'Invalid Contract Address or URL';
    case 'unsupported_chain':
      return 'Unsupported Blockchain Network';
    case 'no_match':
      return 'No Matching Token Found';
    case 'rate_limited':
      return 'Scan Rate Limit Reached';
    case 'malformed_upstream':
      return 'Unexpected Provider Response';
    default:
      return 'Scan Temporarily Unavailable';
  }
}

export const ScannerResultsView: React.FC = () => {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawCa = searchParams.get('ca')?.trim() ?? '';
  const rawChainParam = searchParams.get('chain')?.trim().toUpperCase() ?? '';
  const validInitialChain: ScannerChain | '' =
    rawChainParam === 'SOLANA' ||
    rawChainParam === 'ETHEREUM' ||
    rawChainParam === 'BSC' ||
    rawChainParam === 'BASE'
      ? rawChainParam
      : '';

  const [state, setState] = useState<ViewState>({ kind: 'idle' });
  const [copyState, setCopyState] = useState<CopyFeedbackState>('idle');
  const [nonce, setNonce] = useState(0);
  const latestRequestIdRef = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const requestId = ++latestRequestIdRef.current;

    if (!rawCa) {
      queueMicrotask(() => {
        if (!cancelled && requestId === latestRequestIdRef.current) {
          setState({ kind: 'idle' });
          setCopyState('idle');
        }
      });
      return () => {
        cancelled = true;
      };
    }

    const controller = new AbortController();
    const isCurrent = () =>
      !cancelled && !controller.signal.aborted && requestId === latestRequestIdRef.current;

    const executeScan = async () => {
      await Promise.resolve();
      if (!isCurrent()) return;

      const validated = validateScannerInput(rawCa, rawChainParam || undefined);
      if (!validated.ok) {
        if (isCurrent()) {
          setState({
            kind: 'error',
            httpStatus: 400,
            data: {
              ok: false,
              status: validated.code,
              error: validated.error,
            },
          });
        }
        return;
      }

      const requestKey = `${rawChainParam}::${rawCa}::${nonce}::${requestId}`;
      setState({ kind: 'loading', requestKey });
      setCopyState('idle');

      const query = new URLSearchParams();
      query.set('ca', rawCa);
      if (rawChainParam) query.set('chain', rawChainParam);

      try {
        const res = await fetch(`/api/scan/report?${query.toString()}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });

        let json: PublicScanReportResponse | null = null;
        try {
          json = (await res.json()) as PublicScanReportResponse;
        } catch {
          json = null;
        }

        if (!isCurrent()) return;

        if (!json) {
          setState({
            kind: 'error',
            httpStatus: res.status,
            data: {
              ok: false,
              status: 'provider_unavailable',
              error: 'Unable to parse scan response right now. Please try again shortly.',
            },
          });
          return;
        }

        if (!json.ok) {
          setState({
            kind: 'error',
            httpStatus: res.status,
            data: json,
          });
          return;
        }

        if (json.status === 'ambiguous') {
          setState({ kind: 'ambiguous', data: json });
          return;
        }

        setState({ kind: 'ok', data: json });
      } catch (err) {
        if (cancelled || requestId !== latestRequestIdRef.current) return;
        const isAbort =
          (err as { name?: string })?.name === 'AbortError' || controller.signal.aborted;
        setState({
          kind: 'error',
          httpStatus: null,
          data: {
            ok: false,
            status: 'provider_unavailable',
            error: isAbort
              ? 'Scan request was interrupted. Please try again.'
              : 'Network error while requesting scan report. Please check your connection and try again.',
          },
        });
      }
    };

    void executeScan();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [rawCa, rawChainParam, nonce]);

  const handleCardSubmit = (ca: string, chain: ScannerChain | null) => {
    const params = new URLSearchParams();
    params.set('ca', ca);
    if (chain) params.set('chain', chain);
    const nextUrl = `/scanner?${params.toString()}`;
    const sameTarget = ca === rawCa && (chain ?? '') === rawChainParam;
    if (sameTarget) {
      setNonce((n) => n + 1);
    } else {
      router.push(nextUrl);
    }
  };

  const handleClearInput = () => {
    latestRequestIdRef.current += 1;
    setCopyState('idle');
    setState({ kind: 'idle' });
    if (rawCa || rawChainParam) {
      router.replace('/scanner');
    }
  };

  const handlePickCandidate = (address: string, chain: ScannerChain) => {
    const params = new URLSearchParams();
    params.set('ca', address);
    params.set('chain', chain);
    router.push(`/scanner?${params.toString()}`);
  };

  const handleCopyCa = async (address: string) => {
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        setCopyState('error');
      } else {
        await navigator.clipboard.writeText(address);
        setCopyState('copied');
      }
    } catch {
      setCopyState('error');
    }
    copyTimerRef.current = setTimeout(() => {
      setCopyState('idle');
    }, 2000);
  };

  const retryScan = () => setNonce((n) => n + 1);

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Page Title */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-1.5">
          <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400">
            TRENCHLABS RESEARCH
          </span>
          <h1 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary">
            CA ANALYST
          </h1>
          <p className="font-sans text-sm text-text-secondary max-w-2xl leading-relaxed">
            Read-only contract, liquidity, holder, and trading-risk analysis across Solana, Ethereum, BNB Chain, and Base. Free public access without sign-in.
          </p>
        </div>

        <div className="flex items-center gap-2 font-mono text-[10px] font-medium uppercase tracking-[0.07em] text-text-tertiary lg:pt-1 shrink-0">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-mint-400 shrink-0" aria-hidden="true" />
          <span>Public Research</span>
        </div>
      </div>

      {/* Scanner Input Card */}
      <TrenchScannerCard
        variant="compact"
        initialCa={rawCa}
        initialChain={validInitialChain}
        loading={state.kind === 'loading'}
        onScanSubmit={handleCardSubmit}
        onClearInput={handleClearInput}
      />

      {/* IDLE */}
      {state.kind === 'idle' && (
        <section
          aria-label="Scanner usage guide"
          className="rounded-card bg-surface border border-default p-6 sm:p-8 space-y-5"
        >
          <div>
            <h2 className="font-sans text-lg font-bold text-text-primary">
              Supported Inputs &amp; Networks
            </h2>
            <p className="font-sans text-sm text-text-secondary mt-1">
              Paste a token contract address or HTTPS DexScreener pair/token link above to generate a live on-chain research report.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-input bg-graphite-850 border border-default space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase text-mint-400">
                Solana Mint
              </div>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                Case-sensitive Base58 mint address (32–44 characters). Checked automatically on Solana.
              </p>
            </div>
            <div className="p-4 rounded-input bg-graphite-850 border border-default space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase text-mint-400">
                EVM Contract (0x)
              </div>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                42-character hexadecimal address for Ethereum, BNB Chain, or Base. Select a chain manually if deployed on multiple networks.
              </p>
            </div>
            <div className="p-4 rounded-input bg-graphite-850 border border-default space-y-1.5">
              <div className="font-mono text-[11px] font-semibold uppercase text-mint-400">
                DexScreener URL
              </div>
              <p className="font-sans text-xs text-text-secondary leading-relaxed">
                HTTPS pair or token link on dexscreener.com for Solana, Ethereum, BNB Chain, or Base.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* LOADING */}
      {state.kind === 'loading' && (
        <section
          role="status"
          aria-live="polite"
          data-testid="scanner-loading"
          className="rounded-card bg-surface border border-default p-6 sm:p-8 space-y-4"
        >
          <div className="font-sans text-sm font-semibold text-mint-400">
            Running live on-chain research checks...
          </div>
          <p className="font-sans text-xs text-text-secondary">
            Resolving market pair, verifying contract security indicators, and compiling holder and liquidity evidence.
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-16 rounded-input bg-graphite-850 border border-default"
                aria-hidden="true"
              />
            ))}
          </div>
        </section>
      )}

      {/* AMBIGUOUS EVM */}
      {state.kind === 'ambiguous' && (
        <section
          data-testid="scanner-ambiguous"
          aria-label="Select blockchain network"
          className="rounded-card bg-surface border border-status-warning/60 p-6 sm:p-8 space-y-5"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-status-warning shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="font-sans text-lg font-bold text-text-primary">
                Multiple Networks Found
              </h2>
              <p className="font-sans text-sm text-text-secondary mt-1">
                This address has active liquidity pairs on more than one supported network. Choose which blockchain to analyze:
              </p>
              <p className="font-mono text-xs text-text-tertiary mt-1.5 break-all">
                {state.data.address}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {state.data.candidates.map((cand) => {
              const spec = SCANNER_CHAIN_SPECS[cand.chain];
              return (
                <div
                  key={`${cand.chain}-${cand.pairAddress}`}
                  className="p-4 rounded-input bg-graphite-850 border border-default flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="font-sans text-sm font-bold text-text-primary">
                      {spec?.label ?? cand.chain}
                    </div>
                    <div className="font-mono text-xs text-text-secondary">
                      {cand.baseSymbol ?? 'Token'} / {cand.quoteSymbol ?? 'Quote'}
                    </div>
                    <div className="font-sans text-xs text-text-tertiary">
                      Liquidity:{' '}
                      <span className="font-mono text-text-primary">{formatUsd(cand.liquidityUsd)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`scanner-pick-${cand.chain}`}
                    onClick={() => handlePickCandidate(state.data.address, cand.chain)}
                    className="h-10 px-4 rounded-input bg-mint-400 hover:bg-mint-500 text-text-inverse font-sans font-semibold text-xs uppercase tracking-wide cursor-pointer tl-focus-ring"
                  >
                    Scan on {spec?.label ?? cand.chain}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ERROR */}
      {state.kind === 'error' && (
        <section
          role="alert"
          data-testid="scanner-error"
          className="rounded-card bg-surface border border-status-error/60 p-6 sm:p-8 space-y-4"
        >
          <div className="flex items-start gap-3">
            <ShieldX className="w-5 h-5 text-status-error shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1.5 min-w-0">
              <h2 className="font-sans text-lg font-bold text-text-primary">
                {errorHeading(state.data.status)}
              </h2>
              <p className="font-sans text-sm text-text-secondary">{state.data.error}</p>
              {state.data.status === 'rate_limited' && state.data.retryAfter && (
                <p className="font-mono text-xs text-status-warning">
                  Please wait approximately {state.data.retryAfter} seconds before trying again.
                </p>
              )}
            </div>
          </div>

          {(state.data.status === 'provider_unavailable' ||
            state.data.status === 'rate_limited' ||
            state.data.status === 'malformed_upstream') && (
            <div>
              <button
                type="button"
                onClick={retryScan}
                className="inline-flex items-center gap-2 h-10 px-4 rounded-input bg-transparent border border-accent text-mint-400 hover:bg-mint-900/40 font-sans font-semibold text-xs uppercase tracking-wide cursor-pointer tl-focus-ring"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Try Again</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* REPORT */}
      {state.kind === 'ok' && (() => {
        const report = state.data;
        const decision = resolveTradeDecisionFallback(report);

        return (
          <div
            data-testid="scanner-report"
            className="rounded-card bg-surface border border-default divide-y divide-default overflow-hidden"
          >
            <ScanReportHeader
              report={report}
              decision={decision}
              copyState={copyState}
              onCopyCa={handleCopyCa}
              onRetry={retryScan}
            />

            <ScanDecisionSignals
              report={report}
              explanation={decision.explanation}
            />

            <ScanMetricGrids report={report} />

            {/* Research Notice Footer */}
            <div className="px-5 sm:px-6 py-4 flex items-start gap-2.5 text-xs sm:text-sm text-text-secondary leading-relaxed">
              <Info className="w-4 h-4 shrink-0 text-mint-400 mt-0.5" aria-hidden="true" />
              <p data-testid="scanner-disclaimer">{report.assessment.disclaimer}</p>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
