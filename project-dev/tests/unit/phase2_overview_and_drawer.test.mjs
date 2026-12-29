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

const { makeMockGenesisContext, makeSampleCampaign, makeMockPublicKey, makeMockWalletContext } =
  await import('./helpers/campaign_card_harness.tsx');
const { WalletContext: SolanaWalletContext } = await import('@solana/wallet-adapter-react');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { VerificationDismissalProvider } = await import(
  '../../src/context/VerificationDismissalContext.tsx'
);
const { AccountDrawerProvider, useAccountDrawer } = await import(
  '../../src/context/AccountDrawerContext.tsx'
);
const { AccountDrawer } = await import('../../src/components/account/AccountDrawer.tsx');
const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
const { DashboardSidebar } = await import('../../src/components/dashboard/DashboardSidebar.tsx');
const { IncubatorHub } = await import('../../src/components/dashboard/IncubatorHub.tsx');
const { TerminalHeader } = await import('../../src/components/TerminalHeader.tsx');
const { buildOverviewModel, sanitizeContextualNoticeForTier } = await import(
  '../../src/lib/dashboard/overviewModel.ts'
);

const WALLET_A = '11111111111111111111111111111111';

function makeAlpha(overrides = {}) {
  return {
    id: 'a1',
    name: 'Standard Signal',
    ticker: '$STD',
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'Live',
    category: 'MOVERS',
    allocationLabel: 'Allocation',
    allocation: '1 SOL',
    endsAt: null,
    risk: 2,
    riskRewardRatio: '1:3',
    stopLoss: '-20%',
    takeProfits: [],
    pinned: false,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    minTier: 'LAB_MEMBER',
    minTierLabel: 'Member',
    minBalanceRequired: 1000,
    locked: false,
    ca: null,
    links: [],
    summary: 'Call summary',
    marketCap: '$200K',
    marketCapUsd: 200000,
    volume24h: '$10K',
    netInflow24h: '$1K',
    change24hPct: 10,
    age: '5m',
    ageMinutes: 5,
    caller: '@desk',
    callerWinRate: '70%',
    deployedVia: 'Pump.fun',
    callType: 'ALPHA',
    publishStatus: 'PUBLISHED',
    sparkline: [],
    art: { bgFrom: '#111', bgTo: '#222', accent: '#10b981', secondary: '#059669', motif: 'pill' },
    ...overrides,
  };
}

async function mountUi(element) {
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
        await new Promise((r) => setTimeout(r, 30));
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

test('Phase 2 [1/7]: Membership status strip renders all canonical strings including Admin without fabricating stake dependency', () => {
  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: null,
        walletConnected: false,
        cryptoVerified: false,
        tier: 'guest',
        expiresAt: null,
      },
    }).membershipLabel,
    'CONNECT WALLET · VIEW MEMBERSHIP'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: false,
        tier: 'guest',
        expiresAt: null,
      },
    }).membershipLabel,
    'WALLET CONNECTED · VERIFY TO VIEW MEMBERSHIP'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'member',
        expiresAt: null,
      },
    }).membershipLabel,
    'MEMBER ACTIVE · ALPHA CALLS UNLOCKED · PRO REQUIRED FOR MAX ALPHA'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'pro',
        stakedAmount: 25000,
        tokenSymbol: 'GENESIS',
        tierExpiresAt: '2026-03-12T00:00:00.000Z',
        expiresAt: null,
      },
    }).membershipLabel,
    'PRO ACTIVE · 25,000 GENESIS LOCKED · EXPIRES 12 MAR'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'pro',
        expiresAt: null,
      },
    }).membershipLabel,
    'PRO ACTIVE · FULL ALPHA ACCESS'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        expiresAt: null,
      },
      hasExpiredProStake: true,
    }).membershipLabel,
    'PRO EXPIRED · RESTAKE TO UNLOCK ALPHA FEED'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        membershipTier: 'free',
        expiresAt: null,
      },
      hasExpiredProStake: false,
    }).membershipLabel,
    'NOT PRO · STAKE TO UNLOCK ALPHA FEED'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        membershipTier: 'free',
        isAdmin: true,
        expiresAt: null,
      },
      hasExpiredProStake: false,
    }).membershipLabel,
    'ADMIN ACCESS · FULL PLATFORM ACCESS',
    'ADMIN ACCESS · FULL PLATFORM ACCESS'
  );

  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'pro',
        membershipTier: 'pro',
        isAdmin: true,
        expiresAt: null,
      },
      hasExpiredProStake: false,
    }).membershipLabel,
    'ADMIN + PRO ACTIVE · FULL PLATFORM ACCESS',
    'ADMIN + PRO ACTIVE · FULL PLATFORM ACCESS'
  );
});

