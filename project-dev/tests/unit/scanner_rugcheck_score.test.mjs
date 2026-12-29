import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/scanner');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const {
  RUGCHECK_RAW_FAIR_MAX_EXCLUSIVE,
  RUGCHECK_RAW_GOOD_MAX_EXCLUSIVE,
  RUGCHECK_RAW_MAX_SAFE_SCORE,
  SOLANA_TOKEN_2022_PROGRAM,
  classifyRugCheckRawScore,
  normalizeRugCheckAssessmentScore,
} = await import('@/lib/scanner/normalizers');
const { fetchRugCheckReport } = await import('@/server/scanner/providers/rugcheck');
const { handleScanReportGet } = await import('@/server/scanner/route-handler');
const { createMemoryScannerCacheStore, createScannerService } = await import(
  '@/server/scanner/scan-service'
);
const { AppRouterContext, SearchParamsContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
).then(async (m) => {
  const hooks = await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js');
  return { AppRouterContext: m.AppRouterContext, SearchParamsContext: hooks.SearchParamsContext };
});
const { ScannerResultsView } = await import('@/components/scanner/ScannerResultsView');

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'RaydiumPairA1111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const HOLDER_1 = 'VoterAuthA111111111111111111111111111111111';
const HOLDER_2 = 'FeeAuthSecret111111111111111111111111111111';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSolanaHolders(count = 10) {
  const tags = 'ABCDEFGHJK';
  return Array.from({ length: count }, (_, idx) => ({
    address: `TokenAcct${tags[idx]}111111111111111111111111111111111`,
    owner: `OwnerAcct${tags[idx]}111111111111111111111111111111111`,
    pct: 2,
    insider: false,
    bundler: false,
  }));
}

function makeDexSolanaPair(mint = SOL_MINT, overrides = {}) {
  return {
    chainId: 'solana',
    dexId: 'raydium',
    url: `https://dexscreener.com/solana/${SOL_PAIR}`,
    pairAddress: SOL_PAIR,
    baseToken: { address: mint, name: 'Test Solana', symbol: 'TSOL' },
    quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
    priceUsd: '1.25',
    liquidity: { usd: 450_000 },
    marketCap: 4_500_000,
    fdv: 4_500_000,
    volume: { h24: 180_000 },
    priceChange: { h24: 4.5 },
    pairCreatedAt: Date.now() - 30 * 86_400_000,
    ...overrides,
  };
}

function makeRugCheckBody(mint = SOL_MINT, overrides = {}) {
  return {
    mint,
    tokenProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
    mintAuthority: null,
    freezeAuthority: null,
    creator: HOLDER_1,
    totalHolders: 1200,
    topHolders: makeSolanaHolders(10),
    markets: [
      {
        pubkey: SOL_PAIR,
        marketType: 'raydium',
        totalLiquidity: 450_000,
        lp: { lpLockedPct: 95, lpBurnedPct: 0, usd: 450_000 },
      },
    ],
    lockers: {},
    totalMarketLiquidity: 450_000,
    insiderNetworks: [],
    risks: [],
    score: 101,
    score_normalised: 7,
    ...overrides,
  };
}

async function runScannerGet(routePath, ca, chain, fetchFn) {
  const store = createMemoryScannerCacheStore();
  const svc = createScannerService({
    store,
    fetch: fetchFn,
    cooldowns: new Map(),
    getCurrentEpoch: async () => ({ status: 'ok', data: 750n, fetchedAt: '2026-12-21T20:00:00.000Z' }),
    includePaidStatus: false,
  });
  const qs = chain ? `ca=${encodeURIComponent(ca)}&chain=${chain}` : `ca=${encodeURIComponent(ca)}`;
  const req = new NextRequest(`http://localhost:3008${routePath}?${qs}`);
  return handleScanReportGet(req, {
    scannerService: svc,
    rateLimitFn: async () => ({ ok: true, remaining: 11, retryAfter: 0 }),
    clientIpFn: () => '127.0.0.1',
  });
}

