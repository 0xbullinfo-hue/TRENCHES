import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCRATCH_DIR =
  'C:/Users/1/.gemini/antigravity/brain/4fc41b5c-1cc4-4c2f-a421-7a3f200dcdb2/scratch';

test.describe('Phase 1 — Authentication & Navigation Foundation (Amendment 04)', () => {
  test('legacy cleanup, Overview-only banner, in-memory dismissal across nav & new session, Stake pre-mount guard, failure states & auto-return', async ({
    browser,
  }) => {
    const kp = Keypair.generate();
    const walletLower = kp.publicKey.toBase58().toLowerCase();

    const context1 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page1 = await context1.newPage();
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page1.on('pageerror', (err) => pageErrors.push(err.message));
    page1.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    try {
      await injectPhantomWallet(page1, kp);

      // Seed legacy verification keys BEFORE app bootstraps + allow toggling sign rejection
      await page1.addInitScript(() => {
        try {
          window.localStorage.setItem('trenches_verified', 'true');
          window.localStorage.setItem('trenches_verify_dismissed', 'true');
          window.localStorage.setItem('phase1_keep_unrelated', 'intact');
        } catch {
          // ignore
        }
        const phantom = (window as unknown as {
          phantom?: { solana?: { signMessage?: (msg: Uint8Array) => Promise<unknown> } };
        }).phantom;
        if (phantom?.solana?.signMessage) {
          const origSign = phantom.solana.signMessage.bind(phantom.solana);
          phantom.solana.signMessage = async (msg: Uint8Array) => {
            if ((window as unknown as { __pwRejectNextSign?: boolean }).__pwRejectNextSign) {
              const err = new Error('User rejected the request.');
              err.name = 'WalletSignMessageError';
              throw err;
            }
            return origSign(msg);
          };
        }
      });

      await page1.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
      await connectInjectedPhantom(page1);

      // 1. Legacy keys removed while unrelated keys survive
      const storageState = await page1.evaluate(() => ({
        verified: window.localStorage.getItem('trenches_verified'),
        dismissed: window.localStorage.getItem('trenches_verify_dismissed'),
        unrelated: window.localStorage.getItem('phase1_keep_unrelated'),
      }));
      expect(storageState.verified).toBeNull();
      expect(storageState.dismissed).toBeNull();
      expect(storageState.unrelated).toBe('intact');

      // 2. Overview renders single Verify Wallet banner (never two competing buttons)
      const verifyBanner = page1.getByTestId('overview-alert-verify-wallet');
      await expect(verifyBanner).toBeVisible({ timeout: 15000 });
      const verifyButtonsCount = await page1
        .locator('button', { hasText: /verify wallet/i })
        .count();
      expect(verifyButtonsCount).toBe(1);

      await page1.screenshot({
        path: path.join(SCRATCH_DIR, 'phase1-overview-unverified.png'),
      });

      // 3. Dismiss banner -> verify zero persistence in browser storage & survives client navigation
      await page1.getByTestId('dismiss-verification-banner').click();
      await expect(verifyBanner).toHaveCount(0);

      const persistedAfterDismiss = await page1.evaluate(() => ({
        lsKeys: Object.keys(window.localStorage),
        ssKeys: Object.keys(window.sessionStorage),
      }));
      expect(
        persistedAfterDismiss.lsKeys.some((k) => k.includes('dismiss')),
        'localStorage must not persist verification dismissal'
      ).toBe(false);
      expect(
        persistedAfterDismiss.ssKeys.some((k) => k.includes('dismiss')),
        'sessionStorage must not persist verification dismissal'
      ).toBe(false);

      // Navigate client-side to Alpha Feed (via Command Palette since unauthorized tabs are hidden from sidebar)
      // and Raids (via sidebar) -> zero verification banners/buttons outside Overview, and dismissal stays active
      await expect(page1.getByTestId('tab-alpha-feed')).toHaveCount(0);
      await page1.getByRole('button', { name: /Quick jump/i }).first().click();
      await expect(page1.getByTestId('command-palette-dialog')).toBeVisible({ timeout: 5000 });
      await page1.getByText('Alpha Feed — Alpha Calls').click();
      await expect(page1).toHaveURL(/tab=ALPHA_FEED/i);
      await expect(page1.locator('button', { hasText: /verify wallet/i })).toHaveCount(0);
      await page1.getByTestId('tab-raids').click();
      await expect(page1).toHaveURL(/tab=RAIDS/i);
      await expect(page1.locator('button', { hasText: /verify wallet/i })).toHaveCount(0);

      // Return to Overview via client nav -> dismissal stays active
      await page1.getByTestId('tab-overview').click();
      await expect(page1.getByTestId('overview-block-membership')).toBeVisible();
      await expect(page1.getByTestId('overview-alert-verify-wallet')).toHaveCount(0);

      // 4. Connected-unverified clicking Stake intercepts before Stake mounts,
      // saves returnTo:<wallet>, clears dismissal, and returns to Overview
      await page1.getByTestId('tab-stake').click();
      await expect(page1.getByTestId('overview-alert-verify-wallet')).toBeVisible({
        timeout: 10000,
      });
      await expect(page1.getByTestId('stake-workspace')).toHaveCount(0);

      const savedReturnRaw = await page1.evaluate(
        (key) => window.sessionStorage.getItem(key),
        `returnTo:${walletLower}`
      );
      expect(savedReturnRaw).toBeTruthy();
      const savedReturn = JSON.parse(savedReturnRaw!);
      expect(savedReturn.workspace).toBe('STAKE');

      // 5. Wallet rejection shows inline cancellation message & Retry; next attempt verifies & auto-returns to Stake
      await page1.evaluate(() => {
        (window as unknown as { __pwRejectNextSign?: boolean }).__pwRejectNextSign = true;
      });
      await page1.getByTestId('overview-verify-wallet-btn').click();
      await expect(page1.getByTestId('overview-verification-error')).toHaveText(
        'Verification cancelled. Sign the message to verify your wallet.'
      );
      await expect(page1.getByTestId('overview-verify-wallet-btn')).toContainText(/retry/i);

      await page1.evaluate(() => {
        (window as unknown as { __pwRejectNextSign?: boolean }).__pwRejectNextSign = false;
      });
      await page1.getByTestId('overview-verify-wallet-btn').click();

      // Automatic one-time return to Stake workspace without auto-executing stake tx
      await expect(page1.getByTestId('stake-workspace')).toBeVisible({ timeout: 15000 });
      const consumedReturn = await page1.evaluate(
        (key) => window.sessionStorage.getItem(key),
        `returnTo:${walletLower}`
      );
      expect(consumedReturn).toBeNull();

      await page1.screenshot({
        path: path.join(SCRATCH_DIR, 'phase1-stake-returned.png'),
      });
      console.log('PAGE_ERRORS:', pageErrors);
      console.log('CONSOLE_ERRORS:', consoleErrors);
      expect(pageErrors).toEqual([]);
    } finally {
      await context1.close();
    }

    // 6. Amendment 04 §3.3: New browser context with same wallet identity & unverified session shows banner again
    const context2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page2 = await context2.newPage();
    try {
      await injectPhantomWallet(page2, kp);
      await page2.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
      await connectInjectedPhantom(page2);
      await expect(page2.getByTestId('overview-alert-verify-wallet')).toBeVisible({
        timeout: 15000,
      });
    } finally {
      await context2.close();
    }
  });
});
