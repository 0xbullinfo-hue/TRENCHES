import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { Keypair } from '@solana/web3.js';
import { injectPhantomWallet } from './wallet-helper';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';

test.describe('Phase 5 Stage 2B — Public Network, Wallet CSS & Session Isolation', () => {
  for (const vp of [
    { name: 'desktop-1440', width: 1440, height: 900 },
    { name: 'tablet-768', width: 768, height: 1024 },
    { name: 'mobile-320', width: 320, height: 700 },
  ]) {
    test(`${vp.name}: / & /ledger have 0 Google Fonts requests, 0 /api/auth/session probes, 0 console errors, 0 wallet-adapter CSS, and pass axe`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      // Vercel Edge serves /_vercel/insights/script.js in deployed environments; stub empty JS on local next start
      await page.route('**/_vercel/insights/script.js*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/javascript',
          body: '',
        });
      });

      const requests: string[] = [];
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      page.on('request', (req) => requests.push(req.url()));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      page.on('pageerror', (err) => pageErrors.push(err.message));

      for (const route of ['/', '/ledger']) {
        requests.length = 0;
        consoleErrors.length = 0;
        pageErrors.length = 0;

        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(300);

        expect(
          requests.filter((u) => u.includes('fonts.googleapis.com') || u.includes('fonts.gstatic.com')),
          `${vp.name} ${route}: zero external Google Fonts requests`
        ).toEqual([]);

        expect(
          requests.filter((u) => u.includes('/api/auth/session')),
          `${vp.name} ${route}: zero anonymous /api/auth/session probes`
        ).toEqual([]);

        expect(consoleErrors, `${vp.name} ${route}: zero console errors`).toEqual([]);
        expect(pageErrors, `${vp.name} ${route}: zero page errors`).toEqual([]);

        const cssAudit = await page.evaluate(async () => {
          const cssUrls = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map((l) =>
            (l as HTMLLinkElement).href
          );
          let hasDmSans = false;
          let hasWalletAdapter = false;
          for (const u of cssUrls) {
            try {
              const txt = await (await fetch(u)).text();
              if (txt.includes('DM Sans')) hasDmSans = true;
              if (
                txt.includes('wallet-adapter-button-trigger') ||
                txt.includes('512da8')
              ) {
                hasWalletAdapter = true;
              }
            } catch {
              // ignore non-same-origin if any
            }
          }
          return { cssUrls, hasDmSans, hasWalletAdapter };
        });

        expect(cssAudit.hasDmSans, `${vp.name} ${route}: CSS must not import DM Sans`).toBe(false);
        expect(
          cssAudit.hasWalletAdapter,
          `${vp.name} ${route}: CSS must not bundle wallet-adapter-react-ui`
        ).toBe(false);

        const axe = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(axe.violations, `${vp.name} ${route}: zero axe WCAG 2.2 AA violations`).toEqual([]);
      }

      await ctx.close();
    });
  }

  test('/dashboard retains guest /api/auth/session 401 probe & renders custom TrenchWalletModal without WalletModalProvider', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    const kp = Keypair.generate();
    await injectPhantomWallet(page, kp);

    const sessionStatuses: number[] = [];
    page.on('response', (res) => {
      if (res.url().includes('/api/auth/session') && res.request().method() === 'GET') {
        sessionStatuses.push(res.status());
      }
    });

    // Navigate from /ledger to /dashboard via Footer Terminal Login to verify client route transition triggers probe
    await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(200);
    expect(sessionStatuses, 'No session probe while anonymous on /ledger').toEqual([]);

    await page.locator('footer a[href="/dashboard"]').click();
    await page.waitForURL(/\/dashboard/);
    await page.waitForTimeout(600);
    expect(
      sessionStatuses,
      'Navigating to /dashboard must perform unauthenticated GET /api/auth/session probe (401)'
    ).toEqual([401]);

    // Open custom TrenchWalletModal on /dashboard
    const connectBtn = page
      .getByRole('button', { name: /CONNECT WALLET|CONNECT/i })
      .first();
    await expect(connectBtn).toBeVisible();
    await connectBtn.click();

    await expect(page.getByText(/Select Your Wallet|Connect Wallet/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Phantom/i }).first()).toBeVisible();

    await ctx.close();
  });
});
