import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';

const dom = installDomShim();
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

if (!globalThis.fetch) {
  globalThis.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
  });
}

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = await import('react');

const { readWorkspaceFromSearch, workspaceHref } = await import(
  '../../src/components/dashboard/DashboardNavigationContext.tsx'
);
const { DashboardSidebar } = await import(
  '../../src/components/dashboard/DashboardSidebar.tsx'
);
const { DashboardOverview } = await import(
  '../../src/components/dashboard/DashboardOverview.tsx'
);
const { AccountDrawer } = await import(
  '../../src/components/account/AccountDrawer.tsx'
);
const { AccountDrawerProvider, useAccountDrawer } = await import(
  '../../src/context/AccountDrawerContext.tsx'
);
const { GenesisContext } = await import(
  '../../src/context/GenesisContext.tsx'
);
const { makeMockGenesisContext } = await import('./helpers/campaign_card_harness.tsx');

async function renderComponent(ui) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(ui);
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    },
  };
}

test('DashboardNavigationContext: readWorkspaceFromSearch & workspaceHref handle all workspaces', () => {
  assert.equal(readWorkspaceFromSearch(''), 'OVERVIEW');
  assert.equal(readWorkspaceFromSearch('?tab=unknown'), 'OVERVIEW');
  assert.equal(readWorkspaceFromSearch('?tab=alpha'), 'ALPHA_FEED');
  assert.equal(readWorkspaceFromSearch('?tab=ALPHA_FEED&feed=MAX_ALPHA'), 'ALPHA_FEED');
  assert.equal(readWorkspaceFromSearch('?tab=MAX_ALPHA'), 'ALPHA_FEED');
  assert.equal(readWorkspaceFromSearch('?tab=WATCHLIST'), 'OVERVIEW');
  assert.equal(readWorkspaceFromSearch('?tab=SOCIAL'), 'RAIDS');
  assert.equal(readWorkspaceFromSearch('?tab=RAIDS'), 'RAIDS');
  assert.equal(readWorkspaceFromSearch('?tab=stake'), 'STAKE');
  assert.equal(readWorkspaceFromSearch('?tab=admin'), 'REVIEW_QUEUE');
  assert.equal(readWorkspaceFromSearch('?tab=REVIEW_QUEUE'), 'REVIEW_QUEUE');

  assert.equal(workspaceHref('OVERVIEW'), '/dashboard');
  assert.equal(workspaceHref('ALPHA_FEED'), '/dashboard?tab=ALPHA_FEED&feed=ALPHA');
  assert.equal(workspaceHref('ALPHA_FEED', 'MAX_ALPHA'), '/dashboard?tab=ALPHA_FEED&feed=MAX_ALPHA');
  assert.equal(workspaceHref('SUBMIT_ALPHA'), '/dashboard?tab=SUBMIT_ALPHA');
  assert.equal(workspaceHref('RAIDS'), '/dashboard?tab=RAIDS');
  assert.equal(workspaceHref('STAKE'), '/dashboard?tab=STAKE');
  assert.equal(workspaceHref('REVIEW_QUEUE'), '/dashboard?tab=REVIEW_QUEUE');
});

