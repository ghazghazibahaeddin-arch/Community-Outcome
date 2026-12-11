// Community OS — Workspace-Scoped Plan Entitlements, Whop SDK Pricing & Atomic MAM Ledger Service
import crypto from 'crypto';
import { WhopClient } from '@whop/sdk';
import {
  BillingWorkspace,
  Community,
  CommunitySubscription,
  MonthlyActiveMemberEntry,
  PaymentProvider,
  PlanEntitlements,
  PlanTier,
  PriceSource,
  ReferralRecord,
  SubscriptionStatus,
  WorkspaceSummary
} from '@/lib/types';
import { getDatabase, normalizeExternalUserId, saveDatabase } from '@/lib/db/store';
import { isSupabaseConfigured, recordMonthlyActiveMemberInSupabase } from '@/lib/db/supabase';
import { CloudflareEnv, getRuntimeEnv } from '@/lib/env';
import {
  getWhopApiKey,
  getWhopCheckoutUrl,
  getWhopProPlanId,
  MAX_COMMUNITIES_FREE,
  MAX_COMMUNITIES_PRO,
  PLAN_DEFINITIONS,
  PRO_PLAN_PRICE_USD,
  WHOP_PRO_CHECKOUT_URL,
  WHOP_PRO_PRODUCT_URL
} from '@/lib/plans';

export {
  WHOP_PRO_CHECKOUT_URL,
  PRO_PLAN_PRICE_USD,
  PLAN_DEFINITIONS,
  MAX_COMMUNITIES_FREE,
  MAX_COMMUNITIES_PRO
};

export const MEMBER_CAPACITY_MESSAGE =
  'This community has reached its current monthly capacity. Please contact a community admin.';

export interface LivePlanPricing {
  planId: string;
  priceMonthlyUsd: number;
  currency: string;
  formattedPrice: string;
  priceSource: PriceSource;
  checkoutUrl: string;
  productUrl: string;
  fetchedAt?: string;
}

const pricingCache = new Map<string, { value: LivePlanPricing; expiresAt: number }>();

