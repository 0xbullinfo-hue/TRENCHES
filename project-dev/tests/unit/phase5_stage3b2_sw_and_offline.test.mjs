import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'https://trenchlabshq.xyz/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const {
  ServiceWorkerRegistrar,
  isPublicUpdateSurface,
  isLocalDevelopmentHost,
  registerTrenchLabsServiceWorker,
  activateWaitingServiceWorker,
  resetServiceWorkerRegistrationForTests,
  SW_PATH,
  SW_SCOPE,
  SW_SKIP_WAITING_MESSAGE,
} = await import('../../src/components/pwa/ServiceWorkerRegistrar.tsx');

const ROOT = path.resolve(process.cwd());

function createSwHarness(origin = 'https://trenchlabshq.xyz') {
  const store = new Map();
  const listeners = new Map();
  let skipWaitingCalled = false;
  let claimCalled = false;
  let unregisterCalled = false;
  const parsedOrigin = new URL(origin);

  const ensureCache = (name) => {
    if (!store.has(name)) {
      store.set(name, new Map());
    }
    const entries = store.get(name);
    return {
      async put(key, res) {
        const keyStr = typeof key === 'string' ? key : key.url;
        entries.set(keyStr, res);
      },
      async match(key) {
        const keyStr = typeof key === 'string' ? key : key.url;
        return entries.get(keyStr);
      },
      async keys() {
        return Array.from(entries.keys()).map((u) => ({ url: u }));
      },
      async delete(key) {
        const keyStr = typeof key === 'string' ? key : key.url;
        return entries.delete(keyStr);
      },
    };
  };

  const cachesMock = {
    async open(name) {
      return ensureCache(name);
    },
    async keys() {
      return Array.from(store.keys());
    },
    async delete(name) {
      return store.delete(name);
    },
  };

  let fetchImpl = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    return {
      ok: true,
      status: 200,
      type: 'basic',
      url,
      headers: new Headers({ 'content-type': 'application/javascript', 'cache-control': 'public, max-age=31536000, immutable' }),
      clone() {
        return this;
      },
    };
  };

  const swGlobal = {
    location: { origin: parsedOrigin.origin, hostname: parsedOrigin.hostname },
    caches: cachesMock,
    URL,
    Request,
    Response,
    Headers,
    fetch: (req) => fetchImpl(req),
    clients: {
      async claim() {
        claimCalled = true;
      },
    },
    registration: {
      async unregister() {
        unregisterCalled = true;
        return true;
      },
    },
    skipWaiting() {
      skipWaitingCalled = true;
      return Promise.resolve();
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
  };
  swGlobal.self = swGlobal;

  const swSource = fs.readFileSync(path.join(ROOT, 'public', 'sw.js'), 'utf8');
  vm.runInNewContext(swSource, swGlobal, { filename: 'public/sw.js' });

  async function dispatchLifecycle(type, extra = {}) {
    const promises = [];
    const event = {
      ...extra,
      waitUntil(p) {
        promises.push(Promise.resolve(p));
      },
    };
    for (const fn of listeners.get(type) || []) {
      fn(event);
    }
    await Promise.all(promises);
  }

  function dispatchFetch(url, { method = 'GET', mode = 'cors', destination = '', headers = {} } = {}) {
    let respondedWith = null;
    const req = {
      url,
      method,
      mode,
      destination,
      headers: new Headers(headers),
    };
    const event = {
      request: req,
      respondWith(p) {
        respondedWith = Promise.resolve(p);
      },
    };
    for (const fn of listeners.get('fetch') || []) {
      fn(event);
    }
    return {
      intercepted: respondedWith !== null,
      responsePromise: respondedWith,
    };
  }

  return {
    store,
    setFetchImpl(fn) {
      fetchImpl = fn;
    },
    getSkipWaitingCalled: () => skipWaitingCalled,
    getClaimCalled: () => claimCalled,
    getUnregisterCalled: () => unregisterCalled,
    dispatchLifecycle,
    dispatchFetch,
  };
}

