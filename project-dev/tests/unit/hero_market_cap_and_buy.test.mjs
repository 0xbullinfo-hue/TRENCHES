import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { act } from 'react';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3009/');
globalThis.self = globalThis;

const ReactDOMClient = await import('react-dom/client');
const { AppRouterContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
);
const { HeroTerminal } = await import('../../src/components/HeroTerminal.tsx');
const { TokenContractBar } = await import('../../src/components/TokenContractBar.tsx');
const { HowToBuySection } = await import('../../src/components/landing/HowToBuySection.tsx');
const {
  HeroMarketCapBadge,
  formatHeroMarketCapUsd,
  getMarketCapBadgeLabel,
  reduceMarketCapSnapshot,
} = await import('../../src/components/HeroMarketCapBadge.tsx');
const { handleTokenMarketCapGet } = await import(
  '../../src/server/token-market-cap.ts'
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
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root;
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(React.createElement(AppRouterContext.Provider, { value: mockRouter }, element));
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
      if (typeof container.remove === 'function') container.remove();
    },
  };
}

test('Hero Market Cap API [1/5]: Returns PENDING_LAUNCH without leaking ticker, CA, secrets, or zero mcap when unset', async () => {
  const res = await handleTokenMarketCapGet({
    getLaunchState: () => ({
      isContractLive: false,
      isBuyLive: false,
      displayCa: 'UNPUBLISHED — EXP01 LAUNCH PENDING',
      shortCa: null,
      pumpFunUrl: null,
      dexScreenerUrl: null,
      solscanUrl: null,
      statusLabel: 'EXP01 // LAUNCHING',
      statusDescription: 'Pending',
    }),
    getMint: () => '',
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.status, 'PENDING_LAUNCH');
  assert.equal(res.body.marketCapUsd, null);
  assert.equal(res.body.updatedAt, null);
  const raw = JSON.stringify(res.body);
  assert.equal(raw.includes('$H42'), false);
  assert.equal(raw.includes('$GGOAT'), false);
  assert.equal(raw.includes('EM9M8Rax'), false);
});

test('Hero Market Cap API [2/4]: Returns LIVE, STALE, and fail-closed UNAVAILABLE when mint is configured', async () => {
  const liveLaunch = () => ({
    isContractLive: true,
    isBuyLive: true,
    displayCa: 'So11111111111111111111111111111111111111112',
    shortCa: 'So1111...111112',
    pumpFunUrl: 'https://pump.fun/coin/So11111111111111111111111111111111111111112',
    statusLabel: 'EXP01 LIVE',
    statusDescription: 'Verified',
  });
  const mintGetter = () => 'So11111111111111111111111111111111111111112';

  const liveRes = await handleTokenMarketCapGet({
    getLaunchState: liveLaunch,
    getMint: mintGetter,
    fetchMarketData: async () => ({
      chain: 'SOL',
      contractAddress: mintGetter(),
      price: 0.001,
      marketCap: 250000,
      volume24h: 12000,
      priceChange24h: 5,
      liquidity: 45000,
      imageUrl: null,
      status: 'LIVE',
      provider: 'DEXSCREENER',
      originProvider: 'DEXSCREENER',
      fetchedAt: '2026-12-27T18:00:00.000Z',
    }),
  });
  assert.equal(liveRes.status, 200);
  assert.equal(liveRes.body.status, 'LIVE');
  assert.equal(liveRes.body.marketCapUsd, 250000);

  // Provider error or null marketCap must NEVER coerce to 0
  const errRes = await handleTokenMarketCapGet({
    getLaunchState: liveLaunch,
    getMint: mintGetter,
    fetchMarketData: async () => {
      throw new Error('Upstream down');
    },
  });
  assert.equal(errRes.status, 503);
  assert.equal(errRes.body.ok, false);
  assert.equal(errRes.body.status, 'UNAVAILABLE');
  assert.equal(errRes.body.marketCapUsd, null);

  const nullMcapRes = await handleTokenMarketCapGet({
    getLaunchState: liveLaunch,
    getMint: mintGetter,
    fetchMarketData: async () => ({
      chain: 'SOL',
      contractAddress: mintGetter(),
      price: 0.001,
      marketCap: null,
      volume24h: null,
      priceChange24h: null,
      liquidity: null,
      imageUrl: null,
      status: 'STALE',
      provider: 'CACHE',
      originProvider: 'COINSTATS',
      fetchedAt: '2026-12-27T17:50:00.000Z',
    }),
  });
  assert.equal(nullMcapRes.status, 503);
  assert.equal(nullMcapRes.body.status, 'UNAVAILABLE');
  assert.equal(nullMcapRes.body.marketCapUsd, null);
});

test('HeroMarketCapBadge [3/4]: Handles PENDING_LAUNCH, LOADING, LIVE, STALE, and UNAVAILABLE without $0 fabrication', async () => {
  assert.equal(formatHeroMarketCapUsd(null), null);
  assert.equal(formatHeroMarketCapUsd(0), null);
  assert.equal(formatHeroMarketCapUsd(125400), '$125.4K');
  assert.equal(formatHeroMarketCapUsd(1850000), '$1.85M');

  const afterLive = reduceMarketCapSnapshot(
    { phase: 'LOADING', marketCapUsd: null, lastUpdatedAt: null },
    {
      ok: true,
      status: 'LIVE',
      marketCapUsd: 125400,
      updatedAt: '2026-12-27T18:15:00.000Z',
      provider: 'DEXSCREENER',
    },
    true
  );
  assert.equal(getMarketCapBadgeLabel(afterLive), 'TOKEN MARKET CAP · $125.4K · UPDATED 18:15 UTC');

  const afterStale = reduceMarketCapSnapshot(
    afterLive,
    {
      ok: true,
      status: 'STALE',
      marketCapUsd: 125400,
      updatedAt: '2026-12-27T18:15:00.000Z',
      provider: 'DEXSCREENER',
    },
    true
  );
  assert.equal(
    getMarketCapBadgeLabel(afterStale),
    'TOKEN MARKET CAP · $125.4K · STALE · 18:15 UTC'
  );

  const afterErr = reduceMarketCapSnapshot(afterLive, null, false);
  assert.equal(afterErr.marketCapUsd, null);
  assert.equal(
    getMarketCapBadgeLabel(afterErr),
    'TOKEN MARKET CAP · UNAVAILABLE · LAST 18:15 UTC'
  );
  assert.equal(getMarketCapBadgeLabel(afterErr).includes('$0'), false);

  // Live component activation test with injected mock fetch
  const liveBadge = await mount(
    React.createElement(HeroMarketCapBadge, {
      launchState: {
        isContractLive: true,
        isBuyLive: true,
        displayCa: 'So11111111111111111111111111111111111111112',
        shortCa: 'So1111...111112',
        pumpFunUrl: 'https://pump.fun/coin/So11111111111111111111111111111111111111112',
        statusLabel: 'EXP01 LIVE',
        statusDescription: 'Verified',
      },
      refreshIntervalMs: 60_000,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            ok: true,
            status: 'LIVE',
            marketCapUsd: 420000,
            updatedAt: '2026-12-27T19:00:00.000Z',
            provider: 'DEXSCREENER',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        ),
    })
  );
  try {
    assert.ok(
      liveBadge.container.textContent?.includes('TOKEN MARKET CAP · $420.0K · UPDATED 19:00 UTC')
    );
  } finally {
    await liveBadge.unmount();
  }
});

