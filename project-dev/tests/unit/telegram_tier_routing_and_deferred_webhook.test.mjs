import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { createLiveStakeRpcMock, detPubkey, TEST_GENESIS_MINT } from '../helpers/stakepoint-fixtures.mjs';

const stakeMock = createLiveStakeRpcMock();
stakeMock.applyEnv();

const TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'trench-tg-routing-'));
process.chdir(TMP_DIR);

process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.SESSION_SECRET = 'test-telegram-routing-session-secret-32-chars';
process.env.TELEGRAM_BOT_TOKEN = '777666:ROUTING_TEST_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'routing-test-webhook-secret';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-1005555555551';
process.env.TELEGRAM_PRO_GROUP_ID = '-1005555555552';
process.env.SITE_URL = 'https://trenchlabshq.xyz';
process.env.SOLANA_RPC = 'http://mock-routing-rpc.local';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.TELEGRAM_MEMBER_INVITE_URL;
delete process.env.TELEGRAM_PRO_INVITE_URL;

const GENESIS_MINT = TEST_GENESIS_MINT;
const ADMIN_WALLET = 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e';

const mockState = {
  balancesRaw: new Map(),
  rpcFailWallets: new Set(),
  rpcOutage: false,
  sendMessageOverride: null,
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
            fdv: 100000,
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

  if (url.includes('mock-routing-rpc.local') || url.includes('mainnet-beta.solana.com')) {
    if (mockState.rpcOutage) {
      return new Response('RPC Unavailable', { status: 503 });
    }
    const body = JSON.parse(String(init.body || '{}'));
    const stakeResp = stakeMock.handleRpc(body);
    if (stakeResp) return stakeResp;
    const owner = body?.params?.[0];
    if (mockState.rpcFailWallets.has(owner)) {
      return new Response('RPC Unavailable', { status: 503 });
    }
    const raw = mockState.balancesRaw.get(owner) ?? '0';
    const value =
      BigInt(raw) > BigInt(0)
        ? [{ account: { data: { parsed: { info: { tokenAmount: { uiAmount: Number(raw) / 1e6, amount: raw } } } } } }]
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
    if (method === 'sendMessage' && typeof mockState.sendMessageOverride === 'function') {
      return mockState.sendMessageOverride(body);
    }
    if (method === 'createChatInviteLink') {
      mockState.inviteSeq += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          result: { invite_link: `https://t.me/+dyn_${body.chat_id}_${mockState.inviteSeq}` },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: mockState.botCalls.length } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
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
const tg = await import('../../src/server/telegram.ts');
const sessionRoute = await import('../../src/app/api/verification/session/route.ts');
const statusRoute = await import('../../src/app/api/verification/status/route.ts');
const notifRoute = await import('../../src/app/api/verification/notifications/route.ts');
const webhookRoute = await import('../../src/app/api/telegram/webhook/route.ts');

const MEMBER_GID = Number(process.env.TELEGRAM_MEMBER_GROUP_ID);
const PRO_GID = Number(process.env.TELEGRAM_PRO_GROUP_ID);

let updateSeq = 80_000;
const nextUpdateId = () => ++updateSeq;
const cookieFor = (wallet) => `trench_session=${auth.signSession(wallet, 3600)}`;

function postWebhook(payload) {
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

async function seedStake(wallet, amountRaw, lockDays) {
  await stakeMock.seedStake(db, { wallet, amountRaw, lockDays, priceUsd: 0.0001 });
}

test('Issue 1 [1-6]: Strict tier-group enforcement (PRO rejected from Member & redirected, Member rejected from PRO, Admin 0-balance permitted, Member->PRO upgrade removes old Member)', async () => {
  const memWallet = detPubkey('StrictMemberWallet');
  const proWallet = detPubkey('StrictProWallet');
  const upgWallet = detPubkey('UpgradeMemberToProWallet');

  const memTgId = 601001;
  const proTgId = 601002;
  const upgTgId = 601003;
  const adminTgId = 601004;

  mockState.balancesRaw.set(memWallet, '250000000000'); // $25 Member
  mockState.balancesRaw.set(upgWallet, '250000000000'); // Starts as Member ($25)
  mockState.balancesRaw.set(ADMIN_WALLET, '0'); // Zero balance Admin
  await seedStake(proWallet, '3000000000000', 90); // $300 90d PRO

  // Link all four identities cleanly via deep link verification sessions
  const memSess = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(memWallet) },
        body: JSON.stringify({ target_tier: 'member' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(memSess.session_id, memTgId, memTgId);

  // Non-Admin PRO wallet requesting target_tier='member' session must fail closed (403 wrong_group_tier)
  const proMemSessAttempt = await sessionRoute.POST(
    new NextRequest('http://localhost/api/verification/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieFor(proWallet) },
      body: JSON.stringify({ target_tier: 'member' }),
    })
  );
  assert.equal(proMemSessAttempt.status, 403);
  const proMemSessErr = await proMemSessAttempt.json();
  assert.equal(proMemSessErr.error, 'wrong_group_tier');

  const proSess = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(proWallet) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(proSess.session_id, proTgId, proTgId);

  // 1. Member joins Member group -> accepted
  const r1 = await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: MEMBER_GID, type: 'supergroup' },
      new_chat_member: { user: { id: memTgId }, status: 'member' },
    },
  });
  assert.equal(r1.status, 200);
  const memRow = await db.getTelegramMember(memWallet);
  assert.equal(memRow?.group_status, 'joined');
  assert.equal(memRow?.tier, 'member');
  assert.equal(memRow?.group_id, String(MEMBER_GID));

  // 2. Member tries to join PRO group -> rejected & evicted
  const kicksBeforeMemPro = mockState.botCalls.filter((c) => c.method === 'banChatMember').length;
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: memTgId }, status: 'member' },
    },
  });
  assert.ok(
    mockState.botCalls
      .slice(kicksBeforeMemPro)
      .some((c) => c.method === 'banChatMember' && c.body.chat_id === PRO_GID && c.body.user_id === memTgId)
  );

  // 4. Non-Admin PRO joins Member group -> REJECTED, evicted from Member, NEVER downgraded to 'member', fresh PRO invite issued!
  const callsBeforeProWrong = mockState.botCalls.length;
  const rWrongPro = await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: MEMBER_GID, type: 'supergroup' },
      new_chat_member: { user: { id: proTgId }, status: 'member' },
    },
  });
  assert.equal(rWrongPro.status, 200);
  const rWrongProJson = await rWrongPro.json();
  assert.equal(rWrongProJson.action, 'redirected_pro_from_member_group');

  const wrongProCalls = mockState.botCalls.slice(callsBeforeProWrong);
  assert.ok(
    wrongProCalls.some((c) => c.method === 'banChatMember' && c.body.chat_id === MEMBER_GID && c.body.user_id === proTgId),
    'PRO user joining Member group must be removed from Member group'
  );
  assert.ok(
    wrongProCalls.some((c) => c.method === 'createChatInviteLink' && c.body.chat_id === PRO_GID),
    'PRO user redirected from Member group must receive a fresh PRO single-use invite'
  );

  const proAfterWrong = await db.getTelegramMember(proWallet);
  assert.equal(proAfterWrong?.tier, 'pro', 'PRO recorded tier must NEVER be silently downgraded to member');
  assert.equal(proAfterWrong?.group_status, 'invite_pending');
  assert.equal(proAfterWrong?.group_id, String(PRO_GID));

  // Secondary exit ('left' / 'kicked') event emitted by Telegram from Member group must NOT clobber PRO state
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: MEMBER_GID, type: 'supergroup' },
      new_chat_member: { user: { id: proTgId }, status: 'kicked' },
    },
  });
  assert.equal((await db.getTelegramMember(proWallet))?.group_status, 'invite_pending');
  assert.equal((await db.getTelegramMember(proWallet))?.tier, 'pro');

  // 3. PRO joins PRO group -> accepted!
  const rValidPro = await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: proTgId }, status: 'member' },
    },
  });
  assert.equal(rValidPro.status, 200);
  const proJoined = await db.getTelegramMember(proWallet);
  assert.equal(proJoined?.group_status, 'joined');
  assert.equal(proJoined?.tier, 'pro');
  assert.equal(proJoined?.group_id, String(PRO_GID));

  // If already-joined PRO wallet touches Member group again, remove from Member and preserve PRO 'joined'!
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: MEMBER_GID, type: 'supergroup' },
      new_chat_member: { user: { id: proTgId }, status: 'member' },
    },
  });
  const proPreserved = await db.getTelegramMember(proWallet);
  assert.equal(proPreserved?.group_status, 'joined');
  assert.equal(proPreserved?.tier, 'pro');
  assert.equal(proPreserved?.group_id, String(PRO_GID));

  // 5. Admin with zero balance allowed into PRO group and Member group; Dashboard status and bot /status agree
  const adminSess = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(ADMIN_WALLET) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(adminSess.session_id, adminTgId, adminTgId);
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: adminTgId }, status: 'member' },
    },
  });
  const adminStatusJson = await (
    await statusRoute.GET(new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(ADMIN_WALLET) } }))
  ).json();
  assert.equal(adminStatusJson.isAdmin, true);
  assert.equal(adminStatusJson.entitlement.tier, 'free');
  assert.equal(adminStatusJson.telegram.community.status, 'joined');
  assert.equal(adminStatusJson.actions.canEnableNotifications, true);

  await postWebhook({
    update_id: nextUpdateId(),
    message: { chat: { id: adminTgId, type: 'private' }, from: { id: adminTgId }, text: '/status' },
  });
  const adminBotStatus = mockState.botCalls.filter((c) => c.method === 'sendMessage').pop();
  assert.ok(adminBotStatus?.body?.text?.includes('FREE · ADMIN'));
  assert.ok(adminBotStatus?.body?.text?.includes('Community: Pro'));
  assert.ok(adminBotStatus?.body?.text?.includes('Group Membership: <b>Joined</b>'));

  // 6. Member -> PRO upgrade via Dashboard session: confirms PRO join AND removes from old Member group
  const upgSess1 = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(upgWallet) },
        body: JSON.stringify({ target_tier: 'member' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(upgSess1.session_id, upgTgId, upgTgId);
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: MEMBER_GID, type: 'supergroup' },
      new_chat_member: { user: { id: upgTgId }, status: 'member' },
    },
  });
  assert.equal((await db.getTelegramMember(upgWallet))?.group_id, String(MEMBER_GID));

  // Stake for PRO, verify via Dashboard session for PRO, then confirm PRO join
  await seedStake(upgWallet, '3000000000000', 90);
  const upgSess2 = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(upgWallet) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(upgSess2.session_id, upgTgId, upgTgId);

  const callsBeforeUpgJoin = mockState.botCalls.length;
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: upgTgId }, status: 'member' },
    },
  });
  const upgCalls = mockState.botCalls.slice(callsBeforeUpgJoin);
  assert.ok(
    upgCalls.some((c) => c.method === 'banChatMember' && c.body.chat_id === MEMBER_GID && c.body.user_id === upgTgId),
    'Upgrading from Member to Pro via dashboard must remove old Member group access once Pro join confirms'
  );
  const upgFinal = await db.getTelegramMember(upgWallet);
  assert.equal(upgFinal?.tier, 'pro');
  assert.equal(upgFinal?.group_status, 'joined');
  assert.equal(upgFinal?.group_id, String(PRO_GID));
});

