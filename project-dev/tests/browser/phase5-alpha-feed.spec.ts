import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import fs from 'node:fs';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SCREENSHOT_DIR = path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function makeTestAlpha(overrides: Record<string, unknown> = {}) {
  return {
    id: 'pw-phase5-alpha-1',
    name: 'Nova Protocol',
    ticker: '$NOVA',
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'LIVE CALL',
    category: 'MOVERS',
    allocationLabel: 'Allocation',
    allocation: '2 SOL',
    endsAt: null,
    risk: 2,
    riskRewardRatio: '1:4 R:R',
    stopLoss: '-20% SL',
    takeProfits: [
      { label: '2x', multiple: 2, targetMc: '$200K', hit: true },
      { label: '5x', multiple: 5, targetMc: '$500K', hit: false },
    ],
    pinned: true,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    minTier: 'LAB_MEMBER',
    minTierLabel: 'Lab Member',
    minBalanceRequired: 1000,
    locked: false,
    ca: 'So11111111111111111111111111111111111111112',
    links: [
      {
        label: 'DexScreener',
        href: 'https://dexscreener.com/solana/So11111111111111111111111111111111111111112',
      },
    ],
    summary: 'On-chain liquidity expansion with clean unlock schedule.',
    marketCap: '$220K',
    marketCapUsd: 220000,
    volume24h: '$45K',
    netInflow24h: '$12K',
    change24hPct: 24.5,
    age: '15m',
    ageMinutes: 15,
    caller: 'TrenchLabs Research',
    callerWinRate: '75%',
    deployedVia: 'Pump.fun',
    callType: 'ALPHA',
    destinations: ['ALPHA'],
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-11-22T12:00:00.000Z',
    lifecycleState: 'TP_PARTIAL',
    lifecycleEvents: [
      { id: 'ev-1', state: 'ACTIVE', at: '2026-11-22T12:00:00.000Z', note: 'Published to feed' },
      { id: 'ev-2', state: 'TP_PARTIAL', at: '2026-11-22T13:10:00.000Z', note: '2x target hit' },
    ],
    sparkline: [],
    art: {
      bgFrom: 'var(--graphite-800)',
      bgTo: 'var(--graphite-900)',
      accent: 'var(--mint-400)',
      secondary: 'var(--mint-300)',
      motif: 'pill',
    },
    ...overrides,
  };
}

