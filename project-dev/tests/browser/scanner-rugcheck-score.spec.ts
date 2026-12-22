import { expect, test } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const EVM_CA = '0x532f27101965dd16442E59d40670FaF5eBB142E4';

function buildSolReport(rugCheck: Record<string, unknown>) {
  return {
    ok: true,
    status: 'ok',
    chain: 'SOLANA',
    chainLabel: 'Solana',
    ecosystem: 'solana',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cache: { hit: false, ttlSeconds: 30 },
    scannedAt: new Date().toISOString(),
    overview: {
      name: 'Wrapped SOL',
      symbol: 'SOL',
      contractAddress: SOL_MINT,
      chain: 'SOLANA',
      chainLabel: 'Solana',
      ecosystem: 'solana',
      pairCreatedAt: new Date(Date.now() - 120 * 86400 * 1000).toISOString(),
      pairAgeSeconds: 120 * 86400,
      priceUsd: 145.25,
      marketCapUsd: 65000000,
      fdvUsd: 65000000,
      liquidityUsd: 8500000,
      volume24hUsd: 12000000,
      priceChange24hPct: 3.25,
      primaryPairAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      primaryPairUrl: 'https://dexscreener.com/solana/58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      quoteSymbol: 'USDC',
      dexName: 'raydium',
      imageUrl: null,
      websites: ['https://solana.com'],
      socials: [{ type: 'twitter', url: 'https://x.com/solana' }],
    },
    decision: {
      verdict: 'PROCEED WITH CAUTION',
      explanation: 'Independent verification and cautious position sizing are advised.',
      primaryReason: 'Moderate liquidity risk observed.',
      riskSummary: '8 passed, 1 warning, 0 failed.',
      confidence: 'HIGH',
      completeness: 'complete',
    },
    assessment: {
      classification: 'MEDIUM',
      classificationStatus: 'SCORED',
      score: 74,
      confidence: 'HIGH',
      completeness: 'complete',
      summaryText: 'Moderate market concentration observed alongside verified controls.',
      lowRiskNotice: null,
      providerNotice: null,
      counts: { pass: 8, warn: 1, fail: 0, unavailable: 0 },
      criticalAlerts: [],
      keyFindings: [],
      unavailableAreas: [],
      disclaimer:
        'TRENCHLABS provides read-only on-chain research for informational purposes only.',
    },
    rugCheck,
    ownership: { checks: [], securityNotice: null },
    liquidity: {
      liquidityUsd: 8500000,
      volume24hUsd: 12000000,
      volumeLiquidityRatio: 1.41,
      lpLockedPct: 99,
      lpScope: 'Primary pair pool LP lock verified at 99%.',
      dexPaidStatus: { status: 'paid', label: 'Paid', note: 'DexScreener verified', timestamp: null },
      bondingCurve: { isBondingCurve: false, platform: null, state: 'graduated', label: 'Graduated' },
      checks: [],
    },
    holders: {
      totalHolders: 50000,
      largestHolderPct: 3.1,
      top10ConcentrationPct: 12.4,
      creatorBalancePct: 0,
      insiderNetworksDetected: 0,
      bundlerCount: 0,
      bundlerHoldingPct: 0,
      topHolders: [],
      checks: [],
      note: 'Top-10 ordinary holders account for 12.4%.',
    },
    tradingRisks: { checks: [], summaryText: 'All checked trading controls passed.' },
    sources: {
      marketData: { provider: 'dexscreener', status: 'available' },
      securityAnalysis: { provider: 'rugcheck', status: 'available', fallbackUsed: false },
    },
  };
}

