import { NextRequest, NextResponse } from 'next/server';
import {
  MAX_SUBMISSION_BODY_BYTES,
  SUBMISSION_STATUSES,
  type AlphaSubmissionStatus,
} from '@/lib/alpha-submissions';
import { ADMIN_WALLET } from '@/lib/config';
import { verifyAdminAuth } from '@/server/auth';
import { rateLimit } from '@/server/ratelimit';
import { getSubmissionConfig, reviewAlphaSubmission } from '@/server/alpha-submissions';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

function jsonErr(status: number, error: string, message: string) {
  return NextResponse.json({ ok: false, error, message }, { status, headers: NO_STORE });
}

/** PATCH /api/admin/alpha-submissions/[id] — Admin-only review transition & internalNotes update */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const raw = await req.text();
    if (Buffer.byteLength(raw, 'utf8') > MAX_SUBMISSION_BODY_BYTES) {
      return jsonErr(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 8 KB maximum.');
    }

    const adminAuth = await verifyAdminAuth(req, raw);
    if (!adminAuth.authorized) {
      return jsonErr(403, 'UNAUTHORIZED_ADMIN', adminAuth.error || 'Admin authorization required.');
    }

    const cfg = getSubmissionConfig();
    const rl = await rateLimit('admin:alpha-submissions:patch', cfg.rateLimitAdminPatch, 60);
    if (!rl.ok) {
      return NextResponse.json(
        { ok: false, error: 'RATE_LIMITED', message: 'Admin review rate limit exceeded.' },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(rl.retryAfter) } }
      );
    }

    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonErr(400, 'BAD_REQUEST', 'Invalid JSON object payload.');
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      return jsonErr(400, 'BAD_REQUEST', 'Malformed JSON body.');
    }

    let toStatus: AlphaSubmissionStatus | undefined;
    if (payload.status !== undefined) {
      if (typeof payload.status !== 'string') {
        return jsonErr(400, 'INVALID_STATUS', 'Status must be a string.');
      }
      const upper = payload.status.trim().toUpperCase();
      if (!SUBMISSION_STATUSES.includes(upper as AlphaSubmissionStatus)) {
        return jsonErr(400, 'INVALID_STATUS', `Unsupported submission status: ${payload.status}`);
      }
      toStatus = upper as AlphaSubmissionStatus;
    }

    const { id } = await context.params;
    const res = await reviewAlphaSubmission({
      id,
      adminWallet: ADMIN_WALLET,
      toStatus,
      moreInfoMessage:
        typeof payload.moreInfoMessage === 'string' ? payload.moreInfoMessage : undefined,
      rejectionReason:
        typeof payload.rejectionReason === 'string' ? payload.rejectionReason : undefined,
      internalNotes:
        typeof payload.internalNotes === 'string' ? payload.internalNotes : undefined,
    });

    if (!res.ok) {
      return jsonErr(res.statusCode, res.error, res.message);
    }

    return NextResponse.json({ ok: true, submission: res.submission }, { headers: NO_STORE });
  } catch (e) {
    console.error('[Admin AlphaSubmissions PATCH] Failed:', (e as Error).message);
    return jsonErr(503, 'STORE_UNAVAILABLE', 'Submissions store unavailable.');
  }
}
