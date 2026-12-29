import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';

const tmpDir = useIsolatedDataDir('trench-auth-hardening-');
const PKCS8_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');

const adminKp = Keypair.generate();
const ADMIN_PUB = adminKp.publicKey.toBase58();
const walletAKp = Keypair.generate();
const WALLET_A = walletAKp.publicKey.toBase58();
const walletBKp = Keypair.generate();
const WALLET_B = walletBKp.publicKey.toBase58();

const savedEnv = {
  ADMIN_WALLET: process.env.ADMIN_WALLET,
  SESSION_SECRET: process.env.SESSION_SECRET,
  NODE_ENV: process.env.NODE_ENV,
  ALLOW_FILE_PERSISTENCE: process.env.ALLOW_FILE_PERSISTENCE,
  LEGACY_SESSION_SUNSET_EPOCH_SEC: process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
  TELEGRAM_MEMBER_GROUP_ID: process.env.TELEGRAM_MEMBER_GROUP_ID,
  TELEGRAM_PRO_GROUP_ID: process.env.TELEGRAM_PRO_GROUP_ID,
  SOLANA_RPC: process.env.SOLANA_RPC,
};

process.env.ADMIN_WALLET = ADMIN_PUB;
process.env.SESSION_SECRET = 'auth-hardening-test-secret-0123456789abcdef';
process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.TELEGRAM_BOT_TOKEN = '999888:HARDEN_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'harden-webhook-secret-value';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-100111222333';
process.env.TELEGRAM_PRO_GROUP_ID = '-100444555666';
process.env.SOLANA_RPC = 'https://mock-auth-rpc.local';
process.env.NEXT_PUBLIC_GENESIS_MINT = Keypair.generate().publicKey.toBase58();
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const { GENESIS_MINT, TOKEN_DECIMALS } = await import('../../src/lib/config.ts');
const auth = await import('../../src/server/auth.ts');
const genesis = await import('../../src/server/genesis.ts');
const price = await import('../../src/server/price.ts');
const sessionRoute = await import('../../src/app/api/auth/session/route.ts');
const alphasRoute = await import('../../src/app/api/alphas/route.ts');
const stakeStatusRoute = await import('../../src/app/api/stake/status/route.ts');
const stakeConfirmRoute = await import('../../src/app/api/stake/confirm/route.ts');
const favoritesRoute = await import('../../src/app/api/favorites/route.ts');
const verStatusRoute = await import('../../src/app/api/verification/status/route.ts');
const verSessionRoute = await import('../../src/app/api/verification/session/route.ts');
const verNotifRoute = await import('../../src/app/api/verification/notifications/route.ts');
const tgLinkRoute = await import('../../src/app/api/telegram/link/route.ts');
const alphaSubmissionsRoute = await import('../../src/app/api/alpha-submissions/route.ts');
const challengeRoute = await import('../../src/app/api/campaigns/[id]/challenge/route.ts');
const adminLedgerRoute = await import('../../src/app/api/admin/ledger/route.ts');
const adminLedgerByIdRoute = await import('../../src/app/api/admin/ledger/[id]/route.ts');
const campaignByIdRoute = await import('../../src/app/api/campaigns/[id]/route.ts');
const adminCampaignSubmissionByIdRoute = await import(
  '../../src/app/api/admin/campaigns/submissions/[submissionId]/route.ts'
);
const campaignsData = await import('../../src/server/campaigns-data.ts');

function signEd25519(keypair, msg) {
  const privKey = crypto.createPrivateKey({
    key: Buffer.concat([PKCS8_PREFIX, Buffer.from(keypair.secretKey.slice(0, 32))]),
    format: 'der',
    type: 'pkcs8',
  });
  return Buffer.from(crypto.sign(null, Buffer.from(msg, 'utf8'), privKey)).toString('hex');
}

function makeWalletHeaders(kp, urlStr, method, ts = Date.now(), walletOverride) {
  const parsed = new URL(urlStr);
  const wallet = walletOverride ?? kp.publicKey.toBase58();
  const msg = ['TrenchLabs Access', method.toUpperCase(), parsed.pathname + parsed.search, ts].join('|');
  const sig = signEd25519(kp, msg);
  return {
    'x-wallet': wallet,
    'x-timestamp': String(ts),
    'x-signature': sig,
  };
}

function makeAdminRequest(kp, urlStr, method, rawBody = '', ts = Date.now()) {
  const parsed = new URL(urlStr);
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const msg = ['TrenchLabs Admin', method.toUpperCase(), parsed.pathname + parsed.search, ts, bodyHash].join('|');
  const sig = signEd25519(kp, msg);
  return new NextRequest(urlStr, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-admin-wallet': kp.publicKey.toBase58(),
      'x-admin-timestamp': String(ts),
      'x-admin-signature': sig,
    },
    ...(rawBody ? { body: rawBody } : {}),
  });
}

const mockBalancesRaw = new Map();
const mockRedisStore = new Map();
let redisOutage = false;

