// Community OS — Interactive Telegram Bot-Like Agent API inside the Telegram Mini App
import { NextRequest, NextResponse } from 'next/server';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { getUserCommunitiesForBot } from '@/lib/services/botDomainService';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import {
  processTelegramUpdate,
  resolveMiniAppAgentInput,
  TelegramReplyPayload
} from '@/lib/services/telegramBotProcessor';
import { safeParseJsonBody } from '@/lib/services/validation';

interface MiniAppAgentButton {
  text: string;
  callbackData?: string;
  url?: string;
}

function sanitizeSafeButtonUrl(rawUrl: unknown, isProd = false): string | undefined {
  const val = String(rawUrl || '').trim();
  if (!val) return undefined;
  if (val.startsWith('/') && !val.startsWith('//') && !val.startsWith('/\\')) return val;
  try {
    const parsed = new URL(val);
    if (
      parsed.protocol === 'https:' ||
      (!isProd && parsed.protocol === 'http:' && parsed.hostname === 'localhost')
    ) {
      return val;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeInlineKeyboard(reply: TelegramReplyPayload, isProd = false): MiniAppAgentButton[][] {
  const rawRows = reply?.reply_markup?.inline_keyboard;
  if (!Array.isArray(rawRows)) return [];

  const normalized: MiniAppAgentButton[][] = [];
  for (const row of rawRows) {
    if (!Array.isArray(row)) continue;
    const cleanRow: MiniAppAgentButton[] = [];
    for (const btn of row) {
      if (!btn || typeof btn !== 'object') continue;
      // Skip recursive "Open Mini App" buttons when already inside the Mini App Agent
      if (btn.web_app?.url && String(btn.web_app.url).includes('/miniapp')) {
        continue;
      }
      if (btn.url && /https:\/\/t\.me\/[^/]+\?startapp=/i.test(String(btn.url))) {
        continue;
      }
      const text = String(btn.text || '').trim();
      if (!text) continue;
      const callbackData = typeof btn.callback_data === 'string' && btn.callback_data.trim() ? btn.callback_data.trim() : undefined;
      const safeUrl = sanitizeSafeButtonUrl(btn.url, isProd);
      if (!callbackData && !safeUrl) continue;
      cleanRow.push({
        text,
        ...(callbackData ? { callbackData } : {}),
        ...(safeUrl ? { url: safeUrl } : {})
      });
    }
    if (cleanRow.length > 0) {
      normalized.push(cleanRow);
    }
  }
  return normalized;
}

function buildAgentResponsePayload(params: {
  reply: TelegramReplyPayload;
  actorKey: string;
  chatKey: string;
  communityId: string;
  authUserId: string;
  matchedIntent?: string;
  shouldRefreshWorkspace?: boolean;
  isProd?: boolean;
}) {
  const db = getDatabase();
  const activeState = dbOperations.getBotConversationState('telegram', params.actorKey, params.chatKey);
  const activeWizard =
    activeState && activeState.flow !== 'active_community' && activeState.step && activeState.step !== 'selected'
      ? { flow: activeState.flow, step: activeState.step }
      : null;

  const userComms = getUserCommunitiesForBot(db, params.authUserId);
  const activeComm = db.communities.find((c) => c.id === params.communityId) || userComms[0] || null;
  const communitiesSummary = userComms.map((c) => ({
    id: c.id,
    name: c.name,
    role: c.ownerId === params.authUserId ? 'owner' : getUserRoleInCommunity(params.authUserId, c.id),
    telegramConnected: Boolean(c.telegramConfig?.connected),
    telegramGroupId: c.telegramConfig?.groupId || null,
    telegramGroupTitle: c.telegramConfig?.groupTitle || null,
    discordConnected: Boolean(c.discordConfig?.connected),
    discordServerName: c.discordConfig?.serverName || null
  }));

  return {
    success: true,
    communityId: params.communityId,
    activeCommunity: activeComm
      ? {
          id: activeComm.id,
          name: activeComm.name,
          telegramConnected: Boolean(activeComm.telegramConfig?.connected),
          telegramGroupId: activeComm.telegramConfig?.groupId || null,
          telegramGroupTitle: activeComm.telegramConfig?.groupTitle || null,
          discordConnected: Boolean(activeComm.discordConfig?.connected),
          discordServerName: activeComm.discordConfig?.serverName || null,
          canBroadcastToGroup: Boolean(activeComm.telegramConfig?.connected && activeComm.telegramConfig?.groupId)
        }
      : null,
    communities: communitiesSummary,
    method: params.reply.method || 'sendMessage',
    messageId: params.reply.message_id,
    text: params.reply.text || '',
    buttons: normalizeInlineKeyboard(params.reply, Boolean(params.isProd)),
    activeWizard,
    matchedIntent: params.matchedIntent,
    shouldRefreshWorkspace: Boolean(params.shouldRefreshWorkspace)
  };
}

function isPotentiallyMutatingTurn(textOrCmd: string, callbackData?: string): boolean {
  if (callbackData) {
    const prefix = callbackData.split(':')[0];
    return ![
      'menu_home',
      'menu_requests',
      'menu_offer_help',
      'req_view',
      'menu_tasks',
      'task_detail',
      'tsk_view',
      'menu_events',
      'menu_polls',
      'menu_info',
      'menu_offers',
      'menu_mytasks',
      'menu_mycontributions',
      'menu_passport',
      'menu_notifications',
      'menu_commitments',
      'menu_connect',
      'menu_switch_comm',
      'menu_portfolio',
      'menu_trust',
      'menu_disputes',
      'menu_shield',
      'menu_knowledge',
      'contrib_review'
    ].includes(prefix);
  }
  const cmd = textOrCmd.trim().split(/\s+/)[0].toLowerCase();
  return ![
    '/start',
    '/help',
    '/hub',
    '/community',
    '/miniapp',
    '/agent',
    '/switch',
    '/requests',
    '/tasks',
    '/events',
    '/info',
    '/mytasks',
    '/mycontributions',
    '/contributions',
    '/passport',
    '/polls',
    '/offers',
    '/notifications',
    '/commitments',
    '/portfolio',
    '/trust',
    '/disputes',
    '/shield',
    '/knowledge',
    '/status'
  ].includes(cmd);
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  await ensureDatabaseHydrated(env);

  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }

  const db = getDatabase();
  const userComms = getUserCommunitiesForBot(db, authUser.id);
  const requestedCommId = req.nextUrl.searchParams.get('communityId')?.trim() || '';
  const lang = req.nextUrl.searchParams.get('lang') === 'ar' ? 'ar' : 'en';

  if (requestedCommId) {
    const targetCommExists = db.communities.some((c) => c.id === requestedCommId);
    const hasAccess =
      userComms.some((c) => c.id === requestedCommId) ||
      (authUser.platformRole === 'platform_admin' && targetCommExists) ||
      (targetCommExists && getUserRoleInCommunity(authUser.id, requestedCommId) !== 'guest');
    if (!targetCommExists || !hasAccess) {
      return NextResponse.json(
        { success: false, error: 'Access denied: you are not a member of the selected community.' },
        { status: 403 }
      );
    }
  }

  const savedPref = dbOperations.getBotConversationState('telegram', authUser.id, `pref_miniapp_${authUser.id}`);
  const prefCommId =
    savedPref?.flow === 'active_community' && savedPref.payload?.communityId
      ? String(savedPref.payload.communityId)
      : '';
  const validPrefCommId = userComms.some((c) => c.id === prefCommId) ? prefCommId : '';

  const activeCommunityId = requestedCommId || validPrefCommId || userComms[0]?.id || '';
  if (requestedCommId) {
    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: authUser.id,
      chatId: `pref_miniapp_${authUser.id}`,
      communityId: requestedCommId,
      flow: 'active_community',
      step: 'selected',
      payload: { communityId: requestedCommId },
      ttlMinutes: 60 * 24 * 30
    });
    try {
      const prefPersistRes = await persistDatabaseNow(env);
      if (!prefPersistRes.ok) {
        console.warn('[miniapp-agent] failed to persist active community preference:', prefPersistRes.error);
      }
    } catch (err) {
      console.warn('[miniapp-agent] persist active community preference threw:', err instanceof Error ? err.message : err);
    }
  }

  const actorKey = String(authUser.identities?.telegramId || `miniapp_${authUser.id}`);
  const chatKey = `miniapp_${authUser.id}`;

  const reply = await processTelegramUpdate(
    {
      message: {
        message_id: Date.now(),
        from: {
          id: actorKey,
          username: authUser.identities?.telegramUsername || undefined,
          first_name: authUser.name,
          language_code: lang
        },
        chat: {
          id: chatKey,
          type: 'private'
        },
        text: '/hub'
      }
    },
    env,
    {
      trustedMiniAppUserId: authUser.id,
      selectedCommunityId: activeCommunityId || undefined,
      suppressExternalSideEffects: true,
      isMiniApp: true
    }
  );

  return NextResponse.json(
    buildAgentResponsePayload({
      reply,
      actorKey,
      chatKey,
      communityId: activeCommunityId,
      authUserId: authUser.id,
      isProd: env.NODE_ENV === 'production'
    })
  );
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  const csrf = verifyCsrfProtection(req, env);
  if (!csrf.valid) {
    return NextResponse.json({ success: false, error: csrf.reason || 'Untrusted origin' }, { status: 403 });
  }

  await ensureDatabaseHydrated(env);
  const authUser = await getAuthenticatedUserFromRequest(req, env);
  if (!authUser) {
    return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
  }

  const parsed = await safeParseJsonBody<{
    text?: string;
    callbackData?: string;
    messageId?: number;
    communityId?: string;
    lang?: 'en' | 'ar';
  }>(req);

  if (!parsed.ok) {
    return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
  }

  const body = parsed.data || {};
  const rawText = typeof body.text === 'string' ? body.text.trim() : '';
  const callbackData = typeof body.callbackData === 'string' ? body.callbackData.trim() : '';
  const lang = body.lang === 'ar' ? 'ar' : 'en';

  if (!rawText && !callbackData) {
    return NextResponse.json(
      { success: false, error: 'Provide either a message text or callbackData action.' },
      { status: 400 }
    );
  }

  const db = getDatabase();
  const userComms = getUserCommunitiesForBot(db, authUser.id);
  const requestedCommId = typeof body.communityId === 'string' ? body.communityId.trim() : '';

  if (requestedCommId) {
    const targetCommExists = db.communities.some((c) => c.id === requestedCommId);
    const hasAccess =
      userComms.some((c) => c.id === requestedCommId) ||
      (authUser.platformRole === 'platform_admin' && targetCommExists) ||
      (targetCommExists && getUserRoleInCommunity(authUser.id, requestedCommId) !== 'guest');
    if (!targetCommExists || !hasAccess) {
      return NextResponse.json(
        { success: false, error: 'Access denied: you are not a member of the selected community.' },
        { status: 403 }
      );
    }
  }

  const savedPref = dbOperations.getBotConversationState('telegram', authUser.id, `pref_miniapp_${authUser.id}`);
  const prefCommId =
    savedPref?.flow === 'active_community' && savedPref.payload?.communityId
      ? String(savedPref.payload.communityId)
      : '';
  const validPrefCommId = userComms.some((c) => c.id === prefCommId) ? prefCommId : '';

  let effectiveCommunityId = requestedCommId || validPrefCommId || userComms[0]?.id || '';
  const actorKey = String(authUser.identities?.telegramId || `miniapp_${authUser.id}`);
  const chatKey = `miniapp_${authUser.id}`;

  let reply: TelegramReplyPayload;
  let matchedIntent: string | undefined;
  let shouldRefresh = false;

  if (callbackData) {
    if (callbackData.startsWith('switch_comm:')) {
      const targetSwitchId = callbackData.slice('switch_comm:'.length).trim();
      const canSwitch =
        userComms.some((c) => c.id === targetSwitchId) ||
        (authUser.platformRole === 'platform_admin' && db.communities.some((c) => c.id === targetSwitchId));
      if (canSwitch) {
        effectiveCommunityId = targetSwitchId;
        dbOperations.setBotConversationState({
          platform: 'telegram',
          externalUserId: authUser.id,
          chatId: `pref_miniapp_${authUser.id}`,
          communityId: targetSwitchId,
          flow: 'active_community',
          step: 'selected',
          payload: { communityId: targetSwitchId },
          ttlMinutes: 60 * 24 * 30
        });
        shouldRefresh = true;
      }
    } else if (effectiveCommunityId) {
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: authUser.id,
        chatId: `pref_miniapp_${authUser.id}`,
        communityId: effectiveCommunityId,
        flow: 'active_community',
        step: 'selected',
        payload: { communityId: effectiveCommunityId },
        ttlMinutes: 60 * 24 * 30
      });
    }
    shouldRefresh = shouldRefresh || isPotentiallyMutatingTurn('', callbackData);
    reply = await processTelegramUpdate(
      {
        callback_query: {
          id: `cb_miniapp_${Date.now()}`,
          from: {
            id: actorKey,
            username: authUser.identities?.telegramUsername || undefined,
            first_name: authUser.name,
            language_code: lang
          },
          message: {
            message_id: typeof body.messageId === 'number' ? body.messageId : Date.now(),
            chat: {
              id: chatKey,
              type: 'private'
            },
            text: lang === 'ar' ? 'تيليغرام' : 'miniapp'
          },
          data: callbackData
        }
      },
      env,
      {
        trustedMiniAppUserId: authUser.id,
        selectedCommunityId: effectiveCommunityId || undefined,
        suppressExternalSideEffects: true,
        isMiniApp: true
      }
    );
  } else {
    const resolved = resolveMiniAppAgentInput({
      rawText,
      actorKey,
      chatKey
    });
    matchedIntent = resolved.matchedIntent;
    shouldRefresh = Boolean(resolved.activeWizardFlow) || isPotentiallyMutatingTurn(resolved.effectiveText);

    reply = await processTelegramUpdate(
      {
        message: {
          message_id: Date.now(),
          from: {
            id: actorKey,
            username: authUser.identities?.telegramUsername || undefined,
            first_name: authUser.name,
            language_code: lang
          },
          chat: {
            id: chatKey,
            type: 'private'
          },
          text: resolved.effectiveText
        }
      },
      env,
      {
        trustedMiniAppUserId: authUser.id,
        selectedCommunityId: effectiveCommunityId || undefined,
        suppressExternalSideEffects: true,
        isMiniApp: true
      }
    );
  }

  const persistRes = await persistDatabaseNow(env);
  if (!persistRes.ok) {
    return NextResponse.json(
      { success: false, error: persistRes.error || 'Failed to persist bot agent action.' },
      { status: 500 }
    );
  }

  return NextResponse.json(
    buildAgentResponsePayload({
      reply,
      actorKey,
      chatKey,
      communityId: effectiveCommunityId,
      authUserId: authUser.id,
      matchedIntent,
      shouldRefreshWorkspace: shouldRefresh,
      isProd: env.NODE_ENV === 'production'
    })
  );
}
