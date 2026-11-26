import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const ORIG_CWD = process.cwd();
const TEMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-phase1-'));
fs.mkdirSync(path.join(TEMP_DIR, 'data'), { recursive: true });
process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
process.chdir(TEMP_DIR);

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/ledger');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { ILLUSTRATIVE_PIPELINE_EXAMPLES } = await import(
  '../../src/lib/ledger/illustrative-preview.ts'
);
const {
  getReliableLastUpdated,
  isEligibleClosedAlphaForLedger,
  isEligiblePublicLedgerEntry,
  mapPublishedClosedCallToLedgerEntry,
  mergeAuthoritativeLedgerEntries,
  normalizeLedgerChain,
} = await import('../../src/lib/ledger/eligibility.ts');
const { computePerformanceStats } = await import('../../src/lib/ledger/performance-stats.ts');
const { loadDb, saveDb, withDbLock, createLedgerEntry } = await import('../../src/server/db.ts');
const { loadCallsRegistry, saveCallsRegistry, withRegistryLock } = await import(
  '../../src/server/alphas-data.ts'
);
const { getPublicLedgerData } = await import('../../src/server/ledger.ts');
const { GET: ledgerGet } = await import('../../src/app/api/ledger/route.ts');
const { GET: ledgerStatsGet } = await import('../../src/app/api/ledger/stats/route.ts');
const { PipelineGrid } = await import('../../src/components/PipelineGrid.tsx');
const { LedgerTableRow } = await import('../../src/components/ledger/LedgerCard.tsx');
const { LedgerGrid } = await import('../../src/components/ledger/LedgerGrid.tsx');
const { PerformanceTrustSection } = await import(
  '../../src/components/landing/PerformanceTrustSection.tsx'
);

async function resetTempStores(calls = [], ledgerEntries = []) {
  await withDbLock(async () => {
    const db = await loadDb();
    db.ledger_entries = ledgerEntries;
    await saveDb(db);
  });
  await withRegistryLock(async () => {
    await saveCallsRegistry(calls);
  });
}

