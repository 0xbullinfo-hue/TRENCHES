import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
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
const { AuthProvider, useAuthState } = await import('../../src/context/AuthContext.tsx');
const { WalletContext } = await import('../../src/context/WalletContext.tsx');
const { VerificationDismissalProvider } = await import(
  '../../src/context/VerificationDismissalContext.tsx'
);
const { AccountDrawerProvider, useAccountDrawer } = await import(
  '../../src/context/AccountDrawerContext.tsx'
);
const { AccountDrawer } = await import('../../src/components/account/AccountDrawer.tsx');
const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
const { OnboardingChecklist } = await import(
  '../../src/components/dashboard/OnboardingChecklist.tsx'
);
const { TerminalHeader } = await import('../../src/components/TerminalHeader.tsx');
const { formatMembershipStripLabel, buildAuthSessionState } = await import(
  '../../src/lib/auth/sessionState.ts'
);
const {
  buildOverviewModel,
  formatAlphaPublishedTime,
  formatRaidTiming,
  readDismissedOverviewNoticeIds,
  persistDismissedOverviewNoticeId,
} = await import('../../src/lib/dashboard/overviewModel.ts');
const { hasPublishedAlphaRecords } = await import('../../src/server/alphas-data.ts');

const WALLET_A = '11111111111111111111111111111111';
const WALLET_B = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';

function makeAlpha(overrides = {}) {
  return {
    id: 'alpha-p3-1',
    name: 'Research Alpha One',
    ticker: '$RAO',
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
    summary: 'Low float catalyst with on-chain liquidity inflows.',
    marketCap: '$220K',
    marketCapUsd: 220000,
    volume24h: '$15K',
    netInflow24h: '$3K',
    change24hPct: 18,
    age: '12m',
    ageMinutes: 12,
    caller: '@desk',
    callerWinRate: '72%',
    deployedVia: 'Pump.fun',
    callType: 'ALPHA',
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-11-22T10:00:00.000Z',
    updatedAt: null,
    sparkline: [],
    art: { bgFrom: '#0A1628', bgTo: '#101F38', accent: '#4BE5A8', secondary: '#2BD696', motif: 'pill' },
    ...overrides,
  };
}

