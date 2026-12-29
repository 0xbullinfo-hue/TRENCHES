import { isBase58Address } from './config';
import type { Chain } from './types';

export const CANONICAL_SUBMISSION_CHAINS = ['SOLANA', 'ETHEREUM', 'BASE', 'BSC'] as const;
export type SubmissionChain = (typeof CANONICAL_SUBMISSION_CHAINS)[number];

/**
 * Normalizes a client-supplied chain string into the canonical Phase 6 submission chain enum.
 * Accepts canonical names and boundary aliases ('SOL' -> 'SOLANA', 'ETH' -> 'ETHEREUM').
 */
export function normalizeSubmissionChain(raw: unknown): SubmissionChain | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'SOLANA' || upper === 'SOL') return 'SOLANA';
  if (upper === 'ETHEREUM' || upper === 'ETH') return 'ETHEREUM';
  if (upper === 'BASE') return 'BASE';
  if (upper === 'BSC') return 'BSC';
  return null;
}

/** Maps a canonical submission chain to the internal AlphaRecord Chain enum at integration boundaries. */
export function toInternalAlphaChain(chain: SubmissionChain): Chain {
  switch (chain) {
    case 'SOLANA':
      return 'SOL';
    case 'ETHEREUM':
      return 'ETH';
    case 'BASE':
      return 'BASE';
    case 'BSC':
      return 'BSC';
  }
}

/**
 * Validates and normalizes a contract address per chain rules:
 * - SOLANA: preserves exact case-sensitive Base58 address (never lowercased).
 * - ETHEREUM / BASE / BSC: validates 0x + 40 hex chars and normalizes to lowercase.
 */
export function validateAndNormalizeSubmissionCa(
  chain: SubmissionChain,
  rawCa: unknown
): { ok: true; ca: string; normalizedCa: string; dedupKey: string } | { ok: false; error: string } {
  if (typeof rawCa !== 'string') {
    return { ok: false, error: 'Contract address is required.' };
  }
  const ca = rawCa.trim();
  if (!ca) {
    return { ok: false, error: 'Contract address is required.' };
  }

  if (chain === 'SOLANA') {
    if (!isBase58Address(ca) || ca.length < 32 || ca.length > 44) {
      return { ok: false, error: 'Invalid Solana Base58 contract address.' };
    }
    return {
      ok: true,
      ca,
      normalizedCa: ca,
      dedupKey: `${chain}:${ca}`,
    };
  }

  if (!/^0x[a-fA-F0-9]{40}$/.test(ca)) {
    return { ok: false, error: `Invalid ${chain} EVM contract address.` };
  }
  const normalizedCa = ca.toLowerCase();
  return {
    ok: true,
    ca,
    normalizedCa,
    dedupKey: `${chain}:${normalizedCa}`,
  };
}
