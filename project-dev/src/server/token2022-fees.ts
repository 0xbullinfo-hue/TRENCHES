import { ExtensionType } from '@solana/spl-token';
import { TOKEN_2022_PROGRAM_ID_STR } from '@/server/stakepoint-idl';

export interface Token2022FeeSchedule {
  epoch: bigint;
  maximumFee: bigint;
  transferFeeBasisPoints: number;
}

export interface Token2022TransferFeeConfigState {
  transferFeeConfigAuthority: string | null;
  withdrawWithheldAuthority: string | null;
  withheldAmount: bigint;
  olderTransferFee: Token2022FeeSchedule;
  newerTransferFee: Token2022FeeSchedule;
}

export interface OnChainMintValidation {
  ownerProgram: string;
  decimals: number;
  extensionTypes: number[];
  hasTransferFeeExtension: boolean;
  transferFeeConfig: Token2022TransferFeeConfigState | null;
}

export type Token2022TransferReconciliation =
  | {
      ok: true;
      activeSchedule: Token2022FeeSchedule | null;
      expectedWithheldFee: bigint;
      expectedNetCredit: bigint;
    }
  | {
      ok: false;
      error: string;
    };

const BPS_DENOMINATOR = 10_000n;

/**
 * Mirrors @solana/spl-token `getEpochFee`:
 * uses `newerTransferFee` once `epoch >= newerTransferFee.epoch`, otherwise `olderTransferFee`.
 */
export function selectActiveTransferFeeSchedule(
  config: Token2022TransferFeeConfigState,
  txEpoch: bigint
): Token2022FeeSchedule {
  return txEpoch >= config.newerTransferFee.epoch
    ? config.newerTransferFee
    : config.olderTransferFee;
}

/**
 * Exact Token-2022 transfer fee calculation matching `@solana/spl-token` `calculateFee`:
 * - fee = 0 when bps === 0 or grossAmount === 0n
 * - rawFee = ceil(grossAmount * bps / 10_000)
 * - capped at schedule.maximumFee
 */
export function calculateToken2022TransferFee(
  grossAmount: bigint,
  schedule: Token2022FeeSchedule
): bigint {
  if (grossAmount < 0n) {
    throw new Error('Gross transfer amount cannot be negative.');
  }
  if (
    typeof schedule.transferFeeBasisPoints !== 'number' ||
    !Number.isInteger(schedule.transferFeeBasisPoints) ||
    schedule.transferFeeBasisPoints < 0 ||
    schedule.transferFeeBasisPoints > 10_000
  ) {
    throw new Error('Invalid Token-2022 transferFeeBasisPoints.');
  }
  if (schedule.maximumFee < 0n) {
    throw new Error('Invalid Token-2022 maximumFee.');
  }
  if (schedule.transferFeeBasisPoints === 0 || grossAmount === 0n) {
    return 0n;
  }
  const rawFee =
    (grossAmount * BigInt(schedule.transferFeeBasisPoints) + (BPS_DENOMINATOR - 1n)) /
    BPS_DENOMINATOR;
  return rawFee > schedule.maximumFee ? schedule.maximumFee : rawFee;
}

/**
 * Reconciles gross source transfer, epoch-dependent Token-2022 withheld transfer fee,
 * vault extension presence, and actual staking vault balance delta.
 * Fails closed on any extension, fee, or delta mismatch.
 */
