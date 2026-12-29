/**
 * TRENCHLABS Custom Service Worker (Phase 5 Stage 3B-2)
 * Dependency-free, fail-closed static & offline fallback service worker.
 *
 * Security & privacy invariants:
 * - Never calls skipWaiting() during install; updates activate only on explicit user message.
 * - Never caches HTML documents, RSC payloads, /api/*, /_vercel/*, /_next/image,
 *   /dashboard/*, /admin/*, non-GET requests, cross-origin responses, or opaque responses.
 * - Only explicitly allowlisted static assets and /offline.html enter Cache Storage.
 */

const CACHE_PREFIX = 'trenchlabs-';
const STATIC_CACHE = 'trenchlabs-static-v2';
const OFFLINE_CACHE = 'trenchlabs-offline-v1';
const OFFLINE_URL = '/offline.html';
const MAX_STATIC_ENTRIES = 120;

function isLocalDevelopmentOrigin() {
  try {
    const host = (self.location && self.location.hostname ? self.location.hostname : '').toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}

const PRECACHE_STATIC_URLS = Object.freeze([
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/favicon.ico',
]);

const APPROVED_EXACT_STATIC_PATHS = new Set([
  '/favicon.ico',
  '/favicon.png',
  '/icon.png',
  '/apple-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512-maskable.png',
  '/images/brand/banners/hero-desktop.webp',
  '/images/brand/mobile/hero-mobile.webp',
  '/images/brand/greg/greg-hero.webp',
  '/images/brand/greg/greg-portrait.webp',
  '/images/brand/the-rock-climb.webp',
  '/images/brand/experiments/exp01-sealed.webp',
  '/images/brand/expedition/expedition-summit.webp',
  '/images/brand/panels/01-grind.webp',
  '/images/brand/panels/02-mindset.webp',
  '/images/brand/panels/03-mission.webp',
  '/images/brand/panels/04-vibe.webp',
  '/images/brand/stickers/01-wagmi.webp',
  '/images/brand/stickers/02-climbed.webp',
  '/images/brand/stickers/03-trench.webp',
  '/images/brand/stickers/04-we-climb.webp',
  '/images/brand/stickers/05-check.webp',
  '/images/brand/stickers/06-gm-grind.webp',
  '/images/brand/stickers/07-hodl.webp',
  '/images/brand/stickers/08-position.webp',
  '/images/brand/stickers/09-dyor.webp',
  '/images/brand/stickers/10-buy-dip.webp',
  '/images/brand/stickers/11-not-today.webp',
  '/images/brand/stickers/12-diamond.webp',
  '/images/brand/stickers/13-early.webp',
  '/images/brand/stickers/14-sleep.webp',
  '/images/brand/stickers/15-copium.webp',
  '/images/brand/stickers/16-conviction.webp',
  '/images/brand/stickers/17-pip-dreams.webp',
  '/images/brand/stickers/18-herd-blink.webp',
  '/images/brand/stickers/19-dev-did.webp',
  '/images/brand/stickers/20-up-only.webp',
  '/images/brand/stickers/21-fade-noise.webp',
  '/images/brand/stickers/22-sealed.webp',
  '/images/brand/stickers/23-ngmi.webp',
  '/images/brand/stickers/24-comfy-chart.webp',
  '/images/brand/stickers/25-contract-ok.webp',
  '/images/brand/stickers/26-wen-moon.webp',
  '/images/brand/stickers/27-red-candle.webp',
  '/images/brand/stickers/28-send-it.webp',
  '/images/brand/stickers/29-no-leaks.webp',
  '/images/brand/stickers/30-built-diff.webp',
  '/images/brand/stickers/31-first-coffee.webp',
  '/images/brand/stickers/32-one-herd.webp',
]);

const ALLOWED_STATIC_EXTENSIONS = /\.(?:js|css|woff2|woff|ttf|svg|png|jpg|jpeg|webp|ico)$/i;

function isPrivateOrDynamicPrefix(pathname) {
  return (
    pathname === '/api' ||
    pathname.startsWith('/api/') ||
    pathname === '/_vercel' ||
    pathname.startsWith('/_vercel/') ||
    pathname === '/_next/image' ||
    pathname.startsWith('/_next/image/') ||
    pathname === '/dashboard' ||
    pathname.startsWith('/dashboard/') ||
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/sw.js' ||
    pathname === '/manifest.webmanifest'
  );
}

function isRscOrRouterPayload(url, request) {
  if (url.searchParams.has('_rsc')) return true;
  const accept = (request.headers.get('accept') || '').toLowerCase();
  if (accept.includes('text/x-component')) return true;
  if (
    request.headers.has('rsc') ||
    request.headers.has('next-router-state-tree') ||
    request.headers.has('next-router-prefetch')
  ) {
    return true;
  }
  return false;
}

function isApprovedStaticAsset(url, request) {
  if (url.origin !== self.location.origin) return false;
  if (isPrivateOrDynamicPrefix(url.pathname)) return false;
  if (isRscOrRouterPayload(url, request)) return false;
  if (request.mode === 'navigate') return false;

  if (APPROVED_EXACT_STATIC_PATHS.has(url.pathname)) {
    return true;
  }

  if (
    url.pathname.startsWith('/_next/static/') &&
    ALLOWED_STATIC_EXTENSIONS.test(url.pathname)
  ) {
    return true;
  }

  return false;
}

function isNavigationRequest(url, request) {
  if (request.method !== 'GET') return false;
  if (url.origin !== self.location.origin) return false;
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/_vercel' ||
    url.pathname.startsWith('/_vercel/') ||
    url.pathname === '/sw.js'
  ) {
    return false;
  }
  if (isRscOrRouterPayload(url, request)) return false;
  if (request.mode === 'navigate') return true;
  const accept = (request.headers.get('accept') || '').toLowerCase();
  return request.destination === 'document' && accept.includes('text/html');
}

