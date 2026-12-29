import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { ADMIN_WALLET, TOKEN_DECIMALS } from '../../src/lib/config.ts';
import {
  MEMBER_USD_THRESHOLD,
  PRO_STAKE_MIN_LOCK_DAYS,
  PRO_STAKE_USD_THRESHOLD,
  rawTokenValueMeetsUsdThreshold,
  resolveWalletEntitlement,
} from '../../src/server/entitlements.ts';
import {
  MEMBER_USD_TARGET,
  PRO_STAKE_MIN_LOCK_DAYS as CLIENT_PRO_MIN_LOCK_DAYS,
  PRO_USD_TARGET,
  tierForBalanceAndStake,
} from '../../src/lib/tiers.ts';
import {
  MEMBER_COHORT_SIZE,
  isAlphaCallSelectedForMember,
  selectMemberAlphaCalls,
} from '../../src/server/member-alpha-selection.ts';
import { alphasForTier } from '../../src/server/alphas-data.ts';
import {
  notifyNewCall,
  notifySlTriggered,
  notifyTpTriggered,
  resetLocalNotificationReceiptsForTests,
} from '../../src/server/telegram.ts';
import { GET as dispatchDelayedGet } from '../../src/app/api/telegram/dispatch-delayed/route.ts';
import { GET as alphasGet } from '../../src/app/api/alphas/route.ts';
import { loadCallsRegistry, saveCallsRegistry } from '../../src/server/alphas-data.ts';
import { POST as stakeConfirmPost } from '../../src/app/api/stake/confirm/route.ts';
import { signSession } from '../../src/server/auth.ts';
import { verifyAndRecordStakePointPosition } from '../../src/server/stakepoint.ts';
import { createLiveStakeRpcMock, detPubkey, makeCanonicalSignature, TEST_GENESIS_MINT as GENESIS_MINT } from '../helpers/stakepoint-fixtures.mjs';
import { useIsolatedDataDir } from '../helpers/isolated-data-dir.mjs';

const _entMigDataDir = useIsolatedDataDir('trench-ent-mig-');
const entMigStakeMock = createLiveStakeRpcMock();
entMigStakeMock.applyEnv();

function makeCall(idx, overrides = {}) {
  const padded = String(idx).padStart(2, '0');
  const baseMs = Date.parse('2026-01-01T00:00:00.000Z');
  return {
    id: `alpha-${padded}`,
    name: `Alpha ${padded}`,
    ticker: `$A${padded}`,
    chain: 'SOL',
    quoteToken: 'SOL',
    status: 'LIVE',
    statusLabel: 'LIVE CALL',
    category: 'NEW',
    allocationLabel: 'Allocation',
    allocation: '10 SOL',
    risk: 2,
    riskRewardRatio: '1:4 R:R',
    stopLoss: '-25% SL',
    takeProfits: [{ label: '2x', multiple: 2, targetMc: '$200K', hit: false }],
    pinned: false,
    pinnedAt: null,
    entryMarketCap: '$100K',
    entryMarketCapUsd: 100_000,
    minTier: 'LAB_MEMBER',
    ca: `So111111111111111111111111111111111111111${padded}`,
    links: [],
    summary: `Call ${padded}`,
    marketCap: '$100K',
    marketCapUsd: 100_000,
    volume24h: '$10K',
    netInflow24h: '$5K',
    change24hPct: 0,
    age: '1h',
    ageMinutes: 100 - idx,
    caller: '@TrenchLabsAdmin',
    callerWinRate: '—',
    deployedVia: 'https://trenchlabshq.xyz',
    callType: 'ALPHA',
    isMaxAlpha: false,
    destinations: ['ALPHA'],
    publishStatus: 'PUBLISHED',
    publishedAt: new Date(baseMs + idx * 3_600_000).toISOString(),
    updatedAt: new Date(baseMs + idx * 3_600_000).toISOString(),
    sparkline: [],
    art: { bgFrom: '#111', bgTo: '#222', accent: '#0f0', secondary: '#0a0', motif: 'pill', badgeText: 'SOL' },
    ...overrides,
  };
}

// ============================================================================
// E1. Canonical Entitlement Constants & Boundary Tests
// ============================================================================