test.describe('Phase 5 — Alpha Feed, Research Drawer & Pinned Direct Navigation', () => {
  test('desktop (1440x900): single-column feed, AlphaResearchDrawer, focus trap, scroll lock, pinned navigation, sort & disconnect reset', async ({
    browser,
  }) => {
    const proKp = Keypair.generate();
    const proWallet = proKp.publicKey.toBase58();
    const alphaItem = makeTestAlpha();
    const maxItem = makeTestAlpha({
      id: 'pw-phase5-max-1',
      name: 'Apex Vault',
      ticker: '$APEX',
      chain: 'BASE',
      callType: 'MAX_ALPHA',
      isMaxAlpha: true,
      minTier: 'PRO',
      minTierLabel: 'Pro',
      destinations: ['MAX_ALPHA'],
      marketCap: '$900K',
      marketCapUsd: 900000,
      ageMinutes: 5,
    });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await page.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: proWallet,
            isAdmin: false,
            tier: 'pro',
            membershipTier: 'pro',
            dashboardTier: 'pro',
            hasPublishedAlpha: true,
            entitlement: { tier: 'pro', membershipTier: 'pro', isAdmin: false, dashboardTier: 'pro' },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            items: [alphaItem, maxItem],
            tier: 'PRO',
          }),
        });
      });

      await page.route('**/api/favorites*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            favorites: [
              { kind: 'ALPHA', id: alphaItem.id, createdAt: '2026-11-22T12:00:00.000Z' },
              { kind: 'ALPHA', id: maxItem.id, createdAt: '2026-11-22T12:05:00.000Z' },
            ],
          }),
        });
      });

      await injectPhantomWallet(page, proKp);
      await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA`, {
        waitUntil: 'domcontentloaded',
      });
      await connectInjectedPhantom(page);

      await expect(page.getByText('Nova Protocol').first()).toBeVisible({ timeout: 15000 });
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase5-alpha-feed-desktop.png'),
        fullPage: false,
      });

      // Verify sort options (Newest, Ticker A-Z, Status, Market Cap) & Table view toggle
      const sortSelect = page.getByTestId('sort-select-alpha');
      await sortSelect.selectOption('TICKER');
      await sortSelect.selectOption('STATUS');
      await page.getByTestId('view-table-alpha').click();
      await expect(page.locator('table')).toBeVisible();
      await page.getByTestId('view-grid-alpha').click();

      // Open AlphaResearchDrawer via Account Drawer -> CONTENT -> Open pinned Max Alpha
      await page.getByTestId('account-drawer-trigger').click();
      await page.getByTestId('drawer-tab-content').click();
      const maxRow = page.getByTestId(`pinned-post-item-${maxItem.id}`);
      await expect(maxRow).toBeVisible();
      await maxRow.getByRole('button', { name: 'Open' }).click();

      // Account Drawer closes, MAX_ALPHA tab selected, AlphaResearchDrawer opens
      await expect(page.getByTestId('account-drawer')).toHaveCount(0);
      await expect(page).toHaveURL(/feed=MAX_ALPHA/i);
      const drawer = page.getByTestId('alpha-research-drawer');
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText('Apex Vault');
      await expect(page.getByTestId('alpha-drawer-attribution')).toHaveText('TrenchLabs Research');
      await expect(page.getByTestId('alpha-research-chart-empty')).toBeVisible();

      // Verify desktop drawer width (~520px), body scroll lock, safe external link
      const box = await drawer.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(480);
      expect(box?.width).toBeLessThanOrEqual(560);
      const bodyOverflow = await page.evaluate(() => document.body.style.overflow);
      expect(bodyOverflow).toBe('hidden');
      await expect(drawer.locator('a[target="_blank"]').first()).toHaveAttribute('rel', 'noopener noreferrer');

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase5-alpha-research-drawer-desktop.png'),
        fullPage: false,
      });

      // Focus trap & Escape dismissal
      await page.keyboard.press('Tab');
      const focusedInside = await page.evaluate(() =>
        Boolean(document.querySelector('[data-testid="alpha-research-drawer"]')?.contains(document.activeElement))
      );
      expect(focusedInside).toBe(true);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);

      // Re-open via ?callId= and verify disconnect closes drawer immediately
      await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA&callId=${alphaItem.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await connectInjectedPhantom(page);
      await expect(page.getByTestId('alpha-research-drawer')).toBeVisible({ timeout: 15000 });
      await page.evaluate(async () => {
        const sol = (window as unknown as { solana?: { disconnect?: () => Promise<void> } }).solana;
        await sol?.disconnect?.();
      });
      await expect(page.getByTestId('alpha-research-drawer')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test('mobile (375x812): full-screen AlphaResearchDrawer, zero horizontal overflow & entitlement deep-link fail-closed checks', async ({
    browser,
  }) => {
    const memberKp = Keypair.generate();
    const memberWallet = memberKp.publicKey.toBase58();
    const alphaItem = makeTestAlpha();
    const maxItem = makeTestAlpha({
      id: 'pw-phase5-max-1',
      name: 'Apex Vault',
      ticker: '$APEX',
      callType: 'MAX_ALPHA',
      isMaxAlpha: true,
      minTier: 'PRO',
      destinations: ['MAX_ALPHA'],
    });

    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();

    try {
      await page.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: memberWallet,
            isAdmin: true, // Free/Member Admin still cannot bypass D1 PRO gate
            tier: 'member',
            membershipTier: 'member',
            dashboardTier: 'member',
            hasPublishedAlpha: true,
            entitlement: { tier: 'member', membershipTier: 'member', isAdmin: true, dashboardTier: 'member' },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            items: [alphaItem],
            adminItems: [alphaItem, maxItem],
            tier: 'LAB_MEMBER',
          }),
        });
      });

      await injectPhantomWallet(page, memberKp);

      // Member/Member-Admin attempting MAX_ALPHA deep-link fails closed and never opens drawer
      await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA&callId=${maxItem.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await connectInjectedPhantom(page);
      await expect(page.locator('body')).toContainText(/PRO EXCLUSIVE/i);
      await expect(page.getByTestId('alpha-research-drawer')).toHaveCount(0);

      // Stale callId never opens drawer
      await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA&callId=stale-unknown-id`, {
        waitUntil: 'domcontentloaded',
      });
      await connectInjectedPhantom(page);
      await expect(page.getByText('Nova Protocol').first()).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('alpha-research-drawer')).toHaveCount(0);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase5-alpha-feed-mobile.png'),
        fullPage: false,
      });

      // Valid ALPHA callId opens full-screen drawer on mobile with zero horizontal overflow
      await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA&callId=${alphaItem.id}`, {
        waitUntil: 'domcontentloaded',
      });
      await connectInjectedPhantom(page);
      const drawer = page.getByTestId('alpha-research-drawer');
      await expect(drawer).toBeVisible({ timeout: 15000 });
      const box = await drawer.boundingBox();
      expect(box?.width).toBe(375);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow).toBeLessThanOrEqual(1);
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase5-alpha-research-drawer-mobile.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });
});
