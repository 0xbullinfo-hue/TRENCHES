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
const {
  buildOverviewModel,
  formatMembershipCountdown,
  getRaidParticipationLabel,
  isTestFixtureCampaign,
} = await import('../../src/lib/dashboard/overviewModel.ts');
const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
const { DISCONNECTED_AUTH_SESSION } = await import('../../src/lib/auth/sessionState.ts');

async function mountOverview(props) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(React.createElement(DashboardOverview, props));
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    },
  };
}

test('Phase 12 [1/4]: Campaign provenance isolates synthetic fixtures without suppressing legitimate titles containing test/e2e', () => {
  const now = Date.parse('2026-11-25T10:00:00.000Z');
  const synthetic = {
    id: 'camp-syn',
    title: 'UX Test Camp 6',
    description: 'Fixture',
    tweetUrl: 'https://x.com/TrenchLabsHQ/status/1000000000000000006',
    rewardAmount: '1,000 $H42',
    status: 'ACTIVE',
    createdAt: '2026-11-25T00:00:00.000Z',
    expiresAt: '2026-11-26T00:00:00.000Z',
  };
  const explicitFixture = {
    id: 'camp-exp',
    title: 'Explicit Fixture',
    description: 'Fixture',
    tweetUrl: 'https://x.com/real/status/999',
    rewardAmount: '1,000 $H42',
    status: 'ACTIVE',
    createdAt: '2026-11-25T00:00:00.000Z',
    expiresAt: '2026-11-26T00:00:00.000Z',
    isTestFixture: true,
  };
  const legitimateWithTestWord = {
    id: 'camp-real',
    title: 'E2E Stress Test Community Raid',
    description: 'Genuine live campaign whose title includes test & e2e.',
    tweetUrl: 'https://x.com/trenchlabs/status/2119887254965702747',
    rewardAmount: '50,000 $H42',
    status: 'ACTIVE',
    createdAt: '2026-11-25T00:00:00.000Z',
    expiresAt: '2026-11-26T00:00:00.000Z',
    userSubmission: {
      id: 'sub-1',
      campaignId: 'camp-real',
      walletAddress: 'W1',
      xHandle: '@u1',
      retweetUrl: 'https://x.com/u1/status/1',
      status: 'PENDING',
      submittedAt: '2026-11-25T01:00:00.000Z',
    },
  };

  assert.equal(isTestFixtureCampaign(synthetic), true);
  assert.equal(isTestFixtureCampaign(explicitFixture), true);
  assert.equal(isTestFixtureCampaign(legitimateWithTestWord), false);

  const model = buildOverviewModel({
    authSession: DISCONNECTED_AUTH_SESSION,
    campaigns: [synthetic, explicitFixture, legitimateWithTestWord],
    now,
  });

  assert.equal(model.raidsTeaser?.activeCount, 1);
  assert.equal(model.raidsTeaser?.featuredRaid.id, 'camp-real');
  assert.equal(getRaidParticipationLabel(legitimateWithTestWord), 'PENDING REVIEW');
  assert.equal(
    getRaidParticipationLabel({ userSubmission: { ...legitimateWithTestWord.userSubmission, status: 'AIRDROPPED' } }),
    'APPROVED'
  );
  assert.equal(getRaidParticipationLabel({}), 'NOT ENTERED');
});

