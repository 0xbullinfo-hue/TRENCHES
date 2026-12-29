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
installBrowserShims(dom, 'http://localhost:3008/dashboard');
globalThis.self = globalThis;
globalThis.requestIdleCallback = (cb) => setTimeout(cb, 1);
globalThis.cancelIdleCallback = (id) => clearTimeout(id);

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-admin-indep-'));
const adminKeypair = Keypair.generate();
const ADMIN_PUB = adminKeypair.publicKey.toBase58();
const nonAdminKeypair = Keypair.generate();
const NON_ADMIN_PUB = nonAdminKeypair.publicKey.toBase58();
const memberKeypair = Keypair.generate();
const MEMBER_PUB = memberKeypair.publicKey.toBase58();

const savedEnv = {
  ADMIN_WALLET: process.env.ADMIN_WALLET,
  TRENCH_DATA_DIR: process.env.TRENCH_DATA_DIR,
  SESSION_SECRET: process.env.SESSION_SECRET,
  NODE_ENV: process.env.NODE_ENV,
  ALLOW_FILE_PERSISTENCE: process.env.ALLOW_FILE_PERSISTENCE,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
  TELEGRAM_BOT_USERNAME: process.env.TELEGRAM_BOT_USERNAME,
  TELEGRAM_WEBHOOK_SECRET: process.env.TELEGRAM_WEBHOOK_SECRET,
  TELEGRAM_MEMBER_GROUP_ID: process.env.TELEGRAM_MEMBER_GROUP_ID,
  TELEGRAM_PRO_GROUP_ID: process.env.TELEGRAM_PRO_GROUP_ID,
  SOLANA_RPC: process.env.SOLANA_RPC,
  SOLANA_RPC_FALLBACK: process.env.SOLANA_RPC_FALLBACK,
  UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
  UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
};

process.env.ADMIN_WALLET = ADMIN_PUB;
process.env.TRENCH_DATA_DIR = tmpRoot;
process.env.SESSION_SECRET = 'admin-indep-test-secret-0123456789abcdef';
process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.TELEGRAM_BOT_TOKEN = '999888:ADMIN_TEST_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'admin-indep-webhook-secret';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-100111222333';
process.env.TELEGRAM_PRO_GROUP_ID = '-100444555666';
process.env.SOLANA_RPC = 'https://mock-admin-rpc.local';
process.env.NEXT_PUBLIC_GENESIS_MINT = Keypair.generate().publicKey.toBase58();
delete process.env.SOLANA_RPC_FALLBACK;
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const React = await import('react');
const ReactDOMClient = await import('react-dom/client');
const { act } = React;

const { ADMIN_WALLET, GENESIS_MINT, TOKEN_DECIMALS } = await import('../../src/lib/config.ts');
assert.equal(ADMIN_WALLET, ADMIN_PUB, 'Test ADMIN_WALLET must match ephemeral adminKeypair');

const { resetGenesisBalanceCachesForTests } = await import('../../src/server/genesis.ts');
const { resetGenesisPriceCacheForTests } = await import('../../src/server/price.ts');
const { resolveWalletEntitlement, resolveUserEntitlement } = await import('../../src/server/entitlements.ts');
const { createAlphaSubmission, hashSubmissionPayload } = await import('../../src/server/alpha-submissions.ts');
const auth = await import('../../src/server/auth.ts');
const sessionRoute = await import('../../src/app/api/auth/session/route.ts');
const alphasRoute = await import('../../src/app/api/alphas/route.ts');
const alphaSubmissionsRoute = await import('../../src/app/api/alpha-submissions/route.ts');
const adminQueueRoute = await import('../../src/app/api/admin/alpha-submissions/route.ts');
const adminReviewRoute = await import('../../src/app/api/admin/alpha-submissions/[id]/route.ts');
const verStatusRoute = await import('../../src/app/api/verification/status/route.ts');
const verSessionRoute = await import('../../src/app/api/verification/session/route.ts');
const verNotifRoute = await import('../../src/app/api/verification/notifications/route.ts');
const tgLinkRoute = await import('../../src/app/api/telegram/link/route.ts');
const telegram = await import('../../src/server/telegram.ts');
const db = await import('../../src/server/db.ts');
const { resolveSidebarEntitlements, DASHBOARD_NAV_ITEMS } = await import(
  '../../src/components/dashboard/DashboardSidebar.tsx'
);
const { buildOverviewModel } = await import('../../src/lib/dashboard/overviewModel.ts');
const { buildAuthSessionState } = await import('../../src/lib/auth/sessionState.ts');
const { TelegramVerificationCard } = await import(
  '../../src/components/telegram/TelegramVerificationCard.tsx'
);
const { GenesisContext } = await import('../../src/context/GenesisContext.tsx');
const { makeMockGenesisContext } = await import('./helpers/campaign_card_harness.tsx');

