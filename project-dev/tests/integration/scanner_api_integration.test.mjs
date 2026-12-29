import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { validateScannerInput } from '../../src/lib/scanner/input.ts';
import { createMemoryScannerCacheStore, createScannerService } from '../../src/server/scanner/scan-service.ts';
import { handleScanGet, handleScanReportGet } from '../../src/server/scanner/route-handler.ts';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const EVM_CA = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const EVM_LOWER = EVM_CA.toLowerCase();
const EVM_PAIR = '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640'.toLowerCase();
const SECRET_RUGCHECK_TOKEN = 'secret_rugcheck_bearer_xyz_999';
const SECRET_GOPLUS_TOKEN = 'secret_goplus_bearer_abc_777';

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function makeMockEnv() {
  return {
    NODE_ENV: 'test',
    DEXSCREENER_ENABLED: 'true',
    RUGCHECK_API_KEY: SECRET_RUGCHECK_TOKEN,
    GOPLUS_API_KEY: SECRET_GOPLUS_TOKEN,
  };
}

test('Stage 2 API Integration [1]: Valid Solana, Ethereum, BNB & Base scans aggregate validated observations without scoring', async () => {
  // 1. Solana scan (includes optional orders check)
  let clock = 1_000_000;
  let capturedAuthHeaders = [];
  const solService = createScannerService({
    env: makeMockEnv(),
    now: () => clock,
    cooldowns: new Map(),
    store: createMemoryScannerCacheStore(() => clock),
    fetch: async (url, init) => {
      const s = String(url);
      if (init?.headers?.Authorization) capturedAuthHeaders.push(init.headers.Authorization);
      if (s.includes('/latest/dex/tokens/')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              url: `https://dexscreener.com/solana/${SOL_PAIR}`,
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, name: 'Wrapped SOL', symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '145.25',
              liquidity: { usd: 8500000 },
              marketCap: 65000000,
              volume: { h24: 12000000 },
            },
          ],
        });
      }
      if (s.includes('api.rugcheck.xyz')) {
        return jsonRes({
          mint: SOL_MINT,
          mintAuthority: null,
          freezeAuthority: null,
          creator: null,
          totalHolders: 120000,
          topHolders: [{ owner: 'Holder11111111111111111111111111111111111', pct: 4.2 }],
          markets: [{ marketType: 'raydium', lp: { lpLockedPct: 98.5 } }],
          insiderNetworks: [],
          risks: [],
        });
      }
      if (s.includes('/orders/v1/')) {
        return jsonRes([{ type: 'tokenProfile', status: 'approved', paymentTimestamp: 1710000000000 }]);
      }
      throw new Error(`Unexpected URL: ${s}`);
    },
  });

  // Direct Stage 2 internal service observation contract remains intact for backend tests
  const solParsed = validateScannerInput(SOL_MINT);
  assert.equal(solParsed.ok, true);
  const internalSol = await solService.scan(solParsed.parsed);
  assert.equal(internalSol.httpStatus, 200);
  assert.equal(internalSol.body.chain, 'SOLANA');
  assert.equal(internalSol.body.security.provider, 'rugcheck');
  assert.equal(internalSol.body.security.outcome.status, 'ok');
  assert.equal(internalSol.body.security.outcome.data.creatorHoldingPct, null);
  assert.equal(internalSol.body.paidStatus.data.hasApprovedOrder, true);
  assert.equal('score' in internalSol.body, false);
  assert.equal('riskBand' in internalSol.body, false);
  assert.deepEqual(capturedAuthHeaders, [`Bearer ${SECRET_RUGCHECK_TOKEN}`]);

  // Public HTTP alias GET /api/scan returns the sanitized public report (never raw observations or cache keys)
  const solRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: solService,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(solRes.status, 200);
  assert.equal(solRes.headers.get('cache-control'), 'no-store');
  const solBody = await solRes.json();
  assert.equal(solBody.chain, 'SOLANA');
  assert.equal('security' in solBody, false);
  assert.equal('paidStatus' in solBody, false);
  assert.equal('key' in solBody.cache, false);
  assert.equal(solBody.liquidity.dexPaidStatus.status, 'paid');
  assert.equal(solBody.holders.creatorConcentrationPct, null);
  assert.ok(solBody.assessment && typeof solBody.assessment.classification === 'string');

  // 2. Ethereum, BNB Chain (BSC), Base explicit scans invoke GoPlus on chainId 1, 56, 8453
  for (const [chainParam, dexSlug, expectedChain, expectedChainId, canonicalQuoteAddr, canonicalQuoteSym] of [
    ['ethereum', 'ethereum', 'ETHEREUM', '1', '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', 'WETH'],
    ['bnb', 'bsc', 'BSC', '56', '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c', 'WBNB'],
    ['base', 'base', 'BASE', '8453', '0x4200000000000000000000000000000000000006', 'WETH'],
  ]) {
    let goPlusUrl = '';
    const evmSvc = createScannerService({
      env: makeMockEnv(),
      now: () => clock,
      cooldowns: new Map(),
      includePaidStatus: false,
      store: createMemoryScannerCacheStore(() => clock),
      fetch: async (url) => {
        const s = String(url);
        if (s.includes('/latest/dex/tokens/')) {
          return jsonRes({
            pairs: [
              {
                chainId: dexSlug,
                dexId: 'uniswap',
                pairAddress: EVM_PAIR,
                baseToken: { address: EVM_LOWER, name: 'TestTok', symbol: 'TEST' },
                quoteToken: { address: canonicalQuoteAddr, symbol: canonicalQuoteSym },
                priceUsd: '1.0',
                liquidity: { usd: 250000 },
              },
            ],
          });
        }
        goPlusUrl = s;
        return jsonRes({
          code: 1,
          result: {
            [EVM_LOWER]: {
              is_honeypot: '0',
              buy_tax: '0.02',
              sell_tax: '',
              is_mintable: '0',
              lp_holders: [{ address: '0xdead', percent: '0.95', is_locked: 1 }],
            },
          },
        });
      },
    });

    // Verify internal Stage 2 EVM GoPlus adapter observation contract directly
    const evmParsed = validateScannerInput(EVM_CA, chainParam);
    assert.equal(evmParsed.ok, true);
    const internalEvm = await evmSvc.scan(evmParsed.parsed);
    assert.equal(internalEvm.httpStatus, 200);
    assert.equal(internalEvm.body.chain, expectedChain);
    assert.ok(goPlusUrl.includes(`/token_security/${expectedChainId}?contract_addresses=${EVM_LOWER}`));
    assert.equal(internalEvm.body.security.outcome.data.isHoneypot, false);
    assert.equal(internalEvm.body.security.outcome.data.buyTaxPct, 2);
    assert.equal(internalEvm.body.security.outcome.data.sellTaxPct, null, 'Empty sell_tax must remain null');
    assert.equal(internalEvm.body.security.outcome.data.lpLockedPct, 95);

    // Public GET /api/scan returns equivalent sanitized report without buyTaxPct/sellTaxPct/security
    const res = await handleScanGet(
      new NextRequest(`http://127.0.0.1/api/scan?ca=${EVM_CA}&chain=${chainParam}`),
      {
        scannerService: evmSvc,
        rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
      }
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const body = await res.json();
    assert.equal(body.chain, expectedChain);
    assert.equal('security' in body, false);
    assert.equal(JSON.stringify(body).toLowerCase().includes('buytaxpct'), false);
    assert.equal(JSON.stringify(body).toLowerCase().includes('selltaxpct'), false);
    assert.equal(body.liquidity.lpLockedPct, 95);
  }
});

