'use client';

import React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  PublicRugCheckAssessment,
  PublicScanReportOkResponse,
  PublicTradeDecision,
  TradeDecisionVerdict,
} from '@/lib/scanner/public-report-types';
import {
  buildValidatedExternalLinks,
  truncateScannerAddress,
} from '@/lib/scanner/external-links';
import type { RiskClassificationBand, RugCheckRating, RugCheckScoreStatus } from '@/lib/scanner/types';

export type CopyFeedbackState = 'idle' | 'copied' | 'error';

export function formatScanTimestamp(iso: string): string {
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

function verdictPresentation(verdict: TradeDecisionVerdict): {
  badge: string;
  leftAccent: string;
  scoreBadge: string;
} {
  switch (verdict) {
    case 'TRADEABLE':
      return {
        badge: 'bg-mint-900/40 border-accent text-status-success',
        leftAccent: 'border-l-[3px] border-l-status-success',
        scoreBadge: 'bg-mint-900/40 border-accent text-status-success',
      };
    case 'PROCEED WITH CAUTION':
      return {
        badge: 'bg-graphite-850 border-status-warning/60 text-status-warning',
        leftAccent: 'border-l-[3px] border-l-status-warning',
        scoreBadge: 'bg-graphite-850 border-status-warning/60 text-status-warning',
      };
    case 'AVOID THIS TOKEN':
      return {
        badge: 'bg-graphite-850 border-status-error/80 text-status-error',
        leftAccent: 'border-l-[3px] border-l-status-error',
        scoreBadge: 'bg-graphite-850 border-status-error/70 text-status-error',
      };
    default:
      return {
        badge: 'bg-graphite-850 border-strong text-text-secondary',
        leftAccent: 'border-l-[3px] border-l-strong',
        scoreBadge: 'bg-graphite-850 border-strong text-text-secondary',
      };
  }
}

function VerdictIcon({ verdict }: { verdict: TradeDecisionVerdict }) {
  switch (verdict) {
    case 'TRADEABLE':
      return <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'PROCEED WITH CAUTION':
      return <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    case 'AVOID THIS TOKEN':
      return <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
    default:
      return <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />;
  }
}

function rugCheckRatingBadgeClasses(rating: RugCheckRating): string {
  switch (rating) {
    case 'GOOD':
      return 'bg-mint-900/40 border-mint-700 text-status-success';
    case 'FAIR':
      return 'bg-graphite-850 border-status-warning/60 text-status-warning';
    case 'RUG':
      return 'bg-graphite-850 border-status-error/70 text-status-error';
  }
}

function RugCheckRatingIcon({ rating }: { rating: RugCheckRating }) {
  switch (rating) {
    case 'GOOD':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-status-success" aria-hidden="true" />;
    case 'FAIR':
      return <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-status-warning" aria-hidden="true" />;
    case 'RUG':
      return <XCircle className="w-3.5 h-3.5 shrink-0 text-status-error" aria-hidden="true" />;
  }
}

type TrenchLabsAssessmentLabel = 'GOOD' | 'MEDIUM' | 'BAD' | 'UNVERIFIED';

function trenchLabsAssessmentPresentation(
  classification: RiskClassificationBand,
  hasValidScore: boolean
): {
  label: TrenchLabsAssessmentLabel;
  badgeClass: string;
} {
  if (!hasValidScore || classification === 'UNVERIFIED') {
    return {
      label: 'UNVERIFIED',
      badgeClass: 'bg-graphite-850 border-strong text-text-secondary',
    };
  }
  switch (classification) {
    case 'LOW RISK':
      return {
        label: 'GOOD',
        badgeClass: 'bg-mint-900/40 border-mint-700 text-status-success',
      };
    case 'MEDIUM':
      return {
        label: 'MEDIUM',
        badgeClass: 'bg-graphite-850 border-status-warning/60 text-status-warning',
      };
    case 'HIGH':
    case 'CRITICAL':
      return {
        label: 'BAD',
        badgeClass: 'bg-graphite-850 border-status-error/70 text-status-error',
      };
  }
}

function TrenchLabsRatingIcon({ label }: { label: TrenchLabsAssessmentLabel }) {
  switch (label) {
    case 'GOOD':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-status-success" aria-hidden="true" />;
    case 'MEDIUM':
      return <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-status-warning" aria-hidden="true" />;
    case 'BAD':
      return <XCircle className="w-3.5 h-3.5 shrink-0 text-status-error" aria-hidden="true" />;
    default:
      return <HelpCircle className="w-3.5 h-3.5 shrink-0 text-text-secondary" aria-hidden="true" />;
  }
}

export function resolvePublicRugCheck(report: PublicScanReportOkResponse): {
  rugCheckScore: number | null;
  rugCheckScoreNormalised: number | null;
  rugCheckRating: RugCheckRating | null;
  rugCheckStatus: RugCheckScoreStatus;
} {
  const rc: PublicRugCheckAssessment | undefined = report.rugCheck;
  if (
    rc &&
    rc.rugCheckStatus === 'AVAILABLE' &&
    typeof rc.rugCheckScore === 'number' &&
    Number.isFinite(rc.rugCheckScore) &&
    rc.rugCheckRating
  ) {
    return {
      rugCheckScore: rc.rugCheckScore,
      rugCheckScoreNormalised:
        typeof rc.rugCheckScoreNormalised === 'number' && Number.isFinite(rc.rugCheckScoreNormalised)
          ? rc.rugCheckScoreNormalised
          : null,
      rugCheckRating: rc.rugCheckRating,
      rugCheckStatus: 'AVAILABLE',
    };
  }
  return {
    rugCheckScore: null,
    rugCheckScoreNormalised: null,
    rugCheckRating: null,
    rugCheckStatus: rc?.rugCheckStatus === 'INVALID' ? 'INVALID' : 'UNAVAILABLE',
  };
}

export interface ScanReportHeaderProps {
  report: PublicScanReportOkResponse;
  decision: PublicTradeDecision;
  copyState: CopyFeedbackState;
  onCopyCa: (address: string) => void;
  onRetry: () => void;
}

export const ScanReportHeader: React.FC<ScanReportHeaderProps> = ({
  report,
  decision,
  copyState,
  onCopyCa,
  onRetry,
}) => {
  const { overview, assessment } = report;
  const style = verdictPresentation(decision.verdict);
  const externalLinks = buildValidatedExternalLinks({
    chain: overview.chain,
    contractAddress: overview.contractAddress,
    primaryPairUrl: overview.primaryPairUrl,
  });

  const hasValidScore =
    assessment.classificationStatus !== 'UNVERIFIED' &&
    assessment.score !== null &&
    Number.isFinite(assessment.score);

  const truncatedAddress = truncateScannerAddress(overview.contractAddress, 6, 4);
  const displaySymbol = overview.symbol
    ? overview.symbol.startsWith('$')
      ? overview.symbol
      : `$${overview.symbol}`
    : null;

  const rugCheckView = resolvePublicRugCheck(report);
  const isRugCheckAvailable =
    rugCheckView.rugCheckStatus === 'AVAILABLE' &&
    rugCheckView.rugCheckScore !== null &&
    rugCheckView.rugCheckRating !== null;
  const trenchLabsView = trenchLabsAssessmentPresentation(assessment.classification, hasValidScore);

  return (
    <section
      aria-label="Trade Decision"
      data-testid="scanner-trade-decision"
      className={`p-5 sm:p-6 space-y-4 ${style.leftAccent}`}
    >
      {/* Top Line: Kicker left + Confidence/Data/Timestamp metadata pills right */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2.5">
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">
          TRADE DECISION
        </div>
        <div
          data-testid="scanner-decision-meta"
          className="flex flex-wrap md:justify-end items-center gap-1.5 text-[10px] font-mono"
        >
          <span className="px-2 py-1 rounded-badge bg-graphite-850 border border-default text-text-secondary">
            Confidence: <strong className="text-text-primary font-semibold">{decision.confidence}</strong>
          </span>
          <span className="px-2 py-1 rounded-badge bg-graphite-850 border border-default text-text-secondary">
            Data:{' '}
            <strong className="text-text-primary font-semibold">
              {decision.completeness === 'complete' && decision.verdict !== 'INSUFFICIENT DATA'
                ? 'Complete'
                : 'Partial'}
            </strong>
          </span>
          <span
            data-testid="scanner-scan-timestamp"
            className="px-2 py-1 rounded-badge bg-graphite-850 border border-default text-text-tertiary"
          >
            Scanned: {formatScanTimestamp(report.scannedAt)}
          </span>
        </div>
      </div>

      {/* Main Row: Larger Ticker + Identity (Left) | Verdict Tag beside Explorer/DexScreener/BubbleMaps/Re-Scan (Right) */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-2 min-w-0">
          {displaySymbol && (
            <span
              data-testid="scanner-token-ticker"
              className="font-mono text-2xl sm:text-[28px] leading-none font-extrabold text-mint-400 tracking-tight"
            >
              {displaySymbol}
            </span>
          )}
          <span className="font-sans text-lg sm:text-xl font-semibold text-text-primary break-words tracking-tight">
            {overview.name ?? 'Unknown Token'}
          </span>
          <span className="inline-flex items-center self-center px-2 py-0.5 rounded-badge bg-graphite-850 border border-default font-mono text-[10px] font-semibold uppercase tracking-wide text-status-info">
            {overview.chainLabel}
          </span>

          <div
            data-testid="scanner-ca-pill"
            data-full-address={overview.contractAddress}
            className="inline-flex items-center self-center rounded-badge bg-graphite-850 border border-default max-w-full"
          >
            <span
              title={overview.contractAddress}
              aria-label={`Contract address ${overview.contractAddress}`}
              className="px-2 py-1 font-mono text-[11px] text-text-tertiary select-all"
            >
              {truncatedAddress}
            </span>
            <button
              type="button"
              data-testid="scanner-copy-ca"
              onClick={() => onCopyCa(overview.contractAddress)}
              aria-label={
                copyState === 'copied'
                  ? 'Contract address copied'
                  : copyState === 'error'
                    ? 'Copy failed, retry copying contract address'
                    : `Copy contract address ${overview.contractAddress}`
              }
              className="inline-flex items-center gap-1 h-7 px-2 border-l border-default hover:bg-elevated hover:text-text-primary font-mono text-[10px] font-semibold uppercase text-text-secondary rounded-r-badge transition-colors cursor-pointer tl-focus-ring"
            >
              {copyState === 'copied' ? (
                <>
                  <Check className="w-3 h-3 text-status-success" aria-hidden="true" />
                  <span className="text-status-success">Copied</span>
                </>
              ) : copyState === 'error' ? (
                <>
                  <AlertTriangle className="w-3 h-3 text-status-warning" aria-hidden="true" />
                  <span className="text-status-warning">Failed</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
          <span role="status" aria-live="polite" className="sr-only">
            {copyState === 'copied'
              ? 'Contract address copied to clipboard.'
              : copyState === 'error'
                ? 'Unable to copy contract address to clipboard.'
                : ''}
          </span>
        </div>

        {/* Verdict Tag (maintaining color outline) beside Explorer / DexScreener / BubbleMaps / Re-Scan */}
        <div
          data-testid="scanner-external-links"
          className="flex flex-wrap md:justify-end items-center gap-1.5 shrink-0"
        >
          <div
            data-testid="scanner-trade-verdict"
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-input border font-mono text-[10px] font-bold uppercase tracking-wide ${style.badge}`}
          >
            <VerdictIcon verdict={decision.verdict} />
            <span>{decision.verdict}</span>
          </div>

          {externalLinks.explorerUrl && externalLinks.explorerLabel && (
            <a
              href={externalLinks.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="scanner-link-explorer"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-input bg-graphite-950 border border-default hover:border-accent hover:text-mint-400 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-wide transition-colors tl-focus-ring"
            >
              <span>{externalLinks.explorerLabel}</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
          {externalLinks.dexScreenerUrl && (
            <a
              href={externalLinks.dexScreenerUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="scanner-link-dexscreener"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-input bg-graphite-950 border border-default hover:border-accent hover:text-mint-400 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-wide transition-colors tl-focus-ring"
            >
              <span>DexScreener</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
          {externalLinks.bubbleMapsUrl && (
            <a
              href={externalLinks.bubbleMapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="scanner-link-bubblemaps"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-input bg-graphite-950 border border-default hover:border-accent hover:text-mint-400 text-text-secondary font-mono text-[10px] font-semibold uppercase tracking-wide transition-colors tl-focus-ring"
            >
              <span>BubbleMaps</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
          <button
            type="button"
            data-testid="scanner-rescan-btn"
            onClick={onRetry}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-input bg-graphite-850 border border-default hover:bg-elevated hover:border-strong text-[10px] font-mono font-semibold uppercase tracking-wide text-text-primary transition-colors cursor-pointer tl-focus-ring"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            <span>Re-Scan</span>
          </button>
        </div>
      </div>

      {/* Independent RugCheck (when available) + Cleanly Aligned TRENCHLABS Assessment Tag beside Score Badge */}
      <div
        data-testid="scanner-rugcheck-assessment"
        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 sm:px-4 rounded-input bg-graphite-950 border border-default"
      >
        <div className="space-y-1 min-w-0">
          {isRugCheckAvailable && rugCheckView.rugCheckRating ? (
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">
                RUGCHECK SECURITY ASSESSMENT
              </div>
              <div>
                <span
                  data-testid="scanner-rugcheck-rating"
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-badge border font-mono text-xs font-bold uppercase tracking-wide ${rugCheckRatingBadgeClasses(
                    rugCheckView.rugCheckRating
                  )}`}
                >
                  <RugCheckRatingIcon rating={rugCheckView.rugCheckRating} />
                  <span>{rugCheckView.rugCheckRating}</span>
                </span>
              </div>
            </div>
          ) : (
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">
              TRENCHLABS ASSESSMENT
            </div>
          )}
        </div>

        <div className="shrink-0 flex flex-col sm:items-end gap-1.5">
          {isRugCheckAvailable && (
            <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">
              TRENCHLABS ASSESSMENT
            </div>
          )}
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            <span
              data-testid="scanner-trenchlabs-rating"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-badge border font-mono text-[11px] sm:text-xs font-bold uppercase tracking-wide ${trenchLabsView.badgeClass}`}
            >
              <TrenchLabsRatingIcon label={trenchLabsView.label} />
              <span>{trenchLabsView.label}</span>
            </span>
            <span
              data-testid="scanner-score-badge"
              className={`inline-flex items-center px-2.5 py-1.5 rounded-badge border font-mono text-[11px] sm:text-xs font-bold uppercase tracking-wide tnum ${style.scoreBadge}`}
            >
              {hasValidScore ? `Score: ${assessment.score}/100` : 'Score: UNVERIFIED'}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
