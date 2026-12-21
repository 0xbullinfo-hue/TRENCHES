'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  Info,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  XCircle,
} from 'lucide-react';
import type {
  PublicDecisionSignal,
  PublicDecisionSignalTone,
  PublicScanReportOkResponse,
  PublicScanReportResponse,
  PublicTradeDecision,
  TradeDecisionVerdict,
} from '@/lib/scanner/public-report-types';
import {
  SCANNER_CHAIN_SPECS,
  type ScanAmbiguousResponse,
  type ScanErrorResponse,
  type ScannerChain,
} from '@/lib/scanner/types';
import { validateScannerInput } from '@/lib/scanner/input';
import { TrenchScannerCard } from './TrenchScannerCard';

type ViewState =
  | { kind: 'idle' }
  | { kind: 'loading'; requestKey: string }
  | { kind: 'ok'; data: PublicScanReportOkResponse }
  | { kind: 'ambiguous'; data: ScanAmbiguousResponse }
  | { kind: 'error'; data: ScanErrorResponse; httpStatus: number | null };

function formatUsd(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'UNAVAILABLE';
  if (value === 0) return '$0.00';
  if (value < 0.01) return `$${value.toPrecision(4)}`;
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(2)}K`;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'UNAVAILABLE';
  return `${value.toFixed(2)}%`;
}

function formatCount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return 'UNAVAILABLE';
  return Math.round(value).toLocaleString('en-US');
}

function formatAge(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return 'UNAVAILABLE';
  if (seconds < 3600) {
    const mins = Math.max(1, Math.floor(seconds / 60));
    return `${mins} min${mins === 1 ? '' : 's'}`;
  }
  if (seconds < 86_400) {
    const hrs = Math.floor(seconds / 3600);
    return `${hrs} hr${hrs === 1 ? '' : 's'}`;
  }
  const days = Math.floor(seconds / 86_400);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'}`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} mo${months === 1 ? '' : 's'}`;
  const years = (days / 365).toFixed(1);
  return `${years} yrs`;
}

function formatScanTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'UNAVAILABLE';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function verdictStyles(verdict: TradeDecisionVerdict): {
  badge: string;
  border: string;
  accentText: string;
} {
  switch (verdict) {
    case 'TRADEABLE':
      return {
        badge: 'bg-mint-900/40 border-accent text-status-success',
        border: 'border-mint-700/70',
        accentText: 'text-status-success',
      };
    case 'PROCEED WITH CAUTION':
      return {
        badge: 'bg-graphite-850 border-status-warning/60 text-status-warning',
        border: 'border-status-warning/60',
        accentText: 'text-status-warning',
      };
    case 'AVOID THIS TOKEN':
      return {
        badge: 'bg-graphite-850 border-status-error text-status-error',
        border: 'border-status-error/70',
        accentText: 'text-status-error',
      };
    default:
      return {
        badge: 'bg-graphite-850 border-strong text-text-secondary',
        border: 'border-strong',
        accentText: 'text-text-secondary',
      };
  }
}

function VerdictIcon({ verdict }: { verdict: TradeDecisionVerdict }) {
  switch (verdict) {
    case 'TRADEABLE':
      return <ShieldCheck className="w-5 h-5 shrink-0" aria-hidden="true" />;
    case 'PROCEED WITH CAUTION':
      return <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />;
    case 'AVOID THIS TOKEN':
      return <ShieldAlert className="w-5 h-5 shrink-0" aria-hidden="true" />;
    default:
      return <HelpCircle className="w-5 h-5 shrink-0" aria-hidden="true" />;
  }
}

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

function signalBadgeClasses(tone: PublicDecisionSignalTone): string {
  switch (tone) {
    case 'RISK':
      return 'bg-graphite-850 border-status-error/70 text-status-error';
    case 'WARNING':
      return 'bg-graphite-850 border-status-warning/60 text-status-warning';
    case 'PASS':
      return 'bg-mint-900/40 border-mint-700 text-status-success';
    default:
      return 'bg-graphite-850 border-default text-text-secondary';
  }
}

function SignalIcon({ tone }: { tone: PublicDecisionSignalTone }) {
  switch (tone) {
    case 'RISK':
      return <XCircle className="w-3.5 h-3.5 shrink-0 text-status-error" aria-hidden="true" />;
    case 'WARNING':
      return <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-status-warning" aria-hidden="true" />;
    case 'PASS':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-status-success" aria-hidden="true" />;
    default:
      return <Info className="w-3.5 h-3.5 shrink-0 text-text-secondary" aria-hidden="true" />;
  }
}

function resolveDecisionSignals(decision: PublicTradeDecision): PublicDecisionSignal[] {
  if (decision.signals && decision.signals.length > 0) {
    return decision.signals;
  }
  const items: PublicDecisionSignal[] = [];
  if (decision.primaryReason) {
    items.push({
      tone:
        decision.verdict === 'AVOID THIS TOKEN'
          ? 'RISK'
          : decision.verdict === 'TRADEABLE'
            ? 'PASS'
            : 'WARNING',
      label: decision.primaryReason,
    });
  }
  if (decision.riskSummary) {
    items.push({
      tone: decision.verdict === 'TRADEABLE' ? 'PASS' : 'INFO',
      label: decision.riskSummary,
    });
  }
  return items;
}

function MetricTile({
  label,
  value,
  sub,
  testId,
}: {
  label: string;
  value: string;
  sub?: string;
  testId?: string;
}) {
  const isUnavailable = value === 'UNAVAILABLE';
  return (
    <div className="p-3.5 rounded-input bg-graphite-850 border border-default min-w-0">
      <div className="font-sans text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
        {label}
      </div>
      <div
        data-testid={testId}
        className={`font-mono text-sm sm:text-base font-bold mt-1 break-words ${
          isUnavailable ? 'text-text-secondary' : 'text-text-primary'
        }`}
      >
        {value}
      </div>
      {sub && (
        <div className="font-sans text-[11px] text-text-tertiary mt-0.5 leading-snug">{sub}</div>
      )}
    </div>
  );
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
  const [copiedCa, setCopiedCa] = useState(false);
  const [nonce, setNonce] = useState(0);
  const latestRequestIdRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const requestId = ++latestRequestIdRef.current;

    if (!rawCa) {
      queueMicrotask(() => {
        if (!cancelled && requestId === latestRequestIdRef.current) {
          setState({ kind: 'idle' });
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
        // Ignore cleanup/supersession cancellations from React StrictMode or newer scans.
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

  const handlePickCandidate = (address: string, chain: ScannerChain) => {
    const params = new URLSearchParams();
    params.set('ca', address);
    params.set('chain', chain);
    router.push(`/scanner?${params.toString()}`);
  };

  const handleCopyCa = async (address: string) => {
    try {
      await navigator.clipboard?.writeText(address);
      setCopiedCa(true);
      setTimeout(() => setCopiedCa(false), 1800);
    } catch {
      setCopiedCa(false);
    }
  };

  const retryScan = () => setNonce((n) => n + 1);

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      {/* Page Title */}
      <div className="space-y-1.5">
        <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400">
          TRENCHLABS RESEARCH
        </span>
        <h1 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary">
          CA SECURITY SCANNER
        </h1>
        <p className="font-sans text-sm text-text-secondary max-w-2xl">
          Read-only contract, liquidity, holder, and trading-risk analysis across Solana, Ethereum, BNB Chain, and Base. No wallet or membership required.
        </p>
      </div>

      {/* Scanner Input Card */}
      <TrenchScannerCard
        variant="compact"
        initialCa={rawCa}
        initialChain={validInitialChain}
        loading={state.kind === 'loading'}
        onScanSubmit={handleCardSubmit}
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
                      Liquidity: <span className="font-mono text-text-primary">{formatUsd(cand.liquidityUsd)}</span>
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
        const { overview, assessment, holders, liquidity } = report;
        const decision = resolveTradeDecisionFallback(report);
        const decisionSignals = resolveDecisionSignals(decision);
        const style = verdictStyles(decision.verdict);

        const devHoldingsValue =
          holders.creatorState === 'verified_known'
            ? formatPct(holders.creatorConcentrationPct)
            : holders.creatorState === 'below_top_holders'
              ? holders.creatorUpperBoundPct !== null
                ? `< ${formatPct(holders.creatorUpperBoundPct)}`
                : 'Below top holders'
              : 'UNAVAILABLE';

        const devHoldingsSub =
          holders.creatorState === 'unavailable'
            ? undefined
            : holders.creatorAttribution === 'creator_or_owner_partial'
              ? 'Creator/owner only (partial)'
              : holders.creatorAttribution === 'creator_wallet_only'
                ? 'Creator wallet only (partial)'
                : holders.creatorAttribution === 'below_top_holders_estimate'
                  ? 'Creator wallet estimate'
                  : 'Single-wallet attribution';

        const bundleHoldingsValue =
          holders.bundlerHoldingPct !== null
            ? formatPct(holders.bundlerHoldingPct)
            : holders.bundlerHolderCount !== null && holders.bundlerHolderCount > 0
              ? `${holders.bundlerHolderCount} wallet${holders.bundlerHolderCount === 1 ? '' : 's'}`
              : 'UNAVAILABLE';

        const bundleHoldingsSub =
          holders.bundlerHoldingPct !== null
            ? holders.bundlerHolderCount !== null
              ? `${holders.bundlerHolderCount} bundled wallet${holders.bundlerHolderCount === 1 ? '' : 's'}`
              : undefined
            : holders.bundlerHolderCount !== null && holders.bundlerHolderCount > 0
              ? 'Holdings % unavailable'
              : undefined;

        const dexPaidValue =
          liquidity.dexPaidStatus.status === 'paid'
            ? liquidity.dexPaidStatus.approvedOrderCount !== null
              ? `Paid (${liquidity.dexPaidStatus.approvedOrderCount})`
              : 'Paid'
            : liquidity.dexPaidStatus.status === 'not_detected'
              ? 'Not Detected'
              : 'UNAVAILABLE';

        const bondedCurveValue = liquidity.bondingCurve?.label ?? 'UNAVAILABLE';
        const bondedCurveSub =
          liquidity.bondingCurve?.launchpad && liquidity.bondingCurve?.detail
            ? `${liquidity.bondingCurve.launchpad} — ${liquidity.bondingCurve.detail}`
            : liquidity.bondingCurve?.detail ?? undefined;

        const lpScopeSub =
          liquidity.lpLockedPct === null
            ? undefined
            : liquidity.lpScope === 'fallback_pool'
              ? 'Largest pool estimate'
              : liquidity.lpScope === 'primary_pool_matched'
                ? 'Primary pool'
                : undefined;

        return (
          <div
            data-testid="scanner-report"
            className={`rounded-card bg-surface border ${style.border} divide-y divide-default`}
          >
            {/* SECTION A — TRADE DECISION */}
            <section
              aria-label="Trade Decision"
              data-testid="scanner-trade-decision"
              className="p-5 sm:p-6 space-y-4"
            >
              {/* Top Row: Verdict + Token Identity (Left) | Confidence/Data/Scanned + Actions (Top Right) */}
              <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                <div className="space-y-2.5 min-w-0">
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-text-tertiary">
                    TRADE DECISION
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <div
                      data-testid="scanner-trade-verdict"
                      className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-badge border font-mono text-sm sm:text-base font-extrabold uppercase tracking-wide ${style.badge}`}
                    >
                      <VerdictIcon verdict={decision.verdict} />
                      <span>{decision.verdict}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-0.5">
                    {overview.symbol && (
                      <span
                        data-testid="scanner-token-ticker"
                        className="font-mono text-base sm:text-lg font-extrabold text-mint-400 tracking-tight"
                      >
                        ${overview.symbol}
                      </span>
                    )}
                    <span className="font-sans text-base sm:text-lg font-semibold text-text-primary break-words">
                      {overview.name ?? 'Unknown Token'}
                    </span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-badge bg-graphite-850 border border-default font-mono text-[11px] font-semibold uppercase text-text-secondary">
                      {overview.chainLabel}
                    </span>
                    <span
                      className="font-mono text-xs text-text-secondary"
                      title={overview.contractAddress}
                    >
                      <span className="sm:hidden">
                        {overview.contractAddress.length > 18
                          ? `${overview.contractAddress.slice(0, 8)}…${overview.contractAddress.slice(-6)}`
                          : overview.contractAddress}
                      </span>
                      <span className="hidden sm:inline break-all">
                        {overview.contractAddress}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCa(overview.contractAddress)}
                      className="inline-flex items-center gap-1 h-7 px-2 rounded-input bg-graphite-850 border border-default hover:bg-elevated font-mono text-[10px] font-semibold uppercase text-text-primary cursor-pointer tl-focus-ring"
                    >
                      {copiedCa ? (
                        <>
                          <Check className="w-3 h-3 text-status-success" aria-hidden="true" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>Copy CA</span>
                        </>
                      )}
                    </button>
                    <span aria-live="polite" className="sr-only">
                      {copiedCa ? 'Contract address copied to clipboard.' : ''}
                    </span>
                  </div>
                </div>

                {/* Top Right: Confidence / Data / Scanned + Quick Actions */}
                <div className="flex flex-col md:items-end gap-2.5 shrink-0">
                  <div
                    data-testid="scanner-decision-meta"
                    className="flex flex-wrap md:justify-end items-center gap-1.5 text-[11px] font-mono"
                  >
                    <span className="px-2 py-0.5 rounded-badge bg-graphite-850 border border-default text-text-primary">
                      Confidence: {decision.confidence}
                    </span>
                    <span className="px-2 py-0.5 rounded-badge bg-graphite-850 border border-default text-text-primary">
                      Data:{' '}
                      {decision.completeness === 'complete' && decision.verdict !== 'INSUFFICIENT DATA'
                        ? 'Complete'
                        : 'Partial'}
                    </span>
                    <span
                      data-testid="scanner-scan-timestamp"
                      className="px-2 py-0.5 rounded-badge bg-graphite-850 border border-default text-text-secondary"
                    >
                      Scanned: {formatScanTimestamp(report.scannedAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap md:justify-end items-center gap-2">
                    {overview.primaryPairUrl && (
                      <a
                        href={overview.primaryPairUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-input bg-transparent border border-default hover:border-strong text-text-secondary hover:text-text-primary font-mono text-[11px] font-semibold uppercase tracking-wide tl-focus-ring"
                      >
                        <span>DexScreener</span>
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={retryScan}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-input bg-graphite-850 border border-default hover:bg-elevated hover:border-strong text-[11px] font-mono font-semibold uppercase text-text-primary cursor-pointer tl-focus-ring"
                    >
                      <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Re-Scan</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Concise Direct Signals — matched to Token Metrics grid layout */}
              <div className="pt-4 border-t border-default/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400">
                    DECISION SIGNALS
                  </h3>
                  <p
                    data-testid="scanner-decision-explanation"
                    className="font-sans text-xs sm:text-sm font-medium text-text-secondary"
                  >
                    {decision.explanation}
                  </p>
                </div>

                <div
                  data-testid="scanner-decision-signals"
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  {decisionSignals.map((sig, idx) => (
                    <div
                      key={`${sig.tone}-${idx}`}
                      className="p-3.5 rounded-input bg-graphite-850 border border-default min-w-0 space-y-2"
                    >
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border font-mono text-[10px] font-bold uppercase tracking-wide ${signalBadgeClasses(
                          sig.tone
                        )}`}
                      >
                        <SignalIcon tone={sig.tone} />
                        <span>{sig.tone}</span>
                      </span>
                      <p className="font-sans text-xs sm:text-sm text-text-primary leading-snug break-words">
                        {sig.label}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            {/* SECTION B — TOKEN METRICS (Strictly the 13 approved metrics) */}
            <section
              aria-label="Token Metrics"
              data-testid="scanner-token-metrics"
              className="p-5 sm:p-6 space-y-6"
            >
              <h2 className="font-sans text-sm sm:text-base font-extrabold uppercase tracking-tight text-text-primary">
                Token Metrics
              </h2>

              {/* MARKET */}
              <div className="space-y-3">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400">
                  MARKET
                </h3>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <MetricTile label="Market Cap" value={formatUsd(overview.marketCapUsd)} />
                  <MetricTile
                    label="Volume"
                    value={formatUsd(overview.volume24hUsd)}
                    sub="24h trading volume"
                  />
                  <MetricTile label="Liquidity" value={formatUsd(liquidity.liquidityUsd)} />
                  <MetricTile
                    label="Liquidity / MCap"
                    value={formatPct(liquidity.liquidityToMcapRatioPct)}
                  />
                </div>
              </div>

              {/* TOKEN DISTRIBUTION */}
              <div className="space-y-3">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400">
                  TOKEN DISTRIBUTION
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                  <MetricTile label="Total Holders" value={formatCount(holders.totalHolders)} />
                  <MetricTile label="Largest Holder" value={formatPct(holders.largestHolderPct)} />
                  <MetricTile
                    label="Top 10 Concentration"
                    value={formatPct(holders.top10ConcentrationPct)}
                  />
                  <MetricTile label="Dev Holdings" value={devHoldingsValue} sub={devHoldingsSub} />
                  <MetricTile
                    label="Bundle Wallet Holdings"
                    value={bundleHoldingsValue}
                    sub={bundleHoldingsSub}
                  />
                </div>
              </div>

              {/* LAUNCH & LIQUIDITY STATUS */}
              <div className="space-y-3">
                <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-mint-400">
                  LAUNCH &amp; LIQUIDITY STATUS
                </h3>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <MetricTile
                    label="Launch / Pair Age"
                    value={formatAge(overview.pairAgeSeconds)}
                  />
                  <MetricTile
                    label="Bonded Curve Status"
                    value={bondedCurveValue}
                    sub={bondedCurveSub}
                  />
                  <MetricTile
                    label="Paid DexScreener Status"
                    value={dexPaidValue}
                    testId="scanner-dex-paid-status"
                  />
                  <MetricTile
                    label="LP Locked / Burned"
                    value={formatPct(liquidity.lpLockedPct)}
                    sub={lpScopeSub}
                  />
                </div>
              </div>
            </section>

            {/* Readable Research Notice Footer */}
            <div className="px-5 sm:px-6 py-4 flex items-start gap-2.5 text-xs sm:text-sm text-text-secondary leading-relaxed">
              <Info className="w-4 h-4 shrink-0 text-mint-400 mt-0.5" aria-hidden="true" />
              <p data-testid="scanner-disclaimer">{assessment.disclaimer}</p>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
