import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { TOKEN_DECIMALS } from '../../src/lib/config.ts';
import {
  resolveStakePointConfig,
  STAKEPOINT_MAINNET_DEPLOY_SLOT,
  STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
  STAKEPOINT_MAINNET_PROGRAM_ID,
  STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
} from '../../src/lib/stakepoint/config.ts';
import { signSession, SESSION_COOKIE_NAME } from '../../src/server/auth.ts';
import {
  verifyAndRecordStakePointPosition,
  verifyLiveOnChainStakePointPosition,
  hasActiveStakePointEligibility,
} from '../../src/server/stakepoint.ts';
import {
  canonicalizeSolanaSignature,
  computeUsdMicrosFromRawTokens,
  deriveStakePointProjectPda,
  deriveStakePointStakePda,
  encodeStakePointProjectAccount,
  encodeStakePointStakeAccount,
  evaluateProPositionAccounting,
  PRO_STAKE_MIN_LOCK_SECONDS,
  PRO_STAKE_MIN_USD_MICROS,
  SPL_TOKEN_PROGRAM_ID_STR,
  TOKEN_2022_PROGRAM_ID_STR,
} from '../../src/server/stakepoint-idl.ts';
import { getHistoricalGenesisPrice } from '../../src/server/historical-price.ts';
import { resolveWalletEntitlement } from '../../src/server/entitlements.ts';
import { createStakeIfAbsent, loadDb, saveDb, getStakeStatusForWallet } from '../../src/server/db.ts';
import { POST as confirmPost } from '../../src/app/api/stake/confirm/route.ts';
import { GET as sessionGet } from '../../src/app/api/auth/session/route.ts';
import { GET as alphasGet } from '../../src/app/api/alphas/route.ts';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';
import {
  buildCanonicalStakePointFixture,
  detPubkey,
  makeCanonicalSignature,
  makeMemoryStakeStore,
  TEST_ADMIN,
  TEST_GENESIS_MINT as GENESIS_MINT,
  TEST_POOL_NUMERIC_ID,
  TEST_POOL_V0_PDA,
  TEST_PROGRAM_ID,
  TEST_SECOND_WALLET,
  TEST_USER_ATA,
  TEST_USER_WALLET,
  TEST_VAULT_ATA,
} from '../helpers/stakepoint-fixtures.mjs';

process.env.NEXT_PUBLIC_GENESIS_MINT = GENESIS_MINT;

const TEST_DATA_DIR = useIsolatedDataDir('trench-sp-sec-');

