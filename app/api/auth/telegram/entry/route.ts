// Community OS — Telegram Group-Context Single-Use Entry Ticket & Live getChatMember Verification
import { NextRequest, NextResponse } from 'next/server';
import {
  dbOperations,
  ensureDatabaseHydrated,
  getDatabase,
  normalizeExternalUserId,
  persistDatabaseNow
} from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, isHttpsRequest } from '@/lib/services/auth';
import { findCommunityForExternalChat } from '@/lib/services/botDomainService';
import {
  getVerifiedAppUrl,
  signCookiePayload,
  TELEGRAM_PENDING_TICKET_COOKIE_NAME
} from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { MEMBER_CAPACITY_MESSAGE, trackMonthlyActiveMemberForCommunity } from '@/lib/services/subscriptionService';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const appUrl = getVerifiedAppUrl(env);
  const url = new URL(req.url);
  const rawToken = (url.searchParams.get('ticket') || '').trim();

  const clearPendingCookie = (res: NextResponse) => {
    res.cookies.set({
      name: TELEGRAM_PENDING_TICKET_COOKIE_NAME,
      value: '',
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 0
    });
    return res;
  };

  await ensureDatabaseHydrated(env, { scope: 'auth' });
  const inspect = dbOperations.inspectMembershipEntryTicket(rawToken);
  if (!inspect.valid || !inspect.ticket) {
    const reason = inspect.reason || 'invalid';
    const message =
      reason === 'already_used'
        ? 'This Telegram group entry link has already been used. Run /hub inside the group to generate a fresh link.'
        : reason === 'expired'
          ? 'This Telegram group entry link has expired. Run /hub inside the group to generate a fresh link.'
          : 'Invalid or missing Telegram group entry ticket.';
    return clearPendingCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&entry_status=${encodeURIComponent(reason)}&auth_error=${encodeURIComponent(message)}`
      )
    );
  }

  const ticket = inspect.ticket;
  const authUser = await getAuthenticatedUserFromRequest(req, env);

  // Require authenticated Community OS session with linked Telegram identity first (via Telegram OIDC)
  if (!authUser || !authUser.identities?.telegramId) {
    const pendingCookie = signCookiePayload(
      {
        ticket: rawToken,
        expectedExternalUserId: ticket.externalUserId,
        communityId: ticket.communityId,
        createdAt: Date.now()
      },
      env
    );
    const authRedirect = NextResponse.redirect(
      `${appUrl}/?tab=member&entryTicket=${encodeURIComponent(rawToken)}&auth_required=telegram`
    );
    authRedirect.cookies.set({
      name: TELEGRAM_PENDING_TICKET_COOKIE_NAME,
      value: pendingCookie,
      httpOnly: true,
      secure: isHttpsRequest(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 600
    });
    return authRedirect;
  }

  const authTgId = normalizeExternalUserId('telegram', authUser.identities.telegramId);
  const ticketTgId = normalizeExternalUserId('telegram', ticket.externalUserId);
  if (!authTgId || authTgId !== ticketTgId) {
    return clearPendingCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&entry_status=mismatch&auth_error=${encodeURIComponent(
          'Telegram identity mismatch: this group entry link is bound to a different Telegram account.'
        )}`
      )
    );
  }

  const db = getDatabase();
  const linkedComm = findCommunityForExternalChat(db, 'telegram', ticket.externalChatId);
  if (!linkedComm || linkedComm.id !== ticket.communityId) {
    return clearPendingCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&entry_status=unlinked_group&auth_error=${encodeURIComponent(
          'This Telegram group is no longer linked to the target community.'
        )}`
      )
    );
  }

  const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
  if (!botToken) {
    dbOperations.upsertVerifiedGroupMembership({
      userId: authUser.id,
      communityId: ticket.communityId,
      platform: 'telegram',
      externalChatId: ticket.externalChatId,
      externalUserId: ticketTgId,
      status: 'pending',
      verificationMethod: 'telegram_group_check',
      reason: 'Bot token not configured for live group membership verification'
    });
    const persistPending = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistPending.ok) {
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
            persistPending.error || 'Failed to persist pending Telegram membership status.'
          )}`
        )
      );
    }
    return clearPendingCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
          'Verification pending: Telegram Bot API credentials are required to confirm your live group membership.'
        )}`
      )
    );
  }

  try {
    const checkRes = await fetch(
      `${tgBase}/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(ticket.externalChatId)}&user_id=${encodeURIComponent(ticketTgId)}`,
      { signal: AbortSignal.timeout(5000) }
    );
    const checkJson = (await checkRes.json().catch(() => ({}))) as any;

    if (!checkRes.ok || !checkJson?.ok || !checkJson?.result) {
      const desc = String(
        checkJson?.description || 'Verification pending: bot admin permission required to verify group members.'
      );
      dbOperations.upsertVerifiedGroupMembership({
        userId: authUser.id,
        communityId: ticket.communityId,
        platform: 'telegram',
        externalChatId: ticket.externalChatId,
        externalUserId: ticketTgId,
        status: 'pending',
        verificationMethod: 'telegram_group_check',
        reason: desc
      });
      const persistPendingErr = await persistDatabaseNow(env, { scope: 'auth' });
      if (!persistPendingErr.ok) {
        return clearPendingCookie(
          NextResponse.redirect(
            `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
              persistPendingErr.error || 'Failed to persist pending Telegram membership check.'
            )}`
          )
        );
      }
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
            `Permission required in Telegram group: ${desc}`
          )}`
        )
      );
    }

    const memberStatus = String(checkJson.result.status || '');
    const isActiveInGroup =
      ['creator', 'administrator', 'member'].includes(memberStatus) ||
      (memberStatus === 'restricted' && checkJson.result.is_member !== false);

    // Consume ticket atomically now that live verification returned a deterministic membership answer
    const consumeRes = await dbOperations.consumeMembershipEntryTicket(rawToken, ticketTgId, env);
    if (!consumeRes.consumed) {
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&entry_status=${encodeURIComponent(consumeRes.reason)}&auth_error=${encodeURIComponent(
            'This group entry ticket could not be redeemed (already used or expired).'
          )}`
        )
      );
    }

    if (!isActiveInGroup) {
      const revokedStatus: 'left' | 'removed' = memberStatus === 'kicked' ? 'removed' : 'left';
      dbOperations.upsertVerifiedGroupMembership({
        userId: authUser.id,
        communityId: ticket.communityId,
        platform: 'telegram',
        externalChatId: ticket.externalChatId,
        externalUserId: ticketTgId,
        status: revokedStatus,
        verificationMethod: 'telegram_group_check',
        reason:
          revokedStatus === 'removed'
            ? 'Removed or banned from the linked Telegram group'
            : 'No longer a member of the linked Telegram group'
      });
      const persistRevoked = await persistDatabaseNow(env, { scope: 'auth' });
      if (!persistRevoked.ok) {
        return clearPendingCookie(
          NextResponse.redirect(
            `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
              persistRevoked.error || 'Failed to persist updated Telegram membership status.'
            )}`
          )
        );
      }
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&discovery=none&entry_status=${revokedStatus}&auth_error=${encodeURIComponent(
            revokedStatus === 'removed'
              ? 'Access denied: you were removed from this Telegram group.'
              : 'Access denied: you are not an active member of this Telegram group.'
          )}`
        )
      );
    }

    const mamEntryCheck = await trackMonthlyActiveMemberForCommunity({
      communityId: ticket.communityId,
      scopeKey: `telegram:${ticket.externalChatId}`,
      userId: authUser.id,
      platform: 'telegram',
      externalUserId: ticketTgId,
      explicitEnv: env
    });
    if (!mamEntryCheck.allowed) {
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&discovery=none&entry_status=capacity&auth_error=${encodeURIComponent(
            mamEntryCheck.memberMessage || MEMBER_CAPACITY_MESSAGE
          )}`
        )
      );
    }

    const upsertRes = dbOperations.upsertVerifiedGroupMembership({
      userId: authUser.id,
      communityId: ticket.communityId,
      platform: 'telegram',
      externalChatId: ticket.externalChatId,
      externalUserId: ticketTgId,
      status: 'verified',
      verificationMethod: 'telegram_group_check'
    });
    const persistVerified = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistVerified.ok) {
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
            persistVerified.error || 'Membership verified with Telegram, but failed to persist session state. Please retry.'
          )}`
        )
      );
    }

    if (upsertRes.denied) {
      return clearPendingCookie(
        NextResponse.redirect(
          `${appUrl}/?tab=member&discovery=none&entry_status=revoked&auth_error=${encodeURIComponent(
            upsertRes.membership?.revocationReason || 'Your membership in this community is suspended or removed.'
          )}`
        )
      );
    }

    return clearPendingCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&communityId=${encodeURIComponent(ticket.communityId)}&entry_status=verified&login_success=true`
      )
    );
  } catch (err: any) {
    return clearPendingCookie(
      NextResponse.redirect(
        `${appUrl}/?tab=member&discovery=none&entry_status=pending&auth_error=${encodeURIComponent(
          `Telegram Bot API check failed: ${err?.message || 'network error'}`
        )}`
      )
    );
  }
}
