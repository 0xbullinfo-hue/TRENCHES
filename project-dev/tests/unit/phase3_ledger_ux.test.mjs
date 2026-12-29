import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { ILLUSTRATIVE_PIPELINE_EXAMPLES } = await import('../../src/lib/ledger/illustrative-preview.ts');
const { getLedgerRecordStatus, PEAK_DISCLOSURE } = await import('../../src/lib/ledger/record-status.ts');
const { computePerformanceStats } = await import('../../src/lib/ledger/performance-stats.ts');
const { LedgerStatusBadge } = await import('../../src/components/ledger/LedgerStatusBadge.tsx');
const { LedgerTableRow } = await import('../../src/components/ledger/LedgerCard.tsx');
const { PipelinePreviewRows } = await import('../../src/components/ledger/PipelinePreviewRows.tsx');
const { LedgerHeaderStatus } = await import('../../src/components/ledger/LedgerHeaderStatus.tsx');
const { LedgerGrid } = await import('../../src/components/ledger/LedgerGrid.tsx');

async function mount(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(element);
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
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

async function click(el) {
  await act(async () => {
    el.dispatchEvent(new dom.Event('click', { bubbles: true }));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 10));
  });
}

const inTable = (row) =>
  React.createElement('table', null, React.createElement('tbody', null, row));

const RESOLVED_ENTRY = {
  id: 'p3-resolved-1',
  ticker: 'PEPE',
  chain: 'ethereum',
  contract_address: '0x6982508145454ce325ddbe47a25d4ec3d2311933',
  multiplier: '5.5x',
  entry_price: '$500K',
  exit_price: '$2.75M',
  closed_at: '2026-11-01T00:00:00.000Z',
  posted_at: '2026-10-31T00:00:00.000Z',
  resolution_status: 'RESOLVED',
  valuation_kind: 'PEAK',
  notes: 'Thesis played out as expected after the listing narrative.',
  proof_url: 'https://example.com/evidence/pepe',
};

test('Phase 3 [1/7]: record status is explicit and never inferred from a peak valuation or multiple', () => {
  assert.equal(getLedgerRecordStatus(RESOLVED_ENTRY), 'RESOLVED');
  assert.equal(getLedgerRecordStatus(ILLUSTRATIVE_PIPELINE_EXAMPLES[0]), 'ILLUSTRATIVE');
  assert.equal(getLedgerRecordStatus({ id: 'a', ticker: 'X', status: 'LIVE' }), 'ACTIVE');
  assert.equal(getLedgerRecordStatus({ id: 'a', ticker: 'X', outcome: 'PENDING' }), 'ACTIVE');

  const peakOnly = {
    id: 'peak-only',
    ticker: 'PEAKY',
    multiplier: '12x',
    exit_price: '$9M',
    valuation_kind: 'PEAK',
  };
  assert.equal(getLedgerRecordStatus(peakOnly), null, 'peak/multiple must not imply RESOLVED');
  assert.equal(getLedgerRecordStatus(null), null);
  assert.equal(PEAK_DISCLOSURE, 'Peak valuation, not realized P&L.');
});

test('Phase 3 [2/7]: badge shows RESOLVED / ACTIVE / ILLUSTRATIVE in text and UNCONFIRMED otherwise', async () => {
  const view = await mount(
    React.createElement(
      'div',
      null,
      React.createElement(LedgerStatusBadge, { status: 'RESOLVED' }),
      React.createElement(LedgerStatusBadge, { status: 'ACTIVE' }),
      React.createElement(LedgerStatusBadge, { status: 'ILLUSTRATIVE' }),
      React.createElement(LedgerStatusBadge, { status: null })
    )
  );
  try {
    const badges = view.container.querySelectorAll('[data-testid="ledger-status-badge"]');
    assert.deepEqual(
      badges.map((b) => b.getAttribute('data-status')),
      ['RESOLVED', 'ACTIVE', 'ILLUSTRATIVE', 'UNCONFIRMED']
    );
    assert.deepEqual(
      badges.map((b) => b.textContent.trim()),
      ['RESOLVED', 'ACTIVE', 'ILLUSTRATIVE', 'UNCONFIRMED']
    );
  } finally {
    await view.unmount();
  }
});

