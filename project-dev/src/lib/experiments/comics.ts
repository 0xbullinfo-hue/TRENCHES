/**
 * Experiment comic episode schema, structural validator, continuity & factual audit,
 * and review/approval gate.
 *
 * 13-step Experiment Comic Publishing Workflow (spec §8):
 *  1. Create the factual experiment record (`AlphaRecord` in the Admin Call Editor).
 *  2. Define the token's unique protagonist character (`ExperimentCharacter`).
 *  3. Establish the character's personality and visual identity.
 *  4. Develop the continuous four-card storyline.
 *  5. Write all 16 panels (four sequential cards × four panels).
 *  6. Produce the four comic cards with assets stored under `/images/experiments/`.
 *  7. Review character consistency across all 16 panels.
 *  8. Review story continuity and card-ending hooks (panels 4, 8, 12, 16).
 *  9. Verify all factual claims against the linked experiment record.
 * 10. Approve the comic by setting `reviewStatus: 'APPROVED'`, `reviewedBy`, and
 *     ISO-8601 `approvedAt` via an authorized Admin review action. Unreviewed / AI drafts stay `DRAFT`.
 * 11. Publish the experiment card and approved comic together cleanly.
 * 12. Update factual experiment results as the experiment progresses.
 * 13. Seal the story (`narrativeOutcome` matching the closed record) when the experiment closes.
 */

export const COMIC_CARD_TITLES = [
  'THE ARRIVAL',
  'INTO THE TRENCHES',
  'THE CLIMB',
  'THE AFTERMATH',
] as const;

export type ComicCardTitle = (typeof COMIC_CARD_TITLES)[number];

export interface ExperimentCharacter {
  id: string;
  name: string;
  appearance: string;
  personality: string;
  distinctiveFeatures: string[];
  dialogueStyle: string;
  motivation: string;
  experimentRole: string;
  universeRole: string;
  portraitSrc?: string;
  portraitAlt?: string;
}

export interface ComicDialogueLine {
  speaker: string;
  line: string;
}

export interface ComicPanel {
  number: number;
  imageSrc: string;
  alt: string;
  caption?: string;
  dialogue?: ComicDialogueLine[];
}

export interface ComicCard {
  index: 1 | 2 | 3 | 4;
  title: ComicCardTitle;
  panels: ComicPanel[];
}

export type NarrativeOutcome =
  | 'ONGOING'
  | 'CLOSED_PROFIT'
  | 'CLOSED_LOSS'
  | 'INVALIDATED'
  | 'CLOSED_OTHER';

export type EpisodeReviewStatus = 'DRAFT' | 'IN_REVIEW' | 'APPROVED';

export interface ExperimentEpisode {
  experimentSlug: string;
  episodeTitle: string;
  character: ExperimentCharacter;
  cover: {
    imageSrc: string;
    alt: string;
  };
  cards: ComicCard[];
  cameoCharacterIds?: string[];
  narrativeOutcome: NarrativeOutcome;
  reviewStatus: EpisodeReviewStatus;
  reviewedBy?: string;
  approvedAt?: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
}

export interface PublishableEpisode {
  episode: ExperimentEpisode;
  outdatedNarrative: boolean;
}

export interface FactualAuditResult {
  ok: boolean;
  outdated: boolean;
  errors: string[];
}

export interface EpisodeApprovalReadiness {
  canApprove: boolean;
  outdated: boolean;
  structureErrors: string[];
  continuityErrors: string[];
  collectionErrors: string[];
  factualErrors: string[];
  assetErrors: string[];
  allErrors: string[];
}

/**
 * Minimal structural view of resolved record state consumed by the publishing gate
 * (avoids circular imports between `comics.ts` and `resolve.ts`).
 */
export interface EpisodeRecordStateView {
  kind: 'NOT_LINKED' | 'UNAVAILABLE' | 'NOT_PUBLISHED' | 'RESOLVED';
  outcome?: {
    kind:
      | 'OPEN'
      | 'OPEN_PARTIAL_TARGET'
      | 'CLOSED_PROFIT'
      | 'CLOSED_LOSS'
      | 'INVALIDATED'
      | 'CLOSED_UNRECORDED'
      | 'CONFLICT';
    label?: string;
    closed: boolean;
  };
}

