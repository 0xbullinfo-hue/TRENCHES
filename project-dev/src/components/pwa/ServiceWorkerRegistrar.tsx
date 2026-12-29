'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  subscribeStandaloneDisplayMode,
  syncStandaloneDisplayAttribute,
} from '@/lib/pwa/install-state';

export const SW_PATH = '/sw.js';
export const SW_SCOPE = '/';
export const SW_SKIP_WAITING_MESSAGE = { type: 'TRENCHLABS_SKIP_WAITING' } as const;
export const SW_UPDATE_CHECK_MIN_INTERVAL_MS = 30 * 60 * 1000;

let activeRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function isLocalDevelopmentHost(hostname: string | null | undefined): boolean {
  const normalized = (hostname || '').trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '[::1]';
}

export async function clearLocalDevelopmentServiceWorkers(): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return;
  }
  try {
    if ('serviceWorker' in navigator && typeof navigator.serviceWorker.getRegistrations === 'function') {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.allSettled(registrations.map((reg) => reg.unregister()));
    }
  } catch {
    // Ignore local cleanup failures
  }
  try {
    if ('caches' in window && typeof window.caches?.keys === 'function') {
      const keys = await window.caches.keys();
      await Promise.allSettled(
        keys.filter((key) => key.startsWith('trenchlabs-')).map((key) => window.caches.delete(key))
      );
    }
  } catch {
    // Ignore cache cleanup failures
  }
}

/** Only public landing, experiments, ledger, and scanner surfaces show controlled update UI. */
export function isPublicUpdateSurface(pathname: string | null | undefined): boolean {
  return (
    pathname === '/' ||
    pathname === '/experiments' ||
    Boolean(pathname?.startsWith('/experiments/')) ||
    pathname === '/ledger' ||
    pathname === '/scanner'
  );
}

/** Browser-safe single-flight registration of `/sw.js` with root scope and `updateViaCache: 'none'`. */
export function registerTrenchLabsServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (
    typeof window === 'undefined' ||
    typeof navigator === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !window.isSecureContext
  ) {
    return Promise.resolve(null);
  }

  if (isLocalDevelopmentHost(window.location?.hostname)) {
    return clearLocalDevelopmentServiceWorkers().then(() => null);
  }

  if (activeRegistrationPromise) {
    return activeRegistrationPromise;
  }

  activeRegistrationPromise = navigator.serviceWorker
    .register(SW_PATH, {
      scope: SW_SCOPE,
      updateViaCache: 'none',
    })
    .catch(() => null);

  return activeRegistrationPromise;
}

/** Sends the explicit skip-waiting signal to a waiting service worker without reloading the page. */
export function activateWaitingServiceWorker(worker: ServiceWorker | null): boolean {
  if (!worker || typeof worker.postMessage !== 'function') {
    return false;
  }
  worker.postMessage(SW_SKIP_WAITING_MESSAGE);
  return true;
}

/** Intended solely for unit test isolation between simulated sessions. */
export function resetServiceWorkerRegistrationForTests(): void {
  activeRegistrationPromise = null;
}

type UpdateBannerPhase = 'idle' | 'waiting' | 'activating' | 'activated';

/**
 * Registers `/sw.js` globally without blocking initial render and surfaces a
 * subtle, non-reloading controlled update notice strictly on public routes (`/` and `/ledger`).
 */
