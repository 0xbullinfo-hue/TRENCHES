import assert from 'node:assert/strict';
import test from 'node:test';
import { SOLANA_TOKEN_2022_PROGRAM, SOLANA_LEGACY_TOKEN_PROGRAM } from '@/lib/scanner/normalizers';
import { analyzeTokenSecurity, DEFAULT_SCANNER_POLICY_GATES } from '@/server/scanner/analyzer';
import { fetchDexScreenerPaidStatus } from '@/server/scanner/providers/dexscreener';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import {
  buildPublicScanReport,
  buildTradeDecision,
  DEX_PAID_DISCLAIMER,
  LOW_RISK_NOTICE,
} from '@/server/scanner/public-report';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const FEE_AUTH = 'FeeAuthSecret111111111111111111111111111111';
const WITHDRAW_AUTH = 'WithdrawAuthSecret1111111111111111111111111';

const FORBIDDEN_SUBSTRINGS = [
  'transferfee',
  'transfer fee',
  'transfer-fee',
  'token-2022',
  'token2022',
  'currentepoch',
  'current epoch',
  'epoch 750',
  'withheldamount',
  'withheld amount',
  'oldertransferfee',
  'newertransferfee',
  'transferfeeconfig',
  'withdraw_withheld',
  'withdrawwithheld',
  'trade_tax_anomaly',
  'auth_mint_control',
  'auth_freeze_authority',
  'liq_usd_depth',
  'hold_top10_concentration',
  'trade_honeypot_execution',
  'launch_insider_networks',
  'policygap',
  'rawEvaluatedScore',
  'coverageAdjustedScore',
  'riskEvidence',
  'unknownRisks',
  'FeeAuthSecret',
  'WithdrawAuthSecret',
  'bps',
  'E1',
];

function assertNoForbiddenPublicFields(payload, label) {
  const json = JSON.stringify(payload);
  const lower = json.toLowerCase();
  for (const needle of FORBIDDEN_SUBSTRINGS) {
    assert.equal(
      lower.includes(needle.toLowerCase()),
      false,
      `${label}: public payload must not contain "${needle}"`
    );
  }
  assert.equal('rawEvaluatedScore' in payload.assessment, false);
  assert.equal('coverageAdjustedScore' in payload.assessment, false);
  assert.equal('policyGaps' in payload.assessment, false);
  assert.equal('appliedCeilings' in payload.assessment, false);
  assert.equal('key' in payload.cache, false, 'Must not expose internal cache key');
}

function makeSolMarket(overrides = {}) {
  return {
    chain: 'SOLANA',
    dexScreenerSlug: 'solana',
    tokenAddress: SOL_MINT,
    pairAddress: SOL_PAIR,
    pairUrl: 'https://dexscreener.com/solana/pair',
    dexId: 'raydium',
    name: 'Example Sol Token',
    symbol: 'EXSOL',
    quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    quoteSymbol: 'USDC',
    priceUsd: 0.0125,
    liquidityUsd: 350_000,
    marketCapUsd: 3_500_000,
    fdvUsd: 3_500_000,
    volume24hUsd: 120_000,
    priceChange24hPct: 14.5,
    pairCreatedAt: '2026-10-01T00:00:00.000Z',
    pairAgeSeconds: 6_912_000,
    imageUrl: null,
    websites: ['https://example.com'],
    socials: [{ type: 'twitter', url: 'https://x.com/example' }],
    ...overrides,
  };
}

function makeEvmMarket(overrides = {}) {
  return {
    chain: 'BASE',
    dexScreenerSlug: 'base',
    tokenAddress: EVM_ADDR,
    pairAddress: EVM_PAIR,
    pairUrl: 'https://dexscreener.com/base/pair',
    dexId: 'uniswap_v2',
    name: 'Example Base Token',
    symbol: 'EXBASE',
    quoteAddress: '0x4200000000000000000000000000000000000006',
    quoteSymbol: 'WETH',
    priceUsd: 1.5,
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    fdvUsd: 2_500_000,
    volume24hUsd: 250_000,
    priceChange24hPct: -4.2,
    pairCreatedAt: '2026-09-01T00:00:00.000Z',
    pairAgeSeconds: 9_500_000,
    imageUrl: null,
    websites: ['javascript:alert(1)', 'https://base-example.com'],
    socials: [],
    ...overrides,
  };
}

