import { getGenesisMint, isBase58Address } from '@/lib/config';
import { getGenesisPrice } from '@/server/price';

/**
 * Maximum age (seconds) for which a fresh live oracle quote may price a contemporaneous deposit.
 * Tightened from 300s to 60s so live spot cannot substitute for historical transaction-time price.
 */
export const MAX_LIVE_DEPOSIT_PRICE_WINDOW_SEC = 60;

/**
 * Maximum allowed timestamp distance (seconds) between an independent historical quote and deposit blockTime.
 * Tightened from 3600s (1 hour) to 300s (5 minutes). May only be lowered via STAKEPOINT_MAX_PRICE_DISTANCE_SEC.
 */
export const MAX_HISTORICAL_PRICE_DRIFT_SEC = 300;
export const MIN_HISTORICAL_PRICE_DRIFT_SEC = 30;

/**
 * Maximum allowed forward clock skew (seconds) for any price quote timestamp relative to verification time.
 */
export const MAX_FUTURE_PRICE_SKEW_SEC = 30;

/**
 * Maximum allowed post-deposit look-ahead (seconds): strictly 0 across ALL valuation sources.
 * No observation timestamp later than the authoritative deposit blockTime may establish price.
 */
export const MAX_POST_DEPOSIT_PRICE_DRIFT_SEC = 0;

/** Maximum allowed relative disagreement between two independent historical providers (10%). */
export const MAX_HISTORICAL_PROVIDER_SPREAD = 0.10;

export type HistoricalPriceConfidence = 'high' | 'medium' | 'unverified';

export type PriceTimestampReference =
  | 'live_quote'
  | 'point_in_time'
  | 'candle_open'
  | 'candle_close';

export interface HistoricalPriceResult {
  priceUsd: number | null;
  source: string;
  priceTimestamp: string | null;
  priceTimestampDistanceSeconds?: number;
  priceTimestampReference?: PriceTimestampReference;
  confidence: HistoricalPriceConfidence;
  valid: boolean;
  error?: string;
}

export interface DepositValuationEvidence {
  transactionSignature: string;
  transactionSlot: bigint;
  transactionBlockTime: number;
  tokenMint: string;
  amountRaw: bigint;
  priceUsd: string;
  priceTimestamp: number;
  priceSource: string;
  priceTimestampDistanceSeconds: number;
  confidence: HistoricalPriceConfidence;
  depositValueUsdMicros: bigint;
  verifiedAt: number;
}

export interface HistoricalPriceDeps {
  nowSec?: () => number;
  getLivePrice?: typeof getGenesisPrice;
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  maxDistanceSec?: number;
}

export function resolveMaxHistoricalPriceDistanceSec(
  env: NodeJS.ProcessEnv = process.env,
  override?: number
): number {
  const raw =
    override !== undefined
      ? override
      : env.STAKEPOINT_MAX_PRICE_DISTANCE_SEC
      ? Number(env.STAKEPOINT_MAX_PRICE_DISTANCE_SEC)
      : MAX_HISTORICAL_PRICE_DRIFT_SEC;
  if (!Number.isFinite(raw) || raw <= 0) return MAX_HISTORICAL_PRICE_DRIFT_SEC;
  return Math.min(
    MAX_HISTORICAL_PRICE_DRIFT_SEC,
    Math.max(MIN_HISTORICAL_PRICE_DRIFT_SEC, Math.floor(raw))
  );
}

const FORBIDDEN_SOURCES = new Set(['unavailable', 'cached', 'fallback', 'contradictory', 'spot-fallback']);

/**
 * Strictly validates a historical price result against the authoritative deposit blockTime.
 * Rejects missing, non-positive, unverified, malformed, future, cached/fallback, or drifted quotes.
 */
