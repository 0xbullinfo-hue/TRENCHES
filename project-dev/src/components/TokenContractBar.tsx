'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { getTokenLaunchState, type TokenLaunchState } from '@/lib/config/token';

export type CopyStatus = 'idle' | 'copied' | 'error';

export async function copyContractAddressToClipboard(
  address: string,
  clipboardWrite?: (text: string) => Promise<void>
): Promise<boolean> {
  if (!address) return false;

  try {
    if (clipboardWrite) {
      await clipboardWrite(address);
      return true;
    }
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(address);
      return true;
    }
  } catch {
    // Fall through to legacy textarea fallback below.
  }

  if (typeof document === 'undefined' || typeof document.execCommand !== 'function') {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = address;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    return Boolean(ok);
  } catch {
    return false;
  }
}

export interface TokenContractBarProps {
  variant?: 'hero' | 'buy';
  launchState?: TokenLaunchState;
  clipboardWrite?: (text: string) => Promise<void>;
}

export const TokenContractBar: React.FC<TokenContractBarProps> = ({
  variant = 'hero',
  launchState,
  clipboardWrite,
}) => {
  const tokenState = launchState ?? getTokenLaunchState();
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle');
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  if (!tokenState.isContractLive) {
    return null;
  }

  const handleCopy = async () => {
    const ok = await copyContractAddressToClipboard(tokenState.displayCa, clipboardWrite);
    setCopyStatus(ok ? 'copied' : 'error');
    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
    }
    resetTimerRef.current = setTimeout(() => {
      setCopyStatus('idle');
    }, 2200);
  };

  const containerClass =
    variant === 'buy'
      ? 'w-full max-w-2xl rounded-[10px] bg-[#0F1810] border border-[#263B2A] px-3.5 py-3 text-left'
      : 'w-full rounded-[10px] bg-[#142015] border border-[#263B2A] px-3.5 py-2.5 text-left';

  return (
    <div
      data-testid={`token-contract-bar-${variant}`}
      className={containerClass}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#263B2A]/80">
        <span className="font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.08em] text-[#C6DBC1]">
          GGOAT CONTRACT ADDRESS
        </span>

        <div className="flex items-center gap-3">
          {tokenState.dexScreenerUrl ? (
            <a
              href={tokenState.dexScreenerUrl}
              target="_blank"
              rel="noreferrer"
              data-testid={`token-dexscreener-link-${variant}`}
              className="inline-flex items-center gap-1 font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-[#57C97B] hover:text-[#F7F0D9] transition-colors tl-focus-ring rounded"
            >
              <span>DEX Screener</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          ) : null}

          {tokenState.solscanUrl ? (
            <a
              href={tokenState.solscanUrl}
              target="_blank"
              rel="noreferrer"
              data-testid={`token-solscan-link-${variant}`}
              className="inline-flex items-center gap-1 font-mono text-[10px] sm:text-[11px] font-bold uppercase tracking-wide text-[#C6DBC1] hover:text-[#F7F0D9] transition-colors tl-focus-ring rounded"
            >
              <span>Solscan</span>
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            </a>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2">
        <code
          data-testid={`token-ca-value-${variant}`}
          className="font-mono text-[11px] sm:text-xs font-semibold text-[#F7F0D9] break-all select-all leading-snug"
        >
          {tokenState.displayCa}
        </code>

        <button
          type="button"
          onClick={handleCopy}
          data-testid={`copy-ca-button-${variant}`}
          aria-label="Copy GGOAT contract address"
          className="w-full sm:w-auto shrink-0 inline-flex items-center justify-center gap-1.5 min-h-[34px] px-3 py-1.5 rounded-[7px] bg-[#263B2A] hover:bg-[#314D37] text-[#F7F0D9] border border-[#57C97B]/40 font-mono text-[11px] font-bold uppercase tracking-[0.06em] transition-colors cursor-pointer tl-focus-ring"
        >
          {copyStatus === 'copied' ? (
            <>
              <Check className="w-3.5 h-3.5 shrink-0 text-[#57C97B]" aria-hidden="true" />
              <span className="text-[#57C97B]">COPIED</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 shrink-0 text-[#C6DBC1]" aria-hidden="true" />
              <span>{copyStatus === 'error' ? 'COPY FAILED' : 'COPY CA'}</span>
            </>
          )}
        </button>
      </div>

      <span className="sr-only" role="status" aria-live="polite">
        {copyStatus === 'copied'
          ? 'GGOAT contract address copied to clipboard.'
          : copyStatus === 'error'
            ? 'Clipboard access unavailable. Select and copy the contract address manually.'
            : ''}
      </span>

      {copyStatus === 'error' ? (
        <p
          data-testid={`copy-ca-error-${variant}`}
          className="mt-1.5 font-mono text-[10px] text-[#F7D7A8]"
        >
          Clipboard blocked — select the address above to copy manually.
        </p>
      ) : null}
    </div>
  );
};
