import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { installDomShim } from './helpers/dom-shim.mjs';
import { installBrowserShims } from './helpers/storage-shim.mjs';

const dom = installDomShim();
const shims = installBrowserShims(dom, 'http://localhost:3008/dashboard');
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);
process.env.NEXT_PUBLIC_GENESIS_MINT = Keypair.generate().publicKey.toBase58();

const { act } = await import('react');
const {
  makeMockPublicKey,
  makeMockWalletContext,
  makeMockAppWalletValue,
  mountRealAuthHarness,
} = await import('./helpers/phase1_harness.tsx');

const { ADMIN_WALLET, GENESIS_MINT, TOKEN_DECIMALS } = await import('../../src/lib/config.ts');
const {
  GenesisRpcError,
  readGenesisRawBalanceCached,
  resetGenesisBalanceCachesForTests,
} = await import('../../src/server/genesis.ts');
const { resolveWalletEntitlement } = await import('../../src/server/entitlements.ts');
const { getAuthSession } = await import('../../src/server/auth.ts');

function signWithSolanaKeypair(keypair, message) {
  const pkcs8Header = Buffer.from('302e020100300506032b657004220420', 'hex');
  const seed = Buffer.from(keypair.secretKey.slice(0, 32));
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Header, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  return new Uint8Array(crypto.sign(null, Buffer.from(message, 'utf8'), privateKey));
}

function makeSignedPostRequest(keypair, url = 'http://127.0.0.1:3008/api/auth/session', ts = Date.now()) {
  const wallet = keypair.publicKey.toBase58();
  const msg = `TrenchLabs Access|POST|/api/auth/session|${ts}`;
  const sigHex = Buffer.from(signWithSolanaKeypair(keypair, msg)).toString('hex');
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'x-wallet': wallet,
      'x-timestamp': String(ts),
      'x-signature': sigHex,
    },
  });
}

test('Wallet Verification [1/6]: Local production next-start mode (ALLOW_FILE_PERSISTENCE=true without Redis) completes sign-in, blocks replay, sets HTTP-safe cookie, and fails closed without Redis or file mode', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-verif-replay-'));
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    SESSION_SECRET: process.env.SESSION_SECRET,
    ALLOW_FILE_PERSISTENCE: process.env.ALLOW_FILE_PERSISTENCE,
    TRENCH_DATA_DIR: process.env.TRENCH_DATA_DIR,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    SOLANA_RPC: process.env.SOLANA_RPC,
  };
  const origFetch = globalThis.fetch;

  process.env.NODE_ENV = 'production';
  process.env.SESSION_SECRET = 'z'.repeat(40);
  process.env.ALLOW_FILE_PERSISTENCE = 'true';
  process.env.TRENCH_DATA_DIR = tmpDir;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  process.env.SOLANA_RPC = 'https://mock-primary-rpc.local';
  resetGenesisBalanceCachesForTests();

  const kp = Keypair.generate();
  const wallet = kp.publicKey.toBase58();

  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u.includes('dexscreener.com')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              baseToken: { address: GENESIS_MINT },
              priceUsd: '0.01',
              liquidity: { usd: 50_000 },
            },
          ],
        }),
        { status: 200 }
      );
    }
    if (u.includes('mock-primary-rpc.local') || u.includes('mainnet-beta.solana.com')) {
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        mint: GENESIS_MINT,
                        tokenAmount: {
                          amount: String(BigInt(5_000) * BigInt(10 ** TOKEN_DECIMALS)),
                          uiAmount: 5000,
                          decimals: TOKEN_DECIMALS,
                        },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  try {
    const sessionRoute = await import('../../src/app/api/auth/session/route.ts');

    // 1. Plain HTTP 127.0.0.1 next-start POST mints session cleanly without Secure-cookie drop
    const req1 = makeSignedPostRequest(kp, 'http://127.0.0.1:3008/api/auth/session');
    const res1 = await sessionRoute.POST(req1);
    assert.equal(res1.status, 200);
    const json1 = await res1.json();
    assert.equal(json1.ok, true);
    assert.equal(json1.cryptoVerified, true);
    assert.equal(json1.verificationStatus, 'VERIFIED');
    assert.equal(json1.membershipTier, 'member');

    const setCookieHeader = res1.headers.get('set-cookie') || '';
    assert.equal(/;\s*secure\b/i.test(setCookieHeader), false, 'HTTP local production must not force Secure cookie');

    // 2. HTTPS forwarded production request sets Secure cookie attribute
    const httpsReq = makeSignedPostRequest(kp, 'https://trenchlabshq.xyz/api/auth/session', Date.now() + 1);
    const httpsRes = await sessionRoute.POST(httpsReq);
    assert.equal(httpsRes.status, 200);
    assert.match(httpsRes.headers.get('set-cookie') || '', /;\s*secure\b/i);

    // 3. Replaying the exact same signature is rejected with 401
    const replayRes = await sessionRoute.POST(req1);
    assert.equal(replayRes.status, 401);

    // 3b. Expired challenge timestamp (>5m old) is rejected with 400
    const expiredRes = await sessionRoute.POST(
      makeSignedPostRequest(kp, 'http://127.0.0.1:3008/api/auth/session', Date.now() - 10 * 60_000)
    );
    assert.equal(expiredRes.status, 400);

    // 3c. Invalid signature is rejected with 401
    const badSigReq = new NextRequest('http://127.0.0.1:3008/api/auth/session', {
      method: 'POST',
      headers: {
        'x-wallet': wallet,
        'x-timestamp': String(Date.now()),
        'x-signature': '00'.repeat(64),
      },
    });
    const badSigRes = await sessionRoute.POST(badSigReq);
    assert.equal(badSigRes.status, 401);

    // 4. Serverless production WITHOUT Redis AND WITHOUT ALLOW_FILE_PERSISTENCE fails closed (503)
    process.env.ALLOW_FILE_PERSISTENCE = 'false';
    const serverlessFailRes = await sessionRoute.POST(
      makeSignedPostRequest(kp, 'https://trenchlabshq.xyz/api/auth/session', Date.now() + 2)
    );
    assert.equal(serverlessFailRes.status, 503);
  } finally {
    globalThis.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetGenesisBalanceCachesForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
});

