import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import fs from 'node:fs';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SCREENSHOT_DIR =
  process.env.PHASE1_SCREENSHOT_DIR ||
  path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function checkAccessibilityAndOverflow(page: Page, label: string) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasOverflow, `${label}: zero horizontal overflow`).toBe(false);

  const axeResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const severe = axeResults.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  expect(severe, `${label}: zero severe axe violations`).toEqual([]);
}

test.describe('Phase 1 — Homepage Proof & Public Ledger Consistency', () => {
  for (const vp of [
    { name: 'desktop', width: 1440, height: 900 },
    { name: 'mobile', width: 375, height: 812 },
  ] as const) {
    test(`${vp.name} (${vp.width}x${vp.height}): Homepage illustrative preview and /ledger empty state & filters`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();

      try {
        // 1. Homepage verification
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
        const pipeline = page.getByTestId('pipeline-section');
        await expect(pipeline).toBeVisible({ timeout: 15000 });

        const stateAttr = await pipeline.getAttribute('data-publication-state');
        if (stateAttr === 'ILLUSTRATIVE_PREVIEW') {
          await expect(pipeline).toContainText('ILLUSTRATIVE PIPELINE PREVIEW');
          await expect(pipeline).toContainText('EXAMPLE / NOT A LIVE RESULT');
          await expect(pipeline).not.toContainText('PROVEN TRACK RECORD');
          await expect(pipeline).toContainText('Peak valuation, not realised P&L.');
          const trustSection = page.locator('#ledger-section');
          await expect(trustSection).toContainText('Public Performance Ledger Awaiting Publication');
        } else {
          await expect(pipeline).toContainText('RESOLVED');
          await expect(pipeline).toContainText('Peak valuation, not realised P&L.');
        }

        await checkAccessibilityAndOverflow(page, `Phase 1 Landing (${vp.name})`);
        await pipeline.scrollIntoViewIfNeeded();
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase1-homepage-pipeline-${vp.name}.png`),
          fullPage: false,
        });

        // 2. Public ledger verification
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(page.getByRole('heading', { name: /Official Performance Ledger/i })).toBeVisible({
          timeout: 15000,
        });
        await expect(page.getByTestId('ledger-status-classification')).toBeVisible();
        await expect(page.getByTestId('ledger-status-classification')).toContainText('RESOLVED');
        await expect(page.getByTestId('ledger-status-classification')).toContainText('ACTIVE');
        await expect(page.getByTestId('ledger-status-classification')).toContainText('ILLUSTRATIVE');

        await checkAccessibilityAndOverflow(page, `Phase 1 Ledger (${vp.name})`);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase1-ledger-${vp.name}.png`),
          fullPage: true,
        });

        // 3. Chain filter with 0 results shows clear-filter action (use AVAX-independent unsupported/empty chain like base or bsc via empty state check)
        await page.goto(`${BASE_URL}/ledger?chain=bsc`, { waitUntil: 'networkidle' });
        const emptyState = page.getByTestId('ledger-empty-state');
        if (await emptyState.isVisible()) {
          const clearBtn = page.getByTestId('ledger-clear-chain-filter');
          await expect(clearBtn).toBeVisible();
          await clearBtn.click();
          await expect(page).not.toHaveURL(/chain=bsc/);
        }
      } finally {
        await ctx.close();
      }
    });
  }
});
