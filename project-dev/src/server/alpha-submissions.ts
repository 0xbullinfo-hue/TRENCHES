import crypto from 'crypto';
import {
  ACTIVE_SUBMISSION_STATUSES,
  IDEMPOTENCY_RETENTION_MS,
  isAdminTransitionPermitted,
  toAdminSubmissionDto,
  toContributorSubmissionDto,
  type AdminSubmissionDto,
  type AlphaSubmissionEvent,
  type AlphaSubmissionIdempotencyRecord,
  type AlphaSubmissionRecord,
  type AlphaSubmissionStatus,
  type ContributorSubmissionDto,
  type SubmissionActor,
  type SubmissionMarketSnapshot,
} from '@/lib/alpha-submissions';
import { toInternalAlphaChain, type SubmissionChain } from '@/lib/chains';
import { loadDb, saveDb, withDbLock } from '@/server/db';
import { loadCallsRegistry, resolvePublishStatus } from '@/server/alphas-data';

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function getSubmissionConfig() {
  return {
    rateLimitSubmitPerWallet: envInt('RATE_LIMIT_SUBMIT_PER_WALLET', 5),
    rateLimitSubmitPerIp: envInt('RATE_LIMIT_SUBMIT_PER_IP', 20),
    rateLimitLookupPerWallet: envInt('RATE_LIMIT_LOOKUP_PER_WALLET', 30),
    rateLimitAdminQueue: envInt('RATE_LIMIT_ADMIN_QUEUE', 120),
    rateLimitAdminPatch: envInt('RATE_LIMIT_ADMIN_PATCH', 60),
    resubmitCooldownDays: envInt('SUBMISSION_RESUBMIT_COOLDOWN_DAYS', 30),
    reconcileBatchSize: envInt('ADMIN_REVIEW_RECONCILE_BATCH_SIZE', 10),
  };
}

export function hashSubmissionPayload(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function generateSubmissionCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(6);
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return `TRN-${out}`;
}

function buildSubmissionEvent(params: {
  fromStatus: AlphaSubmissionStatus | null;
  toStatus: AlphaSubmissionStatus;
  actor: SubmissionActor;
  at: string;
  message?: string;
}): AlphaSubmissionEvent {
  return {
    id: `subev:${crypto.randomUUID()}`,
    fromStatus: params.fromStatus,
    toStatus: params.toStatus,
    actor: params.actor,
    at: params.at,
    ...(params.message ? { message: params.message } : {}),
  };
}

function appendUniqueSubmissionEvent(
  events: AlphaSubmissionEvent[],
  next: AlphaSubmissionEvent
): AlphaSubmissionEvent[] {
  const existing = Array.isArray(events) ? [...events] : [];
  const last = existing[existing.length - 1];
  if (
    last &&
    last.fromStatus === next.fromStatus &&
    last.toStatus === next.toStatus &&
    last.actor === next.actor &&
    (last.message || '') === (next.message || '')
  ) {
    return existing;
  }
  existing.push(next);
  return existing;
}

function pruneExpiredIdempotency(
  records: AlphaSubmissionIdempotencyRecord[],
  nowMs: number
): AlphaSubmissionIdempotencyRecord[] {
  return (records || []).filter((r) => {
    const exp = Date.parse(r.expiresAt);
    return Number.isFinite(exp) && exp > nowMs;
  });
}

export type CreateSubmissionResult =
  | {
      ok: true;
      statusCode: 200 | 201;
      replayed: boolean;
      submission: ContributorSubmissionDto;
    }
  | {
      ok: false;
      statusCode: 409 | 429;
      error: 'IDEMPOTENCY_CONFLICT' | 'DUPLICATE_SUBMISSION' | 'COOLDOWN_ACTIVE';
      message: string;
      cooldownUntil?: string;
    };