test('Stage 2 API Integration [2]: Ambiguous EVM skips GoPlus; explicit chain resolves; invalid/unsupported/no-match map cleanly', async () => {
  let goPlusCalled = 0;
  const svc = createScannerService({
    env: makeMockEnv(),
    cooldowns: new Map(),
    includePaidStatus: false,
    store: createMemoryScannerCacheStore(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('api.gopluslabs.io')) {
        goPlusCalled += 1;
        return jsonRes({ code: 1, result: { [EVM_LOWER]: { is_honeypot: '0' } } });
      }
      return jsonRes({
        pairs: [
          {
            chainId: 'ethereum',
            pairAddress: '0x0000000000000000000000000000000000000011',
            baseToken: { address: EVM_LOWER, symbol: 'MULTI' },
            quoteToken: { address: '0x0000000000000000000000000000000000000001', symbol: 'WETH' },
            liquidity: { usd: 100000 },
          },
          {
            chainId: 'base',
            pairAddress: '0x0000000000000000000000000000000000000022',
            baseToken: { address: EVM_LOWER, symbol: 'MULTI' },
            quoteToken: { address: '0x0000000000000000000000000000000000000001', symbol: 'WETH' },
            liquidity: { usd: 200000 },
          },
        ],
      });
    },
  });

  // 1. Ambiguous
  const ambigRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${EVM_CA}`), {
    scannerService: svc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(ambigRes.status, 200);
  assert.equal(ambigRes.headers.get('cache-control'), 'no-store');
  const ambigBody = await ambigRes.json();
  assert.equal(ambigBody.status, 'ambiguous');
  assert.equal(goPlusCalled, 0, 'GoPlus must not run while chain is ambiguous');

  // 2. Explicit chain disambiguates & invokes GoPlus
  const resolvedRes = await handleScanGet(
    new NextRequest(`http://127.0.0.1/api/scan?ca=${EVM_CA}&chain=base`),
    {
      scannerService: svc,
      rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
    }
  );
  assert.equal(resolvedRes.status, 200);
  assert.equal((await resolvedRes.json()).chain, 'BASE');
  assert.equal(goPlusCalled, 1);

  // 3. Invalid inputs & deferred chain URLs -> 400 with no-store
  for (const query of [
    '',
    'ca=bad!',
    `ca=${EVM_CA}&chain=arbitrum`,
    `ca=https://evil.com/solana/${SOL_PAIR}`,
    `ca=http://dexscreener.com/solana/${SOL_PAIR}`,
  ]) {
    const r = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?${query}`), {
      scannerService: svc,
      rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
    });
    assert.equal(r.status, 400, `Query "${query}" must return 400`);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  }

  // 4. Genuine no-match -> 404
  const noMatchSvc = createScannerService({
    cooldowns: new Map(),
    store: createMemoryScannerCacheStore(),
    fetch: async () => jsonRes({ pairs: [] }),
  });
  const missingRes = await handleScanGet(
    new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`),
    {
      scannerService: noMatchSvc,
      rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
    }
  );
  assert.equal(missingRes.status, 404);
  assert.equal(missingRes.headers.get('cache-control'), 'no-store');
});