test('DashboardSidebar renders canonical 6 destinations with D1 entitlement hiding and active state', async () => {
  const selected = [];
  const view = await renderComponent(
    React.createElement(DashboardSidebar, {
      active: 'ALPHA_FEED',
      canAccessAlphaFeed: true,
      canAccessSubmitAlpha: true,
      isAdmin: false,
      onSelect: (ws) => selected.push(ws),
      itemState: {
        ALPHA_FEED: { count: 7, locked: false },
        RAIDS: { count: 4 },
      },
    })
  );

  try {
    const expectedIds = [
      'tab-overview',
      'tab-alpha-feed',
      'tab-submit-alpha',
      'tab-raids',
      'tab-stake',
    ];
    for (const id of expectedIds) {
      assert.ok(view.container.querySelector(`[data-testid="${id}"]`), `Missing sidebar item ${id}`);
    }
    assert.equal(view.container.querySelector('[data-testid="tab-watchlist"]'), null, 'Watchlist workspace must be removed');
    assert.equal(view.container.querySelector('[data-testid="tab-max-alpha"]'), null, 'Max Alpha must not be an independent sidebar item');
    assert.equal(view.container.querySelector('[data-testid="tab-admin"]'), null, 'Legacy Admin item must not exist');
    assert.equal(view.container.querySelector('[data-testid="tab-review-queue"]'), null, 'Non-admin must not see Review Queue');

    const adminView = await renderComponent(
      React.createElement(DashboardSidebar, {
        active: 'REVIEW_QUEUE',
        isAdmin: true,
        canAccessAlphaFeed: false,
        canAccessSubmitAlpha: false,
        onSelect: () => {},
      })
    );
    try {
      assert.ok(adminView.container.querySelector('[data-testid="tab-review-queue"]'), 'Admin must see Review Queue item');
      assert.equal(adminView.container.querySelector('[data-testid="tab-alpha-feed"]'), null, 'D1: Free Admin must NOT see Alpha Feed item');
      assert.equal(adminView.container.querySelector('[data-testid="tab-submit-alpha"]'), null, 'D1: Free Admin must NOT see Submit Alpha item');
    } finally {
      await adminView.cleanup();
    }

    const activeBtn = view.container.querySelector('[data-testid="tab-alpha-feed"]');
    assert.equal(activeBtn.getAttribute('aria-current'), 'page');

    const raidBtn = view.container.querySelector('[data-testid="tab-raids"]');
    await act(async () => {
      raidBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.deepEqual(selected, ['RAIDS']);

    const stakeBtn = view.container.querySelector('[data-testid="tab-stake"]');
    await act(async () => {
      stakeBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.deepEqual(selected, ['RAIDS', 'STAKE']);

    const collapseBtn = view.container.querySelector('[data-testid="sidebar-collapse-toggle"]');
    assert.ok(collapseBtn, 'Desktop collapse toggle must exist');
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'true');
    await act(async () => {
      collapseBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.equal(collapseBtn.getAttribute('aria-expanded'), 'false');
  } finally {
    await view.cleanup();
  }
});

test('DashboardOverview renders simplified dynamic blocks (no relocated cards) while AccountDrawer hosts relocated panels', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/ledger')) {
      return { ok: true, status: 200, json: async () => ({ entries: [] }) };
    }
    if (String(url).includes('/api/campaigns')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, campaigns: [] }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        current_tier: 'member',
        gap_to_pro_usd: 150,
        thresholds: { pro: { usd_target: 250 } },
      }),
    };
  };

  const tabCalls = [];

  const view = await renderComponent(
    React.createElement(DashboardOverview, {
      connected: true,
      walletAddress: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
      shortAddress: 'FzFu...7p3e',
      tier: { id: 'LAB_MEMBER' },
      isUnlocked: true,
      isVerified: true,
      needsVerification: false,
      alphas: [
        {
          id: 'a-1',
          name: 'Alpha Token',
          ticker: '$ALPH',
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
          summary: 'Member alpha',
          marketCap: '$200K',
          marketCapUsd: 200000,
          volume24h: '$10K',
          netInflow24h: '$2K',
          change24hPct: 12,
          age: '10m',
          ageMinutes: 10,
          caller: '@desk',
          callerWinRate: '70%',
          deployedVia: 'Pump.fun',
          callType: 'ALPHA',
          publishStatus: 'PUBLISHED',
          sparkline: [],
          art: { bgFrom: '#111', bgTo: '#222', accent: '#10b981', secondary: '#059669', motif: 'pill' },
        },
      ],
      campaigns: [
        {
          id: 'raid-overview-1',
          title: 'Active Community Raid',
          description: 'Participate on X.',
          tweetUrl: 'https://x.com/TrenchLabsHQ/status/1',
          rewardAmount: '5,000 Tokens',
          status: 'ACTIVE',
          createdAt: '2026-11-20T00:00:00.000Z',
          postedBy: 'admin',
        },
      ],
      submissionNotifications: [
        {
          id: 'sub-overview-1',
          campaignId: 'raid-overview-1',
          campaignTitle: 'Active Community Raid',
          status: 'AIRDROPPED',
        },
      ],
      onSelectTab: (tab) => tabCalls.push(tab),
    })
  );

  try {
    const text = view.container.textContent;
    assert.ok(text.includes('MEMBER ACTIVE · ALPHA CALLS UNLOCKED · PRO REQUIRED FOR MAX ALPHA'));
    assert.ok(text.includes('Token Pending Deployment') || text.includes('Available at launch'));
    assert.ok(view.container.querySelector('[data-testid="overview-block-membership"]'));
    assert.ok(view.container.querySelector('[data-testid="overview-block-latest-alpha"]'));
    assert.ok(view.container.querySelector('[data-testid="overview-block-raids-available"]'));
    assert.ok(view.container.querySelector('[data-testid="overview-block-contextual-notice"]'));
    assert.equal(view.container.querySelector('[data-testid="overview-persistent-blocks"]')?.getAttribute('data-block-count'), '3');

    // Old Overview panels must be absent (relocated to Account Drawer)
    assert.ok(text.includes('VERIFIED'));
    assert.ok(!text.includes('New Calls'));
    assert.equal(view.container.querySelector('[data-testid="my-pinned-posts"]'), null);
    assert.equal(view.container.querySelector('[data-testid="user-call-history"]'), null);
    assert.equal(view.container.querySelector('[data-testid="overview-secondary-tools"]'), null);

    const buttons = Array.from(view.container.querySelectorAll('button'));
    const openAlphaBtn = buttons.find((b) => b.textContent.includes('Open Alpha Calls'));
    assert.ok(openAlphaBtn);
    await act(async () => {
      openAlphaBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    assert.deepEqual(tabCalls, ['ALPHA_FEED']);
  } finally {
    await view.cleanup();
  }

  // Verify relocated features live inside AccountDrawer tabs
  let capturedDrawer = null;
  function DrawerOpener() {
    const d = useAccountDrawer();
    capturedDrawer = d;
    return null;
  }
  const mockGenesis = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
    shortAddress: 'FzFu...7p3e',
    needsSignature: false,
    verificationState: 'VERIFIED',
    tier: { id: 'LAB_MEMBER', label: 'Member', multiplier: 2, usdTarget: 20, min: 0, baseCapSol: 1, rank: 1 },
    isUnlocked: true,
  });

  const drawerView = await renderComponent(
    React.createElement(
      GenesisContext.Provider,
      { value: mockGenesis },
      React.createElement(
        AccountDrawerProvider,
        null,
        React.createElement(DrawerOpener),
        React.createElement(AccountDrawer, { campaignsOverride: [] })
      )
    )
  );

  try {
    await act(async () => {
      capturedDrawer.openDrawer('CONTENT');
    });
    assert.ok(drawerView.container.querySelector('[data-testid="my-pinned-posts"]'));

    await act(async () => {
      capturedDrawer.setActiveTab('HISTORY');
    });
    assert.ok(drawerView.container.querySelector('[data-testid="user-call-history"]'));
    assert.ok(drawerView.container.querySelector('[data-testid="weekly-performance-digest"]'));

    await act(async () => {
      capturedDrawer.setActiveTab('WALLET');
    });
    assert.ok(drawerView.container.querySelector('[data-testid="drawer-evm-binding"]'));
    assert.ok(drawerView.container.querySelector('[data-testid="pro-progress-bar"]'));
  } finally {
    await drawerView.cleanup();
    globalThis.fetch = origFetch;
  }
});

