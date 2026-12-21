import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import fs from 'node:fs';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '../../src/lib/ledger/illustrative-preview';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SCREENSHOT_DIR =
  process.env.PHASE2_SCREENSHOT_DIR ||
  path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function checkAccessibilityAndLayout(page: Page, label: string) {
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  );
  expect(hasOverflow, `${label}: zero horizontal overflow`).toBe(false);

  const primaryCtaCount = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('a, button'));
    return els.filter((el) => {
      if (el.closest('[data-testid="trench-scanner-card"]')) return false;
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
  });
  expect(primaryCtaCount, `${label}: <= 1 bg-mint-400 CTA`).toBeLessThanOrEqual(1);

  const axeResults = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const severe = axeResults.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  expect(severe, `${label}: zero severe axe violations`).toEqual([]);
}

test.describe('Phase 2 — Preserved Landing Page & Clean Public Ledger', () => {
  for (const vp of [
    { name: 'desktop-1440', width: 1440, height: 900, saveTag: 'desktop' },
    { name: 'mobile-375', width: 375, height: 812, saveTag: 'mobile' },
  ] as const) {
    test(`${vp.name} (${vp.width}x${vp.height}): Restored homepage and clean /ledger pass consistency, responsiveness & a11y`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await ctx.newPage();

      try {
        // 1. Homepage verification (preserved original 7-section layout)
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

        const heroImg = page.locator('#hero-section img[alt="TrenchLabs Mascot"]');
        await expect(heroImg).toBeVisible({ timeout: 15000 });
        const imgBox = await heroImg.boundingBox();
        expect(imgBox && imgBox.width >= 180 && imgBox.height >= 180).toBe(true);

        await expect(page.locator('#hero-section')).toContainText(
          'A research platform for on-chain communities'
        );
        await expect(page.locator('#hero-section')).toContainText('JOIN THE SOFT LAUNCH');
        await expect(page.locator('#hero-section')).toContainText('CA SECURITY SCANNER');
        await expect(page.locator('#hero-section').getByTestId('trench-scanner-card')).toBeVisible();
        await expect(page.locator('#hero-section')).not.toContainText('MEMBER ACCESS');
        await expect(page.locator('#hero-section')).not.toContainText('NON-CUSTODIAL EXECUTION');

        const sectionIdsInDom = await page.evaluate(() =>
          Array.from(document.querySelectorAll('main section[id]')).map((el) => el.id)
        );
        expect(sectionIdsInDom).toEqual([
          'hero-section',
          'how-it-works',
          'pipeline-section',
          'alpha-intelligence',
          'choose-your-access',
          'ledger-section',
          'community-section',
        ]);

        const pipeline = page.getByTestId('pipeline-section');
        await expect(pipeline).toContainText('PROVEN TRACK RECORD');
        await expect(pipeline).toContainText('INCUBATOR PIPELINE');
        await expect(pipeline).toContainText(
          'Recorded research calls verified early for community members — comparing initial entry market cap to peak recorded multiples.'
        );
        for (const item of ILLUSTRATIVE_PIPELINE_EXAMPLES) {
          const homeCard = page.getByTestId(`illustrative-pipeline-card-${item.id}`);
          await expect(homeCard).toBeVisible();
          await expect(homeCard).toContainText(item.name);
          await expect(homeCard).toContainText(item.ticker);
          await expect(homeCard).toContainText(item.callDate);
          await expect(homeCard).toContainText(item.entryMc);
          await expect(homeCard).toContainText(item.peakMc);
          await expect(homeCard).toContainText(`${item.profitMultiple} (${item.netGain})`);
          await expect(homeCard.locator(`a[href="${item.dexUrl}"]`)).toBeVisible();
        }

        await checkAccessibilityAndLayout(page, `Homepage (${vp.name})`);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase2-home-${vp.saveTag}.png`),
          fullPage: true,
        });

        // 2. Public Ledger verification (list/table format for the 4 pipeline tokens, zero cards/removed panels/BONK)
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(
          page.getByRole('heading', { name: /Official Performance Ledger/i })
        ).toBeVisible({ timeout: 15000 });
        await expect(page.getByTestId('ledger-empty-state')).toHaveCount(0);
        await expect(page.getByTestId('ledger-status-classification')).toHaveCount(0);
        await expect(page.getByTestId('ledger-methodology-explainer')).toHaveCount(0);
        await expect(page.getByTestId('ledger-illustrative-pipeline')).toHaveCount(0);
        await expect(page.locator('main')).not.toContainText('Public Performance Ledger Awaiting Publication');
        await expect(page.locator('main')).not.toContainText('View Illustrative Pipeline Preview');
        await expect(page.locator('main')).not.toContainText('Open Lab Terminal');
        await expect(page.locator('main article')).toHaveCount(0);
        await expect(page.locator('main table tbody tr')).toHaveCount(4);
        await expect(page.locator('main')).not.toContainText('BONK');

        for (const item of ILLUSTRATIVE_PIPELINE_EXAMPLES) {
          const row = page.getByTestId(`ledger-pipeline-row-${item.id}`);
          await expect(row).toBeVisible();
          await expect(row).toContainText(item.name);
          await expect(row).toContainText(item.ticker);
          await expect(row).toContainText(item.chain);
          await expect(row).toContainText(item.callDate);
          await expect(row).toContainText(item.tpMilestones);
          await expect(row).toContainText(item.entryMc);
          await expect(row).toContainText(item.peakMc);
          await expect(row).toContainText(item.profitMultiple);
          await expect(row).toContainText(item.netGain);
          await expect(row).toContainText(item.summary);
          await expect(row.locator(`a[href="${item.dexUrl}"]`)).toBeVisible();
        }

        await checkAccessibilityAndLayout(page, `Ledger (${vp.name})`);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase2-ledger-${vp.saveTag}.png`),
          fullPage: true,
        });
      } finally {
        await ctx.close();
      }
    });
  }
});