function withEnv(vars, fn) {
  return async () => {
    const prev = {};
    for (const k of Object.keys(vars)) {
      prev[k] = process.env[k];
      if (vars[k] === undefined) delete process.env[k];
      else process.env[k] = vars[k];
    }
    try {
      await fn();
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };
}

// ============================================================================
// SP-01: Remove client-authored entitlement values & canonical 64-byte sig
// ============================================================================

test('SP-01: POST /api/stake/confirm rejects lock_days: 365, different pool_id, fabricated amount_raw, and extra fields', async () => {
  await withEnv(
    {
      SESSION_SECRET: 'sp-sec-session-secret-0000000000000000',
      NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: undefined,
      STAKEPOINT_PROGRAM_ID: undefined,
      NEXT_PUBLIC_STAKEPOINT_POOL_ID: undefined,
    },
    async () => {
      const cookie = `${SESSION_COOKIE_NAME}=${signSession(TEST_USER_WALLET)}`;
      const sig = makeCanonicalSignature('sp01-route');

      const forbiddenPayloads = [
        { tx_signature: sig, lock_days: 365 },
        { tx_signature: sig, lockDays: 365 },
        { tx_signature: sig, pool_id: detPubkey('other-pool') },
        { tx_signature: sig, amount_raw: '999999999999999' },
        { tx_signature: sig, amount_usd: 500 },
        { tx_signature: sig, unlocks_at: '2099-01-01T00:00:00.000Z' },
        { tx_signature: sig, status: 'active' },
        { tx_signature: sig, tier: 'pro' },
        { tx_signature: sig, unknown_field: 'hack' },
      ];

      for (const payload of forbiddenPayloads) {
        const res = await confirmPost(
          new NextRequest('http://localhost/api/stake/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify(payload),
          })
        );
        assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}`);
        const json = await res.json();
        assert.equal(json.error, 'bad_request');
      }

      // Clean { tx_signature } reaches verifier and returns 503 BLOCKED when unconfigured
      const cleanRes = await confirmPost(
        new NextRequest('http://localhost/api/stake/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ tx_signature: sig }),
        })
      );
      assert.equal(cleanRes.status, 503);
      assert.equal((await cleanRes.json()).status, 'BLOCKED');
    }
  )();
});

test('SP-01 / SP-09: Invalid 64-byte signature encodings are rejected before any RPC call', async () => {
  const store = makeMemoryStakeStore();
  let rpcCalled = false;
  const fx = buildCanonicalStakePointFixture();

  const badSigs = [
    '',
    'short',
    '1'.repeat(96), // 96 bytes/chars != 64 bytes
    '0OIl'.repeat(22), // non-base58 chars
    makeCanonicalSignature('valid').slice(0, 60), // truncated (< 64 bytes)
  ];

  for (const sig of badSigs) {
    assert.equal(canonicalizeSolanaSignature(sig), null, `Expected invalid sig: ${sig}`);
    const res = await verifyAndRecordStakePointPosition(
      { walletAddress: TEST_USER_WALLET, txSignature: sig },
      {
        env: fx.env,
        loadDb: store.loadDb,
        createStakeIfAbsent: store.createStakeIfAbsent,
        ...fx.deps,
        fetchPoolAccountInfo: async () => {
          rpcCalled = true;
          return null;
        },
        fetchTransaction: async () => {
          rpcCalled = true;
          return null;
        },
      }
    );
    assert.equal(res.success, false);
    assert.equal(res.status, 'REJECTED');
  }
  assert.equal(rpcCalled, false, 'Malformed signature must never reach RPC');
});

// ============================================================================
// SP-02: Strict positional 12-account Anchor instruction & inner-CPI binding
// ============================================================================

test('SP-02: Rejects deposit(1n) + unrelated $100 top-level transfer', async () => {
  const store = makeMemoryStakeStore();
  const fx = buildCanonicalStakePointFixture({
    ixAmount: 1n,
    splVaultAmountRaw: 1n,
    vaultDeltaOverride: 1_000_000_000_000n,
    extraTopInstructions: [
      {
        program: 'spl-token',
        programId: TOKEN_2022_PROGRAM_ID_STR,
        parsed: {
          type: 'transferChecked',
          info: {
            source: TEST_USER_ATA,
            destination: TEST_VAULT_ATA,
            authority: TEST_USER_WALLET,
            mint: GENESIS_MINT,
            tokenAmount: { amount: '1000000000000' },
          },
        },
      },
    ],
  });

  const res = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
    { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
  );
  assert.equal(res.success, false);
  assert.equal(res.status, 'REJECTED');
  assert.equal(store.stakes.length, 0);
});

test('SP-02: Rejects shuffled Anchor accounts, wrong account count, wrong discriminator, zero deposit, and mismatched inner group index', async () => {
  const store = makeMemoryStakeStore();
  const base = buildCanonicalStakePointFixture();
  const validAccts = [...base.tx.transaction.message.instructions[0].accounts];
  const shuffled = [...validAccts];
  [shuffled[1], shuffled[3]] = [shuffled[3], shuffled[1]];

  const badCases = [
    { label: 'shuffledAccounts', opts: { instructionAccounts: shuffled } },
    { label: 'tooFewAccounts', opts: { instructionAccounts: validAccts.slice(0, 11) } },
    { label: 'tooManyAccounts', opts: { instructionAccounts: [...validAccts, TEST_USER_WALLET] } },
    { label: 'wrongDiscriminator', opts: { ixVariant: 'v1' } },
    { label: 'zeroDepositAmount', opts: { ixAmount: 0n, splVaultAmountRaw: 0n } },
    { label: 'wrongInnerGroupIndex', opts: { innerGroupIndex: 1 } },
    { label: 'wrongInnerTokenProgram', opts: { innerTokenProgramId: SPL_TOKEN_PROGRAM_ID_STR } },
    { label: 'wrongSigner', opts: { signer: TEST_SECOND_WALLET } },
    { label: 'wrongVaultInIx', opts: { instructionAccounts: validAccts.map((a, i) => (i === 3 ? detPubkey('fake-vault') : a)) } },
    { label: 'wrongMintInIx', opts: { ixTokenMint: detPubkey('fake-mint') } },
    { label: 'unrelatedSplTransferDest', opts: { splTransferDest: detPubkey('other-dest') } },
  ];

  for (const c of badCases) {
    const fx = buildCanonicalStakePointFixture({
      txSignature: makeCanonicalSignature(`sp02-${c.label}`),
      ...c.opts,
    });
    const res = await verifyAndRecordStakePointPosition(
      { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
      { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
    );
    assert.equal(res.success, false, `Expected failure for ${c.label}`);
    assert.equal(res.status, 'REJECTED', `Expected REJECTED for ${c.label}`);
  }
  assert.equal(store.stakes.length, 0);
});

test('SP-02: Accepts exact 12-account deposit with StakePoint platform fee (netVault + fee === decodedIx.amount)', async () => {
  const store = makeMemoryStakeStore();
  // Gross 1,020,409 tokens, fee 20,409 (2%), net vault 1,000,000 tokens @ $0.0001 = $100.00
  const fx = buildCanonicalStakePointFixture({
    grossAmountRaw: '1020409000000',
    feeAmountRaw: '20409000000',
    priceUsd: 0.0001,
    txSignature: makeCanonicalSignature('sp02-fee-ok'),
  });

  const res = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
    { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
  );
  assert.equal(res.success, true);
  assert.equal(res.status, 'VERIFIED');
  assert.equal(res.stake?.amount_raw, '1000000000000');
  assert.equal(res.stake?.fee_amount_raw, '20409000000');
  assert.equal(res.stake?.decoded_ix_amount_raw, '1020409000000');
  assert.equal(res.stake?.deposit_usd_micros, '100000000');
  assert.equal(res.stake?.verification_commitment, 'finalized');
});

// ============================================================================
// SP-04: Canonical Project PDA, pinned mainnet program & live pool lifecycle
// ============================================================================

test('SP-04: Config pins verified mainnet program ID and mandatory governance pins in production mode', () => {
  const wrongProg = resolveStakePointConfig({
    NODE_ENV: 'production',
    STAKEPOINT_PROGRAM_ID: TEST_PROGRAM_ID,
    NEXT_PUBLIC_STAKEPOINT_POOL_ID: TEST_POOL_V0_PDA,
  });
  assert.equal(wrongProg.status, 'BLOCKED');

  const missingPins = resolveStakePointConfig({
    NODE_ENV: 'production',
    NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: STAKEPOINT_MAINNET_PROGRAM_ID,
    NEXT_PUBLIC_STAKEPOINT_POOL_ID: TEST_POOL_V0_PDA,
  });
  assert.equal(missingPins.status, 'BLOCKED');

  const mainnetCfg = resolveStakePointConfig({
    NODE_ENV: 'production',
    NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: STAKEPOINT_MAINNET_PROGRAM_ID,
    NEXT_PUBLIC_STAKEPOINT_POOL_ID: TEST_POOL_V0_PDA,
    STAKEPOINT_EXPECTED_PROGRAM_DATA_ID: STAKEPOINT_MAINNET_PROGRAM_DATA_ID,
    STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY: STAKEPOINT_MAINNET_UPGRADE_AUTHORITY,
    STAKEPOINT_EXPECTED_DEPLOY_SLOT: String(STAKEPOINT_MAINNET_DEPLOY_SLOT),
    STAKEPOINT_EXPECTED_POOL_ADMIN: detPubkey('test-pool-admin'),
    STAKEPOINT_VAULT_ADDRESS: detPubkey('test-staking-vault-ata'),
  });
  assert.equal(mainnetCfg.status, 'ACTIVE');
});

test('SP-04: Rejects noncanonical Project PDA, paused pool, deposit-paused pool, ended pool, <60d lock, and stale lastStakeTimestamp', async () => {
  const store = makeMemoryStakeStore();
  const nowSec = Math.floor(Date.now() / 1000);

  const cases = [
    {
      label: 'noncanonicalProjectPda',
      opts: { poolAddress: detPubkey('not-a-canonical-project-pda') },
    },
    { label: 'pausedPool', opts: { isPaused: true } },
    { label: 'depositPausedPool', opts: { depositPaused: true } },
    { label: 'endedPool', opts: { poolEndTime: nowSec - 100 } },
    { label: 'poolLockBelow60dBy1Sec', opts: { lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS - 1n } },
    { label: 'staleLastStakeTimestamp', opts: { lastStakeTimestamp: nowSec - 5000 } },
    { label: 'wrongVaultMint', opts: { vaultMint: detPubkey('wrong-mint') } },
    { label: 'wrongVaultOwner', opts: { vaultParsedOwner: TEST_SECOND_WALLET } },
    { label: 'missingTxSlot', opts: { slot: null } },
    { label: 'failedTx', opts: { err: { InstructionError: [0, 'Custom'] } } },
  ];

  for (const c of cases) {
    const fx = buildCanonicalStakePointFixture({
      nowSec,
      txSignature: makeCanonicalSignature(`sp04-${c.label}`),
      ...c.opts,
    });
    const res = await verifyAndRecordStakePointPosition(
      { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
      { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
    );
    assert.equal(res.success, false, `Expected failure for ${c.label}`);
    assert.equal(res.status, 'REJECTED', `Expected REJECTED for ${c.label}`);
  }
  assert.equal(store.stakes.length, 0);
});

// ============================================================================
// SP-05 & SP-07: Historical deposit-time USD valuation & exact integer boundaries
// ============================================================================

test('SP-05 / SP-07: Exact USD ($99.99, $100.00, $100.01) and lock (60d-1s, 60d, 60d+1s) boundaries', async () => {
  const store = makeMemoryStakeStore();
  const nowSec = Math.floor(Date.now() / 1000);

  // $99.99 rejected
  assert.equal(computeUsdMicrosFromRawTokens(999_900_000_000n, 0.0001, TOKEN_DECIMALS), 99_990_000n);
  const fx99 = buildCanonicalStakePointFixture({
    nowSec,
    grossAmountRaw: '999900000000',
    priceUsd: 0.0001,
    lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
    txSignature: makeCanonicalSignature('bound-9999'),
  });
  const r99 = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fx99.txSignature },
    { env: fx99.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx99.deps }
  );
  assert.equal(r99.status, 'REJECTED');

  // $100.00 at exact 60d verified
  const fx100 = buildCanonicalStakePointFixture({
    nowSec,
    grossAmountRaw: '1000000000000',
    priceUsd: 0.0001,
    lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
    txSignature: makeCanonicalSignature('bound-10000'),
  });
  const r100 = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fx100.txSignature },
    { env: fx100.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx100.deps }
  );
  assert.equal(r100.status, 'VERIFIED');
  assert.equal(r100.stake?.deposit_usd_micros, '100000000');

  // $100.01 at 60d+1s verified
  const w10001 = detPubkey('wallet-10001');
  const fx10001 = buildCanonicalStakePointFixture({
    wallet: w10001,
    nowSec,
    grossAmountRaw: '1000100000000',
    priceUsd: 0.0001,
    lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS + 1n,
    txSignature: makeCanonicalSignature('bound-10001'),
  });
  const r10001 = await verifyAndRecordStakePointPosition(
    { walletAddress: w10001, txSignature: fx10001.txSignature },
    { env: fx10001.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx10001.deps }
  );
  assert.equal(r10001.status, 'VERIFIED');
  assert.equal(r10001.stake?.deposit_usd_micros, '100010000');
});

test('SP-05: Missing historical price fails closed; under-$100 deposit never becomes eligible when spot rises; qualifying deposit survives spot crash', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const oldBlockTime = nowSec - 10 * 86400;

  // No historical provider configured -> must NOT fall back to current spot price
  const noHist = await getHistoricalGenesisPrice(oldBlockTime, {
    nowSec: () => nowSec,
    env: {},
    getLivePrice: async () => ({
      priceUsd: 1.0,
      source: 'dexscreener',
      timestamp: new Date(nowSec * 1000).toISOString(),
      isFresh: true,
    }),
  });
  assert.equal(noHist.valid, false);
  assert.equal(noHist.priceUsd, null);

  // Under-$100 deposit ($20 at deposit time) remains ineligible even though current price is 10x ($1.00)
  const store = makeMemoryStakeStore();
  const fxLow = buildCanonicalStakePointFixture({
    nowSec,
    blockTime: oldBlockTime,
    grossAmountRaw: '1000000000000', // 1,000,000 tokens * $0.00002 = $20 at deposit time
    histPriceResult: {
      priceUsd: 0.00002,
      source: 'birdeye-historical',
      priceTimestamp: new Date(oldBlockTime * 1000).toISOString(),
      confidence: 'high',
      valid: true,
    },
    txSignature: makeCanonicalSignature('hist-under-100'),
  });
  const lowRes = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxLow.txSignature },
    { env: fxLow.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fxLow.deps }
  );
  assert.equal(lowRes.status, 'REJECTED');

  // Contradictory historical providers (>15% spread) fail closed
  const contradictory = await getHistoricalGenesisPrice(oldBlockTime, {
    nowSec: () => nowSec,
    env: {
      BIRDEYE_API_KEY: 'test-key',
      GECKOTERMINAL_POOL_ADDRESS: TEST_POOL_V0_PDA,
    },
    fetchImpl: async (url) => {
      if (String(url).includes('birdeye')) {
        return new Response(
          JSON.stringify({ success: true, data: { value: 0.0001, updateUnixTime: oldBlockTime } }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ data: { attributes: { ohlcv_list: [[oldBlockTime, 0.0002, 0.0002, 0.0002, 0.0002, 1000]] } } }),
        { status: 200 }
      );
    },
  });
  assert.equal(contradictory.valid, false);
  assert.equal(contradictory.source, 'contradictory');

  // Qualifying $100 deposit stays PRO even if current spot price crashes 90%
  const stakePda = deriveStakePointStakePda(TEST_PROGRAM_ID, TEST_POOL_V0_PDA, TEST_USER_WALLET, 'v0');
  await createStakeIfAbsent({
    wallet_address: TEST_USER_WALLET,
    amount_raw: '1000000000000',
    tx_signature: makeCanonicalSignature('qual-survives-crash'),
    staked_at: new Date((nowSec - 5 * 86400) * 1000).toISOString(),
    unlocks_at: new Date((nowSec + 55 * 86400) * 1000).toISOString(),
    token_mint: GENESIS_MINT,
    deposit_usd_micros: '100000000',
    pool_address: TEST_POOL_V0_PDA,
    stake_pda: stakePda,
    lockup_seconds: PRO_STAKE_MIN_LOCK_SECONDS.toString(),
    verification_commitment: 'finalized',
  });

  const fxLive = buildCanonicalStakePointFixture({
    nowSec,
    lastStakeTimestamp: nowSec - 5 * 86400,
    stakeAccountAmount: '1000000000000',
  });
  const entAfterCrash = await resolveWalletEntitlement(TEST_USER_WALLET, {
    mockHoldingTokens: 0,
    mockPriceUsd: 0.00001, // 90% crash -> mark-to-market only $10!
    nowMs: () => nowSec * 1000,
    env: fxLive.env,
    verifyLiveStakePosition: (p) =>
      verifyLiveOnChainStakePointPosition(p, {
        env: fxLive.env,
        nowMs: () => nowSec * 1000,
        allowTestProgramId: true,
        fetchProgramIntegrity: fxLive.deps.fetchProgramIntegrity,
        fetchPoolAccountInfo: fxLive.deps.fetchPoolAccountInfo,
        fetchStakeAccountInfo: fxLive.deps.fetchStakeAccountInfo,
      }),
  });
  assert.equal(entAfterCrash.tier, 'pro');
  assert.equal(entAfterCrash.proEligibility.eligible, true);
  assert.equal(entAfterCrash.proEligibility.stakedUsd, 100);
});

// ============================================================================
// SP-05 & SP-03: Multi-deposit aggregation, top-up reset, partial/full withdrawal, PDA closure, RPC outage
// ============================================================================

test('SP-03 / SP-05: Pure accounting for multi-deposit aggregation, partial withdrawal, full withdrawal, and top-up timestamp reset', () => {
  const nowSec = 1_800_000_000n;
  const stakePda = deriveStakePointStakePda(TEST_PROGRAM_ID, TEST_POOL_V0_PDA, TEST_USER_WALLET, 'v0');
  const tranches = [
    {
      amountRaw: 1_000_000_000_000n,
      depositUsdMicros: 80_000_000n, // $80
      poolAddress: TEST_POOL_V0_PDA,
      stakePda,
      lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
      verificationCommitment: 'finalized',
    },
    {
      amountRaw: 1_000_000_000_000n,
      depositUsdMicros: 80_000_000n, // $80 -> total $160 / 2M tokens
      poolAddress: TEST_POOL_V0_PDA,
      stakePda,
      lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
      verificationCommitment: 'finalized',
    },
  ];

  // Top-up resets lastStakeTimestamp to nowSec - 10s -> unlock is nowSec - 10s + 60d
  const topUpTs = nowSec - 10n;
  const agg = evaluateProPositionAccounting({
    tranches,
    expectedPoolAddress: TEST_POOL_V0_PDA,
    expectedStakePda: stakePda,
    onChainAmountRaw: 2_000_000_000_000n,
    onChainLastStakeTimestamp: topUpTs,
    onChainLockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
    nowSec,
  });
  assert.equal(agg.eligible, true);
  assert.equal(agg.remainingQualifyingUsdMicros, 160_000_000n);
  assert.equal(agg.authoritativeUnlocksAtSec, topUpTs + PRO_STAKE_MIN_LOCK_SECONDS);

  // Partial withdrawal leaving 1.5M tokens -> pro-rata $120 >= $100 -> STILL PRO
  const partialAbove = evaluateProPositionAccounting({
    tranches,
    expectedPoolAddress: TEST_POOL_V0_PDA,
    expectedStakePda: stakePda,
    onChainAmountRaw: 1_500_000_000_000n,
    onChainLastStakeTimestamp: topUpTs,
    onChainLockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
    nowSec,
  });
  assert.equal(partialAbove.eligible, true);
  assert.equal(partialAbove.remainingQualifyingUsdMicros, 120_000_000n);

  // Partial withdrawal leaving 1.24M tokens -> pro-rata $99.20 < $100 -> PRO REVOKED
  const partialBelow = evaluateProPositionAccounting({
    tranches,
    expectedPoolAddress: TEST_POOL_V0_PDA,
    expectedStakePda: stakePda,
    onChainAmountRaw: 1_240_000_000_000n,
    onChainLastStakeTimestamp: topUpTs,
    onChainLockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
    nowSec,
  });
  assert.equal(partialBelow.eligible, false);
  assert.equal(partialBelow.remainingQualifyingUsdMicros, 99_200_000n);

  // Full withdrawal -> PRO REVOKED
  const fullWithdrawn = evaluateProPositionAccounting({
    tranches,
    expectedPoolAddress: TEST_POOL_V0_PDA,
    expectedStakePda: stakePda,
    onChainAmountRaw: 0n,
    onChainLastStakeTimestamp: topUpTs,
    onChainLockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
    nowSec,
  });
  assert.equal(fullWithdrawn.eligible, false);
  assert.equal(PRO_STAKE_MIN_USD_MICROS, 100_000_000n);
});

test('SP-03 / SP-08: PDA closure revokes PRO and RPC outage resolves to UNKNOWN (access denied) across API/session/helpers', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const wallet = detPubkey('sp03-cross-surface-wallet');
  const stakePda = deriveStakePointStakePda(TEST_PROGRAM_ID, TEST_POOL_V0_PDA, wallet, 'v0');
  await createStakeIfAbsent({
    wallet_address: wallet,
    amount_raw: '1000000000000',
    tx_signature: makeCanonicalSignature('sp03-seed'),
    staked_at: new Date((nowSec - 100) * 1000).toISOString(),
    unlocks_at: new Date((nowSec + 60 * 86400 - 100) * 1000).toISOString(),
    token_mint: GENESIS_MINT,
    deposit_usd_micros: '100000000',
    pool_address: TEST_POOL_V0_PDA,
    stake_pda: stakePda,
    lockup_seconds: PRO_STAKE_MIN_LOCK_SECONDS.toString(),
    verification_commitment: 'finalized',
  });

  const fx = buildCanonicalStakePointFixture({ wallet, nowSec });

  // 1. Stake PDA closed (null) -> INELIGIBLE (revoked!)
  const closedRes = await verifyLiveOnChainStakePointPosition(
    { walletAddress: wallet, recordedStakes: (await loadDb()).stakes },
    {
      env: fx.env,
      allowTestProgramId: true,
      nowMs: () => nowSec * 1000,
      fetchProgramIntegrity: fx.deps.fetchProgramIntegrity,
      fetchPoolAccountInfo: fx.deps.fetchPoolAccountInfo,
      fetchStakeAccountInfo: async () => null,
    }
  );
  assert.equal(closedRes.status, 'INELIGIBLE');
  assert.equal(closedRes.eligible, false);

  // 2. RPC outage -> UNKNOWN -> access denied across resolveWalletEntitlement, /api/auth/session, /api/alphas, hasActiveStakePointEligibility
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('dexscreener.com')) {
      return new Response(
        JSON.stringify({
          pairs: [{ chainId: 'solana', priceUsd: '0.0001', liquidity: { usd: 500000 }, baseToken: { address: GENESIS_MINT } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error('Simulated Solana RPC outage');
  };

  await withEnv(
    {
      NODE_ENV: 'test',
      STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true',
      NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: TEST_PROGRAM_ID,
      NEXT_PUBLIC_STAKEPOINT_POOL_ID: TEST_POOL_V0_PDA,
      SESSION_SECRET: 'sp03-secret-000000000000000000000000',
    },
    async () => {
      try {
        const ent = await resolveWalletEntitlement(wallet);
        assert.equal(ent.tier, 'unknown');
        assert.equal(ent.permissions.canAccessProSignals, false);
        assert.equal(ent.permissions.canAccessTerminal, false);

        assert.equal(await hasActiveStakePointEligibility(wallet), false);

        const cookie = `${SESSION_COOKIE_NAME}=${signSession(wallet)}`;
        const sessRes = await sessionGet(
          new NextRequest('http://localhost/api/auth/session', { headers: { Cookie: cookie } })
        );
        const sessJson = await sessRes.json();
        assert.equal(sessJson.tier, 'unknown');
        assert.equal(sessJson.dashboardTier, 'guest');

        const alphaRes = await alphasGet(
          new NextRequest('http://localhost/api/alphas', { headers: { Cookie: cookie } })
        );
        assert.equal(alphaRes.status, 502);

        const stakeStatus = await getStakeStatusForWallet(wallet);
        assert.equal(stakeStatus.current_tier, 'unknown');
        assert.equal(stakeStatus.eligible_for_pro, false);
      } finally {
        globalThis.fetch = realFetch;
      }
    }
  )();
});

// ============================================================================
// SP-09: Closed ATA after full-balance deposit vs arbitrary missing ATA
// ============================================================================

test('SP-09: Closed source ATA accepted ONLY with verified full-balance closeAccount; arbitrary missing ATA rejected', async () => {
  const store = makeMemoryStakeStore();
  const nowSec = Math.floor(Date.now() / 1000);

  // Arbitrary missing post ATA without closeAccount -> REJECTED
  const fxMissing = buildCanonicalStakePointFixture({
    nowSec,
    preUserAmountRaw: '1000000000000',
    grossAmountRaw: '1000000000000',
    omitPostUserBalance: true,
    txSignature: makeCanonicalSignature('sp09-missing-ata'),
  });
  const resMissing = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxMissing.txSignature },
    { env: fxMissing.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fxMissing.deps }
  );
  assert.equal(resMissing.status, 'REJECTED');

  // Valid full-balance deposit + verified closeAccount -> VERIFIED
  const fxClosed = buildCanonicalStakePointFixture({
    nowSec,
    preUserAmountRaw: '1000000000000',
    grossAmountRaw: '1000000000000',
    omitPostUserBalance: true,
    extraTopInstructions: [
      {
        program: 'spl-token',
        programId: TOKEN_2022_PROGRAM_ID_STR,
        parsed: {
          type: 'closeAccount',
          info: {
            account: TEST_USER_ATA,
            destination: TEST_USER_WALLET,
            owner: TEST_USER_WALLET,
          },
        },
      },
    ],
    txSignature: makeCanonicalSignature('sp09-closed-ata-ok'),
  });
  const resClosed = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxClosed.txSignature },
    { env: fxClosed.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fxClosed.deps }
  );
  assert.equal(resClosed.status, 'VERIFIED');
  assert.equal(store.stakes.length, 1);
});

// Sanity: keep unused imports out of lint
test('SP-04 sanity: deriveStakePointProjectPda matches fixture PDA', () => {
  const derived = deriveStakePointProjectPda(TEST_PROGRAM_ID, GENESIS_MINT, TEST_POOL_NUMERIC_ID, 'v0');
  assert.equal(derived, TEST_POOL_V0_PDA);
  const enc = encodeStakePointProjectAccount({
    variant: 'v0',
    admin: TEST_ADMIN,
    tokenMint: GENESIS_MINT,
    poolId: TEST_POOL_NUMERIC_ID,
    stakingVault: TEST_VAULT_ATA,
    lockupSeconds: PRO_STAKE_MIN_LOCK_SECONDS,
  });
  assert.ok(enc.length > 280);
  const encStake = encodeStakePointStakeAccount({
    variant: 'v0',
    user: TEST_USER_WALLET,
    project: TEST_POOL_V0_PDA,
    amount: 1_000_000_000_000n,
    lastStakeTimestamp: 1_700_000_000n,
  });
  assert.ok(encStake.length >= 185);
});
