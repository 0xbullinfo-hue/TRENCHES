import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { installDomShim } from '../unit/helpers/dom-shim.mjs';
import { installBrowserShims } from '../unit/helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/scanner');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { SOLANA_TOKEN_2022_PROGRAM } = await import('@/lib/scanner/normalizers');
const { analyzeTokenSecurity, DEFAULT_SCANNER_POLICY_GATES } = await import('@/server/scanner/analyzer');
const { buildPublicScanReport } = await import('@/server/scanner/public-report');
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

const { HeroTerminal } = await import('@/components/HeroTerminal');
const { ScannerResultsView } = await import('@/components/scanner/ScannerResultsView');

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const FEE_AUTH = 'FeeAuthSecret999999999999999999999999999999';

const DOM_FORBIDDEN = [
  'transfer fee',
  'transfer-fee',
  'transferfee',
  'token-2022',
  'token2022',
  'current epoch',
  'epoch 750',
  'withheld amount',
  'feeauthsecret',
  'policy gap',
  'trade_tax_anomaly',
  'auth_mint_control',
  'auth_freeze_authority',
  'liq_usd_depth',
  'hold_top10_concentration',
  'trade_honeypot_execution',
  'launch_insider_networks',
  'bps',
];

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeMockRouter(pushed = []) {
  return {
    back() {},
    forward() {},
    refresh() {},
    push(url) {
      pushed.push(url);
    },
    replace(url) {
      pushed.push(url);
    },
    prefetch() {},
  };
}

