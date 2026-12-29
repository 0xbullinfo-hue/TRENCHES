import { normalizeSubmissionChain, validateAndNormalizeSubmissionCa } from '@/lib/chains';
import {
  DEX_SLUG_TO_SCANNER_CHAIN,
  type ParsedScannerInput,
  type ScannerChain,
} from './types';

export const MAX_SCAN_INPUT_LENGTH = 256;

const SOLANA_MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;
const ALLOWED_DEXSCREENER_HOSTS = new Set(['dexscreener.com', 'www.dexscreener.com']);

export type InputValidationResult =
  | { ok: true; parsed: ParsedScannerInput }
  | {
      ok: false;
      code: 'invalid_input' | 'unsupported_chain';
      error: string;
    };

/**
 * Normalizes an optional explicit `chain` query parameter strictly to first-release networks:
 * Solana, Ethereum, BNB Chain (BSC), or Base.
 * Returns `null` if omitted/empty, or `{ unsupported: true }` if unrecognized/deferred.
 */
export function parseExplicitScannerChain(
  raw: unknown
): { specified: false } | { specified: true; chain: ScannerChain } | { specified: true; unsupported: true } {
  if (raw === undefined || raw === null) {
    return { specified: false };
  }
  if (typeof raw !== 'string') {
    return { specified: true, unsupported: true };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { specified: false };
  }

  const upper = trimmed.toUpperCase();
  const aliased = upper === 'BNB' || upper === 'BNB CHAIN' ? 'BSC' : trimmed;
  const canonical = normalizeSubmissionChain(aliased);
  if (!canonical) {
    return { specified: true, unsupported: true };
  }
  return { specified: true, chain: canonical };
}

function validateChainAddressPair(chain: ScannerChain, rawAddress: string): string | null {
  const checked = validateAndNormalizeSubmissionCa(chain, rawAddress);
  return checked.ok ? checked.normalizedCa : null;
}

function parseDexScreenerUrl(
  trimmedInput: string,
  explicitChain: ScannerChain | null
): InputValidationResult {
  let url: URL;
  try {
    url = new URL(trimmedInput);
  } catch {
    return { ok: false, code: 'invalid_input', error: 'Malformed DexScreener URL.' };
  }

  if (url.protocol !== 'https:') {
    return {
      ok: false,
      code: 'invalid_input',
      error: 'Only HTTPS URLs from dexscreener.com are supported.',
    };
  }

  if (url.username || url.password || url.port) {
    return {
      ok: false,
      code: 'invalid_input',
      error: 'Invalid DexScreener URL credentials or port.',
    };
  }

  const hostname = url.hostname.toLowerCase();
  if (!ALLOWED_DEXSCREENER_HOSTS.has(hostname)) {
    return {
      ok: false,
      code: 'invalid_input',
      error: 'Unsupported URL host. Enter a contract address or a dexscreener.com URL.',
    };
  }

  // Strip query strings and fragments cleanly only AFTER scheme & hostname validation.
  const segments = url.pathname
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length !== 2 && segments.length !== 3) {
    return {
      ok: false,
      code: 'invalid_input',
      error: 'Unsupported DexScreener URL path format.',
    };
  }

  const slug = segments[0].toLowerCase();
  const chainFromUrl = DEX_SLUG_TO_SCANNER_CHAIN[slug];
  if (!chainFromUrl) {
    return {
      ok: false,
      code: 'unsupported_chain',
      error: `Network "${segments[0]}" is not supported. Supported chains: Solana, Ethereum, BNB Chain, and Base.`,
    };
  }

  if (explicitChain && explicitChain !== chainFromUrl) {
    return {
      ok: false,
      code: 'invalid_input',
      error: 'Selected chain does not match the chain in the DexScreener URL.',
    };
  }

  const canonicalSourceUrl = `${url.origin}${url.pathname}`;

  if (segments.length === 2) {
    // Standard DexScreener pair link: https://dexscreener.com/<chain>/<pairAddress>
    const normalizedPair = validateChainAddressPair(chainFromUrl, segments[1]);
    if (!normalizedPair) {
      return {
        ok: false,
        code: 'invalid_input',
        error: `Invalid pair address in DexScreener URL for ${chainFromUrl}.`,
      };
    }
    return {
      ok: true,
      parsed: {
        kind: 'dexscreener_pair_url',
        chain: chainFromUrl,
        pairAddress: normalizedPair,
        sourceUrl: canonicalSourceUrl,
      },
    };
  }

  // Explicit token URL form: https://dexscreener.com/<chain>/token(s)/<tokenAddress>
  const resourceKind = segments[1].toLowerCase();
  if (resourceKind !== 'token' && resourceKind !== 'tokens') {
    return {
      ok: false,
      code: 'invalid_input',
      error: 'Unsupported DexScreener URL path format.',
    };
  }

  const normalizedToken = validateChainAddressPair(chainFromUrl, segments[2]);
  if (!normalizedToken) {
    return {
      ok: false,
      code: 'invalid_input',
      error: `Invalid token contract address in DexScreener URL for ${chainFromUrl}.`,
    };
  }

  return {
    ok: true,
    parsed: {
      kind: 'dexscreener_token_url',
      chain: chainFromUrl,
      ca: normalizedToken,
      sourceUrl: canonicalSourceUrl,
    },
  };
}

