import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';

const dom = installDomShim();
const ls = new Map();
const storageMock = {
  getItem: (k) => (ls.has(k) ? ls.get(k) : null),
  setItem: (k, v) => ls.set(k, String(v)),
  removeItem: (k) => ls.delete(k),
  clear: () => ls.clear(),
};
globalThis.localStorage = storageMock;
globalThis.sessionStorage = storageMock;
dom.window.localStorage = storageMock;
dom.window.sessionStorage = storageMock;
dom.window.setTimeout = setTimeout;
dom.window.clearTimeout = clearTimeout;
globalThis.window = dom.window;
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { AccountDrawerProvider, useOptionalAccountDrawer } = await import(
  '../../src/context/AccountDrawerContext.tsx'
);
const { AccountDrawer } = await import('../../src/components/account/AccountDrawer.tsx');
const { DashboardSidebar, DASHBOARD_NAV_ITEMS } = await import(
  '../../src/components/dashboard/DashboardSidebar.tsx'
);
const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
const { DISCONNECTED_AUTH_SESSION } = await import('../../src/lib/auth/sessionState.ts');

const EXPECTED_ORDER = [
  { id: 'OVERVIEW', testId: 'tab-overview', label: 'Overview' },
  { id: 'RAIDS', testId: 'tab-raids', label: 'Raids' },
  { id: 'STAKE', testId: 'tab-stake', label: 'Stake / Go PRO' },
  { id: 'ALPHA_FEED', testId: 'tab-alpha-feed', label: 'Alpha Feed' },
  { id: 'SUBMIT_ALPHA', testId: 'tab-submit-alpha', label: 'Submit Alpha' },
  { id: 'REVIEW_QUEUE', testId: 'tab-review-queue', label: 'Review Queue' },
  { id: 'ACCOUNT_HISTORY', testId: 'tab-account-history', label: 'Account & History' },
];

test('Sidebar ordering matches exact 7-item specification with Alpha Feed immediately after Stake / Go PRO', () => {
  assert.deepEqual(
    DASHBOARD_NAV_ITEMS.map((item) => ({
      id: item.id,
      testId: item.testId,
      label: item.label,
    })),
    EXPECTED_ORDER
  );
});

test('Sidebar renders exact DOM order and role-based permissions across all roles', async () => {
  const roleCases = [
    {
      name: 'Guest',
      session: DISCONNECTED_AUTH_SESSION,
      expectedTestIds: ['tab-overview', 'tab-raids', 'tab-stake'],
    },
    {
      name: 'Connected unverified',
      session: {
        ...DISCONNECTED_AUTH_SESSION,
        walletAddress: 'UnverWallet111111111111111111111111111111111',
        walletConnected: true,
        cryptoVerified: false,
        tier: 'pro',
        membershipTier: 'pro',
        isAdmin: true,
      },
      expectedTestIds: ['tab-overview', 'tab-raids', 'tab-stake'],
    },
    {
      name: 'Verified Free',
      session: {
        ...DISCONNECTED_AUTH_SESSION,
        walletAddress: 'FreeWallet111111111111111111111111111111111',
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        membershipTier: 'free',
        isAdmin: false,
      },
      expectedTestIds: ['tab-overview', 'tab-raids', 'tab-stake', 'tab-account-history'],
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
      expectedTestIds: [
        'tab-overview',
        'tab-raids',
        'tab-stake',
        'tab-alpha-feed',
        'tab-account-history',
      ],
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
      expectedTestIds: [
        'tab-overview',
        'tab-raids',
        'tab-stake',
        'tab-alpha-feed',
        'tab-submit-alpha',
        'tab-account-history',
      ],
    },
    {
      name: 'Admin (free tier)',
      session: {
        ...DISCONNECTED_AUTH_SESSION,
        walletAddress: 'AdmnWallet111111111111111111111111111111111',
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        membershipTier: 'free',
        isAdmin: true,
      },
      expectedTestIds: [
        'tab-overview',
        'tab-raids',
        'tab-stake',
        'tab-alpha-feed',
        'tab-submit-alpha',
        'tab-review-queue',
        'tab-account-history',
      ],
    },
  ];

  for (const role of roleCases) {
    const container = dom.document.createElement('div');
    dom.document.body.appendChild(container);
    let root;
    await act(async () => {
      root = ReactDOMClient.createRoot(container);
      root.render(
        React.createElement(
          GenesisContext.Provider,
          { value: { authSession: role.session } },
          React.createElement(DashboardSidebar, { active: 'OVERVIEW', onSelect: () => {} })
        )
      );
    });

    try {
      const nav = container.querySelector('nav');
      const navButtons = Array.from(nav.querySelectorAll('button')).filter((el) =>
        el.getAttribute('data-testid')?.startsWith('tab-')
      );
      assert.deepEqual(
        navButtons.map((el) => el.getAttribute('data-testid')),
        role.expectedTestIds,
        `${role.name} DOM order and visibility mismatch`
      );
    } finally {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    }
  }
});

