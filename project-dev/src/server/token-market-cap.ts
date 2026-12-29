import { getGenesisMint } from '@/lib/config';
import { getTokenLaunchState, isValidContractAddress, tokenConfig } from '@/lib/config/token';
import { getMarketData, type NormalizedMarketData } from '@/server/market-data';

export type TokenMarketCapApiStatus =
  | 'PENDING_LAUNCH'
  | 'LIVE'
  | 'CACHED'
  | 'STALE'
  | 'UNAVAILABLE';

export interface TokenMarketCapResponse {
  ok: boolean;
  status: TokenMarketCapApiStatus;
  marketCapUsd: number | null;
  updatedAt: string | null;
  provider: 'COINSTATS' | 'DEXSCREENER' | null;
}

export interface TokenMarketCapDeps {
  getLaunchState?: typeof getTokenLaunchState;
  getMint?: typeof getGenesisMint;
  fetchMarketData?: (token: { chain: string; contractAddress: string }) => Promise<NormalizedMarketData>;
}

/** Resolves the verified Solana mint only when explicitly configured and valid; never fabricates a fallback. */
function resolveConfiguredMint(deps?: TokenMarketCapDeps): string | null {
  const launch = (deps?.getLaunchState ?? getTokenLaunchState)();
  const envMint = (deps?.getMint ?? getGenesisMint)();
  const candidate = launch.isContractLive
    ? (isValidContractAddress(launch.displayCa) ? launch.displayCa.trim() : tokenConfig.contractAddress.trim())
    : envMint.trim();
  return isValidContractAddress(candidate) ? candidate : null;
}

export async function handleTokenMarketCapGet(
  deps?: TokenMarketCapDeps
): Promise<{ status: number; body: TokenMarketCapResponse }> {
  const mint = resolveConfiguredMint(deps);
  if (!mint) {
    return {
      status: 200,
      body: {
        ok: true,
        status: 'PENDING_LAUNCH',
        marketCapUsd: null,
        updatedAt: null,
        provider: null,
      },
    };
  }

  try {
    const md = await (deps?.fetchMarketData ?? getMarketData)({
      chain: 'SOL',
      contractAddress: mint,
    });

    const validMcap =
      typeof md.marketCap === 'number' && Number.isFinite(md.marketCap) && md.marketCap > 0
        ? md.marketCap
        : null;

    if (md.status === 'UNAVAILABLE' || validMcap === null) {
      return {
        status: 503,
        body: {
          ok: false,
          status: 'UNAVAILABLE',
          marketCapUsd: null,
          updatedAt: null,
          provider: null,
        },
      };
    }

    return {
      status: 200,
      body: {
        ok: true,
        status: md.status === 'STALE' ? 'STALE' : md.status === 'CACHED' ? 'CACHED' : 'LIVE',
        marketCapUsd: validMcap,
        updatedAt: md.fetchedAt ?? null,
        provider: md.originProvider ?? null,
      },
    };
  } catch {
    return {
      status: 503,
      body: {
        ok: false,
        status: 'UNAVAILABLE',
        marketCapUsd: null,
        updatedAt: null,
        provider: null,
      },
    };
  }
}
