import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bs58 from 'bs58';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';

useIsolatedDataDir('trench-alpha-audit-');

// Configure deterministic admin keypair & session secret BEFORE importing any src/ module
const adminKp = Keypair.generate();
const ADMIN_PUB = adminKp.publicKey.toBase58();
process.env.ADMIN_WALLET = ADMIN_PUB;
process.env.SESSION_SECRET = 'phase6-audit-secret-key-at-least-32-chars!!';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const { createLiveStakeRpcMock } = await import('../helpers/stakepoint-fixtures.mjs');
const liveMock = createLiveStakeRpcMock({ lockupSeconds: 60n * 86400n });
liveMock.applyEnv();

const { GENESIS_MINT } = await import('../../src/lib/config.ts');
const { SESSION_COOKIE_NAME, signSession } = await import('../../src/server/auth.ts');
const dbMod = await import('../../src/server/db.ts');
const { loadDb } = dbMod;
const { loadCallsRegistry, saveCallsRegistry, withRegistryLock } = await import(
  '../../src/server/alphas-data.ts'
);
const { trustedClientIp } = await import('../../src/server/ratelimit.ts');

const { GET: submitGet, POST: submitPost } = await import(
  '../../src/app/api/alpha-submissions/route.ts'
);
const { GET: lookupGet } = await import(
  '../../src/app/api/alpha-submissions/lookup/route.ts'
);
const { POST: respondPost } = await import(
  '../../src/app/api/alpha-submissions/[id]/respond/route.ts'
);
const { GET: adminQueueGet } = await import(
  '../../src/app/api/admin/alpha-submissions/route.ts'
);
const { PATCH: adminPatch } = await import(
  '../../src/app/api/admin/alpha-submissions/[id]/route.ts'
);
const { POST: alphasPost } = await import('../../src/app/api/alphas/route.ts');

const originalFetch = globalThis.fetch;

function signAdminRequest(method, pathnameAndSearch, rawBody) {
  const ts = Date.now();
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const msg = ['TrenchLabs Admin', method, pathnameAndSearch, ts, bodyHash].join('|');
  const pkcs8 = Buffer.concat([
    Buffer.from('302e020100300506032b657004220420', 'hex'),
    Buffer.from(adminKp.secretKey.slice(0, 32)),
  ]);
  const privKey = crypto.createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  const sigBytes = crypto.sign(null, Buffer.from(msg, 'utf8'), privKey);
  return {
    'x-admin-wallet': ADMIN_PUB,
    'x-admin-timestamp': String(ts),
    'x-admin-signature': sigBytes.toString('hex'),
  };
}

async function seedProStake(wallet, active) {
  const nowSec = Math.floor(Date.now() / 1000);
  const amountRaw = '3000000000000'; // 3,000,000 tokens @ $0.0001 = $300 >= $100 PRO threshold
  if (active) {
    await liveMock.seedStake(dbMod, {
      wallet,
      amountRaw,
      lockDays: 60,
      priceUsd: 0.0001,
      stakedAtSec: nowSec - 5 * 86400,
    });
  } else {
    liveMock.setStakeTimestamp(wallet, amountRaw, nowSec - 65 * 86400);
  }
}

let savedCallsBackup = null;

