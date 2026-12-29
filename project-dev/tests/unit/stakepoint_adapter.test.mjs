import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { resolveStakePointConfig, STAKEPOINT_MAINNET_PROGRAM_ID } from '../../src/lib/stakepoint/config.ts';
import { findConfiguredPool, normalizePools } from '../../src/lib/stakepoint/fetchPools.ts';
import { signSession, SESSION_COOKIE_NAME } from '../../src/server/auth.ts';
import {
  getStakePointIntegrationStatus,
  verifyAndRecordStakePointPosition,
} from '../../src/server/stakepoint.ts';
import {
  deriveStakePointStakePda,
  PRO_STAKE_MIN_LOCK_SECONDS,
} from '../../src/server/stakepoint-idl.ts';
import { loadDb } from '../../src/server/db.ts';
import { GET as poolsGet } from '../../src/app/api/stakepoint/pools/route.ts';
import { POST as confirmPost } from '../../src/app/api/stake/confirm/route.ts';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';
import {
  buildCanonicalStakePointFixture,
  detPubkey,
  makeCanonicalSignature,
  makeMemoryStakeStore,
  TEST_GENESIS_MINT as GENESIS_MINT,
  TEST_POOL_V0_PDA,
  TEST_PROGRAM_ID,
  TEST_SECOND_WALLET,
  TEST_USER_WALLET,
  TEST_VAULT_ATA,
} from '../helpers/stakepoint-fixtures.mjs';

process.env.NEXT_PUBLIC_GENESIS_MINT = GENESIS_MINT;

const _TEST_DATA_DIR = useIsolatedDataDir('trench-sp-adapter-');
const WRONG_PROGRAM_ID = detPubkey('wrong-prog');
const WRONG_POOL_ID = detPubkey('wrong-pool');
const OTHER_VAULT_ATA = detPubkey('other-vault-ata');

function withEnv(vars, fn) {
  return async () => {
    const prev = {};
    for (const key of [
      'NODE_ENV',
      'STAKEPOINT_ALLOW_TEST_PROGRAM_ID',
      'NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID',
      'STAKEPOINT_PROGRAM_ID',
      'NEXT_PUBLIC_STAKEPOINT_POOL_ID',
      'STAKEPOINT_VAULT_ADDRESS',
      'NEXT_PUBLIC_STAKEPOINT_VAULT_ADDRESS',
      'SESSION_SECRET',
    ]) {
      prev[key] = process.env[key];
      if (key in vars) {
        if (vars[key] === undefined) delete process.env[key];
        else process.env[key] = vars[key];
      }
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

test('StakePoint Adapter: getStakePointIntegrationStatus reports BLOCKED when program ID is unconfigured', () => {
  const status = getStakePointIntegrationStatus({});
  assert.equal(status.status, 'BLOCKED');
  assert.equal(status.configured, false);
  assert.equal(status.programId, null);
  assert.equal(status.poolId, null);
  assert.ok(status.message.includes('not configured'));
});

test('StakePoint Adapter: Rejects signature with invalid format', async () => {
  const result = await verifyAndRecordStakePointPosition({
    walletAddress: TEST_USER_WALLET,
    txSignature: 'short-invalid-sig',
  });

  assert.equal(result.success, false);
  assert.equal(result.status, 'REJECTED');
  assert.ok(result.error?.includes('signature'));
});

test('StakePoint Adapter: Replay prevention rejects duplicate canonical transaction signature', async () => {
  const store = makeMemoryStakeStore();
  const fx = buildCanonicalStakePointFixture({ txSignature: makeCanonicalSignature('adapter-replay') });

  const first = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
    { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
  );
  assert.equal(first.status, 'VERIFIED');

  const second = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_SECOND_WALLET, txSignature: fx.txSignature },
    { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
  );

  assert.equal(second.success, false);
  assert.equal(second.status, 'REJECTED');
  assert.ok(second.error?.includes('already been registered'));
  assert.equal(store.stakes.length, 1);
});

test('Security [1/6]: Program ID or Pool ID missing produces BLOCKED without calling RPC or creating stake record', async () => {
  const store = makeMemoryStakeStore();
  let rpcCalled = false;

  const resNoProg = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: makeCanonicalSignature('missing_prog') },
    {
      env: { NEXT_PUBLIC_STAKEPOINT_POOL_ID: TEST_POOL_V0_PDA },
      loadDb: store.loadDb,
      createStakeIfAbsent: store.createStakeIfAbsent,
      fetchTransaction: async () => {
        rpcCalled = true;
        return null;
      },
    }
  );
  assert.equal(resNoProg.status, 'BLOCKED');

  const resNoPool = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: makeCanonicalSignature('missing_pool') },
    {
      env: { NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: STAKEPOINT_MAINNET_PROGRAM_ID },
      loadDb: store.loadDb,
      createStakeIfAbsent: store.createStakeIfAbsent,
      fetchTransaction: async () => {
        rpcCalled = true;
        return null;
      },
    }
  );
  assert.equal(resNoPool.status, 'BLOCKED');
  assert.equal(rpcCalled, false);
  assert.equal(store.stakes.length, 0);
});

