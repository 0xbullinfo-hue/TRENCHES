import { DEFAULT_GENESIS_MINT, GENESIS_MINT, MINT_CONFIGURED, SOLANA_RPC, isBase58Address } from '@/lib/config';

const DEFAULT_FALLBACK_RPC = 'https://api.mainnet-beta.solana.com';
const SPL_TOKEN_PROGRAM_ID = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SPL_TOKEN_2022_PROGRAM_ID = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const PER_ENDPOINT_TIMEOUT_MS = 3_500;
const RATE_LIMIT_COOLDOWN_MS = 15_000;
const MAX_RPC_RESPONSE_BYTES = 512 * 1024;
const BALANCE_TTL_MS = 30_000;

export type GenesisRpcErrorCode =
  | 'rpc_timeout'
  | 'rpc_rate_limited'
  | 'rpc_unauthorized'
  | 'rpc_malformed'
  | 'rpc_unavailable';

export class GenesisRpcError extends Error {
  readonly code: GenesisRpcErrorCode;
  readonly retryable: boolean;

  constructor(code: GenesisRpcErrorCode, message: string, retryable = true) {
    super(message);
    this.name = 'GenesisRpcError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface GenesisBalanceDeps {
  fetch?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  now?: () => number;
  timeoutMs?: number;
  bypassCache?: boolean;
  mint?: string;
}

const endpointCooldowns = new Map<string, number>();
const balanceCache = new Map<string, { v: number; t: number }>();
const rawBalanceCache = new Map<string, { raw: bigint; t: number }>();
const inflightReads = new Map<string, Promise<{ floatVal: number; rawVal: bigint }>>();

let warnedPublicRpc = false;

function isValidRpcUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function resolveSolanaRpcEndpoints(env: NodeJS.ProcessEnv = process.env): string[] {
  const candidates = env.SOLANA_RPC_FALLBACKS
    ? env.SOLANA_RPC_FALLBACKS.split(',')
    : [env.SOLANA_RPC || env.NEXT_PUBLIC_SOLANA_RPC || SOLANA_RPC, DEFAULT_FALLBACK_RPC];

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const item of candidates) {
    const trimmed = item.trim();
    if (!trimmed || !isValidRpcUrl(trimmed)) continue;
    const key = trimmed.replace(/\/+$/, '');
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(trimmed);
  }
  return unique;
}

function warnIfPublicRpc(endpoints: string[], env: NodeJS.ProcessEnv): void {
  if (warnedPublicRpc || env.NODE_ENV !== 'production') return;
  warnedPublicRpc = true;
  if (endpoints.length > 0 && endpoints.every((e) => e.includes('api.mainnet-beta.solana.com'))) {
    console.warn(
      '[TrenchLabs] Using the public Solana RPC in production; it rate-limits aggressively. Set SOLANA_RPC to a keyed provider (Helius/QuickNode).'
    );
  }
}

export function resetGenesisBalanceCachesForTests(): void {
  endpointCooldowns.clear();
  balanceCache.clear();
  rawBalanceCache.clear();
  inflightReads.clear();
  warnedPublicRpc = false;
}

