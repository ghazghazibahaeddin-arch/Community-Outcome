// Community OS — Authoritative Telegram Bot Command, Wizard, & Callback Processor
// Synchronizes all Telegram updates (messages, edited_messages, channel_posts, callback_queries, my_chat_member)
// through the shared botDomainService & persists multi-step wizards to botConversationStates.

import { CloudflareEnv, getRuntimeEnv } from '@/lib/env';
import { dbOperations, ensureDatabaseHydrated, getCommunityHubSlug, getDatabase, isMembershipActive } from '@/lib/db/store';
import { getUserRoleInCommunity } from '@/lib/services/auth';
import { getVerifiedAppUrl } from '@/lib/services/securityConfig';
import { COMPANY_SUPPORT_EMAIL } from '@/lib/constants/legal';
import {
  bookBotExpertAppointment,
  claimBotTask,
  confirmBotTrustAttestation,
  createBotEvent,
  createBotPortfolioItem,
  createBotTrustAttestation,
  decideBotOffer,
  fileBotDispute,
  findCommunityForExternalChat,
  getUserCommunitiesForBot,
  isBotServiceEnabled,
  listBotCommunityExperts,
  listBotPortfolioItems,
  moderateBotMember,
  publishBotKnowledgeArticle,
  resolveBotDispute,
  resolveCommunityAccessForBot,
  resolveLinkedBotUser,
  reviewBotContribution,
  searchBotKnowledge,
  sendTelegramDirectMessage,
  submitBotContribution,
  submitBotHelpRequest,
  submitBotOfferForRequest,
  toggleBotEventRsvp,
  toggleBotPortfolioVisibility,
  upsertBotExpertProfile,
  volunteerBotTask
} from '@/lib/services/botDomainService';
import { Community, KudosCategory, KudosLinkedEntityType, NeedSignalRequest, User } from '@/lib/types';
import { validateEvidenceUrl } from '@/lib/services/validation';
import {
  isExternalConnectionPausedForCommunity,
  MEMBER_CAPACITY_MESSAGE,
  trackMonthlyActiveMemberForCommunity,
  trackReferralEvent,
  verifyCommunityEntitlement
} from '@/lib/services/subscriptionService';
import {
  buildPublicAchievementData,
  buildPublicChallengeSummary,
  buildPublicCommunitySummary,
  buildPublicWeeklyRecapData,
  isCommunityPubliclyDiscoverable,
  isPassportPubliclyVisible
} from '@/lib/services/publicDiscoveryService';
import {
  buildCommunityExperienceState,
  completeDailyQuest,
  giveMemberKudos,
  joinCommunityChallenge,
  performDailyCheckIn,
  requestOrRefreshMeetMatch,
  respondMeetMatch,
  submitQotdAnswer
} from '@/lib/services/experienceService';
import {
  buildTelegramRequestChatKeyboard,
  createOwnedCommunityForExternalLink,
  getPendingTelegramGroupSelection,
  inspectTelegramGroupAndMembers,
  TELEGRAM_PERMISSION_REASONS,
  TG_PICKER_FLOW_OWNER_PENDING,
  TG_REQ_MEMBER_JOIN_GROUP,
  TG_REQ_OWNER_CONNECT_GROUP
} from '@/lib/services/telegramChatPicker';

export const TELEGRAM_MEMBER_COMMANDS = [
  { command: 'start', description: 'Open Community OS hub menu' },
  { command: 'help', description: 'View available commands & usage' },
  { command: 'hub', description: 'Open linked community action hub' },
  { command: 'community', description: 'Community overview & public link' },
  { command: 'profile', description: 'Your passport, skills & proof links' },
  { command: 'miniapp', description: 'Launch interactive group Mini App agent' },
  { command: 'agent', description: 'Open Mini App bot agent for this group' },
  { command: 'switch', description: 'Switch active server or Telegram group' },
  { command: 'request', description: 'Create a help request wizard' },
  { command: 'requests', description: 'Browse & offer help on requests' },
  { command: 'offer', description: 'Browse & respond to help offers' },
  { command: 'offers', description: 'Review & respond to assistance offers' },
  { command: 'contribute', description: 'Submit deliverable evidence wizard' },
  { command: 'tasks', description: 'Browse & claim open tasks' },
  { command: 'mytasks', description: 'Private view of your assigned tasks' },
  { command: 'mycontributions', description: 'Private view of your contributions' },
  { command: 'commitments', description: 'View & confirm your PromiseGraph commitments' },
  { command: 'passport', description: 'Private view of your Member Passport' },
  { command: 'portfolio', description: 'View & manage Outcome Portfolio' },
  { command: 'challenges', description: 'View active community challenges' },
  { command: 'impact', description: 'Your verified impact, badges & recap' },
  { command: 'settings', description: 'Privacy & notification preferences' },
  { command: 'trust', description: 'Mutual attestations & TrustGraph' },
  { command: 'knowledge', description: 'Search or publish knowledge guides' },
  { command: 'experts', description: 'Browse experts & book 1:1 office hours' },
  { command: 'polls', description: 'Vote & inspect community polls' },
  { command: 'events', description: 'View upcoming events & toggle RSVP' },
  { command: 'discover', description: 'Discover & Play: check-in, quests, QOTD & kudos' },
  { command: 'checkin', description: 'Record optional daily check-in & streak' },
  { command: 'qotd', description: 'View or answer Question of the Day' },
  { command: 'kudos', description: 'Send peer Kudos linked to real community work' },
  { command: 'leaderboard', description: 'Weekly verified impact leaderboard' },
  { command: 'notifications', description: 'Private view of unread notifications' },
  { command: 'info', description: 'Community rules, stats & overview' },
  { command: 'connect', description: 'Link account (/connect OS-XXXX) or group' },
  { command: 'cancel', description: 'Cancel active wizard' }
];

export const TELEGRAM_ADMIN_COMMANDS = [
  ...TELEGRAM_MEMBER_COMMANDS,
  { command: 'setup', description: '[Admin] Integration mode & permission health' },
  { command: 'announce', description: '[Admin] Publish community announcement' },
  { command: 'stats', description: '[Admin] Workspace KPIs & verified totals' },
  { command: 'review', description: '[Admin] Review pending contribution evidence' },
  { command: 'admin', description: '[Admin] Open owner/admin control menu' },
  { command: 'poll', description: '[Admin] Launch a community decision poll' },
  { command: 'event_create', description: '[Admin] Schedule a new community event' },
  { command: 'shield', description: '[Admin] Community Shield moderation controls' },
  { command: 'disputes', description: '[Admin] File, review & resolve disputes' },
  { command: 'status', description: '[Admin] Check bot, webhook & sync status' }
];

// Backward-compatible export pointing to member-safe commands
export const TELEGRAM_BOT_COMMANDS = TELEGRAM_MEMBER_COMMANDS;

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface TelegramReplyPayload {
  ok?: boolean;
  duplicate?: boolean;
  ignored?: boolean;
  method?: 'sendMessage' | 'editMessageText' | 'answerInlineQuery';
  chat_id?: number | string;
  message_id?: number;
  message_thread_id?: number;
  text?: string;
  parse_mode?: 'HTML';
  reply_markup?: Record<string, any>;
  inline_query_id?: string;
  results?: Record<string, any>[];
  cache_time?: number;
  is_personal?: boolean;
}

export interface TelegramProcessOptions {
  /** Trusted verified user ID injected ONLY by authenticated server routes (e.g. /api/telegram/miniapp-agent). Never set from unauthenticated webhooks. */
  trustedMiniAppUserId?: string;
  /** Pin private DM / Mini App agent execution to a specific authorized community ID. */
  selectedCommunityId?: string;
  /** Skip outbound Telegram Bot API HTTP side effects (e.g. answerCallbackQuery / live getChatMember probes) when executing inside Mini App UI. */
  suppressExternalSideEffects?: boolean;
  /** Treat interaction as conversational Mini App Bot Agent chat. */
  isMiniApp?: boolean;
}

function detectIsArabic(rawText?: string, languageCode?: string): boolean {
  if (rawText && /[\u0600-\u06FF]/.test(rawText)) return true;
  if (rawText && /\bar\b/i.test(rawText)) return true;
  return Boolean(languageCode && languageCode.toLowerCase().startsWith('ar'));
}

function shortLabel(text: string, maxLen = 28): string {
  const clean = String(text || '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function safeCallbackData(raw: string): string {
  const enc = new TextEncoder();
  if (enc.encode(raw).length <= 64) return raw;
  let out = raw;
  while (enc.encode(out).length > 64 && out.length > 0) {
    out = out.slice(0, -1);
  }
  return out;
}

function clampTelegramText(text: string, maxLen = 4000): string {
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 24)}\n\n…(truncated)`;
}

function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:b|strong|i|em|code|pre|u|s|a)(?:\s+[^>]*)?>/gi, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&rarr;/g, '->')
    .replace(/&larr;/g, '<-')
    .replace(/&quot;/g, '"');
}

export async function syncTelegramBotCommands(
  token: string,
  explicitEnv?: CloudflareEnv,
  appUrlOverride?: string
): Promise<{ ok: boolean; count?: number; menuButtonOk?: boolean; description?: string }> {
  const cleanToken = token.trim();
  if (!cleanToken) return { ok: false, description: 'TELEGRAM_BOT_TOKEN missing' };
  const runtimeEnv = getRuntimeEnv(explicitEnv);
  const tgBase = (runtimeEnv.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
  const scopeConfigs: Array<{ scope: { type: string }; commands: typeof TELEGRAM_MEMBER_COMMANDS }> = [
    { scope: { type: 'default' }, commands: TELEGRAM_MEMBER_COMMANDS },
    { scope: { type: 'all_private_chats' }, commands: TELEGRAM_MEMBER_COMMANDS },
    { scope: { type: 'all_group_chats' }, commands: TELEGRAM_MEMBER_COMMANDS },
    { scope: { type: 'all_chat_administrators' }, commands: TELEGRAM_ADMIN_COMMANDS }
  ];

  let lastOk = true;
  let lastDesc: string | undefined;

  for (const entry of scopeConfigs) {
    try {
      const res = await fetch(`${tgBase}/bot${cleanToken}/setMyCommands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ commands: entry.commands, scope: entry.scope })
      });
      const data = (await res.json()) as any;
      if (!data.ok) {
        lastOk = false;
        lastDesc = data.description;
      }
    } catch (err: any) {
      lastOk = false;
      lastDesc = err?.message || 'Network error calling setMyCommands';
    }
  }

  let menuButtonOk = false;
  const candidateAppUrl = (appUrlOverride || runtimeEnv.APP_URL || '').trim().replace(/\/$/, '');
  if (candidateAppUrl.startsWith('https://')) {
    try {
      const menuRes = await fetch(`${tgBase}/bot${cleanToken}/setChatMenuButton`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          menu_button: {
            type: 'web_app',
            text: 'Community OS',
            web_app: { url: `${candidateAppUrl}/miniapp` }
          }
        })
      });
      const menuJson = (await menuRes.json().catch(() => ({}))) as any;
      menuButtonOk = Boolean(menuJson.ok);
      if (!menuJson.ok && !lastDesc) {
        lastDesc = menuJson.description || 'setChatMenuButton rejected by Telegram';
      }
    } catch (err: any) {
      if (!lastDesc) lastDesc = err?.message || 'Network error calling setChatMenuButton';
    }
  }

  return {
    ok: lastOk,
    count: TELEGRAM_ADMIN_COMMANDS.length,
    menuButtonOk,
    description: lastDesc
  };
}

export async function dispatchTelegramReply(
  token: string,
  reply: TelegramReplyPayload,
  explicitEnv?: CloudflareEnv
): Promise<{ sent: boolean; messageId?: number; error?: string }> {
  const cleanToken = token.trim();
  const tgBase = (getRuntimeEnv(explicitEnv).TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');

  if (cleanToken && reply.method === 'answerInlineQuery' && reply.inline_query_id) {
    try {
      const res = await fetch(`${tgBase}/bot${cleanToken}/answerInlineQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          inline_query_id: reply.inline_query_id,
          results: reply.results || [],
          cache_time: typeof reply.cache_time === 'number' ? reply.cache_time : 15,
          is_personal: Boolean(reply.is_personal)
        })
      });
      const json = (await res.json().catch(() => ({}))) as any;
      return { sent: Boolean(json?.ok), error: json?.ok ? undefined : json?.description || `HTTP ${res.status}` };
    } catch (err: any) {
      return { sent: false, error: err?.message || 'inline_dispatch_failed' };
    }
  }

  if (
    !cleanToken ||
    (reply.method !== 'sendMessage' && reply.method !== 'editMessageText') ||
    reply.chat_id === undefined ||
    reply.chat_id === null ||
    !reply.text
  ) {
    return { sent: false };
  }
  const safeText = clampTelegramText(reply.text);
  const method = reply.method === 'editMessageText' && reply.message_id ? 'editMessageText' : 'sendMessage';

  const requestBody: Record<string, any> = {
    chat_id: reply.chat_id,
    text: safeText,
    parse_mode: reply.parse_mode || 'HTML',
    disable_web_page_preview: true,
    ...(method === 'sendMessage' && reply.message_thread_id ? { message_thread_id: reply.message_thread_id } : {}),
    ...(method === 'editMessageText' ? { message_id: reply.message_id } : {}),
    ...(reply.reply_markup ? { reply_markup: reply.reply_markup } : {})
  };

  try {
    const res = await fetch(`${tgBase}/bot${cleanToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody)
    });
    const json = (await res.json()) as any;
    if (json.ok) {
      return { sent: true, messageId: json.result?.message_id || reply.message_id };
    }

    const errDesc = String(json.description || '');
    if (method === 'editMessageText' && errDesc.includes('message is not modified')) {
      return { sent: true, messageId: reply.message_id };
    }

    // Fallback to sendMessage if edit fails because message is too old or uneditable
    if (method === 'editMessageText') {
      return dispatchTelegramReply(cleanToken, { ...reply, method: 'sendMessage', message_id: undefined }, explicitEnv);
    }

    if (
      errDesc.includes('parse entities') ||
      errDesc.includes('WEBPAGE_URL_INVALID') ||
      errDesc.includes('Wrong HTTP URL') ||
      errDesc.includes('inline keyboard')
    ) {
      const plainText = clampTelegramText(stripHtmlToPlainText(safeText));
      const fallbackRes = await fetch(`${tgBase}/bot${cleanToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: reply.chat_id,
          text: plainText
        })
      });
      const fallbackJson = (await fallbackRes.json()) as any;
      if (fallbackJson.ok) {
        return { sent: true, messageId: fallbackJson.result?.message_id };
      }
      return { sent: false, error: fallbackJson.description || errDesc };
    }

    return { sent: false, error: errDesc || 'Telegram API rejected request' };
  } catch (err: any) {
    return { sent: false, error: err?.message || 'Failed to send Telegram reply' };
  }
}

async function answerCallback(
  token: string | undefined,
  callbackId: string | undefined,
  text: string,
  showAlert = false,
  explicitEnv?: CloudflareEnv
) {
  const cleanToken = (token || '').trim();
  if (!cleanToken || !callbackId) return;
  const tgBase = (getRuntimeEnv(explicitEnv).TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
  try {
    await fetch(`${tgBase}/bot${cleanToken}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callback_query_id: callbackId,
        text: text.slice(0, 190),
        show_alert: showAlert
      })
    });
  } catch (err) {
    console.warn('[Telegram] Failed to acknowledge callback_query:', err);
  }
}

export function encodeMiniAppStartParam(communityId: string, groupChatId?: string | number): string {
  const safeCid = String(communityId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (groupChatId !== undefined && String(groupChatId).trim()) {
    const safeChat = String(groupChatId).trim().replace(/^-/, 'n').replace(/[^A-Za-z0-9_]/g, '');
    if (safeChat && safeCid) {
      return `tg_${safeChat}__${safeCid}`.slice(0, 200);
    }
    if (safeChat) return `g_${safeChat}`.slice(0, 200);
  }
  return safeCid ? `comm_${safeCid}` : 'hub';
}

export function buildMiniAppDirectUrl(
  botUsername: string | undefined,
  communityId: string,
  groupChatId?: string | number
): string {
  const cleanBot = String(botUsername || 'CommunityOutcomeBot').replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
  const startApp = encodeMiniAppStartParam(communityId, groupChatId);
  return `https://t.me/${cleanBot || 'CommunityOutcomeBot'}?startapp=${encodeURIComponent(startApp)}`;
}

export function buildMainMenuKeyboard(
  community: Community,
  hubLink: string,
  isAr = false,
  multiCommCount = 0,
  options?: { allowWebApp?: boolean; botUsername?: string; groupChatId?: string | number }
) {
  const allowHubUrl = hubLink.startsWith('https://') || hubLink.includes('/api/auth/telegram/entry?ticket=');
  const cid = community.id;
  let webAppOrigin = '';
  try {
    const parsed = new URL(hubLink);
    if (parsed.protocol === 'https:') webAppOrigin = parsed.origin;
  } catch {
    webAppOrigin = '';
  }
  const allowWebAppButton = Boolean(options?.allowWebApp && webAppOrigin);
  const groupMiniAppDirectUrl =
    !allowWebAppButton && (options?.botUsername || options?.groupChatId)
      ? buildMiniAppDirectUrl(options?.botUsername, cid, options?.groupChatId)
      : '';

  return {
    inline_keyboard: [
      ...(allowWebAppButton
        ? [[{ text: isAr ? '📱 فتح التطبيق المصغر (Mini App)' : '📱 Open Mini App', web_app: { url: `${webAppOrigin}/miniapp?comm=${encodeURIComponent(cid)}` } }]]
        : groupMiniAppDirectUrl
          ? [[{ text: isAr ? '📱 فتح وكيل التطبيق المصغر للمجموعة' : '📱 Open Group Mini App Agent', url: groupMiniAppDirectUrl }]]
          : []),
      ...(allowHubUrl
        ? [[{ text: isAr ? `🚀 فتح مركز ${shortLabel(community.name, 18)}` : `🚀 Open ${shortLabel(community.name, 20)} Hub`, url: hubLink }]]
        : []),
      [
        { text: isAr ? '🆘 الطلبات المفتوحة' : '🆘 Open Requests', callback_data: safeCallbackData(`menu_requests:${cid}`) },
        { text: isAr ? '🤝 عرض مساعدة' : '🤝 Offer Help', callback_data: safeCallbackData(`menu_offer_help:${cid}`) }
      ],
      [
        { text: isAr ? '📋 مهام QuestLoop' : '📋 QuestLoop Tasks', callback_data: safeCallbackData(`menu_tasks:${cid}`) },
        { text: isAr ? '🗳️ التصويتات' : '🗳️ Polls', callback_data: safeCallbackData(`menu_polls:${cid}`) }
      ],
      [
        { text: isAr ? '📅 الفعاليات' : '📅 Events', callback_data: safeCallbackData(`menu_events:${cid}`) },
        { text: isAr ? '🤝 مراجعة العروض' : '🤝 Review Offers', callback_data: safeCallbackData(`menu_offers:${cid}`) }
      ],
      [
        { text: isAr ? '🎯 مهامي (خاص)' : '🎯 My Tasks', callback_data: 'menu_mytasks' },
        { text: isAr ? '📜 مساهماتي (خاص)' : '📜 My Contributions', callback_data: 'menu_mycontributions' }
      ],
      [
        { text: isAr ? '📌 التزاماتي (خاص)' : '📌 My Commitments', callback_data: 'menu_commitments' },
        { text: isAr ? '🔔 إشعاراتي (خاص)' : '🔔 Inbox', callback_data: 'menu_notifications' }
      ],
      [
        { text: isAr ? '🎖️ جوازي (خاص)' : '🎖️ My Passport', callback_data: 'menu_passport' },
        { text: isAr ? '📁 سجل المخرجات' : '📁 Portfolio', callback_data: 'menu_portfolio' }
      ],
      [
        { text: isAr ? '🛡️ الثقة والحماية' : '🛡️ Trust & Shield', callback_data: safeCallbackData(`menu_trust:${cid}`) },
        { text: isAr ? '⚖️ النزاعات' : '⚖️ Disputes', callback_data: safeCallbackData(`menu_disputes:${cid}`) }
      ],
      [
        { text: isAr ? '📚 المعرفة' : '📚 Knowledge', callback_data: safeCallbackData(`menu_knowledge:${cid}`) },
        { text: isAr ? '👨‍🏫 الخبراء' : '👨‍🏫 Experts', callback_data: safeCallbackData(`menu_experts:${cid}`) }
      ],
      [
        { text: isAr ? '✨ اكتشف والعب' : '✨ Discover & Play', callback_data: safeCallbackData(`menu_discover:${cid}`) },
        { text: isAr ? '☀️ حضور اليوم' : '☀️ Daily Check-in', callback_data: 'dexp_checkin' }
      ],
      [
        { text: isAr ? 'ℹ️ معلومات المجتمع' : 'ℹ️ Community Info', callback_data: safeCallbackData(`menu_info:${cid}`) }
      ],
      [
        { text: isAr ? '➕ طلب مساعدة' : '➕ New Help Request', callback_data: 'menu_new_request' },
        { text: isAr ? '📤 تسليم مساهمة' : '📤 Log Contribution', callback_data: 'menu_contribution' }
      ],
      [
        { text: isAr ? '⚡ ربط الحساب' : '⚡ Link Profile', callback_data: 'menu_connect' },
        ...(multiCommCount > 1
          ? [{ text: isAr ? `🔄 تبديل (${multiCommCount})` : `🔄 Switch (${multiCommCount})`, callback_data: 'menu_switch_comm' }]
          : [])
      ]
    ]
  };
}

function buildNavFooter(hubLink: string, refreshCallback?: string, isAr = false) {
  const row: any[] = [];
  if (refreshCallback) {
    row.push({ text: isAr ? '🔄 تحديث' : '🔄 Refresh', callback_data: safeCallbackData(refreshCallback) });
  }
  row.push({ text: isAr ? '🏠 القائمة الرئيسية' : '🏠 Main Menu', callback_data: 'menu_home' });
  const rows: any[][] = [row];
  if (hubLink.startsWith('https://')) {
    rows.push([{ text: isAr ? '🌐 فتح المنصة المتزامنة' : '🌐 Open Synced Web Hub', url: hubLink }]);
  }
  return rows;
}

function buildLinkAccountReply(
  chatId: number | string,
  appUrl: string,
  isAr: boolean,
  featureLabel?: string
): TelegramReplyPayload {
  const widgetUrl = `${appUrl}/?tab=member&subtab=identity#telegram-connect`;
  return {
    method: 'sendMessage',
    chat_id: chatId,
    text: isAr
      ? `🔒 <b>يلزم ربط حسابك أولاً${featureLabel ? ` (${escapeHtml(featureLabel)})` : ''}</b>\n\n` +
        `سجّل الدخول عبر زر <b>تيليغرام الرسمي</b> في المنصة أو اربط حسابك:\n` +
        `1. افتح صفحة تسجيل الدخول عبر تيليغرام بالأسفل.\n` +
        `2. أو انسخ رمز الربط <code>OS-XXXX</code> من مساحة العضو وأرسل: <code>/connect OS-XXXX</code>`
      : `🔒 <b>Account Link Required${featureLabel ? ` (${escapeHtml(featureLabel)})` : ''}</b>\n\n` +
        `Sign in with <b>Telegram OpenID Connect (OIDC)</b> or link your Telegram profile:\n` +
        `1. Tap <b>Sign in with Telegram</b> below.\n` +
        `2. Or generate an <code>OS-XXXX</code> code in <b>Member Space &rarr; Connected Accounts</b> and send: <code>/connect OS-XXXX</code>`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        ...(widgetUrl.startsWith('https://')
          ? [[{ text: isAr ? '⚡ تسجيل الدخول عبر تيليغرام' : '⚡ Sign in with Telegram', url: widgetUrl }]]
          : []),
        [{ text: isAr ? 'ℹ️ تعليمات الربط' : 'ℹ️ Connection Instructions', callback_data: 'menu_connect' }]
      ]
    }
  };
}

function resolveActiveCommunity(
  isGroupChat: boolean,
  chatId: number | string,
  linkedUser: User | null,
  explicitCommId?: string
): Community | null {
  const db = getDatabase();
  if (isGroupChat) {
    return findCommunityForExternalChat(db, 'telegram', chatId);
  }
  if (!linkedUser) return null;
  const userComms = getUserCommunitiesForBot(db, linkedUser.id);
  if (userComms.length === 0) return null;

  if (explicitCommId) {
    const match = userComms.find((c) => c.id === explicitCommId);
    if (match) return match;
  }

  // Check active selected community preference in botConversationStates
  const pref = dbOperations.getBotConversationState('telegram', linkedUser.id, `pref_${chatId}`);
  if (pref?.flow === 'active_community' && pref.payload?.communityId) {
    const preferred = userComms.find((c) => c.id === pref.payload.communityId);
    if (preferred) return preferred;
  }
  return userComms[0];
}

function renderHubView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number,
  isGroupChat = false,
  telegramUserId?: string,
  botUsername?: string
): TelegramReplyPayload {
  const db = getDatabase();
  let hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  let entryTicketGenerated = false;
  if (isGroupChat && telegramUserId) {
    const { rawToken } = dbOperations.createMembershipEntryTicket({
      platform: 'telegram',
      externalUserId: telegramUserId,
      externalChatId: String(chatId),
      communityId: community.id,
      userId: linkedUser?.id,
      ttlSeconds: 600
    });
    hubLink = `${appUrl}/api/auth/telegram/entry?ticket=${encodeURIComponent(rawToken)}`;
    entryTicketGenerated = true;
  }
  const openRequests = db.requests.filter(
    (r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status)
  );
  const openTasks = db.tasks.filter((t) => t.communityId === community.id && t.status !== 'completed');
  const pendingReviews = db.contributions.filter(
    (c) => c.communityId === community.id && c.reviewStatus === 'pending'
  );
  const upcomingEvents = db.events.filter((e) => e.communityId === community.id);
  const multiCommCount = linkedUser ? getUserCommunitiesForBot(db, linkedUser.id).length : 0;

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text: isAr
      ? `🌐 <b>${escapeHtml(community.name)} — مركز المجتمع</b>\n\n` +
        `• <b>طلبات مفتوحة</b>: ${openRequests.length}\n` +
        `• <b>مهام نشطة</b>: ${openTasks.length}\n` +
        `• <b>مساهمات بانتظار المراجعة</b>: ${pendingReviews.length}\n` +
        `• <b>الفعاليات القادمة</b>: ${upcomingEvents.length}\n` +
        `• <b>ملفك الشخصي</b>: ${linkedUser ? `✅ ${escapeHtml(linkedUser.name)}` : '⚠️ غير مربوط (/connect)'}\n` +
        (entryTicketGenerated ? `• <b>دخول موثق لمرة واحدة</b>: صالح لمدة 10 دقائق لهذه المجموعة فقط.\n\n` : '\n') +
        `اختر الإجراء من الأزرار أدناه:`
      : `🌐 <b>${escapeHtml(community.name)} — Community Action Hub</b>\n\n` +
        `• <b>Open Requests</b>: ${openRequests.length}\n` +
        `• <b>Active Tasks</b>: ${openTasks.length}\n` +
        `• <b>Pending Reviews</b>: ${pendingReviews.length}\n` +
        `• <b>Events</b>: ${upcomingEvents.length}\n` +
        `• <b>Your Profile</b>: ${linkedUser ? `✅ ${escapeHtml(linkedUser.name)}` : '⚠️ Not linked (/connect)'}\n` +
        (entryTicketGenerated ? `• <b>Verified Entry Ticket</b>: Single-use 10m link bound to your Telegram group membership.\n\n` : '\n') +
        `Use the interactive controls below:`,
    parse_mode: 'HTML',
    reply_markup: buildMainMenuKeyboard(community, hubLink, isAr, multiCommCount, {
      allowWebApp: !isGroupChat,
      botUsername: botUsername || 'CommunityOutcomeBot',
      groupChatId: isGroupChat ? String(chatId) : undefined
    })
  };
}

function renderRequestsView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const openRequests = db.requests
    .filter((r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status))
    .slice(0, 5);

  const lines = openRequests.map((r, idx) => {
    const offersCount = db.offers.filter((o) => o.requestId === r.id).length;
    return isAr
      ? `${idx + 1}. <b>${escapeHtml(r.title)}</b> [${r.priority.toUpperCase()}]\n   الحالة: <code>${escapeHtml(r.status)}</code> • العروض: ${offersCount}`
      : `${idx + 1}. <b>${escapeHtml(r.title)}</b> [${r.priority.toUpperCase()}]\n   Status: <code>${escapeHtml(r.status)}</code> • Offers: ${offersCount}`;
  });

  const actionRows: any[][] = openRequests.map((r) => [
    {
      text: isAr ? `🤝 تقديم مساعدة: ${shortLabel(r.title, 20)}` : `🤝 Offer Help: ${shortLabel(r.title, 22)}`,
      callback_data: safeCallbackData(`offer_req:${r.id}`)
    }
  ]);

  if (linkedUser) {
    actionRows.push([{ text: isAr ? '➕ طلب مساعدة جديد' : '➕ Create New Help Request', callback_data: 'menu_new_request' }]);
  }

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      openRequests.length > 0
        ? isAr
          ? `🆘 <b>${escapeHtml(community.name)} — طلبات المساعدة</b>\n\n${lines.join('\n\n')}`
          : `🆘 <b>${escapeHtml(community.name)} — NeedSignal Requests</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `✅ <b>${escapeHtml(community.name)}</b> لا توجد لديه طلبات مساعدة مفتوحة حالياً.\n\nاضغط <b>➕ طلب مساعدة جديد</b> أو أرسل <code>/help_request</code> لإنشاء طلب.`
        : `✅ <b>${escapeHtml(community.name)}</b> currently has no open help requests.\n\nTap <b>➕ Create New Help Request</b> or run <code>/help_request</code> to post one.`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_requests:${community.id}`, isAr)]
    }
  };
}

function renderTasksView(
  community: Community,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const tasks = db.tasks.filter((t) => t.communityId === community.id && t.status !== 'completed').slice(0, 5);

  const lines = tasks.map((t, idx) => {
    const assignee = t.assigneeId
      ? db.users.find((u) => u.id === t.assigneeId)?.name || (isAr ? 'مُسندة' : 'Assigned')
      : isAr
      ? 'مفتوحة / متاحة'
      : 'Open / Unclaimed';
    return isAr
      ? `${idx + 1}. <b>${escapeHtml(t.title)}</b>\n   الحالة: <code>${escapeHtml(t.status)}</code> • المسؤول: ${escapeHtml(assignee)}`
      : `${idx + 1}. <b>${escapeHtml(t.title)}</b>\n   Status: <code>${escapeHtml(t.status)}</code> • Owner: ${escapeHtml(assignee)}`;
  });

  const actionRows: any[][] = tasks.map((t) => [
    { text: `👁️ ${shortLabel(t.title, 22)}`, callback_data: safeCallbackData(`task_detail:${t.id}`) },
    ...(t.assigneeId
      ? [{ text: isAr ? '📊 الحالة' : '📊 Status', callback_data: safeCallbackData(`task_status:${t.id}`) }]
      : [{ text: isAr ? '🙋 تطوع / استلام' : '🙋 Volunteer / Claim', callback_data: safeCallbackData(`task_vol:${t.id}`) }])
  ]);

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      tasks.length > 0
        ? isAr
          ? `📋 <b>${escapeHtml(community.name)} — مهام QuestLoop</b>\n\n${lines.join('\n\n')}\n\nاضغط على أي مهمة لعرض التفاصيل أو التطوع أو تسليم الإثبات:`
          : `📋 <b>${escapeHtml(community.name)} — QuestLoop Tasks</b>\n\n${lines.join('\n\n')}\n\nTap any task to inspect details, volunteer, or submit deliverable evidence:`
        : isAr
        ? `📋 <b>${escapeHtml(community.name)}</b> لا توجد لديه مهام مفتوحة حالياً.`
        : `📋 <b>${escapeHtml(community.name)}</b> has no active open tasks right now.`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_tasks:${community.id}`, isAr)]
    }
  };
}

function renderTaskDetailView(
  community: Community,
  taskId: string,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const task = db.tasks.find((t) => t.id === taskId && t.communityId === community.id);
  if (!task) {
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr ? '⚠️ المهمة غير موجودة في هذا المجتمع.' : '⚠️ Task not found in this community.',
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_tasks:${community.id}`, isAr) }
    };
  }

  const assignee = task.assigneeId
    ? db.users.find((u) => u.id === task.assigneeId)?.name || task.assigneeId
    : isAr
    ? 'غير مسندة'
    : 'Unassigned';
  const contribs = db.contributions.filter((c) => c.relatedTaskId === task.id);
  const doneChecklist = (task.checklist || []).filter((c) => c.completed).length;

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text: isAr
      ? `📌 <b>${escapeHtml(task.title)}</b>\n\n` +
        `${escapeHtml(task.description || 'لا يوجد وصف.')}\n\n` +
        `• <b>الحالة</b>: <code>${escapeHtml(task.status)}</code>\n` +
        `• <b>المسؤول</b>: ${escapeHtml(assignee)}\n` +
        `• <b>الموعد النهائي</b>: ${task.deadline ? escapeHtml(task.deadline.slice(0, 10)) : 'مرن'}\n` +
        `• <b>المخرج المتوقع</b>: ${escapeHtml(task.expectedOutput || 'رابط تسليم موثق')}\n` +
        `• <b>قائمة التحقق</b>: ${doneChecklist}/${(task.checklist || []).length}\n` +
        `• <b>التسليمات</b>: ${contribs.length}`
      : `📌 <b>${escapeHtml(task.title)}</b>\n\n` +
        `${escapeHtml(task.description || 'No description provided.')}\n\n` +
        `• <b>Status</b>: <code>${escapeHtml(task.status)}</code>\n` +
        `• <b>Assignee</b>: ${escapeHtml(assignee)}\n` +
        `• <b>Deadline</b>: ${task.deadline ? escapeHtml(task.deadline.slice(0, 10)) : 'Flexible'}\n` +
        `• <b>Expected Output</b>: ${escapeHtml(task.expectedOutput || 'Verifiable deliverable link')}\n` +
        `• <b>Checklist</b>: ${doneChecklist}/${(task.checklist || []).length}\n` +
        `• <b>Submissions</b>: ${contribs.length}`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          { text: isAr ? '🙋 تطوع' : '🙋 Volunteer', callback_data: safeCallbackData(`task_vol:${task.id}`) },
          { text: isAr ? '📤 تسليم إثبات' : '📤 Submit Evidence', callback_data: safeCallbackData(`ev_start:${task.id}`) }
        ],
        [
          { text: isAr ? '📊 عرض الحالة' : '📊 View Status', callback_data: safeCallbackData(`task_status:${task.id}`) },
          { text: isAr ? '◀️ كل المهام' : '◀️ All Tasks', callback_data: safeCallbackData(`menu_tasks:${community.id}`) }
        ],
        ...(hubLink.startsWith('https://') ? [[{ text: isAr ? '🌐 فتح في المنصة' : '🌐 Open Web Task', url: hubLink }]] : [])
      ]
    }
  };
}

function renderEventsView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const events = db.events.filter((e) => e.communityId === community.id).slice(0, 5);

  const lines = events.map((e, i) => {
    const rsvped = linkedUser ? e.rsvps.some((r) => r.userId === linkedUser.id) : false;
    return isAr
      ? `${i + 1}. <b>${escapeHtml(e.title)}</b>\n   📅 ${escapeHtml(e.date.slice(0, 16).replace('T', ' '))} • 📍 ${escapeHtml(e.location)}\n   المسجلون: ${e.rsvps.length} ${rsvped ? '• ✅ أنت مسجل' : ''}`
      : `${i + 1}. <b>${escapeHtml(e.title)}</b>\n   📅 ${escapeHtml(e.date.slice(0, 16).replace('T', ' '))} • 📍 ${escapeHtml(e.location)}\n   RSVPs: ${e.rsvps.length} ${rsvped ? '• ✅ You are going' : ''}`;
  });

  const actionRows: any[][] = events.map((e) => {
    const rsvped = linkedUser ? e.rsvps.some((r) => r.userId === linkedUser.id) : false;
    return [
      {
        text: isAr
          ? `${rsvped ? '❌ إلغاء الحضور' : '✅ تأكيد الحضور'}: ${shortLabel(e.title, 20)}`
          : `${rsvped ? '❌ Cancel RSVP' : '✅ RSVP'}: ${shortLabel(e.title, 22)}`,
        callback_data: safeCallbackData(`rsvp_evt:${e.id}`)
      }
    ];
  });

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      events.length > 0
        ? isAr
          ? `📅 <b>${escapeHtml(community.name)} — فعاليات المجتمع</b>\n\n${lines.join('\n\n')}`
          : `📅 <b>${escapeHtml(community.name)} — Community Events</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `📅 <b>${escapeHtml(community.name)}</b> لا توجد فعاليات مجدولة حالياً.`
        : `📅 <b>${escapeHtml(community.name)}</b> has no upcoming scheduled events.`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_events:${community.id}`, isAr)]
    }
  };
}

function renderCommunityInfoView(
  community: Community,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const membersCount = db.memberships.filter((m) => m.communityId === community.id).length;
  const verifiedOutcomes = db.contributions.filter(
    (c) => c.communityId === community.id && c.reviewStatus === 'verified'
  ).length;
  const rulesText = (community.rules || []).slice(0, 5).map((r, i) => `${i + 1}. ${escapeHtml(r)}`).join('\n');

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text: isAr
      ? `ℹ️ <b>${escapeHtml(community.name)}</b>\n` +
        `${escapeHtml(community.description || 'مساحة عمل Community OS التشاركية')}\n\n` +
        `• <b>التصنيف</b>: ${escapeHtml(community.category)}\n` +
        `• <b>الأعضاء</b>: ${membersCount}\n` +
        `• <b>المخرجات الموثقة</b>: ${verifiedOutcomes}\n` +
        (rulesText ? `\n<b>القوانين:</b>\n${rulesText}` : '')
      : `ℹ️ <b>${escapeHtml(community.name)}</b>\n` +
        `${escapeHtml(community.description || 'Community OS Collaborative Workspace')}\n\n` +
        `• <b>Category</b>: ${escapeHtml(community.category)}\n` +
        `• <b>Members</b>: ${membersCount}\n` +
        `• <b>Verified Outcomes</b>: ${verifiedOutcomes}\n` +
        (rulesText ? `\n<b>Rules:</b>\n${rulesText}` : ''),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: buildNavFooter(hubLink, `menu_info:${community.id}`, isAr)
    }
  };
}