test('Phase 5 Stage 3B-2 [1/6]: public/offline.html uses Graphite x Mint identity, zero external fonts, and clear retry UX', () => {
  const html = fs.readFileSync(path.join(ROOT, 'public', 'offline.html'), 'utf8');

  assert.match(html, /#0E0E10/);
  assert.match(html, /#4BE5A8/);
  assert.ok(html.includes('OFFLINE // CONNECTION REQUIRED'));
  assert.ok(html.includes('Retry Connection'));
  assert.ok(html.includes('window.location.reload()'));
  assert.equal(html.includes('fonts.googleapis.com'), false);
  assert.equal(html.includes('https://'), false, 'offline.html must not require external URLs');
  assert.equal(html.includes('wallet'), false, 'offline.html must contain zero wallet/user state');
});

test('Phase 5 Stage 3B-2 [2/6]: SW install precaches offline fallback & essential icons without skipWaiting, and cleans only obsolete trenchlabs-* caches on activate', async () => {
  const h = createSwHarness();

  // Seed unrelated cache + obsolete app cache + current cache
  h.store.set('unrelated-browser-cache-v9', new Map([['/foo', { ok: true }]]));
  h.store.set('trenchlabs-static-v1', new Map([['/old.js', { ok: true }]]));
  h.store.set('trenchlabs-offline-v0', new Map([['/offline.html', { ok: true }]]));

  // Make one non-critical icon fail during precache to prove graceful handling
  h.setFetchImpl(async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    if (url.endsWith('/favicon.ico')) {
      throw new Error('transient icon error');
    }
    return {
      ok: true,
      status: 200,
      type: 'basic',
      url,
      headers: new Headers({ 'content-type': 'text/html' }),
      clone() {
        return this;
      },
    };
  });

  await h.dispatchLifecycle('install');
  assert.equal(h.getSkipWaitingCalled(), false, 'Install must never call skipWaiting() automatically');

  assert.ok(h.store.has('trenchlabs-offline-v1'));
  assert.ok(h.store.get('trenchlabs-offline-v1').has('/offline.html'));
  assert.ok(h.store.get('trenchlabs-static-v2').has('/icons/icon-192.png'));
  assert.ok(h.store.get('trenchlabs-static-v2').has('/icons/icon-512.png'));

  await h.dispatchLifecycle('activate');
  assert.equal(h.getClaimCalled(), true);
  assert.equal(h.store.has('trenchlabs-static-v1'), false, 'Obsolete trenchlabs-static-v1 deleted');
  assert.equal(h.store.has('trenchlabs-offline-v0'), false, 'Obsolete trenchlabs-offline-v0 deleted');
  assert.equal(h.store.has('unrelated-browser-cache-v9'), true, 'Unrelated caches remain untouched');
  assert.equal(h.store.has('trenchlabs-static-v2'), true);
  assert.equal(h.store.has('trenchlabs-offline-v1'), true);

  await h.dispatchLifecycle('message', { data: { type: 'OTHER_MESSAGE' } });
  assert.equal(h.getSkipWaitingCalled(), false);
  await h.dispatchLifecycle('message', { data: SW_SKIP_WAITING_MESSAGE });
  assert.equal(h.getSkipWaitingCalled(), true);
});

test('Phase 5 Stage 3B-2 [3/6]: SW strictly bypasses APIs, RSC, analytics, private fetches, non-GET, cross-origin & unknown paths', async () => {
  const h = createSwHarness();
  await h.dispatchLifecycle('install');

  const bypassCases = [
    ['https://trenchlabshq.xyz/api/alphas', { method: 'GET' }],
    ['https://trenchlabshq.xyz/api/ledger', { method: 'GET' }],
    ['https://trenchlabshq.xyz/api/auth/session', { method: 'GET' }],
    ['https://trenchlabshq.xyz/api/verification/session', { method: 'POST' }],
    ['https://trenchlabshq.xyz/api/favorites', { method: 'GET' }],
    ['https://trenchlabshq.xyz/api/telegram/webhook', { method: 'POST' }],
    ['https://trenchlabshq.xyz/_vercel/insights/script.js', { method: 'GET' }],
    ['https://trenchlabshq.xyz/_vercel/insights/view', { method: 'POST' }],
    ['https://trenchlabshq.xyz/_next/image?url=%2Fimages%2Fbrand%2Fbanners%2Fhero-desktop.webp', { method: 'GET' }],
    ['https://trenchlabshq.xyz/sw.js', { method: 'GET' }],
    ['https://trenchlabshq.xyz/manifest.webmanifest', { method: 'GET' }],
    ['https://trenchlabshq.xyz/dashboard?_rsc=xyz', { method: 'GET' }],
    ['https://trenchlabshq.xyz/ledger?_rsc=123', { method: 'GET' }],
    ['https://trenchlabshq.xyz/ledger', { method: 'GET', headers: { accept: 'text/x-component' } }],
    ['https://trenchlabshq.xyz/dashboard', { method: 'GET', headers: { rsc: '1' } }],
    ['https://trenchlabshq.xyz/dashboard/stake', { method: 'GET', mode: 'cors' }],
    ['https://trenchlabshq.xyz/admin/ledger', { method: 'GET', mode: 'cors' }],
    ['https://trenchlabshq.xyz/unknown-resource', { method: 'GET', mode: 'cors' }],
    ['https://trenchlabshq.xyz/icons/icon-192.png', { method: 'POST' }],
    ['https://api.jup.ag/price/v2', { method: 'GET' }],
  ];

  for (const [url, opts] of bypassCases) {
    const res = h.dispatchFetch(url, opts);
    assert.equal(res.intercepted, false, `Must bypass & fail closed for ${opts.method || 'GET'} ${url}`);
  }
});

test('Phase 5 Stage 3B-2 [4/6]: SW caches only valid basic static assets and never caches HTML or opaque/no-store responses', async () => {
  const h = createSwHarness();
  await h.dispatchLifecycle('install');

  // 1. Valid immutable /_next/static asset gets cached
  let fetchCount = 0;
  h.setFetchImpl(async () => {
    fetchCount += 1;
    return {
      ok: true,
      status: 200,
      type: 'basic',
      headers: new Headers({ 'content-type': 'application/javascript', 'cache-control': 'public, max-age=31536000, immutable' }),
      clone() {
        return this;
      },
    };
  });

  const staticUrl = 'https://trenchlabshq.xyz/_next/static/chunks/main-app.js';
  const firstStatic = h.dispatchFetch(staticUrl);
  assert.equal(firstStatic.intercepted, true);
  await firstStatic.responsePromise;
  assert.equal(fetchCount, 1);

  const secondStatic = h.dispatchFetch(staticUrl);
  await secondStatic.responsePromise;
  assert.equal(fetchCount, 1, 'Second request must serve cache-first');
  assert.ok(h.store.get('trenchlabs-static-v2').has(staticUrl));

  // 2. Opaque or no-store static asset is NOT cached
  h.setFetchImpl(async () => ({
    ok: true,
    status: 200,
    type: 'basic',
    headers: new Headers({ 'content-type': 'image/webp', 'cache-control': 'no-store' }),
    clone() {
      return this;
    },
  }));
  const heroReq = h.dispatchFetch('https://trenchlabshq.xyz/images/brand/banners/hero-desktop.webp');
  await heroReq.responsePromise;
  assert.equal(
    h.store.get('trenchlabs-static-v2').has('https://trenchlabshq.xyz/images/brand/banners/hero-desktop.webp'),
    false,
    'no-store responses must never be cached'
  );

  // 2b. Mutable approved brand images use network-first online and fall back to cache offline
  let brandVersion = 'v1';
  h.setFetchImpl(async () => ({
    ok: true,
    status: 200,
    type: 'basic',
    bodyText: `BRAND_${brandVersion}`,
    headers: new Headers({ 'content-type': 'image/webp', 'cache-control': 'public, max-age=0' }),
    clone() {
      return this;
    },
  }));
  const gregUrl = 'https://trenchlabshq.xyz/images/brand/greg/greg-hero.webp';
  const brandFirst = await h.dispatchFetch(gregUrl).responsePromise;
  assert.equal(brandFirst.bodyText, 'BRAND_v1');
  brandVersion = 'v2';
  const brandSecond = await h.dispatchFetch(gregUrl).responsePromise;
  assert.equal(brandSecond.bodyText, 'BRAND_v2', 'Updated brand images must bypass stale cache while online');
  h.setFetchImpl(async () => {
    throw new TypeError('Offline');
  });
  const brandOffline = await h.dispatchFetch(gregUrl).responsePromise;
  assert.equal(brandOffline.bodyText, 'BRAND_v2', 'Offline brand image request falls back to latest cache');

  // 3. Navigation requests return live online response without persisting HTML, and serve offline.html offline
  h.setFetchImpl(async (req) => ({
    ok: true,
    status: 200,
    type: 'basic',
    bodyText: `LIVE:${req.url}`,
    headers: new Headers({ 'content-type': 'text/html' }),
    clone() {
      return this;
    },
  }));

  for (const navPath of ['/', '/ledger', '/dashboard', '/admin/ledger']) {
    const navUrl = `https://trenchlabshq.xyz${navPath}`;
    const onlineNav = h.dispatchFetch(navUrl, { mode: 'navigate', destination: 'document' });
    assert.equal(onlineNav.intercepted, true);
    const liveRes = await onlineNav.responsePromise;
    assert.equal(liveRes.bodyText, `LIVE:${navUrl}`);
    assert.equal(h.store.get('trenchlabs-static-v2').has(navUrl), false, `Must not cache HTML for ${navPath}`);
    assert.equal(h.store.get('trenchlabs-offline-v1').has(navUrl), false);
  }

  h.setFetchImpl(async () => {
    throw new TypeError('Failed to fetch');
  });

  for (const navPath of ['/', '/ledger', '/dashboard', '/admin/ledger']) {
    const navUrl = `https://trenchlabshq.xyz${navPath}`;
    const offlineNav = h.dispatchFetch(navUrl, { mode: 'navigate', destination: 'document' });
    const offlineRes = await offlineNav.responsePromise;
    if (offlineRes?.bodyText) assert.ok(offlineRes.bodyText || offlineRes.url);
    assert.equal(offlineRes.url, 'https://trenchlabshq.xyz/offline.html');
  }
});

test('Phase 5 Stage 3B-2 [5/6]: ServiceWorkerRegistrar registers once with scope / & updateViaCache none, and handles unsupported/error envs', async () => {
  assert.equal(isPublicUpdateSurface('/'), true);
  assert.equal(isPublicUpdateSurface('/ledger'), true);
  assert.equal(isPublicUpdateSurface('/dashboard'), false);
  assert.equal(isPublicUpdateSurface('/dashboard/stake'), false);
  assert.equal(isPublicUpdateSurface('/admin/ledger'), false);
  assert.equal(isPublicUpdateSurface(null), false);

  const calls = [];
  const fakeReg = { waiting: null, installing: null, addEventListener() {}, removeEventListener() {} };

  const prevSw = globalThis.navigator?.serviceWorker;
  const prevSecure = globalThis.window.isSecureContext;

  try {
    // 1. Insecure context skips cleanly
    resetServiceWorkerRegistrationForTests();
    globalThis.window.isSecureContext = false;
    Object.defineProperty(globalThis.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: async (...args) => {
          calls.push(args);
          return fakeReg;
        },
        addEventListener() {},
        removeEventListener() {},
      },
    });
    assert.equal(await registerTrenchLabsServiceWorker(), null);
    assert.equal(calls.length, 0);

    // 2. Secure context registers once with exact root scope & updateViaCache: none
    globalThis.window.isSecureContext = true;
    await Promise.all([registerTrenchLabsServiceWorker(), registerTrenchLabsServiceWorker()]);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], [SW_PATH, { scope: SW_SCOPE, updateViaCache: 'none' }]);

    // 3. Rejection fails safely without throwing
    resetServiceWorkerRegistrationForTests();
    globalThis.navigator.serviceWorker.register = async () => {
      throw new Error('SW blocked');
    };
    assert.equal(await registerTrenchLabsServiceWorker(), null);
  } finally {
    resetServiceWorkerRegistrationForTests();
    globalThis.window.isSecureContext = prevSecure;
    if (prevSw === undefined) delete globalThis.navigator.serviceWorker;
    else {
      Object.defineProperty(globalThis.navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  }
});

