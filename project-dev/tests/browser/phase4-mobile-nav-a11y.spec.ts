import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import fs from 'node:fs';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '../../src/lib/ledger/illustrative-preview';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SCREENSHOT_DIR =
  process.env.PHASE4_SCREENSHOT_DIR || path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const ALL_VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, mobileMenu: false },
  { name: 'laptop-1024', width: 1024, height: 768, mobileMenu: false },
  { name: 'tablet-768', width: 768, height: 1024, mobileMenu: true },
  { name: 'mobile-375', width: 375, height: 812, mobileMenu: true },
  { name: 'mobile-320', width: 320, height: 700, mobileMenu: true },
] as const;

async function assertZeroOverflow(page: Page, label: string) {
  const res = await page.evaluate(() => {
    const vw = window.innerWidth;
    const bad: string[] = [];
    document.querySelectorAll('header *, main *, footer *').forEach((el) => {
      if (el.closest('.sr-only')) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      if (rect.right > vw + 1 || rect.left < -1) {
        bad.push(
          `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 48)} left=${Math.round(rect.left)} right=${Math.round(rect.right)}`
        );
      }
    });
    return {
      docOverflow: document.documentElement.scrollWidth > vw,
      scrollWidth: document.documentElement.scrollWidth,
      vw,
      bad: bad.slice(0, 8),
    };
  });
  expect(res.docOverflow, `${label}: scrollWidth ${res.scrollWidth} <= ${res.vw}`).toBe(false);
  expect(res.bad, `${label}: no element overflows viewport`).toEqual([]);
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

test.describe('Phase 4 — Mobile Navigation & WCAG 2.2 AA Accessibility', () => {
  for (const vp of ALL_VIEWPORTS) {
    test(`${vp.name} (${vp.width}x${vp.height}): homepage & /ledger overflow, axe WCAG 2.2 AA, landmarks and nav state`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      const page = await ctx.newPage();
      try {
        // 1. Homepage audit
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });
        await expect(
          page.getByRole('heading', { name: /A research platform for/i })
        ).toBeVisible({ timeout: 15000 });

        await assertZeroOverflow(page, `Home (${vp.name})`);
        await assertAxeClean(page, `Home (${vp.name})`);

        // Landmarks + skip link
        await expect(page.locator('header')).toHaveCount(1);
        await expect(page.locator('main#main-content')).toHaveCount(1);
        await expect(page.locator('footer')).toHaveCount(1);

        // First Tab reaches skip-to-main-content link; Enter jumps to #main-content
        await page.keyboard.press('Tab');
        const skipFocused = await page.evaluate(
          () => document.activeElement?.getAttribute('href') === '#main-content'
        );
        expect(skipFocused, `${vp.name}: first Tab focuses skip link`).toBe(true);
        await page.keyboard.press('Enter');
        const mainFocused = await page.evaluate(() => document.activeElement?.id === 'main-content');
        expect(mainFocused, `${vp.name}: Enter on skip link moves focus to #main-content`).toBe(true);

        // Active state on desktop nav
        if (!vp.mobileMenu) {
          const homeNav = page
            .locator('nav[aria-label="Public Navigation"]')
            .getByRole('link', { name: 'HOME', exact: true });
          await expect(homeNav).toHaveAttribute('aria-current', 'location');
        }

        // Homepage pipeline copy control updates visible state + aria-live region
        const firstCard = page.getByTestId(
          `illustrative-pipeline-card-${ILLUSTRATIVE_PIPELINE_EXAMPLES[0].id}`
        );
        const homeCopy = firstCard.getByRole('button', {
          name: `Copy ${ILLUSTRATIVE_PIPELINE_EXAMPLES[0].name} contract address`,
        });
        await homeCopy.focus();
        await page.keyboard.press('Enter');
        await expect(homeCopy).toContainText('COPIED');
        await expect(firstCard.locator('[role="status"][aria-live="polite"]')).toHaveText(
          'Contract address copied'
        );

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase4-home-${vp.name}.png`),
          fullPage: false,
        });

        // 2. Public Ledger audit
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(
          page.getByRole('heading', { name: /Official Performance Ledger/i })
        ).toBeVisible({ timeout: 15000 });

        await assertZeroOverflow(page, `Ledger (${vp.name})`);
        await assertAxeClean(page, `Ledger (${vp.name})`);

        if (!vp.mobileMenu) {
          const perfNav = page
            .locator('nav[aria-label="Public Navigation"]')
            .getByRole('link', { name: 'PERFORMANCE', exact: true });
          await expect(perfNav).toHaveAttribute('aria-current', 'page');
        }

        // Keyboard open/Escape/close on methodology panel
        const methToggle = page.getByTestId('ledger-methodology-toggle');
        await methToggle.focus();
        await page.keyboard.press('Enter');
        await expect(methToggle).toHaveAttribute('aria-expanded', 'true');
        await expect(page.getByTestId('ledger-methodology-explainer')).toBeVisible();
        await assertZeroOverflow(page, `Ledger methodology (${vp.name})`);
        await assertAxeClean(page, `Ledger methodology (${vp.name})`);

        await page.keyboard.press('Escape');
        await expect(page.getByTestId('ledger-methodology-explainer')).toHaveCount(0);
        await expect(methToggle).toHaveAttribute('aria-expanded', 'false');
        const toggleRefocused = await page.evaluate(
          () => document.activeElement?.getAttribute('data-testid') === 'ledger-methodology-toggle'
        );
        expect(toggleRefocused, `${vp.name}: Escape returns focus to methodology toggle`).toBe(true);
      } finally {
        await ctx.close();
      }
    });
  }

  for (const vp of ALL_VIEWPORTS.filter((v) => v.mobileMenu)) {
    test(`${vp.name} (${vp.width}x${vp.height}): mobile menu open/close, keyboard tabbing, Escape focus restore, backdrop, scroll lock & active state`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await ctx.newPage();
      try {
        await page.goto(`${BASE_URL}/`, { waitUntil: 'networkidle' });

        const toggle = page.getByRole('button', { name: /Open Navigation Menu/i });
        await expect(toggle).toBeVisible();
        await expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await expect(toggle).toHaveAttribute('aria-controls', 'mobile-navigation-drawer');
        await expect(toggle).toHaveAttribute('aria-haspopup', 'dialog');
        const toggleBox = await toggle.boundingBox();
        expect(toggleBox && toggleBox.width >= 44 && toggleBox.height >= 44).toBe(true);

        // Open menu via keyboard
        await toggle.focus();
        await page.keyboard.press('Enter');

        const drawer = page.locator('#mobile-navigation-drawer');
        await expect(drawer).toBeVisible();
        await expect(drawer).toHaveAttribute('role', 'dialog');
        await expect(drawer).toHaveAttribute('aria-modal', 'true');
        await expect(drawer).toHaveAttribute('aria-label', 'Mobile Navigation');
        await expect(drawer.locator('nav[aria-label="Mobile Navigation"]')).toBeVisible();
        await expect(page.getByRole('button', { name: /Close Navigation Menu/i })).toHaveAttribute(
          'aria-expanded',
          'true'
        );

        // Background body scroll is locked while drawer is open
        expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');

        // Background regions are inert and hidden from assistive tech; background controls cannot focus/activate
        const bgStateOpen = await page.evaluate(() => {
          const main = document.querySelector('main#main-content');
          const footer = document.querySelector('footer');
          const skip = document.querySelector('a[href="#main-content"]');
          const heroCta = document.querySelector('main a[href*="t.me"]') as HTMLElement | null;
          heroCta?.focus();
          return {
            mainInert: main?.hasAttribute('inert'),
            mainHidden: main?.getAttribute('aria-hidden'),
            footerInert: footer?.hasAttribute('inert'),
            footerHidden: footer?.getAttribute('aria-hidden'),
            skipInert: skip?.hasAttribute('inert'),
            skipHidden: skip?.getAttribute('aria-hidden'),
            heroCtaFocused: document.activeElement === heroCta,
          };
        });
        expect(bgStateOpen).toEqual({
          mainInert: true,
          mainHidden: 'true',
          footerInert: true,
          footerHidden: 'true',
          skipInert: true,
          skipHidden: 'true',
          heroCtaFocused: false,
        });

        let bgActivated = false;
        try {
          await page.locator('main a[href*="t.me"]').first().click({ timeout: 400 });
          bgActivated = true;
        } catch {
          bgActivated = false;
        }
        expect(bgActivated, `${vp.name}: background CTA cannot be activated while drawer is open`).toBe(
          false
        );

        // Focus moves into the first mobile navigation link
        const firstLinkFocused = await page.evaluate(
          () =>
            document.activeElement?.closest('#mobile-navigation-drawer') !== null &&
            document.activeElement?.textContent?.trim() === 'HOME'
        );
        expect(firstLinkFocused, `${vp.name}: opening menu focuses first nav link`).toBe(true);

        // Active section link has aria-current="location"
        await expect(drawer.getByRole('link', { name: 'HOME', exact: true })).toHaveAttribute(
          'aria-current',
          'location'
        );

        // All 6 mobile links fit within viewport with zero overflow and pass axe
        await assertZeroOverflow(page, `Mobile menu open (${vp.name})`);
        await assertAxeClean(page, `Mobile menu open (${vp.name})`);

        // Shift+Tab from the first control (HOME) wraps cleanly to the last control (JOIN COMMUNITY)
        await page.keyboard.press('Shift+Tab');
        const wrappedToLast = await page.evaluate(() => ({
          inDrawer: Boolean(document.activeElement?.closest('#mobile-navigation-drawer')),
          text: document.activeElement?.textContent?.trim() || '',
        }));
        expect(wrappedToLast.inDrawer, `${vp.name}: Shift+Tab stays inside modal drawer`).toBe(true);
        expect(wrappedToLast.text).toContain('JOIN COMMUNITY');

        // Tab from the last control wraps back to HOME
        await page.keyboard.press('Tab');
        const wrappedBackToFirst = await page.evaluate(() => ({
          inDrawer: Boolean(document.activeElement?.closest('#mobile-navigation-drawer')),
          text: document.activeElement?.textContent?.trim() || '',
        }));
        expect(wrappedBackToFirst).toEqual({ inDrawer: true, text: 'HOME' });

        // Tab traverses every item inside mobile nav drawer (to PERFORMANCE, SCANNER and JOIN COMMUNITY)
        const visitedLabels: string[] = [];
        for (let i = 0; i < 8; i++) {
          const info = await page.evaluate(() => {
            const el = document.activeElement as HTMLElement | null;
            return {
              inDrawer: Boolean(el?.closest('#mobile-navigation-drawer')),
              text: el?.textContent?.trim() || '',
            };
          });
          if (info.inDrawer) visitedLabels.push(info.text);
          if (info.text.includes('JOIN COMMUNITY')) break;
          await page.keyboard.press('Tab');
        }
        expect(visitedLabels).toEqual([
          'HOME',
          'HOW IT WORKS',
          'INCUBATOR',
          'MEMBERSHIP',
          'PERFORMANCE',
          'SCANNER',
          'JOIN COMMUNITY',
        ]);

        // Extra Tab from last control wraps to first (never escapes into background)
        await page.keyboard.press('Tab');
        const stillInsideAfterLast = await page.evaluate(() => ({
          inDrawer: Boolean(document.activeElement?.closest('#mobile-navigation-drawer')),
          text: document.activeElement?.textContent?.trim() || '',
        }));
        expect(stillInsideAfterLast).toEqual({ inDrawer: true, text: 'HOME' });

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase4-mobile-menu-${vp.name}.png`),
          fullPage: false,
        });

        // Escape closes menu, unlocks scroll, restores background accessibility & focuses toggle
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        expect(await page.evaluate(() => document.body.style.overflow)).toBe('');
        const restoredToToggle = await page.evaluate(
          () => document.activeElement?.getAttribute('aria-controls') === 'mobile-navigation-drawer'
        );
        expect(restoredToToggle, `${vp.name}: Escape returns focus to menu toggle`).toBe(true);

        const bgRestoredAfterEscape = await page.evaluate(() => {
          const main = document.querySelector('main#main-content');
          const footer = document.querySelector('footer');
          const heroCta = document.querySelector('main a[href*="t.me"]') as HTMLElement | null;
          heroCta?.focus();
          return {
            mainInert: main?.hasAttribute('inert'),
            mainHidden: main?.getAttribute('aria-hidden'),
            footerInert: footer?.hasAttribute('inert'),
            footerHidden: footer?.getAttribute('aria-hidden'),
            heroCtaFocused: document.activeElement === heroCta,
          };
        });
        expect(bgRestoredAfterEscape).toEqual({
          mainInert: false,
          mainHidden: null,
          footerInert: false,
          footerHidden: null,
          heroCtaFocused: true,
        });
        await assertAxeClean(page, `After Escape close (${vp.name})`);

        // Re-open via toggle, navigate via PERFORMANCE link -> /ledger has aria-current="page"
        await toggle.focus();
        await page.keyboard.press('Enter');
        await expect(drawer).toBeVisible();
        await drawer.getByRole('link', { name: 'PERFORMANCE', exact: true }).click();
        await page.waitForURL('**/ledger');
        await expect(drawer).toBeHidden();

        await page.getByRole('button', { name: /Open Navigation Menu/i }).click();
        await expect(drawer).toBeVisible();
        await expect(drawer.getByRole('link', { name: 'PERFORMANCE', exact: true })).toHaveAttribute(
          'aria-current',
          'page'
        );

        // Clicking exposed backdrop below drawer dismisses the mobile menu and restores focus to toggle
        await page.getByTestId('mobile-nav-backdrop').click({
          position: { x: Math.floor(vp.width / 2), y: vp.height - 120 },
        });
        await expect(drawer).toBeHidden();
        const restoredAfterBackdrop = await page.evaluate(
          () => document.activeElement?.getAttribute('aria-controls') === 'mobile-navigation-drawer'
        );
        expect(restoredAfterBackdrop, `${vp.name}: backdrop click returns focus to toggle`).toBe(
          true
        );

        // Resizing to desktop while drawer is open closes drawer, unlocks scroll, and clears inert
        await page.getByRole('button', { name: /Open Navigation Menu/i }).click();
        await expect(drawer).toBeVisible();
        expect(await page.evaluate(() => document.body.style.overflow)).toBe('hidden');
        await page.setViewportSize({ width: 1280, height: 800 });
        await expect(drawer).toBeHidden();
        const afterResize = await page.evaluate(() => ({
          overflow: document.body.style.overflow,
          mainInert: document.querySelector('main#main-content')?.hasAttribute('inert'),
          mainHidden: document.querySelector('main#main-content')?.getAttribute('aria-hidden'),
        }));
        expect(afterResize).toEqual({ overflow: '', mainInert: false, mainHidden: null });
        await assertAxeClean(page, `After desktop resize (${vp.name})`);
      } finally {
        await ctx.close();
      }
    });
  }
});