test('Issue 2 [1-6]: Deferred unknown entitlement preserves webhook event, returns 503 retryable, deduplicates active leases, recovers on retry & handles retry exhaustion', async () => {
  const wallet = detPubkey('DeferredWebhookProWallet');
  const tgId = 602001;
  await seedStake(wallet, '3000000000000', 90);

  const sess = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(wallet) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(sess.session_id, tgId, tgId);

  // 1. Temporary RPC outage during PRO join -> webhook returns 503 retryable, NOT completed, payload preserved!
  mockState.rpcOutage = true;
  const deferredUpdateId = nextUpdateId();
  const deferredUpdate = {
    update_id: deferredUpdateId,
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: tgId }, status: 'member' },
    },
  };

  const callsBeforeDefer = mockState.botCalls.length;
  const deferRes1 = await postWebhook(deferredUpdate);
  assert.equal(deferRes1.status, 503, 'Deferred unknown entitlement must return 503 so Telegram retries');
  const deferJson1 = await deferRes1.json();
  assert.equal(deferJson1.deferred, true);
  assert.equal(deferJson1.retryable, true);
  assert.equal(deferJson1.status, 'retryable_failed');
  assert.equal(mockState.botCalls.length, callsBeforeDefer, 'Must NOT ban, invite, or send DM when entitlement is unknown');

  const memberDuringOutage = await db.getTelegramMember(wallet);
  assert.equal(memberDuringOutage?.group_status, 'invite_pending');
  assert.equal(memberDuringOutage?.in_group, false);

  const retryableList = await db.listRetryableWebhookEvents('chat_member');
  const preservedEv = retryableList.find((e) => e.update_id === deferredUpdateId);
  assert.ok(preservedEv, 'Original chat_member event must be preserved in durable retryable storage');
  assert.equal(preservedEv?.attempt_count, 1);
  assert.ok(preservedEv?.deferred_payload);

  // 2 & 3. RPC recovers -> retrying the SAME update_id succeeds and marks completed!
  mockState.rpcOutage = false;
  const recoverRes = await postWebhook(deferredUpdate);
  assert.equal(recoverRes.status, 200);
  const recoverJson = await recoverRes.json();
  assert.equal(recoverJson.ok, true);
  assert.equal(recoverJson.action, 'confirmed_joined_pro');

  const memberAfterRecover = await db.getTelegramMember(wallet);
  assert.equal(memberAfterRecover?.group_status, 'joined');
  assert.equal(memberAfterRecover?.in_group, true);

  // 5. Duplicate replay of completed update_id is ignored idempotently without re-mutating
  const dupCompleted = await postWebhook(deferredUpdate);
  const dupCompletedJson = await dupCompleted.json();
  assert.equal(dupCompleted.status, 200);
  assert.equal(dupCompletedJson.duplicate, true);
  assert.equal(dupCompletedJson.status, 'completed');

  // 4 & 6. Persistent RPC outage -> reconcileDeferredWebhookEvents keeps retryable up to MAX_WEBHOOK_ATTEMPTS, then enters recoverable permanently_failed state!
  const wallet2 = detPubkey('RetryExhaustWallet');
  const tgId2 = 602002;
  await seedStake(wallet2, '3000000000000', 90);
  const sess2 = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(wallet2) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(sess2.session_id, tgId2, tgId2);

  mockState.rpcOutage = true;
  const exhaustUpdateId = nextUpdateId();
  const exhaustPayload = {
    update_id: exhaustUpdateId,
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: tgId2 }, status: 'member' },
    },
  };

  for (let attempt = 1; attempt < db.MAX_WEBHOOK_ATTEMPTS; attempt++) {
    const r = await postWebhook(exhaustPayload);
    assert.equal(r.status, 503, `Attempt ${attempt} should return 503 retryable`);
  }
  // Final attempt hits MAX_WEBHOOK_ATTEMPTS -> transitions to permanently_failed cleanly
  const finalAttempt = await postWebhook(exhaustPayload);
  assert.equal(finalAttempt.status, 200);
  const finalJson = await finalAttempt.json();
  assert.equal(finalJson.status, 'permanently_failed');
  assert.equal(finalJson.retryable, false);

  // Access must remain blocked/unjoined during outage, AND recover cleanly once RPC returns via fresh verification
  assert.equal((await db.getTelegramMember(wallet2))?.in_group, false);
  mockState.rpcOutage = false;
  const recoverySess = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(wallet2) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  const recoveryVerify = await tg.handleTelegramVerification(recoverySess.session_id, tgId2, tgId2);
  assert.equal(recoveryVerify.success, true, 'User remains cleanly recoverable after webhook retry exhaustion');

  // Reconcile worker test: deferred update stored during outage reconciles automatically via reconcileDeferredWebhookEvents() once RPC recovers!
  const wallet3 = detPubkey('ReconcileWorkerWallet');
  const tgId3 = 602003;
  await seedStake(wallet3, '3000000000000', 90);
  const sess3 = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(wallet3) },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(sess3.session_id, tgId3, tgId3);
  mockState.rpcOutage = true;
  await postWebhook({
    update_id: nextUpdateId(),
    chat_member: {
      chat: { id: PRO_GID, type: 'supergroup' },
      new_chat_member: { user: { id: tgId3 }, status: 'member' },
    },
  });
  assert.equal((await db.getTelegramMember(wallet3))?.in_group, false);

  mockState.rpcOutage = false;
  const recOut = await tg.reconcileDeferredWebhookEvents();
  assert.ok(recOut.completed >= 1);
  assert.equal((await db.getTelegramMember(wallet3))?.group_status, 'joined');
  assert.equal((await db.getTelegramMember(wallet3))?.in_group, true);

  // Active lease dedup test: an active processing lease prevents parallel duplicate mutations
  const activeId = nextUpdateId();
  const activeClaim = await db.claimWebhookUpdate(activeId, 'chat_member', 30_000, { test: true });
  assert.equal(activeClaim.claimed, true);
  const concurrentDupRes = await postWebhook({
    update_id: activeId,
    chat_member: { chat: { id: PRO_GID, type: 'supergroup' }, new_chat_member: { user: { id: tgId3 }, status: 'member' } },
  });
  const concurrentDupJson = await concurrentDupRes.json();
  assert.equal(concurrentDupJson.duplicate, true);
  assert.equal(concurrentDupJson.status, 'processing');

  // Notifications & identity independence check: notifications/route.ts succeeds only when eligible without granting group_status='joined'
  const notifTestWallet = detPubkey('NotifIndependenceWallet');
  const notifTgId = 602004;
  mockState.balancesRaw.set(notifTestWallet, '250000000000');
  const nSess = await (
    await sessionRoute.POST(
      new NextRequest('http://localhost/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(notifTestWallet) },
        body: JSON.stringify({ target_tier: 'member' }),
      })
    )
  ).json();
  await tg.handleTelegramVerification(nSess.session_id, notifTgId, notifTgId);
  const nEnable = await notifRoute.POST(
    new NextRequest('http://localhost/api/verification/notifications', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookieFor(notifTestWallet) },
      body: JSON.stringify({ enabled: true }),
    })
  );
  assert.equal(nEnable.status, 200);
  const nStatus = await (
    await statusRoute.GET(new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(notifTestWallet) } }))
  ).json();
  assert.equal(nStatus.telegram.notifications.status, 'enabled');
  assert.equal(nStatus.telegram.community.status, 'invite_pending', 'Enabling alerts must never imply group join');
});

