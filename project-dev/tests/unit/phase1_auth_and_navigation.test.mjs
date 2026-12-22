import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
const shims = installBrowserShims(dom, 'http://localhost:3008/dashboard');
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const { act } = await import('react');
const {
  makeMockGenesisContext,
  makeMockPublicKey,
  makeMockWalletContext,
  makeMockAppWalletValue,
  mountDismissalHarness,
  mountRealAuthHarness,
  mountDashboardOverview,
  mountMembershipRestriction,
  mountIncubatorHub,
} = await import('./helpers/phase1_harness.tsx');

const {
  DISCONNECTED_AUTH_SESSION,
  buildAuthSessionState,
  resolveDashboardTier,
  formatMembershipStripLabel,
} = await import('../../src/lib/auth/sessionState.ts');

const { cleanupLegacyVerificationStorage } = await import('../../src/lib/auth/legacyCleanup.ts');

const {
  RETURN_TO_TTL_MS,
  returnToKey,
  saveVerificationReturnTo,
  peekVerificationReturnTo,
  consumeVerificationReturnTo,
  buildReturnHref,
} = await import('../../src/lib/auth/returnNavigation.ts');

const {
  OVERVIEW_VERIFICATION_URL,
  initiateVerifiedNavigationOrRedirect,
} = await import('../../src/lib/auth/verificationRouting.ts');

const { readWorkspaceFromSearch } = await import(
  '../../src/components/dashboard/DashboardNavigationContext.tsx'
);

const WALLET_A = '11111111111111111111111111111111';
const WALLET_B = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

function signWithSolanaKeypair(keypair, message) {
  const pkcs8Header = Buffer.from('302e020100300506032b657004220420', 'hex');
  const seed = Buffer.from(keypair.secretKey.slice(0, 32));
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Header, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  return new Uint8Array(crypto.sign(null, Buffer.from(message, 'utf8'), privateKey));
}

test('Phase 1 [1/10]: Canonical AuthSessionState fails closed and resolves DashboardTier accurately', () => {
  assert.deepEqual(DISCONNECTED_AUTH_SESSION, {
    walletAddress: null,
    walletConnected: false,
    cryptoVerified: false,
    tier: 'guest',
    membershipTier: 'free',
    isAdmin: false,
    stakedAmount: null,
    tokenSymbol: null,
    tierExpiresAt: null,
    telegramConnected: false,
    onboardingComplete: false,
    expiresAt: null,
  });

  // Connected wallet with mismatched server wallet -> unverified guest
  const mismatch = buildAuthSessionState({
    connectedWallet: WALLET_A,
    walletConnected: true,
    serverAuthenticated: true,
    serverCryptoVerified: true,
    serverWallet: WALLET_B,
    entitlementTier: 'pro',
  });
  assert.equal(mismatch.cryptoVerified, false);
  assert.equal(mismatch.tier, 'guest');

  // Connected wallet without serverCryptoVerified -> unverified guest
  const unverified = buildAuthSessionState({
    connectedWallet: WALLET_A,
    walletConnected: true,
    serverAuthenticated: false,
    serverCryptoVerified: false,
    serverWallet: WALLET_A,
    entitlementTier: 'pro',
  });
  assert.equal(unverified.cryptoVerified, false);
  assert.equal(unverified.tier, 'guest');

  // Server-confirmed member / pro / admin
  assert.equal(
    buildAuthSessionState({
      connectedWallet: WALLET_A,
      walletConnected: true,
      serverAuthenticated: true,
      serverCryptoVerified: true,
      serverWallet: WALLET_A,
      entitlementTier: 'LAB_MEMBER',
      expiresAt: '2030-01-01T00:00:00.000Z',
    }).tier,
    'member'
  );
  assert.equal(
    buildAuthSessionState({
      connectedWallet: WALLET_A,
      walletConnected: true,
      serverAuthenticated: true,
      serverCryptoVerified: true,
      serverWallet: WALLET_A,
      entitlementTier: 'pro',
    }).tier,
    'pro'
  );
  const adminFreeSession = buildAuthSessionState({
    connectedWallet: WALLET_A,
    walletConnected: true,
    serverAuthenticated: true,
    serverCryptoVerified: true,
    serverWallet: WALLET_A,
    isAdmin: true,
    entitlementTier: 'free',
  });
  assert.equal(adminFreeSession.tier, 'guest');
  assert.equal(adminFreeSession.membershipTier, 'free');
  assert.equal(adminFreeSession.isAdmin, true);
  assert.equal(resolveDashboardTier({ entitlementTier: 'unknown' }), 'guest');
  assert.equal(
    formatMembershipStripLabel(DISCONNECTED_AUTH_SESSION),
    'CONNECT WALLET · VIEW MEMBERSHIP'
  );
  assert.equal(
    formatMembershipStripLabel({
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'pro',
      expiresAt: null,
    }),
    'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP'
  );
});

