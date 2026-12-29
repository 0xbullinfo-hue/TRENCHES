import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const { sanitizePublicAnalyticsEvent } = await import(
  '../../src/components/analytics/PublicAnalytics.tsx'
);

const ROOT = path.resolve(process.cwd());

test('Phase 5 Stage 2C-A [1/3]: PublicAnalytics is scoped exclusively to (public)/layout.tsx with zero custom events', () => {
  const publicLayout = fs.readFileSync(
    path.join(ROOT, 'src', 'app', '(public)', 'layout.tsx'),
    'utf8'
  );
  const rootLayout = fs.readFileSync(path.join(ROOT, 'src', 'app', 'layout.tsx'), 'utf8');
  const terminalLayout = fs.readFileSync(
    path.join(ROOT, 'src', 'app', '(terminal)', 'layout.tsx'),
    'utf8'
  );

  assert.ok(
    publicLayout.includes('<PublicAnalytics />'),
    '(public)/layout.tsx must mount <PublicAnalytics />'
  );
  assert.equal(
    rootLayout.includes('PublicAnalytics') || rootLayout.includes('@vercel/analytics'),
    false,
    'Root layout.tsx must not mount Analytics globally across private routes'
  );
  assert.equal(
    terminalLayout.includes('PublicAnalytics') || terminalLayout.includes('@vercel/analytics'),
    false,
    '(terminal)/layout.tsx must not include analytics'
  );

  // Scan src/ to verify no custom track() event instrumentation was added
  const stack = [path.join(ROOT, 'src')];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry.name)) {
        const txt = fs.readFileSync(full, 'utf8');
        assert.equal(
          /from\s+['"]@vercel\/analytics(?:\/react|\/next)?['"][^;]*track\b/.test(txt),
          false,
          `Custom track() must not be imported in ${path.relative(ROOT, full)}`
        );
      }
    }
  }
});

test('Phase 5 Stage 2C-A [2/3]: sanitizePublicAnalyticsEvent permits only / and /ledger pageviews and strips query strings', () => {
  const home = sanitizePublicAnalyticsEvent({
    type: 'pageview',
    url: 'https://trenchlabshq.xyz/',
  });
  assert.deepEqual(home, { type: 'pageview', url: 'https://trenchlabshq.xyz/' });

  const ledgerWithQuery = sanitizePublicAnalyticsEvent({
    type: 'pageview',
    url: 'https://trenchlabshq.xyz/ledger?chain=bsc&sort=multi&wallet=SecretWallet123#section',
  });
  assert.deepEqual(ledgerWithQuery, {
    type: 'pageview',
    url: 'https://trenchlabshq.xyz/ledger',
  });

  const homeWithQuery = sanitizePublicAnalyticsEvent({
    type: 'pageview',
    url: 'http://127.0.0.1:3021/?ref=telegram&token=abc#hero-section',
  });
  assert.deepEqual(homeWithQuery, {
    type: 'pageview',
    url: 'http://127.0.0.1:3021/',
  });
});

test('Phase 5 Stage 2C-A [3/3]: sanitizePublicAnalyticsEvent drops private routes, custom events, and invalid URLs', () => {
  const excludedUrls = [
    'https://trenchlabshq.xyz/dashboard',
    'https://trenchlabshq.xyz/dashboard?tab=ALPHA',
    'https://trenchlabshq.xyz/dashboard/stake',
    'https://trenchlabshq.xyz/admin/ledger',
    'https://trenchlabshq.xyz/admin/ledger/new',
    'https://trenchlabshq.xyz/admin/ledger/abc/edit',
    'https://trenchlabshq.xyz/api/alphas',
    'https://trenchlabshq.xyz/api/auth/session',
    'https://trenchlabshq.xyz/private-preview',
  ];

  for (const url of excludedUrls) {
    assert.equal(
      sanitizePublicAnalyticsEvent({ type: 'pageview', url }),
      null,
      `Must drop excluded route ${url}`
    );
  }

  assert.equal(
    sanitizePublicAnalyticsEvent({
      type: 'event',
      url: 'https://trenchlabshq.xyz/',
      name: 'unapproved_custom_event',
    }),
    null,
    'Must reject unapproved custom event names'
  );
  assert.equal(
    sanitizePublicAnalyticsEvent({
      type: 'event',
      url: 'https://trenchlabshq.xyz/dashboard',
      name: 'hero_cta_click',
    }),
    null,
    'Must reject custom events on private routes'
  );
  assert.equal(
    sanitizePublicAnalyticsEvent({ type: 'pageview', url: 'http://[::1' }),
    null,
    'Must fail closed on malformed URL'
  );
});