test('Stage 2 API Integration [3]: Partial security failure, discovery timeout/429, client rate limiting, concurrency & zero secret leakage', async () => {
  // 1. Partial failure (DexScreener ok, RugCheck 500 error) -> 200 partial + never leak API keys
  const partialSvc = createScannerService({
    env: makeMockEnv(),
    cooldowns: new Map(),
    includePaidStatus: false,
    store: createMemoryScannerCacheStore(),
    fetch: async (url) => {
      if (String(url).includes('dexscreener.com')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, name: 'Test', symbol: 'TST' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '0.1',
              liquidity: { usd: 50000 },
            },
          ],
        });
      }
      return new Response(`error token=${SECRET_RUGCHECK_TOKEN}`, { status: 500 });
    },
  });

  const partialRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: partialSvc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(partialRes.status, 200);
  const partialText = await partialRes.text();
  assert.equal(partialText.includes(SECRET_RUGCHECK_TOKEN), false);
  const partialJson = JSON.parse(partialText);
  assert.equal(partialJson.assessment.completeness, 'partial');
  assert.equal(partialJson.assessment.classification, 'UNVERIFIED');
  assert.equal(partialJson.assessment.score, null);
  assert.equal('security' in partialJson, false);
  assert.ok(partialJson.assessment.providerNotice);

  // 2. DexScreener timeout -> 503
  const timeoutSvc = createScannerService({
    cooldowns: new Map(),
    store: createMemoryScannerCacheStore(),
    fetch: async () => {
      const e = new Error('timeout');
      e.name = 'AbortError';
      throw e;
    },
  });
  const timeoutRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: timeoutSvc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(timeoutRes.status, 503);
  assert.equal(timeoutRes.headers.get('cache-control'), 'no-store');

  // 3. DexScreener 429 -> 429 + Retry-After
  const rlSvc = createScannerService({
    cooldowns: new Map(),
    store: createMemoryScannerCacheStore(),
    fetch: async () => new Response('slow down', { status: 429, headers: { 'retry-after': '42' } }),
  });
  const upstreamRlRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: rlSvc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(upstreamRlRes.status, 429);
  assert.equal(upstreamRlRes.headers.get('retry-after'), '42');
  assert.equal(upstreamRlRes.headers.get('cache-control'), 'no-store');

  // 4. Client rate limit -> 429 + Retry-After + no-store
  const clientRlRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: partialSvc,
    rateLimitFn: async () => ({ ok: false, retryAfter: 27 }),
  });
  assert.equal(clientRlRes.status, 429);
  assert.equal(clientRlRes.headers.get('retry-after'), '27');
  assert.equal(clientRlRes.headers.get('cache-control'), 'no-store');

  // 5. Concurrent route requests execute single fan-out
  let fanOutCount = 0;
  const coalescedSvc = createScannerService({
    cooldowns: new Map(),
    includePaidStatus: false,
    store: createMemoryScannerCacheStore(),
    fetch: async (url) => {
      await new Promise((r) => setTimeout(r, 20));
      if (String(url).includes('dexscreener.com')) {
        fanOutCount += 1;
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '145',
              liquidity: { usd: 1000000 },
            },
          ],
        });
      }
      return jsonRes({ mint: SOL_MINT, mintAuthority: null, freezeAuthority: null });
    },
  });

  const parsed = validateScannerInput(SOL_MINT);
  assert.equal(parsed.ok, true);
  const concurrent = await Promise.all(
    Array.from({ length: 4 }, () =>
      handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
        scannerService: coalescedSvc,
        rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
      })
    )
  );
  assert.equal(fanOutCount, 1);
  for (const r of concurrent) assert.equal(r.status, 200);
});