test('Phase 3 [3/7]: resolved record shows status, CA copy, evidence link, expandable context and peak disclosure', async () => {
  const writes = [];
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async (v) => writes.push(v) } },
    configurable: true,
    writable: true,
  });

  const view = await mount(inTable(React.createElement(LedgerTableRow, { entry: RESOLVED_ENTRY })));
  try {
    const row = view.container.querySelector('tr');
    assert.equal(row.getAttribute('data-status'), 'RESOLVED');
    assert.ok(row.className.includes('md:table-row'), 'row is a card below md and a table row from md');
    assert.equal(row.querySelectorAll('td').length, 6, 'still exactly six columns');

    const cells = row.querySelectorAll('td');
    assert.equal(cells[1].getAttribute('data-label'), 'Entry valuation');
    assert.equal(cells[2].getAttribute('data-label'), 'Peak valuation');
    assert.equal(cells[3].getAttribute('data-label'), 'Peak multiple');
    assert.ok(cells[4].textContent.includes('Peak valuation, not realized P&L.'));
    assert.ok(cells[1].textContent.includes('$500K'));
    assert.ok(cells[2].textContent.includes('$2.75M'));

    const copyBtn = row.querySelector('[data-testid="ledger-copy-ca"]');
    assert.ok(copyBtn, 'copy action exists');
    assert.equal(copyBtn.getAttribute('aria-label'), 'Copy $PEPE contract address');
    await click(copyBtn);
    assert.deepEqual(writes, [RESOLVED_ENTRY.contract_address], 'copies the full address');
    assert.ok(row.textContent.includes('COPIED'));

    const link = cells[5].querySelector('a');
    assert.equal(link.getAttribute('href'), RESOLVED_ENTRY.proof_url);
    assert.equal(link.getAttribute('aria-label'), 'View source evidence for $PEPE');

    const toggle = row.querySelector('[data-testid="ledger-context-toggle"]');
    assert.ok(toggle, 'long context sits behind a toggle');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    await click(toggle);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  } finally {
    await view.unmount();
  }
});

test('Phase 3 [4/7]: a record with a peak valuation but no explicit resolution is not labelled RESOLVED', async () => {
  const view = await mount(
    inTable(
      React.createElement(LedgerTableRow, {
        entry: {
          id: 'p3-unconfirmed',
          ticker: 'PEAKY',
          chain: 'solana',
          contract_address: '',
          multiplier: '12x',
          entry_price: '$100K',
          exit_price: '$1.2M',
          valuation_kind: 'PEAK',
          closed_at: '2026-11-01T00:00:00.000Z',
          posted_at: '2026-10-31T00:00:00.000Z',
        },
      })
    )
  );
  try {
    const row = view.container.querySelector('tr');
    assert.equal(row.getAttribute('data-status'), 'UNCONFIRMED');
    assert.equal(row.textContent.includes('RESOLVED'), false);
    assert.equal(row.querySelector('[data-testid="ledger-copy-ca"]'), null, 'no CA -> no copy control');
  } finally {
    await view.unmount();
  }
});

test('Phase 3 [5/7]: the four pipeline rows are ILLUSTRATIVE, share the homepage data source and carry the peak disclosure', async () => {
  const view = await mount(
    inTable(React.createElement(PipelinePreviewRows, { testIdPrefix: 'p3-row' }))
  );
  try {
    const rows = view.container.querySelectorAll('tr');
    assert.equal(rows.length, 4);
    rows.forEach((row, i) => {
      const token = ILLUSTRATIVE_PIPELINE_EXAMPLES[i];
      assert.equal(row.getAttribute('data-testid'), `p3-row-${token.id}`);
      assert.equal(row.getAttribute('data-status'), 'ILLUSTRATIVE');
      const badge = row.querySelector('[data-testid="ledger-status-badge"]');
      assert.equal(badge.getAttribute('data-status'), 'ILLUSTRATIVE');
      assert.ok(row.textContent.includes(PEAK_DISCLOSURE));
      assert.ok(row.textContent.includes(token.name));
      assert.ok(row.textContent.includes(token.summary));
      assert.equal(row.textContent.includes('RESOLVED'), false);
      assert.equal(
        row.querySelector('[data-testid="ledger-copy-ca"]').getAttribute('aria-label'),
        `Copy ${token.name} contract address`
      );
    });
    const stats = computePerformanceStats(
      ILLUSTRATIVE_PIPELINE_EXAMPLES.map((t) => ({ ...t, multiplier: t.peakMultiple })),
      []
    );
    assert.equal(stats.resolvedCalls, 0);
    assert.equal(stats.totalRecordedCalls, 0);
  } finally {
    await view.unmount();
  }
});

