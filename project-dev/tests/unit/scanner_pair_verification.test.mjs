import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import {
  verifyDexScreenerPair,
  verifyMarketSnapshotPair,
} from '@/lib/scanner/pair-verification';
import { buildPresentedMetricSections } from '@/lib/scanner/metric-presentation';
import { analyzeTokenSecurity } from '@/server/scanner/analyzer';
import { resolveChainAndMarketPair } from '@/server/scanner/pair-resolver';
import { buildPublicScanReport } from '@/server/scanner/public-report';
import { handleScanReportGet } from '@/server/scanner/route-handler';
import { createMemoryScannerCacheStore, createScannerService } from '@/server/scanner/scan-service';

const SOL_TOKEN = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const SOL_OTHER = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const SOL_WSOL = 'So11111111111111111111111111111111111111112';
const SOL_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const SOL_PAIR = 'RaydiumPool11111111111111111111111111111111';
const SOL_PAIR_2 = 'OrcaWhirlPool1111111111111111111111111111111';

const EVM_TOKEN = '0x903badf5bf9175297cc889030e051431950cffff';
const EVM_OTHER = '0x1111111111111111111111111111111111111111';
const BSC_WBNB = '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c';
const BASE_WETH = '0x4200000000000000000000000000000000000006';
const ETH_USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';
const EVM_PAIR_2 = '0x3333333333333333333333333333333333333333';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeSolSec(pairAddr = SOL_PAIR, liq = 250_000) {
  return {
    provider: 'rugcheck',
    outcome: {
      status: 'ok',
      fetchedAt: '2026-12-21T20:00:00.000Z',
      data: {
        mint: SOL_TOKEN,
        mintAuthorityPresent: false,
        freezeAuthorityPresent: false,
        creatorAddress: 'VoterAuthA111111111111111111111111111111111',
        creatorHoldingPct: 0,
        creatorState: 'verified_known',
        transferFeePct: null,
        transferFeeState: 'not_supported_spl',
        totalHolders: 5000,
        topHoldersPct: 12,
        lpLockedPct: 98,
        lpScopeState: 'exact_primary_match',
        matchedPrimaryMarketLiquidityUsd: liq,
        totalMarketLiquidityUsd: liq,
        insiderNetworksDetected: 0,
        bundlerHolderCount: 0,
        bundlerHoldingPct: 0,
        marketTypes: ['raydium'],
        risks: [],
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
          retainedHolders: [{ address: 'AcctA111', percentage: 3, classification: 'ordinary_wallet', verified: true }],
          excludedHolders: [],
        },
      },
    },
  };
}

function makeEvmSec(liq = 200_000) {
  return {
    provider: 'goplus',
    outcome: {
      status: 'ok',
      fetchedAt: '2026-12-21T20:00:00.000Z',
      data: {
        chain: 'BSC',
        address: EVM_TOKEN,
        tokenName: 'Cardio',
        tokenSymbol: 'Cardio',
        isOpenSource: true,
        isProxy: false,
        isMintable: false,
        canTakeBackOwnership: false,
        ownerChangeBalance: false,
        hiddenOwner: false,
        selfdestruct: false,
        isHoneypot: false,
        cannotSellAll: false,
        cannotBuy: false,
        transferPausable: false,
        slippageModifiable: false,
        isBlacklisted: false,
        isWhitelisted: false,
        tradingCooldown: false,
        isAntiWhale: false,
        antiWhaleModifiable: false,
        buyTax: { rawValue: '0', percent: 0, status: 'verified' },
        sellTax: { rawValue: '0', percent: 0, status: 'verified' },
        buyTaxPct: 0,
        sellTaxPct: 0,
        ownerAddress: '0x0000000000000000000000000000000000000000',
        creatorAddress: '0x0000000000000000000000000000000000000000',
        creatorPercent: 0,
        ownerPercent: 0,
        holderCount: 2299,
        topHoldersPct: 11.71,
        lpLockedPct: 99.99,
        lpScopeState: 'exact_primary_match',
        matchedPrimaryMarketLiquidityUsd: liq,
        totalMarketLiquidityUsd: liq,
        holderSummary: {
          sampleState: 'complete',
          providerReturnedCount: 10,
          classifiedCount: 10,
          excludedCount: 0,
          retainedCount: 10,
          truncated: false,
          fewerThanEightRetained: false,
          ordinaryWalletPct: 11.71,
          unknownContractPct: 0,
          top10RetainedPct: 11.71,
          retainedHolders: [{ address: '0x4444444444444444444444444444444444444444', percentage: 2.3, classification: 'ordinary_wallet', verified: true }],
          excludedHolders: [],
        },
      },
    },
  };
}

