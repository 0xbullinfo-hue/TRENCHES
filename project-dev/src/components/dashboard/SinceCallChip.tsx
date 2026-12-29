import React from 'react';

/**
 * Tiny "x since call" chip: current market cap / market cap at the time of the call.
 * Renders nothing when either figure is missing, so it never shows a made-up number.
 */
export function SinceCallChip({ current, entry }: { current?: number; entry?: number }) {
  if (!current || !entry || !Number.isFinite(current) || !Number.isFinite(entry) || entry <= 0) {
    return null;
  }
  const x = current / entry;
  const label = `${x >= 10 ? x.toFixed(0) : x.toFixed(2)}x since call`;
  const up = x >= 1;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-badge border font-mono tnum text-[10px] font-semibold uppercase tracking-[0.05em] ${
        up ? 'text-mint-300 bg-mint-900/40 border-mint-700' : 'text-status-error bg-status-error/10 border-status-error/40'
      }`}
      title="Current market cap divided by market cap at the time of the call"
      aria-label={label}
    >
      {label}
    </span>
  );
}