function isCacheableStaticResponse(response) {
  if (!response || !response.ok || response.status !== 200) return false;
  if (response.type !== 'basic') return false;

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('text/html') || contentType.includes('text/x-component')) {
    return false;
  }

  const cacheControl = (response.headers.get('cache-control') || '').toLowerCase();
  if (
    cacheControl.includes('no-store') ||
    cacheControl.includes('private') ||
    cacheControl.includes('no-cache')
  ) {
    return false;
  }

  return true;
}

async function trimStaticCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length <= MAX_STATIC_ENTRIES) return;
    const excess = keys.length - MAX_STATIC_ENTRIES;
    for (let i = 0; i < excess; i += 1) {
      await cache.delete(keys[i]);
    }
  } catch {
    // Cache trimming failure must not break asset delivery
  }
}

async function safePrecacheUrl(cache, url) {
  try {
    const absoluteUrl = new URL(url, self.location.origin).toString();
    const res = await fetch(new Request(absoluteUrl, { cache: 'reload' }));
    if (res && res.ok && res.status === 200 && res.type === 'basic') {
      await cache.put(url, res.clone());
      return true;
    }
  } catch {
    // Handled by caller
  }
  return false;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (isLocalDevelopmentOrigin()) {
        // Local dev uses unhashed /_next/static/* chunks and mutable images; take over immediately to shed stale caches.
        await self.skipWaiting();
        return;
      }

      const offlineCache = await caches.open(OFFLINE_CACHE);
      const offlineCached = await safePrecacheUrl(offlineCache, OFFLINE_URL);
      if (!offlineCached) {
        throw new Error('[TrenchLabs SW] Failed to precache offline fallback');
      }

      const staticCache = await caches.open(STATIC_CACHE);
      await Promise.allSettled(
        PRECACHE_STATIC_URLS.map((assetUrl) => safePrecacheUrl(staticCache, assetUrl))
      );
    })()
  );
});

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([STATIC_CACHE, OFFLINE_CACHE]);
  event.waitUntil(
    (async () => {
      const localDev = isLocalDevelopmentOrigin();
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.startsWith(CACHE_PREFIX) && (localDev || !activeCaches.has(name)))
          .map((name) => caches.delete(name))
      );
      await self.clients.claim();
      if (localDev && self.registration && typeof self.registration.unregister === 'function') {
        await self.registration.unregister().catch(() => {});
      }
    })()
  );
});