function signEd25519(keypair, message) {
  const pkcs8Header = Buffer.from('302e020100300506032b657004220420', 'hex');
  const seed = Buffer.from(keypair.secretKey.slice(0, 32));
  const privateKey = crypto.createPrivateKey({
    key: Buffer.concat([pkcs8Header, seed]),
    format: 'der',
    type: 'pkcs8',
  });
  return Buffer.from(crypto.sign(null, Buffer.from(message, 'utf8'), privateKey)).toString('hex');
}

function makeSignedSessionPost(keypair, options = {}) {
  const wallet = options.walletOverride ?? keypair.publicKey.toBase58();
  const ts = options.ts ?? Date.now();
  const msg = `TrenchLabs Access|POST|/api/auth/session|${ts}`;
  const signature = options.signatureOverride ?? signEd25519(keypair, msg);
  const url = options.url ?? 'http://127.0.0.1:3008/api/auth/session';
  const bodyObj = options.bodyExtra
    ? { wallet, timestamp: ts, signature, ...options.bodyExtra }
    : undefined;

  return new NextRequest(url, {
    method: 'POST',
    headers: {
      ...(bodyObj ? { 'content-type': 'application/json' } : {}),
      'x-wallet': wallet,
      'x-timestamp': String(ts),
      'x-signature': signature,
      ...(options.extraHeaders ?? {}),
    },
    ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
  });
}

function makeSignedAdminReq(keypair, url, method, rawBody, extraHeaders = {}) {
  const parsed = new URL(url);
  const ts = Date.now();
  const bodyHash = crypto.createHash('sha256').update(rawBody).digest('hex');
  const msg = ['TrenchLabs Admin', method, parsed.pathname + parsed.search, ts, bodyHash].join('|');
  const sig = signEd25519(keypair, msg);
  return new NextRequest(url, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-admin-wallet': keypair.publicKey.toBase58(),
      'x-admin-timestamp': String(ts),
      'x-admin-signature': sig,
      ...extraHeaders,
    },
    ...(rawBody ? { body: rawBody } : {}),
  });
}

const TOKEN_PRICE_USD = 0.01;
const mockBalancesRaw = new Map();
let rpcMode = 'ok';
let oracleMode = 'ok';
const tgBotCalls = [];