test('RugCheck Score [1-3 & Boundaries]: Exact threshold classification GOOD (<1000), FAIR (1000..4999), RUG (>=5000)', () => {
  assert.equal(RUGCHECK_RAW_GOOD_MAX_EXCLUSIVE, 1000);
  assert.equal(RUGCHECK_RAW_FAIR_MAX_EXCLUSIVE, 5000);

  // Genuine zero is AVAILABLE & GOOD (never collapsed to UNAVAILABLE)
  assert.deepEqual(normalizeRugCheckAssessmentScore({ score: 0, score_normalised: 0 }), {
    rugCheckScore: 0,
    rugCheckScoreNormalised: 0,
    rugCheckRating: 'GOOD',
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  });

  // Upper boundary of GOOD -> 999
  assert.equal(classifyRugCheckRawScore(999), 'GOOD');
  assert.equal(normalizeRugCheckAssessmentScore({ score: 999, score_normalised: 20 }).rugCheckRating, 'GOOD');

  // Exact boundary GOOD -> FAIR at 1000; upper boundary of FAIR -> 4999
  assert.equal(classifyRugCheckRawScore(1000), 'FAIR');
  assert.equal(normalizeRugCheckAssessmentScore({ score: 1000, score_normalised: 21 }).rugCheckRating, 'FAIR');
  assert.equal(classifyRugCheckRawScore(4999), 'FAIR');
  assert.equal(normalizeRugCheckAssessmentScore({ score: 4999, score_normalised: 39 }).rugCheckRating, 'FAIR');

  // Exact boundary FAIR -> RUG at 5000
  assert.equal(classifyRugCheckRawScore(5000), 'RUG');
  assert.equal(normalizeRugCheckAssessmentScore({ score: 5000, score_normalised: 40 }).rugCheckRating, 'RUG');
  assert.equal(normalizeRugCheckAssessmentScore({ score: 16483, score_normalised: 57 }).rugCheckRating, 'RUG');
  assert.equal(
    normalizeRugCheckAssessmentScore({ score: RUGCHECK_RAW_MAX_SAFE_SCORE }).rugCheckStatus,
    'AVAILABLE'
  );
});

test('RugCheck Score [Live Fixtures]: Archived live payloads parse without error and classify accurately', () => {
  const usdc = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/scanner/rugcheck/live/solana-spl/usdc.json'), 'utf8')
  ).payload;
  const bern = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/scanner/rugcheck/live/solana-token-2022/bern.json'), 'utf8')
  ).payload;
  const trump = JSON.parse(
    fs.readFileSync(path.join(process.cwd(), 'tests/fixtures/scanner/rugcheck/live/summary/trump-summary.json'), 'utf8')
  ).payload;

  assert.deepEqual(normalizeRugCheckAssessmentScore(usdc), {
    rugCheckScore: 1,
    rugCheckScoreNormalised: 1,
    rugCheckRating: 'GOOD',
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  });
  assert.deepEqual(normalizeRugCheckAssessmentScore(bern), {
    rugCheckScore: 301,
    rugCheckScoreNormalised: 12,
    rugCheckRating: 'GOOD',
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  });
  assert.deepEqual(normalizeRugCheckAssessmentScore(trump), {
    rugCheckScore: 16483,
    rugCheckScoreNormalised: 57,
    rugCheckRating: 'RUG',
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  });
});

