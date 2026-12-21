import { z, type ZodType } from 'zod';
import { isKvConfigured, kvGet, kvSetEx } from '@/server/kv';
import type { ProviderOutcome } from '@/lib/scanner/types';
import { emitScannerTelemetry, type ScannerTelemetrySink } from '../telemetry';

export const DEFAULT_SCANNER_PROVIDER_TIMEOUT_MS = 5000;
export const MAX_UPSTREAM_BODY_BYTES = 512 * 1024; // 512 KB hard cap
export const DEFAULT_COOLDOWN_FALLBACK_SEC = 60;
export const MAX_PROVIDER_COOLDOWN_SEC = 300;
export const SCANNER_COOLDOWN_KEY_PREFIX = 'scan:v1:cooldown:';

export type ScannerProviderKey =
  | 'dexscreener'
  | 'dexscreener_orders'
  | 'rugcheck'
  | 'goplus'
  | 'goplus_solana';

const ALLOWED_SCANNER_PROVIDERS = new Set<ScannerProviderKey>([
  'dexscreener',
  'dexscreener_orders',
  'rugcheck',
  'goplus',
  'goplus_solana',
]);

const cooldownRecordSchema = z.object({
  v: z.literal(1),
  provider: z.enum(['dexscreener', 'dexscreener_orders', 'rugcheck', 'goplus', 'goplus_solana']),
  untilMs: z.number().finite().positive(),
});

export interface ScannerKvStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
}

const defaultKvAdapter: ScannerKvStore = {
  get: (key) => kvGet(key),
  set: (key, value, ttlSec) => kvSetEx(key, value, Math.max(1, Math.ceil(ttlSec))),
};

export interface ProviderHttpDeps {
  fetch?: typeof fetch;
  now?: () => number;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  cooldowns?: Map<ScannerProviderKey, number>;
  cooldownStore?: ScannerKvStore;
  signal?: AbortSignal;
  telemetry?: ScannerTelemetrySink;
}

export interface LinkedAbortHandle {
  signal: AbortSignal;
  isTimedOut: () => boolean;
  isExternallyAborted: () => boolean;
  cleanup: () => void;
}

export function createLinkedAbortController(
  timeoutMs: number,
  externalSignal?: AbortSignal
): LinkedAbortHandle {
  const ctrl = new AbortController();
  let timedOut = false;
  let externallyAborted = Boolean(externalSignal?.aborted);

  const onExternalAbort = () => {
    externallyAborted = true;
    ctrl.abort();
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      ctrl.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, timeoutMs);

  return {
    signal: ctrl.signal,
    isTimedOut: () => timedOut,
    isExternallyAborted: () => externallyAborted,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

const globalCooldowns = new Map<ScannerProviderKey, number>();

export function providerCooldownKey(provider: ScannerProviderKey): string {
  return `${SCANNER_COOLDOWN_KEY_PREFIX}${provider}`;
}

export function parseRetryAfterSeconds(raw: string | null | undefined, nowMs: number): number {
  if (!raw) return DEFAULT_COOLDOWN_FALLBACK_SEC;
  const trimmed = raw.trim();
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum) && asNum > 0) {
    return Math.min(MAX_PROVIDER_COOLDOWN_SEC, Math.max(1, Math.ceil(asNum)));
  }
  const asDate = Date.parse(trimmed);
  if (Number.isFinite(asDate)) {
    const diffSec = Math.ceil((asDate - nowMs) / 1000);
    if (diffSec > 0) return Math.min(MAX_PROVIDER_COOLDOWN_SEC, diffSec);
  }
  return DEFAULT_COOLDOWN_FALLBACK_SEC;
}

function resolveCooldownStore(deps: ProviderHttpDeps): ScannerKvStore | null {
  if (deps.cooldownStore) return deps.cooldownStore;
  // Preserve isolated unit tests that pass their own `cooldowns` Map without a shared store.
  if (deps.cooldowns) return null;
  const env = deps.env ?? process.env;
  return isKvConfigured(env) ? defaultKvAdapter : null;
}

