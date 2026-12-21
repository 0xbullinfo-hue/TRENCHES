import assert from 'node:assert/strict';
import test from 'node:test';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/scanner');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const {
  buildValidatedExternalLinks,
  sanitizeDexScreenerUrlForChain,
  truncateScannerAddress,
} = await import('@/lib/scanner/external-links');
const { buildDecisionSignalBuckets } = await import('@/lib/scanner/decision-signals');
const { buildPresentedMetricSections } = await import('@/lib/scanner/metric-presentation');
const { TrenchScannerCard } = await import('@/components/scanner/TrenchScannerCard');
const { ScannerResultsView } = await import('@/components/scanner/ScannerResultsView');
const { AppRouterContext, SearchParamsContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
).then(async (m) => {
  const hooks = await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js');
  return { AppRouterContext: m.AppRouterContext, SearchParamsContext: hooks.SearchParamsContext };
});

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'RaydiumPairA1111111111111111111111111111111';
const EVM_ADDR = '0x532f27101965dd16442E59d40670FaF5eBB142E4';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';

function makeMockRouter(events = []) {
  return {
    back() {},
    forward() {},
    refresh() {},
    push(url) {
      events.push({ type: 'push', url });
    },
    replace(url) {
      events.push({ type: 'replace', url });
    },
    prefetch() {},
  };
}