test('Wallet Verification [2/6]: RPC timeout, 429 rate-limit + cooldown recovery, invalid credentials, malformed JSON, mint mismatch, and missing ATA', async () => {
  resetGenesisBalanceCachesForTests();
  const wallet = Keypair.generate().publicKey.toBase58();
  let clock = 1_000_000;

  // 1. Timeout on primary falls back cleanly to healthy secondary endpoint (independent per-endpoint AbortController)
  const fallbackBal = await readGenesisRawBalanceCached(wallet, {
    bypassCache: true,
    timeoutMs: 60,
    now: () => clock,
    env: {
      NODE_ENV: 'test',
      NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT,
      SOLANA_RPC_FALLBACKS: 'https://slow-primary.local,https://healthy-secondary.local',
    },
    fetch: async (url, init) => {
      if (String(url).includes('slow-primary.local')) {
        return await new Promise((_, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
          });
        });
      }
      assert.equal(init?.signal?.aborted, false, 'Fallback endpoint must have a fresh un-aborted signal');
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        mint: GENESIS_MINT,
                        tokenAmount: { amount: '123456', uiAmount: 0.123456, decimals: 6 },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(fallbackBal, 123456n);

  // 2. All endpoints timeout -> GenesisRpcError('rpc_timeout')
  await assert.rejects(
    () =>
      readGenesisRawBalanceCached(wallet, {
        bypassCache: true,
        timeoutMs: 50,
        now: () => clock,
        env: { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://dead-timeout.local' },
        fetch: async (_, init) =>
          await new Promise((_, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
            });
          }),
      }),
    (err) => err instanceof GenesisRpcError && err.code === 'rpc_timeout'
  );

  // 3. 429 rate-limit triggers cooldown (skips hammered endpoint), then recovers cleanly after cooldown expires
  let rateCalls = 0;
  let rateMode = '429';
  const envRate = { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://rl-only.local' };
  const rateFetch = async () => {
    rateCalls += 1;
    if (rateMode === '429') {
      return new Response('Too many requests', { status: 429, headers: { 'Retry-After': '10' } });
    }
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: {
          value: [
            {
              account: {
                data: {
                  parsed: {
                    info: {
                      mint: GENESIS_MINT,
                      tokenAmount: { amount: '9000000', uiAmount: 9, decimals: 6 },
                    },
                  },
                },
              },
            },
          ],
        },
      }),
      { status: 200 }
    );
  };

  await assert.rejects(
    () => readGenesisRawBalanceCached(wallet, { bypassCache: true, now: () => clock, env: envRate, fetch: rateFetch }),
    (err) => err instanceof GenesisRpcError && err.code === 'rpc_rate_limited'
  );
  assert.equal(rateCalls, 1);

  // During 10s cooldown window, skips fetch and throws rpc_rate_limited without hammering RPC
  clock += 3_000;
  await assert.rejects(
    () => readGenesisRawBalanceCached(wallet, { bypassCache: true, now: () => clock, env: envRate, fetch: rateFetch }),
    (err) => err instanceof GenesisRpcError && err.code === 'rpc_rate_limited'
  );
  assert.equal(rateCalls, 1);

  // After cooldown expires and RPC recovers, verification succeeds cleanly
  clock += 10_000;
  rateMode = 'ok';
  const recovered = await readGenesisRawBalanceCached(wallet, {
    bypassCache: true,
    now: () => clock,
    env: envRate,
    fetch: rateFetch,
  });
  assert.equal(recovered, 9_000_000n);
  assert.equal(rateCalls, 2);

  // 4. Invalid RPC credentials (401/403) -> rpc_unauthorized (never 0)
  await assert.rejects(
    () =>
      readGenesisRawBalanceCached(wallet, {
        bypassCache: true,
        now: () => clock,
        env: { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://bad-key.local' },
        fetch: async () => new Response('Unauthorized', { status: 401 }),
      }),
    (err) => err instanceof GenesisRpcError && err.code === 'rpc_unauthorized'
  );

  // 5. Malformed RPC response (missing result.value / invalid amount) -> rpc_malformed (never 0)
  for (const payload of [
    JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }),
    JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      result: {
        value: [
          {
            account: {
              data: { parsed: { info: { mint: GENESIS_MINT, tokenAmount: { amount: 'bad', decimals: 6 } } } },
            },
          },
        ],
      },
    }),
  ]) {
    await assert.rejects(
      () =>
        readGenesisRawBalanceCached(wallet, {
          bypassCache: true,
          now: () => clock,
          env: { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://malformed-rpc.local' },
          fetch: async () => new Response(payload, { status: 200 }),
        }),
      (err) => err instanceof GenesisRpcError && err.code === 'rpc_malformed'
    );
  }

  // 6. Token mint mismatch inside account -> rpc_malformed
  await assert.rejects(
    () =>
      readGenesisRawBalanceCached(wallet, {
        bypassCache: true,
        now: () => clock,
        env: { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://wrong-mint.local' },
        fetch: async () =>
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                value: [
                  {
                    account: {
                      data: {
                        parsed: {
                          info: {
                            mint: 'WrongMint1111111111111111111111111111111111',
                            tokenAmount: { amount: '5000000', uiAmount: 5, decimals: 6 },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            }),
            { status: 200 }
          ),
      }),
    (err) => err instanceof GenesisRpcError && err.code === 'rpc_malformed'
  );

  // 7. Unexpected token program owner -> rpc_malformed
  await assert.rejects(
    () =>
      readGenesisRawBalanceCached(wallet, {
        bypassCache: true,
        now: () => clock,
        env: { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://wrong-prog.local' },
        fetch: async () =>
          new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                value: [
                  {
                    account: {
                      owner: '11111111111111111111111111111111',
                      data: {
                        program: 'unexpected-token-program',
                        parsed: {
                          info: {
                            mint: GENESIS_MINT,
                            tokenAmount: { amount: '5000000', uiAmount: 5, decimals: 6 },
                          },
                        },
                      },
                    },
                  },
                ],
              },
            }),
            { status: 200 }
          ),
      }),
    (err) => err instanceof GenesisRpcError && err.code === 'rpc_malformed'
  );

  // 8. Genuine missing ATA (valid RPC empty value: []) -> verified 0n
  const emptyAta = await readGenesisRawBalanceCached(wallet, {
    bypassCache: true,
    now: () => clock,
    env: { NODE_ENV: 'test', NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT, SOLANA_RPC_FALLBACKS: 'https://empty-ata.local' },
    fetch: async () =>
      new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: [] } }), { status: 200 }),
  });
  assert.equal(emptyAta, 0n);
});