test('Stage 4 Unit [1/5]: Token-2022 25% active transfer fee still scores internally while public report hides all fee/epoch/authority details', () => {
  const solObs = {
    mint: SOL_MINT,
    mintAuthorityPresent: false,
    freezeAuthorityPresent: false,
    creatorAddress: 'Creator111111111111111111111111111111111111',
    creatorHoldingPct: 2.5,
    transferFeePct: 25,
    transferFeeState: 'enabled',
    transferFeeMaxFee: '1000000',
    transferFeeAuthorityMutable: true,
    totalHolders: 1420,
    topHoldersPct: 22.4,
    lpLockedPct: 95,
    lpScopeState: 'exact_primary_match',
    totalMarketLiquidityUsd: 350_000,
    matchedPrimaryMarketLiquidityUsd: 350_000,
    insiderNetworksDetected: 0,
    bundlerHolderCount: 1,
    marketTypes: ['raydium'],
    tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
    creatorState: 'verified_known',
    creatorUpperBoundPct: null,
    holderSummary: {
      sampleState: 'complete',
      providerReturnedCount: 12,
      classifiedCount: 12,
      excludedCount: 2,
      retainedCount: 10,
      truncated: false,
      fewerThanEightRetained: false,
      ordinaryWalletPct: 22.4,
      unknownContractPct: 0,
      top10RetainedPct: 22.4,
      retainedHolders: [
        { address: 'Top1', percentage: 6.85, classification: 'ordinary_wallet', verified: true },
        { address: 'Top2', percentage: 3.1, classification: 'ordinary_wallet', verified: true },
      ],
      excludedHolders: [
        { address: SOL_PAIR, percentage: 18, classification: 'verified_liquidity_pool', verified: true },
        { address: 'Burn1', percentage: 5, classification: 'verified_burn', verified: true },
      ],
    },
    token2022TransferFee: {
      state: 'verified_enabled',
      currentEpoch: '750',
      selectedConfiguration: 'newer',
      activeEpoch: '750',
      activeBasisPoints: 2500,
      activePercent: 25,
      activeMaximumFee: '1000000',
      olderTransferFee: { epoch: '740', basisPoints: 100, maximumFee: '500000' },
      newerTransferFee: { epoch: '750', basisPoints: 2500, maximumFee: '1000000' },
      transferFeeConfigAuthority: FEE_AUTH,
      withdrawWithheldAuthority: WITHDRAW_AUTH,
      withheldAmount: '42000',
      topLevelConflict: false,
      limitation: null,
    },
    risks: [{ name: 'Transfer Fee Enabled', level: 'warn', description: '25% fee', value: '25%' }],
    riskEvidence: { state: 'present', items: [], totalObserved: 1, retainedCount: 1, rejectedCount: 0, truncated: false },
  };

  const market = makeSolMarket();
  const analysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 2,
      sameChainAggregateLiquidityUsd: 400_000,
      primaryPoolSharePct: 0.875,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: solObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );

  // Internal Token-2022 fee scoring remains 100% active
  const internalFeeCheck = analysis.checks.find((c) => c.checkId === 'trade_tax_anomaly');
  assert.ok(internalFeeCheck);
  assert.equal(internalFeeCheck.state, 'FAIL');
  assert.ok(analysis.appliedCeilings.some((c) => c.reason === 'solana_transfer_fee_gte_10_pct' && c.maxScore === 69));
  assert.equal(analysis.classification, 'HIGH');

  const report = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market,
    sameChainPoolCount: 2,
    primaryPoolSharePct: 0.875,
    paidStatus: {
      status: 'ok',
      data: { descriptiveOnly: true, hasApprovedOrder: true, orders: [{ type: 'tokenProfile', status: 'approved', paymentTimestamp: 1 }] },
      fetchedAt: '2026-12-20T12:00:00.000Z',
    },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: solObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis,
  });

  // Public projection preserves HIGH classification & surfaces trading risk without fee/epoch/authority details
  assert.equal(report.assessment.classification, 'HIGH');
  assert.ok(report.assessment.score !== null && report.assessment.score <= 69);
  assert.equal(report.holders.top10ConcentrationPct, 22.4);
  assert.equal(report.holders.largestHolderPct, 6.85);
  assert.equal(report.holders.creatorConcentrationPct, 2.5);
  assert.equal(report.holders.excludedSystemHoldersCount, 2);
  assert.equal(report.liquidity.dexPaidStatus.status, 'paid');
  assert.equal(report.liquidity.dexPaidStatus.approvedOrderCount, 1);
  assert.equal(report.liquidity.dexPaidStatus.disclaimer, DEX_PAID_DISCLAIMER);
  assert.equal(report.liquidity.liquidityToMcapRatioPct, 10);
  assert.equal(report.liquidity.primaryPoolSharePct, 87.5);
  const solRiskCard = report.tradingRisks.checks.find((c) => c.id === 'solana_trading_risk');
  assert.ok(solRiskCard, 'Solana trading execution risk card must be surfaced publicly');
  assert.equal(solRiskCard.status, 'FAIL');
  assert.equal(solRiskCard.summary, 'Significant trading risk detected.');
  const solRiskIndicator = report.tradingRisks.indicators.find((i) => i.id === 'trading_execution_risk');
  assert.equal(solRiskIndicator?.value, 'High Risk');
  assert.equal(solRiskIndicator?.status, 'FAIL');
  assert.ok(report.assessment.keyFindings.some((f) => f.id === 'solana_trading_risk'));
  assertNoForbiddenPublicFields(report, 'Solana Token-2022 25% fee');
});

