import crypto from 'node:crypto';
import bs58 from 'bs58';
import { PublicKey } from '@solana/web3.js';
import { ExtensionType } from '@solana/spl-token';
import { GENESIS_MINT, TOKEN_DECIMALS } from '../../src/lib/config.ts';
import {
  BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
} from '../../src/lib/stakepoint/config.ts';
import {
  deriveStakePointPlatformPda,
  deriveStakePointProjectPda,
  deriveStakePointStakePda,
  encodeStakePointDepositInstructionData,
  encodeStakePointProjectAccount,
  encodeStakePointStakeAccount,
  SYSTEM_PROGRAM_ID_STR,
  TOKEN_2022_PROGRAM_ID_STR,
} from '../../src/server/stakepoint-idl.ts';

export const detPubkey = (tag) =>
  new PublicKey(crypto.createHash('sha256').update(String(tag)).digest()).toBase58();

export const TEST_GENESIS_MINT = GENESIS_MINT || detPubkey('test-token-mint');

export function encodeBpfUpgradeableProgramAccount(programDataAddress) {
  const buf = Buffer.alloc(36);
  buf.writeUInt32LE(2, 0);
  new PublicKey(programDataAddress).toBuffer().copy(buf, 4);
  return new Uint8Array(buf);
}

export function encodeBpfUpgradeableProgramDataAccount(lastDeploySlot, upgradeAuthority) {
  const buf = Buffer.alloc(upgradeAuthority ? 45 : 13);
  buf.writeUInt32LE(3, 0);
  buf.writeBigUInt64LE(BigInt(lastDeploySlot), 4);
  if (upgradeAuthority) {
    buf[12] = 1;
    new PublicKey(upgradeAuthority).toBuffer().copy(buf, 13);
  } else {
    buf[12] = 0;
  }
  return new Uint8Array(buf);
}

/**
 * Generates a deterministic canonical 64-byte base58 Solana transaction signature.
 */
export function makeCanonicalSignature(seed) {
  const h1 = crypto.createHash('sha256').update(`${seed}:a`).digest();
  const h2 = crypto.createHash('sha256').update(`${seed}:b`).digest();
  const bytes = Buffer.concat([h1, h2]);
  return bs58.encode(bytes);
}

export const TEST_PROGRAM_ID = detPubkey('test-stakepoint-program-v1');
export const TEST_PROGRAM_DATA_PDA = detPubkey('test-stakepoint-program-data-v1');
export const TEST_UPGRADE_AUTHORITY = detPubkey('test-stakepoint-upgrade-auth-v1');
export const TEST_DEPLOY_SLOT = 477_641_560n;
export const TEST_POOL_NUMERIC_ID = 1003n;
export const TEST_POOL_V0_PDA = deriveStakePointProjectPda(
  TEST_PROGRAM_ID,
  TEST_GENESIS_MINT,
  TEST_POOL_NUMERIC_ID,
  'v0'
);
export const TEST_POOL_V1_PDA = deriveStakePointProjectPda(
  TEST_PROGRAM_ID,
  TEST_GENESIS_MINT,
  TEST_POOL_NUMERIC_ID,
  'v1'
);
export const TEST_PLATFORM_PDA = deriveStakePointPlatformPda(TEST_PROGRAM_ID);
export const TEST_VAULT_ATA = detPubkey('test-staking-vault-ata');
export const TEST_FEE_COLLECTOR = detPubkey('test-fee-collector');
export const TEST_FEE_COLLECTOR_ATA = detPubkey('test-fee-collector-ata');
export const TEST_ADMIN = detPubkey('test-pool-admin');
export const TEST_USER_WALLET = detPubkey('test-user-wallet');
export const TEST_SECOND_WALLET = detPubkey('test-second-wallet');
export const TEST_USER_ATA = detPubkey('test-user-ata');

export function makeMemoryStakeStore() {
  const stakes = [];
  return {
    stakes,
    loadDb: async () => ({
      stakes,
      calls: [],
      ledger_entries: [],
      verification_sessions: [],
      telegram_members: [],
      webhook_events: [],
    }),
    createStakeIfAbsent: async (params) => {
      const existing = stakes.find((s) => s.tx_signature === params.tx_signature);
      if (existing) return { created: false, stake: existing };
      const row = {
        id: `stake-${stakes.length + 1}`,
        ...params,
        status: 'active',
        staking_provider: params.staking_provider ?? 'stakepoint',
      };
      stakes.push(row);
      return { created: true, stake: row };
    },
  };
}