test('Wallet Verification [3/6]: Insufficient balance vs verified Member vs StakePoint UNKNOWN vs INELIGIBLE vs Admin independence', async () => {
  const wallet = Keypair.generate().publicKey.toBase58();

  // 1. Insufficient balance ($5 < $25) -> NOT_ELIGIBLE ('free'), NOT UNAVAILABLE
  const freeEnt = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 500,
    mockPriceUsd: 0.01,
  });
  assert.equal(freeEnt.tier, 'free');
  assert.equal(freeEnt.verificationStatus, 'NOT_ELIGIBLE');
  assert.equal(freeEnt.diagnosticCode, null);

  // 2. Sufficient holding ($50 >= $25) -> VERIFIED ('member')
  const memberEnt = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 5_000,
    mockPriceUsd: 0.01,
  });
  assert.equal(memberEnt.tier, 'member');
  assert.equal(memberEnt.verificationStatus, 'VERIFIED');

  // 3. StakePoint RPC UNKNOWN vs INELIGIBLE on temporary DB seed
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-verif-sp-'));
  const prevDataDir = process.env.TRENCH_DATA_DIR;
  process.env.TRENCH_DATA_DIR = tmpDir;
  try {
    const db = await import('../../src/server/db.ts');
    const stakedWallet = Keypair.generate().publicKey.toBase58();
    await db.createStakeIfAbsent({
      wallet_address: stakedWallet,
      amount_raw: String(BigInt(20_000) * BigInt(10 ** TOKEN_DECIMALS)),
      tx_signature: '5' + '1'.repeat(87),
      staked_at: '2026-12-01T00:00:00.000Z',
      unlocks_at: '2027-02-01T00:00:00.000Z',
      token_mint: GENESIS_MINT,
      deposit_usd_micros: '200000000',
      pool_address: 'Pool111111111111111111111111111111111111111',
      stake_pda: 'Stake11111111111111111111111111111111111111',
      lockup_seconds: String(60 * 86400),
      verification_commitment: 'finalized',
    });

    const spUnknown = await resolveWalletEntitlement(stakedWallet, {
      mockHoldingTokens: 0,
      mockPriceUsd: 0.01,
      verifyLiveStakePosition: async () => ({
        status: 'UNKNOWN',
        eligible: false,
        stakedRaw: 0n,
        remainingQualifyingUsdMicros: 0n,
        authoritativeStakedAtIso: null,
        authoritativeUnlocksAtIso: null,
        daysRemaining: 0,
        activeStakeCount: 0,
        reason: 'Stake RPC unavailable',
      }),
    });
    assert.equal(spUnknown.tier, 'unknown');
    assert.equal(spUnknown.stakeStatus, 'UNKNOWN');
    assert.equal(spUnknown.verificationStatus, 'UNAVAILABLE');
    assert.equal(spUnknown.diagnosticCode, 'stakepoint_unavailable');

    const spIneligible = await resolveWalletEntitlement(stakedWallet, {
      mockHoldingTokens: 0,
      mockPriceUsd: 0.01,
      verifyLiveStakePosition: async () => ({
        status: 'INELIGIBLE',
        eligible: false,
        stakedRaw: 0n,
        remainingQualifyingUsdMicros: 0n,
        authoritativeStakedAtIso: null,
        authoritativeUnlocksAtIso: null,
        daysRemaining: 0,
        activeStakeCount: 0,
        reason: 'Position withdrawn on-chain',
      }),
    });
    assert.equal(spIneligible.tier, 'free');
    assert.equal(spIneligible.stakeStatus, 'INELIGIBLE');
    assert.equal(spIneligible.verificationStatus, 'NOT_ELIGIBLE');

    // 4. Admin remains authorized during oracle outage even when membershipTier === 'unknown'
    const adminUnknown = await resolveWalletEntitlement(ADMIN_WALLET, {
      mockHoldingTokens: 0,
      mockPriceUsd: 0,
    });
    assert.equal(adminUnknown.isAdmin, true);
    assert.equal(adminUnknown.tier, 'unknown');
    assert.equal(adminUnknown.permissions.canAccessAdmin, true);
    assert.equal(adminUnknown.permissions.canAccessTerminal, true);
  } finally {
    if (prevDataDir === undefined) delete process.env.TRENCH_DATA_DIR;
    else process.env.TRENCH_DATA_DIR = prevDataDir;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
});