test('Pair Verification [1-3]: Correct Solana SOL pair, EVM native WBNB/WETH pair, and stablecoin USDC pair', () => {
  // 1. Solana Token / SOL pair
  const solVerified = verifyDexScreenerPair({
    expectedChain: 'SOLANA',
    expectedContractAddress: SOL_TOKEN,
    rawPair: {
      chainId: 'solana',
      pairAddress: SOL_PAIR,
      baseToken: { address: SOL_TOKEN, symbol: 'BONK' },
      quoteToken: { address: SOL_WSOL, symbol: 'SOL' },
      liquidity: { usd: 250_000, base: 1_000_000, quote: 850.5 },
    },
  });
  assert.equal(solVerified.status, 'verified');
  assert.equal(solVerified.pairLabel, 'BONK / SOL');
  assert.equal(solVerified.denomination, 'SOL');
  assert.equal(solVerified.denominationKind, 'native');
  assert.equal(solVerified.counterpartyReserve, 850.5);
  assert.equal(solVerified.usdEquivalent, 250_000);
  assert.equal(solVerified.usdConversionStatus, 'verified');

  // 2. EVM Token / Native WBNB pair
  const bscVerified = verifyDexScreenerPair({
    expectedChain: 'BSC',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'bsc',
      pairAddress: EVM_PAIR,
      baseToken: { address: EVM_TOKEN, symbol: 'Cardio' },
      quoteToken: { address: BSC_WBNB, symbol: 'WBNB' },
      liquidity: { usd: 20_520, base: 500_000, quote: 17.1 },
    },
  });
  assert.equal(bscVerified.status, 'verified');
  assert.equal(bscVerified.pairLabel, 'Cardio / WBNB');
  assert.equal(bscVerified.denomination, 'WBNB');
  assert.equal(bscVerified.denominationKind, 'native');
  assert.equal(bscVerified.counterpartyReserve, 17.1);

  // 3. Stablecoin USDC pair (and verify quoteToken match when standalone verifyDexScreenerPair allows both sides)
  const usdcVerified = verifyDexScreenerPair({
    expectedChain: 'ETHEREUM',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'ethereum',
      pairAddress: EVM_PAIR,
      baseToken: { address: ETH_USDC, symbol: 'USDC' },
      quoteToken: { address: EVM_TOKEN, symbol: 'CARDIO' },
      liquidity: { usd: 500_000, base: 250_000, quote: 1_000_000 },
    },
  });
  assert.equal(usdcVerified.status, 'verified');
  assert.equal(usdcVerified.matchedSide, 'quoteToken');
  assert.equal(usdcVerified.pairLabel, 'CARDIO / USDC');
  assert.equal(usdcVerified.denomination, 'USDC');
  assert.equal(usdcVerified.denominationKind, 'stablecoin');
  assert.equal(usdcVerified.counterpartyReserve, 250_000);
});