async function mountComponent(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(element);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30));
  });
  return {
    container,
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

before(async () => {
  await resetTempStores([], []);
});

after(() => {
  process.chdir(ORIG_CWD);
  try {
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore cleanup failures
  }
});

test('Phase 1 Regression [1/6]: Illustrative cards cannot be counted as resolved calls or enter ledger', async () => {
  // None of the 4 illustrative examples pass ledger or alpha call eligibility
  assert.equal(ILLUSTRATIVE_PIPELINE_EXAMPLES.length, 4);
  for (const example of ILLUSTRATIVE_PIPELINE_EXAMPLES) {
    assert.equal(example.recordStatus, 'ILLUSTRATIVE');
    assert.equal(example.isIllustrative, true);
    assert.equal(isEligiblePublicLedgerEntry(example), false);
    assert.equal(isEligibleClosedAlphaForLedger(example), false);
  }

  // Passing illustrative records into computePerformanceStats yields 0 resolved/profitable/open calls
  const stats = computePerformanceStats(
    ILLUSTRATIVE_PIPELINE_EXAMPLES.map((e) => ({
      ...e,
      multiplier: e.peakMultiple,
    })),
    ILLUSTRATIVE_PIPELINE_EXAMPLES.map((e) => ({
      ...e,
      status: 'CLOSED',
      outcome: 'PROFIT',
    }))
  );
  assert.equal(stats.totalRecordedCalls, 0);
  assert.equal(stats.resolvedCalls, 0);
  assert.equal(stats.profitableCalls, 0);
  assert.equal(stats.losses, 0);
  assert.equal(stats.openCalls, 0);
  assert.equal(stats.winRate, null);
  assert.equal(stats.winRateFormatted, '—');

  // mergeAuthoritativeLedgerEntries strips illustrative items
  const merged = mergeAuthoritativeLedgerEntries(
    ILLUSTRATIVE_PIPELINE_EXAMPLES.map((e) => ({
      id: e.id,
      ticker: e.ticker,
      chain: 'bsc',
      contract_address: e.contractAddress,
      multiplier: '12.1',
      closed_at: '2026-10-01T00:00:00.000Z',
      posted_at: '2026-10-01T00:00:00.000Z',
      isIllustrative: true,
    })),
    []
  );
  assert.equal(merged.length, 0);
});

test('Phase 1 Regression [2/6]: Unpublished drafts, archived posts, and WATCHLIST calls cannot appear in public ledger', async () => {
  const draftClosedCall = {
    id: 'draft-closed-1',
    name: 'Draft Token',
    ticker: '$DRAFT1',
    chain: 'SOL',
    ca: 'So11111111111111111111111111111111111111112',
    status: 'CLOSED',
    callType: 'ALPHA',
    publishStatus: 'DRAFT',
    outcome: 'PROFIT',
    lifecycleState: 'CLOSED_PROFIT',
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100000,
    marketCap: '$400K',
    marketCapUsd: 400000,
    publishedAt: null,
    updatedAt: '2026-11-20T10:00:00.000Z',
  };
  const archivedClosedCall = {
    ...draftClosedCall,
    id: 'archived-closed-1',
    ticker: '$ARCH1',
    publishStatus: 'ARCHIVED',
  };
  const watchlistClosedCall = {
    ...draftClosedCall,
    id: 'watchlist-closed-1',
    ticker: '$WATCH1',
    callType: 'WATCHLIST',
    publishStatus: 'PUBLISHED',
  };
  const activePublishedCall = {
    ...draftClosedCall,
    id: 'active-live-1',
    ticker: '$LIVE1',
    status: 'LIVE',
    outcome: 'PENDING',
    lifecycleState: 'ACTIVE',
    publishStatus: 'PUBLISHED',
    publishedAt: '2026-11-21T10:00:00.000Z',
  };

  await resetTempStores(
    [draftClosedCall, archivedClosedCall, watchlistClosedCall, activePublishedCall],
    []
  );

  const ledgerData = await getPublicLedgerData({ chain: 'all', sort: 'newest', limit: 12, offset: 0 });
  assert.equal(ledgerData.entries.length, 0);
  assert.equal(ledgerData.resolvedTotal, 0);
  assert.equal(ledgerData.activeCallsCount, 1, 'Only published non-watchlist active call counts as active');
  assert.equal(ledgerData.publicationState, 'AWAITING_PUBLICATION');
  assert.equal(ledgerData.lastUpdated, null);

  const apiRes = await ledgerGet(new Request('http://127.0.0.1:3008/api/ledger?chain=all&sort=newest'));
  assert.equal(apiRes.status, 200);
  const apiJson = await apiRes.json();
  assert.equal(apiJson.entries.length, 0);
  assert.equal(apiJson.total, 0);
  assert.equal(apiJson.resolved_total, 0);
  assert.equal(apiJson.active_calls_count, 1);
  assert.equal(apiJson.last_updated, null);
  assert.equal(apiJson.publication_state, 'AWAITING_PUBLICATION');

  const statsRes = await ledgerStatsGet();
  assert.equal(statsRes.status, 200);
  const statsJson = await statsRes.json();
  assert.equal(statsJson.stats.resolvedCalls, 0);
  assert.equal(statsJson.stats.totalRecordedCalls, 0);
  assert.equal(statsJson.stats.openCalls, 1);
  assert.equal(statsJson.lastUpdated, null);
});

test('Phase 1 Regression [3/6]: Genuine eligible published records appear in public ledger with normalized chain filtering', async () => {
  const genuineClosedCall = {
    id: 'pub-closed-sol-1',
    name: 'Verified Alpha Sol',
    ticker: '$VSOL',
    chain: 'SOL',
    ca: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    status: 'CLOSED',
    callType: 'ALPHA',
    publishStatus: 'PUBLISHED',
    outcome: 'PROFIT',
    lifecycleState: 'CLOSED_PROFIT',
    entryMarketCap: '$200K',
    entryMarketCapUsd: 200000,
    marketCap: '$1.0M',
    marketCapUsd: 1000000,
    takeProfits: [
      { label: '2x', multiple: 2, hit: true },
      { label: '5x', multiple: 5, hit: true },
    ],
    stopLoss: '-25% SL',
    summary: 'Genuine published call closed at 5x peak.',
    publishedAt: '2026-11-18T12:00:00.000Z',
    updatedAt: '2026-11-19T18:00:00.000Z',
    sourceSubmissionId: 'sub-provenance-123',
  };

  await resetTempStores([genuineClosedCall], []);

  const createdEntry = await createLedgerEntry({
    ticker: 'BASEGEN',
    chain: 'base',
    contract_address: '0x1234567890123456789012345678901234567890',
    multiplier: '2.5',
    entry_price: '$100K',
    exit_price: '$250K',
    proof_url: 'https://dexscreener.com/base/0x1234567890123456789012345678901234567890',
    closed_at: '2026-11-20T09:00:00.000Z',
    posted_by: 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e',
  });

  // Both genuine records appear via /api/ledger
  const allRes = await ledgerGet(new Request('http://127.0.0.1:3008/api/ledger?chain=all&sort=newest'));
  const allJson = await allRes.json();
  assert.equal(allJson.total, 2);
  assert.equal(allJson.resolved_total, 2);
  assert.equal(allJson.publication_state, 'LIVE');
  assert.equal(allJson.last_updated, createdEntry.posted_at);

  const closedAlphaRow = allJson.entries.find((e) => e.id === 'pub-closed-sol-1');
  assert.ok(closedAlphaRow, 'Published closed Alpha call must appear in ledger');
  assert.equal(closedAlphaRow.sourceSubmissionId, 'sub-provenance-123');
  assert.equal(closedAlphaRow.resolution_status, 'RESOLVED');
  assert.equal(closedAlphaRow.valuation_kind, 'PEAK');
  assert.equal(closedAlphaRow.multiplier, '5.0000');

  // Alias chain filtering ('SOL' matches 'solana') & canonical normalization
  const solRes = await ledgerGet(new Request('http://127.0.0.1:3008/api/ledger?chain=SOL'));
  const solJson = await solRes.json();
  assert.equal(solJson.total, 1);
  assert.equal(solJson.entries[0].id, 'pub-closed-sol-1');
  assert.equal(normalizeLedgerChain('SOL'), 'solana');
  assert.equal(normalizeLedgerChain('ETH'), 'ethereum');
  assert.equal(normalizeLedgerChain('Base'), 'base');
  assert.equal(normalizeLedgerChain('BNB'), 'bsc');
  assert.equal(normalizeLedgerChain('Binance'), 'bsc');

  // Stats match without double-counting (including intra-array & cross-source duplicates)
  const dedupedList = mergeAuthoritativeLedgerEntries(
    [
      { ...closedAlphaRow, id: 'dup-row-1', sourceCallId: 'pub-closed-sol-1' },
      { ...closedAlphaRow, id: 'dup-row-2', sourceCallId: 'pub-closed-sol-1' },
    ],
    [genuineClosedCall, genuineClosedCall]
  );
  assert.equal(dedupedList.length, 1);
  const dedupedStats = computePerformanceStats(
    [
      { ...closedAlphaRow, id: 'dup-row-1', sourceCallId: 'pub-closed-sol-1' },
      { ...closedAlphaRow, id: 'dup-row-2', sourceCallId: 'pub-closed-sol-1' },
    ],
    [genuineClosedCall, genuineClosedCall]
  );
  assert.equal(dedupedStats.resolvedCalls, 1);

  const statsRes = await ledgerStatsGet();
  const statsJson = await statsRes.json();
  assert.equal(statsJson.stats.resolvedCalls, 2);
  assert.equal(statsJson.stats.profitableCalls, 2);
  assert.equal(statsJson.stats.winRate, 100);
  assert.equal(statsJson.lastUpdated, createdEntry.posted_at);
});

test('Phase 1 Regression [4/6]: Peak valuation is never presented as realised P&L', async () => {
  // 1. Illustrative PipelineGrid preview
  const previewView = await mountComponent(React.createElement(PipelineGrid, { resolvedEntries: [] }));
  try {
    const text = previewView.container.textContent || '';
    assert.ok(text.includes('ILLUSTRATIVE PIPELINE PREVIEW'));
    assert.ok(text.includes('EXAMPLE / NOT A LIVE RESULT'));
    assert.ok(text.includes('Peak valuation, not realised P&L.'));
    assert.equal(/\bPROVEN\b/i.test(text), false, 'Must not contain unsupported PROVEN claim');
    assert.equal(/\bVERIFIED\b/i.test(text), false, 'Must not claim illustrative cards are VERIFIED');
    assert.equal(/\bprofit\b/i.test(text), false, 'Must not portray illustrative peak multiple as profit');
  } finally {
    await previewView.unmount();
  }

  // 2. Genuine resolved PipelineGrid entry
  const resolvedView = await mountComponent(
    React.createElement(PipelineGrid, {
      resolvedEntries: [
        {
          id: 'resolved-1',
          name: 'Resolved Alpha',
          ticker: 'RALP',
          chain: 'solana',
          contract_address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
          multiplier: '4.0000',
          entry_price: '$100K',
          exit_price: '$400K',
          closed_at: '2026-11-20T12:00:00.000Z',
          posted_at: '2026-11-20T10:00:00.000Z',
          resolution_status: 'RESOLVED',
          valuation_kind: 'PEAK',
          tp_sl_outcome: 'TP1 (2x) Hit',
        },
      ],
    })
  );
  try {
    const text = resolvedView.container.textContent || '';
    assert.ok(text.includes('RESOLVED'));
    assert.ok(text.includes('Peak valuation, not realised P&L.'));
    assert.equal(/\bprofit\b/i.test(text), false);
  } finally {
    await resolvedView.unmount();
  }

  // 3. LedgerTableRow with valuation_kind: 'PEAK' explicitly disclaims realised P&L
  const rowView = await mountComponent(
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        React.createElement(LedgerTableRow, {
          entry: {
            id: 'peak-row-1',
            ticker: 'RALP',
            chain: 'solana',
            contract_address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
            multiplier: '4.0000',
            entry_price: '$100K',
            exit_price: '$400K',
            closed_at: '2026-11-20T12:00:00.000Z',
            posted_at: '2026-11-20T10:00:00.000Z',
            resolution_status: 'RESOLVED',
            valuation_kind: 'PEAK',
          },
        })
      )
    )
  );
  try {
    const text = rowView.container.textContent || '';
    assert.ok(text.includes('RESOLVED'));
    assert.ok(text.includes('Peak valuation, not realised P&L.'));
  } finally {
    await rowView.unmount();
  }
});

