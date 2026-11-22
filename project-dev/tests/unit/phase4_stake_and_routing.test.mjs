import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const require = createRequire(import.meta.url);
const { AppRouterContext } = require('next/dist/shared/lib/app-router-context.shared-runtime');

const dom = installDomShim();
const shims = installBrowserShims(dom, 'http://localhost:3008/dashboard?tab=STAKE');
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = React;

const {
  WalletContext: SolanaWalletContext,
  makeMockGenesisContext,
  makeMockPublicKey,
  makeMockWalletContext,
} = await import('./helpers/campaign_card_harness.tsx');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { VerificationDismissalProvider, useVerificationDismissal } = await import(
  '../../src/context/VerificationDismissalContext.tsx'
);
const { StakeClientView } = await import('../../src/components/stake/StakeClientView.tsx');
const { StakeForm } = await import('../../src/components/stake/StakeForm.tsx');
const { StakeRouteGuard } = await import('../../src/components/stake/StakeRouteGuard.tsx');
const { IncubatorHub } = await import('../../src/components/dashboard/IncubatorHub.tsx');
const { returnToKey, saveVerificationReturnTo, consumeVerificationReturnTo } = await import(
  '../../src/lib/verification-gate.ts'
);

const WALLET_A = '11111111111111111111111111111111';
const WALLET_B = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

function makeStakeData(overrides = {}) {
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

function makeMockRouter(replaced = []) {
  return {
    back: () => undefined,
    forward: () => undefined,
    refresh: () => undefined,
    push: (href) => replaced.push(`push:${href}`),
    replace: (href) => replaced.push(href),
    prefetch: async () => undefined,
  };
}

async function mountNode(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  await act(async () => {
    root.render(element);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 35));
  });
  return {
    container,
    async update(nextEl) {
      await act(async () => {
        root.render(nextEl);
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 30));
      });
    },
    async flush(ms = 40) {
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

test('Phase 4 [1/8]: Disconnected direct STAKE renders single CONNECT TO STAKE CTA with Ink Navy tokens and zero APR/TVL duplicate panels', async () => {
  dom.window.history.replaceState({}, '', 'http://localhost:3008/dashboard?tab=STAKE');
  let connectCount = 0;

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/campaigns')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [] }) };
    }
    return { ok: false, status: 401, json: async () => ({ authenticated: false }) };
  };

  const disconnectedGenesis = makeMockGenesisContext({
    connected: false,
    publicKeyBase58: null,
    verificationState: 'DISCONNECTED',
    connectWallet: () => {
      connectCount += 1;
    },
  });

  const view = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: false, publicKey: null }) },
      React.createElement(
        VerificationDismissalProvider,
        null,
        React.createElement(
          GenesisContext.Provider,
          { value: disconnectedGenesis },
          React.createElement(IncubatorHub)
        )
      )
    )
  );

  try {
    const disCard = view.container.querySelector('[data-testid="stake-disconnected-card"]');
    assert.ok(disCard, 'Disconnected STAKE must render stake-disconnected-card');
    assert.ok(disCard.className.includes('bg-ink-850'));

    const ctaBtns = view.container.querySelectorAll('[data-testid="connect-to-stake-btn"]');
    assert.equal(ctaBtns.length, 1, 'Disconnected STAKE must expose exactly one CONNECT TO STAKE CTA');
    assert.ok(ctaBtns[0].textContent.includes('CONNECT TO STAKE'));

    assert.equal(view.container.querySelector('[data-testid="lock-tokens-btn"]'), null);
    assert.equal(view.container.querySelector('[data-testid="overview-alert-verify-wallet"]'), null);
    const txt = view.container.textContent || '';
    assert.equal(txt.includes('LIVE STAKEPOINT APR'), false, 'No decorative APR panels');
    assert.equal(txt.includes('STAKE ON STAKEPOINT'), false, 'No duplicate DashboardStakingCard CTA');

    await act(async () => {
      ctaBtns[0].dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(connectCount, 1);
  } finally {
    await view.cleanup();
    globalThis.fetch = origFetch;
  }
});