test(
  'Security [2/6]: Both IDs missing produces BLOCKED on /api/stakepoint/pools and 503 on /api/stake/confirm',
  withEnv(
    {
      NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: undefined,
      STAKEPOINT_PROGRAM_ID: undefined,
      NEXT_PUBLIC_STAKEPOINT_POOL_ID: undefined,
      SESSION_SECRET: 'test-session-secret-0000000000000000',
    },
    async () => {
      const dbBefore = await loadDb();
      const missingSig = makeCanonicalSignature('both_missing_route');

      const poolsRes = await poolsGet();
      assert.equal(poolsRes.status, 200);
      const poolsJson = await poolsRes.json();
      assert.equal(poolsJson.status, 'BLOCKED');
      assert.equal(poolsJson.configured, false);
      assert.deepEqual(poolsJson.pools, []);

      const cookie = `${SESSION_COOKIE_NAME}=${signSession(TEST_USER_WALLET)}`;
      const confirmRes = await confirmPost(
        new NextRequest('http://localhost:3000/api/stake/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ tx_signature: missingSig }),
        })
      );
      assert.equal(confirmRes.status, 503);
      assert.equal((await confirmRes.json()).status, 'BLOCKED');

      const dbAfter = await loadDb();
      assert.equal(dbAfter.stakes.length, dbBefore.stakes.length);
    }
  )
);

test('Security [3/6]: Wrong program ID, uninvoked program, wrong pool owner, or non-base58 slug fail closed', async () => {
  const store = makeMemoryStakeStore();

  const fxWrongProg = buildCanonicalStakePointFixture({
    txSignature: makeCanonicalSignature('wrong_prog_1'),
    instructionProgramId: WRONG_PROGRAM_ID,
  });
  const r1 = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxWrongProg.txSignature },
    { env: fxWrongProg.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fxWrongProg.deps }
  );
  assert.equal(r1.status, 'REJECTED');

  const fxBadOwner = buildCanonicalStakePointFixture({
    txSignature: makeCanonicalSignature('bad_pool_owner'),
    poolAccountOwner: WRONG_PROGRAM_ID,
  });
  const r2 = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxBadOwner.txSignature },
    { env: fxBadOwner.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fxBadOwner.deps }
  );
  assert.equal(r2.status, 'REJECTED');

  assert.equal(
    resolveStakePointConfig({
      NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: STAKEPOINT_MAINNET_PROGRAM_ID,
      NEXT_PUBLIC_STAKEPOINT_POOL_ID: 'invalid-pool-slug',
    }).status,
    'BLOCKED'
  );
  assert.equal(store.stakes.length, 0);
});

test('Security [4/6]: Valid canonical v0 & v1 pools verify cleanly and findConfiguredPool enforces mint + HTTPS origin', async () => {
  const store = makeMemoryStakeStore();
  for (const variant of ['v0', 'v1']) {
    const fx = buildCanonicalStakePointFixture({
      variant,
      lockDays: variant === 'v1' ? 90 : 60,
      txSignature: makeCanonicalSignature(`valid_${variant}`),
    });
    const res = await verifyAndRecordStakePointPosition(
      { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
      { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
    );
    assert.equal(res.status, 'VERIFIED', `Expected VERIFIED for ${variant}: ${res.error}`);
    assert.equal(res.details?.commitment, 'finalized');
    assert.equal(res.details?.lockDays, variant === 'v1' ? 90 : 60);
    assert.equal(res.details?.stakePda, deriveStakePointStakePda(fx.programId, fx.poolPda, TEST_USER_WALLET, variant));
  }

  // Vault pin mismatch rejected
  const fxMismatchVault = buildCanonicalStakePointFixture({
    vaultEnvPin: OTHER_VAULT_ATA,
    txSignature: makeCanonicalSignature('vault_pin_mismatch'),
  });
  const resMismatch = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxMismatchVault.txSignature },
    { env: fxMismatchVault.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fxMismatchVault.deps }
  );
  assert.equal(resMismatch.status, 'REJECTED');

  // normalizePools & findConfiguredPool
  const normalized = normalizePools([
    {
      id: 'missing-mint',
      poolId: TEST_POOL_V0_PDA,
      poolAddress: TEST_POOL_V0_PDA,
      poolUrl: 'https://evil.example/phish',
      apr: 99,
    },
    {
      id: TEST_POOL_V0_PDA,
      poolId: TEST_POOL_V0_PDA,
      poolAddress: TEST_POOL_V0_PDA,
      tokenMint: GENESIS_MINT,
      poolUrl: 'https://stakepoint.app/pool/verified',
      apr: 25,
    },
  ]);
  assert.equal(normalized[0].poolUrl, 'https://stakepoint.app/pool/missing-mint');
  assert.equal(
    findConfiguredPool(normalized, TEST_POOL_V0_PDA, GENESIS_MINT)?.poolUrl,
    'https://stakepoint.app/pool/verified'
  );
  assert.equal(findConfiguredPool([normalized[0]], TEST_POOL_V0_PDA, GENESIS_MINT), null);
});

