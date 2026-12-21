import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const EVM_CA = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

function buildMockSolReport(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    status: 'ok',
    chain: 'SOLANA',
    chainLabel: 'Solana',
    ecosystem: 'solana',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cache: { hit: false, ttlSeconds: 45 },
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
      explanation:
        'Moderate risk flags or partial metric coverage were observed. Independent verification and cautious position sizing are advised.',
      primaryReason:
        'Elevated trading risk detected: Automated safety checks flagged elevated trading friction.',
      riskSummary: '8 passed, 2 warnings, 0 failed.',
      confidence: 'HIGH',
      completeness: 'complete',
    },
    assessment: {
      classification: 'MEDIUM',
      classificationStatus: 'SCORED',
      score: 68,
      confidence: 'HIGH',
      completeness: 'complete',
      summaryText: 'Moderate trading risk observed alongside verified liquidity and authority checks.',
      lowRiskNotice: null,
      providerNotice: null,
      counts: { pass: 8, warn: 2, fail: 0, unavailable: 0 },
      criticalAlerts: [],
      keyFindings: [
        {
          id: 'mint_revoked',
          category: 'contract_security',
          status: 'PASS',
          title: 'Mint authority disabled',
          summary: 'No active mint authority was detected.',
          whatDetected: 'Mint authority is revoked.',
          whyItMatters: 'Prevents arbitrary supply inflation.',
          potentialRisk: 'Low supply-expansion risk.',
        },
        {
          id: 'trading_elevated',
          category: 'trading_risks',
          status: 'WARN',
          title: 'Elevated trading risk detected',
          summary: 'Trading friction signals warrant manual verification before interacting.',
          whatDetected: 'Automated safety checks flagged elevated trading friction.',
          whyItMatters: 'May affect effective entry or exit value.',
          potentialRisk: 'Review live pool execution terms carefully.',
        },
      ],
      unavailableAreas: [],
      disclaimer: 'Automated public research report only. Not financial advice or a safety guarantee.',
    },
    holders: {
      totalHolders: 120000,
      top10ConcentrationPct: 14.5,
      largestHolderPct: 4.2,
      creatorConcentrationPct: null,
      creatorState: 'below_top_holders',
      creatorUpperBoundPct: 1.5,
      sampleStatus: 'complete',
      excludedSystemHoldersCount: 1,
      insiderNetworksDetected: 0,
      bundlerHolderCount: 0,
      bundlerHoldingPct: 0,
      checks: [],
    },
    liquidity: {
      dexName: 'raydium',
      primaryPairAddress: '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      primaryPairUrl: 'https://dexscreener.com/solana/58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2',
      quoteSymbol: 'USDC',
      liquidityUsd: 8500000,
      marketCapUsd: 65000000,
      liquidityToMcapRatioPct: 13.08,
      lpLockedPct: 98.5,
      lpScope: 'primary_pool_matched',
      poolConsistency: 'consistent',
      sameChainPoolCount: 3,
      primaryPoolSharePct: 94.2,
      dexPaidStatus: {
        status: 'paid',
        approvedOrderCount: 1,
        disclaimer: 'DexScreener boosted/profile order recorded; does not verify token safety.',
      },
      bondingCurve: {
        status: 'not_applicable',
        label: 'Direct DEX (No Curve)',
        launchpad: null,
        detail: 'Launched directly on DEX pool',
      },
      checks: [],
    },
    contractSecurity: {
      ecosystem: 'solana',
      indicators: [
        { id: 'mint_auth', label: 'Mint Authority', value: 'Revoked', status: 'PASS' },
        { id: 'freeze_auth', label: 'Freeze Authority', value: 'Revoked', status: 'PASS' },
      ],
      checks: [],
    },
    tradingRisks: {
      ecosystem: 'solana',
      indicators: [
        { id: 'trading_signal', label: 'Trading Restrictions', value: 'Elevated risk flagged', status: 'WARN' },
      ],
      checks: [],
    },
    ...overrides,
  };
}

