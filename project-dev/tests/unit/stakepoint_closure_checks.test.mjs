import test from 'node:test';
import assert from 'node:assert/strict';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';
import {
  buildCanonicalStakePointFixture,
  createLiveStakeRpcMock,
  detPubkey,
  makeCanonicalSignature,
  makeMemoryStakeStore,
  TEST_ADMIN,
  TEST_DEPLOY_SLOT,
  TEST_PROGRAM_DATA_PDA,
  TEST_UPGRADE_AUTHORITY,
  TEST_VAULT_ATA,
} from '../helpers/stakepoint-fixtures.mjs';
import { GENESIS_MINT } from '../../src/lib/config.ts';
import {
  resolveStakePointConfig,
  STAKEPOINT_MAINNET_DEPLOY_SLOT,
  STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
  STAKEPOINT_MAINNET_PROGRAM_ID,
  STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
} from '../../src/lib/stakepoint/config.ts';
import { deriveStakePointProjectPda } from '../../src/server/stakepoint-idl.ts';

useIsolatedDataDir('trench-sp-closure-');

const liveMock = createLiveStakeRpcMock();
liveMock.applyEnv();

process.env.NODE_ENV = 'test';
process.env.ALLOW_FILE_PERSISTENCE = 'true';
process.env.SESSION_SECRET = 'closure-checks-session-secret-32-chars-minimum';
process.env.TELEGRAM_BOT_TOKEN = '888999:CLOSURE_BOT_TOKEN';
process.env.TELEGRAM_BOT_USERNAME = 'Trenchlabs_bot';
process.env.TELEGRAM_WEBHOOK_SECRET = 'closure-webhook-secret';
process.env.TELEGRAM_MEMBER_GROUP_ID = '-1006666666661';
process.env.TELEGRAM_PRO_GROUP_ID = '-1006666666662';
process.env.SITE_URL = 'https://trenchlabshq.xyz';
process.env.SOLANA_RPC = 'http://closure-rpc.local';
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