function installMocks() {
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);

    // Optional Upstash REST mock
    if (u.includes('mock-upstash.local')) {
      if (redisOutage) {
        return new Response(JSON.stringify({ error: 'Redis unreachable' }), { status: 503 });
      }
      const cmd = JSON.parse(String(init.body || '[]'));
      const op = String(cmd[0] || '').toUpperCase();
      if (op === 'GET') {
        const entry = mockRedisStore.get(String(cmd[1]));
        if (!entry || entry.exp <= Date.now()) {
          mockRedisStore.delete(String(cmd[1]));
          return new Response(JSON.stringify({ result: null }), { status: 200 });
        }
        return new Response(JSON.stringify({ result: entry.val }), { status: 200 });
      }
      if (op === 'SET') {
        const key = String(cmd[1]);
        const val = String(cmd[2]);
        const hasNx = cmd.includes('NX');
        const exIdx = cmd.indexOf('EX');
        const ttlSec = exIdx >= 0 ? Number(cmd[exIdx + 1]) : 3600;
        const existing = mockRedisStore.get(key);
        if (hasNx && existing && existing.exp > Date.now()) {
          return new Response(JSON.stringify({ result: null }), { status: 200 });
        }
        mockRedisStore.set(key, { val, exp: Date.now() + ttlSec * 1000 });
        return new Response(JSON.stringify({ result: 'OK' }), { status: 200 });
      }
      if (op === 'EVAL') {
        return new Response(JSON.stringify({ result: 1 }), { status: 200 });
      }
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    }

    if (u.includes('mock-auth-rpc.local') || u.includes('mainnet-beta.solana.com')) {
      const parsed = JSON.parse(String(init.body || '{}'));
      const owner = parsed?.params?.[0];
      const rawAmount = mockBalancesRaw.get(owner) ?? '0';
      const value =
        BigInt(rawAmount) > BigInt(0)
          ? [
              {
                account: {
                  owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
                  data: {
                    program: 'spl-token-2022',
                    parsed: {
                      info: {
                        mint: GENESIS_MINT,
                        tokenAmount: {
                          amount: String(rawAmount),
                          decimals: TOKEN_DECIMALS,
                          uiAmount: Number(rawAmount) / 10 ** TOKEN_DECIMALS,
                        },
                      },
                    },
                  },
                },
              },
            ]
          : [];
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value } }), { status: 200 });
    }

    if (u.includes('dexscreener.com')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              baseToken: { address: GENESIS_MINT, symbol: 'TOKEN', name: 'Access Token' },
              priceUsd: '0.01',
              liquidity: { usd: 250_000 },
              volume: { h24: 100_000 },
              marketCap: 1_000_000,
              fdv: 1_000_000,
            },
          ],
        }),
        { status: 200 }
      );
    }

    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };
}

test.after(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
});

