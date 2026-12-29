import { NextRequest, NextResponse } from 'next/server';
import { getAuthSession } from '@/server/auth';
import { clientIp, rateLimit } from '@/server/ratelimit';
import { resolveUserEntitlement } from '@/server/entitlements';
import {
  getActivePendingVerificationSessionForWallet,
  getTelegramMember,
} from '@/server/db';
import { getTelegramGroups } from '@/server/telegram';
import {
  normalizeNotificationPreferences,
  type GroupStatus,
  type NotificationStatus,
  type TelegramIdentityStatus,
  type VerificationStatusResponse,
} from '@/lib/telegram-types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const rl = await rateLimit(`verif-status:ip:${clientIp(req)}`, 60, 60);
  if (!rl.ok) {
    return NextResponse.json(
      { error: 'rate_limited', message: 'Too many requests', retryAfter: rl.retryAfter },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(rl.retryAfter) } }
    );
  }

  const session = await getAuthSession(req);
  if (!session) {
    return NextResponse.json({ error: 'unauthorized', message: 'Session required' }, { status: 401 });
  }

  const wallet = session.wallet;
  const requestedWallet = req.nextUrl.searchParams.get('wallet')?.trim();
  if (requestedWallet && requestedWallet !== wallet) {
    return NextResponse.json(
      { error: 'forbidden', message: 'Cannot access another wallet Telegram status.' },
      { status: 403 }
    );
  }

  try {
    const entitlement = await resolveUserEntitlement(wallet);
    const member = await getTelegramMember(wallet);
    const pendingSession = !member ? await getActivePendingVerificationSessionForWallet(wallet) : null;

    const isQualified =
      entitlement.membershipTier === 'member' || entitlement.membershipTier === 'pro';
    const isProMember = entitlement.membershipTier === 'pro';
    const canAccessCommunity = isQualified || entitlement.isAdmin;

    // 1. Identity status (independent of group join & alerts)
    let identityStatus: TelegramIdentityStatus = 'not_connected';
    if (member) {
      identityStatus = member.identity_status;
    } else if (pendingSession) {
      identityStatus = 'pending';
    }

    // 2. Community access status (confirmed strictly via chat_member / authoritative tracking)
    const groupStatus: GroupStatus = member ? member.group_status : 'not_joined';
    let communityTier: 'member' | 'pro' | null = null;
    if (member && (groupStatus === 'joined' || groupStatus === 'invite_pending')) {
      communityTier = member.tier === 'pro' ? 'pro' : 'member';
      // Never expose a Pro community tier to a non-Admin Member-only or Free wallet
      if (
        !entitlement.isAdmin &&
        communityTier === 'pro' &&
        !isProMember &&
        entitlement.membershipTier !== 'unknown'
      ) {
        communityTier = entitlement.membershipTier === 'member' ? 'member' : null;
      }
    } else if (canAccessCommunity) {
      communityTier = isProMember || entitlement.isAdmin ? 'pro' : 'member';
    }

    // 3. Private notification subscription status & preferences (independent of community group membership)
    const notificationStatus: NotificationStatus = member
      ? member.notification_status
      : 'disabled';
    const notificationPreferences = normalizeNotificationPreferences(
      member?.notification_preferences
    );

    // 4. Target & Action eligibility
    const groups = getTelegramGroups();
    const expectedCommunityTier: 'member' | 'pro' | null =
      !canAccessCommunity ? null : isProMember || entitlement.isAdmin ? 'pro' : 'member';
    const expectedGroupId =
      expectedCommunityTier === 'pro'
        ? groups.pro
        : expectedCommunityTier === 'member'
        ? groups.member
        : undefined;

    const joinedExpectedGroup =
      Boolean(member) &&
      groupStatus === 'joined' &&
      expectedCommunityTier !== null &&
      (entitlement.isAdmin
        ? member!.tier === expectedCommunityTier || member!.tier === 'pro' || member!.tier === 'member'
        : member!.tier === expectedCommunityTier &&
          (!expectedGroupId || !member!.group_id || member!.group_id === expectedGroupId));

    const targetTier: 'member' | 'pro' | null =
      !canAccessCommunity || joinedExpectedGroup ? null : expectedCommunityTier;

    const legacyConnected = identityStatus === 'connected' && groupStatus === 'joined';
    const legacyConnectedTier = legacyConnected ? communityTier : null;
    const legacyConnectedAt = legacyConnected ? (member?.joined_at ?? member?.last_synced_at ?? null) : null;

    const payload: VerificationStatusResponse = {
      ok: true,
      entitlement: {
        tier: entitlement.membershipTier,
        membershipTier: entitlement.membershipTier,
        isAdmin: entitlement.isAdmin,
        verified: canAccessCommunity,
        checkedAt: entitlement.verifiedAt,
        ...(entitlement.reason ? { reason: entitlement.reason } : {}),
      },
      telegram: {
        identity: {
          status: identityStatus,
        },
        community: {
          tier: communityTier,
          status: groupStatus,
          joinedAt: member?.joined_at ?? null,
        },
        notifications: {
          status: notificationStatus,
          preferences: notificationPreferences,
        },
        connected: legacyConnected,
        connected_tier: legacyConnectedTier,
        connected_at: legacyConnectedAt,
      },
      actions: {
        canConnect: canAccessCommunity && (identityStatus !== 'connected' || !joinedExpectedGroup),
        canJoinCommunity: canAccessCommunity && !joinedExpectedGroup,
        canEnableNotifications: canAccessCommunity && identityStatus === 'connected',
      },
      wallet,
      tier: entitlement.membershipTier,
      membershipTier: entitlement.membershipTier,
      isAdmin: entitlement.isAdmin,
      can_connect: canAccessCommunity,
      target_tier: targetTier,
    };

    return NextResponse.json(payload, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    console.error('[TrenchLabs Verification Status] Error:', err);
    return NextResponse.json(
      { ok: false, error: 'store_unavailable', message: 'Could not retrieve verification status.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
