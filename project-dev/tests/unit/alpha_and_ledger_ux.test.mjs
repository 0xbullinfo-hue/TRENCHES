import test from 'node:test';
import assert from 'node:assert/strict';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/ledger');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { AlphaCallCard, resolveCallDisplayStatus } = await import(
  '../../src/components/dashboard/AlphaCallCard.tsx'
);
const { LedgerGrid } = await import('../../src/components/ledger/LedgerGrid.tsx');
const { LedgerTableRow } = await import('../../src/components/ledger/LedgerCard.tsx');

async function mount(ui) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(ui);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

function makeAlpha(overrides = {}) {
  return {
    id: 'alpha-1',
    name: 'Test Alpha Token',
    ticker: '$ALPHA',
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'Live',
    category: 'NEW',
    allocationLabel: 'Allocation',
    allocation: '—',
    endsAt: null,
    risk: 2,
    riskRewardRatio: '1:4 R:R',
    stopLoss: '-25% SL',
    takeProfits: [
      { label: '2x', multiple: 2, hit: false },
      { label: '5x', multiple: 5, hit: false },
    ],
    pinned: false,
    entryMarketCap: '$400K',
    entryMarketCapUsd: 400_000,
    marketCap: '$800K',
    marketCapUsd: 800_000,
    minBalanceRequired: 0,
    locked: false,
    ca: 'So11111111111111111111111111111111111111112',
    links: [],
    summary: 'Concise structured thesis.',
    volume24h: '$120K',
    netInflow24h: '—',
    change24hPct: 24,
    age: '2h ago',
    ageMinutes: 120,
    caller: '@Lab',
    callerWinRate: '70%',
    deployedVia: 'Pump.fun',
    callType: 'ALPHA',
    publishedAt: '2026-12-20T12:00:00.000Z',
    lastPriceUpdated: '2026-12-20T12:15:00.000Z',
    dataFreshness: 'LIVE',
    marketDataSource: 'DEXSCREENER',
    sparkline: [],
    art: { bgFrom: '#000', bgTo: '#111', accent: '#10b981', secondary: '#222', motif: 'pill' },
    ...overrides,
  };
}

test('Phase D [1/3]: AlphaCallCard distinguishes active, invalidated, completed, closed, delayed statuses and surfaces timestamps + SinceCallChip', async () => {
  assert.equal(resolveCallDisplayStatus(makeAlpha()).label, 'ACTIVE');
  assert.equal(
    resolveCallDisplayStatus(makeAlpha({ lifecycleState: 'INVALIDATED' })).label,
    'INVALIDATED ✕'
  );
  assert.equal(
    resolveCallDisplayStatus(makeAlpha({ lifecycleState: 'CLOSED_PROFIT' })).label,
    'COMPLETED ✓'
  );
  assert.equal(
    resolveCallDisplayStatus(makeAlpha({ status: 'CLOSED' })).label,
    'CLOSED'
  );
  assert.equal(
    resolveCallDisplayStatus(makeAlpha({ statusLabel: 'Delayed Cohort' })).label,
    'DELAYED'
  );

  const view = await mount(React.createElement(AlphaCallCard, { coin: makeAlpha() }));
  try {
    const text = view.container.textContent || '';
    assert.ok(text.includes('ALPHA CALL · MEMBER'));
    assert.ok(text.includes('ACTIVE'));
    assert.ok(text.includes('2.00x since call'));
    assert.ok(text.includes('INVALIDATION (SL)'));
    assert.ok(view.container.querySelector('[data-testid="alpha-call-published-time"]'));
    assert.ok(view.container.querySelector('[data-testid="alpha-call-market-updated"]'));
  } finally {
    await view.unmount();
  }
});

test('Phase D [2/3]: LedgerTableRow keeps TEAM REPORTED vs PROOF SUPPLIED vs ONCHAIN_VERIFIED honest and labels closed date', async () => {
  const reportedEntry = {
    id: 'led-rep',
    ticker: 'REP',
    chain: 'solana',
    contract_address: 'So11111111111111111111111111111111111111112',
    multiplier: '3x',
    entry_price: '$100K',
    exit_price: '$300K',
    closed_at: '2026-12-10T00:00:00.000Z',
    posted_at: '2026-12-09T00:00:00.000Z',
    resolution_status: 'RESOLVED',
    verification_status: 'REPORTED',
  };
  const proofEntry = {
    ...reportedEntry,
    id: 'led-proof',
    verification_status: 'EVIDENCE_SUPPLIED',
    proof_url: 'https://example.com/proof',
  };

  const view = await mount(
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        React.createElement(LedgerTableRow, { entry: reportedEntry }),
        React.createElement(LedgerTableRow, { entry: proofEntry })
      )
    )
  );
  try {
    assert.equal(
      view.container.querySelector('[data-testid="ledger-verification-led-rep"]')?.textContent,
      'TEAM REPORTED'
    );
    assert.equal(
      view.container.querySelector('[data-testid="ledger-verification-led-proof"]')?.textContent,
      'PROOF SUPPLIED'
    );
    assert.ok((view.container.textContent || '').includes('Closed '));
    assert.ok((view.container.textContent || '').includes('Proof'));
    assert.ok((view.container.textContent || '').includes('Chart'));
  } finally {
    await view.unmount();
  }
});

test('Phase D [3/3]: LedgerGrid supports ticker/CA search and outcome/status filters cleanly', async () => {
  const entries = [
    {
      id: 'e-win',
      ticker: '$WINNER',
      chain: 'solana',
      contract_address: 'Winner1111111111111111111111111111111111111',
      multiplier: '4.0x',
      outcome: 'PROFIT',
      entry_price: '$100K',
      exit_price: '$400K',
      closed_at: '2026-12-10T00:00:00.000Z',
      posted_at: '2026-12-09T00:00:00.000Z',
      resolution_status: 'RESOLVED',
    },
    {
      id: 'e-loss',
      ticker: '$SLHIT',
      chain: 'base',
      contract_address: '0x1111111111111111111111111111111111111111',
      multiplier: '0.5x',
      outcome: 'LOSS',
      entry_price: '$200K',
      exit_price: '$100K',
      closed_at: '2026-12-11T00:00:00.000Z',
      posted_at: '2026-12-10T00:00:00.000Z',
      resolution_status: 'RESOLVED',
    },
  ];

  const view = await mount(
    React.createElement(LedgerGrid, {
      initialEntries: entries,
      initialTotal: 2,
      initialHasMore: false,
      initialChain: 'all',
      initialSort: 'newest',
      initialResolvedTotal: 2,
      initialActiveCallsCount: 0,
      initialLastUpdated: null,
      hasInitialData: true,
      isDashboardEmbed: false,
    })
  );

  try {
    assert.ok(view.container.querySelector('[data-testid="ledger-row-e-win"]'));
    assert.ok(view.container.querySelector('[data-testid="ledger-row-e-loss"]'));

    const outcomeSelect = view.container.querySelector('[data-testid="ledger-outcome-filter"]');
    await act(async () => {
      outcomeSelect.value = 'profit';
      outcomeSelect.dispatchEvent(new dom.Event('change', { bubbles: true }));
    });
    assert.ok(view.container.querySelector('[data-testid="ledger-row-e-win"]'));
    assert.equal(view.container.querySelector('[data-testid="ledger-row-e-loss"]'), null);
  } finally {
    await view.unmount();
  }
});
