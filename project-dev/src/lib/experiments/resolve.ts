import { PRE_LAUNCH, tokenConfig } from '@/lib/config/token';
import type {
  AlphaLifecycleEvent,
  AlphaLifecycleState,
  AlphaStatus,
  Chain,
  PublicationStatus,
  TakeProfitTarget,
} from '@/lib/types';
import type { ExperimentRecord, ExperimentStatus } from '@/lib/experiments/data';
import {
  selectPublishableEpisode,
  type ExperimentEpisode,
  type PublishableEpisode,
} from '@/lib/experiments/comics';

/**
 * Structural subset of `AlphaRecord` required to project a public factual experiment record.
 * `AlphaRecord` is assignable to this interface.
 *
 * NOTE: Never pass raw records through `alphasForTier` or `deriveLifecycleState`, which
 * fabricate default SL/TP values and convert CLOSED → PROFIT.
 */
export interface ExperimentCallSource {
  id: string;
  name: string;
  ticker: string;
  chain: Chain;
  ca: string;
  status: AlphaStatus;
  entryMarketCap: string;
  entryMarketCapUsd: number;
  takeProfits: TakeProfitTarget[];
  stopLoss: string;
  outcome?: 'PROFIT' | 'LOSS' | 'PENDING';
  lifecycleState?: AlphaLifecycleState;
  lifecycleEvents?: AlphaLifecycleEvent[];
  publishStatus?: PublicationStatus;
  publishedAt?: string | null;
  updatedAt?: string | null;
}