test('Phase 3 [6/7]: heading shows authoritative counts, honest last-updated and an on-demand methodology panel', async () => {
  const empty = await mount(
    React.createElement(LedgerHeaderStatus, {
      resolvedTotal: 0,
      illustrativeCount: 4,
      lastUpdatedLabel: null,
    })
  );
  try {
    const text = empty.container.textContent;
    assert.ok(text.includes('0 resolved calls'));
    assert.ok(text.includes('4 illustrative examples (not counted)'));
    assert.ok(text.includes('Last updated: Awaiting publication'));

    const toggle = empty.container.querySelector('[data-testid="ledger-methodology-toggle"]');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(
      empty.container.querySelector('[data-testid="ledger-methodology-explainer"]'),
      null,
      'methodology stays collapsed by default'
    );
    await click(toggle);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    const panel = empty.container.querySelector('[data-testid="ledger-methodology-explainer"]');
    assert.ok(panel, 'methodology opens on demand');
    assert.ok(panel.textContent.includes('Resolved Calls Only'));
    assert.ok(panel.textContent.includes('Win Rate = (Profitable Calls / (Profitable Calls + Losses))'));
    for (const s of ['RESOLVED', 'ACTIVE', 'ILLUSTRATIVE']) {
      assert.ok(panel.textContent.includes(s), `methodology explains ${s}`);
    }
    assert.ok(panel.textContent.includes(PEAK_DISCLOSURE));
    assert.equal(panel.textContent.includes('cryptographically'), false);

    const close = empty.container.querySelector('button[aria-label="Close ledger methodology"]');
    await click(close);
    assert.equal(empty.container.querySelector('[data-testid="ledger-methodology-explainer"]'), null);
  } finally {
    await empty.unmount();
  }

  const live = await mount(
    React.createElement(LedgerHeaderStatus, {
      resolvedTotal: 1,
      illustrativeCount: 4,
      lastUpdatedLabel: 'Nov 20, 2026',
    })
  );
  try {
    const text = live.container.textContent;
    assert.ok(text.includes('1 resolved call'));
    assert.equal(text.includes('1 resolved calls'), false);
    assert.equal(text.includes('illustrative'), false, 'illustrative count hidden once real records exist');
    assert.ok(text.includes('Last updated: Nov 20, 2026'));
  } finally {
    await live.unmount();
  }

  for (const rel of [
    'src/components/ledger/LedgerHeaderStatus.tsx',
    'src/app/(public)/ledger/page.tsx',
  ]) {
    const src = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
    assert.equal(/Date\.now|new Date\(/.test(src), false, `${rel} must not fabricate timestamps`);
  }
});

test('Phase 3 [7/7]: LedgerGrid empty states, clear-filter restore and single-DOM responsive table', async () => {
  const origFetch = globalThis.fetch;
  const fetched = [];
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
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

  const props = {
    initialEntries: [],
    initialTotal: 0,
    initialHasMore: false,
    initialSort: 'newest',
    initialResolvedTotal: 0,
    initialActiveCallsCount: 0,
    initialLastUpdated: null,
    hasInitialData: true,
  };

  const all = await mount(React.createElement(LedgerGrid, { ...props, initialChain: 'all' }));
  try {
    const text = all.container.textContent;
    assert.ok(text.includes('No resolved calls have been published yet.'));
    assert.ok(text.includes('illustrative examples, not verified results'));
    assert.equal(text.includes('Public Performance Ledger Awaiting Publication'), false);
    assert.equal(text.includes('Open Lab Terminal'), false);
    assert.equal(text.includes('View Illustrative Pipeline Preview'), false);
    assert.equal(all.container.querySelectorAll('[data-testid="ledger-status-badge"]').length, 4);

    const table = all.container.querySelector('table');
    const tokens = table.className.split(/\s+/);
    assert.equal(tokens.includes('min-w-[680px]'), false, 'no forced min-width on small screens');
    assert.ok(tokens.includes('md:min-w-[680px]'));
    assert.equal(table.getAttribute('role'), 'table');
    assert.equal(all.container.querySelector('tbody').querySelectorAll('tr').length, 4);
    assert.equal(all.container.querySelectorAll('article').length, 0, 'no duplicated card markup');
  } finally {
    await all.unmount();
  }

  const sol = await mount(React.createElement(LedgerGrid, { ...props, initialChain: 'solana' }));
  try {
    const empty = sol.container.querySelector('[data-testid="ledger-empty-state"]');
    assert.ok(empty, 'zero-match filter shows the empty state');
    assert.ok(empty.textContent.includes('No records match the Solana filter'));
    const clear = sol.container.querySelector('[data-testid="ledger-clear-chain-filter"]');
    assert.equal(clear.textContent.trim(), 'CLEAR FILTER');
    await click(clear);
    assert.ok(fetched.some((u) => u.includes('chain=all')), 'clear filter re-queries the unfiltered ledger');
    assert.equal(
      sol.container.querySelector('[data-testid="ledger-empty-state"]'),
      null,
      'unfiltered state restored'
    );
    assert.equal(sol.container.querySelector('tbody').querySelectorAll('tr').length, 4);
    assert.equal(
      sol.container.querySelector('[data-testid="ledger-clear-chain-filter"]'),
      null,
      'CLEAR FILTER hides after restoring All Chains'
    );
  } finally {
    await sol.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Phase 3.1 [8/8]: CLEAR FILTER is available for every non-default chain filter regardless of resolvedTotal', async () => {
  const origFetch = globalThis.fetch;
  const origReplaceState = dom.window.history.replaceState;
  const fetched = [];
  const urls = [];

  dom.window.history.replaceState = (_state, _title, url) => {
    urls.push(String(url));
    origReplaceState.call(dom.window.history, _state, _title, url);
  };
  globalThis.fetch = async (url) => {
    fetched.push(String(url));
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

  const baseProps = {
    initialEntries: [],
    initialTotal: 0,
    initialHasMore: false,
    initialSort: 'newest',
    initialResolvedTotal: 0,
    initialActiveCallsCount: 0,
    initialLastUpdated: null,
    hasInitialData: true,
  };

  const countPipelineRows = (root) =>
    (root.querySelector('tbody')?.querySelectorAll('tr') ?? [])
      .filter((r) => (r.getAttribute('data-testid') || '').startsWith('ledger-pipeline-row-'))
      .length;

  // 1. All Chains: 4 illustrative examples, 0 resolved, no CLEAR FILTER
  const allView = await mount(React.createElement(LedgerGrid, { ...baseProps, initialChain: 'all' }));
  try {
    assert.equal(countPipelineRows(allView.container), 4);
    assert.ok(allView.container.textContent.includes('0 resolved'));
    assert.equal(allView.container.querySelector('[data-testid="ledger-clear-chain-filter"]'), null);
  } finally {
    await allView.unmount();
  }

  // 2. BSC selected with 0 resolved calls: 4 illustrative examples + CLEAR FILTER visible, clicking restores All
  dom.window.history.replaceState(null, '', 'http://localhost:3008/ledger?chain=bsc');
  const bscView = await mount(React.createElement(LedgerGrid, { ...baseProps, initialChain: 'bsc' }));
  try {
    assert.equal(countPipelineRows(bscView.container), 4);
    assert.ok(bscView.container.textContent.includes('0 resolved'));
    const clear = bscView.container.querySelector('[data-testid="ledger-clear-chain-filter"]');
    assert.ok(clear, 'CLEAR FILTER must be visible on BSC when illustrative examples are shown');
    assert.equal(clear.textContent.trim(), 'CLEAR FILTER');
    await click(clear);
    assert.ok(fetched.some((u) => u.includes('chain=all')), 'clicking CLEAR FILTER fetches chain=all');
    assert.equal(urls.at(-1), '/ledger', 'clicking CLEAR FILTER removes chain query param');
    assert.equal(bscView.container.querySelector('[data-testid="ledger-clear-chain-filter"]'), null);
    assert.equal(countPipelineRows(bscView.container), 4);
  } finally {
    await bscView.unmount();
  }

  // 3. Resolved records exist on other chains (resolvedTotal > 0, 0 on selected chain) -> CLEAR FILTER visible
  const otherChainResolved = await mount(
    React.createElement(LedgerGrid, {
      ...baseProps,
      initialChain: 'bsc',
      initialResolvedTotal: 3,
    })
  );
  try {
    assert.equal(countPipelineRows(otherChainResolved.container), 4);
    assert.ok(
      otherChainResolved.container.querySelector('[data-testid="ledger-clear-chain-filter"]'),
      'CLEAR FILTER stays visible when resolved records exist on other chains'
    );
  } finally {
    await otherChainResolved.unmount();
  }

  // 4. Resolved records exist on selected chain (entries.length > 0) -> CLEAR FILTER visible & functional
  const resolvedBscEntry = {
    ...RESOLVED_ENTRY,
    id: 'p31-resolved-bsc',
    chain: 'bsc',
  };
  const resolvedBscView = await mount(
    React.createElement(LedgerGrid, {
      ...baseProps,
      initialChain: 'bsc',
      initialEntries: [resolvedBscEntry],
      initialTotal: 1,
      initialResolvedTotal: 1,
    })
  );
  try {
    assert.ok(resolvedBscView.container.querySelector(`[data-testid="ledger-row-${resolvedBscEntry.id}"]`));
    const clear = resolvedBscView.container.querySelector('[data-testid="ledger-clear-chain-filter"]');
    assert.ok(clear, 'CLEAR FILTER is visible when resolved entries are filtered by chain');
    await click(clear);
    assert.ok(fetched.at(-1).includes('chain=all'));
  } finally {
    await resolvedBscView.unmount();
    dom.window.history.replaceState = origReplaceState;
    globalThis.fetch = origFetch;
  }
});