test('Phase 4 [2/8]: StakeRouteGuard blocks StakeClientView mount on unverified, walletMismatch, and SSR post-disconnect transitions', async () => {
  shims.sessionStorage.clear();
  let childMounts = 0;
  function TrackedChild() {
    React.useEffect(() => {
      childMounts += 1;
    }, []);
    return React.createElement('div', { 'data-testid': 'protected-stake-child' }, 'MOUNTED');
  }

  let dismissalCtx = null;
  function SeedDismissal() {
    dismissalCtx = useVerificationDismissal();
    return null;
  }

  const replacedRoutes = [];
  const renderGuard = (genesisOverrides, expectedWallet = WALLET_A) =>
    React.createElement(
      AppRouterContext.Provider,
      { value: makeMockRouter(replacedRoutes) },
      React.createElement(
        VerificationDismissalProvider,
        null,
        React.createElement(SeedDismissal),
        React.createElement(
          GenesisContext.Provider,
          { value: makeMockGenesisContext(genesisOverrides) },
          React.createElement(StakeRouteGuard, { expectedWallet }, React.createElement(TrackedChild))
        )
      )
    );

  // 1. Connected-unverified -> saves returnTo, clears dismissal, redirects before child mounts
  const view = await mountNode(
    renderGuard({
      connected: true,
      publicKeyBase58: WALLET_A,
      needsSignature: true,
      verificationState: 'CONNECTED_UNVERIFIED',
      authChecking: false,
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: false,
        tier: 'guest',
      },
    })
  );

  try {
    assert.equal(childMounts, 0, 'Unverified session must never mount StakeClientView child');
    assert.ok(view.container.querySelector('[data-testid="stake-route-guard-loading"]'));
    assert.equal(replacedRoutes[0], '/dashboard');
    const saved = JSON.parse(shims.sessionStorage.getItem(returnToKey(WALLET_A)));
    assert.equal(saved.workspace, 'STAKE');

    // 2. Mismatched verified wallet against SSR expectedWallet -> saves WALLET_B returnTo and redirects
    await view.update(
      renderGuard({
        connected: true,
        publicKeyBase58: WALLET_B,
        needsSignature: false,
        verificationState: 'VERIFIED',
        authChecking: false,
        authSession: {
          walletAddress: WALLET_B,
          walletConnected: true,
          cryptoVerified: true,
          tier: 'member',
        },
      })
    );
    assert.equal(childMounts, 0, 'Mismatched wallet must never mount SSR expectedWallet stake child');
    assert.ok(replacedRoutes.includes('/dashboard'));
    assert.equal(
      JSON.parse(shims.sessionStorage.getItem(returnToKey(WALLET_B)))?.workspace,
      'STAKE'
    );

    // 3. Disconnected after SSR with expectedWallet -> redirects cleanly to /dashboard?tab=STAKE without mounting child
    await view.update(
      renderGuard({
        connected: false,
        publicKeyBase58: null,
        verificationState: 'DISCONNECTED',
        authChecking: false,
        authSession: {
          walletAddress: null,
          walletConnected: false,
          cryptoVerified: false,
          tier: 'guest',
        },
      })
    );
    assert.equal(childMounts, 0, 'Disconnected post-SSR session must not reveal stale expectedWallet Stake child');
    assert.ok(replacedRoutes.includes('/dashboard?tab=STAKE'));
  } finally {
    await view.cleanup();
  }
});