async function querySingleRpcEndpoint(
  endpoint: string,
  owner: string,
  mint: string,
  deps: {
    fetchFn: typeof fetch;
    timeoutMs: number;
    nowMs: number;
  }
): Promise<{ floatVal: number; rawVal: bigint }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), deps.timeoutMs);

  try {
    const res = await deps.fetchFn(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      cache: 'no-store',
      signal: ctrl.signal,
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getTokenAccountsByOwner',
        params: [
          owner,
          { mint },
          { encoding: 'jsonParsed', commitment: 'confirmed' },
        ],
      }),
    });

    if (res.status === 429) {
      const retryHeader = res.headers?.get?.('retry-after');
      const retrySec = retryHeader && Number.isFinite(Number(retryHeader)) && Number(retryHeader) > 0
        ? Math.min(60, Math.ceil(Number(retryHeader)))
        : RATE_LIMIT_COOLDOWN_MS / 1000;
      endpointCooldowns.set(endpoint, deps.nowMs + retrySec * 1000);
      throw new GenesisRpcError('rpc_rate_limited', 'Solana RPC rate limit reached', true);
    }

    if (res.status === 401 || res.status === 403) {
      endpointCooldowns.set(endpoint, deps.nowMs + RATE_LIMIT_COOLDOWN_MS);
      throw new GenesisRpcError(
        'rpc_unauthorized',
        `Solana RPC credentials rejected (HTTP ${res.status})`,
        false
      );
    }

    if (res.status === 408 || res.status === 504) {
      throw new GenesisRpcError('rpc_timeout', 'Solana RPC gateway timeout', true);
    }

    if (!res.ok) {
      throw new GenesisRpcError('rpc_unavailable', `Solana RPC HTTP ${res.status}`, true);
    }

    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_RPC_RESPONSE_BYTES) {
      throw new GenesisRpcError('rpc_malformed', 'Solana RPC response exceeded size limit', false);
    }

    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new GenesisRpcError('rpc_malformed', 'Solana RPC returned invalid JSON', false);
    }

    if (!json || typeof json !== 'object' || Array.isArray(json)) {
      throw new GenesisRpcError('rpc_malformed', 'Solana RPC payload is not an object', false);
    }

    const rpcObj = json as { error?: { code?: unknown; message?: unknown }; result?: { value?: unknown } };
    if (rpcObj.error) {
      const errCode = Number(rpcObj.error.code);
      if (errCode === 429 || errCode === -32005) {
        endpointCooldowns.set(endpoint, deps.nowMs + RATE_LIMIT_COOLDOWN_MS);
        throw new GenesisRpcError('rpc_rate_limited', 'Solana RPC rate limit error', true);
      }
      throw new GenesisRpcError('rpc_unavailable', 'Solana RPC returned an error payload', true);
    }

    if (!rpcObj.result || !Array.isArray(rpcObj.result.value)) {
      throw new GenesisRpcError('rpc_malformed', 'Solana RPC response missing result.value array', false);
    }

    let floatSum = 0;
    let rawSum = BigInt(0);

    for (const item of rpcObj.result.value) {
      if (!item || typeof item !== 'object') {
        throw new GenesisRpcError('rpc_malformed', 'Malformed token account entry', false);
      }
      const accountObj = (
        item as {
          account?: {
            owner?: unknown;
            data?: {
              program?: unknown;
              parsed?: {
                info?: {
                  mint?: unknown;
                  tokenAmount?: {
                    amount?: unknown;
                    uiAmount?: unknown;
                    decimals?: unknown;
                  };
                };
              };
            };
          };
        }
      ).account;

      if (typeof accountObj?.owner === 'string' && accountObj.owner.trim()) {
        const cleanOwner = accountObj.owner.trim();
        if (cleanOwner !== SPL_TOKEN_PROGRAM_ID && cleanOwner !== SPL_TOKEN_2022_PROGRAM_ID) {
          throw new GenesisRpcError('rpc_malformed', 'Unexpected token account program owner', false);
        }
        if (mint === DEFAULT_GENESIS_MINT && cleanOwner !== SPL_TOKEN_2022_PROGRAM_ID) {
          throw new GenesisRpcError('rpc_malformed', 'Token program mismatch for $H42 mint', false);
        }
      }

      const dataProgram = accountObj?.data?.program;
      if (typeof dataProgram === 'string' && dataProgram.trim()) {
        const cleanProgram = dataProgram.trim();
        if (cleanProgram !== 'spl-token' && cleanProgram !== 'spl-token-2022') {
          throw new GenesisRpcError('rpc_malformed', 'Unexpected parsed token program name', false);
        }
        if (mint === DEFAULT_GENESIS_MINT && cleanProgram !== 'spl-token-2022') {
          throw new GenesisRpcError('rpc_malformed', 'Token program mismatch for $H42 mint', false);
        }
      }

      const parsedInfo = accountObj?.data?.parsed?.info;

      if (!parsedInfo || typeof parsedInfo !== 'object' || !parsedInfo.tokenAmount) {
        throw new GenesisRpcError('rpc_malformed', 'Missing parsed tokenAmount in RPC account data', false);
      }

      if (typeof parsedInfo.mint === 'string' && parsedInfo.mint.trim() !== mint) {
        throw new GenesisRpcError('rpc_malformed', 'RPC token account mint mismatch', false);
      }

      const rawAmountStr = parsedInfo.tokenAmount.amount;
      if (typeof rawAmountStr !== 'string' || !/^\d+$/.test(rawAmountStr)) {
        throw new GenesisRpcError('rpc_malformed', 'Malformed raw token amount in RPC response', false);
      }

      const decimals = parsedInfo.tokenAmount.decimals;
      const uiAmount = parsedInfo.tokenAmount.uiAmount;
      const computedFloat =
        typeof uiAmount === 'number' && Number.isFinite(uiAmount)
          ? uiAmount
          : typeof decimals === 'number' && Number.isInteger(decimals) && decimals >= 0 && decimals <= 18
            ? Number(rawAmountStr) / Math.pow(10, decimals)
            : null;

      if (computedFloat === null || !Number.isFinite(computedFloat) || computedFloat < 0) {
        throw new GenesisRpcError('rpc_malformed', 'Malformed UI token amount in RPC response', false);
      }

      rawSum += BigInt(rawAmountStr);
      floatSum += computedFloat;
    }

    // Clear cooldown on confirmed recovery
    endpointCooldowns.delete(endpoint);
    return { floatVal: floatSum, rawVal: rawSum };
  } catch (err) {
    if (err instanceof GenesisRpcError) {
      throw err;
    }
    if (ctrl.signal.aborted || (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))) {
      throw new GenesisRpcError('rpc_timeout', 'Solana RPC request timed out', true);
    }
    throw new GenesisRpcError('rpc_unavailable', 'Solana RPC network request failed', true);
  } finally {
    clearTimeout(timer);
  }
}

