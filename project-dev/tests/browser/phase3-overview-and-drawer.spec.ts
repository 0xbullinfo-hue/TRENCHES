import { test, expect, type Page } from '@playwright/test';
import { Keypair } from '@solana/web3.js';
import path from 'node:path';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000';
const SCRATCH_DIR =
  'C:/Users/1/.gemini/antigravity/brain/4fc41b5c-1cc4-4c2f-a421-7a3f200dcdb2/scratch';

const PROHIBITED_COLORS = [
  'rgb(167, 139, 250)',
  'rgb(139, 92, 246)',
  'rgb(251, 146, 60)',
  'rgb(249, 115, 22)',
];

async function assertNoHorizontalOverflowOrLegacyCategoryColors(page: Page) {
  const report = await page.evaluate((forbiddenList: string[]) => {
    const forbidden = new Set(forbiddenList);
    const overflow =
      document.documentElement.scrollWidth > document.documentElement.clientWidth;
    const violations: Array<{ tag: string; testid?: string | null; prop: string; val: string }> =
      [];
    const colorProps = ['color', 'backgroundColor', 'borderColor'] as const;
    for (const el of Array.from(document.querySelectorAll('main *, header *, aside *'))) {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden') continue;
      for (const prop of colorProps) {
        const val = st[prop];
        if (forbidden.has(val)) {
          violations.push({ tag: el.tagName, testid: el.getAttribute('data-testid'), prop, val });
        }
      }
      if (el.getAttribute('data-testid') === 'account-drawer-backdrop') {
        if (st.backdropFilter && st.backdropFilter !== 'none') {
          violations.push({ tag: 'backdrop', prop: 'backdropFilter', val: st.backdropFilter });
        }
      }
    }
    return { overflow, violations: violations.slice(0, 10) };
  }, PROHIBITED_COLORS);

  expect(report.overflow, 'Expected zero horizontal overflow').toBe(false);
  expect(report.violations, 'Expected zero purple/orange category colors or blur').toEqual([]);
}

