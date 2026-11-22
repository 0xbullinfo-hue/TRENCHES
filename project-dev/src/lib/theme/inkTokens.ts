/**
 * TRENCHLABS — Definitive Master Patch v1.0 (Part 3):
 * Single source of truth for Ink Navy x Mint Green design tokens and component recipes.
 */

export const INK_SURFACES = {
  ink950: '#060D17',
  ink900: '#0A1628',
  ink850: '#0D1B30',
  ink800: '#101F38',
  ink750: '#142640',
  ink700: '#1A2E4D',
  ink600: '#243B5C',
  ink500: '#3A5170',
} as const;

export const MINT_PALETTE = {
  mint50: '#E8FFF7',
  mint100: '#C4FFE9',
  mint200: '#9BFAD5',
  mint300: '#6FF0BE',
  mint400: '#4BE5A8',
  mint500: '#2BD696',
  mint600: '#1DB47C',
  mint700: '#169165',
  mint800: '#0F6E4D',
  mint900: '#094B34',
} as const;

export const INK_TEXT_COLORS = {
  primary: '#E0F5EC',
  accent: '#4BE5A8',
  secondary: '#8DB8A8',
  tertiary: '#6A9686',
  disabled: '#3F5A50',
  inverse: '#0A1628',
} as const;

export const INK_STATUS_COLORS = {
  success: MINT_PALETTE.mint400,
  warning: '#F5B850',
  error: '#F87171',
  info: '#5BA9E8',
} as const;

export const INK_FOCUS_RING =
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-mint-400 focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900';

export const INK_TYPOGRAPHY = {
  workspaceTitle: 'font-sans text-workspace-title text-tl-primary tracking-tight',
  sectionTitle: 'font-sans text-section-title text-tl-primary tracking-tight',
  body: 'font-sans text-research-body text-tl-secondary leading-relaxed',
  meta: 'font-mono text-research-meta text-tl-tertiary tabular-nums',
  statusToken: 'font-mono text-[11px] font-semibold uppercase tracking-wider tabular-nums',
} as const;

export const INK_LAYOUT = {
  pageShell: 'bg-ink-900 text-tl-primary min-h-screen',
  workspacePadding: 'p-4 sm:p-6', // 24px desktop padding per Part 3.4
  container: 'max-w-terminal mx-auto w-full px-4 sm:px-6',
  card: 'bg-ink-850 border border-ink-700 rounded-xl shadow-none',
  cardElevated: 'bg-ink-800 border border-ink-600 rounded-xl shadow-none',
  header: 'h-16 bg-ink-900/95 backdrop-blur-sm border-b border-ink-700',
  sidebarContainer: 'bg-ink-900 border-r border-ink-700',
  sidebarItemDefault:
    'min-h-[44px] rounded-lg px-3 text-sm font-medium text-tl-secondary hover:bg-ink-800 hover:text-tl-primary border border-transparent transition-colors ' +
    INK_FOCUS_RING,
  sidebarItemActive:
    'min-h-[44px] rounded-lg px-3 text-sm font-semibold text-mint-400 bg-ink-800 border border-ink-600 transition-colors ' +
    INK_FOCUS_RING,
} as const;

export const INK_BUTTON_RECIPES = {
  base:
    'inline-flex items-center justify-center rounded-lg font-sans font-semibold transition-colors duration-150 select-none shadow-none disabled:cursor-not-allowed disabled:opacity-50 ' +
    INK_FOCUS_RING,
  sizes: {
    sm: 'h-10 px-3.5 text-xs gap-1.5', // 40px dashboard control
    md: 'h-11 px-4 text-sm gap-2', // 44px touch-friendly dashboard button
    lg: 'h-12 px-6 text-sm gap-2.5', // 48px landing primary CTA
    hero: 'h-12 sm:h-14 px-6 sm:px-7 text-sm sm:text-base gap-2.5', // 48-56px hero CTA
  },
  variants: {
    primary: 'bg-mint-400 text-tl-inverse hover:bg-mint-300',
    secondary:
      'bg-ink-800 border border-ink-600 text-tl-primary hover:border-mint-500 hover:bg-ink-750',
    ghost: 'bg-transparent text-tl-secondary hover:bg-ink-800 hover:text-tl-primary',
    danger: 'bg-status-error/15 border border-status-error/40 text-status-error hover:bg-status-error/25',
  },
} as const;

export const INK_INPUT_RECIPES = {
  base:
    'h-10 w-full rounded-lg bg-ink-850 border border-ink-600 px-3 font-mono text-xs text-tl-primary placeholder:text-tl-tertiary shadow-none transition-colors duration-150 focus:border-mint-400 disabled:cursor-not-allowed disabled:opacity-50 ' +
    INK_FOCUS_RING,
  error:
    'border-status-error focus:border-status-error focus-visible:ring-status-error text-tl-primary',
  helpText: 'font-sans text-xs text-tl-tertiary mt-1',
  errorText: 'font-sans text-xs text-status-error mt-1',
} as const;

export const INK_BADGE_RECIPES = {
  base: 'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide',
  variants: {
    neutral: 'bg-ink-800 border border-ink-600 text-tl-secondary',
    success: 'bg-mint-900/50 border border-mint-700/60 text-mint-400',
    warning: 'bg-status-warning/15 border border-status-warning/40 text-status-warning',
    error: 'bg-status-error/15 border border-status-error/40 text-status-error',
    info: 'bg-status-info/15 border border-status-info/40 text-status-info',
  },
} as const;