test('F1: Timestamp boundaries, future skew rejection, atomic concurrent replay lock & TTL coverage across wallet + admin auth', async () => {
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
  mockBalancesRaw.set(WALLET_A, String(BigInt(5_000) * BigInt(10 ** TOKEN_DECIMALS))); // Member
  mockRedisStore.clear();
  redisOutage = false;
  installMocks();

  assert.ok(
    auth.REPLAY_LOCK_TTL_SEC * 1000 >= auth.MAX_TIMESTAMP_DRIFT_MS + auth.MAX_FUTURE_TIMESTAMP_SKEW_MS,
    'Replay lock TTL must cover complete past + future signature validity window'
  );

  // 1. Current valid timestamp -> 200
  const okRes = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
    })
  );
  assert.equal(okRes.status, 200);

  // 2. Maximum accepted future skew (+55s <= 60s) -> 200
  const nearFutureTs = Date.now() + 55_000;
  const nearFutureRes = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', nearFutureTs),
    })
  );
  assert.equal(nearFutureRes.status, 200);

  // 3. Future timestamp beyond +60s allowed skew -> rejected on session, wallet headers, and Admin auth
  const overFutureTs = Date.now() + 65_000;
  const overFutureSession = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', overFutureTs),
    })
  );
  assert.equal(overFutureSession.status, 400);

  const overFutureWalletHeader = auth.verifyWalletAuth(
    new NextRequest('http://127.0.0.1:3009/api/alphas', {
      method: 'GET',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/alphas', 'GET', overFutureTs),
    })
  );
  assert.equal(overFutureWalletHeader.ok, false);

  const overFutureAdmin = await auth.verifyAdminAuth(
    makeAdminRequest(adminKp, 'http://127.0.0.1:3009/api/alphas', 'POST', '{}', overFutureTs),
    '{}'
  );
  assert.equal(overFutureAdmin.authorized, false);

  // 4. Expired timestamp (> 5 min past) -> rejected on session + Admin auth
  const expiredTs = Date.now() - (auth.MAX_TIMESTAMP_DRIFT_MS + 5_000);
  const expiredSession = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', expiredTs),
    })
  );
  assert.equal(expiredSession.status, 400);

  const expiredAdmin = await auth.verifyAdminAuth(
    makeAdminRequest(adminKp, 'http://127.0.0.1:3009/api/alphas', 'POST', '{}', expiredTs),
    '{}'
  );
  assert.equal(expiredAdmin.authorized, false);

  // 5. Replayed Admin signature -> second request rejected
  const validAdminReq = makeAdminRequest(adminKp, 'http://127.0.0.1:3009/api/alphas', 'POST', '{"ok":1}');
  const adminFirst = await auth.verifyAdminAuth(validAdminReq, '{"ok":1}');
  const adminSecond = await auth.verifyAdminAuth(validAdminReq, '{"ok":1}');
  assert.equal(adminFirst.authorized, true);
  assert.equal(adminSecond.authorized, false);
  assert.match(adminSecond.error || '', /replay/i);

  // 6. Concurrent duplicate POST /api/auth/session requests -> strictly 1 succeeds, 1 rejected (with Redis KV lock!)
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.local';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-kv-token';
  try {
    const concurrentHeaders = makeWalletHeaders(
      walletAKp,
      'http://127.0.0.1:3009/api/auth/session',
      'POST',
      Date.now()
    );
    const [r1, r2] = await Promise.all([
      sessionRoute.POST(
        new NextRequest('http://127.0.0.1:3009/api/auth/session', {
          method: 'POST',
          headers: concurrentHeaders,
        })
      ),
      sessionRoute.POST(
        new NextRequest('http://127.0.0.1:3009/api/auth/session', {
          method: 'POST',
          headers: concurrentHeaders,
        })
      ),
    ]);
    const statuses = [r1.status, r2.status].sort();
    assert.deepEqual(statuses, [200, 401], 'Concurrent replay of same signature must allow strictly 1 authentication');

    // Verify Redis replay key TTL covers complete past+future validity window
    const sessionLockEntry = [...mockRedisStore.entries()].find(([k]) => k.startsWith('session-replay:'));
    assert.ok(sessionLockEntry, 'Redis replay lock key must be created');
    assert.ok(
      sessionLockEntry[1].exp - Date.now() >= 400_000,
      'Redis replay lock expiry must cover complete 360s past+future signature window'
    );

    // 7. Production Redis outage fails closed (503) for session & false for Admin
    process.env.NODE_ENV = 'production';
    redisOutage = true;
    const outageSession = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
      })
    );
    assert.equal(outageSession.status, 503);
    const outageAdmin = await auth.verifyAdminAuth(
      makeAdminRequest(adminKp, 'http://127.0.0.1:3009/api/alphas', 'POST', '{"x":2}'),
      '{"x":2}'
    );
    assert.equal(outageAdmin.authorized, false);
  } finally {
    redisOutage = false;
    process.env.NODE_ENV = 'test';
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('F2: Session jti issuance, logout revocation, wallet switching, legacy migration sunset, expiry & outage fail-closed', async () => {
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
  mockBalancesRaw.set(WALLET_A, String(BigInt(5_000) * BigInt(10 ** TOKEN_DECIMALS)));
  mockBalancesRaw.set(WALLET_B, '0');
  mockRedisStore.clear();
  redisOutage = false;
  installMocks();

  // 1. Successful session creation mints 3-part token with distinct random jti
  const loginRes1 = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
    })
  );
  assert.equal(loginRes1.status, 200);
  const tokA1 = loginRes1.cookies.get('trench_session')?.value;
  assert.ok(tokA1 && tokA1.split('.')[0].split('|').length === 3, 'New session token must include wallet|exp|jti');

  const parsedA1 = auth.verifySessionTokenWithExpiry(tokA1);
  assert.ok(parsedA1?.jti && parsedA1.jti.length >= 16);

  const loginRes2 = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
    })
  );
  const tokA2 = loginRes2.cookies.get('trench_session')?.value;
  const parsedA2 = auth.verifySessionTokenWithExpiry(tokA2);
  assert.notEqual(parsedA1.jti, parsedA2.jti, 'Each session must receive a unique random jti');

  // 2. Authenticated GET succeeds with valid token
  const authGet = await sessionRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      headers: { cookie: `trench_session=${encodeURIComponent(tokA2)}` },
    })
  );
  assert.equal(authGet.status, 200);
  assert.equal((await authGet.json()).wallet, WALLET_A);

  // 3. Logout (DELETE /api/auth/session) revokes server-side BEFORE clearing cookie
  const logoutRes = await sessionRoute.DELETE(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'DELETE',
      headers: { cookie: `trench_session=${encodeURIComponent(tokA2)}` },
    })
  );
  assert.equal(logoutRes.status, 200);

  // 4. Reusing captured tokA2 after logout fails immediately everywhere
  const replayGetAfterLogout = await sessionRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      headers: { cookie: `trench_session=${encodeURIComponent(tokA2)}` },
    })
  );
  assert.equal(replayGetAfterLogout.status, 401);
  assert.equal(await auth.verifySessionTokenAsync(tokA2), null);

  const mutatingAfterLogout = await favoritesRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/favorites', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `trench_session=${encodeURIComponent(tokA2)}`,
      },
      body: JSON.stringify({ id: 'call-1', kind: 'ALPHA', active: true }),
    })
  );
  assert.equal(mutatingAfterLogout.status, 401);

  // 5. Wallet A switching to Wallet B via POST (carrying A cookie) invalidates Wallet A token immediately
  const switchRes = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: {
        ...makeWalletHeaders(walletBKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
        cookie: `trench_session=${encodeURIComponent(tokA1)}`,
      },
    })
  );
  assert.equal(switchRes.status, 200);
  const tokB = switchRes.cookies.get('trench_session')?.value;
  assert.equal((await auth.verifySessionTokenAsync(tokA1))?.wallet ?? null, null, 'Previous wallet session must be revoked on switch');
  assert.equal((await auth.verifySessionTokenAsync(tokB))?.wallet, WALLET_B);

  // 6. Wallet A token cannot authenticate requests claiming Wallet B
  const freshARes = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
    })
  );
  const freshTokA = freshARes.cookies.get('trench_session')?.value;
  const crossWalletStatus = await verStatusRoute.GET(
    new NextRequest(`http://127.0.0.1:3009/api/verification/status?wallet=${WALLET_B}`, {
      headers: { cookie: `trench_session=${encodeURIComponent(freshTokA)}` },
    })
  );
  assert.equal(crossWalletStatus.status, 403);

  // 7. Expired session rejected
  const expiredTok = auth.signSession(WALLET_A, -60);
  assert.equal(await auth.verifySessionTokenAsync(expiredTok), null);

  // 8. Legacy 2-part session migration bounded by sunset deadline
  const nowSec = Math.floor(Date.now() / 1000);
  process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC = String(nowSec + 600);
  const legacyPayload = `${WALLET_A}|${nowSec + 300}`;
  const legacyHmac = crypto
    .createHmac('sha256', process.env.SESSION_SECRET)
    .update(legacyPayload)
    .digest('hex');
  const legacyTok = `${legacyPayload}.${legacyHmac}`;
  assert.equal((await auth.verifySessionTokenAsync(legacyTok))?.wallet, WALLET_A, 'Bounded legacy token accepted before sunset');

  // Legacy token exceeding sunset ceiling rejected
  const longLegacyPayload = `${WALLET_A}|${nowSec + 7200}`;
  const longLegacyHmac = crypto
    .createHmac('sha256', process.env.SESSION_SECRET)
    .update(longLegacyPayload)
    .digest('hex');
  assert.equal(
    await auth.verifySessionTokenAsync(`${longLegacyPayload}.${longLegacyHmac}`),
    null,
    'Legacy token with exp beyond sunset must be rejected'
  );

  // Legacy token rejected immediately once sunset passes
  process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC = String(nowSec - 10);
  assert.equal(await auth.verifySessionTokenAsync(legacyTok), null, 'Legacy token rejected once sunset passed');
  delete process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC;

  // 9. Concurrent logout + authenticated request & production revocation outage fails closed
  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.local';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-kv-token';
  process.env.NODE_ENV = 'production';
  try {
    const prodLogin = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
      })
    );
    assert.equal(prodLogin.status, 200);
    const prodTok = prodLogin.cookies.get('trench_session')?.value;

    const [logoutR, checkR] = await Promise.all([
      sessionRoute.DELETE(
        new NextRequest('http://127.0.0.1:3009/api/auth/session', {
          method: 'DELETE',
          headers: { cookie: `trench_session=${encodeURIComponent(prodTok)}` },
        })
      ),
      sessionRoute.GET(
        new NextRequest('http://127.0.0.1:3009/api/auth/session', {
          headers: { cookie: `trench_session=${encodeURIComponent(prodTok)}` },
        })
      ),
    ]);
    assert.equal(logoutR.status, 200);
    assert.ok([200, 401].includes(checkR.status));
    // Immediately after logout resolves, token MUST fail
    const postLogoutCheck = await sessionRoute.GET(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        headers: { cookie: `trench_session=${encodeURIComponent(prodTok)}` },
      })
    );
    assert.equal(postLogoutCheck.status, 401);

    // Outage fails closed on check & revoke
    const prodLogin2 = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
      })
    );
    const prodTok2 = prodLogin2.cookies.get('trench_session')?.value;
    redisOutage = true;
    const outageGet = await sessionRoute.GET(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        headers: { cookie: `trench_session=${encodeURIComponent(prodTok2)}` },
      })
    );
    assert.equal(outageGet.status, 401, 'Session check must fail closed during production revocation store outage');
    const outageDel = await sessionRoute.DELETE(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'DELETE',
        headers: { cookie: `trench_session=${encodeURIComponent(prodTok2)}` },
      })
    );
    assert.equal(outageDel.status, 503, 'DELETE must report 503 when revocation store is unavailable in production');
  } finally {
    redisOutage = false;
    process.env.NODE_ENV = 'test';
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('F3: Read-only signed headers remain allowed on GET while ALL mutating endpoints reject reusable signed headers and accept valid session cookies', async () => {
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
  mockBalancesRaw.set(WALLET_A, String(BigInt(5_000) * BigInt(10 ** TOKEN_DECIMALS)));
  mockRedisStore.clear();
  redisOutage = false;
  installMocks();

  // 1. Valid read-only GET signed-header requests succeed
  const getAlphasRes = await alphasRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/alphas', {
      method: 'GET',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/alphas', 'GET'),
    })
  );
  assert.equal(getAlphasRes.status, 200);

  const getStakeStatusRes = await stakeStatusRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/stake/status', {
      method: 'GET',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/stake/status', 'GET'),
    })
  );
  assert.equal(getStakeStatusRes.status, 200);

  const getTgLinkRes = await tgLinkRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/telegram/link', {
      method: 'GET',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/telegram/link', 'GET'),
    })
  );
  assert.equal(getTgLinkRes.status, 200);

  // 2. Expired signed-header request fails
  const expiredHeaderRes = await alphasRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/alphas', {
      method: 'GET',
      headers: makeWalletHeaders(
        walletAKp,
        'http://127.0.0.1:3009/api/alphas',
        'GET',
        Date.now() - (auth.MAX_TIMESTAMP_DRIFT_MS + 10_000)
      ),
    })
  );
  assert.equal(expiredHeaderRes.status, 401);

  // 3. Cross-wallet signed-header reuse fails
  const forgedWalletHeaderRes = await alphasRoute.GET(
    new NextRequest('http://127.0.0.1:3009/api/alphas', {
      method: 'GET',
      headers: makeWalletHeaders(
        walletBKp,
        'http://127.0.0.1:3009/api/alphas',
        'GET',
        Date.now(),
        WALLET_A // signed by walletB, claiming walletA
      ),
    })
  );
  assert.equal(forgedWalletHeaderRes.status, 401);

  // 4. Signed-header requests against mutating endpoints are strictly rejected (401)
  const mutatingHeaderChecks = await Promise.all([
    favoritesRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/favorites', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/favorites', 'POST'),
        },
        body: JSON.stringify({ id: 'call-1', kind: 'ALPHA', active: true }),
      })
    ),
    favoritesRoute.DELETE(
      new NextRequest('http://127.0.0.1:3009/api/favorites?id=call-1&kind=ALPHA', {
        method: 'DELETE',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/favorites?id=call-1&kind=ALPHA', 'DELETE'),
      })
    ),
    verSessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/verification/session', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/verification/session', 'POST'),
        },
        body: JSON.stringify({ target_tier: 'member' }),
      })
    ),
    verNotifRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/verification/notifications', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/verification/notifications', 'POST'),
        },
        body: JSON.stringify({ enabled: true }),
      })
    ),
    tgLinkRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/telegram/link', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/telegram/link', 'POST'),
      })
    ),
    tgLinkRoute.DELETE(
      new NextRequest('http://127.0.0.1:3009/api/telegram/link', {
        method: 'DELETE',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/telegram/link', 'DELETE'),
      })
    ),
    stakeConfirmRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/stake/confirm', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/stake/confirm', 'POST'),
        },
        body: JSON.stringify({ tx_signature: '5'.repeat(88) }),
      })
    ),
    // Even with a fresh Idempotency-Key, signed headers cannot authorize POST /api/alpha-submissions
    alphaSubmissionsRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/alpha-submissions', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': crypto.randomUUID(),
          ...makeWalletHeaders(adminKp, 'http://127.0.0.1:3009/api/alpha-submissions', 'POST'),
        },
        body: JSON.stringify({ chain: 'SOLANA', ca: WALLET_A, ticker: 'TEST', xUrl: 'https://x.com/a/status/1', websiteUrl: 'https://example.org' }),
      })
    ),
    challengeRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/campaigns/camp-1/challenge', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/campaigns/camp-1/challenge', 'POST'),
        },
        body: JSON.stringify({ walletAddress: WALLET_A }),
      }),
      { params: Promise.resolve({ id: 'camp-1' }) }
    ),
  ]);

  for (const r of mutatingHeaderChecks) {
    assert.equal(r.status, 401, `Expected 401 when sending signed headers to mutating endpoint (${r.url}), got ${r.status}`);
  }

  // 5. Valid cookie-authenticated mutation succeeds, while revoked cookie fails (401)
  const loginRes = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
    })
  );
  assert.equal(loginRes.status, 200);
  const cookiePair = `trench_session=${encodeURIComponent(loginRes.cookies.get('trench_session').value)}`;

  const cookieTgLinkRes = await tgLinkRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/telegram/link', {
      method: 'POST',
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(cookieTgLinkRes.status, 200);

  const cookieFavRes = await favoritesRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/favorites', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookiePair },
      body: JSON.stringify({ id: 'raid-1', kind: 'RAID', active: true }),
    })
  );
  assert.equal(cookieFavRes.status, 200);

  // Revoke session and verify mutating endpoint immediately rejects
  const delRes = await sessionRoute.DELETE(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'DELETE',
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(delRes.status, 200);

  const revokedFavRes = await favoritesRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/favorites', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: cookiePair },
      body: JSON.stringify({ id: 'raid-2', kind: 'RAID', active: true }),
    })
  );
  assert.equal(revokedFavRes.status, 401);
});

