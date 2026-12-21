'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ClipboardPaste, Loader2, Search, ShieldCheck, X } from 'lucide-react';
import { MAX_SCAN_INPUT_LENGTH, validateScannerInput } from '@/lib/scanner/input';
import { DEX_SLUG_TO_SCANNER_CHAIN, type ScannerChain } from '@/lib/scanner/types';

const EVM_ADDR_RE = /^0x[a-fA-F0-9]{40}$/;
const SOL_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const ALLOWED_DEX_HOSTS = new Set(['dexscreener.com', 'www.dexscreener.com']);
const NAV_RESET_FALLBACK_MS = 4000;

/**
 * Resets a stale selected chain to AUTO (`''`) ONLY when the user edits or pastes
 * an input whose recognized ecosystem/chain conflicts with the previous selection.
 * Never alters manual radio clicks so explicitly picking an incompatible chain
 * still surfaces a validation error.
 */
export function reconcileChainForEditedInput(
  rawInput: string,
  currentChain: ScannerChain | ''
): ScannerChain | '' {
  if (!currentChain) return '';
  const trimmed = rawInput.trim();
  if (!trimmed) return currentChain;

  if (EVM_ADDR_RE.test(trimmed)) {
    return currentChain === 'SOLANA' ? '' : currentChain;
  }

  if (SOL_MINT_RE.test(trimmed)) {
    return currentChain !== 'SOLANA' ? '' : currentChain;
  }

  if (trimmed.includes('/')) {
    try {
      const url = new URL(trimmed);
      if (url.protocol === 'https:' && ALLOWED_DEX_HOSTS.has(url.hostname.toLowerCase())) {
        const slug = url.pathname
          .split('/')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)[0];
        const urlChain = slug ? DEX_SLUG_TO_SCANNER_CHAIN[slug] : undefined;
        if (urlChain && urlChain !== currentChain) {
          return '';
        }
      }
    } catch {
      // Partial or non-URL input keeps the current selection untouched.
    }
  }

  return currentChain;
}

export interface TrenchScannerCardProps {
  variant?: 'landing' | 'compact';
  initialCa?: string;
  initialChain?: ScannerChain | '';
  loading?: boolean;
  onScanSubmit?: (ca: string, chain: ScannerChain | null) => void;
}

const NETWORK_OPTIONS: ReadonlyArray<{ value: ScannerChain | ''; label: string }> = [
  { value: '', label: 'AUTO' },
  { value: 'SOLANA', label: 'SOLANA' },
  { value: 'ETHEREUM', label: 'ETHEREUM' },
  { value: 'BSC', label: 'BNB CHAIN' },
  { value: 'BASE', label: 'BASE' },
];

const SUPPORTED_BADGES = ['SOLANA', 'ETHEREUM', 'BNB CHAIN', 'BASE'] as const;