export async function createAlphaSubmission(params: {
  wallet: string;
  chain: SubmissionChain;
  ca: string;
  normalizedCa: string;
  dedupKey: string;
  ticker: string;
  note?: string;
  xUrl: string;
  websiteUrl: string;
  idempotencyKey: string;
  payloadHash: string;
  marketSnapshot?: SubmissionMarketSnapshot | null;
}): Promise<CreateSubmissionResult> {
  const cfg = getSubmissionConfig();
  return await withDbLock(async () => {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const db = await loadDb();
    const submissions = db.alpha_submissions ?? [];
    const dedupIndex = db.alpha_submission_dedup_index ?? {};
    const activeIdem = pruneExpiredIdempotency(db.alpha_submission_idempotency ?? [], nowMs);

    // 1. Check 24-hour Idempotency-Key retention scoped by verified wallet
    const existingIdem = activeIdem.find(
      (r) => r.key === params.idempotencyKey && r.wallet === params.wallet
    );
    if (existingIdem) {
      if (existingIdem.payloadHash !== params.payloadHash) {
        return {
          ok: false,
          statusCode: 409,
          error: 'IDEMPOTENCY_CONFLICT',
          message: 'Idempotency-Key already used with a different request payload.',
        };
      }
      const storedSub = existingIdem.responseBody.submission as ContributorSubmissionDto;
      return {
        ok: true,
        statusCode: 200,
        replayed: true,
        submission: storedSub,
      };
    }

    // 2. Check active / published duplicates in alpha_submissions + dedup index
    const indexedId = dedupIndex[params.dedupKey];
    const matchingTokenSubs = submissions.filter(
      (s) => s.dedupKey === params.dedupKey || (indexedId && s.id === indexedId)
    );

    const publishedSub = matchingTokenSubs.find((s) => s.status === 'PUBLISHED');
    if (publishedSub) {
      return {
        ok: false,
        statusCode: 409,
        error: 'DUPLICATE_SUBMISSION',
        message: 'A published Alpha call already exists for this chain and contract address.',
      };
    }

    const activeSub = matchingTokenSubs.find((s) => ACTIVE_SUBMISSION_STATUSES.includes(s.status));
    if (activeSub) {
      return {
        ok: false,
        statusCode: 409,
        error: 'DUPLICATE_SUBMISSION',
        message: 'An active submission already exists for this chain and contract address.',
      };
    }

    // Also block if a published Alpha call already exists in calls registry for this chain/CA
    const internalChain = toInternalAlphaChain(params.chain);
    const registry = await loadCallsRegistry();
    const existingPublishedCall = registry.find((c) => {
      if ((c.publishStatus || 'PUBLISHED') !== 'PUBLISHED') return false;
      if (c.chain !== internalChain) return false;
      const cNorm = params.chain === 'SOLANA' ? c.ca : c.ca.toLowerCase();
      return cNorm === params.normalizedCa;
    });
    if (existingPublishedCall) {
      return {
        ok: false,
        statusCode: 409,
        error: 'DUPLICATE_SUBMISSION',
        message: 'This token has already been published on TRENCHLABS.',
      };
    }

    // 3. Enforce 30-day rejection cooldown per (wallet, dedupKey)
    const rejectedByWallet = matchingTokenSubs
      .filter((s) => s.status === 'REJECTED' && s.submitterWallet === params.wallet && s.cooldownUntil)
      .sort((a, b) => Date.parse(b.cooldownUntil || '') - Date.parse(a.cooldownUntil || ''))[0];
    if (rejectedByWallet?.cooldownUntil) {
      const cooldownMs = Date.parse(rejectedByWallet.cooldownUntil);
      if (Number.isFinite(cooldownMs) && cooldownMs > nowMs) {
        return {
          ok: false,
          statusCode: 429,
          error: 'COOLDOWN_ACTIVE',
          message: `Resubmission cooldown active until ${rejectedByWallet.cooldownUntil}.`,
          cooldownUntil: rejectedByWallet.cooldownUntil,
        };
      }
    }

    // 4. Create new submission & initial SUBMITTER event
    const id = crypto.randomUUID();
    let submissionCode = generateSubmissionCode();
    const existingCodes = new Set(submissions.map((s) => s.submissionCode));
    while (existingCodes.has(submissionCode)) {
      submissionCode = generateSubmissionCode();
    }

    const record: AlphaSubmissionRecord = {
      id,
      submissionCode,
      submitterWallet: params.wallet,
      chain: params.chain,
      ca: params.ca,
      normalizedCa: params.normalizedCa,
      dedupKey: params.dedupKey,
      ticker: params.ticker,
      ...(params.note ? { note: params.note } : {}),
      xUrl: params.xUrl,
      websiteUrl: params.websiteUrl,
      marketSnapshot: params.marketSnapshot ?? null,
      status: 'SUBMITTED',
      createdAt: nowIso,
      updatedAt: nowIso,
      reviewedBy: null,
      reviewedAt: null,
      moreInfoMessage: null,
      rejectionReason: null,
      internalNotes: null,
      cooldownUntil: null,
      publishedCallId: null,
      publishedAt: null,
      events: [
        buildSubmissionEvent({
          fromStatus: null,
          toStatus: 'SUBMITTED',
          actor: 'SUBMITTER',
          at: nowIso,
          message: 'Submitted for review',
        }),
      ],
    };

    const dto = toContributorSubmissionDto(record);
    const expiresAt = new Date(nowMs + IDEMPOTENCY_RETENTION_MS).toISOString();
    const idemRecord: AlphaSubmissionIdempotencyRecord = {
      key: params.idempotencyKey,
      wallet: params.wallet,
      payloadHash: params.payloadHash,
      statusCode: 201,
      responseBody: { ok: true, submission: dto },
      createdAt: nowIso,
      expiresAt,
    };

    db.alpha_submissions = [record, ...submissions];
    db.alpha_submission_dedup_index = {
      ...dedupIndex,
      [params.dedupKey]: record.id,
    };
    db.alpha_submission_idempotency = [idemRecord, ...activeIdem];
    await saveDb(db);

    return {
      ok: true,
      statusCode: 201,
      replayed: false,
      submission: dto,
    };
  });
}

