import { z } from 'zod';
import { SOLANA_RPC } from '@/lib/config';
import { isKvConfigured, kvGet, kvSetEx } from '@/server/kv';
import { solanaEpochInfoRpcResponseSchema } from '@/lib/scanner/schemas';
import type { ProviderOutcome } from '@/lib/scanner/types';
import {
  DEFAULT_SCANNER_PROVIDER_TIMEOUT_MS,
  type ProviderHttpDeps,
  type ScannerKvStore,
} from './http';

const MAX_RPC_EPOCH_BYTES = 16 * 1024;
const NON_MAINNET_HOST_PATTERN = /(^|\.)(devnet|testnet)(\.|$)|localhost|127\.0\.0\.1|\[::1\]/i;

export const SOLANA_EPOCH_CACHE_TTL_SEC = 120;
export const SOLANA_EPOCH_CACHE_KEY = 'scan:v1:sol-epoch:mainnet';
const MAX_EPOCH_L1_ENTRIES = 16;

const cachedEpochSchema = z.object({
  v: z.literal(1),
  network: z.literal('mainnet'),
  epoch: z.string().regex(/^\d+$/),
  expiresAtMs: z.number().finite().positive(),
});

const defaultKvEpochAdapter: ScannerKvStore = {
  get: (key) => kvGet(key),
  set: (key, value, ttlSec) => kvSetEx(key, value, Math.max(1, Math.ceil(ttlSec))),
};

interface CachedEpochEntry {
  epoch: bigint;
  expiresAtMs: number;
}

const defaultEpochL1 = new Map<string, CachedEpochEntry>();
const inflightEpochsByScope = new WeakMap<object, Map<string, Promise<ProviderOutcome<bigint>>>>();
const DEFAULT_INFLIGHT_SCOPE = {};

function getScopedInflightMap(scope: object): Map<string, Promise<ProviderOutcome<bigint>>> {
  let map = inflightEpochsByScope.get(scope);
  if (!map) {
    map = new Map();
    inflightEpochsByScope.set(scope, map);
  }
  return map;
}

export interface SolanaEpochDeps extends ProviderHttpDeps {
  epochStore?: ScannerKvStore;
  epochL1Cache?: Map<string, CachedEpochEntry>;
}

export function resetSolanaEpochCacheForTests(): void {
  defaultEpochL1.clear();
  inflightEpochsByScope.get(DEFAULT_INFLIGHT_SCOPE)?.clear();
}

/**
 * Verifies the configured RPC endpoint targets Solana mainnet rather than devnet/testnet/localnet.
 * Prevents mixing epochs from a different cluster with mainnet RugCheck token reports.
 */
export function isMainnetSolanaRpcUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'https:') return false;
    if (NON_MAINNET_HOST_PATTERN.test(u.hostname)) return false;
    if (/devnet|testnet/i.test(u.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

function resolveEpochStore(deps: SolanaEpochDeps): ScannerKvStore | null {
  if (deps.epochStore) return deps.epochStore;
  // Preserve isolated unit tests passing custom `fetch` or `epochL1Cache` without an explicit store.
  if (deps.epochL1Cache || deps.fetch) return null;
  const env = deps.env ?? process.env;
  return isKvConfigured(env) ? defaultKvEpochAdapter : null;
}

function readL1Epoch(
  cache: Map<string, CachedEpochEntry>,
  key: string,
  nowMs: number
): bigint | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.epoch <= BigInt(0) || hit.expiresAtMs <= nowMs) {
    cache.delete(key);
    return null;
  }
  const maxExpiresAt = nowMs + SOLANA_EPOCH_CACHE_TTL_SEC * 1000;
  if (hit.expiresAtMs > maxExpiresAt) {
    cache.delete(key);
    return null;
  }
  return hit.epoch;
}

function writeL1Epoch(
  cache: Map<string, CachedEpochEntry>,
  key: string,
  epoch: bigint,
  expiresAtMs: number
): void {
  if (cache.size >= MAX_EPOCH_L1_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { epoch, expiresAtMs });
}

async function readSharedEpoch(
  kvStore: ScannerKvStore | null,
  nowMs: number
): Promise<CachedEpochEntry | null> {
  if (!kvStore) return null;
  try {
    const raw = await kvStore.get(SOLANA_EPOCH_CACHE_KEY);
    if (!raw) return null;
    const parsed = cachedEpochSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    const epoch = BigInt(parsed.data.epoch);
    if (epoch <= BigInt(0)) return null;
    if (parsed.data.expiresAtMs <= nowMs) return null;
    const maxExpiresAt = nowMs + SOLANA_EPOCH_CACHE_TTL_SEC * 1000;
    const clampedExpiry = Math.min(parsed.data.expiresAtMs, maxExpiresAt);
    return { epoch, expiresAtMs: clampedExpiry };
  } catch {
    return null;
  }
}

async function writeSharedEpoch(
  kvStore: ScannerKvStore | null,
  epoch: bigint,
  expiresAtMs: number
): Promise<void> {
  if (!kvStore || epoch <= BigInt(0)) return;
  try {
    await kvStore.set(
      SOLANA_EPOCH_CACHE_KEY,
      JSON.stringify({
        v: 1,
        network: 'mainnet',
        epoch: epoch.toString(),
        expiresAtMs,
      }),
      SOLANA_EPOCH_CACHE_TTL_SEC
    );
  } catch {
    // Non-fatal; L1 cache still reduces repeat RPC calls on this instance.
  }
}

