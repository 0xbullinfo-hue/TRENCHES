'use client';

import React, { useId, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

/**
 * Long record description. On small screens it is collapsed behind a toggle so it
 * never dominates the card; from the `md` breakpoint up it is always shown inline.
 * The text exists once in the DOM (no duplicated mobile content).
 */
export function LedgerContext({ text }: { text: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={id}
        data-testid="ledger-context-toggle"
        className="md:hidden inline-flex items-center gap-1 min-h-[32px] px-1.5 -mx-1.5 rounded font-sans text-[11px] font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary cursor-pointer transition-colors tl-focus-ring"
      >
        <span>{open ? 'Hide context' : 'Show context'}</span>
        {open ? (
          <ChevronUp className="w-3 h-3" aria-hidden="true" />
        ) : (
          <ChevronDown className="w-3 h-3" aria-hidden="true" />
        )}
      </button>
      <p
        id={id}
        className={`${open ? 'block' : 'hidden'} md:block font-sans text-xs text-text-secondary leading-relaxed mt-1 md:mt-0`}
      >
        {text}
      </p>
    </div>
  );
}
