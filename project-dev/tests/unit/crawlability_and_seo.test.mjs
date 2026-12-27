import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const robotsMod = await import('../../src/app/robots.ts');
const sitemapMod = await import('../../src/app/sitemap.ts');
const llmsMod = await import('../../src/app/llms.txt/route.ts');
const indexNowKeyRoute = await import('../../src/app/indexnow-key.txt/route.ts');
const adminIndexNowRoute = await import('../../src/app/api/admin/seo/indexnow/route.ts');
const { canonicalUrl, CANONICAL_SITE_URL, isIndexableExperiment } = await import(
  '../../src/lib/seo/config.ts'
);
const {
  buildHomeJsonLd,
  buildExperimentsDirectoryJsonLd,
  buildExperimentDetailJsonLd,
  buildScannerJsonLd,
} = await import('../../src/lib/seo/structured-data.ts');
const { getAllExperiments } = await import('../../src/lib/experiments/data.ts');
const { filterPublicIndexNowUrls, submitIndexNowUrls } = await import(
  '../../src/server/seo/indexnow.ts'
);

test('Crawlability [1/6]: robots.ts allows search/AI search bots, disallows private paths, and blocks AI training crawlers separately', () => {
  const result = robotsMod.default();
  assert.equal(result.sitemap, `${CANONICAL_SITE_URL}/sitemap.xml`);
  assert.equal(result.host, CANONICAL_SITE_URL);

  const rules = Array.isArray(result.rules) ? result.rules : [result.rules];
  const byAgent = new Map(rules.map((r) => [String(r.userAgent), r]));

  for (const agent of [
    '*',
    'OAI-SearchBot',
    'ChatGPT-User',
    'PerplexityBot',
    'Perplexity-User',
    'Claude-SearchBot',
    'Claude-User',
    'Googlebot',
    'Bingbot',
  ]) {
    const rule = byAgent.get(agent);
    assert.ok(rule, `Missing robots rule for ${agent}`);
    assert.equal(rule.allow, '/', `${agent} must allow /`);
    const disallowed = Array.isArray(rule.disallow) ? rule.disallow : [rule.disallow];
    for (const priv of ['/dashboard/', '/admin/', '/api/', '/account/', '/auth/']) {
      assert.ok(disallowed.includes(priv), `${agent} rule must disallow ${priv}`);
    }
  }

  for (const trainingBot of ['GPTBot', 'ClaudeBot', 'anthropic-ai', 'Google-Extended', 'CCBot']) {
    const rule = byAgent.get(trainingBot);
    assert.ok(rule, `Missing AI training policy rule for ${trainingBot}`);
    assert.equal(rule.disallow, '/', `${trainingBot} must disallow /`);
  }
});

test('Crawlability [2/6]: sitemap.ts includes canonical public URLs + published experiments and excludes private/sealed/redirect URLs', () => {
  const entries = sitemapMod.default();
  const urls = entries.map((e) => e.url);

  assert.ok(urls.includes(`${CANONICAL_SITE_URL}/`));
  assert.ok(urls.includes(`${CANONICAL_SITE_URL}/experiments`));
  assert.ok(urls.includes(`${CANONICAL_SITE_URL}/scanner`));
  assert.ok(urls.includes(`${CANONICAL_SITE_URL}/experiments/exp01`));

  for (const forbidden of ['/dashboard', '/admin', '/api', '/ledger', '/experiments/exp02', '/experiments/exp50']) {
    assert.equal(
      urls.some((u) => u.includes(forbidden)),
      false,
      `Sitemap must never include ${forbidden}`
    );
  }

  for (const entry of entries) {
    assert.ok(entry.url.startsWith(`${CANONICAL_SITE_URL}/`), `Non-canonical URL in sitemap: ${entry.url}`);
    assert.equal('lastModified' in entry, false, 'Sitemap must not fabricate lastModified dates');
  }
});

test('Crawlability [3/6]: llms.txt serves accurate identity, channels, and published experiment links without secrets or fake stats', async () => {
  const res = await llmsMod.GET();
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/plain/i);
  const body = await res.text();

  for (const required of [
    'TRENCHLABS',
    'Greg the Grinding Goat',
    'The Herd',
    'EXP01',
    `${CANONICAL_SITE_URL}/`,
    `${CANONICAL_SITE_URL}/experiments`,
    `${CANONICAL_SITE_URL}/experiments/exp01`,
    'https://x.com/TrenchLabsHQ',
    'https://t.me/TrenchLabsHQ',
  ]) {
    assert.ok(body.includes(required), `llms.txt missing: ${required}`);
  }
  assert.equal(body.includes('$GGOAT'), false, 'llms.txt must not expose $GGOAT before launch');

  assert.equal(body.includes('exp02'), false, 'llms.txt must not publish sealed slots');
  assert.equal(body.includes('7xTrenchGGOAT'), false);
  assert.equal(body.includes('1,337'), false);
});

