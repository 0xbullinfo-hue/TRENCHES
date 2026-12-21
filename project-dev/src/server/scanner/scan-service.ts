import crypto from 'crypto';
import { z } from 'zod';
import { isKvConfigured, kvGet, kvLock, kvSetEx, kvUnlock } from '@/server/kv';
import type { ScannerTelemetryEvent, ScannerTelemetrySink } from './telemetry';
import {
  SCANNER_CHAIN_SPECS,
  type ParsedScannerInput,
  type ProviderOutcome,
  type ScanAmbiguousResponse,
  type ScanErrorResponse,
  type ScanOkResponse,
  type ScannerChain,
  type SecurityReconciliationMetadata,
  type SolanaRugCheckObservations,
} from '@/lib/scanner/types';
import type { PublicScanReportOkResponse } from '@/lib/scanner/public-report-types';
import { analyzeTokenSecurity, DEFAULT_SCANNER_POLICY_GATES } from './analyzer';
import { resolveChainAndMarketPair } from './pair-resolver';
import { fetchDexScreenerPaidStatus } from './providers/dexscreener';
import { fetchGoPlusTokenSecurity } from './providers/goplus';
import { fetchGoPlusSolanaSecurity } from './providers/goplus-solana';
import type { ProviderHttpDeps } from './providers/http';
import { reconcileSolanaProviderObservations } from './providers/reconcile';
import { fetchRugCheckReport } from './providers/rugcheck';
import { fetchSolanaCurrentEpoch } from './providers/solana-epoch';
import { buildPublicScanReport } from './public-report';

export const SCANNER_CACHE_TTL_SECONDS = 30;
export const SCANNER_NEGATIVE_CACHE_TTL_SECONDS = 30;
export const SCANNER_AMBIGUOUS_CACHE_TTL_SECONDS = 30;
// Max provider sequence is 5000ms discovery + 5000ms security = 10000ms.
// Waiter budget (11000ms) covers the full 10000ms execution window + overhead while
// remaining safely below the 15s lock TTL (4000ms safety buffer).
export const SCANNER_LOCK_TTL_SECONDS = 15;
export const DEFAULT_SCANNER_LOCK_WAIT_MS = 11_000;
export const MAX_SCANNER_MEMORY_CACHE_ENTRIES = 500;

export interface ScannerCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  lock(key: string, token: string, ttlSec: number): Promise<boolean>;
  unlock(key: string, token: string): Promise<void>;
}

/**
 * Bounded in-memory cache + lock fallback (evicts expired entries on sweep and oldest entry
 * once capacity reaches MAX_SCANNER_MEMORY_CACHE_ENTRIES).
 */
export function createMemoryScannerCacheStore(
  now: () => number = Date.now,
  maxEntries: number = MAX_SCANNER_MEMORY_CACHE_ENTRIES
): ScannerCacheStore {
  const data = new Map<string, { value: string; expiresAt: number }>();
  const locks = new Map<string, { token: string; expiresAt: number }>();

  function sweepExpired(nowMs: number) {
    for (const [k, entry] of data.entries()) {
      if (entry.expiresAt <= nowMs) data.delete(k);
    }
    for (const [k, entry] of locks.entries()) {
      if (entry.expiresAt <= nowMs) locks.delete(k);
    }
  }

  return {
    async get(key) {
      const nowMs = now();
      const hit = data.get(key);
      if (!hit) return null;
      if (hit.expiresAt <= nowMs) {
        data.delete(key);
        return null;
      }
      return hit.value;
    },
    async set(key, value, ttlSec) {
      const nowMs = now();
      if (data.size >= maxEntries) {
        sweepExpired(nowMs);
        while (data.size >= maxEntries) {
          const oldest = data.keys().next().value;
          if (oldest === undefined) break;
          data.delete(oldest);
        }
      }
      data.set(key, { value, expiresAt: nowMs + Math.max(1, ttlSec) * 1000 });
    },
    async lock(key, token, ttlSec) {
      const nowMs = now();
      if (locks.size >= maxEntries) {
        sweepExpired(nowMs);
        while (locks.size >= maxEntries) {
          const oldest = locks.keys().next().value;
          if (oldest === undefined) break;
          locks.delete(oldest);
        }
      }
      const cur = locks.get(key);
      if (cur && cur.expiresAt > nowMs) return false;
      locks.set(key, { token, expiresAt: nowMs + Math.max(1, ttlSec) * 1000 });
      return true;
    },
    async unlock(key, token) {
      if (locks.get(key)?.token === token) {
        locks.delete(key);
      }
    },
  };
}

export function createDefaultScannerCacheStore(
  env: NodeJS.ProcessEnv = process.env
): ScannerCacheStore {
  const mem = createMemoryScannerCacheStore();
  if (!isKvConfigured(env)) return mem;

  return {
    async get(key) {
      try {
        const val = await kvGet(key);
        if (val !== null) return val;
      } catch {
        // Degrade safely to bounded process-local cache on Redis errors
      }
      return mem.get(key);
    },
    async set(key, value, ttlSec) {
      const safeTtl = Math.max(1, Math.ceil(ttlSec));
      await mem.set(key, value, safeTtl);
      try {
        await kvSetEx(key, value, safeTtl);
      } catch {
        // Non-fatal; process cache preserves hit behavior
      }
    },
    async lock(key, token, ttlSec) {
      return kvLock(key, token, Math.max(1, Math.ceil(ttlSec)));
    },
    async unlock(key, token) {
      await kvUnlock(key, token);
    },
  };
}

/**
 * Chain-aware canonical cache key:
 * - SOLANA: preserves exact case-sensitive Base58 mint (`scan:v1:solana:<mint>`)
 * - EVM (ETHEREUM / BSC / BASE): normalized lowercase (`scan:v1:<chain>:<lowercaseAddress>`)
 */
export function scannerCacheKey(chain: ScannerChain, canonicalAddress: string): string {
  const spec = SCANNER_CHAIN_SPECS[chain];
  const normalized =
    chain === 'SOLANA' ? canonicalAddress.trim() : canonicalAddress.trim().toLowerCase();
  return `scan:v1:${spec.cacheKeyPrefix}:${normalized}`;
}

export function scannerNegativeCacheKey(parsed: ParsedScannerInput): string {
  switch (parsed.kind) {
    case 'solana_address':
      return `scan:v1:neg:solana:${parsed.ca}`;
    case 'evm_address':
      return `scan:v1:neg:${parsed.explicitChain ? SCANNER_CHAIN_SPECS[parsed.explicitChain].cacheKeyPrefix : 'evm'}:${parsed.ca}`;
    case 'dexscreener_token_url':
      return `scan:v1:neg:${SCANNER_CHAIN_SPECS[parsed.chain].cacheKeyPrefix}:tok:${parsed.ca}`;
    case 'dexscreener_pair_url':
      return `scan:v1:neg:${SCANNER_CHAIN_SPECS[parsed.chain].cacheKeyPrefix}:pair:${parsed.pairAddress}`;
  }
}

