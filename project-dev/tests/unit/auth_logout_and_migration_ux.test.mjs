import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
const shims = installBrowserShims(dom, 'http://localhost:3009/dashboard');
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');
const { makeMockPublicKey, makeMockWalletContext } = await import('./helpers/phase1_harness.tsx');
const { WalletContext } = await import('./helpers/campaign_card_harness.tsx');
const { GenesisProvider, useGenesisBalance } = await import('../../src/context/GenesisContext.tsx');
const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
const { resetLogoutCoordinatorForTests, getLogoutState } = await import(
  '../../src/lib/auth/sessionLogout.ts'
);

const WALLET_A = '11111111111111111111111111111111';
const WALLET_B = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

async function mountFullProvider({ solanaWallet, renderExtra }) {
  let latestCtx = null;
  function Probe() {
    const ctx = useGenesisBalance();
    latestCtx = ctx;
    return renderExtra ? renderExtra(ctx) : null;
  }

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  const renderTree = (sw) =>
    React.createElement(
      WalletContext.Provider,
      { value: sw },
      React.createElement(GenesisProvider, null, React.createElement(Probe))
    );

  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(renderTree(solanaWallet));
  });

  return {
    container,
    get ctx() {
      return latestCtx;
    },
    flush: async (ms = 40) => {
      await act(async () => {
        await new Promise((r) => setTimeout(r, ms));
      });
    },
    updateWallet: async (nextSw) => {
      await act(async () => {
        root.render(renderTree(nextSw));
      });
    },
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('FIX 1 Client UX: failed DELETE retains authenticated state & pendingLogout, and connectivity recovery completes disconnect & clears state', async () => {
  resetLogoutCoordinatorForTests();
  shims.localStorage.clear();
  shims.sessionStorage.clear();
  const origFetch = globalThis.fetch;

  let deleteShouldFail = true;
  let disconnectCalls = 0;
  let deleteCalls = 0;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const m = (init.method || 'GET').toUpperCase();
    if (u.includes('/api/auth/session') && m === 'GET') {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          authenticated: true,
          cryptoVerified: true,
          wallet: WALLET_A,
          tier: 'member',
          dashboardTier: 'member',
          expiresAt: '2030-01-01T00:00:00.000Z',
          entitlement: { isAdmin: false, tier: 'member' },
        }),
      };
    }
    if (u.includes('/api/auth/session') && m === 'DELETE') {
      deleteCalls += 1;
      if (deleteShouldFail) {
        return {
          ok: false,
          status: 503,
          json: async () => ({
            ok: false,
            error: 'REVOCATION_STORE_UNAVAILABLE',
            retryable: true,
            message: 'Unable to complete logout because the session revocation store is unavailable.',
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.includes('/api/alphas')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, balance: 5000, tier: 'LAB_MEMBER', isAdmin: false, items: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  let sw = makeMockWalletContext({
    connected: true,
    publicKey: makeMockPublicKey(WALLET_A),
    disconnect: async () => {
      disconnectCalls += 1;
      sw = makeMockWalletContext({ connected: false, publicKey: null });
    },
  });

  const harness = await mountFullProvider({ solanaWallet: sw });
  try {
    await harness.flush(50);
    assert.equal(harness.ctx.authSession.cryptoVerified, true);
    assert.equal(harness.ctx.pendingLogout, false);

    // 1. Attempt disconnect while server returns 503 -> wallet stays connected & authenticated, pendingLogout=true
    let ok = true;
    await act(async () => {
      ok = Boolean(await harness.ctx.disconnectDemoOrWallet());
    });
    assert.equal(ok, false);
    assert.equal(disconnectCalls, 0, 'Wallet adapter must NOT disconnect while server revocation fails');
    assert.equal(harness.ctx.pendingLogout, true);
    assert.ok(harness.ctx.logoutError);
    assert.equal(harness.ctx.authSession.cryptoVerified, true, 'Authenticated state must be retained until server revocation succeeds');

    // 2. Connectivity returns ('online') and server recovers -> retry executes automatically and completes disconnect
    deleteShouldFail = false;
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.Event('online'));
      await new Promise((r) => setTimeout(r, 40));
    });
    await harness.updateWallet(sw);
    await harness.flush(40);

    assert.ok(deleteCalls >= 2, 'Online recovery must retry DELETE /api/auth/session');
    assert.equal(disconnectCalls, 1, 'Deferred wallet disconnect must run once revocation succeeds');
    assert.equal(getLogoutState().pendingLogout, false);
    assert.equal(harness.ctx.pendingLogout, false);
    assert.equal(harness.ctx.authSession.cryptoVerified, false);
  } finally {
    await harness.unmount();
    resetLogoutCoordinatorForTests();
    globalThis.fetch = origFetch;
  }
});

