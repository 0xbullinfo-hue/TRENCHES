import { getGenesisMint, isBase58Address } from '@/lib/config';

/**
 * Verified Solana mainnet StakePoint program ID and BPFLoaderUpgradeable metadata
 * (empirically confirmed from finalized mainnet RPC + Anchor IDL account
 * `5o251iqQUrxaJLMniwbQeQuKatmjyhNKGWi7jf78s6Vc`).
 */
export const STAKEPOINT_MAINNET_PROGRAM_ID = 'gLHaGJsZ6G7AXZxoDL9EsSWkRbKAWhFHi73gVfNXuzK';
export const STAKEPOINT_MAINNET_PROGRAM_DATA_ID = '46XyGNqwPScDoeayDVWZrkKpvn4eUBdvrB3SY2TRReAm';
export const STAKEPOINT_MAINNET_UPGRADE_AUTHORITY = '9BMgyCjMsPmSTedyJtc6B1VaFqHugyHQsbbMADMGSHbF';
export const STAKEPOINT_MAINNET_DEPLOY_SLOT = 477_641_560n;
export const BPF_LOADER_UPGRADEABLE_PROGRAM_ID = 'BPFLoaderUpgradeab1e11111111111111111111111';

export type StakePointIntegrationState = 'ACTIVE' | 'BLOCKED';

export interface StakePointConfigStatus {
  status: StakePointIntegrationState;
  configured: boolean;
  programId: string | null;
  poolId: string | null;
  vaultAddress: string | null;
  expectedProgramDataId: string | null;
  expectedPoolAdmin: string | null;
  expectedUpgradeAuthority: string | 'IMMUTABLE' | null;
  expectedDeploySlot: bigint | null;
  programConfigured: boolean;
  poolConfigured: boolean;
  message: string;
}

/**
 * Resolves authoritative server-side StakePoint configuration.
 * Both the StakePoint program ID (NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID or STAKEPOINT_PROGRAM_ID)
 * and official pool address (NEXT_PUBLIC_STAKEPOINT_POOL_ID) must be configured as valid Solana addresses.
 */
