import type {
  EvmOwnerAddressType,
  NormalizedTax,
  OwnershipState,
  RugCheckRating,
  RugCheckScoreNormalization,
  RugCheckTransferFeeEvidence,
  SolanaTransferFeeState,
  Token2022TransferFeeEvidence,
  Token2022TransferFeeSnapshot,
} from './types';

export const SOLANA_LEGACY_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const SOLANA_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const EVM_ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';
export const EVM_DEAD_ADDRESS = '0x000000000000000000000000000000000000dead';

/** Deterministic half-up rounding for non-negative finite scoring values. */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`roundHalfUp requires a non-negative finite number, received ${value}`);
  }
  return Math.floor(value + 0.5 + 1e-12);
}

/** Parses an explicit finite number without implicit coercion of booleans, null, or empty strings. */
export function parseStrictFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Strict GoPlus ratio-to-percentage tax normalizer (`[0, 1]` -> `[0, 100]%`).
 * Callers must confirm the provider's `[0, 1]` contract before enabling in production scoring.
 * Never coerces missing/unavailable values to 0%, and marks values outside `[0, 1]` malformed.
 */
export function normalizeGoPlusTax(value: unknown): NormalizedTax {
  if (value === null || value === undefined) {
    return {
      rawValue: null,
      percent: null,
      status: 'unavailable',
    };
  }

  if (typeof value === 'string' && value.trim() === '') {
    return {
      rawValue: null,
      percent: null,
      status: 'unavailable',
    };
  }

  const numeric =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.trim())
        : NaN;

  if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1) {
    return {
      rawValue: typeof value === 'string' || typeof value === 'number' ? value : null,
      percent: null,
      status: 'malformed',
    };
  }

  return {
    rawValue: numeric,
    percent: Number((numeric * 100).toFixed(4)),
    status: 'verified',
  };
}

/**
 * Strict GoPlus ratio-to-percentage helper for holder/LP percentages (`[0, 1]` -> `[0, 100]%`).
 * Out-of-range values (> 1 or < 0) return null rather than silently passing through as percents.
 */
export function normalizeGoPlusRatioPercent(value: unknown): number | null {
  const n = normalizeGoPlusTax(value);
  return n.status === 'verified' ? n.percent : null;
}

export interface RawSolanaTransferFeeInput {
  pct?: number | string | null;
  feeBasisPoints?: number | string | null;
  enable?: boolean | null;
  maxFee?: number | string | null;
  transferFeeConfigAuthority?: string | null;
}

export interface NormalizedSolanaTransferFee {
  state: SolanaTransferFeeState;
  percent: number | null;
  maxFee: string | number | null;
  authorityMutable: boolean | null;
}

/**
 * Normalizes Solana Token-2022 transfer fee observations across all 7 deterministic states.
 * Never treats `enable === null` as enabled, never treats absent Token-2022 fees as 0%, and
 * rejects conflicting `pct` vs `feeBasisPoints / 100` (> 0.5pp discrepancy).
 */
export function normalizeSolanaTransferFee(
  rawTransferFee: RawSolanaTransferFeeInput | null | undefined,
  tokenProgram: string | null | undefined
): NormalizedSolanaTransferFee {
  const cleanProgram = typeof tokenProgram === 'string' && tokenProgram.trim() ? tokenProgram.trim() : null;

  if (!rawTransferFee || typeof rawTransferFee !== 'object') {
    if (cleanProgram === SOLANA_LEGACY_TOKEN_PROGRAM) {
      return {
        state: 'not_supported_spl',
        percent: 0,
        maxFee: null,
        authorityMutable: false,
      };
    }
    return {
      state: 'unavailable',
      percent: null,
      maxFee: null,
      authorityMutable: null,
    };
  }

  const maxFee =
    typeof rawTransferFee.maxFee === 'number' || typeof rawTransferFee.maxFee === 'string'
      ? rawTransferFee.maxFee
      : null;

  const hasAuthorityKey = Object.prototype.hasOwnProperty.call(
    rawTransferFee,
    'transferFeeConfigAuthority'
  );
  const authorityMutable = !hasAuthorityKey
    ? null
    : typeof rawTransferFee.transferFeeConfigAuthority === 'string' &&
        rawTransferFee.transferFeeConfigAuthority.trim() !== '' &&
        rawTransferFee.transferFeeConfigAuthority.trim() !== '11111111111111111111111111111111'
      ? true
      : rawTransferFee.transferFeeConfigAuthority === null ||
          (typeof rawTransferFee.transferFeeConfigAuthority === 'string' &&
            (rawTransferFee.transferFeeConfigAuthority.trim() === '' ||
              rawTransferFee.transferFeeConfigAuthority.trim() === '11111111111111111111111111111111'))
        ? false
        : null;

  if (typeof rawTransferFee.enable !== 'boolean') {
    return {
      state: 'unknown_enabled',
      percent: null,
      maxFee,
      authorityMutable,
    };
  }

  if (rawTransferFee.enable === false) {
    return {
      state: 'disabled',
      percent: 0,
      maxFee,
      authorityMutable,
    };
  }

  const hasPct = rawTransferFee.pct !== undefined && rawTransferFee.pct !== null && rawTransferFee.pct !== '';
  const hasBps =
    rawTransferFee.feeBasisPoints !== undefined &&
    rawTransferFee.feeBasisPoints !== null &&
    rawTransferFee.feeBasisPoints !== '';

  if (!hasPct && !hasBps) {
    return {
      state: 'unavailable',
      percent: null,
      maxFee,
      authorityMutable,
    };
  }

  const pctVal = hasPct ? parseStrictFiniteNumber(rawTransferFee.pct) : null;
  const bpsVal = hasBps ? parseStrictFiniteNumber(rawTransferFee.feeBasisPoints) : null;

  if (hasPct && (pctVal === null || pctVal < 0 || pctVal > 100)) {
    return {
      state: 'malformed',
      percent: null,
      maxFee,
      authorityMutable,
    };
  }

  if (hasBps && (bpsVal === null || bpsVal < 0 || bpsVal > 10_000)) {
    return {
      state: 'malformed',
      percent: null,
      maxFee,
      authorityMutable,
    };
  }

  if (pctVal !== null && bpsVal !== null) {
    const bpsPct = bpsVal / 100;
    if (Math.abs(pctVal - bpsPct) > 0.5) {
      return {
        state: 'conflicting',
        percent: null,
        maxFee,
        authorityMutable,
      };
    }
  }

  const resolvedPct = pctVal !== null ? pctVal : (bpsVal as number) / 100;
  return {
    state: 'enabled',
    percent: Number(resolvedPct.toFixed(4)),
    maxFee,
    authorityMutable,
  };
}

