/**
 * Neutralizes legacy access-token tickers in persisted campaign text so deprecated
 * token symbols are never displayed in UI components.
 *
 * Presentation-only transformation: never use for mint addresses or contract verification.
 */
export function formatTokenTicker(value: string): string {
  return value.replace(/\$(?:GENESIS|H42)\b/gi, 'Tokens');
}

