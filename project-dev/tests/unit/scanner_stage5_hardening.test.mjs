import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import {
  normalizeToken2022TransferFeeConfig,
  SOLANA_TOKEN_2022_PROGRAM,
} from '@/lib/scanner/normalizers';
import { rugCheckSummarySchema } from '@/lib/scanner/schemas';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import { rateLimit } from '@/server/ratelimit';
import {
  DEFAULT_COOLDOWN_FALLBACK_SEC,
  fetchValidatedProviderJson,
  MAX_PROVIDER_COOLDOWN_SEC,
  MAX_UPSTREAM_BODY_BYTES,
  providerCooldownKey,
} from '@/server/scanner/providers/http';
import { MAX_RUGCHECK_STREAM_BYTES } from '@/server/scanner/providers/rugcheck-stream';
import {
  fetchSolanaCurrentEpoch,
  resetSolanaEpochCacheForTests,
  SOLANA_EPOCH_CACHE_KEY,
  SOLANA_EPOCH_CACHE_TTL_SEC,
} from '@/server/scanner/providers/solana-epoch';
import {
  handleScanGet,
  handleScanReportGet,
  SCAN_BURST_LIMIT,
  SCAN_RATE_LIMIT,
} from '@/server/scanner/route-handler';
import {
  createMemoryScannerCacheStore,
  createScannerService,
} from '@/server/scanner/scan-service';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const FEE_AUTH = 'FeeAuthSecret888888888888888888888888888888';

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeKvStore(nowFn = Date.now) {
  const mem = createMemoryScannerCacheStore(nowFn);
  return {
    get: (k) => mem.get(k),
    set: (k, v, ttl) => mem.set(k, v, ttl),
    mem,
  };
}

const okSchema = z.object({ ok: z.boolean() });

test('Stage 5A [Cooldowns-1]: Two instances share HTTP 429 cooldowns via KV, enforce isolation, cap duration, expire cleanly, and never cache 401/403', async () => {
  let now = 10_000_000;
  const sharedKv = makeKvStore(() => now);
  const l1A = new Map();
  const l1B = new Map();
  let callsA = 0;
  let callsB = 0;

  // Instance A hits 429 with Retry-After: 25
  const rA = await fetchValidatedProviderJson('rugcheck', 'https://api.rugcheck.xyz/v1/x', okSchema, {
    deps: {
      now: () => now,
      cooldowns: l1A,
      cooldownStore: sharedKv,
      fetch: async () => {
        callsA += 1;
        return new Response('limited', { status: 429, headers: { 'retry-after': '25' } });
      },
    },
  });
  assert.equal(rA.status, 'rate_limited');
  assert.equal(rA.retryAfter, 25);
  assert.equal(callsA, 1);

  // Confirm KV key uses allowlisted provider name (never raw URL)
  const storedRaw = await sharedKv.get(providerCooldownKey('rugcheck'));
  assert.ok(storedRaw && !storedRaw.includes('https://'));

  // Instance B observes shared cooldown and skips upstream fetch
  now += 5_000;
  const rB = await fetchValidatedProviderJson('rugcheck', 'https://api.rugcheck.xyz/v1/y', okSchema, {
    deps: {
      now: () => now,
      cooldowns: l1B,
      cooldownStore: sharedKv,
      fetch: async () => {
        callsB += 1;
        return jsonRes({ ok: true });
      },
    },
  });
  assert.equal(rB.status, 'rate_limited');
  assert.equal(rB.retryAfter, 20);
  assert.equal(callsB, 0, 'Instance B must not hit upstream while shared cooldown is active');

  // Provider isolation: goplus is NOT blocked by rugcheck cooldown
  let goplusCalls = 0;
  const rGp = await fetchValidatedProviderJson('goplus', 'https://api.gopluslabs.io/test', okSchema, {
    deps: {
      now: () => now,
      cooldowns: l1B,
      cooldownStore: sharedKv,
      fetch: async () => {
        goplusCalls += 1;
        return jsonRes({ ok: true });
      },
    },
  });
  assert.equal(rGp.status, 'ok');
  assert.equal(goplusCalls, 1);

  // Expiration recovery
  now += 25_000;
  const rAfter = await fetchValidatedProviderJson('rugcheck', 'https://api.rugcheck.xyz/v1/z', okSchema, {
    deps: {
      now: () => now,
      cooldowns: l1B,
      cooldownStore: sharedKv,
      fetch: async () => {
        callsB += 1;
        return jsonRes({ ok: true });
      },
    },
  });
  assert.equal(rAfter.status, 'ok');
  assert.equal(callsB, 1);

  // Missing Retry-After uses fallback (60s); huge Retry-After capped at MAX_PROVIDER_COOLDOWN_SEC (300s)
  const fallbackStore = makeKvStore(() => now);
  const rFb = await fetchValidatedProviderJson('dexscreener', 'https://example.test/a', okSchema, {
    deps: {
      now: () => now,
      cooldowns: new Map(),
      cooldownStore: fallbackStore,
      fetch: async () => new Response('slow', { status: 429 }),
    },
  });
  assert.equal(rFb.retryAfter, DEFAULT_COOLDOWN_FALLBACK_SEC);

  const capStore = makeKvStore(() => now);
  const rCap = await fetchValidatedProviderJson('dexscreener', 'https://example.test/b', okSchema, {
    deps: {
      now: () => now,
      cooldowns: new Map(),
      cooldownStore: capStore,
      fetch: async () => new Response('slow', { status: 429, headers: { 'retry-after': '99999' } }),
    },
  });
  assert.equal(rCap.retryAfter, MAX_PROVIDER_COOLDOWN_SEC);

  // Auth failures (401/403) MUST NOT write cooldown state
  const authStore = makeKvStore(() => now);
  for (const code of [401, 403]) {
    const res = await fetchValidatedProviderJson('rugcheck', 'https://example.test/auth', okSchema, {
      deps: {
        now: () => now,
        cooldowns: new Map(),
        cooldownStore: authStore,
        fetch: async () => new Response('denied', { status: code }),
      },
    });
    assert.equal(res.status, 'http_error');
    assert.equal(res.statusCode, code);
    assert.equal(await authStore.get(providerCooldownKey('rugcheck')), null);
  }
});

