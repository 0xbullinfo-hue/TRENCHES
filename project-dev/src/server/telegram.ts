import crypto from 'crypto';
import { isAdminWallet } from '@/lib/config';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  normalizeAlertChain,
  normalizeNotificationPreferences,
  type GroupStatus,
  type NotificationPreferences,
  type StakeEntitlementStatus,
  type UserTier,
} from '@/lib/telegram-types';

export type { StakeEntitlementStatus };
import {
  KV_CONFIGURED,
  isKvConfigured,
  kvDel,
  kvExpire,
  kvGet,
  kvGetDel,
  kvHDel,
  kvHGetAll,
  kvHSet,
  kvSAdd,
  kvSMembers,
  kvSet,
  kvSetEx,
  kvLock,
  kvUnlock,
} from '@/server/kv';
import { loadCallsRegistry, resolvePublishStatus, type AlphaRecord } from '@/server/alphas-data';
import { isAlphaCallSelectedForMember } from '@/server/member-alpha-selection';
import {
  MEMBER_USD_THRESHOLD,
  PRO_STAKE_MIN_LOCK_DAYS,
  PRO_STAKE_USD_THRESHOLD,
  resolveUserEntitlement,
} from '@/server/entitlements';

const TELEGRAM_MEMBER_RULE = `Hold at least $${MEMBER_USD_THRESHOLD} USD of the qualifying access token (no holding-period delay)`;
const TELEGRAM_PRO_RULE = `Stake at least $${PRO_STAKE_USD_THRESHOLD} USD worth of the qualifying access token at deposit time through the approved StakePoint pool with a pool-enforced lockup of at least ${PRO_STAKE_MIN_LOCK_DAYS} days (active only while locked, on-chain, and eligible)`;
import {
  bindTelegramIdentityAndPendingInvite,
  claimVerificationSession,
  claimWebhookUpdate,
  clearTelegramUncertaintySuspension,
  completeVerificationSession,
  consumeLinkCodeRow,
  createLinkCodeRow,
  disableTelegramNotificationsByChatId,
  getTelegramMember,
  getTelegramMemberByChatId,
  getTelegramMemberByTelegramUserId,
  getVerificationSession,
  hashSecretToken,
  listNotificationSubscribersFromDb,
  listRetryableWebhookEvents,
  listTrackedTelegramMembers,
  markTelegramUncertaintyAlerted,
  markVerificationSessionFailed,
  markVerificationSessionRetryable,
  markWebhookUpdateCompleted,
  markWebhookUpdateRetryable,
  recordAuditLog,
  recordAuthoritativeVerificationSuccess,
  recordUnknownEntitlementState,
  resolveTier,
  setTelegramNotificationStatus,
  suspendTelegramMemberForExpiredUncertainty,
  updateTelegramGroupMembership,
} from '@/server/db';

const FILE_PERSISTENCE_ALLOWED =
  process.env.NODE_ENV !== 'production' || process.env.ALLOW_FILE_PERSISTENCE === 'true';

export const getBotToken = () => process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
export const getBotUsername = () =>
  (process.env.TELEGRAM_BOT_USERNAME || process.env.BOT_USERNAME || '').replace(/^@/, '').trim();
export const getWebhookSecret = () => process.env.TELEGRAM_WEBHOOK_SECRET?.trim() || '';
export const getSiteUrl = () =>
  (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || 'https://trenchlabshq.xyz').replace(/\/$/, '');
export const getTelegramGroups = () => ({
  member: process.env.TELEGRAM_MEMBER_GROUP_ID?.trim() || undefined,
  pro: process.env.TELEGRAM_PRO_GROUP_ID?.trim() || undefined,
});

export const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;
const API_BASE = process.env.TELEGRAM_API_BASE || 'https://api.telegram.org';
export const SITE_URL = (
  process.env.SITE_URL ||
  process.env.NEXT_PUBLIC_SITE_URL ||
  'https://trenchlabshq.xyz'
).replace(/\/$/, '');

/**
 * @deprecated Static fallback invite links are forbidden in the active verification flow.
 * Retained only as empty export markers during migration checks.
 */
export const MEMBER_INVITE_URL = '';
/** @deprecated Static fallback invite links are forbidden in the active verification flow. */
export const PRO_INVITE_URL = '';

export const TELEGRAM_GROUPS = {
  get member() {
    return process.env.TELEGRAM_MEMBER_GROUP_ID?.trim() || undefined;
  },
  get pro() {
    return process.env.TELEGRAM_PRO_GROUP_ID?.trim() || undefined;
  },
};

export const SUBS_KEY = 'tg:subs'; // legacy/KV cache: wallet -> chatId
const chatKey = (chatId: string | number) => `tg:chat:${chatId}`; // chatId -> wallet
const codeKey = (codeHash: string) => `tg:code:${codeHash}`;
const CODE_TTL_SEC = 600;
const INVITE_TTL_SEC = 3600;
const DEFAULT_ENTITLEMENT_UNKNOWN_MAX_WINDOW_MS = 6 * 60 * 60 * 1000; // 6 hours
const HARD_CAP_ENTITLEMENT_UNKNOWN_MAX_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 hours max
const DEFAULT_ENTITLEMENT_UNKNOWN_ALERT_FAILURES = 3;

export interface TelegramUncertaintyPolicy {
  maxUncertaintyWindowMs: number;
  alertThresholdFailures: number;
  alertThresholdMs: number;
}

export function getTelegramUncertaintyPolicy(
  env: NodeJS.ProcessEnv = process.env
): TelegramUncertaintyPolicy {
  const rawWindow = env.TELEGRAM_UNKNOWN_MAX_WINDOW_MS
    ? Number(env.TELEGRAM_UNKNOWN_MAX_WINDOW_MS)
    : DEFAULT_ENTITLEMENT_UNKNOWN_MAX_WINDOW_MS;
  const maxUncertaintyWindowMs =
    Number.isFinite(rawWindow) && rawWindow >= 1_000
      ? Math.min(HARD_CAP_ENTITLEMENT_UNKNOWN_MAX_WINDOW_MS, Math.floor(rawWindow))
      : DEFAULT_ENTITLEMENT_UNKNOWN_MAX_WINDOW_MS;

  const rawFailures = env.TELEGRAM_UNKNOWN_ALERT_FAILURES
    ? Number(env.TELEGRAM_UNKNOWN_ALERT_FAILURES)
    : DEFAULT_ENTITLEMENT_UNKNOWN_ALERT_FAILURES;
  const alertThresholdFailures =
    Number.isFinite(rawFailures) && rawFailures >= 1
      ? Math.floor(rawFailures)
      : DEFAULT_ENTITLEMENT_UNKNOWN_ALERT_FAILURES;

  const defaultAlertMs = Math.min(30 * 60 * 1000, Math.floor(maxUncertaintyWindowMs / 2));
  const rawAlertMs = env.TELEGRAM_UNKNOWN_ALERT_MS
    ? Number(env.TELEGRAM_UNKNOWN_ALERT_MS)
    : defaultAlertMs;
  const alertThresholdMs =
    Number.isFinite(rawAlertMs) && rawAlertMs >= 0
      ? Math.min(maxUncertaintyWindowMs, Math.floor(rawAlertMs))
      : defaultAlertMs;

  return {
    maxUncertaintyWindowMs,
    alertThresholdFailures,
    alertThresholdMs,
  };
}

/** Alerts & bot webhook need bot credentials AND an active persistence store. */
export const telegramConfigured = () =>
  Boolean(
    getBotToken() &&
      getBotUsername() &&
      getWebhookSecret() &&
      (KV_CONFIGURED || isKvConfigured() || FILE_PERSISTENCE_ALLOWED)
  );

const kvStoreEnabled = () => Boolean(KV_CONFIGURED || isKvConfigured());

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface TgCallResult {
  ok: boolean;
  status: number;
  description?: string;
  retryAfter?: number;
  result?: unknown;
}

const normChat = (chatId: string | number) => (/^-?\d+$/.test(String(chatId)) ? Number(chatId) : chatId);

