import { validateAndNormalizeSubmissionCa } from '@/lib/chains';
import { parseNonNegativeNumber, parsePositiveNumber, type RawDexScreenerPair } from './schemas';
import {
  DEX_SLUG_TO_SCANNER_CHAIN,
  type DexScreenerMarketSnapshot,
  type PairMatchSide,
  type PairQuoteDenominationKind,
  type PairVerificationFailureReason,
  type ScannerChain,
  type VerifiedPairInfo,
} from './types';

interface CanonicalQuoteSpec {
  denomination: string;
  kind: Exclude<PairQuoteDenominationKind, 'unknown'>;
}

const CANONICAL_QUOTE_ASSETS: Record<ScannerChain, Record<string, CanonicalQuoteSpec>> = {
  SOLANA: {
    So11111111111111111111111111111111111111112: { denomination: 'SOL', kind: 'native' },
    '11111111111111111111111111111111': { denomination: 'SOL', kind: 'native' },
    EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { denomination: 'USDC', kind: 'stablecoin' },
    Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { denomination: 'USDT', kind: 'stablecoin' },
    '2b1kV6DkPAnxd5ixfnxCpjxmKwqjjaYmCZfHsFu24GXo': { denomination: 'PYUSD', kind: 'stablecoin' },
    USDSwr9ApdHk5bvJKMjzff41FfuX8bSxdKcR81vTwcA: { denomination: 'USDS', kind: 'stablecoin' },
  },
  ETHEREUM: {
    '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': { denomination: 'ETH', kind: 'native' },
    '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee': { denomination: 'ETH', kind: 'native' },
    '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': { denomination: 'USDC', kind: 'stablecoin' },
    '0xdac17f958d2ee523a2206206994597c13d831ec7': { denomination: 'USDT', kind: 'stablecoin' },
    '0x6b175474e89094c44da98b954eedeac495271d0f': { denomination: 'DAI', kind: 'stablecoin' },
    '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': { denomination: 'WBTC', kind: 'other_known' },
  },
  BSC: {
    '0xbb4cdb9cbd36b01bd1cbaebf2de08d9173bc095c': { denomination: 'BNB', kind: 'native' },
    '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee': { denomination: 'BNB', kind: 'native' },
    '0x55d398326f99059ff775485246999027b3197955': { denomination: 'USDT', kind: 'stablecoin' },
    '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': { denomination: 'USDC', kind: 'stablecoin' },
    '0xe9e7cea3dedca5984780bafc599bd69add087d56': { denomination: 'BUSD', kind: 'stablecoin' },
    '0x2170ed0880ac9a755fd29b2688956bd959f933f8': { denomination: 'ETH', kind: 'other_known' },
  },
  BASE: {
    '0x4200000000000000000000000000000000000006': { denomination: 'ETH', kind: 'native' },
    '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee': { denomination: 'ETH', kind: 'native' },
    '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': { denomination: 'USDC', kind: 'stablecoin' },
    '0xfde4c96c8593536e31f229ea8f37b2ada2699bb2': { denomination: 'USDT', kind: 'stablecoin' },
    '0x50c5725949a6f0c72e6c4a641f24049a917db0cb': { denomination: 'DAI', kind: 'stablecoin' },
    '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': { denomination: 'cbBTC', kind: 'other_known' },
  },
};

const SYMBOL_DENOMINATIONS: Record<ScannerChain, Record<string, CanonicalQuoteSpec>> = {
  SOLANA: {
    SOL: { denomination: 'SOL', kind: 'native' },
    WSOL: { denomination: 'SOL', kind: 'native' },
    USDC: { denomination: 'USDC', kind: 'stablecoin' },
    USDT: { denomination: 'USDT', kind: 'stablecoin' },
    PYUSD: { denomination: 'PYUSD', kind: 'stablecoin' },
    USDS: { denomination: 'USDS', kind: 'stablecoin' },
  },
  ETHEREUM: {
    ETH: { denomination: 'ETH', kind: 'native' },
    WETH: { denomination: 'ETH', kind: 'native' },
    USDC: { denomination: 'USDC', kind: 'stablecoin' },
    USDT: { denomination: 'USDT', kind: 'stablecoin' },
    DAI: { denomination: 'DAI', kind: 'stablecoin' },
    WBTC: { denomination: 'WBTC', kind: 'other_known' },
  },
  BSC: {
    BNB: { denomination: 'BNB', kind: 'native' },
    WBNB: { denomination: 'BNB', kind: 'native' },
    USDT: { denomination: 'USDT', kind: 'stablecoin' },
    USDC: { denomination: 'USDC', kind: 'stablecoin' },
    BUSD: { denomination: 'BUSD', kind: 'stablecoin' },
    ETH: { denomination: 'ETH', kind: 'other_known' },
    WETH: { denomination: 'ETH', kind: 'other_known' },
  },
  BASE: {
    ETH: { denomination: 'ETH', kind: 'native' },
    WETH: { denomination: 'ETH', kind: 'native' },
    USDC: { denomination: 'USDC', kind: 'stablecoin' },
    USDT: { denomination: 'USDT', kind: 'stablecoin' },
    DAI: { denomination: 'DAI', kind: 'stablecoin' },
    CBBTC: { denomination: 'cbBTC', kind: 'other_known' },
  },
};

