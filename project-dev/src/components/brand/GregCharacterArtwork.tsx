import React from 'react';
import Image from 'next/image';
import { cn } from '@/components/ui/cn';

export type GregArtworkVariant =
  | 'portrait'
  | 'hero-desktop'
  | 'hero-mobile'
  | 'exp01-sealed'
  | 'expedition-summit';

const ARTWORK_SPECS: Record<
  GregArtworkVariant,
  { src: string; width: number; height: number; defaultAlt: string }
> = {
  portrait: {
    src: '/images/brand/greg/greg-portrait.webp',
    width: 768,
    height: 768,
    defaultAlt:
      'Greg the Goat wearing an olive military helmet and jacket, holding a coffee mug with the TRENCHLABS goat insignia inside an underground research bunker',
  },
  'hero-desktop': {
    src: '/images/brand/banners/hero-desktop.webp',
    width: 1280,
    height: 720,
    defaultAlt:
      'Greg the Goat in the foreground of the underground TRENCHLABS research bunker with fifty laboratory flasks highlighting EXP01 and a mountain goat herd climbing beyond the bunker archway',
  },
  'hero-mobile': {
    src: '/images/brand/mobile/hero-mobile.webp',
    width: 800,
    height: 1000,
    defaultAlt:
      'Close-up portrait of Greg the Goat in olive military helmet with his goat-insignia coffee mug and the green glowing EXP01 laboratory flask behind him',
  },
  'exp01-sealed': {
    src: '/images/brand/experiments/exp01-sealed.webp',
    width: 1120,
    height: 630,
    defaultAlt:
      'Sealed EXP01 laboratory containment vessel glowing softly green on a weathered wooden workbench beside a military crate and field research dossier',
  },
  'expedition-summit': {
    src: '/images/brand/expedition/expedition-summit.webp',
    width: 1120,
    height: 630,
    defaultAlt:
      'Greg the Goat carrying an expedition lantern and coffee mug while leading a herd of mountain goats up a rocky alpine ridge trail',
  },
};

export interface GregCharacterArtworkProps {
  variant: GregArtworkVariant;
  alt?: string;
  priority?: boolean;
  sizes?: string;
  className?: string;
  imgClassName?: string;
  framed?: boolean;
}

/**
 * Canonical image wrapper for all Greg the Goat & TRENCHLABS expedition artwork,
 * enforcing consistent comic-ink framing, zero distortion, and approved palette borders.
 */
export const GregCharacterArtwork: React.FC<GregCharacterArtworkProps> = ({
  variant,
  alt,
  priority = false,
  sizes = '100vw',
  className,
  imgClassName,
  framed = true,
}) => {
  const spec = ARTWORK_SPECS[variant];
  return (
    <div
      className={cn(
        'relative overflow-hidden bg-[#141615]',
        framed && 'rounded-card border border-[#5A6340]/70',
        className
      )}
    >
      <Image
        src={spec.src}
        alt={alt ?? spec.defaultAlt}
        width={spec.width}
        height={spec.height}
        sizes={sizes}
        priority={priority}
        className={cn('w-full h-full object-cover block select-none', imgClassName)}
      />
    </div>
  );
};
