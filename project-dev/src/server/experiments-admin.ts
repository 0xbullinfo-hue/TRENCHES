import { getAllExperiments } from '@/lib/experiments/data';
import {
  auditEpisodeFactualClaims,
  evaluateEpisodeApprovalReadiness,
  EXPERIMENT_EPISODES,
  selectPublishableEpisode,
  validateEpisodeCollection,
  validateEpisodeContinuity,
  validateEpisodeStructure,
  type EpisodeApprovalReadiness,
  type ExperimentEpisode,
  type PublishableEpisode,
} from '@/lib/experiments/comics';
import {
  applyExperimentOverrides,
  deriveExperimentStatus,
  resolveExperimentRecord,
  type ExperimentCallSource,
  type ExperimentOverride,
  type ExperimentRecordState,
} from '@/lib/experiments/resolve';
import type { AlphaRecord } from '@/server/alphas-data';
import { loadCallsRegistry } from '@/server/alphas-data';
import { mergeEpisodesWithOverrides } from '@/server/experiments';
import {
  defaultPublicAssetExists,
  loadExperimentOverrides,
  saveExperimentOverrides,
  withExperimentsLock,
} from '@/server/experiments-store';

export interface AdminCallSummary {
  id: string;
  name: string;
  ticker: string;
  chain: string;
  ca: string;
  status: string;
  outcome: string | null;
  lifecycleState: string | null;
  publishStatus: string;
  entryMarketCap: string;
}

export interface AdminExperimentItemView {
  code: string;
  slug: string;
  number: number;
  title: string;
  status: 'LIVE' | 'IN_PROGRESS' | 'SEALED' | 'LOCKED';
  linkedCallId: string | null;
  record: ExperimentRecordState;
  episode: ExperimentEpisode | null;
  publishedEpisode: PublishableEpisode | null;
  readiness: EpisodeApprovalReadiness | null;
}

export interface AdminExperimentsDeps {
  loadCalls?: () => Promise<AlphaRecord[]>;
  loadOverrides?: () => Promise<Record<string, ExperimentOverride>>;
  saveOverrides?: (
    overrides: Record<string, ExperimentOverride>
  ) => Promise<{ success: boolean; error?: string }>;
  assetExists?: (publicRelPath: string) => boolean;
}

export function buildAdminExperimentsPayload(params: {
  calls: ReadonlyArray<ExperimentCallSource> | null;
  overrides: Readonly<Record<string, ExperimentOverride>>;
  staticEpisodes?: ReadonlyArray<ExperimentEpisode>;
  assetExists?: (publicRelPath: string) => boolean;
}): {
  experiments: AdminExperimentItemView[];
  availableCalls: AdminCallSummary[];
  registryAvailable: boolean;
} {
  const staticEps = params.staticEpisodes ?? EXPERIMENT_EPISODES;
  const mergedEpisodes = mergeEpisodesWithOverrides(staticEps, params.overrides);
  const episodeBySlug = new Map<string, ExperimentEpisode>();
  for (const ep of mergedEpisodes) {
    episodeBySlug.set(ep.experimentSlug.trim().toLowerCase(), ep);
  }
  const allEpisodes = Array.from(episodeBySlug.values());
  const baseList = applyExperimentOverrides(getAllExperiments(), params.overrides);

  const experiments: AdminExperimentItemView[] = baseList.map((base) => {
    const record = resolveExperimentRecord(base, params.calls);
    const status = deriveExperimentStatus(base, record);
    const rawEpisode = episodeBySlug.get(base.slug) ?? null;
    const publishedEpisode = selectPublishableEpisode(rawEpisode, record, {
      allEpisodes,
      assetExists: params.assetExists,
    });
    const readiness = rawEpisode
      ? evaluateEpisodeApprovalReadiness(rawEpisode, record, allEpisodes, params.assetExists)
      : null;

    return {
      code: base.code,
      slug: base.slug,
      number: base.number,
      title: base.title,
      status,
      linkedCallId: base.linkedCallId ?? null,
      record,
      episode: rawEpisode,
      publishedEpisode,
      readiness,
    };
  });

  const availableCalls: AdminCallSummary[] = (params.calls ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    ticker: c.ticker,
    chain: c.chain,
    ca: c.ca,
    status: c.status,
    outcome: c.outcome ?? null,
    lifecycleState: c.lifecycleState ?? null,
    publishStatus: c.publishStatus ?? 'PUBLISHED',
    entryMarketCap: c.entryMarketCap,
  }));

  return {
    experiments,
    availableCalls,
    registryAvailable: params.calls !== null,
  };
}

