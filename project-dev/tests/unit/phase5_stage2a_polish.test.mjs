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

const { AppRouterContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
);
const { ILLUSTRATIVE_PIPELINE_EXAMPLES } = await import(
  '../../src/lib/ledger/illustrative-preview.ts'
);
const { HeroTerminal } = await import('../../src/components/HeroTerminal.tsx');
const { CaCopyLine } = await import('../../src/components/ledger/CaCopyLine.tsx');
const { PipelinePreviewRows } = await import(
  '../../src/components/ledger/PipelinePreviewRows.tsx'
);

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

const ROOT = path.resolve(process.cwd());

test('Phase 5 Stage 2A [1/5]: Hero uses WebP Greg artwork and preserves copy + CA Analyst', async () => {
  const heroPath = path.join(ROOT, 'public', 'images', 'brand', 'greg', 'greg-hero.webp');
  const rockPath = path.join(ROOT, 'public', 'images', 'brand', 'the-rock-climb.webp');
  for (const p of [heroPath, rockPath]) {
    assert.ok(fs.existsSync(p), `${path.basename(p)} must exist under public/images/brand`);
    assert.ok(fs.statSync(p).size < 260_000, `${path.basename(p)} must remain under 260 KB`);
  }

  const mounted = await mount(React.createElement(HeroTerminal));
  try {
    const imgs = Array.from(mounted.container.querySelectorAll('img'));
    assert.ok(imgs.length >= 1, 'Hero Greg image must render');
    assert.ok(
      imgs.some((img) => String(img.getAttribute('src') || '').includes('greg-hero.webp')),
      'Hero src must use greg-hero.webp'
    );

    const text = mounted.container.textContent || '';
    assert.ok(text.includes('GRINDING'));
    assert.ok(text.includes('GOAT'));
    assert.ok(text.includes('OF ALL TIME'));
    assert.ok(text.includes('Every hodler forms the herd.'));
    assert.ok(text.includes('Follow X'));
    assert.ok(text.includes('Meet Greg'));
    assert.ok(text.includes('CA ANALYST'));
  } finally {
    await mounted.unmount();
  }
});

test('Phase 5 Stage 2A [2/5]: Favicons (ICO/PNG/icon) are properly formatted and lightweight', () => {
  const icoPath = path.join(ROOT, 'public', 'favicon.ico');
  const pngPath = path.join(ROOT, 'public', 'favicon.png');
  const iconPath = path.join(ROOT, 'public', 'icon.png');

  for (const p of [icoPath, pngPath, iconPath]) {
    assert.ok(fs.existsSync(p), `${path.basename(p)} must exist in public/`);
    assert.ok(
      fs.statSync(p).size < 30_000,
      `${path.basename(p)} must be under 30 KB (got ${fs.statSync(p).size})`
    );
  }

  const icoBuf = fs.readFileSync(icoPath);
  assert.equal(icoBuf.readUInt16LE(0), 0, 'ICO reserved header must be 0');
  assert.equal(icoBuf.readUInt16LE(2), 1, 'ICO type header must be 1');
  assert.ok(icoBuf.readUInt16LE(4) >= 3, 'ICO must embed at least 3 icon sizes');

  for (const p of [pngPath, iconPath]) {
    const sig = fs.readFileSync(p).subarray(0, 4).toString('hex');
    assert.equal(sig, '89504e47', `${path.basename(p)} must be a valid PNG`);
  }
});

test('Phase 5 Stage 2A [3/5]: Illustrative examples use 128px thumbnails, eager Ledger rows, and intact metadata', async () => {
  assert.equal(ILLUSTRATIVE_PIPELINE_EXAMPLES.length, 4);
  const expected = [
    { ticker: '$LITY', ca: '0xD7057e7C56B9C2d5f0a3E639D07610db31C949c8', entry: '$580K', peak: '$7.0M' },
    { ticker: '$BC400', ca: '0x61Fc93c7C070B32B1b1479B86056d8Ec1D7125BD', entry: '$880K', peak: '$6.2M' },
    { ticker: '$WATER', ca: '0x5056d8DFf13388813e4BA9B26375aef658E0044F', entry: '$8.0K', peak: '$120K' },
    { ticker: '$AZUKI', ca: '0x5963dbDC6BB18f9F1AFc07C0Cb8EBF354dB24cbB', entry: '$21K', peak: '$55K' },
  ];

  ILLUSTRATIVE_PIPELINE_EXAMPLES.forEach((item, idx) => {
    assert.equal(item.ticker, expected[idx].ticker);
    assert.equal(item.contractAddress, expected[idx].ca);
    assert.equal(item.entryMc, expected[idx].entry);
    assert.equal(item.peakMc, expected[idx].peak);
    assert.equal(item.recordStatus, 'ILLUSTRATIVE');
    assert.equal(item.isIllustrative, true);
    assert.ok(
      item.logoUrl.includes('width=128&height=128'),
      `${item.ticker} thumbnail must request 128x128`
    );
  });

  const mounted = await mount(
    React.createElement(
      'table',
      null,
      React.createElement('tbody', null, React.createElement(PipelinePreviewRows))
    )
  );
  try {
    const imgs = mounted.container.querySelectorAll('img');
    assert.equal(imgs.length, 4, 'PipelinePreviewRows must render all 4 logos');
    imgs.forEach((img, idx) => {
      assert.equal(
        img.getAttribute('loading'),
        'eager',
        `Illustrative Ledger row ${idx + 1} logo must load eagerly`
      );
    });
  } finally {
    await mounted.unmount();
  }
});

test('Phase 5 Stage 2A [4/5]: CaCopyLine preserves >=24px desktop target class and polite feedback', async () => {
  const mounted = await mount(
    React.createElement(CaCopyLine, {
      address: '0xD7057e7C56B9C2d5f0a3E639D07610db31C949c8',
      label: 'LITY Protocol',
    })
  );
  try {
    const btn = mounted.container.querySelector('[data-testid="ledger-copy-ca"]');
    assert.ok(btn, 'COPY button must render');
    const cls = btn.className || '';
    assert.ok(cls.includes('min-h-[32px]'), 'Mobile copy button must remain >=32px');
    assert.ok(cls.includes('md:min-h-[26px]'), 'Desktop copy button must enforce >=24px min-height');
    assert.equal(btn.getAttribute('aria-label'), 'Copy LITY Protocol contract address');
    const live = mounted.container.querySelector('[role="status"]');
    assert.ok(live, 'Polite live region must remain present');
    assert.equal(live.getAttribute('aria-live'), 'polite');
  } finally {
    await mounted.unmount();
  }
});

test('Phase 5 Stage 2A [5/5]: Footer and PublicHeader disable prefetch on /dashboard links', () => {
  const footerSrc = fs.readFileSync(path.join(ROOT, 'src', 'components', 'Footer.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(
    path.join(ROOT, 'src', 'components', 'PublicHeader.tsx'),
    'utf8'
  );

  assert.match(footerSrc, /<Link\s+href="\/dashboard"\s+prefetch=\{false\}/);
  assert.match(headerSrc, /<Link[\s\S]*?href="\/dashboard"[\s\S]*?prefetch=\{false\}/);
});
