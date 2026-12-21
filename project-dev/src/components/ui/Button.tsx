import React, { forwardRef } from 'react';
import { cn } from './cn';
import { INK_BUTTON_RECIPES } from '@/lib/theme/inkTokens';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'ghost'
  | 'danger'
  | 'destructive'
  | 'locked';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'hero';
export type ButtonSurfaceTheme = 'legacy' | 'ink';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  theme?: ButtonSurfaceTheme;
  loading?: boolean;
}

export function getButtonClass({
  variant = 'primary',
  size = 'md',
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  theme?: ButtonSurfaceTheme;
  className?: string;
} = {}): string {
  return cn(
    INK_BUTTON_RECIPES.base,
    INK_BUTTON_RECIPES.sizes[size],
    INK_BUTTON_RECIPES.variants[variant],
    className
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant = 'primary',
      size = 'md',
      theme = 'legacy',
      loading = false,
      disabled,
      children,
      type = 'button',
      ...props
    },
    ref
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled || loading || variant === 'locked'}
        aria-disabled={disabled || loading || variant === 'locked' ? true : undefined}
        aria-busy={loading ? true : undefined}
        className={getButtonClass({ variant, size, theme, className })}
        {...props}
      >
        {loading ? (
          <span className="inline-flex items-center gap-2">
            <svg
              className="animate-spin h-3.5 w-3.5"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              />
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              />
            </svg>
            <span>{children}</span>
          </span>
        ) : (
          children
        )}
      </button>
    );
  }
);

Button.displayName = 'Button';
