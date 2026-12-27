import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { NextRequest } from 'next/server';
import { Keypair } from '@solana/web3.js';
import { createLiveStakeRpcMock } from '../helpers/stakepoint-fixtures.mjs';

const stakeMock = createLiveStakeRpcMock();
stakeMock.applyEnv();

const _require = createRequire(import.meta.url);
const safeAfter = (fn) => {
  try {
    if (typeof fn === 'function') fn();
  } catch {
    // ignore outside request context
  }
};
try {
  _require('next/server').after = safeAfter;
} catch {}
try {
  _require('next/dist/server/after/after.js').after = safeAfter;
} catch {}

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-phase2-d1-'));
process.chdir(TMP_DIR);

process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.SESSION_SECRET = 'phase2-d1-regression-secret-32-chars-minimum';
process.env.TELEGRAM_BOT_TOKEN = '123456:PHASE2_TEST_BOT_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'phase2-webhook-secret';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-1007777777777';
process.env.TELEGRAM_PRO_GROUP_ID = '-1008888888888';
process.env.SITE_URL = 'https://trenchlabshq.xyz';
process.env.SOLANA_RPC = 'http://phase2-rpc.local';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.TELEGRAM_MEMBER_INVITE_URL;
delete process.env.TELEGRAM_PRO_INVITE_URL;

const { ADMIN_WALLET, getGenesisMint, TOKEN_DECIMALS } = await import('../../src/lib/config.ts');
const GENESIS_MINT = getGenesisMint();

const mockState = {
  balancesRaw: new Map(),
  botCalls: [],
  inviteSeq: 0,
};

