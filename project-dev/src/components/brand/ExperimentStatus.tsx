import React from 'react';
import { cn } from '@/components/ui/cn';
import type { ExperimentStageStatus } from '@/lib/brand/experiments';

const STATUS_STYLE_MAP: Record<
  ExperimentStageStatus,
  { badge: string; dot: string; label: string }
> = {
  LIVE: {
    badge: 'bg-mint-900/50 border-mint-700 text-mint-300',
    dot: 'bg-mint-400',
    label: 'STATUS: LIVE',
  },
  IN_PROGRESS: {
    badge: 'bg-[#141615] border-[#B8923A]/60 text-[#F2E5C6]',
    dot: 'bg-[#B8923A]',
    label: 'STATUS: PREPARING',
  },
  SEALED: {
    badge: 'bg-[#1C2B22] border-[#57C97B]/50 text-[#E0F5EC]',
    dot: 'bg-[#57C97B]',
    label: 'STATUS: SEALED',
  },
  LOCKED: {
    badge: 'bg-[#141615] border-[#5A6340]/60 text-[#D8C89E]',
    dot: 'bg-[#667365]',
    label: 'STATUS: LOCKED',
  },
};

export interface ExperimentStatusProps {
  id: string;
  status: ExperimentStageStatus;
  compact?: boolean;
  className?: string;
}

/**
 * Vintage expedition stencil badge for canonical experiment lifecycle states
 * (`LIVE`, `IN_PROGRESS`, `SEALED` for closed/archived, or `LOCKED` for unopened).
 */
export const ExperimentStatus: React.FC<ExperimentStatusProps> = ({
  id,
  status,
  compact = false,
  className,
}) => {
  const styles = STATUS_STYLE_MAP[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-badge border font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.08em]',
        compact ? 'px-2 py-0.5' : 'px-2.5 py-1',
        styles.badge,
        className
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', styles.dot)} aria-hidden="true" />
      <span>{id}</span>
      {!compact && <span className="text-[#B8923A]" aria-hidden="true">{'//'}</span>}
      <span>{compact ? status : styles.label}</span>
    </span>
  );
};
