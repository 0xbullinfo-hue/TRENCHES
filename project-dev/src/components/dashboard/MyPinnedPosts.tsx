'use client';

import React, { useMemo, useState } from 'react';
import type { AlphaItem, Campaign, FavoritePostKind, FavoritePostRecord } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { ArrowUpRight, PinOff, RadioTower, Star, Target, Zap } from 'lucide-react';

export interface MyPinnedPostsProps {
  favorites: FavoritePostRecord[];
  alphas: AlphaItem[];
  campaigns: Campaign[];
  membershipTier: 'FREE' | 'MEMBER' | 'PRO';
  isAdmin?: boolean;
  onOpenAlpha: (coin: AlphaItem, destination: 'ALPHA' | 'MAX_ALPHA') => void;
  onOpenRaid: (campaignId: string) => void;
  onUnpin: (kind: FavoritePostKind, id: string) => void;
  onBrowseWorkspace?: (ws: 'ALPHA' | 'MAX_ALPHA' | 'SOCIAL' | 'ALPHA_FEED' | 'RAIDS') => void;
}

type PinnedFilter = 'ALL' | 'ALPHA' | 'MAX_ALPHA' | 'RAID';

interface ResolvedPinnedItem {
  key: string;
  id: string;
  storedKind: FavoritePostKind;
  displayKind: FavoritePostKind;
  title: string;
  subtitle: string;
  meta: string;
  badgeLabel: string;
  badgeClass: string;
  targetWorkspace: 'ALPHA' | 'MAX_ALPHA' | 'SOCIAL';
  alpha?: AlphaItem;
  campaign?: Campaign;
  createdAt: string;
}

const PREVIEW_LIMIT = 4;