/**
 * Deterministic pre-resolution cache/lock identity so unresolved inputs (auto EVM lookup or
 * DexScreener pair URL) participate in distributed single-flight locking without colliding with
 * canonical token cache keys.
 */
export function buildPreResolutionKey(parsed: ParsedScannerInput): string {
  switch (parsed.kind) {
    case 'solana_address':
      return scannerCacheKey('SOLANA', parsed.ca);
    case 'evm_address':
      return parsed.explicitChain
        ? scannerCacheKey(parsed.explicitChain, parsed.ca)
        : `scan:v1:res:evm-auto:${parsed.ca}`;
    case 'dexscreener_token_url':
      return scannerCacheKey(parsed.chain, parsed.ca);
    case 'dexscreener_pair_url':
      return `scan:v1:res:pair:${SCANNER_CHAIN_SPECS[parsed.chain].cacheKeyPrefix}:${parsed.pairAddress}`;
  }
}

const cachedScanRecordSchema = z.object({
  v: z.literal(1),
  kind: z.enum(['ok', 'ambiguous', 'no_match']),
  payload: z.unknown(),
  cachedAtMs: z.number().finite(),
  paidIncluded: z.boolean().optional(),
});

const scanAmbiguousResponseSchema = z
  .object({
    ok: z.literal(true),
    status: z.literal('ambiguous'),
    address: z.string().min(1),
    candidates: z.array(
      z.object({
        chain: z.enum(['SOLANA', 'ETHEREUM', 'BSC', 'BASE']),
        chainId: z.enum(['solana', 'ethereum', 'bsc', 'base']),
        pairAddress: z.string().min(1),
        liquidityUsd: z.number().nullable(),
      }).passthrough()
    ).min(2),
    fetchedAt: z.string().min(1),
  })
  .passthrough();

const scanOkResponseSchema = z
  .object({
    ok: z.literal(true),
    status: z.literal('ok'),
    chain: z.enum(['SOLANA', 'ETHEREUM', 'BSC', 'BASE']),
    ecosystem: z.enum(['solana', 'evm']),
    canonicalAddress: z.string().min(1),
    market: z.object({
      chain: z.enum(['SOLANA', 'ETHEREUM', 'BSC', 'BASE']),
      tokenAddress: z.string().min(1),
      pairAddress: z.string().min(1),
    }).passthrough(),
    security: z.object({
      provider: z.enum(['rugcheck', 'goplus']),
      outcome: z.object({ status: z.string().min(1) }).passthrough(),
    }),
    completeness: z.enum(['complete', 'partial']),
    scannedAt: z.string().min(1),
  })
  .passthrough();

export type ScanServiceResult =
  | { httpStatus: 200; body: ScanOkResponse | ScanAmbiguousResponse }
  | { httpStatus: 400 | 404 | 429 | 502 | 503; body: ScanErrorResponse };

export type ScanReportServiceResult =
  | { httpStatus: 200; body: PublicScanReportOkResponse | ScanAmbiguousResponse }
  | { httpStatus: 400 | 404 | 429 | 502 | 503; body: ScanErrorResponse };

const publicScanReportOkSchema = z
  .object({
    ok: z.literal(true),
    status: z.literal('ok'),
    chain: z.enum(['SOLANA', 'ETHEREUM', 'BSC', 'BASE']),
    chainLabel: z.string().min(1),
    ecosystem: z.enum(['solana', 'evm']),
    canonicalAddress: z.string().min(1),
    cache: z.object({ hit: z.boolean(), ttlSeconds: z.number().finite() }),
    overview: z.object({ contractAddress: z.string().min(1) }).passthrough(),
    assessment: z
      .object({
        classification: z.enum(['LOW RISK', 'MEDIUM', 'HIGH', 'CRITICAL', 'UNVERIFIED']),
        completeness: z.enum(['complete', 'partial']),
      })
      .passthrough(),
    scannedAt: z.string().min(1),
  })
  .passthrough();

export function scannerReportCacheKey(chain: ScannerChain, canonicalAddress: string): string {
  return `report:${scannerCacheKey(chain, canonicalAddress)}`;
}

export function buildReportPreResolutionKey(parsed: ParsedScannerInput): string {
  return `report:${buildPreResolutionKey(parsed)}`;
}

export type ScanCacheState = Extract<
  ScannerTelemetryEvent,
  { type: 'scanner.request' }
>['cacheState'];

export interface ScanDiagnostics {
  chain: ScannerChain | null;
  cacheState: ScanCacheState;
  classification?: PublicScanReportOkResponse['assessment']['classification'] | null;
  completeness?: 'complete' | 'partial' | null;
}

export interface ScanCallOptions {
  signal?: AbortSignal;
  telemetry?: ScannerTelemetrySink;
  onDiagnostics?: (diag: ScanDiagnostics) => void;
}

function createScanAbortError(): Error {
  const err = new Error('Scan request aborted');
  err.name = 'AbortError';
  return err;
}

function addressesEqualNormalized(chain: ScannerChain, a: string, b: string): boolean {
  return chain === 'SOLANA'
    ? a.trim() === b.trim()
    : a.trim().toLowerCase() === b.trim().toLowerCase();
}

function matchesExpectedOkTarget(
  target: ParsedScannerInput,
  hitChain: ScannerChain,
  hitAddress: string,
  hitPairAddress?: string | null,
  hitResolvedFrom?: ParsedScannerInput['kind']
): boolean {
  switch (target.kind) {
    case 'solana_address':
      return hitChain === 'SOLANA' && hitAddress.trim() === target.ca.trim();
    case 'dexscreener_token_url':
      return (
        hitChain === target.chain &&
        addressesEqualNormalized(target.chain, hitAddress, target.ca)
      );
    case 'evm_address':
      if (target.explicitChain && hitChain !== target.explicitChain) return false;
      if (!target.explicitChain && hitChain === 'SOLANA') return false;
      return hitAddress.trim().toLowerCase() === target.ca.trim().toLowerCase();
    case 'dexscreener_pair_url':
      if (hitChain !== target.chain) return false;
      if (hitResolvedFrom && hitResolvedFrom !== 'dexscreener_pair_url') return false;
      if (hitPairAddress) {
        return addressesEqualNormalized(target.chain, hitPairAddress, target.pairAddress);
      }
      return true;
  }
}