/** Low-level Bot API call with bounded timeout. Never throws. */
export async function tgCall(
  method: string,
  body: Record<string, unknown>,
  timeoutMs = 8_000
): Promise<TgCallResult> {
  const token = getBotToken();
  const apiBase = process.env.TELEGRAM_API_BASE || API_BASE;
  if (!token) return { ok: false, status: 0, description: 'bot token not configured' };
  const safeTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.max(50, Math.floor(timeoutMs)) : 8_000;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), safeTimeoutMs);
  try {
    const res = await fetch(`${apiBase}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: unknown;
      parameters?: { retry_after?: number };
    } | null;
    return {
      ok: res.ok && json?.ok !== false,
      status: res.status,
      description: json?.description,
      retryAfter: json?.parameters?.retry_after,
      result: json?.result,
    };
  } catch {
    return { ok: false, status: 0, description: 'network error' };
  } finally {
    clearTimeout(timer);
  }
}

/** Sends a message; on HTTP 429 waits the server-provided retry_after (max 5s) and retries once. Default parse_mode is HTML. */
export async function tgSend(
  chatId: string | number,
  text: string,
  extra: Record<string, unknown> = {}
): Promise<TgCallResult> {
  const payload = {
    chat_id: normChat(chatId),
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra,
  };
  let res = await tgCall('sendMessage', payload);
  if (res.status === 429) {
    await sleep(Math.min((res.retryAfter ?? 1) * 1000, 5_000));
    res = await tgCall('sendMessage', payload);
  }
  return res;
}

export async function tgAnswerCallbackQuery(
  callbackQueryId: string,
  text?: string,
  showAlert = false
): Promise<TgCallResult> {
  return tgCall('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
    show_alert: showAlert,
  });
}

/**
 * Decides what a failed sendMessage means. Only a definitive "this chat will never accept messages"
 * (blocked / deactivated / chat gone) may unlink a subscriber; a 400 for any other reason
 * (e.g. malformed message) must never remove people.
 */
export function classifySendFailure(status: number, description = ''): 'blocked' | 'retry' | 'other' {
  const d = description.toLowerCase();
  if (status === 403) return 'blocked';
  if (status === 400 && (d.includes('chat not found') || d.includes('user is deactivated') || d.includes('bot was blocked'))) {
    return 'blocked';
  }
  if (status === 429 || status === 0 || status >= 500) return 'retry';
  return 'other';
}

export async function unbanChatMemberForRecovery(
  groupId: string,
  userId: number
): Promise<{ ok: boolean; error?: string }> {
  let res = await tgCall('unbanChatMember', {
    chat_id: normChat(groupId),
    user_id: userId,
    only_if_banned: true,
  });
  if (res.status === 429) {
    await sleep(Math.min((res.retryAfter ?? 1) * 1000, 5_000));
    res = await tgCall('unbanChatMember', {
      chat_id: normChat(groupId),
      user_id: userId,
      only_if_banned: true,
    });
  }
  if (!res.ok) {
    return { ok: false, error: res.description || `HTTP ${res.status}` };
  }
  return { ok: true };
}

export async function removeChatMember(
  groupId: string,
  userId: number
): Promise<{ ok: boolean; unbanned?: boolean; error?: string }> {
  const banRes = await tgCall('banChatMember', {
    chat_id: normChat(groupId),
    user_id: userId,
  });
  if (!banRes.ok) {
    return { ok: false, error: banRes.description || `HTTP ${banRes.status}` };
  }
  // Unban immediately with only_if_banned=true so user is evicted without a permanent block if they re-qualify later.
  const unbanRes = await unbanChatMemberForRecovery(groupId, userId);
  if (!unbanRes.ok) {
    console.warn(
      `[TrenchLabs] Post-eviction unbanChatMember failed for user ${userId} in ${groupId}: ${unbanRes.error}`
    );
  }
  return { ok: true, unbanned: unbanRes.ok };
}

export interface GeneratedInvite {
  inviteLink: string;
  inviteHash: string;
  expiresAtIso: string;
  groupId: string;
}

/**
 * Issues a single-use, expiring dynamic invite link strictly via Telegram's `createChatInviteLink`.
 * Security rule: static fallback invite URLs are strictly prohibited and never returned.
 */
export async function createTelegramInviteWithMeta(
  tier: 'member' | 'pro',
  userId?: number
): Promise<GeneratedInvite> {
  const token = getBotToken();
  const groups = getTelegramGroups();
  const rawGroupId = tier === 'pro' ? groups.pro : groups.member;

  if (!token || !rawGroupId) {
    throw new Error(
      `Unable to generate invite link for ${tier} group: Bot credentials or group ID not configured`
    );
  }

  const expireUnix = Math.floor(Date.now() / 1000) + INVITE_TTL_SEC;
  const expiresAtIso = new Date(expireUnix * 1000).toISOString();

  const res = await tgCall('createChatInviteLink', {
    chat_id: normChat(rawGroupId),
    member_limit: 1,
    expire_date: expireUnix,
    creates_join_request: false,
    name: `TrenchLabs ${tier.toUpperCase()} (${userId || 'verified'})`,
  });

  const link = (res.result as { invite_link?: string } | undefined)?.invite_link;
  if (!res.ok || !link) {
    throw new Error(
      `Unable to generate invite link for ${tier} group: Telegram API ${res.status} (${res.description || 'failed'})`
    );
  }

  return {
    inviteLink: link,
    inviteHash: hashSecretToken(link),
    expiresAtIso,
    groupId: rawGroupId,
  };
}

/**
 * Issues an invite link string for the designated tier ('member' | 'pro').
 * Fail-closed: rejects when credentials, group IDs, or Telegram API fail (never falls back to static URLs).
 */
export async function createTelegramInvite(
  tier: 'member' | 'pro',
  userId?: number
): Promise<string> {
  const meta = await createTelegramInviteWithMeta(tier, userId);
  return meta.inviteLink;
}

function formatTierLabel(tier: UserTier, isAdmin = false): string {
  const baseLabel =
    tier === 'pro'
      ? 'PRO'
      : tier === 'member'
      ? 'MEMBER'
      : tier === 'free'
      ? 'FREE'
      : 'TEMPORARILY UNAVAILABLE';
  return isAdmin ? `${baseLabel} · ADMIN` : baseLabel;
}

function formatGroupStatusLabel(status: GroupStatus): string {
  switch (status) {
    case 'joined':
      return 'Joined';
    case 'invite_pending':
      return 'Invitation Pending';
    case 'left':
      return 'Left Group';
    case 'kicked':
      return 'Removed from Group';
    case 'revoked':
      return 'Access Revoked';
    default:
      return 'Not Joined';
  }
}

function formatNotifStatusLabel(status: string): string {
  switch (status) {
    case 'enabled':
      return 'Enabled';
    case 'pending':
      return 'Pending';
    case 'blocked':
      return 'Blocked';
    default:
      return 'Disabled';
  }
}

function isValidTelegramButtonUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function buildAlertsKeyboard(
  notificationEnabled: boolean,
  isQualified: boolean,
  dashboardUrl: string
): Record<string, unknown> | undefined {
  const rows: Array<Array<Record<string, unknown>>> = [];
  if (isQualified) {
    rows.push([
      notificationEnabled
        ? { text: '🔕 Disable Private Alerts', callback_data: 'notif:disable' }
        : { text: '🔔 Enable Private Alerts', callback_data: 'notif:enable' },
    ]);
  }
  if (isValidTelegramButtonUrl(dashboardUrl)) {
    rows.push([{ text: 'Open Lab Analysis', url: dashboardUrl }]);
  }
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

export interface VerificationProcessResult {
  replyText: string;
  success: boolean;
  reason?: string;
  replyMarkup?: Record<string, unknown>;
}

/**
 * Consumes `vs_<session_id>` verification deep link.
 * Validated flow:
 * 1. Check session validity & expiry safely without burning session permanently on transient failures.
 * 2. Recheck wallet entitlement server-side BEFORE persisting completion.
 * 3. Enforce unique Telegram user ID -> wallet binding (no silent identity takeover).
 * 4. Generate single-use expiring dynamic invite strictly for verified tier's group ID.
 * 5. Record `group_status: 'invite_pending'` (NEVER `'joined'` until confirmed by `chat_member`).
 * 6. Complete verification session atomically only after durable DB persistence succeeds.
 */
export async function handleTelegramVerification(
  sessionId: string,
  chatId: number | string,
  userId?: number
): Promise<VerificationProcessResult> {
  const siteUrl = getSiteUrl();
  const dashboard = `${siteUrl}/dashboard`;
  const effectiveUserId =
    typeof userId === 'number' && Number.isFinite(userId) && userId > 0
      ? userId
      : typeof chatId === 'number' && Number.isFinite(chatId) && chatId > 0
      ? chatId
      : /^\d+$/.test(String(chatId))
      ? Number(chatId)
      : null;

  if (!effectiveUserId) {
    return {
      replyText: `Could not verify your Telegram numeric user ID. Please open your dashboard and start verification again:\n${dashboard}`,
      success: false,
      reason: 'invalid_telegram_user',
    };
  }

  // Peek first to fail fast cleanly on expired/completed before atomic claim
  const existingSession = await getVerificationSession(sessionId);
  if (!existingSession) {
    return {
      replyText: `This link is invalid. Get a new one from your dashboard: ${dashboard}`,
      success: false,
      reason: 'invalid_session',
    };
  }
  if (existingSession.status === 'completed') {
    return {
      replyText: 'This verification link was already completed. Run /status to review your current access.',
      success: false,
      reason: 'already_completed',
    };
  }

  const claim = await claimVerificationSession(sessionId, effectiveUserId, chatId);
  if (claim.status !== 'ok') {
    const replies = {
      not_found: `This link is invalid. Get a new one from your dashboard: ${dashboard}`,
      used: 'This link was already used. Run /status or request a new link from your dashboard.',
      expired: `This link expired. Get a new one from your dashboard: ${dashboard}`,
    } as const;
    return {
      replyText: replies[claim.status],
      success: false,
      reason: claim.status === 'used' ? 'already_completed' : `${claim.status}_session`,
    };
  }

  const wallet = claim.session.wallet_address;
  const targetTier = claim.session.tier;
  const shortWallet = `${wallet.slice(0, 6)}...${wallet.slice(-4)}`;

  try {
    // Prevent silent takeover: confirm Telegram user ID isn't bound to another wallet,
    // and confirm wallet isn't already connected to a different Telegram user.
    const existingByTg = await getTelegramMemberByTelegramUserId(effectiveUserId);
    if (existingByTg && existingByTg.wallet_address !== wallet) {
      await markVerificationSessionFailed(sessionId, 'telegram_identity_already_linked');
      return {
        replyText:
          `⛔ <b>Verification Rejected</b>\n\n` +
          `This Telegram account is already linked to a different TrenchLabs wallet.\n` +
          `To protect account security, one Telegram account cannot be silently reassigned between wallets.`,
        success: false,
        reason: 'telegram_identity_already_linked',
      };
    }

    const existingByWallet = await getTelegramMember(wallet);
    if (
      existingByWallet &&
      existingByWallet.telegram_user_id !== null &&
      existingByWallet.telegram_user_id !== effectiveUserId &&
      existingByWallet.identity_status === 'connected'
    ) {
      await markVerificationSessionFailed(sessionId, 'wallet_already_linked_to_other_telegram');
      return {
        replyText:
          `⛔ <b>Verification Rejected</b>\n\n` +
          `Wallet ${shortWallet} is already verified with another Telegram identity.`,
        success: false,
        reason: 'wallet_already_linked_to_other_telegram',
      };
    }

    // Recheck authoritative entitlement server-side
    const entitlement = await resolveUserEntitlement(wallet);

    if (entitlement.tier === 'unknown' && !entitlement.isAdmin) {
      await markVerificationSessionRetryable(sessionId, 'entitlement_unavailable');
      return {
        replyText:
          `⏳ <b>Verification Temporarily Unavailable</b>\n\n` +
          `We could not verify on-chain eligibility for ${shortWallet} right now due to a temporary network/oracle outage.\n\n` +
          `Your link is still valid for retries — tap /start again in a minute or check ${dashboard}.`,
        success: false,
        reason: 'entitlement_unavailable',
      };
    }

    if (entitlement.tier === 'free' && !entitlement.isAdmin) {
      await markVerificationSessionRetryable(sessionId, 'not_eligible');
      return {
        replyText:
          `Your wallet ${shortWallet} doesn't currently qualify.\n\n` +
          `• <b>Member access:</b> ${TELEGRAM_MEMBER_RULE} — first &amp; last of each 5-post Alpha cohort\n` +
          `• <b>Pro access:</b> ${TELEGRAM_PRO_RULE} — all Alpha Calls, MAX Alpha &amp; Submit Alpha\n\n` +
          `Top up or stake on the dashboard: ${dashboard}`,
        success: false,
        reason: 'not_eligible',
      };
    }

    const qualifiedGroupTier: 'member' | 'pro' = entitlement.isAdmin
      ? targetTier
      : entitlement.membershipTier === 'pro'
      ? 'pro'
      : 'member';

    // Strict Member -> Pro gate enforcement for non-Admin wallets: NEVER issue a Pro invite to a Member-only wallet
    if (!entitlement.isAdmin && targetTier === 'pro' && qualifiedGroupTier !== 'pro') {
      await markVerificationSessionRetryable(sessionId, 'pro_tier_required');
      return {
        replyText:
          `⚠️ <b>Pro Eligibility Not Met (${shortWallet})</b>\n\n` +
          `Your wallet qualifies as <b>Member</b> (Hold at least $${MEMBER_USD_THRESHOLD} USD of the qualifying access token), but does not have an active qualifying $${PRO_STAKE_USD_THRESHOLD} USD StakePoint stake with a ${PRO_STAKE_MIN_LOCK_DAYS}-day lockup for Pro.\n\n` +
          `No Pro group invitation was generated.\n` +
          `Start Member verification on your dashboard or stake at least $${PRO_STAKE_USD_THRESHOLD} USD through StakePoint for ${PRO_STAKE_MIN_LOCK_DAYS} days for Pro:\n` +
          `🔗 ${siteUrl}/dashboard/stake`,
        success: false,
        reason: 'pro_tier_required',
      };
    }

    // Generate or safely reuse an unexpired single-use dynamic invitation for the exact target tier group
    const groups = getTelegramGroups();
    const expectedGroupId = qualifiedGroupTier === 'pro' ? groups.pro : groups.member;
    let invite: GeneratedInvite;

    const existingInviteValid =
      existingByWallet &&
      existingByWallet.group_status === 'invite_pending' &&
      existingByWallet.group_id === expectedGroupId &&
      existingByWallet.pending_invite_link &&
      existingByWallet.invite_expires_at &&
      new Date(existingByWallet.invite_expires_at).getTime() > Date.now() + 60_000;

    try {
      if (existingInviteValid && existingByWallet.pending_invite_link) {
        invite = {
          inviteLink: existingByWallet.pending_invite_link,
          inviteHash: existingByWallet.invite_link_hash || hashSecretToken(existingByWallet.pending_invite_link),
          expiresAtIso: existingByWallet.invite_expires_at!,
          groupId: expectedGroupId!,
        };
      } else {
        invite = await createTelegramInviteWithMeta(qualifiedGroupTier, effectiveUserId);
      }
    } catch (inviteErr) {
      console.error(`[TrenchLabs] ${qualifiedGroupTier} invite generation failed:`, inviteErr);
      await markVerificationSessionRetryable(sessionId, 'invite_creation_failed');
      return {
        replyText:
          `⚠️ <b>Wallet Qualified (${qualifiedGroupTier.toUpperCase()}), Invite Unavailable</b>\n\n` +
          `Your wallet ${shortWallet} passed verification, but generating a single-use group invite failed right now.\n\n` +
          `Please try tapping your verification link again shortly or retry from the dashboard:\n` +
          `🔗 ${dashboard}`,
        success: false,
        reason: 'invite_creation_failed',
      };
    }

    // Persist identity & pending group invitation (never marks 'joined' until chat_member confirms)
    const bindRes = await bindTelegramIdentityAndPendingInvite({
      wallet_address: wallet,
      telegram_user_id: effectiveUserId,
      telegram_chat_id: String(chatId),
      entitlement_tier: entitlement.tier,
      target_tier: qualifiedGroupTier,
      group_id: invite.groupId,
      invite_link_hash: invite.inviteHash,
      invite_expires_at: invite.expiresAtIso,
      pending_invite_link: invite.inviteLink,
    });

    if (!bindRes.ok) {
      await markVerificationSessionFailed(sessionId, bindRes.reason);
      return {
        replyText:
          `⛔ <b>Verification Rejected</b>\n\n` +
          `This Telegram identity cannot be linked to ${shortWallet} because an existing conflicting link is active.`,
        success: false,
        reason: bindRes.reason,
      };
    }

    await completeVerificationSession(sessionId, effectiveUserId, chatId);

    const notifEnabled = bindRes.member.notification_status === 'enabled';
    const alreadyJoined = bindRes.member.group_status === 'joined';
    const communityName = qualifiedGroupTier === 'pro' ? 'Pro' : 'Member';
    const replyMarkup = buildAlertsKeyboard(notifEnabled, true, dashboard);

    if (alreadyJoined) {
      return {
        replyText:
          `✅ <b>Telegram Identity Verified (${communityName})</b>\n\n` +
          `Wallet: <code>${shortWallet}</code>\n` +
          `Community Membership: <b>Joined (${communityName})</b>\n` +
          `Private Notifications: <b>${formatNotifStatusLabel(bindRes.member.notification_status)}</b>\n\n` +
          `Use /status anytime to check your account status.`,
        success: true,
        replyMarkup,
      };
    }

    if (qualifiedGroupTier === 'pro') {
      const verifiedHeading = entitlement.isAdmin && entitlement.membershipTier !== 'pro'
        ? `✅ <b>Verified as ${formatTierLabel(entitlement.tier, true)}</b>`
        : `✅ <b>Verified as PRO</b>`;
      return {
        replyText:
          `${verifiedHeading}\n\n` +
          `Welcome to TrenchLabs Pro (${shortWallet}). Use your personal single-use link below to join the Pro community (expires in 60 minutes):\n` +
          `👉 ${invite.inviteLink}\n\n` +
          `Group status will update to <b>Joined</b> once you enter the group.\n` +
          `Private Notifications: <b>${formatNotifStatusLabel(bindRes.member.notification_status)}</b>`,
        success: true,
        replyMarkup,
      };
    }

    const memberHeading = entitlement.isAdmin && entitlement.membershipTier !== 'member'
      ? `✅ <b>Verified as ${formatTierLabel(entitlement.tier, true)}</b>`
      : `✅ <b>Verified as Member</b>`;
    return {
      replyText:
        `${memberHeading}\n\n` +
        `Welcome to TrenchLabsHQ (${shortWallet}). Use your personal single-use link below to join the Member community (expires in 60 minutes):\n` +
        `👉 ${invite.inviteLink}\n\n` +
        `Group status will update to <b>Joined</b> once you enter the group.\n` +
        `Private Notifications: <b>${formatNotifStatusLabel(bindRes.member.notification_status)}</b>\n\n` +
        `Want all Alpha Calls, MAX Alpha &amp; Submit Alpha? Stake at least $${PRO_STAKE_USD_THRESHOLD} USD worth of the qualifying access token at deposit time through the approved StakePoint pool (${PRO_STAKE_MIN_LOCK_DAYS}-day lock, active while locked &amp; eligible):\n` +
        `🔗 ${siteUrl}/dashboard/stake`,
      success: true,
      replyMarkup,
    };
  } catch (err) {
    console.error('[TrenchLabs] Telegram verification error:', err);
    await markVerificationSessionRetryable(
      sessionId,
      err instanceof Error ? err.message : 'verification_error'
    ).catch(() => {});
    return {
      replyText: 'Temporary error verifying your wallet. Your link is still valid — tap Start again in a minute.',
      success: false,
      reason: 'retryable_error',
    };
  }
}

