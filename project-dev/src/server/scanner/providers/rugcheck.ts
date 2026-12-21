import { classifySolanaHolders } from '@/lib/scanner/holders';
import {
  normalizeRugCheckAssessmentScore,
  normalizeRugCheckTransferFeeEvidence,
  normalizeToken2022TransferFeeConfig,
  SOLANA_TOKEN_2022_PROGRAM,
} from '@/lib/scanner/normalizers';
import {
  parseFiniteNumber,
  parseNonNegativeNumber,
  parsePositiveNumber,
  rugCheckReportSchema,
  rugCheckRiskItemSchema,
} from '@/lib/scanner/schemas';
import type {
  CreatorExposureState,
  InternalRugCheckRiskItem,
  LpScopeState,
  ProviderOutcome,
  RugCheckRiskEvidence,
  ScannerChain,
  ScannerRiskItem,
  SolanaRugCheckObservations,
} from '@/lib/scanner/types';
import {
  checkProviderCooldown,
  createLinkedAbortController,
  DEFAULT_SCANNER_PROVIDER_TIMEOUT_MS,
  recordProviderRateLimit,
  type ProviderHttpDeps,
} from './http';
import {
  MAX_RUGCHECK_STREAM_BYTES,
  readBoundedRugCheckReport,
} from './rugcheck-stream';

const RUGCHECK_BASE = 'https://api.rugcheck.xyz/v1';
const REVOKED_SOLANA_AUTHORITY = '11111111111111111111111111111111';
/** Bounded processing limit for RugCheck risk entries within the 512 KB HTTP payload cap. */
export const MAX_RUGCHECK_RISK_ITEMS = 100;

/**
 * Normalizes raw RugCheck `risks` while strictly preserving evidence state:
 * omitted/undefined -> `missing`, null -> `null`, non-array or invalid entries -> `malformed`,
 * `[]` -> `empty`, over MAX_RUGCHECK_RISK_ITEMS -> `truncated`, otherwise -> `present`.
 * Never collapses missing/null/malformed/truncated states into an empty successful array.
 */
export function normalizeRugCheckRisks(raw: Record<string, unknown>): RugCheckRiskEvidence {
  if (!Object.prototype.hasOwnProperty.call(raw, 'risks') || raw.risks === undefined) {
    return {
      state: 'missing',
      items: [],
      totalObserved: null,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    };
  }

  const value = raw.risks;
  if (value === null) {
    return {
      state: 'null',
      items: [],
      totalObserved: null,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    };
  }

  if (!Array.isArray(value)) {
    return {
      state: 'malformed',
      items: [],
      totalObserved: null,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    };
  }

  if (value.length === 0) {
    return {
      state: 'empty',
      items: [],
      totalObserved: 0,
      retainedCount: 0,
      rejectedCount: 0,
      truncated: false,
    };
  }

  const totalObserved = value.length;
  const truncated = totalObserved > MAX_RUGCHECK_RISK_ITEMS;
  const sliceToProcess = truncated ? value.slice(0, MAX_RUGCHECK_RISK_ITEMS) : value;
  const items: InternalRugCheckRiskItem[] = [];
  let rejectedCount = 0;

  for (const entry of sliceToProcess) {
    const parsed = rugCheckRiskItemSchema.safeParse(entry);
    if (!parsed.success) {
      rejectedCount += 1;
      continue;
    }
    const r = parsed.data;
    items.push({
      name: r.name,
      level: typeof r.level === 'string' && r.level.trim() ? r.level.trim() : null,
      score: parseFiniteNumber(r.score),
      description:
        typeof r.description === 'string' && r.description.trim()
          ? r.description.trim()
          : null,
      value:
        r.value !== undefined && r.value !== null && String(r.value).trim() !== ''
          ? String(r.value)
          : null,
    });
  }

  const state =
    rejectedCount > 0 ? 'malformed' : truncated ? 'truncated' : 'present';

  return {
    state,
    items,
    totalObserved,
    retainedCount: items.length,
    rejectedCount,
    truncated,
  };
}

