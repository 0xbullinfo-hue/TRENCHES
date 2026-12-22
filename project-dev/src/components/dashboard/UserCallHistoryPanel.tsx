'use client';

import React, { useState } from 'react';
import type { Portfolio } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Activity, ArrowUpRight, Target } from 'lucide-react';

export interface UserCallHistoryPanelProps {
  portfolio: Portfolio | null;
  connected: boolean;
  onExploreAlpha?: () => void;
}

const PREVIEW_ROWS = 4;

export const UserCallHistoryPanel: React.FC<UserCallHistoryPanelProps> = ({
  portfolio,
  connected,
  onExploreAlpha,
}) => {
  const [expanded, setExpanded] = useState(false);
  const history = portfolio?.history ?? [];
  const visibleRows = expanded ? history : history.slice(0, PREVIEW_ROWS);

  return (
    <section
      id="account-activity"
      data-testid="user-call-history"
      aria-labelledby="user-call-history-heading"
      className="bg-surface border border-default rounded-card p-5 space-y-4 flex flex-col justify-between"
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-default">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-input bg-graphite-850 flex items-center justify-center text-mint-400 shrink-0">
              <Activity className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="user-call-history-heading"
                className="font-sans text-section-title text-text-primary tracking-tight"
              >
                Account Call History
              </h2>
              <p className="font-sans text-xs text-text-secondary">
                Your personal wallet allocation &amp; claim log
              </p>
            </div>
          </div>

          <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary shrink-0">
            Personal
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 font-mono text-xs">
          <div className="p-3 rounded-input bg-graphite-850 space-y-0.5">
            <div className="text-[11px] font-semibold uppercase text-text-secondary">Recorded Calls</div>
            <div className="text-base font-bold text-text-primary tabular-nums">
              {portfolio?.claimedCount ?? 0}
            </div>
          </div>
          <div className="p-3 rounded-input bg-graphite-850 space-y-0.5">
            <div className="text-[11px] font-semibold uppercase text-text-secondary">Realized PnL</div>
            <div className="text-base font-bold text-mint-400 tabular-nums truncate">
              {portfolio?.totalRealizedPnl || '—'}
            </div>
          </div>
        </div>

        {history.length === 0 ? (
          <div
            data-testid="user-call-history-empty"
            className="rounded-input bg-graphite-850 p-4 text-center space-y-2.5"
          >
            <p className="font-sans text-xs text-text-secondary leading-relaxed">
              {connected
                ? portfolio?.note || 'No personal call allocations or verified claims recorded for this wallet yet.'
                : 'Connect and verify your wallet to track personal call allocations and realized history.'}
            </p>
            {onExploreAlpha && (
              <Button
                type="button"
                theme="ink"
                variant="secondary"
                size="sm"
                onClick={onExploreAlpha}
                className="h-10 px-3 text-xs font-mono gap-1.5"
              >
                <Target className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
                <span>Explore Active Calls</span>
                <ArrowUpRight className="w-3 h-3" />
              </Button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-default rounded-input bg-graphite-850 overflow-hidden">
            {visibleRows.map((entry, idx) => (
              <div
                key={`${entry.sig}-${idx}`}
                className="px-3 py-2.5 flex items-center justify-between gap-3 font-mono text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-text-primary">{entry.ticker}</span>
                    <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
                      {entry.chain}
                    </span>
                    <span className="text-text-secondary text-[11px] tabular-nums">{entry.size}</span>
                  </div>
                  <div className="text-[10px] text-text-tertiary tabular-nums truncate">
                    {new Date(entry.claimedAt).toLocaleDateString()} · {entry.sig.slice(0, 10)}
                  </div>
                </div>
                <span
                  className={`font-bold text-xs shrink-0 tabular-nums ${
                    entry.pnlPositive ? 'text-price-up' : 'text-price-down'
                  }`}
                >
                  {entry.pnl}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {history.length > PREVIEW_ROWS && (
        <div className="pt-1 flex justify-end">
          <Button
            type="button"
            theme="ink"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((v) => !v)}
            className="h-8 px-2.5 text-xs font-mono text-mint-400"
          >
            {expanded ? 'Show fewer' : `Show all (${history.length})`}
          </Button>
        </div>
      )}
    </section>
  );
};
