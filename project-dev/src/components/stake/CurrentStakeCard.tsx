'use client';

import React from 'react';
import { formatUsd } from '@/lib/stake/format';
import { MarketDataBadge } from '@/components/dashboard/MarketDataBadge';
import {
  toGenesisProvenanceItem,
  type GenesisThresholdProvenanceInput,
} from '@/lib/stake/provenance';

interface CurrentStakeCardProps {
  amountUsd: number;
  unlocksAt: string | null;
  daysRemaining: number;
  status: 'active' | 'expired' | 'none';
  onStakeAdditional?: () => void;
  showStakeAdditionalLink?: boolean;
  provenance?: GenesisThresholdProvenanceInput | null;
}

export function CurrentStakeCard({
  amountUsd,
  unlocksAt,
  daysRemaining,
  status,
  onStakeAdditional,
  showStakeAdditionalLink = false,
  provenance,
}: CurrentStakeCardProps) {
  const formattedDate = unlocksAt
    ? new Date(unlocksAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : null;

  return (
    <div
      data-testid="current-stake-card"
      className="rounded-card bg-surface border border-default p-5 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-xs font-bold uppercase tracking-wider text-text-secondary">
          CURRENT STAKE
        </div>
        <MarketDataBadge item={toGenesisProvenanceItem(provenance)} />
      </div>
      <div className="font-mono text-2xl sm:text-3xl font-extrabold text-text-primary tracking-tight tabular-nums">
        {formatUsd(amountUsd)}
      </div>

      {status === 'active' && formattedDate ? (
        <div className="space-y-2 pt-1">
          <p className="font-sans text-sm text-mint-400 font-medium leading-relaxed">
            Your Pro access is active until {formattedDate}. {daysRemaining} days remaining.
          </p>
          {showStakeAdditionalLink && onStakeAdditional && (
            <button
              onClick={onStakeAdditional}
              type="button"
              className="font-mono text-xs text-text-secondary hover:text-mint-400 underline underline-offset-4 transition-colors rounded tl-focus-ring"
            >
              Stake additional qualifying tokens →
            </button>
          )}
        </div>
      ) : (
        <p className="font-sans text-sm text-text-secondary">No active stake</p>
      )}
    </div>
  );
}

