import { expect, test } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const EVM_ADDR = '0x532f27101965dd16442E59d40670FaF5eBB142E4';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';

function buildSolReport(overrides: Record<string, unknown> = {}) {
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
      name: 'Wrapped SOL',
      symbol: 'SOL',
      contractAddress: SOL_MINT,
      chain: 'SOLANA',
      chainLabel: 'Solana',
      ecosystem: 'solana',
      pairCreatedAt: '2026-06-01T00:00:00.000Z',
      pairAgeSeconds: 86_400 * 180,
      priceUsd: 145.25,
      marketCapUsd: 65_000_000,
      fdvUsd: 65_000_000,
      liquidityUsd: 8_500_000,
      volume24hUsd: 12_000_000,
      priceChange24hPct: 3.25,
      primaryPairAddress: SOL_PAIR,
      primaryPairUrl: `https://dexscreener.com/solana/${SOL_PAIR}`,
      quoteSymbol: 'USDC',
      dexName: 'Raydium',
      imageUrl: null,
      websites: [],
      socials: [],
    },
    decision: {
      verdict: 'PROCEED WITH CAUTION',
      explanation: 'Moderate risk flags observed.',
      primaryReason: 'Top holder distribution requires review.',
      riskSummary: '2 passed · 1 warning · 0 failed',
      confidence: 'HIGH',
      completeness: 'complete',
    },
    assessment: {
      classification: 'MEDIUM',
      classificationStatus: 'SCORED',
      score: 72,
      confidence: 'HIGH',
      completeness: 'complete',
      summaryText: 'Moderate risk profile.',
      lowRiskNotice: null,
      providerNotice: null,
      counts: { pass: 2, warn: 1, fail: 0, unavailable: 1 },
      criticalAlerts: [],
      keyFindings: [
        {
          id: 'hold_top10_concentration',
          category: 'holders',
          status: 'WARN',
          title: 'Top 10 Concentration',
          summary: 'Elevated top-10 concentration.',
          whatDetected: 'Top 10 wallets hold 31.20%.',
          whyItMatters: 'Large holders increase volatility.',
          potentialRisk: 'Supply concentration.',
        },
      ],
      unavailableAreas: [],
      disclaimer:
        'TRENCHLABS provides read-only on-chain research for informational purposes only.',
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
      totalHolders: 50_000,
      top10ConcentrationPct: 31.2,
      largestHolderPct: 8.1,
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
          status: 'WARN',
          title: 'Top 10 Concentration',
          summary: 'Elevated top-10 concentration.',
          whatDetected: 'Top 10 wallets hold 31.20%.',
          whyItMatters: 'Large holders increase volatility.',
          potentialRisk: 'Supply concentration.',
        },
        {
          id: 'hold_creator_concentration',
          category: 'holders',
          status: 'PASS',
          title: 'Creator Holdings',
          summary: 'Verified zero creator balance.',
          whatDetected: '0.00% held by creator.',
          whyItMatters: 'No creator sell overhang.',
          potentialRisk: 'None.',
        },
      ],
    },
    liquidity: {
      dexName: 'Raydium',
      primaryPairAddress: SOL_PAIR,
      primaryPairUrl: `https://dexscreener.com/solana/${SOL_PAIR}`,
      quoteSymbol: 'USDC',
      liquidityUsd: 8_500_000,
      marketCapUsd: 65_000_000,
      liquidityToMcapRatioPct: 13.08,
      lpLockedPct: 99,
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
          id: 'liq_lp_lock_burn',
          category: 'liquidity',
          status: 'PASS',
          title: 'LP Lock / Burn Status',
          summary: '99.00% primary pool LP locked.',
          whatDetected: '99.00% locked.',
          whyItMatters: 'Strong liquidity permanence.',
          potentialRisk: 'Minimal.',
        },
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
          whyItMatters: 'Fixed token supply.',
          potentialRisk: 'None.',
        },
      ],
    },
    tradingRisks: {
      ecosystem: 'solana',
      indicators: [],
      checks: [
        {
          id: 'trade_exec_unknown',
          category: 'trading_risks',
          status: 'UNAVAILABLE',
          title: 'Trading Execution Check',
          summary: 'Unavailable from provider.',
          whatDetected: 'Insufficient upstream execution fields.',
          whyItMatters: 'Cannot confirm hidden execution hooks.',
          potentialRisk: 'Unknown.',
        },
      ],
    },
    ...overrides,
  };
}

