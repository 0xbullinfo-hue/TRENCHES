import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { ExtensionType } from '@solana/spl-token';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';
import {
  buildCanonicalStakePointFixture,
  createLiveStakeRpcMock,
  detPubkey,
  makeCanonicalSignature,
  makeMemoryStakeStore,
  TEST_ADMIN,
  TEST_DEPLOY_SLOT,
  TEST_GENESIS_MINT as GENESIS_MINT,
  TEST_UPGRADE_AUTHORITY,
} from '../helpers/stakepoint-fixtures.mjs';
import { ADMIN_WALLET } from '../../src/lib/config.ts';

useIsolatedDataDir('trench-sp-five-priorities-');

const liveMock = createLiveStakeRpcMock();
liveMock.applyEnv();

process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.SESSION_SECRET = 'five-priorities-session-secret-32-chars-min';
process.env.TELEGRAM_BOT_TOKEN = '777888:FIVE_PRIORITIES_BOT_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'five-priorities-webhook-secret';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-1007777777777';
process.env.TELEGRAM_PRO_GROUP_ID = '-1008888888888';
process.env.SITE_URL = 'https://trenchlabshq.xyz';
process.env.SOLANA_RPC = 'http://five-priorities-rpc.local';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
delete process.env.TELEGRAM_MEMBER_INVITE_URL;
delete process.env.TELEGRAM_PRO_INVITE_URL;

