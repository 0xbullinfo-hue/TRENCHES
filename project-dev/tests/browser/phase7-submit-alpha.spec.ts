import { test, expect } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import fs from 'node:fs';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCREENSHOT_DIR = path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function makeFixtureSubmissions(wallet: string) {
  return [
    {
      id: 'pw-sub-submitted',
      submissionCode: 'TRN-SUB001',
      submitterWallet: wallet,
      chain: 'SOLANA',
      ca: 'So11111111111111111111111111111111111111112',
      ticker: 'SOLX',
      note: 'Fresh liquidity expansion',
      xUrl: 'https://x.com/solx/status/1',
      websiteUrl: 'https://solx.xyz',
      status: 'SUBMITTED',
      createdAt: '2026-11-22T09:00:00.000Z',
      updatedAt: '2026-11-22T09:00:00.000Z',
      events: [
        {
          id: 'ev-s1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T09:00:00.000Z',
        },
      ],
    },
    {
      id: 'pw-sub-review',
      submissionCode: 'TRN-REV002',
      submitterWallet: wallet,
      chain: 'ETHEREUM',
      ca: '0x1111111111111111111111111111111111111111',
      ticker: 'ETHX',
      xUrl: 'https://x.com/ethx/status/2',
      websiteUrl: '',
      status: 'UNDER_REVIEW',
      createdAt: '2026-11-22T08:00:00.000Z',
      updatedAt: '2026-11-22T10:00:00.000Z',
      events: [
        {
          id: 'ev-r1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T08:00:00.000Z',
        },
        {
          id: 'ev-r2',
          fromStatus: 'SUBMITTED',
          toStatus: 'UNDER_REVIEW',
          actor: 'ADMIN',
          at: '2026-11-22T10:00:00.000Z',
          message: 'Assigned to analyst desk',
        },
      ],
    },
    {
      id: 'pw-sub-moreinfo',
      submissionCode: 'TRN-INF003',
      submitterWallet: wallet,
      chain: 'BASE',
      ca: '0x2222222222222222222222222222222222222222',
      ticker: 'BASEX',
      xUrl: 'https://x.com/basex/status/3',
      websiteUrl: 'https://basex.xyz',
      status: 'MORE_INFO_REQUIRED',
      moreInfoMessage: 'Please verify LP lock duration',
      createdAt: '2026-11-22T07:00:00.000Z',
      updatedAt: '2026-11-22T11:00:00.000Z',
      events: [
        {
          id: 'ev-m1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T07:00:00.000Z',
        },
        {
          id: 'ev-m2',
          fromStatus: 'SUBMITTED',
          toStatus: 'MORE_INFO_REQUIRED',
          actor: 'ADMIN',
          at: '2026-11-22T11:00:00.000Z',
          message: 'Please verify LP lock duration',
        },
      ],
    },
    {
      id: 'pw-sub-shortlisted',
      submissionCode: 'TRN-SHRT04',
      submitterWallet: wallet,
      chain: 'BSC',
      ca: '0x3333333333333333333333333333333333333333',
      ticker: 'BSCX',
      xUrl: 'https://x.com/bscx/status/4',
      websiteUrl: '',
      status: 'SHORTLISTED',
      createdAt: '2026-11-22T06:00:00.000Z',
      updatedAt: '2026-11-22T12:00:00.000Z',
      events: [
        {
          id: 'ev-sh1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T06:00:00.000Z',
        },
      ],
    },
    {
      id: 'pw-sub-published',
      submissionCode: 'TRN-PUB005',
      submitterWallet: wallet,
      chain: 'SOLANA',
      ca: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
      ticker: 'PUBX',
      xUrl: 'https://x.com/pubx/status/5',
      websiteUrl: 'https://pubx.xyz',
      status: 'PUBLISHED',
      publishedCallId: 'pubx-call-777',
      publishedAt: '2026-11-22T14:00:00.000Z',
      createdAt: '2026-11-22T05:00:00.000Z',
      updatedAt: '2026-11-22T14:00:00.000Z',
      events: [
        {
          id: 'ev-p1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T05:00:00.000Z',
        },
        {
          id: 'ev-p2',
          fromStatus: 'SHORTLISTED',
          toStatus: 'PUBLISHED',
          actor: 'ADMIN',
          at: '2026-11-22T14:00:00.000Z',
          message: 'Published as Alpha call pubx-call-777',
        },
      ],
    },
    {
      id: 'pw-sub-rejected',
      submissionCode: 'TRN-REJ006',
      submitterWallet: wallet,
      chain: 'BASE',
      ca: '0x4444444444444444444444444444444444444444',
      ticker: 'REJX',
      xUrl: 'https://x.com/rejx/status/6',
      websiteUrl: '',
      status: 'REJECTED',
      rejectionReason: 'Insufficient on-chain liquidity depth',
      cooldownUntil: '2026-12-22T15:00:00.000Z',
      createdAt: '2026-11-22T04:00:00.000Z',
      updatedAt: '2026-11-22T15:00:00.000Z',
      events: [
        {
          id: 'ev-rj1',
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: '2026-11-22T04:00:00.000Z',
        },
        {
          id: 'ev-rj2',
          fromStatus: 'UNDER_REVIEW',
          toStatus: 'REJECTED',
          actor: 'ADMIN',
          at: '2026-11-22T15:00:00.000Z',
          message: 'Insufficient on-chain liquidity depth',
        },
      ],
    },
  ];
}

