import { test, expect } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3021';

function readPngDimensions(buf: Buffer): { isPng: boolean; width: number; height: number } {
  const sig = buf.subarray(0, 8);
  const isPng =
    sig.length === 8 &&
    sig[0] === 0x89 &&
    sig[1] === 0x50 &&
    sig[2] === 0x4e &&
    sig[3] === 0x47 &&
    sig[4] === 0x0d &&
    sig[5] === 0x0a &&
    sig[6] === 0x1a &&
    sig[7] === 0x0a;
  const width = buf.length >= 24 ? buf.readUInt32BE(16) : 0;
  const height = buf.length >= 24 ? buf.readUInt32BE(20) : 0;
  return { isPng, width, height };
}

test.describe('Phase 5 Stage 3B-1 — PWA Foundation Runtime Verification', () => {
  test('Manifest endpoint serves valid JSON and all declared PWA icons + /icon.png load cleanly', async ({
    request,
  }) => {
    const manifestRes = await request.get(`${BASE_URL}/manifest.webmanifest`);
    expect(manifestRes.status()).toBe(200);
    const contentType = manifestRes.headers()['content-type'] || '';
    expect(contentType).toContain('manifest+json');

    const manifest = await manifestRes.json();
    expect(manifest.name).toBe('TrenchLabsHQ');
    expect(manifest.short_name).toBe('TrenchLabs');
    expect(manifest.start_url).toBe('/');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.background_color).toBe('#0E0E10');
    expect(manifest.theme_color).toBe('#0E0E10');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBe(4);

    // Every declared manifest icon returns HTTP 200 PNG with exact IHDR dimensions
    for (const icon of manifest.icons as Array<{ src: string; sizes: string; purpose: string }>) {
      const iconRes = await request.get(`${BASE_URL}${icon.src}`);
      expect(iconRes.status(), `Manifest icon ${icon.src} HTTP status`).toBe(200);
      expect(iconRes.headers()['content-type']).toContain('image/png');
      const body = await iconRes.body();
      const [expW, expH] = icon.sizes.split('x').map(Number);
      const parsed = readPngDimensions(body);
      expect(parsed.isPng, `${icon.src} valid PNG signature`).toBe(true);
      expect(parsed.width, `${icon.src} width`).toBe(expW);
      expect(parsed.height, `${icon.src} height`).toBe(expH);
    }

    // Legacy conflicting src/app/icon.png (1.29 MB) is gone; /icon.png serves compact 180x180 PNG
    const legacyIconRes = await request.get(`${BASE_URL}/icon.png`);
    expect(legacyIconRes.status()).toBe(200);
    expect(legacyIconRes.headers()['content-type']).toContain('image/png');
    const legacyIconBody = await legacyIconRes.body();
    expect(legacyIconBody.byteLength).toBeLessThan(30_000);
    const legacyParsed = readPngDimensions(legacyIconBody);
    expect(legacyParsed).toEqual({ isPng: true, width: 180, height: 180 });
  });

  test('Public routes expose Apple Web App metadata, manifest link, OG/Twitter tags & zero active SW', async ({
    page,
    request,
  }) => {
    for (const route of ['/', '/ledger']) {
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });

      const headMeta = await page.evaluate(() => {
        const getMeta = (attr: 'name' | 'property', key: string) =>
          document.querySelector(`meta[${attr}="${key}"]`)?.getAttribute('content') ?? null;
        const manifestHref =
          document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null;
        const appleTouchHref =
          document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? null;
        return {
          manifestHref,
          appleTouchHref,
          appleCapable: getMeta('name', 'mobile-web-app-capable'),
          appleTitle: getMeta('name', 'apple-mobile-web-app-title'),
          appleStatusBar: getMeta('name', 'apple-mobile-web-app-status-bar-style'),
          ogTitle: getMeta('property', 'og:title'),
          ogImage: getMeta('property', 'og:image'),
          twitterCard: getMeta('name', 'twitter:card'),
          twitterImage: getMeta('name', 'twitter:image'),
        };
      });

      expect(headMeta.manifestHref, `${route} manifest link`).toBe('/manifest.webmanifest');
      expect(headMeta.appleCapable, `${route} apple-mobile-web-app-capable`).toBe('yes');
      expect(headMeta.appleTitle, `${route} apple-mobile-web-app-title`).toBe('TrenchLabsHQ');
      expect(headMeta.appleStatusBar, `${route} apple-mobile-web-app-status-bar-style`).toBe(
        'black-translucent'
      );
      expect(headMeta.appleTouchHref, `${route} apple-touch-icon link`).toContain('/apple-icon.png');
      expect(headMeta.ogTitle, `${route} og:title preserved`).toBeTruthy();
      expect(headMeta.ogImage, `${route} og:image preserved`).toBeTruthy();
      expect(headMeta.twitterCard, `${route} twitter:card preserved`).toBe('summary_large_image');
      expect(headMeta.twitterImage, `${route} twitter:image preserved`).toBeTruthy();

      const appleIconUrl = new URL(headMeta.appleTouchHref!, BASE_URL).toString();
      const appleRes = await request.get(appleIconUrl);
      expect(appleRes.status()).toBe(200);
      expect(appleRes.headers()['content-type']).toContain('image/png');
      const appleParsed = readPngDimensions(await appleRes.body());
      expect(appleParsed).toEqual({ isPng: true, width: 180, height: 180 });

      const swScope = await page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return null;
        const reg = await navigator.serviceWorker.ready;
        return reg.scope;
      });
      expect(swScope, `${route} service worker scope`).toBe(`${BASE_URL}/`);
    }
  });

  test('CSP headers, /sw.js headers, sensitive API no-store & public Ledger caching behave as configured', async ({
    request,
  }) => {
    // Public routes deliver CSP containing worker-src 'self' and manifest-src 'self'
    for (const route of ['/', '/ledger']) {
      const res = await request.get(`${BASE_URL}${route}`);
      expect(res.status()).toBe(200);
      const headers = res.headers();
      const csp =
        headers['content-security-policy-report-only'] || headers['content-security-policy'] || '';
      expect(csp, `${route} CSP present`).toContain("default-src 'self'");
      expect(csp, `${route} frame-ancestors none`).toContain("frame-ancestors 'none'");
      expect(csp, `${route} worker-src self`).toContain("worker-src 'self'");
      expect(csp, `${route} manifest-src self`).toContain("manifest-src 'self'");
    }

    // /sw.js serves custom service worker with exact no-store and root scope headers
    const swRes = await request.get(`${BASE_URL}/sw.js`);
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['service-worker-allowed']).toBe('/');
    expect(swRes.headers()['cache-control']).toBe('no-cache, no-store, must-revalidate');

    // Hardened sensitive endpoints return Cache-Control: no-store
    const sensitiveChecks: Array<{
      method: 'get' | 'post' | 'patch' | 'delete';
      url: string;
      statuses: number[];
    }> = [
      { method: 'get', url: `${BASE_URL}/api/admin/ledger`, statuses: [404] },
      { method: 'post', url: `${BASE_URL}/api/admin/ledger`, statuses: [404] },
      { method: 'get', url: `${BASE_URL}/api/admin/ledger/nonexistent-id`, statuses: [404] },
      { method: 'patch', url: `${BASE_URL}/api/admin/ledger/nonexistent-id`, statuses: [404] },
      { method: 'delete', url: `${BASE_URL}/api/admin/ledger/nonexistent-id`, statuses: [404] },
      { method: 'get', url: `${BASE_URL}/api/admin/campaigns`, statuses: [200] },
      { method: 'post', url: `${BASE_URL}/api/admin/campaigns`, statuses: [403] },
      { method: 'post', url: `${BASE_URL}/api/verification/session`, statuses: [401] },
      { method: 'get', url: `${BASE_URL}/api/alphas/fixture`, statuses: [200, 404] },
    ];

    for (const chk of sensitiveChecks) {
      const res =
        chk.method === 'get'
          ? await request.get(chk.url)
          : chk.method === 'post'
            ? await request.post(chk.url, { data: {} })
            : chk.method === 'patch'
              ? await request.patch(chk.url, { data: {} })
              : await request.delete(chk.url);
      expect(
        chk.statuses,
        `${chk.method.toUpperCase()} ${chk.url} status (got ${res.status()})`
      ).toContain(res.status());
      expect(
        res.headers()['cache-control'],
        `${chk.method.toUpperCase()} ${chk.url} cache-control`
      ).toBe('no-store');
    }

    // Public Ledger caching policy preserved unchanged
    const ledgerRes = await request.get(`${BASE_URL}/api/ledger`);
    expect(ledgerRes.status()).toBe(200);
    expect(ledgerRes.headers()['cache-control']).toContain('s-maxage=60');

    const statsRes = await request.get(`${BASE_URL}/api/ledger/stats`);
    expect(statsRes.status()).toBe(200);
    expect(statsRes.headers()['cache-control']).toContain('s-maxage=30');
  });
});
