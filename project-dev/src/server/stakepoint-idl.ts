import { PublicKey } from '@solana/web3.js';
import bs58 from 'bs58';
import { isBase58Address } from '@/lib/config';
import { STAKEPOINT_MAINNET_PROGRAM_ID } from '@/lib/stakepoint/config';

/**
 * Authoritative Solana mainnet StakePoint program ID & Anchor discriminators
 * established from on-chain IDL (`staking_program` v0.1.0 at `5o251iqQUrxaJLMniwbQeQuKatmjyhNKGWi7jf78s6Vc`).
 */
export { STAKEPOINT_MAINNET_PROGRAM_ID };

export const STAKEPOINT_PLATFORM_SEED = 'platform_v2';
export const TOKEN_2022_PROGRAM_ID_STR = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
export const SPL_TOKEN_PROGRAM_ID_STR = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const SYSTEM_PROGRAM_ID_STR = '11111111111111111111111111111111';

export const PRO_STAKE_MIN_USD_MICROS = 100_000_000n; // $100.00 in micro-USD
export const PRO_STAKE_MIN_LOCK_SECONDS = 60n * 86400n; // 5,184,000 seconds (exact 60 days)

/**
 * Exact 12-account positional layout empirically verified from live mainnet `deposit`/`deposit1`
 * transactions and on-chain Anchor IDL (`5o251iqQUrxaJLMniwbQeQuKatmjyhNKGWi7jf78s6Vc`).
 */
export const DEPOSIT_IX_ACCOUNT_INDEX = {
  PLATFORM: 0,
  PROJECT: 1,
  STAKE: 2,
  STAKING_VAULT: 3,
  USER_TOKEN_ACCOUNT: 4,
  FEE_COLLECTOR_TOKEN_ACCOUNT: 5,
  FEE_COLLECTOR: 6,
  REFLECTION_VAULT: 7,
  TOKEN_MINT: 8,
  USER: 9,
  TOKEN_PROGRAM: 10,
  SYSTEM_PROGRAM: 11,
} as const;

export const DEPOSIT_IX_MIN_ACCOUNTS = 12;

export type StakePointVariant = 'v0' | 'v1';

export const PROJECT_ACCOUNT_DISCRIMINATOR = Uint8Array.from([205, 168, 189, 202, 181, 247, 142, 19]);
export const PROJECT1_ACCOUNT_DISCRIMINATOR = Uint8Array.from([48, 231, 120, 115, 196, 88, 86, 114]);

export const STAKE_ACCOUNT_DISCRIMINATOR = Uint8Array.from([150, 197, 176, 29, 55, 132, 112, 149]);
export const STAKE1_ACCOUNT_DISCRIMINATOR = Uint8Array.from([31, 20, 73, 45, 251, 43, 17, 19]);

export const DEPOSIT_IX_DISCRIMINATOR = Uint8Array.from([242, 35, 198, 137, 82, 225, 242, 182]);
export const DEPOSIT1_IX_DISCRIMINATOR = Uint8Array.from([93, 14, 135, 254, 76, 62, 101, 229]);

export interface DecodedStakePointProject {
  variant: StakePointVariant;
  admin: string;
  tokenMint: string;
  poolId: bigint;
  stakingVault: string;
  rewardVault: string;
  rewardTokenMint: string | null;
  rewardTokenDecimals: number | null;
  reflectionVault: string | null;
  reflectionToken: string | null;
  totalStaked: bigint;
  totalRewardsDeposited: bigint;
  totalRewardsClaimed: bigint;
  rateBpsPerYear: bigint;
  rateMode: number;
  rewardRatePerSecond: bigint;
  lockupSeconds: bigint;
  poolDurationSeconds: bigint;
  poolStartTime: bigint;
  poolEndTime: bigint;
  lastUpdateTime: bigint;
  referrer: string | null;
  referrerSplitBps: bigint;
  isPaused: boolean;
  depositPaused: boolean;
  withdrawPaused: boolean;
  claimPaused: boolean;
  isInitialized: boolean;
  enableReflections: boolean;
  bump: number;
}

export interface DecodedStakePointStake {
  variant: StakePointVariant;
  user: string;
  project: string;
  amount: bigint;
  lastStakeTimestamp: bigint;
  claimTimestamp: bigint | null;
  withdrawalWallet: string;
  bump: number;
}

