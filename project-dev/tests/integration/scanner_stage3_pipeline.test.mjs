import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { validateScannerInput } from '@/lib/scanner/input';
import { SOLANA_LEGACY_TOKEN_PROGRAM } from '@/lib/scanner/normalizers';
import {
  analyzeTokenSecurity,
  CANDIDATE_OWNER_APPROVAL_GATES,
  DEFAULT_SCANNER_POLICY_GATES,
} from '@/server/scanner/analyzer';
import { resolveChainAndMarketPair } from '@/server/scanner/pair-resolver';
import { fetchGoPlusTokenSecurity } from '@/server/scanner/providers/goplus';
import { fetchRugCheckReport } from '@/server/scanner/providers/rugcheck';
import { handleScanGet, handleScanReportGet } from '@/server/scanner/route-handler';
import { createMemoryScannerCacheStore, createScannerService } from '@/server/scanner/scan-service';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const SOL_PAIR = 'PrimaryPair11111111111111111111111111111111';
const EVM_ADDR = '0x1111111111111111111111111111111111111111';
const EVM_PAIR = '0x2222222222222222222222222222222222222222';

function jsonRes(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('Stage 3.2.8 Integration [1]: End-to-end Solana pipeline keeps unknown risks UNAVAILABLE and preserves pool share', async () => {
  const input = validateScannerInput(SOL_MINT);
  assert.equal(input.ok, true);

  const resolved = await resolveChainAndMarketPair(input.parsed, {
    now: () => 1_766_200_000_000,
    fetch: async () =>
      jsonRes({
        pairs: [
          {
            chainId: 'solana',
            dexId: 'raydium',
            pairAddress: SOL_PAIR,
            baseToken: { address: SOL_MINT, symbol: 'SOL' },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
            liquidity: { usd: 300_000 },
            marketCap: 2_000_000,
            pairCreatedAt: 1_760_000_000_000,
          },
          {
            chainId: 'solana',
            dexId: 'orca',
            pairAddress: 'SecondaryPair11111111111111111111111111111',
            baseToken: { address: SOL_MINT, symbol: 'SOL' },
            quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
            liquidity: { usd: 100_000 },
          },
        ],
      }),
  });
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.sameChainPoolCount, 2);
  assert.equal(resolved.sameChainAggregateLiquidityUsd, 400_000);
  assert.equal(resolved.primaryPoolSharePct, 0.75);

  const rc = await fetchRugCheckReport('SOLANA', resolved.canonicalAddress, {
    cooldowns: new Map(),
    primaryPairAddress: resolved.market.pairAddress,
    fetch: async () =>
      jsonRes({
        mint: SOL_MINT,
        mintAuthority: null,
        freezeAuthority: null,
        tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
        totalMarketLiquidity: 300_000,
        markets: [{ pubkey: SOL_PAIR, marketType: 'raydium', totalLiquidity: 300_000, lp: { lpLockedPct: 99 } }],
        topHolders: [
          { owner: SOL_PAIR, pct: 25 },
          ...Array.from({ length: 10 }, (_, i) => ({ owner: `Holder${i}11111111111111111111111111111`, pct: 1.5 })),
        ],
        insiderNetworks: [],
        risks: [{ name: 'Unknown Label', level: 'warn' }],
      }),
  });

  const report = analyzeTokenSecurity(
    {
      chain: resolved.chain,
      resolvedFrom: resolved.resolvedFrom,
      market: resolved.market,
      marketFetchedAt: resolved.marketFetchedAt,
      sameChainPoolCount: resolved.sameChainPoolCount,
      sameChainAggregateLiquidityUsd: resolved.sameChainAggregateLiquidityUsd,
      primaryPoolSharePct: resolved.primaryPoolSharePct,
      securityOutcome: { provider: 'rugcheck', outcome: rc },
    },
    CANDIDATE_OWNER_APPROVAL_GATES
  );

  assert.equal(report.checks.find((c) => c.checkId === 'auth_program_metadata_mutability')?.state, 'UNAVAILABLE');
  assert.equal(report.checks.find((c) => c.checkId === 'trade_transfer_restrictions')?.state, 'UNAVAILABLE');
  assert.equal(report.ownershipState, null);
  assert.equal(report.lpScopeState, 'exact_primary_match');
});

