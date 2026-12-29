import { validateAndNormalizeSubmissionCa } from '@/lib/chains';
import {
  SCANNER_CHAIN_SPECS,
  type AmbiguousChainCandidate,
  type DexScreenerMarketSnapshot,
  type ParsedScannerInput,
  type ProviderOutcome,
  type ScannerChain,
} from '@/lib/scanner/types';
import { resolveCounterpartyDenomination } from '@/lib/scanner/pair-verification';
import {
  addressesEqualForChain,
  fetchDexScreenerPairByAddress,
  fetchDexScreenerTokenPairs,
  filterSupportedBaseTokenPairs,
  normalizeAddressForChain,
  toDexScreenerMarketSnapshot,
  type SupportedPairEntry,
} from './providers/dexscreener';
import type { ProviderHttpDeps } from './providers/http';

export type PairResolutionResult =
  | {
      status: 'resolved';
      chain: ScannerChain;
      canonicalAddress: string;
      resolvedFrom: ParsedScannerInput['kind'];
      market: DexScreenerMarketSnapshot;
      marketFetchedAt: string;
      sameChainPoolCount: number | null;
      sameChainAggregateLiquidityUsd: number | null;
      primaryPoolSharePct: number | null;
      hasDuplicatePoolConflict?: boolean;
    }
  | {
      status: 'ambiguous';
      address: string;
      candidates: AmbiguousChainCandidate[];
      fetchedAt: string;
    }
  | {
      status: 'no_match';
    }
  | {
      status: 'unsupported_chain';
      unsupportedChains: string[];
    }
  | {
      status: 'provider_failure';
      outcome: Exclude<ProviderOutcome<never>, { status: 'ok' } | { status: 'no_match' }>;
    };

function pickBestPairOnChain(entries: SupportedPairEntry[]): SupportedPairEntry {
  const sorted = [...entries].sort((a, b) => {
    const liqDiff = (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1);
    if (liqDiff !== 0) return liqDiff;
    const addrA = a.rawPair.pairAddress || '';
    const addrB = b.rawPair.pairAddress || '';
    return addrA.localeCompare(addrB);
  });
  return sorted[0];
}

function mapFailure(
  outcome: Exclude<ProviderOutcome<unknown>, { status: 'ok' } | { status: 'no_match' }>
): PairResolutionResult {
  return {
    status: 'provider_failure',
    outcome,
  };
}

/**
 * Resolves a validated scanner input into either a single verified (chain, tokenAddress, market)
 * target, a deterministic multi-chain EVM ambiguity list, or an explicit failure/no-match state.
 * Never picks a highest-liquidity pair across mismatched chains or quote-token matches, and never
 * passes a pair address as a token contract address.
 */