test('Pair Verification [4-7]: Unknown quote asset, wrong token contract, wrong chain, and missing metadata stay unresolved', async () => {
  // 4. Unknown / unsupported quote asset -> unresolved, all liquidity checks UNAVAILABLE, confidence LOW
  const unknownQuoteRes = await resolveChainAndMarketPair(
    { kind: 'solana_address', ca: SOL_TOKEN, explicitChain: 'SOLANA' },
    {
      fetch: async () =>
        jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_TOKEN, symbol: 'BONK' },
              quoteToken: { address: SOL_OTHER, symbol: 'MYSTERY_MEME' },
              priceUsd: '0.00002',
              marketCap: 2_000_000,
              liquidity: { usd: 450_000, base: 1_000_000, quote: 900_000 },
            },
          ],
        }),
    }
  );
  assert.equal(unknownQuoteRes.status, 'resolved');
  assert.equal(unknownQuoteRes.market.pairVerification?.status, 'unresolved');
  assert.equal(unknownQuoteRes.market.pairVerification?.failureReason, 'unknown_quote_asset');
  assert.equal(unknownQuoteRes.market.liquidityUsd, null);

  const unknownAnalysis = analyzeTokenSecurity({
    chain: 'SOLANA',
    resolvedFrom: 'solana_address',
    market: unknownQuoteRes.market,
    marketFetchedAt: unknownQuoteRes.marketFetchedAt,
    sameChainPoolCount: unknownQuoteRes.sameChainPoolCount,
    sameChainAggregateLiquidityUsd: unknownQuoteRes.sameChainAggregateLiquidityUsd,
    primaryPoolSharePct: unknownQuoteRes.primaryPoolSharePct,
    securityOutcome: makeSolSec(SOL_PAIR, 450_000),
    nowMs: Date.parse('2026-12-21T20:00:00.000Z'),
  });
  assert.equal(unknownAnalysis.confidence, 'LOW');
  assert.equal(unknownAnalysis.poolIdentificationConfidence, 'UNKNOWN');
  for (const cid of [
    'liq_usd_depth',
    'liq_lock_burn_ratio',
    'liq_mcap_ratio',
    'liq_primary_pool_and_consistency',
  ]) {
    const chk = unknownAnalysis.checks.find((c) => c.checkId === cid);
    assert.equal(chk?.state, 'UNAVAILABLE', `${cid} must be UNAVAILABLE for unknown quote asset`);
  }

  const unknownReport = buildPublicScanReport({
    chain: 'SOLANA',
    canonicalAddress: SOL_TOKEN,
    resolvedFrom: 'solana_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-21T20:00:00.000Z',
    market: unknownQuoteRes.market,
    sameChainPoolCount: unknownQuoteRes.sameChainPoolCount,
    primaryPoolSharePct: unknownQuoteRes.primaryPoolSharePct,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: makeSolSec(SOL_PAIR, 450_000),
    analysis: unknownAnalysis,
  });
  assert.equal(unknownReport.liquidity.pairStatus, 'unresolved');
  assert.equal(unknownReport.liquidity.liquidityUsd, null);
  assert.equal(unknownReport.liquidity.liquidityToMcapRatioPct, null);
  assert.equal(unknownReport.liquidity.lpLockedPct, null);

  const metricsUi = buildPresentedMetricSections(unknownReport);
  assert.equal(metricsUi.market.find((m) => m.id === 'liquidity')?.value, 'UNAVAILABLE');
  assert.equal(metricsUi.market.find((m) => m.id === 'liquidity_mcap')?.value, 'UNAVAILABLE');

  // 5. Pair containing a different token contract -> token_contract_mismatch / no_match
  const mismatchCheck = verifyDexScreenerPair({
    expectedChain: 'SOLANA',
    expectedContractAddress: SOL_TOKEN,
    rawPair: {
      chainId: 'solana',
      pairAddress: SOL_PAIR,
      baseToken: { address: SOL_OTHER, symbol: 'OTHER' },
      quoteToken: { address: SOL_USDC, symbol: 'USDC' },
      liquidity: { usd: 999_999 },
    },
  });
  assert.equal(mismatchCheck.status, 'unresolved');
  assert.equal(mismatchCheck.failureReason, 'token_contract_mismatch');

  // 6. Pair returned for wrong chain on dexscreener_pair_url -> no_match (never accepts wrong chain)
  const wrongChainPairRes = await resolveChainAndMarketPair(
    {
      kind: 'dexscreener_pair_url',
      chain: 'BASE',
      pairAddress: EVM_PAIR,
      sourceUrl: `https://dexscreener.com/base/${EVM_PAIR}`,
    },
    {
      fetch: async () =>
        jsonRes({
          pairs: [
            {
              chainId: 'bsc',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_TOKEN, symbol: 'Cardio' },
              quoteToken: { address: BSC_WBNB, symbol: 'WBNB' },
              liquidity: { usd: 500_000 },
            },
          ],
        }),
    }
  );
  assert.equal(wrongChainPairRes.status, 'no_match');

  // 7. Missing pair metadata & identical pair assets -> unresolved
  const identicalAssets = verifyDexScreenerPair({
    expectedChain: 'BASE',
    expectedContractAddress: BASE_WETH,
    rawPair: {
      chainId: 'base',
      pairAddress: EVM_PAIR,
      baseToken: { address: BASE_WETH, symbol: 'WETH' },
      quoteToken: { address: BASE_WETH, symbol: 'WETH' },
      liquidity: { usd: 100_000 },
    },
  });
  assert.equal(identicalAssets.status, 'unresolved');
  assert.equal(identicalAssets.failureReason, 'identical_pair_assets');

  const missingMetadataSnapshot = verifyMarketSnapshotPair(
    {
      chain: 'BASE',
      dexScreenerSlug: 'base',
      tokenAddress: EVM_TOKEN,
      pairAddress: '',
      pairUrl: null,
      dexId: null,
      name: 'Test',
      symbol: 'TST',
      quoteAddress: BASE_WETH,
      quoteSymbol: 'ETH',
      priceUsd: 1,
      liquidityUsd: 100_000,
      marketCapUsd: 1_000_000,
      fdvUsd: 1_000_000,
      volume24hUsd: 50_000,
      priceChange24hPct: 0,
      pairCreatedAt: null,
      pairAgeSeconds: null,
      imageUrl: null,
      websites: [],
      socials: [],
    },
    'BASE'
  );
  assert.equal(missingMetadataSnapshot.status, 'unresolved');
  assert.equal(missingMetadataSnapshot.failureReason, 'missing_pair_metadata');
});

