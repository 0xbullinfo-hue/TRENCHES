import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { computeScanConfidence } from '@/lib/scanner/confidence';
import {
  classifyEvmHolders,
  classifySolanaHolders,
  selectRetainedTopHolders,
} from '@/lib/scanner/holders';
import {
  classifyEvmOwnerAddress,
  evaluateCreatorExposureFactor,
  evaluateEvmTaxFactor,
  evaluateHolderConcentrationFactor,
  evaluateLiquidityDepthFactor,
  evaluateLpLockFactor,
  evaluateMcapRatioFactor,
  evaluatePoolAgeFactor,
  evaluatePoolShareFactor,
  evaluateSolanaInsiderFactor,
  evaluateSolanaTransferFeeFactor,
  normalizeGoPlusTax,
  normalizeRugCheckTransferFeeEvidence,
  normalizeSolanaTransferFee,
  normalizeToken2022TransferFeeConfig,
  resolveOwnershipState,
  roundHalfUp,
  selectActiveTransferFee,
  SOLANA_LEGACY_TOKEN_PROGRAM,
  SOLANA_TOKEN_2022_PROGRAM,
} from '@/lib/scanner/normalizers';
import { rugCheckSummarySchema } from '@/lib/scanner/schemas';
import { fetchSolanaCurrentEpoch, isMainnetSolanaRpcUrl } from '@/server/scanner/providers/solana-epoch';
import {
  APPLICABLE_WEIGHTS,
  assertWeightTotals,
  auditScoringLedgerOwnership,
  CANONICAL_SCORING_CHECKS,
  EVM_MAX_EVALUABLE_WEIGHT,
  INFORMATIONAL_CHECKS,
  PROVIDER_FIELD_OWNERSHIP_AUDIT,
} from '@/lib/scanner/scoring-ledger';
import {
  analyzeTokenSecurity,
  CANDIDATE_OWNER_APPROVAL_GATES,
  createScannerPolicyGates,
  DEFAULT_SCANNER_POLICY_GATES,
} from '@/server/scanner/analyzer';
import { fetchGoPlusTokenSecurity } from '@/server/scanner/providers/goplus';
import {
  fetchRugCheckReport,
  MAX_RUGCHECK_RISK_ITEMS,
  normalizeRugCheckRisks,
} from '@/server/scanner/providers/rugcheck';

const NOW = '2026-12-20T12:00:00.000Z';
const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const EVM_ZERO = '0x0000000000000000000000000000000000000000';
const EVM_DEAD = '0x000000000000000000000000000000000000dead';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function baseMarket(overrides = {}) {
  return {
    chain: 'SOLANA',
    dexScreenerSlug: 'solana',
    tokenAddress: SOL_MINT,
    pairAddress: SOL_PAIR,
    pairUrl: 'https://dexscreener.com/solana/primary',
    dexId: 'raydium',
    name: 'Test',
    symbol: 'TST',
    quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    quoteSymbol: 'USDC',
    priceUsd: 1,
    liquidityUsd: 200_000,
    marketCapUsd: 2_000_000,
    fdvUsd: 2_000_000,
    volume24hUsd: 50_000,
    priceChange24hPct: 1,
    pairCreatedAt: '2026-11-01T00:00:00.000Z',
    pairAgeSeconds: 1_000_000,
    imageUrl: null,
    websites: [],
    socials: [],
    ...overrides,
  };
}

function cleanSolObs(overrides = {}) {
  return {
    mint: SOL_MINT,
    mintAuthorityPresent: false,
    freezeAuthorityPresent: false,
    creatorAddress: 'Creator11111111111111111111111111111111111',
    creatorHoldingPct: 1.5,
    transferFeePct: 0,
    totalHolders: 5000,
    topHoldersPct: 15,
    lpLockedPct: 98,
    totalMarketLiquidityUsd: 200_000,
    insiderNetworksDetected: 0,
    bundlerHolderCount: 0,
    marketTypes: ['raydium'],
    risks: [],
    lpScopeState: 'exact_primary_match',
    primaryPoolLpLockedPct: 98,
    fallbackPoolLpLockedPct: null,
    matchedPrimaryMarketLiquidityUsd: 200_000,
    holderSummary: {
      sampleState: 'complete',
      providerReturnedCount: 20,
      classifiedCount: 20,
      excludedCount: 2,
      retainedCount: 10,
      truncated: false,
      fewerThanEightRetained: false,
      ordinaryWalletPct: 15,
      unknownContractPct: 0,
      top10RetainedPct: 15,
      retainedHolders: [],
      excludedHolders: [],
    },
    creatorState: 'verified_known',
    creatorUpperBoundPct: null,
    transferFeeState: 'not_supported_spl',
    transferFeeMaxFee: null,
    transferFeeAuthorityMutable: false,
    tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
    unknownRisks: [],
    riskEvidence: {
      state: 'empty',
      items: [],
      totalObserved: 0,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    },
    ...overrides,
  };
}

function cleanEvmObs(overrides = {}) {
  return {
    chain: 'ETHEREUM',
    chainId: '1',
    contractAddress: EVM_ADDR,
    tokenName: 'Test',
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
    buyTaxPct: 0,
    sellTaxPct: 0,
    ownerAddress: EVM_ZERO,
    creatorAddress: '0x3333333333333333333333333333333333333333',
    ownerPercent: 0,
    creatorPercent: 1,
    holderCount: 1000,
    topHoldersPct: 15,
    lpHolderCount: 10,
    lpLockedPct: 98,
    buyTax: { rawValue: 0, percent: 0, status: 'verified' },
    sellTax: { rawValue: 0, percent: 0, status: 'verified' },
    transferPausable: false,
    slippageModifiable: false,
    antiWhaleModifiable: false,
    cannotBuy: false,
    cannotSellAll: false,
    tradingCooldown: false,
    isAntiWhale: false,
    holderSummary: {
      sampleState: 'provider_truncated',
      providerReturnedCount: 10,
      classifiedCount: 10,
      excludedCount: 1,
      retainedCount: 9,
      truncated: true,
      fewerThanEightRetained: false,
      ordinaryWalletPct: 15,
      unknownContractPct: 0,
      top10RetainedPct: 15,
      retainedHolders: [],
      excludedHolders: [],
    },
    lpScopeState: 'exact_primary_match',
    lpLockExpiryTimestamp: null,
    lpEmptyOnClmm: false,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------------
// 1. GoPlus Tax Normalization & Solana Transfer Fee Normalization
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Tax-1]: normalizeGoPlusTax handles all 12 required cases strictly', () => {
  assert.deepEqual(normalizeGoPlusTax(0), { rawValue: 0, percent: 0, status: 'verified' });
  assert.deepEqual(normalizeGoPlusTax(0.05), { rawValue: 0.05, percent: 5, status: 'verified' });
  assert.deepEqual(normalizeGoPlusTax(1), { rawValue: 1, percent: 100, status: 'verified' });
  assert.deepEqual(normalizeGoPlusTax(1.5), { rawValue: 1.5, percent: null, status: 'malformed' });
  assert.deepEqual(normalizeGoPlusTax(50), { rawValue: 50, percent: null, status: 'malformed' });
  assert.deepEqual(normalizeGoPlusTax(-0.1), { rawValue: -0.1, percent: null, status: 'malformed' });
  assert.deepEqual(normalizeGoPlusTax(null), { rawValue: null, percent: null, status: 'unavailable' });
  assert.deepEqual(normalizeGoPlusTax(undefined), { rawValue: null, percent: null, status: 'unavailable' });
  assert.deepEqual(normalizeGoPlusTax(''), { rawValue: null, percent: null, status: 'unavailable' });
  assert.deepEqual(normalizeGoPlusTax('abc'), { rawValue: 'abc', percent: null, status: 'malformed' });
  assert.deepEqual(normalizeGoPlusTax(NaN), { rawValue: NaN, percent: null, status: 'malformed' });
  assert.deepEqual(normalizeGoPlusTax(Infinity), { rawValue: Infinity, percent: null, status: 'malformed' });
});

test('Stage 3.2.8 [Tax-2]: normalizeSolanaTransferFee covers all 7 states and prevents null-enabled CRITICAL', () => {
  assert.equal(normalizeSolanaTransferFee(null, SOLANA_LEGACY_TOKEN_PROGRAM).state, 'not_supported_spl');
  assert.equal(normalizeSolanaTransferFee(null, SOLANA_TOKEN_2022_PROGRAM).state, 'unavailable');
  assert.equal(normalizeSolanaTransferFee({ pct: 50 }, SOLANA_TOKEN_2022_PROGRAM).state, 'unknown_enabled');
  assert.equal(normalizeSolanaTransferFee({ pct: 50, enable: false }, SOLANA_TOKEN_2022_PROGRAM).state, 'disabled');
  assert.equal(normalizeSolanaTransferFee({ pct: 5, feeBasisPoints: 5000, enable: true }, SOLANA_TOKEN_2022_PROGRAM).state, 'conflicting');
  assert.equal(normalizeSolanaTransferFee({ pct: 105, enable: true }, SOLANA_TOKEN_2022_PROGRAM).state, 'malformed');
  const ok = normalizeSolanaTransferFee({ feeBasisPoints: 5000, enable: true }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(ok.state, 'enabled');
  assert.equal(ok.percent, 50);
});

// ---------------------------------------------------------------------------------------------
// 2. Holder Classification Pipelines (Solana >10 Pre-Slice Fix & EVM Native Top-10)
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Holders-1]: Solana classifies ALL returned holders before top-10 selection & retains unknown_contract', () => {
  const holders = [
    { owner: '1nc1nerator11111111111111111111111111111111', pct: 20 }, // burn
    { owner: SOL_PAIR, pct: 15 }, // LP
    { owner: 'Locker11111111111111111111111111111111111', pct: 10, isLocked: true }, // locker
    { owner: 'CexWallet11111111111111111111111111111111', pct: 5, label: 'Binance Hot Wallet' }, // infra
    { owner: 'UnkProg1111111111111111111111111111111111', pct: 4, isProgram: true }, // MUST RETAIN
    ...Array.from({ length: 12 }, (_, i) => ({ owner: `W${i}1111111111111111111111111111111111111`, pct: 2 })),
  ];
  const summary = classifySolanaHolders(holders, {
    marketPubkeys: new Set([SOL_PAIR]),
    lockerAddresses: new Set(['Locker11111111111111111111111111111111111']),
  });
  assert.equal(summary.providerReturnedCount, 17);
  assert.equal(summary.excludedCount, 4);
  assert.equal(summary.retainedCount, 10);
  assert.equal(summary.unknownContractPct, 4);
  assert.equal(summary.ordinaryWalletPct, 18); // 9 * 2
  assert.equal(summary.top10RetainedPct, 22);
  assert.equal(selectRetainedTopHolders(summary.retainedHolders, 10).length, 10);
});

test('Stage 3.2.8 [Holders-2]: RugCheck adapter does not slice before classification & never reports absent creator as 0%', async () => {
  const rc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        creator: 'CreatorMissing1111111111111111111111111111',
        topHolders: [
          { owner: SOL_PAIR, pct: 30 },
          ...Array.from({ length: 10 }, (_, i) => ({ owner: `H${i}11111111111111111111111111111111111`, pct: 2 })),
        ],
        markets: [{ pubkey: SOL_PAIR, marketType: 'raydium', totalLiquidity: 200_000, lp: { lpLockedPct: 95 } }],
        risks: [{ name: 'Unrecognized Future Risk', level: 'warn' }],
      }),
  });
  assert.equal(rc.status, 'ok');
  assert.equal(rc.data.holderSummary.excludedCount, 1);
  assert.equal(rc.data.holderSummary.retainedCount, 10);
  assert.equal(rc.data.topHoldersPct, 20);
  assert.equal(rc.data.creatorHoldingPct, null);
  assert.equal(rc.data.creatorState, 'unavailable');
  assert.equal(rc.data.unknownRisks.length, 1);
});

test('Stage 3.2.8 [Holders-3]: EVM native top-10 handles burn, LP, unknown contracts, <8 retained, and all-excluded', () => {
  const allInfra = classifyEvmHolders(
    [
      { address: EVM_DEAD, percent: '0.50' },
      { address: EVM_PAIR, percent: '0.50' },
    ],
    { primaryPairAddress: EVM_PAIR }
  );
  assert.equal(allInfra.retainedCount, 0);
  assert.equal(allInfra.top10RetainedPct, null);

  const partial = classifyEvmHolders(
    [
      { address: EVM_DEAD, percent: '0.10' },
      { address: EVM_PAIR, percent: '0.10' },
      { address: '0x4444444444444444444444444444444444444444', percent: '0.10', tag: 'PinkLock Locker', is_locked: 1 },
      { address: '0x5555555555555555555555555555555555555555', percent: '0.05', is_contract: 1 }, // unknown_contract
      ...Array.from({ length: 6 }, (_, i) => ({
        address: `0x666666666666666666666666666666666666660${i}`,
        percent: '0.02',
      })),
    ],
    { primaryPairAddress: EVM_PAIR }
  );
  assert.equal(partial.excludedCount, 3);
  assert.equal(partial.retainedCount, 7);
  assert.equal(partial.fewerThanEightRetained, true);
  assert.equal(partial.unknownContractPct, 5);
  assert.equal(partial.ordinaryWalletPct, 12);
  assert.equal(partial.top10RetainedPct, 17);
  assert.equal(partial.sampleState, 'provider_truncated');
});

