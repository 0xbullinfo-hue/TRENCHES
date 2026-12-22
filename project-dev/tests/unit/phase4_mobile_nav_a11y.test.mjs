import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3008/');
globalThis.self = globalThis;
if (typeof dom.document.getElementById !== 'function') {
  dom.document.getElementById = (id) => dom.document.body.querySelector(`#${id}`);
}
if (typeof dom.window.matchMedia !== 'function') {
  dom.window.matchMedia = () => ({
    matches: false,
    media: '',
    addEventListener() {},
    removeEventListener() {},
  });
}

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');

const { ILLUSTRATIVE_PIPELINE_EXAMPLES } = await import(
  '../../src/lib/ledger/illustrative-preview.ts'
);
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { PublicHeader } = await import('../../src/components/PublicHeader.tsx');
const { PipelinePreviewCards } = await import('../../src/components/ledger/PipelinePreviewCards.tsx');
const { LedgerHeaderStatus } = await import('../../src/components/ledger/LedgerHeaderStatus.tsx');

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

const mockGenesis = {
  wallet: null,
  connected: false,
  shortAddress: '',
  tier: 'free',
  membershipTier: 'free',
  balanceRaw: '0',
  balanceFormatted: '0',
  isAdmin: false,
  connectWallet: async () => {},
  disconnectDemoOrWallet: async () => {},
};

test('Phase 4 [1/4]: PublicHeader exposes modal dialog semantics, aria-controls, aria-current, inert background, Escape close and scroll lock', async () => {
  const wrapper = dom.document.createElement('div');
  const bgMain = dom.document.createElement('main');
  bgMain.setAttribute('id', 'main-content');
  const headerMount = dom.document.createElement('div');
  wrapper.appendChild(headerMount);
  wrapper.appendChild(bgMain);
  dom.document.body.appendChild(wrapper);

  let root;
  await act(async () => {
    root = createRoot(wrapper);
    root.render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(
          GenesisContext.Provider,
          { value: mockGenesis },
          React.createElement(PublicHeader)
        ),
        React.createElement('main', { id: 'main-content' }, 'Main content')
      )
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });

  try {
    const toggle = wrapper.querySelector('button[aria-controls="mobile-navigation-drawer"]');
    assert.ok(toggle, 'Mobile toggle references drawer via aria-controls');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.getAttribute('aria-haspopup'), 'dialog');
    assert.equal(wrapper.querySelector('#mobile-navigation-drawer'), null);

    // Desktop nav marks HOME as active location on '/'
    const desktopNav = wrapper.querySelector('nav[aria-label="Public Navigation"]');
    assert.ok(desktopNav);
    const homeLink = desktopNav.querySelector('a[href="/#hero-section"]');
    assert.equal(homeLink.getAttribute('aria-current'), 'location');
    const perfLink = desktopNav.querySelector('a[href="/ledger"]');
    assert.equal(perfLink.getAttribute('aria-current'), null);

    // Open mobile drawer
    await click(toggle);

    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    const drawer = wrapper.querySelector('#mobile-navigation-drawer');
    assert.ok(drawer, 'Mobile drawer renders with modal dialog semantics');
    assert.equal(drawer.getAttribute('role'), 'dialog');
    assert.equal(drawer.getAttribute('aria-modal'), 'true');
    assert.equal(drawer.getAttribute('aria-label'), 'Mobile Navigation');
    const innerNav = drawer.querySelector('nav[aria-label="Mobile Navigation"]');
    assert.ok(innerNav, 'Modal dialog wraps semantic navigation landmark');
    assert.equal(dom.document.body.style.overflow, 'hidden', 'Background scroll locked while open');

    const mainEl = wrapper.querySelector('#main-content');
    assert.equal(mainEl.hasAttribute('inert'), true, 'Background main is inert while drawer is open');
    assert.equal(
      mainEl.getAttribute('aria-hidden'),
      'true',
      'Background main is hidden from AT while drawer is open'
    );

    const mobileHome = drawer.querySelector('a[href="/#hero-section"]');
    assert.equal(mobileHome.getAttribute('aria-current'), 'location');

    // Escape closes mobile drawer, unlocks body scroll, and restores background main
    await act(async () => {
      dom.window.dispatchEvent(
        Object.assign(new dom.Event('keydown', { bubbles: true }), { key: 'Escape' })
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });

    assert.equal(wrapper.querySelector('#mobile-navigation-drawer'), null);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(dom.document.body.style.overflow || '', '');
    assert.equal(mainEl.hasAttribute('inert'), false, 'Background main inert cleared on close');
    assert.equal(mainEl.getAttribute('aria-hidden'), null, 'Background aria-hidden cleared on close');
  } finally {
    await act(async () => {
      root.unmount();
    });
    if (wrapper.parentNode) wrapper.parentNode.removeChild(wrapper);
  }
});

test('Phase 4 [2/4]: PublicLayout provides skip-to-main-content link targeting #main-content', () => {
  const layoutSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/app/(public)/layout.tsx'),
    'utf8'
  );
  assert.ok(layoutSrc.includes('href="#main-content"'));
  assert.ok(layoutSrc.includes('Skip to main content'));
  assert.ok(layoutSrc.includes('<main id="main-content"'));
});

test('Phase 4 [3/4]: PipelinePreviewCards announces clipboard copy feedback via aria-live status region', async () => {
  const writes = [];
  Object.defineProperty(globalThis, 'navigator', {
    value: { clipboard: { writeText: async (v) => writes.push(v) } },
    configurable: true,
    writable: true,
  });

  const view = await mount(React.createElement(PipelinePreviewCards));
  try {
    const first = ILLUSTRATIVE_PIPELINE_EXAMPLES[0];
    const firstCard = view.container.querySelector(
      `[data-testid="illustrative-pipeline-card-${first.id}"]`
    );
    assert.ok(firstCard);
    const copyBtn = firstCard.querySelector(
      `button[aria-label="Copy ${first.name} contract address"]`
    );
    assert.ok(copyBtn);

    await click(copyBtn);

    assert.equal(writes.length, 1);
    assert.ok(firstCard.textContent.includes('COPIED'));
    const live = firstCard.querySelector('[role="status"]');
    assert.ok(live);
    assert.equal(live.getAttribute('aria-live'), 'polite');
    assert.equal(live.textContent.trim(), 'Contract address copied');
  } finally {
    await view.unmount();
  }
});

test('Phase 4 [4/4]: LedgerHeaderStatus closes methodology panel on Escape', async () => {
  const view = await mount(
    React.createElement(LedgerHeaderStatus, {
      resolvedTotal: 0,
      illustrativeCount: 4,
      lastUpdatedLabel: null,
    })
  );
  try {
    const toggle = view.container.querySelector('[data-testid="ledger-methodology-toggle"]');
    await click(toggle);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(view.container.querySelector('[data-testid="ledger-methodology-explainer"]'));

    await act(async () => {
      dom.window.dispatchEvent(
        Object.assign(new dom.Event('keydown', { bubbles: true }), { key: 'Escape' })
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 15));
    });
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(view.container.querySelector('[data-testid="ledger-methodology-explainer"]'), null);
  } finally {
    await view.unmount();
  }
});
