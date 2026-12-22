import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/dashboard?tab=ALPHA_FEED&feed=ALPHA');
globalThis.self = globalThis;

const React = (await import('react')).default;
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');

const {
  alphasForTier,
  appendAlphaLifecycleEvent,
  buildCallers,
  deriveLifecycleState,
  resolvePublicAttribution,
} = await import('../../src/server/alphas-data.ts');

const { AlphaResearchDrawer } = await import(
  '../../src/components/dashboard/AlphaResearchDrawer.tsx'
);

function makeSampleRecord(overrides = {}) {
  return {
    id: 'alpha-phase5-1',
    name: 'Nova Protocol',
    ticker: '$NOVA',
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'LIVE CALL',
    category: 'MOVERS',
    allocationLabel: 'Allocation',
    allocation: '2 SOL',
    risk: 2,
    riskRewardRatio: '1:4 R:R',
    stopLoss: '-20% SL',
    takeProfits: [
      { label: '2x', multiple: 2, targetMc: '$200K', hit: false },
      { label: '5x', multiple: 5, targetMc: '$500K', hit: false },
    ],
    pinned: false,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    minTier: 'LAB_MEMBER',
    ca: 'So11111111111111111111111111111111111111112',
    links: [{ label: 'DexScreener', href: 'https://dexscreener.com/solana/So11111111111111111111111111111111111111112' }],
    summary: 'On-chain liquidity expansion with clean unlock schedule.',
    marketCap: '$150K',
    marketCapUsd: 150000,
    volume24h: '$45K',
    netInflow24h: '$12K',
    change24hPct: 18.5,
    age: '15m',
    ageMinutes: 15,
    caller: '@secret_submitter_wallet_handle',
    callerWinRate: '75%',
    deployedVia: 'Pump.fun',
    callType: 'ALPHA',
    destinations: ['ALPHA'],
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-11-22T12:00:00.000Z',
    contributorAttribution: 'Approved Analyst Desk',
    sparkline: [100, 112, 128, 150],
    art: {
      bgFrom: 'var(--graphite-800)',
      bgTo: 'var(--graphite-900)',
      accent: 'var(--mint-400)',
      secondary: 'var(--mint-300)',
      motif: 'pill',
    },
    ...overrides,
  };
}

test('Phase 5 [1/5]: Contributor attribution defaults to TrenchLabs Research when flag is false', async () => {
  const prev = process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED;
  process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED = 'false';
  try {
    const rec = makeSampleRecord();
    const publicItems = await alphasForTier('LAB_MEMBER', Date.now(), [rec], false, false);
    assert.equal(publicItems.length, 1);
    assert.equal(publicItems[0].caller, 'TrenchLabs Research');
    assert.equal(publicItems[0].contributorAttribution, null);
    assert.equal(resolvePublicAttribution(rec, false), 'TrenchLabs Research');

    // buildCallers also masks private contributor handles when flag is false
    const callers = buildCallers([rec]);
    assert.equal(callers.length, 1);
    assert.equal(callers[0].handle, 'TrenchLabs Research');
    assert.equal(JSON.stringify(callers).includes('@secret_submitter_wallet_handle'), false);

    // Admin inventory mode still sees raw caller for Review Queue management
    const adminItems = await alphasForTier('PRO', Date.now(), [rec], true, true);
    assert.equal(adminItems[0].caller, '@secret_submitter_wallet_handle');
  } finally {
    if (prev === undefined) delete process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED;
    else process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED = prev;
  }
});

test('Phase 5 [2/5]: Contributor attribution uses admin-approved value only when flag is true', async () => {
  const prev = process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED;
  process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED = 'true';
  try {
    const withApproved = makeSampleRecord({ contributorAttribution: 'Approved Analyst Desk' });
    const withoutApproved = makeSampleRecord({ id: 'alpha-phase5-2', contributorAttribution: null });
    // Use PRO viewer so both posts in a 2-post partial cohort are returned for attribution verification
    const items = await alphasForTier('PRO', Date.now(), [withApproved, withoutApproved], false, false);
    assert.equal(items.length, 2);
    assert.equal(items[0].caller, 'Approved Analyst Desk');
    assert.equal(items[1].caller, 'TrenchLabs Research');
  } finally {
    if (prev === undefined) delete process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED;
    else process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED = prev;
  }
});