test('HeroTerminal [4/5]: Renders live $GGOAT Buy CTA, CA display, copy button, and DEX Screener / Solscan links', async () => {
  const OFFICIAL_CA = '4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        ok: true,
        status: 'LIVE',
        marketCapUsd: 250000,
        updatedAt: '2026-12-29T00:45:00.000Z',
        provider: 'DEXSCREENER',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  const mounted = await mount(React.createElement(HeroTerminal));
  try {
    const heroAboveFold = mounted.container.querySelector('[data-testid="hero-above-fold"]');
    assert.ok(heroAboveFold, 'Hero container must exist');

    const badge = heroAboveFold.querySelector('[data-testid="hero-market-cap-badge"]');
    const followX = heroAboveFold.querySelector('a[href="https://x.com/TrenchLabsHQ"]');
    const meetGreg = heroAboveFold.querySelector('a[href="/#about"]');
    const buyToken = heroAboveFold.querySelector('[data-testid="hero-buy-token"]');
    const caBar = heroAboveFold.querySelector('[data-testid="token-contract-bar-hero"]');
    const caVal = heroAboveFold.querySelector('[data-testid="token-ca-value-hero"]');
    const dexLink = heroAboveFold.querySelector('[data-testid="token-dexscreener-link-hero"]');
    const solscanLink = heroAboveFold.querySelector('[data-testid="token-solscan-link-hero"]');

    assert.ok(badge, 'Market cap badge must render in hero');
    assert.ok(followX, 'Follow X link must remain active');
    assert.ok(meetGreg, 'Meet Greg link must remain active');
    assert.ok(buyToken, 'Buy $GGOAT CTA must render');

    assert.equal(buyToken.tagName, 'A');
    assert.equal(buyToken.getAttribute('href'), `https://pump.fun/coin/${OFFICIAL_CA}`);
    assert.ok(buyToken.textContent?.includes('Buy $GGOAT'));
    assert.ok(
      String(buyToken.getAttribute('class') || '').includes('bg-[#142015]'),
      'Buy $GGOAT must match footer #142015 green treatment'
    );

    const ctaChildren = (meetGreg.parentNode?.childNodes ?? []).filter((n) => n.nodeType === 1);
    const meetIdx = ctaChildren.indexOf(meetGreg);
    const buyIdx = ctaChildren.indexOf(buyToken);
    assert.ok(meetIdx >= 0 && buyIdx === meetIdx + 1, 'Buy $GGOAT must appear directly beside Meet Greg');

    assert.ok(caBar && caBar.textContent?.includes('GGOAT CONTRACT ADDRESS'));
    assert.equal(caVal?.textContent?.trim(), OFFICIAL_CA);
    assert.equal(dexLink?.getAttribute('href'), `https://dexscreener.com/solana/${OFFICIAL_CA}`);
    assert.equal(solscanLink?.getAttribute('href'), `https://solscan.io/token/${OFFICIAL_CA}`);

    const heroText = heroAboveFold.textContent || '';
    assert.equal(heroText.includes('$H42'), false);
    assert.equal(heroText.includes('EM9M8Rax'), false);
  } finally {
    await mounted.unmount();
    globalThis.fetch = origFetch;
  }
});

