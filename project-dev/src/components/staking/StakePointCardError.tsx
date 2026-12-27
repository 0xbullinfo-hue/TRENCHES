'use client';

import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface StakePointCardErrorProps {
  onRetry?: () => void;
  errorMessage?: string;
}

export function StakePointCardError({ onRetry, errorMessage }: StakePointCardErrorProps) {
  const handleRetry = () => {
    if (onRetry) {
      onRetry();
    } else if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <div
      data-testid="stakepoint-error"
      className="rounded-card bg-surface border border-default p-5 flex flex-col justify-between h-full"
    >
      <div className="space-y-4">
        {/* Title */}
        <div className="flex items-center justify-between">
          <h3 className="font-sans text-base font-extrabold text-text-primary uppercase tracking-tight">
            Staking — Access Token
          </h3>
          <span className="text-2xs font-mono text-text-secondary uppercase">STAKEPOINT</span>
        </div>

        {/* Error Notice */}
        <div className="rounded-input bg-status-error/10 border border-status-error/40 p-4 space-y-2">
          <div className="flex items-center gap-2 text-status-error">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="font-sans text-xs font-bold uppercase tracking-wider">
              Data Connection Notice
            </span>
          </div>
          <p className="font-sans text-xs text-text-secondary leading-relaxed">
            {"Couldn't load staking data."}{' '}
            <button
              type="button"
              onClick={handleRetry}
              className="text-mint-400 hover:text-mint-300 underline font-bold cursor-pointer inline-flex items-center gap-1 ml-1 rounded tl-focus-ring"
            >
              <span>[Retry]</span>
            </button>
          </p>
          {errorMessage && (
            <p className="font-mono text-[10px] text-text-tertiary truncate">{errorMessage}</p>
          )}
        </div>
      </div>

      <div className="pt-5 mt-auto">
        <button
          type="button"
          onClick={handleRetry}
          className="w-full sm:w-auto h-10 px-5 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 font-sans text-xs font-bold text-mint-400 inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
        >
          <RefreshCw className="w-3.5 h-3.5 text-mint-400" />
          <span>Retry Loading</span>
        </button>
      </div>
    </div>
  );
}
