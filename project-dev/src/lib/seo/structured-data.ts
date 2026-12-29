import { canonicalUrl, isIndexableExperiment } from '@/lib/seo/config';
import { POST_LAUNCH, tokenConfig } from '@/lib/config/token';
import type { ExperimentRecord } from '@/lib/experiments/data';

const ORG_ID = `${canonicalUrl('/')}#organization`;
const WEBSITE_ID = `${canonicalUrl('/')}#website`;
const GREG_ID = `${canonicalUrl('/')}#greg-the-grinding-goat`;

export function buildHomeJsonLd() {
  const ticker = tokenConfig.ticker;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': ORG_ID,
        name: 'TRENCHLABS',
        alternateName: 'TrenchLabsHQ',
        url: canonicalUrl('/'),
        logo: canonicalUrl('/images/brand/greg/greg-hero.webp'),
        description:
          POST_LAUNCH && ticker
            ? `An internet-native meme community built around Greg the Grinding Goat, ${ticker}, The Herd and the EXP01–EXP50 experiment series.`
            : 'An internet-native meme community built around Greg the Grinding Goat, The Herd and the EXP01–EXP50 public experiment series.',
        sameAs: ['https://x.com/TrenchLabsHQ', 'https://t.me/TrenchLabsHQ'],
      },
      {
        '@type': 'WebSite',
        '@id': WEBSITE_ID,
        url: canonicalUrl('/'),
        name: POST_LAUNCH && ticker ? `TRENCHLABS — ${ticker} & EXP01–EXP50` : 'TRENCHLABS — EXP01–EXP50',
        description:
          POST_LAUNCH && ticker
            ? `Official website for TRENCHLABS, Greg the Grinding Goat, ${ticker}, and the EXP01–EXP50 experiment archive.`
            : 'Official website for TRENCHLABS, Greg the Grinding Goat, the Herd, and the EXP01–EXP50 public experiment archive.',
        publisher: {
          '@id': ORG_ID,
        },
        about: {
          '@id': GREG_ID,
        },
      },
      {
        '@type': 'Thing',
        '@id': GREG_ID,
        name: 'Greg the Grinding Goat',
        description:
          'Fictional mascot and central illustrated character of TRENCHLABS — wearing an olive military helmet and coat, carrying trench coffee, and leading Pip and the Herd up The Rock.',
        image: canonicalUrl('/images/brand/banners/hero-desktop.webp'),
        mainEntityOfPage: canonicalUrl('/'),
      },
    ],
  };
}

export function buildExperimentsDirectoryJsonLd(experiments: ExperimentRecord[]) {
  const published = experiments.filter((exp) => isIndexableExperiment(exp));
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${canonicalUrl('/experiments')}#collection`,
    url: canonicalUrl('/experiments'),
    name: 'TRENCHLABS Experiments Directory (EXP01–EXP50)',
    description:
      'Public 50-slot archive for the TRENCHLABS experiment series from EXP01 through EXP50.',
    isPartOf: {
      '@id': WEBSITE_ID,
    },
    publisher: {
      '@id': ORG_ID,
    },
    hasPart: published.map((exp) => ({
      '@type': 'WebPage',
      '@id': canonicalUrl(`/experiments/${exp.slug}`),
      url: canonicalUrl(`/experiments/${exp.slug}`),
      name: `${exp.code} — ${exp.title}`,
      description: exp.summary,
    })),
  };
}

export function buildExperimentDetailJsonLd(exp: ExperimentRecord) {
  const pageUrl = canonicalUrl(`/experiments/${exp.slug}`);
  if (isIndexableExperiment(exp)) {
    return {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: `${exp.code} — ${exp.title}`,
      description: exp.summary,
      mainEntityOfPage: {
        '@type': 'WebPage',
        '@id': pageUrl,
      },
      url: pageUrl,
      ...(exp.updatedAt ? { dateModified: exp.updatedAt } : {}),
      ...(exp.artworkSrc ? { image: canonicalUrl(exp.artworkSrc) } : {}),
      publisher: {
        '@type': 'Organization',
        '@id': ORG_ID,
        name: 'TRENCHLABS',
        url: canonicalUrl('/'),
      },
      author: {
        '@type': 'Organization',
        name: 'TRENCHLABS',
        url: canonicalUrl('/'),
      },
    };
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': pageUrl,
    url: pageUrl,
    name: `${exp.code} — Locked Experiment Slot`,
    description: exp.summary,
    isPartOf: {
      '@id': `${canonicalUrl('/experiments')}#collection`,
    },
  };
}

export function buildScannerJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: 'TRENCHLABS CA Analyst',
    url: canonicalUrl('/scanner'),
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'Any',
    isAccessibleForFree: true,
    description:
      'Public read-only smart-contract, liquidity, concentration, and trading-risk research scanner for Solana, Ethereum, BNB Chain, and Base.',
    publisher: {
      '@type': 'Organization',
      '@id': ORG_ID,
      name: 'TRENCHLABS',
      url: canonicalUrl('/'),
    },
  };
}