test(
  'Security [5/6]: /api/stakepoint/pools filters strictly to configured pool',
  withEnv(
    {
      NODE_ENV: 'test',
      NEXT_PUBLIC_GENESIS_MINT: GENESIS_MINT,
      STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true',
      NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: TEST_PROGRAM_ID,
      NEXT_PUBLIC_STAKEPOINT_POOL_ID: TEST_POOL_V0_PDA,
    },
    async () => {
      const realFetch = globalThis.fetch;
      globalThis.fetch = async (url) => {
        if (String(url).includes('stakepoint.app/api/pools/by-token')) {
          return new Response(
            JSON.stringify([
              { id: TEST_POOL_V0_PDA, poolId: TEST_POOL_V0_PDA, poolAddress: TEST_POOL_V0_PDA, apr: 25, status: 'Active', tokenMint: GENESIS_MINT },
              { id: WRONG_POOL_ID, poolId: WRONG_POOL_ID, poolAddress: WRONG_POOL_ID, apr: 99, status: 'Active', tokenMint: GENESIS_MINT },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return realFetch(url);
      };
      try {
        const res = await poolsGet();
        assert.equal(res.status, 200);
        const json = await res.json();
        assert.equal(json.status, 'ACTIVE');
        assert.equal(json.pools.length, 1);
        assert.equal(json.pools[0].poolId, TEST_POOL_V0_PDA);
      } finally {
        globalThis.fetch = realFetch;
      }
    }
  )
);

test('Security [6/6]: Corrupted/missing Pool & Stake accounts, RPC throw lock release, and expired lock rejected', async () => {
  const store = makeMemoryStakeStore();
  const nowSec = Math.floor(Date.now() / 1000);
  const badCases = [
    { label: 'nullPool', opts: { nullPoolAccount: true } },
    { label: 'corruptPool', opts: { rawPoolData: new Uint8Array(300).fill(9) } },
    { label: 'uninitPool', opts: { poolInitialized: false } },
    { label: 'wrongPoolMint', opts: { poolMint: TEST_SECOND_WALLET } },
    { label: 'nullStake', opts: { nullStakeAccount: true } },
    { label: 'corruptStake', opts: { rawStakeData: new Uint8Array(190).fill(7) } },
    { label: 'wrongStakeOwner', opts: { stakeAccountOwner: WRONG_PROGRAM_ID } },
    { label: 'wrongStakeUser', opts: { stakeOwner: TEST_SECOND_WALLET } },
    { label: 'wrongWithdrawalWallet', opts: { stakeWithdrawalWallet: TEST_SECOND_WALLET } },
    { label: 'zeroStakeBalance', opts: { stakeAccountAmount: 0n } },
    { label: 'expiredLock', opts: { blockTime: nowSec - 61 * 86400, lastStakeTimestamp: nowSec - 61 * 86400 } },
    { label: 'wrongMintDecimals', opts: { mintDecimals: 9 } },
    { label: 'wrongMintProgram', opts: { mintOwnerProgram: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' } },
  ];
  for (const c of badCases) {
    const fx = buildCanonicalStakePointFixture({
      nowSec,
      txSignature: makeCanonicalSignature(`sec6_${c.label}`),
      ...c.opts,
    });
    const res = await verifyAndRecordStakePointPosition(
      { walletAddress: TEST_USER_WALLET, txSignature: fx.txSignature },
      { env: fx.env, loadDb: store.loadDb, createStakeIfAbsent: store.createStakeIfAbsent, ...fx.deps }
    );
    assert.equal(res.status, 'REJECTED', `Expected REJECTED for ${c.label}`);
  }

  // KV lock released cleanly on RPC exception
  const lockCalls = [];
  const unlockCalls = [];
  const fxThrow = buildCanonicalStakePointFixture({
    txSignature: makeCanonicalSignature('rpc_throw_unlock'),
  });
  const throwRes = await verifyAndRecordStakePointPosition(
    { walletAddress: TEST_USER_WALLET, txSignature: fxThrow.txSignature },
    {
      env: fxThrow.env,
      loadDb: store.loadDb,
      createStakeIfAbsent: store.createStakeIfAbsent,
      kvConfigured: true,
      kvLock: async (k, w) => {
        lockCalls.push([k, w]);
        return true;
      },
      kvUnlock: async (k, w) => {
        unlockCalls.push([k, w]);
        return true;
      },
      ...fxThrow.deps,
      fetchTransaction: async () => {
        throw new Error('Simulated Solana RPC timeout');
      },
    }
  );
  assert.equal(throwRes.status, 'REJECTED');
  assert.equal(lockCalls.length, 1);
  assert.deepEqual(unlockCalls, lockCalls);
  assert.ok(PRO_STAKE_MIN_LOCK_SECONDS === 5_184_000n);
  assert.ok(TEST_VAULT_ATA.length > 0);
});
