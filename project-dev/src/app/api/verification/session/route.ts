import { NextRequest, NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { resolveUserEntitlement } from '@/server/entitlements';
import {
  createOrReuseVerificationSession,
  getTelegramMember,
} from '@/server/db';
import { getBotUsername, getTelegramGroups } from '@/server/telegram';

export const dynamic = 'force-dynamic';
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function POST(req: NextRequest) {
  const session = await getAuthSession(req);
  if (!session) {
    return NextResponse.json(
      { error: 'unauthorized', message: 'Session required' },
      { status: 401, headers: NO_STORE }
    );
  }

  const body = await req.json().catch(() => null);
  const target_tier = body?.target_tier;

  if (target_tier !== 'member' && target_tier !== 'pro') {
    return NextResponse.json(
      { error: 'bad_request', message: 'target_tier must be "member" or "pro"' },
      { status: 400, headers: NO_STORE }
    );
  }

  // Authoritatively re-verify entitlement server-side (never trust client assertions).
  // Admin operational access remains independent of membership / price-oracle outages.
  const entitlement = await resolveUserEntitlement(session.wallet);
  if (entitlement.tier === 'unknown' && !entitlement.isAdmin) {
    return NextResponse.json(
      {
        error: 'entitlement_unavailable',
        retryable: true,
        message: 'On-chain eligibility check is temporarily unavailable. Please retry shortly.',
      },
      { status: 503, headers: NO_STORE }
    );
  }

  const isProOrAdmin = entitlement.membershipTier === 'pro' || entitlement.isAdmin;
  const isMemberOrHigherOrAdmin = isProOrAdmin || entitlement.membershipTier === 'member';

  if (target_tier === 'pro' && !isProOrAdmin) {
    return NextResponse.json(
      {
        error: 'not_eligible',
        reason: 'Pro Telegram group requires an active $100 60-day stake in $H42.',
      },
      { status: 403, headers: NO_STORE }
    );
  }

  if (target_tier === 'member' && !isMemberOrHigherOrAdmin) {
    return NextResponse.json(
      {
        error: 'not_eligible',
        reason: 'Member Telegram group requires holding at least $25 in $H42.',
      },
      { status: 403, headers: NO_STORE }
    );
  }

  // Non-Admin PRO wallets must join the configured PRO group, never the Member group.
  if (target_tier === 'member' && !entitlement.isAdmin && entitlement.membershipTier === 'pro') {
    return NextResponse.json(
      {
        error: 'wrong_group_tier',
        reason: 'Pro-qualified wallets must join the Pro Telegram group.',
      },
      { status: 403, headers: NO_STORE }
    );
  }

  // Only short-circuit as already_in_group when Telegram chat_member actually confirmed joined in the expected group!
  const memberRecord = await getTelegramMember(session.wallet);
  const groups = getTelegramGroups();
  const expectedGroupId = target_tier === 'pro' ? groups.pro : groups.member;
  const matchesTargetGroup =
    Boolean(memberRecord) &&
    (!expectedGroupId || !memberRecord!.group_id || memberRecord!.group_id === expectedGroupId);
  const actuallyJoined =
    Boolean(memberRecord) &&
    memberRecord!.group_status === 'joined' &&
    memberRecord!.in_group &&
    (entitlement.isAdmin
      ? memberRecord!.tier === target_tier || Boolean(matchesTargetGroup)
      : memberRecord!.tier === target_tier && matchesTargetGroup);

  if (actuallyJoined) {
    return NextResponse.json({ already_in_group: true }, { status: 200, headers: NO_STORE });
  }

  const result = await createOrReuseVerificationSession(session.wallet, target_tier);

  if ('rateLimited' in result) {
    return NextResponse.json(
      {
        error: 'too_many_requests',
        message: 'Too many attempts — wait a minute.',
      },
      { status: 429, headers: NO_STORE }
    );
  }

  const vSession = result.session;
  const botUsername = getBotUsername() || 'Trenchlabs_bot';
  const deep_link = `https://t.me/${botUsername}?start=vs_${vSession.session_id}`;

  return NextResponse.json(
    {
      session_id: vSession.session_id,
      deep_link,
      expires_at: vSession.expires_at,
      already_in_group: false,
    },
    { status: 200, headers: NO_STORE }
  );
}