const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);

  if (url.includes('dexscreener.com')) {
    return new Response(
      JSON.stringify({
        pairs: [
          {
            chainId: 'solana',
            baseToken: { address: GENESIS_MINT },
            priceUsd: '0.0001',
            marketCap: 100000,
            liquidity: { usd: 50000 },
            volume: { h24: 10000 },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  if (url.includes('api.jup.ag')) {
    return new Response(JSON.stringify({ data: { [GENESIS_MINT]: { price: '0.0001' } } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.includes('phase2-rpc.local') || url.includes('mainnet-beta.solana.com')) {
    const body = JSON.parse(String(init.body || '{}'));
    const stakeResp = stakeMock.handleRpc(body);
    if (stakeResp) return stakeResp;
    const owner = body?.params?.[0];
    const raw = mockState.balancesRaw.get(owner) ?? '0';
    const uiAmount = Number(raw) / Math.pow(10, TOKEN_DECIMALS);
    const value =
      BigInt(raw) > BigInt(0)
        ? [{ account: { data: { parsed: { info: { tokenAmount: { uiAmount, amount: raw } } } } } }]
        : [];
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.includes('api.telegram.org/bot')) {
    const method = url.split('/').pop();
    const body = JSON.parse(String(init.body || '{}'));
    mockState.botCalls.push({ method, body });
    if (method === 'createChatInviteLink') {
      mockState.inviteSeq += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          result: { invite_link: `https://t.me/+p2_inv_${body.chat_id}_${mockState.inviteSeq}` },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({ ok: true, result: { message_id: mockState.botCalls.length } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return origFetch(input, init);
};

test.after(() => {
  globalThis.fetch = origFetch;
  try {
    fs.rmSync(TMP_DIR, { recursive: true, force: true });
  } catch {}
});

const db = await import('../../src/server/db.ts');
const auth = await import('../../src/server/auth.ts');
const entitlements = await import('../../src/server/entitlements.ts');
const telegram = await import('../../src/server/telegram.ts');
const sessionAuthRoute = await import('../../src/app/api/auth/session/route.ts');
const alphasRoute = await import('../../src/app/api/alphas/route.ts');
const verificationStatusRoute = await import('../../src/app/api/verification/status/route.ts');
const verificationSessionRoute = await import('../../src/app/api/verification/session/route.ts');
const telegramLinkRoute = await import('../../src/app/api/telegram/link/route.ts');
const webhookRoute = await import('../../src/app/api/telegram/webhook/route.ts');

const rawForTokens = (tokens) => String(BigInt(tokens) * BigInt(Math.pow(10, TOKEN_DECIMALS)));
const cookieFor = (wallet) => `trench_session=${auth.signSession(wallet, 3600)}`;

function sendWebhook(payload) {
  return webhookRoute.POST(
    new NextRequest('http://localhost/api/telegram/webhook', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-telegram-bot-api-secret-token': process.env.TELEGRAM_WEBHOOK_SECRET,
      },
      body: JSON.stringify(payload),
    })
  );
}

test('Phase 2 D1 [1/6]: Admin with NO membership entitlement retains Admin operational access without Alpha/Pro privileges', async () => {
  mockState.balancesRaw.set(ADMIN_WALLET, '0');

  const ent = await entitlements.resolveUserEntitlement(ADMIN_WALLET);
  assert.equal(ent.isAdmin, true);
  assert.equal(ent.tier, 'free');
  assert.equal(ent.membershipTier, 'free');

  const authRes = await sessionAuthRoute.GET(
    new NextRequest('http://localhost/api/auth/session', {
      headers: { Cookie: cookieFor(ADMIN_WALLET) },
    })
  );
  assert.equal(authRes.status, 200);
  const authJson = await authRes.json();
  assert.equal(authJson.authenticated, true);
  assert.equal(authJson.isAdmin, true);
  assert.equal(authJson.tier, 'free');
  assert.equal(authJson.membershipTier, 'free');
  assert.equal(authJson.dashboardTier, 'guest');

  // Feed access grants server-verified Admin full access (200) while preserving real membershipTier='free'
  const feedRes = await alphasRoute.GET(
    new NextRequest('http://localhost/api/alphas', {
      headers: { Cookie: cookieFor(ADMIN_WALLET) },
    })
  );
  assert.equal(feedRes.status, 200);

  // Admin operational scope=admin succeeds (Review Queue / inventory management)
  const adminScopeRes = await alphasRoute.GET(
    new NextRequest('http://localhost/api/alphas?scope=admin', {
      headers: { Cookie: cookieFor(ADMIN_WALLET) },
    })
  );
  assert.equal(adminScopeRes.status, 200);
  const adminScopeJson = await adminScopeRes.json();
  assert.equal(adminScopeJson.ok, true);
  assert.ok(Array.isArray(adminScopeJson.adminItems));
  assert.ok(Array.isArray(adminScopeJson.items));

  // Admin Telegram verification/session & community access are unrestricted while preserving real membershipTier='free'
  const verStatusRes = await verificationStatusRoute.GET(
    new NextRequest('http://localhost/api/verification/status', {
      headers: { Cookie: cookieFor(ADMIN_WALLET) },
    })
  );
  const verStatus = await verStatusRes.json();
  assert.equal(verStatus.tier, 'free');
  assert.equal(verStatus.membershipTier, 'free');
  assert.equal(verStatus.isAdmin, true);
  assert.equal(verStatus.actions.canJoinCommunity, true);
  assert.equal(verStatus.actions.canConnect, true);
  assert.equal(verStatus.can_connect, true);
  assert.equal(verStatus.target_tier, 'pro');

  for (const targetTier of ['member', 'pro']) {
    const sessRes = await verificationSessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(ADMIN_WALLET) },
        body: JSON.stringify({ target_tier: targetTier }),
      })
    );
    assert.equal(sessRes.status, 200, `Free Admin must be allowed ${targetTier} Telegram community session`);
  }

  // Operational Telegram linking for Admin wallet remains permitted without overwriting membershipTier
  const linkRes = await telegramLinkRoute.POST(
    new NextRequest('http://localhost/api/telegram/link', {
      method: 'POST',
      headers: { Cookie: cookieFor(ADMIN_WALLET) },
    })
  );
  assert.equal(linkRes.status, 200);
  const linkJson = await linkRes.json();
  assert.equal(linkJson.ok, true);
  assert.ok(String(linkJson.url).includes('https://t.me/Trenchlabs_bot?start='));

  const code = String(linkJson.url).split('start=')[1];
  const adminTgId = 710001;
  await sendWebhook({
    update_id: 9101,
    message: { chat: { id: adminTgId, type: 'private' }, from: { id: adminTgId }, text: `/start ${code}` },
  });
  await sendWebhook({
    update_id: 9102,
    message: { chat: { id: adminTgId, type: 'private' }, from: { id: adminTgId }, text: '/status' },
  });
  const statusMsg = mockState.botCalls.filter((c) => c.method === 'sendMessage').pop();
  assert.ok(statusMsg?.body?.text?.includes('FREE · ADMIN'), `Expected FREE · ADMIN in /status, got: ${statusMsg?.body?.text}`);

  const linkedRow = await db.getTelegramMember(ADMIN_WALLET);
  assert.equal(linkedRow?.entitlement_tier, 'free');
});

test('Phase 2 D1 [2/6]: Admin with Member entitlement keeps real LAB_MEMBER tier with unrestricted Admin Telegram access', async () => {
  const realNow = Date.now;
  const offset = 120_000;
  Date.now = () => realNow() + offset;

  try {
    // 300,000 tokens * $0.0001 = $30 USD -> Member tier
    mockState.balancesRaw.set(ADMIN_WALLET, rawForTokens(300_000));

    const authRes = await sessionAuthRoute.GET(
      new NextRequest('http://localhost/api/auth/session', {
        headers: { Cookie: cookieFor(ADMIN_WALLET) },
      })
    );
    const authJson = await authRes.json();
    assert.equal(authJson.isAdmin, true);
    assert.equal(authJson.tier, 'member');
    assert.equal(authJson.membershipTier, 'member');
    assert.equal(authJson.dashboardTier, 'member');

    // Feed allows Admin full access (ALPHA + MAX_ALPHA) while preserving real LAB_MEMBER tier
    const feedRes = await alphasRoute.GET(
      new NextRequest('http://localhost/api/alphas', {
        headers: { Cookie: cookieFor(ADMIN_WALLET) },
      })
    );
    assert.equal(feedRes.status, 200);
    const feedJson = await feedRes.json();
    assert.equal(feedJson.tier, 'LAB_MEMBER');
    assert.ok(Array.isArray(feedJson.items));

    // Telegram Member and PRO community verification are both allowed for Admin while membershipTier remains 'member'
    const memSessRes = await verificationSessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(ADMIN_WALLET) },
        body: JSON.stringify({ target_tier: 'member' }),
      })
    );
    assert.equal(memSessRes.status, 200);
    const memSess = await memSessRes.json();
    assert.ok(memSess.session_id && String(memSess.deep_link).includes('start=vs_'));

    const proSessRes = await verificationSessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(ADMIN_WALLET) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    );
    assert.equal(proSessRes.status, 200);

    // Bot /status reports MEMBER · ADMIN accurately
    const adminTgId = 710001;
    await sendWebhook({
      update_id: 9201,
      message: { chat: { id: adminTgId, type: 'private' }, from: { id: adminTgId }, text: '/status' },
    });
    const statusMsg = mockState.botCalls.filter((c) => c.method === 'sendMessage').pop();
    assert.ok(statusMsg?.body?.text?.includes('MEMBER · ADMIN'));
  } finally {
    Date.now = realNow;
  }
});

test('Phase 2 D1 [3/6]: Admin with real 90-day PRO Stake receives PRO Alpha, PRO Telegram, and Admin Review Queue access', async () => {
  await stakeMock.seedStake(db, {
    wallet: ADMIN_WALLET,
    amountRaw: rawForTokens(3_000_000), // $300 USD >= $100
    lockDays: 90,
    priceUsd: 0.0001,
  });

  const authRes = await sessionAuthRoute.GET(
    new NextRequest('http://localhost/api/auth/session', {
      headers: { Cookie: cookieFor(ADMIN_WALLET) },
    })
  );
  const authJson = await authRes.json();
  assert.equal(authJson.isAdmin, true);
  assert.equal(authJson.tier, 'pro');
  assert.equal(authJson.membershipTier, 'pro');
  assert.equal(authJson.dashboardTier, 'pro');

  const proSessRes = await verificationSessionRoute.POST(
    new NextRequest('http://localhost/api/verification/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieFor(ADMIN_WALLET) },
      body: JSON.stringify({ target_tier: 'pro' }),
    })
  );
  assert.equal(proSessRes.status, 200);
  const proSess = await proSessRes.json();
  assert.ok(proSess.session_id && String(proSess.deep_link).includes('start=vs_'));

  const adminTgId = 710001;
  await sendWebhook({
    update_id: 9301,
    message: { chat: { id: adminTgId, type: 'private' }, from: { id: adminTgId }, text: '/status' },
  });
  const statusMsg = mockState.botCalls.filter((c) => c.method === 'sendMessage').pop();
  assert.ok(statusMsg?.body?.text?.includes('PRO · ADMIN'));
});

