import crypto from 'crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PublicKey } from '@solana/web3.js';
import { ADMIN_WALLET } from '@/lib/config';
import { resolveDataPath } from './data-dir';
import { isKvConfigured, kvGet, kvLock } from './kv';
import { resolveTier } from './db';

const ED25519_SPKI_DER_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
export const MAX_TIMESTAMP_DRIFT_MS = 5 * 60 * 1000; // 5 minutes past validity
export const MAX_FUTURE_TIMESTAMP_SKEW_MS = 60 * 1000; // 60 seconds max future clock skew
export const REPLAY_LOCK_TTL_SEC =
  Math.ceil((MAX_TIMESTAMP_DRIFT_MS + MAX_FUTURE_TIMESTAMP_SKEW_MS) / 1000) + 60; // 420s >= 360s full validity window

export const SESSION_COOKIE_NAME = 'trench_session';
export const SESSION_MAX_AGE_SEC = 24 * 3600; // 24 hours
const DEV_ONLY_SESSION_SECRET = 'dev-only-session-secret-do-not-use-in-production';

/**
 * Explicit legacy migration ceiling for 2-part tokens without `jti` (`wallet|exp`).
 * After this UTC timestamp, legacy tokens are unconditionally rejected; before it,
 * any legacy token whose `exp` exceeds this ceiling is also rejected and logout
 * records a digest revocation entry until `exp`.
 */
export const DEFAULT_LEGACY_SESSION_SUNSET_EPOCH_SEC = Math.floor(
  Date.parse('2026-12-28T00:00:00.000Z') / 1000
);
const MAX_LEGACY_SUNSET_HORIZON_SEC = 48 * 3600;
const LEGACY_JTI_RE = /^[a-f0-9]{16,64}$/i;

function getLegacySessionSunsetEpochSec(nowSec: number): number {
  const raw = process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC?.trim();
  if (raw !== undefined && raw !== '') {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.min(Math.floor(parsed), nowSec + MAX_LEGACY_SUNSET_HORIZON_SEC);
    }
  }
  return DEFAULT_LEGACY_SESSION_SUNSET_EPOCH_SEC;
}

/**
 * Session HMAC secret. Production REQUIRES a dedicated SESSION_SECRET (>= 32 chars); there is no
 * fallback to any other secret. Resolved lazily so `next build` does not need it.
 */
function getSessionSecret(): string | null {
  const s = process.env.SESSION_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') {
    console.error('[TrenchLabs Auth] SESSION_SECRET is missing or shorter than 32 chars; sessions are disabled.');
    return null;
  }
  return DEV_ONLY_SESSION_SECRET;
}

export interface AdminAuthResult {
  authorized: boolean;
  error?: string;
}

export interface WalletAuthResult {
  ok: boolean;
  wallet?: string;
  error?: string;
}

export interface AuthSession {
  wallet: string;
  tier: 'free' | 'member' | 'pro' | 'unknown';
  cryptoVerified?: boolean;
  expiresAt?: string | null;
  jti?: string | null;
}

export interface ParsedSessionToken {
  wallet: string;
  expiresAt: string;
  expSec: number;
  jti: string | null;
  isLegacy: boolean;
  revocationId: string;
}

const seenReplayLocks = new Map<string, number>();
const revokedSessionMap = new Map<string, number>();

export function resetAuthStateForTests(): void {
  seenReplayLocks.clear();
  revokedSessionMap.clear();
}

/**
 * Validates that a signed request timestamp is neither expired past the 5-minute window
 * nor skewed more than 60 seconds into the future.
 */
export function isTimestampWithinWindow(ts: number, now = Date.now()): boolean {
  if (!Number.isFinite(ts)) return false;
  if (now - ts > MAX_TIMESTAMP_DRIFT_MS) return false;
  if (ts - now > MAX_FUTURE_TIMESTAMP_SKEW_MS) return false;
  return true;
}