test('Phase 1 [2/10]: /api/auth/session returns server-confirmed cryptoVerified & expiresAt (cross-device)', async () => {
  const prevSecret = process.env.SESSION_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.SESSION_SECRET = 'p'.repeat(40);
  process.env.NODE_ENV = 'test';

  try {
    const route = await import('../../src/app/api/auth/session/route.ts');

    // Unauthenticated GET fails closed with 401
    const unauthReq = new NextRequest('http://localhost:3008/api/auth/session', { method: 'GET' });
    const unauthRes = await route.GET(unauthReq);
    assert.equal(unauthRes.status, 401);
    const unauthJson = await unauthRes.json();
    assert.equal(unauthJson.authenticated, false);
    assert.equal(unauthJson.cryptoVerified, false);
    assert.equal(unauthJson.dashboardTier, 'guest');

    // Signed POST mints cookie and returns canonical fields
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    const ts = Date.now();
    const msg = `TrenchLabs Access|POST|/api/auth/session|${ts}`;
    const sigHex = Buffer.from(signWithSolanaKeypair(kp, msg)).toString('hex');

    const postReq = new NextRequest('http://localhost:3008/api/auth/session', {
      method: 'POST',
      headers: {
        'x-wallet': wallet,
        'x-timestamp': String(ts),
        'x-signature': sigHex,
      },
    });
    const postRes = await route.POST(postReq);
    assert.equal(postRes.status, 200);
    const postJson = await postRes.json();
    assert.equal(postJson.ok, true);
    assert.equal(postJson.cryptoVerified, true);
    assert.equal(postJson.wallet, wallet);
    assert.ok(postJson.expiresAt, 'POST must return session expiresAt');

    const sessionCookie = postRes.cookies.get('trench_session')?.value;
    assert.ok(sessionCookie, 'POST must set trench_session cookie');

    // Cross-device GET carrying session cookie returns cryptoVerified: true without requiring signature
    const getReq = new NextRequest('http://localhost:3008/api/auth/session', {
      method: 'GET',
      headers: {
        cookie: `trench_session=${encodeURIComponent(sessionCookie)}`,
      },
    });
    const getRes = await route.GET(getReq);
    assert.equal(getRes.status, 200);
    const getJson = await getRes.json();
    assert.equal(getJson.authenticated, true);
    assert.equal(getJson.cryptoVerified, true);
    assert.equal(getJson.wallet, wallet);
    assert.ok(['guest', 'member', 'pro', 'admin'].includes(getJson.dashboardTier));
    assert.ok(getJson.expiresAt);
  } finally {
    process.env.SESSION_SECRET = prevSecret;
    process.env.NODE_ENV = prevNodeEnv;
  }
});

test('Phase 1 [3/10]: cleanupLegacyVerificationStorage purges legacy flags without touching unrelated keys', () => {
  shims.localStorage.clear();
  shims.localStorage.setItem('trenches_verified', 'true');
  shims.localStorage.setItem(`trenches_verified:${WALLET_A}`, '1');
  shims.localStorage.setItem('trenches_verify_dismissed', 'true');
  shims.localStorage.setItem(`trenches_verify_dismissed:${WALLET_A}`, '1');
  shims.localStorage.setItem('trenchlabs_wallet', 'Phantom');
  shims.localStorage.setItem('trench_dashboard_sidebar_collapsed', '0');

  const removed = cleanupLegacyVerificationStorage(shims.localStorage);
  assert.equal(removed.length, 4);
  assert.equal(shims.localStorage.getItem('trenches_verified'), null);
  assert.equal(shims.localStorage.getItem(`trenches_verified:${WALLET_A}`), null);
  assert.equal(shims.localStorage.getItem('trenches_verify_dismissed'), null);
  assert.equal(shims.localStorage.getItem(`trenches_verify_dismissed:${WALLET_A}`), null);
  assert.equal(shims.localStorage.getItem('trenchlabs_wallet'), 'Phantom');
  assert.equal(shims.localStorage.getItem('trench_dashboard_sidebar_collapsed'), '0');
});

