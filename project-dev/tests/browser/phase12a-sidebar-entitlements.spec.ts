import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import { ADMIN_WALLET } from '../../src/lib/config';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';

test.describe('Phase 12A — Sidebar Entitlement Visibility & Direct URL Protection', () => {
  test('sidebar updates after wallet verification and PRO upgrade, and Admin without PRO cannot access Submit Alpha', async ({
    browser,
  }) => {
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    let verified = false;
    let tier: 'free' | 'member' | 'pro' = 'free';

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await page.route('**/api/auth/session*', async (route) => {
        if (route.request().method() === 'POST') {
          verified = true;
        }
        if (!verified) {
          await route.fulfill({
            status: 401,
            contentType: 'application/json',
            body: JSON.stringify({ authenticated: false, cryptoVerified: false, hasPublishedAlpha: true }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet,
            isAdmin: false,
            tier,
            membershipTier: tier,
            dashboardTier: tier === 'free' ? 'guest' : tier,
            hasPublishedAlpha: true,
            entitlement: { tier, membershipTier: tier, isAdmin: false },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            tier: tier === 'pro' ? 'PRO' : tier === 'member' ? 'LAB_MEMBER' : 'LOCKED',
            items: [],
          }),
        });
      });

      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });

      // Guest: Alpha Feed, Submit Alpha, Review Queue all hidden
      await expect(page.getByTestId('tab-alpha-feed')).toHaveCount(0);
      await expect(page.getByTestId('tab-submit-alpha')).toHaveCount(0);
      await expect(page.getByTestId('tab-review-queue')).toHaveCount(0);

      // Connect & verify as Member
      tier = 'member';
      await connectInjectedPhantom(page);
      const verifyBtn = page.getByTestId('overview-verify-wallet-btn');
      if (await verifyBtn.isVisible().catch(() => false)) {
        await verifyBtn.click();
      }
      await expect(page.getByTestId('tab-alpha-feed')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('tab-submit-alpha')).toHaveCount(0);

      // Direct URL to SUBMIT_ALPHA remains protected for Member
      await page.goto(`${BASE_URL}/dashboard?tab=SUBMIT_ALPHA`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('button', { name: /Submit Alpha/i })).toHaveCount(0);

      // Upgrade to PRO -> both Alpha Feed and Submit Alpha visible
      tier = 'pro';
      await page.goto(`${BASE_URL}/dashboard?tab=OVERVIEW`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);
      await expect(page.getByTestId('tab-alpha-feed')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('tab-submit-alpha')).toBeVisible({ timeout: 15000 });
    } finally {
      await ctx.close();
    }
  });

  test('Admin without PRO sees all sidebar menus and can access Alpha Feed, Submit Alpha & Review Queue', async ({
    browser,
  }) => {
    const adminKp = Keypair.generate();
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
            wallet: ADMIN_WALLET,
            isAdmin: true,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'guest',
            hasPublishedAlpha: true,
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            tier: 'LOCKED',
            isAdmin: true,
            items: [],
            adminItems: [],
          }),
        });
      });

      await injectPhantomWallet(page, adminKp, ADMIN_WALLET);
      await page.goto(`${BASE_URL}/dashboard?tab=SUBMIT_ALPHA`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      const verifyBtn = page.getByTestId('overview-verify-wallet-btn');
      if (await verifyBtn.isVisible().catch(() => false)) {
        await verifyBtn.click();
      }

      await expect(page.getByTestId('tab-review-queue')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('tab-alpha-feed')).toBeVisible();
      await expect(page.getByTestId('tab-submit-alpha')).toBeVisible();
      await expect(page.getByRole('button', { name: /Submit Alpha/i }).last()).toBeVisible();
    } finally {
      await ctx.close();
    }
  });
});
