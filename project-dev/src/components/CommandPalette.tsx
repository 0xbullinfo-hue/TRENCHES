'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Command as Cmdk } from 'cmdk';
import { ArrowRight, Command, Compass, Flame, Search, X } from 'lucide-react';
import { GenesisContext } from '@/context/GenesisContext';
import { Button } from '@/components/ui/Button';
import type { AlphaItem } from '@/lib/types';

export interface CommandPaletteItem {
  id: string;
  label: string;
  subtitle: string;
  category: 'Navigation' | 'Alpha Call' | 'Search Filter';
  href?: string;
  searchFilter?: string;
}

const STATIC_NAV_ITEMS: CommandPaletteItem[] = [
  {
    id: 'nav-dashboard',
    label: 'Lab Analysis — Overview',
    subtitle: 'Membership status, verification, live teasers & notices',
    category: 'Navigation',
    href: '/dashboard',
  },
  {
    id: 'nav-alpha',
    label: 'Alpha Feed — Alpha Calls',
    subtitle: 'Lab Analysis — Curated multi-chain trade calls & setup telemetry',
    category: 'Navigation',
    href: '/dashboard?tab=ALPHA_FEED&feed=ALPHA',
  },
  {
    id: 'nav-max-alpha',
    label: 'Alpha Feed — Max Alpha',
    subtitle: 'Lab Analysis — High-conviction Pro calls inside Alpha Feed',
    category: 'Navigation',
    href: '/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA',
  },
  {
    id: 'nav-raid',
    label: 'Raids',
    subtitle: 'Lab Analysis — Community X campaigns & reward submissions',
    category: 'Navigation',
    href: '/dashboard?tab=RAIDS',
  },
  {
    id: 'nav-stake',
    label: 'Stake $H42 (Pro Access)',
    subtitle: 'Verify 60-day StakePoint position ($100+ $H42) for Pro access',
    category: 'Navigation',
    href: '/dashboard?tab=STAKE',
  },
  {
    id: 'nav-submit-alpha',
    label: 'Submit Alpha',
    subtitle: 'Lab Analysis — PRO community Alpha submission workspace',
    category: 'Navigation',
    href: '/dashboard?tab=SUBMIT_ALPHA',
  },
  {
    id: 'nav-experiments',
    label: 'Experiments Archive (EXP01–EXP50)',
    subtitle: 'Public 50-experiment climb log & status archive',
    category: 'Navigation',
    href: '/experiments',
  },
  {
    id: 'nav-home',
    label: 'TrenchLabs Landing Page',
    subtitle: 'Platform overview, tiers & tokenomics',
    category: 'Navigation',
    href: '/',
  },
];

export function filterCommandPaletteItems(
  query: string,
  alphas: AlphaItem[] = [],
  includeAdmin = false
): CommandPaletteItem[] {
  const q = query.trim().toLowerCase();

  const alphaItems: CommandPaletteItem[] = alphas
    .filter((a) => {
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.ticker.toLowerCase().includes(q) ||
        (a.ca && a.ca.toLowerCase().includes(q)) ||
        a.chain.toLowerCase().includes(q)
      );
    })
    .slice(0, 6)
    .map((a) => ({
      id: `alpha-${a.id}`,
      label: `${a.name} ($${a.ticker})`,
      subtitle: `${a.chain} • ${a.ca ? `${a.ca.slice(0, 6)}...${a.ca.slice(-4)}` : 'Pending CA'}`,
      category: 'Alpha Call' as const,
      searchFilter: a.ticker,
      href: a.isMaxAlpha ? '/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA' : '/dashboard?tab=ALPHA_FEED&feed=ALPHA',
    }));

  const baseNav = includeAdmin
    ? [
      ...STATIC_NAV_ITEMS,
      {
        id: 'nav-admin',
        label: 'Review Queue',
        subtitle: 'Lab Analysis — Submission review, content publishing & Raid management',
        category: 'Navigation' as const,
        href: '/dashboard?tab=REVIEW_QUEUE',
      },
    ]
    : STATIC_NAV_ITEMS;

  const navItems = baseNav.filter((item) => {
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.subtitle.toLowerCase().includes(q)
    );
  });

  const filterAction: CommandPaletteItem[] = q
    ? [
      {
        id: `filter-${q}`,
        label: `Filter terminal calls for "${query.trim()}"`,
        subtitle: 'Apply search filter in TerminalHeader',
        category: 'Search Filter',
        searchFilter: query.trim(),
        href: '/dashboard?tab=ALPHA_FEED&feed=ALPHA',
      },
    ]
    : [];

  return [...filterAction, ...alphaItems, ...navItems];
}

