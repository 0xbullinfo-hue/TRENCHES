'use client';

import React, { useState, useEffect, useRef, useCallback, useContext } from 'react';
import { GenesisContext } from '@/context/GenesisContext';
import { canFetchSessionEndpoints } from '@/lib/auth/sessionGate';
import { Skeleton } from '@/components/ui/Skeleton';
import { Loader2 } from 'lucide-react';

interface VerificationStatusResponse {
  wallet: string;
  tier: 'free' | 'member' | 'pro' | 'unknown';
  telegram: {
    connected: boolean;
    connected_tier: 'member' | 'pro' | null;
    connected_at: string | null;
  };
  can_connect: boolean;
  target_tier: 'member' | 'pro' | null;
}

interface TelegramConnectButtonProps {
  compact?: boolean;
  onConnected?: () => void;
}

export function TelegramConnectButton({
  compact = false,
  onConnected,
}: TelegramConnectButtonProps) {
  const genesis = useContext(GenesisContext);
  const canFetchStatus = canFetchSessionEndpoints(genesis, true);

  const [status, setStatus] = useState<VerificationStatusResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(canFetchStatus);
  const [fetchError, setFetchError] = useState<boolean>(false);

  const [opening, setOpening] = useState<boolean>(false);
  const [polling, setPolling] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [retryHelper, setRetryHelper] = useState<string | null>(null);

  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);
  const pollDeadlineRef = useRef<number>(0);

  const refetchStatus = useCallback(async () => {
    if (!canFetchStatus) {
      return null;
    }
    setLoading(true);
    setFetchError(false);
    try {
      const res = await fetch('/api/verification/status', { credentials: 'same-origin', cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as VerificationStatusResponse;
        setStatus(data);
        return data;
      } else {
        setFetchError(true);
        return null;
      }
    } catch {
      setFetchError(true);
      return null;
    } finally {
      setLoading(false);
    }
  }, [canFetchStatus]);

  useEffect(() => {
    if (!canFetchStatus) {
      return;
    }
    let mounted = true;
    fetch('/api/verification/status', { credentials: 'same-origin', cache: 'no-store' })
      .then((res) => {
        if (!res.ok) throw new Error('Status failed');
        return res.json();
      })
      .then((data: VerificationStatusResponse) => {
        if (mounted) {
          setStatus(data);
          setFetchError(false);
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted) {
          setFetchError(true);
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, [canFetchStatus]);

  const startPolling = useCallback(() => {
    setPolling(true);
    pollDeadlineRef.current = Date.now() + 5 * 60 * 1000; // 5 minutes

    if (pollTimerRef.current) clearInterval(pollTimerRef.current);

    pollTimerRef.current = setInterval(async () => {
      if (Date.now() > pollDeadlineRef.current) {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        setPolling(false);
        setRetryHelper("Didn't see you join. Retry?");
        return;
      }

      try {
        const res = await fetch('/api/verification/status', { credentials: 'same-origin', cache: 'no-store' });
        if (res.ok) {
          const data = (await res.json()) as VerificationStatusResponse;
          setStatus(data);
          if (data.telegram.connected) {
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            setPolling(false);
            if (onConnected) onConnected();
          }
        }
      } catch {
        // continue polling
      }
    }, 5000);
  }, [onConnected]);

  const handleConnectClick = async () => {
    if (!status || !status.target_tier || opening || polling) return;

    setOpening(true);
    setErrorMessage(null);
    setRetryHelper(null);

    try {
      const res = await fetch('/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ target_tier: status.target_tier }),
      });

      const json = await res.json();

      if (!res.ok) {
        if (res.status === 429) {
          setErrorMessage(json.message || 'Too many attempts — wait a minute.');
        } else if (res.status === 403) {
          setErrorMessage(json.reason || 'Not eligible for this Telegram tier.');
        } else {
          setErrorMessage('Failed to start Telegram verification.');
        }
        setOpening(false);
        return;
      }

      if (json.already_in_group) {
        await refetchStatus();
        setOpening(false);
        return;
      }

      const deepLink = json.deep_link;
      if (deepLink) {
        // Create an anchor and trigger click for broad mobile browser compatibility
        const a = document.createElement('a');
        a.href = deepLink;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      setOpening(false);
      startPolling();
    } catch {
      setErrorMessage('Network error initiating Telegram session.');
      setOpening(false);
    }
  };

  const renderVerifyFirst = () => (
    <div className="relative group inline-block">
      <button
        type="button"
        disabled
        className={`rounded-input border border-graphite-600 bg-surface text-text-disabled disabled:opacity-50 cursor-not-allowed font-sans text-xs font-semibold select-none focus:ring-2 focus:ring-focus focus:ring-offset-2 ${
          compact ? 'h-10 px-3' : 'h-10 px-5'
        }`}
        title="Verify your wallet to unlock Telegram access."
      >
        Connect Telegram — verify wallet first
      </button>
      <span className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap px-2.5 py-1 text-xs text-text-primary bg-surface border border-default rounded-badge pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity z-20">
        Verify your wallet to unlock Telegram access.
      </span>
    </div>
  );

  if (!canFetchStatus) {
    return renderVerifyFirst();
  }

  // State 4: Loading Skeleton
  if (loading && !status) {
    return (
      <Skeleton
        className={`rounded-input border border-default ${
          compact ? 'h-10 w-36' : 'h-10 w-48'
        }`}
      />
    );
  }

  // State 4: Error State
  if (fetchError || !status) {
    return (
      <div className="flex items-center gap-2 text-xs font-sans text-status-error">
        <span>Couldn&apos;t check Telegram status.</span>
        <button
          type="button"
          onClick={() => refetchStatus()}
          className="text-mint-400 underline underline-offset-2 hover:text-mint-300 font-bold rounded focus:ring-2 focus:ring-focus focus:ring-offset-2"
        >
          [Retry]
        </button>
      </div>
    );
  }

  // State 2: Connected (Quiet status pill, muted green check)
  if (status.telegram.connected) {
    const tierName =
      status.telegram.connected_tier === 'pro'
        ? 'Pro'
        : status.telegram.connected_tier === 'member'
        ? 'Member'
        : '';

    return (
      <a
        href={process.env.NEXT_PUBLIC_BOT_URL || 'https://t.me/Trenchlabs_bot'}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge text-[10px] font-semibold uppercase tracking-[0.05em] bg-mint-900/40 border border-mint-700 text-mint-300 hover:border-mint-500 transition-colors select-none focus:ring-2 focus:ring-focus focus:ring-offset-2"
      >
        <span>✅ Telegram connected{tierName ? ` (${tierName})` : ''}</span>
      </a>
    );
  }

  // State 1: can_connect = false (Free Tier)
  if (!status.can_connect) {
    return renderVerifyFirst();
  }

  // State 3: can_connect = true, connected = false (Secondary CTA in banner / Polling)
  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={handleConnectClick}
        disabled={opening || polling}
        className={`rounded-input font-sans font-bold flex items-center justify-center gap-2 transition-colors duration-150 focus:ring-2 focus:ring-focus focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed ${
          compact ? 'h-10 px-4 text-xs' : 'h-10 px-6 text-sm'
        } ${
          opening || polling
            ? 'bg-elevated border border-default text-mint-400 cursor-wait'
            : 'bg-transparent border border-accent hover:bg-mint-900/40 hover:border-mint-500 active:bg-mint-900/60 text-mint-400 font-black cursor-pointer'
        }`}
      >
        {opening ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-mint-400" />
            <span>Opening Telegram...</span>
          </>
        ) : polling ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-mint-400" />
            <span>Waiting for you in Telegram...</span>
          </>
        ) : (
          <span>Connect Telegram →</span>
        )}
      </button>

      {!compact && !polling && !opening && (
        <p className="font-sans text-xs text-text-secondary">
          {status.target_tier === 'pro'
            ? 'Verify in Telegram to unlock the Pro community group, all Alpha & MAX Alpha alerts, and automated TP/SL notifications.'
            : 'Verify in Telegram to unlock the Member group invite, 40% cohort Alpha alerts, and automated TP/SL notifications.'}
        </p>
      )}

      {retryHelper && (
        <div className="flex flex-wrap items-center gap-2 text-xs font-sans">
          <span className="text-mint-400 font-semibold">{retryHelper}</span>
          <button
            type="button"
            onClick={() => void refetchStatus()}
            className="text-mint-400 underline underline-offset-2 hover:text-mint-300 font-bold rounded tl-focus-ring"
          >
            Check status
          </button>
        </div>
      )}

      {errorMessage && (
        <p className="font-sans text-xs text-status-error font-medium">{errorMessage}</p>
      )}
    </div>
  );
}