export function buildCanonicalStakePointFixture(opts = {}) {
  const variant = opts.variant ?? 'v0';
  const programId = opts.programId ?? TEST_PROGRAM_ID;
  const poolNumericId = opts.poolNumericId ?? TEST_POOL_NUMERIC_ID;
  const poolMint = opts.poolMint ?? TEST_GENESIS_MINT;
  const poolPda =
    opts.poolAddress ?? deriveStakePointProjectPda(programId, poolMint, poolNumericId, variant);
  const platformPda = opts.platformPda ?? deriveStakePointPlatformPda(programId);
  const wallet = opts.wallet ?? TEST_USER_WALLET;
  const userAta = opts.userAta ?? TEST_USER_ATA;
  const vaultAta = opts.vaultAccount ?? TEST_VAULT_ATA;
  const feeCollector = opts.feeCollector ?? TEST_FEE_COLLECTOR;
  const feeCollectorAta = opts.feeCollectorAta ?? TEST_FEE_COLLECTOR_ATA;
  const stakePda =
    opts.stakePda ?? deriveStakePointStakePda(programId, poolPda, opts.stakePdaUser ?? wallet, variant);

  const lockupSeconds =
    opts.lockupSeconds !== undefined
      ? BigInt(opts.lockupSeconds)
      : BigInt(Math.round((opts.lockDays ?? 60) * 86400));

  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const blockTime = opts.blockTime === undefined ? nowSec - 30 : opts.blockTime;
  const txSlot = opts.slot === undefined ? 320_000_001 : opts.slot;

  const grossDepositRaw = BigInt(opts.grossAmountRaw ?? opts.amountRaw ?? '1000000000000'); // 1,000,000 tokens @ $0.0001 = $100
  const feeRaw = BigInt(opts.feeAmountRaw ?? '0');
  const netVaultRaw = grossDepositRaw - feeRaw;
  const stakeAccountAmount =
    opts.stakeAccountAmount !== undefined ? BigInt(opts.stakeAccountAmount) : netVaultRaw;
  const lastStakeTs =
    opts.lastStakeTimestamp !== undefined
      ? BigInt(opts.lastStakeTimestamp)
      : BigInt(blockTime ?? nowSec - 30);

  const poolData =
    opts.rawPoolData !== undefined
      ? opts.rawPoolData
      : encodeStakePointProjectAccount({
          variant,
          admin: opts.admin ?? TEST_ADMIN,
          tokenMint: poolMint,
          poolId: poolNumericId,
          stakingVault: vaultAta,
          lockupSeconds,
          totalStaked: stakeAccountAmount,
          poolStartTime: BigInt(opts.poolStartTime ?? 1_700_000_000),
          poolEndTime: BigInt(opts.poolEndTime ?? (nowSec + 365 * 86400)),
          isInitialized: opts.poolInitialized ?? true,
          isPaused: opts.isPaused ?? false,
          depositPaused: opts.depositPaused ?? false,
        });

  const stakeData =
    opts.rawStakeData !== undefined
      ? opts.rawStakeData
      : encodeStakePointStakeAccount({
          variant: opts.stakeVariant ?? variant,
          user: opts.stakeOwner ?? wallet,
          project: opts.stakeProject ?? poolPda,
          amount: stakeAccountAmount,
          lastStakeTimestamp: lastStakeTs,
          withdrawalWallet: opts.stakeWithdrawalWallet ?? wallet,
        });

  const txSignature = opts.txSignature ?? makeCanonicalSignature(`sig-${wallet}-${blockTime}`);
  const tokenProgramId = opts.tokenProgramId ?? TOKEN_2022_PROGRAM_ID_STR;
  const mint = opts.mint ?? TEST_GENESIS_MINT;
  const ixAccounts = opts.instructionAccounts ?? [
    platformPda,
    poolPda,
    stakePda,
    vaultAta,
    userAta,
    feeCollectorAta,
    feeCollector,
    programId, // optional reflection_vault unset
    mint,
    wallet,
    tokenProgramId,
    SYSTEM_PROGRAM_ID_STR,
  ];
  const ixData =
    opts.ixData !== undefined
      ? opts.ixData
      : encodeStakePointDepositInstructionData({
          variant: opts.ixVariant ?? variant,
          tokenMint: opts.ixTokenMint ?? mint,
          poolId: opts.ixPoolId ?? poolNumericId,
          amount: opts.ixAmount !== undefined ? BigInt(opts.ixAmount) : grossDepositRaw,
        });

  const accountKeys = [
    { pubkey: opts.signer ?? wallet, signer: opts.signerFlag ?? true, writable: true },
    { pubkey: userAta, signer: false, writable: true },
    { pubkey: vaultAta, signer: false, writable: true },
    { pubkey: opts.vaultOwner ?? poolPda, signer: false, writable: true },
    { pubkey: stakePda, signer: false, writable: true },
    { pubkey: feeCollectorAta, signer: false, writable: true },
    { pubkey: platformPda, signer: false, writable: false },
    { pubkey: feeCollector, signer: false, writable: true },
    { pubkey: mint, signer: false, writable: false },
    { pubkey: programId, signer: false, writable: false },
    { pubkey: tokenProgramId, signer: false, writable: false },
    { pubkey: SYSTEM_PROGRAM_ID_STR, signer: false, writable: false },
    ...(opts.extraAccountKeys ?? []).map((k) => ({ pubkey: k, signer: false, writable: false })),
  ];

  const preUserAmount = BigInt(opts.preUserAmountRaw ?? '5000000000000');
  const preVaultAmount = BigInt(opts.preVaultAmountRaw ?? '1000000000000');
  const vaultIdx = accountKeys.findIndex((k) => k.pubkey === vaultAta);

  const innerTransfers = [];
  if (!opts.omitInnerVaultTransfer) {
    const splType = opts.splTransferType ?? 'transferChecked';
    const splInfo = {
      source: userAta,
      destination: opts.splTransferDest ?? vaultAta,
      authority: opts.splAuthority ?? wallet,
      mint,
      tokenAmount: {
        amount: String(
          opts.splVaultAmountRaw !== undefined ? opts.splVaultAmountRaw : netVaultRaw
        ),
      },
      ...(splType === 'transferCheckedWithFee' && opts.splWithheldFee !== undefined
        ? { feeAmount: { amount: String(opts.splWithheldFee) } }
        : {}),
    };
    innerTransfers.push({
      program: 'spl-token',
      programId: opts.innerTokenProgramId ?? tokenProgramId,
      parsed: {
        type: splType,
        info: splInfo,
      },
    });
  }
  if (feeRaw > 0n) {
    innerTransfers.push({
      program: 'spl-token',
      programId: opts.innerTokenProgramId ?? tokenProgramId,
      parsed: {
        type: 'transferChecked',
        info: {
          source: userAta,
          destination: feeCollectorAta,
          authority: wallet,
          mint,
          tokenAmount: { amount: feeRaw.toString() },
        },
      },
    });
  }

  const topInstructions = [
    {
      programId: opts.instructionProgramId ?? programId,
      accounts: ixAccounts,
      ...(ixData !== null ? { data: ixData } : {}),
    },
    ...(opts.extraTopInstructions ?? []),
  ];

  const postTokenBalances = [];
  if (!opts.omitPostUserBalance) {
    postTokenBalances.push({
      accountIndex: 1,
      mint,
      owner: wallet,
      uiTokenAmount: { amount: (preUserAmount - grossDepositRaw).toString() },
    });
  }
  postTokenBalances.push({
    accountIndex: vaultIdx,
    mint,
    owner: opts.vaultOwner ?? poolPda,
    uiTokenAmount: { amount: (preVaultAmount + (opts.vaultDeltaOverride ?? netVaultRaw)).toString() },
  });

  const tx = {
    slot: txSlot,
    blockTime,
    transaction: {
      signatures: [opts.txReturnedSignature ?? txSignature],
      message: {
        accountKeys,
        instructions: topInstructions,
      },
    },
    meta: {
      err: opts.err ?? null,
      preTokenBalances: [
        { accountIndex: 1, mint, owner: wallet, uiTokenAmount: { amount: preUserAmount.toString() } },
        { accountIndex: vaultIdx, mint, owner: opts.vaultOwner ?? poolPda, uiTokenAmount: { amount: preVaultAmount.toString() } },
      ],
      postTokenBalances,
      innerInstructions: opts.innerInstructionsOverride ?? [
        {
          index: opts.innerGroupIndex ?? 0,
          instructions: innerTransfers,
        },
      ],
    },
  };

  const histPriceUsd = opts.priceUsd ?? 0.0001;
  const histPriceResult =
    opts.histPriceResult !== undefined
      ? opts.histPriceResult
      : {
          priceUsd: histPriceUsd,
          source: 'live:dexscreener',
          priceTimestamp: new Date((blockTime ?? nowSec) * 1000).toISOString(),
          confidence: 'high',
          valid: true,
        };

  const defaultTransferFeeConfig =
    opts.transferFeeConfig !== undefined
      ? opts.transferFeeConfig
      : opts.transferFeeBps && opts.transferFeeBps > 0
      ? {
          transferFeeConfigAuthority: TEST_ADMIN,
          withdrawWithheldAuthority: TEST_ADMIN,
          withheldAmount: 0n,
          olderTransferFee: {
            epoch: 700n,
            maximumFee: BigInt(opts.maxTransferFee ?? '1000000000000000'),
            transferFeeBasisPoints: opts.transferFeeBps,
          },
          newerTransferFee: {
            epoch: 700n,
            maximumFee: BigInt(opts.maxTransferFee ?? '1000000000000000'),
            transferFeeBasisPoints: opts.transferFeeBps,
          },
        }
      : null;

  const hasTransferFeeExt =
    opts.hasTransferFeeExtension !== undefined
      ? opts.hasTransferFeeExtension
      : defaultTransferFeeConfig !== null;

  const extensionTypes =
    opts.extensionTypes !== undefined
      ? opts.extensionTypes
      : hasTransferFeeExt
      ? [ExtensionType.TransferFeeConfig, ExtensionType.MetadataPointer, ExtensionType.TokenMetadata]
      : [ExtensionType.MetadataPointer, ExtensionType.TokenMetadata];

  return {
    env: {
      NODE_ENV: 'test',
      NEXT_PUBLIC_GENESIS_MINT: poolMint,
      STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true',
      NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: programId,
      NEXT_PUBLIC_STAKEPOINT_POOL_ID: poolPda,
      STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY:
        opts.expectedUpgradeAuthority !== undefined
          ? opts.expectedUpgradeAuthority
          : TEST_UPGRADE_AUTHORITY,
      ...(opts.expectedPoolAdmin ? { STAKEPOINT_EXPECTED_POOL_ADMIN: opts.expectedPoolAdmin } : {}),
      ...(opts.expectedDeploySlot !== undefined
        ? { STAKEPOINT_EXPECTED_DEPLOY_SLOT: String(opts.expectedDeploySlot) }
        : {}),
      ...(opts.vaultEnvPin ? { STAKEPOINT_VAULT_ADDRESS: opts.vaultEnvPin } : {}),
    },
    programId,
    poolPda,
    stakePda,
    vaultAta,
    txSignature,
    blockTime,
    txSlot,
    netVaultRaw,
    feeRaw,
    grossDepositRaw,
    poolData,
    stakeData,
    tx,
    deps: {
      allowTestProgramId: true,
      nowMs: () => nowSec * 1000,
      fetchProgramIntegrity: async () =>
        opts.nullProgramIntegrity
          ? null
          : {
              executable: opts.programExecutable ?? true,
              owner: opts.programLoaderOwner ?? BPF_LOADER_UPGRADEABLE_PROGRAM_ID,
              programDataAddress: opts.programDataAddress ?? TEST_PROGRAM_DATA_PDA,
              lastDeploySlot:
                opts.programDeploySlot !== undefined
                  ? BigInt(opts.programDeploySlot)
                  : TEST_DEPLOY_SLOT,
              upgradeAuthority:
                opts.programUpgradeAuthority !== undefined
                  ? opts.programUpgradeAuthority
                  : TEST_UPGRADE_AUTHORITY,
            },
      fetchEpochForSlot: async () =>
        opts.txEpoch !== undefined ? (opts.txEpoch === null ? null : BigInt(opts.txEpoch)) : 740n,
      fetchPoolAccountInfo: async () =>
        opts.nullPoolAccount
          ? null
          : { owner: opts.poolAccountOwner ?? programId, data: poolData },
      fetchStakeAccountInfo: async () =>
        opts.nullStakeAccount
          ? null
          : { owner: opts.stakeAccountOwner ?? programId, data: stakeData },
      fetchVaultAccountInfo: async () =>
        opts.nullVaultAccount
          ? null
          : {
              ownerProgram: opts.vaultProgramOwner ?? TOKEN_2022_PROGRAM_ID_STR,
              mint: opts.vaultMint ?? mint,
              owner: opts.vaultParsedOwner ?? poolPda,
              hasTransferFeeAmountExtension:
                opts.vaultHasTransferFeeAmountExtension !== undefined
                  ? opts.vaultHasTransferFeeAmountExtension
                  : hasTransferFeeExt,
            },
      fetchMintAccountInfo: async () =>
        opts.nullMintAccount
          ? null
          : {
              ownerProgram: opts.mintOwnerProgram ?? TOKEN_2022_PROGRAM_ID_STR,
              decimals: opts.mintDecimals ?? TOKEN_DECIMALS,
              extensionTypes,
              hasTransferFeeExtension: hasTransferFeeExt,
              transferFeeConfig: defaultTransferFeeConfig,
            },
      fetchTransaction: async () => (opts.nullTx ? null : tx),
      getHistoricalPrice: async () => histPriceResult,
    },
  };
}

