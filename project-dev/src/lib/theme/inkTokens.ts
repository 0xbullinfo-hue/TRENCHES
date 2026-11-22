/**
 * TRENCHLABS — Graphite × Mint Color System v1.0:
 * Single source of truth for Graphite × Mint design tokens and component recipes.
 */

export const GRAPHITE_SURFACES = {
  graphite950: '#09090C',
  graphite900: '#0E0E10',
  graphite850: '#121216',
  graphite800: '#16161A',
  graphite750: '#1C1C22',
  graphite700: '#22222A',
  graphite600: '#2E2E38',
  graphite500: '#4A4A56',
} as const;

export const INK_SURFACES = {
  ink950: GRAPHITE_SURFACES.graphite950,
  ink900: GRAPHITE_SURFACES.graphite900,
  ink850: GRAPHITE_SURFACES.graphite800,
  ink800: GRAPHITE_SURFACES.graphite750,
  ink750: GRAPHITE_SURFACES.graphite750,
  ink700: GRAPHITE_SURFACES.graphite700,
  ink600: GRAPHITE_SURFACES.graphite600,
  ink500: GRAPHITE_SURFACES.graphite500,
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
  inverse: '#0E0E10',
} as const;

export const INK_STATUS_COLORS = {
  success: MINT_PALETTE.mint400,
  warning: '#F5B850',
  error: '#F87171',
  info: '#5BA9E8',
} as const;

export const INK_FOCUS_RING =
  'focus:outline-none focus:ring-2 focus:ring-focus focus:ring-offset-2 focus:ring-offset-canvas';

export const INK_TYPOGRAPHY = {
  workspaceTitle: 'font-sans text-workspace-title text-text-primary tracking-tight',
  sectionTitle: 'font-sans text-section-title text-text-primary tracking-tight',
  body: 'font-sans text-research-body text-text-secondary leading-relaxed',
  meta: 'font-mono text-research-meta text-text-tertiary tabular-nums',
  statusToken: 'font-mono text-[11px] font-semibold uppercase tracking-wider tabular-nums',
} as const;

export const INK_LAYOUT = {
  pageShell: 'bg-canvas text-text-primary min-h-screen',
  workspacePadding: 'p-4 sm:p-6',
  container: 'max-w-terminal mx-auto w-full px-4 sm:px-6',
  card: 'bg-surface border border-default rounded-card',
  cardElevated: 'bg-elevated border border-default rounded-card',
  header: 'h-16 bg-canvas border-b border-default',
  sidebarContainer: 'bg-canvas border-r border-default',
  sidebarItemDefault:
    'min-h-[44px] rounded-input px-3 text-sm font-medium text-text-secondary hover:bg-elevated hover:text-text-primary transition-colors ' +
    INK_FOCUS_RING,
  sidebarItemActive:
    'min-h-[44px] rounded-input px-3 text-sm font-semibold text-mint-400 bg-elevated border-l-2 border-accent transition-colors ' +
    INK_FOCUS_RING,
} as const;

export const INK_BUTTON_RECIPES = {
  base:
    'inline-flex items-center justify-center rounded-input font-sans transition-colors duration-150 select-none disabled:cursor-not-allowed ' +
    INK_FOCUS_RING,
  sizes: {
    sm: 'h-10 px-3.5 text-xs gap-1.5',
    md: 'h-10 px-4 text-sm gap-2',
    lg: 'h-12 px-6 text-sm gap-2.5',
    hero: 'h-12 px-6 sm:px-7 text-sm sm:text-base gap-2.5',
  },
  variants: {
    primary: 'bg-mint-400 text-text-inverse font-semibold border-none hover:bg-mint-500 active:bg-mint-600 disabled:bg-mint-800 disabled:text-graphite-500', // primary button
    secondary:
      'bg-transparent text-mint-400 font-medium border border-accent hover:bg-mint-900/40 hover:border-mint-500 active:bg-mint-900/60 disabled:text-graphite-500 disabled:border-graphite-600',
    ghost:
      'bg-transparent text-text-secondary border-none hover:bg-elevated hover:text-text-primary active:bg-elevated disabled:text-text-disabled',
    danger:
      'bg-transparent text-status-error border border-status-error/30 hover:bg-status-error/10 active:bg-status-error/20 disabled:text-graphite-500 disabled:border-graphite-600',
  },
} as const;

export const INK_INPUT_RECIPES = {
  base:
    'h-10 w-full rounded-input bg-input border border-default px-3 font-mono text-xs text-text-primary placeholder:text-graphite-500 transition-colors duration-150 focus:border-accent disabled:cursor-not-allowed disabled:opacity-50 ' +
    INK_FOCUS_RING,
  error:
    'border-status-error focus:border-status-error focus:ring-status-error text-text-primary',
  helpText: 'font-sans text-xs text-text-tertiary mt-1',
  errorText: 'font-sans text-xs text-status-error mt-1',
} as const;

export const INK_BADGE_RECIPES = {
  base: 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-badge font-mono text-[10px] font-semibold uppercase tracking-[0.05em]',
  variants: {
    neutral: 'border border-graphite-600 bg-graphite-750 text-text-tertiary',
    success: 'border border-mint-700 bg-mint-900/40 text-mint-300',
    warning: 'border border-status-warning/40 bg-status-warning/10 text-status-warning',
    error: 'border border-status-error/40 bg-status-error/10 text-status-error',
    info: 'border border-status-info/40 bg-status-info/10 text-status-info',
  },
} as const;