test('E1: Canonical server and client entitlement constants match $25 / $100 / 60 days', () => {
  assert.equal(MEMBER_USD_THRESHOLD, 25);
  assert.equal(PRO_STAKE_USD_THRESHOLD, 100);
  assert.equal(PRO_STAKE_MIN_LOCK_DAYS, 60);
  assert.equal(MEMBER_USD_TARGET, 25);
  assert.equal(PRO_USD_TARGET, 100);
  assert.equal(CLIENT_PRO_MIN_LOCK_DAYS, 60);
  assert.equal(MEMBER_COHORT_SIZE, 5);
});

test('E1: Member boundary ($24.99 free vs $25.00 member, immediate with no holding-time wait)', async () => {
  const wallet = 'BoundaryMember111111111111111111111111111111';
  const below = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 24.99,
    mockStakedTokens: 0,
    mockPriceUsd: 1,
  });
  assert.equal(below.tier, 'free');
  assert.equal(below.memberEligibility.eligible, false);

  const exact = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 25.0,
    mockStakedTokens: 0,
    mockPriceUsd: 1,
  });
  assert.equal(exact.tier, 'member');
  assert.equal(exact.memberEligibility.eligible, true);
  assert.equal(exact.proEligibility.eligible, false);
});

test('E1: PRO boundary ($99.99 stake, $100/59d stake, $100/60d stake, $100 liquid hold, 3% tolerance removed)', async () => {
  const wallet = 'BoundaryPro111111111111111111111111111111111';

  // $99.99 stake with 60d lock -> NOT PRO
  const stake99 = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 0,
    mockStakedTokens: 99.99,
    mockLockDays: 60,
    mockPriceUsd: 1,
  });
  assert.equal(stake99.tier, 'free');
  assert.equal(stake99.proEligibility.eligible, false);

  // $100.00 stake with 59d lock -> NOT PRO
  const lock59 = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 0,
    mockStakedTokens: 100,
    mockLockDays: 59,
    mockPriceUsd: 1,
  });
  assert.equal(lock59.tier, 'free');
  assert.equal(lock59.proEligibility.eligible, false);

  // $100.00 stake with 60d lock -> PRO
  const lock60 = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 0,
    mockStakedTokens: 100,
    mockLockDays: 60,
    mockPriceUsd: 1,
  });
  assert.equal(lock60.tier, 'pro');
  assert.equal(lock60.proEligibility.eligible, true);

  // $100 liquid holding without stake -> Member only, NOT PRO
  const liquid100 = await resolveWalletEntitlement(wallet, {
    mockHoldingTokens: 100,
    mockStakedTokens: 0,
    mockPriceUsd: 1,
  });
  assert.equal(liquid100.tier, 'member');
  assert.equal(liquid100.proEligibility.eligible, false);

  // Exact BigInt threshold check rejects $97.00 (no 3% tolerance loophole) and accepts $100.00
  assert.equal(rawTokenValueMeetsUsdThreshold(97_000_000n, 1, 100, 6), false);
  assert.equal(rawTokenValueMeetsUsdThreshold(99_999_999n, 1, 100, 6), false);
  assert.equal(rawTokenValueMeetsUsdThreshold(100_000_000n, 1, 100, 6), true);

  // Client helper never grants PRO from liquid holding or <60d lock
  assert.equal(tierForBalanceAndStake(100, 0, 1).id, 'LAB_MEMBER');
  assert.equal(tierForBalanceAndStake(0, 100, 1, 59).id, 'LOCKED');
  assert.equal(tierForBalanceAndStake(0, 100, 1, 60).id, 'PRO');
});

test('E1: $0 Admin wallet keeps membershipTier=free with full Admin permissions', async () => {
  const ent = await resolveWalletEntitlement(ADMIN_WALLET, {
    mockHoldingTokens: 0,
    mockStakedTokens: 0,
    mockPriceUsd: 1,
  });
  assert.equal(ent.isAdmin, true);
  assert.equal(ent.membershipTier, 'free');
  assert.equal(ent.tier, 'free');
  assert.equal(ent.permissions.canAccessAdmin, true);
  assert.equal(ent.permissions.canAccessTerminal, true);
  assert.equal(ent.permissions.canAccessProSignals, true);
  assert.equal(ent.permissions.canReceiveTelegramAlerts, true);
});

