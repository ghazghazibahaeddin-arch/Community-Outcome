// Community OS — Official Telegram Chat Selection API (request_chat, Bot API 9.6 savePreparedKeyboardButton & pending link confirmation)
import { NextRequest, NextResponse } from 'next/server';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest } from '@/lib/services/auth';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { dispatchTelegramReply } from '@/lib/services/telegramBotProcessor';
import {
  buildTelegramBotPickerDeepLink,
  buildTelegramRequestChatKeyboard,
  createOwnedCommunityForExternalLink,
  getPendingTelegramGroupSelection,
  inspectTelegramGroupAndMembers,
  prepareTelegramChatPickerButton,
  TELEGRAM_PERMISSION_REASONS
} from '@/lib/services/telegramChatPicker';

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const db = getDatabase();
    const botUsername = String(env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').trim().replace(/^@/, '');
    const tgId = String(authUser.identities?.telegramId || '').replace(/^tg_/, '').trim();
    const pendingSelection = getPendingTelegramGroupSelection(authUser.id);

    const ownedComms = (db.communities || []).filter((c) => c.ownerId === authUser.id);
    const connectedGroups: Array<{
      communityId: string;
      communityName: string;
      groupId: string;
      groupTitle: string;
      status: string;
      botInGroup: boolean;
      botIsAdmin: boolean;
      missingPermissions: string[];
      lastChecked: string | null;
    }> = [];

    for (const c of ownedComms) {
      const seen = new Set<string>();
      const pushGroup = (gid: string, title?: string, statusOverride?: string) => {
        if (!gid || seen.has(gid)) return;
        seen.add(gid);
        const conn = (db.communityConnections || []).find(
          (cc) => cc.platform === 'telegram' && cc.externalChatId === gid && cc.communityId === c.id
        );
        const status = statusOverride || conn?.connectionStatus || c.telegramConfig?.status || 'connected_and_verified';
        connectedGroups.push({
          communityId: c.id,
          communityName: c.name,
          groupId: gid,
          groupTitle: title || conn?.externalChatTitle || c.telegramConfig?.groupTitle || c.name,
          status,
          botInGroup: conn ? conn.botInstalled !== false : c.telegramConfig?.botMembership !== false,
          botIsAdmin: conn ? conn.permissionsVerified !== false : c.telegramConfig?.botIsAdmin !== false,
          missingPermissions: Array.isArray(c.telegramConfig?.missingPermissions)
            ? c.telegramConfig!.missingPermissions!
            : conn && !conn.permissionsVerified
              ? ['can_manage_chat']
              : [],
          lastChecked: conn?.lastVerifiedAt || c.telegramConfig?.lastChecked || null
        });
      };

      if (c.telegramConfig?.groupId && c.telegramConfig?.status !== 'disconnected') {
        pushGroup(String(c.telegramConfig.groupId), c.telegramConfig.groupTitle, c.telegramConfig.status);
      }
      for (const g of c.connectedTelegramGroups || []) {
        if (g.groupId && g.status !== 'disconnected') {
          pushGroup(String(g.groupId), g.groupTitle, g.status);
        }
      }
    }

    return NextResponse.json({
      success: true,
      telegramLinked: Boolean(tgId),
      telegramId: tgId || null,
      telegramUsername: authUser.identities?.telegramUsername || null,
      botUsername,
      fallbackOwnerUrl: buildTelegramBotPickerDeepLink(botUsername, 'owner'),
      fallbackMemberUrl: buildTelegramBotPickerDeepLink(botUsername, 'member'),
      permissionReasons: TELEGRAM_PERMISSION_REASONS,
      pendingSelection,
      connectedGroups,
      ownedCommunities: ownedComms.map((c) => ({ id: c.id, name: c.name }))
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const parsed = await safeParseJsonBody<{
      mode?: 'owner' | 'member';
      action?: 'prepare' | 'send_to_dm';
      lang?: 'en' | 'ar';
    }>(req);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    }

    const mode: 'owner' | 'member' = parsed.data.mode === 'owner' ? 'owner' : 'member';
    const action: 'prepare' | 'send_to_dm' = parsed.data.action === 'send_to_dm' ? 'send_to_dm' : 'prepare';
    const isAr = parsed.data.lang === 'ar';

    const botUsername = String(env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').trim().replace(/^@/, '');
    const fallbackBotUrl = buildTelegramBotPickerDeepLink(botUsername, mode);
    const tgId = String(authUser.identities?.telegramId || '').replace(/^tg_/, '').trim();
    const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();

    if (!tgId) {
      return NextResponse.json(
        {
          success: false,
          code: 'telegram_not_linked',
          fallbackBotUrl,
          error: isAr
            ? 'اربط حساب تيليغرام الخاص بك أولاً لاستخدام منتقي المجموعات الرسمي.'
            : 'Link your personal Telegram account first to launch the official group picker.'
        },
        { status: 400 }
      );
    }

    if (action === 'prepare') {
      const prepared = await prepareTelegramChatPickerButton(token, tgId, mode, isAr, env);
      return NextResponse.json({
        success: true,
        prepared: prepared.ok,
        buttonId: prepared.buttonId || null,
        unsupportedByApi: Boolean(prepared.unsupportedByApi),
        prepareError: prepared.ok ? null : prepared.error || null,
        fallbackBotUrl: prepared.fallbackBotUrl,
        permissionReasons: TELEGRAM_PERMISSION_REASONS
      });
    }

    // action === 'send_to_dm'
    if (!token) {
      return NextResponse.json({
        success: false,
        code: 'bot_not_configured',
        fallbackBotUrl,
        error: isAr
          ? 'لم يتم ضبط TELEGRAM_BOT_TOKEN على الخادم بعد. يمكنك فتح البوت مباشرة عبر الرابط البديل.'
          : 'TELEGRAM_BOT_TOKEN is not configured on this server. Open the bot link directly once configured.'
      }, { status: 503 });
    }

    const permsText = TELEGRAM_PERMISSION_REASONS.map(
      (p) =>
        `• <b>${isAr ? p.labelAr : p.labelEn}</b>${p.required ? (isAr ? ' (مطلوب)' : ' (Required)') : ''}: ${
          isAr ? p.reasonAr : p.reasonEn
        }`
    ).join('\n');

    const sent = await dispatchTelegramReply(
      token,
      {
        method: 'sendMessage',
        chat_id: tgId,
        parse_mode: 'HTML',
        text:
          mode === 'owner'
            ? isAr
              ? `🔗 <b>ربط مجموعة تيليغرام (الاختيار الرسمي)</b>\n\nاضغط الزر بالأسفل لاختيار مجموعتك دون كتابة اسمها أو معرفها.\n\n<b>أقل الصلاحيات المطلوبة وسببها:</b>\n${permsText}`
              : `🔗 <b>Connect Telegram Group (Official Picker)</b>\n\nTap the button below to pick your group directly from Telegram — no manual Group ID needed.\n\n<b>Minimum permissions & why:</b>\n${permsText}`
            : isAr
              ? `👥 <b>اختر مجموعة تيليغرام للانضمام</b>\n\nاضغط الزر بالأسفل لاختيار مجموعة تحتوي على @${botUsername} للتحقق من عضويتك تلقائياً.`
              : `👥 <b>Choose Telegram Group to Join</b>\n\nTap the button below to pick a group where @${botUsername} is installed. We will verify your membership automatically.`,
        reply_markup: buildTelegramRequestChatKeyboard(mode, isAr)
      },
      env
    );

    if (!sent.sent) {
      return NextResponse.json({
        success: false,
        code: 'dm_blocked_or_not_started',
        fallbackBotUrl,
        error: isAr
          ? `تعذر إرسال الزر لمحادثتك الخاصة (${sent.error || 'ابدأ المحادثة مع البوت أولاً'}). اضغط "فتح البوت لاختيار المجموعة" لإطلاق الاختيار فوراً.`
          : `Could not deliver picker to your Telegram DM (${sent.error || 'start the bot chat first'}). Tap "Open Bot Picker" below.`
      });
    }

    return NextResponse.json({
      success: true,
      dmSent: true,
      messageId: sent.messageId,
      fallbackBotUrl,
      permissionReasons: TELEGRAM_PERMISSION_REASONS
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function PUT(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }

    const parsed = await safeParseJsonBody<{
      communityId?: string;
      createNew?: boolean;
      name?: string;
      description?: string;
    }>(req);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    }

    const pending = getPendingTelegramGroupSelection(authUser.id);
    if (!pending) {
      return NextResponse.json(
        { success: false, error: 'No pending Telegram group selection found. Pick your group in Telegram first.' },
        { status: 404 }
      );
    }

    const tgId = String(authUser.identities?.telegramId || '').replace(/^tg_/, '').trim();
    if (!tgId) {
      return NextResponse.json({ success: false, error: 'Telegram identity is not linked.' }, { status: 400 });
    }

    const recheck = await inspectTelegramGroupAndMembers(pending.groupChatId, tgId, 'owner', env);
    if (!recheck.ok) {
      return NextResponse.json(
        {
          success: false,
          code: recheck.failureCode,
          error: recheck.reasonEn || 'Telegram verification failed.',
          errorAr: recheck.reasonAr || recheck.reasonEn
        },
        { status: recheck.failureCode === 'not_admin' ? 403 : 400 }
      );
    }

    const verifiedTitle = recheck.chatTitle || pending.groupTitle;
    const db = getDatabase();
    let targetCommunityId = '';
    let targetCommunityName = '';

    if (parsed.data.createNew) {
      const created = createOwnedCommunityForExternalLink(
        authUser.id,
        parsed.data.name || verifiedTitle,
        parsed.data.description || `${verifiedTitle} — connected via Telegram.`
      );
      if (!created.ok) {
        return NextResponse.json(
          { success: false, error: created.error, upgradeUrl: created.upgradeUrl },
          { status: created.status }
        );
      }
      targetCommunityId = created.community.id;
      targetCommunityName = created.community.name;
    } else {
      const requestedId = String(parsed.data.communityId || '').trim();
      const target = (db.communities || []).find((c) => c.id === requestedId && c.ownerId === authUser.id);
      if (!target) {
        return NextResponse.json(
          { success: false, error: 'Selected community not found or not owned by you.' },
          { status: 403 }
        );
      }
      const ent = verifyCommunityEntitlement(target.id, 'telegram_group_connect', pending.groupChatId);
      if (!ent.allowed) {
        return NextResponse.json(
          { success: false, error: ent.reason || 'Upgrade required to connect another Telegram group.', upgradeUrl: ent.upgradeUrl },
          { status: 403 }
        );
      }
      targetCommunityId = target.id;
      targetCommunityName = target.name;
    }

    const connectRes = dbOperations.connectTelegramGroup(
      targetCommunityId,
      pending.groupChatId,
      verifiedTitle,
      authUser.id,
      { botIsAdmin: recheck.botIsAdmin, permissions: recheck.grantedPermissions }
    );
    if (!connectRes.success) {
      return NextResponse.json(
        { success: false, conflict: Boolean((connectRes as any).conflict), error: connectRes.message || 'Unable to link group.' },
        { status: (connectRes as any).conflict ? 409 : 400 }
      );
    }

    dbOperations.upsertVerifiedGroupMembership({
      userId: authUser.id,
      communityId: targetCommunityId,
      platform: 'telegram',
      externalChatId: pending.groupChatId,
      externalUserId: tgId,
      status: 'verified',
      verificationMethod: 'telegram_group_check'
    });
    dbOperations.clearBotConversationState('telegram', authUser.id, 'tg_picker', env);

    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return NextResponse.json({ success: false, error: persistRes.error || 'Failed to persist connection.' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      communityId: targetCommunityId,
      communityName: targetCommunityName,
      group: {
        id: pending.groupChatId,
        title: verifiedTitle,
        botInGroup: true,
        botIsAdmin: recheck.botIsAdmin,
        permissions: recheck.grantedPermissions,
        missingPermissions: recheck.missingPermissions
      }
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }
    await ensureDatabaseHydrated(env, { scope: 'auth' });
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required.' }, { status: 401 });
    }
    dbOperations.clearBotConversationState('telegram', authUser.id, 'tg_picker', env);
    const persistRes = await persistDatabaseNow(env, { scope: 'auth' });
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Failed to persist Telegram chat picker state.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