export interface DecodedStakePointDepositIx {
  variant: StakePointVariant;
  tokenMint: string;
  poolId: bigint;
  amount: bigint;
}

function bytesEqual(a: Uint8Array, b: Uint8Array, offset = 0): boolean {
  if (a.length < offset + b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (a[offset + i] !== b[i]) return false;
  }
  return true;
}

class BorshCursor {
  private readonly view: DataView;
  offset = 0;

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  private ensure(n: number) {
    if (this.offset + n > this.bytes.byteLength) {
      throw new Error('Unexpected end of Anchor account buffer');
    }
  }

  skip(n: number) {
    this.ensure(n);
    this.offset += n;
  }

  readU8(): number {
    this.ensure(1);
    const val = this.view.getUint8(this.offset);
    this.offset += 1;
    return val;
  }

  readBool(): boolean {
    const val = this.readU8();
    if (val !== 0 && val !== 1) {
      throw new Error(`Invalid Borsh bool byte: ${val}`);
    }
    return val === 1;
  }

  readU64(): bigint {
    this.ensure(8);
    const val = this.view.getBigUint64(this.offset, true);
    this.offset += 8;
    return val;
  }

  readI64(): bigint {
    this.ensure(8);
    const val = this.view.getBigInt64(this.offset, true);
    this.offset += 8;
    return val;
  }

  readU128(): bigint {
    this.ensure(16);
    const lo = this.view.getBigUint64(this.offset, true);
    const hi = this.view.getBigUint64(this.offset + 8, true);
    this.offset += 16;
    return (hi << 64n) | lo;
  }

  readPubkey(): string {
    this.ensure(32);
    const slice = this.bytes.subarray(this.offset, this.offset + 32);
    this.offset += 32;
    return new PublicKey(slice).toBase58();
  }

  readOptionPubkey(): string | null {
    const tag = this.readU8();
    if (tag === 0) return null;
    if (tag === 1) return this.readPubkey();
    throw new Error(`Invalid Borsh Option<Pubkey> tag: ${tag}`);
  }
}

export function deriveStakePointPlatformPda(programId: string): string {
  if (!isBase58Address(programId)) {
    throw new Error('Cannot derive StakePoint Platform PDA from invalid program ID');
  }
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from(STAKEPOINT_PLATFORM_SEED)],
    new PublicKey(programId)
  );
  return pda.toBase58();
}

export function deriveStakePointVaultPda(programId: string, poolAddress: string): string {
  if (!isBase58Address(programId) || !isBase58Address(poolAddress)) {
    throw new Error('Cannot derive StakePoint Vault PDA from invalid address');
  }
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from('staking_vault'), new PublicKey(poolAddress).toBuffer()],
    new PublicKey(programId)
  );
  return pda.toBase58();
}

/**
 * Strictly validates and canonicalizes a Solana transaction signature:
 * - Decodes using canonical base58.
 * - Requires exactly 64 decoded bytes.
 * - Requires canonical round-trip re-encoding equality.
 */
export function canonicalizeSolanaSignature(rawSignature: unknown): string | null {
  if (typeof rawSignature !== 'string') return null;
  const trimmed = rawSignature.trim();
  if (!trimmed) return null;
  let decoded: Uint8Array;
  try {
    decoded = bs58.decode(trimmed);
  } catch {
    return null;
  }
  if (decoded.length !== 64) return null;
  const canonical = bs58.encode(decoded);
  if (canonical !== trimmed) return null;
  return canonical;
}

function parseDecimalToFraction(value: number | string): {
  numerator: bigint;
  denominator: bigint;
} | null {
  let text: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    text = value.toString().toLowerCase();
  } else if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed) return null;
    const asNum = Number(trimmed);
    if (!Number.isFinite(asNum) || asNum <= 0) return null;
    text = trimmed;
  } else {
    return null;
  }

  const [coefficient, exponentText] = text.split('e');
  if (!/^\d+(\.\d+)?$/.test(coefficient)) return null;
  const exponent = exponentText ? Number(exponentText) : 0;
  if (!Number.isInteger(exponent)) return null;

  const [whole, fraction = ''] = coefficient.split('.');
  const digits = `${whole}${fraction}`;
  if (!/^\d+$/.test(digits)) return null;

  let numerator = BigInt(digits);
  const scale = fraction.length - exponent;
  let denominator = 1n;
  if (scale >= 0) {
    denominator = 10n ** BigInt(scale);
  } else {
    numerator *= 10n ** BigInt(-scale);
  }
  if (numerator <= 0n || denominator <= 0n) return null;
  return { numerator, denominator };
}

