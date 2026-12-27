import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';
import {
  buildCanonicalStakePointFixture,
  createLiveStakeRpcMock,
  detPubkey,
  makeCanonicalSignature,
  TEST_ADMIN,
  TEST_GENESIS_MINT as GENESIS_MINT,
  TEST_UPGRADE_AUTHORITY,
} from '../helpers/stakepoint-fixtures.mjs';
import { ADMIN_WALLET, TOKEN_DECIMALS } from '../../src/lib/config.ts';

useIsolatedDataDir('trench-sp-pro-acceptance-');

const liveMock = createLiveStakeRpcMock({ lockupSeconds: 60n * 86400n });
liveMock.applyEnv();

process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.SESSION_SECRET = 'sp-pro-acceptance-secret-32-chars-min!!';
process.env.SOLANA_RPC = 'http://sp-pro-acceptance-rpc.local';
process.env.TELEGRAM_BOT_TOKEN = '888999:SP_ACCEPTANCE_BOT';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'sp-acceptance-wh';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-1001112223334';
process.env.TELEGRAM_PRO_GROUP_ID = '-1005556667778';
process.env.SITE_URL = 'https://trenchlabshq.xyz';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.TELEGRAM_MEMBER_INVITE_URL;
delete process.env.TELEGRAM_PRO_INVITE_URL;