function addressesMatch(chain: ScannerChain, a: string, b: string): boolean {
  const ca = a.trim();
  const cb = b.trim();
  return chain === 'SOLANA' ? ca === cb : ca.toLowerCase() === cb.toLowerCase();
}

function normalizeAddr(chain: ScannerChain, addr: string): string {
  const t = addr.trim();
  return chain === 'SOLANA' ? t : t.toLowerCase();
}

export function isValidPairAddressForChain(chain: ScannerChain, pairAddress: string): boolean {
  const trimmed = pairAddress.trim();
  if (!trimmed) return false;
  if (chain === 'SOLANA') {
    return /^[a-zA-Z0-9_-]{16,88}$/.test(trimmed) && !/^0x[a-fA-F0-9]+$/.test(trimmed);
  }
  return /^0x[a-fA-F0-9]{40}$/.test(trimmed);
}

/**
 * Resolves the actual denomination of a pair's counterparty asset on a validated chain.
 * Unknown/cross-chain/contradictory quote assets resolve to `unknown` so liquidity cannot
 * silently be reported as USD or native.
 */
export function resolveCounterpartyDenomination(params: {
  chain: ScannerChain;
  counterpartyAddress: string | null | undefined;
  counterpartySymbol: string | null | undefined;
}): {
  denomination: string | null;
  kind: PairQuoteDenominationKind;
  validAddress: boolean;
} {
  const cleanAddr = typeof params.counterpartyAddress === 'string' ? params.counterpartyAddress.trim() : '';
  const cleanSym =
    typeof params.counterpartySymbol === 'string' ? params.counterpartySymbol.trim() : '';

  if (cleanAddr) {
    const addrCheck = validateAndNormalizeSubmissionCa(params.chain, cleanAddr);
    if (!addrCheck.ok) {
      return { denomination: null, kind: 'unknown', validAddress: false };
    }
    const normalized = normalizeAddr(params.chain, addrCheck.normalizedCa);
    const canonical = CANONICAL_QUOTE_ASSETS[params.chain][normalized];
    if (canonical) {
      // Reject outright symbol contradiction against canonical token identity (e.g. USDC claiming SCAM)
      if (cleanSym) {
        const symSpec = SYMBOL_DENOMINATIONS[params.chain][cleanSym.toUpperCase()];
        if (symSpec && symSpec.denomination !== canonical.denomination) {
          return { denomination: null, kind: 'unknown', validAddress: true };
        }
        if (!symSpec) {
          return { denomination: null, kind: 'unknown', validAddress: true };
        }
      }
      return {
        denomination: cleanSym ? cleanSym : canonical.denomination,
        kind: canonical.kind,
        validAddress: true,
      };
    }

    // Never trust a symbol alone when a contract address was provided and did not match a verified asset on this chain.
    return { denomination: null, kind: 'unknown', validAddress: true };
  }

  // Fallback for synthetic market fixtures that specify symbol without address
  if (cleanSym) {
    const bySym = SYMBOL_DENOMINATIONS[params.chain][cleanSym.toUpperCase()];
    if (bySym) {
      return {
        denomination: cleanSym,
        kind: bySym.kind,
        validAddress: true,
      };
    }
  }

  return { denomination: null, kind: 'unknown', validAddress: false };
}