const SOLANA_BASE58_ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const REVOKED_SOLANA_AUTHORITY_ADDR = '11111111111111111111111111111111';
const LEGACY_TRANSFER_FEE_KEYS = [
  'enable',
  'feeBasisPoints',
  'maxFee',
  'transferFeeConfigAuthority',
] as const;
const LIVE_TRANSFER_FEE_KEYS = ['maxAmount', 'authority'] as const;

/**
 * Conservative Stage 3.2.12 RugCheck transfer-fee evidence normalizer.
 * Strictly distinguishes:
 * - `missing` / `null` / `malformed` / `conflicting` / `unknown`
 * - `not_supported_spl` (based on legacy SPL token program protocol, never `pct: 0` alone)
 * - `verified_enabled` / `verified_disabled` (legacy explicit boolean `enable` only)
 * Never treats absent `enable` as true or false, never treats `pct: 0` alone as disabled,
 * and never triggers `CRIT_PUNITIVE_TAX` from live top-level `{ pct, maxAmount, authority }`.
 */
export function normalizeRugCheckTransferFeeEvidence(
  rawReport: Record<string, unknown>,
  tokenProgram: string | null | undefined
): {
  evidence: RugCheckTransferFeeEvidence;
  legacy: NormalizedSolanaTransferFee;
} {
  const cleanProgram =
    typeof tokenProgram === 'string' && tokenProgram.trim() ? tokenProgram.trim() : null;

  if (!Object.prototype.hasOwnProperty.call(rawReport, 'transferFee') || rawReport.transferFee === undefined) {
    if (cleanProgram === SOLANA_LEGACY_TOKEN_PROGRAM) {
      return {
        evidence: {
          state: 'not_supported_spl',
          rawPct: null,
          normalizedPercent: null,
          rawMaxAmount: null,
          rawAuthority: null,
          authorityMutable: false,
          sourceFields: [],
          schemaVariant: 'none',
          limitation: 'Legacy SPL Token Program does not support Token-2022 transfer-fee extensions.',
        },
        legacy: {
          state: 'not_supported_spl',
          percent: 0,
          maxFee: null,
          authorityMutable: false,
        },
      };
    }
    return {
      evidence: {
        state: 'missing',
        rawPct: null,
        normalizedPercent: null,
        rawMaxAmount: null,
        rawAuthority: null,
        authorityMutable: null,
        sourceFields: [],
        schemaVariant: 'none',
        limitation: 'RugCheck transferFee property omitted.',
      },
      legacy: { state: 'unavailable', percent: null, maxFee: null, authorityMutable: null },
    };
  }

  const rawValue = rawReport.transferFee;
  if (rawValue === null) {
    return {
      evidence: {
        state: 'null',
        rawPct: null,
        normalizedPercent: null,
        rawMaxAmount: null,
        rawAuthority: null,
        authorityMutable: null,
        sourceFields: ['transferFee'],
        schemaVariant: 'none',
        limitation: 'RugCheck transferFee property is null (never coerced to 0%).',
      },
      legacy: { state: 'unavailable', percent: null, maxFee: null, authorityMutable: null },
    };
  }

  if (typeof rawValue !== 'object' || Array.isArray(rawValue)) {
    return {
      evidence: {
        state: 'malformed',
        rawPct: null,
        normalizedPercent: null,
        rawMaxAmount: null,
        rawAuthority: null,
        authorityMutable: null,
        sourceFields: ['transferFee'],
        schemaVariant: 'unknown',
        limitation: 'RugCheck transferFee is not a valid JSON object.',
      },
      legacy: { state: 'malformed', percent: null, maxFee: null, authorityMutable: null },
    };
  }

  const obj = rawValue as Record<string, unknown>;
  const sourceFields = Object.keys(obj).sort();
  const hasLegacyOnlyKey = LEGACY_TRANSFER_FEE_KEYS.some((k) =>
    Object.prototype.hasOwnProperty.call(obj, k)
  );
  const hasLiveOnlyKey = LIVE_TRANSFER_FEE_KEYS.some((k) =>
    Object.prototype.hasOwnProperty.call(obj, k)
  );
  const hasPct = Object.prototype.hasOwnProperty.call(obj, 'pct');
  const rawPct =
    typeof obj.pct === 'number' || typeof obj.pct === 'string' ? obj.pct : null;
  const rawMaxAmount =
    typeof obj.maxAmount === 'number' || typeof obj.maxAmount === 'string'
      ? obj.maxAmount
      : typeof obj.maxFee === 'number' || typeof obj.maxFee === 'string'
        ? obj.maxFee
        : null;
  const rawAuthority = typeof obj.authority === 'string' ? obj.authority : null;

  // Conflicting legacy + live schema fields in the same object
  if (hasLegacyOnlyKey && hasLiveOnlyKey) {
    return {
      evidence: {
        state: 'conflicting',
        rawPct,
        normalizedPercent: null,
        rawMaxAmount,
        rawAuthority,
        authorityMutable: null,
        sourceFields,
        schemaVariant: 'mixed_conflicting',
        limitation:
          'RugCheck transferFee mixes legacy (enable/feeBasisPoints/maxFee/transferFeeConfigAuthority) and live (maxAmount/authority) fields.',
      },
      legacy: { state: 'conflicting', percent: null, maxFee: rawMaxAmount, authorityMutable: null },
    };
  }

  // Legacy schema path (preserves explicit `enable` boolean semantics)
  if (hasLegacyOnlyKey) {
    const leg = normalizeSolanaTransferFee(obj as RawSolanaTransferFeeInput, tokenProgram);
    const mappedState: RugCheckTransferFeeEvidence['state'] =
      leg.state === 'enabled'
        ? 'verified_enabled'
        : leg.state === 'disabled'
          ? 'verified_disabled'
          : leg.state === 'conflicting'
            ? 'conflicting'
            : leg.state === 'malformed'
              ? 'malformed'
              : 'unknown';
    return {
      evidence: {
        state: mappedState,
        rawPct,
        normalizedPercent:
          leg.state === 'enabled' || leg.state === 'disabled' ? leg.percent : null,
        rawMaxAmount,
        rawAuthority:
          typeof obj.transferFeeConfigAuthority === 'string'
            ? obj.transferFeeConfigAuthority
            : null,
        authorityMutable: leg.authorityMutable,
        sourceFields,
        schemaVariant: 'legacy_enable',
        limitation:
          leg.state === 'unknown_enabled'
            ? 'Legacy transferFee object lacks boolean enable field.'
            : null,
      },
      legacy: leg,
    };
  }

  // Unknown schema object (no recognized legacy or live keys)
  if (!hasLiveOnlyKey && !hasPct) {
    return {
      evidence: {
        state: 'unknown',
        rawPct: null,
        normalizedPercent: null,
        rawMaxAmount: null,
        rawAuthority: null,
        authorityMutable: null,
        sourceFields,
        schemaVariant: 'unknown',
        limitation: 'RugCheck transferFee object contains no recognized schema fields.',
      },
      legacy: { state: 'unavailable', percent: null, maxFee: null, authorityMutable: null },
    };
  }

  // Current live schema (`{ pct, maxAmount, authority }`, no `enable` field)
  if (Object.prototype.hasOwnProperty.call(obj, 'authority') && obj.authority !== null && obj.authority !== undefined) {
    if (
      typeof obj.authority !== 'string' ||
      !SOLANA_BASE58_ADDRESS_PATTERN.test(obj.authority.trim())
    ) {
      return {
        evidence: {
          state: 'malformed',
          rawPct,
          normalizedPercent: null,
          rawMaxAmount,
          rawAuthority,
          authorityMutable: null,
          sourceFields,
          schemaVariant: 'live_current',
          limitation: 'RugCheck transferFee.authority is not a valid Solana Base58 address.',
        },
        legacy: { state: 'malformed', percent: null, maxFee: rawMaxAmount, authorityMutable: null },
      };
    }
  }

  if (!hasPct || obj.pct === undefined) {
    return {
      evidence: {
        state: 'unknown',
        rawPct: null,
        normalizedPercent: null,
        rawMaxAmount,
        rawAuthority,
        authorityMutable: null,
        sourceFields,
        schemaVariant: 'live_current',
        limitation: 'RugCheck live transferFee object omits pct.',
      },
      legacy: { state: 'unavailable', percent: null, maxFee: rawMaxAmount, authorityMutable: null },
    };
  }

  if (obj.pct === null) {
    return {
      evidence: {
        state: 'null',
        rawPct: null,
        normalizedPercent: null,
        rawMaxAmount,
        rawAuthority,
        authorityMutable: null,
        sourceFields,
        schemaVariant: 'live_current',
        limitation: 'RugCheck live transferFee.pct is null.',
      },
      legacy: { state: 'unavailable', percent: null, maxFee: rawMaxAmount, authorityMutable: null },
    };
  }

  const pctNum = parseStrictFiniteNumber(obj.pct);
  if (pctNum === null || pctNum < 0 || pctNum > 100) {
    return {
      evidence: {
        state: 'malformed',
        rawPct,
        normalizedPercent: null,
        rawMaxAmount,
        rawAuthority,
        authorityMutable: null,
        sourceFields,
        schemaVariant: 'live_current',
        limitation: 'RugCheck live transferFee.pct is malformed or outside [0, 100].',
      },
      legacy: { state: 'malformed', percent: null, maxFee: rawMaxAmount, authorityMutable: null },
    };
  }

  const cleanAuth = typeof obj.authority === 'string' ? obj.authority.trim() : null;
  const authIsRevokedLike = cleanAuth === null || cleanAuth === REVOKED_SOLANA_AUTHORITY_ADDR;

  if (cleanProgram === SOLANA_LEGACY_TOKEN_PROGRAM) {
    if (pctNum > 0) {
      return {
        evidence: {
          state: 'conflicting',
          rawPct,
          normalizedPercent: null,
          rawMaxAmount,
          rawAuthority: cleanAuth,
          authorityMutable: null,
          sourceFields,
          schemaVariant: 'live_current',
          limitation: 'Non-zero transferFee.pct conflicts with legacy SPL Token Program.',
        },
        legacy: { state: 'conflicting', percent: null, maxFee: rawMaxAmount, authorityMutable: null },
      };
    }
    return {
      evidence: {
        state: 'not_supported_spl',
        rawPct,
        normalizedPercent: null,
        rawMaxAmount,
        rawAuthority: cleanAuth,
        authorityMutable: authIsRevokedLike ? false : null,
        sourceFields,
        schemaVariant: 'live_current',
        limitation: 'Legacy SPL Token Program does not support Token-2022 transfer-fee extensions.',
      },
      legacy: {
        state: 'not_supported_spl',
        percent: 0,
        maxFee: rawMaxAmount,
        authorityMutable: authIsRevokedLike ? false : null,
      },
    };
  }

  // On Token-2022 (or unknown tokenProgram), live top-level `transferFee` omits `enable` and was
  // empirically observed returning `{ pct: 0, maxAmount: 0, authority: "111...111" }` even when
  // `token_extensions.transferFeeConfig` held active fees (BERN: 269 bps, FLUXB: 300 bps).
  // Therefore top-level live `transferFee` alone can NEVER establish verified_enabled/disabled.
  return {
    evidence: {
      state: 'unknown',
      rawPct,
      normalizedPercent: null,
      rawMaxAmount,
      rawAuthority: cleanAuth,
      authorityMutable: null,
      sourceFields,
      schemaVariant: 'live_current',
      limitation:
        'Live RugCheck top-level transferFee omits enable and returned pct:0/authority:111...111 on Token-2022 tokens with active fees in token_extensions.transferFeeConfig; kept unknown/UNAVAILABLE.',
    },
    legacy: {
      state: 'unknown_enabled',
      percent: null,
      maxFee: rawMaxAmount,
      authorityMutable: null,
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Stage 3.2.13 — Authoritative Token-2022 `token_extensions.transferFeeConfig` Normalizer
// ---------------------------------------------------------------------------------------------

const DECIMAL_UINT_PATTERN = /^\d+$/;

/**
 * Parses a non-negative integer epoch into BigInt without precision loss.
 * Rejects floats, negatives, NaN, Infinity, and unsafe JS numbers (> MAX_SAFE_INTEGER).
 */
export function parseStrictNonNegativeEpoch(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value >= BigInt(0) ? value : null;
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value < 0) return null;
    return BigInt(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || !DECIMAL_UINT_PATTERN.test(trimmed)) return null;
    return BigInt(trimmed);
  }
  return null;
}

/**
 * Parses a non-negative atomic integer amount (`maximumFee`, `withheldAmount`) into BigInt.
 * Accepts arbitrary-length decimal strings without precision loss, BigInt, and finite
 * non-negative integer JSON numbers (as emitted by RugCheck). Rejects floats and negatives.
 */
export function parseStrictNonNegativeAmount(value: unknown): bigint | null {
  if (typeof value === 'bigint') {
    return value >= BigInt(0) ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || !DECIMAL_UINT_PATTERN.test(trimmed)) return null;
    return BigInt(trimmed);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) return null;
    return BigInt(value);
  }
  return null;
}

