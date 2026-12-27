import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { NextRequest } from 'next/server';

const ROOT = path.resolve(process.cwd());

test('Phase 5 Stage 3B-1 [1/6]: Icon conflict resolved & all required PWA PNG assets match dimensions', async () => {
  const conflictingAppIcon = path.join(ROOT, 'src', 'app', 'icon.png');
  assert.equal(
    fs.existsSync(conflictingAppIcon),
    false,
    'Oversized src/app/icon.png must be removed so public/icon.png serves without conflict'
  );

  const stage3b2Sw = path.join(ROOT, 'public', 'sw.js');
  assert.equal(
    fs.existsSync(stage3b2Sw),
    true,
    'public/sw.js exists in Stage 3B-2'
  );

  const expectedAssets = [
    { rel: 'public/icon.png', width: 180, height: 180, maxBytes: 30_000 },
    { rel: 'src/app/apple-icon.png', width: 180, height: 180, maxBytes: 30_000 },
    { rel: 'public/icons/icon-192.png', width: 192, height: 192, maxBytes: 30_000 },
    { rel: 'public/icons/icon-512.png', width: 512, height: 512, maxBytes: 100_000 },
    { rel: 'public/icons/icon-192-maskable.png', width: 192, height: 192, maxBytes: 30_000 },
    { rel: 'public/icons/icon-512-maskable.png', width: 512, height: 512, maxBytes: 100_000 },
  ];

  for (const asset of expectedAssets) {
    const abs = path.join(ROOT, asset.rel);
    assert.ok(fs.existsSync(abs), `${asset.rel} must exist`);
    const stat = fs.statSync(abs);
    assert.ok(
      stat.size > 0 && stat.size <= asset.maxBytes,
      `${asset.rel} size (${stat.size} B) must be within <= ${asset.maxBytes} B`
    );
    const meta = await sharp(abs).metadata();
    assert.equal(meta.format, 'png', `${asset.rel} must decode as PNG`);
    assert.equal(meta.width, asset.width, `${asset.rel} width must be ${asset.width}`);
    assert.equal(meta.height, asset.height, `${asset.rel} height must be ${asset.height}`);
  }
});

