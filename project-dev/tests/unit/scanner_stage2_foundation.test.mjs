import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import bs58 from 'bs58';
import { z } from 'zod';
import { parseServerEnv } from '../../src/lib/env/server.ts';
import { validateScannerInput, MAX_SCAN_INPUT_LENGTH } from '../../src/lib/scanner/input.ts';
import {
  parseFiniteNumber,
  parseNonNegativeNumber,
  parsePositiveNumber,
  parseProviderFlag,
} from '../../src/lib/scanner/schemas.ts';
import { fetchValidatedProviderJson, MAX_UPSTREAM_BODY_BYTES } from '../../src/server/scanner/providers/http.ts';
import { fetchRugCheckReport } from '../../src/server/scanner/providers/rugcheck.ts';
import { fetchGoPlusTokenSecurity } from '../../src/server/scanner/providers/goplus.ts';
import { resolveChainAndMarketPair } from '../../src/server/scanner/pair-resolver.ts';
import {
  createMemoryScannerCacheStore,
  createScannerService,
  DEFAULT_SCANNER_LOCK_WAIT_MS,
  SCANNER_LOCK_TTL_SECONDS,
  scannerCacheKey,
} from '../../src/server/scanner/scan-service.ts';

const SOL_MINT_A = 'So11111111111111111111111111111111111111112';
const SOL_MINT_CASE_DIFF = 'so11111111111111111111111111111111111111112';
const SOL_PAIR = '58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2';
const EVM_MIXED = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const EVM_LOWER = EVM_MIXED.toLowerCase();
const EVM_PAIR = '0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640'.toLowerCase();

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('Stage 2 Unit [1-5]: Solana Base58 case preservation, EVM lowercasing, chain & length validation', () => {
  const solA = validateScannerInput(SOL_MINT_A);
  const solB = validateScannerInput(SOL_MINT_CASE_DIFF);
  assert.equal(solA.ok, true);
  assert.equal(solB.ok, true);
  assert.equal(solA.parsed.kind, 'solana_address');
  assert.equal(solA.parsed.ca, SOL_MINT_A);
  assert.equal(solB.parsed.ca, SOL_MINT_CASE_DIFF);
  assert.notEqual(solA.parsed.ca, solB.parsed.ca, 'Solana case must be preserved');

  const evm = validateScannerInput(`  ${EVM_MIXED}  `, 'eth');
  assert.equal(evm.ok, true);
  assert.equal(evm.parsed.kind, 'evm_address');
  assert.equal(evm.parsed.ca, EVM_LOWER);
  assert.equal(evm.parsed.explicitChain, 'ETHEREUM');

  const bnb = validateScannerInput(EVM_MIXED, 'bnb');
  assert.equal(bnb.ok, true);
  assert.equal(bnb.parsed.explicitChain, 'BSC');

  for (const deferredChain of ['arbitrum', 'polygon', 'avalanche', 'optimism', 'robin', 'tron']) {
    const res = validateScannerInput(EVM_MIXED, deferredChain);
    assert.equal(res.ok, false, `Must reject unsupported chain ${deferredChain}`);
    assert.equal(res.code, 'unsupported_chain');
  }

  const tooLong = validateScannerInput('A'.repeat(MAX_SCAN_INPUT_LENGTH + 1));
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.code, 'invalid_input');

  const evmOnSol = validateScannerInput(EVM_MIXED, 'solana');
  assert.equal(evmOnSol.ok, false);
  assert.equal(evmOnSol.code, 'invalid_input');
});

test('Stage 2 Unit [6-9]: Strict DexScreener HTTPS URL, token vs pair URL, query/fragment stripping & rejection', () => {
  // Valid pair URL with tracking query & fragment
  const pairUrl = validateScannerInput(
    `https://www.dexscreener.com/solana/${SOL_PAIR}?rankBy=trending#details`
  );
  assert.equal(pairUrl.ok, true);
  assert.equal(pairUrl.parsed.kind, 'dexscreener_pair_url');
  assert.equal(pairUrl.parsed.chain, 'SOLANA');
  assert.equal(pairUrl.parsed.pairAddress, SOL_PAIR);
  assert.equal(pairUrl.parsed.sourceUrl, `https://www.dexscreener.com/solana/${SOL_PAIR}`);

  // Explicit token URL form
  const tokenUrl = validateScannerInput(`https://dexscreener.com/base/tokens/${EVM_MIXED}?tab=tx`);
  assert.equal(tokenUrl.ok, true);
  assert.equal(tokenUrl.parsed.kind, 'dexscreener_token_url');
  assert.equal(tokenUrl.parsed.chain, 'BASE');
  assert.equal(tokenUrl.parsed.ca, EVM_LOWER);

  // Rejections: HTTP, arbitrary host, deferred chain URL, javascript/credentials/port, invalid path
  const invalidUrls = [
    `http://dexscreener.com/solana/${SOL_PAIR}`,
    `https://evil.com/solana/${SOL_PAIR}`,
    `https://dexscreener.com.evil.org/solana/${SOL_PAIR}`,
    `https://user:pass@dexscreener.com/solana/${SOL_PAIR}`,
    `https://dexscreener.com:8443/solana/${SOL_PAIR}`,
    `javascript:alert(1)`,
    `https://dexscreener.com/arbitrum/${EVM_LOWER}`,
    `https://dexscreener.com/polygon/${EVM_LOWER}`,
    `https://dexscreener.com/solana/not-a-valid-address`,
    `https://dexscreener.com/solana/a/b/c`,
  ];

  for (const u of invalidUrls) {
    const res = validateScannerInput(u);
    assert.equal(res.ok, false, `URL must fail validation: ${u}`);
  }
});