const tgState = {
  forceRpc503: false,
  bannedByGroup: new Map(), // `${groupId}:${userId}` -> true
  failNextUnbanCount: 0,
  calls: [], // { method, body }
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
      JSON.stringify({ data: { [GENESIS_MINT]: { price: '0.0001' } } }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }
  if (url.includes('closure-rpc.local') || url.includes('mainnet-beta.solana.com')) {
    if (tgState.forceRpc503) {
      return new Response('RPC 503 Unavailable', { status: 503 });
    }
    const body = JSON.parse(String(init.body || '{}'));
    const stakeResp = liveMock.handleRpc(body);
    if (stakeResp) return stakeResp;
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body?.id ?? 1, result: { value: [] } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.includes('api.telegram.org/bot')) {
    const method = url.split('/').pop();
    const body = JSON.parse(String(init.body || '{}'));
    tgState.calls.push({ method, body });

    if (method === 'banChatMember') {
      const key = `${body.chat_id}:${body.user_id}`;
      tgState.bannedByGroup.set(key, true);
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }
    if (method === 'unbanChatMember') {
      if (tgState.failNextUnbanCount > 0) {
        tgState.failNextUnbanCount -= 1;
        return new Response(
          JSON.stringify({ ok: false, description: 'Bad Gateway' }),
          { status: 502, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const key = `${body.chat_id}:${body.user_id}`;
      if (body.only_if_banned) {
        tgState.bannedByGroup.delete(key);
      } else {
        tgState.bannedByGroup.delete(key);
      }
      return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
    }
    if (method === 'createChatInviteLink') {
      tgState.inviteSeq += 1;
      return new Response(
        JSON.stringify({
          ok: true,
          result: { invite_link: `https://t.me/+closure_${body.chat_id}_${tgState.inviteSeq}` },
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
const ent = await import('../../src/server/entitlements.ts');
const tg = await import('../../src/server/telegram.ts');
const sp = await import('../../src/server/stakepoint.ts');
const hp = await import('../../src/server/historical-price.ts');
const { verifyProgramAuthorityMatch } = await import('../../src/server/stakepoint-idl.ts');

// ============================================================================
// CHECK 1 — Complete Telegram Ban, Unban, Recovery & Rejoin Lifecycle
// ============================================================================

test('Check 1: Complete Telegram ban -> failed unban -> uncertainty suspension -> unban-before-invite recovery -> rejoin lifecycle', async () => {
  const wallet = detPubkey('closure-tg-lifecycle');
  const tgId = 610001;
  const proGroup = process.env.TELEGRAM_PRO_GROUP_ID;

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
    group_id: proGroup,
  });

  // 1. Temporary RPC outage defers eviction
  const t0 = Date.now();
  tgState.forceRpc503 = true;
  const s1 = await tg.sweepGroupMembers(50_000, { nowMs: () => t0, maxUncertaintyWindowMs: 30_000 });
  assert.equal(s1.unknownDeferred, 1);
  assert.equal((await db.getTelegramMember(wallet))?.in_group, true);

  // 2. Window expires -> banChatMember evicts user; simulate transient post-ban unban 502 so ban REMAINS active!
  tgState.failNextUnbanCount = 1;
  const sExp = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 35_000,
    maxUncertaintyWindowMs: 30_000,
  });
  assert.equal(sExp.unknownExpiredRevoked, 1);
  assert.equal(tgState.bannedByGroup.get(`${proGroup}:${tgId}`), true, 'User must still be banned after failed post-eviction unban');
  let row = await db.getTelegramMember(wallet);
  assert.equal(row?.group_status, 'revoked');
  assert.equal(row?.in_group, false);
  assert.ok(row?.uncertainty_suspended_at);

  // 3. RPC recovers, BUT recovery unban fails transiently -> MUST NOT issue invite, MUST keep suspended!
  tgState.forceRpc503 = false;
  tgState.failNextUnbanCount = 1;
  const callsBeforeFailRec = tgState.calls.length;
  const sRecFail = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 40_000,
    maxUncertaintyWindowMs: 30_000,
  });
  assert.equal(sRecFail.recoveredFromUncertainty, 0);
  assert.equal(sRecFail.errors, 1);
  assert.equal(
    tgState.calls.slice(callsBeforeFailRec).some((c) => c.method === 'createChatInviteLink'),
    false,
    'Must NOT issue recovery invite while unbanChatMember failed'
  );
  assert.ok((await db.getTelegramMember(wallet))?.uncertainty_suspended_at);

  // 4. Next recovery sweep: unbanChatMember SUCCEEDS strictly BEFORE createChatInviteLink!
  const callsBeforeRecOk = tgState.calls.length;
  const sRecOk = await tg.sweepGroupMembers(50_000, {
    nowMs: () => t0 + 50_000,
    maxUncertaintyWindowMs: 30_000,
  });
  assert.equal(sRecOk.recoveredFromUncertainty, 1);

  const recCalls = tgState.calls.slice(callsBeforeRecOk);
  const unbanIdx = recCalls.findIndex(
    (c) =>
      c.method === 'unbanChatMember' &&
      String(c.body.chat_id) === proGroup &&
      c.body.user_id === tgId &&
      c.body.only_if_banned === true
  );
  const inviteIdx = recCalls.findIndex(
    (c) =>
      c.method === 'createChatInviteLink' &&
      String(c.body.chat_id) === proGroup &&
      c.body.member_limit === 1
  );
  assert.ok(unbanIdx >= 0, 'Recovery must call unbanChatMember');
  assert.ok(inviteIdx > unbanIdx, 'unbanChatMember must execute strictly BEFORE createChatInviteLink');
  assert.equal(
    tgState.bannedByGroup.has(`${proGroup}:${tgId}`),
    false,
    'Ban must be lifted before user rejoins'
  );

  // State MUST remain invite_pending / in_group=false until Telegram confirms join!
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.group_status, 'invite_pending');
  assert.equal(row?.in_group, false);

  // 5. Realistic rejoin via chat_member webhook (succeeds because ban is lifted)
  assert.equal(tgState.bannedByGroup.has(`${proGroup}:${tgId}`), false);
  const joinRes = await tg.handleTelegramChatMemberUpdate({
    chat: { id: Number(proGroup), type: 'supergroup' },
    new_chat_member: { user: { id: tgId }, status: 'member' },
  });
  assert.equal(joinRes.handled, true);
  assert.equal(joinRes.action, 'confirmed_joined_pro');
  row = await db.getTelegramMember(wallet);
  assert.equal(row?.group_status, 'joined');
  assert.equal(row?.in_group, true);
  assert.equal(row?.verification_state, 'ELIGIBLE');
  assert.equal(row?.uncertainty_suspended_at, null);
});

// ============================================================================
// CHECK 2 — Mandatory Production Governance Pins
// ============================================================================

test('Check 2: Production requires all 6 governance pins, ignores test override, and blocks changed pins', async () => {
  const mainnetPoolPda = deriveStakePointProjectPda(
    STAKEPOINT_MAINNET_PROGRAM_ID,
    GENESIS_MINT,
    1003n,
    'v0'
  );
  const fullProdEnv = {
    NODE_ENV: 'production',
    NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: STAKEPOINT_MAINNET_PROGRAM_ID,
    NEXT_PUBLIC_STAKEPOINT_POOL_ID: mainnetPoolPda,
    STAKEPOINT_EXPECTED_PROGRAM_DATA_ID: STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
    STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY: STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
    STAKEPOINT_EXPECTED_DEPLOY_SLOT: String(STAKEPOINT_MAINNET_DEPLOY_SLOT),
    STAKEPOINT_EXPECTED_POOL_ADMIN: TEST_ADMIN,
    STAKEPOINT_VAULT_ADDRESS: TEST_VAULT_ATA,
  };

  // All 6 matching pins -> ACTIVE
  const activeCfg = resolveStakePointConfig(fullProdEnv);
  assert.equal(activeCfg.status, 'ACTIVE');
  assert.equal(activeCfg.expectedProgramDataId, STAKEPOINT_MAINNET_PROGRAM_DATA_ID);
  assert.equal(activeCfg.expectedUpgradeAuthority, STAKEPOINT_MAINNET_UPGRADE_AUTHORITY);
  assert.equal(activeCfg.expectedDeploySlot, STAKEPOINT_MAINNET_DEPLOY_SLOT);
  assert.equal(activeCfg.expectedPoolAdmin, TEST_ADMIN);
  assert.equal(activeCfg.vaultAddress, TEST_VAULT_ATA);

  // Removing ANY single one of the 6 pins MUST fail closed to BLOCKED in production
  const requiredKeys = [
    'NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID',
    'STAKEPOINT_EXPECTED_PROGRAM_DATA_ID',
    'STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY',
    'STAKEPOINT_EXPECTED_DEPLOY_SLOT',
    'STAKEPOINT_EXPECTED_POOL_ADMIN',
    'STAKEPOINT_VAULT_ADDRESS',
  ];
  for (const key of requiredKeys) {
    const partial = { ...fullProdEnv };
    delete partial[key];
    const cfg = resolveStakePointConfig(partial);
    assert.equal(cfg.status, 'BLOCKED', `Production must BLOCK when ${key} is missing`);
  }

  // Test override flag MUST be ignored in production
  const overrideInProd = resolveStakePointConfig({
    ...fullProdEnv,
    STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true',
    NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: detPubkey('non-mainnet-prog'),
  });
  assert.equal(overrideInProd.status, 'BLOCKED');

  // Matching mainnet pins succeed in verifyAndRecordStakePointPosition + verifyLiveOnChainStakePointPosition
  const wallet = detPubkey('closure-pins-wallet');
  const fix = buildCanonicalStakePointFixture({
    wallet,
    programId: STAKEPOINT_MAINNET_PROGRAM_ID,
    programDataAddress: STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
    programUpgradeAuthority: STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
    programDeploySlot: STAKEPOINT_MAINNET_DEPLOY_SLOT,
    admin: TEST_ADMIN,
    vaultAccount: TEST_VAULT_ATA,
  });
  const okStore = makeMemoryStakeStore();
  const okRes = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fix.txSignature },
    {
      ...fix.deps,
      allowTestProgramId: false,
      env: { ...fullProdEnv, NEXT_PUBLIC_STAKEPOINT_POOL_ID: fix.poolPda },
      loadDb: okStore.loadDb,
      createStakeIfAbsent: okStore.createStakeIfAbsent,
    }
  );
  assert.equal(okRes.success, true, okRes.error);

  // Changed ProgramData address -> blocked on both confirm and live check
  const badPdRes = verifyProgramAuthorityMatch({
    info: {
      executable: true,
      owner: 'BPFLoaderUpgradeab1e11111111111111111111111',
      programDataAddress: detPubkey('rogue-program-data'),
      lastDeploySlot: STAKEPOINT_MAINNET_DEPLOY_SLOT,
      upgradeAuthority: STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
    },
    expectedProgramDataId: STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
    expectedUpgradeAuthority: STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
    expectedDeploySlot: STAKEPOINT_MAINNET_DEPLOY_SLOT,
  });
  assert.equal(badPdRes.ok, false);
  assert.equal(badPdRes.code, 'program_data_address_mismatch');

  // Unexpected authority change to null when not pinned IMMUTABLE -> blocked!
  const nullAuthRes = verifyProgramAuthorityMatch({
    info: {
      executable: true,
      owner: 'BPFLoaderUpgradeab1e11111111111111111111111',
      programDataAddress: STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
      lastDeploySlot: STAKEPOINT_MAINNET_DEPLOY_SLOT,
      upgradeAuthority: null,
    },
    expectedProgramDataId: STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
    expectedUpgradeAuthority: STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
    expectedDeploySlot: STAKEPOINT_MAINNET_DEPLOY_SLOT,
  });
  assert.equal(nullAuthRes.ok, false);
  assert.equal(nullAuthRes.code, 'program_upgrade_authority_changed');

  // Missing pin in production blocks verifyAndRecordStakePointPosition AND live entitlement
  const missingPinEnv = { ...fullProdEnv, NEXT_PUBLIC_STAKEPOINT_POOL_ID: fix.poolPda };
  delete missingPinEnv.STAKEPOINT_EXPECTED_DEPLOY_SLOT;
  const blockedConfirm = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: makeCanonicalSignature('closure-missing-pin') },
    { ...fix.deps, allowTestProgramId: false, env: missingPinEnv, loadDb: okStore.loadDb, createStakeIfAbsent: okStore.createStakeIfAbsent }
  );
  assert.equal(blockedConfirm.status, 'BLOCKED');

  const blockedLive = await sp.verifyLiveOnChainStakePointPosition(
    { walletAddress: wallet, recordedStakes: okStore.stakes },
    {
      env: missingPinEnv,
      allowTestProgramId: false,
      fetchProgramIntegrity: fix.deps.fetchProgramIntegrity,
      fetchPoolAccountInfo: fix.deps.fetchPoolAccountInfo,
      fetchStakeAccountInfo: fix.deps.fetchStakeAccountInfo,
    }
  );
  assert.equal(blockedLive.eligible, false);
  assert.equal(blockedLive.status, 'INELIGIBLE');
});

