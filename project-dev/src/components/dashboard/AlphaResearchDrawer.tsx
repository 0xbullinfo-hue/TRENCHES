'use client';

import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { AlphaItem, AlphaLifecycleState } from '@/lib/types';
import { CHAIN_METADATA, DEFAULT_RESEARCH_ATTRIBUTION } from '@/lib/config';
import { Button } from '@/components/ui/Button';
import { getPrimaryMarketUrl } from './AlphaInspectorModal';
import { MarketDataBadge, formatChangePct } from './MarketDataBadge';
import { TokenArtwork } from './TokenArtwork';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Lock,
  Pin,
  PinOff,
  Target,
  X,
} from 'lucide-react';

const LazyAlphaChart = lazy(() => import('./AlphaChartLazy'));

export interface AlphaResearchDrawerProps {
  token: AlphaItem | null;
  onClose: () => void;
  isStarred?: boolean;
  onToggleWatchlist?: (id: string) => void;
  showAdminControls?: boolean;
  onEdit?: (token: AlphaItem) => void;
}

function lifecycleLabel(state: AlphaLifecycleState | undefined): string {
  switch (state) {
    case 'TP_PARTIAL':
      return 'TP Partial';
    case 'CLOSED_PROFIT':
      return 'Closed Profit';
    case 'CLOSED_LOSS':
      return 'Closed Loss';
    case 'INVALIDATED':
      return 'Invalidated';
    case 'ACTIVE':
    default:
      return 'Active';
  }
}

function lifecycleBadgeClasses(state: AlphaLifecycleState | undefined): string {
  switch (state) {
    case 'CLOSED_LOSS':
    case 'INVALIDATED':
      return 'border-status-error/40 bg-status-error/10 text-status-error';
    case 'TP_PARTIAL':
    case 'CLOSED_PROFIT':
    case 'ACTIVE':
    default:
      return 'border-mint-700 bg-mint-900/40 text-mint-300';
  }
}