test('Stage 2 Unit [10-13]: Pair URL resolves baseToken (never passes pairAddress to security), rejects quote matches & unsupported chains, flags multi-chain ambiguity', async () => {
  const pairInput = validateScannerInput(`https://dexscreener.com/solana/${SOL_PAIR}`);
  assert.equal(pairInput.ok, true);

  const requestedUrls = [];
  const resPair = await resolveChainAndMarketPair(pairInput.parsed, {
    fetch: async (url) => {
      requestedUrls.push(String(url));
      return jsonResponse({
        pairs: [
          {
            chainId: 'solana',
            dexId: 'raydium',
            url: `https://dexscreener.com/solana/${SOL_PAIR}`,
            pairAddress: SOL_PAIR,
            baseToken: { address: SOL_MINT_A, name: 'Wrapped SOL', symbol: 'SOL' },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
            priceUsd: '142.5',
            liquidity: { usd: 5000000 },
          },
        ],
      });
    },
  });
  assert.equal(resPair.status, 'resolved');
  assert.equal(resPair.canonicalAddress, SOL_MINT_A, 'Must extract baseToken.address, NOT pairAddress');
  assert.ok(requestedUrls[0].includes(`/latest/dex/pairs/solana/${SOL_PAIR}`));

  // Quote-token-only match must be rejected
  const quoteInput = validateScannerInput(EVM_MIXED);
  assert.equal(quoteInput.ok, true);
  const resQuoteOnly = await resolveChainAndMarketPair(quoteInput.parsed, {
    fetch: async () =>
      jsonResponse({
        pairs: [
          {
            chainId: 'ethereum',
            pairAddress: EVM_PAIR,
            baseToken: { address: '0x1111111111111111111111111111111111111111', symbol: 'OTHER' },
            quoteToken: { address: EVM_MIXED, symbol: 'USDC' },
            priceUsd: '1.0',
            liquidity: { usd: 999999 },
          },
        ],
      }),
  });
  assert.equal(resQuoteOnly.status, 'no_match');

  // Unsupported-chain-only match rejected cleanly
  const resArbitrumOnly = await resolveChainAndMarketPair(quoteInput.parsed, {
    fetch: async () =>
      jsonResponse({
        pairs: [
          {
            chainId: 'arbitrum',
            pairAddress: EVM_PAIR,
            baseToken: { address: EVM_MIXED, symbol: 'ARBTOK' },
            quoteToken: { address: '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', symbol: 'WETH' },
            liquidity: { usd: 50000 },
          },
        ],
      }),
  });
  assert.equal(resArbitrumOnly.status, 'unsupported_chain');

  // Multi-chain EVM ambiguity returns candidates sorted by liquidity desc
  const resAmbig = await resolveChainAndMarketPair(quoteInput.parsed, {
    fetch: async () =>
      jsonResponse({
        pairs: [
          {
            chainId: 'arbitrum',
            pairAddress: '0x0000000000000000000000000000000000000001',
            baseToken: { address: EVM_MIXED, symbol: 'USDC' },
            quoteToken: { address: '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', symbol: 'WETH' },
            liquidity: { usd: 900000 },
          },
          {
            chainId: 'ethereum',
            pairAddress: '0x0000000000000000000000000000000000000002',
            baseToken: { address: EVM_MIXED, symbol: 'USDC' },
            quoteToken: { address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', symbol: 'WETH' },
            liquidity: { usd: 120000 },
          },
          {
            chainId: 'base',
            pairAddress: '0x0000000000000000000000000000000000000003',
            baseToken: { address: EVM_MIXED, symbol: 'USDC' },
            quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
            liquidity: { usd: 450000 },
          },
        ],
      }),
  });
  assert.equal(resAmbig.status, 'ambiguous');
  assert.deepEqual(
    resAmbig.candidates.map((c) => c.chain),
    ['BASE', 'ETHEREUM'],
    'Ambiguous candidates must include only supported chains sorted by liquidity'
  );
});

test('Stage 2 Unit [14]: Missing/malformed numbers & flags stay null across RugCheck & GoPlus (never coerced to 0 or false)', async () => {
  assert.equal(parseFiniteNumber(''), null);
  assert.equal(parseFiniteNumber('NaN'), null);
  assert.equal(parsePositiveNumber(0), null);
  assert.equal(parseNonNegativeNumber(-1), null);
  assert.equal(parseProviderFlag(''), null);
  assert.equal(parseProviderFlag(undefined), null);

  // RugCheck with missing creator in topHolders & omitted freezeAuthority / transferFee
  const rc = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        mintAuthority: null,
        creator: 'CreatorWallet11111111111111111111111111111',
        topHolders: [{ owner: 'OtherWallet111111111111111111111111111111', pct: 12.5 }],
        markets: [{ marketType: 'raydium' }],
      }),
  });
  assert.equal(rc.status, 'ok');
  assert.equal(rc.data.mintAuthorityPresent, false);
  assert.equal(rc.data.freezeAuthorityPresent, null, 'Omitted freezeAuthority must remain null');
  assert.equal(rc.data.creatorHoldingPct, null, 'Unknown creator holdings must remain null, not 0%');
  assert.equal(rc.data.transferFeePct, null);
  assert.equal(rc.data.lpLockedPct, null);

  // GoPlus with empty strings for honeypot / taxes / mintable / lp_holders
  const gp = await fetchGoPlusTokenSecurity('BASE', EVM_MIXED, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonResponse({
        code: 1,
        result: {
          [EVM_LOWER]: {
            is_honeypot: '',
            buy_tax: '',
            sell_tax: '',
            is_mintable: undefined,
            lp_holders: [],
          },
        },
      }),
  });
  assert.equal(gp.status, 'ok');
  assert.equal(gp.data.isHoneypot, null);
  assert.equal(gp.data.buyTaxPct, null);
  assert.equal(gp.data.sellTaxPct, null);
  assert.equal(gp.data.isMintable, null);
  assert.equal(gp.data.lpLockedPct, null);
});