/**
 * Computes exact floor micro-USD (1 USD = 1_000_000n) from raw token integer units
 * and a positive decimal USD price using pure BigInt rational arithmetic (zero float drift).
 */
export function computeUsdMicrosFromRawTokens(
  rawAmount: bigint,
  priceUsd: number | string,
  tokenDecimals: number
): bigint {
  if (rawAmount < 0n || !Number.isInteger(tokenDecimals) || tokenDecimals < 0) {
    throw new Error('Invalid raw amount or token decimals');
  }
  const frac = parseDecimalToFraction(priceUsd);
  if (!frac) {
    throw new Error('Invalid positive USD price for integer valuation');
  }
  const tokenScale = 10n ** BigInt(tokenDecimals);
  return (rawAmount * frac.numerator * 1_000_000n) / (tokenScale * frac.denominator);
}

export interface VerifiedDepositTranche {
  amountRaw: bigint;
  depositUsdMicros: bigint;
  poolAddress: string;
  stakePda: string;
  lockupSeconds: bigint;
  verificationCommitment: string;
}

export interface ProPositionAccountingResult {
  eligible: boolean;
  remainingQualifyingPrincipalRaw: bigint;
  remainingQualifyingUsdMicros: bigint;
  authoritativeStakedAtSec: bigint;
  authoritativeUnlocksAtSec: bigint;
  reason?: string;
}

/**
 * Pure BigInt Option A position accounting model:
 * - Aggregates only finalized, verified deposit tranches matching the canonical pool & stake PDA.
 * - Top-ups use the live on-chain `last_stake_timestamp` (StakePoint resets it on deposit).
 * - Partial withdrawals apply deterministic pro-rata floor reduction across qualifying principal.
 * - Unverified excess tokens on-chain never inflate qualifying USD value.
 * - Never revalues deposits using current spot price.
 */