function renderPrivateMyTasksText(user: User, community: Community, isAr = false): { text: string; buttons: any[][] } {
  const db = getDatabase();
  const myTasks = db.tasks.filter(
    (t) => t.assigneeId === user.id && t.communityId === community.id && t.status !== 'completed'
  );
  if (myTasks.length === 0) {
    return {
      text: isAr
        ? `🎯 <b>مهامي النشطة (${escapeHtml(community.name)})</b>\n\nلا توجد مهام مسندة إليك حالياً في هذا المجتمع. تصفح /tasks للتطوع أو استلام مهمة مفتوحة!`
        : `🎯 <b>My Active Tasks (${escapeHtml(community.name)})</b>\n\nYou have no active assigned tasks in this community. Browse /tasks to volunteer or claim an open task!`,
      buttons: [[{ text: isAr ? '📋 تصفح المهام المفتوحة' : '📋 Browse Open Tasks', callback_data: safeCallbackData(`menu_tasks:${community.id}`) }]]
    };
  }
  const lines = myTasks.slice(0, 6).map((t, i) => `${i + 1}. <b>${escapeHtml(t.title)}</b> [<code>${escapeHtml(t.status)}</code>]`);
  const buttons = myTasks.slice(0, 4).map((t) => [
    { text: `👁️ ${shortLabel(t.title, 18)}`, callback_data: safeCallbackData(`task_detail:${t.id}`) },
    { text: isAr ? '📤 تسليم إثبات' : '📤 Submit Evidence', callback_data: safeCallbackData(`ev_start:${t.id}`) }
  ]);
  return {
    text: isAr
      ? `🎯 <b>مهامي النشطة — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n')}`
      : `🎯 <b>My Active Tasks — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n')}`,
    buttons
  };
}

function renderPrivateMyContributionsText(
  user: User,
  community: Community,
  appUrl: string,
  isAr = false
): { text: string; buttons: any[][] } {
  const db = getDatabase();
  const myContribs = db.contributions
    .filter((c) => c.memberId === user.id && c.communityId === community.id)
    .slice(0, 6);
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;

  if (myContribs.length === 0) {
    return {
      text: isAr
        ? `📜 <b>مساهماتي (${escapeHtml(community.name)})</b>\n\nلم تقم بتسجيل أي مساهمات في هذا المجتمع بعد. استخدم /contribution لتقديم إثبات جديد.`
        : `📜 <b>My Contributions (${escapeHtml(community.name)})</b>\n\nYou have not logged any contributions in this community yet. Run /contribution to submit deliverable evidence.`,
      buttons: [
        [{ text: isAr ? '📤 تسليم مساهمة جديدة' : '📤 Log Contribution', callback_data: 'menu_contribution' }],
        ...(hubLink.startsWith('https://') ? [[{ text: isAr ? '🌐 فتح مركز الويب' : '🌐 Open Web Hub', url: hubLink }]] : [])
      ]
    };
  }

  const lines = myContribs.map((c, i) => {
    const icon =
      c.reviewStatus === 'verified'
        ? '✅'
        : c.reviewStatus === 'rejected'
        ? '❌'
        : c.reviewStatus === 'revision_requested'
        ? '📝'
        : '⏳';
    const reason = c.decisionReason ? `\n   ↳ ${escapeHtml(c.decisionReason.slice(0, 90))}` : '';
    return `${i + 1}. ${icon} <b>${escapeHtml(c.title)}</b> [<code>${escapeHtml(c.reviewStatus)}</code>]${reason}`;
  });

  return {
    text: isAr
      ? `📜 <b>مساهماتي — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
      : `📜 <b>My Contributions — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`,
    buttons: [
      [{ text: isAr ? '📤 تسليم مساهمة جديدة' : '📤 Log Contribution', callback_data: 'menu_contribution' }],
      ...(hubLink.startsWith('https://') ? [[{ text: isAr ? '🌐 عرض في المنصة' : '🌐 View in Web Hub', url: hubLink }]] : [])
    ]
  };
}

function renderPrivatePassportText(
  user: User,
  community: Community,
  appUrl: string,
  isAr = false
): { text: string; buttons: any[][] } {
  const db = getDatabase();
  const verifiedContribs = db.contributions.filter(
    (c) => c.memberId === user.id && c.reviewStatus === 'verified'
  ).length;
  const activeSkills = (user.passport?.skills || [])
    .slice(0, 6)
    .map((s) => `${s.verified ? '✅' : '▫️'} ${escapeHtml(s.name)}`)
    .join('\n');
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;

  return {
    text: isAr
      ? `🎖️ <b>جواز العضو — ${escapeHtml(user.name)}</b>\n\n` +
        `${escapeHtml(user.passport?.biography || user.bio || 'مساهم موثق في Community OS')}\n\n` +
        `• <b>المخرجات الموثقة</b>: ${verifiedContribs}\n` +
        `• <b>المجتمع النشط</b>: ${escapeHtml(community.name)}\n\n` +
        `<b>المهارات:</b>\n${activeSkills || 'لا توجد مهارات مسجلة بعد.'}`
      : `🎖️ <b>Member Passport — ${escapeHtml(user.name)}</b>\n\n` +
        `${escapeHtml(user.passport?.biography || user.bio || 'Verified Community OS Contributor')}\n\n` +
        `• <b>Verified Outcomes</b>: ${verifiedContribs}\n` +
        `• <b>Active Community</b>: ${escapeHtml(community.name)}\n\n` +
        `<b>Skills:</b>\n${activeSkills || 'No skills listed yet.'}`,
    buttons: hubLink.startsWith('https://')
      ? [[{ text: isAr ? '🌐 فتح الجواز الكامل' : '🌐 Open Full Web Passport', url: hubLink }]]
      : []
  };
}

function renderPollsView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const polls = db.polls.filter((p) => p.communityId === community.id).slice(0, 4);
  const access = linkedUser ? resolveCommunityAccessForBot(db, linkedUser, community) : null;
  const isStaff = Boolean(access?.ok && access.isStaff);

  const lines = polls.map((p, idx) => {
    const total = (p.alternatives || []).reduce((sum, a) => sum + (a.votes || []).length, 0);
    const altsText = (p.alternatives || [])
      .map((a) => {
        const votes = a.votes || [];
        const voted = linkedUser && votes.includes(linkedUser.id) ? ' ✅' : '';
        const win = p.winningAlternativeId === a.id ? ' 🏆' : '';
        return `   • ${escapeHtml(a.text)} — ${votes.length}${voted}${win}`;
      })
      .join('\n');
    return `${idx + 1}. <b>${escapeHtml(isAr && p.questionAr ? p.questionAr : p.question)}</b> [<code>${escapeHtml(p.status)}</code> · ${total}]\n${altsText}`;
  });

  const actionRows: any[][] = [];
  polls.forEach((p) => {
    if (p.status === 'open') {
      const voteRow = (p.alternatives || []).slice(0, 3).map((a) => ({
        text: `🗳️ ${shortLabel(a.text, 16)} (${(a.votes || []).length})`,
        callback_data: safeCallbackData(`poll_vote:${p.id}:${a.id}`)
      }));
      if (voteRow.length > 0) actionRows.push(voteRow);
      if (isStaff || (linkedUser && p.creatorId === linkedUser.id)) {
        actionRows.push([
          { text: isAr ? `🔒 إغلاق: ${shortLabel(p.question, 16)}` : `🔒 Close: ${shortLabel(p.question, 16)}`, callback_data: safeCallbackData(`poll_close:${p.id}`) },
          { text: isAr ? '📋 تحويل لخطة' : '📋 Poll2Plan', callback_data: safeCallbackData(`poll_plan:${p.id}`) }
        ]);
      }
    } else if (!p.executionPlanId && isStaff) {
      actionRows.push([
        { text: isAr ? `📋 تحويل لخطة: ${shortLabel(p.question, 16)}` : `📋 Convert Plan: ${shortLabel(p.question, 16)}`, callback_data: safeCallbackData(`poll_plan:${p.id}`) }
      ]);
    }
  });

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      polls.length > 0
        ? isAr
          ? `🗳️ <b>${escapeHtml(community.name)} — تصويتات Poll2Plan</b>\n\n${lines.join('\n\n')}`
          : `🗳️ <b>${escapeHtml(community.name)} — Poll2Plan Decisions</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `🗳️ لا توجد استطلاعات قرار في <b>${escapeHtml(community.name)}</b> حالياً. أرسل <code>/poll</code> لإنشاء تصويت.`
        : `🗳️ No polls found in <b>${escapeHtml(community.name)}</b> yet. Send <code>/poll</code> to create one.`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_polls:${community.id}`, isAr)]
    }
  };
}

function renderNotificationsText(user: User, community: Community, isAr = false): { text: string; buttons: any[][] } {
  const db = getDatabase();
  const list = db.notifications.filter((n) => n.userId === user.id).slice(0, 7);
  if (list.length === 0) {
    return {
      text: isAr
        ? `🔔 <b>صندوق الإشعارات (${escapeHtml(community.name)})</b>\n\nلا توجد إشعارات جديدة في حسابك.`
        : `🔔 <b>Private Inbox (${escapeHtml(community.name)})</b>\n\nYou have no notifications yet.`,
      buttons: []
    };
  }
  const lines = list.map((n, idx) => `${idx + 1}. ${n.read ? '▫️' : '🔵'} <b>${escapeHtml(n.title)}</b>\n   ${escapeHtml(n.message.slice(0, 90))}`);
  return {
    text: isAr
      ? `🔔 <b>إشعاراتي الخاصة (${list.filter((n) => !n.read).length} غير مقروء)</b>\n\n${lines.join('\n\n')}`
      : `🔔 <b>My Private Notifications (${list.filter((n) => !n.read).length} unread)</b>\n\n${lines.join('\n\n')}`,
    buttons: [[{ text: isAr ? '✅ تعليم الكل كمقروء' : '✅ Mark All Read', callback_data: 'notif_read_all' }]]
  };
}

function renderOffersView(
  community: Community,
  actor: User,
  appUrl: string,
  chatId: number | string,
  isAr: boolean,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const access = resolveCommunityAccessForBot(db, actor, community);
  const isStaff = Boolean(access.ok && access.isStaff);
  const myRequestIds = new Set(db.requests.filter((r) => r.communityId === community.id && r.creatorId === actor.id).map((r) => r.id));

  const relevantOffers = db.offers
    .filter((o) => o.communityId === community.id && o.status === 'pending' && (isStaff || myRequestIds.has(o.requestId) || o.memberId === actor.id))
    .slice(0, 5);

  const lines = relevantOffers.map((o, idx) => {
    const req = db.requests.find((r) => r.id === o.requestId);
    const helper = db.users.find((u) => u.id === o.memberId);
    return isAr
      ? `${idx + 1}. <b>${escapeHtml(req?.title || o.requestId)}</b>\n   المساعد: ${escapeHtml(helper?.name || o.memberId)} • ${escapeHtml(o.proposedHelp.slice(0, 75))}`
      : `${idx + 1}. <b>${escapeHtml(req?.title || o.requestId)}</b>\n   Helper: ${escapeHtml(helper?.name || o.memberId)} • ${escapeHtml(o.proposedHelp.slice(0, 75))}`;
  });

  const actionRows: any[][] = [];
  relevantOffers.forEach((o) => {
    const req = db.requests.find((r) => r.id === o.requestId);
    if (isStaff || req?.creatorId === actor.id) {
      actionRows.push([
        { text: isAr ? `✅ قبول: ${shortLabel(req?.title || o.id, 14)}` : `✅ Accept: ${shortLabel(req?.title || o.id, 14)}`, callback_data: safeCallbackData(`offer_acc:${o.id}`) },
        { text: isAr ? '❌ رفض' : '❌ Decline', callback_data: safeCallbackData(`offer_dec:${o.id}`) }
      ]);
    }
  });

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      relevantOffers.length > 0
        ? isAr
          ? `🤝 <b>العروض المعلقة (${escapeHtml(community.name)})</b>\n\n${lines.join('\n\n')}`
          : `🤝 <b>Pending Assistance Offers (${escapeHtml(community.name)})</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `🤝 لا توجد عروض مساعدة معلقة تحتاج إجراء في <b>${escapeHtml(community.name)}</b>.`
        : `🤝 No pending assistance offers awaiting review in <b>${escapeHtml(community.name)}</b>.`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_offers:${community.id}`, isAr)]
    }
  };
}

function renderPrivateCommitmentsText(user: User, community: Community, isAr = false): { text: string; buttons: any[][] } {
  const db = getDatabase();
  const mine = db.commitments
    .filter((c) => c.communityId === community.id && (c.committedById === user.id || c.expectingDeliveryId === user.id))
    .slice(0, 6);
  if (mine.length === 0) {
    return {
      text: isAr
        ? `📌 <b>التزاماتي في PromiseGraph (${escapeHtml(community.name)})</b>\n\nلا توجد التزامات مسجلة باسمك في هذا المجتمع بعد.`
        : `📌 <b>My PromiseGraph Commitments (${escapeHtml(community.name)})</b>\n\nYou have no logged commitments in this community yet.`,
      buttons: []
    };
  }
  const lines = mine.map((c, idx) => `${idx + 1}. <b>${escapeHtml(c.agreedWhat)}</b> [<code>${escapeHtml(c.status)}</code>]`);
  const buttons = mine
    .filter((c) => c.status === 'active')
    .slice(0, 4)
    .map((c) => [
      {
        text: isAr ? `✅ تأكيد تنفيذ: ${shortLabel(c.agreedWhat, 18)}` : `✅ Mark Fulfilled: ${shortLabel(c.agreedWhat, 18)}`,
        callback_data: safeCallbackData(`commit_ok:${c.id}`)
      }
    ]);
  return {
    text: isAr
      ? `📌 <b>التزاماتي — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
      : `📌 <b>My Commitments — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`,
    buttons
  };
}

function renderPortfolioView(
  community: Community,
  actor: User,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const { items } = listBotPortfolioItems(community, actor);
  const topItems = items.slice(0, 5);
  const lines = topItems.map(
    (p, i) =>
      `${i + 1}. <b>${escapeHtml(p.title)}</b>\n   ${escapeHtml(p.roleDescription)} • ${p.isPublic ? (isAr ? '🌐 عام' : '🌐 Public') : isAr ? '🔒 خاص' : '🔒 Private'}${p.featured ? ' · ⭐' : ''}`
  );
  const actionRows: any[][] = topItems.slice(0, 3).map((p) => [
    {
      text: p.isPublic ? `🔒 ${shortLabel(p.title, 18)}` : `🌐 ${shortLabel(p.title, 18)}`,
      callback_data: safeCallbackData(`port_tog_pub:${p.id}`)
    },
    {
      text: p.featured ? '⭐ Unfeature' : '☆ Feature',
      callback_data: safeCallbackData(`port_tog_feat:${p.id}`)
    }
  ]);
  actionRows.push([{ text: isAr ? '➕ إضافة مخرج للملف' : '➕ Add Portfolio Outcome', callback_data: 'port_add' }]);

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      topItems.length > 0
        ? isAr
          ? `📁 <b>سجل المخرجات (Portfolio) — ${escapeHtml(actor.name)}</b>\n\n${lines.join('\n\n')}`
          : `📁 <b>Outcome Portfolio — ${escapeHtml(actor.name)}</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `📁 <b>سجل المخرجات — ${escapeHtml(community.name)}</b>\n\nلا توجد مخرجات منشورة في ملفك بعد. اضغط <b>➕ إضافة مخرج</b> أو أرسل <code>/portfolio العنوان | النتيجة</code>.`
        : `📁 <b>Outcome Portfolio — ${escapeHtml(community.name)}</b>\n\nNo published portfolio outcomes yet. Tap <b>➕ Add Portfolio Outcome</b> or run <code>/portfolio Title | Result</code>.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_portfolio`, isAr)] }
  };
}

function renderTrustView(
  community: Community,
  actor: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const atts = (db.attestations || []).filter((a) => a.communityId === community.id).slice(0, 5);
  const lines = atts.map((a, i) => {
    const p1 = db.users.find((u) => u.id === a.partyOneId)?.name || a.partyOneId;
    const p2 = db.users.find((u) => u.id === a.partyTwoId)?.name || a.partyTwoId;
    return `${i + 1}. <b>${escapeHtml(a.relatedObjective)}</b> [<code>${escapeHtml(a.status)}</code>]\n   ${escapeHtml(p1)} ↔ ${escapeHtml(p2)}`;
  });

  const actionRows: any[][] = [];
  if (actor) {
    atts
      .filter((a) => a.status === 'pending' && (a.partyTwoId === actor.id || actor.id === community.ownerId))
      .slice(0, 3)
      .forEach((a) => {
        actionRows.push([
          { text: `✅ ${isAr ? 'توقيع وتأكيد' : 'Co-Sign'}: ${shortLabel(a.relatedObjective, 16)}`, callback_data: safeCallbackData(`att_sign:${a.id}`) },
          { text: isAr ? '⚠️ اعتراض' : '⚠️ Dispute', callback_data: safeCallbackData(`att_disp:${a.id}`) }
        ]);
      });
    actionRows.push([
      { text: isAr ? '➕ طلب شهادة ثقة متبادلة' : '➕ New Mutual Attestation', callback_data: 'trust_new' },
      { text: isAr ? '🛡️ درع الحماية (Shield)' : '🛡️ Shield Queue', callback_data: safeCallbackData(`menu_shield:${community.id}`) }
    ]);
  }

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      atts.length > 0
        ? isAr
          ? `🛡️ <b>سجل الثقة المتبادل (TrustGraph) — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
          : `🛡️ <b>TrustGraph Mutual Attestations — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `🛡️ <b>TrustGraph — ${escapeHtml(community.name)}</b>\n\nلا توجد شهادات ثقة متبادلة مسجلة بعد.`
        : `🛡️ <b>TrustGraph — ${escapeHtml(community.name)}</b>\n\nNo mutual attestations logged yet.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_trust:${community.id}`, isAr)] }
  };
}

function renderDisputesView(
  community: Community,
  actor: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const disputes = (db.disputes || []).filter((d) => d.communityId === community.id).slice(0, 5);
  const access = actor ? resolveCommunityAccessForBot(db, actor, community) : null;
  const isStaff = Boolean(access?.ok && (access.isReviewer || access.isStaff));

  const lines = disputes.map((d, i) => {
    const filer = db.users.find((u) => u.id === d.filedById)?.name || d.filedById;
    return `${i + 1}. [<code>${escapeHtml(d.status)}</code>] <b>${escapeHtml(shortLabel(d.reason, 70))}</b>\n   ${isAr ? 'مقدم من' : 'Filed by'}: ${escapeHtml(filer)}`;
  });

  const actionRows: any[][] = [];
  if (actor) {
    disputes
      .filter((d) => d.status === 'open' || d.status === 'investigating' || d.status === 'appealed')
      .slice(0, 3)
      .forEach((d) => {
        const row: any[] = [];
        if (isStaff) {
          row.push({ text: `✅ ${isAr ? 'حل النزاع' : 'Resolve'}`, callback_data: safeCallbackData(`disp_res:${d.id}`) });
        }
        if (d.status !== 'appealed' && (d.filedById === actor.id || isStaff)) {
          row.push({ text: `📣 ${isAr ? 'استئناف' : 'Appeal'}`, callback_data: safeCallbackData(`disp_app:${d.id}`) });
        }
        if (row.length > 0) actionRows.push(row);
      });
    actionRows.push([
      { text: isAr ? '⚖️ فتح نزاع جديد' : '⚖️ File Dispute', callback_data: 'disp_new' },
      { text: isAr ? '🛡️ درع الحماية' : '🛡️ Shield', callback_data: safeCallbackData(`menu_shield:${community.id}`) }
    ]);
  }

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      disputes.length > 0
        ? isAr
          ? `⚖️ <b>النزاعات والحوكمة — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
          : `⚖️ <b>Community Disputes — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `⚖️ <b>النزاعات — ${escapeHtml(community.name)}</b>\n\nلا توجد نزاعات مفتوحة أو مسجلة حالياً.`
        : `⚖️ <b>Community Disputes — ${escapeHtml(community.name)}</b>\n\nNo disputes filed in this community.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_disputes:${community.id}`, isAr)] }
  };
}

function renderShieldView(
  community: Community,
  actor: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const logs = (db.moderationActions || []).filter((m) => m.communityId === community.id).slice(0, 6);
  const access = actor ? resolveCommunityAccessForBot(db, actor, community) : null;
  const isMod = Boolean(access?.ok && ['platform_admin', 'community_owner', 'admin', 'moderator'].includes(access.role));

  const lines = logs.map((m, i) => {
    const target = db.users.find((u) => u.id === m.targetUserId)?.name || m.targetUserId;
    return `${i + 1}. [<code>${escapeHtml(m.action.toUpperCase())}</code>] <b>${escapeHtml(target)}</b>\n   ${escapeHtml(shortLabel(m.reason, 80))}`;
  });

  const actionRows: any[][] = [];
  if (isMod) {
    actionRows.push([
      { text: isAr ? '⚠️ تحذير عضو' : '⚠️ Warn Member', callback_data: 'shield_mod:warn' },
      { text: isAr ? '🚫 تعليق عضو' : '🚫 Suspend', callback_data: 'shield_mod:suspend' },
      { text: isAr ? '✅ إعادة تفعيل' : '✅ Reinstate', callback_data: 'shield_mod:reinstate' }
    ]);
  }
  actionRows.push([{ text: isAr ? '⚖️ عرض النزاعات' : '⚖️ View Disputes', callback_data: safeCallbackData(`menu_disputes:${community.id}`) }]);

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      logs.length > 0
        ? isAr
          ? `🛡️ <b>درع الحماية (Shield) — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
          : `🛡️ <b>Community Shield Moderation — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `🛡️ <b>درع الحماية — ${escapeHtml(community.name)}</b>\n\nسجل الحماية نظيف ولا توجد إجراءات رقابية مسجلة.`
        : `🛡️ <b>Community Shield — ${escapeHtml(community.name)}</b>\n\nClean safety ledger with no moderation actions yet.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_shield:${community.id}`, isAr)] }
  };
}

function renderKnowledgeView(
  community: Community,
  actor: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  query?: string,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const { articles, sourceCards } = searchBotKnowledge(community, query);
  const topArticles = articles.slice(0, 4);
  const topSources = sourceCards.slice(0, 3);

  const artLines = topArticles.map(
    (a, i) => `${i + 1}. <b>${escapeHtml(isAr && a.titleAr ? a.titleAr : a.title)}</b> [<code>${escapeHtml(a.category)}</code>]\n   ${escapeHtml(shortLabel(a.content, 90))}`
  );
  const srcLines = topSources.map((s) => `• 🔗 <b>${escapeHtml(shortLabel(s.factualClaim, 55))}</b>\n  ${escapeHtml(s.primarySource)}`);

  const actionRows: any[][] = [];
  if (actor) {
    actionRows.push([{ text: isAr ? '📝 نشر مقال معرفي جديد' : '📝 Publish Knowledge Article', callback_data: 'knw_new' }]);
  }

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      topArticles.length > 0 || topSources.length > 0
        ? (isAr
            ? `📚 <b>قاعدة المعرفة ومصادر الثقة — ${escapeHtml(community.name)}</b>${query ? ` (بحث: ${escapeHtml(query)})` : ''}\n\n`
            : `📚 <b>Knowledge & Source Cards — ${escapeHtml(community.name)}</b>${query ? ` (Query: ${escapeHtml(query)})` : ''}\n\n`) +
          (artLines.length > 0 ? `${artLines.join('\n\n')}\n\n` : '') +
          (srcLines.length > 0 ? `<b>${isAr ? 'المصادر الموثوقة:' : 'Trusted Sources:'}</b>\n${srcLines.join('\n')}` : '')
        : isAr
        ? `📚 <b>قاعدة المعرفة — ${escapeHtml(community.name)}</b>\n\nلا توجد مقالات مطابقة. أرسل <code>/knowledge العنوان | المحتوى</code> لنشر دليل جديد.`
        : `📚 <b>Knowledge Base — ${escapeHtml(community.name)}</b>\n\nNo matching guides yet. Run <code>/knowledge Title | Content</code> or tap below to publish.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_knowledge:${community.id}`, isAr)] }
  };
}

function renderExpertsView(
  community: Community,
  actor: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const webExpertsUrl = `${appUrl}/?tab=member&subtab=experts`;
  const { experts } = listBotCommunityExperts(community);
  const topExperts = experts.slice(0, 5);

  const lines = topExperts.map(({ profile, member }, idx) => {
    const name = member?.name || profile.memberId;
    const skills = (profile.declaredSkills || []).slice(0, 4).join(', ') || (isAr ? 'استشارات عامة' : 'General mentoring');
    const slots = (profile.availableSlots || []).slice(0, 3).join(' | ') || (isAr ? 'مرن حسب التنسيق' : 'Flexible schedule');
    const isMe = actor && profile.memberId === actor.id;
    return `${idx + 1}. <b>${escapeHtml(name)}</b>${isMe ? (isAr ? ' <i>(أنت)</i>' : ' <i>(You)</i>') : ''}\n   🛠 ${escapeHtml(skills)}\n   🕒 ${escapeHtml(slots)} (${profile.availableHoursPerWeek}h/wk)`;
  });

  const actionRows: any[][] = [];
  if (actor) {
    topExperts
      .filter(({ profile }) => profile.memberId !== actor.id)
      .slice(0, 4)
      .forEach(({ profile, member }) => {
        actionRows.push([
          {
            text: isAr ? `📅 حجز جلسة: ${shortLabel(member?.name || 'خبير', 22)}` : `📅 Book 1:1: ${shortLabel(member?.name || 'Expert', 22)}`,
            callback_data: safeCallbackData(`exp_book:${profile.id}`)
          }
        ]);
      });
    actionRows.push([
      {
        text: isAr ? '👨‍🏫 نشر / تعديل ملفي كخبير' : '👨‍🏫 Publish / Edit My Expert Profile',
        callback_data: 'exp_pub'
      }
    ]);
  }
  if (webExpertsUrl.startsWith('https://')) {
    actionRows.push([{ text: isAr ? '🌐 فتح صفحة الخبراء على الويب' : '🌐 Open Experts on Web', url: webExpertsUrl }]);
  }

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      topExperts.length > 0
        ? isAr
          ? `👨‍🏫 <b>خبراء وساعات الإرشاد — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
          : `👨‍🏫 <b>Community Experts & Office Hours — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`
        : isAr
        ? `👨‍🏫 <b>خبراء المجتمع — ${escapeHtml(community.name)}</b>\n\nلا يوجد خبراء منشورون بعد. اضغط <b>نشر ملفي كخبير</b> أدناه أو استخدم <code>/experts publish</code>.`
        : `👨‍🏫 <b>Community Experts — ${escapeHtml(community.name)}</b>\n\nNo expert profiles published yet. Tap <b>Publish My Expert Profile</b> below or send <code>/experts publish</code>.`,
    parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [...actionRows, ...buildNavFooter(hubLink, `menu_experts:${community.id}`, isAr)] }
  };
}

function renderDiscoverView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser?.id || 'guest');
  if (!state || !state.settings.enabled) {
    return {
      method: editMessageId ? 'editMessageText' : 'sendMessage',
      chat_id: chatId,
      message_id: editMessageId,
      text: isAr
        ? `ℹ️ طبقة Discover & Play معطلة حالياً في إعدادات ${escapeHtml(community.name)}.`
        : `ℹ️ Discover & Play is currently paused by ${escapeHtml(community.name)} settings.`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  const questTitle = isAr ? state.todaysQuest.titleAr : state.todaysQuest.title;
  const qotdText = isAr ? state.qotd.prompt.promptAr || state.qotd.prompt.prompt : state.qotd.prompt.prompt;
  const checkInStatus = state.myCheckInToday
    ? isAr
      ? `✅ تم تسجيل حضور اليوم (السلسلة: ${state.myStreakCount})`
      : `✅ Checked in today (Streak: ${state.myStreakCount})`
    : isAr
    ? `☀️ لم يُسجل بعد (السلسلة: ${state.myStreakCount})`
    : `☀️ Not checked in yet (Streak: ${state.myStreakCount})`;

  const lines = [
    `✨ <b>${escapeHtml(community.name)} — ${isAr ? 'اكتشف والعب (Discover & Play)' : 'Discover & Play'}</b>`,
    ``,
    `• <b>${isAr ? 'الحضور اليومي' : 'Daily Check-in'}</b>: ${checkInStatus}`,
    `• <b>${isAr ? 'مهمة اليوم' : "Today's Quest"}</b>: ${state.todaysQuest.completed ? '✅ ' : '🎯 '}${escapeHtml(questTitle)}`,
    `• <b>${isAr ? 'الشارات المكتسبة' : 'Earned Badges'}</b>: 🏅 ${state.myEarnedBadges.length} | <b>${isAr ? 'شكر مستلم' : 'Kudos'}</b>: ${state.weeklyRecap.kudosReceived}`,
    `• <b>${isAr ? 'أثر المجتمع' : 'Community Impact'}</b>: ${state.impactCounter.verifiedContributions} ${isAr ? 'مساهمة موثقة' : 'verified work'} · ${state.impactCounter.completedTasks} ${isAr ? 'مهام' : 'tasks'}`,
    state.settings.skillOfTheWeek
      ? `• <b>${isAr ? 'مهارة الأسبوع' : 'Skill of the Week'}</b>: ${escapeHtml(state.settings.skillOfTheWeek)}`
      : '',
    ``,
    `💬 <b>${isAr ? 'سؤال اليوم' : 'Question of the Day'}:</b>\n<i>${escapeHtml(qotdText)}</i>`
  ].filter(Boolean);

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text: lines.join('\n'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [
          { text: isAr ? '☀️ تسجيل حضور' : '☀️ Check In', callback_data: 'dexp_checkin' },
          { text: isAr ? '🎯 إكمال مهمة اليوم' : '🎯 Verify Quest', callback_data: 'dexp_quest' }
        ],
        [
          { text: isAr ? '💬 إجابة سؤال اليوم' : '💬 Answer QOTD', callback_data: 'dexp_qotd' },
          { text: isAr ? '🙏 إرسال شكر (Kudos)' : '🙏 Give Kudos', callback_data: 'dexp_kudos' }
        ],
        [
          { text: isAr ? '🏆 المتصدرون' : '🏆 Leaderboard', callback_data: 'dexp_lb' },
          { text: isAr ? '🔥 التحديات' : '🔥 Challenges', callback_data: 'dexp_chl' }
        ],
        [
          { text: isAr ? '🤝 تعارف مهني أسبوعي' : '🤝 Meet Someone', callback_data: 'dexp_meet' }
        ],
        ...buildNavFooter(hubLink, `menu_discover:${community.id}`, isAr)
      ]
    }
  };
}

function renderDiscoverLeaderboardView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser?.id || 'guest');
  const rows = state?.leaderboard.weekly || [];
  const textLines =
    rows.length > 0
      ? rows.slice(0, 10).map(
          (e, i) =>
            `${i + 1}. <b>${escapeHtml(e.userName)}</b> — <b>${e.score}</b> ${isAr ? 'نقطة' : 'pts'} (${e.verifiedContributions}✓ ${e.completedTasks}📋 ${e.kudosReceived}🙏)`
        )
      : [
          isAr
            ? 'لا يوجد أعضاء مشتركون (Opt-in) بنتائج موثقة هذا الأسبوع بعد.'
            : 'No opted-in members with verified outcomes this week yet.'
        ];

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      `🏆 <b>${escapeHtml(community.name)} — ${isAr ? 'لوحة الشرف الأسبوعية (اختيارية وموثقة)' : 'Weekly Verified Leaderboard (Opt-In)'}</b>\n\n` +
      textLines.join('\n') +
      `\n\n<i>${isAr ? 'تُحتسب فقط المساهمات الموثقة والمهام المكتملة والشكر المرتبط بعمل حقيقي.' : 'Weighted strictly by verified contributions, completed tasks, and peer-linked kudos.'}</i>`,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        [{ text: isAr ? '✨ العودة لاكتشف والعب' : '✨ Back to Discover & Play', callback_data: `menu_discover:${community.id}` }],
        ...buildNavFooter(hubLink, 'dexp_lb', isAr)
      ]
    }
  };
}

function renderDiscoverChallengesView(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser?.id || 'guest');
  const challenges = state?.challenges || [];
  const rows: any[][] = [];
  const lines = challenges.slice(0, 5).map((entry) => {
    const ch = entry.challenge;
    const title = isAr && ch.titleAr ? ch.titleAr : ch.title;
    if (!entry.joined && linkedUser) {
      rows.push([
        {
          text: isAr ? `➕ انضمام: ${shortLabel(title, 22)}` : `➕ Join: ${shortLabel(title, 22)}`,
          callback_data: safeCallbackData(`dexp_join:${ch.id}`)
        }
      ]);
    }
    return `• <b>${escapeHtml(title)}</b> [${ch.mode}/${ch.schedule}]\n  ${isAr ? 'التقدم' : 'Progress'}: <code>${entry.currentProgress}/${ch.targetCount}</code> (${entry.progressPct}%) ${entry.joined ? (isAr ? '✅ مشترك' : '✅ Joined') : ''}`;
  });

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      `🔥 <b>${escapeHtml(community.name)} — ${isAr ? 'تحديات المجتمع' : 'Community Challenges'}</b>\n\n` +
      (lines.length > 0 ? lines.join('\n\n') : isAr ? 'لا توجد تحديات نشطة حالياً.' : 'No active challenges right now.'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        ...rows,
        [{ text: isAr ? '✨ العودة لاكتشف والعب' : '✨ Back to Discover & Play', callback_data: `menu_discover:${community.id}` }],
        ...buildNavFooter(hubLink, 'dexp_chl', isAr)
      ]
    }
  };
}

function renderDiscoverKudosPickerView(
  community: Community,
  linkedUser: User,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser.id);
  const candidates = (state?.kudosLinkableEntities || []).slice(0, 5);
  const rows: any[][] = candidates.map((item) => [
    {
      text: shortLabel(`🙏 ${item.recipientName}: ${item.title}`, 34),
      callback_data: safeCallbackData(`dexp_kudos_ent:${item.type}:${item.id}`)
    }
  ]);

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text:
      `🙏 <b>${isAr ? 'إرسال شكر مرتبط بعمل حقيقي (Kudos)' : 'Give Peer Kudos (Linked to Verified Work)'}</b>\n\n` +
      (candidates.length > 0
        ? isAr
          ? 'اختر مساهمة أو مهمة أو عرضاً ساعدك فيه عضو في هذا المجتمع:'
          : 'Select a real contribution, task, offer, or outcome below to thank the member involved:'
        : isAr
        ? 'لا توجد أعمال مكتملة أو مساهمات لعضو آخر في هذا المجتمع بعد. عند مساعدة عضو لك في طلب أو مهمة ستظهر هنا.'
        : 'No work items involving another community member exist yet. Once someone helps on a request, task, or contribution, it will appear here.'),
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        ...rows,
        [{ text: isAr ? '✨ العودة لاكتشف والعب' : '✨ Back to Discover & Play', callback_data: `menu_discover:${community.id}` }],
        ...buildNavFooter(hubLink, 'dexp_kudos', isAr)
      ]
    }
  };
}

function renderDiscoverMeetView(
  community: Community,
  linkedUser: User,
  appUrl: string,
  chatId: number | string,
  isAr = false,
  editMessageId?: number
): TelegramReplyPayload {
  const db = getDatabase();
  const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
  const state = buildCommunityExperienceState(community.id, linkedUser.id);
  const match = state?.meetSomeone.currentMatch;
  const rows: any[][] = [];
  let text = `🤝 <b>${isAr ? 'تعارف ومطابقة أسبوعية (Meet Someone)' : 'Weekly Mutual Matching (Meet Someone)'}</b>\n\n`;

  if (!match) {
    text += isAr
      ? 'تفعيل التعارف يتيح اقتراح عضو متوافق أسبوعياً للتعاون. لا يتم كشف الحسابات إلا بعد موافقة الطرفين.'
      : 'Weekly opt-in matching pairs compatible members for collaboration. Handles are shared ONLY after both sides accept.';
    rows.push([{ text: isAr ? '🔍 البحث عن مطابقة الأسبوع' : '🔍 Find Weekly Match', callback_data: 'dexp_meet_find' }]);
  } else {
    text += isAr
      ? `• <b>الشريك المقترح</b>: ${escapeHtml(match.partnerName)}\n• <b>سبب التوافق</b>: ${escapeHtml(match.reason)}\n• <b>الحالة</b>: <code>${match.status}</code>\n`
      : `• <b>Suggested Partner</b>: ${escapeHtml(match.partnerName)}\n• <b>Why matched</b>: ${escapeHtml(match.reason)}\n• <b>Status</b>: <code>${match.status}</code>\n`;
    if (match.status === 'matched' && (match.partnerTelegram || match.partnerDiscord)) {
      text += isAr
        ? `\n🎉 <b>تم القبول من الطرفين!</b>\n${match.partnerTelegram ? `• Telegram: @${escapeHtml(match.partnerTelegram)}\n` : ''}${match.partnerDiscord ? `• Discord: @${escapeHtml(match.partnerDiscord)}\n` : ''}`
        : `\n🎉 <b>Mutual Match Confirmed!</b>\n${match.partnerTelegram ? `• Telegram: @${escapeHtml(match.partnerTelegram)}\n` : ''}${match.partnerDiscord ? `• Discord: @${escapeHtml(match.partnerDiscord)}\n` : ''}`;
    } else if (!match.iAccepted && match.status !== 'declined') {
      rows.push([
        { text: isAr ? '✅ موافقة على التعارف' : '✅ Accept Match', callback_data: safeCallbackData(`dexp_meet_acc:${match.id}`) },
        { text: isAr ? '✖️ اعتذار' : '✖️ Decline', callback_data: safeCallbackData(`dexp_meet_dec:${match.id}`) }
      ]);
    }
  }

  return {
    method: editMessageId ? 'editMessageText' : 'sendMessage',
    chat_id: chatId,
    message_id: editMessageId,
    text,
    parse_mode: 'HTML',
    reply_markup: {
      inline_keyboard: [
        ...rows,
        [{ text: isAr ? '✨ العودة لاكتشف والعب' : '✨ Back to Discover & Play', callback_data: `menu_discover:${community.id}` }],
        ...buildNavFooter(hubLink, 'dexp_meet', isAr)
      ]
    }
  };
}

