import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import path from 'node:path';
import fs from 'node:fs';
import { ILLUSTRATIVE_PIPELINE_EXAMPLES } from '../../src/lib/ledger/illustrative-preview';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3008';
const SCREENSHOT_DIR =
  process.env.PHASE3_SCREENSHOT_DIR || path.join(process.cwd(), 'tests', 'browser', 'screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, stacked: false },
  { name: 'laptop-1024', width: 1024, height: 768, stacked: false },
  { name: 'tablet-768', width: 768, height: 1024, stacked: false },
  { name: 'mobile-375', width: 375, height: 812, stacked: true },
  { name: 'mobile-320', width: 320, height: 700, stacked: true },
] as const;

const MOCK_CA = '0x1111111111111111111111111111111111111111';
const MOCK_BSC_ENTRY = {
  id: 'p3-mock-bsc-1',
  ticker: 'AVERYLONGTICKERSYMBOLFORSTRESS',
  chain: 'bsc',
  contract_address: MOCK_CA,
  multiplier: '4.0000',
  entry_price: '$100K',
  exit_price: '$400K',
  closed_at: '2026-11-20T12:00:00.000Z',
  posted_at: '2026-11-20T10:00:00.000Z',
  resolution_status: 'RESOLVED',
  valuation_kind: 'PEAK',
  proof_url: 'https://example.com/proof/mock-bsc-1',
  notes:
    'Mock long research context used only by the browser test to confirm that long descriptions stay collapsed on small screens and never push the layout wider than the viewport. '.repeat(
      2
    ),
};

/** Route stub for client-side filter fetches only. The server-rendered page stays untouched. */
async function mockLedgerApi(page: Page) {
  await page.route('**/api/ledger?**', async (route) => {
    const url = new URL(route.request().url());
    const chain = url.searchParams.get('chain');
    const entries = chain === 'bsc' ? [MOCK_BSC_ENTRY] : [];
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        entries,
        total: entries.length,
        has_more: false,
        resolved_total: entries.length,
        active_calls_count: 0,
        last_updated: entries.length ? MOCK_BSC_ENTRY.closed_at : null,
      }),
    });
  });
}

