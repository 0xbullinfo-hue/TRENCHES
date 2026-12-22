'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { normalizeLedgerRecordChain, trackPublicEvent } from '@/lib/analytics/public-events';

type CopyState = 'idle' | 'copied' | 'failed';

export function shortAddress(address: string): string {
  const a = address.trim();
  return a.length > 12 ? `${a.slice(0, 6)}...${a.slice(-4)}` : a;
}

/**
 * Contract address line with an accessible copy action. The control is a real
 * button with a descriptive accessible name and announces its result politely.
 */
export function CaCopyLine({
  address,
  label,
  chain,
}: {
  address: string;
  label: string;
  chain?: string | null;
}) {
  const [state, setState] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  const flash = (next: CopyState, ms: number) => {
    setState(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), ms);
  };

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(address);
      flash('copied', 2000);
      trackPublicEvent('ledger_ca_copy', {
        chain: normalizeLedgerRecordChain(chain),
      });
    } catch {
      flash('failed', 2500);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px]">
      <span className="text-text-secondary" title={address}>
        CA: {shortAddress(address)}
      </span>
      <button
        type="button"
        onClick={handleCopy}
        title="Copy Contract Address"
        aria-label={`Copy ${label} contract address`}
        data-testid="ledger-copy-ca"
        className="inline-flex items-center gap-1 min-h-[32px] md:min-h-[26px] px-1.5 -mx-1.5 text-mint-400 hover:text-mint-300 font-sans text-[11px] font-bold uppercase cursor-pointer transition-colors rounded tl-focus-ring"
      >
        {state === 'failed' ? (
          <span className="text-status-error font-bold">FAILED</span>
        ) : state === 'copied' ? (
          <>
            <Check className="w-3 h-3 text-mint-300" aria-hidden="true" />
            <span className="text-mint-300">COPIED</span>
          </>
        ) : (
          <>
            <Copy className="w-3 h-3" aria-hidden="true" />
            <span>COPY</span>
          </>
        )}
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === 'copied'
          ? 'Contract address copied'
          : state === 'failed'
            ? 'Copy failed'
            : ''}
      </span>
    </div>
  );
}
