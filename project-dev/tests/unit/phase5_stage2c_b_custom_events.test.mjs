import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'https://trenchlabshq.xyz/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const {
  APPROVED_PUBLIC_EVENT_NAMES,
  MAX_ANALYTICS_PROPERTIES,
  normalizeLedgerFilterChain,
  normalizeLedgerRecordChain,
  normalizeLedgerSortOrder,
  trackPublicEvent,
  validatePublicAnalyticsEvent,
} = await import('../../src/lib/analytics/public-events.ts');
const { CaCopyLine } = await import('../../src/components/ledger/CaCopyLine.tsx');
const { LedgerHeaderStatus } = await import('../../src/components/ledger/LedgerHeaderStatus.tsx');
const { TierCard } = await import('../../src/components/landing/TierCard.tsx');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');

test('Phase 5 Stage 2C-B [1/5]: All 8 approved event names and schemas pass validation within Vercel <=2 property cap', () => {
  assert.equal(APPROVED_PUBLIC_EVENT_NAMES.length, 8);
  assert.equal(MAX_ANALYTICS_PROPERTIES, 2);

  const validCases = [
    ['hero_cta_click', { placement: 'hero' }, '/'],
    ['community_click', { placement: 'hero' }, '/'],
    ['community_click', { placement: 'footer' }, '/ledger'],
    ['membership_cta_click', { tier: 'member', placement: 'tier_cards' }, '/'],
    ['membership_cta_click', { tier: 'pro', placement: 'tier_cards' }, '/'],
    ['ledger_filter_change', { chain: 'bsc' }, '/ledger'],
    ['ledger_filter_change', { chain: 'all' }, '/ledger'],
    ['ledger_sort_change', { sort_order: 'highest_multiple' }, '/ledger'],
    ['ledger_methodology_open', undefined, '/ledger'],
    ['ledger_ca_copy', { chain: 'solana' }, '/ledger'],
    ['ledger_external_click', { chain: 'ethereum' }, '/'],
  ];

  for (const [name, props, route] of validCases) {
    const validated = validatePublicAnalyticsEvent(name, props, route);
    assert.ok(validated, `Expected ${name} on ${route} to validate`);
    assert.equal(validated.name, name);
    const propCount = validated.properties ? Object.keys(validated.properties).length : 0;
    assert.ok(propCount <= 2, `${name} must have <= 2 properties (got ${propCount})`);
  }
});

