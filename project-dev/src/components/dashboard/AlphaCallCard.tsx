'use client';

import React, { useState } from 'react';
import type { AlphaItem } from '@/lib/types';
import { CHAIN_METADATA } from '@/lib/config';
import { Button } from '@/components/ui/Button';
import { TokenArtwork } from './TokenArtwork';
import { getPrimaryMarketUrl } from './AlphaInspectorModal';
import { MarketDataBadge, formatChangePct } from './MarketDataBadge';
import {
  Check,
  Copy,
  ExternalLink,
  Lock,
  Pencil,
  Star,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';

interface AlphaCallCardProps {
  coin: AlphaItem;
  isAdmin?: boolean;
  isStarred?: boolean;
  onInspect?: (coin: AlphaItem) => void;
  onEdit?: (coin: AlphaItem) => void;
  onDelete?: (coin: AlphaItem) => void;
  onToggleWatchlist?: (id: string) => void;
  onSetOutcome?: (id: string, outcome: 'PROFIT' | 'LOSS') => void;
}

export const AlphaCallCard: React.FC<AlphaCallCardProps> = ({
  coin,
  isAdmin,
  isStarred,
  onInspect,
  onEdit,
  onDelete,
  onToggleWatchlist,
  onSetOutcome,
}) => {
  const [copied, setCopied] = useState(false);
  const chainMeta = CHAIN_METADATA[coin.chain] || CHAIN_METADATA.SOL;
  const serial = coin.serialTag || 'EXP01';
  const marketUrl = getPrimaryMarketUrl(coin);

  const handleCopyCa = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!coin.ca) return;
    navigator.clipboard.writeText(coin.ca);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isWatchlist = coin.callType === 'WATCHLIST';
  const isCompleted = !isWatchlist && coin.outcome === 'PROFIT';
  const isLoss = !isWatchlist && coin.outcome === 'LOSS';
  const isPending = !isWatchlist && !isCompleted && !isLoss;

  // Distinguish Entry MC and Current MC visually
  const entryMcDisplay = coin.entryMarketCap || '—';
  const currentMcDisplay = coin.marketCap || '—';

  return (
    <article
      className="group relative bg-surface border border-default rounded-card p-5 flex flex-col justify-between h-full hover:bg-elevated hover:border-strong transition-colors duration-150"
    >
      {/* 1. TOP SECTION: Badges, Token Identity, Thesis & DexScreener Button */}
      <div className="space-y-3">
        {/* Top Header Row */}
        <div className="flex items-center justify-between gap-1.5 pb-2.5 text-xs font-mono">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 rounded-badge border border-mint-700 bg-mint-900/40 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
              <Target className="w-3 h-3 text-mint-400" />
              <span>
                {coin.callType === 'WATCHLIST'
                  ? 'WATCHLIST · RESEARCH'
                  : coin.callType === 'MAX_ALPHA' || coin.isMaxAlpha
                    ? 'ALPHA CALL · PRO MAX'
                    : 'ALPHA CALL'}
              </span>
            </span>

            {isWatchlist ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em] bg-mint-900/40 border border-mint-700 text-mint-300">
                <span className="w-1.5 h-1.5 rounded-full bg-status-success" />
                <span>RESEARCH</span>
              </span>
            ) : (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${isCompleted
                  ? 'border border-mint-700 bg-mint-900/40 text-mint-300'
                  : isLoss
                    ? 'border border-status-error/40 bg-status-error/10 text-status-error'
                    : 'border border-mint-700 bg-mint-900/40 text-mint-300'
                  }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${isCompleted ? 'bg-status-success' : isLoss ? 'bg-status-error' : 'bg-status-success'
                    }`}
                />
                <span>{isCompleted ? 'PROFIT ✓' : isLoss ? 'LOSS ✕' : 'ACTIVE'}</span>
              </span>
            )}

            <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-secondary">
              {coin.chain === 'ROBIN' ? 'ROBIN' : coin.chain}
            </span>

            <MarketDataBadge item={coin} />
          </div>

          <div className="relative z-10 flex items-center gap-1.5 shrink-0 text-text-secondary font-mono text-xs">
            <span className="text-mint-400 font-bold">{serial}</span>

            {/* Admin Controls */}
            {isAdmin && onEdit && (
              <Button
                variant="secondary"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onEdit(coin);
                }}
                className="h-auto px-2 py-0.5 text-xs text-text-secondary hover:text-mint-400 gap-1"
                title="Edit Call"
                aria-label="Edit Call"
              >
                <Pencil className="w-2.5 h-2.5" />
                <span>EDIT</span>
              </Button>
            )}

            {isAdmin && onDelete && (
              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(coin);
                }}
                className="w-7 h-7 p-0 text-text-secondary hover:text-status-error"
                title="Delete Call"
                aria-label="Delete Call"
              >
                <Trash2 className="w-3 h-3" />
              </Button>
            )}

            {/* Watchlist Star */}
            {onToggleWatchlist && (
              <Button
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleWatchlist(coin.id);
                }}
                className="w-7 h-7 p-0 hover:bg-elevated"
                title={isStarred ? 'Unpin from My Pinned Posts (Watchlist)' : 'Pin to My Pinned Posts (Watchlist)'}
                aria-label={isStarred ? 'Remove from My Pinned Posts (Watchlist)' : 'Add to My Pinned Posts (Watchlist)'}
              >
                <Star
                  className={`w-3.5 h-3.5 ${isStarred ? 'text-status-warning fill-status-warning' : 'text-text-tertiary'
                    }`}
                />
              </Button>
            )}
          </div>
        </div>

        {/* Token Identity: Real Onchain Logo + Name & Ticker */}
        <div className="flex items-center gap-3 pt-0.5">
          <TokenArtwork
            art={coin.art}
            logoUrl={coin.logoUrl}
            ticker={coin.ticker}
            size="sm"
            chain={coin.chain}
            quoteToken={coin.quoteToken}
            locked={coin.locked}
          />
          <div className="min-w-0 flex-1">
            <h3 className="font-sans font-extrabold text-base text-text-primary truncate leading-tight">
              <button
                type="button"
                aria-label={`Inspect ${coin.name} (${coin.ticker}) call`}
                onClick={() => onInspect?.(coin)}
                className="text-left cursor-pointer hover:text-mint-400 group-hover:text-mint-400 transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2 rounded after:absolute after:inset-0 after:z-0"
              >
                {coin.name}
              </button>
            </h3>
            <div className="flex items-center justify-between gap-2 mt-0.5">
              <p className="font-mono text-xs text-mint-400 font-bold">
                {coin.ticker} • {chainMeta.label}
              </p>
              {coin.age && (
                <span className="font-mono text-xs text-text-tertiary">{coin.age}</span>
              )}
            </div>
          </div>
        </div>

        {/* Call Summary / Thesis */}
        {coin.summary ? (
          <p className="font-sans text-xs text-text-secondary leading-relaxed line-clamp-2 min-h-[32px]">
            {coin.summary}
          </p>
        ) : (
          <div className="min-h-[32px]" />
        )}

        {/* Primary Action Button: Open Chart on DexScreener */}
        {marketUrl && !coin.locked ? (
          <a
            href={marketUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 inline-flex items-center justify-between w-full h-10 px-3.5 rounded-input bg-graphite-850 hover:bg-elevated text-text-primary font-sans text-xs font-bold transition-colors focus:ring-2 focus:ring-focus focus:ring-offset-2"
          >
            <span className="flex items-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5 text-mint-400" />
              <span>Open Chart on DexScreener</span>
            </span>
            <span className="text-mint-400">↗</span>
          </a>
        ) : (
          <div className="h-10 w-full rounded-input bg-graphite-850 flex items-center justify-center text-xs font-mono text-text-tertiary">
            {coin.locked ? '🔒 Chart Locked' : '— Direct DEX Call —'}
          </div>
        )}
      </div>

      {/* 2. MIDDLE & BOTTOM SECTION: Distinguishable Valuations + Risk & TP Telemetry (Alpha) or Research Telemetry (Watchlist) */}
      <div className="mt-4 pt-3 border-t border-default space-y-2">
        {isWatchlist ? (
          <div className="grid grid-cols-2 gap-2 font-mono text-xs">
            {/* Current Market Cap + 24h Change */}
            <div className="min-h-[68px] p-2.5 rounded-input bg-graphite-850 flex flex-col justify-between gap-1">
              <div className="text-[11px] text-mint-400 uppercase font-bold tracking-wider flex items-center justify-between gap-1 whitespace-nowrap">
                <span>CURRENT MC</span>
                {coin.change24hPct !== null && (
                  <span
                    className={`text-[11px] font-bold shrink-0 tnum ${coin.change24hPct < 0 ? 'text-price-down' : 'text-price-up'
                      }`}
                  >
                    {formatChangePct(coin.change24hPct)}
                  </span>
                )}
              </div>
              <div className="text-base font-black text-mint-400 truncate tnum">
                {currentMcDisplay}
              </div>
            </div>

            {/* 24h Volume / Research Track */}
            <div className="min-h-[68px] p-2.5 rounded-input bg-graphite-850 flex flex-col justify-between gap-1">
              <div className="text-[11px] text-text-secondary uppercase font-bold tracking-wider whitespace-nowrap">
                {coin.volume24h && coin.volume24h !== '—' ? '24H VOLUME' : 'RESEARCH TRACK'}
              </div>
              <div className="text-sm font-extrabold text-text-primary truncate tnum">
                {coin.volume24h && coin.volume24h !== '—' ? coin.volume24h : chainMeta.label}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Entry MC vs Current MC: Visually Distinguishable per Section 5.1 */}
            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
              {/* Entry Market Cap */}
              <div className="min-h-[68px] p-2.5 rounded-input bg-graphite-850 flex flex-col justify-between gap-1">
                <div className="text-[11px] text-text-secondary uppercase font-bold tracking-wider whitespace-nowrap">
                  ENTRY MC
                </div>
                <div className="text-base font-extrabold text-text-primary truncate tnum">
                  {entryMcDisplay}
                </div>
              </div>

              {/* Current Market Cap + 24h Change */}
              <div className="min-h-[68px] p-2.5 rounded-input bg-graphite-850 flex flex-col justify-between gap-1">
                <div className="text-[11px] text-mint-400 uppercase font-bold tracking-wider flex items-center justify-between gap-1 whitespace-nowrap">
                  <span>CURRENT MC</span>
                  {coin.change24hPct !== null && (
                    <span
                      className={`text-[11px] font-bold shrink-0 tnum ${coin.change24hPct < 0 ? 'text-price-down' : 'text-price-up'
                        }`}
                    >
                      {formatChangePct(coin.change24hPct)}
                    </span>
                  )}
                </div>
                <div className="text-base font-black text-mint-400 truncate tnum">
                  {currentMcDisplay}
                </div>
              </div>
            </div>

            {/* 2x2 Clean Metric Grid: Risk, Stop Loss, Take Profits */}
            <div className="grid grid-cols-2 gap-2 font-mono text-xs">
              {/* Risk Ratio */}
              <div className="min-h-[68px] p-2.5 rounded-input bg-graphite-850 flex flex-col justify-between gap-1">
                <div className="text-[11px] text-text-secondary uppercase font-bold tracking-wider whitespace-nowrap">
                  RISK RATIO
                </div>
                <div className="flex items-center justify-between gap-1.5 min-w-0">
                  <span className="font-bold text-text-primary text-xs whitespace-nowrap tnum">
                    Lvl {coin.risk}/5
                  </span>
                  <span className="px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 text-mint-300 font-semibold text-[10px] uppercase tracking-[0.05em] truncate">
                    {!coin.riskRewardRatio || /^Risk\s*Lvl/i.test(coin.riskRewardRatio)
                      ? coin.risk >= 4
                        ? 'HIGH'
                        : coin.risk <= 2
                          ? 'LOW'
                          : 'MID'
                      : coin.riskRewardRatio}
                  </span>
                </div>
              </div>

              {/* Stop Loss (SL) */}
              <div className="min-h-[68px] p-2.5 rounded-input bg-graphite-850 flex flex-col justify-between gap-1">
                <div className="text-[11px] text-text-secondary uppercase font-bold tracking-wider whitespace-nowrap">
                  STOP LOSS (SL)
                </div>
                <div className="text-xs font-extrabold text-status-warning truncate">
                  {coin.stopLoss || '-25% SL'}
                </div>
              </div>
            </div>

            {/* Target Take Profits Row */}
            <div className="p-2.5 rounded-input bg-graphite-850 flex items-center justify-between gap-2 font-mono text-xs">
              <div className="text-xs text-text-secondary uppercase font-bold tracking-wider flex items-center gap-1 shrink-0">
                <Target className="w-3 h-3 text-mint-400" />
                <span>TARGET TP:</span>
              </div>
              <div className="flex flex-wrap items-center gap-1 justify-end">
                {coin.takeProfits && coin.takeProfits.length > 0 ? (
                  coin.takeProfits.slice(0, 3).map((tp) => (
                    <span
                      key={tp.label}
                      className={`px-2 py-0.5 rounded-badge text-[10px] font-semibold uppercase tracking-[0.05em] border ${tp.hit
                        ? 'border-mint-700 bg-mint-900/40 text-mint-300'
                        : 'border-graphite-600 bg-graphite-750 text-text-secondary'
                        }`}
                    >
                      {tp.label}
                      {tp.hit ? ' ✓' : ''}
                    </span>
                  ))
                ) : (
                  <span className="text-text-tertiary text-xs">2x • 5x • 10x</span>
                )}
              </div>
            </div>
          </>
        )}

        {/* Contract Address Bar */}
        {coin.locked ? (
          <div className="h-10 px-3 rounded-input bg-graphite-850 flex items-center justify-center gap-1.5 font-sans text-xs text-status-warning font-semibold">
            <Lock className="w-3.5 h-3.5" />
            <span>Connect Wallet to Reveal CA</span>
          </div>
        ) : coin.ca ? (
          <div className="h-10 px-3 rounded-input bg-graphite-850 flex items-center justify-between gap-2 font-mono text-xs">
            <span className="text-text-secondary text-xs shrink-0 font-bold">CA:</span>
            <span className="text-text-primary truncate tnum">{coin.ca}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCopyCa}
              className="relative z-10 h-auto text-mint-400 hover:text-text-primary font-bold gap-1 shrink-0 px-2 py-1"
              aria-label={`Copy ${coin.ticker} contract address`}
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="text-xs">{copied ? 'COPIED' : 'COPY'}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </article>
  );
};