export function ServiceWorkerRegistrar(): React.ReactElement | null {
  const pathname = usePathname();
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [phase, setPhase] = useState<UpdateBannerPhase>('idle');
  const [dismissed, setDismissed] = useState(false);
  const lastUpdateCheckMsRef = useRef<number>(0);
  const activeStateCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    syncStandaloneDisplayAttribute(document, window, navigator);
    const unsubscribeDisplay = subscribeStandaloneDisplayMode(() => {
      syncStandaloneDisplayAttribute(document, window, navigator);
    });

    if (
      typeof navigator === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !window.isSecureContext ||
      isLocalDevelopmentHost(window.location?.hostname)
    ) {
      if (isLocalDevelopmentHost(window.location?.hostname)) {
        void clearLocalDevelopmentServiceWorkers();
      }
      return () => {
        unsubscribeDisplay();
      };
    }

    let cancelled = false;
    let cleanupFns: Array<() => void> = [];

    const watchInstallingWorker = (worker: ServiceWorker, reg: ServiceWorkerRegistration) => {
      const onStateChange = () => {
        if (cancelled) return;
        if (worker.state === 'installed' && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting || worker);
          setPhase('waiting');
          setDismissed(false);
        } else if (worker.state === 'redundant') {
          setWaitingWorker((prev) => (prev === worker ? null : prev));
          setPhase((prev) => (prev === 'waiting' || prev === 'activating' ? 'idle' : prev));
        }
      };
      worker.addEventListener('statechange', onStateChange);
      cleanupFns.push(() => worker.removeEventListener('statechange', onStateChange));
    };

    const onControllerChange = () => {
      if (cancelled) return;
      // Intentionally do NOT auto-reload so active pages/dashboard sessions remain undisturbed.
      setWaitingWorker(null);
      if (navigator.serviceWorker.controller?.state === 'activated') {
        setPhase((prev) => (prev === 'activating' || prev === 'waiting' ? 'activated' : prev));
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    cleanupFns.push(() =>
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
    );

    void registerTrenchLabsServiceWorker().then((reg) => {
      if (cancelled || !reg) return;
      lastUpdateCheckMsRef.current = Date.now();

      if (reg.waiting && navigator.serviceWorker.controller) {
        setWaitingWorker(reg.waiting);
        setPhase('waiting');
      }

      if (reg.installing) {
        watchInstallingWorker(reg.installing, reg);
      }

      const onUpdateFound = () => {
        if (cancelled || !reg.installing) return;
        watchInstallingWorker(reg.installing, reg);
      };
      reg.addEventListener('updatefound', onUpdateFound);
      cleanupFns.push(() => reg.removeEventListener('updatefound', onUpdateFound));

      const onVisibilityChange = () => {
        if (cancelled || document.visibilityState !== 'visible') return;
        if (typeof reg.update !== 'function') return;
        const now = Date.now();
        if (now - lastUpdateCheckMsRef.current < SW_UPDATE_CHECK_MIN_INTERVAL_MS) return;
        lastUpdateCheckMsRef.current = now;
        void reg.update().catch(() => {});
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      cleanupFns.push(() => document.removeEventListener('visibilitychange', onVisibilityChange));
    });

    return () => {
      cancelled = true;
      unsubscribeDisplay();
      activeStateCleanupRef.current?.();
      activeStateCleanupRef.current = null;
      for (const fn of cleanupFns) fn();
      cleanupFns = [];
    };
  }, []);

  if (!isPublicUpdateSurface(pathname) || dismissed || phase === 'idle') {
    return null;
  }

  const handleApplyUpdate = () => {
    if (!waitingWorker) return;
    activeStateCleanupRef.current?.();
    activeStateCleanupRef.current = null;

    if (waitingWorker.state === 'redundant') {
      setWaitingWorker(null);
      setPhase('idle');
      return;
    }

    setPhase('activating');
    const workerRef = waitingWorker;
    const onActivatedState = () => {
      if (workerRef.state === 'activated') {
        workerRef.removeEventListener('statechange', onActivatedState);
        activeStateCleanupRef.current = null;
        setWaitingWorker(null);
        setPhase('activated');
      } else if (workerRef.state === 'redundant') {
        workerRef.removeEventListener('statechange', onActivatedState);
        activeStateCleanupRef.current = null;
        setWaitingWorker(null);
        setPhase('idle');
      }
    };
    workerRef.addEventListener('statechange', onActivatedState);
    activeStateCleanupRef.current = () =>
      workerRef.removeEventListener('statechange', onActivatedState);
    activateWaitingServiceWorker(workerRef);
  };

  const handleManualReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  return (
    <aside
      aria-label="Application update"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom,0px))] right-[max(1rem,env(safe-area-inset-right,0px))] z-40 max-w-[calc(100vw-2rem)] rounded-card border border-border-default bg-surface px-3.5 py-2.5 shadow-lg"
    >
      <div className="flex flex-wrap items-center gap-3">
        <div role="status" aria-live="polite" className="flex items-center gap-2 font-mono text-xs text-text-primary">
          <span className="h-2 w-2 shrink-0 rounded-full bg-mint-400" aria-hidden="true" />
          {phase === 'activated' ? (
            <span>Update ready · Reload when convenient</span>
          ) : phase === 'activating' ? (
            <span>Activating update…</span>
          ) : (
            <span>Update available</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {phase === 'waiting' && (
            <button
              type="button"
              onClick={handleApplyUpdate}
              data-testid="pwa-apply-update"
              className="min-h-[36px] rounded-input border border-mint-700 bg-mint-400 px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-text-inverse transition-colors hover:bg-mint-300 tl-focus-ring"
            >
              Apply update
            </button>
          )}
          {phase === 'activated' && (
            <button
              type="button"
              onClick={handleManualReload}
              data-testid="pwa-reload-after-update"
              className="min-h-[36px] rounded-input border border-mint-700 bg-mint-400 px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-text-inverse transition-colors hover:bg-mint-300 tl-focus-ring"
            >
              Reload page
            </button>
          )}
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss update notification"
            data-testid="pwa-dismiss-update"
            className="min-h-[36px] rounded-input border border-border-default bg-transparent px-2.5 py-1.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary tl-focus-ring"
          >
            Dismiss
          </button>
        </div>
      </div>
    </aside>
  );
}
