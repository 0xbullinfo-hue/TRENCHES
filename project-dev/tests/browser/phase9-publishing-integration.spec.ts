import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import { ADMIN_WALLET } from '../../src/lib/config';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';

test.describe('Phase 9 — Alpha Publishing Integration & Provenance E2E', () => {
  test('Save Draft from shortlisted submission keeps SHORTLISTED; Publish Immediately transitions to PUBLISHED with publishedCallId', async ({
    browser,
  }) => {
    const adminKp = Keypair.generate();
    const subWallet = Keypair.generate().publicKey.toBase58();
    const queue: Array<Record<string, unknown>> = [
      {
        id: 'pw-p9-sub-1',
        submissionCode: 'TRN-P9001',
        submitterWallet: subWallet,
        chain: 'SOLANA',
        ca: 'So11111111111111111111111111111111111111112',
        normalizedCa: 'So11111111111111111111111111111111111111112',
        dedupKey: 'SOLANA:So11111111111111111111111111111111111111112',
        ticker: 'P9E2E',
        note: 'Phase 9 draft-then-publish thesis',
        xUrl: 'https://x.com/p9e2e/status/1',
        websiteUrl: 'https://p9e2e.xyz',
        status: 'SHORTLISTED',
        createdAt: '2026-11-23T00:00:00.000Z',
        updatedAt: '2026-11-23T00:00:00.000Z',
        events: [
          {
            id: 'ev-1',
            fromStatus: null,
            toStatus: 'SUBMITTED',
            actor: 'SUBMITTER',
            at: '2026-11-23T00:00:00.000Z',
          },
        ],
      },
    ];
    const adminCalls: Array<Record<string, unknown>> = [];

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
            dashboardTier: 'free',
            entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true, dashboardTier: 'free' },
          }),
        });
      });

      await page.route('**/api/alphas*', async (route) => {
        const method = route.request().method();
        if (method === 'POST') {
          const body = JSON.parse(route.request().postData() || '{}');
          const rec = {
            id: 'p9-call-draft-1',
            name: body.name,
            ticker: `$${String(body.ticker).replace(/^\$+/, '')}`,
            chain: body.chain,
            ca: body.ca,
            status: 'LIVE',
            statusLabel: body.publishStatus === 'DRAFT' ? 'DRAFT' : 'LIVE CALL',
            publishStatus: body.publishStatus,
            sourceSubmissionId: body.sourceSubmissionId,
            entryMarketCap: '$250K',
            marketCap: '$250K',
            caller: '@TrenchLabsAdmin',
            takeProfits: [{ label: '2x', multiple: 2, targetMc: '$500K', hit: false }],
            stopLoss: '-25% SL',
            links: [],
            destinations: body.destinations || ['ALPHA'],
          };
          adminCalls.unshift(rec);
          // DRAFT must NOT mark submission PUBLISHED; only PUBLISHED does
          if (body.publishStatus === 'PUBLISHED' && body.sourceSubmissionId) {
            queue[0] = { ...queue[0], status: 'PUBLISHED', publishedCallId: rec.id };
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, items: [], adminItems: adminCalls }),
          });
          return;
        }
        if (method === 'PATCH' || method === 'PUT') {
          const body = JSON.parse(route.request().postData() || '{}');
          const idx = adminCalls.findIndex((c) => c.id === body.id);
          if (idx !== -1 && body.publishStatus === 'PUBLISHED') {
            adminCalls[idx] = { ...adminCalls[idx], publishStatus: 'PUBLISHED', statusLabel: 'LIVE CALL' };
            if (adminCalls[idx].sourceSubmissionId) {
              queue[0] = {
                ...queue[0],
                status: 'PUBLISHED',
                publishedCallId: adminCalls[idx].id,
              };
            }
          }
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, items: adminCalls, adminItems: adminCalls }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, items: [], adminItems: adminCalls }),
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
              ALL: 1,
              SUBMITTED: 0,
              UNDER_REVIEW: 0,
              MORE_INFO_REQUIRED: 0,
              SHORTLISTED: queue[0].status === 'SHORTLISTED' ? 1 : 0,
              PUBLISHED: queue[0].status === 'PUBLISHED' ? 1 : 0,
              REJECTED: 0,
            },
            page: 1,
            pageSize: 20,
            total: 1,
          }),
        });
      });

      await injectPhantomWallet(page, adminKp, ADMIN_WALLET);
      await page.goto(`${BASE_URL}/dashboard?tab=REVIEW_QUEUE`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await page.getByTestId('publish-in-call-editor-btn').click();
      await expect(page.getByTestId('call-editor-source-provenance')).toContainText('TRN-P9001');

      // 1. Save Draft -> toast confirms submission remains shortlisted
      await page.getByTestId('admin-save-draft-btn').click();
      await expect(
        page
          .getByText(/Draft saved\. Submission TRN-P9001 remains shortlisted until publication\./i)
          .first()
      ).toBeVisible();

      // Switch back to SUBMISSIONS -> still SHORTLISTED
      await page.getByTestId('review-queue-tab-submissions').click();
      await expect(page.getByTestId('queue-item-TRN-P9001')).toContainText('SHORTLISTED');

      // 2. Now publish directly via Call Editor -> transitions to PUBLISHED with publishedCallId
      await page.getByTestId('publish-in-call-editor-btn').click();
      await page.getByTestId('admin-publish-now-btn').click();
      await expect(page.getByTestId('queue-item-TRN-P9001')).toContainText('PUBLISHED');
      await expect(page.getByTestId('review-submission-detail')).toContainText('p9-call-draft-1');
    } finally {
      await ctx.close();
    }
  });
});
