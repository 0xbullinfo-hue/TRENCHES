import React from 'react';
import type { Metadata } from 'next';
import { getAllExperiments, summarizeExperimentProgress } from '@/lib/experiments/data';
import { ExperimentsDirectoryClient } from '@/components/experiments/ExperimentsDirectoryClient';
import { JsonLd } from '@/components/seo/JsonLd';
import { canonicalUrl } from '@/lib/seo/config';
import { buildExperimentsDirectoryJsonLd } from '@/lib/seo/structured-data';
import { POST_LAUNCH } from '@/lib/config/token';

export const metadata: Metadata = {
  title: POST_LAUNCH
    ? 'Experiments Archive (EXP01–EXP50) | TRENCHLABS $GGOAT'
    : 'Experiments Archive (EXP01–EXP50) | TRENCHLABS',
  description:
    'Browse all fifty numbered TRENCHLABS experiment slots from EXP01 through EXP50. Fifty experiments. One direction: up the rock.',
  alternates: {
    canonical: canonicalUrl('/experiments'),
  },
  robots: {
    index: true,
    follow: true,
  },
  openGraph: {
    title: 'TRENCHLABS Experiments Directory (EXP01–EXP50)',
    description:
      'Explore the numbered EXP01–EXP50 TRENCHLABS experiment archive, led by EXP01.',
    url: canonicalUrl('/experiments'),
    type: 'website',
    images: [
      {
        url: canonicalUrl('/images/brand/banners/hero-desktop.webp'),
        width: 1200,
        height: 900,
        alt: 'TRENCHLABS EXP01–EXP50 Experiment Archive with Greg and the Herd',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'TRENCHLABS Experiments Directory (EXP01–EXP50)',
    description:
      'Explore the numbered EXP01–EXP50 TRENCHLABS experiment archive, led by EXP01.',
    images: [canonicalUrl('/images/brand/banners/hero-desktop.webp')],
  },
};

export const dynamic = 'force-dynamic';

export default function ExperimentsPage() {
  const experiments = getAllExperiments();
  const progress = summarizeExperimentProgress(experiments);

  return (
    <>
      <JsonLd data={buildExperimentsDirectoryJsonLd(experiments)} />
      <ExperimentsDirectoryClient experiments={experiments} progress={progress} />
    </>
  );
}
