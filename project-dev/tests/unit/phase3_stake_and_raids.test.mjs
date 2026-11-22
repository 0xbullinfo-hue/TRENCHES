import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
const shims = installBrowserShims(dom, 'http://localhost:3008/dashboard');
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = React;

const {
  WalletContext: SolanaWalletContext,
  makeMockGenesisContext,
  makeSampleCampaign,
  makeMockPublicKey,
  makeMockWalletContext,
} = await import('./helpers/campaign_card_harness.tsx');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { StakeForm } = await import('../../src/components/stake/StakeForm.tsx');
const { StakeClientView } = await import('../../src/components/stake/StakeClientView.tsx');
const { CampaignCard } = await import('../../src/components/campaigns/CampaignCard.tsx');
const { IncubatorHub } = await import('../../src/components/dashboard/IncubatorHub.tsx');
const { buildOverviewModel } = await import('../../src/lib/dashboard/overviewModel.ts');

const WALLET_A = '11111111111111111111111111111111';

function makeInitialStakeData(overrides = {}) {
  return {
    wallet: WALLET_A,
    current_tier: 'member',
    stake: {
      amount_raw: '0',
      amount_genesis: 0,
      amount_usd: 0,
      staked_at: null,
      unlocks_at: null,
      days_remaining: 0,
      status: 'none',
    },
    thresholds: {
      pro: {
        genesis_usd_price: 0.01,
        token_amount: '25000',
      },
    },
    eligible_for_pro: false,
    gap_to_pro_usd: 250,
    stakepoint: {
      configured: true,
      program_configured: true,
      pool_configured: true,
    },
    ...overrides,
  };
}

async function mountNode(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  let current = element;
  await act(async () => {
    root.render(current);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return {
    container,
    async update(nextEl) {
      current = nextEl;
      await act(async () => {
        root.render(current);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 25));
      });
    },
    async flush(ms = 30) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
    },
    async cleanup() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Amendment 04 §8.3 & §12.4 [1/4]: Verified Stake renders single LOCK TOKENS CTA, required copy, PRO BENEFITS, cooldown footer, and zero verification banners', async () => {
  const genesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    needsSignature: false,
    verificationState: 'VERIFIED',
    balance: 100000,
    tier: { id: 'LAB_MEMBER', label: 'Member', rank: 1, multiplier: 1, minTokens: 1, minUsd: 20, perks: [] },
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      expiresAt: '2026-12-01T00:00:00.000Z',
    },
  });

  const view = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      {
        value: makeMockWalletContext({
          connected: true,
          publicKey: makeMockPublicKey(WALLET_A),
        }),
      },
      React.createElement(
        GenesisContext.Provider,
        { value: genesis },
        React.createElement(StakeClientView, {
          initialData: makeInitialStakeData(),
          embedded: true,
        })
      )
    )
  );

  try {
    const text = view.container.textContent || '';
    assert.ok(text.includes('UNLOCK PRO ACCESS'));
    assert.ok(text.includes('CURRENT STATUS'));
    assert.ok(text.includes('MEMBER'));
    assert.ok(text.includes('250 USD EQUIVALENT STAKED · 90-DAY LOCK'));
    assert.ok(text.includes('AMOUNT TO STAKE'));
    assert.ok(text.includes('PRO BENEFITS'));
    assert.ok(text.includes('Alpha Calls access'));
    assert.ok(text.includes('Max Alpha access'));
    assert.ok(text.includes('PRO Alpha submissions'));
    assert.ok(text.includes('Real-time Telegram signals'));
    assert.ok(text.includes('Automated TP/SL alerts'));
    assert.ok(text.includes('Unstake · subject to 90-day cooldown'));

    const lockBtns = view.container.querySelectorAll('[data-testid="lock-tokens-btn"]');
    assert.equal(lockBtns.length, 1, 'Verified Stake must expose exactly one LOCK TOKENS action');
    assert.ok(lockBtns[0].textContent.includes('LOCK TOKENS'));
    assert.equal(view.container.querySelector('[data-testid="overview-alert-verify-wallet"]'), null);
    assert.ok(!text.includes('Verify Wallet') && !text.includes('Authenticate'));
  } finally {
    await view.cleanup();
  }
});