test('Phase 2 [2/7]: Overview persistent block count adapts dynamically (1, 2, or 3) and Block 4 always renders below Block 3', async () => {
  const memberSession = {
    walletAddress: WALLET_A,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'member',
    expiresAt: null,
  };

  // Only Membership Strip (1 block)
  assert.equal(
    buildOverviewModel({ authSession: memberSession, alphas: [], campaigns: [] }).persistentBlockCount,
    1
  );

  // Membership + Raids Available (2 blocks)
  const activeCamp = makeSampleCampaign({ status: 'ACTIVE' });
  assert.equal(
    buildOverviewModel({ authSession: memberSession, alphas: [], campaigns: [activeCamp] })
      .persistentBlockCount,
    2
  );

  // Membership + Latest Alpha + Raids Available (3 blocks)
  const alphaItem = makeAlpha();
  const fullModel = buildOverviewModel({
    authSession: memberSession,
    alphas: [alphaItem],
    campaigns: [activeCamp],
  });
  assert.equal(fullModel.persistentBlockCount, 3);

  const view = await mountUi(
    React.createElement(
      VerificationDismissalProvider,
      null,
      React.createElement(DashboardOverview, {
        connected: true,
        walletAddress: WALLET_A,
        shortAddress: '1111...1111',
        tier: { id: 'LAB_MEMBER' },
        isUnlocked: true,
        isVerified: true,
        needsVerification: false,
        authSession: memberSession,
        alphas: [alphaItem],
        campaigns: [activeCamp],
        submissionNotifications: [
          {
            id: 'sub-evt-1',
            campaignId: activeCamp.id,
            campaignTitle: activeCamp.title,
            status: 'AIRDROPPED',
          },
        ],
      })
    )
  );
  try {
    const persistent = view.container.querySelector('[data-testid="overview-persistent-blocks"]');
    const notice = view.container.querySelector('[data-testid="overview-block-contextual-notice"]');
    assert.ok(persistent);
    assert.ok(notice);
    assert.equal(persistent.getAttribute('data-block-count'), '3');
    // Verify DOM order cleanly by walking childNodes depth-first: Block 1..3 precede Block 4
    const orderedIds = [];
    const walk = (node) => {
      const tid = typeof node?.getAttribute === 'function' ? node.getAttribute('data-testid') : null;
      if (tid) orderedIds.push(tid);
      if (Array.isArray(node?.childNodes)) {
        for (const child of node.childNodes) walk(child);
      }
    };
    walk(view.container);
    const raidsIdx = orderedIds.indexOf('overview-block-raids-available');
    const noticeIdx = orderedIds.indexOf('overview-block-contextual-notice');
    assert.ok(raidsIdx !== -1 && noticeIdx !== -1 && raidsIdx < noticeIdx, 'Block 4 contextual notice must render after Block 3');
  } finally {
    await view.unmount();
  }
});