test('Wallet Verification [4/6]: Concurrent single-flight balance reads coalesce to 1 RPC request without duplicating failures', async () => {
  resetGenesisBalanceCachesForTests();
  const prevEnv = { SOLANA_RPC: process.env.SOLANA_RPC, SOLANA_RPC_FALLBACKS: process.env.SOLANA_RPC_FALLBACKS };
  const origFetch = globalThis.fetch;
  delete process.env.SOLANA_RPC_FALLBACKS;
  process.env.SOLANA_RPC = 'https://coalesce-rpc.local';

  let rpcHits = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('coalesce-rpc.local')) {
      rpcHits += 1;
      await new Promise((r) => setTimeout(r, 25));
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        mint: GENESIS_MINT,
                        tokenAmount: { amount: '777000', uiAmount: 0.777, decimals: 6 },
                      },
                    },
                  },
                },
              },
            ],
          },
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({}), { status: 404 });
  };

  try {
    const owner = Keypair.generate().publicKey.toBase58();
    const results = await Promise.all([
      readGenesisRawBalanceCached(owner),
      readGenesisRawBalanceCached(owner),
      readGenesisRawBalanceCached(owner),
      readGenesisRawBalanceCached(owner),
    ]);
    assert.equal(rpcHits, 1, 'Concurrent balance verification calls must coalesce into 1 RPC call');
    assert.deepEqual(results, [777000n, 777000n, 777000n, 777000n]);
  } finally {
    globalThis.fetch = origFetch;
    if (prevEnv.SOLANA_RPC === undefined) delete process.env.SOLANA_RPC;
    else process.env.SOLANA_RPC = prevEnv.SOLANA_RPC;
    if (prevEnv.SOLANA_RPC_FALLBACKS === undefined) delete process.env.SOLANA_RPC_FALLBACKS;
    else process.env.SOLANA_RPC_FALLBACKS = prevEnv.SOLANA_RPC_FALLBACKS;
    resetGenesisBalanceCachesForTests();
  }
});