test('Amendment 04 §8.4 & §12.4 [2/4]: Pending tx disables LOCK TOKENS & prevents double-click, rejection restores CTA with inline error, success updates membership without reload', async () => {
  const origFetch = globalThis.fetch;
  let txCallCount = 0;
  let refreshSessionCount = 0;
  let refreshAllCount = 0;
  let resolvePendingTx;
  let rejectNextTx = true;
  let reloadCalled = false;
  const origReload = dom.window.location?.reload;
  if (dom.window.location) {
    dom.window.location.reload = () => {
      reloadCalled = true;
    };
  }

  let serverTier = 'member';
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/stake/confirm')) {
      serverTier = 'pro';
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, tier: 'pro' }),
      };
    }
    if (u.includes('/api/stake/status')) {
      return {
        ok: true,
        status: 200,
        json: async () =>
          makeInitialStakeData({
            current_tier: serverTier,
            gap_to_pro_usd: serverTier === 'pro' ? 0 : 250,
            stake: {
              amount_raw: serverTier === 'pro' ? '25000000000' : '0',
              amount_genesis: serverTier === 'pro' ? 25000 : 0,
              amount_usd: serverTier === 'pro' ? 250 : 0,
              staked_at: serverTier === 'pro' ? '2026-11-22T00:00:00.000Z' : null,
              unlocks_at: serverTier === 'pro' ? '2027-02-20T00:00:00.000Z' : null,
              days_remaining: serverTier === 'pro' ? 90 : 0,
              status: serverTier === 'pro' ? 'active' : 'none',
            },
          }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const genesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    needsSignature: false,
    verificationState: 'VERIFIED',
    balance: 100000,
    tier: { id: 'LAB_MEMBER', label: 'Member', rank: 1, multiplier: 1, minTokens: 1, minUsd: 20, perks: [] },
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      expiresAt: '2026-12-01T00:00:00.000Z',
    },
    refreshAuthSession: async () => {
      refreshSessionCount += 1;
      return genesis.authSession;
    },
    refreshAll: async () => {
      refreshAllCount += 1;
    },
  });

  const onSubmitStakeTransaction = () => {
    txCallCount += 1;
    if (rejectNextTx) {
      return Promise.reject(new Error('User rejected the request.'));
    }
    return new Promise((resolve) => {
      resolvePendingTx = resolve;
    });
  };

  const view = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      {
        value: makeMockWalletContext({
          connected: true,
          publicKey: makeMockPublicKey(WALLET_A),
        }),
      },
      React.createElement(
        GenesisContext.Provider,
        { value: genesis },
        React.createElement(StakeClientView, {
          initialData: makeInitialStakeData(),
          embedded: true,
          onSubmitStakeTransaction,
        })
      )
    )
  );

  try {
    const form = view.container.querySelector('[data-testid="stake-verified-form"]');
    assert.ok(form);

    // 1. Wallet rejection shows inline error and re-enables single button
    await act(async () => {
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 30));
    });
    assert.equal(txCallCount, 1);
    const errEl = view.container.querySelector('[data-testid="stake-tx-error"]');
    assert.ok(errEl, 'Inline error must render on wallet rejection');
    assert.match(errEl.textContent, /Transaction cancelled in wallet/i);
    assert.equal(view.container.querySelector('[data-testid="lock-tokens-btn"]').disabled, false);

    // 2. Pending tx disables button, shows PROCESSING..., and blocks double-click duplicate submissions
    rejectNextTx = false;
    await act(async () => {
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(txCallCount, 2, 'Rapid double-submit must invoke transaction executor only once per attempt');
    const pendingBtn = view.container.querySelector('[data-testid="lock-tokens-btn"]');
    assert.equal(pendingBtn.disabled, true);
    assert.ok(pendingBtn.textContent.includes('PROCESSING...'));

    // 3. Successful stake refreshes membership state without page reload
    resolvePendingTx('5Ver7CJ4d1k6JvJm9JuG8F7z6kXn1sYQp2w3e4r5t6y7u8i9o0p');
    await view.flush(50);

    assert.equal(reloadCalled, false, 'Successful stake must update membership without page reload');
    assert.ok(refreshSessionCount >= 1, 'Canonical auth session must refresh on stake success');
    assert.ok(refreshAllCount >= 1, 'Dashboard state must refresh on stake success');
    assert.ok(view.container.textContent.includes('PRO MEMBERSHIP ACTIVE'));
  } finally {
    await view.cleanup();
    globalThis.fetch = origFetch;
    if (dom.window.location && origReload) dom.window.location.reload = origReload;
  }
});

test('Amendment 04 §9 [3/4]: Admin displays Admin access on Overview and actual non-faked stake status on Stake', async () => {
  const adminSession = {
    walletAddress: WALLET_A,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'guest',
    membershipTier: 'free',
    isAdmin: true,
    tierExpiresAt: null,
    telegramConnected: false,
    onboardingComplete: false,
    expiresAt: '2026-12-01T00:00:00.000Z',
  };
  const overview = buildOverviewModel({
    authSession: adminSession,
    hasExpiredProStake: false,
    alphas: [],
    campaigns: [],
  });
  assert.equal(overview.membershipLabel, 'ADMIN ACCESS · FULL RESEARCH DESK ACCESS');

  const genesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    isAdmin: true,
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'PRO', label: 'Pro', rank: 2, multiplier: 2, minTokens: 0, minUsd: 0, perks: [] },
    authSession: adminSession,
  });

  const stakeView = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      {
        value: makeMockWalletContext({
          connected: true,
          publicKey: makeMockPublicKey(WALLET_A),
        }),
      },
      React.createElement(
        GenesisContext.Provider,
        { value: genesis },
        React.createElement(StakeClientView, {
          initialData: makeInitialStakeData({ current_tier: 'free' }),
          embedded: true,
        })
      )
    )
  );

  try {
    assert.ok(stakeView.container.textContent.includes('ADMIN (NO ACTIVE STAKE)'));
    assert.ok(stakeView.container.textContent.includes('No active stake'));
  } finally {
    await stakeView.cleanup();
  }
});

