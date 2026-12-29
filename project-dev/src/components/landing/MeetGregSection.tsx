import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

interface LorePanel {
  number: string;
  title: string;
  caption: string;
  imageSrc: string;
  imageAlt: string;
}

const MEET_GREG_PANELS: ReadonlyArray<LorePanel> = [
  {
    number: '01',
    title: 'THE GRIND',
    caption: 'Up before the market. Coffee in hoof. Eyes on the rock. Always.',
    imageSrc: '/images/brand/panels/01-grind.webp',
    imageAlt:
      'Greg sitting calmly on a camp crate in misty mountain trenches holding a steaming goat-emblem coffee mug',
  },
  {
    number: '02',
    title: 'THE MINDSET',
    caption: "Greg doesn't ape blind. He checks the risk, the terrain — then moves.",
    imageSrc: '/images/brand/panels/02-mindset.webp',
    imageAlt:
      'Greg seated on a boulder studying a topographic field map while glancing up at a distant jagged summit',
  },
  {
    number: '03',
    title: 'THE MISSION',
    caption: 'Climb the only rock that matters. Slow. Steady. Together — no shortcuts.',
    imageSrc: '/images/brand/panels/03-mission.webp',
    imageAlt:
      'Greg hiking steadily uphill on a steep stone ridge using field binoculars to scout an orange summit flag',
  },
  {
    number: '04',
    title: 'THE VIBE',
    caption: 'Trench or nothing. No FOMO. No panic. Just position and patience.',
    imageSrc: '/images/brand/panels/04-vibe.webp',
    imageAlt:
      'Greg relaxing calmly inside a canvas hammock between pines wearing dark sunglasses under his helmet with coffee',
  },
];

export const MeetGregSection: React.FC = () => {
  return (
    <section
      id="about"
      aria-labelledby="meet-greg-heading"
      className="py-16 sm:py-20 bg-[#F7F0D9] text-[#142015] border-b border-[#263B2A]/20 scroll-mt-20"
    >
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <h2 id="meet-greg-heading" className="heading-display text-4xl sm:text-5xl text-[#142015]">
            MEET <span className="text-[#E67E22]">GREG</span>
          </h2>
          <p className="font-sans text-sm sm:text-base text-[#465547] max-w-md leading-relaxed">
            Not an ape. Not a degen. Just a goat built different — grinding in the trenches while others panic.
          </p>
        </div>

        {/* 4 Comic Panels — clean cards without duplicated pill bars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {MEET_GREG_PANELS.map((panel) => (
            <article
              key={panel.number}
              className="rounded-[16px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker overflow-hidden flex flex-col"
            >
              <div className="aspect-square w-full bg-[#F7F0D9] border-b border-[#263B2A]/20 overflow-hidden">
                <Image
                  src={panel.imageSrc}
                  alt={panel.imageAlt}
                  width={768}
                  height={768}
                  sizes="(max-width: 639px) 92vw, (max-width: 1023px) 46vw, 24vw"
                  className="w-full h-full object-cover block"
                />
              </div>

              <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between space-y-2">
                <h3 className="heading-section text-xl text-[#142015]">
                  <span className="text-[#142015] font-mono text-base mr-2">{panel.number}</span>
                  {panel.title}
                </h3>
                <p className="font-sans text-xs sm:text-sm text-[#465547] leading-relaxed">
                  {panel.caption}
                </p>
              </div>
            </article>
          ))}
        </div>

        {/* #the-rock Narrative Card + Fitted Climb Artwork with Ascending MCAP Milestones */}
        <div
          id="the-rock"
          className="scroll-mt-24 rounded-[16px] bg-[#EEE8D4] border-2 border-[#263B2A] shadow-sticker overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
        >
          <div className="lg:col-span-5 p-6 sm:p-8 lg:p-10 flex flex-col justify-center items-start gap-4">
            <h2 className="heading-display text-3xl sm:text-4xl text-[#142015]">
              ONE ROCK AT A TIME. <span className="text-[#E67E22]">NO SHORTCUTS.</span>
            </h2>
            <p className="font-sans text-sm sm:text-base text-[#465547] leading-relaxed">
              The Rock represents fifty public TRENCHLABS experiments queued in plain sight. Greg leads the pace while Pip — the kid goat in the blue cap — climbs alongside the Herd with lanterns lit.
            </p>
            <div className="pt-2">
              <Link
                href="/experiments"
                className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-[10px] bg-[#142015] hover:bg-[#263B2A] text-[#FFFDF2] font-heading text-xs tracking-[0.5px] uppercase transition-colors tl-focus-ring shrink-0"
              >
                <span>Inspect All 50 Experiments</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* The Rock Climb Artwork fitted cleanly to card (all milestones etched naturally into rock & moon) */}
          <div className="lg:col-span-7 relative w-full aspect-[4/3] lg:aspect-auto lg:min-h-[440px] border-t lg:border-t-0 lg:border-l border-[#263B2A]/20 bg-[#F7F0D9] overflow-hidden">
            <Image
              src="/images/brand/the-rock-climb.webp"
              alt="Greg climbing the massive granite peak labeled THE ROCK with 38K, 88K, 888K, and 1.8M lightly weathered into ascending rock steps toward a distant moon etched with 8.8M, while upright Pip leads a long trail of Herd followers up behind him"
              width={1200}
              height={900}
              sizes="(max-width: 1023px) 95vw, 56vw"
              className="w-full h-full object-cover object-center block select-none"
            />
          </div>
        </div>
      </div>
    </section>
  );
};
