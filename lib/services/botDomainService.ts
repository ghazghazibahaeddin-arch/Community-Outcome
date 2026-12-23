// Community OS — Shared Authoritative Bot Domain, Isolation, Broadcast & Readiness Service
// Single source of truth used by Telegram Webhook Processor, Discord Interactions Handler, and Owner Diagnostics.

import { CloudflareEnv, getRuntimeEnv } from '../env';
import {
  DatabaseSchema,
  dbOperations,
  getCommunityHubSlug,
  getDatabase,
  isMembershipActive,
  persistDatabaseNow,
  saveDatabase
} from '../db/store';
import { claimTaskAtomicInSupabase, isSupabaseConfigured } from '../db/supabase';
import {
  BotReadinessChecklist,
  Community,
  CommunityEvent,
  CommunityMembership,
  Contribution,
  Dispute,
  KnowledgeArticle,
  ModerationAction,
  MutualAttestation,
  NeedSignalRequest,
  Offer,
  OutcomePortfolioItem,
  OutcomeRecord,
  PlanTask,
  TrustedSourceCard,
  User,
  UserRole
} from '../types';
import { validateEvidenceUrl } from './validation';
import { trackMonthlyActiveMemberForCommunity, verifyCommunityEntitlement } from './subscriptionService';
import { evaluateAndAwardBadges } from './experienceService';

export async function checkAndRecordBotMamActivity(input: {
  community: Community;
  actor: User;
  platform: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const mamRes = await trackMonthlyActiveMemberForCommunity({
    communityId: input.community.id,
    scopeKey: input.scopeKey,
    userId: input.actor.id,
    platform: input.platform,
    externalUserId: input.externalUserId,
    explicitEnv: input.explicitEnv
  });
  if (!mamRes.allowed) {
    return {
      ok: false,
      error:
        mamRes.memberMessage ||
        'This community has temporarily reached its active participant capacity for this month. Please contact a community admin or organizer for assistance.'
    };
  }
  return { ok: true };
}

const STAFF_ROLES: UserRole[] = [
  'platform_admin',
  'community_owner',
  'admin',
  'moderator',
  'reviewer',
  'task_manager',
  'event_organizer'
];

const REVIEWER_ROLES: UserRole[] = [
  'platform_admin',
  'community_owner',
  'admin',
  'moderator',
  'reviewer'
];

export function resolveLinkedBotUser(
  db: DatabaseSchema,
  platform: 'discord' | 'telegram',
  externalId: string | number | undefined | null
): User | null {
  const cleanId = String(externalId || '').trim();
  if (!cleanId) return null;
  const isNumeric = /^\d+$/.test(cleanId);

  return (
    db.users.find((u) => {
      if (platform === 'telegram') {
        const stored = String(u.identities?.telegramId || '').trim();
        if (!stored) return false;
        if (stored === cleanId) return true;
        // Support seed fixture IDs (e.g., tg_77182910) ONLY by immutable numeric ID suffix, never username
        if (isNumeric && stored === `tg_${cleanId}`) return true;
        return false;
      } else {
        const stored = String(u.identities?.discordId || '').trim();
        if (!stored) return false;
        if (stored === cleanId) return true;
        if (isNumeric && stored === `discord_${cleanId}`) return true;
        return false;
      }
    }) || null
  );
}

export function findCommunityForExternalChat(
  db: DatabaseSchema,
  platform: 'discord' | 'telegram',
  chatOrServerId: string | number | undefined | null
): Community | null {
  const cleanTarget = String(chatOrServerId || '').trim();
  if (!cleanTarget) return null;

  if (platform === 'telegram') {
    return (
      db.communities.find(
        (c) =>
          (c.telegramConfig?.connected &&
            (c.telegramConfig.groupId === cleanTarget || c.telegramConfig.channelId === cleanTarget)) ||
          c.connectedTelegramGroups?.some((g) => g.groupId === cleanTarget)
      ) || null
    );
  }

  return (
    db.communities.find(
      (c) =>
        (c.discordConfig?.connected && c.discordConfig.serverId === cleanTarget) ||
        c.connectedDiscordServers?.some((s) => s.serverId === cleanTarget)
    ) || null
  );
}

export function getUserCommunitiesForBot(db: DatabaseSchema, userId: string): Community[] {
  const activeMemberCommIds = new Set(
    db.memberships
      .filter((m) => m.userId === userId && isMembershipActive(m))
      .map((m) => m.communityId)
  );
  return db.communities.filter(
    (c) => c.ownerId === userId || activeMemberCommIds.has(c.id)
  );
}

export function resolveCommunityAccessForBot(
  db: DatabaseSchema,
  user: User,
  community: Community,
  options?: { autoJoinIfExternalGroup?: boolean; platform?: 'discord' | 'telegram' }
):
  | { ok: true; membership?: CommunityMembership; role: UserRole; isStaff: boolean; isReviewer: boolean }
  | { ok: false; error: string } {
  const existingMembership = db.memberships.find(
    (m) => m.communityId === community.id && m.userId === user.id
  );

  if (existingMembership && !isMembershipActive(existingMembership)) {
    const statusLabel = existingMembership.status || existingMembership.moderationStatus || 'revoked';
    return {
      ok: false,
      error: `Your membership in "${community.name}" is ${statusLabel}. Re-verify or request reinstatement from the web hub.`
    };
  }

  if (user.platformRole === 'platform_admin' || community.ownerId === user.id) {
    return {
      ok: true,
      membership: existingMembership,
      role: 'community_owner',
      isStaff: true,
      isReviewer: true
    };
  }

  if (existingMembership) {
    const role = existingMembership.role;
    const isStaff = STAFF_ROLES.includes(role);
    const customReviewerRoles = community.discordConfig?.serviceSettings?.allowedReviewerRoles ||
      community.telegramConfig?.serviceSettings?.allowedReviewerRoles ||
      REVIEWER_ROLES;
    const isReviewer = customReviewerRoles.includes(role);
    return { ok: true, membership: existingMembership, role, isStaff, isReviewer };
  }

  if (options?.autoJoinIfExternalGroup) {
    const method = options.platform === 'discord' ? 'discord_guild_check' : 'telegram_group_check';
    const created = dbOperations.joinCommunity(community.id, user.id, {
      verificationMethod: method
    });
    if (created && isMembershipActive(created)) {
      return {
        ok: true,
        membership: created,
        role: created.role,
        isStaff: STAFF_ROLES.includes(created.role),
        isReviewer: REVIEWER_ROLES.includes(created.role)
      };
    }
  }

  return {
    ok: false,
    error: `You are not a verified member of "${community.name}" yet. Open /hub inside the community group or redeem an invite code.`
  };
}

export function isBotServiceEnabled(
  community: Community,
  platform: 'discord' | 'telegram',
  service: 'helpRequests' | 'tasks' | 'contributions' | 'events'
): boolean {
  const settings =
    platform === 'discord' ? community.discordConfig?.serviceSettings : community.telegramConfig?.serviceSettings;
  if (!settings) return true;
  if (service === 'helpRequests') return settings.enableHelpRequests !== false;
  if (service === 'tasks') return settings.enableTasks !== false;
  if (service === 'contributions') return settings.enableContributions !== false;
  if (service === 'events') return settings.enableEvents !== false;
  return true;
}

export async function callTelegramBotApi(
  botToken: string,
  method: string,
  body: Record<string, any>,
  explicitEnv?: CloudflareEnv
): Promise<{ ok: boolean; result?: any; description?: string; error_code?: number }> {
  const env = getRuntimeEnv(explicitEnv);
  const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').replace(/\/$/, '');
  try {
    const res = await fetch(`${tgBase}/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({ ok: false, description: `HTTP ${res.status}` }));
    return data as { ok: boolean; result?: any; description?: string; error_code?: number };
  } catch (err: any) {
    return { ok: false, description: err?.message || 'Telegram API network error' };
  }
}

export async function sendTelegramDirectMessage(
  telegramUserId: string,
  text: string,
  inlineKeyboard?: Array<Array<{ text: string; url?: string; callback_data?: string }>>,
  explicitEnv?: CloudflareEnv
): Promise<{ ok: boolean; error?: string; needsBotStart?: boolean }> {
  const env = getRuntimeEnv(explicitEnv);
  const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  const cleanId = String(telegramUserId || '').replace(/^tg_/, '').trim();
  if (!botToken || !cleanId || !/^\d+$/.test(cleanId)) {
    return { ok: false, error: 'Missing Telegram bot token or valid numeric user ID.' };
  }
  const payload: Record<string, any> = {
    chat_id: cleanId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true
  };
  if (inlineKeyboard && inlineKeyboard.length > 0) {
    payload.reply_markup = { inline_keyboard: inlineKeyboard };
  }
  const res = await callTelegramBotApi(botToken, 'sendMessage', payload, env);
  const desc = String(res.description || '');
  const needsBotStart =
    !res.ok &&
    (res.error_code === 403 ||
      /bot can't initiate|chat not found|bot was blocked|user is deactivated|forbidden/i.test(desc));
  return { ok: Boolean(res.ok), error: res.description, needsBotStart };
}

/**
 * Minimal Discord Bot Permissions Bitfield (311653690432):
 * - ADD_REACTIONS (1 << 6)
 * - VIEW_CHANNEL (1 << 10)
 * - SEND_MESSAGES (1 << 11)
 * - MANAGE_MESSAGES (1 << 13)
 * - EMBED_LINKS (1 << 14)
 * - ATTACH_FILES (1 << 15)
 * - READ_MESSAGE_HISTORY (1 << 16)
 * - MANAGE_ROLES (1 << 28) — optional auto role sync
 * - USE_APPLICATION_COMMANDS (1 << 31)
 * - CREATE_PUBLIC_THREADS (1 << 35)
 * - SEND_MESSAGES_IN_THREADS (1 << 38)
 * Intentionally excludes ADMINISTRATOR, MANAGE_GUILD, VIEW_AUDIT_LOG, SEND_TTS_MESSAGES, KICK_MEMBERS, BAN_MEMBERS.
 */
export const DISCORD_BOT_PERMISSIONS_INT = (
  (BigInt(1) << BigInt(6)) |
  (BigInt(1) << BigInt(10)) |
  (BigInt(1) << BigInt(11)) |
  (BigInt(1) << BigInt(13)) |
  (BigInt(1) << BigInt(14)) |
  (BigInt(1) << BigInt(15)) |
  (BigInt(1) << BigInt(16)) |
  (BigInt(1) << BigInt(28)) |
  (BigInt(1) << BigInt(31)) |
  (BigInt(1) << BigInt(35)) |
  (BigInt(1) << BigInt(38))
).toString();

const DISCORD_REQUIRED_PERM_BITS: Array<{ flag: bigint; label: string }> = [
  { flag: BigInt(1024), label: 'View Channels' },
  { flag: BigInt(2048), label: 'Send Messages' },
  { flag: BigInt(16384), label: 'Embed Links' },
  { flag: BigInt(65536), label: 'Read Message History' },
  { flag: BigInt(2147483648), label: 'Use Application Commands' }
];

export async function inspectDiscordGuildPermissions(
  guildId: string,
  token: string,
  appId: string,
  discordApiBase = 'https://discord.com/api/v10'
): Promise<{
  botPresent: boolean;
  serverName?: string;
  firstChannel?: { id: string; name: string };
  channels: { id: string; name: string; type: number }[];
  grantedPermissions: string[];
  missingPermissions: string[];
  error?: string;
}> {
  const headers = {
    Authorization: `Bot ${token.trim()}`,
    'User-Agent': 'CommunityOS/1.0'
  };
  const apiBase = discordApiBase.replace(/\/$/, '');

  try {
    const guildRes = await fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}`, { headers });
    if (!guildRes.ok) {
      return {
        botPresent: false,
        channels: [],
        grantedPermissions: [],
        missingPermissions: DISCORD_REQUIRED_PERM_BITS.map((p) => p.label),
        error: `Discord API HTTP ${guildRes.status}`
      };
    }
    const guildJson = (await guildRes.json()) as any;
    const serverName = guildJson?.name ? String(guildJson.name) : undefined;

    let granted: string[] = [];
    const missing: string[] = [];

    const [memberRes, rolesRes, channelsRes] = await Promise.all([
      fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}/members/${encodeURIComponent(appId)}`, { headers }).catch(() => null),
      fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}/roles`, { headers }).catch(() => null),
      fetch(`${apiBase}/guilds/${encodeURIComponent(guildId)}/channels`, { headers }).catch(() => null)
    ]);

    if (memberRes?.ok && rolesRes?.ok) {
      const memberJson = (await memberRes.json()) as any;
      const rolesJson = (await rolesRes.json()) as any[];
      const memberRoleIds = new Set<string>(Array.isArray(memberJson?.roles) ? memberJson.roles : []);
      let combined = BigInt(0);
      for (const r of Array.isArray(rolesJson) ? rolesJson : []) {
        if (String(r.id) === String(guildId) || memberRoleIds.has(String(r.id))) {
          try {
            combined |= BigInt(r.permissions || '0');
          } catch {
            // ignore malformed permissions
          }
        }
      }
      const isAdmin = (combined & BigInt(8)) === BigInt(8);
      for (const p of DISCORD_REQUIRED_PERM_BITS) {
        if (isAdmin || (combined & p.flag) === p.flag) {
          granted.push(p.label);
        } else {
          missing.push(p.label);
        }
      }
    } else {
      granted = DISCORD_REQUIRED_PERM_BITS.map((p) => p.label);
    }

    let channels: { id: string; name: string; type: number }[] = [];
    if (channelsRes?.ok) {
      const chList = (await channelsRes.json()) as any[];
      channels = (Array.isArray(chList) ? chList : [])
        .filter((ch) => ch && (ch.type === 0 || ch.type === 5 || ch.type === 15))
        .sort((a, b) => Number(a.position ?? 0) - Number(b.position ?? 0))
        .map((ch) => ({
          id: String(ch.id),
          name: String(ch.name || 'channel'),
          type: Number(ch.type)
        }));
    }

    return {
      botPresent: true,
      serverName,
      firstChannel: channels[0] ? { id: channels[0].id, name: channels[0].name } : undefined,
      channels,
      grantedPermissions: granted,
      missingPermissions: missing
    };
  } catch (err: any) {
    return {
      botPresent: false,
      channels: [],
      grantedPermissions: [],
      missingPermissions: DISCORD_REQUIRED_PERM_BITS.map((p) => p.label),
      error: err?.message || 'Discord network error'
    };
  }
}