// ---------------------------------------------------------------------------------------------
// 3. Exhaustive 26,244-Combination R1-R5 Ownership Precedence Test
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Ownership]: All 26,244 R1-R5 combinations map to exactly one canonical state', () => {
  const owners = ['NONZERO', 'BURN', 'NULL', 'MALFORMED'];
  const tri = [true, false, null];
  const counts = {
    verified_active_ownership: 0,
    remaining_privileged_roles: 0,
    verified_renounced_ownership: 0,
    unknown_ownership: 0,
  };
  let total = 0;

  for (const ownerType of owners) {
    for (const canTakeBackOwnership of tri) {
      for (const isProxy of tri) {
        for (const hiddenOwner of tri) {
          for (const ownerChangeBalance of tri) {
            for (const isMintable of tri) {
              for (const transferPausable of tri) {
                for (const slippageModifiable of tri) {
                  for (const antiWhaleModifiable of tri) {
                    const st = resolveOwnershipState({
                      ownerType,
                      canTakeBackOwnership,
                      isProxy,
                      hiddenOwner,
                      ownerChangeBalance,
                      isMintable,
                      transferPausable,
                      slippageModifiable,
                      antiWhaleModifiable,
                    });
                    total += 1;
                    counts[st] += 1;
                    if (ownerType === 'NULL' || ownerType === 'MALFORMED') {
                      assert.equal(st, 'unknown_ownership');
                    } else if (ownerType === 'NONZERO') {
                      assert.equal(st, 'verified_active_ownership');
                    } else if (canTakeBackOwnership === true) {
                      assert.equal(st, 'remaining_privileged_roles');
                    } else if (isProxy === true) {
                      assert.equal(st, 'unknown_ownership', 'Burn+proxy (Case 7a) must not be renounced');
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  assert.equal(total, 26_244);
  assert.equal(counts.verified_renounced_ownership, 1);
  assert.equal(counts.verified_active_ownership, 6_561);
  assert.equal(counts.remaining_privileged_roles, 2_187);
  assert.equal(counts.unknown_ownership, 17_495);

  assert.equal(classifyEvmOwnerAddress(null), 'NULL');
  assert.equal(classifyEvmOwnerAddress('not-an-address'), 'MALFORMED');
  assert.equal(classifyEvmOwnerAddress(EVM_ZERO), 'BURN');
  assert.equal(classifyEvmOwnerAddress(EVM_DEAD), 'BURN');
  assert.equal(classifyEvmOwnerAddress(EVM_ADDR), 'NONZERO');
});

// ---------------------------------------------------------------------------------------------
// 4. Liquidity Scope (CLMM Empty LP, Fallback Separation, EVM Option F2)
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Liquidity]: GoPlus CLMM empty lp_holders & RugCheck fallback remain separated', async () => {
  const gp = await fetchGoPlusTokenSecurity('BASE', EVM_ADDR, {
    cooldowns: new Map(),
    primaryPairAddress: EVM_PAIR,
    dexId: 'uniswap_v3',
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            is_honeypot: '0',
            buy_tax: '0.5',
            sell_tax: '50', // malformed > 1
            lp_holders: [],
          },
        },
      }),
  });
  assert.equal(gp.status, 'ok');
  assert.equal(gp.data.lpEmptyOnClmm, true);
  assert.equal(gp.data.lpScopeState, 'unavailable');
  assert.equal(gp.data.lpLockedPct, null);
  assert.equal(gp.data.buyTaxPct, 50);
  assert.equal(gp.data.sellTax.status, 'malformed');
  assert.equal(gp.data.sellTaxPct, null);

  const rcFallback = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: 'MissingPrimary11111111111111111111111111111',
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        markets: [
          { pubkey: 'OtherA', totalLiquidity: 500_000, lp: { lpLockedPct: 85 } },
          { pubkey: 'OtherB', totalLiquidity: 100_000, lp: { lpLockedPct: 10 } },
        ],
      }),
  });
  assert.equal(rcFallback.status, 'ok');
  assert.equal(rcFallback.data.lpScopeState, 'liquidity_fallback');
  assert.equal(rcFallback.data.primaryPoolLpLockedPct, null);
  assert.equal(rcFallback.data.fallbackPoolLpLockedPct, 85);
});

// ---------------------------------------------------------------------------------------------
// 5. Confidence Engine Exhaustive Branch & Boundary Tests
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Confidence]: Exact boundaries, every LOW/MEDIUM trigger & HIGH precondition', () => {
  const highBase = {
    classification: 'LOW RISK',
    isEvm: false,
    securityProviderStatus: 'ok',
    globalCoverage: 0.85,
    liquidityDiscrepancyState: 'consistent',
    primaryLiquidityUsd: 100_000,
    primaryPoolSharePct: 0.6,
    poolIdentificationConfidence: 'HIGH',
    lpScopeState: 'exact_primary_match',
    holderSampleState: 'complete',
    resolvedFrom: 'solana_address',
    isOpenSource: null,
    fewerThanEightRetained: false,
    isProxy: null,
    ownershipState: null,
    canTakeBackOwnership: null,
    transferFeeState: 'not_supported_spl',
    deterministicPolicyEnabled: true,
  };
  assert.equal(computeScanConfidence(highBase), 'HIGH');
  assert.equal(computeScanConfidence({ ...highBase, globalCoverage: 0.8499 }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...highBase, globalCoverage: 0.65 }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...highBase, globalCoverage: 0.6499 }), 'LOW');
  assert.equal(computeScanConfidence({ ...highBase, primaryPoolSharePct: 0.6 }), 'HIGH');
  assert.equal(computeScanConfidence({ ...highBase, primaryPoolSharePct: 0.5999 }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...highBase, primaryPoolSharePct: 0 }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...highBase, primaryPoolSharePct: null }), 'LOW');
  assert.equal(computeScanConfidence({ ...highBase, poolIdentificationConfidence: 'UNKNOWN' }), 'LOW');
  assert.equal(computeScanConfidence({ ...highBase, lpScopeState: 'liquidity_fallback' }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...highBase, resolvedFrom: 'dexscreener_pair_url' }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...highBase, liquidityDiscrepancyState: 'confirmed_contradiction' }), 'LOW');
  assert.equal(computeScanConfidence({ ...highBase, classification: 'UNVERIFIED' }), 'LOW');
  assert.equal(computeScanConfidence({ ...highBase, transferFeeState: 'unknown_enabled' }), 'MEDIUM');
  assert.equal(
    computeScanConfidence({
      ...highBase,
      isEvm: true,
      isOpenSource: true,
      isProxy: true,
      ownershipState: 'verified_active_ownership',
      transferFeeState: null,
    }),
    'MEDIUM'
  );
  assert.equal(
    computeScanConfidence({
      ...highBase,
      isEvm: true,
      isOpenSource: true,
      isProxy: false,
      ownershipState: 'verified_active_ownership',
      canTakeBackOwnership: true,
      transferFeeState: null,
    }),
    'MEDIUM'
  );
});

// ---------------------------------------------------------------------------------------------
// 6. Scoring Ledger Integrity & Threshold Boundary Tables (All 12 Domains)
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Ledger]: Exact weights, uniqueness & zero-weight info checks', () => {
  assert.doesNotThrow(() => assertWeightTotals(CANONICAL_SCORING_CHECKS));
  assert.equal(APPLICABLE_WEIGHTS.SOLANA, 100);
  assert.equal(APPLICABLE_WEIGHTS.ETHEREUM, 94);
  assert.equal(APPLICABLE_WEIGHTS.BSC, 94);
  assert.equal(APPLICABLE_WEIGHTS.BASE, 94);
  assert.equal(EVM_MAX_EVALUABLE_WEIGHT, 88);
  assert.equal(INFORMATIONAL_CHECKS.every((c) => c.weight === 0), true);
  assert.equal(roundHalfUp(98.5), 99);
  assert.equal(roundHalfUp(93.1), 93);
  assert.throws(() => assertWeightTotals([...CANONICAL_SCORING_CHECKS, CANONICAL_SCORING_CHECKS[0]]));
});

test('Stage 3.2.8 [Boundaries]: Exhaustive threshold tests across all numerical domains', () => {
  // SOL transfer fee
  assert.equal(evaluateSolanaTransferFeeFactor('enabled', 0, false).state, 'PASS');
  assert.equal(evaluateSolanaTransferFeeFactor('enabled', 0.01, false).factor, 0.4);
  assert.equal(evaluateSolanaTransferFeeFactor('enabled', 5, false).factor, 0.4);
  assert.equal(evaluateSolanaTransferFeeFactor('enabled', 5.01, false).state, 'FAIL');
  assert.equal(evaluateSolanaTransferFeeFactor('enabled', -1, false).state, 'UNAVAILABLE');
  assert.equal(evaluateSolanaTransferFeeFactor('enabled', NaN, false).state, 'UNAVAILABLE');
  // EVM tax & spread
  assert.equal(evaluateEvmTaxFactor(2, 2, false).state, 'PASS');
  assert.equal(evaluateEvmTaxFactor(2.01, 2, false).factor, 0.45);
  assert.equal(evaluateEvmTaxFactor(9.99, 6, false).factor, 0.45);
  assert.equal(evaluateEvmTaxFactor(10, 10, false).state, 'FAIL');
  assert.equal(evaluateEvmTaxFactor(0, 5, false).state, 'FAIL'); // spread === 5
  assert.equal(evaluateEvmTaxFactor(null, 0, false).state, 'UNAVAILABLE');
  // Holders
  assert.equal(evaluateHolderConcentrationFactor(24.99).state, 'PASS');
  assert.equal(evaluateHolderConcentrationFactor(25).factor, 0.4);
  assert.equal(evaluateHolderConcentrationFactor(49.99).factor, 0.4);
  assert.equal(evaluateHolderConcentrationFactor(50).state, 'FAIL');
  assert.equal(evaluateHolderConcentrationFactor(10, { isEvm: true, retainedCount: 7 }).factor, 0.6);
  assert.equal(evaluateHolderConcentrationFactor(10, { isEvm: true, retainedCount: 0 }).state, 'UNAVAILABLE');
  // Creator
  assert.equal(evaluateCreatorExposureFactor(4.99).state, 'PASS');
  assert.equal(evaluateCreatorExposureFactor(5).factor, 0.4);
  assert.equal(evaluateCreatorExposureFactor(14.99).factor, 0.4);
  assert.equal(evaluateCreatorExposureFactor(15).state, 'FAIL');
  // LP lock
  assert.equal(evaluateLpLockFactor(90).state, 'PASS');
  assert.equal(evaluateLpLockFactor(89.99).factor, 0.45);
  assert.equal(evaluateLpLockFactor(50).factor, 0.45);
  assert.equal(evaluateLpLockFactor(49.99).state, 'FAIL');
  // Pool share
  assert.equal(evaluatePoolShareFactor(0.6).state, 'PASS');
  assert.equal(evaluatePoolShareFactor(0.5999).factor, 0.5);
  assert.equal(evaluatePoolShareFactor(null).state, 'UNAVAILABLE');
  // Depth
  assert.equal(evaluateLiquidityDepthFactor(100_000).state, 'PASS');
  assert.equal(evaluateLiquidityDepthFactor(99_999.99).factor, 0.6);
  assert.equal(evaluateLiquidityDepthFactor(25_000).factor, 0.6);
  assert.equal(evaluateLiquidityDepthFactor(24_999.99).factor, 0.25);
  assert.equal(evaluateLiquidityDepthFactor(5_000).factor, 0.25);
  assert.equal(evaluateLiquidityDepthFactor(4_999.99).state, 'FAIL');
  assert.equal(evaluateLiquidityDepthFactor(-1).state, 'UNAVAILABLE');
  // MCap ratio
  assert.equal(evaluateMcapRatioFactor(50_000, 1_000_000).state, 'PASS');
  assert.equal(evaluateMcapRatioFactor(15_000, 1_000_000).factor, 0.5);
  assert.equal(evaluateMcapRatioFactor(14_999, 1_000_000).state, 'FAIL');
  assert.equal(evaluateMcapRatioFactor(10_000, 0).state, 'UNAVAILABLE');
  // Pool age
  assert.equal(evaluatePoolAgeFactor(604_800).state, 'PASS');
  assert.equal(evaluatePoolAgeFactor(604_799).factor, 0.5);
  assert.equal(evaluatePoolAgeFactor(86_400).factor, 0.5);
  assert.equal(evaluatePoolAgeFactor(86_399).state, 'FAIL');
  assert.equal(evaluatePoolAgeFactor(undefined).state, 'UNAVAILABLE');
  // Insiders & bundlers
  assert.equal(evaluateSolanaInsiderFactor({ insiderNetworksDetected: 0, bundlerHolderCount: 0, insiderSupplyPct: 1.99 }).state, 'PASS');
  assert.equal(evaluateSolanaInsiderFactor({ insiderNetworksDetected: 0, bundlerHolderCount: 1, insiderSupplyPct: 0 }).factor, 0.4);
  assert.equal(evaluateSolanaInsiderFactor({ insiderNetworksDetected: 0, bundlerHolderCount: 4, insiderSupplyPct: 0 }).factor, 0.4);
  assert.equal(evaluateSolanaInsiderFactor({ insiderNetworksDetected: 0, bundlerHolderCount: 5, insiderSupplyPct: 0 }).state, 'FAIL');
  assert.equal(evaluateSolanaInsiderFactor({ insiderNetworksDetected: 1, bundlerHolderCount: 0, insiderSupplyPct: 0 }).state, 'FAIL');
  assert.equal(evaluateSolanaInsiderFactor({ insiderNetworksDetected: null, bundlerHolderCount: null, insiderSupplyPct: null }).state, 'UNAVAILABLE');
});