test('FIX 1: Logout revocation retains cookie on 503 outage, revokes on Redis recovery, and blocks wallet switch on revocation failure', async () => {
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
  mockBalancesRaw.set(WALLET_A, String(BigInt(5_000) * BigInt(10 ** TOKEN_DECIMALS)));
  mockBalancesRaw.set(WALLET_B, '0');
  mockRedisStore.clear();
  redisOutage = false;
  installMocks();

  process.env.UPSTASH_REDIS_REST_URL = 'https://mock-upstash.local';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test-kv-token';
  process.env.NODE_ENV = 'production';
  try {
    // 1. Redis healthy: logout revokes session, clears cookie, and rejects copied token
    const loginHealthy = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
      })
    );
    assert.equal(loginHealthy.status, 200);
    const tokHealthy = loginHealthy.cookies.get('trench_session')?.value;
    assert.ok(tokHealthy);

    const delHealthy = await sessionRoute.DELETE(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'DELETE',
        headers: { cookie: `trench_session=${encodeURIComponent(tokHealthy)}` },
      })
    );
    assert.equal(delHealthy.status, 200);
    const clearedCookie = delHealthy.cookies.get('trench_session');
    assert.equal(clearedCookie?.value, '');
    assert.equal(clearedCookie?.maxAge, 0);

    const replayHealthy = await sessionRoute.GET(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        headers: { cookie: `trench_session=${encodeURIComponent(tokHealthy)}` },
      })
    );
    assert.equal(replayHealthy.status, 401);

    // 2. Redis unavailable during logout: 503 REVOCATION_STORE_UNAVAILABLE and DO NOT clear cookie
    const loginOutage = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
      })
    );
    assert.equal(loginOutage.status, 200);
    const tokOutage = loginOutage.cookies.get('trench_session')?.value;
    assert.ok(tokOutage);

    redisOutage = true;
    const delOutage = await sessionRoute.DELETE(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'DELETE',
        headers: { cookie: `trench_session=${encodeURIComponent(tokOutage)}` },
      })
    );
    assert.equal(delOutage.status, 503);
    const delOutageBody = await delOutage.json();
    assert.equal(delOutageBody.ok, false);
    assert.equal(delOutageBody.error, 'REVOCATION_STORE_UNAVAILABLE');
    assert.equal(delOutageBody.retryable, true);
    assert.equal(delOutage.headers.get('set-cookie'), null, 'Cookie MUST NOT be cleared when revocation fails');

    // Wallet switch while Redis is down also fails closed without issuing Wallet B session
    // (Wait until Redis recovers to test replayable outage vs non-outage, or verify POST fails 503 during outage)
    const switchOutage = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: {
          ...makeWalletHeaders(walletBKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
          cookie: `trench_session=${encodeURIComponent(tokOutage)}`,
        },
      })
    );
    assert.equal(switchOutage.status, 503);
    assert.equal(switchOutage.cookies.get('trench_session'), undefined);

    // 3. Redis recovers: retry DELETE successfully revokes tokOutage & rejects copied token
    redisOutage = false;
    const delRetry = await sessionRoute.DELETE(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'DELETE',
        headers: { cookie: `trench_session=${encodeURIComponent(tokOutage)}` },
      })
    );
    assert.equal(delRetry.status, 200);
    assert.equal(delRetry.cookies.get('trench_session')?.maxAge, 0);

    const copiedAfterRecovery = await sessionRoute.GET(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        headers: { cookie: `trench_session=${encodeURIComponent(tokOutage)}` },
      })
    );
    assert.equal(copiedAfterRecovery.status, 401, 'Previously copied token MUST be rejected after successful retry');

    // 4. Wallet switch revokes previous session before establishing new session
    const loginA = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
      })
    );
    const tokA = loginA.cookies.get('trench_session')?.value;
    const switchB = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: {
          ...makeWalletHeaders(walletBKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
          cookie: `trench_session=${encodeURIComponent(tokA)}`,
        },
      })
    );
    assert.equal(switchB.status, 200);
    const tokB = switchB.cookies.get('trench_session')?.value;
    assert.equal(await auth.verifySessionTokenAsync(tokA), null);
    assert.equal((await auth.verifySessionTokenAsync(tokB))?.wallet, WALLET_B);
  } finally {
    redisOutage = false;
    process.env.NODE_ENV = 'test';
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  }
});