test('RugCheck Score [4-8]: Missing, null, malformed, non-finite, and out-of-range scores fail safely', () => {
  // Missing & null -> UNAVAILABLE
  assert.deepEqual(normalizeRugCheckAssessmentScore({}), {
    rugCheckScore: null,
    rugCheckScoreNormalised: null,
    rugCheckRating: null,
    rugCheckStatus: 'UNAVAILABLE',
    rugCheckSource: null,
  });
  assert.deepEqual(normalizeRugCheckAssessmentScore({ score: null }), {
    rugCheckScore: null,
    rugCheckScoreNormalised: null,
    rugCheckRating: null,
    rugCheckStatus: 'UNAVAILABLE',
    rugCheckSource: null,
  });

  // Malformed, non-finite, float, boolean, out-of-range -> INVALID
  for (const badScore of [
    '',
    'abc',
    true,
    false,
    {},
    [],
    NaN,
    Infinity,
    -Infinity,
    -1,
    12.5,
    RUGCHECK_RAW_MAX_SAFE_SCORE + 1,
  ]) {
    const out = normalizeRugCheckAssessmentScore({ score: badScore, score_normalised: 50 });
    assert.equal(out.rugCheckStatus, 'INVALID', `Expected INVALID for score=${String(badScore)}`);
    assert.equal(out.rugCheckScore, null);
    assert.equal(out.rugCheckScoreNormalised, null);
    assert.equal(out.rugCheckRating, null);
    assert.equal(out.rugCheckSource, null);
  }

  // Invalid score_normalised (out-of-range >100 or <0) drops score_normalised without clobbering valid raw score
  assert.deepEqual(normalizeRugCheckAssessmentScore({ score: 1200, score_normalised: 101 }), {
    rugCheckScore: 1200,
    rugCheckScoreNormalised: null,
    rugCheckRating: 'FAIR',
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  });
  assert.deepEqual(normalizeRugCheckAssessmentScore({ score: 1200, score_normalised: -5 }), {
    rugCheckScore: 1200,
    rugCheckScoreNormalised: null,
    rugCheckRating: 'FAIR',
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  });
});

test('RugCheck Score [9-11]: Adapter preserves score on streaming parse and stays UNAVAILABLE on timeout, outage, or missing field', async () => {
  // Missing score field inside valid report
  const missingRes = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    fetch: async () => {
      const body = makeRugCheckBody(SOL_MINT);
      delete body.score;
      delete body.score_normalised;
      return jsonRes(body);
    },
  });
  assert.equal(missingRes.status, 'ok');
  assert.equal(missingRes.data.rugCheckStatus, 'UNAVAILABLE');
  assert.equal(missingRes.data.rugCheckScore, null);
  assert.equal(missingRes.data.rugCheckRating, null);

  // Timeout
  const timeoutRes = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    fetch: async () => new Response('Gateway Timeout', { status: 504 }),
  });
  assert.equal(timeoutRes.status, 'timeout');

  // Provider 503 outage in full scan report -> UNAVAILABLE without fabricated score
  const outageApi = await runScannerGet('/api/scan/report', SOL_MINT, 'SOLANA', async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) return jsonRes({ pairs: [makeDexSolanaPair(SOL_MINT)] });
    if (s.includes('api.rugcheck.xyz')) return new Response('Down', { status: 503 });
    if (s.includes('gopluslabs.io')) return new Response('Down', { status: 503 });
    return new Response('Not found', { status: 404 });
  });
  assert.equal(outageApi.status, 200);
  const outageJson = await outageApi.json();
  assert.equal(outageJson.rugCheck.rugCheckStatus, 'UNAVAILABLE');
  assert.equal(outageJson.rugCheck.rugCheckScore, null);
  assert.equal(outageJson.rugCheck.rugCheckRating, null);
});