export async function listContributorSubmissions(wallet: string): Promise<ContributorSubmissionDto[]> {
  const db = await loadDb();
  return (db.alpha_submissions ?? [])
    .filter((s) => s.submitterWallet === wallet)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map(toContributorSubmissionDto);
}

export async function respondToMoreInfoSubmission(params: {
  id: string;
  wallet: string;
  note?: string;
  xUrl?: string;
  websiteUrl?: string;
}): Promise<
  | { ok: true; submission: ContributorSubmissionDto }
  | { ok: false; statusCode: 403 | 404 | 409; error: string; message: string }
> {
  return await withDbLock(async () => {
    const db = await loadDb();
    const submissions = [...(db.alpha_submissions ?? [])];
    const idx = submissions.findIndex((s) => s.id === params.id);
    if (idx === -1) {
      return { ok: false, statusCode: 404, error: 'NOT_FOUND', message: 'Submission not found.' };
    }
    const current = submissions[idx];
    if (current.submitterWallet !== params.wallet) {
      return {
        ok: false,
        statusCode: 403,
        error: 'FORBIDDEN',
        message: 'You can only respond to your own submissions.',
      };
    }
    if (current.status !== 'MORE_INFO_REQUIRED') {
      return {
        ok: false,
        statusCode: 409,
        error: 'INVALID_STATUS',
        message: 'Additional information can only be submitted when status is MORE_INFO_REQUIRED.',
      };
    }

    const nowIso = new Date().toISOString();
    const updated: AlphaSubmissionRecord = {
      ...current,
      ...(params.note !== undefined ? { note: params.note } : {}),
      ...(params.xUrl !== undefined ? { xUrl: params.xUrl } : {}),
      ...(params.websiteUrl !== undefined ? { websiteUrl: params.websiteUrl } : {}),
      status: 'UNDER_REVIEW',
      updatedAt: nowIso,
      events: appendUniqueSubmissionEvent(
        current.events,
        buildSubmissionEvent({
          fromStatus: 'MORE_INFO_REQUIRED',
          toStatus: 'UNDER_REVIEW',
          actor: 'SUBMITTER',
          at: nowIso,
          message: params.note || 'Contributor provided additional information',
        })
      ),
    };

    submissions[idx] = updated;
    db.alpha_submissions = submissions;
    await saveDb(db);

    return { ok: true, submission: toContributorSubmissionDto(updated) };
  });
}

/**
 * Reconciles bounded batch of partial publication failures where an Alpha call was
 * persisted with `sourceSubmissionId` (or marked in `alpha_submission_reconcile_markers`)
 * but the source submission remained `SHORTLISTED`. Never auto-publishes.
 */