test('Stage 2.2 API Integration [4]: Real rateLimit + trustedClientIp enforces 4/10s burst & 12/60s window across both public routes and blocks x-forwarded-for spoofing', async () => {
  let clock = 2_400_000;
  const svc = createScannerService({
    env: makeMockEnv(),
    now: () => clock,
    cooldowns: new Map(),
    includePaidStatus: false,
    store: createMemoryScannerCacheStore(() => clock),
    fetch: async (url) =>
      String(url).includes('dexscreener.com')
        ? jsonRes({
            pairs: [
              {
                chainId: 'solana',
                pairAddress: SOL_PAIR,
                baseToken: { address: SOL_MINT, symbol: 'SOL' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                priceUsd: '145',
                liquidity: { usd: 1000000 },
              },
            ],
          })
        : jsonRes({ mint: SOL_MINT, mintAuthority: null, freezeAuthority: null }),
  });

  const testIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
  const makeReq = (routePath, spoofSuffix) =>
    new NextRequest(`http://127.0.0.1${routePath}?ca=${SOL_MINT}`, {
      headers: {
        'x-vercel-forwarded-for': testIp,
        'x-forwarded-for': `203.0.113.${spoofSuffix}`,
      },
    });

  // Burst 1: 4 alternating requests across /api/scan and /api/scan/report succeed, 5th returns 429
  for (let i = 1; i <= 4; i += 1) {
    const handler = i % 2 === 1 ? handleScanGet : handleScanReportGet;
    const routePath = i % 2 === 1 ? '/api/scan' : '/api/scan/report';
    const res = await handler(makeReq(routePath, i), { scannerService: svc, now: () => clock });
    assert.equal(res.status, 200, `Burst 1 request ${i}/4 should succeed`);
    assert.equal(res.headers.get('cache-control'), 'no-store');
  }
  const burst5 = await handleScanReportGet(makeReq('/api/scan/report', 99), {
    scannerService: svc,
    now: () => clock,
  });
  assert.equal(burst5.status, 429, '5th request within 10s burst window must return 429');
  assert.ok(Number(burst5.headers.get('retry-after')) > 0);

  // Advance past 10s burst window (still inside same 60s window): bursts 2 and 3 (8 more = 12 total)
  for (let burstIdx = 2; burstIdx <= 3; burstIdx += 1) {
    clock += 11_000;
    for (let j = 1; j <= 4; j += 1) {
      const idx = (burstIdx - 1) * 4 + j;
      const handler = idx % 2 === 1 ? handleScanGet : handleScanReportGet;
      const routePath = idx % 2 === 1 ? '/api/scan' : '/api/scan/report';
      const res = await handler(makeReq(routePath, idx), { scannerService: svc, now: () => clock });
      assert.equal(res.status, 200, `Window request ${idx}/12 should succeed`);
    }
  }

  // Advance past 10s burst window again (still inside same 60s window): 13th request hits 12/60s cap
  clock += 11_000;
  const req13 = await handleScanGet(makeReq('/api/scan', 250), {
    scannerService: svc,
    now: () => clock,
  });
  assert.equal(req13.status, 429, '13th request in 60s window must return 429');
  assert.equal(req13.headers.get('cache-control'), 'no-store');
  const retryAfter = Number(req13.headers.get('retry-after'));
  assert.ok(Number.isFinite(retryAfter) && retryAfter > 0);
});

test('Stage 2.2 API Integration [5]: DexScreener token/pair URLs, pair vs token address isolation, 502 malformed JSON & chunked >512KB stream', async () => {
  const TARGET_PAIR = 'PairAddrTest2222222222222222222222222222222';
  const UNDERLYING_MINT = 'TokenUnderPair22222222222222222222222222222';
  let rugCheckTarget = '';

  const urlSvc = createScannerService({
    env: makeMockEnv(),
    cooldowns: new Map(),
    includePaidStatus: false,
    store: createMemoryScannerCacheStore(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes(`/latest/dex/pairs/solana/${TARGET_PAIR}`)) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: TARGET_PAIR,
              baseToken: { address: UNDERLYING_MINT, symbol: 'PAIRBASE' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '0.5',
              liquidity: { usd: 120000 },
            },
          ],
        });
      }
      if (s.includes(`/latest/dex/tokens/${EVM_LOWER}`)) {
        return jsonRes({
          pairs: [
            {
              chainId: 'base',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_LOWER, symbol: 'BASETOK' },
              quoteToken: { address: '0x0000000000000000000000000000000000000001', symbol: 'WETH' },
              priceUsd: '1.0',
              liquidity: { usd: 300000 },
            },
          ],
        });
      }
      if (s.includes('api.rugcheck.xyz')) {
        rugCheckTarget = s;
        return jsonRes({ mint: UNDERLYING_MINT, mintAuthority: null, freezeAuthority: null });
      }
      return jsonRes({ code: 1, result: { [EVM_LOWER]: { is_honeypot: '0' } } });
    },
  });

  // 1. DexScreener pair URL extracts UNDERLYING_MINT and never passes TARGET_PAIR to RugCheck
  const pairRes = await handleScanGet(
    new NextRequest(
      `http://127.0.0.1/api/scan?ca=${encodeURIComponent(`https://dexscreener.com/solana/${TARGET_PAIR}?t=1`)}`
    ),
    { scannerService: urlSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  assert.equal(pairRes.status, 200);
  assert.equal(pairRes.headers.get('cache-control'), 'no-store');
  const pairBody = await pairRes.json();
  assert.equal(pairBody.canonicalAddress, UNDERLYING_MINT);
  assert.equal(pairBody.resolvedFrom, 'dexscreener_pair_url');
  assert.ok(rugCheckTarget.includes(UNDERLYING_MINT));
  assert.equal(rugCheckTarget.includes(TARGET_PAIR), false);

  // 2. DexScreener explicit token URL resolves BASE
  const tokUrlRes = await handleScanGet(
    new NextRequest(
      `http://127.0.0.1/api/scan?ca=${encodeURIComponent(`https://dexscreener.com/base/tokens/${EVM_CA}`)}`
    ),
    { scannerService: urlSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  assert.equal(tokUrlRes.status, 200);
  assert.equal((await tokUrlRes.json()).chain, 'BASE');

  // 3. Malformed upstream JSON -> 502 with Cache-Control: no-store
  const malformedSvc = createScannerService({
    cooldowns: new Map(),
    store: createMemoryScannerCacheStore(),
    fetch: async () => new Response('{invalid json', { status: 200 }),
  });
  const badJsonRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: malformedSvc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(badJsonRes.status, 502);
  assert.equal(badJsonRes.headers.get('cache-control'), 'no-store');

  // 4. Chunked ReadableStream > 512 KB without Content-Length header -> rejected as 502 malformed_upstream
  const chunkedSvc = createScannerService({
    cooldowns: new Map(),
    store: createMemoryScannerCacheStore(),
    fetch: async () => {
      const encoder = new TextEncoder();
      let sent = 0;
      const stream = new ReadableStream({
        pull(controller) {
          if (sent >= 600 * 1024) {
            controller.close();
            return;
          }
          const chunk = encoder.encode('a'.repeat(64 * 1024));
          sent += chunk.byteLength;
          controller.enqueue(chunk);
        },
      });
      return new Response(stream, { status: 200 }); // intentionally no Content-Length header
    },
  });
  const chunkedRes = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: chunkedSvc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });
  assert.equal(chunkedRes.status, 502);
  assert.equal(chunkedRes.headers.get('cache-control'), 'no-store');
});

test('Stage 2.2b API Integration [6]: Route returns 503 no-store without duplicate fan-out when waiter times out under active distributed lock', async () => {
  let clock = 5_000_000;
  const sharedStore = createMemoryScannerCacheStore(() => clock);
  const lockKey = `lock:report:scan:v1:solana:${SOL_MINT}`;
  assert.equal(await sharedStore.lock(lockKey, 'active-peer-worker', 15), true);

  let upstreamCalls = 0;
  const waiterSvc = createScannerService({
    store: sharedStore,
    now: () => clock,
    lockWaitMs: 3000,
    lockPollMs: 1000,
    includePaidStatus: false,
    cooldowns: new Map(),
    sleep: async (ms) => {
      clock += ms;
    },
    fetch: async () => {
      upstreamCalls += 1;
      return jsonRes({ pairs: [] });
    },
  });

  const res = await handleScanGet(new NextRequest(`http://127.0.0.1/api/scan?ca=${SOL_MINT}`), {
    scannerService: waiterSvc,
    rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
  });

  assert.equal(res.status, 503);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = await res.json();
  assert.equal(body.status, 'provider_unavailable');
  assert.equal(upstreamCalls, 0, 'Timed-out waiter must not trigger upstream calls while peer owns lock');
});
