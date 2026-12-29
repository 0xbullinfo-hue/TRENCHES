import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { computeScanConfidence } from '@/lib/scanner/confidence';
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
import { fetchGoPlusTokenSecurity } from '@/server/scanner/providers/goplus';
import { fetchGoPlusSolanaSecurity } from '@/server/scanner/providers/goplus-solana';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import { buildPublicScanReport, buildTradeDecision } from '@/server/scanner/public-report';
import { handleScanReportGet } from '@/server/scanner/route-handler';
import {
  createMemoryScannerCacheStore,
  createScannerService,
} from '@/server/scanner/scan-service';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const NOW = '2026-12-21T12:00:00.000Z';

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

function jsonRes(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function allowRateLimit() {
  return Promise.resolve({ ok: true, retryAfter: 60 });
}

function makeSolMarket(overrides = {}) {
  return {
    chain: 'SOLANA',
    dexScreenerSlug: 'solana',
    tokenAddress: SOL_MINT,
    pairAddress: SOL_PAIR,
    pairUrl: 'https://dexscreener.com/solana/pair',
    dexId: 'raydium',
    name: 'Integrity SOL',
    symbol: 'ISOL',
    quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    quoteSymbol: 'USDC',
    priceUsd: 0.05,
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    fdvUsd: 2_500_000,
    volume24hUsd: 200_000,
    priceChange24hPct: 2,
    pairCreatedAt: '2026-10-01T00:00:00.000Z',
    pairAgeSeconds: 2_000_000,
    imageUrl: null,
    websites: [],
    socials: [],
    ...overrides,
  };
}

function makeCleanSolObs(overrides = {}) {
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
    totalHolders: 10000,
    topHoldersPct: 12,
    lpLockedPct: 98,
    primaryPoolLpLockedPct: 98,
    fallbackPoolLpLockedPct: null,
    lpScopeState: 'exact_primary_match',
    totalMarketLiquidityUsd: 500_000,
    matchedPrimaryMarketLiquidityUsd: 500_000,
    insiderNetworksDetected: 0,
    bundlerHolderCount: 0,
    marketTypes: ['raydium'],
    tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
    creatorState: 'verified_known',
    creatorUpperBoundPct: null,
    holderSummary: {
      sampleState: 'complete',
      providerReturnedCount: 20,
      classifiedCount: 20,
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

test('Integrity [1/6]: Empty strings, conflicting authorities, and empty arrays never become PASS', async () => {
  // 1. RugCheck empty-string authorities ("") and conflicting root null vs token pubkey -> null (UNAVAILABLE)
  const rc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
        mintAuthority: '',
        freezeAuthority: null,
        token: {
          mintAuthority: 'ActiveMintSigner111111111111111111111111111',
          freezeAuthority: 'ActiveFreezeSigner1111111111111111111111111',
        },
        markets: [{ pubkey: SOL_PAIR, totalLiquidity: 500_000, lp: {} }],
        topHolders: [],
        risks: [],
      }),
  });
  assert.equal(rc.status, 'ok');
  assert.equal(rc.data.mintAuthorityPresent, null, 'Empty mintAuthority string must stay null');
  assert.equal(rc.data.freezeAuthorityPresent, null, 'Conflicting freezeAuthority must stay null');
  assert.equal(rc.data.topHoldersPct, null, 'Empty topHolders[] must stay null');
  assert.equal(rc.data.lpLockedPct, null, 'Empty lp{} must stay null');
  assert.equal(rc.data.riskEvidence?.state, 'empty');

  // 2. GoPlus Solana contradictory { status: "0", authority: ["..."] } -> null (UNAVAILABLE)
  const gpSol = await fetchGoPlusSolanaSecurity('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [SOL_MINT]: {
            mintable: { status: '0', authority: [{ address: 'Signer111' }] },
            freezable: { status: '0', authority: ['Signer222'] },
            holders: [],
          },
        },
      }),
  });
  assert.equal(gpSol.status, 'ok');
  assert.equal(gpSol.data.mintAuthorityPresent, null);
  assert.equal(gpSol.data.freezeAuthorityPresent, null);
  assert.equal(gpSol.data.topHoldersPct, null);

  // Analyzer keeps empty/conflicting checks UNAVAILABLE and score UNVERIFIED
  const analysis = analyzeTokenSecurity({
    chain: 'SOLANA',
    resolvedFrom: 'solana_address',
    market: makeSolMarket(),
    marketFetchedAt: NOW,
    sameChainPoolCount: 1,
    sameChainAggregateLiquidityUsd: 500_000,
    primaryPoolSharePct: 1,
    securityOutcome: { provider: 'rugcheck', outcome: rc },
  });
  assert.equal(analysis.classification, 'UNVERIFIED');
  assert.equal(analysis.finalScore, null);
  assert.equal(analysis.checks.find((c) => c.checkId === 'auth_mint_control')?.state, 'UNAVAILABLE');
  assert.equal(analysis.checks.find((c) => c.checkId === 'auth_freeze_authority')?.state, 'UNAVAILABLE');
  assert.equal(analysis.checks.find((c) => c.checkId === 'auth_program_metadata_mutability')?.state, 'UNAVAILABLE');
  assert.equal(analysis.checks.find((c) => c.checkId === 'trade_transfer_restrictions')?.state, 'UNAVAILABLE');
  assert.equal(analysis.checks.find((c) => c.checkId === 'hold_top10_concentration')?.state, 'UNAVAILABLE');
});