test('Phase 2 [3/7]: Contextual notice entitlement protection blocks Max Alpha leaks for Member and Free tiers', async () => {
  const leakNotice = {
    id: 'n1',
    title: 'Max Alpha Updated',
    message: 'A published Max Alpha call has been updated.',
    tone: 'info',
  };

  const sanitizedMember = sanitizeContextualNoticeForTier(leakNotice, {
    walletConnected: true,
    cryptoVerified: true,
    tier: 'member',
  });
  assert.equal(sanitizedMember?.message, 'Research has been updated.');
  assert.ok(!/max[\s_-]*alpha/i.test(`${sanitizedMember?.title} ${sanitizedMember?.message}`));

  const sanitizedPro = sanitizeContextualNoticeForTier(leakNotice, {
    walletConnected: true,
    cryptoVerified: true,
    tier: 'pro',
  });
  assert.equal(sanitizedPro?.message, 'A published Max Alpha call has been updated.');
});

test('Phase 2 [4/7]: Overview hides verification banner for disconnected guests and removes old Overview widgets', async () => {
  const view = await mountUi(
    React.createElement(
      VerificationDismissalProvider,
      null,
      React.createElement(DashboardOverview, {
        connected: false,
        shortAddress: '',
        tier: { id: 'LOCKED' },
        isUnlocked: false,
        isVerified: false,
        needsVerification: false,
        onVerifyWallet: () => undefined,
        campaigns: [makeSampleCampaign()],
      })
    )
  );
  try {
    assert.equal(view.container.querySelector('[data-testid="overview-account-alerts"]'), null);
    assert.ok(view.container.querySelector('[data-testid="overview-block-membership"]'));
    assert.ok(
      view.container.textContent.includes('CONNECT WALLET · VIEW MEMBERSHIP')
    );
    assert.ok(view.container.querySelector('[data-testid="overview-block-raids-available"]'));
    assert.equal(view.container.textContent.includes('New Calls'), false);
    assert.equal(view.container.querySelector('[data-testid="my-pinned-posts"]'), null);
    assert.equal(view.container.querySelector('[data-testid="user-call-history"]'), null);
  } finally {
    await view.unmount();
  }
});

