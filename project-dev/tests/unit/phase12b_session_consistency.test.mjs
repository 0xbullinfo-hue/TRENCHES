import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';

const dom = installDomShim();
globalThis.window = dom.window;
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { ProProgressBar } = await import('../../src/components/dashboard/ProProgressBar.tsx');
const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
const { DashboardSidebar } = await import('../../src/components/dashboard/DashboardSidebar.tsx');
const { DISCONNECTED_AUTH_SESSION, formatMembershipStripLabel } = await import(
  '../../src/lib/auth/sessionState.ts'
);

async function mount(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(element);
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Phase 12B [1/4]: formatMembershipStripLabel matches D1 access for Admin without PRO, Admin+Member, and Admin+PRO', () => {
  assert.equal(
    formatMembershipStripLabel({
      ...DISCONNECTED_AUTH_SESSION,
      walletConnected: true,
      walletAddress: 'AdminWallet',
      cryptoVerified: true,
      isAdmin: true,
      tier: 'guest',
    }),
    'ADMIN ACCESS · FULL PLATFORM ACCESS'
  );
  assert.equal(
    formatMembershipStripLabel({
      ...DISCONNECTED_AUTH_SESSION,
      walletConnected: true,
      walletAddress: 'AdminWallet',
      cryptoVerified: true,
      isAdmin: true,
      tier: 'member',
    }),
    'ADMIN + MEMBER ACTIVE · FULL PLATFORM ACCESS'
  );
  assert.equal(
    formatMembershipStripLabel({
      ...DISCONNECTED_AUTH_SESSION,
      walletConnected: true,
      walletAddress: 'AdminWallet',
      cryptoVerified: true,
      isAdmin: true,
      tier: 'pro',
    }),
    'ADMIN + PRO ACTIVE · FULL PLATFORM ACCESS'
  );
});

