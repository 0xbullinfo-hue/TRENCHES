import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { classifyEvmHolders, classifySolanaHolders } from '@/lib/scanner/holders';
import {
  SOLANA_LEGACY_TOKEN_PROGRAM,
  SOLANA_TOKEN_2022_PROGRAM,
} from '@/lib/scanner/normalizers';
import {
  analyzeTokenSecurity,
  CANDIDATE_OWNER_APPROVAL_GATES,
  DEFAULT_SCANNER_POLICY_GATES,
} from '@/server/scanner/analyzer';
import { resolveChainAndMarketPair } from '@/server/scanner/pair-resolver';
import { fetchGoPlusTokenSecurity } from '@/server/scanner/providers/goplus';
import { fetchGoPlusSolanaSecurity } from '@/server/scanner/providers/goplus-solana';
import { reconcileSolanaProviderObservations } from '@/server/scanner/providers/reconcile';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import { buildPublicScanReport } from '@/server/scanner/public-report';
import { handleScanReportGet } from '@/server/scanner/route-handler';
import {
  createMemoryScannerCacheStore,
  createScannerService,
  scannerReportCacheKey,
} from '@/server/scanner/scan-service';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const BURN_ADDR = '0x000000000000000000000000000000000000dead';
const NOW_MS = Date.parse('2026-12-21T12:00:00.000Z');
const NOW_ISO = new Date(NOW_MS).toISOString();

const FORBIDDEN_FEE_NEEDLES = [
  'transferfee',
  'transfer fee',
  'transfer-fee',
  'token-2022',
  'token2022',
  'bps',
  'trade_tax_anomaly',
  'oldertransferfee',
  'newertransferfee',
];

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function allowRateLimit() {
  return Promise.resolve({ ok: true, retryAfter: 60 });
}

function makeSolObs(overrides = {}) {
  return {
    mint: SOL_MINT,
    mintAuthorityPresent: false,
    freezeAuthorityPresent: false,
    creatorAddress: 'Creator111111111111111111111111111111111111',
    creatorHoldingPct: 1,
    transferFeePct: 0,
    transferFeeState: 'not_supported_spl',
    transferFeeMaxFee: null,
    transferFeeAuthorityMutable: false,
    totalHolders: 10_000,
    topHoldersPct: 12,
    lpLockedPct: 95,
    primaryPoolLpLockedPct: 95,
    fallbackPoolLpLockedPct: null,
    lpScopeState: 'exact_primary_match',
    totalMarketLiquidityUsd: 400_000,
    matchedPrimaryMarketLiquidityUsd: 400_000,
    insiderNetworksDetected: 0,
    bundlerHolderCount: 0,
    marketTypes: ['raydium'],
    tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
    creatorState: 'verified_known',
    creatorUpperBoundPct: null,
    holderSummary: {
      sampleState: 'complete',
      providerReturnedCount: 15,
      classifiedCount: 15,
      excludedCount: 2,
      retainedCount: 10,
      truncated: false,
      fewerThanEightRetained: false,
      ordinaryWalletPct: 12,
      unknownContractPct: 0,
      top10RetainedPct: 12,
      retainedHolders: [],
      excludedHolders: [],
    },
    risks: [],
    unknownRisks: [],
    riskEvidence: {
      state: 'empty',
      items: [],
      totalObserved: 0,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    },
    reportSource: 'full_report',
    ...overrides,
  };
}