self.addEventListener('message', (event) => {
  if (!event.data || event.data.type !== 'TRENCHLABS_SKIP_WAITING') return;
  self.skipWaiting();
});

async function handleNavigation(request) {
  try {
    // Never cache live HTML responses across public or private routes
    return await fetch(request);
  } catch {
    try {
      const offlineCache = await caches.open(OFFLINE_CACHE);
      const fallback = await offlineCache.match(OFFLINE_URL);
      if (fallback) {
        return fallback;
      }
    } catch {
      // Fall through to minimal inline response
    }
    return new Response(
      '<!DOCTYPE html><html lang="en"><body style="background:#0E0E10;color:#E0F5EC;font-family:monospace;padding:24px;"><h1>OFFLINE // CONNECTION REQUIRED</h1><p>Reconnect to continue using the platform.</p></body></html>',
      {
        status: 503,
        statusText: 'Service Unavailable',
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      }
    );
  }
}

async function handleApprovedStatic(request, cacheKeyUrl, pathname) {
  try {
    const cache = await caches.open(STATIC_CACHE);

    // Unhashed brand/icon paths are mutable across deploys; fetch fresh when online and fall back to cache offline.
    if (APPROVED_EXACT_STATIC_PATHS.has(pathname)) {
      try {
        const networkResponse = await fetch(request);
        if (isCacheableStaticResponse(networkResponse)) {
          await cache.put(cacheKeyUrl, networkResponse.clone());
          await trimStaticCache(cache);
        }
        return networkResponse;
      } catch {
        const cached = await cache.match(cacheKeyUrl);
        if (cached) return cached;
        return Response.error();
      }
    }

    const cached = await cache.match(cacheKeyUrl);
    if (cached) {
      return cached;
    }

    const networkResponse = await fetch(request);
    if (isCacheableStaticResponse(networkResponse)) {
      await cache.put(cacheKeyUrl, networkResponse.clone());
      await trimStaticCache(cache);
    }
    return networkResponse;
  } catch {
    return Response.error();
  }
}

async function handleOfflineDocument(request) {
  try {
    const offlineCache = await caches.open(OFFLINE_CACHE);
    const cached = await offlineCache.match(OFFLINE_URL);
    if (cached) return cached;
  } catch {
    // Fall through to network
  }
  return fetch(request);
}

self.addEventListener('fetch', (event) => {
  if (isLocalDevelopmentOrigin()) return;

  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Explicit network-only exclusions (API, Vercel Analytics, image proxy, sw, manifest, RSC)
  if (
    url.pathname === '/api' ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/_vercel' ||
    url.pathname.startsWith('/_vercel/') ||
    url.pathname === '/_next/image' ||
    url.pathname.startsWith('/_next/image/') ||
    url.pathname === '/sw.js' ||
    url.pathname === '/manifest.webmanifest' ||
    isRscOrRouterPayload(url, request)
  ) {
    return;
  }

  if (url.pathname === OFFLINE_URL) {
    event.respondWith(handleOfflineDocument(request));
    return;
  }

  if (isNavigationRequest(url, request)) {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (isApprovedStaticAsset(url, request)) {
    const cacheKey = `${url.origin}${url.pathname}`;
    event.respondWith(handleApprovedStatic(request, cacheKey, url.pathname));
    return;
  }

  // Fail closed: pass all other requests (including private non-nav fetches) to network untouched
});
