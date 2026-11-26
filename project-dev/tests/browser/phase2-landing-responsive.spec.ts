import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import fs from 'node:fs';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3019';
const SCREENSHOT_DIR =
  process.env.PHASE2_SCREENSHOT_DIR ||
  path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, saveScreenshots: true },
  { name: 'laptop-1024', width: 1024, height: 768, saveScreenshots: false },
  { name: 'tablet-768', width: 768, height: 1024, saveScreenshots: false },
  { name: 'mobile-375', width: 375, height: 812, saveScreenshots: true },
  { name: 'mobile-320', width: 320, height: 700, saveScreenshots: false },
] as const;

async function auditViewport(page: Page, label: string) {
  const metrics = await page.evaluate(() => {
    const primaryCtas = Array.from(document.querySelectorAll('a, button')).filter((el) => {
      const cls = el.className?.toString() || '';
      if (!cls.split(/\s+/).includes('bg-mint-400')) return false;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== 'none' &&
        style.visibility !== 'hidden' &&
        rect.width > 0 &&
        rect.height > 0
      );
    }).length;

    const disabledWalletBtns = Array.from(document.querySelectorAll('button[disabled]')).filter(
      (b) => /connect wallet|live soon|stakepoint/i.test(b.textContent || '')
    ).length;

    const sectionIds = Array.from(document.querySelectorAll('main section[id]')).map((s) => s.id);
    const mascot = document.querySelector('img[alt="TrenchLabs Mascot"]') as HTMLImageElement | null;
    const mascotRect = mascot ? mascot.getBoundingClientRect() : null;

    return {
      overflow: document.documentElement.scrollWidth > window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      primaryCtas,
      disabledWalletBtns,
      sectionIds,
      mascotHeight: mascotRect ? mascotRect.height : 0,
      mascotComplete: mascot ? mascot.complete && mascot.naturalWidth > 0 : false,
    };
  });

  expect(
    metrics.overflow,
    `${label}: horizontal overflow (${metrics.scrollWidth} > ${metrics.innerWidth})`
  ).toBe(false);
  expect(metrics.primaryCtas, `${label}: strictly 1 primary bg-mint-400 CTA`).toBe(1);
  expect(metrics.disabledWalletBtns, `${label}: zero disabled wallet/buy CTA buttons`).toBe(0);
  expect(metrics.mascotComplete, `${label}: restored bold hero mascot loaded`).toBe(true);
  expect(metrics.mascotHeight, `${label}: prominent hero mascot height >= 200px`).toBeGreaterThanOrEqual(200);
  expect(metrics.sectionIds, `${label}: canonical Phase 2 10-section order`).toEqual([
    'hero-section',
    'unified-intro-card',
    'curated-incubator',
    'how-it-works',
    'pipeline-section',
    'ledger-section',
    'product-preview',
    'choose-your-access',
    'methodology-and-risk',
    'community-section',
  ]);

  const axeResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const severe = axeResults.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  expect(severe, `${label}: zero critical/serious axe-core violations`).toEqual([]);
}

test.describe('Phase 2 — Restored Bold Hero, Unified Card, Curated Incubator & 5-Viewport Audit', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.name} (${vp.width}x${vp.height}): 10-section hierarchy, restored hero image, unified card & a11y`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      try {
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

        await expect(
          page.getByRole('heading', { level: 1, name: /ON-CHAIN RESEARCH\. BUILT IN THE TRENCHES\./i })
        ).toBeVisible({ timeout: 15000 });
        await expect(page.getByTestId('unified-intro-card')).toBeVisible();
        await expect(page.getByTestId('unified-intro-card')).toContainText('TRENCHLABS HQ');
        await expect(page.getByTestId('unified-intro-card')).toContainText('CURATED INCUBATOR');
        await expect(page.getByTestId('unified-intro-card')).toContainText(
          'PRODUCT PREVIEW · RESEARCH FORMAT'
        );
        await expect(page.getByTestId('unified-intro-card')).toContainText('JOIN THE COMMUNITY');
        await expect(page.getByTestId('value-proposition-section')).toContainText(
          'CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES'
        );
        await expect(page.getByTestId('pipeline-section')).toContainText('$LITY');
        await expect(page.getByTestId('pipeline-section')).toContainText('$BC400');
        await expect(page.getByTestId('pipeline-section')).toContainText('$WATER');
        await expect(page.getByTestId('pipeline-section')).toContainText('$AZUKI');
        await expect(page.locator('#choose-your-access')).toContainText(
          'GENESIS ($H42) IS YOUR ACCESS KEY.'
        );

        await auditViewport(page, vp.name);

        if (vp.saveScreenshots) {
          const tag = vp.width >= 1024 ? 'desktop' : 'mobile';
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `phase2-hero-${tag}.png`),
            fullPage: false,
          });
          await page.screenshot({
            path: path.join(SCREENSHOT_DIR, `phase2-landing-full-${tag}.png`),
            fullPage: true,
          });
        }
      } finally {
        await ctx.close();
      }
    });
  }
});