test.describe('Public CA Scanner — RugCheck Score UI (Desktop & Mobile)', () => {
  test('Renders GOOD, FAIR, RUG and UNAVAILABLE RugCheck states cleanly across 1280x800 and 390x844', async ({
    browser,
  }) => {
    const viewports = [
      { label: 'desktop-1280x800', width: 1280, height: 800 },
      { label: 'mobile-390x844', width: 390, height: 844 },
    ];

    const states = [
      {
        mode: 'GOOD',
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
        expectBadge: 'GOOD',
        expectScore: '101',
      },
      {
        mode: 'FAIR',
        rugCheck: {
          rugCheckScore: 2500,
          rugCheckScoreNormalised: 31,
          rugCheckRating: 'FAIR',
          rugCheckStatus: 'AVAILABLE',
          rugCheckSource: 'rugcheck',
          scaleDescription: 'Lower RugCheck score indicates lower detected risk.',
          disclaimer:
            'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
        },
        expectBadge: 'FAIR',
        expectScore: '2,500',
      },
      {
        mode: 'RUG',
        rugCheck: {
          rugCheckScore: 16483,
          rugCheckScoreNormalised: 57,
          rugCheckRating: 'RUG',
          rugCheckStatus: 'AVAILABLE',
          rugCheckSource: 'rugcheck',
          scaleDescription: 'Lower RugCheck score indicates lower detected risk.',
          disclaimer:
            'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
        },
        expectBadge: 'RUG',
        expectScore: '16,483',
      },
      {
        mode: 'UNAVAILABLE',
        rugCheck: {
          rugCheckScore: null,
          rugCheckScoreNormalised: null,
          rugCheckRating: null,
          rugCheckStatus: 'UNAVAILABLE',
          rugCheckSource: null,
          scaleDescription: null,
          disclaimer:
            'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
        },
        expectBadge: null,
        expectScore: null,
      },
    ];

    for (const vp of viewports) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      const consoleErrors: string[] = [];
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });

      try {
        let activeRugCheck = states[0].rugCheck;

        await page.route('**/api/scan/report**', async (route) => {
          const url = new URL(route.request().url());
          const ca = url.searchParams.get('ca') || '';
          if (ca.toLowerCase() === EVM_CA.toLowerCase()) {
            await route.fulfill({
              status: 200,
              contentType: 'application/json',
              body: JSON.stringify(
                buildSolReport({
                  rugCheckScore: null,
                  rugCheckScoreNormalised: null,
                  rugCheckRating: null,
                  rugCheckStatus: 'UNAVAILABLE',
                  rugCheckSource: null,
                  scaleDescription: null,
                  disclaimer:
                    'RugCheck is an independent third-party security assessment. Its score is separate from the TRENCHLABS risk assessment.',
                })
              ),
            });
            return;
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(buildSolReport(activeRugCheck)),
          });
        });

        for (const scenario of states) {
          activeRugCheck = scenario.rugCheck;
          await page.goto(`${BASE_URL}/scanner?ca=${SOL_MINT}&mock=${scenario.mode}`, {
            waitUntil: 'domcontentloaded',
          });
          await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });

          const card = page.getByTestId('scanner-rugcheck-assessment');
          await expect(card).toBeVisible();
          await expect(page.getByTestId('scanner-rugcheck-disclaimer')).toHaveCount(0);
          await expect(card.getByTestId('scanner-score-badge')).toBeVisible();

          if (scenario.expectBadge && scenario.expectScore) {
            await expect(card).toContainText('RUGCHECK SECURITY ASSESSMENT');
            await expect(page.getByTestId('scanner-rugcheck-rating')).toContainText(
              scenario.expectBadge
            );
            await expect(page.getByTestId('scanner-rugcheck-score')).toHaveCount(0);
            await expect(page.getByTestId('scanner-rugcheck-unavailable')).toHaveCount(0);
          } else {
            await expect(card).toContainText('TRENCHLABS ASSESSMENT');
            await expect(page.getByTestId('scanner-rugcheck-unavailable')).toHaveCount(0);
            await expect(page.getByTestId('scanner-rugcheck-score')).toHaveCount(0);
            await expect(page.getByTestId('scanner-rugcheck-rating')).toHaveCount(0);
          }

          // Zero glow/glass/gradient/clipping and zero horizontal overflow
          const layoutMetrics = await page.evaluate(() => {
            const overflow = document.documentElement.scrollWidth > window.innerWidth;
            const el = document.querySelector('[data-testid="scanner-rugcheck-assessment"]');
            const rect = el ? el.getBoundingClientRect() : null;
            const style = el ? window.getComputedStyle(el) : null;
            return {
              overflow,
              width: rect ? rect.width : 0,
              height: rect ? rect.height : 0,
              right: rect ? rect.right : 0,
              viewportWidth: window.innerWidth,
              boxShadow: style ? style.boxShadow : '',
              backdropFilter: style ? style.backdropFilter : '',
              backgroundImage: style ? style.backgroundImage : '',
            };
          });
          expect(layoutMetrics.overflow, `${vp.label} ${scenario.mode} horizontal overflow`).toBe(false);
          expect(layoutMetrics.width).toBeGreaterThan(200);
          expect(layoutMetrics.height).toBeGreaterThan(56);
          expect(layoutMetrics.right).toBeLessThanOrEqual(layoutMetrics.viewportWidth + 1);
          expect(layoutMetrics.boxShadow).toBe('none');
          expect(layoutMetrics.backdropFilter).toBe('none');
          expect(layoutMetrics.backgroundImage).toBe('none');
        }

        expect(consoleErrors, `${vp.label} console errors`).toEqual([]);
      } finally {
        await ctx.close();
      }
    }
  });
});