export function mapTelegramMemberStatus(
  status: string | undefined,
  isMemberFlag?: boolean
): 'joined' | 'left' | 'kicked' | 'revoked' | 'unknown' {
  switch (status) {
    case 'member':
    case 'administrator':
    case 'creator':
      return 'joined';
    case 'left':
      return 'left';
    case 'kicked':
      return 'kicked';
    case 'restricted':
      return isMemberFlag === true ? 'joined' : 'revoked';
    default:
      return 'unknown';
  }
}

export interface TelegramChatMemberUpdate {
  chat: { id: number | string; type?: string; title?: string };
  from?: { id: number; is_bot?: boolean };
  new_chat_member?: {
    user?: { id: number; is_bot?: boolean };
    status?: string;
    is_member?: boolean;
  };
  old_chat_member?: {
    status?: string;
    is_member?: boolean;
  };
}

/**
 * Service 3 — Processes Telegram `chat_member` updates for Member/Pro community groups.
 * Authoritatively tracks confirmed joins, exits, kicks, and rejects unverified / wrong-group joins.
 */
export async function handleTelegramChatMemberUpdate(
  chatMember: TelegramChatMemberUpdate
): Promise<{ handled: boolean; action: string }> {
  const siteUrl = getSiteUrl();
  const chatIdStr = String(chatMember?.chat?.id ?? '').trim();
  const groups = getTelegramGroups();

  let eventGroupTier: 'member' | 'pro' | null = null;
  if (groups.pro && chatIdStr === groups.pro) eventGroupTier = 'pro';
  else if (groups.member && chatIdStr === groups.member) eventGroupTier = 'member';

  if (!eventGroupTier) {
    return { handled: false, action: 'ignored_unconfigured_group' };
  }

  const targetUser = chatMember.new_chat_member?.user || chatMember.from;
  if (!targetUser || targetUser.is_bot || typeof targetUser.id !== 'number') {
    return { handled: false, action: 'ignored_non_user' };
  }
  const userId = targetUser.id;
  const mappedStatus = mapTelegramMemberStatus(
    chatMember.new_chat_member?.status,
    chatMember.new_chat_member?.is_member
  );

  const member = await getTelegramMemberByTelegramUserId(userId);
  if (!member) {
    if (mappedStatus === 'joined') {
      await removeChatMember(chatIdStr, userId);
      await recordAuditLog('telegram_unverified_join_removed', null, {
        group_tier: eventGroupTier,
      }).catch(() => {});
      return { handled: true, action: 'removed_unlinked_user' };
    }
    return { handled: true, action: 'ignored_unknown_user_exit' };
  }

  // Handle exits & kicks immediately
  if (mappedStatus === 'left' || mappedStatus === 'kicked' || mappedStatus === 'revoked') {
    if (member.group_id && member.group_id !== chatIdStr) {
      // Leaving an old group (e.g., Member group after upgrading to Pro) does not alter active group status.
      return { handled: true, action: 'ignored_secondary_group_exit' };
    }
    // Preserve 'revoked' state if this 'left' event came right after our own sweep unban step
    const recentRevoke =
      member.group_status === 'revoked' &&
      mappedStatus === 'left' &&
      member.revoked_at &&
      Date.now() - Date.parse(member.revoked_at) < 120_000;

    if (!recentRevoke) {
      await updateTelegramGroupMembership(member.wallet_address, {
        group_status: mappedStatus,
        group_id: chatIdStr,
      });
    }
    return { handled: true, action: `recorded_${mappedStatus}` };
  }

  if (mappedStatus === 'unknown') {
    await recordAuditLog('telegram_unknown_member_status', member.wallet_address, {
      group_tier: eventGroupTier,
      raw_status: chatMember.new_chat_member?.status || 'missing',
    }).catch(() => {});
    return { handled: true, action: 'ignored_unknown_status' };
  }

  // mappedStatus === 'joined' -> NEVER trust group event alone; recheck authoritative wallet entitlement
  const entitlement = await resolveUserEntitlement(member.wallet_address);

  if (entitlement.tier === 'unknown' && !entitlement.isAdmin) {
    await recordUnknownEntitlementState(
      member.wallet_address,
      'Entitlement unavailable during Telegram group join validation'
    );
    return { handled: true, action: 'deferred_unknown_entitlement' };
  }

  const qualifiedForPro = entitlement.membershipTier === 'pro' || entitlement.isAdmin;
  const qualifiedForMemberOnly = entitlement.membershipTier === 'member' || entitlement.isAdmin;

  if (eventGroupTier === 'pro' && !qualifiedForPro) {
    // Unauthorized join in Pro group -> remove immediately & reconcile
    await removeChatMember(chatIdStr, userId);
    await updateTelegramGroupMembership(member.wallet_address, {
      group_status: 'revoked',
      group_id: chatIdStr,
      tier: 'member',
      entitlement_tier: entitlement.tier,
      revoked_reason: `Wallet does not meet Pro $${PRO_STAKE_USD_THRESHOLD} ${PRO_STAKE_MIN_LOCK_DAYS}-day StakePoint stake requirement`,
    });

    if (member.telegram_chat_id) {
      if (entitlement.membershipTier === 'member') {
        let memberLine = `Start Member verification from ${siteUrl}/dashboard.`;
        try {
          const mInvite = await createTelegramInviteWithMeta('member', userId);
          await updateTelegramGroupMembership(member.wallet_address, {
            group_status: 'invite_pending',
            group_id: mInvite.groupId,
            tier: 'member',
            entitlement_tier: 'member',
            invite_created_at: new Date().toISOString(),
            invite_expires_at: mInvite.expiresAtIso,
            invite_link_hash: mInvite.inviteHash,
            pending_invite_link: mInvite.inviteLink,
          });
          memberLine = `Join the Member community here (single-use):\n👉 ${mInvite.inviteLink}`;
        } catch {}

        await tgSend(
          member.telegram_chat_id,
          `⚠️ <b>Pro Community Access Restricted</b>\n\n` +
            `Your wallet qualifies as <b>Member</b>, not <b>Pro</b>, so access to the Pro group was removed.\n\n` +
            `${memberLine}\n\nTo unlock Pro, stake at least $${PRO_STAKE_USD_THRESHOLD} USD worth of the qualifying access token through StakePoint (${PRO_STAKE_MIN_LOCK_DAYS}-day lock): ${siteUrl}/dashboard/stake`
        );
      } else {
        await tgSend(
          member.telegram_chat_id,
          `⚠️ <b>Community Access Restricted</b>\n\n` +
            `Your wallet no longer meets qualification requirements for the Pro group. Visit ${siteUrl}/dashboard to verify eligibility.`
        );
      }
    }
    return { handled: true, action: 'revoked_wrong_group_pro' };
  }

  // Non-Admin PRO wallet joining the Member group -> reject, remove, never downgrade tier, and issue/retain PRO link
  if (eventGroupTier === 'member' && !entitlement.isAdmin && entitlement.membershipTier === 'pro') {
    await removeChatMember(chatIdStr, userId);
    await recordAuditLog('telegram_wrong_group_pro_to_member_rejected', member.wallet_address, {
      attempted_group_id: chatIdStr,
      expected_group_id: groups.pro ?? null,
    }).catch(() => {});

    const alreadyJoinedPro =
      member.group_status === 'joined' && Boolean(groups.pro) && member.group_id === groups.pro;

    if (alreadyJoinedPro) {
      await recordAuthoritativeVerificationSuccess(member.wallet_address, 'pro').catch(() => {});
      if (member.telegram_chat_id) {
        await tgSend(
          member.telegram_chat_id,
          `ℹ️ <b>PRO Community Routing</b>\n\n` +
            `Your wallet qualifies as <b>PRO</b>, so access to the Member group was removed. Your active <b>Pro</b> community access remains intact.`
        );
      }
      return { handled: true, action: 'redirected_pro_from_member_group' };
    }

    let proInvite: GeneratedInvite | null = null;
    try {
      proInvite = await createTelegramInviteWithMeta('pro', userId);
      await updateTelegramGroupMembership(member.wallet_address, {
        group_status: 'invite_pending',
        group_id: proInvite.groupId,
        tier: 'pro',
        entitlement_tier: entitlement.tier,
        invite_created_at: new Date().toISOString(),
        invite_expires_at: proInvite.expiresAtIso,
        invite_link_hash: proInvite.inviteHash,
        pending_invite_link: proInvite.inviteLink,
      });
    } catch {
      await updateTelegramGroupMembership(member.wallet_address, {
        group_status: 'not_joined',
        group_id: groups.pro || null,
        tier: 'pro',
        entitlement_tier: entitlement.tier,
        pending_invite_link: null,
      });
    }

    if (member.telegram_chat_id) {
      const proLine = proInvite
        ? `Join the Pro community with your fresh single-use link (expires in 60 minutes):\n👉 ${proInvite.inviteLink}`
        : `Request a fresh single-use Pro invite from your dashboard:\n🔗 ${siteUrl}/dashboard`;
      await tgSend(
        member.telegram_chat_id,
        `ℹ️ <b>PRO Community Access Required</b>\n\n` +
          `Your wallet qualifies for <b>PRO</b>, not the Member group, so access to the Member group was removed without downgrading your tier.\n\n` +
          proLine
      );
    }
    return { handled: true, action: 'redirected_pro_from_member_group' };
  }

  if (eventGroupTier === 'member' && !qualifiedForMemberOnly) {
    await removeChatMember(chatIdStr, userId);
    await updateTelegramGroupMembership(member.wallet_address, {
      group_status: 'revoked',
      group_id: chatIdStr,
      entitlement_tier: 'free',
      revoked_reason: `Wallet no longer holds $${MEMBER_USD_THRESHOLD} USD minimum in the qualifying access token`,
    });
    if (member.telegram_chat_id) {
      await tgSend(
        member.telegram_chat_id,
        `⚠️ <b>Member Access Restricted</b>\n\n` +
          `Your wallet does not currently hold at least $${MEMBER_USD_THRESHOLD} USD of the qualifying access token. Visit ${siteUrl}/dashboard to re-verify once qualified.`
      );
    }
    return { handled: true, action: 'revoked_unqualified_member' };
  }

  // Confirmed authorized join!
  const previousGroupId = member.group_id;
  const previousJoinedGroupId = member.previous_joined_group_id;
  await updateTelegramGroupMembership(member.wallet_address, {
    group_status: 'joined',
    group_id: chatIdStr,
    tier: eventGroupTier,
    entitlement_tier: entitlement.tier,
  });

  // If upgrading from Member to Pro and user just confirmed join in Pro, remove cleanly from Member group
  if (
    eventGroupTier === 'pro' &&
    groups.member &&
    groups.member !== chatIdStr &&
    (previousGroupId === groups.member || previousJoinedGroupId === groups.member)
  ) {
    await removeChatMember(groups.member, userId).catch(() => {});
  }

  return { handled: true, action: `confirmed_joined_${eventGroupTier}` };
}

