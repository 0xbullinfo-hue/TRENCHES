'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Send } from 'lucide-react';
import { useGenesisBalance } from '@/context/GenesisContext';
import { canFetchSessionEndpoints } from '@/lib/auth/sessionGate';

const ENABLED = process.env.NEXT_PUBLIC_TELEGRAM_ALERTS === 'true';
const LINK_PATH = '/api/telegram/link';
const hintKey = (wallet: string) => `trenchlabs_tg_linked_v1:${wallet}`;

export type TelegramLinkStatus = 'idle' | 'working' | 'waiting' | 'linked';

export function useTelegramLink() {
  const {
    authSession,
    connected,
    publicKeyBase58,
    needsSignature,
    verificationState,
    demoEnabled,
    demoPreset,
  } = useGenesisBalance();
  const hasActiveSession = canFetchSessionEndpoints(
    {
      connected,
      publicKeyBase58,
      needsSignature,
      verificationState,
      demoEnabled,
      demoPreset,
      authSession,
    },
    false
  );
  const [status, setStatus] = useState<TelegramLinkStatus>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollGenRef = useRef(0);

  const stopPolling = () => {
    pollGenRef.current += 1;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
  };

  useEffect(() => stopPolling, []);

  useEffect(() => {
    stopPolling();
    queueMicrotask(() => {
      setMessage(null);
    });
    if (!publicKeyBase58 || !hasActiveSession) {
      queueMicrotask(() => {
        setStatus('idle');
      });
      return;
    }

    let active = true;
    // Server-authoritative status query; never trust stale localStorage on wallet switch
    fetch(`${LINK_PATH}?wallet=${encodeURIComponent(publicKeyBase58)}`, {
      credentials: 'include',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (!active || !json) return;
        setStatus(json.linked ? 'linked' : 'idle');
      })
      .catch(() => {
        if (active) setStatus('idle');
      });

    return () => {
      active = false;
    };
  }, [publicKeyBase58, hasActiveSession]);

  const call = useCallback(
    async (method: 'GET' | 'POST' | 'DELETE') => {
      if (!hasActiveSession) {
        throw new Error('Verify your wallet in Overview to continue.');
      }
      const res = await fetch(LINK_PATH, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.message || 'Request failed.');
      return json as { linked?: boolean; url?: string };
    },
    [hasActiveSession]
  );

  const start = async () => {
    if (!publicKeyBase58) return;
    setStatus('working');
    setMessage(null);
    try {
      const currentGen = ++pollGenRef.current;
      const targetWallet = publicKeyBase58;
      const { url } = await call('POST');
      if (pollGenRef.current !== currentGen || targetWallet !== publicKeyBase58) return;
      if (!url) throw new Error('No link returned.');
      window.open(url, '_blank', 'noopener,noreferrer');
      setStatus('waiting');
      let tries = 0;
      pollRef.current = setInterval(async () => {
        if (pollGenRef.current !== currentGen || targetWallet !== publicKeyBase58) {
          stopPolling();
          return;
        }
        tries += 1;
        try {
          const pollRes = await fetch(`${LINK_PATH}?wallet=${encodeURIComponent(targetWallet)}`, {
            credentials: 'include',
            cache: 'no-store',
          });
          const { linked } = (pollRes.ok ? await pollRes.json() : {}) as { linked?: boolean };
          if (pollGenRef.current !== currentGen || targetWallet !== publicKeyBase58) return;
          if (linked) {
            stopPolling();
            try {
              localStorage.setItem(hintKey(targetWallet), 'true');
            } catch {
              /* ignore */
            }
            setStatus('linked');
          }
        } catch {
          /* keep polling */
        }
        if (tries >= 40) {
          stopPolling();
          if (pollGenRef.current === currentGen && targetWallet === publicKeyBase58) {
            setStatus('idle');
            setMessage('Link not completed. Tap again and press Start in Telegram.');
          }
        }
      }, 3_000);
    } catch (e) {
      setStatus('idle');
      setMessage((e as Error).message);
    }
  };

  const stop = async () => {
    if (!publicKeyBase58) return;
    setStatus('working');
    try {
      await call('DELETE');
      try {
        localStorage.removeItem(hintKey(publicKeyBase58));
      } catch {
        /* ignore */
      }
      setStatus('idle');
    } catch (e) {
      setStatus('linked');
      setMessage((e as Error).message);
    }
  };

  return {
    status,
    message,
    start,
    stop,
    publicKeyBase58,
  };
}

/** One button in the existing utility bar: link Telegram to get every new call pushed to you. */
export function TelegramAlerts() {
  const { status, message, start, stop, publicKeyBase58 } = useTelegramLink();

  if (!ENABLED) return null;

  return (
    <div className="w-full">
      {status === 'linked' ? (
        <div className="flex items-center justify-between w-full px-3 py-2 rounded-input bg-mint-900/40 border border-mint-700 font-mono text-xs">
          <span className="inline-flex items-center gap-1.5 text-mint-300 font-bold uppercase text-[10px]">
            <Check className="w-3.5 h-3.5" /> Telegram alerts on
          </span>
          <button
            type="button"
            onClick={stop}
            className="text-text-secondary hover:text-status-error text-[11px] underline cursor-pointer rounded tl-focus-ring"
          >
            Turn off
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={start}
          disabled={!publicKeyBase58 || status === 'working' || status === 'waiting'}
          className="w-full h-10 rounded-input bg-transparent hover:bg-mint-900/40 border border-accent font-sans text-xs font-medium text-mint-400 flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-default tl-focus-ring"
        >
          <Send className="w-3.5 h-3.5" />
          <span>
            {status === 'waiting'
              ? 'Press Start in Telegram…'
              : status === 'working'
                ? 'Working…'
                : 'Get new calls on Telegram'}
          </span>
        </button>
      )}
      {message && <p className="mt-1.5 font-sans text-[11px] text-status-error">{message}</p>}
    </div>
  );
}
