import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import fs from 'node:fs';
import { ADMIN_WALLET } from '../../src/lib/config';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function makeAlphaFixture(id: string, callType: 'ALPHA' | 'MAX_ALPHA', ticker: string, name: string) {
  return {
    id,
    name,
    ticker,
    chain: callType === 'MAX_ALPHA' ? 'BASE' : 'SOL',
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
    takeProfits: [{ label: '2x', multiple: 2, targetMc: '$200K', hit: false }],
    pinned: true,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    minTier: callType === 'MAX_ALPHA' ? 'PRO' : 'LAB_MEMBER',
    minTierLabel: callType === 'MAX_ALPHA' ? 'Pro' : 'Lab Member',
    minBalanceRequired: 1000,
    locked: false,
    ca:
      callType === 'MAX_ALPHA'
        ? '0x1111111111111111111111111111111111111111'
        : 'So11111111111111111111111111111111111111112',
    links: [{ label: 'DexScreener', href: 'https://dexscreener.com' }],
    summary: 'Structured research call for Phase 11 QA.',
    marketCap: '$220K',
    marketCapUsd: 220000,
    volume24h: '$45K',
    netInflow24h: '$12K',
    change24hPct: 18.2,
    age: '15m',
    ageMinutes: 15,
    caller: 'TrenchLabs Research',
    callerWinRate: '75%',
    deployedVia: 'Pump.fun',
    callType,
    destinations: [callType],
    isMaxAlpha: callType === 'MAX_ALPHA',
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-11-23T00:00:00.000Z',
    lifecycleState: 'ACTIVE',
    lifecycleEvents: [
      { id: `${id}-ev`, state: 'ACTIVE', at: '2026-11-23T00:00:00.000Z', note: 'Published' },
    ],
    sparkline: [],
    art: {
      bgFrom: 'var(--graphite-800)',
      bgTo: 'var(--graphite-900)',
      accent: 'var(--mint-400)',
      secondary: 'var(--mint-300)',
      motif: 'pill',
    },
  };
}

async function assertQaSurface(page: Page, label: string, maxPrimaryCtas = 1) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasOverflow, `${label}: zero horizontal overflow`).toBe(false);

  await page.keyboard.press('Tab');
  const hasVisibleFocus = await page.evaluate(() => {
    const el = document.activeElement;
    return Boolean(el && el !== document.body && el !== document.documentElement);
  });
  expect(hasVisibleFocus, `${label}: keyboard Tab focuses an interactive element`).toBe(true);

  const primaryCtaCount = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('a, button'));
    return els.filter((el) => {
      const cls = el.className?.toString() || '';
      if (!cls.split(/\s+/).includes('bg-mint-400')) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    }).length;
  });
  expect(primaryCtaCount, `${label}: <= ${maxPrimaryCtas} primary CTA`).toBeLessThanOrEqual(maxPrimaryCtas);

  const axeResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const severe = axeResults.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  expect(
    severe,
    `${label} axe-core severe violations: ${JSON.stringify(
      severe.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.map((n) => ({ target: n.target, summary: n.failureSummary })),
      })),
      null,
      2
    )}`
  ).toEqual([]);
}

async function setupDashboardMocks(
  page: Page,
  wallet: string,
  opts: { isAdmin: boolean; tier: 'pro' | 'free' }
) {
  const alphaCall = makeAlphaFixture('p11-alpha-1', 'ALPHA', '$P11A', 'Phase Eleven Alpha');
  const maxCall = makeAlphaFixture('p11-max-1', 'MAX_ALPHA', '$P11M', 'Phase Eleven Max');

  await page.route('**/api/auth/session*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        cryptoVerified: true,
        wallet,
        isAdmin: opts.isAdmin,
        tier: opts.tier,
        membershipTier: opts.tier,
        dashboardTier: opts.tier,
        hasPublishedAlpha: true,
        entitlement: {
          tier: opts.tier,
          membershipTier: opts.tier,
          isAdmin: opts.isAdmin,
          dashboardTier: opts.tier,
        },
      }),
    });
  });

  await page.route('**/api/alphas*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        items: [alphaCall, maxCall],
        tier: opts.tier.toUpperCase(),
      }),
    });
  });

  await page.route('**/api/favorites*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        favorites: [{ kind: 'ALPHA', id: alphaCall.id, createdAt: '2026-11-23T00:00:00.000Z' }],
      }),
    });
  });

  await page.route('**/api/campaigns*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        campaigns: [
          {
            id: 'p11-raid-1',
            title: 'Phase 11 QA Raid',
            description: 'Verify raid contrast and accessibility.',
            tweetUrl: 'https://x.com/trenchlabs/status/11',
            rewardAmount: '10,000 Tokens',
            totalPool: '100,000 Tokens',
            status: 'ACTIVE',
            targetActions: ['Like', 'Retweet'],
            durationHours: 24,
            createdAt: '2026-11-23T00:00:00.000Z',
            expiresAt: '2099-01-01T00:00:00.000Z',
          },
        ],
      }),
    });
  });

  await page.route('**/api/alpha-submissions*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        submissions: [],
        counts: {
          ALL: 0,
          SUBMITTED: 0,
          UNDER_REVIEW: 0,
          MORE_INFO_REQUIRED: 0,
          SHORTLISTED: 0,
          PUBLISHED: 0,
          REJECTED: 0,
        },
        rejectionCooldown: { active: false },
      }),
    });
  });

  await page.route('**/api/admin/alpha-submissions*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        items: [],
        counts: {
          ALL: 0,
          SUBMITTED: 0,
          UNDER_REVIEW: 0,
          MORE_INFO_REQUIRED: 0,
          SHORTLISTED: 0,
          PUBLISHED: 0,
          REJECTED: 0,
        },
        page: 1,
        pageSize: 20,
        total: 0,
      }),
    });
  });

  await page.route('**/api/stakepoint/pools*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        configured: true,
        status: 'ACTIVE',
        pools: [{ poolUrl: 'https://stakepoint.app/pool/test-genesis-pool' }],
      }),
    });
  });

  await page.route('**/api/stake/status*', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        wallet,
        current_tier: opts.tier,
        stake: {
          amount_raw: '0',
          amount_genesis: 0,
          amount_usd: 0,
          staked_at: null,
          unlocks_at: null,
          days_remaining: 0,
          status: 'none',
        },
        thresholds: {
          pro: {
            usd_target: 100,
            genesis_usd_price: 0.01,
            token_amount: '10000',
          },
        },
      }),
    });
  });
}

