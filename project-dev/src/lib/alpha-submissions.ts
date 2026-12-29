import type { SubmissionChain } from './chains';

export const SUBMISSION_STATUSES = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'MORE_INFO_REQUIRED',
  'SHORTLISTED',
  'PUBLISHED',
  'REJECTED',
] as const;

export type AlphaSubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const ACTIVE_SUBMISSION_STATUSES: readonly AlphaSubmissionStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'MORE_INFO_REQUIRED',
  'SHORTLISTED',
];

export type SubmissionActor = 'SUBMITTER' | 'ADMIN' | 'SYSTEM';

export interface AlphaSubmissionEvent {
  id: string;
  fromStatus: AlphaSubmissionStatus | null;
  toStatus: AlphaSubmissionStatus;
  actor: SubmissionActor;
  at: string;
  message?: string;
}

export interface SubmissionMarketSnapshot {
  name?: string | null;
  symbol?: string | null;
  marketCap?: number | null;
  volume24h?: number | null;
  priceChange24h?: number | null;
  liquidity?: number | null;
  source?: string | null;
  stale?: boolean;
  capturedAt: string;
}

export interface AlphaSubmissionRecord {
  id: string;
  submissionCode: string; // TRN-XXXXXX
  submitterWallet: string;
  chain: SubmissionChain;
  ca: string;
  normalizedCa: string;
  dedupKey: string; // CHAIN:normalizedCa
  ticker: string;
  note?: string;
  xUrl: string;
  websiteUrl: string;
  marketSnapshot?: SubmissionMarketSnapshot | null;
  status: AlphaSubmissionStatus;
  createdAt: string;
  updatedAt: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  moreInfoMessage?: string | null;
  rejectionReason?: string | null;
  internalNotes?: string | null;
  cooldownUntil?: string | null;
  publishedCallId?: string | null;
  publishedAt?: string | null;
  events: AlphaSubmissionEvent[];
}

export interface AlphaSubmissionIdempotencyRecord {
  key: string;
  wallet: string;
  payloadHash: string;
  statusCode: number;
  responseBody: Record<string, unknown>;
  createdAt: string;
  expiresAt: string;
}

export interface ContributorSubmissionDto {
  id: string;
  submissionCode: string;
  submitterWallet: string;
  chain: SubmissionChain;
  ca: string;
  ticker: string;
  note?: string;
  xUrl: string;
  websiteUrl: string;
  marketSnapshot?: SubmissionMarketSnapshot | null;
  status: AlphaSubmissionStatus;
  createdAt: string;
  updatedAt: string;
  moreInfoMessage?: string | null;
  rejectionReason?: string | null;
  cooldownUntil?: string | null;
  publishedCallId?: string | null;
  publishedAt?: string | null;
  events: AlphaSubmissionEvent[];
}

export interface AdminSubmissionDto extends ContributorSubmissionDto {
  normalizedCa: string;
  dedupKey: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  internalNotes?: string | null;
}

export const MAX_SUBMISSION_BODY_BYTES = 8 * 1024; // 8 KB
export const IDEMPOTENCY_RETENTION_MS = 24 * 60 * 60 * 1000; // 24 hours
export const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidV4(val: unknown): val is string {
  return typeof val === 'string' && UUID_V4_REGEX.test(val.trim());
}

/** Strips private reviewer identity & internalNotes before returning to contributors. */
export function toContributorSubmissionDto(rec: AlphaSubmissionRecord): ContributorSubmissionDto {
  return {
    id: rec.id,
    submissionCode: rec.submissionCode,
    submitterWallet: rec.submitterWallet,
    chain: rec.chain,
    ca: rec.ca,
    ticker: rec.ticker,
    ...(rec.note ? { note: rec.note } : {}),
    xUrl: rec.xUrl,
    websiteUrl: rec.websiteUrl,
    ...(rec.marketSnapshot ? { marketSnapshot: rec.marketSnapshot } : {}),
    status: rec.status,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    ...(rec.moreInfoMessage ? { moreInfoMessage: rec.moreInfoMessage } : {}),
    ...(rec.rejectionReason ? { rejectionReason: rec.rejectionReason } : {}),
    ...(rec.cooldownUntil ? { cooldownUntil: rec.cooldownUntil } : {}),
    ...(rec.publishedCallId ? { publishedCallId: rec.publishedCallId } : {}),
    ...(rec.publishedAt ? { publishedAt: rec.publishedAt } : {}),
    events: Array.isArray(rec.events) ? rec.events : [],
  };
}