async function mountWithNext(element, searchStr = '', routerEvents = []) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(
        AppRouterContext.Provider,
        { value: makeMockRouter(routerEvents) },
        React.createElement(
          SearchParamsContext.Provider,
          { value: new URLSearchParams(searchStr) },
          element
        )
      )
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 40));
  });
  return {
    container,
    async rerender(nextEl) {
      await act(async () => {
        root.render(
          React.createElement(
            AppRouterContext.Provider,
            { value: makeMockRouter(routerEvents) },
            React.createElement(
              SearchParamsContext.Provider,
              { value: new URLSearchParams(searchStr) },
              nextEl
            )
          )
        );
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

function makeReport(overrides = {}) {
  return {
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
      name: 'Verified Sol',
      symbol: 'VSOL',
      contractAddress: SOL_MINT,
      chain: 'SOLANA',
      chainLabel: 'Solana',
      ecosystem: 'solana',
      pairCreatedAt: '2026-10-01T00:00:00.000Z',
      pairAgeSeconds: 86_400 * 60,
      priceUsd: 1.5,
      marketCapUsd: 10_000_000,
      fdvUsd: 10_000_000,
      liquidityUsd: 800_000,
      volume24hUsd: 400_000,
      priceChange24hPct: 5,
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
      explanation: 'Core contract, liquidity, and holder checks passed without high-severity flags.',
      primaryReason: 'All primary checks passed.',
      riskSummary: '4 passed · 0 warnings · 0 failed',
      confidence: 'HIGH',
      completeness: 'complete',
    },
    assessment: {
      classification: 'LOW RISK',
      classificationStatus: 'SCORED',
      score: 94,
      confidence: 'HIGH',
      completeness: 'complete',
      summaryText: 'No critical or high-severity issues detected.',
      lowRiskNotice: 'Research notice.',
      providerNotice: null,
      counts: { pass: 4, warn: 0, fail: 0, unavailable: 0 },
      criticalAlerts: [],
      keyFindings: [],
      unavailableAreas: [],
      disclaimer: 'Research only.',
    },
    rugCheck: {
      rugCheckScore: 101,
      rugCheckScoreNormalised: 7,
      rugCheckRating: 'GOOD',
      rugCheckStatus: 'AVAILABLE',
      rugCheckSource: 'rugcheck',
      scaleDescription: 'Lower RugCheck score indicates lower detected risk.',
      disclaimer:
        'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
    },
    holders: {
      totalHolders: 12_450,
      top10ConcentrationPct: 14.5,
      largestHolderPct: 4.2,
      creatorConcentrationPct: 0,
      creatorState: 'verified_known',
      creatorAttribution: 'creator_wallet_only',
      creatorUpperBoundPct: null,
      sampleStatus: 'complete',
      excludedSystemHoldersCount: 1,
      insiderNetworksDetected: 0,
      bundlerHolderCount: 0,
      bundlerHoldingPct: 0,
      checks: [
        {
          id: 'hold_top10_concentration',
          category: 'holders',
          status: 'PASS',
          title: 'Top 10 Concentration',
          summary: 'Healthy distribution across top 10 ordinary wallets.',
          whatDetected: '14.50% held by top 10 wallets.',
          whyItMatters: 'Low whale dominance.',
          potentialRisk: 'Minimal concentration risk.',
        },
        {
          id: 'hold_creator_concentration',
          category: 'holders',
          status: 'PASS',
          title: 'Creator Holdings',
          summary: 'Verified zero developer balance.',
          whatDetected: 'Creator holds 0.00%.',
          whyItMatters: 'Zero creator dump exposure.',
          potentialRisk: 'None.',
        },
      ],
    },
    liquidity: {
      dexName: 'Raydium',
      primaryPairAddress: SOL_PAIR,
      primaryPairUrl: `https://dexscreener.com/solana/${SOL_PAIR}`,
      quoteSymbol: 'USDC',
      liquidityUsd: 800_000,
      marketCapUsd: 10_000_000,
      liquidityToMcapRatioPct: 8,
      lpLockedPct: 98.5,
      lpScope: 'primary_pool_matched',
      poolConsistency: 'consistent',
      sameChainPoolCount: 1,
      primaryPoolSharePct: 100,
      dexPaidStatus: { status: 'paid', approvedOrderCount: 1, disclaimer: 'Info only.' },
      bondingCurve: {
        status: 'migrated',
        label: 'Bonded / Migrated',
        launchpad: 'Pump.Fun',
        detail: 'Migrated to Raydium',
      },
      checks: [
        {
          id: 'liq_liquidity_mcap_ratio',
          category: 'liquidity',
          status: 'PASS',
          title: 'Liquidity / MCap Ratio',
          summary: 'Verified 8.00% liquidity ratio.',
          whatDetected: 'Healthy depth.',
          whyItMatters: 'Supports orderly execution.',
          potentialRisk: 'Standard slippage.',
        },
        {
          id: 'liq_lp_lock_burn',
          category: 'liquidity',
          status: 'PASS',
          title: 'LP Lock / Burn Status',
          summary: 'Primary pool LP is 98.50% locked.',
          whatDetected: '98.50% locked.',
          whyItMatters: 'Reduces rug risk.',
          potentialRisk: 'Minimal.',
        },
      ],
    },
    contractSecurity: {
      ecosystem: 'solana',
      indicators: [{ id: 'mint_authority', label: 'Mint Authority', value: 'Revoked', status: 'PASS' }],
      checks: [
        {
          id: 'auth_mint_control',
          category: 'contract_security',
          status: 'PASS',
          title: 'Mint Authority Control',
          summary: 'Mint authority is permanently revoked.',
          whatDetected: 'No active mint authority.',
          whyItMatters: 'Prevents surprise inflation.',
          potentialRisk: 'None.',
        },
      ],
    },
    tradingRisks: {
      ecosystem: 'solana',
      indicators: [],
      checks: [],
    },
    ...overrides,
  };
}

test('UI Refactor [External Links]: builds chain-aware links only from validated chains/addresses and rejects untrusted URLs', () => {
  assert.equal(truncateScannerAddress(SOL_MINT), 'So1111…1112');

  const solLinks = buildValidatedExternalLinks({
    chain: 'SOLANA',
    contractAddress: SOL_MINT,
    primaryPairUrl: `https://dexscreener.com/solana/${SOL_PAIR}`,
  });
  assert.equal(solLinks.explorerUrl, `https://solscan.io/token/${SOL_MINT}`);
  assert.equal(solLinks.explorerLabel, 'Solscan');
  assert.equal(solLinks.bubbleMapsUrl, `https://app.bubblemaps.io/sol/token/${SOL_MINT}`);
  assert.equal(solLinks.dexScreenerUrl, `https://dexscreener.com/solana/${SOL_PAIR}`);

  const baseLinks = buildValidatedExternalLinks({
    chain: 'BASE',
    contractAddress: EVM_ADDR,
    primaryPairUrl: `https://dexscreener.com/base/${EVM_PAIR}`,
  });
  assert.equal(baseLinks.explorerUrl, `https://basescan.org/token/${EVM_ADDR.toLowerCase()}`);
  assert.equal(baseLinks.explorerLabel, 'BaseScan');
  assert.equal(baseLinks.bubbleMapsUrl, `https://app.bubblemaps.io/base/token/${EVM_ADDR.toLowerCase()}`);

  // Rejects unsupported chain, cross-ecosystem invalid address, and malicious report URLs
  const badChain = buildValidatedExternalLinks({
    chain: 'ARBITRUM',
    contractAddress: EVM_ADDR,
    primaryPairUrl: 'https://dexscreener.com/arbitrum/0x1234',
  });
  assert.deepEqual(badChain, {
    explorerUrl: null,
    explorerLabel: null,
    dexScreenerUrl: null,
    bubbleMapsUrl: null,
  });

  const mismatchAddr = buildValidatedExternalLinks({
    chain: 'SOLANA',
    contractAddress: EVM_ADDR,
    primaryPairUrl: 'javascript:alert(1)',
  });
  assert.equal(mismatchAddr.explorerUrl, null);
  assert.equal(mismatchAddr.bubbleMapsUrl, null);
  assert.equal(mismatchAddr.dexScreenerUrl, null);

  assert.equal(sanitizeDexScreenerUrlForChain('https://evil.example/solana/abc123', 'SOLANA'), null);
  assert.equal(sanitizeDexScreenerUrlForChain(`https://dexscreener.com/base/${EVM_PAIR}`, 'SOLANA'), null);
});

test('UI Refactor [Decision Signals]: preserves CRITICAL vs WARN, prevents duplicates, and never manufactures PASS from missing evidence', () => {
  const critReport = makeReport({
    assessment: {
      ...makeReport().assessment,
      classification: 'CRITICAL',
      classificationStatus: 'CRITICAL_OVERRIDE',
      score: 12,
      criticalAlerts: [
        {
          title: 'Critical Liquidity Risk',
          whatDetected: 'Active mint authority plus thin pool depth.',
          whyItMatters: 'Supply can be diluted immediately.',
          potentialRisk: 'Severe loss exposure.',
        },
      ],
      unavailableAreas: [
        { title: 'Trading Execution Risk', category: 'Trading Risks', reason: 'Unavailable upstream.' },
      ],
      providerNotice: 'Fallback provider used for secondary verification.',
    },
    tradingRisks: {
      ecosystem: 'solana',
      indicators: [],
      checks: [
        {
          id: 'trade_exec',
          category: 'trading_risks',
          status: 'UNAVAILABLE',
          title: 'Trading Execution Risk',
          summary: 'Unavailable.',
          whatDetected: 'Unavailable upstream.',
          whyItMatters: 'Execution risk unknown.',
          potentialRisk: 'Unknown.',
        },
      ],
    },
    liquidity: { ...makeReport().liquidity, checks: [] },
    holders: { ...makeReport().holders, checks: [] },
    contractSecurity: {
      ecosystem: 'solana',
      indicators: [],
      checks: [
        {
          id: 'auth_mint',
          category: 'contract_security',
          status: 'PASS',
          title: 'Mint Authority Control',
          summary: 'Revoked.',
          whatDetected: 'Revoked.',
          whyItMatters: 'Safe.',
          potentialRisk: 'None.',
        },
        // Intentional duplicate check ID across sections should deduplicate cleanly
        {
          id: 'auth_mint',
          category: 'contract_security',
          status: 'PASS',
          title: 'Mint Authority Control',
          summary: 'Revoked.',
          whatDetected: 'Revoked.',
          whyItMatters: 'Safe.',
          potentialRisk: 'None.',
        },
      ],
    },
  });

  const buckets = buildDecisionSignalBuckets(critReport);
  assert.equal(buckets.attentionItems.length, 1);
  assert.equal(buckets.attentionItems[0].status, 'CRITICAL');
  // PASS came only from unique auth_mint check, NOT duplicated and NOT inflated from counts
  assert.equal(buckets.passItems.length, 1);
  // UNAVAILABLE check merged with unavailableAreas without duplicate Trading Execution Risk
  assert.equal(
    buckets.infoItems.filter((i) => i.name === 'Trading Execution Risk').length,
    1
  );
  assert.equal(buckets.infoItems[0].status, 'UNAVAILABLE');
  assert.ok(buckets.infoItems.some((i) => i.status === 'INFO' && i.name === 'Security Provider Coverage'));

  // Empty checks + 0 warnings must NOT manufacture PASS signals
  const emptyReport = makeReport({
    assessment: {
      ...makeReport().assessment,
      classification: 'UNVERIFIED',
      classificationStatus: 'UNVERIFIED',
      score: null,
      counts: { pass: 5, warn: 0, fail: 0, unavailable: 4 },
      criticalAlerts: [],
      keyFindings: [],
      unavailableAreas: [],
    },
    holders: { ...makeReport().holders, checks: [] },
    liquidity: { ...makeReport().liquidity, checks: [] },
    contractSecurity: { ecosystem: 'solana', indicators: [], checks: [] },
    tradingRisks: { ecosystem: 'solana', indicators: [], checks: [] },
  });
  const emptyBuckets = buildDecisionSignalBuckets(emptyReport);
  assert.equal(emptyBuckets.attentionItems.length, 0);
  assert.equal(emptyBuckets.passItems.length, 0);
});

test('UI Refactor [Metric Grids & Chain Filtering]: evidence-derived semantic tones and Solana vs EVM separation', () => {
  // 1. Unavailable creator with 0% field must remain unavailable (NEVER positive)
  const unverifiedMetrics = buildPresentedMetricSections(
    makeReport({
      holders: {
        ...makeReport().holders,
        totalHolders: null,
        top10ConcentrationPct: null,
        largestHolderPct: null,
        creatorConcentrationPct: 0,
        creatorState: 'unavailable',
        sampleStatus: 'unavailable',
        bundlerHolderCount: null,
        bundlerHoldingPct: null,
        checks: [],
      },
      liquidity: {
        ...makeReport().liquidity,
        lpLockedPct: 95,
        lpScope: 'fallback_pool',
        checks: [],
      },
    })
  );
  assert.equal(unverifiedMetrics.totalHoldersValue, 'UNAVAILABLE');
  assert.equal(unverifiedMetrics.totalHoldersTone, 'unavailable');
  const devTile = unverifiedMetrics.distribution.find((m) => m.id === 'dev_holdings');
  assert.equal(devTile?.value, 'UNAVAILABLE');
  assert.equal(devTile?.tone, 'unavailable');
  // Fallback pool LP must be warning, never positive
  const lpFallback = unverifiedMetrics.launchAndLiquidity.find((m) => m.id === 'lp_locked_burned');
  assert.equal(lpFallback?.tone, 'warning');

  // 2. Verified Solana report with verified zero Dev Holdings + primary pool LP lock
  const solMetrics = buildPresentedMetricSections(makeReport());
  assert.equal(solMetrics.distribution.find((m) => m.id === 'total_holders')?.value, '12,450');
  assert.equal(solMetrics.distribution.find((m) => m.id === 'dev_holdings')?.tone, 'positive');
  assert.equal(solMetrics.distribution.find((m) => m.id === 'bundle_wallet_holdings')?.value, '0.00%');
  assert.ok(solMetrics.launchAndLiquidity.some((m) => m.id === 'bonded_curve_status'));

  // 3. EVM report hides Solana-only Bundle Wallet Holdings & Bonded Curve Status and surfaces Contract Verified when provided
  const evmReport = makeReport({
    chain: 'BASE',
    chainLabel: 'Base',
    ecosystem: 'evm',
    canonicalAddress: EVM_ADDR.toLowerCase(),
    overview: {
      ...makeReport().overview,
      chain: 'BASE',
      chainLabel: 'Base',
      ecosystem: 'evm',
      contractAddress: EVM_ADDR.toLowerCase(),
      primaryPairAddress: EVM_PAIR,
      primaryPairUrl: `https://dexscreener.com/base/${EVM_PAIR}`,
    },
    contractSecurity: {
      ecosystem: 'evm',
      indicators: [{ id: 'open_source', label: 'Source Code Verified', value: 'Verified', status: 'PASS' }],
      checks: [],
    },
  });
  const evmMetrics = buildPresentedMetricSections(evmReport);
  assert.equal(evmMetrics.distribution.length, 4);
  assert.equal(evmMetrics.distribution.some((m) => m.id === 'total_holders'), true);
  assert.equal(evmMetrics.distribution.some((m) => m.id === 'bundle_wallet_holdings'), false);
  assert.equal(evmMetrics.launchAndLiquidity.some((m) => m.id === 'bonded_curve_status'), false);
  const verifiedTile = evmMetrics.launchAndLiquidity.find((m) => m.id === 'contract_verified');
  assert.equal(verifiedTile?.value, 'Verified');
  assert.equal(verifiedTile?.tone, 'positive');
});

test('UI Refactor [Search Component DOM]: aria-pressed network group, removed helper copy, clipboard failure & clear action', async () => {
  let clearedCount = 0;
  let lastSubmit = null;
  const origClipboard = navigator.clipboard;

  // Clipboard permission rejection must not break typing or submit
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      readText: async () => {
        throw new Error('Permission denied');
      },
      writeText: async () => {},
    },
  });

  const view = await mountWithNext(
    React.createElement(TrenchScannerCard, {
      variant: 'compact',
      initialCa: SOL_MINT,
      initialChain: 'SOLANA',
      onScanSubmit: (ca, chain) => {
        lastSubmit = { ca, chain };
      },
      onClearInput: () => {
        clearedCount += 1;
      },
    })
  );

  try {
    const text = view.container.textContent || '';
    assert.equal(text.includes('Chain will be resolved automatically'), false);
    const group = view.container.querySelector('[role="group"]');
    assert.ok(group, 'Network selector must use role="group" with accessible label');
    assert.equal(group.getAttribute('aria-label'), 'Select blockchain network');
    assert.equal(view.container.querySelector('[role="radiogroup"]'), null);
    assert.equal(
      view.container.querySelector('[data-testid="scanner-chain-SOLANA"]')?.getAttribute('aria-pressed'),
      'true'
    );
    assert.equal(
      view.container.querySelector('[data-testid="scanner-chain-AUTO"]')?.getAttribute('aria-pressed'),
      'false'
    );

    // Trigger paste error -> handled gracefully via role="status"
    const pasteBtn = view.container.querySelector('[data-testid="scanner-paste-btn"]');
    await act(async () => {
      pasteBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.ok(view.container.querySelector('[role="status"]')?.textContent?.includes('Clipboard permission denied'));

    // Trigger clear button -> resets input and calls onClearInput
    const clearBtn = view.container.querySelector('[data-testid="scanner-clear-btn"]');
    assert.ok(clearBtn);
    await act(async () => {
      clearBtn.click();
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(clearedCount, 1);
    assert.equal(view.container.querySelector('input[name="ca"]').value, '');

    // Loading state prevents duplicate submissions and sets aria-busy
    await view.rerender(
      React.createElement(TrenchScannerCard, {
        variant: 'compact',
        initialCa: SOL_MINT,
        initialChain: 'SOLANA',
        loading: true,
        onScanSubmit: (ca, chain) => {
          lastSubmit = { ca, chain };
        },
      })
    );
    const submitBtn = view.container.querySelector('[data-testid="scanner-submit-btn"]');
    assert.equal(submitBtn.getAttribute('aria-busy'), 'true');
    assert.equal(submitBtn.disabled, true);
    assert.equal(lastSubmit, null);
  } finally {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: origClipboard,
    });
    await view.unmount();
  }
});

test('UI Refactor [Results View DOM]: header score badge, copy error resilience, interactive drawers, and zero RugCheck override', async () => {
  const origFetch = globalThis.fetch;
  const origClipboard = navigator.clipboard;

  try {
    // 1. Report where TRENCHLABS score is UNVERIFIED/null while RugCheck is GOOD -> Score: UNVERIFIED preserved + no override
    const report = makeReport({
      decision: {
        verdict: 'INSUFFICIENT DATA',
        explanation: 'Evidence insufficient for trade verdict.',
        primaryReason: 'Provider incomplete.',
        riskSummary: '1 passed · 0 warnings · 1 unavailable',
        confidence: 'LOW',
        completeness: 'partial',
      },
      assessment: {
        ...makeReport().assessment,
        classification: 'UNVERIFIED',
        classificationStatus: 'UNVERIFIED',
        score: null,
        confidence: 'LOW',
        completeness: 'partial',
        unavailableAreas: [
          { title: 'Liquidity Depth', category: 'DEX & Liquidity', reason: 'Missing pair snapshot.' },
        ],
      },
      contractSecurity: {
        ecosystem: 'solana',
        indicators: [],
        checks: [
          {
            id: 'auth_mint_control',
            category: 'contract_security',
            status: 'PASS',
            title: 'Mint Authority Control',
            summary: 'Mint authority revoked.',
            whatDetected: 'No active mint authority.',
            whyItMatters: 'Prevents supply dilution.',
            potentialRisk: 'None.',
          },
        ],
      },
    });

    globalThis.fetch = async () =>
      new Response(JSON.stringify(report), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    // Reject clipboard writes to verify copy-failure resilience
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: async () => '',
        writeText: async () => {
          throw new Error('Clipboard write blocked');
        },
      },
    });

    const routerEvents = [];
    const view = await mountWithNext(
      React.createElement(ScannerResultsView),
      `ca=${encodeURIComponent(SOL_MINT)}`,
      routerEvents
    );

    try {
      assert.equal(view.container.querySelector('[data-testid="scanner-trade-verdict"]')?.textContent?.trim(), 'INSUFFICIENT DATA');
      assert.equal(view.container.querySelector('[data-testid="scanner-trenchlabs-rating"]')?.textContent?.trim(), 'UNVERIFIED');
      assert.equal(view.container.querySelector('[data-testid="scanner-score-badge"]')?.textContent?.trim(), 'Score: UNVERIFIED');
      assert.equal(view.container.querySelector('[data-testid="scanner-rugcheck-score"]'), null);
      assert.equal(view.container.querySelector('[data-testid="scanner-rugcheck-rating"]')?.textContent?.trim(), 'GOOD');

      // Single compact CA + copy pill with complete underlying address
      const caPill = view.container.querySelector('[data-testid="scanner-ca-pill"]');
      assert.equal(caPill?.getAttribute('data-full-address'), SOL_MINT);
      assert.ok((caPill?.textContent || '').includes('So1111…1112'));

      // Explorer, DexScreener & BubbleMaps links validated
      assert.equal(
        view.container.querySelector('[data-testid="scanner-link-explorer"]')?.getAttribute('href'),
        `https://solscan.io/token/${SOL_MINT}`
      );
      assert.equal(
        view.container.querySelector('[data-testid="scanner-link-bubblemaps"]')?.getAttribute('href'),
        `https://app.bubblemaps.io/sol/token/${SOL_MINT}`
      );

      // Copy error state is surfaced accessibly without crashing
      const copyBtn = view.container.querySelector('[data-testid="scanner-copy-ca"]');
      await act(async () => {
        copyBtn.click();
        await new Promise((r) => setTimeout(r, 20));
      });
      assert.ok((copyBtn.textContent || '').includes('Failed'));

      // Warnings, PASS and INFO drawers expand/collapse accessibly
      const warningsBtn = view.container.querySelector('[data-testid="scanner-signals-warnings-btn"]');
      const warningsDrawer = view.container.querySelector('[data-testid="scanner-signals-warnings-drawer"]');
      assert.equal(warningsBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(warningsDrawer.hasAttribute('hidden'), true);

      await act(async () => {
        warningsBtn.click();
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.equal(warningsBtn.getAttribute('aria-expanded'), 'true');
      assert.equal(warningsDrawer.hasAttribute('hidden'), false);
      assert.ok((warningsDrawer.textContent || '').includes('No warnings or critical risk findings'));

      const passBtn = view.container.querySelector('[data-testid="scanner-signals-pass-btn"]');
      const passDrawer = view.container.querySelector('[data-testid="scanner-signals-pass-drawer"]');
      assert.equal(passBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(passDrawer.hasAttribute('hidden'), true);

      await act(async () => {
        passBtn.click();
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.equal(passBtn.getAttribute('aria-expanded'), 'true');
      assert.equal(warningsBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(warningsDrawer.hasAttribute('hidden'), true);
      assert.equal(passDrawer.hasAttribute('hidden'), false);
      assert.ok((passDrawer.textContent || '').includes('Mint Authority Control'));

      const infoBtn = view.container.querySelector('[data-testid="scanner-signals-info-btn"]');
      const infoDrawer = view.container.querySelector('[data-testid="scanner-signals-info-drawer"]');
      await act(async () => {
        infoBtn.click();
        await new Promise((r) => setTimeout(r, 15));
      });
      assert.equal(infoBtn.getAttribute('aria-expanded'), 'true');
      assert.equal(passBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(infoDrawer.hasAttribute('hidden'), false);
      assert.ok((infoDrawer.textContent || '').includes('Liquidity Depth'));
    } finally {
      await view.unmount();
    }
  } finally {
    globalThis.fetch = origFetch;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: origClipboard,
    });
  }
});