export interface DeferredWebhookReconcileResult {
  checked: number;
  completed: number;
  stillDeferred: number;
  exhausted: number;
  skipped: number;
}

/**
 * Re-evaluates retryable deferred `chat_member` webhook events whose prior entitlement check returned `unknown`.
 * Preserves idempotency and lease locking so concurrent webhook deliveries never double-process.
 */
export async function reconcileDeferredWebhookEvents(): Promise<DeferredWebhookReconcileResult> {
  const res: DeferredWebhookReconcileResult = {
    checked: 0,
    completed: 0,
    stillDeferred: 0,
    exhausted: 0,
    skipped: 0,
  };

  const pendingEvents = await listRetryableWebhookEvents('chat_member');
  for (const ev of pendingEvents) {
    res.checked++;
    if (!ev.deferred_payload || typeof ev.deferred_payload !== 'object') {
      res.skipped++;
      continue;
    }

    const claim = await claimWebhookUpdate(ev.update_id, ev.event_type);
    if (!claim.claimed) {
      if (claim.status === 'permanently_failed') {
        res.exhausted++;
      } else {
        res.skipped++;
      }
      continue;
    }

    try {
      const outcome = await handleTelegramChatMemberUpdate(
        ev.deferred_payload as unknown as TelegramChatMemberUpdate
      );
      if (outcome.action === 'deferred_unknown_entitlement') {
        const retryState = await markWebhookUpdateRetryable(
          ev.update_id,
          'Deferred due to unavailable entitlement evidence during reconciliation',
          claim.leaseToken,
          ev.deferred_payload,
          outcome.action
        );
        if (retryState.status === 'permanently_failed') {
          res.exhausted++;
          await recordAuditLog('telegram_webhook_retry_exhausted', null, {
            update_id: ev.update_id,
            event_type: ev.event_type,
          }).catch(() => {});
        } else {
          res.stillDeferred++;
        }
      } else {
        await markWebhookUpdateCompleted(ev.update_id, claim.leaseToken);
        res.completed++;
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Deferred webhook reconcile error';
      const retryState = await markWebhookUpdateRetryable(
        ev.update_id,
        errMsg,
        claim.leaseToken,
        ev.deferred_payload,
        'reconcile_error'
      );
      if (retryState.status === 'permanently_failed') {
        res.exhausted++;
      } else {
        res.stillDeferred++;
      }
    }
  }

  return res;
}

/**
 * Processes `my_chat_member` updates (bot blocked/unblocked in private chat or bot group permissions).
 */
export async function handleBotMembershipUpdate(
  mcm: TelegramChatMemberUpdate
): Promise<{ handled: boolean; action: string }> {
  const chatType = mcm?.chat?.type;
  const status = mcm?.new_chat_member?.status;
  const chatId = mcm?.chat?.id;
  if (!chatId) return { handled: false, action: 'missing_chat' };

  if (chatType === 'private') {
    if (status === 'kicked' || status === 'left') {
      const disabled = await disableTelegramNotificationsByChatId(chatId, 'blocked');
      if (disabled.wallet && kvStoreEnabled()) {
        await kvHDel(SUBS_KEY, disabled.wallet).catch(() => {});
        await kvDel(chatKey(chatId)).catch(() => {});
      }
      return { handled: true, action: 'private_bot_blocked' };
    }
    if (status === 'member') {
      const existing = await getTelegramMemberByChatId(chatId);
      if (existing && existing.identity_status === 'blocked') {
        await setTelegramNotificationStatus(existing.wallet_address, 'disabled');
      }
      return { handled: true, action: 'private_bot_unblocked' };
    }
  }

  return { handled: true, action: `bot_group_${status || 'unknown'}` };
}

/**
 * Generates an accurate database- and entitlement-backed `/status` message.
 */
export async function handleStatusCommand(
  chatId: number | string,
  userId?: number
): Promise<{ text: string; replyMarkup?: Record<string, unknown> }> {
  const siteUrl = getSiteUrl();
  const dashboard = `${siteUrl}/dashboard`;
  const effectiveUserId =
    typeof userId === 'number' && Number.isFinite(userId) && userId > 0 ? userId : undefined;

  let member = await getTelegramMemberByChatId(chatId);
  if (!member && effectiveUserId) {
    member = await getTelegramMemberByTelegramUserId(effectiveUserId);
  }

  // Fallback compatibility check for un-migrated legacy Redis alert links
  if (!member && kvStoreEnabled()) {
    const kvWallet = await kvGet(chatKey(chatId)).catch(() => null);
    if (kvWallet) {
      const entitlement = await resolveUserEntitlement(kvWallet);
      await setTelegramNotificationStatus(kvWallet, 'enabled', {
        telegram_chat_id: String(chatId),
        telegram_user_id: effectiveUserId,
        entitlement_tier: entitlement.tier,
      }).catch(() => {});
      member = await getTelegramMember(kvWallet);
    }
  }

  if (!member) {
    return {
      text:
        `<b>TRENCHLABS ACCOUNT STATUS</b>\n\n` +
        `Wallet: Not Connected\n` +
        `Tier: Unverified\n\n` +
        `Telegram Identity: Not Connected\n` +
        `Community: None\n` +
        `Group Membership: Not Joined\n\n` +
        `Private Notifications: Disabled\n\n` +
        `Action Required:\n` +
        `Connect your wallet at ${dashboard} and start Telegram verification from the Overview card.`,
    };
  }

  const entitlement = await resolveUserEntitlement(member.wallet_address);
  if (entitlement.tier === 'unknown' && !entitlement.isAdmin) {
    await recordUnknownEntitlementState(member.wallet_address);
  }

  const shortWallet = `${member.wallet_address.slice(0, 6)}...${member.wallet_address.slice(-4)}`;
  const isQualified =
    entitlement.membershipTier === 'member' || entitlement.membershipTier === 'pro';
  const canAccess = isQualified || entitlement.isAdmin;
  const communityName =
    entitlement.membershipTier === 'pro'
      ? 'Pro'
      : entitlement.membershipTier === 'member'
      ? 'Member'
      : entitlement.isAdmin
      ? member.group_status === 'joined' || member.group_status === 'invite_pending'
        ? member.tier === 'pro'
          ? 'Pro'
          : 'Member'
        : 'Pro'
      : 'None';

  const notifLabel = formatNotifStatusLabel(member.notification_status);
  const groupLabel = formatGroupStatusLabel(member.group_status);
  const accessState =
    entitlement.tier === 'unknown' && !entitlement.isAdmin
      ? 'Temporarily Unavailable (Recheck Pending)'
      : !canAccess
      ? 'Inactive (Does Not Meet Eligibility)'
      : member.group_status === 'joined' || member.notification_status === 'enabled'
      ? 'Active'
      : member.group_status === 'invite_pending'
      ? 'Pending Group Join'
      : isQualified
      ? 'Verified (Action Available)'
      : 'Admin Operational Link';

  let actionLine = '';
  if (entitlement.tier === 'unknown' && !entitlement.isAdmin) {
    actionLine = '\n\nAction Required:\nOn-chain verification is temporarily unavailable. Run /status again shortly.';
  } else if (entitlement.tier === 'free' && !entitlement.isAdmin) {
    actionLine =
      `\n\nAction Required:\nYour wallet does not currently meet Member ($${MEMBER_USD_THRESHOLD} USD qualifying holding, no holding-period delay) or Pro ($${PRO_STAKE_USD_THRESHOLD} USD StakePoint stake, ${PRO_STAKE_MIN_LOCK_DAYS}-day lock) eligibility. Check ${dashboard}.`;
  } else if (member.group_status === 'invite_pending') {
    actionLine = `\n\nAction Required:\nUse your personal invitation to join the ${communityName} community (or re-verify from ${dashboard} if expired).`;
  } else if (member.group_status !== 'joined') {
    actionLine = `\n\nAction Required:\nComplete Telegram verification on ${dashboard} to get a fresh single-use ${communityName} group invitation.`;
  }

  const text =
    `<b>TRENCHLABS ACCOUNT STATUS</b>\n\n` +
    `Wallet: Connected (<code>${shortWallet}</code>)\n` +
    `Tier: <b>${formatTierLabel(entitlement.tier, entitlement.isAdmin)}</b>\n\n` +
    `Telegram Identity: ${member.identity_status === 'blocked' ? 'Blocked' : 'Connected'}\n` +
    `Community: ${communityName}\n` +
    `Group Membership: <b>${groupLabel}</b>\n\n` +
    `Private Notifications: <b>${notifLabel}</b>\n\n` +
    `Access: <b>${accessState}</b>${actionLine}\n\n` +
    `<b>Commands:</b>\n` +
    `/status — View your status\n` +
    `/start — Connect or resume verification\n` +
    `/stop — Disable private alerts\n` +
    `/help — View help`;

  return {
    text,
    replyMarkup: buildAlertsKeyboard(member.notification_status === 'enabled', canAccess, dashboard),
  };
}

/**
 * Handles bare `/start` without a token — state-aware, never falsely verifies or re-enables stopped notifications.
 */
export async function handleStartCommand(
  chatId: number | string,
  userId?: number
): Promise<{ text: string; replyMarkup?: Record<string, unknown> }> {
  const siteUrl = getSiteUrl();
  const dashboard = `${siteUrl}/dashboard`;
  const effectiveUserId =
    typeof userId === 'number' && Number.isFinite(userId) && userId > 0 ? userId : undefined;

  let existing = await getTelegramMemberByChatId(chatId);
  if (!existing && effectiveUserId) {
    existing = await getTelegramMemberByTelegramUserId(effectiveUserId);
  }

  if (!existing) {
    return {
      text:
        `<b>Welcome to TrenchLabsHQ Bot</b>\n\n` +
        `Your Telegram account is not connected to a verified TrenchLabs wallet yet.\n\n` +
        `To get verified:\n` +
        `1. Open ${dashboard}\n` +
        `2. Connect &amp; verify your Solana wallet\n` +
        `3. Tap <b>Connect &amp; Verify Telegram</b> in Overview\n\n` +
        `• <b>Member Tier:</b> ${TELEGRAM_MEMBER_RULE} — terminal access, Member community &amp; first &amp; last of each 5-post Alpha cohort\n` +
        `• <b>Pro Tier:</b> ${TELEGRAM_PRO_RULE} — all Alpha Calls, MAX Alpha, Submit Alpha &amp; Pro community`,
      ...(isValidTelegramButtonUrl(dashboard)
        ? { replyMarkup: { inline_keyboard: [[{ text: 'Open Lab Analysis', url: dashboard }]] } }
        : {}),
    };
  }

  // Existing connected user -> display verified status and next action without resetting verification or re-enabling alerts
  return await handleStatusCommand(chatId, userId);
}

/**
 * `/stop` disables private notifications ONLY — preserves wallet identity, tier, and community group membership.
 */
export async function handleStopCommand(chatId: number | string): Promise<{ text: string }> {
  const siteUrl = getSiteUrl();
  const dashboard = `${siteUrl}/dashboard`;

  const dbDisabled = await disableTelegramNotificationsByChatId(chatId, 'disabled');
  let kvRemoved = false;

  if (kvStoreEnabled()) {
    const kvWallet = dbDisabled.wallet || (await kvGet(chatKey(chatId)).catch(() => null));
    if (kvWallet) {
      await kvHDel(SUBS_KEY, kvWallet).catch(() => {});
      await kvDel(chatKey(chatId)).catch(() => {});
      kvRemoved = true;
    }
  }

  if (!dbDisabled.wallet && !kvRemoved) {
    return {
      text: `No TrenchLabs account or alerts were linked to this chat. Connect your wallet at ${dashboard}.`,
    };
  }

  return {
    text:
      `<b>Private Notifications: Disabled</b>\n\n` +
      `Community Membership: Unchanged\n\n` +
      `Use /start or the dashboard to review or re-enable your notification settings:\n` +
      `🔗 ${dashboard}`,
  };
}

export function handleHelpCommand(): { text: string } {
  const siteUrl = getSiteUrl();
  return {
    text:
      `<b>TrenchLabsHQ Bot</b>\n\n` +
      `Connect your wallet at ${siteUrl}/dashboard to verify access.\n\n` +
      `• <b>Member Tier ($${MEMBER_USD_THRESHOLD} held):</b> ${TELEGRAM_MEMBER_RULE} for terminal access, Member community &amp; 40% Alpha alerts (first &amp; last of each 5-post cohort)\n` +
      `• <b>Pro Tier ($${PRO_STAKE_USD_THRESHOLD} StakePoint stake, ${PRO_STAKE_MIN_LOCK_DAYS}+ days):</b> ${TELEGRAM_PRO_RULE} for 100% Alpha Calls, MAX Alpha, Submit Alpha &amp; Pro group\n\n` +
      `<b>Commands:</b>\n` +
      `/status — View wallet, tier, identity, community & notification status\n` +
      `/start — Connect or view verification status\n` +
      `/stop — Disable private alerts only (keeps group access)\n` +
      `/help — View this help message`,
  };
}

export interface TelegramCallbackQueryUpdate {
  id: string;
  from: { id: number; is_bot?: boolean };
  message?: { chat?: { id: number | string; type?: string } };
  data?: string;
}

export async function handleCallbackQuery(
  cb: TelegramCallbackQueryUpdate
): Promise<{ handled: boolean }> {
  const chatId = cb.message?.chat?.id;
  const userId = cb.from?.id;
  const data = typeof cb.data === 'string' ? cb.data.trim() : '';

  if (!cb.id || !chatId || !userId || cb.message?.chat?.type !== 'private') {
    return { handled: false };
  }

  const member =
    (await getTelegramMemberByTelegramUserId(userId)) ||
    (await getTelegramMemberByChatId(chatId));

  if (data === 'notif:enable') {
    if (!member) {
      await tgAnswerCallbackQuery(cb.id, 'Connect a wallet on the dashboard first.', true);
      return { handled: true };
    }
    const entitlement = await resolveUserEntitlement(member.wallet_address);
    if (entitlement.tier === 'unknown' && !entitlement.isAdmin) {
      await tgAnswerCallbackQuery(cb.id, 'Verification temporarily unavailable. Retry shortly.', true);
      return { handled: true };
    }
    if (entitlement.tier === 'free' && !entitlement.isAdmin) {
      await tgAnswerCallbackQuery(
        cb.id,
        `Member ($${MEMBER_USD_THRESHOLD}+ USD holding) or Pro ($${PRO_STAKE_USD_THRESHOLD} StakePoint stake, ${PRO_STAKE_MIN_LOCK_DAYS}d lock) required for alerts.`,
        true
      );
      return { handled: true };
    }
    await setPrivateNotificationsEnabled(member.wallet_address, true, {
      telegram_user_id: userId,
      telegram_chat_id: chatId,
      entitlement_tier: entitlement.tier,
    });
    await tgAnswerCallbackQuery(cb.id, 'Private notifications enabled!');
    const statusView = await handleStatusCommand(chatId, userId);
    await tgSend(
      chatId,
      statusView.text,
      statusView.replyMarkup ? { reply_markup: statusView.replyMarkup } : {}
    );
    return { handled: true };
  }

  if (data === 'notif:disable') {
    const res = await handleStopCommand(chatId);
    await tgAnswerCallbackQuery(cb.id, 'Private alerts disabled.');
    await tgSend(chatId, res.text);
    return { handled: true };
  }

  if (data === 'status:refresh') {
    await tgAnswerCallbackQuery(cb.id, 'Status updated');
    const statusView = await handleStatusCommand(chatId, userId);
    await tgSend(
      chatId,
      statusView.text,
      statusView.replyMarkup ? { reply_markup: statusView.replyMarkup } : {}
    );
    return { handled: true };
  }

  await tgAnswerCallbackQuery(cb.id);
  return { handled: false };
}

export interface SweepResult {
  checked: number;
  upgradedToPro: number;
  demotedToMember: number;
  evicted: number;
  unknownDeferred: number;
  unknownAlerts: number;
  unknownExpiredRevoked: number;
  recoveredFromUncertainty: number;
  errors: number;
  truncated: boolean;
}

export interface SweepOptions {
  nowMs?: () => number;
  maxUncertaintyWindowMs?: number;
  alertThresholdFailures?: number;
  alertThresholdMs?: number;
  onAlert?: (alert: {
    wallet: string;
    consecutiveFailures: number;
    elapsedUnknownMs: number;
    reason: string;
  }) => void;
}

/**
 * Recurring background reconciliation worker:
 * 1. Upgrades qualified Members who staked $100/60d to Pro (generates personal single-use Pro invite, never marks joined until confirmed).
 * 2. Downgrades Pro members whose 60-day stake expired: revokes Pro access, issues fresh dynamic Member invite (NEVER static URL, NEVER marks joined before acceptance).
 * 3. Revokes access for users who fell to Free (removes from restricted groups, revokes restricted alerts, preserves identity record).
 * 4. Enforces bounded verification-uncertainty policy for UNKNOWN states:
 *    - Temporary outage defers immediate removal.
 *    - Repeated failures or elapsed alert threshold emit operational alerts.
 *    - Expired uncertainty window revokes privileged Telegram access until fresh authoritative verification succeeds.
 */
export async function sweepGroupMembers(
  budgetMs = 50_000,
  options: SweepOptions = {}
): Promise<SweepResult> {
  const siteUrl = getSiteUrl();
  const groups = getTelegramGroups();
  const policyBase = getTelegramUncertaintyPolicy();
  const policy: TelegramUncertaintyPolicy = {
    maxUncertaintyWindowMs:
      options.maxUncertaintyWindowMs !== undefined
        ? Math.min(
            HARD_CAP_ENTITLEMENT_UNKNOWN_MAX_WINDOW_MS,
            Math.max(1_000, Math.floor(options.maxUncertaintyWindowMs))
          )
        : policyBase.maxUncertaintyWindowMs,
    alertThresholdFailures:
      options.alertThresholdFailures !== undefined
        ? Math.max(1, Math.floor(options.alertThresholdFailures))
        : policyBase.alertThresholdFailures,
    alertThresholdMs:
      options.alertThresholdMs !== undefined
        ? Math.max(0, Math.floor(options.alertThresholdMs))
        : policyBase.alertThresholdMs,
  };
  const nowFn = options.nowMs ?? Date.now;

  const result: SweepResult = {
    checked: 0,
    upgradedToPro: 0,
    demotedToMember: 0,
    evicted: 0,
    unknownDeferred: 0,
    unknownAlerts: 0,
    unknownExpiredRevoked: 0,
    recoveredFromUncertainty: 0,
    errors: 0,
    truncated: false,
  };
  const lockKey = 'lock:sweep_group_members';
  const lockToken = crypto.randomUUID();
  let locked = false;
  if (kvStoreEnabled()) {
    locked = await kvLock(lockKey, lockToken, 65);
    if (!locked) {
      return result;
    }
  }

  try {
    const started = nowFn();
    await reconcileDeferredWebhookEvents().catch(() => {});
    const members = await listTrackedTelegramMembers();
    const BATCH = 10;

    for (let i = 0; i < members.length; i += BATCH) {
      if (nowFn() - started > budgetMs) {
        result.truncated = true;
        break;
      }

      await Promise.all(
        members.slice(i, i + BATCH).map(async (m) => {
          result.checked++;
          try {
            if (isAdminWallet(m.wallet_address)) return;

            const currentNowMs = nowFn();
            const currentNowIso = new Date(currentNowMs).toISOString();
            const entitlement = await resolveUserEntitlement(m.wallet_address);
            const userId = m.telegram_user_id as number;
            const chatId = m.telegram_chat_id || userId;

            if (entitlement.tier === 'unknown') {
              const reason =
                entitlement.reason || 'Temporary entitlement check error during sweep';
              const updatedMember = await recordUnknownEntitlementState(
                m.wallet_address,
                reason,
                currentNowIso
              );
              const unknownSinceIso =
                updatedMember?.entitlement_unknown_since ||
                m.entitlement_unknown_since ||
                currentNowIso;
              const unknownSinceMs = Date.parse(unknownSinceIso);
              const elapsedUnknownMs = Number.isFinite(unknownSinceMs)
                ? Math.max(0, currentNowMs - unknownSinceMs)
                : 0;
              const consecutiveFailures =
                updatedMember?.consecutive_unknown_failures ??
                (m.consecutive_unknown_failures ?? 0) + 1;

              const shouldAlert =
                !updatedMember?.uncertainty_alerted_at &&
                (consecutiveFailures >= policy.alertThresholdFailures ||
                  elapsedUnknownMs >= policy.alertThresholdMs);

              if (shouldAlert) {
                result.unknownAlerts++;
                await markTelegramUncertaintyAlerted(m.wallet_address, currentNowIso);
                await recordAuditLog(
                  'telegram_verification_uncertainty_alert',
                  m.wallet_address,
                  {
                    consecutive_failures: consecutiveFailures,
                    elapsed_unknown_ms: elapsedUnknownMs,
                    max_window_ms: policy.maxUncertaintyWindowMs,
                    reason,
                  }
                ).catch(() => {});
                console.error(
                  `[TrenchLabs Sweep ALERT] Persistent UNKNOWN verification for ${m.wallet_address}: failures=${consecutiveFailures}, elapsedMs=${elapsedUnknownMs}, reason=${reason}`
                );
                options.onAlert?.({
                  wallet: m.wallet_address,
                  consecutiveFailures,
                  elapsedUnknownMs,
                  reason,
                });
              }

              if (elapsedUnknownMs < policy.maxUncertaintyWindowMs) {
                result.unknownDeferred++;
                console.warn(
                  `[TrenchLabs Sweep] Skipping ${m.wallet_address} due to RPC/oracle error (within grace window); eviction prevented`
                );
                return;
              }

              // Uncertainty window expired: revoke active privileged access until fresh authoritative proof returns.
              const hasActivePrivilegedAccess =
                m.in_group ||
                m.group_status === 'joined' ||
                m.group_status === 'invite_pending';

              if (!hasActivePrivilegedAccess) {
                return;
              }

              if (groups.pro) {
                await removeChatMember(groups.pro, userId).catch(() => {});
              }
              if (groups.member) {
                await removeChatMember(groups.member, userId).catch(() => {});
              }
              if (kvStoreEnabled()) {
                await kvHDel(SUBS_KEY, m.wallet_address).catch(() => {});
              }

              const expireReason = `Verification uncertainty window expired (${Math.round(elapsedUnknownMs / 1000)}s); access suspended pending fresh authoritative verification`;
              await suspendTelegramMemberForExpiredUncertainty(m.wallet_address, {
                reason: expireReason,
                nowIso: currentNowIso,
              });
              await recordAuditLog(
                'telegram_uncertainty_window_expired_revoked',
                m.wallet_address,
                {
                  consecutive_failures: consecutiveFailures,
                  elapsed_unknown_ms: elapsedUnknownMs,
                  reason,
                }
              ).catch(() => {});
              result.unknownExpiredRevoked++;
              result.evicted++;

              await tgSend(
                chatId,
                `⚠️ <b>Access Temporarily Suspended</b>\n\n` +
                  `We have been unable to authoritatively verify your on-chain eligibility for an extended period. For security, privileged community access is paused until verification recovers.\n\n` +
                  `Once network verification resumes, eligible members will automatically receive a fresh invitation:\n` +
                  `🔗 ${siteUrl}/dashboard`
              );
              return;
            }

            const currentTier = entitlement.baseTier;
            await recordAuthoritativeVerificationSuccess(
              m.wallet_address,
              entitlement.tier,
              currentNowIso
            );

            // Recovery path after uncertainty-window suspension
            if (m.uncertainty_suspended_at) {
              if (currentTier === 'pro' || currentTier === 'member') {
                const targetGroupId = currentTier === 'pro' ? groups.pro : groups.member;
                if (targetGroupId) {
                  const unbanRes = await unbanChatMemberForRecovery(targetGroupId, userId);
                  if (!unbanRes.ok) {
                    console.error(
                      `[TrenchLabs Sweep] Recovery unban failed for ${m.wallet_address} in ${targetGroupId}: ${unbanRes.error}`
                    );
                    result.errors++;
                    return;
                  }
                }

                try {
                  const recInvite = await createTelegramInviteWithMeta(currentTier, userId);
                  await updateTelegramGroupMembership(m.wallet_address, {
                    group_status: 'invite_pending',
                    group_id: recInvite.groupId,
                    tier: currentTier,
                    entitlement_tier: entitlement.tier,
                    invite_created_at: currentNowIso,
                    invite_expires_at: recInvite.expiresAtIso,
                    invite_link_hash: recInvite.inviteHash,
                    pending_invite_link: recInvite.inviteLink,
                  });
                  await recordAuditLog(
                    'telegram_recovered_after_uncertainty',
                    m.wallet_address,
                    { tier: currentTier }
                  ).catch(() => {});
                  result.recoveredFromUncertainty++;

                  await tgSend(
                    chatId,
                    `✅ <b>Verification Restored (${currentTier.toUpperCase()})</b>\n\n` +
                      `Authoritative on-chain verification succeeded. Rejoin the ${currentTier === 'pro' ? 'Pro' : 'Member'} community with your fresh single-use link (expires in 60 minutes):\n` +
                      `👉 ${recInvite.inviteLink}`
                  );
                } catch (recErr) {
                  console.warn('[TrenchLabs Sweep] Recovery invite generation failed:', recErr);
                }
                return;
              }

              // Recovered as FREE -> keep revoked (INELIGIBLE) and clear suspension marker
              await clearTelegramUncertaintySuspension(m.wallet_address, currentNowIso);
              return;
            }

            // Case A: Member upgraded to PRO
            if (m.tier === 'member' && currentTier === 'pro' && m.group_status !== 'revoked') {
              try {
                const proInvite = await createTelegramInviteWithMeta('pro', userId);
                if (groups.member && m.group_status === 'joined') {
                  await removeChatMember(groups.member, userId).catch(() => {});
                }
                await updateTelegramGroupMembership(m.wallet_address, {
                  group_status: 'invite_pending',
                  group_id: proInvite.groupId,
                  tier: 'pro',
                  entitlement_tier: entitlement.tier,
                  invite_created_at: new Date().toISOString(),
                  invite_expires_at: proInvite.expiresAtIso,
                  invite_link_hash: proInvite.inviteHash,
                  pending_invite_link: proInvite.inviteLink,
                });
                result.upgradedToPro++;

                await tgSend(
                  chatId,
                  `🎉 <b>Upgraded to PRO!</b>\n\n` +
                    `Your active StakePoint $${PRO_STAKE_USD_THRESHOLD} ${PRO_STAKE_MIN_LOCK_DAYS}-day stake qualifies you for the Pro community.\n\n` +
                    `Join the Pro group with your single-use link (expires in 60 minutes):\n` +
                    `👉 ${proInvite.inviteLink}`
                );
              } catch (upErr) {
                console.warn('[TrenchLabs Sweep] Pro upgrade invite generation failed:', upErr);
              }
              return;
            }

            // Case B: Was PRO (joined or invite_pending), now downgraded to MEMBER or FREE
            if (m.tier === 'pro' && currentTier !== 'pro') {
              if (groups.pro) {
                await removeChatMember(groups.pro, userId).catch(() => {});
              }

              if (currentTier === 'member') {
                // Generate fresh single-use dynamic Member invite (NEVER fallback to static URL, NEVER mark in_group=true before join)
                let memberInvite: GeneratedInvite | null = null;
                try {
                  memberInvite = await createTelegramInviteWithMeta('member', userId);
                } catch (invErr) {
                  console.warn('[TrenchLabs Sweep] Member downgrade invite generation failed:', invErr);
                }

                await updateTelegramGroupMembership(m.wallet_address, {
                  group_status: memberInvite ? 'invite_pending' : 'not_joined',
                  group_id: memberInvite ? memberInvite.groupId : groups.member || null,
                  tier: 'member',
                  entitlement_tier: 'member',
                  invite_created_at: memberInvite ? new Date().toISOString() : null,
                  invite_expires_at: memberInvite ? memberInvite.expiresAtIso : null,
                  invite_link_hash: memberInvite ? memberInvite.inviteHash : null,
                  pending_invite_link: memberInvite ? memberInvite.inviteLink : null,
                  revoked_reason: 'Pro stake expired; downgraded to Member',
                });
                result.demotedToMember++;

                const memberInviteLine = memberInvite
                  ? `👉 <b>Join the Member Group (single-use invite):</b> ${memberInvite.inviteLink}\n\n`
                  : `Request a personal Member invite on your dashboard: 🔗 ${siteUrl}/dashboard\n\n`;

                await tgSend(
                  chatId,
                  `⚠️ <b>Your Pro Access Has Ended</b>\n\n` +
                    `Your ${PRO_STAKE_MIN_LOCK_DAYS}-day stake has ended or is no longer eligible. Because your wallet still holds $${MEMBER_USD_THRESHOLD}+ USD in the qualifying access token, you remain qualified as a <b>Member</b>.\n\n` +
                    memberInviteLine +
                    `To regain full Pro access and all Alpha Calls, stake at least $${PRO_STAKE_USD_THRESHOLD} USD worth of the qualifying access token through StakePoint (${PRO_STAKE_MIN_LOCK_DAYS}-day lock):\n` +
                    `🔗 ${siteUrl}/dashboard/stake`
                );
              } else {
                // Dropped below Member threshold -> full revocation (preserving identity link record)
                if (groups.member) {
                  await removeChatMember(groups.member, userId).catch(() => {});
                }
                await updateTelegramGroupMembership(m.wallet_address, {
                  group_status: 'revoked',
                  entitlement_tier: 'free',
                  revoked_reason: `Pro stake ended and balance below $${MEMBER_USD_THRESHOLD} minimum`,
                  disable_notifications: true,
                });
                if (kvStoreEnabled()) {
                  await kvHDel(SUBS_KEY, m.wallet_address).catch(() => {});
                }
                result.evicted++;

                await tgSend(
                  chatId,
                  `⚠️ <b>Access Expired</b>\n\n` +
                    `Your Pro stake has ended and your wallet no longer holds the minimum $${MEMBER_USD_THRESHOLD} USD in the qualifying access token.\n\n` +
                    `Top up or re-stake on the dashboard to regain access:\n` +
                    `🔗 ${siteUrl}/dashboard`
                );
              }
            }

            // Case C: Was MEMBER, now FREE
            else if (
              m.tier === 'member' &&
              currentTier === 'free' &&
              (m.in_group || m.group_status === 'joined' || m.group_status === 'invite_pending')
            ) {
              if (groups.member) {
                await removeChatMember(groups.member, userId).catch(() => {});
              }
              await updateTelegramGroupMembership(m.wallet_address, {
                group_status: 'revoked',
                entitlement_tier: 'free',
                revoked_reason: `Wallet balance fell below $${MEMBER_USD_THRESHOLD} minimum`,
                disable_notifications: true,
              });
              if (kvStoreEnabled()) {
                await kvHDel(SUBS_KEY, m.wallet_address).catch(() => {});
              }
              result.evicted++;

              await tgSend(
                chatId,
                `⚠️ Your wallet no longer holds the minimum $${MEMBER_USD_THRESHOLD} USD in the qualifying access token required for Member access. You have been removed from the Member group.\n\n` +
                  `Top up at ${siteUrl}/dashboard to get a new invite.`
              );
            }
          } catch (err) {
            result.errors++;
            console.error('[TrenchLabs] sweep error for member:', err);
          }
        })
      );
    }

    return result;
  } finally {
    if (locked) {
      await kvUnlock(lockKey, lockToken).catch(() => false);
    }
  }
}

// ---------- linking & private notification subscriptions ----------

export async function createLinkCode(wallet: string): Promise<{ url: string }> {
  const code = crypto.randomBytes(18).toString('base64url');
  const codeHash = hashSecretToken(code);
  await createLinkCodeRow(codeHash, wallet, CODE_TTL_SEC);
  if (kvStoreEnabled()) {
    await kvSetEx(codeKey(codeHash), wallet, CODE_TTL_SEC).catch(() => {});
  }
  return { url: `https://t.me/${getBotUsername()}?start=${code}` };
}

export async function isLinked(wallet: string): Promise<boolean> {
  try {
    const member = await getTelegramMember(wallet);
    if (member) {
      return member.identity_status === 'connected' && member.notification_status === 'enabled';
    }
  } catch {
    // Fall through to KV if DB persistence is disabled cleanly in mocked tests
  }
  if (kvStoreEnabled()) {
    const subs = await kvHGetAll(SUBS_KEY);
    return Boolean(subs[wallet]);
  }
  return false;
}

export async function getLinkedWallet(chatId: string | number): Promise<string | null> {
  try {
    const member = await getTelegramMemberByChatId(chatId);
    if (member) {
      return member.identity_status === 'connected' && member.notification_status === 'enabled'
        ? member.wallet_address
        : null;
    }
  } catch {
    // Ignore DB errors when checking KV fallback
  }
  if (kvStoreEnabled()) {
    return (await kvGet(chatKey(chatId))) || null;
  }
  return null;
}

export async function setPrivateNotificationsEnabled(
  wallet: string,
  enabled: boolean,
  opts?: {
    telegram_user_id?: number;
    telegram_chat_id?: string | number;
    entitlement_tier?: UserTier;
  }
): Promise<{ ok: true; status: 'enabled' | 'disabled' } | { ok: false; reason: string }> {
  const res = await setTelegramNotificationStatus(wallet, enabled ? 'enabled' : 'disabled', opts);
  if (!res.ok) {
    return res;
  }

  if (kvStoreEnabled()) {
    const chatId = res.member.telegram_chat_id;
    if (enabled && chatId) {
      await kvHSet(SUBS_KEY, wallet, String(chatId)).catch(() => {});
      await kvSet(chatKey(chatId), wallet).catch(() => {});
    } else {
      await kvHDel(SUBS_KEY, wallet).catch(() => {});
      if (chatId) await kvDel(chatKey(chatId)).catch(() => {});
    }
  }

  return { ok: true, status: enabled ? 'enabled' : 'disabled' };
}

export async function unlinkWallet(wallet: string): Promise<void> {
  try {
    await setTelegramNotificationStatus(wallet, 'disabled');
  } catch {}
  if (kvStoreEnabled()) {
    const subs = await kvHGetAll(SUBS_KEY).catch(() => ({} as Record<string, string>));
    const chatId = subs[wallet];
    await kvHDel(SUBS_KEY, wallet).catch(() => {});
    if (chatId) await kvDel(chatKey(chatId)).catch(() => {});
  }
}

export async function unlinkChat(chatId: string | number): Promise<boolean> {
  const dbRes = await disableTelegramNotificationsByChatId(chatId, 'disabled').catch(() => ({
    disabled: false,
    wallet: null as string | null,
  }));
  let removed = dbRes.disabled;

  if (kvStoreEnabled()) {
    const wallet = dbRes.wallet || (await kvGet(chatKey(chatId)).catch(() => null));
    if (wallet) {
      await kvHDel(SUBS_KEY, wallet).catch(() => {});
      await kvDel(chatKey(chatId)).catch(() => {});
      removed = true;
    }
  }
  return removed;
}

/**
 * Redeems a one-time notification link code.
 * Preserves identity takeover protection, rechecks entitlement, enables private alerts ONLY,
 * and never grants community group membership (`group_status: 'joined'`).
 */
export async function completeLink(
  code: string,
  chatId: string | number,
  userId?: number
): Promise<string | null> {
  const codeHash = hashSecretToken(code);
  let wallet = await consumeLinkCodeRow(codeHash).catch(() => null);
  if (!wallet && kvStoreEnabled()) {
    wallet =
      (await kvGetDel(codeKey(codeHash)).catch(() => null)) ||
      (await kvGetDel(codeKey(code)).catch(() => null));
  }
  if (!wallet) return null;

  const lockKey = `lock:link:${wallet}`;
  const token = crypto.randomUUID();
  let locked = false;
  if (kvStoreEnabled()) {
    locked = await kvLock(lockKey, token, 15).catch(() => false);
  }
  try {
    const numericUserId =
      typeof userId === 'number' && Number.isFinite(userId) && userId > 0
        ? userId
        : /^\d+$/.test(String(chatId))
        ? Number(chatId)
        : undefined;

    const entitlement = await resolveUserEntitlement(wallet);
    if (!entitlement.isAdmin && (entitlement.tier === 'unknown' || entitlement.membershipTier === 'free')) {
      return null;
    }

    const updated = await setTelegramNotificationStatus(wallet, 'enabled', {
      telegram_user_id: numericUserId,
      telegram_chat_id: String(chatId),
      entitlement_tier: entitlement.membershipTier,
    });
    if (!updated.ok) {
      return null;
    }

    if (kvStoreEnabled()) {
      const prevWallet = await kvGet(chatKey(chatId)).catch(() => null);
      if (prevWallet && prevWallet !== wallet) await kvHDel(SUBS_KEY, prevWallet).catch(() => {});
      const subs = await kvHGetAll(SUBS_KEY).catch(() => ({} as Record<string, string>));
      const prevChat = subs[wallet];
      if (prevChat && String(prevChat) !== String(chatId)) await kvDel(chatKey(prevChat)).catch(() => {});

      await kvHSet(SUBS_KEY, wallet, String(chatId)).catch(() => {});
      await kvSet(chatKey(chatId), wallet).catch(() => {});
    }
    return wallet;
  } finally {
    if (locked) {
      await kvUnlock(lockKey, token).catch(() => {});
    }
  }
}

/**
 * Resolves the unified notification subscriber map `{ wallet -> chatId }` across durable DB
 * records and legacy Redis `SUBS_KEY`, strictly honoring DB opt-out/blocked states.
 */
export async function getActiveNotificationSubscribers(): Promise<Record<string, string>> {
  const merged: Record<string, string> = {};
  const blockedOrDisabledWallets = new Set<string>();

  try {
    const dbSubscribers = await listNotificationSubscribersFromDb();
    for (const sub of dbSubscribers) {
      merged[sub.wallet] = sub.chatId;
    }
    // Check explicit opt-outs/blocks so legacy Redis entries never override /stop
    const { loadDb } = await import('@/server/db');
    const db = await loadDb();
    for (const m of db.telegram_members || []) {
      if (
        m.notification_status === 'disabled' ||
        m.notification_status === 'blocked' ||
        m.identity_status === 'blocked' ||
        m.identity_status === 'disconnected'
      ) {
        blockedOrDisabledWallets.add(m.wallet_address);
      }
    }
  } catch {
    // Allow KV-only unit simulators to inspect SUBS_KEY cleanly
  }

  if (kvStoreEnabled()) {
    try {
      const kvSubs = await kvHGetAll(SUBS_KEY);
      for (const [wallet, chatId] of Object.entries(kvSubs || {})) {
        if (!wallet || !chatId) continue;
        if (blockedOrDisabledWallets.has(wallet)) continue;
        if (!merged[wallet]) {
          merged[wallet] = String(chatId);
        }
      }
    } catch {
      // ignore if Redis unavailable in local dev
    }
  }

  return merged;
}

export type NotificationEventKind = 'new_calls' | 'tp_alerts' | 'sl_alerts';

/** Checks whether a subscriber's saved alert preferences allow delivery for this event and chain. */
export function shouldDeliverCallNotification(
  preferences: NotificationPreferences | null | undefined,
  eventKind: NotificationEventKind,
  chain?: string | null
): boolean {
  if (!preferences) return true;
  if (preferences[eventKind] === false) return false;
  if (Array.isArray(preferences.chains) && preferences.chains.length > 0) {
    const normalizedCallChain = normalizeAlertChain(chain);
    if (!normalizedCallChain) return false;
    return preferences.chains.some((c) => normalizeAlertChain(c) === normalizedCallChain);
  }
  return true;
}

async function loadSubscriberPreferencesMap(): Promise<Map<string, NotificationPreferences>> {
  const map = new Map<string, NotificationPreferences>();
  try {
    const { loadDb } = await import('@/server/db');
    const db = await loadDb();
    for (const m of db.telegram_members || []) {
      if (m.wallet_address && m.notification_preferences) {
        map.set(m.wallet_address, normalizeNotificationPreferences(m.notification_preferences));
      }
    }
  } catch {
    // Allow KV-only mocked tests to default safely
  }
  return map;
}

// ---------- fan-out ----------

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function formatCallMessage(r: AlphaRecord): string {
  const tps = (r.takeProfits ?? []).map((t) => esc(t.label)).join(' · ') || '—';
  const now = new Date();
  const dateFormatted =
    now.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }) +
    ' · ' +
    now.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
      hour12: false,
    });

  const lines = [
    '🚨 <b>NEW CALL</b>',
    '',
    `Ticker - <b>${esc(r.ticker)}</b>`,
    `Chain - <b>${esc(r.chain)}</b>`,
    `Entry MC - <b>${esc(r.entryMarketCap)}</b>`,
    '',
    `Risk- <b>${r.risk}/5</b>`,
    '',
    `SL - <b>${esc(r.stopLoss)}</b>`,
    `TP - <b>${tps}</b>`,
    '',
    r.ca ? `CA\n<code>${esc(r.ca)}</code>` : 'CA\n<i>None provided</i>',
    '',
    '<i>Not financial advice.</i>',
    '<i>DYOR.</i>',
    '',
    'Signed',
    '<b>Lab Assistant</b>',
    `<i>${esc(dateFormatted)}</i>`,
  ];
  return lines.join('\n');
}

