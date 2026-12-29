'use client';

import React, { useEffect, useState } from 'react';
import { getTokenLaunchState, type TokenLaunchState } from '@/lib/config/token';
import type { TokenMarketCapResponse } from '@/server/token-market-cap';

export type MarketCapBadgePhase =
  | 'PENDING_LAUNCH'
  | 'LOADING'
  | 'LIVE'
  | 'STALE'
  | 'UNAVAILABLE';

export interface MarketCapSnapshot {
  phase: MarketCapBadgePhase;
  marketCapUsd: number | null;
  lastUpdatedAt: string | null;
}

export const MARKET_CAP_REFRESH_MS = 60_000;

/** Formats verified positive USD market cap cleanly; returns null for missing/invalid/non-positive inputs. */
export function formatHeroMarketCapUsd(usd: number | null | undefined): string | null {
  if (typeof usd !== 'number' || !Number.isFinite(usd) || usd <= 0) {
    return null;
  }
  if (usd >= 1_000_000_000) {
    return `$${(usd / 1_000_000_000).toFixed(2)}B`;
  }
  if (usd >= 1_000_000) {
    return `$${(usd / 1_000_000).toFixed(2)}M`;
  }
  if (usd >= 1_000) {
    return `$${(usd / 1_000).toFixed(1)}K`;
  }
  return `$${usd.toFixed(0)}`;
}

export function formatUtcTimeLabel(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return `${new Date(ms).toISOString().slice(11, 16)} UTC`;
}

/** Derives next badge snapshot from an API payload while retaining only genuine prior timestamps. */
export function reduceMarketCapSnapshot(
  prev: MarketCapSnapshot,
  payload: TokenMarketCapResponse | null,
  httpOk: boolean
): MarketCapSnapshot {
  if (!httpOk || !payload) {
    return {
      phase: 'UNAVAILABLE',
      marketCapUsd: null,
      lastUpdatedAt: prev.lastUpdatedAt,
    };
  }

  if (payload.status === 'PENDING_LAUNCH') {
    return {
      phase: 'PENDING_LAUNCH',
      marketCapUsd: null,
      lastUpdatedAt: null,
    };
  }

  const validUsd =
    typeof payload.marketCapUsd === 'number' &&
    Number.isFinite(payload.marketCapUsd) &&
    payload.marketCapUsd > 0
      ? payload.marketCapUsd
      : null;

  if (payload.status === 'UNAVAILABLE' || validUsd === null) {
    return {
      phase: 'UNAVAILABLE',
      marketCapUsd: null,
      lastUpdatedAt: prev.lastUpdatedAt,
    };
  }

  return {
    phase: payload.status === 'STALE' ? 'STALE' : 'LIVE',
    marketCapUsd: validUsd,
    lastUpdatedAt: payload.updatedAt ?? prev.lastUpdatedAt,
  };
}

export function getMarketCapBadgeLabel(snapshot: MarketCapSnapshot): string {
  switch (snapshot.phase) {
    case 'PENDING_LAUNCH':
      return 'TOKEN MARKET CAP · PENDING LAUNCH';
    case 'LOADING':
      return 'TOKEN MARKET CAP · LOADING…';
    case 'UNAVAILABLE': {
      const lastTime = formatUtcTimeLabel(snapshot.lastUpdatedAt);
      return lastTime
        ? `TOKEN MARKET CAP · UNAVAILABLE · LAST ${lastTime}`
        : 'TOKEN MARKET CAP · UNAVAILABLE';
    }
    case 'STALE': {
      const formatted = formatHeroMarketCapUsd(snapshot.marketCapUsd);
      if (!formatted) return 'TOKEN MARKET CAP · UNAVAILABLE';
      const updated = formatUtcTimeLabel(snapshot.lastUpdatedAt);
      return updated
        ? `TOKEN MARKET CAP · ${formatted} · STALE · ${updated}`
        : `TOKEN MARKET CAP · ${formatted} · STALE`;
    }
    case 'LIVE': {
      const formatted = formatHeroMarketCapUsd(snapshot.marketCapUsd);
      if (!formatted) return 'TOKEN MARKET CAP · UNAVAILABLE';
      const updated = formatUtcTimeLabel(snapshot.lastUpdatedAt);
      return updated
        ? `TOKEN MARKET CAP · ${formatted} · UPDATED ${updated}`
        : `TOKEN MARKET CAP · ${formatted}`;
    }
  }
}

export interface HeroMarketCapBadgeProps {
  launchState?: TokenLaunchState;
  refreshIntervalMs?: number;
  fetchImpl?: typeof fetch;
}

export const HeroMarketCapBadge: React.FC<HeroMarketCapBadgeProps> = ({
  launchState,
  refreshIntervalMs = MARKET_CAP_REFRESH_MS,
  fetchImpl,
}) => {
  const effectiveLaunch = launchState ?? getTokenLaunchState();
  const isContractLive = effectiveLaunch.isContractLive;

  const [snapshot, setSnapshot] = useState<MarketCapSnapshot>(() => ({
    phase: isContractLive ? 'LOADING' : 'PENDING_LAUNCH',
    marketCapUsd: null,
    lastUpdatedAt: null,
  }));

  useEffect(() => {
    if (!isContractLive) {
      return;
    }

    let cancelled = false;
    let activeController: AbortController | null = null;
    const doFetch = fetchImpl ?? fetch;

    const refresh = async () => {
      activeController?.abort();
      const ctrl = new AbortController();
      activeController = ctrl;
      try {
        const res = await doFetch('/api/token/market-cap', {
          cache: 'no-store',
          signal: ctrl.signal,
        });
        const data = (await res.json().catch(() => null)) as TokenMarketCapResponse | null;
        if (!cancelled) {
          setSnapshot((prev) => reduceMarketCapSnapshot(prev, data, res.ok));
        }
      } catch {
        if (!cancelled && !ctrl.signal.aborted) {
          setSnapshot((prev) => reduceMarketCapSnapshot(prev, null, false));
        }
      }
    };

    void refresh();
    const timer = globalThis.setInterval(() => {
      void refresh();
    }, refreshIntervalMs);

    return () => {
      cancelled = true;
      activeController?.abort();
      globalThis.clearInterval(timer);
    };
  }, [isContractLive, refreshIntervalMs, fetchImpl]);

  const effectiveSnapshot: MarketCapSnapshot = isContractLive
    ? snapshot
    : { phase: 'PENDING_LAUNCH', marketCapUsd: null, lastUpdatedAt: null };

  const dotClass =
    effectiveSnapshot.phase === 'LIVE'
      ? 'bg-[#57C97B]'
      : effectiveSnapshot.phase === 'STALE'
        ? 'bg-[#E67E22]'
        : 'bg-[#C6DBC1]';

  return (
    <div
      data-testid="hero-market-cap-badge"
      data-status={effectiveSnapshot.phase}
      aria-live="polite"
      className="flex w-full max-w-full items-center justify-center gap-2 px-3 py-1.5 rounded-[8px] bg-[#142015] border border-[#263B2A] text-[#F7F0D9] font-mono text-[11px] font-bold uppercase tracking-[0.06em]"
    >
      <span className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} aria-hidden="true" />
      <span className="truncate">{getMarketCapBadgeLabel(effectiveSnapshot)}</span>
    </div>
  );
};
