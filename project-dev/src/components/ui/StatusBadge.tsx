import React from 'react';
import { cn } from './cn';

export type StatusBadgeTone =
  | 'live'
  | 'documented'
  | 'in_progress'
  | 'sealed'
  | 'orange'
  | 'danger'
  | 'neutral';

const TONE_CLASSES: Record<StatusBadgeTone, { pill: string; dot: string }> = {
  live: {
    pill: 'bg-[#E4EDE2] border-[#263B2A]/45 text-[#142015]',
    dot: 'bg-[#142015]',
  },
  documented: {
    pill: 'bg-[#EEE8D4] border-[#263B2A]/35 text-[#142015]',
    dot: 'bg-[#142015]',
  },
  in_progress: {
    pill: 'bg-[#FCECD8] border-[#C96A16]/45 text-[#9A420A]',
    dot: 'bg-[#E67E22]',
  },
  sealed: {
    pill: 'bg-[#EEE8D4] border-[#263B2A]/25 text-[#546153]',
    dot: 'bg-[#667365]',
  },
  orange: {
    pill: 'bg-[#FCECD8] border-[#C96A16]/45 text-[#9A420A]',
    dot: 'bg-[#E67E22]',
  },
  danger: {
    pill: 'bg-[#F9E3DF] border-[#B64032]/40 text-[#8B2B20]',
    dot: 'bg-[#B64032]',
  },
  neutral: {
    pill: 'bg-[#FFFDF2] border-[#263B2A]/30 text-[#465547]',
    dot: 'bg-[#667365]',
  },
};

export interface StatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: StatusBadgeTone;
  withDot?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  tone = 'neutral',
  withDot = true,
  className,
  children,
  ...props
}) => {
  const style = TONE_CLASSES[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-mono text-[10px] font-bold uppercase tracking-[0.07em] whitespace-nowrap',
        style.pill,
        className
      )}
      {...props}
    >
      {withDot ? <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', style.dot)} aria-hidden="true" /> : null}
      <span className="inline-flex items-center gap-1.5">{children}</span>
    </span>
  );
};