test('Phase 1 [4/10]: returnNavigation & verificationRouting enforce allowlist, entitlement, TTL, wallet scope, and one-time consumption', () => {
  shims.sessionStorage.clear();
  const baseNow = 1_700_000_000_000;

  assert.equal(returnToKey('AbCDef123'), 'returnTo:abcdef123');

  // External GO TO POST and unentitled destinations do NOT create returnTo
  const navCalls = [];
  const clearedWallets = [];

  const extRes = initiateVerifiedNavigationOrRedirect({
    target: { workspace: 'EXTERNAL_POST' },
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'guest',
    },
    entitlement: { isMember: false, isPro: false },
    clearDismissal: (w) => clearedWallets.push(w),
    navigateToOverview: (url) => navCalls.push(url),
    storage: shims.sessionStorage,
    now: baseNow,
  });
  assert.equal(extRes.savedReturnTo, null);
  assert.equal(peekVerificationReturnTo(WALLET_A, { storage: shims.sessionStorage, now: baseNow }), null);

  const unentitledAlpha = initiateVerifiedNavigationOrRedirect({
    target: { workspace: 'ALPHA_FEED', feed: 'ALPHA' },
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'guest',
    },
    entitlement: { isMember: false, isPro: false },
    clearDismissal: (w) => clearedWallets.push(w),
    navigateToOverview: (url) => navCalls.push(url),
    storage: shims.sessionStorage,
    now: baseNow,
  });
  assert.equal(unentitledAlpha.savedReturnTo, null);

  const memberMaxAlpha = initiateVerifiedNavigationOrRedirect({
    target: { workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' },
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'member',
    },
    entitlement: { isMember: true, isPro: false },
    clearDismissal: (w) => clearedWallets.push(w),
    navigateToOverview: (url) => navCalls.push(url),
    storage: shims.sessionStorage,
    now: baseNow,
  });
  assert.equal(memberMaxAlpha.savedReturnTo, null);

  // Approved RAIDS with raidId saves returnTo, clears dismissal, and redirects to Overview
  navCalls.length = 0;
  clearedWallets.length = 0;
  const raidRedirect = initiateVerifiedNavigationOrRedirect({
    target: { workspace: 'RAIDS', raidId: 'raid-42' },
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'guest',
    },
    clearDismissal: (w) => clearedWallets.push(w),
    navigateToOverview: (url) => navCalls.push(url),
    storage: shims.sessionStorage,
    now: baseNow,
  });
  assert.equal(raidRedirect.redirected, true);
  assert.equal(raidRedirect.savedReturnTo?.workspace, 'RAIDS');
  assert.equal(raidRedirect.savedReturnTo?.raidId, 'raid-42');
  assert.deepEqual(clearedWallets, [WALLET_A]);
  assert.deepEqual(navCalls, [OVERVIEW_VERIFICATION_URL]);

  // Wallet B cannot consume Wallet A's record
  assert.equal(
    consumeVerificationReturnTo(
      WALLET_B,
      { cryptoVerified: true, tier: 'pro' },
      { storage: shims.sessionStorage, now: baseNow + 1000 }
    ),
    null
  );

  // Wallet A consumes once and record is removed immediately
  const consumed = consumeVerificationReturnTo(
    WALLET_A,
    { cryptoVerified: true, tier: 'guest' },
    { storage: shims.sessionStorage, now: baseNow + 1000 }
  );
  assert.equal(consumed?.workspace, 'RAIDS');
  assert.equal(consumed?.raidId, 'raid-42');
  assert.equal(buildReturnHref(consumed), '/dashboard?tab=RAIDS&raidId=raid-42');
  assert.equal(
    consumeVerificationReturnTo(
      WALLET_A,
      { cryptoVerified: true, tier: 'guest' },
      { storage: shims.sessionStorage, now: baseNow + 2000 }
    ),
    null,
    'Return record must be consumed at most once'
  );

  // 30-minute expiration is rejected
  saveVerificationReturnTo(
    WALLET_A,
    { workspace: 'STAKE' },
    { storage: shims.sessionStorage, now: baseNow }
  );
  assert.equal(
    consumeVerificationReturnTo(
      WALLET_A,
      { cryptoVerified: true, tier: 'guest' },
      { storage: shims.sessionStorage, now: baseNow + RETURN_TO_TTL_MS + 1 }
    ),
    null,
    'Expired returnTo record must be rejected'
  );

  // Server downgrade on consume: MAX_ALPHA saved earlier must be rejected if verified tier turns out to be 'member'
  saveVerificationReturnTo(
    WALLET_A,
    { workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' },
    { storage: shims.sessionStorage, now: baseNow }
  );
  assert.equal(
    consumeVerificationReturnTo(
      WALLET_A,
      { cryptoVerified: true, tier: 'member' },
      { storage: shims.sessionStorage, now: baseNow + 500 }
    ),
    null,
    'Verified wallet without PRO entitlement must remain on Overview instead of navigating to MAX_ALPHA'
  );
});

