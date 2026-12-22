'use client';

import React from 'react';
import type { PublicScanReportOkResponse } from '@/lib/scanner/public-report-types';
import {
  buildPresentedMetricSections,
  type MetricTone,
  type PresentedMetricItem,
} from '@/lib/scanner/metric-presentation';

function metricToneTextClass(tone: MetricTone): string {
  switch (tone) {
    case 'positive':
      return 'text-status-success';
    case 'warning':
      return 'text-status-warning';
    case 'danger':
      return 'text-status-error';
    case 'unavailable':
      return 'text-text-secondary';
    default:
      return 'text-text-primary';
  }
}

function MetricTile({ item }: { item: PresentedMetricItem }) {
  return (
    <div
      data-testid={item.testId ? `${item.testId}-tile` : `scanner-metric-${item.id}`}
      data-tone={item.tone}
      className="min-h-[86px] flex flex-col justify-center p-3.5 rounded-input bg-graphite-850 border border-default min-w-0"
    >
      <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-text-tertiary">
        {item.label}
      </div>
      <div
        data-testid={item.testId}
        className={`font-mono text-sm sm:text-base font-semibold mt-1.5 break-words tnum tracking-tight ${metricToneTextClass(
          item.tone
        )}`}
      >
        {item.value}
      </div>
      {item.sub && (
        <div className="font-sans text-[10px] text-text-tertiary mt-1 leading-snug">
          {item.sub}
        </div>
      )}
    </div>
  );
}

export interface ScanMetricGridsProps {
  report: PublicScanReportOkResponse;
}

export const ScanMetricGrids: React.FC<ScanMetricGridsProps> = ({ report }) => {
  const sections = buildPresentedMetricSections(report);

  return (
    <section
      aria-label="Token Metrics"
      data-testid="scanner-token-metrics"
      className="p-5 sm:p-6 space-y-5"
    >
      <h2 className="font-sans text-sm sm:text-base font-bold tracking-tight text-text-primary">
        Token Metrics
      </h2>

      {/* MARKET */}
      <div className="space-y-2.5">
        <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-mint-400">
          MARKET
        </h3>
        <div
          data-testid="scanner-grid-market"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          {sections.market.map((item) => (
            <MetricTile key={item.id} item={item} />
          ))}
        </div>
      </div>

      {/* TOKEN DISTRIBUTION */}
      <div className="space-y-2.5">
        <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-mint-400">
          TOKEN DISTRIBUTION
        </h3>
        <div
          data-testid="scanner-grid-distribution"
          className={`grid grid-cols-2 ${
            sections.distribution.length >= 5
              ? 'sm:grid-cols-3 lg:grid-cols-5'
              : 'lg:grid-cols-4'
          } gap-2.5`}
        >
          {sections.distribution.map((item) => (
            <MetricTile key={item.id} item={item} />
          ))}
        </div>
      </div>

      {/* LAUNCH & LIQUIDITY STATUS */}
      <div className="space-y-2.5">
        <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-mint-400">
          LAUNCH &amp; LIQUIDITY STATUS
        </h3>
        <div
          data-testid="scanner-grid-launch"
          className="grid grid-cols-2 lg:grid-cols-4 gap-2.5"
        >
          {sections.launchAndLiquidity.map((item) => (
            <MetricTile key={item.id} item={item} />
          ))}
        </div>
      </div>
    </section>
  );
};