test('Phase 1 Regression [5/6]: Empty-state messaging and clear-filter action work accurately', async () => {
  await resetTempStores([], []);

  // LedgerGrid empty state for 'all'
  const allEmptyView = await mountComponent(
    React.createElement(LedgerGrid, {
      initialEntries: [],
      initialTotal: 0,
      initialHasMore: false,
      initialChain: 'all',
      initialSort: 'newest',
      initialResolvedTotal: 0,
      initialActiveCallsCount: 0,
      initialLastUpdated: null,
      hasInitialData: true,
    })
  );
  try {
    const text = allEmptyView.container.textContent || '';
    assert.ok(text.includes('Public Performance Ledger Awaiting Publication'));
    assert.ok(text.includes('View Illustrative Pipeline Preview'));
  } finally {
    await allEmptyView.unmount();
  }

  // LedgerGrid chain-filtered empty state + clear-filter button triggers fetch for 'all'
  const origFetch = globalThis.fetch;
  const fetchedUrls = [];
  globalThis.fetch = async (url) => {
    fetchedUrls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => ({
        entries: [],
        total: 0,
        has_more: false,
        resolved_total: 0,
        active_calls_count: 0,
        last_updated: null,
      }),
    };
  };

  const bscEmptyView = await mountComponent(
    React.createElement(LedgerGrid, {
      initialEntries: [],
      initialTotal: 0,
      initialHasMore: false,
      initialChain: 'bsc',
      initialSort: 'newest',
      initialResolvedTotal: 0,
      initialActiveCallsCount: 0,
      initialLastUpdated: null,
      hasInitialData: true,
    })
  );
  try {
    const text = bscEmptyView.container.textContent || '';
    assert.ok(text.includes('No Resolved BSC Calls Recorded Yet'));
    const clearBtn = bscEmptyView.container.querySelector('[data-testid="ledger-clear-chain-filter"]');
    assert.ok(clearBtn, 'Clear chain filter button must render');
    await act(async () => {
      clearBtn.dispatchEvent(new dom.Event('click', { bubbles: true }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.ok(
      fetchedUrls.some((u) => u.includes('chain=all')),
      'Clicking clear filter must re-query chain=all'
    );
  } finally {
    await bscEmptyView.unmount();
    globalThis.fetch = origFetch;
  }

  // PerformanceTrustSection empty state
  const origFetchStats = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      stats: {
        totalRecordedCalls: 0,
        profitableCalls: 0,
        losses: 0,
        openCalls: 0,
        resolvedCalls: 0,
        winRate: null,
        winRateFormatted: '—',
      },
      lastUpdated: null,
      publicationState: 'AWAITING_PUBLICATION',
    }),
  });
  const trustView = await mountComponent(React.createElement(PerformanceTrustSection));
  try {
    const text = trustView.container.textContent || '';
    assert.ok(text.includes('Public Performance Ledger Awaiting Publication'));
    assert.ok(text.includes('EXPLORE FULL LEDGER'));
  } finally {
    await trustView.unmount();
    globalThis.fetch = origFetchStats;
  }
});

