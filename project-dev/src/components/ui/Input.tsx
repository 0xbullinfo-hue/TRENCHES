import React, { forwardRef } from 'react';
import { cn } from './cn';
import { INK_INPUT_RECIPES } from '@/lib/theme/inkTokens';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  theme?: 'legacy' | 'ink';
  error?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', error = false, ...props }, ref) => {
    const baseClass = cn(INK_INPUT_RECIPES.base, error && INK_INPUT_RECIPES.error);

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