export function evaluateProPositionAccounting(params: {
  tranches: VerifiedDepositTranche[];
  expectedPoolAddress: string;
  expectedStakePda: string;
  onChainAmountRaw: bigint;
  onChainLastStakeTimestamp: bigint;
  onChainLockupSeconds: bigint;
  nowSec: bigint;
}): ProPositionAccountingResult {
  const {
    tranches,
    expectedPoolAddress,
    expectedStakePda,
    onChainAmountRaw,
    onChainLastStakeTimestamp,
    onChainLockupSeconds,
    nowSec,
  } = params;

  const empty = (reason: string): ProPositionAccountingResult => ({
    eligible: false,
    remainingQualifyingPrincipalRaw: 0n,
    remainingQualifyingUsdMicros: 0n,
    authoritativeStakedAtSec: onChainLastStakeTimestamp > 0n ? onChainLastStakeTimestamp : 0n,
    authoritativeUnlocksAtSec:
      onChainLastStakeTimestamp > 0n && onChainLockupSeconds > 0n
        ? onChainLastStakeTimestamp + onChainLockupSeconds
        : 0n,
    reason,
  });

  if (onChainLockupSeconds < PRO_STAKE_MIN_LOCK_SECONDS) {
    return empty('On-chain pool lockup duration is below the required 60-day minimum.');
  }
  if (onChainAmountRaw <= 0n) {
    return empty('On-chain stake position balance is zero (withdrawn).');
  }
  if (onChainLastStakeTimestamp <= 0n || onChainLastStakeTimestamp > nowSec + 60n) {
    return empty('On-chain stake timestamp is missing or invalid.');
  }

  const authoritativeUnlocksAtSec = onChainLastStakeTimestamp + onChainLockupSeconds;
  if (authoritativeUnlocksAtSec <= nowSec) {
    return empty('On-chain StakePoint lock duration has expired.');
  }

  const validTranches = tranches.filter(
    (t) =>
      t.poolAddress === expectedPoolAddress &&
      t.stakePda === expectedStakePda &&
      t.verificationCommitment === 'finalized' &&
      t.lockupSeconds >= PRO_STAKE_MIN_LOCK_SECONDS &&
      t.amountRaw > 0n &&
      t.depositUsdMicros > 0n
  );

  if (validTranches.length === 0) {
    return empty('No finalized verified deposit tranches found for this stake position.');
  }

  let totalRecordedPrincipalRaw = 0n;
  let totalRecordedUsdMicros = 0n;
  for (const t of validTranches) {
    totalRecordedPrincipalRaw += t.amountRaw;
    totalRecordedUsdMicros += t.depositUsdMicros;
  }

  if (totalRecordedPrincipalRaw <= 0n || totalRecordedUsdMicros <= 0n) {
    return empty('Recorded qualifying stake principal is zero.');
  }

  let remainingQualifyingPrincipalRaw: bigint;
  let remainingQualifyingUsdMicros: bigint;

  if (onChainAmountRaw >= totalRecordedPrincipalRaw) {
    remainingQualifyingPrincipalRaw = totalRecordedPrincipalRaw;
    remainingQualifyingUsdMicros = totalRecordedUsdMicros;
  } else {
    remainingQualifyingPrincipalRaw = onChainAmountRaw;
    remainingQualifyingUsdMicros =
      (totalRecordedUsdMicros * onChainAmountRaw) / totalRecordedPrincipalRaw;
  }

  const eligible = remainingQualifyingUsdMicros >= PRO_STAKE_MIN_USD_MICROS;
  return {
    eligible,
    remainingQualifyingPrincipalRaw,
    remainingQualifyingUsdMicros,
    authoritativeStakedAtSec: onChainLastStakeTimestamp,
    authoritativeUnlocksAtSec,
    ...(eligible
      ? {}
      : {
          reason:
            'Remaining qualifying deposit value is below the required $100.00 USD threshold.',
        }),
  };
}

export function deriveStakePointProjectPda(
  programId: string,
  tokenMint: string,
  poolId: bigint,
  variant: StakePointVariant = 'v0'
): string {
  const poolIdBuf = Buffer.alloc(8);
  poolIdBuf.writeBigUInt64LE(poolId, 0);
  const seedPrefix = variant === 'v1' ? 'project1' : 'project';
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from(seedPrefix), new PublicKey(tokenMint).toBuffer(), poolIdBuf],
    new PublicKey(programId)
  );
  return pda.toBase58();
}

export function deriveStakePointStakePda(
  programId: string,
  poolAddress: string,
  userWallet: string,
  variant: StakePointVariant = 'v0'
): string {
  if (!isBase58Address(programId) || !isBase58Address(poolAddress) || !isBase58Address(userWallet)) {
    throw new Error('Cannot derive StakePoint Stake PDA from invalid address');
  }
  const seedPrefix = variant === 'v1' ? 'stake1' : 'stake';
  const [pda] = PublicKey.findProgramAddressSync(
    [
      Buffer.from(seedPrefix),
      new PublicKey(poolAddress).toBuffer(),
      new PublicKey(userWallet).toBuffer(),
    ],
    new PublicKey(programId)
  );
  return pda.toBase58();
}

/**
 * Decodes an on-chain StakePoint `Project` (v0) or `Project1` (v1) account.
 * Returns null cleanly if discriminator mismatches or the buffer is malformed/truncated.
 */