/**
 * Authoritative Solana Token-2022 epoch-gated active transfer-fee selector.
 * Never picks `newerTransferFee` solely by name; activates it only when `currentEpoch >= newer.epoch`.
 */
export function selectActiveTransferFee<T extends { epoch: bigint }>(
  config: { olderTransferFee: T; newerTransferFee: T },
  currentEpoch: bigint
): { selected: 'older' | 'newer'; fee: T } {
  if (currentEpoch >= config.newerTransferFee.epoch) {
    return { selected: 'newer', fee: config.newerTransferFee };
  }
  return { selected: 'older', fee: config.olderTransferFee };
}

function parseOptionalSolanaAuthority(
  obj: Record<string, unknown>,
  key: string
): { ok: true; value: string | null } | { ok: false } {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    return { ok: false };
  }
  const v = obj[key];
  if (v === null) return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false };
  const trimmed = v.trim();
  if (!trimmed || !SOLANA_BASE58_ADDRESS_PATTERN.test(trimmed)) return { ok: false };
  return { ok: true, value: trimmed };
}

function parseTransferFeeEntry(
  rawEntry: unknown
):
  | {
      ok: true;
      parsed: { epoch: bigint; maximumFee: bigint; transferFeeBasisPoints: number };
      snapshot: Token2022TransferFeeSnapshot;
    }
  | { ok: false; reason: string } {
  if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
    return { ok: false, reason: 'TransferFee entry is not a valid object.' };
  }
  const e = rawEntry as Record<string, unknown>;
  const epoch = parseStrictNonNegativeEpoch(e.epoch);
  if (epoch === null) {
    return { ok: false, reason: 'TransferFee entry has missing or invalid epoch.' };
  }
  const maximumFee = parseStrictNonNegativeAmount(e.maximumFee);
  if (maximumFee === null) {
    return { ok: false, reason: 'TransferFee entry has missing or invalid maximumFee.' };
  }
  const bps = e.transferFeeBasisPoints;
  if (typeof bps !== 'number' || !Number.isInteger(bps) || bps < 0 || bps > 10_000) {
    return {
      ok: false,
      reason: 'TransferFee entry transferFeeBasisPoints must be an integer in [0, 10000].',
    };
  }
  return {
    ok: true,
    parsed: { epoch, maximumFee, transferFeeBasisPoints: bps },
    snapshot: {
      epoch: epoch.toString(),
      basisPoints: bps,
      maximumFee: maximumFee.toString(),
    },
  };
}