test('Integrity [2/6]: Out-of-range percentages & mixed malformed holder/LP arrays fail closed instead of clamping to 100% or PASS', async () => {
  // 1. RugCheck lpLockedPct: 150, lpBurnedPct: 200, creator pct: 150, mixed valid + out-of-range holder
  const rc = await fetchRugCheckReport('SOLANA', SOL_MINT, {
    cooldowns: new Map(),
    primaryPairAddress: SOL_PAIR,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
        mintAuthority: null,
        freezeAuthority: null,
        creator: 'CreatorOutOfRange111111111111111111111111111',
        markets: [
          {
            pubkey: SOL_PAIR,
            totalLiquidity: 500_000,
            lp: { lpLockedPct: 150, lpBurnedPct: 200 },
          },
        ],
        topHolders: [
          { owner: 'CreatorOutOfRange111111111111111111111111111', pct: 150 },
          { owner: 'ValidHolder111111111111111111111111111111111', pct: 4.5 },
        ],
        insiderNetworks: [],
        risks: [],
      }),
  });
  assert.equal(rc.status, 'ok');
  assert.equal(rc.data.lpLockedPct, null, 'Out-of-range >100% LP lock must reject, never clamp to 100');
  assert.equal(rc.data.primaryPoolLpLockedPct, null);
  assert.equal(rc.data.creatorHoldingPct, null, 'Out-of-range >100% creator pct must stay null');
  assert.equal(rc.data.creatorState, 'unavailable');
  assert.equal(rc.data.holderSummary?.sampleState, 'malformed');
  assert.equal(rc.data.topHoldersPct, null, 'Corrupted holder array must not score remaining rows as PASS');

  // 2. Direct holder classifier checks on mixed valid + malformed arrays (Solana & EVM)
  const solMixedBad = classifySolanaHolders([
    { owner: 'GoodWallet111111111111111111111111111111111', pct: 3 },
    { owner: 'BadWallet1111111111111111111111111111111111', pct: 'not-a-number' },
  ]);
  assert.equal(solMixedBad.sampleState, 'malformed');
  assert.equal(solMixedBad.top10RetainedPct, null);

  const evmMixedBad = classifyEvmHolders([
    { address: '0x00000000000000000000000000000000000000aa', percent: '0.05' },
    { address: '0x00000000000000000000000000000000000000bb', percent: '1.8' },
  ]);
  assert.equal(evmMixedBad.sampleState, 'malformed');
  assert.equal(evmMixedBad.top10RetainedPct, null);

  // 3. GoPlus EVM rejects corrupted >100% lp_holders entry and records HTTP 200 code 4029 cooldown
  let now = 50_000_000;
  const cooldowns = new Map();
  let evmCalls = 0;
  const gpEvm = await fetchGoPlusTokenSecurity('BASE', EVM_ADDR, {
    cooldowns,
    now: () => now,
    primaryPairAddress: EVM_PAIR,
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            is_open_source: '1',
            is_honeypot: '0',
            lp_holders: [
              { address: '0x000000000000000000000000000000000000dead', is_locked: 1, percent: '0.95' },
              { address: '0x00000000000000000000000000000000000000cc', is_locked: 1, percent: '2.5' },
            ],
          },
        },
      }),
  });
  assert.equal(gpEvm.status, 'ok');
  assert.equal(gpEvm.data.lpLockedPct, null);

  const gp4029 = await fetchGoPlusTokenSecurity('BASE', EVM_ADDR, {
    cooldowns,
    now: () => now,
    fetch: async () => {
      evmCalls += 1;
      return jsonRes({ code: 4029, message: 'too many requests' });
    },
  });
  assert.equal(gp4029.status, 'rate_limited');
  assert.equal(evmCalls, 1);
  // Active cooldown prevents immediate repeat upstream call
  now += 10_000;
  const gpSkipped = await fetchGoPlusTokenSecurity('BASE', EVM_ADDR, {
    cooldowns,
    now: () => now,
    fetch: async () => {
      evmCalls += 1;
      return jsonRes({ code: 1, result: {} });
    },
  });
  assert.equal(gpSkipped.status, 'rate_limited');
  assert.equal(evmCalls, 1);
});