function buildEvmReport() {
  return buildSolReport({
    chain: 'BASE',
    chainLabel: 'Base',
    ecosystem: 'evm',
    canonicalAddress: EVM_ADDR.toLowerCase(),
    resolvedFrom: 'evm_address',
    overview: {
      name: 'Brett',
      symbol: 'BRETT',
      contractAddress: EVM_ADDR.toLowerCase(),
      chain: 'BASE',
      chainLabel: 'Base',
      ecosystem: 'evm',
      pairCreatedAt: '2026-04-01T00:00:00.000Z',
      pairAgeSeconds: 86_400 * 240,
      priceUsd: 0.08,
      marketCapUsd: 24_000_000,
      fdvUsd: 24_000_000,
      liquidityUsd: 650_000,
      volume24hUsd: 400_000,
      priceChange24hPct: -1.5,
      primaryPairAddress: EVM_PAIR,
      primaryPairUrl: `https://dexscreener.com/base/${EVM_PAIR}`,
      quoteSymbol: 'WETH',
      dexName: 'Uniswap',
      imageUrl: null,
      websites: [],
      socials: [],
    },
    rugCheck: {
      rugCheckScore: null,
      rugCheckScoreNormalised: null,
      rugCheckRating: null,
      rugCheckStatus: 'UNAVAILABLE',
      rugCheckSource: null,
      scaleDescription: '',
      disclaimer:
        'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
    },
    holders: {
      totalHolders: 18_500,
      top10ConcentrationPct: 22.5,
      largestHolderPct: 6.4,
      creatorConcentrationPct: null,
      creatorState: 'unavailable',
      creatorAttribution: 'unavailable',
      creatorUpperBoundPct: null,
      sampleStatus: 'complete',
      excludedSystemHoldersCount: 1,
      insiderNetworksDetected: null,
      bundlerHolderCount: null,
      bundlerHoldingPct: null,
      checks: [],
    },
    liquidity: {
      dexName: 'Uniswap',
      primaryPairAddress: EVM_PAIR,
      primaryPairUrl: `https://dexscreener.com/base/${EVM_PAIR}`,
      quoteSymbol: 'WETH',
      liquidityUsd: 650_000,
      marketCapUsd: 24_000_000,
      liquidityToMcapRatioPct: 2.71,
      lpLockedPct: 92,
      lpScope: 'primary_pool_matched',
      poolConsistency: 'consistent',
      sameChainPoolCount: 1,
      primaryPoolSharePct: 100,
      dexPaidStatus: { status: 'not_detected', approvedOrderCount: 0, disclaimer: 'Info only.' },
      bondingCurve: {
        status: 'unavailable',
        label: 'UNAVAILABLE',
        launchpad: null,
        detail: null,
      },
      checks: [],
    },
    contractSecurity: {
      ecosystem: 'evm',
      indicators: [{ id: 'open_source', label: 'Source Code Verified', value: 'Verified', status: 'PASS' }],
      checks: [],
    },
  });
}

