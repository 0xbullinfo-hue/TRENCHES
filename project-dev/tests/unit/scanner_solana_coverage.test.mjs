import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import {
  MAX_RUGCHECK_RETAINED_BYTES,
  MAX_RUGCHECK_STREAM_BYTES,
  readBoundedRugCheckReport,
} from '@/server/scanner/providers/rugcheck-stream';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import { fetchGoPlusSolanaSecurity } from '@/server/scanner/providers/goplus-solana';
import { handleScanGet, handleScanReportGet } from '@/server/scanner/route-handler';
import {
  createMemoryScannerCacheStore,
  createScannerService,
} from '@/server/scanner/scan-service';

const BONK_MINT = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PRIMARY_PAIR = 'PrimaryPairPool11111111111111111111111111111';
const SECONDARY_POOL_HOLDER = 'MarketPoolAddr000421111111111111111111111111';
const ORDINARY_HOLDER_1 = 'OrdHolderOne11111111111111111111111111111111';
const ORDINARY_HOLDER_2 = 'OrdHolderTwo22222222222222222222222222222222';
const CREATOR_ADDR = 'CreatorAddr111111111111111111111111111111111';

const FORBIDDEN_PUBLIC_NEEDLES = [
  'transferfee',
  'token-2022',
  'token2022',
  'epoch',
  'trade_tax_anomaly',
  'scan:v1:',
  '"risks":',
  'riskevidence',
  'buytaxpct',
  'selltaxpct',
  'reportsource',
];

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function allowRateLimit() {
  return Promise.resolve({ ok: true, retryAfter: 60 });
}

function dexPairsResponse(liquidityUsd = 350_000) {
  return jsonRes({
    pairs: [
      {
        chainId: 'solana',
        dexId: 'raydium',
        pairAddress: PRIMARY_PAIR,
        baseToken: { address: BONK_MINT, name: 'Bonk', symbol: 'BONK' },
        quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
        priceUsd: '0.00002',
        liquidity: { usd: liquidityUsd },
        marketCap: 1_200_000_000,
        volume: { h24: 15_000_000 },
        pairCreatedAt: 1_700_000_000_000,
      },
    ],
  });
}