test('Amendment 04 §10 [4/4]: Raids CampaignCard removes in-card verification buttons, enforces nofollow Go to Post, preserves raidId on guest/unverified SUBMIT PROOF, and never auto-submits', async () => {
  const origFetch = globalThis.fetch;
  const fetchCalls = [];
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), method: init?.method || 'GET' });
    return { ok: false, status: 401, json: async () => ({ authenticated: false }) };
  };

  shims.sessionStorage.clear();
  const camp = makeSampleCampaign({ id: 'camp-phase3-raid', tweetUrl: 'https://x.com/TrenchLabsHQ/status/999111222' });
  const guestCalls = [];
  const redirectCalls = [];

  // 1. Disconnected guest card
  const guestView = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: false, publicKey: null }) },
      React.createElement(
        GenesisContext.Provider,
        { value: makeMockGenesisContext({ connected: false, publicKeyBase58: null }) },
        React.createElement(CampaignCard, {
          campaign: camp,
          isSelected: false,
          onGuestSubmitProof: (id) => guestCalls.push(id),
        })
      )
    )
  );

  try {
    const html = guestView.container.textContent || '';
    assert.ok(!html.includes('Authenticate'), 'Must not render in-card Authenticate button');
    assert.ok(!html.includes('Retry Auth'), 'Must not render in-card Retry Auth button');
    const buttons = guestView.container.querySelectorAll('button');
    assert.equal(
      Array.from(buttons).filter((b) => /Connect Wallet/i.test(b.textContent || '')).length,
      0,
      'Must not render separate Connect Wallet button inside CampaignCard'
    );

    const goPostLink = guestView.container.querySelector('[data-testid="raid-go-to-post-camp-phase3-raid"]');
    assert.ok(goPostLink, 'Go to Post anchor must exist');
    assert.equal(goPostLink.getAttribute('target'), '_blank');
    assert.equal(goPostLink.getAttribute('rel'), 'noopener noreferrer nofollow');
    assert.equal(shims.sessionStorage.length, 0);

    const submitProofBtn = guestView.container.querySelector('[data-testid="raid-submit-proof-camp-phase3-raid"]');
    assert.ok(submitProofBtn);
    assert.ok(submitProofBtn.textContent.includes('SUBMIT PROOF'));
    await act(async () => {
      submitProofBtn.click();
    });
    assert.deepEqual(guestCalls, ['camp-phase3-raid']);
    assert.equal(
      fetchCalls.filter((c) => c.url.includes('/challenge') || c.url.includes('/submit')).length,
      0
    );
  } finally {
    await guestView.cleanup();
  }

  // 2. Connected-but-unverified card -> triggers Overview redirect callback, selected card shows highlight without auto-submitting
  const unverifiedView = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      {
        value: makeMockWalletContext({
          connected: true,
          publicKey: makeMockPublicKey(WALLET_A),
          signMessage: async () => new Uint8Array(64),
        }),
      },
      React.createElement(
        GenesisContext.Provider,
        {
          value: makeMockGenesisContext({
            connected: true,
            publicKeyBase58: WALLET_A,
            needsSignature: true,
            verificationState: 'CONNECTED_UNVERIFIED',
          }),
        },
        React.createElement(CampaignCard, {
          campaign: camp,
          isSelected: true,
          onRequireVerificationRedirect: (id) => redirectCalls.push(id),
        })
      )
    )
  );

  try {
    const selectedBadge = unverifiedView.container.querySelector(
      '[data-testid="raid-selected-indicator-camp-phase3-raid"]'
    );
    assert.ok(selectedBadge, 'Returned/selected raid must highlight raid context');
    const submitBtn = unverifiedView.container.querySelector(
      '[data-testid="raid-submit-proof-camp-phase3-raid"]'
    );
    assert.ok(submitBtn);
    await act(async () => {
      submitBtn.click();
    });
    assert.deepEqual(redirectCalls, ['camp-phase3-raid']);
    assert.equal(
      fetchCalls.filter((c) => c.url.includes('/challenge') || c.url.includes('/submit')).length,
      0,
      'Must never auto-submit proof without verified explicit re-trigger'
    );
  } finally {
    await unverifiedView.cleanup();
    globalThis.fetch = origFetch;
  }

  // Ensure IncubatorHub import stays referenced cleanly
  assert.equal(typeof IncubatorHub, 'function');
});
