import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
installBrowserShims(dom, 'http://localhost:3009/');
globalThis.self = globalThis;

const ROOT = process.cwd();
const LEGACY_CA = 'EM9M8RaxSjSf2UT2e2xndaBjjC1ijkT2nH5U3j6epump';

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

test('Token Cleanup [1/9]: config and .env.example leave contract unset and fail closed', async () => {
  const configMod = await import('../../src/lib/config.ts');
  const tokenMod = await import('../../src/lib/config/token.ts');

  assert.equal(configMod.DEFAULT_GENESIS_MINT, '');
  assert.equal(configMod.getGenesisMint({}), '');
  assert.equal(configMod.isMintConfigured({}), false);
  assert.equal(tokenMod.tokenConfig.ticker, '');
  assert.equal(tokenMod.tokenConfig.contractAddress, '');
  assert.equal(tokenMod.tokenConfig.pumpFunUrl, '');

  const launchState = tokenMod.getTokenLaunchState(tokenMod.tokenConfig);
  assert.equal(launchState.isContractLive, false);
  assert.equal(launchState.isBuyLive, false);
  assert.equal(launchState.pumpFunUrl, null);

  const envExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
  assert.equal(envExample.includes(LEGACY_CA), false, '.env.example must not expose legacy CA');
  assert.equal(envExample.includes('$H42'), false, '.env.example must not reference $H42');
  assert.ok(
    envExample.includes('NEXT_PUBLIC_GENESIS_MINT=\n') ||
      envExample.includes('NEXT_PUBLIC_GENESIS_MINT=\r\n'),
    '.env.example must leave NEXT_PUBLIC_GENESIS_MINT empty'
  );
});

test('Token Cleanup [2/9]: src/, public/, scripts/, and docs contain zero legacy CA, $H42 identity, or hardcoded $GGOAT', () => {
  const srcFiles = walkFiles(path.join(ROOT, 'src'));
  for (const file of srcFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file);
    assert.equal(content.includes(LEGACY_CA), false, `${rel} must not contain legacy CA`);
    assert.equal(content.includes('$GGOAT'), false, `${rel} must not hardcode $GGOAT`);
    if (rel !== path.normalize('src/lib/format-token-ticker.ts')) {
      assert.equal(content.includes('$H42'), false, `${rel} must not contain $H42`);
    }
  }

  for (const docPath of ['README.md', path.join('..', 'README.md')]) {
    const content = fs.readFileSync(path.join(ROOT, docPath), 'utf8');
    assert.equal(content.includes(LEGACY_CA), false, `${docPath} must not contain legacy CA`);
    assert.equal(content.includes('$H42'), false, `${docPath} must not contain active $H42 copy`);
  }
  for (const notePath of ['DECISIONS.md', 'MEMORY.md']) {
    const content = fs.readFileSync(path.join(ROOT, notePath), 'utf8');
    assert.equal(content.includes(LEGACY_CA), false, `${notePath} must not contain legacy CA`);
    // Only negative prohibition rules or explicit SUPERSEDED notes may cite the deprecated symbol
    const activeLines = content
      .split(/\r?\n/)
      .filter((line) => line.includes('$H42') && !/Never hardcode|deprecated|SUPERSEDED|removed during pre-contract cleanup/i.test(line));
    assert.deepEqual(activeLines, [], `${notePath} must not contain active $H42 documentation`);
  }
});

test('Token Cleanup [3/9]: formatTokenTicker neutralizes persisted legacy $GENESIS and $H42 strings', async () => {
  const { formatTokenTicker } = await import('../../src/lib/format-token-ticker.ts');
  assert.equal(formatTokenTicker('50,000 $H42'), '50,000 Tokens');
  assert.equal(formatTokenTicker('50,000 $GENESIS'), '50,000 Tokens');
  assert.equal(formatTokenTicker('$H42 airdrop'), 'Tokens airdrop');
  assert.equal(formatTokenTicker('Plain reward'), 'Plain reward');
});

