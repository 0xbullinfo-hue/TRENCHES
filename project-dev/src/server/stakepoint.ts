import { Connection, PublicKey } from '@solana/web3.js';
import {
  ExtensionType,
  getExtensionTypes,
  getMint,
  getTransferFeeConfig,
  unpackAccount,
} from '@solana/spl-token';
import { formatUnits } from '@/lib/math/tokenMath';
import { getGenesisMint, SOLANA_RPC, TOKEN_DECIMALS, isBase58Address } from '@/lib/config';
import {
  resolveStakePointConfig,
  STAKEPOINT_MAINNET_PROGRAM_ID,
  type StakePointIntegrationState,
} from '@/lib/stakepoint/config';
import { createStakeIfAbsent, loadDb, StakeRow } from '@/server/db';
import {
  buildDepositValuationEvidence,
  getHistoricalGenesisPrice,
  resolveMaxHistoricalPriceDistanceSec,
  validateHistoricalPriceResult,
  type DepositValuationEvidence,
  type HistoricalPriceResult,
} from '@/server/historical-price';
import {
  canonicalizeSolanaSignature,
  computeUsdMicrosFromRawTokens,
  decodeBpfUpgradeableProgramAccount,
  decodeBpfUpgradeableProgramDataAccount,
  decodeStakePointDepositInstructionData,
  decodeStakePointProjectAccount,
  decodeStakePointStakeAccount,
  DEPOSIT_IX_ACCOUNT_INDEX,
  DEPOSIT_IX_MIN_ACCOUNTS,
  deriveStakePointPlatformPda,
  deriveStakePointProjectPda,
  deriveStakePointStakePda,
  evaluateProPositionAccounting,
  PRO_STAKE_MIN_LOCK_SECONDS,
  PRO_STAKE_MIN_USD_MICROS,
  SYSTEM_PROGRAM_ID_STR,
  TOKEN_2022_PROGRAM_ID_STR,
  verifyProgramAuthorityMatch,
  type ProgramIntegrityInfo,
  type VerifiedDepositTranche,
} from '@/server/stakepoint-idl';
import {
  reconcileToken2022Transfer,
  type OnChainMintValidation,
} from '@/server/token2022-fees';
import { KV_CONFIGURED, kvLock, kvUnlock } from '@/server/kv';

export type { OnChainMintValidation, ProgramIntegrityInfo, DepositValuationEvidence };

export type StakePointIntegrationStatus = StakePointIntegrationState;

export interface StakePointVerificationParams {
  walletAddress: string;
  txSignature: string;
}

export interface StakePointVerificationResult {
  success: boolean;
  status: 'VERIFIED' | 'REJECTED' | 'BLOCKED';
  error?: string;
  stake?: StakeRow;
  details?: {
    txSignature: string;
    walletAddress: string;
    amountTokens: number;
    amountUsd: number;
    depositUsdMicros: string;
    lockDays: number;
    lockupSeconds: string;
    stakedAt: string;
    unlocksAt: string;
    programId: string;
    poolId: string;
    poolAddress: string;
    stakePda: string;
    commitment: 'finalized';
    txSlot: number;
    transferFeeWithheldRaw?: string;
    valuationEvidence?: DepositValuationEvidence;
  };
}

export interface ParsedTxAccountKey {
  pubkey: string | { toBase58(): string };
  signer?: boolean;
  writable?: boolean;
}

export interface OnChainAccountData {
  owner: string;
  data: Uint8Array;
}

export interface ParsedTokenAccountInfo {
  ownerProgram: string;
  mint: string;
  owner: string;
  hasTransferFeeAmountExtension?: boolean;
}

export interface ParsedTxInstruction {
  programId?: string | { toBase58(): string };
  program?: string;
  accounts?: Array<string | { toBase58(): string }>;
  data?: string;
  parsed?: {
    type?: string;
    info?: Record<string, unknown>;
  };
}

export interface ParsedTxTokenBalance {
  accountIndex: number;
  mint?: string;
  owner?: string;
  uiTokenAmount?: {
    amount?: string;
  };
}

export interface MinimalParsedTransaction {
  slot?: number | null;
  blockTime?: number | null;
  transaction: {
    signatures?: string[];
    message: {
      accountKeys: Array<string | ParsedTxAccountKey>;
      instructions?: ParsedTxInstruction[];
    };
  };
  meta: {
    err: unknown;
    preTokenBalances?: ParsedTxTokenBalance[] | null;
    postTokenBalances?: ParsedTxTokenBalance[] | null;
    innerInstructions?: Array<{
      index?: number;
      instructions: ParsedTxInstruction[];
    }> | null;
    loadedAddresses?: {
      writable?: Array<string | { toBase58(): string }>;
      readonly?: Array<string | { toBase58(): string }>;
    };
  } | null;
}

export interface StakePointVerificationDeps {
  fetchTransaction?: (signature: string) => Promise<MinimalParsedTransaction | null>;
  fetchPoolAccountInfo?: (poolAddress: string) => Promise<OnChainAccountData | null>;
  fetchStakeAccountInfo?: (stakePdaAddress: string) => Promise<OnChainAccountData | null>;
  fetchVaultAccountInfo?: (vaultAddress: string) => Promise<ParsedTokenAccountInfo | null>;
  fetchMintAccountInfo?: (mintAddress: string) => Promise<OnChainMintValidation | null>;
  fetchProgramIntegrity?: (programId: string) => Promise<ProgramIntegrityInfo | null>;
  fetchEpochForSlot?: (slot: number) => Promise<bigint | null>;
  getHistoricalPrice?: (depositBlockTimeSec: number) => Promise<HistoricalPriceResult>;
  loadDb?: typeof loadDb;
  createStakeIfAbsent?: typeof createStakeIfAbsent;
  kvLock?: typeof kvLock;
  kvUnlock?: typeof kvUnlock;
  kvConfigured?: boolean;
  env?: NodeJS.ProcessEnv;
  nowMs?: () => number;
  allowTestProgramId?: boolean;
}

export interface LiveStakePointPositionResult {
  status: 'VERIFIED' | 'INELIGIBLE' | 'UNKNOWN';
  eligible: boolean;
  stakedRaw: bigint;
  remainingQualifyingUsdMicros: bigint;
  authoritativeStakedAtIso: string | null;
  authoritativeUnlocksAtIso: string | null;
  lockupSeconds?: string | null;
  daysRemaining: number;
  activeStakeCount: number;
  reason?: string;
}

export function getStakePointIntegrationStatus(
  env: NodeJS.ProcessEnv = process.env
): {
  status: StakePointIntegrationStatus;
  configured: boolean;
  programId: string | null;
  poolId: string | null;
  vaultAddress: string | null;
  programConfigured: boolean;
  poolConfigured: boolean;
  message: string;
} {
  return resolveStakePointConfig(env);
}

function keyToBase58(k: string | { toBase58(): string } | undefined | null): string {
  if (!k) return '';
  return typeof k === 'string' ? k : k.toBase58();
}

function parseSplTransferAmount(ix: ParsedTxInstruction): string | null {
  const parsedType = ix.parsed?.type;
  if (
    parsedType !== 'transfer' &&
    parsedType !== 'transferChecked' &&
    parsedType !== 'transferCheckedWithFee'
  ) {
    return null;
  }
  const info = ix.parsed?.info;
  if (!info) return null;
  const tokenAmount = info.tokenAmount as { amount?: unknown } | undefined;
  const raw = tokenAmount?.amount ?? info.amount;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return raw;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && Number.isInteger(raw)) {
    return String(raw);
  }
  return null;
}