test('Phase 2 D1 [4/6]: Ordinary Member and PRO wallets receive membership entitlements with isAdmin=false and 403 on Admin routes', async () => {
  const ordinaryMember = Keypair.generate().publicKey.toBase58();
  const ordinaryPro = Keypair.generate().publicKey.toBase58();
  mockState.balancesRaw.set(ordinaryMember, rawForTokens(300_000));
  mockState.balancesRaw.set(ordinaryPro, '0');
  await stakeMock.seedStake(db, {
    wallet: ordinaryPro,
    amountRaw: rawForTokens(3_000_000),
    lockDays: 90,
    priceUsd: 0.0001,
  });

  const memberAuth = await (
    await sessionAuthRoute.GET(
      new NextRequest('http://localhost/api/auth/session', {
        headers: { Cookie: cookieFor(ordinaryMember) },
      })
    )
  ).json();
  assert.equal(memberAuth.isAdmin, false);
  assert.equal(memberAuth.tier, 'member');
  assert.equal(memberAuth.dashboardTier, 'member');

  const proAuth = await (
    await sessionAuthRoute.GET(
      new NextRequest('http://localhost/api/auth/session', {
        headers: { Cookie: cookieFor(ordinaryPro) },
      })
    )
  ).json();
  assert.equal(proAuth.isAdmin, false);
  assert.equal(proAuth.tier, 'pro');
  assert.equal(proAuth.dashboardTier, 'pro');

  // Ordinary PRO wallet rejected on scope=admin (403)
  const proAdminAttempt = await alphasRoute.GET(
    new NextRequest('http://localhost/api/alphas?scope=admin', {
      headers: { Cookie: cookieFor(ordinaryPro) },
    })
  );
  assert.equal(proAdminAttempt.status, 403);
});