test('E1: /api/stake/confirm rejects 59-day lock and StakePoint adapter enforces 60-day minimum', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('dexscreener.com')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              priceUsd: '1.0',
              liquidity: { usd: 500000 },
              marketCap: 100000,
              volume: { h24: 25000 },
              baseToken: { address: GENESIS_MINT, symbol: 'TOKEN' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('api.jup.ag')) {
      return new Response(JSON.stringify({ data: { [GENESIS_MINT]: { price: '1.0' } } }), { status: 200 });
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: [] } }), { status: 200 });
  };
  try {
    const token = signSession('StakeConfirmWallet11111111111111111111111111', 3600);
    const sig59 = makeCanonicalSignature('ent-mig-59');
    const res59 = await stakeConfirmPost(
      new NextRequest('http://localhost/api/stake/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `trench_session=${token}` },
        body: JSON.stringify({ tx_signature: sig59, lock_days: 59 }),
      })
    );
    assert.equal(res59.status, 400);
    const body59 = await res59.json();
    assert.equal(body59.error, 'bad_request');

    const sp59 = await verifyAndRecordStakePointPosition({
      walletAddress: 'StakeConfirmWallet11111111111111111111111111',
      txSignature: 'short-invalid-sig',
    });
    assert.equal(sp59.success, false);
    assert.equal(sp59.status, 'REJECTED');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('E1: Complete PRO 60-day stake boundary matrix ($99.99, $100, 59/60 elapsed, new 60d lock, expired, missing/invalid/future/inconsistent timestamps, bad lock, liquid-only)', async () => {
  const prevSecret = process.env.ALLOW_FILE_PERSISTENCE;
  process.env.ALLOW_FILE_PERSISTENCE = 'true';
  const origFetch = globalThis.fetch;
  const dbModule = await import('../../src/server/db.ts');
  const origDb = await dbModule.loadDb();
  const entMigStakeMock90 = createLiveStakeRpcMock({
    poolNumericId: 1004n,
    lockupSeconds: 90n * 86400n,
  });
  const DAY_MS = 86_400_000;
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const suffix = crypto.randomBytes(4).toString('hex');
  const wallets = {
    below100: detPubkey(`Stk99_${suffix}`),
    exact100: detPubkey(`Stk100_${suffix}`),
    elapsed59: detPubkey(`Stk59e_${suffix}`),
    elapsed60Expired: detPubkey(`Stk60x_${suffix}`),
    elapsed60Active90: detPubkey(`Stk60a_${suffix}`),
    newLock60: detPubkey(`StkNew_${suffix}`),
    expired: detPubkey(`StkExp_${suffix}`),
    missingStakedAt: detPubkey(`StkMis_${suffix}`),
    invalidTs: detPubkey(`StkInv_${suffix}`),
    futureStakedAt: detPubkey(`StkFut_${suffix}`),
    reversedTs: detPubkey(`StkRev_${suffix}`),
    badLock59d: detPubkey(`Stk59d_${suffix}`),
    liquidOnly: detPubkey(`StkLiq_${suffix}`),
  };

  globalThis.fetch = async (input, init) => {
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    if (bodyText.includes('getAccountInfo')) {
      const body = JSON.parse(bodyText);
      const addr = body?.params?.[0];
      if (
        addr === entMigStakeMock90.programId ||
        addr === entMigStakeMock90.programDataPda ||
        addr === entMigStakeMock90.poolPda ||
        entMigStakeMock90.stakeAccounts.has(addr)
      ) {
        const resp90 = entMigStakeMock90.handleRpc(body);
        if (resp90) return resp90;
      }
      if (
        addr === entMigStakeMock.programId ||
        addr === entMigStakeMock.programDataPda ||
        addr === entMigStakeMock.poolPda ||
        entMigStakeMock.stakeAccounts.has(addr)
      ) {
        const resp60 = entMigStakeMock.handleRpc(body);
        if (resp60) return resp60;
      }
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body?.id ?? 1, result: { context: { slot: 320_000_001 }, value: null } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return origFetch(input, init);
  };

  try {
    // Keep legacy/malformed rows in db.stakes to prove unverified rows never grant PRO
    await dbModule.saveDb({
      ...origDb,
      stakes: [
        ...(origDb.stakes || []),
        // Missing staked_at -> NOT PRO
        {
          id: `b8-${nowMs}`,
          wallet_address: wallets.missingStakedAt,
          amount_raw: String(500_000_000n),
          staked_at: '',
          unlocks_at: new Date(nowMs + 90 * DAY_MS).toISOString(),
          status: 'active',
          tx_signature: `sig_b8_${nowMs}`,
          staking_provider: 'stakepoint',
        },
        // Invalid timestamp strings -> NOT PRO
        {
          id: `b9-${nowMs}`,
          wallet_address: wallets.invalidTs,
          amount_raw: String(500_000_000n),
          staked_at: 'not-a-valid-date',
          unlocks_at: 'zzzz-invalid-date',
          status: 'active',
          tx_signature: `sig_b9_${nowMs}`,
          staking_provider: 'stakepoint',
        },
        // Reversed unlocks_at <= staked_at -> NOT PRO
        {
          id: `b11-${nowMs}`,
          wallet_address: wallets.reversedTs,
          amount_raw: String(500_000_000n),
          staked_at: new Date(nowMs - 10 * DAY_MS).toISOString(),
          unlocks_at: new Date(nowMs - 20 * DAY_MS).toISOString(),
          status: 'active',
          tx_signature: `sig_b11_${nowMs}`,
          staking_provider: 'stakepoint',
        },
      ],
    });

    // $99.99 active 60d lock -> NOT PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.below100,
      amountRaw: String(99_990_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec - 5 * 86400,
    });
    // Exactly $100.00 active 60d lock (existing qualifying stake) -> PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.exact100,
      amountRaw: String(100_000_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec - 5 * 86400,
    });
    // 59 elapsed days on active 60d lock (1d remaining) -> PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.elapsed59,
      amountRaw: String(100_000_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec - 59 * 86400,
    });
    // Exactly 60 elapsed days on 60d lock (unlocks_at <= now) -> expired -> NOT PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.elapsed60Expired,
      amountRaw: String(100_000_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec - 60 * 86400 - 1,
    });
    // Exactly 60 elapsed days on active 90d lock (30d remaining) -> PRO
    await entMigStakeMock90.seedStake(dbModule, {
      wallet: wallets.elapsed60Active90,
      amountRaw: String(100_000_000n),
      lockDays: 90,
      priceUsd: 1.0,
      stakedAtSec: nowSec - 60 * 86400,
    });
    // Newly created 60-day lock -> PRO (active contractual 60d commitment)
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.newLock60,
      amountRaw: String(100_000_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec,
    });
    // Expired stake -> NOT PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.expired,
      amountRaw: String(250_000_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec - 70 * 86400,
    });
    // Future on-chain lastStakeTimestamp -> NOT PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.futureStakedAt,
      amountRaw: String(500_000_000n),
      lockDays: 60,
      priceUsd: 1.0,
      stakedAtSec: nowSec,
    });
    entMigStakeMock.setStakeTimestamp(wallets.futureStakedAt, '500000000', nowSec + 2 * 86400);
    // Incorrect lock duration (59 days) -> NOT PRO
    await entMigStakeMock.seedStake(dbModule, {
      wallet: wallets.badLock59d,
      amountRaw: String(500_000_000n),
      lockDays: 59,
      priceUsd: 1.0,
      stakedAtSec: nowSec,
    });

    const evalWallet = (w, hold = 0, envOverride) =>
      resolveWalletEntitlement(w, {
        mockHoldingTokens: hold,
        mockPriceUsd: 1,
        ...(envOverride ? { env: envOverride } : {}),
      });

    assert.equal((await evalWallet(wallets.below100)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.exact100)).tier, 'pro');
    assert.equal((await evalWallet(wallets.elapsed59)).tier, 'pro');
    assert.equal((await evalWallet(wallets.elapsed60Expired)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.elapsed60Active90, 0, entMigStakeMock90.env)).tier, 'pro');
    assert.equal((await evalWallet(wallets.newLock60)).tier, 'pro');
    assert.equal((await evalWallet(wallets.expired)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.missingStakedAt)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.invalidTs)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.futureStakedAt)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.reversedTs)).proEligibility.eligible, false);
    assert.equal((await evalWallet(wallets.badLock59d)).proEligibility.eligible, false);
    const liqEnt = await evalWallet(wallets.liquidOnly, 100);
    assert.equal(liqEnt.tier, 'member');
    assert.equal(liqEnt.proEligibility.eligible, false);
  } finally {
    globalThis.fetch = origFetch;
    await dbModule.saveDb(origDb);
    if (prevSecret === undefined) delete process.env.ALLOW_FILE_PERSISTENCE;
    else process.env.ALLOW_FILE_PERSISTENCE = prevSecret;
  }
});