/**
 * Checks whether an alpha call is strictly reserved for Pro traders ($100 staked, 60-day lock).
 * Pro-only calls (including MAX ALPHA or minTier === 'PRO') must never be sent or leaked to $25 Member tier users.
 */
export function isProOnlyCall(r: AlphaRecord): boolean {
  return r.minTier === 'PRO' || Boolean(r.isMaxAlpha);
}

export interface FanoutResult {
  sent: number;
  skipped: number;
  removed: number;
  deferred: number;
}

export interface NotifyCallOptions {
  budgetMs?: number;
  registry?: AlphaRecord[];
  sendFn?: typeof tgSend;
  resolveTierFn?: typeof resolveTier;
  getSubscribersFn?: typeof getActiveNotificationSubscribers;
  telegramConfiguredFn?: () => boolean;
}

export const NOTIF_RECEIPTS_KEY_PREFIX = 'telegram:notif_receipts_v1:';
export const NOTIF_RECEIPT_TTL_SEC = 7 * 86_400;

const localNotifReceipts = new Map<string, Set<string>>();

export function resetLocalNotificationReceiptsForTests(): void {
  localNotifReceipts.clear();
}

function receiptKeyFor(notificationType: string, callId: string): string {
  return `${NOTIF_RECEIPTS_KEY_PREFIX}${notificationType}:${callId}`;
}