async function mountWithNext(element, searchStr = '', pushed = []) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(
        AppRouterContext.Provider,
        { value: makeMockRouter(pushed) },
        React.createElement(
          SearchParamsContext.Provider,
          { value: new URLSearchParams(searchStr) },
          element
        )
      )
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 35));
  });
  return {
    container,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

const okAllowRateLimit = async () => ({ ok: true, remaining: 11, retryAfter: 0 });
const clientIp = () => '127.0.0.1';

test('Stage 4 Integration [1/4]: GET /api/scan/report handles valid SOL (Token-2022 hidden), EVM, and DexScreener pair URL', async () => {
  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens') && s.includes(SOL_MINT)) {
      return jsonRes({
        pairs: [
          {
            chainId: 'solana',
            dexId: 'raydium',
            pairAddress: SOL_PAIR,
            url: 'https://dexscreener.com/solana/primary',
            baseToken: { address: SOL_MINT, name: 'SolToken', symbol: 'SOLT' },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
            priceUsd: '0.25',
            liquidity: { usd: 400_000 },
            marketCap: 2_000_000,
            fdv: 2_000_000,
            volume: { h24: 150_000 },
            priceChange: { h24: 12.3 },
            pairCreatedAt: 1_760_000_000_000,
          },
        ],
      });
    }
    if (s.includes('dexscreener.com/latest/dex/tokens') && s.includes(EVM_ADDR)) {
      return jsonRes({
        pairs: [
          {
            chainId: 'base',
            dexId: 'uniswap_v2',
            pairAddress: EVM_PAIR,
            baseToken: { address: EVM_ADDR, name: 'BaseTok', symbol: 'BTK' },
            quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
            liquidity: { usd: 250_000 },
            marketCap: 2_500_000,
            pairCreatedAt: 1_760_000_000_000,
          },
        ],
      });
    }
    if (s.includes('dexscreener.com/latest/dex/pairs/base/')) {
      return jsonRes({
        pairs: [
          {
            chainId: 'base',
            dexId: 'aerodrome',
            pairAddress: EVM_PAIR,
            baseToken: { address: EVM_ADDR, name: 'AeroTok', symbol: 'ATK' },
            quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
            liquidity: { usd: 300_000 },
            marketCap: 3_000_000,
          },
        ],
      });
    }
    if (s.includes('dexscreener.com/orders')) {
      return jsonRes([{ type: 'tokenProfile', status: 'approved', paymentTimestamp: 1 }]);
    }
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
            withheldAmount: '5000',
            olderTransferFee: { epoch: '749', maximumFee: '1000', transferFeeBasisPoints: 500 },
            newerTransferFee: { epoch: '750', maximumFee: '1000', transferFeeBasisPoints: 1500 },
          },
        },
        totalMarketLiquidity: 400_000,
        markets: [{ pubkey: SOL_PAIR, totalLiquidity: 400_000, lp: { lpLockedPct: 95 } }],
        topHolders: [
          { owner: 'HolderA11111111111111111111111111111111111', pct: 5.2 },
          { owner: 'HolderB11111111111111111111111111111111111', pct: 3.1 },
        ],
        insiderNetworks: [],
        risks: [],
      });
    }
    if (s.includes('gopluslabs.io')) {
      return jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            is_open_source: '1',
            is_proxy: '0',
            is_mintable: '0',
            can_take_back_ownership: '0',
            owner_change_balance: '0',
            hidden_owner: '0',
            selfdestruct: '0',
            is_honeypot: '0',
            owner_address: '0x0000000000000000000000000000000000000000',
            holders: [{ address: '0x5555555555555555555555555555555555555555', percent: '0.06' }],
            lp_holders: [{ address: '0x000000000000000000000000000000000000dead', percent: '0.99', is_locked: 1 }],
          },
        },
      });
    }
    return jsonRes({}, 404);
  };

  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    fetch: mockFetch,
    cooldowns: new Map(),
    getCurrentEpoch: async () => ({ status: 'ok', data: 750n, fetchedAt: '2026-12-20T12:00:00.000Z' }),
    now: () => 1_766_232_000_000,
  });

  // 1. Solana (Token-2022 15% fee active at epoch 750 -> internally scored <=69, surfaced as trading risk with zero fee exposure)
  const solRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(solRes.status, 200);
  assert.equal(solRes.headers.get('cache-control'), 'no-store');
  const solBody = await solRes.json();
  assert.equal(solBody.ok, true);
  assert.equal(solBody.status, 'ok');
  assert.equal(solBody.assessment.classification, 'HIGH');
  assert.ok(solBody.assessment.score !== null && solBody.assessment.score <= 69);
  assert.equal(solBody.liquidity.dexPaidStatus.status, 'paid');
  assert.equal(solBody.holders.largestHolderPct, 5.2);
  const solRiskCard = solBody.tradingRisks.checks.find((c) => c.id === 'solana_trading_risk');
  assert.ok(solRiskCard, 'Solana trading risk card must appear in /api/scan/report');
  assert.equal(solRiskCard.status, 'FAIL');
  assert.equal(solRiskCard.summary, 'Significant trading risk detected.');
  assert.ok(solBody.assessment.keyFindings.some((f) => f.id === 'solana_trading_risk'));
  const solLower = JSON.stringify(solBody).toLowerCase();
  for (const needle of DOM_FORBIDDEN) {
    assert.equal(solLower.includes(needle), false, `API leaked "${needle}"`);
  }
  assert.equal(solLower.includes('15%'), false, 'API must not leak transfer-fee percentage');

  // 2. EVM explicit chain
  const evmRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(EVM_ADDR)}&chain=BASE`),
    { scannerService: svc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(evmRes.status, 200);
  const evmBody = await evmRes.json();
  assert.equal(evmBody.chain, 'BASE');
  assert.equal(evmBody.overview.symbol, 'BTK');
  assert.equal(evmBody.holders.largestHolderPct, 6);

  // 3. DexScreener pair URL (distinct token/pair so it resolves fresh rather than hitting step 2 cache)
  const PAIR_ONLY_ADDR = '0x4444444444444444444444444444444444444444';
  const PAIR_ONLY_POOL = '0x5555555555555555555555555555555555555555';
  const pairSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    now: () => 1_766_232_000_000,
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/pairs/base/')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'base',
              dexId: 'aerodrome',
              pairAddress: PAIR_ONLY_POOL,
              baseToken: { address: PAIR_ONLY_ADDR, name: 'AeroTok', symbol: 'ATK' },
              quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
              liquidity: { usd: 300_000 },
              marketCap: 3_000_000,
            },
          ],
        });
      }
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('gopluslabs.io')) {
        return jsonRes({
          code: 1,
          result: {
            [PAIR_ONLY_ADDR]: {
              is_open_source: '1',
              is_honeypot: '0',
              owner_address: '0x0000000000000000000000000000000000000000',
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });
  const pairRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(`https://dexscreener.com/base/${PAIR_ONLY_POOL}`)}`),
    { scannerService: pairSvc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(pairRes.status, 200);
  const pairBody = await pairRes.json();
  assert.equal(pairBody.status, 'ok');
  assert.equal(pairBody.resolvedFrom, 'dexscreener_pair_url');
  assert.equal(pairBody.canonicalAddress, PAIR_ONLY_ADDR);
});