const mockState = {
  priceUsd: 0.0001,
  balancesRaw: new Map(),
  forceRpc503: false,
  telegramCalls: [],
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
            priceUsd: String(mockState.priceUsd),
            liquidity: { usd: 500000 },
            marketCap: 1000000,
            volume: { h24: 100000 },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  if (url.includes('api.jup.ag')) {
    return new Response(
      JSON.stringify({ data: { [GENESIS_MINT]: { price: String(mockState.priceUsd) } } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  if (url.includes('sp-pro-acceptance-rpc.local') || url.includes('mainnet-beta.solana.com')) {
    if (mockState.forceRpc503) {
      return new Response('RPC Unavailable', { status: 503 });
    }
    const body = JSON.parse(String(init.body || '{}'));
    const stakeResp = liveMock.handleRpc(body);
    if (stakeResp) return stakeResp;
    const owner = body?.params?.[0];
    const raw = mockState.balancesRaw.get(owner) ?? '0';
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: body?.id ?? 1,
        result: {
          value:
            BigInt(raw) > 0n
              ? [
                  {
                    account: {
                      data: {
                        parsed: {
                          info: {
                            tokenAmount: { uiAmount: Number(raw) / 10 ** TOKEN_DECIMALS, amount: raw },
                          },
                        },
                      },
                    },
                  },
                ]
              : [],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  if (url.includes('api.telegram.org/bot')) {
    const method = url.split('/').pop();
    const body = JSON.parse(String(init.body || '{}'));
    mockState.telegramCalls.push({ method, body });
    if (method === 'createChatInviteLink') {
      return new Response(
        JSON.stringify({
          ok: true,
          result: { invite_link: `https://t.me/+acc_${body.chat_id}_${mockState.telegramCalls.length}` },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  }
  return origFetch(input, init);
};

test.after(() => {
  globalThis.fetch = origFetch;
});

const db = await import('../../src/server/db.ts');
const auth = await import('../../src/server/auth.ts');
const ent = await import('../../src/server/entitlements.ts');
const sp = await import('../../src/server/stakepoint.ts');
const tg = await import('../../src/server/telegram.ts');
const { resolveStakePointConfig } = await import('../../src/lib/stakepoint/config.ts');
const stakeConfirmRoute = await import('../../src/app/api/stake/confirm/route.ts');
const stakeStatusRoute = await import('../../src/app/api/stake/status/route.ts');
const authSessionRoute = await import('../../src/app/api/auth/session/route.ts');
const verifyStatusRoute = await import('../../src/app/api/verification/status/route.ts');
const alphasRoute = await import('../../src/app/api/alphas/route.ts');

const cookieFor = (wallet) => `trench_session=${auth.signSession(wallet, 3600)}`;

function registerStakeInMock(wallet, { amountRaw, stakedAtSec }) {
  liveMock.setStakeTimestamp(wallet, amountRaw, stakedAtSec);
}

test('PRO Acceptance 1: /api/stake/confirm rejects manipulated client fields and enforces $100 deposit-time boundary', async () => {
  const wallet = detPubkey('pro-acc-confirm');
  const sig = makeCanonicalSignature('pro-acc-valid-sig');

  // Client-authored lockDays / timestamps / amounts / tier must be rejected HTTP 400
  const manipulatedPayloads = [
    { tx_signature: sig, lockDays: 365 },
    { tx_signature: sig, lock_days: 60 },
    { tx_signature: sig, pool_id: 'fake-pool' },
    { tx_signature: sig, amount_raw: '99999999999999' },
    { tx_signature: sig, staked_at: new Date().toISOString() },
    { tx_signature: sig, unlocks_at: new Date(Date.now() + 90 * 86400_000).toISOString() },
    { tx_signature: sig, tier: 'pro' },
    { tx_signature: 'not-base58-signature' },
  ];

  for (const payload of manipulatedPayloads) {
    const res = await stakeConfirmRoute.POST(
      new NextRequest('http://localhost/api/stake/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieFor(wallet) },
        body: JSON.stringify(payload),
      })
    );
    assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}`);
  }

  // Exact $99.99 deposit at deposit time MUST fail closed
  const underFix = buildCanonicalStakePointFixture({
    wallet,
    amountRaw: '999900000000', // 999,900 tokens @ $0.0001 = $99.99
    priceUsd: 0.0001,
    lockDays: 60,
  });
  const underRes = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: underFix.txSignature },
    { ...underFix.deps, env: underFix.env, loadDb: db.loadDb, createStakeIfAbsent: db.createStakeIfAbsent }
  );
  assert.equal(underRes.success, false);
  assert.equal((await ent.resolveWalletEntitlement(wallet)).tier, 'free');

  // Exact $100.00 deposit on verified 60-day contractual pool succeeds and grants PRO
  const exactFix = buildCanonicalStakePointFixture({
    wallet,
    amountRaw: '1000000000000', // 1,000,000 tokens @ $0.0001 = $100.00
    priceUsd: 0.0001,
    lockDays: 60,
  });
  const exactRes = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: exactFix.txSignature },
    { ...exactFix.deps, env: exactFix.env, loadDb: db.loadDb, createStakeIfAbsent: db.createStakeIfAbsent }
  );
  assert.equal(exactRes.success, true);
  registerStakeInMock(wallet, {
    amountRaw: '1000000000000',
    stakedAtSec: exactFix.blockTime,
  });

  const walletEnt = await ent.resolveWalletEntitlement(wallet);
  assert.equal(walletEnt.tier, 'pro');
  assert.equal(walletEnt.stakeStatus, 'ELIGIBLE');
  assert.equal(walletEnt.proEligibility.eligible, true);
  assert.equal(walletEnt.proEligibility.lockupSeconds, String(60 * 86400));
});

test('PRO Acceptance 2: Distinguishes contractual lock duration from elapsed time (90d at Day 65 stays PRO; 30d/59d at Day 65 rejected; unlocked 60d revoked)', async () => {
  const nowSec = Math.floor(Date.now() / 1000);

  // 2a. 90-day contractual pool, staked 65 days ago (25 days remaining) -> MUST remain PRO with true 90d staked_at
  const mock90 = createLiveStakeRpcMock({ lockupSeconds: 90n * 86400n });
  mock90.applyEnv();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes('sp-pro-acceptance-rpc.local')) {
      const body = JSON.parse(String(init.body || '{}'));
      const r = mock90.handleRpc(body);
      if (r) return r;
    }
    return prevFetch(input, init);
  };

  try {
    const w90 = detPubkey('pro-acc-90d-day65');
    const stakedAt90Sec = nowSec - 65 * 86400;
    const fix90 = buildCanonicalStakePointFixture({
      wallet: w90,
      amountRaw: '1200000000000', // $120
      priceUsd: 0.0001,
      lockupSeconds: 90n * 86400n,
      blockTime: stakedAt90Sec,
      lastStakeTimestamp: stakedAt90Sec,
      nowSec,
    });
    const rec90 = await sp.verifyAndRecordStakePointPosition(
      { walletAddress: w90, txSignature: fix90.txSignature },
      { ...fix90.deps, env: fix90.env, loadDb: db.loadDb, createStakeIfAbsent: db.createStakeIfAbsent }
    );
    assert.equal(rec90.success, true);
    mock90.setStakeTimestamp(w90, '1200000000000', stakedAt90Sec);

    const ent90 = await ent.resolveWalletEntitlement(w90, { nowMs: () => nowSec * 1000 });
    assert.equal(ent90.tier, 'pro');
    assert.equal(ent90.proEligibility.daysRemaining, 25);
    assert.equal(ent90.proEligibility.lockupSeconds, String(90 * 86400));
    assert.equal(ent90.proEligibility.stakedAt, new Date(stakedAt90Sec * 1000).toISOString());

    const statusRes = await stakeStatusRoute.GET(
      new NextRequest('http://localhost/api/stake/status', { headers: { Cookie: cookieFor(w90) } })
    );
    const statusJson = await statusRes.json();
    assert.equal(statusJson.current_tier, 'pro');
    assert.equal(statusJson.eligible_for_pro, true);
    assert.equal(statusJson.stake.status, 'active');
    assert.equal(statusJson.stake.lockup_seconds, String(90 * 86400));
    assert.equal(statusJson.stake.staked_at, new Date(stakedAt90Sec * 1000).toISOString());
    assert.equal(statusJson.stake.unlocks_at, new Date((stakedAt90Sec + 90 * 86400) * 1000).toISOString());

    const alphaRes = await alphasRoute.GET(
      new NextRequest('http://localhost/api/alphas', { headers: { Cookie: cookieFor(w90) } })
    );
    assert.equal(alphaRes.status, 200);
  } finally {
    globalThis.fetch = prevFetch;
    liveMock.applyEnv();
  }

  // 2b. 59-day contractual lock CANNOT gain PRO even after 65+ elapsed days in the pool
  const w59 = detPubkey('pro-acc-59d-day65');
  const stakedAt59Sec = nowSec - 65 * 86400;
  const fix59 = buildCanonicalStakePointFixture({
    wallet: w59,
    amountRaw: '2000000000000', // $200
    priceUsd: 0.0001,
    lockupSeconds: 59n * 86400n,
    blockTime: stakedAt59Sec,
    lastStakeTimestamp: stakedAt59Sec,
    nowSec,
  });
  const rec59 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: w59, txSignature: fix59.txSignature },
    { ...fix59.deps, env: fix59.env, loadDb: db.loadDb, createStakeIfAbsent: db.createStakeIfAbsent }
  );
  assert.equal(rec59.success, false);
  assert.match(rec59.error || '', /60/);

  // Even if pool lockup were lowered to 59 days after an initial deposit, live verification revokes PRO
  liveMock.setPoolLockupSeconds(59n * 86400n);
  try {
    const wLowered = detPubkey('pro-acc-pool-lowered-59d');
    await liveMock.seedStake(db, {
      wallet: wLowered,
      amountRaw: '2000000000000',
      lockDays: 60,
      priceUsd: 0.0001,
      stakedAtSec: nowSec - 65 * 86400,
    });
    liveMock.setStakeTimestamp(wLowered, '2000000000000', nowSec - 65 * 86400);
    const loweredEnt = await ent.resolveWalletEntitlement(wLowered, { nowMs: () => nowSec * 1000 });
    assert.notEqual(loweredEnt.tier, 'pro');
    assert.equal(loweredEnt.proEligibility.eligible, false);
  } finally {
    liveMock.setPoolLockupSeconds(60n * 86400n);
  }

  // 2c. Expired / unlocked 60-day position (60d + 1s elapsed) is revoked even if tokens sit in Stake PDA
  const wExpired = detPubkey('pro-acc-expired-60d');
  await liveMock.seedStake(db, {
    wallet: wExpired,
    amountRaw: '1500000000000',
    lockDays: 60,
    priceUsd: 0.0001,
    stakedAtSec: nowSec - 60 * 86400 - 5,
  });
  const expEnt = await ent.resolveWalletEntitlement(wExpired, { nowMs: () => nowSec * 1000 });
  assert.equal(expEnt.tier, 'free');
  assert.equal(expEnt.stakeStatus, 'INELIGIBLE');
  assert.equal(expEnt.proEligibility.eligible, false);
  assert.equal(expEnt.proEligibility.isExpired, true);

  const authExp = await (
    await authSessionRoute.GET(
      new NextRequest('http://localhost/api/auth/session', { headers: { Cookie: cookieFor(wExpired) } })
    )
  ).json();
  assert.equal(authExp.tier, 'free');
  assert.equal(authExp.hasExpiredProStake, true);

  // 2d. Top-up on Day 55 resets lastStakeTimestamp to now - 2d -> PRO continues with reset unlock (58d left)
  const wTopup = detPubkey('pro-acc-topup-reset');
  await liveMock.seedStake(db, {
    wallet: wTopup,
    amountRaw: '1500000000000', // $150
    lockDays: 60,
    priceUsd: 0.0001,
    stakedAtSec: nowSec - 55 * 86400,
  });
  const topupResetSec = nowSec - 2 * 86400;
  liveMock.setStakeTimestamp(wTopup, '1500000000000', topupResetSec);
  const topupEnt = await ent.resolveWalletEntitlement(wTopup, { nowMs: () => nowSec * 1000 });
  assert.equal(topupEnt.tier, 'pro');
  assert.equal(topupEnt.proEligibility.daysRemaining, 58);
  assert.equal(topupEnt.proEligibility.stakedAt, new Date(topupResetSec * 1000).toISOString());
});

test('PRO Acceptance 3: Partial withdrawals above/below $100 and closed Stake PDA revoke PRO consistently', async () => {
  const wallet = detPubkey('pro-acc-partial-withdraw');
  await liveMock.seedStake(db, {
    wallet,
    amountRaw: '1500000000000', // $150 @ $0.0001
    lockDays: 60,
    priceUsd: 0.0001,
  });
  await db.upsertTelegramMember({
    wallet_address: wallet,
    telegram_user_id: 909091,
    tier: 'pro',
    in_group: true,
    group_status: 'joined',
    group_id: process.env.TELEGRAM_PRO_GROUP_ID,
  });

  // Partial withdrawal leaving $110 -> still PRO
  liveMock.setStakeAmount(wallet, '1100000000000');
  const aboveEnt = await ent.resolveWalletEntitlement(wallet);
  assert.equal(aboveEnt.tier, 'pro');
  assert.equal(aboveEnt.proEligibility.eligible, true);

  // Partial withdrawal leaving $99.99 -> revokes PRO + triggers Telegram eviction
  liveMock.setStakeAmount(wallet, '999900000000');
  const belowEnt = await ent.resolveWalletEntitlement(wallet);
  assert.equal(belowEnt.tier, 'free');
  assert.equal(belowEnt.stakeStatus, 'INELIGIBLE');
  assert.equal(belowEnt.proEligibility.eligible, false);

  const sweepBelow = await tg.sweepGroupMembers(50_000);
  assert.equal(sweepBelow.evicted, 1);

  // Closed Stake PDA (null account) -> revokes PRO
  liveMock.setStakeAmount(wallet, null);
  const closedEnt = await ent.resolveWalletEntitlement(wallet);
  assert.equal(closedEnt.tier, 'free');
  assert.equal(closedEnt.stakeStatus, 'INELIGIBLE');
});

test('PRO Acceptance 4: RPC outage fails closed, Admin & Member rules remain intact, and production stays BLOCKED without pins', async () => {
  const wallet = detPubkey('pro-acc-rpc-outage');
  await liveMock.seedStake(db, {
    wallet,
    amountRaw: '1500000000000',
    lockDays: 60,
    priceUsd: 0.0001,
  });

  // RPC outage -> UNKNOWN, denies protected access
  mockState.forceRpc503 = true;
  try {
    const unkVerify = await (
      await verifyStatusRoute.GET(
        new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(wallet) } })
      )
    ).json();
    const unkStake = await (
      await stakeStatusRoute.GET(
        new NextRequest('http://localhost/api/stake/status', { headers: { Cookie: cookieFor(wallet) } })
      )
    ).json();
    const unkAlphas = await alphasRoute.GET(
      new NextRequest('http://localhost/api/alphas', { headers: { Cookie: cookieFor(wallet) } })
    );
    assert.equal(unkVerify.entitlement.tier, 'unknown');
    assert.equal(unkVerify.entitlement.verified, false);
    assert.equal(unkStake.current_tier, 'unknown');
    assert.equal(unkStake.stake_status, 'UNKNOWN');
    assert.equal(unkStake.eligible_for_pro, false);
    assert.equal(unkAlphas.status, 502);
  } finally {
    mockState.forceRpc503 = false;
  }

  // Admin override preserved without mislabeling tier
  const adminEnt = await ent.resolveWalletEntitlement(ADMIN_WALLET);
  assert.equal(adminEnt.isAdmin, true);
  assert.equal(adminEnt.membershipTier, 'free');
  assert.equal(adminEnt.permissions.canAccessAdmin, true);
  assert.equal(adminEnt.permissions.canAccessProSignals, true);

  // Member $25 holding & $100 liquid holding (never PRO!) preserved
  const wMember = detPubkey('pro-acc-member-25');
  const wLiquid100 = detPubkey('pro-acc-liquid-100');
  mockState.balancesRaw.set(wMember, '250000000000'); // $25
  mockState.balancesRaw.set(wLiquid100, '1000000000000'); // $100 liquid only
  assert.equal((await ent.resolveWalletEntitlement(wMember)).tier, 'member');
  const liquidEnt = await ent.resolveWalletEntitlement(wLiquid100);
  assert.equal(liquidEnt.tier, 'member');
  assert.equal(liquidEnt.proEligibility.eligible, false);

  // Production without pool/governance pins MUST remain BLOCKED
  const prodStatus = resolveStakePointConfig({
    NODE_ENV: 'production',
    NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: 'gLHaGJsZ6G7AXZxoDL9EsSWkRbKAWhFHi73gVfNXuzK',
  });
  assert.equal(prodStatus.status, 'BLOCKED');
  assert.equal(prodStatus.configured, false);
});