// ---------------------------------------------------------------------------------------------
// 7. All 19 Worked Examples + Excluded Critical Rules Regression Suite
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.8 [Examples]: All 19 reconciled scenarios match exact math under CANDIDATE gates', () => {
  const G = CANDIDATE_OWNER_APPROVAL_GATES;
  const solBase = (obs, extra = {}) =>
    analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: obs, fetchedAt: NOW } },
        ...extra,
      },
      G
    );

  const evmBase = (obs, chain = 'ETHEREUM', extra = {}) =>
    analyzeTokenSecurity(
      {
        chain,
        resolvedFrom: 'evm_address',
        market: baseMarket({ chain, dexScreenerSlug: chain.toLowerCase(), tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: { ...obs, chain }, fetchedAt: NOW } },
        ...extra,
      },
      G
    );

  // 01 Complete SOL (unverified empty risks[] -> -18 W_eval -> 82/100, MEDIUM 89)
  const e01 = solBase(cleanSolObs());
  assert.equal(e01.coverage.weightEvaluated, 82);
  assert.equal(e01.rawEvaluatedScore, 100);
  assert.equal(e01.coverageAdjustedScore, 97);
  assert.equal(e01.finalScore, 89);
  assert.equal(e01.classification, 'MEDIUM');
  assert.equal(e01.confidence, 'MEDIUM');

  // 02 SOL missing LP & creator (64/100 -> 55-64% band -> HIGH 69, LOW conf)
  const e02 = solBase(cleanSolObs({ lpScopeState: 'unavailable', primaryPoolLpLockedPct: null, lpLockedPct: null, creatorAddress: null, creatorHoldingPct: null, creatorState: 'unavailable' }));
  assert.equal(e02.coverage.weightEvaluated, 64);
  assert.equal(e02.coverageAdjustedScore, 95);
  assert.equal(e02.finalScore, 69);
  assert.equal(e02.classification, 'HIGH');
  assert.equal(e02.confidence, 'LOW');

  // 03 ETH honeypot only (tax=0%)
  const e03 = evmBase(
    cleanEvmObs({
      isHoneypot: true,
      ownerAddress: null,
      canTakeBackOwnership: null,
      isProxy: null,
      hiddenOwner: null,
      selfdestruct: null,
      ownerChangeBalance: null,
      lpLockedPct: null,
      lpScopeState: 'unavailable',
      holderSummary: { ...cleanEvmObs().holderSummary, top10RetainedPct: null, retainedCount: 0 },
      topHoldersPct: null,
      creatorPercent: null,
      ownerPercent: null,
      transferPausable: null,
      isBlacklisted: null,
    }),
    'ETHEREUM',
    { market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR, marketCapUsd: null }) }
  );
  assert.equal(e03.coverage.weightEvaluated, 40);
  assert.equal(e03.rawEvaluatedScore, 80);
  assert.equal(e03.coverageAdjustedScore, 73);
  assert.equal(e03.finalScore, 35);
  assert.equal(e03.classification, 'CRITICAL');
  assert.equal(e03.confidence, 'LOW');
  assert.deepEqual(e03.criticalOverrides.map((o) => o.code), ['CRIT_HONEYPOT_CONFIRMED']);

  // 04 BASE closed source [F2]
  const e04 = evmBase(cleanEvmObs({ isOpenSource: false }), 'BASE');
  assert.equal(e04.coverage.weightEvaluated, 88);
  assert.equal(e04.rawEvaluatedScore, 94);
  assert.equal(e04.coverageAdjustedScore, 93);
  assert.equal(e04.finalScore, 89);
  assert.equal(e04.confidence, 'MEDIUM');

  // 05 SOL RugCheck outage
  const e05 = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket(),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'timeout' } },
    },
    G
  );
  assert.equal(e05.coverage.weightEvaluated, 15);
  assert.equal(e05.finalScore, null);
  assert.equal(e05.classification, 'UNVERIFIED');
  assert.equal(e05.confidence, 'LOW');

  // 06 SOL liq contradiction (Option A: no -15, no 79 cap, no lp_lock cross-downgrade; unverified risks[] -> 82/100)
  const e06 = solBase(cleanSolObs({ matchedPrimaryMarketLiquidityUsd: 12_000, primaryPoolLpLockedPct: 95, lpLockedPct: 95 }));
  assert.equal(e06.liquidityDiscrepancyState, 'confirmed_contradiction');
  assert.equal(e06.coverage.weightEvaluated, 82);
  assert.equal(e06.rawEvaluatedScore, 93);
  assert.equal(e06.coverageAdjustedScore, 90);
  assert.equal(e06.finalScore, 89);
  assert.equal(e06.confidence, 'LOW');

  // 07a ETH proxy + open + owner0 + reclaim=false -> unknown_ownership [F2, R5]
  const e07a = evmBase(cleanEvmObs({ isProxy: true }));
  assert.equal(e07a.ownershipState, 'unknown_ownership');
  assert.equal(e07a.coverage.weightEvaluated, 88);
  assert.equal(e07a.rawEvaluatedScore, 96);
  assert.equal(e07a.coverageAdjustedScore, 95);
  assert.equal(e07a.finalScore, 89);
  assert.equal(e07a.confidence, 'MEDIUM');

  // 07b ETH proxy + open + active owner [F2]
  const e07b = evmBase(cleanEvmObs({ isProxy: true, ownerAddress: EVM_ADDR }));
  assert.equal(e07b.ownershipState, 'verified_active_ownership');
  assert.equal(e07b.finalScore, 89);
  assert.equal(e07b.confidence, 'MEDIUM');

  // 07c ETH proxy + closed + active owner [F2] -> no 69 cap
  const e07c = evmBase(cleanEvmObs({ isProxy: true, isOpenSource: false, ownerAddress: EVM_ADDR }));
  assert.equal(e07c.rawEvaluatedScore, 86);
  assert.equal(e07c.coverageAdjustedScore, 85);
  assert.equal(e07c.finalScore, 85);
  assert.equal(e07c.classification, 'MEDIUM');

  // 07d ETH non-proxy + open + active owner [F2]
  const e07d = evmBase(cleanEvmObs({ isProxy: false, ownerAddress: EVM_ADDR }));
  assert.equal(e07d.rawEvaluatedScore, 96);
  assert.equal(e07d.coverageAdjustedScore, 95);
  assert.equal(e07d.finalScore, 95);
  assert.equal(e07d.classification, 'LOW RISK');
  assert.equal(e07d.confidence, 'HIGH');

  // 08 ETH selfdestruct + unknown_ownership [F2]
  const e08 = evmBase(cleanEvmObs({ selfdestruct: true, ownerAddress: null, canTakeBackOwnership: null }));
  assert.equal(e08.coverage.weightEvaluated, 82);
  assert.equal(e08.rawEvaluatedScore, 94);
  assert.equal(e08.coverageAdjustedScore, 92);
  assert.equal(e08.finalScore, 69);
  assert.equal(e08.classification, 'HIGH');
  assert.equal(e08.criticalOverrides.length, 0);

  // 09 ETH selfdestruct + proxy [F2]
  const e09 = evmBase(cleanEvmObs({ selfdestruct: true, isProxy: true }));
  assert.equal(e09.finalScore, 69);
  assert.equal(e09.criticalOverrides.length, 0);

  // 10 SOL 50% fee enable=null -> no CRITICAL; with unverified risks[] trading_risks is 0/20 -> UNVERIFIED
  const e10 = solBase(cleanSolObs({ transferFeeState: 'unknown_enabled', transferFeePct: null }));
  assert.equal(e10.coverage.weightEvaluated, 72);
  assert.equal(e10.coverageAdjustedScore, 96);
  assert.equal(e10.finalScore, null);
  assert.equal(e10.classification, 'UNVERIFIED');
  assert.equal(e10.confidence, 'LOW');
  assert.equal(e10.criticalOverrides.length, 0);

  // 11 ETH honeypot + outages [F2]
  const e11 = evmBase(
    cleanEvmObs({
      isHoneypot: true,
      lpLockedPct: null,
      lpScopeState: 'unavailable',
      holderSummary: { ...cleanEvmObs().holderSummary, top10RetainedPct: null, retainedCount: 0 },
      topHoldersPct: null,
      creatorPercent: null,
      ownerPercent: null,
    })
  );
  assert.equal(e11.coverage.weightEvaluated, 60);
  assert.equal(e11.rawEvaluatedScore, 87);
  assert.equal(e11.coverageAdjustedScore, 82);
  assert.equal(e11.finalScore, 35);
  assert.equal(e11.confidence, 'LOW');
  assert.equal(e11.criticalOverrides[0].findingConfidence, 'HIGH');

  // 12 ETH reclaim=true + owner0 [F2]
  const e12 = evmBase(cleanEvmObs({ canTakeBackOwnership: true }));
  assert.equal(e12.ownershipState, 'remaining_privileged_roles');
  assert.equal(e12.rawEvaluatedScore, 93);
  assert.equal(e12.coverageAdjustedScore, 92);
  assert.equal(e12.finalScore, 89);
  assert.equal(e12.classification, 'MEDIUM');

  // MO-1 proxy + hidden + selfdestruct [F2] -> single -5 check deduction, HIGH 69, MEDIUM conf
  const mo1 = evmBase(cleanEvmObs({ isProxy: true, hiddenOwner: true, selfdestruct: true, ownerAddress: EVM_ADDR }));
  assert.equal(mo1.checks.find((c) => c.checkId === 'auth_proxy_and_hidden_admin')?.contribution, 0);
  assert.equal(mo1.rawEvaluatedScore, 90);
  assert.equal(mo1.coverageAdjustedScore, 89);
  assert.equal(mo1.finalScore, 69);
  assert.equal(mo1.confidence, 'MEDIUM');

  // MO-2 transfer_pausable + anti_whale_mod [F2]
  const mo2 = evmBase(cleanEvmObs({ transferPausable: true, antiWhaleModifiable: true, ownerAddress: EVM_ADDR }));
  assert.equal(mo2.checks.find((c) => c.checkId === 'trade_transfer_restrictions')?.contribution, 0);
  assert.equal(mo2.finalScore, 69);

  // MO-3 sell20 + slippage_mod [F2]
  const mo3 = evmBase(cleanEvmObs({ sellTaxPct: 20, slippageModifiable: true, ownerAddress: EVM_ADDR }));
  assert.equal(mo3.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.contribution, 0);
  assert.equal(mo3.finalScore, 69);

  // MO-4 SOL split pool + contradiction (Option A; unverified risks[] -> 82/100)
  const mo4 = solBase(cleanSolObs({ matchedPrimaryMarketLiquidityUsd: 12_000, primaryPoolLpLockedPct: 95, lpLockedPct: 95 }), { primaryPoolSharePct: 0.4 });
  assert.equal(mo4.checks.find((c) => c.checkId === 'liq_primary_pool_and_consistency')?.contribution, 0);
  assert.equal(mo4.coverage.weightEvaluated, 82);
  assert.equal(mo4.rawEvaluatedScore, 93);
  assert.equal(mo4.finalScore, 89);
  assert.equal(mo4.confidence, 'LOW');

  // Excluded rules verification:
  // (a) SOL mint + freeze + LP < 50% MUST remain HIGH (no compound CRITICAL!; unverified risks[] -> W_eval=82, raw=70, adj=68)
  const noCompound = solBase(cleanSolObs({ mintAuthorityPresent: true, freezeAuthorityPresent: true, primaryPoolLpLockedPct: 20, lpLockedPct: 20 }));
  assert.equal(noCompound.criticalOverrides.length, 0);
  assert.equal(noCompound.finalScore, 68);
  assert.equal(noCompound.classification, 'HIGH');

  // (b) EVM ownerChangeBalance === true MUST apply HIGH 69 ceiling as ordinary FAIL without CRIT_BALANCE_MUTATION
  const noBalCrit = evmBase(cleanEvmObs({ ownerChangeBalance: true }));
  assert.equal(noBalCrit.criticalOverrides.length, 0);
  assert.equal(noBalCrit.finalScore, 69);
  assert.equal(noBalCrit.classification, 'HIGH');
  assert.equal(noBalCrit.appliedCeilings.some((c) => c.reason === 'owner_change_balance_capability' && c.maxScore === 69), true);
  assert.equal(noBalCrit.policyGaps.some((g) => g.policyId === 'P6' && g.disabledPolicy === 'CRIT_BALANCE_MUTATION'), true);
  assert.equal(noBalCrit.policyGapNotices.some((n) => n.includes('CRIT_BALANCE_MUTATION')), true);

  // (c) DEFAULT_SCANNER_POLICY_GATES keeps approval-gated rules disabled
  const gatedOff = analyzeTokenSecurity(
    {
      chain: 'ETHEREUM',
      resolvedFrom: 'evm_address',
      market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: cleanEvmObs({ sellTaxPct: 99 }), fetchedAt: NOW } },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(gatedOff.ownershipState, 'unknown_ownership');
  assert.equal(gatedOff.criticalOverrides.length, 0, 'EVM tax override must stay gated off until GoPlus units verified');
  assert.equal(gatedOff.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'UNAVAILABLE');
  assert.equal(gatedOff.policyGaps.some((g) => g.policyId === 'E1'), true);
});

// ---------------------------------------------------------------------------------------------
// 8. Stage 3.2.9 — Comprehensive Remediation & Policy-Gate Regression Suite
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.9 [ownerChangeBalance]: Matrix covers true/false/null/outage/multi-flag/ownership/conflict', () => {
  const runEvm = (obs, gates = CANDIDATE_OWNER_APPROVAL_GATES) =>
    analyzeTokenSecurity(
      {
        chain: 'ETHEREUM',
        resolvedFrom: 'evm_address',
        market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: obs, fetchedAt: NOW } },
      },
      gates
    );

  // true -> ordinary FAIL (0/5) + HIGH 69 ceiling, NO CRIT_BALANCE_MUTATION
  const oTrue = runEvm(cleanEvmObs({ ownerChangeBalance: true }));
  assert.equal(oTrue.checks.find((c) => c.checkId === 'auth_proxy_and_hidden_admin')?.state, 'FAIL');
  assert.equal(oTrue.checks.find((c) => c.checkId === 'auth_proxy_and_hidden_admin')?.contribution, 0);
  assert.equal(oTrue.finalScore, 69);
  assert.equal(oTrue.classification, 'HIGH');
  assert.equal(oTrue.criticalOverrides.length, 0);
  assert.equal(oTrue.appliedCeilings.some((c) => c.reason === 'owner_change_balance_capability' && c.maxScore === 69), true);

  // true under DEFAULT gates also caps at HIGH 69
  const oTrueDef = runEvm(cleanEvmObs({ ownerChangeBalance: true }), DEFAULT_SCANNER_POLICY_GATES);
  assert.equal(oTrueDef.finalScore, 69);
  assert.equal(oTrueDef.classification, 'HIGH');
  assert.equal(oTrueDef.criticalOverrides.length, 0);

  // false -> no ceiling, PASS
  const oFalse = runEvm(cleanEvmObs({ ownerChangeBalance: false }));
  assert.equal(oFalse.checks.find((c) => c.checkId === 'auth_proxy_and_hidden_admin')?.state, 'PASS');
  assert.equal(oFalse.appliedCeilings.some((c) => c.reason === 'owner_change_balance_capability'), false);
  assert.equal(oFalse.policyGaps.some((g) => g.policyId === 'P6'), false);

  // null -> no ceiling, UNAVAILABLE for auth_proxy_and_hidden_admin
  const oNull = runEvm(cleanEvmObs({ ownerChangeBalance: null }));
  assert.equal(oNull.checks.find((c) => c.checkId === 'auth_proxy_and_hidden_admin')?.state, 'UNAVAILABLE');
  assert.equal(oNull.appliedCeilings.some((c) => c.reason === 'owner_change_balance_capability'), false);

  // provider unavailable -> UNVERIFIED, no ceiling
  const oOutage = analyzeTokenSecurity(
    {
      chain: 'ETHEREUM',
      resolvedFrom: 'evm_address',
      market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'goplus', outcome: { status: 'timeout' } },
    },
    CANDIDATE_OWNER_APPROVAL_GATES
  );
  assert.equal(oOutage.classification, 'UNVERIFIED');
  assert.equal(oOutage.appliedCeilings.some((c) => c.reason === 'owner_change_balance_capability'), false);

  // Multiple related privileges true -> single -5 deduction on auth_proxy_and_hidden_admin, no CRIT_BALANCE_MUTATION
  const oMulti = runEvm(
    cleanEvmObs({
      ownerChangeBalance: true,
      isProxy: true,
      selfdestruct: true,
      hiddenOwner: false,
      ownerAddress: EVM_ADDR,
    })
  );
  assert.equal(oMulti.checks.find((c) => c.checkId === 'auth_proxy_and_hidden_admin')?.contribution, 0);
  assert.equal(oMulti.finalScore, 69);
  assert.equal(oMulti.classification, 'HIGH');
  assert.equal(oMulti.criticalOverrides.length, 0);

  // Active owner, unknown owner, burn owner (ownershipState = unknown due to flag), and conflicting (burn + reclaim=true)
  const oActive = runEvm(cleanEvmObs({ ownerChangeBalance: true, ownerAddress: EVM_ADDR }));
  assert.equal(oActive.ownershipState, 'verified_active_ownership');
  assert.equal(oActive.finalScore, 69);
  assert.equal(oActive.criticalOverrides.length, 0);

  const oUnknown = runEvm(cleanEvmObs({ ownerChangeBalance: true, ownerAddress: null }));
  assert.equal(oUnknown.ownershipState, 'unknown_ownership');
  assert.equal(oUnknown.finalScore, 69);
  assert.equal(oUnknown.criticalOverrides.length, 0);

  const oBurnFlag = runEvm(cleanEvmObs({ ownerChangeBalance: true, ownerAddress: EVM_ZERO }));
  assert.equal(oBurnFlag.ownershipState, 'unknown_ownership'); // R5: not renounced when capability flag is true
  assert.equal(oBurnFlag.finalScore, 69);
  assert.equal(oBurnFlag.criticalOverrides.length, 0);

  const oConflict = runEvm(cleanEvmObs({ ownerChangeBalance: true, ownerAddress: EVM_ZERO, canTakeBackOwnership: true }));
  assert.equal(oConflict.ownershipState, 'remaining_privileged_roles');
  assert.equal(oConflict.finalScore, 69);
  assert.equal(oConflict.criticalOverrides.length, 0);
});

