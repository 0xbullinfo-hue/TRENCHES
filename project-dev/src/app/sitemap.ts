import type { MetadataRoute } from 'next';
import { canonicalUrl, getIndexableExperiments } from '@/lib/seo/config';

export const dynamic = 'force-dynamic';

export default function sitemap(): MetadataRoute.Sitemap {
  const publishedExperiments = getIndexableExperiments();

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

  const experimentRoutes: MetadataRoute.Sitemap = publishedExperiments.map((exp) => ({
    url: canonicalUrl(`/experiments/${exp.slug}`),
    ...(exp.updatedAt ? { lastModified: exp.updatedAt } : {}),
    changeFrequency: 'weekly' as const,
    priority: 0.8,
  }));

  return [...staticRoutes, ...experimentRoutes];
}