test.describe('Phase 7 — Submit Alpha Workspace & My Submissions E2E', () => {
  test('desktop (1440x900): PRO contributor form, validation, lookup fallback, idempotent retry, 6-status tracker & screenshot', async ({
    browser,
  }) => {
    const proKp = Keypair.generate();
    const proWallet = proKp.publicKey.toBase58();
    const store = makeFixtureSubmissions(proWallet);
    const seenIdemKeys: string[] = [];
    let failFirstPost = true;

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
            hasPublishedAlpha: false,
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

      await page.route('**/api/alpha-submissions/lookup*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, available: false, snapshot: null }),
        });
      });

      await page.route('**/api/alpha-submissions/*/respond', async (route) => {
        const body = JSON.parse(route.request().postData() || '{}');
        const idx = store.findIndex((s) => s.id === 'pw-sub-moreinfo');
        store[idx] = {
          ...store[idx],
          status: 'UNDER_REVIEW',
          note: body.note,
          events: [
            ...store[idx].events,
            {
              id: 'ev-m3',
              fromStatus: 'MORE_INFO_REQUIRED',
              toStatus: 'UNDER_REVIEW',
              actor: 'SUBMITTER',
              at: '2026-11-23T01:00:00.000Z',
              message: body.note,
            },
          ],
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, submission: store[idx] }),
        });
      });

      await page.route('**/api/alpha-submissions', async (route) => {
        if (route.request().method() === 'GET') {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, items: store }),
          });
          return;
        }
        const idemKey = route.request().headers()['idempotency-key'] || '';
        seenIdemKeys.push(idemKey);
        if (failFirstPost) {
          failFirstPost = false;
          await route.abort('failed');
          return;
        }
        const body = JSON.parse(route.request().postData() || '{}');
        const created = {
          id: 'pw-sub-new',
          submissionCode: 'TRN-NEW007',
          submitterWallet: proWallet,
          chain: body.chain,
          ca: body.ca,
          ticker: body.ticker,
          note: body.note,
          xUrl: body.xUrl,
          websiteUrl: body.websiteUrl || '',
          status: 'SUBMITTED',
          createdAt: '2026-11-23T01:05:00.000Z',
          updatedAt: '2026-11-23T01:05:00.000Z',
          events: [
            {
              id: 'ev-n1',
              fromStatus: null,
              toStatus: 'SUBMITTED',
              actor: 'SUBMITTER',
              at: '2026-11-23T01:05:00.000Z',
            },
          ],
        };
        store.unshift(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, replayed: false, submission: created }),
        });
      });

      await injectPhantomWallet(page, proKp);
      await page.goto(`${BASE_URL}/dashboard?tab=SUBMIT_ALPHA`, { waitUntil: 'domcontentloaded' });
      await connectInjectedPhantom(page);

      const workspace = page.getByTestId('submit-alpha-workspace');
      await expect(workspace).toBeVisible();

      // Verify all 4 chain buttons
      for (const label of ['Solana', 'Ethereum', 'Base', 'BSC']) {
        await expect(workspace.getByRole('radio', { name: label })).toBeVisible();
      }

      // Form validation checks: invalid CA, invalid ticker, invalid X URL, invalid website, >280 note
      await workspace.getByLabel(/Contract Address/i).fill('bad-ca');
      await workspace.getByLabel(/Token Ticker/i).fill('INVALID_TOO_LONG_TICKER_XYZ');
      await workspace.getByLabel(/X \/ Twitter URL/i).fill('https://evil.com/post');
      await workspace.getByLabel(/HTTPS Website/i).fill('http://insecure.xyz');
      await workspace.getByLabel(/Research Note/i).fill('x'.repeat(285));
      await workspace.getByRole('button', { name: /Submit Alpha/i }).click();

      await expect(workspace.getByText(/Invalid Solana Base58 contract address/i)).toBeVisible();
      await expect(workspace.getByText(/1–16 alphanumeric characters/i)).toBeVisible();
      await expect(workspace.getByText(/X URL host must be x\.com or twitter\.com/i)).toBeVisible();
      await expect(workspace.getByText(/Website URL must use HTTPS/i)).toBeVisible();
      await expect(workspace.getByText(/must not exceed 280 characters/i)).toBeVisible();

      // Fill valid Base submission omitting optional website; lookup unavailable does not block
      const validEvmCa = '0x5555555555555555555555555555555555555555';
      await workspace.getByRole('radio', { name: 'Base' }).click();
      await workspace.getByLabel(/Contract Address/i).fill(validEvmCa);
      await workspace.getByLabel(/Token Ticker/i).fill('$audit');
      await workspace.getByLabel(/X \/ Twitter URL/i).fill('https://x.com/audit/status/99');
      await workspace.getByLabel(/HTTPS Website/i).fill('');
      await workspace.getByLabel(/Research Note/i).fill('Clean Base thesis without website');

      await expect(workspace.getByTestId('contract-lookup-preview')).toBeVisible();

      // First submit aborts (network error) -> shows retry error; second submit reuses exact same Idempotency-Key
      const submitBtn = workspace.getByRole('button', { name: /Submit Alpha/i });
      await submitBtn.click();
      await expect(workspace.getByTestId('submission-error')).toBeVisible();

      await submitBtn.click();
      await expect(workspace.getByTestId('submission-confirmation')).toBeVisible();
      await expect(workspace.getByTestId('submission-confirmation')).toContainText('TRN-NEW007');
      expect(seenIdemKeys.length).toBe(2);
      expect(seenIdemKeys[0]).toBeTruthy();
      expect(seenIdemKeys[0]).toBe(seenIdemKeys[1]);

      // Verify all 6 statuses render + rejection reason + cooldown + publishedCallId
      await expect(workspace.getByTestId('submission-card-TRN-NEW007')).toBeVisible();
      await expect(workspace.getByTestId('submission-card-TRN-REV002')).toBeVisible();
      await expect(workspace.getByTestId('submission-card-TRN-INF003')).toBeVisible();
      await expect(workspace.getByTestId('submission-card-TRN-SHRT04')).toBeVisible();
      await expect(workspace.getByTestId('submission-card-TRN-PUB005')).toContainText('pubx-call-777');
      await expect(workspace.getByTestId('submission-card-TRN-REJ006')).toContainText(
        'Insufficient on-chain liquidity depth'
      );

      // Expand timeline on TRN-PUB005
      const pubCard = workspace.getByTestId('submission-card-TRN-PUB005');
      await pubCard.getByRole('button', { name: /Status Timeline/i }).click();
      await expect(pubCard.getByText('Published as Alpha call pubx-call-777')).toBeVisible();

      // Respond to MORE_INFO_REQUIRED
      const infoCard = workspace.getByTestId('submission-card-TRN-INF003');
      await infoCard.getByLabel(/Additional information response/i).fill('LP locked 12m');
      await infoCard.getByRole('button', { name: /Submit Response/i }).click();
      await expect(infoCard.getByText('UNDER REVIEW')).toBeVisible();

      // Zero horizontal overflow
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase7-submit-alpha-desktop.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });

  test('mobile (375x812): PRO Submit Alpha layout has zero horizontal overflow & screenshot', async ({
    browser,
  }) => {
    const proKp = Keypair.generate();
    const proWallet = proKp.publicKey.toBase58();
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
      await page.route('**/api/alpha-submissions', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, items: makeFixtureSubmissions(proWallet).slice(0, 2) }),
        });
      });

      await injectPhantomWallet(page, proKp);
      await page.goto(`${BASE_URL}/dashboard?tab=SUBMIT_ALPHA`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('submit-alpha-workspace')).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);

      await page.screenshot({
        path: path.join(SCREENSHOT_DIR, 'phase7-submit-alpha-mobile.png'),
        fullPage: false,
      });
    } finally {
      await ctx.close();
    }
  });

  test('Free, Member & Expired PRO users: PRO restriction for creation, retained My Submissions & MORE_INFO_REQUIRED response after PRO expiry', async ({
    browser,
  }) => {
    for (const tierCase of ['free', 'member', 'expired_pro'] as const) {
      const kp = Keypair.generate();
      const wallet = kp.publicKey.toBase58();
      const fixtures = tierCase === 'expired_pro' ? makeFixtureSubmissions(wallet).slice(2, 3) : [];
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();

      try {
        const tierValue = tierCase === 'member' ? 'member' : 'free';
        await page.route('**/api/auth/session*', async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              authenticated: true,
              cryptoVerified: true,
              wallet,
              isAdmin: false,
              tier: tierValue,
              membershipTier: tierValue,
              dashboardTier: tierValue,
              entitlement: {
                tier: tierValue,
                membershipTier: tierValue,
                isAdmin: false,
                dashboardTier: tierValue,
              },
            }),
          });
        });

        await page.route('**/api/alpha-submissions', async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, items: fixtures }),
          });
        });

        await page.route('**/api/alpha-submissions/*/respond', async (route) => {
          const body = JSON.parse(route.request().postData() || '{}');
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              submission: { ...fixtures[0], status: 'UNDER_REVIEW', note: body.note },
            }),
          });
        });

        await injectPhantomWallet(page, kp);
        await page.goto(`${BASE_URL}/dashboard?tab=SUBMIT_ALPHA`, { waitUntil: 'domcontentloaded' });
        await connectInjectedPhantom(page);

        await expect(page.getByText(/Submit Alpha is a PRO-exclusive workspace|PRO EXCLUSIVE/i).first()).toBeVisible();
        await expect(page.getByRole('button', { name: /Submit Alpha/i })).toHaveCount(0);

        if (tierCase === 'expired_pro') {
          const card = page.getByTestId('submission-card-TRN-INF003');
          await expect(card).toBeVisible();
          await card.getByLabel(/Additional information response/i).fill('Renewed proof');
          await card.getByRole('button', { name: /Submit Response/i }).click();
          await expect(card.getByText('UNDER REVIEW')).toBeVisible();
        }
      } finally {
        await ctx.close();
      }
    }
  });
});
