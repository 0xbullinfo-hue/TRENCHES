import { getTokenLaunchState, POST_LAUNCH, tokenConfig } from '@/lib/config/token';

export type ExperimentStatus = 'LIVE' | 'IN_PROGRESS' | 'SEALED' | 'LOCKED';

export interface ExperimentRecord {
  id: string;
  code: string;
  slug: string;
  number: number;
  title: string;
  subtitle: string;
  status: ExperimentStatus;
  category: string;
  summary: string;
  purpose: string;
  documentation: string[];
  details: string[];
  artworkSrc?: string;
  artworkAlt?: string;
  note?: string;
  /**
   * Explicit, code-reviewed opt-in link to an Admin Call Editor record (`AlphaRecord.id`).
   * Linking makes that call's CA, entry market cap, planned TP/SL levels, and outcome
   * PUBLIC on /experiments. Never infer links from `serialTag`.
   * An experiment with `linkedCallId` must not be `LOCKED`.
   */
  linkedCallId?: string;
  /** Optional factual ISO-8601 modification date when verified; omit if unknown. */
  updatedAt?: string;
}

export const TOTAL_EXPERIMENT_SLOTS = 50;

function formatExpCode(num: number): string {
  return `EXP${String(num).padStart(2, '0')}`;
}

export function getAllExperiments(): ExperimentRecord[] {
  const tokenState = getTokenLaunchState();

  const exp01: ExperimentRecord = {
    id: 'EXP01',
    code: 'EXP01',
    slug: 'exp01',
    number: 1,
    title: POST_LAUNCH ? `${tokenConfig.ticker} — ${tokenConfig.name}` : tokenConfig.name,
    subtitle: 'First Public Experiment & Herd Ascent',
    status: tokenState.isBuyLive ? 'LIVE' : 'IN_PROGRESS',
    category: 'FLAGSHIP',
    summary: POST_LAUNCH
      ? `${tokenConfig.ticker} is Experiment 01 in the TRENCHLABS series on ${tokenConfig.chain}. Greg checks the rock first — then climbs with the Herd.`
      : 'Experiment 01 introduces Greg the Grinding Goat, Pip, and the Herd as the opening milestone of the 50-experiment TRENCHLABS climb.',
    purpose:
      'Establish the meme-first public identity of TRENCHLABS around Greg the Grinding Goat, unite the Herd community, and provide public read-only contract risk checks via CA Analyst.',
    documentation: [
      'Brand architecture: TRENCHLABS leads the EXP01–EXP50 public experiment series; Greg the Grinding Goat is the central mascot; Pip and the Herd form the community.',
      tokenState.isContractLive
        ? `Authoritative Solana Contract Address published on-site: ${tokenState.displayCa}.`
        : 'Verification safeguard: Copy CA and Pump.fun links remain disabled in code until an authoritative Solana contract address is configured.',
      'Public read-only tools included in EXP01: Homepage identity guide, Greg sticker pack, 50-slot EXP index (/experiments), and multi-chain CA Analyst scanner (/scanner).',
    ],
    details: [
      `Core thesis: lead with Greg and verifiable public tooling before noise or hype.`,
      tokenState.isContractLive
        ? `Verified ${tokenConfig.chain} Contract Address: ${tokenState.displayCa}`
        : `Deployment policy: Copy CA and Pump.fun links stay locked until an authoritative Solana contract address is configured.`,
      'Community access: Meme showcase, Public CA Analyst scanner, sticker pack, and EXP01 field notes stay open without gating.',
    ],
    artworkSrc: '/images/brand/banners/hero-desktop.webp',
    artworkAlt:
      'Greg the Goat with coffee mug, Pip in his blue cap, and the Herd climbing The Rock toward the summit flag',
    note: tokenState.statusDescription,
  };

  const exp02: ExperimentRecord = {
    id: 'EXP02',
    code: 'EXP02',
    slug: 'exp02',
    number: 2,
    title: 'The Next Ascent',
    subtitle: 'Locked Utility & Community Quests',
    status: 'LOCKED',
    category: 'NEXT EXPEDITION',
    summary:
      'Opens only after EXP01 launches publicly and stabilizes. Reserved for the second documented milestone in the 50-experiment climb.',
    details: [
      'Container EXP02 remains locked until EXP01 deployment milestones are verified.',
      'No launch date, token allocation, or unbuilt utility promise is published prior to verification.',
    ],
    purpose: 'Reserve slot EXP02 for the second public TRENCHLABS milestone following EXP01 deployment.',
    documentation: ['EXP02 container remains locked until EXP01 deployment stabilizes and is verified in public.'],
    artworkSrc: '/images/brand/experiments/exp01-sealed.webp',
    artworkAlt: 'Locked TRENCHLABS laboratory containment canister awaiting deployment',
    note: 'Locked — opens only after EXP01 launch verification.',
  };

  const exp03: ExperimentRecord = {
    id: 'EXP03',
    code: 'EXP03',
    slug: 'exp03',
    number: 3,
    title: 'Above The Rock',
    subtitle: 'Future Field Deployment Slot',
    status: 'LOCKED',
    category: 'EXPEDITION ARCHIVE',
    summary:
      'Locked slot reserved for the third milestone in the 50-experiment TRENCHLABS climb.',
    details: [
      'All EXP03 deliverables remain locked until formally documented.',
      'Outcomes are recorded only when observable in public.',
    ],
    purpose: 'Reserve slot EXP03 for the third TRENCHLABS milestone in the climb up The Rock.',
    documentation: ['EXP03 container remains locked until scope, implementation, and verification are published.'],
    note: 'Locked — details release only after verified deployment.',
  };

  const lockedSlots: ExperimentRecord[] = Array.from({ length: 47 }, (_, idx) => {
    const num = idx + 4;
    const code = formatExpCode(num);
    return {
      id: code,
      code,
      slug: code.toLowerCase(),
      number: num,
      title: `Locked Slot ${code}`,
      subtitle: 'Unopened Experiment Slot',
      status: 'LOCKED',
      category: 'LOCKED SLOT',
      summary: `${code} is still in the crate. It opens only when the experiment goes live.`,
      details: [
        `${code} has not been deployed or documented yet.`,
        'TRENCHLABS never backfills synthetic metrics, outcomes, or release dates for locked slots.',
      ],
      purpose: `Reserve numbered slot ${code} in the 50-experiment TRENCHLABS sequence.`,
      documentation: [`${code} has not been opened or deployed yet.`],
      note: 'Locked until verified public release.',
    };
  });

  return [exp01, exp02, exp03, ...lockedSlots];
}

export function getExperimentBySlug(slug: string): ExperimentRecord | null {
  const normalized = slug.trim().toLowerCase();
  return getAllExperiments().find((exp) => exp.slug === normalized) ?? null;
}

export function summarizeExperimentProgress(items: ReadonlyArray<Pick<ExperimentRecord, 'status'>> = getAllExperiments()): {
  total: number;
  live: number;
  inProgress: number;
  sealed: number;
  locked: number;
  activeCount: number;
  progressPct: number;
} {
  let live = 0;
  let inProgress = 0;
  let sealed = 0;
  let locked = 0;
  for (const item of items) {
    if (item.status === 'LIVE') live += 1;
    else if (item.status === 'IN_PROGRESS') inProgress += 1;
    else if (item.status === 'SEALED') sealed += 1;
    else locked += 1;
  }
  const total = items.length;
  const activeCount = live + inProgress + sealed;
  const progressPct = total > 0 ? Math.round((activeCount / total) * 100) : 0;
  return { total, live, inProgress, sealed, locked, activeCount, progressPct };
}