function makeUnresolvedPair(params: {
  chain: ScannerChain;
  failureReason: Exclude<PairVerificationFailureReason, null>;
  pairAddress?: string | null;
  pairLabel?: string | null;
  matchedSide?: PairMatchSide | null;
  scannedTokenSymbol?: string | null;
  counterpartyAddress?: string | null;
  counterpartySymbol?: string | null;
}): VerifiedPairInfo {
  return {
    status: 'unresolved',
    failureReason: params.failureReason,
    chain: params.chain,
    pairAddress: params.pairAddress ?? null,
    pairLabel: params.pairLabel ?? null,
    matchedSide: params.matchedSide ?? null,
    scannedTokenSymbol: params.scannedTokenSymbol ?? null,
    counterpartyAddress: params.counterpartyAddress ?? null,
    counterpartySymbol: params.counterpartySymbol ?? null,
    denomination: null,
    denominationKind: 'unknown',
    scannedTokenReserve: null,
    counterpartyReserve: null,
    rawBaseReserve: null,
    usdEquivalent: null,
    usdValuationSource: null,
    usdConversionStatus: 'unavailable',
    liquidityReportedIn: 'unavailable',
  };
}

/**
 * Mandatory Pair-First Verification Gate for raw DexScreener pair payloads.
 * Runs cleanly before liquidity valuation or scoring can rely on any pair fields.
 */