test('Phase 4 [3/8]: Unverified IncubatorHub STAKE intercepts before mount, returns once on verification without auto-tx, and clears returnTo on wallet switch', async () => {
  shims.sessionStorage.clear();
  dom.window.history.replaceState({}, '', 'http://localhost:3008/dashboard?tab=STAKE');
  const stakeConfirmCalls = [];

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/stake/confirm')) {
      stakeConfirmCalls.push(u);
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.includes('/api/campaigns')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [] }) };
    }
    if (u.includes('/api/stake/status')) {
      return { ok: true, status: 200, json: async () => makeStakeData() };
    }
    if (u.includes('/api/stakepoint/pools')) {
      return { ok: true, status: 200, json: async () => ({ configured: true, pools: [] }) };
    }
    return { ok: false, status: 401, json: async () => ({ authenticated: false }) };
  };

  const makeHubTree = (genesisOverrides) =>
    React.createElement(
      SolanaWalletContext.Provider,
      {
        value: makeMockWalletContext({
          connected: genesisOverrides.connected,
          publicKey: genesisOverrides.publicKeyBase58
            ? makeMockPublicKey(genesisOverrides.publicKeyBase58)
            : null,
        }),
      },
      React.createElement(
        VerificationDismissalProvider,
        null,
        React.createElement(
          GenesisContext.Provider,
          { value: makeMockGenesisContext(genesisOverrides) },
          React.createElement(IncubatorHub)
        )
      )
    );

  // 1. Unverified connected on ?tab=STAKE -> saves returnTo and routes to Overview
  const view = await mountNode(
    makeHubTree({
      connected: true,
      publicKeyBase58: WALLET_A,
      needsSignature: true,
      verificationState: 'CONNECTED_UNVERIFIED',
      authChecking: false,
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: false,
        tier: 'guest',
      },
    })
  );

  try {
    assert.equal(view.container.querySelector('[data-testid="stake-verified-form"]'), null);
    assert.ok(view.container.querySelector('[data-testid="overview-alert-verify-wallet"]'));
    const stored = JSON.parse(shims.sessionStorage.getItem(returnToKey(WALLET_A)));
    assert.equal(stored.workspace, 'STAKE');

    // 2. Wallet verifies on Overview -> consumes returnTo once, restores STAKE without auto-executing stake tx
    await view.update(
      makeHubTree({
        connected: true,
        publicKeyBase58: WALLET_A,
        needsSignature: false,
        verificationState: 'VERIFIED',
        authChecking: false,
        authSession: {
          walletAddress: WALLET_A,
          walletConnected: true,
          cryptoVerified: true,
          tier: 'member',
        },
      })
    );
    await view.flush(40);
    assert.ok(view.container.querySelector('[data-testid="stake-workspace"]'));
    assert.ok(view.container.querySelector('[data-testid="stake-verified-form"]'));
    assert.equal(shims.sessionStorage.getItem(returnToKey(WALLET_A)), null);
    assert.equal(stakeConfirmCalls.length, 0, 'Return to STAKE must never auto-execute stake tx');

    // 3. ReturnTarget wallet-switch cleanup utility never allows WALLET_B to consume WALLET_A target
    saveVerificationReturnTo(WALLET_A, { workspace: 'STAKE' }, { storage: shims.sessionStorage });
    assert.equal(
      consumeVerificationReturnTo(
        WALLET_B,
        { cryptoVerified: true, tier: 'member' },
        { storage: shims.sessionStorage }
      ),
      null
    );
  } finally {
    await view.cleanup();
    globalThis.fetch = origFetch;
  }
});

test('Phase 4 [4/8]: Verified Stake preserves entered amount on rejection, shows inline error, and exposes single LOCK TOKENS CTA', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/stakepoint/pools')) {
      return { ok: true, status: 200, json: async () => ({ configured: true, pools: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  let txCount = 0;
  const view = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
      React.createElement(
        GenesisContext.Provider,
        {
          value: makeMockGenesisContext({
            connected: true,
            publicKeyBase58: WALLET_A,
            verificationState: 'VERIFIED',
            balance: 100000,
          }),
        },
        React.createElement(StakeClientView, {
          initialData: makeStakeData(),
          embedded: true,
          onSubmitStakeTransaction: async () => {
            txCount += 1;
            throw new Error('User rejected the request.');
          },
        })
      )
    )
  );

  try {
    const amountInput = view.container.querySelector('#usd-amount');
    assert.ok(amountInput);
    await act(async () => {
      dom.setInputValue(amountInput, '375.50');
    });
    assert.equal(amountInput.value, '375.50');

    const lockBtns = view.container.querySelectorAll('[data-testid="lock-tokens-btn"]');
    assert.equal(lockBtns.length, 1);

    const form = view.container.querySelector('[data-testid="stake-verified-form"]');
    await act(async () => {
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 30));
    });

    assert.equal(txCount, 1);
    const err = view.container.querySelector('[data-testid="stake-tx-error"]');
    assert.ok(err);
    assert.match(err.textContent, /Transaction cancelled in wallet/i);
    assert.equal(amountInput.value, '375.50', 'Entered USD amount must remain preserved after tx rejection');
    assert.equal(lockBtns[0].disabled, false);
  } finally {
    await view.cleanup();
    globalThis.fetch = origFetch;
  }
});