function makeEvmObs(chain, overrides = {}) {
  const chainIdMap = { ETHEREUM: '1', BSC: '56', BASE: '8453' };
  return {
    chain,
    chainId: chainIdMap[chain],
    contractAddress: EVM_ADDR,
    tokenName: `Token ${chain}`,
    tokenSymbol: 'TST',
    isOpenSource: true,
    isProxy: false,
    isMintable: false,
    canTakeBackOwnership: false,
    ownerChangeBalance: false,
    hiddenOwner: false,
    selfdestruct: false,
    externalCall: false,
    isHoneypot: false,
    isBlacklisted: false,
    isWhitelisted: false,
    buyTaxPct: null,
    sellTaxPct: null,
    ownerAddress: BURN_ADDR,
    creatorAddress: BURN_ADDR,
    ownerPercent: 0,
    creatorPercent: 0,
    holderCount: 10_000,
    topHoldersPct: 12,
    lpHolderCount: 2,
    lpLockedPct: 95,
    transferPausable: false,
    slippageModifiable: false,
    antiWhaleModifiable: false,
    cannotBuy: false,
    cannotSellAll: false,
    tradingCooldown: false,
    isAntiWhale: false,
    lpScopeState: 'exact_primary_match',
    lpLockExpiryTimestamp: null,
    lpEmptyOnClmm: false,
    holderSummary: {
      sampleState: 'complete',
      providerReturnedCount: 10,
      classifiedCount: 10,
      excludedCount: 0,
      retainedCount: 10,
      truncated: false,
      fewerThanEightRetained: false,
      ordinaryWalletPct: 12,
      unknownContractPct: 0,
      top10RetainedPct: 12,
      retainedHolders: [],
      excludedHolders: [],
    },
    ...overrides,
  };
}

function makeMarket(chain, overrides = {}) {
  const slugMap = { SOLANA: 'solana', ETHEREUM: 'ethereum', BSC: 'bsc', BASE: 'base' };
  return {
    chain,
    dexScreenerSlug: slugMap[chain],
    tokenAddress: chain === 'SOLANA' ? SOL_MINT : EVM_ADDR,
    pairAddress: chain === 'SOLANA' ? SOL_PAIR : EVM_PAIR,
    pairUrl: `https://dexscreener.com/${slugMap[chain]}/pair`,
    dexId: chain === 'SOLANA' ? 'raydium' : 'uniswap_v2',
    name: `Test ${chain}`,
    symbol: 'TST',
    quoteAddress: chain === 'SOLANA' ? 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' : '0x4200000000000000000000000000000000000006',
    quoteSymbol: chain === 'SOLANA' ? 'USDC' : 'WETH',
    priceUsd: 1,
    liquidityUsd: 400_000,
    marketCapUsd: 4_000_000,
    fdvUsd: 4_000_000,
    volume24hUsd: 120_000,
    priceChange24hPct: 1.5,
    pairCreatedAt: '2026-10-01T00:00:00.000Z',
    pairAgeSeconds: 2_000_000,
    imageUrl: null,
    websites: [],
    socials: [],
    ...overrides,
  };
}

test('Cross-Chain [1/10]: Equivalent mintable risk & stale pairAge (<900s) produce consistent interpretations across SOLANA, ETHEREUM, BSC, and BASE', () => {
  for (const chain of ['SOLANA', 'ETHEREUM', 'BSC', 'BASE']) {
    const isEvm = chain !== 'SOLANA';
    const securityOutcome = isEvm
      ? { provider: 'goplus', outcome: { status: 'ok', data: makeEvmObs(chain, { isMintable: true }), fetchedAt: NOW_ISO } }
      : { provider: 'rugcheck', outcome: { status: 'ok', data: makeSolObs({ mintAuthorityPresent: true }), fetchedAt: NOW_ISO } };

    // 1. Active mint capability must FAIL + apply 69 cap consistently on every chain
    const mintRes = analyzeTokenSecurity({
      chain,
      resolvedFrom: isEvm ? 'evm_address' : 'solana_address',
      market: makeMarket(chain),
      marketFetchedAt: NOW_ISO,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 400_000,
      primaryPoolSharePct: 1,
      securityOutcome,
      nowMs: NOW_MS,
    });
    assert.equal(mintRes.checks.find((c) => c.checkId === 'auth_mint_control')?.state, 'FAIL');
    assert.ok(mintRes.appliedCeilings.some((c) => c.maxScore <= 69));
    assert.ok(mintRes.finalScore !== null && mintRes.finalScore <= 69);

    // 2. Stale/brand-new indexing (<900s) must downgrade liq_primary_pool_and_consistency to WARN & block HIGH confidence on every chain
    const staleSecOutcome = isEvm
      ? { provider: 'goplus', outcome: { status: 'ok', data: makeEvmObs(chain), fetchedAt: NOW_ISO } }
      : { provider: 'rugcheck', outcome: { status: 'ok', data: makeSolObs(), fetchedAt: NOW_ISO } };

    const staleRes = analyzeTokenSecurity({
      chain,
      resolvedFrom: isEvm ? 'evm_address' : 'solana_address',
      market: makeMarket(chain, { pairAgeSeconds: 300 }),
      marketFetchedAt: NOW_ISO,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 400_000,
      primaryPoolSharePct: 1,
      securityOutcome: staleSecOutcome,
      nowMs: NOW_MS,
    });
    assert.equal(staleRes.liquidityDiscrepancyState, 'stale_provider_data');
    assert.equal(staleRes.checks.find((c) => c.checkId === 'liq_primary_pool_and_consistency')?.state, 'WARN');
    assert.notEqual(staleRes.confidence, 'HIGH');
  }
});