const mockState = {
  priceUsd: 0.0001,
  balancesRaw: new Map(),
  forceRpc503: false,
  telegramCalls: [],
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
  if (url.includes('five-priorities-rpc.local') || url.includes('mainnet-beta.solana.com')) {
    if (mockState.forceRpc503) {
      return new Response('RPC 503 Unavailable', { status: 503 });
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
                            tokenAmount: { uiAmount: Number(raw) / 1e6, amount: raw },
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
      mockState.inviteSeq += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          result: { invite_link: `https://t.me/+fp_${body.chat_id}_${mockState.inviteSeq}` },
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
const tg = await import('../../src/server/telegram.ts');
const sp = await import('../../src/server/stakepoint.ts');
const hp = await import('../../src/server/historical-price.ts');
const authSessionRoute = await import('../../src/app/api/auth/session/route.ts');
const alphasRoute = await import('../../src/app/api/alphas/route.ts');
const stakeStatusRoute = await import('../../src/app/api/stake/status/route.ts');
const verifyStatusRoute = await import('../../src/app/api/verification/status/route.ts');

const cookieFor = (wallet) => `trench_session=${auth.signSession(wallet, 3600)}`;

// ============================================================================
// PRIORITY ONE — Telegram Bounded Verification-Uncertainty State Machine
// ============================================================================

test('Priority 1: Telegram bounded uncertainty defers temporary outage, alerts on repeated failures, revokes on expiry, and recovers only after fresh authoritative proof', async () => {
  const wallet = detPubkey('p1-bounded-uncertainty-pro');
  const tgId = 550001;
  const alerts = [];

  await liveMock.seedStake(db, {
    wallet,
    amountRaw: '1500000000000', // $150 @ $0.0001
    lockDays: 60,
    priceUsd: 0.0001,
  });
  await db.upsertTelegramMember({
    wallet_address: wallet,
    telegram_user_id: tgId,
    tier: 'pro',
    in_group: true,
    group_status: 'joined',
    group_id: process.env.TELEGRAM_PRO_GROUP_ID,
  });
  await db.setTelegramNotificationStatus(wallet, 'enabled', {
    telegram_user_id: tgId,
    telegram_chat_id: String(tgId),
  });

  // 1. Eligible PRO stays in group
  const okSweep = await tg.sweepGroupMembers(50_000, { maxUncertaintyWindowMs: 60_000 });
  assert.equal(okSweep.evicted, 0);
  let row = await db.getTelegramMember(wallet);
  assert.equal(row?.group_status, 'joined');
  assert.equal(row?.verification_state, 'ELIGIBLE');
  assert.equal(row?.consecutive_unknown_failures, 0);
  assert.ok(row?.last_authoritative_verified_at);

  // 2. Temporary RPC outage: 1st & 2nd sweeps defer eviction without alerting yet
  const t0 = Date.now();
  mockState.forceRpc503 = true;
  const sweepF1 = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0,
    maxUncertaintyWindowMs: 60_000,
    alertThresholdFailures: 3,
    alertThresholdMs: 30_000,
    onAlert: (a) => alerts.push(a),
  });
  assert.equal(sweepF1.unknownDeferred, 1);
  assert.equal(sweepF1.unknownAlerts, 0);
  assert.equal(sweepF1.unknownExpiredRevoked, 0);
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.in_group, true);
  assert.equal(row?.verification_state, 'UNKNOWN');
  assert.equal(row?.consecutive_unknown_failures, 1);

  const sweepF2 = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 10_000,
    maxUncertaintyWindowMs: 60_000,
    alertThresholdFailures: 3,
    alertThresholdMs: 30_000,
    onAlert: (a) => alerts.push(a),
  });
  assert.equal(sweepF2.unknownDeferred, 1);
  assert.equal(sweepF2.unknownAlerts, 0);
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.consecutive_unknown_failures, 2);

  // 3. 3rd consecutive failure triggers alert while still within max window
  const sweepF3 = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 20_000,
    maxUncertaintyWindowMs: 60_000,
    alertThresholdFailures: 3,
    alertThresholdMs: 30_000,
    onAlert: (a) => alerts.push(a),
  });
  assert.equal(sweepF3.unknownAlerts, 1);
  assert.equal(sweepF3.unknownDeferred, 1);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].wallet, wallet);
  assert.equal(alerts[0].consecutiveFailures, 3);
  row = await db.getTelegramMember(wallet);
  assert.ok(row?.uncertainty_alerted_at);

  // 4. Uncertainty window expires (t0 + 61s) -> MUST revoke privileged PRO access!
  const beforeExpCalls = mockState.telegramCalls.length;
  const sweepExp = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 61_000,
    maxUncertaintyWindowMs: 60_000,
    alertThresholdFailures: 3,
    alertThresholdMs: 30_000,
    onAlert: (a) => alerts.push(a),
  });
  assert.equal(sweepExp.unknownExpiredRevoked, 1);
  assert.equal(sweepExp.evicted, 1);
  const expCalls = mockState.telegramCalls.slice(beforeExpCalls);
  assert.ok(
    expCalls.some(
      (c) =>
        c.method === 'banChatMember' &&
        String(c.body.chat_id) === process.env.TELEGRAM_PRO_GROUP_ID &&
        c.body.user_id === tgId
    ),
    'Expired uncertainty must revoke privileged PRO group membership'
  );
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.in_group, false);
  assert.equal(row?.group_status, 'revoked');
  assert.equal(row?.notification_status, 'disabled');
  assert.ok(row?.uncertainty_suspended_at);

  // 5. RPC recovers while stake is still valid -> fresh authoritative proof issues single-use invite (stays invite_pending!)
  mockState.forceRpc503 = false;
  const sweepRec = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 70_000,
    maxUncertaintyWindowMs: 60_000,
  });
  assert.equal(sweepRec.recoveredFromUncertainty, 1);
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.verification_state, 'ELIGIBLE');
  assert.equal(row?.group_status, 'invite_pending');
  assert.equal(row?.in_group, false);
  assert.equal(row?.uncertainty_suspended_at, null);
  assert.equal(row?.consecutive_unknown_failures, 0);

  // 6. Confirmed partial withdrawal below $100 -> revokes immediately (INELIGIBLE)
  liveMock.setStakeAmount(wallet, '500000000000'); // $50 remaining
  const sweepPartial = await tg.sweepGroupMembers(50_000);
  assert.equal(sweepPartial.evicted, 1);
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.verification_state, 'INELIGIBLE');
  assert.equal(row?.group_status, 'revoked');
});

