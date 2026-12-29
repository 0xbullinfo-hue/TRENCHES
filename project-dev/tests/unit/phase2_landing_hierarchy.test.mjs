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
const { isEligiblePublicLedgerEntry } = await import('../../src/lib/ledger/eligibility.ts');
const { computePerformanceStats } = await import('../../src/lib/ledger/performance-stats.ts');
const { AppRouterContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
);
const { HeroTerminal } = await import('../../src/components/HeroTerminal.tsx');
const { PipelineGrid } = await import('../../src/components/PipelineGrid.tsx');
const { LedgerGrid } = await import('../../src/components/ledger/LedgerGrid.tsx');

const mockRouter = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
};

async function mount(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(
      React.createElement(AppRouterContext.Provider, { value: mockRouter }, element)
    );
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

test('Phase 2 [1/4]: Homepage renders the approved 6 meme-first sections in order and excludes cancelled redesign sections', () => {
  const pageSrc = fs.readFileSync(path.join(process.cwd(), 'src/app/(public)/page.tsx'), 'utf8');

  const expectedOrder = [
    '<HeroTerminal />',
    '<MeetGregSection />',
    '<HowToBuySection />',
    '<StickerWallSection />',
    '<RoadmapFaqSection roadmapExperiments={roadmapExperiments} />',
    '<ReadyToClimbCta />',
  ];

  let prevIndex = -1;
  for (const marker of expectedOrder) {
    const idx = pageSrc.indexOf(marker);
    assert.ok(idx > prevIndex, `Expected ${marker} after index ${prevIndex} (found ${idx})`);
    prevIndex = idx;
  }

  for (const removed of [
    'UnifiedIntroCard',
    'ValuePropositionSection',
    'MethodologyAndRiskSection',
  ]) {
    assert.equal(pageSrc.includes(removed), false, `Must not render cancelled ${removed}`);
  }
});

test('Phase 2 [2/4]: HeroTerminal renders Greg single-character artwork, required copy, CTAs & TrenchScannerCard without pre-launch ticker/CA', async () => {
  const mounted = await mount(React.createElement(HeroTerminal));
  try {
    const text = mounted.container.textContent || '';
    const imgs = Array.from(mounted.container.querySelectorAll('img'));

    assert.ok(imgs.length >= 1, 'Hero must render Greg artwork');
    assert.ok(
      imgs.some((img) => String(img.getAttribute('src') || '').includes('greg-hero.webp')),
      'Hero must include single-character Greg artwork (greg-hero.webp)'
    );
    assert.ok(text.includes('GRINDING'));
    assert.ok(text.includes('GOAT'));
    assert.ok(text.includes('OF ALL TIME'));
    assert.ok(text.includes('Every hodler forms the herd.'));
    assert.equal(text.includes('$H42'), false, 'Hero must not contain legacy $H42 ticker');
    assert.ok(text.includes('$GGOAT'), 'Hero must contain official $GGOAT Buy CTA');
    assert.ok(
      text.includes('4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump'),
      'Hero must display official $GGOAT contract address'
    );
    assert.equal(text.includes('EM9M8Rax'), false, 'Hero must not contain legacy contract address');
    assert.ok(text.includes('Follow X'));
    assert.ok(text.includes('Meet Greg'));

    // Former 4-card feature strip must remain removed
    for (const removedBlock of [
      'MEMBER ACCESS',
      'TRADE INTELLIGENCE',
      'MULTI-CHAIN COVERAGE',
      'NON-CUSTODIAL EXECUTION',
    ]) {
      assert.equal(text.includes(removedBlock), false, `Removed hero info block ${removedBlock} must be absent`);
    }

    // Public CA Scanner occupies the former feature-strip position inside HeroTerminal
    const scannerCard = mounted.container.querySelector('[data-testid="trench-scanner-card"]');
    assert.ok(scannerCard, 'HeroTerminal must render TrenchScannerCard');
    assert.ok(text.includes('CA ANALYST'), 'Scanner heading must be discoverable on landing page');
    assert.ok(text.includes('SCAN CONTRACT'), 'Scanner submit action must be discoverable on landing page');
    assert.ok(
      mounted.container.querySelector('[data-testid="scanner-submit-btn"]'),
      'Scanner submit button must be rendered on landing page'
    );
  } finally {
    await mounted.unmount();
  }
});

test('Phase 2 [3/4]: LedgerGrid renders the 4 PipelinePreviewCards while ledger/page.tsx omits removed panels', () => {
  const pipelineSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/PipelineGrid.tsx'),
    'utf8'
  );
  const ledgerGridSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/ledger/LedgerGrid.tsx'),
    'utf8'
  );
  const ledgerPageSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/(public)/ledger/page.tsx'),
    'utf8'
  );

  assert.ok(pipelineSrc.includes('PipelinePreviewCards'), 'Homepage PipelineGrid must render PipelinePreviewCards');
  assert.ok(pipelineSrc.includes('PROVEN TRACK RECORD'), 'Homepage PipelineGrid must use PROVEN TRACK RECORD eyebrow');
  assert.ok(pipelineSrc.includes('INCUBATOR PIPELINE'), 'Homepage PipelineGrid must keep INCUBATOR PIPELINE heading');
  assert.ok(
    pipelineSrc.includes('Recorded research calls verified early for community members — comparing initial entry market cap to peak recorded multiples.'),
    'Homepage PipelineGrid must use exact reference description'
  );
  assert.ok(ledgerGridSrc.includes('PipelinePreviewRows'), 'LedgerGrid must render PipelinePreviewRows table rows');
  assert.equal(ledgerGridSrc.includes('PipelinePreviewCards'), false, 'LedgerGrid must use list rows, not cards');

  for (const removed of [
    'ledger-status-classification',
    'TrustStrip',
    'LedgerMethodologyExplainer',
    'ledger-illustrative-pipeline',
  ]) {
    assert.equal(ledgerPageSrc.includes(removed), false, `/ledger page must omit ${removed}`);
  }
  assert.ok(ledgerPageSrc.includes("redirect('/experiments')"), '/ledger page must redirect cleanly to /experiments');
});