export async function reconcilePendingSubmissionPublications(
  batchSize = getSubmissionConfig().reconcileBatchSize
): Promise<number> {
  return await withDbLock(async () => {
    const db = await loadDb();
    const submissions = [...(db.alpha_submissions ?? [])];
    const markers = { ...(db.alpha_submission_reconcile_markers ?? {}) };
    const registry = await loadCallsRegistry();
    const callsBySourceId = new Map<string, { id: string; publishedAt?: string | null }>();

    for (const c of registry) {
      if (resolvePublishStatus(c) !== 'PUBLISHED') continue;
      const srcId = (c as { sourceSubmissionId?: string | null }).sourceSubmissionId;
      if (srcId && !callsBySourceId.has(srcId)) {
        callsBySourceId.set(srcId, { id: c.id, publishedAt: c.publishedAt ?? null });
      }
    }

    let reconciled = 0;
    const nowIso = new Date().toISOString();
    const dedupIndex = { ...(db.alpha_submission_dedup_index ?? {}) };

    for (let i = 0; i < submissions.length && reconciled < batchSize; i += 1) {
      const sub = submissions[i];
      if (sub.status === 'PUBLISHED' && sub.publishedCallId) {
        if (markers[sub.id]) delete markers[sub.id];
        continue;
      }
      const marker = markers[sub.id];
      const matchedCall = callsBySourceId.get(sub.id);
      // Reconciler MUST verify an actual persisted PUBLISHED Alpha before transitioning submission
      if (!matchedCall) continue;
      const targetCallId = matchedCall.id;

      if (sub.status === 'SHORTLISTED' || sub.status === 'UNDER_REVIEW' || sub.status === 'SUBMITTED') {
        const pubAt = matchedCall?.publishedAt || marker?.recordedAt || nowIso;
        submissions[i] = {
          ...sub,
          status: 'PUBLISHED',
          publishedCallId: targetCallId,
          publishedAt: pubAt,
          updatedAt: nowIso,
          events: appendUniqueSubmissionEvent(
            sub.events,
            buildSubmissionEvent({
              fromStatus: sub.status,
              toStatus: 'PUBLISHED',
              actor: 'SYSTEM',
              at: nowIso,
              message: `Reconciled publication provenance (${targetCallId})`,
            })
          ),
        };
        dedupIndex[sub.dedupKey] = sub.id;
        delete markers[sub.id];
        reconciled += 1;
      }
    }

    if (reconciled > 0 || Object.keys(markers).length !== Object.keys(db.alpha_submission_reconcile_markers ?? {}).length) {
      db.alpha_submissions = submissions;
      db.alpha_submission_dedup_index = dedupIndex;
      db.alpha_submission_reconcile_markers = markers;
      await saveDb(db);
    }

    return reconciled;
  });
}

export async function listAdminSubmissions(params: {
  status?: AlphaSubmissionStatus | 'ALL';
  page?: number;
  pageSize?: number;
}): Promise<{
  items: AdminSubmissionDto[];
  counts: Record<AlphaSubmissionStatus | 'ALL', number>;
  page: number;
  pageSize: number;
  total: number;
  reconciledCount: number;
}> {
  const cfg = getSubmissionConfig();
  const reconciledCount = await reconcilePendingSubmissionPublications(cfg.reconcileBatchSize);
  const db = await loadDb();
  const all = [...(db.alpha_submissions ?? [])].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );

  const counts: Record<AlphaSubmissionStatus | 'ALL', number> = {
    ALL: all.length,
    SUBMITTED: 0,
    UNDER_REVIEW: 0,
    MORE_INFO_REQUIRED: 0,
    SHORTLISTED: 0,
    PUBLISHED: 0,
    REJECTED: 0,
  };
  for (const s of all) {
    counts[s.status] += 1;
  }

  const filtered =
    params.status && params.status !== 'ALL' ? all.filter((s) => s.status === params.status) : all;
  const page = Math.max(1, Math.floor(params.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(params.pageSize ?? 20)));
  const start = (page - 1) * pageSize;

  return {
    items: filtered.slice(start, start + pageSize).map(toAdminSubmissionDto),
    counts,
    page,
    pageSize,
    total: filtered.length,
    reconciledCount,
  };
}