test('TokenContractBar & HowToBuySection [5/5]: Copies exact CA, handles clipboard failure gracefully, and renders Buy Section parity', async () => {
  const OFFICIAL_CA = '4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump';
  let copiedValue = '';
  const okBar = await mount(
    React.createElement(TokenContractBar, {
      variant: 'hero',
      clipboardWrite: async (text) => {
        copiedValue = text;
      },
    })
  );
  try {
    const copyBtn = okBar.container.querySelector('[data-testid="copy-ca-button-hero"]');
    assert.ok(copyBtn);
    await act(async () => {
      copyBtn.click();
    });
    assert.equal(copiedValue, OFFICIAL_CA);
    assert.ok(copyBtn.textContent?.includes('COPIED'));
  } finally {
    await okBar.unmount();
  }

  const errBar = await mount(
    React.createElement(TokenContractBar, {
      variant: 'buy',
      clipboardWrite: async () => {
        throw new Error('Clipboard denied');
      },
    })
  );
  try {
    const copyBtn = errBar.container.querySelector('[data-testid="copy-ca-button-buy"]');
    assert.ok(copyBtn);
    await act(async () => {
      copyBtn.click();
    });
    assert.ok(errBar.container.querySelector('[data-testid="copy-ca-error-buy"]'));
  } finally {
    await errBar.unmount();
  }

  const buySection = await mount(React.createElement(HowToBuySection));
  try {
    const buyCta = buySection.container.querySelector('[data-testid="buy-section-pump-cta"]');
    const caVal = buySection.container.querySelector('[data-testid="token-ca-value-buy"]');
    const dexLink = buySection.container.querySelector('[data-testid="token-dexscreener-link-buy"]');
    const solscanLink = buySection.container.querySelector('[data-testid="token-solscan-link-buy"]');
    assert.equal(caVal?.textContent?.trim(), OFFICIAL_CA);
    assert.equal(buyCta?.getAttribute('href'), `https://pump.fun/coin/${OFFICIAL_CA}`);
    assert.ok(buyCta?.textContent?.includes('Buy $GGOAT'));
    assert.equal(dexLink?.getAttribute('href'), `https://dexscreener.com/solana/${OFFICIAL_CA}`);
    assert.equal(solscanLink?.getAttribute('href'), `https://solscan.io/token/${OFFICIAL_CA}`);
  } finally {
    await buySection.unmount();
  }
});