test('Stage 4 Unit [2/5]: Solana >=50% punitive Token-2022 fee triggers CRITICAL internally with neutral public alert', () => {
  const solObs = {
    mint: SOL_MINT,
    mintAuthorityPresent: false,
    freezeAuthorityPresent: false,
    creatorAddress: null,
    creatorHoldingPct: null,
    transferFeePct: 60,
    transferFeeState: 'enabled',
    totalHolders: 500,
    topHoldersPct: 30,
    lpLockedPct: 90,
    lpScopeState: 'exact_primary_match',
    totalMarketLiquidityUsd: 350_000,
    matchedPrimaryMarketLiquidityUsd: 350_000,
    insiderNetworksDetected: 0,
    bundlerHolderCount: 0,
    marketTypes: ['raydium'],
    tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
    token2022TransferFee: {
      state: 'verified_enabled',
      currentEpoch: '750',
      selectedConfiguration: 'newer',
      activeEpoch: '750',
      activeBasisPoints: 6000,
      activePercent: 60,
      activeMaximumFee: '999999999',
      olderTransferFee: null,
      newerTransferFee: { epoch: '750', basisPoints: 6000, maximumFee: '999999999' },
      transferFeeConfigAuthority: FEE_AUTH,
      withdrawWithheldAuthority: WITHDRAW_AUTH,
      withheldAmount: '0',
      topLevelConflict: false,
      limitation: null,
    },
    risks: [],
  };

  const market = makeSolMarket();
  const analysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 350_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: solObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );

  assert.equal(analysis.classification, 'CRITICAL');
  assert.equal(analysis.criticalOverrides.some((o) => o.code === 'CRIT_PUNITIVE_TAX'), true);

  const report = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'disabled' },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: solObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis,
  });

  assert.equal(report.assessment.classification, 'CRITICAL');
  assert.equal(report.assessment.criticalAlerts.length, 1);
  assert.equal(report.assessment.criticalAlerts[0].title, 'Critical Trading Risk Detected');
  const critCard = report.tradingRisks.checks.find((c) => c.id === 'solana_trading_risk');
  assert.ok(critCard, 'CRITICAL Solana trading execution risk card must be surfaced publicly');
  assert.equal(critCard.status, 'FAIL');
  assert.equal(critCard.summary, 'Critical trading risk detected.');
  const critIndicator = report.tradingRisks.indicators.find((i) => i.id === 'trading_execution_risk');
  assert.equal(critIndicator?.value, 'Critical Risk');
  assert.equal(critIndicator?.status, 'FAIL');
  assertNoForbiddenPublicFields(report, 'Solana Token-2022 60% fee CRITICAL');
});