export function resolveStakePointConfig(env: NodeJS.ProcessEnv = process.env): StakePointConfigStatus {
  const rawProgramId =
    env.NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID?.trim() ||
    env.STAKEPOINT_PROGRAM_ID?.trim() ||
    '';
  const rawPoolId = env.NEXT_PUBLIC_STAKEPOINT_POOL_ID?.trim() || '';
  const rawVaultAddress =
    env.STAKEPOINT_VAULT_ADDRESS?.trim() ||
    env.NEXT_PUBLIC_STAKEPOINT_VAULT_ADDRESS?.trim() ||
    '';

  const programId = rawProgramId && isBase58Address(rawProgramId) ? rawProgramId : null;
  const poolId = rawPoolId && isBase58Address(rawPoolId) ? rawPoolId : null;
  const vaultAddress = rawVaultAddress && isBase58Address(rawVaultAddress) ? rawVaultAddress : null;

  const programConfigured = Boolean(programId);
  const poolConfigured = Boolean(poolId);

  const blockedBase = {
    status: 'BLOCKED' as const,
    configured: false,
    expectedProgramDataId: null,
    expectedPoolAdmin: null,
    expectedUpgradeAuthority: null,
    expectedDeploySlot: null,
  };

  if (!programConfigured && !poolConfigured) {
    return {
      ...blockedBase,
      programId: null,
      poolId: null,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: false,
      message:
        rawProgramId || rawPoolId
          ? 'StakePoint program ID or pool ID format is invalid; verification is BLOCKED.'
          : 'StakePoint integration is not configured. Set NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID (or STAKEPOINT_PROGRAM_ID) and NEXT_PUBLIC_STAKEPOINT_POOL_ID in server environment.',
    };
  }

  if (!programConfigured) {
    return {
      ...blockedBase,
      programId: null,
      poolId,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: true,
      message: rawProgramId
        ? 'StakePoint on-chain program ID format is invalid; verification is BLOCKED.'
        : 'StakePoint on-chain program ID not configured. Set NEXT_PUBLIC_STAKEPOINT_PROGRAM_ID (or STAKEPOINT_PROGRAM_ID) in server environment.',
    };
  }

  if (!poolConfigured) {
    return {
      ...blockedBase,
      programId,
      poolId: null,
      vaultAddress: null,
      programConfigured: true,
      poolConfigured: false,
      message: rawPoolId
        ? 'StakePoint pool ID format is invalid; verification is BLOCKED.'
        : 'StakePoint pool ID not configured. Set NEXT_PUBLIC_STAKEPOINT_POOL_ID in server environment.',
    };
  }

  if (rawVaultAddress && !vaultAddress) {
    return {
      ...blockedBase,
      programId: null,
      poolId: null,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: false,
      message: 'StakePoint vault address format is invalid; verification is BLOCKED.',
    };
  }

  const genesisMint = getGenesisMint(env);
  if (
    poolId === programId ||
    (genesisMint && (poolId === genesisMint || programId === genesisMint)) ||
    (vaultAddress !== null && (vaultAddress === poolId || vaultAddress === programId))
  ) {
    return {
      ...blockedBase,
      programId: null,
      poolId: null,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: false,
      message: 'StakePoint configuration contains conflicting addresses; verification is BLOCKED.',
    };
  }

  const isProduction = env.NODE_ENV === 'production';
  const allowTestProgramId =
    !isProduction && env.STAKEPOINT_ALLOW_TEST_PROGRAM_ID === 'true';

  if (!allowTestProgramId && programId !== STAKEPOINT_MAINNET_PROGRAM_ID) {
    return {
      ...blockedBase,
      programId: null,
      poolId: null,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: true,
      message:
        'Configured StakePoint program ID does not match verified mainnet program; verification is BLOCKED.',
    };
  }

  const rawProgramDataId = env.STAKEPOINT_EXPECTED_PROGRAM_DATA_ID?.trim() || '';
  if (rawProgramDataId && !isBase58Address(rawProgramDataId)) {
    return {
      ...blockedBase,
      programId: null,
      poolId: null,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: false,
      message: 'STAKEPOINT_EXPECTED_PROGRAM_DATA_ID format is invalid; verification is BLOCKED.',
    };
  }
  const expectedProgramDataId = rawProgramDataId || null;

  const rawPoolAdmin = env.STAKEPOINT_EXPECTED_POOL_ADMIN?.trim() || '';
  if (rawPoolAdmin && !isBase58Address(rawPoolAdmin)) {
    return {
      ...blockedBase,
      programId: null,
      poolId: null,
      vaultAddress: null,
      programConfigured: false,
      poolConfigured: false,
      message: 'STAKEPOINT_EXPECTED_POOL_ADMIN format is invalid; verification is BLOCKED.',
    };
  }
  const expectedPoolAdmin = rawPoolAdmin || null;

  const rawUpgradeAuth = env.STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY?.trim() || '';
  let expectedUpgradeAuthority: string | 'IMMUTABLE' | null = null;
  if (rawUpgradeAuth) {
    const upper = rawUpgradeAuth.toUpperCase();
    if (upper === 'IMMUTABLE' || upper === 'NONE') {
      expectedUpgradeAuthority = 'IMMUTABLE';
    } else if (isBase58Address(rawUpgradeAuth)) {
      expectedUpgradeAuthority = rawUpgradeAuth;
    } else {
      return {
        ...blockedBase,
        programId: null,
        poolId: null,
        vaultAddress: null,
        programConfigured: false,
        poolConfigured: false,
        message: 'STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY format is invalid; verification is BLOCKED.',
      };
    }
  } else if (!isProduction && programId === STAKEPOINT_MAINNET_PROGRAM_ID) {
    expectedUpgradeAuthority = STAKEPOINT_MAINNET_UPGRADE_AUTHORITY;
  }

  const rawDeploySlot = env.STAKEPOINT_EXPECTED_DEPLOY_SLOT?.trim() || '';
  let expectedDeploySlot: bigint | null = null;
  if (rawDeploySlot) {
    if (!/^\d+$/.test(rawDeploySlot)) {
      return {
        ...blockedBase,
        programId: null,
        poolId: null,
        vaultAddress: null,
        programConfigured: false,
        poolConfigured: false,
        message: 'STAKEPOINT_EXPECTED_DEPLOY_SLOT format is invalid; verification is BLOCKED.',
      };
    }
    expectedDeploySlot = BigInt(rawDeploySlot);
  }

  // Production requires ALL 6 governance pins explicitly configured (no silent defaults).
  if (isProduction) {
    const missingPins: string[] = [];
    if (!expectedProgramDataId) missingPins.push('STAKEPOINT_EXPECTED_PROGRAM_DATA_ID');
    if (!expectedUpgradeAuthority) missingPins.push('STAKEPOINT_EXPECTED_UPGRADE_AUTHORITY');
    if (expectedDeploySlot === null) missingPins.push('STAKEPOINT_EXPECTED_DEPLOY_SLOT');
    if (!expectedPoolAdmin) missingPins.push('STAKEPOINT_EXPECTED_POOL_ADMIN');
    if (!vaultAddress) missingPins.push('STAKEPOINT_VAULT_ADDRESS');

    if (missingPins.length > 0) {
      return {
        ...blockedBase,
        programId: null,
        poolId: null,
        vaultAddress: null,
        programConfigured: false,
        poolConfigured: false,
        message: `Production StakePoint governance pins missing (${missingPins.join(', ')}); verification is BLOCKED.`,
      };
    }
  }

  return {
    status: 'ACTIVE',
    configured: true,
    programId,
    poolId,
    vaultAddress,
    expectedProgramDataId,
    expectedPoolAdmin,
    expectedUpgradeAuthority,
    expectedDeploySlot,
    programConfigured: true,
    poolConfigured: true,
    message: 'StakePoint on-chain program and pool configuration active.',
  };
}
