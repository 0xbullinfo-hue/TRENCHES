import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '../../src/lib/ledger/illustrative-preview';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';

const ALL_VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, desktop: true },
  { name: 'laptop-1024', width: 1024, height: 768, desktop: true },
  { name: 'tablet-768', width: 768, height: 1024, desktop: true },
  { name: 'mobile-375', width: 375, height: 812, desktop: false },
  { name: 'mobile-320', width: 320, height: 700, desktop: false },
] as const;

async function installClsTracker(page: Page) {
  await page.addInitScript(() => {
    (window as unknown as { __p5Cls: number }).__p5Cls = 0;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const ls = entry as PerformanceEntry & { hadRecentInput?: boolean; value?: number };
        if (!ls.hadRecentInput && typeof ls.value === 'number') {
          (window as unknown as { __p5Cls: number }).__p5Cls += ls.value;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
}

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

test.describe('Phase 5 Stage 2A — Performance, CLS & Visual Polish', () => {
  test('CLS stability on / (320x700, 375x812, 1440x900) stays below 0.05', async ({ browser }) => {
    for (const vp of [
      { name: 'mobile-320', width: 320, height: 700 },
      { name: 'mobile-375', width: 375, height: 812 },
      { name: 'desktop-1440', width: 1440, height: 900 },
    ]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await installClsTracker(page);
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);

      const cls = await page.evaluate(
        () => Number(((window as unknown as { __p5Cls: number }).__p5Cls || 0).toFixed(4))
      );
      expect(cls, `${vp.name}: / CLS must stay below 0.05 (measured ${cls})`).toBeLessThan(0.05);
      await ctx.close();
    }
  });

  test('Hero WebP image and optimized favicons load cleanly under size budgets', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

    const heroState = await page.evaluate(() => {
      const imgs = Array.from(document.querySelectorAll('#hero-section img')) as HTMLImageElement[];
      const visible = imgs.find((i) => i.offsetParent !== null) || imgs[0] || null;
      return visible
        ? {
            src: visible.currentSrc || visible.src,
            complete: visible.complete,
            naturalWidth: visible.naturalWidth,
            naturalHeight: visible.naturalHeight,
          }
        : null;
    });

    expect(heroState).not.toBeNull();
    expect(heroState!.src).toContain('/images/brand/');
    expect(heroState!.complete).toBe(true);
    expect(heroState!.naturalWidth).toBeGreaterThan(0);

    const [heroRes, heroMobileRes, icoRes, pngRes, iconRes] = await Promise.all([
      page.request.get(`${BASE_URL}/images/brand/banners/hero-desktop.webp`),
      page.request.get(`${BASE_URL}/images/brand/mobile/hero-mobile.webp`),
      page.request.get(`${BASE_URL}/favicon.ico`),
      page.request.get(`${BASE_URL}/favicon.png`),
      page.request.get(`${BASE_URL}/icon.png`),
    ]);

    for (const [label, res, limit] of [
      ['hero-desktop.webp', heroRes, 200_000],
      ['hero-mobile.webp', heroMobileRes, 200_000],
      ['favicon.ico', icoRes, 30_000],
      ['favicon.png', pngRes, 30_000],
      ['icon.png', iconRes, 30_000],
    ] as const) {
      expect(res.status(), `${label} HTTP 200`).toBe(200);
      const body = await res.body();
      expect(body.length, `${label} under ${limit} bytes`).toBeLessThan(limit);
    }
  });

  for (const vp of ALL_VIEWPORTS) {
    test(`${vp.name} (${vp.width}x${vp.height}): / & /ledger polish, 4 illustrative icons, >=24px desktop COPY, no dashboard prefetch, axe clean`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await installClsTracker(page);

      const requestedUrls: string[] = [];
      page.on('request', (req) => {
        requestedUrls.push(req.url());
      });

      // 1. Check / without dashboard prefetch
      await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
      await page.locator('footer').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);

      expect(
        requestedUrls.some((u) => u.includes('/dashboard') && !u.includes('/api/')),
        `${vp.name}: / idle load + footer scroll must not prefetch /dashboard`
      ).toBe(false);

      const homeOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      );
      expect(homeOverflow, `${vp.name}: / zero horizontal overflow`).toBe(true);
      await assertAxeClean(page, `${vp.name} /`);

      // 2. Check /ledger without scrolling first: all 4 illustrative thumbnails must load on initial render
      requestedUrls.length = 0;
      await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);

      const ledgerLogos = await page.evaluate((ids) => {
        return ids.map((id) => {
          const row = document.querySelector(`[data-testid="ledger-pipeline-row-${id}"]`);
          const img = row?.querySelector('img') as HTMLImageElement | null;
          return {
            id,
            src: img?.src || null,
            complete: Boolean(img?.complete),
            naturalWidth: img?.naturalWidth || 0,
          };
        });
      }, ILLUSTRATIVE_PIPELINE_EXAMPLES.map((x) => x.id));

      for (const logo of ledgerLogos) {
        expect(logo.src, `${vp.name}: ${logo.id} logo src uses 128px`).toContain('width=128');
        expect(logo.complete, `${vp.name}: ${logo.id} logo complete on initial render`).toBe(true);
        expect(logo.naturalWidth, `${vp.name}: ${logo.id} logo naturalWidth > 0`).toBeGreaterThan(0);
        expect(logo.naturalWidth, `${vp.name}: ${logo.id} logo not oversized`).toBeLessThanOrEqual(160);
      }

      // Check COPY button bounding box height (>=24px desktop, >=32px mobile)
      const copyHeights = await page.evaluate(() =>
        Array.from(document.querySelectorAll('[data-testid="ledger-copy-ca"]')).map((el) =>
          Math.round(el.getBoundingClientRect().height)
        )
      );
      expect(copyHeights.length).toBeGreaterThanOrEqual(4);
      for (const h of copyHeights) {
        expect(h, `${vp.name}: COPY button height`).toBeGreaterThanOrEqual(vp.desktop ? 24 : 32);
      }

      // Scroll footer into view and ensure still no dashboard prefetch on /ledger
      await page.locator('footer').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      expect(
        requestedUrls.some((u) => u.includes('/dashboard') && !u.includes('/api/')),
        `${vp.name}: /ledger must not prefetch /dashboard on footer scroll`
      ).toBe(false);

      const ledgerOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      );
      expect(ledgerOverflow, `${vp.name}: /ledger zero horizontal overflow`).toBe(true);

      const ledgerCls = await page.evaluate(
        () => Number(((window as unknown as { __p5Cls: number }).__p5Cls || 0).toFixed(4))
      );
      expect(ledgerCls, `${vp.name}: /ledger CLS < 0.10`).toBeLessThan(0.1);

      await assertAxeClean(page, `${vp.name} /ledger`);
      await ctx.close();
    });
  }

  test('Clicking Terminal Login with prefetch={false} navigates to /dashboard', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
    const terminalLink = page.locator('footer a[href="/dashboard"]');
    await expect(terminalLink).toBeVisible();
    await terminalLink.click();
    await page.waitForURL(/\/dashboard/);
    expect(page.url()).toContain('/dashboard');
  });
});
