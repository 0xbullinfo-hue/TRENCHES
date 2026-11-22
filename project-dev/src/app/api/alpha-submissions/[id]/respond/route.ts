import { NextRequest, NextResponse } from 'next/server';
import {
  MAX_SUBMISSION_BODY_BYTES,
  validateHttpsWebsiteUrl,
  validateSubmissionNote,
  validateXUrl,
} from '@/lib/alpha-submissions';
import { getAuthSession } from '@/server/auth';
import { resolveWalletEntitlement } from '@/server/entitlements';
import { respondToMoreInfoSubmission } from '@/server/alpha-submissions';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

function jsonErr(status: number, error: string, message: string) {
  return NextResponse.json({ ok: false, error, message }, { status, headers: NO_STORE });
}

/** POST /api/alpha-submissions/[id]/respond — Original contributor responds to MORE_INFO_REQUIRED */
export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getAuthSession(req);
    if (!session || !session.cryptoVerified) {
      return jsonErr(401, 'UNAUTHENTICATED', 'Verified wallet session required.');
    }

    const entitlement = await resolveWalletEntitlement(session.wallet);
    if (entitlement.membershipTier !== 'pro') {
      return jsonErr(403, 'PRO_REQUIRED', 'Active PRO membership is required.');
    }

    const rawBody = await req.text();
    if (Buffer.byteLength(rawBody, 'utf8') > MAX_SUBMISSION_BODY_BYTES) {
      return jsonErr(413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds 8 KB maximum.');
    }

    let payload: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawBody || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return jsonErr(400, 'BAD_REQUEST', 'Invalid JSON object payload.');
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      return jsonErr(400, 'BAD_REQUEST', 'Malformed JSON body.');
    }

    let note: string | undefined;
    if (payload.note !== undefined) {
      const noteCheck = validateSubmissionNote(payload.note);
      if (!noteCheck.ok) return jsonErr(400, 'INVALID_NOTE', noteCheck.error);
      note = noteCheck.note;
    }

    let xUrl: string | undefined;
    if (payload.xUrl !== undefined) {
      const xCheck = validateXUrl(payload.xUrl);
      if (!xCheck.ok) return jsonErr(400, 'INVALID_X_URL', xCheck.error);
      xUrl = xCheck.url;
    }

    let websiteUrl: string | undefined;
    if (payload.websiteUrl !== undefined) {
      const webCheck = validateHttpsWebsiteUrl(payload.websiteUrl);
      if (!webCheck.ok) return jsonErr(400, 'INVALID_WEBSITE_URL', webCheck.error);
      websiteUrl = webCheck.url;
    }

    if (!note && !xUrl && !websiteUrl) {
      return jsonErr(
        400,
        'ADDITIONAL_INFO_REQUIRED',
        'Provide an updated research note, X URL, or website URL.'
      );
    }

    const { id } = await context.params;
    const res = await respondToMoreInfoSubmission({
      id,
      wallet: session.wallet,
      note,
      xUrl,
      websiteUrl,
    });
    if (!res.ok) {
      return jsonErr(res.statusCode, res.error, res.message);
    }

    return NextResponse.json({ ok: true, submission: res.submission }, { headers: NO_STORE });
  } catch (e) {
    console.error('[AlphaSubmissions Respond POST] Failed:', (e as Error).message);
    return jsonErr(503, 'STORE_UNAVAILABLE', 'Submissions store unavailable. Retry shortly.');
  }
}
