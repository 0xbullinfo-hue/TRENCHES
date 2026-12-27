import React from 'react';
import { cn } from './cn';

export interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'muted' | 'trench' | 'sticker';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  variant = 'default',
  padding = 'md',
  className,
  children,
  ...props
}) => {
  const variants = {
    default: 'bg-[#FFFDF2] border border-[#263B2A]/30 text-[#142015]',
    muted: 'bg-[#EEE8D4] border border-[#263B2A]/25 text-[#142015]',
    trench: 'bg-[#142015] border border-[#263B2A] text-[#F7F0D9]',
    sticker: 'bg-[#FFFDF2] border-2 border-[#263B2A] text-[#142015] shadow-sticker',
  };

  const paddings = {
    none: '',
    sm: 'p-4',
    md: 'p-5 sm:p-6',
    lg: 'p-6 sm:p-8',
  };

  return (
    <div
      className={cn('rounded-[16px] overflow-hidden', variants[variant], paddings[padding], className)}
      {...props}
    >
      {children}
    </div>
  );
};

export interface StatCardProps {
  label: string;
  value: string | number;
  hint?: string;
  accent?: 'default' | 'green' | 'orange';
  className?: string;
}

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  hint,
  accent = 'default',
  className,
}) => {
  const accentText =
    accent === 'green'
      ? 'text-[#142015]'
      : accent === 'orange'
        ? 'text-[#B45309]'
        : 'text-[#142015]';

  return (
    <div
      className={cn(
        'rounded-[16px] bg-[#FFFDF2] border border-[#263B2A]/25 p-4 flex flex-col justify-between gap-1.5',
        className
      )}
    >
      <span className="font-mono text-[10px] font-bold uppercase tracking-[0.09em] text-[#667365]">
        {label}
      </span>
      <span className={cn('heading-section text-xl sm:text-2xl tracking-tight tabular-nums', accentText)}>
        {value}
      </span>
      {hint ? (
        <span className="font-sans text-[11px] text-[#667365] leading-snug">{hint}</span>
      ) : null}
    </div>
  );
};