test('FIX 2: Exact legacy sunset boundaries (nowSec < sunsetSec, nowSec === sunsetSec, exp > sunsetSec), 3-part immunity, and legacy->3-part reauth', async () => {
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
  mockBalancesRaw.set(WALLET_A, String(BigInt(5_000) * BigInt(10 ** TOKEN_DECIMALS)));
  installMocks();

  const baseNowSec = Math.floor(Date.now() / 1000);
  const sunsetSec = baseNowSec + 600;
  process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC = String(sunsetSec);

  try {
    // 1. Legacy token with exp <= sunsetSec
    const eligiblePayload = `${WALLET_A}|${sunsetSec - 10}`;
    const eligibleHmac = crypto
      .createHmac('sha256', process.env.SESSION_SECRET)
      .update(eligiblePayload)
      .digest('hex');
    const eligibleLegacyTok = `${eligiblePayload}.${eligibleHmac}`;

    // nowSec < sunsetSec -> accepted
    assert.equal(
      auth.verifySessionTokenWithExpiry(eligibleLegacyTok, (sunsetSec - 20) * 1000)?.wallet,
      WALLET_A,
      'nowSec < sunsetSec must accept eligible legacy token'
    );
    assert.equal(
      auth.isRejectedLegacySessionToken(eligibleLegacyTok, (sunsetSec - 20) * 1000),
      false
    );

    // nowSec === sunsetSec -> rejected
    assert.equal(
      auth.verifySessionTokenWithExpiry(eligibleLegacyTok, sunsetSec * 1000),
      null,
      'nowSec === sunsetSec must reject legacy token'
    );
    assert.equal(
      auth.isRejectedLegacySessionToken(eligibleLegacyTok, sunsetSec * 1000),
      true
    );

    // exp > sunsetSec -> rejected even before cutoff
    const overSunsetPayload = `${WALLET_A}|${sunsetSec + 10}`;
    const overSunsetHmac = crypto
      .createHmac('sha256', process.env.SESSION_SECRET)
      .update(overSunsetPayload)
      .digest('hex');
    const overSunsetTok = `${overSunsetPayload}.${overSunsetHmac}`;
    assert.equal(
      auth.verifySessionTokenWithExpiry(overSunsetTok, (baseNowSec + 10) * 1000),
      null,
      'exp > sunsetSec must be rejected immediately even when nowSec < sunsetSec'
    );
    assert.equal(
      auth.isRejectedLegacySessionToken(overSunsetTok, (baseNowSec + 10) * 1000),
      true
    );

    // 2. Three-part jti token remains unaffected even at and past sunsetSec
    const freshThreePartTok = auth.signSession(WALLET_A, 3600);
    assert.equal(
      auth.verifySessionTokenWithExpiry(freshThreePartTok, sunsetSec * 1000)?.wallet,
      WALLET_A
    );
    assert.equal(
      auth.verifySessionTokenWithExpiry(freshThreePartTok, (sunsetSec + 100) * 1000)?.wallet,
      WALLET_A
    );

    // 3. Reauthentication route flow: GET rejects legacy cookie with legacySessionRejected=true + clears dead cookie,
    // POST issues fresh 3-part jti cookie independent of the rejected legacy cookie
    process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC = String(baseNowSec - 10);
    const getRejected = await sessionRoute.GET(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        headers: { cookie: `trench_session=${encodeURIComponent(eligibleLegacyTok)}` },
      })
    );
    assert.equal(getRejected.status, 401);
    const getRejectedJson = await getRejected.json();
    assert.equal(getRejectedJson.authenticated, false);
    assert.equal(getRejectedJson.legacySessionRejected, true);
    assert.equal(getRejected.cookies.get('trench_session')?.maxAge, 0);

    const reauthPost = await sessionRoute.POST(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        method: 'POST',
        headers: {
          ...makeWalletHeaders(walletAKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
          cookie: `trench_session=${encodeURIComponent(eligibleLegacyTok)}`,
        },
      })
    );
    assert.equal(reauthPost.status, 200);
    const newTok = reauthPost.cookies.get('trench_session')?.value;
    assert.ok(newTok && newTok.split('.')[0].split('|').length === 3, 'Fresh session must be 3-part jti token');

    const getVerified = await sessionRoute.GET(
      new NextRequest('http://127.0.0.1:3009/api/auth/session', {
        headers: { cookie: `trench_session=${encodeURIComponent(newTok)}` },
      })
    );
    assert.equal(getVerified.status, 200);
    assert.equal((await getVerified.json()).authenticated, true);
  } finally {
    delete process.env.LEGACY_SESSION_SUNSET_EPOCH_SEC;
  }
});