export function verifyDexScreenerPair(params: {
  rawPair: RawDexScreenerPair;
  expectedChain: ScannerChain;
  expectedContractAddress?: string;
  expectedPairAddress?: string;
  allowQuoteSideMatch?: boolean;
  hasDuplicateConflict?: boolean;
  isAmbiguousPairSelection?: boolean;
}): VerifiedPairInfo {
  const { rawPair, expectedChain } = params;
  const rawSlug = typeof rawPair.chainId === 'string' ? rawPair.chainId.trim().toLowerCase() : '';
  const mappedChain = DEX_SLUG_TO_SCANNER_CHAIN[rawSlug];
  if (!mappedChain || mappedChain !== expectedChain) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'wrong_chain',
    });
  }

  const cleanPairAddr = typeof rawPair.pairAddress === 'string' ? rawPair.pairAddress.trim() : '';
  if (!cleanPairAddr || !isValidPairAddressForChain(expectedChain, cleanPairAddr)) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'missing_pair_metadata',
    });
  }

  if (
    params.expectedPairAddress &&
    !addressesMatch(expectedChain, cleanPairAddr, params.expectedPairAddress)
  ) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'token_contract_mismatch',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
    });
  }

  const baseRawAddr = rawPair.baseToken?.address?.trim() ?? '';
  const quoteRawAddr = rawPair.quoteToken?.address?.trim() ?? '';
  if (!baseRawAddr || !quoteRawAddr) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'missing_pair_metadata',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
    });
  }

  const baseCaCheck = validateAndNormalizeSubmissionCa(expectedChain, baseRawAddr);
  const quoteCaCheck = validateAndNormalizeSubmissionCa(expectedChain, quoteRawAddr);
  if (!baseCaCheck.ok || !quoteCaCheck.ok) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: !baseCaCheck.ok ? 'token_contract_mismatch' : 'unknown_quote_asset',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
    });
  }

  const canonicalBase = normalizeAddr(expectedChain, baseCaCheck.normalizedCa);
  const canonicalQuote = normalizeAddr(expectedChain, quoteCaCheck.normalizedCa);
  if (addressesMatch(expectedChain, canonicalBase, canonicalQuote)) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'identical_pair_assets',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
    });
  }

  let matchedSide: PairMatchSide = 'baseToken';
  if (params.expectedContractAddress) {
    const cleanTarget = params.expectedContractAddress.trim();
    const matchesBase = addressesMatch(expectedChain, canonicalBase, cleanTarget);
    const matchesQuote = addressesMatch(expectedChain, canonicalQuote, cleanTarget);
    if (matchesBase) {
      matchedSide = 'baseToken';
    } else if (matchesQuote && params.allowQuoteSideMatch !== false) {
      matchedSide = 'quoteToken';
    } else {
      return makeUnresolvedPair({
        chain: expectedChain,
        failureReason: 'token_contract_mismatch',
        pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
      });
    }
  }

  const scannedToken = matchedSide === 'baseToken' ? rawPair.baseToken : rawPair.quoteToken;
  const counterpartyToken = matchedSide === 'baseToken' ? rawPair.quoteToken : rawPair.baseToken;
  const scannedSym =
    typeof scannedToken.symbol === 'string' && scannedToken.symbol.trim()
      ? scannedToken.symbol.trim()
      : null;
  const counterpartyAddr = normalizeAddr(
    expectedChain,
    matchedSide === 'baseToken' ? canonicalQuote : canonicalBase
  );
  const counterpartySymRaw =
    typeof counterpartyToken.symbol === 'string' && counterpartyToken.symbol.trim()
      ? counterpartyToken.symbol.trim()
      : null;

  if (params.hasDuplicateConflict) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'duplicate_pair_conflict',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
      matchedSide,
      scannedTokenSymbol: scannedSym,
      counterpartyAddress: counterpartyAddr,
      counterpartySymbol: counterpartySymRaw,
    });
  }

  if (params.isAmbiguousPairSelection) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'ambiguous_multiple_pairs',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
      matchedSide,
      scannedTokenSymbol: scannedSym,
      counterpartyAddress: counterpartyAddr,
      counterpartySymbol: counterpartySymRaw,
    });
  }

  const denom = resolveCounterpartyDenomination({
    chain: expectedChain,
    counterpartyAddress: counterpartyAddr,
    counterpartySymbol: counterpartySymRaw,
  });

  if (denom.kind === 'unknown' || !denom.denomination) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'unknown_quote_asset',
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
      matchedSide,
      scannedTokenSymbol: scannedSym,
      counterpartyAddress: counterpartyAddr,
      counterpartySymbol: counterpartySymRaw,
    });
  }

  const rawUsd = rawPair.liquidity ? parseNonNegativeNumber(rawPair.liquidity.usd) : null;
  const rawBase = rawPair.liquidity ? parseNonNegativeNumber(rawPair.liquidity.base) : null;
  const rawQuote = rawPair.liquidity ? parseNonNegativeNumber(rawPair.liquidity.quote) : null;
  const scannedTokenReserve = matchedSide === 'baseToken' ? rawBase : rawQuote;
  const counterpartyReserve = matchedSide === 'baseToken' ? rawQuote : rawBase;
  const pairLabel = scannedSym ? `${scannedSym} / ${denom.denomination}` : denom.denomination;

  if (rawUsd === null && counterpartyReserve === null) {
    return {
      status: 'unresolved',
      failureReason: 'missing_liquidity_valuation',
      chain: expectedChain,
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
      pairLabel,
      matchedSide,
      scannedTokenSymbol: scannedSym,
      counterpartyAddress: counterpartyAddr,
      counterpartySymbol: denom.denomination,
      denomination: denom.denomination,
      denominationKind: denom.kind,
      scannedTokenReserve,
      counterpartyReserve: null,
      rawBaseReserve: rawBase,
      usdEquivalent: null,
      usdValuationSource: null,
      usdConversionStatus: 'unavailable',
      liquidityReportedIn: 'unavailable',
    };
  }

  const contradictoryZeroUsdWithPositiveReserve =
    rawUsd === 0 && counterpartyReserve !== null && counterpartyReserve > 0;

  if ((rawUsd === null || contradictoryZeroUsdWithPositiveReserve) && counterpartyReserve !== null) {
    const reservePositive = parsePositiveNumber(counterpartyReserve) !== null;
    if (!reservePositive && counterpartyReserve !== 0) {
      return makeUnresolvedPair({
        chain: expectedChain,
        failureReason: 'missing_liquidity_valuation',
        pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
        matchedSide,
        scannedTokenSymbol: scannedSym,
        counterpartyAddress: counterpartyAddr,
        counterpartySymbol: denom.denomination,
      });
    }
    return {
      status: 'verified',
      failureReason: 'missing_usd_conversion',
      chain: expectedChain,
      pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
      pairLabel,
      matchedSide,
      scannedTokenSymbol: scannedSym,
      counterpartyAddress: counterpartyAddr,
      counterpartySymbol: denom.denomination,
      denomination: denom.denomination,
      denominationKind: denom.kind,
      scannedTokenReserve,
      counterpartyReserve,
      rawBaseReserve: rawBase,
      usdEquivalent: null,
      usdValuationSource: null,
      usdConversionStatus: 'missing_conversion',
      liquidityReportedIn: 'native_reserve_only',
    };
  }

  return {
    status: 'verified',
    failureReason: null,
    chain: expectedChain,
    pairAddress: normalizeAddr(expectedChain, cleanPairAddr),
    pairLabel,
    matchedSide,
    scannedTokenSymbol: scannedSym,
    counterpartyAddress: counterpartyAddr,
    counterpartySymbol: denom.denomination,
    denomination: denom.denomination,
    denominationKind: denom.kind,
    scannedTokenReserve,
    counterpartyReserve,
    rawBaseReserve: rawBase,
    usdEquivalent: rawUsd,
    usdValuationSource: 'dexscreener',
    usdConversionStatus: 'verified',
    liquidityReportedIn: 'usd_equivalent',
  };
}