/**
 * Static code-reviewed experiment comic episodes manifest.
 * Runtime admin-managed episodes are persisted separately via `experiments-store.ts`.
 */
export const EXPERIMENT_EPISODES: ReadonlyArray<ExperimentEpisode> = [];

const IMAGE_PREFIX = '/images/experiments/';
const CORE_UNIVERSE_SPEAKERS = new Set(['greg', 'pip', 'narrator']);
const REALIZED_PROFIT_CLAIM_RE = /\b(tp\s*hit|took\s*profit|closed\s*in\s*profit)\b/i;

export function isValidExperimentImagePath(src: unknown): src is string {
  return (
    typeof src === 'string' &&
    src.startsWith(IMAGE_PREFIX) &&
    src.length > IMAGE_PREFIX.length &&
    !src.includes('..')
  );
}

export function validateEpisodeStructure(episode: ExperimentEpisode): ValidationResult {
  const errors: string[] = [];

  if (!episode.experimentSlug?.trim()) {
    errors.push('episode.experimentSlug is required.');
  }
  if (!episode.episodeTitle?.trim()) {
    errors.push('episode.episodeTitle is required.');
  }
  if (!episode.character?.id?.trim()) {
    errors.push('episode.character.id is required.');
  }
  if (!episode.character?.name?.trim()) {
    errors.push('episode.character.name is required.');
  }
  if (!episode.character?.personality?.trim()) {
    errors.push('episode.character.personality is required.');
  }
  if (!episode.character?.appearance?.trim()) {
    errors.push('episode.character.appearance is required.');
  }
  if (!episode.character?.motivation?.trim()) {
    errors.push('episode.character.motivation is required.');
  }
  if (!episode.cover || !isValidExperimentImagePath(episode.cover.imageSrc)) {
    errors.push(`episode.cover.imageSrc must start with "${IMAGE_PREFIX}".`);
  }
  if (!episode.cover?.alt?.trim()) {
    errors.push('episode.cover.alt must be non-empty.');
  }
  if (
    episode.character?.portraitSrc !== undefined &&
    episode.character.portraitSrc !== '' &&
    !isValidExperimentImagePath(episode.character.portraitSrc)
  ) {
    errors.push(`episode.character.portraitSrc must start with "${IMAGE_PREFIX}".`);
  }

  if (!Array.isArray(episode.cards) || episode.cards.length !== 4) {
    errors.push(
      `Expected exactly 4 comic cards, received ${Array.isArray(episode.cards) ? episode.cards.length : 0}.`
    );
    return { ok: false, errors };
  }

  for (let i = 0; i < 4; i += 1) {
    const card = episode.cards[i];
    const expectedIndex = i + 1;
    const expectedTitle = COMIC_CARD_TITLES[i];

    if (!card || card.index !== expectedIndex) {
      errors.push(`Card at position ${expectedIndex} must have index ${expectedIndex}.`);
    }
    if (!card || card.title !== expectedTitle) {
      errors.push(`Card ${expectedIndex} must have title "${expectedTitle}".`);
    }
    if (!card || !Array.isArray(card.panels) || card.panels.length !== 4) {
      errors.push(
        `Card ${expectedIndex} must contain exactly 4 panels, received ${Array.isArray(card?.panels) ? card.panels.length : 0}.`
      );
      continue;
    }

    for (let j = 0; j < 4; j += 1) {
      const panel = card.panels[j];
      const expectedNumber = i * 4 + j + 1;
      if (!panel || panel.number !== expectedNumber) {
        errors.push(`Card ${expectedIndex} panel slot ${j + 1} must have number ${expectedNumber}.`);
      }
      if (!panel || !isValidExperimentImagePath(panel.imageSrc)) {
        errors.push(`Panel ${expectedNumber} imageSrc must start with "${IMAGE_PREFIX}".`);
      }
      if (!panel || !panel.alt?.trim()) {
        errors.push(`Panel ${expectedNumber} alt text must be non-empty.`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

export function validateEpisodeCollection(
  episodes: ReadonlyArray<ExperimentEpisode>
): ValidationResult {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const seenSlugs = new Set<string>();

  for (const ep of episodes) {
    const slugKey = ep.experimentSlug?.trim().toLowerCase();
    if (slugKey) {
      if (seenSlugs.has(slugKey)) {
        errors.push(`Duplicate episode experimentSlug: "${ep.experimentSlug}".`);
      }
      seenSlugs.add(slugKey);
    }

    const idKey = ep.character?.id?.trim().toLowerCase();
    if (idKey) {
      if (seenIds.has(idKey)) {
        errors.push(`Duplicate protagonist character id: "${ep.character.id}".`);
      }
      seenIds.add(idKey);
    }

    const nameKey = ep.character?.name?.trim().toLowerCase();
    if (nameKey) {
      if (seenNames.has(nameKey)) {
        errors.push(`Duplicate protagonist character name: "${ep.character.name}".`);
      }
      seenNames.add(nameKey);
    }
  }

  for (const ep of episodes) {
    const selfId = ep.character?.id?.trim().toLowerCase();
    for (const cameoId of ep.cameoCharacterIds ?? []) {
      const key = cameoId.trim().toLowerCase();
      if (!key) continue;
      if (selfId && key === selfId) {
        errors.push(`Episode "${ep.experimentSlug}" cannot list its own protagonist as a cameo.`);
        continue;
      }
      if (!seenIds.has(key)) {
        errors.push(
          `Episode "${ep.experimentSlug}" references unknown cameo character id: "${cameoId}".`
        );
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

export function validateEpisodeContinuity(
  episode: ExperimentEpisode,
  allEpisodes: ReadonlyArray<ExperimentEpisode> = [episode]
): ValidationResult {
  const errors: string[] = [];
  const seenPanelImages = new Set<string>();

  const protagonistName = episode.character?.name?.trim().toLowerCase() || '';
  const protagonistFirstName = protagonistName.split(/\s+/)[0] || '';
  const allowedSpeakers = new Set<string>([...CORE_UNIVERSE_SPEAKERS]);
  if (protagonistName) allowedSpeakers.add(protagonistName);
  if (protagonistFirstName) allowedSpeakers.add(protagonistFirstName);

  const cameoIds = new Set((episode.cameoCharacterIds ?? []).map((id) => id.trim().toLowerCase()));
  for (const other of allEpisodes) {
    const charId = other.character?.id?.trim().toLowerCase();
    if (charId && cameoIds.has(charId) && other.character?.name?.trim()) {
      const cname = other.character.name.trim().toLowerCase();
      allowedSpeakers.add(cname);
      const cfirst = cname.split(/\s+/)[0];
      if (cfirst) allowedSpeakers.add(cfirst);
    }
  }

  for (const card of episode.cards ?? []) {
    for (const panel of card.panels ?? []) {
      const img = panel.imageSrc?.trim();
      if (img) {
        if (seenPanelImages.has(img)) {
          errors.push(`Panel ${panel.number} reuses image "${img}" already assigned to another panel.`);
        }
        seenPanelImages.add(img);
      }

      const hasCaption = Boolean(panel.caption?.trim());
      const validDialogueLines = (panel.dialogue ?? []).filter(
        (d) => Boolean(d?.speaker?.trim()) && Boolean(d?.line?.trim())
      );

      if (!hasCaption && validDialogueLines.length === 0) {
        errors.push(`Panel ${panel.number} must include a caption or at least one spoken line (no empty filler panels).`);
      }

      for (const d of panel.dialogue ?? []) {
        const sp = d?.speaker?.trim();
        const line = d?.line?.trim();
        if ((sp && !line) || (!sp && line)) {
          errors.push(`Panel ${panel.number} dialogue line requires both speaker and line.`);
          continue;
        }
        if (sp) {
          const spKey = sp.toLowerCase();
          if (!allowedSpeakers.has(spKey)) {
            errors.push(
              `Panel ${panel.number} speaker "${sp}" is neither protagonist "${episode.character?.name || ''}", core universe (Greg/Pip/Narrator), nor a declared cameo.`
            );
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

function narrativeMatchesOutcome(
  narrative: NarrativeOutcome,
  outcomeKind: NonNullable<EpisodeRecordStateView['outcome']>['kind']
): boolean {
  switch (narrative) {
    case 'CLOSED_PROFIT':
      return outcomeKind === 'CLOSED_PROFIT';
    case 'CLOSED_LOSS':
      return outcomeKind === 'CLOSED_LOSS';
    case 'INVALIDATED':
      return outcomeKind === 'INVALIDATED';
    case 'CLOSED_OTHER':
      return outcomeKind === 'CLOSED_UNRECORDED';
    default:
      return false;
  }
}

export function auditEpisodeFactualClaims(
  episode: ExperimentEpisode,
  recordState: EpisodeRecordStateView
): FactualAuditResult {
  const errors: string[] = [];
  let outdated = false;

  if (recordState.kind !== 'RESOLVED' || !recordState.outcome) {
    errors.push(
      'An experiment must be linked to a published, resolved factual call record before its comic episode can be approved or published.'
    );
    return { ok: false, outdated: false, errors };
  }

  const { outcome } = recordState;
  if (outcome.kind === 'CONFLICT') {
    errors.push(
      'The linked factual record is under conflict review (CONFLICT); resolve the record discrepancy before approving or publishing the comic.'
    );
    return { ok: false, outdated: false, errors };
  }

  if (episode.narrativeOutcome === 'ONGOING') {
    if (outcome.closed) {
      outdated = true;
      errors.push(
        `Outdated narrative: factual record is now closed (${outcome.label ?? outcome.kind}), while comic narrativeOutcome is still ONGOING. Update Card 04 and narrativeOutcome before re-approving.`
      );
    }
  } else if (!narrativeMatchesOutcome(episode.narrativeOutcome, outcome.kind)) {
    errors.push(
      `Narrative outcome "${episode.narrativeOutcome}" does not match authoritative record outcome "${outcome.kind}".`
    );
  }

  const permitsProfitClaim =
    outcome.kind === 'CLOSED_PROFIT' || outcome.kind === 'OPEN_PARTIAL_TARGET';
  if (!permitsProfitClaim) {
    for (const card of episode.cards ?? []) {
      for (const panel of card.panels ?? []) {
        const texts = [
          panel.caption ?? '',
          ...(panel.dialogue ?? []).map((d) => d.line ?? ''),
        ];
        for (const text of texts) {
          if (REALIZED_PROFIT_CLAIM_RE.test(text)) {
            errors.push(
              `Panel ${panel.number} claims realized take-profit ("${text.trim()}") while record outcome is "${outcome.kind}".`
            );
          }
        }
      }
    }
  }

  return { ok: errors.length === 0, outdated, errors };
}

export function evaluateEpisodeApprovalReadiness(
  episode: ExperimentEpisode,
  recordState: EpisodeRecordStateView,
  allEpisodes: ReadonlyArray<ExperimentEpisode> = [episode],
  assetExists?: (publicRelPath: string) => boolean
): EpisodeApprovalReadiness {
  const structureErrors = validateEpisodeStructure(episode).errors;
  const continuityErrors = validateEpisodeContinuity(episode, allEpisodes).errors;
  const collectionResult = validateEpisodeCollection(allEpisodes);
  const idKey = episode.character?.id?.trim().toLowerCase();
  const nameKey = episode.character?.name?.trim().toLowerCase();
  const slugKey = episode.experimentSlug?.trim().toLowerCase();
  const collectionErrors = collectionResult.errors.filter(
    (msg) =>
      msg.includes(`"${episode.experimentSlug}"`) ||
      (Boolean(idKey) && msg.toLowerCase().includes(`"${idKey}"`)) ||
      (Boolean(nameKey) && msg.toLowerCase().includes(`"${nameKey}"`)) ||
      (Boolean(slugKey) && msg.toLowerCase().includes(`"${slugKey}"`))
  );
  const factual = auditEpisodeFactualClaims(episode, recordState);
  const assetErrors: string[] = [];

  if (assetExists) {
    if (episode.cover?.imageSrc && !assetExists(episode.cover.imageSrc)) {
      assetErrors.push(`Cover asset missing under public/: ${episode.cover.imageSrc}`);
    }
    if (episode.character?.portraitSrc && !assetExists(episode.character.portraitSrc)) {
      assetErrors.push(`Portrait asset missing under public/: ${episode.character.portraitSrc}`);
    }
    for (const card of episode.cards ?? []) {
      for (const panel of card.panels ?? []) {
        if (panel.imageSrc && !assetExists(panel.imageSrc)) {
          assetErrors.push(
            `Panel ${panel.number} asset missing under public/: ${panel.imageSrc}`
          );
        }
      }
    }
  }

  const allErrors = [
    ...structureErrors,
    ...continuityErrors,
    ...collectionErrors,
    ...factual.errors,
    ...assetErrors,
  ];

  return {
    canApprove: allErrors.length === 0,
    outdated: factual.outdated,
    structureErrors,
    continuityErrors,
    collectionErrors,
    factualErrors: factual.errors,
    assetErrors,
    allErrors,
  };
}

export interface SelectPublishableEpisodeOptions {
  allEpisodes?: ReadonlyArray<ExperimentEpisode>;
  assetExists?: (publicRelPath: string) => boolean;
}

/**
 * Publication gate: prevents unapproved, structurally invalid, discontinuous,
 * asset-missing, mismatched, or outdated episodes from being published publicly.
 */
export function selectPublishableEpisode(
  episode: ExperimentEpisode | undefined | null,
  recordState: EpisodeRecordStateView,
  options: SelectPublishableEpisodeOptions = {}
): PublishableEpisode | null {
  if (!episode) return null;
  if (episode.reviewStatus !== 'APPROVED') return null;
  if (!episode.reviewedBy?.trim()) return null;
  if (!episode.approvedAt || !Number.isFinite(Date.parse(episode.approvedAt))) return null;

  const allEpisodes = options.allEpisodes ?? [episode];
  const readiness = evaluateEpisodeApprovalReadiness(
    episode,
    recordState,
    allEpisodes,
    options.assetExists
  );
  if (!readiness.canApprove) {
    return null;
  }

  return { episode, outdatedNarrative: false };
}

export function createDraftEpisodeTemplate(slug: string): ExperimentEpisode {
  const normalized = slug.trim().toLowerCase();
  const code = normalized.toUpperCase();
  return {
    experimentSlug: normalized,
    episodeTitle: '',
    character: {
      id: `${normalized}-protagonist`,
      name: '',
      appearance: '',
      personality: '',
      distinctiveFeatures: [''],
      dialogueStyle: '',
      motivation: '',
      experimentRole: '',
      universeRole: '',
    },
    cover: {
      imageSrc: `/images/experiments/${normalized}/cover.webp`,
      alt: `${code} comic cover`,
    },
    cards: COMIC_CARD_TITLES.map((title, idx) => {
      const cardIndex = (idx + 1) as 1 | 2 | 3 | 4;
      const start = idx * 4 + 1;
      return {
        index: cardIndex,
        title,
        panels: [0, 1, 2, 3].map((offset) => {
          const number = start + offset;
          return {
            number,
            imageSrc: `/images/experiments/${normalized}/panel-${String(number).padStart(2, '0')}.webp`,
            alt: '',
            caption: '',
            dialogue: [],
          };
        }),
      };
    }),
    cameoCharacterIds: [],
    narrativeOutcome: 'ONGOING',
    reviewStatus: 'DRAFT',
  };
}