test('FIX 1 Wallet Switch + FIX 2 Legacy Reauth UX: blocks switch until previous session revokes, and prompts fresh 3-part signing after legacy rejection', async () => {
  resetLogoutCoordinatorForTests();
  shims.localStorage.clear();
  shims.sessionStorage.clear();
  const origFetch = globalThis.fetch;

  let mode = 'legacy_rejected';
  let deleteShouldFail = true;
  let postCalled = 0;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const m = (init.method || 'GET').toUpperCase();
    if (u.includes('/api/auth/session') && m === 'GET') {
      if (mode === 'legacy_rejected') {
        return {
          ok: false,
          status: 401,
          json: async () => ({
            authenticated: false,
            cryptoVerified: false,
            wallet: null,
            legacySessionRejected: true,
            sessionExpiredReason: 'legacy_session_rejected',
          }),
        };
      }
      if (mode === 'verified_a') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            authenticated: true,
            cryptoVerified: true,
            wallet: WALLET_A,
            tier: 'member',
            dashboardTier: 'member',
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: { isAdmin: false, tier: 'member' },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          authenticated: true,
          cryptoVerified: true,
          wallet: WALLET_B,
          tier: 'member',
          dashboardTier: 'member',
          expiresAt: '2030-01-01T00:00:00.000Z',
          entitlement: { isAdmin: false, tier: 'member' },
        }),
      };
    }
    if (u.includes('/api/auth/session') && m === 'POST') {
      postCalled += 1;
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.includes('/api/auth/session') && m === 'DELETE') {
      if (deleteShouldFail) {
        return { ok: false, status: 503, json: async () => ({ ok: false, error: 'REVOCATION_STORE_UNAVAILABLE', retryable: true }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    }
    if (u.includes('/api/alphas')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, balance: 5000, tier: 'LAB_MEMBER', isAdmin: false, items: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  const swA = makeMockWalletContext({
    connected: true,
    publicKey: makeMockPublicKey(WALLET_A),
    signMessage: async () => new Uint8Array(64),
  });

  const harness = await mountFullProvider({
    solanaWallet: swA,
    renderExtra: (ctx) =>
      React.createElement(DashboardOverview, {
        connected: true,
        walletAddress: ctx.publicKeyBase58,
        shortAddress: '1111...1111',
        tier: { id: 'LOCKED' },
        isUnlocked: false,
        needsVerification: ctx.needsSignature,
        verificationError: ctx.verificationError,
        authSession: ctx.authSession,
        onVerifyWallet: () => void ctx.requestUnlockSignature(),
      }),
  });

  try {
    await harness.flush(50);
    // Legacy session rejected -> client recognizes unauthenticated state & prompts re-signing
    assert.equal(harness.ctx.authSession.cryptoVerified, false);
    assert.equal(harness.ctx.needsSignature, true);
    assert.equal(harness.ctx.legacySessionRejected, true);
    assert.ok(
      (harness.container.textContent || '').includes('Your previous session expired'),
      'Overview must prompt legacy user to sign a fresh session'
    );

    // User signs fresh challenge -> issues new 3-part session
    mode = 'verified_a';
    await act(async () => {
      await harness.ctx.requestUnlockSignature();
    });
    assert.equal(postCalled, 1);
    assert.equal(harness.ctx.authSession.cryptoVerified, true);
    assert.equal(harness.ctx.legacySessionRejected, false);

    // Switch to Wallet B while DELETE returns 503 -> blocks new session until revocation succeeds
    const swB = makeMockWalletContext({
      connected: true,
      publicKey: makeMockPublicKey(WALLET_B),
      signMessage: async () => new Uint8Array(64),
    });
    await harness.updateWallet(swB);
    await harness.flush(50);
    assert.equal(harness.ctx.pendingLogout, true);

    await act(async () => {
      await harness.ctx.requestUnlockSignature();
    });
    assert.equal(postCalled, 1, 'New Wallet B session MUST NOT be minted while old session revocation fails');
    assert.equal(harness.ctx.verificationState, 'VERIFICATION_FAILED');

    // Recovery -> retry succeeds, clears pending logout, and mints Wallet B session
    deleteShouldFail = false;
    mode = 'verified_b';
    await act(async () => {
      await harness.ctx.requestUnlockSignature();
    });
    assert.equal(postCalled, 2);
    assert.equal(harness.ctx.pendingLogout, false);
    assert.equal(harness.ctx.authSession.walletAddress, WALLET_B);
    assert.equal(harness.ctx.authSession.cryptoVerified, true);
  } finally {
    await harness.unmount();
    resetLogoutCoordinatorForTests();
    globalThis.fetch = origFetch;
  }
});