test('Wallet Verification [5/6]: Stale session cookie wallet mismatch & WalletContext / AuthProvider wallet switch + recovery', async () => {
  const kpA = Keypair.generate();
  const kpB = Keypair.generate();
  const walletA = kpA.publicKey.toBase58();
  const walletB = kpB.publicKey.toBase58();

  // Stale session bound to Wallet A cannot authenticate Wallet B on GET /api/verification/status
  const prevSecret = process.env.SESSION_SECRET;
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.SESSION_SECRET = 'y'.repeat(40);
  process.env.NODE_ENV = 'test';
  try {
    const auth = await import('../../src/server/auth.ts');
    const verStatusRoute = await import('../../src/app/api/verification/status/route.ts');
    const tokenA = auth.signSession(walletA);
    const parsed = await getAuthSession(
      new NextRequest('http://localhost/api/verification/status', {
        headers: { cookie: `trench_session=${encodeURIComponent(tokenA)}` },
      })
    );
    assert.equal(parsed?.wallet, walletA);

    const crossWalletRes = await verStatusRoute.GET(
      new NextRequest(`http://localhost/api/verification/status?wallet=${walletB}`, {
        headers: { cookie: `trench_session=${encodeURIComponent(tokenA)}` },
      })
    );
    assert.equal(crossWalletRes.status, 403);
  } finally {
    if (prevSecret === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prevSecret;
    process.env.NODE_ENV = prevNodeEnv;
  }

  // AuthProvider handles wrapped { signature }, 503 outage -> recovery, and concurrent wallet switch isolation
  shims.localStorage.clear();
  shims.sessionStorage.clear();
  const origFetch = globalThis.fetch;
  let postMode = '503_outage';
  let gateResolve = null;

  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const m = (init.method || 'GET').toUpperCase();
    if (u.includes('/api/auth/session') && m === 'GET') {
      if (postMode === 'recovered_member') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            authenticated: true,
            cryptoVerified: true,
            wallet: walletA,
            tier: 'member',
            dashboardTier: 'member',
            entitlement: { isAdmin: false, tier: 'member' },
          }),
        };
      }
      return { ok: false, status: 401, json: async () => ({ authenticated: false, cryptoVerified: false }) };
    }
    if (u.includes('/api/auth/session') && m === 'POST') {
      if (postMode === '503_outage') {
        return { ok: false, status: 503, json: async () => ({ ok: false, error: 'Replay store unavailable' }) };
      }
      if (postMode === 'slow_concurrent') {
        await new Promise((r) => {
          gateResolve = r;
        });
        return { ok: true, status: 200, json: async () => ({ ok: true, wallet: walletA }) };
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, wallet: walletA }) };
    }
    if (u.includes('/api/alphas')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, balance: 5000, tier: 'LAB_MEMBER', isAdmin: false, items: [] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };

  // Return adapter-wrapped { signature: Uint8Array } to verify signature unwrapping
  const signImpl = async () => ({ signature: new Uint8Array(64).fill(7) });
  const harness = await mountRealAuthHarness({
    solanaWallet: makeMockWalletContext({
      connected: true,
      publicKey: makeMockPublicKey(walletA),
      signMessage: signImpl,
    }),
    appWallet: makeMockAppWalletValue({
      connected: true,
      publicKeyBase58: walletA,
      shortAddress: 'Wall...etAA',
      demoPreset: 'live',
    }),
  });

  try {
    await harness.flush(35);
    await act(async () => {
      await harness.auth.requestUnlockSignature();
    });
    assert.equal(harness.auth.verificationState, 'VERIFICATION_FAILED');
    assert.equal(harness.auth.verificationError, 'Verification unavailable. Try again.');

    // Service recovers -> retry succeeds & clears error
    postMode = 'recovered_member';
    await act(async () => {
      await harness.auth.requestUnlockSignature();
    });
    assert.equal(harness.auth.verificationState, 'VERIFIED');
    assert.equal(harness.auth.verificationError, null);
    assert.equal(harness.auth.authSession.tier, 'member');

    // Concurrent verification switched from Wallet A to Wallet B clears error & never lets A overwrite B
    postMode = 'slow_concurrent';
    let inflightReq;
    await act(async () => {
      inflightReq = harness.auth.requestUnlockSignature();
      await new Promise((r) => setTimeout(r, 10));
    });
    postMode = '503_outage';
    await harness.update({
      solanaWallet: makeMockWalletContext({
        connected: true,
        publicKey: makeMockPublicKey(walletB),
        signMessage: signImpl,
      }),
      appWallet: makeMockAppWalletValue({
        connected: true,
        publicKeyBase58: walletB,
        shortAddress: 'Wall...etBB',
        demoPreset: 'live',
      }),
    });
    if (gateResolve) gateResolve();
    await act(async () => {
      await inflightReq;
    });
    await harness.flush(30);
    assert.equal(harness.auth.authSession.walletAddress, walletB);
    assert.equal(harness.auth.authSession.cryptoVerified, false);
    assert.equal(harness.auth.verificationError, null);
  } finally {
    await harness.unmount();
    globalThis.fetch = origFetch;
  }
});