async function readActiveCooldownSec(
  provider: ScannerProviderKey,
  nowMs: number,
  cooldownMap: Map<ScannerProviderKey, number>,
  kvStore: ScannerKvStore | null
): Promise<number | null> {
  const maxUntilMs = nowMs + MAX_PROVIDER_COOLDOWN_SEC * 1000;
  const l1Until = cooldownMap.get(provider);
  if (typeof l1Until === 'number' && Number.isFinite(l1Until)) {
    if (l1Until > nowMs) {
      const clampedUntil = Math.min(l1Until, maxUntilMs);
      return Math.min(MAX_PROVIDER_COOLDOWN_SEC, Math.max(1, Math.ceil((clampedUntil - nowMs) / 1000)));
    }
    cooldownMap.delete(provider);
  }

  if (!kvStore) return null;

  try {
    const raw = await kvStore.get(providerCooldownKey(provider));
    if (!raw) return null;
    const parsed = cooldownRecordSchema.safeParse(JSON.parse(raw));
    if (!parsed.success || parsed.data.provider !== provider) return null;
    if (parsed.data.untilMs <= nowMs) return null;
    const clampedUntil = Math.min(parsed.data.untilMs, maxUntilMs);
    cooldownMap.set(provider, clampedUntil);
    return Math.min(MAX_PROVIDER_COOLDOWN_SEC, Math.max(1, Math.ceil((clampedUntil - nowMs) / 1000)));
  } catch {
    // KV errors or malformed entries must never block or crash scanning.
    return null;
  }
}

async function writeCooldown(
  provider: ScannerProviderKey,
  retryAfterSec: number,
  nowMs: number,
  cooldownMap: Map<ScannerProviderKey, number>,
  kvStore: ScannerKvStore | null,
  deps?: ProviderHttpDeps
): Promise<void> {
  const safeSec = Math.min(MAX_PROVIDER_COOLDOWN_SEC, Math.max(1, Math.ceil(retryAfterSec)));
  const untilMs = nowMs + safeSec * 1000;
  cooldownMap.set(provider, untilMs);

  emitScannerTelemetry(
    {
      type: 'scanner.cooldown',
      provider,
      action: 'entered',
      retryAfter: safeSec,
    },
    { sink: deps?.telemetry, env: deps?.env }
  );

  if (!kvStore) return;
  try {
    await kvStore.set(
      providerCooldownKey(provider),
      JSON.stringify({ v: 1, provider, untilMs }),
      safeSec
    );
  } catch {
    // Non-fatal; L1 cooldown remains active for this instance.
  }
}

type BoundedReadResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'oversized' | 'timeout' | 'read_error' };

function readChunkWithSignal<T>(
  reader: ReadableStreamDefaultReader<T>,
  signal?: AbortSignal
): Promise<ReadableStreamReadResult<T>> {
  if (!signal) return reader.read();
  if (signal.aborted) {
    const err = new Error('aborted');
    err.name = 'AbortError';
    return Promise.reject(err);
  }
  return new Promise<ReadableStreamReadResult<T>>((resolve, reject) => {
    const onAbort = () => {
      const err = new Error('aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    reader.read().then(
      (res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

async function readBoundedText(
  res: Response,
  maxBytes: number,
  signal?: AbortSignal
): Promise<BoundedReadResult> {
  if (signal?.aborted) {
    if (res.body && typeof res.body.cancel === 'function') {
      await res.body.cancel().catch(() => {});
    }
    return { ok: false, reason: 'timeout' };
  }

  const clHeader = res.headers?.get?.('content-length');
  if (clHeader) {
    const declared = Number(clHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      if (res.body && typeof res.body.cancel === 'function') {
        await res.body.cancel().catch(() => {});
      }
      return { ok: false, reason: 'oversized' };
    }
  }

  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await readChunkWithSignal(reader, signal);
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            chunks.length = 0;
            await reader.cancel().catch(() => {});
            return { ok: false, reason: 'oversized' };
          }
          chunks.push(value);
        }
      }
      const combined = new Uint8Array(totalBytes);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { ok: true, text: new TextDecoder().decode(combined) };
    } catch (err) {
      chunks.length = 0;
      await reader.cancel().catch(() => {});
      if (signal?.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
        return { ok: false, reason: 'timeout' };
      }
      return { ok: false, reason: 'read_error' };
    }
  }

  try {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      return { ok: false, reason: 'oversized' };
    }
    return { ok: true, text };
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
      return { ok: false, reason: 'timeout' };
    }
    return { ok: false, reason: 'read_error' };
  }
}

export function resetProviderCooldownsForTests(): void {
  globalCooldowns.clear();
}

export async function checkProviderCooldown(
  provider: ScannerProviderKey,
  deps: ProviderHttpDeps = {}
): Promise<number | null> {
  if (!ALLOWED_SCANNER_PROVIDERS.has(provider)) return null;
  const nowFn = deps.now ?? Date.now;
  const cooldownMap = deps.cooldowns ?? globalCooldowns;
  const kvStore = resolveCooldownStore(deps);
  return readActiveCooldownSec(provider, nowFn(), cooldownMap, kvStore);
}

