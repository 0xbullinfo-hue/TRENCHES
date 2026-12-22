import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'https://trenchlabshq.xyz/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const {
  detectInstallPlatform,
  isStandaloneDisplayMode,
  subscribeStandaloneDisplayMode,
  syncStandaloneDisplayAttribute,
} = await import('../../src/lib/pwa/install-state.ts');

const {
  ServiceWorkerRegistrar,
  isPublicUpdateSurface,
  resetServiceWorkerRegistrationForTests,
  SW_UPDATE_CHECK_MIN_INTERVAL_MS,
} = await import('../../src/components/pwa/ServiceWorkerRegistrar.tsx');

const ROOT = path.resolve(process.cwd());

test('Phase 5 Stage 3B-3 [1/5]: Manifest includes stable id: "/" alongside all accepted metadata and icons', async () => {
  const manifestMod = await import('../../src/app/manifest.ts');
  const manifest = manifestMod.default();

  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#0E0E10');
  assert.equal(manifest.theme_color, '#0E0E10');
  assert.equal(manifest.icons.length, 4);
});

test('Phase 5 Stage 3B-3 [2/5]: Cross-platform install-state helpers detect desktop, Android, iOS, iPadOS, and standalone modes', () => {
  const makeWin = (matchingQueries = [], useLegacy = false) => {
    const listeners = new Map();
    const matchMedia = (query) => {
      const mql = {
        matches: matchingQueries.includes(query),
        media: query,
        addEventListener: useLegacy
          ? undefined
          : (_type, fn) => listeners.set(query, fn),
        removeEventListener: useLegacy
          ? undefined
          : (_type) => listeners.delete(query),
        addListener: (fn) => listeners.set(query, fn),
        removeListener: () => listeners.delete(query),
      };
      return mql;
    };
    return {
      matchMedia,
      trigger(query) {
        listeners.get(query)?.();
      },
    };
  };

  // Platform detection
  assert.equal(
    detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    }),
    'ios_safari'
  );
  // iPadOS desktop-class UA
  assert.equal(
    detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
      maxTouchPoints: 5,
    }),
    'ios_safari'
  );
  // iOS Chrome must NOT be misclassified as Safari Add to Home Screen
  assert.equal(
    detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
    }),
    'other'
  );
  // Android Chrome
  assert.equal(
    detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      maxTouchPoints: 5,
    }),
    'android_chromium'
  );
  // Desktop Chrome & Edge
  assert.equal(
    detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
    }),
    'desktop_chromium'
  );
  assert.equal(
    detectInstallPlatform({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      maxTouchPoints: 0,
    }),
    'desktop_chromium'
  );

  // Standalone display-mode detection
  assert.equal(isStandaloneDisplayMode(makeWin([]), {}), false);
  assert.equal(isStandaloneDisplayMode(makeWin(['(display-mode: standalone)']), {}), true);
  assert.equal(isStandaloneDisplayMode(makeWin(['(display-mode: window-controls-overlay)']), {}), true);
  assert.equal(isStandaloneDisplayMode(makeWin([]), { standalone: true }), true);

  // DOM attribute sync
  const fakeDoc = { documentElement: { dataset: {} } };
  assert.equal(
    syncStandaloneDisplayAttribute(fakeDoc, makeWin(['(display-mode: standalone)']), {}),
    'standalone'
  );
  assert.equal(fakeDoc.documentElement.dataset.displayMode, 'standalone');
  assert.equal(syncStandaloneDisplayAttribute(fakeDoc, makeWin([]), {}), 'browser');
  assert.equal(fakeDoc.documentElement.dataset.displayMode, 'browser');

  // Legacy Safari addListener subscription fallback
  const legacyWin = makeWin([], true);
  const events = [];
  const unsub = subscribeStandaloneDisplayMode((m) => events.push(m), legacyWin, { standalone: true });
  legacyWin.trigger('(display-mode: standalone)');
  assert.deepEqual(events, ['standalone']);
  unsub();
});

test('Phase 5 Stage 3B-3 [3/5]: Public update surfaces include /scanner and exclude private dashboard/admin routes', () => {
  assert.equal(isPublicUpdateSurface('/'), true);
  assert.equal(isPublicUpdateSurface('/ledger'), true);
  assert.equal(isPublicUpdateSurface('/scanner'), true);
  assert.equal(isPublicUpdateSurface('/dashboard'), false);
  assert.equal(isPublicUpdateSurface('/dashboard/stake'), false);
  assert.equal(isPublicUpdateSurface('/admin/ledger'), false);
  assert.equal(isPublicUpdateSurface(null), false);
});