test('Stage 3.2.9 [PolicyGates]: Immutability, isolated copies, individual toggles & E1 evidence dependency', () => {
  assert.equal(Object.isFrozen(DEFAULT_SCANNER_POLICY_GATES), true);
  assert.equal(Object.isFrozen(CANDIDATE_OWNER_APPROVAL_GATES), true);
  assert.equal(Object.values(DEFAULT_SCANNER_POLICY_GATES).every((v) => v === false), true);
  assert.equal(Object.values(CANDIDATE_OWNER_APPROVAL_GATES).every((v) => v === true), true);

  const custom = createScannerPolicyGates({ enableCandidateR1R5Ownership: true });
  assert.equal(Object.isFrozen(custom), true);
  assert.equal(custom.enableCandidateR1R5Ownership, true);
  assert.equal(custom.goPlusTaxUnitContractVerified, false);
  assert.equal(DEFAULT_SCANNER_POLICY_GATES.enableCandidateR1R5Ownership, false);

  const evmScan = (obs, gates) =>
    analyzeTokenSecurity(
      {
        chain: 'ETHEREUM',
        resolvedFrom: 'evm_address',
        market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: obs, fetchedAt: NOW } },
      },
      gates
    );

  // P1 alone
  const p1On = evmScan(cleanEvmObs(), createScannerPolicyGates({ enableCandidateR1R5Ownership: true }));
  assert.equal(p1On.ownershipState, 'verified_renounced_ownership');
  assert.equal(p1On.policyGaps.some((g) => g.policyId === 'P1'), false);
  assert.equal(p1On.policyGaps.some((g) => g.policyId === 'E1'), true);
  assert.equal(p1On.policyGaps.some((g) => g.policyId === 'P3'), true);

  // P2 alone (non-burn owner + reclaim=true)
  const p2Off = evmScan(cleanEvmObs({ ownerAddress: EVM_ADDR, canTakeBackOwnership: true }), DEFAULT_SCANNER_POLICY_GATES);
  assert.equal(p2Off.policyGaps.some((g) => g.policyId === 'P2'), true);
  assert.equal(p2Off.appliedCeilings.some((c) => c.reason === 'reclaim_ownership_capability'), false);
  const p2On = evmScan(cleanEvmObs({ ownerAddress: EVM_ADDR, canTakeBackOwnership: true }), createScannerPolicyGates({ enableUniversalReclaimMediumCap: true }));
  assert.equal(p2On.policyGaps.some((g) => g.policyId === 'P2'), false);
  assert.equal(p2On.appliedCeilings.some((c) => c.reason === 'reclaim_ownership_capability' && c.maxScore === 89), true);

  // P3 alone (EVM Option F2)
  const p3Off = evmScan(cleanEvmObs(), DEFAULT_SCANNER_POLICY_GATES);
  assert.equal(p3Off.checks.find((c) => c.checkId === 'liq_primary_pool_and_consistency')?.state, 'PASS');
  assert.equal(p3Off.policyGaps.some((g) => g.policyId === 'P3'), true);
  const p3On = evmScan(cleanEvmObs(), createScannerPolicyGates({ enableEvmOptionF2: true }));
  assert.equal(p3On.checks.find((c) => c.checkId === 'liq_primary_pool_and_consistency')?.state, 'UNAVAILABLE');
  assert.equal(p3On.policyGaps.some((g) => g.policyId === 'P3'), false);

  // P4 alone (Solana fallback LP)
  const solFallback = (gates) =>
    analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 2,
        sameChainAggregateLiquidityUsd: 250_000,
        primaryPoolSharePct: 0.8,
        securityOutcome: {
          provider: 'rugcheck',
          outcome: {
            status: 'ok',
            fetchedAt: NOW,
            data: cleanSolObs({
              lpScopeState: 'liquidity_fallback',
              primaryPoolLpLockedPct: null,
              fallbackPoolLpLockedPct: 85,
              lpLockedPct: 85,
            }),
          },
        },
      },
      gates
    );
  const p4Off = solFallback(DEFAULT_SCANNER_POLICY_GATES);
  assert.equal(p4Off.checks.find((c) => c.checkId === 'liq_lock_burn_ratio')?.state, 'WARN');
  assert.equal(p4Off.policyGaps.some((g) => g.policyId === 'P4'), true);
  const p4On = solFallback(createScannerPolicyGates({ enableStrictLpFallbackUnavailable: true }));
  assert.equal(p4On.checks.find((c) => c.checkId === 'liq_lock_burn_ratio')?.state, 'UNAVAILABLE');
  assert.equal(p4On.policyGaps.some((g) => g.policyId === 'P4'), false);

  // P5 alone (Solana clean except unknown_enabled transfer fee -> baseline HIGH, P5 gap emitted; P5 ON -> MEDIUM)
  const solP5 = (gates) =>
    analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: {
          provider: 'rugcheck',
          outcome: {
            status: 'ok',
            fetchedAt: NOW,
            data: cleanSolObs({ transferFeeState: 'unknown_enabled', transferFeePct: null }),
          },
        },
        verifiedSolanaMetadataRiskLevel: 'none',
        verifiedSolanaTransferRestrictionRiskLevel: 'none',
      },
      gates
    );
  const p5Off = solP5(DEFAULT_SCANNER_POLICY_GATES);
  assert.equal(p5Off.confidence, 'HIGH');
  assert.equal(p5Off.finalScore, 89);
  assert.equal(p5Off.policyGaps.some((g) => g.policyId === 'P5'), true);
  const p5On = solP5(createScannerPolicyGates({ enableDeterministicConfidencePolicy: true }));
  assert.equal(p5On.confidence, 'MEDIUM');
  assert.equal(p5On.finalScore, 89);
  assert.equal(p5On.policyGaps.some((g) => g.policyId === 'P5'), false);

  // E1 dependency: even with ALL other gates ON, goPlusTaxUnitContractVerified === false keeps tax UNAVAILABLE and blocks CRIT_PUNITIVE_TAX
  const e1Off = evmScan(
    cleanEvmObs({ buyTaxPct: 0, sellTaxPct: 90 }),
    createScannerPolicyGates({ ...CANDIDATE_OWNER_APPROVAL_GATES, goPlusTaxUnitContractVerified: false })
  );
  assert.equal(e1Off.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'UNAVAILABLE');
  assert.equal(e1Off.criticalOverrides.length, 0);
  assert.equal(e1Off.policyGaps.some((g) => g.policyId === 'E1' && g.resultIncomplete && g.classificationRestricted), true);

  const e1On = evmScan(
    cleanEvmObs({ buyTaxPct: 0, sellTaxPct: 90 }),
    createScannerPolicyGates({ goPlusTaxUnitContractVerified: true })
  );
  assert.equal(e1On.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'FAIL');
  assert.deepEqual(e1On.criticalOverrides.map((o) => o.code), ['CRIT_PUNITIVE_TAX']);
});

test('Stage 3.2.9 [GoPlusTax-17]: Normalizer covers all 17 required inputs + empty string strictly', () => {
  const cases = [
    [0, 'verified', 0],
    [0.01, 'verified', 1],
    [0.02, 'verified', 2],
    [0.10, 'verified', 10],
    [0.50, 'verified', 50],
    [1, 'verified', 100],
    [1.01, 'malformed', null],
    [2, 'malformed', null],
    [50, 'malformed', null],
    [100, 'malformed', null],
    [-0.01, 'malformed', null],
    [null, 'unavailable', null],
    [undefined, 'unavailable', null],
    [NaN, 'malformed', null],
    [Infinity, 'malformed', null],
    ['0.10', 'verified', 10],
    ['invalid', 'malformed', null],
    ['', 'unavailable', null],
  ];
  for (const [input, status, pct] of cases) {
    const res = normalizeGoPlusTax(input);
    assert.equal(res.status, status, `status mismatch for ${String(input)}`);
    assert.equal(res.percent, pct, `percent mismatch for ${String(input)}`);
  }
});

test('Stage 3.2.9 [Holders-Matrix]: Solana & EVM edge cases (10, >10, <10, burn #1, multi-LP, unknown, locker, empty, malformed, creator below top-K)', async () => {
  // Exactly 10 entries
  const exact10 = classifySolanaHolders(
    Array.from({ length: 10 }, (_, i) => ({ owner: `Sol10_${i}11111111111111111111111111111`, pct: 2 }))
  );
  assert.equal(exact10.retainedCount, 10);
  assert.equal(exact10.top10RetainedPct, 20);

  // Fewer than 10 entries
  const under10 = classifySolanaHolders([
    { owner: 'SolUnder1', pct: 12 },
    { owner: 'SolUnder2', pct: 8 },
  ]);
  assert.equal(under10.retainedCount, 2);
  assert.equal(under10.fewerThanEightRetained, true);
  assert.equal(under10.top10RetainedPct, 20);

  // First-ranked burn + multiple LP accounts + metadata locker + unclassified contract
  const mixed = classifySolanaHolders(
    [
      { owner: '11111111111111111111111111111111', pct: 35 }, // burn #1
      { owner: 'RaydiumPool1', pct: 12, label: 'Raydium V4 Pool' },
      { owner: 'OrcaPool2', pct: 8, label: 'Orca LP Pool' },
      { owner: 'StreamflowLock1', pct: 6, label: 'Streamflow Locker' },
      { owner: 'MysteryProg1', pct: 4, isProgram: true }, // unknown_contract -> RETAIN
      { owner: 'WalletA', pct: 3 },
    ],
    {}
  );
  assert.equal(mixed.excludedCount, 4);
  assert.equal(mixed.retainedCount, 2);
  assert.equal(mixed.unknownContractPct, 4);
  assert.equal(mixed.ordinaryWalletPct, 3);
  assert.equal(mixed.top10RetainedPct, 7);

  // Empty & malformed arrays
  assert.equal(classifySolanaHolders([]).sampleState, 'empty');
  assert.equal(classifySolanaHolders('not-array').sampleState, 'malformed');
  assert.equal(classifySolanaHolders([{ pct: 'bad' }]).sampleState, 'malformed');
  assert.equal(classifyEvmHolders([]).sampleState, 'empty');
  assert.equal(classifyEvmHolders([{ address: '0x1', percent: '99' }]).sampleState, 'malformed');
  assert.equal(classifyEvmHolders(null).sampleState, 'unavailable');

  // Creator below top-K (>=20 holders, minPct <= 2.0)
  const rcBelow = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        creator: 'CreatorBelowTopK11111111111111111111111111',
        topHolders: Array.from({ length: 20 }, (_, i) => ({
          owner: `Holder${i}11111111111111111111111111111`,
          pct: i === 19 ? 1.2 : 2.5,
        })),
        markets: [{ pubkey: SOL_PAIR, totalLiquidity: 200_000, lp: { lpLockedPct: 95 } }],
      }),
  });
  assert.equal(rcBelow.status, 'ok');
  assert.equal(rcBelow.data.creatorState, 'creator_below_top_k');
  assert.equal(rcBelow.data.creatorHoldingPct, null);
  assert.equal(rcBelow.data.creatorUpperBoundPct, 1.2);

  // EVM 0 retained entries -> UNAVAILABLE, never PASS
  const evmZero = analyzeTokenSecurity(
    {
      chain: 'ETHEREUM',
      resolvedFrom: 'evm_address',
      market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: {
        provider: 'goplus',
        outcome: {
          status: 'ok',
          fetchedAt: NOW,
          data: cleanEvmObs({
            topHoldersPct: null,
            holderSummary: classifyEvmHolders([{ address: EVM_DEAD, percent: '0.50' }]),
          }),
        },
      },
    },
    CANDIDATE_OWNER_APPROVAL_GATES
  );
  assert.equal(evmZero.checks.find((c) => c.checkId === 'hold_top10_concentration')?.state, 'UNAVAILABLE');
});