test('Adversarial [2/10]: Duplicate holder records deduplicate safely while conflicting duplicates fail closed across Solana & EVM', () => {
  // Exact duplicate EVM rows (mixed case) must NOT double 18% into 36%
  const evmDupExact = classifyEvmHolders([
    { address: '0xAbCdEf0000000000000000000000000000000001', percent: '0.18', is_locked: 0 },
    { address: '0xabcdef0000000000000000000000000000000001', percent: '0.18', is_locked: 0 },
  ]);
  assert.equal(evmDupExact.retainedCount, 1);
  assert.equal(evmDupExact.top10RetainedPct, 18);

  // Conflicting duplicate EVM rows -> malformed
  const evmDupConflict = classifyEvmHolders([
    { address: '0xabcdef0000000000000000000000000000000001', percent: '0.05' },
    { address: '0xabcdef0000000000000000000000000000000001', percent: '0.45' },
  ]);
  assert.equal(evmDupConflict.sampleState, 'malformed');
  assert.equal(evmDupConflict.top10RetainedPct, null);

  // Exact duplicate Solana token_account row must NOT double-count 14% into 28%
  const solDupExact = classifySolanaHolders([
    { owner: 'SolOwner1', address: 'SolAta1', pct: 14 },
    { owner: 'SolOwner1', address: 'SolAta1', pct: 14 },
  ]);
  assert.equal(solDupExact.retainedCount, 1);
  assert.equal(solDupExact.top10RetainedPct, 14);

  // Genuine two distinct SPL token accounts owned by same owner stay counted; conflicting duplicate fails
  const solMultiAta = classifySolanaHolders([
    { owner: 'SolOwner1', address: 'SolAta1', pct: 14 },
    { owner: 'SolOwner1', address: 'SolAta2', pct: 11 },
  ]);
  assert.equal(solMultiAta.top10RetainedPct, 25);

  const solConflict = classifySolanaHolders([
    { owner: 'SolOwner1', address: 'SolAta1', pct: 4 },
    { owner: 'SolOwner1', address: 'SolAta1', pct: 40 },
  ]);
  assert.equal(solConflict.sampleState, 'malformed');
  assert.equal(solConflict.top10RetainedPct, null);
});