test('Phase 5 Stage 3B-1 [2/6]: Web App Manifest exports required TRENCHLABS metadata & valid icon entries', async () => {
  const manifestMod = await import('../../src/app/manifest.ts');
  const manifest = manifestMod.default();

  assert.equal(manifest.name, 'TRENCHLABS — EXP01');
  assert.equal(manifest.short_name, 'TRENCHLABS');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#F7F0D9');
  assert.equal(manifest.theme_color, '#142015');
  assert.ok(
    typeof manifest.description === 'string' && manifest.description.length > 10,
    'Manifest must contain a valid description'
  );

  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length === 4);

  const expectedIcons = [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    {
      src: '/icons/icon-192-maskable.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'maskable',
    },
    {
      src: '/icons/icon-512-maskable.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ];

  assert.deepEqual(manifest.icons, expectedIcons);

  for (const icon of manifest.icons) {
    const publicFile = path.join(ROOT, 'public', icon.src.replace(/^\//, ''));
    assert.ok(fs.existsSync(publicFile), `Declared manifest icon ${icon.src} must exist in public/`);
  }
});

test('Phase 5 Stage 3B-1 [3/6]: Root layout preserves brand metadata & adds iOS appleWebApp configuration', () => {
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'layout.tsx'), 'utf8');

  assert.match(layoutSrc, /manifest:\s*['"]\/manifest\.webmanifest['"]/);
  assert.match(layoutSrc, /appleWebApp:\s*\{[\s\S]*capable:\s*true/);
  assert.match(layoutSrc, /appleWebApp:\s*\{[\s\S]*title:\s*POST_LAUNCH\s*&&\s*tokenConfig\.ticker/);
  assert.equal(layoutSrc.includes('$GGOAT'), false);
  assert.equal(layoutSrc.includes('$H42'), false);
  assert.match(
    layoutSrc,
    /appleWebApp:\s*\{[\s\S]*statusBarStyle:\s*['"]default['"]/
  );
  assert.match(layoutSrc, /['"]apple-mobile-web-app-capable['"]:\s*['"]yes['"]/);
  assert.match(layoutSrc, /url:\s*['"]\/icons\/icon-192\.png['"]/);
  assert.match(layoutSrc, /url:\s*['"]\/icons\/icon-512\.png['"]/);
  assert.match(layoutSrc, /url:\s*['"]\/icon\.png['"]/);
  assert.match(layoutSrc, /apple:\s*\[\{\s*url:\s*['"]\/apple-icon\.png['"]/);
  assert.match(layoutSrc, /openGraph:\s*\{/);
  assert.match(layoutSrc, /twitter:\s*\{/);
  assert.match(layoutSrc, /themeColor:\s*['"]#F7F0D9['"]/);
});

test('Phase 5 Stage 3B-1 [4/6]: next.config.mjs configures /sw.js headers & preserves strict CSP + worker/manifest directives', async () => {
  const { default: nextConfig } = await import('../../next.config.mjs');
  const rules = await nextConfig.headers();

  const catchAll = rules.find((r) => r.source === '/(.*)');
  assert.ok(catchAll, 'Must preserve /(.*) security headers rule');

  const cspHeader = catchAll.headers.find(
    (h) => h.key.toLowerCase().startsWith('content-security-policy')
  );
  assert.ok(cspHeader, 'Must include CSP header');
  assert.equal(
    cspHeader.key,
    'Content-Security-Policy-Report-Only',
    'CSP enforcement must remain off when CSP_ENFORCE is unset'
  );
  assert.ok(cspHeader.value.includes("default-src 'self'"), 'Must keep default-src self');
  assert.ok(cspHeader.value.includes("frame-ancestors 'none'"), 'Must keep frame-ancestors none');
  assert.ok(cspHeader.value.includes("worker-src 'self'"), 'Must permit same-origin service workers');
  assert.ok(cspHeader.value.includes("manifest-src 'self'"), 'Must permit same-origin web manifest');

  const swRule = rules.find((r) => r.source === '/sw.js');
  assert.ok(swRule, 'Must configure explicit /sw.js header rule');
  assert.deepEqual(swRule.headers, [
    { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
    { key: 'Service-Worker-Allowed', value: '/' },
  ]);
});

test('Phase 5 Stage 3B-1 [5/6]: Audited sensitive API routes enforce Cache-Control: no-store across error and source handlers', async () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevFixture = process.env.ALLOW_TEST_FIXTURE;
  process.env.SESSION_SECRET = 'stage3b1-unit-test-secret-0123456789';
  delete process.env.ALLOW_TEST_FIXTURE;

  try {
    const adminLedger = await import('../../src/app/api/admin/ledger/route.ts');
    const adminLedgerById = await import('../../src/app/api/admin/ledger/[id]/route.ts');
    const adminCampaigns = await import('../../src/app/api/admin/campaigns/route.ts');
    const verifySession = await import('../../src/app/api/verification/session/route.ts');
    const alphasFixture = await import('../../src/app/api/alphas/fixture/route.ts');

    const unauthLedgerGet = await adminLedger.GET(new NextRequest('http://127.0.0.1/api/admin/ledger'));
    assert.equal(unauthLedgerGet.status, 404);
    assert.equal(unauthLedgerGet.headers.get('cache-control'), 'no-store');

    const unauthLedgerPost = await adminLedger.POST(
      new NextRequest('http://127.0.0.1/api/admin/ledger', { method: 'POST', body: '{}' })
    );
    assert.equal(unauthLedgerPost.status, 404);
    assert.equal(unauthLedgerPost.headers.get('cache-control'), 'no-store');

    const idCtx = { params: Promise.resolve({ id: 'missing-id' }) };
    const unauthIdGet = await adminLedgerById.GET(
      new NextRequest('http://127.0.0.1/api/admin/ledger/missing-id'),
      idCtx
    );
    assert.equal(unauthIdGet.status, 404);
    assert.equal(unauthIdGet.headers.get('cache-control'), 'no-store');

    const unauthIdPatch = await adminLedgerById.PATCH(
      new NextRequest('http://127.0.0.1/api/admin/ledger/missing-id', { method: 'PATCH', body: '{}' }),
      idCtx
    );
    assert.equal(unauthIdPatch.status, 404);
    assert.equal(unauthIdPatch.headers.get('cache-control'), 'no-store');

    const unauthIdDelete = await adminLedgerById.DELETE(
      new NextRequest('http://127.0.0.1/api/admin/ledger/missing-id', { method: 'DELETE' }),
      idCtx
    );
    assert.equal(unauthIdDelete.status, 404);
    assert.equal(unauthIdDelete.headers.get('cache-control'), 'no-store');

    const unauthVerifyPost = await verifySession.POST(
      new NextRequest('http://127.0.0.1/api/verification/session', { method: 'POST', body: '{}' })
    );
    assert.equal(unauthVerifyPost.status, 401);
    assert.equal(unauthVerifyPost.headers.get('cache-control'), 'no-store');

    const fixtureGet = await alphasFixture.GET(
      new NextRequest('http://127.0.0.1/api/alphas/fixture')
    );
    assert.ok(
      fixtureGet.status === 200 || fixtureGet.status === 404,
      `Expected /api/alphas/fixture to return 200 or 404, got ${fixtureGet.status}`
    );
    assert.equal(fixtureGet.headers.get('cache-control'), 'no-store');

    const unauthCampaignsPost = await adminCampaigns.POST(
      new NextRequest('http://127.0.0.1/api/admin/campaigns', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
      })
    );
    assert.equal(unauthCampaignsPost.status, 403);
    assert.equal(unauthCampaignsPost.headers.get('cache-control'), 'no-store');

    // Verify every NextResponse.json call in the 4 newly hardened routes sets NO_STORE headers
    for (const rel of [
      'src/app/api/admin/ledger/route.ts',
      'src/app/api/admin/ledger/[id]/route.ts',
      'src/app/api/verification/session/route.ts',
      'src/app/api/alphas/fixture/route.ts',
    ]) {
      const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.match(code, /NO_STORE\s*=\s*\{\s*['"]Cache-Control['"]:\s*['"]no-store['"]\s*\}/);
      const responses = code.match(/NextResponse\.json\(/g) || [];
      const noStoreRefs = code.match(/headers:\s*NO_STORE/g) || [];
      assert.equal(
        noStoreRefs.length,
        responses.length,
        `${rel}: every NextResponse.json (${responses.length}) must set headers: NO_STORE (${noStoreRefs.length})`
      );
    }
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    if (prevFixture === undefined) delete process.env.ALLOW_TEST_FIXTURE;
    else process.env.ALLOW_TEST_FIXTURE = prevFixture;
  }
});

test('Phase 5 Stage 3B-1 [6/6]: Public Ledger API routes preserve existing public s-maxage caching', () => {
  const ledgerSrc = fs.readFileSync(path.join(ROOT, 'src', 'app', 'api', 'ledger', 'route.ts'), 'utf8');
  const statsSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'app', 'api', 'ledger', 'stats', 'route.ts'),
    'utf8'
  );
  assert.match(ledgerSrc, /public,\s*s-maxage=60,\s*stale-while-revalidate=30/);
  assert.match(statsSrc, /public,\s*s-maxage=30,\s*stale-while-revalidate=15/);
});