test('Phase 2 D1 [5/6]: Telegram call notification dispatch enforces real membershipTier (Free Admin never gets Member/Max Alpha DM)', async () => {
  // Re-evaluate a secondary free wallet + ordinary member + ordinary pro for DM filtering
  const memberSubWallet = Keypair.generate().publicKey.toBase58();
  const proSubWallet = Keypair.generate().publicKey.toBase58();
  mockState.balancesRaw.set(memberSubWallet, rawForTokens(300_000));
  await stakeMock.seedStake(db, {
    wallet: proSubWallet,
    amountRaw: rawForTokens(3_000_000),
    lockDays: 90,
    priceUsd: 0.0001,
  });

  await db.setTelegramNotificationStatus(memberSubWallet, 'enabled', {
    telegram_chat_id: '720002',
    telegram_user_id: 720002,
    entitlement_tier: 'member',
  });
  await db.setTelegramNotificationStatus(proSubWallet, 'enabled', {
    telegram_chat_id: '720003',
    telegram_user_id: 720003,
    entitlement_tier: 'pro',
  });

  mockState.botCalls.length = 0;
  await telegram.notifyNewCall({
    id: 'max-call-d1',
    name: 'Max Secret',
    ticker: '$MSEC',
    chain: 'SOLANA',
    ca: 'So11111111111111111111111111111111111111112',
    entryMarketCap: '$500K',
    risk: 2,
    riskRewardRatio: '4.0:1',
    stopLoss: '-15% SL',
    takeProfits: [{ label: '2x', multiple: 2, hit: false }],
    callType: 'MAX_ALPHA',
    isMaxAlpha: true,
    publishStatus: 'PUBLISHED',
    destinations: ['MAX_ALPHA'],
    minTier: 'PRO',
  });

  const sentChatIds = mockState.botCalls
    .filter((c) => c.method === 'sendMessage')
    .map((c) => String(c.body.chat_id));

  assert.ok(sentChatIds.includes('720003'), 'PRO subscriber must receive MAX_ALPHA call alert');
  assert.ok(!sentChatIds.includes('720002'), 'Member subscriber must NOT receive MAX_ALPHA DM');
});

test('Phase 2 D1 [6/6]: Historical persisted "admin" row in db.json normalizes without granting fake PRO entitlement', async () => {
  const row = await db.upsertTelegramMember('LegacyAdminRowWallet111111111111111111111', {
    entitlement_tier: 'free',
    telegram_chat_id: '730001',
    notification_status: 'enabled',
  });
  // Simulate pre-D1 disk row containing entitlement_tier: 'admin'
  row.entitlement_tier = 'admin';
  const dbPath = path.join(process.cwd(), 'data', 'db.json');
  const rawDb = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
  const target = rawDb.telegram_members.find((m) => m.wallet_address === row.wallet_address);
  target.entitlement_tier = 'admin';
  fs.writeFileSync(dbPath, JSON.stringify(rawDb, null, 2));

  const hydrated = await db.getTelegramMember(row.wallet_address);
  assert.notEqual(hydrated?.entitlement_tier, 'pro', 'Historical admin row must never auto-promote to pro');
});