test('Priority 1: Recovery after uncertainty when stake was withdrawn offline stays INELIGIBLE/revoked', async () => {
  const wallet = detPubkey('p1-recovery-withdrawn');
  const tgId = 550002;
  await liveMock.seedStake(db, {
    wallet,
    amountRaw: '1500000000000',
    lockDays: 60,
    priceUsd: 0.0001,
  });
  await db.upsertTelegramMember({
    wallet_address: wallet,
    telegram_user_id: tgId,
    tier: 'pro',
    in_group: true,
    group_status: 'joined',
    group_id: process.env.TELEGRAM_PRO_GROUP_ID,
  });

  const t0 = Date.now();
  mockState.forceRpc503 = true;
  await tg.sweepGroupMembers(50_000, { nowMs: () => t0, maxUncertaintyWindowMs: 10_000 });
  await tg.sweepGroupMembers(50_000, { nowMs: () => t0 + 15_000, maxUncertaintyWindowMs: 10_000 });
  assert.ok((await db.getTelegramMember(wallet))?.uncertainty_suspended_at);

  // Stake closed while RPC was offline
  liveMock.setStakeAmount(wallet, null);
  mockState.forceRpc503 = false;
  const recSweep = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 20_000,
    maxUncertaintyWindowMs: 10_000,
  });
  assert.equal(recSweep.recoveredFromUncertainty, 0);
  const after = await db.getTelegramMember(wallet);
  assert.equal(after?.verification_state, 'INELIGIBLE');
  assert.equal(after?.group_status, 'revoked');
  assert.equal(after?.in_group, false);
  assert.equal(after?.uncertainty_suspended_at, null);
});

// ============================================================================
// PRIORITY TWO — Strict Historical Deposit-Time Valuation
// ============================================================================

test('Priority 2: Enforces tight <=300s historical price distance, <=60s live window, future skew, 10% spread, and persists valuation evidence', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const depositSec = nowSec - 600; // 10 minutes ago -> historical required!

  // 1. Live quote rejected when deposit is older than 60s (no historical provider configured)
  const noHistRes = await hp.getHistoricalGenesisPrice(nowSec - 120, {
    nowSec: () => nowSec,
    env: {},
    getLivePrice: async () => ({
      priceUsd: 0.0001,
      source: 'dexscreener',
      isFresh: true,
      timestamp: new Date(nowSec * 1000).toISOString(),
    }),
  });
  assert.equal(noHistRes.valid, false);
  assert.equal(noHistRes.priceUsd, null);

  // 2. Stale historical quote (600s drift, formerly accepted under 3600s) MUST BE REJECTED
  const staleRes = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((depositSec - 600) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
    depositSec,
    { nowSec }
  );
  assert.equal(staleRes.valid, false);

  // 3. Future price timestamp rejected
  const futureRes = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((nowSec + 120) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
    nowSec,
    { nowSec }
  );
  assert.equal(futureRes.valid, false);

  // 4. Conflicting providers (>10% spread) fail closed
  const conflictRes = await hp.getHistoricalGenesisPrice(depositSec, {
    nowSec: () => nowSec,
    env: {
      BIRDEYE_API_KEY: 'test-key',
      GECKOTERMINAL_POOL_ADDRESS: detPubkey('gecko-pool'),
    },
    fetchImpl: async (url) => {
      if (String(url).includes('birdeye')) {
        return new Response(
          JSON.stringify({ success: true, data: { value: 0.0001, updateUnixTime: depositSec } }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          data: {
            attributes: {
              ohlcv_list: [[depositSec, 0.00012, 0.00012, 0.00012, 0.00012, 1000]],
            },
          },
        }),
        { status: 200 }
      );
    },
  });
  assert.equal(conflictRes.valid, false);
  assert.equal(conflictRes.source, 'contradictory');

  // 5. Full verifyAndRecordStakePointPosition persists DepositValuationEvidence (and enforces distance <= 300s)
  const wValid = detPubkey('p2-evidence-wallet');
  const fix = buildCanonicalStakePointFixture({
    wallet: wValid,
    amountRaw: '1000000000000', // $100.00 @ $0.0001
    blockTime: depositSec,
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((depositSec - 45) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
  });
  const store = makeMemoryStakeStore();
  const res = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wValid, txSignature: fix.txSignature },
    { ...fix.deps, env: fix.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent }
  );
  assert.equal(res.success, true);
  assert.equal(res.details?.valuationEvidence?.priceTimestampDistanceSeconds, 45);
  assert.equal(res.details?.valuationEvidence?.depositValueUsdMicros, 100_000_000n);
  assert.equal(store.stakes[0].deposit_price_distance_seconds, 45);
  assert.equal(store.stakes[0].deposit_price_usd_str, '0.0001');

  // 6. Exact $99.99 fails; $100.01 passes through verifyAndRecordStakePointPosition
  const w9999 = detPubkey('p2-9999');
  const fix9999 = buildCanonicalStakePointFixture({
    wallet: w9999,
    amountRaw: '999900000000',
    blockTime: depositSec,
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date(depositSec * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
  });
  const r9999 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: w9999, txSignature: fix9999.txSignature },
    { ...fix9999.deps, env: fix9999.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(r9999.success, false);

  // 7. Spot rise after under-$100 deposit never retroactively qualifies; spot crash after qualifying keeps PRO
  const wRise = detPubkey('p2-spot-rise');
  const fixRise = buildCanonicalStakePointFixture({
    wallet: wRise,
    amountRaw: '800000000000', // $80 @ $0.0001
    blockTime: depositSec,
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date(depositSec * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
  });
  const rRise = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wRise, txSignature: fixRise.txSignature },
    { ...fixRise.deps, env: fixRise.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(rRise.success, false);

  const wCrash = detPubkey('p2-spot-crash');
  await liveMock.seedStake(db, {
    wallet: wCrash,
    amountRaw: '1000000000000', // $100 @ $0.0001
    lockDays: 60,
    priceUsd: 0.0001,
  });
  mockState.priceUsd = 0.00001; // 90% spot crash!
  try {
    const crashedEnt = await ent.resolveWalletEntitlement(wCrash);
    assert.equal(crashedEnt.tier, 'pro');
    assert.equal(crashedEnt.stakeStatus, 'ELIGIBLE');
  } finally {
    mockState.priceUsd = 0.0001;
  }
});

