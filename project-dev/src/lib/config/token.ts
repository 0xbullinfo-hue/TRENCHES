/**
 * Central TRENCHLABS public meme token configuration.
 *
 * Fail-closed guarantee:
 * - When `contractAddress` or `pumpFunUrl` is empty or invalid, public Copy CA
 *   and Buy on Pump.fun actions MUST stay disabled and show a deliberate
 *   unlaunched / awaiting-deployment notice instead of fake or placeholder values.
 */

const SOLANA_MINT_REGEX = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/**
 * Central launch stage switch.
 * Defaults to PRE_LAUNCH until POST_LAUNCH is explicitly activated in configuration.
 * Never activates automatically from dates or timers.
 */
export type LaunchStage = 'PRE_LAUNCH' | 'POST_LAUNCH';

export const LAUNCH_STAGE: LaunchStage =
  typeof process !== 'undefined' && process.env.NEXT_PUBLIC_LAUNCH_STAGE === 'POST_LAUNCH'
    ? 'POST_LAUNCH'
    : 'PRE_LAUNCH';

export const PRE_LAUNCH = LAUNCH_STAGE === 'PRE_LAUNCH';
export const POST_LAUNCH = !PRE_LAUNCH;

const rawContractAddress =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_TOKEN_CA?.trim()) || '';
const rawPumpFunUrl =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_TOKEN_PUMP_URL?.trim()) || '';
const rawTokenTicker =
  (typeof process !== 'undefined' && process.env.NEXT_PUBLIC_TOKEN_TICKER?.trim()) || '';

export const tokenConfig = {
  ticker: rawTokenTicker,
  name: 'Greg the Grinding Goat',
  chain: 'Solana',
  contractAddress: rawContractAddress,
  pumpFunUrl: rawPumpFunUrl,
} as const;

export function isValidContractAddress(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.includes('...') || trimmed.toUpperCase().includes('PASTE')) return false;
  return SOLANA_MINT_REGEX.test(trimmed);
}

export function isValidPumpFunUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === 'https:' &&
      (host === 'pump.fun' || host === 'www.pump.fun' || host.endsWith('.pump.fun')) &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export interface TokenLaunchState {
  isContractLive: boolean;
  isBuyLive: boolean;
  displayCa: string;
  shortCa: string | null;
  pumpFunUrl: string | null;
  statusLabel: string;
  statusDescription: string;
}

export function getTokenLaunchState(config = tokenConfig): TokenLaunchState {
  const validCa = isValidContractAddress(config.contractAddress);
  const resolvedPumpUrl = isValidPumpFunUrl(config.pumpFunUrl)
    ? config.pumpFunUrl.trim()
    : '';
  const isBuyLive = validCa && Boolean(resolvedPumpUrl);

  return {
    isContractLive: validCa,
    isBuyLive,
    displayCa: validCa ? config.contractAddress.trim() : 'UNPUBLISHED — EXP01 LAUNCH PENDING',
    shortCa: validCa
      ? `${config.contractAddress.trim().slice(0, 6)}...${config.contractAddress.trim().slice(-6)}`
      : null,
    pumpFunUrl: isBuyLive ? resolvedPumpUrl : null,
    statusLabel: isBuyLive ? 'EXP01 LIVE' : 'EXP01 // LAUNCHING',
    statusDescription: validCa
      ? 'Official Solana contract verified in TRENCHLABS config.'
      : 'Official Solana contract address will appear here only at verified EXP01 deployment. Never trust unverified links in DMs.',
  };
}
