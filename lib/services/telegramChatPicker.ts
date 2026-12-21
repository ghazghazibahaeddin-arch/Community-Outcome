// Community OS — Official Telegram Bot API Chat Selection (request_chat / chat_shared / Bot API 9.6 savePreparedKeyboardButton)
import { CloudflareEnv, getRuntimeEnv } from '@/lib/env';
import { dbOperations, getDatabase } from '@/lib/db/store';
import { verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { Community } from '@/lib/types';

export const TG_REQ_OWNER_CONNECT_GROUP = 1001;
export const TG_REQ_MEMBER_JOIN_GROUP = 1002;

export const TG_PICKER_FLOW_OWNER_PENDING = 'tg_connect_group_pending';

export interface TelegramPermissionReason {
  key: string;
  required: boolean;
  labelEn: string;
  labelAr: string;
  reasonEn: string;
  reasonAr: string;
}

export const TELEGRAM_PERMISSION_REASONS: TelegramPermissionReason[] = [
  {
    key: 'can_manage_chat',
    required: true,
    labelEn: 'Manage Chat (Minimum Admin)',
    labelAr: 'إدارة المحادثة (الحد الأدنى للمشرف)',
    reasonEn: 'Lets the bot verify member status (getChatMember) and receive group connection events without giving full control.',
    reasonAr: 'يتيح للبوت التحقق من عضوية الأعضاء واستقبال تحديثات الربط دون منحه صلاحيات مفرطة.'
  },
  {
    key: 'can_pin_messages',
    required: false,
    labelEn: 'Pin Messages (Optional)',
    labelAr: 'تثبيت الرسائل (اختياري)',
    reasonEn: 'Lets the bot pin the interactive Community Action Hub menu inside your group.',
    reasonAr: 'يتيح للبوت تثبيت قائمة مركز المجتمع التفاعلية داخل المجموعة.'
  },
  {
    key: 'can_delete_messages',
    required: false,
    labelEn: 'Delete Messages (Optional)',
    labelAr: 'حذف الرسائل (اختياري)',
    reasonEn: 'Optional hygiene for clearing expired command menus or enforcing moderation shield rules.',
    reasonAr: 'اختياري لتنظيف القوائم المنتهية أو تطبيق قواعد الحماية والإشراف.'
  }
];

export type TelegramPickerFailureCode =
  | 'bot_not_added'
  | 'not_admin'
  | 'bot_permissions_missing'
  | 'not_member'
  | 'api_unreachable'
  | 'missing_token'
  | 'group_not_connected'
  | null;

export interface TelegramChatInspectionResult {
  ok: boolean;
  chatId: string;
  chatTitle?: string;
  chatType?: string;
  userStatus?: string;
  userIsMember: boolean;
  userIsAdmin: boolean;
  botStatus?: string;
  botInGroup: boolean;
  botIsAdmin: boolean;
  grantedPermissions: string[];
  missingPermissions: string[];
  failureCode: TelegramPickerFailureCode;
  reasonEn?: string;
  reasonAr?: string;
  checkedAt: string;
}

export function buildTelegramRequestChatObject(mode: 'owner' | 'member') {
  if (mode === 'owner') {
    return {
      request_id: TG_REQ_OWNER_CONNECT_GROUP,
      chat_is_channel: false,
      request_title: true,
      request_username: true,
      user_administrator_rights: {
        can_manage_chat: true
      },
      bot_administrator_rights: {
        can_manage_chat: true
      }
    };
  }
  return {
    request_id: TG_REQ_MEMBER_JOIN_GROUP,
    chat_is_channel: false,
    bot_is_member: true,
    request_title: true,
    request_username: true
  };
}

export function buildTelegramRequestChatKeyboard(mode: 'owner' | 'member', isAr: boolean) {
  const buttonText =
    mode === 'owner'
      ? isAr
        ? '🔗 اختر مجموعة تيليغرام لربطها'
        : '🔗 Choose Telegram Group to Connect'
      : isAr
        ? '👥 اختر مجموعة تيليغرام للانضمام'
        : '👥 Choose Telegram Group to Join';

  const cancelText = isAr ? 'إلغاء' : 'Cancel';

  return {
    keyboard: [
      [
        {
          text: buttonText,
          request_chat: buildTelegramRequestChatObject(mode)
        }
      ],
      [{ text: cancelText }]
    ],
    resize_keyboard: true,
    one_time_keyboard: true,
    input_field_placeholder: isAr ? 'اختر المجموعة من الزر أعلاه' : 'Tap the button above to pick a group'
  };
}

export function buildTelegramBotPickerDeepLink(botUsername: string, mode: 'owner' | 'member'): string {
  const cleanBot = String(botUsername || 'CommunityOutcomeBot').trim().replace(/^@/, '');
  const startParam = mode === 'owner' ? 'pick_owner_group' : 'pick_group';
  return `https://t.me/${cleanBot}?start=${startParam}`;
}

export async function prepareTelegramChatPickerButton(
  token: string,
  telegramUserId: string,
  mode: 'owner' | 'member',
  isAr: boolean,
  explicitEnv?: CloudflareEnv
): Promise<{
  ok: boolean;
  buttonId?: string;
  fallbackBotUrl: string;
  unsupportedByApi?: boolean;
  error?: string;
}> {
  const env = getRuntimeEnv(explicitEnv);
  const botUsername = String(env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').trim().replace(/^@/, '');
  const fallbackBotUrl = buildTelegramBotPickerDeepLink(botUsername, mode);
  const cleanToken = token.trim();
  const numericUserId = Number(String(telegramUserId || '').replace(/^tg_/, '').trim());

  if (!cleanToken) {
    return {
      ok: false,
      fallbackBotUrl,
      error: 'TELEGRAM_BOT_TOKEN is not configured.'
    };
  }
  if (!Number.isFinite(numericUserId) || numericUserId <= 0) {
    return {
      ok: false,
      fallbackBotUrl,
      error: 'Valid numeric Telegram user ID is required.'
    };
  }

  const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
  const text =
    mode === 'owner'
      ? isAr
        ? 'اختر مجموعة تيليغرام لربطها'
        : 'Choose Telegram Group to Connect'
      : isAr
        ? 'اختر مجموعة تيليغرام للانضمام'
        : 'Choose Telegram Group to Join';

  try {
    const res = await fetch(`${tgBase}/bot${cleanToken}/savePreparedKeyboardButton`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_id: numericUserId,
        button: {
          text,
          request_chat: buildTelegramRequestChatObject(mode)
        }
      }),
      signal: AbortSignal.timeout(4000)
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      result?: { id?: string };
      description?: string;
      error_code?: number;
    } | null;

    if (res.ok && json?.ok && json.result?.id) {
      return {
        ok: true,
        buttonId: String(json.result.id),
        fallbackBotUrl
      };
    }

    const desc = String(json?.description || `HTTP ${res.status}`);
    const unsupportedByApi =
      res.status === 404 || /method not found|unknown method/i.test(desc);
    return {
      ok: false,
      fallbackBotUrl,
      unsupportedByApi,
      error: desc
    };
  } catch (err: unknown) {
    return {
      ok: false,
      fallbackBotUrl,
      error: err instanceof Error ? err.message : 'Telegram API unreachable'
    };
  }
}