async function loadDeliveredWallets(notificationType: string, callId: string): Promise<Set<string>> {
  const key = receiptKeyFor(notificationType, callId);
  if (kvStoreEnabled()) {
    try {
      return new Set(await kvSMembers(key));
    } catch {
      return new Set(localNotifReceipts.get(key) ?? []);
    }
  }
  return new Set(localNotifReceipts.get(key) ?? []);
}

async function recordDeliveredWallet(
  notificationType: string,
  callId: string,
  wallet: string
): Promise<void> {
  const key = receiptKeyFor(notificationType, callId);
  if (kvStoreEnabled()) {
    try {
      const added = await kvSAdd(key, wallet);
      if (added === 1) {
        await kvExpire(key, NOTIF_RECEIPT_TTL_SEC).catch(() => {});
      }
      return;
    } catch {
      // Fall back to in-process receipt map if KV write fails
    }
  }
  let set = localNotifReceipts.get(key);
  if (!set) {
    set = new Set<string>();
    localNotifReceipts.set(key, set);
  }
  set.add(wallet);
}

async function resolveEvaluatedRegistry(
  call: AlphaRecord,
  providedRegistry?: AlphaRecord[]
): Promise<AlphaRecord[]> {
  let base: AlphaRecord[];
  if (providedRegistry) {
    base = providedRegistry;
  } else {
    try {
      base = await loadCallsRegistry();
    } catch {
      base = [];
    }
  }
  return base.some((item) => item.id === call.id) ? base : [...base, call];
}