test('Crawlability [4/6]: Schema.org JSON-LD entities match content and exclude unsupported FinancialProduct or Rating claims', () => {
  const home = buildHomeJsonLd();
  const homeStr = JSON.stringify(home);
  assert.ok(homeStr.includes('Organization'));
  assert.ok(homeStr.includes('WebSite'));
  assert.ok(homeStr.includes('Greg the Grinding Goat'));
  assert.ok(homeStr.includes('https://x.com/TrenchLabsHQ'));
  assert.ok(!/FinancialProduct|AggregateRating|Product|PriceSpecification/i.test(homeStr));

  const experiments = getAllExperiments();
  assert.equal(isIndexableExperiment(experiments[0]), true);
  assert.equal(isIndexableExperiment(experiments[1]), false);

  const dir = buildExperimentsDirectoryJsonLd(experiments);
  assert.equal(dir['@type'], 'CollectionPage');
  assert.equal(dir.hasPart.length, 1);
  assert.equal(dir.hasPart[0].url, canonicalUrl('/experiments/exp01'));

  const exp01Ld = buildExperimentDetailJsonLd(experiments[0]);
  assert.equal(exp01Ld['@type'], 'Article');
  assert.ok(exp01Ld.headline.includes('EXP01'));

  const exp02Ld = buildExperimentDetailJsonLd(experiments[1]);
  assert.equal(exp02Ld['@type'], 'WebPage');

  const scannerLd = buildScannerJsonLd();
  assert.equal(scannerLd['@type'], 'WebApplication');
  assert.equal(scannerLd.isAccessibleForFree, true);
});

test('Crawlability [5/6]: Public canonicals, private noindex layouts, and sealed-slot metadata are strictly separated', () => {
  const terminalLayout = fs.readFileSync(path.join(ROOT, 'src/app/(terminal)/layout.tsx'), 'utf8');
  const adminLayout = fs.readFileSync(path.join(ROOT, 'src/app/admin/ledger/layout.tsx'), 'utf8');
  const expDetail = fs.readFileSync(
    path.join(ROOT, 'src/app/(public)/experiments/[slug]/page.tsx'),
    'utf8'
  );
  const nextConfig = fs.readFileSync(path.join(ROOT, 'next.config.mjs'), 'utf8');

  assert.match(terminalLayout, /index:\s*false[\s\S]*follow:\s*false/);
  assert.match(adminLayout, /index:\s*false[\s\S]*follow:\s*false/);
  assert.ok(expDetail.includes('isIndexableExperiment(exp)'));
  assert.ok(expDetail.includes('index: false, follow: true'));
  assert.ok(nextConfig.includes('trenchlabshq.xyz'));
  assert.ok(nextConfig.includes('https://www.trenchlabshq.xyz/:path*'));
});

test('Crawlability [6/6]: IndexNow fails closed without key, enforces Admin auth, and rejects private/sealed URLs', async () => {
  const prevKey = process.env.INDEXNOW_KEY;
  delete process.env.INDEXNOW_KEY;
  try {
    const keyRes = await indexNowKeyRoute.GET();
    assert.equal(keyRes.status, 404);

    const submitUnconfigured = await submitIndexNowUrls(['/experiments/exp01']);
    assert.equal(submitUnconfigured.ok, false);
    assert.equal(submitUnconfigured.status, 'UNCONFIGURED');

    // Non-admin unauthenticated request must fail closed with 404
    const unauthPost = await adminIndexNowRoute.POST(
      new Request('http://127.0.0.1/api/admin/seo/indexnow', {
        method: 'POST',
        body: JSON.stringify({ urls: ['/'] }),
      })
    );
    assert.equal(unauthPost.status, 404);

    // Filter rejects private dashboard, admin, api, off-host, and sealed routes
    const filtered = filterPublicIndexNowUrls([
      '/',
      'https://www.trenchlabshq.xyz/experiments/exp01',
      '/experiments/exp02',
      '/dashboard',
      '/admin/ledger',
      '/api/alphas',
      'https://evil.example/phish',
    ]);
    assert.deepEqual(filtered, [
      canonicalUrl('/'),
      canonicalUrl('/experiments/exp01'),
    ]);

    // When configured, /indexnow-key.txt serves key and submitIndexNowUrls posts valid payload
    process.env.INDEXNOW_KEY = 'trenchlabs-test-indexnow-key-12345';
    const configuredKeyRes = await indexNowKeyRoute.GET();
    assert.equal(configuredKeyRes.status, 200);
    assert.equal(await configuredKeyRes.text(), 'trenchlabs-test-indexnow-key-12345');

    let capturedBody = null;
    const mockFetch = async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response('', { status: 202 });
    };
    const submitted = await submitIndexNowUrls(['/experiments/exp01', '/dashboard'], mockFetch);
    assert.equal(submitted.ok, true);
    assert.equal(capturedBody.host, 'www.trenchlabshq.xyz');
    assert.equal(capturedBody.keyLocation, canonicalUrl('/indexnow-key.txt'));
    assert.deepEqual(capturedBody.urlList, [canonicalUrl('/experiments/exp01')]);
  } finally {
    if (prevKey === undefined) delete process.env.INDEXNOW_KEY;
    else process.env.INDEXNOW_KEY = prevKey;
  }
});