export interface RugCheckAdapterDeps extends ProviderHttpDeps {
  /** Verified primary liquidity pool address (e.g., from DexScreener pairAddress) when available. */
  primaryPairAddress?: string | null;
  /** Optional confirmed Solana mainnet epoch for Token-2022 transfer-fee activation selection. */
  currentEpoch?: bigint | number | string | null;
  /** Optional lazy fetcher invoked once per scan only for Token-2022 tokens with transferFeeConfig. */
  getCurrentEpoch?: () => Promise<ProviderOutcome<bigint>>;
}

function parseAuthorityFlag(raw: unknown, tokenAuthority?: unknown): boolean | null {
  if (raw === undefined) return null;
  if (raw === null || raw === false) {
    if (
      typeof tokenAuthority === 'string' &&
      tokenAuthority.trim() &&
      tokenAuthority.trim() !== REVOKED_SOLANA_AUTHORITY
    ) {
      return null;
    }
    return false;
  }
  if (raw === true) return true;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed === REVOKED_SOLANA_AUTHORITY) {
      if (
        typeof tokenAuthority === 'string' &&
        tokenAuthority.trim() &&
        tokenAuthority.trim() !== REVOKED_SOLANA_AUTHORITY
      ) {
        return null;
      }
      return false;
    }
    return true;
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    if (tokenAuthority !== undefined) {
      return parseAuthorityFlag(tokenAuthority);
    }
    if ('lamports' in raw || 'owner' in raw) return true;
    return null;
  }
  return null;
}

function extractPoolLpLockedPct(
  lp:
    | {
        lpLockedPct?: string | number | null;
        lpBurnedPct?: string | number | null;
      }
    | null
    | undefined
): number | null {
  if (!lp) return null;
  const locked = parseNonNegativeNumber(lp.lpLockedPct);
  const burned = parseNonNegativeNumber(lp.lpBurnedPct);
  if ((locked !== null && locked > 100) || (burned !== null && burned > 100)) {
    return null;
  }
  if (locked !== null && burned !== null) {
    return Number(Math.min(100, locked + burned).toFixed(4));
  }
  if (locked !== null) return Number(locked.toFixed(4));
  if (burned !== null) return Number(burned.toFixed(4));
  return null;
}

function extractMarketLiquidityUsd(market: {
  liquidity?: string | number | null;
  totalLiquidity?: string | number | null;
  lp?: {
    usd?: string | number | null;
    quoteUSD?: string | number | null;
    baseUSD?: string | number | null;
  } | null;
}): number | null {
  const direct =
    parsePositiveNumber(market.totalLiquidity) ??
    parsePositiveNumber(market.liquidity) ??
    (market.lp ? parsePositiveNumber(market.lp.usd) : null);
  if (direct !== null) return direct;

  if (market.lp) {
    const q = parseNonNegativeNumber(market.lp.quoteUSD);
    const b = parseNonNegativeNumber(market.lp.baseUSD);
    if (q !== null && b !== null && q + b > 0) return q + b;
    if (q !== null && q > 0) return q;
  }
  return null;
}

/**
 * Fetches verified Solana token safety observations from RugCheck (`/v1/tokens/{id}/report`).
 * Never called for EVM chains; never fabricates 0% holdings or false risk flags on missing data.
 */