test('Integrity [3/6]: Partial fallback report never achieves HIGH confidence or TRADEABLE verdict even with strong common fields', () => {
  const market = makeSolMarket();
  const baseInput = {
    chain: 'SOLANA',
    resolvedFrom: 'solana_address',
    market,
    marketFetchedAt: NOW,
    sameChainPoolCount: 1,
    sameChainAggregateLiquidityUsd: 500_000,
    primaryPoolSharePct: 1,
    verifiedSolanaMetadataRiskLevel: 'none',
    verifiedSolanaTransferRestrictionRiskLevel: 'none',
  };

  const fullObs = makeCleanSolObs({ reportSource: 'full_report' });
  const fallbackObs = makeCleanSolObs({ reportSource: 'goplus_solana_fallback' });

  const fullAnalysis = analyzeTokenSecurity(
    { ...baseInput, securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: fullObs, fetchedAt: NOW } } },
    CANDIDATE_OWNER_APPROVAL_GATES
  );
  const fallbackAnalysis = analyzeTokenSecurity(
    { ...baseInput, securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: fallbackObs, fetchedAt: NOW } } },
    CANDIDATE_OWNER_APPROVAL_GATES
  );

  assert.equal(fullAnalysis.confidence, 'HIGH');
  assert.equal(fullAnalysis.classification, 'LOW RISK');
  // Fallback source MUST degrade confidence & cap LOW RISK even when all other values match!
  assert.notEqual(fallbackAnalysis.confidence, 'HIGH');
  assert.equal(fallbackAnalysis.confidence, 'MEDIUM');
  assert.notEqual(fallbackAnalysis.classification, 'LOW RISK');
  assert.ok((fallbackAnalysis.finalScore ?? 100) < (fullAnalysis.finalScore ?? 0));

  const fallbackPublic = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: NOW,
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'skipped', reason: 'test' },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: fallbackObs, fetchedAt: NOW } },
    analysis: fallbackAnalysis,
  });

  assert.equal(fallbackPublic.assessment.completeness, 'partial');
  assert.equal(fallbackPublic.decision.verdict, 'INSUFFICIENT DATA');
  assert.equal(
    computeScanConfidence({
      classification: 'LOW RISK',
      isEvm: false,
      securityProviderStatus: 'ok',
      globalCoverage: 0.9,
      liquidityDiscrepancyState: 'consistent',
      primaryLiquidityUsd: 500_000,
      primaryPoolSharePct: 1,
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
      isFallbackProvider: true,
    }),
    'MEDIUM'
  );
});

test('Integrity [4/6]: Dual outage & insufficient fallback preserve UNVERIFIED with null score', async () => {
  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'orca',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, name: 'Integrity SOL', symbol: 'ISOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              priceUsd: '0.05',
              liquidity: { usd: 500_000 },
              marketCap: 2_500_000,
              pairCreatedAt: 1_700_000_000_000,
            },
          ],
        });
      }
      if (s.includes('dexscreener.com/orders')) return jsonRes([]);
      if (s.includes('rugcheck.xyz')) return new Response('unavailable', { status: 503 });
      if (s.includes('gopluslabs.io/api/v1/solana/token_security')) {
        // HTTP 200 but missing LP burn, creator, and transfer_fee -> 48/100 (<55%)
        return jsonRes({
          code: 1,
          result: {
            [SOL_MINT]: {
              mintable: { status: '0', authority: [] },
              freezable: { status: '0', authority: [] },
              dex: [{ id: SOL_PAIR, dex_name: 'orca', tvl: '500000', burn_percent: null }],
              holders: [{ account: 'WalletA111111111111111111111111111111111', percent: '0.12', is_locked: 0 }],
            },
          },
        });
      }
      return jsonRes({}, 404);
    },
  });

  const res = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRateLimit, clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.assessment.classification, 'UNVERIFIED');
  assert.equal(body.assessment.score, null);
  assert.equal(body.assessment.completeness, 'partial');
  assert.equal(body.assessment.confidence, 'LOW');
  assert.equal(body.decision.verdict, 'INSUFFICIENT DATA');
  assert.ok(body.assessment.unavailableAreas.length >= 4);
});