test('Phase 5 Stage 2C-B [2/5]: Rejects unapproved event names, invalid/extra properties, wallet/CA injections, and private/missing routes', () => {
  assert.equal(validatePublicAnalyticsEvent('arbitrary_event', { placement: 'hero' }, '/'), null);
  assert.equal(
    validatePublicAnalyticsEvent('hero_cta_click', { placement: 'hero', extra: '1' }, '/'),
    null
  );
  assert.equal(
    validatePublicAnalyticsEvent(
      'membership_cta_click',
      { tier: 'member', placement: 'tier_cards', wallet: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e' },
      '/'
    ),
    null
  );
  assert.equal(
    validatePublicAnalyticsEvent('ledger_ca_copy', { chain: '0xD7057e7C56B9C2d5f0a3E639D07610db31C949c8' }, '/ledger'),
    null
  );
  assert.equal(
    validatePublicAnalyticsEvent('ledger_methodology_open', { unexpected: true }, '/ledger'),
    null
  );
  assert.equal(
    validatePublicAnalyticsEvent('membership_cta_click', { tier: 'admin', placement: 'tier_cards' }, '/'),
    null
  );

  // Private routes & missing pathname fail closed
  for (const badRoute of [null, '', '/dashboard', '/dashboard/stake', '/admin/ledger', '/api/alphas']) {
    assert.equal(
      validatePublicAnalyticsEvent('community_click', { placement: 'footer' }, badRoute),
      null,
      `Route ${String(badRoute)} must fail closed`
    );
  }

  // Omitted pathname fails closed when window.location is unavailable
  const origLocation = globalThis.window.location;
  try {
    Object.defineProperty(globalThis.window, 'location', {
      configurable: true,
      value: { pathname: '' },
    });
    assert.equal(
      validatePublicAnalyticsEvent('community_click', { placement: 'footer' }),
      null,
      'Empty window.location.pathname must fail closed'
    );
  } finally {
    Object.defineProperty(globalThis.window, 'location', {
      configurable: true,
      value: origLocation,
    });
  }
});

test('Phase 5 Stage 2C-B [3/5]: Normalizers map canonical values without reflecting arbitrary input and trackPublicEvent isolates errors', () => {
  assert.equal(normalizeLedgerRecordChain('SOL'), 'solana');
  assert.equal(normalizeLedgerRecordChain('eth'), 'ethereum');
  assert.equal(normalizeLedgerRecordChain('BASE'), 'base');
  assert.equal(normalizeLedgerRecordChain('BNB'), 'bsc');
  assert.equal(normalizeLedgerRecordChain('0x1234secret'), 'unknown');

  assert.equal(normalizeLedgerFilterChain('ALL'), 'all');
  assert.equal(normalizeLedgerFilterChain('sol'), 'solana');
  assert.equal(normalizeLedgerFilterChain('malicious'), null);

  assert.equal(normalizeLedgerSortOrder('newest'), 'newest');
  assert.equal(normalizeLedgerSortOrder('multi'), 'highest_multiple');
  assert.equal(normalizeLedgerSortOrder('arbitrary'), null);

  const ok = trackPublicEvent(
    'hero_cta_click',
    { placement: 'hero' },
    {
      pathname: '/',
      trackFn: () => {
        throw new Error('blocked analytics script');
      },
    }
  );
  assert.equal(ok, false, 'Throwing analytics provider must be caught safely without breaking caller');
});

test('Phase 5 Stage 2C-B [4/5]: CaCopyLine emits ledger_ca_copy only after clipboard succeeds and Methodology emits only on open', async () => {
  const emitted = [];
  globalThis.window.va = (cmd, payload) => {
    emitted.push({ cmd, payload });
  };
  dom.window.history.replaceState(null, '', 'https://trenchlabshq.xyz/ledger');

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  const origClipboard = globalThis.navigator.clipboard;
  try {
    // Failed copy -> 0 events
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => { throw new Error('denied'); } },
    });

    await act(async () => {
      root = createRoot(container);
      root.render(
        React.createElement(CaCopyLine, {
          address: '0xD7057e7C56B9C2d5f0a3E639D07610db31C949c8',
          label: 'LITY Protocol',
          chain: 'BSC',
        })
      );
    });
    await act(async () => {
      container
        .querySelector('[data-testid="ledger-copy-ca"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(emitted.length, 0, 'Failed clipboard copy must emit 0 events');

    // Successful copy -> 1 event with chain only, no CA
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    await act(async () => {
      container
        .querySelector('[data-testid="ledger-copy-ca"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].payload.name, 'ledger_ca_copy');
    assert.deepEqual(emitted[0].payload.data, { chain: 'bsc' });
    assert.equal(JSON.stringify(emitted).includes('0xD705'), false);

    // Methodology toggle: open emits once, close emits 0
    emitted.length = 0;
    await act(async () => {
      root.render(
        React.createElement(LedgerHeaderStatus, {
          resolvedTotal: 0,
          illustrativeCount: 4,
          lastUpdatedLabel: null,
        })
      );
    });
    const toggle = container.querySelector('[data-testid="ledger-methodology-toggle"]');
    await act(async () => {
      toggle.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].payload.name, 'ledger_methodology_open');
    assert.equal(emitted[0].payload.data, undefined);

    await act(async () => {
      toggle.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(emitted.length, 1, 'Closing methodology panel must not emit event');
  } finally {
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      configurable: true,
      value: origClipboard,
    });
    delete globalThis.window.va;
    await act(async () => {
      if (root) root.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});

test('Phase 5 Stage 2C-B [5/5]: TierCard emits membership_cta_click for enabled Member/Pro CTAs and never for disabled LIVE SOON buttons', async () => {
  const emitted = [];
  globalThis.window.va = (cmd, payload) => {
    emitted.push({ cmd, payload });
  };
  dom.window.history.replaceState(null, '', 'https://trenchlabshq.xyz/');

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  try {
    const renderCards = async (disabled) => {
      await act(async () => {
        root = root || createRoot(container);
        root.render(
          React.createElement(
            GenesisContext.Provider,
            { value: { connectWallet: () => {} } },
            React.createElement(
              'div',
              null,
              React.createElement(TierCard, {
                name: 'Member',
                priceLabel: '~$20 held',
                subtitle: 'Follow',
                features: ['Alerts'],
                ctaLabel: disabled ? 'CONNECT WALLET · LIVE SOON' : 'CONNECT WALLET',
                ctaHref: '/dashboard',
                ctaDisabled: disabled,
              }),
              React.createElement(TierCard, {
                name: 'Pro',
                priceLabel: '~$250 staked',
                subtitle: 'Real-time',
                features: ['Pro'],
                ctaLabel: disabled ? 'EXPLORE STAKEPOINT · LIVE SOON' : 'EXPLORE STAKEPOINT',
                ctaHref: '/dashboard/stake',
                ctaDisabled: disabled,
              })
            )
          )
        );
      });
    };

    // Disabled -> 0 events
    await renderCards(true);
    for (const btn of container.querySelectorAll('button')) {
      await act(async () => {
        if (!btn.disabled) {
          btn.dispatchEvent(new dom.Event('click', { bubbles: true }));
        }
      });
    }
    assert.equal(emitted.length, 0, 'Disabled Member/PRO buttons must not emit analytics');

    // Enabled -> emits exact Member and Pro events
    await renderCards(false);
    for (const el of container.querySelectorAll('a')) {
      await act(async () => {
        el.dispatchEvent(new dom.Event('click', { bubbles: true, cancelable: true }));
      });
    }
    assert.equal(emitted.length, 2);
    assert.equal(emitted[0].payload.name, 'membership_cta_click');
    assert.deepEqual(emitted[0].payload.data, { tier: 'member', placement: 'tier_cards' });
    assert.equal(emitted[1].payload.name, 'membership_cta_click');
    assert.deepEqual(emitted[1].payload.data, { tier: 'pro', placement: 'tier_cards' });
  } finally {
    delete globalThis.window.va;
    await act(async () => {
      if (root) root.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});