test('Stage 4 Unit [3/5]: Complete EVM report sanitizes URLs, exposes indicators, and keeps E1 tax UNAVAILABLE without mentioning E1', () => {
  const evmObs = {
    chain: 'BASE',
    chainId: '8453',
    contractAddress: EVM_ADDR,
    tokenName: 'Example Base Token',
    tokenSymbol: 'EXBASE',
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
    ownerAddress: '0x0000000000000000000000000000000000000000',
    creatorAddress: '0x3333333333333333333333333333333333333333',
    ownerPercent: null,
    creatorPercent: 1.2,
    holderCount: 850,
    topHoldersPct: 18.5,
    lpHolderCount: 3,
    lpLockedPct: 98,
    lpScopeState: 'exact_primary_match',
    transferPausable: false,
    slippageModifiable: false,
    cannotBuy: false,
    cannotSellAll: false,
    tradingCooldown: false,
    holderSummary: {
      sampleState: 'complete',
      providerReturnedCount: 10,
      classifiedCount: 10,
      excludedCount: 1,
      retainedCount: 9,
      truncated: false,
      fewerThanEightRetained: false,
      ordinaryWalletPct: 18.5,
      unknownContractPct: 0,
      top10RetainedPct: 18.5,
      retainedHolders: [
        { address: '0xaaa', percentage: 4.5, classification: 'ordinary_wallet', verified: true },
      ],
      excludedHolders: [],
    },
  };

  const market = makeEvmMarket();
  const analysis = analyzeTokenSecurity(
    {
      chain: 'BASE',
      resolvedFrom: 'evm_address',
      market,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 500_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: evmObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );

  const report = buildPublicScanReport({
    chain: 'BASE',
    canonicalAddress: EVM_ADDR,
    resolvedFrom: 'evm_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'ok', data: { descriptiveOnly: true, hasApprovedOrder: false, orders: [] }, fetchedAt: '2026-12-20T12:00:00.000Z' },
    securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: evmObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis,
  });

  assert.deepEqual(report.overview.websites, ['https://base-example.com/']);
  assert.equal(report.liquidity.dexName, 'Uniswap V2');
  assert.equal(report.liquidity.dexPaidStatus.status, 'not_detected');
  assert.equal(report.liquidity.liquidityToMcapRatioPct, 20);
  assert.equal(report.holders.largestHolderPct, 4.5);
  assert.equal(report.holders.creatorConcentrationPct, 1.2);
  const taxCheck = report.tradingRisks.checks.find((c) => c.id === 'evm_trading_tax');
  assert.equal(taxCheck?.status, 'UNAVAILABLE');
  assert.equal(report.assessment.lowRiskNotice, report.assessment.classification === 'LOW RISK' ? LOW_RISK_NOTICE : null);
  assertNoForbiddenPublicFields(report, 'EVM Base complete');
});

test('Stage 4 Unit [4/5]: EVM honeypot override yields CRITICAL with plain-language what/why/risk alert', () => {
  const evmObs = {
    chain: 'ETHEREUM',
    chainId: '1',
    contractAddress: EVM_ADDR,
    tokenName: 'Trap',
    tokenSymbol: 'TRAP',
    isOpenSource: true,
    isProxy: false,
    isMintable: false,
    canTakeBackOwnership: false,
    ownerChangeBalance: false,
    hiddenOwner: false,
    selfdestruct: false,
    externalCall: false,
    isHoneypot: true,
    isBlacklisted: false,
    isWhitelisted: false,
    buyTaxPct: null,
    sellTaxPct: null,
    ownerAddress: null,
    creatorAddress: null,
    ownerPercent: null,
    creatorPercent: null,
    holderCount: null,
    topHoldersPct: null,
    lpHolderCount: null,
    lpLockedPct: null,
  };

  const market = makeEvmMarket({ chain: 'ETHEREUM', dexScreenerSlug: 'ethereum' });
  const analysis = analyzeTokenSecurity(
    {
      chain: 'ETHEREUM',
      resolvedFrom: 'evm_address',
      market,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 500_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: evmObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );

  const report = buildPublicScanReport({
    chain: 'ETHEREUM',
    canonicalAddress: EVM_ADDR,
    resolvedFrom: 'evm_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'fail' },
    securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: evmObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis,
  });

  assert.equal(report.assessment.classification, 'CRITICAL');
  assert.equal(report.assessment.criticalAlerts[0].title, 'Confirmed Honeypot Behavior');
  assert.equal(report.holders.top10ConcentrationPct, null);
  assert.equal(report.holders.creatorConcentrationPct, null);
  assert.equal(report.holders.creatorState, 'unavailable');
  assertNoForbiddenPublicFields(report, 'EVM honeypot CRITICAL');
});

test('Stage 4 Unit [5/5]: Partial/malformed/oversized security provider produces UNVERIFIED with score null and safe notice', () => {
  const market = makeSolMarket();
  for (const outcome of [
    { status: 'malformed' },
    { status: 'timeout' },
    { status: 'rate_limited', retryAfter: 30 },
    { status: 'unavailable', reason: 'secret upstream stack trace' },
  ]) {
    const analysis = analyzeTokenSecurity(
      {
        chain: 'SOLANA',
        resolvedFrom: 'solana_address',
        market,
        marketFetchedAt: '2026-12-20T12:00:00.000Z',
        sameChainPoolCount: 1,
        sameChainAggregateLiquidityUsd: 350_000,
        primaryPoolSharePct: 1,
        securityOutcome: { provider: 'rugcheck', outcome },
        nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
      },
      DEFAULT_SCANNER_POLICY_GATES
    );

    const report = buildPublicScanReport({
      chain: 'SOLANA',
      canonicalAddress: SOL_MINT,
      resolvedFrom: 'solana_address',
      cacheHit: false,
      cacheTtlSeconds: 30,
      scannedAt: '2026-12-20T12:00:00.000Z',
      market,
      sameChainPoolCount: 1,
      primaryPoolSharePct: 1,
      paidStatus: { status: 'unavailable', reason: 'skipped' },
      securityOutcome: { provider: 'rugcheck', outcome },
      analysis,
    });

    assert.equal(report.assessment.completeness, 'partial');
    assert.equal(report.assessment.classification, 'UNVERIFIED');
    assert.equal(report.assessment.score, null);
    assert.ok(report.assessment.providerNotice && report.assessment.providerNotice.length > 10);
    assert.equal(JSON.stringify(report).includes('secret upstream stack trace'), false);
    assert.equal(report.holders.top10ConcentrationPct, null);
    assert.equal(report.holders.creatorConcentrationPct, null);
    assertNoForbiddenPublicFields(report, `Solana partial ${outcome.status}`);
  }
  assert.ok(SOLANA_LEGACY_TOKEN_PROGRAM);
});

test('Stage 4.1 Unit [6/6]: Moderate Token-2022 fee shows elevated WARN and unknown fee evidence stays UNAVAILABLE (never PASS)', () => {
  const market = makeSolMarket();

  // Case A: Moderate 3% active Token-2022 fee -> WARN / Elevated trading risk detected.
  const modObs = {
    mint: SOL_MINT,
    mintAuthorityPresent: false,
    freezeAuthorityPresent: false,
    creatorAddress: null,
    creatorHoldingPct: null,
    transferFeePct: 3,
    transferFeeState: 'enabled',
    totalHolders: 1000,
    topHoldersPct: 20,
    lpLockedPct: 95,
    lpScopeState: 'exact_primary_match',
    totalMarketLiquidityUsd: 350_000,
    matchedPrimaryMarketLiquidityUsd: 350_000,
    insiderNetworksDetected: 0,
    bundlerHolderCount: 0,
    marketTypes: ['raydium'],
    tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
    token2022TransferFee: {
      state: 'verified_enabled',
      currentEpoch: '750',
      selectedConfiguration: 'newer',
      activeEpoch: '750',
      activeBasisPoints: 300,
      activePercent: 3,
      activeMaximumFee: '500000',
      olderTransferFee: null,
      newerTransferFee: { epoch: '750', basisPoints: 300, maximumFee: '500000' },
      transferFeeConfigAuthority: FEE_AUTH,
      withdrawWithheldAuthority: WITHDRAW_AUTH,
      withheldAmount: '0',
      topLevelConflict: false,
      limitation: null,
    },
    risks: [],
  };
  const modAnalysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 350_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: modObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  const modReport = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: modObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis: modAnalysis,
  });
  const modCard = modReport.tradingRisks.checks.find((c) => c.id === 'solana_trading_risk');
  assert.equal(modCard?.status, 'WARN');
  assert.equal(modCard?.summary, 'Elevated trading risk detected.');
  assert.equal(
    modReport.tradingRisks.indicators.find((i) => i.id === 'trading_execution_risk')?.value,
    'Elevated Risk'
  );
  assertNoForbiddenPublicFields(modReport, 'Solana Token-2022 3% WARN');

  // Case B: Unknown/missing Token-2022 fee evidence -> UNAVAILABLE (never false PASS)
  const unkObs = {
    ...modObs,
    transferFeePct: null,
    transferFeeState: 'unavailable',
    token2022TransferFee: {
      state: 'unknown',
      currentEpoch: null,
      selectedConfiguration: null,
      activeEpoch: null,
      activeBasisPoints: null,
      activePercent: null,
      activeMaximumFee: null,
      olderTransferFee: null,
      newerTransferFee: null,
      transferFeeConfigAuthority: null,
      withdrawWithheldAuthority: null,
      withheldAmount: null,
      topLevelConflict: false,
      limitation: 'Current epoch unavailable for Token-2022 fee selection.',
    },
  };
  const unkAnalysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 350_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: unkObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  const unkReport = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: unkObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis: unkAnalysis,
  });
  const unkCard = unkReport.tradingRisks.checks.find((c) => c.id === 'solana_trading_risk');
  assert.equal(unkCard?.status, 'UNAVAILABLE');
  assert.equal(unkCard?.summary, 'Trading risk could not be fully verified.');
  assert.notEqual(unkCard?.status, 'PASS');
  assert.ok(unkReport.assessment.unavailableAreas.some((a) => a.title === 'Trading Execution Risk'));
  assertNoForbiddenPublicFields(unkReport, 'Solana Token-2022 unknown UNAVAILABLE');
});