test('Integrity [5/6]: Critical overrides survive 100% passing unrelated metrics and never leak transfer-fee details', () => {
  const market = makeSolMarket();
  const scamObs = makeCleanSolObs({
    tokenProgram: SOLANA_TOKEN_2022_PROGRAM,
    transferFeeState: 'enabled',
    transferFeePct: 75,
    transferFeeAuthorityMutable: true,
    token2022TransferFee: {
      state: 'verified_enabled',
      currentEpoch: '800',
      selectedConfiguration: 'newer',
      activeEpoch: '800',
      activeBasisPoints: 7500,
      activePercent: 75,
      activeMaximumFee: '999999999999',
      olderTransferFee: { epoch: '790', basisPoints: 100, maximumFee: '100' },
      newerTransferFee: { epoch: '800', basisPoints: 7500, maximumFee: '999999999999' },
      transferFeeConfigAuthority: 'Auth111111111111111111111111111111111111111',
      withdrawWithheldAuthority: 'Auth222222222222222222222222222222222222222',
      withheldAmount: '0',
      topLevelConflict: false,
      limitation: null,
    },
  });

  const analysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market,
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 500_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: scamObs, fetchedAt: NOW } },
      verifiedSolanaMetadataRiskLevel: 'none',
      verifiedSolanaTransferRestrictionRiskLevel: 'none',
    },
    CANDIDATE_OWNER_APPROVAL_GATES
  );

  assert.equal(analysis.classificationStatus, 'CRITICAL_OVERRIDE');
  assert.equal(analysis.classification, 'CRITICAL');
  assert.ok(analysis.finalScore !== null && analysis.finalScore <= 35);
  assert.equal(analysis.criticalOverrides[0]?.code, 'CRIT_PUNITIVE_TAX');

  const report = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: NOW,
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'skipped', reason: 'test' },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: scamObs, fetchedAt: NOW } },
    analysis,
  });

  assert.equal(report.assessment.classification, 'CRITICAL');
  assert.equal(report.decision.verdict, 'AVOID THIS TOKEN');
  assert.equal(report.assessment.criticalAlerts.length, 1);

  const lower = JSON.stringify(report).toLowerCase();
  for (const needle of FORBIDDEN_FEE_NEEDLES) {
    assert.equal(lower.includes(needle), false, `Leaked forbidden string: ${needle}`);
  }
});

test('Integrity [6/6]: Public summaries and decision copy remain truthful when checks are unavailable or liquidity is zero', () => {
  // 1. Complete MEDIUM report with unavailable checks and 0 warnings/fails must not claim "Mixed risk warnings detected"
  const noWarnCaution = buildTradeDecision({
    classification: 'MEDIUM',
    confidence: 'HIGH',
    completeness: 'complete',
    score: 89,
    coverageRatio: 0.9,
    liquidityDiscrepancyState: 'consistent',
    liquidityUsd: 500_000,
    marketCapUsd: 2_500_000,
    lpLockedPct: 95,
    top10ConcentrationPct: null,
    counts: { pass: 9, warn: 0, fail: 0, unavailable: 1 },
    criticalAlerts: [],
    keyFindings: [],
    unavailableAreas: [
      {
        title: 'Top 10 Holder Concentration',
        category: 'Holder Analysis',
        reason: 'Complete holder distribution data was not available from the security provider.',
      },
    ],
    providerNotice: null,
  });
  assert.equal(noWarnCaution.verdict, 'PROCEED WITH CAUTION');
  assert.doesNotMatch(noWarnCaution.explanation, /mixed risk warnings detected/i);
  assert.match(noWarnCaution.explanation, /incomplete/i);

  // 2. Zero liquidity must report zero active liquidity rather than "unavailable"
  const zeroLiqDecision = buildTradeDecision({
    classification: 'MEDIUM',
    confidence: 'LOW',
    completeness: 'complete',
    score: 70,
    coverageRatio: 0.75,
    liquidityDiscrepancyState: 'unavailable_liquidity_evidence',
    liquidityUsd: 0,
    marketCapUsd: 2_500_000,
    lpLockedPct: null,
    top10ConcentrationPct: 10,
    counts: { pass: 7, warn: 1, fail: 2, unavailable: 1 },
    criticalAlerts: [],
    keyFindings: [],
    unavailableAreas: [],
    providerNotice: null,
  });
  assert.equal(zeroLiqDecision.verdict, 'INSUFFICIENT DATA');
  assert.match(zeroLiqDecision.primaryReason, /zero active liquidity/i);

  // 3. Report summaryText mentions unavailable checks when counts.unavailable > 0
  const partialObs = makeCleanSolObs({
    reportSource: 'full_report',
    riskEvidence: {
      state: 'empty',
      items: [],
      totalObserved: 0,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    },
  });
  const market = makeSolMarket();
  const analysis = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market,
      marketFetchedAt: NOW,
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 500_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: partialObs, fetchedAt: NOW } },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  const rep = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_MINT,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: NOW,
    market,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'skipped', reason: 'test' },
    securityOutcome: { provider: 'rugcheck', outcome: { status: 'ok', data: partialObs, fetchedAt: NOW } },
    analysis,
  });
  assert.ok(rep.assessment.counts.unavailable > 0);
  assert.match(rep.assessment.summaryText, /unavailable/i);
});