export async function resolveChainAndMarketPair(
  parsed: ParsedScannerInput,
  deps: ProviderHttpDeps = {}
): Promise<PairResolutionResult> {
  const nowMs = (deps.now ?? Date.now)();

  if (parsed.kind === 'dexscreener_pair_url') {
    const pairOutcome = await fetchDexScreenerPairByAddress(parsed.chain, parsed.pairAddress, deps);
    if (pairOutcome.status === 'no_match') return { status: 'no_match' };
    if (pairOutcome.status !== 'ok') return mapFailure(pairOutcome);

    const expectedSlug = SCANNER_CHAIN_SPECS[parsed.chain].dexScreenerSlug;
    const actualSlug = pairOutcome.data.chainId.trim().toLowerCase();
    if (actualSlug !== expectedSlug) {
      return { status: 'no_match' };
    }

    const actualPairAddr = normalizeAddressForChain(parsed.chain, pairOutcome.data.pairAddress);
    const expectedPairAddr = normalizeAddressForChain(parsed.chain, parsed.pairAddress);
    if (actualPairAddr !== expectedPairAddr) {
      return { status: 'no_match' };
    }

    const baseCheck = validateAndNormalizeSubmissionCa(
      parsed.chain,
      pairOutcome.data.baseToken.address
    );
    if (!baseCheck.ok) {
      return { status: 'no_match' };
    }
    const quoteAddrRaw = pairOutcome.data.quoteToken?.address ?? '';
    const quoteCheck = quoteAddrRaw
      ? validateAndNormalizeSubmissionCa(parsed.chain, quoteAddrRaw)
      : ({ ok: false } as const);
    const baseDenom = resolveCounterpartyDenomination({
      chain: parsed.chain,
      counterpartyAddress: baseCheck.normalizedCa,
      counterpartySymbol: pairOutcome.data.baseToken.symbol,
    });
    const quoteDenom = quoteCheck.ok
      ? resolveCounterpartyDenomination({
          chain: parsed.chain,
          counterpartyAddress: quoteCheck.normalizedCa,
          counterpartySymbol: pairOutcome.data.quoteToken?.symbol,
        })
      : { kind: 'unknown' as const };
    const useQuoteSideTarget =
      quoteCheck.ok &&
      baseDenom.kind !== 'unknown' &&
      quoteDenom.kind === 'unknown';
    const tokenAddress = normalizeAddressForChain(
      parsed.chain,
      useQuoteSideTarget ? quoteCheck.normalizedCa : baseCheck.normalizedCa
    );
    const snapshot = toDexScreenerMarketSnapshot(pairOutcome.data, parsed.chain, nowMs, {
      expectedContractAddress: tokenAddress,
      expectedPairAddress: parsed.pairAddress,
    });
    return {
      status: 'resolved',
      chain: parsed.chain,
      canonicalAddress: tokenAddress,
      resolvedFrom: parsed.kind,
      market: snapshot,
      marketFetchedAt: pairOutcome.fetchedAt,
      sameChainPoolCount: null,
      sameChainAggregateLiquidityUsd: null,
      primaryPoolSharePct: null,
    };
  }

  const lookupAddress = parsed.ca;
  const expectedChain: ScannerChain | null =
    parsed.kind === 'solana_address'
      ? 'SOLANA'
      : parsed.kind === 'dexscreener_token_url'
        ? parsed.chain
        : parsed.explicitChain;

  const pairsOutcome = await fetchDexScreenerTokenPairs(lookupAddress, deps);
  if (pairsOutcome.status === 'no_match') return { status: 'no_match' };
  if (pairsOutcome.status !== 'ok') return mapFailure(pairsOutcome);

  const { supported, unsupportedChainsFound, duplicatePairConflict } = filterSupportedBaseTokenPairs(
    pairsOutcome.data,
    lookupAddress,
    expectedChain
  );

  if (supported.length === 0) {
    if (!expectedChain && unsupportedChainsFound.length > 0) {
      return {
        status: 'unsupported_chain',
        unsupportedChains: unsupportedChainsFound,
      };
    }
    return { status: 'no_match' };
  }

  const byChain = new Map<ScannerChain, SupportedPairEntry[]>();
  for (const entry of supported) {
    const arr = byChain.get(entry.chain);
    if (arr) arr.push(entry);
    else byChain.set(entry.chain, [entry]);
  }

  if (byChain.size > 1) {
    const candidates: AmbiguousChainCandidate[] = [];
    for (const [chain, chainEntries] of byChain.entries()) {
      const best = pickBestPairOnChain(chainEntries);
      const spec = SCANNER_CHAIN_SPECS[chain];
      candidates.push({
        chain,
        chainId: spec.dexScreenerSlug,
        pairAddress: normalizeAddressForChain(chain, best.rawPair.pairAddress),
        liquidityUsd: best.liquidityUsd,
        dexId:
          typeof best.rawPair.dexId === 'string' && best.rawPair.dexId.trim()
            ? best.rawPair.dexId.trim()
            : null,
        baseSymbol:
          typeof best.rawPair.baseToken.symbol === 'string' && best.rawPair.baseToken.symbol.trim()
            ? best.rawPair.baseToken.symbol.trim()
            : null,
        quoteSymbol:
          typeof best.rawPair.quoteToken?.symbol === 'string' && best.rawPair.quoteToken.symbol.trim()
            ? best.rawPair.quoteToken.symbol.trim()
            : null,
      });
    }

    candidates.sort((a, b) => {
      const liqDiff = (b.liquidityUsd ?? -1) - (a.liquidityUsd ?? -1);
      if (liqDiff !== 0) return liqDiff;
      return a.chain.localeCompare(b.chain);
    });

    return {
      status: 'ambiguous',
      address: lookupAddress,
      candidates,
      fetchedAt: pairsOutcome.fetchedAt,
    };
  }

  const [resolvedChain, entries] = Array.from(byChain.entries())[0];
  const best = pickBestPairOnChain(entries);
  const matchedRawAddress = addressesEqualForChain(
    resolvedChain,
    best.rawPair.baseToken.address,
    lookupAddress
  )
    ? best.rawPair.baseToken.address
    : (best.rawPair.quoteToken?.address ?? best.rawPair.baseToken.address);
  const canonicalAddress = normalizeAddressForChain(resolvedChain, matchedRawAddress);
  const multipleUnvaluedPools =
    entries.length > 1 && entries.filter((e) => e.liquidityUsd !== null && e.liquidityUsd > 0).length === 0;
  const snapshot = toDexScreenerMarketSnapshot(best.rawPair, resolvedChain, nowMs, {
    expectedContractAddress: canonicalAddress,
    hasDuplicateConflict: duplicatePairConflict,
    isAmbiguousPairSelection: multipleUnvaluedPools,
  });

  const positiveLiqs =
    snapshot.pairVerification?.status === 'verified'
      ? entries
          .map((e) => e.liquidityUsd)
          .filter((v): v is number => v !== null && Number.isFinite(v) && v > 0)
      : [];
  const sameChainAggregateLiquidityUsd =
    positiveLiqs.length > 0
      ? Number(positiveLiqs.reduce((acc, v) => acc + v, 0).toFixed(4))
      : null;
  const primaryPoolSharePct =
    snapshot.pairVerification?.status === 'verified' &&
    snapshot.liquidityUsd !== null &&
    sameChainAggregateLiquidityUsd !== null &&
    sameChainAggregateLiquidityUsd > 0
      ? Number(Math.min(1, snapshot.liquidityUsd / sameChainAggregateLiquidityUsd).toFixed(6))
      : null;

  return {
    status: 'resolved',
    chain: resolvedChain,
    canonicalAddress,
    resolvedFrom: parsed.kind,
    market: snapshot,
    marketFetchedAt: pairsOutcome.fetchedAt,
    sameChainPoolCount: entries.length,
    sameChainAggregateLiquidityUsd,
    primaryPoolSharePct,
    ...(duplicatePairConflict ? { hasDuplicatePoolConflict: true } : {}),
  };
}