test('Stage 3.2.8 Integration [2]: End-to-end EVM pipeline defaults approval gates off and honors pair URL limits', async () => {
  const input = validateScannerInput(`https://dexscreener.com/base/${EVM_PAIR}`);
  assert.equal(input.ok, true);

  const resolved = await resolveChainAndMarketPair(input.parsed, {
    now: () => 1_766_200_000_000,
    fetch: async () =>
      jsonRes({
        pairs: [
          {
            chainId: 'base',
            dexId: 'uniswap_v2',
            pairAddress: EVM_PAIR,
            baseToken: { address: EVM_ADDR, symbol: 'BASE' },
            quoteToken: { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH' },
            liquidity: { usd: 250_000 },
            marketCap: 2_000_000,
            pairCreatedAt: 1_760_000_000_000,
          },
        ],
      }),
  });
  assert.equal(resolved.status, 'resolved');
  assert.equal(resolved.primaryPoolSharePct, null);
  assert.equal(resolved.sameChainPoolCount, null);

  const gp = await fetchGoPlusTokenSecurity('BASE', resolved.canonicalAddress, {
    cooldowns: new Map(),
    primaryPairAddress: resolved.market.pairAddress,
    dexId: resolved.market.dexId,
    fetch: async () =>
      jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            is_open_source: '1',
            is_proxy: '0',
            is_mintable: '0',
            can_take_back_ownership: '0',
            owner_change_balance: '0',
            hidden_owner: '0',
            selfdestruct: '0',
            is_honeypot: '0',
            buy_tax: '0.01',
            sell_tax: '0.01',
            owner_address: '0x0000000000000000000000000000000000000000',
            holders: [{ address: '0x5555555555555555555555555555555555555555', percent: '0.05' }],
            lp_holders: [{ address: '0x000000000000000000000000000000000000dead', percent: '0.99', is_locked: 1 }],
          },
        },
      }),
  });

  const report = analyzeTokenSecurity(
    {
      chain: resolved.chain,
      resolvedFrom: resolved.resolvedFrom,
      market: resolved.market,
      marketFetchedAt: resolved.marketFetchedAt,
      sameChainPoolCount: resolved.sameChainPoolCount,
      sameChainAggregateLiquidityUsd: resolved.sameChainAggregateLiquidityUsd,
      primaryPoolSharePct: resolved.primaryPoolSharePct,
      securityOutcome: { provider: 'goplus', outcome: gp },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );

  assert.equal(report.ownershipState, 'unknown_ownership');
  assert.equal(report.confidence, 'LOW'); // null pool share from single-pair URL lookup
  assert.equal(report.checks.find((c) => c.checkId === 'trade_tax_anomaly')?.state, 'UNAVAILABLE');
});