test('/start command handling: unlinked, @bot mention, deep-link vs_, non-HTTPS button guard, 400 fallback, and transient retry', async () => {
  const prevSiteUrl = process.env.SITE_URL;
  try {
    // 1. Bare /start for unlinked user replies with welcome + HTTPS inline button
    const beforeBare = mockState.botCalls.length;
    const bareRes = await postWebhook({
      update_id: nextUpdateId(),
      message: {
        chat: { id: 710001, type: 'private' },
        from: { id: 710001, is_bot: false },
        text: '/start',
      },
    });
    assert.equal(bareRes.status, 200);
    const bareSend = mockState.botCalls.slice(beforeBare).find((c) => c.method === 'sendMessage');
    assert.ok(bareSend, 'Bare /start must send a reply via Telegram Bot API');
    assert.equal(bareSend.body.chat_id, 710001);
    assert.ok(bareSend.body.text.includes('Welcome to TrenchLabsHQ Bot'));
    assert.ok(bareSend.body.text.includes('/dashboard'));
    assert.ok(bareSend.body.text.includes('Connect &amp; Verify Telegram'));
    assert.ok(bareSend.body.text.includes('$25'));
    assert.ok(bareSend.body.text.includes('no holding-period delay'));
    assert.ok(bareSend.body.text.includes('$100 USD'));
    assert.ok(bareSend.body.text.includes('StakePoint'));
    assert.ok(bareSend.body.text.includes('60 days'));
    assert.ok(bareSend.body.text.includes('locked, on-chain, and eligible'));
    assert.ok(!/\$20\b|\$250\b|90[\s-]*days?/i.test(bareSend.body.text), 'Welcome must never contain obsolete $20/$250/90-day rules');
    assert.ok(!/hold\s+\$100/i.test(bareSend.body.text), 'PRO rule must never be described as merely holding $100');
    assert.ok(bareSend.body.reply_markup?.inline_keyboard?.[0]?.[0]?.url?.startsWith('https://'));

    const helpView = tg.handleHelpCommand();
    assert.ok(helpView.text.includes('$25') && helpView.text.includes('no holding-period delay'));
    assert.ok(helpView.text.includes('$100 USD') && helpView.text.includes('StakePoint') && helpView.text.includes('60 days'));
    assert.ok(!/\$20\b|\$250\b|90[\s-]*days?/i.test(helpView.text), 'Help must never contain obsolete $20/$250/90-day rules');

    // 2. Bot-qualified /start@Trenchlabs_bot responds cleanly
    const beforeMention = mockState.botCalls.length;
    const mentionRes = await postWebhook({
      update_id: nextUpdateId(),
      message: {
        chat: { id: 710002, type: 'private' },
        from: { id: 710002, is_bot: false },
        text: '/start@Trenchlabs_bot',
      },
    });
    assert.equal(mentionRes.status, 200);
    const mentionSend = mockState.botCalls.slice(beforeMention).find((c) => c.method === 'sendMessage');
    assert.ok(mentionSend && mentionSend.body.text.includes('Welcome to TrenchLabsHQ Bot'));

    // 3. Non-HTTPS SITE_URL omits invalid inline button URL rather than failing with BUTTON_URL_INVALID
    process.env.SITE_URL = 'http://localhost:3008';
    const beforeHttp = mockState.botCalls.length;
    const httpRes = await postWebhook({
      update_id: nextUpdateId(),
      message: {
        chat: { id: 710003, type: 'private' },
        from: { id: 710003, is_bot: false },
        text: '/start',
      },
    });
    assert.equal(httpRes.status, 200);
    const httpSend = mockState.botCalls.slice(beforeHttp).find((c) => c.method === 'sendMessage');
    assert.ok(httpSend, 'HTTP dev /start must still send reply');
    assert.equal(httpSend.body.reply_markup, undefined, 'Non-HTTPS URL must not be placed in inline_keyboard');
    process.env.SITE_URL = prevSiteUrl;

    // 4. Connected user sending /start receives status summary
    const startWallet = detPubkey('StartStatusWallet');
    const startTgId = 710004;
    mockState.balancesRaw.set(startWallet, '250000000000');
    const startSess = await (
      await sessionRoute.POST(
        new NextRequest('http://localhost/api/verification/session', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieFor(startWallet) },
          body: JSON.stringify({ target_tier: 'member' }),
        })
      )
    ).json();
    const beforeVs = mockState.botCalls.length;
    const vsRes = await postWebhook({
      update_id: nextUpdateId(),
      message: {
        chat: { id: startTgId, type: 'private' },
        from: { id: startTgId, is_bot: false },
        text: `/start vs_${startSess.session_id}`,
      },
    });
    assert.equal(vsRes.status, 200);
    const vsSend = mockState.botCalls.slice(beforeVs).find((c) => c.method === 'sendMessage');
    assert.ok(vsSend && vsSend.body.text.includes('Verified as Member'));

    const beforeConnectedStart = mockState.botCalls.length;
    const connStartRes = await postWebhook({
      update_id: nextUpdateId(),
      message: {
        chat: { id: startTgId, type: 'private' },
        from: { id: startTgId, is_bot: false },
        text: '/start',
      },
    });
    assert.equal(connStartRes.status, 200);
    const connSend = mockState.botCalls.slice(beforeConnectedStart).find((c) => c.method === 'sendMessage');
    assert.ok(connSend && connSend.body.text.includes('TRENCHLABS ACCOUNT STATUS'));

    // 5. 400 reply_markup rejection automatically falls back to sending without markup
    mockState.sendMessageOverride = (body) => {
      if (body.reply_markup) {
        return new Response(JSON.stringify({ ok: false, description: 'Bad Request: BUTTON_URL_INVALID' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ ok: true, result: { message_id: 999 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };
    const beforeFallback = mockState.botCalls.length;
    const fallbackRes = await postWebhook({
      update_id: nextUpdateId(),
      message: {
        chat: { id: 710005, type: 'private' },
        from: { id: 710005, is_bot: false },
        text: '/start',
      },
    });
    assert.equal(fallbackRes.status, 200);
    const fallbackAttempts = mockState.botCalls.slice(beforeFallback).filter((c) => c.method === 'sendMessage');
    assert.equal(fallbackAttempts.length, 2, 'Must retry without reply_markup on 400 markup rejection');
    assert.equal(fallbackAttempts[1].body.reply_markup, undefined);

    // 6. Transient sendMessage 502 on /start returns 503 retryable and recovers cleanly when Telegram retries same update_id
    const retryUpdateId = nextUpdateId();
    mockState.sendMessageOverride = () =>
      new Response(JSON.stringify({ ok: false, description: 'Bad Gateway' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' },
      });
    const failedStartRes = await postWebhook({
      update_id: retryUpdateId,
      message: {
        chat: { id: 710006, type: 'private' },
        from: { id: 710006, is_bot: false },
        text: '/start',
      },
    });
    assert.equal(failedStartRes.status, 503, 'Transient sendMessage failure must return 503 retryable instead of silent 200');
    assert.equal((await failedStartRes.json()).status, 'retryable_failed');

    mockState.sendMessageOverride = null;
    const beforeRecovery = mockState.botCalls.length;
    const recoveredStartRes = await postWebhook({
      update_id: retryUpdateId,
      message: {
        chat: { id: 710006, type: 'private' },
        from: { id: 710006, is_bot: false },
        text: '/start',
      },
    });
    assert.equal(recoveredStartRes.status, 200);
    const recoveredSend = mockState.botCalls.slice(beforeRecovery).find((c) => c.method === 'sendMessage');
    assert.ok(recoveredSend && recoveredSend.body.text.includes('Welcome to TrenchLabsHQ Bot'));
  } finally {
    mockState.sendMessageOverride = null;
    if (prevSiteUrl === undefined) delete process.env.SITE_URL;
    else process.env.SITE_URL = prevSiteUrl;
  }
});
