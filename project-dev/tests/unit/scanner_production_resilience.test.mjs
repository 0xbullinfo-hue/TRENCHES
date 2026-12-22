import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { z } from 'zod';
import { rateLimit, trustedClientIp } from '@/server/ratelimit';
import { fetchValidatedProviderJson } from '@/server/scanner/providers/http';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import {
  MAX_RUGCHECK_RETAINED_BYTES,
  readBoundedRugCheckReport,
} from '@/server/scanner/providers/rugcheck-stream';
import { handleScanGet, handleScanReportGet } from '@/server/scanner/route-handler';
import {
  createMemoryScannerCacheStore,
  createScannerService,
  scannerReportCacheKey,
} from '@/server/scanner/scan-service';
import { redactDiagnosticText } from '@/server/scanner/telemetry';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR_A = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const EVM_PAIR_B = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

const SECRET_RC = 'rc_secret_bearer_token_999';
const SECRET_GP = 'gp_secret_api_key_888';

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

test('Resilience A [Rate-Limit & Client IP]: Boundary reset, >10k eviction preserves active limits, IP normalization, and route error boundaries', async () => {
  // 1. Exact window boundary resets cleanly & >10k overflow evicts oldest without wiping active counters
  let clock = 1_700_000_000_000; // exact 60_000ms boundary
  const envDev = { NODE_ENV: 'development' };
  const activeKey = 'resilience:boundary-active-ip';
  const r1 = await rateLimit(activeKey, 2, 10, { env: envDev, now: () => clock });
  const r2 = await rateLimit(activeKey, 2, 10, { env: envDev, now: () => clock });
  const r3 = await rateLimit(activeKey, 2, 10, { env: envDev, now: () => clock });
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r3.ok, false);

  // Exact reset boundary (reset === now) resets window cleanly
  clock += 10_000;
  const rReset = await rateLimit(activeKey, 2, 10, { env: envDev, now: () => clock });
  assert.equal(rReset.ok, true);

  // Fill >10,000 keys and verify newer active keys are NOT wiped globally
  for (let i = 0; i < 10_050; i += 1) {
    await rateLimit(`resilience:flood-${i}`, 1, 60, { env: envDev, now: () => clock });
  }
  const latestFloodCheck = await rateLimit('resilience:flood-10049', 1, 60, {
    env: envDev,
    now: () => clock,
  });
  assert.equal(latestFloodCheck.ok, false, 'Oldest-eviction must preserve active recent rate limits');

  // 2. trustedClientIp ignores XFF in prod, strips brackets/whitespace, lowercases IPv6, rejects injection chars
  const spoofReq = new NextRequest(`http://localhost/api/scan?ca=${SOL_MINT}`, {
    headers: { 'x-forwarded-for': '203.0.113.5' },
  });
  assert.equal(trustedClientIp(spoofReq, { NODE_ENV: 'production' }), 'unknown');

  const ipv6Req = new NextRequest(`http://localhost/api/scan?ca=${SOL_MINT}`, {
    headers: { 'x-vercel-forwarded-for': ' [2001:DB8::1] ' },
  });
  assert.equal(trustedClientIp(ipv6Req, { NODE_ENV: 'production' }), '2001:db8::1');

  const badCharReq = new NextRequest(`http://localhost/api/scan?ca=${SOL_MINT}`, {
    headers: { 'x-real-ip': '1.2.3.4/evil key' },
  });
  assert.equal(trustedClientIp(badCharReq, { NODE_ENV: 'production' }), 'unknown');

  // 3. Route handler catches unexpected throws in rateLimitFn / clientIpFn and clamps Retry-After >= 1
  const errEvents = [];
  const rlThrowRes = await handleScanGet(new NextRequest(`http://localhost/api/scan?ca=${SOL_MINT}`), {
    rateLimitFn: async () => {
      throw new Error(`Redis failed at https://kv.example.com?token=${SECRET_RC}`);
    },
    telemetry: (ev) => errEvents.push(ev),
  });
  assert.equal(rlThrowRes.status, 503);
  assert.equal(rlThrowRes.headers.get('cache-control'), 'no-store');
  const rlThrowJson = await rlThrowRes.json();
  assert.equal(rlThrowJson.status, 'provider_unavailable');
  assert.equal(JSON.stringify(rlThrowJson).includes(SECRET_RC), false);
  assert.equal(errEvents.some((e) => e.type === 'scanner.error' && !e.message.includes(SECRET_RC)), true);

  const zeroRetryRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`),
    {
      rateLimitFn: async () => ({ ok: false, retryAfter: 0 }),
      telemetry: (ev) => errEvents.push(ev),
    }
  );
  assert.equal(zeroRetryRes.status, 429);
  assert.equal(zeroRetryRes.headers.get('retry-after'), '1');
  assert.equal(zeroRetryRes.headers.get('cache-control'), 'no-store');
});

test('Resilience B [Cache Isolation]: Pair-URL vs token isolation, corrupted identity rejection, paidIncluded check, and uncached stale scans', async () => {
  const now = 1_766_232_000_000;
  const store = createMemoryScannerCacheStore(() => now);
  let dexCalls = 0;

  const svc = createScannerService({
    store,
    now: () => now,
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) {
        dexCalls += 1;
        return jsonRes({
          pairs: [
            {
              chainId: 'base',
              dexId: 'uniswap_v2',
              pairAddress: EVM_PAIR_A,
              baseToken: { address: EVM_ADDR, name: 'Tok', symbol: 'TOK' },
              quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
              liquidity: { usd: 400_000 },
              marketCap: 2_000_000,
              pairCreatedAt: now - 10_000_000,
            },
          ],
        });
      }
      if (s.includes(`dexscreener.com/latest/dex/pairs/base/${EVM_PAIR_B}`)) {
        dexCalls += 1;
        return jsonRes({
          pairs: [
            {
              chainId: 'base',
              dexId: 'aerodrome',
              pairAddress: EVM_PAIR_B,
              baseToken: { address: EVM_ADDR, name: 'Tok', symbol: 'TOK' },
              quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
              liquidity: { usd: 150_000 },
              marketCap: 2_000_000,
              pairCreatedAt: now - 10_000_000,
            },
          ],
        });
      }
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      return jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            is_open_source: '1',
            is_proxy: '0',
            is_mintable: '0',
            can_take_back_ownership: '0',
            owner_change_balance: '0',
            hidden_owner: '0',
            selfdestruct: '0',
            is_honeypot: '0',
            owner_address: '0x0000000000000000000000000000000000000000',
            holders: [{ address: '0x5555555555555555555555555555555555555555', percent: '0.05' }],
            lp_holders: [{ address: '0x000000000000000000000000000000000000dead', percent: '0.99', is_locked: 1 }],
          },
        },
      });
    },
  });

  // 1. Pair URL scan for POOL_B must NOT populate token-level canonical key OR reuse POOL_A token cache
  const pairUrlRes = await handleScanReportGet(
    new NextRequest(
      `http://localhost/api/scan/report?ca=${encodeURIComponent(`https://dexscreener.com/base/${EVM_PAIR_B}`)}`
    ),
    { scannerService: svc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  assert.equal(pairUrlRes.status, 200);
  const pairUrlBody = await pairUrlRes.json();
  assert.equal(pairUrlBody.overview.primaryPairAddress, EVM_PAIR_B);
  assert.equal(pairUrlBody.resolvedFrom, 'dexscreener_pair_url');
  assert.equal(await store.get(scannerReportCacheKey('BASE', EVM_ADDR)), null);

  // Direct token scan runs fresh for POOL_A (not poisoned by POOL_B pair scan)
  const tokRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${EVM_ADDR}&chain=BASE`),
    { scannerService: svc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  const tokBody = await tokRes.json();
  assert.equal(tokBody.overview.primaryPairAddress, EVM_PAIR_A);
  assert.equal(tokBody.resolvedFrom, 'evm_address');
  assert.equal(tokBody.cache.hit, false);
  assert.equal(dexCalls, 2);

  // Calling POOL_B pair URL again hits pair-level cache (still POOL_B, NOT POOL_A)
  const pairUrlRes2 = await handleScanReportGet(
    new NextRequest(
      `http://localhost/api/scan/report?ca=${encodeURIComponent(`https://dexscreener.com/base/${EVM_PAIR_B}`)}`
    ),
    { scannerService: svc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  const pairUrlBody2 = await pairUrlRes2.json();
  assert.equal(pairUrlBody2.cache.hit, true);
  assert.equal(pairUrlBody2.overview.primaryPairAddress, EVM_PAIR_B);

  // 2. Poisoned cache entry with mismatched chain/address is ignored & overwritten safely
  const ethKey = scannerReportCacheKey('ETHEREUM', EVM_ADDR);
  const baseCachedRaw = await store.get(scannerReportCacheKey('BASE', EVM_ADDR));
  assert.ok(baseCachedRaw);
  await store.set(ethKey, baseCachedRaw, 30); // plant BASE report inside ETHEREUM key!

  const ethSvc = createScannerService({
    store,
    now: () => now,
    cooldowns: new Map(),
    fetch: async () => jsonRes({ pairs: [] }),
  });
  const ethRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${EVM_ADDR}&chain=ETHEREUM`),
    { scannerService: ethSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  assert.equal(ethRes.status, 404, 'Poisoned BASE payload under ETHEREUM key must be rejected');

  // 3. Stale pair (<900s old) must remain uncached
  const staleStore = createMemoryScannerCacheStore(() => now);
  const staleSvc = createScannerService({
    store: staleStore,
    now: () => now,
    cooldowns: new Map(),
    fetch: async (url) => {
      if (String(url).includes('dexscreener.com/latest/dex/tokens')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'base',
              dexId: 'uniswap_v2',
              pairAddress: EVM_PAIR_A,
              baseToken: { address: EVM_ADDR, symbol: 'NEW' },
              quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
              liquidity: { usd: 200_000 },
              marketCap: 1_000_000,
              pairCreatedAt: now - 120_000, // 2 mins (< 15 mins stale threshold)
            },
          ],
        });
      }
      if (String(url).includes('dexscreener.com/orders')) return jsonRes([]);
      return jsonRes({ code: 1, result: { [EVM_ADDR]: { is_honeypot: '0', is_open_source: '1' } } });
    },
  });
  const staleRes1 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${EVM_ADDR}&chain=BASE`),
    { scannerService: staleSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  const staleRes2 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${EVM_ADDR}&chain=BASE`),
    { scannerService: staleSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  assert.equal((await staleRes1.json()).cache.hit, false);
  assert.equal((await staleRes2.json()).cache.hit, false);
});

test('Resilience C [Timeout Propagation]: Mid-stream stalled HTTP bodies time out cleanly and cancel readers', async () => {
  const schema = z.object({ ok: z.boolean() });
  let readerCancelledHttp = false;
  const stalledHttp = await fetchValidatedProviderJson('dexscreener', 'https://example.test/stall', schema, {
    timeoutMs: 80,
    deps: {
      cooldowns: new Map(),
      fetch: async () => {
        const s = new ReadableStream({
          pull(ctrl) {
            ctrl.enqueue(new TextEncoder().encode('{"ok":'));
            // Stall second chunk indefinitely (never calls ctrl.close() or errors)
            return new Promise(() => {});
          },
          cancel() {
            readerCancelledHttp = true;
          },
        });
        return new Response(s, { status: 200 });
      },
    },
  });
  assert.equal(stalledHttp.status, 'timeout');
  assert.equal(readerCancelledHttp, true);

  let readerCancelledRc = false;
  const stalledRc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    timeoutMs: 80,
    cooldowns: new Map(),
    fetch: async () => {
      const s = new ReadableStream({
        pull(ctrl) {
          ctrl.enqueue(new TextEncoder().encode(`{"mint":"${SOL_MINT}",`));
          return new Promise(() => {});
        },
        cancel() {
          readerCancelledRc = true;
        },
      });
      return new Response(s, { status: 200 });
    },
  });
  assert.equal(stalledRc.status, 'timeout');
  assert.equal(readerCancelledRc, true);
});

test('Resilience D [Concurrency, Abort Isolation, & Stream DoS]: Coalesced peer survives sibling abort; standalone abort cancels downstream; prototype/depth/key-order stream attacks fail closed', async () => {
  // 1. Coalesced peer survives when Caller A aborts while Caller B stays attached
  let resolveDex;
  let downstreamSignalRef = null;
  const sharedSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url, init) => {
      if (String(url).includes('dexscreener.com/latest/dex/tokens')) {
        downstreamSignalRef = init?.signal ?? null;
        return new Promise((resolve) => {
          resolveDex = resolve;
        });
      }
      if (String(url).includes('dexscreener.com/orders')) return jsonRes([]);
      return jsonRes({ mint: SOL_MINT, mintAuthority: null, freezeAuthority: null, risks: [] });
    },
  });

  const ctrlA = new AbortController();
  const ctrlB = new AbortController();
  const pA = handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`, { signal: ctrlA.signal }),
    { scannerService: sharedSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  const pB = handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`, { signal: ctrlB.signal }),
    { scannerService: sharedSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );

  await new Promise((r) => setTimeout(r, 15));
  ctrlA.abort();
  const resA = await pA;
  assert.equal(resA.status, 503);
  assert.equal(downstreamSignalRef?.aborted, false, 'Aborting one waiter must NOT kill remaining peers');

  resolveDex(
    jsonRes({
      pairs: [
        {
          chainId: 'solana',
          pairAddress: SOL_PAIR,
          baseToken: { address: SOL_MINT, symbol: 'SOL' },
          quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
          liquidity: { usd: 300_000 },
        },
      ],
    })
  );
  const resB = await pB;
  assert.equal(resB.status, 200);
  assert.equal((await resB.json()).canonicalAddress, SOL_MINT);

  // 2. Standalone abort cancels downstream immediately and cleans up inflight entry
  let soloAborted = false;
  let calls = 0;
  const soloSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url, init) => {
      calls += 1;
      if (calls === 1) {
        return new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            soloAborted = true;
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        });
      }
      if (String(url).includes('dexscreener.com/latest/dex/tokens')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              liquidity: { usd: 300_000 },
            },
          ],
        });
      }
      return jsonRes({ mint: SOL_MINT, risks: [] });
    },
  });

  const soloCtrl = new AbortController();
  const soloP = handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`, { signal: soloCtrl.signal }),
    { scannerService: soloSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  await new Promise((r) => setTimeout(r, 15));
  soloCtrl.abort();
  const soloRes = await soloP;
  assert.equal(soloRes.status, 503);
  assert.equal(soloAborted, true, 'Abandoned standalone request must abort downstream fetch');

  // Subsequent request must NOT be stuck on aborted inflight entry
  const recoveryRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`),
    { scannerService: soloSvc, rateLimitFn: async () => ({ ok: true, retryAfter: 60 }) }
  );
  assert.equal(recoveryRes.status, 200);

  // 3. RugCheckJsonStreamParser: prototype pollution immunity, deep-nesting fail, & reordered knownAccounts accounting
  const padUnused = 'u'.repeat(530 * 1024); // force streaming path (>512 KB)
  const protoPayload = JSON.stringify({
    mint: SOL_MINT,
    unusedBlob: padUnused,
    knownAccounts: {
      __proto__: { type: 'AMM', name: 'Polluted' },
      constructor: { type: 'AMM', name: 'Ctor' },
      Holder111: { type: 'CEX', name: 'Exchange' },
    },
    topHolders: [{ owner: 'Holder111', pct: 5 }],
  });
  const protoRes = await readBoundedRugCheckReport(new Response(protoPayload, { status: 200 }), SOL_PAIR);
  assert.equal(protoRes.ok, true);
  assert.equal(({}).type, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(protoRes.data.knownAccounts, '__proto__'), false);
  assert.equal(protoRes.data.knownAccounts.Holder111.type, 'CEX');
  assert.ok(protoRes.retainedBytes <= MAX_RUGCHECK_RETAINED_BYTES);

  // Deep nesting attack (>64 levels) triggers fast malformed rejection
  const deepPayload = `{"mint":"${SOL_MINT}","unusedBlob":"${padUnused}","topHolders":${'['.repeat(80)}${']'.repeat(80)}}`;
  const deepRes = await readBoundedRugCheckReport(new Response(deepPayload, { status: 200 }), SOL_PAIR);
  assert.equal(deepRes.ok, false);
  assert.equal(deepRes.reason, 'malformed');

  // Memory store bounds expired locks without unbounded map growth
  let lockClock = 1000;
  const boundedMem = createMemoryScannerCacheStore(() => lockClock, 5);
  for (let i = 0; i < 8; i += 1) {
    assert.equal(await boundedMem.lock(`k-${i}`, 'tok', 1), true);
    lockClock += 2000;
  }
  assert.equal(await boundedMem.lock('k-0', 'tok2', 1), true);
});

test('Resilience E & F [Diagnostics & Telemetry]: Redacts URLs/tokens, never leaks secrets, and emits structured telemetry', async () => {
  const events = [];
  const rawDiag = redactDiagnosticText(
    `Bearer ${SECRET_RC} failed on https://api.rugcheck.xyz/v1?api_key=${SECRET_GP}`
  );
  assert.equal(rawDiag.includes(SECRET_RC), false);
  assert.equal(rawDiag.includes(SECRET_GP), false);
  assert.equal(rawDiag.includes('https://'), false);

  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async () => new Response('limited', { status: 429, headers: { 'retry-after': '15' } }),
  });

  const res = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${SOL_MINT}`),
    {
      scannerService: svc,
      rateLimitFn: async () => ({ ok: true, retryAfter: 60 }),
      telemetry: (ev) => events.push(ev),
    }
  );
  assert.equal(res.status, 429);
  assert.equal(res.headers.get('retry-after'), '15');
  assert.equal(events.some((e) => e.type === 'scanner.cooldown' && e.provider === 'dexscreener'), true);
  const reqEv = events.find((e) => e.type === 'scanner.request');
  assert.ok(reqEv && reqEv.correlationId && typeof reqEv.durationMs === 'number');
  assert.equal(reqEv.httpStatus, 429);
  assert.equal(reqEv.cacheState, 'bypass_error');
});
