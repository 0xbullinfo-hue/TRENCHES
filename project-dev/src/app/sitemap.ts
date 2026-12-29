import type { MetadataRoute } from 'next';
import type { ExperimentRecord } from '@/lib/experiments/data';
import type { ResolvedExperiment } from '@/lib/experiments/resolve';
import { canonicalUrl, isIndexableExperiment } from '@/lib/seo/config';
import { getResolvedExperiments, type GetResolvedExperimentsOptions } from '@/server/experiments';

export const dynamic = 'force-dynamic';

function getVerifiedLastModified(exp: ExperimentRecord | ResolvedExperiment): string | null {
  if ('record' in exp && exp.record && exp.record.kind === 'RESOLVED') {
    const candidate = exp.record.data.updatedAt || exp.record.data.publishedAt;
    if (candidate && Number.isFinite(Date.parse(candidate))) {
      return candidate;
    }
    return null;
  }
  if (exp.updatedAt && Number.isFinite(Date.parse(exp.updatedAt))) {
    return exp.updatedAt;
  }
  return null;
}

export function buildSitemapEntries(
  experiments: ReadonlyArray<ExperimentRecord | ResolvedExperiment>
): MetadataRoute.Sitemap {
  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: canonicalUrl('/'),
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: canonicalUrl('/experiments'),
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: canonicalUrl('/scanner'),
      changeFrequency: 'weekly',
      priority: 0.8,
    },
  ];

  const publishedExperiments = experiments.filter((exp) => isIndexableExperiment(exp));
  const experimentRoutes: MetadataRoute.Sitemap = publishedExperiments.map((exp) => {
    const lastModified = getVerifiedLastModified(exp);
    return {
      url: canonicalUrl(`/experiments/${exp.slug}`),
      ...(lastModified ? { lastModified } : {}),
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    };
  });

  return [...staticRoutes, ...experimentRoutes];
}

export async function generateDynamicSitemap(
  options?: GetResolvedExperimentsOptions
): Promise<MetadataRoute.Sitemap> {
  try {
    const resolved = await getResolvedExperiments(options);
    return buildSitemapEntries(resolved);
  } catch {
    return buildSitemapEntries([]);
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return generateDynamicSitemap();
}