test('Architecture constraints: Unified favorites/Watchlist migration, no Ledger embed on Overview, dedicated Admin workspace, isolated filters, no duplicate Staking card', () => {
  const hubSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/dashboard/IncubatorHub.tsx'),
    'utf-8'
  );
  assert.ok(
    !hubSrc.includes('<DashboardLedgerEmbed'),
    'Overview / IncubatorHub must NOT embed Public Activity Ledger'
  );
  assert.ok(
    hubSrc.includes('watchlist.includes(a.id)') && !hubSrc.includes('watchlistMode'),
    'Pinned calls check must exclude fake WATCHLIST feed mode'
  );
  assert.ok(
    /a\.callType === 'MAX_ALPHA'\s*\|\|\s*Boolean\(a\.isMaxAlpha\)/.test(hubSrc),
    'Max Alpha workspace must preserve existing isMaxAlpha / callType classification'
  );
  assert.ok(
    !hubSrc.includes('MASTER ADMIN DESK') &&
      (hubSrc.includes('<AdminWorkspace') || hubSrc.includes('<ReviewQueueWorkspace')),
    'Admin publishing must live exclusively in dedicated AdminWorkspace'
  );
  assert.ok(
    hubSrc.includes('filtersByWorkspace') && hubSrc.includes('<WorkspaceFilterBar'),
    'IncubatorHub must isolate filters per workspace via filtersByWorkspace and WorkspaceFilterBar'
  );
  const stakingOccurrences = hubSrc.match(/<DashboardStakingCard/g) || [];
  assert.equal(
    stakingOccurrences.length,
    0,
    'DashboardStakingCard must be removed from IncubatorHub STAKE workspace per D9 deduplication'
  );
  assert.ok(
    hubSrc.includes('<StakeClientView'),
    'IncubatorHub STAKE workspace must render coherent StakeClientView'
  );
});
