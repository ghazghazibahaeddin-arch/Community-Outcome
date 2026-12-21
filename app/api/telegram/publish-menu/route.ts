// Community OS — Publish Interactive Menu to Telegram Group with Inline Keyboard
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getCommunityHubSlug, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { getVerifiedAppUrl, verifyCsrfProtection } from '@/lib/services/securityConfig';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { safeParseJsonBody } from '@/lib/services/validation';
import { buildMainMenuKeyboard } from '@/lib/services/telegramBotProcessor';

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    const parsedBody = await safeParseJsonBody<{ communityId?: string; groupId?: string; pinMessage?: boolean }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const { communityId, groupId, pinMessage = true } = parsedBody.data;

    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }
    const role = getUserRoleInCommunity(authUser.id, communityId);

    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return NextResponse.json({ success: false, error: 'Unauthorized: only community owners can publish menus' }, { status: 403 });
    }

    const db = getDatabase();
    const community = db.communities.find(c => c.id === communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const targetGroupId = (groupId?.trim() || community.telegramConfig.groupId || '').trim();
    if (!targetGroupId || !/^-?\d+$/.test(targetGroupId)) {
      return NextResponse.json({
        success: false,
        error: 'No valid numeric Telegram group is connected to this community. Connect a group first via the Connection Center.'
      }, { status: 400 });
    }

    const allowedGroupIds = new Set<string>();
    if (community.telegramConfig?.groupId) allowedGroupIds.add(String(community.telegramConfig.groupId));
    for (const g of community.connectedTelegramGroups || []) {
      if (g.groupId) allowedGroupIds.add(String(g.groupId));
    }
    for (const cc of db.communityConnections || []) {
      if (cc.communityId === communityId && cc.platform === 'telegram' && cc.externalChatId) {
        allowedGroupIds.add(String(cc.externalChatId));
      }
    }
    if (!allowedGroupIds.has(targetGroupId)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden: selected Telegram group is not connected to this community.' },
        { status: 403 }
      );
    }

    const token = (env.TELEGRAM_BOT_TOKEN || '').trim();
    if (!token) {
      return NextResponse.json({
        success: false,
        error: 'TELEGRAM_BOT_TOKEN is not configured on the server. Live Telegram menu publishing is unavailable.'
      }, { status: 503 });
    }

    const appUrl = getVerifiedAppUrl(env);
    const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
    const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');

    const safeCommunityName = String(community.name || 'Community')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    const menuText =
      `🌟 <b>${safeCommunityName} — Community OS Action Menu</b>\n\n` +
      `Welcome to our decentralized community hub! Turn group messages into verified deliverables, collaborative tasks, and portable peer recognition.\n\n` +
      `Tap any interactive button below to access features directly:`;

    const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');
    const inlineKeyboard = buildMainMenuKeyboard(community, hubLink, false, 0, {
      allowWebApp: false,
      botUsername,
      groupChatId: targetGroupId
    });

    let messageId = '';
    try {
      const sendRes = await fetch(`${tgBase}/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: targetGroupId,
          ...(community.telegramConfig.announcementsTopicId
            ? { message_thread_id: community.telegramConfig.announcementsTopicId }
            : {}),
          text: menuText,
          parse_mode: 'HTML',
          reply_markup: inlineKeyboard
        })
      });

      const sendJson = (await sendRes.json()) as any;
      if (!sendJson.ok || !sendJson.result?.message_id) {
        return NextResponse.json({
          success: false,
          error: `Telegram API Error: ${sendJson.description || 'Failed to send message to group. Ensure bot is active in the group.'}`
        }, { status: 400 });
      }

      messageId = String(sendJson.result.message_id);

      if (pinMessage) {
        try {
          await fetch(`${tgBase}/bot${token}/pinChatMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: targetGroupId,
              message_id: Number(messageId),
              disable_notification: true
            })
          });
        } catch (pinErr) {
          console.warn('[Telegram Publish Menu] Could not pin menu message:', pinErr);
        }
      }
    } catch (netErr: any) {
      return NextResponse.json({
        success: false,
        error: `Network error calling Telegram API: ${netErr.message}`
      }, { status: 502 });
    }

    dbOperations.saveMenuMessage(communityId, 'telegram', messageId, targetGroupId);
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: 'Database persistence failed' }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      messageId,
      groupId: targetGroupId,
      deliveryStatus: 'live_published',
      publishedAt: new Date().toISOString(),
      details: `Interactive action menu successfully sent to Telegram group (${targetGroupId})${pinMessage ? ' and pinned to the top of the group' : ''}.`
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
