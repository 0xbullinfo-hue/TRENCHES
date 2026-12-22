'use client';

import React, { useState } from 'react';
import { BookOpen, CheckCircle2, ChevronDown, ChevronUp, HelpCircle, Shield, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { LedgerStatusBadge } from './LedgerStatusBadge';
import { LEDGER_STATUS_DESCRIPTIONS, PEAK_DISCLOSURE } from '@/lib/ledger/record-status';

const STORAGE_KEY = 'trenchlabs_ledger_explainer_dismissed_v1';

interface LedgerMethodologyExplainerProps {
  className?: string;
  /**
   * When provided the explainer is opened on demand from the ledger heading: it starts
   * expanded, does not use the persisted "dismissed" flag, and closing calls `onClose`.
   */
  onClose?: () => void;
}

export const LedgerMethodologyExplainer: React.FC<LedgerMethodologyExplainerProps> = ({
  className,
  onClose,
}) => {
  const onDemand = typeof onClose === 'function';
  const [dismissed, setDismissed] = useState<boolean>(() => {
    if (onDemand) return false;
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [expanded, setExpanded] = useState<boolean>(onDemand);

  const handleDismiss = () => {
    if (onDemand) {
      onClose?.();
      return;
    }
    setDismissed(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, 'true');
    } catch {
      // ignore
    }
  };

  const handleRestore = () => {
    setDismissed(false);
    setExpanded(true);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  if (dismissed) {
    return (
      <div className={cn('flex justify-end', className)}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleRestore}
          className="font-mono text-xs text-text-secondary hover:text-text-primary inline-flex items-center gap-1.5 px-2.5 py-1 rounded-input border border-default hover:border-accent"
          title="Open ledger methodology explainer"
        >
          <HelpCircle className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
          <span>How this ledger works</span>
        </Button>
      </div>
    );
  }

  return (
    <div
      data-testid="ledger-methodology-explainer"
      className={cn(
        'rounded-card bg-surface border border-default p-4 sm:p-5 space-y-4 transition-all',
        className
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-input bg-graphite-850 border border-accent flex items-center justify-center text-mint-400 shrink-0">
            <BookOpen className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="font-sans text-sm sm:text-base font-bold uppercase tracking-wider text-text-primary">
              How This Ledger Works &mdash; Recording &amp; Calculation Methodology
            </h2>
            <p className="font-sans text-xs text-text-secondary">
              Performance is calculated only from published, resolved calls.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded(!expanded)}
            className="text-text-secondary hover:text-text-primary h-7 px-2 font-mono text-xs inline-flex items-center gap-1"
            aria-label={expanded ? 'Collapse methodology details' : 'Expand methodology details'}
            aria-expanded={expanded}
          >
            <span>{expanded ? 'Collapse' : 'Details'}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDismiss}
            className="w-7 h-7 p-0 text-text-secondary hover:text-text-primary"
            title={onDemand ? 'Close methodology' : 'Dismiss explainer'}
            aria-label={onDemand ? 'Close ledger methodology' : 'Dismiss ledger explainer'}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Summary Points */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs pt-1">
        <div className="p-3 rounded-input bg-graphite-850 space-y-1">
          <div className="flex items-center gap-1.5 text-mint-400 font-bold uppercase">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Resolved Calls Only</span>
          </div>
          <p className="font-sans text-xs text-text-secondary">
            Win rate is calculated strictly on resolved calls. Active or pending calls are excluded from the denominator.
          </p>
        </div>

        <div className="p-3 rounded-input bg-graphite-850 space-y-1">
          <div className="flex items-center gap-1.5 text-mint-400 font-bold uppercase">
            <Shield className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Research Isolated</span>
          </div>
          <p className="font-sans text-xs text-text-secondary">
            Curated Watchlist &amp; research entries do not impact win rates or historical trade outcome metrics.
          </p>
        </div>

        <div className="p-3 rounded-input bg-graphite-850 space-y-1">
          <div className="flex items-center gap-1.5 text-mint-400 font-bold uppercase">
            <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Strict CA Validation</span>
          </div>
          <p className="font-sans text-xs text-text-secondary">
            Contract addresses are format-checked when a call is recorded: Solana (Base58, 32&ndash;44 characters, decoding to a 32-byte key) and EVM (0x followed by 40 hex characters).
          </p>
        </div>
      </div>

      {/* Expanded Detailed Rules */}
      {expanded && (
        <div className="pt-3 border-t border-default space-y-4 text-xs font-sans text-text-secondary leading-relaxed">
          <div className="space-y-2" data-testid="ledger-methodology-statuses">
            <h3 className="font-bold text-text-primary uppercase font-mono text-xs">Record Status</h3>
            <ul className="space-y-2">
              {(['RESOLVED', 'ACTIVE', 'ILLUSTRATIVE'] as const).map((s) => (
                <li key={s} className="flex flex-wrap items-start gap-x-2 gap-y-1">
                  <LedgerStatusBadge status={s} />
                  <span className="flex-1 min-w-[200px]">{LEDGER_STATUS_DESCRIPTIONS[s]}</span>
                </li>
              ))}
            </ul>
            <p>
              A peak valuation or multiple never makes a record resolved. Illustrative examples are
              excluded from every count and statistic.
            </p>
          </div>

          <div className="space-y-2">
            <h3 className="font-bold text-text-primary uppercase font-mono text-xs">
              Reading the Numbers
            </h3>
            <ul className="list-disc list-inside space-y-1">
              <li><strong>Entry valuation:</strong> the market cap recorded when the call was made.</li>
              <li>
                <strong>Peak valuation:</strong> the highest market cap recorded after the call. {PEAK_DISCLOSURE}
              </li>
              <li>
                <strong>Exit valuation:</strong> a recorded exit market cap. It is a recorded figure, not a statement of any member&rsquo;s realized return.
              </li>
              <li>
                <strong>Outcome:</strong> shown only when the record carries one. Open (unrealized) calls are ACTIVE and are not listed as resolved results.
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <h3 className="font-bold text-text-primary uppercase font-mono text-xs">Mathematical Formula:</h3>
            <div className="p-3 rounded-input bg-graphite-850 font-mono text-xs text-mint-400">
              Win Rate = (Profitable Calls / (Profitable Calls + Losses)) &times; 100
            </div>
            <ul className="list-disc list-inside space-y-1 pt-1">
              <li><strong>Profitable Outcomes:</strong> a recorded PROFIT outcome, a multiplier of at least 1.0&times;, or a take-profit marked as hit on a closed call.</li>
              <li><strong>Loss Outcomes:</strong> a recorded LOSS outcome, a multiplier below 1.0&times;, or an invalidated call.</li>
              <li><strong>No resolved calls:</strong> the win rate is shown as &mdash; rather than a number.</li>
              <li><strong>Supported chains:</strong> Solana, Ethereum, Base and BSC.</li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