export async function getAdminExperimentsOverview(deps: AdminExperimentsDeps = {}) {
  const loadCalls = deps.loadCalls ?? loadCallsRegistry;
  const loadOverridesFn = deps.loadOverrides ?? loadExperimentOverrides;
  const assetExists = deps.assetExists ?? defaultPublicAssetExists;

  let calls: AlphaRecord[] | null = null;
  try {
    calls = await loadCalls();
  } catch {
    calls = null;
  }

  let overrides: Record<string, ExperimentOverride> = {};
  let overridesError: string | null = null;
  try {
    overrides = await loadOverridesFn();
  } catch (err) {
    overridesError = (err as Error).message || 'Experiments store unavailable';
  }

  const payload = buildAdminExperimentsPayload({
    calls,
    overrides,
    assetExists,
  });

  return {
    ...payload,
    storeAvailable: overridesError === null,
    storeError: overridesError,
  };
}

export type AdminExperimentAction =
  | 'link_call'
  | 'save_draft'
  | 'submit_review'
  | 'approve'
  | 'revoke_approval';

export interface AdminExperimentActionResult {
  httpStatus: number;
  body: Record<string, unknown>;
}

function sanitizeIncomingEpisode(
  raw: ExperimentEpisode,
  slug: string
): ExperimentEpisode {
  return {
    experimentSlug: slug,
    episodeTitle: String(raw.episodeTitle || '').trim(),
    character: {
      id: String(raw.character?.id || '').trim(),
      name: String(raw.character?.name || '').trim(),
      appearance: String(raw.character?.appearance || '').trim(),
      personality: String(raw.character?.personality || '').trim(),
      distinctiveFeatures: Array.isArray(raw.character?.distinctiveFeatures)
        ? raw.character.distinctiveFeatures.map((f) => String(f || '').trim()).filter(Boolean)
        : [],
      dialogueStyle: String(raw.character?.dialogueStyle || '').trim(),
      motivation: String(raw.character?.motivation || '').trim(),
      experimentRole: String(raw.character?.experimentRole || '').trim(),
      universeRole: String(raw.character?.universeRole || '').trim(),
      ...(raw.character?.portraitSrc?.trim()
        ? { portraitSrc: raw.character.portraitSrc.trim() }
        : {}),
      ...(raw.character?.portraitAlt?.trim()
        ? { portraitAlt: raw.character.portraitAlt.trim() }
        : {}),
    },
    cover: {
      imageSrc: String(raw.cover?.imageSrc || '').trim(),
      alt: String(raw.cover?.alt || '').trim(),
    },
    cards: Array.isArray(raw.cards)
      ? raw.cards.map((card) => ({
          index: card.index,
          title: card.title,
          panels: Array.isArray(card.panels)
            ? card.panels.map((p) => ({
                number: Number(p.number),
                imageSrc: String(p.imageSrc || '').trim(),
                alt: String(p.alt || '').trim(),
                ...(p.caption?.trim() ? { caption: p.caption.trim() } : {}),
                dialogue: Array.isArray(p.dialogue)
                  ? p.dialogue
                      .map((d) => ({
                        speaker: String(d?.speaker || '').trim(),
                        line: String(d?.line || '').trim(),
                      }))
                      .filter((d) => d.speaker || d.line)
                  : [],
              }))
            : [],
        }))
      : [],
    cameoCharacterIds: Array.isArray(raw.cameoCharacterIds)
      ? raw.cameoCharacterIds.map((id) => String(id || '').trim()).filter(Boolean)
      : [],
    narrativeOutcome: raw.narrativeOutcome,
    reviewStatus: 'DRAFT',
  };
}

