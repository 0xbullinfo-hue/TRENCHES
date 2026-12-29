import { test, expect, type Page } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCRATCH_DIR =
  'C:/Users/1/.gemini/antigravity/brain/4fc41b5c-1cc4-4c2f-a421-7a3f200dcdb2/scratch';

const LEGACY_RGB = [
  'rgb(10, 14, 19)',
  'rgb(17, 22, 29)',
  'rgb(22, 28, 36)',
  'rgb(167, 139, 250)',
  'rgb(251, 146, 60)',
];

async function assertCleanInkLayout(page: Page) {
  const audit = await page.evaluate((forbiddenColors: string[]) => {
    const forbidden = new Set(forbiddenColors);
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const violations: string[] = [];
    for (const el of Array.from(document.querySelectorAll('main *, header *'))) {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      if (forbidden.has(st.backgroundColor) || forbidden.has(st.color)) {
        violations.push(`${el.tagName}:${st.backgroundColor}:${st.color}`);
      }
    }
    return { overflow, violations: violations.slice(0, 8) };
  }, LEGACY_RGB);

  expect(audit.overflow, 'Expected zero horizontal overflow on Stake view').toBe(false);
  expect(audit.violations, 'Expected pure Ink Navy x Mint Green surfaces').toEqual([]);
}

