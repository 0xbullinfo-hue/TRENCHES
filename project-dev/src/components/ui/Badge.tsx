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
    default: INK_BADGE_RECIPES.variants.neutral,
    alpha: INK_BADGE_RECIPES.variants.neutral,
    raid: INK_BADGE_RECIPES.variants.neutral,
    neutral: INK_BADGE_RECIPES.variants.neutral,
    danger: INK_BADGE_RECIPES.variants.error,
    success: INK_BADGE_RECIPES.variants.success,
    warning: INK_BADGE_RECIPES.variants.warning,
    error: INK_BADGE_RECIPES.variants.error,
    info: INK_BADGE_RECIPES.variants.info,
  };

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-[10px] font-semibold uppercase tracking-[0.05em]',
        variants[variant],
        className
      )}
      {...props}
    >
      {children}
    </span>
  );
};
