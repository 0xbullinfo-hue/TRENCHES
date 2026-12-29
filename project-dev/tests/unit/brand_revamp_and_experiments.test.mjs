import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { installDomShim } from './helpers/dom-shim.mjs';

installDomShim();
globalThis.self = globalThis;

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = React;

const ROOT = process.cwd();

const {
  getTokenLaunchState,
  isValidContractAddress,
  isValidPumpFunUrl,
  PRE_LAUNCH,
  POST_LAUNCH,
  tokenConfig,
} = await import('../../src/lib/config/token.ts');
const {
  getAllExperiments,
  getExperimentBySlug,
  summarizeExperimentProgress,
  TOTAL_EXPERIMENT_SLOTS,
} = await import('../../src/lib/experiments/data.ts');
const { resolveExperiments } = await import('../../src/lib/experiments/resolve.ts');
const { EXPERIMENT_EPISODES } = await import('../../src/lib/experiments/comics.ts');
const { AppRouterContext, SearchParamsContext } = await import(
  'next/dist/shared/lib/app-router-context.shared-runtime.js'
).then(async (m) => {
  const hooks = await import('next/dist/shared/lib/hooks-client-context.shared-runtime.js');
  return { AppRouterContext: m.AppRouterContext, SearchParamsContext: hooks.SearchParamsContext };
});
const { HeroTerminal } = await import('../../src/components/HeroTerminal.tsx');
const { Footer } = await import('../../src/components/Footer.tsx');
const { ExperimentsDirectoryClient } = await import(
  '../../src/components/experiments/ExperimentsDirectoryClient.tsx'
);
const { isPublicUpdateSurface } = await import(
  '../../src/components/pwa/ServiceWorkerRegistrar.tsx'
);

async function mount(element) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let root;
  const wrapped = React.createElement(
    AppRouterContext.Provider,
    {
      value: {
        back: () => {},
        forward: () => {},
        refresh: () => {},
        push: () => {},
        replace: () => {},
        prefetch: async () => {},
      },
    },
    React.createElement(
      SearchParamsContext.Provider,
      { value: new URLSearchParams() },
      element
    )
  );
  await act(async () => {
    root = ReactDOMClient.createRoot(container);
    root.render(wrapped);
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root?.unmount();
      });
      if (container.parentNode) {
        container.parentNode.removeChild(container);
      }
    },
  };
}

