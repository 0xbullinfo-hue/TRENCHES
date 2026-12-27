'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { LaunchLockedButton } from '@/components/LaunchLockedButton';
import { useGenesisBalance } from '@/context/GenesisContext';
import { BUY_LINKS, BUY_LOCK, GENESIS_MINT, MINT_CONFIGURED, SOLSCAN } from '@/lib/config';
import {
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  Wallet,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';

export const LockedTerminal: React.FC = () => {
  const {
    connected,
    shortAddress,
    formattedBalance,
    needsSignature,
    requestUnlockSignature,
    connectWallet,
    switchWallet,
    apiLoading,
    apiError,
  } = useGenesisBalance();
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const copyContract = async () => {
    if (!MINT_CONFIGURED) return;
    try {
      await navigator.clipboard.writeText(GENESIS_MINT);
      setCopied(true);
      setCopyError(false);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyError(true);
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      copyTimeoutRef.current = setTimeout(() => setCopyError(false), 2500);
    }
  };

  // State 1: Wallet Disconnected
  if (!connected) {
    return (
      <div className="rounded-card border border-default bg-surface max-w-2xl mx-auto overflow-hidden">
        <div className="px-6 py-4 bg-canvas border-b border-default flex items-center justify-between font-sans text-xs font-bold text-text-secondary">
          <div className="flex items-center gap-2 text-text-primary">
            <Lock className="w-4 h-4 text-mint-400" />
            <span>WALLET AUTHENTICATION REQUIRED</span>
          </div>
          <span className="text-mint-400 font-mono">DISCONNECTED</span>
        </div>

        <div className="p-6 text-center space-y-5">
          <div className="w-12 h-12 rounded-input bg-graphite-850 mx-auto flex items-center justify-center text-mint-400">
            <Wallet className="w-5 h-5" />
          </div>

          <div className="space-y-2">
            <h3 className="font-sans text-xl font-extrabold uppercase tracking-tight text-text-primary">
              CONNECT WALLET TO VERIFY ACCESS
            </h3>
            <p className="font-sans text-sm text-text-secondary max-w-lg mx-auto leading-relaxed">
              Connect Phantom, Solflare, Trust Wallet, or Backpack to verify your wallet holding.
              Holding at least <strong className="text-mint-400 font-bold">~$25 USD</strong> of the qualifying access token unlocks Member access (first &amp; last of each 5-post Alpha cohort).{' '}
              {MINT_CONFIGURED ? '' : 'Token details will be announced after contract deployment.'}
            </p>
          </div>

          <div className="bg-graphite-850 rounded-input p-3 font-mono text-xs flex items-center justify-between gap-2 max-w-md mx-auto">
            <div className="truncate text-left">
              <span className="text-text-secondary block text-xs uppercase font-bold">Token Contract</span>
              <span className="text-text-primary font-semibold truncate block tnum">
                {MINT_CONFIGURED ? GENESIS_MINT : 'Pending deployment'}
              </span>
            </div>
            {MINT_CONFIGURED ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={copyContract}
                className={`h-auto p-0 ${copyError ? 'text-status-error hover:text-status-error' : 'text-mint-400 hover:text-mint-300'} font-bold inline-flex items-center gap-1 shrink-0 hover:bg-transparent`}
                aria-label="Copy token contract address"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copyError ? 'FAILED' : copied ? 'COPIED' : 'COPY'}</span>
              </Button>
            ) : null}
          </div>

          {apiError && (
            <div className="p-3 rounded-input bg-status-error/10 border border-status-error/40 text-status-error text-xs font-mono text-center max-w-md mx-auto">
              {apiError}
            </div>
          )}

          <div className="max-w-md mx-auto pt-2">
            <Button
              type="button"
              variant="primary"
              size="lg"
              onClick={connectWallet}
              className="w-full h-10 min-h-[44px] px-6 font-sans text-sm font-black uppercase inline-flex items-center justify-center gap-2"
            >
              <Wallet className="w-4 h-4 stroke-[2.5]" />
              <span>Connect Solana Wallet</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // State 2: Needs Cryptographic Signature to bind session
  if (needsSignature) {
    return (
      <div className="rounded-card border border-default bg-surface max-w-2xl mx-auto overflow-hidden">
        <div className="px-6 py-4 border-b border-default bg-mint-900/40 flex items-center justify-between font-sans text-xs font-bold text-mint-400">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4" />
            <span>CRYPTOGRAPHIC VERIFICATION REQUIRED</span>
          </div>
          <span>PROOF OF OWNERSHIP</span>
        </div>

        <div className="p-6 text-center space-y-5">
          <div className="w-12 h-12 rounded-input bg-graphite-850 mx-auto flex items-center justify-center text-mint-400">
            <KeyRound className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h3 className="font-sans text-xl font-extrabold uppercase tracking-tight text-text-primary">
              SIGN MESSAGE TO UNLOCK TERMINAL
            </h3>
            <p className="font-sans text-sm text-text-secondary max-w-lg mx-auto leading-relaxed">
              To protect private trade calls and prevent unauthorized spoofing, sign a short-lived
              message in your wallet to verify control of{' '}
              <strong className="text-text-primary tnum">{shortAddress}</strong>. This does not trigger an
              on-chain transaction and costs zero gas.
            </p>
          </div>

          {apiError && (
            <div className="p-3 rounded-input bg-status-error/10 border border-status-error/40 text-status-error text-xs font-mono text-center max-w-md mx-auto">
              {apiError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button
              type="button"
              variant="primary"
              size="lg"
              onClick={requestUnlockSignature}
              disabled={apiLoading}
              loading={apiLoading}
              className="h-10 min-h-[44px] px-6 font-sans text-sm font-black uppercase inline-flex items-center gap-2"
            >
              <KeyRound className="w-4 h-4 stroke-[2.5] mr-1.5" />
              <span>{apiLoading ? 'Verifying...' : 'Sign to Unlock Alpha Calls'}</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // State 3: Connected but Ineligible (Section 7 Detailed Breakdown)
  return (
    <div className="rounded-card border border-default bg-surface max-w-2xl mx-auto overflow-hidden">
      <div className="px-6 py-4 border-b border-default bg-status-error/10 flex items-center justify-between font-sans text-xs font-bold text-status-error">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" />
          <span>MEMBERSHIP REQUIREMENT NOT MET</span>
        </div>
        <span>~$25 HOLDING OR STAKING REQUIRED</span>
      </div>

      <div className="p-6 space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 pb-5 border-b border-default">
          <div className="w-12 h-12 shrink-0 rounded-input bg-status-error/10 border border-status-error/40 flex items-center justify-center text-status-error">
            <Lock className="w-5 h-5" />
          </div>

          <div className="space-y-1">
            <h3 className="font-sans text-lg sm:text-xl font-extrabold uppercase tracking-tight text-text-primary">
              HOLD ~$25 WORTH OF ACCESS TOKENS TO ENTER THE LAB
            </h3>
            <p className="font-sans text-sm text-text-secondary leading-relaxed">
              Your wallet currently holds{' '}
              <strong className="text-status-error tnum">{formattedBalance} Tokens</strong>.
              You are currently on the <strong className="text-text-primary">Free tier</strong> with access to community Social Raids, closed calls, and the performance ledger.
            </p>
          </div>
        </div>

        {/* Informative Requirements Breakdown (Section 7) */}
        <div className="bg-graphite-850 rounded-input divide-y divide-border-subtle font-sans text-xs">
          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-text-secondary">Connected Wallet</span>
            <span className="font-mono text-text-primary font-semibold tnum">{shortAddress}</span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-text-secondary">Current Membership</span>
            <span className="font-mono text-text-secondary uppercase font-bold">Free ($0)</span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-text-secondary">Verified Wallet Balance</span>
            <span className="font-mono text-status-error font-bold tnum">{formattedBalance} Tokens</span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-text-secondary">Member Access</span>
            <span className="font-mono text-mint-400 font-bold tnum">Hold ≥ $25 Qualifying Balance</span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between">
            <span className="text-text-secondary">Pro Access</span>
            <span className="font-mono text-mint-400 font-bold tnum">Stake ≥ $100 on StakePoint (60d)</span>
          </div>

          <div className="px-4 py-3 flex items-center justify-between gap-2">
            <span className="text-text-secondary shrink-0">Token Contract</span>
            <div className="flex items-center gap-2 min-w-0">
              {MINT_CONFIGURED ? (
                <>
                  <a
                    href={SOLSCAN.token(GENESIS_MINT)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-mint-400 hover:underline truncate tnum rounded tl-focus-ring"
                  >
                    {GENESIS_MINT}
                  </a>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={copyContract}
                    className="h-auto p-0 text-text-secondary hover:text-text-primary inline-flex items-center gap-1 hover:bg-transparent"
                    title="Copy token contract"
                    aria-label="Copy token contract"
                  >
                    {copyError ? (
                      <span className="text-xs text-status-error font-bold">Failed</span>
                    ) : copied ? (
                      <Check className="w-3.5 h-3.5 text-mint-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </Button>
                </>
              ) : (
                <span className="font-mono text-text-secondary">Token details will be announced after contract deployment.</span>
              )}
            </div>
          </div>
        </div>

        {/* Available Next Steps (Section 7) */}
        <div className="space-y-3 pt-1">
          <div className="font-sans text-xs font-bold text-text-secondary uppercase tracking-wider">
            AVAILABLE NEXT STEPS:
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {BUY_LOCK ? (
              <LaunchLockedButton className="h-10 min-h-[44px] px-5 rounded-input font-sans text-xs font-black uppercase inline-flex items-center justify-center gap-2">
                <span>Access Token Pending Deployment</span>
              </LaunchLockedButton>
            ) : (
              <a
                href={BUY_LINKS.pump}
                target="_blank"
                rel="noreferrer"
                className="h-10 min-h-[44px] px-5 rounded-input bg-transparent hover:bg-mint-900/40 text-mint-400 border border-accent hover:border-mint-500 font-sans text-xs font-black uppercase inline-flex items-center justify-center gap-2 transition-colors tl-focus-ring"
              >
                <span>Acquire Access Token on Pump.fun</span>
                <ExternalLink className="w-3.5 h-3.5 stroke-[2.5]" />
              </a>
            )}

            <Link
              href="/dashboard/stake"
              className="h-10 min-h-[44px] px-5 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent hover:border-mint-500 text-mint-400 font-sans text-xs font-black uppercase inline-flex items-center justify-center gap-2 transition-colors tl-focus-ring"
            >
              <Sparkles className="w-3.5 h-3.5 text-mint-400" />
              <span>Stake on StakePoint</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex justify-center pt-2">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={switchWallet}
              className="h-10 min-h-[44px] px-4 rounded-input bg-transparent hover:bg-elevated border border-default font-sans text-xs font-bold text-text-secondary hover:text-text-primary inline-flex items-center gap-2"
            >
              <RefreshCw className="w-3.5 h-3.5 text-mint-400" />
              <span>Switch to Another Wallet</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