export function decodeStakePointProjectAccount(data: Uint8Array): DecodedStakePointProject | null {
  if (!(data instanceof Uint8Array) || data.length < 280) return null;

  let variant: StakePointVariant;
  if (bytesEqual(data, PROJECT_ACCOUNT_DISCRIMINATOR, 0)) {
    variant = 'v0';
  } else if (bytesEqual(data, PROJECT1_ACCOUNT_DISCRIMINATOR, 0)) {
    variant = 'v1';
  } else {
    return null;
  }

  try {
    const r = new BorshCursor(data);
    r.skip(8); // discriminator
    const admin = r.readPubkey();
    const tokenMint = r.readPubkey();
    const poolId = r.readU64();
    const stakingVault = r.readPubkey();
    const rewardVault = r.readPubkey();

    const rewardTokenMint = variant === 'v1' ? r.readPubkey() : null;
    const rewardTokenDecimals = variant === 'v1' ? r.readU8() : null;

    const reflectionVault = r.readOptionPubkey();
    const reflectionToken = r.readOptionPubkey();

    const totalStaked = r.readU64();
    const totalRewardsDeposited = r.readU64();
    const totalRewardsClaimed = variant === 'v1' ? r.readU128() : r.readU64();
    const rateBpsPerYear = r.readU64();
    const rateMode = r.readU8();
    const rewardRatePerSecond = r.readU64();
    const lockupSeconds = r.readU64();
    const poolDurationSeconds = r.readU64();
    const poolStartTime = r.readI64();
    const poolEndTime = r.readI64();
    const lastUpdateTime = r.readI64();

    if (variant === 'v1') {
      r.readU128(); // reward_per_token_stored
    } else {
      r.readU64(); // reward_per_token_stored
    }
    r.readU64(); // reflection_per_token_stored
    r.readI64(); // last_reflection_update_time
    r.readU64(); // last_reflection_balance

    const referrer = r.readOptionPubkey();
    const referrerSplitBps = r.readU64();

    const isPaused = r.readBool();
    const depositPaused = r.readBool();
    const withdrawPaused = r.readBool();
    const claimPaused = r.readBool();
    const isInitialized = r.readBool();
    const enableReflections = r.readBool();

    if (variant === 'v1') {
      r.readU64(); // custom_token_fee_bps
      r.readU64(); // custom_sol_fee
      r.readBool(); // use_custom_fees
    }

    const bump = r.readU8();
    r.readU64(); // total_reflection_debt

    return {
      variant,
      admin,
      tokenMint,
      poolId,
      stakingVault,
      rewardVault,
      rewardTokenMint,
      rewardTokenDecimals,
      reflectionVault,
      reflectionToken,
      totalStaked,
      totalRewardsDeposited,
      totalRewardsClaimed,
      rateBpsPerYear,
      rateMode,
      rewardRatePerSecond,
      lockupSeconds,
      poolDurationSeconds,
      poolStartTime,
      poolEndTime,
      lastUpdateTime,
      referrer,
      referrerSplitBps,
      isPaused,
      depositPaused,
      withdrawPaused,
      claimPaused,
      isInitialized,
      enableReflections,
      bump,
    };
  } catch {
    return null;
  }
}

/**
 * Decodes an on-chain StakePoint `Stake` (v0) or `Stake1` (v1) user position PDA account.
 */
export function decodeStakePointStakeAccount(data: Uint8Array): DecodedStakePointStake | null {
  if (!(data instanceof Uint8Array) || data.length < 185) return null;

  let variant: StakePointVariant;
  if (bytesEqual(data, STAKE_ACCOUNT_DISCRIMINATOR, 0)) {
    variant = 'v0';
  } else if (bytesEqual(data, STAKE1_ACCOUNT_DISCRIMINATOR, 0)) {
    if (data.length < 209) return null;
    variant = 'v1';
  } else {
    return null;
  }

  try {
    const r = new BorshCursor(data);
    r.skip(8); // discriminator
    const user = r.readPubkey();
    const project = r.readPubkey();
    const amount = r.readU64();
    const lastStakeTimestamp = r.readI64();
    const claimTimestamp = variant === 'v1' ? r.readI64() : null;
    const withdrawalWallet = r.readPubkey();

    if (variant === 'v1') {
      r.readU128(); // reward_per_token_paid
      r.readU128(); // rewards_pending
      r.readU128(); // total_rewards_claimed
    } else {
      r.readU64(); // reward_per_token_paid
      r.readU64(); // rewards_pending
      r.readU64(); // total_rewards_claimed
    }

    r.readU64(); // reflection_per_token_paid
    r.readU64(); // reflections_pending
    r.readU64(); // total_reflections_claimed
    r.readU64(); // reflection_debt
    if (variant === 'v0') {
      r.readU64(); // reward_rate_snapshot
    }
    const bump = r.readU8();

    return {
      variant,
      user,
      project,
      amount,
      lastStakeTimestamp,
      claimTimestamp,
      withdrawalWallet,
      bump,
    };
  } catch {
    return null;
  }
}