test('Adversarial [3/10]: Duplicate pools, conflicting duplicate primary pools, and expired EVM LP locks fail closed', async () => {
  // 1. DexScreener duplicate pairAddress must NOT halve primaryPoolSharePct; conflicting duplicate triggers discrepancy
  const resolvedDupSame = await resolveChainAndMarketPair(
    { kind: 'evm_address', ca: EVM_ADDR, explicitChain: 'BASE' },
    {
      now: () => NOW_MS,
      fetch: async () =>
        jsonRes({
          pairs: [
            {
              chainId: 'base',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_ADDR, name: 'Dup', symbol: 'DUP' },
              quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
              liquidity: { usd: 300_000 },
              pairCreatedAt: 1_760_000_000_000,
            },
            {
              chainId: 'base',
              pairAddress: EVM_PAIR.toUpperCase().replace('0X', '0x'),
              baseToken: { address: EVM_ADDR, name: 'Dup', symbol: 'DUP' },
              quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
              liquidity: { usd: 300_000 },
              pairCreatedAt: 1_760_000_000_000,
            },
          ],
        }),
    }
  );
  assert.equal(resolvedDupSame.status, 'resolved');
  assert.equal(resolvedDupSame.sameChainPoolCount, 1);
  assert.equal(resolvedDupSame.sameChainAggregateLiquidityUsd, 300_000);
  assert.equal(resolvedDupSame.primaryPoolSharePct, 1);

  const resolvedDupConflict = await resolveChainAndMarketPair(
    { kind: 'evm_address', ca: EVM_ADDR, explicitChain: 'BASE' },
    {
      now: () => NOW_MS,
      fetch: async () =>
        jsonRes({
          pairs: [
            {
              chainId: 'base',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_ADDR },
              quoteToken: { address: '0x4200000000000000000000000000000000000006' },
              liquidity: { usd: 500_000 },
              pairCreatedAt: 1_760_000_000_000,
            },
            {
              chainId: 'base',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_ADDR },
              quoteToken: { address: '0x4200000000000000000000000000000000000006' },
              liquidity: { usd: 20_000 },
              pairCreatedAt: 1_760_000_000_000,
            },
          ],
        }),
    }
  );
  assert.equal(resolvedDupConflict.status, 'resolved');
  assert.equal(resolvedDupConflict.hasDuplicatePoolConflict, true);

  // 2. Seconds-scale pairCreatedAt (1700000000 instead of ms -> 1970 epoch) must NOT award PASS pool age
  assert.equal(resolvedDupSame.status, 'resolved');
  const secTimestampRes = await resolveChainAndMarketPair(
    { kind: 'solana_address', ca: SOL_MINT },
    {
      now: () => NOW_MS,
      fetch: async () =>
        jsonRes({
          pairs: [
            {
              chainId: 'solana',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
              liquidity: { usd: 300_000 },
              pairCreatedAt: 1_766_000_000, // seconds, NOT ms!
            },
          ],
        }),
    }
  );
  assert.equal(secTimestampRes.status, 'resolved');
  assert.equal(secTimestampRes.market.pairAgeSeconds, null);

  // 3. RugCheck & GoPlus Solana reject conflicting duplicate primary-pool markets
  const rcConflict = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        markets: [
          { pubkey: SOL_PAIR, totalLiquidity: 400_000, lp: { lpLockedPct: 99 } },
          { pubkey: SOL_PAIR, totalLiquidity: 400_000, lp: { lpLockedPct: 0 } },
        ],
      }),
  });
  assert.equal(rcConflict.status, 'ok');
  assert.equal(rcConflict.data.primaryPoolLpLockedPct, null);
  assert.equal(rcConflict.data.lpScopeState, 'unmatched');

  const gpSolDupConflict = await fetchGoPlusSolanaSecurity('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [SOL_MINT]: {
            dex: [
              { id: SOL_PAIR, dex_name: 'raydium', tvl: '200000', burn_percent: '95' },
              { id: SOL_PAIR, dex_name: 'raydium', tvl: '200000', burn_percent: '5' },
            ],
          },
        },
      }),
  });
  assert.equal(gpSolDupConflict.status, 'ok');
  assert.equal(gpSolDupConflict.data.totalMarketLiquidityUsd, 200_000); // NOT 400,000!
  assert.equal(gpSolDupConflict.data.primaryPoolLpLockedPct, null);
  assert.equal(gpSolDupConflict.data.lpScopeState, 'unmatched');

  // 4. Expired non-burn EVM LP lock must NOT count toward PASS, while burn address remains locked
  const expiredEndSec = Math.floor(NOW_MS / 1000) - 3600;
  const gpExpiredLock = await fetchGoPlusTokenSecurity('BASE', EVM_ADDR, {
    cooldowns: new Map(),
    now: () => NOW_MS,
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            lp_holders: [
              {
                address: '0x0000000000000000000000000000000000001234',
                is_locked: 1,
                percent: '0.80',
                locked_detail: [{ end_time: String(expiredEndSec) }],
              },
              {
                address: BURN_ADDR,
                is_locked: 1,
                percent: '0.15',
              },
            ],
          },
        },
      }),
  });
  assert.equal(gpExpiredLock.status, 'ok');
  assert.equal(gpExpiredLock.data.lpLockedPct, 15);
});