test('Stage 3.2.9 [PoolShare-Confidence-Case12]: Boundaries, invalid shares, Case 12 reconciliation & LOW RISK block', () => {
  // Pool share boundaries
  const shareCases = [
    [null, 'LOW', 'LOW'],
    [-0.01, 'LOW', 'LOW'],
    [0, 'MEDIUM', 'MEDIUM'],
    [0.35, 'MEDIUM', 'MEDIUM'],
    [0.5999, 'MEDIUM', 'MEDIUM'],
    [0.6, 'HIGH', 'HIGH'],
    [0.8, 'HIGH', 'HIGH'],
    [1, 'HIGH', 'HIGH'],
    [1.01, 'LOW', 'LOW'],
  ];
  for (const [share, expectedPoolConf, expectedScanConf] of shareCases) {
    const r = analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: share,
        securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: cleanSolObs(), fetchedAt: NOW } },
        verifiedSolanaMetadataRiskLevel: 'none',
        verifiedSolanaTransferRestrictionRiskLevel: 'none',
      },
      CANDIDATE_OWNER_APPROVAL_GATES
    );
    assert.equal(r.poolIdentificationConfidence, expectedPoolConf, `poolConf for share=${String(share)}`);
    assert.equal(r.confidence, expectedScanConf, `scanConf for share=${String(share)}`);
    if (expectedScanConf !== 'HIGH') {
      assert.notEqual(r.classification, 'LOW RISK', `share=${String(share)} must never return LOW RISK`);
    }
  }

  // Coverage boundaries + undefined/unrecognized confidence safety
  const baseConf = {
    classification: 'LOW RISK',
    isEvm: false,
    securityProviderStatus: 'ok',
    globalCoverage: 0.85,
    liquidityDiscrepancyState: 'consistent',
    primaryLiquidityUsd: 100_000,
    primaryPoolSharePct: 0.6,
    poolIdentificationConfidence: 'HIGH',
    lpScopeState: 'exact_primary_match',
    holderSampleState: 'complete',
    resolvedFrom: 'solana_address',
    isOpenSource: null,
    fewerThanEightRetained: false,
    isProxy: null,
    ownershipState: null,
    canTakeBackOwnership: null,
    transferFeeState: 'not_supported_spl',
    deterministicPolicyEnabled: true,
  };
  assert.equal(computeScanConfidence({ ...baseConf, globalCoverage: 0.54 }), 'LOW');
  assert.equal(computeScanConfidence({ ...baseConf, globalCoverage: 0.55 }), 'LOW');
  assert.equal(computeScanConfidence({ ...baseConf, globalCoverage: 0.6499 }), 'LOW');
  assert.equal(computeScanConfidence({ ...baseConf, globalCoverage: 0.65 }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...baseConf, globalCoverage: 0.8499 }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...baseConf, globalCoverage: 0.85 }), 'HIGH');
  assert.equal(computeScanConfidence({ ...baseConf, securityProviderStatus: 'timeout' }), 'LOW');
  assert.equal(computeScanConfidence({ ...baseConf, holderSampleState: 'malformed' }), 'LOW');
  assert.equal(computeScanConfidence({ ...baseConf, holderSampleState: 'unknown_state' }), 'LOW');
  assert.equal(computeScanConfidence({ ...baseConf, isEvm: true, isOpenSource: true, isProxy: null, ownershipState: 'verified_active_ownership' }), 'MEDIUM');
  assert.equal(computeScanConfidence({ ...baseConf, fewerThanEightRetained: true, deterministicPolicyEnabled: false }), 'HIGH');
  assert.equal(computeScanConfidence({ ...baseConf, fewerThanEightRetained: true, deterministicPolicyEnabled: true }), 'MEDIUM');

  // Case 12 reconciliation: reclaim finding has MEDIUM confidence; P5 ON downgrades overall confidence to MEDIUM while P5 OFF emits gap
  const case12Input = {
    chain: 'ETHEREUM',
    resolvedFrom: 'evm_address',
    market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
    marketFetchedAt: NOW,
    sameChainPoolCount: 1,
    sameChainAggregateLiquidityUsd: 200_000,
    primaryPoolSharePct: 1,
    securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: cleanEvmObs({ canTakeBackOwnership: true }), fetchedAt: NOW } },
  };
  const c12P5On = analyzeTokenSecurity(case12Input, CANDIDATE_OWNER_APPROVAL_GATES);
  assert.equal(c12P5On.ownershipState, 'remaining_privileged_roles');
  assert.equal(c12P5On.finalScore, 89);
  assert.equal(c12P5On.classification, 'MEDIUM');
  assert.equal(c12P5On.confidence, 'MEDIUM');
  assert.equal(c12P5On.checks.find((c) => c.checkId === 'auth_ownership_control')?.note?.includes('findingConfidence: MEDIUM'), true);

  const c12P5Off = analyzeTokenSecurity(
    case12Input,
    createScannerPolicyGates({ ...CANDIDATE_OWNER_APPROVAL_GATES, enableDeterministicConfidencePolicy: false })
  );
  assert.equal(c12P5Off.finalScore, 89);
  assert.equal(c12P5Off.confidence, 'HIGH');
  assert.equal(c12P5Off.policyGaps.some((g) => g.policyId === 'P5'), true);

  // §8.3: LOW RISK blocked whenever applicable confidence is non-HIGH under DEFAULT gates too
  const defPairUrl = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'dexscreener_pair_url',
      market: baseMarket(),
      marketFetchedAt: NOW,
      sameChainPoolCount: null,
      sameChainAggregateLiquidityUsd: null,
      primaryPoolSharePct: null,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: cleanSolObs(), fetchedAt: NOW } },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(defPairUrl.confidence, 'LOW');
  assert.equal(defPairUrl.finalScore, 89);
  assert.equal(defPairUrl.classification, 'MEDIUM');
});

test('Stage 3.2.9 [R1-R5 & Overrides & LedgerAudit]: Targeted ownership, overrides, and field audit', () => {
  const mk = (o) =>
    resolveOwnershipState({
      ownerType: o.ownerType ?? 'BURN',
      canTakeBackOwnership: o.reclaim ?? false,
      isProxy: o.proxy ?? false,
      hiddenOwner: o.hidden ?? false,
      ownerChangeBalance: o.bal ?? false,
      isMintable: o.mint ?? false,
      transferPausable: o.pause ?? false,
      slippageModifiable: o.slip ?? false,
      antiWhaleModifiable: o.aw ?? false,
    });
  assert.equal(mk({ proxy: true }), 'unknown_ownership');
  assert.equal(mk({ hidden: true }), 'unknown_ownership');
  assert.equal(mk({ reclaim: true }), 'remaining_privileged_roles');
  assert.equal(mk({ ownerType: 'NULL', reclaim: true }), 'unknown_ownership');
  assert.equal(mk({ ownerType: 'NONZERO' }), 'verified_active_ownership');
  assert.equal(mk({ ownerType: 'MALFORMED', reclaim: true }), 'unknown_ownership');
  assert.equal(mk({ ownerType: 'BURN', reclaim: true, proxy: false, hidden: true }), 'remaining_privileged_roles');

  // Narrow auth_ownership_control PASS note
  const narrowPass = analyzeTokenSecurity(
    {
      chain: 'ETHEREUM',
      resolvedFrom: 'evm_address',
      market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: cleanEvmObs(), fetchedAt: NOW } },
    },
    CANDIDATE_OWNER_APPROVAL_GATES
  );
  const passNote = narrowPass.checks.find((c) => c.checkId === 'auth_ownership_control')?.note ?? '';
  assert.equal(passNote.includes('does not independently verify absence of proxy admins'), true);

  // Critical overrides: true/false/null/malformed & selfdestruct RPC-gated
  const runEvm = (obs, extra = {}) =>
    analyzeTokenSecurity(
      {
        chain: 'ETHEREUM',
        resolvedFrom: 'evm_address',
        market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: obs, fetchedAt: NOW } },
        ...extra,
      },
      CANDIDATE_OWNER_APPROVAL_GATES
    );
  assert.deepEqual(runEvm(cleanEvmObs({ isHoneypot: true })).criticalOverrides.map((o) => o.code), ['CRIT_HONEYPOT_CONFIRMED']);
  assert.equal(runEvm(cleanEvmObs({ isHoneypot: null })).classification, 'UNVERIFIED');
  assert.deepEqual(runEvm(cleanEvmObs({ buyTaxPct: 50 })).criticalOverrides.map((o) => o.code), ['CRIT_PUNITIVE_TAX']);
  assert.equal(runEvm(cleanEvmObs({ buyTaxPct: 120 })).criticalOverrides.length, 0); // out-of-range rejected
  assert.deepEqual(runEvm(cleanEvmObs({ hiddenOwner: true, isMintable: true })).criticalOverrides.map((o) => o.code), ['CRIT_HIDDEN_OWNER_WITH_PRIVILEGE']);
  assert.equal(runEvm(cleanEvmObs({ hiddenOwner: true })).criticalOverrides.length, 0);
  assert.equal(runEvm(cleanEvmObs({ selfdestruct: true })).criticalOverrides.length, 0);
  assert.deepEqual(
    runEvm(cleanEvmObs({ selfdestruct: true }), { verifiedCallableSelfdestructPath: true, verifiedActiveController: true }).criticalOverrides.map((o) => o.code),
    ['CRIT_SELFDESTRUCT_ACTIVE']
  );

  // Solana transfer fee override only when enabled & 50..100
  const runSol = (obs) =>
    analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: obs, fetchedAt: NOW } },
      },
      CANDIDATE_OWNER_APPROVAL_GATES
    );
  assert.deepEqual(runSol(cleanSolObs({ transferFeeState: 'enabled', transferFeePct: 50 })).criticalOverrides.map((o) => o.code), ['CRIT_PUNITIVE_TAX']);
  assert.equal(runSol(cleanSolObs({ transferFeeState: 'disabled', transferFeePct: 90 })).criticalOverrides.length, 0);
  assert.equal(runSol(cleanSolObs({ transferFeeState: 'unknown_enabled', transferFeePct: 90 })).criticalOverrides.length, 0);
  assert.equal(runSol(cleanSolObs({ transferFeeState: 'enabled', transferFeePct: 105 })).criticalOverrides.length, 0);

  // Ledger field-to-check ownership audit
  const audit = auditScoringLedgerOwnership();
  assert.equal(audit.valid, true);
  assert.deepEqual(audit.duplicateOwners, []);
  assert.deepEqual(audit.unmappedCanonicalFields, []);
  assert.deepEqual(audit.unmappedInformationalFields, []);
  assert.deepEqual(audit.extraAuditFields, []);
  assert.equal(PROVIDER_FIELD_OWNERSHIP_AUDIT.length, 41);
});

test('Stage 3.2.9 [Examples-Default]: All 19 worked examples stay deterministic under DEFAULT gates', () => {
  const D = DEFAULT_SCANNER_POLICY_GATES;
  const solBase = (obs, extra = {}) =>
    analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: obs, fetchedAt: NOW } },
        ...extra,
      },
      D
    );
  const evmBase = (obs, chain = 'ETHEREUM', extra = {}) =>
    analyzeTokenSecurity(
      {
        chain,
        resolvedFrom: 'evm_address',
        market: baseMarket({ chain, dexScreenerSlug: chain.toLowerCase(), tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR }),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: { ...obs, chain }, fetchedAt: NOW } },
        ...extra,
      },
      D
    );

  // Verify key invariants across all 19 under DEFAULT gates (no E1/P1/P2/P3/P4/P5 leakage!)
  const e01 = solBase(cleanSolObs());
  assert.equal(e01.coverage.weightEvaluated, 82);
  assert.equal(e01.finalScore, 89);
  assert.equal(e01.classification, 'MEDIUM');
  const e02 = solBase(cleanSolObs({ lpScopeState: 'unavailable', primaryPoolLpLockedPct: null, lpLockedPct: null, creatorAddress: null, creatorHoldingPct: null, creatorState: 'unavailable' }));
  assert.equal(e02.coverage.weightEvaluated, 64);
  assert.equal(e02.finalScore, 69);
  assert.equal(e02.classification, 'HIGH');
  const e03 = evmBase(
    cleanEvmObs({
      isHoneypot: true, ownerAddress: null, canTakeBackOwnership: null, isProxy: null, hiddenOwner: null,
      selfdestruct: null, ownerChangeBalance: null, lpLockedPct: null, lpScopeState: 'unavailable',
      holderSummary: { ...cleanEvmObs().holderSummary, top10RetainedPct: null, retainedCount: 0 },
      topHoldersPct: null, creatorPercent: null, ownerPercent: null, transferPausable: null, isBlacklisted: null,
    }),
    'ETHEREUM',
    { market: baseMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum', tokenAddress: EVM_ADDR, pairAddress: EVM_PAIR, marketCapUsd: null }) }
  );
  assert.equal(e03.finalScore, 35);
  assert.equal(e03.classification, 'CRITICAL');
  const e04 = evmBase(cleanEvmObs({ isOpenSource: false }), 'BASE');
  assert.equal(e04.ownershipState, 'unknown_ownership');
  assert.equal(e04.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'UNAVAILABLE');
  assert.equal(e04.finalScore, 89);
  const e05 = analyzeTokenSecurity({
    chain: 'SOLANA', resolvedFrom: 'solana_address', market: baseMarket(), marketFetchedAt: NOW,
    sameChainPoolCount: 1, sameChainAggregateLiquidityUsd: 200_000, primaryPoolSharePct: 1,
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'timeout' } },
  }, D);
  assert.equal(e05.classification, 'UNVERIFIED');
  const e06 = solBase(cleanSolObs({ matchedPrimaryMarketLiquidityUsd: 12_000, primaryPoolLpLockedPct: 95, lpLockedPct: 95 }));
  assert.equal(e06.finalScore, 89);
  assert.equal(e06.confidence, 'LOW');
  const e07a = evmBase(cleanEvmObs({ isProxy: true }));
  assert.equal(e07a.finalScore, 89);
  const e07b = evmBase(cleanEvmObs({ isProxy: true, ownerAddress: EVM_ADDR }));
  assert.equal(e07b.ownershipState, 'unknown_ownership');
  assert.equal(e07b.finalScore, 89);
  const e07c = evmBase(cleanEvmObs({ isProxy: true, isOpenSource: false, ownerAddress: EVM_ADDR }));
  assert.equal(e07c.finalScore, 85);
  const e07d = evmBase(cleanEvmObs({ isProxy: false, ownerAddress: EVM_ADDR }));
  assert.equal(e07d.ownershipState, 'unknown_ownership');
  assert.equal(e07d.finalScore, 89);
  assert.equal(e07d.confidence, 'MEDIUM');
  const e08 = evmBase(cleanEvmObs({ selfdestruct: true, ownerAddress: null, canTakeBackOwnership: null }));
  assert.equal(e08.finalScore, 69);
  const e09 = evmBase(cleanEvmObs({ selfdestruct: true, isProxy: true }));
  assert.equal(e09.finalScore, 69);
  const e10 = solBase(cleanSolObs({ transferFeeState: 'unknown_enabled', transferFeePct: null }));
  assert.equal(e10.finalScore, null);
  assert.equal(e10.classification, 'UNVERIFIED');
  assert.equal(e10.criticalOverrides.length, 0);
  const e11 = evmBase(cleanEvmObs({
    isHoneypot: true, lpLockedPct: null, lpScopeState: 'unavailable',
    holderSummary: { ...cleanEvmObs().holderSummary, top10RetainedPct: null, retainedCount: 0 },
    topHoldersPct: null, creatorPercent: null, ownerPercent: null,
  }));
  assert.equal(e11.finalScore, 35);
  const e12 = evmBase(cleanEvmObs({ canTakeBackOwnership: true }));
  assert.equal(e12.finalScore, 89);
  const mo1 = evmBase(cleanEvmObs({ isProxy: true, hiddenOwner: true, selfdestruct: true, ownerAddress: EVM_ADDR }));
  assert.equal(mo1.finalScore, 69);
  const mo2 = evmBase(cleanEvmObs({ transferPausable: true, antiWhaleModifiable: true, ownerAddress: EVM_ADDR }));
  assert.equal(mo2.finalScore, 69);
  const mo3 = evmBase(cleanEvmObs({ sellTaxPct: 20, slippageModifiable: true, ownerAddress: EVM_ADDR }));
  assert.equal(mo3.finalScore, 69);
  const mo4 = solBase(cleanSolObs({ matchedPrimaryMarketLiquidityUsd: 12_000, primaryPoolLpLockedPct: 95, lpLockedPct: 95 }), { primaryPoolSharePct: 0.4 });
  assert.equal(mo4.finalScore, 89);
  assert.equal(mo4.confidence, 'LOW');
});

