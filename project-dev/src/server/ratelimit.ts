import { KV_CONFIGURED, isKvConfigured, kvIncrWindow } from './kv';

const mem = new Map<string, { n: number; reset: number }>();

export interface RateResult {
  ok: boolean;
  retryAfter: number;
  unavailable?: boolean;
}

export interface RateLimitOptions {
  requireDistributedInProduction?: boolean;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
}

/**
 * Fixed-window rate limiter. Uses Upstash when configured (shared across instances),
 * otherwise an in-process map (per instance — fine for a single server / dev).
 * Callers enforcing public abuse protection can pass `requireDistributedInProduction: true`
 * to fail closed with `unavailable: true` instead of silently degrading to per-instance memory.
 */
export async function rateLimit(
  key: string,
  limit: number,
  windowSec: number,
  options?: RateLimitOptions
): Promise<RateResult> {
  const env = options?.env ?? process.env;
  const now = options?.now ? options.now() : Date.now();
  const bucket = Math.floor(now / (windowSec * 1000));
  const kvReady = options?.env ? isKvConfigured(env) : KV_CONFIGURED || isKvConfigured(env);
  const retryAfter = Math.max(1, Math.ceil(((bucket + 1) * windowSec * 1000 - now) / 1000));

  if (options?.requireDistributedInProduction && env.NODE_ENV === 'production' && !kvReady) {
    return { ok: false, retryAfter: 30, unavailable: true };
  }

  if (env.NODE_ENV === 'production' && !kvReady) {
    console.warn('[TrenchLabs Ratelimit] Warning: UPSTASH_REDIS_REST_URL not configured. Rate limiting is running in per-instance memory fallback mode.');
  }

  if (kvReady) {
    try {
      const n = await kvIncrWindow(`rl:${key}:${bucket}`, windowSec);
      return { ok: n <= limit, retryAfter };
    } catch {
      if (options?.requireDistributedInProduction && env.NODE_ENV === 'production') {
        return { ok: false, retryAfter: 30, unavailable: true };
      }
      // fall through to in-memory limiter if the KV is unreachable in dev/test or non-strict callers
    }
  }

  if (mem.size > 10_000) {
    for (const [k, v] of mem) if (v.reset <= now) mem.delete(k);
    while (mem.size > 10_000) {
      const oldest = mem.keys().next().value;
      if (oldest === undefined) break;
      mem.delete(oldest);
    }
  }
  const cur = mem.get(key);
  if (!cur || cur.reset <= now) {
    mem.set(key, { n: 1, reset: now + windowSec * 1000 });
    return { ok: true, retryAfter };
  }
  cur.n += 1;
  return { ok: cur.n <= limit, retryAfter: Math.max(1, Math.ceil((cur.reset - now) / 1000)) };
}

/** Client IP. Only trustworthy behind a proxy that overwrites x-forwarded-for (Vercel, Cloudflare, nginx). */
export function clientIp(req: Request): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

function normalizeIpToken(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let cleaned = raw.trim().toLowerCase();
  if (!cleaned) return null;
  // Strip optional IPv6 brackets `[2001:db8::1]`
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    cleaned = cleaned.slice(1, -1);
  }
  if (!cleaned || cleaned.length > 128 || /[^a-f0-9.:_-]/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

/**
 * Trusted proxy IP resolution: prefers platform-injected headers (x-vercel-forwarded-for,
 * cf-connecting-ip) over arbitrary client-supplied x-forwarded-for headers.
 */
export function trustedClientIp(req: Request, env: NodeJS.ProcessEnv = process.env): string {
  const vercelIp = normalizeIpToken(req.headers.get('x-vercel-forwarded-for')?.split(',')[0]);
  if (vercelIp) return vercelIp;
  const cfIp = normalizeIpToken(req.headers.get('cf-connecting-ip'));
  if (cfIp) return cfIp;
  const realIp = normalizeIpToken(req.headers.get('x-real-ip'));
  if (realIp) return realIp;
  if (env.NODE_ENV !== 'production' || env.TRUST_X_FORWARDED_FOR === 'true') {
    const xff = normalizeIpToken(req.headers.get('x-forwarded-for')?.split(',')[0]);
    if (xff) return xff;
  }
  return 'unknown';
}