export async function reviewAlphaSubmission(params: {
  id: string;
  adminWallet: string;
  toStatus?: AlphaSubmissionStatus;
  moreInfoMessage?: string;
  rejectionReason?: string;
  internalNotes?: string;
}): Promise<
  | { ok: true; submission: AdminSubmissionDto }
  | { ok: false; statusCode: 400 | 404 | 409; error: string; message: string }
> {
  const cfg = getSubmissionConfig();
  return await withDbLock(async () => {
    const db = await loadDb();
    const submissions = [...(db.alpha_submissions ?? [])];
    const idx = submissions.findIndex((s) => s.id === params.id);
    if (idx === -1) {
      return { ok: false, statusCode: 404, error: 'NOT_FOUND', message: 'Submission not found.' };
    }

    const current = submissions[idx];
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    if (params.toStatus === 'PUBLISHED') {
      return {
        ok: false,
        statusCode: 400,
        error: 'DIRECT_PUBLISH_FORBIDDEN',
        message: 'Submissions cannot be directly set to PUBLISHED; publish via Admin Call Editor.',
      };
    }

    let nextStatus = current.status;
    let nextEvents = current.events;
    let nextMoreInfo = current.moreInfoMessage ?? null;
    let nextRejectionReason = current.rejectionReason ?? null;
    let nextCooldown = current.cooldownUntil ?? null;

    if (params.toStatus && params.toStatus !== current.status) {
      if (!isAdminTransitionPermitted(current.status, params.toStatus)) {
        return {
          ok: false,
          statusCode: 409,
          error: 'INVALID_TRANSITION',
          message: `Cannot transition submission from ${current.status} to ${params.toStatus}.`,
        };
      }

      if (params.toStatus === 'MORE_INFO_REQUIRED') {
        const msg = params.moreInfoMessage?.trim() || '';
        if (!msg) {
          return {
            ok: false,
            statusCode: 400,
            error: 'MESSAGE_REQUIRED',
            message: 'A message is required when requesting additional information.',
          };
        }
        nextMoreInfo = msg.slice(0, 500);
      }

      if (params.toStatus === 'REJECTED') {
        const reason = params.rejectionReason?.trim() || '';
        if (!reason) {
          return {
            ok: false,
            statusCode: 400,
            error: 'REASON_REQUIRED',
            message: 'A rejection reason is required when rejecting a submission.',
          };
        }
        nextRejectionReason = reason.slice(0, 500);
        nextCooldown = new Date(
          nowMs + cfg.resubmitCooldownDays * 24 * 60 * 60 * 1000
        ).toISOString();
      }

      nextStatus = params.toStatus;
      nextEvents = appendUniqueSubmissionEvent(
        current.events,
        buildSubmissionEvent({
          fromStatus: current.status,
          toStatus: nextStatus,
          actor: 'ADMIN',
          at: nowIso,
          message:
            nextStatus === 'REJECTED'
              ? nextRejectionReason || undefined
              : nextStatus === 'MORE_INFO_REQUIRED'
                ? nextMoreInfo || undefined
                : `Status updated to ${nextStatus}`,
        })
      );
    }

    const updated: AlphaSubmissionRecord = {
      ...current,
      status: nextStatus,
      reviewedBy: params.adminWallet,
      reviewedAt: nowIso,
      updatedAt: nowIso,
      moreInfoMessage: nextMoreInfo,
      rejectionReason: nextRejectionReason,
      cooldownUntil: nextCooldown,
      ...(params.internalNotes !== undefined
        ? { internalNotes: params.internalNotes.trim().slice(0, 2000) || null }
        : {}),
      events: nextEvents,
    };

    submissions[idx] = updated;
    db.alpha_submissions = submissions;
    if (nextStatus === 'REJECTED') {
      const dedupIndex = { ...(db.alpha_submission_dedup_index ?? {}) };
      if (dedupIndex[current.dedupKey] === current.id) {
        delete dedupIndex[current.dedupKey];
      }
      db.alpha_submission_dedup_index = dedupIndex;
    }

    await saveDb(db);
    return { ok: true, submission: toAdminSubmissionDto(updated) };
  });
}