test('Sidebar Account & History opens AccountDrawer to HISTORY tab and closes mobile sidebar', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/campaigns')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [] }) };
    }
    if (u.includes('/api/alpha-submissions')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, submissions: [] }) };
    }
    if (u.includes('/api/ledger')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, entries: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const session = {
    ...DISCONNECTED_AUTH_SESSION,
    walletAddress: 'FreeWallet111111111111111111111111111111111',
    walletConnected: true,
    cryptoVerified: true,
    tier: 'guest',
    membershipTier: 'free',
    isAdmin: false,
  };

  let drawerState = null;
  function DrawerProbe() {
    drawerState = useOptionalAccountDrawer();
    return null;
  }

  const selectedWorkspaces = [];
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(
      React.createElement(
        GenesisContext.Provider,
        {
          value: {
            authSession: session,
            connected: true,
            publicKeyBase58: session.walletAddress,
            shortAddress: 'Free...1111',
            tier: { id: 'FREE' },
            isAdmin: false,
            isUnlocked: false,
            alphas: [],
            favorites: [],
            portfolio: [],
          },
        },
        React.createElement(
          AccountDrawerProvider,
          null,
          React.createElement(DrawerProbe),
          React.createElement(DashboardSidebar, {
            active: 'OVERVIEW',
            onSelect: (ws) => selectedWorkspaces.push(ws),
          }),
          React.createElement(AccountDrawer, { campaignsOverride: [] })
        )
      )
    );
  });

  try {
    // Open mobile sidebar first
    const mobileTrigger = container.querySelector('[data-testid="mobile-nav-trigger"]');
    assert.ok(mobileTrigger);
    await act(async () => {
      mobileTrigger.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(mobileTrigger.getAttribute('aria-expanded'), 'true');

    // Click Account & History inside sidebar
    const accountHistoryBtn = container.querySelector('[data-testid="tab-account-history"]');
    assert.ok(accountHistoryBtn);
    await act(async () => {
      accountHistoryBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });

    assert.equal(drawerState?.isOpen, true);
    assert.equal(drawerState?.activeTab, 'HISTORY');
    assert.equal(mobileTrigger.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(selectedWorkspaces, []);

    // Direct navigation to Raids still works and closes mobile menu
    await act(async () => {
      mobileTrigger.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    const raidsBtn = container.querySelector('[data-testid="tab-raids"]');
    await act(async () => {
      raidsBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.deepEqual(selectedWorkspaces, ['RAIDS']);
    assert.equal(mobileTrigger.getAttribute('aria-expanded'), 'false');
  } finally {
    await act(async () => root.unmount());
    if (container.parentNode) container.parentNode.removeChild(container);
    globalThis.fetch = origFetch;
  }
});

test('Overview Getting Started card has no bottom quick-action button row', async () => {
  storageMock.clear();
  const wallet = 'AdmnWallet111111111111111111111111111111111';
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;

  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(
      React.createElement(DashboardOverview, {
        connected: true,
        walletAddress: wallet,
        shortAddress: 'Admn...1111',
        tier: { id: 'PRO' },
        isUnlocked: true,
        isAdmin: true,
        isVerified: true,
        authSession: {
          walletAddress: wallet,
          walletConnected: true,
          cryptoVerified: true,
          tier: 'pro',
          membershipTier: 'pro',
          isAdmin: true,
          telegramConnected: false,
          onboardingComplete: false,
        },
        alphas: [],
        campaigns: [],
        onSelectTab: () => {},
      })
    );
  });

  try {
    assert.equal(container.querySelector('[data-testid="overview-quick-actions"]'), null);
    assert.ok(container.querySelector('[data-testid="onboarding-checklist"]'));
  } finally {
    await act(async () => root.unmount());
    if (container.parentNode) container.parentNode.removeChild(container);
  }
});