export async function executeAdminExperimentMutation(params: {
  slug: string;
  action: AdminExperimentAction;
  linkedCallId?: string | null;
  episode?: ExperimentEpisode | null;
  adminWallet: string;
  deps?: AdminExperimentsDeps;
}): Promise<AdminExperimentActionResult> {
  const normalizedSlug = params.slug.trim().toLowerCase();
  const baseSlot = getAllExperiments().find((e) => e.slug === normalizedSlug);
  if (!baseSlot) {
    return {
      httpStatus: 404,
      body: { ok: false, error: 'not_found', message: `Unknown experiment slot: ${params.slug}` },
    };
  }

  const loadCalls = params.deps?.loadCalls ?? loadCallsRegistry;
  const loadOverridesFn = params.deps?.loadOverrides ?? loadExperimentOverrides;
  const saveOverridesFn = params.deps?.saveOverrides ?? saveExperimentOverrides;
  const assetExists = params.deps?.assetExists ?? defaultPublicAssetExists;

  return withExperimentsLock(async () => {
    let calls: AlphaRecord[] | null = null;
    try {
      calls = await loadCalls();
    } catch {
      calls = null;
    }

    let overrides: Record<string, ExperimentOverride>;
    try {
      overrides = await loadOverridesFn();
    } catch (err) {
      return {
        httpStatus: 503,
        body: {
          ok: false,
          error: 'store_unavailable',
          message: (err as Error).message || 'Experiments store is unavailable',
        },
      };
    }

    const existing = overrides[normalizedSlug] ?? { slug: normalizedSlug };
    const nowIso = new Date().toISOString();

    if (params.action === 'link_call') {
      const nextCallId =
        typeof params.linkedCallId === 'string' && params.linkedCallId.trim().length > 0
          ? params.linkedCallId.trim()
          : null;

      if (nextCallId !== null) {
        if (calls === null) {
          return {
            httpStatus: 503,
            body: {
              ok: false,
              error: 'registry_unavailable',
              message: 'Cannot verify call link because the calls registry is unreachable.',
            },
          };
        }
        const found = calls.find((c) => c.id === nextCallId);
        if (!found) {
          return {
            httpStatus: 400,
            body: {
              ok: false,
              error: 'invalid_call_id',
              message: `Call ID "${nextCallId}" was not found in the calls registry.`,
            },
          };
        }
      }

      const nextOverride: ExperimentOverride = {
        ...existing,
        slug: normalizedSlug,
        linkedCallId: nextCallId,
        updatedAt: nowIso,
        updatedBy: params.adminWallet,
      };

      // If a previously APPROVED episode becomes invalid or outdated for the new call link,
      // automatically demote it out of APPROVED so stale/mismatched comics never publish.
      if (nextOverride.episode?.reviewStatus === 'APPROVED') {
        const candidateBase = { ...baseSlot, linkedCallId: nextCallId ?? undefined };
        const candidateRecord = resolveExperimentRecord(candidateBase, calls);
        const audit = auditEpisodeFactualClaims(nextOverride.episode, candidateRecord);
        if (!audit.ok) {
          nextOverride.episode = {
            ...nextOverride.episode,
            reviewStatus: 'IN_REVIEW',
            approvedAt: undefined,
            reviewedBy: undefined,
          };
        }
      }

      const nextOverrides = { ...overrides, [normalizedSlug]: nextOverride };
      const saved = await saveOverridesFn(nextOverrides);
      if (!saved.success) {
        return {
          httpStatus: 503,
          body: { ok: false, error: 'save_failed', message: saved.error || 'Failed to save link' },
        };
      }

      const overview = buildAdminExperimentsPayload({
        calls,
        overrides: nextOverrides,
        assetExists,
      });
      return {
        httpStatus: 200,
        body: {
          ok: true,
          experiment: overview.experiments.find((e) => e.slug === normalizedSlug) ?? null,
        },
      };
    }

    if (params.action === 'revoke_approval') {
      if (!existing.episode) {
        return {
          httpStatus: 400,
          body: { ok: false, error: 'no_episode', message: 'No episode saved for this experiment.' },
        };
      }
      const nextOverrides: Record<string, ExperimentOverride> = {
        ...overrides,
        [normalizedSlug]: {
          ...existing,
          slug: normalizedSlug,
          updatedAt: nowIso,
          updatedBy: params.adminWallet,
          episode: {
            ...existing.episode,
            reviewStatus: 'DRAFT',
            reviewedBy: undefined,
            approvedAt: undefined,
          },
        },
      };
      const saved = await saveOverridesFn(nextOverrides);
      if (!saved.success) {
        return {
          httpStatus: 503,
          body: { ok: false, error: 'save_failed', message: saved.error || 'Failed to revoke approval' },
        };
      }
      const overview = buildAdminExperimentsPayload({
        calls,
        overrides: nextOverrides,
        assetExists,
      });
      return {
        httpStatus: 200,
        body: {
          ok: true,
          experiment: overview.experiments.find((e) => e.slug === normalizedSlug) ?? null,
        },
      };
    }

    // save_draft | submit_review | approve
    const rawEpisode = params.episode ?? existing.episode;
    if (!rawEpisode) {
      return {
        httpStatus: 400,
        body: {
          ok: false,
          error: 'validation_error',
          errors: ['Episode payload is required.'],
        },
      };
    }

    const sanitized = sanitizeIncomingEpisode(rawEpisode, normalizedSlug);
    const structure = validateEpisodeStructure(sanitized);
    if (!structure.ok) {
      return {
        httpStatus: 400,
        body: {
          ok: false,
          error: 'validation_error',
          errors: structure.errors,
        },
      };
    }

    const tentativeOverrides: Record<string, ExperimentOverride> = {
      ...overrides,
      [normalizedSlug]: {
        ...existing,
        slug: normalizedSlug,
        episode: sanitized,
      },
    };
    const mergedEpisodes = mergeEpisodesWithOverrides(EXPERIMENT_EPISODES, tentativeOverrides);
    const collection = validateEpisodeCollection(mergedEpisodes);
    const continuity = validateEpisodeContinuity(sanitized, mergedEpisodes);

    if (params.action === 'save_draft') {
      // Unapproved draft can be saved once structural 16-panel / protagonist identity passes;
      // duplicate protagonist IDs/names are still blocked immediately so identity stays unique.
      const dupErrors = collection.errors.filter((e) => e.startsWith('Duplicate'));
      if (dupErrors.length > 0) {
        return {
          httpStatus: 400,
          body: {
            ok: false,
            error: 'validation_error',
            errors: dupErrors,
          },
        };
      }

      const nextOverrides: Record<string, ExperimentOverride> = {
        ...overrides,
        [normalizedSlug]: {
          ...existing,
          slug: normalizedSlug,
          updatedAt: nowIso,
          updatedBy: params.adminWallet,
          episode: { ...sanitized, reviewStatus: 'DRAFT' },
        },
      };
      const saved = await saveOverridesFn(nextOverrides);
      if (!saved.success) {
        return {
          httpStatus: 503,
          body: { ok: false, error: 'save_failed', message: saved.error || 'Failed to save draft' },
        };
      }
      const overview = buildAdminExperimentsPayload({
        calls,
        overrides: nextOverrides,
        assetExists,
      });
      return {
        httpStatus: 200,
        body: {
          ok: true,
          experiment: overview.experiments.find((e) => e.slug === normalizedSlug) ?? null,
        },
      };
    }

    if (params.action === 'submit_review') {
      const reviewErrors = [...collection.errors, ...continuity.errors];
      if (reviewErrors.length > 0) {
        return {
          httpStatus: 400,
          body: {
            ok: false,
            error: 'validation_error',
            errors: reviewErrors,
          },
        };
      }

      const nextOverrides: Record<string, ExperimentOverride> = {
        ...overrides,
        [normalizedSlug]: {
          ...existing,
          slug: normalizedSlug,
          updatedAt: nowIso,
          updatedBy: params.adminWallet,
          episode: { ...sanitized, reviewStatus: 'IN_REVIEW' },
        },
      };
      const saved = await saveOverridesFn(nextOverrides);
      if (!saved.success) {
        return {
          httpStatus: 503,
          body: {
            ok: false,
            error: 'save_failed',
            message: saved.error || 'Failed to submit episode for review',
          },
        };
      }
      const overview = buildAdminExperimentsPayload({
        calls,
        overrides: nextOverrides,
        assetExists,
      });
      return {
        httpStatus: 200,
        body: {
          ok: true,
          experiment: overview.experiments.find((e) => e.slug === normalizedSlug) ?? null,
        },
      };
    }

    // action === 'approve'
    const resolvedBase = applyExperimentOverrides([baseSlot], tentativeOverrides)[0];
    const recordState = resolveExperimentRecord(resolvedBase, calls);
    const readiness = evaluateEpisodeApprovalReadiness(
      sanitized,
      recordState,
      mergedEpisodes,
      assetExists
    );

    if (!readiness.canApprove) {
      return {
        httpStatus: 400,
        body: {
          ok: false,
          error: 'approval_blocked',
          errors: readiness.allErrors,
          readiness,
        },
      };
    }

    const approvedEpisode: ExperimentEpisode = {
      ...sanitized,
      reviewStatus: 'APPROVED',
      reviewedBy: params.adminWallet,
      approvedAt: nowIso,
    };

    const nextOverrides: Record<string, ExperimentOverride> = {
      ...overrides,
      [normalizedSlug]: {
        ...existing,
        slug: normalizedSlug,
        updatedAt: nowIso,
        updatedBy: params.adminWallet,
        episode: approvedEpisode,
      },
    };
    const saved = await saveOverridesFn(nextOverrides);
    if (!saved.success) {
      return {
        httpStatus: 503,
        body: { ok: false, error: 'save_failed', message: saved.error || 'Failed to approve episode' },
      };
    }
    const overview = buildAdminExperimentsPayload({
      calls,
      overrides: nextOverrides,
      assetExists,
    });
    return {
      httpStatus: 200,
      body: {
        ok: true,
        experiment: overview.experiments.find((e) => e.slug === normalizedSlug) ?? null,
      },
    };
  });
}
