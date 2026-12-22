import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import fs from 'node:fs';
import { ADMIN_WALLET } from '../../src/lib/config';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function makeQueueSeed(submitterWallet: string) {
  return [
    {
      id: 'pw-rq-1',
      submissionCode: 'TRN-RQ001',
      submitterWallet,
      chain: 'SOLANA',
      ca: 'So11111111111111111111111111111111111111112',
      normalizedCa: 'So11111111111111111111111111111111111111112',
      dedupKey: 'SOLANA:So11111111111111111111111111111111111111112',
      ticker: 'RQTK1',
      note: 'Solana breakout thesis',
      xUrl: 'https://x.com/rqtk1/status/1',
      websiteUrl: 'https://rqtk1.xyz',
      marketSnapshot: {
        marketCap: 320000,
        liquidity: 64000,
        volume24h: 95000,
        source: 'DexScreener',
        stale: false,
        capturedAt: '2026-11-23T00:00:00.000Z',
      },
      status: 'SUBMITTED',
      createdAt: '2026-11-23T00:00:00.000Z',
      updatedAt: '2026-11-23T00:00:00.000Z',
      internalNotes: 'Admin-only note',
      events: [
        {
          id: 'ev-rq-1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-23T00:00:00.000Z',
        },
      ],
    },
    {
      id: 'pw-rq-2',
      submissionCode: 'TRN-RQ002',
      submitterWallet,
      chain: 'BASE',
      ca: '0x6666666666666666666666666666666666666666',
      normalizedCa: '0x6666666666666666666666666666666666666666',
      dedupKey: 'BASE:0x6666666666666666666666666666666666666666',
      ticker: 'RQTK2',
      note: 'Shortlisted Base setup',
      xUrl: 'https://x.com/rqtk2/status/2',
      websiteUrl: 'https://rqtk2.xyz',
      status: 'SHORTLISTED',
      createdAt: '2026-11-22T12:00:00.000Z',
      updatedAt: '2026-11-22T14:00:00.000Z',
      internalNotes: 'Ready for Call Editor',
      events: [
        {
          id: 'ev-rq-2',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T12:00:00.000Z',
        },
        {
          id: 'ev-rq-3',
          fromStatus: 'UNDER_REVIEW',
          toStatus: 'SHORTLISTED',
          actor: 'ADMIN',
          at: '2026-11-22T14:00:00.000Z',
          message: 'Status updated to SHORTLISTED',
        },
      ],
    },
  ];
}

