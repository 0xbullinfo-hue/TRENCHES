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
      className="rounded-xl bg-ink-850 border border-ink-700 p-5 sm:p-6 shadow-none space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="font-mono text-xs font-bold uppercase tracking-wider text-tl-secondary">
          CURRENT STAKE
        </div>
        <MarketDataBadge item={toGenesisProvenanceItem(provenance)} />
      </div>
      <div className="font-mono text-2xl sm:text-3xl font-extrabold text-tl-primary tracking-tight tabular-nums">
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
              className="font-mono text-xs text-tl-secondary hover:text-mint-400 underline underline-offset-4 transition-colors rounded tl-focus-ring"
            >
              Stake additional $H42 →
            </button>
          )}
        </div>
      ) : (
        <p className="font-sans text-sm text-tl-secondary">No active stake</p>
      )}
    </div>
  );
}

