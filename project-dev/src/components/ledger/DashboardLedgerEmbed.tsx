'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { LedgerGrid } from './LedgerGrid';
import { LedgerCardSkeleton } from './LedgerCardSkeleton';
import { ShieldCheck, ArrowUpRight, ChevronUp, BarChart3 } from 'lucide-react';

export function DashboardLedgerEmbed() {
  const [isOpen, setIsOpen] = useState(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#ledger-embed') {
      return true;
    }
    return false;
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.hash === '#ledger-embed') {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsOpen(true);
    }
    const handleHashChange = () => {
      if (window.location.hash === '#ledger-embed') {
        setIsOpen(true);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  return (
    <section id="ledger-embed" className="pt-8 border-t border-default">
      {/* Closed State: Sleek banner with View Full Ledger button */}
      {!isOpen ? (
        <div className="rounded-card bg-surface border border-default hover:bg-elevated hover:border-strong p-6 transition-colors duration-150">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-badge bg-mint-900/40 text-mint-300 border border-mint-700 uppercase font-semibold tracking-[0.05em] flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Closed Calls Showcase</span>
                </span>
                <span className="text-2xs font-mono text-text-secondary uppercase">
                  Verified Multipliers
                </span>
              </div>
              <h2 className="font-sans text-xl sm:text-2xl font-black uppercase tracking-tight text-text-primary">
                Recent Call Performance Ledger
              </h2>
              <p className="font-sans text-xs sm:text-sm text-text-secondary max-w-2xl">
                Verified trade outcomes, multipliers achieved, and contract addresses recorded by the TrenchLabs team.
              </p>
            </div>

            <div className="shrink-0 flex flex-col sm:flex-row items-center gap-2.5">
              <button
                type="button"
                onClick={() => setIsOpen(true)}
                className="w-full sm:w-auto h-10 px-5 rounded-input bg-transparent hover:bg-elevated border border-default hover:border-strong text-text-primary font-sans font-bold text-xs uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer tl-focus-ring"
              >
                <span>Preview Inline</span>
              </button>
              <Link
                href="/ledger"
                className="w-full sm:w-auto h-10 px-6 rounded-input bg-transparent hover:bg-mint-900/40 text-mint-400 border border-accent hover:border-mint-500 font-sans font-black text-xs uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-colors cursor-pointer tl-focus-ring"
              >
                <span>View full ledger</span>
                <ArrowUpRight className="w-4 h-4 stroke-[2.5]" />
              </Link>
            </div>
          </div>
        </div>
      ) : (
        /* Open / Expanded State: Revealing the full max-4 cards grid */
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-default">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-badge bg-mint-900/40 text-mint-300 border border-mint-700 uppercase font-semibold tracking-[0.05em] flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Closed Calls Showcase</span>
                </span>
              </div>
              <h2 className="font-sans text-xl sm:text-2xl font-black uppercase tracking-tight text-text-primary flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-mint-400" />
                <span>Recent Call Performance Ledger</span>
              </h2>
              <p className="font-sans text-xs sm:text-sm text-text-secondary">
                Latest verified trade outcomes recorded by the TrenchLabs team.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/ledger"
                className="h-10 px-4 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent text-mint-400 font-sans text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer tl-focus-ring"
              >
                <span>Full Ledger Page</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="h-10 px-4 rounded-input bg-transparent hover:bg-elevated border border-default text-text-secondary hover:text-text-primary font-sans text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors cursor-pointer tl-focus-ring"
              >
                <ChevronUp className="w-4 h-4" />
                <span>Hide Ledger</span>
              </button>
            </div>
          </div>

          <Suspense fallback={<LedgerCardSkeleton />}>
            <LedgerGrid isDashboardEmbed={true} />
          </Suspense>
        </div>
      )}
    </section>
  );
}