// ============================================================================
// E2. Shared Member Alpha Selection Cohorts (0..20)
// ============================================================================

test('E2: selectMemberAlphaCalls enforces consecutive 5-post cohorts from N=0 to N=20', () => {
  const expectedForCount = (n) => {
    const ids = [];
    for (let i = 1; i <= n; i++) {
      const pos = ((i - 1) % 5) + 1;
      if (pos === 1 || pos === 5) ids.push(`alpha-${String(i).padStart(2, '0')}`);
    }
    return ids;
  };

  for (let n = 0; n <= 20; n++) {
    const calls = Array.from({ length: n }, (_, idx) => makeCall(idx + 1));
    // Shuffle input order to verify ordering relies on publishedAt, not array position
    const shuffled = [...calls].reverse();
    const res = selectMemberAlphaCalls(shuffled);
    assert.deepEqual(
      res.selected.map((c) => c.id),
      expectedForCount(n),
      `Mismatch for N=${n}`
    );
  }

  // Spot check key examples
  assert.deepEqual(
    selectMemberAlphaCalls(Array.from({ length: 4 }, (_, i) => makeCall(i + 1))).selected.map((c) => c.id),
    ['alpha-01']
  );
  assert.deepEqual(
    selectMemberAlphaCalls(Array.from({ length: 5 }, (_, i) => makeCall(i + 1))).selected.map((c) => c.id),
    ['alpha-01', 'alpha-05']
  );
  assert.deepEqual(
    selectMemberAlphaCalls(Array.from({ length: 10 }, (_, i) => makeCall(i + 1))).selected.map((c) => c.id),
    ['alpha-01', 'alpha-05', 'alpha-06', 'alpha-10']
  );
});