test('Stage 2 Unit [15-18]: Provider outcome distinctions, Zod rejection, 512KB cap, 429 cooldown & timeouts', async () => {
  const schema = z.object({ ok: z.boolean() });
  const cooldowns = new Map();
  let now = 1_000_000;

  // Malformed JSON
  const badJson = await fetchValidatedProviderJson('dexscreener', 'https://example.test/1', schema, {
    deps: {
      cooldowns,
      now: () => now,
      fetch: async () => new Response('{not json', { status: 200 }),
    },
  });
  assert.equal(badJson.status, 'malformed');

  // Oversized response > 512KB (distinct from malformed JSON/schema failures)
  const huge = await fetchValidatedProviderJson('dexscreener', 'https://example.test/2', schema, {
    deps: {
      cooldowns,
      now: () => now,
      fetch: async () =>
        new Response('x'.repeat(MAX_UPSTREAM_BODY_BYTES + 10), {
          status: 200,
          headers: { 'content-length': String(MAX_UPSTREAM_BODY_BYTES + 10) },
        }),
    },
  });
  assert.equal(huge.status, 'oversized');
  assert.equal(huge.maxBytes, MAX_UPSTREAM_BODY_BYTES);

  // HTTP 429 sets cooldown so immediate follow-up skips fetch
  let fetchCalls = 0;
  const rl1 = await fetchValidatedProviderJson('rugcheck', 'https://example.test/3', schema, {
    deps: {
      cooldowns,
      now: () => now,
      fetch: async () => {
        fetchCalls += 1;
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '15' } });
      },
    },
  });
  assert.equal(rl1.status, 'rate_limited');
  assert.equal(rl1.retryAfter, 15);
  assert.equal(fetchCalls, 1);

  const rl2 = await fetchValidatedProviderJson('rugcheck', 'https://example.test/3', schema, {
    deps: {
      cooldowns,
      now: () => now + 5000,
      fetch: async () => {
        fetchCalls += 1;
        return jsonResponse({ ok: true });
      },
    },
  });
  assert.equal(rl2.status, 'rate_limited');
  assert.equal(fetchCalls, 1, 'Cooldown must prevent extra upstream fetches during 429 window');

  // Timeout via AbortError
  const timeoutOutcome = await fetchValidatedProviderJson('goplus', 'https://example.test/4', schema, {
    deps: {
      cooldowns,
      now: () => now,
      fetch: async () => {
        const e = new Error('aborted');
        e.name = 'AbortError';
        throw e;
      },
    },
  });
  assert.equal(timeoutOutcome.status, 'timeout');
});

