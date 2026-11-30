// Community OS — Shared Authoritative Bot Domain, Isolation, Broadcast & Readiness Service
// Single source of truth used by Telegram Webhook Processor, Discord Interactions Handler, and Owner Diagnostics.

import { CloudflareEnv, getRuntimeEnv } from '../env';
import {
  DatabaseSchema,
  dbOperations,
  getCommunityHubSlug,
  getDatabase,
  isMembershipActive,
  persistDatabaseNow
} from '../db/store';
import { claimTaskAtomicInSupabase, isSupabaseConfigured } from '../db/supabase';
import {
  BotReadinessChecklist,
  Community,
  CommunityEvent,
  CommunityMembership,
  Contribution,
  NeedSignalRequest,
  Offer,
  PlanTask,
  User,
  UserRole
} from '../types';
import { validateEvidenceUrl } from './validation';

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
): Promise<{ ok: boolean; error?: string }> {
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
  return { ok: Boolean(res.ok), error: res.description };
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
        'Content-Type': 'application/json'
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
  const appUrl = (env.APP_URL || 'https://community-outcome.ghazghazibahaeddin.workers.dev').replace(/\/$/, '');
  const hubSlug = getCommunityHubSlug(input.community);
  const fullUrl = `${appUrl}${input.webPath || `/l/${hubSlug}`}`;

  let discordSent = false;
  let telegramSent = false;

  const shouldBroadcastDiscord = (() => {
    const cfg = input.community.discordConfig;
    if (!cfg?.connected || !cfg.channelId) return false;
    const s = cfg.serviceSettings;
    if (input.category === 'request' && s?.autoBroadcastRequests === false) return false;
    if (input.category === 'task' && s?.autoBroadcastTasks === false) return false;
    if (input.category === 'contribution' && s?.autoBroadcastContributions === false) return false;
    return true;
  })();

  if (shouldBroadcastDiscord && input.community.discordConfig.channelId) {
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
    buttons.push({
      type: 2,
      style: 5,
      label: 'Open Community OS',
      url: fullUrl
    });
    components.push({ type: 1, components: buttons });

    const res = await sendDiscordChannelMessage(
      input.community.discordConfig.channelId,
      {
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
      env
    );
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
    keyboardRow.push({ text: 'Open Web Hub', url: fullUrl });

    const esc = (s: string) =>
      String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const tgRes = await callTelegramBotApi(tgToken, 'sendMessage', {
      chat_id: input.community.telegramConfig.groupId,
      text: `📢 <b>${esc(input.title)}</b>\n\n${esc(input.body)}\n\n<i>Community: ${esc(input.community.name)}</i>`,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: { inline_keyboard: [keyboardRow] }
    });
    telegramSent = Boolean(tgRes.ok);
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

export function submitBotOfferForRequest(input: {
  community: Community;
  actor: User;
  requestId: string;
  proposal: string;
  skills?: string[];
}): { ok: true; offer: Offer; request: NeedSignalRequest } | { ok: false; error: string } {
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
    db.notifications.unshift({
      id: `ntf_boff_${Date.now()}`,
      userId: request.creatorId,
      communityId: input.community.id,
      title: `New Offer on "${request.title}"`,
      message: `${input.actor.name} offered to help: "${offer.proposedHelp.slice(0, 120)}"`,
      linkUrl: '/?tab=requests',
      type: 'offer',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });
  }

  return { ok: true, offer, request };
}

export function decideBotOffer(input: {
  community: Community;
  actor: User;
  offerId: string;
  decision: 'accept' | 'decline';
  reason?: string;
}): { ok: true; message: string; taskId?: string } | { ok: false; error: string } {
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

  if (input.decision === 'accept') {
    const res = dbOperations.acceptOffer(offer.id);
    if (!res) return { ok: false, error: 'Offer could not be located.' };
    if ('error' in res) return { ok: false, error: res.error || 'Offer conflict.' };
    const createdTask = (res as any).task as PlanTask | undefined;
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
  return { ok: true, message: 'Offer declined and contributor notified.' };
}

export async function claimBotTask(input: {
  community: Community;
  actor: User;
  taskId: string;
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
  if (task.status === 'completed') {
    return { ok: false, error: 'This task is already completed.' };
  }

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
  return { ok: true, task: result };
}

export function volunteerBotTask(input: {
  community: Community;
  actor: User;
  taskId: string;
}): { ok: true; task: PlanTask; claimedNow: boolean } | { ok: false; error: string } {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === input.taskId);
  if (!task || task.communityId !== input.community.id) {
    return { ok: false, error: 'Task not found in this community.' };
  }
  if (task.status === 'completed') {
    return { ok: false, error: 'This task is already completed.' };
  }

  const existingIntent = db.intents.find(
    (i) => i.targetId === task.id && i.memberId === input.actor.id && i.intentType === 'volunteer' && i.status !== 'withdrawn'
  );
  if (existingIntent || task.assigneeId === input.actor.id) {
    return { ok: false, error: 'You are already registered or volunteering for this task.' };
  }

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

export function submitBotTaskEvidence(input: {
  community: Community;
  actor: User;
  taskId: string;
  evidenceUrl: string;
  summary: string;
}): { ok: true; contribution: Contribution; task: PlanTask; updated: boolean } | { ok: false; error: string } {
  const db = getDatabase();
  const task = db.tasks.find((t) => t.id === input.taskId);
  if (!task || task.communityId !== input.community.id) {
    return { ok: false, error: 'Task not found in this community.' };
  }
  const urlCheck = validateEvidenceUrl(input.evidenceUrl);
  if (!urlCheck.valid || !urlCheck.normalized) {
    return { ok: false, error: urlCheck.error || 'Please provide a valid http:// or https:// evidence URL.' };
  }

  const res = dbOperations.attachOrUpdateTaskEvidence(
    task.id,
    urlCheck.normalized,
    input.summary.trim() || `Deliverable proof submitted by ${input.actor.name}`,
    input.actor.id
  );
  if (!res) return { ok: false, error: 'Unable to submit evidence for this task.' };
  if ('error' in res) return { ok: false, error: res.error };
  return { ok: true, task: res.task, contribution: res.contribution, updated: res.updated };
}

export async function submitBotContribution(input: {
  community: Community;
  actor: User;
  title: string;
  description: string;
  evidenceUrl: string;
  relatedTaskId?: string;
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
    const evidenceRes = submitBotTaskEvidence({
      community: input.community,
      actor: input.actor,
      taskId: task.id,
      evidenceUrl: urlCheck.normalized,
      summary: input.description || input.title
    });
    if (!evidenceRes.ok) return evidenceRes;
    return { ok: true, contribution: evidenceRes.contribution };
  }

  const cleanTitle = input.title.trim();
  if (cleanTitle.length < 4) {
    return { ok: false, error: 'Contribution title must be at least 4 characters.' };
  }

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

  db.notifications.unshift({
    id: `ntf_brev_${Date.now()}`,
    userId: contribution.memberId,
    communityId: input.community.id,
    title: `Contribution ${label}: ${contribution.title}`,
    message: `Reviewer ${input.actor.name}: ${finalReason}`,
    linkUrl: '/?tab=trust',
    type: 'review',
    read: false,
    channelAttempts: { inApp: true, discord: false, telegram: false },
    createdAt: new Date().toISOString()
  });

  if (contributor?.identities?.telegramId) {
    await sendTelegramDirectMessage(
      contributor.identities.telegramId,
      `📣 <b>Contribution ${label}</b>\n\n<b>${contribution.title}</b>\nCommunity: ${input.community.name}\nReviewer: ${input.actor.name}\nNote: ${finalReason}`,
      undefined,
      input.explicitEnv
    ).catch(() => {});
  }

  return { ok: true, contribution: result as Contribution };
}

export function toggleBotEventRsvp(input: {
  community: Community;
  actor: User;
  eventId: string;
}): { ok: true; event: CommunityEvent; attending: boolean } | { ok: false; error: string } {
  const db = getDatabase();
  const evt = db.events.find((e) => e.id === input.eventId);
  if (!evt || evt.communityId !== input.community.id) {
    return { ok: false, error: 'Event not found in this community.' };
  }
  const updated = dbOperations.rsvpEvent(evt.id, input.actor.id);
  if (!updated) return { ok: false, error: 'Event not found.' };
  const attending = updated.rsvps.some((r) => r.userId === input.actor.id);
  return { ok: true, event: updated, attending };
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
    const appUrl = (env.APP_URL || 'https://community-outcome.ghazghazibahaeddin.workers.dev').replace(/\/$/, '');
    const hubSlug = getCommunityHubSlug(community);
    const tgRes = await callTelegramBotApi(botToken, 'sendMessage', {
      chat_id: groupId,
      text:
        `✅ <b>Community OS Connection Test</b>\n\n` +
        `Community: <b>${community.name}</b>\n` +
        `Triggered by: ${actor?.name || actorId}\n` +
        `Bot interactive commands and callbacks are ready in this group.`,
      parse_mode: 'HTML',
      reply_markup: {
        inline_keyboard: [[{ text: 'Open Community Hub', url: `${appUrl}/l/${hubSlug}` }]]
      }
    });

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

  const appUrl = (env.APP_URL || 'https://community-outcome.ghazghazibahaeddin.workers.dev').replace(/\/$/, '');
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
      components: [
        {
          type: 1,
          components: [{ type: 2, style: 5, label: 'Open Community Hub', url: `${appUrl}/l/${hubSlug}` }]
        }
      ]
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
