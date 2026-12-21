'use client';

import React, { useEffect, useRef, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { trackPublicEvent } from '@/lib/analytics/public-events';
import { LedgerMethodologyExplainer } from './LedgerMethodologyExplainer';

export interface LedgerHeaderStatusProps {
  /** Authoritative resolved-call count (excludes illustrative examples). */
  resolvedTotal: number;
  /** Number of labelled illustrative examples currently shown instead of resolved rows. */
  illustrativeCount?: number;
  /** Pre-formatted authoritative update time, or null when none exists. */
  lastUpdatedLabel: string | null;
}

/**
 * Ledger heading trust line: resolved count, illustrative count (when relevant), the
 * authoritative last-updated time (or an honest awaiting-publication state), and a compact
 * methodology action that opens the existing detailed explanation on demand.
 */
export function LedgerHeaderStatus({
  resolvedTotal,
  illustrativeCount = 0,
  lastUpdatedLabel,
}: LedgerHeaderStatusProps) {
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement | null>(null);
  const panelId = 'ledger-methodology-panel';

  const closePanel = () => {
    setOpen(false);
    const focusToggle = () => toggleRef.current?.focus();
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(focusToggle);
    } else {
      focusToggle();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        const focusToggle = () => toggleRef.current?.focus();
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(focusToggle);
        } else {
          focusToggle();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className="space-y-3">
      <div
        data-testid="ledger-heading-status"
        className="flex flex-wrap items-center gap-x-3 gap-y-2 font-mono text-xs text-text-secondary"
      >
        <span data-testid="ledger-resolved-count" className="tnum text-text-primary font-semibold">
          {resolvedTotal} resolved call{resolvedTotal === 1 ? '' : 's'}
        </span>
        {resolvedTotal === 0 && illustrativeCount > 0 && (
          <span data-testid="ledger-illustrative-count" className="tnum">
            {illustrativeCount} illustrative example{illustrativeCount === 1 ? '' : 's'} (not counted)
          </span>
        )}
        <span data-testid="ledger-last-updated" className="tnum">
          Last updated: {lastUpdatedLabel ?? 'Awaiting publication'}
        </span>
        <button
          ref={toggleRef}
          type="button"
          onClick={() => {
            const nextOpen = !open;
            setOpen(nextOpen);
            if (nextOpen) {
              trackPublicEvent('ledger_methodology_open');
            }
          }}
          aria-expanded={open}
          aria-controls={panelId}
          data-testid="ledger-methodology-toggle"
          className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-0 px-2.5 py-1 rounded-input border border-default hover:border-accent text-text-secondary hover:text-text-primary cursor-pointer transition-colors tl-focus-ring"
        >
          <BookOpen className="w-3.5 h-3.5 text-mint-400" aria-hidden="true" />
          <span>How this ledger works</span>
        </button>
      </div>

      <div id={panelId} hidden={!open}>
        {open && <LedgerMethodologyExplainer onClose={closePanel} />}
      </div>
    </div>
  );
}