test('Stage 3.2.9 Integration [3]: Public GET /api/scan and GET /api/scan/report return equivalent sanitized reports with zero fee/raw/internal leakage', async () => {
  const FORBIDDEN_SUBSTRINGS = [
    'transferfee',
    'transfer fee',
    'transfer-fee',
    'token-2022',
    'token2022',
    'currentepoch',
    'selectedconfiguration',
    'transferfeemaxfee',
    'transferfeeauthoritymutable',
    'buytaxpct',
    'selltaxpct',
    'trade_tax_anomaly',
    'riskevidence',
    'unknownrisks',
    'policygaps',
    'policygapnotices',
    'appliedceilings',
    'unverifiedreasons',
    'rawevaluatedscore',
    'coverageadjustedscore',
    'reportsource',
    'scan:v1:',
  ];

  // Invoke analyzer internally in the same process first
  const internalCheck = analyzeTokenSecurity(
    {
      chain: 'SOLANA',
      resolvedFrom: 'solana_address',
      market: {
        chain: 'SOLANA',
        dexScreenerSlug: 'solana',
        tokenAddress: SOL_MINT,
        pairAddress: SOL_PAIR,
        pairUrl: 'https://dexscreener.com/solana/pair',
        dexId: 'raydium',
        name: 'Sol',
        symbol: 'SOL',
        quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
        quoteSymbol: 'USDC',
        priceUsd: 1,
        liquidityUsd: 300_000,
        marketCapUsd: 2_000_000,
        fdvUsd: 2_000_000,
        volume24hUsd: 50_000,
        priceChange24hPct: 1,
        pairCreatedAt: '2026-11-01T00:00:00.000Z',
        pairAgeSeconds: 1_000_000,
        imageUrl: null,
        websites: [],
        socials: [],
      },
      marketFetchedAt: '2026-12-20T12:00:00.000Z',
      sameChainPoolCount: 1,
      sameChainAggregateLiquidityUsd: 300_000,
      primaryPoolSharePct: 1,
      securityOutcome: { provider: 'rugcheck', outcome: { status: 'timeout' } },
    },
    DEFAULT_SCANNER_POLICY_GATES
  );
  assert.equal(internalCheck.classification, 'UNVERIFIED');

  const mockFetch = async (url) => {
    const s = String(url);
    if (s.includes('dexscreener.com/latest/dex/tokens')) {
      if (s.includes(SOL_MINT)) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              liquidity: { usd: 300_000 },
            },
          ],
        });
      }
      return jsonRes({
        pairs: [
          {
            chainId: 'ethereum',
            dexId: 'uniswap_v2',
            pairAddress: EVM_PAIR,
            baseToken: { address: EVM_ADDR, symbol: 'ETH' },
            quoteToken: { address: '0x0000000000000000000000000000000000000000', symbol: 'WETH' },
            liquidity: { usd: 250_000 },
          },
        ],
      });
    }
    if (s.includes('dexscreener.com/orders')) return jsonRes([]);
    if (s.includes('rugcheck.xyz')) {
      return jsonRes({
        mint: SOL_MINT,
        mintAuthority: null,
        freezeAuthority: null,
        tokenProgram: SOLANA_LEGACY_TOKEN_PROGRAM,
        transferFee: { pct: 15, enable: true },
        markets: [{ pubkey: SOL_PAIR, totalLiquidity: 300_000, lp: { lpLockedPct: 95 } }],
        risks: [
          { name: 'Fee config enabled', level: 'warn', score: 200, description: 'Mutable fee', value: '' },
        ],
      });
    }
    if (s.includes('gopluslabs.io')) {
      return jsonRes({
        code: 1,
        result: {
          [EVM_ADDR]: {
            is_open_source: '1',
            is_honeypot: '0',
            owner_change_balance: '1',
            buy_tax: '0.01',
            sell_tax: '0.90',
          },
        },
      });
    }
    return jsonRes({}, 404);
  };

  const svc = createScannerService({
    store: createMemoryScannerCacheStore(),
    fetch: mockFetch,
    cooldowns: new Map(),
    includePaidStatus: false,
  });

  const allowRl = async () => ({ ok: true, retryAfter: 60 });
  const solLegacyRes = await handleScanGet(
    new NextRequest(`http://localhost/api/scan?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRl, clientIpFn: () => '127.0.0.1' }
  );
  const solReportRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: svc, rateLimitFn: allowRl, clientIpFn: () => '127.0.0.1' }
  );
  const evmLegacyRes = await handleScanGet(
    new NextRequest(`http://localhost/api/scan?ca=${encodeURIComponent(EVM_ADDR)}&chain=ethereum`),
    { scannerService: svc, rateLimitFn: allowRl, clientIpFn: () => '127.0.0.1' }
  );
  const evmReportRes = await handleScanReportGet(
    new NextRequest(`http://localhost/api/scan/report?ca=${encodeURIComponent(EVM_ADDR)}&chain=ethereum`),
    { scannerService: svc, rateLimitFn: allowRl, clientIpFn: () => '127.0.0.1' }
  );

  for (const [legacyRes, reportRes] of [
    [solLegacyRes, solReportRes],
    [evmLegacyRes, evmReportRes],
  ]) {
    assert.equal(legacyRes.status, 200);
    assert.equal(reportRes.status, 200);
    assert.equal(legacyRes.headers.get('cache-control'), 'no-store');
    assert.equal(reportRes.headers.get('cache-control'), 'no-store');
    const legacyBody = await legacyRes.json();
    const reportBody = await reportRes.json();
    assert.deepEqual(
      { ...legacyBody, cache: { ...legacyBody.cache, hit: false } },
      { ...reportBody, cache: { ...reportBody.cache, hit: false } },
      'GET /api/scan and GET /api/scan/report must return equivalent sanitized public reports'
    );
    assert.equal('security' in legacyBody, false, 'Must not expose raw security observations');
    assert.equal('key' in legacyBody.cache, false, 'Must not expose internal cache key');
    const lower = JSON.stringify(legacyBody).toLowerCase();
    for (const needle of FORBIDDEN_SUBSTRINGS) {
      assert.equal(lower.includes(needle), false, `Public response leaked forbidden token: ${needle}`);
    }
  }

  // Oversized RugCheck response (> 512 KB) degrades cleanly to partial + UNVERIFIED + score: null + 512 KB notice
  const oversizedSvc = createScannerService({
    store: createMemoryScannerCacheStore(),
    cooldowns: new Map(),
    includePaidStatus: false,
    fetch: async (url) => {
      const s = String(url);
      if (s.includes('dexscreener.com/latest/dex/tokens')) {
        return jsonRes({
          pairs: [
            {
              chainId: 'solana',
              dexId: 'raydium',
              pairAddress: SOL_PAIR,
              baseToken: { address: SOL_MINT, symbol: 'SOL' },
              quoteToken: { address: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', symbol: 'USDC' },
              liquidity: { usd: 300_000 },
            },
          ],
        });
      }
      if (s.includes('rugcheck.xyz')) {
        return new Response('x'.repeat(6 * 1024 * 1024 + 100), {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
            'content-length': String(6 * 1024 * 1024 + 100),
          },
        });
      }
      return jsonRes({}, 404);
    },
  });
  const overRes = await handleScanGet(
    new NextRequest(`http://localhost/api/scan?ca=${encodeURIComponent(SOL_MINT)}`),
    { scannerService: oversizedSvc, rateLimitFn: allowRl, clientIpFn: () => '127.0.0.1' }
  );
  assert.equal(overRes.status, 200);
  assert.equal(overRes.headers.get('cache-control'), 'no-store');
  const overBody = await overRes.json();
  assert.equal(overBody.assessment.completeness, 'partial');
  assert.equal(overBody.assessment.classification, 'UNVERIFIED');
  assert.equal(overBody.assessment.score, null);
  assert.match(overBody.assessment.providerNotice, /512 KB/);
  assert.equal('security' in overBody, false);
  const overLower = JSON.stringify(overBody).toLowerCase();
  for (const needle of FORBIDDEN_SUBSTRINGS) {
    assert.equal(overLower.includes(needle), false, `Oversized response leaked forbidden token: ${needle}`);
  }
});
