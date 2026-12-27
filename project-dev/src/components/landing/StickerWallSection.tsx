import React from 'react';
import Image from 'next/image';
import { Download } from 'lucide-react';

interface StickerItem {
  id: string;
  label: string;
  imageSrc: string;
  filename: string;
}

const GREG_STICKERS: ReadonlyArray<StickerItem> = [
  { id: 'wagmi', label: 'WAGMI? MORE LIKE GMI.', imageSrc: '/images/brand/stickers/01-wagmi.webp', filename: 'greg-wagmi-gmi.webp' },
  { id: 'climbed', label: 'I CHECKED. I CLIMBED. I COFFEE.', imageSrc: '/images/brand/stickers/02-climbed.webp', filename: 'greg-checked-climbed-coffee.webp' },
  { id: 'trench', label: 'TRENCH OR NOTHING', imageSrc: '/images/brand/stickers/03-trench.webp', filename: 'greg-trench-or-nothing.webp' },
  { id: 'we-climb', label: 'WE CLIMB BABY', imageSrc: '/images/brand/stickers/04-we-climb.webp', filename: 'greg-we-climb-baby.webp' },
  { id: 'check-rock', label: 'CHECK THE ROCK', imageSrc: '/images/brand/stickers/05-check.webp', filename: 'greg-check-the-rock.webp' },
  { id: 'gm-grind', label: 'GM. GRIND LATER.', imageSrc: '/images/brand/stickers/06-gm-grind.webp', filename: 'greg-gm-grind-later.webp' },
  { id: 'hodl-grinding', label: "HODL? THAT'S JUST GRINDING.", imageSrc: '/images/brand/stickers/07-hodl.webp', filename: 'greg-hodl-grinding.webp' },
  { id: 'not-panic', label: 'NOT PANIC. POSITION.', imageSrc: '/images/brand/stickers/08-position.webp', filename: 'greg-not-panic-position.webp' },
];

export const StickerWallSection: React.FC = () => {
  return (
    <section
      id="stickers"
      aria-labelledby="sticker-wall-heading"
      className="py-16 sm:py-20 bg-[#F7F0D9] text-[#142015] border-b border-[#263B2A]/20 scroll-mt-20"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <h2 id="sticker-wall-heading" className="heading-display text-4xl sm:text-5xl text-[#142015]">
            STICKER <span className="text-[#E67E22]">WALL</span>
          </h2>
          <p className="font-sans text-sm sm:text-base text-[#465547] md:whitespace-nowrap">
            Save any Greg reaction cleanly for your group chat and posts.
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
          {GREG_STICKERS.map((sticker) => (
            <figure
              key={sticker.id}
              className="rounded-[16px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker overflow-hidden flex flex-col"
            >
              <div className="aspect-square w-full bg-[#F7F0D9] overflow-hidden border-b border-[#263B2A]/20">
                <Image
                  src={sticker.imageSrc}
                  alt={`Greg comic sticker: ${sticker.label}`}
                  width={640}
                  height={640}
                  sizes="(max-width: 1023px) 46vw, 23vw"
                  className="w-full h-full object-cover block"
                />
              </div>
              <figcaption className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#FFFDF2]">
                <span className="font-marker text-xs sm:text-[13px] tracking-[0.02em] text-[#142015] truncate">
                  {sticker.label}
                </span>
                <a
                  href={sticker.imageSrc}
                  download={sticker.filename}
                  aria-label={`Download sticker ${sticker.label}`}
                  className="inline-flex items-center justify-center w-8 h-8 rounded-[8px] bg-[#EEE8D4] hover:bg-[#E67E22] text-[#142015] border border-[#263B2A]/25 transition-colors shrink-0 tl-focus-ring"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
};
