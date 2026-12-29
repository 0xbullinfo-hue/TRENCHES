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

async function assertOverviewQa(page: Page, label: string) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasOverflow, `${label}: zero horizontal overflow`).toBe(false);

  await page.keyboard.press('Tab');
  const focused = await page.evaluate(() => {
    const el = document.activeElement;
    return Boolean(el && el !== document.body && el !== document.documentElement);
  });
  expect(focused, `${label}: keyboard Tab focuses interactive element`).toBe(true);

  const primaryCtaCount = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('a, button')).filter((el) => {
      const cls = el.className?.toString() || '';
      if (!cls.split(/\s+/).includes('bg-mint-400')) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    }).length;
  });
  expect(primaryCtaCount, `${label}: <= 1 primary CTA`).toBeLessThanOrEqual(1);

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  const severe = axe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(severe, `${label} axe violations`).toEqual([]);
}

test.describe('Phase 12 — Overview Dashboard Restoration E2E', () => {
  test('desktop (1440x900): PRO Overview shows 5-step onboarding synced with AccountDrawer, First Alpha exploration, Raids participation & axe-core', async ({
    browser,
  }) => {
    const proKp = Keypair.generate();
    const proWallet = proKp.publicKey.toBase58();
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
            stakedAmount: 30000,
            tokenSymbol: 'Tokens',
            tierExpiresAt: '2027-03-01T00:00:00.000Z',
            telegramConnected: false,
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
            tier: 'PRO',
            items: [
              {
                id: 'p12-alpha-1',
                name: 'Helios Network',
                ticker: '$HELIOS',
                chain: 'SOL',
                status: 'LIVE',
                statusLabel: 'LIVE CALL',
                category: 'MOVERS',
                riskRewardRatio: '1:4 R:R',
                stopLoss: '-20% SL',
                takeProfits: [{ label: '2x', multiple: 2, targetMc: '$200K', hit: false }],
                pinned: false,
                entryMarketCap: '$100K',
                entryMarketCapUsd: 100000,
                marketCap: '$150K',
                marketCapUsd: 150000,
                minTier: 'PRO',
                minTierLabel: 'Pro',
                locked: false,
                ca: 'So11111111111111111111111111111111111111112',
                links: [{ label: 'DexScreener', href: 'https://dexscreener.com' }],
                summary: 'High-conviction Solana research call.',
                age: '10m',
                ageMinutes: 10,
                caller: 'TrenchLabs Research',
                callType: 'MAX_ALPHA',
                isMaxAlpha: true,
                destinations: ['MAX_ALPHA'],
                publishStatus: 'PUBLISHED',
                publishedAt: '2026-11-25T00:00:00.000Z',
                sparkline: [],
                art: { bgFrom: 'var(--graphite-800)', bgTo: 'var(--graphite-900)', accent: 'var(--mint-400)', secondary: 'var(--mint-300)', motif: 'pill' },
              },
            ],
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
                id: 'p12-syn-fixture',
                title: 'UX Test Camp 99',
                description: 'Synthetic test fixture',
                tweetUrl: 'https://x.com/TrenchLabsHQ/status/1000000000000000099',
                rewardAmount: '1,000 Tokens',
                status: 'ACTIVE',
                createdAt: '2026-11-25T00:00:00.000Z',
                expiresAt: '2099-01-01T00:00:00.000Z',
              },
              {
                id: 'p12-live-raid',
                title: 'Phase 12 Community Stress Test Raid',
                description: 'Genuine raid campaign.',
                tweetUrl: 'https://x.com/trenchlabs/status/2119887254965702747',
                rewardAmount: '25,000 Tokens',
                status: 'ACTIVE',
                createdAt: '2026-11-25T00:00:00.000Z',
                expiresAt: '2099-01-01T00:00:00.000Z',
                userSubmission: {
                  id: 'p12-sub-1',
                  campaignId: 'p12-live-raid',
                  walletAddress: proWallet,
                  xHandle: '@pro',
                  retweetUrl: 'https://x.com/pro/status/1',
                  status: 'PENDING',
                  submittedAt: '2026-11-25T01:00:00.000Z',
                },
              },
            ],
          }),
        });
      });

      await page.route('**/api/verification/status*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, telegram: { connected: false } }),
        });
      });

      await injectPhantomWallet(page, proKp);
      await page.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('overview-block-membership')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('onboarding-checklist')).toContainText('3 of 5 Complete');
      await expect(page.getByTestId('overview-raid-participation')).toHaveText('PENDING REVIEW');
      await expect(page.getByTestId('overview-block-raids-available')).toContainText('Raids Available (1)');
      await expect(page.getByTestId('overview-block-raids-available')).not.toContainText('UX Test Camp 99');

      await assertOverviewQa(page, 'Phase 12 Overview Desktop');
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase12-overview-desktop.png'),
        fullPage: false,
      });

      // Explore Alpha -> Step 5 updates to 4 of 5 Complete in both Overview and AccountDrawer
      await page.getByRole('button', { name: /Browse Calls/i }).click();
      await expect(page).toHaveURL(/tab=ALPHA_FEED/);
      await page.getByTestId('tab-overview').click();
      await expect(page.getByTestId('onboarding-checklist')).toContainText('4 of 5 Complete');

      // Dismiss on Overview -> hides on both Overview and AccountDrawer -> GETTING STARTED
      await page.getByRole('button', { name: 'Dismiss onboarding checklist' }).click();
      await expect(page.getByTestId('onboarding-checklist')).toHaveCount(0);

      await page.getByTestId('account-drawer-trigger').click();
      await page.getByTestId('account-drawer').getByRole('tab', { name: /GETTING STARTED/i }).click();
      await expect(page.getByTestId('drawer-panel-getting-started').getByTestId('onboarding-checklist')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test('mobile (375x812): Free Admin Overview isolates D1 entitlements, preserves Admin access without fake PRO & passes axe-core', async ({
    browser,
  }) => {
    const adminKp = Keypair.generate();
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
            wallet: ADMIN_WALLET,
            isAdmin: true,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'free',
            hasPublishedAlpha: true,
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true, dashboardTier: 'free' },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, tier: 'FREE', items: [], adminItems: [] }),
        });
      });

      await page.route('**/api/campaigns*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, campaigns: [] }),
        });
      });

      await page.route('**/api/verification/status*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, telegram: { connected: false } }),
        });
      });

      await injectPhantomWallet(page, adminKp, ADMIN_WALLET);
      await page.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      const verifyBtn = page.getByTestId('overview-verify-wallet-btn');
      if (await verifyBtn.isVisible().catch(() => false)) {
        await verifyBtn.click();
      }

      await expect(page.getByTestId('overview-admin-pill')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('overview-quick-actions')).toHaveCount(0);
      await expect(page.getByTestId('overview-verification-pill')).toHaveText('VERIFIED');
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        'ADMIN ACCESS · FULL PLATFORM ACCESS'
      );

      await assertOverviewQa(page, 'Phase 12 Overview Mobile');
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase12-overview-mobile.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });
});