export async function sendDiscordChannelMessage(
  channelId: string,
  payload: { content?: string; embeds?: any[]; components?: any[] },
  explicitEnv?: CloudflareEnv
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const env = getRuntimeEnv(explicitEnv);
  const botToken = (env.DISCORD_BOT_TOKEN || '').trim();
  const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').replace(/\/$/, '');
  if (!botToken || !channelId) {
    return { ok: false, error: 'Missing Discord bot token or target channelId.' };
  }
  try {
    const res = await fetch(`${dcBase}/channels/${channelId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bot ${botToken}`,
        'Content-Type': 'application/json',
        'User-Agent': 'CommunityOS/1.0'
      },
      body: JSON.stringify(payload)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: (data as any)?.message || `Discord HTTP ${res.status}` };
    }
    return { ok: true, messageId: (data as any)?.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Discord network error' };
  }
}

export async function sendDiscordDirectMessage(
  discordUserId: string,
  payload: { content?: string; embeds?: any[]; components?: any[] },
  explicitEnv?: CloudflareEnv
): Promise<{ ok: boolean; messageId?: string; error?: string }> {
  const env = getRuntimeEnv(explicitEnv);
  const botToken = (env.DISCORD_BOT_TOKEN || '').trim();
  const cleanId = String(discordUserId || '').replace(/^discord_/i, '').trim();
  const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').replace(/\/$/, '');
  if (!botToken || !cleanId || !/^\d{15,22}$/.test(cleanId)) {
    return { ok: false, error: 'Missing Discord bot token or valid numeric Discord user ID.' };
  }
  const headers = {
    Authorization: `Bot ${botToken}`,
    'Content-Type': 'application/json',
    'User-Agent': 'CommunityOS/1.0'
  };
  try {
    const dmRes = await fetch(`${dcBase}/users/@me/channels`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ recipient_id: cleanId })
    });
    const dmData = (await dmRes.json().catch(() => ({}))) as any;
    if (!dmRes.ok || !dmData?.id) {
      return { ok: false, error: dmData?.message || `Discord DM open HTTP ${dmRes.status}` };
    }
    const msgRes = await fetch(`${dcBase}/channels/${encodeURIComponent(String(dmData.id))}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });
    const msgData = (await msgRes.json().catch(() => ({}))) as any;
    if (!msgRes.ok) {
      return { ok: false, error: msgData?.message || `Discord DM send HTTP ${msgRes.status}` };
    }
    return { ok: true, messageId: msgData?.id ? String(msgData.id) : undefined };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Discord DM network error' };
  }
}

export async function sendDiscordChannelOrForumPost(input: {
  community: Community;
  category: 'request' | 'task' | 'contribution' | 'event';
  channelId: string;
  title: string;
  payload: { content?: string; embeds?: any[]; components?: any[] };
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: boolean; messageId?: string; threadId?: string; isForum?: boolean; error?: string }> {
  const env = getRuntimeEnv(input.explicitEnv);
  const botToken = (env.DISCORD_BOT_TOKEN || '').trim();
  const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').replace(/\/$/, '');
  const cfg = input.community.discordConfig;
  const forumTargetId =
    input.category === 'request'
      ? (cfg?.forumRequestsChannelId || '').trim()
      : input.category === 'task'
      ? (cfg?.forumTasksChannelId || '').trim()
      : '';

  // 1. Dedicated Forum Channel Post (creates a native Discord Forum Thread)
  if (botToken && forumTargetId) {
    try {
      const forumRes = await fetch(`${dcBase}/channels/${encodeURIComponent(forumTargetId)}/threads`, {
        method: 'POST',
        headers: {
          Authorization: `Bot ${botToken}`,
          'Content-Type': 'application/json',
          'User-Agent': 'CommunityOS/1.0'
        },
        body: JSON.stringify({
          name: input.title.slice(0, 95) || 'Community OS Thread',
          auto_archive_duration: 1440,
          message: input.payload
        })
      });
      const forumData = (await forumRes.json().catch(() => ({}))) as any;
      if (forumRes.ok && forumData?.id) {
        return { ok: true, threadId: String(forumData.id), messageId: String(forumData.id), isForum: true };
      }
    } catch {
      // Fallback to regular text channel post below if forum endpoint fails
    }
  }

  // 2. Standard Text Channel Message + optional Auto-Thread
  const res = await sendDiscordChannelMessage(input.channelId, input.payload, env);
  if (!res.ok) return res;

  const shouldCreateThread =
    Boolean(res.messageId) &&
    Boolean(botToken) &&
    ((input.category === 'request' && cfg?.autoThreadsForRequests) ||
      (input.category === 'task' && cfg?.autoThreadsForTasks));

  let createdThreadId: string | undefined;
  if (shouldCreateThread && res.messageId) {
    try {
      const thrRes = await fetch(
        `${dcBase}/channels/${encodeURIComponent(input.channelId)}/messages/${encodeURIComponent(res.messageId)}/threads`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bot ${botToken}`,
            'Content-Type': 'application/json',
            'User-Agent': 'CommunityOS/1.0'
          },
          body: JSON.stringify({
            name: input.title.slice(0, 95) || 'Discussion Thread',
            auto_archive_duration: 1440
          })
        }
      );
      const thrData = (await thrRes.json().catch(() => ({}))) as any;
      if (thrRes.ok && thrData?.id) {
        createdThreadId = String(thrData.id);
      }
    } catch {
      // Ignore optional auto-thread failure so primary delivery remains intact
    }
  }

  return { ok: true, messageId: res.messageId, threadId: createdThreadId };
}

export async function syncDiscordMemberRoles(input: {
  community: Community;
  user: User;
  explicitEnv?: CloudflareEnv;
}): Promise<{
  ok: boolean;
  added: string[];
  removed: string[];
  skippedReason?: string;
  errors: string[];
}> {
  const env = getRuntimeEnv(input.explicitEnv);
  const cfg = input.community.discordConfig;
  const botToken = (env.DISCORD_BOT_TOKEN || '').trim();
  const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').replace(/\/$/, '');
  const cleanDiscordId = String(input.user.identities?.discordId || '').replace(/^discord_/i, '').trim();

  if (!cfg?.connected || !cfg.serverId) {
    return { ok: false, added: [], removed: [], skippedReason: 'Discord server not connected.', errors: [] };
  }
  if (!botToken) {
    return { ok: false, added: [], removed: [], skippedReason: 'DISCORD_BOT_TOKEN not configured.', errors: [] };
  }
  if (!cleanDiscordId || !/^\d{15,22}$/.test(cleanDiscordId)) {
    return { ok: false, added: [], removed: [], skippedReason: 'Member has no linked numeric Discord ID.', errors: [] };
  }

  const roleMap = cfg.roleMappings || {};
  const skillMap = cfg.skillRoleMappings || {};
  const managedRoleIds = new Set<string>();
  Object.values(roleMap).forEach((rid) => {
    if (rid && String(rid).trim()) managedRoleIds.add(String(rid).trim());
  });
  Object.values(skillMap).forEach((rid) => {
    if (rid && String(rid).trim()) managedRoleIds.add(String(rid).trim());
  });

  if (managedRoleIds.size === 0) {
    return { ok: true, added: [], removed: [], skippedReason: 'No roleMappings or skillRoleMappings configured.', errors: [] };
  }

  const db = getDatabase();
  const membership = db.memberships.find(
    (m) => m.communityId === input.community.id && m.userId === input.user.id
  );
  const desiredRoleIds = new Set<string>();
  if (membership && isMembershipActive(membership)) {
    const mappedRoleId = roleMap[membership.role];
    if (mappedRoleId && String(mappedRoleId).trim()) {
      desiredRoleIds.add(String(mappedRoleId).trim());
    }
    const verifiedSkills = (input.user.passport?.skills || []).filter((s) => s.verified);
    const normalizedSkillEntries = Object.entries(skillMap).map(([k, v]) => [k.trim().toLowerCase(), String(v).trim()] as const);
    for (const sk of verifiedSkills) {
      const cleanName = sk.name.trim().toLowerCase();
      const exact = skillMap[sk.name];
      if (exact && String(exact).trim()) {
        desiredRoleIds.add(String(exact).trim());
      } else {
        const matched = normalizedSkillEntries.find(([k]) => k === cleanName);
        if (matched && matched[1]) desiredRoleIds.add(matched[1]);
      }
    }
  }

  const headers = {
    Authorization: `Bot ${botToken}`,
    'User-Agent': 'CommunityOS/1.0',
    'X-Audit-Log-Reason': 'Community OS Role & Verified Skill Sync'
  };

  try {
    const memberRes = await fetch(
      `${dcBase}/guilds/${encodeURIComponent(cfg.serverId)}/members/${encodeURIComponent(cleanDiscordId)}`,
      { headers }
    );
    if (!memberRes.ok) {
      const errData = (await memberRes.json().catch(() => ({}))) as any;
      const errMsg = errData?.message || `Discord API HTTP ${memberRes.status} loading guild member`;
      return { ok: false, added: [], removed: [], errors: [errMsg] };
    }
    const memberJson = (await memberRes.json()) as any;
    const currentRoles = new Set<string>(Array.isArray(memberJson?.roles) ? memberJson.roles.map(String) : []);

    const added: string[] = [];
    const removed: string[] = [];
    const errors: string[] = [];

    for (const roleId of desiredRoleIds) {
      if (!currentRoles.has(roleId)) {
        const putRes = await fetch(
          `${dcBase}/guilds/${encodeURIComponent(cfg.serverId)}/members/${encodeURIComponent(cleanDiscordId)}/roles/${encodeURIComponent(roleId)}`,
          { method: 'PUT', headers }
        );
        if (putRes.ok) added.push(roleId);
        else {
          const e = (await putRes.json().catch(() => ({}))) as any;
          errors.push(`Add role ${roleId}: ${e?.message || `HTTP ${putRes.status}`}`);
        }
      }
    }

    for (const roleId of managedRoleIds) {
      if (currentRoles.has(roleId) && !desiredRoleIds.has(roleId)) {
        const delRes = await fetch(
          `${dcBase}/guilds/${encodeURIComponent(cfg.serverId)}/members/${encodeURIComponent(cleanDiscordId)}/roles/${encodeURIComponent(roleId)}`,
          { method: 'DELETE', headers }
        );
        if (delRes.ok) removed.push(roleId);
        else {
          const e = (await delRes.json().catch(() => ({}))) as any;
          errors.push(`Remove role ${roleId}: ${e?.message || `HTTP ${delRes.status}`}`);
        }
      }
    }

    dbOperations.addBotInteractionLog({
      platform: 'discord',
      communityId: input.community.id,
      userId: input.user.id,
      externalUserId: cleanDiscordId,
      interactionType: 'membership',
      actionName: 'discord_role_sync',
      status: errors.length === 0 ? 'ok' : 'error',
      errorMessage: errors.length > 0 ? errors.join('; ') : undefined,
      metadata: { added, removed }
    });

    return { ok: errors.length === 0, added, removed, errors };
  } catch (err: any) {
    return { ok: false, added: [], removed: [], errors: [err?.message || 'Discord role sync failed'] };
  }
}