async function readGenesisRawBalance(
  owner: string,
  deps: GenesisBalanceDeps = {}
): Promise<{ floatVal: number; rawVal: bigint }> {
  const mint = (deps.mint ?? GENESIS_MINT).trim();
  const env = deps.env ?? process.env;
  const fetchFn = deps.fetch ?? fetch;
  const nowFn = deps.now ?? Date.now;
  const timeoutMs =
    typeof deps.timeoutMs === 'number' && Number.isFinite(deps.timeoutMs)
      ? Math.max(50, Math.min(10_000, Math.floor(deps.timeoutMs)))
      : PER_ENDPOINT_TIMEOUT_MS;

  if (!isBase58Address(owner)) {
    throw new GenesisRpcError('rpc_malformed', 'Invalid wallet address for balance check', false);
  }
  if (!mint || (!deps.mint && !MINT_CONFIGURED)) {
    return { floatVal: 0, rawVal: BigInt(0) };
  }

  const endpoints = resolveSolanaRpcEndpoints(env);
  if (endpoints.length === 0) {
    throw new GenesisRpcError('rpc_unavailable', 'No valid Solana RPC endpoints configured', false);
  }

  warnIfPublicRpc(endpoints, env);

  const nowMs = nowFn();
  let lastError: GenesisRpcError | null = null;
  let allCoolingDown = true;

  for (const endpoint of endpoints) {
    const cooldownUntil = endpointCooldowns.get(endpoint);
    if (typeof cooldownUntil === 'number') {
      if (cooldownUntil > nowMs) {
        continue;
      }
      endpointCooldowns.delete(endpoint);
    }
    allCoolingDown = false;

    try {
      return await querySingleRpcEndpoint(endpoint, owner, mint, {
        fetchFn,
        timeoutMs,
        nowMs: nowFn(),
      });
    } catch (err) {
      lastError =
        err instanceof GenesisRpcError
          ? err
          : new GenesisRpcError('rpc_unavailable', 'Solana RPC lookup failed', true);
    }
  }

  if (allCoolingDown && !lastError) {
    throw new GenesisRpcError(
      'rpc_rate_limited',
      'All Solana RPC endpoints are temporarily cooling down after rate limiting',
      true
    );
  }

  throw lastError ?? new GenesisRpcError('rpc_unavailable', 'All Solana RPC endpoints failed', true);
}

export async function readGenesisRawBalanceCached(
  owner: string,
  deps: GenesisBalanceDeps = {}
): Promise<bigint> {
  const nowFn = deps.now ?? Date.now;
  const mint = (deps.mint ?? GENESIS_MINT).trim();
  const cacheKey = `${mint}:${owner}`;
  const useCache = !deps.bypassCache && !deps.fetch && !deps.env;

  if (useCache) {
    const hit = rawBalanceCache.get(cacheKey);
    if (hit && nowFn() - hit.t < BALANCE_TTL_MS) return hit.raw;
    if (rawBalanceCache.size > 5_000) rawBalanceCache.clear();
  }

  if (useCache) {
    const existing = inflightReads.get(cacheKey);
    if (existing) {
      const res = await existing;
      return res.rawVal;
    }
  }

  const run = readGenesisRawBalance(owner, deps).then((res) => {
    if (useCache) {
      const t = nowFn();
      rawBalanceCache.set(cacheKey, { raw: res.rawVal, t });
      balanceCache.set(cacheKey, { v: res.floatVal, t });
    }
    return res;
  });

  if (useCache) {
    const tracked = run.finally(() => {
      if (inflightReads.get(cacheKey) === tracked) {
        inflightReads.delete(cacheKey);
      }
    });
    inflightReads.set(cacheKey, tracked);
    const out = await tracked;
    return out.rawVal;
  }

  const out = await run;
  return out.rawVal;
}

export async function readGenesisBalanceCached(
  owner: string,
  deps: GenesisBalanceDeps = {}
): Promise<number> {
  const nowFn = deps.now ?? Date.now;
  const mint = (deps.mint ?? GENESIS_MINT).trim();
  const cacheKey = `${mint}:${owner}`;
  const useCache = !deps.bypassCache && !deps.fetch && !deps.env;

  if (useCache) {
    const hit = balanceCache.get(cacheKey);
    if (hit && nowFn() - hit.t < BALANCE_TTL_MS) return hit.v;
    if (balanceCache.size > 5_000) balanceCache.clear();
  }

  await readGenesisRawBalanceCached(owner, deps);
  if (useCache) {
    const hit = balanceCache.get(cacheKey);
    if (hit) return hit.v;
  }
  const fresh = await readGenesisRawBalance(owner, deps);
  return fresh.floatVal;
}
