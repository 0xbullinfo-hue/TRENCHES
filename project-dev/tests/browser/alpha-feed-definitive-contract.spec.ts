import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import { ADMIN_WALLET } from '../../src/lib/config';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';

function makeCall(overrides: Record<string, unknown> = {}) {
  return {
    id: 'contract-alpha-1',
    name: 'Alpha Pulse',
    ticker: '$APULSE',
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'LIVE CALL',
    category: 'MOVERS',
    allocationLabel: 'Allocation',
    allocation: '2 SOL',
    endsAt: null,
    risk: 2,
    riskRewardRatio: '1:3 R:R',
    stopLoss: '-20% SL',
    takeProfits: [{ label: '2x', multiple: 2, targetMc: '$200K', hit: false }],
    pinned: false,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    minTier: 'LAB_MEMBER',
    minTierLabel: 'Lab Member',
    minBalanceRequired: 20,
    locked: false,
    ca: 'So11111111111111111111111111111111111111112',
    links: [{ label: 'DexScreener', href: 'https://dexscreener.com' }],
    summary: 'Published ALPHA call for verified Members and PRO.',
    marketCap: '$150K',
    marketCapUsd: 150000,
    volume24h: '$40K',
    netInflow24h: '$10K',
    change24hPct: 12.5,
    age: '10m',
    ageMinutes: 10,
    caller: 'TrenchLabs Research',
    callerWinRate: '70%',
    deployedVia: 'Pump.fun',
    callType: 'ALPHA',
    destinations: ['ALPHA'],
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-11-25T08:00:00.000Z',
    lifecycleState: 'ACTIVE',
    lifecycleEvents: [{ id: 'ev-1', state: 'ACTIVE', at: '2026-11-25T08:00:00.000Z', note: 'Published' }],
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

test.describe('Definitive Alpha Feed Product Contract', () => {
  test('Verified Member sees one Alpha Feed entry, two tabs (Alpha Calls / MAX Alpha), Alpha Calls data, and PRO upgrade gate on MAX Alpha', async ({
    browser,
  }) => {
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    const alphaCall = makeCall();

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
            wallet,
            isAdmin: false,
            tier: 'member',
            membershipTier: 'member',
            dashboardTier: 'member',
            hasPublishedAlpha: true,
            entitlement: { tier: 'member', membershipTier: 'member', isAdmin: false, dashboardTier: 'member' },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            tier: 'LAB_MEMBER',
            items: [alphaCall],
          }),
        });
      });

      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      const alphaFeedNav = page.getByTestId('tab-alpha-feed');
      await expect(alphaFeedNav).toHaveCount(1);
      await expect(alphaFeedNav).toContainText('Alpha Feed');
      await expect(page.getByTestId('tab-alpha-calls')).toHaveCount(0);
      await expect(page.getByTestId('tab-max-alpha')).toHaveCount(0);

      await alphaFeedNav.click();

      const tabList = page.getByTestId('alpha-feed-tabs');
      await expect(tabList).toBeVisible();
      await expect(page.getByTestId('alpha-feed-tab-alpha')).toHaveText('Alpha Calls');
      await expect(page.getByTestId('alpha-feed-tab-max-alpha')).toHaveText('MAX Alpha');

      await expect(page.getByRole('button', { name: 'Inspect Alpha Pulse ($APULSE) call' })).toBeVisible();

      await page.getByTestId('alpha-feed-tab-max-alpha').click();
      await expect(page.getByTestId('membership-restriction-screen')).toBeVisible();
      await expect(page.getByText('Max Conviction Vault')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test('Verified PRO sees both Alpha Calls and MAX Alpha feeds; Free Admin sees all sidebar menus, Alpha Feed (both tabs), Submit Alpha, and Review Queue without fake PRO', async ({
    browser,
  }) => {
    const proKp = Keypair.generate();
    const proWallet = proKp.publicKey.toBase58();
    const alphaCall = makeCall();
    const maxCall = makeCall({
      id: 'contract-max-1',
      name: 'Max Conviction Vault',
      ticker: '$MCV',
      chain: 'BASE',
      callType: 'MAX_ALPHA',
      isMaxAlpha: true,
      minTier: 'PRO',
      minTierLabel: 'Pro',
      destinations: ['MAX_ALPHA'],
      summary: 'Published MAX_ALPHA call for PRO stakers.',
    });

    const proCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const proPage = await proCtx.newPage();

    try {
      await proPage.route('**/api/auth/session*', async (route) => {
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

      await proPage.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            tier: 'PRO',
            items: [alphaCall, maxCall],
          }),
        });
      });

      await injectPhantomWallet(proPage, proKp);
      await proPage.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(proPage);

      await expect(proPage.getByTestId('tab-alpha-feed')).toHaveCount(1);
      await proPage.getByTestId('tab-alpha-feed').click();

      await expect(proPage.getByRole('button', { name: 'Inspect Alpha Pulse ($APULSE) call' })).toBeVisible();
      await proPage.getByTestId('alpha-feed-tab-max-alpha').click();
      await expect(proPage.getByRole('button', { name: 'Inspect Max Conviction Vault ($MCV) call' })).toBeVisible();
      await expect(proPage.getByTestId('membership-restriction-screen')).toHaveCount(0);
    } finally {
      await proCtx.close();
    }

    const adminKp = Keypair.generate();
    const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await adminCtx.newPage();

    try {
      await adminPage.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: ADMIN_WALLET,
            isAdmin: true,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'guest',
            hasPublishedAlpha: true,
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true, dashboardTier: 'guest' },
          }),
        });
      });

      await adminPage.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            tier: 'LOCKED',
            isAdmin: true,
            items: [alphaCall, maxCall],
            adminItems: [alphaCall, maxCall],
          }),
        });
      });

      await injectPhantomWallet(adminPage, adminKp, ADMIN_WALLET);
      await adminPage.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(adminPage);

      const verifyBtn = adminPage.getByTestId('overview-verify-wallet-btn');
      if (await verifyBtn.isVisible().catch(() => false)) {
        await verifyBtn.click();
      }

      // Admin sees every sidebar menu
      await expect(adminPage.getByTestId('tab-overview')).toBeVisible({ timeout: 15000 });
      await expect(adminPage.getByTestId('tab-alpha-feed')).toBeVisible();
      await expect(adminPage.getByTestId('tab-submit-alpha')).toBeVisible();
      await expect(adminPage.getByTestId('tab-raids')).toBeVisible();
      await expect(adminPage.getByTestId('tab-stake')).toBeVisible();
      await expect(adminPage.getByTestId('tab-review-queue')).toBeVisible();

      // Membership status stays truthful (not falsely PRO)
      await expect(adminPage.getByText('PRO TIER UNLOCKED')).toHaveCount(0);

      // Admin can open Alpha Feed and both tabs
      await adminPage.getByTestId('tab-alpha-feed').click();
      await expect(adminPage.getByTestId('alpha-feed-tabs')).toBeVisible();
      await expect(adminPage.getByRole('button', { name: 'Inspect Alpha Pulse ($APULSE) call' })).toBeVisible();
      await adminPage.getByTestId('alpha-feed-tab-max-alpha').click();
      await expect(adminPage.getByRole('button', { name: 'Inspect Max Conviction Vault ($MCV) call' })).toBeVisible();
      await expect(adminPage.getByTestId('membership-restriction-screen')).toHaveCount(0);

      // Admin can open Submit Alpha & Review Queue
      await adminPage.getByTestId('tab-submit-alpha').click();
      await expect(adminPage.getByTestId('submit-alpha-workspace').getByRole('button', { name: 'Submit Alpha' })).toBeVisible();
      await adminPage.getByTestId('tab-review-queue').click();
      await expect(adminPage.getByTestId('review-queue-workspace')).toBeVisible();
    } finally {
      await adminCtx.close();
    }
  });
});