export interface CommandPaletteProps {
  /** Optional controlled initial state for testing */
  defaultOpen?: boolean;
  /** Optional injected alphas for isolated unit tests */
  initialAlphas?: AlphaItem[];
  /** Optional navigation handler override */
  onNavigate?: (href: string) => void;
}

const ITEM_CATEGORIES: CommandPaletteItem['category'][] = [
  'Search Filter',
  'Alpha Call',
  'Navigation',
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  defaultOpen = false,
  initialAlphas,
  onNavigate,
}) => {
  const genesis = React.useContext(GenesisContext);

  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen);
  const [localQuery, setLocalQuery] = useState<string>('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  const alphas = useMemo(
    () => initialAlphas ?? genesis?.alphas ?? [],
    [initialAlphas, genesis?.alphas]
  );

  const verifiedAdmin = Boolean(
    genesis?.authSession?.walletConnected &&
      genesis?.authSession?.cryptoVerified &&
      genesis?.authSession?.isAdmin
  );

  const items = useMemo(
    () => filterCommandPaletteItems(localQuery, alphas, verifiedAdmin),
    [localQuery, alphas, verifiedAdmin]
  );

  const groupedItems = useMemo(() => {
    return ITEM_CATEGORIES.map((category) => ({
      category,
      items: items.filter((item) => item.category === category),
    })).filter((g) => g.items.length > 0);
  }, [items]);

  const openPalette = useCallback(() => {
    setLocalQuery(genesis?.searchQuery ?? '');
    setIsOpen(true);
  }, [genesis?.searchQuery]);

  const closePalette = useCallback(() => {
    setIsOpen(false);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (isOpen) {
          closePalette();
        } else {
          openPalette();
        }
        return;
      }

      if (isOpen && e.key === 'Escape') {
        e.preventDefault();
        closePalette();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, openPalette, closePalette]);

  useEffect(() => {
    if (isOpen) {
      const id = setTimeout(() => {
        inputRef.current?.focus();
      }, 10);
      return () => clearTimeout(id);
    }
  }, [isOpen]);

  const handleSelectItem = useCallback(
    (item: CommandPaletteItem) => {
      if (typeof item.searchFilter === 'string' && genesis?.setSearchQuery) {
        genesis.setSearchQuery(item.searchFilter);
      }
      closePalette();
      if (item.href) {
        if (onNavigate) {
          onNavigate(item.href);
        } else if (typeof window !== 'undefined') {
          const targetUrl = new URL(item.href, window.location.origin);
          if (window.location.pathname === '/dashboard' && targetUrl.pathname === '/dashboard') {
            window.history.pushState({}, '', targetUrl.toString());
            window.dispatchEvent(new Event('trenchlabs:dashboard-tab'));
          } else {
            window.location.assign(item.href);
          }
        }
      }
    },
    [genesis, closePalette, onNavigate]
  );

  return (
    <>
      {/* Screen-reader / focusable quick-launch trigger (visual trigger lives in TerminalHeader without overlapping content) */}
      <div className="fixed bottom-4 right-4 z-40 sr-only focus-within:not-sr-only">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={openPalette}
          data-testid="command-palette-trigger"
          aria-label="Open command palette (Ctrl+K or Command+K)"
          className="h-10 px-3 rounded-input bg-surface border border-default hover:border-accent text-text-secondary hover:text-text-primary font-mono text-xs inline-flex items-center gap-2"
        >
          <Command className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
          <span>Search &amp; jump</span>
          <kbd className="px-1.5 py-0.5 rounded-badge bg-input border border-default text-[10px] text-text-primary font-mono">
            ⌘K
          </kbd>
        </Button>
      </div>

      {isOpen && (
        <div
          data-testid="command-palette-dialog"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
          className="fixed inset-0 z-50 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-canvas/80"
        >
          <button
            type="button"
            tabIndex={-1}
            aria-label="Dismiss command palette"
            onClick={closePalette}
            className="fixed inset-0 cursor-default focus:ring-2 focus:ring-focus focus:ring-offset-2"
          />
          <Cmdk
            label="Command palette"
            shouldFilter={false}
            loop
            className="relative z-10 w-full max-w-xl rounded-card bg-surface border border-default overflow-hidden"
          >
            {/* Search Input Header */}
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-default bg-input">
              <Search className="w-4 h-4 text-mint-400 shrink-0" aria-hidden="true" />
              <Cmdk.Input
                ref={inputRef}
                value={localQuery}
                onValueChange={setLocalQuery}
                placeholder="Search calls (token, CA, chain) or jump to page..."
                aria-label="Command palette search"
                data-testid="command-palette-input"
                className="flex-1 bg-transparent text-xs sm:text-sm text-text-primary placeholder:text-graphite-500 focus:ring-2 focus:ring-focus focus:ring-offset-2 rounded-input font-sans"
              />
              {localQuery && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setLocalQuery('')}
                  aria-label="Clear palette query"
                  className="h-10 w-10 p-0 text-text-secondary hover:text-text-primary"
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={closePalette}
                aria-label="Close command palette"
                data-testid="command-palette-close"
                className="h-10 px-2 font-mono text-[11px] text-text-secondary hover:text-text-primary border border-default rounded-input"
              >
                ESC
              </Button>
            </div>

            {/* Results List via cmdk */}
            <Cmdk.List
              aria-label="Command results"
              className="max-h-80 overflow-y-auto p-2 space-y-2"
            >
              <Cmdk.Empty className="py-8 text-center font-mono text-xs text-text-tertiary">
                No matching calls or destinations found.
              </Cmdk.Empty>

              {groupedItems.map(({ category, items: groupItems }) => (
                <Cmdk.Group
                  key={category}
                  heading={category}
                  className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-[10px] [&_[cmdk-group-heading]]:font-bold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-text-tertiary"
                >
                  {groupItems.map((item) => (
                    <Cmdk.Item
                      key={item.id}
                      value={item.id}
                      onSelect={() => handleSelectItem(item)}
                      className="w-full py-2.5 px-3 rounded-input flex items-center justify-between gap-3 text-left transition-colors cursor-pointer border border-transparent text-text-secondary hover:bg-elevated hover:text-text-primary aria-selected:bg-elevated aria-selected:border-accent aria-selected:text-text-primary focus:ring-2 focus:ring-focus focus:ring-offset-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.category === 'Alpha Call' ? (
                          <Flame className="w-4 h-4 text-mint-400 shrink-0" aria-hidden="true" />
                        ) : item.category === 'Search Filter' ? (
                          <Search className="w-4 h-4 text-mint-400 shrink-0" aria-hidden="true" />
                        ) : (
                          <Compass className="w-4 h-4 text-text-tertiary shrink-0" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <div className="font-sans text-xs font-bold text-text-primary truncate">
                            {item.label}
                          </div>
                          <div className="font-mono text-[11px] text-text-secondary truncate">
                            {item.subtitle}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px] text-text-tertiary">
                        <span className="px-2 py-0.5 rounded-badge border border-graphite-600 bg-graphite-750 text-text-secondary font-semibold uppercase tracking-[0.05em]">
                          {item.category}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
                      </div>
                    </Cmdk.Item>
                  ))}
                </Cmdk.Group>
              ))}
            </Cmdk.List>

            {/* Footer hint */}
            <div className="px-4 py-2 border-t border-default bg-surface flex items-center justify-between font-mono text-[11px] text-text-tertiary">
              <span>Use ↑↓ arrows to navigate, Enter to select</span>
              <span>ESC to dismiss</span>
            </div>
          </Cmdk>
        </div>
      )}
    </>
  );
};