export const AlphaResearchDrawer: React.FC<AlphaResearchDrawerProps> = ({
  token,
  onClose,
  isStarred = false,
  onToggleWatchlist,
}) => {
  const [thesisOpen, setThesisOpen] = useState(true);
  const [tokenOpen, setTokenOpen] = useState(true);
  const [metaOpen, setMetaOpen] = useState(true);
  const [copiedCa, setCopiedCa] = useState(false);

  const drawerRef = useRef<HTMLElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const copyTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!token) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow ?? '';
    document.body.style.overflow = 'hidden';
    const t = setTimeout(() => closeBtnRef.current?.focus(), 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab' && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (prevFocusRef.current && typeof prevFocusRef.current.focus === 'function') {
        prevFocusRef.current.focus();
      }
    };
  }, [token, onClose]);

  if (!token) return null;

  const chainMeta = CHAIN_METADATA[token.chain] || CHAIN_METADATA.SOL;
  const primaryMarketUrl = getPrimaryMarketUrl(token);
  const isWatchlist = token.callType === 'WATCHLIST';
  const lifecycleState: AlphaLifecycleState =
    token.lifecycleState ??
    (token.outcome === 'PROFIT'
      ? 'CLOSED_PROFIT'
      : token.outcome === 'LOSS'
        ? 'CLOSED_LOSS'
        : token.takeProfits?.some((tp) => tp.hit)
          ? 'TP_PARTIAL'
          : 'ACTIVE');
  const lifecycleEvents =
    token.lifecycleEvents && token.lifecycleEvents.length > 0
      ? token.lifecycleEvents
      : [
          {
            id: `${token.id}:init`,
            state: lifecycleState,
            at: token.publishedAt || token.updatedAt || '',
            note: 'Published to feed',
          },
        ];

  const attribution = token.contributorAttribution || token.caller || DEFAULT_RESEARCH_ATTRIBUTION;

  const handleCopyCa = async () => {
    if (!token.ca) return;
    try {
      await navigator.clipboard.writeText(token.ca);
      setCopiedCa(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCa(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      data-testid="alpha-research-drawer-backdrop"
    >
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close research drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-graphite-950/80 cursor-default"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="alpha-research-drawer-title"
        data-testid="alpha-research-drawer"
        className="relative z-10 w-full sm:w-[520px] max-w-full bg-canvas border-l border-default flex flex-col h-full overflow-hidden"
      >
        {/* Header */}
        <div className="shrink-0 px-5 py-4 bg-surface border-b border-default flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <TokenArtwork
              ticker={token.ticker}
              chain={token.chain}
              logoUrl={token.logoUrl}
              art={token.art}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-badge border border-mint-700 bg-mint-900/40 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-mint-300">
                  {token.callType === 'MAX_ALPHA' || token.isMaxAlpha ? 'MAX ALPHA' : 'ALPHA CALL'}
                </span>
                <span
                  data-testid="alpha-drawer-lifecycle-badge"
                  className={`px-2 py-0.5 rounded-badge border font-mono text-[10px] font-semibold uppercase tracking-[0.05em] ${lifecycleBadgeClasses(
                    lifecycleState
                  )}`}
                >
                  {lifecycleLabel(lifecycleState)}
                </span>
                <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase text-text-secondary">
                  {chainMeta.short}
                </span>
              </div>
              <h2
                id="alpha-research-drawer-title"
                className="font-sans text-base font-bold text-text-primary truncate mt-1"
              >
                {token.name} <span className="font-mono text-mint-400">{token.ticker}</span>
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleWatchlist && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onToggleWatchlist(token.id)}
                aria-label={isStarred ? 'Unpin Alpha post' : 'Pin Alpha post'}
                className="h-9 px-2.5 border border-default text-text-secondary hover:text-mint-400"
              >
                {isStarred ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
              </Button>
            )}
            <button
              ref={closeBtnRef}
              type="button"
              data-testid="alpha-research-drawer-close"
              onClick={onClose}
              aria-label="Close research drawer"
              className="h-9 w-9 rounded-input bg-elevated hover:bg-graphite-700 border border-default text-text-secondary hover:text-text-primary inline-flex items-center justify-center transition-colors focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Independently scrollable body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Collapsible Group 1: Thesis */}
          <section className="bg-surface border border-default rounded-card p-5 space-y-3">
            <button
              type="button"
              aria-expanded={thesisOpen}
              data-testid="drawer-section-thesis"
              onClick={() => setThesisOpen((v) => !v)}
              className="w-full flex items-center justify-between text-left font-mono text-xs font-bold uppercase tracking-wider text-text-primary focus:outline-none focus:ring-2 focus:ring-focus rounded-badge"
            >
              <span>Thesis</span>
              {thesisOpen ? <ChevronDown className="w-4 h-4 text-text-secondary" /> : <ChevronRight className="w-4 h-4 text-text-secondary" />}
            </button>

            {thesisOpen && (
              <div className="space-y-4 pt-1">
                <p className="font-sans text-research-body text-text-secondary leading-relaxed">
                  {token.summary || 'Research thesis summary available for verified members.'}
                </p>

                {!isWatchlist && (
                  <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                    <div className="p-3 rounded-input bg-graphite-850">
                      <div className="text-[11px] text-text-tertiary uppercase">Risk Ratio</div>
                      <div className="text-text-primary font-bold mt-0.5">
                        Lvl {token.risk}/5 · {token.riskRewardRatio || '1:4 R:R'}
                      </div>
                    </div>
                    <div className="p-3 rounded-input bg-graphite-850">
                      <div className="text-[11px] text-text-tertiary uppercase">Stop Loss</div>
                      <div className="text-status-warning font-bold mt-0.5">
                        {token.stopLoss || '-25% SL'}
                      </div>
                    </div>
                  </div>
                )}

                {!isWatchlist && token.takeProfits && token.takeProfits.length > 0 && (
                  <div className="p-3 rounded-input bg-graphite-850 flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="text-text-secondary uppercase font-semibold inline-flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-mint-400" />
                      Target TP
                    </span>
                    <div className="flex flex-wrap gap-1.5 justify-end">
                      {token.takeProfits.map((tp) => (
                        <span
                          key={tp.label}
                          className={`px-2 py-0.5 rounded-badge border text-[11px] font-semibold ${
                            tp.hit
                              ? 'border-mint-700 bg-mint-900/40 text-mint-300'
                              : 'border-graphite-600 bg-graphite-750 text-text-secondary'
                          }`}
                        >
                          {tp.label}
                          {tp.targetMc ? ` (${tp.targetMc})` : ''}
                          {tp.hit ? ' ✓' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <Suspense
                  fallback={
                    <div className="rounded-input bg-graphite-850 border border-default p-4 text-center font-mono text-xs text-text-tertiary">
                      Loading trajectory chart...
                    </div>
                  }
                >
                  <LazyAlphaChart token={token} />
                </Suspense>
              </div>
            )}
          </section>

          {/* Collapsible Group 2: Token */}
          <section className="bg-surface border border-default rounded-card p-5 space-y-3">
            <button
              type="button"
              aria-expanded={tokenOpen}
              data-testid="drawer-section-token"
              onClick={() => setTokenOpen((v) => !v)}
              className="w-full flex items-center justify-between text-left font-mono text-xs font-bold uppercase tracking-wider text-text-primary focus:outline-none focus:ring-2 focus:ring-focus rounded-badge"
            >
              <span>Token</span>
              {tokenOpen ? <ChevronDown className="w-4 h-4 text-text-secondary" /> : <ChevronRight className="w-4 h-4 text-text-secondary" />}
            </button>

            {tokenOpen && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <MarketDataBadge item={token} />
                  {token.change24hPct !== null && (
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        token.change24hPct < 0 ? 'text-price-down' : 'text-price-up'
                      }`}
                    >
                      24h: {formatChangePct(token.change24hPct)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  {!isWatchlist && (
                    <div className="p-3 rounded-input bg-graphite-850">
                      <div className="text-[11px] text-text-tertiary uppercase">Entry MC</div>
                      <div className="text-text-primary font-bold mt-0.5 tabular-nums">
                        {token.entryMarketCap || '—'}
                      </div>
                    </div>
                  )}
                  <div className="p-3 rounded-input bg-graphite-850">
                    <div className="text-[11px] text-mint-400 uppercase">Current MC</div>
                    <div className="text-mint-400 font-bold mt-0.5 tabular-nums">
                      {token.marketCap || '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-input bg-graphite-850">
                    <div className="text-[11px] text-text-tertiary uppercase">24h Volume</div>
                    <div className="text-text-primary font-bold mt-0.5 tabular-nums">
                      {token.volume24h || '—'}
                    </div>
                  </div>
                  <div className="p-3 rounded-input bg-graphite-850">
                    <div className="text-[11px] text-text-tertiary uppercase">Net Inflow</div>
                    <div className="text-text-primary font-bold mt-0.5 tabular-nums">
                      {token.netInflow24h || '—'}
                    </div>
                  </div>
                </div>

                {token.locked ? (
                  <div className="p-3 rounded-input bg-graphite-850 flex items-center justify-center gap-2 font-sans text-xs text-status-warning font-semibold">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Connect and verify wallet to reveal contract address</span>
                  </div>
                ) : token.ca ? (
                  <div className="p-3 rounded-input bg-graphite-850 flex items-center justify-between gap-2 font-mono text-xs">
                    <span className="text-text-secondary shrink-0 font-bold">CA:</span>
                    <span className="text-text-primary truncate tabular-nums">{token.ca}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handleCopyCa}
                      className="h-8 px-2 text-mint-400 hover:text-text-primary font-bold gap-1 shrink-0"
                    >
                      {copiedCa ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCa ? 'COPIED' : 'COPY'}</span>
                    </Button>
                  </div>
                ) : null}

                {!token.locked && (
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={primaryMarketUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-input bg-transparent border border-accent text-mint-400 hover:bg-mint-900/40 font-mono text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-focus"
                    >
                      <span>Open Market</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {(token.links || []).slice(1, 4).map((lnk) => (
                      <a
                        key={lnk.href}
                        href={lnk.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-input bg-elevated border border-default hover:border-strong text-text-secondary hover:text-text-primary font-mono text-xs transition-colors focus:outline-none focus:ring-2 focus:ring-focus"
                      >
                        <span>{lnk.label}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Collapsible Group 3: Meta & Append-Only Lifecycle History */}
          <section className="bg-surface border border-default rounded-card p-5 space-y-3">
            <button
              type="button"
              aria-expanded={metaOpen}
              data-testid="drawer-section-meta"
              onClick={() => setMetaOpen((v) => !v)}
              className="w-full flex items-center justify-between text-left font-mono text-xs font-bold uppercase tracking-wider text-text-primary focus:outline-none focus:ring-2 focus:ring-focus rounded-badge"
            >
              <span>Meta</span>
              {metaOpen ? <ChevronDown className="w-4 h-4 text-text-secondary" /> : <ChevronRight className="w-4 h-4 text-text-secondary" />}
            </button>

            {metaOpen && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <div className="p-3 rounded-input bg-graphite-850">
                    <div className="text-[11px] text-text-tertiary uppercase">Attribution</div>
                    <div data-testid="alpha-drawer-attribution" className="text-text-primary font-semibold mt-0.5 truncate">
                      {attribution}
                    </div>
                  </div>
                  <div className="p-3 rounded-input bg-graphite-850">
                    <div className="text-[11px] text-text-tertiary uppercase">Published</div>
                    <div className="text-text-primary font-semibold mt-0.5 truncate">
                      {token.age || 'Recent'} {token.serialTag ? `· ${token.serialTag}` : ''}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-text-tertiary">
                    Lifecycle History
                  </div>
                  <ol data-testid="alpha-drawer-lifecycle-history" className="space-y-1.5">
                    {lifecycleEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="p-2.5 rounded-input bg-graphite-850 flex items-center justify-between gap-2 font-mono text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Clock className="w-3.5 h-3.5 text-mint-400 shrink-0" />
                          <span className="text-text-primary font-semibold">{lifecycleLabel(ev.state)}</span>
                          {ev.note && (
                            <span className="text-text-tertiary truncate">— {ev.note}</span>
                          )}
                        </div>
                        {ev.at && (
                          <span className="text-[11px] text-text-tertiary shrink-0 tabular-nums">
                            {new Date(ev.at).toLocaleDateString()}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