before(async () => {
  // Deterministic offline fetch stub for market price, StakePoint live RPC & RPC balance
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.includes('dexscreener.com')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              baseToken: { address: GENESIS_MINT },
              priceUsd: '0.0001',
              liquidity: { usd: 500000 },
              marketCap: 1000000,
              volume: { h24: 100000 },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('api.jup.ag/price')) {
      return new Response(
        JSON.stringify({
          data: {
            [GENESIS_MINT]: { price: '0.0001' },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    if (url.includes('coinstats')) {
      return new Response(JSON.stringify({ pairs: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    // Solana RPC -> route StakePoint getAccountInfo first, then 0 holding balance
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body || '{}'));
      const spResp = liveMock.handleRpc(body);
      if (spResp) return spResp;
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: body?.id ?? 1, result: { value: [] } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({}), { status: 200 });
  };

  savedCallsBackup = await loadCallsRegistry();
});

after(async () => {
  globalThis.fetch = originalFetch;
  if (savedCallsBackup) {
    await withRegistryLock(async () => {
      await saveCallsRegistry(savedCallsBackup);
    });
  }
});

test('Audit §1 [1-6]: POST vs GET authorization separation, PRO expiry access, owner isolation & Admin non-PRO fail-closed', async () => {
  const proWallet = Keypair.generate().publicKey.toBase58();
  const otherWallet = Keypair.generate().publicKey.toBase58();
  const proCookie = `${SESSION_COOKIE_NAME}=${signSession(proWallet)}`;
  const otherCookie = `${SESSION_COOKIE_NAME}=${signSession(otherWallet)}`;
  const adminCookie = `${SESSION_COOKIE_NAME}=${signSession(ADMIN_PUB)}`;

  await seedProStake(proWallet, true);

  // 1. PRO wallet creates submission successfully (201)
  const solCa = Keypair.generate().publicKey.toBase58();
  const createBody = JSON.stringify({
    chain: 'SOLANA',
    ca: solCa,
    ticker: 'AUDIT1',
    note: 'Strong catalyst',
    xUrl: 'https://x.com/audit1/status/1',
    websiteUrl: 'https://audit1.xyz',
  });
  const createRes = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: proCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: createBody,
    })
  );
  assert.equal(createRes.status, 201);
  const createdJson = await createRes.json();
  assert.equal(createdJson.ok, true);
  const submissionId = createdJson.submission.id;

  // Admin requests MORE_INFO_REQUIRED and sets internalNotes
  const patchBody = JSON.stringify({
    status: 'MORE_INFO_REQUIRED',
    moreInfoMessage: 'Provide liquidity lock proof',
    internalNotes: 'Confidential desk note',
  });
  const patchRes = await adminPatch(
    new NextRequest(`http://127.0.0.1:3000/api/admin/alpha-submissions/${submissionId}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', `/api/admin/alpha-submissions/${submissionId}`, patchBody),
      },
      body: patchBody,
    }),
    { params: Promise.resolve({ id: submissionId }) }
  );
  assert.equal(patchRes.status, 200);
  const patchJson = await patchRes.json();
  assert.equal(patchJson.submission.internalNotes, 'Confidential desk note');

  // Expire proWallet's PRO stake
  await seedProStake(proWallet, false);

  // 2. Expired PRO wallet CANNOT create a new submission (403 PRO_REQUIRED)
  const expiredPostRes = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: proCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        chain: 'SOLANA',
        ca: Keypair.generate().publicKey.toBase58(),
        ticker: 'AUDIT2',
        xUrl: 'https://x.com/audit2/status/1',
        websiteUrl: 'https://audit2.xyz',
      }),
    })
  );
  assert.equal(expiredPostRes.status, 403);

  // 3. Same expired PRO wallet CAN retrieve its existing submissions (200) without internalNotes
  const expiredGetRes = await submitGet(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'GET',
      headers: { cookie: proCookie },
    })
  );
  assert.equal(expiredGetRes.status, 200);
  const expiredGetJson = await expiredGetRes.json();
  assert.equal(expiredGetJson.items.length, 1);
  assert.equal(expiredGetJson.items[0].id, submissionId);
  assert.equal('internalNotes' in expiredGetJson.items[0], false);
  assert.equal('reviewedBy' in expiredGetJson.items[0], false);

  // 4. Unrelated wallet CANNOT retrieve proWallet's submissions
  const otherGetRes = await submitGet(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'GET',
      headers: { cookie: otherCookie },
    })
  );
  assert.equal(otherGetRes.status, 200);
  const otherGetJson = await otherGetRes.json();
  assert.equal(otherGetJson.items.length, 0);

  // Unrelated wallet cannot respond to MORE_INFO_REQUIRED (403)
  const otherRespondRes = await respondPost(
    new NextRequest(`http://127.0.0.1:3000/api/alpha-submissions/${submissionId}/respond`, {
      method: 'POST',
      headers: { cookie: otherCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ note: 'Hijack attempt' }),
    }),
    { params: Promise.resolve({ id: submissionId }) }
  );
  assert.equal(otherRespondRes.status, 403);

  // 5. Original submitter CAN respond to MORE_INFO_REQUIRED after PRO expiry (200)
  const ownerRespondRes = await respondPost(
    new NextRequest(`http://127.0.0.1:3000/api/alpha-submissions/${submissionId}/respond`, {
      method: 'POST',
      headers: { cookie: proCookie, 'content-type': 'application/json' },
      body: JSON.stringify({ note: 'LP locked for 12 months' }),
    }),
    { params: Promise.resolve({ id: submissionId }) }
  );
  assert.equal(ownerRespondRes.status, 200);
  const ownerRespondJson = await ownerRespondRes.json();
  assert.equal(ownerRespondJson.submission.status, 'UNDER_REVIEW');
  assert.equal('internalNotes' in ownerRespondJson.submission, false);

  // 6. Server-verified Admin CAN create submissions regardless of holding/staking tier (201), while non-Admin non-PRO gets 403
  const adminFreeRes = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: adminCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        chain: 'SOLANA',
        ca: Keypair.generate().publicKey.toBase58(),
        ticker: 'ADMINFREE',
        xUrl: 'https://x.com/adminfree/status/1',
        websiteUrl: 'https://adminfree.xyz',
      }),
    })
  );
  assert.equal(adminFreeRes.status, 201);

  const otherFreeRes = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: otherCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        chain: 'SOLANA',
        ca: Keypair.generate().publicKey.toBase58(),
        ticker: 'NONPRO',
        xUrl: 'https://x.com/nonpro/status/1',
        websiteUrl: 'https://nonpro.xyz',
      }),
    })
  );
  assert.equal(otherFreeRes.status, 403);
});