test('Wallet Verification [6/6]: Admin POST /api/verification/session & /notifications remain authorized even when price oracle outage marks membershipTier=unknown', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-verif-admin-'));
  const prevEnv = {
    TRENCH_DATA_DIR: process.env.TRENCH_DATA_DIR,
    SESSION_SECRET: process.env.SESSION_SECRET,
    NODE_ENV: process.env.NODE_ENV,
    ALLOW_FILE_PERSISTENCE: process.env.ALLOW_FILE_PERSISTENCE,
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
    SOLANA_RPC: process.env.SOLANA_RPC,
  };
  const origFetch = globalThis.fetch;

  process.env.TRENCH_DATA_DIR = tmpDir;
  process.env.SESSION_SECRET = 'k'.repeat(40);
  process.env.NODE_ENV = 'test';
  process.env.ALLOW_FILE_PERSISTENCE = 'true';
  process.env.TELEGRAM_BOT_TOKEN = '123456:ADMIN_INDEP_TOKEN';
  process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
  process.env.SOLANA_RPC = 'https://admin-indep-rpc.local';
  resetGenesisBalanceCachesForTests();

  // Oracle down (404 / empty pairs), RPC returns 0 -> membershipTier === 'unknown' while isAdmin === true
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('admin-indep-rpc.local') || s.includes('mainnet-beta.solana.com')) {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: [] } }), { status: 200 });
    }
    return new Response(JSON.stringify({ pairs: null }), { status: 200 });
  };

  try {
    const auth = await import('../../src/server/auth.ts');
    const verSessionRoute = await import('../../src/app/api/verification/session/route.ts');
    const verNotifRoute = await import('../../src/app/api/verification/notifications/route.ts');
    const adminCookie = `trench_session=${auth.signSession(ADMIN_WALLET, 3600)}`;

    const sessRes = await verSessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    );
    assert.equal(sessRes.status, 200, 'Admin must not be blocked with 503 during oracle unknown state');

    const notifRes = await verNotifRoute.POST(
      new NextRequest('http://localhost/api/verification/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: adminCookie },
        body: JSON.stringify({ enabled: true }),
      })
    );
    // Returns 400 telegram_not_connected (not 503 entitlement_unavailable), proving Admin passed entitlement gate
    assert.equal(notifRes.status, 400);
    const notifJson = await notifRes.json();
    assert.equal(notifJson.error, 'telegram_not_connected');
  } finally {
    globalThis.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    resetGenesisBalanceCachesForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
});
