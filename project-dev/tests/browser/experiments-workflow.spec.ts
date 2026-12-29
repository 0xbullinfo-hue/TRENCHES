import { test, expect } from '@playwright/test';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
];

test.describe('Experiments Directory, Detail, Sitemap & Admin Workflow Guard', () => {
  for (const vp of VIEWPORTS) {
    test(`${vp.name}: /experiments renders Live, Sealed, and Locked sections with no overflow`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      const res = await page.goto('/experiments', { waitUntil: 'networkidle' });
      expect(res?.status()).toBe(200);

      await expect(page.getByRole('heading', { name: 'TRENCHLABS EXPERIMENTS' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Live experiments' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Sealed experiments' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Locked slots' })).toBeVisible();
      await expect(page.locator('[data-testid="experiment-card-exp01"]')).toBeVisible();
      await expect(page.locator('[data-testid^="locked-slot-"]')).toHaveCount(49);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth
      );
      expect(overflow).toBe(false);
    });

    test(`${vp.name}: /experiments/exp01 and /experiments/exp02 render honest states without overflow`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height });

      const r1 = await page.goto('/experiments/exp01', { waitUntil: 'networkidle' });
      expect(r1?.status()).toBe(200);
      await expect(page.getByRole('heading', { name: /EXP01/i })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Episode in production' })).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      ).toBe(false);

      const r2 = await page.goto('/experiments/exp02', { waitUntil: 'networkidle' });
      expect(r2?.status()).toBe(200);
      await expect(page.getByRole('heading', { name: /EXP02/i })).toBeVisible();
      await expect(page.getByText('EXP02 is still in the crate')).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      ).toBe(false);
    });
  }

  test('sitemap.xml emits canonical public routes and opened EXP01 while excluding LOCKED/admin routes', async ({ request }) => {
    const res = await request.get('/sitemap.xml');
    expect(res.status()).toBe(200);
    const xml = await res.text();
    expect(xml).toContain('https://www.trenchlabshq.xyz/');
    expect(xml).toContain('https://www.trenchlabshq.xyz/experiments');
    expect(xml).toContain('https://www.trenchlabshq.xyz/experiments/exp01');
    expect(xml).not.toContain('/experiments/exp02');
    expect(xml).not.toContain('/admin/experiments');
  });

  test('/admin/experiments and /api/admin/experiments fail closed when unauthenticated', async ({ request }) => {
    const pageRes = await request.get('/admin/experiments');
    expect(pageRes.status()).toBe(404);

    const apiGetRes = await request.get('/api/admin/experiments');
    expect(apiGetRes.status()).toBe(404);

    const apiPutRes = await request.put('/api/admin/experiments/exp01', {
      data: { action: 'approve' },
    });
    expect(apiPutRes.status()).toBe(404);
  });
});
