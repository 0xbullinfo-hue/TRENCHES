import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://127.0.0.1:3000/dashboard?tab=RAIDS');
globalThis.self = globalThis;

const React = (await import('react')).default;
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');

const { CampaignSection, filterRaidsByStatus, isRaidCampaignCompleted } = await import(
  '../../src/components/campaigns/CampaignSection.tsx'
);
const { CampaignCard } = await import('../../src/components/campaigns/CampaignCard.tsx');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { WalletContext, makeMockWalletContext, makeMockGenesisContext } = await import(
  './helpers/campaign_card_harness.tsx'
);

function withProviders(node) {
  return React.createElement(
    WalletContext.Provider,
    { value: makeMockWalletContext() },
    React.createElement(
      GenesisContext.Provider,
      { value: makeMockGenesisContext() },
      node
    )
  );
}

function makeCampaign(overrides = {}) {
  return {
    id: 'raid-p10-1',
    title: 'Phase 10 Active Raid',
    description: 'Like and retweet announcement.',
    tweetUrl: 'https://x.com/trenchlabs/status/1',
    rewardAmount: '50,000 Tokens',
    totalPool: '500,000 Tokens',
    status: 'ACTIVE',
    targetActions: ['Like', 'Retweet'],
    durationHours: 24,
    createdAt: '2026-11-22T00:00:00.000Z',
    expiresAt: '2099-01-01T00:00:00.000Z',
    ...overrides,
  };
}

afterEach(() => {
  document.body.innerHTML = '';
});

test('Phase 10 [1/3]: filterRaidsByStatus classifies ACTIVE, expired, COMPLETED and AIRDROPPED campaigns accurately', () => {
  const active = makeCampaign({ id: 'r-active' });
  const pending = makeCampaign({
    id: 'r-pending',
    userSubmission: {
      id: 'sub-p',
      campaignId: 'r-pending',
      walletAddress: 'Wallet1111111111111111111111111111111111111',
      xHandle: '@user1',
      retweetUrl: 'https://x.com/user1/status/1',
      status: 'PENDING',
      submittedAt: '2026-11-22T01:00:00.000Z',
    },
  });
  const expired = makeCampaign({ id: 'r-expired', expiresAt: '2020-01-01T00:00:00.000Z' });
  const completed = makeCampaign({ id: 'r-completed', status: 'COMPLETED' });
  const airdropped = makeCampaign({
    id: 'r-airdropped',
    userSubmission: {
      id: 'sub-a',
      campaignId: 'r-airdropped',
      walletAddress: 'Wallet1111111111111111111111111111111111111',
      xHandle: '@user1',
      retweetUrl: 'https://x.com/user1/status/2',
      status: 'AIRDROPPED',
      submittedAt: '2026-11-22T01:00:00.000Z',
    },
  });

  const all = [active, pending, expired, completed, airdropped];
  assert.equal(isRaidCampaignCompleted(active), false);
  assert.equal(isRaidCampaignCompleted(expired), true);
  assert.equal(isRaidCampaignCompleted(completed), true);
  assert.equal(isRaidCampaignCompleted(airdropped), true);

  assert.equal(filterRaidsByStatus(all, 'ALL').length, 5);
  assert.deepEqual(
    filterRaidsByStatus(all, 'AVAILABLE').map((c) => c.id),
    ['r-active', 'r-pending']
  );
  assert.deepEqual(
    filterRaidsByStatus(all, 'COMPLETED').map((c) => c.id),
    ['r-expired', 'r-completed', 'r-airdropped']
  );
});

test('Phase 10 [2/3]: CampaignSection renders ALL | AVAILABLE | COMPLETED filters with real counts and filters cards', async () => {
  const active = makeCampaign({ id: 'r1', title: 'Available Raid One' });
  const completed = makeCampaign({
    id: 'r2',
    title: 'Completed Raid Two',
    status: 'COMPLETED',
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(
      withProviders(
        React.createElement(CampaignSection, {
          campaigns: [active, completed],
          loading: false,
        })
      )
    );
  });

  assert.match(container.querySelector('[data-testid="raids-filter-all"]')?.textContent || '', /2/);
  assert.match(
    container.querySelector('[data-testid="raids-filter-available"]')?.textContent || '',
    /1/
  );
  assert.match(
    container.querySelector('[data-testid="raids-filter-completed"]')?.textContent || '',
    /1/
  );

  await act(async () => {
    container.querySelector('[data-testid="raids-filter-available"]')?.click();
  });
  assert.match(container.textContent || '', /Available Raid One/);
  assert.doesNotMatch(container.textContent || '', /Completed Raid Two/);

  await act(async () => {
    container.querySelector('[data-testid="raids-filter-completed"]')?.click();
  });
  assert.doesNotMatch(container.textContent || '', /Available Raid One/);
  assert.match(container.textContent || '', /Completed Raid Two/);

  await act(async () => {
    root.unmount();
  });
});

test('Phase 10 [3/3]: CampaignCard renders PENDING REVIEW for pending proof and APPROVED for airdropped reward', async () => {
  const pendingCard = makeCampaign({
    id: 'r-pend',
    userSubmission: {
      id: 'sub-1',
      campaignId: 'r-pend',
      walletAddress: 'Wallet1111111111111111111111111111111111111',
      xHandle: '@user1',
      retweetUrl: 'https://x.com/user1/status/1',
      status: 'PENDING',
      submittedAt: '2026-11-22T01:00:00.000Z',
    },
  });
  const approvedCard = makeCampaign({
    id: 'r-app',
    userSubmission: {
      id: 'sub-2',
      campaignId: 'r-app',
      walletAddress: 'Wallet1111111111111111111111111111111111111',
      xHandle: '@user1',
      retweetUrl: 'https://x.com/user1/status/2',
      status: 'AIRDROPPED',
      airdropTx: '5xTxSig111',
      submittedAt: '2026-11-22T01:00:00.000Z',
    },
  });

  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);

  await act(async () => {
    root.render(
      withProviders(
        React.createElement(
          React.Fragment,
          null,
          React.createElement(CampaignCard, { campaign: pendingCard }),
          React.createElement(CampaignCard, { campaign: approvedCard })
        )
      )
    );
  });

  assert.equal(
    container.querySelector('[data-testid="raid-submission-status-r-pend"]')?.textContent?.trim(),
    'PENDING REVIEW'
  );
  assert.equal(
    container.querySelector('[data-testid="raid-submission-status-r-app"]')?.textContent?.trim(),
    'APPROVED'
  );

  await act(async () => {
    root.unmount();
  });
});