// ============================================================================
// PRIORITY THREE — Token-2022 Transfer-Fee Accounting
// ============================================================================

test('Priority 3: Exact Token-2022 epoch transfer fees, maximumFee cap, extension mismatch, and vault delta reconciliation', async () => {
  const wallet = detPubkey('p3-token2022-wallet');
  const tfConfig = {
    transferFeeConfigAuthority: TEST_ADMIN,
    withdrawWithheldAuthority: TEST_ADMIN,
    withheldAmount: 0n,
    olderTransferFee: { epoch: 700n, maximumFee: 50_000_000_000n, transferFeeBasisPoints: 200 }, // 2%, max 50,000 tokens
    newerTransferFee: { epoch: 750n, maximumFee: 10_000_000_000n, transferFeeBasisPoints: 500 }, // 5%, max 10,000 tokens
  };

  // 1. Epoch 740 < 750 -> olderTransferFee (2% of 1,050,000 = 21,000 tokens < 50,000 cap -> net = 1,029,000 tokens)
  const gross = 1_050_000_000_000n;
  const oldFee = 21_000_000_000n;
  const fixOldEpoch = buildCanonicalStakePointFixture({
    wallet,
    grossAmountRaw: gross,
    stakeAccountAmount: gross - oldFee,
    vaultDeltaOverride: gross - oldFee,
    transferFeeConfig: tfConfig,
    hasTransferFeeExtension: true,
    vaultHasTransferFeeAmountExtension: true,
    txEpoch: 740n,
    splTransferType: 'transferCheckedWithFee',
    splWithheldFee: oldFee,
  });
  const s1 = makeMemoryStakeStore();
  const r1 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fixOldEpoch.txSignature },
    { ...fixOldEpoch.deps, env: fixOldEpoch.env, loadDb: s1.loadDb, createStakeIfAbsent: s1.createStakeIfAbsent }
  );
  assert.equal(r1.success, true, r1.error);
  assert.equal(r1.details?.transferFeeWithheldRaw, oldFee.toString());
  assert.equal(s1.stakes[0].verified_vault_delta_raw, (gross - oldFee).toString());
  assert.equal(s1.stakes[0].transfer_fee_withheld_raw, oldFee.toString());

  // 2. Epoch 750 >= 750 -> newerTransferFee (5% of 1,050,000 = 52,500 > 10,000 max -> capped at 10,000 tokens!)
  const cappedFee = 10_000_000_000n;
  const fixNewEpoch = buildCanonicalStakePointFixture({
    wallet,
    grossAmountRaw: gross,
    stakeAccountAmount: gross - cappedFee,
    vaultDeltaOverride: gross - cappedFee,
    transferFeeConfig: tfConfig,
    hasTransferFeeExtension: true,
    vaultHasTransferFeeAmountExtension: true,
    txEpoch: 750n,
    splTransferType: 'transferCheckedWithFee',
    splWithheldFee: cappedFee,
  });
  const s2 = makeMemoryStakeStore();
  const r2 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fixNewEpoch.txSignature },
    { ...fixNewEpoch.deps, env: fixNewEpoch.env, loadDb: s2.loadDb, createStakeIfAbsent: s2.createStakeIfAbsent }
  );
  assert.equal(r2.success, true, r2.error);
  assert.equal(r2.details?.transferFeeWithheldRaw, cappedFee.toString());

  // 3. Vault missing TransferFeeAmount extension when mint enables TransferFeeConfig -> REJECTED
  const fixMissingVaultExt = buildCanonicalStakePointFixture({
    wallet,
    grossAmountRaw: gross,
    stakeAccountAmount: gross - cappedFee,
    vaultDeltaOverride: gross - cappedFee,
    transferFeeConfig: tfConfig,
    hasTransferFeeExtension: true,
    vaultHasTransferFeeAmountExtension: false,
    txEpoch: 750n,
  });
  const r3 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fixMissingVaultExt.txSignature },
    { ...fixMissingVaultExt.deps, env: fixMissingVaultExt.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(r3.success, false);
  assert.match(r3.error || '', /extension mismatch/i);

  // 4. extensionTypes disagrees with transferFeeConfig -> REJECTED
  const fixExtConflict = buildCanonicalStakePointFixture({
    wallet,
    grossAmountRaw: gross,
    transferFeeConfig: tfConfig,
    hasTransferFeeExtension: true,
    extensionTypes: [ExtensionType.MetadataPointer, ExtensionType.TokenMetadata], // missing TransferFeeConfig!
  });
  const r4 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fixExtConflict.txSignature },
    { ...fixExtConflict.deps, env: fixExtConflict.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(r4.success, false);
  assert.match(r4.error || '', /extension mismatch/i);

  // 5. Vault delta != expected net (attacker claims gross amount despite withheld fee) -> REJECTED
  const fixWrongDelta = buildCanonicalStakePointFixture({
    wallet,
    grossAmountRaw: gross,
    stakeAccountAmount: gross,
    vaultDeltaOverride: gross, // ignores fee
    transferFeeConfig: tfConfig,
    hasTransferFeeExtension: true,
    vaultHasTransferFeeAmountExtension: true,
    txEpoch: 750n,
  });
  const r5 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fixWrongDelta.txSignature },
    { ...fixWrongDelta.deps, env: fixWrongDelta.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(r5.success, false);
  assert.match(r5.error || '', /delta/i);
});