test('Brand Revamp [1/6]: tokenConfig exposes verified $GGOAT CA and fails closed when contractAddress or pumpFunUrl is missing or fake', () => {
  assert.equal(tokenConfig.ticker, '$GGOAT');
  assert.equal(tokenConfig.chain, 'Solana');
  assert.equal(tokenConfig.contractAddress, '4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump');
  assert.equal(
    tokenConfig.pumpFunUrl,
    'https://pump.fun/coin/4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump'
  );
  assert.equal(
    tokenConfig.dexScreenerUrl,
    'https://dexscreener.com/solana/4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump'
  );
  assert.equal(
    tokenConfig.solscanUrl,
    'https://solscan.io/token/4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump'
  );

  assert.equal(isValidContractAddress(''), false);
  assert.equal(isValidContractAddress('[PASTE_REAL_CA_HERE]'), false);
  assert.equal(isValidContractAddress('7xTrenchGGOAT...pump'), false);
  assert.equal(
    isValidContractAddress('DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'),
    true
  );

  assert.equal(isValidPumpFunUrl(''), false);
  assert.equal(isValidPumpFunUrl('https://evil.example/coin/123'), false);
  assert.equal(
    isValidPumpFunUrl('https://pump.fun/coin/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'),
    true
  );

  const emptyState = getTokenLaunchState({
    ticker: '',
    name: 'Greg the Grinding Goat',
    chain: 'Solana',
    contractAddress: '',
    pumpFunUrl: '',
  });
  assert.equal(emptyState.isContractLive, false);
  assert.equal(emptyState.isBuyLive, false);
  assert.equal(emptyState.pumpFunUrl, null);
  assert.equal(emptyState.displayCa.includes('UNPUBLISHED'), true);

  const validState = getTokenLaunchState({
    ticker: '$SOLTEST',
    name: 'Greg the Grinding Goat',
    chain: 'Solana',
    contractAddress: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
    pumpFunUrl: 'https://pump.fun/coin/DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  });
  assert.equal(validState.isContractLive, true);
  assert.equal(validState.isBuyLive, true);
});

test('Brand Revamp [2/6]: 50-experiment data source renders all 50 slots honestly and resolves slugs', () => {
  assert.equal(TOTAL_EXPERIMENT_SLOTS, 50);
  const all = getAllExperiments();
  assert.equal(all.length, 50);
  assert.equal(all[0].code, 'EXP01');
  assert.equal(all[49].code, 'EXP50');
  assert.equal(new Set(all.map((e) => e.slug)).size, 50);

  const exp01 = getExperimentBySlug('exp01');
  const exp50 = getExperimentBySlug('EXP50');
  assert.ok(exp01);
  assert.ok(exp50);
  assert.equal(exp50.status, 'LOCKED');
  assert.equal(getExperimentBySlug('exp999'), null);

  const progress = summarizeExperimentProgress(all);
  assert.equal(progress.total, 50);
  assert.equal(progress.live + progress.inProgress + progress.sealed + progress.locked, 50);
  assert.equal(progress.locked, 49);
  assert.equal(progress.sealed, 0);
});

test('Brand Revamp [3/6]: HeroTerminal and Footer enforce fail-closed CTAs, preserve CA Analyst, and omit fake claims', async () => {
  const hero = await mount(React.createElement(HeroTerminal));
  try {
    const heroText = hero.container.textContent || '';
  // Public hero displays verified $GGOAT CA & Buy CTA while keeping PRE_LAUNCH wallet-free
  if (!POST_LAUNCH) {
    assert.ok(heroText.includes('$GGOAT'), 'Hero must display verified $GGOAT Buy CTA');
    assert.ok(heroText.includes('GGOAT CONTRACT ADDRESS'), 'Hero must label the official GGOAT contract address');
    assert.ok(heroText.includes('4P3tPhdyTAVv1KJHiK3CyUxJkE2VRcQK1wny1gY5pump'), 'Hero must display full verified $GGOAT CA');
    assert.ok(!heroText.includes('EXP01 SEALED'), 'Hero must not render removed top badge tag');
    assert.ok(heroText.includes('GRINDING GOAT OF ALL TIME'));
    assert.ok(heroText.includes("Greg doesn't ape. He checks the rock. Then he climbs."));
    assert.ok(
      heroText.includes(
        'TrenchLabs is Greg, the Herd, and 50 experiments worth climbing for. Different adventures, one direction: up the rock. Every hodler forms the herd.'
      )
    );
    assert.ok(heroText.includes('Follow X'));
    assert.ok(heroText.includes('Meet Greg'));
    assert.ok(!heroText.includes('2% MAX DEV'));
    assert.ok(!heroText.includes('0 BUNDLE'));
    assert.ok(!heroText.includes('50 EXPERIMENTS'));
  } else {
    assert.ok(heroText.includes('$GGOAT'), 'Hero must show $GGOAT in POST_LAUNCH');
    const copyBtn = hero.container.querySelector('[data-testid="hero-copy-ca"]');
    const buyBtn = hero.container.querySelector('[data-testid="hero-buy-pump"]');
    assert.ok(copyBtn?.hasAttribute('disabled'), 'Copy CA must be disabled until real CA is configured');
    assert.ok(
      buyBtn?.hasAttribute('disabled') || buyBtn?.getAttribute('aria-disabled') === 'true',
      'Buy on Pump.fun must be disabled until real launch URL is configured'
    );
  }
  assert.ok(!heroText.includes('1,337'), 'Hero must never show fake holder counts');
  assert.ok(!heroText.includes('LIQUIDITY BURNED'), 'Hero must never claim unverified liquidity burn');
  assert.ok(!heroText.includes('7xTrenchGGOAT'), 'Hero must never display fake CA');
  assert.ok(
    hero.container.querySelector('[data-testid="hero-above-fold"]') &&
      hero.container.querySelector('#check-the-rock') &&
      !hero.container
        .querySelector('[data-testid="hero-above-fold"]')
        ?.contains(hero.container.querySelector('#check-the-rock')),
    'HeroTerminal must isolate the enlarged first-screen hero from the below-the-fold #check-the-rock scanner'
  );
  assert.ok(
    hero.container.querySelector('input') || heroText.includes('CONTRACT ADDRESS'),
    'HeroTerminal must retain the embedded Public CA Analyst card'
  );
  } finally {
    await hero.unmount();
  }

  const footer = await mount(React.createElement(Footer));
  try {
    const footerText = footer.container.textContent || '';
    const hrefs = Array.from(footer.container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href')
    );
    assert.ok(hrefs.includes('https://x.com/TrenchLabsHQ'));
    assert.ok(hrefs.includes('https://t.me/TrenchLabsHQ'));
    assert.ok(hrefs.includes('https://www.trenchlabshq.xyz'));
    assert.ok(hrefs.includes('/experiments'));
    assert.ok(hrefs.includes('/scanner'));
    assert.ok(!/incubator/i.test(footerText), 'Public footer must remove Incubator branding');
    assert.ok(!/performance ledger/i.test(footerText), 'Public footer must replace Performance Ledger with Experiments');
  } finally {
    await footer.unmount();
  }
});

test('Brand Revamp [4/6]: ExperimentsDirectoryClient renders Live, Sealed, and 49 Locked slots cleanly', async () => {
  const experiments = resolveExperiments(getAllExperiments(), [], EXPERIMENT_EPISODES);
  const progress = summarizeExperimentProgress(experiments);
  const mounted = await mount(
    React.createElement(ExperimentsDirectoryClient, { experiments, progress })
  );
  try {
    const text = mounted.container.textContent || '';
    assert.ok(text.includes('Live experiments'), 'Must render Live experiments section heading');
    assert.ok(text.includes('Sealed experiments'), 'Must render Sealed experiments section heading');
    assert.ok(text.includes('Locked slots'), 'Must render Locked slots section heading');

    const exp01Card = mounted.container.querySelector('[data-testid="experiment-card-exp01"]');
    assert.ok(exp01Card, 'Must render EXP01 card');
    assert.ok((exp01Card.textContent || '').includes('LIVE'), 'EXP01 must show LIVE badge once verified contract is deployed');

    assert.ok(
      text.includes('Nothing sealed yet. Every closed experiment — win or loss — stays here forever.'),
      'Must render Sealed empty state copy'
    );

    const lockedLinks = Array.from(mounted.container.querySelectorAll('a')).filter((a) =>
      (a.getAttribute('data-testid') || '').startsWith('locked-slot-')
    );
    assert.equal(lockedLinks.length, 49, 'Must render 49 locked slot links');
    assert.equal(mounted.container.querySelectorAll('article').length, 1, 'Locked slots must not be <article> elements');

    assert.equal(text.includes('$H42'), false, 'Experiments directory must never leak legacy $H42');
  } finally {
    await mounted.unmount();
  }
});

test('Brand Revamp [5/6]: Public navigation & landing files enforce PRE_LAUNCH meme-first separation with zero wallet/dashboard links', () => {
  assert.equal(PRE_LAUNCH, true);
  assert.equal(POST_LAUNCH, false);

  const headerSrc = fs.readFileSync(path.join(ROOT, 'src/components/PublicHeader.tsx'), 'utf8');
  const pageSrc = fs.readFileSync(path.join(ROOT, 'src/app/(public)/page.tsx'), 'utf8');
  const ledgerPageSrc = fs.readFileSync(path.join(ROOT, 'src/app/(public)/ledger/page.tsx'), 'utf8');

  assert.ok(!/pipeline-section|INCUBATOR|\/ledger|PERFORMANCE/i.test(headerSrc), 'PublicHeader must remove Incubator & Performance links');
  assert.ok(headerSrc.includes('Join the Herd'), 'PublicHeader must render Join the Herd CTA in PRE_LAUNCH');
  for (const href of ['/#about', '/#the-rock', '/experiments', '/#roadmap', '/#faq']) {
    assert.ok(headerSrc.includes(`href="${href}"`), `PublicHeader must link to ${href}`);
  }

  assert.ok(!pageSrc.includes('PipelineGrid'), 'Landing page must remove PipelineGrid (Incubator)');
  assert.ok(!pageSrc.includes('TierSection'), 'Landing page must remove TierSection (Membership)');
  assert.ok(!pageSrc.includes('PerformanceTrustSection'), 'Landing page must remove PerformanceTrustSection');
  assert.ok(ledgerPageSrc.includes("redirect('/experiments')"), '/ledger public route cleanly redirects to /experiments');
});

test('Brand Revamp [6/6]: Global cream tokens, typography fonts, metadata, and SW allowlist stay synchronized', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/app/globals.css'), 'utf8');
  const layout = fs.readFileSync(path.join(ROOT, 'src/app/layout.tsx'), 'utf8');
  const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');

  for (const token of [
    '--color-cream: #F7F0D9',
    '--color-trench-green: #142015',
    '--color-accent-orange: #E67E22',
    '--color-card: #FFFDF2',
    '--color-ink: #142015',
    '.heading-display',
    '.heading-section',
  ]) {
    assert.ok(css.includes(token), `globals.css must declare ${token}`);
  }

  assert.ok(
    layout.includes('Luckiest_Guy') &&
      layout.includes('Titan_One') &&
      layout.includes('Permanent_Marker') &&
      layout.includes('Space_Grotesk'),
    'layout.tsx must load Luckiest_Guy, Titan_One, Permanent_Marker, and Space_Grotesk fonts'
  );
  assert.ok(!layout.includes('Anton') && !layout.includes('Oswald'), 'layout.tsx must remove Anton and Oswald fonts');
  assert.ok(layout.includes('Greg the Grinding Goat'));
  assert.ok(!layout.includes('7xTrenchGGOAT'));

  assert.equal(isPublicUpdateSurface('/experiments'), true);
  assert.equal(isPublicUpdateSurface('/experiments/exp01'), true);
  assert.ok(sw.includes('/images/brand/panels/01-grind.webp'));
  assert.ok(sw.includes('/images/brand/stickers/08-position.webp'));
  assert.ok(sw.includes('/images/brand/stickers/32-one-herd.webp'));

  const stickerSection = fs.readFileSync(
    path.join(ROOT, 'src/components/landing/StickerWallSection.tsx'),
    'utf8'
  );
  const stickerPaths = [...stickerSection.matchAll(/imageSrc:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.equal(stickerPaths.length, 32, 'StickerWallSection must expose 32 sticker cards');
  assert.equal(new Set(stickerPaths).size, 32, 'All 32 sticker image paths must be unique');
  for (const relPath of stickerPaths) {
    assert.ok(sw.includes(relPath), `sw.js must allowlist ${relPath}`);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', relPath)), `Asset missing on disk: ${relPath}`);
  }
});