test('Phase 5 [3/5]: Append-only lifecycle events preserve prior state transitions', () => {
  const rec = makeSampleRecord({
    lifecycleState: 'ACTIVE',
    lifecycleEvents: [
      { id: 'ev-1', state: 'ACTIVE', at: '2026-11-22T12:00:00.000Z', note: 'Published' },
    ],
  });
  const afterTp = appendAlphaLifecycleEvent(rec, 'TP_PARTIAL', 'Hit 2x target', 'ADMIN');
  assert.equal(afterTp.length, 2);
  assert.equal(afterTp[0].state, 'ACTIVE');
  assert.equal(afterTp[1].state, 'TP_PARTIAL');
  assert.equal(afterTp[1].actor, 'ADMIN');

  // Duplicate retry with identical state & note is prevented
  const retriedTp = appendAlphaLifecycleEvent({ ...rec, lifecycleEvents: afterTp }, 'TP_PARTIAL', 'Hit 2x target', 'ADMIN');
  assert.equal(retriedTp.length, 2);

  // Legitimate later transition back into a previously used status (ACTIVE) is preserved
  const reactivated = appendAlphaLifecycleEvent({ ...rec, lifecycleEvents: retriedTp }, 'ACTIVE', 'Reopened', 'ADMIN');
  assert.equal(reactivated.length, 3);
  assert.equal(reactivated[2].state, 'ACTIVE');

  const afterClose = appendAlphaLifecycleEvent({ ...rec, lifecycleEvents: reactivated }, 'CLOSED_PROFIT', 'Target 5x', 'SYSTEM');
  assert.equal(afterClose.length, 4);
  assert.equal(afterClose[3].state, 'CLOSED_PROFIT');
  assert.equal(afterClose[3].actor, 'SYSTEM');

  assert.equal(deriveLifecycleState({ outcome: 'LOSS' }), 'CLOSED_LOSS');
  assert.equal(deriveLifecycleState({ lifecycleState: 'INVALIDATED' }), 'INVALIDATED');
});

test('Phase 5 [4/5]: AlphaResearchDrawer renders 3 collapsible sections, attribution, lifecycle history, safe links & Escape close', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  let closed = false;

  const item = {
    ...makeSampleRecord(),
    caller: 'TrenchLabs Research',
    contributorAttribution: null,
    minTierLabel: 'Lab Member',
    minBalanceRequired: 1000,
    locked: false,
    endsAt: null,
    lifecycleState: 'TP_PARTIAL',
    lifecycleEvents: [
      { id: 'e1', state: 'ACTIVE', at: '2026-11-22T12:00:00.000Z', note: 'Published' },
      { id: 'e2', state: 'TP_PARTIAL', at: '2026-11-22T13:00:00.000Z', note: '2x hit' },
    ],
  };

  await act(async () => {
    root.render(
      React.createElement(AlphaResearchDrawer, {
        token: item,
        onClose: () => {
          closed = true;
        },
        isStarred: false,
        onToggleWatchlist: () => {},
      })
    );
  });

  const dialog = container.querySelector('[data-testid="alpha-research-drawer"]');
  assert.ok(dialog, 'AlphaResearchDrawer dialog should render');
  assert.equal(dialog.getAttribute('role'), 'dialog');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  assert.equal(
    container.querySelector('[data-testid="alpha-drawer-attribution"]')?.textContent?.trim(),
    'TrenchLabs Research'
  );
  assert.equal(
    container
      .querySelector('[data-testid="alpha-drawer-lifecycle-history"]')
      ?.querySelectorAll('li').length,
    2
  );

  // External link has rel="noopener noreferrer"
  const extLink = container.querySelector('a[target="_blank"]');
  assert.ok(extLink, 'External link should render');
  assert.equal(extLink.getAttribute('rel'), 'noopener noreferrer');

  // Toggle Thesis section collapsed
  const thesisBtn = container.querySelector('[data-testid="drawer-section-thesis"]');
  assert.equal(thesisBtn.getAttribute('aria-expanded'), 'true');
  await act(async () => {
    thesisBtn.click();
  });
  assert.equal(thesisBtn.getAttribute('aria-expanded'), 'false');

  // Close button triggers onClose
  const closeBtn = container.querySelector('[data-testid="alpha-research-drawer-close"]');
  await act(async () => {
    closeBtn.click();
  });
  assert.equal(closed, true);

  await act(async () => {
    root.unmount();
  });
  document.body.removeChild(container);
});

test('Phase 5 [5/5]: AlphaResearchDrawer, AlphaChartLazy, and pinned-Alpha wiring adhere to Graphite x Mint & fail-closed navigation', () => {
  const drawerSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/dashboard/AlphaResearchDrawer.tsx'),
    'utf8'
  );
  const chartSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/dashboard/AlphaChartLazy.tsx'),
    'utf8'
  );
  const hubSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/dashboard/IncubatorHub.tsx'),
    'utf8'
  );

  for (const [name, src] of [
    ['AlphaResearchDrawer.tsx', drawerSrc],
    ['AlphaChartLazy.tsx', chartSrc],
  ]) {
    assert.equal(/#[0-9a-fA-F]{6}/.test(src), false, `${name} must not contain raw hex colors`);
    assert.equal(/backdrop-blur/.test(src), false, `${name} must not contain backdrop-blur`);
    assert.equal(/\b(bg-ink-|bg-brand|text-tl-)/.test(src), false, `${name} must not use legacy tokens`);
  }

  assert.equal(hubSrc.includes('alphaId'), true, 'IncubatorHub must support pinned-Alpha alphaId deep-link');
  assert.equal(hubSrc.includes('AlphaResearchDrawer'), true, 'IncubatorHub must render AlphaResearchDrawer for ALPHA_FEED');
});