export function toAdminSubmissionDto(rec: AlphaSubmissionRecord): AdminSubmissionDto {
  return {
    ...toContributorSubmissionDto(rec),
    normalizedCa: rec.normalizedCa,
    dedupKey: rec.dedupKey,
    reviewedBy: rec.reviewedBy ?? null,
    reviewedAt: rec.reviewedAt ?? null,
    internalNotes: rec.internalNotes ?? null,
  };
}

export function normalizeSubmissionTicker(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^\$+/, '').toUpperCase();
  if (cleaned.length < 1 || cleaned.length > 16) return null;
  if (!/^[A-Z0-9._-]+$/.test(cleaned)) return null;
  return cleaned;
}

export function validateSubmissionNote(raw: unknown): { ok: true; note?: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null || raw === '') {
    return { ok: true, note: undefined };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Research note must be a string.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 280) {
    return { ok: false, error: 'Research note must not exceed 280 characters.' };
  }
  return { ok: true, note: trimmed || undefined };
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.startsWith('fe80:') ||
    h.startsWith('fc00:') ||
    h.startsWith('fd00:')
  ) {
    return true;
  }
  // IPv4 private/loopback/link-local ranges
  const ipv4 = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}

export function validateHttpsWebsiteUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null || (typeof raw === 'string' && !raw.trim())) {
    return { ok: true, url: '' };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Website URL must be a string.' };
  }
  const input = raw.trim();
  if (/^(javascript|data|vbscript|file):/i.test(input)) {
    return { ok: false, error: 'Unsafe website URL scheme rejected.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: 'Malformed website URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Website URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'Website URL must not contain embedded credentials.' };
  }
  if (isPrivateOrLocalHost(parsed.hostname) || !parsed.hostname.includes('.')) {
    return { ok: false, error: 'Website URL host is not allowed.' };
  }
  return { ok: true, url: parsed.toString() };
}

const ALLOWED_X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com']);

export function validateXUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'X profile or post URL is required.' };
  }
  const input = raw.trim();
  if (/^(javascript|data|vbscript|file):/i.test(input)) {
    return { ok: false, error: 'Unsafe X URL scheme rejected.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    return { ok: false, error: 'Malformed X URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'X URL must use HTTPS.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'X URL must not contain embedded credentials.' };
  }
  if (!ALLOWED_X_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { ok: false, error: 'X URL host must be x.com or twitter.com.' };
  }
  if (!parsed.pathname || parsed.pathname === '/') {
    return { ok: false, error: 'X URL must include a profile or post path.' };
  }
  return { ok: true, url: parsed.toString() };
}

const PERMITTED_ADMIN_TRANSITIONS: Record<AlphaSubmissionStatus, readonly AlphaSubmissionStatus[]> = {
  SUBMITTED: ['UNDER_REVIEW', 'SHORTLISTED', 'MORE_INFO_REQUIRED', 'REJECTED'],
  UNDER_REVIEW: ['SHORTLISTED', 'MORE_INFO_REQUIRED', 'REJECTED'],
  MORE_INFO_REQUIRED: ['UNDER_REVIEW', 'REJECTED'],
  SHORTLISTED: ['REJECTED'], // PUBLISHED is permitted ONLY via Admin Call Editor (/api/alphas)
  PUBLISHED: [],
  REJECTED: [],
};

export function isAdminTransitionPermitted(
  fromStatus: AlphaSubmissionStatus,
  toStatus: AlphaSubmissionStatus
): boolean {
  return PERMITTED_ADMIN_TRANSITIONS[fromStatus]?.includes(toStatus) ?? false;
}