test('FIX 4: Direct F3 regression coverage on admin/ledger, admin/ledger/[id], campaigns/[id], and admin/campaigns/submissions/[submissionId]', async () => {
  auth.resetAuthStateForTests();
  genesis.resetGenesisBalanceCachesForTests();
  price.resetGenesisPriceCacheForTests();
  mockBalancesRaw.set(ADMIN_PUB, '0');
  mockRedisStore.clear();
  redisOutage = false;
  installMocks();

  // Seed isolated campaign + submission + Admin session cookie
  const campaign = await campaignsData.createCampaign({
    title: 'F3 Direct Coverage Raid',
    description: 'Security regression fixture',
    tweetUrl: 'https://x.com/trenchlabs/status/1234567890',
    rewardAmount: '100',
    postedBy: ADMIN_PUB,
  });
  const submitRes = await campaignsData.submitCampaignCompletion({
    campaignId: campaign.id,
    walletAddress: WALLET_A,
    xHandle: '@tester',
    xRetweetLink: 'https://x.com/tester/status/9876543210',
  });
  assert.equal(submitRes.ok, true);
  const submissionId = submitRes.submission.id;

  const adminLogin = await sessionRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/auth/session', {
      method: 'POST',
      headers: makeWalletHeaders(adminKp, 'http://127.0.0.1:3009/api/auth/session', 'POST', Date.now()),
    })
  );
  assert.equal(adminLogin.status, 200);
  const adminCookie = `trench_session=${encodeURIComponent(adminLogin.cookies.get('trench_session').value)}`;

  // 1. Create a real ledger entry using valid Admin cookie first so PATCH/DELETE operate on a real row
  const ledgerCreatePayload = JSON.stringify({
    ticker: 'F3TEST',
    chain: 'solana',
    contract_address: WALLET_A,
    multiplier: '3.5',
  });
  const createdLedgerRes = await adminLedgerRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/admin/ledger', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: ledgerCreatePayload,
    })
  );
  assert.equal(createdLedgerRes.status, 201);
  const createdLedgerJson = await createdLedgerRes.json();
  const ledgerId = createdLedgerJson.id;

  // 2. Reusable signed wallet headers (EVEN from ADMIN_WALLET!) MUST be rejected on all 4 mutating route groups
  const rejectedLedgerPost = await adminLedgerRoute.POST(
    new NextRequest('http://127.0.0.1:3009/api/admin/ledger', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...makeWalletHeaders(adminKp, 'http://127.0.0.1:3009/api/admin/ledger', 'POST'),
      },
      body: ledgerCreatePayload,
    })
  );
  // Preserves AC 1 stealth 404 (not authorized / rejected without cookie)
  assert.equal(rejectedLedgerPost.status, 404);

  const rejectedLedgerPatch = await adminLedgerByIdRoute.PATCH(
    new NextRequest(`http://127.0.0.1:3009/api/admin/ledger/${ledgerId}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...makeWalletHeaders(adminKp, `http://127.0.0.1:3009/api/admin/ledger/${ledgerId}`, 'PATCH'),
      },
      body: JSON.stringify({ notes: 'forged' }),
    }),
    { params: Promise.resolve({ id: ledgerId }) }
  );
  assert.equal(rejectedLedgerPatch.status, 404);

  const rejectedLedgerDelete = await adminLedgerByIdRoute.DELETE(
    new NextRequest(`http://127.0.0.1:3009/api/admin/ledger/${ledgerId}`, {
      method: 'DELETE',
      headers: makeWalletHeaders(adminKp, `http://127.0.0.1:3009/api/admin/ledger/${ledgerId}`, 'DELETE'),
    }),
    { params: Promise.resolve({ id: ledgerId }) }
  );
  assert.equal(rejectedLedgerDelete.status, 404);

  const rejectedCampPatch = await campaignByIdRoute.PATCH(
    new NextRequest(`http://127.0.0.1:3009/api/campaigns/${campaign.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...makeWalletHeaders(adminKp, `http://127.0.0.1:3009/api/campaigns/${campaign.id}`, 'PATCH'),
      },
      body: JSON.stringify({ title: 'Forged' }),
    }),
    { params: Promise.resolve({ id: campaign.id }) }
  );
  assert.equal(rejectedCampPatch.status, 401);

  const rejectedCampDelete = await campaignByIdRoute.DELETE(
    new NextRequest(`http://127.0.0.1:3009/api/campaigns/${campaign.id}`, {
      method: 'DELETE',
      headers: makeWalletHeaders(adminKp, `http://127.0.0.1:3009/api/campaigns/${campaign.id}`, 'DELETE'),
    }),
    { params: Promise.resolve({ id: campaign.id }) }
  );
  assert.equal(rejectedCampDelete.status, 401);

  const rejectedSubPatch = await adminCampaignSubmissionByIdRoute.PATCH(
    new NextRequest(`http://127.0.0.1:3009/api/admin/campaigns/submissions/${submissionId}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...makeWalletHeaders(
          adminKp,
          `http://127.0.0.1:3009/api/admin/campaigns/submissions/${submissionId}`,
          'PATCH'
        ),
      },
      body: JSON.stringify({ status: 'AIRDROPPED' }),
    }),
    { params: Promise.resolve({ submissionId }) }
  );
  assert.equal(rejectedSubPatch.status, 401);

  // 3. Valid Admin session cookie & replay-locked x-admin-* auth continue working cleanly
  const validLedgerPatch = await adminLedgerByIdRoute.PATCH(
    new NextRequest(`http://127.0.0.1:3009/api/admin/ledger/${ledgerId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ multiplier: '4.2' }),
    }),
    { params: Promise.resolve({ id: ledgerId }) }
  );
  assert.equal(validLedgerPatch.status, 200);

  const validLedgerDelete = await adminLedgerByIdRoute.DELETE(
    new NextRequest(`http://127.0.0.1:3009/api/admin/ledger/${ledgerId}`, {
      method: 'DELETE',
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: ledgerId }) }
  );
  assert.equal(validLedgerDelete.status, 200);

  // Replay-locked Admin cryptographic signature succeeds once, then replay fails
  const campPatchBody = JSON.stringify({ title: 'Updated By Replay-Locked Admin' });
  const adminCampPatchReq = makeAdminRequest(
    adminKp,
    `http://127.0.0.1:3009/api/campaigns/${campaign.id}`,
    'PATCH',
    campPatchBody
  );
  assert.equal(
    (await campaignByIdRoute.PATCH(adminCampPatchReq, { params: Promise.resolve({ id: campaign.id }) })).status,
    200
  );
  assert.equal(
    (
      await campaignByIdRoute.PATCH(
        new NextRequest(adminCampPatchReq.url, {
          method: 'PATCH',
          headers: adminCampPatchReq.headers,
          body: campPatchBody,
        }),
        { params: Promise.resolve({ id: campaign.id }) }
      )
    ).status,
    401
  );

  // Cookie-authenticated campaign & submission admin mutations succeed
  const validSubPatch = await adminCampaignSubmissionByIdRoute.PATCH(
    new NextRequest(`http://127.0.0.1:3009/api/admin/campaigns/submissions/${submissionId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ status: 'AIRDROPPED' }),
    }),
    { params: Promise.resolve({ submissionId }) }
  );
  assert.equal(validSubPatch.status, 200);

  const validCampDelete = await campaignByIdRoute.DELETE(
    new NextRequest(`http://127.0.0.1:3009/api/campaigns/${campaign.id}`, {
      method: 'DELETE',
      headers: { cookie: adminCookie },
    }),
    { params: Promise.resolve({ id: campaign.id }) }
  );
  assert.equal(validCampDelete.status, 200);
});

void tmpDir;
