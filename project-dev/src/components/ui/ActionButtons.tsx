import React, { forwardRef } from 'react';
import { cn } from './cn';

export interface PrimaryButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: 'green' | 'orange';
  size?: 'sm' | 'md' | 'lg';
}

export const PrimaryButton = forwardRef<HTMLButtonElement, PrimaryButtonProps>(
  ({ tone = 'green', size = 'md', type = 'button', className, disabled, children, ...props }, ref) => {
    const toneClass =
      tone === 'orange'
        ? 'bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] border border-[#263B2A]/40'
        : 'bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] border border-[#142015]';

    const sizeClass =
      size === 'sm'
        ? 'h-9 px-3.5 text-xs'
        : size === 'lg'
          ? 'h-12 px-6 text-sm'
          : 'h-10 px-4 text-sm';

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        aria-disabled={disabled ? true : undefined}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-[10px] font-sans font-semibold transition-colors tl-focus-ring disabled:opacity-55 disabled:cursor-not-allowed',
          toneClass,
          sizeClass,
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);
PrimaryButton.displayName = 'PrimaryButton';

export interface SecondaryButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md' | 'lg';
}

export const SecondaryButton = forwardRef<HTMLButtonElement, SecondaryButtonProps>(
  ({ size = 'md', type = 'button', className, disabled, children, ...props }, ref) => {
    const sizeClass =
      size === 'sm'
        ? 'h-9 px-3.5 text-xs'
        : size === 'lg'
          ? 'h-12 px-6 text-sm'
          : 'h-10 px-4 text-sm';

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        aria-disabled={disabled ? true : undefined}
        className={cn(
          'inline-flex items-center justify-center gap-2 rounded-[10px] font-sans font-semibold bg-[#FFFDF2] hover:bg-[#EEE8D4] text-[#142015] border border-[#263B2A]/40 transition-colors tl-focus-ring disabled:opacity-55 disabled:cursor-not-allowed',
          sizeClass,
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);
SecondaryButton.displayName = 'SecondaryButton';

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  'aria-label': string;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ type = 'button', className, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          'inline-flex items-center justify-center w-10 h-10 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] text-[#142015] border border-[#263B2A]/35 transition-colors tl-focus-ring disabled:opacity-50 disabled:cursor-not-allowed',
          className
        )}
        {...props}
      >
        {children}
      </button>
    );
  }
);
IconButton.displayName = 'IconButton';