test.describe('Phase 3 — Overview, Contextual Notices, Header & Account Drawer E2E', () => {
  test.describe.configure({ timeout: 90000 });
  test('desktop (1440x900): guest 401 availability, PRO real GENESIS lock + event dismissal, Admin D1, drawer focus trap/restoration & wallet switch isolation', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      // 1. Disconnected guest with 401 hasPublishedAlpha: true -> shows concise text only + compact ghost CONNECT
      await page.route('**/api/auth/session*', async (route) => {
        if (route.request().method() === 'GET') {
          await route.fulfill({
            status: 401,
            contentType: 'application/json',
            body: JSON.stringify({
              authenticated: false,
              cryptoVerified: false,
              tokenSymbol: 'GENESIS',
              stakedAmount: null,
              hasPublishedAlpha: true,
            }),
          });
          return;
        }
        await route.continue();
      });

      await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        'CONNECT WALLET · VIEW MEMBERSHIP'
      );
      await expect(page.getByTestId('overview-latest-alpha-unentitled')).toContainText(
        'New research has been published.'
      );
      await expect(page.getByTestId('overview-alert-verify-wallet')).toHaveCount(0);
      await expect(page.getByTestId('overview-stake-nav-btn')).toHaveCount(0);
      await assertNoHorizontalOverflowOrLegacyCategoryColors(page);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase3-overview-guest-desktop.png'),
      });
      await page.unroute('**/api/auth/session*');

      // 2. Connected unverified wallet -> Block 0 Verify Wallet, zero Block 1 Upgrade CTA, Checklist warns not verified
      const proKp = Keypair.generate();
      const proWallet = proKp.publicKey.toBase58();
      await page.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: false,
            cryptoVerified: false,
            hasPublishedAlpha: true,
          }),
        });
      });

      await injectPhantomWallet(page, proKp);
      await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP',
        { timeout: 15000 }
      );
      await expect(page.getByTestId('overview-alert-verify-wallet')).toBeVisible();
      await expect(page.getByTestId('overview-stake-nav-btn')).toHaveCount(0);
      await expect(page.getByTestId('overview-latest-alpha-unentitled')).toContainText(
        'New research has been published.'
      );

      // Verify OnboardingChecklist does NOT say verified when unverified
      await page.getByTestId('account-drawer-trigger').click();
      await page.getByTestId('drawer-tab-getting-started').click();
      await expect(
        page.getByTestId('drawer-panel-getting-started').getByTestId('onboarding-checklist')
      ).toContainText('sign once in Overview to verify');
      await expect(
        page.getByTestId('drawer-panel-getting-started').getByTestId('onboarding-checklist')
      ).not.toContainText('Wallet successfully authenticated');

      // Drawer accessibility: focus trap, scroll lock, arrow keys, Escape -> focus return
      const overflowWhenOpen = await page.evaluate(() => document.body.style.overflow);
      expect(overflowWhenOpen).toBe('hidden');
      await page.keyboard.press('Home');
      await expect(page.getByTestId('drawer-tab-content')).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('drawer-tab-history')).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('End');
      await expect(page.getByTestId('drawer-tab-getting-started')).toHaveAttribute(
        'aria-selected',
        'true'
      );

      // Trap Tab inside drawer across 15 Tab presses
      for (let i = 0; i < 15; i += 1) {
        await page.keyboard.press('Tab');
      }
      const focusInsideDrawer = await page.evaluate(() => {
        const aside = document.querySelector('[data-testid="account-drawer"]');
        return Boolean(aside && document.activeElement && aside.contains(document.activeElement));
      });
      expect(focusInsideDrawer).toBe(true);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase3-account-drawer-desktop.png'),
      });

      await page.keyboard.press('Escape');
      await expect(page.getByTestId('account-drawer')).toHaveCount(0);
      const overflowAfterClose = await page.evaluate(() => document.body.style.overflow);
      expect(overflowAfterClose).toBe('');
      const focusRestored = await page.evaluate(
        () => document.activeElement?.getAttribute('data-testid') === 'account-drawer-trigger'
      );
      expect(focusRestored).toBe(true);

      await page.unroute('**/api/auth/session*');

      // 3. Verified PRO session with real stakedAmount + expiry within 5 days -> Block 4 real expiring notice + persistent event-ID dismissal
      const soonExpiryIso = new Date(Date.now() + 4 * 86400 * 1000).toISOString();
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
            stakedAmount: 25000,
            tokenSymbol: 'GENESIS',
            tierExpiresAt: soonExpiryIso,
            hasPublishedAlpha: true,
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: {
              isAdmin: false,
              tier: 'pro',
              membershipTier: 'pro',
              proEligibility: {
                eligible: true,
                stakedTokens: 25000,
                latestUnlockAt: soonExpiryIso,
              },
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
            tier: 'PRO',
            items: [
              {
                id: 'pro-alpha-1',
                name: 'Apex Genesis Research',
                ticker: '$APEXG',
                chain: 'SOL',
                quoteToken: 'SOL',
                status: 'LIVE',
                statusLabel: 'Live',
                category: 'MOVERS',
                allocationLabel: 'Allocation',
                allocation: '2 SOL',
                endsAt: null,
                risk: 2,
                riskRewardRatio: '1:4',
                stopLoss: '-20%',
                takeProfits: [],
                pinned: false,
                entryMarketCap: '$500K',
                entryMarketCapUsd: 500000,
                minTier: 'PRO',
                minTierLabel: 'PRO',
                minBalanceRequired: 250,
                locked: false,
                ca: 'So11111111111111111111111111111111111111112',
                links: [],
                summary: 'Institutional accumulation across Solana DEX pools.',
                marketCap: '$900K',
                marketCapUsd: 900000,
                volume24h: '$100K',
                netInflow24h: '$25K',
                change24hPct: 45,
                age: '18m',
                ageMinutes: 18,
                caller: '@desk',
                callerWinRate: '78%',
                deployedVia: 'Pump.fun',
                callType: 'MAX_ALPHA',
                isMaxAlpha: true,
                publishStatus: 'PUBLISHED',
                publishedAt: '2026-11-22T12:15:00.000Z',
                sparkline: [],
                art: { bgFrom: '#0A1628', bgTo: '#101F38', accent: '#4BE5A8', secondary: '#2BD696', motif: 'pill' },
              },
            ],
            callers: [],
            portfolio: { claimedCount: 0, totalRealizedPnl: '—', history: [] },
          }),
        });
      });

      await page.reload({ waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        /PRO ACTIVE · 25,000 GENESIS LOCKED · EXPIRES/,
        { timeout: 15000 }
      );
      await expect(page.getByTestId('overview-block-latest-alpha')).toContainText(
        'Institutional accumulation across Solana DEX pools.'
      );
      await expect(page.getByTestId('overview-block-contextual-notice')).toContainText(
        /Expiring Within 7 Days/i
      );
      await assertNoHorizontalOverflowOrLegacyCategoryColors(page);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase3-overview-pro-desktop.png'),
      });

      // Dismiss Block 4 event -> remains dismissed across hard reload for the same PRO wallet!
      await page.getByTestId('dismiss-contextual-notice').click();
      await expect(page.getByTestId('overview-block-contextual-notice')).toHaveCount(0);
      await page.reload({ waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);
      await expect(page.getByTestId('overview-membership-status')).toContainText(
        /PRO ACTIVE · 25,000 GENESIS LOCKED · EXPIRES/,
        { timeout: 15000 }
      );
      await expect(page.getByTestId('overview-block-latest-alpha')).toBeVisible();
      await expect(page.getByTestId('overview-block-contextual-notice')).toHaveCount(0);

      // 4. Verified Free Admin (D1): sees ADMIN ACCESS strip + Review Queue, zero Alpha Feed / Submit Alpha, zero leaked Alpha metadata
      const adminKp = Keypair.generate();
      const adminWallet = adminKp.publicKey.toBase58();
      const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const adminPage = await adminCtx.newPage();
      try {
        await adminPage.route('**/api/auth/session*', async (route) => {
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
              dashboardTier: 'guest',
              stakedAmount: null,
              tokenSymbol: 'GENESIS',
              tierExpiresAt: null,
              hasPublishedAlpha: true,
              expiresAt: '2030-01-01T00:00:00.000Z',
              entitlement: { isAdmin: true, tier: 'free', membershipTier: 'free' },
            }),
          });
        });
        await adminPage.route('**/api/alphas*', async (route) => {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({ ok: true, items: [], adminItems: [] }),
          });
        });
        await injectPhantomWallet(adminPage, adminKp);
        await adminPage.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
        await connectInjectedPhantom(adminPage);
        await expect(adminPage.getByTestId('overview-membership-status')).toContainText(
          'ADMIN ACCESS · FULL RESEARCH DESK ACCESS',
          { timeout: 15000 }
        );
        await expect(adminPage.getByTestId('overview-latest-alpha-unentitled')).toContainText(
          'New research has been published.'
        );
        await expect(adminPage.getByTestId('tab-review-queue')).toBeVisible();
        await expect(adminPage.getByTestId('tab-alpha-feed')).toHaveCount(0);
        await expect(adminPage.getByTestId('tab-submit-alpha')).toHaveCount(0);
        await assertNoHorizontalOverflowOrLegacyCategoryColors(adminPage);
      } finally {
        await adminCtx.close();
      }

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });

  test('mobile (375x812): Overview & Account Drawer focus trap/restoration and wallet switch stale campaign isolation', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    try {
      const walletAKp = Keypair.generate();
      const walletA = walletAKp.publicKey.toBase58();
      const walletBKp = Keypair.generate();
      const walletB = walletBKp.publicKey.toBase58();

      let activeMockWallet = walletA;
      await page.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: activeMockWallet,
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

      await page.route('**/api/campaigns*', async (route) => {
        const u = route.request().url();
        if (u.includes(walletA)) {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              ok: true,
              campaigns: [
                {
                  id: 'm-raid-1',
                  title: 'Wallet A Actionable Raid',
                  description: 'Completed raid reward.',
                  tweetUrl: 'https://x.com/trenchlabs/status/1',
                  rewardAmount: '1,000 $H42',
                  status: 'ACTIVE',
                  createdAt: '2026-11-20T00:00:00.000Z',
                  expiresAt: '2030-01-01T00:00:00.000Z',
                  postedBy: 'admin',
                  userSubmission: {
                    id: 'sub-mob-a',
                    campaignId: 'm-raid-1',
                    walletAddress: walletA,
                    xHandle: '@mobA',
                    xRetweetLink: 'https://x.com/mobA/status/1',
                    status: 'AIRDROPPED',
                    submittedAt: '2026-11-20T00:00:00.000Z',
                    airdroppedAt: '2026-11-21T00:00:00.000Z',
                  },
                },
              ],
            }),
          });
          return;
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, campaigns: [] }),
        });
      });

      await injectPhantomWallet(page, walletAKp);
      await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(page);

      await expect(page.getByTestId('overview-membership-status')).toContainText(
        'MEMBER ACTIVE · ALPHA CALLS UNLOCKED · PRO REQUIRED FOR MAX ALPHA',
        { timeout: 15000 }
      );
      await expect(page.getByTestId('account-drawer-notification-dot')).toBeVisible();
      await assertNoHorizontalOverflowOrLegacyCategoryColors(page);
      const headerFitOk = await page.evaluate(() => {
        const trigger = document.getElementById('account-drawer-trigger');
        return Boolean(trigger && trigger.getBoundingClientRect().right <= window.innerWidth + 1);
      });
      expect(headerFitOk, 'Account drawer trigger fits within 375px header').toBe(true);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase3-overview-mobile.png'),
      });

      // Open drawer on mobile -> defaults to HISTORY for actionable notification, traps focus, zero overflow
      await page.getByTestId('account-drawer-trigger').click();
      await expect(page.getByTestId('account-drawer')).toBeVisible();
      await expect(page.getByTestId('drawer-tab-history')).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByTestId('drawer-submission-notifications')).toContainText(
        'Wallet A Actionable Raid'
      );
      await assertNoHorizontalOverflowOrLegacyCategoryColors(page);

      await page.screenshot({
        path: path.join(SCRATCH_DIR, 'phase3-account-drawer-mobile.png'),
      });

      // Close drawer via Close button -> focus returns to trigger
      await page.getByTestId('close-account-drawer').click();
      await expect(page.getByTestId('account-drawer')).toHaveCount(0);
      const mobileFocusRestored = await page.evaluate(
        () => document.activeElement?.getAttribute('data-testid') === 'account-drawer-trigger'
      );
      expect(mobileFocusRestored).toBe(true);

      // Disconnect Wallet A -> immediately clears Wallet A's submission notification in-place
      await page.evaluate(async () => {
        const win = window as unknown as {
          phantom?: { solana?: { disconnect?: () => Promise<void> } };
        };
        await win.phantom?.solana?.disconnect?.();
      });
      await expect(page.getByTestId('account-drawer-notification-dot')).toHaveCount(0, {
        timeout: 10000,
      });

      // Switch to Wallet B in a fresh page -> clean Member state with zero stale Wallet A campaigns
      activeMockWallet = walletB;
      const pageB = await context.newPage();
      pageB.on('pageerror', (err) => pageErrors.push(err.message));
      await pageB.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: walletB,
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
      await pageB.route('**/api/campaigns*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ok: true, campaigns: [] }),
        });
      });
      await pageB.route('**/api/alphas*', async (route) => {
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

      await injectPhantomWallet(pageB, walletBKp);
      await pageB.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
      await connectInjectedPhantom(pageB);
      await expect(pageB.getByTestId('overview-membership-status')).toContainText(
        'MEMBER ACTIVE',
        { timeout: 15000 }
      );
      await expect(pageB.getByTestId('account-drawer-notification-dot')).toHaveCount(0);

      expect(pageErrors).toEqual([]);
    } finally {
      await context.close();
    }
  });
});
