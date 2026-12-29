import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3009/');
globalThis.self = globalThis;

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');
const { AppRouterContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
);

const { HeroTerminal } = await import('../../src/components/HeroTerminal.tsx');
const { ExpeditionBanner } = await import('../../src/components/brand/ExpeditionBanner.tsx');
const { ExperimentStatus } = await import('../../src/components/brand/ExperimentStatus.tsx');
const { GregCharacterArtwork } = await import('../../src/components/brand/GregCharacterArtwork.tsx');
const { CommunitySection } = await import('../../src/components/landing/CommunitySection.tsx');
const { HowItWorksSection } = await import('../../src/components/landing/HowItWorksSection.tsx');
const { Footer } = await import('../../src/components/Footer.tsx');
const { TierSection } = await import('../../src/components/landing/TierSection.tsx');
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { makeMockGenesisContext } = await import('./helpers/campaign_card_harness.tsx');
const { GENESIS_MINT } = await import('../../src/lib/config.ts');

const ROOT = path.resolve(process.cwd());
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

test('Brand Identity [1/4]: Official Greg & Expedition WebP assets exist and legacy cat/rat assets are removed', () => {
  const required = [
    'public/images/brand/banners/hero-desktop.webp',
    'public/images/brand/mobile/hero-mobile.webp',
    'public/images/brand/greg/greg-portrait.webp',
    'public/images/brand/experiments/exp01-sealed.webp',
    'public/images/brand/expedition/expedition-summit.webp',
  ];
  for (const rel of required) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `${rel} must exist`);
    assert.ok(fs.statSync(abs).size > 10_000, `${rel} must be non-empty WebP`);
  }

  const removed = [
    'public/images/trenchlabs-hero.webp',
    'public/images/trenchlabs-hero-removebg.png',
    'public/images/trench-rat-flask.jpg',
    'public/images/trench-rat-hero-nobg.png',
    'public/images/trench-rat-hero.jpg',
    'public/images/trench-rat-lab.jpg',
  ];
  for (const rel of removed) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `Legacy mascot ${rel} must be removed`);
  }
});

test('Brand Identity [2/4]: Hero, HowItWorks, ExpeditionBanner, Community, and Footer render Greg/EXP01 with zero pre-launch tickers or CA', async () => {
  const mounted = await mount(
    React.createElement(
      'div',
      null,
      React.createElement(HeroTerminal),
      React.createElement(HowItWorksSection),
      React.createElement(CommunitySection),
      React.createElement(Footer)
    )
  );
  try {
    const imgSrcs = Array.from(mounted.container.querySelectorAll('img')).map(
      (img) => String(img.getAttribute('src') || '')
    );
    const linkHrefs = Array.from(mounted.container.querySelectorAll('a')).map(
      (a) => String(a.getAttribute('href') || '')
    );
    const text = mounted.container.textContent || '';

    assert.ok(text.includes('GRINDING'));
    assert.ok(text.includes('GOAT'));
    assert.ok(text.includes('OF ALL TIME'));
    assert.ok(text.includes('Every hodler forms the herd.'));
    assert.ok(text.includes('Follow X'));
    assert.ok(text.includes('Meet Greg'));
    assert.ok(text.includes('EXP01'));
    assert.ok(text.includes('THE BUNKER & THE EXPEDITION'));
    assert.ok(text.includes('JOIN THE HERD'));
    assert.ok(text.includes('TRENCHLABSHQ'));

    assert.equal(imgSrcs.some((s) => decodeURIComponent(s).includes('trenchlabs-hero')), false, 'No cat asset references in landing images');
    assert.ok(imgSrcs.some((s) => decodeURIComponent(s).includes('/images/brand/')), 'Official Greg brand artwork must render');
    assert.equal(text.includes('$H42'), false, 'Landing DOM must not include legacy $H42');
    assert.ok(text.includes('$GGOAT'), 'Landing DOM must display official $GGOAT ticker');
    assert.ok(
      text.includes('4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump'),
      'Landing DOM must display official $GGOAT contract address'
    );
    assert.equal(
      text.includes('EM9M8RaxSjSf2UT2e2xndaBjjC1ijkT2nH5U3j6epump'),
      false,
      'Landing DOM must not expose legacy contract address'
    );
    if (GENESIS_MINT) {
      assert.equal(text.includes(GENESIS_MINT), false, 'Pre-launch landing DOM must not expose contract address');
      assert.equal(linkHrefs.some((h) => h.includes(GENESIS_MINT)), false, 'Pre-launch links must not expose contract address');
    }
  } finally {
    await mounted.unmount();
  }
});

test('Brand Identity [3/4]: TierSection pre-launch server component renders EXP01 LOCKED with zero tickers or CA', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({}), { status: 404 });
  try {
    const element = await TierSection();
    const mounted = await mount(
      React.createElement(
        GenesisContext.Provider,
        { value: makeMockGenesisContext({ connected: false }) },
        element
      )
    );
    try {
      const linkHrefs = Array.from(mounted.container.querySelectorAll('a')).map(
        (a) => String(a.getAttribute('href') || '')
      );
      const text = mounted.container.textContent || '';
      assert.ok(text.includes('EXP01'));
      assert.equal(text.includes('$H42'), false, 'TierSection output must not expose legacy $H42');
      assert.equal(
        text.includes('EM9M8RaxSjSf2UT2e2xndaBjjC1ijkT2nH5U3j6epump'),
        false,
        'TierSection output must not expose legacy contract address'
      );
      if (GENESIS_MINT) {
        assert.equal(text.includes(GENESIS_MINT), false, 'TierSection pre-launch output must not expose contract address');
        assert.equal(linkHrefs.some((h) => h.includes(GENESIS_MINT)), false, 'TierSection links must not expose contract address');
      }
    } finally {
      await mounted.unmount();
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Brand Identity [4/4]: Reusable ExperimentStatus and GregCharacterArtwork render canonical LIVE, IN_PROGRESS, SEALED, and LOCKED statuses', async () => {
  const mounted = await mount(
    React.createElement(
      'div',
      null,
      React.createElement(ExperimentStatus, { id: 'EXP01', status: 'LIVE' }),
      React.createElement(ExperimentStatus, { id: 'EXP02', status: 'IN_PROGRESS' }),
      React.createElement(ExperimentStatus, { id: 'EXP03', status: 'SEALED' }),
      React.createElement(ExperimentStatus, { id: 'EXP04', status: 'LOCKED' }),
      React.createElement(GregCharacterArtwork, { variant: 'portrait' }),
      React.createElement(ExpeditionBanner)
    )
  );
  try {
    const text = mounted.container.textContent || '';
    assert.ok(text.includes('STATUS: LIVE'));
    assert.ok(text.includes('STATUS: PREPARING'));
    assert.ok(text.includes('STATUS: SEALED'));
    assert.ok(text.includes('STATUS: LOCKED'));
  } finally {
    await mounted.unmount();
  }
});