test('Stage 2 Unit [19-22]: Bounded cache eviction, chain+case cache keys, single-flight coalescing & SW/env safety', async () => {
  let clock = 10_000;
  const mem = createMemoryScannerCacheStore(() => clock, 3);
  await mem.set('k1', 'v1', 30);
  await mem.set('k2', 'v2', 30);
  await mem.set('k3', 'v3', 30);
  await mem.set('k4', 'v4', 30);
  assert.equal(await mem.get('k1'), null, 'Oldest entry evicted at bounded max capacity');
  assert.equal(await mem.get('k4'), 'v4');

  // Canonical chain & Solana case-sensitive cache keys
  assert.notEqual(
    scannerCacheKey('SOLANA', SOL_MINT_A),
    scannerCacheKey('SOLANA', SOL_MINT_CASE_DIFF)
  );
  assert.notEqual(scannerCacheKey('ETHEREUM', EVM_MIXED), scannerCacheKey('BASE', EVM_MIXED));
  assert.equal(scannerCacheKey('ETHEREUM', EVM_MIXED), `scan:v1:ethereum:${EVM_LOWER}`);

  // Single-flight coalescing: 5 concurrent identical scans trigger 1 fan-out
  let dexCalls = 0;
  let rcCalls = 0;
  const svc = createScannerService({
    now: () => clock,
    includePaidStatus: false,
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      await new Promise((r) => setTimeout(r, 25));
      if (s.includes('dexscreener.com')) {
        dexCalls += 1;
        return jsonResponse({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT_A, name: 'SOL', symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '140',
              liquidity: { usd: 1000000 },
            },
          ],
        });
      }
      rcCalls += 1;
      return jsonResponse({ mint: SOL_MINT_A, mintAuthority: null, freezeAuthority: null });
    },
  });

  const parsed = validateScannerInput(SOL_MINT_A);
  assert.equal(parsed.ok, true);
  const results = await Promise.all(Array.from({ length: 5 }, () => svc.scan(parsed.parsed)));
  assert.equal(dexCalls, 1);
  assert.equal(rcCalls, 1);
  for (const r of results) {
    assert.equal(r.httpStatus, 200);
    assert.equal('riskScore' in r.body, false, 'Stage 2 must not return riskScore');
  }

  // Verify env parser accepts omitted optional keys and sw.js still bypasses /api/*
  const envParsed = parseServerEnv({ NODE_ENV: 'production' });
  assert.equal(envParsed.RUGCHECK_API_KEY, undefined);
  assert.equal(envParsed.BIRDEYE_ENABLED, undefined);

  const swSrc = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');
  assert.match(swSrc, /pathname\.startsWith\(['"]\/api\/['"]\)/);
});

test('Stage 2.2 Unit [LP-1..6]: RugCheck LP-lock uses verified primary pool and returns null when unidentifiable', async () => {
  const PRIMARY_PAIR = 'PrimaryPair11111111111111111111111111111111';
  const TINY_PAIR = 'TinyDummyPair111111111111111111111111111111';

  // 1. Primary pool matched & unlocked (0%); unrelated tiny pool 100% locked -> 0%
  const unlockedPrimary = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    primaryPairAddress: PRIMARY_PAIR,
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        markets: [
          { pubkey: TINY_PAIR, marketType: 'raydium', totalLiquidity: 100, lp: { lpLockedPct: 100 } },
          { pubkey: PRIMARY_PAIR, marketType: 'raydium', totalLiquidity: 250000, lp: { lpLockedPct: 0 } },
        ],
      }),
  });
  assert.equal(unlockedPrimary.status, 'ok');
  assert.equal(unlockedPrimary.data.lpLockedPct, 0);

  // 2. Primary pool locked (98%); unrelated tiny pool unlocked -> 98%
  const lockedPrimary = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    primaryPairAddress: PRIMARY_PAIR,
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        markets: [
          { pubkey: TINY_PAIR, marketType: 'orca', totalLiquidity: 50, lp: { lpLockedPct: 0 } },
          { pubkey: PRIMARY_PAIR, marketType: 'raydium', totalLiquidity: 250000, lp: { lpLockedPct: 98 } },
        ],
      }),
  });
  assert.equal(lockedPrimary.status, 'ok');
  assert.equal(lockedPrimary.data.lpLockedPct, 98);

  // 3. Multiple pools without pubkey match uses highest verified liquidity pool
  const liqRanked = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        markets: [
          { pubkey: 'SmallPool', liquidity: 5000, lp: { lpLockedPct: 100 } },
          { pubkey: 'MainPool', liquidity: 500000, lp: { lpLockedPct: 75, lpBurnedPct: 5 } },
          { pubkey: 'MidPool', liquidity: 50000, lp: { lpLockedPct: 10 } },
        ],
      }),
  });
  assert.equal(liqRanked.status, 'ok');
  assert.equal(liqRanked.data.lpLockedPct, 80);

  // 4. Missing liquidity across multiple pools (no pubkey match) -> null
  const missingLiq = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        markets: [
          { pubkey: 'Pool1', liquidity: 1000, lp: { lpLockedPct: 100 } },
          { pubkey: 'Pool2', lp: { lpLockedPct: 0 } },
        ],
      }),
  });
  assert.equal(missingLiq.status, 'ok');
  assert.equal(missingLiq.data.lpLockedPct, null);

  // 5. Missing LP-lock fields on matched primary pool -> null (never 0)
  const missingLpFields = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    primaryPairAddress: PRIMARY_PAIR,
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        markets: [{ pubkey: PRIMARY_PAIR, marketType: 'raydium', totalLiquidity: 200000, lp: {} }],
      }),
  });
  assert.equal(missingLpFields.status, 'ok');
  assert.equal(missingLpFields.data.lpLockedPct, null);

  // 6. Single pool lacking liquidity and primaryPairAddress match -> null
  const unidentifiable = await fetchRugCheckReport('SOLANA', SOL_MINT_A, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonResponse({
        mint: SOL_MINT_A,
        markets: [{ pubkey: 'UnverifiedPool', lp: { lpLockedPct: 100 } }],
      }),
  });
  assert.equal(unidentifiable.status, 'ok');
  assert.equal(unidentifiable.data.lpLockedPct, null);
});