test('Phase 4 [5/8] & [6/8]: Pending tx locks duplicate clicks, advances StakeStatusTimeline, and success refreshes status & auth without page reload', async () => {
  const origFetch = globalThis.fetch;
  let resolveTx;
  let txInvocations = 0;
  let reloadCalls = 0;
  let authRefreshCalls = 0;
  let allRefreshCalls = 0;
  let currentServerTier = 'member';

  const origReload = dom.window.location?.reload;
  if (dom.window.location) {
    dom.window.location.reload = () => {
      reloadCalls += 1;
    };
  }

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/stakepoint/pools')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          configured: true,
          pools: [{ poolUrl: 'https://stakepoint.app/pool/live-pool-1' }],
        }),
      };
    }
    if (u.includes('/api/stake/confirm')) {
      currentServerTier = 'pro';
      return { ok: true, status: 200, json: async () => ({ ok: true, tier: 'pro' }) };
    }
    if (u.includes('/api/stake/status')) {
      return {
        ok: true,
        status: 200,
        json: async () =>
          makeStakeData({
            current_tier: currentServerTier,
            gap_to_pro_usd: currentServerTier === 'pro' ? 0 : 250,
            eligible_for_pro: currentServerTier === 'pro',
            stake: {
              amount_raw: currentServerTier === 'pro' ? '25000000000' : '0',
              amount_genesis: currentServerTier === 'pro' ? 25000 : 0,
              amount_usd: currentServerTier === 'pro' ? 250 : 0,
              staked_at: currentServerTier === 'pro' ? '2026-11-22T00:00:00.000Z' : null,
              unlocks_at: currentServerTier === 'pro' ? '2027-02-20T00:00:00.000Z' : null,
              days_remaining: currentServerTier === 'pro' ? 90 : 0,
              status: currentServerTier === 'pro' ? 'active' : 'none',
            },
          }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const view = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
      React.createElement(
        GenesisContext.Provider,
        {
          value: makeMockGenesisContext({
            connected: true,
            publicKeyBase58: WALLET_A,
            verificationState: 'VERIFIED',
            balance: 100000,
            refreshAuthSession: async () => {
              authRefreshCalls += 1;
              return {};
            },
            refreshAll: async () => {
              allRefreshCalls += 1;
            },
          }),
        },
        React.createElement(StakeClientView, {
          initialData: makeStakeData(),
          embedded: true,
          onSubmitStakeTransaction: () => {
            txInvocations += 1;
            return new Promise((resolve) => {
              resolveTx = resolve;
            });
          },
        })
      )
    )
  );

  try {
    const form = view.container.querySelector('[data-testid="stake-verified-form"]');
    await act(async () => {
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.equal(txInvocations, 1, 'Duplicate rapid click must invoke tx handler only once');
    const pendingBtn = view.container.querySelector('[data-testid="lock-tokens-btn"]');
    assert.equal(pendingBtn.disabled, true);
    assert.ok(pendingBtn.textContent.includes('PROCESSING...'));
    const timeline = view.container.querySelector('[data-testid="stake-status-timeline"]');
    assert.ok(timeline, 'Pending timeline must appear during submission');

    resolveTx('5Ver7CJ4d1k6JvJm9JuG8F7z6kXn1sYQp2w3e4r5t6y7u8i9o0p');
    await view.flush(60);

    assert.equal(reloadCalls, 0, 'Successful confirm must refresh in place without reload');
    assert.ok(authRefreshCalls >= 1 && allRefreshCalls >= 1);
    assert.ok(view.container.querySelector('[data-testid="stake-pro-active-summary"]'));
    assert.ok(view.container.textContent.includes('PRO MEMBERSHIP ACTIVE'));
    assert.ok(view.container.textContent.includes('90 days remaining'));
    const poolLink = view.container.querySelector('[data-testid="stakepoint-pool-link"]');
    assert.ok(poolLink);
    assert.equal(poolLink.getAttribute('href'), 'https://stakepoint.app/pool/live-pool-1');
  } finally {
    await view.cleanup();
    globalThis.fetch = origFetch;
    if (dom.window.location && origReload) dom.window.location.reload = origReload;
  }
});

test('Phase 4 [7/8]: Restrained StakePoint pool URL resolves from /api/stakepoint/pools and unconfigured stays clean without APR/TVL panels', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/stakepoint/pools')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          configured: true,
          pools: [{ poolUrl: 'https://stakepoint.app/pool/resolved-genesis-pool' }],
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const view = await mountNode(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
      React.createElement(
        GenesisContext.Provider,
        { value: makeMockGenesisContext({ connected: true, publicKeyBase58: WALLET_A, verificationState: 'VERIFIED' }) },
        React.createElement(StakeClientView, {
          initialData: makeStakeData({ stakepoint: { configured: false, program_configured: false, pool_configured: false } }),
          embedded: true,
        })
      )
    )
  );

  try {
    await view.flush(40);
    const link = view.container.querySelector('[data-testid="stakepoint-pool-link"]');
    assert.ok(link, 'Resolved StakePoint pool link must render');
    assert.equal(link.getAttribute('href'), 'https://stakepoint.app/pool/resolved-genesis-pool');
    assert.equal(link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(view.container.textContent.includes('LIVE STAKEPOINT APR'), false);
    assert.equal(view.container.textContent.includes('TVL'), false);
  } finally {
    await view.cleanup();
    globalThis.fetch = origFetch;
  }

  // Also test StakeForm unconfigured notice explicitly
  const unconf = await mountNode(
    React.createElement(StakeForm, {
      walletPublicKey: null,
      walletBalanceTokens: 0,
      genesisPriceUsd: 0.01,
      stakePointConfigured: false,
      onStakeSuccess: () => {},
    })
  );
  try {
    assert.ok(unconf.container.querySelector('[data-testid="stakepoint-not-configured"]'));
    assert.equal(unconf.container.querySelector('[data-testid="stakepoint-pool-link"]'), null);
  } finally {
    await unconf.cleanup();
  }
});

