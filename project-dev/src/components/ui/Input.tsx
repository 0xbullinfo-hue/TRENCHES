import React, { forwardRef } from 'react';
import { cn } from './cn';
import { INK_INPUT_RECIPES } from '@/lib/theme/inkTokens';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  theme?: 'legacy' | 'ink';
  error?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', theme = 'legacy', error = false, ...props }, ref) => {
    const baseClass =
      theme === 'ink'
        ? cn(INK_INPUT_RECIPES.base, error && INK_INPUT_RECIPES.error)
        : cn(
            'h-10 w-full rounded-lg border border-border-default bg-surface-card px-3 font-mono text-xs text-ink placeholder:text-dim focus:border-brand focus:outline-none focus-visible:ring-2 focus-visible:ring-brand shadow-none transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50',
            error && 'border-danger focus:border-danger focus-visible:ring-danger'
          );

    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={error ? true : undefined}
        className={cn(baseClass, className)}
        {...props}
      />
    );
  }
);

Input.displayName = 'Input';