test.describe('Phase 8 — Admin Review Queue, Provenance & Accessibility', () => {
  test('desktop (1440x900): Free Admin accesses Review Queue, SUBMITTED-only badge, signed triage, Call Editor prefill & axe-core', async ({
    browser,
  }) => {
    const adminKp = Keypair.generate();
    const adminWallet = ADMIN_WALLET;
    const subWallet = Keypair.generate().publicKey.toBase58();
    const queue: Array<Record<string, unknown>> = makeQueueSeed(subWallet);
    let postAlphasCount = 0;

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
            wallet: adminWallet,
            isAdmin: true,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'free',
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true, dashboardTier: 'free' },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        if (route.request().method() === 'POST') {
          postAlphasCount += 1;
          const body = JSON.parse(route.request().postData() || '{}');
          expect(body.sourceSubmissionId).toBe('pw-rq-2');
          const idx = queue.findIndex((s) => s.id === 'pw-rq-2');
          queue[idx] = {
            ...queue[idx],
            status: 'PUBLISHED',
            publishedCallId: 'rqtk2-call-1',
          };
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, items: [], adminItems: [] }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, items: [], adminItems: [] }),
        });
      });

      await page.route('**/api/campaigns*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, campaigns: [] }),
        });
      });

      await page.route('**/api/admin/alpha-submissions?*', async (route) => {
        const url = new URL(route.request().url());
        const status = url.searchParams.get('status') || 'ALL';
        const counts = {
          ALL: queue.length,
          SUBMITTED: queue.filter((s) => s.status === 'SUBMITTED').length,
          UNDER_REVIEW: queue.filter((s) => s.status === 'UNDER_REVIEW').length,
          MORE_INFO_REQUIRED: queue.filter((s) => s.status === 'MORE_INFO_REQUIRED').length,
          SHORTLISTED: queue.filter((s) => s.status === 'SHORTLISTED').length,
          PUBLISHED: queue.filter((s) => s.status === 'PUBLISHED').length,
          REJECTED: queue.filter((s) => s.status === 'REJECTED').length,
        };
        const filtered = status === 'ALL' ? queue : queue.filter((s) => s.status === status);
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            items: filtered,
            counts,
            page: 1,
            pageSize: 20,
            total: filtered.length,
          }),
        });
      });

      await page.route('**/api/admin/alpha-submissions/*', async (route) => {
        if (route.request().method() !== 'PATCH') return route.fallback();
        const id = route.request().url().split('/').pop();
        const body = JSON.parse(route.request().postData() || '{}');
        const idx = queue.findIndex((s) => s.id === id);
        queue[idx] = {
          ...queue[idx],
          ...(body.status ? { status: body.status } : {}),
          ...(body.internalNotes !== undefined ? { internalNotes: body.internalNotes } : {}),
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, submission: queue[idx] }),
        });
      });

      await injectPhantomWallet(page, adminKp, ADMIN_WALLET);
      await page.goto(`${BASE_URL}/dashboard?tab=REVIEW_QUEUE`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      // Admin without PRO retains unrestricted Alpha Feed + Review Queue access; sidebar badge shows SUBMITTED count = 1
      await expect(page.getByTestId('review-queue-root')).toBeVisible();
      await expect(page.getByTestId('tab-alpha-feed')).toHaveCount(1);
      await expect(page.getByTestId('tab-review-queue')).toContainText('1');

      // Default tab is SUBMISSIONS
      await expect(page.getByTestId('queue-item-TRN-RQ001')).toBeVisible();
      await expect(page.getByTestId('review-submission-detail')).toContainText('Admin-only note');

      // Move TRN-RQ001 to UNDER_REVIEW -> SUBMITTED badge disappears
      await page.getByRole('button', { name: 'Move to Review' }).click();
      await expect(page.getByTestId('review-submission-detail')).toContainText('UNDER REVIEW');

      // Select TRN-RQ002 (SHORTLISTED) -> Publish in Call Editor
      await page.getByTestId('queue-item-TRN-RQ002').click();
      await page.getByTestId('publish-in-call-editor-btn').click();
      await expect(page.getByTestId('call-editor-source-provenance')).toContainText('TRN-RQ002');

      // Publish via existing Call Editor -> sends sourceSubmissionId & transitions to PUBLISHED
      await page.getByTestId('admin-publish-now-btn').click();
      await expect.poll(() => postAlphasCount).toBe(1);
      await expect(page.getByTestId('queue-item-TRN-RQ002')).toContainText('PUBLISHED');

      // Switch to CONTENT & CAMPAIGNS tabs to confirm existing Admin features preserved
      await page.getByTestId('review-queue-tab-content').click();
      await expect(page.getByTestId('admin-subtab-content')).toBeVisible();
      await page.getByTestId('review-queue-tab-campaigns').click();
      await expect(page.getByTestId('admin-subtab-campaigns')).toBeVisible();
      await expect(page.getByTestId('review-queue-tab-submissions')).toBeVisible();
      await page.getByTestId('review-queue-tab-submissions').click();

      // Axe-core audit on desktop Review Queue
      const axeResults = await new AxeBuilder({ page })
        .include('[data-testid="review-queue-workspace"]')
        .analyze();
      const seriousOrCritical = axeResults.violations.filter(
        (v: { impact?: string | null }) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(seriousOrCritical).toEqual([]);

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase8-review-queue-desktop.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });

  test('mobile (375x812): Review Queue has zero horizontal overflow, passes axe-core & screenshot', async ({
    browser,
  }) => {
    const adminKp = Keypair.generate();
    const adminWallet = ADMIN_WALLET;
    const queue = makeQueueSeed(Keypair.generate().publicKey.toBase58());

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
            wallet: adminWallet,
            isAdmin: true,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'free',
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true, dashboardTier: 'free' },
          }),
        });
      });
      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, items: [], adminItems: [] }),
        });
      });
      await page.route('**/api/admin/alpha-submissions?*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            items: queue,
            counts: {
              ALL: 2,
              SUBMITTED: 1,
              UNDER_REVIEW: 0,
              MORE_INFO_REQUIRED: 0,
              SHORTLISTED: 1,
              PUBLISHED: 0,
              REJECTED: 0,
            },
            page: 1,
            pageSize: 20,
            total: 2,
          }),
        });
      });

      await injectPhantomWallet(page, adminKp, ADMIN_WALLET);
      await page.goto(`${BASE_URL}/dashboard?tab=REVIEW_QUEUE`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('review-queue-root')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      const axeResults = await new AxeBuilder({ page })
        .include('[data-testid="review-queue-workspace"]')
        .analyze();
      const seriousOrCritical = axeResults.violations.filter(
        (v: { impact?: string | null }) => v.impact === 'critical' || v.impact === 'serious'
      );
      expect(seriousOrCritical).toEqual([]);

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase8-review-queue-mobile.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });

  test('Non-Admin (PRO) user hitting ?tab=REVIEW_QUEUE is rejected fail-closed', async ({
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
            entitlement: { tier: 'pro', membershipTier: 'pro', isAdmin: false, dashboardTier: 'pro' },
          }),
        });
      });
      await page.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, items: [], tier: 'PRO' }),
        });
      });

      await injectPhantomWallet(page, proKp);
      await page.goto(`${BASE_URL}/dashboard?tab=REVIEW_QUEUE`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('admin-unauthorized-panel')).toBeVisible();
      await expect(page.getByTestId('review-queue-root')).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});