export async function recordProviderRateLimit(
  provider: ScannerProviderKey,
  retryAfterHeader: string | null | undefined,
  deps: ProviderHttpDeps = {}
): Promise<number> {
  const nowFn = deps.now ?? Date.now;
  const nowMs = nowFn();
  const retryAfter = parseRetryAfterSeconds(retryAfterHeader, nowMs);
  if (!ALLOWED_SCANNER_PROVIDERS.has(provider)) return retryAfter;
  const cooldownMap = deps.cooldowns ?? globalCooldowns;
  const kvStore = resolveCooldownStore(deps);
  await writeCooldown(provider, retryAfter, nowMs, cooldownMap, kvStore, deps);
  return retryAfter;
}

/**
 * Safe, bounded HTTP JSON client for scanner providers.
 * Enforces allowlisted provider keys, shared KV + L1 429 cooldowns, AbortController timeouts,
 * 512 KB response caps (distinct `oversized` outcome), and strict Zod validation without
 * leaking secrets or URLs.
 */
export async function fetchValidatedProviderJson<T>(
  provider: ScannerProviderKey,
  url: string,
  schema: ZodType<T>,
  options: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    deps?: ProviderHttpDeps;
  } = {}
): Promise<ProviderOutcome<T>> {
  if (!ALLOWED_SCANNER_PROVIDERS.has(provider)) {
    return { status: 'unavailable', reason: 'Unrecognized provider identifier' };
  }

  const deps = options.deps ?? {};
  if (deps.signal?.aborted) {
    return { status: 'unavailable', reason: 'Request cancelled' };
  }

  const fetchFn = deps.fetch ?? fetch;
  const nowFn = deps.now ?? Date.now;
  const cooldownMap = deps.cooldowns ?? globalCooldowns;
  const kvStore = resolveCooldownStore(deps);
  const nowMs = nowFn();

  const activeCooldownSec = await readActiveCooldownSec(provider, nowMs, cooldownMap, kvStore);
  if (activeCooldownSec !== null) {
    return {
      status: 'rate_limited',
      retryAfter: activeCooldownSec,
    };
  }

  const timeoutMs =
    typeof options.timeoutMs === 'number' && Number.isFinite(options.timeoutMs)
      ? Math.max(50, Math.min(10_000, Math.floor(options.timeoutMs)))
      : deps.timeoutMs ?? DEFAULT_SCANNER_PROVIDER_TIMEOUT_MS;

  const linked = createLinkedAbortController(timeoutMs, deps.signal);

  try {
    const res = await fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.headers ?? {}),
      },
      cache: 'no-store',
      signal: linked.signal,
    });

    if (res.status === 429) {
      const retryAfter = parseRetryAfterSeconds(res.headers?.get?.('retry-after'), nowFn());
      await writeCooldown(provider, retryAfter, nowFn(), cooldownMap, kvStore, deps);
      return { status: 'rate_limited', retryAfter };
    }

    if (res.status === 404) {
      return { status: 'no_match' };
    }

    if (res.status === 408 || res.status === 504) {
      return { status: 'timeout' };
    }

    // Auth failures (401/403) and other HTTP errors never write cooldown state.
    if (!res.ok) {
      return { status: 'http_error', statusCode: res.status };
    }

    const body = await readBoundedText(res, MAX_UPSTREAM_BODY_BYTES, linked.signal);
    if (!body.ok) {
      if (body.reason === 'oversized') {
        return {
          status: 'oversized',
          provider,
          maxBytes: MAX_UPSTREAM_BODY_BYTES,
        };
      }
      if (body.reason === 'timeout') {
        return linked.isExternallyAborted() && !linked.isTimedOut()
          ? { status: 'unavailable', reason: 'Request cancelled' }
          : { status: 'timeout' };
      }
      return { status: 'unavailable', reason: 'Upstream response stream failed' };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(body.text);
    } catch {
      return { status: 'malformed' };
    }

    const validated = schema.safeParse(parsedJson);
    if (!validated.success) {
      return { status: 'malformed' };
    }

    cooldownMap.delete(provider);
    return {
      status: 'ok',
      data: validated.data,
      fetchedAt: new Date(nowFn()).toISOString(),
    };
  } catch (err) {
    if (linked.isExternallyAborted() && !linked.isTimedOut()) {
      return { status: 'unavailable', reason: 'Request cancelled' };
    }
    if (
      linked.isTimedOut() ||
      (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
    ) {
      return { status: 'timeout' };
    }
    return { status: 'unavailable', reason: 'Upstream network request failed' };
  } finally {
    linked.cleanup();
  }
}