test('Stage 5A [Cooldowns-2]: Malformed KV cooldowns and KV outages never block or crash requests', async () => {
  const now = 20_000_000;
  const corruptStore = {
    get: async () => '{not valid json',
    set: async () => {
      throw new Error('KV write down');
    },
  };
  const r1 = await fetchValidatedProviderJson('goplus', 'https://example.test/1', okSchema, {
    deps: {
      now: () => now,
      cooldowns: new Map(),
      cooldownStore: corruptStore,
      fetch: async () => jsonRes({ ok: true }),
    },
  });
  assert.equal(r1.status, 'ok');

  // Extreme future untilMs in KV is clamped to MAX_PROVIDER_COOLDOWN_SEC
  const extremeStore = makeKvStore(() => now);
  await extremeStore.set(
    providerCooldownKey('goplus'),
    JSON.stringify({ v: 1, provider: 'goplus', untilMs: now + 86_400_000 * 30 }),
    60
  );
  const r2 = await fetchValidatedProviderJson('goplus', 'https://example.test/2', okSchema, {
    deps: {
      now: () => now,
      cooldowns: new Map(),
      cooldownStore: extremeStore,
      fetch: async () => jsonRes({ ok: true }),
    },
  });
  assert.equal(r2.status, 'rate_limited');
  assert.equal(r2.retryAfter, MAX_PROVIDER_COOLDOWN_SEC);

  // KV outage on read still succeeds gracefully
  const downStore = {
    get: async () => {
      throw new Error('KV unreachable');
    },
    set: async () => {
      throw new Error('KV unreachable');
    },
  };
  const r3 = await fetchValidatedProviderJson('goplus', 'https://example.test/3', okSchema, {
    deps: {
      now: () => now,
      cooldowns: new Map(),
      cooldownStore: downStore,
      fetch: async () => jsonRes({ ok: true }),
    },
  });
  assert.equal(r3.status, 'ok');
});