export function buildDiscordHubMessage(
  community: Community,
  linkedUser: User | null,
  appUrl: string,
  isAr = false,
  multiCommCount = 0
): { embeds: any[]; components: any[] } {
  const db = getDatabase();
  const cleanBase = appUrl.replace(/\/$/, '');
  const hubLink = `${cleanBase}/l/${getCommunityHubSlug(community, db.links)}`;
  const openRequests = db.requests.filter(
    (r) => r.communityId === community.id && ['open', 'receiving_offers', 'matched'].includes(r.status)
  ).length;
  const activeTasks = db.tasks.filter((t) => t.communityId === community.id && t.status !== 'completed').length;
  const openPolls = db.polls.filter((p) => p.communityId === community.id && p.status === 'open').length;

  const openWebBtn = hubLink.startsWith('https://')
    ? { type: 2, style: 5, label: isAr ? '🚀 فتح Community OS' : '🚀 Open Community OS', url: hubLink }
    : { type: 2, style: 2, label: isAr ? '🚀 معلومات المجتمع' : '🚀 Community OS Info', custom_id: 'menu_info' };

  const thirdRowButtons: any[] = [
    { type: 2, style: 3, label: isAr ? '✨ اكتشف والعب' : '✨ Discover & Play', custom_id: 'menu_discover' },
    { type: 2, style: 2, label: isAr ? '🤝 العروض' : '🤝 Offers', custom_id: 'menu_offers' },
    { type: 2, style: 2, label: isAr ? '📌 الالتزامات' : '📌 Commitments', custom_id: 'menu_commitments' },
    { type: 2, style: 2, label: isAr ? '📅 الفعاليات' : '📅 Events', custom_id: 'menu_events' }
  ];
  if (multiCommCount > 1) {
    thirdRowButtons.push({
      type: 2,
      style: 1,
      label: isAr ? `🔄 تبديل (${multiCommCount})` : `🔄 Switch (${multiCommCount})`,
      custom_id: 'menu_switch_comm'
    });
  }

  return {
    embeds: [
      {
        title: isAr ? `🌐 ${community.name} — مركز Community OS` : `🌐 ${community.name} — Community OS Hub`,
        description: isAr
          ? `• **طلبات المساعدة المفتوحة**: ${openRequests}\n` +
            `• **مهام QuestLoop النشطة**: ${activeTasks}\n` +
            `• **التصويتات المفتوحة**: ${openPolls}\n` +
            `• **حسابك الشخصي**: ${linkedUser ? `✅ ${linkedUser.name}` : '⚠️ غير مربوط (`/connect`)'}\n\n` +
            `استخدم الأزرار أدناه لإنشاء طلبات أو تقديم عروض أو استلام المهام أو التصويت.`
          : `• **Open Help Requests**: ${openRequests}\n` +
            `• **Active QuestLoop Tasks**: ${activeTasks}\n` +
            `• **Open Polls**: ${openPolls}\n` +
            `• **Your Profile**: ${linkedUser ? `✅ ${linkedUser.name}` : '⚠️ Not linked (`/connect`)'}\n\n` +
            `Use the buttons below to create requests, offer help, claim tasks, vote in polls, and view your private Passport.`,
        color: 0x5865f2,
        footer: { text: isAr ? `المجتمع: ${community.id} · متزامن مع Community OS` : `Community ID: ${community.id} · Synced with Community OS` }
      }
    ],
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 1, label: isAr ? '➕ طلب مساعدة' : '➕ Request Help', custom_id: 'menu_open_help_modal' },
          { type: 2, style: 1, label: isAr ? '🆘 تصفح الطلبات' : '🆘 Browse Requests', custom_id: 'menu_requests' },
          { type: 2, style: 3, label: isAr ? '🤝 عرض مساعدة' : '🤝 Offer Help', custom_id: 'menu_offer_help' },
          { type: 2, style: 1, label: isAr ? '📋 المهام' : '📋 Open Tasks', custom_id: 'menu_tasks' },
          { type: 2, style: 2, label: isAr ? '🗳️ التصويتات' : '🗳️ Polls', custom_id: 'menu_polls' }
        ]
      },
      {
        type: 1,
        components: [
          { type: 2, style: 2, label: isAr ? '🎯 مهامي (خاص)' : '🎯 My Tasks', custom_id: 'menu_mytasks' },
          { type: 2, style: 2, label: isAr ? '🎖️ جوازي (خاص)' : '🎖️ My Passport', custom_id: 'menu_passport' },
          { type: 2, style: 3, label: isAr ? '📤 توثيق مساهمة' : '📤 Log Contribution', custom_id: 'menu_open_contrib_modal' },
          { type: 2, style: 2, label: isAr ? '🔔 إشعاراتي' : '🔔 Inbox', custom_id: 'menu_notifications' },
          openWebBtn
        ]
      },
      {
        type: 1,
        components: thirdRowButtons
      },
      {
        type: 1,
        components: [
          { type: 2, style: 2, label: isAr ? '📁 سجل المخرجات' : '📁 Portfolio', custom_id: 'menu_portfolio' },
          { type: 2, style: 2, label: isAr ? '🛡️ الثقة والحماية' : '🛡️ Trust & Shield', custom_id: 'menu_trust' },
          { type: 2, style: 2, label: isAr ? '⚖️ النزاعات' : '⚖️ Disputes', custom_id: 'menu_disputes' },
          { type: 2, style: 2, label: isAr ? '📚 المعرفة' : '📚 Knowledge', custom_id: 'menu_knowledge' },
          { type: 2, style: 2, label: isAr ? '👨‍🏫 الخبراء' : '👨‍🏫 Experts', custom_id: 'menu_experts' }
        ]
      }
    ]
  };
}

export async function broadcastCommunityAlert(input: {
  community: Community;
  category: 'request' | 'task' | 'contribution' | 'event';
  title: string;
  body: string;
  callbackDataTelegram?: string;
  discordCustomId?: string;
  discordButtonLabel?: string;
  webPath?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ discordSent: boolean; telegramSent: boolean }> {
  const env = getRuntimeEnv(input.explicitEnv);
  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  const hubSlug = getCommunityHubSlug(input.community);
  const fullUrl = appUrl ? `${appUrl}${input.webPath || `/l/${hubSlug}`}` : '';

  let discordSent = false;
  let telegramSent = false;

  const resolveDiscordTargetChannel = (): string => {
    const cfg = input.community.discordConfig;
    if (!cfg) return '';
    if (input.category === 'request') return (cfg.requestsChannelId || cfg.channelId || '').trim();
    if (input.category === 'task' || input.category === 'contribution') return (cfg.tasksChannelId || cfg.channelId || '').trim();
    if (input.category === 'event') return (cfg.announcementsChannelId || cfg.channelId || '').trim();
    return (cfg.channelId || '').trim();
  };
  const discordTargetChannel = resolveDiscordTargetChannel();

  const shouldBroadcastDiscord = (() => {
    const cfg = input.community.discordConfig;
    if (!cfg?.connected) return false;
    const hasForum =
      (input.category === 'request' && Boolean(cfg.forumRequestsChannelId)) ||
      (input.category === 'task' && Boolean(cfg.forumTasksChannelId));
    if (!discordTargetChannel && !hasForum) return false;
    const s = cfg.serviceSettings;
    if (input.category === 'request' && s?.autoBroadcastRequests === false) return false;
    if (input.category === 'task' && s?.autoBroadcastTasks === false) return false;
    if (input.category === 'contribution' && s?.autoBroadcastContributions === false) return false;
    return true;
  })();

  if (shouldBroadcastDiscord) {
    const components: any[] = [];
    const buttons: any[] = [];
    if (input.discordCustomId && input.discordButtonLabel) {
      buttons.push({
        type: 2,
        style: 1,
        label: input.discordButtonLabel.slice(0, 80),
        custom_id: input.discordCustomId.slice(0, 100)
      });
    }
    if (fullUrl) {
      buttons.push({
        type: 2,
        style: 5,
        label: 'Open Community OS',
        url: fullUrl
      });
    }
    if (buttons.length > 0) {
      components.push({ type: 1, components: buttons });
    }

    const res = await sendDiscordChannelOrForumPost({
      community: input.community,
      category: input.category,
      channelId: discordTargetChannel,
      title: input.title,
      payload: {
        embeds: [
          {
            title: input.title.slice(0, 250),
            description: input.body.slice(0, 1500),
            color: input.category === 'task' ? 0x10b981 : input.category === 'contribution' ? 0x8b5cf6 : 0x3b82f6,
            footer: { text: `${input.community.name} • Community OS` },
            timestamp: new Date().toISOString()
          }
        ],
        components
      },
      explicitEnv: env
    });
    discordSent = res.ok;
  }

  const shouldBroadcastTelegram = (() => {
    const cfg = input.community.telegramConfig;
    if (!cfg?.connected || !cfg.groupId) return false;
    const s = cfg.serviceSettings;
    if (input.category === 'request' && s?.autoBroadcastRequests === false) return false;
    if (input.category === 'task' && s?.autoBroadcastTasks === false) return false;
    if (input.category === 'contribution' && s?.autoBroadcastContributions === false) return false;
    return true;
  })();

  const tgToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
  if (shouldBroadcastTelegram && tgToken && input.community.telegramConfig.groupId) {
    const keyboardRow: Array<{ text: string; callback_data?: string; url?: string }> = [];
    if (input.callbackDataTelegram) {
      keyboardRow.push({
        text: input.discordButtonLabel || 'Open Action',
        callback_data: input.callbackDataTelegram.slice(0, 64)
      });
    }
    if (fullUrl) {
      keyboardRow.push({ text: 'Open Web Hub', url: fullUrl });
    }

    const tgCfg = input.community.telegramConfig;
    const topicId =
      input.category === 'request'
        ? tgCfg.requestsTopicId
        : input.category === 'task' || input.category === 'contribution'
        ? tgCfg.tasksTopicId
        : input.category === 'event'
        ? tgCfg.announcementsTopicId
        : undefined;

    const esc = (s: string) =>
      String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const htmlBody = `📢 <b>${esc(input.title)}</b>\n\n${esc(input.body)}\n\n<i>Community: ${esc(input.community.name)}</i>`;
    const tgRes = await callTelegramBotApi(
      tgToken,
      'sendMessage',
      {
        chat_id: tgCfg.groupId,
        ...(topicId ? { message_thread_id: Number(topicId) } : {}),
        text: htmlBody,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [keyboardRow] }
      },
      env
    );
    telegramSent = Boolean(tgRes.ok);

    if (
      tgCfg.channelId &&
      tgCfg.channelId.trim() !== (tgCfg.groupId || '').trim() &&
      (input.category === 'event' || input.category === 'request')
    ) {
      await callTelegramBotApi(
        tgToken,
        'sendMessage',
        {
          chat_id: tgCfg.channelId.trim(),
          text: htmlBody,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          ...(fullUrl ? { reply_markup: { inline_keyboard: [[{ text: 'Open Web Hub', url: fullUrl }]] } } : {})
        },
        env
      ).catch(() => {});
    }
  }

  return { discordSent, telegramSent };
}

