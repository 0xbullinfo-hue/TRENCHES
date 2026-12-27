import { getAllExperiments, type ExperimentRecord } from '@/lib/experiments/data';
import type { ResolvedExperiment } from '@/lib/experiments/resolve';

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
 * Only opened, publicly resolvable experiments (`LIVE`, `IN_PROGRESS`, or closed `SEALED`)
 * are indexable and emitted into sitemap.xml / llms.txt / IndexNow.
 * Unopened `LOCKED` slots, `UNAVAILABLE` records, and `NOT_PUBLISHED` records remain noindex.
 */
export function isIndexableExperiment(
  experiment: Pick<ExperimentRecord, 'status'> & { record?: ResolvedExperiment['record'] }
): boolean {
  if (experiment.status === 'LOCKED') return false;
  if (
    experiment.record &&
    (experiment.record.kind === 'UNAVAILABLE' || experiment.record.kind === 'NOT_PUBLISHED')
  ) {
    return false;
  }
  return true;
}

export function getIndexableExperiments(): ExperimentRecord[] {
  return getAllExperiments().filter((exp) => isIndexableExperiment(exp));
}
