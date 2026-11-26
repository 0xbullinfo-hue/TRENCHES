import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3019/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { HeroTerminal } = await import('../../src/components/HeroTerminal.tsx');
const { UnifiedIntroCard } = await import('../../src/components/landing/UnifiedIntroCard.tsx');
const { ValuePropositionSection } = await import(
  '../../src/components/landing/ValuePropositionSection.tsx'
);
const { HowItWorksSection } = await import('../../src/components/landing/HowItWorksSection.tsx');
const { AlphaIntelligencePreview } = await import(
  '../../src/components/landing/AlphaIntelligencePreview.tsx'
);
const { MethodologyAndRiskSection } = await import(
  '../../src/components/landing/MethodologyAndRiskSection.tsx'
);
const { CommunitySection } = await import('../../src/components/landing/CommunitySection.tsx');

async function mount(element) {
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  await act(async () => {
    root = createRoot(container);
    root.render(element);
  });
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      if (container.parentNode) container.parentNode.removeChild(container);
    },
  };
}

test('Phase 2 [1/4]: Landing page follows canonical 10-section Phase 2 hierarchy', () => {
  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/(public)/page.tsx'),
    'utf8'
  );

  const expectedOrder = [
    '<HeroTerminal />',
    '<UnifiedIntroCard />',
    '<ValuePropositionSection />',
    '<HowItWorksSection />',
    '<PipelineGrid',
    '<PerformanceTrustSection',
    '<AlphaIntelligencePreview />',
    '<TierSection />',
    '<MethodologyAndRiskSection />',
    '<CommunitySection />',
  ];

  let prevIdx = -1;
  for (const marker of expectedOrder) {
    const idx = pageSrc.indexOf(marker);
    assert.ok(idx > prevIdx, `Expected ${marker} in order after index ${prevIdx}, got ${idx}`);
    prevIdx = idx;
  }
});

test('Phase 2 [2/4]: Hero restores original bold mascot image, GENESIS ($H42) access key copy & ledger route', async () => {
  const view = await mount(React.createElement(HeroTerminal));
  try {
    const text = view.container.textContent || '';
    assert.ok(text.includes('ON-CHAIN RESEARCH. BUILT IN THE TRENCHES.'));
    assert.ok(text.includes('TRENCHLABS discovers Alpha from the trenches'));
    assert.ok(text.includes('GENESIS ($H42) IS YOUR ACCESS KEY.'));
    assert.ok(text.includes('VIEW PUBLIC LEDGER'));
    assert.ok(!text.includes('JOIN THE SOFT LAUNCH'));
    assert.ok(!text.includes('LIVE SOON'));

    const ledgerLink = view.container.querySelector('a[href="/ledger"]');
    assert.ok(ledgerLink, 'Secondary link must route to /ledger');
    const disabledBtns = view.container.querySelectorAll('button[disabled]');
    assert.equal(disabledBtns.length, 0);

    const mascotImg = view.container.querySelector('img[alt="TrenchLabs Mascot"]');
    assert.ok(mascotImg, 'Restored bold hero mascot must render');
    assert.ok(String(mascotImg.getAttribute('src') || '').includes('trenchlabs-hero-removebg.png'));
  } finally {
    await view.unmount();
  }
});

test('Phase 2 [3/4]: UnifiedIntroCard combines brand identity, 6-element product preview & Telegram CTA', async () => {
  const unified = await mount(React.createElement(UnifiedIntroCard));
  try {
    const text = unified.container.textContent || '';
    assert.ok(text.includes('TRENCHLABS HQ'));
    assert.ok(text.includes('CURATED INCUBATOR'));
    assert.ok(text.includes('PRODUCT PREVIEW · RESEARCH FORMAT'));
    assert.ok(text.includes('Project & Contract'));
    assert.ok(text.includes('RESEARCH THESIS'));
    assert.ok(text.includes('SUPPORTING RESEARCH & EVIDENCE'));
    assert.ok(text.includes('ENTRY GUIDANCE'));
    assert.ok(text.includes('RISK MANAGEMENT'));
    assert.ok(text.includes('UPDATES & OUTCOMES'));
    assert.ok(text.includes('JOIN THE COMMUNITY'));
    const tgLink = unified.container.querySelector('a[href="https://t.me/TrenchLabsHQ"]');
    assert.ok(tgLink, 'Unified card must link directly to https://t.me/TrenchLabsHQ');
  } finally {
    await unified.unmount();
  }
});

test('Phase 2 [4/4]: Curated Incubator section, workflow, evaluation guide, methodology & CTA preserve product truth', async () => {
  const vp = await mount(React.createElement(ValuePropositionSection));
  const hw = await mount(React.createElement(HowItWorksSection));
  const pp = await mount(React.createElement(AlphaIntelligencePreview));
  const mr = await mount(React.createElement(MethodologyAndRiskSection));
  const cm = await mount(React.createElement(CommunitySection));

  try {
    const vpText = vp.container.textContent || '';
    assert.ok(vpText.includes('CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES'));
    assert.ok(
      vpText.includes(
        'TRENCHLABS FINDS → RESEARCHES → CURATES → PUBLISHES → MEMBERS REVIEW → GUIDED, RISK-MANAGED DECISIONS'
      )
    );
    assert.ok(vpText.includes('User submissions never bypass editorial review'));

    const hwText = hw.container.textContent || '';
    assert.ok(hwText.includes('TRENCHLABS FINDS & INVESTIGATES'));

    const ppText = pp.container.textContent || '';
    assert.ok(ppText.includes('HOW MEMBERS REVIEW ALPHA & EVALUATE GUIDED ENTRY'));

    const mrText = mr.container.textContent || '';
    assert.ok(mrText.includes('RESOLVED CALLS ONLY'));
    assert.ok(mrText.includes('PEAK VALUATION ≠ REALISED P&L'));

    const cmText = cm.container.textContent || '';
    assert.ok(cmText.includes('JOIN THE COMMUNITY'));
    assert.ok(cmText.includes('FOLLOW ON X'));
  } finally {
    await vp.unmount();
    await hw.unmount();
    await pp.unmount();
    await mr.unmount();
    await cm.unmount();
  }
});
