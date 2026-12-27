import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import Image from 'next/image';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, FlaskConical, Lock, ShieldCheck } from 'lucide-react';
import {
  getAllExperiments,
  getExperimentBySlug,
  type ExperimentStatus,
} from '@/lib/experiments/data';
import { getTokenLaunchState, POST_LAUNCH, tokenConfig } from '@/lib/config/token';
import { canonicalUrl, isIndexableExperiment } from '@/lib/seo/config';
import { buildExperimentDetailJsonLd } from '@/lib/seo/structured-data';
import { JsonLd } from '@/components/seo/JsonLd';
import { StatusBadge, SurfaceCard, type StatusBadgeTone } from '@/components/ui';

export function generateStaticParams() {
  return getAllExperiments().map((exp) => ({ slug: exp.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const exp = getExperimentBySlug(slug);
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
  DOCUMENTED: { label: 'DOCUMENTED', tone: 'documented' },
  IN_PROGRESS: { label: 'IN PROGRESS', tone: 'in_progress' },
  SEALED: { label: 'SEALED', tone: 'sealed' },
};

export default async function ExperimentDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const exp = getExperimentBySlug(slug);
  if (!exp) {
    notFound();
  }

  const all = getAllExperiments();
  const currentIdx = all.findIndex((item) => item.slug === exp.slug);
  const prevExp = currentIdx > 0 ? all[currentIdx - 1] : null;
  const nextExp = currentIdx >= 0 && currentIdx < all.length - 1 ? all[currentIdx + 1] : null;
  const tokenState = getTokenLaunchState();
  const badge = BADGE_MAP[exp.status];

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
            ) : (
              <div className="rounded-[12px] border border-dashed border-[#263B2A]/35 bg-[#EEE8D4] p-8 text-center space-y-2">
                <Lock className="w-7 h-7 text-[#667365] mx-auto" aria-hidden="true" />
                <p className="heading-section text-lg text-[#142015]">
                  {exp.code} Container Remains Sealed
                </p>
                <p className="font-sans text-xs sm:text-sm text-[#667365] max-w-md mx-auto">
                  Artwork and execution notes publish only once this experiment enters verified public deployment.
                </p>
              </div>
            )}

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
