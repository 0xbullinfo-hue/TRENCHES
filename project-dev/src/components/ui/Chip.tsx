import React from 'react';
import { cn } from './cn';

export interface ChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
}

export const Chip: React.FC<ChipProps> = ({
  active = false,
  className,
  children,
  type = 'button',
  ...props
}) => {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex h-7 items-center rounded-badge border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] transition-colors duration-150 select-none focus:outline-none focus:ring-2 focus:ring-focus',
        active
          ? 'border-mint-700 bg-mint-900/40 text-mint-300 hover:border-mint-500'
          : 'border-graphite-600 bg-graphite-750 text-text-secondary hover:text-text-primary',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
};
