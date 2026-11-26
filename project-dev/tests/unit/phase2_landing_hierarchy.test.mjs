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
const { ValuePropositionSection } = await import(
  '../../src/components/landing/ValuePropositionSection.tsx'
);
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

test('Phase 2 [1/4]: Landing page follows canonical 8-section Phase 2 hierarchy', () => {
  const pageSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/(public)/page.tsx'),
    'utf8'
  );

  const expectedOrder = [
    '<HeroTerminal />',
    '<ValuePropositionSection />',
    '<AlphaIntelligencePreview />',
    '<PerformanceTrustSection',
    '<PipelineGrid',
    '<HowItWorksSection />',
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

test('Phase 2 [2/4]: Hero renders positioning, single primary CTA, working /ledger CTA, sanitized preview & compact mascot', async () => {
  const view = await mount(React.createElement(HeroTerminal));
  try {
    const text = view.container.textContent || '';
    assert.ok(text.includes('ON-CHAIN RESEARCH. BUILT IN THE TRENCHES.'));
    assert.ok(text.includes('TRENCHLABS is a curated research incubator'));
    assert.ok(text.includes('$H42'));
    assert.ok(text.includes('JOIN THE COMMUNITY'));
    assert.ok(text.includes('VIEW PUBLIC LEDGER'));
    assert.ok(!text.includes('JOIN THE SOFT LAUNCH'));
    assert.ok(!text.includes('LIVE SOON'));

    // Sanitized product preview & compact mascot brand anchor
    assert.ok(text.includes('PRODUCT PREVIEW'));
    assert.ok(text.includes('SANITIZED SAMPLE'));
    assert.ok(text.includes('$A***'));
    const ledgerLink = view.container.querySelector('a[href="/ledger"]');
    assert.ok(ledgerLink, 'Secondary CTA must route to /ledger');

    // No disabled CTA buttons presented in hero
    const disabledBtns = view.container.querySelectorAll('button[disabled]');
    assert.equal(disabledBtns.length, 0);

    // Compact mascot class check (no 560px/620px billboard classes)
    const mascotImg = view.container.querySelector('img[alt="TrenchLabs Mascot"]');
    assert.ok(mascotImg, 'Compact mascot brand mark preserved');
    assert.ok(!String(mascotImg.className).includes('max-h-[620px]'));
  } finally {
    await view.unmount();
  }
});

test('Phase 2 [3/4]: ValueProposition, ProductPreview, MethodologyAndRisk, Community maintain non-exaggerated positioning', async () => {
  const vp = await mount(React.createElement(ValuePropositionSection));
  const pp = await mount(React.createElement(AlphaIntelligencePreview));
  const mr = await mount(React.createElement(MethodologyAndRiskSection));
  const cm = await mount(React.createElement(CommunitySection));

  try {
    const vpText = vp.container.textContent || '';
    assert.ok(vpText.includes('CURATED RESEARCH INCUBATOR FOR ON-CHAIN COMMUNITIES'));
    assert.ok(vpText.includes('not a trading terminal'));
    assert.ok(vpText.includes('GENESIS ($H42) ACCESS KEY'));

    const ppText = pp.container.textContent || '';
    assert.ok(ppText.includes('INSIDE AN ALPHA RESEARCH CALL'));
    assert.ok(ppText.includes('ILLUSTRATIVE EXAMPLE'));
    assert.ok(ppText.includes('-25% SL'));

    const mrText = mr.container.textContent || '';
    assert.ok(mrText.includes('RESEARCH METHODOLOGY & RISK INFORMATION'));
    assert.ok(mrText.includes('RESOLVED CALLS ONLY'));
    assert.ok(mrText.includes('PEAK VALUATION ≠ REALISED P&L'));

    const cmText = cm.container.textContent || '';
    assert.ok(cmText.includes('JOIN TELEGRAM'));
    assert.ok(cmText.includes('FOLLOW ON X'));
  } finally {
    await vp.unmount();
    await pp.unmount();
    await mr.unmount();
    await cm.unmount();
  }
});

test('Phase 2 [4/4]: Header and Tier cards do not render disabled fake wallet CTA buttons or unsupported whitespace-nowrap overflow traps', () => {
  const heroSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/HeroTerminal.tsx'),
    'utf8'
  );
  const headerSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/PublicHeader.tsx'),
    'utf8'
  );
  const tierCardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/landing/TierCard.tsx'),
    'utf8'
  );

  assert.ok(!heroSrc.includes('whitespace-nowrap'), 'Hero must not force whitespace-nowrap');
  assert.ok(!headerSrc.includes('CONNECT WALLET · LIVE SOON'));
  assert.ok(!tierCardSrc.includes('CONNECT WALLET · LIVE SOON'));
});