test('Phase 1 [5/10]: VerificationDismissalContext is wallet-scoped, in-memory only, survives navigation, and resets on remount', async () => {
  shims.localStorage.clear();
  shims.sessionStorage.clear();

  const h1 = await mountDismissalHarness();
  try {
    act(() => {
      h1.ctx.dismissWallet('AbCdEfWallet1');
    });

    assert.equal(h1.ctx.isWalletDismissed('abcdefwallet1'), true, 'Normalization must be case-insensitive');
    assert.equal(h1.ctx.isWalletDismissed(WALLET_B), false, 'Other wallets remain independent');
    assert.equal(shims.localStorage.length, 0, 'Dismissal must NEVER write to localStorage');
    assert.equal(shims.sessionStorage.length, 0, 'Dismissal must NEVER write to sessionStorage');

    await h1.rerenderChild();
    assert.equal(h1.ctx.isWalletDismissed('AbCdEfWallet1'), true, 'Dismissal survives client rerenders');

    act(() => {
      h1.ctx.clearWalletDismissal('ABCDEFWALLET1');
    });
    assert.equal(h1.ctx.isWalletDismissed('abcdefwallet1'), false, 'clearWalletDismissal restores banner');

    act(() => {
      h1.ctx.dismissWallet('abcdefwallet1');
    });
    assert.equal(h1.ctx.isWalletDismissed('abcdefwallet1'), true);
  } finally {
    await h1.unmount();
  }

  // Fresh provider mount simulates hard browser refresh or new Playwright session -> resets dismissal
  const h2 = await mountDismissalHarness();
  try {
    assert.equal(
      h2.ctx.isWalletDismissed('abcdefwallet1'),
      false,
      'Hard refresh / new provider mount must reset verification dismissal'
    );
  } finally {
    await h2.unmount();
  }
});

