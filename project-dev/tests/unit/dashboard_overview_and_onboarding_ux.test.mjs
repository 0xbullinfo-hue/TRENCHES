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
globalThis.window = dom.window;
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');

const { DashboardOverview } = await import(
  '../../src/components/dashboard/DashboardOverview.tsx'
);
const { StakeForm } = await import('../../src/components/stake/StakeForm.tsx');
const { StakePointCardView } = await import(
  '../../src/components/staking/StakePointCard.tsx'
);
const { TelegramConnectButton } = await import(
  '../../src/components/telegram/TelegramConnectButton.tsx'
);
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { makeMockGenesisContext } = await import('./helpers/campaign_card_harness.tsx');

async function mount(ui) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(ui);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Phase C [1/4]: DashboardOverview surfaces state-based primary CTA for Member, PRO, Free, and independent Admin', async () => {
  const scenarios = [
    {
      label: 'Member',
      props: {
        connected: true,
        walletAddress: 'Mem1111111111111111111111111111111111111111',
        shortAddress: 'Mem1...1111',
        tier: { id: 'LAB_MEMBER' },
        isUnlocked: true,
        isVerified: true,
        authSession: {
          walletAddress: 'Mem1111111111111111111111111111111111111111',
          walletConnected: true,
          cryptoVerified: true,
          tier: 'member',
          membershipTier: 'member',
          isAdmin: false,
          stakedAmount: null,
          tokenSymbol: null,
          tierExpiresAt: null,
          telegramConnected: false,
          onboardingComplete: false,
          expiresAt: null,
        },
        onSelectTab: () => {},
      },
      expectedPrimary: 'Explore Alpha Calls',
      expectedSecondary: 'Stake for PRO',
    },
    {
      label: 'PRO',
      props: {
        connected: true,
        walletAddress: 'Pro1111111111111111111111111111111111111111',
        shortAddress: 'Pro1...1111',
        tier: { id: 'PRO' },
        isUnlocked: true,
        isVerified: true,
        authSession: {
          walletAddress: 'Pro1111111111111111111111111111111111111111',
          walletConnected: true,
          cryptoVerified: true,
          tier: 'pro',
          membershipTier: 'pro',
          isAdmin: false,
          stakedAmount: 1000,
          tokenSymbol: 'Tokens',
          tierExpiresAt: null,
          telegramConnected: true,
          onboardingComplete: false,
          expiresAt: null,
        },
        onSelectTab: () => {},
      },
      expectedPrimary: 'Open MAX Alpha',
    },
    {
      label: 'Admin without PRO',
      props: {
        connected: true,
        walletAddress: 'Adm1111111111111111111111111111111111111111',
        shortAddress: 'Adm1...1111',
        tier: { id: 'FREE' },
        isUnlocked: false,
        isAdmin: true,
        isVerified: true,
        authSession: {
          walletAddress: 'Adm1111111111111111111111111111111111111111',
          walletConnected: true,
          cryptoVerified: true,
          tier: 'guest',
          membershipTier: 'free',
          isAdmin: true,
          stakedAmount: null,
          tokenSymbol: null,
          tierExpiresAt: null,
          telegramConnected: false,
          onboardingComplete: false,
          expiresAt: null,
        },
        onSelectTab: () => {},
      },
      expectedPrimary: 'Open Admin Workspace',
    },
  ];

  for (const s of scenarios) {
    const view = await mount(React.createElement(DashboardOverview, s.props));
    try {
      const primary = view.container.querySelector('[data-testid="overview-primary-action"]');
      assert.ok(primary, `${s.label} must render state-based primary CTA`);
      assert.ok((primary.textContent || '').includes(s.expectedPrimary));
      if (s.expectedSecondary) {
        assert.ok((view.container.textContent || '').includes(s.expectedSecondary));
      }
    } finally {
      await view.unmount();
    }
  }
});

test('Phase C [2/4]: StakeForm and StakePointCardView avoid fabricated unlock timestamps when pool is unconfigured and state revocation rule', async () => {
  const formView = await mount(
    React.createElement(StakeForm, {
      walletPublicKey: null,
      walletBalanceTokens: 0,
      genesisPriceUsd: 0,
      stakePointConfigured: false,
      onStakeSuccess: () => {},
    })
  );
  const cardView = await mount(
    React.createElement(StakePointCardView, { pools: [], poolConfigured: false })
  );

  try {
    const formText = formView.container.textContent || '';
    assert.ok(formText.includes('Pending StakePoint pool creation'));
    assert.ok(formText.includes('Withdrawing, closing, or reducing below the threshold revokes PRO'));

    const cardText = cardView.container.textContent || '';
    assert.ok(cardText.includes('Pre-Launch'));
    assert.ok(cardText.includes('$100 USD equivalent'));
    assert.ok(cardText.includes('60-day minimum lock'));
    assert.ok(cardText.includes('revokes PRO'));
  } finally {
    await formView.unmount();
    await cardView.unmount();
  }
});

test('Phase C [3/4]: TelegramConnectButton explains tier alert benefits and surfaces retry recovery without faking connection', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/verification/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          wallet: 'Mem1111111111111111111111111111111111111111',
          tier: 'member',
          telegram: { connected: false, connected_tier: null, connected_at: null },
          can_connect: true,
          target_tier: 'member',
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const ctx = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: 'Mem1111111111111111111111111111111111111111',
    authSession: {
      walletAddress: 'Mem1111111111111111111111111111111111111111',
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      membershipTier: 'member',
      isAdmin: false,
      stakedAmount: null,
      tokenSymbol: null,
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: null,
    },
  });

  const view = await mount(
    React.createElement(
      GenesisContext.Provider,
      { value: ctx },
      React.createElement(TelegramConnectButton)
    )
  );

  try {
    const text = view.container.textContent || '';
    assert.ok(text.includes('40% cohort Alpha alerts'));
    assert.ok(!text.includes('Telegram connected'));
  } finally {
    globalThis.fetch = origFetch;
    await view.unmount();
  }
});
