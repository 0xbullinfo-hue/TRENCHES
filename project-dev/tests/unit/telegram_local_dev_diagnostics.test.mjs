import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NextRequest } from 'next/server';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';

useIsolatedDataDir('trench-tg-local-dev-');

process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.SESSION_SECRET = 'local-dev-session-secret-32-chars-minimum';
process.env.TELEGRAM_BOT_TOKEN = '999888:LOCAL_DEV_TEST_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'local-dev-webhook-secret-token-value-123';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-1007777777771';
process.env.TELEGRAM_PRO_GROUP_ID = '-1007777777772';
process.env.SITE_URL = 'https://trenchlabshq.xyz';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.KV_REST_API_URL;
delete process.env.KV_REST_API_TOKEN;

const ADMIN_WALLET = 'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e';
const tgBotCalls = [];
const origFetch = globalThis.fetch;

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  if (url.includes('api.telegram.org/bot')) {
    const method = url.split('/').pop();
    const body = JSON.parse(String(init.body || '{}'));
    tgBotCalls.push({ method, body });
    if (method === 'createChatInviteLink') {
      return new Response(
        JSON.stringify({ ok: true, result: { invite_link: 'https://t.me/+local_dev_invite_1' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({ ok: true, result: { message_id: tgBotCalls.length } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  return origFetch(input, init);
};

test.after(() => {
  globalThis.fetch = origFetch;
});

const auth = await import('../../src/server/auth.ts');
const db = await import('../../src/server/db.ts');
const sessionRoute = await import('../../src/app/api/verification/session/route.ts');
const webhookRoute = await import('../../src/app/api/telegram/webhook/route.ts');

test('Local dev verification session surfaces webhook-isolation notice while webhook handles /start and /start vs_ locally', async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';

  try {
    const cookie = `trench_session=${auth.signSession(ADMIN_WALLET, 3600)}`;
    const sessRes = await sessionRoute.POST(
      new NextRequest('http://localhost:3008/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    );
    assert.equal(sessRes.status, 200);
    const sessJson = await sessRes.json();
    assert.equal(sessJson.local_webhook_isolated, true);
    assert.ok(sessJson.local_notice.includes('data/db.json'));
    assert.ok(sessJson.local_notice.includes('https://trenchlabshq.xyz'));
    assert.ok(sessJson.deep_link.startsWith('https://t.me/Trenchlabs_bot?start=vs_'));

    // Production mode must never emit local_webhook_isolated diagnostic notice
    process.env.NODE_ENV = 'production';
    const prodLikeRes = await sessionRoute.POST(
      new NextRequest('https://www.trenchlabshq.xyz/api/verification/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ target_tier: 'pro' }),
      })
    );
    assert.equal(prodLikeRes.status, 200);
    const prodLikeJson = await prodLikeRes.json();
    assert.equal(prodLikeJson.local_webhook_isolated, undefined);
    assert.equal(prodLikeJson.local_notice, undefined);

    process.env.NODE_ENV = 'development';
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;

    // Plain /start against local webhook
    const beforeStart = tgBotCalls.length;
    const startRes = await webhookRoute.POST(
      new NextRequest('http://localhost:3008/api/telegram/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-bot-api-secret-token': secret,
        },
        body: JSON.stringify({
          update_id: 95001,
          message: { chat: { id: 950010, type: 'private' }, from: { id: 950010 }, text: '/start' },
        }),
      })
    );
    assert.equal(startRes.status, 200);
    const startMsg = tgBotCalls.slice(beforeStart).find((c) => c.method === 'sendMessage');
    assert.ok(startMsg && startMsg.body.text.includes('Welcome to TrenchLabsHQ Bot'));

    // Verification deep-link /start vs_<session_id> against local webhook
    const beforeVs = tgBotCalls.length;
    const vsRes = await webhookRoute.POST(
      new NextRequest('http://localhost:3008/api/telegram/webhook', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-telegram-bot-api-secret-token': secret,
        },
        body: JSON.stringify({
          update_id: 95002,
          message: {
            chat: { id: 950011, type: 'private' },
            from: { id: 950011 },
            text: `/start vs_${sessJson.session_id}`,
          },
        }),
      })
    );
    assert.equal(vsRes.status, 200);
    const vsMsg = tgBotCalls.slice(beforeVs).find((c) => c.method === 'sendMessage');
    assert.ok(vsMsg && vsMsg.body.text.includes('https://t.me/+local_dev_invite_1'));
    const member = await db.getTelegramMember(ADMIN_WALLET);
    assert.equal(member?.identity_status, 'connected');
    assert.equal(member?.group_status, 'invite_pending');
  } finally {
    process.env.NODE_ENV = prevEnv;
    try {
      fs.rmSync(process.env.TRENCHLABS_DATA_DIR, { recursive: true, force: true });
    } catch {}
  }
});