// ---------------------------------------------------------------------------------------------
// 9. Stage 3.2.11 — RugCheck Risk Evidence State, Analyzer Integrity & Live/Synthetic Fixtures
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.11 [RugCheck-State]: Preserves missing, null, empty, present, score, malformed & truncated without silent loss', async () => {
  // Omitted risks -> missing
  const missing = normalizeRugCheckRisks({ mint: SOL_MINT });
  assert.equal(missing.state, 'missing');
  assert.equal(missing.retainedCount, 0);
  assert.equal(missing.totalObserved, null);

  // Undefined risks -> missing
  const undef = normalizeRugCheckRisks({ mint: SOL_MINT, risks: undefined });
  assert.equal(undef.state, 'missing');

  // Null risks -> null
  const nul = normalizeRugCheckRisks({ mint: SOL_MINT, risks: null });
  assert.equal(nul.state, 'null');
  assert.equal(nul.retainedCount, 0);

  // Explicit empty array -> empty
  const empty = normalizeRugCheckRisks({ mint: SOL_MINT, risks: [] });
  assert.equal(empty.state, 'empty');
  assert.equal(empty.totalObserved, 0);
  assert.equal(empty.retainedCount, 0);

  // Non-array malformed -> malformed
  assert.equal(normalizeRugCheckRisks({ mint: SOL_MINT, risks: 'bad' }).state, 'malformed');
  assert.equal(normalizeRugCheckRisks({ mint: SOL_MINT, risks: {} }).state, 'malformed');

  // Populated with numeric & string score, plus null/invalid score
  const pop = normalizeRugCheckRisks({
    mint: SOL_MINT,
    risks: [
      { name: 'Fee config enabled', level: 'warn', score: 200, description: 'Mutable fee', value: '' },
      { name: 'String score', level: 'info', score: '75', description: null, value: 42 },
      { name: 'Bad score', level: null, score: 'NaN', description: null, value: null },
    ],
  });
  assert.equal(pop.state, 'present');
  assert.equal(pop.totalObserved, 3);
  assert.equal(pop.retainedCount, 3);
  assert.equal(pop.rejectedCount, 0);
  assert.equal(pop.truncated, false);
  assert.equal(pop.items[0].score, 200);
  assert.equal(pop.items[1].score, 75);
  assert.equal(pop.items[2].score, null);

  // Invalid entry among valid entries -> malformed (never empty success!)
  const mixedInvalid = normalizeRugCheckRisks({
    mint: SOL_MINT,
    risks: [
      { name: 'Valid', level: 'warn', score: 10 },
      { bad: true },
    ],
  });
  assert.equal(mixedInvalid.state, 'malformed');
  assert.equal(mixedInvalid.retainedCount, 1);
  assert.equal(mixedInvalid.rejectedCount, 1);
  assert.equal(mixedInvalid.totalObserved, 2);

  // Boundary counts: 1, 25, 26, 50, MAX_RUGCHECK_RISK_ITEMS (100), 105 (truncated)
  const mkRisks = (n) =>
    Array.from({ length: n }, (_, i) => ({
      name: `Risk ${i + 1}`,
      level: 'warn',
      score: i + 1,
      description: `d${i + 1}`,
      value: '',
    }));
  assert.equal(normalizeRugCheckRisks({ risks: mkRisks(1) }).state, 'present');
  const r25 = normalizeRugCheckRisks({ risks: mkRisks(25) });
  assert.equal(r25.state, 'present');
  assert.equal(r25.retainedCount, 25);
  const r26 = normalizeRugCheckRisks({ risks: mkRisks(26) });
  assert.equal(r26.state, 'present');
  assert.equal(r26.retainedCount, 26);
  assert.equal(r26.items[25].name, 'Risk 26', 'Entry past old 25-item slice MUST be preserved');
  const r50 = normalizeRugCheckRisks({ risks: mkRisks(50) });
  assert.equal(r50.state, 'present');
  assert.equal(r50.retainedCount, 50);
  const r100 = normalizeRugCheckRisks({ risks: mkRisks(MAX_RUGCHECK_RISK_ITEMS) });
  assert.equal(r100.state, 'present');
  assert.equal(r100.truncated, false);
  const r105 = normalizeRugCheckRisks({ risks: mkRisks(MAX_RUGCHECK_RISK_ITEMS + 5) });
  assert.equal(r105.state, 'truncated');
  assert.equal(r105.truncated, true);
  assert.equal(r105.totalObserved, MAX_RUGCHECK_RISK_ITEMS + 5);
  assert.equal(r105.retainedCount, MAX_RUGCHECK_RISK_ITEMS);

  // Through fetchRugCheckReport: public risks[] strips score while internal riskEvidence preserves it
  const rc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
        risks: mkRisks(27),
      }),
  });
  assert.equal(rc.status, 'ok');
  assert.equal(rc.data.risks.length, 27);
  assert.equal('score' in rc.data.risks[0], false);
  assert.equal(rc.data.riskEvidence.state, 'present');
  assert.equal(rc.data.riskEvidence.items[26].score, 27);
});

test('Stage 3.2.11 [RugCheck-Analyzer]: Both Solana risk checks refuse PASS for missing/null/malformed/truncated/empty/unknown', () => {
  const mkStateObs = (state, items = []) =>
    cleanSolObs({
      risks: items.map(({ name, level, description, value }) => ({ name, level, description, value })),
      unknownRisks: items.map(({ name, level, description, value }) => ({ name, level, description, value })),
      riskEvidence: {
        state,
        items,
        totalObserved: state === 'missing' || state === 'null' ? null : items.length,
        retainedCount: items.length,
        rejectedCount: state === 'malformed' ? 1 : 0,
        truncated: state === 'truncated',
      },
    });

  const nonPassStates = [
    ['missing', []],
    ['null', []],
    ['malformed', [{ name: 'Bad', level: 'warn', score: 1, description: null, value: null }]],
    ['truncated', [{ name: 'TooMany', level: 'warn', score: 1, description: null, value: null }]],
    ['empty', []],
    ['present', [{ name: 'Unknown Risk Name', level: 'mystery', score: 50, description: null, value: null }]],
  ];

  for (const [state, items] of nonPassStates) {
    const r = analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: mkStateObs(state, items), fetchedAt: NOW } },
      },
      DEFAULT_SCANNER_POLICY_GATES
    );
    const meta = r.checks.find((c) => c.checkId === 'auth_program_metadata_mutability');
    const tr = r.checks.find((c) => c.checkId === 'trade_transfer_restrictions');
    assert.equal(meta?.weight, 8);
    assert.equal(tr?.weight, 10);
    assert.equal(meta?.state, 'UNAVAILABLE', `metadata check must be UNAVAILABLE for ${state}`);
    assert.equal(tr?.state, 'UNAVAILABLE', `transfer check must be UNAVAILABLE for ${state}`);
    assert.equal(r.coverage.weightEvaluated, 82, `W_eval must drop by 18 for ${state}`);
  }

  // Missing riskEvidence object itself also refuses PASS
  const noEv = cleanSolObs();
  delete noEv.riskEvidence;
  const rNoEv = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket(),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: noEv, fetchedAt: NOW } },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(rNoEv.checks.find((c) => c.checkId === 'auth_program_metadata_mutability')?.state, 'UNAVAILABLE');
  assert.equal(rNoEv.checks.find((c) => c.checkId === 'trade_transfer_restrictions')?.state, 'UNAVAILABLE');
});

test('Stage 3.2.11 [Fixtures-Live-And-Synthetic]: Validates archived live RugCheck & GoPlus payloads and synthetic regressions', async () => {
  const fixtureRoot = path.resolve(process.cwd(), 'tests/fixtures/scanner');
  const readFixture = (rel) => JSON.parse(fs.readFileSync(path.join(fixtureRoot, rel), 'utf8'));

  // 1. Live RugCheck SPL (USDC, risks: [])
  const usdc = readFixture('rugcheck/live/solana-spl/usdc.json');
  assert.equal(usdc.metadata.evidenceType, 'LIVE_PROVIDER_RESPONSE');
  assert.match(usdc.metadata.payloadSha256, /^[0-9A-F]{64}$/);
  const rcUsdc = await fetchRugCheckReport('SOLANA', usdc.metadata.mint, {
    cooldowns: new Map(),
    fetch: async () => jsonRes(usdc.payload),
  });
  assert.equal(rcUsdc.status, 'ok');
  assert.equal(rcUsdc.data.riskEvidence.state, 'empty');
  assert.equal(rcUsdc.data.mintAuthorityPresent, true);
  assert.equal(rcUsdc.data.freezeAuthorityPresent, true);

  // 2. Live RugCheck Token-2022 (PYUSD empty, BERN populated)
  const pyusd = readFixture('rugcheck/live/solana-token-2022/pyusd.json');
  assert.equal(pyusd.metadata.evidenceType, 'LIVE_PROVIDER_RESPONSE');
  const rcPyusd = await fetchRugCheckReport('SOLANA', pyusd.metadata.mint, {
    cooldowns: new Map(),
    fetch: async () => jsonRes(pyusd.payload),
  });
  assert.equal(rcPyusd.status, 'ok');
  assert.equal(rcPyusd.data.riskEvidence.state, 'empty');
  assert.equal(rcPyusd.data.mintAuthorityPresent, true);
  assert.equal(rcPyusd.data.freezeAuthorityPresent, true);

  const bern = readFixture('rugcheck/live/solana-token-2022/bern.json');
  assert.equal(bern.metadata.evidenceType, 'LIVE_PROVIDER_RESPONSE');
  const rcBern = await fetchRugCheckReport('SOLANA', bern.metadata.mint, {
    cooldowns: new Map(),
    fetch: async () => jsonRes(bern.payload),
  });
  assert.equal(rcBern.status, 'ok');
  assert.equal(rcBern.data.mintAuthorityPresent, false);
  assert.equal(rcBern.data.freezeAuthorityPresent, false);
  assert.equal(rcBern.data.riskEvidence.state, 'present');
  assert.equal(rcBern.data.riskEvidence.items.length, 2);
  assert.equal(rcBern.data.riskEvidence.items[0].name, 'Fee config enabled');
  assert.equal(rcBern.data.riskEvidence.items[0].score, 200);
  assert.equal(rcBern.data.riskEvidence.items[1].name, 'Name Mismatch');
  assert.equal(rcBern.data.riskEvidence.items[1].score, 100);
  assert.equal('score' in rcBern.data.risks[0], false);

  const bernReport = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket({ tokenAddress: bern.metadata.mint }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: rcBern },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(bernReport.checks.find((c) => c.checkId === 'auth_program_metadata_mutability')?.state, 'UNAVAILABLE');
  assert.equal(bernReport.checks.find((c) => c.checkId === 'trade_transfer_restrictions')?.state, 'UNAVAILABLE');

  // 3. Synthetic RugCheck fixtures
  const synthExpect = [
    ['rugcheck/synthetic/risks-missing.json', 'missing'],
    ['rugcheck/synthetic/risks-null.json', 'null'],
    ['rugcheck/synthetic/risks-empty.json', 'empty'],
    ['rugcheck/synthetic/risks-malformed.json', 'malformed'],
    ['rugcheck/synthetic/risks-over-limit.json', 'truncated'],
  ];
  for (const [rel, expectedState] of synthExpect) {
    const fx = readFixture(rel);
    assert.equal(fx.metadata.evidenceType, 'SYNTHETIC_REGRESSION_CASE');
    const out = await fetchRugCheckReport('SOLANA', fx.payload.mint, {
      cooldowns: new Map(),
      fetch: async () => jsonRes(fx.payload),
    });
    assert.equal(out.status, 'ok', rel);
    assert.equal(out.data.riskEvidence.state, expectedState, rel);
  }

  // 4. Live GoPlus fixtures across ETH, BSC, BASE
  const gpLive = [
    ['goplus/live/ethereum/pepe.json', 'ETHEREUM', 'verified', 0, 'verified', 0],
    ['goplus/live/ethereum/floki.json', 'ETHEREUM', 'verified', 0.3, 'verified', 0.3],
    ['goplus/live/bnb/cake.json', 'BSC', 'unavailable', null, 'unavailable', null],
    ['goplus/live/bnb/floki.json', 'BSC', 'verified', 0.3, 'verified', 0.3],
    ['goplus/live/base/brett.json', 'BASE', 'verified', 0, 'verified', 0],
  ];
  for (const [rel, chain, buySt, buyPct, sellSt, sellPct] of gpLive) {
    const fx = readFixture(rel);
    assert.equal(fx.metadata.evidenceType, 'LIVE_PROVIDER_RESPONSE');
    assert.match(fx.metadata.payloadSha256, /^[0-9A-F]{64}$/);
    const out = await fetchGoPlusTokenSecurity(chain, fx.metadata.contractAddress, {
      cooldowns: new Map(),
      fetch: async () => jsonRes(fx.payload),
    });
    assert.equal(out.status, 'ok', rel);
    assert.equal(out.data.buyTax.status, buySt, `${rel} buyTax.status`);
    assert.equal(out.data.buyTaxPct, buyPct, `${rel} buyTaxPct`);
    assert.equal(out.data.sellTax.status, sellSt, `${rel} sellTax.status`);
    assert.equal(out.data.sellTaxPct, sellPct, `${rel} sellTaxPct`);
  }

  // 5. E1 remains disabled in DEFAULT_SCANNER_POLICY_GATES even though live GoPlus fixtures parse cleanly
  assert.equal(DEFAULT_SCANNER_POLICY_GATES.goPlusTaxUnitContractVerified, false);

  // 6. Synthetic GoPlus tax-boundaries fixture
  const gpSynth = readFixture('goplus/synthetic/tax-boundaries.json');
  assert.equal(gpSynth.metadata.evidenceType, 'SYNTHETIC_REGRESSION_CASE');
  for (const c of gpSynth.cases) {
    const r = normalizeGoPlusTax(c.input);
    assert.equal(r.status, c.expectedStatus);
    assert.equal(r.percent, c.expectedPercent);
  }
  assert.ok(crypto.createHash('sha256').update('ok').digest('hex').length === 64);
});

