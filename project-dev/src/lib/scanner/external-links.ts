import {
  SCANNER_CHAIN_SPECS,
  SCANNER_SUPPORTED_CHAINS,
  type ScannerChain,
} from './types';

const SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const DEXSCREENER_HOSTS = new Set(['dexscreener.com', 'www.dexscreener.com']);
const DEXSCREENER_PAIR_SEGMENT_RE = /^[a-zA-Z0-9_-]{4,128}$/;
const SUPPORTED_CHAIN_SET = new Set<string>(SCANNER_SUPPORTED_CHAINS);

export interface ValidatedExternalLinks {
  explorerUrl: string | null;
  explorerLabel: string | null;
  dexScreenerUrl: string | null;
  bubbleMapsUrl: string | null;
}

const EXPLORER_CONFIG: Record<
  ScannerChain,
  { label: string; buildTokenUrl: (address: string) => string }
> = {
  SOLANA: {
    label: 'Solscan',
    buildTokenUrl: (address) => `https://solscan.io/token/${encodeURIComponent(address)}`,
  },
  ETHEREUM: {
    label: 'Etherscan',
    buildTokenUrl: (address) => `https://etherscan.io/token/${encodeURIComponent(address)}`,
  },
  BSC: {
    label: 'BscScan',
    buildTokenUrl: (address) => `https://bscscan.com/token/${encodeURIComponent(address)}`,
  },
  BASE: {
    label: 'BaseScan',
    buildTokenUrl: (address) => `https://basescan.org/token/${encodeURIComponent(address)}`,
  },
};

const BUBBLEMAPS_SLUG: Record<ScannerChain, string> = {
  SOLANA: 'sol',
  ETHEREUM: 'eth',
  BSC: 'bsc',
  BASE: 'base',
};

export function isSupportedScannerChain(chain: unknown): chain is ScannerChain {
  return typeof chain === 'string' && SUPPORTED_CHAIN_SET.has(chain);
}

export function isValidAddressForChain(chain: ScannerChain, address: string): boolean {
  const trimmed = address.trim();
  if (!trimmed) return false;
  if (chain === 'SOLANA') {
    return SOLANA_ADDRESS_RE.test(trimmed);
  }
  return EVM_ADDRESS_RE.test(trimmed);
}

export function truncateScannerAddress(address: string, leading = 6, trailing = 4): string {
  const trimmed = address.trim();
  if (!trimmed) return 'UNAVAILABLE';
  if (trimmed.length <= leading + trailing + 3) return trimmed;
  return `${trimmed.slice(0, leading)}…${trimmed.slice(-trailing)}`;
}

export function sanitizeDexScreenerUrlForChain(
  rawUrl: string | null | undefined,
  chain: ScannerChain
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (!DEXSCREENER_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    if (parsed.username || parsed.password) return null;

    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length < 2) return null;

    const expectedSlug = SCANNER_CHAIN_SPECS[chain].dexScreenerSlug;
    if (segments[0].toLowerCase() !== expectedSlug) return null;
    if (!DEXSCREENER_PAIR_SEGMENT_RE.test(segments[1])) return null;

    return `https://dexscreener.com/${expectedSlug}/${segments[1]}`;
  } catch {
    return null;
  }
}

/**
 * Generates validated chain-aware external destinations strictly from verified
 * chain + address values. Never passes through arbitrary/untrusted URLs from report payloads,
 * and omits explorer or BubbleMaps destinations when chain or address fails validation.
 */
export function buildValidatedExternalLinks(params: {
  chain: ScannerChain | string;
  contractAddress: string | null | undefined;
  primaryPairUrl?: string | null;
}): ValidatedExternalLinks {
  if (!isSupportedScannerChain(params.chain)) {
    return {
      explorerUrl: null,
      explorerLabel: null,
      dexScreenerUrl: null,
      bubbleMapsUrl: null,
    };
  }

  const cleanAddress = typeof params.contractAddress === 'string' ? params.contractAddress.trim() : '';
  const validAddress = cleanAddress ? isValidAddressForChain(params.chain, cleanAddress) : false;
  const dexScreenerUrl = sanitizeDexScreenerUrlForChain(params.primaryPairUrl, params.chain);

  if (!validAddress) {
    return {
      explorerUrl: null,
      explorerLabel: null,
      dexScreenerUrl,
      bubbleMapsUrl: null,
    };
  }

  const canonicalAddress = params.chain === 'SOLANA' ? cleanAddress : cleanAddress.toLowerCase();
  const explorer = EXPLORER_CONFIG[params.chain];
  const bubbleSlug = BUBBLEMAPS_SLUG[params.chain];

  return {
    explorerUrl: explorer.buildTokenUrl(canonicalAddress),
    explorerLabel: explorer.label,
    dexScreenerUrl,
    bubbleMapsUrl: `https://app.bubblemaps.io/${bubbleSlug}/token/${encodeURIComponent(canonicalAddress)}`,
  };
}
