import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from './cn';
import { INK_BADGE_RECIPES } from '@/lib/theme/inkTokens';

export type BadgeVariant =
  | 'default'
  | 'alpha'
  | 'raid'
  | 'neutral'
  | 'danger'
  | 'success'
  | 'warning'
  | 'error'
  | 'info';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  hideIcon?: boolean;
}

const VARIANT_ICON: Partial<Record<BadgeVariant, React.ElementType>> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
  danger: XCircle,
  info: Info,
};

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant = 'default',
  hideIcon = false,
  children,
  ...props
}) => {
  const variants: Record<BadgeVariant, string> = {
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

  const StatusIcon = hideIcon ? undefined : VARIANT_ICON[variant];

  return (
    <span
      data-variant={variant}
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-[10px] font-semibold uppercase tracking-[0.05em]',
        variants[variant],
        className
      )}
      {...props}
    >
      {StatusIcon && <StatusIcon className="w-3 h-3 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
};