test('Phase 5 Stage 3B-3 [4/5]: ServiceWorkerRegistrar handles redundant waiting worker & throttled visibilitychange update checks', async () => {
  const hooksCtx = await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js');
  const PathCtx = hooksCtx.PathnameContext;

  const waitingListeners = new Map();
  let updateCalls = 0;
  const fakeWaiting = {
    state: 'installed',
    postMessage() {},
    addEventListener(type, fn) {
      waitingListeners.set(type, fn);
    },
    removeEventListener(type) {
      waitingListeners.delete(type);
    },
  };

  const origNow = Date.now;
  let nowMs = 1_000_000;
  Date.now = () => nowMs;

  const prevSw = globalThis.navigator?.serviceWorker;
  const prevSecure = globalThis.window.isSecureContext;
  const prevVis = Object.getOwnPropertyDescriptor(dom.document, 'visibilityState');

  let visState = 'visible';
  Object.defineProperty(dom.document, 'visibilityState', {
    configurable: true,
    get: () => visState,
  });

  resetServiceWorkerRegistrationForTests();
  globalThis.window.isSecureContext = true;
  Object.defineProperty(globalThis.navigator, 'serviceWorker', {
    configurable: true,
    value: {
      controller: { state: 'activated' },
      async register() {
        return {
          waiting: fakeWaiting,
          installing: null,
          async update() {
            updateCalls += 1;
          },
          addEventListener() {},
          removeEventListener() {},
        };
      },
      addEventListener() {},
      removeEventListener() {},
    },
  });

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  try {
    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(PathCtx.Provider, { value: '/scanner' }, React.createElement(ServiceWorkerRegistrar))
      );
    });
    await act(async () => new Promise((r) => setTimeout(r, 20)));

    // 1. Update banner renders on /scanner
    const applyBtn = container.querySelector('[data-testid="pwa-apply-update"]');
    assert.ok(applyBtn, 'Public /scanner surface must display waiting update button');

    // 2. Clicking Apply when worker becomes redundant clears banner instead of sticking in activating
    await act(async () => {
      applyBtn.click();
    });
    fakeWaiting.state = 'redundant';
    await act(async () => {
      waitingListeners.get('statechange')?.();
    });
    assert.equal(container.querySelector('[data-testid="pwa-apply-update"]'), null);
    assert.equal(container.querySelector('[data-testid="pwa-reload-after-update"]'), null);

    // 3. Throttled foreground visibilitychange update check
    visState = 'visible';
    await act(async () => {
      dom.document.dispatchEvent(new dom.window.Event('visibilitychange'));
    });
    assert.equal(updateCalls, 0, 'Must throttle update() within 30 min interval');

    nowMs += SW_UPDATE_CHECK_MIN_INTERVAL_MS + 1;
    await act(async () => {
      dom.document.dispatchEvent(new dom.window.Event('visibilitychange'));
    });
    assert.equal(updateCalls, 1, 'Must invoke reg.update() after throttle interval elapses');
  } finally {
    Date.now = origNow;
    resetServiceWorkerRegistrationForTests();
    await act(async () => {
      root?.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
    globalThis.window.isSecureContext = prevSecure;
    if (prevVis) Object.defineProperty(dom.document, 'visibilityState', prevVis);
    if (prevSw === undefined) delete globalThis.navigator.serviceWorker;
    else {
      Object.defineProperty(globalThis.navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  }
});

test('Phase 5 Stage 3B-3 [5/5]: Viewport fit, safe-area insets, and offline online-status recovery markup are present', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'layout.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'globals.css'), 'utf8');
  const pubHeader = fs.readFileSync(path.join(ROOT, 'src', 'components', 'PublicHeader.tsx'), 'utf8');
  const termHeader = fs.readFileSync(path.join(ROOT, 'src', 'components', 'TerminalHeader.tsx'), 'utf8');
  const offlineHtml = fs.readFileSync(path.join(ROOT, 'public', 'offline.html'), 'utf8');

  assert.match(layoutSrc, /viewportFit:\s*['"]cover['"]/);
  assert.match(cssSrc, /env\(safe-area-inset-bottom/);
  assert.match(cssSrc, /@media\s*\(display-mode:\s*standalone\)/);
  assert.match(pubHeader, /env\(safe-area-inset-top/);
  assert.match(pubHeader, /env\(safe-area-inset-bottom/);
  assert.match(termHeader, /env\(safe-area-inset-top/);
  assert.match(offlineHtml, /viewport-fit=cover/);
  assert.match(offlineHtml, /env\(safe-area-inset-top/);
  assert.match(offlineHtml, /env\(safe-area-inset-bottom/);
  assert.match(offlineHtml, /CONNECTION RESTORED/);
  assert.equal(offlineHtml.includes('https://'), false);
});