export function reconcileToken2022Transfer(params: {
  grossAmount: bigint;
  txEpoch: bigint | null;
  mintValidation: OnChainMintValidation;
  vaultHasTransferFeeAmountExtension?: boolean;
  actualVaultDelta: bigint;
  parsedWithheldFee?: bigint;
}): Token2022TransferReconciliation {
  const {
    grossAmount,
    txEpoch,
    mintValidation,
    vaultHasTransferFeeAmountExtension,
    actualVaultDelta,
    parsedWithheldFee,
  } = params;

  if (grossAmount <= 0n) {
    return { ok: false, error: 'Transfer gross amount must be strictly positive.' };
  }
  if (mintValidation.ownerProgram !== TOKEN_2022_PROGRAM_ID_STR) {
    return { ok: false, error: 'Token mint is not owned by the Token-2022 program.' };
  }
  if (!Array.isArray(mintValidation.extensionTypes)) {
    return { ok: false, error: 'Mint Token-2022 extensionTypes metadata is missing.' };
  }

  const extListsTransferFee = mintValidation.extensionTypes.includes(
    ExtensionType.TransferFeeConfig
  );
  const configPresent = mintValidation.transferFeeConfig !== null;

  if (
    extListsTransferFee !== mintValidation.hasTransferFeeExtension ||
    mintValidation.hasTransferFeeExtension !== configPresent
  ) {
    return {
      ok: false,
      error:
        'Token-2022 mint extension mismatch: TransferFeeConfig presence conflicts with decoded extensionTypes or fee config.',
    };
  }

  if (parsedWithheldFee !== undefined && parsedWithheldFee < 0n) {
    return { ok: false, error: 'Parsed Token-2022 withheld transfer fee cannot be negative.' };
  }

  // Case 1: Mint has NO TransferFeeConfig extension
  if (!mintValidation.hasTransferFeeExtension) {
    if (parsedWithheldFee !== undefined && parsedWithheldFee > 0n) {
      return {
        ok: false,
        error: 'Transaction reports a Token-2022 withheld transfer fee on a mint without TransferFeeConfig.',
      };
    }
    if (actualVaultDelta <= 0n || actualVaultDelta !== grossAmount) {
      return {
        ok: false,
        error: `Vault balance delta (${actualVaultDelta.toString()}) does not match gross transfer (${grossAmount.toString()}) for fee-free mint.`,
      };
    }
    return {
      ok: true,
      activeSchedule: null,
      expectedWithheldFee: 0n,
      expectedNetCredit: grossAmount,
    };
  }

  // Case 2: Mint HAS TransferFeeConfig extension
  if (vaultHasTransferFeeAmountExtension === false) {
    return {
      ok: false,
      error:
        'Token-2022 account extension mismatch: mint enables TransferFeeConfig but staking vault lacks TransferFeeAmount extension.',
    };
  }

  if (txEpoch === null || typeof txEpoch !== 'bigint' || txEpoch < 0n) {
    return {
      ok: false,
      error: 'Unable to determine transaction epoch required for Token-2022 transfer fee calculation.',
    };
  }

  const config = mintValidation.transferFeeConfig!;
  let activeSchedule: Token2022FeeSchedule;
  let expectedWithheldFee: bigint;
  try {
    activeSchedule = selectActiveTransferFeeSchedule(config, txEpoch);
    expectedWithheldFee = calculateToken2022TransferFee(grossAmount, activeSchedule);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid Token-2022 transfer fee configuration: ${(err as Error)?.message || 'unknown error'}`,
    };
  }

  if (parsedWithheldFee !== undefined && parsedWithheldFee !== expectedWithheldFee) {
    return {
      ok: false,
      error: `Parsed Token-2022 withheld fee (${parsedWithheldFee.toString()}) does not match expected epoch fee (${expectedWithheldFee.toString()}).`,
    };
  }

  const expectedNetCredit = grossAmount - expectedWithheldFee;
  if (expectedNetCredit <= 0n) {
    return {
      ok: false,
      error: 'Expected net Token-2022 transfer credit after withheld fee is zero or negative.',
    };
  }

  if (actualVaultDelta <= 0n || actualVaultDelta !== expectedNetCredit) {
    return {
      ok: false,
      error: `Vault balance delta (${actualVaultDelta.toString()}) does not match expected net Token-2022 credit (${expectedNetCredit.toString()}, withheld fee ${expectedWithheldFee.toString()}).`,
    };
  }

  return {
    ok: true,
    activeSchedule,
    expectedWithheldFee,
    expectedNetCredit,
  };
}