/**
 * Decodes base58 instruction data for StakePoint `deposit` or `deposit1`.
 * Layout: [discriminator(8)] + [token_mint(32)] + [pool_id(u64 LE, 8)] + [amount(u64 LE, 8)] = 56 bytes.
 */
export function decodeStakePointDepositInstructionData(
  base58Data: string | undefined | null
): DecodedStakePointDepositIx | null {
  if (typeof base58Data !== 'string' || !base58Data.trim()) return null;
  let bytes: Uint8Array;
  try {
    bytes = bs58.decode(base58Data.trim());
  } catch {
    return null;
  }
  if (bytes.length !== 56) return null;

  let variant: StakePointVariant;
  if (bytesEqual(bytes, DEPOSIT_IX_DISCRIMINATOR, 0)) {
    variant = 'v0';
  } else if (bytesEqual(bytes, DEPOSIT1_IX_DISCRIMINATOR, 0)) {
    variant = 'v1';
  } else {
    return null;
  }

  try {
    const r = new BorshCursor(bytes);
    r.skip(8);
    const tokenMint = r.readPubkey();
    const poolId = r.readU64();
    const amount = r.readU64();
    return { variant, tokenMint, poolId, amount };
  } catch {
    return null;
  }
}

// ============================================================================
// Borsh Encoders for Deterministic Verification Tests
// ============================================================================

export function encodeStakePointProjectAccount(params: {
  variant?: StakePointVariant;
  admin: string;
  tokenMint: string;
  poolId: bigint;
  stakingVault: string;
  rewardVault?: string;
  rewardTokenMint?: string;
  rewardTokenDecimals?: number;
  lockupSeconds: bigint;
  poolDurationSeconds?: bigint;
  poolStartTime?: bigint;
  poolEndTime?: bigint;
  totalStaked?: bigint;
  isInitialized?: boolean;
  isPaused?: boolean;
  depositPaused?: boolean;
  bump?: number;
}): Uint8Array {
  const variant = params.variant ?? 'v0';
  const chunks: Buffer[] = [];
  chunks.push(
    Buffer.from(
      variant === 'v1' ? PROJECT1_ACCOUNT_DISCRIMINATOR : PROJECT_ACCOUNT_DISCRIMINATOR
    )
  );
  chunks.push(new PublicKey(params.admin).toBuffer());
  chunks.push(new PublicKey(params.tokenMint).toBuffer());
  const poolIdBuf = Buffer.alloc(8);
  poolIdBuf.writeBigUInt64LE(params.poolId, 0);
  chunks.push(poolIdBuf);
  chunks.push(new PublicKey(params.stakingVault).toBuffer());
  chunks.push(new PublicKey(params.rewardVault ?? params.stakingVault).toBuffer());

  if (variant === 'v1') {
    chunks.push(new PublicKey(params.rewardTokenMint ?? params.tokenMint).toBuffer());
    chunks.push(Buffer.from([params.rewardTokenDecimals ?? 6]));
  }

  chunks.push(Buffer.from([0])); // reflection_vault = None
  chunks.push(Buffer.from([0])); // reflection_token = None

  const pushU64 = (v: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigUInt64LE(v, 0);
    chunks.push(b);
  };
  const pushI64 = (v: bigint) => {
    const b = Buffer.alloc(8);
    b.writeBigInt64LE(v, 0);
    chunks.push(b);
  };
  const pushU128Zero = () => chunks.push(Buffer.alloc(16));

  pushU64(params.totalStaked ?? 0n);
  pushU64(0n); // total_rewards_deposited
  if (variant === 'v1') pushU128Zero();
  else pushU64(0n);
  pushU64(0n); // rate_bps_per_year
  chunks.push(Buffer.from([0])); // rate_mode
  pushU64(0n); // reward_rate_per_second
  pushU64(params.lockupSeconds);
  pushU64(params.poolDurationSeconds ?? params.lockupSeconds);
  pushI64(params.poolStartTime ?? 1_700_000_000n);
  pushI64(params.poolEndTime ?? (1_700_000_000n + params.lockupSeconds));
  pushI64(params.poolStartTime ?? 1_700_000_000n); // last_update_time
  if (variant === 'v1') pushU128Zero();
  else pushU64(0n);
  pushU64(0n); // reflection_per_token_stored
  pushI64(0n); // last_reflection_update_time
  pushU64(0n); // last_reflection_balance
  chunks.push(Buffer.from([0])); // referrer = None
  pushU64(0n); // referrer_split_bps
  chunks.push(Buffer.from([params.isPaused ? 1 : 0]));
  chunks.push(Buffer.from([params.depositPaused ? 1 : 0]));
  chunks.push(Buffer.from([0])); // withdraw_paused
  chunks.push(Buffer.from([0])); // claim_paused
  chunks.push(Buffer.from([params.isInitialized === false ? 0 : 1]));
  chunks.push(Buffer.from([0])); // enable_reflections
  if (variant === 'v1') {
    pushU64(0n); // custom_token_fee_bps
    pushU64(0n); // custom_sol_fee
    chunks.push(Buffer.from([0])); // use_custom_fees
  }
  chunks.push(Buffer.from([params.bump ?? 255]));
  pushU64(0n); // total_reflection_debt

  return new Uint8Array(Buffer.concat(chunks));
}