function emptyToken2022Evidence(
  state: Token2022TransferFeeEvidence['state'],
  currentEpoch: string | null,
  limitation: string | null
): Token2022TransferFeeEvidence {
  return {
    state,
    currentEpoch,
    selectedConfiguration: null,
    activeEpoch: null,
    activeBasisPoints: null,
    activePercent: null,
    activeMaximumFee: null,
    olderTransferFee: null,
    newerTransferFee: null,
    transferFeeConfigAuthority: null,
    withdrawWithheldAuthority: null,
    withheldAmount: null,
    topLevelConflict: false,
    limitation,
  };
}

/**
 * Pure authoritative normalizer for RugCheck `token_extensions.transferFeeConfig`.
 * - Preserves `olderTransferFee` / `newerTransferFee`, BigInt decimal strings for `maximumFee`
 *   and `withheldAmount`, and both authorities independently without inferring fee status.
 * - Top-level RugCheck `transferFee` placeholder zeros never override valid extension data,
 *   while a higher non-zero top-level fee triggers an explicit `conflicting` state.
 * - Missing or invalid `currentEpoch` never selects an arbitrary configuration.
 */
export function normalizeToken2022TransferFeeConfig(
  raw: unknown,
  tokenProgram: string | null | undefined,
  currentEpoch: bigint | number | string | null | undefined,
  topLevelTransferFee?: unknown
): Token2022TransferFeeEvidence {
  const cleanProgram =
    typeof tokenProgram === 'string' && tokenProgram.trim() ? tokenProgram.trim() : null;

  if (cleanProgram === SOLANA_LEGACY_TOKEN_PROGRAM) {
    return emptyToken2022Evidence(
      'unsupported',
      null,
      'Classic SPL Token Program does not support Token-2022 transferFeeConfig extension.'
    );
  }
  if (cleanProgram !== SOLANA_TOKEN_2022_PROGRAM) {
    return emptyToken2022Evidence(
      'unknown',
      null,
      'Token program is missing or unrecognized; cannot classify transferFeeConfig.'
    );
  }

  let epochBig: bigint | null = null;
  let epochMalformed = false;
  if (currentEpoch !== null && currentEpoch !== undefined) {
    epochBig = parseStrictNonNegativeEpoch(currentEpoch);
    if (epochBig === null) epochMalformed = true;
  }
  const currentEpochStr = epochBig !== null ? epochBig.toString() : null;

  if (raw === undefined) {
    return emptyToken2022Evidence(
      'missing',
      currentEpochStr,
      'Token-2022 token_extensions.transferFeeConfig property is missing.'
    );
  }
  if (raw === null) {
    return emptyToken2022Evidence(
      'null',
      currentEpochStr,
      'Token-2022 token_extensions.transferFeeConfig is null (not treated as zero fee).'
    );
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return emptyToken2022Evidence(
      'malformed',
      currentEpochStr,
      'Token-2022 token_extensions.transferFeeConfig is not a valid object.'
    );
  }

  const obj = raw as Record<string, unknown>;
  const configAuth = parseOptionalSolanaAuthority(obj, 'transferFeeConfigAuthority');
  const withdrawAuth = parseOptionalSolanaAuthority(obj, 'withdrawWithheldAuthority');
  if (!configAuth.ok || !withdrawAuth.ok) {
    return emptyToken2022Evidence(
      'malformed',
      currentEpochStr,
      'Token-2022 transferFeeConfig has missing or malformed authority address.'
    );
  }

  if (!Object.prototype.hasOwnProperty.call(obj, 'withheldAmount')) {
    return emptyToken2022Evidence(
      'malformed',
      currentEpochStr,
      'Token-2022 transferFeeConfig is missing withheldAmount.'
    );
  }
  const withheldAmount = parseStrictNonNegativeAmount(obj.withheldAmount);
  if (withheldAmount === null) {
    return emptyToken2022Evidence(
      'malformed',
      currentEpochStr,
      'Token-2022 transferFeeConfig has invalid withheldAmount.'
    );
  }

  const older = parseTransferFeeEntry(obj.olderTransferFee);
  const newer = parseTransferFeeEntry(obj.newerTransferFee);
  if (!older.ok || !newer.ok) {
    return emptyToken2022Evidence(
      'malformed',
      currentEpochStr,
      !older.ok ? `olderTransferFee invalid: ${older.reason}` : `newerTransferFee invalid: ${!newer.ok ? newer.reason : ''}`
    );
  }

  const basePreserved = {
    currentEpoch: currentEpochStr,
    olderTransferFee: older.snapshot,
    newerTransferFee: newer.snapshot,
    transferFeeConfigAuthority: configAuth.value,
    withdrawWithheldAuthority: withdrawAuth.value,
    withheldAmount: withheldAmount.toString(),
  };

  if (older.parsed.epoch > newer.parsed.epoch) {
    return {
      ...basePreserved,
      state: 'conflicting',
      selectedConfiguration: null,
      activeEpoch: null,
      activeBasisPoints: null,
      activePercent: null,
      activeMaximumFee: null,
      topLevelConflict: false,
      limitation: 'olderTransferFee.epoch exceeds newerTransferFee.epoch.',
    };
  }

  if (epochMalformed) {
    return {
      ...basePreserved,
      state: 'malformed',
      selectedConfiguration: null,
      activeEpoch: null,
      activeBasisPoints: null,
      activePercent: null,
      activeMaximumFee: null,
      topLevelConflict: false,
      limitation: 'Supplied currentEpoch is negative, non-integer, or unsafe.',
    };
  }

  if (epochBig === null) {
    return {
      ...basePreserved,
      state: 'unknown',
      selectedConfiguration: null,
      activeEpoch: null,
      activeBasisPoints: null,
      activePercent: null,
      activeMaximumFee: null,
      topLevelConflict: false,
      limitation: 'Current Solana epoch unavailable; cannot select older vs newer transferFee.',
    };
  }

  const { selected, fee } = selectActiveTransferFee(
    { olderTransferFee: older.parsed, newerTransferFee: newer.parsed },
    epochBig
  );
  const activeBasisPoints = fee.transferFeeBasisPoints;
  const activePercent = Number((activeBasisPoints / 100).toFixed(4));

  // Cross-check supplementary top-level RugCheck `transferFee` without letting placeholder zeros override.
  let topLevelConflict = false;
  let escalateConflict = false;
  let conflictReason: string | null = null;

  if (topLevelTransferFee && typeof topLevelTransferFee === 'object' && !Array.isArray(topLevelTransferFee)) {
    const tl = topLevelTransferFee as Record<string, unknown>;
    const tlPct = parseStrictFiniteNumber(tl.pct);
    const tlAuth = typeof tl.authority === 'string' && tl.authority.trim() ? tl.authority.trim() : null;

    if (tlPct !== null && tlPct >= 0 && tlPct <= 100) {
      if (Math.abs(tlPct - activePercent) > 1e-6) {
        topLevelConflict = true;
        if (tlPct > activePercent) {
          escalateConflict = true;
          conflictReason = `Top-level transferFee.pct (${tlPct}%) exceeds token_extensions active fee (${activePercent}%).`;
        } else {
          conflictReason = `Top-level RugCheck transferFee.pct (${tlPct}%) differs from authoritative token_extensions active fee (${activePercent}%); extension value retained.`;
        }
      }
    }

    if (tlAuth && tlAuth !== configAuth.value) {
      topLevelConflict = true;
      if (tlAuth !== REVOKED_SOLANA_AUTHORITY_ADDR) {
        escalateConflict = true;
        conflictReason = `Top-level transferFee.authority (${tlAuth}) conflicts with extension transferFeeConfigAuthority (${configAuth.value ?? 'null'}).`;
      } else if (!conflictReason) {
        conflictReason =
          'Top-level RugCheck transferFee.authority is placeholder system address while extension reports active authority; extension authority retained.';
      }
    }
  }

  return {
    ...basePreserved,
    state: escalateConflict
      ? 'conflicting'
      : activeBasisPoints > 0
        ? 'verified_enabled'
        : 'verified_zero_fee',
    selectedConfiguration: selected,
    activeEpoch: fee.epoch.toString(),
    activeBasisPoints,
    activePercent,
    activeMaximumFee: fee.maximumFee.toString(),
    topLevelConflict,
    limitation: conflictReason,
  };
}

