import React from 'react';
import { CheckCircle2, CircleDot, FlaskConical, HelpCircle } from 'lucide-react';
import type { LedgerRecordClassification } from '@/lib/ledger/eligibility';
import { LEDGER_STATUS_DESCRIPTIONS } from '@/lib/ledger/record-status';

const BASE =
  'inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border font-mono text-[10px] font-semibold uppercase tracking-[0.05em] whitespace-nowrap';

const STYLES: Record<LedgerRecordClassification, string> = {
  RESOLVED: 'bg-mint-900/40 text-mint-300 border-mint-700',
  ACTIVE: 'bg-status-info/10 text-status-info border-status-info/40',
  ILLUSTRATIVE: 'bg-status-warning/10 text-status-warning border-status-warning/40',
};

const UNCONFIRMED_STYLE = 'bg-graphite-750 text-text-secondary border-graphite-600';

/**
 * Status badge shared by every ledger surface. State is always conveyed in text
 * (never colour alone): RESOLVED, ACTIVE, ILLUSTRATIVE, or UNCONFIRMED when a
 * record carries no explicit state.
 */
export function LedgerStatusBadge({
  status,
  className = '',
}: {
  status: LedgerRecordClassification | null;
  className?: string;
}) {
  const label = status ?? 'UNCONFIRMED';
  const style = status ? STYLES[status] : UNCONFIRMED_STYLE;
  const title = status
    ? LEDGER_STATUS_DESCRIPTIONS[status]
    : 'This record has no explicit resolution status.';
  const Icon =
    status === 'RESOLVED'
      ? CheckCircle2
      : status === 'ACTIVE'
        ? CircleDot
        : status === 'ILLUSTRATIVE'
          ? FlaskConical
          : HelpCircle;

  return (
    <span
      data-testid="ledger-status-badge"
      data-status={label}
      title={title}
      className={`${BASE} ${style} ${className}`.trim()}
    >
      <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