test('Stage 5A [SolanaEpoch]: 120s shared KV cache, two-instance reuse, concurrent coalescing, invalid/zero/error rejection & epoch boundary preserved', async () => {
  resetSolanaEpochCacheForTests();
  let now = 50_000_000;
  const sharedKv = makeKvStore(() => now);
  const l1A = new Map();
  const l1B = new Map();
  let rpcCalls = 0;

  const rpcOk = (epoch) => async () => {
    rpcCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return jsonRes({
      jsonrpc: '2.0',
      id: 1,
      result: { epoch, absoluteSlot: 1, blockHeight: 1, slotIndex: 1, slotsInEpoch: 432000 },
    });
  };

  // Concurrent requests sharing store coalesce to exactly 1 RPC call
  const [c1, c2, c3] = await Promise.all([
    fetchSolanaCurrentEpoch({ now: () => now, epochStore: sharedKv, epochL1Cache: l1A, fetch: rpcOk(750) }),
    fetchSolanaCurrentEpoch({ now: () => now, epochStore: sharedKv, epochL1Cache: l1B, fetch: rpcOk(750) }),
    fetchSolanaCurrentEpoch({ now: () => now, epochStore: sharedKv, epochL1Cache: l1A, fetch: rpcOk(750) }),
  ]);
  assert.equal(rpcCalls, 1);
  assert.equal(c1.status, 'ok');
  assert.equal(c1.data, 750n);
  assert.equal(c2.data, 750n);
  assert.equal(c3.data, 750n);

  // Second instance with empty L1 hits shared KV within 120s TTL -> 0 new RPC calls
  now += 60_000;
  const l1C = new Map();
  const hit = await fetchSolanaCurrentEpoch({
    now: () => now,
    epochStore: sharedKv,
    epochL1Cache: l1C,
    fetch: rpcOk(751),
  });
  assert.equal(hit.status, 'ok');
  assert.equal(hit.data, 750n);
  assert.equal(rpcCalls, 1);

  // Expiration after 120s TTL refreshes cleanly
  now += SOLANA_EPOCH_CACHE_TTL_SEC * 1000 + 1;
  const refreshed = await fetchSolanaCurrentEpoch({
    now: () => now,
    epochStore: sharedKv,
    epochL1Cache: l1C,
    fetch: rpcOk(751),
  });
  assert.equal(refreshed.status, 'ok');
  assert.equal(refreshed.data, 751n);
  assert.equal(rpcCalls, 2);

  // Epoch 0, RPC error, malformed JSON, 429, timeout, and non-mainnet URL are rejected and NEVER cached
  const failStore = makeKvStore(() => now);
  const badCases = [
    {
      name: 'epoch-zero',
      expected: 'malformed',
      fetch: async () => jsonRes({ jsonrpc: '2.0', id: 1, result: { epoch: 0 } }),
    },
    {
      name: 'rpc-error',
      expected: 'unavailable',
      fetch: async () => jsonRes({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'boom' } }),
    },
    {
      name: 'malformed-json',
      expected: 'malformed',
      fetch: async () => new Response('{bad', { status: 200 }),
    },
    {
      name: 'rate-limited',
      expected: 'rate_limited',
      fetch: async () => new Response('slow', { status: 429 }),
    },
    {
      name: 'timeout',
      expected: 'timeout',
      fetch: async () => {
        const e = new Error('abort');
        e.name = 'AbortError';
        throw e;
      },
    },
    {
      name: 'non-mainnet',
      expected: 'unavailable',
      env: { SOLANA_RPC: 'https://api.devnet.solana.com' },
      fetch: async () => jsonRes({ jsonrpc: '2.0', id: 1, result: { epoch: 750 } }),
    },
  ];
  for (const bc of badCases) {
    const out = await fetchSolanaCurrentEpoch({
      now: () => now,
      epochStore: failStore,
      epochL1Cache: new Map(),
      env: bc.env,
      fetch: bc.fetch,
    });
    assert.equal(out.status, bc.expected, `${bc.name} should return ${bc.expected}`);
    assert.equal(await failStore.get(SOLANA_EPOCH_CACHE_KEY), null, `${bc.name} must not populate KV cache`);
  }

  // Epoch boundary fee selection rule remains unchanged: currentEpoch >= newer.epoch selects newer
  const cfg = {
    transferFeeConfigAuthority: null,
    withdrawWithheldAuthority: null,
    withheldAmount: '0',
    olderTransferFee: { epoch: '749', maximumFee: '1000', transferFeeBasisPoints: 100 },
    newerTransferFee: { epoch: '750', maximumFee: '1000', transferFeeBasisPoints: 500 },
  };
  const before = normalizeToken2022TransferFeeConfig(cfg, SOLANA_TOKEN_2022_PROGRAM, 749n);
  const atBoundary = normalizeToken2022TransferFeeConfig(cfg, SOLANA_TOKEN_2022_PROGRAM, 750n);
  assert.equal(before.selectedConfiguration, 'older');
  assert.equal(before.activeBasisPoints, 100);
  assert.equal(atBoundary.selectedConfiguration, 'newer');
  assert.equal(atBoundary.activeBasisPoints, 500);
});