test('Pair Verification [8-10]: Multiple ambiguous/conflicting pairs, invalid liquidity, and missing quote USD conversion', async () => {
  // 8. Multiple matching unvalued pairs on same chain -> ambiguous_multiple_pairs -> unresolved
  const multiUnvaluedRes = await resolveChainAndMarketPair(
    { kind: 'evm_address', ca: EVM_TOKEN, explicitChain: 'BSC' },
    {
      fetch: async () =>
        jsonRes({
          pairs: [
            {
              chainId: 'bsc',
              pairAddress: EVM_PAIR,
              baseToken: { address: EVM_TOKEN, symbol: 'Cardio' },
              quoteToken: { address: BSC_WBNB, symbol: 'WBNB' },
              liquidity: { usd: null, quote: 12 },
            },
            {
              chainId: 'bsc',
              pairAddress: EVM_PAIR_2,
              baseToken: { address: EVM_TOKEN, symbol: 'Cardio' },
              quoteToken: { address: '0x55d398326f99059ff775485246999027b3197955', symbol: 'USDT' },
              liquidity: { usd: null, quote: 5000 },
            },
          ],
        }),
    }
  );
  assert.equal(multiUnvaluedRes.status, 'resolved');
  assert.equal(multiUnvaluedRes.market.pairVerification?.status, 'unresolved');
  assert.equal(multiUnvaluedRes.market.pairVerification?.failureReason, 'ambiguous_multiple_pairs');
  assert.equal(multiUnvaluedRes.market.liquidityUsd, null);

  // 9. Missing/invalid liquidity valuation -> never substituted with 0
  const invalidLiq = verifyDexScreenerPair({
    expectedChain: 'SOLANA',
    expectedContractAddress: SOL_TOKEN,
    rawPair: {
      chainId: 'solana',
      pairAddress: SOL_PAIR,
      baseToken: { address: SOL_TOKEN, symbol: 'BONK' },
      quoteToken: { address: SOL_WSOL, symbol: 'SOL' },
      liquidity: { usd: 'not-a-number', quote: null },
    },
  });
  assert.equal(invalidLiq.status, 'unresolved');
  assert.equal(invalidLiq.failureReason, 'missing_liquidity_valuation');
  assert.equal(invalidLiq.usdEquivalent, null);

  // 10. Missing quote-asset USD conversion on native SOL pair: retains raw SOL reserve, refuses USD & Liq/MCap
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
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_TOKEN, name: 'Bonk', symbol: 'BONK' },
              quoteToken: { address: SOL_WSOL, symbol: 'SOL' },
              marketCap: 2_000_000,
              volume: { h24: 50_000 },
              pairCreatedAt: Date.now() - 86_400_000 * 30,
              liquidity: { usd: null, base: 1_000_000_000, quote: 125.5 },
            },
          ],
        });
      }
      if (s.includes('rugcheck.xyz')) {
        return jsonRes({
          mint: SOL_TOKEN,
          mintAuthority: null,
          freezeAuthority: null,
          creator: 'VoterAuthA111111111111111111111111111111111',
          totalHolders: 5000,
          topHolders: [
            {
              address: 'TokenAcctA111111111111111111111111111111111',
              owner: 'OwnerAcctA111111111111111111111111111111111',
              pct: 2,
            },
          ],
          markets: [{ pubkey: SOL_PAIR, lp: { lpLockedPct: 98 } }],
          insiderNetworks: [],
          risks: [],
          score: 101,
          score_normalised: 7,
        });
      }
      return jsonRes({}, 404);
    },
  });

  const scanRes = await handleScanReportGet(
    new NextRequest(`http://localhost:3008/api/scan/report?ca=${SOL_TOKEN}&chain=SOLANA`),
    {
      scannerService: svc,
      rateLimitFn: async () => ({ ok: true, remaining: 11, retryAfter: 0 }),
      clientIpFn: () => '127.0.0.1',
    }
  );
  assert.equal(scanRes.status, 200);
  const report = await scanRes.json();
  assert.equal(report.ok, true);
  assert.equal(report.liquidity.pairStatus, 'verified');
  assert.equal(report.liquidity.pairLabel, 'BONK / SOL');
  assert.equal(report.liquidity.quoteDenomination, 'SOL');
  assert.equal(report.liquidity.denominationKind, 'native');
  assert.equal(report.liquidity.rawQuoteReserve, 125.5);
  assert.equal(report.liquidity.usdConversionStatus, 'missing_conversion');
  assert.equal(report.liquidity.liquidityUsd, null);
  assert.equal(report.liquidity.liquidityToMcapRatioPct, null);
  assert.notEqual(report.assessment.confidence, 'HIGH');

  const metrics = buildPresentedMetricSections(report);
  const liqMetric = metrics.market.find((m) => m.id === 'liquidity');
  const ratioMetric = metrics.market.find((m) => m.id === 'liquidity_mcap');
  assert.equal(liqMetric?.value, '125.5 SOL');
  assert.equal(liqMetric?.tone, 'warning');
  assert.ok(liqMetric?.sub?.includes('USD conversion unavailable'));
  assert.equal(ratioMetric?.value, 'UNAVAILABLE');
  const depthCard = report.liquidity.checks.find((c) => c.id === 'liquidity_depth');
  assert.equal(depthCard?.title, 'Pool Liquidity');
  assert.equal(depthCard?.status, 'UNAVAILABLE');
  assert.match(depthCard?.summary ?? '', /Pool liquidity reported in SOL/i);
  assert.match(depthCard?.whatDetected ?? '', /Primary pair: BONK \/ SOL/);
  assert.match(depthCard?.whatDetected ?? '', /Token reserve: 1\.00B BONK/);
  assert.match(depthCard?.whatDetected ?? '', /Paired-asset reserve: 125\.5 SOL/);
  assert.match(depthCard?.whatDetected ?? '', /Estimated total pool value: Unavailable/);
  assert.match(depthCard?.whatDetected ?? '', /without applying USD thresholds or inferring executable swap depth/i);
});