async function findOverflowOffenders(page: Page) {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const bad: string[] = [];
    document.querySelectorAll('main *').forEach((el) => {
      if (el.closest('.sr-only')) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const style = window.getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') return;
      if (rect.right > vw + 1 || rect.left < -1) {
        bad.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} right=${Math.round(rect.right)}`);
      }
    });
    const root = document.documentElement;
    return { bad: bad.slice(0, 8), docOverflow: root.scrollWidth > vw };
  });
}

async function expectNoOverflow(page: Page, label: string) {
  const res = await findOverflowOffenders(page);
  expect(res.docOverflow, `${label}: no horizontal page overflow`).toBe(false);
  expect(res.bad, `${label}: no element extends past the viewport`).toEqual([]);
}

async function expectNoSevereAxe(page: Page, label: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  const severe = results.violations
    .filter((v) => v.impact === 'critical' || v.impact === 'serious')
    .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target) }));
  expect(severe, `${label}: zero critical/serious axe violations`).toEqual([]);
}

async function expectAccessibleNames(page: Page, label: string) {
  const unnamed = await page.evaluate(() => {
    const out: string[] = [];
    document.querySelectorAll('main button, main a[href], main select').forEach((el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      const name =
        el.getAttribute('aria-label') ||
        el.getAttribute('aria-labelledby') ||
        (el.textContent || '').trim() ||
        el.getAttribute('title') ||
        '';
      if (!name.trim()) out.push(el.outerHTML.slice(0, 100));
    });
    return out;
  });
  expect(unnamed, `${label}: every control has an accessible name`).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test.describe(`Phase 3 Ledger UX — ${vp.name} (${vp.width}x${vp.height})`, () => {
    test(`${vp.name}: heading trust line, responsive presentation, badges, copy and methodology`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        permissions: ['clipboard-read', 'clipboard-write'],
      });
      const page = await ctx.newPage();
      try {
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(
          page.getByRole('heading', { name: /Official Performance Ledger/i })
        ).toBeVisible({ timeout: 15000 });

        // Heading trust information (authoritative values only)
        await expect(page.getByTestId('ledger-resolved-count')).toHaveText('0 resolved calls');
        await expect(page.getByTestId('ledger-illustrative-count')).toContainText(
          '4 illustrative examples (not counted)'
        );
        await expect(page.getByTestId('ledger-last-updated')).toHaveText(
          'Last updated: Awaiting publication'
        );
        await expect(page.getByTestId('ledger-methodology-toggle')).toBeVisible();

        // Records: four illustrative rows, each explicitly badged, with the peak disclosure
        const rows = page.locator('main table tbody tr');
        await expect(rows).toHaveCount(4);
        await expect(page.locator('main article')).toHaveCount(0);
        for (const item of ILLUSTRATIVE_PIPELINE_EXAMPLES) {
          const row = page.getByTestId(`ledger-pipeline-row-${item.id}`);
          await expect(row).toBeVisible();
          await expect(row.getByTestId('ledger-status-badge')).toHaveText('ILLUSTRATIVE');
          await expect(row).toContainText('Peak valuation, not realized P&L.');
          await expect(row).toContainText(item.entryMc);
          await expect(row).toContainText(item.peakMc);
        }
        await expect(page.getByTestId('ledger-no-resolved-notice')).toContainText(
          'No resolved calls have been published yet.'
        );
        await expect(page.locator('main')).not.toContainText('Open Lab Terminal');
        await expect(page.locator('main')).not.toContainText(
          'Public Performance Ledger Awaiting Publication'
        );

        // Same DOM: stacked cards below md, table from md
        const layout = await page.evaluate(() => {
          const tr = document.querySelector('main table tbody tr') as HTMLElement;
          const thead = document.querySelector('main table thead') as HTMLElement;
          const table = document.querySelector('main table') as HTMLElement;
          return {
            trDisplay: window.getComputedStyle(tr).display,
            theadWidth: thead.getBoundingClientRect().width,
            tableWidth: table.getBoundingClientRect().width,
            vw: window.innerWidth,
          };
        });
        if (vp.stacked) {
          expect(layout.trDisplay).toBe('grid');
          expect(layout.theadWidth).toBeLessThanOrEqual(2);
          expect(layout.tableWidth).toBeLessThanOrEqual(layout.vw);
        } else {
          expect(layout.trDisplay).toBe('table-row');
          expect(layout.theadWidth).toBeGreaterThan(300);
        }
        await expectNoOverflow(page, `Ledger default (${vp.name})`);

        // Long context: collapsed behind a toggle on mobile, always shown from md
        const first = ILLUSTRATIVE_PIPELINE_EXAMPLES[0];
        const firstRow = page.getByTestId(`ledger-pipeline-row-${first.id}`);
        const toggle = firstRow.getByTestId('ledger-context-toggle');
        if (vp.stacked) {
          await expect(toggle).toBeVisible();
          await expect(toggle).toHaveAttribute('aria-expanded', 'false');
          await expect(firstRow.getByText(first.summary)).toBeHidden();
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
          await expect(firstRow.getByText(first.summary)).toBeVisible();
          await expectNoOverflow(page, `Ledger context open (${vp.name})`);
        } else {
          await expect(toggle).toBeHidden();
          await expect(firstRow.getByText(first.summary)).toBeVisible();
        }

        // Contract copy works
        await firstRow.getByTestId('ledger-copy-ca').click();
        await expect(firstRow.getByTestId('ledger-copy-ca')).toContainText('COPIED');
        const clip = await page.evaluate(() => navigator.clipboard.readText());
        expect(clip).toBe(first.contractAddress);

        // Methodology opens on demand from the heading
        await page.getByTestId('ledger-methodology-toggle').click();
        const panel = page.getByTestId('ledger-methodology-explainer');
        await expect(panel).toBeVisible();
        await expect(panel).toContainText('RESOLVED');
        await expect(panel).toContainText('ACTIVE');
        await expect(panel).toContainText('ILLUSTRATIVE');
        await expect(panel).toContainText('Peak valuation, not realized P&L.');
        await expectNoOverflow(page, `Methodology open (${vp.name})`);
        await expectNoSevereAxe(page, `Ledger + methodology open (${vp.name})`);
        await expectAccessibleNames(page, `Ledger (${vp.name})`);
        await page.getByRole('button', { name: 'Close ledger methodology' }).click();
        await expect(panel).toHaveCount(0);

        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase3-ledger-${vp.name}.png`),
          fullPage: true,
        });
      } finally {
        await ctx.close();
      }
    });

    test(`${vp.name}: filters, resolved card, zero-match CLEAR FILTER and restore`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await ctx.newPage();
      try {
        await mockLedgerApi(page);
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(page.locator('main table tbody tr')).toHaveCount(4);

        // Resolved record (mocked API) renders as a card on mobile / row on desktop
        await page.getByRole('button', { name: 'BSC', exact: true }).click();
        const resolvedRow = page.getByTestId(`ledger-row-${MOCK_BSC_ENTRY.id}`);
        await expect(resolvedRow).toBeVisible();
        await expect(page.getByTestId('ledger-clear-chain-filter')).toBeVisible();
        await expect(resolvedRow.getByTestId('ledger-status-badge')).toHaveText('RESOLVED');
        await expect(resolvedRow).toContainText('Peak valuation, not realized P&L.');
        await expect(resolvedRow).toContainText('$100K');
        await expect(resolvedRow).toContainText('$400K');
        await expect(
          resolvedRow.getByRole('link', { name: /View source evidence for/ })
        ).toHaveAttribute('href', MOCK_BSC_ENTRY.proof_url);
        await expect(page.getByTestId('ledger-result-count')).toContainText('Showing 1 of 1 resolved');
        await expectNoOverflow(page, `Resolved card (${vp.name})`);
        await expectNoSevereAxe(page, `Resolved card (${vp.name})`);
        await expectAccessibleNames(page, `Resolved card (${vp.name})`);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase3-ledger-resolved-${vp.name}.png`),
          fullPage: true,
        });

        // Zero-match filter: explanation + visible CLEAR FILTER, restores unfiltered state
        await page.getByRole('button', { name: 'Solana', exact: true }).click();
        const empty = page.getByTestId('ledger-empty-state');
        await expect(empty).toBeVisible();
        await expect(empty).toContainText('No records match the Solana filter');
        await expect(page).toHaveURL(/chain=solana/);
        const clear = page.getByTestId('ledger-clear-chain-filter');
        await expect(clear).toBeVisible();
        await expect(clear).toHaveText('CLEAR FILTER');
        await expectNoOverflow(page, `Zero-match (${vp.name})`);
        await expectNoSevereAxe(page, `Zero-match (${vp.name})`);
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, `phase3-ledger-empty-filter-${vp.name}.png`),
          fullPage: true,
        });

        // Keyboard activation of CLEAR FILTER
        await clear.focus();
        await page.keyboard.press('Enter');
        await expect(empty).toHaveCount(0);
        await expect(page).not.toHaveURL(/chain=/);
        await expect(page.locator('main table tbody tr')).toHaveCount(4);
        await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true'
        );
        await expect(page.getByTestId('ledger-clear-chain-filter')).toHaveCount(0);
      } finally {
        await ctx.close();
      }
    });

    test(`${vp.name}: BSC illustrative filter with zero resolved calls shows CLEAR FILTER and restores All`, async ({
      browser,
    }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
      });
      const page = await ctx.newPage();
      try {
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(page.locator('main table tbody tr')).toHaveCount(4);
        await expect(page.getByTestId('ledger-clear-chain-filter')).toHaveCount(0);

        await page.getByRole('button', { name: 'BSC', exact: true }).click();
        await expect(page).toHaveURL(/chain=bsc/);
        await expect(page.locator('main table tbody tr')).toHaveCount(4);
        await expect(page.getByTestId('ledger-result-count')).toContainText(
          '0 resolved · 4 illustrative shown'
        );
        const clear = page.getByTestId('ledger-clear-chain-filter');
        await expect(clear).toBeVisible();
        await expect(clear).toHaveText('CLEAR FILTER');
        await expectNoOverflow(page, `BSC illustrative filter (${vp.name})`);

        await clear.click();
        await expect(page).not.toHaveURL(/chain=/);
        await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute(
          'aria-pressed',
          'true'
        );
        await expect(page.locator('main table tbody tr')).toHaveCount(4);
        await expect(page.getByTestId('ledger-clear-chain-filter')).toHaveCount(0);
      } finally {
        await ctx.close();
      }
    });

    test(`${vp.name}: keyboard focus indicators and reduced motion`, async ({ browser }) => {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();
      try {
        await page.goto(`${BASE_URL}/ledger`, { waitUntil: 'networkidle' });
        await expect(page.getByTestId('ledger-methodology-toggle')).toBeVisible();

        // Tab until the methodology toggle is focused; its focus ring must be visible
        let reached = false;
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press('Tab');
          const id = await page.evaluate(
            () => document.activeElement?.getAttribute('data-testid') || ''
          );
          if (id === 'ledger-methodology-toggle') {
            reached = true;
            break;
          }
        }
        expect(reached, 'methodology toggle is reachable by keyboard').toBe(true);
        const ring = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement;
          const s = window.getComputedStyle(el);
          return { boxShadow: s.boxShadow, outline: s.outlineStyle };
        });
        expect(ring.boxShadow !== 'none' || ring.outline !== 'none', 'focus ring visible').toBe(true);

        // Enter opens, Escape-free close button works via keyboard
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('ledger-methodology-explainer')).toBeVisible();

        // Copy control is keyboard operable and focus-visible
        const copy = page.getByTestId(`ledger-pipeline-row-${ILLUSTRATIVE_PIPELINE_EXAMPLES[0].id}`).getByTestId('ledger-copy-ca');
        await copy.focus();
        const copyRing = await copy.evaluate((el) => {
          const s = window.getComputedStyle(el);
          return s.boxShadow !== 'none' || s.outlineStyle !== 'none';
        });
        expect(copyRing, 'copy control shows a focus indicator').toBe(true);

        // prefers-reduced-motion is honoured (transitions collapse to ~0)
        const durations = await copy.evaluate((el) => {
          const s = window.getComputedStyle(el);
          return s.transitionDuration.split(',').map((d) => parseFloat(d));
        });
        for (const d of durations) expect(d).toBeLessThanOrEqual(0.001);
      } finally {
        await ctx.close();
      }
    });
  });
}