export interface ScanServiceDeps extends ProviderHttpDeps {
  store?: ScannerCacheStore;
  sleep?: (ms: number) => Promise<void>;
  lockWaitMs?: number;
  lockPollMs?: number;
  includePaidStatus?: boolean;
  getCurrentEpoch?: () => Promise<ProviderOutcome<bigint>>;
  /** Optional secondary Solana security fetcher for deterministic provider reconciliation. */
  reconcileSecondaryFetcher?: (
    mintAddress: string,
    primaryPairAddress: string
  ) => Promise<ProviderOutcome<SolanaRugCheckObservations>>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface ActiveFlight<T> {
  promise: Promise<T>;
  waiters: number;
  controller: AbortController;
  settled: boolean;
}

async function sleepWithAbort(
  ms: number,
  sleepFn: (ms: number) => Promise<void>,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) throw createScanAbortError();
  if (!signal) {
    await sleepFn(ms);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(createScanAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    sleepFn(ms).then(
      () => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

export function createScannerService(overrides: ScanServiceDeps = {}) {
  const store = overrides.store ?? createDefaultScannerCacheStore(overrides.env);
  const nowFn = overrides.now ?? Date.now;
  const sleepFn = overrides.sleep ?? defaultSleep;
  const lockWaitMs = overrides.lockWaitMs ?? DEFAULT_SCANNER_LOCK_WAIT_MS;
  const lockPollMs = overrides.lockPollMs ?? 200;
  const includePaidStatus = overrides.includePaidStatus ?? true;
  const inflight = new Map<string, ActiveFlight<ScanServiceResult>>();
  const inflightReports = new Map<string, ActiveFlight<ScanReportServiceResult>>();

  const baseHttpDeps: ProviderHttpDeps = {
    fetch: overrides.fetch,
    now: nowFn,
    env: overrides.env,
    timeoutMs: overrides.timeoutMs,
    cooldowns: overrides.cooldowns,
    cooldownStore: overrides.store,
    telemetry: overrides.telemetry,
  };

  async function runCoalescedFlight<T>(
    map: Map<string, ActiveFlight<T>>,
    flightKey: string,
    runner: (flightSignal: AbortSignal) => Promise<T>,
    callerSignal?: AbortSignal
  ): Promise<T> {
    if (callerSignal?.aborted) {
      throw createScanAbortError();
    }

    let entry = map.get(flightKey);
    if (entry && entry.controller.signal.aborted) {
      map.delete(flightKey);
      entry = undefined;
    }
    if (!entry) {
      const controller = new AbortController();
      const created: ActiveFlight<T> = {
        waiters: 0,
        controller,
        settled: false,
        promise: Promise.resolve() as Promise<T>,
      };
      created.promise = runner(controller.signal).finally(() => {
        created.settled = true;
        if (map.get(flightKey) === created) {
          map.delete(flightKey);
        }
      });
      map.set(flightKey, created);
      entry = created;
    }

    entry.waiters += 1;
    let released = false;
    const releaseWaiter = () => {
      if (released) return;
      released = true;
      entry.waiters = Math.max(0, entry.waiters - 1);
      if (entry.waiters === 0 && !entry.settled) {
        entry.controller.abort();
        if (map.get(flightKey) === entry) {
          map.delete(flightKey);
        }
      }
    };

    if (!callerSignal) {
      try {
        return await entry.promise;
      } finally {
        releaseWaiter();
      }
    }

    return new Promise<T>((resolve, reject) => {
      const onCallerAbort = () => {
        releaseWaiter();
        reject(createScanAbortError());
      };
      if (callerSignal.aborted) {
        onCallerAbort();
        return;
      }
      callerSignal.addEventListener('abort', onCallerAbort, { once: true });
      entry.promise.then(
        (res) => {
          callerSignal.removeEventListener('abort', onCallerAbort);
          releaseWaiter();
          resolve(res);
        },
        (err) => {
          callerSignal.removeEventListener('abort', onCallerAbort);
          releaseWaiter();
          reject(err);
        }
      );
    });
  }

  async function fetchSolanaSecurityWithFallback(
    mintAddress: string,
    primaryPairAddress: string,
    httpDeps: ProviderHttpDeps
  ): Promise<{
    outcome: ProviderOutcome<SolanaRugCheckObservations>;
    reconciliation: SecurityReconciliationMetadata | null;
  }> {
    if (httpDeps.signal?.aborted) {
      return { outcome: { status: 'unavailable', reason: 'Request cancelled' }, reconciliation: null };
    }
    const primary = await fetchRugCheckReport('SOLANA', mintAddress, {
      ...httpDeps,
      primaryPairAddress,
      getCurrentEpoch:
        overrides.getCurrentEpoch ??
        (overrides.fetch
          ? undefined
          : () =>
              fetchSolanaCurrentEpoch({
                ...httpDeps,
                epochStore: overrides.store,
              })),
    });

    if (httpDeps.signal?.aborted) {
      return { outcome: { status: 'unavailable', reason: 'Request cancelled' }, reconciliation: null };
    }

    if (overrides.reconcileSecondaryFetcher) {
      const secondary = await overrides.reconcileSecondaryFetcher(mintAddress, primaryPairAddress);
      const reconciled = reconcileSolanaProviderObservations({
        primaryOutcome: primary,
        secondaryOutcome: secondary,
        expectedMint: mintAddress,
        primaryPairAddress,
        nowMs: nowFn(),
      });
      return {
        outcome: reconciled.outcome,
        reconciliation: reconciled.reconciliation,
      };
    }

    if (primary.status === 'ok' || primary.status === 'no_match') {
      const singleChecked = reconcileSolanaProviderObservations({
        primaryOutcome: primary,
        expectedMint: mintAddress,
        primaryPairAddress,
        nowMs: nowFn(),
      });
      return {
        outcome: singleChecked.outcome,
        reconciliation: singleChecked.reconciliation,
      };
    }

    const fallback = await fetchGoPlusSolanaSecurity('SOLANA', mintAddress, {
      ...httpDeps,
      primaryPairAddress,
    });
    if (fallback.status === 'ok') {
      const singleFallback = reconcileSolanaProviderObservations({
        primaryOutcome: fallback,
        expectedMint: mintAddress,
        primaryPairAddress,
        nowMs: nowFn(),
      });
      return {
        outcome: singleFallback.outcome,
        reconciliation: singleFallback.reconciliation,
      };
    }

    // Preserve the primary RugCheck failure reason when fallback also fails.
    return { outcome: primary, reconciliation: null };
  }

  async function readValidatedSharedCache(
    key: string,
    expectedTarget?: ParsedScannerInput
  ): Promise<ScanOkResponse | ScanAmbiguousResponse | null> {
    let raw: string | null = null;
    try {
      raw = await store.get(key);
    } catch {
      return null;
    }
    if (!raw) return null;

    try {
      const parsed = cachedScanRecordSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return null;
      if (parsed.data.kind === 'ok') {
        if (includePaidStatus && parsed.data.paidIncluded === false) return null;
        if (nowFn() - parsed.data.cachedAtMs > SCANNER_CACHE_TTL_SECONDS * 1000) return null;
        const bodyParsed = scanOkResponseSchema.safeParse(parsed.data.payload);
        if (!bodyParsed.success) return null;
        const hit = bodyParsed.data as unknown as ScanOkResponse;
        if (
          expectedTarget &&
          !matchesExpectedOkTarget(
            expectedTarget,
            hit.chain,
            hit.canonicalAddress,
            hit.market.pairAddress,
            hit.resolvedFrom
          )
        ) {
          return null;
        }
        return {
          ...hit,
          cache: {
            ...hit.cache,
            hit: true,
          },
        };
      }
      if (parsed.data.kind === 'ambiguous') {
        if (nowFn() - parsed.data.cachedAtMs > SCANNER_AMBIGUOUS_CACHE_TTL_SECONDS * 1000) return null;
        const ambParsed = scanAmbiguousResponseSchema.safeParse(parsed.data.payload);
        if (!ambParsed.success) return null;
        const hit = ambParsed.data as unknown as ScanAmbiguousResponse;
        if (
          expectedTarget &&
          (expectedTarget.kind !== 'evm_address' ||
            expectedTarget.explicitChain !== null ||
            hit.address.trim().toLowerCase() !== expectedTarget.ca.trim().toLowerCase())
        ) {
          return null;
        }
        return hit;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function readValidatedNegativeCache(negKey: string): Promise<boolean> {
    let raw: string | null = null;
    try {
      raw = await store.get(negKey);
    } catch {
      return false;
    }
    if (!raw) return false;
    try {
      const parsed = cachedScanRecordSchema.safeParse(JSON.parse(raw));
      if (!parsed.success || parsed.data.kind !== 'no_match') return false;
      return nowFn() - parsed.data.cachedAtMs <= SCANNER_NEGATIVE_CACHE_TTL_SECONDS * 1000;
    } catch {
      return false;
    }
  }

  async function executeScanUncached(
    parsed: ParsedScannerInput,
    waitCacheKey: string,
    negKey: string,
    httpDeps: ProviderHttpDeps
  ): Promise<ScanServiceResult> {
    if (httpDeps.signal?.aborted) throw createScanAbortError();

    // Re-check cache after acquiring single-flight / lock
    const cached = await readValidatedSharedCache(waitCacheKey, parsed);
    if (cached) return { httpStatus: 200, body: cached };
    if (await readValidatedNegativeCache(negKey)) {
      return {
        httpStatus: 404,
        body: {
          ok: false,
          status: 'no_match',
          error: 'No matching token or liquidity pair found on supported networks.',
        },
      };
    }

    const resolution = await resolveChainAndMarketPair(parsed, httpDeps);
    if (httpDeps.signal?.aborted) throw createScanAbortError();

    if (resolution.status === 'ambiguous') {
      const ambiguousBody: ScanAmbiguousResponse = {
        ok: true,
        status: 'ambiguous',
        address: resolution.address,
        candidates: resolution.candidates,
        fetchedAt: resolution.fetchedAt,
      };
      await store
        .set(
          waitCacheKey,
          JSON.stringify({ v: 1, kind: 'ambiguous', payload: ambiguousBody, cachedAtMs: nowFn() }),
          SCANNER_AMBIGUOUS_CACHE_TTL_SECONDS
        )
        .catch(() => {});
      return {
        httpStatus: 200,
        body: ambiguousBody,
      };
    }

    if (resolution.status === 'unsupported_chain') {
      return {
        httpStatus: 400,
        body: {
          ok: false,
          status: 'unsupported_chain',
          error: `Token found only on unsupported networks (${resolution.unsupportedChains.join(', ')}). Supported chains: Solana, Ethereum, BNB Chain, and Base.`,
        },
      };
    }

    if (resolution.status === 'no_match') {
      await store
        .set(
          negKey,
          JSON.stringify({ v: 1, kind: 'no_match', payload: null, cachedAtMs: nowFn() }),
          SCANNER_NEGATIVE_CACHE_TTL_SECONDS
        )
        .catch(() => {});
      return {
        httpStatus: 404,
        body: {
          ok: false,
          status: 'no_match',
          error: 'No matching token or liquidity pair found on supported networks.',
        },
      };
    }

    if (resolution.status === 'provider_failure') {
      const out = resolution.outcome;
      if (out.status === 'rate_limited') {
        return {
          httpStatus: 429,
          body: {
            ok: false,
            status: 'rate_limited',
            error: 'Market discovery provider temporarily rate limited. Please retry shortly.',
            retryAfter: out.retryAfter ?? 60,
          },
        };
      }
      if (out.status === 'oversized') {
        return {
          httpStatus: 502,
          body: {
            ok: false,
            status: 'malformed_upstream',
            error: 'Market discovery provider response exceeded the supported size limit.',
          },
        };
      }
      if (out.status === 'malformed') {
        return {
          httpStatus: 502,
          body: {
            ok: false,
            status: 'malformed_upstream',
            error: 'Market discovery provider returned an unexpected response.',
          },
        };
      }
      return {
        httpStatus: 503,
        body: {
          ok: false,
          status: 'provider_unavailable',
          error: 'Market discovery provider is temporarily unavailable.',
        },
      };
    }

    // Chain and canonical token address are now verified. Check canonical cache before security fan-out
    // (never reuse token-level cache across pair-URL scans or mismatched primary pairs).
    const canonicalKey = scannerCacheKey(resolution.chain, resolution.canonicalAddress);
    if (canonicalKey !== waitCacheKey && parsed.kind !== 'dexscreener_pair_url') {
      const postResolveHit = await readValidatedSharedCache(canonicalKey, parsed);
      if (postResolveHit && postResolveHit.status === 'ok') {
        await store
          .set(
            waitCacheKey,
            JSON.stringify({
              v: 1,
              kind: 'ok',
              payload: postResolveHit,
              cachedAtMs: nowFn(),
              paidIncluded: includePaidStatus,
            }),
            SCANNER_CACHE_TTL_SECONDS
          )
          .catch(() => {});
        return { httpStatus: 200, body: postResolveHit };
      }
    }

    const spec = SCANNER_CHAIN_SPECS[resolution.chain];

    const [securitySettled, paidSettled] = await Promise.allSettled([
      resolution.chain === 'SOLANA'
        ? fetchSolanaSecurityWithFallback(
            resolution.canonicalAddress,
            resolution.market.pairAddress,
            httpDeps
          )
        : fetchGoPlusTokenSecurity(resolution.chain, resolution.canonicalAddress, {
            ...httpDeps,
            primaryPairAddress: resolution.market.pairAddress,
            dexId: resolution.market.dexId,
          }),
      includePaidStatus
        ? fetchDexScreenerPaidStatus(resolution.chain, resolution.canonicalAddress, httpDeps)
        : Promise.resolve({ status: 'skipped' as const, reason: 'Optional paid lookup disabled' }),
    ]);

    if (httpDeps.signal?.aborted) throw createScanAbortError();

    const securitySettledValue =
      securitySettled.status === 'fulfilled'
        ? securitySettled.value
        : ({ status: 'unavailable', reason: 'Security provider request failed' } as const);

    const securityOutcome =
      'outcome' in securitySettledValue ? securitySettledValue.outcome : securitySettledValue;

    const paidStatus: ScanOkResponse['paidStatus'] =
      paidSettled.status === 'fulfilled'
        ? paidSettled.value
        : { status: 'unavailable', reason: 'Orders lookup failed' };

    const sanitizedSecurityOutcome =
      resolution.chain === 'SOLANA' &&
      securityOutcome.status === 'ok' &&
      'mint' in securityOutcome.data
        ? (() => {
            const publicData = { ...securityOutcome.data };
            delete publicData.riskEvidence;
            delete publicData.unknownRisks;
            delete publicData.transferFeeEvidence;
            delete publicData.token2022TransferFee;
            delete publicData.reportSource;
            return {
              ...securityOutcome,
              data: {
                ...publicData,
                risks: publicData.risks.map((r) => ({
                  name: r.name,
                  level: r.level,
                  description: r.description,
                  value: r.value,
                })),
              },
            };
          })()
        : securityOutcome;

    const securityBlock: ScanOkResponse['security'] =
      resolution.chain === 'SOLANA'
        ? {
            provider: 'rugcheck',
            outcome: sanitizedSecurityOutcome as ProviderOutcome<
              Extract<ScanOkResponse['security'], { provider: 'rugcheck' }>['outcome'] extends ProviderOutcome<
                infer U
              >
                ? U
                : never
            >,
          }
        : {
            provider: 'goplus',
            outcome: sanitizedSecurityOutcome as ProviderOutcome<
              Extract<ScanOkResponse['security'], { provider: 'goplus' }>['outcome'] extends ProviderOutcome<
                infer U
              >
                ? U
                : never
            >,
          };

    const isFallbackSecurity =
      resolution.chain === 'SOLANA' &&
      securityOutcome.status === 'ok' &&
      'mint' in securityOutcome.data &&
      securityOutcome.data.reportSource === 'goplus_solana_fallback';

    const completeness: ScanOkResponse['completeness'] =
      securityOutcome.status === 'ok' && !isFallbackSecurity ? 'complete' : 'partial';

    const okBody: ScanOkResponse = {
      ok: true,
      status: 'ok',
      chain: resolution.chain,
      ecosystem: spec.ecosystem,
      canonicalAddress: resolution.canonicalAddress,
      resolvedFrom: resolution.resolvedFrom,
      cache: {
        hit: false,
        ttlSeconds: SCANNER_CACHE_TTL_SECONDS,
        key: canonicalKey,
      },
      market: resolution.market,
      paidStatus,
      security: securityBlock,
      completeness,
      scannedAt: new Date(nowFn()).toISOString(),
    };

    const reconciliationMeta =
      'reconciliation' in securitySettledValue ? securitySettledValue.reconciliation : null;
    const hasUnresolvedScanConflict =
      reconciliationMeta?.hasMaterialConflict === true ||
      reconciliationMeta?.hasStaleSource === true ||
      reconciliationMeta?.hasMalformedSource === true ||
      resolution.hasDuplicatePoolConflict === true ||
      resolution.market.pairVerification?.status === 'unresolved';

    // Only persist to shared cache when the primary security provider succeeded without conflicts;
    // fallback, conflicted, or transient outage results stay partial and uncached so fresh verification recovers on retry.
    if (
      securityOutcome.status === 'ok' &&
      !isFallbackSecurity &&
      !hasUnresolvedScanConflict &&
      !httpDeps.signal?.aborted
    ) {
      const recordStr = JSON.stringify({
        v: 1,
        kind: 'ok',
        payload: okBody,
        cachedAtMs: nowFn(),
        paidIncluded: includePaidStatus,
      });
      if (parsed.kind !== 'dexscreener_pair_url') {
        await store.set(canonicalKey, recordStr, SCANNER_CACHE_TTL_SECONDS).catch(() => {});
      }
      if (waitCacheKey !== canonicalKey) {
        await store.set(waitCacheKey, recordStr, SCANNER_CACHE_TTL_SECONDS).catch(() => {});
      }
    }

    return { httpStatus: 200, body: okBody };
  }

  async function scanWithDistributedLock(
    parsed: ParsedScannerInput,
    httpDeps: ProviderHttpDeps
  ): Promise<ScanServiceResult> {
    const waitCacheKey = buildPreResolutionKey(parsed);
    const negKey = scannerNegativeCacheKey(parsed);

    const hit = await readValidatedSharedCache(waitCacheKey, parsed);
    if (hit) return { httpStatus: 200, body: hit };
    if (await readValidatedNegativeCache(negKey)) {
      return {
        httpStatus: 404,
        body: {
          ok: false,
          status: 'no_match',
          error: 'No matching token or liquidity pair found on supported networks.',
        },
      };
    }

    const lockKey = `lock:${waitCacheKey}`;
    const lockToken = crypto.randomUUID();
    let acquired = false;

    try {
      acquired = await store.lock(lockKey, lockToken, SCANNER_LOCK_TTL_SECONDS);
    } catch {
      // Redis unreachable -> fail open safely while process-local single-flight still protects this instance
      return executeScanUncached(parsed, waitCacheKey, negKey, httpDeps);
    }

    if (!acquired) {
      const deadline = nowFn() + lockWaitMs;
      while (nowFn() < deadline) {
        await sleepWithAbort(lockPollMs, sleepFn, httpDeps.signal);
        const peerHit = await readValidatedSharedCache(waitCacheKey, parsed);
        if (peerHit) return { httpStatus: 200, body: peerHit };
        if (await readValidatedNegativeCache(negKey)) {
          return {
            httpStatus: 404,
            body: {
              ok: false,
              status: 'no_match',
              error: 'No matching token or liquidity pair found on supported networks.',
            },
          };
        }
        // If peer finished with a transient uncached failure and released the lock early (or TTL expired),
        // re-acquire immediately instead of idling for the entire lockWaitMs window.
        try {
          acquired = await store.lock(lockKey, lockToken, SCANNER_LOCK_TTL_SECONDS);
          if (acquired) break;
        } catch {
          // Keep waiting within bounded deadline rather than launching duplicate upstream calls
        }
      }

      if (!acquired) {
        if (httpDeps.signal?.aborted) throw createScanAbortError();
        const finalHit = await readValidatedSharedCache(waitCacheKey, parsed);
        if (finalHit) return { httpStatus: 200, body: finalHit };
        if (await readValidatedNegativeCache(negKey)) {
          return {
            httpStatus: 404,
            body: {
              ok: false,
              status: 'no_match',
              error: 'No matching token or liquidity pair found on supported networks.',
            },
          };
        }
        try {
          acquired = await store.lock(lockKey, lockToken, SCANNER_LOCK_TTL_SECONDS);
        } catch {
          acquired = false;
        }
      }

      // Invariant: while another instance still holds the lock, a timed-out waiter must NOT
      // start duplicate upstream execution. Return an explicit temporary unavailable response.
      if (!acquired) {
        return {
          httpStatus: 503,
          body: {
            ok: false,
            status: 'provider_unavailable',
            error: 'Token scan is already in progress on another worker. Please retry shortly.',
          },
        };
      }
    }

    try {
      return await executeScanUncached(parsed, waitCacheKey, negKey, httpDeps);
    } finally {
      if (acquired) {
        await store.unlock(lockKey, lockToken).catch(() => {});
      }
    }
  }

  async function readValidatedSharedReportCache(
    key: string,
    expectedTarget?: ParsedScannerInput
  ): Promise<PublicScanReportOkResponse | ScanAmbiguousResponse | null> {
    let raw: string | null = null;
    try {
      raw = await store.get(key);
    } catch {
      return null;
    }
    if (!raw) return null;

    try {
      const parsed = cachedScanRecordSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) return null;
      if (parsed.data.kind === 'ok') {
        if (includePaidStatus && parsed.data.paidIncluded === false) return null;
        if (nowFn() - parsed.data.cachedAtMs > SCANNER_CACHE_TTL_SECONDS * 1000) return null;
        const bodyParsed = publicScanReportOkSchema.safeParse(parsed.data.payload);
        if (!bodyParsed.success) return null;
        const hit = bodyParsed.data as unknown as PublicScanReportOkResponse;
        if (
          expectedTarget &&
          !matchesExpectedOkTarget(
            expectedTarget,
            hit.chain,
            hit.canonicalAddress,
            hit.overview.primaryPairAddress,
            hit.resolvedFrom
          )
        ) {
          return null;
        }
        return {
          ...hit,
          cache: {
            ...hit.cache,
            hit: true,
          },
        };
      }
      if (parsed.data.kind === 'ambiguous') {
        if (nowFn() - parsed.data.cachedAtMs > SCANNER_AMBIGUOUS_CACHE_TTL_SECONDS * 1000) return null;
        const ambParsed = scanAmbiguousResponseSchema.safeParse(parsed.data.payload);
        if (!ambParsed.success) return null;
        const hit = ambParsed.data as unknown as ScanAmbiguousResponse;
        if (
          expectedTarget &&
          (expectedTarget.kind !== 'evm_address' ||
            expectedTarget.explicitChain !== null ||
            hit.address.trim().toLowerCase() !== expectedTarget.ca.trim().toLowerCase())
        ) {
          return null;
        }
        return hit;
      }
      return null;
    } catch {
      return null;
    }
  }

  async function executeScanReportUncached(
    parsed: ParsedScannerInput,
    waitCacheKey: string,
    negKey: string,
    httpDeps: ProviderHttpDeps
  ): Promise<{ result: ScanReportServiceResult; diag: ScanDiagnostics }> {
    if (httpDeps.signal?.aborted) throw createScanAbortError();

    const cached = await readValidatedSharedReportCache(waitCacheKey, parsed);
    if (cached) {
      return {
        result: { httpStatus: 200, body: cached },
        diag:
          cached.status === 'ambiguous'
            ? { chain: null, cacheState: 'ambiguous' }
            : {
                chain: cached.chain,
                cacheState: 'hit',
                classification: cached.assessment.classification,
                completeness: cached.assessment.completeness,
              },
      };
    }
    if (await readValidatedNegativeCache(negKey)) {
      return {
        result: {
          httpStatus: 404,
          body: {
            ok: false,
            status: 'no_match',
            error: 'No matching token or liquidity pair found on supported networks.',
          },
        },
        diag: { chain: null, cacheState: 'negative_hit' },
      };
    }

    const resolution = await resolveChainAndMarketPair(parsed, httpDeps);
    if (httpDeps.signal?.aborted) throw createScanAbortError();

    if (resolution.status === 'ambiguous') {
      const ambiguousBody: ScanAmbiguousResponse = {
        ok: true,
        status: 'ambiguous',
        address: resolution.address,
        candidates: resolution.candidates,
        fetchedAt: resolution.fetchedAt,
      };
      await store
        .set(
          waitCacheKey,
          JSON.stringify({ v: 1, kind: 'ambiguous', payload: ambiguousBody, cachedAtMs: nowFn() }),
          SCANNER_AMBIGUOUS_CACHE_TTL_SECONDS
        )
        .catch(() => {});
      return {
        result: { httpStatus: 200, body: ambiguousBody },
        diag: { chain: null, cacheState: 'ambiguous' },
      };
    }

    if (resolution.status === 'unsupported_chain') {
      return {
        result: {
          httpStatus: 400,
          body: {
            ok: false,
            status: 'unsupported_chain',
            error: `Token found only on unsupported networks (${resolution.unsupportedChains.join(', ')}). Supported chains: Solana, Ethereum, BNB Chain, and Base.`,
          },
        },
        diag: { chain: null, cacheState: 'bypass_error' },
      };
    }

    if (resolution.status === 'no_match') {
      await store
        .set(
          negKey,
          JSON.stringify({ v: 1, kind: 'no_match', payload: null, cachedAtMs: nowFn() }),
          SCANNER_NEGATIVE_CACHE_TTL_SECONDS
        )
        .catch(() => {});
      return {
        result: {
          httpStatus: 404,
          body: {
            ok: false,
            status: 'no_match',
            error: 'No matching token or liquidity pair found on supported networks.',
          },
        },
        diag: { chain: null, cacheState: 'miss' },
      };
    }

    if (resolution.status === 'provider_failure') {
      const out = resolution.outcome;
      if (out.status === 'rate_limited') {
        return {
          result: {
            httpStatus: 429,
            body: {
              ok: false,
              status: 'rate_limited',
              error: 'Market discovery provider temporarily rate limited. Please retry shortly.',
              retryAfter: out.retryAfter ?? 60,
            },
          },
          diag: { chain: null, cacheState: 'bypass_error' },
        };
      }
      if (out.status === 'oversized') {
        return {
          result: {
            httpStatus: 502,
            body: {
              ok: false,
              status: 'malformed_upstream',
              error: 'Market discovery provider response exceeded the supported size limit.',
            },
          },
          diag: { chain: null, cacheState: 'bypass_error' },
        };
      }
      if (out.status === 'malformed') {
        return {
          result: {
            httpStatus: 502,
            body: {
              ok: false,
              status: 'malformed_upstream',
              error: 'Market discovery provider returned an unexpected response.',
            },
          },
          diag: { chain: null, cacheState: 'bypass_error' },
        };
      }
      return {
        result: {
          httpStatus: 503,
          body: {
            ok: false,
            status: 'provider_unavailable',
            error: 'Market discovery provider is temporarily unavailable.',
          },
        },
        diag: { chain: null, cacheState: 'bypass_error' },
      };
    }

    const canonicalKey = scannerReportCacheKey(resolution.chain, resolution.canonicalAddress);
    if (canonicalKey !== waitCacheKey && parsed.kind !== 'dexscreener_pair_url') {
      const postResolveHit = await readValidatedSharedReportCache(canonicalKey, parsed);
      if (postResolveHit && postResolveHit.status === 'ok') {
        await store
          .set(
            waitCacheKey,
            JSON.stringify({
              v: 1,
              kind: 'ok',
              payload: postResolveHit,
              cachedAtMs: nowFn(),
              paidIncluded: includePaidStatus,
            }),
            SCANNER_CACHE_TTL_SECONDS
          )
          .catch(() => {});
        return {
          result: { httpStatus: 200, body: postResolveHit },
          diag: {
            chain: postResolveHit.chain,
            cacheState: 'hit',
            classification: postResolveHit.assessment.classification,
            completeness: postResolveHit.assessment.completeness,
          },
        };
      }
    }

    const [securitySettled, paidSettled] = await Promise.allSettled([
      resolution.chain === 'SOLANA'
        ? fetchSolanaSecurityWithFallback(
            resolution.canonicalAddress,
            resolution.market.pairAddress,
            httpDeps
          )
        : fetchGoPlusTokenSecurity(resolution.chain, resolution.canonicalAddress, {
            ...httpDeps,
            primaryPairAddress: resolution.market.pairAddress,
            dexId: resolution.market.dexId,
          }),
      includePaidStatus
        ? fetchDexScreenerPaidStatus(resolution.chain, resolution.canonicalAddress, httpDeps)
        : Promise.resolve({ status: 'skipped' as const, reason: 'Optional paid lookup disabled' }),
    ]);

    if (httpDeps.signal?.aborted) throw createScanAbortError();

    const securitySettledValue =
      securitySettled.status === 'fulfilled'
        ? securitySettled.value
        : ({ status: 'unavailable', reason: 'Security provider request failed' } as const);

    const securityOutcome =
      'outcome' in securitySettledValue ? securitySettledValue.outcome : securitySettledValue;
    const reconciliation =
      'reconciliation' in securitySettledValue ? securitySettledValue.reconciliation : null;

    const paidStatus: ScanOkResponse['paidStatus'] =
      paidSettled.status === 'fulfilled'
        ? paidSettled.value
        : { status: 'unavailable', reason: 'Orders lookup failed' };

    const typedSecurityOutcome =
      resolution.chain === 'SOLANA'
        ? ({
            provider: 'rugcheck' as const,
            outcome: securityOutcome,
          } as Parameters<typeof analyzeTokenSecurity>[0]['securityOutcome'])
        : ({
            provider: 'goplus' as const,
            outcome: securityOutcome,
          } as Parameters<typeof analyzeTokenSecurity>[0]['securityOutcome']);

    // Run Stage 3 analyzer on FULL unsanitized internal observations (including Token-2022 transfer fees).
    const analysis = analyzeTokenSecurity(
      {
        chain: resolution.chain,
        resolvedFrom: resolution.resolvedFrom,
        market: resolution.market,
        marketFetchedAt: resolution.marketFetchedAt,
        sameChainPoolCount: resolution.sameChainPoolCount,
        sameChainAggregateLiquidityUsd: resolution.sameChainAggregateLiquidityUsd,
        primaryPoolSharePct: resolution.primaryPoolSharePct,
        securityOutcome: typedSecurityOutcome,
        duplicatePairConflict: resolution.hasDuplicatePoolConflict === true,
        reconciliation,
        nowMs: nowFn(),
      },
      DEFAULT_SCANNER_POLICY_GATES
    );

    const rawReportBody = buildPublicScanReport({
      chain: resolution.chain,
      canonicalAddress: resolution.canonicalAddress,
      resolvedFrom: resolution.resolvedFrom,
      cacheHit: false,
      cacheTtlSeconds: SCANNER_CACHE_TTL_SECONDS,
      scannedAt: new Date(nowFn()).toISOString(),
      market: resolution.market,
      sameChainPoolCount: resolution.sameChainPoolCount,
      primaryPoolSharePct: resolution.primaryPoolSharePct,
      paidStatus,
      securityOutcome: typedSecurityOutcome,
      analysis,
    });

    const isReportFallbackSecurity =
      resolution.chain === 'SOLANA' &&
      securityOutcome.status === 'ok' &&
      'mint' in securityOutcome.data &&
      securityOutcome.data.reportSource === 'goplus_solana_fallback';

    const hasUnresolvedReconciliation =
      reconciliation?.hasMaterialConflict === true ||
      reconciliation?.hasStaleSource === true ||
      reconciliation?.hasMalformedSource === true ||
      resolution.hasDuplicatePoolConflict === true;

    const reportBody =
      hasUnresolvedReconciliation && rawReportBody.assessment.completeness !== 'partial'
        ? {
            ...rawReportBody,
            assessment: {
              ...rawReportBody.assessment,
              completeness: 'partial' as const,
              providerNotice:
                rawReportBody.assessment.providerNotice ??
                reconciliation?.conflictNotices?.[0] ??
                'Conflicting or incomplete provider data was detected; unconfirmed checks remain marked Unavailable.',
            },
            decision: {
              ...rawReportBody.decision,
              completeness: 'partial' as const,
            },
          }
        : rawReportBody;

    const hasLiquidityConflictOrStale =
      analysis.liquidityDiscrepancyState === 'confirmed_contradiction' ||
      analysis.liquidityDiscrepancyState === 'stale_provider_data';

    const canCacheReport =
      securityOutcome.status === 'ok' &&
      !isReportFallbackSecurity &&
      !hasUnresolvedReconciliation &&
      reportBody.assessment.completeness === 'complete' &&
      !hasLiquidityConflictOrStale &&
      !httpDeps.signal?.aborted;

    const cacheState: ScanCacheState = canCacheReport
      ? 'miss'
      : isReportFallbackSecurity
        ? 'bypass_fallback'
        : hasUnresolvedReconciliation || hasLiquidityConflictOrStale
          ? 'bypass_conflict'
          : reportBody.assessment.classification === 'UNVERIFIED' ||
              reportBody.assessment.completeness === 'partial'
            ? 'bypass_unverified'
            : 'bypass_error';

    if (canCacheReport) {
      const recordStr = JSON.stringify({
        v: 1,
        kind: 'ok',
        payload: reportBody,
        cachedAtMs: nowFn(),
        paidIncluded: includePaidStatus,
      });
      if (parsed.kind !== 'dexscreener_pair_url') {
        await store.set(canonicalKey, recordStr, SCANNER_CACHE_TTL_SECONDS).catch(() => {});
      }
      if (waitCacheKey !== canonicalKey) {
        await store.set(waitCacheKey, recordStr, SCANNER_CACHE_TTL_SECONDS).catch(() => {});
      }
    }

    return {
      result: { httpStatus: 200, body: reportBody },
      diag: {
        chain: reportBody.chain,
        cacheState,
        classification: reportBody.assessment.classification,
        completeness: reportBody.assessment.completeness,
      },
    };
  }

  async function scanReportWithDistributedLock(
    parsed: ParsedScannerInput,
    httpDeps: ProviderHttpDeps
  ): Promise<{ result: ScanReportServiceResult; diag: ScanDiagnostics }> {
    const waitCacheKey = buildReportPreResolutionKey(parsed);
    const negKey = scannerNegativeCacheKey(parsed);

    const hit = await readValidatedSharedReportCache(waitCacheKey, parsed);
    if (hit) {
      return {
        result: { httpStatus: 200, body: hit },
        diag:
          hit.status === 'ambiguous'
            ? { chain: null, cacheState: 'ambiguous' }
            : {
                chain: hit.chain,
                cacheState: 'hit',
                classification: hit.assessment.classification,
                completeness: hit.assessment.completeness,
              },
      };
    }
    if (await readValidatedNegativeCache(negKey)) {
      return {
        result: {
          httpStatus: 404,
          body: {
            ok: false,
            status: 'no_match',
            error: 'No matching token or liquidity pair found on supported networks.',
          },
        },
        diag: { chain: null, cacheState: 'negative_hit' },
      };
    }

    const lockKey = `lock:${waitCacheKey}`;
    const lockToken = crypto.randomUUID();
    let acquired = false;

    try {
      acquired = await store.lock(lockKey, lockToken, SCANNER_LOCK_TTL_SECONDS);
    } catch {
      return executeScanReportUncached(parsed, waitCacheKey, negKey, httpDeps);
    }

    if (!acquired) {
      const deadline = nowFn() + lockWaitMs;
      while (nowFn() < deadline) {
        await sleepWithAbort(lockPollMs, sleepFn, httpDeps.signal);
        const peerHit = await readValidatedSharedReportCache(waitCacheKey, parsed);
        if (peerHit) {
          return {
            result: { httpStatus: 200, body: peerHit },
            diag:
              peerHit.status === 'ambiguous'
                ? { chain: null, cacheState: 'ambiguous' }
                : {
                    chain: peerHit.chain,
                    cacheState: 'hit',
                    classification: peerHit.assessment.classification,
                    completeness: peerHit.assessment.completeness,
                  },
          };
        }
        if (await readValidatedNegativeCache(negKey)) {
          return {
            result: {
              httpStatus: 404,
              body: {
                ok: false,
                status: 'no_match',
                error: 'No matching token or liquidity pair found on supported networks.',
              },
            },
            diag: { chain: null, cacheState: 'negative_hit' },
          };
        }
        try {
          acquired = await store.lock(lockKey, lockToken, SCANNER_LOCK_TTL_SECONDS);
          if (acquired) break;
        } catch {
          // Keep waiting within bounded deadline rather than launching duplicate upstream calls
        }
      }

      if (!acquired) {
        if (httpDeps.signal?.aborted) throw createScanAbortError();
        const finalHit = await readValidatedSharedReportCache(waitCacheKey, parsed);
        if (finalHit) {
          return {
            result: { httpStatus: 200, body: finalHit },
            diag:
              finalHit.status === 'ambiguous'
                ? { chain: null, cacheState: 'ambiguous' }
                : {
                    chain: finalHit.chain,
                    cacheState: 'hit',
                    classification: finalHit.assessment.classification,
                    completeness: finalHit.assessment.completeness,
                  },
          };
        }
        if (await readValidatedNegativeCache(negKey)) {
          return {
            result: {
              httpStatus: 404,
              body: {
                ok: false,
                status: 'no_match',
                error: 'No matching token or liquidity pair found on supported networks.',
              },
            },
            diag: { chain: null, cacheState: 'negative_hit' },
          };
        }
        try {
          acquired = await store.lock(lockKey, lockToken, SCANNER_LOCK_TTL_SECONDS);
        } catch {
          acquired = false;
        }
      }

      if (!acquired) {
        return {
          result: {
            httpStatus: 503,
            body: {
              ok: false,
              status: 'provider_unavailable',
              error: 'Token scan is already in progress on another worker. Please retry shortly.',
            },
          },
          diag: { chain: null, cacheState: 'bypass_error' },
        };
      }
    }

    try {
      return await executeScanReportUncached(parsed, waitCacheKey, negKey, httpDeps);
    } finally {
      if (acquired) {
        await store.unlock(lockKey, lockToken).catch(() => {});
      }
    }
  }

  return {
    async scan(parsed: ParsedScannerInput, options: ScanCallOptions = {}): Promise<ScanServiceResult> {
      const flightKey = buildPreResolutionKey(parsed);
      return runCoalescedFlight(
        inflight,
        flightKey,
        (flightSignal) =>
          scanWithDistributedLock(parsed, {
            ...baseHttpDeps,
            signal: flightSignal,
            telemetry: options.telemetry ?? baseHttpDeps.telemetry,
          }),
        options.signal
      );
    },
    async scanReport(
      parsed: ParsedScannerInput,
      options: ScanCallOptions = {}
    ): Promise<ScanReportServiceResult> {
      const flightKey = buildReportPreResolutionKey(parsed);
      let latestDiag: ScanDiagnostics | null = null;
      const result = await runCoalescedFlight(
        inflightReports,
        flightKey,
        async (flightSignal) => {
          const out = await scanReportWithDistributedLock(parsed, {
            ...baseHttpDeps,
            signal: flightSignal,
            telemetry: options.telemetry ?? baseHttpDeps.telemetry,
          });
          latestDiag = out.diag;
          return out.result;
        },
        options.signal
      );
      if (options.onDiagnostics && latestDiag) {
        options.onDiagnostics(latestDiag);
      }
      return result;
    },
  };
}