export function canPersistSecurityState(): boolean {
  if (isKvConfigured()) return true;
  if (process.env.NODE_ENV !== 'production') return true;
  return process.env.ALLOW_FILE_PERSISTENCE === 'true';
}

function sweepExpiredLocksInDir(dirPath: string, nowMs: number): void {
  try {
    const entries = fs.readdirSync(dirPath);
    if (entries.length <= 200) return;
    for (const name of entries.slice(0, 100)) {
      if (!name.endsWith('.lock') && !name.endsWith('.revoked')) continue;
      const p = path.join(dirPath, name);
      try {
        const exp = Number(fs.readFileSync(p, 'utf8').trim());
        if (!Number.isFinite(exp) || exp <= nowMs) {
          fs.unlinkSync(p);
        }
      } catch {
        // ignore single-file sweep failure
      }
    }
  } catch {
    // ignore cleanup error
  }
}

function consumeFileExpiryLock(dirName: string, id: string, ttlMs: number): boolean {
  const dir = resolveDataPath(dirName);
  fs.mkdirSync(dir, { recursive: true });
  const now = Date.now();
  const filePath = path.join(dir, `${id}.lock`);
  const expiresAt = now + ttlMs;

  try {
    fs.writeFileSync(filePath, String(expiresAt), { flag: 'wx', encoding: 'utf8' });
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'EEXIST') {
      throw err;
    }
    try {
      const existingExp = Number(fs.readFileSync(filePath, 'utf8').trim());
      if (Number.isFinite(existingExp) && existingExp > now) {
        return false;
      }
      fs.unlinkSync(filePath);
      fs.writeFileSync(filePath, String(expiresAt), { flag: 'wx', encoding: 'utf8' });
    } catch {
      return false;
    }
  }

  sweepExpiredLocksInDir(dir, now);
  return true;
}

/**
 * Atomically consumes a single-use signature replay lock across Redis, local production
 * file persistence (`ALLOW_FILE_PERSISTENCE=true`), or dev in-memory tracking.
 * Fails closed when production replay protection is unavailable.
 */
export async function consumeReplayLock(
  namespace: string,
  signatureHex: string,
  ttlSec = REPLAY_LOCK_TTL_SEC
): Promise<{ ok: true } | { ok: false; reason: 'replayed' | 'unavailable' }> {
  const safeTtlSec = Math.max(1, Math.ceil(ttlSec));
  const replayId = crypto.createHash('sha256').update(`${namespace}:${signatureHex}`).digest('hex');

  if (isKvConfigured()) {
    try {
      const acquired = await kvLock(`${namespace}:${replayId}`, '1', safeTtlSec);
      return acquired ? { ok: true } : { ok: false, reason: 'replayed' };
    } catch {
      return { ok: false, reason: 'unavailable' };
    }
  }

  if (process.env.NODE_ENV === 'production') {
    if (process.env.ALLOW_FILE_PERSISTENCE === 'true') {
      try {
        const acquired = consumeFileExpiryLock(namespace, replayId, safeTtlSec * 1000);
        return acquired ? { ok: true } : { ok: false, reason: 'replayed' };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    }
    return { ok: false, reason: 'unavailable' };
  }

  const now = Date.now();
  const memKey = `${namespace}:${replayId}`;
  const existingExp = seenReplayLocks.get(memKey);
  if (typeof existingExp === 'number' && existingExp > now) {
    return { ok: false, reason: 'replayed' };
  }
  seenReplayLocks.set(memKey, now + safeTtlSec * 1000);
  for (const [k, exp] of seenReplayLocks) {
    if (exp <= now) seenReplayLocks.delete(k);
  }
  return { ok: true };
}

export function signSession(wallet: string, maxAgeSec = SESSION_MAX_AGE_SEC): string {
  const secret = getSessionSecret();
  if (!secret) throw new Error('SESSION_SECRET is not configured');
  const exp = Math.floor(Date.now() / 1000) + maxAgeSec;
  const jti = crypto.randomBytes(16).toString('hex');
  const payload = `${wallet}|${exp}|${jti}`;
  const hmac = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  return `${payload}.${hmac}`;
}

export function verifySessionTokenWithExpiry(
  token: string,
  nowMs = Date.now()
): ParsedSessionToken | null {
  if (!token) return null;
  const lastDot = token.lastIndexOf('.');
  if (lastDot === -1) return null;
  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);

  const secret = getSessionSecret();
  if (!secret) return null; // fail closed

  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  const parts = payload.split('|');
  const nowSec = Math.floor(nowMs / 1000);

  if (parts.length === 3) {
    const [wallet, expStr, jti] = parts;
    const exp = Number(expStr);
    if (
      !wallet ||
      !Number.isFinite(exp) ||
      exp < nowSec ||
      !jti ||
      !LEGACY_JTI_RE.test(jti)
    ) {
      return null;
    }
    const revocationId = crypto.createHash('sha256').update(`jti:${jti}`).digest('hex');
    return {
      wallet,
      expiresAt: new Date(exp * 1000).toISOString(),
      expSec: exp,
      jti,
      isLegacy: false,
      revocationId,
    };
  }

  if (parts.length === 2) {
    const [wallet, expStr] = parts;
    const exp = Number(expStr);
    const sunsetSec = getLegacySessionSunsetEpochSec(nowSec);
    if (
      !wallet ||
      !Number.isFinite(exp) ||
      exp < nowSec ||
      nowSec >= sunsetSec ||
      exp > sunsetSec
    ) {
      return null;
    }
    const revocationId = crypto.createHash('sha256').update(`legacy:${token}`).digest('hex');
    return {
      wallet,
      expiresAt: new Date(exp * 1000).toISOString(),
      expSec: exp,
      jti: null,
      isLegacy: true,
      revocationId,
    };
  }

  return null;
}