/**
 * Helper for entitlement/telegram tests: registers a mock StakePoint pool & Stake PDA
 * inside an in-memory map so JSON-RPC `getAccountInfo` calls genuinely exercise
 * continuous on-chain verification (SP-03) without real network access.
 */
export function createLiveStakeRpcMock(opts = {}) {
  const programId = opts.programId ?? TEST_PROGRAM_ID;
  const programDataPda = opts.programDataPda ?? TEST_PROGRAM_DATA_PDA;
  const poolNumericId = opts.poolNumericId ?? TEST_POOL_NUMERIC_ID;
  const tokenMint = opts.tokenMint ?? TEST_GENESIS_MINT;
  const poolPda = deriveStakePointProjectPda(programId, tokenMint, poolNumericId, 'v0');
  const stakeAccounts = new Map(); // pda -> Uint8Array
  let currentUpgradeAuth =
    opts.upgradeAuthority !== undefined ? opts.upgradeAuthority : TEST_UPGRADE_AUTHORITY;
  let currentDeploySlot = BigInt(opts.deploySlot ?? TEST_DEPLOY_SLOT);
  let currentLockupSeconds = BigInt(opts.lockupSeconds ?? 60n * 86400n);
  let currentIsPaused = Boolean(opts.isPaused ?? false);
  let currentPoolAdmin = opts.admin ?? TEST_ADMIN;

  const env = {
    NODE_ENV: 'test',
    NEXT_PUBLIC_GENESIS_MINT: tokenMint,
    STAKEPOINT_ALLOW_TEST_PROGRAM_ID: 'true',
    NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID: programId,
    NEXT_PUBLIC_STAKEPOINT_POOL_ID: poolPda,
    STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY:
      opts.expectedUpgradeAuthority !== undefined
        ? opts.expectedUpgradeAuthority
        : TEST_UPGRADE_AUTHORITY,
  };

  const makePoolData = () =>
    encodeStakePointProjectAccount({
      variant: 'v0',
      admin: currentPoolAdmin,
      tokenMint,
      poolId: poolNumericId,
      stakingVault: TEST_VAULT_ATA,
      lockupSeconds: currentLockupSeconds,
      isInitialized: true,
      isPaused: currentIsPaused,
      depositPaused: false,
    });

  let poolData = makePoolData();

  return {
    programId,
    programDataPda,
    poolPda,
    tokenMint,
    env,
    stakeAccounts,
    applyEnv() {
      Object.assign(process.env, env);
    },
    setPoolLockupSeconds(sec) {
      currentLockupSeconds = BigInt(sec);
      poolData = makePoolData();
    },
    setPoolPaused(paused) {
      currentIsPaused = Boolean(paused);
      poolData = makePoolData();
    },
    setPoolAdmin(admin) {
      currentPoolAdmin = admin;
      poolData = makePoolData();
    },
    setProgramUpgradeAuthority(auth) {
      currentUpgradeAuth = auth;
    },
    setProgramDeploySlot(slot) {
      currentDeploySlot = BigInt(slot);
    },
    async seedStake(dbModule, { wallet, amountRaw, lockDays = 60, priceUsd = 0.0001, txSignature, stakedAtSec }) {
      const nowSec = Math.floor(Date.now() / 1000);
      const stakedSec = stakedAtSec ?? nowSec - 5;
      const lockupSec = BigInt(Math.round(lockDays * 86400));
      const stakePda = deriveStakePointStakePda(programId, poolPda, wallet, 'v0');
      const usdMicros =
        BigInt(Math.round(priceUsd * 1_000_000)) * BigInt(amountRaw) / 10n ** BigInt(TOKEN_DECIMALS);

      if (lockupSec >= 60n * 86400n) {
        stakeAccounts.set(
          stakePda,
          encodeStakePointStakeAccount({
            variant: 'v0',
            user: wallet,
            project: poolPda,
            amount: BigInt(amountRaw),
            lastStakeTimestamp: BigInt(stakedSec),
            withdrawalWallet: wallet,
          })
        );
      }

      return dbModule.createStakeIfAbsent({
        wallet_address: wallet,
        amount_raw: String(amountRaw),
        tx_signature: txSignature ?? makeCanonicalSignature(`seed-${wallet}-${nowSec}-${Math.random()}`),
        staked_at: new Date(stakedSec * 1000).toISOString(),
        unlocks_at: new Date((stakedSec + Number(lockupSec)) * 1000).toISOString(),
        token_mint: tokenMint,
        deposit_usd_micros: String(usdMicros > 0n ? usdMicros : 1n),
        pool_address: poolPda,
        stake_pda: stakePda,
        lockup_seconds: lockupSec.toString(),
        verification_commitment: 'finalized',
      });
    },
    setStakeAmount(wallet, newAmountRaw) {
      const stakePda = deriveStakePointStakePda(programId, poolPda, wallet, 'v0');
      if (newAmountRaw === null) {
        stakeAccounts.delete(stakePda);
        return;
      }
      const nowSec = Math.floor(Date.now() / 1000);
      stakeAccounts.set(
        stakePda,
        encodeStakePointStakeAccount({
          variant: 'v0',
          user: wallet,
          project: poolPda,
          amount: BigInt(newAmountRaw),
          lastStakeTimestamp: BigInt(nowSec - 5),
          withdrawalWallet: wallet,
        })
      );
    },
    setStakeTimestamp(wallet, amountRaw, lastStakeSec) {
      const stakePda = deriveStakePointStakePda(programId, poolPda, wallet, 'v0');
      stakeAccounts.set(
        stakePda,
        encodeStakePointStakeAccount({
          variant: 'v0',
          user: wallet,
          project: poolPda,
          amount: BigInt(amountRaw),
          lastStakeTimestamp: BigInt(lastStakeSec),
          withdrawalWallet: wallet,
        })
      );
    },
    handleRpc(body) {
      if (body?.method !== 'getAccountInfo') return null;
      const addr = body?.params?.[0];
      const id = body?.id ?? 1;
      let bytes = null;
      let owner = programId;
      let executable = false;
      if (addr === programId) {
        bytes = encodeBpfUpgradeableProgramAccount(programDataPda);
        owner = BPF_LOADER_UPGRADEABLE_PROGRAM_ID;
        executable = true;
      } else if (addr === programDataPda) {
        bytes = encodeBpfUpgradeableProgramDataAccount(currentDeploySlot, currentUpgradeAuth);
        owner = BPF_LOADER_UPGRADEABLE_PROGRAM_ID;
      } else if (addr === poolPda) {
        bytes = poolData;
      } else if (stakeAccounts.has(addr)) {
        bytes = stakeAccounts.get(addr);
      }
      return new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: {
            context: { slot: 320_000_001 },
            value: bytes
              ? {
                  owner,
                  lamports: 1_000_000,
                  executable,
                  rentEpoch: 0,
                  data: [Buffer.from(bytes).toString('base64'), 'base64'],
                }
              : null,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  };
}