test('Stage 5A [Oversized-vs-Malformed]: Distinguishes valid, exact cap, header oversized, streaming oversized cancel, malformed JSON, stream timeout & read error', async () => {
  const deps = (fetchImpl) => ({
    deps: { cooldowns: new Map(), now: () => 1_000_000, fetch: fetchImpl },
  });

  // 1. Valid below cap
  const okSmall = await fetchValidatedProviderJson('rugcheck', 'https://example.test/ok', okSchema,
    deps(async () => jsonRes({ ok: true }))
  );
  assert.equal(okSmall.status, 'ok');

  // 2. Exact 512 KB cap valid
  const base = JSON.stringify({ ok: true });
  const padded = base + ' '.repeat(MAX_UPSTREAM_BODY_BYTES - Buffer.byteLength(base, 'utf8'));
  const okExact = await fetchValidatedProviderJson('rugcheck', 'https://example.test/exact', okSchema,
    deps(async () => new Response(padded, { status: 200 }))
  );
  assert.equal(okExact.status, 'ok');

  // 3. Content-Length exceeding cap cancels body and returns oversized
  let clCanceled = false;
  const overCl = await fetchValidatedProviderJson('rugcheck', 'https://example.test/cl', okSchema,
    deps(async () => {
      const s = new ReadableStream({
        pull() {},
        cancel() {
          clCanceled = true;
        },
      });
      return new Response(s, {
        status: 200,
        headers: { 'content-length': String(MAX_UPSTREAM_BODY_BYTES + 1) },
      });
    })
  );
  assert.equal(overCl.status, 'oversized');
  assert.equal(overCl.maxBytes, MAX_UPSTREAM_BODY_BYTES);
  assert.equal(clCanceled, true);

  // 4. Incremental chunked stream exceeding cap cancels immediately without unbounded buffering
  let pulledChunks = 0;
  let streamCanceled = false;
  const overStream = await fetchValidatedProviderJson('rugcheck', 'https://example.test/stream', okSchema,
    deps(async () => {
      const enc = new TextEncoder();
      const s = new ReadableStream({
        pull(ctrl) {
          pulledChunks += 1;
          ctrl.enqueue(enc.encode('a'.repeat(128 * 1024)));
        },
        cancel() {
          streamCanceled = true;
        },
      });
      return new Response(s, { status: 200 });
    })
  );
  assert.equal(overStream.status, 'oversized');
  assert.equal(streamCanceled, true);
  assert.ok(pulledChunks <= 6, `Expected early cancel; pulled ${pulledChunks} chunks`);

  // 5. Malformed JSON below cap stays 'malformed'
  const badJson = await fetchValidatedProviderJson('rugcheck', 'https://example.test/bad', okSchema,
    deps(async () => new Response('{broken', { status: 200 }))
  );
  assert.equal(badJson.status, 'malformed');

  // 6. Timeout during stream reading returns 'timeout'
  const streamTimeout = await fetchValidatedProviderJson('rugcheck', 'https://example.test/to', okSchema,
    deps(async () => {
      const s = new ReadableStream({
        pull(ctrl) {
          const e = new Error('aborted');
          e.name = 'AbortError';
          ctrl.error(e);
        },
      });
      return new Response(s, { status: 200 });
    })
  );
  assert.equal(streamTimeout.status, 'timeout');

  // 7. Generic failure during stream consumption returns 'unavailable'
  const streamFail = await fetchValidatedProviderJson('rugcheck', 'https://example.test/err', okSchema,
    deps(async () => {
      const s = new ReadableStream({
        pull(ctrl) {
          ctrl.error(new Error('socket reset'));
        },
      });
      return new Response(s, { status: 200 });
    })
  );
  assert.equal(streamFail.status, 'unavailable');
});

