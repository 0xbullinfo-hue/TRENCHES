import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3021';

// Simulates Vercel Edge insights script forwarding queued/live pageviews & custom events
// through @vercel/analytics's registered beforeSend middleware.
const SIMULATED_INSIGHTS_SCRIPT = `
(function () {
  var queue = Array.isArray(window.vaq) ? window.vaq.slice() : [];
  var beforeSendFn = null;
  function send(url, payload) {
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(function () {});
  }
  function emit(cmd, payload) {
    if (cmd === 'beforeSend' && typeof payload === 'function') {
      beforeSendFn = payload;
      return;
    }
    if (cmd === 'pageview') {
      var pv = {
        type: 'pageview',
        url: payload && payload.path ? (window.location.origin + payload.path) : window.location.href,
      };
      var filteredPv = beforeSendFn ? beforeSendFn(pv) : pv;
      if (filteredPv) send('/_vercel/insights/view', filteredPv);
      return;
    }
    if (cmd === 'event' && payload && payload.name) {
      var ev = { type: 'event', url: window.location.href, name: payload.name, data: payload.data };
      var filteredEv = beforeSendFn ? beforeSendFn(ev) : ev;
      if (filteredEv) {
        send('/_vercel/insights/event', {
          name: filteredEv.name,
          data: filteredEv.data,
          url: filteredEv.url,
        });
      }
    }
  }
  window.va = emit;
  for (var i = 0; i < queue.length; i++) {
    emit(queue[i][0], queue[i][1]);
  }
})();
`;

