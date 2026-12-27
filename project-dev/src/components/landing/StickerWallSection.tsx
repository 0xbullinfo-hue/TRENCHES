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
  { id: 'dyor', label: 'DYOR OR CRY.', imageSrc: '/images/brand/stickers/09-dyor.webp', filename: 'greg-dyor-or-cry.webp' },
  { id: 'buy-dip', label: 'BUY THE DIP. TOUCH ROCK.', imageSrc: '/images/brand/stickers/10-buy-dip.webp', filename: 'greg-buy-the-dip.webp' },
  { id: 'not-today', label: 'NOT TODAY, DEV.', imageSrc: '/images/brand/stickers/11-not-today.webp', filename: 'greg-not-today-dev.webp' },
  { id: 'diamond', label: 'DIAMOND HOOVES.', imageSrc: '/images/brand/stickers/12-diamond.webp', filename: 'greg-diamond-hooves.webp' },
  { id: 'early', label: 'STILL EARLY.', imageSrc: '/images/brand/stickers/13-early.webp', filename: 'greg-still-early.webp' },
  { id: 'sleep', label: 'SLEEP IS BEARISH.', imageSrc: '/images/brand/stickers/14-sleep.webp', filename: 'greg-sleep-is-bearish.webp' },
  { id: 'copium', label: 'PURE COPIUM.', imageSrc: '/images/brand/stickers/15-copium.webp', filename: 'greg-pure-copium.webp' },
  { id: 'conviction', label: 'ZERO CHILL. FULL CONVICTION.', imageSrc: '/images/brand/stickers/16-conviction.webp', filename: 'greg-full-conviction.webp' },
  { id: 'pip-dreams', label: 'TINY GOAT. BIG DREAMS.', imageSrc: '/images/brand/stickers/17-pip-dreams.webp', filename: 'greg-pip-big-dreams.webp' },
  { id: 'herd-blink', label: "HERD DON'T BLINK.", imageSrc: '/images/brand/stickers/18-herd-blink.webp', filename: 'greg-herd-dont-blink.webp' },
  { id: 'dev-did', label: 'DEV DID SOMETHING?', imageSrc: '/images/brand/stickers/19-dev-did.webp', filename: 'greg-dev-did-something.webp' },
  { id: 'up-only', label: 'UP ONLY. NO SHORTCUTS.', imageSrc: '/images/brand/stickers/20-up-only.webp', filename: 'greg-up-only.webp' },
  { id: 'fade-noise', label: 'FADE THE NOISE.', imageSrc: '/images/brand/stickers/21-fade-noise.webp', filename: 'greg-fade-the-noise.webp' },
  { id: 'sealed', label: 'SEALED. NOT SORRY.', imageSrc: '/images/brand/stickers/22-sealed.webp', filename: 'greg-sealed-not-sorry.webp' },
  { id: 'ngmi', label: "DIDN'T CHECK? NGMI.", imageSrc: '/images/brand/stickers/23-ngmi.webp', filename: 'greg-didnt-check-ngmi.webp' },
  { id: 'comfy-chart', label: 'CHART LOOKS COMFY.', imageSrc: '/images/brand/stickers/24-comfy-chart.webp', filename: 'greg-chart-comfy.webp' },
  { id: 'contract-ok', label: 'CONTRACT? CHECKED IT.', imageSrc: '/images/brand/stickers/25-contract-ok.webp', filename: 'greg-contract-checked.webp' },
  { id: 'wen-moon', label: 'WEN MOON? CHECK MAP.', imageSrc: '/images/brand/stickers/26-wen-moon.webp', filename: 'greg-wen-moon-map.webp' },
  { id: 'red-candle', label: 'RED CANDLE? SIP COFFEE.', imageSrc: '/images/brand/stickers/27-red-candle.webp', filename: 'greg-red-candle-coffee.webp' },
  { id: 'send-it', label: 'SEND IT UP THE ROCK.', imageSrc: '/images/brand/stickers/28-send-it.webp', filename: 'greg-send-it-rock.webp' },
  { id: 'no-leaks', label: 'NO LEAKS. JUST LAB.', imageSrc: '/images/brand/stickers/29-no-leaks.webp', filename: 'greg-no-leaks-lab.webp' },
  { id: 'built-diff', label: 'BUILT DIFFERENT.', imageSrc: '/images/brand/stickers/30-built-diff.webp', filename: 'greg-built-different.webp' },
  { id: 'first-coffee', label: 'FIRST COFFEE. THEN CLIMB.', imageSrc: '/images/brand/stickers/31-first-coffee.webp', filename: 'greg-first-coffee-climb.webp' },
  { id: 'one-herd', label: 'ONE HERD. ONE ROCK.', imageSrc: '/images/brand/stickers/32-one-herd.webp', filename: 'greg-one-herd-one-rock.webp' },
];

export const StickerWallSection: React.FC = () => {
  return (
    <section
      id="stickers"
      aria-labelledby="sticker-wall-heading"
      className="py-14 sm:py-18 bg-[#F7F0D9] text-[#142015] border-b border-[#263B2A]/20 scroll-mt-20"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <h2 id="sticker-wall-heading" className="heading-display text-4xl sm:text-5xl text-[#142015]">
            STICKER <span className="text-[#E67E22]">WALL</span>
          </h2>
          <p className="font-sans text-sm sm:text-base text-[#465547] md:whitespace-nowrap">
            Save any Greg reaction cleanly for your group chat and posts.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-2.5 sm:gap-3">
          {GREG_STICKERS.map((sticker) => (
            <figure
              key={sticker.id}
              className="rounded-[12px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker overflow-hidden flex flex-col"
            >
              <div className="aspect-square w-full bg-[#F7F0D9] overflow-hidden border-b border-[#263B2A]/20">
                <Image
                  src={sticker.imageSrc}
                  alt={`Greg comic sticker: ${sticker.label}`}
                  width={640}
                  height={640}
                  sizes="(max-width: 639px) 45vw, (max-width: 1023px) 22vw, 12vw"
                  className="w-full h-full object-cover block"
                />
              </div>
              <figcaption className="px-2 py-1.5 flex items-center justify-between gap-1.5 bg-[#FFFDF2]">
                <span className="font-marker text-[11px] leading-tight tracking-[0.01em] text-[#142015] truncate">
                  {sticker.label}
                </span>
                <a
                  href={sticker.imageSrc}
                  download={sticker.filename}
                  aria-label={`Download sticker ${sticker.label}`}
                  className="inline-flex items-center justify-center w-6 h-6 rounded-[6px] bg-[#EEE8D4] hover:bg-[#E67E22] text-[#142015] border border-[#263B2A]/25 transition-colors shrink-0 tl-focus-ring"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                </a>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
};