test.describe('Stage 5B & Entitlement Landing — Public Scanner & Navigation Verification', () => {
  for (const vp of [
    { name: 'desktop-1440', width: 1440, height: 900, mobile: false },
    { name: 'mobile-375', width: 375, height: 812, mobile: true },
    { name: 'mobile-320', width: 320, height: 700, mobile: true },
  ] as const) {
    test(`${vp.name}: Landing displays visible CA Scanner card, removes 4 old blocks, shows updated tier copy, and links nav/footer to /scanner`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      try {
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

        // Zero horizontal overflow
        const hasOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth
        );
        expect(hasOverflow, `${vp.name} zero horizontal overflow`).toBe(false);

        // Scanner card visible on landing page hero with non-zero box
        const hero = page.locator('#hero-section');
        const scannerCard = hero.getByTestId('trench-scanner-card');
        await expect(scannerCard).toBeVisible({ timeout: 15_000 });
        await expect(scannerCard).toContainText('CA SECURITY SCANNER');
        await expect(scannerCard.getByTestId('scanner-submit-btn')).toBeVisible();
        const cardBox = await scannerCard.boundingBox();
        expect(cardBox && cardBox.width >= 260 && cardBox.height >= 120).toBe(true);

        // Removed 4-card feature strip must NOT reappear
        for (const removed of [
          'MEMBER ACCESS',
          'TRADE INTELLIGENCE',
          'MULTI-CHAIN COVERAGE',
          'NON-CUSTODIAL EXECUTION',
        ]) {
          await expect(hero).not.toContainText(removed);
        }

        // Landing TierSection + Access Comparison updated to $25 / $100 / 60 days / 40% / Free Scanner
        const tierSection = page.locator('#choose-your-access');
        await expect(tierSection).toContainText('$25');
        await expect(tierSection).toContainText('$100');
        await expect(tierSection).toContainText('60 days');
        await expect(tierSection).toContainText('Public CA Scanner');
        await expect(tierSection).not.toContainText('$20');
        await expect(tierSection).not.toContainText('$250');
        await expect(tierSection).not.toContainText('90 days');
        await expect(tierSection).not.toContainText('5m delay');
        await expect(tierSection).not.toContainText('5-minute delayed');

        // Footer contains /scanner navigation link
        const footerScannerLink = page.locator('footer a[href="/scanner"]');
        await expect(footerScannerLink).toBeVisible();
        await expect(footerScannerLink).toContainText('CA Security Scanner');

        // Header desktop OR mobile drawer SCANNER navigation navigates to /scanner cleanly
        if (!vp.mobile) {
          const headerScannerLink = page.locator('header nav a[href="/scanner"]');
          await expect(headerScannerLink).toBeVisible();
          await headerScannerLink.click();
        } else {
          const menuBtn = page.locator('header button[aria-controls="mobile-navigation-drawer"]');
          await expect(menuBtn).toBeVisible();
          await menuBtn.click();
          const drawerScannerLink = page.locator('#mobile-navigation-drawer a[href="/scanner"]');
          await expect(drawerScannerLink).toBeVisible();
          await drawerScannerLink.click();
        }

        await page.waitForURL(/\/scanner/);
        await expect(page.getByTestId('trench-scanner-card')).toBeVisible();
      } finally {
        await ctx.close();
      }
    });
  }

  test('Public E2E scan workflow: landing -> /scanner, loading, valid SOL report, privacy & zero leak, ambiguous EVM picker, and error states (no wallet/auth required)', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();

    try {
      // 1. Intercept /api/scan/report with controlled delayed SOL success report + error scenarios
      let scenario: 'sol_ok' | 'ambiguous_evm' | 'rate_limited' | 'provider_unavailable' | 'unsupported_chain' = 'sol_ok';
      await page.route('**/api/scan/report**', async (route) => {
        const url = new URL(route.request().url());
        const chain = url.searchParams.get('chain');
        await new Promise((r) => setTimeout(r, 150));

        if (scenario === 'rate_limited') {
          await route.fulfill({
            status: 429,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              status: 'rate_limited',
              error: 'Rate limit reached. Retry after a few seconds.',
              retryAfter: 10,
            }),
          });
          return;
        }
        if (scenario === 'provider_unavailable') {
          await route.fulfill({
            status: 502,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              status: 'provider_unavailable',
              error: 'Upstream security provider temporarily unavailable.',
            }),
          });
          return;
        }
        if (scenario === 'unsupported_chain') {
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: false,
              status: 'unsupported_chain',
              error: 'Unsupported network. Supported chains: Solana, Ethereum, BNB Chain, Base.',
            }),
          });
          return;
        }
        if (scenario === 'ambiguous_evm' && !chain) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              status: 'ambiguous',
              address: EVM_CA,
              candidates: [
                {
                  chain: 'ETHEREUM',
                  chainId: 'ethereum',
                  pairAddress: '0x1111111111111111111111111111111111111111',
                  liquidityUsd: 450000,
                  dexId: 'uniswap',
                  baseSymbol: 'USDC',
                  quoteSymbol: 'WETH',
                },
                {
                  chain: 'BSC',
                  chainId: 'bsc',
                  pairAddress: '0x2222222222222222222222222222222222222222',
                  liquidityUsd: 180000,
                  dexId: 'pancakeswap',
                  baseSymbol: 'USDC',
                  quoteSymbol: 'WBNB',
                },
                {
                  chain: 'BASE',
                  chainId: 'base',
                  pairAddress: '0x3333333333333333333333333333333333333333',
                  liquidityUsd: 320000,
                  dexId: 'aerodrome',
                  baseSymbol: 'USDC',
                  quoteSymbol: 'WETH',
                },
              ],
              message: 'Multiple EVM networks may match this address. Select a network.',
            }),
          });
          return;
        }
        const report =
          chain === 'BASE'
            ? buildMockSolReport({
                chain: 'BASE',
                chainLabel: 'Base',
                ecosystem: 'evm',
                canonicalAddress: EVM_CA.toLowerCase(),
                resolvedFrom: 'evm_address',
              })
            : buildMockSolReport();
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(report),
        });
      });

      // Start on landing page `/` with zero wallet/session
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

      // Client validation rejects garbage input before navigating
      const card = page.getByTestId('trench-scanner-card');
      const input = card.locator('input[name="ca"]');
      await input.fill('invalid-ca!!');
      await card.getByTestId('scanner-submit-btn').click();
      await expect(card.getByTestId('scanner-validation-error')).toBeVisible();

      // Valid SOL input navigates from `/` -> `/scanner?ca=...`, displays loading then public report
      await input.fill(SOL_MINT);
      await card.getByTestId('scanner-submit-btn').click();
      await page.waitForURL(new RegExp(`/scanner\\?ca=${SOL_MINT}`));

      await expect(page.getByTestId('scanner-loading')).toBeVisible({ timeout: 5_000 });
      const report = page.getByTestId('scanner-report');
      await expect(report).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId('scanner-trade-verdict')).toHaveText('PROCEED WITH CAUTION');
      await expect(page.getByTestId('scanner-token-ticker')).toContainText('$SOL');
      await expect(page.getByTestId('scanner-decision-meta')).toBeVisible();
      await expect(page.getByTestId('scanner-decision-explanation')).toBeVisible();
      await expect(page.getByTestId('scanner-decision-signals')).toBeVisible();
      await expect(page.getByTestId('scanner-disclaimer')).toBeVisible();
      await expect(page.getByTestId('scanner-scan-timestamp')).toBeVisible();

      // Verify single unified outer card (`scanner-report` has rounded-card, sections sit inside it)
      await expect(report).toHaveClass(/rounded-card/);
      await expect(page.getByTestId('scanner-trade-decision')).not.toHaveClass(/rounded-card/);
      await expect(page.getByTestId('scanner-token-metrics')).not.toHaveClass(/rounded-card/);

      // Verify Confidence/Data/Scanned sits in the top-right quadrant of the Trade Decision card on desktop
      const cardBox = await page.getByTestId('scanner-trade-decision').boundingBox();
      const metaBox = await page.getByTestId('scanner-decision-meta').boundingBox();
      expect(cardBox && metaBox && metaBox.x >= cardBox.x + cardBox.width / 2 - 40 && metaBox.y <= cardBox.y + 80).toBe(true);

      await expect(page.getByTestId('scanner-token-metrics')).toBeVisible();
      await expect(page.getByTestId('scanner-dex-paid-status')).toContainText(/paid/i);

      // All 13 requested metrics appear cleanly
      for (const label of [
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
      ]) {
        await expect(page.getByTestId('scanner-token-metrics')).toContainText(label);
      }

      // Zero transfer-fee terminology, zero Token-2022 internals, zero raw provider secrets, zero removed sections in rendered UI
      const reportText = (await report.textContent()) || '';
      expect(/transfer fee|Token-2022|feeAuthority|newerTransferFee|olderTransferFee|checkId|scoreFactor/i.test(reportText)).toBe(false);
      for (const removed of [
        'KEY RISK FINDINGS',
        'CONTRACT SECURITY',
        'TRADING RISK ANALYSIS',
        'HOLDER ANALYSIS',
        'DEX & LIQUIDITY INTELLIGENCE',
        'UNAVAILABLE CHECKS & RESEARCH LIMITATIONS',
        'SECURITY SCORE',
      ]) {
        expect(reportText.toUpperCase().includes(removed)).toBe(false);
      }

      // Ambiguous EVM address flow + explicit chain picker
      scenario = 'ambiguous_evm';
      await page.goto(`${BASE_URL}/scanner?ca=${EVM_CA}`, { waitUntil: 'domcontentloaded' });
      const ambiguous = page.getByTestId('scanner-ambiguous');
      await expect(ambiguous).toBeVisible({ timeout: 10_000 });
      await expect(ambiguous).toContainText('$320.00K');
      await ambiguous.getByTestId('scanner-pick-BASE').click();
      await page.waitForURL(new RegExp(`chain=BASE`));
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });

      // Rate-limit (429), Provider unavailable (502), and Unsupported chain (400) states
      for (const errScenario of ['rate_limited', 'provider_unavailable', 'unsupported_chain'] as const) {
        scenario = errScenario;
        await page.goto(`${BASE_URL}/scanner?ca=${SOL_MINT}&nonce=${errScenario}`, {
          waitUntil: 'domcontentloaded',
        });
        await expect(page.getByTestId('scanner-error')).toBeVisible({ timeout: 10_000 });
      }

      // Direct unauthenticated API parity check against real running server (no wallet/auth needed).
      // Note: In production (`next start`) without Upstash Redis, Stage 5A intentionally fails closed with 503;
      // in dev/distributed mode it returns 400. Both routes must match identically with sanitized `{ ok: false }` JSON.
      const [apiBadRes, reportBadRes] = await Promise.all([
        page.request.get(`${BASE_URL}/api/scan?ca=not-a-valid-ca`),
        page.request.get(`${BASE_URL}/api/scan/report?ca=not-a-valid-ca`),
      ]);
      expect([400, 503]).toContain(apiBadRes.status());
      expect(reportBadRes.status()).toBe(apiBadRes.status());
      const [apiBadJson, reportBadJson] = await Promise.all([apiBadRes.json(), reportBadRes.json()]);
      expect(apiBadJson.ok).toBe(false);
      expect(reportBadJson.ok).toBe(false);
      expect(reportBadJson.status).toBe(apiBadJson.status);
    } finally {
      await ctx.close();
    }
  });

  test('Direct /scanner?ca=... navigation, retry after cancellation/failure, enabled controls, and stale-response race guard', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();

    try {
      let attempt = 0;
      await page.route('**/api/scan/report**', async (route) => {
        const url = new URL(route.request().url());
        const ca = url.searchParams.get('ca');

        // Stale-race scenario: SOL is intentionally slower than EVM override
        if (ca === EVM_CA) {
          await new Promise((r) => setTimeout(r, 40));
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(
              buildMockSolReport({
                chain: 'BASE',
                chainLabel: 'Base',
                ecosystem: 'evm',
                canonicalAddress: EVM_CA.toLowerCase(),
                resolvedFrom: 'evm_address',
                overview: {
                  ...buildMockSolReport().overview,
                  name: 'Newer Base Token',
                  symbol: 'NEWB',
                  contractAddress: EVM_CA.toLowerCase(),
                  chain: 'BASE',
                  chainLabel: 'Base',
                  ecosystem: 'evm',
                },
                decision: {
                  verdict: 'AVOID THIS TOKEN',
                  explanation: 'High-severity risk indicators detected across contract, trading, or liquidity checks.',
                  primaryReason: 'Confirmed Honeypot Behavior: Selling is restricted.',
                  riskSummary: '1 critical alert detected.',
                  confidence: 'HIGH',
                  completeness: 'complete',
                },
                assessment: {
                  ...buildMockSolReport().assessment,
                  classification: 'CRITICAL',
                  score: 22,
                },
              })
            ),
          });
          return;
        }

        attempt += 1;
        if (attempt === 1) {
          await route.abort('failed');
          return;
        }

        // Subsequent SOL calls succeed cleanly (delayed slightly on attempt >= 3 when testing supersession)
        const delayMs = attempt >= 3 ? 350 : 60;
        await new Promise((r) => setTimeout(r, delayMs));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(buildMockSolReport()),
        });
      });

      // 1. Direct /scanner?ca=... where first request aborts -> must NOT stay stuck loading or keep form disabled
      await page.goto(`${BASE_URL}/scanner?ca=${SOL_MINT}&chain=SOLANA`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('scanner-error')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('scanner-loading')).toHaveCount(0);
      await expect(page.locator('input[name="ca"]')).toBeEnabled();
      await expect(page.getByTestId('scanner-submit-btn')).toBeEnabled();
      await expect(page.getByTestId('scanner-chain-SOLANA')).toBeEnabled();

      // 2. Click "Try Again" -> recovers cleanly and renders full report with enabled controls
      await page.getByRole('button', { name: /Try Again/i }).click();
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('scanner-trade-verdict')).toHaveText('PROCEED WITH CAUTION');
      await expect(page.getByTestId('scanner-submit-btn')).toBeEnabled();

      // 3. Stale response guard (in-app Back navigation): navigate Base -> slow SOL -> goBack() while SOL in flight
      await page.goto(`${BASE_URL}/scanner?ca=${EVM_CA}&chain=BASE`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });
      await page.locator('input[name="ca"]').fill(SOL_MINT);
      await page.getByTestId('scanner-chain-SOLANA').click();
      await page.getByTestId('scanner-submit-btn').click();
      await expect(page.getByTestId('scanner-loading')).toBeVisible({ timeout: 5_000 });

      await page.goBack();
      await page.waitForURL(new RegExp(`ca=${EVM_CA}`));
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(450); // Ensure slower SOL response would have settled if unguarded
      await expect(page.getByTestId('scanner-report')).toContainText('Newer Base Token');
      await expect(page.getByTestId('scanner-trade-verdict')).toHaveText('AVOID THIS TOKEN');

      // Zero horizontal overflow at mobile 375px and desktop 1280px on /scanner report
      await page.setViewportSize({ width: 375, height: 812 });
      const mobileOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(mobileOverflow).toBe(false);
    } finally {
      await ctx.close();
    }
  });

  test('Client-state regressions: landing back-nav unlock, cross-ecosystem chain reset, and unsupported chain query recovery', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();

    try {
      await page.route('**/api/scan/report**', async (route) => {
        const url = new URL(route.request().url());
        const chain = url.searchParams.get('chain');
        const ca = url.searchParams.get('ca');
        const isBase = chain === 'BASE' || (ca && ca.startsWith('0x'));
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(
            isBase
              ? buildMockSolReport({
                  chain: 'BASE',
                  chainLabel: 'Base',
                  ecosystem: 'evm',
                  canonicalAddress: EVM_CA.toLowerCase(),
                  resolvedFrom: 'evm_address',
                })
              : buildMockSolReport()
          ),
        });
      });

      // 1. Landing -> /scanner -> Back must NOT leave landing scanner stuck on SCANNING...
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      const landingCard = page.getByTestId('trench-scanner-card');
      await landingCard.locator('input[name="ca"]').fill(SOL_MINT);
      await landingCard.getByTestId('scanner-submit-btn').click();
      await page.waitForURL(new RegExp(`/scanner\\?ca=${SOL_MINT}`));
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });

      await page.goBack();
      await page.waitForURL(`${BASE_URL}/`);
      const backSubmit = page.getByTestId('trench-scanner-card').getByTestId('scanner-submit-btn');
      await expect(backSubmit).toBeEnabled({ timeout: 5_000 });
      await expect(backSubmit).toContainText('SCAN CONTRACT');
      await page.getByTestId('trench-scanner-card').locator('input[name="ca"]').fill(EVM_CA);
      await backSubmit.click();
      await page.waitForURL(new RegExp(`/scanner\\?ca=${EVM_CA}`));
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });

      // 2. Cross-ecosystem fill from ?ca=<EVM>&chain=BASE resets stale BASE to AUTO automatically;
      //    explicitly clicking BASE afterwards still surfaces validation error.
      await page.goto(`${BASE_URL}/scanner?ca=${EVM_CA}&chain=BASE`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('scanner-chain-BASE')).toHaveAttribute('aria-checked', 'true');

      await page.locator('input[name="ca"]').fill(SOL_MINT);
      await expect(page.getByTestId('scanner-chain-AUTO')).toHaveAttribute('aria-checked', 'true');
      await page.getByTestId('scanner-submit-btn').click();
      await page.waitForURL(new RegExp(`/scanner\\?ca=${SOL_MINT}$`));
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });

      // Manual incompatible selection after input still fails closed
      await page.getByTestId('scanner-chain-BASE').click();
      await page.getByTestId('scanner-submit-btn').click();
      await expect(page.getByTestId('scanner-validation-error')).toBeVisible();

      // 3. Recovery from unsupported ?ca=<EVM>&chain=ARBITRUM strips invalid param on submit
      await page.goto(`${BASE_URL}/scanner?ca=${EVM_CA}&chain=ARBITRUM`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(page.getByTestId('scanner-error')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('scanner-error')).toContainText('Unsupported Blockchain Network');
      await expect(page.getByTestId('scanner-chain-AUTO')).toHaveAttribute('aria-checked', 'true');

      await page.getByTestId('scanner-submit-btn').click();
      await page.waitForURL(new RegExp(`/scanner\\?ca=${EVM_CA}$`));
      await expect(page.getByTestId('scanner-report')).toBeVisible({ timeout: 10_000 });
    } finally {
      await ctx.close();
    }
  });
});