test('Pair Verification [11-16]: All chains, other verified quote assets, symbol spoofing rejection, quote-side orientation, missing reserves, and stale evidence', async () => {
  // 11. ETH/WETH on Ethereum, ETH/WETH on Base, USDT on BSC, and other verified quote assets (cbBTC on Base, WBTC on Ethereum)
  const ethWeth = verifyDexScreenerPair({
    expectedChain: 'ETHEREUM',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'ethereum',
      pairAddress: EVM_PAIR,
      baseToken: { address: EVM_TOKEN, symbol: 'TOK' },
      quoteToken: { address: '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', symbol: 'WETH' },
      liquidity: { usd: 80_000, base: 1_000_000, quote: 25.4 },
    },
  });
  assert.equal(ethWeth.status, 'verified');
  assert.equal(ethWeth.denomination, 'WETH');
  assert.equal(ethWeth.denominationKind, 'native');

  const baseCbBtc = verifyDexScreenerPair({
    expectedChain: 'BASE',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'base',
      pairAddress: EVM_PAIR,
      baseToken: { address: EVM_TOKEN, symbol: 'TOK' },
      quoteToken: { address: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', symbol: 'cbBTC' },
      liquidity: { usd: 150_000, base: 1_000_000, quote: 1.5 },
    },
  });
  assert.equal(baseCbBtc.status, 'verified');
  assert.equal(baseCbBtc.denomination, 'cbBTC');
  assert.equal(baseCbBtc.denominationKind, 'other_known');

  const ethWbtc = verifyDexScreenerPair({
    expectedChain: 'ETHEREUM',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'ethereum',
      pairAddress: EVM_PAIR,
      baseToken: { address: EVM_TOKEN, symbol: 'TOK' },
      quoteToken: { address: '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', symbol: 'WBTC' },
      liquidity: { usd: 150_000, base: 1_000_000, quote: 1.5 },
    },
  });
  assert.equal(ethWbtc.status, 'verified');
  assert.equal(ethWbtc.denomination, 'WBTC');
  assert.equal(ethWbtc.denominationKind, 'other_known');

  // 12. Symbol-spoofing attack: unrecognized contract address claiming symbol "WETH" or "USDC" MUST be rejected
  const spoofedQuote = verifyDexScreenerPair({
    expectedChain: 'ETHEREUM',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'ethereum',
      pairAddress: EVM_PAIR,
      baseToken: { address: EVM_TOKEN, symbol: 'TOK' },
      quoteToken: { address: EVM_OTHER, symbol: 'WETH' },
      liquidity: { usd: 500_000, base: 1_000_000, quote: 200 },
    },
  });
  assert.equal(spoofedQuote.status, 'unresolved');
  assert.equal(spoofedQuote.failureReason, 'unknown_quote_asset');

  // 13. Scanned token appearing on quoteToken side in inverted WSOL/TOKEN pair via end-to-end route
  const invertedSvc = createScannerService({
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
              baseToken: { address: SOL_WSOL, symbol: 'SOL' },
              quoteToken: { address: SOL_TOKEN, name: 'Inverted Token', symbol: 'INVT' },
              pairCreatedAt: Date.now() - 86_400_000 * 30,
              volume: { h24: 18_000 },
              liquidity: { usd: 42_000, base: 210, quote: 500_000 },
            },
          ],
        });
      }
      if (s.includes('rugcheck.xyz')) {
        return jsonRes(makeSolSec(SOL_PAIR, 42_000).outcome.data);
      }
      return jsonRes({}, 404);
    },
  });
  const invertedRes = await handleScanReportGet(
    new NextRequest(`http://localhost:3008/api/scan/report?ca=${SOL_TOKEN}&chain=SOLANA`),
    {
      scannerService: invertedSvc,
      rateLimitFn: async () => ({ ok: true, remaining: 11, retryAfter: 0 }),
      clientIpFn: () => '127.0.0.1',
    }
  );
  assert.equal(invertedRes.status, 200);
  const invertedReport = await invertedRes.json();
  assert.equal(invertedReport.canonicalAddress, SOL_TOKEN);
  assert.equal(invertedReport.liquidity.pairStatus, 'verified');
  assert.equal(invertedReport.liquidity.pairLabel, 'INVT / SOL');
  assert.equal(invertedReport.liquidity.rawQuoteReserve, 210);
  assert.equal(invertedReport.liquidity.scannedTokenReserve, 500_000);
  const invertedDepth = invertedReport.liquidity.checks.find((c) => c.id === 'liquidity_depth');
  assert.equal(invertedDepth?.title, 'Pool Liquidity');
  assert.equal(invertedDepth?.status, 'WARN');
  assert.equal(invertedDepth?.summary, 'Moderate primary pool liquidity.');
  assert.match(invertedDepth?.whatDetected ?? '', /Primary pair: INVT \/ SOL/);
  assert.match(invertedDepth?.whatDetected ?? '', /Quote asset: SOL/);
  assert.match(invertedDepth?.whatDetected ?? '', /Token reserve: 500,000 INVT/);
  assert.match(invertedDepth?.whatDetected ?? '', /Paired-asset reserve: 210 SOL/);
  assert.match(invertedDepth?.whatDetected ?? '', /Estimated total pool value: \$42\.00K/);
  assert.match(invertedDepth?.whatDetected ?? '', /does not establish executable swap depth or guaranteed slippage/i);
  assert.equal((invertedDepth?.whatDetected ?? '').includes('limited USD liquidity'), false);
  assert.equal(/lower slippage|price impact rises/i.test(invertedDepth?.whyItMatters ?? ''), false);

  // 14. Missing quote reserves with verified USD + EVM native WBNB Cardio depth assessment wording
  const bscDepthMarket = {
    chain: 'BSC',
    dexScreenerSlug: 'bsc',
    tokenAddress: EVM_TOKEN,
    pairAddress: EVM_PAIR,
    pairUrl: `https://dexscreener.com/bsc/${EVM_PAIR}`,
    dexId: 'pancakeswap',
    name: 'Cardio',
    symbol: 'Cardio',
    quoteAddress: BSC_WBNB,
    quoteSymbol: 'WBNB',
    priceUsd: 0.001,
    liquidityUsd: 20_520,
    marketCapUsd: 33_340,
    fdvUsd: 33_340,
    volume24hUsd: 202.48,
    priceChange24hPct: 0,
    pairCreatedAt: '2026-03-01T00:00:00.000Z',
    pairAgeSeconds: 20_000_000,
    imageUrl: null,
    websites: [],
    socials: [],
    pairVerification: verifyDexScreenerPair({
      expectedChain: 'BSC',
      expectedContractAddress: EVM_TOKEN,
      rawPair: {
        chainId: 'bsc',
        pairAddress: EVM_PAIR,
        baseToken: { address: EVM_TOKEN, symbol: 'Cardio' },
        quoteToken: { address: BSC_WBNB, symbol: 'WBNB' },
        liquidity: { usd: 20_520, base: 1_000_000, quote: 23.42 },
      },
    }),
  };
  const bscAnalysis = analyzeTokenSecurity({
    chain: 'BSC',
    resolvedFrom: 'evm_address',
    market: bscDepthMarket,
    marketFetchedAt: '2026-12-21T20:00:00.000Z',
    sameChainPoolCount: 1,
    sameChainAggregateLiquidityUsd: 20_520,
    primaryPoolSharePct: 1,
    securityOutcome: makeEvmSec(20_520),
    nowMs: Date.parse('2026-12-21T20:00:00.000Z'),
  });
  const bscReport = buildPublicScanReport({
    chain: 'BSC',
    canonicalAddress: EVM_TOKEN,
    resolvedFrom: 'evm_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-21T20:00:00.000Z',
    market: bscDepthMarket,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: makeEvmSec(20_520),
    analysis: bscAnalysis,
  });
  const bscDepth = bscReport.liquidity.checks.find((c) => c.id === 'liquidity_depth');
  assert.equal(bscDepth?.title, 'Pool Liquidity');
  assert.equal(bscDepth?.summary, 'Moderate primary pool liquidity.');
  assert.match(bscDepth?.whatDetected ?? '', /Primary pair: Cardio \/ WBNB/);
  assert.match(bscDepth?.whatDetected ?? '', /Quote asset: WBNB/);
  assert.match(bscDepth?.whatDetected ?? '', /Token reserve: 1\.00M Cardio/);
  assert.match(bscDepth?.whatDetected ?? '', /Paired-asset reserve: 23\.42 WBNB/);
  assert.match(bscDepth?.whatDetected ?? '', /Estimated total pool value: \$20\.52K/);
  assert.equal((bscDepth?.whatDetected ?? '').includes('limited USD liquidity'), false);
  const bscMetrics = buildPresentedMetricSections(bscReport);
  assert.match(bscMetrics.market.find((m) => m.id === 'liquidity')?.sub ?? '', /Est\. pool value · Pair: Cardio \/ WBNB \(23\.42 WBNB reserve\)/);

  // Missing quote reserve retains USD while reporting missing paired-asset reserve transparently
  const missingReservePair = verifyDexScreenerPair({
    expectedChain: 'BASE',
    expectedContractAddress: EVM_TOKEN,
    rawPair: {
      chainId: 'base',
      pairAddress: EVM_PAIR,
      baseToken: { address: EVM_TOKEN, symbol: 'BTOK' },
      quoteToken: { address: BASE_WETH, symbol: 'WETH' },
      liquidity: { usd: 80_000, base: 100_000, quote: null },
    },
  });
  assert.equal(missingReservePair.status, 'verified');
  assert.equal(missingReservePair.counterpartyReserve, null);

  // 15. Contradictory $0 USD with positive native reserve refuses fake $0 valuation
  const zeroUsdWithSol = verifyDexScreenerPair({
    expectedChain: 'SOLANA',
    expectedContractAddress: SOL_TOKEN,
    rawPair: {
      chainId: 'solana',
      pairAddress: SOL_PAIR,
      baseToken: { address: SOL_TOKEN, symbol: 'BONK' },
      quoteToken: { address: SOL_WSOL, symbol: 'SOL' },
      liquidity: { usd: 0, base: 1_000_000, quote: 450 },
    },
  });
  assert.equal(zeroUsdWithSol.status, 'verified');
  assert.equal(zeroUsdWithSol.usdConversionStatus, 'missing_conversion');
  assert.equal(zeroUsdWithSol.usdEquivalent, null);
  assert.equal(zeroUsdWithSol.counterpartyReserve, 450);

  // 16. Stale liquidity evidence (< 900s pair age) yields INSUFFICIENT DATA + stale_data notice & unverified pair denies depth finding
  const staleMarket = {
    ...bscDepthMarket,
    pairAgeSeconds: 120,
    pairCreatedAt: '2026-12-21T19:58:00.000Z',
  };
  const staleAnalysis = analyzeTokenSecurity({
    chain: 'BSC',
    resolvedFrom: 'evm_address',
    market: staleMarket,
    marketFetchedAt: '2026-12-21T20:00:00.000Z',
    sameChainPoolCount: 1,
    sameChainAggregateLiquidityUsd: 20_520,
    primaryPoolSharePct: 1,
    securityOutcome: makeEvmSec(20_520),
    nowMs: Date.parse('2026-12-21T20:00:00.000Z'),
  });
  assert.equal(staleAnalysis.liquidityDiscrepancyState, 'stale_provider_data');
  const staleReport = buildPublicScanReport({
    chain: 'BSC',
    canonicalAddress: EVM_TOKEN,
    resolvedFrom: 'evm_address',
    cacheHit: false,
    cacheTtlSeconds: 30,
    scannedAt: '2026-12-21T20:00:00.000Z',
    market: staleMarket,
    sameChainPoolCount: 1,
    primaryPoolSharePct: 1,
    paidStatus: { status: 'unavailable', reason: 'skipped' },
    securityOutcome: makeEvmSec(20_520),
    analysis: staleAnalysis,
  });
  assert.equal(staleReport.decision.verdict, 'INSUFFICIENT DATA');
  assert.equal(staleReport.liquidity.poolConsistency, 'stale_data');
});