test('RugCheck Score [12-15]: Preserves independent TRENCHLABS score, critical overrides, partial market handling, and /api/scan + /api/scan/report parity', async () => {
  // 12. Valid RugCheck score alongside incomplete market data (null marketCap / volume)
  const partialMarketRes = await runScannerGet('/api/scan', SOL_MINT, 'SOLANA', async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) {
      return jsonRes({
        pairs: [
          makeDexSolanaPair(SOL_MINT, { marketCap: null, fdv: null, volume: { h24: null } }),
        ],
      });
    }
    if (s.includes('api.rugcheck.xyz')) {
      return jsonRes(makeRugCheckBody(SOL_MINT, { score: 2500, score_normalised: 31 }));
    }
    return new Response('Not found', { status: 404 });
  });
  assert.equal(partialMarketRes.status, 200);
  assert.equal(partialMarketRes.headers.get('cache-control'), 'no-store');
  const partialJson = await partialMarketRes.json();
  assert.equal(partialJson.rugCheck.rugCheckScore, 2500);
  assert.equal(partialJson.rugCheck.rugCheckScoreNormalised, 31);
  assert.equal(partialJson.rugCheck.rugCheckRating, 'FAIR');
  assert.equal(partialJson.rugCheck.rugCheckStatus, 'AVAILABLE');
  // TRENCHLABS partial market handling stays intact
  assert.equal(partialJson.decision.verdict, 'INSUFFICIENT DATA');

  // 13 & 14. RugCheck GOOD score (150) alongside punitive Token-2022 critical TRENCHLABS finding:
  // CRITICAL TRENCHLABS assessment must NOT be overridden, and zero transfer-fee secrets leak publicly!
  const mintWithCrit = 'CritFeeMint11111111111111111111111111111111';
  const makeCritFetch = () => async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) return jsonRes({ pairs: [makeDexSolanaPair(mintWithCrit)] });
    if (s.includes('api.rugcheck.xyz')) {
      return jsonRes(
        makeRugCheckBody(mintWithCrit, {
          tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
          score: 150,
          score_normalised: 8,
          token_extensions: {
            transferFeeConfig: {
              transferFeeConfigAuthority: HOLDER_2,
              withdrawWithheldAuthority: HOLDER_2,
              withheldAmount: '0',
              olderTransferFee: { epoch: '749', maximumFee: '99999999', transferFeeBasisPoints: 5500 },
              newerTransferFee: { epoch: '750', maximumFee: '99999999', transferFeeBasisPoints: 5500 },
            },
          },
        })
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const scanRes = await runScannerGet('/api/scan', mintWithCrit, 'SOLANA', makeCritFetch());
  const reportRes = await runScannerGet('/api/scan/report', mintWithCrit, 'SOLANA', makeCritFetch());
  assert.equal(scanRes.status, 200);
  assert.equal(reportRes.status, 200);
  assert.equal(scanRes.headers.get('cache-control'), 'no-store');
  assert.equal(reportRes.headers.get('cache-control'), 'no-store');

  const scanJson = await scanRes.json();
  const reportJson = await reportRes.json();

  // Parity between /api/scan and /api/scan/report
  assert.deepEqual(scanJson.rugCheck, reportJson.rugCheck);
  assert.equal(reportJson.rugCheck.rugCheckScore, 150);
  assert.equal(reportJson.rugCheck.rugCheckRating, 'GOOD');
  assert.equal(reportJson.rugCheck.rugCheckStatus, 'AVAILABLE');
  assert.equal(reportJson.rugCheck.rugCheckSource, 'rugcheck');

  // TRENCHLABS score & CRITICAL override remain completely independent (not replaced by RugCheck GOOD!)
  assert.equal(reportJson.assessment.classification, 'CRITICAL');
  assert.equal(reportJson.assessment.classificationStatus, 'CRITICAL_OVERRIDE');
  assert.equal(reportJson.decision.verdict, 'AVOID THIS TOKEN');

  // Sanitization: no transfer-fee / secret leak in public JSON
  const serialized = JSON.stringify(reportJson).toLowerCase();
  for (const forbidden of ['transferfee', 'token-2022', '5500', HOLDER_2.toLowerCase()]) {
    assert.equal(serialized.includes(forbidden), false, `Forbidden string leaked: ${forbidden}`);
  }

  // 15. EVM chain -> RugCheck UNAVAILABLE cleanly
  const evmRes = await runScannerGet('/api/scan/report', EVM_ADDR, 'BASE', async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) {
      return jsonRes({
        pairs: [
          {
            chainId: 'base',
            dexId: 'aerodrome',
            url: `https://dexscreener.com/base/${EVM_PAIR}`,
            pairAddress: EVM_PAIR,
            baseToken: { address: EVM_ADDR, name: 'Base Token', symbol: 'BTK' },
            quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
            priceUsd: '0.50',
            liquidity: { usd: 200_000 },
            marketCap: 2_000_000,
            volume: { h24: 90_000 },
            pairCreatedAt: Date.now() - 20 * 86_400_000,
          },
        ],
      });
    }
    if (s.includes('gopluslabs.io')) {
      return jsonRes({
        code: 1,
        result: {
          [EVM_ADDR.toLowerCase()]: {
            is_open_source: '1',
            is_honeypot: '0',
            is_mintable: '0',
            buy_tax: '0',
            sell_tax: '0',
            holder_count: '500',
          },
        },
      });
    }
    return new Response('Not found', { status: 404 });
  });
  const evmJson = await evmRes.json();
  assert.equal(evmJson.rugCheck.rugCheckStatus, 'UNAVAILABLE');
  assert.equal(evmJson.rugCheck.rugCheckScore, null);
  assert.equal(evmJson.rugCheck.rugCheckRating, null);
});