async function mountUi(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  await act(async () => {
    root.render(element);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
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
    async flush(ms = 35) {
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

test('Phase 3 [1/8]: Membership strip uses configured GENESIS symbol, real staked amount & expiry, abbreviated fallback, and never hardcodes TRN', () => {
  const fullProLabel = formatMembershipStripLabel({
    walletAddress: WALLET_A,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'pro',
    isAdmin: false,
    stakedAmount: 25000,
    tokenSymbol: 'GENESIS',
    tierExpiresAt: '2026-03-12T00:00:00.000Z',
  });
  assert.equal(fullProLabel, 'PRO ACTIVE · 25,000 GENESIS LOCKED · EXPIRES 12 MAR');
  assert.ok(!fullProLabel.includes('TRN'));

  // Missing amount/expiry uses honest abbreviated PRO label (no fake numbers)
  const abbreviatedPro = formatMembershipStripLabel({
    walletAddress: WALLET_A,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'pro',
    isAdmin: false,
    stakedAmount: null,
    tokenSymbol: 'GENESIS',
    tierExpiresAt: null,
  });
  assert.equal(abbreviatedPro, 'PRO ACTIVE · FULL ALPHA ACCESS');
  assert.ok(!abbreviatedPro.includes('25,000'));
  assert.ok(!abbreviatedPro.includes('12 MAR'));

  // Partial: staked amount present without expiry date
  const amountOnlyPro = formatMembershipStripLabel({
    walletAddress: WALLET_A,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'pro',
    isAdmin: false,
    stakedAmount: 18400.25,
    tokenSymbol: 'GENESIS',
    tierExpiresAt: null,
  });
  assert.equal(amountOnlyPro, 'PRO ACTIVE · 18,400.25 GENESIS LOCKED');

  // Admin without PRO never fakes PRO or loses Admin strip label
  assert.equal(
    formatMembershipStripLabel({
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'guest',
      isAdmin: true,
      stakedAmount: null,
      tokenSymbol: 'GENESIS',
      tierExpiresAt: null,
    }),
    'ADMIN ACCESS · FULL RESEARCH DESK ACCESS'
  );
  assert.equal(
    formatMembershipStripLabel({
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      isAdmin: false,
    }),
    'MEMBER ACTIVE · ALPHA CALLS UNLOCKED · PRO REQUIRED FOR MAX ALPHA'
  );
  assert.equal(
    formatMembershipStripLabel({
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'guest',
      isAdmin: false,
    }),
    'NOT PRO · STAKE TO UNLOCK ALPHA FEED'
  );
  assert.equal(
    formatMembershipStripLabel(
      {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        isAdmin: false,
      },
      { hasExpiredProStake: true }
    ),
    'PRO EXPIRED · RESTAKE TO UNLOCK ALPHA FEED'
  );
});

test('Phase 3 [2/8]: hasPublishedAlpha server helper and /api/auth/session expose only boolean without restricted metadata and client keeps 401 unauthenticated', async () => {
  assert.equal(await hasPublishedAlphaRecords([]), false);
  assert.equal(
    await hasPublishedAlphaRecords([
      makeAlpha({ publishStatus: 'DRAFT', callType: 'ALPHA' }),
      makeAlpha({ id: 'w1', publishStatus: 'PUBLISHED', callType: 'WATCHLIST' }),
    ]),
    false
  );
  assert.equal(
    await hasPublishedAlphaRecords([
      makeAlpha({ id: 'm1', publishStatus: 'PUBLISHED', callType: 'MAX_ALPHA', isMaxAlpha: true }),
    ]),
    true
  );

  const prevSecret = process.env.SESSION_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.SESSION_SECRET = 'p'.repeat(40);
  process.env.NODE_ENV = 'test';

  try {
    const route = await import('../../src/app/api/auth/session/route.ts');
    const unauthRes = await route.GET(
      new NextRequest('http://localhost:3008/api/auth/session', { method: 'GET' })
    );
    assert.equal(unauthRes.status, 401);
    const unauthJson = await unauthRes.json();
    assert.equal(unauthJson.authenticated, false);
    assert.equal(unauthJson.cryptoVerified, false);
    assert.equal(typeof unauthJson.hasPublishedAlpha, 'boolean');
    assert.equal(unauthJson.tokenSymbol, 'GENESIS');
    assert.equal(unauthJson.stakedAmount, null);
    assert.equal('items' in unauthJson, false);
    assert.equal('ticker' in unauthJson, false);
    assert.equal('ca' in unauthJson, false);
    assert.equal('summary' in unauthJson, false);

    // Sign POST and confirm 200 GET preserves tokenSymbol, hasPublishedAlpha, and non-forged session
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    const ts = Date.now();
    const msg = `TrenchLabs Access|POST|/api/auth/session|${ts}`;
    const pkcs8Header = Buffer.from('302e020100300506032b657004220420', 'hex');
    const privateKey = crypto.createPrivateKey({
      key: Buffer.concat([pkcs8Header, Buffer.from(kp.secretKey.slice(0, 32))]),
      format: 'der',
      type: 'pkcs8',
    });
    const sigHex = Buffer.from(crypto.sign(null, Buffer.from(msg, 'utf8'), privateKey)).toString('hex');
    const postRes = await route.POST(
      new NextRequest('http://localhost:3008/api/auth/session', {
        method: 'POST',
        headers: { 'x-wallet': wallet, 'x-timestamp': String(ts), 'x-signature': sigHex },
      })
    );
    assert.equal(postRes.status, 200);
    const sessionCookie = postRes.cookies.get('trench_session')?.value;
    const authRes = await route.GET(
      new NextRequest('http://localhost:3008/api/auth/session', {
        method: 'GET',
        headers: { cookie: `trench_session=${encodeURIComponent(sessionCookie)}` },
      })
    );
    assert.equal(authRes.status, 200);
    const authJson = await authRes.json();
    assert.equal(typeof authJson.hasPublishedAlpha, 'boolean');
    assert.equal(authJson.tokenSymbol, 'GENESIS');
    assert.equal('items' in authJson, false);
  } finally {
    process.env.SESSION_SECRET = prevSecret;
    process.env.NODE_ENV = prevNodeEnv;
  }

  // Client AuthProvider extracts hasPublishedAlpha from 401 without promoting authentication
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/auth/session')) {
      return {
        ok: false,
        status: 401,
        json: async () => ({
          authenticated: false,
          cryptoVerified: false,
          hasPublishedAlpha: true,
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  let observedAuth = null;
  function CaptureAuth() {
    observedAuth = useAuthState();
    return null;
  }

  const walletCtx = makeMockGenesisContext({
    connected: false,
    publicKeyBase58: null,
    demoPreset: 'disconnected',
  });
  const authView = await mountUi(
    React.createElement(
      SolanaWalletContext.Provider,
      { value: makeMockWalletContext({ connected: false, publicKey: null }) },
      React.createElement(
        WalletContext.Provider,
        {
          value: {
            ...walletCtx,
            balance: 0,
            setOnChainBalance: () => undefined,
            setServerTier: () => undefined,
            serverTier: null,
          },
        },
        React.createElement(
          VerificationDismissalProvider,
          null,
          React.createElement(AuthProvider, null, React.createElement(CaptureAuth))
        )
      )
    )
  );
  try {
    await authView.flush(40);
    assert.equal(observedAuth.hasPublishedAlpha, true);
    assert.equal(observedAuth.authSession.cryptoVerified, false);
    assert.equal(observedAuth.authSession.tier, 'guest');
    assert.equal(observedAuth.verificationState, 'DISCONNECTED');
  } finally {
    await authView.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 3 [3/8]: Latest Alpha enforces unentitled concise state vs collapse, Member/PRO details (ticker, chain, thesis, time), and Admin D1 isolation', async () => {
  const secretMaxAlpha = makeAlpha({
    id: 'secret-max-1',
    name: 'Hidden Whale Setup',
    ticker: '$HWHALE',
    chain: 'BASE',
    callType: 'MAX_ALPHA',
    isMaxAlpha: true,
    summary: 'Confidential Max Alpha thesis.',
  });
  const memberAlpha = makeAlpha({
    id: 'alpha-1',
    name: 'Public Desk Call',
    ticker: '$PDC',
    chain: 'SOL',
    callType: 'ALPHA',
    isMaxAlpha: false,
    summary: 'Strong DEX liquidity breakout.',
    publishedAt: '2026-11-22T14:20:00.000Z',
  });

  // Unentitled Free Admin with leaked alphas prop + hasPublishedAlpha=true sees concise notice ONLY (no ticker/thesis!)
  const freeAdminView = await mountUi(
    React.createElement(
      VerificationDismissalProvider,
      null,
      React.createElement(DashboardOverview, {
        connected: true,
        walletAddress: WALLET_A,
        shortAddress: '1111...1111',
        tier: { id: 'FREE' },
        isAdmin: true,
        isUnlocked: false,
        isVerified: true,
        hasPublishedAlpha: true,
        alphas: [memberAlpha, secretMaxAlpha],
        campaigns: [],
        authSession: {
          walletAddress: WALLET_A,
          walletConnected: true,
          cryptoVerified: true,
          tier: 'guest',
          membershipTier: 'free',
          isAdmin: true,
          expiresAt: '2030-01-01T00:00:00.000Z',
        },
      })
    )
  );
  try {
    const text = freeAdminView.container.textContent;
    assert.ok(text.includes('ADMIN ACCESS · FULL RESEARCH DESK ACCESS'));
    assert.ok(text.includes('New research has been published.'));
    assert.equal(text.includes('$PDC'), false);
    assert.equal(text.includes('$HWHALE'), false);
    assert.equal(text.includes('Confidential Max Alpha'), false);
    assert.equal(text.includes('Strong DEX liquidity'), false);
    assert.equal(freeAdminView.container.querySelector('[data-testid="overview-block-raids-available"]'), null);
  } finally {
    await freeAdminView.unmount();
  }

  // Unentitled guest with hasPublishedAlpha=false collapses Block 2 completely
  const emptyGuestView = await mountUi(
    React.createElement(
      VerificationDismissalProvider,
      null,
      React.createElement(DashboardOverview, {
        connected: false,
        shortAddress: '',
        tier: { id: 'LOCKED' },
        isUnlocked: false,
        hasPublishedAlpha: false,
        campaigns: [],
      })
    )
  );
  try {
    assert.equal(emptyGuestView.container.querySelector('[data-testid="overview-block-latest-alpha"]'), null);
    assert.equal(emptyGuestView.container.querySelector('[data-testid="overview-block-raids-available"]'), null);
  } finally {
    await emptyGuestView.unmount();
  }

  // Member with only MAX_ALPHA in DB collapses Block 2 completely (never learns Max Alpha exists)
  const memberOnlyMaxModel = buildOverviewModel({
    authSession: {
      walletAddress: WALLET_A,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      isAdmin: false,
      expiresAt: null,
    },
    hasPublishedAlpha: true,
    alphas: [secretMaxAlpha],
    campaigns: [],
  });
  assert.equal(memberOnlyMaxModel.latestAlpha, null);
  assert.equal(memberOnlyMaxModel.showUnentitledAlphaTeaser, false);
  assert.equal(memberOnlyMaxModel.persistentBlockCount, 1);

  // Member with published ALPHA shows ticker, chain, thesis, and publication time
  const memberView = await mountUi(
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
        alphas: [memberAlpha],
        campaigns: [],
      })
    )
  );
  try {
    const blockText = memberView.container.querySelector('[data-testid="overview-block-latest-alpha"]')?.textContent || '';
    assert.ok(blockText.includes('$PDC'));
    assert.ok(blockText.includes('SOL'));
    assert.ok(blockText.includes('Strong DEX liquidity breakout.'));
    assert.ok(blockText.includes(formatAlphaPublishedTime(memberAlpha)));
    assert.ok(blockText.includes('Open Alpha Calls'));
  } finally {
    await memberView.unmount();
  }
});

test('Phase 3 [4/8]: Raids renders real reward + timing and unverified Overview suppresses competing Stake upgrade CTA', async () => {
  const now = new Date('2026-11-22T12:00:00.000Z').getTime();
  const raidWithExpiry = makeSampleCampaign({
    id: 'raid-timed-1',
    title: 'Weekend Blitz',
    rewardAmount: '12,000 $H42',
    expiresAt: '2026-11-25T12:00:00.000Z',
  });
  assert.equal(formatRaidTiming(raidWithExpiry, now), '3d left · Ends 25 NOV');

  const unverifiedView = await mountUi(
    React.createElement(
      VerificationDismissalProvider,
      null,
      React.createElement(DashboardOverview, {
        connected: true,
        walletAddress: WALLET_A,
        shortAddress: '1111...1111',
        tier: { id: 'LOCKED' },
        isUnlocked: false,
        isVerified: false,
        needsVerification: true,
        campaigns: [raidWithExpiry],
        onVerifyWallet: () => undefined,
        onSelectTab: () => undefined,
      })
    )
  );
  try {
    assert.ok(unverifiedView.container.querySelector('[data-testid="overview-verify-wallet-btn"]'));
    assert.equal(unverifiedView.container.querySelector('[data-testid="overview-stake-nav-btn"]'), null);
    assert.equal(unverifiedView.container.textContent.includes('Upgrade on Stake'), false);
    const raidBlock = unverifiedView.container.querySelector('[data-testid="overview-block-raids-available"]');
    assert.ok(raidBlock.textContent.includes('12,000 $H42'));
    assert.ok(raidBlock.textContent.includes('Ends 25 NOV'));
    assert.equal(raidBlock.className.includes('raid-'), false, 'Raids Block must use neutral Ink D6 styling');
  } finally {
    await unverifiedView.unmount();
  }
});

test('Phase 3 [5/8]: Block 4 renders only real events and persists dismissal by exact event ID and wallet across reload', async () => {
  shims.localStorage.clear();
  const now = new Date('2026-11-22T12:00:00.000Z').getTime();

  // Verified FREE & expired PRO produce zero fabricated/duplicate contextual notices
  assert.equal(
    buildOverviewModel({
      authSession: {
        walletAddress: WALLET_A,
        walletConnected: true,
        cryptoVerified: true,
        tier: 'guest',
        isAdmin: false,
        expiresAt: null,
      },
      hasExpiredProStake: true,
      now,
    }).contextualNotice,
    null
  );

  // PRO expiring >7d does NOT trigger, <=7d DOES trigger real notice
  const farExpirySession = {
    walletAddress: WALLET_A,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'pro',
    tierExpiresAt: '2026-12-10T00:00:00.000Z',
    isAdmin: false,
    expiresAt: null,
  };
  assert.equal(buildOverviewModel({ authSession: farExpirySession, now }).contextualNotice, null);

  const soonExpirySession = {
    ...farExpirySession,
    tierExpiresAt: '2026-11-26T00:00:00.000Z',
  };
  const proExpiringNotice = buildOverviewModel({
    authSession: soonExpirySession,
    now,
  }).contextualNotice;
  assert.equal(proExpiringNotice?.id, 'pro-expiring:2026-11-26T00:00:00.000Z');

  // Interactive dismissal persists per wallet & event ID without suppressing another event or another wallet
  const updatedAlpha = makeAlpha({
    id: 'upd-1',
    ticker: '$UPD',
    publishedAt: '2026-11-22T09:00:00.000Z',
    updatedAt: '2026-11-22T11:30:00.000Z',
  });
  const view1 = await mountUi(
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
        alphas: [updatedAlpha],
      })
    )
  );
  try {
    const noticeEl = view1.container.querySelector('[data-testid="overview-block-contextual-notice"]');
    assert.ok(noticeEl);
    assert.equal(noticeEl.getAttribute('data-event-id'), 'alpha-updated:upd-1:2026-11-22T11:30:00.000Z');
    await act(async () => {
      view1.container
        .querySelector('[data-testid="dismiss-contextual-notice"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(view1.container.querySelector('[data-testid="overview-block-contextual-notice"]'), null);
    assert.deepEqual(readDismissedOverviewNoticeIds(WALLET_A), [
      'alpha-updated:upd-1:2026-11-22T11:30:00.000Z',
    ]);
  } finally {
    await view1.unmount();
  }

  // Remounting (reload) keeps dismissed event hidden for Wallet A, yet another event ID still appears
  const view2 = await mountUi(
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
        alphas: [updatedAlpha],
        submissionNotifications: [
          { id: 'raid-win-2', campaignId: 'c2', campaignTitle: 'Raid Two', status: 'AIRDROPPED' },
        ],
      })
    )
  );
  try {
    const notice2 = view2.container.querySelector('[data-testid="overview-block-contextual-notice"]');
    assert.ok(notice2);
    assert.equal(notice2.getAttribute('data-event-id'), 'raid-reward-approved:raid-win-2');
    // Wallet B did not dismiss updatedAlpha
    assert.deepEqual(readDismissedOverviewNoticeIds(WALLET_B), []);
    persistDismissedOverviewNoticeId(WALLET_B, 'other-evt');
    assert.deepEqual(readDismissedOverviewNoticeIds(WALLET_A), [
      'alpha-updated:upd-1:2026-11-22T11:30:00.000Z',
    ]);
  } finally {
    await view2.unmount();
  }
});

test('Phase 3 [6/8]: AccountDrawer enforces body scroll lock, ARIA tabpanels, arrow/Home/End keys, and OnboardingChecklist guards unverified Step 1', async () => {
  shims.localStorage.clear();
  shims.sessionStorage.clear();

  // OnboardingChecklist must NOT mark connected-unverified wallet Step 1 as completed/authenticated
  const unverifiedChecklist = await mountUi(
    React.createElement(OnboardingChecklist, {
      walletAddress: WALLET_A,
      isWalletConnected: true,
      isVerified: false,
      isUnlockedOverride: false,
    })
  );
  try {
    const txt = unverifiedChecklist.container.textContent;
    assert.ok(txt.includes('1 of 5 Complete'));
    assert.ok(txt.includes('sign once in Overview to verify'));
    assert.equal(txt.includes('Wallet successfully authenticated'), false);
  } finally {
    await unverifiedChecklist.unmount();
  }

  let drawerCtrl = null;
  function CaptureDrawer() {
    drawerCtrl = useAccountDrawer();
    return null;
  }

  const memberGenesis = makeMockGenesisContext({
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
      { value: memberGenesis },
      React.createElement(
        AccountDrawerProvider,
        null,
        React.createElement(CaptureDrawer),
        React.createElement(TerminalHeader),
        React.createElement(AccountDrawer, { campaignsOverride: [] })
      )
    )
  );

  try {
    // Disconnected header would use ghost CONNECT, while verified header uses Ink/Mint trigger
    await act(async () => {
      drawerCtrl.openDrawer();
    });
    await view.flush(20);
    assert.equal(dom.document.body.style.overflow, 'hidden');

    const contentTab = view.container.querySelector('[data-testid="drawer-tab-content"]');
    assert.equal(contentTab.getAttribute('aria-controls'), 'drawer-panel-CONTENT');
    assert.equal(
      view.container.querySelector('[data-testid="drawer-panel-content"]')?.getAttribute('role'),
      'tabpanel'
    );
    assert.equal(
      view.container.querySelector('[data-testid="drawer-panel-content"]')?.getAttribute('aria-labelledby'),
      'drawer-tab-btn-CONTENT'
    );

    // ArrowRight moves to HISTORY; End moves to GETTING_STARTED; Home returns to CONTENT
    await act(async () => {
      contentTab.dispatchEvent(Object.assign(new dom.Event('keydown', { bubbles: true, cancelable: true }), { key: 'ArrowRight' }));
    });
    assert.equal(drawerCtrl.activeTab, 'HISTORY');
    const historyTab = view.container.querySelector('[data-testid="drawer-tab-history"]');
    await act(async () => {
      historyTab.dispatchEvent(Object.assign(new dom.Event('keydown', { bubbles: true, cancelable: true }), { key: 'End' }));
    });
    assert.equal(drawerCtrl.activeTab, 'GETTING_STARTED');
    const gsTab = view.container.querySelector('[data-testid="drawer-tab-getting-started"]');
    await act(async () => {
      gsTab.dispatchEvent(Object.assign(new dom.Event('keydown', { bubbles: true, cancelable: true }), { key: 'Home' }));
    });
    assert.equal(drawerCtrl.activeTab, 'CONTENT');

    // Escape closes and restores body scroll lock
    await act(async () => {
      dom.window.dispatchEvent(Object.assign(new dom.Event('keydown', { bubbles: true, cancelable: true }), { key: 'Escape' }));
    });
    assert.equal(drawerCtrl.isOpen, false);
    assert.equal(dom.document.body.style.overflow, '');
  } finally {
    await view.unmount();
  }
});

test('Phase 3 [7/8]: AccountDrawerContext clears stale campaign notifications immediately on wallet switch/disconnect', async () => {
  const origFetch = globalThis.fetch;
  let resolveWalletB = null;

  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/verification/status')) {
      return { ok: true, status: 200, json: async () => ({ telegram: { connected: false } }) };
    }
    if (u.includes(WALLET_A)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          campaigns: [
            makeSampleCampaign({
              id: 'camp-a',
              title: 'Wallet A Secret Raid',
              userSubmission: {
                id: 'sub-a',
                campaignId: 'camp-a',
                walletAddress: WALLET_A,
                xHandle: '@a',
                xRetweetLink: 'https://x.com/a/status/1',
                status: 'AIRDROPPED',
                submittedAt: '2026-11-20T00:00:00.000Z',
                airdroppedAt: '2026-11-21T00:00:00.000Z',
              },
            }),
          ],
        }),
      };
    }
    if (u.includes(WALLET_B)) {
      return await new Promise((resolve) => {
        resolveWalletB = () =>
          resolve({
            ok: true,
            status: 200,
            json: async () => ({ ok: true, campaigns: [] }),
          });
      });
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [] }) };
  };

  let drawerCtrl = null;
  function CaptureDrawer() {
    drawerCtrl = useAccountDrawer();
    return null;
  }

  const genA = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: WALLET_A,
    shortAddress: '1111...1111',
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'LAB_MEMBER', label: 'Member', multiplier: 2, usdTarget: 20, min: 0, baseCapSol: 1, rank: 1 },
  });
  const view = await mountUi(
    React.createElement(
      GenesisContext.Provider,
      { value: genA },
      React.createElement(
        AccountDrawerProvider,
        null,
        React.createElement(CaptureDrawer),
        React.createElement(TerminalHeader)
      )
    )
  );

  try {
    await view.flush(40);
    assert.equal(drawerCtrl.actionableNotifications.length, 1);
    assert.ok(view.container.querySelector('[data-testid="account-drawer-notification-dot"]'));

    // Switch to Wallet B while Wallet B fetch is still pending -> Wallet A notifications immediately vanish
    const genB = makeMockGenesisContext({
      connected: true,
      publicKeyBase58: WALLET_B,
      shortAddress: 'Toke...Q5DA',
      needsSignature: false,
      verificationState: 'VERIFIED',
      tier: { id: 'LAB_MEMBER', label: 'Member', multiplier: 2, usdTarget: 20, min: 0, baseCapSol: 1, rank: 1 },
    });
    await view.update(
      React.createElement(
        GenesisContext.Provider,
        { value: genB },
        React.createElement(
          AccountDrawerProvider,
          null,
          React.createElement(CaptureDrawer),
          React.createElement(TerminalHeader)
        )
      )
    );
    await view.flush(15);
    assert.equal(drawerCtrl.actionableNotifications.length, 0);
    assert.equal(view.container.querySelector('[data-testid="account-drawer-notification-dot"]'), null);
    resolveWalletB?.();
    await view.flush(20);
  } finally {
    await view.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 3 [8/8]: Migrated Phase 3 source files exclude purple/orange category classes, blur backdrops, and hardcoded TRN strings', () => {
  const checkedFiles = [
    'src/components/dashboard/DashboardOverview.tsx',
    'src/components/TerminalHeader.tsx',
    'src/components/account/AccountDrawer.tsx',
    'src/components/dashboard/MyPinnedPosts.tsx',
    'src/components/dashboard/UserCallHistoryPanel.tsx',
    'src/components/dashboard/WeeklyPerformanceDigest.tsx',
    'src/components/dashboard/ProProgressBar.tsx',
    'src/components/dashboard/OnboardingChecklist.tsx',
    'src/components/telegram/TelegramVerificationCard.tsx',
    'src/lib/auth/sessionState.ts',
    'src/lib/dashboard/overviewModel.ts',
  ];

  for (const rel of checkedFiles) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(
      /(bg|text|border)-(raid|alpha)-/.test(src),
      false,
      `${rel} must not use prohibited legacy purple/orange category classes`
    );
    assert.equal(
      src.includes('backdrop-blur'),
      false,
      `${rel} must not use prohibited glass/blur backdrop classes`
    );
    assert.equal(
      /\bTRN\b/.test(src),
      false,
      `${rel} must never hardcode sample symbol TRN`
    );
  }
});

