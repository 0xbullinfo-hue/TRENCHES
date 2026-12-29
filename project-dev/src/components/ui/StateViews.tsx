import React from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { cn } from './cn';
import { SecondaryButton } from './ActionButtons';

export interface LoadingStateProps {
  title?: string;
  description?: string;
  className?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  title = 'Loading data',
  description = 'Please wait while we fetch the latest verified records.',
  className,
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'rounded-[16px] bg-[#FFFDF2] border border-[#263B2A]/25 p-8 text-center flex flex-col items-center justify-center gap-3',
        className
      )}
    >
      <Loader2 className="w-6 h-6 animate-spin text-[#142015]" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-sans text-sm font-semibold text-[#142015]">{title}</p>
        <p className="font-sans text-xs text-[#667365] max-w-md">{description}</p>
      </div>
    </div>
  );
};

export interface ErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title = 'Unable to load records',
  description,
  onRetry,
  retryLabel = 'Try again',
  className,
}) => {
  return (
    <div
      role="alert"
      className={cn(
        'rounded-[16px] bg-[#F9E3DF] border border-[#B64032]/35 p-6 text-center flex flex-col items-center justify-center gap-3',
        className
      )}
    >
      <AlertTriangle className="w-6 h-6 text-[#B64032]" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-sans text-sm font-semibold text-[#142015]">{title}</p>
        <p className="font-sans text-xs text-[#465547] max-w-md">{description}</p>
      </div>
      {onRetry ? (
        <SecondaryButton size="sm" onClick={onRetry}>
          {retryLabel}
        </SecondaryButton>
      ) : null}
    </div>
  );
};