export function verifySessionToken(token: string): { wallet: string } | null {
  const parsed = verifySessionTokenWithExpiry(token);
  return parsed ? { wallet: parsed.wallet } : null;
}

/**
 * Returns true strictly when `token` is a cryptographically signed legacy 2-part token
 * (`wallet|exp`) that has been rejected by the legacy migration sunset or expiry.
 * Never triggers for valid tokens or arbitrary garbage.
 */
export function isRejectedLegacySessionToken(token: string, nowMs = Date.now()): boolean {
  if (!token) return false;
  const lastDot = token.lastIndexOf('.');
  if (lastDot === -1) return false;
  const payload = token.slice(0, lastDot);
  const sig = token.slice(lastDot + 1);

  const secret = getSessionSecret();
  if (!secret) return false;

  const expected = crypto.createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  const parts = payload.split('|');
  if (parts.length !== 2) return false;

  return verifySessionTokenWithExpiry(token, nowMs) === null;
}

function recordFileRevocation(revocationId: string, expMs: number): void {
  const dir = resolveDataPath('session-revocations');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${revocationId}.revoked`);
  fs.writeFileSync(filePath, String(expMs), { encoding: 'utf8' });
  sweepExpiredLocksInDir(dir, Date.now());
}

function checkFileRevocation(revocationId: string): boolean {
  const dir = resolveDataPath('session-revocations');
  const filePath = path.join(dir, `${revocationId}.revoked`);
  if (!fs.existsSync(filePath)) return false;
  const raw = fs.readFileSync(filePath, 'utf8').trim();
  const expMs = Number(raw);
  if (!Number.isFinite(expMs) || expMs <= Date.now()) {
    try {
      fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    return false;
  }
  return true;
}

/**
 * Revokes a valid signed session token server-side until its natural expiry.
 * Fails closed when production revocation storage is unavailable.
 */
export async function revokeSessionToken(
  token: string
): Promise<{ ok: boolean; error?: string }> {
  const parsed = verifySessionTokenWithExpiry(token);
  if (!parsed) {
    return { ok: true };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const ttlSec = Math.max(1, parsed.expSec - nowSec);
  const expMs = parsed.expSec * 1000;

  if (isKvConfigured()) {
    try {
      await kvLock(`session-revoked:${parsed.revocationId}`, '1', ttlSec);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Session revocation store unavailable.' };
    }
  }

  if (process.env.NODE_ENV === 'production') {
    if (process.env.ALLOW_FILE_PERSISTENCE === 'true') {
      try {
        recordFileRevocation(parsed.revocationId, expMs);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Session revocation store unavailable.' };
      }
    }
    return { ok: false, error: 'Session revocation store unavailable.' };
  }

  const nowMs = Date.now();
  revokedSessionMap.set(parsed.revocationId, expMs);
  for (const [k, v] of revokedSessionMap) {
    if (v <= nowMs) revokedSessionMap.delete(k);
  }
  return { ok: true };
}

/**
 * Checks whether a parsed session token has been revoked server-side.
 * Returns `true` (fail closed) if production revocation storage is unreachable.
 */
export async function isSessionRevoked(parsed: ParsedSessionToken): Promise<boolean> {
  if (isKvConfigured()) {
    try {
      const val = await kvGet(`session-revoked:${parsed.revocationId}`);
      return val !== null;
    } catch {
      return true; // fail closed on KV outage
    }
  }

  if (process.env.NODE_ENV === 'production') {
    if (process.env.ALLOW_FILE_PERSISTENCE === 'true') {
      try {
        return checkFileRevocation(parsed.revocationId);
      } catch {
        return true; // fail closed on file store error
      }
    }
    return true; // fail closed without revocation store in production
  }

  const nowMs = Date.now();
  const expMs = revokedSessionMap.get(parsed.revocationId);
  if (typeof expMs === 'number') {
    if (expMs > nowMs) return true;
    revokedSessionMap.delete(parsed.revocationId);
  }
  return false;
}

export async function verifySessionTokenWithExpiryAsync(
  token: string
): Promise<ParsedSessionToken | null> {
  const parsed = verifySessionTokenWithExpiry(token);
  if (!parsed) return null;
  if (await isSessionRevoked(parsed)) return null;
  return parsed;
}

export async function verifySessionTokenAsync(token: string): Promise<{ wallet: string } | null> {
  const parsed = await verifySessionTokenWithExpiryAsync(token);
  return parsed ? { wallet: parsed.wallet } : null;
}

export function parseCookieHeader(cookieHeader?: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    const k = trimmed.slice(0, idx);
    const v = trimmed.slice(idx + 1);
    if (!v) continue;
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Validates authenticated request session from cookie (all methods, including revocation check)
 * or cryptographic headers strictly for read-only (`GET` / `HEAD`) requests.
 */
export async function getAuthSession(req: Request): Promise<AuthSession | null> {
  // 1. Try session cookie first (validates signature, expiry, AND server-side revocation)
  const cookieHeader = req.headers.get('cookie');
  const cookies = parseCookieHeader(cookieHeader);
  const token = cookies[SESSION_COOKIE_NAME];
  if (token) {
    const verified = await verifySessionTokenWithExpiryAsync(token);
    if (verified?.wallet) {
      const tier = await resolveTier(verified.wallet);
      return {
        wallet: verified.wallet,
        tier,
        cryptoVerified: true,
        expiresAt: verified.expiresAt,
        jti: verified.jti,
      };
    }
  }

  // 2. Fallback to signed headers ONLY on read-only (GET / HEAD) requests.
  // State-mutating routes must authenticate via non-revoked session cookie or single-use challenge.
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return null;
  }

  const walletAuth = verifyWalletAuth(req);
  if (walletAuth.ok && walletAuth.wallet) {
    const tier = await resolveTier(walletAuth.wallet);
    return {
      wallet: walletAuth.wallet,
      tier,
      cryptoVerified: true,
      expiresAt: null,
      jti: null,
    };
  }

  return null;
}

/**
 * Cryptographically verifies an ed25519 signature from a Solana wallet.
 */
export function verifySolanaSignature(
  publicKeyBase58: string,
  signatureHex: string,
  message: string
): boolean {
  try {
    const pubKeyBytes = new PublicKey(publicKeyBase58).toBuffer();
    const spki = Buffer.concat([ED25519_SPKI_DER_PREFIX, pubKeyBytes]);
    const pubKey = crypto.createPublicKey({ key: spki, format: 'der', type: 'spki' });
    const sigBytes = Buffer.from(signatureHex, 'hex');
    const msgBytes = Buffer.from(message, 'utf-8');
    return crypto.verify(null, msgBytes, pubKey, sigBytes);
  } catch {
    return false;
  }
}

/**
 * Proves the caller controls `x-wallet` by verifying an ed25519 signature over a short-lived message.
 * Restricted strictly to read-only (`GET` / `HEAD`) requests; rejects mutating methods so reusable
 * signed headers cannot authorize state changes. Enforces max +60s future skew and -5m expiry.
 */
export function verifyWalletAuth(req: Request): WalletAuthResult {
  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return {
      ok: false,
      error: 'Signed wallet headers are permitted only for read-only GET/HEAD requests.',
    };
  }

  const headers = req.headers;
  const wallet = headers.get('x-wallet')?.trim();
  const sig = headers.get('x-signature')?.trim();
  const ts = Number(headers.get('x-timestamp'));

  if (!wallet || !sig || !Number.isFinite(ts)) {
    return { ok: false, error: 'Missing x-wallet / x-timestamp / x-signature headers.' };
  }

  if (!isTimestampWithinWindow(ts)) {
    return { ok: false, error: 'Signature expired or timestamp drift exceeded.' };
  }

  const url = new URL(req.url);
  // Bound to method + path(+query); retain pathname-only fallback strictly for GET reads with search params.
  const boundPath = url.pathname + url.search;
  const msg = ['TrenchLabs Access', method, boundPath, ts].join('|');
  if (
    !verifySolanaSignature(wallet, sig, msg) &&
    !(method === 'GET' && url.search && verifySolanaSignature(wallet, sig, ['TrenchLabs Access', method, url.pathname, ts].join('|')))
  ) {
    return { ok: false, error: 'Invalid wallet cryptographic signature.' };
  }

  return { ok: true, wallet };
}

/**
 * Validates admin request authorization for mutations (POST, PATCH, DELETE).
 * Cryptographically verifies that the request was signed by the ADMIN_WALLET,
 * binds the signature to method + path + body hash, and enforces atomic replay prevention.
 */
export async function verifyAdminAuth(req: Request, rawBody: string): Promise<AdminAuthResult> {
  const h = req.headers;
  const wallet = h.get('x-admin-wallet')?.trim();
  const ts = Number(h.get('x-admin-timestamp'));
  const sig = h.get('x-admin-signature')?.trim();

  if (wallet !== ADMIN_WALLET) {
    return { authorized: false, error: 'Not the authorized admin wallet.' };
  }

  if (!sig || !Number.isFinite(ts)) {
    return { authorized: false, error: 'Missing cryptographic signature or timestamp header.' };
  }

  if (!isTimestampWithinWindow(ts)) {
    return { authorized: false, error: 'Admin signature expired or timestamp drift exceeded.' };
  }

  const url = new URL(req.url);
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const msg = ['TrenchLabs Admin', req.method, url.pathname + url.search, ts, bodyHash].join('|');

  if (!verifySolanaSignature(wallet, sig, msg)) {
    return { authorized: false, error: 'Invalid admin cryptographic signature.' };
  }

  const lockRes = await consumeReplayLock('admin-replay', sig, REPLAY_LOCK_TTL_SEC);
  if (!lockRes.ok) {
    return {
      authorized: false,
      error:
        lockRes.reason === 'unavailable'
          ? 'Shared replay protection is unavailable.'
          : 'Signature replay detected.',
    };
  }

  return { authorized: true };
}