test('Audit §3 & §5: HTTP 400, 401, 403, 409, 413, 429 (Retry-After), 503 & trustedClientIp', async () => {
  const wallet = Keypair.generate().publicKey.toBase58();
  const cookie = `${SESSION_COOKIE_NAME}=${signSession(wallet)}`;
  await seedProStake(wallet, true);

  // 401 unauthenticated
  assert.equal(
    (await submitGet(new NextRequest('http://127.0.0.1:3000/api/alpha-submissions'))).status,
    401
  );
  assert.equal(
    (
      await lookupGet(
        new NextRequest('http://127.0.0.1:3000/api/alpha-submissions/lookup?chain=SOLANA&ca=bad')
      )
    ).status,
    401
  );
  assert.equal(
    (
      await respondPost(
        new NextRequest('http://127.0.0.1:3000/api/alpha-submissions/sub-1/respond', {
          method: 'POST',
          body: JSON.stringify({ note: 'hi' }),
        }),
        { params: Promise.resolve({ id: 'sub-1' }) }
      )
    ).status,
    401
  );

  // 403 unauthorized Admin operations
  assert.equal(
    (
      await adminQueueGet(
        new NextRequest('http://127.0.0.1:3000/api/admin/alpha-submissions', {
          headers: { cookie },
        })
      )
    ).status,
    403
  );
  assert.equal(
    (
      await adminPatch(
        new NextRequest('http://127.0.0.1:3000/api/admin/alpha-submissions/sub-1', {
          method: 'PATCH',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify({ status: 'SHORTLISTED' }),
        }),
        { params: Promise.resolve({ id: 'sub-1' }) }
      )
    ).status,
    403
  );

  // 400 invalid chain / CA / ticker / URLs
  const badPayloads = [
    { chain: 'INVALID', ca: '123', ticker: 'ABC', xUrl: 'https://x.com/a', websiteUrl: 'https://a.xyz' },
    { chain: 'SOLANA', ca: 'not-base58!', ticker: 'ABC', xUrl: 'https://x.com/a', websiteUrl: 'https://a.xyz' },
    {
      chain: 'SOLANA',
      ca: Keypair.generate().publicKey.toBase58(),
      ticker: 'TOO_LONG_TICKER_123456',
      xUrl: 'https://x.com/a',
      websiteUrl: 'https://a.xyz',
    },
    {
      chain: 'SOLANA',
      ca: Keypair.generate().publicKey.toBase58(),
      ticker: 'ABC',
      xUrl: 'https://evil.com/a',
      websiteUrl: 'https://a.xyz',
    },
    {
      chain: 'SOLANA',
      ca: Keypair.generate().publicKey.toBase58(),
      ticker: 'ABC',
      xUrl: 'https://x.com/a',
      websiteUrl: 'http://insecure.xyz',
    },
  ];
  for (const p of badPayloads) {
    const r = await submitPost(
      new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
        method: 'POST',
        headers: {
          cookie,
          'idempotency-key': crypto.randomUUID(),
          'content-type': 'application/json',
        },
        body: JSON.stringify(p),
      })
    );
    assert.equal(r.status, 400);
  }

  // 413 payload > 8 KB (use fresh PRO wallet so prior 400 checks don't exhaust 5/hr rate limit)
  const w413 = Keypair.generate().publicKey.toBase58();
  const c413 = `${SESSION_COOKIE_NAME}=${signSession(w413)}`;
  await seedProStake(w413, true);
  const oversized = JSON.stringify({ note: 'x'.repeat(9000) });
  const r413 = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: c413,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: oversized,
    })
  );
  assert.equal(r413.status, 413);

  // Use a fresh PRO wallet for 409 duplicate + idempotency conflict + 429 rate limit with Retry-After
  const rlWallet = Keypair.generate().publicKey.toBase58();
  const rlCookie = `${SESSION_COOKIE_NAME}=${signSession(rlWallet)}`;
  await seedProStake(rlWallet, true);

  const ca1 = Keypair.generate().publicKey.toBase58();
  const idem1 = crypto.randomUUID();
  const body1 = JSON.stringify({
    chain: 'SOLANA',
    ca: ca1,
    ticker: 'RL1',
    xUrl: 'https://x.com/rl1/status/1',
    websiteUrl: 'https://rl1.xyz',
  });
  const ok1 = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: rlCookie,
        'idempotency-key': idem1,
        'content-type': 'application/json',
        'x-real-ip': '203.0.113.50',
      },
      body: body1,
    })
  );
  assert.equal(ok1.status, 201);

  // Same idempotency key, different payload -> 409
  const conflict = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: rlCookie,
        'idempotency-key': idem1,
        'content-type': 'application/json',
        'x-real-ip': '203.0.113.50',
      },
      body: JSON.stringify({
        chain: 'SOLANA',
        ca: ca1,
        ticker: 'RL1DIFF',
        xUrl: 'https://x.com/rl1/status/1',
        websiteUrl: 'https://rl1.xyz',
      }),
    })
  );
  assert.equal(conflict.status, 409);

  // Duplicate CA with new idempotency key -> 409
  const dup = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: rlCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
        'x-real-ip': '203.0.113.50',
      },
      body: body1,
    })
  );
  assert.equal(dup.status, 409);

  // Exhaust remaining per-wallet hourly limit (5 total; 3 already used) -> 429 + Retry-After
  let got429 = null;
  for (let i = 0; i < 4; i += 1) {
    const res = await submitPost(
      new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
        method: 'POST',
        headers: {
          cookie: rlCookie,
          'idempotency-key': crypto.randomUUID(),
          'content-type': 'application/json',
          'x-real-ip': '203.0.113.50',
        },
        body: JSON.stringify({
          chain: 'SOLANA',
          ca: Keypair.generate().publicKey.toBase58(),
          ticker: `RL${i + 2}`,
          xUrl: 'https://x.com/rl/status/1',
          websiteUrl: 'https://rl.xyz',
        }),
      })
    );
    if (res.status === 429) {
      got429 = res;
      break;
    }
  }
  assert.ok(got429, 'Expected 429 after exceeding RATE_LIMIT_SUBMIT_PER_WALLET=5');
  assert.ok(Number(got429.headers.get('retry-after')) >= 1);

  // trustedClientIp ignores arbitrary x-forwarded-for in production
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const reqSpoof = new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
    headers: { 'x-forwarded-for': '1.2.3.4' },
  });
  assert.equal(trustedClientIp(reqSpoof), 'unknown');
  const reqVercel = new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
    headers: { 'x-forwarded-for': '1.2.3.4', 'x-vercel-forwarded-for': '198.51.100.7' },
  });
  assert.equal(trustedClientIp(reqVercel), '198.51.100.7');
  process.env.NODE_ENV = prevEnv;
});

