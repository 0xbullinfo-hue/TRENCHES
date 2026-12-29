import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, expect, chromium } from '@playwright/test';

const BASE_URL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3021';

test.describe('Phase 5 Stage 3B-3 — Final PWA Cross-Browser & Installability Verification', () => {
  test('Chrome & Edge pass CDP installability (0 manifest/installability errors) and fire native beforeinstallprompt', async () => {
    for (const channel of ['chrome', 'msedge'] as const) {
      const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `pwa-s3b3-${channel}-`));
      const context = await chromium.launchPersistentContext(profileDir, {
        channel,
        headless: true,
        viewport: { width: 1440, height: 900 },
      });

      try {
        const page = context.pages()[0] || (await context.newPage());
        await page.addInitScript(() => {
          (window as unknown as { __bipFired?: boolean }).__bipFired = false;
          window.addEventListener('beforeinstallprompt', (e) => {
            (window as unknown as { __bipFired?: boolean }).__bipFired = true;
            e.preventDefault();
          });
        });

        const cdp = await context.newCDPSession(page);
        await cdp.send('Page.enable');

        for (const route of ['/', '/ledger']) {
          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'load' });
          await page.evaluate(async () => {
            await navigator.serviceWorker.ready;
          });
          if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
            await page.reload({ waitUntil: 'load' });
            await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
          }
          await page.waitForTimeout(300);

          const manifestRes = await cdp.send('Page.getAppManifest');
          const installRes = await cdp.send('Page.getInstallabilityErrors');
          expect(manifestRes.url, `${channel} ${route} manifest URL`).toBe(
            `${BASE_URL}/manifest.webmanifest`
          );
          expect(manifestRes.errors, `${channel} ${route} manifest errors`).toEqual([]);
          expect(installRes.installabilityErrors, `${channel} ${route} installability errors`).toEqual([]);

          const runtime = await page.evaluate(async () => {
            const regs = await navigator.serviceWorker.getRegistrations();
            return {
              regCount: regs.length,
              scope: regs[0]?.scope ?? null,
              activeState: regs[0]?.active?.state ?? null,
              controller: Boolean(navigator.serviceWorker.controller),
              bipFired: Boolean((window as unknown as { __bipFired?: boolean }).__bipFired),
            };
          });

          expect(runtime.regCount).toBe(1);
          expect(runtime.scope).toBe(`${BASE_URL}/`);
          expect(runtime.activeState).toBe('activated');
          expect(runtime.controller).toBe(true);
          expect(runtime.bipFired, `${channel} ${route} beforeinstallprompt`).toBe(true);
        }

        // Offline fallback check on installed/controlling browser profile across public & private routes
        await context.setOffline(true);
        for (const route of ['/', '/ledger', '/dashboard', '/admin/ledger']) {
          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
          await expect(
            page.getByRole('heading', { name: 'OFFLINE // CONNECTION REQUIRED' }),
            `${channel} offline ${route}`
          ).toBeVisible();
        }
        await context.setOffline(false);
      } finally {
        await context.close();
        fs.rmSync(profileDir, { recursive: true, force: true });
      }
    }
  });

  test('iOS & standalone metadata tags, broken-icon check, zero forced install banner, and responsive standalone viewports', async ({
    page,
  }) => {
    for (const vp of [
      { width: 320, height: 700 },
      { width: 375, height: 812 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ['/', '/ledger']) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.evaluate(() => {
          for (const img of Array.from(document.querySelectorAll('img'))) {
            img.scrollIntoView({ behavior: 'instant', block: 'center' });
          }
          window.scrollTo(0, 0);
        });
        await page
          .waitForFunction(
            () => Array.from(document.querySelectorAll('img')).every((img) => img.complete),
            undefined,
            { timeout: 10_000 }
          )
          .catch(() => {});

        const state = await page.evaluate(() => {
          const getMeta = (name: string) =>
            document.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? null;
          const imgs = Array.from(document.querySelectorAll('img')).map((img) => ({
            src: img.currentSrc || img.src,
            complete: img.complete,
            naturalWidth: img.naturalWidth,
          }));
          return {
            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            appleCapable: getMeta('apple-mobile-web-app-capable'),
            mobileCapable: getMeta('mobile-web-app-capable'),
            appleTitle: getMeta('apple-mobile-web-app-title'),
            appleStatusBar: getMeta('apple-mobile-web-app-status-bar-style'),
            appleTouchIcon:
              document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? null,
            manifestHref:
              document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null,
            brokenImages: imgs.filter((i) => !i.complete || i.naturalWidth === 0),
            hasInstallBannerText: /add to home screen|install app/i.test(document.body.innerText),
          };
        });

        expect(state.overflowX, `${route} @ ${vp.width}x${vp.height} zero horizontal overflow`).toBe(
          false
        );
        expect(state.appleCapable).toBe('yes');
        expect(state.mobileCapable).toBe('yes');
        expect(state.appleTitle).toBe('TrenchLabsHQ');
        expect(state.appleStatusBar).toBe('black-translucent');
        expect(state.appleTouchIcon).toBe('/apple-icon.png');
        expect(state.manifestHref).toBe('/manifest.webmanifest');
        expect(state.brokenImages, `${route} @ ${vp.width} zero broken images`).toEqual([]);
        expect(state.hasInstallBannerText, 'Must never show a forced install banner').toBe(false);
      }
    }
  });

  test('Android Chrome emulation passes CDP installability (id: "/"), offline fallback across /scanner, and online recovery pill', async () => {
    const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-s3b3-android-'));
    const context = await chromium.launchPersistentContext(profileDir, {
      channel: 'chrome',
      headless: true,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    });

    try {
      const page = context.pages()[0] || (await context.newPage());
      await page.addInitScript(() => {
        (window as unknown as { __bipFired?: boolean }).__bipFired = false;
        window.addEventListener('beforeinstallprompt', (e) => {
          (window as unknown as { __bipFired?: boolean }).__bipFired = true;
          e.preventDefault();
        });
      });

      const cdp = await context.newCDPSession(page);
      await cdp.send('Page.enable');

      await page.goto(`${BASE_URL}/`, { waitUntil: 'load' });
      await page.evaluate(async () => {
        await navigator.serviceWorker.ready;
      });
      if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller));
      }
      await page.waitForTimeout(300);

      const manifestRes = await cdp.send('Page.getAppManifest');
      const installRes = await cdp.send('Page.getInstallabilityErrors');
      expect(manifestRes.url).toBe(`${BASE_URL}/manifest.webmanifest`);
      expect(manifestRes.errors).toEqual([]);
      expect(installRes.installabilityErrors).toEqual([]);
      const parsedManifest = JSON.parse(manifestRes.data || '{}');
      expect(parsedManifest.id).toBe('/');

      const bipFired = await page.evaluate(
        () => Boolean((window as unknown as { __bipFired?: boolean }).__bipFired)
      );
      expect(bipFired, 'Android Chrome emulation fires beforeinstallprompt').toBe(true);

      // Navigate /scanner online first and confirm HTML + /api/scan* are NOT cached
      await page.goto(`${BASE_URL}/scanner`, { waitUntil: 'load' });
      const cachedPaths = await page.evaluate(async () => {
        const names = await caches.keys();
        const urls: string[] = [];
        for (const n of names) {
          const c = await caches.open(n);
          for (const k of await c.keys()) urls.push(new URL(k.url).pathname);
        }
        return urls;
      });
      expect(cachedPaths.includes('/scanner')).toBe(false);
      expect(cachedPaths.some((p) => p.startsWith('/api'))).toBe(false);

      // Offline launch across /, /ledger, /scanner, /dashboard
      await context.setOffline(true);
      for (const route of ['/', '/ledger', '/scanner', '/dashboard']) {
        await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded' });
        await expect(
          page.getByRole('heading', { name: 'OFFLINE // CONNECTION REQUIRED' }),
          `android offline ${route}`
        ).toBeVisible();
      }

      // Navigate offline to /scanner, restore connection, verify status pill updates, and Retry reloads /scanner
      await page.goto(`${BASE_URL}/scanner`, { waitUntil: 'domcontentloaded' });
      await expect(
        page.getByRole('heading', { name: 'OFFLINE // CONNECTION REQUIRED' })
      ).toBeVisible();

      await context.setOffline(false);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));
      await expect(page.locator('#offline-status-text')).toContainText('CONNECTION RESTORED');

      await Promise.all([
        page.waitForNavigation({ waitUntil: 'load' }),
        page.getByRole('button', { name: 'Retry Connection' }).click(),
      ]);
      await expect(page.getByTestId('trench-scanner-card')).toBeVisible();
    } finally {
      await context.close();
      fs.rmSync(profileDir, { recursive: true, force: true });
    }
  });

  test('Standalone display-mode emulation (desktop & iOS Safari) syncs data-display-mode, viewport-fit=cover, and safe layout', async ({
    browser,
  }) => {
    for (const scenario of [
      {
        name: 'desktop-standalone',
        viewport: { width: 1280, height: 800 },
        matchStandalone: true,
        iosStandalone: false,
      },
      {
        name: 'ios-safari-standalone',
        viewport: { width: 390, height: 844 },
        matchStandalone: false,
        iosStandalone: true,
      },
    ] as const) {
      const context = await browser.newContext({ viewport: scenario.viewport });
      const page = await context.newPage();

      await page.addInitScript(
        ({ matchStandalone, iosStandalone }) => {
          if (matchStandalone) {
            const orig = window.matchMedia.bind(window);
            window.matchMedia = (q: string) => {
              if (q === '(display-mode: standalone)') {
                return {
                  matches: true,
                  media: q,
                  onchange: null,
                  addListener: () => {},
                  removeListener: () => {},
                  addEventListener: () => {},
                  removeEventListener: () => {},
                  dispatchEvent: () => false,
                } as MediaQueryList;
              }
              return orig(q);
            };
          }
          if (iosStandalone) {
            Object.defineProperty(navigator, 'standalone', {
              configurable: true,
              get: () => true,
            });
          }
        },
        {
          matchStandalone: scenario.matchStandalone,
          iosStandalone: scenario.iosStandalone,
        }
      );

      try {
        for (const route of ['/', '/ledger', '/scanner']) {
          await page.goto(`${BASE_URL}${route}`, { waitUntil: 'networkidle' });
          await page.waitForFunction(
            () => document.documentElement.dataset.displayMode === 'standalone',
            undefined,
            { timeout: 10_000 }
          );
          const info = await page.evaluate(() => ({
            displayMode: document.documentElement.dataset.displayMode ?? null,
            viewportMeta:
              document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
            overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
            hasInstallBanner: /add to home screen|install app/i.test(document.body.innerText),
          }));

          expect(info.displayMode, `${scenario.name} ${route} data-display-mode`).toBe(
            'standalone'
          );
          expect(info.viewportMeta, `${scenario.name} ${route} viewport-fit=cover`).toContain(
            'viewport-fit=cover'
          );
          expect(info.overflowX, `${scenario.name} ${route} zero overflow`).toBe(false);
          expect(info.hasInstallBanner, `${scenario.name} ${route} no forced banner`).toBe(false);
        }

        // Also check /offline.html includes viewport-fit=cover and zero overflow
        await page.goto(`${BASE_URL}/offline.html`, { waitUntil: 'load' });
        const offlineInfo = await page.evaluate(() => ({
          viewportMeta:
            document.querySelector('meta[name="viewport"]')?.getAttribute('content') ?? '',
          overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        }));
        expect(offlineInfo.viewportMeta).toContain('viewport-fit=cover');
        expect(offlineInfo.overflowX).toBe(false);
      } finally {
        await context.close();
      }
    }
  });
});
