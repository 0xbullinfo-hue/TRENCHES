import test from 'node:test';
import assert from 'node:assert/strict';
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
  makeMockPublicKey,
  makeMockWalletContext,
} = await import('./helpers/campaign_card_harness.tsx');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { VerificationDismissalProvider } = await import('../../src/context/VerificationDismissalContext.tsx');
const { DashboardSidebar } = await import('../../src/components/dashboard/DashboardSidebar.tsx');
const { IncubatorHub } = await import('../../src/components/dashboard/IncubatorHub.tsx');
const { TelegramVerificationCard } = await import('../../src/components/telegram/TelegramVerificationCard.tsx');
const { normalizeLegacyWorkspace, workspaceHref } = await import(
  '../../src/components/dashboard/DashboardNavigationContext.tsx'
);
const {
  returnToKey,
  saveVerificationReturnTo,
  peekVerificationReturnTo,
  clearVerificationReturnTo,
} = await import('../../src/lib/verification-gate.ts');
const { getFocusableElements, handleFocusTrapKeyDown } = await import('../../src/lib/ui/focusTrap.ts');

const WALLET_A = '11111111111111111111111111111111';
const WALLET_B = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

async function mountUi(el) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  await act(async () => {
    root.render(el);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 25));
  });
  return {
    container,
    async update(nextEl) {
      await act(async () => {
        root.render(nextEl);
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
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Phase 2 Nav [1/5]: Legacy URL aliases map cleanly to canonical 6 workspaces', () => {
  assert.deepEqual(normalizeLegacyWorkspace(null, null), { workspace: 'OVERVIEW', feed: 'ALPHA' });
  assert.deepEqual(normalizeLegacyWorkspace('ALPHA', null), { workspace: 'ALPHA_FEED', feed: 'ALPHA' });
  assert.deepEqual(normalizeLegacyWorkspace('MAX_ALPHA', null), { workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' });
  assert.deepEqual(normalizeLegacyWorkspace('ALPHA_FEED', 'MAX_ALPHA'), { workspace: 'ALPHA_FEED', feed: 'MAX_ALPHA' });
  assert.deepEqual(normalizeLegacyWorkspace('SOCIAL', null), { workspace: 'RAIDS', feed: 'ALPHA' });
  assert.deepEqual(normalizeLegacyWorkspace('ADMIN', null), { workspace: 'REVIEW_QUEUE', feed: 'ALPHA' });
  assert.deepEqual(normalizeLegacyWorkspace('WATCHLIST', null), { workspace: 'OVERVIEW', feed: 'ALPHA' });
  assert.equal(workspaceHref('OVERVIEW'), '/dashboard');
  assert.equal(workspaceHref('ALPHA_FEED', 'ALPHA'), '/dashboard?tab=ALPHA_FEED&feed=ALPHA');
  assert.equal(workspaceHref('ALPHA_FEED', 'MAX_ALPHA'), '/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA');
  assert.equal(workspaceHref('SUBMIT_ALPHA'), '/dashboard?tab=SUBMIT_ALPHA');
  assert.equal(workspaceHref('RAIDS'), '/dashboard?tab=RAIDS');
  assert.equal(workspaceHref('STAKE'), '/dashboard?tab=STAKE');
  assert.equal(workspaceHref('REVIEW_QUEUE'), '/dashboard?tab=REVIEW_QUEUE');
});

test('Phase 2 Nav & D1 [2/5]: DashboardSidebar visibility matrix & Review Queue submission-only badge', async () => {
  const matrix = [
    {
      name: 'Free guest',
      props: { isAdmin: false, canAccessAlphaFeed: false, canAccessSubmitAlpha: false },
      visible: ['tab-overview', 'tab-raids', 'tab-stake'],
      hidden: ['tab-alpha-feed', 'tab-submit-alpha', 'tab-review-queue'],
    },
    {
      name: 'Ordinary Member',
      props: { isAdmin: false, canAccessAlphaFeed: true, canAccessSubmitAlpha: false },
      visible: ['tab-overview', 'tab-alpha-feed', 'tab-raids', 'tab-stake'],
      hidden: ['tab-submit-alpha', 'tab-review-queue'],
    },
    {
      name: 'Ordinary PRO',
      props: { isAdmin: false, canAccessAlphaFeed: true, canAccessSubmitAlpha: true },
      visible: ['tab-overview', 'tab-alpha-feed', 'tab-submit-alpha', 'tab-raids', 'tab-stake'],
      hidden: ['tab-review-queue'],
    },
    {
      name: 'Free Admin (D1)',
      props: { isAdmin: true, canAccessAlphaFeed: false, canAccessSubmitAlpha: false },
      visible: ['tab-overview', 'tab-raids', 'tab-stake', 'tab-review-queue'],
      hidden: ['tab-alpha-feed', 'tab-submit-alpha'],
    },
    {
      name: 'Member Admin (D1)',
      props: { isAdmin: true, canAccessAlphaFeed: true, canAccessSubmitAlpha: false },
      visible: ['tab-overview', 'tab-alpha-feed', 'tab-raids', 'tab-stake', 'tab-review-queue'],
      hidden: ['tab-submit-alpha'],
    },
    {
      name: 'PRO Admin (D1)',
      props: { isAdmin: true, canAccessAlphaFeed: true, canAccessSubmitAlpha: true },
      visible: ['tab-overview', 'tab-alpha-feed', 'tab-submit-alpha', 'tab-raids', 'tab-stake', 'tab-review-queue'],
      hidden: [],
    },
  ];

  for (const row of matrix) {
    const view = await mountUi(
      React.createElement(DashboardSidebar, {
        active: 'OVERVIEW',
        onSelect: () => {},
        itemState: {
          ALPHA_FEED: { count: 9 },
          REVIEW_QUEUE: { count: 3 },
        },
        ...row.props,
      })
    );
    try {
      for (const id of row.visible) {
        assert.ok(view.container.querySelector(`[data-testid="${id}"]`), `${row.name} must see ${id}`);
      }
      for (const id of row.hidden) {
        assert.equal(view.container.querySelector(`[data-testid="${id}"]`), null, `${row.name} must hide ${id}`);
      }
      assert.equal(view.container.querySelector('[data-testid="tab-max-alpha"]'), null);
      assert.equal(view.container.querySelector('[data-testid="tab-admin"]'), null);
      if (row.props.isAdmin) {
        assert.equal(
          view.container.querySelector('[data-testid="tab-review-queue-badge"]')?.textContent?.trim(),
          '3',
          'Review Queue badge shows pending submission count only'
        );
      }
    } finally {
      await view.unmount();
    }
  }
});

test('Phase 2 D1 [3/5]: IncubatorHub grants Free Admin Review Queue while blocking Alpha Feed, Max Alpha & Submit Alpha', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/campaigns')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, alphas: [] }) };
  };

  const freeAdminGenesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    isAdmin: true,
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'FREE', label: 'Free', multiplier: 1, usdTarget: 0, min: 0, baseCapSol: 0, rank: 0 },
    isUnlocked: false,
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'guest',
      membershipTier: 'free',
      isAdmin: true,
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: '2030-01-01T00:00:00.000Z',
    },
  });

  try {
    // Direct URL to REVIEW_QUEUE mounts Review Queue workspace for Free Admin
    shims.updateUrl('http://localhost:3008/dashboard?tab=REVIEW_QUEUE');
    const reviewView = await mountUi(
      React.createElement(
        SolanaWalletContext.Provider,
        { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
        React.createElement(
          VerificationDismissalProvider,
          null,
          React.createElement(
            GenesisContext.Provider,
            { value: freeAdminGenesis },
            React.createElement(IncubatorHub)
          )
        )
      )
    );
    try {
      await reviewView.flush(40);
      assert.ok(reviewView.container.querySelector('[data-testid="review-queue-workspace"]'));
    } finally {
      await reviewView.unmount();
    }

    // Direct URL to ALPHA_FEED grants Free Admin full access (no MembershipRestrictionScreen)
    shims.updateUrl('http://localhost:3008/dashboard?tab=ALPHA_FEED&feed=ALPHA');
    const alphaBlockedView = await mountUi(
      React.createElement(
        SolanaWalletContext.Provider,
        { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
        React.createElement(
          VerificationDismissalProvider,
          null,
          React.createElement(
            GenesisContext.Provider,
            { value: freeAdminGenesis },
            React.createElement(IncubatorHub)
          )
        )
      )
    );
    try {
      await alphaBlockedView.flush(40);
      assert.equal(alphaBlockedView.container.textContent.includes('MEMBER TIER REQUIRED'), false);
      assert.ok(alphaBlockedView.container.querySelector('[data-testid="alpha-feed-tabs"]'));
    } finally {
      await alphaBlockedView.unmount();
    }

    // Direct URL to SUBMIT_ALPHA grants Free Admin full access (no PRO EXCLUSIVE restriction)
    shims.updateUrl('http://localhost:3008/dashboard?tab=SUBMIT_ALPHA');
    const submitBlockedView = await mountUi(
      React.createElement(
        SolanaWalletContext.Provider,
        { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
        React.createElement(
          VerificationDismissalProvider,
          null,
          React.createElement(
            GenesisContext.Provider,
            { value: freeAdminGenesis },
            React.createElement(IncubatorHub)
          )
        )
      )
    );
    try {
      await submitBlockedView.flush(40);
      assert.ok(submitBlockedView.container.textContent.includes('Submit Alpha'));
      assert.equal(submitBlockedView.container.textContent.includes('PRO EXCLUSIVE'), false);
    } finally {
      await submitBlockedView.unmount();
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Phase 2 [4/5]: TelegramVerificationCard shows ADMIN + real tier without faking PRO and focusTrap wraps Tab navigation', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      wallet: WALLET_A,
      tier: 'free',
      membershipTier: 'free',
      isAdmin: true,
      entitlement: { tier: 'free', membershipTier: 'free', isAdmin: true, verified: true },
      telegram: {
        connected: false,
        identity: { status: 'not_connected' },
        community: { status: 'not_joined', tier: null },
        notifications: { status: 'disabled', preferences: { calls: true, tpSl: true, news: true } },
      },
      permissions: { canJoinCommunity: false, canReceiveAlerts: true, targetTier: null },
    }),
  });

  const adminFreeGenesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    isAdmin: true,
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'FREE', label: 'Free', multiplier: 1, usdTarget: 0, min: 0, baseCapSol: 0, rank: 0 },
  });

  const view = await mountUi(
    React.createElement(
      GenesisContext.Provider,
      { value: adminFreeGenesis },
      React.createElement(TelegramVerificationCard, {
        connected: true,
        isPro: false,
        isVerified: true,
        needsVerification: false,
        walletAddress: WALLET_A,
      })
    )
  );
  try {
    await view.flush(40);
    const text = view.container.textContent || '';
    assert.ok(text.includes('ADMIN — Full Access Verified'), `Expected Admin full access label, got: ${text}`);
    assert.ok(!text.includes('Not Qualified'), 'Admin must NEVER display Not Qualified on Telegram card');
    assert.ok(!text.includes('PRO — Verified'), 'Free Admin must NEVER display PRO — Verified on Telegram card');
  } finally {
    await view.unmount();
    globalThis.fetch = origFetch;
  }

  // Focus trap utility test
  const trapContainer = dom.document.createElement('div');
  const btn1 = dom.document.createElement('button');
  btn1.textContent = 'First';
  btn1.focus = () => {
    dom.document.activeElement = btn1;
  };
  const btn2 = dom.document.createElement('button');
  btn2.textContent = 'Last';
  btn2.focus = () => {
    dom.document.activeElement = btn2;
  };
  trapContainer.appendChild(btn1);
  trapContainer.appendChild(btn2);
  dom.document.body.appendChild(trapContainer);

  try {
    const focusables = getFocusableElements(trapContainer);
    assert.equal(focusables.length, 2);

    btn2.focus();
    let prevented = false;
    handleFocusTrapKeyDown(
      { key: 'Tab', shiftKey: false, preventDefault: () => { prevented = true; } },
      trapContainer
    );
    assert.equal(prevented, true);
    assert.equal(dom.document.activeElement, btn1, 'Tab from last must wrap to first focusable');

    prevented = false;
    handleFocusTrapKeyDown(
      { key: 'Tab', shiftKey: true, preventDefault: () => { prevented = true; } },
      trapContainer
    );
    assert.equal(prevented, true);
    assert.equal(dom.document.activeElement, btn2, 'Shift+Tab from first must wrap to last focusable');
  } finally {
    if (trapContainer.parentNode) trapContainer.parentNode.removeChild(trapContainer);
  }
});

test('Phase 2 D2 [5/5]: returnTo key follows exact returnTo:<wallet> convention and clears on wallet switch', () => {
  shims.sessionStorage.clear();
  assert.equal(returnToKey('AbCd123'), 'returnTo:abcd123');
  saveVerificationReturnTo(WALLET_A, { workspace: 'STAKE' }, { storage: shims.sessionStorage });
  saveVerificationReturnTo(WALLET_B, { workspace: 'RAIDS' }, { storage: shims.sessionStorage });
  assert.equal(peekVerificationReturnTo(WALLET_A, { storage: shims.sessionStorage })?.workspace, 'STAKE');
  clearVerificationReturnTo(WALLET_A, { storage: shims.sessionStorage });
  assert.equal(peekVerificationReturnTo(WALLET_A, { storage: shims.sessionStorage }), null);
  assert.equal(peekVerificationReturnTo(WALLET_B, { storage: shims.sessionStorage })?.workspace, 'RAIDS');
});