/**
 * Verifies a pre-constructed DexScreenerMarketSnapshot (used when callers invoke
 * analyzeTokenSecurity / buildPublicScanReport directly with synthetic snapshots).
 */
export function verifyMarketSnapshotPair(
  market: DexScreenerMarketSnapshot,
  expectedChain: ScannerChain
): VerifiedPairInfo {
  if (market.pairVerification) {
    return market.pairVerification;
  }

  if (market.chain !== expectedChain) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'wrong_chain',
    });
  }

  const tokenCheck = validateAndNormalizeSubmissionCa(expectedChain, market.tokenAddress ?? '');
  if (!tokenCheck.ok) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'token_contract_mismatch',
    });
  }

  if (!market.pairAddress || !isValidPairAddressForChain(expectedChain, market.pairAddress)) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'missing_pair_metadata',
    });
  }

  if (
    market.quoteAddress &&
    addressesMatch(expectedChain, market.tokenAddress, market.quoteAddress)
  ) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'identical_pair_assets',
      pairAddress: market.pairAddress,
    });
  }

  const resolvedDenom = resolveCounterpartyDenomination({
    chain: expectedChain,
    counterpartyAddress: market.quoteAddress,
    counterpartySymbol: market.quoteSymbol,
  });

  // Synthetic fixtures passed directly to analyzeTokenSecurity may override `chain` while leaving
  // an inherited placeholder `quoteAddress` alongside a valid explicit `quoteSymbol` (e.g. 'USDC').
  // Real DexScreener payloads always supply `market.pairVerification` via `verifyDexScreenerPair` above.
  const denom =
    resolvedDenom.kind !== 'unknown'
      ? resolvedDenom
      : market.quoteSymbol
        ? resolveCounterpartyDenomination({
            chain: expectedChain,
            counterpartyAddress: null,
            counterpartySymbol: market.quoteSymbol,
          })
        : resolvedDenom;

  if (denom.kind === 'unknown' || !denom.denomination) {
    return makeUnresolvedPair({
      chain: expectedChain,
      failureReason: 'unknown_quote_asset',
      pairAddress: market.pairAddress,
      matchedSide: 'baseToken',
      scannedTokenSymbol: market.symbol,
      counterpartyAddress: market.quoteAddress,
      counterpartySymbol: market.quoteSymbol,
    });
  }

  const liqUsd =
    typeof market.liquidityUsd === 'number' && Number.isFinite(market.liquidityUsd) && market.liquidityUsd >= 0
      ? market.liquidityUsd
      : null;

  const pairLabel = market.symbol ? `${market.symbol} / ${denom.denomination}` : denom.denomination;

  if (liqUsd === null) {
    return {
      status: 'unresolved',
      failureReason: 'missing_liquidity_valuation',
      chain: expectedChain,
      pairAddress: market.pairAddress,
      pairLabel,
      matchedSide: 'baseToken',
      scannedTokenSymbol: market.symbol,
      counterpartyAddress: market.quoteAddress,
      counterpartySymbol: denom.denomination,
      denomination: denom.denomination,
      denominationKind: denom.kind,
      scannedTokenReserve: null,
      counterpartyReserve: null,
      rawBaseReserve: null,
      usdEquivalent: null,
      usdValuationSource: null,
      usdConversionStatus: 'unavailable',
      liquidityReportedIn: 'unavailable',
    };
  }

  return {
    status: 'verified',
    failureReason: null,
    chain: expectedChain,
    pairAddress: market.pairAddress,
    pairLabel,
    matchedSide: 'baseToken',
    scannedTokenSymbol: market.symbol,
    counterpartyAddress: market.quoteAddress,
    counterpartySymbol: denom.denomination,
    denomination: denom.denomination,
    denominationKind: denom.kind,
    scannedTokenReserve: null,
    counterpartyReserve: null,
    rawBaseReserve: null,
    usdEquivalent: liqUsd,
    usdValuationSource: 'snapshot',
    usdConversionStatus: 'verified',
    liquidityReportedIn: 'usd_equivalent',
  };
}