test('Stage 5A [Production-RateLimit]: Production fails closed (503) without exposing env when Upstash KV is missing; dev/test remains usable', async () => {
  const prodRes = await rateLimit('scan:198.51.100.7', SCAN_RATE_LIMIT, 60, {
    requireDistributedInProduction: true,
    env: { NODE_ENV: 'production' },
  });
  assert.equal(prodRes.ok, false);
  assert.equal(prodRes.unavailable, true);

  const routeRes = await handleScanGet(
    new NextRequest(`http://localhost/api/scan?ca=${SOL_MINT}`, {
      headers: { 'x-vercel-forwarded-for': '198.51.100.7' },
    }),
    { env: { NODE_ENV: 'production' } }
  );
  const reportRouteRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`, {
      headers: { 'x-vercel-forwarded-for': '198.51.100.7' },
    }),
    { env: { NODE_ENV: 'production' } }
  );
  assert.equal(routeRes.status, 503);
  assert.equal(reportRouteRes.status, 503);
  assert.equal(routeRes.headers.get('cache-control'), 'no-store');
  assert.equal(reportRouteRes.headers.get('cache-control'), 'no-store');
  const txt = await routeRes.text();
  const reportTxt = await reportRouteRes.text();
  assert.equal(txt, reportTxt);
  assert.equal(txt.includes('UPSTASH'), false);
  assert.equal(txt.includes('REDIS'), false);

  // Dev/test mode works without KV
  const devRes = await rateLimit('scan:dev-burst-check-unique', SCAN_BURST_LIMIT, 10, {
    requireDistributedInProduction: true,
    env: { NODE_ENV: 'development' },
  });
  assert.equal(devRes.ok, true);
  assert.equal(devRes.unavailable, undefined);
});

test('Stage 5A [Public-Route-Parity]: GET /api/scan and GET /api/scan/report return identical sanitized Token-2022 risk reports with zero fee/key/raw leakage', async () => {
  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) {
      return jsonRes({
        pairs: [
          {
            chainId: 'solana',
            dexId: 'raydium',
            pairAddress: SOL_PAIR,
            baseToken: { address: SOL_MINT, name: 'FeeTok', symbol: 'FEE' },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
            liquidity: { usd: 350_000 },
            marketCap: 2_000_000,
          },
        ],
      });
    }
    if (s.includes('dexscreener.com/orders')) return jsonRes([]);
    if (s.includes('rugcheck.xyz')) {
      return jsonRes({
        mint: SOL_MINT,
        mintAuthority: null,
        freezeAuthority: null,
        tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
        token_extensions: {
          transferFeeConfig: {
            transferFeeConfigAuthority: FEE_AUTH,
            withdrawWithheldAuthority: FEE_AUTH,
            withheldAmount: '50000',
            olderTransferFee: { epoch: '749', maximumFee: '1000', transferFeeBasisPoints: 500 },
            newerTransferFee: { epoch: '750', maximumFee: '1000', transferFeeBasisPoints: 2500 },
          },
        },
        markets: [{ pubkey: SOL_PAIR, totalLiquidity: 350_000, lp: { lpLockedPct: 95 } }],
        topHolders: [{ owner: 'HolderA11111111111111111111111111111111111', pct: 4.5 }],
        insiderNetworks: [],
        risks: [],
      });
    }
    return jsonRes({}, 404);
  };

  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: mockFetch,
    getCurrentEpoch: async () => ({ status: 'ok', data: 750n, fetchedAt: '2026-12-20T12:00:00.000Z' }),
    now: () => 1_766_232_000_000,
  });

  const allow = async () => ({ ok: true, retryAfter: 60 });
  const rLegacy = await handleScanGet(
    new NextRequest(`http://localhost/api/scan?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allow, clientIpFn: () => '127.0.0.1' }
  );
  const rReport = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allow, clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(rLegacy.status, 200);
  assert.equal(rReport.status, 200);
  assert.equal(rLegacy.headers.get('cache-control'), 'no-store');
  assert.equal(rReport.headers.get('cache-control'), 'no-store');

  const bLegacy = await rLegacy.json();
  const bReport = await rReport.json();
  assert.deepEqual(
    { ...bLegacy, cache: { ...bLegacy.cache, hit: false } },
    { ...bReport, cache: { ...bReport.cache, hit: false } }
  );
  assert.equal(bLegacy.assessment.classification, 'HIGH');
  assert.equal(bLegacy.tradingRisks.checks.find((c) => c.id === 'solana_trading_risk')?.summary, 'Significant trading risk detected.');
  const lower = JSON.stringify(bLegacy).toLowerCase();
  for (const needle of ['transferfee', 'token-2022', 'token2022', '25%', 'feeauthsecret', 'epoch', 'trade_tax_anomaly', 'scan:v1:', '"risks":', 'riskevidence', 'buytaxpct', 'selltaxpct']) {
    assert.equal(lower.includes(needle), false, `GET /api/scan leaked "${needle}"`);
  }
});