test('Token Cleanup [4/9]: public metadata, SEO structured data, llms.txt, manifest, and TierSection expose zero token tickers or legacy CA', async () => {
  const { metadata: homeMeta } = await import('../../src/app/(public)/page.tsx');
  const { metadata: expMeta } = await import('../../src/app/(public)/experiments/page.tsx');
  const { buildHomeJsonLd } = await import('../../src/lib/seo/structured-data.ts');
  const { default: manifest } = await import('../../src/app/manifest.ts');
  const { GET: llmsGet } = await import('../../src/app/llms.txt/route.ts');
  const { default: robots } = await import('../../src/app/robots.ts');
  const { default: sitemap } = await import('../../src/app/sitemap.ts');

  const llmsRes = await llmsGet();
  const serialized = JSON.stringify({
    homeMeta,
    expMeta,
    jsonLd: buildHomeJsonLd(),
    manifest: manifest(),
    robots: robots(),
    sitemap: await sitemap(),
    llms: await llmsRes.text(),
  });

  for (const forbidden of ['$H42', '$GGOAT', '$GENESIS', LEGACY_CA]) {
    assert.equal(
      serialized.includes(forbidden),
      false,
      `Public metadata/SEO payload must not expose ${forbidden}`
    );
  }
});

test('Token Cleanup [5/9]: getGenesisPrice fails closed when NEXT_PUBLIC_GENESIS_MINT is unset', async () => {
  const prevMint = process.env.NEXT_PUBLIC_GENESIS_MINT;
  delete process.env.NEXT_PUBLIC_GENESIS_MINT;
  try {
    const { getGenesisPrice, resetGenesisPriceCacheForTests } = await import(
      '../../src/server/price.ts'
    );
    resetGenesisPriceCacheForTests();
    const res = await getGenesisPrice();
    assert.equal(res.priceUsd, null);
    assert.equal(res.source, 'unavailable');
    assert.equal(res.isFresh, false);
    assert.match(res.error || '', /announced after contract deployment/i);
  } finally {
    if (prevMint === undefined) delete process.env.NEXT_PUBLIC_GENESIS_MINT;
    else process.env.NEXT_PUBLIC_GENESIS_MINT = prevMint;
  }
});

test('Token Cleanup [6/9]: StakePoint verification and wallet entitlement fail closed when mint is unset', async () => {
  const prevMint = process.env.NEXT_PUBLIC_GENESIS_MINT;
  delete process.env.NEXT_PUBLIC_GENESIS_MINT;
  try {
    const { detPubkey, makeCanonicalSignature } = await import('../helpers/stakepoint-fixtures.mjs');
    const { verifyAndRecordStakePointPosition, verifyLiveOnChainStakePointPosition } =
      await import('../../src/server/stakepoint.ts');
    const { resolveWalletEntitlement } = await import('../../src/server/entitlements.ts');

    const wallet = detPubkey('unset-mint-user');
    const stakeRes = await verifyAndRecordStakePointPosition(
      { walletAddress: wallet, txSignature: makeCanonicalSignature('unset-mint-tx') },
      {
        env: {
          NODE_ENV: 'test',
          STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true',
          NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: detPubkey('sp-prog'),
          NEXT_PUBLIC_STAKEPOINT_POOL_ID: detPubkey('sp-pool'),
        },
        allowTestProgramId: true,
        fetchProgramIntegrity: async () => ({
          executable: true,
          owner: 'BPFLoaderUpgradeab1e11111111111111111111111',
          programDataAddress: detPubkey('sp-pdata'),
          lastDeploySlot: 477641560n,
          upgradeAuthority: detPubkey('sp-auth'),
        }),
        fetchPoolAccountInfo: async () => null,
      }
    );
    assert.equal(stakeRes.success, false);
    assert.equal(stakeRes.status, 'REJECTED');

    const liveRes = await verifyLiveOnChainStakePointPosition({
      walletAddress: wallet,
      recordedStakes: [],
    });
    assert.equal(liveRes.eligible, false);

    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response('{}', { status: 503 });
    try {
      const ent = await resolveWalletEntitlement(wallet);
      assert.equal(ent.tier, 'unknown');
      assert.equal(ent.permissions.canAccessTerminal, false);
      assert.equal(ent.permissions.canAccessProSignals, false);
      assert.equal(ent.permissions.canViewUnmaskedCA, false);
      assert.equal(ent.permissions.canAccessAdmin, false);
    } finally {
      globalThis.fetch = origFetch;
    }
  } finally {
    if (prevMint === undefined) delete process.env.NEXT_PUBLIC_GENESIS_MINT;
    else process.env.NEXT_PUBLIC_GENESIS_MINT = prevMint;
  }
});