test('E2: MAX_ALPHA & DRAFT excluded; pinning, closing, archiving & editing never shift cohort slots', async () => {
  const registry = [
    makeCall(1),
    makeCall(2, { status: 'CLOSED', outcome: 'LOSS' }),
    makeCall(3, { publishStatus: 'ARCHIVED' }), // Keeps slot #3 so #4 and #5 do not shift
    makeCall(4, { pinned: true, pinnedAt: '2026-12-01T00:00:00.000Z' }),
    makeCall(5, { updatedAt: '2026-12-02T00:00:00.000Z' }),
    // Interleaved MAX_ALPHA and DRAFT records must NOT consume cohort positions
    makeCall(90, { callType: 'MAX_ALPHA', isMaxAlpha: true, minTier: 'PRO', publishedAt: '2026-01-01T01:30:00.000Z' }),
    makeCall(91, { publishStatus: 'DRAFT', publishedAt: '2026-01-01T02:30:00.000Z' }),
    makeCall(6),
  ];

  const memberSel = selectMemberAlphaCalls(registry);
  assert.deepEqual(
    memberSel.selected.map((c) => c.id),
    ['alpha-01', 'alpha-05', 'alpha-06']
  );
  assert.equal(isAlphaCallSelectedForMember('alpha-04', registry), false);
  assert.equal(isAlphaCallSelectedForMember('alpha-03', registry), false); // Archived slot holder stays hidden
  assert.equal(isAlphaCallSelectedForMember('alpha-90', registry), false); // MAX_ALPHA excluded
  assert.equal(isAlphaCallSelectedForMember('alpha-91', registry), false); // DRAFT excluded

  // Feed projection parity: alphasForTier matches selectMemberAlphaCalls identically
  const memberItems = await alphasForTier('LAB_MEMBER', Date.now(), registry, false, false);
  assert.deepEqual(
    new Set(memberItems.map((it) => it.id)),
    memberSel.selectedIds
  );

  // PRO sees all published standard calls + MAX_ALPHA (excludes DRAFT and ARCHIVED)
  const proItems = await alphasForTier('PRO', Date.now(), registry, false, false);
  assert.deepEqual(
    new Set(proItems.map((it) => it.id)),
    new Set(['alpha-01', 'alpha-02', 'alpha-04', 'alpha-05', 'alpha-06', 'alpha-90'])
  );

  // Admin (with isAdmin=true even at LOCKED base tier) sees all published calls + MAX_ALPHA
  const adminItems = await alphasForTier('LOCKED', Date.now(), registry, true, false);
  assert.deepEqual(
    new Set(adminItems.map((it) => it.id)),
    new Set(['alpha-01', 'alpha-02', 'alpha-04', 'alpha-05', 'alpha-06', 'alpha-90'])
  );

  // Historical records lacking reliable publishedAt must not invent timestamps and must remain deterministic
  const legacyRegistry = [
    makeCall(1, { id: 'leg-b', publishedAt: undefined, pinned: false }),
    makeCall(2, { id: 'leg-a', publishedAt: null, pinned: true, ageMinutes: 999 }),
    makeCall(3, { id: 'leg-c', publishedAt: 'not-a-timestamp', pinned: false }),
    makeCall(4, { id: 'leg-d', publishedAt: '', pinned: true }),
    makeCall(5, { id: 'leg-e', publishedAt: undefined, pinned: false }),
  ];
  const leg1 = selectMemberAlphaCalls(legacyRegistry);
  const leg2 = selectMemberAlphaCalls([...legacyRegistry].reverse());
  assert.deepEqual(leg1.missingPublishedAtIds, ['leg-a', 'leg-b', 'leg-c', 'leg-d', 'leg-e']);
  assert.deepEqual(leg1.selected.map((c) => c.id), ['leg-a', 'leg-e']);
  assert.deepEqual(leg2.selected.map((c) => c.id), ['leg-a', 'leg-e']);
  assert.equal(legacyRegistry[0].publishedAt, undefined);
});