/**
 * Pure scanner input validator.
 * Accepts direct Solana Base58 mints (case-preserved), direct EVM 0x addresses (lowercased),
 * or strict HTTPS dexscreener.com URLs for Solana, Ethereum, BSC, and Base.
 */
export function validateScannerInput(rawCa: unknown, rawChain?: unknown): InputValidationResult {
  if (typeof rawCa !== 'string') {
    return { ok: false, code: 'invalid_input', error: 'Contract address or DexScreener URL is required.' };
  }

  const trimmed = rawCa.trim();
  if (!trimmed) {
    return { ok: false, code: 'invalid_input', error: 'Contract address or DexScreener URL is required.' };
  }

  if (trimmed.length > MAX_SCAN_INPUT_LENGTH) {
    return {
      ok: false,
      code: 'invalid_input',
      error: `Input exceeds maximum length of ${MAX_SCAN_INPUT_LENGTH} characters.`,
    };
  }

  const explicitChainResult = parseExplicitScannerChain(rawChain);
  if (explicitChainResult.specified && 'unsupported' in explicitChainResult) {
    return {
      ok: false,
      code: 'unsupported_chain',
      error: 'Unsupported network. First release supports Solana, Ethereum, BNB Chain, and Base.',
    };
  }
  const explicitChain = explicitChainResult.specified ? explicitChainResult.chain : null;

  // Reject any URL or scheme-like input that is not an exact allowlisted HTTPS DexScreener URL.
  if (
    /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ||
    trimmed.includes('/') ||
    trimmed.includes('\\')
  ) {
    return parseDexScreenerUrl(trimmed, explicitChain);
  }

  if (EVM_ADDRESS_RE.test(trimmed)) {
    if (explicitChain === 'SOLANA') {
      return {
        ok: false,
        code: 'invalid_input',
        error: 'EVM hexadecimal addresses are not valid on Solana.',
      };
    }
    return {
      ok: true,
      parsed: {
        kind: 'evm_address',
        ca: trimmed.toLowerCase(),
        explicitChain,
      },
    };
  }

  if (SOLANA_MINT_RE.test(trimmed)) {
    const solNormalized = validateAndNormalizeSubmissionCa('SOLANA', trimmed);
    if (!solNormalized.ok) {
      return { ok: false, code: 'invalid_input', error: 'Invalid Solana mint address.' };
    }
    if (explicitChain && explicitChain !== 'SOLANA') {
      return {
        ok: false,
        code: 'invalid_input',
        error: `Solana Base58 addresses cannot be scanned on ${explicitChain}.`,
      };
    }
    return {
      ok: true,
      parsed: {
        kind: 'solana_address',
        ca: solNormalized.normalizedCa,
        explicitChain: explicitChain === 'SOLANA' ? 'SOLANA' : null,
      },
    };
  }

  return {
    ok: false,
    code: 'invalid_input',
    error: 'Invalid address format. Enter a Solana Base58 mint, EVM 0x contract, or HTTPS DexScreener URL.',
  };
}