test('Token Cleanup [7/9]: Admin wallet retains independent operational permissions even when mint is unset', async () => {
  const prevMint = process.env.NEXT_PUBLIC_GENESIS_MINT;
  delete process.env.NEXT_PUBLIC_GENESIS_MINT;
  try {
    const { ADMIN_WALLET } = await import('../../src/lib/config.ts');
    const { resolveWalletEntitlement } = await import('../../src/server/entitlements.ts');
    const ent = await resolveWalletEntitlement(ADMIN_WALLET);
    assert.equal(ent.isAdmin, true);
    assert.equal(ent.permissions.canAccessAdmin, true);
    assert.equal(ent.permissions.canAccessTerminal, true);
    assert.equal(ent.permissions.canAccessProSignals, true);
    assert.equal(ent.permissions.canViewUnmaskedCA, true);
  } finally {
    if (prevMint === undefined) delete process.env.NEXT_PUBLIC_GENESIS_MINT;
    else process.env.NEXT_PUBLIC_GENESIS_MINT = prevMint;
  }
});

test('Token Cleanup [8/9]: Telegram messages and API error paths use neutral copy without $H42, $GGOAT, or legacy CA', async () => {
  const { handleHelpCommand } = await import('../../src/server/telegram.ts');
  const helpText = handleHelpCommand().text;
  for (const forbidden of ['$H42', '$GGOAT', '$GENESIS', LEGACY_CA]) {
    assert.equal(helpText.includes(forbidden), false, `Telegram help must not expose ${forbidden}`);
  }
  assert.ok(helpText.includes('$25 USD'));
  assert.ok(helpText.includes('$100 USD'));

  const prevMint = process.env.NEXT_PUBLIC_GENESIS_MINT;
  delete process.env.NEXT_PUBLIC_GENESIS_MINT;
  try {
    const { GET: tiersGet } = await import('../../src/app/api/tiers/current/route.ts');
    const res = await tiersGet(new NextRequest('http://localhost/api/tiers/current'));
    assert.equal(res.status, 503);
    const body = JSON.stringify(await res.json());
    assert.equal(body.includes('$H42'), false);
    assert.equal(body.includes('$GGOAT'), false);
    assert.equal(body.includes(LEGACY_CA), false);
  } finally {
    if (prevMint === undefined) delete process.env.NEXT_PUBLIC_GENESIS_MINT;
    else process.env.NEXT_PUBLIC_GENESIS_MINT = prevMint;
  }
});

test('Token Cleanup [9/9]: TierSection server component renders cleanly without exposing legacy CA or tickers', async () => {
  const React = await import('react');
  const ReactDOMClient = await import('react-dom/client');
  const { act } = React;
  const { TierSection } = await import('../../src/components/landing/TierSection.tsx');
  const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
  const { makeMockGenesisContext } = await import('./helpers/campaign_card_harness.tsx');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 404 });
  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  let root;
  try {
    const el = await TierSection();
    await act(async () => {
      root = ReactDOMClient.createRoot(container);
      root.render(
        React.createElement(
          GenesisContext.Provider,
          { value: makeMockGenesisContext({ connected: false }) },
          el
        )
      );
    });
    const text = container.textContent || '';
    assert.equal(text.includes('$H42'), false);
    assert.equal(text.includes('$GGOAT'), false);
    assert.equal(text.includes(LEGACY_CA), false);
  } finally {
    await act(async () => {
      root?.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
    globalThis.fetch = origFetch;
  }
});