test('Phase 5 Stage 3B-2 [6/6]: Update UI defers on /dashboard, renders cleanly on /, posts SKIP_WAITING without auto-reload, and root layout mounts registrar', async () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'layout.tsx'), 'utf8');
  assert.match(layoutSrc, /<ServiceWorkerRegistrar\s*\/>/);

  const hooksCtx = await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js');
  const PathCtx = hooksCtx.PathnameContext;

  const posted = [];
  const waitingListeners = new Map();
  const fakeWaiting = {
    state: 'installed',
    postMessage(msg) {
      posted.push(msg);
    },
    addEventListener(type, fn) {
      waitingListeners.set(type, fn);
    },
    removeEventListener(type) {
      waitingListeners.delete(type);
    },
  };

  let reloadCount = 0;
  const prevSw = globalThis.navigator?.serviceWorker;
  const prevSecure = globalThis.window.isSecureContext;
  const prevReload = globalThis.window.location.reload;

  resetServiceWorkerRegistrationForTests();
  globalThis.window.isSecureContext = true;
  globalThis.window.location.reload = () => {
    reloadCount += 1;
  };
  Object.defineProperty(globalThis.navigator, 'serviceWorker', {
    configurable: true,
    value: {
      controller: { state: 'activated' },
      async register() {
        return {
          waiting: fakeWaiting,
          installing: null,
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
    // On private /dashboard route: banner stays hidden
    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(PathCtx.Provider, { value: '/dashboard' }, React.createElement(ServiceWorkerRegistrar))
      );
    });
    await act(async () => new Promise((r) => setTimeout(r, 25)));
    assert.equal(container.querySelector('[data-testid="pwa-apply-update"]'), null, 'Update banner must be deferred on /dashboard');

    // Moving to public / surfaces the waiting update UI
    await act(async () => {
      root.render(
        React.createElement(PathCtx.Provider, { value: '/' }, React.createElement(ServiceWorkerRegistrar))
      );
    });
    const btn = container.querySelector('[data-testid="pwa-apply-update"]');
    assert.ok(btn, 'Public / surface must render accessible Apply update button');

    await act(async () => {
      btn.click();
    });
    assert.deepEqual(posted, [SW_SKIP_WAITING_MESSAGE]);
    assert.equal(reloadCount, 0, 'Clicking Apply update must not auto-reload page');

    // Simulated activation transitions to non-auto-reloading activated state
    fakeWaiting.state = 'activated';
    await act(async () => {
      waitingListeners.get('statechange')?.();
    });
    assert.equal(reloadCount, 0, 'Activation must never auto-reload');
    assert.ok(container.querySelector('[data-testid="pwa-reload-after-update"]'));
  } finally {
    resetServiceWorkerRegistrationForTests();
    await act(async () => {
      root?.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
    globalThis.window.isSecureContext = prevSecure;
    globalThis.window.location.reload = prevReload;
    if (prevSw === undefined) delete globalThis.navigator.serviceWorker;
    else {
      Object.defineProperty(globalThis.navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  }

  // Also sanity-check pure helper rejection
  assert.equal(activateWaitingServiceWorker(null), false);
});

test('Phase 5 Stage 3B-2 [7/7]: Local development origins bypass SW interception, clear stale caches, and unregister stale registrations', async () => {
  assert.equal(isLocalDevelopmentHost('localhost'), true);
  assert.equal(isLocalDevelopmentHost('127.0.0.1'), true);
  assert.equal(isLocalDevelopmentHost('trenchlabshq.xyz'), false);

  const h = createSwHarness('http://localhost:3009');
  h.store.set('trenchlabs-static-v1', new Map([['/images/brand/greg/greg-hero.webp', { ok: true }]]));
  await h.dispatchLifecycle('install');
  assert.equal(h.getSkipWaitingCalled(), true, 'Local dev SW skips waiting immediately to replace stale cache');
  await h.dispatchLifecycle('activate');
  assert.equal(h.store.has('trenchlabs-static-v1'), false, 'Local dev SW clears stale caches on activate');
  assert.equal(h.getUnregisterCalled(), true, 'Local dev SW self-unregisters');

  const fetched = h.dispatchFetch('http://localhost:3009/images/brand/greg/greg-hero.webp');
  assert.equal(fetched.intercepted, false, 'Local dev SW must not intercept static assets');

  // Registrar cleans up registrations & caches on localhost instead of registering
  let unregistered = 0;
  const deletedCaches = [];
  const prevSw = globalThis.navigator?.serviceWorker;
  const prevCaches = globalThis.window.caches;
  const prevHref = globalThis.window.location.href;
  const origHostname = Object.getOwnPropertyDescriptor(globalThis.window.location, 'hostname');
  let regCalls = 0;

  try {
    resetServiceWorkerRegistrationForTests();
    Object.defineProperty(globalThis.window.location, 'hostname', {
      configurable: true,
      value: 'localhost',
    });
    Object.defineProperty(globalThis.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        async register() {
          regCalls += 1;
          return null;
        },
        async getRegistrations() {
          return [{ unregister: async () => { unregistered += 1; return true; } }];
        },
      },
    });
    globalThis.window.caches = {
      async keys() {
        return ['trenchlabs-static-v1', 'unrelated-v1'];
      },
      async delete(name) {
        deletedCaches.push(name);
        return true;
      },
    };
    globalThis.window.isSecureContext = true;

    assert.equal(await registerTrenchLabsServiceWorker(), null);
    assert.equal(regCalls, 0);
    assert.equal(unregistered, 1);
    assert.deepEqual(deletedCaches, ['trenchlabs-static-v1']);
  } finally {
    resetServiceWorkerRegistrationForTests();
    globalThis.window.caches = prevCaches;
    if (origHostname) {
      Object.defineProperty(globalThis.window.location, 'hostname', origHostname);
    } else {
      delete globalThis.window.location.hostname;
    }
    if (prevHref) void prevHref;
    if (prevSw === undefined) delete globalThis.navigator.serviceWorker;
    else {
      Object.defineProperty(globalThis.navigator, 'serviceWorker', { configurable: true, value: prevSw });
    }
  }
});