// ---------------------------------------------------------------------------------------------
// 10. Stage 3.2.12 — Live Transfer-Fee Alignment, Large-Report Bounds & Risk Taxonomy Protection
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.12 [TransferFee-Matrix]: Covers all 16 live/legacy/malformed/conflicting transfer-fee cases', async () => {
  const REVOKED = '11111111111111111111111111111111';
  const REAL_AUTH = 'BeRNwDN8aGHvxYRVhNyMkF1wsxuEeceux2xn5deFWyEe';

  const runCase = (rawReport, tokenProgram) => {
    const { evidence, legacy } = normalizeRugCheckTransferFeeEvidence(rawReport, tokenProgram);
    const report = analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket(),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: {
          provider: 'rugcheck',
          outcome: {
            status: 'ok',
            fetchedAt: NOW,
            data: cleanSolObs({
              tokenProgram,
              transferFeePct: legacy.percent,
              transferFeeState: legacy.state,
              transferFeeMaxFee: legacy.maxFee,
              transferFeeAuthorityMutable: legacy.authorityMutable,
              transferFeeEvidence: evidence,
            }),
          },
        },
        verifiedSolanaMetadataRiskLevel: 'none',
        verifiedSolanaTransferRestrictionRiskLevel: 'none',
      },
      DEFAULT_SCANNER_POLICY_GATES
    );
    const taxCheck = report.checks.find((c) => c.checkId === 'trade_tax_anomaly');
    return { evidence, legacy, report, taxCheck };
  };

  // 1. Current live schema pct: 0 on Token-2022 -> unknown / UNAVAILABLE (never PASS or 0%)
  const c1 = runCase({ transferFee: { pct: 0, maxAmount: 0, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c1.evidence.state, 'unknown');
  assert.equal(c1.evidence.normalizedPercent, null);
  assert.equal(c1.taxCheck?.state, 'UNAVAILABLE');
  assert.equal(c1.report.criticalOverrides.length, 0);
  assert.equal(c1.report.coverage.weightEvaluated, 90);
  assert.equal(c1.report.finalScore, 89);
  assert.equal(c1.report.confidence, 'HIGH');

  // 1b. Current live schema pct: 0 on legacy SPL -> not_supported_spl (protocol fact, not pct:0 alone)
  const c1Spl = runCase({ transferFee: { pct: 0, maxAmount: 0, authority: REVOKED } }, SOLANA_LEGACY_TOKEN_PROGRAM);
  assert.equal(c1Spl.evidence.state, 'not_supported_spl');
  assert.equal(c1Spl.taxCheck?.state, 'PASS');
  assert.equal(c1Spl.report.coverage.weightEvaluated, 100);

  // 2. Current live schema non-zero pct (5) on Token-2022 -> unknown / UNAVAILABLE, no CRIT
  const c2 = runCase({ transferFee: { pct: 5, maxAmount: 1000, authority: REAL_AUTH } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c2.evidence.state, 'unknown');
  assert.equal(c2.evidence.normalizedPercent, null);
  assert.equal(c2.taxCheck?.state, 'UNAVAILABLE');
  assert.equal(c2.report.criticalOverrides.length, 0);

  // 3. Missing transferFee on Token-2022 -> missing / UNAVAILABLE (never 0)
  const c3 = runCase({}, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c3.evidence.state, 'missing');
  assert.equal(c3.evidence.normalizedPercent, null);
  assert.equal(c3.taxCheck?.state, 'UNAVAILABLE');
  assert.equal(c3.report.coverage.weightEvaluated, 90);

  // 4. transferFee: null -> null / UNAVAILABLE (even on legacy SPL, never coerced to 0)
  const c4 = runCase({ transferFee: null }, SOLANA_LEGACY_TOKEN_PROGRAM);
  assert.equal(c4.evidence.state, 'null');
  assert.equal(c4.evidence.normalizedPercent, null);
  assert.equal(c4.taxCheck?.state, 'UNAVAILABLE');
  assert.equal(c4.report.criticalOverrides.length, 0);

  // 5. Missing pct -> unknown / UNAVAILABLE
  const c5 = runCase({ transferFee: { maxAmount: 0, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c5.evidence.state, 'unknown');
  assert.equal(c5.taxCheck?.state, 'UNAVAILABLE');

  // 6. pct: null -> null / UNAVAILABLE
  const c6 = runCase({ transferFee: { pct: null, maxAmount: 0, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c6.evidence.state, 'null');
  assert.equal(c6.taxCheck?.state, 'UNAVAILABLE');

  // 7. String percentage ("2.5") on Token-2022 -> unknown / UNAVAILABLE, rawPct preserved
  const c7 = runCase({ transferFee: { pct: '2.5', maxAmount: 100, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c7.evidence.state, 'unknown');
  assert.equal(c7.evidence.rawPct, '2.5');
  assert.equal(c7.taxCheck?.state, 'UNAVAILABLE');

  // 8. Negative percentage -> malformed / UNAVAILABLE
  const c8 = runCase({ transferFee: { pct: -1, maxAmount: 0, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c8.evidence.state, 'malformed');
  assert.equal(c8.evidence.normalizedPercent, null);
  assert.equal(c8.taxCheck?.state, 'UNAVAILABLE');

  // 9. Percentage above verified range (101) -> malformed / UNAVAILABLE (never clamped)
  const c9 = runCase({ transferFee: { pct: 101, maxAmount: 0, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c9.evidence.state, 'malformed');
  assert.equal(c9.evidence.normalizedPercent, null);
  assert.equal(c9.taxCheck?.state, 'UNAVAILABLE');
  assert.equal(c9.report.criticalOverrides.length, 0);

  // 10. Missing authority on Token-2022 -> unknown / UNAVAILABLE
  const c10 = runCase({ transferFee: { pct: 0, maxAmount: 0 } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c10.evidence.state, 'unknown');
  assert.equal(c10.taxCheck?.state, 'UNAVAILABLE');

  // 11. Null authority on Token-2022 -> unknown / UNAVAILABLE
  const c11 = runCase({ transferFee: { pct: 0, maxAmount: 0, authority: null } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c11.evidence.state, 'unknown');
  assert.equal(c11.taxCheck?.state, 'UNAVAILABLE');

  // 12. Malformed authority -> malformed / UNAVAILABLE
  const c12 = runCase({ transferFee: { pct: 0, maxAmount: 0, authority: 'not valid base58!' } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c12.evidence.state, 'malformed');
  assert.equal(c12.taxCheck?.state, 'UNAVAILABLE');

  // 13. Legacy schema with explicit enable: true / false
  const c13On = runCase({ transferFee: { pct: 5, enable: true, maxFee: 100, transferFeeConfigAuthority: null } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c13On.evidence.state, 'verified_enabled');
  assert.equal(c13On.evidence.normalizedPercent, 5);
  assert.equal(c13On.taxCheck?.state, 'WARN');
  assert.equal(c13On.taxCheck?.factor, 0.4);
  const c13Off = runCase({ transferFee: { pct: 5, enable: false, transferFeeConfigAuthority: null } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c13Off.evidence.state, 'verified_disabled');
  assert.equal(c13Off.taxCheck?.state, 'PASS');

  // 14. Conflicting legacy + current schema fields
  const c14 = runCase({ transferFee: { pct: 5, enable: true, maxFee: 10, maxAmount: 20, authority: REVOKED } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c14.evidence.state, 'conflicting');
  assert.equal(c14.evidence.schemaVariant, 'mixed_conflicting');
  assert.equal(c14.taxCheck?.state, 'UNAVAILABLE');
  assert.equal(c14.report.criticalOverrides.length, 0);

  // 15. Zero-like authority with non-zero pct conflicts on SPL, stays unknown on Token-2022
  const c15 = runCase({ transferFee: { pct: 2, maxAmount: 0, authority: REVOKED } }, SOLANA_LEGACY_TOKEN_PROGRAM);
  assert.equal(c15.evidence.state, 'conflicting');
  assert.equal(c15.taxCheck?.state, 'UNAVAILABLE');

  // 16. Unknown schema object
  const c16 = runCase({ transferFee: { schemaVersion: 99, mystery: true } }, SOLANA_TOKEN_2022_PROGRAM);
  assert.equal(c16.evidence.state, 'unknown');
  assert.equal(c16.evidence.schemaVariant, 'unknown');
  assert.equal(c16.taxCheck?.state, 'UNAVAILABLE');

  // Live BERN & FLUXB Token-2022 fixtures MUST NOT produce false PASS on trade_tax_anomaly!
  const fixtureRoot = path.resolve(process.cwd(), 'tests/fixtures/scanner');
  for (const rel of [
    'rugcheck/live/solana-token-2022/bern.json',
    'rugcheck/live/solana-token-2022/fluxb.json',
  ]) {
    const fx = JSON.parse(fs.readFileSync(path.join(fixtureRoot, rel), 'utf8'));
    assert.equal(fx.metadata.evidenceType, 'LIVE_PROVIDER_RESPONSE');
    const rc = await fetchRugCheckReport('SOLANA', fx.metadata.mint, {
      cooldowns: new Map(),
      fetch: async () => jsonRes(fx.payload),
    });
    assert.equal(rc.status, 'ok', rel);
    assert.equal(rc.data.reportSource, 'full_report');
    assert.equal(rc.data.transferFeeEvidence.state, 'unknown', `${rel} top-level pct:0 must stay unknown`);
    assert.equal(rc.data.transferFeePct, null, `${rel} must not fabricate 0%`);
    const rep = analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market: baseMarket({ tokenAddress: fx.metadata.mint }),
        marketFetchedAt: NOW,
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 200_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'rugcheck', outcome: rc },
      },
      DEFAULT_SCANNER_POLICY_GATES
    );
    assert.equal(rep.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'UNAVAILABLE', rel);
    assert.equal(rep.criticalOverrides.length, 0, rel);
  }
});

test('Stage 3.2.12 [LargeReport-And-Summary]: 6MB streaming cap enforced without speculative summary fallback; live summary fixtures validated', async () => {
  const MAX_RETAINED = 512 * 1024;
  const MAX_STREAM = 6 * 1024 * 1024;
  const makeSizedPayload = (targetBytes) => {
    const base = JSON.stringify({ mint: SOL_MINT, tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM, risks: [], pad: '' });
    const padLen = Math.max(0, targetBytes - Buffer.byteLength(base, 'utf8'));
    return JSON.stringify({ mint: SOL_MINT, tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM, risks: [], pad: 'a'.repeat(padLen) });
  };

  // Below 512 KB -> ok
  const below = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () => new Response(makeSizedPayload(1024), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
  assert.equal(below.status, 'ok');
  assert.equal(below.data.reportSource, 'full_report');

  // Exact retained boundary (512 KB) -> ok
  const exact = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () => new Response(makeSizedPayload(MAX_RETAINED), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  });
  assert.equal(exact.status, 'ok');

  // Above streaming boundary (6 MB + 1) -> rejected cleanly with single fetch (NO speculative summary fallback!)
  let fetchCalls = 0;
  const over = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () => {
      fetchCalls += 1;
      return new Response(makeSizedPayload(MAX_STREAM + 1), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  });
  assert.equal(over.status, 'oversized');
  assert.equal(over.maxBytes, MAX_STREAM);
  assert.equal(fetchCalls, 1, 'No speculative fallback fetch allowed');

  const overReport = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket(),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: over },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(overReport.classification, 'UNVERIFIED');
  assert.equal(overReport.confidence, 'LOW');
  assert.equal(overReport.finalScore, null);

  // Validate all 4 archived live /report/summary fixtures confirm missing full-report fields
  const fixtureRoot = path.resolve(process.cwd(), 'tests/fixtures/scanner/rugcheck/live/summary');
  for (const file of ['jup-summary.json', 'trump-summary.json', 'bonk-summary.json', 'bern-summary.json']) {
    const fx = JSON.parse(fs.readFileSync(path.join(fixtureRoot, file), 'utf8'));
    assert.equal(fx.metadata.evidenceType, 'LIVE_PROVIDER_RESPONSE');
    assert.match(fx.metadata.payloadSha256, /^[0-9A-F]{64}$/);
    const parsed = rugCheckSummarySchema.safeParse(fx.payload);
    assert.equal(parsed.success, true, `${file} must match dto.TokenCheckSummary`);
    for (const essential of ['mint', 'mintAuthority', 'freezeAuthority', 'topHolders', 'creator', 'markets', 'transferFee']) {
      assert.equal(essential in fx.payload, false, `${file} omits ${essential}`);
    }
  }

  // Malformed summary rejected
  assert.equal(rugCheckSummarySchema.safeParse({ risks: 'not-an-array' }).success, false);
});

test('Stage 3.2.12 [RiskTaxonomy-Protection]: All live risks, unknowns, duplicates & mixed arrays remain UNAVAILABLE with zero duplicate deductions', () => {
  const allCases = [
    { name: 'Fee config enabled', level: 'warn', score: 200, description: 'The owner can change the fees at any time', value: '' },
    { name: 'Name Mismatch', level: 'warn', score: 100, description: 'Token name does not match the file metadata', value: 'Token: "BonkEarn", File: "BonkEarnZz9"' },
    { name: 'Mutable metadata', level: 'warn', score: 100, description: 'Token metadata can be changed by the owner', value: '' },
    { name: 'Top 10 holders high ownership', level: 'danger', score: 8799, description: 'The top 10 users hold more than 70% token supply', value: '' },
    { name: 'Single holder ownership', level: 'danger', score: 6314, description: 'One user holds a large amount of the token supply', value: '63.14%' },
    { name: 'High ownership', level: 'danger', score: 1369, description: 'The top users hold more than 80% token supply', value: '' },
    { name: 'Unseen Risk XYZ', level: 'unknown_sev', score: 'bad', description: null, value: '' },
    { name: 'Duplicate Risk', level: 'warn', score: NaN, description: '', value: '' },
    { name: 'Duplicate Risk', level: 'warn', score: Infinity, description: '', value: '' },
  ];

  const ev = normalizeRugCheckRisks({ risks: allCases });
  // Zod v4 rejects non-finite NaN / Infinity numeric scores -> conservatively marks state malformed (zero dropped silently)
  assert.equal(ev.state, 'malformed');
  assert.equal(ev.totalObserved, allCases.length);
  assert.equal(ev.retainedCount, 7);
  assert.equal(ev.rejectedCount, 2);
  assert.equal(ev.items[6].score, null);

  // Missing risk name / missing level
  const missingName = normalizeRugCheckRisks({ risks: [{ level: 'warn', score: 10 }] });
  assert.equal(missingName.state, 'malformed');
  assert.equal(missingName.rejectedCount, 1);

  const missingLevel = normalizeRugCheckRisks({ risks: [{ name: 'No Level', score: 10 }] });
  assert.equal(missingLevel.state, 'present');
  assert.equal(missingLevel.items[0].level, null);

  const rep = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket(),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: {
        provider: 'rugcheck',
        outcome: {
          status: 'ok',
          fetchedAt: NOW,
          data: cleanSolObs({ riskEvidence: ev }),
        },
      },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(rep.checks.find((c) => c.checkId === 'auth_program_metadata_mutability')?.state, 'UNAVAILABLE');
  assert.equal(rep.checks.find((c) => c.checkId === 'trade_transfer_restrictions')?.state, 'UNAVAILABLE');
  assert.equal(rep.coverage.weightEvaluated, 82);
  assert.equal(auditScoringLedgerOwnership().valid, true);
});

// ---------------------------------------------------------------------------------------------
// 11. Stage 3.2.13 — Authoritative Token-2022 `token_extensions.transferFeeConfig` & Epoch Source
// ---------------------------------------------------------------------------------------------
test('Stage 3.2.13 [Token2022-Live-Fixtures]: USDC, PYUSD, BERN & FLUXB parse accurately across epochs', async () => {
  const fixtureRoot = path.resolve(process.cwd(), 'tests/fixtures/scanner/rugcheck/live');
  const load = (rel) => JSON.parse(fs.readFileSync(path.join(fixtureRoot, rel), 'utf8'));

  // USDC (classic SPL)
  const usdc = load('solana-spl/usdc.json');
  const rcUsdc = await fetchRugCheckReport('SOLANA', usdc.metadata.mint, {
    cooldowns: new Map(),
    currentEpoch: BigInt(1119),
    fetch: async () => jsonRes(usdc.payload),
  });
  assert.equal(rcUsdc.status, 'ok');
  assert.equal(rcUsdc.data.token2022TransferFee.state, 'unsupported');
  assert.equal(rcUsdc.data.transferFeeState, 'not_supported_spl');

  // PYUSD (Token-2022, 0 bps, active config authority)
  const pyusd = load('solana-token-2022/pyusd.json');
  const rcPyusdNoEpoch = await fetchRugCheckReport('SOLANA', pyusd.metadata.mint, {
    cooldowns: new Map(),
    fetch: async () => jsonRes(pyusd.payload),
  });
  assert.equal(rcPyusdNoEpoch.data.token2022TransferFee.state, 'unknown');
  assert.equal(rcPyusdNoEpoch.data.token2022TransferFee.selectedConfiguration, null);

  const rcPyusd = await fetchRugCheckReport('SOLANA', pyusd.metadata.mint, {
    cooldowns: new Map(),
    currentEpoch: BigInt(1119),
    fetch: async () => jsonRes(pyusd.payload),
  });
  assert.equal(rcPyusd.data.token2022TransferFee.state, 'verified_zero_fee');
  assert.equal(rcPyusd.data.token2022TransferFee.selectedConfiguration, 'newer');
  assert.equal(rcPyusd.data.token2022TransferFee.activeBasisPoints, 0);
  assert.equal(rcPyusd.data.token2022TransferFee.activePercent, 0);
  assert.equal(rcPyusd.data.token2022TransferFee.transferFeeConfigAuthority, '2apBGMsS6ti9RyF5TwQTDswXBWskiJP2LD4cUEDqYJjk');

  const pyusdRep = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket({ tokenAddress: pyusd.metadata.mint }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: rcPyusd },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(pyusdRep.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'PASS');
  assert.equal(pyusdRep.limitations.some((l) => l.includes('transferFeeConfigAuthority remains non-null')), true);

  // BERN (Token-2022, older=624/420bps, newer=698/269bps; top-level 0 MUST NOT override!)
  const bern = load('solana-token-2022/bern.json');
  const bernBefore = await fetchRugCheckReport('SOLANA', bern.metadata.mint, {
    cooldowns: new Map(),
    currentEpoch: BigInt(697),
    fetch: async () => jsonRes(bern.payload),
  });
  assert.equal(bernBefore.data.token2022TransferFee.state, 'verified_enabled');
  assert.equal(bernBefore.data.token2022TransferFee.selectedConfiguration, 'older');
  assert.equal(bernBefore.data.token2022TransferFee.activeBasisPoints, 420);
  assert.equal(bernBefore.data.token2022TransferFee.activePercent, 4.2);
  assert.equal(bernBefore.data.token2022TransferFee.activeMaximumFee, '3906250000000000000');
  assert.equal(bernBefore.data.token2022TransferFee.topLevelConflict, true);

  const bernAt = await fetchRugCheckReport('SOLANA', bern.metadata.mint, {
    cooldowns: new Map(),
    currentEpoch: BigInt(698),
    fetch: async () => jsonRes(bern.payload),
  });
  assert.equal(bernAt.data.token2022TransferFee.selectedConfiguration, 'newer');
  assert.equal(bernAt.data.token2022TransferFee.activeBasisPoints, 269);
  assert.equal(bernAt.data.token2022TransferFee.activePercent, 2.69);

  const bernAfter = await fetchRugCheckReport('SOLANA', bern.metadata.mint, {
    cooldowns: new Map(),
    currentEpoch: BigInt(1119),
    fetch: async () => jsonRes(bern.payload),
  });
  assert.equal(bernAfter.data.token2022TransferFee.selectedConfiguration, 'newer');
  assert.equal(bernAfter.data.token2022TransferFee.activeBasisPoints, 269);

  const bernRep = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: baseMarket({ tokenAddress: bern.metadata.mint }),
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 200_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: bernAfter },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(bernRep.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'WARN');
  assert.equal(bernRep.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.factor, 0.4);
  assert.equal(bernRep.criticalOverrides.length, 0);

  // FLUXB (Token-2022, 300 bps, null config auth, active withdraw auth)
  const fluxb = load('solana-token-2022/fluxb.json');
  const rcFluxb = await fetchRugCheckReport('SOLANA', fluxb.metadata.mint, {
    cooldowns: new Map(),
    currentEpoch: BigInt(1119),
    fetch: async () => jsonRes(fluxb.payload),
  });
  assert.equal(rcFluxb.data.token2022TransferFee.state, 'verified_enabled');
  assert.equal(rcFluxb.data.token2022TransferFee.selectedConfiguration, 'newer');
  assert.equal(rcFluxb.data.token2022TransferFee.activeBasisPoints, 300);
  assert.equal(rcFluxb.data.token2022TransferFee.activePercent, 3);
  assert.equal(rcFluxb.data.token2022TransferFee.activeMaximumFee, '50000000000000');
  assert.equal(rcFluxb.data.token2022TransferFee.transferFeeConfigAuthority, null);
  assert.equal(rcFluxb.data.token2022TransferFee.withdrawWithheldAuthority, 'LPF354oHyPWL7BoMRySPQLwfvUyqPBWpwC4R7atptrD');
  assert.equal(rcFluxb.data.token2022TransferFee.topLevelConflict, true);
});

test('Stage 3.2.13 [Token2022-Boundaries-Precision-Authorities-EpochRPC]: Exhaustive validation & safety checks', async () => {
  const VALID_AUTH = 'BeRNwDN8aGHvxYRVhNyMkF1wsxuEeceux2xn5deFWyEe';
  const OTHER_AUTH = 'LPF354oHyPWL7BoMRySPQLwfvUyqPBWpwC4R7atptrD';
  const mkCfg = (o = {}) => ({
    transferFeeConfigAuthority: VALID_AUTH,
    withdrawWithheldAuthority: OTHER_AUTH,
    withheldAmount: '0',
    olderTransferFee: { epoch: 100, maximumFee: '100', transferFeeBasisPoints: 100 },
    newerTransferFee: { epoch: 200, maximumFee: '200', transferFeeBasisPoints: 269 },
    ...o,
  });

  // Epoch selector boundaries
  assert.equal(selectActiveTransferFee({ olderTransferFee: { epoch: BigInt(10) }, newerTransferFee: { epoch: BigInt(20) } }, BigInt(19)).selected, 'older');
  assert.equal(selectActiveTransferFee({ olderTransferFee: { epoch: BigInt(10) }, newerTransferFee: { epoch: BigInt(20) } }, BigInt(20)).selected, 'newer');
  assert.equal(selectActiveTransferFee({ olderTransferFee: { epoch: BigInt(10) }, newerTransferFee: { epoch: BigInt(20) } }, BigInt(21)).selected, 'newer');

  // Missing / null / invalid / unsafe / conflicting epochs
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg(), SOLANA_TOKEN_2022_PROGRAM, undefined).state, 'unknown');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg(), SOLANA_TOKEN_2022_PROGRAM, null).state, 'unknown');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg(), SOLANA_TOKEN_2022_PROGRAM, BigInt(-1)).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg(), SOLANA_TOKEN_2022_PROGRAM, Number.MAX_SAFE_INTEGER + 1).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg(), SOLANA_TOKEN_2022_PROGRAM, 10.5).state, 'malformed');
  assert.equal(
    normalizeToken2022TransferFeeConfig(
      mkCfg({
        olderTransferFee: { epoch: 300, maximumFee: 0, transferFeeBasisPoints: 0 },
        newerTransferFee: { epoch: 200, maximumFee: 0, transferFeeBasisPoints: 0 },
      }),
      SOLANA_TOKEN_2022_PROGRAM,
      BigInt(250)
    ).state,
    'conflicting'
  );
  assert.equal(normalizeToken2022TransferFeeConfig({ ...mkCfg(), olderTransferFee: undefined }, SOLANA_TOKEN_2022_PROGRAM, BigInt(250)).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig({ ...mkCfg(), newerTransferFee: undefined }, SOLANA_TOKEN_2022_PROGRAM, BigInt(250)).state, 'malformed');

  // Basis points & precision tests
  for (const [bps, expectedPct, expectedState] of [
    [0, 0, 'verified_zero_fee'],
    [1, 0.01, 'verified_enabled'],
    [100, 1, 'verified_enabled'],
    [269, 2.69, 'verified_enabled'],
    [300, 3, 'verified_enabled'],
    [420, 4.2, 'verified_enabled'],
    [10000, 100, 'verified_enabled'],
  ]) {
    const r = normalizeToken2022TransferFeeConfig(
      mkCfg({ newerTransferFee: { epoch: 200, maximumFee: '18446744073709551615', transferFeeBasisPoints: bps } }),
      SOLANA_TOKEN_2022_PROGRAM,
      BigInt(200)
    );
    assert.equal(r.state, expectedState, `bps=${bps}`);
    assert.equal(r.activePercent, expectedPct, `pct for bps=${bps}`);
    assert.equal(r.activeMaximumFee, '18446744073709551615', 'u64 max decimal precision preserved');
  }
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ newerTransferFee: { epoch: 200, maximumFee: 0, transferFeeBasisPoints: 10001 } }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ newerTransferFee: { epoch: 200, maximumFee: 0, transferFeeBasisPoints: -1 } }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ newerTransferFee: { epoch: 200, maximumFee: -5, transferFeeBasisPoints: 0 } }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ newerTransferFee: { epoch: 200, maximumFee: '12.34', transferFeeBasisPoints: 0 } }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'malformed');

  // Authorities & conflicts
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ transferFeeConfigAuthority: null }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'verified_enabled');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ withdrawWithheldAuthority: null }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).withdrawWithheldAuthority, null);
  assert.equal(normalizeToken2022TransferFeeConfig({ ...mkCfg(), transferFeeConfigAuthority: undefined }, SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'malformed');
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg({ transferFeeConfigAuthority: 'bad auth!' }), SOLANA_TOKEN_2022_PROGRAM, BigInt(200)).state, 'malformed');
  assert.equal(
    normalizeToken2022TransferFeeConfig(
      mkCfg({ newerTransferFee: { epoch: 200, maximumFee: 0, transferFeeBasisPoints: 0 } }),
      SOLANA_TOKEN_2022_PROGRAM,
      BigInt(200),
      { pct: 20, maxAmount: 0, authority: VALID_AUTH }
    ).state,
    'conflicting',
    'Higher top-level pct must escalate to conflicting rather than picking favorable 0%'
  );
  assert.equal(
    normalizeToken2022TransferFeeConfig(
      mkCfg(),
      SOLANA_TOKEN_2022_PROGRAM,
      BigInt(200),
      { pct: 2.69, maxAmount: 0, authority: OTHER_AUTH }
    ).state,
    'conflicting',
    'Conflicting non-placeholder top-level authority must escalate'
  );
  assert.equal(normalizeToken2022TransferFeeConfig(mkCfg(), 'UnknownProgram1111111111111111111111111111', BigInt(200)).state, 'unknown');

  // Solana mainnet epoch RPC provider tests
  assert.equal(isMainnetSolanaRpcUrl('https://api.mainnet-beta.solana.com'), true);
  assert.equal(isMainnetSolanaRpcUrl('https://api.devnet.solana.com'), false);
  assert.equal(isMainnetSolanaRpcUrl('https://api.testnet.solana.com'), false);
  assert.equal(isMainnetSolanaRpcUrl('http://localhost:8899'), false);

  const epochOk = await fetchSolanaCurrentEpoch({
    env: { SOLANA_RPC: 'https://api.mainnet-beta.solana.com' },
    fetch: async () => jsonRes({ jsonrpc: '2.0', result: { absoluteSlot: 483799831, epoch: 1119, slotIndex: 391831, slotsInEpoch: 432000 }, id: 1 }),
  });
  assert.equal(epochOk.status, 'ok');
  assert.equal(epochOk.data, BigInt(1119));

  const epochDevnet = await fetchSolanaCurrentEpoch({
    env: { SOLANA_RPC: 'https://api.devnet.solana.com' },
    fetch: async () => { throw new Error('Should not be called'); },
  });
  assert.equal(epochDevnet.status, 'unavailable');

  const epochRpcErr = await fetchSolanaCurrentEpoch({
    env: { SOLANA_RPC: 'https://api.mainnet-beta.solana.com' },
    fetch: async () => jsonRes({ jsonrpc: '2.0', error: { code: -32000, message: 'err' }, id: 1 }),
  });
  assert.equal(epochRpcErr.status, 'unavailable');

  const epochBad = await fetchSolanaCurrentEpoch({
    env: { SOLANA_RPC: 'https://api.mainnet-beta.solana.com' },
    fetch: async () => jsonRes({ jsonrpc: '2.0', result: { absoluteSlot: 1, epoch: -5, slotIndex: 0, slotsInEpoch: 10 }, id: 1 }),
  });
  assert.equal(epochBad.status, 'malformed');

  const epoch500 = await fetchSolanaCurrentEpoch({
    env: { SOLANA_RPC: 'https://api.mainnet-beta.solana.com' },
    fetch: async () => new Response('fail', { status: 500 }),
  });
  assert.equal(epoch500.status, 'http_error');

  // Epoch RPC failure must NOT fail the entire RugCheck scan
  const rcFallbackEpoch = await fetchRugCheckReport('SOLANA', 'CKfatsPMUf8SkiURsDXs7eK6GWb4Jsd6UDbs7twMCWxo', {
    cooldowns: new Map(),
    getCurrentEpoch: async () => ({ status: 'timeout' }),
    fetch: async () => jsonRes(JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'tests/fixtures/scanner/rugcheck/live/solana-token-2022/bern.json'), 'utf8')).payload),
  });
  assert.equal(rcFallbackEpoch.status, 'ok');
  assert.equal(rcFallbackEpoch.data.token2022TransferFee.state, 'unknown');
  assert.equal(rcFallbackEpoch.data.transferFeePct, null);
});
