import type { MetadataRoute } from 'next';
import { CANONICAL_SITE_URL, PRIVATE_DISALLOW_PATHS } from '@/lib/seo/config';

const DISALLOW_PRIVATE = [...PRIVATE_DISALLOW_PATHS];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'OAI-SearchBot',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'ChatGPT-User',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'PerplexityBot',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'Perplexity-User',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'Claude-SearchBot',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'Claude-User',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'Googlebot',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      {
        userAgent: 'Bingbot',
        allow: '/',
        disallow: DISALLOW_PRIVATE,
      },
      // Separate AI model training crawlers from search/retrieval visibility
      {
        userAgent: 'GPTBot',
        disallow: '/',
      },
      {
        userAgent: 'ClaudeBot',
        disallow: '/',
      },
      {
        userAgent: 'anthropic-ai',
        disallow: '/',
      },
      {
        userAgent: 'Google-Extended',
        disallow: '/',
      },
      {
        userAgent: 'CCBot',
        disallow: '/',
      },
    ],
    sitemap: `${CANONICAL_SITE_URL}/sitemap.xml`,
    host: CANONICAL_SITE_URL,
  };
}
