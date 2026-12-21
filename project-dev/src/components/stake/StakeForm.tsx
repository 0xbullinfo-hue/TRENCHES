'use client';

import React, { useState, useMemo, useRef } from 'react';
import { Lock, ArrowUpRight, CheckCircle2, ShieldCheck, Loader2 } from 'lucide-react';
import { PublicKey } from '@solana/web3.js';
import { TOKEN_DECIMALS } from '@/lib/config';
import { parseUnits } from '@/lib/math/tokenMath';
import { cleanNumericInput, formatTokenDisplay, getUnlockDate } from '@/lib/stake/format';
import {
  StakeStatusTimeline,
  isTimelineStepInProgress,
  type StakeTimelineStep,
} from './StakeStatusTimeline';

function tokensToRawUnits(tokens: number, decimals = TOKEN_DECIMALS): bigint {
  if (!Number.isFinite(tokens) || tokens <= 0) return 0n;
  const safeDecimals = Number.isInteger(decimals) && decimals >= 0 ? decimals : TOKEN_DECIMALS;
  return parseUnits(tokens.toFixed(safeDecimals), safeDecimals);
}

export interface StakeFormProps {
  walletPublicKey: PublicKey | null;
  walletBalanceTokens: number;
  genesisPriceUsd: number;
  initialAmountUsd?: number;
  stakePointConfigured?: boolean;
  stakePointPoolUrl?: string | null;
  currentStatusLabel?: string;
  isDemoMode?: boolean;
  onSubmitStakeTransaction?: (params: {
    amountUsd: number;
    amountRaw: string;
    lockDays: number;
  }) => Promise<string | { txSignature: string }>;
  onStakeSuccess: () => void | Promise<void>;
}

type ButtonState = 'idle' | 'verifying' | 'error' | 'success';

const PRO_BENEFITS = [
  'Alpha Calls access',
  'Max Alpha access',
  'PRO Alpha submissions',
  'Real-time Telegram signals',
  'Automated TP/SL alerts',
] as const;

