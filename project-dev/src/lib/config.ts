/**
 * Runtime configuration. See MEMORY.md §1 for the env contract.
 */

/**
 * Pre-contract access token mint configuration.
 * Left empty until the new verified SPL token contract is deployed and set in environment.
 */
export const DEFAULT_GENESIS_MINT = '';

/** Official Master Admin Wallet with full post/edit/delete/pin privileges & gate bypass */
export const ADMIN_WALLET =
  (typeof process !== 'undefined' && process.env?.ADMIN_WALLET?.trim()) ||
  'FzFuSbWnTk7PR6fD84HHnE5w8qdwHjQr78HzfR817p3e';
export const ADMIN_WALLET_SHORT = `${ADMIN_WALLET.slice(0, 6)}...${ADMIN_WALLET.slice(-4)}`;

export const SOLANA_RPC =
  (typeof process !== 'undefined' && (process.env?.SOLANA_RPC || process.env?.NEXT_PUBLIC_SOLANA_RPC)) ||
  'https://api.mainnet-beta.solana.com';

export const GENESIS_MINT = (
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_GENESIS_MINT?.trim()) ||
  DEFAULT_GENESIS_MINT
).trim();

/** Loose base58 public-key shape check (server-safe, no web3.js). */
export function isBase58Address(v: string | null | undefined): v is string {
  return !!v && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(v);
}

export function getGenesisMint(env: NodeJS.ProcessEnv = process.env): string {
  return (env?.NEXT_PUBLIC_GENESIS_MINT?.trim() || DEFAULT_GENESIS_MINT).trim();
}

export function isMintConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const mint = getGenesisMint(env);
  return Boolean(mint && isBase58Address(mint));
}

export const MINT_CONFIGURED = isMintConfigured();

export const GENESIS_MINT_SHORT = MINT_CONFIGURED
  ? `${GENESIS_MINT.slice(0, 6)}...${GENESIS_MINT.slice(-4)}`
  : 'Pending deployment';

export const TOKEN_DECIMALS = 6;
export const TOKEN_TICKER =
  (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_TOKEN_TICKER?.trim()) || '';
export const TOKEN_SYMBOL = TOKEN_TICKER ? TOKEN_TICKER.replace(/^\$+/, '') : 'TOKEN';
export const ACCESS_TOKEN_LABEL = TOKEN_TICKER || 'qualifying access token';

export const SOLSCAN = {
  account: (a: string) => `https://solscan.io/account/${a}`,
  tx: (sig: string) => `https://solscan.io/tx/${sig}`,
  token: (m: string) => (m ? `https://solscan.io/token/${m}` : ''),
};

export const BUY_LINKS = {
  pump: MINT_CONFIGURED ? `https://pump.fun/coin/${GENESIS_MINT}` : '',
  jupiter: MINT_CONFIGURED ? `https://jup.ag/swap/SOL-${GENESIS_MINT}` : '',
  raydium: MINT_CONFIGURED ? `https://raydium.io/swap/?inputMint=sol&outputMint=${GENESIS_MINT}` : '',
  dexscreener: MINT_CONFIGURED ? `https://dexscreener.com/solana/${GENESIS_MINT}` : '',
};

/**
 * While true, buy controls render as disabled pending-deployment buttons.
 * Always remains locked while no verified contract address is configured.
 */
export const BUY_LOCK = !MINT_CONFIGURED || process.env.NEXT_PUBLIC_BUY_LOCK !== 'false';

/**
 * While true, public-site wallet-connect buttons render as disabled "available soon" controls.
 * Set NEXT_PUBLIC_WALLET_LOCK=false and redeploy to restore them.
 */
export const WALLET_LOCK = process.env.NEXT_PUBLIC_WALLET_LOCK !== 'false';

/** Official Social & Community Links */
export const SOCIAL_LINKS = {
  telegram: 'https://t.me/TrenchLabsHQ',
  x: 'https://x.com/Trenchlabshq',
};

/**
 * Maintenance Mode Configuration
 * Toggle via NEXT_PUBLIC_MAINTENANCE_MODE="true" in .env.local,
 * or change MAINTENANCE_MODE to true directly here anytime.
 */
export const MAINTENANCE_MODE =
  process.env.NEXT_PUBLIC_MAINTENANCE_MODE === 'true' || false;

export const MAINTENANCE_CONFIG = {
  enabled: MAINTENANCE_MODE,
  title: 'LAB TELEMETRY MAINTENANCE',
  headline: 'THE LAB IS UNDER SCHEDULED UPGRADE',
  message:
    'TrenchLabsHQ is undergoing routine infrastructure maintenance, node synchronization, and multi-chain telemetry upgrades. Normal access will be restored shortly.',
  estimatedDuration: 'Back shortly',
};

export const CHAIN_METADATA = {
  SOL: {
    id: 'SOL',
    label: 'Solana',
    short: 'SOL',
    dexscreenerSlug: 'solana',
    explorerName: 'Solscan',
    explorerTokenUrl: (ca: string) => `https://solscan.io/token/${ca}`,
  },
  BSC: {
    id: 'BSC',
    label: 'BNB Chain',
    short: 'BSC',
    dexscreenerSlug: 'bsc',
    explorerName: 'BscScan',
    explorerTokenUrl: (ca: string) => `https://bscscan.com/token/${ca}`,
  },
  ETH: {
    id: 'ETH',
    label: 'Ethereum',
    short: 'ETH',
    dexscreenerSlug: 'ethereum',
    explorerName: 'Etherscan',
    explorerTokenUrl: (ca: string) => `https://etherscan.io/token/${ca}`,
  },
  BASE: {
    id: 'BASE',
    label: 'Base',
    short: 'BASE',
    dexscreenerSlug: 'base',
    explorerName: 'BaseScan',
    explorerTokenUrl: (ca: string) => `https://basescan.org/token/${ca}`,
  },
  ROBIN: {
    id: 'ROBIN',
    label: 'Robinhood Chain',
    short: 'ROBIN',
    dexscreenerSlug: 'robinhood',
    explorerName: 'Robinhood Explorer',
    explorerTokenUrl: (ca: string) => `https://dexscreener.com/search?q=${encodeURIComponent(ca)}`,
  },
  AVAX: {
    id: 'AVAX',
    label: 'Avalanche',
    short: 'AVAX',
    dexscreenerSlug: 'avalanche',
    explorerName: 'Snowtrace',
    explorerTokenUrl: (ca: string) => `https://snowtrace.io/token/${ca}`,
  },
} as const;

export function isAdminWallet(wallet: string | null | undefined): boolean {
  return !!wallet && wallet.trim() === ADMIN_WALLET;
}

/** Phase 5: Default public research attribution & feature flag (default false). */
export const DEFAULT_RESEARCH_ATTRIBUTION = 'TrenchLabs Research';

export function isContributorAttributionEnabled(): boolean {
  return process.env.SOURCE_CONTRIBUTOR_ATTRIBUTION_ENABLED === 'true';
}