test.describe('Phase 4 — Stake Workspace & Verification Routing E2E', () => {
  test.describe.configure({ timeout: 90000 });

  test('desktop (1440x900): disconnected CONNECT TO STAKE, unverified SSR/tab pre-mount redirect -> returnTo -> rejected amount preserve -> non-reloading PRO unlock', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const stakeConfirmCalls: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/stake/confirm')) {
        stakeConfirmCalls.push(req.url());
      }
    });

    try {
      // 1. Direct SSR /dashboard/stake while unauthenticated redirects cleanly to /dashboard?tab=STAKE
      await page.goto(`${BASE_URL}/dashboard/stake`, { waitUntil: 'networkidle' });
      await expect(page).toHaveURL(/\/dashboard\?tab=STAKE/i);
      const disCard = page.getByTestId('stake-disconnected-card');
      await expect(disCard).toBeVisible();
      await expect(page.getByTestId('connect-to-stake-btn')).toHaveCount(1);
      await expect(page.getByTestId('connect-to-stake-btn')).toContainText('CONNECT TO STAKE');
      await expect(page.getByTestId('header-wallet-control')).toHaveAttribute('data-stake-secondary', 'true');
      await expect(page.locator('body')).not.toContainText(/LIVE STAKEPOINT APR/i);
      await assertCleanInkLayout(page);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase4-stake-disconnected-desktop.png'),
      });

      // 2. Connect unverified wallet on Overview, then visit /dashboard?tab=STAKE -> blocks mount, stores returnTo, routes to Overview
      const kp = Keypair.generate();
      const walletAddr = kp.publicKey.toBase58();
      const walletLower = walletAddr.toLowerCase();

      let sessionTier: 'guest' | 'member' | 'pro' = 'member';
      let isSessionVerified = false;
      let shouldFailConfirm = true;

      await page.route('**/api/auth/session*', async (route) => {
        if (route.request().method() === 'POST') {
          isSessionVerified = true;
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              authenticated: true,
              cryptoVerified: true,
              wallet: walletAddr,
              isAdmin: false,
              tier: sessionTier,
              membershipTier: sessionTier,
              dashboardTier: sessionTier,
              expiresAt: '2030-01-01T00:00:00.000Z',
            }),
          });
          return;
        }
        if (!isSessionVerified) {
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
            wallet: walletAddr,
            isAdmin: false,
            tier: sessionTier,
            membershipTier: sessionTier,
            dashboardTier: sessionTier,
            stakedAmount: sessionTier === 'pro' ? 35000 : null,
            tokenSymbol: 'GENESIS',
            tierExpiresAt: sessionTier === 'pro' ? '2027-02-20T00:00:00.000Z' : null,
            hasPublishedAlpha: true,
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: {
              isAdmin: false,
              tier: sessionTier,
              membershipTier: sessionTier,
              proEligibility:
                sessionTier === 'pro'
                  ? { eligible: true, stakedTokens: 35000, latestUnlockAt: '2027-02-20T00:00:00.000Z' }
                  : { eligible: false, stakedTokens: 0, latestUnlockAt: null },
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
            tier: sessionTier === 'pro' ? 'PRO' : 'LAB_MEMBER',
            items: [],
            callers: [],
            portfolio: { claimedCount: 0, totalRealizedPnl: '—', history: [] },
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
            wallet: walletAddr,
            current_tier: sessionTier === 'pro' ? 'pro' : 'member',
            stake:
              sessionTier === 'pro'
                ? {
                    amount_raw: '35000000000',
                    amount_genesis: 35000,
                    amount_usd: 350,
                    staked_at: '2026-11-22T00:00:00.000Z',
                    unlocks_at: '2027-02-20T00:00:00.000Z',
                    days_remaining: 90,
                    status: 'active',
                  }
                : {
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
                usd_target: 250,
                genesis_usd_price: 0.01,
                token_amount: '25000',
              },
              twap_source: 'DEXSCREENER',
            },
            eligible_for_pro: sessionTier === 'pro',
            gap_to_pro_usd: sessionTier === 'pro' ? 0 : 250,
            stakepoint: { configured: true, program_configured: true, pool_configured: true },
          }),
        });
      });

      await page.route('**/api/stake/confirm*', async (route) => {
        if (shouldFailConfirm) {
          await route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ ok: false, message: 'On-chain stake lock below 60 days.' }),
          });
          return;
        }
        sessionTier = 'pro';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, tier: 'pro' }),
        });
      });

      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard?tab=STAKE`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('overview-alert-verify-wallet')).toBeVisible({
        timeout: 15000,
      });
      await expect(page.getByTestId('stake-verified-form')).toHaveCount(0);

      const savedReturnRaw = await page.evaluate(
        (k) => window.sessionStorage.getItem(k),
        `returnTo:${walletLower}`
      );
      expect(savedReturnRaw).toBeTruthy();
      expect(JSON.parse(savedReturnRaw!).workspace).toBe('STAKE');

      // 3. Verify wallet on Overview -> auto-returns to Stake, exposes 1 LOCK TOKENS CTA + pool link, ZERO auto-submit
      await page.getByTestId('overview-verify-wallet-btn').click();
      await expect(page.getByTestId('stake-verified-form')).toBeVisible({ timeout: 15000 });
      expect(stakeConfirmCalls.length).toBe(0);
      expect(
        await page.evaluate((k) => window.sessionStorage.getItem(k), `returnTo:${walletLower}`)
      ).toBeNull();

      await expect(page.getByTestId('lock-tokens-btn')).toHaveCount(1);
      await expect(page.getByTestId('stakepoint-pool-link')).toHaveAttribute(
        'href',
        'https://stakepoint.app/pool/test-genesis-pool'
      );
      await expect(page.locator('body')).not.toContainText(/LIVE STAKEPOINT APR/i);
      await assertCleanInkLayout(page);

      // Mark window before submit to prove non-reloading success transition
      await page.evaluate(() => {
        (window as unknown as { __phase4NoReloadMarker?: string }).__phase4NoReloadMarker = 'ALIVE';
      });

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase4-stake-verified-form-desktop.png'),
      });

      // 4. Enter custom USD amount + tx signature -> server failure shows inline error and preserves entered amount
      await page.locator('#usd-amount').fill('350');
      await page.locator('#tx-sig').fill('5Ver7CJ4d1k6JvJm9JuG8F7z6kXn1sYQp2w3e4r5t6y7u8i9o0p');
      await page.getByTestId('lock-tokens-btn').click();

      await expect(page.getByTestId('stake-tx-error')).toContainText('On-chain stake lock below 60 days.');
      await expect(page.locator('#usd-amount')).toHaveValue('350');
      await expect(page.getByTestId('lock-tokens-btn')).toBeEnabled();

      // 5. Retry cleanly -> transitions in-place to PRO MEMBERSHIP ACTIVE & unlocks Alpha Feed without reload
      shouldFailConfirm = false;
      await page.getByTestId('lock-tokens-btn').click();

      await expect(page.getByTestId('stake-pro-active-summary')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('current-stake-card')).toContainText('$350');
      await expect(page.getByTestId('tab-submit-alpha')).toBeVisible({ timeout: 10000 });
      await expect(page.getByTestId('stakepoint-pool-link')).toHaveAttribute(
        'href',
        'https://stakepoint.app/pool/test-genesis-pool'
      );
      const markerStillAlive = await page.evaluate(
        () => (window as unknown as { __phase4NoReloadMarker?: string }).__phase4NoReloadMarker
      );
      expect(markerStillAlive).toBe('ALIVE');

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase4-stake-pro-active-desktop.png'),
      });

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('mobile (375x812): Ink Navy Stake layout has zero horizontal overflow and clear single-CTA flow', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      const kp = Keypair.generate();
      const walletAddr = kp.publicKey.toBase58();

      await page.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: walletAddr,
            isAdmin: false,
            tier: 'member',
            membershipTier: 'member',
            dashboardTier: 'member',
            hasPublishedAlpha: true,
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: { isAdmin: false, tier: 'member', membershipTier: 'member' },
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
            items: [],
            callers: [],
            portfolio: { claimedCount: 0, totalRealizedPnl: '—', history: [] },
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
            pools: [{ poolUrl: 'https://stakepoint.app/pool/mobile-genesis-pool' }],
          }),
        });
      });

      await page.route('**/api/stake/status*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            wallet: walletAddr,
            current_tier: 'member',
            stake: {
              amount_raw: '0',
              amount_genesis: 0,
              amount_usd: 0,
              staked_at: null,
              unlocks_at: null,
              days_remaining: 0,
              status: 'none',
            },
            thresholds: { pro: { usd_target: 250, genesis_usd_price: 0.01, token_amount: '25000' } },
            eligible_for_pro: false,
            gap_to_pro_usd: 250,
            stakepoint: { configured: true, program_configured: true, pool_configured: true },
          }),
        });
      });

      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard?tab=STAKE`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('stake-verified-form')).toBeVisible({ timeout: 15000 });
      await expect(page.getByTestId('lock-tokens-btn')).toHaveCount(1);
      await assertCleanInkLayout(page);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase4-stake-verified-mobile.png'),
      });

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