test('Phase 1 Regression [6/6]: Missing data is never replaced with fabricated values', async () => {
  // 1. Closed call missing entry/current valuations and timestamps
  const mappedMissing = mapPublishedClosedCallToLedgerEntry({
    id: 'closed-missing-fields',
    name: null,
    ticker: '$NOMC',
    chain: 'ETH',
    ca: '0x1234567890123456789012345678901234567890',
    status: 'CLOSED',
    callType: 'ALPHA',
    publishStatus: 'PUBLISHED',
    outcome: 'LOSS',
    entryMarketCap: null,
    entryMarketCapUsd: 0,
    marketCap: null,
    marketCapUsd: 0,
    publishedAt: null,
    updatedAt: null,
  });

  assert.ok(mappedMissing);
  assert.equal(mappedMissing.entry_price, null);
  assert.equal(mappedMissing.exit_price, null);
  assert.equal(mappedMissing.multiplier, null);
  assert.equal(mappedMissing.closed_at, '');
  assert.equal(mappedMissing.posted_at, '');

  // 2. Reliable lastUpdated returns null when records have no valid timestamps
  assert.equal(getReliableLastUpdated([mappedMissing]), null);
  assert.equal(getReliableLastUpdated([]), null);

  // 3. LedgerTableRow renders '—' for null multiplier (never fabricates '1.0x')
  const rowView = await mountComponent(
    React.createElement(
      'table',
      null,
      React.createElement(
        'tbody',
        null,
        React.createElement(LedgerTableRow, { entry: mappedMissing })
      )
    )
  );
  try {
    const cells = rowView.container.querySelectorAll('td');
    assert.equal(cells[1].textContent.trim(), '—');
    assert.equal(cells[2].textContent.trim(), '—');
    assert.equal(cells[3].textContent.trim(), '—');
  } finally {
    await rowView.unmount();
  }

  // 4. PipelineGrid renders 'Timestamp unavailable' and '—' without fabricating dates or multiples
  const pipeView = await mountComponent(
    React.createElement(PipelineGrid, { resolvedEntries: [mappedMissing] })
  );
  try {
    const text = pipeView.container.textContent || '';
    assert.ok(text.includes('Timestamp unavailable'));
    assert.ok(text.includes('Peak valuation, not realised P&L.'));
  } finally {
    await pipeView.unmount();
  }
});