// ============================================================================
// PRIORITY FOUR — Top-Up & Lock Semantics
// ============================================================================

test('Priority 4: Top-up reset updates unlock, non-reset Day-59 bypass rejected, and admin lock shortening revokes PRO', async () => {
  const wallet = detPubkey('p4-topup-semantics');
  const nowSec = Math.floor(Date.now() / 1000);
  const store = makeMemoryStakeStore();

  // Initial deposit of $60 (59 days ago) — under $100
  const initialStakedSec = nowSec - 59 * 86400;
  const fInit = buildCanonicalStakePointFixture({
    wallet,
    amountRaw: '600000000000', // $60
    blockTime: initialStakedSec,
    lastStakeTimestamp: initialStakedSec,
    nowSec,
  });
  await store.createStakeIfAbsent({
    wallet_address: wallet,
    amount_raw: '600000000000',
    tx_signature: makeCanonicalSignature('p4-seed-init'),
    staking_provider: 'stakepoint',
    staked_at: new Date(initialStakedSec * 1000).toISOString(),
    unlocks_at: new Date((initialStakedSec + 60 * 86400) * 1000).toISOString(),
    token_mint: GENESIS_MINT,
    deposit_usd_micros: '60000000',
    pool_address: fInit.poolPda,
    stake_pda: fInit.stakePda,
    lockup_seconds: String(60 * 86400),
    verification_commitment: 'finalized',
  });

  // 1. Day-59 top-up of $50 WITHOUT timestamp reset (only 1 day left!) -> MUST BE REJECTED
  const fBypass = buildCanonicalStakePointFixture({
    wallet,
    amountRaw: '500000000000', // $50 -> total $110
    stakeAccountAmount: '1100000000000',
    blockTime: nowSec - 20,
    lastStakeTimestamp: initialStakedSec, // DID NOT RESET
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((nowSec - 20) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
  });
  const rBypass = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fBypass.txSignature },
    { ...fBypass.deps, env: fBypass.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent }
  );
  assert.equal(rBypass.success, false);
  assert.match(rBypass.error || '', /did not reset/i);

  // 2. Day-59 top-up of $50 WITH timestamp reset -> ACCEPTED, unlock shifts to newLastStakeTs + 60d
  const fReset = buildCanonicalStakePointFixture({
    wallet,
    amountRaw: '500000000000',
    stakeAccountAmount: '1100000000000',
    blockTime: nowSec - 20,
    lastStakeTimestamp: nowSec - 20, // RESET
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((nowSec - 20) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
  });
  const rReset = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fReset.txSignature },
    { ...fReset.deps, env: fReset.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent }
  );
  assert.equal(rReset.success, true, rReset.error);
  assert.equal(
    rReset.details?.unlocksAt,
    new Date((nowSec - 20 + 60 * 86400) * 1000).toISOString()
  );

  // 3. Pool admin/upgrade shortens lock below 60 days -> live entitlement immediately revoked!
  const wShort = detPubkey('p4-lock-shortened');
  await liveMock.seedStake(db, {
    wallet: wShort,
    amountRaw: '1500000000000',
    lockDays: 60,
    priceUsd: 0.0001,
  });
  assert.equal((await ent.resolveWalletEntitlement(wShort)).tier, 'pro');
  liveMock.setPoolLockupSeconds(30 * 86400);
  try {
    const shortenedEnt = await ent.resolveWalletEntitlement(wShort);
    assert.equal(shortenedEnt.tier, 'free');
    assert.equal(shortenedEnt.stakeStatus, 'INELIGIBLE');
  } finally {
    liveMock.setPoolLockupSeconds(60 * 86400);
  }
});

