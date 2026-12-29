import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import fs from 'node:fs';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function makeRaidsFixture(wallet: string) {
  return [
    {
      id: 'p10-raid-active',
      title: 'TrenchLabs Launch Amplification',
      description: 'Like, retweet, and quote the official launch thread.',
      tweetUrl: 'https://x.com/trenchlabs/status/101',
      rewardAmount: '50,000 Tokens',
      totalPool: '500,000 Tokens',
      status: 'ACTIVE',
      targetActions: ['Like', 'Retweet', 'Quote'],
      durationHours: 24,
      createdAt: '2026-11-23T00:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
    },
    {
      id: 'p10-raid-pending',
      title: 'Ecosystem Partner Raid',
      description: 'Retweet partner announcement with your thesis.',
      tweetUrl: 'https://x.com/trenchlabs/status/102',
      rewardAmount: '25,000 Tokens',
      totalPool: '250,000 Tokens',
      status: 'ACTIVE',
      targetActions: ['Retweet'],
      durationHours: 48,
      createdAt: '2026-11-22T12:00:00.000Z',
      expiresAt: '2099-01-01T00:00:00.000Z',
      userSubmission: {
        id: 'sub-pend-1',
        campaignId: 'p10-raid-pending',
        walletAddress: wallet,
        xHandle: '@raider1',
        retweetUrl: 'https://x.com/raider1/status/999',
        status: 'PENDING',
        submittedAt: '2026-11-22T13:00:00.000Z',
      },
    },
    {
      id: 'p10-raid-approved',
      title: 'Genesis Community Snapshot Raid',
      description: 'Concluded campaign with verified airdrop distribution.',
      tweetUrl: 'https://x.com/trenchlabs/status/100',
      rewardAmount: '100,000 Tokens',
      totalPool: '1,000,000 Tokens',
      status: 'COMPLETED',
      targetActions: ['Like', 'Retweet'],
      durationHours: 24,
      createdAt: '2026-11-20T00:00:00.000Z',
      expiresAt: '2026-11-21T00:00:00.000Z',
      userSubmission: {
        id: 'sub-app-1',
        campaignId: 'p10-raid-approved',
        walletAddress: wallet,
        xHandle: '@raider1',
        retweetUrl: 'https://x.com/raider1/status/888',
        status: 'AIRDROPPED',
        airdropTx: '5xSolanaTxHash11111111111111111111111',
        submittedAt: '2026-11-20T05:00:00.000Z',
      },
    },
  ];
}

test.describe('Phase 10 — Raids Workspace Refinement & Accessibility', () => {
  test('desktop (1440x900): ALL | AVAILABLE | COMPLETED filters, PENDING REVIEW vs APPROVED badges, axe-core & screenshot', async ({
    browser,
  }) => {
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    const campaigns = makeRaidsFixture(wallet);

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    try {
      await page.addInitScript(() => {
        window.localStorage.setItem(
          'trenchlabs_social_initiation_v1',
          JSON.stringify({ completed: true, completedAt: '2026-11-23T00:00:00.000Z' })
        );
      });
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
            entitlement: { tier: 'member', membershipTier: 'member', isAdmin: false, dashboardTier: 'member' },
          }),
        });
      });
      await page.route('**/api/campaigns*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, campaigns }),
        });
      });
      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, items: [], tier: 'MEMBER' }),
        });
      });

      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      // Verify ALL | AVAILABLE | COMPLETED filters and real counts
      await expect(page.getByTestId('raids-filter-all')).toContainText('3');
      await expect(page.getByTestId('raids-filter-available')).toContainText('2');
      await expect(page.getByTestId('raids-filter-completed')).toContainText('1');

      // Verify PENDING REVIEW vs APPROVED substatus badges
      await expect(page.getByTestId('raid-submission-status-p10-raid-pending')).toHaveText(
        'PENDING REVIEW'
      );
      await expect(page.getByTestId('raid-submission-status-p10-raid-approved')).toHaveText(
        'APPROVED'
      );

      // Filter to AVAILABLE -> hides COMPLETED card
      await page.getByTestId('raids-filter-available').click();
      await expect(page.getByText('TrenchLabs Launch Amplification')).toBeVisible();
      await expect(page.getByText('Genesis Community Snapshot Raid')).toHaveCount(0);

      // Filter to COMPLETED -> shows COMPLETED card
      await page.getByTestId('raids-filter-completed').click();
      await expect(page.getByText('Genesis Community Snapshot Raid')).toBeVisible();
      await expect(page.getByText('TrenchLabs Launch Amplification')).toHaveCount(0);

      // Return to ALL for screenshot & axe audit
      await page.getByTestId('raids-filter-all').click();
      await expect(page.getByText('TrenchLabs Launch Amplification')).toBeVisible();

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      const axeResults = await new AxeBuilder({ page })
        .include('[data-testid="raids-workspace"], #tabpanel-raids, main')
        .analyze();
      const seriousOrCritical = axeResults.violations.filter(
        (v: { impact?: string | null }) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(seriousOrCritical).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase10-raids-desktop.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });

  test('mobile (375x812): Raids workspace has zero horizontal overflow, passes axe-core & screenshot', async ({
    browser,
  }) => {
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    const campaigns = makeRaidsFixture(wallet);

    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();

    try {
      await page.addInitScript(() => {
        window.localStorage.setItem(
          'trenchlabs_social_initiation_v1',
          JSON.stringify({ completed: true, completedAt: '2026-11-23T00:00:00.000Z' })
        );
      });
      await page.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet,
            isAdmin: false,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'free',
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: false, dashboardTier: 'free' },
          }),
        });
      });
      await page.route('**/api/campaigns*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, campaigns }),
        });
      });

      await injectPhantomWallet(page, kp);
      await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('raids-filter-all')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      const axeResults = await new AxeBuilder({ page })
        .include('main')
        .analyze();
      const seriousOrCritical = axeResults.violations.filter(
        (v: { impact?: string | null }) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(seriousOrCritical).toEqual([]);

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase10-raids-mobile.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });
});