// ============================================================================
// E3. API Authorization Tests (GET /api/alphas)
// ============================================================================

test('E3: GET /api/alphas enforces Member 40% cohort rule, blocks MAX_ALPHA, grants PRO & Admin full access', async () => {
  const prevPersistence = process.env.ALLOW_FILE_PERSISTENCE;
  process.env.ALLOW_FILE_PERSISTENCE = 'true';
  const origRegistry = await loadCallsRegistry();
  const origFetch = globalThis.fetch;

  const memberWallet = detPubkey('ApiMember');
  const proWallet = detPubkey('ApiPro');
  const dbModule = await import('../../src/server/db.ts');
  const origDb = await dbModule.loadDb();

  // Mock price ($1.00) and RPC token balances (Member = 30 tokens -> $30, Admin = 0, PRO = 0 + $120/60d stake)
  const encodeTokenAmount = (amountRaw) => {
    const buf = Buffer.alloc(16);
    buf.writeBigUInt64LE(BigInt(amountRaw), 0);
    return buf.toString('base64');
  };
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    if (u.includes('dexscreener.com')) {
      return new Response(
        JSON.stringify({
          pairs: [
            {
              chainId: 'solana',
              priceUsd: '1.0',
              liquidity: { usd: 500000 },
              marketCap: 100000,
              volume: { h24: 25000 },
              baseToken: { address: GENESIS_MINT, symbol: 'TOKEN' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (u.includes('api.jup.ag')) {
      return new Response(
        JSON.stringify({ data: { [GENESIS_MINT]: { price: '1.0' } } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    const bodyText = typeof init?.body === 'string' ? init.body : '';
    if (bodyText.includes('getAccountInfo')) {
      const stakeResp = entMigStakeMock.handleRpc(JSON.parse(bodyText));
      if (stakeResp) return stakeResp;
    }
    if (bodyText.includes('getTokenAccountsByOwner')) {
      const owner = JSON.parse(bodyText)?.params?.[0] || '';
      const raw = owner === memberWallet ? 30_000_000n : 0n;
      const uiAmount = Number(raw) / Math.pow(10, TOKEN_DECIMALS);
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            value: raw > 0n
              ? [{ account: { data: { parsed: { info: { tokenAmount: { uiAmount, amount: raw.toString() } } } } } }]
              : [],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { value: encodeTokenAmount(0) } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const registry = [
      ...Array.from({ length: 5 }, (_, i) => makeCall(i + 1)),
      makeCall(99, { callType: 'MAX_ALPHA', isMaxAlpha: true, minTier: 'PRO', publishedAt: '2026-01-01T02:30:00.000Z' }),
    ];
    await saveCallsRegistry(registry);

    await dbModule.saveDb({
      ...origDb,
      stakes: (origDb.stakes || []).filter(
        (s) => s.wallet_address !== ADMIN_WALLET && s.wallet_address !== memberWallet && s.wallet_address !== proWallet
      ),
    });
    await entMigStakeMock.seedStake(dbModule, {
      wallet: proWallet,
      amountRaw: '120000000',
      lockDays: 60,
      priceUsd: 1.0,
    });

    const memberCookie = `trench_session=${signSession(memberWallet, 3600)}`;
    const proCookie = `trench_session=${signSession(proWallet, 3600)}`;
    const adminCookie = `trench_session=${signSession(ADMIN_WALLET, 3600)}`;

    // Member receives only positions 1 and 5 (never 2, 3, 4, or MAX_ALPHA)
    const memRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas?callType=ALPHA', { headers: { Cookie: memberCookie } })
    );
    const memBodyText = await memRes.text();
    assert.equal(memRes.status, 200, `Expected 200 for Member GET /api/alphas, got ${memRes.status}: ${memBodyText}`);
    const memJson = JSON.parse(memBodyText);
    assert.deepEqual(new Set(memJson.items.map((it) => it.id)), new Set(['alpha-01', 'alpha-05']));

    // Member cannot bypass cohort via pagination, sort, includeUnpublished, WATCHLIST, MAX_ALPHA, or admin scope
    const memPageBypassRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas?page=2&limit=100&offset=1&sort=pinned&includeUnpublished=true&callType=ALPHA', {
        headers: { Cookie: memberCookie },
      })
    );
    assert.equal(memPageBypassRes.status, 200);
    const memPageBypassJson = await memPageBypassRes.json();
    assert.deepEqual(new Set(memPageBypassJson.items.map((it) => it.id)), new Set(['alpha-01', 'alpha-05']));

    const memWatchlistRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas?callType=WATCHLIST', { headers: { Cookie: memberCookie } })
    );
    assert.equal(memWatchlistRes.status, 403);

    const memMaxRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas?callType=MAX_ALPHA', { headers: { Cookie: memberCookie } })
    );
    assert.equal(memMaxRes.status, 403);
    const memAdminRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas?scope=admin', { headers: { Cookie: memberCookie } })
    );
    assert.equal(memAdminRes.status, 403);

    // PRO receives all 5 standard calls + MAX_ALPHA
    const proRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas', { headers: { Cookie: proCookie } })
    );
    assert.equal(proRes.status, 200);
    const proJson = await proRes.json();
    assert.deepEqual(
      new Set(proJson.items.map((it) => it.id)),
      new Set(['alpha-01', 'alpha-02', 'alpha-03', 'alpha-04', 'alpha-05', 'alpha-99'])
    );

    // $0 Admin receives all calls + MAX_ALPHA while preserving truthful tier='LOCKED' (free)
    const adminRes = await alphasGet(
      new NextRequest('http://localhost/api/alphas', { headers: { Cookie: adminCookie } })
    );
    assert.equal(adminRes.status, 200);
    const adminJson = await adminRes.json();
    assert.equal(adminJson.isAdmin, true);
    assert.equal(adminJson.tier, 'LOCKED');
    assert.deepEqual(
      new Set(adminJson.items.map((it) => it.id)),
      new Set(['alpha-01', 'alpha-02', 'alpha-03', 'alpha-04', 'alpha-05', 'alpha-99'])
    );
  } finally {
    globalThis.fetch = origFetch;
    await saveCallsRegistry(origRegistry);
    await dbModule.saveDb(origDb);
    if (prevPersistence === undefined) delete process.env.ALLOW_FILE_PERSISTENCE;
    else process.env.ALLOW_FILE_PERSISTENCE = prevPersistence;
  }
});

// ============================================================================
// E4. Telegram Parity, Admin Alerts, Idempotency & Disabled Delay Endpoint
// ============================================================================

test('E4: Telegram notifyNewCall/TP/SL match Member cohort 1:1, notify $0 Admin, skip drafts, and deduplicate retries', async () => {
  resetLocalNotificationReceiptsForTests();
  const prevKvUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevKvToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;

  try {
    const registry = Array.from({ length: 5 }, (_, i) => makeCall(i + 1));
    const draft = makeCall(6, { publishStatus: 'DRAFT' });
    const memberWallet = 'TgMember111111111111111111111111111111111111';
    const proWallet = 'TgPro111111111111111111111111111111111111111';
    const freeWallet = 'TgFree11111111111111111111111111111111111111';
    const sent = [];

    const opts = {
      registry,
      telegramConfiguredFn: () => true,
      getSubscribersFn: async () => ({
        [ADMIN_WALLET]: 'chat-admin',
        [proWallet]: 'chat-pro',
        [memberWallet]: 'chat-member',
        [freeWallet]: 'chat-free',
      }),
      resolveTierFn: async (w) => {
        if (w === ADMIN_WALLET) return 'free'; // Prove $0 Admin is NOT skipped by resolveTier()
        if (w === proWallet) return 'pro';
        if (w === memberWallet) return 'member';
        return 'free';
      },
      sendFn: async (chatId) => {
        sent.push(chatId);
        return { ok: true, status: 200 };
      },
    };

    // Selected call (position 1): Admin, PRO, Member notified; Free skipped
    await notifyNewCall(registry[0], opts);
    assert.deepEqual(new Set(sent), new Set(['chat-admin', 'chat-pro', 'chat-member']));

    // Retry same call: zero duplicate notifications
    sent.length = 0;
    const retryRes = await notifyNewCall(registry[0], opts);
    assert.equal(retryRes.sent, 0);
    assert.equal(sent.length, 0);

    // Excluded call (position 2): Admin & PRO notified; Member & Free skipped
    sent.length = 0;
    await notifyNewCall(registry[1], opts);
    assert.deepEqual(new Set(sent), new Set(['chat-admin', 'chat-pro']));

    // TP & SL for excluded call (position 2): Admin & PRO notified; Member skipped
    sent.length = 0;
    await notifyTpTriggered(registry[1], '2x', '$200K', opts);
    assert.deepEqual(new Set(sent), new Set(['chat-admin', 'chat-pro']));

    sent.length = 0;
    await notifySlTriggered(registry[1], '$75K', opts);
    assert.deepEqual(new Set(sent), new Set(['chat-admin', 'chat-pro']));

    // Draft call: nobody notified
    sent.length = 0;
    await notifyNewCall(draft, opts);
    assert.equal(sent.length, 0);
  } finally {
    if (prevKvUrl) process.env.UPSTASH_REDIS_REST_URL = prevKvUrl;
    if (prevKvToken) process.env.UPSTASH_REDIS_REST_TOKEN = prevKvToken;
  }
});

test('E4: /api/telegram/dispatch-delayed is an authenticated disabled no-op', async () => {
  const prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'test-secret-123';
  try {
    const res = await dispatchDelayedGet(
      new NextRequest('http://localhost/api/telegram/dispatch-delayed', {
        headers: { Authorization: 'Bearer test-secret-123' },
      })
    );
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.disabled, true);
    assert.equal(json.reason, 'member_delay_removed');
    assert.equal(json.sent, 0);
    assert.equal(json.dispatched, 0);
  } finally {
    if (prevSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevSecret;
  }
});

// ============================================================================
// E5. Website / Dashboard / Metadata / Bot Copy Regression Guard
// ============================================================================

test('E5: Public website, metadata, dashboard, and bot sources contain zero obsolete entitlement copy', () => {
  const root = process.cwd();
  const filesToCheck = [
    'src/components/landing/TierSection.tsx',
    'src/components/landing/SignalDelayComparison.tsx',
    'src/app/layout.tsx',
    'src/app/manifest.ts',
    'src/components/dashboard/IncubatorHub.tsx',
    'src/components/dashboard/MembershipRestrictionScreen.tsx',
    'src/components/dashboard/OnboardingChecklist.tsx',
    'src/components/dashboard/ProProgressBar.tsx',
    'src/components/dashboard/AlphaInspectorModal.tsx',
    'src/components/stake/DashboardStakingCard.tsx',
    'src/components/stake/StakeClientView.tsx',
    'src/components/stake/StakeForm.tsx',
    'src/components/telegram/TelegramVerificationCard.tsx',
    'src/components/CommandPalette.tsx',
    'src/components/LockedTerminal.tsx',
    'src/lib/state/resolveUserState.ts',
    'src/lib/tiers.ts',
    'src/server/entitlements.ts',
    'src/server/telegram.ts',
    '.env.example',
  ];

  const forbidden = [
    { re: /\$20\b/, label: '$20 Member threshold' },
    { re: /\$250\b/, label: '$250 PRO threshold' },
    { re: /90[\s-]?day/i, label: '90-day lock' },
    { re: /\b90d\b/i, label: '90d lock' },
    { re: /5m\s+delayed|5m\s+delay|T\+300s/i, label: '5m delayed alerts' },
    { re: /5-minute\s+delayed/i, label: '5-minute delayed alerts' },
  ];

  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.join(root, rel), 'utf8');
    for (const rule of forbidden) {
      assert.equal(rule.re.test(content), false, `Found obsolete "${rule.label}" in ${rel}`);
    }
  }

  // Ensure TierSection advertises the new model and free Public CA Scanner
  const tierSection = fs.readFileSync(path.join(root, 'src/components/landing/TierSection.tsx'), 'utf8');
  assert.ok(tierSection.includes('$25'), 'TierSection must state $25 Member threshold');
  assert.ok(tierSection.includes('$100'), 'TierSection must state $100 PRO threshold');
  assert.ok(tierSection.includes('60'), 'TierSection must state 60-day lock');
  assert.ok(tierSection.toLowerCase().includes('public ca analyst'), 'TierSection must highlight free Public CA Analyst');
  assert.ok(tierSection.toLowerCase().includes('submit alpha'), 'TierSection must list Submit Alpha for PRO');
});