test('Phase 2 [4/4]: Homepage PipelineGrid (cards) and /ledger LedgerGrid (list rows) render identical 4 tokens without inflating stats', async () => {
  const pipeView = await mount(React.createElement(PipelineGrid, { resolvedEntries: [] }));
  const ledgerView = await mount(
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
      isDashboardEmbed: false,
    })
  );

  try {
    const pipeCards = pipeView.container.querySelectorAll('article');
    const ledgerCards = ledgerView.container.querySelectorAll('article');
    const tbody = ledgerView.container.querySelector('tbody');
    const ledgerTableRows = tbody ? tbody.querySelectorAll('tr') : [];
    const ledgerText = ledgerView.container.textContent || '';
    assert.equal(pipeCards.length, 4);
    assert.equal(ledgerCards.length, 0, '/ledger must render list rows, not cards');
    assert.equal(ledgerTableRows.length, 4, '/ledger table must render all 4 tokens as rows');
    assert.equal(ledgerView.container.querySelector('[data-testid="ledger-empty-state"]'), null);
    assert.equal(ledgerText.includes('Public Performance Ledger Awaiting Publication'), false);
    assert.equal(ledgerText.includes('View Illustrative Pipeline Preview'), false);
    assert.equal(ledgerText.includes('Open Lab Terminal'), false);

    for (let i = 0; i < 4; i++) {
      const token = ILLUSTRATIVE_PIPELINE_EXAMPLES[i];
      const homeCard = pipeView.container.querySelector(
        `[data-testid="illustrative-pipeline-card-${token.id}"]`
      );
      const ledgerRow = ledgerView.container.querySelector(
        `[data-testid="ledger-pipeline-row-${token.id}"]`
      );
      assert.ok(homeCard, `Homepage card missing for ${token.id}`);
      assert.ok(ledgerRow, `Ledger row missing for ${token.id}`);
      const rowText = ledgerRow.textContent || '';
      assert.ok(rowText.includes(token.name));
      assert.ok(rowText.includes(token.ticker));
      assert.ok(rowText.includes(token.chain));
      assert.ok(rowText.includes(token.callDate));
      assert.ok(rowText.includes(token.tpMilestones));
      assert.ok(rowText.includes(token.summary));
      assert.ok(rowText.includes(token.entryMc));
      assert.ok(rowText.includes(token.peakMc));
      assert.ok(rowText.includes(token.profitMultiple));
      assert.ok(rowText.includes(token.netGain));
      assert.equal(isEligiblePublicLedgerEntry(token), false);
    }

    const stats = computePerformanceStats(
      ILLUSTRATIVE_PIPELINE_EXAMPLES.map((t) => ({ ...t, multiplier: t.peakMultiple })),
      []
    );
    assert.equal(stats.resolvedCalls, 0);
    assert.equal(stats.totalRecordedCalls, 0);
  } finally {
    await pipeView.unmount();
    await ledgerView.unmount();
  }
});