// ============================================================================
// CHECK 3 — Historical Price Methodology & Strict No-Look-Ahead Candle Rules
// ============================================================================

test('Check 3: Eliminates candle-close look-ahead across T+1s, T+30s, T+59s, T+60s, missing/delayed/future candles, contradictions, outage, and real verifyAndRecordStakePointPosition path', async () => {
  const poolAddr = detPubkey('closure-gecko-pool');
  // Choose an exact minute boundary in the past (10 minutes ago)
  const T = Math.floor((Date.now() / 1000 - 600) / 60) * 60;
  const nowSec = T + 600;
  const env = { GECKOTERMINAL_POOL_ADDRESS: poolAddr };

  const makeGeckoFetch = (ohlcvList, status = 200) => async () =>
    status === 200
      ? new Response(
          JSON.stringify({ data: { attributes: { ohlcv_list: ohlcvList } } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      : new Response('Service Unavailable', { status });

  const boundaryCandles = [
    [T + 60, 0.00099, 0.00099, 0.00099, 0.00099, 500], // future candle MUST be ignored
    [T, 0.00008, 0.00013, 0.00007, 0.00012, 1000],     // open=0.00008 @ T, close=0.00012 @ T+60
  ];

  // 1. Deposit at T + 1s: future candle excluded; uses candle OPEN at T (distance = 1s)
  const atTPlus1 = await hp.getHistoricalGenesisPrice(T + 1, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch(boundaryCandles),
  });
  assert.equal(atTPlus1.valid, true);
  assert.equal(atTPlus1.priceUsd, 0.00008);
  assert.equal(atTPlus1.priceTimestampReference, 'candle_open');
  assert.equal(atTPlus1.priceTimestampDistanceSeconds, 1);

  // 2. Deposit at T + 30s: MUST NOT use future close (0.00012); uses OPEN at T (distance = 30s)
  const atTPlus30 = await hp.getHistoricalGenesisPrice(T + 30, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch(boundaryCandles),
  });
  assert.equal(atTPlus30.valid, true);
  assert.equal(atTPlus30.priceUsd, 0.00008);
  assert.equal(atTPlus30.priceTimestampReference, 'candle_open');
  assert.equal(atTPlus30.priceTimestampDistanceSeconds, 30);

  // 3a. Deposit at T + 59s: MUST NOT use enclosing candle's final close (0.00012 @ T+60);
  //     uses OPEN (0.00008 @ T, distance = 59s) when within maxDistanceSec
  const atTPlus59 = await hp.getHistoricalGenesisPrice(T + 59, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch(boundaryCandles),
  });
  assert.equal(atTPlus59.valid, true);
  assert.equal(atTPlus59.priceUsd, 0.00008);
  assert.equal(atTPlus59.priceTimestampReference, 'candle_open');
  assert.equal(atTPlus59.priceTimestampDistanceSeconds, 59);

  // 3b. Deposit at T + 59s with tight maxDistanceSec=30 fails closed (59s > 30s)
  const atTPlus59Tight = await hp.getHistoricalGenesisPrice(T + 59, {
    nowSec: () => nowSec,
    env,
    maxDistanceSec: 30,
    fetchImpl: makeGeckoFetch(boundaryCandles),
  });
  assert.equal(atTPlus59Tight.valid, false);

  // 3c. Explicit post-deposit candle_close at T + 60 for deposit at T + 59 MUST be rejected by validator
  const rejectedPostClose = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.00012,
      source: 'geckoterminal-ohlcv-1m',
      priceTimestamp: new Date((T + 60) * 1000).toISOString(),
      priceTimestampReference: 'candle_close',
      confidence: 'medium',
      valid: true,
    },
    T + 59,
    { nowSec }
  );
  assert.equal(rejectedPostClose.valid, false);
  assert.match(rejectedPostClose.error || '', /post-deposit/i);

  // 3d. Unfinished enclosing candle (closeTs > nowSec) with no completed prior candle fails closed
  const unfinishedNoPrior = await hp.getHistoricalGenesisPrice(T + 59, {
    nowSec: () => T + 59, // Wait: > 60s age won't apply if we pick T+59 with nowSec=T+59; test direct validator & older candle below
    env: { GECKOTERMINAL_POOL_ADDRESS: poolAddr },
    fetchImpl: makeGeckoFetch([[T, 0.00008, 0.00013, 0.00007, 0.00012, 1000]]),
  });
  assert.equal(unfinishedNoPrior.valid, false);

  // 4. Deposit at EXACTLY T + 60s: previous completed candle [T, T+60) close IS eligible (distance = 0s)
  const atTPlus60 = await hp.getHistoricalGenesisPrice(T + 60, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch(boundaryCandles),
  });
  assert.equal(atTPlus60.valid, true);
  assert.equal(atTPlus60.priceUsd, 0.00012);
  assert.equal(atTPlus60.priceTimestampReference, 'candle_close');
  assert.equal(atTPlus60.priceTimestampDistanceSeconds, 0);

  // 5a. Missing enclosing candle with empty list -> fails closed
  const missingCandle = await hp.getHistoricalGenesisPrice(T + 10, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch([]),
  });
  assert.equal(missingCandle.valid, false);
  assert.equal(missingCandle.priceUsd, null);

  // 5b. Missing enclosing candle with completed prior candle closing 90s before deposit -> accepted
  const delayedOk = await hp.getHistoricalGenesisPrice(T + 30, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch([
      [T - 120, 0.00009, 0.00011, 0.00009, 0.0001, 400], // closes at T - 60 -> distance 90s
    ]),
  });
  assert.equal(delayedOk.valid, true);
  assert.equal(delayedOk.priceUsd, 0.0001);
  assert.equal(delayedOk.priceTimestampReference, 'candle_close');
  assert.equal(delayedOk.priceTimestampDistanceSeconds, 90);

  // 6. Delayed candle publication (> 300s drift) -> rejected
  const staleCandle = await hp.getHistoricalGenesisPrice(T + 30, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch([
      [T - 420, 0.0001, 0.0001, 0.0001, 0.0001, 100], // closes at T - 360 -> distance 390s > 300s
    ]),
  });
  assert.equal(staleCandle.valid, false);

  // 7. Future candle only AND future close timestamp -> rejected
  const futureCandleOnly = await hp.getHistoricalGenesisPrice(T + 59, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch([[T + 60, 0.00012, 0.00012, 0.00012, 0.00012, 500]]),
  });
  assert.equal(futureCandleOnly.valid, false);

  const postLookAhead = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((T + 90) * 1000).toISOString(),
      priceTimestampReference: 'point_in_time',
      confidence: 'high',
      valid: true,
    },
    T,
    { nowSec }
  );
  assert.equal(postLookAhead.valid, false);

  const futureQuote = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((nowSec + 60) * 1000).toISOString(),
      priceTimestampReference: 'point_in_time',
      confidence: 'high',
      valid: true,
    },
    nowSec,
    { nowSec }
  );
  assert.equal(futureQuote.valid, false);

  // 8. Contradictory providers (> 10% spread) -> rejected
  const conflict = await hp.getHistoricalGenesisPrice(T + 10, {
    nowSec: () => nowSec,
    env: { BIRDEYE_API_KEY: 'k', GECKOTERMINAL_POOL_ADDRESS: poolAddr },
    fetchImpl: async (url) => {
      if (String(url).includes('birdeye')) {
        return new Response(
          JSON.stringify({ success: true, data: { value: 0.0001, updateUnixTime: T + 10 } }),
          { status: 200 }
        );
      }
      return makeGeckoFetch([[T, 0.00012, 0.00012, 0.00012, 0.00012, 100]])();
    },
  });
  assert.equal(conflict.valid, false);
  assert.equal(conflict.source, 'contradictory');

  // 9. Historical provider outage (HTTP 503) -> fails closed, never substitutes spot price
  const outage = await hp.getHistoricalGenesisPrice(T + 10, {
    nowSec: () => nowSec,
    env,
    fetchImpl: makeGeckoFetch([], 503),
    getLivePrice: async () => ({
      priceUsd: 0.0001,
      source: 'dexscreener',
      isFresh: true,
      timestamp: new Date(nowSec * 1000).toISOString(),
    }),
  });
  assert.equal(outage.valid, false);
  assert.equal(outage.priceUsd, null);

  // 10. Real verifyAndRecordStakePointPosition() wired to REAL getHistoricalGenesisPrice():
  //     - Deposit of 1,000,000 H42 at T + 59s MUST NOT qualify using candle close (0.00012 = $120);
  //       uses open (0.00008 = $80 < $100) -> REJECTED!
  const w59 = detPubkey('closure-real-path-t59');
  const f59 = buildCanonicalStakePointFixture({
    wallet: w59,
    amountRaw: '1000000000000',
    blockTime: T + 59,
    nowSec,
  });
  const r59 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: w59, txSignature: f59.txSignature },
    {
      ...f59.deps,
      env: { ...f59.env, GECKOTERMINAL_POOL_ADDRESS: poolAddr },
      getHistoricalPrice: (bt) =>
        hp.getHistoricalGenesisPrice(bt, {
          nowSec: () => nowSec,
          env: { GECKOTERMINAL_POOL_ADDRESS: poolAddr },
          fetchImpl: makeGeckoFetch(boundaryCandles),
        }),
      loadDb: makeMemoryStakeStore().loadDb,
      createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent,
    }
  );
  assert.equal(r59.success, false, 'Post-deposit candle close must NOT qualify deposit at T+59s');

  //     - Deposit of 1,000,000 H42 at EXACTLY T + 60s uses completed prior close (0.00012 = $120, distance 0s) -> VERIFIED!
  const w60 = detPubkey('closure-real-path-t60');
  const f60 = buildCanonicalStakePointFixture({
    wallet: w60,
    amountRaw: '1000000000000',
    blockTime: T + 60,
    nowSec,
  });
  const store60 = makeMemoryStakeStore();
  const r60 = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: w60, txSignature: f60.txSignature },
    {
      ...f60.deps,
      env: { ...f60.env, GECKOTERMINAL_POOL_ADDRESS: poolAddr },
      getHistoricalPrice: (bt) =>
        hp.getHistoricalGenesisPrice(bt, {
          nowSec: () => nowSec,
          env: { GECKOTERMINAL_POOL_ADDRESS: poolAddr },
          fetchImpl: makeGeckoFetch(boundaryCandles),
        }),
      loadDb: store60.loadDb,
      createStakeIfAbsent: store60.createStakeIfAbsent,
    }
  );
  assert.equal(r60.success, true, r60.error);
  assert.equal(r60.details?.amountUsd, 120);
  assert.equal(store60.stakes[0].deposit_price_distance_seconds, 0);

  //     - Provider outage through real verifyAndRecordStakePointPosition() -> REJECTED!
  const wOut = detPubkey('closure-real-path-outage');
  const fOut = buildCanonicalStakePointFixture({
    wallet: wOut,
    amountRaw: '1000000000000',
    blockTime: T + 60,
    nowSec,
  });
  const rOut = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wOut, txSignature: fOut.txSignature },
    {
      ...fOut.deps,
      env: { ...fOut.env, GECKOTERMINAL_POOL_ADDRESS: poolAddr },
      getHistoricalPrice: (bt) =>
        hp.getHistoricalGenesisPrice(bt, {
          nowSec: () => nowSec,
          env: { GECKOTERMINAL_POOL_ADDRESS: poolAddr },
          fetchImpl: makeGeckoFetch([], 503),
        }),
      loadDb: makeMemoryStakeStore().loadDb,
      createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent,
    }
  );
  assert.equal(rOut.success, false);
});