export interface ExperimentOverride {
  slug: string;
  linkedCallId?: string | null;
  episode?: ExperimentEpisode | null;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PublicExperimentTakeProfit {
  label: string;
  multiple: number;
  targetMc?: string;
}

export interface PublicExperimentEvent {
  state: AlphaLifecycleState;
  at: string;
  note?: string;
}

/** Strict public whitelist — excludes `caller`, `allocation`, `summary`, `art`, and `actor`. */
export interface PublicExperimentRecord {
  name: string;
  ticker: string;
  chain: Chain;
  ca: string;
  entryMarketCap: string | null;
  plannedTakeProfits: PublicExperimentTakeProfit[];
  plannedStopLoss: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  events: PublicExperimentEvent[];
}

export type ExperimentOutcomeKind =
  | 'OPEN'
  | 'OPEN_PARTIAL_TARGET'
  | 'CLOSED_PROFIT'
  | 'CLOSED_LOSS'
  | 'INVALIDATED'
  | 'CLOSED_UNRECORDED'
  | 'CONFLICT';

export interface ExperimentOutcome {
  kind: ExperimentOutcomeKind;
  label: string;
  closed: boolean;
}

export type ExperimentRecordState =
  | { kind: 'NOT_LINKED' }
  | { kind: 'UNAVAILABLE' }
  | { kind: 'NOT_PUBLISHED' }
  | { kind: 'RESOLVED'; data: PublicExperimentRecord; outcome: ExperimentOutcome };

export interface ResolvedExperiment extends ExperimentRecord {
  record: ExperimentRecordState;
  episode: PublishableEpisode | null;
}

const OUTCOME_LABELS: Record<ExperimentOutcomeKind, string> = {
  OPEN: 'Live — outcome pending',
  OPEN_PARTIAL_TARGET: 'Live — partial target recorded',
  CLOSED_PROFIT: 'Closed in profit',
  CLOSED_LOSS: 'Closed at a loss',
  INVALIDATED: 'Invalidated',
  CLOSED_UNRECORDED: 'Closed — outcome not recorded',
  CONFLICT: 'Record under review',
};

function makeOutcome(kind: ExperimentOutcomeKind): ExperimentOutcome {
  const closed =
    kind === 'CLOSED_PROFIT' ||
    kind === 'CLOSED_LOSS' ||
    kind === 'INVALIDATED' ||
    kind === 'CLOSED_UNRECORDED';
  return { kind, label: OUTCOME_LABELS[kind], closed };
}

function normalizeTicker(value: string): string {
  return value.trim().replace(/^\$+/, '').toUpperCase();
}

export function deriveExperimentOutcome(call: ExperimentCallSource): ExperimentOutcome {
  const lc = call.lifecycleState;
  const rawOutcome = call.outcome;

  const lcBucket =
    lc === 'CLOSED_PROFIT'
      ? 'PROFIT'
      : lc === 'CLOSED_LOSS'
        ? 'LOSS'
        : lc === 'INVALIDATED'
          ? 'INVALIDATED'
          : lc === 'ACTIVE' || lc === 'TP_PARTIAL'
            ? 'OPEN'
            : null;

  const outBucket =
    rawOutcome === 'PROFIT'
      ? 'PROFIT'
      : rawOutcome === 'LOSS'
        ? 'LOSS'
        : rawOutcome === 'PENDING'
          ? 'OPEN'
          : null;

  if (lcBucket && outBucket && lcBucket !== outBucket) {
    return makeOutcome('CONFLICT');
  }

  if (lc === 'CLOSED_PROFIT' || rawOutcome === 'PROFIT') {
    return makeOutcome('CLOSED_PROFIT');
  }
  if (lc === 'CLOSED_LOSS' || rawOutcome === 'LOSS') {
    return makeOutcome('CLOSED_LOSS');
  }
  if (lc === 'INVALIDATED') {
    return makeOutcome('INVALIDATED');
  }
  if (lc === 'TP_PARTIAL') {
    return makeOutcome('OPEN_PARTIAL_TARGET');
  }
  if (call.status === 'CLOSED') {
    return makeOutcome('CLOSED_UNRECORDED');
  }
  return makeOutcome('OPEN');
}

function buildPublicExperimentRecord(call: ExperimentCallSource): PublicExperimentRecord {
  const entryTrimmed = typeof call.entryMarketCap === 'string' ? call.entryMarketCap.trim() : '';
  const entryMarketCap =
    typeof call.entryMarketCapUsd === 'number' &&
    Number.isFinite(call.entryMarketCapUsd) &&
    call.entryMarketCapUsd > 0 &&
    entryTrimmed.length > 0
      ? entryTrimmed
      : null;

  const plannedStopLoss =
    typeof call.stopLoss === 'string' && call.stopLoss.trim().length > 0
      ? call.stopLoss.trim()
      : null;

  const plannedTakeProfits: PublicExperimentTakeProfit[] = Array.isArray(call.takeProfits)
    ? call.takeProfits.map((tp) => ({
        label: tp.label,
        multiple: tp.multiple,
        ...(tp.targetMc ? { targetMc: tp.targetMc } : {}),
      }))
    : [];

  const events: PublicExperimentEvent[] = Array.isArray(call.lifecycleEvents)
    ? call.lifecycleEvents
        .map((ev) => ({
          state: ev.state,
          at: ev.at,
          ...(ev.note ? { note: ev.note } : {}),
        }))
        .sort((a, b) => {
          const ta = Date.parse(a.at);
          const tb = Date.parse(b.at);
          if (Number.isFinite(ta) && Number.isFinite(tb)) return ta - tb;
          return a.at.localeCompare(b.at);
        })
    : [];

  return {
    name: call.name,
    ticker: call.ticker,
    chain: call.chain,
    ca: call.ca,
    entryMarketCap,
    plannedTakeProfits,
    plannedStopLoss,
    publishedAt: call.publishedAt ?? null,
    updatedAt: call.updatedAt ?? null,
    events,
  };
}

export function deriveExperimentStatus(
  base: Pick<ExperimentRecord, 'status'>,
  state: ExperimentRecordState
): ExperimentStatus {
  if (state.kind === 'RESOLVED') {
    return state.outcome.closed ? 'SEALED' : 'LIVE';
  }
  return base.status;
}

export function resolveExperimentRecord(
  base: ExperimentRecord,
  calls: ReadonlyArray<ExperimentCallSource> | null,
  reservedTicker: string = tokenConfig.ticker
): ExperimentRecordState {
  if (!base.linkedCallId) {
    return { kind: 'NOT_LINKED' };
  }
  if (calls === null) {
    return { kind: 'UNAVAILABLE' };
  }

  const matched = calls.find((call) => call.id === base.linkedCallId);
  if (!matched) {
    return { kind: 'NOT_PUBLISHED' };
  }

  if (matched.publishStatus === 'DRAFT' || matched.publishStatus === 'ARCHIVED') {
    return { kind: 'NOT_PUBLISHED' };
  }

  if (
    PRE_LAUNCH &&
    reservedTicker &&
    normalizeTicker(matched.ticker) === normalizeTicker(reservedTicker)
  ) {
    return { kind: 'NOT_PUBLISHED' };
  }

  return {
    kind: 'RESOLVED',
    data: buildPublicExperimentRecord(matched),
    outcome: deriveExperimentOutcome(matched),
  };
}

export function applyExperimentOverrides(
  baseList: ReadonlyArray<ExperimentRecord>,
  overrides: Readonly<Record<string, ExperimentOverride>>
): ExperimentRecord[] {
  return baseList.map((base) => {
    const ov = overrides[base.slug.trim().toLowerCase()];
    if (!ov || ov.linkedCallId === undefined) {
      return base;
    }
    return {
      ...base,
      linkedCallId: ov.linkedCallId ?? undefined,
    };
  });
}

export interface ResolveExperimentsOptions {
  assetExists?: (publicRelPath: string) => boolean;
}

export function resolveExperiments(
  baseList: ReadonlyArray<ExperimentRecord>,
  calls: ReadonlyArray<ExperimentCallSource> | null,
  episodes: ReadonlyArray<ExperimentEpisode>,
  options: ResolveExperimentsOptions = {}
): ResolvedExperiment[] {
  const episodeBySlug = new Map<string, ExperimentEpisode>();
  for (const ep of episodes) {
    episodeBySlug.set(ep.experimentSlug.trim().toLowerCase(), ep);
  }
  const allEpisodes = Array.from(episodeBySlug.values());

  return baseList.map((base) => {
    const record = resolveExperimentRecord(base, calls);
    const status = deriveExperimentStatus(base, record);
    const candidateEpisode = episodeBySlug.get(base.slug.trim().toLowerCase()) ?? null;
    const episode = selectPublishableEpisode(candidateEpisode, record, {
      allEpisodes,
      assetExists: options.assetExists,
    });

    return {
      ...base,
      status,
      record,
      episode,
    };
  });
}