function parseNotifyOptions(budgetOrOptions: number | NotifyCallOptions): NotifyCallOptions {
  if (typeof budgetOrOptions === 'number') {
    return { budgetMs: budgetOrOptions };
  }
  return budgetOrOptions ?? {};
}

/**
 * Sends a newly published call to subscribed holders independently of community group membership.
 * - Draft/unpublished calls never notify anyone.
 * - Admin (`isAdminWallet`) receives all published call notifications regardless of holdings/tier.
 * - PRO tier ($100 staked, 60-day lock) receives every published Alpha & MAX Alpha call immediately.
 * - MEMBER tier ($25 held) receives only standard Alpha Calls selected by the shared 5-post cohort rule
 *   (positions 1 and 5), dispatched immediately with zero 5-minute delay.
 * - FREE & UNKNOWN tiers never receive calls.
 * Uses durable per-(notificationType, callId, wallet) receipts to prevent duplicate sends across retries.
 */
export async function notifyNewCall(
  r: AlphaRecord,
  budgetOrOptions: number | NotifyCallOptions = 50_000
): Promise<FanoutResult> {
  const result: FanoutResult = { sent: 0, skipped: 0, removed: 0, deferred: 0 };
  const opts = parseNotifyOptions(budgetOrOptions);
  const isTgReady = opts.telegramConfiguredFn ?? telegramConfigured;
  if (!isTgReady()) return result;

  // Never dispatch notifications for drafts or archived records.
  if (resolvePublishStatus(r) !== 'PUBLISHED') {
    return result;
  }

  const budgetMs = opts.budgetMs ?? 50_000;
  const sendFn = opts.sendFn ?? tgSend;
  const resolveTierFn = opts.resolveTierFn ?? resolveTier;
  const getSubsFn = opts.getSubscribersFn ?? getActiveNotificationSubscribers;

  const siteUrl = getSiteUrl();
  const isProOnly = isProOnlyCall(r);
  const evaluatedRegistry = isProOnly ? [] : await resolveEvaluatedRegistry(r, opts.registry);
  const memberEligible = !isProOnly && isAlphaCallSelectedForMember(r.id, evaluatedRegistry);

  const started = Date.now();
  const subs = Object.entries(await getSubsFn());
  const prefsByWallet = await loadSubscriberPreferencesMap();
  const delivered = await loadDeliveredWallets('new_call', r.id);
  const text = formatCallMessage(r);
  const keyboard = { inline_keyboard: [[{ text: 'Open terminal', url: `${siteUrl}/dashboard` }]] };
  const BATCH = 20;

  for (let i = 0; i < subs.length; i += BATCH) {
    if (Date.now() - started > budgetMs) {
      result.deferred = subs.length - i;
      console.error(`[TrenchLabs] Fan-out time budget exhausted; ${result.deferred} subscribers not notified.`);
      break;
    }
    await Promise.all(
      subs.slice(i, i + BATCH).map(async ([wallet, chatId]) => {
        try {
          if (delivered.has(wallet)) {
            result.skipped++;
            return;
          }

          const isAdmin = isAdminWallet(wallet);
          const tier = isAdmin ? null : await resolveTierFn(wallet);

          if (!isAdmin && (tier === 'free' || tier === 'unknown')) {
            result.skipped++;
            return;
          }

          if (!isAdmin && tier === 'member' && !memberEligible) {
            result.skipped++;
            return;
          }

          if (!isAdmin && tier !== 'pro' && tier !== 'member') {
            result.skipped++;
            return;
          }

          const subPrefs = prefsByWallet.get(wallet) ?? DEFAULT_NOTIFICATION_PREFERENCES;
          if (!shouldDeliverCallNotification(subPrefs, 'new_calls', r.chain)) {
            result.skipped++;
            return;
          }

          const sendLockKey = `lock:notif:new_call:${r.id}:${wallet}`;
          const lockToken = crypto.randomUUID();
          const useLock = kvStoreEnabled();
          if (useLock) {
            const acquired = await kvLock(sendLockKey, lockToken, 30).catch(() => false);
            if (!acquired) {
              result.skipped++;
              return;
            }
          }
          try {
            const res = await sendFn(chatId, text, { parse_mode: 'HTML', reply_markup: keyboard });
            if (res.ok) {
              await recordDeliveredWallet('new_call', r.id, wallet);
              delivered.add(wallet);
              result.sent++;
            } else if (classifySendFailure(res.status, res.description) === 'blocked') {
              await disableTelegramNotificationsByChatId(chatId, 'blocked').catch(() => {});
              await unlinkWallet(wallet);
              result.removed++;
            } else {
              console.error('[TrenchLabs] Alert send failed:', res.status, res.description);
              result.skipped++;
            }
          } finally {
            if (useLock) {
              await kvUnlock(sendLockKey, lockToken).catch(() => {});
            }
          }
        } catch (err) {
          console.error('[TrenchLabs] Alert fan-out error:', err);
          result.skipped++;
        }
      })
    );
    if (i + BATCH < subs.length) await sleep(1_100);
  }

  return result;
}