test('Adversarial [4/10]: Cross-chain wrong token or malformed address in DexScreener / GoPlus fails closed', async () => {
  // Pair URL returning an EVM address under /solana/ must fail no_match
  const badPairToken = await resolveChainAndMarketPair(
    { kind: 'dexscreener_pair_url', chain: 'SOLANA', pairAddress: SOL_PAIR, sourceUrl: `https://dexscreener.com/solana/${SOL_PAIR}` },
    {
      now: () => NOW_MS,
      fetch: async () =>
        jsonRes({
          pair: {
            chainId: 'solana',
            pairAddress: SOL_PAIR,
            baseToken: { address: EVM_ADDR },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v' },
            liquidity: { usd: 200_000 },
          },
        }),
    }
  );
  assert.equal(badPairToken.status, 'no_match');

  // GoPlus Solana with mismatched inner mint rejects malformed
  const gpWrongInnerMint = await fetchGoPlusSolanaSecurity('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [SOL_MINT]: {
            mint: 'WrongMint1111111111111111111111111111111111',
          },
        },
      }),
  });
  assert.equal(gpWrongInnerMint.status, 'malformed');

  // Distinct cache keys preserve case for Solana and lowercasing for EVM across chains
  assert.notEqual(
    scannerReportCacheKey('SOLANA', 'AaBb111111111111111111111111111111111111111'),
    scannerReportCacheKey('SOLANA', 'aabb111111111111111111111111111111111111111')
  );
  assert.notEqual(
    scannerReportCacheKey('BASE', EVM_ADDR),
    scannerReportCacheKey('ETHEREUM', EVM_ADDR)
  );
});

test('Provider Disagreement [5-8/10]: Covers all 8 reconciliation conflict scenarios conservatively', () => {
  // Scenario 1: Authority disagreement (revoked vs active) -> CONFLICTED / null (never PASS)
  const s1 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ mintAuthorityPresent: false }) },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ mintAuthorityPresent: true }) },
  });
  assert.equal(s1.reconciliation.fieldStates?.mintAuthority, 'CONFLICTED');
  assert.equal(s1.reconciliation.hasMaterialConflict, true);
  assert.equal(s1.outcome.status, 'ok');
  assert.equal(s1.outcome.data.mintAuthorityPresent, null);

  // Scenario 2: Locked LP (95%) vs unlocked LP (0%) -> CONFLICTED / null (never picks 95%)
  const s2 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    primaryPairAddress: SOL_PAIR,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ lpLockedPct: 95, primaryPoolLpLockedPct: 95 }) },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ lpLockedPct: 0, primaryPoolLpLockedPct: 0 }) },
  });
  assert.equal(s2.reconciliation.fieldStates?.lpLock, 'CONFLICTED');
  assert.equal(s2.reconciliation.hasLiquidityConflict, true);
  assert.equal(s2.outcome.status, 'ok');
  assert.equal(s2.outcome.data.lpLockedPct, null);

  // Scenario 3: Conflicting holder concentration (12% vs 62%) -> CONFLICTED / null (never averages or picks 12%)
  const s3 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ topHoldersPct: 12 }) },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ topHoldersPct: 62 }) },
  });
  assert.equal(s3.reconciliation.fieldStates?.topHolders, 'CONFLICTED');
  assert.equal(s3.outcome.status, 'ok');
  assert.equal(s3.outcome.data.topHoldersPct, null);

  // Scenario 4: Primary pool mismatch -> CONFLICTED
  const s4 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    primaryPairAddress: SOL_PAIR,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ lpScopeState: 'exact_primary_match' }) },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ lpScopeState: 'unmatched', lpLockedPct: null, primaryPoolLpLockedPct: null }) },
  });
  assert.equal(s4.reconciliation.fieldStates?.primaryPool, 'CONFLICTED');
  assert.equal(s4.primaryPoolConflicted, true);

  // Scenario 5: Decimals or token identity disagreement
  const s5Dec = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    primaryDecimals: 6,
    secondaryDecimals: 9,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs() },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs() },
  });
  assert.equal(s5Dec.reconciliation.fieldStates?.decimals, 'CONFLICTED');
  assert.equal(s5Dec.reconciliation.hasMaterialConflict, true);

  const s5Identity = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ mint: 'OtherMint1111111111111111111111111111111111' }) },
  });
  assert.equal(s5Identity.reconciliation.fieldStates?.identity, 'MALFORMED');
  assert.equal(s5Identity.outcome.status, 'malformed');

  // Scenario 6: Stale primary vs fresh secondary preserves fresh evidence and marks stale provenance
  const staleIso = new Date(NOW_MS - 3_600_000).toISOString();
  const s6 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: staleIso, data: makeSolObs({ reportSource: 'full_report' }) },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs({ reportSource: 'goplus_solana_fallback' }) },
  });
  assert.equal(s6.reconciliation.hasStaleSource, true);
  assert.equal(s6.outcome.status, 'ok');
  assert.equal(s6.outcome.fetchedAt, NOW_ISO);

  // Scenario 7: Valid primary + malformed secondary marks malformedSource and preserves primary safely
  const s7 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeSolObs() },
    secondaryOutcome: { status: 'malformed' },
  });
  assert.equal(s7.reconciliation.hasMalformedSource, true);
  assert.equal(s7.outcome.status, 'ok');

  // Scenario 8: Empty holder array [] vs meaningful holder sample keeps non-empty sample
  const emptyHoldersObs = makeSolObs({
    topHoldersPct: null,
    holderSummary: classifySolanaHolders([]),
  });
  const meaningfulHoldersObs = makeSolObs({
    topHoldersPct: 48,
    holderSummary: classifySolanaHolders([{ owner: 'Whale1', pct: 48 }]),
  });
  const s8 = reconcileSolanaProviderObservations({
    expectedMint: SOL_MINT,
    nowMs: NOW_MS,
    primaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: emptyHoldersObs },
    secondaryOutcome: { status: 'ok', fetchedAt: NOW_ISO, data: meaningfulHoldersObs },
  });
  assert.equal(s8.reconciliation.fieldStates?.topHolders, 'CONFIRMED');
  assert.equal(s8.outcome.status, 'ok');
  assert.equal(s8.outcome.data.topHoldersPct, 48);
});