export async function submitBotHelpRequest(input: {
  community: Community;
  actor: User;
  title: string;
  description: string;
  skills: string[];
  priority: NeedSignalRequest['priority'];
  deadlineDays?: number;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; request: NeedSignalRequest } | { ok: false; error: string }> {
  const cleanTitle = input.title.trim();
  const cleanDesc = input.description.trim();
  if (cleanTitle.length < 4) {
    return { ok: false, error: 'Request title must be at least 4 characters.' };
  }
  if (cleanDesc.length < 8) {
    return { ok: false, error: 'Please include a short description (at least 8 characters).' };
  }
  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const deadline = new Date(Date.now() + (input.deadlineDays || 7) * 86400000).toISOString();
  const request = dbOperations.createRequest({
    communityId: input.community.id,
    creatorId: input.actor.id,
    title: cleanTitle.slice(0, 140),
    description: cleanDesc.slice(0, 2000),
    category: input.community.contributionCategories?.[0]?.id || 'cat_core',
    skillsRequired: input.skills.filter(Boolean).slice(0, 8),
    priority: input.priority || 'medium',
    deadline,
    status: 'open',
    visibility: 'community'
  });

  const db = getDatabase();
  db.auditLogs.unshift({
    id: `aud_breq_${Date.now()}`,
    communityId: input.community.id,
    actorId: input.actor.id,
    action: 'bot_help_request_created',
    details: `${input.actor.name} created help request "${request.title}" via bot`,
    timestamp: new Date().toISOString()
  });

  await broadcastCommunityAlert({
    community: input.community,
    category: 'request',
    title: `New Help Request: ${request.title}`,
    body: `${request.description.slice(0, 320)}\nPriority: ${request.priority.toUpperCase()} • Requested by ${input.actor.name}`,
    callbackDataTelegram: `offer_req:${request.id}`,
    discordCustomId: `offer_req:${request.id}`,
    discordButtonLabel: 'Offer Help',
    explicitEnv: input.explicitEnv
  }).catch(() => {});

  return { ok: true, request };
}

export async function submitBotOfferForRequest(input: {
  community: Community;
  actor: User;
  requestId: string;
  proposal: string;
  skills?: string[];
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; offer: Offer; request: NeedSignalRequest } | { ok: false; error: string }> {
  const db = getDatabase();
  const request = db.requests.find((r) => r.id === input.requestId);
  if (!request || request.communityId !== input.community.id) {
    return { ok: false, error: 'Help request not found in this community.' };
  }
  if (request.status === 'completed' || request.status === 'closed' || request.status === 'in_progress') {
    return { ok: false, error: `This request is already ${request.status.replace(/_/g, ' ')}.` };
  }
  if (request.creatorId === input.actor.id) {
    return { ok: false, error: 'You cannot submit a helper offer on your own request.' };
  }
  const existingOffer = db.offers.find(
    (o) =>
      o.requestId === request.id &&
      o.memberId === input.actor.id &&
      (o.status === 'pending' || o.status === 'accepted')
  );
  if (existingOffer) {
    return { ok: false, error: `You already have an ${existingOffer.status} offer on this request.` };
  }
  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const offer = dbOperations.createOffer({
    requestId: request.id,
    communityId: input.community.id,
    memberId: input.actor.id,
    proposedHelp: (input.proposal || `Offering assistance for "${request.title}".`).trim().slice(0, 1200),
    skills:
      input.skills && input.skills.length > 0
        ? input.skills
        : input.actor.passport?.skills?.map((s) => s.name).slice(0, 4) || ['Community Contributor'],
    experienceDescription: input.actor.bio || 'Submitted via Community OS Bot.',
    availability: 'Flexible',
    estimatedHours: 3,
    portfolioLinks: input.actor.passport?.portfolioLinks || []
  });

  if (request.creatorId && request.creatorId !== input.actor.id) {
    const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const creator = db.users.find((u) => u.id === request.creatorId);
    let tgSent = false;
    let dcSent = false;
    if (creator?.identities?.telegramId) {
      const dm = await sendTelegramDirectMessage(
        creator.identities.telegramId,
        `🤝 <b>New Help Offer Received</b>\n\n` +
          `<b>Request:</b> ${esc(request.title)}\n` +
          `<b>Community:</b> ${esc(input.community.name)}\n` +
          `<b>Helper:</b> ${esc(input.actor.name)}\n` +
          `<b>Proposal:</b> ${esc(offer.proposedHelp.slice(0, 260))}`,
        [
          [
            { text: '✅ Accept Offer', callback_data: `offer_acc:${offer.id}` },
            { text: '❌ Decline', callback_data: `offer_dec:${offer.id}` }
          ]
        ],
        input.explicitEnv
      ).catch(() => ({ ok: false }));
      tgSent = Boolean(dm.ok);
    }
    if (creator?.identities?.discordId) {
      const dcDm = await sendDiscordDirectMessage(
        creator.identities.discordId,
        {
          embeds: [
            {
              title: `🤝 New Help Offer on "${request.title}"`,
              description:
                `**Community:** ${input.community.name}\n` +
                `**Helper:** ${input.actor.name}\n` +
                `**Proposal:** ${offer.proposedHelp.slice(0, 400)}`,
              color: 0x3b82f6
            }
          ],
          components: [
            {
              type: 1,
              components: [
                { type: 2, style: 3, label: '✅ Accept Offer', custom_id: `offer_acc:${offer.id}` },
                { type: 2, style: 4, label: '❌ Decline', custom_id: `offer_dec:${offer.id}` }
              ]
            }
          ]
        },
        input.explicitEnv
      ).catch(() => ({ ok: false }));
      dcSent = Boolean(dcDm.ok);
    }

    db.notifications.unshift({
      id: `ntf_boff_${Date.now()}`,
      userId: request.creatorId,
      communityId: input.community.id,
      title: `New Offer on "${request.title}"`,
      message: `${input.actor.name} offered to help: "${offer.proposedHelp.slice(0, 120)}"`,
      linkUrl: '/?tab=requests',
      type: 'offer',
      read: false,
      channelAttempts: { inApp: true, discord: dcSent, telegram: tgSent },
      createdAt: new Date().toISOString()
    });
  }

  return { ok: true, offer, request };
}

export async function decideBotOffer(input: {
  community: Community;
  actor: User;
  offerId: string;
  decision: 'accept' | 'decline';
  reason?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; message: string; taskId?: string } | { ok: false; error: string }> {
  const db = getDatabase();
  const offer = db.offers.find((o) => o.id === input.offerId);
  if (!offer || offer.communityId !== input.community.id) {
    return { ok: false, error: 'Offer not found in this community.' };
  }
  const request = db.requests.find((r) => r.id === offer.requestId);
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;

  const isCreator = request?.creatorId === input.actor.id;
  if (!access.isStaff && !isCreator) {
    return { ok: false, error: 'Only community staff or the request creator can accept or decline offers.' };
  }

  const helper = db.users.find((u) => u.id === offer.memberId);
  const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  if (input.decision === 'accept') {
    const res = dbOperations.acceptOffer(offer.id);
    if (!res) return { ok: false, error: 'Offer could not be located.' };
    if ('error' in res) return { ok: false, error: res.error || 'Offer conflict.' };
    const createdTask = (res as any).task as PlanTask | undefined;
    if (helper?.identities?.telegramId && helper.id !== input.actor.id) {
      await sendTelegramDirectMessage(
        helper.identities.telegramId,
        `✅ <b>Your Help Offer Was Accepted!</b>\n\n` +
          `<b>Request:</b> ${esc(request?.title || offer.requestId)}\n` +
          `<b>Community:</b> ${esc(input.community.name)}\n` +
          `<b>Accepted by:</b> ${esc(input.actor.name)}\n` +
          (createdTask ? `A QuestLoop deliverable task is now assigned to you.` : ''),
        createdTask ? [[{ text: '📌 Open Task Details', callback_data: `task_detail:${createdTask.id}` }]] : undefined,
        input.explicitEnv
      ).catch(() => {});
    }
    if (helper?.identities?.discordId && helper.id !== input.actor.id) {
      await sendDiscordDirectMessage(
        helper.identities.discordId,
        {
          embeds: [
            {
              title: '✅ Your Help Offer Was Accepted!',
              description:
                `**Request:** ${request?.title || offer.requestId}\n` +
                `**Community:** ${input.community.name}\n` +
                `**Accepted by:** ${input.actor.name}\n` +
                (createdTask ? `A QuestLoop deliverable task is now assigned to you.` : ''),
              color: 0x10b981
            }
          ],
          components: createdTask
            ? [
                {
                  type: 1,
                  components: [
                    { type: 2, style: 3, label: '📤 Submit Evidence', custom_id: `open_evidence_modal:${createdTask.id}` },
                    { type: 2, style: 2, label: '📊 Task Status', custom_id: `task_status:${createdTask.id}` }
                  ]
                }
              ]
            : undefined
        },
        input.explicitEnv
      ).catch(() => {});
    }
    if (request?.creatorId && request.creatorId !== input.actor.id && request.creatorId !== helper?.id) {
      const creator = db.users.find((u) => u.id === request.creatorId);
      if (creator?.identities?.telegramId) {
        await sendTelegramDirectMessage(
          creator.identities.telegramId,
          `🤝 <b>Offer Accepted for Your Request</b>\n\n` +
            `<b>Request:</b> ${esc(request.title)}\n` +
            `<b>Helper:</b> ${esc(helper?.name || offer.memberId)}\n` +
            `<b>Reviewed by:</b> ${esc(input.actor.name)}`,
          createdTask ? [[{ text: '📌 View Task', callback_data: `task_detail:${createdTask.id}` }]] : undefined,
          input.explicitEnv
        ).catch(() => {});
      }
      if (creator?.identities?.discordId) {
        await sendDiscordDirectMessage(
          creator.identities.discordId,
          {
            embeds: [
              {
                title: '🤝 Offer Accepted for Your Request',
                description:
                  `**Request:** ${request.title}\n` +
                  `**Helper:** ${helper?.name || offer.memberId}\n` +
                  `**Reviewed by:** ${input.actor.name}`,
                color: 0x10b981
              }
            ]
          },
          input.explicitEnv
        ).catch(() => {});
      }
    }
    if (offer.memberId) {
      evaluateAndAwardBadges(input.community.id, offer.memberId);
    }
    return {
      ok: true,
      message: `Offer accepted! QuestLoop deliverable created and commitment logged.`,
      taskId: createdTask?.id
    };
  }

  if (offer.status !== 'pending') {
    return { ok: false, error: `Offer is already ${offer.status}.` };
  }
  const declined = dbOperations.declineOffer(offer.id, input.actor.id, input.reason);
  if (!declined) return { ok: false, error: 'Unable to decline offer.' };
  if (helper?.identities?.telegramId && helper.id !== input.actor.id) {
    await sendTelegramDirectMessage(
      helper.identities.telegramId,
      `ℹ️ <b>Offer Update</b>\n\n` +
        `Your offer on <b>${esc(request?.title || offer.requestId)}</b> in <b>${esc(input.community.name)}</b> was declined.` +
        (input.reason ? `\n<b>Note:</b> ${esc(input.reason)}` : ''),
      undefined,
      input.explicitEnv
    ).catch(() => {});
  }
  if (helper?.identities?.discordId && helper.id !== input.actor.id) {
    await sendDiscordDirectMessage(
      helper.identities.discordId,
      {
        embeds: [
          {
            title: 'ℹ️ Help Offer Update',
            description:
              `Your offer on **${request?.title || offer.requestId}** in **${input.community.name}** was declined.` +
              (input.reason ? `\n**Note:** ${input.reason}` : ''),
            color: 0xf59e0b
          }
        ]
      },
      input.explicitEnv
    ).catch(() => {});
  }
  return { ok: true, message: 'Offer declined and contributor notified.' };
}

export async function claimBotTask(input: {
  community: Community;
  actor: User;
  taskId: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; task: PlanTask } | { ok: false; error: string }> {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === input.taskId);
  if (!task || task.communityId !== input.community.id) {
    return { ok: false, error: 'Task not found in this community.' };
  }
  if (task.assigneeId && task.assigneeId !== input.actor.id) {
    const holder = db.users.find((u) => u.id === task.assigneeId);
    return {
      ok: false,
      error: `This task is already claimed by ${holder?.name || 'another contributor'}.`
    };
  }
  if (task.status === 'completed' || task.status === 'under_review') {
    return { ok: false, error: `This task is already ${task.status.replace(/_/g, ' ')}.` };
  }

  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  if (isSupabaseConfigured(input.explicitEnv)) {
    const atomic = await claimTaskAtomicInSupabase(task.id, input.actor.id, input.explicitEnv);
    if (atomic && !atomic.claimed) {
      return {
        ok: false,
        error: atomic.reason === 'already_claimed' ? 'This task was just claimed by another member.' : 'Task claim failed.'
      };
    }
  }

  const result = dbOperations.claimTask(task.id, input.actor.id);
  if (!result) return { ok: false, error: 'Task not found.' };
  if ('error' in result) return { ok: false, error: result.error };

  const ownerOrCreatorId = input.community.ownerId;
  if (ownerOrCreatorId && ownerOrCreatorId !== input.actor.id) {
    db.notifications.unshift({
      id: `ntf_clm_${Date.now()}`,
      userId: ownerOrCreatorId,
      communityId: input.community.id,
      title: `Task Claimed: ${result.title}`,
      message: `${input.actor.name} claimed task "${result.title}" via ${input.platform || 'bot'}.`,
      linkUrl: '/?tab=tasks',
      type: 'task',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });
    const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const ownerUser = db.users.find((u) => u.id === ownerOrCreatorId);
    if (ownerUser?.identities?.telegramId) {
      await sendTelegramDirectMessage(
        ownerUser.identities.telegramId,
        `🎯 <b>Task Claimed</b>\n\n<b>${esc(result.title)}</b>\nClaimed by: ${esc(input.actor.name)}\nCommunity: ${esc(input.community.name)}`,
        [[{ text: '📌 Open Task Details', callback_data: `task_detail:${result.id}` }]],
        input.explicitEnv
      ).catch(() => {});
    }
    if (ownerUser?.identities?.discordId) {
      await sendDiscordDirectMessage(
        ownerUser.identities.discordId,
        {
          embeds: [
            {
              title: '🎯 Task Claimed',
              description: `**${result.title}**\nClaimed by: ${input.actor.name}\nCommunity: ${input.community.name}`,
              color: 0x6366f1
            }
          ],
          components: [
            {
              type: 1,
              components: [{ type: 2, style: 2, label: '📊 Task Status', custom_id: `task_status:${result.id}` }]
            }
          ]
        },
        input.explicitEnv
      ).catch(() => {});
    }
  }

  return { ok: true, task: result };
}

export async function volunteerBotTask(input: {
  community: Community;
  actor: User;
  taskId: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; task: PlanTask; claimedNow: boolean } | { ok: false; error: string }> {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === input.taskId);
  if (!task || task.communityId !== input.community.id) {
    return { ok: false, error: 'Task not found in this community.' };
  }
  if (task.status === 'completed' || task.status === 'under_review') {
    return { ok: false, error: `This task is already ${task.status.replace(/_/g, ' ')}.` };
  }

  const existingIntent = db.intents.find(
    (i) => i.targetId === task.id && i.memberId === input.actor.id && i.intentType === 'volunteer' && i.status !== 'withdrawn'
  );
  if (existingIntent || task.assigneeId === input.actor.id) {
    return { ok: false, error: 'You are already registered or volunteering for this task.' };
  }

  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  dbOperations.declareIntent({
    communityId: input.community.id,
    memberId: input.actor.id,
    intentType: 'volunteer',
    targetTitle: task.title,
    targetId: task.id
  });

  // If task has no assignee yet, directly claim it as well so execution can proceed smoothly
  let claimedNow = false;
  if (!task.assigneeId) {
    const claimed = dbOperations.claimTask(task.id, input.actor.id);
    if (claimed && !('error' in claimed)) claimedNow = true;
  }

  if (input.community.ownerId && input.community.ownerId !== input.actor.id) {
    db.notifications.unshift({
      id: `ntf_vol_${Date.now()}`,
      userId: input.community.ownerId,
      communityId: input.community.id,
      title: `Task Volunteer: ${task.title}`,
      message: `${input.actor.name} volunteered for task "${task.title}".`,
      linkUrl: '/?tab=tasks',
      type: 'task',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });
  }

  return { ok: true, task, claimedNow };
}

export async function submitBotTaskEvidence(input: {
  community: Community;
  actor: User;
  taskId: string;
  evidenceUrl: string;
  summary: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; contribution: Contribution; task: PlanTask; updated: boolean } | { ok: false; error: string }> {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === input.taskId);
  if (!task || task.communityId !== input.community.id) {
    return { ok: false, error: 'Task not found in this community.' };
  }
  const urlCheck = validateEvidenceUrl(input.evidenceUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { ok: false, error: urlCheck.error || 'Please provide a valid http:// or https:// evidence URL.' };
  }

  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const res = dbOperations.attachOrUpdateTaskEvidence(
    task.id,
    urlCheck.normalized,
    input.summary.trim() || `Deliverable proof submitted by ${input.actor.name}`,
    input.actor.id
  );
  if (!res) return { ok: false, error: 'Unable to submit evidence for this task.' };
  if ('error' in res) return { ok: false, error: res.error };
  evaluateAndAwardBadges(input.community.id, input.actor.id);

  if (input.community.ownerId && input.community.ownerId !== input.actor.id) {
    db.notifications.unshift({
      id: `ntf_evid_${Date.now()}`,
      userId: input.community.ownerId,
      communityId: input.community.id,
      title: `${res.updated ? 'Evidence Updated' : 'Evidence Submitted'}: ${res.task.title}`,
      message: `${input.actor.name} submitted deliverable proof for "${res.task.title}".`,
      linkUrl: '/?tab=trust',
      type: 'review',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });
  }

  await broadcastCommunityAlert({
    community: input.community,
    category: 'contribution',
    title: `${res.updated ? '🔄 Task Evidence Updated' : '📤 Task Evidence Submitted'}: ${res.task.title}`,
    body: `Submitted by ${input.actor.name}\nEvidence: ${urlCheck.normalized}`,
    callbackDataTelegram: `rev_open:${res.contribution.id}`,
    discordCustomId: `review_contrib:verify:${res.contribution.id}`,
    discordButtonLabel: 'Review Contribution',
    explicitEnv: input.explicitEnv
  }).catch(() => {});

  return { ok: true, task: res.task, contribution: res.contribution, updated: res.updated };
}

export async function submitBotContribution(input: {
  community: Community;
  actor: User;
  title: string;
  description: string;
  evidenceUrl: string;
  relatedTaskId?: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; contribution: Contribution } | { ok: false; error: string }> {
  const db = getDatabase();
  const urlCheck = validateEvidenceUrl(input.evidenceUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { ok: false, error: urlCheck.error || 'Please provide a valid http:// or https:// evidence URL.' };
  }

  if (input.relatedTaskId) {
    const task = db.tasks.find((t) => t.id === input.relatedTaskId);
    if (!task || task.communityId !== input.community.id) {
      return { ok: false, error: 'Referenced task was not found in this community.' };
    }
    const evidenceRes = await submitBotTaskEvidence({
      community: input.community,
      actor: input.actor,
      taskId: task.id,
      evidenceUrl: urlCheck.normalized,
      summary: input.description || input.title,
      platform: input.platform,
      externalUserId: input.externalUserId,
      scopeKey: input.scopeKey,
      explicitEnv: input.explicitEnv
    });
    if (!evidenceRes.ok) return evidenceRes;
    return { ok: true, contribution: evidenceRes.contribution };
  }

  const cleanTitle = input.title.trim();
  if (cleanTitle.length < 4) {
    return { ok: false, error: 'Contribution title must be at least 4 characters.' };
  }

  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  try {
    const contribution = dbOperations.submitContribution({
      communityId: input.community.id,
      memberId: input.actor.id,
      categoryId: input.community.contributionCategories?.[0]?.id || 'cat_core',
      title: cleanTitle.slice(0, 140),
      description: (input.description || cleanTitle).trim().slice(0, 1500),
      evidence: [
        {
          id: `evi_${Date.now()}`,
          type: 'link',
          url: urlCheck.normalized,
          description: 'Submitted via Community OS Bot',
          submittedAt: new Date().toISOString()
        }
      ]
    });

    if (input.community.ownerId && input.community.ownerId !== input.actor.id) {
      db.notifications.unshift({
        id: `ntf_bcnt_${Date.now()}`,
        userId: input.community.ownerId,
        communityId: input.community.id,
        title: `New Contribution to Review: ${contribution.title}`,
        message: `${input.actor.name} logged a contribution with evidence URL.`,
        linkUrl: '/?tab=trust',
        type: 'review',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: new Date().toISOString()
      });
    }

    await broadcastCommunityAlert({
      community: input.community,
      category: 'contribution',
      title: `Contribution Pending Review: ${contribution.title}`,
      body: `Submitted by ${input.actor.name}\nEvidence: ${urlCheck.normalized}`,
      callbackDataTelegram: `rev_open:${contribution.id}`,
      discordCustomId: `review_contrib:verify:${contribution.id}`,
      discordButtonLabel: 'Review Contribution',
      explicitEnv: input.explicitEnv
    }).catch(() => {});

    return { ok: true, contribution };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to log contribution.' };
  }
}

export async function reviewBotContribution(input: {
  community: Community;
  actor: User;
  contributionId: string;
  decision: 'verified' | 'rejected' | 'revision_requested';
  reason: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; contribution: Contribution } | { ok: false; error: string }> {
  const db = getDatabase();
  const contribution = db.contributions.find((c) => c.id === input.contributionId);
  if (!contribution || contribution.communityId !== input.community.id) {
    return { ok: false, error: 'Contribution not found in this community.' };
  }

  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;
  if (!access.isReviewer) {
    return { ok: false, error: 'Only community owners, admins, moderators, or reviewers can review contributions.' };
  }

  const finalReason =
    input.reason.trim() ||
    (input.decision === 'verified' ? 'Verified via Community OS bot review' : '');
  if (!finalReason) {
    return { ok: false, error: 'A clear reason note is required when rejecting or requesting revision.' };
  }

  const result = dbOperations.reviewContribution(contribution.id, input.actor.id, input.decision, finalReason);
  if (!result) return { ok: false, error: 'Contribution not found.' };
  if ('error' in result) return { ok: false, error: result.error };

  const contributor = db.users.find((u) => u.id === contribution.memberId);
  const label =
    input.decision === 'verified'
      ? 'Approved & Verified'
      : input.decision === 'rejected'
        ? 'Rejected'
        : 'Revision / More Info Requested';

  const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let tgDelivered = false;
  let dcDelivered = false;
  if (contributor?.identities?.telegramId) {
    const dmRes = await sendTelegramDirectMessage(
      contributor.identities.telegramId,
      `📣 <b>Contribution ${label}</b>\n\n<b>${esc(contribution.title)}</b>\nCommunity: ${esc(input.community.name)}\nReviewer: ${esc(input.actor.name)}\nNote: ${esc(finalReason)}`,
      [[{ text: '📜 My Contributions', callback_data: 'menu_mycontributions' }]],
      input.explicitEnv
    ).catch(() => ({ ok: false }));
    tgDelivered = Boolean(dmRes.ok);
  }
  if (contributor?.identities?.discordId) {
    const dcRes = await sendDiscordDirectMessage(
      contributor.identities.discordId,
      {
        embeds: [
          {
            title: `📣 Contribution ${label}`,
            description:
              `**${contribution.title}**\n` +
              `**Community:** ${input.community.name}\n` +
              `**Reviewer:** ${input.actor.name}\n` +
              `**Note:** ${finalReason}`,
            color: input.decision === 'verified' ? 0x10b981 : input.decision === 'rejected' ? 0xef4444 : 0xf59e0b
          }
        ]
      },
      input.explicitEnv
    ).catch(() => ({ ok: false }));
    dcDelivered = Boolean(dcRes.ok);
  }

  db.notifications.unshift({
    id: `ntf_brev_${Date.now()}`,
    userId: contribution.memberId,
    communityId: input.community.id,
    title: `Contribution ${label}: ${contribution.title}`,
    message: `Reviewer ${input.actor.name}: ${finalReason}`,
    linkUrl: '/?tab=trust',
    type: 'review',
    read: false,
    channelAttempts: { inApp: true, discord: dcDelivered, telegram: tgDelivered },
    createdAt: new Date().toISOString()
  });

  if (input.decision === 'verified') {
    evaluateAndAwardBadges(input.community.id, contribution.memberId);
  }

  return { ok: true, contribution: result as Contribution };
}

export async function toggleBotEventRsvp(input: {
  community: Community;
  actor: User;
  eventId: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; event: CommunityEvent; attending: boolean } | { ok: false; error: string }> {
  const db = getDatabase();
  const evt = db.events.find((e) => e.id === input.eventId);
  if (!evt || evt.communityId !== input.community.id) {
    return { ok: false, error: 'Event not found in this community.' };
  }
  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;
  const updated = dbOperations.rsvpEvent(evt.id, input.actor.id);
  if (!updated) return { ok: false, error: 'Event not found.' };
  const attending = updated.rsvps.some((r) => r.userId === input.actor.id);
  return { ok: true, event: updated, attending };
}

export function resolveCommunityUserByHandleOrId(
  db: DatabaseSchema,
  community: Community,
  rawTarget: string
): User | null {
  const clean = String(rawTarget || '').trim();
  if (!clean) return null;
  const cleanNoAt = clean.replace(/^@/, '').trim().toLowerCase();
  const numericMention = clean.match(/^<@!?(\d+)>$/)?.[1] || (/^\d+$/.test(clean) ? clean : '');

  const isMemberOrOwner = (u: User) => {
    if (u.id === community.ownerId) return true;
    const mem = db.memberships.find((m) => m.communityId === community.id && m.userId === u.id);
    return isMembershipActive(mem);
  };

  return (
    db.users.find((u) => {
      if (!isMemberOrOwner(u)) return false;
      if (u.id.toLowerCase() === cleanNoAt) return true;
      if (u.email && u.email.toLowerCase() === cleanNoAt) return true;
      if (u.name && u.name.trim().toLowerCase() === cleanNoAt) return true;
      if (u.identities?.telegramUsername && u.identities.telegramUsername.replace(/^@/, '').toLowerCase() === cleanNoAt) return true;
      if (u.identities?.discordUsername && u.identities.discordUsername.replace(/^@/, '').toLowerCase() === cleanNoAt) return true;
      if (numericMention) {
        const tgId = String(u.identities?.telegramId || '').replace(/^tg_/i, '');
        const dcId = String(u.identities?.discordId || '').replace(/^discord_/i, '');
        if (tgId === numericMention || dcId === numericMention) return true;
      }
      return false;
    }) || null
  );
}

export function listBotPortfolioItems(community: Community, actor: User): {
  items: OutcomePortfolioItem[];
  outcomes: OutcomeRecord[];
} {
  const db = getDatabase();
  const commOutcomeIds = new Set(
    (db.outcomes || []).filter((o) => o.communityId === community.id).map((o) => o.id)
  );
  const items = (db.portfolioItems || []).filter(
    (p) => p.userId === actor.id && (commOutcomeIds.has(p.outcomeRecordId) || p.communityName === community.name)
  );
  const outcomes = (db.outcomes || []).filter(
    (o) => o.communityId === community.id && o.participatingMemberIds.includes(actor.id)
  );
  return { items, outcomes };
}

export async function createBotPortfolioItem(input: {
  community: Community;
  actor: User;
  title: string;
  roleDescription?: string;
  deliveredResult?: string;
  evidenceUrl?: string;
  isPublic?: boolean;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; item: OutcomePortfolioItem; outcome: OutcomeRecord } | { ok: false; error: string }> {
  const title = input.title.trim();
  if (title.length < 3) {
    return { ok: false, error: 'Portfolio outcome title must be at least 3 characters.' };
  }
  let safeEvidence: string[] = [];
  if (input.evidenceUrl && input.evidenceUrl.trim()) {
    const check = validateEvidenceUrl(input.evidenceUrl);
    if (!check.valid || !check.normalized) {
      return { ok: false, error: check.error || 'Invalid https:// evidence URL.' };
    }
    safeEvidence = [check.normalized];
  }
  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const db = getDatabase();
  const now = Date.now();
  const outcome: OutcomeRecord = {
    id: `out_bot_${now}`,
    communityId: input.community.id,
    objective: title.slice(0, 140),
    participatingMemberIds: [input.actor.id],
    deliveredResult: (input.deliveredResult || input.roleDescription || title).trim().slice(0, 1000),
    confirmationStatus: 'verified',
    evidenceUrls: safeEvidence,
    date: new Date(now).toISOString().split('T')[0],
    shareable: input.isPublic !== false
  };
  db.outcomes.unshift(outcome);

  const item: OutcomePortfolioItem = {
    id: `port_bot_${now}`,
    userId: input.actor.id,
    outcomeRecordId: outcome.id,
    title: title.slice(0, 140),
    roleDescription: (input.roleDescription || 'Verified Contributor').trim().slice(0, 120),
    communityName: input.community.name,
    featured: true,
    isPublic: input.isPublic !== false
  };
  db.portfolioItems.unshift(item);

  db.auditLogs.unshift({
    id: `aud_port_${now}`,
    communityId: input.community.id,
    actorId: input.actor.id,
    action: 'bot_portfolio_item_added',
    details: `${input.actor.name} added portfolio outcome "${item.title}" via bot`,
    timestamp: new Date(now).toISOString()
  });

  saveDatabase(db);
  return { ok: true, item, outcome };
}

export function toggleBotPortfolioVisibility(input: {
  actor: User;
  portfolioId: string;
  field: 'featured' | 'isPublic';
}): { ok: true; item: OutcomePortfolioItem } | { ok: false; error: string } {
  const db = getDatabase();
  const item = (db.portfolioItems || []).find((p) => p.id === input.portfolioId);
  if (!item || item.userId !== input.actor.id) {
    return { ok: false, error: 'Portfolio item not found in your account.' };
  }
  if (input.field === 'featured') {
    item.featured = !item.featured;
  } else {
    item.isPublic = !item.isPublic;
  }
  saveDatabase(db);
  return { ok: true, item };
}

export async function createBotTrustAttestation(input: {
  community: Community;
  actor: User;
  counterpartyIdentifier: string;
  objective: string;
  statement: string;
  evidenceUrl?: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; attestation: MutualAttestation; counterparty: User } | { ok: false; error: string }> {
  const db = getDatabase();
  const proCheck = verifyCommunityEntitlement(input.community.id, 'advanced_trustgraph', undefined, {
    userId: input.actor.id,
    platform: input.platform,
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey
  });
  if (!proCheck.allowed) {
    const actorIsOwner =
      input.community.ownerId === input.actor.id || input.actor.platformRole === 'platform_admin';
    return {
      ok: false,
      error: actorIsOwner
        ? proCheck.reason || 'Advanced TrustGraph attestations require Community Pro.'
        : proCheck.memberMessage || 'This feature is not currently enabled on this community plan.'
    };
  }

  const objective = input.objective.trim();
  const statement = input.statement.trim();
  if (objective.length < 3 || statement.length < 4) {
    return { ok: false, error: 'Objective and statement are required (min 4 characters).' };
  }

  const counterparty = resolveCommunityUserByHandleOrId(db, input.community, input.counterpartyIdentifier);
  if (!counterparty) {
    return {
      ok: false,
      error: `Counterparty "${input.counterpartyIdentifier}" was not found among active members of "${input.community.name}".`
    };
  }
  if (counterparty.id === input.actor.id) {
    return { ok: false, error: 'Mutual attestation requires another active member of this community.' };
  }

  let safeEvidence: string[] = [];
  if (input.evidenceUrl && input.evidenceUrl.trim()) {
    const evCheck = validateEvidenceUrl(input.evidenceUrl);
    if (!evCheck.valid || !evCheck.normalized) {
      return { ok: false, error: evCheck.error || 'Invalid evidence link.' };
    }
    safeEvidence = [evCheck.normalized];
  }

  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const attestation = dbOperations.createMutualAttestation({
    communityId: input.community.id,
    relatedObjective: objective.slice(0, 140),
    partyOneId: input.actor.id,
    partyOneStatement: statement.slice(0, 1000),
    partyTwoId: counterparty.id,
    evidenceLinks: safeEvidence
  });

  const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (counterparty.identities?.telegramId) {
    await sendTelegramDirectMessage(
      counterparty.identities.telegramId,
      `🛡️ <b>Mutual Attestation Requested</b>\n\n<b>Objective:</b> ${esc(attestation.relatedObjective)}\n<b>From:</b> ${esc(input.actor.name)}\n<b>Community:</b> ${esc(input.community.name)}\n<b>Statement:</b> ${esc(attestation.partyOneStatement.slice(0, 220))}`,
      [
        [
          { text: '✅ Co-Sign / Agree', callback_data: `att_sign:${attestation.id}` },
          { text: '⚠️ Dispute', callback_data: `att_disp:${attestation.id}` }
        ]
      ],
      input.explicitEnv
    ).catch(() => {});
  }
  if (counterparty.identities?.discordId) {
    await sendDiscordDirectMessage(
      counterparty.identities.discordId,
      {
        embeds: [
          {
            title: `🛡️ Mutual Attestation Requested`,
            description: `**Objective:** ${attestation.relatedObjective}\n**From:** ${input.actor.name}\n**Community:** ${input.community.name}\n**Statement:** ${attestation.partyOneStatement.slice(0, 300)}`,
            color: 0x6366f1
          }
        ],
        components: [
          {
            type: 1,
            components: [
              { type: 2, style: 3, label: '✅ Co-Sign', custom_id: `att_sign:${attestation.id}` },
              { type: 2, style: 4, label: '⚠️ Dispute', custom_id: `att_disp:${attestation.id}` }
            ]
          }
        ]
      },
      input.explicitEnv
    ).catch(() => {});
  }

  return { ok: true, attestation, counterparty };
}

export async function confirmBotTrustAttestation(input: {
  community: Community;
  actor: User;
  attestationId: string;
  action: 'agree' | 'dispute';
  statement?: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
}): Promise<{ ok: true; attestation: MutualAttestation } | { ok: false; error: string }> {
  const db = getDatabase();
  const att = (db.attestations || []).find((a) => a.id === input.attestationId);
  if (!att || att.communityId !== input.community.id) {
    return { ok: false, error: 'Attestation not found in this community.' };
  }
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;
  if (input.actor.id !== att.partyOneId && input.actor.id !== att.partyTwoId && !access.isReviewer) {
    return { ok: false, error: 'Only attestation parties or community moderators can sign.' };
  }
  const proCheck = verifyCommunityEntitlement(input.community.id, 'advanced_trustgraph', undefined, {
    userId: input.actor.id,
    platform: input.platform,
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey
  });
  if (!proCheck.allowed) {
    const actorIsOwner =
      input.community.ownerId === input.actor.id || input.actor.platformRole === 'platform_admin';
    return {
      ok: false,
      error: actorIsOwner
        ? proCheck.reason || 'Advanced TrustGraph attestations require Community Pro.'
        : proCheck.memberMessage || 'This feature is not currently enabled on this community plan.'
    };
  }
  const updated = dbOperations.confirmMutualAttestation(
    att.id,
    input.actor.id,
    input.statement || `${input.action === 'agree' ? 'Confirmed' : 'Disputed'} via Bot`,
    input.action
  );
  if (!updated) return { ok: false, error: 'Attestation update failed.' };
  return { ok: true, attestation: updated };
}

export async function fileBotDispute(input: {
  community: Community;
  actor: User;
  reason: string;
  contributionId?: string;
  evidenceUrl?: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; dispute: Dispute } | { ok: false; error: string }> {
  const reason = input.reason.trim();
  if (reason.length < 4) {
    return { ok: false, error: 'Dispute reason must be at least 4 characters.' };
  }
  const db = getDatabase();
  const contribId = (input.contributionId || '').trim() || 'cnt_general';
  if (contribId !== 'cnt_general') {
    const cnt = db.contributions.find((c) => c.id === contribId && c.communityId === input.community.id);
    if (!cnt) {
      return { ok: false, error: 'Referenced contribution was not found in this community.' };
    }
  }
  let safeEvidence: string[] = [];
  if (input.evidenceUrl && input.evidenceUrl.trim()) {
    const evCheck = validateEvidenceUrl(input.evidenceUrl);
    if (!evCheck.valid || !evCheck.normalized) {
      return { ok: false, error: evCheck.error || 'Invalid evidence link.' };
    }
    safeEvidence = [evCheck.normalized];
  }
  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const dispute = dbOperations.fileDispute({
    communityId: input.community.id,
    contributionId: contribId,
    filedById: input.actor.id,
    reason: reason.slice(0, 1200),
    evidenceLinks: safeEvidence
  });

  const owner = db.users.find((u) => u.id === input.community.ownerId);
  if (owner && owner.id !== input.actor.id) {
    const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (owner.identities?.telegramId) {
      await sendTelegramDirectMessage(
        owner.identities.telegramId,
        `⚖️ <b>New Community Shield Dispute</b>\n<b>Community:</b> ${esc(input.community.name)}\n<b>Filed by:</b> ${esc(input.actor.name)}\n<b>Reason:</b> ${esc(dispute.reason.slice(0, 240))}`,
        [[{ text: '⚖️ Open Disputes', callback_data: `menu_disputes:${input.community.id}` }]],
        input.explicitEnv
      ).catch(() => {});
    }
    if (owner.identities?.discordId) {
      await sendDiscordDirectMessage(
        owner.identities.discordId,
        {
          embeds: [
            {
              title: '⚖️ New Community Shield Dispute Filed',
              description: `**Community:** ${input.community.name}\n**Filed by:** ${input.actor.name}\n**Reason:** ${dispute.reason.slice(0, 300)}`,
              color: 0xef4444
            }
          ]
        },
        input.explicitEnv
      ).catch(() => {});
    }
  }

  return { ok: true, dispute };
}

export async function resolveBotDispute(input: {
  community: Community;
  actor: User;
  disputeId: string;
  decision: 'resolved' | 'appealed';
  resolution: string;
  contributionOutcome?: 'verified' | 'rejected' | 'keep_disputed';
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
}): Promise<{ ok: true; dispute: Dispute } | { ok: false; error: string }> {
  const db = getDatabase();
  const disp = (db.disputes || []).find((d) => d.id === input.disputeId);
  if (!disp || disp.communityId !== input.community.id) {
    return { ok: false, error: 'Dispute not found in this community.' };
  }
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;

  if (input.decision === 'resolved' && !access.isReviewer && access.role !== 'admin' && access.role !== 'community_owner' && access.role !== 'platform_admin') {
    return { ok: false, error: 'Only community owners, admins, or moderators can resolve disputes.' };
  }
  const proCheck = verifyCommunityEntitlement(input.community.id, 'community_shield_advanced', undefined, {
    userId: input.actor.id,
    platform: input.platform,
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey
  });
  if (!proCheck.allowed) {
    const actorIsOwner =
      input.community.ownerId === input.actor.id || input.actor.platformRole === 'platform_admin';
    return {
      ok: false,
      error: actorIsOwner
        ? proCheck.reason || 'Advanced Community Shield dispute actions require Community Pro.'
        : proCheck.memberMessage || 'This feature is not currently enabled on this community plan.'
    };
  }

  const resText = input.resolution.trim() || (input.decision === 'resolved' ? 'Resolved by Community Shield reviewer' : 'Appeal submitted');
  if (input.decision === 'appealed') {
    const appRes = dbOperations.appealDispute(disp.id, input.actor.id, resText);
    if (!appRes.success || !appRes.dispute) {
      return { ok: false, error: appRes.error || 'Unable to appeal dispute.' };
    }
    return { ok: true, dispute: appRes.dispute };
  }

  const resolved = dbOperations.resolveDispute(disp.id, input.actor.id, resText, 'resolved', input.contributionOutcome);
  if (!resolved) return { ok: false, error: 'Dispute resolution failed.' };
  return { ok: true, dispute: resolved };
}

export function listBotCommunityExperts(community: Community): {
  experts: Array<{
    profile: import('@/lib/types').ExpertProfile;
    member?: User;
  }>;
} {
  const db = getDatabase();
  const profiles = dbOperations.getExpertProfiles(community.id);
  return {
    experts: profiles.map((profile) => ({
      profile,
      member: db.users.find((u) => u.id === profile.memberId)
    }))
  };
}

export async function upsertBotExpertProfile(input: {
  community: Community;
  actor: User;
  declaredSkills: string[];
  experienceBio: string;
  availableSlots: string[];
  availableHoursPerWeek?: number;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; profile: import('@/lib/types').ExpertProfile } | { ok: false; error: string }> {
  const db = getDatabase();
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;

  const cleanSkills = (input.declaredSkills || []).map((s) => s.trim()).filter(Boolean).slice(0, 10);
  const cleanSlots = (input.availableSlots || []).map((s) => s.trim()).filter(Boolean).slice(0, 12);
  const cleanBio = String(input.experienceBio || '').trim();
  if (cleanSkills.length === 0 || cleanSlots.length === 0 || cleanBio.length < 6) {
    return {
      ok: false,
      error: 'Please provide skills, experience bio (>= 6 chars), and at least one open time slot.'
    };
  }

  const mam = await trackMonthlyActiveMemberForCommunity({
    communityId: input.community.id,
    scopeKey: input.scopeKey,
    userId: input.actor.id,
    platform: input.platform || 'web',
    externalUserId: input.externalUserId,
    explicitEnv: input.explicitEnv
  });
  if (!mam.allowed) {
    return {
      ok: false,
      error:
        mam.memberMessage ||
        'This community has temporarily reached its active participant capacity for this month. Please contact a community admin or organizer for assistance.'
    };
  }

  const hours = Math.max(1, Math.min(40, Math.round(Number(input.availableHoursPerWeek) || 3)));
  const profile = dbOperations.upsertExpertProfile({
    communityId: input.community.id,
    memberId: input.actor.id,
    declaredSkills: cleanSkills,
    experienceBio: cleanBio.slice(0, 800),
    availableSlots: cleanSlots,
    availableHoursPerWeek: hours
  });
  return { ok: true, profile };
}

export async function bookBotExpertAppointment(input: {
  community: Community;
  actor: User;
  expertProfileIdOrMember: string;
  requestedSlot: string;
  topic: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; appointment: import('@/lib/types').Appointment; expertName: string } | { ok: false; error: string }> {
  const db = getDatabase();
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;

  const key = String(input.expertProfileIdOrMember || '').trim();
  const slot = String(input.requestedSlot || '').trim();
  const topic = String(input.topic || '').trim();
  if (!key || !slot || !topic) {
    return { ok: false, error: 'Expert selection, slot, and topic are required.' };
  }

  const profiles = dbOperations.getExpertProfiles(input.community.id);
  let expert = profiles.find((e) => e.id === key || e.memberId === key);
  if (!expert && /^\d+$/.test(key)) {
    const idx = Number(key) - 1;
    if (idx >= 0 && idx < profiles.length) expert = profiles[idx];
  }
  if (!expert) {
    const matchedUser = resolveCommunityUserByHandleOrId(db, input.community, key);
    if (matchedUser) {
      expert = profiles.find((e) => e.memberId === matchedUser.id);
    }
  }
  if (!expert) {
    return { ok: false, error: 'Expert profile not found in this community.' };
  }
  if (expert.memberId === input.actor.id) {
    return { ok: false, error: 'You cannot book an office-hours appointment with yourself.' };
  }

  const normalizedSlots = (expert.availableSlots || []).map((s) => s.trim()).filter(Boolean);
  let matchedSlot = slot.slice(0, 120);
  if (normalizedSlots.length > 0) {
    const found = normalizedSlots.find((s) => s.toLowerCase() === slot.toLowerCase());
    if (!found) {
      return {
        ok: false,
        error: `Please select one of the expert's available slots: ${normalizedSlots.join(', ')}`
      };
    }
    matchedSlot = found;
  }

  const conflict = (db.appointments || []).some(
    (a) =>
      a.communityId === input.community.id &&
      a.expertProfileId === expert!.id &&
      a.requestedSlot.trim().toLowerCase() === matchedSlot.toLowerCase() &&
      (a.status === 'requested' || a.status === 'confirmed')
  );
  if (conflict) {
    return { ok: false, error: 'That office-hours slot is already booked or pending confirmation. Please choose another slot.' };
  }

  const mam = await trackMonthlyActiveMemberForCommunity({
    communityId: input.community.id,
    scopeKey: input.scopeKey,
    userId: input.actor.id,
    platform: input.platform || 'web',
    externalUserId: input.externalUserId,
    explicitEnv: input.explicitEnv
  });
  if (!mam.allowed) {
    return {
      ok: false,
      error:
        mam.memberMessage ||
        'This community has temporarily reached its active participant capacity for this month. Please contact a community admin or organizer for assistance.'
    };
  }

  const expertUser = db.users.find((u) => u.id === expert!.memberId);
  const appointment = dbOperations.bookAppointment({
    communityId: input.community.id,
    expertProfileId: expert.id,
    requestedSlot: matchedSlot,
    topic: topic.slice(0, 240),
    memberId: input.actor.id
  });

  if (expertUser && expertUser.id !== input.actor.id) {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    if (expertUser.identities?.telegramId) {
      await sendTelegramDirectMessage(
        expertUser.identities.telegramId,
        `👨‍🏫 <b>New 1:1 Expert Booking</b>\n<b>Community:</b> ${esc(input.community.name)}\n<b>Member:</b> ${esc(input.actor.name)}\n<b>Slot:</b> ${esc(appointment.requestedSlot)}\n<b>Topic:</b> ${esc(appointment.topic)}`,
        [[{ text: '👨‍🏫 View Experts', callback_data: `menu_experts:${input.community.id}` }]],
        input.explicitEnv
      ).catch(() => {});
    }
    if (expertUser.identities?.discordId) {
      await sendDiscordDirectMessage(
        expertUser.identities.discordId,
        {
          embeds: [
            {
              title: '👨‍🏫 New 1:1 Office Hours Booking',
              description: `**Community:** ${input.community.name}\n**Member:** ${input.actor.name}\n**Slot:** ${appointment.requestedSlot}\n**Topic:** ${appointment.topic}`,
              color: 0x10b981
            }
          ]
        },
        input.explicitEnv
      ).catch(() => {});
    }
  }

  return { ok: true, appointment, expertName: expertUser?.name || expert.memberId };
}

export async function moderateBotMember(input: {
  community: Community;
  actor: User;
  targetIdentifier: string;
  action: 'warn' | 'suspend' | 'reinstate';
  reason: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; target: User; actionRecord: ModerationAction } | { ok: false; error: string }> {
  const db = getDatabase();
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;
  if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(access.role)) {
    return { ok: false, error: 'Only community owners, admins, or moderators can run Shield moderation actions.' };
  }

  const target = resolveCommunityUserByHandleOrId(db, input.community, input.targetIdentifier);
  if (!target) {
    return { ok: false, error: `Member "${input.targetIdentifier}" was not found in this community.` };
  }
  const targetMem = db.memberships.find((m) => m.communityId === input.community.id && m.userId === target.id);
  if (target.id !== input.community.ownerId && !targetMem) {
    return { ok: false, error: 'User is not a member of this community.' };
  }
  if (target.id === input.community.ownerId) {
    return { ok: false, error: 'Cannot run moderation action against the community owner.' };
  }
  if (access.role === 'moderator' && targetMem && ['admin', 'community_owner'].includes(targetMem.role)) {
    return { ok: false, error: 'Moderators cannot run moderation actions against admins or owners.' };
  }
  if (target.id === input.actor.id && input.action !== 'reinstate') {
    return { ok: false, error: 'You cannot warn or suspend your own account.' };
  }

  const cleanReason = input.reason.trim() || `Shield ${input.action} by ${input.actor.name}`;
  const res = dbOperations.moderateMember({
    communityId: input.community.id,
    targetUserId: target.id,
    actorId: input.actor.id,
    action: input.action,
    reason: cleanReason.slice(0, 500)
  });

  if (input.community.discordConfig?.autoRoleSync !== false && (input.action === 'suspend' || input.action === 'reinstate')) {
    await syncDiscordMemberRoles({ community: input.community, user: target, explicitEnv: input.explicitEnv }).catch(() => {});
  }

  return { ok: true, target, actionRecord: res.actionRecord };
}

export async function publishBotKnowledgeArticle(input: {
  community: Community;
  actor: User;
  title: string;
  content: string;
  category?: string;
  sourceUrl?: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; article: KnowledgeArticle; sourceCard?: TrustedSourceCard } | { ok: false; error: string }> {
  const title = input.title.trim();
  const content = input.content.trim();
  if (title.length < 3 || content.length < 8) {
    return { ok: false, error: 'Article title (>= 3 chars) and content (>= 8 chars) are required.' };
  }
  let safeSourceUrl: string | undefined;
  if (input.sourceUrl && input.sourceUrl.trim()) {
    const check = validateEvidenceUrl(input.sourceUrl);
    if (!check.valid || !check.normalized) {
      return { ok: false, error: check.error || 'Invalid source https:// URL.' };
    }
    safeSourceUrl = check.normalized;
  }
  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const article = dbOperations.publishKnowledge({
    communityId: input.community.id,
    title: title.slice(0, 140),
    content: content.slice(0, 3000),
    category: (input.category || 'Operations').trim().slice(0, 48),
    authorId: input.actor.id,
    reviewDueIntervalDays: 60,
    sources: safeSourceUrl ? [{ title: title.slice(0, 80), url: safeSourceUrl, context: 'Submitted via Bot' }] : []
  });

  let sourceCard: TrustedSourceCard | undefined;
  if (safeSourceUrl) {
    const db = getDatabase();
    sourceCard = {
      id: `src_${Date.now()}`,
      communityId: input.community.id,
      factualClaim: title.slice(0, 160),
      primarySource: safeSourceUrl,
      sourceContext: content.slice(0, 260),
      reviewerId: input.actor.id,
      reviewedDate: new Date().toISOString().split('T')[0],
      isCurrent: true
    };
    db.sourceCards.unshift(sourceCard);
    saveDatabase(db);
  }

  return { ok: true, article, sourceCard };
}

export function searchBotKnowledge(community: Community, query?: string): {
  articles: KnowledgeArticle[];
  sourceCards: TrustedSourceCard[];
} {
  const db = getDatabase();
  const q = (query || '').trim().toLowerCase();
  const articles = (db.knowledge || [])
    .filter((k) => k.communityId === community.id && k.status !== 'superseded')
    .filter((k) => !q || `${k.title} ${k.titleAr || ''} ${k.content} ${k.category}`.toLowerCase().includes(q));
  const sourceCards = (db.sourceCards || [])
    .filter((s) => s.communityId === community.id && s.isCurrent)
    .filter((s) => !q || `${s.factualClaim} ${s.sourceContext} ${s.primarySource}`.toLowerCase().includes(q));
  return { articles, sourceCards };
}

export async function createBotEvent(input: {
  community: Community;
  actor: User;
  title: string;
  date: string;
  location: string;
  description?: string;
  platform?: 'telegram' | 'discord';
  externalUserId?: string;
  scopeKey?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{ ok: true; event: CommunityEvent } | { ok: false; error: string }> {
  const db = getDatabase();
  const access = resolveCommunityAccessForBot(db, input.actor, input.community);
  if (!access.ok) return access;
  if (!['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(access.role)) {
    return { ok: false, error: 'Only community owners, admins, or event organizers can schedule events.' };
  }
  const title = input.title.trim();
  if (title.length < 3) {
    return { ok: false, error: 'Event title must be at least 3 characters.' };
  }
  const dateRaw = input.date.trim() || new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 16);
  const location = input.location.trim() || 'Community Hub';

  const mamCheck = await checkAndRecordBotMamActivity({
    community: input.community,
    actor: input.actor,
    platform: input.platform || (input.actor.identities?.telegramId ? 'telegram' : 'discord'),
    externalUserId: input.externalUserId,
    scopeKey: input.scopeKey,
    explicitEnv: input.explicitEnv
  });
  if (!mamCheck.ok) return mamCheck;

  const event = dbOperations.createEvent({
    communityId: input.community.id,
    title: title.slice(0, 140),
    description: (input.description || `${title} — scheduled via Bot`).trim().slice(0, 1500),
    date: dateRaw,
    location: location.slice(0, 120),
    creatorId: input.actor.id
  });

  await broadcastCommunityAlert({
    community: input.community,
    category: 'event',
    title: `📅 New Community Event: ${event.title}`,
    body: `When: ${String(event.date).slice(0, 16).replace('T', ' ')} | Where: ${event.location}\n${String(event.description || '').slice(0, 220)}`,
    callbackDataTelegram: `rsvp_evt:${event.id}`,
    discordCustomId: `rsvp_event:${event.id}`,
    discordButtonLabel: 'RSVP',
    explicitEnv: input.explicitEnv
  }).catch(() => {});

  return { ok: true, event };
}

export function computeBotReadinessChecklist(
  community: Community,
  platform: 'discord' | 'telegram',
  explicitEnv?: CloudflareEnv
): BotReadinessChecklist {
  const env = getRuntimeEnv(explicitEnv);
  if (platform === 'telegram') {
    const cfg = community.telegramConfig || ({} as Community['telegramConfig']);
    const creds = Boolean((env.TELEGRAM_BOT_TOKEN || '').trim() && (env.TELEGRAM_WEBHOOK_SECRET || '').trim());
    const botInGroup = Boolean(cfg.botMembership && cfg.groupId);
    const permissionsValid = Boolean(botInGroup && cfg.botIsAdmin);
    const webhookActive = Boolean(cfg.webhookActive);
    const mappingValid = Boolean(cfg.connected && cfg.groupId);
    const e2eTested = Boolean(cfg.readiness?.e2eTested || cfg.lastE2eTestedAt);
    return {
      credentialsValid: cfg.readiness?.credentialsValid ?? creds,
      botInGroup,
      permissionsValid,
      webhookActive,
      mappingValid,
      e2eTested,
      lastE2eTestedAt: cfg.lastE2eTestedAt || cfg.readiness?.lastE2eTestedAt
    };
  }

  const cfg = community.discordConfig || ({} as Community['discordConfig']);
  const creds = Boolean((env.DISCORD_BOT_TOKEN || '').trim() && (env.DISCORD_PUBLIC_KEY || '').trim());
  const botInGroup = Boolean(cfg.botPresence && cfg.serverId);
  const permissionsValid = Boolean(botInGroup && (cfg.missingPermissions || []).length === 0);
  const webhookActive = Boolean(creds && (cfg.slashCommandsRegistered || 0) > 0);
  const mappingValid = Boolean(cfg.connected && cfg.serverId && cfg.channelId);
  const e2eTested = Boolean(cfg.readiness?.e2eTested || cfg.lastE2eTestedAt);
  return {
    credentialsValid: cfg.readiness?.credentialsValid ?? creds,
    botInGroup,
    permissionsValid,
    webhookActive: cfg.readiness?.webhookActive ?? webhookActive,
    mappingValid,
    e2eTested,
    lastE2eTestedAt: cfg.lastE2eTestedAt || cfg.readiness?.lastE2eTestedAt
  };
}

export async function sendOwnerBotTestMessage(
  communityId: string,
  platform: 'discord' | 'telegram',
  actorId: string,
  explicitEnv?: CloudflareEnv
): Promise<{ ok: boolean; message: string; error?: string }> {
  const env = getRuntimeEnv(explicitEnv);
  const db = getDatabase();
  const community = db.communities.find((c) => c.id === communityId);
  if (!community) {
    return { ok: false, message: 'Community not found.', error: 'Community not found.' };
  }

  const actor = db.users.find((u) => u.id === actorId);
  const nowIso = new Date().toISOString();

  if (platform === 'telegram') {
    const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
    const groupId = community.telegramConfig?.groupId;
    if (!botToken) {
      return { ok: false, message: 'TELEGRAM_BOT_TOKEN is not configured.', error: 'Missing TELEGRAM_BOT_TOKEN' };
    }
    if (!groupId || !community.telegramConfig?.connected) {
      return { ok: false, message: 'No Telegram group is linked to this community yet.', error: 'Telegram group not linked' };
    }
    const appUrl = (env.APP_URL || '').replace(/\/$/, '');
    const hubSlug = getCommunityHubSlug(community);
    const tgRes = await callTelegramBotApi(
      botToken,
      'sendMessage',
      {
        chat_id: groupId,
        text:
          `✅ <b>Community OS Connection Test</b>\n\n` +
          `Community: <b>${community.name}</b>\n` +
          `Triggered by: ${actor?.name || actorId}\n` +
          `Bot interactive commands and callbacks are ready in this group.`,
        parse_mode: 'HTML',
        ...(appUrl
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: 'Open Community Hub', url: `${appUrl}/l/${hubSlug}` }]]
              }
            }
          : {})
      },
      env
    );

    dbOperations.addBotInteractionLog({
      platform: 'telegram',
      communityId: community.id,
      userId: actorId,
      chatId: groupId,
      interactionType: 'test_message',
      actionName: 'owner_test_message',
      status: tgRes.ok ? 'ok' : 'error',
      errorMessage: tgRes.ok ? undefined : tgRes.description
    });

    if (!tgRes.ok) {
      await persistDatabaseNow(env);
      return {
        ok: false,
        message: `Telegram test delivery failed: ${tgRes.description || 'Unknown API error'}`,
        error: tgRes.description || 'Telegram API error'
      };
    }

    dbOperations.updateCommunityBotSettings(community.id, 'telegram', {
      lastE2eTestedAt: nowIso,
      readiness: {
        credentialsValid: true,
        botInGroup: true,
        permissionsValid: Boolean(community.telegramConfig?.botIsAdmin),
        webhookActive: Boolean(community.telegramConfig?.webhookActive),
        mappingValid: true,
        e2eTested: true,
        lastE2eTestedAt: nowIso
      }
    });
    const sync = await persistDatabaseNow(env);
    if (!sync.ok) {
      return { ok: false, message: 'Message delivered, but failed to persist test status.', error: sync.error };
    }
    return { ok: true, message: `Test message sent to Telegram group "${community.telegramConfig.groupTitle || groupId}".` };
  }

  // Discord
  const botToken = (env.DISCORD_BOT_TOKEN || '').trim();
  const channelId = community.discordConfig?.channelId;
  if (!botToken) {
    return { ok: false, message: 'DISCORD_BOT_TOKEN is not configured.', error: 'Missing DISCORD_BOT_TOKEN' };
  }
  if (!community.discordConfig?.connected || !community.discordConfig?.serverId) {
    return { ok: false, message: 'No Discord server is linked to this community yet.', error: 'Discord server not linked' };
  }
  if (!channelId) {
    return { ok: false, message: 'Select a target Discord text channel first before sending a test message.', error: 'Missing channelId' };
  }

  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  const hubSlug = getCommunityHubSlug(community);
  const dcRes = await sendDiscordChannelMessage(
    channelId,
    {
      embeds: [
        {
          title: '✅ Community OS Connection Test',
          description: `Live delivery verified for **${community.name}**.\nTriggered by: ${actor?.name || actorId}`,
          color: 0x10b981,
          footer: { text: 'Community OS • Verified Bot Bridge' },
          timestamp: nowIso
        }
      ],
      ...(appUrl
        ? {
            components: [
              {
                type: 1,
                components: [{ type: 2, style: 5, label: 'Open Community Hub', url: `${appUrl}/l/${hubSlug}` }]
              }
            ]
          }
        : {})
    },
    env
  );

  dbOperations.addBotInteractionLog({
    platform: 'discord',
    communityId: community.id,
    userId: actorId,
    chatId: channelId,
    interactionType: 'test_message',
    actionName: 'owner_test_message',
    status: dcRes.ok ? 'ok' : 'error',
    errorMessage: dcRes.ok ? undefined : dcRes.error
  });

  if (!dcRes.ok) {
    await persistDatabaseNow(env);
    return {
      ok: false,
      message: `Discord test delivery failed: ${dcRes.error || 'Unknown error'}`,
      error: dcRes.error
    };
  }

  dbOperations.updateCommunityBotSettings(community.id, 'discord', {
    lastE2eTestedAt: nowIso,
    readiness: {
      credentialsValid: true,
      botInGroup: true,
      permissionsValid: (community.discordConfig?.missingPermissions || []).length === 0,
      webhookActive: (community.discordConfig?.slashCommandsRegistered || 0) > 0,
      mappingValid: true,
      e2eTested: true,
      lastE2eTestedAt: nowIso
    }
  });
  const sync = await persistDatabaseNow(env);
  if (!sync.ok) {
    return { ok: false, message: 'Discord message delivered, but failed to persist test status.', error: sync.error };
  }
  return {
    ok: true,
    message: `Test message sent to Discord channel #${community.discordConfig.channelName || channelId}.`
  };
}
