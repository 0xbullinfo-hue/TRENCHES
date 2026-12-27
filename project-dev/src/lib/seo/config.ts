import { getAllExperiments, type ExperimentRecord } from '@/lib/experiments/data';

export const CANONICAL_HOSTNAME = 'www.trenchlabshq.xyz' as const;
export const CANONICAL_SITE_URL = `https://${CANONICAL_HOSTNAME}` as const;

export const PRIVATE_DISALLOW_PATHS = [
  '/dashboard/',
  '/dashboard',
  '/account/',
  '/admin/',
  '/api/',
  '/auth/',
  '/login/',
  '/settings/',
] as const;

export function canonicalUrl(pathname: string = '/'): string {
  const trimmed = pathname.trim();
  if (!trimmed || trimmed === '/') {
    return `${CANONICAL_SITE_URL}/`;
  }
  const withLeadingSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const withoutTrailingSlash = withLeadingSlash.replace(/\/+$/, '');
  return `${CANONICAL_SITE_URL}${withoutTrailingSlash}`;
}

/**
 * Only substantive, non-sealed experiments are indexable and emitted into
 * sitemap.xml / llms.txt. Sealed slots (EXP02–EXP50) remain noindex until
 * genuinely built and documented publicly.
 */
export function isIndexableExperiment(experiment: Pick<ExperimentRecord, 'status'>): boolean {
  return (
    experiment.status === 'LIVE' ||
    experiment.status === 'DOCUMENTED' ||
    experiment.status === 'IN_PROGRESS'
  );
}

export function getIndexableExperiments(): ExperimentRecord[] {
  return getAllExperiments().filter((exp) => isIndexableExperiment(exp));
}