export async function verifySourceSubmissionForPublish(
  sourceSubmissionId: string
): Promise<
  | { ok: true; submission: AlphaSubmissionRecord }
  | { ok: false; statusCode: 404 | 409; message: string }
> {
  const db = await loadDb();
  const sub = (db.alpha_submissions ?? []).find((s) => s.id === sourceSubmissionId);
  if (!sub) {
    return { ok: false, statusCode: 404, message: 'Source submission not found.' };
  }
  if (sub.status === 'PUBLISHED' || sub.publishedCallId) {
    return {
      ok: false,
      statusCode: 409,
      message: 'Source submission has already been published.',
    };
  }
  if (sub.status !== 'SHORTLISTED') {
    return {
      ok: false,
      statusCode: 409,
      message: `Source submission must be SHORTLISTED before publication (current: ${sub.status}).`,
    };
  }
  return { ok: true, submission: sub };
}

export async function recordPublicationIntent(params: {
  submissionId: string;
  attemptId: string;
  callId: string;
}): Promise<
  | { ok: true }
  | { ok: false; statusCode: 404 | 409; message: string }
> {
  return await withDbLock(async () => {
    const db = await loadDb();
    const sub = (db.alpha_submissions ?? []).find((s) => s.id === params.submissionId);
    if (!sub) {
      return { ok: false, statusCode: 404, message: 'Source submission not found.' };
    }
    if (sub.status === 'PUBLISHED' || sub.publishedCallId) {
      return {
        ok: false,
        statusCode: 409,
        message: 'Source submission has already been published.',
      };
    }
    if (sub.status !== 'SHORTLISTED') {
      return {
        ok: false,
        statusCode: 409,
        message: `Source submission must be SHORTLISTED before publication (current: ${sub.status}).`,
      };
    }
    const markers = { ...(db.alpha_submission_reconcile_markers ?? {}) };
    markers[params.submissionId] = {
      submissionId: params.submissionId,
      attemptId: params.attemptId,
      callId: params.callId,
      state: 'INTENT_RECORDED',
      recordedAt: new Date().toISOString(),
    };
    db.alpha_submission_reconcile_markers = markers;
    await saveDb(db);
    return { ok: true };
  });
}

export async function recordSubmissionReconcileMarker(
  submissionId: string,
  callId: string
): Promise<void> {
  await withDbLock(async () => {
    const db = await loadDb();
    const markers = { ...(db.alpha_submission_reconcile_markers ?? {}) };
    const existing = markers[submissionId];
    markers[submissionId] = {
      submissionId,
      callId,
      attemptId: existing?.attemptId ?? crypto.randomUUID(),
      state: 'ALPHA_PERSISTED',
      recordedAt: new Date().toISOString(),
    };
    db.alpha_submission_reconcile_markers = markers;
    await saveDb(db);
  });
}

export async function finalizeSubmissionPublication(params: {
  submissionId: string;
  callId: string;
  adminWallet: string;
}): Promise<void> {
  await withDbLock(async () => {
    const db = await loadDb();
    const submissions = [...(db.alpha_submissions ?? [])];
    const idx = submissions.findIndex((s) => s.id === params.submissionId);
    if (idx === -1) return;

    const current = submissions[idx];
    const nowIso = new Date().toISOString();
    submissions[idx] = {
      ...current,
      status: 'PUBLISHED',
      publishedCallId: params.callId,
      publishedAt: nowIso,
      reviewedBy: params.adminWallet,
      reviewedAt: nowIso,
      updatedAt: nowIso,
      events: appendUniqueSubmissionEvent(
        current.events,
        buildSubmissionEvent({
          fromStatus: current.status,
          toStatus: 'PUBLISHED',
          actor: 'ADMIN',
          at: nowIso,
          message: `Published as Alpha call ${params.callId}`,
        })
      ),
    };

    const dedupIndex = { ...(db.alpha_submission_dedup_index ?? {}) };
    dedupIndex[current.dedupKey] = current.id;

    const markers = { ...(db.alpha_submission_reconcile_markers ?? {}) };
    delete markers[params.submissionId];

    db.alpha_submissions = submissions;
    db.alpha_submission_dedup_index = dedupIndex;
    db.alpha_submission_reconcile_markers = markers;
    await saveDb(db);
  });
}
