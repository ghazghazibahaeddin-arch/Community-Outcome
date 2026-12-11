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

export interface MiniAppAgentButton {
  text: string;
  callbackData?: string;
  url?: string;
}

function sanitizeSafeButtonUrl(rawUrl: unknown): string | undefined {
  const val = String(rawUrl || '').trim();
  if (!val) return undefined;
  if (val.startsWith('/')) return val;
  try {
    const parsed = new URL(val);
    if (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && parsed.hostname === 'localhost')) {
      return val;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function normalizeInlineKeyboard(reply: TelegramReplyPayload): MiniAppAgentButton[][] {
  const rawRows = reply?.reply_markup?.inline_keyboard;
  if (!Array.isArray(rawRows)) return [];

  const normalized: MiniAppAgentButton[][] = [];
  for (const row of rawRows) {
    if (!Array.isArray(row)) continue;
    const cleanRow: MiniAppAgentButton[] = [];
    for (const btn of row) {
      if (!btn || typeof btn !== 'object') continue;
      // Skip recursive "Open Mini App" button when already inside the Mini App Agent
      if (btn.web_app?.url && String(btn.web_app.url).includes('/miniapp')) {
        continue;
      }
      const text = String(btn.text || '').trim();
      if (!text) continue;
      const callbackData = typeof btn.callback_data === 'string' && btn.callback_data.trim() ? btn.callback_data.trim() : undefined;
      const safeUrl = sanitizeSafeButtonUrl(btn.url);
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
  matchedIntent?: string;
  shouldRefreshWorkspace?: boolean;
}) {
  const activeState = dbOperations.getBotConversationState('telegram', params.actorKey, params.chatKey);
  const activeWizard =
    activeState && activeState.flow !== 'active_community' && activeState.step && activeState.step !== 'selected'
      ? { flow: activeState.flow, step: activeState.step }
      : null;

  return {
    success: true,
    communityId: params.communityId,
    method: params.reply.method || 'sendMessage',
    messageId: params.reply.message_id,
    text: params.reply.text || '',
    buttons: normalizeInlineKeyboard(params.reply),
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
      'contrib_review'
    ].includes(prefix);
  }
  const cmd = textOrCmd.trim().split(/\s+/)[0].toLowerCase();
  return !['/start', '/help', '/hub', '/community', '/requests', '/tasks', '/events', '/info', '/mytasks', '/mycontributions', '/contributions', '/passport', '/polls', '/offers', '/notifications', '/commitments', '/status'].includes(cmd);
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

  const activeCommunityId = requestedCommId || userComms[0]?.id || '';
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
      communityId: activeCommunityId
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

  let effectiveCommunityId = requestedCommId || userComms[0]?.id || '';
  const actorKey = String(authUser.identities?.telegramId || `miniapp_${authUser.id}`);
  const chatKey = `miniapp_${authUser.id}`;

  let reply: TelegramReplyPayload;
  let matchedIntent: string | undefined;
  let shouldRefresh = false;

  if (callbackData) {
    if (callbackData.startsWith('switch_comm:')) {
      const targetSwitchId = callbackData.slice('switch_comm:'.length).trim();
      const canSwitch = userComms.some((c) => c.id === targetSwitchId);
      if (canSwitch) {
        effectiveCommunityId = targetSwitchId;
      }
    }
    shouldRefresh = isPotentiallyMutatingTurn('', callbackData);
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
      matchedIntent,
      shouldRefreshWorkspace: shouldRefresh
    })
  );
}