test('Stage 2.2 Unit [Lock-Contention]: Cross-instance lock coalesces direct, unresolved EVM, pair URL, ambiguous, and recovers on peer failure', async () => {
  let clock = 1_000_000;
  const sharedStore = createMemoryScannerCacheStore(() => clock);
  const sleep = async (ms) => {
    clock += ms;
    await new Promise((r) => setTimeout(r, 1));
  };

  // 1. Direct Solana scan: Instance A takes 3200ms (> old 2500ms limit); Instance B waits & gets A's cached result
  let solDiscoveryCalls = 0;
  let solRcCalls = 0;
  const makeSolService = () =>
    createScannerService({
      store: sharedStore,
      now: () => clock,
      sleep,
      lockPollMs: 400,
      includePaidStatus: false,
      cooldowns: new Map(),
      fetch: async (url) => {
        if (String(url).includes('dexscreener.com')) {
          solDiscoveryCalls += 1;
          await sleep(1600);
          return jsonResponse({
            pairs: [
              {
                chainId: 'solana',
                pairAddress: SOL_PAIR,
                baseToken: { address: SOL_MINT_A, symbol: 'SOL' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                priceUsd: '140',
                liquidity: { usd: 1000000 },
              },
            ],
          });
        }
        solRcCalls += 1;
        await sleep(1600);
        return jsonResponse({ mint: SOL_MINT_A, mintAuthority: null, freezeAuthority: null });
      },
    });

  const svcA = makeSolService();
  const svcB = makeSolService();
  const parsedSol = validateScannerInput(SOL_MINT_A);
  assert.equal(parsedSol.ok, true);

  const [solA, solB] = await Promise.all([svcA.scan(parsedSol.parsed), svcB.scan(parsedSol.parsed)]);
  assert.equal(solA.httpStatus, 200);
  assert.equal(solB.httpStatus, 200);
  assert.equal(solDiscoveryCalls, 1);
  assert.equal(solRcCalls, 1);
  assert.equal(solB.body.cache.hit, true, 'Waiter Instance B must receive shared cached hit');

  // 2. Unresolved EVM address (no ?chain=): ambiguous response shared cleanly across two instances
  let evmAmbigDiscoveryCalls = 0;
  let evmAmbigGoPlusCalls = 0;
  const makeAmbigEvmService = () =>
    createScannerService({
      store: sharedStore,
      now: () => clock,
      sleep,
      lockPollMs: 300,
      includePaidStatus: false,
      cooldowns: new Map(),
      fetch: async (url) => {
        if (String(url).includes('gopluslabs.io')) {
          evmAmbigGoPlusCalls += 1;
          return jsonResponse({ code: 1, result: {} });
        }
        evmAmbigDiscoveryCalls += 1;
        await sleep(1200);
        return jsonResponse({
          pairs: [
            {
              chainId: 'ethereum',
              pairAddress: '0x0000000000000000000000000000000000000011',
              baseToken: { address: EVM_LOWER, symbol: 'MULTI' },
              quoteToken: { address: '0x0000000000000000000000000000000000000001', symbol: 'WETH' },
              liquidity: { usd: 100000 },
            },
            {
              chainId: 'base',
              pairAddress: '0x0000000000000000000000000000000000000022',
              baseToken: { address: EVM_LOWER, symbol: 'MULTI' },
              quoteToken: { address: '0x0000000000000000000000000000000000000001', symbol: 'WETH' },
              liquidity: { usd: 200000 },
            },
          ],
        });
      },
    });

  const parsedUnresolvedEvm = validateScannerInput(EVM_MIXED);
  assert.equal(parsedUnresolvedEvm.ok, true);
  const [ambA, ambB] = await Promise.all([
    makeAmbigEvmService().scan(parsedUnresolvedEvm.parsed),
    makeAmbigEvmService().scan(parsedUnresolvedEvm.parsed),
  ]);
  assert.equal(ambA.httpStatus, 200);
  assert.equal(ambB.httpStatus, 200);
  assert.equal(ambA.body.status, 'ambiguous');
  assert.equal(ambB.body.status, 'ambiguous');
  assert.equal(evmAmbigDiscoveryCalls, 1);
  assert.equal(evmAmbigGoPlusCalls, 0);

  // 3. DexScreener pair URL across two instances shares lock + result cleanly
  let pairDiscoveryCalls = 0;
  const SOL_MINT_PAIR_TARGET = 'MintPairTarget11111111111111111111111111111';
  const SOL_PAIR_URL_ID = 'PairAddrTarget11111111111111111111111111111';
  const makePairUrlSvc = () =>
    createScannerService({
      store: sharedStore,
      now: () => clock,
      sleep,
      lockPollMs: 300,
      includePaidStatus: false,
      cooldowns: new Map(),
      fetch: async (url) => {
        if (String(url).includes('/latest/dex/pairs/')) {
          pairDiscoveryCalls += 1;
          await sleep(1000);
          return jsonResponse({
            pairs: [
              {
                chainId: 'solana',
                pairAddress: SOL_PAIR_URL_ID,
                baseToken: { address: SOL_MINT_PAIR_TARGET, symbol: 'PAIRT' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                priceUsd: '2.5',
                liquidity: { usd: 80000 },
              },
            ],
          });
        }
        return jsonResponse({ mint: SOL_MINT_PAIR_TARGET, mintAuthority: null, freezeAuthority: null });
      },
    });

  const parsedPairUrl = validateScannerInput(`https://dexscreener.com/solana/${SOL_PAIR_URL_ID}`);
  assert.equal(parsedPairUrl.ok, true);
  const [pA, pB] = await Promise.all([
    makePairUrlSvc().scan(parsedPairUrl.parsed),
    makePairUrlSvc().scan(parsedPairUrl.parsed),
  ]);
  assert.equal(pA.httpStatus, 200);
  assert.equal(pB.httpStatus, 200);
  assert.equal(pA.body.canonicalAddress, SOL_MINT_PAIR_TARGET);
  assert.equal(pB.body.canonicalAddress, SOL_MINT_PAIR_TARGET);
  assert.equal(pB.body.cache.hit, true);
  assert.equal(pairDiscoveryCalls, 1);

  // 4. Lock ownership check & failed peer early recovery (waiter recovers without hanging)
  assert.equal(await sharedStore.lock('lock:test-own', 'owner-1', 15), true);
  await sharedStore.unlock('lock:test-own', 'wrong-owner');
  assert.equal(await sharedStore.lock('lock:test-own', 'owner-2', 15), false);
  clock += 16_000;
  assert.equal(await sharedStore.lock('lock:test-own', 'owner-2', 15), true);

  let peerAttempt = 0;
  const SOL_RECOVER = 'RecoverMint11111111111111111111111111111111';
  const makeRecoverSvc = () =>
    createScannerService({
      store: sharedStore,
      now: () => clock,
      sleep,
      lockPollMs: 100,
      lockWaitMs: 8000,
      includePaidStatus: false,
      cooldowns: new Map(),
      fetch: async (url) => {
        if (String(url).includes('dexscreener.com')) {
          peerAttempt += 1;
          await sleep(150);
          if (peerAttempt === 1) {
            return new Response('temporary 500', { status: 500 });
          }
          return jsonResponse({
            pairs: [
              {
                chainId: 'solana',
                pairAddress: SOL_PAIR,
                baseToken: { address: SOL_RECOVER, symbol: 'REC' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                priceUsd: '1.2',
                liquidity: { usd: 90000 },
              },
            ],
          });
        }
        return jsonResponse({ mint: SOL_RECOVER, mintAuthority: null, freezeAuthority: null });
      },
    });
  const parsedRec = validateScannerInput(SOL_RECOVER);
  assert.equal(parsedRec.ok, true);
  const startClock = clock;
  const [recFail, recOk] = await Promise.all([
    makeRecoverSvc().scan(parsedRec.parsed),
    makeRecoverSvc().scan(parsedRec.parsed),
  ]);
  assert.equal(recFail.httpStatus, 503);
  assert.equal(recOk.httpStatus, 200);
  assert.ok(clock - startClock < 2000, 'Waiter must recover quickly once failed peer releases lock');
});

test('Stage 2.2 Unit [Cache-Lifecycle]: 30s TTL expiry, negative reuse, corrupted/invalid cache rejection, partial non-caching & Redis outage resilience', async () => {
  let clock = 5_000_000;
  const store = createMemoryScannerCacheStore(() => clock);
  let upstreamMode = 'ok';
  let discoveryCalls = 0;

  const svc = createScannerService({
    store,
    now: () => clock,
    includePaidStatus: false,
    cooldowns: new Map(),
    fetch: async (url) => {
      if (String(url).includes('dexscreener.com')) {
        discoveryCalls += 1;
        if (upstreamMode === 'no_match') return jsonResponse({ pairs: [] });
        return jsonResponse({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT_A, symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '140',
              liquidity: { usd: 1000000 },
            },
          ],
        });
      }
      if (upstreamMode === 'partial_error') {
        return new Response('err', { status: 500 });
      }
      return jsonResponse({ mint: SOL_MINT_A, mintAuthority: null, freezeAuthority: null });
    },
  });

  const parsedOk = validateScannerInput(SOL_MINT_A);
  assert.equal(parsedOk.ok, true);

  // 1. Fresh scan -> cached hit at +15s -> expires after 31s
  const r1 = await svc.scan(parsedOk.parsed);
  assert.equal(r1.httpStatus, 200);
  assert.equal(r1.body.cache.hit, false);
  assert.equal(discoveryCalls, 1);

  clock += 15_000;
  const r2 = await svc.scan(parsedOk.parsed);
  assert.equal(r2.httpStatus, 200);
  assert.equal(r2.body.cache.hit, true);
  assert.equal(discoveryCalls, 1);

  clock += 16_000; // total +31s -> expired
  const r3 = await svc.scan(parsedOk.parsed);
  assert.equal(r3.httpStatus, 200);
  assert.equal(r3.body.cache.hit, false);
  assert.equal(discoveryCalls, 2);

  // 2. Corrupted JSON and Zod-invalid cached payload are ignored and cleanly re-fetched
  const key = scannerCacheKey('SOLANA', SOL_MINT_A);
  await store.set(key, '{corrupted json', 30);
  const rCorrupt = await svc.scan(parsedOk.parsed);
  assert.equal(rCorrupt.httpStatus, 200);
  assert.equal(rCorrupt.body.cache.hit, false);
  assert.equal(discoveryCalls, 3);

  await store.set(
    key,
    JSON.stringify({ v: 1, kind: 'ok', payload: { broken: true }, cachedAtMs: clock }),
    30
  );
  const rZodBad = await svc.scan(parsedOk.parsed);
  assert.equal(rZodBad.httpStatus, 200);
  assert.equal(rZodBad.body.cache.hit, false);
  assert.equal(discoveryCalls, 4);

  // 3. Partial security scan is NOT persisted to cache
  clock += 35_000;
  upstreamMode = 'partial_error';
  const rPartial = await svc.scan(parsedOk.parsed);
  assert.equal(rPartial.httpStatus, 200);
  assert.equal(rPartial.body.completeness, 'partial');
  assert.equal(await store.get(key), null, 'Partial scan must never enter positive cache');

  // 4. Negative no-match cache reused within 30s, expires cleanly after 31s
  upstreamMode = 'no_match';
  const MISS_MINT = 'MissingMint11111111111111111111111111111111';
  const parsedMiss = validateScannerInput(MISS_MINT);
  assert.equal(parsedMiss.ok, true);
  const callsBeforeMiss = discoveryCalls;
  const m1 = await svc.scan(parsedMiss.parsed);
  assert.equal(m1.httpStatus, 404);
  assert.equal(discoveryCalls, callsBeforeMiss + 1);

  clock += 10_000;
  const m2 = await svc.scan(parsedMiss.parsed);
  assert.equal(m2.httpStatus, 404);
  assert.equal(discoveryCalls, callsBeforeMiss + 1, 'Negative cache hit avoids duplicate upstream call');

  // 5. Redis/store errors degrade safely without breaking scan execution
  const failingStore = {
    async get() {
      throw new Error('redis down');
    },
    async set() {
      throw new Error('redis down');
    },
    async lock() {
      throw new Error('redis down');
    },
    async unlock() {
      throw new Error('redis down');
    },
  };
  upstreamMode = 'ok';
  const outageSvc = createScannerService({
    store: failingStore,
    now: () => clock,
    includePaidStatus: false,
    cooldowns: new Map(),
    fetch: async (url) =>
      String(url).includes('dexscreener.com')
        ? jsonResponse({
            pairs: [
              {
                chainId: 'solana',
                pairAddress: SOL_PAIR,
                baseToken: { address: SOL_MINT_A, symbol: 'SOL' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                priceUsd: '140',
                liquidity: { usd: 1000000 },
              },
            ],
          })
        : jsonResponse({ mint: SOL_MINT_A, mintAuthority: null, freezeAuthority: null }),
  });
  const outageRes = await outageSvc.scan(parsedOk.parsed);
  assert.equal(outageRes.httpStatus, 200);
});

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flushMicrotasks(turns = 12) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

function mkMint(label) {
  const buf = Buffer.alloc(32);
  buf.write(label.slice(0, 32));
  return bs58.encode(buf);
}

test('Stage 2.2b Unit [Waiter-Invariant]: Controlled timing & deferred lock tests prove zero duplicate upstream execution across timeout, active >8.5s, near-10s max, failure recovery & TTL expiry', async () => {
  assert.equal(DEFAULT_SCANNER_LOCK_WAIT_MS, 11_000);
  assert.equal(SCANNER_LOCK_TTL_SECONDS, 15);
  assert.ok(
    SCANNER_LOCK_TTL_SECONDS * 1000 > DEFAULT_SCANNER_LOCK_WAIT_MS,
    'Lock TTL must exceed default waiter timeout'
  );

  // Helper building two/three isolated services sharing a deterministic store and controlled virtual clock
  const makeFixtureScenario = async (peerExecMs, mint, { lockWaitMs } = {}) => {
    let clock = 10_000_000;
    const sharedStore = createMemoryScannerCacheStore(() => clock);
    const parsed = validateScannerInput(mint);
    assert.equal(parsed.ok, true);

    const peerFetchEntered = createDeferred();
    const peerRelease = createDeferred();
    let discoveryCalls = 0;
    let securityCalls = 0;

    // Waiter sleep advances virtual clock only on waiter poll steps and lets peer release at exact peerExecMs
    let peerReleased = false;
    const makeSvc = (isPeer) =>
      createScannerService({
        store: sharedStore,
        now: () => clock,
        lockWaitMs,
        lockPollMs: 500,
        includePaidStatus: false,
        cooldowns: new Map(),
        sleep: async (ms) => {
          clock += ms;
          if (!peerReleased && clock - 10_000_000 >= peerExecMs) {
            peerReleased = true;
            peerRelease.resolve();
          }
          await flushMicrotasks();
        },
        fetch: async (url) => {
          if (String(url).includes('dexscreener.com')) {
            discoveryCalls += 1;
            if (isPeer) {
              peerFetchEntered.resolve();
              await peerRelease.promise;
            }
            return jsonResponse({
              pairs: [
                {
                  chainId: 'solana',
                  pairAddress: SOL_PAIR,
                  baseToken: { address: mint, symbol: 'WAIT' },
                  quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                  priceUsd: '1.5',
                  liquidity: { usd: 200000 },
                },
              ],
            });
          }
          securityCalls += 1;
          return jsonResponse({ mint, mintAuthority: null, freezeAuthority: null });
        },
      });

    const pPeer = makeSvc(true).scan(parsed.parsed);
    await peerFetchEntered.promise;
    const pWaiter = makeSvc(false).scan(parsed.parsed);

    const [resPeer, resWaiter] = await Promise.all([pPeer, pWaiter]);
    return { resPeer, resWaiter, discoveryCalls, securityCalls };
  };

  // 1. Peer scan completing within 3.2 seconds -> waiter gets shared cached result, 1 upstream fan-out
  const r32 = await makeFixtureScenario(3200, mkMint('wait-3200ms'));
  assert.equal(r32.resPeer.httpStatus, 200);
  assert.equal(r32.resWaiter.httpStatus, 200);
  assert.equal(r32.resWaiter.body.cache.hit, true);
  assert.equal(r32.discoveryCalls, 1);
  assert.equal(r32.securityCalls, 1);

  // 2. Peer scan remaining active beyond 8.5 seconds (9.0s) -> waiter stays waiting cleanly and receives hit
  const r90 = await makeFixtureScenario(9000, mkMint('wait-9000ms'));
  assert.equal(r90.resPeer.httpStatus, 200);
  assert.equal(r90.resWaiter.httpStatus, 200);
  assert.equal(r90.resWaiter.body.cache.hit, true);
  assert.equal(r90.discoveryCalls, 1);
  assert.equal(r90.securityCalls, 1);

  // 3. Peer scan completing close to max expected execution window (9.8s) -> waiter gets shared hit, 1 fan-out
  const r98 = await makeFixtureScenario(9800, mkMint('wait-9800ms'));
  assert.equal(r98.resPeer.httpStatus, 200);
  assert.equal(r98.resWaiter.httpStatus, 200);
  assert.equal(r98.resWaiter.body.cache.hit, true);
  assert.equal(r98.discoveryCalls, 1);
  assert.equal(r98.securityCalls, 1);

  // 4 & 7. Waiter reaches its timeout while peer still owns valid lock (12s peer > 11s waiter, < 15s TTL)
  // Plus multiple concurrent waiters -> ZERO duplicate upstream execution; waiters fail cleanly with 503
  {
    let clock = 20_000_000;
    const sharedStore = createMemoryScannerCacheStore(() => clock);
    const MINT_TIMEOUT = mkMint('wait-timeout-12s');
    const parsed = validateScannerInput(MINT_TIMEOUT);
    assert.equal(parsed.ok, true);

    const peerEntered = createDeferred();
    const peerFinish = createDeferred();
    let discoveryCalls = 0;
    let securityCalls = 0;

    const makeWaiterTimeoutSvc = (isPeer) =>
      createScannerService({
        store: sharedStore,
        now: () => clock,
        lockPollMs: 1000,
        lockWaitMs: DEFAULT_SCANNER_LOCK_WAIT_MS,
        includePaidStatus: false,
        cooldowns: new Map(),
        sleep: async (ms) => {
          clock += ms;
          await flushMicrotasks();
        },
        fetch: async (url) => {
          if (String(url).includes('dexscreener.com')) {
            discoveryCalls += 1;
            if (isPeer) {
              peerEntered.resolve();
              await peerFinish.promise;
            }
            return jsonResponse({
              pairs: [
                {
                  chainId: 'solana',
                  pairAddress: SOL_PAIR,
                  baseToken: { address: MINT_TIMEOUT, symbol: 'HELD' },
                  quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                  priceUsd: '2.0',
                  liquidity: { usd: 150000 },
                },
              ],
            });
          }
          securityCalls += 1;
          return jsonResponse({ mint: MINT_TIMEOUT, mintAuthority: null, freezeAuthority: null });
        },
      });

    const pPeer = makeWaiterTimeoutSvc(true).scan(parsed.parsed);
    await peerEntered.promise;

    // Advance virtual clock only inside waiter polling while peer STILL owns the 15s lock (11_000ms < 15_000ms)
    const [w1, w2] = await Promise.all([
      makeWaiterTimeoutSvc(false).scan(parsed.parsed),
      makeWaiterTimeoutSvc(false).scan(parsed.parsed),
    ]);

    assert.equal(w1.httpStatus, 503, 'Timed-out waiter under active lock must return 503');
    assert.equal(w2.httpStatus, 503);
    assert.equal(w1.body.status, 'provider_unavailable');
    assert.equal(discoveryCalls, 1, 'Waiters reaching timeout must NOT trigger duplicate discovery');
    assert.equal(securityCalls, 0, 'Security fan-out must still not have been duplicated');

    // Now release the legitimate peer before lock expiry -> peer completes and caches cleanly
    peerFinish.resolve();
    const resPeer = await pPeer;
    assert.equal(resPeer.httpStatus, 200);
    assert.equal(discoveryCalls, 1);
    assert.equal(securityCalls, 1);
  }

  // 5. Peer releases lock early after failure -> waiter reacquires promptly and succeeds without duplicate active contention
  {
    let clock = 30_000_000;
    const sharedStore = createMemoryScannerCacheStore(() => clock);
    const MINT_FAIL_EARLY = mkMint('peer-early-fail');
    const parsed = validateScannerInput(MINT_FAIL_EARLY);
    assert.equal(parsed.ok, true);

    const peerEntered = createDeferred();
    const peerFailNow = createDeferred();
    let attempt = 0;

    const makeEarlyFailSvc = (isPeer) =>
      createScannerService({
        store: sharedStore,
        now: () => clock,
        lockPollMs: 200,
        lockWaitMs: DEFAULT_SCANNER_LOCK_WAIT_MS,
        includePaidStatus: false,
        cooldowns: new Map(),
        sleep: async (ms) => {
          clock += ms;
          if (clock - 30_000_000 >= 200) {
            peerFailNow.resolve();
          }
          await flushMicrotasks();
        },
        fetch: async (url) => {
          if (String(url).includes('dexscreener.com')) {
            attempt += 1;
            if (isPeer) {
              peerEntered.resolve();
              await peerFailNow.promise;
              return new Response('upstream error', { status: 500 });
            }
            return jsonResponse({
              pairs: [
                {
                  chainId: 'solana',
                  pairAddress: SOL_PAIR,
                  baseToken: { address: MINT_FAIL_EARLY, symbol: 'REC' },
                  quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                  priceUsd: '1.1',
                  liquidity: { usd: 80000 },
                },
              ],
            });
          }
          return jsonResponse({ mint: MINT_FAIL_EARLY, mintAuthority: null, freezeAuthority: null });
        },
      });

    const pFail = makeEarlyFailSvc(true).scan(parsed.parsed);
    await peerEntered.promise;
    const pRecover = makeEarlyFailSvc(false).scan(parsed.parsed);

    const [resFail, resRecover] = await Promise.all([pFail, pRecover]);
    assert.equal(resFail.httpStatus, 503);
    assert.equal(resRecover.httpStatus, 200);
    assert.equal(attempt, 2);
    assert.ok(clock - 30_000_000 <= 600, 'Waiter must recover within ~200-400ms after peer unlocks');
  }

  // 6. Lock expiring after 15s TTL is safely reacquired, and old token cannot unlock new owner's lock
  {
    let clock = 40_000_000;
    const sharedStore = createMemoryScannerCacheStore(() => clock);
    const MINT_EXPIRE = mkMint('lock-expire-15s');
    const parsed = validateScannerInput(MINT_EXPIRE);
    assert.equal(parsed.ok, true);
    const lockKey = `lock:${scannerCacheKey('SOLANA', MINT_EXPIRE)}`;

    // Simulate crashed owner acquiring 15s lock and never unlocking
    assert.equal(await sharedStore.lock(lockKey, 'crashed-worker', SCANNER_LOCK_TTL_SECONDS), true);
    clock += SCANNER_LOCK_TTL_SECONDS * 1000 + 50;

    let fetched = 0;
    const svcAfterExpiry = createScannerService({
      store: sharedStore,
      now: () => clock,
      includePaidStatus: false,
      cooldowns: new Map(),
      fetch: async (url) => {
        if (String(url).includes('dexscreener.com')) {
          fetched += 1;
          return jsonResponse({
            pairs: [
              {
                chainId: 'solana',
                pairAddress: SOL_PAIR,
                baseToken: { address: MINT_EXPIRE, symbol: 'EXP' },
                quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
                priceUsd: '3.0',
                liquidity: { usd: 95000 },
              },
            ],
          });
        }
        return jsonResponse({ mint: MINT_EXPIRE, mintAuthority: null, freezeAuthority: null });
      },
    });

    // Crashed worker stale unlock cannot interfere
    await sharedStore.unlock(lockKey, 'crashed-worker');
    const res = await svcAfterExpiry.scan(parsed.parsed);
    assert.equal(res.httpStatus, 200);
    assert.equal(fetched, 1);
  }
});