test('Phase 2 [5/7]: Five-tab AccountDrawer defaults to CONTENT or HISTORY on pending submission notification and shows dismissible first-open helper', async () => {
  shims.localStorage.clear();
  shims.sessionStorage.clear();
  const origFetch = globalThis.fetch;

  let campaignWithNotification = makeSampleCampaign({
    id: 'raid-notif-1',
    title: 'Rewarded Sprint',
    userSubmission: {
      id: 'sub-1',
      campaignId: 'raid-notif-1',
      walletAddress: WALLET_A,
      xHandle: '@raider',
      xRetweetLink: 'https://x.com/raider/status/1',
      status: 'AIRDROPPED',
      submittedAt: '2026-11-20T00:00:00.000Z',
      airdroppedAt: '2026-11-21T00:00:00.000Z',
    },
  });

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/campaigns')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          campaigns: campaignWithNotification ? [campaignWithNotification] : [],
        }),
      };
    }
    if (u.includes('/api/verification/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          wallet: WALLET_A,
          tier: 'member',
          telegram: { connected: false, identity_status: 'not_connected' },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, entries: [] }) };
  };

  let drawerCtrl = null;
  function Capture() {
    drawerCtrl = useAccountDrawer();
    return null;
  }

  const proGenesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    shortAddress: '1111...1111',
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'LAB_MEMBER', label: 'Member', multiplier: 2, usdTarget: 20, min: 0, baseCapSol: 1, rank: 1 },
    isUnlocked: true,
  });

  const view = await mountUi(
    React.createElement(
      GenesisContext.Provider,
      { value: proGenesis },
      React.createElement(
        AccountDrawerProvider,
        null,
        React.createElement(Capture),
        React.createElement(TerminalHeader),
        React.createElement(AccountDrawer, { campaignsOverride: [campaignWithNotification] })
      )
    )
  );

  try {
    await view.flush(40);
    // Drawer stays closed automatically after verification (never auto-opens)
    assert.equal(drawerCtrl.isOpen, false);
    assert.ok(view.container.querySelector('[data-testid="account-drawer-notification-dot"]'));

    // Click avatar -> defaults to HISTORY because actionable notification is pending
    const avatarBtn = view.container.querySelector('[data-testid="account-drawer-trigger"]');
    await act(async () => {
      avatarBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.isOpen, true);
    assert.equal(drawerCtrl.activeTab, 'HISTORY');
    assert.ok(view.container.querySelector('[data-testid="drawer-submission-notifications"]'));

    // Five tabs exist when Getting Started criteria not yet met
    for (const id of [
      'drawer-tab-content',
      'drawer-tab-history',
      'drawer-tab-notifications',
      'drawer-tab-wallet',
      'drawer-tab-getting-started',
    ]) {
      assert.ok(view.container.querySelector(`[data-testid="${id}"]`), `Missing ${id}`);
    }

    // Optional first-open helper is visible & dismissible
    assert.ok(view.container.querySelector('[data-testid="drawer-first-open-helper"]'));
    assert.ok(
      view.container
        .querySelector('[data-testid="drawer-first-open-helper"]')
        .textContent.includes('Your account settings, wallet, and Telegram are here.')
    );
    await act(async () => {
      view.container
        .querySelector('[data-testid="dismiss-first-open-helper"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(view.container.querySelector('[data-testid="drawer-first-open-helper"]'), null);

    // Acknowledge / close HISTORY -> reopening defaults to CONTENT
    await act(async () => {
      view.container
        .querySelector('[data-testid="close-account-drawer"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.isOpen, false);
    assert.equal(drawerCtrl.hasPendingSubmissionNotification, false);

    await act(async () => {
      avatarBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.activeTab, 'CONTENT');
  } finally {
    await view.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 2 [6/7]: Getting Started hides ONLY when all 4 conditions pass and reappears if any condition becomes false', async () => {
  shims.localStorage.clear();
  shims.sessionStorage.clear();
  const origFetch = globalThis.fetch;

  let tgConnectedServer = true;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/verification/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          wallet: WALLET_A,
          tier: 'pro',
          telegram: {
            connected: tgConnectedServer,
            identity_status: tgConnectedServer ? 'connected' : 'not_connected',
          },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [], entries: [] }) };
  };

  let drawerCtrl = null;
  function Capture() {
    drawerCtrl = useAccountDrawer();
    return null;
  }

  const proVerified = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    shortAddress: '1111...1111',
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'PRO', label: 'Pro', multiplier: 3, usdTarget: 250, min: 0, baseCapSol: 1, rank: 2 },
    isUnlocked: true,
  });

  const view = await mountUi(
    React.createElement(
      GenesisContext.Provider,
      { value: proVerified },
      React.createElement(
        AccountDrawerProvider,
        null,
        React.createElement(Capture),
        React.createElement(AccountDrawer, { campaignsOverride: [] })
      )
    )
  );

  try {
    await view.flush(40);
    // Condition 1+2+3+4 all satisfied -> Getting Started hidden
    assert.equal(drawerCtrl.showGettingStartedTab, false);

    // If Telegram disconnects -> Getting Started reappears
    await act(async () => {
      drawerCtrl.setTelegramConnected(false);
    });
    assert.equal(drawerCtrl.showGettingStartedTab, true);

    await act(async () => {
      drawerCtrl.setTelegramConnected(true);
    });
    assert.equal(drawerCtrl.showGettingStartedTab, false);

    // If server verification expires (cryptoVerified: false) -> Getting Started reappears
    const unverifiedAgain = makeMockGenesisContext({
      connected: true,
      publicKeyBase58: WALLET_A,
      shortAddress: '1111...1111',
      needsSignature: true,
      verificationState: 'CONNECTED_UNVERIFIED',
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: false,
        tier: 'guest',
        expiresAt: null,
      },
    });
    await view.update(
      React.createElement(
        GenesisContext.Provider,
        { value: unverifiedAgain },
        React.createElement(
          AccountDrawerProvider,
          null,
          React.createElement(Capture),
          React.createElement(AccountDrawer, { campaignsOverride: [] })
        )
      )
    );
    await view.flush(40);
    assert.equal(drawerCtrl.showGettingStartedTab, true);
  } finally {
    await view.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 2 [7/7]: Disconnected Stake renders single CONNECT TO STAKE action while global header control switches to secondary styling', async () => {
  shims.updateUrl('http://localhost:3008/dashboard?tab=STAKE');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, campaigns: [] }),
  });

  let connectClicks = 0;
  const guestGenesis = makeMockGenesisContext({
    connected: false,
    connectWallet: () => {
      connectClicks += 1;
    },
  });

  const view = await mountUi(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: false, publicKey: null }) },
      React.createElement(
        VerificationDismissalProvider,
        null,
        React.createElement(
          GenesisContext.Provider,
          { value: guestGenesis },
          React.createElement(
            AccountDrawerProvider,
            null,
            React.createElement(TerminalHeader),
            React.createElement(IncubatorHub)
          )
        )
      )
    )
  );

  try {
    await view.flush(50);
    const headerControl = view.container.querySelector('[data-testid="header-wallet-control"]');
    assert.equal(headerControl?.getAttribute('data-stake-secondary'), 'true');

    const connectToStakeBtn = view.container.querySelector('[data-testid="connect-to-stake-btn"]');
    assert.ok(connectToStakeBtn, 'Disconnected Stake must show single CONNECT TO STAKE action');
    assert.equal(connectToStakeBtn.textContent.trim(), 'CONNECT TO STAKE');
    assert.equal(view.container.querySelector('input[type="number"]'), null);

    await act(async () => {
      connectToStakeBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(connectClicks, 1);
  } finally {
    await view.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 2 [8/8]: Unverified admin wallet does not reveal Admin sidebar tab until server cryptoVerified === true', async () => {
  const unverifiedAdminGenesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    isAdmin: true,
    needsSignature: true,
    verificationState: 'CONNECTED_UNVERIFIED',
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: false,
      tier: 'guest',
      expiresAt: null,
    },
  });

  const view = await mountUi(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
      React.createElement(
        GenesisContext.Provider,
        { value: unverifiedAdminGenesis },
        React.createElement(DashboardSidebar, { active: 'OVERVIEW', onSelect: () => { } })
      )
    )
  );

  try {
    await view.flush(20);
    assert.equal(
      view.container.querySelector('[data-testid="tab-review-queue"]'),
      null,
      'Unverified admin wallet must NOT expose Review Queue sidebar item'
    );

    const verifiedAdminGenesis = makeMockGenesisContext({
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
        expiresAt: '2030-01-01T00:00:00.000Z',
      },
    });
    await view.update(
      React.createElement(
        SolanaWalletContext.Provider,
        { value: makeMockWalletContext({ connected: true, publicKey: makeMockPublicKey(WALLET_A) }) },
        React.createElement(
          GenesisContext.Provider,
          { value: verifiedAdminGenesis },
          React.createElement(DashboardSidebar, { active: 'OVERVIEW', onSelect: () => { } })
        )
      )
    );
    await view.flush(20);
    assert.ok(
      view.container.querySelector('[data-testid="tab-review-queue"]'),
      'Verified admin session must expose Review Queue sidebar item'
    );
    assert.ok(
      Boolean(view.container.querySelector('[data-testid="tab-alpha-feed"]')),
      'Free Admin must receive full Alpha Feed access in sidebar'
    );
    assert.ok(
      Boolean(view.container.querySelector('[data-testid="tab-submit-alpha"]')),
      'Free Admin must receive full Submit Alpha access in sidebar'
    );
  } finally {
    await view.unmount();
  }
});
