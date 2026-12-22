'use client';

import React, { useState, useCallback, useContext, useEffect } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { GenesisContext } from '@/context/GenesisContext';
import { CurrentStakeCard } from './CurrentStakeCard';
import { StakeForm } from './StakeForm';
import { StakeSuccessToast } from './StakeSuccessToast';
import { ArrowUpRight, CheckCircle2 } from 'lucide-react';

export interface InitialStakeData {
  wallet: string;
  current_tier: 'free' | 'member' | 'pro' | 'unknown';
  stake: {
    amount_raw: string;
    amount_genesis: number;
    amount_usd: number;
    staked_at: string | null;
    unlocks_at: string | null;
    days_remaining: number;
    status: 'active' | 'expired' | 'none';
  };
  thresholds: {
    pro: {
      genesis_usd_price: number;
      token_amount: string;
    };
    twap_source?: string;
    recalculated_at?: string;
    stale?: boolean;
  };
  eligible_for_pro: boolean;
  gap_to_pro_usd: number;
  stakepoint?: {
    configured: boolean;
    program_configured: boolean;
    pool_configured: boolean;
  };
}

export function StakeClientView({
  initialData,
  embedded = false,
  onSubmitStakeTransaction,
}: {
  initialData: InitialStakeData;
  embedded?: boolean;
  onSubmitStakeTransaction?: (params: {
    amountUsd: number;
    amountRaw: string;
    lockDays: number;
  }) => Promise<string | { txSignature: string }>;
}) {
  const { publicKey } = useWallet();
  const genesis = useContext(GenesisContext);
  const genesisTokenBalance = genesis?.balance ?? 0;
  const isDemoMode = Boolean(
    genesis?.demoEnabled &&
      genesis?.demoPreset &&
      genesis.demoPreset !== 'live' &&
      genesis.demoPreset !== 'disconnected'
  );

  const [stakeData, setStakeData] = useState<InitialStakeData>(initialData);
  const [showAdditionalForm, setShowAdditionalForm] = useState<boolean>(false);
  const [showSuccessToast, setShowSuccessToast] = useState<boolean>(false);
  const [poolInfo, setPoolInfo] = useState<{
    configured?: boolean;
    poolUrl?: string | null;
  } | null>(null);

  useEffect(() => {
    if (isDemoMode || typeof window === 'undefined' || typeof fetch !== 'function') return;
    let active = true;
    const controller = new AbortController();
    fetch('/api/stakepoint/pools', { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { configured?: boolean; pools?: Array<{ poolUrl?: string }> } | null) => {
        if (!active || !json) return;
        const firstUrl = Array.isArray(json.pools) ? json.pools[0]?.poolUrl ?? null : null;
        if (typeof json.configured === 'boolean' || firstUrl) {
          setPoolInfo({
            configured: typeof json.configured === 'boolean' ? json.configured : undefined,
            poolUrl: firstUrl,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      controller.abort();
    };
  }, [isDemoMode]);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/stake/status', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        setStakeData(json);
      }
    } catch (e) {
      console.error('Failed to refresh stake status:', e);
    }
  }, []);

  const handleStakeSuccess = async () => {
    setShowSuccessToast(true);
    await fetchStatus();
    await genesis?.refreshAuthSession?.().catch(() => undefined);
    await genesis?.refreshAll?.().catch(() => undefined);
    setShowAdditionalForm(false);
  };

  const isActivePro = stakeData.current_tier === 'pro' && stakeData.stake.status === 'active';
  const showForm = !isActivePro || showAdditionalForm;
  const initialPrefill = stakeData.gap_to_pro_usd > 0 ? stakeData.gap_to_pro_usd : 100;
  const stakePointConfigured =
    poolInfo?.configured ??
    stakeData.stakepoint?.configured ??
    Boolean(
      process.env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID?.trim() &&
        process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID?.trim()
    );
  const resolvedPoolUrl =
    poolInfo?.poolUrl ||
    (process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID?.trim()
      ? `https://stakepoint.app/pool/${process.env.NEXT_PUBLIC_STAKEPOINT_POOL_ID.trim()}`
      : 'https://stakepoint.app/pools');

  // Reflect actual server/admin membership without synthesizing a fake PRO staking position (Amendment 04 §9, D1)
  const isAdminWallet = Boolean(genesis?.authSession?.isAdmin || genesis?.isAdmin);
  const currentStatusLabel = isAdminWallet
    ? isActivePro
      ? 'ADMIN · PRO STAKE ACTIVE'
      : 'ADMIN (NO ACTIVE STAKE)'
    : isActivePro || genesis?.authSession?.tier === 'pro'
    ? 'PRO MEMBER'
    : stakeData.current_tier === 'member' || genesis?.authSession?.tier === 'member'
    ? 'MEMBER'
    : 'FREE';

  return (
    <div
      className={
        embedded
          ? 'w-full space-y-6'
          : 'w-full max-w-[560px] mx-auto px-4 py-12 sm:py-16 space-y-8'
      }
    >
      {/* Page Header */}
      <div className={embedded ? 'space-y-1.5' : 'space-y-2 text-center'}>
        <h1 className="font-sans text-2xl sm:text-3xl font-extrabold uppercase tracking-tight text-text-primary">
          Stake $H42 to unlock Pro
        </h1>
        <p
          className={
            embedded
              ? 'font-sans text-sm text-text-secondary leading-relaxed max-w-xl'
              : 'font-sans text-sm text-text-secondary leading-relaxed max-w-md mx-auto'
          }
        >
          All Alpha Calls, MAX Alpha, Submit Alpha and full Telegram access. Stake $100 for 60 days to qualify.
        </p>
      </div>

      {/* Secondary Card: Current Stake (Visible if user has a stake record) */}
      <CurrentStakeCard
        amountUsd={stakeData.stake.amount_usd}
        unlocksAt={stakeData.stake.unlocks_at}
        daysRemaining={stakeData.stake.days_remaining}
        status={stakeData.stake.status}
        showStakeAdditionalLink={isActivePro && !showAdditionalForm}
        onStakeAdditional={() => setShowAdditionalForm(true)}
        provenance={stakeData.thresholds}
      />

      {/* Primary Card: Stake Form OR Active Pro Summary */}
      {showForm ? (
        <StakeForm
          walletPublicKey={publicKey}
          walletBalanceTokens={genesisTokenBalance}
          genesisPriceUsd={stakeData.thresholds?.pro?.genesis_usd_price ?? 0}
          initialAmountUsd={initialPrefill}
          stakePointConfigured={isDemoMode ? false : stakePointConfigured}
          stakePointPoolUrl={resolvedPoolUrl}
          currentStatusLabel={currentStatusLabel}
          isDemoMode={isDemoMode}
          onSubmitStakeTransaction={onSubmitStakeTransaction}
          onStakeSuccess={handleStakeSuccess}
        />
      ) : (
        <div
          data-testid="stake-pro-active-summary"
          className="rounded-card bg-surface border border-accent p-6 space-y-5"
        >
          <div className="space-y-2 text-center">
            <span className="inline-flex items-center px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em] bg-mint-900/40 text-mint-300 border border-mint-700">
              PRO MEMBERSHIP ACTIVE
            </span>
            <h2 className="font-sans text-xl font-bold text-text-primary">
              Full Terminal Access Unlocked
            </h2>
            <p className="font-sans text-sm text-text-secondary">
              Manage Telegram notifications in the Account Drawer → Notifications tab.
            </p>
          </div>

          <div className="pt-3 border-t border-default space-y-2">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-mint-400">
              PRO BENEFITS
            </div>
            <ul className="space-y-1.5 font-sans text-xs text-text-secondary">
              {[
                'Alpha Calls access',
                'Max Alpha access',
                'PRO Alpha submissions',
                'Real-time Telegram signals',
                'Automated TP/SL alerts',
              ].map((benefit) => (
                <li key={benefit} className="flex items-center gap-2">
                  <CheckCircle2 className="w-3.5 h-3.5 text-mint-400 shrink-0" aria-hidden="true" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="pt-1 flex flex-col items-center gap-1.5 text-center">
            {stakePointConfigured && (
              <a
                href={resolvedPoolUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="stakepoint-pool-link"
                className="font-mono text-xs font-semibold text-mint-400 hover:text-mint-300 hover:underline inline-flex items-center gap-1 rounded tl-focus-ring"
              >
                <span>View pool on StakePoint →</span>
                <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </a>
            )}
            <p className="font-mono text-[11px] text-text-tertiary">
              Unstake · subject to 60-day cooldown • Powered by StakePoint
            </p>
          </div>
        </div>
      )}

      {/* Success Toast */}
      {showSuccessToast && (
        <StakeSuccessToast onClose={() => setShowSuccessToast(false)} />
      )}
    </div>
  );
}