export const TrenchScannerCard: React.FC<TrenchScannerCardProps> = ({
  variant = 'landing',
  initialCa = '',
  initialChain = '',
  loading = false,
  onScanSubmit,
}) => {
  const router = useRouter();
  const pathname = usePathname();
  const inputId = useId();
  const errorId = useId();
  const hintId = useId();

  const [ca, setCa] = useState(initialCa);
  const [selectedChain, setSelectedChain] = useState<ScannerChain | ''>(initialChain);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [clipboardNotice, setClipboardNotice] = useState<string | null>(null);
  const [isNavigating, setIsNavigating] = useState(false);
  const submittingRef = useRef(false);
  const lastNavKeyRef = useRef<string | null>(null);
  const navFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetNavigationLock = useCallback(() => {
    if (navFallbackTimerRef.current) {
      clearTimeout(navFallbackTimerRef.current);
      navFallbackTimerRef.current = null;
    }
    submittingRef.current = false;
    lastNavKeyRef.current = null;
    setIsNavigating(false);
  }, []);

  useEffect(() => {
    queueMicrotask(() => setCa(initialCa));
  }, [initialCa]);

  useEffect(() => {
    queueMicrotask(() => setSelectedChain(initialChain));
  }, [initialChain]);

  useEffect(() => {
    if (!loading) {
      queueMicrotask(() => resetNavigationLock());
    }
  }, [loading, pathname, resetNavigationLock]);

  useEffect(() => {
    const handlePageShow = () => {
      resetNavigationLock();
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      if (navFallbackTimerRef.current) {
        clearTimeout(navFallbackTimerRef.current);
        navFallbackTimerRef.current = null;
      }
    };
  }, [resetNavigationLock]);

  const busy = loading || isNavigating;
  const trimmed = ca.trim();
  const looksLikeEvm = EVM_ADDR_RE.test(trimmed);

  const handlePaste = async () => {
    setClipboardNotice(null);
    setErrorMessage(null);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
        setClipboardNotice('Clipboard access is unavailable in this browser. Paste manually.');
        return;
      }
      const text = await navigator.clipboard.readText();
      if (!text || !text.trim()) {
        setClipboardNotice('Clipboard is empty.');
        return;
      }
      const nextVal = text.trim().slice(0, MAX_SCAN_INPUT_LENGTH);
      setCa(nextVal);
      setSelectedChain((prev) => reconcileChainForEditedInput(nextVal, prev));
    } catch {
      setClipboardNotice('Clipboard permission denied. Paste the address manually.');
    }
  };

  const handleClear = () => {
    setCa('');
    setErrorMessage(null);
    setClipboardNotice(null);
    submittingRef.current = false;
    lastNavKeyRef.current = null;
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || submittingRef.current) return;

    setClipboardNotice(null);
    const validated = validateScannerInput(ca, selectedChain || undefined);
    if (!validated.ok) {
      setErrorMessage(validated.error);
      return;
    }

    const cleanCa = ca.trim();
    const explicitChain: ScannerChain | null = selectedChain || null;
    const submitKey = `${explicitChain ?? 'AUTO'}::${cleanCa}`;

    setErrorMessage(null);
    submittingRef.current = true;

    if (onScanSubmit) {
      onScanSubmit(cleanCa, explicitChain);
      // Allow re-submission once parent clears loading state (or immediately if sync).
      if (!loading) {
        setTimeout(() => {
          submittingRef.current = false;
        }, 250);
      }
      return;
    }

    if (lastNavKeyRef.current === submitKey && isNavigating) return;
    lastNavKeyRef.current = submitKey;
    setIsNavigating(true);

    if (navFallbackTimerRef.current) clearTimeout(navFallbackTimerRef.current);
    navFallbackTimerRef.current = setTimeout(() => {
      resetNavigationLock();
    }, NAV_RESET_FALLBACK_MS);

    const params = new URLSearchParams();
    params.set('ca', cleanCa);
    if (explicitChain) {
      params.set('chain', explicitChain);
    }
    router.push(`/scanner?${params.toString()}`);
  };

  const isLanding = variant === 'landing';

  return (
    <div
      data-testid="trench-scanner-card"
      className={
        isLanding
          ? 'rounded-card bg-surface border border-default p-5 sm:p-7'
          : 'rounded-card bg-surface border border-default p-4 sm:p-5'
      }
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 mb-4 border-b border-default">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-mint-400">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>PUBLIC RESEARCH UTILITY</span>
          </div>
          {isLanding ? (
            <h2 className="font-sans text-xl sm:text-2xl font-extrabold uppercase tracking-tight text-text-primary mt-1">
              CA SECURITY SCANNER
            </h2>
          ) : (
            <p className="font-sans text-sm sm:text-base font-bold text-text-primary mt-0.5">
              Analyze a token contract or supported DexScreener pair URL
            </p>
          )}
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Supported networks"
        >
          {SUPPORTED_BADGES.map((badge) => (
            <span
              key={badge}
              className="inline-flex items-center px-2 py-1 rounded-badge bg-graphite-850 border border-default font-mono text-[10px] font-semibold uppercase tracking-wide text-text-secondary"
            >
              {badge}
            </span>
          ))}
        </div>
      </div>

      {/* Scanner Form */}
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        <div>
          <label
            htmlFor={inputId}
            className="block font-sans text-xs font-semibold uppercase tracking-wider text-text-secondary mb-1.5"
          >
            Contract Address or DexScreener URL
          </label>
          <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
            <div className="relative flex-1 min-w-0 flex items-center">
              <Search
                className="w-4 h-4 text-text-tertiary absolute left-3 pointer-events-none shrink-0"
                aria-hidden="true"
              />
              <input
                id={inputId}
                name="ca"
                type="text"
                value={ca}
                onChange={(e) => {
                  const nextVal = e.target.value;
                  setCa(nextVal);
                  setSelectedChain((prev) => reconcileChainForEditedInput(nextVal, prev));
                  if (errorMessage) setErrorMessage(null);
                  if (clipboardNotice) setClipboardNotice(null);
                }}
                maxLength={MAX_SCAN_INPUT_LENGTH}
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="Paste Solana mint, EVM 0x contract, or DexScreener URL..."
                aria-invalid={errorMessage ? true : undefined}
                aria-describedby={errorMessage ? `${hintId} ${errorId}` : hintId}
                className={`w-full h-12 pl-10 ${
                  ca.length > 0 ? 'pr-[124px]' : 'pr-24'
                } bg-input border border-default rounded-input font-mono text-xs sm:text-sm text-text-primary placeholder:text-graphite-500 focus:border-accent focus:outline-none focus:ring-2 focus:ring-focus`}
              />
              <div className="absolute right-2 flex items-center gap-1 bg-input pl-1 rounded-input">
                {ca.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClear}
                    aria-label="Clear contract address"
                    className="inline-flex items-center justify-center w-8 h-8 rounded-input text-text-secondary hover:text-text-primary hover:bg-elevated transition-colors cursor-pointer tl-focus-ring"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handlePaste}
                  disabled={busy}
                  data-testid="scanner-paste-btn"
                  className="inline-flex items-center gap-1 h-8 px-2.5 rounded-input bg-surface border border-default hover:bg-elevated hover:border-strong text-[11px] font-mono font-semibold uppercase text-text-primary transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed tl-focus-ring"
                >
                  <ClipboardPaste className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span>PASTE</span>
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              aria-busy={busy ? true : undefined}
              data-testid="scanner-submit-btn"
              className="h-12 min-w-[168px] px-5 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-semibold text-xs sm:text-sm uppercase tracking-wide inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0 tl-focus-ring"
            >
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>SCANNING...</span>
                </>
              ) : (
                <>
                  <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>SCAN CONTRACT</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Network Selector */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <span className="font-sans text-[11px] font-semibold uppercase tracking-wider text-text-tertiary shrink-0">
            Network
          </span>
          <div
            role="radiogroup"
            aria-label="Select blockchain network"
            className="flex flex-wrap items-center gap-1.5"
          >
            {NETWORK_OPTIONS.map((opt) => {
              const active = selectedChain === opt.value;
              return (
                <button
                  key={opt.value || 'AUTO'}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={busy}
                  data-testid={`scanner-chain-${opt.value || 'AUTO'}`}
                  onClick={() => {
                    setSelectedChain(opt.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className={`h-9 min-h-[36px] px-3 rounded-input font-mono text-[11px] font-semibold uppercase tracking-wide border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed tl-focus-ring ${
                    active
                      ? 'bg-mint-900/40 border-accent text-mint-400'
                      : 'bg-graphite-850 border-default text-text-secondary hover:bg-elevated hover:text-text-primary hover:border-strong'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Inline EVM hint */}
        <p id={hintId} className="font-sans text-xs text-text-tertiary">
          {looksLikeEvm && !selectedChain
            ? 'Chain will be resolved automatically, or select Ethereum, BNB Chain, or Base.'
            : 'Public research utility — no wallet, membership, or trade execution. Read-only on-chain analysis.'}
        </p>

        {/* Clipboard Notice */}
        {clipboardNotice && (
          <p role="status" className="font-sans text-xs text-status-warning">
            {clipboardNotice}
          </p>
        )}

        {/* Validation Error */}
        {errorMessage && (
          <div
            id={errorId}
            role="alert"
            data-testid="scanner-validation-error"
            className="p-3 rounded-input bg-graphite-850 border border-status-error/50 text-status-error font-sans text-xs sm:text-sm"
          >
            {errorMessage}
          </div>
        )}
      </form>
    </div>
  );
};