test('Audit §4 & §5: 1-to-1 publication provenance via POST /api/alphas & Admin transition validation', async () => {
  const proWallet = Keypair.generate().publicKey.toBase58();
  const proCookie = `${SESSION_COOKIE_NAME}=${signSession(proWallet)}`;
  await seedProStake(proWallet, true);

  const tokenCa = Keypair.generate().publicKey.toBase58();
  const createRes = await submitPost(
    new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'POST',
      headers: {
        cookie: proCookie,
        'idempotency-key': crypto.randomUUID(),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        chain: 'SOLANA',
        ca: tokenCa,
        ticker: 'PROVAPI',
        note: 'Provenance test',
        xUrl: 'https://x.com/provapi/status/1',
        websiteUrl: 'https://provapi.xyz',
      }),
    })
  );
  assert.equal(createRes.status, 201);
  const { submission } = await createRes.json();

  // Direct PUBLISHED transition via PATCH is forbidden (400)
  const directPubBody = JSON.stringify({ status: 'PUBLISHED' });
  const directPubRes = await adminPatch(
    new NextRequest(`http://127.0.0.1:3000/api/admin/alpha-submissions/${submission.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', `/api/admin/alpha-submissions/${submission.id}`, directPubBody),
      },
      body: directPubBody,
    }),
    { params: Promise.resolve({ id: submission.id }) }
  );
  assert.equal(directPubRes.status, 400);

  // Publishing before SHORTLISTED via POST /api/alphas fails closed (409)
  const alphaPayload = {
    name: 'Provenance Token',
    ticker: 'PROVAPI',
    chain: 'SOL',
    ca: tokenCa,
    marketCapUsd: 100000,
    entryMarketCapUsd: 100000,
    multipliers: [2, 3],
    stopLoss: '-50%',
    publishStatus: 'PUBLISHED',
    sourceSubmissionId: submission.id,
  };
  const rawAlpha1 = JSON.stringify(alphaPayload);
  const earlyPub = await alphasPost(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', rawAlpha1),
      },
      body: rawAlpha1,
    })
  );
  assert.equal(earlyPub.status, 409);

  // Shortlist via Admin PATCH
  const shortlistBody = JSON.stringify({ status: 'SHORTLISTED' });
  const shortlistRes = await adminPatch(
    new NextRequest(`http://127.0.0.1:3000/api/admin/alpha-submissions/${submission.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('PATCH', `/api/admin/alpha-submissions/${submission.id}`, shortlistBody),
      },
      body: shortlistBody,
    }),
    { params: Promise.resolve({ id: submission.id }) }
  );
  assert.equal(shortlistRes.status, 200);

  // Publish via POST /api/alphas -> 200, persists sourceSubmissionId, marks submission PUBLISHED
  const rawAlpha2 = JSON.stringify(alphaPayload);
  const pubRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', rawAlpha2),
      },
      body: rawAlpha2,
    })
  );
  assert.equal(pubRes.status, 200);

  const calls = await loadCallsRegistry();
  const publishedCall = calls.find((c) => c.sourceSubmissionId === submission.id);
  assert.ok(publishedCall, 'Published Alpha must persist sourceSubmissionId');

  const db = await loadDb();
  const updatedSub = (db.alpha_submissions || []).find((s) => s.id === submission.id);
  assert.equal(updatedSub?.status, 'PUBLISHED');
  assert.equal(updatedSub?.publishedCallId, publishedCall.id);
  assert.equal(updatedSub?.events[updatedSub.events.length - 1]?.toStatus, 'PUBLISHED');

  // Second publication attempt with same sourceSubmissionId fails closed (409)
  const rawAlpha3 = JSON.stringify(alphaPayload);
  const dupPubRes = await alphasPost(
    new NextRequest('http://127.0.0.1:3000/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...signAdminRequest('POST', '/api/alphas', rawAlpha3),
      },
      body: rawAlpha3,
    })
  );
  assert.equal(dupPubRes.status, 409);
});

