import React from 'react';
import { cn } from './cn';
import { INK_BADGE_RECIPES } from '@/lib/theme/inkTokens';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?:
    | 'default'
    | 'alpha'
    | 'raid'
    | 'neutral'
    | 'danger'
    | 'success'
    | 'warning'
    | 'error'
    | 'info';
}

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant = 'default',
  children,
  ...props
}) => {
  const variants = {
    default: 'bg-surface-card border border-border-default text-ink',
    alpha: 'bg-surface-card border border-border-default text-ink',
    raid: 'bg-surface-card border border-border-default text-ink',
    neutral: INK_BADGE_RECIPES.variants.neutral,
    danger: 'bg-surface-card border border-border-default text-danger',
    success: INK_BADGE_RECIPES.variants.success,
    warning: INK_BADGE_RECIPES.variants.warning,
    error: INK_BADGE_RECIPES.variants.error,
    info: INK_BADGE_RECIPES.variants.info,
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold tracking-wide',
        variants[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};