export function StakeForm({
  walletPublicKey,
  walletBalanceTokens,
  genesisPriceUsd,
  initialAmountUsd = 100,
  stakePointConfigured,
  stakePointPoolUrl,
  currentStatusLabel,
  isDemoMode = false,
  onSubmitStakeTransaction,
  onStakeSuccess,
}: StakeFormProps) {
  const [amountStr, setAmountStr] = useState<string>(initialAmountUsd.toFixed(2));
  const [txSignature, setTxSignature] = useState<string>('');
  const [isVerifyingSignature, setIsVerifyingSignature] = useState<boolean>(false);
  const [buttonState, setButtonState] = useState<ButtonState>('idle');
  const [timelineStep, setTimelineStep] = useState<StakeTimelineStep>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submittingLockRef = useRef<boolean>(false);

  const numericAmount = parseFloat(amountStr) || 0;
  const hasValidPrice = Number.isFinite(genesisPriceUsd) && genesisPriceUsd > 0;
  const tokenPrice = hasValidPrice ? genesisPriceUsd : null;

  // Compute equivalent $H42 tokens when live oracle price is available
  const equivalentTokens = tokenPrice ? numericAmount / tokenPrice : null;
  const walletBalanceUsd = tokenPrice ? walletBalanceTokens * tokenPrice : 0;

  // Validation
  const isBelowMinimum = !Number.isFinite(numericAmount) || numericAmount < 100;
  const isAboveBalance = hasValidPrice && walletBalanceTokens > 0 && numericAmount > walletBalanceUsd;

  const unlockDateFormatted = useMemo(() => getUnlockDate(60), []);

  const stakepointUrl =
    stakePointPoolUrl?.trim() ||
    (process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID
      ? `https://stakepoint.app/pool/${process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID}`
      : 'https://stakepoint.app/pools');
  const isStakePointConfigured =
    stakePointConfigured ??
    Boolean(
      process.env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID?.trim() &&
        process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID?.trim()
    );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = cleanNumericInput(e.target.value);
    setAmountStr(val);
    setErrorMessage(null);
  };

  const handleMaxClick = () => {
    if (hasValidPrice && walletBalanceUsd > 0) {
      setAmountStr(walletBalanceUsd.toFixed(2));
      setErrorMessage(null);
    }
  };

  const handleVerifyTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isDemoMode) {
      return;
    }
    // Synchronous double-click & re-entrancy guard (Amendment 04 §8.4)
    if (
      submittingLockRef.current ||
      isVerifyingSignature ||
      isTimelineStepInProgress(timelineStep)
    ) {
      return;
    }

    const trimmedSig = txSignature.trim();
    if (!onSubmitStakeTransaction) {
      if (!isStakePointConfigured) {
        setErrorMessage(
          'StakePoint staking is not yet configured. On-chain locking will activate once the official pool and program IDs are set.'
        );
        return;
      }
      if (!trimmedSig && isBelowMinimum) {
        setErrorMessage('Enter at least $100 equivalent in $H42 for a 60-day PRO lock.');
        return;
      }
      if (!trimmedSig) {
        setErrorMessage(
          'Complete your 60-day stake on StakePoint and paste your transaction signature below before locking.'
        );
        return;
      }
    } else if (isBelowMinimum) {
      setErrorMessage('Enter at least $100 equivalent in $H42 for a 60-day PRO lock.');
      return;
    }

    submittingLockRef.current = true;
    setErrorMessage(null);
    setIsVerifyingSignature(true);
    setButtonState('verifying');
    setTimelineStep('submitted');

    try {
      const rawTokens =
        equivalentTokens !== null
          ? tokensToRawUnits(equivalentTokens, TOKEN_DECIMALS).toString()
          : undefined;

      let activeTxSig = trimmedSig;
      if (!activeTxSig && onSubmitStakeTransaction) {
        const txResult = await onSubmitStakeTransaction({
          amountUsd: numericAmount,
          amountRaw: rawTokens ?? '0',
          lockDays: 60,
        });
        activeTxSig =
          typeof txResult === 'string'
            ? txResult.trim()
            : String(txResult?.txSignature ?? '').trim();
        if (!activeTxSig) {
          throw new Error('Wallet did not return a valid transaction signature.');
        }
      }

      setTimelineStep('confirming');
      const res = await fetch('/api/stake/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          tx_signature: activeTxSig,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || 'Transaction verification failed');
      }

      setTimelineStep('verified');

      try {
        await fetch('/api/stake/status', { credentials: 'same-origin', cache: 'no-store' });
      } catch {
        // non-fatal status refresh
      }

      setTimelineStep('active');
      setButtonState('success');
      await onStakeSuccess();
    } catch (err: unknown) {
      const rawMsg = (err as Error)?.message || '';
      const isWalletRejection =
        /user rejected|rejected|cancelled|canceled|declined|denied/i.test(rawMsg);
      setButtonState('error');
      setTimelineStep('error');
      setErrorMessage(
        isWalletRejection
          ? 'Transaction cancelled in wallet. No tokens were locked.'
          : rawMsg || 'Failed to verify transaction. Ensure the transaction is confirmed on Solana.'
      );
    } finally {
      submittingLockRef.current = false;
      setIsVerifyingSignature(false);
    }
  };

  const resolvedStatus = currentStatusLabel || (walletPublicKey ? 'MEMBER' : 'FREE');
  const isBusy =
    isVerifyingSignature || isTimelineStepInProgress(timelineStep) || buttonState === 'verifying';

  return (
    <form
      onSubmit={handleVerifyTx}
      data-testid="stake-verified-form"
      className="rounded-card bg-surface border border-default p-6 space-y-5"
    >
      {/* Unlock Header + Authoritative Requirement Strip (Amendment 04 §8.3) */}
      {isDemoMode && (
        <div
          role="status"
          data-testid="stake-demo-preview-notice"
          className="rounded-input bg-status-warning/10 border border-status-warning/40 px-3.5 py-2.5 font-mono text-xs font-bold uppercase tracking-wider text-status-warning"
        >
          DEMO / PREVIEW — NOT REAL ACCOUNT DATA
        </div>
      )}
      <div className="space-y-3 pb-4 border-b border-default">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="w-5 h-5 text-mint-400 shrink-0" aria-hidden="true" />
            <h2 className="font-mono text-sm sm:text-base font-bold text-mint-400 uppercase tracking-wider truncate">
              UNLOCK PRO ACCESS
            </h2>
          </div>
          <span className="text-[10px] font-mono text-mint-300 font-semibold bg-mint-900/40 border border-mint-700 px-2 py-0.5 rounded-badge uppercase tracking-[0.05em] shrink-0">
            60-Day Lock
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 font-mono text-xs">
          <div className="p-3 rounded-input bg-graphite-850 space-y-1">
            <div className="text-[10px] font-bold uppercase text-text-secondary">CURRENT STATUS</div>
            <div data-testid="stake-current-status" className="font-bold text-text-primary uppercase">
              {resolvedStatus}
            </div>
          </div>
          <div className="p-3 rounded-input bg-graphite-850 space-y-1">
            <div className="text-[10px] font-bold uppercase text-text-secondary">PRO REQUIREMENT</div>
            <div className="font-bold text-mint-400 uppercase">
              100 USD EQUIVALENT STAKED · 60-DAY LOCK
            </div>
          </div>
        </div>
      </div>

      {/* AMOUNT TO STAKE */}
      <div className="space-y-2">
        <label htmlFor="usd-amount" className="block font-mono text-xs font-bold text-text-secondary uppercase">
          AMOUNT TO STAKE
        </label>
        <div className="relative flex items-center">
          <span className="absolute left-4 font-mono text-lg font-bold text-text-secondary">$</span>
          <input
            id="usd-amount"
            type="text"
            inputMode="decimal"
            value={amountStr}
            onChange={handleInputChange}
            disabled={isBusy || isDemoMode}
            placeholder="Enter amount"
            className={`w-full min-h-[44px] h-12 pl-8 pr-20 rounded-input bg-input border ${
              isAboveBalance
                ? 'border-status-error focus:border-status-error text-status-error'
                : 'border-default focus:border-accent text-text-primary'
            } font-mono text-lg font-bold tabular-nums transition-colors tl-focus-ring disabled:opacity-60 disabled:cursor-not-allowed`}
          />
          <button
            type="button"
            onClick={handleMaxClick}
            disabled={isBusy || isDemoMode}
            className="absolute right-2 min-h-[36px] px-3 py-1.5 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 font-mono text-[11px] font-bold text-mint-400 cursor-pointer uppercase transition-colors disabled:opacity-50 disabled:cursor-not-allowed tl-focus-ring"
          >
            Max
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono pt-1 text-text-secondary tabular-nums">
          <span>
            {equivalentTokens !== null
              ? `≈ ${formatTokenDisplay(equivalentTokens)} $H42`
              : '$H42 price unavailable'}
          </span>
          {walletBalanceTokens > 0 && (
            <span>Balance: {formatTokenDisplay(walletBalanceTokens)} $H42</span>
          )}
        </div>
        {isAboveBalance && (
          <p role="alert" className="text-[11px] font-mono font-bold text-status-error">
            Insufficient balance: entered amount exceeds connected wallet holdings.
          </p>
        )}
      </div>

      {/* Lock Duration Summary + Restrained StakePoint Pool Link */}
      <div className="rounded-input bg-graphite-850 p-3.5 space-y-2 font-sans text-xs">
        <div className="flex justify-between items-center gap-2 text-text-secondary">
          <span>Required Lock Period</span>
          <span className="font-mono text-text-primary font-bold">60 Days Minimum</span>
        </div>
        <div className="flex justify-between items-center gap-2 text-text-secondary">
          <span>Unlock Date</span>
          <span className="font-mono text-text-primary font-bold">
            {isStakePointConfigured
              ? `Established on-chain (~${unlockDateFormatted})`
              : 'Pending StakePoint pool creation'}
          </span>
        </div>
        <div className="flex justify-between items-center gap-2 text-text-secondary">
          <span>Staking Provider</span>
          {isStakePointConfigured ? (
            <a
              href={stakepointUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="stakepoint-pool-link"
              className="font-mono text-mint-400 font-bold hover:text-mint-300 hover:underline inline-flex items-center gap-1 rounded tl-focus-ring"
            >
              <span>Stake $H42 on StakePoint →</span>
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <span className="font-mono text-text-tertiary font-semibold">StakePoint (Pending Config)</span>
          )}
        </div>
        <p className="font-sans text-[11px] text-text-secondary pt-1 border-t border-default leading-snug">
          PRO requires $100 USD at deposit time and stays active only while the locked stake remains eligible. Withdrawing, closing, or reducing below the threshold revokes PRO.
        </p>
      </div>

      {!isStakePointConfigured && (
        <div
          data-testid="stakepoint-not-configured"
          className="rounded-input bg-graphite-850 p-3.5 space-y-1 text-left"
        >
          <p className="font-sans text-xs font-semibold text-text-primary">
            StakePoint staking is not yet configured.
          </p>
          <p className="font-sans text-[11px] text-text-secondary leading-relaxed">
            The official $H42 StakePoint pool and on-chain verification program will be enabled after token launch and pool creation.
          </p>
        </div>
      )}

      {/* Existing Transaction Signature Input (Verified inside same single-CTA form) */}
      <div className="space-y-1.5">
        <label htmlFor="tx-sig" className="block font-mono text-[11px] font-bold text-text-secondary uppercase">
          StakePoint Transaction Signature
        </label>
        <input
          id="tx-sig"
          type="text"
          value={txSignature}
          disabled={(!isStakePointConfigured && !onSubmitStakeTransaction) || isBusy || isDemoMode}
          onChange={(e) => {
            setTxSignature(e.target.value);
            setErrorMessage(null);
          }}
          placeholder={
            isStakePointConfigured
              ? 'Paste StakePoint transaction signature...'
              : 'Transaction confirmation activates once StakePoint pool is configured...'
          }
          className="w-full min-h-[44px] h-11 px-3.5 rounded-input bg-input border border-default focus:border-accent font-mono text-xs text-text-primary placeholder:text-graphite-500 tl-focus-ring disabled:opacity-50 disabled:cursor-not-allowed"
        />
      </div>

      {/* Inline transaction error (never modal; Amendment 04 §8.4) */}
      {errorMessage && (
        <p
          role="alert"
          data-testid="stake-tx-error"
          className="font-mono text-xs text-status-error font-semibold rounded-input bg-status-error/10 border border-status-error/40 px-3 py-2"
        >
          {errorMessage}
        </p>
      )}

      {/* Single Primary CTA: LOCK TOKENS (disabled + spinner while processing) */}
      <button type="submit" data-testid="lock-tokens-btn" disabled={isBusy || isDemoMode} className="w-full min-h-[44px] h-10 px-4 rounded-input bg-mint-400 hover:bg-mint-500 active:bg-mint-600 text-text-inverse font-sans font-bold text-sm uppercase tracking-wide flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:bg-mint-800 disabled:text-graphite-500 disabled:cursor-not-allowed tl-focus-ring">
        {isBusy ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
            <span>PROCESSING...</span>
          </>
        ) : (
          <>
            <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>LOCK TOKENS</span>
          </>
        )}
      </button>

      {/* Stake Transaction Status Timeline */}
      {timelineStep !== 'idle' && <StakeStatusTimeline step={timelineStep} />}

      {/* PRO BENEFITS + Cooldown Footer (Amendment 04 §8.3) */}
      <div className="pt-4 border-t border-default space-y-2.5">
        <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-mint-400">
          PRO BENEFITS
        </div>
        <ul className="space-y-1.5 font-sans text-xs text-text-secondary">
          {PRO_BENEFITS.map((benefit) => (
            <li key={benefit} className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
              <span>{benefit}</span>
            </li>
          ))}
        </ul>
      </div>

      <p className="font-mono text-[11px] text-text-tertiary text-center leading-relaxed pt-1">
        Unstake · subject to 60-day cooldown • Powered by StakePoint
      </p>
    </form>
  );
}