export async function inspectTelegramGroupAndMembers(
  chatId: string,
  actorTelegramUserId: string,
  mode: 'owner' | 'member',
  explicitEnv?: CloudflareEnv
): Promise<TelegramChatInspectionResult> {
  const env = getRuntimeEnv(explicitEnv);
  const token = String(env.TELEGRAM_BOT_TOKEN || '').trim();
  const tgBase = String(env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
  const cleanChatId = String(chatId || '').trim();
  const cleanActorId = String(actorTelegramUserId || '').replace(/^tg_/, '').trim();
  const checkedAt = new Date().toISOString();

  if (!token) {
    return {
      ok: false,
      chatId: cleanChatId,
      userIsMember: false,
      userIsAdmin: false,
      botInGroup: false,
      botIsAdmin: false,
      grantedPermissions: [],
      missingPermissions: ['can_manage_chat'],
      failureCode: 'missing_token',
      reasonEn: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
      reasonAr: 'متغير TELEGRAM_BOT_TOKEN غير مهيأ على الخادم.',
      checkedAt
    };
  }

  try {
    // 1. Resolve bot ID (from token prefix or getMe fallback)
    let botUserId = token.split(':')[0] || '';
    if (!/^\d+$/.test(botUserId)) {
      const meRes = await fetch(`${tgBase}/bot${token}/getMe`, { signal: AbortSignal.timeout(3500) });
      const meJson = (await meRes.json().catch(() => null)) as { ok?: boolean; result?: { id?: number } } | null;
      if (meRes.ok && meJson?.ok && meJson.result?.id) {
        botUserId = String(meJson.result.id);
      }
    }

    // 2. Fetch chat info + actor membership + bot membership in parallel
    const [chatRes, actorRes, botRes] = await Promise.all([
      fetch(`${tgBase}/bot${token}/getChat?chat_id=${encodeURIComponent(cleanChatId)}`, {
        signal: AbortSignal.timeout(4000)
      }),
      cleanActorId
        ? fetch(
            `${tgBase}/bot${token}/getChatMember?chat_id=${encodeURIComponent(cleanChatId)}&user_id=${encodeURIComponent(cleanActorId)}`,
            { signal: AbortSignal.timeout(4000) }
          )
        : Promise.resolve(null),
      botUserId
        ? fetch(
            `${tgBase}/bot${token}/getChatMember?chat_id=${encodeURIComponent(cleanChatId)}&user_id=${encodeURIComponent(botUserId)}`,
            { signal: AbortSignal.timeout(4000) }
          )
        : Promise.resolve(null)
    ]);

    const chatJson = (await chatRes.json().catch(() => null)) as {
      ok?: boolean;
      result?: { id?: number | string; title?: string; type?: string };
      description?: string;
    } | null;

    if (!chatRes.ok || !chatJson?.ok) {
      const desc = String(chatJson?.description || `HTTP ${chatRes.status}`);
      return {
        ok: false,
        chatId: cleanChatId,
        userIsMember: false,
        userIsAdmin: false,
        botInGroup: false,
        botIsAdmin: false,
        grantedPermissions: [],
        missingPermissions: ['bot_membership', 'can_manage_chat'],
        failureCode: 'bot_not_added',
        reasonEn: `The bot does not have access to this Telegram group yet (${desc}). Add the bot to the group and try again.`,
        reasonAr: `البوت ليس مضافاً إلى مجموعة تيليغرام هذه أو لا يملك صلاحية الوصول إليها (${desc}). أضف البوت إلى المجموعة ثم أعد المحاولة.`,
        checkedAt
      };
    }

    const botJson = botRes
      ? ((await botRes.json().catch(() => null)) as {
          ok?: boolean;
          result?: {
            status?: string;
            can_manage_chat?: boolean;
            can_pin_messages?: boolean;
            can_delete_messages?: boolean;
          };
        } | null)
      : null;

    const botStatus = String(botJson?.result?.status || '');
    const botInGroup = Boolean(
      botRes?.ok &&
        botJson?.ok &&
        ['creator', 'administrator', 'member', 'restricted'].includes(botStatus)
    );
    const botIsAdmin = botStatus === 'creator' || botStatus === 'administrator';
    const grantedPermissions: string[] = [];
    const missingPermissions: string[] = [];
    if (botIsAdmin) {
      const b = botJson?.result || {};
      if (botStatus === 'creator' || b.can_manage_chat !== false) grantedPermissions.push('can_manage_chat');
      else missingPermissions.push('can_manage_chat');
      if (botStatus === 'creator' || b.can_pin_messages) grantedPermissions.push('can_pin_messages');
      if (botStatus === 'creator' || b.can_delete_messages) grantedPermissions.push('can_delete_messages');
    } else if (botInGroup) {
      missingPermissions.push('can_manage_chat');
    } else {
      missingPermissions.push('bot_membership', 'can_manage_chat');
    }

    const actorJson = actorRes
      ? ((await actorRes.json().catch(() => null)) as {
          ok?: boolean;
          result?: { status?: string; is_member?: boolean };
          description?: string;
        } | null)
      : null;
    const userStatus = String(actorJson?.result?.status || '');
    const userIsMember = Boolean(
      actorRes?.ok &&
        actorJson?.ok &&
        ['creator', 'administrator', 'member', 'restricted'].includes(userStatus) &&
        actorJson?.result?.is_member !== false
    );
    const userIsAdmin = userStatus === 'creator' || userStatus === 'administrator';

    const chatTitle = chatJson.result?.title ? String(chatJson.result.title) : undefined;
    const chatType = chatJson.result?.type ? String(chatJson.result.type) : undefined;

    if (!botInGroup) {
      return {
        ok: false,
        chatId: cleanChatId,
        chatTitle,
        chatType,
        userStatus,
        userIsMember,
        userIsAdmin,
        botStatus,
        botInGroup: false,
        botIsAdmin: false,
        grantedPermissions,
        missingPermissions,
        failureCode: 'bot_not_added',
        reasonEn: 'The bot was removed or is not yet added to this group. Add the bot to the group and try again.',
        reasonAr: 'البوت غير موجود في المجموعة أو تمت إزالته. أضف البوت إلى المجموعة ثم أعد المحاولة.',
        checkedAt
      };
    }

    if (mode === 'owner') {
      if (!userIsAdmin) {
        return {
          ok: false,
          chatId: cleanChatId,
          chatTitle,
          chatType,
          userStatus,
          userIsMember,
          userIsAdmin: false,
          botStatus,
          botInGroup: true,
          botIsAdmin,
          grantedPermissions,
          missingPermissions,
          failureCode: 'not_admin',
          reasonEn: 'Only a group owner or authorized administrator can connect this Telegram group.',
          reasonAr: 'فقط مالك المجموعة أو مشرف مخوّل يمكنه ربط مجموعة تيليغرام هذه.',
          checkedAt
        };
      }
      if (!botIsAdmin || missingPermissions.includes('can_manage_chat')) {
        return {
          ok: false,
          chatId: cleanChatId,
          chatTitle,
          chatType,
          userStatus,
          userIsMember,
          userIsAdmin: true,
          botStatus,
          botInGroup: true,
          botIsAdmin,
          grantedPermissions,
          missingPermissions,
          failureCode: 'bot_permissions_missing',
          reasonEn:
            'The bot is in the group, but needs Administrator permission with "Manage Chat" so it can verify members and sync updates.',
          reasonAr:
            'البوت موجود داخل المجموعة، لكنه يحتاج صلاحية مشرف مع "إدارة المحادثة" ليتمكن من التحقق من الأعضاء ومزامنة التحديثات.',
          checkedAt
        };
      }
    } else if (!userIsMember) {
      return {
        ok: false,
        chatId: cleanChatId,
        chatTitle,
        chatType,
        userStatus,
        userIsMember: false,
        userIsAdmin: false,
        botStatus,
        botInGroup: true,
        botIsAdmin,
        grantedPermissions,
        missingPermissions,
        failureCode: 'not_member',
        reasonEn: 'Live Telegram check confirms you are not currently a member of this group. Join the group and retry.',
        reasonAr: 'أظهر التحقق الفوري من تيليغرام أنك لست عضواً حالياً في هذه المجموعة. انضم إليها ثم أعد المحاولة.',
        checkedAt
      };
    }

    return {
      ok: true,
      chatId: cleanChatId,
      chatTitle,
      chatType,
      userStatus,
      userIsMember,
      userIsAdmin,
      botStatus,
      botInGroup: true,
      botIsAdmin,
      grantedPermissions,
      missingPermissions,
      failureCode: null,
      checkedAt
    };
  } catch (err: unknown) {
    return {
      ok: false,
      chatId: cleanChatId,
      userIsMember: false,
      userIsAdmin: false,
      botInGroup: false,
      botIsAdmin: false,
      grantedPermissions: [],
      missingPermissions: ['can_manage_chat'],
      failureCode: 'api_unreachable',
      reasonEn: `Could not reach Telegram Bot API: ${err instanceof Error ? err.message : 'network error'}`,
      reasonAr: `تعذر الاتصال بواجهة Telegram Bot API: ${err instanceof Error ? err.message : 'خطأ في الشبكة'}`,
      checkedAt
    };
  }
}

export function createOwnedCommunityForExternalLink(
  ownerId: string,
  name: string,
  description?: string
): { ok: true; community: Community } | { ok: false; error: string; status: number; upgradeUrl?: string } {
  const db = getDatabase();
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { ok: false, error: 'Community name is required.', status: 400 };
  }

  const existingOwned = (db.communities || []).filter((c) => c.ownerId === ownerId);
  if (existingOwned.length >= 1) {
    const capCheck = verifyCommunityEntitlement(existingOwned[0].id, 'create_community');
    if (!capCheck.allowed) {
      return {
        ok: false,
        error: capCheck.reason || 'Community limit reached for your current plan.',
        status: 403,
        upgradeUrl: capCheck.upgradeUrl
      };
    }
  }

  const baseSlug = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `comm-${Date.now()}`;
  const slugExists = (db.communities || []).some((c) => c.slug === baseSlug);
  const slug = slugExists ? `${baseSlug}-${Date.now().toString(36).slice(-4)}` : baseSlug;

  const community = dbOperations.createCommunity({
    name: cleanName,
    slug,
    description: description?.trim() || `${cleanName} connected via Community OS.`,
    category: 'General',
    avatar: `https://picsum.photos/seed/${encodeURIComponent(slug)}/200/200`,
    coverImage:
      'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
    ownerId,
    rules: ['Be respectful and transparent', 'Deliver on verified commitments'],
    discordConfig: { connected: false, status: 'not_configured' },
    telegramConfig: { connected: false, status: 'not_configured' },
    contributionCategories: [
      {
        id: 'cat_core',
        name: 'Core Deliverables',
        nameAr: 'المخرجات الأساسية',
        description: 'Major project milestones and deliverables',
        requiresReview: true
      },
      {
        id: 'cat_review',
        name: 'Quality & Audit',
        nameAr: 'الجودة والتدقيق',
        description: 'Peer reviews and test verifications',
        requiresReview: true
      }
    ]
  });

  return { ok: true, community };
}

export function getPendingTelegramGroupSelection(userId: string) {
  const db = getDatabase();
  const state = (db.botConversationStates || []).find(
    (s) =>
      s.platform === 'telegram' &&
      s.externalUserId === userId &&
      s.flow === TG_PICKER_FLOW_OWNER_PENDING
  );
  if (!state) return null;
  if (state.expiresAt && new Date(state.expiresAt).getTime() < Date.now()) return null;
  const p = state.payload || {};
  if (!p.groupChatId) return null;
  return {
    groupChatId: String(p.groupChatId),
    groupTitle: String(p.groupTitle || `Telegram Group (${p.groupChatId})`),
    botIsAdmin: Boolean(p.botIsAdmin),
    permissions: Array.isArray(p.permissions) ? (p.permissions as string[]) : [],
    missingPermissions: Array.isArray(p.missingPermissions) ? (p.missingPermissions as string[]) : [],
    selectedAt: state.updatedAt,
    existingCommunityId: p.existingCommunityId ? String(p.existingCommunityId) : null
  };
}