export function resolveMiniAppAgentInput(params: {
  rawText: string;
  actorKey: string;
  chatKey: string;
}): { effectiveText: string; activeWizardFlow?: string; matchedIntent?: string } {
  const trimmed = String(params.rawText || '').trim();
  if (!trimmed) {
    return { effectiveText: '/hub', matchedIntent: 'empty_hub' };
  }

  const activeState = dbOperations.getBotConversationState('telegram', params.actorKey, params.chatKey);
  const inWizard = Boolean(
    activeState &&
      activeState.flow !== 'active_community' &&
      activeState.step &&
      activeState.step !== 'selected'
  );

  // Allow explicit cancel words even during a wizard
  if (/^(cancel|abort|stop|reset|إلغاء|الغاء|إلغاء العملية|توقف)$/i.test(trimmed)) {
    return { effectiveText: '/cancel', activeWizardFlow: activeState?.flow, matchedIntent: 'cancel' };
  }

  // If user is mid-wizard, forward plain text directly to active wizard step (unless they explicitly entered a /command)
  if (inWizard && !trimmed.startsWith('/')) {
    return { effectiveText: trimmed, activeWizardFlow: activeState?.flow };
  }

  if (trimmed.startsWith('/')) {
    return { effectiveText: trimmed, activeWizardFlow: activeState?.flow };
  }

  const normalized = trimmed.toLowerCase().replace(/[؟?!.]+$/g, '').trim();

  // Quick help / greeting
  if (
    /^(hi|hello|hey|help|commands|menu|start|bot|agent|السلام عليكم|مرحبا|أهلا|اهلا|مساعدة|الاوامر|الأوامر|ابدأ|القائمة|توجيه)$/i.test(
      normalized
    ) ||
    /(what can you do|show commands|قائمة الأوامر|اعرض الأوامر)/i.test(normalized)
  ) {
    return { effectiveText: '/help', matchedIntent: 'help' };
  }

  if (/^(hub|home|main|main menu|overview|المركز|الرئيسية|المركز الرئيسي|الرئيسيه)$/i.test(normalized)) {
    return { effectiveText: '/hub', matchedIntent: 'hub' };
  }

  if (/^(switch|switch community|switch group|switch server|تبديل|تبديل المجموعة|تبديل المجتمع|تغيير المجموعة|غير الخادم)$/i.test(normalized)) {
    return { effectiveText: '/switch', matchedIntent: 'switch' };
  }

  // Inline create help request with title (e.g. "new request Fix login bug" or "طلب مساعدة مراجعة العقد")
  const inlineReqMatch = trimmed.match(
    /^(?:new\s+request|create\s+request|help\s+request|need\s+help(?:\s+with)?|ask\s+help|طلب\s+مساعدة(?:\s+في)?|طلب\s+جديد|اطلب\s+مساعدة(?:\s+في)?|أحتاج\s+مساعدة(?:\s+في)?|احتاج\s+مساعدة(?:\s+في)?)\s*[:\-]?\s*(.+)$/i
  );
  if (inlineReqMatch && inlineReqMatch[1] && inlineReqMatch[1].trim().length >= 4) {
    return { effectiveText: `/help_request ${inlineReqMatch[1].trim()}`, matchedIntent: 'create_help_request' };
  }

  if (
    /^(new\s+request|create\s+request|help\s+request|need\s+help|ask\s+for\s+help|طلب\s+مساعدة|طلب\s+جديد|أحتاج\s+مساعدة|احتاج\s+مساعدة)$/i.test(
      normalized
    )
  ) {
    return { effectiveText: '/help_request', matchedIntent: 'wizard_help_request' };
  }

  if (
    /^(requests|open\s+requests|help\s+requests|needs|needsignal|show\s+requests|الطلبات|طلبات|طلبات\s+المساعدة|اعرض\s+الطلبات)$/i.test(
      normalized
    )
  ) {
    return { effectiveText: '/requests', matchedIntent: 'requests' };
  }

  if (/^(offers|review\s+offers|my\s+offers|العروض|عروض|عروض\s+المساعدة|مراجعة\s+العروض)$/i.test(normalized)) {
    return { effectiveText: '/offers', matchedIntent: 'offers' };
  }

  if (/^(my\s*tasks|assigned\s*tasks|my\s+todo|مهامي|مهامى|المهام\s+المسندة)$/i.test(normalized)) {
    return { effectiveText: '/mytasks', matchedIntent: 'mytasks' };
  }

  if (/^(tasks|questloop|open\s+tasks|show\s+tasks|المهام|مهام|اعرض\s+المهام)$/i.test(normalized)) {
    return { effectiveText: '/tasks', matchedIntent: 'tasks' };
  }

  if (
    /^(my\s+contributions|contributions|work\s+history|مساهماتي|مساهماتى|المساهمات|سجل\s+المساهمات)$/i.test(normalized)
  ) {
    return { effectiveText: '/mycontributions', matchedIntent: 'mycontributions' };
  }

  if (
    /^(log\s+contribution|submit\s+contribution|submit\s+evidence|add\s+evidence|submit\s+proof|تسليم\s+مساهمة|تسجيل\s+مساهمة|إثبات\s+مساهمة|ارسل\s+مساهمة|تقديم\s+دليل)$/i.test(
      normalized
    )
  ) {
    return { effectiveText: '/contribution', matchedIntent: 'wizard_contribution' };
  }

  if (/^(commitments|my\s+commitments|promises|promisegraph|التزاماتي|التزاماتى|الالتزامات|وعودي)$/i.test(normalized)) {
    return { effectiveText: '/commitments', matchedIntent: 'commitments' };
  }

  if (/^(new\s+poll|create\s+poll|start\s+poll|استطلاع\s+جديد|إنشاء\s+تصويت|انشاء\s+تصويت|تصويت\s+جديد)$/i.test(normalized)) {
    return { effectiveText: '/poll', matchedIntent: 'wizard_poll' };
  }

  if (/^(polls|vote|voting|decisions|الاستطلاعات|استطلاعات|التصويت|تصويت|القرارات)$/i.test(normalized)) {
    return { effectiveText: '/polls', matchedIntent: 'polls' };
  }

  if (/^(events|rsvp|upcoming\s+events|الفعاليات|فعاليات|الاحداث|الأحداث|الحضور)$/i.test(normalized)) {
    return { effectiveText: '/events', matchedIntent: 'events' };
  }

  if (/^(notifications|inbox|alerts|messages|الاشعارات|الإشعارات|الوارد|صندوق\s+الوارد|التنبيهات)$/i.test(normalized)) {
    return { effectiveText: '/notifications', matchedIntent: 'notifications' };
  }

  if (/^(passport|my\s+passport|skills|badges|جوازي|جوازى|جواز\s+العضو|مهاراتي|الجواز)$/i.test(normalized)) {
    return { effectiveText: '/passport', matchedIntent: 'passport' };
  }

  if (/^(portfolio|outcomes|my\s+portfolio|سجل\s+المخرجات|المخرجات|اعمالي|أعمالي|ملفي)$/i.test(normalized)) {
    return { effectiveText: '/portfolio', matchedIntent: 'portfolio' };
  }

  if (/^(trust|trustgraph|attestations|الشهادات|الثقة|شهادات\s+الثقة)$/i.test(normalized)) {
    return { effectiveText: '/trust', matchedIntent: 'trust' };
  }

  if (/^(disputes|open\s+dispute|file\s+dispute|النزاعات|نزاع|الشكاوى|رفع\s+نزاع)$/i.test(normalized)) {
    return { effectiveText: '/disputes', matchedIntent: 'disputes' };
  }

  if (/^(shield|moderation|safety|الحماية|درع\s+الحماية|الرقابة)$/i.test(normalized)) {
    return { effectiveText: '/shield', matchedIntent: 'shield' };
  }

  const inlineKnwMatch = trimmed.match(/^(?:knowledge|search\s+knowledge|kb|المعرفة|ابحث\s+في\s+المعرفة)\s+(.+)$/i);
  if (inlineKnwMatch && inlineKnwMatch[1]) {
    return { effectiveText: `/knowledge ${inlineKnwMatch[1].trim()}`, matchedIntent: 'knowledge' };
  }

  if (/^(knowledge|kb|docs|guides|source\s+cards|المعرفة|قاعدة\s+المعرفة|المصادر|الادلة|الأدلة)$/i.test(normalized)) {
    return { effectiveText: '/knowledge', matchedIntent: 'knowledge' };
  }

  if (/^(experts|mentors|office\s+hours|book\s+expert|الخبراء|الخبير|حجز\s+خبير|ساعات\s+الارشاد|ساعات\s+الإرشاد)$/i.test(normalized)) {
    return { effectiveText: '/experts', matchedIntent: 'experts' };
  }

  if (/^(new\s+event|create\s+event|schedule\s+event|فعالية\s+جديدة|انشاء\s+فعالية|إنشاء\s+فعالية|حدث\s+جديد)$/i.test(normalized)) {
    return { effectiveText: '/event_create', matchedIntent: 'wizard_event_create' };
  }

  if (/^(info|community\s+info|about|rules|معلومات|معلومات\s+المجتمع|عن\s+المجتمع|القوانين)$/i.test(normalized)) {
    return { effectiveText: '/info', matchedIntent: 'info' };
  }

  if (/^(status|bot\s+status|sync\s+status|الحالة|حالة\s+البوت|حالة\s+الربط)$/i.test(normalized)) {
    return { effectiveText: '/status', matchedIntent: 'status' };
  }

  if (/^(discover|play|gamification|badges|challenges|اكتشف|اكتشف\s+والعب|الشارات|التحديات)$/i.test(normalized)) {
    return { effectiveText: '/discover', matchedIntent: 'discover' };
  }

  if (/^(check\s*-?\s*in|daily\s+check\s*-?\s*in|حضور|تسجيل\s+حضور|حضور\s+اليوم)$/i.test(normalized)) {
    return { effectiveText: '/checkin', matchedIntent: 'checkin' };
  }

  if (/^(qotd|question\s+of\s+the\s+day|سؤال\s+اليوم)$/i.test(normalized)) {
    return { effectiveText: '/qotd', matchedIntent: 'qotd' };
  }

  if (/^(kudos|give\s+kudos|thank\s+you|شكر|ارسال\s+شكر|إرسال\s+شكر)$/i.test(normalized)) {
    return { effectiveText: '/kudos', matchedIntent: 'kudos' };
  }

  if (/^(leaderboard|ranking|top\s+contributors|المتصدرون|لوحة\s+الشرف|الترتيب)$/i.test(normalized)) {
    return { effectiveText: '/leaderboard', matchedIntent: 'leaderboard' };
  }

  return { effectiveText: trimmed };
}

export async function processTelegramUpdate(
  rawBody: any,
  env: CloudflareEnv,
  options?: TelegramProcessOptions
): Promise<TelegramReplyPayload> {
  const reply = await processTelegramUpdateCore(rawBody, env, options);
  const incomingChat = rawBody?.message?.chat?.id ?? rawBody?.edited_message?.chat?.id ?? rawBody?.callback_query?.message?.chat?.id;
  const incomingThreadId: number | undefined =
    rawBody?.message?.message_thread_id ??
    rawBody?.edited_message?.message_thread_id ??
    rawBody?.callback_query?.message?.message_thread_id;
  if (
    incomingThreadId &&
    reply.method === 'sendMessage' &&
    !reply.message_thread_id &&
    incomingChat !== undefined &&
    String(reply.chat_id) === String(incomingChat)
  ) {
    return { ...reply, message_thread_id: Number(incomingThreadId) };
  }
  return reply;
}

