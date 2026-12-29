import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, History, Lock, ShieldCheck } from 'lucide-react';
import {
  getAllExperiments,
  type ExperimentStatus,
} from '@/lib/experiments/data';
import { getResolvedExperimentBySlug } from '@/server/experiments';
import { ExperimentFactSheet } from '@/components/experiments/ExperimentFactSheet';
import { ComicEpisode } from '@/components/experiments/ComicEpisode';
import { getTokenLaunchState, POST_LAUNCH, tokenConfig } from '@/lib/config/token';
import { canonicalUrl, isIndexableExperiment } from '@/lib/seo/config';
import { buildExperimentDetailJsonLd } from '@/lib/seo/structured-data';
import { JsonLd } from '@/components/seo/JsonLd';
import { StatusBadge, SurfaceCard, type StatusBadgeTone } from '@/components/ui';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const exp = await getResolvedExperimentBySlug(slug);
  if (!exp) {
    return {
      title: 'Experiment Not Found | TRENCHLABS',
      robots: { index: false, follow: false },
    };
  }

  const indexable = isIndexableExperiment(exp);
  const pageUrl = canonicalUrl(`/experiments/${exp.slug}`);
  const ogImage = canonicalUrl(exp.artworkSrc || '/images/brand/banners/hero-desktop.webp');

  return {
    title: `${exp.code} — ${exp.title} | TRENCHLABS`,
    description: exp.summary,
    alternates: {
      canonical: pageUrl,
    },
    robots: indexable
      ? { index: true, follow: true }
      : { index: false, follow: true },
    openGraph: {
      title: `${exp.code} — ${exp.title} | TRENCHLABS`,
      description: exp.summary,
      url: pageUrl,
      type: indexable ? 'article' : 'website',
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 900,
          alt: exp.artworkAlt || `${exp.code} — ${exp.title}`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${exp.code} — ${exp.title} | TRENCHLABS`,
      description: exp.summary,
      images: [ogImage],
    },
  };
}

const BADGE_MAP: Record<ExperimentStatus, { label: string; tone: StatusBadgeTone }> = {
  LIVE: { label: 'LIVE', tone: 'live' },
  IN_PROGRESS: { label: 'PREPARING', tone: 'in_progress' },
  SEALED: { label: 'SEALED', tone: 'sealed' },
  LOCKED: { label: 'LOCKED', tone: 'sealed' },
};

function formatEventDateUtc(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso || 'Unknown time';
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

export default async function ExperimentDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const exp = await getResolvedExperimentBySlug(slug);
  if (!exp) {
    notFound();
  }

  const all = getAllExperiments();
  const currentIdx = all.findIndex((item) => item.slug === exp.slug);
  const prevExp = currentIdx > 0 ? all[currentIdx - 1] : null;
  const nextExp = currentIdx >= 0 && currentIdx < all.length - 1 ? all[currentIdx + 1] : null;
  const tokenState = getTokenLaunchState();
  const badge = BADGE_MAP[exp.status];
  const isLocked = exp.status === 'LOCKED';

  return (
    <div className="py-10 sm:py-14 bg-[#F7F0D9] text-[#142015] min-h-[75vh]">
      <JsonLd data={buildExperimentDetailJsonLd(exp)} />

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/experiments"
            className="inline-flex items-center gap-2 font-sans text-xs font-bold uppercase tracking-wide text-[#142015] hover:text-[#E67E22] transition-colors rounded tl-focus-ring"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to All 50 Experiments</span>
          </Link>
          <span className="font-mono text-xs font-bold uppercase text-[#667365]">
            SLOT {String(exp.number).padStart(2, '0')} OF 50
          </span>
        </div>

        <article>
          <SurfaceCard variant="sticker" padding="lg" className="space-y-6">
            <header className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="font-mono text-xs font-bold uppercase tracking-[0.08em] text-[#142015]">
                  {exp.code}
                </p>
                <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
              </div>

              <div className="space-y-2">
                <h1 className="heading-display text-3xl sm:text-5xl text-[#142015]">
                  {exp.code} — {exp.title}
                </h1>
                <p className="font-sans text-base sm:text-lg font-semibold text-[#465547]">
                  {exp.subtitle}
                </p>
              </div>
            </header>

            {isLocked ? (
              <>
                <div className="rounded-[12px] border border-dashed border-[#263B2A]/35 bg-[#EEE8D4] p-8 text-center space-y-2">
                  <Lock className="w-7 h-7 text-[#667365] mx-auto" aria-hidden="true" />
                  <p className="heading-section text-lg text-[#142015]">
                    {exp.code} is still in the crate
                  </p>
                  <p className="font-sans text-xs sm:text-sm text-[#667365] max-w-md mx-auto">
                    Artwork, character story, and factual notes publish only once this experiment opens publicly.
                  </p>
                </div>

                <section aria-labelledby="exp-overview-heading" className="space-y-2">
                  <h2 id="exp-overview-heading" className="heading-section text-xl text-[#142015]">
                    Slot Summary
                  </h2>
                  <p className="font-sans text-sm sm:text-base text-[#142015] leading-relaxed">
                    {exp.summary}
                  </p>
                </section>
              </>
            ) : (
              <>
                {/* Section A — Factual record & identity */}
                <ExperimentFactSheet
                  code={exp.code}
                  status={exp.status}
                  record={exp.record}
                />

                {exp.artworkSrc ? (
                  <div className="rounded-[12px] overflow-hidden border border-[#263B2A]/30 bg-[#EEE8D4]">
                    <Image
                      src={exp.artworkSrc}
                      alt={exp.artworkAlt ?? exp.title}
                      width={1200}
                      height={900}
                      className="w-full h-auto max-h-[420px] object-cover block"
                    />
                  </div>
                ) : null}

                <section aria-labelledby="exp-overview-heading" className="space-y-2">
                  <h2 id="exp-overview-heading" className="heading-section text-xl text-[#142015]">
                    Experiment Overview
                  </h2>
                  <p className="font-sans text-sm sm:text-base text-[#142015] leading-relaxed">
                    {exp.summary}
                  </p>
                </section>

                <section aria-labelledby="exp-purpose-heading" className="space-y-2">
                  <h2 id="exp-purpose-heading" className="heading-section text-xl text-[#142015]">
                    Purpose &amp; Scope
                  </h2>
                  <p className="font-sans text-sm sm:text-base text-[#465547] leading-relaxed">
                    {exp.purpose}
                  </p>
                </section>

                <section
                  aria-labelledby="exp-docs-heading"
                  className="rounded-[12px] bg-[#EEE8D4] border border-[#263B2A]/20 p-5 space-y-3"
                >
                  <h2
                    id="exp-docs-heading"
                    className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#142015]"
                  >
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Public Documentation &amp; Confirmed Updates</span>
                  </h2>
                  <ul className="space-y-2 font-sans text-sm text-[#465547] list-disc pl-5">
                    {exp.documentation.map((docLine, i) => (
                      <li key={`doc-${i}`}>{docLine}</li>
                    ))}
                    {exp.details.map((line, i) => (
                      <li key={`detail-${i}`}>{line}</li>
                    ))}
                  </ul>
                  {exp.note ? (
                    <p className="pt-2 border-t border-[#263B2A]/15 font-mono text-xs text-[#667365]">
                      {exp.note}
                    </p>
                  ) : null}
                </section>

                {POST_LAUNCH && exp.number === 1 ? (
                  <section
                    aria-label="Official EXP01 Token & Research Links"
                    className="rounded-[12px] bg-[#142015] border border-[#263B2A] text-[#F7F0D9] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <p className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#F7D7A8]">
                        {tokenConfig.ticker} {'//'} {tokenConfig.chain}
                      </p>
                      <p className="font-sans text-sm text-[#F7F0D9]/90">
                        {tokenState.isContractLive
                          ? `Official Solana Contract Address: ${tokenState.displayCa}`
                          : 'Contract address and Pump.fun actions remain disabled until verified EXP01 launch.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <Link
                        href="/#buy"
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-[10px] bg-[#E67E22] hover:bg-[#D16D16] text-[#142015] font-sans text-xs font-bold uppercase tracking-wide tl-focus-ring"
                      >
                        <span>How to Buy Guide</span>
                      </Link>
                      <Link
                        href="/scanner"
                        className="inline-flex items-center gap-2 h-10 px-4 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] text-[#142015] font-sans text-xs font-bold uppercase tracking-wide tl-focus-ring"
                      >
                        <span>CA Analyst</span>
                      </Link>
                    </div>
                  </section>
                ) : null}

                {/* Sections B & C — Cover, character intro & 4-card × 16-panel comic */}
                <ComicEpisode
                  code={exp.code}
                  publishable={exp.episode}
                  outcomeLabel={exp.record.kind === 'RESOLVED' ? exp.record.outcome.label : null}
                />

                {/* Section D — Final record timeline */}
                {exp.record.kind === 'RESOLVED' && exp.record.data.events.length > 0 ? (
                  <section
                    aria-labelledby="exp-final-record-heading"
                    className="rounded-[12px] bg-[#EEE8D4] border border-[#263B2A]/25 p-5 space-y-3"
                  >
                    <h2
                      id="exp-final-record-heading"
                      className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#142015]"
                    >
                      <History className="w-4 h-4" aria-hidden="true" />
                      <span>Final record</span>
                    </h2>
                    <ol className="space-y-2.5">
                      {exp.record.data.events.map((ev, idx) => (
                        <li
                          key={`event-${idx}`}
                          className="flex flex-col sm:flex-row sm:items-baseline gap-1 sm:gap-3 text-sm border-l-2 border-[#263B2A]/40 pl-3"
                        >
                          <span className="font-mono text-[11px] font-bold uppercase text-[#142015]">
                            {ev.state}
                          </span>
                          <span className="font-mono text-[11px] text-[#667365] tabular-nums">
                            {formatEventDateUtc(ev.at)}
                          </span>
                          {ev.note ? (
                            <span className="font-sans text-xs text-[#465547]">{ev.note}</span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </section>
                ) : null}
              </>
            )}
          </SurfaceCard>
        </article>

        {/* Neighbor Experiment Navigation */}
        <nav aria-label="Experiment slot pagination" className="flex items-center justify-between gap-4 pt-2">
          {prevExp ? (
            <Link
              href={`/experiments/${prevExp.slug}`}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] border border-[#263B2A]/30 font-mono text-xs font-bold uppercase text-[#142015] tl-focus-ring"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View {prevExp.code}</span>
            </Link>
          ) : (
            <span />
          )}

          {nextExp ? (
            <Link
              href={`/experiments/${nextExp.slug}`}
              className="inline-flex items-center gap-2 h-10 px-4 rounded-[10px] bg-[#FFFDF2] hover:bg-[#EEE8D4] border border-[#263B2A]/30 font-mono text-xs font-bold uppercase text-[#142015] tl-focus-ring"
            >
              <span>View {nextExp.code}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          ) : (
            <span />
          )}
        </nav>
      </div>
    </div>
  );
}