test('Audit §5: Persistence failure (unconfigured production store) returns fail-closed 503 STORE_UNAVAILABLE', async () => {
  const { execFileSync } = await import('node:child_process');
  const script = `
    import assert from 'node:assert/strict';
    import crypto from 'node:crypto';
    import { NextRequest } from 'next/server';
    import { Keypair } from '@solana/web3.js';
    const { GET } = await import('./src/app/api/alpha-submissions/route.ts');
    const kp = Keypair.generate();
    const wallet = kp.publicKey.toBase58();
    const ts = Date.now();
    const msg = ['TrenchLabs Access', 'GET', '/api/alpha-submissions', ts].join('|');
    const priv = crypto.createPrivateKey({
      key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), Buffer.from(kp.secretKey.slice(0, 32))]),
      format: 'der',
      type: 'pkcs8',
    });
    const sig = Buffer.from(crypto.sign(null, Buffer.from(msg, 'utf8'), priv)).toString('hex');
    const res = await GET(new NextRequest('http://127.0.0.1:3000/api/alpha-submissions', {
      method: 'GET',
      headers: { 'x-wallet': wallet, 'x-timestamp': String(ts), 'x-signature': sig },
    }));
    assert.equal(res.status, 503);
    const json = await res.json();
    assert.equal(json.error, 'STORE_UNAVAILABLE');
  `;
  execFileSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        SESSION_SECRET: 'phase6-audit-secret-key-at-least-32-chars!!',
        UPSTASH_REDIS_REST_URL: '',
        UPSTASH_REDIS_REST_TOKEN: '',
        ALLOW_FILE_PERSISTENCE: '',
      },
      stdio: 'pipe',
    }
  );
});