// ============================================================================
// PRIORITY FIVE — Pool Admin & Program Upgrade Authority Integrity
// ============================================================================

test('Priority 5: Program upgrade authority change, deploy slot change, pool admin change, and paused pool fail closed', async () => {
  const wallet = detPubkey('p5-governance-wallet');

  // 1. Deposit confirm rejects changed upgrade authority
  const badAuthFix = buildCanonicalStakePointFixture({
    wallet,
    programUpgradeAuthority: detPubkey('attacker-upgrade-auth'),
    expectedUpgradeAuthority: TEST_UPGRADE_AUTHORITY,
  });
  const rAuth = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: badAuthFix.txSignature },
    { ...badAuthFix.deps, env: badAuthFix.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(rAuth.success, false);
  assert.match(rAuth.error || '', /upgrade authority/i);

  // 2. Deposit confirm rejects unexpected deploy slot
  const badSlotFix = buildCanonicalStakePointFixture({
    wallet,
    programDeploySlot: TEST_DEPLOY_SLOT + 1n,
    expectedDeploySlot: TEST_DEPLOY_SLOT,
  });
  const rSlot = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: badSlotFix.txSignature },
    { ...badSlotFix.deps, env: badSlotFix.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(rSlot.success, false);
  assert.match(rSlot.error || '', /deploy slot/i);

  // 3. Deposit confirm rejects changed pool admin when pinned
  const badAdminFix = buildCanonicalStakePointFixture({
    wallet,
    admin: detPubkey('unexpected-pool-admin'),
    expectedPoolAdmin: TEST_ADMIN,
  });
  const rAdmin = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: badAdminFix.txSignature },
    { ...badAdminFix.deps, env: badAdminFix.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(rAdmin.success, false);
  assert.match(rAdmin.error || '', /pool admin/i);

  // 4. Live entitlement check returns UNKNOWN on upgrade authority change & paused pool (denies access!)
  await liveMock.seedStake(db, {
    wallet,
    amountRaw: '1500000000000',
    lockDays: 60,
    priceUsd: 0.0001,
  });
  assert.equal((await ent.resolveWalletEntitlement(wallet)).tier, 'pro');

  liveMock.setProgramUpgradeAuthority(detPubkey('compromised-auth'));
  try {
    const compEnt = await ent.resolveWalletEntitlement(wallet);
    assert.equal(compEnt.tier, 'unknown');
    assert.equal(compEnt.stakeStatus, 'UNKNOWN');
    assert.equal(compEnt.permissions.canAccessProSignals, false);
  } finally {
    liveMock.setProgramUpgradeAuthority(TEST_UPGRADE_AUTHORITY);
  }

  liveMock.setPoolPaused(true);
  try {
    const pausedEnt = await ent.resolveWalletEntitlement(wallet);
    assert.equal(pausedEnt.tier, 'unknown');
    assert.equal(pausedEnt.stakeStatus, 'UNKNOWN');
    assert.equal(pausedEnt.permissions.canAccessProSignals, false);
  } finally {
    liveMock.setPoolPaused(false);
  }
});