function buildLargeRugCheckPayload({
  marketCount = 1100,
  knownAccountCount = 2100,
  primaryLiquidity = 350_000,
  topHolders,
} = {}) {
  const markets = [];
  for (let i = 0; i < marketCount; i++) {
    const isSecondaryHolderPool = i === 42;
    const isPrimary = i === 950;
    const pubkey = isPrimary
      ? PRIMARY_PAIR
      : isSecondaryHolderPool
        ? SECONDARY_POOL_HOLDER
        : `MarketPoolAddr${String(i).padStart(5, '0')}111111111111111111111111`;
    const liq = isPrimary ? primaryLiquidity : 1_000_000 + (marketCount - i) * 100;
    markets.push({
      pubkey,
      marketType: 'raydium',
      totalLiquidity: liq,
      lp: {
        lpLockedPct: isPrimary ? 98.5 : 50,
        usd: liq,
      },
      // Heavy unused sub-objects mimicking live RugCheck payloads
      mintAAccount: { data: 'A'.repeat(240), owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
      mintBAccount: { data: 'B'.repeat(240), owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
      mintLPAccount: { data: 'L'.repeat(240), owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
      liquidityAAccount: { amount: '123456789000', padding: 'P'.repeat(240) },
      liquidityBAccount: { amount: '987654321000', padding: 'Q'.repeat(240) },
    });
  }

  const holders = topHolders ?? [
    // Pool address beyond the top 15 markets MUST still be excluded via streamed marketPubkeys
    { owner: SECONDARY_POOL_HOLDER, pct: 25.0, isLocked: false },
    { owner: ORDINARY_HOLDER_1, pct: 6.5, isLocked: false },
    { owner: ORDINARY_HOLDER_2, pct: 4.0, isLocked: false },
  ];

  const knownAccounts = {};
  knownAccounts[ORDINARY_HOLDER_1] = { name: 'Binance Hot', type: 'CEX' };
  for (let i = 0; i < knownAccountCount; i++) {
    knownAccounts[`KnownAcct${String(i).padStart(5, '0')}1111111111111111111111111111`] = {
      name: `Unused Known Account ${i}`,
      type: 'SYSTEM',
      extra: 'K'.repeat(40),
    };
  }

  return JSON.stringify({
    mint: BONK_MINT,
    tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    creator: CREATOR_ADDR,
    creatorTokens: Array.from({ length: 10 }, (_, i) => ({ mint: `Prev${i}`, pad: 'C'.repeat(300) })),
    topHolders: holders,
    freezeAuthority: null,
    mintAuthority: null,
    risks: [],
    lockers: {},
    markets,
    totalMarketLiquidity: 500_000_000,
    totalHolders: 950_000,
    knownAccounts,
    insiderNetworks: [],
    events: [{ event: 'init', pad: 'E'.repeat(1024) }],
  });
}

function makeChunkedResponse(payloadStr, chunkSize = 64 * 1024) {
  const bytes = new TextEncoder().encode(payloadStr);
  let offset = 0;
  const stream = new ReadableStream({
    pull(ctrl) {
      if (offset >= bytes.byteLength) {
        ctrl.close();
        return;
      }
      ctrl.enqueue(bytes.subarray(offset, Math.min(offset + chunkSize, bytes.byteLength)));
      offset += chunkSize;
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('Solana Coverage [1/7]: Streams >1.5 MB RugCheck payload, retains exact primary pair & filters non-holder knownAccounts & excludes streamed market pubkey holders', async () => {
  const largePayload = buildLargeRugCheckPayload();
  const payloadBytes = Buffer.byteLength(largePayload, 'utf8');
  assert.ok(payloadBytes > 1_500_000, `Expected >1.5 MB fixture, got ${payloadBytes} bytes`);
  assert.ok(payloadBytes < MAX_RUGCHECK_STREAM_BYTES);

  // Verify streaming reader bounds directly
  const streamOut = await readBoundedRugCheckReport(
    makeChunkedResponse(largePayload, 48 * 1024),
    PRIMARY_PAIR
  );
  assert.equal(streamOut.ok, true);
  assert.equal(streamOut.streamed, true);
  assert.ok(streamOut.retainedBytes <= MAX_RUGCHECK_RETAINED_BYTES);
  assert.ok(streamOut.marketPubkeys.size >= 1100);
  assert.equal(streamOut.marketPubkeys.has(SECONDARY_POOL_HOLDER), true);
  assert.equal(streamOut.marketPubkeys.has(PRIMARY_PAIR), true);
  // Only holder addresses remain in knownAccounts
  assert.deepEqual(Object.keys(streamOut.data.knownAccounts), [ORDINARY_HOLDER_1]);
  // Exact primary pair was retained despite having lower liquidity than top 15 markets
  assert.equal(streamOut.data.markets[0].pubkey, PRIMARY_PAIR);
  assert.equal('creatorTokens' in streamOut.data, false);
  assert.equal('events' in streamOut.data, false);

  // Verify end-to-end via handleScanReportGet with ZERO GoPlus fallback calls
  let goplusCalls = 0;
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(350_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) return makeChunkedResponse(largePayload, 64 * 1024);
      if (s.includes('gopluslabs.io')) {
        goplusCalls += 1;
        return jsonRes({}, 500);
      }
      return jsonRes({}, 404);
    },
  });

  const res = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(goplusCalls, 0, 'Streaming RugCheck success must NOT trigger fallback');
  assert.equal(body.assessment.completeness, 'complete');
  assert.equal(body.liquidity.lpScope, 'primary_pool_matched');
  assert.equal(body.liquidity.lpLockedPct, 98.5);
  // Holder 1 was marked CEX (excluded) and SECONDARY_POOL_HOLDER was excluded via streamed marketPubkeys!
  assert.equal(body.holders.top10ConcentrationPct, 4);
  const lower = JSON.stringify(body).toLowerCase();
  for (const needle of FORBIDDEN_PUBLIC_NEEDLES) {
    assert.equal(lower.includes(needle), false, `Leaked forbidden substring: ${needle}`);
  }
});

test('Solana Coverage [2/7]: Valid <512 KB RugCheck uses fast path with zero fallback calls', async () => {
  let goplusCalls = 0;
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(200_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) {
        return jsonRes({
          mint: BONK_MINT,
          tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          mintAuthority: null,
          freezeAuthority: null,
          totalHolders: 12000,
          markets: [{ pubkey: PRIMARY_PAIR, totalLiquidity: 200_000, lp: { lpLockedPct: 90 } }],
          topHolders: [{ owner: ORDINARY_HOLDER_2, pct: 5.5 }],
          insiderNetworks: [],
          risks: [],
        });
      }
      if (s.includes('gopluslabs.io')) {
        goplusCalls += 1;
        return jsonRes({}, 500);
      }
      return jsonRes({}, 404);
    },
  });

  const res = await handleScanGet(
    new NextRequest(`http://localhost/api/scan?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(goplusCalls, 0);
  assert.equal(body.assessment.completeness, 'complete');
  assert.equal(body.liquidity.lpLockedPct, 90);
});

test('Solana Coverage [3/7]: Hostile >6 MB RugCheck stream cancels early, falls back to GoPlus Solana, and dual failure returns UNVERIFIED', async () => {
  let pulledChunks = 0;
  let streamCanceled = false;
  let goplusCalls = 0;

  const makeHostileStream = () => {
    const enc = new TextEncoder();
    const s = new ReadableStream({
      pull(ctrl) {
        pulledChunks += 1;
        const prefix = pulledChunks === 1 ? '{"mint":"' + BONK_MINT + '","pad":"' : '';
        ctrl.enqueue(enc.encode(prefix + 'a'.repeat(512 * 1024)));
      },
      cancel() {
        streamCanceled = true;
      },
    });
    return new Response(s, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  // Case A: RugCheck >6 MB -> early cancel -> GoPlus Solana fallback succeeds (partial, uncached)
  const fallbackSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(250_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) return makeHostileStream();
      if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
        goplusCalls += 1;
        return jsonRes({
          code: 1,
          message: 'OK',
          result: {
            [BONK_MINT]: {
              mintable: { status: '0', authority: [] },
              freezable: { status: '0', authority: [] },
              holder_count: '550000',
              creators: [{ address: CREATOR_ADDR, malicious_address: 0 }],
              dex: [{ id: PRIMARY_PAIR, dex_name: 'raydium', tvl: '250000', burn_percent: '92.5' }],
              holders: [
                { account: PRIMARY_PAIR, percent: '0.30', is_locked: 0, tag: '' },
                { account: ORDINARY_HOLDER_2, percent: '0.08', is_locked: 0, tag: '' },
              ],
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });

  const fbRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: fallbackSvc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(fbRes.status, 200);
  const fbBody = await fbRes.json();
  assert.equal(streamCanceled, true, 'Hostile >6 MB stream must be canceled immediately');
  assert.ok(pulledChunks <= 14, `Expected early cancel around 6 MB; pulled ${pulledChunks} chunks`);
  assert.equal(goplusCalls, 1);
  assert.equal(fbBody.assessment.completeness, 'partial');
  assert.match(fbBody.assessment.providerNotice, /backup security source/i);
  assert.equal(fbBody.liquidity.lpLockedPct, 92.5);
  assert.equal(fbBody.holders.totalHolders, 550000);
  // GoPlus ratio 0.08 -> 8% (PRIMARY_PAIR excluded via dex[].id)
  assert.equal(fbBody.holders.top10ConcentrationPct, 8);
  const lower = JSON.stringify(fbBody).toLowerCase();
  for (const needle of FORBIDDEN_PUBLIC_NEEDLES) {
    assert.equal(lower.includes(needle), false, `Fallback report leaked forbidden token: ${needle}`);
  }

  // Case B: RugCheck >6 MB AND GoPlus Solana 503 -> UNVERIFIED, score: null, preserves primary oversized notice
  const dualFailSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(250_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) {
        return new Response('x'.repeat(MAX_RUGCHECK_STREAM_BYTES + 1), {
          status: 200,
          headers: { 'content-length': String(MAX_RUGCHECK_STREAM_BYTES + 1) },
        });
      }
      if (s.includes('gopluslabs.io')) return new Response('down', { status: 503 });
      return jsonRes({}, 404);
    },
  });
  const dfRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: dualFailSvc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const dfBody = await dfRes.json();
  assert.equal(dfBody.assessment.classification, 'UNVERIFIED');
  assert.equal(dfBody.assessment.score, null);
  assert.equal(dfBody.assessment.completeness, 'partial');
  assert.match(dfBody.assessment.providerNotice, /512 KB/);
});

test('Solana Coverage [4/7]: RugCheck timeout falls back to GoPlus Solana, remains uncached, and recovers full report on retry', async () => {
  let rugcheckAttempt = 0;
  let goplusCalls = 0;
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(300_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) {
        rugcheckAttempt += 1;
        if (rugcheckAttempt === 1) {
          const e = new Error('aborted');
          e.name = 'AbortError';
          throw e;
        }
        return jsonRes({
          mint: BONK_MINT,
          tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
          mintAuthority: null,
          freezeAuthority: null,
          markets: [{ pubkey: PRIMARY_PAIR, totalLiquidity: 300_000, lp: { lpLockedPct: 99 } }],
          topHolders: [{ owner: ORDINARY_HOLDER_2, pct: 3.5 }],
          insiderNetworks: [],
          risks: [],
        });
      }
      if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
        goplusCalls += 1;
        return jsonRes({
          code: 1,
          result: {
            [BONK_MINT]: {
              mintable: { status: '0' },
              freezable: { status: '0' },
              holder_count: '100000',
              dex: [{ id: PRIMARY_PAIR, dex_name: 'raydium', tvl: '300000', burn_percent: null }],
              holders: [{ account: ORDINARY_HOLDER_2, percent: '0.035', is_locked: 0 }],
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });

  // 1st request: RugCheck times out -> GoPlus Solana fallback (partial, uncached)
  const r1 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b1 = await r1.json();
  assert.equal(goplusCalls, 1);
  assert.equal(b1.assessment.completeness, 'partial');
  assert.equal(b1.cache.hit, false);
  // Missing burn_percent must stay null, never fabricated as 0
  assert.equal(b1.liquidity.lpLockedPct, null);

  // 2nd request: NOT poisoned by cached fallback -> retries RugCheck and recovers full report
  const r2 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b2 = await r2.json();
  assert.equal(rugcheckAttempt, 2);
  assert.equal(goplusCalls, 1);
  assert.equal(b2.assessment.completeness, 'complete');
  assert.equal(b2.liquidity.lpLockedPct, 99);
});

test('Solana Coverage [5/7]: RugCheck 503/429 + GoPlus Solana 4029/503 returns UNVERIFIED with zero false-safe score', async () => {
  for (const rcStatus of [503, 429]) {
    const svc = createScannerService({
      store: createMemoryScannerCacheStore(),
      cooldowns: new Map(),
      fetch: async (url) => {
        const s = String(url);
        if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(300_000);
        if (s.includes('dexscreener.com/orders')) return jsonRes([]);
        if (s.includes('rugcheck.xyz')) {
          return new Response('err', {
            status: rcStatus,
            headers: rcStatus === 429 ? { 'retry-after': '15' } : {},
          });
        }
        if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
          return jsonRes({ code: 4029, message: 'too many requests', result: {} });
        }
        return jsonRes({}, 404);
      },
    });

    const res = await handleScanReportGet(
      new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
      { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
    );
    const body = await res.json();
    assert.equal(body.assessment.classification, 'UNVERIFIED');
    assert.equal(body.assessment.score, null);
    assert.equal(body.assessment.completeness, 'partial');
    assert.equal(body.assessment.confidence, 'LOW');
  }
});

test('Solana Coverage [6/7]: Missing GoPlus Solana fields stay null/UNAVAILABLE (never fabricated 0% or false)', async () => {
  const out = await fetchGoPlusSolanaSecurity('SOLANA', BONK_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: PRIMARY_PAIR,
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [BONK_MINT]: {
            // mintable, freezable, holders, dex, creators all omitted
          },
        },
      }),
  });
  assert.equal(out.status, 'ok');
  assert.equal(out.data.reportSource, 'goplus_solana_fallback');
  assert.equal(out.data.mintAuthorityPresent, null);
  assert.equal(out.data.freezeAuthorityPresent, null);
  assert.equal(out.data.topHoldersPct, null);
  assert.equal(out.data.lpLockedPct, null);
  assert.equal(out.data.totalHolders, null);
  assert.equal(out.data.insiderNetworksDetected, null);
  assert.equal(out.data.bundlerHolderCount, null);
  assert.equal(out.data.riskEvidence.state, 'missing');
  assert.equal(out.data.transferFeeState, 'unavailable');
});

test('Solana Coverage [7/7]: Contradictory DexScreener vs GoPlus Solana liquidity reports discrepancy_detected', async () => {
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      // DexScreener claims $500,000 liquidity
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(500_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) return new Response('down', { status: 503 });
      // GoPlus Solana reports $50,000 TVL for exact same primary pool (10x contradiction!)
      if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
        return jsonRes({
          code: 1,
          result: {
            [BONK_MINT]: {
              mintable: { status: '0' },
              freezable: { status: '0' },
              holder_count: '20000',
              dex: [{ id: PRIMARY_PAIR, dex_name: 'raydium', tvl: '50000', burn_percent: '80' }],
              holders: [{ account: ORDINARY_HOLDER_2, percent: '0.05', is_locked: 0 }],
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });

  const res = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const body = await res.json();
  assert.equal(body.liquidity.poolConsistency, 'discrepancy_detected');
  assert.equal(body.assessment.classification, 'UNVERIFIED');
});

test('Solana Coverage [8/10]: GoPlus Solana fallback extracts live Token-2022 transfer_fee safely, catches punitive >=50% fee, and keeps empty {} UNAVAILABLE', async () => {
  const BERN_MINT = 'CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo';
  // 1. Live-shaped BERN 2.69% fee (fee_rate: "0.0269") -> internal enabled 2.69%, public Elevated Risk (no fee% leaked)
  const bernOut = await fetchGoPlusSolanaSecurity('SOLANA', BERN_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: PRIMARY_PAIR,
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [BERN_MINT]: {
            mintable: { status: '0', authority: [] },
            freezable: { status: '0', authority: [] },
            holder_count: '25000',
            transfer_fee: {
              current_fee_rate: { fee_rate: '0.0269', maximum_fee: '3906250000000000000' },
              scheduled_fee_rate: [{ epoch: '624', fee_rate: '0.042', maximum_fee: '3906250000000000000' }],
            },
            transfer_fee_upgradable: {
              authority: [{ address: CREATOR_ADDR, malicious_address: 0 }],
              status: '1',
            },
            dex: [{ id: PRIMARY_PAIR, dex_name: 'raydium', tvl: '180000', burn_percent: '50' }],
            holders: [{ account: ORDINARY_HOLDER_2, percent: '0.05', is_locked: 0 }],
          },
        },
      }),
  });
  assert.equal(bernOut.status, 'ok');
  assert.equal(bernOut.data.transferFeeState, 'enabled');
  assert.equal(bernOut.data.transferFeePct, 2.69);
  assert.equal(bernOut.data.transferFeeMaxFee, '3906250000000000000');
  assert.equal(bernOut.data.transferFeeAuthorityMutable, true);

  // Public report through fallback keeps score/classification truthful without leaking transfer-fee details
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(180_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) return new Response('down', { status: 503 });
      if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
        return jsonRes({
          code: 1,
          result: {
            [BONK_MINT]: {
              mintable: { status: '0', authority: [] },
              freezable: { status: '0', authority: [] },
              holder_count: '25000',
              transfer_fee: {
                current_fee_rate: { fee_rate: '0.65', maximum_fee: '5000000' },
              },
              transfer_fee_upgradable: { status: '1', authority: [{ address: CREATOR_ADDR }] },
              dex: [{ id: PRIMARY_PAIR, dex_name: 'raydium', tvl: '350000', burn_percent: '95' }],
              holders: [{ account: ORDINARY_HOLDER_2, percent: '0.04', is_locked: 0 }],
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });
  const scamRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const scamBody = await scamRes.json();
  assert.equal(scamBody.assessment.classification, 'CRITICAL');
  assert.equal(scamBody.assessment.classificationStatus, 'CRITICAL_OVERRIDE');
  assert.ok(scamBody.assessment.score !== null && scamBody.assessment.score <= 35);
  assert.ok(scamBody.assessment.criticalAlerts.length >= 1);
  const ind = scamBody.tradingRisks.indicators.find((i) => i.id === 'trading_execution_risk');
  assert.equal(ind?.status, 'FAIL');
  assert.equal(ind?.value, 'Critical Risk');
  const lower = JSON.stringify(scamBody).toLowerCase();
  for (const needle of FORBIDDEN_PUBLIC_NEEDLES) {
    assert.equal(lower.includes(needle), false, `Fallback punitive report leaked forbidden token: ${needle}`);
  }

  // Empty {} transfer_fee & malformed >1 fee_rate never fabricate 0%
  const emptyTf = await fetchGoPlusSolanaSecurity('SOLANA', BONK_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [BONK_MINT]: {
            transfer_fee: {},
            transfer_fee_upgradable: { authority: [], status: '0' },
          },
        },
      }),
  });
  assert.equal(emptyTf.status, 'ok');
  assert.equal(emptyTf.data.transferFeeState, 'unavailable');
  assert.equal(emptyTf.data.transferFeePct, null);

  const badTf = await fetchGoPlusSolanaSecurity('SOLANA', BONK_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [BONK_MINT]: {
            transfer_fee: { current_fee_rate: { fee_rate: '2.5', maximum_fee: '100' } },
          },
        },
      }),
  });
  assert.equal(badTf.status, 'ok');
  assert.equal(badTf.data.transferFeeState, 'malformed');
  assert.equal(badTf.data.transferFeePct, null);
});

test('Solana Coverage [9/10]: GoPlus Solana HTTP 200 code 4029 records cooldown, skips upstream while active, and recovers cleanly', async () => {
  let now = 100_000_000;
  const cooldowns = new Map();
  let gpFetchCalls = 0;

  // 1st call returns HTTP 200 code: 4029 -> records cooldown for 'goplus_solana'
  const r1 = await fetchGoPlusSolanaSecurity('SOLANA', BONK_MINT, {
    now: () => now,
    cooldowns,
    fetch: async () => {
      gpFetchCalls += 1;
      return jsonRes({ code: 4029, message: 'too many requests' });
    },
  });
  assert.equal(r1.status, 'rate_limited');
  assert.equal(r1.retryAfter, 60);
  assert.equal(gpFetchCalls, 1);

  // 2nd call during 60s cooldown MUST skip upstream fetch cleanly
  now += 20_000;
  const r2 = await fetchGoPlusSolanaSecurity('SOLANA', BONK_MINT, {
    now: () => now,
    cooldowns,
    fetch: async () => {
      gpFetchCalls += 1;
      return jsonRes({ code: 1, result: { [BONK_MINT]: {} } });
    },
  });
  assert.equal(r2.status, 'rate_limited');
  assert.equal(r2.retryAfter, 40);
  assert.equal(gpFetchCalls, 0 + 1, 'Expected upstream GoPlus fetch skipped during active cooldown');

  // After 60s expiry, recovers automatically and hits upstream again
  now += 41_000;
  const r3 = await fetchGoPlusSolanaSecurity('SOLANA', BONK_MINT, {
    now: () => now,
    cooldowns,
    fetch: async () => {
      gpFetchCalls += 1;
      return jsonRes({
        code: 1,
        result: { [BONK_MINT]: { mintable: { status: '0' }, freezable: { status: '0' } } },
      });
    },
  });
  assert.equal(r3.status, 'ok');
  assert.equal(r3.data.mintAuthorityPresent, false);
  assert.equal(gpFetchCalls, 2);
});

test('Solana Coverage [10/10]: RugCheck cooldown triggers GoPlus fallback, then full streaming RugCheck recovers after cooldown expiry', async () => {
  let now = 200_000_000;
  const largePayload = buildLargeRugCheckPayload();
  let rcCalls = 0;
  let gpCalls = 0;

  const svc = createScannerService({
    store: createMemoryScannerCacheStore(() => now),
    now: () => now,
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) return dexPairsResponse(350_000);
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) {
        rcCalls += 1;
        if (rcCalls === 1) {
          return new Response('slow', { status: 429, headers: { 'retry-after': '20' } });
        }
        return makeChunkedResponse(largePayload, 64 * 1024);
      }
      if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
        gpCalls += 1;
        return jsonRes({
          code: 1,
          result: {
            [BONK_MINT]: {
              mintable: { status: '0' },
              freezable: { status: '0' },
              holder_count: '950000',
              dex: [{ id: PRIMARY_PAIR, dex_name: 'raydium', tvl: '350000', burn_percent: '98.5' }],
              holders: [{ account: ORDINARY_HOLDER_2, percent: '0.04', is_locked: 0 }],
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });

  // Req 1: RugCheck 429 (20s cooldown) -> GoPlus fallback (partial, uncached)
  const res1 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b1 = await res1.json();
  assert.equal(b1.assessment.completeness, 'partial');
  assert.equal(rcCalls, 1);
  assert.equal(gpCalls, 1);

  // Req 2 (+5s): RugCheck still in cooldown -> skipped cleanly (rcCalls stays 1!), GoPlus serves fallback
  now += 5_000;
  const res2 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b2 = await res2.json();
  assert.equal(b2.assessment.completeness, 'partial');
  assert.equal(rcCalls, 1, 'RugCheck HTTP call must be skipped while cooldown is active');
  assert.equal(gpCalls, 2);

  // Req 3 (+20s): RugCheck cooldown expired -> recovers complete streamed 1.5MB+ report without calling GoPlus
  now += 20_000;
  const res3 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(BONK_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b3 = await res3.json();
  assert.equal(b3.assessment.completeness, 'complete');
  assert.equal(b3.assessment.providerNotice, null);
  assert.equal(rcCalls, 2);
  assert.equal(gpCalls, 2);
});
