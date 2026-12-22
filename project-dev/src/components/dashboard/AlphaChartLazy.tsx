'use client';

import React from 'react';
import type { AlphaItem } from '@/lib/types';

interface AlphaChartLazyProps {
  token: AlphaItem;
}

/**
 * Lazy-loaded trajectory chart for AlphaResearchDrawer.
 * Uses Graphite x Mint CSS custom properties with zero gradients or decorative blur.
 */
export const AlphaChartLazy: React.FC<AlphaChartLazyProps> = ({ token }) => {
  const points =
    Array.isArray(token.sparkline) && token.sparkline.length >= 2
      ? token.sparkline.filter((v) => Number.isFinite(v))
      : [];

  if (points.length < 2) {
    return (
      <div
        data-testid="alpha-research-chart-empty"
        className="rounded-input bg-graphite-850 border border-default p-4 text-center font-mono text-xs text-text-tertiary"
      >
        Historical price series unavailable for this setup. Live market cap and targets remain active below.
      </div>
    );
  }

  const width = 420;
  const height = 110;
  const padX = 8;
  const padY = 12;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;

  const coords = points.map((val, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((val - min) / span) * (height - padY * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const isNegative = (token.change24hPct ?? 0) < 0 || points[points.length - 1] < points[0];
  const strokeColor = isNegative ? 'var(--status-error)' : 'var(--mint-400)';

  return (
    <div
      data-testid="alpha-research-chart"
      className="rounded-input bg-graphite-850 border border-default p-3 space-y-2"
    >
      <div className="flex items-center justify-between text-[11px] font-mono text-text-tertiary">
        <span>TRAJECTORY</span>
        <span className="tabular-nums">{points.length} pts</span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-24 overflow-visible"
        role="img"
        aria-label={`${token.ticker} price trajectory`}
      >
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="var(--border-default)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <polyline
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={coords.join(' ')}
        />
      </svg>
    </div>
  );
};

export default AlphaChartLazy;