/**
 * Fetches the confirmed Solana mainnet epoch via JSON-RPC `getEpochInfo` with bounded
 * shared KV + L1 caching (120s max TTL) and process-local single-flight coalescing.
 * - Reuses existing `SOLANA_RPC` configuration (no new dependencies or paid providers).
 * - Never logs RPC URLs or credentials.
 * - Never caches epoch 0, non-mainnet endpoints, RPC errors, timeouts, or malformed payloads.
 */
export async function fetchSolanaCurrentEpoch(
  deps: SolanaEpochDeps = {}
): Promise<ProviderOutcome<bigint>> {
  const env = deps.env ?? process.env;
  const endpoint = (env.SOLANA_RPC?.trim() || SOLANA_RPC).trim();

  if (!isMainnetSolanaRpcUrl(endpoint)) {
    return {
      status: 'unavailable',
      reason: 'Configured Solana RPC endpoint is not a valid HTTPS mainnet cluster',
    };
  }

  const nowFn = deps.now ?? Date.now;
  const nowMs = nowFn();
  // Preserve isolated unit tests supplying a custom `fetch` without an explicit cache/store.
  const isolatedMockFetch = Boolean(deps.fetch && !deps.epochStore && !deps.epochL1Cache);
  const l1Cache = deps.epochL1Cache ?? (isolatedMockFetch ? new Map() : defaultEpochL1);
  const kvStore = resolveEpochStore(deps);

  const l1Hit = readL1Epoch(l1Cache, SOLANA_EPOCH_CACHE_KEY, nowMs);
  if (l1Hit !== null) {
    return {
      status: 'ok',
      data: l1Hit,
      fetchedAt: new Date(nowMs).toISOString(),
    };
  }

  const kvHit = await readSharedEpoch(kvStore, nowMs);
  if (kvHit !== null) {
    writeL1Epoch(l1Cache, SOLANA_EPOCH_CACHE_KEY, kvHit.epoch, kvHit.expiresAtMs);
    return {
      status: 'ok',
      data: kvHit.epoch,
      fetchedAt: new Date(nowMs).toISOString(),
    };
  }

  // Coalesce concurrent cache misses scoped to the active shared store (or default scope)
  // so concurrent requests issue at most 1 RPC call without colliding across isolated test stores.
  const inflightScope = kvStore ?? deps.epochL1Cache ?? (isolatedMockFetch ? {} : DEFAULT_INFLIGHT_SCOPE);
  const scopedInflight = getScopedInflightMap(inflightScope);
  const existing = scopedInflight.get(SOLANA_EPOCH_CACHE_KEY);
  if (existing) return existing;

  const doFetch = async (): Promise<ProviderOutcome<bigint>> => {
    const fetchFn = deps.fetch ?? fetch;
    const timeoutMs =
      typeof deps.timeoutMs === 'number' && Number.isFinite(deps.timeoutMs)
        ? Math.max(50, Math.min(5_000, Math.floor(deps.timeoutMs)))
        : Math.min(DEFAULT_SCANNER_PROVIDER_TIMEOUT_MS, 2_500);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        cache: 'no-store',
        signal: ctrl.signal,
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getEpochInfo',
          params: [{ commitment: 'confirmed' }],
        }),
      });

      if (res.status === 429) {
        return { status: 'rate_limited', retryAfter: 30 };
      }
      if (res.status === 408 || res.status === 504) {
        return { status: 'timeout' };
      }
      if (!res.ok) {
        return { status: 'http_error', statusCode: res.status };
      }

      const text = await res.text();
      if (Buffer.byteLength(text, 'utf8') > MAX_RPC_EPOCH_BYTES) {
        return {
          status: 'oversized',
          provider: 'solana_rpc',
          maxBytes: MAX_RPC_EPOCH_BYTES,
        };
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(text);
      } catch {
        return { status: 'malformed' };
      }

      if (
        parsedJson &&
        typeof parsedJson === 'object' &&
        'error' in parsedJson &&
        (parsedJson as { error?: unknown }).error
      ) {
        return { status: 'unavailable', reason: 'Solana RPC returned an error for getEpochInfo' };
      }

      const validated = solanaEpochInfoRpcResponseSchema.safeParse(parsedJson);
      if (!validated.success) {
        return { status: 'malformed' };
      }

      const epochBig = BigInt(validated.data.result.epoch);
      if (epochBig <= BigInt(0)) {
        return { status: 'malformed' };
      }

      const resolvedNowMs = nowFn();
      const expiresAtMs = resolvedNowMs + SOLANA_EPOCH_CACHE_TTL_SEC * 1000;
      writeL1Epoch(l1Cache, SOLANA_EPOCH_CACHE_KEY, epochBig, expiresAtMs);
      await writeSharedEpoch(kvStore, epochBig, expiresAtMs);

      return {
        status: 'ok',
        data: epochBig,
        fetchedAt: new Date(resolvedNowMs).toISOString(),
      };
    } catch (err) {
      if (
        ctrl.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
      ) {
        return { status: 'timeout' };
      }
      return { status: 'unavailable', reason: 'Solana RPC epoch lookup failed' };
    } finally {
      clearTimeout(timer);
    }
  };

  const p = doFetch().finally(() => {
    if (scopedInflight.get(SOLANA_EPOCH_CACHE_KEY) === p) {
      scopedInflight.delete(SOLANA_EPOCH_CACHE_KEY);
    }
  });
  scopedInflight.set(SOLANA_EPOCH_CACHE_KEY, p);
  return p;
}