/** Classifies raw EVM owner_address into NONZERO, BURN, NULL, or MALFORMED. */
export function classifyEvmOwnerAddress(ownerAddress: unknown): EvmOwnerAddressType {
  if (ownerAddress === null || ownerAddress === undefined) return 'NULL';
  if (typeof ownerAddress !== 'string') return 'MALFORMED';
  const trimmed = ownerAddress.trim();
  if (!trimmed) return 'NULL';
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) return 'MALFORMED';
  const lower = trimmed.toLowerCase();
  if (lower === EVM_ZERO_ADDRESS || lower === EVM_DEAD_ADDRESS) return 'BURN';
  return 'NONZERO';
}

/**
 * Candidate R1-R5 EVM ownership-state resolver (strictly EVM-only, never applied to SOLANA).
 * Must remain behind explicit owner-approval gate before production activation.
 */
export function resolveOwnershipState(input: {
  ownerType: EvmOwnerAddressType;
  canTakeBackOwnership: boolean | null;
  isProxy: boolean | null;
  hiddenOwner: boolean | null;
  ownerChangeBalance: boolean | null;
  isMintable: boolean | null;
  transferPausable: boolean | null;
  slippageModifiable: boolean | null;
  antiWhaleModifiable: boolean | null;
}): OwnershipState {
  if (input.ownerType === 'NULL' || input.ownerType === 'MALFORMED') {
    return 'unknown_ownership';
  }

  if (input.ownerType === 'NONZERO') {
    return 'verified_active_ownership';
  }

  if (input.canTakeBackOwnership === true) {
    return 'remaining_privileged_roles';
  }

  const flags = [
    input.canTakeBackOwnership,
    input.isProxy,
    input.hiddenOwner,
    input.ownerChangeBalance,
    input.isMintable,
    input.transferPausable,
    input.slippageModifiable,
    input.antiWhaleModifiable,
  ];

  if (flags.every((flag) => flag === false)) {
    return 'verified_renounced_ownership';
  }

  return 'unknown_ownership';
}