test('Scanner Solana Regression: 512 KB cap, summary schema limitations, timeout/unavailable handling, and zero false-safe scoring', async () => {
  const mkPairMock = async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) {
      return jsonRes({
        pairs: [
          {
            chainId: 'solana',
            dexId: 'raydium',
            pairAddress: SOL_PAIR,
            baseToken: { address: SOL_MINT, name: 'SolTok', symbol: 'STOK' },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
            liquidity: { usd: 250_000 },
            marketCap: 1_500_000,
          },
        ],
      });
    }
    if (s.includes('dexscreener.com/orders')) return jsonRes([]);
    return null;
  };

  // 1. Below 512 KB succeeds with complete observations
  const underRes = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        mintAuthority: null,
        freezeAuthority: null,
        risks: [],
      }),
  });
  assert.equal(underRes.status, 'ok');
  assert.equal(underRes.data.reportSource, 'full_report');

  // 2. Above MAX_RUGCHECK_STREAM_BYTES (6 MB) enforces cap cleanly; when fallback is also unavailable, scores UNVERIFIED
  const overPad = 'x'.repeat(MAX_RUGCHECK_STREAM_BYTES + 1024);
  let overFetchCalls = 0;
  let fallbackCalls = 0;
  const overSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const m = await mkPairMock(url);
      if (m) return m;
      if (String(url).includes('gopluslabs.io')) {
        fallbackCalls += 1;
        return new Response('unavailable', { status: 503 });
      }
      overFetchCalls += 1;
      return jsonRes({ mint: SOL_MINT, pad: overPad });
    },
  });
  const overReport = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`),
    { scannerService: overSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }), clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(overReport.status, 200);
  const overBody = await overReport.json();
  assert.equal(overFetchCalls, 1);
  assert.equal(fallbackCalls, 1);
  assert.equal(overBody.assessment.classification, 'UNVERIFIED');
  assert.equal(overBody.assessment.score, null);
  assert.equal(overBody.assessment.confidence, 'LOW');
  assert.equal(overBody.assessment.completeness, 'partial');

  // 3. Valid summary payload omits authorities/holders/markets/transferFee; invalid summary rejected
  const validSummary = rugCheckSummarySchema.safeParse({
    tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    tokenType: '',
    risks: [],
    score: 1,
    score_normalised: 1,
    lpLockedPct: 100,
  });
  assert.equal(validSummary.success, true);
  assert.equal('mintAuthority' in validSummary.data, false);
  assert.equal('freezeAuthority' in validSummary.data, false);
  assert.equal('topHolders' in validSummary.data, false);
  assert.equal('markets' in validSummary.data, false);
  assert.equal(rugCheckSummarySchema.safeParse({ risks: 'bad', score: 'NaN' }).success, false);

  // 4. Provider timeout and 503 unavailable produce UNVERIFIED with no false-safe score
  for (const mode of ['timeout', 'unavailable']) {
    const svc = createScannerService({
      store: createMemoryScannerCacheStore(),
      cooldowns: new Map(),
      fetch: async (url) => {
        const m = await mkPairMock(url);
        if (m) return m;
        if (mode === 'timeout') {
          const e = new Error('aborted');
          e.name = 'AbortError';
          throw e;
        }
        return new Response('unavailable', { status: 503 });
      },
    });
    const res = await handleScanReportGet(
      new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`),
      { scannerService: svc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }), clientIpFn: () => '127.0.0.1' }
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.assessment.classification, 'UNVERIFIED');
    assert.equal(body.assessment.score, null);
    assert.equal(body.assessment.confidence, 'LOW');
    assert.equal(body.assessment.completeness, 'partial');
  }

  // 5. Complete missing-risks full report cannot yield false-safe LOW RISK score
  const missingRiskSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const m = await mkPairMock(url);
      if (m) return m;
      return jsonRes({
        mint: SOL_MINT,
        mintAuthority: null,
        freezeAuthority: null,
      });
    },
  });
  const mrRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`),
    { scannerService: missingRiskSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }), clientIpFn: () => '127.0.0.1' }
  );
  const mrBody = await mrRes.json();
  assert.equal(mrBody.assessment.classification, 'UNVERIFIED');
  assert.equal(mrBody.assessment.score, null);
});