// ============================================================================
// CHECK 4 — Top-Up Reset & Non-Reset Semantics (Deterministic Fixtures)
// ============================================================================

test('Check 4: Non-reset top-up on already-qualifying stake preserves authoritative Day0+60d unlock (zero Date.now() substitution); reset top-up shifts unlock forward', async () => {
  const wallet = detPubkey('closure-topup-wallet');
  const nowSec = Math.floor(Date.now() / 1000);
  const day0Sec = nowSec - 20 * 86400; // Initial qualifying deposit 20 days ago
  const store = makeMemoryStakeStore();

  const fSeed = buildCanonicalStakePointFixture({
    wallet,
    amountRaw: '1000000000000', // $100 @ $0.0001
    blockTime: day0Sec,
    lastStakeTimestamp: day0Sec,
    nowSec,
  });
  await store.createStakeIfAbsent({
    wallet_address: wallet,
    amount_raw: '1000000000000',
    tx_signature: makeCanonicalSignature('closure-topup-day0'),
    staking_provider: 'stakepoint',
    staked_at: new Date(day0Sec * 1000).toISOString(),
    unlocks_at: new Date((day0Sec + 60 * 86400) * 1000).toISOString(),
    token_mint: GENESIS_MINT,
    deposit_usd_micros: '100000000',
    pool_address: fSeed.poolPda,
    stake_pda: fSeed.stakePda,
    lockup_seconds: String(60 * 86400),
    verification_commitment: 'finalized',
  });

  // 1. Non-reset top-up (+$50 at Day 20, lastStakeTimestamp stays Day 0)
  //    MUST use Day 0 + 60d (NOT nowSec + 60d!).
  const fNoReset = buildCanonicalStakePointFixture({
    wallet,
    txSignature: makeCanonicalSignature('closure-topup-no-reset'),
    amountRaw: '500000000000',
    stakeAccountAmount: '1500000000000',
    blockTime: nowSec - 20,
    lastStakeTimestamp: day0Sec,
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((nowSec - 20) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
  });
  const rNoReset = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wallet, txSignature: fNoReset.txSignature },
    { ...fNoReset.deps, env: fNoReset.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent }
  );
  assert.equal(rNoReset.success, true, rNoReset.error);
  assert.equal(rNoReset.details?.stakedAt, new Date(day0Sec * 1000).toISOString());
  assert.equal(rNoReset.details?.unlocksAt, new Date((day0Sec + 60 * 86400) * 1000).toISOString());

  // 2. Reset top-up (+$25 at Day 20, lastStakeTimestamp moves to nowSec - 20)
  //    MUST shift effective unlock to (nowSec - 20) + 60d.
  const fReset = buildCanonicalStakePointFixture({
    wallet,
    txSignature: makeCanonicalSignature('closure-topup-reset'),
    amountRaw: '250000000000',
    stakeAccountAmount: '1750000000000',
    blockTime: nowSec - 20,
    lastStakeTimestamp: nowSec - 20,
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
  assert.equal(rReset.details?.stakedAt, new Date((nowSec - 20) * 1000).toISOString());
  assert.equal(rReset.details?.unlocksAt, new Date((nowSec - 20 + 60 * 86400) * 1000).toISOString());
});

// ============================================================================
// SOURCE-SPECIFIC NO-POST-DEPOSIT-TIMESTAMP REGRESSION TESTS
// ============================================================================

test('All valuation sources reject timestamps after deposit blockTime and accept valid timestamps at/before deposit', async () => {
  const poolAddr = detPubkey('src-no-post-gecko-pool');
  const T = Math.floor((Date.now() / 1000 - 600) / 60) * 60;
  const nowSec = T + 600;

  // 1. Birdeye timestamp 30s AFTER deposit -> REJECTED (getHistoricalGenesisPrice, validator, verifyAndRecordStakePointPosition)
  const birdeyePost = await hp.getHistoricalGenesisPrice(T, {
    nowSec: () => nowSec,
    env: { BIRDEYE_API_KEY: 'test-key' },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ success: true, data: { value: 0.0001, updateUnixTime: T + 30 } }),
        { status: 200 }
      ),
  });
  assert.equal(birdeyePost.valid, false);
  assert.equal(birdeyePost.priceUsd, null);

  const birdeyePostVal = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((T + 30) * 1000).toISOString(),
      priceTimestampReference: 'point_in_time',
      confidence: 'high',
      valid: true,
    },
    T,
    { nowSec }
  );
  assert.equal(birdeyePostVal.valid, false);
  assert.match(birdeyePostVal.error || '', /post-deposit/i);

  const wBirdeyePost = detPubkey('src-birdeye-post');
  const fBirdeyePost = buildCanonicalStakePointFixture({
    wallet: wBirdeyePost,
    amountRaw: '1000000000000',
    blockTime: T,
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'birdeye-historical',
      priceTimestamp: new Date((T + 30) * 1000).toISOString(),
      priceTimestampReference: 'point_in_time',
      confidence: 'high',
      valid: true,
    },
  });
  const rBirdeyePost = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wBirdeyePost, txSignature: fBirdeyePost.txSignature },
    { ...fBirdeyePost.deps, env: fBirdeyePost.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(rBirdeyePost.success, false);
  assert.match(rBirdeyePost.error || '', /post-deposit/i);

  // 2. Live quote timestamp 30s AFTER deposit -> REJECTED (getHistoricalGenesisPrice, validator, verifyAndRecordStakePointPosition)
  const liveDepositSec = nowSec - 40; // contemporaneous (age 40s <= 60s)
  const livePost = await hp.getHistoricalGenesisPrice(liveDepositSec, {
    nowSec: () => nowSec,
    env: {},
    getLivePrice: async () => ({
      priceUsd: 0.0001,
      source: 'dexscreener',
      isFresh: true,
      timestamp: new Date((liveDepositSec + 30) * 1000).toISOString(),
    }),
  });
  assert.equal(livePost.valid, false);
  assert.equal(livePost.priceUsd, null);

  const wLivePost = detPubkey('src-live-post');
  const fLivePost = buildCanonicalStakePointFixture({
    wallet: wLivePost,
    amountRaw: '1000000000000',
    blockTime: liveDepositSec,
    nowSec,
    histPriceResult: {
      priceUsd: 0.0001,
      source: 'live:dexscreener',
      priceTimestamp: new Date((liveDepositSec + 30) * 1000).toISOString(),
      priceTimestampReference: 'live_quote',
      confidence: 'high',
      valid: true,
    },
  });
  const rLivePost = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wLivePost, txSignature: fLivePost.txSignature },
    { ...fLivePost.deps, env: fLivePost.env, loadDb: makeMemoryStakeStore().loadDb, createStakeIfAbsent: makeMemoryStakeStore().createStakeIfAbsent }
  );
  assert.equal(rLivePost.success, false);
  assert.match(rLivePost.error || '', /post-deposit/i);

  // 3. Live quote timestamp BEFORE deposit and within existing 60s age limit -> ACCEPTED
  const liveBefore = await hp.getHistoricalGenesisPrice(liveDepositSec, {
    nowSec: () => nowSec,
    env: {},
    getLivePrice: async () => ({
      priceUsd: 0.0001,
      source: 'dexscreener',
      isFresh: true,
      timestamp: new Date((liveDepositSec - 20) * 1000).toISOString(),
    }),
  });
  assert.equal(liveBefore.valid, true);
  assert.equal(liveBefore.priceTimestampReference, 'live_quote');
  assert.equal(liveBefore.priceTimestampDistanceSeconds, 20);

  // 4. Birdeye timestamp BEFORE deposit and within existing 300s age limit -> ACCEPTED (end-to-end)
  const birdeyeBefore = await hp.getHistoricalGenesisPrice(T, {
    nowSec: () => nowSec,
    env: { BIRDEYE_API_KEY: 'test-key' },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({ success: true, data: { value: 0.0001, updateUnixTime: T - 30 } }),
        { status: 200 }
      ),
  });
  assert.equal(birdeyeBefore.valid, true);
  assert.equal(birdeyeBefore.priceTimestampReference, 'point_in_time');
  assert.equal(birdeyeBefore.priceTimestampDistanceSeconds, 30);

  const wBirdeyeOk = detPubkey('src-birdeye-ok');
  const fBirdeyeOk = buildCanonicalStakePointFixture({
    wallet: wBirdeyeOk,
    amountRaw: '1000000000000',
    blockTime: T,
    nowSec,
    histPriceResult: birdeyeBefore,
  });
  const sBirdeyeOk = makeMemoryStakeStore();
  const rBirdeyeOk = await sp.verifyAndRecordStakePointPosition(
    { walletAddress: wBirdeyeOk, txSignature: fBirdeyeOk.txSignature },
    { ...fBirdeyeOk.deps, env: fBirdeyeOk.env, loadDb: sBirdeyeOk.loadDb, createStakeIfAbsent: sBirdeyeOk.createStakeIfAbsent }
  );
  assert.equal(rBirdeyeOk.success, true, rBirdeyeOk.error);
  assert.equal(sBirdeyeOk.stakes[0].deposit_price_distance_seconds, 30);

  // 5. GeckoTerminal completed candle close at EXACTLY deposit timestamp (T + 60s) -> ACCEPTED
  const geckoExact = await hp.getHistoricalGenesisPrice(T + 60, {
    nowSec: () => nowSec,
    env: { GECKOTERMINAL_POOL_ADDRESS: poolAddr },
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          data: { attributes: { ohlcv_list: [[T, 0.00008, 0.00013, 0.00007, 0.00012, 1000]] } },
        }),
        { status: 200 }
      ),
  });
  assert.equal(geckoExact.valid, true);
  assert.equal(geckoExact.priceUsd, 0.00012);
  assert.equal(geckoExact.priceTimestampReference, 'candle_close');
  assert.equal(geckoExact.priceTimestampDistanceSeconds, 0);

  // 6. Any arbitrary/custom source timestamp after deposit (even +1s) -> REJECTED
  const customPost = hp.validateHistoricalPriceResult(
    {
      priceUsd: 0.0001,
      source: 'custom-oracle',
      priceTimestamp: new Date((T + 1) * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
    T,
    { nowSec }
  );
  assert.equal(customPost.valid, false);
  assert.match(customPost.error || '', /post-deposit/i);
});