export function encodeStakePointStakeAccount(params: {
  variant?: StakePointVariant;
  user: string;
  project: string;
  amount: bigint;
  lastStakeTimestamp: bigint;
  claimTimestamp?: bigint;
  withdrawalWallet?: string;
  bump?: number;
}): Uint8Array {
  const variant = params.variant ?? 'v0';
  const chunks: Buffer[] = [];
  chunks.push(
    Buffer.from(
      variant === 'v1' ? STAKE1_ACCOUNT_DISCRIMINATOR : STAKE_ACCOUNT_DISCRIMINATOR
    )
  );
  chunks.push(new PublicKey(params.user).toBuffer());
  chunks.push(new PublicKey(params.project).toBuffer());

  const amtBuf = Buffer.alloc(8);
  amtBuf.writeBigUInt64LE(params.amount, 0);
  chunks.push(amtBuf);

  const tsBuf = Buffer.alloc(8);
  tsBuf.writeBigInt64LE(params.lastStakeTimestamp, 0);
  chunks.push(tsBuf);

  if (variant === 'v1') {
    const claimBuf = Buffer.alloc(8);
    claimBuf.writeBigInt64LE(params.claimTimestamp ?? params.lastStakeTimestamp, 0);
    chunks.push(claimBuf);
  }

  chunks.push(new PublicKey(params.withdrawalWallet ?? params.user).toBuffer());
  if (variant === 'v1') {
    chunks.push(Buffer.alloc(16 * 3 + 8 * 4 + 1));
    chunks[chunks.length - 1][chunks[chunks.length - 1].length - 1] = params.bump ?? 255;
  } else {
    const tail = Buffer.alloc(8 * 8 + 1);
    tail[tail.length - 1] = params.bump ?? 255;
    chunks.push(tail);
  }

  return new Uint8Array(Buffer.concat(chunks));
}

export function encodeStakePointDepositInstructionData(params: {
  variant?: StakePointVariant;
  tokenMint: string;
  poolId: bigint;
  amount: bigint;
}): string {
  const variant = params.variant ?? 'v0';
  const disc = variant === 'v1' ? DEPOSIT1_IX_DISCRIMINATOR : DEPOSIT_IX_DISCRIMINATOR;
  const buf = Buffer.alloc(56);
  Buffer.from(disc).copy(buf, 0);
  new PublicKey(params.tokenMint).toBuffer().copy(buf, 8);
  buf.writeBigUInt64LE(params.poolId, 40);
  buf.writeBigUInt64LE(params.amount, 48);
  return bs58.encode(buf);
}

/**
 * Decodes a Solana BPFLoaderUpgradeable `Program` account (tag = 2 u32 LE + 32-byte ProgramData pubkey).
 */
export function decodeBpfUpgradeableProgramAccount(
  data: Uint8Array
): { programDataAddress: string } | null {
  if (!(data instanceof Uint8Array) || data.length < 36) return null;
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const tag = buf.readUInt32LE(0);
  if (tag !== 2) return null;
  try {
    return { programDataAddress: new PublicKey(buf.subarray(4, 36)).toBase58() };
  } catch {
    return null;
  }
}