test.describe('Phase 11 — Full Product QA & WCAG Accessibility Matrix', () => {
  for (const vp of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 375, height: 812 },
  ] as const) {
    test(`${vp.name} (${vp.width}x${vp.height}): Landing & Ledger pass overflow, focus, single CTA & axe-core`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      try {
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
        await expect(page.locator('h1').first()).toBeVisible({ timeout: 15000 });
        // Landing legitimately hosts Hero primary CTA + embedded Stage 4/5B Public CA Scanner primary submit CTA
        await assertQaSurface(page, `Landing (${vp.name})`, 2);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase11-landing-${vp.name}.png`),
          fullPage: false,
        });

        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(page.locator('main, h1').first()).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Ledger (${vp.name})`, 1);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase11-ledger-${vp.name}.png`),
          fullPage: false,
        });
      } finally {
        await ctx.close();
      }
    });

    test(`${vp.name} (${vp.width}x${vp.height}): Overview, Account Drawer (5 tabs), Alpha Feed (+Drawer), Submit Alpha, Raids & Stake pass QA`, async ({
      browser,
    }) => {
      test.setTimeout(90000);
      const proKp = Keypair.generate();
      const proWallet = proKp.publicKey.toBase58();
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      try {
        await setupDashboardMocks(page, proWallet, { isAdmin: false, tier: 'pro' });
        await injectPhantomWallet(page, proKp);

        // 1. Overview
        await page.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'domcontentloaded' });
        await connectInjectedPhantom(page);
        await expect(page.getByTestId('account-drawer-trigger')).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Overview (${vp.name})`, 1);

        // 2. Account Drawer — all 5 tabs
        await page.getByTestId('account-drawer-trigger').click();
        await expect(page.getByTestId('account-drawer')).toBeVisible({ timeout: 10000 });
        for (const tabName of ['CONTENT', 'HISTORY', 'NOTIFICATIONS', 'WALLET', 'GETTING STARTED']) {
          await page
            .getByTestId('account-drawer')
            .getByRole('tab', { name: new RegExp(tabName, 'i') })
            .click();
          await assertQaSurface(page, `AccountDrawer ${tabName} (${vp.name})`, 1);
        }
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('account-drawer')).toBeHidden();

        // 3. Alpha Feed — ALPHA & MAX_ALPHA + AlphaResearchDrawer
        await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA`, {
          waitUntil: 'domcontentloaded',
        });
        await connectInjectedPhantom(page);
        await expect(page.getByText('Phase Eleven Alpha').first()).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Alpha Feed ALPHA (${vp.name})`, 1);

        await page.getByText('Phase Eleven Alpha').first().click();
        await expect(page.getByTestId('alpha-research-drawer')).toBeVisible({ timeout: 10000 });
        await assertQaSurface(page, `AlphaResearchDrawer (${vp.name})`, 1);
        await page.keyboard.press('Escape');

        await page.getByTestId('alpha-feed-tab-max-alpha').click();
        await expect(page.getByText('Phase Eleven Max').first()).toBeVisible({ timeout: 10000 });
        await assertQaSurface(page, `Alpha Feed MAX_ALPHA (${vp.name})`, 1);

        // 4. Submit Alpha
        await page.goto(`${BASE_URL}/dashboard?tab=SUBMIT_ALPHA`, { waitUntil: 'domcontentloaded' });
        await connectInjectedPhantom(page);
        await expect(page.getByTestId('submit-alpha-workspace')).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Submit Alpha (${vp.name})`, 1);

        // 5. Raids
        await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`, { waitUntil: 'domcontentloaded' });
        await connectInjectedPhantom(page);
        await expect(page.getByText('Phase 11 QA Raid')).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Raids (${vp.name})`, 1);

        // 6. Stake
        await page.goto(`${BASE_URL}/dashboard?tab=STAKE`, { waitUntil: 'domcontentloaded' });
        await connectInjectedPhantom(page);
        await expect(page.getByTestId('lock-tokens-btn')).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Stake (${vp.name})`, 1);
      } finally {
        await ctx.close();
      }
    });

    test(`${vp.name} (${vp.width}x${vp.height}): Review Queue (Admin) passes QA`, async ({
      browser,
    }) => {
      const adminKp = Keypair.generate();
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      try {
        await setupDashboardMocks(page, ADMIN_WALLET, { isAdmin: true, tier: 'free' });
        await injectPhantomWallet(page, adminKp, ADMIN_WALLET);

        await page.goto(`${BASE_URL}/dashboard?tab=REVIEW_QUEUE`, { waitUntil: 'networkidle' });
        await connectInjectedPhantom(page);
        await expect(page.getByTestId('review-queue-workspace')).toBeVisible({ timeout: 15000 });
        await assertQaSurface(page, `Review Queue (${vp.name})`, 1);
      } finally {
        await ctx.close();
      }
    });
  }
});