export function formatTpTriggeredMessage(
  r: AlphaRecord,
  targetLabel: string,
  currentMcStr: string,
  eventRef?: string
): string {
  const lines = [
    `🎯 <b>TAKE-PROFIT HIT — ${esc(r.ticker)} (${esc(targetLabel)})</b>`,
    `Current MC: <b>${esc(currentMcStr)}</b> (Entry: ${esc(r.entryMarketCap)})`,
    `Chain: ${esc(r.chain)}`,
    r.ca ? `CA: <code>${esc(r.ca)}</code>` : '',
    '<i>Target hit. Protect capital & manage risk.</i>',
    eventRef ? `Ref: <code>#${esc(eventRef)}</code>` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export function formatSlTriggeredMessage(
  r: AlphaRecord,
  currentMcStr: string,
  eventRef?: string
): string {
  const lines = [
    `🛑 <b>STOP-LOSS TRIGGERED — ${esc(r.ticker)}</b>`,
    `Current MC: <b>${esc(currentMcStr)}</b> (Stop-Loss: ${esc(r.stopLoss)})`,
    `Chain: ${esc(r.chain)}`,
    r.ca ? `CA: <code>${esc(r.ca)}</code>` : '',
    '<i>Invalidation condition reached. Position closed.</i>',
    eventRef ? `Ref: <code>#${esc(eventRef)}</code>` : '',
  ];
  return lines.filter(Boolean).join('\n');
}

export async function notifyTpTriggered(
  r: AlphaRecord,
  targetLabel: string,
  currentMcStr: string,
  budgetOrOptions: number | NotifyCallOptions = 50_000
): Promise<FanoutResult> {
  const result: FanoutResult = { sent: 0, skipped: 0, removed: 0, deferred: 0 };
  const opts = parseNotifyOptions(budgetOrOptions);
  const isTgReady = opts.telegramConfiguredFn ?? telegramConfigured;
  if (!isTgReady()) return result;
  if (resolvePublishStatus(r) !== 'PUBLISHED') return result;

  const budgetMs = opts.budgetMs ?? 50_000;
  const sendFn = opts.sendFn ?? tgSend;
  const resolveTierFn = opts.resolveTierFn ?? resolveTier;
  const getSubsFn = opts.getSubscribersFn ?? getActiveNotificationSubscribers;

  const notifType = `tp_${targetLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
  const siteUrl = getSiteUrl();
  const isProOnly = isProOnlyCall(r);
  const evaluatedRegistry = isProOnly ? [] : await resolveEvaluatedRegistry(r, opts.registry);
  const memberEligible = !isProOnly && isAlphaCallSelectedForMember(r.id, evaluatedRegistry);

  const started = Date.now();
  const subs = Object.entries(await getSubsFn());
  const prefsByWallet = await loadSubscriberPreferencesMap();
  const delivered = await loadDeliveredWallets(notifType, r.id);
  const text = formatTpTriggeredMessage(r, targetLabel, currentMcStr);
  const keyboard = { inline_keyboard: [[{ text: 'View on Terminal', url: `${siteUrl}/dashboard` }]] };
  const BATCH = 20;

  for (let i = 0; i < subs.length; i += BATCH) {
    if (Date.now() - started > budgetMs) {
      result.deferred = subs.length - i;
      break;
    }
    await Promise.all(
      subs.slice(i, i + BATCH).map(async ([wallet, chatId]) => {
        try {
          if (delivered.has(wallet)) {
            result.skipped++;
            return;
          }
          const isAdmin = isAdminWallet(wallet);
          const tier = isAdmin ? null : await resolveTierFn(wallet);
          if (!isAdmin && (tier === 'free' || tier === 'unknown')) {
            result.skipped++;
            return;
          }
          if (!isAdmin && tier === 'member' && (isProOnly || !memberEligible)) {
            result.skipped++;
            return;
          }
          const subPrefs = prefsByWallet.get(wallet) ?? DEFAULT_NOTIFICATION_PREFERENCES;
          if (!shouldDeliverCallNotification(subPrefs, 'tp_alerts', r.chain)) {
            result.skipped++;
            return;
          }
          const res = await sendFn(chatId, text, { parse_mode: 'HTML', reply_markup: keyboard });
          if (res.ok) {
            await recordDeliveredWallet(notifType, r.id, wallet);
            delivered.add(wallet);
            result.sent++;
          } else if (classifySendFailure(res.status, res.description) === 'blocked') {
            await disableTelegramNotificationsByChatId(chatId, 'blocked').catch(() => {});
            await unlinkWallet(wallet);
            result.removed++;
          } else {
            console.error('[TrenchLabs] TP alert send failed:', res.status, res.description);
            result.skipped++;
          }
        } catch (err) {
          console.error('[TrenchLabs] TP alert fan-out error:', err);
          result.skipped++;
        }
      })
    );
    if (i + BATCH < subs.length) await sleep(1_100);
  }
  return result;
}

export async function notifySlTriggered(
  r: AlphaRecord,
  currentMcStr: string,
  budgetOrOptions: number | NotifyCallOptions = 50_000
): Promise<FanoutResult> {
  const result: FanoutResult = { sent: 0, skipped: 0, removed: 0, deferred: 0 };
  const opts = parseNotifyOptions(budgetOrOptions);
  const isTgReady = opts.telegramConfiguredFn ?? telegramConfigured;
  if (!isTgReady()) return result;
  if (resolvePublishStatus(r) !== 'PUBLISHED') return result;

  const budgetMs = opts.budgetMs ?? 50_000;
  const sendFn = opts.sendFn ?? tgSend;
  const resolveTierFn = opts.resolveTierFn ?? resolveTier;
  const getSubsFn = opts.getSubscribersFn ?? getActiveNotificationSubscribers;

  const siteUrl = getSiteUrl();
  const isProOnly = isProOnlyCall(r);
  const evaluatedRegistry = isProOnly ? [] : await resolveEvaluatedRegistry(r, opts.registry);
  const memberEligible = !isProOnly && isAlphaCallSelectedForMember(r.id, evaluatedRegistry);

  const started = Date.now();
  const subs = Object.entries(await getSubsFn());
  const prefsByWallet = await loadSubscriberPreferencesMap();
  const delivered = await loadDeliveredWallets('sl', r.id);
  const text = formatSlTriggeredMessage(r, currentMcStr);
  const keyboard = { inline_keyboard: [[{ text: 'View on Terminal', url: `${siteUrl}/dashboard` }]] };
  const BATCH = 20;

  for (let i = 0; i < subs.length; i += BATCH) {
    if (Date.now() - started > budgetMs) {
      result.deferred = subs.length - i;
      break;
    }
    await Promise.all(
      subs.slice(i, i + BATCH).map(async ([wallet, chatId]) => {
        try {
          if (delivered.has(wallet)) {
            result.skipped++;
            return;
          }
          const isAdmin = isAdminWallet(wallet);
          const tier = isAdmin ? null : await resolveTierFn(wallet);
          if (!isAdmin && (tier === 'free' || tier === 'unknown')) {
            result.skipped++;
            return;
          }
          if (!isAdmin && tier === 'member' && (isProOnly || !memberEligible)) {
            result.skipped++;
            return;
          }
          const subPrefs = prefsByWallet.get(wallet) ?? DEFAULT_NOTIFICATION_PREFERENCES;
          if (!shouldDeliverCallNotification(subPrefs, 'sl_alerts', r.chain)) {
            result.skipped++;
            return;
          }
          const res = await sendFn(chatId, text, { parse_mode: 'HTML', reply_markup: keyboard });
          if (res.ok) {
            await recordDeliveredWallet('sl', r.id, wallet);
            delivered.add(wallet);
            result.sent++;
          } else if (classifySendFailure(res.status, res.description) === 'blocked') {
            await disableTelegramNotificationsByChatId(chatId, 'blocked').catch(() => {});
            await unlinkWallet(wallet);
            result.removed++;
          } else {
            console.error('[TrenchLabs] SL alert send failed:', res.status, res.description);
            result.skipped++;
          }
        } catch (err) {
          console.error('[TrenchLabs] SL alert fan-out error:', err);
          result.skipped++;
        }
      })
    );
    if (i + BATCH < subs.length) await sleep(1_100);
  }
  return result;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