test.describe('Phase 5 Stage 2C-B — Public Custom Analytics Events', () => {
  test('Tracks approved homepage & Ledger interactions accurately without duplicates, private leaks, or failed-action noise', async ({
    browser,
  }) => {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    const page = await ctx.newPage();

    const views: Array<{ type: string; url: string }> = [];
    const customEvents: Array<{ name: string; data?: Record<string, unknown>; url: string }> = [];
    const externalPopups: string[] = [];

    page.on('popup', async (p) => {
      externalPopups.push(p.url());
      await p.close().catch(() => {});
    });

    await page.route('**/_vercel/insights/script.js*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/javascript',
        body: SIMULATED_INSIGHTS_SCRIPT,
      });
    });
    await page.route('**/_vercel/insights/view*', async (route) => {
      views.push(JSON.parse(route.request().postData() || '{}'));
      await route.fulfill({ status: 204, body: '' });
    });
    await page.route('**/_vercel/insights/event*', async (route) => {
      customEvents.push(JSON.parse(route.request().postData() || '{}'));
      await route.fulfill({ status: 204, body: '' });
    });

    // 1. Load / -> 1 pageview, 0 custom events on initial load
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(300);
    expect(views).toEqual([{ type: 'pageview', url: `${BASE_URL}/` }]);
    expect(customEvents).toEqual([]);

    // 2. Hero CTA click -> hero_cta_click { placement: 'hero' }
    await page.getByRole('link', { name: /JOIN THE SOFT LAUNCH/i }).click();
    await page.waitForTimeout(200);
    expect(customEvents).toEqual([
      { name: 'hero_cta_click', data: { placement: 'hero' }, url: `${BASE_URL}/` },
    ]);

    // 3. Community links -> header, community_section, footer
    customEvents.length = 0;
    await page.locator('header').getByRole('link', { name: /JOIN COMMUNITY/i }).click();
    await page.locator('#community-section').getByRole('link', { name: /JOIN TELEGRAM/i }).click();
    await page.locator('footer').getByRole('link', { name: /^Telegram$/i }).click();
    await page.waitForTimeout(250);
    expect(customEvents.map((e) => ({ name: e.name, data: e.data }))).toEqual([
      { name: 'community_click', data: { placement: 'header' } },
      { name: 'community_click', data: { placement: 'community_section' } },
      { name: 'community_click', data: { placement: 'footer' } },
    ]);

    // Disabled Member & PRO LIVE SOON buttons emit 0 events
    customEvents.length = 0;
    const disabledMember = page.getByRole('button', { name: /CONNECT WALLET · LIVE SOON/i }).first();
    const disabledPro = page.getByRole('button', { name: /EXPLORE STAKEPOINT · LIVE SOON/i }).first();
    await disabledMember.click({ force: true });
    await disabledPro.click({ force: true });
    await page.waitForTimeout(150);
    expect(customEvents).toEqual([]);

    // 4. Navigate to /ledger -> 1 pageview, 0 custom events on initial load
    views.length = 0;
    customEvents.length = 0;
    await page.getByRole('link', { name: /^PERFORMANCE$/i }).first().click();
    await page.waitForURL(/\/ledger/);
    await page.waitForTimeout(300);
    expect(views).toEqual([{ type: 'pageview', url: `${BASE_URL}/ledger` }]);
    expect(customEvents).toEqual([]);

    // 5. Chain filter change + clear filter (and repeated click on active All does not duplicate)
    await page.getByRole('button', { name: /^BSC$/i }).click();
    await page.waitForTimeout(200);
    await page.getByTestId('ledger-clear-chain-filter').click();
    await page.waitForTimeout(200);
    await page.getByRole('button', { name: /^All$/i }).click();
    await page.waitForTimeout(150);
    expect(customEvents.map((e) => ({ name: e.name, data: e.data }))).toEqual([
      { name: 'ledger_filter_change', data: { chain: 'bsc' } },
      { name: 'ledger_filter_change', data: { chain: 'all' } },
    ]);

    // 6. Sort selector change
    customEvents.length = 0;
    await page.locator('#ledger-sort-select').selectOption('multi');
    await page.waitForTimeout(200);
    expect(customEvents.map((e) => ({ name: e.name, data: e.data }))).toEqual([
      { name: 'ledger_sort_change', data: { sort_order: 'highest_multiple' } },
    ]);

    // 7. Methodology open -> ledger_methodology_open (0 custom properties); closing -> 0 extra events
    customEvents.length = 0;
    await page.getByTestId('ledger-methodology-toggle').click();
    await page.waitForTimeout(150);
    await page.getByTestId('ledger-methodology-toggle').click();
    await page.waitForTimeout(150);
    expect(customEvents).toEqual([
      { name: 'ledger_methodology_open', url: `${BASE_URL}/ledger` },
    ]);

    // 8. CA copy failure emits 0 events; CA copy success emits 1 event with chain only
    customEvents.length = 0;
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => { throw new Error('clipboard denied'); } },
      });
    });
    const firstCopy = page.getByTestId('ledger-copy-ca').first();
    await firstCopy.click();
    await page.waitForTimeout(150);
    expect(customEvents).toEqual([]);

    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async () => {} },
      });
    });
    await firstCopy.click();
    await page.waitForTimeout(200);
    expect(customEvents).toEqual([
      { name: 'ledger_ca_copy', data: { chain: 'bsc' }, url: `${BASE_URL}/ledger` },
    ]);

    // 9. External DexScreener link click -> ledger_external_click { chain: 'bsc' } without URL/CA
    customEvents.length = 0;
    await page.getByRole('link', { name: /View \$LITY on DexScreener/i }).click();
    await page.waitForTimeout(200);
    expect(customEvents).toEqual([
      { name: 'ledger_external_click', data: { chain: 'bsc' }, url: `${BASE_URL}/ledger` },
    ]);

    // Ensure no query string / contract address / wallet leaked in any serialized payload
    const serialized = JSON.stringify(customEvents);
    expect(serialized).not.toContain('0xD705');
    expect(serialized).not.toContain('dexscreener.com');
    expect(serialized).not.toContain('sort=multi');

    // 10. Navigate /ledger -> /dashboard -> shared Footer Telegram click emits 0 events on private workspace
    customEvents.length = 0;
    views.length = 0;
    await page.locator('footer a[href="/dashboard"]').click();
    await page.waitForURL(/\/dashboard/);
    await page.waitForTimeout(300);
    await page.locator('footer').getByRole('link', { name: /^Telegram$/i }).click();
    await page.waitForTimeout(200);
    expect(views).toEqual([]);
    expect(customEvents).toEqual([]);

    expect(await page.evaluate(() => document.cookie)).toBe('');
    await ctx.close();
  });
});
