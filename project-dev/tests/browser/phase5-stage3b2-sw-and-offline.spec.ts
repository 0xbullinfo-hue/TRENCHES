import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3021';

async function assertAxeClean(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const formatted = results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    nodes: v.nodes.slice(0, 3).map((n) => n.target),
  }));
  expect(formatted, `${label}: zero axe WCAG 2.2 AA violations`).toEqual([]);
}

async function waitForControllingSw(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // Ensure the active SW controls this client before offline / cache assertions
  const hasController = await page.evaluate(() => Boolean(navigator.serviceWorker.controller));
  if (!hasController) {
    await page.reload({ waitUntil: 'networkidle' });
  }
  await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
}

test.describe('Phase 5 Stage 3B-2 — Custom Service Worker, Offline Fallback & Controlled Updates', () => {
  test('Registers /sw.js once at root scope with updateViaCache: none and isolates Cache Storage strictly to static + offline caches', async ({
    page,
  }) => {
    const googleFontReqs: string[] = [];
    const sessionProbes: string[] = [];

    page.on('request', (req) => {
      if (req.url().includes('fonts.googleapis.com')) googleFontReqs.push(req.url());
      if (req.url().includes('/api/auth/session')) sessionProbes.push(req.url());
    });

    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
    await waitForControllingSw(page);

    // Zero Google Fonts & zero anonymous session probes on public routes preserved
    expect(googleFontReqs).toEqual([]);
    expect(sessionProbes).toEqual([]);

    // No update popup on initial install
    await expect(page.getByTestId('pwa-apply-update')).toHaveCount(0);

    // Visit /ledger and /dashboard online so SW sees static assets + private routes
    await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });

    const swState = await page.evaluate(async () => {
      const regs = await navigator.serviceWorker.getRegistrations();
      const cacheNames = await caches.keys();
      const cachedUrlsByStore: Record<string, string[]> = {};
      for (const name of cacheNames) {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        cachedUrlsByStore[name] = keys.map((k) => k.url);
      }
      return {
        regCount: regs.length,
        scope: regs[0]?.scope ?? null,
        scriptURL: regs[0]?.active?.scriptURL ?? null,
        updateViaCache: regs[0]?.updateViaCache ?? null,
        cacheNames,
        cachedUrlsByStore,
      };
    });

    expect(swState.regCount).toBe(1);
    expect(swState.scope).toBe(`${BASE_URL}/`);
    expect(swState.scriptURL).toBe(`${BASE_URL}/sw.js`);
    expect(swState.updateViaCache).toBe('none');

    expect(swState.cacheNames.sort()).toEqual(['trenchlabs-offline-v1', 'trenchlabs-static-v1']);
    expect(swState.cachedUrlsByStore['trenchlabs-offline-v1']).toContain(`${BASE_URL}/offline.html`);

    const allCached = [
      ...(swState.cachedUrlsByStore['trenchlabs-offline-v1'] || []),
      ...(swState.cachedUrlsByStore['trenchlabs-static-v1'] || []),
    ];

    const approvedExactPaths = new Set([
      '/offline.html',
      '/favicon.ico',
      '/favicon.png',
      '/icon.png',
      '/apple-icon.png',
      '/icons/icon-192.png',
      '/icons/icon-512.png',
      '/icons/icon-192-maskable.png',
      '/icons/icon-512-maskable.png',
      '/images/brand/banners/hero-desktop.webp',
      '/images/brand/mobile/hero-mobile.webp',
      '/images/brand/greg/greg-portrait.webp',
      '/images/brand/experiments/exp01-sealed.webp',
      '/images/brand/expedition/expedition-summit.webp',
    ]);

    for (const url of allCached) {
      const parsed = new URL(url);
      expect(parsed.origin).toBe(BASE_URL);
      expect(parsed.searchParams.has('_rsc')).toBe(false);
      expect(parsed.pathname.startsWith('/api')).toBe(false);
      expect(parsed.pathname.startsWith('/_vercel')).toBe(false);
      expect(parsed.pathname.startsWith('/_next/image')).toBe(false);
      expect(parsed.pathname.startsWith('/dashboard')).toBe(false);
      expect(parsed.pathname.startsWith('/admin')).toBe(false);
      expect(parsed.pathname).not.toBe('/');
      expect(parsed.pathname).not.toBe('/ledger');
      expect(
        approvedExactPaths.has(parsed.pathname) || parsed.pathname.startsWith('/_next/static/'),
        `Unexpected cached pathname ${parsed.pathname}`
      ).toBe(true);
    }
  });

  test('Offline navigation serves branded offline fallback across /, /ledger, /dashboard and /admin/* without private content, and Retry recovers online', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    const page = await context.newPage();

    try {
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await waitForControllingSw(page);
      await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });

      // Go offline
      await context.setOffline(true);

      for (const route of ['/', '/ledger', '/dashboard', '/admin/ledger']) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
        await expect(
          page.getByRole('heading', { name: 'OFFLINE // CONNECTION REQUIRED' }),
          `${route} offline heading`
        ).toBeVisible();
        await expect(page.getByText('TRENCHLABS needs an active connection')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Retry Connection' })).toBeVisible();

        const bodyText = await page.locator('body').innerText();
        expect(bodyText, `${route} offline must not leak homepage/dashboard/admin content`).not.toContain(
          'INCUBATOR PIPELINE'
        );
        expect(bodyText).not.toContain('MAX ALPHA');
        expect(bodyText).not.toContain('ADMIN');
      }

      // Restore connection on /ledger offline fallback and verify Retry Connection reloads live page
      await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { name: 'OFFLINE // CONNECTION REQUIRED' })).toBeVisible();

      await context.setOffline(false);
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle' }),
        page.getByRole('button', { name: 'Retry Connection' }).click(),
      ]);

      await expect(page.getByRole('heading', { name: /Official Performance Ledger/i })).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('Static /offline.html passes axe WCAG 2.2 AA and has zero horizontal overflow at desktop and 320px mobile', async ({
    page,
  }) => {
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 320, height: 700 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto(`${BASE_URL}/offline.html`, { waitUntil: 'networkidle' });
      await expect(page.getByRole('heading', { name: 'OFFLINE // CONNECTION REQUIRED' })).toBeVisible();

      const metrics = await page.evaluate(() => {
        const btn = document.getElementById('offline-retry-btn');
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          btnHeight: btn ? btn.getBoundingClientRect().height : 0,
        };
      });
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.btnHeight).toBeGreaterThanOrEqual(44);
      await assertAxeClean(page, `offline-${vp.width}`);
    }
  });

  test('Controlled SW update detects v2 waiting worker, defers on /dashboard, activates cleanly via UI without auto-reload, and cleans obsolete caches', async ({
    browser,
  }) => {
    const targetUrl = new URL(BASE_URL);
    const swV1Source = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');
    const swV2Source = swV1Source
      .replace("'trenchlabs-static-v1'", "'trenchlabs-static-v2'")
      .replace("'trenchlabs-offline-v1'", "'trenchlabs-offline-v2'");

    let serveV2 = false;
    const proxyServer = http.createServer((req, res) => {
      if (serveV2 && req.url && req.url.split('?')[0] === '/sw.js') {
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Service-Worker-Allowed': '/',
        });
        res.end(swV2Source);
        return;
      }

      const upstream = http.request(
        {
          hostname: targetUrl.hostname,
          port: Number(targetUrl.port || 80),
          path: req.url,
          method: req.method,
          headers: { ...req.headers, host: targetUrl.host },
        },
        (upRes) => {
          res.writeHead(upRes.statusCode || 502, upRes.headers);
          upRes.pipe(res);
        }
      );
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    });

    await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
    const addr = proxyServer.address();
    const proxyBaseUrl =
      typeof addr === 'object' && addr ? `http://127.0.0.1:${addr.port}` : BASE_URL;

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const publicPage = await context.newPage();
    const dashboardPage = await context.newPage();

    try {
      await publicPage.goto(`${proxyBaseUrl}/`, { waitUntil: 'networkidle' });
      await waitForControllingSw(publicPage);

      // Seed an unrelated browser cache + verify initial state on both tabs
      await publicPage.evaluate(async () => {
        (window as unknown as { __publicBeforeUpdate: boolean }).__publicBeforeUpdate = true;
        const c = await caches.open('unrelated-third-party-cache');
        await c.put('/keep.txt', new Response('ok'));
      });

      await dashboardPage.goto(`${proxyBaseUrl}/dashboard`, { waitUntil: 'networkidle' });
      await dashboardPage.evaluate(() => {
        (window as unknown as { __dashboardBeforeUpdate: boolean }).__dashboardBeforeUpdate = true;
      });

      // Switch server /sw.js response to v2 and trigger real Chromium registration update check
      serveV2 = true;
      await publicPage.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        await reg?.update();
      });

      // Public tab shows discreet controlled update action cleanly and passes axe
      const applyBtn = publicPage.getByTestId('pwa-apply-update');
      await expect(applyBtn).toBeVisible({ timeout: 10_000 });
      await assertAxeClean(publicPage, 'public-with-update-banner');

      // Waiting worker must NOT auto-activate and /dashboard must show zero update banner
      await expect(dashboardPage.getByTestId('pwa-apply-update')).toHaveCount(0);
      const waitingStillPresent = await publicPage.evaluate(async () => {
        const reg = await navigator.serviceWorker.getRegistration('/');
        return Boolean(reg?.waiting);
      });
      expect(waitingStillPresent).toBe(true);

      // Explicitly trigger update activation
      await applyBtn.click();

      // Wait until v2 activates cleanly
      await expect(publicPage.getByTestId('pwa-reload-after-update')).toBeVisible({ timeout: 10_000 });

      // Verify neither page automatically reloaded AND old app caches were deleted while unrelated cache stayed intact
      const postState = await publicPage.evaluate(async () => {
        const names = await caches.keys();
        return {
          publicMarkerIntact: Boolean(
            (window as unknown as { __publicBeforeUpdate?: boolean }).__publicBeforeUpdate
          ),
          caches: names,
        };
      });
      const dashboardIntact = await dashboardPage.evaluate(() =>
        Boolean((window as unknown as { __dashboardBeforeUpdate?: boolean }).__dashboardBeforeUpdate)
      );

      expect(postState.publicMarkerIntact, 'Public tab must not auto-reload after SW activation').toBe(true);
      expect(dashboardIntact, 'Active /dashboard tab must stay undisturbed after SW activation').toBe(
        true
      );
      expect(postState.caches).toContain('trenchlabs-static-v2');
      expect(postState.caches).toContain('trenchlabs-offline-v2');
      expect(postState.caches).toContain('unrelated-third-party-cache');
      expect(postState.caches).not.toContain('trenchlabs-static-v1');
      expect(postState.caches).not.toContain('trenchlabs-offline-v1');
    } finally {
      await context.close();
      await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
    }
  });
});
