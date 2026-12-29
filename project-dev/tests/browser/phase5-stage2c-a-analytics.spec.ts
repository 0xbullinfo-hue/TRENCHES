import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3021';

// Simulates Vercel Edge serving /_vercel/insights/script.js so Playwright can inspect
// filtered events after @vercel/analytics invokes the component's beforeSend callback.
const SIMULATED_VERCEL_INSIGHTS_SCRIPT = `
(function () {
  var queue = Array.isArray(window.vaq) ? window.vaq.slice() : [];
  var beforeSendFn = null;
  function emit(cmd, payload) {
    if (cmd === 'beforeSend' && typeof payload === 'function') {
      beforeSendFn = payload;
      return;
    }
    var evt = cmd === 'pageview'
      ? { type: 'pageview', url: (payload && payload.path ? (window.location.origin + payload.path) : window.location.href) }
      : { type: 'event', url: window.location.href, name: payload && payload.name };
    var filtered = beforeSendFn ? beforeSendFn(evt) : evt;
    if (!filtered) return;
    fetch('/_vercel/insights/view', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(filtered),
      keepalive: true,
    }).catch(function () {});
  }
  window.va = emit;
  for (var i = 0; i < queue.length; i++) {
    emit(queue[i][0], queue[i][1]);
  }
})();
`;

test.describe('Phase 5 Stage 2C-A — Vercel Web Analytics Route Isolation & Privacy', () => {
  test('Direct /dashboard and /dashboard/stake loads never mount Vercel Analytics script or queue', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    const analyticsReqs: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('/_vercel/insights')) analyticsReqs.push(req.url());
    });

    for (const privatePath of ['/dashboard', '/dashboard/stake']) {
      await page.goto(`${BASE_URL}${privatePath}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(300);

      const state = await page.evaluate(() => ({
        scriptTagCount: document.querySelectorAll('script[src*="/_vercel/insights"]').length,
        hasVa: typeof (window as unknown as { va?: unknown }).va !== 'undefined',
        hasVaq: typeof (window as unknown as { vaq?: unknown }).vaq !== 'undefined',
      }));

      expect(state.scriptTagCount, `${privatePath}: 0 analytics scripts`).toBe(0);
      expect(state.hasVa, `${privatePath}: window.va must not initialize`).toBe(false);
      expect(state.hasVaq, `${privatePath}: window.vaq must not initialize`).toBe(false);
    }

    expect(analyticsReqs).toEqual([]);
    await ctx.close();
  });

  test('Public / and /ledger emit single clean pageviews; query strings stripped; client nav to /dashboard sends zero views; zero cookies/custom events', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();

    const sentViews: Array<{ type: string; url: string; name?: string }> = [];
    await page.route('**/_vercel/insights/script.js*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: SIMULATED_VERCEL_INSIGHTS_SCRIPT,
      });
    });
    await page.route('**/_vercel/insights/view*', async (route) => {
      const body = route.request().postData() || '{}';
      sentViews.push(JSON.parse(body));
      await route.fulfill({ status: 204, body: '' });
    });

    // 1. Homepage /
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    expect(sentViews).toEqual([
      { type: 'pageview', url: `${BASE_URL}/` },
    ]);

    // 2. Client-side navigation / -> /ledger via PERFORMANCE nav link
    sentViews.length = 0;
    await page.getByRole('link', { name: /^PERFORMANCE$/i }).first().click();
    await page.waitForURL(/\/ledger/);
    await page.waitForTimeout(300);
    expect(sentViews).toEqual([
      { type: 'pageview', url: `${BASE_URL}/ledger` },
    ]);

    // 3. Ledger filter change adds ?chain=bsc without duplicate pageview
    sentViews.length = 0;
    await page.getByRole('button', { name: /^BSC$/i }).click();
    await page.waitForTimeout(300);
    expect(sentViews.filter((e) => e.type === 'pageview')).toEqual([]);
    sentViews.length = 0;

    // 4. Client-side navigation /ledger -> /dashboard sends zero views and invokes beforeSend drop cleanly
    await page.locator('footer a[href="/dashboard"]').click();
    await page.waitForURL(/\/dashboard/);
    await page.waitForTimeout(400);
    expect(sentViews, 'Navigating to /dashboard must transmit 0 pageviews').toEqual([]);

    // Verify beforeSend rejects any hypothetical /dashboard or custom event even when va is invoked
    const droppedChecks = await page.evaluate(() => {
      const win = window as unknown as {
        va?: (cmd: string, arg?: unknown) => void;
      };
      win.va?.('pageview', { route: '/dashboard', path: '/dashboard?wallet=Fake123' });
      win.va?.('event', { name: 'hero_cta_click' });
      return { cookies: document.cookie };
    });
    await page.waitForTimeout(200);
    expect(sentViews).toEqual([]);
    expect(droppedChecks.cookies, 'No tracking cookies set').toBe('');

    // 5. Direct /ledger?chain=bsc strips query parameter from reported URL
    await page.goto(`${BASE_URL}/ledger?chain=bsc&sort=multi`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    expect(sentViews).toEqual([
      { type: 'pageview', url: `${BASE_URL}/ledger` },
    ]);

    await ctx.close();
  });

  test('Analytics script failure (HTTP 500) never blocks rendering or navigation', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await ctx.newPage();

    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.route('**/_vercel/insights/script.js*', async (route) => {
      await route.fulfill({ status: 500, body: 'unavailable' });
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await expect(
      page.getByRole('heading', { name: /A research platform for/i })
    ).toBeVisible();

    await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
    await expect(
      page.getByRole('heading', { name: /OFFICIAL PERFORMANCE LEDGER/i })
    ).toBeVisible();
    expect(pageErrors).toEqual([]);

    await ctx.close();
  });
});