export function validateHistoricalPriceResult(
  result: HistoricalPriceResult | null | undefined,
  depositBlockTimeSec: number,
  opts?: { nowSec?: number; maxDistanceSec?: number }
): HistoricalPriceResult {
  const fail = (error: string): HistoricalPriceResult => ({
    priceUsd: null,
    source: result?.source || 'unavailable',
    priceTimestamp: null,
    confidence: 'unverified',
    valid: false,
    error,
  });

  if (!result || result.valid !== true) {
    return fail(result?.error || 'Historical deposit-time price unavailable.');
  }
  if (
    result.priceUsd === null ||
    typeof result.priceUsd !== 'number' ||
    !Number.isFinite(result.priceUsd) ||
    result.priceUsd <= 0
  ) {
    return fail('Historical deposit-time price is missing or non-positive.');
  }
  if (result.confidence !== 'high' && result.confidence !== 'medium') {
    return fail('Historical deposit-time price confidence is unverified.');
  }
  const sourceClean = typeof result.source === 'string' ? result.source.trim() : '';
  if (!sourceClean || FORBIDDEN_SOURCES.has(sourceClean.toLowerCase())) {
    return fail('Historical deposit-time price source is missing or non-authoritative.');
  }
  if (typeof result.priceTimestamp !== 'string' || !result.priceTimestamp.trim()) {
    return fail('Historical deposit-time price timestamp is missing.');
  }

  const priceMs = Date.parse(result.priceTimestamp);
  if (!Number.isFinite(priceMs) || priceMs <= 0) {
    return fail('Historical deposit-time price timestamp is malformed.');
  }
  const priceSec = Math.floor(priceMs / 1000);
  const currentNowSec = opts?.nowSec;
  if (
    currentNowSec !== undefined &&
    priceSec > currentNowSec + MAX_FUTURE_PRICE_SKEW_SEC
  ) {
    return fail('Historical price timestamp is in the future.');
  }

  const maxDistanceSec =
    opts?.maxDistanceSec !== undefined
      ? Math.min(MAX_HISTORICAL_PRICE_DRIFT_SEC, Math.max(1, Math.floor(opts.maxDistanceSec)))
      : MAX_HISTORICAL_PRICE_DRIFT_SEC;

  const postDepositDelta = priceSec - depositBlockTimeSec;
  if (priceSec > depositBlockTimeSec) {
    return fail(
      `Historical price timestamp (${priceSec}) occurs ${postDepositDelta}s after deposit blockTime (${depositBlockTimeSec}); post-deposit observations are forbidden for all sources.`
    );
  }
  const distanceSec = depositBlockTimeSec - priceSec;
  if (distanceSec > maxDistanceSec) {
    return fail(
      `Historical price timestamp distance (${distanceSec}s) exceeds maximum allowed (${maxDistanceSec}s) from deposit blockTime.`
    );
  }

  return {
    priceUsd: result.priceUsd,
    source: sourceClean,
    priceTimestamp: new Date(priceMs).toISOString(),
    priceTimestampDistanceSeconds: distanceSec,
    ...(result.priceTimestampReference
      ? { priceTimestampReference: result.priceTimestampReference }
      : {}),
    confidence: result.confidence,
    valid: true,
  };
}

export function buildDepositValuationEvidence(params: {
  transactionSignature: string;
  transactionSlot: number;
  transactionBlockTime: number;
  tokenMint: string;
  amountRaw: bigint;
  validatedPrice: HistoricalPriceResult;
  depositValueUsdMicros: bigint;
  verifiedAtMs: number;
}): DepositValuationEvidence {
  const priceSec = Math.floor(Date.parse(params.validatedPrice.priceTimestamp!) / 1000);
  const distanceSec =
    params.validatedPrice.priceTimestampDistanceSeconds !== undefined
      ? params.validatedPrice.priceTimestampDistanceSeconds
      : Math.abs(priceSec - params.transactionBlockTime);

  return {
    transactionSignature: params.transactionSignature,
    transactionSlot: BigInt(params.transactionSlot),
    transactionBlockTime: params.transactionBlockTime,
    tokenMint: params.tokenMint,
    amountRaw: params.amountRaw,
    priceUsd: String(params.validatedPrice.priceUsd),
    priceTimestamp: priceSec,
    priceSource: params.validatedPrice.source,
    priceTimestampDistanceSeconds: distanceSec,
    confidence: params.validatedPrice.confidence,
    depositValueUsdMicros: params.depositValueUsdMicros,
    verifiedAt: Math.floor(params.verifiedAtMs / 1000),
  };
}