function parseSplTransferFee(ix: ParsedTxInstruction): bigint | undefined {
  if (ix.parsed?.type !== 'transferCheckedWithFee') return undefined;
  const info = ix.parsed?.info;
  if (!info) return undefined;
  const feeObj = info.feeAmount as { amount?: unknown } | undefined;
  const raw = feeObj?.amount ?? info.fee;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) return BigInt(raw);
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && Number.isInteger(raw)) {
    return BigInt(raw);
  }
  return undefined;
}

async function fetchProgramIntegrityLive(
  rpcUrl: string,
  programId: string
): Promise<ProgramIntegrityInfo | null> {
  const conn = makeFinalizedConnection(rpcUrl);
  const progInfo = await conn.getAccountInfo(new PublicKey(programId), 'finalized');
  if (!progInfo) return null;
  const decodedProg = decodeBpfUpgradeableProgramAccount(new Uint8Array(progInfo.data));
  if (!decodedProg) {
    return {
      executable: progInfo.executable,
      owner: progInfo.owner.toBase58(),
      programDataAddress: '',
      lastDeploySlot: 0n,
      upgradeAuthority: null,
    };
  }
  const pdInfo = await conn.getAccountInfo(
    new PublicKey(decodedProg.programDataAddress),
    'finalized'
  );
  if (!pdInfo) return null;
  const decodedPd = decodeBpfUpgradeableProgramDataAccount(new Uint8Array(pdInfo.data));
  if (!decodedPd) return null;
  return {
    executable: progInfo.executable,
    owner: progInfo.owner.toBase58(),
    programDataAddress: decodedProg.programDataAddress,
    lastDeploySlot: decodedPd.lastDeploySlot,
    upgradeAuthority: decodedPd.upgradeAuthority,
  };
}

function makeFinalizedConnection(rpcUrl: string): Connection {
  return new Connection(rpcUrl, {
    commitment: 'finalized',
    fetch: (input, init) => globalThis.fetch(input as RequestInfo, init),
  });
}

function isTestProgramOverrideAllowed(
  env: NodeJS.ProcessEnv,
  depsAllowFlag?: boolean
): boolean {
  if (depsAllowFlag === true) return true;
  return env.NODE_ENV !== 'production' && env.STAKEPOINT_ALLOW_TEST_PROGRAM_ID === 'true';
}