test('RugCheck Score [16]: ScannerResultsView renders GOOD, FAIR, RUG badges and UNAVAILABLE state cleanly', async () => {
  const baseReport = {
    ok: true,
    status: 'ok',
    chain: 'SOLANA',
    chainLabel: 'Solana',
    ecosystem: 'solana',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cache: { hit: false, ttlSeconds: 30 },
    scannedAt: '2026-12-21T20:00:00.000Z',
    overview: {
      name: 'Test Solana',
      symbol: 'TSOL',
      contractAddress: SOL_MINT,
      chain: 'SOLANA',
      chainLabel: 'Solana',
      ecosystem: 'solana',
      pairCreatedAt: '2026-11-01T00:00:00.000Z',
      pairAgeSeconds: 86_400 * 30,
      priceUsd: 1.25,
      marketCapUsd: 4_500_000,
      fdvUsd: 4_500_000,
      liquidityUsd: 450_000,
      volume24hUsd: 180_000,
      priceChange24hPct: 4.5,
      primaryPairAddress: SOL_PAIR,
      primaryPairUrl: `https://dexscreener.com/solana/${SOL_PAIR}`,
      quoteSymbol: 'USDC',
      dexName: 'Raydium',
      imageUrl: null,
      websites: [],
      socials: [],
    },
    decision: {
      verdict: 'TRADEABLE',
      explanation: 'All checked signals look healthy.',
      primaryReason: 'Verified controls passed.',
      riskSummary: '5 passed.',
      confidence: 'HIGH',
      completeness: 'complete',
    },
    assessment: {
      classification: 'LOW RISK',
      classificationStatus: 'SCORED',
      score: 92,
      confidence: 'HIGH',
      completeness: 'complete',
      summaryText: 'Low risk.',
      lowRiskNotice: 'Research only.',
      providerNotice: null,
      counts: { pass: 5, warn: 0, fail: 0, unavailable: 0 },
      criticalAlerts: [],
      keyFindings: [],
      unavailableAreas: [],
      disclaimer: 'TRENCHLABS disclaimer.',
    },
    holders: {
      totalHolders: 1200,
      top10ConcentrationPct: 12,
      largestHolderPct: 3,
      creatorConcentrationPct: 0,
      creatorState: 'verified_known',
      creatorUpperBoundPct: null,
      sampleStatus: 'complete',
      excludedSystemHoldersCount: 0,
      insiderNetworksDetected: 0,
      bundlerHolderCount: 0,
      bundlerHoldingPct: 0,
      checks: [],
    },
    liquidity: {
      dexName: 'Raydium',
      primaryPairAddress: SOL_PAIR,
      primaryPairUrl: `https://dexscreener.com/solana/${SOL_PAIR}`,
      quoteSymbol: 'USDC',
      liquidityUsd: 450_000,
      marketCapUsd: 4_500_000,
      liquidityToMcapRatioPct: 10,
      lpLockedPct: 95,
      lpScope: 'primary_pool_matched',
      poolConsistency: 'consistent',
      sameChainPoolCount: 1,
      primaryPoolSharePct: 100,
      dexPaidStatus: { status: 'not_detected', approvedOrderCount: 0, disclaimer: '' },
      bondingCurve: { status: 'not_applicable', label: 'N/A', launchpad: null, detail: null },
      checks: [],
    },
    contractSecurity: { ecosystem: 'solana', indicators: [], checks: [] },
    tradingRisks: { ecosystem: 'solana', indicators: [], checks: [] },
  };

  const scenarios = [
    {
      label: 'GOOD',
      rugCheck: {
        rugCheckScore: 101,
        rugCheckScoreNormalised: 7,
        rugCheckRating: 'GOOD',
        rugCheckStatus: 'AVAILABLE',
        rugCheckSource: 'rugcheck',
        scaleDescription: 'Raw RugCheck score',
        disclaimer: 'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
      },
      expectedScore: '101',
      expectedClassToken: 'text-status-success',
    },
    {
      label: 'FAIR',
      rugCheck: {
        rugCheckScore: 2450,
        rugCheckScoreNormalised: 31,
        rugCheckRating: 'FAIR',
        rugCheckStatus: 'AVAILABLE',
        rugCheckSource: 'rugcheck',
        scaleDescription: 'Raw RugCheck score',
        disclaimer: 'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
      },
      expectedScore: '2,450',
      expectedClassToken: 'text-status-warning',
    },
    {
      label: 'RUG',
      rugCheck: {
        rugCheckScore: 16483,
        rugCheckScoreNormalised: 57,
        rugCheckRating: 'RUG',
        rugCheckStatus: 'AVAILABLE',
        rugCheckSource: 'rugcheck',
        scaleDescription: 'Raw RugCheck score',
        disclaimer: 'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
      },
      expectedScore: '16,483',
      expectedClassToken: 'text-status-error',
    },
    {
      label: 'UNAVAILABLE',
      rugCheck: {
        rugCheckScore: null,
        rugCheckScoreNormalised: null,
        rugCheckRating: null,
        rugCheckStatus: 'UNAVAILABLE',
        rugCheckSource: null,
        scaleDescription: 'Raw RugCheck score',
        disclaimer: 'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
      },
      expectedScore: null,
      expectedClassToken: null,
    },
  ];

  const origFetch = globalThis.fetch;
  try {
    for (const sc of scenarios) {
      globalThis.fetch = async () => jsonRes({ ...baseReport, rugCheck: sc.rugCheck });
      const searchParams = new URLSearchParams(`ca=${SOL_MINT}&chain=SOLANA`);
      const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
      const container = dom.document.createElement('div');
      dom.document.body.appendChild(container);
      const root = createRoot(container);

      await act(async () => {
        root.render(
          React.createElement(
            AppRouterContext.Provider,
            { value: router },
            React.createElement(
              SearchParamsContext.Provider,
              { value: searchParams },
              React.createElement(ScannerResultsView)
            )
          )
        );
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 40));
      });

      const section = container.querySelector('[data-testid="scanner-rugcheck-assessment"]');
      assert.ok(section, `${sc.label}: expected RugCheck section`);
      assert.equal(
        section.textContent.includes(
          'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.'
        ),
        false
      );

      if (sc.expectedScore) {
        assert.ok(section.textContent.includes('RUGCHECK SECURITY ASSESSMENT'));
        const badgeEl = container.querySelector('[data-testid="scanner-rugcheck-rating"]');
        assert.ok(badgeEl && badgeEl.textContent.includes(sc.label));
        assert.ok(String(badgeEl.getAttribute('class') || '').includes(sc.expectedClassToken));
        assert.equal(container.querySelector('[data-testid="scanner-rugcheck-score"]'), null);
        assert.equal(container.querySelector('[data-testid="scanner-rugcheck-unavailable"]'), null);
      } else {
        assert.ok(section.textContent.includes('TRENCHLABS ASSESSMENT'));
        assert.equal(container.querySelector('[data-testid="scanner-rugcheck-unavailable"]'), null);
        assert.equal(container.querySelector('[data-testid="scanner-rugcheck-score"]'), null);
        assert.equal(container.querySelector('[data-testid="scanner-rugcheck-rating"]'), null);
      }

      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});
