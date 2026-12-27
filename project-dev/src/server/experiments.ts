import { loadCallsRegistry } from '@/server/alphas-data';
import { getAllExperiments } from '@/lib/experiments/data';
import { EXPERIMENT_EPISODES, type ExperimentEpisode } from '@/lib/experiments/comics';
import {
  applyExperimentOverrides,
  resolveExperiments,
  type ExperimentCallSource,
  type ExperimentOverride,
  type ResolvedExperiment,
} from '@/lib/experiments/resolve';
import { loadExperimentOverrides } from '@/server/experiments-store';

export interface GetResolvedExperimentsOptions {
  loadCalls?: () => Promise<ExperimentCallSource[]>;
  loadOverrides?: () => Promise<Record<string, ExperimentOverride>>;
  episodes?: ReadonlyArray<ExperimentEpisode>;
  assetExists?: (publicRelPath: string) => boolean;
}

export function mergeEpisodesWithOverrides(
  staticEpisodes: ReadonlyArray<ExperimentEpisode>,
  overrides: Readonly<Record<string, ExperimentOverride>>
): ExperimentEpisode[] {
  const bySlug = new Map<string, ExperimentEpisode>();
  for (const ep of staticEpisodes) {
    bySlug.set(ep.experimentSlug.trim().toLowerCase(), ep);
  }
  for (const [slug, ov] of Object.entries(overrides)) {
    const key = slug.trim().toLowerCase();
    if (ov.episode === null) {
      bySlug.delete(key);
    } else if (ov.episode) {
      bySlug.set(key, ov.episode);
    }
  }
  return Array.from(bySlug.values());
}

/**
 * Loads all 50 experiments joined against admin overrides and explicitly linked
 * Admin Call Editor records. Never fabricates zero/empty results when either
 * store is unreachable — marks affected experiments `UNAVAILABLE`.
 */
export async function getResolvedExperiments(
  options: GetResolvedExperimentsOptions = {}
): Promise<ResolvedExperiment[]> {
  const loadCalls = options.loadCalls ?? loadCallsRegistry;
  const loadOverridesFn = options.loadOverrides ?? loadExperimentOverrides;
  const baseEpisodes = options.episodes ?? EXPERIMENT_EPISODES;

  let overrides: Record<string, ExperimentOverride> = {};
  let overridesFailed = false;
  try {
    overrides = await loadOverridesFn();
  } catch {
    overridesFailed = true;
    overrides = {};
  }

  let calls: ExperimentCallSource[] | null = null;
  if (!overridesFailed) {
    try {
      calls = await loadCalls();
    } catch {
      calls = null;
    }
  }

  const baseList = applyExperimentOverrides(getAllExperiments(), overrides);
  const mergedEpisodes = mergeEpisodesWithOverrides(baseEpisodes, overrides);

  return resolveExperiments(baseList, calls, mergedEpisodes, {
    assetExists: options.assetExists,
  });
}

export async function getResolvedExperimentBySlug(
  slug: string,
  options: GetResolvedExperimentsOptions = {}
): Promise<ResolvedExperiment | null> {
  const normalized = slug.trim().toLowerCase();
  const resolved = await getResolvedExperiments(options);
  return resolved.find((exp) => exp.slug === normalized) ?? null;
}