test('Phase 12 [2/4]: Admin without PRO keeps D1 isolation (no MAX_ALPHA or Submit Alpha quick actions, Admin pill & Review Queue only)', async () => {
  const adminWallet = 'AdminWallet111111111111111111111111111111111';
  const view = await mountOverview({
    connected: true,
    walletAddress: adminWallet,
    shortAddress: 'Admin...1111',
    tier: { id: 'FREE' },
    isUnlocked: false,
    isAdmin: true,
    isVerified: true,
    hasPublishedAlpha: true,
    authSession: {
      walletAddress: adminWallet,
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
    alphas: [
      {
        id: 'max-1',
        name: 'Secret Max',
        ticker: '$SMAX',
        chain: 'SOL',
        callType: 'MAX_ALPHA',
        isMaxAlpha: true,
        destinations: ['MAX_ALPHA'],
        publishStatus: 'PUBLISHED',
        ageMinutes: 1,
        summary: 'Pro only thesis',
        takeProfits: [],
      },
    ],
    campaigns: [],
    onSelectTab: () => {},
  });

  try {
    assert.ok(view.container.querySelector('[data-testid="overview-admin-pill"]'));
    const quick = view.container.querySelector('[data-testid="overview-quick-actions"]')?.textContent || '';
    assert.ok(quick.includes('Review Queue'));
    assert.ok(quick.includes('Open Alpha Feed'));
    assert.ok(quick.includes('Open Max Alpha'));
    assert.ok(quick.includes('Submit Alpha'));
    assert.ok(view.container.textContent.includes('$SMAX'));
    assert.equal(view.container.querySelector('[data-testid="overview-latest-alpha-unentitled"]'), null);
  } finally {
    await view.unmount();
  }
});

test('Phase 12 [3/4]: PRO Overview displays welcome, countdown, Telegram status, MAX_ALPHA research, and PRO quick actions', async () => {
  const proWallet = 'ProWallet11111111111111111111111111111111111';
  const futureExpiry = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
  assert.ok(formatMembershipCountdown(futureExpiry)?.includes('Expires in 10d'));

  const view = await mountOverview({
    connected: true,
    walletAddress: proWallet,
    shortAddress: 'ProW...1111',
    tier: { id: 'PRO' },
    isUnlocked: true,
    isAdmin: false,
    isVerified: true,
    authSession: {
      walletAddress: proWallet,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'pro',
      membershipTier: 'pro',
      isAdmin: false,
      stakedAmount: 35000,
      tokenSymbol: '$H42',
      tierExpiresAt: futureExpiry,
      telegramConnected: true,
      onboardingComplete: false,
      expiresAt: futureExpiry,
    },
    alphas: [
      {
        id: 'max-1',
        name: 'Apex Protocol',
        ticker: '$APEX',
        chain: 'BASE',
        callType: 'MAX_ALPHA',
        isMaxAlpha: true,
        destinations: ['MAX_ALPHA'],
        publishStatus: 'PUBLISHED',
        ageMinutes: 5,
        summary: 'Institutional inflow thesis.',
        takeProfits: [],
      },
    ],
    campaigns: [],
    onSelectTab: () => {},
  });

  try {
    const details = view.container.querySelector('[data-testid="overview-account-details"]')?.textContent || '';
    assert.ok(details.includes('35,000 $H42'));
    assert.ok(details.includes('Telegram: Connected'));
    assert.ok(view.container.querySelector('[data-testid="overview-expiry-countdown"]'));
    const quick = view.container.querySelector('[data-testid="overview-quick-actions"]')?.textContent || '';
    assert.ok(quick.includes('Open Alpha Feed'));
    assert.ok(quick.includes('Open Max Alpha'));
    assert.ok(quick.includes('Submit Alpha'));
    assert.equal(quick.includes('Review Queue'), false);
    assert.ok(view.container.textContent.includes('$APEX'));
  } finally {
    await view.unmount();
  }
});

test('Phase 12 [4/4]: Overview keeps 3 persistent blocks max and preserves contextual notice dismissal', async () => {
  storageMock.clear();
  const wallet = 'MemberWallet1111111111111111111111111111111';
  const view = await mountOverview({
    connected: true,
    walletAddress: wallet,
    shortAddress: 'Memb...1111',
    tier: { id: 'LAB_MEMBER' },
    isUnlocked: true,
    isVerified: true,
    authSession: {
      walletAddress: wallet,
      walletConnected: true,
      cryptoVerified: true,
      tier: 'member',
      membershipTier: 'member',
      isAdmin: false,
      stakedAmount: 1000,
      tokenSymbol: '$H42',
      tierExpiresAt: null,
      telegramConnected: false,
      onboardingComplete: false,
      expiresAt: null,
    },
    customNotice: {
      id: 'notice-p12-1',
      title: 'Action Notice',
      message: 'Real account update.',
      tone: 'info',
    },
    alphas: [],
    campaigns: [],
  });

  try {
    const persistent = view.container.querySelector('[data-testid="overview-persistent-blocks"]');
    assert.equal(persistent?.getAttribute('data-block-count'), '1');
    assert.ok(view.container.querySelector('[data-testid="onboarding-checklist"]'));
    assert.ok(view.container.querySelector('[data-testid="overview-block-contextual-notice"]'));

    const dismissNotice = view.container.querySelector('[data-testid="dismiss-contextual-notice"]');
    await act(async () => {
      dismissNotice.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(view.container.querySelector('[data-testid="overview-block-contextual-notice"]'), null);
  } finally {
    await view.unmount();
  }
});