test('Trade Analysis [Decision & Metrics]: All 4 verdicts, HIGH/CRITICAL/incomplete safeguards, bundlerHoldingPct, and bondingCurve extraction', async () => {
  const baseMarket = makeEvmMarket();

  // 1. Clean complete HIGH-confidence LOW RISK EVM token -> TRADEABLE (or PROCEED WITH CAUTION if coverage ceiling applies)
  const cleanTradeDecision = buildTradeDecision({
    classification: 'LOW RISK',
    confidence: 'HIGH',
    completeness: 'complete',
    score: 94,
    coverageRatio: 0.9,
    liquidityDiscrepancyState: 'consistent',
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    lpLockedPct: 98,
    top10ConcentrationPct: 14,
    counts: { pass: 11, warn: 0, fail: 0, unavailable: 1 },
    criticalAlerts: [],
    keyFindings: [],
    unavailableAreas: [],
    providerNotice: null,
  });
  assert.equal(cleanTradeDecision.verdict, 'TRADEABLE');
  assert.ok(Array.isArray(cleanTradeDecision.signals) && cleanTradeDecision.signals.some((s) => s.tone === 'PASS'));

  // 2. Incomplete or LOW/partial LOW RISK must NEVER produce TRADEABLE
  const partialLowRisk = buildTradeDecision({
    classification: 'LOW RISK',
    confidence: 'HIGH',
    completeness: 'partial',
    score: 92,
    coverageRatio: 0.9,
    liquidityDiscrepancyState: 'consistent',
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    lpLockedPct: 98,
    top10ConcentrationPct: 14,
    counts: { pass: 10, warn: 0, fail: 0, unavailable: 2 },
    criticalAlerts: [],
    keyFindings: [],
    unavailableAreas: [],
    providerNotice: 'Partial security response.',
  });
  assert.equal(partialLowRisk.verdict, 'INSUFFICIENT DATA');

  const contradictoryLiq = buildTradeDecision({
    classification: 'LOW RISK',
    confidence: 'HIGH',
    completeness: 'complete',
    score: 92,
    coverageRatio: 0.9,
    liquidityDiscrepancyState: 'confirmed_contradiction',
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    lpLockedPct: 98,
    top10ConcentrationPct: 14,
    counts: { pass: 10, warn: 0, fail: 1, unavailable: 0 },
    criticalAlerts: [],
    keyFindings: [],
    unavailableAreas: [],
    providerNotice: null,
  });
  assert.equal(contradictoryLiq.verdict, 'INSUFFICIENT DATA');

  const missingLpLowRisk = buildTradeDecision({
    classification: 'LOW RISK',
    confidence: 'HIGH',
    completeness: 'complete',
    score: 90,
    coverageRatio: 0.9,
    liquidityDiscrepancyState: 'consistent',
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    lpLockedPct: null,
    top10ConcentrationPct: 14,
    counts: { pass: 10, warn: 0, fail: 0, unavailable: 1 },
    criticalAlerts: [],
    keyFindings: [],
    unavailableAreas: [],
    providerNotice: null,
  });
  assert.equal(missingLpLowRisk.verdict, 'PROCEED WITH CAUTION');

  // 3. MEDIUM -> PROCEED WITH CAUTION; HIGH & CRITICAL -> AVOID THIS TOKEN; UNVERIFIED -> INSUFFICIENT DATA
  assert.equal(
    buildTradeDecision({
      classification: 'MEDIUM',
      confidence: 'MEDIUM',
      completeness: 'complete',
      score: 76,
      coverageRatio: 0.9,
      liquidityDiscrepancyState: 'consistent',
      liquidityUsd: 250_000,
      marketCapUsd: 2_000_000,
      lpLockedPct: 80,
      top10ConcentrationPct: 22,
      counts: { pass: 8, warn: 2, fail: 0, unavailable: 1 },
      criticalAlerts: [],
      keyFindings: [],
      unavailableAreas: [],
      providerNotice: null,
    }).verdict,
    'PROCEED WITH CAUTION'
  );
  for (const band of ['HIGH', 'CRITICAL']) {
    assert.equal(
      buildTradeDecision({
        classification: band,
        confidence: 'HIGH',
        completeness: 'complete',
        score: band === 'HIGH' ? 62 : 20,
        coverageRatio: 0.95,
        liquidityDiscrepancyState: 'consistent',
        liquidityUsd: 500_000,
        marketCapUsd: 2_500_000,
        lpLockedPct: 98,
        top10ConcentrationPct: 14,
        counts: { pass: 9, warn: 1, fail: 2, unavailable: 0 },
        criticalAlerts: [],
        keyFindings: [],
        unavailableAreas: [],
        providerNotice: null,
      }).verdict,
      'AVOID THIS TOKEN'
    );
  }
  assert.equal(
    buildTradeDecision({
      classification: 'UNVERIFIED',
      confidence: 'LOW',
      completeness: 'partial',
      score: null,
      coverageRatio: 0.4,
      liquidityDiscrepancyState: 'unavailable_liquidity_evidence',
      liquidityUsd: 500_000,
      marketCapUsd: 2_500_000,
      lpLockedPct: null,
      top10ConcentrationPct: null,
      counts: { pass: 3, warn: 0, fail: 0, unavailable: 10 },
      criticalAlerts: [],
      keyFindings: [],
      unavailableAreas: [],
      providerNotice: null,
    }).verdict,
    'INSUFFICIENT DATA'
  );

  // 4. RugCheck bundlerHoldingPct and bonding curve evidence (Pump.Fun active vs PumpSwap migrated)
  const curveRc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      new Response(
        JSON.stringify({
          mint: SOL_MINT,
          mintAuthority: null,
          freezeAuthority: null,
          tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
          launchpad: { name: 'Pump.Fun', platform: 'pump_fun' },
          markets: [{ pubkey: SOL_PAIR, marketType: 'pump_fun', lp: { lpLockedPct: 100 } }],
          topHolders: [
            { owner: 'Bundler1111111111111111111111111111111111', pct: 3.25, bundler: true },
            { owner: 'Bundler2222222222222222222222222222222222', pct: 1.75, bundler: true },
            { owner: 'Normal11111111111111111111111111111111111', pct: 2.1, bundler: false },
          ],
          insiderNetworks: [],
          risks: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(curveRc.status, 'ok');
  assert.equal(curveRc.data.bundlerHolderCount, 2);
  assert.equal(curveRc.data.bundlerHoldingPct, 5);
  assert.equal(curveRc.data.launchpadName, 'Pump.Fun');
  assert.equal(curveRc.data.launchpadPlatform, 'pump_fun');

  const curveMarket = makeSolMarket({ dexId: 'pumpfun' });
  const curveAnalysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: curveMarket,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 350_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: curveRc },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  const curveReport = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market: curveMarket,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: { provider: 'rugcheck', outcome: curveRc },
    analysis: curveAnalysis,
  });
  assert.equal(curveReport.holders.bundlerHoldingPct, 5);
  assert.equal(curveReport.liquidity.bondingCurve.status, 'bonding_curve');
  assert.equal(curveReport.liquidity.bondingCurve.label, 'On Bonding Curve');
  assertNoForbiddenPublicFields(curveReport, 'Solana bonding curve + bundler %');

  // Migrated PumpSwap check: requires authoritative launchpad + graduated marketType (NOT dexId alone)
  const migratedRc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      new Response(
        JSON.stringify({
          mint: SOL_MINT,
          mintAuthority: null,
          freezeAuthority: null,
          tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
          launchpad: { name: 'Pump.Fun', platform: 'pump_fun' },
          markets: [{ pubkey: SOL_PAIR, marketType: 'pump_fun_amm', lp: { lpLockedPct: 100 } }],
          topHolders: [{ owner: 'Normal11111111111111111111111111111111111', pct: 2.1, bundler: false }],
          risks: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(migratedRc.status, 'ok');
  const migratedMarket = makeSolMarket({ dexId: 'pumpswap' });
  const migratedReport = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market: migratedMarket,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: { provider: 'rugcheck', outcome: migratedRc },
    analysis: curveAnalysis,
  });
  assert.equal(migratedReport.liquidity.bondingCurve.status, 'migrated');
  assert.equal(migratedReport.liquidity.bondingCurve.label, 'Bonded / Migrated');
  assert.equal(migratedReport.liquidity.bondingCurve.launchpad, 'Pump.Fun');

  // DEX slug alone ('pumpfun' / 'pumpswap') WITHOUT authoritative RugCheck launchpad evidence MUST return UNAVAILABLE
  for (const slug of ['pumpfun', 'pumpswap']) {
    const slugOnlyReport = buildPublicScanReport({
      chain: 'SOLANA',
      canonicalAddress: SOL_MINT,
      resolvedFrom: 'solana_address',
      cacheHit: false,
      cacheTtlSeconds: 30,
      scannedAt: '2026-12-20T12:00:00.000Z',
      market: makeSolMarket({ dexId: slug }),
      sameChainPoolCount: 1,
      primaryPoolSharePct: 1,
      paidStatus: { status: 'unavailable', reason: 'skipped' },
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'unavailable', reason: 'timeout' } },
      analysis: curveAnalysis,
    });
    assert.equal(slugOnlyReport.liquidity.bondingCurve.status, 'unavailable', `${slug} alone must not infer curve`);
    assert.equal(slugOnlyReport.liquidity.bondingCurve.label, 'UNAVAILABLE');
  }

  // Developer holdings attribution safeguard: EVM burn address ownerPercent excluded; partial attribution explicit
  const burnOwnerEvmObs = {
    chain: 'BASE',
    chainId: '8453',
    contractAddress: EVM_ADDR,
    tokenName: 'BurnTest',
    tokenSymbol: 'BRN',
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
    ownerAddress: '0x000000000000000000000000000000000000dead',
    creatorAddress: null,
    ownerPercent: 45.0, // Burned supply at dead address, NOT dev holdings
    creatorPercent: null,
    holderCount: 500,
    topHoldersPct: 20,
    lpHolderCount: 1,
    lpLockedPct: 95,
  };
  const burnOwnerAnalysis = analyzeTokenSecurity(
    {
      chain: 'BASE',
      resolvedFrom: 'evm_address',
      market: baseMarket,
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 500_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: burnOwnerEvmObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
      nowMs: Date.parse('2026-12-20T12:00:00.000Z'),
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  const burnOwnerReport = buildPublicScanReport({
    chain: 'BASE',
    canonicalAddress: EVM_ADDR,
    resolvedFrom: 'evm_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-20T12:00:00.000Z',
    market: baseMarket,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: { provider: 'goplus', outcome: { status: 'ok', data: burnOwnerEvmObs, fetchedAt: '2026-12-20T12:00:00.000Z' } },
    analysis: burnOwnerAnalysis,
  });
  assert.equal(burnOwnerReport.holders.creatorState, 'unavailable');
  assert.equal(burnOwnerReport.holders.creatorConcentrationPct, null);
  assert.equal(burnOwnerReport.holders.creatorAttribution, 'unavailable');

  // Paid DexScreener live object schema ({ orders, boosts }), not_detected only on valid empty response, error/null -> unavailable
  const paidEmpty = await fetchDexScreenerPaidStatus('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () => new Response(JSON.stringify({ orders: [], boosts: [] }), { status: 200 }),
  });
  assert.equal(paidEmpty.status, 'ok');
  assert.equal(paidEmpty.data.hasApprovedOrder, false);

  const paidLive = await fetchDexScreenerPaidStatus('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      new Response(
        JSON.stringify({
          orders: [{ type: 'tokenProfile', status: 'approved', paymentTimestamp: 1727901292 }],
          boosts: [{ id: 'b1', amount: 10 }],
        }),
        { status: 200 }
      ),
  });
  assert.equal(paidLive.status, 'ok');
  assert.equal(paidLive.data.hasApprovedOrder, true);
  assert.equal(paidLive.data.approvedCount, 2);

  const paidTimeout = await fetchDexScreenerPaidStatus('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () => new Response('upstream err', { status: 503 }),
  });
  assert.equal(paidTimeout.status, 'http_error');

  // Missing bundler boolean flag stays null (never coerced to 0%)
  const unflaggedRc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      new Response(
        JSON.stringify({
          mint: SOL_MINT,
          topHolders: [{ owner: 'Normal11111111111111111111111111111111111', pct: 2.1 }],
          risks: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(unflaggedRc.status, 'ok');
  assert.equal(unflaggedRc.data.bundlerHolderCount, null);
  assert.equal(unflaggedRc.data.bundlerHoldingPct, null);
  assert.ok(baseMarket);
});