test('Stage 4 Integration [2/4]: Error, invalid, unsupported, ambiguous, rate-limit, unavailable, and oversized report handling', async () => {
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens') && s.includes(EVM_ADDR)) {
        return jsonRes({
          pairs: [
            {
              chainId: 'ethereum',
              dexId: 'uniswap_v2',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_ADDR, symbol: 'MULTI' },
              quoteToken: { address: '0x0', symbol: 'WETH' },
              liquidity: { usd: 200_000 },
            },
            {
              chainId: 'base',
              dexId: 'aerodrome',
              pairAddress: '0x3333333333333333333333333333333333333333',
              baseToken: { address: EVM_ADDR, symbol: 'MULTI' },
              quoteToken: { address: '0x0', symbol: 'WETH' },
              liquidity: { usd: 350_000 },
            },
          ],
        });
      }
      if (s.includes('dexscreener.com/latest/dex/tokens') && s.includes(SOL_MINT)) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, symbol: 'BIG' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              liquidity: { usd: 300_000 },
            },
          ],
        });
      }
      if (s.includes('rugcheck.xyz')) {
        return new Response('x'.repeat(6 * 1024 * 1024 + 50), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'content-length': String(6 * 1024 * 1024 + 50),
          },
        });
      }
      return jsonRes({}, 503);
    },
  });

  // Invalid CA
  const invRes = await handleScanReportGet(
    new NextRequest('http://localhost/api/scan/report?ca=not-an-address'),
    { scannerService: svc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(invRes.status, 400);
  assert.equal((await invRes.json()).status, 'invalid_input');

  // Unsupported network
  const unsupRes = await handleScanReportGet(
    new NextRequest('http://localhost/api/scan/report?ca=https%3A%2F%2Fdexscreener.com%2Farbitrum%2F0x1111111111111111111111111111111111111111'),
    { scannerService: svc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(unsupRes.status, 400);
  assert.equal((await unsupRes.json()).status, 'unsupported_chain');

  // Ambiguous EVM
  const ambRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(EVM_ADDR)}`),
    { scannerService: svc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(ambRes.status, 200);
  const ambBody = await ambRes.json();
  assert.equal(ambBody.status, 'ambiguous');
  assert.equal(ambBody.candidates.length, 2);

  // Rate-limited
  const rlRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    {
      scannerService: svc,
      rateLimitFn: async () => ({ ok: false, remaining: 0, retryAfter: 45 }),
      clientIpFn: clientIp,
    }
  );
  assert.equal(rlRes.status, 429);
  assert.equal(rlRes.headers.get('retry-after'), '45');
  assert.equal((await rlRes.json()).status, 'rate_limited');

  // Oversized RugCheck report (> 512 KB)
  const overRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(overRes.status, 200);
  const overBody = await overRes.json();
  assert.equal(overBody.assessment.completeness, 'partial');
  assert.equal(overBody.assessment.classification, 'UNVERIFIED');
  assert.equal(overBody.assessment.score, null);
  assert.match(overBody.assessment.providerNotice, /512 KB/);

  // Provider unavailable
  const downSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async () => jsonRes({}, 503),
  });
  const downRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: downSvc, rateLimitFn: okAllowRateLimit, clientIpFn: clientIp }
  );
  assert.equal(downRes.status, 503);
  assert.equal((await downRes.json()).status, 'provider_unavailable');
});

test('Stage 4 Integration [3/4]: HeroTerminal removes old 4-card feature strip and embeds TrenchScannerCard', async () => {
  const view = await mountWithNext(React.createElement(HeroTerminal));
  try {
    const text = view.container.textContent || '';
    assert.ok(view.container.querySelector('[data-testid="trench-scanner-card"]'));
    assert.ok(text.includes('CA SECURITY SCANNER'));
    assert.ok(text.includes('A research platform for on-chain communities'));

    for (const removed of [
      'MEMBER ACCESS',
      'TRADE INTELLIGENCE',
      'MULTI-CHAIN COVERAGE',
      'NON-CUSTODIAL EXECUTION',
    ]) {
      assert.equal(text.includes(removed), false, `Old feature card "${removed}" must be removed`);
    }
  } finally {
    await view.unmount();
  }
});

test('Stage 4 Integration [4/4]: ScannerResultsView renders complete, UNVERIFIED, ambiguous, and error states with zero fee leakage', async () => {
  const origFetch = globalThis.fetch;
  try {
    const baseMockReport = {
      ok: true,
      status: 'ok',
      chain: 'SOLANA',
      chainLabel: 'Solana',
      ecosystem: 'solana',
      canonicalAddress: SOL_MINT,
      resolvedFrom: 'solana_address',
      cache: { hit: false, ttlSeconds: 30 },
      scannedAt: '2026-12-20T12:00:00.000Z',
      overview: {
        name: 'Research Coin',
        symbol: 'RSH',
        contractAddress: SOL_MINT,
        chain: 'SOLANA',
        chainLabel: 'Solana',
        ecosystem: 'solana',
        pairCreatedAt: '2026-10-01T00:00:00.000Z',
        pairAgeSeconds: 86_400 * 10,
        priceUsd: 0.42,
        marketCapUsd: 4_200_000,
        fdvUsd: 4_200_000,
        liquidityUsd: 420_000,
        volume24hUsd: 100_000,
        priceChange24hPct: 5.5,
        primaryPairAddress: SOL_PAIR,
        primaryPairUrl: 'https://dexscreener.com/solana/pair',
        quoteSymbol: 'USDC',
        dexName: 'Raydium',
        imageUrl: null,
        websites: [],
        socials: [],
      },
      decision: {
        verdict: 'INSUFFICIENT DATA',
        explanation:
          'Available on-chain and market evidence is incomplete or conflicting, so a reliable trade verdict cannot be issued.',
        primaryReason: 'Security response exceeded the safe 512 KB analysis limit.',
        riskSummary: '4 of 6 checks could not be verified. Missing data does not indicate safety.',
        confidence: 'LOW',
        completeness: 'partial',
      },
      assessment: {
        classification: 'UNVERIFIED',
        classificationStatus: 'UNVERIFIED',
        score: null,
        confidence: 'LOW',
        completeness: 'partial',
        summaryText: 'Insufficient verified security data.',
        lowRiskNotice: null,
        providerNotice: 'Security response exceeded the safe 512 KB analysis limit.',
        counts: { pass: 2, warn: 0, fail: 0, unavailable: 4 },
        criticalAlerts: [],
        keyFindings: [],
        unavailableAreas: [{ title: 'Mint Authority', category: 'Contract Security', reason: 'Unavailable.' }],
        disclaimer: 'Research only.',
      },
      holders: {
        totalHolders: null,
        top10ConcentrationPct: null,
        largestHolderPct: null,
        creatorConcentrationPct: null,
        creatorState: 'unavailable',
        creatorUpperBoundPct: null,
        sampleStatus: 'unavailable',
        excludedSystemHoldersCount: null,
        insiderNetworksDetected: null,
        bundlerHolderCount: null,
        bundlerHoldingPct: null,
        checks: [],
      },
      liquidity: {
        dexName: 'Raydium',
        primaryPairAddress: SOL_PAIR,
        primaryPairUrl: 'https://dexscreener.com/solana/pair',
        quoteSymbol: 'USDC',
        liquidityUsd: 420_000,
        marketCapUsd: 4_200_000,
        liquidityToMcapRatioPct: 10,
        lpLockedPct: null,
        lpScope: 'unavailable',
        poolConsistency: 'unavailable',
        sameChainPoolCount: 1,
        primaryPoolSharePct: 100,
        dexPaidStatus: {
          status: 'paid',
          approvedOrderCount: 1,
          disclaimer: 'Informational context only — a paid DEX profile does not verify token legitimacy and does not improve the security score.',
        },
        bondingCurve: {
          status: 'unavailable',
          label: 'UNAVAILABLE',
          launchpad: null,
          detail: 'Launchpad curve evidence unavailable',
        },
        checks: [],
      },
      contractSecurity: {
        ecosystem: 'solana',
        indicators: [{ id: 'mint', label: 'Mint Authority', value: 'UNAVAILABLE', status: 'UNAVAILABLE' }],
        checks: [],
      },
      tradingRisks: {
        ecosystem: 'solana',
        indicators: [{ id: 'tr', label: 'Token Execution', value: 'UNAVAILABLE', status: 'UNAVAILABLE' }],
        checks: [],
      },
    };

    const REMOVED_SECTION_HEADINGS = [
      'KEY RISK FINDINGS',
      'CONTRACT SECURITY',
      'TRADING RISK ANALYSIS',
      'HOLDER ANALYSIS',
      'DEX & LIQUIDITY INTELLIGENCE',
      'UNAVAILABLE CHECKS & RESEARCH LIMITATIONS',
      'SECURITY SCORE',
    ];

    const APPROVED_13_METRIC_LABELS = [
      'Market Cap',
      'Volume',
      'Liquidity',
      'Liquidity / MCap',
      'Total Holders',
      'Largest Holder',
      'Top 10 Concentration',
      'Dev Holdings',
      'Bundle Wallet Holdings',
      'Launch / Pair Age',
      'Bonded Curve Status',
      'Paid DexScreener Status',
      'LP Locked / Burned',
    ];

    // 1. INSUFFICIENT DATA report with missing holder/LP metrics -> displays UNAVAILABLE cleanly
    globalThis.fetch = async () => jsonRes(baseMockReport);
    const reportView = await mountWithNext(
      React.createElement(ScannerResultsView),
      `ca=${encodeURIComponent(SOL_MINT)}`
    );
    try {
      const text = reportView.container.textContent || '';
      const lower = text.toLowerCase();
      assert.ok(reportView.container.querySelector('[data-testid="scanner-report"]'));
      assert.ok(reportView.container.querySelector('section[aria-label="Trade Decision"]'));
      const metricsSection = reportView.container.querySelector('section[aria-label="Token Metrics"]');
      assert.ok(metricsSection, 'Token Metrics section must be rendered');
      assert.equal(
        reportView.container.querySelector('[data-testid="scanner-trade-verdict"]')?.textContent?.trim(),
        'INSUFFICIENT DATA'
      );
      assert.ok(text.includes('Research Coin'));
      for (const label of APPROVED_13_METRIC_LABELS) {
        assert.ok(text.includes(label), `Missing metric label: ${label}`);
      }
      for (const removed of REMOVED_SECTION_HEADINGS) {
        assert.equal(text.toUpperCase().includes(removed), false, `Removed section still rendered: ${removed}`);
      }
      const metricsText = metricsSection.textContent || '';
      assert.equal(/(?<![\d.])0\.00%/.test(metricsText), false, 'Unavailable metrics must never render as 0.00%');
      assert.equal(metricsText.includes('UNAVAILABLE'), true, 'Missing metrics must render UNAVAILABLE');
      for (const needle of DOM_FORBIDDEN) {
        assert.equal(lower.includes(needle), false, `Rendered DOM leaked "${needle}"`);
      }
    } finally {
      await reportView.unmount();
    }

    // 2. TRADEABLE & PROCEED WITH CAUTION verdicts render cleanly with all populated metrics
    for (const vCase of [
      { verdict: 'TRADEABLE', classification: 'LOW RISK', confidence: 'HIGH', score: 95 },
      { verdict: 'PROCEED WITH CAUTION', classification: 'MEDIUM', confidence: 'MEDIUM', score: 74 },
    ]) {
      globalThis.fetch = async () =>
        jsonRes({
          ...baseMockReport,
          decision: {
            verdict: vCase.verdict,
            explanation: `Explanation for ${vCase.verdict}.`,
            primaryReason: `Primary reason for ${vCase.verdict}.`,
            riskSummary: `Risk summary for ${vCase.verdict}.`,
            confidence: vCase.confidence,
            completeness: 'complete',
          },
          assessment: {
            ...baseMockReport.assessment,
            classification: vCase.classification,
            classificationStatus: 'SCORED',
            score: vCase.score,
            confidence: vCase.confidence,
            completeness: 'complete',
            providerNotice: null,
          },
          holders: {
            ...baseMockReport.holders,
            totalHolders: 2500,
            top10ConcentrationPct: 15.2,
            largestHolderPct: 3.8,
            creatorConcentrationPct: 1.2,
            creatorState: 'verified_known',
            sampleStatus: 'complete',
            bundlerHolderCount: 0,
            bundlerHoldingPct: 0,
          },
          liquidity: {
            ...baseMockReport.liquidity,
            lpLockedPct: 98.5,
            lpScope: 'primary_pool_matched',
            poolConsistency: 'consistent',
            bondingCurve: {
              status: 'migrated',
              label: 'Bonded / Migrated',
              launchpad: 'Pump.Fun',
              detail: 'Migrated to Raydium',
            },
          },
        });
      const vView = await mountWithNext(
        React.createElement(ScannerResultsView),
        `ca=${encodeURIComponent(SOL_MINT)}`
      );
      try {
        assert.equal(
          vView.container.querySelector('[data-testid="scanner-trade-verdict"]')?.textContent?.trim(),
          vCase.verdict
        );
        const text = vView.container.textContent || '';
        assert.ok(text.includes('Bonded / Migrated'));
        assert.ok(text.includes('15.20%'));
        assert.ok(text.includes('3.80%'));
        assert.ok(text.includes('1.20%'));
        assert.ok(text.includes('0.00%'));
        assert.ok(text.includes('98.50%'));
      } finally {
        await vView.unmount();
      }
    }

    // 2b. Primary verdict is NEVER suppressed even when UNVERIFIED scan has completeness === 'complete',
    // metadata displays Data: Partial (consistent with INSUFFICIENT DATA), and real signals appear cleanly
    globalThis.fetch = async () =>
      jsonRes({
        ...baseMockReport,
        decision: {
          verdict: 'INSUFFICIENT DATA',
          explanation: 'Not enough verified evidence to support a reliable trade call.',
          primaryReason: 'Insider & Bundled Activity: Potential insider activity detected.',
          riskSummary: '3 of 13 checks unverified · 1 failed · 3 warnings',
          signals: [
            { tone: 'RISK', label: 'Insider & Bundled Activity — Flagged by on-chain analysis' },
            { tone: 'PASS', label: '6 verified checks passed' },
          ],
          confidence: 'LOW',
          completeness: 'complete',
        },
        holders: {
          ...baseMockReport.holders,
          creatorConcentrationPct: 1.5,
          creatorState: 'verified_known',
          creatorAttribution: 'creator_wallet_only',
        },
        assessment: {
          ...baseMockReport.assessment,
          completeness: 'complete',
          counts: { pass: 6, warn: 3, fail: 1, unavailable: 3 },
          providerNotice: null,
        },
      });
    const completeUnverifiedView = await mountWithNext(
      React.createElement(ScannerResultsView),
      `ca=${encodeURIComponent(SOL_MINT)}`
    );
    try {
      assert.equal(
        completeUnverifiedView.container.querySelector('[data-testid="scanner-trade-verdict"]')?.textContent?.trim(),
        'INSUFFICIENT DATA'
      );
      assert.ok((completeUnverifiedView.container.querySelector('[data-testid="scanner-decision-meta"]')?.textContent || '').includes('Data: Partial'));
      assert.ok(completeUnverifiedView.container.querySelector('[data-testid="scanner-token-ticker"]'));
      assert.ok((completeUnverifiedView.container.textContent || '').includes('Insider & Bundled Activity'));
      assert.ok((completeUnverifiedView.container.textContent || '').includes('Creator wallet only (partial)'));
    } finally {
      await completeUnverifiedView.unmount();
    }

    // Ambiguous EVM render
    globalThis.fetch = async () =>
      jsonRes({
        ok: true,
        status: 'ambiguous',
        address: EVM_ADDR,
        candidates: [
          { chain: 'BASE', chainId: 'base', pairAddress: EVM_PAIR, liquidityUsd: 350_000, dexId: 'aerodrome', baseSymbol: 'TOK', quoteSymbol: 'WETH' },
          { chain: 'ETHEREUM', chainId: 'ethereum', pairAddress: EVM_PAIR, liquidityUsd: 200_000, dexId: 'uniswap_v2', baseSymbol: 'TOK', quoteSymbol: 'WETH' },
        ],
        fetchedAt: '2026-12-20T12:00:00.000Z',
      });
    const ambView = await mountWithNext(
      React.createElement(ScannerResultsView),
      `ca=${encodeURIComponent(EVM_ADDR)}`
    );
    try {
      assert.ok(ambView.container.querySelector('[data-testid="scanner-ambiguous"]'));
      assert.ok(ambView.container.querySelector('[data-testid="scanner-pick-BASE"]'));
      assert.ok(ambView.container.querySelector('[data-testid="scanner-pick-ETHEREUM"]'));
    } finally {
      await ambView.unmount();
    }

    // Rate-limited error render
    globalThis.fetch = async () =>
      jsonRes({ ok: false, status: 'rate_limited', error: 'Rate limit exceeded.', retryAfter: 40 }, 429);
    const errView = await mountWithNext(
      React.createElement(ScannerResultsView),
      `ca=${encodeURIComponent(SOL_MINT)}`
    );
    try {
      assert.ok(errView.container.querySelector('[data-testid="scanner-error"]'));
      assert.ok((errView.container.textContent || '').includes('40 seconds'));
    } finally {
      await errView.unmount();
    }

    // HIGH (25% Token-2022 fee) and CRITICAL (60% Token-2022 fee) DOM renders
    for (const scenario of [
      {
        label: 'HIGH',
        bps: 2500,
        pct: 25,
        expectedClass: 'HIGH',
        expectedText: 'Significant trading risk was detected',
        expectedBadge: 'High Risk',
        forbiddenPct: '25%',
      },
      {
        label: 'CRITICAL',
        bps: 6000,
        pct: 60,
        expectedClass: 'CRITICAL',
        expectedText: 'Critical Trading Risk Detected',
        expectedBadge: 'Critical Risk',
        forbiddenPct: '60%',
      },
    ]) {
      const market = {
        chain: 'SOLANA',
        dexScreenerSlug: 'solana',
        tokenAddress: SOL_MINT,
        pairAddress: SOL_PAIR,
        pairUrl: 'https://dexscreener.com/solana/pair',
        dexId: 'raydium',
        name: 'FeeToken',
        symbol: 'FEE',
        quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        quoteSymbol: 'USDC',
        priceUsd: 0.1,
        liquidityUsd: 350_000,
        marketCapUsd: 3_500_000,
        fdvUsd: 3_500_000,
        volume24hUsd: 80_000,
        priceChange24hPct: 1,
        pairCreatedAt: '2026-10-01T00:00:00.000Z',
        pairAgeSeconds: 86_400 * 30,
        imageUrl: null,
        websites: [],
        socials: [],
      };
      const obs = {
        mint: SOL_MINT,
        mintAuthorityPresent: false,
        freezeAuthorityPresent: false,
        creatorAddress: null,
        creatorHoldingPct: null,
        transferFeePct: scenario.pct,
        transferFeeState: 'enabled',
        totalHolders: 1000,
        topHoldersPct: 20,
        lpLockedPct: 95,
        lpScopeState: 'exact_primary_match',
        totalMarketLiquidityUsd: 350_000,
        matchedPrimaryMarketLiquidityUsd: 350_000,
        insiderNetworksDetected: 0,
        bundlerHolderCount: 0,
        marketTypes: ['raydium'],
        tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
        token2022TransferFee: {
          state: 'verified_enabled',
          currentEpoch: '750',
          selectedConfiguration: 'newer',
          activeEpoch: '750',
          activeBasisPoints: scenario.bps,
          activePercent: scenario.pct,
          activeMaximumFee: '1000000',
          olderTransferFee: null,
          newerTransferFee: { epoch: '750', basisPoints: scenario.bps, maximumFee: '1000000' },
          transferFeeConfigAuthority: FEE_AUTH,
          withdrawWithheldAuthority: FEE_AUTH,
          withheldAmount: '0',
          topLevelConflict: false,
          limitation: null,
        },
        risks: [],
      };
      const analysis = analyzeTokenSecurity(
        {
          chain: 'SOLANA',
          resolvedFrom: 'solana_address',
          market,
          marketFetchedAt: '2026-12-20T12:00:00.000Z',
          sameChainPoolCount: 1,
          sameChainAggregateLiquidityUsd: 350_000,
          primaryPoolSharePct: 1,
          securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: obs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
          nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
        },
        DEFAULT_SCANNER_POLICY_GATES
      );
      const report = buildPublicScanReport({
        chain: 'SOLANA',
        canonicalAddress: SOL_MINT,
        resolvedFrom: 'solana_address',
        cacheHit: false,
        cacheTtlSeconds: 30,
        scannedAt: '2026-12-20T12:00:00.000Z',
        market,
        sameChainPoolCount: 1,
        primaryPoolSharePct: 1,
        paidStatus: { status: 'unavailable', reason: 'skipped' },
        securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: obs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
        analysis,
      });

      globalThis.fetch = async () => jsonRes(report);
      const riskView = await mountWithNext(
        React.createElement(ScannerResultsView),
        `ca=${encodeURIComponent(SOL_MINT)}`
      );
      try {
        const text = riskView.container.textContent || '';
        const lower = text.toLowerCase();
        assert.equal(
          riskView.container.querySelector('[data-testid="scanner-trade-verdict"]')?.textContent?.trim(),
          'AVOID THIS TOKEN',
          `${scenario.label} risk must render AVOID THIS TOKEN`
        );
        assert.equal(text.includes(scenario.forbiddenPct), false, `${scenario.label}: DOM leaked fee %`);
        for (const needle of DOM_FORBIDDEN) {
          assert.equal(lower.includes(needle), false, `${scenario.label}: DOM leaked "${needle}"`);
        }
      } finally {
        await riskView.unmount();
      }
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});