test.describe('Public CA Scanner — Refactored UI Across 5 Responsive Widths', () => {
  const WIDTHS = [
    { width: 320, height: 740 },
    { width: 375, height: 812 },
    { width: 768, height: 1024 },
    { width: 1024, height: 800 },
    { width: 1440, height: 900 },
  ];

  test('All 5 responsive breakpoints pass layout, accessibility, drawers, external links, and chain filtering', async ({
    browser,
  }) => {
    for (const vp of WIDTHS) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      try {
        await page.route('**/api/scan/report**', async (route) => {
          const url = new URL(route.request().url());
          const ca = url.searchParams.get('ca') || '';
          const body =
            ca.toLowerCase() === EVM_ADDR.toLowerCase() ? buildEvmReport() : buildSolReport();
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(body),
          });
        });

        // 1. Solana report at current width
        await page.goto(`${BASE_URL}/scanner?ca=${SOL_MINT}`, { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId('scanner-external-links').getByTestId('scanner-trade-verdict')).toHaveText('PROCEED WITH CAUTION');
        const assessmentBar = page.getByTestId('scanner-rugcheck-assessment');
        const tlRatingBadge = assessmentBar.getByTestId('scanner-trenchlabs-rating');
        const scoreBadge = assessmentBar.getByTestId('scanner-score-badge');
        await expect(tlRatingBadge).toHaveText('MEDIUM');
        await expect(scoreBadge).toHaveText('Score: 72/100');
        const [tlRect, scoreRect] = await Promise.all([tlRatingBadge.boundingBox(), scoreBadge.boundingBox()]);
        expect(tlRect && scoreRect && tlRect.x + tlRect.width <= scoreRect.x + 2).toBe(true);
        await expect(page.getByTestId('scanner-ca-pill')).toContainText('So1111…1112');
        await expect(page.getByTestId('scanner-link-explorer')).toHaveAttribute(
          'href',
          `https://solscan.io/token/${SOL_MINT}`
        );
        await expect(page.getByTestId('scanner-link-bubblemaps')).toHaveAttribute(
          'href',
          `https://app.bubblemaps.io/sol/token/${SOL_MINT}`
        );
        await expect(page.getByTestId('scanner-total-holders-value-tile')).toContainText('Total Holders');
        await expect(page.getByTestId('scanner-total-holders-value')).toHaveText('50,000');

        // Helper paragraph must be removed
        await expect(page.locator('body')).not.toContainText('Chain will be resolved automatically');

        // Single mint primary button on screen
        const mintButtonCount = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('a, button')).filter((el) => {
            const cls = (el.className?.toString() || '').split(/\s+/);
            if (!cls.includes('bg-mint-400')) return false;
            const style = window.getComputedStyle(el);
            const rect = el.getBoundingClientRect();
            return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0;
          }).length;
        });
        expect(mintButtonCount, `width=${vp.width}: single mint CTA`).toBe(1);

        // All 3 Decision Signal cards share equal height before opening any drawer
        const warningsBtn = page.getByTestId('scanner-signals-warnings-btn');
        const passBtn = page.getByTestId('scanner-signals-pass-btn');
        const infoBtn = page.getByTestId('scanner-signals-info-btn');
        const [wBox, pBox, iBox] = await Promise.all([
          warningsBtn.boundingBox(),
          passBtn.boundingBox(),
          infoBtn.boundingBox(),
        ]);
        expect(wBox && pBox && iBox).toBeTruthy();
        expect(Math.abs((wBox?.height ?? 0) - (pBox?.height ?? 0))).toBeLessThanOrEqual(1);
        expect(Math.abs((pBox?.height ?? 0) - (iBox?.height ?? 0))).toBeLessThanOrEqual(1);

        // Expand Warnings, PASS, and INFO drawers via keyboard/click and ensure no clipping or horizontal overflow
        await warningsBtn.focus();
        await page.keyboard.press('Enter');
        await expect(warningsBtn).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByTestId('scanner-signals-warnings-drawer')).toBeVisible();
        await expect(page.getByTestId('scanner-signals-warnings-drawer')).toContainText('Top 10 Concentration');

        await passBtn.focus();
        await page.keyboard.press('Enter');
        await expect(passBtn).toHaveAttribute('aria-expanded', 'true');
        await expect(warningsBtn).toHaveAttribute('aria-expanded', 'false');
        await expect(page.getByTestId('scanner-signals-pass-drawer')).toBeVisible();
        await expect(page.getByTestId('scanner-signals-pass-drawer')).toContainText('Mint Authority Control');

        await infoBtn.click();
        await expect(infoBtn).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByTestId('scanner-signals-info-drawer')).toBeVisible();
        await expect(page.getByTestId('scanner-signals-info-drawer')).toContainText('Trading Execution Check');

        const solLayout = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth > window.innerWidth;
          const report = document.querySelector('[data-testid="scanner-report"]');
          const drawer = document.querySelector('[data-testid="scanner-signals-info-drawer"]');
          const rRect = report?.getBoundingClientRect();
          const dRect = drawer?.getBoundingClientRect();
          const style = report ? window.getComputedStyle(report) : null;
          return {
            overflow,
            viewportWidth: window.innerWidth,
            reportRight: rRect ? rRect.right : 0,
            drawerRight: dRect ? dRect.right : 0,
            boxShadow: style?.boxShadow || '',
            backdropFilter: style?.backdropFilter || '',
            backgroundImage: style?.backgroundImage || '',
          };
        });
        expect(solLayout.overflow, `width=${vp.width} SOL overflow`).toBe(false);
        expect(solLayout.reportRight).toBeLessThanOrEqual(solLayout.viewportWidth + 1);
        expect(solLayout.drawerRight).toBeLessThanOrEqual(solLayout.viewportWidth + 1);
        expect(solLayout.boxShadow).toBe('none');
        expect(solLayout.backdropFilter).toBe('none');
        expect(solLayout.backgroundImage).toBe('none');

        // 2. Clear action on /scanner returns cleanly to idle without stale report
        await page.getByTestId('scanner-clear-btn').click();
        await page.waitForURL(`${BASE_URL}/scanner`);
        await expect(page.getByTestId('scanner-report')).toHaveCount(0);

        // 3. EVM report filters out Solana-only metrics cleanly
        await page.goto(`${BASE_URL}/scanner?ca=${EVM_ADDR}&chain=BASE`, {
          waitUntil: 'domcontentloaded',
        });
        await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 15_000 });
        await expect(page.getByTestId('scanner-link-explorer')).toHaveAttribute(
          'href',
          `https://basescan.org/token/${EVM_ADDR.toLowerCase()}`
        );
        await expect(page.getByTestId('scanner-metric-bundle_wallet_holdings')).toHaveCount(0);
        await expect(page.getByTestId('scanner-metric-bonded_curve_status')).toHaveCount(0);
        await expect(page.getByTestId('scanner-metric-contract_verified')).toContainText('Verified');

        const evmOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(evmOverflow, `width=${vp.width} EVM overflow`).toBe(false);
        expect(consoleErrors, `width=${vp.width} consoleErrors`).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });
});