test('Phase 4 [8/8]: Migrated Stake source files exclude legacy surface/brand tokens and IncubatorHub drops DashboardStakingCard & TrustStrip per D9', () => {
  const checked = [
    'src/components/stake/StakeClientView.tsx',
    'src/components/stake/StakeForm.tsx',
    'src/components/stake/CurrentStakeCard.tsx',
    'src/components/stake/StakeRouteGuard.tsx',
    'src/components/stake/StakeStatusTimeline.tsx',
    'src/components/stake/StakeSuccessToast.tsx',
    'src/components/dashboard/skeletons/StakeFormSkeleton.tsx',
    'src/components/dashboard/MarketDataBadge.tsx',
  ];

  const legacyPattern = /\b(bg-surface|bg-surface-card|border-line|border-border-default|text-brand|text-muted|text-danger|text-white)\b|bg-(raid|alpha)-|backdrop-blur/;
  for (const rel of checked) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(
      legacyPattern.test(src),
      false,
      `${rel} must use Ink Navy x Mint Green tokens without legacy charcoal/purple/blur classes`
    );
  }

  const hubSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/dashboard/IncubatorHub.tsx'), 'utf8');
  assert.equal(hubSrc.includes('DashboardStakingCard'), false, 'IncubatorHub must remove DashboardStakingCard per D9');
  assert.equal(hubSrc.includes('<TrustStrip'), false, 'IncubatorHub must remove duplicate TrustStrip from Stake per D9');
});