test('Phase 1 [6/10]: DashboardOverview renders single verification banner, inline errors, dismiss toggle, and zero competing buttons', async () => {
  let verifyClicks = 0;
  const view = await mountDashboardOverview({
    connected: true,
    walletAddress: WALLET_A,
    shortAddress: '1111...1111',
    tier: { id: 'FREE', label: 'Free', multiplier: 1 },
    formattedBalance: '0',
    alphasCount: 0,
    newCallsCount: 0,
    raidsCount: 0,
    isUnlocked: false,
    isAdmin: false,
    isVerified: false,
    needsVerification: true,
    verificationError: null,
    onCopyGenesisCa: () => undefined,
    copiedGenesisCa: false,
    onVerifyWallet: () => {
      verifyClicks += 1;
    },
  });

  try {
    const banner = view.container.querySelector('[data-testid="overview-alert-verify-wallet"]');
    assert.ok(banner, 'Overview must show verification banner for unverified connected wallet');

    // Only ONE Verify Wallet button on Overview (TelegramVerificationCard must not show a duplicate button)
    const verifyButtons = Array.from(view.container.querySelectorAll('button')).filter((btn) =>
      /verify wallet/i.test(btn.textContent || '')
    );
    assert.equal(verifyButtons.length, 1, 'Overview must never show two competing Verify Wallet buttons');

    act(() => {
      verifyButtons[0].click();
    });
    assert.equal(verifyClicks, 1);

    // Inline cancellation error renders Retry without toast/modal
    await view.update({
      verificationError: 'Verification cancelled. Sign the message to verify your wallet.',
    });
    const errEl = view.container.querySelector('[data-testid="overview-verification-error"]');
    assert.ok(errEl);
    assert.equal(
      errEl.textContent,
      'Verification cancelled. Sign the message to verify your wallet.'
    );
    const retryBtn = view.container.querySelector('[data-testid="overview-verify-wallet-btn"]');
    assert.equal(retryBtn?.textContent?.trim(), 'Retry');

    // Dismissing hides the banner cleanly
    const dismissBtn = view.container.querySelector('[data-testid="dismiss-verification-banner"]');
    assert.ok(dismissBtn, 'Overview verification banner must expose dismiss button');
    act(() => {
      dismissBtn.click();
    });
    assert.equal(
      view.container.querySelector('[data-testid="overview-alert-verify-wallet"]'),
      null,
      'Dismissed banner must disappear immediately'
    );

    // Server-confirmed verification hides verification banner permanently
    await view.update({
      isVerified: true,
      needsVerification: false,
      verificationError: null,
      tier: { id: 'PRO', label: 'Pro', multiplier: 3 },
      isUnlocked: true,
    });
    assert.equal(
      view.container.querySelector('[data-testid="overview-alert-verify-wallet"]'),
      null
    );
  } finally {
    await view.unmount();
  }
});

test('Phase 1 [7/10]: MembershipRestrictionScreen renders zero verification buttons even if deprecated props are passed', async () => {
  const view = await mountMembershipRestriction({
    category: 'SUBMIT_ALPHA',
    userTier: 'MEMBER',
    needsVerification: true,
    onVerifyClick: () => {
      throw new Error('Should never render verify button');
    },
    onUpgradeClick: () => undefined,
  });

  try {
    const text = view.container.textContent || '';
    assert.ok(text.includes('SUBMIT ALPHA'));
    assert.equal(
      text.includes('VERIFY WALLET'),
      false,
      'Non-Overview restriction screen must never show VERIFY WALLET buttons'
    );
  } finally {
    await view.unmount();
  }
});