test('Phase 12B [2/4]: ProProgressBar grants Admin full access independently, shows PRO VERIFICATION UNAVAILABLE for unknown state, and never classifies Member as PRO', async () => {
  const origFetch = globalThis.fetch;
  let stakeStatusPayload = {
    current_tier: 'unknown',
    eligible_for_pro: true,
    gap_to_pro_usd: 0,
    thresholds: {
      pro: { usd_target: 100 },
      twap_source: 'unavailable',
      stale: true,
    },
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/stake/status')) {
      return {
        ok: true,
        json: async () => stakeStatusPayload,
      };
    }
    return { ok: false, json: async () => ({}) };
  };

  try {
    // 1. Verified Admin retains full Admin access even if membershipTier is unknown and StakePoint oracle is unavailable
    const adminView = await mount(
      React.createElement(
        GenesisContext.Provider,
        {
          value: {
            connected: true,
            publicKeyBase58: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
            demoEnabled: false,
            demoPreset: 'live',
            authSession: {
              ...DISCONNECTED_AUTH_SESSION,
              walletConnected: true,
              walletAddress: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
              cryptoVerified: true,
              isAdmin: true,
              tier: 'guest',
              membershipTier: 'unknown',
            },
          },
        },
        React.createElement(ProProgressBar, { isPro: false })
      )
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const adminText = adminView.container.textContent || '';
    assert.ok(adminText.includes('ADMIN ACCESS · FULL PLATFORM ACCESS'));
    assert.equal(adminText.includes('PRO TIER UNLOCKED'), false);
    assert.equal(adminText.includes('Instant Telegram Calls Active'), false);
    assert.equal(adminText.includes('PRO VERIFICATION UNAVAILABLE'), false);
    await adminView.unmount();

    // 2. Non-Admin with unknown membershipTier / stale oracle refuses PRO and shows PRO VERIFICATION UNAVAILABLE
    const unknownView = await mount(
      React.createElement(
        GenesisContext.Provider,
        {
          value: {
            connected: true,
            publicKeyBase58: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
            demoEnabled: false,
            demoPreset: 'live',
            authSession: {
              ...DISCONNECTED_AUTH_SESSION,
              walletConnected: true,
              walletAddress: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
              cryptoVerified: true,
              isAdmin: false,
              tier: 'guest',
              membershipTier: 'unknown',
            },
          },
        },
        React.createElement(ProProgressBar, { isPro: false })
      )
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const unknownText = unknownView.container.textContent || '';
    assert.equal(unknownText.includes('PRO TIER UNLOCKED'), false);
    assert.equal(unknownText.includes('Instant Telegram Calls Active'), false);
    assert.ok(unknownText.includes('PRO VERIFICATION UNAVAILABLE'));
    assert.equal(unknownView.container.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow'), '0');
    await unknownView.unmount();

    // 3. Verified Member is never classified as PRO
    stakeStatusPayload = {
      current_tier: 'member',
      eligible_for_pro: false,
      gap_to_pro_usd: 100,
      thresholds: {
        pro: { usd_target: 100 },
        twap_source: 'dexscreener',
        stale: false,
      },
    };
    const memberView = await mount(
      React.createElement(
        GenesisContext.Provider,
        {
          value: {
            connected: true,
            publicKeyBase58: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
            demoEnabled: false,
            demoPreset: 'live',
            authSession: {
              ...DISCONNECTED_AUTH_SESSION,
              walletConnected: true,
              walletAddress: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
              cryptoVerified: true,
              isAdmin: false,
              tier: 'member',
              membershipTier: 'member',
            },
          },
        },
        React.createElement(ProProgressBar, { isPro: false })
      )
    );
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const memberText = memberView.container.textContent || '';
    assert.equal(memberText.includes('PRO TIER UNLOCKED'), false);
    assert.ok(memberText.includes('PRO TIER UNLOCK PROGRESS'));
    await memberView.unmount();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 12B [3/4]: ProProgressBar only shows Instant Telegram Calls Active when PRO and Telegram are both active', async () => {
  const unlinked = await mount(
    React.createElement(ProProgressBar, { isPro: true, telegramConnected: false })
  );
  try {
    assert.ok(unlinked.container.textContent.includes('PRO TIER UNLOCKED'));
    assert.equal(
      unlinked.container.textContent.includes('Instant Telegram Calls Active'),
      false
    );
    assert.ok(
      unlinked.container.textContent.includes('Link Telegram for Alerts')
    );
  } finally {
    await unlinked.unmount();
  }

  const linked = await mount(
    React.createElement(ProProgressBar, { isPro: true, telegramConnected: true })
  );
  try {
    assert.ok(
      linked.container.textContent.includes('Maximum Alpha & Instant Telegram Calls Active')
    );
  } finally {
    await linked.unmount();
  }
});

test('Phase 12B [4/4]: Overview and DashboardSidebar stay synchronized under one authoritative AuthSession snapshot', async () => {
  const proSession = {
    ...DISCONNECTED_AUTH_SESSION,
    walletConnected: true,
    walletAddress: 'SyncWallet1111111111111111111111111111111111',
    cryptoVerified: true,
    tier: 'pro',
    membershipTier: 'pro',
    isAdmin: false,
    stakedAmount: 30000,
    tokenSymbol: 'Tokens',
    telegramConnected: true,
  };

  const view = await mount(
    React.createElement(
      GenesisContext.Provider,
      {
        value: {
          connected: true,
          publicKeyBase58: proSession.walletAddress,
          authSession: proSession,
          demoEnabled: false,
          demoPreset: 'live',
        },
      },
      React.createElement(
        'div',
        null,
        React.createElement(DashboardSidebar, { active: 'OVERVIEW', onSelect: () => {} }),
        React.createElement(DashboardOverview, {
          connected: true,
          walletAddress: proSession.walletAddress,
          shortAddress: 'Sync...1111',
          tier: { id: 'PRO' },
          isUnlocked: true,
          isVerified: true,
          authSession: proSession,
          alphas: [],
          campaigns: [],
          onSelectTab: () => {},
        })
      )
    )
  );

  try {
    assert.ok(view.container.querySelector('[data-testid="tab-alpha-feed"]'));
    assert.ok(view.container.querySelector('[data-testid="tab-submit-alpha"]'));
    assert.equal(view.container.querySelector('[data-testid="tab-review-queue"]'), null);
    assert.ok(view.container.textContent.includes('PRO ACTIVE'));
    assert.ok(view.container.textContent.includes('Telegram: Connected'));
  } finally {
    await view.unmount();
  }
});