function resolveRuntimeStakePointConfig(
  env: NodeJS.ProcessEnv,
  allowTestProgramId: boolean
) {
  const effectiveEnv =
    allowTestProgramId && !env.STAKEPOINT_ALLOW_TEST_PROGRAM_ID
      ? { ...env, STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true', NODE_ENV: env.NODE_ENV || 'test' }
      : env;
  return resolveStakePointConfig(effectiveEnv);
}

function toVerifiedTranche(row: StakeRow): VerifiedDepositTranche | null {
  if (row.status !== 'active') return null;
  if (row.staking_provider !== 'stakepoint') return null;
  if (row.verification_commitment !== 'finalized') return null;
  if (!row.pool_address || !row.stake_pda || !row.lockup_seconds || !row.deposit_usd_micros) {
    return null;
  }
  try {
    const amountRaw = BigInt(row.amount_raw);
    const lockupSeconds = BigInt(row.lockup_seconds);
    const depositUsdMicros = BigInt(row.deposit_usd_micros);
    if (amountRaw <= 0n || lockupSeconds <= 0n || depositUsdMicros <= 0n) return null;
    return {
      amountRaw,
      depositUsdMicros,
      poolAddress: row.pool_address,
      stakePda: row.stake_pda,
      lockupSeconds,
      verificationCommitment: row.verification_commitment,
    };
  } catch {
    return null;
  }
}

/**
 * Authoritative on-chain StakePoint verification (Option A — Immediate PRO Access).
 *
 * Enforces:
 * - Strictly canonical 64-byte base58 signature; zero client-supplied lock/pool/amount/expiry.
 * - Solana `finalized` commitment for transaction, Project PDA, Vault, Mint, and Stake PDA.
 * - Canonical `Project`/`Project1` PDA derivation, initialized/unpaused/active lifecycle, `lockup_seconds >= 60d`.
 * - Exact 12-account positional Anchor instruction decoding + matching `innerInstructions[ixIdx]` CPI transfers.
 * - Exact Token-2022 transfer fee reconciliation and safe closed-ATA verification.
 * - Deposit-time historical USD valuation (pure BigInt micro-USD, never spot revaluation of old deposits).
 * - Live on-chain `Stake`/`Stake1` PDA reconciliation including top-up `last_stake_timestamp` resets.
 */
export async function verifyAndRecordStakePointPosition(
  params: StakePointVerificationParams,
  deps: StakePointVerificationDeps = {}
): Promise<StakePointVerificationResult> {
  const { walletAddress } = params;
  const readDb = deps.loadDb ?? loadDb;
  const insertStakeIfAbsent = deps.createStakeIfAbsent ?? createStakeIfAbsent;
  const acquireLock = deps.kvLock ?? kvLock;
  const releaseLock = deps.kvUnlock ?? kvUnlock;
  const useKvLock = deps.kvConfigured ?? KV_CONFIGURED;
  const env = deps.env ?? process.env;
  const currentNowMs = (deps.nowMs ?? Date.now)();
  const currentNowSec = Math.floor(currentNowMs / 1000);
  const allowTestProg = isTestProgramOverrideAllowed(env, deps.allowTestProgramId);

  // 1. SP-01 / SP-09: Strict canonical 64-byte base58 transaction signature validation BEFORE any DB/RPC call
  const txSignature = canonicalizeSolanaSignature(params.txSignature);
  if (!txSignature) {
    return {
      success: false,
      status: 'REJECTED',
      error: 'Invalid Solana transaction signature format (must be canonical 64-byte base58).',
    };
  }

  // 2. Enforce server-side StakePoint configuration (program ID pinned to mainnet unless explicit test override)
  const integration = resolveRuntimeStakePointConfig(env, allowTestProg);
  if (integration.status !== 'ACTIVE' || !integration.programId || !integration.poolId) {
    return {
      success: false,
      status: 'BLOCKED',
      error: `StakePoint on-chain verification is BLOCKED: ${integration.message}`,
    };
  }

  if (!allowTestProg && integration.programId !== STAKEPOINT_MAINNET_PROGRAM_ID) {
    return {
      success: false,
      status: 'BLOCKED',
      error:
        'StakePoint on-chain verification is BLOCKED: configured program ID does not match verified mainnet program.',
    };
  }

  if (
    !walletAddress ||
    !isBase58Address(walletAddress) ||
    walletAddress === integration.poolId ||
    walletAddress === integration.programId
  ) {
    return {
      success: false,
      status: 'REJECTED',
      error: 'Invalid authenticated Solana wallet address.',
    };
  }

  // 3. Replay prevention across all accounts before network/RPC calls
  const db = await readDb();
  const existing = (db.stakes || []).find((s) => s.tx_signature === txSignature);
  if (existing) {
    return {
      success: false,
      status: 'REJECTED',
      error: 'This transaction signature has already been registered for a staking position.',
    };
  }

  const configuredProgramId = integration.programId;
  const configuredPoolId = integration.poolId;
  const configuredVaultAddress = integration.vaultAddress;
  const expectedPlatformPda = deriveStakePointPlatformPda(configuredProgramId);

  const lockKey = `stakepoint:tx:${txSignature}`;
  let lockHeld = false;

  const rpcUrl = env.SOLANA_RPC || SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
  const hasMockedRpc = Boolean(
    deps.fetchTransaction ||
      deps.fetchPoolAccountInfo ||
      deps.fetchStakeAccountInfo ||
      deps.fetchVaultAccountInfo ||
      deps.fetchMintAccountInfo ||
      deps.fetchProgramIntegrity
  );

  const fetchAccountLive = async (address: string): Promise<OnChainAccountData | null> => {
    const conn = makeFinalizedConnection(rpcUrl);
    const info = await conn.getAccountInfo(new PublicKey(address), 'finalized');
    return info ? { owner: info.owner.toBase58(), data: new Uint8Array(info.data) } : null;
  };

  const fetchTx: (sig: string) => Promise<MinimalParsedTransaction | null> =
    deps.fetchTransaction ??
    (hasMockedRpc
      ? async () => null
      : async (sig: string) => {
          const conn = makeFinalizedConnection(rpcUrl);
          return (await conn.getParsedTransaction(sig, {
            maxSupportedTransactionVersion: 0,
            commitment: 'finalized',
          })) as unknown as MinimalParsedTransaction | null;
        });

  const fetchPoolAcc = deps.fetchPoolAccountInfo ?? (hasMockedRpc ? async () => null : fetchAccountLive);
  const fetchStakeAcc = deps.fetchStakeAccountInfo ?? (hasMockedRpc ? async () => null : fetchAccountLive);

  const fetchProgIntegrity: (progId: string) => Promise<ProgramIntegrityInfo | null> =
    deps.fetchProgramIntegrity ??
    (hasMockedRpc
      ? async () => null
      : (progId: string) => fetchProgramIntegrityLive(rpcUrl, progId));

  const fetchEpochForSlot: (slot: number) => Promise<bigint | null> =
    deps.fetchEpochForSlot ??
    (hasMockedRpc
      ? async () => null
      : async (slot: number) => {
          const conn = makeFinalizedConnection(rpcUrl);
          const schedule = await conn.getEpochSchedule();
          return BigInt(schedule.getEpoch(slot));
        });

  const fetchVaultAcc: (vaultAddress: string) => Promise<ParsedTokenAccountInfo | null> =
    deps.fetchVaultAccountInfo ??
    (hasMockedRpc
      ? async () => null
      : async (vaultAddress: string) => {
          const conn = makeFinalizedConnection(rpcUrl);
          const info = await conn.getAccountInfo(new PublicKey(vaultAddress), 'finalized');
          if (!info) return null;
          const ownerProgram = info.owner.toBase58();
          if (ownerProgram !== TOKEN_2022_PROGRAM_ID_STR) {
            return { ownerProgram, mint: '', owner: '', hasTransferFeeAmountExtension: false };
          }
          const unpacked = unpackAccount(
            new PublicKey(vaultAddress),
            info,
            new PublicKey(TOKEN_2022_PROGRAM_ID_STR)
          );
          const extTypes = getExtensionTypes(unpacked.tlvData);
          return {
            ownerProgram,
            mint: unpacked.mint.toBase58(),
            owner: unpacked.owner.toBase58(),
            hasTransferFeeAmountExtension: extTypes.includes(ExtensionType.TransferFeeAmount),
          };
        });

  const fetchMintAcc: (mintAddress: string) => Promise<OnChainMintValidation | null> =
    deps.fetchMintAccountInfo ??
    (hasMockedRpc
      ? async () => null
      : async (mintAddress: string) => {
          const conn = makeFinalizedConnection(rpcUrl);
          const info = await conn.getAccountInfo(new PublicKey(mintAddress), 'finalized');
          if (!info) return null;
          const ownerProgram = info.owner.toBase58();
          if (ownerProgram !== TOKEN_2022_PROGRAM_ID_STR) {
            return {
              ownerProgram,
              decimals: -1,
              extensionTypes: [],
              hasTransferFeeExtension: false,
              transferFeeConfig: null,
            };
          }
          const mintObj = await getMint(
            conn,
            new PublicKey(mintAddress),
            'finalized',
            new PublicKey(TOKEN_2022_PROGRAM_ID_STR)
          );
          const extensionTypes = getExtensionTypes(mintObj.tlvData);
          const hasTransferFeeExtension = extensionTypes.includes(ExtensionType.TransferFeeConfig);
          const tf = hasTransferFeeExtension ? getTransferFeeConfig(mintObj) : null;
          return {
            ownerProgram,
            decimals: mintObj.decimals,
            extensionTypes,
            hasTransferFeeExtension,
            transferFeeConfig: tf
              ? {
                  transferFeeConfigAuthority: tf.transferFeeConfigAuthority?.toBase58() ?? null,
                  withdrawWithheldAuthority: tf.withdrawWithheldAuthority?.toBase58() ?? null,
                  withheldAmount: tf.withheldAmount,
                  olderTransferFee: {
                    epoch: tf.olderTransferFee.epoch,
                    maximumFee: tf.olderTransferFee.maximumFee,
                    transferFeeBasisPoints: tf.olderTransferFee.transferFeeBasisPoints,
                  },
                  newerTransferFee: {
                    epoch: tf.newerTransferFee.epoch,
                    maximumFee: tf.newerTransferFee.maximumFee,
                    transferFeeBasisPoints: tf.newerTransferFee.transferFeeBasisPoints,
                  },
                }
              : null,
          };
        });

  const resolveHistPrice =
    deps.getHistoricalPrice ??
    ((blockTimeSec: number) =>
      getHistoricalGenesisPrice(blockTimeSec, {
        nowSec: () => Math.floor((deps.nowMs ?? Date.now)() / 1000),
        env,
      }));

  try {
    if (useKvLock) {
      lockHeld = await acquireLock(lockKey, walletAddress, 120);
      if (!lockHeld) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'This transaction is currently being processed by another request.',
        };
      }
    }

    // 4a-0. Priority 5: Verify deployed StakePoint program binary & upgrade authority
    if (
      integration.expectedProgramDataId !== null ||
      integration.expectedUpgradeAuthority !== null ||
      integration.expectedDeploySlot !== null ||
      deps.fetchProgramIntegrity
    ) {
      const progIntegrity = await fetchProgIntegrity(configuredProgramId);
      if (!progIntegrity) {
        return {
          success: false,
          status: 'REJECTED',
          error: `StakePoint program integrity metadata (${configuredProgramId}) could not be verified at finalized commitment.`,
        };
      }
      const progCheck = verifyProgramAuthorityMatch({
        info: progIntegrity,
        expectedProgramDataId: integration.expectedProgramDataId,
        expectedUpgradeAuthority: integration.expectedUpgradeAuthority,
        expectedDeploySlot: integration.expectedDeploySlot,
      });
      if (!progCheck.ok) {
        return {
          success: false,
          status: 'REJECTED',
          error: progCheck.error,
        };
      }
    }

    // 4a. SP-04: Fetch & validate canonical Project / Project1 PDA at finalized commitment
    const poolAccount = await fetchPoolAcc(configuredPoolId);
    if (!poolAccount) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint pool account (${configuredPoolId}) could not be loaded at finalized commitment.`,
      };
    }

    if (poolAccount.owner !== configuredProgramId) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint pool (${configuredPoolId}) is not owned on-chain by program (${configuredProgramId}).`,
      };
    }

    const decodedPool = decodeStakePointProjectAccount(poolAccount.data);
    if (!decodedPool) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint pool account (${configuredPoolId}) has invalid or unrecognized Anchor layout.`,
      };
    }

    if (!decodedPool.isInitialized) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint pool (${configuredPoolId}) is not initialized on-chain.`,
      };
    }

    if (decodedPool.isPaused) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint pool (${configuredPoolId}) is paused on-chain.`,
      };
    }

    if (decodedPool.depositPaused) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Deposits are paused on StakePoint pool (${configuredPoolId}).`,
      };
    }

    const genesisMint = getGenesisMint();
    if (!isBase58Address(genesisMint)) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Access token contract address is not yet configured. Token details will be announced after contract deployment.',
      };
    }

    if (decodedPool.tokenMint !== genesisMint) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint pool mint (${decodedPool.tokenMint}) does not match configured access token (${genesisMint}).`,
      };
    }

    // Verify canonical Project PDA derivation matches configuredPoolId
    const canonicalProjectPda = deriveStakePointProjectPda(
      configuredProgramId,
      decodedPool.tokenMint,
      decodedPool.poolId,
      decodedPool.variant
    );
    if (canonicalProjectPda !== configuredPoolId) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured pool address (${configuredPoolId}) does not match canonical Project PDA (${canonicalProjectPda}).`,
      };
    }

    if (configuredVaultAddress !== null && decodedPool.stakingVault !== configuredVaultAddress) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Configured StakePoint vault (${configuredVaultAddress}) does not match pool staking vault (${decodedPool.stakingVault}).`,
      };
    }

    if (
      integration.expectedPoolAdmin !== null &&
      decodedPool.admin !== integration.expectedPoolAdmin
    ) {
      return {
        success: false,
        status: 'REJECTED',
        error: `StakePoint pool admin (${decodedPool.admin}) does not match pinned pool admin (${integration.expectedPoolAdmin}).`,
      };
    }

    if (decodedPool.lockupSeconds < PRO_STAKE_MIN_LOCK_SECONDS) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain pool lockup duration (${decodedPool.lockupSeconds.toString()}s) is below the required 60-day minimum (${PRO_STAKE_MIN_LOCK_SECONDS.toString()}s).`,
      };
    }

    if (decodedPool.lockupSeconds > BigInt(Number.MAX_SAFE_INTEGER)) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'On-chain pool lockup duration exceeds safe range.',
      };
    }

    // Verify staking_vault account on-chain (mint === configured access token, owner === Project PDA, Token-2022 program)
    const expectedVault = decodedPool.stakingVault;
    const vaultInfo = await fetchVaultAcc(expectedVault);
    if (!vaultInfo) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Pool staking vault account (${expectedVault}) could not be verified at finalized commitment.`,
      };
    }
    if (vaultInfo.ownerProgram !== TOKEN_2022_PROGRAM_ID_STR) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Pool staking vault (${expectedVault}) is not owned by the Token-2022 program.`,
      };
    }
    if (vaultInfo.mint !== genesisMint || vaultInfo.owner !== configuredPoolId) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Pool staking vault (${expectedVault}) mint/owner does not match configured access token and Project PDA (${configuredPoolId}).`,
      };
    }

    // SP-09: Verify configured access token mint extensions and transfer-fee configuration at finalized commitment
    const mintInfo = await fetchMintAcc(genesisMint);
    if (!mintInfo) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Access token mint could not be verified at finalized commitment.',
      };
    }
    if (mintInfo.ownerProgram !== TOKEN_2022_PROGRAM_ID_STR || mintInfo.decimals !== TOKEN_DECIMALS) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Access token mint program/decimals mismatch (expected Token-2022 with ${TOKEN_DECIMALS} decimals).`,
      };
    }
    if (!Array.isArray(mintInfo.extensionTypes)) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Access token Token-2022 mint extensionTypes metadata is missing.',
      };
    }
    const extListsTransferFee = mintInfo.extensionTypes.includes(ExtensionType.TransferFeeConfig);
    if (
      extListsTransferFee !== mintInfo.hasTransferFeeExtension ||
      mintInfo.hasTransferFeeExtension !== (mintInfo.transferFeeConfig !== null)
    ) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Access token Token-2022 mint extension mismatch between extensionTypes and TransferFeeConfig.',
      };
    }

    const expectedStakePda = deriveStakePointStakePda(
      configuredProgramId,
      configuredPoolId,
      walletAddress,
      decodedPool.variant
    );

    // 4b. SP-06: Fetch finalized transaction and verify success, signature, slot, and blockTime
    const tx = await fetchTx(txSignature);
    if (!tx || !tx.meta || tx.meta.err) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Finalized transaction not found or failed on Solana blockchain.',
      };
    }

    if (Array.isArray(tx.transaction?.signatures) && tx.transaction.signatures.length > 0) {
      if (tx.transaction.signatures[0] !== txSignature) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'Returned transaction signature does not match requested signature.',
        };
      }
    }

    if (typeof tx.slot !== 'number' || !Number.isInteger(tx.slot) || tx.slot <= 0) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Finalized transaction slot is missing or invalid.',
      };
    }

    if (
      typeof tx.blockTime !== 'number' ||
      !Number.isInteger(tx.blockTime) ||
      tx.blockTime <= 0 ||
      tx.blockTime > currentNowSec + 60
    ) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Transaction block timestamp is missing or invalid for StakePoint verification.',
      };
    }

    const txBlockTimeBig = BigInt(tx.blockTime);

    // SP-04: Validate pool lifecycle against transaction blockTime
    if (decodedPool.poolStartTime > 0n && txBlockTimeBig < decodedPool.poolStartTime) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Transaction occurred before StakePoint pool start time.',
      };
    }
    if (decodedPool.poolEndTime > 0n && txBlockTimeBig >= decodedPool.poolEndTime) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'StakePoint pool had already ended at the transaction timestamp.',
      };
    }

    // 5. Verify primary signer matches authenticated wallet
    const rawAccountKeys = tx.transaction?.message?.accountKeys || [];
    const staticKeys = rawAccountKeys.map((k) =>
      typeof k === 'string' ? k : keyToBase58(k.pubkey)
    );
    const loadedWritable = (tx.meta.loadedAddresses?.writable || []).map(keyToBase58);
    const loadedReadonly = (tx.meta.loadedAddresses?.readonly || []).map(keyToBase58);
    const accountKeys = [...staticKeys, ...loadedWritable, ...loadedReadonly];

    const firstKeyEntry = rawAccountKeys[0];
    const primarySigner = staticKeys[0];
    const primaryIsSigner =
      typeof firstKeyEntry === 'string'
        ? Boolean(primarySigner)
        : firstKeyEntry?.signer !== false;

    const walletIsSigner = rawAccountKeys.some((k, idx) =>
      typeof k === 'string'
        ? idx === 0 && k === walletAddress
        : keyToBase58(k.pubkey) === walletAddress && k.signer === true
    );

    if (!primarySigner || primarySigner !== walletAddress || !primaryIsSigner || !walletIsSigner) {
      return {
        success: false,
        status: 'REJECTED',
        error: `Transaction signer (${primarySigner || 'unknown'}) does not match authenticated wallet (${walletAddress}).`,
      };
    }

    // 6. SP-02: STRICT POSITIONAL 12-ACCOUNT ANCHOR INSTRUCTION + MATCHING INNER CPI GROUP VALIDATION
    const topInstructions = Array.isArray(tx.transaction?.message?.instructions)
      ? tx.transaction.message.instructions
      : [];
    const innerGroups = Array.isArray(tx.meta.innerInstructions)
      ? tx.meta.innerInstructions
      : [];

    let matchedDeposit: {
      ixIndex: number;
      decodedAmountRaw: bigint;
      userTokenAccount: string;
      feeCollectorTokenAccount: string;
      vaultTransferRaw: bigint;
      feeTransferRaw: bigint;
      parsedVaultWithheldFee?: bigint;
    } | null = null;

    for (let ixIdx = 0; ixIdx < topInstructions.length; ixIdx++) {
      const ix = topInstructions[ixIdx];
      if (keyToBase58(ix.programId) !== configuredProgramId) continue;

      const decodedIx = decodeStakePointDepositInstructionData(ix.data);
      if (!decodedIx) continue;
      if (decodedIx.variant !== decodedPool.variant) continue;
      if (decodedIx.tokenMint !== genesisMint) continue;
      if (decodedIx.poolId !== decodedPool.poolId) continue;
      if (decodedIx.amount <= 0n) continue;

      if (!Array.isArray(ix.accounts) || ix.accounts.length !== DEPOSIT_IX_MIN_ACCOUNTS) {
        continue;
      }

      const accts = ix.accounts.map(keyToBase58);
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.PLATFORM] !== expectedPlatformPda) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.PROJECT] !== configuredPoolId) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.STAKE] !== expectedStakePda) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.STAKING_VAULT] !== expectedVault) continue;
      const userTokenAccount = accts[DEPOSIT_IX_ACCOUNT_INDEX.USER_TOKEN_ACCOUNT];
      const feeCollectorTokenAccount = accts[DEPOSIT_IX_ACCOUNT_INDEX.FEE_COLLECTOR_TOKEN_ACCOUNT];
      if (!isBase58Address(userTokenAccount) || !isBase58Address(feeCollectorTokenAccount)) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.TOKEN_MINT] !== genesisMint) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.USER] !== walletAddress) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.TOKEN_PROGRAM] !== TOKEN_2022_PROGRAM_ID_STR) continue;
      if (accts[DEPOSIT_IX_ACCOUNT_INDEX.SYSTEM_PROGRAM] !== SYSTEM_PROGRAM_ID_STR) continue;

      // Locate matching innerInstructions group bound strictly to this parent instruction index
      const innerGroup = innerGroups.find((g) => g && g.index === ixIdx);
      if (!innerGroup || !Array.isArray(innerGroup.instructions)) continue;

      let vaultTransferRaw = 0n;
      let feeTransferRaw = 0n;
      let parsedVaultWithheldFee: bigint | undefined;
      let unexpectedTransfer = false;

      for (const innerIx of innerGroup.instructions) {
        const amtStr = parseSplTransferAmount(innerIx);
        if (amtStr === null) continue;
        const innerProg = keyToBase58(innerIx.programId);
        if (innerProg !== TOKEN_2022_PROGRAM_ID_STR) {
          unexpectedTransfer = true;
          break;
        }
        const info = innerIx.parsed?.info;
        const source = typeof info?.source === 'string' ? info.source : '';
        const dest = typeof info?.destination === 'string' ? info.destination : '';
        const authority = typeof info?.authority === 'string' ? info.authority : '';
        const mint = typeof info?.mint === 'string' ? info.mint : null;

        if (mint && mint !== genesisMint) {
          unexpectedTransfer = true;
          break;
        }
        if (source !== userTokenAccount || authority !== walletAddress) {
          unexpectedTransfer = true;
          break;
        }

        const amt = BigInt(amtStr);
        if (amt <= 0n) continue;
        const parsedFee = parseSplTransferFee(innerIx);

        if (dest === expectedVault) {
          vaultTransferRaw += amt;
          if (parsedFee !== undefined) {
            parsedVaultWithheldFee = (parsedVaultWithheldFee ?? 0n) + parsedFee;
          }
        } else if (dest === feeCollectorTokenAccount && dest !== expectedVault) {
          feeTransferRaw += amt;
        } else {
          unexpectedTransfer = true;
          break;
        }
      }

      if (unexpectedTransfer) continue;
      // Exact CPI amount reconciliation: net vault transfer + platform fee transfer === decoded deposit amount
      if (vaultTransferRaw <= 0n || vaultTransferRaw + feeTransferRaw !== decodedIx.amount) {
        continue;
      }

      if (matchedDeposit !== null) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'Multiple StakePoint deposit instructions in a single transaction are not supported.',
        };
      }

      matchedDeposit = {
        ixIndex: ixIdx,
        decodedAmountRaw: decodedIx.amount,
        userTokenAccount,
        feeCollectorTokenAccount,
        vaultTransferRaw,
        feeTransferRaw,
        parsedVaultWithheldFee,
      };
    }

    if (!matchedDeposit) {
      return {
        success: false,
        status: 'REJECTED',
        error:
          'No valid StakePoint deposit instruction matching exact 12-account IDL layout and bound inner CPI transfers was found.',
      };
    }

    // 7. Token balance delta reconciliation (with safe SP-09 closed-ATA handling)
    const preBalances = tx.meta.preTokenBalances || [];
    const postBalances = tx.meta.postTokenBalances || [];
    const sourceAcctIndex = accountKeys.indexOf(matchedDeposit.userTokenAccount);
    const vaultAcctIndex = accountKeys.indexOf(expectedVault);

    if (sourceAcctIndex === -1 || vaultAcctIndex === -1) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Source token account or staking vault missing from transaction account keys.',
      };
    }

    const preSource = preBalances.find(
      (b) =>
        b.accountIndex === sourceAcctIndex &&
        b.mint === genesisMint &&
        b.owner === walletAddress
    );
    if (!preSource?.uiTokenAmount?.amount || !/^\d+$/.test(preSource.uiTokenAmount.amount)) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'Transaction does not include a valid pre-transaction balance for the user source token account.',
      };
    }
    const preSourceRaw = BigInt(preSource.uiTokenAmount.amount);

    const postSource = postBalances.find(
      (b) => b.accountIndex === sourceAcctIndex && b.mint === genesisMint
    );

    let postSourceRaw: bigint;
    if (postSource) {
      if (
        postSource.owner !== walletAddress ||
        !postSource.uiTokenAmount?.amount ||
        !/^\d+$/.test(postSource.uiTokenAmount.amount)
      ) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'Invalid post-transaction balance entry for user source token account.',
        };
      }
      postSourceRaw = BigInt(postSource.uiTokenAmount.amount);
    } else {
      // SP-09: Only allow missing post ATA if the entire balance was transferred out AND a verified closeAccount ran on that ATA
      const hasVerifiedClose = topInstructions.some(
        (ix) =>
          keyToBase58(ix.programId) === TOKEN_2022_PROGRAM_ID_STR &&
          ix.parsed?.type === 'closeAccount' &&
          ix.parsed?.info?.account === matchedDeposit!.userTokenAccount &&
          ix.parsed?.info?.owner === walletAddress
      );
      if (!hasVerifiedClose || preSourceRaw !== matchedDeposit.decodedAmountRaw) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'Source token account disappeared without a verified full-balance closeAccount.',
        };
      }
      postSourceRaw = 0n;
    }

    const senderSentRaw = preSourceRaw - postSourceRaw;
    if (senderSentRaw < matchedDeposit.decodedAmountRaw) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'User outgoing token delta is smaller than the decoded deposit amount.',
      };
    }

    const preVault = preBalances.find(
      (b) => b.accountIndex === vaultAcctIndex && b.mint === genesisMint
    );
    const postVault = postBalances.find(
      (b) =>
        b.accountIndex === vaultAcctIndex &&
        b.mint === genesisMint &&
        b.owner === configuredPoolId
    );
    if (!postVault?.uiTokenAmount?.amount || !/^\d+$/.test(postVault.uiTokenAmount.amount)) {
      return {
        success: false,
        status: 'REJECTED',
        error: `No finalized post-transaction balance found for pool staking vault (${expectedVault}).`,
      };
    }
    const preVaultRaw =
      preVault?.uiTokenAmount?.amount && /^\d+$/.test(preVault.uiTokenAmount.amount)
        ? BigInt(preVault.uiTokenAmount.amount)
        : 0n;
    const postVaultRaw = BigInt(postVault.uiTokenAmount.amount);
    const linkedVaultReceivedRaw = postVaultRaw - preVaultRaw;

    // Priority 3: Exact Token-2022 transfer fee & vault extension reconciliation
    const txEpoch = mintInfo.hasTransferFeeExtension ? await fetchEpochForSlot(tx.slot) : null;
    const feeCheck = reconcileToken2022Transfer({
      grossAmount: matchedDeposit.vaultTransferRaw,
      txEpoch,
      mintValidation: mintInfo,
      vaultHasTransferFeeAmountExtension: vaultInfo.hasTransferFeeAmountExtension,
      actualVaultDelta: linkedVaultReceivedRaw,
      parsedWithheldFee: matchedDeposit.parsedVaultWithheldFee,
    });
    if (!feeCheck.ok) {
      return {
        success: false,
        status: 'REJECTED',
        error: feeCheck.error,
      };
    }
    const transferFeeWithheldRaw = feeCheck.expectedWithheldFee;

    // 8. Reconcile authoritative live Stake / Stake1 PDA at finalized commitment
    const stakeAccount = await fetchStakeAcc(expectedStakePda);
    if (!stakeAccount) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain StakePoint position account (${expectedStakePda}) could not be found.`,
      };
    }

    if (stakeAccount.owner !== configuredProgramId) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain StakePoint position (${expectedStakePda}) is not owned by program (${configuredProgramId}).`,
      };
    }

    const decodedStake = decodeStakePointStakeAccount(stakeAccount.data);
    if (!decodedStake || decodedStake.variant !== decodedPool.variant) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain StakePoint position (${expectedStakePda}) has invalid or mismatched Anchor layout.`,
      };
    }

    if (decodedStake.user !== walletAddress) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain StakePoint position owner (${decodedStake.user}) does not match authenticated wallet (${walletAddress}).`,
      };
    }

    if (decodedStake.project !== configuredPoolId) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain StakePoint position pool (${decodedStake.project}) does not match configured pool (${configuredPoolId}).`,
      };
    }

    if (decodedStake.withdrawalWallet !== walletAddress) {
      return {
        success: false,
        status: 'REJECTED',
        error: `On-chain StakePoint withdrawal wallet (${decodedStake.withdrawalWallet}) does not match authenticated wallet (${walletAddress}).`,
      };
    }

    if (decodedStake.amount <= 0n || decodedStake.amount < linkedVaultReceivedRaw) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'On-chain StakePoint position balance does not cover the deposited amount (position may have been withdrawn).',
      };
    }

    // Collect prior finalized verified tranches in this canonical pool/PDA for top-up semantics
    const priorTranchesRaw = (db.stakes || []).filter(
      (s) =>
        s.wallet_address === walletAddress &&
        s.status === 'active' &&
        s.staking_provider === 'stakepoint' &&
        s.verification_commitment === 'finalized' &&
        s.pool_address === configuredPoolId &&
        s.stake_pda === expectedStakePda
    );
    const existingTranches: VerifiedDepositTranche[] = (db.stakes || [])
      .filter((s) => s.wallet_address === walletAddress)
      .map(toVerifiedTranche)
      .filter((t): t is VerifiedDepositTranche => t !== null);

    // Priority 4: Authoritative top-up & lock semantics.
    // Never invent tranche-level locks or use `Date.now() + lockupSeconds`.
    if (
      decodedStake.lastStakeTimestamp <= 0n ||
      decodedStake.lastStakeTimestamp > BigInt(currentNowSec) + 60n
    ) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'On-chain StakePoint lastStakeTimestamp is missing or in the future.',
      };
    }

    const authoritativeStakedAtSec = decodedStake.lastStakeTimestamp;
    const authoritativeUnlocksAtSec = authoritativeStakedAtSec + decodedPool.lockupSeconds;
    if (authoritativeUnlocksAtSec <= BigInt(currentNowSec)) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'This on-chain StakePoint lock has already expired.',
      };
    }

    if (existingTranches.length === 0) {
      // Initial deposit: last_stake_timestamp must be >= tx.blockTime
      if (decodedStake.lastStakeTimestamp < txBlockTimeBig) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'On-chain StakePoint lastStakeTimestamp is stale or inconsistent with transaction blockTime.',
        };
      }
    } else {
      // Top-up: timestamp must never move earlier than previously verified deposit timestamp.
      const minPriorStakedSec = priorTranchesRaw.reduce<bigint | null>((acc, s) => {
        const ms = Date.parse(s.staked_at);
        if (!Number.isFinite(ms)) return acc;
        const sec = BigInt(Math.floor(ms / 1000));
        return acc === null || sec < acc ? sec : acc;
      }, null);
      if (minPriorStakedSec !== null && decodedStake.lastStakeTimestamp < minPriorStakedSec) {
        return {
          success: false,
          status: 'REJECTED',
          error: 'On-chain StakePoint lastStakeTimestamp moved backwards relative to prior verified deposit.',
        };
      }
      // If a top-up did NOT reset last_stake_timestamp, ensure a previously under-$100 position
      // cannot satisfy PRO with a new deposit enjoying less than 60 days of remaining lockup.
      if (decodedStake.lastStakeTimestamp < txBlockTimeBig) {
        const priorUsdMicros = existingTranches
          .filter((t) => t.poolAddress === configuredPoolId && t.stakePda === expectedStakePda)
          .reduce((sum, t) => sum + t.depositUsdMicros, 0n);
        const remainingAtTxSec = authoritativeUnlocksAtSec - txBlockTimeBig;
        if (
          priorUsdMicros < PRO_STAKE_MIN_USD_MICROS &&
          remainingAtTxSec < PRO_STAKE_MIN_LOCK_SECONDS
        ) {
          return {
            success: false,
            status: 'REJECTED',
            error:
              'Top-up did not reset on-chain lock timestamp and remaining lock duration is below 60 days for a newly qualifying position.',
          };
        }
      }
    }

    // 9. SP-05 / Priority 2: Strict deposit-time historical USD valuation (never spot fallback)
    const maxDistanceSec = resolveMaxHistoricalPriceDistanceSec(env);
    const histRaw = await resolveHistPrice(tx.blockTime);
    const histPrice = validateHistoricalPriceResult(histRaw, tx.blockTime, {
      nowSec: currentNowSec,
      maxDistanceSec,
    });
    if (!histPrice.valid || histPrice.priceUsd === null || !histPrice.priceTimestamp) {
      return {
        success: false,
        status: 'REJECTED',
        error:
          histPrice.error ||
          'Deposit-time historical USD price is unavailable or unverifiable. Transaction was not recorded.',
      };
    }

    const depositUsdMicros = computeUsdMicrosFromRawTokens(
      linkedVaultReceivedRaw,
      histPrice.priceUsd,
      TOKEN_DECIMALS
    );

    const valuationEvidence = buildDepositValuationEvidence({
      transactionSignature: txSignature,
      transactionSlot: tx.slot,
      transactionBlockTime: tx.blockTime,
      tokenMint: genesisMint,
      amountRaw: linkedVaultReceivedRaw,
      validatedPrice: histPrice,
      depositValueUsdMicros: depositUsdMicros,
      verifiedAtMs: currentNowMs,
    });

    const candidateAccounting = evaluateProPositionAccounting({
      tranches: [
        ...existingTranches,
        {
          amountRaw: linkedVaultReceivedRaw,
          depositUsdMicros,
          poolAddress: configuredPoolId,
          stakePda: expectedStakePda,
          lockupSeconds: decodedPool.lockupSeconds,
          verificationCommitment: 'finalized',
        },
      ],
      expectedPoolAddress: configuredPoolId,
      expectedStakePda,
      onChainAmountRaw: decodedStake.amount,
      onChainLastStakeTimestamp: authoritativeStakedAtSec,
      onChainLockupSeconds: decodedPool.lockupSeconds,
      nowSec: BigInt(currentNowSec),
    });

    if (!candidateAccounting.eligible || depositUsdMicros <= 0n) {
      const amtUsdDisplay = (Number(candidateAccounting.remainingQualifyingUsdMicros) / 1_000_000).toFixed(2);
      return {
        success: false,
        status: 'REJECTED',
        error:
          candidateAccounting.reason ||
          `Deposit-time qualifying value ($${amtUsdDisplay} USD) is below the required $100.00 USD Pro threshold.`,
      };
    }

    const stakedAtIso = new Date(Number(authoritativeStakedAtSec) * 1000).toISOString();
    const unlocksAtIso = new Date(Number(authoritativeUnlocksAtSec) * 1000).toISOString();
    const tokenAmountNumber = Number(formatUnits(linkedVaultReceivedRaw, TOKEN_DECIMALS));
    const depositUsdNumber = Number(depositUsdMicros) / 1_000_000;

    // 10. Persist full auditable tranche record atomically
    const { created, stake: createdStake } = await insertStakeIfAbsent({
      wallet_address: walletAddress,
      amount_raw: linkedVaultReceivedRaw.toString(),
      tx_signature: txSignature,
      staking_provider: 'stakepoint',
      staked_at: stakedAtIso,
      unlocks_at: unlocksAtIso,
      token_mint: genesisMint,
      decoded_ix_amount_raw: matchedDeposit.decodedAmountRaw.toString(),
      fee_amount_raw: matchedDeposit.feeTransferRaw.toString(),
      transfer_fee_withheld_raw: transferFeeWithheldRaw.toString(),
      verified_vault_delta_raw: linkedVaultReceivedRaw.toString(),
      tx_slot: tx.slot,
      tx_block_time: tx.blockTime,
      deposit_price_usd: histPrice.priceUsd,
      deposit_price_usd_str: valuationEvidence.priceUsd,
      deposit_price_source: histPrice.source,
      deposit_price_timestamp: histPrice.priceTimestamp,
      deposit_price_distance_seconds: valuationEvidence.priceTimestampDistanceSeconds,
      deposit_price_confidence: histPrice.confidence,
      deposit_usd_micros: depositUsdMicros.toString(),
      deposit_usd: depositUsdNumber,
      pool_address: configuredPoolId,
      stake_pda: expectedStakePda,
      lockup_seconds: decodedPool.lockupSeconds.toString(),
      verification_commitment: 'finalized',
      verified_at: new Date(currentNowMs).toISOString(),
    });

    if (!created) {
      return {
        success: false,
        status: 'REJECTED',
        error: 'This transaction signature has already been registered for a staking position.',
      };
    }

    return {
      success: true,
      status: 'VERIFIED',
      stake: createdStake,
      details: {
        txSignature,
        walletAddress,
        amountTokens: tokenAmountNumber,
        amountUsd: depositUsdNumber,
        depositUsdMicros: depositUsdMicros.toString(),
        lockDays: Number(decodedPool.lockupSeconds / 86400n),
        lockupSeconds: decodedPool.lockupSeconds.toString(),
        stakedAt: stakedAtIso,
        unlocksAt: unlocksAtIso,
        programId: configuredProgramId,
        poolId: configuredPoolId,
        poolAddress: configuredPoolId,
        stakePda: expectedStakePda,
        commitment: 'finalized',
        txSlot: tx.slot,
        transferFeeWithheldRaw: transferFeeWithheldRaw.toString(),
        valuationEvidence,
      },
    };
  } catch (err) {
    console.error('[StakePoint Adapter] Verification exception:', err);
    return {
      success: false,
      status: 'REJECTED',
      error: (err as Error)?.message || 'Failed to verify transaction on Solana cluster.',
    };
  } finally {
    if (useKvLock && lockHeld) {
      await releaseLock(lockKey, walletAddress).catch(() => {});
    }
  }
}

/**
 * SP-03: Continuous authoritative on-chain position verification for entitlement checks.
 * Never treats cached `db.stakes` rows alone as proof of an active locked stake.
 * On any RPC error, timeout, or malformed account response, fails closed to `UNKNOWN`.
 */
export async function verifyLiveOnChainStakePointPosition(
  params: {
    walletAddress: string;
    recordedStakes: StakeRow[];
  },
  deps: Pick<
    StakePointVerificationDeps,
    | 'fetchPoolAccountInfo'
    | 'fetchStakeAccountInfo'
    | 'fetchProgramIntegrity'
    | 'env'
    | 'nowMs'
    | 'allowTestProgramId'
  > = {}
): Promise<LiveStakePointPositionResult> {
  const { walletAddress, recordedStakes } = params;
  const env = deps.env ?? process.env;
  const currentNowMs = (deps.nowMs ?? Date.now)();
  const currentNowSecBig = BigInt(Math.floor(currentNowMs / 1000));
  const allowTestProg = isTestProgramOverrideAllowed(env, deps.allowTestProgramId);

  const ineligible = (reason: string): LiveStakePointPositionResult => ({
    status: 'INELIGIBLE',
    eligible: false,
    stakedRaw: 0n,
    remainingQualifyingUsdMicros: 0n,
    authoritativeStakedAtIso: null,
    authoritativeUnlocksAtIso: null,
    daysRemaining: 0,
    activeStakeCount: 0,
    reason,
  });

  const unknown = (reason: string): LiveStakePointPositionResult => ({
    status: 'UNKNOWN',
    eligible: false,
    stakedRaw: 0n,
    remainingQualifyingUsdMicros: 0n,
    authoritativeStakedAtIso: null,
    authoritativeUnlocksAtIso: null,
    daysRemaining: 0,
    activeStakeCount: 0,
    reason,
  });

  const integration = resolveRuntimeStakePointConfig(env, allowTestProg);
  if (integration.status !== 'ACTIVE' || !integration.programId || !integration.poolId) {
    return ineligible(`StakePoint integration is BLOCKED: ${integration.message}`);
  }

  if (!allowTestProg && integration.programId !== STAKEPOINT_MAINNET_PROGRAM_ID) {
    return ineligible('Configured StakePoint program ID does not match verified mainnet program.');
  }

  const configuredProgramId = integration.programId;
  const configuredPoolId = integration.poolId;

  const validTranches = recordedStakes
    .filter((s) => s.wallet_address === walletAddress)
    .map(toVerifiedTranche)
    .filter((t): t is VerifiedDepositTranche => t !== null && t.poolAddress === configuredPoolId);

  if (validTranches.length === 0) {
    return ineligible('No finalized verified StakePoint deposit tranches found.');
  }

  const rpcUrl = env.SOLANA_RPC || SOLANA_RPC || 'https://api.mainnet-beta.solana.com';
  const fetchAccountLive = async (address: string): Promise<OnChainAccountData | null> => {
    const conn = makeFinalizedConnection(rpcUrl);
    const info = await conn.getAccountInfo(new PublicKey(address), 'finalized');
    return info ? { owner: info.owner.toBase58(), data: new Uint8Array(info.data) } : null;
  };
  const fetchPoolAcc = deps.fetchPoolAccountInfo ?? fetchAccountLive;
  const fetchStakeAcc = deps.fetchStakeAccountInfo ?? fetchAccountLive;
  const fetchProgIntegrity =
    deps.fetchProgramIntegrity ??
    ((progId: string) => fetchProgramIntegrityLive(rpcUrl, progId));

  try {
    // Priority 5: Verify deployed StakePoint program binary & upgrade authority on every live check
    if (
      integration.expectedProgramDataId !== null ||
      integration.expectedUpgradeAuthority !== null ||
      integration.expectedDeploySlot !== null ||
      deps.fetchProgramIntegrity
    ) {
      const progIntegrity = await fetchProgIntegrity(configuredProgramId);
      if (!progIntegrity) {
        return unknown('StakePoint program integrity metadata unavailable.');
      }
      const progCheck = verifyProgramAuthorityMatch({
        info: progIntegrity,
        expectedProgramDataId: integration.expectedProgramDataId,
        expectedUpgradeAuthority: integration.expectedUpgradeAuthority,
        expectedDeploySlot: integration.expectedDeploySlot,
      });
      if (!progCheck.ok) {
        return unknown(progCheck.error);
      }
    }

    const poolAccount = await fetchPoolAcc(configuredPoolId);
    if (!poolAccount) {
      return ineligible('Configured StakePoint pool account no longer exists on-chain.');
    }
    if (poolAccount.owner !== configuredProgramId) {
      return ineligible('Configured StakePoint pool account owner mismatch.');
    }
    const decodedPool = decodeStakePointProjectAccount(poolAccount.data);
    if (!decodedPool) {
      return unknown('Malformed on-chain StakePoint pool account data.');
    }
    const genesisMint = getGenesisMint();
    if (!isBase58Address(genesisMint) || !decodedPool.isInitialized || decodedPool.tokenMint !== genesisMint) {
      return ineligible('Configured StakePoint pool layout/mint is invalid or uninitialized.');
    }
    if (decodedPool.isPaused) {
      return unknown('Configured StakePoint pool is paused on-chain; verification suspended.');
    }
    if (
      integration.expectedPoolAdmin !== null &&
      decodedPool.admin !== integration.expectedPoolAdmin
    ) {
      return unknown('Configured StakePoint pool admin changed unexpectedly.');
    }
    if (
      integration.vaultAddress !== null &&
      decodedPool.stakingVault !== integration.vaultAddress
    ) {
      return unknown('Configured StakePoint pool staking vault changed unexpectedly.');
    }
    const canonicalProjectPda = deriveStakePointProjectPda(
      configuredProgramId,
      decodedPool.tokenMint,
      decodedPool.poolId,
      decodedPool.variant
    );
    if (canonicalProjectPda !== configuredPoolId) {
      return ineligible('Configured StakePoint pool is not the canonical Project PDA.');
    }
    if (decodedPool.lockupSeconds < PRO_STAKE_MIN_LOCK_SECONDS) {
      return ineligible('On-chain pool lockup duration is below the 60-day minimum.');
    }

    const expectedStakePda = deriveStakePointStakePda(
      configuredProgramId,
      configuredPoolId,
      walletAddress,
      decodedPool.variant
    );

    const stakeAccount = await fetchStakeAcc(expectedStakePda);
    if (!stakeAccount) {
      return ineligible('On-chain StakePoint Stake PDA does not exist (withdrawn or closed).');
    }
    if (stakeAccount.owner !== configuredProgramId) {
      return ineligible('On-chain StakePoint Stake PDA owner mismatch.');
    }
    const decodedStake = decodeStakePointStakeAccount(stakeAccount.data);
    if (!decodedStake || decodedStake.variant !== decodedPool.variant) {
      return unknown('Malformed on-chain StakePoint Stake PDA account data.');
    }
    if (
      decodedStake.user !== walletAddress ||
      decodedStake.project !== configuredPoolId ||
      decodedStake.withdrawalWallet !== walletAddress
    ) {
      return ineligible('On-chain StakePoint Stake PDA ownership mismatch.');
    }

    const accounting = evaluateProPositionAccounting({
      tranches: validTranches,
      expectedPoolAddress: configuredPoolId,
      expectedStakePda,
      onChainAmountRaw: decodedStake.amount,
      onChainLastStakeTimestamp: decodedStake.lastStakeTimestamp,
      onChainLockupSeconds: decodedPool.lockupSeconds,
      nowSec: currentNowSecBig,
    });

    const stakedAtIso =
      accounting.authoritativeStakedAtSec > 0n
        ? new Date(Number(accounting.authoritativeStakedAtSec) * 1000).toISOString()
        : null;
    const unlocksAtIso =
      accounting.authoritativeUnlocksAtSec > 0n
        ? new Date(Number(accounting.authoritativeUnlocksAtSec) * 1000).toISOString()
        : null;

    const remainingSec =
      accounting.authoritativeUnlocksAtSec > currentNowSecBig
        ? Number(accounting.authoritativeUnlocksAtSec - currentNowSecBig)
        : 0;
    const daysRemaining = remainingSec > 0 ? Math.ceil(remainingSec / 86400) : 0;

    return {
      status: accounting.eligible ? 'VERIFIED' : 'INELIGIBLE',
      eligible: accounting.eligible,
      stakedRaw: accounting.remainingQualifyingPrincipalRaw,
      remainingQualifyingUsdMicros: accounting.remainingQualifyingUsdMicros,
      authoritativeStakedAtIso: stakedAtIso,
      authoritativeUnlocksAtIso: unlocksAtIso,
      lockupSeconds: decodedPool.lockupSeconds.toString(),
      daysRemaining,
      activeStakeCount: accounting.eligible ? validTranches.length : 0,
      ...(accounting.reason ? { reason: accounting.reason } : {}),
    };
  } catch (err) {
    console.error('[StakePoint Adapter] Live Stake PDA verification RPC error:', err);
    return unknown(
      `On-chain StakePoint verification unavailable: ${(err as Error)?.message || 'RPC error'}`
    );
  }
}

/**
 * SP-08: Single authoritative PRO eligibility check delegating to resolveWalletEntitlement.
 */
export async function hasActiveStakePointEligibility(walletAddress: string): Promise<boolean> {
  const { resolveWalletEntitlement } = await import('@/server/entitlements');
  const entitlement = await resolveWalletEntitlement(walletAddress);
  return entitlement.tier !== 'unknown' && entitlement.proEligibility.eligible;
}
