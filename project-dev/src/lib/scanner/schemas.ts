import { z } from 'zod';

/** Converts finite numeric values / numeric strings without coercing missing/empty values to 0. */
export function parseFiniteNumber(v: unknown): number | null {
  if (v === null || v === undefined || typeof v === 'boolean') return null;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : null;
  }
  return null;
}

export function parsePositiveNumber(v: unknown): number | null {
  const n = parseFiniteNumber(v);
  return n !== null && n > 0 ? n : null;
}

export function parseNonNegativeNumber(v: unknown): number | null {
  const n = parseFiniteNumber(v);
  return n !== null && n >= 0 ? n : null;
}

/**
 * Parses GoPlus boolean-like flags ("1"/"0", 1/0, true/false).
 * Missing, empty, or unknown values strictly return `null` (never coerced to `false`).
 */
export function parseProviderFlag(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (v === 1) return true;
    if (v === 0) return false;
    return null;
  }
  if (typeof v === 'string') {
    const trimmed = v.trim().toLowerCase();
    if (trimmed === '1' || trimmed === 'true') return true;
    if (trimmed === '0' || trimmed === 'false') return false;
  }
  return null;
}

export function safeHttpsUrl(v: unknown, requiredHostSuffix?: string): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (requiredHostSuffix) {
      const host = parsed.hostname.toLowerCase();
      if (host !== requiredHostSuffix && !host.endsWith(`.${requiredHostSuffix}`)) {
        return null;
      }
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// DexScreener Zod v4 Schemas
// ---------------------------------------------------------------------------------------------

const dexTokenSchema = z
  .object({
    address: z.string().min(1),
    name: z.string().optional(),
    symbol: z.string().optional(),
  })
  .passthrough();

export const dexScreenerPairSchema = z
  .object({
    chainId: z.string().min(1),
    dexId: z.string().optional(),
    url: z.string().optional(),
    pairAddress: z.string().min(1),
    baseToken: dexTokenSchema,
    quoteToken: dexTokenSchema,
    priceUsd: z.union([z.string(), z.number()]).nullable().optional(),
    liquidity: z
      .object({
        usd: z.union([z.string(), z.number()]).nullable().optional(),
        base: z.union([z.string(), z.number()]).nullable().optional(),
        quote: z.union([z.string(), z.number()]).nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    fdv: z.union([z.string(), z.number()]).nullable().optional(),
    marketCap: z.union([z.string(), z.number()]).nullable().optional(),
    volume: z
      .object({
        h24: z.union([z.string(), z.number()]).nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    priceChange: z
      .object({
        h24: z.union([z.string(), z.number()]).nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    pairCreatedAt: z.union([z.number(), z.string()]).nullable().optional(),
    info: z
      .object({
        imageUrl: z.string().nullable().optional(),
        websites: z
          .array(z.object({ url: z.string().optional(), label: z.string().optional() }).passthrough())
          .optional(),
        socials: z
          .array(z.object({ type: z.string().optional(), url: z.string().optional() }).passthrough())
          .optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

export type RawDexScreenerPair = z.infer<typeof dexScreenerPairSchema>;

export const dexScreenerPairsResponseSchema = z
  .object({
    schemaVersion: z.string().optional(),
    pairs: z.array(dexScreenerPairSchema).nullable().optional(),
    pair: dexScreenerPairSchema.nullable().optional(),
  })
  .passthrough();

const dexScreenerOrderItemSchema = z
  .object({
    type: z.string().min(1),
    status: z.string().min(1),
    paymentTimestamp: z.number().optional(),
  })
  .passthrough();

const dexScreenerBoostItemSchema = z
  .object({
    id: z.string().min(1).optional(),
    amount: z.number().optional(),
    paymentTimestamp: z.number().optional(),
  })
  .passthrough();

export const dexScreenerOrdersResponseSchema = z.union([
  z.array(dexScreenerOrderItemSchema),
  z
    .object({
      orders: z.array(dexScreenerOrderItemSchema),
      boosts: z.array(dexScreenerBoostItemSchema).optional(),
    })
    .passthrough(),
]);

// ---------------------------------------------------------------------------------------------
// RugCheck (/v1/tokens/{id}/report) Zod v4 Schema
// ---------------------------------------------------------------------------------------------

const rugCheckHolderSchema = z
  .object({
    address: z.string().optional(),
    owner: z.string().optional(),
    pct: z.union([z.number(), z.string()]).nullable().optional(),
    uiAmount: z.union([z.number(), z.string()]).nullable().optional(),
    insider: z.boolean().optional(),
    bundler: z.boolean().optional(),
    isLocked: z.boolean().nullable().optional(),
    isProgram: z.boolean().nullable().optional(),
    label: z.string().nullable().optional(),
    name: z.string().nullable().optional(),
  })
  .passthrough();

export const rugCheckRiskItemSchema = z
  .object({
    name: z.string().min(1),
    value: z.union([z.string(), z.number()]).nullable().optional(),
    description: z.string().nullable().optional(),
    level: z.string().nullable().optional(),
    score: z.union([z.number(), z.string()]).nullable().optional(),
  })
  .passthrough();

const rugCheckMarketSchema = z
  .object({
    pubkey: z.string().optional(),
    marketType: z.string().optional(),
    liquidity: z.union([z.number(), z.string()]).nullable().optional(),
    totalLiquidity: z.union([z.number(), z.string()]).nullable().optional(),
    lp: z
      .object({
        lpLockedPct: z.union([z.number(), z.string()]).nullable().optional(),
        lpBurnedPct: z.union([z.number(), z.string()]).nullable().optional(),
        usd: z.union([z.number(), z.string()]).nullable().optional(),
        quoteUSD: z.union([z.number(), z.string()]).nullable().optional(),
        baseUSD: z.union([z.number(), z.string()]).nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

export const rugCheckReportSchema = z
  .object({
    mint: z.string().min(1),
    mintAuthority: z
      .union([z.string(), z.boolean(), z.record(z.string(), z.unknown()), z.null()])
      .optional(),
    freezeAuthority: z
      .union([z.string(), z.boolean(), z.record(z.string(), z.unknown()), z.null()])
      .optional(),
    token: z
      .object({
        mintAuthority: z.string().nullable().optional(),
        freezeAuthority: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    creator: z.string().nullable().optional(),
    totalMarketLiquidity: z.union([z.number(), z.string()]).nullable().optional(),
    totalHolders: z.union([z.number(), z.string()]).nullable().optional(),
    topHolders: z.array(rugCheckHolderSchema).nullable().optional(),
    markets: z.array(rugCheckMarketSchema).nullable().optional(),
    insiderNetworks: z.array(z.unknown()).nullable().optional(),
    risks: z.unknown().optional(),
    score: z.unknown().optional(),
    score_normalised: z.unknown().optional(),
    tokenProgram: z.string().nullable().optional(),
    knownAccounts: z.record(z.string(), z.unknown()).nullable().optional(),
    lockers: z.record(z.string(), z.unknown()).nullable().optional(),
    transferFee: z.unknown().optional(),
    token_extensions: z.unknown().optional(),
    launchpad: z
      .union([
        z
          .object({
            name: z.string().nullable().optional(),
            platform: z.string().nullable().optional(),
          })
          .passthrough(),
        z.string(),
        z.null(),
      ])
      .optional(),
    deployPlatform: z.string().nullable().optional(),
  })
  .passthrough();

export const rawToken2022TransferFeeEntrySchema = z
  .object({
    epoch: z.union([z.string(), z.number()]),
    maximumFee: z.union([z.string(), z.number()]),
    transferFeeBasisPoints: z.number(),
  })
  .passthrough();

export const rawToken2022TransferFeeConfigSchema = z
  .object({
    transferFeeConfigAuthority: z.string().nullable(),
    withdrawWithheldAuthority: z.string().nullable(),
    withheldAmount: z.union([z.string(), z.number()]),
    olderTransferFee: rawToken2022TransferFeeEntrySchema,
    newerTransferFee: rawToken2022TransferFeeEntrySchema,
  })
  .passthrough();

export const solanaEpochInfoRpcResponseSchema = z
  .object({
    jsonrpc: z.string().optional(),
    id: z.union([z.number(), z.string(), z.null()]).optional(),
    result: z
      .object({
        epoch: z.number().int().nonnegative().safe(),
        slotIndex: z.number().int().nonnegative().safe(),
        slotsInEpoch: z.number().int().positive().safe(),
        absoluteSlot: z.number().int().nonnegative().safe(),
      })
      .passthrough(),
  })
  .passthrough();

/**
 * Matches RugCheck OpenAPI `dto.TokenCheckSummary` (`/v1/tokens/{id}/report/summary`).
 * Used strictly for validating archived summary fixtures — NOT wired as a full-report fallback
 * because summary responses omit authorities, holders, markets, liquidity, and transferFee.
 */
export const rugCheckSummarySchema = z
  .object({
    mint: z.string().optional(),
    tokenProgram: z.string().optional(),
    tokenType: z.string().optional(),
    risks: z.array(rugCheckRiskItemSchema).nullable().optional(),
    score: z.number().nullable().optional(),
    score_normalised: z.number().nullable().optional(),
    lpLockedPct: z.number().nullable().optional(),
    error: z.string().optional(),
  })
  .passthrough();

// ---------------------------------------------------------------------------------------------
// GoPlus (/api/v1/token_security/{chain_id}) Zod v4 Schema
// ---------------------------------------------------------------------------------------------

const goPlusLockedDetailSchema = z
  .object({
    amount: z.union([z.string(), z.number()]).nullable().optional(),
    opt_time: z.union([z.string(), z.number()]).nullable().optional(),
    end_time: z.union([z.string(), z.number()]).nullable().optional(),
  })
  .passthrough();

const goPlusHolderSchema = z
  .object({
    address: z.string().optional(),
    percent: z.union([z.string(), z.number()]).nullable().optional(),
    is_locked: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    tag: z.string().nullable().optional(),
    is_contract: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    locked_detail: z.array(goPlusLockedDetailSchema).nullable().optional(),
  })
  .passthrough();

export const goPlusTokenEntrySchema = z
  .object({
    token_name: z.string().nullable().optional(),
    token_symbol: z.string().nullable().optional(),
    is_open_source: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    is_proxy: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    is_mintable: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    can_take_back_ownership: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    owner_change_balance: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    hidden_owner: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    selfdestruct: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    external_call: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    is_honeypot: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    is_blacklisted: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    is_whitelisted: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    transfer_pausable: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    slippage_modifiable: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    anti_whale_modifiable: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    cannot_buy: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    cannot_sell_all: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    trading_cooldown: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    is_anti_whale: z.union([z.string(), z.number(), z.boolean()]).nullable().optional(),
    buy_tax: z.union([z.string(), z.number()]).nullable().optional(),
    sell_tax: z.union([z.string(), z.number()]).nullable().optional(),
    owner_address: z.string().nullable().optional(),
    creator_address: z.string().nullable().optional(),
    owner_percent: z.union([z.string(), z.number()]).nullable().optional(),
    creator_percent: z.union([z.string(), z.number()]).nullable().optional(),
    holder_count: z.union([z.string(), z.number()]).nullable().optional(),
    lp_holder_count: z.union([z.string(), z.number()]).nullable().optional(),
    holders: z.array(goPlusHolderSchema).nullable().optional(),
    lp_holders: z.array(goPlusHolderSchema).nullable().optional(),
  })
  .passthrough();

export const goPlusTokenSecurityResponseSchema = z
  .object({
    code: z.number(),
    message: z.string().optional(),
    result: z.record(z.string(), goPlusTokenEntrySchema).nullable().optional(),
  })
  .passthrough();

// ---------------------------------------------------------------------------------------------
// GoPlus Solana (/api/v1/solana/token_security) Zod v4 Schema
// ---------------------------------------------------------------------------------------------

const goPlusSolanaAuthorityStatusSchema = z
  .object({
    authority: z.union([z.array(z.unknown()), z.string(), z.null()]).optional(),
    status: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  })
  .passthrough();

const goPlusSolanaCreatorSchema = z
  .object({
    address: z.string().nullable().optional(),
    malicious_address: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
  })
  .passthrough();

const goPlusSolanaDexSchema = z
  .object({
    id: z.string().nullable().optional(),
    dex_name: z.string().nullable().optional(),
    type: z.string().nullable().optional(),
    tvl: z.union([z.string(), z.number(), z.null()]).optional(),
    burn_percent: z.union([z.string(), z.number(), z.null()]).optional(),
    lp_amount: z.union([z.string(), z.number(), z.null()]).optional(),
    fee_rate: z.union([z.string(), z.number(), z.null()]).optional(),
  })
  .passthrough();

const goPlusSolanaHolderSchema = z
  .object({
    account: z.string().nullable().optional(),
    token_account: z.string().nullable().optional(),
    balance: z.union([z.string(), z.number(), z.null()]).optional(),
    percent: z.union([z.string(), z.number(), z.null()]).optional(),
    is_locked: z.union([z.string(), z.number(), z.boolean(), z.null()]).optional(),
    locked_detail: z.array(goPlusLockedDetailSchema).nullable().optional(),
    tag: z.string().nullable().optional(),
  })
  .passthrough();

const goPlusSolanaTransferFeeRateSchema = z
  .object({
    epoch: z.union([z.string(), z.number(), z.null()]).optional(),
    fee_rate: z.union([z.string(), z.number(), z.null()]).optional(),
    maximum_fee: z.union([z.string(), z.number(), z.null()]).optional(),
  })
  .passthrough();

const goPlusSolanaTransferFeeSchema = z
  .object({
    current_fee_rate: goPlusSolanaTransferFeeRateSchema.nullable().optional(),
    scheduled_fee_rate: z.array(goPlusSolanaTransferFeeRateSchema).nullable().optional(),
  })
  .passthrough();

export const goPlusSolanaTokenEntrySchema = z
  .object({
    mintable: goPlusSolanaAuthorityStatusSchema.nullable().optional(),
    freezable: goPlusSolanaAuthorityStatusSchema.nullable().optional(),
    balance_mutable_authority: goPlusSolanaAuthorityStatusSchema.nullable().optional(),
    closable: goPlusSolanaAuthorityStatusSchema.nullable().optional(),
    metadata_mutable: goPlusSolanaAuthorityStatusSchema.nullable().optional(),
    creators: z.array(goPlusSolanaCreatorSchema).nullable().optional(),
    dex: z.array(goPlusSolanaDexSchema).nullable().optional(),
    holder_count: z.union([z.string(), z.number(), z.null()]).optional(),
    holders: z.array(goPlusSolanaHolderSchema).nullable().optional(),
    lp_holders: z.array(goPlusHolderSchema).nullable().optional(),
    transfer_fee: goPlusSolanaTransferFeeSchema.nullable().optional(),
    transfer_fee_upgradable: goPlusSolanaAuthorityStatusSchema.nullable().optional(),
    total_supply: z.union([z.string(), z.number(), z.null()]).optional(),
  })
  .passthrough();

export const goPlusSolanaTokenSecurityResponseSchema = z
  .object({
    code: z.number(),
    message: z.string().optional(),
    result: z.record(z.string(), goPlusSolanaTokenEntrySchema).nullable().optional(),
  })
  .passthrough();