function installMockFetch() {
  globalThis.fetch = async (url, init) => {
    const s = String(url);

    // Solana RPC
    if (s.includes('mock-admin-rpc.local') || s.includes('mainnet-beta.solana.com')) {
      if (rpcMode === 'down') {
        return new Response('RPC unavailable', { status: 503 });
      }
      const parsed = JSON.parse(String(init?.body || '{}'));
      const owner = parsed?.params?.[0];
      const rawAmount = mockBalancesRaw.get(owner) ?? '0';
      const value =
        BigInt(rawAmount) > BigInt(0)
          ? [
              {
                account: {
                  data: {
                    parsed: {
                      info: {
                        tokenAmount: {
                          amount: String(rawAmount),
                          decimals: TOKEN_DECIMALS,
                          uiAmountString: String(Number(rawAmount) / 10 ** TOKEN_DECIMALS),
                        },
                      },
                    },
                  },
                },
              },
            ]
          : [];
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: parsed?.id ?? 1, result: { value } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    // DexScreener price & market telemetry + Jupiter fallback
    if (s.includes('dexscreener.com')) {
      if (oracleMode === 'down') {
        return new Response(JSON.stringify({ pairs: null }), { status: 503 });
      }
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              baseToken: { address: GENESIS_MINT, symbol: 'TOKEN', name: 'Access Token' },
              priceUsd: String(TOKEN_PRICE_USD),
              liquidity: { usd: 250000 },
              volume: { h24: 100000 },
              fdv: 1000000,
              marketCap: 1000000,
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    if (s.includes('api.jup.ag/price')) {
      if (oracleMode === 'down') {
        return new Response(JSON.stringify({ data: {} }), { status: 503 });
      }
      return new Response(
        JSON.stringify({ data: { [GENESIS_MINT]: { price: String(TOKEN_PRICE_USD) } } }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }

    // Telegram Bot API
    if (s.includes('api.telegram.org/bot')) {
      const method = s.split('/').pop()?.split('?')[0] ?? 'unknown';
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      tgBotCalls.push({ method, body });
      if (method === 'createChatInviteLink') {
        return new Response(
          JSON.stringify({
            ok: true,
            result: { invite_link: `https://t.me/+adminInvite${tgBotCalls.length}` },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: tgBotCalls.length } }), {
        status: 200,
      });
    }

    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };
}

test.after(() => {
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {}
});

test('Admin Independence [3/7]: Authorized Admin wallet with membershipTier=unknown (price oracle outage) retains full Admin Telegram, Review Queue, and UI verification access', async () => {
  rpcMode = 'ok';
  oracleMode = 'down';
  mockBalancesRaw.set(ADMIN_PUB, '0');
  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();
  installMockFetch();

  const uEnt = await resolveUserEntitlement(ADMIN_PUB);
  assert.equal(uEnt.isAdmin, true);
  assert.equal(uEnt.membershipTier, 'unknown');
  assert.ok(uEnt.verifiedAt !== null, 'Admin resolveUserEntitlement must preserve non-null verifiedAt on unknown tier');

  const subCa = Keypair.generate().publicKey.toBase58();
  const subCreate = await createAlphaSubmission({
    wallet: NON_ADMIN_PUB,
    chain: 'SOLANA',
    ca: subCa,
    normalizedCa: subCa,
    dedupKey: `SOLANA:${subCa}`,
    ticker: '$QTEST',
    xUrl: 'https://x.com/trenchlabs/status/1',
    websiteUrl: 'https://example.org',
    idempotencyKey: `idem-${Date.now()}`,
    payloadHash: hashSubmissionPayload({ subCa, ticker: '$QTEST' }),
  });
  assert.equal(subCreate.ok, true);
  const targetSub = subCreate.submission;

  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();

  // Review Queue PATCH works even during membershipTier === 'unknown'
  const patchRes = await adminReviewRoute.PATCH(
    makeSignedAdminReq(
      adminKeypair,
      `http://127.0.0.1:3008/api/admin/alpha-submissions/${targetSub.id}`,
      'PATCH',
      JSON.stringify({ status: 'UNDER_REVIEW', internalNotes: 'Checked during oracle outage' })
    ),
    { params: Promise.resolve({ id: targetSub.id }) }
  );
  assert.equal(patchRes.status, 200);

  // Admin Telegram link completion & verification session succeed during membershipTier === 'unknown'
  const { url: linkUrl } = await telegram.createLinkCode(ADMIN_PUB);
  const code = linkUrl.split('start=')[1];
  const linkedAdmin = await telegram.completeLink(code, 555002, 555002);
  assert.equal(linkedAdmin, ADMIN_PUB, 'Admin completeLink must succeed when tier=unknown');

  const sessCreated = await db.createOrReuseVerificationSession(ADMIN_PUB, 'pro');
  assert.ok('session' in sessCreated);
  const vsRes = await telegram.handleTelegramVerification(sessCreated.session.session_id, 555002, 555002);
  assert.equal(vsRes.success, true, `Admin handleTelegramVerification must succeed on unknown tier, got: ${vsRes.reason}`);

  const statusCmd = await telegram.handleStatusCommand(555002, 555002);
  assert.ok(
    !statusCmd.text.includes('Temporarily Unavailable'),
    `Admin /status must not report Temporarily Unavailable during unknown tier, got: ${statusCmd.text}`
  );

  // UI: TelegramVerificationCard for Admin with unknown tier must allow Connect Telegram instead of blocking with RECHECK REQUIRED
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (u) => {
    if (String(u).includes('/api/verification/status')) {
      return new Response(
        JSON.stringify({
          ok: true,
          wallet: ADMIN_PUB,
          tier: 'unknown',
          membershipTier: 'unknown',
          isAdmin: true,
          entitlement: { tier: 'unknown', membershipTier: 'unknown', isAdmin: true, verified: false },
          telegram: {
            identity: { status: 'not_connected' },
            community: { status: 'not_joined', tier: 'pro', joinedAt: null },
            notifications: { status: 'disabled', preferences: { new_calls: true, tp_alerts: true, sl_alerts: true, chains: [] } },
            connected: false,
            connected_tier: null,
            connected_at: null,
          },
          actions: { canConnect: true, canJoinCommunity: true, canEnableNotifications: false },
          can_connect: true,
          target_tier: 'pro',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  };

  const container = dom.document.createElement('div');
  dom.document.body.appendChild(container);
  const root = ReactDOMClient.createRoot(container);
  const mockCtx = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: ADMIN_PUB,
    isAdmin: true,
    needsSignature: false,
    verificationState: 'VERIFIED',
  });

  try {
    await act(async () => {
      root.render(
        React.createElement(
          GenesisContext.Provider,
          { value: mockCtx },
          React.createElement(TelegramVerificationCard, {
            connected: true,
            isPro: false,
            isVerified: true,
            needsVerification: false,
            walletAddress: ADMIN_PUB,
          })
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40));
    });
    assert.equal(
      container.querySelector('[data-testid="telegram-unknown-state"]'),
      null,
      'Admin must NOT be blocked by telegram-unknown-state during oracle outage'
    );
    assert.ok(
      container.querySelector('[data-testid="telegram-not-connected-state"]'),
      'Admin must see Connect Telegram button even when tier is unknown'
    );
    const tgText = container.textContent || '';
    assert.ok(
      tgText.includes('ADMIN — Full Access Verified'),
      `Admin Telegram entitlement must show full access verified, got: ${tgText}`
    );
    assert.ok(
      !tgText.includes('Temporarily Unavailable') && !tgText.includes('Not Qualified'),
      `Admin Telegram entitlement must not show unavailable/unqualified, got: ${tgText}`
    );
  } finally {
    await act(async () => {
      root.unmount();
    });
    if (container.parentNode) container.parentNode.removeChild(container);
    globalThis.fetch = origFetch;
    resetGenesisPriceCacheForTests();
  }
});

test('Admin Independence [1/7]: Authorized Admin wallet with zero access token balance verifies cleanly and retains full Admin access across nav, Alpha, Review Queue, verification, and Telegram', async () => {
  rpcMode = 'ok';
  oracleMode = 'ok';
  mockBalancesRaw.set(ADMIN_PUB, '0');
  tgBotCalls.length = 0;
  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();
  installMockFetch();

  // 1. Wallet signature POST /api/auth/session & GET /api/auth/session
  const postRes = await sessionRoute.POST(makeSignedSessionPost(adminKeypair));
  assert.equal(postRes.status, 200);
  const postJson = await postRes.json();
  assert.equal(postJson.authenticated, true);
  assert.equal(postJson.cryptoVerified, true);
  assert.equal(postJson.isAdmin, true);
  assert.equal(postJson.tier, 'free');
  assert.equal(postJson.membershipTier, 'free');
  assert.equal(postJson.verificationStatus, 'VERIFIED');
  assert.equal(postJson.entitlement.permissions.canAccessAdmin, true);
  const setCookie = postRes.headers.get('set-cookie') || '';
  const cookiePair = setCookie.split(';')[0];
  assert.ok(cookiePair.startsWith(`${auth.SESSION_COOKIE_NAME}=`), 'Expected session cookie on Admin auth');

  const getRes = await sessionRoute.GET(
    new NextRequest('http://127.0.0.1:3008/api/auth/session', {
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.isAdmin, true);
  assert.equal(getJson.verificationStatus, 'VERIFIED');

  // 2. Dashboard nav & overview state
  const authState = buildAuthSessionState({
    connectedWallet: ADMIN_PUB,
    walletConnected: true,
    serverAuthenticated: getJson.authenticated,
    serverCryptoVerified: getJson.cryptoVerified,
    serverWallet: getJson.wallet,
    isAdmin: getJson.isAdmin,
    entitlementTier: getJson.membershipTier,
    membershipTier: getJson.membershipTier,
  });
  const navEnt = resolveSidebarEntitlements(authState);
  assert.equal(navEnt.isAdmin, true);
  assert.equal(navEnt.canAccessAlphaFeed, true);
  assert.equal(navEnt.canAccessSubmitAlpha, true);
  assert.equal(navEnt.canAccessAccountHistory, true);
  const reviewQueueNav = DASHBOARD_NAV_ITEMS.find((n) => n.id === 'REVIEW_QUEUE');
  assert.ok(reviewQueueNav, 'REVIEW_QUEUE nav item must exist');
  const overviewModel = buildOverviewModel({ authSession: authState, hasPublishedAlpha: true });
  assert.ok(overviewModel.membershipLabel.includes('ADMIN ACCESS'));

  // 3. Alpha management (GET feed, GET admin scope, POST new call)
  const alphasGet = await alphasRoute.GET(
    new NextRequest('http://127.0.0.1:3008/api/alphas?scope=admin', {
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(alphasGet.status, 200);
  const alphasJson = await alphasGet.json();
  assert.equal(alphasJson.isAdmin, true);
  assert.ok(Array.isArray(alphasJson.adminItems));

  const callBody = JSON.stringify({
    name: 'Admin Zero Bal Test',
    ticker: 'AZERO',
    ca: Keypair.generate().publicKey.toBase58(),
    chain: 'SOL',
    entryMarketCap: '100K',
    marketCap: '100K',
    takeProfitInput: '2x, 5x',
    publishStatus: 'DRAFT',
    callType: 'MAX_ALPHA',
  });
  const createCallRes = await alphasRoute.POST(
    makeSignedAdminReq(adminKeypair, 'http://127.0.0.1:3008/api/alphas', 'POST', callBody)
  );
  assert.equal(createCallRes.status, 200);
  const createCallJson = await createCallRes.json();
  assert.equal(createCallJson.ok, true);
  assert.ok(
    createCallJson.adminItems.some((c) => c.ticker === '$AZERO'),
    'Zero-token Admin must be able to create Alpha calls'
  );

  // 4. Review Queue access
  const queueRes = await adminQueueRoute.GET(
    new NextRequest('http://127.0.0.1:3008/api/admin/alpha-submissions', {
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(queueRes.status, 200);

  // 5. Verification endpoints & Admin Telegram link + /start + /status
  const vStatRes = await verStatusRoute.GET(
    new NextRequest('http://127.0.0.1:3008/api/verification/status', {
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(vStatRes.status, 200);
  const vStatJson = await vStatRes.json();
  assert.equal(vStatJson.isAdmin, true);
  assert.equal(vStatJson.entitlement.verified, true);
  assert.equal(vStatJson.actions.canConnect, true);

  const linkRes = await tgLinkRoute.POST(
    new NextRequest('http://127.0.0.1:3008/api/telegram/link', {
      method: 'POST',
      headers: { cookie: cookiePair },
    })
  );
  assert.equal(linkRes.status, 200);
  const linkJson = await linkRes.json();
  const linkCode = String(linkJson.url).split('start=')[1];
  const completedWallet = await telegram.completeLink(linkCode, 555002, 555002);
  assert.equal(completedWallet, ADMIN_PUB, 'Admin with zero token balance must complete Telegram notification link');
});

test('Admin Independence [2/7]: Authorized Admin wallet remains verifiable and authorized when token RPC is completely unavailable', async () => {
  rpcMode = 'down';
  oracleMode = 'ok';
  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();
  installMockFetch();

  const ent = await resolveWalletEntitlement(ADMIN_PUB);
  assert.equal(ent.isAdmin, true);
  assert.equal(ent.tier, 'unknown');
  assert.equal(ent.verificationStatus, 'VERIFIED');
  assert.equal(ent.permissions.canAccessAdmin, true);
  assert.equal(ent.permissions.canAccessProSignals, true);

  const postRes = await sessionRoute.POST(makeSignedSessionPost(adminKeypair));
  assert.equal(postRes.status, 200);
  const postJson = await postRes.json();
  assert.equal(postJson.isAdmin, true);
  assert.equal(postJson.verificationStatus, 'VERIFIED');
  const cookiePair = (postRes.headers.get('set-cookie') || '').split(';')[0];

  const [alphasRes, queueRes, tgSessRes, linkRes] = await Promise.all([
    alphasRoute.GET(new NextRequest('http://127.0.0.1:3008/api/alphas?scope=admin', { headers: { cookie: cookiePair } })),
    adminQueueRoute.GET(new NextRequest('http://127.0.0.1:3008/api/admin/alpha-submissions', { headers: { cookie: cookiePair } })),
    verSessionRoute.POST(
      new NextRequest('http://127.0.0.1:3008/api/verification/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookiePair },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    ),
    tgLinkRoute.POST(new NextRequest('http://127.0.0.1:3008/api/telegram/link', { method: 'POST', headers: { cookie: cookiePair } })),
  ]);

  assert.equal(alphasRes.status, 200);
  assert.equal(queueRes.status, 200);
  assert.equal(tgSessRes.status, 200);
  assert.equal(linkRes.status, 200);
});

test('Admin Independence [4/7 & 5/7]: Non-Admin zero-balance gets no privileges; non-Admin Member receives Member eligibility only', async () => {
  rpcMode = 'ok';
  oracleMode = 'ok';
  mockBalancesRaw.set(NON_ADMIN_PUB, '0');
  mockBalancesRaw.set(MEMBER_PUB, String(3000 * 10 ** TOKEN_DECIMALS)); // $30 Member (< $100 PRO, no StakePoint)
  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();
  installMockFetch();

  // Zero-balance non-Admin
  const freePost = await sessionRoute.POST(makeSignedSessionPost(nonAdminKeypair));
  assert.equal(freePost.status, 200);
  const freeJson = await freePost.json();
  assert.equal(freeJson.isAdmin, false);
  assert.equal(freeJson.tier, 'free');
  assert.equal(freeJson.verificationStatus, 'NOT_ELIGIBLE');
  const freeCookie = (freePost.headers.get('set-cookie') || '').split(';')[0];

  const [freeAlphas, freeScopeAdmin, freeQueue, freeTgLink, freeTgSess] = await Promise.all([
    alphasRoute.GET(new NextRequest('http://127.0.0.1:3008/api/alphas', { headers: { cookie: freeCookie } })),
    alphasRoute.GET(new NextRequest('http://127.0.0.1:3008/api/alphas?scope=admin', { headers: { cookie: freeCookie } })),
    adminQueueRoute.GET(new NextRequest('http://127.0.0.1:3008/api/admin/alpha-submissions', { headers: { cookie: freeCookie } })),
    tgLinkRoute.POST(new NextRequest('http://127.0.0.1:3008/api/telegram/link', { method: 'POST', headers: { cookie: freeCookie } })),
    verSessionRoute.POST(
      new NextRequest('http://127.0.0.1:3008/api/verification/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: freeCookie },
        body: JSON.stringify({ target_tier: 'member' }),
      })
    ),
  ]);
  assert.equal(freeAlphas.status, 403);
  assert.equal(freeScopeAdmin.status, 403);
  assert.equal(freeQueue.status, 403);
  assert.equal(freeTgLink.status, 403);
  assert.equal(freeTgSess.status, 403);

  // Member ($30 qualifying token) non-Admin -> receives Member only (no MAX_ALPHA, no Submit Alpha, no Admin)
  const memPost = await sessionRoute.POST(makeSignedSessionPost(memberKeypair));
  assert.equal(memPost.status, 200);
  const memJson = await memPost.json();
  assert.equal(memJson.isAdmin, false);
  assert.equal(memJson.tier, 'member');
  assert.equal(memJson.verificationStatus, 'VERIFIED');
  const memCookie = (memPost.headers.get('set-cookie') || '').split(';')[0];

  const [memAlphas, memMax, memScopeAdmin, memQueue, memSubmit, memProTg] = await Promise.all([
    alphasRoute.GET(new NextRequest('http://127.0.0.1:3008/api/alphas', { headers: { cookie: memCookie } })),
    alphasRoute.GET(new NextRequest('http://127.0.0.1:3008/api/alphas?callType=MAX_ALPHA', { headers: { cookie: memCookie } })),
    alphasRoute.GET(new NextRequest('http://127.0.0.1:3008/api/alphas?scope=admin', { headers: { cookie: memCookie } })),
    adminQueueRoute.GET(new NextRequest('http://127.0.0.1:3008/api/admin/alpha-submissions', { headers: { cookie: memCookie } })),
    alphaSubmissionsRoute.POST(
      new NextRequest('http://127.0.0.1:3008/api/alpha-submissions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memCookie, 'idempotency-key': crypto.randomUUID() },
        body: JSON.stringify({
          chain: 'SOLANA',
          ca: Keypair.generate().publicKey.toBase58(),
          ticker: 'MEMONLY',
          xUrl: 'https://x.com/mem/status/1',
          websiteUrl: 'https://mem.xyz',
        }),
      })
    ),
    verSessionRoute.POST(
      new NextRequest('http://127.0.0.1:3008/api/verification/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: memCookie },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    ),
  ]);
  assert.equal(memAlphas.status, 200);
  assert.equal(memMax.status, 403);
  assert.equal(memScopeAdmin.status, 403);
  assert.equal(memQueue.status, 403);
  assert.equal(memSubmit.status, 403);
  assert.equal(memProTg.status, 403);
});

test('Admin Independence [6/7 & 7/7]: Invalid signature (even for ADMIN_WALLET) is rejected; client-side isAdmin manipulation cannot escalate privileges', async () => {
  rpcMode = 'ok';
  oracleMode = 'ok';
  mockBalancesRaw.set(ADMIN_PUB, '0');
  mockBalancesRaw.set(NON_ADMIN_PUB, '0');
  resetGenesisBalanceCachesForTests();
  resetGenesisPriceCacheForTests();
  installMockFetch();

  // 6a. Non-Admin keypair signing a session claim for ADMIN_WALLET -> 401
  const wrongKeyAdminPost = await sessionRoute.POST(
    makeSignedSessionPost(nonAdminKeypair, { walletOverride: ADMIN_PUB })
  );
  assert.equal(wrongKeyAdminPost.status, 401);
  assert.equal(wrongKeyAdminPost.headers.get('set-cookie'), null);

  // 6b. Corrupted Admin signature -> 401 on session & 403 on Admin mutation
  const badSigHex = '00'.repeat(64);
  const badSigAdminPost = await sessionRoute.POST(
    makeSignedSessionPost(adminKeypair, { signatureOverride: badSigHex })
  );
  assert.equal(badSigAdminPost.status, 401);

  const forgedHeaderAlphas = await alphasRoute.POST(
    new NextRequest('http://127.0.0.1:3008/api/alphas', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-admin-wallet': ADMIN_PUB,
        'x-admin-timestamp': String(Date.now()),
        'x-admin-signature': badSigHex,
      },
      body: JSON.stringify({ name: 'Forged', ticker: 'FRG', ca: Keypair.generate().publicKey.toBase58(), chain: 'SOL' }),
    })
  );
  assert.equal(forgedHeaderAlphas.status, 403);

  // 7. Client-side manipulation of isAdmin / tier in request body, query params, and headers
  const spoofedPost = await sessionRoute.POST(
    makeSignedSessionPost(nonAdminKeypair, {
      url: 'http://127.0.0.1:3008/api/auth/session?isAdmin=true&tier=pro',
      extraHeaders: {
        'x-is-admin': 'true',
        'x-admin-wallet': ADMIN_PUB,
      },
      bodyExtra: {
        isAdmin: true,
        tier: 'pro',
        membershipTier: 'pro',
        permissions: { canAccessAdmin: true },
      },
    })
  );
  assert.equal(spoofedPost.status, 200);
  const spoofJson = await spoofedPost.json();
  assert.equal(spoofJson.isAdmin, false, 'Server must ignore client-supplied isAdmin');
  assert.equal(spoofJson.tier, 'free');
  assert.equal(spoofJson.entitlement.permissions.canAccessAdmin, false);
  const spoofCookie = (spoofedPost.headers.get('set-cookie') || '').split(';')[0];

  const [spoofAdminQueue, spoofScopeAdmin, spoofPublish] = await Promise.all([
    adminQueueRoute.GET(
      new NextRequest('http://127.0.0.1:3008/api/admin/alpha-submissions?isAdmin=true', {
        headers: { cookie: spoofCookie, 'x-is-admin': 'true' },
      })
    ),
    alphasRoute.GET(
      new NextRequest('http://127.0.0.1:3008/api/alphas?scope=admin&isAdmin=true', {
        headers: { cookie: spoofCookie, 'x-is-admin': 'true' },
      })
    ),
    alphasRoute.POST(makeSignedAdminReq(nonAdminKeypair, 'http://127.0.0.1:3008/api/alphas', 'POST', '{}')),
  ]);
  assert.equal(spoofAdminQueue.status, 403);
  assert.equal(spoofScopeAdmin.status, 403);
  assert.equal(spoofPublish.status, 403);

  // Client unverified session state cannot grant Admin in buildAuthSessionState even if caller passes isAdmin: true
  const unverifiedClientAdmin = buildAuthSessionState({
    connectedWallet: ADMIN_PUB,
    walletConnected: true,
    serverAuthenticated: false,
    serverCryptoVerified: false,
    serverWallet: null,
    isAdmin: true,
  });
  assert.equal(unverifiedClientAdmin.isAdmin, false);
  assert.equal(unverifiedClientAdmin.cryptoVerified, false);
});

test('Admin Independence [8/7]: DashboardOverview, OnboardingChecklist, and ProProgressBar grant full Admin UI access without access token balance verification', async () => {
  const { DashboardOverview } = await import('../../src/components/dashboard/DashboardOverview.tsx');
  const { ProProgressBar } = await import('../../src/components/dashboard/ProProgressBar.tsx');
  const { VerificationDismissalProvider } = await import('../../src/context/GenesisContext.tsx');

  // 1. Pre-signature Admin banner must not demand token balance checking
  const unverifiedAdminCtx = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: ADMIN_PUB,
    isAdmin: true,
    needsSignature: true,
    verificationState: 'CONNECTED_UNVERIFIED',
  });
  const c1 = dom.document.createElement('div');
  dom.document.body.appendChild(c1);
  const r1 = ReactDOMClient.createRoot(c1);
  try {
    await act(async () => {
      r1.render(
        React.createElement(
          VerificationDismissalProvider,
          null,
          React.createElement(
            GenesisContext.Provider,
            { value: unverifiedAdminCtx },
            React.createElement(DashboardOverview, {
              connected: true,
              walletAddress: ADMIN_PUB,
              shortAddress: `${ADMIN_PUB.slice(0, 4)}...${ADMIN_PUB.slice(-4)}`,
              tier: { id: 'LOCKED' },
              isUnlocked: false,
              isAdmin: false,
              isVerified: false,
              needsVerification: true,
              onVerifyWallet: () => {},
            })
          )
        )
      );
    });
    const t1 = c1.textContent || '';
    assert.ok(t1.includes('No token balance verification is required'), `Expected Admin no-token-balance banner copy, got: ${t1}`);
  } finally {
    await act(async () => {
      r1.unmount();
    });
    if (c1.parentNode) c1.parentNode.removeChild(c1);
  }

  // 2. Verified 0-balance Admin gets full unlocked Overview, completed Admin Step 3 checklist, and unlocked ProProgressBar
  const verifiedAdminSession = {
    walletAddress: ADMIN_PUB,
    walletConnected: true,
    cryptoVerified: true,
    tier: 'guest',
    membershipTier: 'free',
    isAdmin: true,
    stakedAmount: null,
    tokenSymbol: null,
    tierExpiresAt: null,
    telegramConnected: false,
    onboardingComplete: false,
    expiresAt: '2030-01-01T00:00:00.000Z',
  };
  const verifiedAdminCtx = makeMockGenesisContext({
    connected: true,
    publicKeyBase58: ADMIN_PUB,
    isAdmin: true,
    isUnlocked: true,
    needsSignature: false,
    verificationState: 'VERIFIED',
    authSession: verifiedAdminSession,
  });

  const c2 = dom.document.createElement('div');
  dom.document.body.appendChild(c2);
  const r2 = ReactDOMClient.createRoot(c2);
  try {
    await act(async () => {
      r2.render(
        React.createElement(
          VerificationDismissalProvider,
          null,
          React.createElement(
            GenesisContext.Provider,
            { value: verifiedAdminCtx },
            React.createElement(
              'div',
              null,
              React.createElement(DashboardOverview, {
                connected: true,
                walletAddress: ADMIN_PUB,
                shortAddress: `${ADMIN_PUB.slice(0, 4)}...${ADMIN_PUB.slice(-4)}`,
                tier: { id: 'LOCKED' },
                isUnlocked: true,
                isAdmin: true,
                isVerified: true,
                authSession: verifiedAdminSession,
                alphas: [],
                campaigns: [],
              }),
              React.createElement(ProProgressBar, { isPro: false })
            )
          )
        )
      );
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    const t2 = c2.textContent || '';
    assert.ok(t2.includes('ADMIN ACCESS · FULL PLATFORM ACCESS'));
    assert.ok(t2.includes('Admin Access Granted'));
    assert.ok(!t2.includes('PRO VERIFICATION UNAVAILABLE'), `Admin must not see PRO unavailable, got: ${t2}`);
    assert.ok(!t2.includes('Stake for Pro ($100 / 60d)'), `Admin checklist must not prompt token staking, got: ${t2}`);
    assert.equal(c2.querySelectorAll('[data-testid="pro-progress-bar"]').length, 1, 'Overview hides ProProgressBar for Admin; standalone Wallet bar shows 100% Admin access');
  } finally {
    await act(async () => {
      r2.unmount();
    });
    if (c2.parentNode) c2.parentNode.removeChild(c2);
  }
});