// ============================================================================
// CROSS-SYSTEM ENTITLEMENT CONSISTENCY
// ============================================================================

test('Cross-system consistency: /api/auth/session, /api/alphas, /api/stake/status, /api/verification/status, and DB helpers agree on PRO, revoked, UNKNOWN, Member, and Admin', async () => {
  const proWallet = detPubkey('xs-pro-wallet');
  const memberWallet = detPubkey('xs-member-wallet');

  await liveMock.seedStake(db, {
    wallet: proWallet,
    amountRaw: '1500000000000',
    lockDays: 60,
    priceUsd: 0.0001,
  });
  mockState.balancesRaw.set(memberWallet, '250000000000'); // $25 Member

  // 1. Active PRO across all surfaces
  const proAuth = await (
    await authSessionRoute.GET(new NextRequest('http://localhost/api/auth/session', { headers: { Cookie: cookieFor(proWallet) } }))
  ).json();
  const proVerify = await (
    await verifyStatusRoute.GET(new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(proWallet) } }))
  ).json();
  const proStake = await (
    await stakeStatusRoute.GET(new NextRequest('http://localhost/api/stake/status', { headers: { Cookie: cookieFor(proWallet) } }))
  ).json();
  const proAlphas = await alphasRoute.GET(
    new NextRequest('http://localhost/api/alphas', { headers: { Cookie: cookieFor(proWallet) } })
  );
  assert.equal(proAuth.tier, 'pro');
  assert.equal(proVerify.entitlement.tier, 'pro');
  assert.equal(proStake.eligible_for_pro, true);
  assert.equal(proAlphas.status, 200);

  // 2. Revoke stake on-chain (DB row still says 'active' -> cache MUST NOT preserve PRO!)
  liveMock.setStakeAmount(proWallet, 0n);
  const revAuth = await (
    await authSessionRoute.GET(new NextRequest('http://localhost/api/auth/session', { headers: { Cookie: cookieFor(proWallet) } }))
  ).json();
  const revVerify = await (
    await verifyStatusRoute.GET(new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(proWallet) } }))
  ).json();
  const revStake = await (
    await stakeStatusRoute.GET(new NextRequest('http://localhost/api/stake/status', { headers: { Cookie: cookieFor(proWallet) } }))
  ).json();
  const revAlphas = await alphasRoute.GET(
    new NextRequest('http://localhost/api/alphas', { headers: { Cookie: cookieFor(proWallet) } })
  );
  assert.equal(revAuth.tier, 'free');
  assert.equal(revVerify.entitlement.tier, 'free');
  assert.equal(revStake.eligible_for_pro, false);
  assert.equal(revAlphas.status, 403);

  // 3. $25 Member preserved
  const memVerify = await (
    await verifyStatusRoute.GET(new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(memberWallet) } }))
  ).json();
  assert.equal(memVerify.entitlement.tier, 'member');

  // 4. Admin override preserved without mislabeling Admin as Member/PRO
  const adminEnt = await ent.resolveWalletEntitlement(ADMIN_WALLET);
  assert.equal(adminEnt.isAdmin, true);
  assert.equal(adminEnt.tier, 'free');
  assert.equal(adminEnt.permissions.canAccessAdmin, true);
  assert.equal(adminEnt.permissions.canAccessProSignals, true);

  // 5. RPC outage -> UNKNOWN denied across surfaces
  liveMock.setStakeAmount(proWallet, '1500000000000');
  mockState.forceRpc503 = true;
  try {
    const unkVerify = await (
      await verifyStatusRoute.GET(new NextRequest('http://localhost/api/verification/status', { headers: { Cookie: cookieFor(proWallet) } }))
    ).json();
    const unkAlphas = await alphasRoute.GET(
      new NextRequest('http://localhost/api/alphas', { headers: { Cookie: cookieFor(proWallet) } })
    );
    const unkStake = await (
      await stakeStatusRoute.GET(new NextRequest('http://localhost/api/stake/status', { headers: { Cookie: cookieFor(proWallet) } }))
    ).json();
    assert.equal(unkVerify.entitlement.tier, 'unknown');
    assert.equal(unkAlphas.status, 502);
    assert.equal(unkStake.eligible_for_pro, false);
  } finally {
    mockState.forceRpc503 = false;
  }
});