/**
 * Decodes a Solana BPFLoaderUpgradeable `ProgramData` account header
 * (tag = 3 u32 LE + u64 LE deploy slot + u8 option flag + optional 32-byte upgrade authority pubkey).
 */
export function decodeBpfUpgradeableProgramDataAccount(
  data: Uint8Array
): { lastDeploySlot: bigint; upgradeAuthority: string | null } | null {
  if (!(data instanceof Uint8Array) || data.length < 13) return null;
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const tag = buf.readUInt32LE(0);
  if (tag !== 3) return null;
  const lastDeploySlot = buf.readBigUInt64LE(4);
  const hasAuth = buf[12];
  if (hasAuth === 0) {
    return { lastDeploySlot, upgradeAuthority: null };
  }
  if (hasAuth === 1) {
    if (data.length < 45) return null;
    try {
      return {
        lastDeploySlot,
        upgradeAuthority: new PublicKey(buf.subarray(13, 45)).toBase58(),
      };
    } catch {
      return null;
    }
  }
  return null;
}

export interface ProgramIntegrityInfo {
  executable: boolean;
  owner: string;
  programDataAddress: string;
  lastDeploySlot: bigint;
  upgradeAuthority: string | null;
}

export type ProgramIntegrityCheckResult =
  | { ok: true }
  | {
      ok: false;
      code:
        | 'not_executable'
        | 'invalid_loader_owner'
        | 'program_data_address_mismatch'
        | 'program_upgraded_unexpectedly'
        | 'program_upgrade_authority_changed';
      error: string;
    };

const BPF_LOADER_UPGRADEABLE_ID = 'BPFLoaderUpgradeab1e11111111111111111111111';

/**
 * Validates that the deployed StakePoint program binary has not been replaced or had its
 * ProgramData address or upgrade authority changed outside expected pinned governance.
 */
export function verifyProgramAuthorityMatch(params: {
  info: ProgramIntegrityInfo;
  expectedProgramDataId?: string | null;
  expectedUpgradeAuthority: string | 'IMMUTABLE' | null;
  expectedDeploySlot: bigint | null;
}): ProgramIntegrityCheckResult {
  const { info, expectedProgramDataId = null, expectedUpgradeAuthority, expectedDeploySlot } = params;
  if (!info.executable) {
    return {
      ok: false,
      code: 'not_executable',
      error: 'StakePoint program account is not executable.',
    };
  }
  if (info.owner !== BPF_LOADER_UPGRADEABLE_ID) {
    return {
      ok: false,
      code: 'invalid_loader_owner',
      error: `StakePoint program owner (${info.owner}) is not BPFLoaderUpgradeable.`,
    };
  }
  if (expectedProgramDataId !== null && info.programDataAddress !== expectedProgramDataId) {
    return {
      ok: false,
      code: 'program_data_address_mismatch',
      error: `StakePoint ProgramData address (${info.programDataAddress}) does not match pinned address (${expectedProgramDataId}).`,
    };
  }
  if (expectedDeploySlot !== null && info.lastDeploySlot !== expectedDeploySlot) {
    return {
      ok: false,
      code: 'program_upgraded_unexpectedly',
      error: `StakePoint program deploy slot (${info.lastDeploySlot.toString()}) does not match pinned slot (${expectedDeploySlot.toString()}).`,
    };
  }
  if (expectedUpgradeAuthority === 'IMMUTABLE') {
    if (info.upgradeAuthority !== null) {
      return {
        ok: false,
        code: 'program_upgrade_authority_changed',
        error: `StakePoint program is still upgradeable by ${info.upgradeAuthority} (expected IMMUTABLE).`,
      };
    }
    return { ok: true };
  }
  if (expectedUpgradeAuthority !== null && info.upgradeAuthority !== expectedUpgradeAuthority) {
    return {
      ok: false,
      code: 'program_upgrade_authority_changed',
      error: `StakePoint program upgrade authority (${info.upgradeAuthority ?? 'null'}) changed from pinned authority (${expectedUpgradeAuthority}).`,
    };
  }
  return { ok: true };
}