test('Phase 3 [9/9]: Relocated Account Drawer tabs execute real interactive workflows, API calls, raidId targeting, and clean drawer closure', async () => {
  const origFetch = globalThis.fetch;
  const fetchCalls = [];
  const notifRequests = [];
  const sessionRequests = [];
  const unpinCalls = [];
  let boundEvm = '';

  const pinnedAlpha = makeAlpha({
    id: 'alpha-pin-1',
    name: 'Pinned Catalyst',
    ticker: '$PINC',
    callType: 'ALPHA',
  });
  const raidCamp = makeSampleCampaign({
    id: 'raid-pin-1',
    title: 'Pinned Raid Nine',
    rewardAmount: '2,500 $H42',
    userSubmission: {
      id: 'sub-p9',
      campaignId: 'raid-pin-1',
      walletAddress: WALLET_A,
      xHandle: '@user9',
      xRetweetLink: 'https://x.com/user9/status/9',
      status: 'AIRDROPPED',
      submittedAt: '2026-11-20T00:00:00.000Z',
      airdroppedAt: '2026-11-21T00:00:00.000Z',
    },
  });

  globalThis.fetch = async (url, init) => {
    const u = String(url);
    fetchCalls.push({ url: u, method: init?.method || 'GET' });
    if (u.includes('/api/campaigns')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [raidCamp] }) };
    }
    if (u.includes('/api/ledger')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          entries: [
            {
              id: 'l-1',
              ticker: '$PINC',
              chain: 'SOL',
              contractAddress: 'So11111111111111111111111111111111111111112',
              outcome: 'PROFIT',
              multiplier: 4.5,
              closedAt: new Date(Date.now() - 86400 * 1000).toISOString(),
            },
          ],
        }),
      };
    }
    if (u.includes('/api/stake/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          current_tier: 'member',
          gap_to_pro_usd: 150,
          eligible_for_pro: false,
          thresholds: { pro: { usd_target: 250 } },
        }),
      };
    }
    if (u.includes('/api/verification/status')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          entitlement: { membershipTier: 'member', verified: true, isAdmin: false },
          telegram: {
            connected: false,
            identity: { status: 'connected' },
            community: { tier: 'member', status: 'not_joined', joinedAt: null },
            notifications: {
              status: 'enabled',
              preferences: { new_calls: true, tp_alerts: false, sl_alerts: true, chains: [] },
            },
          },
          actions: { canConnect: true, canJoinCommunity: true, canEnableNotifications: true },
          target_tier: 'member',
        }),
      };
    }
    if (u.includes('/api/verification/notifications')) {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      notifRequests.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          preferences: {
            new_calls: true,
            tp_alerts: body?.preferences?.tp_alerts ?? false,
            sl_alerts: true,
            chains: [],
          },
        }),
      };
    }
    if (u.includes('/api/verification/session')) {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      sessionRequests.push(body);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          deep_link: 'https://t.me/Trenchlabs_bot?start=vs_test9',
          expires_at: Date.now() + 600_000,
        }),
      };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  let drawerCtrl = null;
  function CaptureDrawer() {
    drawerCtrl = useAccountDrawer();
    return null;
  }

  let view = null;
  const makeProps = () =>
    makeMockGenesisContext({
      connected: true,
      publicKeyBase58: WALLET_A,
      shortAddress: '1111...1111',
      needsSignature: false,
      verificationState: 'VERIFIED',
      tier: { id: 'LAB_MEMBER', label: 'Member', multiplier: 2, usdTarget: 20, min: 0, baseCapSol: 1, rank: 1 },
      isUnlocked: true,
      alphas: [pinnedAlpha],
      favorites: [
        { kind: 'ALPHA', id: 'alpha-pin-1', createdAt: '2026-11-21T10:00:00.000Z' },
        { kind: 'RAID', id: 'raid-pin-1', createdAt: '2026-11-22T10:00:00.000Z' },
      ],
      toggleFavorite: (kind, id) => unpinCalls.push({ kind, id }),
      portfolio: {
        claimedCount: 1,
        totalRealizedPnl: '+1.4 SOL',
        history: [
          {
            ticker: '$PINC',
            chain: 'SOL',
            size: '1 SOL',
            pnl: '+1.4 SOL',
            pnlPositive: true,
            claimedAt: '2026-11-21T00:00:00.000Z',
            sig: '5abc1234567890',
          },
        ],
      },
      boundEvmAddress: boundEvm,
      setBoundEvmAddress: (addr) => {
        if (!addr) {
          boundEvm = '';
          return true;
        }
        if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) return false;
        boundEvm = addr;
        return true;
      },
    });

  const renderTree = () =>
    React.createElement(
      GenesisContext.Provider,
      { value: makeProps() },
      React.createElement(
        AccountDrawerProvider,
        null,
        React.createElement(CaptureDrawer),
        React.createElement(AccountDrawer, { campaignsOverride: [raidCamp] })
      )
    );

  try {
    shims.localStorage.removeItem(`trenchlabs_onboarding_dismissed_v1:${WALLET_A}`);
    view = await mountUi(renderTree());

    // 1. CONTENT: filter, unpin callback, and Raid open preserves ?raidId=
    await act(async () => drawerCtrl.openDrawer('CONTENT'));
    await view.flush(20);
    await act(async () => {
      view.container.querySelector('[data-testid="pinned-filter-raid"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(view.container.querySelector('[data-testid="pinned-post-item-alpha-pin-1"]'), null);
    assert.ok(view.container.querySelector('[data-testid="pinned-post-item-raid-pin-1"]'));
    await act(async () => {
      view.container.querySelector('[data-testid="pinned-filter-all"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await act(async () => {
      view.container.querySelector('[data-testid="unpin-post-alpha-pin-1"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.deepEqual(unpinCalls, [{ kind: 'ALPHA', id: 'alpha-pin-1' }]);
    await act(async () => {
      view.container.querySelector('[data-testid="pinned-post-item-raid-pin-1"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.isOpen, false);
    assert.ok(dom.window.location.search.includes('tab=RAIDS'));
    assert.ok(dom.window.location.search.includes('raidId=raid-pin-1'));

    // 2. HISTORY: personal allocation, Mark reviewed clears dot, WeeklyPerformanceDigest /api/ledger + Full ledger closes drawer
    await act(async () => drawerCtrl.openDrawer('HISTORY'));
    await view.flush(40);
    assert.ok(view.container.textContent.includes('+1.4 SOL'));
    assert.ok(fetchCalls.some((c) => c.url.includes('/api/ledger')));
    await act(async () => {
      view.container.querySelector('[data-testid="acknowledge-submission-notifications"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.hasPendingSubmissionNotification, false);
    const ledgerLink = Array.from(view.container.querySelectorAll('a')).find((a) =>
      a.getAttribute('href') === '/ledger'
    );
    assert.ok(ledgerLink, 'Expected Full ledger link');
    await act(async () => {
      ledgerLink.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.isOpen, false);

    // 3. NOTIFICATIONS: TelegramVerificationCard status, pref update POST, alert toggle POST, session POST
    await act(async () => drawerCtrl.openDrawer('NOTIFICATIONS'));
    await view.flush(40);
    await act(async () => {
      view.container.querySelector('[data-testid="tg-pref-tp_alerts"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await view.flush(20);
    assert.deepEqual(notifRequests[0], { preferences: { tp_alerts: true } });
    await act(async () => {
      view.container.querySelector('[data-testid="tg-toggle-notifications-btn"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await view.flush(20);
    assert.deepEqual(notifRequests[1], { enabled: false });
    await act(async () => {
      view.container.querySelector('[data-testid="telegram-connect-btn"]').dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await view.flush(20);
    assert.deepEqual(sessionRequests[0], { target_tier: 'member' });
    assert.ok(view.container.querySelector('[data-testid="telegram-pending-state"]'));

    // 4. WALLET: EVM validation + valid binding + ProProgressBar /api/stake/status + Stake link closes drawer
    await act(async () => drawerCtrl.setActiveTab('WALLET'));
    await view.flush(40);
    const evmInput = view.container.querySelector('input[aria-label="EVM address"]');
    const evmForm = view.container.querySelector('form');
    await act(async () => {
      dom.setInputValue(evmInput, 'invalid-evm');
    });
    await act(async () => {
      evmForm.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
    });
    assert.equal(boundEvm, '');
    assert.ok(view.container.textContent.includes('Invalid EVM address'));
    const validEvm = '0x1234567890abcdef1234567890abcdef12345678';
    await act(async () => {
      dom.setInputValue(evmInput, validEvm);
    });
    await act(async () => {
      evmForm.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }));
    });
    await view.update(renderTree());
    assert.equal(boundEvm, validEvm);
    assert.ok(view.container.textContent.includes('40%'));
    assert.ok(view.container.textContent.includes('$150'));
    const proStakeLink = Array.from(view.container.querySelectorAll('a')).find((a) =>
      a.getAttribute('href') === '/dashboard/stake'
    );
    assert.ok(proStakeLink);
    await act(async () => {
      proStakeLink.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.isOpen, false);

    // 5. GETTING STARTED: Step 3 Stake link closes drawer + Dismiss persists per-wallet onboarding state
    await act(async () => drawerCtrl.openDrawer('GETTING_STARTED'));
    await view.flush(30);
    const gsStakeLink = Array.from(view.container.querySelectorAll('a')).find((a) =>
      a.getAttribute('href') === '/dashboard/stake'
    );
    assert.ok(gsStakeLink);
    await act(async () => {
      gsStakeLink.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.isOpen, false);
    await act(async () => drawerCtrl.openDrawer('GETTING_STARTED'));
    await view.flush(30);
    await act(async () => {
      view.container
        .querySelector('button[aria-label="Dismiss onboarding checklist"]')
        .dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(drawerCtrl.onboardingDismissed, true);
  } finally {
    if (view) await view.unmount();
    globalThis.fetch = origFetch;
  }
});
