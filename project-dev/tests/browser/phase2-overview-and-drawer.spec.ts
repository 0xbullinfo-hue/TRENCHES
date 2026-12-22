import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCRATCH_DIR =
  'C:/Users/1/.gemini/antigravity/brain/4fc41b5c-1cc4-4c2f-a421-7a3f200dcdb2/scratch';

test.describe('Phase 2 — Overview Simplification, Account Drawer & Disconnected Stake', () => {
  test('guest Overview, Submit Alpha nav, disconnected Stake CONNECT TO STAKE, header secondary treatment, and 5-tab Account Drawer work end-to-end', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      // 1. Disconnected guest Overview: shows CONNECT WALLET · VIEW MEMBERSHIP and NO verification banner
      await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        'CONNECT WALLET · VIEW MEMBERSHIP'
      );
      await expect(page.getByTestId('overview-alert-verify-wallet')).toHaveCount(0);
      await expect(page.getByTestId('my-pinned-posts')).toHaveCount(0);
      await expect(page.getByTestId('user-call-history')).toHaveCount(0);
      await expect(page.getByTestId('tab-submit-alpha')).toHaveCount(0);
      await expect(page.getByTestId('tab-alpha-feed')).toHaveCount(0);
      await expect(page.getByTestId('tab-review-queue')).toHaveCount(0);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase2-overview-guest.png'),
      });

      // 2. Disconnected Stake: single CONNECT TO STAKE button + secondary muted-outline header control
      await page.getByTestId('tab-stake').click();
      await expect(page.getByTestId('connect-to-stake-btn')).toBeVisible();
      await expect(page.getByTestId('header-wallet-control')).toHaveAttribute(
        'data-stake-secondary',
        'true'
      );

      // 3. Clicking header DASHBOARD link while on Stake switches back cleanly to Overview
      await page.locator('header').getByRole('link', { name: 'Dashboard' }).click();
      await expect(page.getByTestId('overview-membership-status')).toBeVisible();
      await page.getByTestId('tab-stake').click();
      await expect(page.getByTestId('connect-to-stake-btn')).toBeVisible();

      // 4. Open Account Drawer from Top Header Avatar & inspect tabs + relocated sections + helper
      await page.getByTestId('account-drawer-trigger').click();
      const drawer = page.getByTestId('account-drawer');
      await expect(drawer).toBeVisible();
      await expect(page.getByTestId('drawer-first-open-helper')).toContainText(
        'Your account settings, wallet, and Telegram are here.'
      );
      await expect(page.getByTestId('drawer-tab-content')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('drawer-tab-getting-started')).toBeVisible();

      await page.getByTestId('drawer-tab-history').click();
      await expect(page.getByTestId('user-call-history')).toBeVisible();
      await expect(page.getByTestId('weekly-performance-digest')).toBeVisible();

      await page.getByTestId('drawer-tab-notifications').click();
      await expect(page.getByTestId('telegram-verification-card')).toBeVisible();

      await page.getByTestId('drawer-tab-wallet').click();
      await expect(page.getByTestId('drawer-evm-binding')).toBeVisible();
      await expect(page.getByTestId('pro-progress-bar')).toBeVisible();

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase2-account-drawer.png'),
      });

      await page.getByTestId('close-account-drawer').click();
      await expect(drawer).toHaveCount(0);

      // 4. Connected-unverified shows canonical Block 1 label
      const kp = Keypair.generate();
      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
      await connectInjectedPhantom(page);
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP',
        { timeout: 15000 }
      );
      await expect(page.getByTestId('overview-alert-verify-wallet')).toBeVisible();

      // 5. Navigating from Drawer Notifications ("Go to Overview") while on Raid switches tabs cleanly
      await page.getByTestId('tab-raids').click();
      await expect(page).toHaveURL(/tab=RAIDS/i);
      await page.getByTestId('account-drawer-trigger').click();
      await page.getByTestId('drawer-tab-notifications').click();
      await page.getByRole('button', { name: /Go to Overview/i }).click();
      await expect(drawer).toHaveCount(0);
      await expect(page.getByTestId('overview-alert-verify-wallet')).toBeVisible();

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
