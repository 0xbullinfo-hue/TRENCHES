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
    width: 800,
    height: 800,
    defaultAlt:
      'Greg the Goat wearing an olive military helmet with curved goat horns, long cream beard, olive jacket, and goat-insignia coffee mug',
  },
  'hero-desktop': {
    src: '/images/brand/banners/hero-desktop.webp',
    width: 1200,
    height: 900,
    defaultAlt:
      'Greg the Goat leading Pip and the mountain goat Herd uphill along the stone steps of The Rock toward the orange summit flag',
  },
  'hero-mobile': {
    src: '/images/brand/mobile/hero-mobile.webp',
    width: 900,
    height: 900,
    defaultAlt:
      'Greg the Goat at the front of the climb leading Pip and the Herd up the rocky staircase toward the summit flag',
  },
  'exp01-sealed': {
    src: '/images/brand/experiments/exp01-sealed.webp',
    width: 1120,
    height: 630,
    defaultAlt:
      'TRENCHLABS EXP01 laboratory containment vessel glowing softly green on a weathered wooden workbench beside a military crate and field research dossier',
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
