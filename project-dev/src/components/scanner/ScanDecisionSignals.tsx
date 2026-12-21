'use client';

import React, { useId, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { PublicScanReportOkResponse } from '@/lib/scanner/public-report-types';
import {
  buildDecisionSignalBuckets,
  type AttentionSeverity,
  type DecisionDrawerItem,
} from '@/lib/scanner/decision-signals';

function attentionBadgeClass(severity: AttentionSeverity): string {
  switch (severity) {
    case 'CRITICAL':
      return 'bg-graphite-950 border-status-error text-status-error';
    case 'FAIL':
      return 'bg-graphite-950 border-status-error/70 text-status-error';
    case 'WARN':
      return 'bg-graphite-950 border-status-warning/60 text-status-warning';
  }
}

function AttentionIcon({ severity }: { severity: AttentionSeverity }) {
  switch (severity) {
    case 'CRITICAL':
      return <ShieldAlert className="w-3.5 h-3.5 shrink-0 text-status-error" aria-hidden="true" />;
    case 'FAIL':
      return <XCircle className="w-3.5 h-3.5 shrink-0 text-status-error" aria-hidden="true" />;
    case 'WARN':
      return <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-status-warning" aria-hidden="true" />;
  }
}

function drawerStatusBadgeClass(status: DecisionDrawerItem['status']): string {
  switch (status) {
    case 'PASS':
      return 'bg-mint-900/40 border-mint-700 text-status-success';
    case 'UNAVAILABLE':
      return 'bg-graphite-950 border-default text-text-secondary';
    default:
      return 'bg-graphite-950 border-status-info/50 text-status-info';
  }
}

export interface ScanDecisionSignalsProps {
  report: PublicScanReportOkResponse;
  explanation: string;
}

export const ScanDecisionSignals: React.FC<ScanDecisionSignalsProps> = ({
  report,
  explanation,
}) => {
  const [openDrawer, setOpenDrawer] = useState<'warnings' | 'pass' | 'info' | null>(null);
  const warningsDrawerId = useId();
  const passDrawerId = useId();
  const infoDrawerId = useId();
  const warningsBtnId = useId();
  const passBtnId = useId();
  const infoBtnId = useId();

  const { attentionItems, passItems, infoItems } = buildDecisionSignalBuckets(report);
  const hasCriticalOrFail = attentionItems.some(
    (item) => item.status === 'CRITICAL' || item.status === 'FAIL'
  );
  const hasWarnings = attentionItems.length > 0;

  return (
    <section
      aria-label="Decision Signals"
      className="p-5 sm:p-6 space-y-3.5"
    >
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-mint-400">
            SIGNAL SUMMARY
          </span>
          <h3 className="font-sans text-sm sm:text-base font-bold tracking-tight text-text-primary mt-0.5">
            Decision Signals
          </h3>
        </div>
        <p
          data-testid="scanner-decision-explanation"
          className="font-sans text-xs font-medium text-text-secondary flex items-center gap-2"
        >
          <span
            className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${
              hasCriticalOrFail
                ? 'bg-status-error'
                : hasWarnings
                  ? 'bg-status-warning'
                  : 'bg-mint-400'
            }`}
            aria-hidden="true"
          />
          <span>{explanation}</span>
        </p>
      </div>

      {/* Equal-height 3-card collapsible row: stacked equal-height rows on narrow mobile, 3 equal columns on sm+ */}
      <div
        data-testid="scanner-decision-signals"
        className="grid grid-cols-1 sm:grid-cols-3 auto-rows-fr gap-2.5 items-stretch"
      >
        {/* Interactive Warnings & Critical Findings compact card */}
        <button
          id={warningsBtnId}
          type="button"
          data-testid="scanner-signals-warnings-btn"
          aria-expanded={openDrawer === 'warnings'}
          aria-controls={warningsDrawerId}
          onClick={() => setOpenDrawer((prev) => (prev === 'warnings' ? null : 'warnings'))}
          className={`h-full p-3 rounded-input border min-w-0 flex flex-col justify-between gap-2 text-left transition-colors cursor-pointer tl-focus-ring ${
            openDrawer === 'warnings'
              ? hasCriticalOrFail
                ? 'bg-elevated border-status-error/80'
                : hasWarnings
                  ? 'bg-elevated border-status-warning/80'
                  : 'bg-elevated border-strong'
              : 'bg-graphite-850 border-default hover:bg-elevated hover:border-strong'
          }`}
        >
          <div className="w-full flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border font-mono text-[10px] font-bold uppercase tracking-wide ${
                hasCriticalOrFail
                  ? 'bg-status-error/10 border-status-error/60 text-status-error'
                  : hasWarnings
                    ? 'bg-status-warning/10 border-status-warning/60 text-status-warning'
                    : 'bg-graphite-950 border-default text-text-secondary'
              }`}
            >
              {hasCriticalOrFail ? (
                <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>WARNINGS</span>
            </span>
            {openDrawer === 'warnings' ? (
              <ChevronUp className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pt-0.5">
            <div
              data-testid="scanner-warnings-count"
              className={`font-mono text-4xl sm:text-[42px] font-extrabold leading-none tracking-tight tnum ${
                hasCriticalOrFail
                  ? 'text-status-error'
                  : hasWarnings
                    ? 'text-status-warning'
                    : 'text-text-secondary'
              }`}
            >
              {attentionItems.length}
            </div>
            <div className="font-sans text-xs font-medium text-text-secondary">
              Warnings &amp; critical
            </div>
          </div>
        </button>

        {/* Interactive PASS compact card */}
        <button
          id={passBtnId}
          type="button"
          data-testid="scanner-signals-pass-btn"
          aria-expanded={openDrawer === 'pass'}
          aria-controls={passDrawerId}
          onClick={() => setOpenDrawer((prev) => (prev === 'pass' ? null : 'pass'))}
          className={`h-full p-3 rounded-input border min-w-0 flex flex-col justify-between gap-2 text-left transition-colors cursor-pointer tl-focus-ring ${
            openDrawer === 'pass'
              ? 'bg-elevated border-accent'
              : 'bg-graphite-850 border-default hover:bg-elevated hover:border-strong'
          }`}
        >
          <div className="w-full flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border bg-mint-900/40 border-mint-700 font-mono text-[10px] font-bold uppercase tracking-wide text-status-success">
              <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>PASS</span>
            </span>
            {openDrawer === 'pass' ? (
              <ChevronUp className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pt-0.5">
            <div
              data-testid="scanner-pass-count"
              className="font-mono text-4xl sm:text-[42px] font-extrabold text-mint-400 leading-none tracking-tight tnum"
            >
              {passItems.length}
            </div>
            <div className="font-sans text-xs font-medium text-text-secondary">
              Passing check{passItems.length === 1 ? '' : 's'}
            </div>
          </div>
        </button>

        {/* Interactive INFO compact card */}
        <button
          id={infoBtnId}
          type="button"
          data-testid="scanner-signals-info-btn"
          aria-expanded={openDrawer === 'info'}
          aria-controls={infoDrawerId}
          onClick={() => setOpenDrawer((prev) => (prev === 'info' ? null : 'info'))}
          className={`h-full p-3 rounded-input border min-w-0 flex flex-col justify-between gap-2 text-left transition-colors cursor-pointer tl-focus-ring ${
            openDrawer === 'info'
              ? 'bg-elevated border-strong'
              : 'bg-graphite-850 border-default hover:bg-elevated hover:border-strong'
          }`}
        >
          <div className="w-full flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border bg-graphite-950 border-default font-mono text-[10px] font-bold uppercase tracking-wide text-status-info">
              <Info className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>INFO</span>
            </span>
            {openDrawer === 'info' ? (
              <ChevronUp className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-text-secondary shrink-0" aria-hidden="true" />
            )}
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pt-0.5">
            <div
              data-testid="scanner-info-count"
              className="font-mono text-4xl sm:text-[42px] font-extrabold text-text-primary leading-none tracking-tight tnum"
            >
              {infoItems.length}
            </div>
            <div className="font-sans text-xs font-medium text-text-secondary">
              Notice / unavailable
            </div>
          </div>
        </button>
      </div>

      {/* Expandable Accessible Drawer for Warnings & Critical Findings */}
      <div
        id={warningsDrawerId}
        role="region"
        aria-labelledby={warningsBtnId}
        hidden={openDrawer !== 'warnings'}
        data-testid="scanner-signals-warnings-drawer"
        className="p-4 rounded-input bg-graphite-850 border border-default space-y-2.5"
      >
        <div
          className={`font-mono text-[10px] font-semibold uppercase tracking-[0.1em] ${
            hasCriticalOrFail
              ? 'text-status-error'
              : hasWarnings
                ? 'text-status-warning'
                : 'text-text-secondary'
          }`}
        >
          Warnings &amp; Critical Findings ({attentionItems.length})
        </div>
        {attentionItems.length === 0 ? (
          <p className="font-sans text-xs text-text-secondary">
            No warnings or critical risk findings flagged in available checks.
          </p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {attentionItems.map((item) => (
              <li
                key={item.id}
                data-testid={`scanner-attention-${item.status}`}
                className={`p-3 rounded-input bg-graphite-950 border min-w-0 space-y-1 ${
                  item.status === 'CRITICAL' ? 'border-status-error/80' : 'border-default'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-sans text-xs font-semibold text-text-primary break-words">
                    {item.name}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border font-mono text-[10px] font-bold uppercase tracking-wide ${attentionBadgeClass(
                      item.status
                    )}`}
                  >
                    <AttentionIcon severity={item.status} />
                    <span>{item.status}</span>
                  </span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-snug break-words">
                  {item.reason}
                </p>
                {item.evidence && (
                  <p className="font-sans text-[11px] text-text-tertiary leading-snug break-words whitespace-pre-line">
                    {item.evidence}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Expandable Accessible Drawer for PASS */}
      <div
        id={passDrawerId}
        role="region"
        aria-labelledby={passBtnId}
        hidden={openDrawer !== 'pass'}
        data-testid="scanner-signals-pass-drawer"
        className="p-4 rounded-input bg-graphite-850 border border-default space-y-2.5"
      >
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-status-success">
          Verified Passing Checks ({passItems.length})
        </div>
        {passItems.length === 0 ? (
          <p className="font-sans text-xs text-text-secondary">
            No verified passing checks are available for this scan.
          </p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {passItems.map((item) => (
              <li
                key={item.id}
                className="p-3 rounded-input bg-graphite-950 border border-default min-w-0 space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-sans text-xs font-semibold text-text-primary break-words">
                    {item.name}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-badge border font-mono text-[10px] font-bold uppercase ${drawerStatusBadgeClass(
                      item.status
                    )}`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-snug break-words">
                  {item.reason}
                </p>
                {item.evidence && (
                  <p className="font-sans text-[11px] text-text-tertiary leading-snug break-words whitespace-pre-line">
                    {item.evidence}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Expandable Accessible Drawer for INFO */}
      <div
        id={infoDrawerId}
        role="region"
        aria-labelledby={infoBtnId}
        hidden={openDrawer !== 'info'}
        data-testid="scanner-signals-info-drawer"
        className="p-4 rounded-input bg-graphite-850 border border-default space-y-2.5"
      >
        <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-text-secondary">
          Unavailable Checks &amp; Research Context ({infoItems.length})
        </div>
        {infoItems.length === 0 ? (
          <p className="font-sans text-xs text-text-secondary">
            No unavailable checks or informational notices were reported for this scan.
          </p>
        ) : (
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {infoItems.map((item) => (
              <li
                key={item.id}
                className="p-3 rounded-input bg-graphite-950 border border-default min-w-0 space-y-1"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-sans text-xs font-semibold text-text-primary break-words">
                    {item.name}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-badge border font-mono text-[10px] font-bold uppercase ${drawerStatusBadgeClass(
                      item.status
                    )}`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="font-sans text-xs text-text-secondary leading-snug break-words">
                  {item.reason}
                </p>
                {item.evidence && (
                  <p className="font-sans text-[11px] text-text-tertiary leading-snug break-words whitespace-pre-line">
                    {item.evidence}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
