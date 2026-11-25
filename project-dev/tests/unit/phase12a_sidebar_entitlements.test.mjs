import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';

const dom = installDomShim();
globalThis.window = dom.window;

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { DashboardSidebar, resolveSidebarEntitlements } = await import(
  '../../src/components/dashboard/DashboardSidebar.tsx'
);
const { DISCONNECTED_AUTH_SESSION } = await import('../../src/lib/auth/sessionState.ts');

const MATRIX = [
  {
    name: 'Guest',
    session: DISCONNECTED_AUTH_SESSION,
    alphaFeed: false,
    submitAlpha: false,
    reviewQueue: false,
  },
  {
    name: 'Free',
    session: {
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'FreeWallet111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'guest',
      membershipTier: 'free',
      isAdmin: false,
    },
    alphaFeed: false,
    submitAlpha: false,
    reviewQueue: false,
  },
  {
    name: 'Verified Member',
    session: {
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'MembWallet111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      membershipTier: 'member',
      isAdmin: false,
    },
    alphaFeed: true,
    submitAlpha: false,
    reviewQueue: false,
  },
  {
    name: 'Verified PRO',
    session: {
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'ProWallet1111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'pro',
      membershipTier: 'pro',
      isAdmin: false,
    },
    alphaFeed: true,
    submitAlpha: true,
    reviewQueue: false,
  },
  {
    name: 'Admin without Member/PRO entitlement',
    session: {
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'AdmnWallet111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'guest',
      membershipTier: 'free',
      isAdmin: true,
    },
    alphaFeed: true,
    submitAlpha: true,
    reviewQueue: true,
  },
  {
    name: 'Admin + verified Member',
    session: {
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'AdmnWallet111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      membershipTier: 'member',
      isAdmin: true,
    },
    alphaFeed: true,
    submitAlpha: true,
    reviewQueue: true,
  },
  {
    name: 'Admin + verified PRO',
    session: {
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'AdmnWallet111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'pro',
      membershipTier: 'pro',
      isAdmin: true,
    },
    alphaFeed: true,
    submitAlpha: true,
    reviewQueue: true,
  },
];

test('Phase 12A [1/2]: resolveSidebarEntitlements & DashboardSidebar enforce all 7 entitlement combinations', async () => {
  for (const row of MATRIX) {
    const res = resolveSidebarEntitlements(row.session);
    assert.equal(res.canAccessAlphaFeed, row.alphaFeed, `${row.name}: Alpha Feed`);
    assert.equal(res.canAccessSubmitAlpha, row.submitAlpha, `${row.name}: Submit Alpha`);
    assert.equal(res.isAdmin, row.reviewQueue, `${row.name}: Review Queue`);

    const container = dom.document.createElement('div');
    dom.document.body.appendChild(container);
    let root;
    await act(async () => {
      root = ReactDOMClient.createRoot(container);
      root.render(
        React.createElement(
          GenesisContext.Provider,
          { value: { authSession: row.session } },
          React.createElement(DashboardSidebar, { active: 'OVERVIEW', onSelect: () => {} })
        )
      );
    });

    try {
      assert.equal(
        Boolean(container.querySelector('[data-testid="tab-alpha-feed"]')),
        row.alphaFeed,
        `${row.name}: rendered tab-alpha-feed`
      );
      assert.equal(
        Boolean(container.querySelector('[data-testid="tab-submit-alpha"]')),
        row.submitAlpha,
        `${row.name}: rendered tab-submit-alpha`
      );
      assert.equal(
        Boolean(container.querySelector('[data-testid="tab-review-queue"]')),
        row.reviewQueue,
        `${row.name}: rendered tab-review-queue`
      );
      assert.equal(
        Boolean(container.querySelector('[data-testid="tab-account-history"]')),
        Boolean(row.session.walletConnected && row.session.cryptoVerified),
        `${row.name}: rendered tab-account-history`
      );
      assert.ok(container.querySelector('[data-testid="tab-overview"]'));
      assert.ok(container.querySelector('[data-testid="tab-raids"]'));
      assert.ok(container.querySelector('[data-testid="tab-stake"]'));
    } finally {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    }
  }
});

test('Phase 12A [2/2]: DashboardSidebar updates dynamically after wallet verification and PRO upgrade', async () => {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  const renderWithSession = async (session) => {
    await act(async () => {
      if (!root) root = ReactDOMClient.createRoot(container);
      root.render(
        React.createElement(
          GenesisContext.Provider,
          { value: { authSession: session } },
          React.createElement(DashboardSidebar, { active: 'OVERVIEW', onSelect: () => {} })
        )
      );
    });
  };

  try {
    // 1. Connected but unverified -> hides Alpha Feed, Submit Alpha, Review Queue
    await renderWithSession({
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'DynWallet1111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: false,
      tier: 'pro',
      membershipTier: 'pro',
      isAdmin: true,
    });
    assert.equal(container.querySelector('[data-testid="tab-alpha-feed"]'), null);
    assert.equal(container.querySelector('[data-testid="tab-submit-alpha"]'), null);
    assert.equal(container.querySelector('[data-testid="tab-review-queue"]'), null);

    // 2. Verified Member -> Alpha Feed appears
    await renderWithSession({
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'DynWallet1111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      membershipTier: 'member',
      isAdmin: false,
    });
    assert.ok(container.querySelector('[data-testid="tab-alpha-feed"]'));
    assert.equal(container.querySelector('[data-testid="tab-submit-alpha"]'), null);

    // 3. Upgraded to PRO -> Submit Alpha appears
    await renderWithSession({
      ...DISCONNECTED_AUTH_SESSION,
      walletAddress: 'DynWallet1111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'pro',
      membershipTier: 'pro',
      isAdmin: false,
    });
    assert.ok(container.querySelector('[data-testid="tab-alpha-feed"]'));
    assert.ok(container.querySelector('[data-testid="tab-submit-alpha"]'));
  } finally {
    await act(async () => root.unmount());
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});