async function processTelegramUpdateCore(
  rawBody: any,
  env: CloudflareEnv,
  options?: TelegramProcessOptions
): Promise<TelegramReplyPayload> {
  const startedAt = Date.now();
  await ensureDatabaseHydrated(env);
  const db = getDatabase();
  const appUrl = getVerifiedAppUrl(env);
  const token = options?.suppressExternalSideEffects ? '' : (env.TELEGRAM_BOT_TOKEN || '').trim();
  const botUsername = (env.TELEGRAM_BOT_USERNAME || 'CommunityOutcomeBot').replace(/^@/, '');

  // -1. Handle Inline Mode queries (strictly public communities, active challenges, events, verified outcomes & public passports)
  if (rawBody?.inline_query) {
    const iq = rawBody.inline_query;
    const inlineQueryId = String(iq.id || '').trim();
    const queryText = String(iq.query || '').trim().toLowerCase();
    const langCode = String(iq.from?.language_code || '').toLowerCase();
    const isIqAr = langCode.startsWith('ar') || /[\u0600-\u06FF]/.test(queryText);
    const matchesQuery = (...fields: (string | undefined)[]) => {
      if (!queryText) return true;
      return fields.some((f) => (f || '').toLowerCase().includes(queryText));
    };

    const results: Record<string, any>[] = [];
    const publicCommunities = (db.communities || []).filter(isCommunityPubliclyDiscoverable);
    const publicCommIds = new Set(publicCommunities.map((c) => c.id));

    for (const comm of publicCommunities) {
      if (results.length >= 15) break;
      if (!matchesQuery(comm.name, comm.slug, comm.category, comm.description)) continue;
      const summary = buildPublicCommunitySummary(db, comm.slug || comm.id, appUrl, botUsername);
      if (!summary) continue;
      const slugOrId = comm.slug || comm.id;
      const pageUrl = `${appUrl}/community/${encodeURIComponent(slugOrId)}`;
      results.push({
        type: 'article',
        id: `com_${comm.id}`.slice(0, 64),
        title: `🌐 ${comm.name}`,
        description: `${summary.memberCount} ${isIqAr ? 'عضو' : 'members'} · ${summary.verifiedOutcomesCount} ${isIqAr ? 'نتيجة موثقة' : 'outcomes'} — ${comm.category}`,
        url: pageUrl,
        input_message_content: {
          message_text:
            `🌐 <b>${escapeHtml(comm.name)}</b>\n` +
            `${escapeHtml((comm.description || '').slice(0, 180))}\n\n` +
            `👥 ${summary.memberCount} ${isIqAr ? 'أعضاء موثقون' : 'verified members'} · ✨ ${summary.verifiedOutcomesCount} ${isIqAr ? 'نتائج موثقة' : 'verified outcomes'}\n` +
            `<a href="${escapeHtml(pageUrl)}">${isIqAr ? 'عرض صفحة المجتمع' : 'Open Community Page'}</a>`,
          parse_mode: 'HTML'
        },
        reply_markup: {
          inline_keyboard: [
            [
              { text: isIqAr ? '🌐 صفحة المجتمع' : '🌐 View Community', url: pageUrl },
              { text: isIqAr ? '🚀 افتح في البوت' : '🚀 Open in Bot', url: `https://t.me/${botUsername}?start=com_${comm.slug}` }
            ]
          ]
        }
      });
    }

    for (const ch of (db.communityChallenges || []).filter((x) => x.status === 'active' && publicCommIds.has(x.communityId))) {
      if (results.length >= 25) break;
      if (!matchesQuery(ch.title, ch.titleAr, ch.description, ch.metric)) continue;
      const chSummary = buildPublicChallengeSummary(db, ch.id, appUrl, botUsername);
      if (!chSummary) continue;
      const chUrl = `${appUrl}/challenge/${encodeURIComponent(ch.id)}`;
      results.push({
        type: 'article',
        id: `chl_${ch.id}`.slice(0, 64),
        title: `🏆 ${isIqAr && ch.titleAr ? ch.titleAr : ch.title}`,
        description: `${chSummary.communityName} · ${chSummary.progressPct}% (${chSummary.currentProgress}/${chSummary.targetCount})`,
        url: chUrl,
        input_message_content: {
          message_text:
            `🏆 <b>${escapeHtml(isIqAr && ch.titleAr ? ch.titleAr : ch.title)}</b>\n` +
            `🏘 ${escapeHtml(chSummary.communityName)}\n` +
            `📊 ${isIqAr ? 'التقدم' : 'Progress'}: <b>${chSummary.currentProgress}/${chSummary.targetCount} (${chSummary.progressPct}%)</b> · 👥 ${chSummary.participantCount}\n` +
            `${escapeHtml((ch.description || '').slice(0, 160))}\n\n` +
            `<a href="${escapeHtml(chUrl)}">${isIqAr ? 'مشاركة التحدي' : 'View Challenge'}</a>`,
          parse_mode: 'HTML'
        },
        reply_markup: {
          inline_keyboard: [
            [
              { text: isIqAr ? '🏆 عرض التحدي' : '🏆 View Challenge', url: chUrl },
              { text: isIqAr ? '🚀 شارك في البوت' : '🚀 Open in Bot', url: `https://t.me/${botUsername}?start=chl_${ch.id}` }
            ]
          ]
        }
      });
    }

    const nowMs = Date.now();
    for (const ev of (db.events || []).filter((e) => publicCommIds.has(e.communityId) && (Date.parse(e.date || '') || 0) >= nowMs - 86400000)) {
      if (results.length >= 30) break;
      const comm = publicCommunities.find((c) => c.id === ev.communityId);
      if (!comm || !matchesQuery(ev.title, ev.description, ev.location, comm.name)) continue;
      const commUrl = `${appUrl}/community/${encodeURIComponent(comm.slug)}`;
      results.push({
        type: 'article',
        id: `evt_${ev.id}`.slice(0, 64),
        title: `📅 ${ev.title}`,
        description: `${comm.name} · ${new Date(ev.date).toLocaleDateString()} · ${ev.location}`,
        url: commUrl,
        input_message_content: {
          message_text:
            `📅 <b>${escapeHtml(ev.title)}</b>\n` +
            `🏘 ${escapeHtml(comm.name)} · 📍 ${escapeHtml(ev.location)}\n` +
            `🗓 ${new Date(ev.date).toLocaleDateString()} · 👥 ${ev.rsvps?.length || 0} RSVP\n` +
            `<a href="${escapeHtml(commUrl)}">${isIqAr ? 'عرض المجتمع والفعاليات' : 'View Community'}</a>`,
          parse_mode: 'HTML'
        }
      });
    }

    for (const o of (db.outcomes || []).filter((x) => x.shareable && x.confirmationStatus === 'verified' && publicCommIds.has(x.communityId))) {
      if (results.length >= 35) break;
      if (!matchesQuery(o.objective, o.deliveredResult)) continue;
      const outUrl = `${appUrl}/outcome/${encodeURIComponent(o.id)}`;
      results.push({
        type: 'article',
        id: `out_${o.id}`.slice(0, 64),
        title: `✨ ${o.objective}`,
        description: (o.deliveredResult || '').slice(0, 100),
        url: outUrl,
        input_message_content: {
          message_text:
            `✨ <b>${escapeHtml(o.objective)}</b>\n` +
            `${escapeHtml((o.deliveredResult || '').slice(0, 200))}\n` +
            `✅ <a href="${escapeHtml(outUrl)}">${isIqAr ? 'شهادة النتيجة الموثقة' : 'Verified Outcome Certificate'}</a>`,
          parse_mode: 'HTML'
        }
      });
    }

    for (const u of (db.users || []).filter(isPassportPubliclyVisible)) {
      if (results.length >= 40) break;
      const displayName = u.passport?.displayName || u.name;
      const skillNames = (u.passport?.skills || []).map((s) => s.name).join(' ');
      if (!matchesQuery(displayName, u.passport?.biography, skillNames)) continue;
      const passportUrl = `${appUrl}/p/${encodeURIComponent(u.id)}`;
      const verifiedCount = (db.contributions || []).filter(
        (c) => c.memberId === u.id && c.reviewStatus === 'verified' && c.sharingValidity !== false
      ).length;
      results.push({
        type: 'article',
        id: `usr_${u.id}`.slice(0, 64),
        title: `🪪 ${displayName}`,
        description: `${verifiedCount} ${isIqAr ? 'مساهمة موثقة' : 'verified contributions'}`,
        url: passportUrl,
        input_message_content: {
          message_text:
            `🪪 <b>${escapeHtml(displayName)}</b>\n` +
            `✅ ${verifiedCount} ${isIqAr ? 'مساهمات موثقة' : 'verified contributions'}\n` +
            `<a href="${escapeHtml(passportUrl)}">${isIqAr ? 'فتح جواز السفر العام' : 'Open Public Passport'}</a>`,
          parse_mode: 'HTML'
        },
        reply_markup: {
          inline_keyboard: [[{ text: isIqAr ? '🪪 عرض الجواز' : '🪪 View Passport', url: passportUrl }]]
        }
      });
    }

    dbOperations.addBotInteractionLog({
      platform: 'telegram',
      externalUserId: iq.from?.id ? String(iq.from.id) : undefined,
      interactionType: 'command',
      actionName: 'inline_query',
      status: 'ok',
      latencyMs: Date.now() - startedAt
    });

    return {
      ok: true,
      method: 'answerInlineQuery',
      inline_query_id: inlineQueryId,
      results,
      cache_time: 15,
      is_personal: false
    };
  }

  // 0. Handle my_chat_member updates (bot added, promoted, demoted, kicked)
  if (rawBody?.my_chat_member) {
    const memberEvt = rawBody.my_chat_member;
    const chat = memberEvt.chat || {};
    const chatId = String(chat.id || '').trim();
    const newStatus = String(memberEvt.new_chat_member?.status || '');
    const inGroup = ['creator', 'administrator', 'member', 'restricted'].includes(newStatus);
    const isAdmin = newStatus === 'creator' || newStatus === 'administrator';
    const perms: string[] = [];
    if (isAdmin) {
      const m = memberEvt.new_chat_member || {};
      if (m.can_delete_messages || newStatus === 'creator') perms.push('can_delete_messages');
      if (m.can_pin_messages || newStatus === 'creator') perms.push('can_pin_messages');
      if (m.can_manage_chat !== false || newStatus === 'creator') perms.push('can_manage_chat');
    }

    dbOperations.updateBotMembershipState({
      platform: 'telegram',
      chatOrServerId: chatId,
      title: chat.title,
      inGroup,
      isAdmin,
      permissions: perms,
      missingPermissions: inGroup && !isAdmin ? ['administrator_status'] : [],
      actorExternalUserId: memberEvt.from?.id ? String(memberEvt.from.id) : undefined
    });

    dbOperations.addBotInteractionLog({
      platform: 'telegram',
      chatId,
      externalUserId: memberEvt.from?.id ? String(memberEvt.from.id) : undefined,
      interactionType: 'membership',
      actionName: `my_chat_member:${newStatus}`,
      status: 'ok',
      latencyMs: Date.now() - startedAt
    });

    if (inGroup && (chat.type === 'group' || chat.type === 'supergroup')) {
      const existingComm = findCommunityForExternalChat(db, 'telegram', chatId);
      if (existingComm) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAdmin
            ? `✅ <b>@${escapeHtml(botUsername)}</b> is active with Administrator permissions in <b>${escapeHtml(existingComm.name)}</b>.`
            : `⚠️ <b>@${escapeHtml(botUsername)}</b> is in this group, but needs <b>Administrator</b> status to verify commands and pin menus cleanly.`,
          parse_mode: 'HTML'
        };
      }
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text:
          `👋 <b>Community OS Bot Added!</b>\n\n` +
          `<b>Fastest way to connect (no codes):</b> Open your private chat with @${escapeHtml(botUsername)} and tap <b>Connect Telegram Group</b> to pick this group directly.\n\n` +
          `<i>Fallback (manual):</i> An admin can generate a <code>CONNECT-TG-XXXX</code> code in Owner Workspace and send <code>/connect CONNECT-TG-XXXX</code>.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              {
                text: '🔗 Connect Group in Bot DM',
                url: `https://t.me/${botUsername}?start=pick_owner_group`
              }
            ]
          ]
        }
      };
    }

    return { ok: true };
  }

  // 0b. Handle chat_member updates (members leaving, being kicked/banned, or joining linked groups)
  if (rawBody?.chat_member) {
    const memberEvt = rawBody.chat_member;
    const chatId = String(memberEvt.chat?.id || '').trim();
    const targetUser = memberEvt.new_chat_member?.user || {};
    const targetExtUid = targetUser.id ? String(targetUser.id) : '';
    const newStatus = String(memberEvt.new_chat_member?.status || '');
    const linkedCommunity = findCommunityForExternalChat(db, 'telegram', chatId);

    if (chatId && targetExtUid) {
      if (newStatus === 'left' || newStatus === 'kicked') {
        dbOperations.revokeExternalMembershipByChatUser(
          'telegram',
          chatId,
          targetExtUid,
          newStatus === 'kicked' ? 'removed' : 'left',
          newStatus === 'kicked' ? 'Removed/kicked from Telegram group' : 'Left Telegram group'
        );
      } else if (['creator', 'administrator', 'member', 'restricted'].includes(newStatus) && linkedCommunity) {
        const linked = resolveLinkedBotUser(db, 'telegram', targetExtUid);
        if (linked) {
          dbOperations.upsertVerifiedGroupMembership({
            userId: linked.id,
            communityId: linkedCommunity.id,
            platform: 'telegram',
            externalChatId: chatId,
            externalUserId: targetExtUid,
            status: 'verified',
            verificationMethod: 'telegram_group_check'
          });
        }
      }
    }

    dbOperations.addBotInteractionLog({
      platform: 'telegram',
      communityId: linkedCommunity?.id,
      chatId,
      externalUserId: targetExtUid || undefined,
      interactionType: 'membership',
      actionName: `chat_member:${newStatus || 'unknown'}`,
      status: 'ok',
      latencyMs: Date.now() - startedAt
    });
    return { ok: true };
  }

  // 1. Handle Inline Button Callback Queries
  if (rawBody?.callback_query) {
    const cb = rawBody.callback_query;
    const cbChatId = cb.message?.chat?.id;
    const cbMsgId: number | undefined = cb.message?.message_id;
    const cbData = String(cb.data || '');
    const cbFrom = cb.from || {};
    const telegramUserId = cbFrom.id ? String(cbFrom.id) : '';
    const isAr = detectIsArabic(cb.message?.text, cbFrom.language_code);
    const isGroupChat = cb.message?.chat?.type === 'group' || cb.message?.chat?.type === 'supergroup';
    const trustedMiniAppUser = options?.trustedMiniAppUserId
      ? db.users.find((u) => u.id === options.trustedMiniAppUserId) || null
      : null;
    const linkedUser = trustedMiniAppUser || resolveLinkedBotUser(db, 'telegram', telegramUserId);
    const community = resolveActiveCommunity(isGroupChat, cbChatId, linkedUser, options?.selectedCommunityId);

    const logCallback = (status: 'ok' | 'rejected' | 'error', errorMessage?: string) => {
      dbOperations.addBotInteractionLog({
        platform: 'telegram',
        communityId: community?.id,
        externalUserId: telegramUserId,
        userId: linkedUser?.id,
        chatId: String(cbChatId || ''),
        interactionType: 'callback',
        actionName: cbData.split(':')[0] || cbData,
        status,
        errorMessage,
        latencyMs: Date.now() - startedAt
      });
    };

    // Multi-tenant isolation in groups
    if (isGroupChat && !community) {
      await answerCallback(token, cb.id, isAr ? 'المجموعة غير مربوطة بعد' : 'Group not linked yet', true, env);
      logCallback('rejected', 'Unlinked Telegram group');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `⛔ <b>مجموعة تيليغرام هذه غير مربوطة بأي مجتمع في Community OS بعد.</b>\nيجب على المشرف تشغيل <code>/connect CONNECT-TG-XXXX</code> داخل المجموعة أولاً.`
          : `⛔ <b>This Telegram group is not linked to a Community OS community.</b>\nAn administrator must run <code>/connect CONNECT-TG-XXXX</code> inside this group first.`,
        parse_mode: 'HTML'
      };
    }

    // Handle native Telegram Chat Picker owner confirmation callbacks BEFORE !community guard
    if (cbData.startsWith('tgpick_')) {
      if (!linkedUser) {
        await answerCallback(token, cb.id, isAr ? 'اربط حسابك أولاً' : 'Link your account first', true, env);
        return buildLinkAccountReply(cbChatId, appUrl, isAr, isAr ? 'ربط مجموعة تيليغرام' : 'Connect Telegram Group');
      }
      if (cbData === 'tgpick_cancel') {
        dbOperations.clearBotConversationState('telegram', linkedUser.id, 'tg_picker', env);
        await answerCallback(token, cb.id, isAr ? 'تم الإلغاء' : 'Cancelled', false, env);
        logCallback('ok');
        return {
          method: cbMsgId ? 'editMessageText' : 'sendMessage',
          chat_id: cbChatId,
          message_id: cbMsgId,
          text: isAr ? 'تم إلغاء عملية ربط المجموعة. لم يتم حذف أو تعديل أي مجتمع.' : 'Group connection cancelled. No existing communities or memberships were modified.',
          parse_mode: 'HTML'
        };
      }

      const pending = getPendingTelegramGroupSelection(linkedUser.id);
      if (!pending) {
        await answerCallback(token, cb.id, isAr ? 'انتهت صلاحية الاختيار' : 'Selection expired', true, env);
        logCallback('rejected', 'No pending chat_shared selection');
        return {
          method: cbMsgId ? 'editMessageText' : 'sendMessage',
          chat_id: cbChatId,
          message_id: cbMsgId,
          text: isAr
            ? '⚠️ انتهت صلاحية اختيار المجموعة. أعد تشغيل <code>/connect_group</code> لاختيارها من جديد.'
            : '⚠️ This group selection expired. Run <code>/connect_group</code> to pick the group again.',
          parse_mode: 'HTML'
        };
      }

      // Re-verify live admin & bot permissions before finalizing (unless suppressed in unit/Mini App sandbox)
      let verifiedPerms = pending.permissions;
      let verifiedBotIsAdmin = pending.botIsAdmin;
      let verifiedTitle = pending.groupTitle;
      if (!options?.suppressExternalSideEffects && (env.TELEGRAM_BOT_TOKEN || '').trim()) {
        const recheck = await inspectTelegramGroupAndMembers(pending.groupChatId, telegramUserId, 'owner', env);
        if (!recheck.ok) {
          await answerCallback(token, cb.id, isAr ? 'فشل التحقق' : 'Verification failed', true, env);
          logCallback('rejected', recheck.failureCode || 'verification_failed');
          return {
            method: cbMsgId ? 'editMessageText' : 'sendMessage',
            chat_id: cbChatId,
            message_id: cbMsgId,
            text: `⛔ <b>${escapeHtml(isAr ? recheck.reasonAr || recheck.reasonEn : recheck.reasonEn)}</b>`,
            parse_mode: 'HTML'
          };
        }
        verifiedPerms = recheck.grantedPermissions;
        verifiedBotIsAdmin = recheck.botIsAdmin;
        if (recheck.chatTitle) verifiedTitle = recheck.chatTitle;
      }

      let targetComm: Community | undefined;
      if (cbData === 'tgpick_new') {
        const created = createOwnedCommunityForExternalLink(
          linkedUser.id,
          verifiedTitle,
          `${verifiedTitle} — connected via Telegram.`
        );
        if (!created.ok) {
          await answerCallback(token, cb.id, created.error.slice(0, 120), true, env);
          logCallback('rejected', 'create_community_blocked');
          return {
            method: cbMsgId ? 'editMessageText' : 'sendMessage',
            chat_id: cbChatId,
            message_id: cbMsgId,
            text: `⚠️ <b>${escapeHtml(created.error)}</b>`,
            parse_mode: 'HTML'
          };
        }
        targetComm = created.community;
      } else if (cbData.startsWith('tgpick_link:')) {
        const targetId = cbData.slice('tgpick_link:'.length).trim();
        targetComm = db.communities.find((c) => c.id === targetId && c.ownerId === linkedUser.id);
        if (!targetComm) {
          await answerCallback(token, cb.id, isAr ? 'المجتمع غير مصرح به' : 'Unauthorized community', true, env);
          logCallback('rejected', 'community_not_owned');
          return { ok: true };
        }
        const ent = verifyCommunityEntitlement(targetComm.id, 'telegram_group_connect', pending.groupChatId);
        if (!ent.allowed) {
          await answerCallback(token, cb.id, (ent.reason || 'Plan limit reached').slice(0, 120), true, env);
          logCallback('rejected', 'entitlement_blocked');
          return {
            method: cbMsgId ? 'editMessageText' : 'sendMessage',
            chat_id: cbChatId,
            message_id: cbMsgId,
            text: `⚠️ <b>${escapeHtml(ent.reason || 'Upgrade required to link another Telegram group.')}</b>`,
            parse_mode: 'HTML'
          };
        }
      } else {
        return { ok: true };
      }

      const connectRes = dbOperations.connectTelegramGroup(
        targetComm.id,
        pending.groupChatId,
        verifiedTitle,
        linkedUser.id,
        { botIsAdmin: verifiedBotIsAdmin, permissions: verifiedPerms }
      );
      if (!connectRes.success) {
        await answerCallback(token, cb.id, (connectRes.message || 'Conflict').slice(0, 120), true, env);
        logCallback('rejected', 'connect_conflict');
        return {
          method: cbMsgId ? 'editMessageText' : 'sendMessage',
          chat_id: cbChatId,
          message_id: cbMsgId,
          text: `⛔ <b>${escapeHtml(connectRes.message || 'Could not link Telegram group.')}</b>`,
          parse_mode: 'HTML'
        };
      }

      dbOperations.upsertVerifiedGroupMembership({
        userId: linkedUser.id,
        communityId: targetComm.id,
        platform: 'telegram',
        externalChatId: pending.groupChatId,
        externalUserId: telegramUserId,
        status: 'verified',
        verificationMethod: 'telegram_group_check'
      });
      dbOperations.clearBotConversationState('telegram', linkedUser.id, 'tg_picker', env);
      await answerCallback(token, cb.id, isAr ? 'تم ربط المجموعة!' : 'Group connected!', false, env);
      logCallback('ok');

      const ownerUrl = `${appUrl}/?tab=owner&communityId=${encodeURIComponent(targetComm.id)}&section=connect`;
      return {
        method: cbMsgId ? 'editMessageText' : 'sendMessage',
        chat_id: cbChatId,
        message_id: cbMsgId,
        text: isAr
          ? `✅ <b>تم التحقق من مجموعة تيليغرام وربطها بنجاح!</b>\n\n` +
            `• المجموعة: <b>${escapeHtml(verifiedTitle)}</b>\n` +
            `• معرف المحادثة الثابت: <code>${escapeHtml(pending.groupChatId)}</code>\n` +
            `• المجتمع: <b>${escapeHtml(targetComm.name)}</b>\n` +
            `• الصلاحيات: <code>${escapeHtml(verifiedPerms.join(', ') || 'can_manage_chat')}</code>`
          : `✅ <b>Telegram Group Verified & Connected!</b>\n\n` +
            `• Group: <b>${escapeHtml(verifiedTitle)}</b>\n` +
            `• Stable Chat ID: <code>${escapeHtml(pending.groupChatId)}</code>\n` +
            `• Community: <b>${escapeHtml(targetComm.name)}</b>\n` +
            `• Verified Rights: <code>${escapeHtml(verifiedPerms.join(', ') || 'can_manage_chat')}</code>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: isAr ? '🧭 فتح لوحة المالك' : '🧭 Open Owner Workspace', url: ownerUrl }],
            [{ text: isAr ? '🚀 فتح Mini App' : '🚀 Open Mini App', url: buildMiniAppDirectUrl(botUsername, targetComm.id, pending.groupChatId) }]
          ]
        }
      };
    }

    // Navigation & Connect Actions
    if (cbData === 'menu_connect') {
      await answerCallback(token, cb.id, isAr ? 'تم فتح دليل الربط' : 'Connection guide opened', false, env);
      const widgetUrl = `${appUrl}/?tab=member&subtab=identity#telegram-connect`;
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: linkedUser
          ? isAr
            ? `✅ معرف تيليغرام الخاص بك (<code>${escapeHtml(telegramUserId)}</code>) مربوط بالفعل بحساب <b>${escapeHtml(linkedUser.name)}</b>.`
            : `✅ Your Telegram ID (<code>${escapeHtml(telegramUserId)}</code>) is already linked to <b>${escapeHtml(linkedUser.name)}</b>.`
          : isAr
          ? `<b>ربط ملفك الشخصي بتيليغرام</b>\n\n` +
            `الخيار 1: <a href="${escapeHtml(widgetUrl)}">تسجيل الدخول عبر تيليغرام (OIDC)</a>\n` +
            `الخيار 2: انسخ رمز <code>OS-XXXX</code> من مساحة العضو وأرسل <code>/connect OS-XXXX</code>`
          : `<b>Link Your Telegram Profile</b>\n\n` +
            `Option 1: <a href="${escapeHtml(widgetUrl)}">Sign in with Telegram (OIDC)</a>\n` +
            `Option 2: Copy code <code>OS-XXXX</code> from Member Space and reply <code>/connect OS-XXXX</code>`,
        parse_mode: 'HTML',
        reply_markup: widgetUrl.startsWith('https://') && !linkedUser
          ? { inline_keyboard: [[{ text: isAr ? '⚡ تسجيل الدخول عبر تيليغرام' : '⚡ Sign in with Telegram', url: widgetUrl }]] }
          : undefined
      };
    }

    if (cbData === 'wiz_cancel') {
      if (telegramUserId && cbChatId !== undefined) {
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(cbChatId), env);
      }
      await answerCallback(token, cb.id, isAr ? 'تم الإلغاء' : 'Cancelled', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr ? '✅ تم إلغاء العملية الحالية.' : '✅ Current wizard cancelled.',
        parse_mode: 'HTML'
      };
    }

    if (
      isGroupChat &&
      community &&
      cbChatId !== undefined &&
      isExternalConnectionPausedForCommunity(community.id, 'telegram', String(cbChatId))
    ) {
      await answerCallback(token, cb.id, isAr ? 'هذا الربط متوقف مؤقتاً' : 'This group connection is paused', true, env);
      logCallback('rejected', 'Paused Telegram group connection');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? '⏸️ اتصال مجموعة تيليغرام هذه متوقف مؤقتاً في إعدادات مساحة عمل المجتمع.'
          : '⏸️ This Telegram group connection is currently paused in the workspace active connection settings.',
        parse_mode: 'HTML'
      };
    }

    if (
      !linkedUser &&
      !cbData.startsWith('menu_requests') &&
      !cbData.startsWith('menu_offer_help') &&
      !cbData.startsWith('menu_tasks') &&
      !cbData.startsWith('menu_events') &&
      !cbData.startsWith('menu_polls') &&
      !cbData.startsWith('menu_knowledge') &&
      !cbData.startsWith('menu_info') &&
      !cbData.startsWith('menu_discover') &&
      !cbData.startsWith('dexp_lb') &&
      !cbData.startsWith('req_view:') &&
      !cbData.startsWith('tsk_view:') &&
      !cbData.startsWith('task_detail:') &&
      cbData !== 'menu_home'
    ) {
      await answerCallback(token, cb.id, isAr ? 'اربط حسابك في Community OS أولاً' : 'Link your Community OS profile first', true, env);
      logCallback('rejected', 'Unlinked user attempted authenticated callback');
      return buildLinkAccountReply(cbChatId, appUrl, isAr);
    }

    // Private DM Privacy Guard for Personal Actions in Public Groups
    if (
      isGroupChat &&
      (cbData === 'menu_mytasks' ||
        cbData === 'menu_passport' ||
        cbData === 'menu_mycontributions' ||
        cbData === 'menu_notifications' ||
        cbData === 'menu_commitments')
    ) {
      const targetKey =
        cbData === 'menu_mytasks'
          ? 'mytasks'
          : cbData === 'menu_mycontributions'
          ? 'mycontributions'
          : cbData === 'menu_notifications'
          ? 'notifications'
          : cbData === 'menu_commitments'
          ? 'commitments'
          : 'passport';
      let dmResult: { ok: boolean; error?: string; needsBotStart?: boolean } = { ok: false };
      if (linkedUser && community) {
        const dmContent =
          targetKey === 'mytasks'
            ? renderPrivateMyTasksText(linkedUser, community, isAr)
            : targetKey === 'mycontributions'
            ? renderPrivateMyContributionsText(linkedUser, community, appUrl, isAr)
            : targetKey === 'notifications'
            ? renderNotificationsText(linkedUser, community, isAr)
            : targetKey === 'commitments'
            ? renderPrivateCommitmentsText(linkedUser, community, isAr)
            : renderPrivatePassportText(linkedUser, community, appUrl, isAr);
        dmResult = await sendTelegramDirectMessage(telegramUserId, dmContent.text, dmContent.buttons, env);
      }
      await answerCallback(
        token,
        cb.id,
        dmResult.ok ? (isAr ? 'تم الإرسال في الخاص' : 'Sent to your private DM') : (isAr ? 'افتح البوت خاصاً أولاً' : 'Open Bot DM & tap Start'),
        false,
        env
      );
      logCallback('ok');
      const subjectLabelAr =
        targetKey === 'mytasks'
          ? 'مهامك الشخصية'
          : targetKey === 'mycontributions'
          ? 'مساهماتك'
          : targetKey === 'notifications'
          ? 'إشعاراتك الخاصة'
          : targetKey === 'commitments'
          ? 'التزاماتك الخاصة'
          : 'جواز العضو الخاص بك';
      const subjectLabelEn =
        targetKey === 'mytasks'
          ? 'personal tasks'
          : targetKey === 'mycontributions'
          ? 'personal contributions'
          : targetKey === 'notifications'
          ? 'private notifications'
          : targetKey === 'commitments'
          ? 'private commitments'
          : 'passport details';
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: dmResult.ok
          ? isAr
            ? `🔒 <b>حماية الخصوصية</b>\nلا يتم نشر ${subjectLabelAr} علناً في المجموعة. تم إرسالها إليك في المحادثة الخاصة مع @${escapeHtml(botUsername)}:`
            : `🔒 <b>Privacy Protected</b>\nPersonal ${subjectLabelEn} are never posted publicly in group chats. Sent to your DM with @${escapeHtml(botUsername)}:`
          : isAr
          ? `🔒 <b>حماية الخصوصية — يلزم بدء محادثة خاصة أولاً</b>\nلإرسال ${subjectLabelAr} إليك في الخاص، افتح @${escapeHtml(botUsername)} واضغط <b>Start / ابدأ</b> أولاً:`
          : `🔒 <b>Privacy Protected — Start Private Chat First</b>\nPersonal ${subjectLabelEn} are never posted in group chats. Open @${escapeHtml(botUsername)} and tap <b>Start</b> first so I can DM you:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: isAr ? '📩 فتح الخاص والضغط على Start' : '📩 Open Private Bot DM (Tap Start)', url: `https://t.me/${botUsername}?start=${targetKey}` }]]
        }
      };
    }

    // Require community context for domain operations
    if (!community) {
      await answerCallback(token, cb.id, linkedUser ? 'No community joined yet' : 'Link profile first', false, env);
      logCallback('rejected', 'No community context');
      return linkedUser
        ? {
            method: 'sendMessage',
            chat_id: cbChatId,
            text: isAr
              ? `أنت غير منضم لأي مجتمع في Community OS بعد. افتح ${escapeHtml(appUrl)} للانضمام أو إنشاء مجتمع.`
              : `You are not a member of any Community OS workspace yet. Open ${escapeHtml(appUrl)} to join or create a community.`,
            parse_mode: 'HTML'
          }
        : buildLinkAccountReply(cbChatId, appUrl, isAr);
    }

    const hubLink = `${appUrl}/l/${getCommunityHubSlug(community, db.links)}`;
    const tgScopeKey =
      isGroupChat && cbChatId !== undefined
        ? `telegram:${String(cbChatId)}`
        : community.telegramConfig?.groupId
        ? `telegram:${community.telegramConfig.groupId}`
        : undefined;

    // Block suspended/removed members from any authenticated or read callbacks in this community
    if (linkedUser && linkedUser.platformRole !== 'platform_admin' && community.ownerId !== linkedUser.id) {
      const existingMem = db.memberships.find((m) => m.communityId === community.id && m.userId === linkedUser.id);
      if (existingMem && !isMembershipActive(existingMem)) {
        const statusMsg = isAr
          ? `⛔ عضويتك في "${community.name}" (${existingMem.status || existingMem.moderationStatus || 'موقوفة'}).`
          : `⛔ Your membership in "${community.name}" is ${existingMem.status || existingMem.moderationStatus || 'revoked'}.`;
        await answerCallback(token, cb.id, statusMsg, true, env);
        logCallback('rejected', 'Suspended or removed member blocked on callback');
        return { method: 'sendMessage', chat_id: cbChatId, text: escapeHtml(statusMsg), parse_mode: 'HTML' };
      }
    }

    const isParticipationCallback =
      cbData === 'menu_new_request' ||
      cbData === 'wiz_hr_confirm' ||
      cbData === 'menu_contribution' ||
      cbData.startsWith('ev_start:') ||
      cbData.startsWith('complete_task:') ||
      cbData === 'wiz_cnt_confirm' ||
      cbData.startsWith('task_vol:') ||
      cbData.startsWith('claim_task:') ||
      cbData.startsWith('offer_req:') ||
      cbData.startsWith('offer_quick:') ||
      cbData.startsWith('rsvp_evt:') ||
      cbData === 'port_add' ||
      cbData === 'trust_new' ||
      cbData.startsWith('att_sign:') ||
      cbData.startsWith('att_disp:') ||
      cbData === 'disp_new' ||
      cbData === 'knw_new' ||
      cbData === 'evt_new';

    if (isParticipationCallback && (linkedUser || telegramUserId)) {
      const mamCbCheck = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: isGroupChat && cbChatId !== undefined ? `telegram:${String(cbChatId)}` : community.telegramConfig?.groupId ? `telegram:${community.telegramConfig.groupId}` : undefined,
        userId: linkedUser?.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamCbCheck.allowed) {
        const capacityMsg = mamCbCheck.memberMessage || MEMBER_CAPACITY_MESSAGE;
        await answerCallback(token, cb.id, capacityMsg, true, env);
        logCallback('rejected', 'Workspace MAM capacity reached');
        return {
          method: 'sendMessage',
          chat_id: cbChatId,
          text: `⚠️ ${escapeHtml(capacityMsg)}`,
          parse_mode: 'HTML'
        };
      }
    }

    if (cbData === 'menu_home') {
      await answerCallback(token, cb.id, isAr ? 'تم تحديث المركز' : 'Hub updated', false, env);
      logCallback('ok');
      return renderHubView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId, isGroupChat, telegramUserId, botUsername);
    }

    if (cbData === 'menu_switch_comm' && linkedUser) {
      const userComms = getUserCommunitiesForBot(db, linkedUser.id);
      await answerCallback(token, cb.id, isAr ? 'اختر المجتمع' : 'Choose community', false, env);
      logCallback('ok');
      return {
        method: cbMsgId ? 'editMessageText' : 'sendMessage',
        chat_id: cbChatId,
        message_id: cbMsgId,
        text: isAr
          ? `🔄 <b>اختر المجتمع أو المجموعة النشطة (${userComms.length})</b>\nالحالي: <b>${escapeHtml(community.name)}</b>`
          : `🔄 <b>Select Active Community / Group (${userComms.length})</b>\nCurrent: <b>${escapeHtml(community.name)}</b>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            ...userComms.slice(0, 8).map((c) => {
              const tag = c.telegramConfig?.groupTitle
                ? `TG: ${c.telegramConfig.groupTitle}`
                : c.discordConfig?.serverName
                  ? `DC: ${c.discordConfig.serverName}`
                  : '';
              return [
                {
                  text: `${c.id === community.id ? '✅ ' : ''}${shortLabel(tag ? `${c.name} (${tag})` : c.name, 34)}`,
                  callback_data: safeCallbackData(`switch_comm:${c.id}`)
                }
              ];
            }),
            ...buildNavFooter(hubLink, undefined, isAr)
          ]
        }
      };
    }

    if (cbData.startsWith('switch_comm:') && linkedUser) {
      const targetId = cbData.slice('switch_comm:'.length);
      const userComms = getUserCommunitiesForBot(db, linkedUser.id);
      const nextComm = userComms.find((c) => c.id === targetId);
      if (!nextComm) {
        await answerCallback(token, cb.id, 'Access denied for this community', true, env);
        logCallback('rejected', 'Unauthorized community switch');
        return { ok: true };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: linkedUser.id,
        chatId: `pref_${cbChatId}`,
        communityId: nextComm.id,
        flow: 'active_community',
        step: 'selected',
        payload: { communityId: nextComm.id },
        ttlMinutes: 60 * 24 * 30
      });
      await answerCallback(token, cb.id, `Switched to ${nextComm.name}`, false, env);
      logCallback('ok');
      return renderHubView(nextComm, linkedUser, appUrl, cbChatId, isAr, cbMsgId, isGroupChat, telegramUserId, botUsername);
    }

    if (
      cbData === 'menu_requests' ||
      cbData.startsWith('menu_requests:') ||
      cbData === 'menu_offer_help' ||
      cbData.startsWith('menu_offer_help:') ||
      cbData.startsWith('req_view:')
    ) {
      if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
        await answerCallback(token, cb.id, 'Help Requests are disabled in bot settings', true, env);
        return { ok: true };
      }
      await answerCallback(token, cb.id, isAr ? 'تم تحميل الطلبات' : 'Requests loaded', false, env);
      logCallback('ok');
      return renderRequestsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_tasks' || cbData.startsWith('menu_tasks:')) {
      if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
        await answerCallback(token, cb.id, 'Tasks are disabled in bot settings', true, env);
        return { ok: true };
      }
      await answerCallback(token, cb.id, isAr ? 'تم تحميل المهام' : 'Tasks loaded', false, env);
      logCallback('ok');
      return renderTasksView(community, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('tsk_view:')) {
      if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
        await answerCallback(token, cb.id, 'Tasks are disabled in bot settings', true, env);
        return { ok: true };
      }
      const taskId = cbData.slice('tsk_view:'.length);
      await answerCallback(token, cb.id, isAr ? 'تم تحميل المهمة' : 'Task loaded', false, env);
      logCallback('ok');
      return renderTaskDetailView(community, taskId, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_events' || cbData.startsWith('menu_events:')) {
      if (!isBotServiceEnabled(community, 'telegram', 'events')) {
        await answerCallback(token, cb.id, 'Events are disabled in bot settings', true, env);
        return { ok: true };
      }
      await answerCallback(token, cb.id, isAr ? 'تم تحميل الفعاليات' : 'Events loaded', false, env);
      logCallback('ok');
      return renderEventsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_info' || cbData.startsWith('menu_info:')) {
      await answerCallback(token, cb.id, isAr ? 'معلومات المجتمع' : 'Community Info', false, env);
      logCallback('ok');
      return renderCommunityInfoView(community, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_mytasks' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'مهامك النشطة' : 'Your active tasks', false, env);
      const view = renderPrivateMyTasksText(linkedUser, community, isAr);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (cbData === 'menu_mycontributions' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'مساهماتك' : 'Your contributions', false, env);
      const view = renderPrivateMyContributionsText(linkedUser, community, appUrl, isAr);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (cbData === 'menu_passport' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'جواز العضو' : 'Your Member Passport', false, env);
      const view = renderPrivatePassportText(linkedUser, community, appUrl, isAr);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (cbData === 'menu_polls' || cbData.startsWith('menu_polls:')) {
      await answerCallback(token, cb.id, isAr ? 'تم تحميل التصويتات' : 'Polls loaded', false, env);
      logCallback('ok');
      return renderPollsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('poll_vote:') && linkedUser) {
      const parts = cbData.split(':');
      const pollId = parts[1];
      const altId = parts[2];
      const poll = db.polls.find((p) => p.id === pollId && p.communityId === community.id);
      if (!poll) {
        await answerCallback(token, cb.id, isAr ? 'الاستطلاع غير موجود' : 'Poll not found', true, env);
        return { ok: true };
      }
      if (poll.status === 'closed') {
        await answerCallback(token, cb.id, isAr ? 'هذا التصويت مغلق بالفعل' : 'Poll is already closed', true, env);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community, {
        autoJoinIfExternalGroup: isGroupChat,
        platform: 'telegram'
      });
      if (!access.ok) {
        await answerCallback(token, cb.id, access.error, true, env);
        return { ok: true };
      }
      const mamPoll = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: isGroupChat && cbChatId !== undefined ? `telegram:${String(cbChatId)}` : community.telegramConfig?.groupId ? `telegram:${community.telegramConfig.groupId}` : undefined,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamPoll.allowed) {
        await answerCallback(token, cb.id, mamPoll.memberMessage || MEMBER_CAPACITY_MESSAGE, true, env);
        return { ok: true };
      }
      dbOperations.castVote(pollId, altId, linkedUser.id);
      await answerCallback(token, cb.id, isAr ? 'تم تسجيل صوتك!' : 'Vote recorded!', false, env);
      logCallback('ok');
      return renderPollsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('poll_close:') && linkedUser) {
      const pollId = cbData.slice('poll_close:'.length);
      const poll = db.polls.find((p) => p.id === pollId && p.communityId === community.id);
      if (!poll) {
        await answerCallback(token, cb.id, isAr ? 'الاستطلاع غير موجود' : 'Poll not found', true, env);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community);
      if (!access.ok || (!access.isStaff && poll.creatorId !== linkedUser.id)) {
        await answerCallback(token, cb.id, isAr ? 'فقط المشرفون أو منشئ الاستطلاع يمكنهم إغلاقه' : 'Only staff or the poll creator can close this poll', true, env);
        return { ok: true };
      }
      dbOperations.closePoll(pollId, linkedUser.id);
      await answerCallback(token, cb.id, isAr ? 'تم إغلاق التصويت' : 'Poll closed', false, env);
      logCallback('ok');
      return renderPollsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('poll_plan:') && linkedUser) {
      const pollId = cbData.slice('poll_plan:'.length);
      const poll = db.polls.find((p) => p.id === pollId && p.communityId === community.id);
      if (!poll) {
        await answerCallback(token, cb.id, isAr ? 'الاستطلاع غير موجود' : 'Poll not found', true, env);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community);
      if (!access.ok || !access.isStaff) {
        await answerCallback(token, cb.id, isAr ? 'فقط المشرفون يمكنهم تحويل التصويت إلى خطة' : 'Only staff can convert polls to execution plans', true, env);
        return { ok: true };
      }
      const conv = dbOperations.convertPollToPlan(
        poll.id,
        linkedUser.id,
        poll.question,
        isAr ? 'خطة تنفيذ معتمدة عبر تصويت تيليغرام' : 'Execution plan converted from Telegram Poll2Plan decision'
      );
      if (!conv) {
        await answerCallback(token, cb.id, 'Failed to convert poll', true, env);
        return { ok: true };
      }
      await answerCallback(token, cb.id, isAr ? 'تم إنشاء خطة التنفيذ!' : 'Execution plan created!', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `✅ <b>تم تحويل التصويت إلى خطة تنفيذ!</b>\n\n• <b>الخطة</b>: ${escapeHtml(conv.plan.title)}\n• <b>المعرّف</b>: <code>${escapeHtml(conv.plan.id)}</code>`
          : `✅ <b>Poll Converted to Execution Plan!</b>\n\n• <b>Plan</b>: ${escapeHtml(conv.plan.title)}\n• <b>Plan ID</b>: <code>${escapeHtml(conv.plan.id)}</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_polls:${community.id}`, isAr) }
      };
    }

    if ((cbData === 'menu_offers' || cbData.startsWith('menu_offers:')) && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'تم تحميل العروض' : 'Offers loaded', false, env);
      logCallback('ok');
      return renderOffersView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_notifications' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'الإشعارات' : 'Notifications', false, env);
      const view = renderNotificationsText(linkedUser, community, isAr);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (cbData === 'notif_read_all' && linkedUser) {
      db.notifications.filter((n) => n.userId === linkedUser.id && !n.read).forEach((n) => {
        dbOperations.markNotificationRead(n.id);
      });
      await answerCallback(token, cb.id, isAr ? 'تم تعليم الكل كمقروء' : 'Marked all read', false, env);
      const view = renderNotificationsText(linkedUser, community, isAr);
      logCallback('ok');
      return {
        method: cbMsgId ? 'editMessageText' : 'sendMessage',
        chat_id: cbChatId,
        message_id: cbMsgId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
      };
    }

    if (cbData === 'menu_commitments' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'التزاماتي' : 'My commitments', false, env);
      const view = renderPrivateCommitmentsText(linkedUser, community, isAr);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (cbData.startsWith('commit_ok:') && linkedUser) {
      const commitmentId = cbData.slice('commit_ok:'.length);
      const com = db.commitments.find((c) => c.id === commitmentId && c.communityId === community.id);
      if (!com) {
        await answerCallback(token, cb.id, isAr ? 'الالتزام غير موجود' : 'Commitment not found', true, env);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community);
      const canConfirm =
        com.committedById === linkedUser.id ||
        com.expectingDeliveryId === linkedUser.id ||
        Boolean(access.ok && access.isStaff);
      if (!canConfirm) {
        await answerCallback(token, cb.id, isAr ? 'غير مصرح لك بتأكيد هذا الالتزام' : 'Not authorized to confirm this commitment', true, env);
        return { ok: true };
      }
      dbOperations.updateCommitmentStatus(com.id, linkedUser.id, 'fulfilled', 'Confirmed via Telegram Bot');
      await answerCallback(token, cb.id, isAr ? 'تم تأكيد الالتزام!' : 'Commitment fulfilled!', false, env);
      const view = renderPrivateCommitmentsText(linkedUser, community, isAr);
      logCallback('ok');
      return {
        method: cbMsgId ? 'editMessageText' : 'sendMessage',
        chat_id: cbChatId,
        message_id: cbMsgId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    // Portfolio, TrustGraph, Disputes, Shield, Knowledge & Event Creation Callbacks
    if (cbData === 'menu_portfolio' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'سجل المخرجات' : 'Portfolio loaded', false, env);
      logCallback('ok');
      return renderPortfolioView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'port_add' && linkedUser) {
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'portfolio_add',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أدخل عنوان المخرج' : 'Enter outcome details', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `📁 <b>إضافة مخرج إلى Portfolio</b>\nأرسل: <code>العنوان | ملخص النتيجة | https://رابط-الإثبات</code>`
          : `📁 <b>Add Portfolio Outcome</b>\nReply with: <code>Title | Delivered Result | https://evidence-url</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    // Discover & Play Experience Callbacks
    if (cbData === 'menu_discover' || cbData.startsWith('menu_discover:') || cbData === 'dexp_view') {
      await answerCallback(token, cb.id, isAr ? 'اكتشف والعب' : 'Discover & Play loaded', false, env);
      logCallback('ok');
      return renderDiscoverView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_lb') {
      await answerCallback(token, cb.id, isAr ? 'لوحة الشرف' : 'Leaderboard loaded', false, env);
      logCallback('ok');
      return renderDiscoverLeaderboardView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_chl' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'التحديات' : 'Challenges loaded', false, env);
      logCallback('ok');
      return renderDiscoverChallengesView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_checkin' && linkedUser) {
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: tgScopeKey,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        await answerCallback(token, cb.id, mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE, true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE)}`, parse_mode: 'HTML' };
      }
      const res = performDailyCheckIn({ communityId: community.id, userId: linkedUser.id });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(
        token,
        cb.id,
        res.alreadyCheckedIn
          ? isAr
            ? 'تم تسجيل حضورك اليوم مسبقاً'
            : 'Already checked in today'
          : isAr
          ? `✅ تم تسجيل الحضور! السلسلة: ${res.checkIn.streakCount}`
          : `✅ Checked in! Streak: ${res.checkIn.streakCount}`,
        false,
        env
      );
      logCallback('ok');
      return renderDiscoverView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_quest' && linkedUser) {
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: tgScopeKey,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        await answerCallback(token, cb.id, mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE, true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE)}`, parse_mode: 'HTML' };
      }
      const res = completeDailyQuest({ communityId: community.id, userId: linkedUser.id });
      if (!res.ok) {
        await answerCallback(token, cb.id, shortLabel(res.error, 120), true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `🎯 ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, isAr ? '🎉 تم إكمال مهمة اليوم!' : '🎉 Daily Mini Quest completed!', false, env);
      logCallback('ok');
      return renderDiscoverView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_qotd' && linkedUser) {
      const state = buildCommunityExperienceState(community.id, linkedUser.id);
      if (state?.qotd.myResponse) {
        await answerCallback(token, cb.id, isAr ? 'أجبت على سؤال اليوم مسبقاً' : 'You already answered today’s QOTD', true, env);
        return {
          method: 'sendMessage',
          chat_id: cbChatId,
          text: isAr
            ? `✅ <b>إجابتك المسجلة لسؤال اليوم:</b>\n"${escapeHtml(state.qotd.myResponse.answer)}"`
            : `✅ <b>Your Question of the Day Answer:</b>\n"${escapeHtml(state.qotd.myResponse.answer)}"`,
          parse_mode: 'HTML'
        };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'qotd_answer',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أرسل إجابتك' : 'Reply with your answer', false, env);
      logCallback('ok');
      const promptQ = isAr
        ? state?.qotd.prompt.promptAr || state?.qotd.prompt.prompt || ''
        : state?.qotd.prompt.prompt || '';
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `💬 <b>سؤال اليوم</b>\n<i>${escapeHtml(promptQ)}</i>\n\nأرسل إجابتك (4-600 حرف) أو اضغط إلغاء:`
          : `💬 <b>Question of the Day</b>\n<i>${escapeHtml(promptQ)}</i>\n\nReply with your answer (4–600 chars) or tap Cancel:`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData.startsWith('dexp_join:') && linkedUser) {
      const challengeId = cbData.slice('dexp_join:'.length);
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: tgScopeKey,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        await answerCallback(token, cb.id, mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE, true, env);
        return { ok: true };
      }
      const res = joinCommunityChallenge({
        communityId: community.id,
        challengeId,
        userId: linkedUser.id
      });
      await answerCallback(
        token,
        cb.id,
        res.ok ? (isAr ? '✅ تم الانضمام للتحدي' : '✅ Joined challenge!') : res.error,
        !res.ok,
        env
      );
      logCallback(res.ok ? 'ok' : 'rejected', res.ok ? undefined : res.error);
      return renderDiscoverChallengesView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_kudos' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'اختر العمل لإرسال الشكر' : 'Pick a work item for Kudos', false, env);
      logCallback('ok');
      return renderDiscoverKudosPickerView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('dexp_kudos_ent:') && linkedUser) {
      const rest = cbData.slice('dexp_kudos_ent:'.length);
      const sep = rest.indexOf(':');
      const entityType = (sep >= 0 ? rest.slice(0, sep) : 'contribution') as KudosLinkedEntityType;
      const entityId = sep >= 0 ? rest.slice(sep + 1) : '';
      const state = buildCommunityExperienceState(community.id, linkedUser.id);
      const candidate = state?.kudosLinkableEntities.find(
        (x) => x.type === entityType && x.id === entityId
      );
      if (!candidate) {
        await answerCallback(token, cb.id, isAr ? 'العنصر غير متاح' : 'Work item not found', true, env);
        return { ok: true };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'kudos_give',
        step: 'message',
        payload: {
          communityId: community.id,
          linkedEntityType: candidate.type,
          linkedEntityId: candidate.id,
          toUserId: candidate.recipientUserId,
          recipientName: candidate.recipientName,
          title: candidate.title
        },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أكتب رسالة الشكر' : 'Enter thank-you note', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `🙏 <b>إرسال شكر إلى ${escapeHtml(candidate.recipientName)}</b>\nمرتبط بـ: <i>${escapeHtml(candidate.title)}</i>\n\nأرسل رسالة الشكر الآن (أو <code>category | message</code> مثل <code>helpful | شكراً على مساعدتك السريعة</code>):`
          : `🙏 <b>Send Kudos to ${escapeHtml(candidate.recipientName)}</b>\nLinked to: <i>${escapeHtml(candidate.title)}</i>\n\nReply with your appreciation note (or <code>category | message</code> e.g. <code>builder | Great work shipping this!</code>):`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData === 'dexp_meet' && linkedUser) {
      await answerCallback(token, cb.id, isAr ? 'المطابقة الأسبوعية' : 'Weekly match view loaded', false, env);
      logCallback('ok');
      return renderDiscoverMeetView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'dexp_meet_find' && linkedUser) {
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: tgScopeKey,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        await answerCallback(token, cb.id, mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE, true, env);
        return { ok: true };
      }
      const res = requestOrRefreshMeetMatch({ communityId: community.id, userId: linkedUser.id });
      await answerCallback(
        token,
        cb.id,
        res.ok ? (isAr ? '✅ تم إيجاد مطابقة!' : '✅ Match found!') : res.error,
        !res.ok,
        env
      );
      logCallback(res.ok ? 'ok' : 'rejected', res.ok ? undefined : res.error);
      return renderDiscoverMeetView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if ((cbData.startsWith('dexp_meet_acc:') || cbData.startsWith('dexp_meet_dec:')) && linkedUser) {
      const isAcc = cbData.startsWith('dexp_meet_acc:');
      const matchId = cbData.slice(isAcc ? 'dexp_meet_acc:'.length : 'dexp_meet_dec:'.length);
      const res = respondMeetMatch({
        communityId: community.id,
        userId: linkedUser.id,
        matchId,
        decision: isAcc ? 'accept' : 'decline'
      });
      await answerCallback(
        token,
        cb.id,
        res.ok ? (isAr ? 'تم تسجيل قرارك' : 'Match response recorded') : res.error,
        !res.ok,
        env
      );
      logCallback(res.ok ? 'ok' : 'rejected', res.ok ? undefined : res.error);
      return renderDiscoverMeetView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if ((cbData.startsWith('port_tog_pub:') || cbData.startsWith('port_tog_feat:')) && linkedUser) {
      const isPub = cbData.startsWith('port_tog_pub:');
      const portfolioId = cbData.slice(isPub ? 'port_tog_pub:'.length : 'port_tog_feat:'.length);
      const res = toggleBotPortfolioVisibility({ actor: linkedUser, portfolioId, field: isPub ? 'isPublic' : 'featured' });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        return { ok: true };
      }
      await answerCallback(token, cb.id, isAr ? 'تم التحديث!' : 'Updated!', false, env);
      logCallback('ok');
      return renderPortfolioView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_trust' || cbData.startsWith('menu_trust:')) {
      await answerCallback(token, cb.id, isAr ? 'تم تحميل TrustGraph' : 'TrustGraph loaded', false, env);
      logCallback('ok');
      return renderTrustView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'trust_new' && linkedUser) {
      const proCheck = verifyCommunityEntitlement(community.id, 'advanced_trustgraph', undefined, { userId: linkedUser.id, platform: 'telegram', externalUserId: telegramUserId });
      if (!proCheck.allowed) {
        const isOwnerActor =
          community.ownerId === linkedUser.id || linkedUser.platformRole === 'platform_admin';
        const msg = isOwnerActor
          ? proCheck.reason || 'Advanced TrustGraph requires Community Pro.'
          : proCheck.memberMessage || 'This feature is not currently enabled on this community plan.';
        await answerCallback(token, cb.id, msg, true, env);
        logCallback('rejected', 'TrustGraph requires Pro');
        return { method: 'sendMessage', chat_id: cbChatId, text: `⚠️ ${escapeHtml(msg)}`, parse_mode: 'HTML' };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'trust_attest',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أدخل بيانات شهادة الثقة' : 'Enter attestation details', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `🛡️ <b>إنشاء شهادة ثقة متبادلة</b>\nأرسل بالصيغة: <code>@المستخدم | الهدف | نص الشهادة</code>`
          : `🛡️ <b>Create Mutual Attestation</b>\nReply with: <code>@member | Objective | Attestation Statement</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if ((cbData.startsWith('att_sign:') || cbData.startsWith('att_disp:')) && linkedUser) {
      const action = cbData.startsWith('att_sign:') ? 'agree' : 'dispute';
      const attestationId = cbData.split(':')[1];
      const res = await confirmBotTrustAttestation({
        community,
        actor: linkedUser,
        attestationId,
        action,
        platform: 'telegram',
        externalUserId: telegramUserId
      });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, action === 'agree' ? 'Co-signed!' : 'Disputed', false, env);
      logCallback('ok');
      return renderTrustView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_disputes' || cbData.startsWith('menu_disputes:')) {
      await answerCallback(token, cb.id, isAr ? 'النزاعات' : 'Disputes loaded', false, env);
      logCallback('ok');
      return renderDisputesView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'disp_new' && linkedUser) {
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'dispute_file',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أدخل سبب النزاع' : 'Enter dispute details', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `⚖️ <b>تقديم نزاع جديد</b>\nأرسل وصف النزاع (اختياري مع معرف المساهمة): <code>السبب | معرف_المساهمة</code>`
          : `⚖️ <b>File New Dispute</b>\nReply with the dispute reason (optionally add contribution ID): <code>Reason | cnt_id</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if ((cbData.startsWith('disp_res:') || cbData.startsWith('disp_app:')) && linkedUser) {
      const decision = cbData.startsWith('disp_res:') ? 'resolved' : 'appealed';
      const disputeId = cbData.split(':')[1];
      const disp = (db.disputes || []).find((d) => d.id === disputeId && d.communityId === community.id);
      if (!disp) {
        await answerCallback(token, cb.id, isAr ? 'النزاع غير موجود' : 'Dispute not found', true, env);
        return { ok: true };
      }
      if (decision === 'resolved' && disp.contributionId && disp.contributionId !== 'cnt_general') {
        const access = resolveCommunityAccessForBot(db, linkedUser, community);
        const proCheck = verifyCommunityEntitlement(community.id, 'community_shield_advanced', undefined, {
          userId: linkedUser.id,
          platform: 'telegram',
          externalUserId: telegramUserId,
          scopeKey: tgScopeKey
        });
        if (!proCheck.allowed) {
          const isOwnerActor =
            community.ownerId === linkedUser.id || linkedUser.platformRole === 'platform_admin';
          const msg = isOwnerActor
            ? proCheck.reason || 'Requires Community Pro'
            : proCheck.memberMessage || 'This feature is not currently enabled on this community plan.';
          await answerCallback(token, cb.id, msg, true, env);
          return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(msg)}`, parse_mode: 'HTML' };
        }
        if (!access.ok || (!access.isReviewer && access.role !== 'admin' && access.role !== 'community_owner' && access.role !== 'platform_admin')) {
          await answerCallback(token, cb.id, 'Reviewer or Owner permission required', true, env);
          return { ok: true };
        }
        await answerCallback(token, cb.id, isAr ? 'اختر نتيجة المساهمة المرتبطة' : 'Choose contribution outcome', false, env);
        return {
          method: 'sendMessage',
          chat_id: cbChatId,
          text: isAr
            ? `⚖️ <b>حل النزاع وتحديد مصير المساهمة المرتبطة</b>\n\nالسبب: <i>${escapeHtml(disp.reason)}</i>`
            : `⚖️ <b>Resolve Dispute & Linked Contribution Outcome</b>\n\nReason: <i>${escapeHtml(disp.reason)}</i>`,
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: isAr ? '✅ حل النزاع وتوثيق المساهمة' : '✅ Resolve & Verify Contribution', callback_data: safeCallbackData(`disp_out:${disp.id}:verified`) }],
              [{ text: isAr ? '❌ حل النزاع ورفض المساهمة' : '❌ Resolve & Reject Contribution', callback_data: safeCallbackData(`disp_out:${disp.id}:rejected`) }],
              [{ text: isAr ? '⚖️ حل النزاع فقط' : '⚖️ Resolve Dispute Only', callback_data: safeCallbackData(`disp_out:${disp.id}:keep_disputed`) }]
            ]
          }
        };
      }
      const res = await resolveBotDispute({
        community,
        actor: linkedUser,
        disputeId,
        decision,
        resolution: decision === 'resolved' ? `Resolved by ${linkedUser.name} via Telegram` : `Appealed by ${linkedUser.name} via Telegram`,
        platform: 'telegram',
        externalUserId: telegramUserId,
        scopeKey: tgScopeKey
      });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, decision === 'resolved' ? 'Dispute resolved!' : 'Appeal logged!', false, env);
      logCallback('ok');
      return renderDisputesView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('disp_out:') && linkedUser) {
      const parts = cbData.split(':');
      const disputeId = parts[1] || '';
      const outcome = (parts[2] || 'keep_disputed') as 'verified' | 'rejected' | 'keep_disputed';
      const res = await resolveBotDispute({
        community,
        actor: linkedUser,
        disputeId,
        decision: 'resolved',
        resolution: `Resolved (${outcome}) by ${linkedUser.name} via Telegram`,
        contributionOutcome: outcome,
        platform: 'telegram',
        externalUserId: telegramUserId,
        scopeKey: tgScopeKey
      });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, isAr ? 'تم حل النزاع!' : 'Dispute resolved!', false, env);
      logCallback('ok');
      return renderDisputesView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'menu_shield' || cbData.startsWith('menu_shield:')) {
      await answerCallback(token, cb.id, isAr ? 'درع الحماية' : 'Community Shield loaded', false, env);
      logCallback('ok');
      return renderShieldView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('shield_mod:') && linkedUser) {
      const access = resolveCommunityAccessForBot(db, linkedUser, community);
      if (!access.ok || !['platform_admin', 'community_owner', 'admin', 'moderator'].includes(access.role)) {
        await answerCallback(token, cb.id, isAr ? 'صلاحية المشرف أو المالك مطلوبة' : 'Moderator or owner permissions required', true, env);
        logCallback('rejected', 'Unauthorized shield_mod callback');
        return { ok: true };
      }
      const action = cbData.split(':')[1] as 'warn' | 'suspend' | 'reinstate';
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'shield_moderate',
        step: 'input',
        payload: { communityId: community.id, action },
        ttlMinutes: 20
      });
      await answerCallback(token, cb.id, `Moderation: ${action}`, false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `🛡️ <b>إجراء حماية (${escapeHtml(action)})</b>\nأرسل: <code>@العضو | سبب الإجراء</code>`
          : `🛡️ <b>Shield Action (${escapeHtml(action.toUpperCase())})</b>\nReply with: <code>@member | Reason</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData === 'menu_knowledge' || cbData.startsWith('menu_knowledge:')) {
      await answerCallback(token, cb.id, isAr ? 'قاعدة المعرفة' : 'Knowledge base loaded', false, env);
      logCallback('ok');
      return renderKnowledgeView(community, linkedUser, appUrl, cbChatId, isAr, undefined, cbMsgId);
    }

    if (cbData === 'menu_experts' || cbData.startsWith('menu_experts:')) {
      await answerCallback(token, cb.id, isAr ? 'الخبراء' : 'Experts loaded', false, env);
      logCallback('ok');
      return renderExpertsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData === 'exp_pub' && linkedUser) {
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'expert_publish',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أدخل بيانات الخبير' : 'Enter expert profile details', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `👨‍🏫 <b>نشر أو تحديث ملفك كخبير</b>\n\nأرسل بالصيغة:\n<code>المهارات | نبذة الخبرة | الأوقات المتاحة مفصولة بفاصلة | الساعات/أسبوع</code>\nمثال: <code>TypeScript, Architecture | مراجعة كود ومعمارية | Tue 18:00 UTC, Thu 19:00 UTC | 4</code>`
          : `👨‍🏫 <b>Publish or Update Your Expert Profile</b>\n\nReply with:\n<code>Skills | Experience Bio | Comma-separated slots | Hours/Week</code>\nExample: <code>TypeScript, Systems | 5 yrs production SaaS | Tue 18:00 UTC, Thu 19:00 UTC | 4</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData.startsWith('exp_book:') && linkedUser) {
      const expertId = cbData.slice('exp_book:'.length);
      const expertProfile = (db.expertProfiles || []).find((e) => e.id === expertId && e.communityId === community.id);
      if (!expertProfile) {
        await answerCallback(token, cb.id, isAr ? 'ملف الخبير غير موجود في هذا المجتمع' : 'Expert not found in this community', true, env);
        return { ok: true };
      }
      if (expertProfile.memberId === linkedUser.id) {
        await answerCallback(token, cb.id, isAr ? 'لا يمكنك حجز موعد مع نفسك' : 'You cannot book office hours with yourself', true, env);
        return { ok: true };
      }
      const expertUser = db.users.find((u) => u.id === expertProfile.memberId);
      const takenSlots = new Set(
        (db.appointments || [])
          .filter(
            (a) =>
              a.communityId === community.id &&
              a.expertProfileId === expertProfile.id &&
              (a.status === 'requested' || a.status === 'confirmed')
          )
          .map((a) => a.requestedSlot.trim().toLowerCase())
      );
      const openSlots = (expertProfile.availableSlots || []).filter((s) => !takenSlots.has(s.trim().toLowerCase()));
      const suggestedSlot = openSlots[0] || (expertProfile.availableSlots || [])[0] || 'Tomorrow 18:00 UTC';
      const slotButtons = openSlots.slice(0, 6).map((s, idx) => [
        {
          text: `🕒 ${shortLabel(s, 30)}`,
          callback_data: safeCallbackData(`exp_slot:${expertProfile.id}:${idx}`)
        }
      ]);
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'expert_book',
        step: 'input',
        payload: { communityId: community.id, expertProfileId: expertProfile.id, defaultSlot: suggestedSlot, openSlots },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'اختر الموعد أو أرسل الموضوع' : 'Pick a slot or send topic', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `📅 <b>حجز جلسة 1:1 مع ${escapeHtml(expertUser?.name || expertProfile.memberId)}</b>\n\nاضغط على موعد متاح أدناه، أو أرسل مباشرة:\n<code>الموعد المطلوب | موضوع الجلسة</code>`
          : `📅 <b>Book 1:1 Office Hours with ${escapeHtml(expertUser?.name || expertProfile.memberId)}</b>\n\nTap an open slot below, or reply directly with:\n<code>Requested Slot | Session Topic</code>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            ...slotButtons,
            [{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]
          ]
        }
      };
    }

    if (cbData.startsWith('exp_slot:') && linkedUser) {
      const [, expertId, idxStr] = cbData.split(':');
      const expertProfile = (db.expertProfiles || []).find((e) => e.id === expertId && e.communityId === community.id);
      if (!expertProfile || expertProfile.memberId === linkedUser.id) {
        await answerCallback(token, cb.id, isAr ? 'الموعد غير متاح' : 'Slot unavailable', true, env);
        return { ok: true };
      }
      const st = dbOperations.getBotConversationState('telegram', telegramUserId, String(cbChatId));
      const openSlots: string[] = Array.isArray(st?.payload?.openSlots)
        ? st.payload.openSlots
        : (expertProfile.availableSlots || []);
      const chosenSlot = openSlots[Number(idxStr)] || openSlots[0];
      if (!chosenSlot) {
        await answerCallback(token, cb.id, isAr ? 'الموعد غير متاح' : 'Slot not found', true, env);
        return { ok: true };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'expert_book',
        step: 'topic_only',
        payload: { communityId: community.id, expertProfileId: expertProfile.id, chosenSlot },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, chosenSlot, false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `🕒 تم اختيار الموعد: <b>${escapeHtml(chosenSlot)}</b>\n\nالآن أرسل <b>موضوع الجلسة</b> فقط:`
          : `🕒 Selected slot: <b>${escapeHtml(chosenSlot)}</b>\n\nNow reply with your <b>Session Topic</b>:`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData === 'knw_new' && linkedUser) {
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'knowledge_publish',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'أدخل المقال المعرفي' : 'Enter article details', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `📚 <b>نشر مقال في قاعدة المعرفة</b>\nأرسل: <code>العنوان | المحتوى | https://رابط-المصدر(اختياري)</code>`
          : `📚 <b>Publish Knowledge Guide</b>\nReply with: <code>Title | Content | https://source-url(optional)</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData === 'evt_new' && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'events')) {
        await answerCallback(token, cb.id, isAr ? 'الفعاليات معطلة حالياً' : 'Events are disabled in bot settings', true, env);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community);
      if (!access.ok || !['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(access.role)) {
        await answerCallback(token, cb.id, isAr ? 'صلاحية منظم فعاليات مطلوبة' : 'Event organizer permission required', true, env);
        logCallback('rejected', 'Unauthorized evt_new callback');
        return { ok: true };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'event_create',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
      await answerCallback(token, cb.id, isAr ? 'إنشاء فعالية' : 'Enter event details', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `📅 <b>جدولة فعالية جديدة</b>\nأرسل: <code>عنوان الفعالية | التاريخ YYYY-MM-DD HH:mm | المكان أو الرابط</code>`
          : `📅 <b>Schedule Community Event</b>\nReply with: <code>Event Title | YYYY-MM-DD HH:mm | Location or Link</code>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    // Help Request Wizard Callback Triggers
    if (cbData === 'menu_new_request' && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
        await answerCallback(token, cb.id, isAr ? 'طلبات المساعدة معطلة حالياً' : 'Help Requests are disabled', true, env);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community, {
        autoJoinIfExternalGroup: isGroupChat,
        platform: 'telegram'
      });
      if (!access.ok) {
        await answerCallback(token, cb.id, access.error, true, env);
        logCallback('rejected', access.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(access.error)}`, parse_mode: 'HTML' };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'help_request',
        step: 'title',
        payload: { communityId: community.id },
        ttlMinutes: 30
      });
      await answerCallback(token, cb.id, isAr ? 'بدء معالج طلب المساعدة' : 'Starting Help Request wizard', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `🆘 <b>طلب مساعدة جديد — الخطوة 1/4</b> (${escapeHtml(community.name)})\n\nأرسل <b>عنواناً مختصراً</b> لطلبك (أو /cancel للإلغاء):`
          : `🆘 <b>New Help Request — Step 1/4</b> (${escapeHtml(community.name)})\n\nReply with a concise <b>Title</b> for your help request (or send /cancel to abort):`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData.startsWith('wiz_hr_pri:') && linkedUser) {
      const priority = cbData.slice('wiz_hr_pri:'.length) as NeedSignalRequest['priority'];
      const st = dbOperations.getBotConversationState('telegram', telegramUserId, String(cbChatId));
      if (!st || st.flow !== 'help_request') {
        await answerCallback(token, cb.id, isAr ? 'انتهت الجلسة. شغّل /help_request مجدداً.' : 'Wizard expired. Run /help_request again.', true, env);
        return { ok: true };
      }
      const updated = dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: st.communityId || community.id,
        flow: 'help_request',
        step: 'confirm',
        payload: { ...st.payload, priority },
        ttlMinutes: 30
      });
      await answerCallback(token, cb.id, `${isAr ? 'الأولوية' : 'Priority'}: ${priority}`, false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `📋 <b>تأكيد طلب المساعدة — المراجعة النهائية</b>\n\n` +
            `• <b>العنوان</b>: ${escapeHtml(updated.payload.title)}\n` +
            `• <b>الوصف</b>: ${escapeHtml(updated.payload.description)}\n` +
            `• <b>المهارات</b>: ${escapeHtml((updated.payload.skills || []).join(', ') || 'عام')}\n` +
            `• <b>الأولوية</b>: <code>${escapeHtml(priority.toUpperCase())}</code>`
          : `📋 <b>Confirm Help Request — Final Review</b>\n\n` +
            `• <b>Title</b>: ${escapeHtml(updated.payload.title)}\n` +
            `• <b>Description</b>: ${escapeHtml(updated.payload.description)}\n` +
            `• <b>Skills</b>: ${escapeHtml((updated.payload.skills || []).join(', ') || 'General')}\n` +
            `• <b>Priority</b>: <code>${escapeHtml(priority.toUpperCase())}</code>`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: isAr ? '✅ نشر الطلب' : '✅ Publish Request', callback_data: 'wiz_hr_confirm' },
              { text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }
            ]
          ]
        }
      };
    }

    if (cbData === 'wiz_hr_confirm' && linkedUser) {
      const st = dbOperations.getBotConversationState('telegram', telegramUserId, String(cbChatId));
      if (!st || st.flow !== 'help_request' || !st.payload?.title) {
        await answerCallback(token, cb.id, 'Wizard expired or incomplete', true);
        return { ok: true };
      }
      const targetComm = db.communities.find((c) => c.id === (st.communityId || community.id)) || community;
      const res = await submitBotHelpRequest({
        community: targetComm,
        actor: linkedUser,
        title: String(st.payload.title),
        description: String(st.payload.description || st.payload.title),
        skills: Array.isArray(st.payload.skills) ? st.payload.skills : [],
        priority: (st.payload.priority || 'medium') as NeedSignalRequest['priority'],
        explicitEnv: env
      });
      dbOperations.clearBotConversationState('telegram', telegramUserId, String(cbChatId), env);
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true);
        logCallback('error', res.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `❌ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, 'Help request published!');
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: `✅ <b>Help Request Published!</b>\n\n<b>${escapeHtml(res.request.title)}</b>\nSynced to ${escapeHtml(targetComm.name)} Hub & Supabase.`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_requests:${targetComm.id}`, isAr) }
      };
    }

    // Contribution / Evidence Wizard Callback Triggers
    if ((cbData === 'menu_contribution' || cbData.startsWith('ev_start:') || cbData.startsWith('complete_task:')) && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'contributions')) {
        await answerCallback(token, cb.id, 'Contributions are disabled', true);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community, {
        autoJoinIfExternalGroup: isGroupChat,
        platform: 'telegram'
      });
      if (!access.ok) {
        await answerCallback(token, cb.id, access.error, true);
        logCallback('rejected', access.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(access.error)}`, parse_mode: 'HTML' };
      }

      const explicitTaskId = cbData.includes(':') ? cbData.split(':')[1] : '';
      if (explicitTaskId) {
        const task = db.tasks.find((t) => t.id === explicitTaskId && t.communityId === community.id);
        if (!task) {
          await answerCallback(token, cb.id, 'Task not found in this community', true);
          return { ok: true };
        }
        dbOperations.setBotConversationState({
          platform: 'telegram',
          externalUserId: telegramUserId,
          chatId: String(cbChatId),
          communityId: community.id,
          flow: 'contribution',
          step: 'summary',
          payload: { communityId: community.id, relatedTaskId: task.id, taskTitle: task.title },
          ttlMinutes: 30
        });
        await answerCallback(token, cb.id, 'Submit deliverable summary');
        logCallback('ok');
        return {
          method: 'sendMessage',
          chat_id: cbChatId,
          text:
            `📤 <b>Submit Evidence for Task:</b> ${escapeHtml(task.title)}\n\n` +
            `Reply with a brief <b>summary of your deliverable</b>:`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]] }
        };
      }

      const myTasks = db.tasks
        .filter((t) => t.communityId === community.id && t.status !== 'completed' && (!t.assigneeId || t.assigneeId === linkedUser.id))
        .slice(0, 4);
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'contribution',
        step: 'target',
        payload: { communityId: community.id },
        ttlMinutes: 30
      });
      await answerCallback(token, cb.id, 'Select contribution target');
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: `📤 <b>Log Contribution — Step 1/3</b>\nSelect an active task to complete, or log a standalone contribution:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            ...myTasks.map((t) => [
              { text: `📋 Task: ${shortLabel(t.title, 26)}`, callback_data: safeCallbackData(`wiz_cnt_task:${t.id}`) }
            ]),
            [{ text: '📝 Standalone Contribution', callback_data: 'wiz_cnt_task:standalone' }],
            [{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]
          ]
        }
      };
    }

    if (cbData.startsWith('wiz_cnt_task:') && linkedUser) {
      const target = cbData.slice('wiz_cnt_task:'.length);
      const isStandalone = target === 'standalone';
      const task = !isStandalone ? db.tasks.find((t) => t.id === target && t.communityId === community.id) : null;
      if (!isStandalone && !task) {
        await answerCallback(token, cb.id, 'Task not found in this community', true);
        return { ok: true };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'contribution',
        step: 'summary',
        payload: {
          communityId: community.id,
          relatedTaskId: task?.id,
          taskTitle: task?.title
        },
        ttlMinutes: 30
      });
      await answerCallback(token, cb.id, 'Enter deliverable summary');
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: task
          ? `📤 <b>Task:</b> ${escapeHtml(task.title)}\n\nReply with your deliverable <b>Title / Summary</b>:`
          : `📝 <b>Standalone Contribution</b>\n\nReply with your contribution <b>Title / Summary</b>:`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    if (cbData === 'wiz_cnt_confirm' && linkedUser) {
      const st = dbOperations.getBotConversationState('telegram', telegramUserId, String(cbChatId));
      if (!st || st.flow !== 'contribution' || !st.payload?.evidenceUrl) {
        await answerCallback(token, cb.id, 'Wizard expired or incomplete', true);
        return { ok: true };
      }
      const targetComm = db.communities.find((c) => c.id === (st.communityId || community.id)) || community;
      const res = await submitBotContribution({
        community: targetComm,
        actor: linkedUser,
        title: String(st.payload.summary || st.payload.taskTitle || 'Bot Contribution'),
        description: String(st.payload.summary || 'Submitted via Telegram Bot'),
        evidenceUrl: String(st.payload.evidenceUrl),
        relatedTaskId: st.payload.relatedTaskId,
        explicitEnv: env
      });
      dbOperations.clearBotConversationState('telegram', telegramUserId, String(cbChatId), env);
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true);
        logCallback('error', res.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `❌ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, 'Evidence submitted!');
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text:
          `✅ <b>Deliverable Logged for Review!</b>\n\n` +
          `• <b>Title</b>: ${escapeHtml(res.contribution.title)}\n` +
          `• <b>Status</b>: <code>pending_review</code>\n` +
          `• <b>Evidence</b>: ${escapeHtml(res.contribution.evidence[0]?.url || '')}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '✅ Approve (Reviewer)', callback_data: safeCallbackData(`rev_ok:${res.contribution.id}`) },
              { text: '📝 Request Info', callback_data: safeCallbackData(`rev_info:${res.contribution.id}`) },
              { text: '❌ Reject', callback_data: safeCallbackData(`rev_rej:${res.contribution.id}`) }
            ],
            ...buildNavFooter(hubLink, undefined, isAr)
          ]
        }
      };
    }

    if (cbData.startsWith('task_detail:')) {
      if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
        await answerCallback(token, cb.id, 'Tasks are disabled in bot settings', true, env);
        return { ok: true };
      }
      const taskId = cbData.slice('task_detail:'.length);
      await answerCallback(token, cb.id, 'Task details loaded');
      logCallback('ok');
      return renderTaskDetailView(community, taskId, appUrl, cbChatId, isAr, cbMsgId);
    }

    if (cbData.startsWith('task_status:')) {
      if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
        await answerCallback(token, cb.id, 'Tasks are disabled in bot settings', true, env);
        return { ok: true };
      }
      const taskId = cbData.slice('task_status:'.length);
      const task = db.tasks.find((t) => t.id === taskId && t.communityId === community.id);
      if (!task) {
        await answerCallback(token, cb.id, 'Task not found', true);
        return { ok: true };
      }
      const contrib = db.contributions.find((c) => c.relatedTaskId === task.id);
      const assignee = task.assigneeId ? db.users.find((u) => u.id === task.assigneeId)?.name || task.assigneeId : 'Unassigned';
      await answerCallback(token, cb.id, `Task: ${task.status}`);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text:
          `📊 <b>Task Status — ${escapeHtml(task.title)}</b>\n\n` +
          `• <b>Task Status</b>: <code>${escapeHtml(task.status)}</code>\n` +
          `• <b>Assignee</b>: ${escapeHtml(assignee)}\n` +
          `• <b>Deliverable</b>: ${contrib ? `<code>${escapeHtml(contrib.reviewStatus)}</code> (${escapeHtml(contrib.evidence[0]?.url || '')})` : 'No evidence submitted yet'}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '📌 Back to Task Details', callback_data: safeCallbackData(`task_detail:${task.id}`) }]
          ]
        }
      };
    }

    if ((cbData.startsWith('task_vol:') || cbData.startsWith('claim_task:')) && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
        await answerCallback(token, cb.id, 'Tasks are disabled in bot settings', true, env);
        return { ok: true };
      }
      const taskId = cbData.split(':')[1];
      const access = resolveCommunityAccessForBot(db, linkedUser, community, {
        autoJoinIfExternalGroup: isGroupChat,
        platform: 'telegram'
      });
      if (!access.ok) {
        await answerCallback(token, cb.id, access.error, true);
        logCallback('rejected', access.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(access.error)}`, parse_mode: 'HTML' };
      }

      const result = cbData.startsWith('claim_task:')
        ? await claimBotTask({ community, actor: linkedUser, taskId, scopeKey: tgScopeKey, explicitEnv: env })
        : await volunteerBotTask({ community, actor: linkedUser, taskId, scopeKey: tgScopeKey, explicitEnv: env });

      if (!result.ok) {
        await answerCallback(token, cb.id, result.error, true);
        logCallback('rejected', result.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⚠️ ${escapeHtml(result.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, 'Task claimed / volunteered!');
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text:
          `🙋 <b>You are now active on "${escapeHtml(result.task.title)}"!</b>\n\n` +
          `Status: <code>${escapeHtml(result.task.status)}</code>\nWhen ready, tap <b>Submit Evidence</b> below to attach your deliverable URL.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '📤 Submit Evidence', callback_data: safeCallbackData(`ev_start:${result.task.id}`) },
              { text: '📌 Task Details', callback_data: safeCallbackData(`task_detail:${result.task.id}`) }
            ],
            ...buildNavFooter(hubLink, `menu_tasks:${community.id}`, isAr)
          ]
        }
      };
    }

    // Offers Flow
    if (cbData.startsWith('offer_req:') && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
        await answerCallback(token, cb.id, 'Help Requests are disabled in bot settings', true, env);
        return { ok: true };
      }
      const reqId = cbData.slice('offer_req:'.length);
      const targetReq = db.requests.find((r) => r.id === reqId && r.communityId === community.id);
      if (!targetReq) {
        await answerCallback(token, cb.id, 'Request not found in this community', true);
        return { ok: true };
      }
      const access = resolveCommunityAccessForBot(db, linkedUser, community, {
        autoJoinIfExternalGroup: isGroupChat,
        platform: 'telegram'
      });
      if (!access.ok) {
        await answerCallback(token, cb.id, access.error, true);
        return { ok: true };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'offer_help',
        step: 'proposal',
        payload: { communityId: community.id, requestId: targetReq.id, requestTitle: targetReq.title },
        ttlMinutes: 30
      });
      await answerCallback(token, cb.id, 'Reply with your offer proposal');
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text:
          `🤝 <b>Offer Help for:</b> ${escapeHtml(targetReq.title)}\n\n` +
          `Reply with how you can help, or tap <b>Quick Offer</b> below:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: '⚡ Send Quick Offer', callback_data: safeCallbackData(`offer_quick:${targetReq.id}`) },
              { text: '❌ Cancel', callback_data: 'wiz_cancel' }
            ]
          ]
        }
      };
    }

    if (cbData.startsWith('offer_quick:') && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
        await answerCallback(token, cb.id, 'Help Requests are disabled in bot settings', true, env);
        return { ok: true };
      }
      const reqId = cbData.slice('offer_quick:'.length);
      dbOperations.clearBotConversationState('telegram', telegramUserId, String(cbChatId), env);
      const res = await submitBotOfferForRequest({
        community,
        actor: linkedUser,
        requestId: reqId,
        proposal: `${linkedUser.name} offered to help via Telegram Bot.`,
        scopeKey: tgScopeKey,
        explicitEnv: env
      });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        logCallback('rejected', res.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, isAr ? 'تم إرسال العرض!' : 'Offer submitted!', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `✅ <b>تم إرسال عرض المساعدة!</b>\nالطلب: <b>${escapeHtml(res.request.title)}</b>\nالمساعد: ${escapeHtml(linkedUser.name)}`
          : `✅ <b>Helper Offer Submitted!</b>\nRequest: <b>${escapeHtml(res.request.title)}</b>\nHelper: ${escapeHtml(linkedUser.name)}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: isAr ? '✅ قبول العرض (المالك)' : '✅ Accept Offer (Owner)', callback_data: safeCallbackData(`offer_acc:${res.offer.id}`) },
              { text: isAr ? '❌ رفض' : '❌ Decline', callback_data: safeCallbackData(`offer_dec:${res.offer.id}`) }
            ],
            ...buildNavFooter(hubLink, undefined, isAr)
          ]
        }
      };
    }

    if ((cbData.startsWith('offer_acc:') || cbData.startsWith('offer_dec:')) && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
        await answerCallback(token, cb.id, 'Help Requests are disabled in bot settings', true, env);
        return { ok: true };
      }
      const offerId = cbData.split(':')[1];
      const decision = cbData.startsWith('offer_acc:') ? 'accept' : 'decline';
      const res = await decideBotOffer({ community, actor: linkedUser, offerId, decision, explicitEnv: env });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        logCallback('rejected', res.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, res.message, false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: `✅ <b>${escapeHtml(res.message)}</b>`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
      };
    }

    // Contribution Review Flow (Approve / Reject with Reason / Request Info)
    if (cbData.startsWith('rev_open:')) {
      if (!isBotServiceEnabled(community, 'telegram', 'contributions')) {
        await answerCallback(token, cb.id, 'Contributions are disabled in bot settings', true, env);
        return { ok: true };
      }
      const contribId = cbData.slice('rev_open:'.length);
      const cnt = db.contributions.find((c) => c.id === contribId && c.communityId === community.id);
      if (!cnt) {
        await answerCallback(token, cb.id, 'Contribution not found', true);
        return { ok: true };
      }
      const author = db.users.find((u) => u.id === cnt.memberId);
      await answerCallback(token, cb.id, isAr ? 'بطاقة مراجعة المساهمة' : 'Contribution review card', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `🔍 <b>مراجعة المساهمة</b>\n\n` +
            `• <b>العنوان</b>: ${escapeHtml(cnt.title)}\n` +
            `• <b>العضو</b>: ${escapeHtml(author?.name || cnt.memberId)}\n` +
            `• <b>الحالة</b>: <code>${escapeHtml(cnt.reviewStatus)}</code>\n` +
            `• <b>الدليل</b>: ${escapeHtml(cnt.evidence[0]?.url || 'غير متوفر')}`
          : `🔍 <b>Contribution Review</b>\n\n` +
            `• <b>Title</b>: ${escapeHtml(cnt.title)}\n` +
            `• <b>Member</b>: ${escapeHtml(author?.name || cnt.memberId)}\n` +
            `• <b>Status</b>: <code>${escapeHtml(cnt.reviewStatus)}</code>\n` +
            `• <b>Evidence</b>: ${escapeHtml(cnt.evidence[0]?.url || 'N/A')}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: isAr ? '✅ اعتماد' : '✅ Approve', callback_data: safeCallbackData(`rev_ok:${cnt.id}`) },
              { text: isAr ? '📝 طلب توضيح' : '📝 Request Info', callback_data: safeCallbackData(`rev_info:${cnt.id}`) },
              { text: isAr ? '❌ رفض' : '❌ Reject', callback_data: safeCallbackData(`rev_rej:${cnt.id}`) }
            ],
            ...buildNavFooter(hubLink, undefined, isAr)
          ]
        }
      };
    }

    if (cbData.startsWith('rev_ok:') && linkedUser) {
      const contribId = cbData.slice('rev_ok:'.length);
      const res = await reviewBotContribution({
        community,
        actor: linkedUser,
        contributionId: contribId,
        decision: 'verified',
        reason: `Verified by ${linkedUser.name} via Telegram Bot`,
        explicitEnv: env
      });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        logCallback('rejected', res.error);
        return { method: 'sendMessage', chat_id: cbChatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      await answerCallback(token, cb.id, isAr ? 'تم اعتماد المساهمة!' : 'Contribution verified!', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? `✅ <b>تم اعتماد المساهمة بنجاح!</b>\n\nتم توثيق <b>${escapeHtml(res.contribution.title)}</b> بواسطة ${escapeHtml(linkedUser.name)} ومزامنتها مع الجواز و TrustGraph.`
          : `✅ <b>Contribution Verified!</b>\n\n<b>${escapeHtml(res.contribution.title)}</b> has been verified by ${escapeHtml(linkedUser.name)} and synced to Member Passport & TrustGraph.`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
      };
    }

    if ((cbData.startsWith('rev_info:') || cbData.startsWith('rev_rej:')) && linkedUser) {
      const contribId = cbData.split(':')[1];
      const decision = cbData.startsWith('rev_rej:') ? 'rejected' : 'revision_requested';
      const access = resolveCommunityAccessForBot(db, linkedUser, community);
      if (!access.ok || !access.isReviewer) {
        await answerCallback(token, cb.id, isAr ? 'صلاحية المراجع أو المالك مطلوبة' : 'Reviewer or Owner permission required', true, env);
        logCallback('rejected', 'Unauthorized contribution review');
        return {
          method: 'sendMessage',
          chat_id: cbChatId,
          text: isAr
            ? `⛔ فقط مالك المجتمع أو المراجعون المعتمدون يمكنهم ${decision === 'rejected' ? 'رفض المساهمة' : 'طلب تعديل عليها'}.`
            : `⛔ Only community owners or reviewers can ${decision === 'rejected' ? 'reject' : 'request info on'} contributions.`,
          parse_mode: 'HTML'
        };
      }
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(cbChatId),
        communityId: community.id,
        flow: 'review_reason',
        step: 'note',
        payload: { communityId: community.id, contributionId: contribId, decision },
        ttlMinutes: 20
      });
      await answerCallback(token, cb.id, isAr ? 'أرسل سبب المراجعة' : 'Reply with feedback reason', false, env);
      logCallback('ok');
      return {
        method: 'sendMessage',
        chat_id: cbChatId,
        text: isAr
          ? decision === 'rejected'
            ? `❌ <b>رفض المساهمة</b>\n\nأرسل <b>سبب الرفض</b> ليصل للعضو:`
            : `📝 <b>طلب تعديل / تفاصيل إضافية</b>\n\nأرسل التوضيح المطلوب من العضو:`
          : decision === 'rejected'
          ? `❌ <b>Reject Contribution</b>\n\nPlease reply with the <b>rejection reason</b> to send to the contributor:`
          : `📝 <b>Request Revision / More Info</b>\n\nPlease reply with what details or evidence updates are needed:`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
      };
    }

    // Event RSVP Toggle
    if (cbData.startsWith('rsvp_evt:') && linkedUser) {
      if (!isBotServiceEnabled(community, 'telegram', 'events')) {
        await answerCallback(token, cb.id, 'Events are disabled in bot settings', true, env);
        return { ok: true };
      }
      const eventId = cbData.slice('rsvp_evt:'.length);
      const res = await toggleBotEventRsvp({ community, actor: linkedUser, eventId, scopeKey: tgScopeKey, explicitEnv: env });
      if (!res.ok) {
        await answerCallback(token, cb.id, res.error, true, env);
        return { ok: true };
      }
      await answerCallback(token, cb.id, res.attending ? (isAr ? 'تم تأكيد الحضور!' : 'RSVP confirmed!') : isAr ? 'تم إلغاء الحضور' : 'RSVP removed', false, env);
      logCallback('ok');
      return renderEventsView(community, linkedUser, appUrl, cbChatId, isAr, cbMsgId);
    }

    await answerCallback(token, cb.id, isAr ? 'إجراء غير معروف' : 'Unknown button action', true, env);
    logCallback('rejected', `Unknown callback ${cbData}`);
    return { ok: true };
  }

  // 1b. Handle Linked Telegram Channel Posts (no message.from user)
  if (rawBody?.channel_post && rawBody.channel_post.chat) {
    const post = rawBody.channel_post;
    const chanChatId = String(post.chat.id || '').trim();
    const postText = String(post.text || post.caption || '').trim();
    const chanTitle = String(post.chat.title || 'Telegram Channel');
    const isArPost = detectIsArabic(postText, undefined);
    const channelComm = findCommunityForExternalChat(db, 'telegram', chanChatId);

    if (!channelComm || !postText) {
      dbOperations.addBotInteractionLog({
        platform: 'telegram',
        communityId: channelComm?.id,
        chatId: chanChatId,
        interactionType: 'message',
        actionName: 'channel_post',
        status: channelComm ? 'ok' : 'rejected',
        errorMessage: channelComm ? 'Empty channel post' : 'Unlinked Telegram channel',
        latencyMs: Date.now() - startedAt
      });
      return { ok: true, ignored: true };
    }

    const ownerUser = db.users.find((u) => u.id === channelComm.ownerId) || db.users[0];
    const reqMatch = postText.match(/^(?:\/request|\[request\]|\[طلب\])\s*(.+)$/i);
    const pollMatch = postText.match(/^(?:\/poll|\[poll\]|\[تصويت\])\s*(.+)$/i);

    if (reqMatch && ownerUser) {
      const parts = reqMatch[1].split('|').map((s) => s.trim()).filter(Boolean);
      const title = parts[0] || reqMatch[1].slice(0, 120);
      const description = parts[1] || `Submitted via ${chanTitle} Telegram Channel post.`;
      await submitBotHelpRequest({
        community: channelComm,
        actor: ownerUser,
        title,
        description,
        skills: [],
        priority: 'medium',
        explicitEnv: env
      });
    } else if (pollMatch && ownerUser) {
      const parts = pollMatch[1].split('|').map((s) => s.trim()).filter(Boolean);
      const question = parts[0] || pollMatch[1];
      const alts = parts.slice(1).map((txt, idx) => ({ id: `alt_ch_${idx + 1}_${Date.now()}`, text: txt, votes: [] }));
      if (alts.length >= 2) {
        dbOperations.createPoll({
          communityId: channelComm.id,
          creatorId: ownerUser.id,
          question,
          alternatives: alts
        });
      }
    } else if (ownerUser) {
      const nowIso = new Date().toISOString();
      const firstLine = postText.split('\n')[0]?.trim() || postText.slice(0, 80);
      if (!db.announcements) db.announcements = [];
      db.announcements.unshift({
        id: `ann_ch_${Date.now()}`,
        communityId: channelComm.id,
        authorId: ownerUser.id,
        title: firstLine.slice(0, 120),
        message: postText.slice(0, 2000),
        category: 'update',
        pinned: false,
        channels: { inApp: true, discord: false, telegram: true },
        deliveryStatus: { inApp: 'sent', discord: 'skipped_not_configured', telegram: 'sent' },
        createdAt: nowIso
      });
      const memberIds = Array.from(
        new Set(
          db.memberships
            .filter((m) => m.communityId === channelComm.id && isMembershipActive(m))
            .map((m) => m.userId)
            .concat(channelComm.ownerId)
        )
      );
      memberIds.forEach((uid, idx) => {
        db.notifications.unshift({
          id: `ntf_tgch_${Date.now()}_${idx}`,
          userId: uid,
          communityId: channelComm.id,
          title: isArPost ? `منشور قناة ${chanTitle}: ${firstLine.slice(0, 50)}` : `Channel ${chanTitle}: ${firstLine.slice(0, 50)}`,
          message: postText.slice(0, 220),
          linkUrl: '/?tab=hub',
          type: 'event',
          read: false,
          channelAttempts: { inApp: true, discord: false, telegram: true },
          createdAt: nowIso
        });
      });
    }

    dbOperations.addBotInteractionLog({
      platform: 'telegram',
      communityId: channelComm.id,
      chatId: chanChatId,
      interactionType: 'message',
      actionName: reqMatch ? 'channel_post:request' : pollMatch ? 'channel_post:poll' : 'channel_post:announcement',
      status: 'ok',
      latencyMs: Date.now() - startedAt
    });
    return { ok: true };
  }

  // 2. Handle Standard Messages and Edited Messages
  const message = rawBody?.message || rawBody?.edited_message;
  if (!message || !message.chat) {
    return { ok: true, ignored: true };
  }

  if (message.migrate_to_chat_id && message.chat?.id) {
    dbOperations.migrateTelegramGroupChatId(String(message.chat.id), String(message.migrate_to_chat_id));
  }

  const chatId = message.chat.id;
  const rawText = String(message.text || message.caption || '').trim();
  const isGroupChat = message.chat.type === 'group' || message.chat.type === 'supergroup';
  const telegramUserId = message.from?.id ? String(message.from.id) : '';
  const telegramUsername = String(message.from?.username || '').trim();
  const isAr = detectIsArabic(rawText, message.from?.language_code);

  const normalizedCmd = rawText.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() || '';
  const argsText = rawText.replace(/^\/\S+\s*/, '').trim();

  const trustedMiniAppUser = options?.trustedMiniAppUserId
    ? db.users.find((u) => u.id === options.trustedMiniAppUserId) || null
    : null;
  const linkedUser = trustedMiniAppUser || resolveLinkedBotUser(db, 'telegram', telegramUserId);
  if (isGroupChat && chatId) {
    dbOperations.recordDiscoveredBotChat({
      platform: 'telegram',
      chatId: String(chatId),
      title: message.chat.title,
      inGroup: true,
      isAdmin: false,
      actorExternalUserId: telegramUserId || undefined,
      preserveAdminIfUnset: true
    });
  }
  const community = resolveActiveCommunity(isGroupChat, chatId, linkedUser, options?.selectedCommunityId);
  const hubLink = community ? `${appUrl}/l/${getCommunityHubSlug(community, db.links)}` : appUrl;
  const multiCommCount = linkedUser ? getUserCommunitiesForBot(db, linkedUser.id).length : 0;

  const logMessage = (status: 'ok' | 'rejected' | 'error', actionName: string, errorMessage?: string) => {
    dbOperations.addBotInteractionLog({
      platform: 'telegram',
      communityId: community?.id,
      externalUserId: telegramUserId,
      userId: linkedUser?.id,
      chatId: String(chatId),
      interactionType: normalizedCmd.startsWith('/') ? 'command' : 'message',
      actionName,
      status,
      errorMessage,
      latencyMs: Date.now() - startedAt
    });
  };

  // Official Telegram Chat Selection Result (message.chat_shared) — Owner & Member Flows
  if (message.chat_shared && !isGroupChat) {
    const shared = message.chat_shared;
    const reqId = Number(shared.request_id || 0);
    const sharedChatId = String(shared.chat_id || '').trim();
    const sharedTitle = String(shared.title || '').trim() || `Telegram Group (${sharedChatId})`;

    if (!sharedChatId || !/^-?\d+$/.test(sharedChatId)) {
      logMessage('rejected', 'chat_shared:invalid_id', 'Invalid shared chat_id');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? '⚠️ لم نتمكن من قراءة معرّف المجموعة الصحيح من تيليغرام. حاول الاختيار مرة أخرى.'
          : '⚠️ Could not read a valid Telegram group ID from your selection. Please try again.',
        parse_mode: 'HTML',
        reply_markup: { remove_keyboard: true }
      };
    }

    if (!linkedUser) {
      logMessage('rejected', 'chat_shared:unlinked_user', 'Telegram user not linked');
      return buildLinkAccountReply(
        chatId,
        appUrl,
        isAr,
        reqId === TG_REQ_OWNER_CONNECT_GROUP
          ? isAr
            ? 'ربط مجموعة تيليغرام'
            : 'Connect Telegram Group'
          : isAr
            ? 'اختيار مجموعة تيليغرام'
            : 'Choose Telegram Group'
      );
    }

    const mode: 'owner' | 'member' = reqId === TG_REQ_OWNER_CONNECT_GROUP ? 'owner' : 'member';
    const inspection = await inspectTelegramGroupAndMembers(sharedChatId, telegramUserId, mode, env);
    if (!inspection.ok) {
      logMessage('rejected', `chat_shared:${mode}:${inspection.failureCode || 'failed'}`, inspection.reasonEn);
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `⛔ <b>تعذر اعتماد المجموعة "${escapeHtml(inspection.chatTitle || sharedTitle)}"</b>\n\n` +
            `${escapeHtml(inspection.reasonAr || inspection.reasonEn)}\n\n` +
            `لم يتم حذف أي مجتمعات أو عضويات سابقة.`
          : `⛔ <b>Could not verify "${escapeHtml(inspection.chatTitle || sharedTitle)}"</b>\n\n` +
            `${escapeHtml(inspection.reasonEn || 'Verification failed.')}\n\n` +
            `No existing communities or memberships were removed.`,
        parse_mode: 'HTML',
        reply_markup: {
          remove_keyboard: true
        }
      };
    }

    const verifiedTitle = inspection.chatTitle || sharedTitle;

    if (mode === 'owner') {
      const existingLinked = findCommunityForExternalChat(db, 'telegram', sharedChatId);
      if (existingLinked && existingLinked.ownerId !== linkedUser.id) {
        logMessage('rejected', 'chat_shared:owner:conflict', 'Group linked to another owner');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `⛔ مجموعة <b>${escapeHtml(verifiedTitle)}</b> مربوطة بالفعل بمجتمع آخر لا تملكه.`
            : `⛔ Group <b>${escapeHtml(verifiedTitle)}</b> is already linked to another community you do not own.`,
          parse_mode: 'HTML',
          reply_markup: { remove_keyboard: true }
        };
      }

      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: linkedUser.id,
        chatId: 'tg_picker',
        flow: TG_PICKER_FLOW_OWNER_PENDING,
        step: 'confirm_target',
        payload: {
          groupChatId: sharedChatId,
          groupTitle: verifiedTitle,
          botIsAdmin: inspection.botIsAdmin,
          permissions: inspection.grantedPermissions,
          missingPermissions: inspection.missingPermissions,
          existingCommunityId: existingLinked?.id || null
        },
        ttlMinutes: 30
      });

      const ownedComms = (db.communities || []).filter((c) => c.ownerId === linkedUser.id);
      const inlineRows: Array<Array<{ text: string; callback_data?: string; url?: string }>> = [];
      for (const c of ownedComms.slice(0, 6)) {
        const isCurrent = existingLinked?.id === c.id;
        inlineRows.push([
          {
            text: `${isCurrent ? '🔄 ' : '🔗 '}${shortLabel(
              isAr ? `ربط بـ: ${c.name}${isCurrent ? ' (متصل حالياً)' : ''}` : `Link to: ${c.name}${isCurrent ? ' (already linked)' : ''}`,
              44
            )}`,
            callback_data: safeCallbackData(`tgpick_link:${c.id}`)
          }
        ]);
      }
      if (!existingLinked) {
        inlineRows.push([
          {
            text: shortLabel(
              isAr ? `➕ إنشاء مجتمع جديد: ${verifiedTitle}` : `➕ Create New Community: ${verifiedTitle}`,
              44
            ),
            callback_data: 'tgpick_new'
          }
        ]);
      }
      inlineRows.push([{ text: isAr ? 'إلغاء' : 'Cancel', callback_data: 'tgpick_cancel' }]);

      logMessage('ok', 'chat_shared:owner:verified');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `✅ <b>تم التحقق من صلاحياتك وبوت Community OS!</b>\n\n` +
            `• المجموعة: <b>${escapeHtml(verifiedTitle)}</b>\n` +
            `• معرّف المحادثة الثابت: <code>${escapeHtml(sharedChatId)}</code>\n` +
            `• الصلاحيات المؤكدة: <code>${escapeHtml(inspection.grantedPermissions.join(', ') || 'can_manage_chat')}</code>\n\n` +
            `اختر الآن: هل تريد <b>ربط المجموعة بمجتمع موجود</b> أم <b>إنشاء مجتمع جديد</b>؟`
          : `✅ <b>Admin & Bot Permissions Verified!</b>\n\n` +
            `• Group: <b>${escapeHtml(verifiedTitle)}</b>\n` +
            `• Stable Chat ID: <code>${escapeHtml(sharedChatId)}</code>\n` +
            `• Verified Rights: <code>${escapeHtml(inspection.grantedPermissions.join(', ') || 'can_manage_chat')}</code>\n\n` +
            `Next step: choose whether to <b>link to an existing community</b> or <b>create a new community</b>:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: inlineRows
        }
      };
    }

    // Member flow (TG_REQ_MEMBER_JOIN_GROUP): match strictly by stable chat_id
    const targetComm = findCommunityForExternalChat(db, 'telegram', sharedChatId);
    if (!targetComm) {
      logMessage('rejected', 'chat_shared:member:unconnected', 'Group not connected to any community');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `⚠️ مجموعة <b>${escapeHtml(verifiedTitle)}</b> غير مربوطة بمجتمع في Community OS بعد.\n\n` +
            `اطلب من مشرف المجموعة ربطها عبر زر <b>Connect Telegram Group</b>، أو يمكنك استخدام رمز دعوة في المنصة.`
          : `⚠️ Group <b>${escapeHtml(verifiedTitle)}</b> is not connected to a Community OS community yet.\n\n` +
            `Ask the group owner to connect it via <b>Connect Telegram Group</b>, or redeem an invite code on the web app.`,
        parse_mode: 'HTML',
        reply_markup: { remove_keyboard: true }
      };
    }

    const mamCheck = await trackMonthlyActiveMemberForCommunity({
      communityId: targetComm.id,
      scopeKey: `telegram:${sharedChatId}`,
      userId: linkedUser.id,
      platform: 'telegram',
      externalUserId: telegramUserId,
      explicitEnv: env
    });
    if (!mamCheck.allowed) {
      logMessage('rejected', 'chat_shared:member:mam_cap', 'Workspace MAM limit reached');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: `⚠️ ${escapeHtml(mamCheck.memberMessage || MEMBER_CAPACITY_MESSAGE)}`,
        parse_mode: 'HTML',
        reply_markup: { remove_keyboard: true }
      };
    }

    const memRes = dbOperations.upsertVerifiedGroupMembership({
      userId: linkedUser.id,
      communityId: targetComm.id,
      platform: 'telegram',
      externalChatId: sharedChatId,
      externalUserId: telegramUserId,
      status: 'verified',
      verificationMethod: 'telegram_group_check'
    });
    if (memRes.denied) {
      logMessage('rejected', 'chat_shared:member:suspended', 'Membership suspended or removed');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `⛔ عضويتك في <b>${escapeHtml(targetComm.name)}</b> معلقة أو تمت إزالتها. تواصل مع مالك المجتمع.`
          : `⛔ Your membership in <b>${escapeHtml(targetComm.name)}</b> is suspended or removed. Contact the community owner.`,
        parse_mode: 'HTML',
        reply_markup: { remove_keyboard: true }
      };
    }

    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: linkedUser.id,
      chatId: String(chatId),
      communityId: targetComm.id,
      flow: 'active_community',
      step: 'selected',
      payload: { communityId: targetComm.id, groupChatId: sharedChatId },
      ttlMinutes: 60 * 24 * 30
    });

    const userComms = getUserCommunitiesForBot(db, linkedUser.id);
    const memberMiniAppUrl = buildMiniAppDirectUrl(botUsername, targetComm.id, sharedChatId);
    const memberWebUrl = `${appUrl}/?tab=member&communityId=${encodeURIComponent(targetComm.id)}`;
    logMessage('ok', 'chat_shared:member:joined');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `✅ <b>تم التحقق من عضويتك بنجاح!</b>\n\n` +
          `• المجتمع: <b>${escapeHtml(targetComm.name)}</b>\n` +
          `• المجموعة: <b>${escapeHtml(verifiedTitle)}</b>\n` +
          (userComms.length > 1
            ? `\nلديك <b>${userComms.length}</b> مجتمعات موثقة — يمكنك التبديل بينها عبر <code>/switch</code>.`
            : '')
        : `✅ <b>Membership Verified!</b>\n\n` +
          `• Community: <b>${escapeHtml(targetComm.name)}</b>\n` +
          `• Group: <b>${escapeHtml(verifiedTitle)}</b>\n` +
          (userComms.length > 1
            ? `\nYou belong to <b>${userComms.length}</b> verified communities — switch anytime with <code>/switch</code>.`
            : ''),
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [{ text: isAr ? '🚀 فتح المجتمع في Mini App' : '🚀 Open in Mini App', url: memberMiniAppUrl }],
          [{ text: isAr ? '🌐 فتح مساحة العضو' : '🌐 Open Member Space', url: memberWebUrl }],
          ...(userComms.length > 1
            ? [[{ text: isAr ? `🔄 عرض كل مجتمعاتي (${userComms.length})` : `🔄 Switch Community (${userComms.length})`, callback_data: 'menu_switch_comm' }]]
            : [])
        ]
      }
    };
  }

  // Handle Cancel tapped from native request_chat ReplyKeyboard
  if (rawText && !isGroupChat && (rawText === 'Cancel' || rawText === 'إلغاء')) {
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr ? 'تم إغلاق منتقي المجموعات.' : 'Group picker closed.',
      parse_mode: 'HTML',
      reply_markup: { remove_keyboard: true }
    };
  }

  // Multi-Tenant Group Isolation: Unlinked groups can ONLY run /connect CONNECT-TG-... or /status or /help
  if (isGroupChat && !community && !['/connect', '/status', '/help'].includes(normalizedCmd)) {
    logMessage('rejected', normalizedCmd || 'group_message', 'Unlinked Telegram group');
    if (normalizedCmd.startsWith('/')) {
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text:
          `⛔ <b>This Telegram group is not linked to any Community OS community yet.</b>\n\n` +
          `An administrator must generate a connection code in Community OS and send:\n` +
          `<code>/connect CONNECT-TG-XXXX</code>`,
        parse_mode: 'HTML'
      };
    }
    return { ok: true, ignored: true };
  }

  if (
    isGroupChat &&
    community &&
    !['/connect', '/status', '/cancel', '/help'].includes(normalizedCmd) &&
    isExternalConnectionPausedForCommunity(community.id, 'telegram', String(chatId))
  ) {
    logMessage('rejected', normalizedCmd || 'group_message', 'Paused Telegram group connection');
    if (normalizedCmd.startsWith('/')) {
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? '⏸️ اتصال مجموعة تيليغرام هذه متوقف مؤقتاً في إعدادات مساحة عمل المجتمع.'
          : '⏸️ This Telegram group connection is currently paused in the workspace active connection settings.',
        parse_mode: 'HTML'
      };
    }
    return { ok: true, ignored: true };
  }

  // Handle /cancel regardless of wizard step
  if (normalizedCmd === '/cancel') {
    if (telegramUserId) {
      dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
    }
    logMessage('ok', '/cancel');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr ? '✅ تم إلغاء العملية الحالية.' : '✅ Active wizard flow cancelled.',
      parse_mode: 'HTML'
    };
  }

  // Process Active Multi-Step Wizard Reply (when user sends plain text inside an active flow)
  if (rawText && !rawText.startsWith('/') && telegramUserId && linkedUser && community) {
    const activeState = dbOperations.getBotConversationState('telegram', telegramUserId, String(chatId));
    if (activeState) {
      const targetComm = db.communities.find((c) => c.id === (activeState.communityId || community.id)) || community;
      const mamWizardCheck = await trackMonthlyActiveMemberForCommunity({
        communityId: targetComm.id,
        scopeKey: isGroupChat ? `telegram:${String(chatId)}` : targetComm.telegramConfig?.groupId ? `telegram:${targetComm.telegramConfig.groupId}` : undefined,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamWizardCheck.allowed) {
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        logMessage('rejected', 'wizard:mam_cap', 'Workspace MAM capacity reached');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: `⚠️ ${escapeHtml(mamWizardCheck.memberMessage || MEMBER_CAPACITY_MESSAGE)}`,
          parse_mode: 'HTML'
        };
      }
      const targetHubLink = `${appUrl}/l/${getCommunityHubSlug(targetComm, db.links)}`;

      if (activeState.flow === 'help_request') {
        if (activeState.step === 'title') {
          if (rawText.length < 4) {
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: '⚠️ Title is too short (min 4 characters). Send a clear title or /cancel:',
              parse_mode: 'HTML'
            };
          }
          dbOperations.setBotConversationState({
            platform: 'telegram',
            externalUserId: telegramUserId,
            chatId: String(chatId),
            communityId: targetComm.id,
            flow: 'help_request',
            step: 'description',
            payload: { ...activeState.payload, title: rawText },
            ttlMinutes: 30
          });
          logMessage('ok', 'wizard:help_request:title');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: `🆘 <b>Step 2/4 — Description</b>\nDescribe what help you need for "<b>${escapeHtml(rawText)}</b>":`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]] }
          };
        }
        if (activeState.step === 'description') {
          if (rawText.length < 8) {
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: '⚠️ Please enter at least 8 characters describing the request:',
              parse_mode: 'HTML'
            };
          }
          dbOperations.setBotConversationState({
            platform: 'telegram',
            externalUserId: telegramUserId,
            chatId: String(chatId),
            communityId: targetComm.id,
            flow: 'help_request',
            step: 'skills',
            payload: { ...activeState.payload, description: rawText },
            ttlMinutes: 30
          });
          logMessage('ok', 'wizard:help_request:description');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: `🆘 <b>Step 3/4 — Skills Needed</b>\nReply with comma-separated skills (e.g., <code>TypeScript, PostgreSQL</code>) or send <code>skip</code>:`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]] }
          };
        }
        if (activeState.step === 'skills') {
          const skills =
            rawText.toLowerCase() === 'skip'
              ? []
              : rawText.split(',').map((s) => s.trim()).filter(Boolean);
          dbOperations.setBotConversationState({
            platform: 'telegram',
            externalUserId: telegramUserId,
            chatId: String(chatId),
            communityId: targetComm.id,
            flow: 'help_request',
            step: 'priority',
            payload: { ...activeState.payload, skills },
            ttlMinutes: 30
          });
          logMessage('ok', 'wizard:help_request:skills');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: `🆘 <b>Step 4/4 — Select Priority</b>`,
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '🟢 Low', callback_data: 'wiz_hr_pri:low' },
                  { text: '🟡 Medium', callback_data: 'wiz_hr_pri:medium' }
                ],
                [
                  { text: '🟠 High', callback_data: 'wiz_hr_pri:high' },
                  { text: '🔴 Urgent', callback_data: 'wiz_hr_pri:urgent' }
                ],
                [{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]
              ]
            }
          };
        }
      }

      if (activeState.flow === 'contribution') {
        if (activeState.step === 'summary') {
          dbOperations.setBotConversationState({
            platform: 'telegram',
            externalUserId: telegramUserId,
            chatId: String(chatId),
            communityId: targetComm.id,
            flow: 'contribution',
            step: 'evidence_url',
            payload: { ...activeState.payload, summary: rawText },
            ttlMinutes: 30
          });
          logMessage('ok', 'wizard:contribution:summary');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: `🔗 <b>Final Step — Evidence URL</b>\nReply with a valid public <code>https://</code> deliverable link (e.g. GitHub PR, Figma, Notion, Drive):`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'wiz_cancel' }]] }
          };
        }
        if (activeState.step === 'evidence_url') {
          const urlCheck = validateEvidenceUrl(rawText);
          if (!urlCheck.valid || !urlCheck.normalized) {
            logMessage('rejected', 'wizard:contribution:evidence_url', urlCheck.error || 'Invalid evidence URL');
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: `⚠️ ${escapeHtml(urlCheck.error || 'Please enter a valid https:// URL')} (or send /cancel to abort):`,
              parse_mode: 'HTML'
            };
          }
          dbOperations.setBotConversationState({
            platform: 'telegram',
            externalUserId: telegramUserId,
            chatId: String(chatId),
            communityId: targetComm.id,
            flow: 'contribution',
            step: 'confirm',
            payload: { ...activeState.payload, evidenceUrl: urlCheck.normalized },
            ttlMinutes: 30
          });
          logMessage('ok', 'wizard:contribution:evidence_url');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text:
              `📤 <b>Confirm Contribution Submission</b>\n\n` +
              `• <b>Summary</b>: ${escapeHtml(activeState.payload.summary)}\n` +
              `• <b>Evidence</b>: ${escapeHtml(rawText)}\n` +
              (activeState.payload.taskTitle ? `• <b>Task</b>: ${escapeHtml(activeState.payload.taskTitle)}` : ''),
            parse_mode: 'HTML',
            reply_markup: {
              inline_keyboard: [
                [
                  { text: '✅ Submit Evidence', callback_data: 'wiz_cnt_confirm' },
                  { text: '❌ Cancel', callback_data: 'wiz_cancel' }
                ]
              ]
            }
          };
        }
      }

      if (activeState.flow === 'offer_help' && activeState.step === 'proposal') {
        const res = await submitBotOfferForRequest({
          community: targetComm,
          actor: linkedUser,
          requestId: String(activeState.payload.requestId),
          proposal: rawText,
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!res.ok) {
          logMessage('rejected', 'wizard:offer_help', res.error);
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', 'wizard:offer_help');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `✅ <b>تم إرسال عرض المساعدة!</b>\nالطلب: <b>${escapeHtml(res.request.title)}</b>\nالعرض: ${escapeHtml(rawText)}`
            : `✅ <b>Helper Offer Sent!</b>\nRequest: <b>${escapeHtml(res.request.title)}</b>\nProposal: ${escapeHtml(rawText)}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: buildNavFooter(targetHubLink, undefined, isAr) }
        };
      }

      if (activeState.flow === 'review_reason' && activeState.step === 'note') {
        const res = await reviewBotContribution({
          community: targetComm,
          actor: linkedUser,
          contributionId: String(activeState.payload.contributionId),
          decision: activeState.payload.decision,
          reason: rawText,
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!res.ok) {
          logMessage('rejected', 'wizard:review_reason', res.error);
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', 'wizard:review_reason');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `✅ <b>تم تسجيل قرار المراجعة</b>\n\n` +
              `• <b>المساهمة</b>: ${escapeHtml(res.contribution.title)}\n` +
              `• <b>القرار</b>: <code>${escapeHtml(res.contribution.reviewStatus)}</code>\n` +
              `• <b>الملاحظة</b>: ${escapeHtml(rawText)}`
            : `✅ <b>Review Decision Recorded</b>\n\n` +
              `• <b>Contribution</b>: ${escapeHtml(res.contribution.title)}\n` +
              `• <b>Decision</b>: <code>${escapeHtml(res.contribution.reviewStatus)}</code>\n` +
              `• <b>Note</b>: ${escapeHtml(rawText)}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: buildNavFooter(targetHubLink, undefined, isAr) }
        };
      }

      if (activeState.flow === 'poll_create') {
        if (activeState.step === 'question') {
          if (rawText.length < 4) {
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: isAr ? '⚠️ سؤال التصويت قصير جداً. أرسل سؤالاً واضحاً أو /cancel:' : '⚠️ Poll question is too short. Reply with a clear question or /cancel:',
              parse_mode: 'HTML'
            };
          }
          dbOperations.setBotConversationState({
            platform: 'telegram',
            externalUserId: telegramUserId,
            chatId: String(chatId),
            communityId: targetComm.id,
            flow: 'poll_create',
            step: 'options',
            payload: { communityId: targetComm.id, question: rawText },
            ttlMinutes: 30
          });
          logMessage('ok', 'wizard:poll_create:question');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: isAr
              ? `🗳️ <b>إنشاء استطلاع — الخطوة 2/2</b>\nأرسل خيارات التصويت مفصولة بفاصلة أو <code>|</code> (خيارين على الأقل):`
              : `🗳️ <b>Create Poll — Step 2/2</b>\nReply with comma or <code>|</code> separated options (minimum 2):`,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
          };
        }
        if (activeState.step === 'options') {
          const opts = rawText
            .split(/\||,|،/)
            .map((s) => s.trim())
            .filter(Boolean);
          if (opts.length < 2) {
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: isAr ? '⚠️ يلزم خياران على الأقل مفصولان بفاصلة أو | :' : '⚠️ Please provide at least 2 options separated by commas or | :',
              parse_mode: 'HTML'
            };
          }
          const createdPoll = dbOperations.createPoll({
            communityId: targetComm.id,
            creatorId: linkedUser.id,
            question: String(activeState.payload.question),
            questionAr: isAr ? String(activeState.payload.question) : undefined,
            alternatives: opts.slice(0, 5).map((txt, idx) => ({
              id: `alt_${idx + 1}_${Date.now()}`,
              text: txt,
              votes: []
            }))
          });
          dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
          logMessage('ok', `wizard:poll_create:${createdPoll.id}`);
          return renderPollsView(targetComm, linkedUser, appUrl, chatId, isAr);
        }
      }

      if (activeState.flow === 'portfolio_add') {
        const parts = rawText.split('|').map((s) => s.trim());
        const res = await createBotPortfolioItem({
          community: targetComm,
          actor: linkedUser,
          title: parts[0] || '',
          deliveredResult: parts[1] || parts[0],
          evidenceUrl: parts[2] || undefined,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        logMessage('ok', 'wizard:portfolio_add');
        return renderPortfolioView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'trust_attest') {
        const parts = rawText.split('|').map((s) => s.trim());
        if (parts.length < 3) {
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: isAr ? '⚠️ الصيغة المطلوبة: <code>@المستخدم | الهدف | نص الشهادة</code>' : '⚠️ Format: <code>@member | Objective | Statement</code>',
            parse_mode: 'HTML'
          };
        }
        const res = await createBotTrustAttestation({
          community: targetComm,
          actor: linkedUser,
          counterpartyIdentifier: parts[0],
          objective: parts[1],
          statement: parts[2],
          evidenceUrl: parts[3] || undefined,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        if (!res.ok) {
          dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        logMessage('ok', 'wizard:trust_attest');
        return renderTrustView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'dispute_file') {
        const parts = rawText.split('|').map((s) => s.trim());
        const res = await fileBotDispute({
          community: targetComm,
          actor: linkedUser,
          reason: parts[0] || '',
          contributionId: parts[1] || undefined,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        logMessage('ok', 'wizard:dispute_file');
        return renderDisputesView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'shield_moderate') {
        const parts = rawText.split('|').map((s) => s.trim());
        if (!parts[0]) {
          return { method: 'sendMessage', chat_id: chatId, text: '⚠️ Specify target @member | reason', parse_mode: 'HTML' };
        }
        const res = await moderateBotMember({
          community: targetComm,
          actor: linkedUser,
          targetIdentifier: parts[0],
          action: (activeState.payload?.action || 'warn') as 'warn' | 'suspend' | 'reinstate',
          reason: parts[1] || 'Shield action via Telegram Bot',
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', 'wizard:shield_moderate');
        return renderShieldView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'knowledge_publish') {
        const parts = rawText.split('|').map((s) => s.trim());
        const res = await publishBotKnowledgeArticle({
          community: targetComm,
          actor: linkedUser,
          title: parts[0] || '',
          content: parts[1] || '',
          sourceUrl: parts[2] || undefined,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        logMessage('ok', 'wizard:knowledge_publish');
        return renderKnowledgeView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'event_create') {
        const parts = rawText.split('|').map((s) => s.trim());
        const res = await createBotEvent({
          community: targetComm,
          actor: linkedUser,
          title: parts[0] || '',
          date: parts[1] || '',
          location: parts[2] || 'Community Hub',
          description: parts[3] || undefined,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', 'wizard:event_create');
        return renderEventsView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'expert_publish') {
        const parts = rawText.split('|').map((s) => s.trim());
        const declaredSkills = (parts[0] || '').split(',').map((s) => s.trim()).filter(Boolean);
        const experienceBio = parts[1] || '';
        const availableSlots = (parts[2] || '').split(',').map((s) => s.trim()).filter(Boolean);
        const hoursPerWeek = parts[3] ? Number(parts[3]) : 3;
        const res = await upsertBotExpertProfile({
          community: targetComm,
          actor: linkedUser,
          declaredSkills,
          experienceBio,
          availableSlots,
          availableHoursPerWeek: hoursPerWeek,
          platform: 'telegram',
          externalUserId: telegramUserId,
          scopeKey: isGroupChat ? `telegram:${String(chatId)}` : targetComm.telegramConfig?.groupId ? `telegram:${targetComm.telegramConfig.groupId}` : undefined,
          explicitEnv: env
        });
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        logMessage('ok', `wizard:expert_publish:${res.profile.id}`);
        return renderExpertsView(targetComm, linkedUser, appUrl, chatId, isAr);
      }

      if (activeState.flow === 'expert_book') {
        let slot = '';
        let topic = '';
        if (activeState.step === 'topic_only' && activeState.payload?.chosenSlot) {
          slot = String(activeState.payload.chosenSlot);
          topic = rawText;
        } else {
          const parts = rawText.split('|').map((s) => s.trim());
          slot = parts.length >= 2 ? parts[0] : String(activeState.payload?.defaultSlot || 'Flexible Slot');
          topic = parts.length >= 2 ? parts[1] : parts[0];
        }
        const res = await bookBotExpertAppointment({
          community: targetComm,
          actor: linkedUser,
          expertProfileIdOrMember: String(activeState.payload?.expertProfileId || ''),
          requestedSlot: slot,
          topic,
          platform: 'telegram',
          externalUserId: telegramUserId,
          scopeKey: isGroupChat ? `telegram:${String(chatId)}` : targetComm.telegramConfig?.groupId ? `telegram:${targetComm.telegramConfig.groupId}` : undefined,
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', `wizard:expert_book:${res.appointment.id}`);
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `✅ <b>تم تأكيد حجز جلسة الخبير</b>\n• <b>الخبير</b>: ${escapeHtml(res.expertName)}\n• <b>الموعد</b>: ${escapeHtml(res.appointment.requestedSlot)}\n• <b>الموضوع</b>: ${escapeHtml(res.appointment.topic)}`
            : `✅ <b>1:1 Office Hours Confirmed</b>\n• <b>Expert</b>: ${escapeHtml(res.expertName)}\n• <b>Slot</b>: ${escapeHtml(res.appointment.requestedSlot)}\n• <b>Topic</b>: ${escapeHtml(res.appointment.topic)}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: buildNavFooter(targetHubLink, `menu_experts:${targetComm.id}`, isAr) }
        };
      }

      if (activeState.flow === 'qotd_answer') {
        const mamRes = await trackMonthlyActiveMemberForCommunity({
          communityId: targetComm.id,
          scopeKey: isGroupChat ? `telegram:${String(chatId)}` : targetComm.telegramConfig?.groupId ? `telegram:${targetComm.telegramConfig.groupId}` : undefined,
          userId: linkedUser.id,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!mamRes.allowed) {
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE)}`, parse_mode: 'HTML' };
        }
        const res = submitQotdAnswer({
          communityId: targetComm.id,
          userId: linkedUser.id,
          answer: rawText
        });
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', `wizard:qotd_answer:${res.response.id}`);
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `✅ <b>تم حفظ إجابتك على سؤال اليوم!</b>\n"${escapeHtml(res.response.answer)}"`
            : `✅ <b>Question of the Day answer saved!</b>\n"${escapeHtml(res.response.answer)}"`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: buildNavFooter(targetHubLink, `menu_discover:${targetComm.id}`, isAr) }
        };
      }

      if (activeState.flow === 'kudos_give') {
        const mamRes = await trackMonthlyActiveMemberForCommunity({
          communityId: targetComm.id,
          scopeKey: isGroupChat ? `telegram:${String(chatId)}` : targetComm.telegramConfig?.groupId ? `telegram:${targetComm.telegramConfig.groupId}` : undefined,
          userId: linkedUser.id,
          platform: 'telegram',
          externalUserId: telegramUserId,
          explicitEnv: env
        });
        dbOperations.clearBotConversationState('telegram', telegramUserId, String(chatId), env);
        if (!mamRes.allowed) {
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE)}`, parse_mode: 'HTML' };
        }
        const parts = rawText.split('|').map((s) => s.trim());
        const hasCat = parts.length >= 2 && ['helpful', 'mentor', 'builder', 'reviewer'].includes(parts[0].toLowerCase());
        const category = (hasCat ? parts[0].toLowerCase() : 'helpful') as KudosCategory;
        const message = hasCat ? parts.slice(1).join(' | ') : rawText;
        const res = giveMemberKudos({
          communityId: targetComm.id,
          fromUserId: linkedUser.id,
          toUserId: String(activeState.payload?.toUserId || ''),
          linkedEntityType: (activeState.payload?.linkedEntityType || 'contribution') as KudosLinkedEntityType,
          linkedEntityId: String(activeState.payload?.linkedEntityId || ''),
          category,
          message
        });
        if (!res.ok) {
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', `wizard:kudos_give:${res.kudos.id}`);
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `🙏 <b>تم إرسال الشكر بنجاح إلى ${escapeHtml(String(activeState.payload?.recipientName || 'العضو'))}!</b>\n• العمل المرتبط: ${escapeHtml(String(activeState.payload?.title || ''))}\n• الرسالة: "${escapeHtml(res.kudos.message)}"`
            : `🙏 <b>Kudos sent to ${escapeHtml(String(activeState.payload?.recipientName || 'Member'))}!</b>\n• Linked work: ${escapeHtml(String(activeState.payload?.title || ''))}\n• Note: "${escapeHtml(res.kudos.message)}"`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: buildNavFooter(targetHubLink, `menu_discover:${targetComm.id}`, isAr) }
        };
      }
    }
  }

  // Unhandled plain text inside Mini App Agent -> provide guided interactive agent suggestions
  if (rawText && !rawText.startsWith('/') && options?.isMiniApp && linkedUser && community) {
    logMessage('ok', 'miniapp_agent:guide');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🤖 <b>وكيل مجتمع ${escapeHtml(community.name)}</b>\n\nلم أفهم "<i>${escapeHtml(shortLabel(rawText, 48))}</i>" كأمر مباشر. يمكنك كتابة كلمات مثل: <code>مهامي</code>، <code>الطلبات</code>، <code>تصويت</code>، <code>طلب مساعدة: عنوان الطلب</code>، أو اختيار إجراء من الأزرار بالأسفل:`
        : `🤖 <b>${escapeHtml(community.name)} Bot Agent</b>\n\nI didn't recognize "<i>${escapeHtml(shortLabel(rawText, 48))}</i>" as a direct command. Try phrases like <code>my tasks</code>, <code>open requests</code>, <code>new request: Fix bug</code>, <code>polls</code>, or tap a quick action below:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          [
            { text: isAr ? '🆘 الطلبات' : '🆘 Open Requests', callback_data: safeCallbackData(`menu_requests:${community.id}`) },
            { text: isAr ? '📋 المهام' : '📋 Tasks', callback_data: safeCallbackData(`menu_tasks:${community.id}`) }
          ],
          [
            { text: isAr ? '➕ طلب مساعدة' : '➕ New Help Request', callback_data: 'menu_new_request' },
            { text: isAr ? '📤 تسليم مساهمة' : '📤 Log Contribution', callback_data: 'menu_contribution' }
          ],
          [
            { text: isAr ? '🎯 مهامي' : '🎯 My Tasks', callback_data: 'menu_mytasks' },
            { text: isAr ? '🗳️ التصويتات' : '🗳️ Polls', callback_data: safeCallbackData(`menu_polls:${community.id}`) }
          ],
          [
            { text: isAr ? '📅 الفعاليات' : '📅 Events', callback_data: safeCallbackData(`menu_events:${community.id}`) },
            { text: isAr ? '🏠 القائمة الرئيسية' : '🏠 Main Hub', callback_data: 'menu_home' }
          ]
        ]
      }
    };
  }

  // Non-command group chatter -> ignore silently
  if (rawText && !rawText.startsWith('/')) {
    return { ok: true, ignored: true };
  }

  // Native Telegram Chat Selection commands & deep links (/start pick_owner_group | /start pick_group | /connect_group | /join_group)
  if (
    !isGroupChat &&
    (normalizedCmd === '/connect_group' ||
      normalizedCmd === '/join_group' ||
      (normalizedCmd === '/start' && ['pick_owner_group', 'pick_group'].includes(argsText.toLowerCase())))
  ) {
    const pickerMode: 'owner' | 'member' =
      normalizedCmd === '/connect_group' || argsText.toLowerCase() === 'pick_owner_group' ? 'owner' : 'member';
    if (!linkedUser) {
      return buildLinkAccountReply(
        chatId,
        appUrl,
        isAr,
        pickerMode === 'owner'
          ? isAr
            ? 'ربط مجموعة تيليغرام'
            : 'Connect Telegram Group'
          : isAr
            ? 'اختيار مجموعة تيليغرام'
            : 'Choose Telegram Group'
      );
    }
    const permsList = TELEGRAM_PERMISSION_REASONS.map(
      (p) =>
        `• <b>${escapeHtml(isAr ? p.labelAr : p.labelEn)}</b>${
          p.required ? (isAr ? ' (مطلوب)' : ' (Required)') : ''
        }: ${escapeHtml(isAr ? p.reasonAr : p.reasonEn)}`
    ).join('\n');

    logMessage('ok', `picker:${pickerMode}`);
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text:
        pickerMode === 'owner'
          ? isAr
            ? `🔗 <b>ربط مجموعة تيليغرام (الاختيار الرسمي)</b>\n\n` +
              `اضغط الزر بالأسفل لاختيار مجموعتك مباشرة من واجهة تيليغرام دون كتابة الاسم أو المعرّف.\n\n` +
              `<b>أقل الصلاحيات المطلوبة وسببها:</b>\n${permsList}`
            : `🔗 <b>Connect Telegram Group (Native Picker)</b>\n\n` +
              `Tap the button below to pick your group directly inside Telegram — no need to type its name or ID.\n\n` +
              `<b>Minimum permissions & why:</b>\n${permsList}`
          : isAr
            ? `👥 <b>اختر مجموعة تيليغرام للانضمام</b>\n\n` +
              `اضغط الزر بالأسفل لاختيار مجموعة تحتوي على البوت للتحقق من عضويتك تلقائياً وفتح مساحة المجتمع.`
            : `👥 <b>Choose Telegram Group to Join</b>\n\n` +
              `Tap the button below to select a group where @${escapeHtml(botUsername)} is installed. We will verify your membership server-side and open the community.`,
      parse_mode: 'HTML',
      reply_markup: buildTelegramRequestChatKeyboard(pickerMode, isAr)
    };
  }

  // Command: /start (including deep links: chl_<id>, com_<slug>, p_<userId>, ref_<code>, mytasks, mycontributions, passport, etc.)
  if (normalizedCmd === '/start' || normalizedCmd === '/help') {
    const rawStartArg = normalizedCmd === '/start' ? argsText.trim() : '';
    const startArg = rawStartArg.toLowerCase();

    if (rawStartArg.startsWith('chl_')) {
      const challengeId = rawStartArg.slice(4).trim();
      const chSummary = buildPublicChallengeSummary(db, challengeId, appUrl, botUsername);
      if (!chSummary) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr ? '⚠️ هذا التحدي غير متاح للعرض العام أو غير موجود.' : '⚠️ This challenge is private or was not found.',
          parse_mode: 'HTML'
        };
      }
      const chTitle = isAr && chSummary.titleAr ? chSummary.titleAr : chSummary.title;
      logMessage('ok', `/start:chl:${challengeId}`);
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `🏆 <b>${escapeHtml(chTitle)}</b>\n🏘 ${escapeHtml(chSummary.communityName)}\n📊 التقدم الحقيقي: <b>${chSummary.currentProgress}/${chSummary.targetCount} (${chSummary.progressPct}%)</b>\n👥 المشاركون: ${chSummary.participantCount}\n\n${escapeHtml(chSummary.description.slice(0, 220))}`
          : `🏆 <b>${escapeHtml(chTitle)}</b>\n🏘 ${escapeHtml(chSummary.communityName)}\n📊 Real Progress: <b>${chSummary.currentProgress}/${chSummary.targetCount} (${chSummary.progressPct}%)</b>\n👥 Participants: ${chSummary.participantCount}\n\n${escapeHtml(chSummary.description.slice(0, 220))}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: isAr ? '🏆 صفحة التحدي' : '🏆 Open Challenge Page', url: chSummary.shareUrl },
              { text: isAr ? '🚀 انضم مجاناً' : '🚀 Join Free', url: chSummary.joinUrl }
            ],
            [{ text: isAr ? '🏘 صفحة المجتمع' : '🏘 Community Page', url: chSummary.communityUrl }]
          ]
        }
      };
    }

    if (rawStartArg.startsWith('com_')) {
      const slug = rawStartArg.slice(4).trim();
      const commSummary = buildPublicCommunitySummary(db, slug, appUrl, botUsername);
      if (!commSummary) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr ? '⚠️ هذا المجتمع خاص بدعوة فقط أو غير موجود.' : '⚠️ This community is invite-only or was not found.',
          parse_mode: 'HTML'
        };
      }
      const pageUrl = `${appUrl}/community/${encodeURIComponent(commSummary.slug)}`;
      logMessage('ok', `/start:com:${slug}`);
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `🌐 <b>${escapeHtml(commSummary.name)}</b>\n${escapeHtml((commSummary.description || '').slice(0, 220))}\n\n👥 الأعضاء الموثقون: ${commSummary.memberCount}\n✨ النتائج الموثقة: ${commSummary.verifiedOutcomesCount}\n🏆 تحديات نشطة: ${commSummary.activeChallengesCount}\n📅 فعاليات قادمة: ${commSummary.upcomingEventsCount}`
          : `🌐 <b>${escapeHtml(commSummary.name)}</b>\n${escapeHtml((commSummary.description || '').slice(0, 220))}\n\n👥 Verified Members: ${commSummary.memberCount}\n✨ Verified Outcomes: ${commSummary.verifiedOutcomesCount}\n🏆 Active Challenges: ${commSummary.activeChallengesCount}\n📅 Upcoming Events: ${commSummary.upcomingEventsCount}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [
              { text: isAr ? '🌐 فتح صفحة المجتمع' : '🌐 Open Community Page', url: pageUrl },
              { text: isAr ? '🚀 انضم مجاناً' : '🚀 Join Free', url: commSummary.joinUrl }
            ]
          ]
        }
      };
    }

    if (rawStartArg.startsWith('p_')) {
      const targetUserId = rawStartArg.slice(2).trim();
      const targetUser = (db.users || []).find((u) => u.id === targetUserId);
      if (!targetUser || !isPassportPubliclyVisible(targetUser)) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr ? '🔒 جواز السفر هذا خاص أو غير موجود.' : '🔒 This member passport is private or was not found.',
          parse_mode: 'HTML'
        };
      }
      const passportUrl = `${appUrl}/p/${encodeURIComponent(targetUser.id)}`;
      const displayName = targetUser.passport?.displayName || targetUser.name;
      const verifiedCount = (db.contributions || []).filter(
        (c) => c.memberId === targetUser.id && c.reviewStatus === 'verified' && c.sharingValidity !== false
      ).length;
      const skillsPreview = targetUser.privacy?.showSkills
        ? (targetUser.passport?.skills || [])
            .filter((s) => !targetUser.privacy?.showVerifiedOnly || s.verified)
            .slice(0, 5)
            .map((s) => s.name)
            .join(', ')
        : '';
      logMessage('ok', `/start:p:${targetUserId}`);
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `🪪 <b>${escapeHtml(displayName)}</b>\n✅ المساهمات الموثقة: ${verifiedCount}${skillsPreview ? `\n🧠 المهارات: ${escapeHtml(skillsPreview)}` : ''}`
          : `🪪 <b>${escapeHtml(displayName)}</b>\n✅ Verified Contributions: ${verifiedCount}${skillsPreview ? `\n🧠 Skills: ${escapeHtml(skillsPreview)}` : ''}`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: isAr ? '🪪 فتح الجواز العام' : '🪪 Open Public Passport', url: passportUrl }],
            [{ text: isAr ? '🚀 أنشئ جوازك المجاني' : '🚀 Create Your Free Passport', url: `${appUrl}/auth/signup` }]
          ]
        }
      };
    }

    if (rawStartArg.startsWith('ref_')) {
      const refCode = rawStartArg.slice(4).trim();
      const tracked = trackReferralEvent(refCode, 'click');
      const refUrl = `${appUrl}/auth/signup?ref=${encodeURIComponent(refCode)}`;
      logMessage('ok', `/start:ref:${refCode}`);
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: tracked.success
          ? isAr
            ? `🎉 <b>دعوة للانضمام إلى Community OS</b>\nأنشئ جواز سفرك الموثق ومحفظة إنجازاتك وأهدافك الشخصية مجاناً — حتى قبل الانضمام لأي مجتمع.`
            : `🎉 <b>You're Invited to Community OS</b>\nBuild your free Member Passport, Outcome Portfolio, and Personal Goals — even before joining any community.`
          : isAr
            ? `👋 مرحباً بك في Community OS! أنشئ حسابك المجاني وابدأ ببناء سجل إنجازاتك.`
            : `👋 Welcome to Community OS! Create your free account and start building your verified outcome record.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: isAr ? '🚀 ابدأ مجاناً' : '🚀 Start Free', url: refUrl }]
          ]
        }
      };
    }

    if (startArg === 'mytasks') {
      if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr, 'My Tasks');
      if (!community) {
        return { method: 'sendMessage', chat_id: chatId, text: `Join a community at ${escapeHtml(appUrl)} first.`, parse_mode: 'HTML' };
      }
      const view = renderPrivateMyTasksText(linkedUser, community, isAr);
      logMessage('ok', '/start:mytasks');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (startArg === 'mycontributions') {
      if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr, 'My Contributions');
      if (!community) {
        return { method: 'sendMessage', chat_id: chatId, text: `Join a community at ${escapeHtml(appUrl)} first.`, parse_mode: 'HTML' };
      }
      const view = renderPrivateMyContributionsText(linkedUser, community, appUrl, isAr);
      logMessage('ok', '/start:mycontributions');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (startArg === 'passport') {
      if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr, 'Member Passport');
      if (!community) {
        return { method: 'sendMessage', chat_id: chatId, text: `Join a community at ${escapeHtml(appUrl)} first.`, parse_mode: 'HTML' };
      }
      const view = renderPrivatePassportText(linkedUser, community, appUrl, isAr);
      logMessage('ok', '/start:passport');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (startArg === 'notifications') {
      if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr, isAr ? 'الإشعارات' : 'Notifications');
      if (!community) {
        return { method: 'sendMessage', chat_id: chatId, text: isAr ? `انضم إلى مجتمع عبر ${escapeHtml(appUrl)} أولاً.` : `Join a community at ${escapeHtml(appUrl)} first.`, parse_mode: 'HTML' };
      }
      const view = renderNotificationsText(linkedUser, community, isAr);
      logMessage('ok', '/start:notifications');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (startArg === 'commitments') {
      if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr, isAr ? 'الالتزامات' : 'Commitments');
      if (!community) {
        return { method: 'sendMessage', chat_id: chatId, text: isAr ? `انضم إلى مجتمع عبر ${escapeHtml(appUrl)} أولاً.` : `Join a community at ${escapeHtml(appUrl)} first.`, parse_mode: 'HTML' };
      }
      const view = renderPrivateCommitmentsText(linkedUser, community, isAr);
      logMessage('ok', '/start:commitments');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: view.text,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
      };
    }

    if (startArg && linkedUser && community && linkedUser.platformRole !== 'platform_admin' && community.ownerId !== linkedUser.id) {
      const deepMem = db.memberships.find((m) => m.communityId === community.id && m.userId === linkedUser.id);
      if (deepMem && !isMembershipActive(deepMem)) {
        logMessage('rejected', `/start:${startArg}`, 'Suspended or removed member');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: `⛔ <b>Access Denied</b>: Your membership in "${escapeHtml(community.name)}" is ${escapeHtml(deepMem.status || deepMem.moderationStatus || 'revoked')}.`,
          parse_mode: 'HTML'
        };
      }
    }

    if (startArg === 'requests' && linkedUser && community) {
      if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
        return { method: 'sendMessage', chat_id: chatId, text: '⚠️ Help Requests are disabled in bot settings.', parse_mode: 'HTML' };
      }
      logMessage('ok', '/start:requests');
      return renderRequestsView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'tasks' && linkedUser && community) {
      if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
        return { method: 'sendMessage', chat_id: chatId, text: '⚠️ Tasks are disabled in bot settings.', parse_mode: 'HTML' };
      }
      logMessage('ok', '/start:tasks');
      return renderTasksView(community, appUrl, chatId, isAr);
    }

    if (startArg === 'events' && linkedUser && community) {
      if (!isBotServiceEnabled(community, 'telegram', 'events')) {
        return { method: 'sendMessage', chat_id: chatId, text: '⚠️ Events are disabled in bot settings.', parse_mode: 'HTML' };
      }
      logMessage('ok', '/start:events');
      return renderEventsView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'polls' && community) {
      logMessage('ok', '/start:polls');
      return renderPollsView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'portfolio' && linkedUser && community) {
      logMessage('ok', '/start:portfolio');
      return renderPortfolioView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'trust' && community) {
      logMessage('ok', '/start:trust');
      return renderTrustView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'disputes' && community) {
      logMessage('ok', '/start:disputes');
      return renderDisputesView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'knowledge' && community) {
      logMessage('ok', '/start:knowledge');
      return renderKnowledgeView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'experts' && community) {
      logMessage('ok', '/start:experts');
      return renderExpertsView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (startArg === 'discover' && community) {
      logMessage('ok', '/start:discover');
      return renderDiscoverView(community, linkedUser, appUrl, chatId, isAr);
    }

    if (!community) {
      logMessage('ok', normalizedCmd);
      if (!linkedUser) {
        return buildLinkAccountReply(chatId, appUrl, isAr, isAr ? 'مرحباً بك في Community OS' : 'Welcome to Community OS');
      }
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `👋 <b>مرحباً مجدداً، ${escapeHtml(linkedUser.name)}!</b>\n\n` +
            `حسابك في تيليغرام مربوط، لكنك لم تنضم أو تنشئ مجتمعاً بعد.\n` +
            `افتح ${escapeHtml(appUrl)} لإنشاء أول مجتمع أو استخدام كود دعوة.`
          : `👋 <b>Welcome back, ${escapeHtml(linkedUser.name)}!</b>\n\n` +
            `Your Telegram is linked, but you haven't joined or created a community yet.\n` +
            `Open ${escapeHtml(appUrl)} to create your first community or redeem an invite code.`,
        parse_mode: 'HTML'
      };
    }

    logMessage('ok', normalizedCmd);
    if (normalizedCmd === '/help') {
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `🤖 <b>أوامر بوت Community OS (${escapeHtml(community.name)})</b>\n\n` +
            `• /hub — مركز المجتمع التفاعلي\n` +
            `• /miniapp (أو /agent) — فتح وكيل التطبيق المصغر للمجموعة\n` +
            `• /switch — تبديل المجتمع أو المجموعة النشطة\n` +
            `• /requests — تصفح الطلبات وتقديم المساعدة\n` +
            `• /help_request — معالج إنشاء طلب مساعدة\n` +
            `• /offers — مراجعة والرد على عروض المساعدة\n` +
            `• /tasks — تصفح المهام والتطوع وتنفيذها\n` +
            `• /mytasks — مهامك المسندة (خاص)\n` +
            `• /mycontributions — مساهماتك وحالة مراجعتها (خاص)\n` +
            `• /commitments — التزامات PromiseGraph الخاصة بك\n` +
            `• /passport — جواز المساهم الخاص بك\n` +
            `• /portfolio — سجل المخرجات المهني\n` +
            `• /contribution — معالج تسليم إثبات المساهمة\n` +
            `• /trust — شهادات الثقة المتبادلة (TrustGraph)\n` +
            `• /disputes — تقديم ومراجعة النزاعات\n` +
            `• /shield — درع الحماية وإجراءات الإشراف\n` +
            `• /knowledge — قاعدة المعرفة والمصادر الموثوقة\n` +
            `• /experts — تصفح الخبراء وحجز جلسة 1:1\n` +
            `• /polls & /poll — التصويتات وإنشاء قرار\n` +
            `• /events & /event_create — الفعاليات وجدولة حدث جديد\n` +
            `• /discover — اكتشف والعب: المهام اليومية والتحديات والشارات\n` +
            `• /checkin — تسجيل الحضور اليومي\n` +
            `• /qotd — سؤال اليوم التفاعلي\n` +
            `• /kudos — شكر الأعضاء المرتبط بعمل حقيقي\n` +
            `• /leaderboard — لوحة الشرف الأسبوعية\n` +
            `• /notifications — إشعاراتك الخاصة\n` +
            `• /info — معلومات وقوانين المجتمع\n` +
            `• /connect — ربط الحساب أو المجموعة\n` +
            `• /status — حالة البوت والـ Webhook والصلاحيات\n` +
            `• /cancel — إلغاء أي معالج نشط\n\n` +
            `🔒 <a href="${escapeHtml(`${appUrl}/privacy`)}">الخصوصية</a> • <a href="${escapeHtml(`${appUrl}/terms`)}">الشروط</a> • <a href="${escapeHtml(`${appUrl}/support`)}">الدعم والأخطاء</a>\n` +
            `📧 ${escapeHtml(COMPANY_SUPPORT_EMAIL)}`
          : `🤖 <b>Community OS Bot Commands (${escapeHtml(community.name)})</b>\n\n` +
            `• /hub (or /community) — Interactive community hub\n` +
            `• /miniapp (or /agent) — Launch interactive group Mini App agent\n` +
            `• /switch — Switch active community, group, or server\n` +
            `• /requests — Browse requests & offer help\n` +
            `• /help_request — Guided help request wizard\n` +
            `• /offers — Review & decide on assistance offers\n` +
            `• /tasks — Browse tasks, view details & volunteer\n` +
            `• /mytasks — Private view of your assigned tasks\n` +
            `• /mycontributions — Private view of your contributions & reviews\n` +
            `• /commitments — Private PromiseGraph commitments\n` +
            `• /passport — Private view of your Member Passport\n` +
            `• /portfolio — Manage your Outcome Portfolio\n` +
            `• /contribution — Submit evidence wizard\n` +
            `• /trust — Mutual attestations & TrustGraph\n` +
            `• /disputes — File, review & resolve disputes\n` +
            `• /shield — Community Shield moderation queue\n` +
            `• /knowledge — Search & publish knowledge guides\n` +
            `• /experts — Browse experts & book 1:1 office hours\n` +
            `• /polls & /poll — Vote & create Poll2Plan decisions\n` +
            `• /events & /event_create — View events, RSVP & schedule events\n` +
            `• /discover — Discover & Play: daily quest, challenges, badges & QOTD\n` +
            `• /checkin — Record daily check-in & streak\n` +
            `• /qotd — View or answer Question of the Day\n` +
            `• /kudos — Send peer Kudos linked to real work\n` +
            `• /leaderboard — Weekly opt-in verified impact leaderboard\n` +
            `• /notifications — Private inbox notifications\n` +
            `• /info — Community overview & rules\n` +
            `• /connect — Link Telegram profile or group\n` +
            `• /status — Check bot, webhook & group permission status\n` +
            `• /cancel — Abort any active wizard\n\n` +
            `🔒 <a href="${escapeHtml(`${appUrl}/privacy`)}">Privacy</a> • <a href="${escapeHtml(`${appUrl}/terms`)}">Terms</a> • <a href="${escapeHtml(`${appUrl}/support`)}">Support &amp; Bugs</a>\n` +
            `📧 ${escapeHtml(COMPANY_SUPPORT_EMAIL)}`,
        parse_mode: 'HTML',
        reply_markup: buildMainMenuKeyboard(community, hubLink, isAr, multiCommCount, {
          allowWebApp: !isGroupChat,
          botUsername,
          groupChatId: isGroupChat ? String(chatId) : undefined
        })
      };
    }

    return renderHubView(community, linkedUser, appUrl, chatId, isAr, undefined, isGroupChat, telegramUserId, botUsername);
  }

  // Commands requiring linked user / community context
  if (normalizedCmd === '/connect') {
    const codeArg = argsText.split(/\s+/)[0]?.trim() || '';

    if (codeArg && /^OS-/i.test(codeArg)) {
      if (!telegramUserId) {
        return { method: 'sendMessage', chat_id: chatId, text: '❌ Missing Telegram sender ID.', parse_mode: 'HTML' };
      }
      const displayHandle = telegramUsername || '';
      const verifyRes = dbOperations.verifyIdentityChallenge(codeArg, telegramUserId, displayHandle);
      if (!verifyRes.success || !verifyRes.user) {
        logMessage('rejected', '/connect:personal', verifyRes.message);
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: `❌ <b>Verification Failed</b>: ${escapeHtml(verifyRes.message)}`,
          parse_mode: 'HTML'
        };
      }
      const userComms = getUserCommunitiesForBot(db, verifyRes.user.id);
      const nextComm = community || userComms[0] || null;
      logMessage('ok', '/connect:personal');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text:
          `✅ <b>Telegram Account Linked Successfully!</b>\n\n` +
          `• <b>Profile</b>: ${escapeHtml(verifyRes.user.name)}\n` +
          `• <b>Telegram ID</b>: <code>${escapeHtml(telegramUserId)}</code>`,
        parse_mode: 'HTML',
        reply_markup: nextComm
          ? buildMainMenuKeyboard(nextComm, `${appUrl}/l/${getCommunityHubSlug(nextComm, db.links)}`, isAr, userComms.length, {
              allowWebApp: !isGroupChat,
              botUsername,
              groupChatId: isGroupChat ? String(chatId) : undefined
            })
          : undefined
      };
    }

    if (codeArg && /^CONNECT-TG-/i.test(codeArg)) {
      if (!isGroupChat) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `⚠️ أكواد ربط المجموعات (<code>CONNECT-TG-...</code>) يجب إرسالها داخل مجموعة تيليغرام المستهدفة وليس في المحادثة الخاصة.`
            : `⚠️ Group codes (<code>CONNECT-TG-...</code>) must be sent inside the target Telegram group, not private DM.`,
          parse_mode: 'HTML'
        };
      }
      let botPermissions: string[] = [];
      let botMissingPermissions: string[] = [];
      let botIsAdminFlag: boolean | null = null;
      if (token && telegramUserId) {
        const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
        try {
          const botIdPrefix = token.split(':')[0];
          const [adminCheckRes, botCheckRes] = await Promise.all([
            fetch(`${tgBase}/bot${token}/getChatMember?chat_id=${chatId}&user_id=${telegramUserId}`),
            /^\d+$/.test(botIdPrefix)
              ? fetch(`${tgBase}/bot${token}/getChatMember?chat_id=${chatId}&user_id=${botIdPrefix}`).catch(() => null)
              : Promise.resolve(null)
          ]);
          const adminCheckJson = (await adminCheckRes.json()) as any;
          if (!adminCheckRes.ok || !adminCheckJson.ok) {
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: isAr
                ? `⚠️ تعذر التحقق من صلاحيات المشرف (${escapeHtml(adminCheckJson?.description || 'خطأ API')}). تأكد من أن البوت مشرف في المجموعة.`
                : `⚠️ Group admin verification failed (${escapeHtml(adminCheckJson?.description || 'API error')}). Ensure bot is an admin in this group.`,
              parse_mode: 'HTML'
            };
          }
          if (!['creator', 'administrator'].includes(adminCheckJson.result?.status)) {
            return {
              method: 'sendMessage',
              chat_id: chatId,
              text: isAr
                ? `⛔ فقط مشرفو المجموعة أو مالكها يمكنهم ربط مجموعة تيليغرام هذه.`
                : `⛔ Only verified group administrators or the group owner can link this Telegram group.`,
              parse_mode: 'HTML'
            };
          }
          if (botCheckRes?.ok) {
            const botCheckJson = (await botCheckRes.json()) as any;
            if (botCheckJson?.ok && botCheckJson?.result) {
              const bStatus = String(botCheckJson.result.status || '');
              botIsAdminFlag = ['creator', 'administrator'].includes(bStatus);
              if (botCheckJson.result.can_send_messages !== false) botPermissions.push('Send Messages');
              else botMissingPermissions.push('Send Messages');
              if (botIsAdminFlag) botPermissions.push('Group Administrator');
              else botMissingPermissions.push('Group Administrator');
              if (botCheckJson.result.can_pin_messages || bStatus === 'creator') botPermissions.push('Pin Messages (Optional)');
            }
          }
        } catch {
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: isAr
              ? `⚠️ تعذر الوصول إلى Telegram API للتحقق من صلاحيات مشرف المجموعة.`
              : `⚠️ Could not reach Telegram API to verify group admin permissions.`,
            parse_mode: 'HTML'
          };
        }
      }

      const groupTitle = message.chat?.title || 'Telegram Group';
      const pendingChallenge = (db.groupConnectionChallenges || []).find(
        (ch) => ch.code.toUpperCase() === codeArg.toUpperCase() && !ch.isUsed
      );
      if (pendingChallenge) {
        const groupEntCheck = verifyCommunityEntitlement(
          pendingChallenge.communityId,
          'telegram_group_connect',
          String(chatId)
        );
        if (!groupEntCheck.allowed) {
          logMessage('rejected', '/connect:group_cap', groupEntCheck.reason || 'Telegram group limit reached');
          return {
            method: 'sendMessage',
            chat_id: chatId,
            text: `⛔ <b>Plan Limit Reached</b>: ${escapeHtml(groupEntCheck.reason || 'Workspace Telegram group limit reached.')}`,
            parse_mode: 'HTML'
          };
        }
      }
      const verifyRes = dbOperations.verifyTelegramGroupConnection(
        codeArg,
        String(chatId),
        groupTitle,
        telegramUserId,
        telegramUsername
      );
      if (!verifyRes.success || !verifyRes.community) {
        logMessage('rejected', '/connect:group', verifyRes.message);
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: `❌ <b>Connection Failed</b>: ${escapeHtml(verifyRes.message)}`,
          parse_mode: 'HTML'
        };
      }
      if (botIsAdminFlag !== null) {
        dbOperations.updateBotMembershipState({
          platform: 'telegram',
          chatOrServerId: String(chatId),
          title: groupTitle,
          inGroup: true,
          isAdmin: botIsAdminFlag,
          permissions: botPermissions,
          missingPermissions: botMissingPermissions
        });
      }
      const targetComm = verifyRes.community;
      const targetHubLink = `${appUrl}/l/${getCommunityHubSlug(targetComm, db.links)}`;
      logMessage('ok', '/connect:group');
      const botAdminNotice =
        botIsAdminFlag === false
          ? isAr
            ? `\n⚠️ <i>ملاحظة: قم بترقية البوت إلى مشرف (Administrator) مع صلاحية تثبيت الرسائل لضمان عمل كل الميزات.</i>`
            : `\n⚠️ <i>Note: Promote @${escapeHtml(botUsername)} to Group Administrator with Pin Messages permission for full menu pinning.</i>`
          : '';
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `🎉 <b>تم ربط مجموعة تيليغرام بنجاح!</b>\n\n` +
            `• <b>المجتمع</b>: ${escapeHtml(targetComm.name)}\n` +
            `• <b>المجموعة</b>: ${escapeHtml(groupTitle)}\n` +
            `• <b>معرف المجموعة (Chat ID)</b>: <code>${escapeHtml(chatId)}</code>${botAdminNotice}`
          : `🎉 <b>Telegram Group Connected!</b>\n\n` +
            `• <b>Community</b>: ${escapeHtml(targetComm.name)}\n` +
            `• <b>Group</b>: ${escapeHtml(groupTitle)}\n` +
            `• <b>Chat ID</b>: <code>${escapeHtml(chatId)}</code>${botAdminNotice}`,
        parse_mode: 'HTML',
        reply_markup: buildMainMenuKeyboard(targetComm, targetHubLink, isAr, 0, {
          allowWebApp: false,
          botUsername,
          groupChatId: String(chatId)
        })
      };
    }

    return buildLinkAccountReply(chatId, appUrl, isAr);
  }

  if (normalizedCmd === '/status') {
    logMessage('ok', '/status');
    const targetGroupId = isGroupChat ? String(chatId) : community?.telegramConfig?.groupId;
    let liveBotMemberText = community?.telegramConfig?.connected
      ? community.telegramConfig.botIsAdmin
        ? isAr ? '✅ مشرف في المجموعة' : '✅ Admin in group'
        : isAr ? '⚠️ عضو (يحتاج ترقية لمشرف)' : '⚠️ Member (needs Admin role)'
      : isAr ? 'غير مربوط' : 'Not linked';
    let liveWebhookText = community?.telegramConfig?.webhookActive ? '✅ Active' : '⚠️ Pending sync';

    if (token && targetGroupId && /^-?\d+$/.test(targetGroupId)) {
      const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
      const botIdPrefix = token.split(':')[0];
      try {
        if (/^\d+$/.test(botIdPrefix)) {
          const mRes = await fetch(`${tgBase}/bot${token}/getChatMember?chat_id=${targetGroupId}&user_id=${botIdPrefix}`);
          const mJson = (await mRes.json()) as any;
          if (mJson?.ok && mJson?.result) {
            const st = String(mJson.result.status || '');
            const isAd = ['creator', 'administrator'].includes(st);
            const inG = !['left', 'kicked'].includes(st);
            liveBotMemberText = !inG
              ? isAr ? '❌ البوت خارج المجموعة' : '❌ Bot not in group'
              : isAd
              ? isAr ? '✅ مشرف نشط في المجموعة' : '✅ Active Group Admin'
              : isAr ? `⚠️ عضو (${st}) — يرجى ترقيته لمشرف` : `⚠️ Member (${st}) — promote to Admin`;
          }
        }
        const whRes = await fetch(`${tgBase}/bot${token}/getWebhookInfo`).catch(() => null);
        if (whRes?.ok) {
          const whJson = (await whRes.json()) as any;
          const info = whJson?.result;
          if (info?.url && !info.last_error_message) {
            liveWebhookText = `✅ Active`;
          } else if (info?.last_error_message) {
            liveWebhookText = `⚠️ Error: ${info.last_error_message}`;
          } else {
            liveWebhookText = `⚠️ URL empty`;
          }
        }
      } catch {
        // fallback to cached state
      }
    }

    const modeText = community?.telegramConfig?.botIsAdmin
      ? isAr
        ? 'Verified Membership Mode (البوت مشرف — يتيح التحقق الدقيق من العضوية والأحداث؛ لا نخزن محادثات الأعضاء)'
        : 'Verified Membership Mode (Bot is Admin — enables accurate member verification & events; casual chatter is never stored)'
      : isAr
        ? 'Basic Connection Mode (وضع الخصوصية الأساسي — يعمل عبر الأوامر الصريحة والـ Mini App دون صلاحيات إشراف)'
        : 'Basic Connection Mode (Privacy Mode — works via explicit commands & Mini App without admin rights)';

    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `<b>حالة بوت Community OS</b>: <code>ONLINE</code>\n\n` +
          `• <b>البوت</b>: @${escapeHtml(botUsername)}\n` +
          `• <b>المجتمع النشط</b>: ${community ? `${escapeHtml(community.name)} (<code>${escapeHtml(community.id)}</code>)` : 'غير مربوط'}\n` +
          `• <b>معرف الدردشة (Chat ID)</b>: <code>${escapeHtml(targetGroupId || chatId)}</code>\n` +
          `• <b>صلاحيات البوت</b>: ${liveBotMemberText}\n` +
          `• <b>نمط الربط والخصوصية</b>: ${escapeHtml(modeText)}\n` +
          `• <b>حالة الـ Webhook</b>: ${liveWebhookText}\n` +
          `• <b>ملفك الشخصي</b>: ${linkedUser ? `✅ ${escapeHtml(linkedUser.name)}` : 'غير مربوط (/connect)'}\n` +
          `• <b>رابط المركز</b>: ${escapeHtml(hubLink)}`
        : `<b>Community OS Bot Status</b>: <code>ONLINE</code>\n\n` +
          `• <b>Bot</b>: @${escapeHtml(botUsername)}\n` +
          `• <b>Active Community</b>: ${community ? `${escapeHtml(community.name)} (<code>${escapeHtml(community.id)}</code>)` : 'Not linked'}\n` +
          `• <b>Chat ID</b>: <code>${escapeHtml(targetGroupId || chatId)}</code>\n` +
          `• <b>Bot Permissions</b>: ${liveBotMemberText}\n` +
          `• <b>Connection Mode</b>: ${escapeHtml(modeText)}\n` +
          `• <b>Webhook</b>: ${liveWebhookText}\n` +
          `• <b>Your Profile</b>: ${linkedUser ? `✅ ${escapeHtml(linkedUser.name)}` : 'Not linked (/connect)'}\n` +
          `• <b>Hub URL</b>: ${escapeHtml(hubLink)}`,
      parse_mode: 'HTML'
    };
  }

  // Allow /hub, /community, /miniapp, or /agent inside a linked Telegram group even before OIDC sign-in
  if (
    (normalizedCmd === '/hub' || normalizedCmd === '/community' || normalizedCmd === '/miniapp' || normalizedCmd === '/agent') &&
    isGroupChat &&
    community &&
    telegramUserId
  ) {
    const mamGroupHub = await trackMonthlyActiveMemberForCommunity({
      communityId: community.id,
      scopeKey: `telegram:${String(chatId)}`,
      userId: linkedUser?.id,
      platform: 'telegram',
      externalUserId: telegramUserId,
      explicitEnv: env
    });
    if (!mamGroupHub.allowed) {
      logMessage('rejected', normalizedCmd, 'Workspace MAM capacity reached');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: `⚠️ ${escapeHtml(mamGroupHub.memberMessage || MEMBER_CAPACITY_MESSAGE)}`,
        parse_mode: 'HTML'
      };
    }
    if (linkedUser) {
      const existingMem = db.memberships.find(
        (m) => m.communityId === community.id && m.userId === linkedUser.id
      );
      if (
        existingMem &&
        (existingMem.moderationStatus === 'suspended' ||
          existingMem.status === 'suspended' ||
          existingMem.status === 'removed')
      ) {
        logMessage('rejected', normalizedCmd, 'Suspended or removed member blocked from entry ticket');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: `⛔ <b>Access Denied</b>: Your membership in this community is ${escapeHtml(existingMem.status === 'removed' ? 'removed' : 'suspended')}.${existingMem.revocationReason ? ` (${escapeHtml(existingMem.revocationReason)})` : ''}`,
          parse_mode: 'HTML'
        };
      }
    }

    if (normalizedCmd === '/miniapp' || normalizedCmd === '/agent') {
      const groupMiniUrl = buildMiniAppDirectUrl(botUsername, community.id, String(chatId));
      logMessage('ok', `${normalizedCmd}:group_direct_link`);
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `📱 <b>وكيل التطبيق المصغر لمجموعة ${escapeHtml(community.name)}</b>\n\n` +
            `اضغط الزر بالأسفل لفتح التطبيق المصغر مباشرة داخل تيليغرام وتوثيق عضويتك في هذه المجموعة تلقائياً.\n` +
            `كل الطلبات والمهام والتصويتات داخل التطبيق المصغر تتزامن مباشرة مع هذه المجموعة:`
          : `📱 <b>${escapeHtml(community.name)} — Group Mini App Agent</b>\n\n` +
            `Tap below to launch the interactive Mini App directly from this group. Your Telegram group membership is verified automatically and all actions sync live back here:`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: isAr ? '📱 فتح وكيل التطبيق المصغر للمجموعة' : '📱 Open Group Mini App Agent', url: groupMiniUrl }],
            [{ text: isAr ? '🏠 مركز المجموعة التفاعلي' : '🏠 Group Action Hub', callback_data: 'menu_home' }]
          ]
        }
      };
    }

    logMessage('ok', `${normalizedCmd}:entry_ticket`);
    return renderHubView(community, linkedUser, appUrl, chatId, isAr, undefined, true, telegramUserId, botUsername);
  }

  // Enforce authenticated user profile on all personal/domain commands in private chat, and require community
  if (!linkedUser) {
    logMessage('rejected', normalizedCmd, 'Unlinked user');
    return buildLinkAccountReply(chatId, appUrl, isAr, normalizedCmd);
  }

  if (!community) {
    logMessage('rejected', normalizedCmd, 'No community membership');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `أنت لست عضواً في أي مجتمع بعد. انضم أو أنشئ مجتمعاً عبر ${escapeHtml(appUrl)} أولاً.`
        : `You are not a member of any community yet. Join or create one at ${escapeHtml(appUrl)} first.`,
      parse_mode: 'HTML'
    };
  }

  // Group DM Privacy Boundary for /mytasks, /mycontributions, /passport, /notifications, and /commitments
  if (
    isGroupChat &&
    (normalizedCmd === '/mytasks' ||
      normalizedCmd === '/mycontributions' ||
      normalizedCmd === '/contributions' ||
      normalizedCmd === '/passport' ||
      normalizedCmd === '/notifications' ||
      normalizedCmd === '/commitments')
  ) {
    const key =
      normalizedCmd === '/mytasks'
        ? 'mytasks'
        : normalizedCmd === '/mycontributions' || normalizedCmd === '/contributions'
        ? 'mycontributions'
        : normalizedCmd === '/notifications'
        ? 'notifications'
        : normalizedCmd === '/commitments'
        ? 'commitments'
        : 'passport';
    const dmView =
      key === 'mytasks'
        ? renderPrivateMyTasksText(linkedUser, community, isAr)
        : key === 'mycontributions'
        ? renderPrivateMyContributionsText(linkedUser, community, appUrl, isAr)
        : key === 'notifications'
        ? renderNotificationsText(linkedUser, community, isAr)
        : key === 'commitments'
        ? renderPrivateCommitmentsText(linkedUser, community, isAr)
        : renderPrivatePassportText(linkedUser, community, appUrl, isAr);
    const dmRes = await sendTelegramDirectMessage(telegramUserId, dmView.text, dmView.buttons, env);
    logMessage('ok', `${normalizedCmd}:privacy_dm`);
    const labelAr =
      key === 'mytasks'
        ? 'قائمة مهامك الخاصة'
        : key === 'mycontributions'
        ? 'مساهماتك الخاصة'
        : key === 'notifications'
        ? 'إشعاراتك الخاصة'
        : key === 'commitments'
        ? 'التزاماتك الخاصة'
        : 'جواز العضو الخاص بك';
    const labelEn =
      key === 'mytasks'
        ? 'personal task queue'
        : key === 'mycontributions'
        ? 'personal contributions'
        : key === 'notifications'
        ? 'private notifications'
        : key === 'commitments'
        ? 'private commitments'
        : 'Member Passport';
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: dmRes.ok
        ? isAr
          ? `🔒 <b>حماية الخصوصية</b>\nتم إرسال ${labelAr} إليك في المحادثة الخاصة. اضغط أدناه للفتح:`
          : `🔒 <b>Privacy Protected</b>\nSent your ${labelEn} privately via DM. Tap below to open:`
        : isAr
        ? `🔒 <b>حماية الخصوصية — ابدأ محادثة خاصة أولاً</b>\nلإرسال ${labelAr} في الخاص، افتح @${escapeHtml(botUsername)} واضغط <b>Start / ابدأ</b> أولاً:`
        : `🔒 <b>Privacy Protected — Start Bot DM First</b>\nTo receive your ${labelEn} privately, open @${escapeHtml(botUsername)} and tap <b>Start</b> first:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: isAr ? '📩 فتح الخاص والضغط على Start' : '📩 Open Private Bot DM (Tap Start)', url: `https://t.me/${botUsername}?start=${key}` }]]
      }
    };
  }

  // Enforce MAM on active member participation commands (while keeping /mytasks, /mycontributions, /passport accessible)
  if (['/hub', '/community', '/help_request', '/contribution'].includes(normalizedCmd)) {
    const mamCmdCheck = await trackMonthlyActiveMemberForCommunity({
      communityId: community.id,
      scopeKey: isGroupChat ? `telegram:${String(chatId)}` : community.telegramConfig?.groupId ? `telegram:${community.telegramConfig.groupId}` : undefined,
      userId: linkedUser.id,
      platform: 'telegram',
      externalUserId: telegramUserId,
      explicitEnv: env
    });
    if (!mamCmdCheck.allowed) {
      logMessage('rejected', normalizedCmd, 'Workspace MAM capacity reached');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: `⚠️ ${escapeHtml(mamCmdCheck.memberMessage || MEMBER_CAPACITY_MESSAGE)}`,
        parse_mode: 'HTML'
      };
    }
  }

  // Verify access on community
  const access = resolveCommunityAccessForBot(db, linkedUser, community, {
    autoJoinIfExternalGroup: isGroupChat,
    platform: 'telegram'
  });
  if (!access.ok) {
    logMessage('rejected', normalizedCmd, access.error);
    return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(access.error)}`, parse_mode: 'HTML' };
  }

  if (normalizedCmd === '/hub' || normalizedCmd === '/community') {
    logMessage('ok', normalizedCmd);
    return renderHubView(community, linkedUser, appUrl, chatId, isAr, undefined, isGroupChat, telegramUserId, botUsername);
  }

  if (normalizedCmd === '/miniapp' || normalizedCmd === '/agent') {
    logMessage('ok', normalizedCmd);
    const directMiniUrl = buildMiniAppDirectUrl(botUsername, community.id, isGroupChat ? String(chatId) : undefined);
    const allowWebAppMini = !isGroupChat && appUrl.startsWith('https://');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `📱 <b>وكيل التطبيق المصغر — ${escapeHtml(community.name)}</b>\n\nافتح الواجهة التفاعلية الكاملة للطلبات والمهام والتصويت والسجل الموثق:`
        : `📱 <b>Mini App Agent — ${escapeHtml(community.name)}</b>\n\nOpen the interactive Mini App for help requests, tasks, polls, and live group sync:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...(allowWebAppMini
            ? [[{ text: isAr ? '📱 فتح التطبيق المصغر (Mini App)' : '📱 Open Mini App', web_app: { url: `${appUrl}/miniapp?comm=${encodeURIComponent(community.id)}` } }]]
            : [[{ text: isAr ? '📱 فتح التطبيق المصغر' : '📱 Open Mini App', url: directMiniUrl }]]),
          ...buildNavFooter(hubLink, undefined, isAr)
        ]
      }
    };
  }

  if (normalizedCmd === '/switch') {
    const userComms = getUserCommunitiesForBot(db, linkedUser.id);
    logMessage('ok', '/switch');
    if (isGroupChat) {
      const directMiniUrl = buildMiniAppDirectUrl(botUsername, community.id, String(chatId));
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `🔒 <b>هذه المجموعة مرتبطة بمجتمع ${escapeHtml(community.name)}</b>\n\nلتبديل المجتمعات أو المجموعات، افتح التطبيق المصغر أو تحدث مع البوت في الخاص (@${escapeHtml(botUsername)}).`
          : `🔒 <b>This group is bound to ${escapeHtml(community.name)}</b>\n\nTo switch between your multiple servers & groups, open the Mini App or DM @${escapeHtml(botUsername)}.`,
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: isAr ? '📱 فتح التطبيق المصغر وتبديل المجتمع' : '📱 Open Mini App & Switch Group', url: directMiniUrl }],
            ...buildNavFooter(hubLink, undefined, isAr)
          ]
        }
      };
    }
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🔄 <b>اختر المجتمع أو المجموعة النشطة (${userComms.length})</b>\nالحالي: <b>${escapeHtml(community.name)}</b>`
        : `🔄 <b>Select Active Community / Group (${userComms.length})</b>\nCurrent: <b>${escapeHtml(community.name)}</b>`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...userComms.slice(0, 8).map((c) => {
            const tag = c.telegramConfig?.groupTitle
              ? `TG: ${c.telegramConfig.groupTitle}`
              : c.discordConfig?.serverName
                ? `DC: ${c.discordConfig.serverName}`
                : '';
            return [
              {
                text: `${c.id === community.id ? '✅ ' : ''}${shortLabel(tag ? `${c.name} (${tag})` : c.name, 34)}`,
                callback_data: safeCallbackData(`switch_comm:${c.id}`)
              }
            ];
          }),
          ...buildNavFooter(hubLink, undefined, isAr)
        ]
      }
    };
  }

  if (normalizedCmd === '/requests') {
    if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
      return { method: 'sendMessage', chat_id: chatId, text: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in bot settings.', parse_mode: 'HTML' };
    }
    logMessage('ok', '/requests');
    return renderRequestsView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/tasks') {
    if (!isBotServiceEnabled(community, 'telegram', 'tasks')) {
      return { method: 'sendMessage', chat_id: chatId, text: isAr ? '⚠️ المهام معطلة في إعدادات البوت.' : '⚠️ Tasks are disabled in bot settings.', parse_mode: 'HTML' };
    }
    logMessage('ok', '/tasks');
    return renderTasksView(community, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/events') {
    if (!isBotServiceEnabled(community, 'telegram', 'events')) {
      return { method: 'sendMessage', chat_id: chatId, text: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in bot settings.', parse_mode: 'HTML' };
    }
    logMessage('ok', '/events');
    return renderEventsView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/info') {
    logMessage('ok', '/info');
    return renderCommunityInfoView(community, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/mytasks') {
    const view = renderPrivateMyTasksText(linkedUser, community, isAr);
    logMessage('ok', '/mytasks');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: view.text,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
    };
  }

  if (normalizedCmd === '/mycontributions' || normalizedCmd === '/contributions') {
    const view = renderPrivateMyContributionsText(linkedUser, community, appUrl, isAr);
    logMessage('ok', '/mycontributions');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: view.text,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
    };
  }

  if (normalizedCmd === '/passport' || normalizedCmd === '/profile') {
    const view = renderPrivatePassportText(linkedUser, community, appUrl, isAr);
    const canHelp = linkedUser.passport?.canHelpWith || [];
    const needsHelp = linkedUser.passport?.needsHelpWith || [];
    const extraLines =
      normalizedCmd === '/profile'
        ? (canHelp.length > 0 ? `\n\n🤝 <b>${isAr ? 'أستطيع المساعدة في' : 'Can help with'}:</b> ${escapeHtml(canHelp.join(', '))}` : '') +
          (needsHelp.length > 0 ? `\n🙋 <b>${isAr ? 'أحتاج مساعدة في' : 'Needs help with'}:</b> ${escapeHtml(needsHelp.join(', '))}` : '') +
          `\n\n🔗 <a href="${escapeHtml(`${appUrl}/p/${encodeURIComponent(linkedUser.id)}`)}">${isAr ? 'جواز العضو' : 'Passport'}</a> • <a href="${escapeHtml(`${appUrl}/achievement/${encodeURIComponent(linkedUser.id)}`)}">${isAr ? 'بطاقة الإنجازات' : 'Achievement Card'}</a> • <a href="${escapeHtml(`${appUrl}/recap/${encodeURIComponent(linkedUser.id)}`)}">${isAr ? 'الملخص الأسبوعي' : 'Weekly Recap'}</a>`
        : '';
    logMessage('ok', normalizedCmd);
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: `${view.text}${extraLines}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
    };
  }

  if (normalizedCmd === '/polls') {
    logMessage('ok', '/polls');
    return renderPollsView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/poll') {
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim()).filter(Boolean);
      const question = parts[0] || '';
      const optionTexts = parts.slice(1);
      if (!question || optionTexts.length < 2) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `⚠️ صيغة سريعة غير مكتملة. استخدم: <code>/poll السؤال | خيار 1 | خيار 2</code> أو أرسل <code>/poll</code> للمعالج التفاعلي.`
            : `⚠️ Incomplete format. Use: <code>/poll Question | Option 1 | Option 2</code> or send <code>/poll</code> for the guided wizard.`,
          parse_mode: 'HTML'
        };
      }
      dbOperations.createPoll({
        communityId: community.id,
        creatorId: linkedUser.id,
        question,
        questionAr: isAr ? question : undefined,
        alternatives: optionTexts.slice(0, 5).map((txt, idx) => ({
          id: `alt_${idx + 1}_${Date.now()}`,
          text: txt,
          votes: []
        }))
      });
      logMessage('ok', '/poll:direct');
      return renderPollsView(community, linkedUser, appUrl, chatId, isAr);
    }

    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: telegramUserId,
      chatId: String(chatId),
      communityId: community.id,
      flow: 'poll_create',
      step: 'question',
      payload: { communityId: community.id },
      ttlMinutes: 30
    });
    logMessage('ok', '/poll:wizard_start');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🗳️ <b>إنشاء استطلاع Poll2Plan — الخطوة 1/2</b>\nأرسل <b>سؤال التصويت</b> (أو /cancel):`
        : `🗳️ <b>Create Poll2Plan Poll — Step 1/2</b>\nReply with the <b>Decision Question</b> (or /cancel):`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
    };
  }

  if (normalizedCmd === '/offers' || normalizedCmd === '/offer') {
    logMessage('ok', normalizedCmd);
    return renderOffersView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/notifications') {
    const view = renderNotificationsText(linkedUser, community, isAr);
    logMessage('ok', '/notifications');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: view.text,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
    };
  }

  if (normalizedCmd === '/commitments') {
    const view = renderPrivateCommitmentsText(linkedUser, community, isAr);
    logMessage('ok', '/commitments');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: view.text,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [...view.buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
    };
  }

  if (normalizedCmd === '/help_request' || normalizedCmd === '/request') {
    if (!isBotServiceEnabled(community, 'telegram', 'helpRequests')) {
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⚠️ طلبات المساعدة معطلة في إعدادات البوت.' : '⚠️ Help Requests are disabled in bot settings.',
        parse_mode: 'HTML'
      };
    }
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      const title = parts[0] || '';
      const priCandidate = (parts[1] || 'medium').toLowerCase();
      const priority = (['low', 'medium', 'high', 'urgent'].includes(priCandidate) ? priCandidate : 'medium') as NeedSignalRequest['priority'];
      const description = parts[2] || `${title} — ${isAr ? 'مُرسل عبر بوت تيليغرام' : 'requested via Telegram Bot'}`;
      const res = await submitBotHelpRequest({
        community,
        actor: linkedUser,
        title,
        description,
        skills: [],
        priority,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/help_request', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      logMessage('ok', '/help_request:direct');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `✅ <b>تم إنشاء طلب المساعدة!</b>\n\n<b>${escapeHtml(res.request.title)}</b> [<code>${escapeHtml(priority.toUpperCase())}</code>]`
          : `✅ <b>Help Request Created!</b>\n\n<b>${escapeHtml(res.request.title)}</b> [<code>${escapeHtml(priority.toUpperCase())}</code>]`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_requests:${community.id}`, isAr) }
      };
    }

    // Start multi-step guided wizard
    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: telegramUserId,
      chatId: String(chatId),
      communityId: community.id,
      flow: 'help_request',
      step: 'title',
      payload: { communityId: community.id },
      ttlMinutes: 30
    });
    logMessage('ok', '/help_request:wizard_start');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🆘 <b>طلب مساعدة جديد — الخطوة 1/4</b> (${escapeHtml(community.name)})\n\nأرسل <b>عنواناً مختصراً</b> لطلبك (أو /cancel):`
        : `🆘 <b>New Help Request — Step 1/4</b> (${escapeHtml(community.name)})\n\nReply with a concise <b>Title</b> for your help request (or /cancel):`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
    };
  }

  if (normalizedCmd === '/contribution' || normalizedCmd === '/contribute') {
    if (!isBotServiceEnabled(community, 'telegram', 'contributions')) {
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⚠️ تسليم المساهمات معطل في إعدادات البوت.' : '⚠️ Contributions are disabled in bot settings.',
        parse_mode: 'HTML'
      };
    }
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      const evidenceUrl = parts[0] || '';
      const summary = parts[1] || (isAr ? 'مساهمة مُسلمة عبر بوت تيليغرام' : 'Deliverable submitted via Telegram Bot');
      const res = await submitBotContribution({
        community,
        actor: linkedUser,
        title: summary,
        description: summary,
        evidenceUrl,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/contribution', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      logMessage('ok', '/contribution:direct');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `✅ <b>تم تسجيل المساهمة!</b>\n\n<b>${escapeHtml(res.contribution.title)}</b>\nالدليل: ${escapeHtml(evidenceUrl)}`
          : `✅ <b>Contribution Logged!</b>\n\n<b>${escapeHtml(res.contribution.title)}</b>\nEvidence: ${escapeHtml(evidenceUrl)}`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
      };
    }

    const myTasks = db.tasks
      .filter((t) => t.communityId === community.id && t.status !== 'completed' && (!t.assigneeId || t.assigneeId === linkedUser.id))
      .slice(0, 4);
    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: telegramUserId,
      chatId: String(chatId),
      communityId: community.id,
      flow: 'contribution',
      step: 'target',
      payload: { communityId: community.id },
      ttlMinutes: 30
    });
    logMessage('ok', '/contribution:wizard_start');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `📤 <b>تسليم مساهمة — الخطوة 1/3</b>\nاختر مهمة أو سجّل مساهمة مستقلة:`
        : `📤 <b>Log Contribution — Step 1/3</b>\nChoose a task or log a standalone deliverable:`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [
          ...myTasks.map((t) => [
            { text: `📋 ${shortLabel(t.title, 26)}`, callback_data: safeCallbackData(`wiz_cnt_task:${t.id}`) }
          ]),
          [{ text: isAr ? '📝 مساهمة مستقلة' : '📝 Standalone Contribution', callback_data: 'wiz_cnt_task:standalone' }],
          [{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]
        ]
      }
    };
  }

  if (normalizedCmd === '/portfolio') {
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      const res = await createBotPortfolioItem({
        community,
        actor: linkedUser,
        title: parts[0] || '',
        deliveredResult: parts[1] || parts[0],
        evidenceUrl: parts[2] || undefined,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/portfolio', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
    }
    logMessage('ok', '/portfolio');
    return renderPortfolioView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/trust') {
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      if (parts.length < 3) {
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr ? '⚠️ الصيغة: <code>/trust @المستخدم | الهدف | نص الشهادة</code>' : '⚠️ Format: <code>/trust @member | Objective | Statement</code>',
          parse_mode: 'HTML'
        };
      }
      const res = await createBotTrustAttestation({
        community,
        actor: linkedUser,
        counterpartyIdentifier: parts[0],
        objective: parts[1],
        statement: parts[2],
        evidenceUrl: parts[3] || undefined,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/trust', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
    }
    logMessage('ok', '/trust');
    return renderTrustView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/disputes') {
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      const res = await fileBotDispute({
        community,
        actor: linkedUser,
        reason: parts[0] || '',
        contributionId: parts[1] || undefined,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/disputes', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
    }
    logMessage('ok', '/disputes');
    return renderDisputesView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/shield') {
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      const actionCandidate = (parts[0] || '').toLowerCase();
      if (['warn', 'suspend', 'reinstate'].includes(actionCandidate) && parts[1]) {
        const res = await moderateBotMember({
          community,
          actor: linkedUser,
          targetIdentifier: parts[1],
          action: actionCandidate as 'warn' | 'suspend' | 'reinstate',
          reason: parts[2] || `Shield ${actionCandidate} via Telegram`,
          explicitEnv: env
        });
        if (!res.ok) {
          logMessage('rejected', '/shield', res.error);
          return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
      }
    }
    logMessage('ok', '/shield');
    return renderShieldView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/knowledge') {
    if (argsText && argsText.includes('|')) {
      const parts = argsText.split('|').map((s) => s.trim());
      const res = await publishBotKnowledgeArticle({
        community,
        actor: linkedUser,
        title: parts[0] || '',
        content: parts[1] || '',
        sourceUrl: parts[2] || undefined,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/knowledge', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      logMessage('ok', '/knowledge:publish');
      return renderKnowledgeView(community, linkedUser, appUrl, chatId, isAr);
    }
    logMessage('ok', '/knowledge');
    return renderKnowledgeView(community, linkedUser, appUrl, chatId, isAr, argsText || undefined);
  }

  if (normalizedCmd === '/experts') {
    const scopeKeyCmd = isGroupChat
      ? `telegram:${String(chatId)}`
      : community.telegramConfig?.groupId
      ? `telegram:${community.telegramConfig.groupId}`
      : undefined;
    if (/^publish\b/i.test(argsText)) {
      const rest = argsText.replace(/^publish\s*/i, '').trim();
      if (!rest) {
        dbOperations.setBotConversationState({
          platform: 'telegram',
          externalUserId: telegramUserId,
          chatId: String(chatId),
          communityId: community.id,
          flow: 'expert_publish',
          step: 'input',
          payload: { communityId: community.id },
          ttlMinutes: 25
        });
        logMessage('ok', '/experts:publish_wizard');
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `👨‍🏫 <b>نشر أو تحديث ملفك كخبير</b>\n\nأرسل بالصيغة:\n<code>المهارات | نبذة الخبرة | الأوقات المتاحة مفصولة بفاصلة | الساعات/أسبوع</code>`
            : `👨‍🏫 <b>Publish or Update Your Expert Profile</b>\n\nReply with:\n<code>Skills | Experience Bio | Comma-separated slots | Hours/Week</code>`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
        };
      }
      const parts = rest.split('|').map((s) => s.trim());
      const pubRes = await upsertBotExpertProfile({
        community,
        actor: linkedUser,
        declaredSkills: (parts[0] || '').split(',').map((s) => s.trim()).filter(Boolean),
        experienceBio: parts[1] || '',
        availableSlots: (parts[2] || '').split(',').map((s) => s.trim()).filter(Boolean),
        availableHoursPerWeek: parts[3] ? Number(parts[3]) : 3,
        platform: 'telegram',
        externalUserId: telegramUserId,
        scopeKey: scopeKeyCmd,
        explicitEnv: env
      });
      if (!pubRes.ok) {
        logMessage('rejected', '/experts:publish', pubRes.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(pubRes.error)}`, parse_mode: 'HTML' };
      }
      logMessage('ok', '/experts:published');
      return renderExpertsView(community, linkedUser, appUrl, chatId, isAr);
    }
    if (argsText) {
      const normalizedArgs = argsText.replace(/^book\s+/i, '');
      const parts = normalizedArgs.split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const res = await bookBotExpertAppointment({
          community,
          actor: linkedUser,
          expertProfileIdOrMember: parts[0],
          requestedSlot: parts[1],
          topic: parts[2] || (isAr ? 'جلسة استشارة 1:1' : '1:1 Office Hours'),
          platform: 'telegram',
          externalUserId: telegramUserId,
          scopeKey: scopeKeyCmd,
          explicitEnv: env
        });
        if (!res.ok) {
          logMessage('rejected', '/experts', res.error);
          return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
        }
        logMessage('ok', `/experts:booked:${res.appointment.id}`);
        return {
          method: 'sendMessage',
          chat_id: chatId,
          text: isAr
            ? `✅ <b>تم حجز الجلسة مع ${escapeHtml(res.expertName)}</b>\n• الموعد: ${escapeHtml(res.appointment.requestedSlot)}\n• الموضوع: ${escapeHtml(res.appointment.topic)}`
            : `✅ <b>Booked 1:1 Session with ${escapeHtml(res.expertName)}</b>\n• Slot: ${escapeHtml(res.appointment.requestedSlot)}\n• Topic: ${escapeHtml(res.appointment.topic)}`,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_experts:${community.id}`, isAr) }
        };
      }
    }
    logMessage('ok', '/experts');
    return renderExpertsView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/event_create') {
    if (!isBotServiceEnabled(community, 'telegram', 'events')) {
      return { method: 'sendMessage', chat_id: chatId, text: isAr ? '⚠️ الفعاليات معطلة في إعدادات البوت.' : '⚠️ Events are disabled in bot settings.', parse_mode: 'HTML' };
    }
    if (!['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(access.role)) {
      logMessage('rejected', '/event_create', 'Event organizer permission required');
      return { method: 'sendMessage', chat_id: chatId, text: isAr ? '⛔ صلاحية منظم الفعاليات أو المشرف مطلوبة.' : '⛔ Only community owners, admins, or event organizers can schedule events.', parse_mode: 'HTML' };
    }
    if (argsText) {
      const parts = argsText.split('|').map((s) => s.trim());
      const res = await createBotEvent({
        community,
        actor: linkedUser,
        title: parts[0] || '',
        date: parts[1] || '',
        location: parts[2] || 'Community Hub',
        description: parts[3] || undefined,
        platform: 'telegram',
        externalUserId: telegramUserId,
        scopeKey: isGroupChat ? `telegram:${String(chatId)}` : community.telegramConfig?.groupId ? `telegram:${community.telegramConfig.groupId}` : undefined,
        explicitEnv: env
      });
      if (!res.ok) {
        logMessage('rejected', '/event_create', res.error);
        return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      logMessage('ok', '/event_create:direct');
      return renderEventsView(community, linkedUser, appUrl, chatId, isAr);
    }
    dbOperations.setBotConversationState({
      platform: 'telegram',
      externalUserId: telegramUserId,
      chatId: String(chatId),
      communityId: community.id,
      flow: 'event_create',
      step: 'input',
      payload: { communityId: community.id },
      ttlMinutes: 25
    });
    logMessage('ok', '/event_create:wizard');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `📅 <b>جدولة فعالية جديدة</b>\nأرسل: <code>عنوان الفعالية | التاريخ YYYY-MM-DD HH:mm | المكان أو الرابط</code>`
        : `📅 <b>Schedule Community Event</b>\nReply with: <code>Event Title | YYYY-MM-DD HH:mm | Location or Link</code>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
    };
  }

  if (normalizedCmd === '/discover') {
    logMessage('ok', '/discover');
    return renderDiscoverView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/leaderboard') {
    logMessage('ok', '/leaderboard');
    return renderDiscoverLeaderboardView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/checkin') {
    if (!linkedUser) {
      return buildLinkAccountReply(chatId, appUrl, isAr);
    }
    const mamRes = await trackMonthlyActiveMemberForCommunity({
      communityId: community.id,
      scopeKey: isGroupChat ? `telegram:${String(chatId)}` : community.telegramConfig?.groupId ? `telegram:${community.telegramConfig.groupId}` : undefined,
      userId: linkedUser.id,
      platform: 'telegram',
      externalUserId: telegramUserId,
      explicitEnv: env
    });
    if (!mamRes.allowed) {
      logMessage('rejected', '/checkin', mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE);
      return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE)}`, parse_mode: 'HTML' };
    }
    const res = performDailyCheckIn({
      communityId: community.id,
      userId: linkedUser.id,
      note: argsText || undefined
    });
    if (!res.ok) {
      logMessage('rejected', '/checkin', res.error);
      return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
    }
    logMessage('ok', '/checkin');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: res.alreadyCheckedIn
        ? isAr
          ? `✅ <b>تم تسجيل حضورك اليوم مسبقاً!</b>\n• السلسلة الحالية: ${res.checkIn.streakCount} يوم`
          : `✅ <b>Already checked in today!</b>\n• Current Streak: ${res.checkIn.streakCount} day(s)`
        : isAr
        ? `☀️ <b>تم تسجيل حضورك اليومي!</b>\n• السلسلة: ${res.checkIn.streakCount} يوم\n• أطول سلسلة: ${res.checkIn.longestStreak}${res.newlyEarnedBadges.length > 0 ? `\n🏅 شارة جديدة: ${escapeHtml(res.newlyEarnedBadges.map((b) => b.title).join(', '))}` : ''}`
        : `☀️ <b>Daily Check-In Recorded!</b>\n• Streak: ${res.checkIn.streakCount} day(s)\n• Longest Streak: ${res.checkIn.longestStreak}${res.newlyEarnedBadges.length > 0 ? `\n🏅 Unlocked Badge: ${escapeHtml(res.newlyEarnedBadges.map((b) => b.title).join(', '))}` : ''}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_discover:${community.id}`, isAr) }
    };
  }

  if (normalizedCmd === '/qotd') {
    if (!linkedUser) {
      return buildLinkAccountReply(chatId, appUrl, isAr);
    }
    if (argsText) {
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: community.id,
        scopeKey: isGroupChat ? `telegram:${String(chatId)}` : community.telegramConfig?.groupId ? `telegram:${community.telegramConfig.groupId}` : undefined,
        userId: linkedUser.id,
        platform: 'telegram',
        externalUserId: telegramUserId,
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        return { method: 'sendMessage', chat_id: chatId, text: `⛔ ${escapeHtml(mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE)}`, parse_mode: 'HTML' };
      }
      const res = submitQotdAnswer({
        communityId: community.id,
        userId: linkedUser.id,
        answer: argsText
      });
      if (!res.ok) {
        return { method: 'sendMessage', chat_id: chatId, text: `⚠️ ${escapeHtml(res.error)}`, parse_mode: 'HTML' };
      }
      logMessage('ok', '/qotd:answered');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? `✅ <b>تم حفظ إجابتك على سؤال اليوم!</b>\n"${escapeHtml(res.response.answer)}"`
          : `✅ <b>Your Question of the Day response is saved!</b>\n"${escapeHtml(res.response.answer)}"`,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_discover:${community.id}`, isAr) }
      };
    }
    const state = buildCommunityExperienceState(community.id, linkedUser.id);
    if (!state?.qotd.myResponse) {
      dbOperations.setBotConversationState({
        platform: 'telegram',
        externalUserId: telegramUserId,
        chatId: String(chatId),
        communityId: community.id,
        flow: 'qotd_answer',
        step: 'input',
        payload: { communityId: community.id },
        ttlMinutes: 25
      });
    }
    const qText = isAr ? state?.qotd.prompt.promptAr || state?.qotd.prompt.prompt || '' : state?.qotd.prompt.prompt || '';
    logMessage('ok', '/qotd');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: state?.qotd.myResponse
        ? isAr
          ? `💬 <b>سؤال اليوم:</b> <i>${escapeHtml(qText)}</i>\n\n✅ إجابتك: "${escapeHtml(state.qotd.myResponse.answer)}"`
          : `💬 <b>Question of the Day:</b> <i>${escapeHtml(qText)}</i>\n\n✅ Your answer: "${escapeHtml(state.qotd.myResponse.answer)}"`
        : isAr
        ? `💬 <b>سؤال اليوم:</b>\n<i>${escapeHtml(qText)}</i>\n\nأرسل إجابتك الآن (أو /cancel للإلغاء):`
        : `💬 <b>Question of the Day:</b>\n<i>${escapeHtml(qText)}</i>\n\nReply with your answer now (or /cancel):`,
      parse_mode: 'HTML',
      reply_markup: state?.qotd.myResponse
        ? { inline_keyboard: buildNavFooter(hubLink, `menu_discover:${community.id}`, isAr) }
        : { inline_keyboard: [[{ text: isAr ? '❌ إلغاء' : '❌ Cancel', callback_data: 'wiz_cancel' }]] }
    };
  }

  if (normalizedCmd === '/kudos') {
    if (!linkedUser) {
      return buildLinkAccountReply(chatId, appUrl, isAr);
    }
    logMessage('ok', '/kudos');
    return renderDiscoverKudosPickerView(community, linkedUser, appUrl, chatId, isAr);
  }

  if (normalizedCmd === '/challenges') {
    const activeChallenges = (db.communityChallenges || [])
      .filter((ch) => ch.communityId === community.id && ch.status === 'active')
      .slice(0, 6);
    const lines =
      activeChallenges.length === 0
        ? [isAr ? 'لا توجد تحديات نشطة حالياً في هذا المجتمع.' : 'No active challenges in this community right now.']
        : activeChallenges.map((ch) => {
            const pCount = (db.challengeParticipants || []).filter((p) => p.challengeId === ch.id).length;
            const title = isAr && ch.titleAr ? ch.titleAr : ch.title;
            const url = `${appUrl}/challenge/${encodeURIComponent(ch.id)}`;
            return `• <b>${escapeHtml(title)}</b> (${ch.mode}) — ${pCount} ${isAr ? 'مشارك' : 'participants'}\n  <a href="${escapeHtml(url)}">${isAr ? 'عرض التحدي ومشاركته' : 'View & Share Challenge'}</a>`;
          });
    logMessage('ok', '/challenges');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: `🏆 <b>${isAr ? 'التحديات النشطة' : 'Active Challenges'} — ${escapeHtml(community.name)}</b>\n\n${lines.join('\n\n')}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, `menu_discover:${community.id}`, isAr) }
    };
  }

  if (normalizedCmd === '/impact') {
    if (!linkedUser) {
      return buildLinkAccountReply(chatId, appUrl, isAr);
    }
    const ach = buildPublicAchievementData(db, linkedUser.id, appUrl, { isSelf: true, botUsername });
    const recap = buildPublicWeeklyRecapData(db, linkedUser.id, appUrl, { isSelf: true });
    if (!ach || !recap) {
      return { method: 'sendMessage', chat_id: chatId, text: isAr ? 'تعذر تحميل ملخص التأثير.' : 'Unable to load impact summary.', parse_mode: 'HTML' };
    }
    logMessage('ok', '/impact');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🌟 <b>تأثيرك الحقيقي الموثق — ${escapeHtml(ach.displayName)}</b>\n\n` +
          `• المساهمات الموثقة: <b>${ach.verifiedContributionsCount}</b>\n` +
          `• المهام المكتملة: <b>${ach.completedTasksCount}</b>\n` +
          `• المساعدات المقبولة: <b>${ach.acceptedOffersHelpedCount}</b>\n` +
          `• الشارات المكتسبة: <b>${ach.earnedBadges.length}</b>\n` +
          `• أطول سلسلة حضور: <b>${ach.maxStreak}</b>\n\n` +
          `📅 <b>آخر 7 أيام:</b> ${recap.metrics.verifiedContributions} مساهمة • ${recap.metrics.completedTasks} مهمة • ${recap.metrics.checkIns} حضور\n\n` +
          `🔗 <a href="${escapeHtml(ach.shareUrl)}">بطاقة الإنجازات</a> • <a href="${escapeHtml(recap.shareUrl)}">الملخص الأسبوعي</a> • <a href="${escapeHtml(ach.passportUrl)}">الجواز</a>`
        : `🌟 <b>Your Real Verified Impact — ${escapeHtml(ach.displayName)}</b>\n\n` +
          `• Verified Contributions: <b>${ach.verifiedContributionsCount}</b>\n` +
          `• Completed Tasks: <b>${ach.completedTasksCount}</b>\n` +
          `• Accepted Offers (Helped): <b>${ach.acceptedOffersHelpedCount}</b>\n` +
          `• Earned Badges: <b>${ach.earnedBadges.length}</b>\n` +
          `• Longest Streak: <b>${ach.maxStreak}</b>\n\n` +
          `📅 <b>Last 7 Days:</b> ${recap.metrics.verifiedContributions} contribs • ${recap.metrics.completedTasks} tasks • ${recap.metrics.checkIns} check-ins\n\n` +
          `🔗 <a href="${escapeHtml(ach.shareUrl)}">Achievement Card</a> • <a href="${escapeHtml(recap.shareUrl)}">Weekly Recap</a> • <a href="${escapeHtml(ach.passportUrl)}">Passport</a>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  if (normalizedCmd === '/settings') {
    if (!linkedUser) {
      return buildLinkAccountReply(chatId, appUrl, isAr);
    }
    const p = linkedUser.privacy || { showBio: true, showSkills: true, allowDiscovery: true };
    const np = linkedUser.notificationPreferences || {
      replies: true,
      offerAccepted: true,
      contributionVerified: true,
      taskAssigned: true,
      eventChanges: true,
      skillMatches: true,
      digestFrequency: 'instant'
    };
    logMessage('ok', '/settings');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `⚙️ <b>إعدادات الخصوصية والإشعارات</b>\n\n` +
          `• الملف العام: ${linkedUser.passport?.isPublic !== false ? '✅ عام' : '🔒 خاص'}\n` +
          `• الظهور في الاكتشاف: ${p.allowDiscovery !== false ? '✅ مفعّل' : '🔒 مخفي'}\n` +
          `• الملخص الأسبوعي العام: ${p.showRecap !== false ? '✅ مفعّل' : '🔒 خاص'}\n` +
          `• تكرار ملخص الإشعارات: <code>${escapeHtml(np.digestFrequency)}</code>\n` +
          `• الردود: ${np.replies ? '✅' : '❌'} | قبول العروض: ${np.offerAccepted ? '✅' : '❌'} | التوثيق: ${np.contributionVerified ? '✅' : '❌'}\n\n` +
          `لتعديل كل خيار بالتفصيل افتح مساحة العمل الشخصية على الويب:\n${escapeHtml(appUrl)}`
        : `⚙️ <b>Privacy & Notification Preferences</b>\n\n` +
          `• Passport Visibility: ${linkedUser.passport?.isPublic !== false ? '✅ Public' : '🔒 Private'}\n` +
          `• Discovery Listing: ${p.allowDiscovery !== false ? '✅ Enabled' : '🔒 Hidden'}\n` +
          `• Public Weekly Recap: ${p.showRecap !== false ? '✅ Enabled' : '🔒 Private'}\n` +
          `• Digest Frequency: <code>${escapeHtml(np.digestFrequency)}</code>\n` +
          `• Replies: ${np.replies ? '✅' : '❌'} | Accepted Offers: ${np.offerAccepted ? '✅' : '❌'} | Verified: ${np.contributionVerified ? '✅' : '❌'}\n\n` +
          `Manage granular toggles in your Personal Action Hub on web:\n${escapeHtml(appUrl)}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  // --- ADMIN / OWNER / REVIEWER RBAC COMMANDS ---
  const isStaffAdmin = Boolean(
    linkedUser &&
      (linkedUser.platformRole === 'platform_admin' ||
        community.ownerId === linkedUser.id ||
        ['platform_admin', 'community_owner', 'admin'].includes(getUserRoleInCommunity(linkedUser.id, community.id)))
  );
  const isStaffReviewer = Boolean(
    isStaffAdmin ||
      (linkedUser &&
        ['moderator', 'reviewer'].includes(getUserRoleInCommunity(linkedUser.id, community.id)))
  );

  if (normalizedCmd === '/setup') {
    if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr);
    if (!isStaffAdmin) {
      logMessage('rejected', '/setup', 'Admin role required');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⛔ أمر /setup متاح لمالك المجتمع أو المشرفين فقط.' : '⛔ /setup is restricted to community owners and admins.',
        parse_mode: 'HTML'
      };
    }
    const cfg = community.telegramConfig;
    const modeLabel = cfg?.botIsAdmin
      ? isAr
        ? '✅ Verified Membership Mode (البوت مشرف)'
        : '✅ Verified Membership Mode (Bot is Admin)'
      : isAr
        ? 'ℹ️ Basic Connection Mode (وضع الخصوصية دون إشراف)'
        : 'ℹ️ Basic Connection Mode (Privacy Mode, non-admin)';
    const missing = (cfg?.missingPermissions || []).join(', ') || (isAr ? 'لا يوجد' : 'None');
    logMessage('ok', '/setup');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🛠️ <b>إعدادات وصحة ربط المجتمع — ${escapeHtml(community.name)}</b>\n\n` +
          `• <b>حالة الربط</b>: ${cfg?.connected ? '✅ متصل' : '⚠️ غير متصل'}\n` +
          `• <b>معرف المجموعة</b>: <code>${escapeHtml(cfg?.groupId || 'N/A')}</code>\n` +
          `• <b>النمط</b>: ${modeLabel}\n` +
          `• <b>Webhook</b>: ${cfg?.webhookActive ? '✅ نشط' : '⚠️ يحتاج مزامنة'}\n` +
          `• <b>صلاحيات ناقصة</b>: ${escapeHtml(missing)}\n` +
          `• <b>ملاحظة خصوصية</b>: البوت لا يخزن محادثات الأعضاء العادية؛ يعتمد على الأوامر والـ Mini App والأحداث الرسمية.`
        : `🛠️ <b>Integration Setup & Permission Health — ${escapeHtml(community.name)}</b>\n\n` +
          `• <b>Connected</b>: ${cfg?.connected ? '✅ Yes' : '⚠️ No'}\n` +
          `• <b>Group ID</b>: <code>${escapeHtml(cfg?.groupId || 'N/A')}</code>\n` +
          `• <b>Mode</b>: ${modeLabel}\n` +
          `• <b>Webhook</b>: ${cfg?.webhookActive ? '✅ Active' : '⚠️ Needs sync'}\n` +
          `• <b>Missing Permissions</b>: ${escapeHtml(missing)}\n` +
          `• <b>Privacy Note</b>: Casual group chatter is never stored; Community OS only processes explicit commands, Mini App actions, and official membership events.`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  if (normalizedCmd === '/stats') {
    if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr);
    if (!isStaffAdmin) {
      logMessage('rejected', '/stats', 'Admin role required');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⛔ أمر /stats متاح لمالك المجتمع أو المشرفين فقط.' : '⛔ /stats is restricted to community owners and admins.',
        parse_mode: 'HTML'
      };
    }
    const membersCount = (db.memberships || []).filter((m) => m.communityId === community.id && (!m.status || m.status === 'verified')).length;
    const openReqs = (db.requests || []).filter((r) => r.communityId === community.id && r.status === 'open').length;
    const pendingContribs = (db.contributions || []).filter((c) => c.communityId === community.id && c.reviewStatus === 'pending').length;
    const verifiedContribs = (db.contributions || []).filter((c) => c.communityId === community.id && c.reviewStatus === 'verified').length;
    const completedTasks = (db.tasks || []).filter((t) => t.communityId === community.id && t.status === 'completed').length;
    const verifiedOutcomes = (db.outcomes || []).filter((o) => o.communityId === community.id && o.confirmationStatus === 'verified').length;
    const activeChallenges = (db.communityChallenges || []).filter((ch) => ch.communityId === community.id && ch.status === 'active').length;
    logMessage('ok', '/stats');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `📊 <b>إحصائيات مساحة العمل — ${escapeHtml(community.name)}</b>\n\n` +
          `• الأعضاء الموثقون: <b>${membersCount}</b>\n` +
          `• طلبات المساعدة المفتوحة: <b>${openReqs}</b>\n` +
          `• مساهمات بانتظار المراجعة: <b>${pendingContribs}</b>\n` +
          `• مساهمات موثقة: <b>${verifiedContribs}</b>\n` +
          `• مهام مكتملة: <b>${completedTasks}</b>\n` +
          `• نتائج موثقة: <b>${verifiedOutcomes}</b>\n` +
          `• تحديات نشطة: <b>${activeChallenges}</b>`
        : `📊 <b>Workspace KPIs — ${escapeHtml(community.name)}</b>\n\n` +
          `• Verified Members: <b>${membersCount}</b>\n` +
          `• Open Help Requests: <b>${openReqs}</b>\n` +
          `• Pending Contribution Reviews: <b>${pendingContribs}</b>\n` +
          `• Verified Contributions: <b>${verifiedContribs}</b>\n` +
          `• Completed Tasks: <b>${completedTasks}</b>\n` +
          `• Verified Outcomes: <b>${verifiedOutcomes}</b>\n` +
          `• Active Challenges: <b>${activeChallenges}</b>`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  if (normalizedCmd === '/review') {
    if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr);
    if (!isStaffReviewer) {
      logMessage('rejected', '/review', 'Reviewer/admin role required');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⛔ أمر /review متاح للمراجعين والمشرفين فقط.' : '⛔ /review is restricted to moderators, reviewers, and admins.',
        parse_mode: 'HTML'
      };
    }
    const pending = (db.contributions || [])
      .filter((c) => c.communityId === community.id && c.reviewStatus === 'pending')
      .slice(0, 5);
    if (pending.length === 0) {
      logMessage('ok', '/review:empty');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '✅ لا توجد مساهمات بانتظار المراجعة حالياً.' : '✅ No pending contributions waiting for review.',
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
      };
    }
    const lines = pending.map((c, idx) => `${idx + 1}. <b>${escapeHtml(c.title)}</b> — ${escapeHtml(c.categoryId || 'contribution')}`);
    const buttons = pending.map((c) => [
      { text: `🔍 ${shortLabel(c.title, 20)}`, callback_data: safeCallbackData(`rev_open:${c.id}`) },
      { text: isAr ? '✅ توثيق' : '✅ Verify', callback_data: safeCallbackData(`rev_ok:${c.id}`) },
      { text: isAr ? '❌ رفض' : '❌ Reject', callback_data: safeCallbackData(`rev_rej:${c.id}`) }
    ]);
    logMessage('ok', '/review');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: `🧾 <b>${isAr ? 'قائمة مراجعة المساهمات' : 'Pending Contribution Review Queue'} (${pending.length})</b>\n\n${lines.join('\n')}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: [...buttons, ...buildNavFooter(hubLink, undefined, isAr)] }
    };
  }

  if (normalizedCmd === '/announce') {
    if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr);
    if (!isStaffAdmin) {
      logMessage('rejected', '/announce', 'Admin role required');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⛔ أمر /announce متاح لمالك المجتمع أو المشرفين فقط.' : '⛔ /announce is restricted to community owners and admins.',
        parse_mode: 'HTML'
      };
    }
    if (!argsText || argsText.trim().length < 4) {
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr
          ? '📢 الاستخدام:\n<code>/announce نص الإعلان هنا</code>'
          : '📢 Usage:\n<code>/announce Your announcement message here</code>',
        parse_mode: 'HTML'
      };
    }
    const msg = argsText.trim().slice(0, 1500);
    await dbOperations.createAnnouncement(
      {
        communityId: community.id,
        authorId: linkedUser.id,
        title: msg.slice(0, 64),
        message: msg,
        category: 'update',
        channels: { inApp: true, telegram: true, discord: false }
      },
      env
    );
    logMessage('ok', '/announce');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `📢 <b>تم نشر الإعلان في ${escapeHtml(community.name)}:</b>\n\n${escapeHtml(msg)}`
        : `📢 <b>Announcement published to ${escapeHtml(community.name)}:</b>\n\n${escapeHtml(msg)}`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  if (normalizedCmd === '/admin') {
    if (!linkedUser) return buildLinkAccountReply(chatId, appUrl, isAr);
    if (!isStaffAdmin) {
      logMessage('rejected', '/admin', 'Admin role required');
      return {
        method: 'sendMessage',
        chat_id: chatId,
        text: isAr ? '⛔ أمر /admin متاح لمالك المجتمع أو المشرفين فقط.' : '⛔ /admin is restricted to community owners and admins.',
        parse_mode: 'HTML'
      };
    }
    logMessage('ok', '/admin');
    return {
      method: 'sendMessage',
      chat_id: chatId,
      text: isAr
        ? `🛡️ <b>لوحة تحكم المشرف — ${escapeHtml(community.name)}</b>\n\n` +
          `• <code>/setup</code> — صحة الربط ونمط العضوية والخصوصية\n` +
          `• <code>/stats</code> — إحصائيات مساحة العمل\n` +
          `• <code>/review</code> — مراجعة المساهمات المعلقة\n` +
          `• <code>/announce النص</code> — نشر إعلان رسمي\n` +
          `• <code>/poll</code> • <code>/event_create</code> • <code>/shield</code> • <code>/disputes</code>\n\n` +
          `أو افتح Mini App (تبويب <b>Owner Tools</b>).`
        : `🛡️ <b>Admin Control Menu — ${escapeHtml(community.name)}</b>\n\n` +
          `• <code>/setup</code> — Integration mode & permission health\n` +
          `• <code>/stats</code> — Workspace KPIs & verified totals\n` +
          `• <code>/review</code> — Pending contribution review queue\n` +
          `• <code>/announce &lt;message&gt;</code> — Publish official announcement\n` +
          `• <code>/poll</code> • <code>/event_create</code> • <code>/shield</code> • <code>/disputes</code>\n\n` +
          `Or launch the Mini App (<b>Owner Tools</b> tab).`,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard: buildNavFooter(hubLink, undefined, isAr) }
    };
  }

  // Explicit Unknown Command Error (Never claim unhandled commands succeeded)
  logMessage('rejected', normalizedCmd || 'unknown', 'Unknown command');
  return {
    method: 'sendMessage',
    chat_id: chatId,
    text: isAr
      ? `❌ أمر غير معروف: <code>${escapeHtml(normalizedCmd || rawText)}</code>. أرسل /help لعرض الأوامر المدعومة.`
      : `❌ Unknown command <code>${escapeHtml(normalizedCmd || rawText)}</code>. Run /help to see supported commands.`,
    parse_mode: 'HTML'
  };
}