export function getCurrentMonthKey(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Fetch live plan pricing from Whop via @whop/sdk when WHOP_COMPANY_API_KEY / WHOP_API_KEY is configured.
 * Explicitly labels unverified fallback when credentials are missing or unreachable.
 */
export async function getWhopPlanPricing(explicitEnv?: CloudflareEnv): Promise<LivePlanPricing> {
  const env = getRuntimeEnv(explicitEnv);
  const planId = getWhopProPlanId(env);
  const fallbackCheckoutUrl = getWhopCheckoutUrl(env);
  const apiKey = getWhopApiKey(env);

  const cached = pricingCache.get(`${planId}:${Boolean(apiKey)}`);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const fallbackResult: LivePlanPricing = {
    planId,
    priceMonthlyUsd: PRO_PLAN_PRICE_USD,
    currency: 'USD',
    formattedPrice: `$${PRO_PLAN_PRICE_USD}/mo`,
    priceSource: 'fallback_unverified',
    checkoutUrl: fallbackCheckoutUrl,
    productUrl: WHOP_PRO_PRODUCT_URL
  };

  if (!apiKey) {
    return fallbackResult;
  }

  try {
    const client = new WhopClient({ token: apiKey });
    const plan = await client.plans.retrieve({ id: planId });
    const rawRenewal = Number((plan as any)?.renewal_price ?? (plan as any)?.initial_price);
    const priceUsd = Number.isFinite(rawRenewal) && rawRenewal > 0 ? rawRenewal : PRO_PLAN_PRICE_USD;
    const currency = String((plan as any)?.currency || 'usd').toUpperCase();
    const liveResult: LivePlanPricing = {
      planId: String((plan as any)?.id || planId),
      priceMonthlyUsd: priceUsd,
      currency,
      formattedPrice: String((plan as any)?.formatted_price || `$${priceUsd}/mo`),
      priceSource: 'whop_live',
      checkoutUrl: String((plan as any)?.purchase_url || fallbackCheckoutUrl),
      productUrl: WHOP_PRO_PRODUCT_URL,
      fetchedAt: new Date().toISOString()
    };
    pricingCache.set(`${planId}:true`, { value: liveResult, expiresAt: Date.now() + 10 * 60 * 1000 });
    return liveResult;
  } catch {
    return fallbackResult;
  }
}

export function isWorkspaceProEffective(ws: BillingWorkspace | undefined | null): boolean {
  if (!ws || ws.tier !== 'pro') return false;
  const statusValid =
    ws.status === 'active' ||
    (ws.status === 'canceled' && Boolean(ws.cancelAtPeriodEnd));
  if (!statusValid) return false;
  if (ws.currentPeriodEnd && new Date() > new Date(ws.currentPeriodEnd)) {
    return false;
  }
  return true;
}

export function resolveOwnerUserIdForCommunity(communityId: string): string | null {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  return comm?.ownerId || null;
}

export function getOwnerBillingWorkspace(ownerUserId: string): BillingWorkspace {
  const db = getDatabase();
  if (!db.billingWorkspaces) db.billingWorkspaces = [];
  let ws = db.billingWorkspaces.find((w) => w.ownerUserId === ownerUserId);
  const nowIso = new Date().toISOString();

  if (!ws) {
    const ownedComms = (db.communities || []).filter((c) => c.ownerId === ownerUserId);
    const ownedCommIds = new Set(ownedComms.map((c) => c.id));
    const existingProSub = (db.subscriptions || []).find(
      (s) =>
        ownedCommIds.has(s.communityId) &&
        s.tier === 'pro' &&
        (s.status === 'active' || s.status === 'past_due' || (s.status === 'canceled' && s.cancelAtPeriodEnd))
    );
    ws = {
      id: `ws_${ownerUserId}`,
      ownerUserId,
      tier: existingProSub?.tier || 'free',
      status: existingProSub?.status || 'active',
      provider: existingProSub?.provider || 'manual',
      providerCustomerId: existingProSub?.providerCustomerId,
      providerSubscriptionId: existingProSub?.providerSubscriptionId,
      providerPlanId: existingProSub?.providerPlanId,
      amountUsd: existingProSub?.amountUsd ?? 0,
      currency: existingProSub?.currency || 'USD',
      billingInterval: 'month',
      currentPeriodStart: existingProSub?.currentPeriodStart || nowIso,
      currentPeriodEnd: existingProSub?.currentPeriodEnd || new Date(Date.now() + 365 * 86400000).toISOString(),
      cancelAtPeriodEnd: existingProSub?.cancelAtPeriodEnd ?? false,
      canceledAt: existingProSub?.canceledAt,
      lastPaymentEventId: existingProSub?.lastPaymentEventId,
      lastPaymentAt: existingProSub?.lastPaymentAt,
      communityMode: ownedComms.length > 1 ? 'separate' : 'unified',
      activeTelegramGroupIds: [],
      activeDiscordServerIds: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.billingWorkspaces.push(ws);
    saveDatabase(db);
    return ws;
  }

  // Graceful expiration when paid-through period or active period ends
  if (ws.tier === 'pro' && ws.currentPeriodEnd && new Date() > new Date(ws.currentPeriodEnd)) {
    if (ws.status === 'active' || (ws.status === 'canceled' && ws.cancelAtPeriodEnd)) {
      ws.tier = 'free';
      ws.status = ws.cancelAtPeriodEnd ? 'canceled' : 'expired';
      ws.cancelAtPeriodEnd = false;
      ws.amountUsd = 0;
      ws.updatedAt = nowIso;
      syncOwnerCommunitySubscriptions(ws);
      saveDatabase(db);
    }
  }

  return ws;
}

function syncOwnerCommunitySubscriptions(ws: BillingWorkspace): void {
  const db = getDatabase();
  if (!db.subscriptions) db.subscriptions = [];
  const ownedComms = (db.communities || []).filter((c) => c.ownerId === ws.ownerUserId);
  const nowIso = new Date().toISOString();

  for (const comm of ownedComms) {
    let sub = db.subscriptions.find((s) => s.communityId === comm.id);
    if (!sub) {
      sub = {
        id: `sub_ws_${comm.id}`,
        communityId: comm.id,
        tier: ws.tier,
        status: ws.status,
        provider: ws.provider,
        providerCustomerId: ws.providerCustomerId,
        providerSubscriptionId: ws.providerSubscriptionId,
        providerPlanId: ws.providerPlanId,
        currentPeriodStart: ws.currentPeriodStart,
        currentPeriodEnd: ws.currentPeriodEnd,
        cancelAtPeriodEnd: ws.cancelAtPeriodEnd,
        canceledAt: ws.canceledAt,
        amountUsd: ws.amountUsd,
        currency: ws.currency,
        billingInterval: 'month',
        lastPaymentEventId: ws.lastPaymentEventId,
        lastPaymentAt: ws.lastPaymentAt,
        createdAt: ws.createdAt,
        updatedAt: nowIso
      };
      db.subscriptions.push(sub);
    } else {
      sub.tier = ws.tier;
      sub.status = ws.status;
      sub.provider = ws.provider;
      sub.providerCustomerId = ws.providerCustomerId;
      sub.providerSubscriptionId = ws.providerSubscriptionId;
      sub.providerPlanId = ws.providerPlanId;
      sub.currentPeriodStart = ws.currentPeriodStart;
      sub.currentPeriodEnd = ws.currentPeriodEnd;
      sub.cancelAtPeriodEnd = ws.cancelAtPeriodEnd;
      sub.canceledAt = ws.canceledAt;
      sub.amountUsd = ws.amountUsd;
      sub.currency = ws.currency;
      sub.lastPaymentEventId = ws.lastPaymentEventId;
      sub.lastPaymentAt = ws.lastPaymentAt;
      sub.updatedAt = nowIso;
    }
  }
}

export function getWorkspaceConnectionInventory(ownerUserId: string): {
  communities: Community[];
  telegramGroups: Array<{ groupId: string; groupTitle: string; communityId: string; communityName: string }>;
  discordServers: Array<{ serverId: string; serverName: string; communityId: string; communityName: string }>;
} {
  const db = getDatabase();
  const communities = (db.communities || []).filter((c) => c.ownerId === ownerUserId);
  const tgMap = new Map<string, { groupId: string; groupTitle: string; communityId: string; communityName: string }>();
  const dcMap = new Map<string, { serverId: string; serverName: string; communityId: string; communityName: string }>();

  for (const c of communities) {
    if (c.telegramConfig?.connected && c.telegramConfig.groupId && !tgMap.has(c.telegramConfig.groupId)) {
      tgMap.set(c.telegramConfig.groupId, {
        groupId: c.telegramConfig.groupId,
        groupTitle: c.telegramConfig.groupTitle || `Telegram Group (${c.telegramConfig.groupId})`,
        communityId: c.id,
        communityName: c.name
      });
    }
    for (const g of c.connectedTelegramGroups || []) {
      if (g.groupId && g.status !== 'disconnected' && !tgMap.has(g.groupId)) {
        tgMap.set(g.groupId, {
          groupId: g.groupId,
          groupTitle: g.groupTitle || `Telegram Group (${g.groupId})`,
          communityId: c.id,
          communityName: c.name
        });
      }
    }

    if (c.discordConfig?.connected && c.discordConfig.serverId && !dcMap.has(c.discordConfig.serverId)) {
      dcMap.set(c.discordConfig.serverId, {
        serverId: c.discordConfig.serverId,
        serverName: c.discordConfig.serverName || `Discord Server (${c.discordConfig.serverId})`,
        communityId: c.id,
        communityName: c.name
      });
    }
    for (const s of c.connectedDiscordServers || []) {
      if (s.serverId && s.status !== 'disconnected' && !dcMap.has(s.serverId)) {
        dcMap.set(s.serverId, {
          serverId: s.serverId,
          serverName: s.serverName || `Discord Server (${s.serverId})`,
          communityId: c.id,
          communityName: c.name
        });
      }
    }
  }

  return {
    communities,
    telegramGroups: Array.from(tgMap.values()),
    discordServers: Array.from(dcMap.values())
  };
}

export function getWorkspaceConnectionPauseState(ownerUserId: string): {
  activeTelegramGroupIds: string[];
  pausedTelegramGroupIds: string[];
  activeDiscordServerIds: string[];
  pausedDiscordServerIds: string[];
} {
  const ws = getOwnerBillingWorkspace(ownerUserId);
  const isPro = isWorkspaceProEffective(ws);
  const maxTg = isPro ? PLAN_DEFINITIONS.pro.maxTelegramGroups : PLAN_DEFINITIONS.free.maxTelegramGroups;
  const maxDc = isPro ? PLAN_DEFINITIONS.pro.maxDiscordServers : PLAN_DEFINITIONS.free.maxDiscordServers;
  const inv = getWorkspaceConnectionInventory(ownerUserId);

  const allTgIds = inv.telegramGroups.map((g) => g.groupId);
  const selectedTg = (ws.activeTelegramGroupIds || []).filter((id) => allTgIds.includes(id));
  const activeTgPool: string[] = [...selectedTg];
  for (const id of allTgIds) {
    if (activeTgPool.length >= maxTg) break;
    if (!activeTgPool.includes(id)) activeTgPool.push(id);
  }
  const activeTgSet = new Set(activeTgPool.slice(0, maxTg));
  const pausedTelegramGroupIds = allTgIds.filter((id) => !activeTgSet.has(id));

  const allDcIds = inv.discordServers.map((s) => s.serverId);
  const selectedDc = (ws.activeDiscordServerIds || []).filter((id) => allDcIds.includes(id));
  const activeDcPool: string[] = [...selectedDc];
  for (const id of allDcIds) {
    if (activeDcPool.length >= maxDc) break;
    if (!activeDcPool.includes(id)) activeDcPool.push(id);
  }
  const activeDcSet = new Set(activeDcPool.slice(0, maxDc));
  const pausedDiscordServerIds = allDcIds.filter((id) => !activeDcSet.has(id));

  return {
    activeTelegramGroupIds: Array.from(activeTgSet),
    pausedTelegramGroupIds,
    activeDiscordServerIds: Array.from(activeDcSet),
    pausedDiscordServerIds
  };
}

export function isExternalConnectionPausedForCommunity(
  communityId: string,
  platform: 'telegram' | 'discord',
  externalId?: string | null
): boolean {
  const cleanId = String(externalId || '').trim();
  if (!cleanId) return false;
  const ownerUserId = resolveOwnerUserIdForCommunity(communityId);
  if (!ownerUserId) return false;
  const state = getWorkspaceConnectionPauseState(ownerUserId);
  return platform === 'telegram'
    ? state.pausedTelegramGroupIds.includes(cleanId)
    : state.pausedDiscordServerIds.includes(cleanId);
}

export function getWorkspaceMamCount(workspaceId: string, monthKey: string = getCurrentMonthKey()): number {
  const db = getDatabase();
  const entries = (db.monthlyActiveMembersLedger || []).filter(
    (e) => e.workspaceId === workspaceId && e.monthKey === monthKey
  );
  return entries.length;
}

export function getBillingWorkspaceSummary(ownerUserId: string): WorkspaceSummary {
  const ws = getOwnerBillingWorkspace(ownerUserId);
  const effectiveTier: PlanTier = isWorkspaceProEffective(ws) ? 'pro' : 'free';
  const plan = PLAN_DEFINITIONS[effectiveTier];
  const monthKey = getCurrentMonthKey();
  const mamUsed = getWorkspaceMamCount(ws.id, monthKey);
  const mamLimit = plan.maxMonthlyActiveMembers;
  const mamPercentage = mamLimit > 0 ? Math.min(999, Math.round((mamUsed / mamLimit) * 100)) : 0;

  const inv = getWorkspaceConnectionInventory(ownerUserId);
  const pauseState = getWorkspaceConnectionPauseState(ownerUserId);

  const overMam = effectiveTier === 'free' && mamUsed > PLAN_DEFINITIONS.free.maxMonthlyActiveMembers;
  const overTg = effectiveTier === 'free' && inv.telegramGroups.length > PLAN_DEFINITIONS.free.maxTelegramGroups;
  const overDc = effectiveTier === 'free' && inv.discordServers.length > PLAN_DEFINITIONS.free.maxDiscordServers;
  const overComm = effectiveTier === 'free' && inv.communities.length > PLAN_DEFINITIONS.free.maxCommunities;

  return {
    workspace: ws,
    effectiveTier,
    monthKey,
    mamUsed,
    mamLimit,
    mamPercentage,
    mamWarningReached: mamUsed >= Math.ceil(mamLimit * 0.8),
    mamLimitReached: mamUsed >= mamLimit,
    telegramGroupsUsed: inv.telegramGroups.length,
    telegramGroupsLimit: plan.maxTelegramGroups,
    discordServersUsed: inv.discordServers.length,
    discordServersLimit: plan.maxDiscordServers,
    communitiesUsed: inv.communities.length,
    communitiesLimit: plan.maxCommunities,
    overFreeCap: {
      mam: overMam,
      telegramGroups: overTg,
      discordServers: overDc,
      communities: overComm,
      any: overMam || overTg || overDc || overComm
    },
    pausedTelegramGroupIds: pauseState.pausedTelegramGroupIds,
    pausedDiscordServerIds: pauseState.pausedDiscordServerIds
  };
}

/**
 * Determine whether an actor/user is already counted in the workspace MAM ledger for the current month.
 */
export function isAlreadyCountedWorkspaceMemberThisMonth(params: {
  ownerUserId: string;
  userId?: string;
  platform?: 'web' | 'telegram' | 'discord';
  externalUserId?: string;
  monthKey?: string;
}): boolean {
  const db = getDatabase();
  const ws = getOwnerBillingWorkspace(params.ownerUserId);
  if (params.userId && params.userId === ws.ownerUserId) return true;
  const monthKey = params.monthKey || getCurrentMonthKey();
  const ledger = (db.monthlyActiveMembersLedger || []).filter(
    (e) => e.workspaceId === ws.id && e.monthKey === monthKey
  );
  if (params.userId) {
    const u = (db.users || []).find((usr) => usr.id === params.userId);
    const tgId = u?.identities?.telegramId ? normalizeExternalUserId('telegram', u.identities.telegramId) : undefined;
    const dcId = u?.identities?.discordId ? normalizeExternalUserId('discord', u.identities.discordId) : undefined;
    return ledger.some(
      (e) =>
        e.userId === params.userId ||
        e.identityKey === `user:${params.userId}` ||
        (tgId && e.identityKey === `tg:${tgId}`) ||
        (dcId && e.identityKey === `discord:${dcId}`)
    );
  }
  if (params.externalUserId && params.platform && params.platform !== 'web') {
    const cleanExt = normalizeExternalUserId(params.platform, params.externalUserId);
    const extKey = `${params.platform === 'telegram' ? 'tg' : 'discord'}:${cleanExt}`;
    return ledger.some((e) => e.identityKey === extKey || e.externalUserId === cleanExt);
  }
  return false;
}

function recordWarningOnce(
  ws: BillingWorkspace,
  monthKey: string,
  thresholdPct: 80 | 100,
  mamUsed: number,
  mamLimit: number,
  communityId?: string
): boolean {
  const db = getDatabase();
  if (!db.monthlyActiveWarnings) db.monthlyActiveWarnings = [];
  const exists = db.monthlyActiveWarnings.some(
    (w) => w.workspaceId === ws.id && w.monthKey === monthKey && w.thresholdPct === thresholdPct
  );
  if (exists) return false;

  const nowIso = new Date().toISOString();
  db.monthlyActiveWarnings.push({
    id: `mamw_${ws.id}_${monthKey}_${thresholdPct}`,
    workspaceId: ws.id,
    monthKey,
    thresholdPct,
    sentAt: nowIso
  });

  if (!db.notifications) db.notifications = [];
  const ownedComm =
    (communityId && db.communities.find((c) => c.id === communityId)) ||
    db.communities.find((c) => c.ownerId === ws.ownerUserId);

  db.notifications.unshift({
    id: `ntf_mam_${thresholdPct}_${Date.now()}`,
    userId: ws.ownerUserId,
    communityId: ownedComm?.id || 'all',
    title:
      thresholdPct === 100
        ? `Workspace Monthly Active Members Cap Reached (${mamUsed}/${mamLimit})`
        : `Workspace Approaching Monthly Active Members Limit (${mamUsed}/${mamLimit})`,
    message:
      thresholdPct === 100
        ? `Your workspace reached 100% of its ${mamLimit} Monthly Active Members limit for ${monthKey}. New members cannot be activated until next month or until you upgrade to Community Pro.`
        : `Your workspace has reached 80% of its ${mamLimit} Monthly Active Members limit for ${monthKey} (${mamUsed}/${mamLimit}). Upgrade to Community Pro to expand to 1,000 MAM.`,
    linkUrl: '/?tab=owner&section=pricing',
    type: 'knowledge',
    read: false,
    channelAttempts: { inApp: true, discord: false, telegram: false },
    createdAt: nowIso
  });

  saveDatabase(db);
  return true;
}

/**
 * Atomically record and enforce Monthly Active Members (MAM) for a workspace.
 * - Workspace owner is exempt
 * - Linked TG + DC accounts share canonical key `user:<userId>` (1 MAM per month, never double-counted)
 * - Never decrements on leave, unlink, or connection move
 * - Fires 80% warning once/month
 * - Rejects new MAMs at 100% with member-safe message (zero payment details exposed to members)
 */
export async function trackWorkspaceMonthlyActiveMember(params: {
  ownerUserId: string;
  communityId?: string;
  userId?: string;
  platform: 'web' | 'telegram' | 'discord';
  externalUserId?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{
  allowed: boolean;
  newlyCounted: boolean;
  alreadyCounted: boolean;
  ownerExempt?: boolean;
  currentCount: number;
  mamLimit: number;
  warning80Triggered?: boolean;
  reason?: string;
  memberMessage?: string;
  upgradeUrl?: string;
}> {
  const db = getDatabase();
  const ws = getOwnerBillingWorkspace(params.ownerUserId);
  const effectiveTier: PlanTier = isWorkspaceProEffective(ws) ? 'pro' : 'free';
  const mamLimit = PLAN_DEFINITIONS[effectiveTier].maxMonthlyActiveMembers;
  const monthKey = getCurrentMonthKey();
  const cleanExt =
    params.externalUserId && params.platform !== 'web'
      ? normalizeExternalUserId(params.platform, params.externalUserId)
      : undefined;

  // 1. Owner is ALWAYS exempt
  if (params.userId && params.userId === ws.ownerUserId) {
    return {
      allowed: true,
      newlyCounted: false,
      alreadyCounted: true,
      ownerExempt: true,
      currentCount: getWorkspaceMamCount(ws.id, monthKey),
      mamLimit
    };
  }

  // Resolve linked userId if caller only passed external ID
  let resolvedUserId = params.userId;
  if (!resolvedUserId && cleanExt && params.platform !== 'web') {
    const matched = (db.users || []).find((u) => {
      if (params.platform === 'telegram') {
        return normalizeExternalUserId('telegram', u.identities?.telegramId) === cleanExt;
      }
      return normalizeExternalUserId('discord', u.identities?.discordId) === cleanExt;
    });
    if (matched) resolvedUserId = matched.id;
  }

  if (resolvedUserId && resolvedUserId === ws.ownerUserId) {
    return {
      allowed: true,
      newlyCounted: false,
      alreadyCounted: true,
      ownerExempt: true,
      currentCount: getWorkspaceMamCount(ws.id, monthKey),
      mamLimit
    };
  }

  const identityKey = resolvedUserId
    ? `user:${resolvedUserId}`
    : cleanExt && params.platform !== 'web'
      ? `${params.platform === 'telegram' ? 'tg' : 'discord'}:${cleanExt}`
      : `anon:${params.platform}`;

  if (!db.monthlyActiveMembersLedger) db.monthlyActiveMembersLedger = [];
  const nowIso = new Date().toISOString();

  // Gather all possible existing keys for this user (to dedup linked TG+DC)
  const linkedUserObj = resolvedUserId ? db.users.find((u) => u.id === resolvedUserId) : undefined;
  const linkedTgKey = linkedUserObj?.identities?.telegramId
    ? `tg:${normalizeExternalUserId('telegram', linkedUserObj.identities.telegramId)}`
    : null;
  const linkedDcKey = linkedUserObj?.identities?.discordId
    ? `discord:${normalizeExternalUserId('discord', linkedUserObj.identities.discordId)}`
    : null;
  const currentExtKey =
    cleanExt && params.platform !== 'web'
      ? `${params.platform === 'telegram' ? 'tg' : 'discord'}:${cleanExt}`
      : null;

  let existingEntry: MonthlyActiveMemberEntry | undefined = db.monthlyActiveMembersLedger.find(
    (e) =>
      e.workspaceId === ws.id &&
      e.monthKey === monthKey &&
      (e.identityKey === identityKey ||
        (resolvedUserId && (e.userId === resolvedUserId || e.identityKey === `user:${resolvedUserId}`)) ||
        (currentExtKey && e.identityKey === currentExtKey) ||
        (linkedTgKey && e.identityKey === linkedTgKey) ||
        (linkedDcKey && e.identityKey === linkedDcKey))
  );

  if (existingEntry) {
    let changed = false;
    if (resolvedUserId && existingEntry.identityKey !== `user:${resolvedUserId}`) {
      existingEntry.identityKey = `user:${resolvedUserId}`;
      existingEntry.userId = resolvedUserId;
      changed = true;
    } else if (resolvedUserId && existingEntry.userId !== resolvedUserId) {
      existingEntry.userId = resolvedUserId;
      changed = true;
    }
    if (cleanExt && !existingEntry.externalUserId) {
      existingEntry.externalUserId = cleanExt;
      changed = true;
    }
    const lastSeenMs = Date.parse(existingEntry.lastSeenAt || '') || 0;
    if (changed || Date.now() - lastSeenMs > 6 * 3600_000) {
      existingEntry.lastSeenAt = nowIso;
      saveDatabase(db);
    }
    return {
      allowed: true,
      newlyCounted: false,
      alreadyCounted: true,
      currentCount: getWorkspaceMamCount(ws.id, monthKey),
      mamLimit
    };
  }

  // Also check atomic Supabase RPC when configured for brand-new monthly entries
  let rpcCount: number | null = null;
  let rpcAuthorizedNew = false;
  if (isSupabaseConfigured(params.explicitEnv)) {
    const rpcRes = await recordMonthlyActiveMemberInSupabase(
      {
        workspaceId: ws.id,
        ownerUserId: ws.ownerUserId,
        monthKey,
        identityKey,
        userId: resolvedUserId,
        platform: params.platform,
        externalUserId: cleanExt,
        communityId: params.communityId,
        maxMam: mamLimit
      },
      params.explicitEnv
    );
    if (rpcRes && !rpcRes.allowed) {
      recordWarningOnce(ws, monthKey, 100, rpcRes.currentCount, mamLimit, params.communityId);
      return {
        allowed: false,
        newlyCounted: false,
        alreadyCounted: false,
        currentCount: rpcRes.currentCount,
        mamLimit,
        reason: `Workspace Monthly Active Members limit reached (${rpcRes.currentCount}/${mamLimit}). Upgrade to Community Pro for up to 1,000 MAM.`,
        memberMessage: MEMBER_CAPACITY_MESSAGE,
        upgradeUrl: `${getWhopCheckoutUrl(params.explicitEnv)}?custom_owner_id=${encodeURIComponent(ws.ownerUserId)}`
      };
    }
    if (rpcRes && rpcRes.alreadyCounted) {
      const existingCount = Math.max(getWorkspaceMamCount(ws.id, monthKey), rpcRes.currentCount || 0);
      return {
        allowed: true,
        newlyCounted: false,
        alreadyCounted: true,
        currentCount: existingCount,
        mamLimit
      };
    }
    if (rpcRes && rpcRes.allowed && rpcRes.newlyCounted) {
      rpcCount = rpcRes.currentCount;
      rpcAuthorizedNew = true;
    }
  }

  const currentCount = getWorkspaceMamCount(ws.id, monthKey);
  if (!rpcAuthorizedNew && currentCount >= mamLimit) {
    recordWarningOnce(ws, monthKey, 100, currentCount, mamLimit, params.communityId);
    return {
      allowed: false,
      newlyCounted: false,
      alreadyCounted: false,
      currentCount,
      mamLimit,
      reason: `Workspace Monthly Active Members limit reached (${currentCount}/${mamLimit}). Upgrade to Community Pro for up to 1,000 MAM.`,
      memberMessage: MEMBER_CAPACITY_MESSAGE,
      upgradeUrl: `${getWhopCheckoutUrl(params.explicitEnv)}?custom_owner_id=${encodeURIComponent(ws.ownerUserId)}`
    };
  }

  const newEntry: MonthlyActiveMemberEntry = {
    id: `mam_${monthKey}_${crypto.randomBytes(6).toString('hex')}`,
    workspaceId: ws.id,
    ownerUserId: ws.ownerUserId,
    monthKey,
    identityKey,
    userId: resolvedUserId,
    platform: params.platform,
    externalUserId: cleanExt,
    communityId: params.communityId,
    firstSeenAt: nowIso,
    lastSeenAt: nowIso
  };
  db.monthlyActiveMembersLedger.push(newEntry);

  const nextCount = rpcCount !== null ? Math.max(currentCount + 1, rpcCount) : currentCount + 1;
  let warning80Triggered = false;
  if (nextCount >= Math.ceil(mamLimit * 0.8)) {
    warning80Triggered = recordWarningOnce(ws, monthKey, 80, nextCount, mamLimit, params.communityId);
  }

  saveDatabase(db);
  return {
    allowed: true,
    newlyCounted: true,
    alreadyCounted: false,
    currentCount: nextCount,
    mamLimit,
    warning80Triggered
  };
}

export async function trackMonthlyActiveMemberForCommunity(params: {
  communityId: string;
  userId?: string;
  platform: 'web' | 'telegram' | 'discord';
  externalUserId?: string;
  explicitEnv?: CloudflareEnv;
}) {
  const ownerUserId = resolveOwnerUserIdForCommunity(params.communityId);
  if (!ownerUserId) {
    return {
      allowed: true,
      newlyCounted: false,
      alreadyCounted: false,
      currentCount: 0,
      mamLimit: PLAN_DEFINITIONS.free.maxMonthlyActiveMembers
    };
  }
  return trackWorkspaceMonthlyActiveMember({
    ownerUserId,
    communityId: params.communityId,
    userId: params.userId,
    platform: params.platform,
    externalUserId: params.externalUserId,
    explicitEnv: params.explicitEnv
  });
}

/**
 * Get active subscription projection for a community (workspace-backed).
 */
export function getCommunitySubscription(communityId: string): CommunitySubscription {
  const db = getDatabase();
  if (!db.subscriptions) db.subscriptions = [];
  const comm = (db.communities || []).find((c) => c.id === communityId);

  if (comm?.ownerId) {
    const ws = getOwnerBillingWorkspace(comm.ownerId);
    syncOwnerCommunitySubscriptions(ws);
    const synced = db.subscriptions.find((s) => s.communityId === communityId);
    if (synced) return synced;
  }

  let sub = db.subscriptions.find((s) => s.communityId === communityId);
  const now = new Date();
  if (!sub) {
    sub = {
      id: `sub_free_${communityId}`,
      communityId,
      tier: 'free',
      status: 'active',
      provider: 'manual',
      currentPeriodStart: now.toISOString(),
      currentPeriodEnd: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      cancelAtPeriodEnd: false,
      amountUsd: 0,
      currency: 'USD',
      billingInterval: 'month',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    db.subscriptions.push(sub);
    saveDatabase(db);
  }
  return sub;
}

/**
 * Retrieve effective entitlements for a community based on its owner's BillingWorkspace.
 */
export function getCommunityEntitlements(communityId: string): PlanEntitlements & {
  subscription: CommunitySubscription;
  currentUsage: {
    membersCount: number;
    discordServersCount: number;
    telegramGroupsCount: number;
    communitiesCount: number;
  };
} {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  const sub = getCommunitySubscription(communityId);

  if (comm?.ownerId) {
    const summary = getBillingWorkspaceSummary(comm.ownerId);
    const plan = PLAN_DEFINITIONS[summary.effectiveTier];
    return {
      ...plan,
      subscription: sub,
      currentUsage: {
        membersCount: summary.mamUsed,
        discordServersCount: summary.discordServersUsed,
        telegramGroupsCount: summary.telegramGroupsUsed,
        communitiesCount: summary.communitiesUsed
      }
    };
  }

  const isPro = sub.tier === 'pro' && (sub.status === 'active' || (sub.status === 'canceled' && sub.cancelAtPeriodEnd));
  const plan = PLAN_DEFINITIONS[isPro ? 'pro' : 'free'];
  return {
    ...plan,
    subscription: sub,
    currentUsage: {
      membersCount: 0,
      discordServersCount: comm?.discordConfig?.connected ? 1 : 0,
      telegramGroupsCount: comm?.telegramConfig?.connected ? 1 : 0,
      communitiesCount: 1
    }
  };
}

/**
 * Check whether an owner/community is allowed to perform a resource-capped or Pro action.
 */
export function verifyCommunityEntitlement(
  communityId: string,
  feature:
    | 'discord_server_connect'
    | 'telegram_group_connect'
    | 'create_community'
    | 'member_limit'
    | 'advanced_automations'
    | 'scheduled_publishing'
    | 'advanced_analytics'
    | 'advanced_trustgraph'
    | 'custom_branding'
    | 'api_webhooks'
    | 'community_shield_advanced',
  candidateId?: string,
  options?: { userId?: string; platform?: 'web' | 'telegram' | 'discord'; externalUserId?: string }
): { allowed: boolean; reason?: string; memberMessage?: string; currentTier: PlanTier; upgradeUrl?: string } {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  const ownerUserId = comm?.ownerId;
  const entitlements = getCommunityEntitlements(communityId);
  const effectiveTier = entitlements.tier;
  const isPro = effectiveTier === 'pro';
  const upgradeUrl = `${WHOP_PRO_CHECKOUT_URL}?custom_community_id=${encodeURIComponent(communityId)}${
    ownerUserId ? `&custom_owner_id=${encodeURIComponent(ownerUserId)}` : ''
  }`;

  switch (feature) {
    case 'discord_server_connect': {
      if (candidateId) {
        const cleanCand = candidateId.trim();
        const inv = ownerUserId ? getWorkspaceConnectionInventory(ownerUserId) : null;
        const alreadyInWorkspace = inv
          ? inv.discordServers.some((s) => s.serverId === cleanCand)
          : comm?.discordConfig?.serverId === cleanCand ||
            comm?.connectedDiscordServers?.some((s) => s.serverId === cleanCand);
        if (alreadyInWorkspace) {
          return { allowed: true, currentTier: effectiveTier };
        }
      }
      if (entitlements.currentUsage.discordServersCount >= entitlements.maxDiscordServers) {
        return {
          allowed: false,
          currentTier: effectiveTier,
          upgradeUrl,
          reason: `Workspace Discord server limit reached (${entitlements.currentUsage.discordServersCount}/${entitlements.maxDiscordServers}). ${
            isPro
              ? 'Maximum 5 Discord servers reached on Community Pro.'
              : 'Free plan allows 1 Discord server across your workspace. Upgrade to Community Pro for up to 5 servers.'
          }`
        };
      }
      return { allowed: true, currentTier: effectiveTier };
    }

    case 'telegram_group_connect': {
      if (candidateId) {
        const cleanCand = candidateId.trim();
        const inv = ownerUserId ? getWorkspaceConnectionInventory(ownerUserId) : null;
        const alreadyInWorkspace = inv
          ? inv.telegramGroups.some((g) => g.groupId === cleanCand)
          : comm?.telegramConfig?.groupId === cleanCand ||
            comm?.connectedTelegramGroups?.some((g) => g.groupId === cleanCand);
        if (alreadyInWorkspace) {
          return { allowed: true, currentTier: effectiveTier };
        }
      }
      if (entitlements.currentUsage.telegramGroupsCount >= entitlements.maxTelegramGroups) {
        return {
          allowed: false,
          currentTier: effectiveTier,
          upgradeUrl,
          reason: `Workspace Telegram group limit reached (${entitlements.currentUsage.telegramGroupsCount}/${entitlements.maxTelegramGroups}). ${
            isPro
              ? 'Maximum 5 Telegram groups reached on Community Pro.'
              : 'Free plan allows 1 Telegram group across your workspace. Upgrade to Community Pro for up to 5 groups.'
          }`
        };
      }
      return { allowed: true, currentTier: effectiveTier };
    }

    case 'create_community': {
      if (entitlements.currentUsage.communitiesCount >= entitlements.maxCommunities) {
        return {
          allowed: false,
          currentTier: effectiveTier,
          upgradeUrl,
          reason: `Workspace community limit reached (${entitlements.currentUsage.communitiesCount}/${entitlements.maxCommunities}). ${
            isPro
              ? 'Maximum 10 communities reached on Community Pro.'
              : 'Free plan includes 1 community. Upgrade to Community Pro to manage up to 10 communities.'
          }`
        };
      }
      return { allowed: true, currentTier: effectiveTier };
    }

    case 'member_limit': {
      if (
        ownerUserId &&
        isAlreadyCountedWorkspaceMemberThisMonth({
          ownerUserId,
          userId: options?.userId,
          platform: options?.platform,
          externalUserId: options?.externalUserId
        })
      ) {
        return { allowed: true, currentTier: effectiveTier };
      }
      if (entitlements.currentUsage.membersCount >= entitlements.maxMonthlyActiveMembers) {
        return {
          allowed: false,
          currentTier: effectiveTier,
          upgradeUrl,
          reason: `Workspace Monthly Active Members cap reached (${entitlements.currentUsage.membersCount}/${entitlements.maxMonthlyActiveMembers}). Upgrade to Community Pro for up to 1,000 MAM.`,
          memberMessage: MEMBER_CAPACITY_MESSAGE
        };
      }
      return { allowed: true, currentTier: effectiveTier };
    }

    case 'advanced_automations':
    case 'scheduled_publishing':
    case 'advanced_analytics':
    case 'advanced_trustgraph':
    case 'custom_branding':
    case 'api_webhooks':
    case 'community_shield_advanced':
      if (!isPro) {
        const label =
          feature === 'advanced_trustgraph'
            ? 'Advanced TrustGraph mutual attestations require Community Pro.'
            : feature === 'community_shield_advanced'
              ? 'Advanced Community Shield dispute appeals and tribunal resolution require Community Pro.'
              : feature === 'advanced_analytics'
                ? 'Advanced Analytics, recovery insights, and CSV exports require Community Pro.'
                : 'This feature requires Community Pro.';
        return {
          allowed: false,
          currentTier: 'free',
          upgradeUrl,
          reason: `${label} Upgrade in Owner Billing to unlock Pro capabilities.`
        };
      }
      return { allowed: true, currentTier: 'pro' };

    default:
      return { allowed: true, currentTier: effectiveTier };
  }
}

export async function createWhopCheckoutSession(params: {
  ownerUserId: string;
  communityId: string;
  email?: string;
  returnUrl?: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{
  checkoutId: string;
  planId: string;
  checkoutUrl: string;
  expiresAt: string;
  whopCheckoutConfigId?: string;
}> {
  const { dbOperations, persistDatabaseNow } = await import('@/lib/db/store');
  const env = getRuntimeEnv(params.explicitEnv);
  const ws = getOwnerBillingWorkspace(params.ownerUserId);
  const planId = getWhopProPlanId(env);
  const baseCheckoutUrl = getWhopCheckoutUrl(env);
  const apiKey = getWhopApiKey(env);

  let resolvedUrl = `${baseCheckoutUrl}?custom_community_id=${encodeURIComponent(
    params.communityId
  )}&custom_owner_id=${encodeURIComponent(params.ownerUserId)}&email=${encodeURIComponent(params.email || '')}`;
  let whopConfigId: string | undefined;

  const tempRecord = dbOperations.createPendingCheckout({
    communityId: params.communityId,
    billingWorkspaceId: ws.id,
    ownerUserId: params.ownerUserId,
    userId: params.ownerUserId,
    planId,
    checkoutUrl: resolvedUrl
  });

  resolvedUrl = `${baseCheckoutUrl}?custom_community_id=${encodeURIComponent(
    params.communityId
  )}&custom_owner_id=${encodeURIComponent(params.ownerUserId)}&checkout_id=${encodeURIComponent(
    tempRecord.id
  )}&billing_workspace_id=${encodeURIComponent(ws.id)}&email=${encodeURIComponent(params.email || '')}`;

  if (apiKey) {
    try {
      const client = new WhopClient({ token: apiKey });
      const created = await client.checkoutConfigurations.create({
        variant_id: planId,
        redirect_url: params.returnUrl || `${env.APP_URL || ''}/?tab=owner&section=pricing&checkout=pending`,
        metadata: {
          community_id: params.communityId,
          billing_workspace_id: ws.id,
          owner_user_id: params.ownerUserId,
          checkout_id: tempRecord.id
        }
      });
      if (created?.purchase_url) {
        resolvedUrl = created.purchase_url;
      }
      if (created?.id) {
        whopConfigId = created.id;
      }
    } catch {
      // Fall back to direct verified Whop checkout URL with tracking metadata
    }
  }

  const db = getDatabase();
  const stored = (db.pendingCheckouts || []).find((c) => c.id === tempRecord.id);
  if (stored) {
    stored.checkoutUrl = resolvedUrl;
    if (whopConfigId) stored.whopCheckoutConfigId = whopConfigId;
    saveDatabase(db);
  }
  await persistDatabaseNow(env);

  return {
    checkoutId: tempRecord.id,
    planId,
    checkoutUrl: resolvedUrl,
    expiresAt: tempRecord.expiresAt,
    whopCheckoutConfigId: whopConfigId
  };
}

/**
 * Idempotently update an owner's BillingWorkspace and all owned community subscriptions.
 */
export function applySubscriptionUpdate(params: {
  communityId: string;
  ownerUserId?: string;
  provider: PaymentProvider;
  tier: PlanTier;
  status: SubscriptionStatus;
  providerSubscriptionId?: string;
  providerCustomerId?: string;
  providerPlanId?: string;
  eventId?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  amountUsd?: number;
  currency?: string;
}): { success: boolean; subscription: CommunitySubscription; workspace?: BillingWorkspace } {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === params.communityId);
  const ownerId = params.ownerUserId || comm?.ownerId;
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 31 * 24 * 60 * 60 * 1000);

  if (ownerId) {
    const ws = getOwnerBillingWorkspace(ownerId);
    ws.tier = params.tier;
    ws.status = params.status;
    ws.provider = params.provider;
    if (params.providerCustomerId) ws.providerCustomerId = params.providerCustomerId;
    if (params.providerSubscriptionId) ws.providerSubscriptionId = params.providerSubscriptionId;
    if (params.providerPlanId) ws.providerPlanId = params.providerPlanId;
    if (params.currentPeriodStart) ws.currentPeriodStart = params.currentPeriodStart;
    if (params.currentPeriodEnd) ws.currentPeriodEnd = params.currentPeriodEnd;
    if (params.cancelAtPeriodEnd !== undefined) ws.cancelAtPeriodEnd = params.cancelAtPeriodEnd;
    if (params.status !== 'canceled') ws.canceledAt = undefined;
    else if (!ws.canceledAt) ws.canceledAt = now.toISOString();
    if (params.eventId) ws.lastPaymentEventId = params.eventId;
    ws.lastPaymentAt = now.toISOString();
    ws.amountUsd = params.amountUsd ?? (params.tier === 'pro' ? PRO_PLAN_PRICE_USD : 0);
    if (params.currency) ws.currency = params.currency.toUpperCase();
    ws.updatedAt = now.toISOString();
    if (!ws.currentPeriodStart) ws.currentPeriodStart = now.toISOString();
    if (!ws.currentPeriodEnd) ws.currentPeriodEnd = nextMonth.toISOString();

    syncOwnerCommunitySubscriptions(ws);

    if (!db.auditLogs) db.auditLogs = [];
    db.auditLogs.unshift({
      id: `aud_sub_${Date.now()}`,
      communityId: params.communityId,
      actorId: 'system_billing',
      action: `workspace_${params.tier}_${params.status}`,
      details: `Workspace ${ws.id} updated to ${params.tier.toUpperCase()} (${params.status}${
        ws.cancelAtPeriodEnd ? ', cancel at period end' : ''
      }) via ${params.provider}`,
      timestamp: now.toISOString()
    });

    saveDatabase(db);
    const sub = getCommunitySubscription(params.communityId);
    return { success: true, subscription: sub, workspace: ws };
  }

  // Fallback for orphan community without owner
  if (!db.subscriptions) db.subscriptions = [];
  let sub = db.subscriptions.find((s) => s.communityId === params.communityId);
  if (!sub) {
    sub = {
      id: `sub_${Date.now()}`,
      communityId: params.communityId,
      tier: params.tier,
      status: params.status,
      provider: params.provider,
      providerCustomerId: params.providerCustomerId,
      providerSubscriptionId: params.providerSubscriptionId,
      providerPlanId: params.providerPlanId,
      currentPeriodStart: params.currentPeriodStart || now.toISOString(),
      currentPeriodEnd: params.currentPeriodEnd || nextMonth.toISOString(),
      cancelAtPeriodEnd: params.cancelAtPeriodEnd ?? false,
      amountUsd: params.tier === 'pro' ? PRO_PLAN_PRICE_USD : 0,
      currency: 'USD',
      billingInterval: 'month',
      lastPaymentEventId: params.eventId,
      lastPaymentAt: now.toISOString(),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString()
    };
    db.subscriptions.push(sub);
  } else {
    sub.tier = params.tier;
    sub.status = params.status;
    sub.provider = params.provider;
    if (params.providerCustomerId) sub.providerCustomerId = params.providerCustomerId;
    if (params.providerSubscriptionId) sub.providerSubscriptionId = params.providerSubscriptionId;
    if (params.providerPlanId) sub.providerPlanId = params.providerPlanId;
    if (params.currentPeriodStart) sub.currentPeriodStart = params.currentPeriodStart;
    if (params.currentPeriodEnd) sub.currentPeriodEnd = params.currentPeriodEnd;
    if (params.cancelAtPeriodEnd !== undefined) sub.cancelAtPeriodEnd = params.cancelAtPeriodEnd;
    if (params.eventId) sub.lastPaymentEventId = params.eventId;
    sub.lastPaymentAt = now.toISOString();
    sub.amountUsd = params.tier === 'pro' ? PRO_PLAN_PRICE_USD : 0;
    sub.updatedAt = now.toISOString();
  }
  saveDatabase(db);
  return { success: true, subscription: sub };
}

/**
 * Graceful downgrade without deleting any communities, connections, members, or history.
 * Extra connections above Free cap are automatically paused until upgraded or re-selected.
 */
export function downgradeToFree(
  communityId: string,
  reason = 'subscription_cancelled',
  options?: { cancelAtPeriodEnd?: boolean; currentPeriodEnd?: string; ownerUserId?: string }
): CommunitySubscription {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  const ownerId = options?.ownerUserId || comm?.ownerId;
  const nowIso = new Date().toISOString();

  const keepPaidThrough =
    Boolean(options?.cancelAtPeriodEnd) &&
    Boolean(options?.currentPeriodEnd) &&
    new Date(options!.currentPeriodEnd!) > new Date();

  if (ownerId) {
    const ws = getOwnerBillingWorkspace(ownerId);
    ws.tier = keepPaidThrough ? 'pro' : 'free';
    ws.status = 'canceled';
    ws.cancelAtPeriodEnd = keepPaidThrough;
    ws.canceledAt = nowIso;
    if (options?.currentPeriodEnd) ws.currentPeriodEnd = options.currentPeriodEnd;
    if (!keepPaidThrough) ws.amountUsd = 0;
    ws.updatedAt = nowIso;
    syncOwnerCommunitySubscriptions(ws);

    if (!db.auditLogs) db.auditLogs = [];
    db.auditLogs.unshift({
      id: `aud_downgrade_${Date.now()}`,
      communityId,
      actorId: 'system_billing',
      action: keepPaidThrough ? 'workspace_cancel_at_period_end' : 'workspace_downgrade_free',
      details: keepPaidThrough
        ? `Workspace ${ws.id} scheduled to cancel at period end (${ws.currentPeriodEnd}). Pro remains active until then. Reason: ${reason}`
        : `Workspace ${ws.id} downgraded cleanly to Free plan. All communities, connections, and history preserved. Reason: ${reason}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return getCommunitySubscription(communityId);
  }

  const sub = getCommunitySubscription(communityId);
  sub.tier = keepPaidThrough ? 'pro' : 'free';
  sub.status = 'canceled';
  sub.cancelAtPeriodEnd = keepPaidThrough;
  sub.canceledAt = nowIso;
  sub.updatedAt = nowIso;
  saveDatabase(db);
  return sub;
}

export function createOrGetReferral(params: {
  communityId: string;
  referrerUserId: string;
  targetType: 'community' | 'request' | 'task' | 'passport';
  targetId?: string;
}): ReferralRecord {
  const db = getDatabase();
  if (!db.referrals) db.referrals = [];

  const existing = db.referrals.find(
    (r) =>
      r.communityId === params.communityId &&
      r.referrerUserId === params.referrerUserId &&
      r.targetType === params.targetType &&
      r.targetId === params.targetId
  );

  if (existing) return existing;

  const referralCode = `ref_${params.targetType.slice(0, 3)}_${Math.random().toString(36).substring(2, 9)}`;
  const record: ReferralRecord = {
    id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    referralCode,
    communityId: params.communityId,
    referrerUserId: params.referrerUserId,
    targetType: params.targetType,
    targetId: params.targetId,
    clicksCount: 0,
    conversionsCount: 0,
    createdAt: new Date().toISOString()
  };

  db.referrals.push(record);
  saveDatabase(db);
  return record;
}

export function trackReferralEvent(
  referralCode: string,
  eventType: 'click' | 'conversion',
  referredUserId?: string
): { success: boolean; referral?: ReferralRecord } {
  const db = getDatabase();
  if (!db.referrals) db.referrals = [];

  const referral = db.referrals.find((r) => r.referralCode === referralCode);
  if (!referral) return { success: false };

  if (eventType === 'click') {
    referral.clicksCount += 1;
    referral.lastClickedAt = new Date().toISOString();
  } else if (eventType === 'conversion') {
    referral.conversionsCount += 1;
    if (referredUserId) referral.referredUserId = referredUserId;
  }

  saveDatabase(db);
  return { success: true, referral };
}
