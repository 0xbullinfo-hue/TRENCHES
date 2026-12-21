export interface TierCardProps {
  name: 'Free' | 'Member' | 'Pro';
  priceLabel: string;
  subtitle: string;
  thresholdLabel?: string;
  thresholdNote?: string;
  features: string[];
  ctaLabel: string;
  ctaHref: string;
  ctaDisabled?: boolean;
  ctaTooltip?: string;
  ctaAction?: 'link' | 'connect-wallet';
  emphasized?: boolean;
  badge?: string;
}

