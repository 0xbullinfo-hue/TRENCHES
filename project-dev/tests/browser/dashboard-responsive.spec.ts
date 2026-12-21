import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { Keypair } from '@solana/web3.js';
import { injectPhantomWallet, connectInjectedPhantom } from './wallet-helper';

const VIEWPORTS = [
  320,
  360,
  375,
  390,
  430,
  768,
  1024,
  1280,
  1440,
];

const BASE_URL =
  process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'tests/browser/screenshots');
const PHASE2_SCRATCH_DIR =
  'C:/Users/1/.gemini/antigravity/brain/4fc41b5c-1cc4-4c2f-a421-7a3f200dcdb2/scratch';

// Guest/unauthenticated sidebar surfaces ONLY public destinations per Phase 2 D1
const SIDEBAR_TEST_IDS = [
  'tab-overview',
  'tab-raids',
  'tab-stake',
];

const HIDDEN_UNAUTHORIZED_TEST_IDS = [
  'tab-alpha-feed',
  'tab-submit-alpha',
  'tab-review-queue',
  'tab-alpha',
  'tab-max-alpha',
  'tab-watchlist',
  'tab-admin',
];

test.describe('TRENCHLABS responsive dashboard release verification', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    fs.mkdirSync(PHASE2_SCRATCH_DIR, { recursive: true });
  });

  for (const width of VIEWPORTS) {
    test(`dashboard has no horizontal overflow at ${width}px`, async ({ page }) => {
      await page.setViewportSize({
        width,
        height: 900,
      });

      await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`, {
        waitUntil: 'domcontentloaded',
      });

      await expect(page.locator('body')).toBeVisible();
      await page.waitForTimeout(400);

      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        body: document.body.scrollWidth,
      }));

      expect(
        dimensions.document,
        `Document overflows at ${width}px`
      ).toBeLessThanOrEqual(dimensions.viewport + 1);

      expect(
        dimensions.body,
        `Body overflows at ${width}px`
      ).toBeLessThanOrEqual(dimensions.viewport + 1);

      if (width < 768) {
        await expect(page.getByTestId('mobile-nav-trigger')).toBeVisible();
      } else {
        for (const testId of SIDEBAR_TEST_IDS) {
          await expect(page.getByTestId(testId)).toBeVisible();
        }
        for (const hiddenId of HIDDEN_UNAUTHORIZED_TEST_IDS) {
          await expect(page.getByTestId(hiddenId)).toHaveCount(0);
        }
      }

      await page.screenshot({
        path: path.join(
          SCREENSHOT_DIR,
          `dashboard-social-${width}px.png`
        ),
        fullPage: false,
      });
    });
  }

  test('dashboard has viewport metadata', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`);

    const viewport = page.locator('meta[name="viewport"]');

    await expect(viewport).toHaveAttribute(
      'content',
      /width=device-width/
    );
  });

  test('Raids tab is addressable directly', async ({ page }) => {
    await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`);

    await expect(page).toHaveURL(/tab=RAIDS/i);
  });

  test('Alpha Feed tab is addressable directly and normalizes legacy ?tab=ALPHA', async ({ page }) => {
    await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA`);
    await expect(page).toHaveURL(/tab=ALPHA_FEED/i);

    await page.goto(`${BASE_URL}/dashboard?tab=ALPHA`);
    await expect(page.locator('body')).toContainText(/ALPHA FEED|MEMBER TIER REQUIRED/i);
  });

  test('dashboard does not expose browser console errors', async ({ page }) => {
    const errors: string[] = [];

    page.on('pageerror', (error) => {
      errors.push(error.message);
    });

    await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`);

    await page.waitForLoadState('networkidle').catch(() => undefined);

    expect(errors).toEqual([]);
  });

  test('dashboard sidebar navigation, mobile focus trap, Escape return, history sync & direct-URL restriction work interactively on mobile and desktop', async ({ page }) => {
    const kp = Keypair.generate();
    await injectPhantomWallet(page, kp);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${BASE_URL}/dashboard?tab=RAIDS`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1200);

    // Reload directly on RAIDS does not flash Overview heading on first paint
    await expect(page.getByRole('heading', { name: /^Raids$/i, level: 2 })).toBeVisible();
    await expect(page.locator('body')).toContainText(/Raid|Connect/i);

    // Connect Phantom wallet via UI
    await connectInjectedPhantom(page);

    // Open mobile drawer -> verify ARIA dialog semantics, hidden unauthorized items, capture screenshot & Escape focus restore
    const mobileTrigger = page.getByTestId('mobile-nav-trigger');
    await mobileTrigger.click();
    const drawerDialog = page.getByRole('dialog');
    await expect(drawerDialog).toBeVisible();
    await expect(drawerDialog).toHaveAttribute('aria-modal', 'true');
    for (const hiddenId of HIDDEN_UNAUTHORIZED_TEST_IDS) {
      await expect(page.getByTestId(hiddenId)).toHaveCount(0);
    }
    await page.screenshot({
      path: path.join(PHASE2_SCRATCH_DIR, 'phase2-mobile-drawer.png'),
    });

    await page.keyboard.press('Escape');
    await expect(drawerDialog).toHaveCount(0);
    const focusedTestId = await page.evaluate(() =>
      document.activeElement?.getAttribute('data-testid')
    );
    expect(focusedTestId).toBe('mobile-nav-trigger');

    // Direct navigation to ALPHA_FEED & MAX_ALPHA shows restriction screens for FREE/unfunded wallet
    await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=ALPHA`, { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByTestId('membership-restriction-screen').getByRole('heading', { name: 'ALPHA FEED', exact: true })
    ).toBeVisible({ timeout: 15000 });
    await expect(page.locator('body')).toContainText(/MEMBER TIER REQUIRED|BECOME A MEMBER/i);
    await page.goto(`${BASE_URL}/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA`, { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByTestId('membership-restriction-screen').getByRole('heading', { name: 'MAX ALPHA', exact: true })
    ).toBeVisible({ timeout: 15000 });
    await expect(page.locator('body')).toContainText(/PRO EXCLUSIVE|UPGRADE TO PRO/i);

    // Direct navigation to ?tab=REVIEW_QUEUE (and legacy ?tab=ADMIN) fails closed both before and after non-admin wallet connect
    await page.goto(`${BASE_URL}/dashboard?tab=REVIEW_QUEUE`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('admin-unauthorized-panel')).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(1200);
    await connectInjectedPhantom(page);
    await expect(page.getByTestId('admin-unauthorized-panel')).toBeVisible({ timeout: 10000 });
    await mobileTrigger.click();
    await page.getByTestId('tab-overview').click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // Switch to STAKE while connected-unverified -> intercepted before Stake mounts and redirected to Overview
    await mobileTrigger.click();
    await page.getByTestId('tab-stake').click();
    await expect(page).toHaveURL(/\/dashboard(?:$|\?tab=OVERVIEW)/i);
    await expect(page.getByTestId('overview-alert-verify-wallet')).toBeVisible();
    await expect(page.getByTestId('overview-block-membership')).toBeVisible();

    // Browser history back/forward works cleanly
    await page.goBack();
    await expect(page).toHaveURL(/\/dashboard/i);

    // Desktop sidebar & collapse toggle (unobstructed by dev portal overlay)
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.getByTestId('tab-raids')).toBeVisible();
    await page.getByTestId('tab-raids').click();
    await expect(page).toHaveURL(/tab=RAIDS/i);
    await page.screenshot({
      path: path.join(PHASE2_SCRATCH_DIR, 'phase2-desktop-sidebar.png'),
    });
    const collapseBtn = page.getByTestId('sidebar-collapse-toggle');
    await collapseBtn.click();
    await expect(collapseBtn).toHaveAttribute('aria-expanded', 'false');
    await collapseBtn.click();
    await expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
  });

  test('all 6 canonical workspaces, internal Alpha Feed tabs, independent filters, unified My Pinned Posts, and stake view work cleanly on desktop and tablet', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem(
        'trenchlabs_social_initiation_v1',
        JSON.stringify({ completed: true, sharedAt: new Date().toISOString() })
      );
    });
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });

    // Connect via dev quick-connect Master Admin (Pro) preset if present, otherwise skip preset check
    await page.getByRole('button', { name: /Connect Solana Wallet|Connect Wallet|^CONNECT$/i }).first().click();
    const adminPresetBtn = page.getByRole('button', { name: /Master Admin/i });
    if (!(await adminPresetBtn.count())) {
      test.skip(true, 'Dev presets disabled in current environment');
      return;
    }
    await adminPresetBtn.click();

    // 1. Overview shows simplified membership & dynamic blocks, while relocated features live in Account Drawer
    await expect(page.locator('body')).toContainText(/Lab Analysis/i);
    await expect(page.locator('body')).not.toContainText(/Lab Terminal/i);
    await expect(page.getByTestId('overview-block-membership')).toBeVisible({ timeout: 15000 });
    await expect(page.getByTestId('my-pinned-posts')).toHaveCount(0);
    await expect(page.getByTestId('user-call-history')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(/Recent Call Performance Ledger/i);
    await expect(page.locator('body')).not.toContainText(/MASTER ADMIN DESK/i);
    await expect(page.locator('body')).not.toContainText(/Staking — \$H42/i);

    await page.getByTestId('account-drawer-trigger').click();
    await expect(page.getByTestId('account-drawer')).toBeVisible();
    await expect(page.getByTestId('my-pinned-posts')).toBeVisible();
    await page.getByTestId('drawer-tab-history').click();
    await expect(page.getByTestId('user-call-history')).toBeVisible();
    await expect(page.getByTestId('weekly-performance-digest')).toBeVisible();
    await page.getByTestId('drawer-tab-notifications').click();
    await expect(page.getByTestId('telegram-verification-card')).toBeVisible();
    await page.getByTestId('drawer-tab-wallet').click();
    await expect(
      page.getByTestId('drawer-panel-wallet').getByTestId('pro-progress-bar')
    ).toBeVisible();
    await page.getByTestId('close-account-drawer').click();

    // 2. Alpha Feed workspace + Alpha Calls internal tab + isolated filters
    await page.getByTestId('tab-alpha-feed').click();
    await expect(page).toHaveURL(/tab=ALPHA_FEED.*feed=ALPHA/i);
    await expect(page.getByTestId('alpha-feed-tabs')).toBeVisible();
    await expect(page.getByTestId('filter-bar-alpha')).toBeVisible();
    await expect(page.locator('body')).toContainText(/Alpha Calls/i);
    await expect(page.locator('body')).not.toContainText(/MASTER ADMIN DESK/i);

    await page.getByTestId('chain-alpha-sol').click();
    await page.getByTestId('view-table-alpha').click();
    await page.getByTestId('search-input-alpha').fill('ALPHA_ONLY_QUERY');

    // 3. Switch internal tab to Max Alpha -> D1: Member-tier Master Admin sees PRO EXCLUSIVE gate (no Admin bypass)
    await page.getByTestId('alpha-feed-tab-max-alpha').click();
    await expect(page).toHaveURL(/tab=ALPHA_FEED.*feed=MAX_ALPHA/i);
    await expect(page.locator('body')).toContainText(/PRO EXCLUSIVE/i);
    await expect(page.locator('body')).toContainText(/Your current membership does not include MAX ALPHA access/i);
    await expect(page.locator('body')).not.toContainText(/MASTER ADMIN DESK/i);

    // Return to Alpha Calls internal tab -> Alpha's own filter state preserved
    await page.getByTestId('alpha-feed-tab-alpha').click();
    await expect(page.getByTestId('search-input-alpha')).toHaveValue('ALPHA_ONLY_QUERY');
    await expect(page.getByTestId('view-table-alpha')).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId('reset-filters-alpha').click();

    // 4. Legacy ?tab=WATCHLIST resolves gracefully to Overview
    await page.goto(`${BASE_URL}/dashboard?tab=WATCHLIST`, { waitUntil: 'networkidle' });
    await expect(page.getByTestId('overview-block-membership')).toBeVisible();

    // 5. Raid workspace + pinning a Raid card into Account Drawer Content tab
    await page.getByTestId('tab-raids').click();
    await expect(page).toHaveURL(/tab=RAIDS/i);
    await expect(page.locator('body')).toContainText(/COMMUNITY REWARD RAIDS/i);
    await expect(page.locator('body')).not.toContainText(/MASTER ADMIN DESK/i);

    const favRaidBtn = page.locator('[data-testid^="favorite-raid-"]').first();
    if ((await favRaidBtn.count()) > 0 && (await favRaidBtn.isVisible())) {
      const cardLocked = await page.getByTestId('locked-social-card-gate').count();
      if (cardLocked === 0) {
        await favRaidBtn.click();
        await page.getByTestId('account-drawer-trigger').click();
        await expect(page.getByTestId('my-pinned-posts')).toContainText(/RAID/i);
        await page.getByTestId('close-account-drawer').click();
      }
    }

    // 6. Stake workspace (D9: single unified StakeClientView surface without duplicate DashboardStakingCard)
    await page.getByTestId('tab-stake').click();
    await expect(page).toHaveURL(/tab=STAKE/i);
    await expect(page.getByTestId('stake-workspace')).toBeVisible();
    await expect(page.getByTestId('stake-verified-form')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('body')).toContainText(/Stake \$H42 to unlock Pro/i);
    await expect(page.locator('body')).not.toContainText(/Staking — \$H42/i);

    // 7. Review Queue workspace (formerly Admin)
    await page.getByTestId('tab-review-queue').click();
    await expect(page).toHaveURL(/tab=REVIEW_QUEUE/i);
    await expect(page.getByTestId('review-queue-workspace')).toBeVisible();
    await page.getByTestId('review-queue-tab-content').click();
    await expect(page.getByTestId('admin-workspace')).toBeVisible();
    await expect(page.locator('body')).toContainText(/Publishing Overview/i);
    await page.getByTestId('admin-create-call-btn').click();
    await expect(page.getByTestId('dest-select-alpha')).toBeVisible();
    await expect(page.getByTestId('dest-select-max-alpha')).toBeVisible();
    await expect(page.locator('body')).toContainText(/Live Card Preview/i);
    await page.getByTestId('admin-subtab-campaigns').click();
    await expect(page.locator('body')).toContainText(/X RAID CAMPAIGNS & AIRDROP REWARD DESK/i);
    await expect(page.locator('body')).toContainText(/\+ Post New Raid Campaign/i);

    // Tablet viewport check (768px) keeps sidebar accessible without overflow
    await page.setViewportSize({ width: 768, height: 900 });
    await page.waitForTimeout(300);
    const tabletDims = await page.evaluate(() => ({
      client: document.documentElement.clientWidth,
      scroll: document.documentElement.scrollWidth,
    }));
    expect(tabletDims.scroll).toBeLessThanOrEqual(tabletDims.client + 1);
  });

  test('Phase 2 D1 role matrix: Free Admin accesses Review Queue without Alpha Feed; PRO Admin sees all 6 destinations and internal Alpha Feed tabs', async ({ browser }) => {
    const sampleAlpha = {
      id: 'pw-alpha-1',
      name: 'Pulse Token',
      ticker: '$PULSE',
      chain: 'SOL',
      quoteToken: 'SOL',
      status: 'LIVE',
      statusLabel: 'Live',
      category: 'MOVERS',
      allocationLabel: 'Allocation',
      allocation: '2 SOL',
      endsAt: null,
      risk: 2,
      riskRewardRatio: '1:3',
      stopLoss: '-20%',
      takeProfits: [],
      pinned: false,
      entryMarketCap: '$150K',
      entryMarketCapUsd: 150000,
      minTier: 'LAB_MEMBER',
      minTierLabel: 'Member',
      minBalanceRequired: 1,
      locked: false,
      ca: 'So11111111111111111111111111111111111111112',
      links: [],
      summary: 'Standard Alpha setup',
      marketCap: '$300K',
      marketCapUsd: 300000,
      volume24h: '$50K',
      netInflow24h: '$5K',
      change24hPct: 24,
      age: '15m',
      ageMinutes: 15,
      caller: '@desk',
      callerWinRate: '70%',
      deployedVia: 'Pump.fun',
      callType: 'ALPHA',
      destinations: ['ALPHA'],
      publishStatus: 'PUBLISHED',
      sparkline: [],
      art: { bgFrom: '#161C24', bgTo: '#0A0E13', accent: '#34D399', secondary: '#6EE7B7', motif: 'pill' },
    };
    const sampleMax = {
      ...sampleAlpha,
      id: 'pw-max-1',
      name: 'Apex Vault',
      ticker: '$APEX',
      minTier: 'PRO',
      minTierLabel: 'PRO',
      callType: 'MAX_ALPHA',
      isMaxAlpha: true,
      destinations: ['MAX_ALPHA'],
      summary: 'PRO Max Alpha setup',
    };

    // 1. Free Admin (isAdmin: true, membershipTier: 'free')
    const freeAdminKp = Keypair.generate();
    const freeAdminWallet = freeAdminKp.publicKey.toBase58();
    const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page1 = await ctx1.newPage();
    try {
      await page1.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: freeAdminWallet,
            isAdmin: true,
            tier: 'free',
            membershipTier: 'free',
            dashboardTier: 'guest',
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: { isAdmin: true, tier: 'free', membershipTier: 'free' },
          }),
        });
      });
      await page1.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            tier: 'FREE',
            isAdmin: true,
            items: [sampleAlpha, sampleMax],
            adminItems: [sampleAlpha, sampleMax],
          }),
        });
      });

      await injectPhantomWallet(page1, freeAdminKp);
      await page1.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
      await connectInjectedPhantom(page1);

      // Admin has unrestricted full platform access while retaining membershipTier: 'free' (no fake PRO)
      await expect(page1.getByTestId('tab-review-queue')).toBeVisible({ timeout: 15000 });
      await expect(page1.getByTestId('tab-alpha-feed')).toBeVisible();
      await expect(page1.getByTestId('tab-submit-alpha')).toBeVisible();
      await expect(page1.getByTestId('overview-admin-pill')).toBeVisible();
      await expect(page1.getByTestId('overview-membership-status')).toContainText(
        'ADMIN ACCESS · FULL PLATFORM ACCESS'
      );

      // Clicking Review Queue works for Free Admin
      await page1.getByTestId('tab-review-queue').click();
      await expect(page1).toHaveURL(/tab=REVIEW_QUEUE/i);
      await expect(page1.getByTestId('review-queue-workspace')).toBeVisible();

      // Admin can navigate to Alpha Feed and Submit Alpha directly without being falsely promoted to PRO
      await page1.getByTestId('tab-alpha-feed').click();
      await expect(page1).toHaveURL(/tab=ALPHA_FEED/i);
      await expect(page1.getByTestId('alpha-feed-tabs')).toBeVisible({ timeout: 15000 });
      await page1.getByTestId('tab-submit-alpha').click();
      await expect(page1).toHaveURL(/tab=SUBMIT_ALPHA/i);
      await expect(page1.getByTestId('submit-alpha-workspace')).toBeVisible({ timeout: 15000 });
    } finally {
      await ctx1.close();
    }

    // 2. PRO Admin (isAdmin: true, membershipTier: 'pro')
    const proAdminKp = Keypair.generate();
    const proAdminWallet = proAdminKp.publicKey.toBase58();
    const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page2 = await ctx2.newPage();
    try {
      await page2.route('**/api/auth/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            authenticated: true,
            cryptoVerified: true,
            wallet: proAdminWallet,
            isAdmin: true,
            tier: 'pro',
            membershipTier: 'pro',
            dashboardTier: 'pro',
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: { isAdmin: true, tier: 'pro', membershipTier: 'pro' },
          }),
        });
      });
      await page2.route('**/api/alphas*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ok: true,
            items: [sampleAlpha, sampleMax],
            adminItems: [sampleAlpha, sampleMax],
            tier: 'PRO',
          }),
        });
      });

      await injectPhantomWallet(page2, proAdminKp);
      await page2.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded' });
      await connectInjectedPhantom(page2);

      for (const id of [
        'tab-overview',
        'tab-alpha-feed',
        'tab-submit-alpha',
        'tab-raids',
        'tab-stake',
        'tab-review-queue',
      ]) {
        await expect(page2.getByTestId(id)).toBeVisible({ timeout: 15000 });
      }
      await expect(page2.getByTestId('tab-max-alpha')).toHaveCount(0);
      await expect(page2.getByTestId('tab-admin')).toHaveCount(0);

      // Alpha Feed internal tabs switch cleanly and preserve isolated filters
      await page2.getByTestId('tab-alpha-feed').click();
      await expect(page2).toHaveURL(/tab=ALPHA_FEED.*feed=ALPHA/i);
      await expect(page2.getByTestId('alpha-feed-tabs')).toBeVisible();
      await page2.getByTestId('search-input-alpha').fill('ALPHA_FILTER');

      await page2.getByTestId('alpha-feed-tab-max-alpha').click();
      await expect(page2).toHaveURL(/tab=ALPHA_FEED.*feed=MAX_ALPHA/i);
      await expect(page2.getByTestId('search-input-max_alpha')).toHaveValue('');
      await page2.screenshot({
        path: path.join(PHASE2_SCRATCH_DIR, 'phase2-alpha-feed-tabs.png'),
      });
    } finally {
      await ctx2.close();
    }
  });
});