async function fetchBirdeyeHistoricalPrice(
  depositBlockTimeSec: number,
  apiKey: string,
  fetchImpl: typeof fetch,
  nowSec: number,
  maxDistanceSec: number
): Promise<HistoricalPriceResult | null> {
  const genesisMint = getGenesisMint();
  if (!isBase58Address(genesisMint)) {
    return null;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const url = `https://public-api.birdeye.so/defi/historical_price_unix?address=${encodeURIComponent(genesisMint)}&unixtime=${depositBlockTimeSec}`;
    const res = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'X-API-KEY': apiKey,
        'x-chain': 'solana',
      },
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      success?: boolean;
      data?: { value?: number; updateUnixTime?: number };
    };
    const val = json?.data?.value;
    const updateSec = json?.data?.updateUnixTime;
    if (
      json?.success !== true ||
      typeof val !== 'number' ||
      !Number.isFinite(val) ||
      val <= 0 ||
      typeof updateSec !== 'number' ||
      !Number.isFinite(updateSec) ||
      updateSec <= 0
    ) {
      return null;
    }
    return validateHistoricalPriceResult(
      {
        priceUsd: val,
        source: 'birdeye-historical',
        priceTimestamp: new Date(updateSec * 1000).toISOString(),
        priceTimestampReference: 'point_in_time',
        confidence: 'high',
        valid: true,
      },
      depositBlockTimeSec,
      { nowSec, maxDistanceSec }
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchGeckoTerminalHistoricalPrice(
  depositBlockTimeSec: number,
  poolAddress: string,
  fetchImpl: typeof fetch,
  nowSec: number,
  maxDistanceSec: number
): Promise<HistoricalPriceResult | null> {
  if (!isBase58Address(poolAddress)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    // GeckoTerminal `ohlcv_list` entries are [candle_open_unix_sec, open, high, low, close, volume]
    // covering [T_open, T_open + 60). Request candles starting up to depositBlockTimeSec + 60 and
    // never pick a candle whose T_open > depositBlockTimeSec.
    const beforeTs = depositBlockTimeSec + 60;
    const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${encodeURIComponent(poolAddress)}/ohlcv/minute?aggregate=1&before_timestamp=${beforeTs}&limit=10&currency=usd`;
    const res = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: { attributes?: { ohlcv_list?: Array<[number, number, number, number, number, number]> } };
    };
    const candles = json?.data?.attributes?.ohlcv_list;
    if (!Array.isArray(candles) || candles.length === 0) return null;

    // Parse valid candles with T_open <= depositBlockTimeSec (zero future candle selection)
    const eligible: Array<{
      openTs: number;
      closeTs: number;
      open: number;
      close: number;
    }> = [];
    for (const c of candles) {
      if (!Array.isArray(c) || c.length < 5) continue;
      const openTs = Number(c[0]);
      const open = Number(c[1]);
      const close = Number(c[4]);
      if (
        !Number.isFinite(openTs) ||
        openTs <= 0 ||
        openTs > depositBlockTimeSec ||
        !Number.isFinite(open) ||
        open <= 0 ||
        !Number.isFinite(close) ||
        close <= 0
      ) {
        continue;
      }
      eligible.push({ openTs, closeTs: openTs + 60, open, close });
    }
    if (eligible.length === 0) return null;

    let selectedPrice: number | null = null;
    let selectedTs: number | null = null;
    let selectedRef: PriceTimestampReference | null = null;

    // Case A: Exact candle-close boundary (T_close === depositBlockTimeSec && T_close <= nowSec).
    //         e.g., deposit at T + 60s uses completed candle [T, T + 60) close at T + 60 (distance 0s).
    const exactBoundaryClose = eligible.find(
      (c) => c.closeTs === depositBlockTimeSec && c.closeTs <= nowSec
    );
    if (exactBoundaryClose) {
      selectedPrice = exactBoundaryClose.close;
      selectedTs = exactBoundaryClose.closeTs;
      selectedRef = 'candle_close';
    } else {
      // Case B: Enclosing 1-minute candle [T_open, T_open + 60) contains depositBlockTimeSec.
      //         NEVER use enclosing.close (its close timestamp T_open + 60 is strictly AFTER depositBlockTimeSec).
      //         Only use enclosing.open (available from T_open <= depositBlockTimeSec) if the candle is finalized.
      const enclosing = eligible.find(
        (c) => c.openTs <= depositBlockTimeSec && depositBlockTimeSec < c.closeTs
      );
      if (enclosing && enclosing.closeTs <= nowSec) {
        selectedPrice = enclosing.open;
        selectedTs = enclosing.openTs;
        selectedRef = 'candle_open';
      } else {
        // Case C: Missing enclosing candle, unfinished enclosing candle, or delayed publication:
        //         use the most recent COMPLETED prior candle whose closeTs <= depositBlockTimeSec && closeTs <= nowSec.
        const completedPrior = eligible
          .filter((c) => c.closeTs <= depositBlockTimeSec && c.closeTs <= nowSec)
          .sort((a, b) => b.closeTs - a.closeTs)[0];
        if (!completedPrior) return null;
        selectedPrice = completedPrior.close;
        selectedTs = completedPrior.closeTs;
        selectedRef = 'candle_close';
      }
    }

    if (selectedPrice === null || selectedTs === null || selectedRef === null) return null;
    if (Math.abs(selectedTs - depositBlockTimeSec) > maxDistanceSec) return null;

    return validateHistoricalPriceResult(
      {
        priceUsd: selectedPrice,
        source: 'geckoterminal-ohlcv-1m',
        priceTimestamp: new Date(selectedTs * 1000).toISOString(),
        priceTimestampReference: selectedRef,
        confidence: 'medium',
        valid: true,
      },
      depositBlockTimeSec,
      { nowSec, maxDistanceSec }
    );
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Authoritative deposit-time historical USD price resolver for the configured access token (Option A).
 * - Contemporaneous live quote permitted ONLY within 60 seconds of deposit blockTime.
 * - Deposits older than 60s require independent historical providers (max 300s distance, max 10% spread).
 * - Never substitutes current spot price for missing, stale, future, or contradictory historical data.
 */
export async function getHistoricalGenesisPrice(
  depositBlockTimeSec: number,
  deps: HistoricalPriceDeps = {}
): Promise<HistoricalPriceResult> {
  const nowSec = (deps.nowSec ?? (() => Math.floor(Date.now() / 1000)))();
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const getLivePrice = deps.getLivePrice ?? getGenesisPrice;
  const maxDistanceSec = resolveMaxHistoricalPriceDistanceSec(env, deps.maxDistanceSec);

  if (
    typeof depositBlockTimeSec !== 'number' ||
    !Number.isInteger(depositBlockTimeSec) ||
    depositBlockTimeSec <= 0 ||
    depositBlockTimeSec > nowSec + MAX_FUTURE_PRICE_SKEW_SEC
  ) {
    return {
      priceUsd: null,
      source: 'unavailable',
      priceTimestamp: null,
      confidence: 'unverified',
      valid: false,
      error: 'Invalid deposit block timestamp for historical price lookup.',
    };
  }

  const depositAgeSec = nowSec - depositBlockTimeSec;

  // Case 1: Contemporaneous deposit (within 60s of verification) -> fresh non-cached live oracle quote only
  if (depositAgeSec >= -MAX_FUTURE_PRICE_SKEW_SEC && depositAgeSec <= MAX_LIVE_DEPOSIT_PRICE_WINDOW_SEC) {
    try {
      const live = await getLivePrice();
      const quoteMs = live?.timestamp ? Date.parse(live.timestamp) : NaN;
      const quoteSec = Number.isFinite(quoteMs) ? Math.floor(quoteMs / 1000) : NaN;
      if (
        live &&
        live.isFresh === true &&
        live.source !== 'cached' &&
        live.source !== 'unavailable' &&
        live.priceUsd !== null &&
        Number.isFinite(live.priceUsd) &&
        live.priceUsd > 0 &&
        Number.isFinite(quoteSec) &&
        quoteSec <= nowSec + MAX_FUTURE_PRICE_SKEW_SEC &&
        quoteSec <= depositBlockTimeSec &&
        depositBlockTimeSec - quoteSec <= MAX_LIVE_DEPOSIT_PRICE_WINDOW_SEC
      ) {
        return validateHistoricalPriceResult(
          {
            priceUsd: live.priceUsd,
            source: `live:${live.source}`,
            priceTimestamp: new Date(quoteMs).toISOString(),
            priceTimestampReference: 'live_quote',
            confidence: 'high',
            valid: true,
          },
          depositBlockTimeSec,
          { nowSec, maxDistanceSec: MAX_LIVE_DEPOSIT_PRICE_WINDOW_SEC }
        );
      }
      return {
        priceUsd: null,
        source: live?.source || 'unavailable',
        priceTimestamp: null,
        confidence: 'unverified',
        valid: false,
        error: 'Fresh live oracle quote within 60s unavailable for contemporaneous deposit.',
      };
    } catch {
      return {
        priceUsd: null,
        source: 'unavailable',
        priceTimestamp: null,
        confidence: 'unverified',
        valid: false,
        error: 'Live oracle lookup failed for contemporaneous deposit.',
      };
    }
  }

  // Case 2: Historical deposit (> 60s old) -> independent historical providers ONLY (never spot price!)
  const candidates: HistoricalPriceResult[] = [];
  const birdeyeKey = env.BIRDEYE_API_KEY?.trim();
  const geckoPool = env.GECKOTERMINAL_POOL_ADDRESS?.trim();

  const tasks: Array<Promise<HistoricalPriceResult | null>> = [];
  if (birdeyeKey) {
    tasks.push(
      fetchBirdeyeHistoricalPrice(depositBlockTimeSec, birdeyeKey, fetchImpl, nowSec, maxDistanceSec)
    );
  }
  if (geckoPool) {
    tasks.push(
      fetchGeckoTerminalHistoricalPrice(
        depositBlockTimeSec,
        geckoPool,
        fetchImpl,
        nowSec,
        maxDistanceSec
      )
    );
  }

  if (tasks.length === 0) {
    return {
      priceUsd: null,
      source: 'unavailable',
      priceTimestamp: null,
      confidence: 'unverified',
      valid: false,
      error:
        'Historical deposit-time price unavailable: no historical price provider configured for deposits older than 60 seconds.',
    };
  }

  const results = await Promise.all(tasks);
  for (const r of results) {
    if (r && r.valid && r.priceUsd !== null) {
      candidates.push(r);
    }
  }

  if (candidates.length === 0) {
    return {
      priceUsd: null,
      source: 'unavailable',
      priceTimestamp: null,
      confidence: 'unverified',
      valid: false,
      error: 'Historical deposit-time price unavailable within allowed timestamp distance.',
    };
  }

  if (candidates.length >= 2) {
    const a = candidates[0].priceUsd as number;
    const b = candidates[1].priceUsd as number;
    const spread = Math.abs(a - b) / Math.max(a, b);
    if (spread > MAX_HISTORICAL_PROVIDER_SPREAD) {
      return {
        priceUsd: null,
        source: 'contradictory',
        priceTimestamp: null,
        confidence: 'unverified',
        valid: false,
        error: `Contradictory historical prices across providers (${(spread * 100).toFixed(1)}% spread exceeds ${MAX_HISTORICAL_PROVIDER_SPREAD * 100}% threshold).`,
      };
    }
  }

  return candidates[0];
}