test('End-to-End Disagreement & Critical Parity [9-10/10]: Conflicted providers remain partial/uncached and CRITICAL overrides hold across all chains without leaking fees', async () => {
  // 1. Conflicted primary vs secondary via createScannerService stays partial, LOW confidence, INSUFFICIENT DATA, and uncached!
  const store = createMemoryScannerCacheStore(() => NOW_MS);
  const svc = createScannerService({
    store,
    now: () => NOW_MS,
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, name: 'Test Sol', symbol: 'TSOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '1',
              liquidity: { usd: 400_000 },
              marketCap: 4_000_000,
              pairCreatedAt: 1_760_000_000_000,
            },
          ],
        });
      }
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) {
        return jsonRes({
          mint: SOL_MINT,
          tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
          mintAuthority: null,
          freezeAuthority: null,
          markets: [{ pubkey: SOL_PAIR, totalLiquidity: 400_000, lp: { lpLockedPct: 95 } }],
          topHolders: Array.from({ length: 10 }, (_, i) => ({ owner: `W${i}`, pct: 1.2 })),
          insiderNetworks: [],
          risks: [],
        });
      }
      return jsonRes({}, 404);
    },
    reconcileSecondaryFetcher: async () => ({
      status: 'ok',
      fetchedAt: NOW_ISO,
      data: makeSolObs({ lpLockedPct: 0, primaryPoolLpLockedPct: 0, reportSource: 'goplus_solana_fallback' }),
    }),
  });

  const r1 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b1 = await r1.json();
  assert.equal(b1.assessment.completeness, 'partial');
  assert.equal(b1.assessment.confidence, 'LOW');
  assert.equal(b1.liquidity.poolConsistency, 'discrepancy_detected');
  assert.notEqual(b1.decision.verdict, 'TRADEABLE');
  assert.equal(b1.cache.hit, false);

  // Second request MUST NOT hit a poisoned cache from a conflicted scan
  const r2 = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  const b2 = await r2.json();
  assert.equal(b2.cache.hit, false);

  // 1b. Authority conflict (revoked vs active) with clean liquidity drops confidence to LOW and verdict to INSUFFICIENT DATA
  const authSvc = createScannerService({
    store: createMemoryScannerCacheStore(() => NOW_MS),
    now: () => NOW_MS,
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, name: 'Test Sol', symbol: 'TSOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '1',
              liquidity: { usd: 400_000 },
              marketCap: 4_000_000,
              pairCreatedAt: 1_760_000_000_000,
            },
          ],
        });
      }
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) {
        return jsonRes({
          mint: SOL_MINT,
          tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
          mintAuthority: null,
          freezeAuthority: null,
          creator: 'Creator111111111111111111111111111111111111',
          markets: [{ pubkey: SOL_PAIR, totalLiquidity: 400_000, lp: { lpLockedPct: 95 } }],
          topHolders: [
            { owner: 'Creator111111111111111111111111111111111111', pct: 1 },
            ...Array.from({ length: 10 }, (_, i) => ({ owner: `W${i}`, pct: 1.2 })),
          ],
          insiderNetworks: [],
          risks: [],
        });
      }
      return jsonRes({}, 404);
    },
    reconcileSecondaryFetcher: async () => ({
      status: 'ok',
      fetchedAt: NOW_ISO,
      data: makeSolObs({ mintAuthorityPresent: true, reportSource: 'goplus_solana_fallback' }),
    }),
  });
  const bAuth = await (
    await handleScanReportGet(
      new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
      { scannerService: authSvc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
    )
  ).json();
  assert.equal(bAuth.assessment.completeness, 'partial');
  assert.equal(bAuth.assessment.confidence, 'LOW');
  assert.equal(bAuth.decision.verdict, 'INSUFFICIENT DATA');
  assert.notEqual(bAuth.assessment.classification, 'LOW RISK');

  // 2. CRITICAL override parity across ETHEREUM, BSC, BASE, and SOLANA despite 100% passing unrelated metrics
  for (const chain of ['SOLANA', 'ETHEREUM', 'BSC', 'BASE']) {
    const isEvm = chain !== 'SOLANA';
    const market = makeMarket(chain);
    const outcome = isEvm
      ? {
          provider: 'goplus',
          outcome: { status: 'ok', fetchedAt: NOW_ISO, data: makeEvmObs(chain, { isHoneypot: true }) },
        }
      : {
          provider: 'rugcheck',
          outcome: {
            status: 'ok',
            fetchedAt: NOW_ISO,
            data: makeSolObs({
              tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
              transferFeeState: 'enabled',
              transferFeePct: 80,
              transferFeeAuthorityMutable: false,
            }),
          },
        };

    const analysis = analyzeTokenSecurity(
      {
        chain,
        resolvedFrom: isEvm ? 'evm_address' : 'solana_address',
        market,
        marketFetchedAt: NOW_ISO,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 400_000,
        primaryPoolSharePct: 1,
        securityOutcome: outcome,
        verifiedSolanaMetadataRiskLevel: 'none',
        verifiedSolanaTransferRestrictionRiskLevel: 'none',
      },
      CANDIDATE_OWNER_APPROVAL_GATES
    );

    assert.equal(analysis.classificationStatus, 'CRITICAL_OVERRIDE');
    assert.equal(analysis.classification, 'CRITICAL');
    assert.ok(analysis.finalScore !== null && analysis.finalScore <= 35);

    const report = buildPublicScanReport({
      chain,
      canonicalAddress: market.tokenAddress,
      resolvedFrom: isEvm ? 'evm_address' : 'solana_address',
      cacheHit: false,
      cacheTtlSeconds: 30,
      scannedAt: NOW_ISO,
      market,
      sameChainPoolCount: 1,
      primaryPoolSharePct: 1,
      paidStatus: { status: 'skipped', reason: 'test' },
      securityOutcome: outcome,
      analysis,
    });
    assert.equal(report.assessment.classification, 'CRITICAL');
    assert.equal(report.decision.verdict, 'AVOID THIS TOKEN');
    assert.equal(report.chain, chain);
    assert.equal(report.overview.contractAddress, market.tokenAddress);

    const lower = JSON.stringify(report).toLowerCase();
    for (const needle of FORBIDDEN_FEE_NEEDLES) {
      assert.equal(lower.includes(needle), false, `${chain} leaked forbidden string: ${needle}`);
    }
  }

  // 3. Default policy gates invariant check
  assert.deepEqual(DEFAULT_SCANNER_POLICY_GATES, {
    enableCandidateR1R5Ownership: false,
    enableUniversalReclaimMediumCap: false,
    enableEvmOptionF2: false,
    enableStrictLpFallbackUnavailable: false,
    enableDeterministicConfidencePolicy: false,
    goPlusTaxUnitContractVerified: false,
  });
});