// ---------------------------------------------------------------------------------------------
// Exhaustive, mutually exclusive threshold factor evaluators (null -> unavailable)
// ---------------------------------------------------------------------------------------------

export type FactorEvalResult =
  | { state: 'PASS'; factor: 1.0 }
  | { state: 'WARN'; factor: number }
  | { state: 'FAIL'; factor: 0.0 }
  | { state: 'UNAVAILABLE'; factor: null };

export function evaluateSolanaTransferFeeFactor(
  feeState: SolanaTransferFeeState,
  pct: number | null,
  authorityMutable: boolean | null
): FactorEvalResult {
  if (feeState === 'not_supported_spl') return { state: 'PASS', factor: 1.0 };
  if (feeState === 'disabled') {
    if (authorityMutable === true) return { state: 'WARN', factor: 0.4 };
    if (authorityMutable === false) return { state: 'PASS', factor: 1.0 };
    return { state: 'UNAVAILABLE', factor: null };
  }
  if (feeState !== 'enabled') return { state: 'UNAVAILABLE', factor: null };
  const n = parseStrictFiniteNumber(pct);
  if (n === null || n < 0 || n > 100) return { state: 'UNAVAILABLE', factor: null };
  if (n === 0) return { state: 'PASS', factor: 1.0 };
  if (n <= 5) return { state: 'WARN', factor: 0.4 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluateEvmTaxFactor(
  buyTaxPct: number | null,
  sellTaxPct: number | null,
  slippageModifiable: boolean | null
): FactorEvalResult {
  if (slippageModifiable === true) return { state: 'FAIL', factor: 0.0 };
  const buy = parseStrictFiniteNumber(buyTaxPct);
  const sell = parseStrictFiniteNumber(sellTaxPct);
  if (buy === null || sell === null || buy < 0 || buy > 100 || sell < 0 || sell > 100) {
    return { state: 'UNAVAILABLE', factor: null };
  }
  const maxTax = Math.max(buy, sell);
  const spread = Math.abs(sell - buy);
  if (maxTax >= 10 || spread >= 5) return { state: 'FAIL', factor: 0.0 };
  if (maxTax > 2) return { state: 'WARN', factor: 0.45 };
  return { state: 'PASS', factor: 1.0 };
}

export function evaluateHolderConcentrationFactor(
  pct: number | null,
  options?: { isEvm?: boolean; retainedCount?: number }
): FactorEvalResult {
  const n = parseStrictFiniteNumber(pct);
  if (n === null || n < 0 || n > 100) return { state: 'UNAVAILABLE', factor: null };
  if (options?.isEvm && options.retainedCount !== undefined) {
    if (options.retainedCount <= 0) return { state: 'UNAVAILABLE', factor: null };
    if (n < 25) {
      return options.retainedCount < 8
        ? { state: 'WARN', factor: 0.6 }
        : { state: 'PASS', factor: 1.0 };
    }
  } else if (n < 25) {
    return { state: 'PASS', factor: 1.0 };
  }
  if (n < 50) return { state: 'WARN', factor: 0.4 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluateCreatorExposureFactor(pct: number | null): FactorEvalResult {
  const n = parseStrictFiniteNumber(pct);
  if (n === null || n < 0 || n > 100) return { state: 'UNAVAILABLE', factor: null };
  if (n < 5) return { state: 'PASS', factor: 1.0 };
  if (n < 15) return { state: 'WARN', factor: 0.4 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluateLpLockFactor(pct: number | null): FactorEvalResult {
  const n = parseStrictFiniteNumber(pct);
  if (n === null || n < 0 || n > 100) return { state: 'UNAVAILABLE', factor: null };
  if (n >= 90) return { state: 'PASS', factor: 1.0 };
  if (n >= 50) return { state: 'WARN', factor: 0.45 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluatePoolShareFactor(share: number | null): FactorEvalResult {
  const n = parseStrictFiniteNumber(share);
  if (n === null || n < 0 || n > 1) return { state: 'UNAVAILABLE', factor: null };
  if (n >= 0.6) return { state: 'PASS', factor: 1.0 };
  return { state: 'WARN', factor: 0.5 };
}

export function evaluateLiquidityDepthFactor(usd: number | null): FactorEvalResult {
  const n = parseStrictFiniteNumber(usd);
  if (n === null || n < 0) return { state: 'UNAVAILABLE', factor: null };
  if (n >= 100_000) return { state: 'PASS', factor: 1.0 };
  if (n >= 25_000) return { state: 'WARN', factor: 0.6 };
  if (n >= 5_000) return { state: 'WARN', factor: 0.25 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluateMcapRatioFactor(
  liquidityUsd: number | null,
  marketCapUsd: number | null
): FactorEvalResult {
  const liq = parseStrictFiniteNumber(liquidityUsd);
  const mcap = parseStrictFiniteNumber(marketCapUsd);
  if (liq === null || mcap === null || liq < 0 || mcap <= 0) {
    return { state: 'UNAVAILABLE', factor: null };
  }
  const ratio = liq / mcap;
  if (!Number.isFinite(ratio) || ratio < 0) return { state: 'UNAVAILABLE', factor: null };
  if (ratio >= 0.05) return { state: 'PASS', factor: 1.0 };
  if (ratio >= 0.015) return { state: 'WARN', factor: 0.5 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluatePoolAgeFactor(ageSeconds: number | null): FactorEvalResult {
  const n = parseStrictFiniteNumber(ageSeconds);
  if (n === null || n < 0) return { state: 'UNAVAILABLE', factor: null };
  if (n >= 604_800) return { state: 'PASS', factor: 1.0 };
  if (n >= 86_400) return { state: 'WARN', factor: 0.5 };
  return { state: 'FAIL', factor: 0.0 };
}

export function evaluateSolanaInsiderFactor(input: {
  insiderNetworksDetected: number | null;
  bundlerHolderCount: number | null;
  insiderSupplyPct: number | null;
}): FactorEvalResult {
  const nets = parseStrictFiniteNumber(input.insiderNetworksDetected);
  const bundlers = parseStrictFiniteNumber(input.bundlerHolderCount);
  const pct = parseStrictFiniteNumber(input.insiderSupplyPct);

  if (nets !== null && nets < 0) return { state: 'UNAVAILABLE', factor: null };
  if (bundlers !== null && bundlers < 0) return { state: 'UNAVAILABLE', factor: null };
  if (pct !== null && (pct < 0 || pct > 100)) return { state: 'UNAVAILABLE', factor: null };

  if (
    (nets !== null && nets >= 1) ||
    (bundlers !== null && bundlers >= 5) ||
    (pct !== null && pct >= 10)
  ) {
    return { state: 'FAIL', factor: 0.0 };
  }

  if (nets === null && bundlers === null && pct === null) {
    return { state: 'UNAVAILABLE', factor: null };
  }

  if ((bundlers !== null && bundlers >= 1) || (pct !== null && pct >= 2)) {
    return { state: 'WARN', factor: 0.4 };
  }

  if (nets === null || bundlers === null) {
    return { state: 'UNAVAILABLE', factor: null };
  }

  return { state: 'PASS', factor: 1.0 };
}

/**
 * Verified RugCheck token-report thresholds (`rugcheck.xyz` frontend bundles `888.*.js` / `token_show.*.js` / `gauges.*.js`):
 * - `score` is a non-negative unbounded integer penalty sum where lower = lower risk.
 * - `score < 1000` -> RugCheck official `GOOD`
 * - `1000 <= score < 5000` -> RugCheck official `WARNING` (mapped to display rating `FAIR`)
 * - `score >= 5000` -> RugCheck official `DANGER` (mapped to display rating `RUG`)
 */
export const RUGCHECK_RAW_GOOD_MAX_EXCLUSIVE = 1_000;
export const RUGCHECK_RAW_FAIR_MAX_EXCLUSIVE = 5_000;
export const RUGCHECK_RAW_MAX_SAFE_SCORE = 10_000_000;
export const RUGCHECK_NORMALISED_MIN = 0;
export const RUGCHECK_NORMALISED_MAX = 100;

export function classifyRugCheckRawScore(rawScore: number): RugCheckRating {
  if (rawScore < RUGCHECK_RAW_GOOD_MAX_EXCLUSIVE) return 'GOOD';
  if (rawScore < RUGCHECK_RAW_FAIR_MAX_EXCLUSIVE) return 'FAIR';
  return 'RUG';
}

/**
 * Validates and normalizes RugCheck's raw `score` (and optional 0-100 `score_normalised`)
 * without fabricating scores or collapsing invalid inputs into 0.
 */
export function normalizeRugCheckAssessmentScore(
  raw: Record<string, unknown>
): RugCheckScoreNormalization {
  if (!Object.prototype.hasOwnProperty.call(raw, 'score') || raw.score === undefined || raw.score === null) {
    return {
      rugCheckScore: null,
      rugCheckScoreNormalised: null,
      rugCheckRating: null,
      rugCheckStatus: 'UNAVAILABLE',
      rugCheckSource: null,
    };
  }

  const rawScoreVal = raw.score;
  const parsedRaw =
    typeof rawScoreVal === 'number' || typeof rawScoreVal === 'string'
      ? parseStrictFiniteNumber(rawScoreVal)
      : null;

  if (
    parsedRaw === null ||
    !Number.isInteger(parsedRaw) ||
    parsedRaw < 0 ||
    parsedRaw > RUGCHECK_RAW_MAX_SAFE_SCORE
  ) {
    return {
      rugCheckScore: null,
      rugCheckScoreNormalised: null,
      rugCheckRating: null,
      rugCheckStatus: 'INVALID',
      rugCheckSource: null,
    };
  }

  let rugCheckScoreNormalised: number | null = null;
  if (
    Object.prototype.hasOwnProperty.call(raw, 'score_normalised') &&
    raw.score_normalised !== undefined &&
    raw.score_normalised !== null
  ) {
    const rawNorm = raw.score_normalised;
    const parsedNorm =
      typeof rawNorm === 'number' || typeof rawNorm === 'string'
        ? parseStrictFiniteNumber(rawNorm)
        : null;
    if (
      parsedNorm !== null &&
      Number.isInteger(parsedNorm) &&
      parsedNorm >= RUGCHECK_NORMALISED_MIN &&
      parsedNorm <= RUGCHECK_NORMALISED_MAX
    ) {
      rugCheckScoreNormalised = parsedNorm;
    }
  }

  return {
    rugCheckScore: parsedRaw,
    rugCheckScoreNormalised,
    rugCheckRating: classifyRugCheckRawScore(parsedRaw),
    rugCheckStatus: 'AVAILABLE',
    rugCheckSource: 'rugcheck',
  };
}