export async function fetchRugCheckReport(
  chain: ScannerChain,
  mintAddress: string,
  deps: RugCheckAdapterDeps = {}
): Promise<ProviderOutcome<SolanaRugCheckObservations>> {
  if (chain !== 'SOLANA') {
    return { status: 'unavailable', reason: 'RugCheck supports Solana only' };
  }

  const env = deps.env ?? process.env;
  const apiKey = env.RUGCHECK_API_KEY?.trim();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const url = `${RUGCHECK_BASE}/tokens/${encodeURIComponent(mintAddress)}/report`;
  const fetchFn = deps.fetch ?? fetch;
  const nowFn = deps.now ?? Date.now;

  if (deps.signal?.aborted) {
    return { status: 'unavailable', reason: 'Request cancelled' };
  }

  const activeCooldownSec = await checkProviderCooldown('rugcheck', deps);
  if (activeCooldownSec !== null) {
    return { status: 'rate_limited', retryAfter: activeCooldownSec };
  }

  const timeoutMs =
    typeof deps.timeoutMs === 'number' && Number.isFinite(deps.timeoutMs)
      ? Math.max(50, Math.min(10_000, Math.floor(deps.timeoutMs)))
      : DEFAULT_SCANNER_PROVIDER_TIMEOUT_MS;

  const linked = createLinkedAbortController(timeoutMs, deps.signal);

  let raw: ReturnType<typeof rugCheckReportSchema.parse>;
  let streamedMarketPubkeys: Set<string>;
  let fetchedAt: string;

  try {
    const res = await fetchFn(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        ...headers,
      },
      cache: 'no-store',
      signal: linked.signal,
    });

    if (res.status === 429) {
      const retryAfter = await recordProviderRateLimit(
        'rugcheck',
        res.headers?.get?.('retry-after'),
        deps
      );
      return { status: 'rate_limited', retryAfter };
    }

    if (res.status === 404) {
      return { status: 'no_match' };
    }

    if (res.status === 408 || res.status === 504) {
      return { status: 'timeout' };
    }

    if (!res.ok) {
      return { status: 'http_error', statusCode: res.status };
    }

    const streamResult = await readBoundedRugCheckReport(
      res,
      deps.primaryPairAddress,
      linked.signal
    );
    if (!streamResult.ok) {
      if (streamResult.reason === 'oversized') {
        return {
          status: 'oversized',
          provider: 'rugcheck',
          maxBytes: streamResult.maxBytes ?? MAX_RUGCHECK_STREAM_BYTES,
        };
      }
      if (streamResult.reason === 'timeout') {
        return linked.isExternallyAborted() && !linked.isTimedOut()
          ? { status: 'unavailable', reason: 'Request cancelled' }
          : { status: 'timeout' };
      }
      if (streamResult.reason === 'malformed') {
        return { status: 'malformed' };
      }
      return { status: 'unavailable', reason: 'Upstream response stream failed' };
    }

    const validated = rugCheckReportSchema.safeParse(streamResult.data);
    if (!validated.success) {
      return { status: 'malformed' };
    }

    raw = validated.data;
    streamedMarketPubkeys = streamResult.marketPubkeys;
    fetchedAt = new Date(nowFn()).toISOString();
  } catch (err) {
    if (linked.isExternallyAborted() && !linked.isTimedOut()) {
      return { status: 'unavailable', reason: 'Request cancelled' };
    }
    if (
      linked.isTimedOut() ||
      (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
    ) {
      return { status: 'timeout' };
    }
    return { status: 'unavailable', reason: 'Upstream network request failed' };
  } finally {
    linked.cleanup();
  }

  if (raw.mint.trim() !== mintAddress.trim()) {
    return { status: 'malformed' };
  }

  const hasMintKey = Object.prototype.hasOwnProperty.call(raw, 'mintAuthority');
  const hasFreezeKey = Object.prototype.hasOwnProperty.call(raw, 'freezeAuthority');

  const creatorAddress =
    typeof raw.creator === 'string' && raw.creator.trim() ? raw.creator.trim() : null;

  // Collect verified market pubkeys (including all streamed pubkeys beyond top 15 compact markets)
  // and locker escrow addresses before classifying full holder array.
  const marketPubkeys = new Set<string>(streamedMarketPubkeys);
  const marketTypes: string[] = [];
  if (Array.isArray(raw.markets)) {
    for (const m of raw.markets) {
      if (typeof m.pubkey === 'string' && m.pubkey.trim()) {
        marketPubkeys.add(m.pubkey.trim());
      }
      if (typeof m.marketType === 'string' && m.marketType.trim()) {
        marketTypes.push(m.marketType.trim());
      }
    }
  }
  const lockerAddresses = new Set<string>();
  if (raw.lockers && typeof raw.lockers === 'object') {
    for (const k of Object.keys(raw.lockers)) {
      if (k.trim()) lockerAddresses.add(k.trim());
    }
  }

  // Classify ALL provider-returned holders BEFORE selecting top 10 retained holders
  const holderSummary = classifySolanaHolders(raw.topHolders, {
    marketPubkeys,
    lockerAddresses,
    knownAccounts: raw.knownAccounts ?? null,
  });
  const topHoldersPct = holderSummary.top10RetainedPct;

  let creatorHoldingPct: number | null = null;
  let creatorState: CreatorExposureState = 'unavailable';
  let creatorUpperBoundPct: number | null = null;
  let bundlerHolderCount: number | null = null;
  let bundlerHoldingPct: number | null = null;

  if (Array.isArray(raw.topHolders)) {
    // Only populate creatorHoldingPct when creator address matches a verified top-holder entry.
    // Never default unknown or unindexed creator balances to 0%.
    if (creatorAddress) {
      const creatorMatch = raw.topHolders.find(
        (h) =>
          (typeof h.owner === 'string' && h.owner.trim() === creatorAddress) ||
          (typeof h.address === 'string' && h.address.trim() === creatorAddress)
      );
      if (creatorMatch) {
        const parsedCreatorPct = parseNonNegativeNumber(creatorMatch.pct);
        if (parsedCreatorPct !== null && parsedCreatorPct <= 100) {
          creatorHoldingPct = parsedCreatorPct;
          creatorState = 'verified_known';
        }
      } else if (raw.topHolders.length >= 20) {
        const validPcts = raw.topHolders
          .map((h) => parseNonNegativeNumber(h.pct))
          .filter((n): n is number => n !== null && n <= 100);
        if (validPcts.length >= 20) {
          const minPct = Math.min(...validPcts);
          if (minPct <= 2.0) {
            creatorState = 'creator_below_top_k';
            creatorUpperBoundPct = Number(minPct.toFixed(4));
          }
        }
      }
    }

    const bundlerEntries = raw.topHolders.filter((h) => typeof h.bundler === 'boolean');
    if (bundlerEntries.length > 0) {
      const flaggedBundlers = bundlerEntries.filter((h) => h.bundler === true);
      bundlerHolderCount = flaggedBundlers.length;
      if (flaggedBundlers.length === 0) {
        bundlerHoldingPct = 0;
      } else {
        const bundlerPcts = flaggedBundlers
          .map((h) => parseNonNegativeNumber(h.pct))
          .filter((n): n is number => n !== null && n <= 100);
        if (bundlerPcts.length === flaggedBundlers.length) {
          bundlerHoldingPct = Number(
            Math.min(100, bundlerPcts.reduce((sum, v) => sum + v, 0)).toFixed(4)
          );
        }
      }
    }
  }

  let lpLockedPct: number | null = null;
  let primaryPoolLpLockedPct: number | null = null;
  let fallbackPoolLpLockedPct: number | null = null;
  let matchedPrimaryMarketLiquidityUsd: number | null = null;
  let lpScopeState: LpScopeState = 'unavailable';

  if (Array.isArray(raw.markets) && raw.markets.length > 0) {
    const expectedPair = deps.primaryPairAddress?.trim() || null;
    const primaryMatches = expectedPair
      ? raw.markets.filter((m) => typeof m.pubkey === 'string' && m.pubkey.trim() === expectedPair)
      : [];

    if (primaryMatches.length > 0) {
      const lpValues = primaryMatches.map((m) => extractPoolLpLockedPct(m.lp));
      const liqValues = primaryMatches.map((m) => extractMarketLiquidityUsd(m));
      const validLps = lpValues.filter((v): v is number => v !== null);
      const validLiqs = liqValues.filter((v): v is number => v !== null);
      const lpConflict =
        validLps.length >= 2 && Math.max(...validLps) - Math.min(...validLps) > 0.5;
      const liqConflict =
        validLiqs.length >= 2 &&
        Math.max(...validLiqs) > 0 &&
        Math.max(...validLiqs) - Math.min(...validLiqs) >
          Math.max(10_000, Math.max(...validLiqs) * 0.5);

      if (lpConflict || liqConflict) {
        primaryPoolLpLockedPct = null;
        matchedPrimaryMarketLiquidityUsd = null;
        lpLockedPct = null;
        lpScopeState = 'unmatched';
      } else {
        const matchedPrimary = primaryMatches[0];
        // Exact pool match: read ONLY from the verified primary pool (stays null if LP lock fields absent)
        primaryPoolLpLockedPct = lpValues.find((v) => v !== null) ?? null;
        matchedPrimaryMarketLiquidityUsd = liqValues.find((v) => v !== null) ?? null;
        lpLockedPct = primaryPoolLpLockedPct;
        lpScopeState = primaryPoolLpLockedPct !== null ? 'exact_primary_match' : 'unavailable';
      }
    } else {
      // Fallback: liquidity-based identification kept strictly separated via lpScopeState = 'liquidity_fallback'.
      // `primaryPoolLpLockedPct` remains null so fallback evidence NEVER impersonates exact primary-pool LP.
      // `lpLockedPct` retains the Stage 2 fallback value for backward compatibility with Stage 2 LP-3.
      const withLiquidity = raw.markets.map((m) => ({
        market: m,
        liq: extractMarketLiquidityUsd(m),
      }));
      const allHaveReliableLiquidity = withLiquidity.every((entry) => entry.liq !== null);
      if (allHaveReliableLiquidity) {
        withLiquidity.sort((a, b) => (b.liq ?? 0) - (a.liq ?? 0));
        fallbackPoolLpLockedPct = extractPoolLpLockedPct(withLiquidity[0].market.lp);
        lpLockedPct = fallbackPoolLpLockedPct;
        lpScopeState = fallbackPoolLpLockedPct !== null ? 'liquidity_fallback' : 'unavailable';
      } else {
        lpScopeState = expectedPair ? 'unmatched' : 'unavailable';
      }
    }
  }

  const tokenProgram =
    typeof raw.tokenProgram === 'string' && raw.tokenProgram.trim()
      ? raw.tokenProgram.trim()
      : null;

  const { evidence: transferFeeEvidence, legacy: topLevelLegacyFee } =
    normalizeRugCheckTransferFeeEvidence(raw as Record<string, unknown>, raw.tokenProgram);

  // Extract authoritative Token-2022 `token_extensions.transferFeeConfig` (never overridden by top-level zeros)
  const rawExtConfig =
    raw.token_extensions &&
    typeof raw.token_extensions === 'object' &&
    !Array.isArray(raw.token_extensions) &&
    Object.prototype.hasOwnProperty.call(raw.token_extensions, 'transferFeeConfig')
      ? (raw.token_extensions as Record<string, unknown>).transferFeeConfig
      : undefined;

  let resolvedEpoch: bigint | number | string | null | undefined = deps.currentEpoch;
  if (
    !deps.signal?.aborted &&
    tokenProgram === SOLANA_TOKEN_2022_PROGRAM &&
    rawExtConfig !== undefined &&
    rawExtConfig !== null &&
    resolvedEpoch === undefined &&
    typeof deps.getCurrentEpoch === 'function'
  ) {
    try {
      const epochOutcome = await deps.getCurrentEpoch();
      resolvedEpoch = epochOutcome.status === 'ok' ? epochOutcome.data : null;
    } catch {
      resolvedEpoch = null;
    }
  }

  const token2022TransferFee = normalizeToken2022TransferFeeConfig(
    rawExtConfig,
    tokenProgram,
    resolvedEpoch,
    raw.transferFee
  );

  // For Token-2022, project authoritative `token2022TransferFee` into legacy compatibility fields.
  const isToken2022 = tokenProgram === SOLANA_TOKEN_2022_PROGRAM;
  const normalizedTransferFee = isToken2022
    ? (() => {
        const authMutable =
          token2022TransferFee.transferFeeConfigAuthority !== null &&
          token2022TransferFee.transferFeeConfigAuthority !== REVOKED_SOLANA_AUTHORITY;
        switch (token2022TransferFee.state) {
          case 'verified_enabled':
            return {
              state: 'enabled' as const,
              percent: token2022TransferFee.activePercent,
              maxFee: token2022TransferFee.activeMaximumFee,
              authorityMutable: authMutable,
            };
          case 'verified_zero_fee':
            return {
              state: 'enabled' as const,
              percent: 0,
              maxFee: token2022TransferFee.activeMaximumFee,
              authorityMutable: authMutable,
            };
          case 'malformed':
            return {
              state: 'malformed' as const,
              percent: null,
              maxFee: null,
              authorityMutable: null,
            };
          case 'conflicting':
            return {
              state: 'conflicting' as const,
              percent: null,
              maxFee: null,
              authorityMutable: null,
            };
          default:
            return {
              state: 'unavailable' as const,
              percent: null,
              maxFee: null,
              authorityMutable: null,
            };
        }
      })()
    : topLevelLegacyFee;

  const insiderNetworksDetected = Array.isArray(raw.insiderNetworks)
    ? raw.insiderNetworks.length
    : null;

  const riskEvidence = normalizeRugCheckRisks(raw as Record<string, unknown>);
  const scoreNormalization = normalizeRugCheckAssessmentScore(raw as Record<string, unknown>);

  // Public-safe projection strips internal provider `score` field.
  const risks: ScannerRiskItem[] = riskEvidence.items.map((r) => ({
    name: r.name,
    level: r.level,
    description: r.description,
    value: r.value,
  }));

  // Until authoritative live RugCheck risk-name enums are captured and mapped,
  // preserve ALL valid retained risk entries as unknownRisks so none can silently produce PASS.
  const unknownRisks: ScannerRiskItem[] = risks.slice();

  const rawLaunchpad =
    raw.launchpad && typeof raw.launchpad === 'object' && !Array.isArray(raw.launchpad)
      ? raw.launchpad
      : null;
  const launchpadName =
    rawLaunchpad && typeof rawLaunchpad.name === 'string' && rawLaunchpad.name.trim()
      ? rawLaunchpad.name.trim()
      : null;
  const launchpadPlatform =
    rawLaunchpad && typeof rawLaunchpad.platform === 'string' && rawLaunchpad.platform.trim()
      ? rawLaunchpad.platform.trim().toLowerCase()
      : null;

  return {
    status: 'ok',
    fetchedAt,
    data: {
      mint: raw.mint,
      mintAuthorityPresent: hasMintKey
        ? parseAuthorityFlag(raw.mintAuthority, raw.token?.mintAuthority)
        : null,
      freezeAuthorityPresent: hasFreezeKey
        ? parseAuthorityFlag(raw.freezeAuthority, raw.token?.freezeAuthority)
        : null,
      creatorAddress,
      creatorHoldingPct,
      transferFeePct: normalizedTransferFee.percent,
      totalHolders: parseNonNegativeNumber(raw.totalHolders),
      topHoldersPct,
      lpLockedPct,
      totalMarketLiquidityUsd: parseNonNegativeNumber(raw.totalMarketLiquidity),
      insiderNetworksDetected,
      bundlerHolderCount,
      bundlerHoldingPct,
      marketTypes: Array.from(new Set(marketTypes)),
      launchpadName,
      launchpadPlatform,
      risks,
      ...scoreNormalization,
      // Additive Stage 3.2.8 / 3.2.11 evidence fields
      lpScopeState,
      primaryPoolLpLockedPct,
      fallbackPoolLpLockedPct,
      matchedPrimaryMarketLiquidityUsd,
      holderSummary,
      creatorState,
      creatorUpperBoundPct,
      transferFeeState: normalizedTransferFee.state,
      transferFeeMaxFee: normalizedTransferFee.maxFee,
      transferFeeAuthorityMutable: normalizedTransferFee.authorityMutable,
      tokenProgram,
      unknownRisks,
      riskEvidence,
      transferFeeEvidence,
      token2022TransferFee,
      reportSource: 'full_report',
    },
  };
}