test('Phase 1 [8/10]: AuthProvider handles cross-device session hydration, rejection/server errors, wallet switch mid-flight, and 401 expiry', async () => {
  shims.localStorage.clear();
  shims.sessionStorage.clear();
  shims.localStorage.setItem('trenches_verified', 'true');

  const origFetch = globalThis.fetch;
  let sessionMode = 'verified_pro';
  let postDelayResolve = null;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || 'GET').toUpperCase();
    if (u.includes('/api/auth/session') && method === 'GET') {
      if (sessionMode === 'verified_pro') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            authenticated: true,
            cryptoVerified: true,
            wallet: WALLET_A,
            tier: 'pro',
            dashboardTier: 'pro',
            expiresAt: '2030-01-01T00:00:00.000Z',
            entitlement: { isAdmin: false, tier: 'pro' },
          }),
        };
      }
      return {
        ok: false,
        status: 401,
        json: async () => ({ authenticated: false, cryptoVerified: false, wallet: null }),
      };
    }
    if (u.includes('/api/auth/session') && method === 'POST') {
      if (sessionMode === 'server_error') {
        return { ok: false, status: 500, json: async () => ({ error: 'Server error' }) };
      }
      if (sessionMode === 'timeout_abort') {
        throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'AbortError' });
      }
      if (sessionMode === 'delayed_wallet_a') {
        await new Promise((resolve) => {
          postDelayResolve = resolve;
        });
        return { ok: true, status: 200, json: async () => ({ ok: true, wallet: WALLET_A }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, wallet: WALLET_A }) };
    }
    if (u.includes('/api/alphas')) {
      if (sessionMode === 'expired_401') {
        return { ok: false, status: 401, json: async () => ({ ok: false, error: 'Unauthorized' }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, balance: 0, tier: 'PRO', isAdmin: false, items: [] }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  let signImpl = async () => new Uint8Array(64);
  const harness = await mountRealAuthHarness({
    solanaWallet: makeMockWalletContext({
      connected: true,
      publicKey: makeMockPublicKey(WALLET_A),
      signMessage: (m) => signImpl(m),
    }),
    appWallet: makeMockAppWalletValue({
      connected: true,
      publicKeyBase58: WALLET_A,
      shortAddress: '1111...1111',
      demoPreset: 'live',
    }),
  });

  try {
    // Wait for initial effect
    await harness.flush(40);
    assert.equal(shims.localStorage.getItem('trenches_verified'), null, 'AuthProvider bootstrap cleans legacy keys');
    assert.equal(harness.auth.authSession.cryptoVerified, true, 'Cross-device GET /api/auth/session hydrates verified state without signature');
    assert.equal(harness.auth.authSession.tier, 'pro');

    // Simulate 401 expiry during refresh
    sessionMode = 'expired_401';
    await act(async () => {
      await harness.auth.refreshAuthSession();
    });
    assert.equal(harness.auth.authSession.cryptoVerified, false);
    assert.equal(harness.auth.authSession.tier, 'guest');

    // Signature rejection sets cancellation copy
    signImpl = async () => {
      const e = new Error('User rejected the request.');
      e.name = 'WalletSignMessageError';
      throw e;
    };
    await act(async () => {
      await harness.auth.requestUnlockSignature();
    });
    assert.equal(
      harness.auth.verificationError,
      'Verification cancelled. Sign the message to verify your wallet.'
    );
    assert.equal(harness.auth.authSession.cryptoVerified, false);

    // Server error sets unavailable copy
    signImpl = async () => new Uint8Array(64);
    sessionMode = 'server_error';
    await act(async () => {
      await harness.auth.requestUnlockSignature();
    });
    assert.equal(harness.auth.verificationError, 'Verification unavailable. Try again.');
    assert.equal(harness.auth.authSession.cryptoVerified, false);

    // Timeout / AbortError sets unavailable copy with no optimistic verification
    sessionMode = 'timeout_abort';
    await act(async () => {
      await harness.auth.requestUnlockSignature();
    });
    assert.equal(harness.auth.verificationError, 'Verification unavailable. Try again.');
    assert.equal(harness.auth.authSession.cryptoVerified, false);

    // Retry after transient failure succeeds and clears verification error
    sessionMode = 'verified_pro';
    await act(async () => {
      await harness.auth.requestUnlockSignature();
    });
    assert.equal(harness.auth.verificationError, null);
    assert.equal(harness.auth.authSession.cryptoVerified, true);
    sessionMode = 'unverified';

    // Mid-flight wallet switch (A -> B) discards stale Wallet A response
    sessionMode = 'delayed_wallet_a';
    let inFlightPromise;
    await act(async () => {
      inFlightPromise = harness.auth.requestUnlockSignature();
      await new Promise((r) => setTimeout(r, 10));
    });

    sessionMode = 'unverified';
    await harness.update({
      solanaWallet: makeMockWalletContext({
        connected: true,
        publicKey: makeMockPublicKey(WALLET_B),
        signMessage: (m) => signImpl(m),
      }),
      appWallet: makeMockAppWalletValue({
        connected: true,
        publicKeyBase58: WALLET_B,
        shortAddress: 'Toke...Q5DA',
        demoPreset: 'live',
      }),
    });

    if (postDelayResolve) postDelayResolve();
    await act(async () => {
      await inFlightPromise;
    });
    await harness.flush(30);

    assert.equal(harness.auth.authSession.walletAddress, WALLET_B);
    assert.equal(harness.auth.authSession.cryptoVerified, false, 'Stale Wallet A verification must NEVER certify Wallet B');
  } finally {
    await harness.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 1 [9/10]: IncubatorHub blocks Stake mount when unverified, saves STAKE returnTo, and returns once verified without auto-executing', async () => {
  shims.sessionStorage.clear();
  shims.updateUrl('http://localhost:3008/dashboard?tab=STAKE');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/campaigns')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, campaigns: [] }),
      };
    }
    if (u.includes('/api/stake/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          wallet: WALLET_A,
          current_tier: 'pro',
          gap_to_pro_usd: 0,
          eligible_for_pro: true,
          stake: { amount_raw: '0', amount_genesis: 0, amount_usd: 0, staked_at: null, unlocks_at: null, days_remaining: 0, status: 'none' },
          thresholds: { pro: { usd_target: 250, genesis_usd_price: 0.0000164, token_amount: '15243902' } },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, pools: [], configured: false }) };
  };

  const unverifiedStakeGenesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    shortAddress: '1111...1111',
    needsSignature: true,
    verificationState: 'CONNECTED_UNVERIFIED',
    demoEnabled: false,
    demoPreset: 'live',
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'guest',
      expiresAt: null,
    },
    authChecking: false,
  });

  const view = await mountIncubatorHub(unverifiedStakeGenesis);
  try {
    await view.flush(50);

    // Stake workspace must NOT mount for unverified connected users
    assert.equal(
      view.container.querySelector('[data-testid="stake-workspace"]'),
      null,
      'Connected unverified user must NEVER mount Stake workspace'
    );

    // Redirected to OVERVIEW and saved STAKE return destination
    assert.ok(
      view.container.querySelector('[data-testid="overview-block-membership"]'),
      'Unverified user on STAKE must redirect to Overview'
    );
    const savedReturn = peekVerificationReturnTo(WALLET_A, { storage: shims.sessionStorage });
    assert.equal(savedReturn?.workspace, 'STAKE');

    // No verification controls on ALPHA_FEED when unverified FREE user opens it (shows restriction screen only)
    shims.updateUrl('http://localhost:3008/dashboard?tab=ALPHA_FEED&feed=ALPHA');

    // Now simulate server-confirmed verification -> returns automatically to STAKE & consumes returnTo once
    const verifiedGenesis = makeMockGenesisContext({
      connected: true,
      publicKeyBase58: WALLET_A,
      shortAddress: '1111...1111',
      needsSignature: false,
      verificationState: 'VERIFIED',
      demoEnabled: false,
      demoPreset: 'live',
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'pro',
        expiresAt: '2030-01-01T00:00:00.000Z',
      },
      authChecking: false,
    });

    await view.update(verifiedGenesis);
    await view.flush(50);

    assert.ok(
      view.container.querySelector('[data-testid="stake-workspace"]'),
      'After server verification, IncubatorHub must automatically return to Stake workspace'
    );
    assert.equal(
      peekVerificationReturnTo(WALLET_A, { storage: shims.sessionStorage }),
      null,
      'Return destination must be consumed and deleted after navigation'
    );
  } finally {
    await view.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 1 [10/10]: Architectural invariants across navigation, Stake guard, providers, and non-Overview verification ban', () => {
  assert.equal(readWorkspaceFromSearch('?tab=STAKE'), 'STAKE');
  assert.equal(readWorkspaceFromSearch('?tab=RAIDS'), 'RAIDS');
  assert.equal(readWorkspaceFromSearch('?tab=ALPHA_FEED'), 'ALPHA_FEED');
  assert.equal(readWorkspaceFromSearch('?tab=ALPHA_FEED&feed=MAX_ALPHA'), 'ALPHA_FEED');
  assert.equal(readWorkspaceFromSearch('?tab=SUBMIT_ALPHA'), 'SUBMIT_ALPHA');
  assert.equal(readWorkspaceFromSearch('?tab=REVIEW_QUEUE'), 'REVIEW_QUEUE');
  assert.equal(readWorkspaceFromSearch('?tab=WATCHLIST'), 'OVERVIEW');

  const root = process.cwd();
  const incubatorSrc = fs.readFileSync(
    path.join(root, 'src/components/dashboard/IncubatorHub.tsx'),
    'utf8'
  );
  assert.equal(
    incubatorSrc.includes('CRYPTOGRAPHIC VERIFICATION REQUIRED'),
    false,
    'Non-Overview verification banner must be removed from IncubatorHub'
  );
  assert.equal(
    incubatorSrc.includes('Verify Wallet to Load &amp; Confirm Stakes'),
    false,
    'Inline Stake verification banner must be removed'
  );

  const providersSrc = fs.readFileSync(path.join(root, 'src/app/providers.tsx'), 'utf8');
  assert.ok(providersSrc.includes('cleanupLegacyVerificationStorage'));

  const stakePageSrc = fs.readFileSync(
    path.join(root, 'src/app/(terminal)/dashboard/stake/page.tsx'),
    'utf8'
  );
  assert.ok(stakePageSrc.includes('StakeRouteGuard'));
});
