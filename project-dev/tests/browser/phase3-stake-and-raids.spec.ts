import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import { injectPhantomWallet } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCRATCH_DIR =
  'C:/Users/1/.gemini/antigravity/brain/4fc41b5c-1cc4-4c2f-a421-7a3f200dcdb2/scratch';

test.describe('Phase 3 — Stake Single CTA, Verification Boundary & Raids Guest Flow', () => {
  test('guest Raids SUBMIT PROOF connects in place -> redirects to Overview -> auto-returns with raid highlighted & no auto-submit -> verified Stake shows single LOCK TOKENS CTA', async ({
    browser,
  }) => {
    const kp = Keypair.generate();
    const walletLower = kp.publicKey.toBase58().toLowerCase();

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    let raidSubmitPostCount = 0;

    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/campaigns/') && req.url().includes('/submit')) {
        raidSubmitPostCount += 1;
      }
    });

    try {
      await injectPhantomWallet(page, kp);
      await page.addInitScript(() => {
        try {
          window.localStorage.setItem(
            'trenchlabs_social_initiation_v1',
            JSON.stringify({
              completed: true,
              postUrl: 'https://x.com/TrenchLabsHQ/status/1',
              completedAt: new Date().toISOString(),
            })
          );
        } catch {
          // ignore
        }
      });

      const campaignsRes = await page.request.get(`${BASE_URL}/api/campaigns`);
      expect(campaignsRes.status()).toBe(200);
      const campaignsJson = await campaignsRes.json();
      const activeCamp = campaignsJson.campaigns?.find(
        (c: { status: string; expiresAt?: string }) =>
          c.status === 'ACTIVE' && (!c.expiresAt || new Date(c.expiresAt).getTime() > Date.now())
      );

      // 1. Open Raids as disconnected guest
      await page.goto(`${BASE_URL}/dashboard?tab=SOCIAL`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('body')).toContainText(/COMMUNITY REWARD RAIDS/i, {
        timeout: 15000,
      });

      if (activeCamp) {
        await expect(page.locator('body')).toContainText(activeCamp.title, { timeout: 15000 });

        // No in-card Authenticate or Retry Auth buttons
        await expect(page.getByRole('button', { name: /^Authenticate$|^Retry Auth$/i })).toHaveCount(0);

        // External Go to Post uses target="_blank" and rel="noopener noreferrer nofollow" and never stores returnTo
        const goToPost = page.getByTestId(`raid-go-to-post-${activeCamp.id}`);
        await expect(goToPost).toHaveAttribute('target', '_blank');
        await expect(goToPost).toHaveAttribute('rel', 'noopener noreferrer nofollow');
        const returnToBefore = await page.evaluate(
          (k) => window.sessionStorage.getItem(k),
          `trenchlabs:returnTo:${walletLower}`
        );
        expect(returnToBefore).toBeNull();

        // 2. Guest clicks SUBMIT PROOF -> opens wallet connector modal in place on Raids
        await page.getByTestId(`raid-submit-proof-${activeCamp.id}`).click();
        const phantomOption = page.getByRole('button', { name: /Phantom/i }).first();
        await expect(phantomOption).toBeVisible({ timeout: 5000 });
        await expect(page).toHaveURL(/tab=SOCIAL/i);

        // Connect unverified Phantom -> saves returnTo(RAIDS, raidId) & redirects to Overview
        await phantomOption.click();
        await expect(page.getByTestId('overview-alert-verify-wallet')).toBeVisible({
          timeout: 15000,
        });
        await expect(page).toHaveURL(/tab=OVERVIEW/i);

        const savedReturnRaw = await page.evaluate(
          (k) => window.sessionStorage.getItem(k),
          `trenchlabs:returnTo:${walletLower}`
        );
        expect(savedReturnRaw).toBeTruthy();
        const savedReturn = JSON.parse(savedReturnRaw!);
        expect(savedReturn.workspace).toBe('RAIDS');
        expect(savedReturn.raidId).toBe(activeCamp.id);

        // 3. Verify wallet on Overview -> auto-returns to Raids preserving raidId without auto-submitting
        await page.getByTestId('overview-verify-wallet-btn').click();
        await expect(page.locator(`[data-raid-id="${activeCamp.id}"]`)).toHaveAttribute(
          'data-selected-raid',
          'true',
          { timeout: 15000 }
        );
        await expect(page.getByTestId(`raid-selected-indicator-${activeCamp.id}`)).toBeVisible();
        await expect(page.locator('body')).toContainText('Wallet Authenticated & Ready');
        expect(raidSubmitPostCount).toBe(0);

        const consumedReturn = await page.evaluate(
          (k) => window.sessionStorage.getItem(k),
          `trenchlabs:returnTo:${walletLower}`
        );
        expect(consumedReturn).toBeNull();

        await page.screenshot({
          path: path.join(SCRATCH_DIR, 'phase3-raids-returned.png'),
        });
      }

      // 4. Navigate to Stake while verified -> renders single LOCK TOKENS CTA & no verification UI
      await page.getByTestId('tab-stake').click();
      const stakeForm = page.getByTestId('stake-verified-form');
      await expect(stakeForm).toBeVisible({ timeout: 15000 });
      await expect(stakeForm).toContainText('UNLOCK PRO ACCESS');
      await expect(stakeForm).toContainText('250 USD EQUIVALENT STAKED · 90-DAY LOCK');
      await expect(stakeForm).toContainText('AMOUNT TO STAKE');
      await expect(stakeForm).toContainText('PRO BENEFITS');
      await expect(stakeForm).toContainText('Unstake · subject to 90-day cooldown');

      await expect(page.getByTestId('lock-tokens-btn')).toHaveCount(1);
      await expect(page.getByTestId('lock-tokens-btn')).toContainText('LOCK TOKENS');
      await expect(page.getByTestId('overview-alert-verify-wallet')).toHaveCount(0);
      await expect(page.getByRole('button', { name: /Verify Wallet|Authenticate/i })).toHaveCount(0);

      // Clicking LOCK TOKENS when StakePoint pool is unconfigured displays inline error & re-enables button
      await page.getByTestId('lock-tokens-btn').click();
      await expect(page.getByTestId('stake-tx-error')).toBeVisible();
      await expect(page.getByTestId('lock-tokens-btn')).toBeEnabled();

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase3-stake-verified.png'),
      });

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
