import React from 'react';
import Image from 'next/image';
import { BookOpen } from 'lucide-react';
import type { PublishableEpisode } from '@/lib/experiments/comics';

export interface ComicEpisodeProps {
  code: string;
  publishable: PublishableEpisode | null;
  outcomeLabel?: string | null;
}

export const ComicEpisode: React.FC<ComicEpisodeProps> = ({
  code,
  publishable,
  outcomeLabel,
}) => {
  if (!publishable) {
    return (
      <section
        aria-labelledby="exp-comic-heading"
        className="rounded-[14px] border border-dashed border-[#263B2A]/35 bg-[#EEE8D4] p-8 text-center space-y-2"
      >
        <BookOpen className="w-7 h-7 text-[#667365] mx-auto" aria-hidden="true" />
        <h2 id="exp-comic-heading" className="heading-section text-xl text-[#142015]">
          Episode in production
        </h2>
        <p className="font-sans text-sm text-[#465547] max-w-md mx-auto">
          One token. One character. One story. Sixteen panels. {code}&apos;s comic publishes after review.
        </p>
      </section>
    );
  }

  const { episode, outdatedNarrative } = publishable;
  const { character, cover, cards } = episode;

  return (
    <div className="space-y-8">
      {/* Section B — Cover & Character Introduction */}
      <section
        aria-labelledby="exp-comic-heading"
        className="rounded-[14px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker overflow-hidden"
      >
        <div className="grid grid-cols-1 md:grid-cols-2">
          <div className="bg-[#EEE8D4] border-b md:border-b-0 md:border-r border-[#263B2A]/20">
            <Image
              src={cover.imageSrc}
              alt={cover.alt}
              width={800}
              height={800}
              className="w-full h-full object-cover block"
            />
          </div>
          <div className="p-6 flex flex-col justify-center gap-4">
            <div className="space-y-1">
              <p className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#E67E22]">
                {code} Episode
              </p>
              <h2 id="exp-comic-heading" className="heading-display text-2xl sm:text-3xl text-[#142015]">
                {episode.episodeTitle}
              </h2>
            </div>

            <div className="space-y-2 border-t border-[#263B2A]/15 pt-3">
              <p className="font-mono text-xs font-bold uppercase tracking-[0.06em] text-[#142015]">
                Starring: {character.name}
              </p>
              <p className="font-sans text-sm text-[#465547] leading-relaxed">
                {character.personality}
              </p>
              {character.distinctiveFeatures.length > 0 ? (
                <ul className="list-disc pl-5 space-y-1 font-sans text-xs text-[#465547]">
                  {character.distinctiveFeatures.map((feature, idx) => (
                    <li key={`${character.id}-feature-${idx}`}>{feature}</li>
                  ))}
                </ul>
              ) : null}
              <p className="font-sans text-xs text-[#667365]">
                <span className="font-bold text-[#142015]">Motivation:</span> {character.motivation}
              </p>
            </div>
          </div>
        </div>
      </section>

      {outdatedNarrative ? (
        <div
          role="note"
          className="rounded-[12px] bg-[#FCECD8] border border-[#C96A16]/45 px-4 py-3 font-sans text-sm text-[#6E2F06]"
        >
          This story was written while the experiment was live. Final record:{' '}
          <strong className="font-bold text-[#142015]">
            {outcomeLabel || 'Closed'}
          </strong>
          .
        </div>
      ) : null}

      {/* Card jump navigation */}
      <nav aria-label="Comic card navigation" className="flex flex-wrap gap-2">
        {cards.map((card) => {
          const startPanel = (card.index - 1) * 4 + 1;
          const endPanel = startPanel + 3;
          return (
            <a
              key={`jump-${card.index}`}
              href={`#card-${card.index}`}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-[#FFFDF2] hover:bg-[#EEE8D4] border border-[#263B2A]/30 font-mono text-[11px] font-bold uppercase text-[#142015] transition-colors tl-focus-ring"
            >
              <span>Card 0{card.index}</span>
              <span className="text-[#667365]">
                {startPanel}–{endPanel}
              </span>
            </a>
          );
        })}
      </nav>

      {/* Section C — Four Sequential Comic Cards × Four Panels */}
      <div className="space-y-8">
        {cards.map((card) => {
          const startPanel = (card.index - 1) * 4 + 1;
          const endPanel = startPanel + 3;
          const headingId = `card-${card.index}-heading`;
          return (
            <section
              key={`card-${card.index}`}
              id={`card-${card.index}`}
              aria-labelledby={headingId}
              className="rounded-[16px] bg-[#FFFDF2] border-2 border-[#263B2A] shadow-sticker p-5 space-y-4 scroll-mt-24"
            >
              <header className="border-b border-[#263B2A]/15 pb-3">
                <h3 id={headingId} className="heading-section text-xl sm:text-2xl text-[#142015]">
                  Card 0{card.index} — {card.title} · Panels {startPanel}–{endPanel}
                </h3>
              </header>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {card.panels.map((panel) => (
                  <figure
                    key={`panel-${panel.number}`}
                    className="rounded-[12px] bg-[#F7F0D9] border border-[#263B2A]/30 overflow-hidden flex flex-col"
                  >
                    <div className="relative bg-[#EEE8D4] border-b border-[#263B2A]/20">
                      <span className="absolute top-2 left-2 z-10 inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-full bg-[#142015] text-[#FFFDF2] font-mono text-[11px] font-bold">
                        {panel.number}
                      </span>
                      <Image
                        src={panel.imageSrc}
                        alt={panel.alt}
                        width={640}
                        height={640}
                        className="w-full h-auto aspect-square object-cover block"
                      />
                    </div>
                    <figcaption className="p-3 space-y-1.5 text-sm">
                      {panel.caption ? (
                        <p className="font-sans text-xs font-semibold text-[#465547]">
                          {panel.caption}
                        </p>
                      ) : null}
                      {panel.dialogue && panel.dialogue.length > 0 ? (
                        <ul className="space-y-1">
                          {panel.dialogue.map((line, lineIdx) => (
                            <li key={`panel-${panel.number}-line-${lineIdx}`} className="font-sans text-xs text-[#142015]">
                              <span className="font-bold uppercase tracking-wide">{line.speaker}:</span>{' '}
                              {line.line}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};
