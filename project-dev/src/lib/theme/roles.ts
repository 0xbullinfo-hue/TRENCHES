/**
 * Semantic Tailwind role classes aligned with `tailwind.config.ts` design tokens.
 */
export const roles = {
  pageBackground: 'bg-canvas',
  cardBackground: 'bg-surface',
  cardBorder: 'border-default',
  divider: 'border-default',
  primaryText: 'text-text-primary',
  secondaryText: 'text-text-secondary',
  tertiaryText: 'text-text-tertiary',
  primaryAction: 'bg-mint-400 text-text-inverse hover:bg-mint-500', // primary button
  signalAccent: 'text-mint-400',
  communityAccent: 'text-mint-400',
  success: 'text-status-success',
  danger: 'text-status-error',
  warning: 'text-status-warning',
  focusRing:
    'focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2 focus:ring-offset-canvas',
} as const;

export type RoleKey = keyof typeof roles;