export const MyPinnedPosts: React.FC<MyPinnedPostsProps> = ({
  favorites,
  alphas,
  campaigns,
  membershipTier,
  isAdmin: _isAdmin = false,
  onOpenAlpha,
  onOpenRaid,
  onUnpin,
  onBrowseWorkspace,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<PinnedFilter>('ALL');
  const [expanded, setExpanded] = useState(false);

  const isProTier = membershipTier === 'PRO';
  const isMemberOrAbove = isProTier || membershipTier === 'MEMBER';

  const resolvedItems = useMemo<ResolvedPinnedItem[]>(() => {
    const alphasById = new Map(alphas.map((a) => [a.id, a]));
    const campaignsById = new Map(campaigns.map((c) => [c.id, c]));
    const dedup = new Map<string, ResolvedPinnedItem>();

    for (const fav of favorites) {
      if (fav.kind === 'RAID') {
        const campaign = campaignsById.get(fav.id);
        if (!campaign) continue;
        const key = `RAID:${fav.id}`;
        if (dedup.has(key)) continue;

        dedup.set(key, {
          key,
          id: fav.id,
          storedKind: 'RAID',
          displayKind: 'RAID',
          title: campaign.title,
          subtitle: campaign.rewardAmount ? `Reward ${campaign.rewardAmount}` : 'Community Campaign',
          meta: campaign.status === 'ACTIVE' ? 'Live Raid' : campaign.status,
          badgeLabel: 'RAID',
          badgeClass: 'bg-graphite-750 text-text-tertiary border-graphite-600',
          targetWorkspace: 'SOCIAL',
          campaign,
          createdAt: fav.createdAt,
        });
        continue;
      }

      const alpha = alphasById.get(fav.id);
      if (!alpha || alpha.callType === 'WATCHLIST') continue;

      const isMaxAlphaItem =
        alpha.callType === 'MAX_ALPHA' ||
        Boolean(alpha.isMaxAlpha) ||
        (Boolean(alpha.destinations?.includes('MAX_ALPHA')) && !alpha.destinations?.includes('ALPHA'));

      // Enforce tier permissions strictly so favourites never become a restricted-content bypass
      if (!isMemberOrAbove) continue;
      if (isMaxAlphaItem && !isProTier) continue;

      const displayKind: FavoritePostKind = isMaxAlphaItem ? 'MAX_ALPHA' : 'ALPHA';
      const key = `CALL:${fav.id}`;
      if (dedup.has(key)) continue;

      dedup.set(key, {
        key,
        id: fav.id,
        storedKind: fav.kind,
        displayKind,
        title: alpha.name,
        subtitle: alpha.ticker,
        meta: `${alpha.chain} · MC ${alpha.marketCap || '—'} · ${alpha.riskRewardRatio || `Lvl ${alpha.risk}/5`}`,
        badgeLabel: displayKind === 'MAX_ALPHA' ? 'MAX ALPHA' : 'ALPHA CALL',
        badgeClass: 'bg-mint-900/40 text-mint-300 border-mint-700',
        targetWorkspace: displayKind === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA',
        alpha,
        createdAt: fav.createdAt,
      });
    }

    return Array.from(dedup.values()).sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [favorites, alphas, campaigns, isMemberOrAbove, isProTier]);

  const counts = useMemo(() => {
    const out = { ALL: resolvedItems.length, ALPHA: 0, MAX_ALPHA: 0, RAID: 0 };
    for (const item of resolvedItems) {
      if (item.displayKind === 'ALPHA') out.ALPHA += 1;
      else if (item.displayKind === 'MAX_ALPHA') out.MAX_ALPHA += 1;
      else if (item.displayKind === 'RAID') out.RAID += 1;
    }
    return out;
  }, [resolvedItems]);

  const effectiveFilter: PinnedFilter =
    categoryFilter === 'MAX_ALPHA' && !isProTier
      ? 'ALL'
      : categoryFilter === 'ALPHA' && !isMemberOrAbove
      ? 'ALL'
      : categoryFilter;

  const filteredItems = useMemo(() => {
    if (effectiveFilter === 'ALL') return resolvedItems;
    return resolvedItems.filter((item) => item.displayKind === effectiveFilter);
  }, [resolvedItems, effectiveFilter]);

  const visibleItems = expanded ? filteredItems : filteredItems.slice(0, PREVIEW_LIMIT);
  const hasMore = filteredItems.length > PREVIEW_LIMIT;

  const filterOptions: Array<{ id: PinnedFilter; label: string; count: number; show: boolean }> = [
    { id: 'ALL', label: 'All', count: counts.ALL, show: true },
    { id: 'ALPHA', label: 'Alpha', count: counts.ALPHA, show: isMemberOrAbove },
    { id: 'MAX_ALPHA', label: 'Max Alpha', count: counts.MAX_ALPHA, show: isProTier },
    { id: 'RAID', label: 'Raid', count: counts.RAID, show: true },
  ];

  return (
    <section
      id="pinned-posts"
      data-testid="my-pinned-posts"
      aria-labelledby="my-pinned-posts-heading"
      className="bg-surface border border-default rounded-card p-5 space-y-4 flex flex-col justify-between"
    >
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-default">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-input bg-graphite-850 flex items-center justify-center text-text-primary shrink-0">
              <Star className="w-4 h-4 text-mint-400" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="my-pinned-posts-heading"
                  className="font-sans text-section-title text-text-primary tracking-tight"
                >
                  My Pinned Posts
                </h2>
                <span className="px-2 py-0.5 rounded-badge bg-graphite-750 border border-graphite-600 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-text-tertiary tabular-nums">
                  {counts.ALL}
                </span>
              </div>
              <p className="font-sans text-xs text-text-secondary">
                Saved Alpha Calls, Max Alpha setups &amp; Raid campaigns
              </p>
            </div>
          </div>

          {resolvedItems.length > 0 && (
            <div
              role="group"
              aria-label="Filter pinned posts by category"
              className="flex items-center gap-1 flex-wrap"
            >
              {filterOptions
                .filter((opt) => opt.show)
                .map((opt) => {
                  const active = effectiveFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`pinned-filter-${opt.id.toLowerCase()}`}
                      onClick={() => setCategoryFilter(opt.id)}
                      className={`h-8 px-2.5 rounded-badge font-mono text-[11px] font-semibold border transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring ${
                        active
                          ? 'bg-elevated border-accent text-mint-400'
                          : 'bg-input border-default text-text-secondary hover:text-text-primary hover:border-strong'
                      }`}
                    >
                      {opt.label} ({opt.count})
                    </button>
                  );
                })}
            </div>
          )}
        </div>

        {resolvedItems.length === 0 ? (
          <div
            data-testid="pinned-posts-empty"
            className="rounded-input bg-graphite-850 p-5 text-center space-y-3"
          >
            <div className="space-y-1">
              <p className="font-sans text-xs font-semibold text-text-primary uppercase tracking-wide">
                No Pinned Posts Yet
              </p>
              <p className="font-sans text-xs text-text-secondary max-w-md mx-auto leading-relaxed">
                Click the star button on any Alpha Call, Max Alpha setup (Pro), or Raid campaign card to pin it here for quick tracking.
              </p>
            </div>
            {onBrowseWorkspace && (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                {isMemberOrAbove && (
                  <Button
                    type="button"
                    theme="ink"
                    variant="secondary"
                    size="sm"
                    onClick={() => onBrowseWorkspace('ALPHA')}
                    className="h-10 px-3 text-xs font-mono gap-1.5"
                  >
                    <Target className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
                    <span>Browse Alpha Calls</span>
                  </Button>
                )}
                {isProTier && (
                  <Button
                    type="button"
                    theme="ink"
                    variant="secondary"
                    size="sm"
                    onClick={() => onBrowseWorkspace('MAX_ALPHA')}
                    className="h-10 px-3 text-xs font-mono gap-1.5"
                  >
                    <Zap className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
                    <span>Browse Max Alpha</span>
                  </Button>
                )}
                <Button
                  type="button"
                  theme="ink"
                  variant="secondary"
                  size="sm"
                  onClick={() => onBrowseWorkspace('SOCIAL')}
                  className="h-10 px-3 text-xs font-mono gap-1.5"
                >
                  <RadioTower className="w-3.5 h-3.5 text-text-secondary" aria-hidden="true" />
                  <span>Browse Raids</span>
                </Button>
              </div>
            )}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-input bg-graphite-850 p-4 text-center space-y-2">
            <p className="font-sans text-xs text-text-secondary">
              No pinned posts match this category filter.
            </p>
            <Button
              type="button"
              theme="ink"
              variant="ghost"
              size="sm"
              onClick={() => setCategoryFilter('ALL')}
              className="h-10 px-3 text-xs font-mono text-mint-400"
            >
              Show All ({counts.ALL})
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            {visibleItems.map((item) => (
              <div
                key={item.key}
                data-testid={`pinned-post-item-${item.id}`}
                onClick={() => {
                  if (item.alpha) {
                    onOpenAlpha(item.alpha, item.targetWorkspace === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA');
                  } else if (item.campaign) {
                    onOpenRaid(item.campaign.id);
                  }
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (item.alpha) {
                      onOpenAlpha(item.alpha, item.targetWorkspace === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA');
                    } else if (item.campaign) {
                      onOpenRaid(item.campaign.id);
                    }
                  }
                }}
                className="group rounded-input bg-graphite-850 hover:bg-elevated px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors cursor-pointer focus:ring-2 focus:ring-focus focus:ring-offset-2 tl-focus-ring"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-badge border font-mono text-[10px] font-semibold uppercase tracking-[0.05em] shrink-0 ${item.badgeClass}`}
                    >
                      {item.displayKind === 'RAID' ? (
                        <RadioTower className="w-2.5 h-2.5 text-text-secondary" aria-hidden="true" />
                      ) : item.displayKind === 'MAX_ALPHA' ? (
                        <Zap className="w-2.5 h-2.5 text-mint-300" aria-hidden="true" />
                      ) : (
                        <Target className="w-2.5 h-2.5 text-mint-300" aria-hidden="true" />
                      )}
                      <span>{item.badgeLabel}</span>
                    </span>
                    <span className="font-sans text-xs sm:text-sm font-semibold text-text-primary truncate">
                      {item.title}
                    </span>
                    <span className="font-mono text-xs font-semibold text-mint-400 shrink-0">
                      {item.subtitle}
                    </span>
                  </div>
                  <div className="font-mono text-[11px] text-text-tertiary truncate tabular-nums">
                    {item.meta}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    theme="ink"
                    variant="secondary"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (item.alpha) {
                        onOpenAlpha(item.alpha, item.targetWorkspace === 'MAX_ALPHA' ? 'MAX_ALPHA' : 'ALPHA');
                      } else if (item.campaign) {
                        onOpenRaid(item.campaign.id);
                      }
                    }}
                    className="h-8 px-2.5 text-[11px] font-mono gap-1"
                    title={`Open in ${item.badgeLabel}`}
                  >
                    <span>Open</span>
                    <ArrowUpRight className="w-3 h-3" />
                  </Button>
                  <Button
                    type="button"
                    theme="ink"
                    variant="ghost"
                    size="sm"
                    data-testid={`unpin-post-${item.id}`}
                    aria-label={`Unpin ${item.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUnpin(item.storedKind, item.id);
                    }}
                    className="h-8 w-8 p-0 text-text-secondary hover:text-status-error"
                    title={`Unpin ${item.title}`}
                  >
                    <PinOff className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {hasMore && (
        <div className="pt-1 flex justify-end">
          <Button
            type="button"
            theme="ink"
            variant="ghost"
            size="sm"
            onClick={() => setExpanded((v) => !v)}
            className="h-8 px-2.5 text-xs font-mono text-mint-400"
          >
            {expanded ? 'Show fewer' : `Show all (${filteredItems.length})`}
          </Button>
        </div>
      )}
    </section>
  );
};
