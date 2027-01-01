// Community OS — Workspace-Scoped Plan Entitlements, Whop SDK Pricing & Atomic MAM Ledger Service
import crypto from 'crypto';
import { WhopClient } from '@whop/sdk';
import {
  BillingInterval,
  BillingTargetSummary,
  BillingType,
  BillingWorkspace,
  CanonicalBillingTarget,
  Community,
  CommunitySubscription,
  MonthlyActiveMemberEntry,
  PaymentHistoryItem,
  PaymentProvider,
  PaymentStatus,
  PlanEntitlements,
  PlanPricingModel,
  PlanTier,
  PriceSource,
  ReferralRecord,
  SubscriptionStatus,
  WorkspaceSummary
} from '@/lib/types';
import { getDatabase, isProductionRuntime, normalizeExternalUserId, saveDatabase } from '@/lib/db/store';
import { isSupabaseConfigured, recordMonthlyActiveMemberInSupabase } from '@/lib/db/supabase';
import { CloudflareEnv, getRuntimeEnv } from '@/lib/env';
import {
  formatBillingIntervalSuffix,
  formatMoney,
  getCurrencyDecimals,
  getWhopApiKey,
  getWhopCheckoutUrl,
  getWhopProPlanId,
  MAX_COMMUNITIES_FREE,
  MAX_COMMUNITIES_PRO,
  MAX_FREE_WORKSPACES_PER_OWNER,
  PAST_DUE_GRACE_PERIOD_DAYS,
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
  MAX_COMMUNITIES_PRO,
  MAX_FREE_WORKSPACES_PER_OWNER,
  PAST_DUE_GRACE_PERIOD_DAYS
};

export class InvalidBillingScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidBillingScopeError';
  }
}

export function countOwnerFreeWorkspaces(ownerUserId: string): {
  freeCount: number;
  proCount: number;
  targets: BillingTargetSummary[];
  freeScopeKeys: string[];
} {
  const allTargets = getBillingTargetsForOwner(ownerUserId).filter((t) => !t.paused);
  const commIdsWithPlatformTarget = new Set(
    allTargets
      .filter((t) => t.platform === 'telegram' || t.platform === 'discord')
      .map((t) => t.communityId)
  );
  // Count each active platform workspace (Telegram group / Discord server) once,
  // plus standalone communities that have zero active platform targets.
  const effectiveTargets = allTargets.filter(
    (t) => t.platform !== 'community' || !commIdsWithPlatformTarget.has(t.communityId)
  );
  const proTargets = effectiveTargets.filter((t) => t.tier === 'pro' && t.status === 'active');
  const freeTargets = effectiveTargets.filter(
    (t) =>
      !(t.tier === 'pro' && t.status === 'active') &&
      t.status !== 'draft' &&
      t.status !== 'pending_payment'
  );
  return {
    freeCount: freeTargets.length,
    proCount: proTargets.length,
    targets: effectiveTargets,
    freeScopeKeys: freeTargets.map((t) => t.scopeKey)
  };
}

function appendUrlParams(baseUrl: string, params: Record<string, string | undefined>): string {
  try {
    const parsed = new URL(baseUrl);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== '') {
        parsed.searchParams.set(key, value);
      }
    }
    return parsed.toString();
  } catch {
    const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as Array<[string, string]>;
    if (entries.length === 0) return baseUrl;
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
  }
}

export const MEMBER_CAPACITY_MESSAGE =
  'This community has reached its current monthly capacity. Please contact a community admin.';

export type LivePlanPricing = PlanPricingModel;

const inFlightPricingFetches = new Map<string, Promise<PlanPricingModel>>();

export function getCurrentMonthKey(now: Date = new Date()): string {
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function deriveBillingIntervalFromWhopPlan(
  billingTypeRaw?: unknown,
  billingPeriodDaysRaw?: unknown
): { billingType: BillingType; billingInterval: BillingInterval; billingPeriodDays: number | null } {
  const bt = String(billingTypeRaw || '').trim().toLowerCase();
  const periodDays =
    typeof billingPeriodDaysRaw === 'number' && Number.isFinite(billingPeriodDaysRaw) && billingPeriodDaysRaw > 0
      ? Math.round(billingPeriodDaysRaw)
      : null;

  if (bt === 'one_time') {
    return { billingType: 'one_time', billingInterval: 'one_time', billingPeriodDays: null };
  }
  if (bt === 'renewal') {
    if (periodDays !== null) {
      if (periodDays >= 28 && periodDays <= 31) {
        return { billingType: 'renewal', billingInterval: 'month', billingPeriodDays: periodDays };
      }
      if (periodDays >= 360 && periodDays <= 370) {
        return { billingType: 'renewal', billingInterval: 'year', billingPeriodDays: periodDays };
      }
    }
    return { billingType: 'renewal', billingInterval: 'unknown', billingPeriodDays: periodDays };
  }
  return { billingType: 'unknown', billingInterval: 'unknown', billingPeriodDays: periodDays };
}

/**
 * Fetch live plan pricing directly from Whop via @whop/sdk when WHOP_COMPANY_API_KEY / WHOP_API_KEY is configured.
 * Strictly typed against @whop/sdk Plan schema:
 * - Never substitutes $15 as priceSource='whop_live' when provider returns 0/NaN/missing
 * - Never labels one_time plans as '/mo'
 * - Never labels non-USD currencies as priceMonthlyUsd
 * - Reports explicit 'unavailable' status & error when API call fails
 */
export async function getWhopPlanPricing(explicitEnv?: CloudflareEnv): Promise<PlanPricingModel> {
  const env = getRuntimeEnv(explicitEnv);
  const planId = getWhopProPlanId(env);
  const fallbackCheckoutUrl = getWhopCheckoutUrl(env);
  const apiKey = getWhopApiKey(env);

  if (!apiKey) {
    return {
      planId,
      status: 'unavailable',
      priceSource: 'unavailable',
      billingType: 'unknown',
      billingInterval: 'unknown',
      billingPeriodDays: null,
      amount: null,
      minorUnits: null,
      currency: null,
      decimals: null,
      priceMonthlyUsd: null,
      formattedPrice: 'Price unavailable',
      checkoutUrl: '',
      productUrl: WHOP_PRO_PRODUCT_URL,
      error: 'WHOP_COMPANY_API_KEY is not configured'
    };
  }

  const inflightKey = `${planId}:${apiKey.slice(-6)}`;
  const existingFlight = inFlightPricingFetches.get(inflightKey);
  if (existingFlight) {
    return existingFlight;
  }

  const fetchPromise = (async (): Promise<PlanPricingModel> => {
    try {
      const client = new WhopClient({ token: apiKey });
      const plan = await client.plans.retrieve({ id: planId });
      const { billingType, billingInterval, billingPeriodDays } = deriveBillingIntervalFromWhopPlan(
        (plan as any)?.billing_type,
        (plan as any)?.billing_period
      );

      const candidateRaw =
        billingType === 'one_time'
          ? (plan as any)?.initial_price
          : (plan as any)?.renewal_price ?? (plan as any)?.initial_price;
      const numericAmount =
        typeof candidateRaw === 'number'
          ? candidateRaw
          : typeof candidateRaw === 'string' && candidateRaw.trim() !== ''
            ? Number(candidateRaw)
            : Number.NaN;

      const currencyRaw = String((plan as any)?.currency || '').trim().toUpperCase();
      const currencyValid = /^[A-Z_]{3,8}$/.test(currencyRaw);

      if (!Number.isFinite(numericAmount) || numericAmount <= 0 || !currencyValid) {
        return {
          planId: String((plan as any)?.id || planId),
          status: 'unavailable',
          priceSource: 'unavailable',
          billingType,
          billingInterval,
          billingPeriodDays,
          amount: null,
          minorUnits: null,
          currency: currencyValid ? currencyRaw : null,
          decimals: currencyValid ? getCurrencyDecimals(currencyRaw) : null,
          priceMonthlyUsd: null,
          formattedPrice: 'Price unavailable',
          checkoutUrl: '',
          productUrl: WHOP_PRO_PRODUCT_URL,
          fetchedAt: new Date().toISOString(),
          error: !currencyValid
            ? 'Whop plan response missing valid ISO currency code'
            : 'Whop plan response returned missing, zero, or invalid price amount'
        };
      }

      const decimals = getCurrencyDecimals(currencyRaw);
      const roundedAmount = Number(numericAmount.toFixed(decimals));
      const minorUnits = Math.round(roundedAmount * Math.pow(10, decimals));
      const providerFormatted = String((plan as any)?.formatted_price || '').trim();
      const suffix = formatBillingIntervalSuffix(billingType, billingInterval, billingPeriodDays);
      const formattedPrice = providerFormatted || `${formatMoney(roundedAmount, currencyRaw)}${suffix}`;
      const isUsdMonthly =
        (currencyRaw === 'USD' || currencyRaw === 'WHOP_USD') &&
        billingType === 'renewal' &&
        billingInterval === 'month';

      return {
        planId: String((plan as any)?.id || planId),
        status: 'live',
        priceSource: 'whop_live',
        billingType,
        billingInterval,
        billingPeriodDays,
        amount: roundedAmount,
        minorUnits,
        currency: currencyRaw,
        decimals,
        priceMonthlyUsd: isUsdMonthly ? roundedAmount : null,
        formattedPrice,
        checkoutUrl: String((plan as any)?.purchase_url || fallbackCheckoutUrl),
        productUrl: WHOP_PRO_PRODUCT_URL,
        fetchedAt: new Date().toISOString()
      };
    } catch (err: any) {
      return {
        planId,
        status: 'unavailable',
        priceSource: 'unavailable',
        billingType: 'unknown',
        billingInterval: 'unknown',
        billingPeriodDays: null,
        amount: null,
        minorUnits: null,
        currency: null,
        decimals: null,
        priceMonthlyUsd: null,
        formattedPrice: 'Price unavailable',
        checkoutUrl: '',
        productUrl: WHOP_PRO_PRODUCT_URL,
        fetchedAt: new Date().toISOString(),
        error: err?.message || 'Failed to fetch live plan pricing from Whop API'
      };
    } finally {
      inFlightPricingFetches.delete(inflightKey);
    }
  })();

  inFlightPricingFetches.set(inflightKey, fetchPromise);
  return fetchPromise;
}

export function isWorkspaceProEffective(ws: BillingWorkspace | undefined | null, now: Date = new Date()): boolean {
  if (!ws || ws.tier !== 'pro') return false;
  if (ws.status === 'past_due') {
    return Boolean(ws.gracePeriodEnd) && now <= new Date(ws.gracePeriodEnd!);
  }
  if (ws.status === 'active') {
    return !ws.currentPeriodEnd || now <= new Date(ws.currentPeriodEnd);
  }
  if (ws.status === 'canceled' && Boolean(ws.cancelAtPeriodEnd)) {
    return Boolean(ws.currentPeriodEnd) && now <= new Date(ws.currentPeriodEnd);
  }
  return false;
}

export function resolveOwnerUserIdForCommunity(communityId: string): string | null {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  return comm?.ownerId || null;
}

export function buildCanonicalScopeKey(
  communityId: string,
  platform: 'community' | 'discord' | 'telegram',
  externalId?: string
): string {
  const cleanComm = String(communityId || '').trim();
  if (platform === 'community') return `community:${cleanComm}`;
  const cleanExt = String(externalId || '').trim();
  if (!cleanExt || /[\s:/]/.test(cleanExt)) {
    throw new InvalidBillingScopeError(`Invalid external identifier for ${platform} scope`);
  }
  return `${platform}:${cleanExt}`;
}

/**
 * Strict scope parser — NEVER silently coerces malformed/ambiguous explicit scope keys into community:<id>.
 */
export function parseBillingScopeKeyStrict(
  communityId: string,
  scopeKey?: string | null
): { ok: true; target: CanonicalBillingTarget } | { ok: false; error: string } {
  const cleanComm = String(communityId || '').trim();
  if (!cleanComm) {
    return { ok: false, error: 'communityId is required to parse billing scope' };
  }
  if (scopeKey === undefined || scopeKey === null) {
    return {
      ok: true,
      target: {
        communityId: cleanComm,
        scopeKey: undefined,
        canonicalKey: `community:${cleanComm}`,
        platform: 'community',
        externalId: undefined
      }
    };
  }
  const clean = String(scopeKey).trim();
  if (!clean) {
    return {
      ok: true,
      target: {
        communityId: cleanComm,
        scopeKey: undefined,
        canonicalKey: `community:${cleanComm}`,
        platform: 'community',
        externalId: undefined
      }
    };
  }

  if (clean.startsWith('community:')) {
    const ext = clean.slice('community:'.length).trim();
    if (!ext || ext !== cleanComm || /[\s:/]/.test(ext)) {
      return {
        ok: false,
        error: `Malformed or mismatched community scopeKey "${clean}" for community "${cleanComm}"`
      };
    }
    return {
      ok: true,
      target: {
        communityId: cleanComm,
        scopeKey: undefined,
        canonicalKey: `community:${cleanComm}`,
        platform: 'community',
        externalId: undefined
      }
    };
  }

  if (clean.startsWith('discord:')) {
    const ext = clean.slice('discord:'.length).trim();
    if (!ext || /[\s:/]/.test(ext)) {
      return { ok: false, error: `Malformed Discord scopeKey "${clean}"` };
    }
    return {
      ok: true,
      target: {
        communityId: cleanComm,
        scopeKey: `discord:${ext}`,
        canonicalKey: `discord:${ext}`,
        platform: 'discord',
        externalId: ext
      }
    };
  }

  if (clean.startsWith('telegram:')) {
    const ext = clean.slice('telegram:'.length).trim();
    if (!ext || /[\s:/]/.test(ext)) {
      return { ok: false, error: `Malformed Telegram scopeKey "${clean}"` };
    }
    return {
      ok: true,
      target: {
        communityId: cleanComm,
        scopeKey: `telegram:${ext}`,
        canonicalKey: `telegram:${ext}`,
        platform: 'telegram',
        externalId: ext
      }
    };
  }

  return {
    ok: false,
    error: `Invalid billing scopeKey "${clean}". Expected "community:<id>", "discord:<guildId>", or "telegram:<chatId>".`
  };
}

export function parseBillingScopeKey(
  communityId: string,
  scopeKey?: string | null
): {
  scopeKey?: string;
  canonicalKey: string;
  platform: 'community' | 'discord' | 'telegram';
  externalId?: string;
} {
  const res = parseBillingScopeKeyStrict(communityId, scopeKey);
  if (!res.ok) {
    throw new InvalidBillingScopeError(res.error);
  }
  return {
    scopeKey: res.target.scopeKey,
    canonicalKey: res.target.canonicalKey,
    platform: res.target.platform,
    externalId: res.target.externalId
  };
}

/**
 * Authoritative unified connection resolver checking:
 * - communityConnections table
 * - connectedDiscordServers / connectedTelegramGroups arrays
 * - legacy discordConfig / telegramConfig objects
 */
export function resolveAuthoritativeConnection(
  community: Community | undefined | null,
  platform: 'discord' | 'telegram',
  externalId: string
): { belongsToCommunity: boolean; isConnected: boolean; status: string; label?: string } {
  const extId = String(externalId || '').trim();
  if (!community || !extId) {
    return { belongsToCommunity: false, isConnected: false, status: 'not_found' };
  }
  const db = getDatabase();
  const connRow = (db.communityConnections || []).find(
    (cc) => cc.communityId === community.id && cc.platform === platform && cc.externalChatId === extId
  );

  if (platform === 'discord') {
    const arrMatch = (community.connectedDiscordServers || []).find((s) => s.serverId === extId);
    const cfgMatch = community.discordConfig?.serverId === extId ? community.discordConfig : undefined;
    const belongsToCommunity = Boolean(connRow || arrMatch || cfgMatch);
    if (!belongsToCommunity) {
      return { belongsToCommunity: false, isConnected: false, status: 'not_linked' };
    }
    const status = String(arrMatch?.status || connRow?.connectionStatus || cfgMatch?.status || 'connected');
    const isConnected =
      (Boolean(connRow) && connRow!.connectionStatus !== 'disconnected') ||
      (Boolean(arrMatch) && arrMatch!.status !== 'disconnected') ||
      Boolean(cfgMatch && cfgMatch.connected);
    const label = arrMatch?.serverName || cfgMatch?.serverName || connRow?.externalChatName || `Discord Server (${extId})`;
    return { belongsToCommunity: true, isConnected, status, label };
  }

  const arrMatch = (community.connectedTelegramGroups || []).find((g) => g.groupId === extId);
  const cfgMatch = community.telegramConfig?.groupId === extId ? community.telegramConfig : undefined;
  const belongsToCommunity = Boolean(connRow || arrMatch || cfgMatch);
  if (!belongsToCommunity) {
    return { belongsToCommunity: false, isConnected: false, status: 'not_linked' };
  }
  const status = String(arrMatch?.status || connRow?.connectionStatus || cfgMatch?.status || 'connected');
  const isConnected =
    (Boolean(connRow) && connRow!.connectionStatus !== 'disconnected') ||
    (Boolean(arrMatch) && arrMatch!.status !== 'disconnected') ||
    Boolean(cfgMatch && cfgMatch.connected);
  const label = arrMatch?.groupTitle || cfgMatch?.groupTitle || connRow?.externalChatName || `Telegram Group (${extId})`;
  return { belongsToCommunity: true, isConnected, status, label };
}

/**
 * Unified Pro effectiveness check:
 * - active: effective until currentPeriodEnd (or indefinite if one_time / no period end)
 * - canceled + cancelAtPeriodEnd: effective strictly until currentPeriodEnd
 * - past_due: effective ONLY inside explicit gracePeriodEnd window!
 * - suspended / expired / pending_payment / draft: never effective Pro
 */
export function isSubscriptionProEffective(sub?: CommunitySubscription | null, now: Date = new Date()): boolean {
  if (!sub || sub.tier !== 'pro') return false;

  if (sub.status === 'past_due') {
    if (sub.gracePeriodEnd && now <= new Date(sub.gracePeriodEnd)) {
      return true;
    }
    sub.tier = 'free';
    sub.status = 'expired';
    sub.cancelAtPeriodEnd = false;
    sub.updatedAt = now.toISOString();
    saveDatabase(getDatabase());
    return false;
  }

  const statusValid =
    sub.status === 'active' ||
    (sub.status === 'canceled' && Boolean(sub.cancelAtPeriodEnd));
  if (!statusValid) return false;

  if (sub.currentPeriodEnd && now > new Date(sub.currentPeriodEnd)) {
    sub.tier = 'free';
    sub.status = sub.cancelAtPeriodEnd ? 'canceled' : 'expired';
    sub.cancelAtPeriodEnd = false;
    sub.updatedAt = now.toISOString();
    saveDatabase(getDatabase());
    return false;
  }
  if (sub.status === 'canceled' && sub.cancelAtPeriodEnd && !sub.currentPeriodEnd) {
    return false;
  }
  return true;
}

export function hasOwnerActiveProSubscription(ownerUserId: string): boolean {
  const db = getDatabase();
  const ws = (db.billingWorkspaces || []).find((w) => w.ownerUserId === ownerUserId);
  if (isWorkspaceProEffective(ws)) {
    return true;
  }
  const ownedCommIds = new Set(
    (db.communities || []).filter((c) => c.ownerId === ownerUserId).map((c) => c.id)
  );
  const subs = (db.subscriptions || []).filter((s) => ownedCommIds.has(s.communityId));
  return subs.some((s) => isSubscriptionProEffective(s));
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
      saveDatabase(db);
    }
  }

  return ws;
}

/**
 * Recompute workspace-level capacity summary tier from active scoped subscriptions
 * WITHOUT overwriting individual community, Discord server, or Telegram group plans.
 */
function refreshWorkspaceAggregateTier(ownerUserId: string): void {
  const db = getDatabase();
  const ws = getOwnerBillingWorkspace(ownerUserId);
  const ownedCommIds = new Set(
    (db.communities || []).filter((c) => c.ownerId === ownerUserId).map((c) => c.id)
  );
  const activeProSubs = (db.subscriptions || []).filter(
    (s) =>
      ownedCommIds.has(s.communityId) &&
      isSubscriptionProEffective(s) &&
      s.status !== 'canceled'
  );
  const canceledGraceProSubs = (db.subscriptions || []).filter(
    (s) =>
      ownedCommIds.has(s.communityId) &&
      isSubscriptionProEffective(s) &&
      s.status === 'canceled' &&
      Boolean(s.cancelAtPeriodEnd)
  );
  const primaryPro = activeProSubs[0] || canceledGraceProSubs[0];
  if (primaryPro) {
    ws.tier = 'pro';
    ws.status = primaryPro.status;
    ws.provider = primaryPro.provider;
    ws.currentPeriodStart = primaryPro.currentPeriodStart;
    ws.currentPeriodEnd = primaryPro.currentPeriodEnd;
    ws.cancelAtPeriodEnd = primaryPro.cancelAtPeriodEnd;
    ws.amountUsd = primaryPro.amountUsd;
    ws.currency = primaryPro.currency;
    if (primaryPro.lastPaymentEventAt) ws.lastPaymentEventAt = primaryPro.lastPaymentEventAt;
    if (primaryPro.lastPaymentStatus) ws.lastPaymentStatus = primaryPro.lastPaymentStatus;
    ws.updatedAt = new Date().toISOString();
  } else if (ws.tier === 'pro') {
    const hasOwnerSubs = (db.subscriptions || []).some((s) => ownedCommIds.has(s.communityId));
    if (hasOwnerSubs || !isWorkspaceProEffective(ws)) {
      ws.tier = 'free';
      ws.status = 'canceled';
      ws.cancelAtPeriodEnd = false;
      ws.amountUsd = 0;
      const latestSub = (db.subscriptions || [])
        .filter((s) => ownedCommIds.has(s.communityId))
        .sort((a, b) => (Date.parse(b.lastPaymentEventAt || b.updatedAt || '') || 0) - (Date.parse(a.lastPaymentEventAt || a.updatedAt || '') || 0))[0];
      if (latestSub?.lastPaymentEventAt) ws.lastPaymentEventAt = latestSub.lastPaymentEventAt;
      if (latestSub?.lastPaymentStatus) ws.lastPaymentStatus = latestSub.lastPaymentStatus;
      ws.updatedAt = new Date().toISOString();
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

  // Also include authoritative communityConnections rows for owned communities
  const ownedCommById = new Map(communities.map((c) => [c.id, c]));
  for (const cc of db.communityConnections || []) {
    if (cc.connectionStatus === 'disconnected') continue;
    const ownerComm = ownedCommById.get(cc.communityId);
    if (!ownerComm) continue;
    if (cc.platform === 'telegram' && cc.externalChatId && !tgMap.has(cc.externalChatId)) {
      tgMap.set(cc.externalChatId, {
        groupId: cc.externalChatId,
        groupTitle: cc.externalChatName || `Telegram Group (${cc.externalChatId})`,
        communityId: ownerComm.id,
        communityName: ownerComm.name
      });
    } else if (cc.platform === 'discord' && cc.externalChatId && !dcMap.has(cc.externalChatId)) {
      dcMap.set(cc.externalChatId, {
        serverId: cc.externalChatId,
        serverName: cc.externalChatName || `Discord Server (${cc.externalChatId})`,
        communityId: ownerComm.id,
        communityName: ownerComm.name
      });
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
  const db = getDatabase();
  const inv = getWorkspaceConnectionInventory(ownerUserId);
  const ws = (db.billingWorkspaces || []).find((w) => w.ownerUserId === ownerUserId);
  const savedActiveTg = new Set((ws?.activeTelegramGroupIds || []).map((x) => String(x).trim()).filter(Boolean));
  const savedActiveDc = new Set((ws?.activeDiscordServerIds || []).map((x) => String(x).trim()).filter(Boolean));
  const hasExplicitSelection = savedActiveTg.size > 0 || savedActiveDc.size > 0;

  const pausedTelegramGroupIds: string[] = [];
  const activeTelegramGroupIds: string[] = [];
  for (const g of inv.telegramGroups) {
    const sub = (db.subscriptions || []).find(
      (s) => s.communityId === g.communityId && s.scopeKey === `telegram:${g.groupId}`
    );
    const isPro = isSubscriptionProEffective(sub);
    if (sub?.status === 'suspended' || (hasExplicitSelection && !isPro && !savedActiveTg.has(g.groupId))) {
      pausedTelegramGroupIds.push(g.groupId);
    } else {
      activeTelegramGroupIds.push(g.groupId);
    }
  }

  const pausedDiscordServerIds: string[] = [];
  const activeDiscordServerIds: string[] = [];
  for (const s of inv.discordServers) {
    const sub = (db.subscriptions || []).find(
      (subRow) => subRow.communityId === s.communityId && subRow.scopeKey === `discord:${s.serverId}`
    );
    const isPro = isSubscriptionProEffective(sub);
    if (sub?.status === 'suspended' || (hasExplicitSelection && !isPro && !savedActiveDc.has(s.serverId))) {
      pausedDiscordServerIds.push(s.serverId);
    } else {
      activeDiscordServerIds.push(s.serverId);
    }
  }

  return {
    activeTelegramGroupIds,
    pausedTelegramGroupIds,
    activeDiscordServerIds,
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
  const db = getDatabase();
  // Always honor explicit suspension on this exact (communityId, scopeKey) even without owner lookup
  const scopeKey = `${platform}:${cleanId}`;
  const exactSub = (db.subscriptions || []).find(
    (s) => s.communityId === communityId && s.scopeKey === scopeKey
  );
  if (exactSub?.status === 'suspended') return true;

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
  const uniqueKeys = new Set<string>();
  for (const e of entries) {
    uniqueKeys.add(e.userId ? `user:${e.userId}` : e.identityKey);
  }
  return uniqueKeys.size;
}

export function getScopedMamCount(params: {
  communityId: string;
  scopeKey?: string;
  monthKey?: string;
}): number {
  const db = getDatabase();
  const monthKey = params.monthKey || getCurrentMonthKey();
  const parsed = parseBillingScopeKey(params.communityId, params.scopeKey);
  const comm = (db.communities || []).find((c) => c.id === params.communityId);
  const entries = (db.monthlyActiveMembersLedger || []).filter((e) => e.monthKey === monthKey);

  if (parsed.scopeKey) {
    const exact = entries.filter((e) => e.scopeKey === parsed.scopeKey);
    if (exact.length > 0) {
      return new Set(exact.map((e) => (e.userId ? `user:${e.userId}` : e.identityKey))).size;
    }
    const isSinglePlatformConn =
      parsed.platform === 'discord'
        ? (comm?.connectedDiscordServers?.length || (comm?.discordConfig?.connected ? 1 : 0)) <= 1 &&
          comm?.discordConfig?.serverId === parsed.externalId
        : (comm?.connectedTelegramGroups?.length || (comm?.telegramConfig?.connected ? 1 : 0)) <= 1 &&
          comm?.telegramConfig?.groupId === parsed.externalId;
    if (isSinglePlatformConn) {
      const legacyMatches = entries.filter((e) => !e.scopeKey && e.communityId === params.communityId);
      return new Set(legacyMatches.map((e) => (e.userId ? `user:${e.userId}` : e.identityKey))).size;
    }
    return 0;
  }

  const commEntries = entries.filter(
    (e) =>
      e.communityId === params.communityId &&
      (!e.scopeKey || e.scopeKey === `community:${params.communityId}`)
  );
  return new Set(commEntries.map((e) => (e.userId ? `user:${e.userId}` : e.identityKey))).size;
}

export function getBillingWorkspaceSummary(
  ownerUserId: string,
  options?: { communityId?: string; scopeKey?: string }
): WorkspaceSummary {
  const ws = getOwnerBillingWorkspace(ownerUserId);
  const targetCommId = options?.communityId;
  const parsedScope = targetCommId ? parseBillingScopeKey(targetCommId, options?.scopeKey) : null;
  const scopedSub = targetCommId ? getCommunitySubscription(targetCommId, parsedScope?.scopeKey) : null;
  // Strict per-workspace isolation: NEVER inherit Pro from owner workspace or sibling subscriptions!
  const isTargetPro = scopedSub ? isSubscriptionProEffective(scopedSub) : false;
  const effectiveTier: PlanTier = isTargetPro ? 'pro' : 'free';
  const plan = PLAN_DEFINITIONS[effectiveTier];
  const monthKey = getCurrentMonthKey();
  const mamUsed = targetCommId
    ? getScopedMamCount({ communityId: targetCommId, scopeKey: parsedScope?.scopeKey, monthKey })
    : 0;
  const mamLimit = plan.maxMonthlyActiveMembers;
  const mamPercentage = mamLimit > 0 ? Math.min(999, Math.round((mamUsed / mamLimit) * 100)) : 0;

  const inv = getWorkspaceConnectionInventory(ownerUserId);
  const pauseState = getWorkspaceConnectionPauseState(ownerUserId);

  const overMam = !isTargetPro && mamUsed > PLAN_DEFINITIONS.free.maxMonthlyActiveMembers;

  const scopedWorkspaceView: BillingWorkspace = scopedSub
    ? {
        ...ws,
        id: `ws_${scopedSub.scopeKey || `community:${targetCommId}`}`,
        tier: isTargetPro ? 'pro' : 'free',
        status: scopedSub.status,
        provider: scopedSub.provider,
        providerCustomerId: scopedSub.providerCustomerId,
        providerSubscriptionId: scopedSub.providerSubscriptionId,
        providerPlanId: scopedSub.providerPlanId,
        amountUsd: scopedSub.amountUsd,
        currency: scopedSub.currency,
        currentPeriodStart: scopedSub.currentPeriodStart,
        currentPeriodEnd: scopedSub.currentPeriodEnd,
        cancelAtPeriodEnd: scopedSub.cancelAtPeriodEnd,
        canceledAt: scopedSub.canceledAt,
        lastPaymentEventId: scopedSub.lastPaymentEventId,
        lastPaymentAt: scopedSub.lastPaymentAt,
        lastPaymentEventAt: scopedSub.lastPaymentEventAt,
        lastPaymentStatus: scopedSub.lastPaymentStatus
      }
    : {
        ...ws,
        tier: 'free',
        status: 'draft',
        amountUsd: 0
      };

  const proTgCount = inv.telegramGroups.filter((g) => {
    const s = getCommunitySubscription(g.communityId, `telegram:${g.groupId}`);
    return isSubscriptionProEffective(s);
  }).length;
  const proDcCount = inv.discordServers.filter((s) => {
    const sub = getCommunitySubscription(s.communityId, `discord:${s.serverId}`);
    return isSubscriptionProEffective(sub);
  }).length;
  const proCommCount = inv.communities.filter((c) => {
    const sub = getCommunitySubscription(c.id);
    return isSubscriptionProEffective(sub);
  }).length;

  // Enforce consistent global MAX_FREE_WORKSPACES_PER_OWNER = 1 across ALL platforms
  // (never advertise +1 free slot per platform independently).
  const freeWorkspacesUsedTotal = countOwnerFreeWorkspaces(ownerUserId).freeCount;
  const freeSlotsRemaining = Math.max(0, MAX_FREE_WORKSPACES_PER_OWNER - freeWorkspacesUsedTotal);
  const freeTgUsed = Math.max(0, inv.telegramGroups.length - proTgCount);
  const freeDcUsed = Math.max(0, inv.discordServers.length - proDcCount);
  const freeCommUsed = Math.max(0, inv.communities.length - proCommCount);
  const realTgLimit = proTgCount + freeTgUsed + freeSlotsRemaining;
  const realDcLimit = proDcCount + freeDcUsed + freeSlotsRemaining;
  const realCommLimit = proCommCount + freeCommUsed + freeSlotsRemaining;

  return {
    workspace: scopedWorkspaceView,
    effectiveTier,
    monthKey,
    mamUsed,
    mamLimit,
    mamPercentage,
    mamWarningReached: mamUsed >= Math.ceil(mamLimit * 0.8),
    mamLimitReached: mamUsed >= mamLimit,
    telegramGroupsUsed: inv.telegramGroups.length,
    telegramGroupsLimit: realTgLimit,
    discordServersUsed: inv.discordServers.length,
    discordServersLimit: realDcLimit,
    communitiesUsed: inv.communities.length,
    communitiesLimit: realCommLimit,
    freeWorkspacesUsedTotal,
    freeSlotsRemaining,
    overFreeCap: {
      mam: overMam,
      telegramGroups: inv.telegramGroups.length > realTgLimit,
      discordServers: inv.discordServers.length > realDcLimit,
      communities: inv.communities.length > realCommLimit,
      any:
        overMam ||
        inv.telegramGroups.length > realTgLimit ||
        inv.discordServers.length > realDcLimit ||
        inv.communities.length > realCommLimit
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
  communityId?: string;
  scopeKey?: string;
  userId?: string;
  platform?: 'web' | 'telegram' | 'discord';
  externalUserId?: string;
  monthKey?: string;
}): boolean {
  const db = getDatabase();
  const ws = getOwnerBillingWorkspace(params.ownerUserId);
  if (params.userId && params.userId === ws.ownerUserId) return true;
  const monthKey = params.monthKey || getCurrentMonthKey();
  const targetScope = params.communityId
    ? parseBillingScopeKey(params.communityId, params.scopeKey).canonicalKey
    : undefined;
  const ledger = (db.monthlyActiveMembersLedger || []).filter(
    (e) =>
      e.workspaceId === ws.id &&
      e.monthKey === monthKey &&
      (!targetScope ||
        e.scopeKey === targetScope ||
        (!e.scopeKey && params.communityId && e.communityId === params.communityId && !params.scopeKey))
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
  scopeKey?: string;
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
  reasonCode?: 'cap_reached' | 'rpc_error';
  memberMessage?: string;
  upgradeUrl?: string;
}> {
  const db = getDatabase();
  const ws = getOwnerBillingWorkspace(params.ownerUserId);
  const parsedScope = params.communityId ? parseBillingScopeKey(params.communityId, params.scopeKey) : null;
  const canonicalScopeKey = parsedScope?.canonicalKey;
  const targetSub = params.communityId
    ? getCommunitySubscription(params.communityId, parsedScope?.scopeKey)
    : null;
  // Strict per-workspace isolation: MAM cap comes ONLY from the target workspace's own subscription!
  const effectiveTier: PlanTier = targetSub && isSubscriptionProEffective(targetSub) ? 'pro' : 'free';
  const mamLimit = PLAN_DEFINITIONS[effectiveTier].maxMonthlyActiveMembers;
  const monthKey = getCurrentMonthKey();
  const cleanExt =
    params.externalUserId && params.platform !== 'web'
      ? normalizeExternalUserId(params.platform, params.externalUserId)
      : undefined;

  const getCurrentWorkspaceTotal = () =>
    params.communityId
      ? getScopedMamCount({ communityId: params.communityId, scopeKey: parsedScope?.scopeKey, monthKey })
      : getWorkspaceMamCount(ws.id, monthKey);

  // 1. Owner is ALWAYS exempt
  if (params.userId && params.userId === ws.ownerUserId) {
    return {
      allowed: true,
      newlyCounted: false,
      alreadyCounted: true,
      ownerExempt: true,
      currentCount: getCurrentWorkspaceTotal(),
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
      currentCount: getCurrentWorkspaceTotal(),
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

  // Gather all possible existing keys for this user (to dedup linked TG+DC within the active scope/community)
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
      (!canonicalScopeKey ||
        e.scopeKey === canonicalScopeKey ||
        (!e.scopeKey && params.communityId && e.communityId === params.communityId && !parsedScope?.scopeKey)) &&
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
    if (parsedScope?.scopeKey && !existingEntry.scopeKey) {
      existingEntry.scopeKey = parsedScope.scopeKey;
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
      currentCount: getCurrentWorkspaceTotal(),
      mamLimit
    };
  }

  // Also check atomic Supabase RPC when configured for brand-new monthly entries
  let rpcCount: number | null = null;
  let rpcEntryId: string | undefined;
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
        scopeKey: parsedScope?.scopeKey,
        maxMam: mamLimit
      },
      params.explicitEnv
    );
    if (rpcRes?.rpcErrorCode) {
      if (isProductionRuntime(params.explicitEnv)) {
        console.error(
          `[MAM RPC] Production fail-closed (code=${rpcRes.rpcErrorCode}): blocking silent non-atomic fallback for workspace=${ws.id}`
        );
        return {
          allowed: false,
          newlyCounted: false,
          alreadyCounted: false,
          currentCount: getCurrentWorkspaceTotal(),
          mamLimit,
          reasonCode: 'rpc_error',
          reason: `Atomic capacity verification temporarily unavailable (${rpcRes.rpcErrorCode}). Please apply pending DB migration or retry shortly.`,
          memberMessage: 'This community is temporarily unable to verify member capacity. Please try again shortly.'
        };
      }
      console.warn(`[MAM RPC] Non-production fallback after RPC error (${rpcRes.rpcErrorCode}): ${rpcRes.rpcErrorMessage}`);
    } else if (rpcRes && !rpcRes.allowed) {
      recordWarningOnce(ws, monthKey, 100, rpcRes.currentCount, mamLimit, params.communityId);
      return {
        allowed: false,
        newlyCounted: false,
        alreadyCounted: false,
        currentCount: rpcRes.currentCount,
        mamLimit,
        reasonCode: 'cap_reached',
        reason: `Monthly Active Members limit reached (${rpcRes.currentCount}/${mamLimit}). Upgrade to Community Pro for up to 1,000 MAM.`,
        memberMessage: MEMBER_CAPACITY_MESSAGE,
        upgradeUrl: `/?tab=owner&section=pricing${
          params.communityId ? `&communityId=${encodeURIComponent(params.communityId)}` : ''
        }${parsedScope?.scopeKey ? `&scopeKey=${encodeURIComponent(parsedScope.scopeKey)}` : ''}`
      };
    } else if (rpcRes && rpcRes.alreadyCounted) {
      const existingCount = Math.max(getCurrentWorkspaceTotal(), rpcRes.currentCount || 0);
      return {
        allowed: true,
        newlyCounted: false,
        alreadyCounted: true,
        currentCount: existingCount,
        mamLimit
      };
    } else if (rpcRes && rpcRes.allowed && rpcRes.newlyCounted) {
      rpcCount = rpcRes.currentCount;
      rpcEntryId = rpcRes.entryId;
      rpcAuthorizedNew = true;
    }
  }

  const currentCount = getCurrentWorkspaceTotal();
  if (!rpcAuthorizedNew && currentCount >= mamLimit) {
    recordWarningOnce(ws, monthKey, 100, currentCount, mamLimit, params.communityId);
    return {
      allowed: false,
      newlyCounted: false,
      alreadyCounted: false,
      currentCount,
      mamLimit,
      reasonCode: 'cap_reached',
      reason: `Monthly Active Members limit reached (${currentCount}/${mamLimit}). Upgrade to Community Pro for up to 1,000 MAM.`,
      memberMessage: MEMBER_CAPACITY_MESSAGE,
      upgradeUrl: `/?tab=owner&section=pricing${
        params.communityId ? `&communityId=${encodeURIComponent(params.communityId)}` : ''
      }${parsedScope?.scopeKey ? `&scopeKey=${encodeURIComponent(parsedScope.scopeKey)}` : ''}`
    };
  }

  const safeIdPart = identityKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeScopePart = (canonicalScopeKey || 'default').replace(/[^a-zA-Z0-9_-]/g, '_');
  const deterministicMamId = `mam_${monthKey}_${safeScopePart}_${safeIdPart}`;
  const newEntry: MonthlyActiveMemberEntry = {
    id: rpcEntryId || deterministicMamId,
    workspaceId: ws.id,
    ownerUserId: ws.ownerUserId,
    monthKey,
    identityKey,
    userId: resolvedUserId,
    platform: params.platform,
    externalUserId: cleanExt,
    communityId: params.communityId,
    scopeKey: canonicalScopeKey,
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
  scopeKey?: string;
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
    scopeKey: params.scopeKey,
    userId: params.userId,
    platform: params.platform,
    externalUserId: params.externalUserId,
    explicitEnv: params.explicitEnv
  });
}

/**
 * Get active subscription record strictly scoped to the requested community, Discord server, or Telegram group.
 * Never overwrites other communities, servers, or groups owned by the same user.
 */
export function getCommunitySubscription(communityId: string, scopeKey?: string): CommunitySubscription {
  const db = getDatabase();
  if (!db.subscriptions) db.subscriptions = [];
  const comm = (db.communities || []).find((c) => c.id === communityId);
  const parsed = parseBillingScopeKey(communityId, scopeKey);
  const now = new Date();
  const nowIso = now.toISOString();
  const defaultYearEnd = new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString();

  if (parsed.scopeKey && parsed.externalId) {
    const exactScoped = db.subscriptions.find(
      (s) =>
        s.communityId === communityId &&
        (s.scopeKey === parsed.scopeKey ||
          (s.scopePlatform === parsed.platform && s.scopeExternalId === parsed.externalId))
    );
    if (exactScoped) {
      isSubscriptionProEffective(exactScoped);
      return exactScoped;
    }

    const foreignScoped = db.subscriptions.find(
      (s) =>
        s.communityId !== communityId &&
        (s.scopeKey === parsed.scopeKey ||
          (s.scopePlatform === parsed.platform && s.scopeExternalId === parsed.externalId))
    );
    if (foreignScoped) {
      return {
        id: `sub_denied_${parsed.platform}_${parsed.externalId}`,
        communityId,
        scopeKey: parsed.scopeKey,
        scopePlatform: parsed.platform,
        scopeExternalId: parsed.externalId,
        scopeLabel: 'Unauthorized Scope',
        tier: 'free',
        status: 'active',
        provider: 'manual',
        currentPeriodStart: nowIso,
        currentPeriodEnd: defaultYearEnd,
        cancelAtPeriodEnd: false,
        amountUsd: 0,
        currency: 'USD',
        billingInterval: 'month',
        createdAt: nowIso,
        updatedAt: nowIso
      };
    }

    const label =
      parsed.platform === 'discord'
        ? comm?.connectedDiscordServers?.find((s) => s.serverId === parsed.externalId)?.serverName ||
          (comm?.discordConfig?.serverId === parsed.externalId ? comm.discordConfig.serverName : undefined) ||
          `Discord Server (${parsed.externalId})`
        : comm?.connectedTelegramGroups?.find((g) => g.groupId === parsed.externalId)?.groupTitle ||
          (comm?.telegramConfig?.groupId === parsed.externalId ? comm.telegramConfig.groupTitle : undefined) ||
          `Telegram Group (${parsed.externalId})`;

    // Strict per-workspace isolation: every Discord server & Telegram group starts independent on Free ($0).
    const newScoped: CommunitySubscription = {
      id: `sub_${parsed.platform}_${parsed.externalId}`,
      communityId,
      scopeKey: parsed.scopeKey,
      scopePlatform: parsed.platform,
      scopeExternalId: parsed.externalId,
      scopeLabel: label,
      tier: 'free',
      status: 'active',
      provider: 'manual',
      currentPeriodStart: nowIso,
      currentPeriodEnd: defaultYearEnd,
      cancelAtPeriodEnd: false,
      amountUsd: 0,
      currency: 'USD',
      billingInterval: 'month',
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.subscriptions.push(newScoped);
    saveDatabase(db);
    return newScoped;
  }

  let sub = db.subscriptions.find(
    (s) => s.communityId === communityId && (!s.scopeKey || s.scopeKey === `community:${communityId}`)
  );
  if (sub) {
    isSubscriptionProEffective(sub);
    return sub;
  }

  // Strict per-workspace isolation: every community workspace starts independent on Free ($0).
  sub = {
    id: `sub_free_${communityId}`,
    communityId,
    scopeKey: `community:${communityId}`,
    scopePlatform: 'community',
    scopeLabel: comm?.name || communityId,
    tier: 'free',
    status: 'active',
    provider: 'manual',
    currentPeriodStart: nowIso,
    currentPeriodEnd: defaultYearEnd,
    cancelAtPeriodEnd: false,
    amountUsd: 0,
    currency: 'USD',
    billingInterval: 'month',
    createdAt: nowIso,
    updatedAt: nowIso
  };
  db.subscriptions.push(sub);
  saveDatabase(db);
  return sub;
}

/**
 * Enumerate every billing target (Communities, Discord Servers, Telegram Groups) owned by an owner,
 * each carrying its own independent tier, price, status, and MAM count.
 */
export function getBillingTargetsForOwner(
  ownerUserId: string,
  advertisedProPrice: number | null = null,
  currency: string = '',
  pricingMeta?: { billingInterval?: BillingInterval; billingType?: BillingType }
): BillingTargetSummary[] {
  const inv = getWorkspaceConnectionInventory(ownerUserId);
  const pauseState = getWorkspaceConnectionPauseState(ownerUserId);
  const targets: BillingTargetSummary[] = [];
  const monthKey = getCurrentMonthKey();
  const normalizedAdvCurrency = currency ? String(currency).toUpperCase() : '';

  const resolveHistoricalAmount = (tier: PlanTier, sub: CommunitySubscription): number | null => {
    if (tier !== 'pro') return 0;
    if (Number.isFinite(sub.amountUsd) && sub.amountUsd > 0) return sub.amountUsd;
    // Never substitute the current advertised plan price for a missing historical paid amount.
    return null;
  };

  for (const c of inv.communities) {
    const sub = getCommunitySubscription(c.id);
    const isPro = isSubscriptionProEffective(sub);
    const tier: PlanTier = isPro ? 'pro' : 'free';
    targets.push({
      scopeKey: `community:${c.id}`,
      platform: 'community',
      communityId: c.id,
      communityName: c.name,
      label: c.name,
      tier,
      status: sub.status,
      priceMonthlyUsd: resolveHistoricalAmount(tier, sub),
      advertisedAmount: advertisedProPrice,
      currency: tier === 'pro' ? (sub.paidCurrency || sub.currency || '') : (sub.paidCurrency || sub.currency || normalizedAdvCurrency),
      billingInterval: sub.billingInterval !== 'unknown' ? sub.billingInterval : pricingMeta?.billingInterval || 'unknown',
      billingType: sub.billingType || pricingMeta?.billingType || 'unknown',
      mamUsed: getScopedMamCount({ communityId: c.id, monthKey }),
      mamLimit: PLAN_DEFINITIONS[tier].maxMonthlyActiveMembers,
      cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
      currentPeriodEnd: sub.currentPeriodEnd,
      providerSubscriptionId: sub.providerSubscriptionId,
      connected: true,
      lastPaymentStatus: sub.lastPaymentStatus || (tier === 'pro' ? 'paid' : 'free'),
      lastPaymentAmountUsd: sub.amountUsd ?? (tier === 'pro' ? null : 0),
      lastPaymentMinorUnits: sub.paidAmountMinorUnits,
      lastPaymentCurrency: sub.paidCurrency || sub.currency
    });
  }

  for (const s of inv.discordServers) {
    const scopeKey = `discord:${s.serverId}`;
    const comm = inv.communities.find((c) => c.id === s.communityId);
    const connState = resolveAuthoritativeConnection(comm, 'discord', s.serverId);
    const sub = getCommunitySubscription(s.communityId, scopeKey);
    const isPro = isSubscriptionProEffective(sub);
    const tier: PlanTier = isPro ? 'pro' : 'free';
    targets.push({
      scopeKey,
      platform: 'discord',
      communityId: s.communityId,
      communityName: s.communityName,
      externalId: s.serverId,
      label: s.serverName,
      tier,
      status: sub.status,
      priceMonthlyUsd: resolveHistoricalAmount(tier, sub),
      advertisedAmount: advertisedProPrice,
      currency: tier === 'pro' ? (sub.paidCurrency || sub.currency || '') : (sub.paidCurrency || sub.currency || normalizedAdvCurrency),
      billingInterval: sub.billingInterval !== 'unknown' ? sub.billingInterval : pricingMeta?.billingInterval || 'unknown',
      billingType: sub.billingType || pricingMeta?.billingType || 'unknown',
      mamUsed: getScopedMamCount({ communityId: s.communityId, scopeKey, monthKey }),
      mamLimit: PLAN_DEFINITIONS[tier].maxMonthlyActiveMembers,
      cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
      currentPeriodEnd: sub.currentPeriodEnd,
      providerSubscriptionId: sub.providerSubscriptionId,
      paused: pauseState.pausedDiscordServerIds.includes(s.serverId),
      connected: connState.isConnected,
      lastPaymentStatus: sub.lastPaymentStatus || (tier === 'pro' ? 'paid' : 'free'),
      lastPaymentAmountUsd: sub.amountUsd ?? (tier === 'pro' ? null : 0),
      lastPaymentMinorUnits: sub.paidAmountMinorUnits,
      lastPaymentCurrency: sub.paidCurrency || sub.currency
    });
  }

  for (const g of inv.telegramGroups) {
    const scopeKey = `telegram:${g.groupId}`;
    const comm = inv.communities.find((c) => c.id === g.communityId);
    const connState = resolveAuthoritativeConnection(comm, 'telegram', g.groupId);
    const sub = getCommunitySubscription(g.communityId, scopeKey);
    const isPro = isSubscriptionProEffective(sub);
    const tier: PlanTier = isPro ? 'pro' : 'free';
    targets.push({
      scopeKey,
      platform: 'telegram',
      communityId: g.communityId,
      communityName: g.communityName,
      externalId: g.groupId,
      label: g.groupTitle,
      tier,
      status: sub.status,
      priceMonthlyUsd: resolveHistoricalAmount(tier, sub),
      advertisedAmount: advertisedProPrice,
      currency: tier === 'pro' ? (sub.paidCurrency || sub.currency || '') : (sub.paidCurrency || sub.currency || normalizedAdvCurrency),
      billingInterval: sub.billingInterval !== 'unknown' ? sub.billingInterval : pricingMeta?.billingInterval || 'unknown',
      billingType: sub.billingType || pricingMeta?.billingType || 'unknown',
      mamUsed: getScopedMamCount({ communityId: g.communityId, scopeKey, monthKey }),
      mamLimit: PLAN_DEFINITIONS[tier].maxMonthlyActiveMembers,
      cancelAtPeriodEnd: Boolean(sub.cancelAtPeriodEnd),
      currentPeriodEnd: sub.currentPeriodEnd,
      providerSubscriptionId: sub.providerSubscriptionId,
      paused: pauseState.pausedTelegramGroupIds.includes(g.groupId),
      connected: connState.isConnected,
      lastPaymentStatus: sub.lastPaymentStatus || (tier === 'pro' ? 'paid' : 'free'),
      lastPaymentAmountUsd: sub.amountUsd ?? (tier === 'pro' ? null : 0),
      lastPaymentMinorUnits: sub.paidAmountMinorUnits,
      lastPaymentCurrency: sub.paidCurrency || sub.currency
    });
  }

  return targets;
}

/**
 * Retrieve effective entitlements strictly for the selected community or server/group scope.
 */
export function getCommunityEntitlements(communityId: string, scopeKey?: string): PlanEntitlements & {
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
  const sub = getCommunitySubscription(communityId, scopeKey);
  const effectiveTier: PlanTier = isSubscriptionProEffective(sub) ? 'pro' : 'free';
  const plan = PLAN_DEFINITIONS[effectiveTier];

  const scopedMamUsed = getScopedMamCount({ communityId, scopeKey });

  if (comm?.ownerId) {
    const inv = getWorkspaceConnectionInventory(comm.ownerId);
    return {
      ...plan,
      subscription: sub,
      currentUsage: {
        membersCount: scopedMamUsed,
        discordServersCount: inv.discordServers.length,
        telegramGroupsCount: inv.telegramGroups.length,
        communitiesCount: inv.communities.length
      }
    };
  }

  return {
    ...plan,
    subscription: sub,
    currentUsage: {
      membersCount: scopedMamUsed,
      discordServersCount: comm?.discordConfig?.connected ? 1 : 0,
      telegramGroupsCount: comm?.telegramConfig?.connected ? 1 : 0,
      communitiesCount: 1
    }
  };
}

/**
 * Check whether a specific workspace (community, Discord server, or Telegram group) is allowed to perform an action.
 * Under independent per-workspace billing: connecting a new TG group / DC server / community always creates an
 * independent Free workspace, while MAM limits and Pro Studio features are strictly enforced per workspace.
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
    | 'community_shield_advanced'
    | 'experience_custom_challenges'
    | 'experience_team_competitions'
    | 'experience_custom_badges'
    | 'experience_advanced_analytics'
    | 'experience_export_reports',
  candidateId?: string,
  options?: { userId?: string; platform?: 'web' | 'telegram' | 'discord'; externalUserId?: string; scopeKey?: string }
): { allowed: boolean; reason?: string; memberMessage?: string; currentTier: PlanTier; upgradeUrl?: string } {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  const ownerUserId = comm?.ownerId;
  const entitlements = getCommunityEntitlements(communityId, options?.scopeKey);
  const effectiveTier = entitlements.tier;
  const isPro = effectiveTier === 'pro';

  const upgradeUrl = appendUrlParams('/?tab=owner&section=pricing', {
    communityId,
    scopeKey: options?.scopeKey
  });

  switch (feature) {
    case 'discord_server_connect':
    case 'telegram_group_connect':
    case 'create_community': {
      // Strict Policy: Max 1 Free Community Workspace per owner account.
      // Additional Telegram groups, Discord servers, or separate communities require their own
      // independent paid Community Pro subscription (never borrowed from another workspace).
      if (ownerUserId) {
        const requestedScope = options?.scopeKey?.trim();
        const { freeCount, targets } = countOwnerFreeWorkspaces(ownerUserId);
        const alreadyExists = requestedScope
          ? targets.some((t) => t.scopeKey === requestedScope)
          : false;
        if (!alreadyExists && !isPro && freeCount >= MAX_FREE_WORKSPACES_PER_OWNER) {
          return {
            allowed: false,
            currentTier: effectiveTier,
            upgradeUrl,
            reason: `Free workspace limit reached (${MAX_FREE_WORKSPACES_PER_OWNER} Free Community Workspace per owner account). Additional workspaces require their own independent Community Pro subscription.`
          };
        }
      }
      return { allowed: true, currentTier: effectiveTier };
    }

    case 'member_limit': {
      if (
        ownerUserId &&
        isAlreadyCountedWorkspaceMemberThisMonth({
          ownerUserId,
          communityId,
          scopeKey: options?.scopeKey,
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
          reason: `Workspace Monthly Active Members cap reached (${entitlements.currentUsage.membersCount}/${entitlements.maxMonthlyActiveMembers}). Upgrade this workspace to Community Pro for up to 1,000 MAM.`,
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
    case 'experience_custom_challenges':
    case 'experience_team_competitions':
    case 'experience_custom_badges':
    case 'experience_advanced_analytics':
    case 'experience_export_reports':
      if (!isPro) {
        const label =
          feature === 'advanced_trustgraph'
            ? 'Advanced TrustGraph mutual attestations require Community Pro for this server/community.'
            : feature === 'community_shield_advanced'
              ? 'Advanced Community Shield dispute appeals and tribunal resolution require Community Pro for this server/community.'
              : feature === 'advanced_analytics' || feature === 'experience_advanced_analytics' || feature === 'experience_export_reports'
                ? 'Advanced Analytics, retention insights, and CSV/JSON exports require Community Pro for this server/community.'
                : feature === 'experience_custom_challenges' || feature === 'experience_team_competitions'
                  ? 'Custom recurring Challenges and Team vs Team competitions require Community Pro.'
                  : feature === 'experience_custom_badges'
                    ? 'Custom community-branded Achievement Badges require Community Pro.'
                    : 'This feature requires Community Pro for the active server/community.';
        return {
          allowed: false,
          currentTier: 'free',
          upgradeUrl,
          reason: `${label} Upgrade in Owner Billing to unlock Pro capabilities.`,
          memberMessage: 'This feature is not currently enabled on this community plan. Please ask the community owner to enable it.'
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
  scopeKey?: string;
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
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === params.communityId);
  if (!comm) {
    throw new Error(`Community "${params.communityId}" not found`);
  }
  if (comm.ownerId && comm.ownerId !== params.ownerUserId) {
    throw new Error('Forbidden: only the community owner can create a checkout session');
  }
  const parsedScope = parseBillingScopeKey(params.communityId, params.scopeKey);
  if (parsedScope.scopeKey && parsedScope.externalId) {
    const connState = resolveAuthoritativeConnection(
      comm,
      parsedScope.platform as 'discord' | 'telegram',
      parsedScope.externalId
    );
    if (!connState.belongsToCommunity) {
      throw new Error(`Selected ${parsedScope.platform} target does not belong to community ${params.communityId}`);
    }
    if (!connState.isConnected) {
      throw new Error(
        `Cannot start checkout before the ${parsedScope.platform === 'discord' ? 'Discord server' : 'Telegram group'} connection is verified and active.`
      );
    }
  }

  const ws = getOwnerBillingWorkspace(params.ownerUserId);
  const planId = getWhopProPlanId(env);
  const baseCheckoutUrl = getWhopCheckoutUrl(env);
  const apiKey = getWhopApiKey(env);
  const allowDirectFallback = String(env.WHOP_ALLOW_DIRECT_CHECKOUT || '').toLowerCase() === 'true';

  if (!apiKey && !allowDirectFallback) {
    throw new Error(
      'Whop checkout is unavailable: WHOP_COMPANY_API_KEY is not configured. Configure WHOP_COMPANY_API_KEY (or explicitly set WHOP_ALLOW_DIRECT_CHECKOUT=true) to create correlated checkout sessions.'
    );
  }

  let resolvedUrl = appendUrlParams(baseCheckoutUrl, {
    custom_community_id: params.communityId,
    custom_scope_key: parsedScope.canonicalKey,
    custom_owner_id: params.ownerUserId,
    email: params.email || ''
  });
  let whopConfigId: string | undefined;

  const tempRecord = dbOperations.createPendingCheckout({
    communityId: params.communityId,
    scopeKey: parsedScope.canonicalKey,
    scopePlatform: parsedScope.platform,
    scopeExternalId: parsedScope.externalId,
    billingWorkspaceId: ws.id,
    ownerUserId: params.ownerUserId,
    userId: params.ownerUserId,
    planId,
    checkoutUrl: resolvedUrl
  });

  resolvedUrl = appendUrlParams(baseCheckoutUrl, {
    custom_community_id: params.communityId,
    custom_scope_key: parsedScope.canonicalKey,
    custom_owner_id: params.ownerUserId,
    checkout_id: tempRecord.id,
    billing_workspace_id: ws.id,
    email: params.email || ''
  });

  if (apiKey) {
    try {
      const client = new WhopClient({ token: apiKey });
      const created = await client.checkoutConfigurations.create({
        variant_id: planId,
        redirect_url:
          params.returnUrl ||
          `${env.APP_URL || ''}/?tab=owner&section=pricing&checkout=pending&scopeKey=${encodeURIComponent(
            parsedScope.canonicalKey
          )}`,
        metadata: {
          community_id: params.communityId,
          scope_key: parsedScope.canonicalKey,
          billing_workspace_id: ws.id,
          owner_user_id: params.ownerUserId,
          checkout_id: tempRecord.id
        }
      });
      if (!created?.purchase_url || !created?.id) {
        throw new Error('Whop checkout configuration response missing purchase_url or id');
      }
      resolvedUrl = created.purchase_url;
      whopConfigId = created.id;
    } catch (err) {
      // Fail explicitly when Whop API credentials are configured instead of silently falling back
      // to an uncorrelatable generic URL without metadata.
      const storedFail = (getDatabase().pendingCheckouts || []).find((c) => c.id === tempRecord.id);
      if (storedFail) {
        storedFail.status = 'invalidated';
        storedFail.invalidatedReason = `whop_checkout_create_failed: ${err instanceof Error ? err.message : String(err)}`;
        saveDatabase(getDatabase());
      }
      throw new Error(
        `Failed to create Whop checkout configuration: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  const stored = (getDatabase().pendingCheckouts || []).find((c) => c.id === tempRecord.id);
  if (stored) {
    stored.checkoutUrl = resolvedUrl;
    if (whopConfigId) stored.whopCheckoutConfigId = whopConfigId;
  }
  const targetSub = getCommunitySubscription(params.communityId, parsedScope.scopeKey);
  if (!isSubscriptionProEffective(targetSub)) {
    targetSub.status = 'pending_payment';
    targetSub.provider = 'whop';
    targetSub.providerPlanId = planId;
    if (whopConfigId) targetSub.providerCheckoutConfigId = whopConfigId;
    targetSub.lastPaymentStatus = 'pending';
    targetSub.updatedAt = new Date().toISOString();
  }
  saveDatabase(getDatabase());
  const persistRes = await persistDatabaseNow(env);
  if (!persistRes.ok) {
    if (stored) {
      stored.status = 'invalidated';
      stored.invalidatedReason = `pending_checkout_persist_failed: ${persistRes.error || 'database sync failed'}`;
      saveDatabase(getDatabase());
    }
    throw new Error(
      `Failed to persist pending checkout before redirect: ${persistRes.error || 'database sync failed'}`
    );
  }

  return {
    checkoutId: tempRecord.id,
    planId,
    checkoutUrl: resolvedUrl,
    expiresAt: tempRecord.expiresAt,
    whopCheckoutConfigId: whopConfigId
  };
}

/**
 * Idempotently update ONLY the targeted community, Discord server, or Telegram group subscription.
 * Strictly requires matching communityId AND canonical scopeKey — never mutates another tenant's subscription.
 */
export function applySubscriptionUpdate(params: {
  communityId: string;
  scopeKey?: string;
  ownerUserId?: string;
  provider: PaymentProvider;
  tier: PlanTier;
  status: SubscriptionStatus;
  providerSubscriptionId?: string;
  providerCustomerId?: string;
  providerPaymentId?: string;
  providerInvoiceId?: string;
  providerCheckoutConfigId?: string;
  providerPlanId?: string;
  lastVerifiedProviderState?: string;
  eventId?: string;
  currentPeriodStart?: string;
  currentPeriodEnd?: string;
  gracePeriodStart?: string;
  gracePeriodEnd?: string;
  cancelAtPeriodEnd?: boolean;
  cancelRequestedAt?: string;
  providerCanceledAt?: string;
  amountUsd?: number;
  paidAmountMinorUnits?: number;
  paidCurrency?: string;
  currency?: string;
  billingInterval?: BillingInterval;
  billingType?: BillingType;
  eventTimestamp?: string;
  paymentStatus?: PaymentStatus;
}): { success: boolean; subscription: CommunitySubscription; workspace?: BillingWorkspace } {
  const db = getDatabase();
  if (!db.subscriptions) db.subscriptions = [];
  const comm = (db.communities || []).find((c) => c.id === params.communityId);
  const ownerId = params.ownerUserId || comm?.ownerId;
  const parsed = parseBillingScopeKey(params.communityId, params.scopeKey);
  const now = new Date();
  const nowIso = now.toISOString();

  // STRICT TENANT ISOLATION: ALWAYS require s.communityId === params.communityId
  let sub = parsed.scopeKey
    ? db.subscriptions.find(
        (s) =>
          s.communityId === params.communityId &&
          (s.scopeKey === parsed.scopeKey ||
            (s.scopePlatform === parsed.platform && s.scopeExternalId === parsed.externalId))
      )
    : db.subscriptions.find(
        (s) =>
          s.communityId === params.communityId &&
          (!s.scopeKey || s.scopeKey === `community:${params.communityId}`)
      );

  const label = parsed.scopeKey && parsed.externalId
    ? resolveAuthoritativeConnection(comm, parsed.platform as 'discord' | 'telegram', parsed.externalId).label ||
      `${parsed.platform === 'discord' ? 'Discord Server' : 'Telegram Group'} (${parsed.externalId})`
    : comm?.name || params.communityId;

  const explicitCurrency = params.paidCurrency || params.currency;
  const normalizedCurrency = explicitCurrency ? explicitCurrency.toUpperCase() : undefined;

  if (!sub) {
    const resolvedInterval: BillingInterval =
      params.billingInterval || (params.billingType === 'one_time' ? 'one_time' : 'unknown');
    sub = {
      id: parsed.scopeKey
        ? `sub_${params.communityId}_${parsed.platform}_${parsed.externalId}`
        : `sub_${Date.now()}_${params.communityId}`,
      communityId: params.communityId,
      scopeKey: parsed.canonicalKey,
      scopePlatform: parsed.platform,
      scopeExternalId: parsed.externalId,
      scopeLabel: label,
      tier: params.tier,
      status: params.status,
      provider: params.provider,
      providerCustomerId: params.providerCustomerId,
      providerSubscriptionId: params.providerSubscriptionId,
      providerPaymentId: params.providerPaymentId,
      providerInvoiceId: params.providerInvoiceId,
      providerCheckoutConfigId: params.providerCheckoutConfigId,
      providerPlanId: params.providerPlanId,
      lastVerifiedProviderState: params.lastVerifiedProviderState,
      currentPeriodStart: params.currentPeriodStart || nowIso,
      currentPeriodEnd: params.currentPeriodEnd || '',
      gracePeriodStart: params.gracePeriodStart,
      gracePeriodEnd: params.gracePeriodEnd,
      cancelAtPeriodEnd: params.cancelAtPeriodEnd ?? false,
      cancelRequestedAt: params.cancelRequestedAt,
      providerCanceledAt: params.providerCanceledAt,
      canceledAt: params.status === 'canceled' ? nowIso : undefined,
      // Never invent $15 when amount wasn't provided by the payment event/caller
      amountUsd: params.amountUsd !== undefined ? params.amountUsd : 0,
      paidAmountMinorUnits: params.paidAmountMinorUnits,
      paidCurrency: normalizedCurrency,
      currency: normalizedCurrency || 'USD',
      billingInterval: resolvedInterval,
      billingType: params.billingType || (resolvedInterval === 'one_time' ? 'one_time' : 'unknown'),
      lastPaymentEventId: params.eventId,
      lastPaymentAt: params.eventId ? nowIso : undefined,
      lastPaymentEventAt: params.eventTimestamp || nowIso,
      lastPaymentStatus:
        params.paymentStatus ||
        (params.status === 'past_due' ? 'failed' : params.tier === 'pro' ? 'paid' : 'free'),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.subscriptions.push(sub);
  } else {
    const wasFree = sub.tier !== 'pro';
    sub.scopeKey = parsed.canonicalKey;
    sub.scopePlatform = parsed.platform;
    if (parsed.externalId) sub.scopeExternalId = parsed.externalId;
    sub.scopeLabel = label;
    sub.tier = params.tier;
    sub.status = params.status;
    sub.provider = params.provider;
    if (params.providerCustomerId) sub.providerCustomerId = params.providerCustomerId;
    if (params.providerSubscriptionId) sub.providerSubscriptionId = params.providerSubscriptionId;
    if (params.providerPaymentId) sub.providerPaymentId = params.providerPaymentId;
    if (params.providerInvoiceId) sub.providerInvoiceId = params.providerInvoiceId;
    if (params.providerCheckoutConfigId) sub.providerCheckoutConfigId = params.providerCheckoutConfigId;
    if (params.providerPlanId) sub.providerPlanId = params.providerPlanId;
    if (params.lastVerifiedProviderState) sub.lastVerifiedProviderState = params.lastVerifiedProviderState;
    if (params.currentPeriodStart) sub.currentPeriodStart = params.currentPeriodStart;
    if (params.currentPeriodEnd !== undefined) {
      sub.currentPeriodEnd = params.currentPeriodEnd;
    } else if (wasFree && params.tier === 'pro') {
      // Never inherit the placeholder Free +365d periodEnd onto a newly activated Pro subscription
      sub.currentPeriodEnd = '';
    }
    if ('gracePeriodStart' in params) sub.gracePeriodStart = params.gracePeriodStart;
    if ('gracePeriodEnd' in params) sub.gracePeriodEnd = params.gracePeriodEnd;
    if (params.cancelAtPeriodEnd !== undefined) sub.cancelAtPeriodEnd = params.cancelAtPeriodEnd;
    if (params.cancelRequestedAt !== undefined) sub.cancelRequestedAt = params.cancelRequestedAt;
    if (params.providerCanceledAt !== undefined) sub.providerCanceledAt = params.providerCanceledAt;
    if (params.status !== 'canceled') sub.canceledAt = undefined;
    else if (!sub.canceledAt) sub.canceledAt = nowIso;
    if (params.eventId) sub.lastPaymentEventId = params.eventId;
    if (params.eventId || params.paymentStatus === 'paid') sub.lastPaymentAt = nowIso;
    if (params.eventTimestamp) sub.lastPaymentEventAt = params.eventTimestamp;
    if (params.paymentStatus) sub.lastPaymentStatus = params.paymentStatus;
    else if (params.status === 'past_due') sub.lastPaymentStatus = 'failed';
    else if (params.tier === 'pro' && params.status === 'active') sub.lastPaymentStatus = 'paid';
    // Preserve historical paid amount if caller did not supply a new amount!
    if (params.amountUsd !== undefined) sub.amountUsd = params.amountUsd;
    if (params.paidAmountMinorUnits !== undefined) sub.paidAmountMinorUnits = params.paidAmountMinorUnits;
    if (normalizedCurrency) {
      sub.currency = normalizedCurrency;
      sub.paidCurrency = normalizedCurrency;
    }
    if (params.billingInterval) sub.billingInterval = params.billingInterval;
    if (params.billingType) sub.billingType = params.billingType;
    sub.updatedAt = nowIso;
    if (!sub.currentPeriodStart) sub.currentPeriodStart = nowIso;
  }

  let ws: BillingWorkspace | undefined;
  if (ownerId) {
    ws = getOwnerBillingWorkspace(ownerId);
    refreshWorkspaceAggregateTier(ownerId);
  }

  if (!db.auditLogs) db.auditLogs = [];
  db.auditLogs.unshift({
    id: `aud_sub_${Date.now()}`,
    communityId: params.communityId,
    actorId: 'system_billing',
    action: `subscription_${params.tier}_${params.status}`,
    details: `Subscription ${parsed.canonicalKey} (${label}) updated to ${params.tier.toUpperCase()} (${params.status}${
      sub.cancelAtPeriodEnd ? ', cancel at period end' : ''
    }) via ${params.provider}`,
    timestamp: nowIso
  });

  saveDatabase(db);
  return { success: true, subscription: sub, workspace: ws };
}

/**
 * Graceful downgrade for ONLY the targeted community/server/group without deleting data
 * and without touching sibling communities/servers/groups.
 */
export function downgradeToFree(
  communityId: string,
  reason = 'subscription_cancelled',
  options?: {
    cancelAtPeriodEnd?: boolean;
    currentPeriodEnd?: string;
    ownerUserId?: string;
    scopeKey?: string;
    eventId?: string;
    eventTimestamp?: string;
    paymentStatus?: PaymentStatus;
    providerCanceledAt?: string;
    cancelRequestedAt?: string;
  }
): CommunitySubscription {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  const ownerId = options?.ownerUserId || comm?.ownerId;
  const parsed = parseBillingScopeKey(communityId, options?.scopeKey);
  const nowIso = new Date().toISOString();

  const keepPaidThrough =
    Boolean(options?.cancelAtPeriodEnd) &&
    Boolean(options?.currentPeriodEnd) &&
    new Date(options!.currentPeriodEnd!) > new Date();

  const sub = getCommunitySubscription(communityId, parsed.scopeKey);
  const applyDowngrade = (target: CommunitySubscription) => {
    target.tier = keepPaidThrough ? 'pro' : 'free';
    target.status =
      options?.paymentStatus === 'refunded' || options?.paymentStatus === 'disputed'
        ? 'canceled'
        : keepPaidThrough
          ? 'canceled'
          : 'expired';
    if (reason.toLowerCase().includes('cancel')) {
      target.status = 'canceled';
    }
    target.cancelAtPeriodEnd = keepPaidThrough;
    target.canceledAt = nowIso;
    if (options?.providerCanceledAt) target.providerCanceledAt = options.providerCanceledAt;
    if (options?.cancelRequestedAt) target.cancelRequestedAt = options.cancelRequestedAt;
    target.gracePeriodStart = undefined;
    target.gracePeriodEnd = undefined;
    if (options?.currentPeriodEnd) target.currentPeriodEnd = options.currentPeriodEnd;
    if (options?.eventId) target.lastPaymentEventId = options.eventId;
    if (options?.eventTimestamp) target.lastPaymentEventAt = options.eventTimestamp;
    if (options?.paymentStatus) target.lastPaymentStatus = options.paymentStatus;
    else if (!keepPaidThrough) target.lastPaymentStatus = 'free';
    target.updatedAt = nowIso;
  };
  applyDowngrade(sub);

  if (ownerId) {
    refreshWorkspaceAggregateTier(ownerId);
  }

  if (!db.auditLogs) db.auditLogs = [];
  db.auditLogs.unshift({
    id: `aud_downgrade_${Date.now()}`,
    communityId,
    actorId: 'system_billing',
    action: keepPaidThrough ? 'subscription_cancel_at_period_end' : 'subscription_downgrade_free',
    details: keepPaidThrough
      ? `Target ${parsed.canonicalKey} scheduled to cancel at period end (${sub.currentPeriodEnd}). Reason: ${reason}`
      : `Target ${parsed.canonicalKey} downgraded cleanly to Free plan. All data preserved. Sibling workspaces untouched. Reason: ${reason}`,
    timestamp: nowIso
  });

  saveDatabase(db);
  return sub;
}

/**
 * Retrieve payment/webhook history strictly scoped to a single tenant+workspace
 * (ALWAYS requires ev.communityId === communityId AND matching scopeKey).
 * Deduplicates by (provider, eventId) and formats amounts using currency minor-unit rules.
 */
export function getScopedPaymentHistory(communityId: string, scopeKey?: string): PaymentHistoryItem[] {
  const db = getDatabase();
  const parsed = parseBillingScopeKey(communityId, scopeKey);
  const events = db.webhookEvents || [];
  const seenKeys = new Set<string>();
  const items: PaymentHistoryItem[] = [];

  for (const ev of events) {
    // STRICT TENANT ISOLATION: NEVER leak another community's webhook event even if scopeKey matches!
    if (ev.communityId !== communityId) continue;

    const evScopeRaw =
      ev.scopeKey ||
      ev.payload?.scope_key ||
      ev.payload?.data?.metadata?.scope_key ||
      ev.payload?.metadata?.scope_key ||
      ev.payload?.data?.custom_fields?.scope_key ||
      undefined;
    const evScope = evScopeRaw ? String(evScopeRaw).trim() : undefined;

    const matchesScope = parsed.scopeKey
      ? evScope === parsed.scopeKey
      : !evScope || evScope === `community:${communityId}`;
    if (!matchesScope) continue;

    const dedupKey = `${ev.provider}::${ev.eventId}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    const eventType = String(ev.eventType || '').toLowerCase();
    let status: PaymentStatus = ev.paymentStatus || 'pending';
    if (!ev.paymentStatus) {
      if (eventType.includes('refund')) status = 'refunded';
      else if (eventType.includes('dispute')) status = 'disputed';
      else if (eventType.includes('fail') || eventType.includes('past_due')) status = 'failed';
      else if (
        eventType.includes('succeeded') ||
        eventType.includes('paid') ||
        eventType.includes('went_valid') ||
        eventType.includes('activated') ||
        eventType.includes('renewed')
      ) {
        status = 'paid';
      } else {
        status = 'free';
      }
    }

    let category: PaymentHistoryItem['category'] = 'subscription';
    if (status === 'refunded' || eventType.includes('refund')) category = 'refund';
    else if (status === 'disputed' || eventType.includes('dispute')) category = 'dispute';
    else if (status === 'failed' || eventType.includes('fail') || eventType.includes('past_due')) category = 'failed';
    else if (status === 'pending') category = 'pending';
    else if (eventType.startsWith('payment.') || eventType.startsWith('invoice.') || status === 'paid') category = 'payment';

    const currency = String(ev.currency || ev.payload?.data?.currency || 'USD').toUpperCase();
    const decimals = ev.currencyDecimals ?? getCurrencyDecimals(currency);
    let minorUnits: number | null =
      typeof ev.amountMinorUnits === 'number' && Number.isFinite(ev.amountMinorUnits)
        ? Math.round(ev.amountMinorUnits)
        : null;
    let decimalAmount: number | null = null;
    if (minorUnits !== null) {
      decimalAmount = Number((minorUnits / Math.pow(10, decimals)).toFixed(decimals));
    } else if (typeof ev.amountUsd === 'number' && Number.isFinite(ev.amountUsd)) {
      decimalAmount = Number(ev.amountUsd.toFixed(decimals));
      minorUnits = Math.round(decimalAmount * Math.pow(10, decimals));
    }

    items.push({
      id: ev.id,
      eventId: ev.eventId,
      eventType: ev.eventType,
      category,
      provider: ev.provider,
      communityId: ev.communityId,
      scopeKey: evScope || parsed.canonicalKey,
      status,
      amountUsd: currency === 'USD' || currency === 'WHOP_USD' ? decimalAmount : null,
      amountMinorUnits: minorUnits,
      decimalAmount,
      formattedAmount: decimalAmount !== null ? formatMoney(decimalAmount, currency) : '—',
      currency,
      providerPaymentId: ev.providerPaymentId,
      providerSubscriptionId: ev.providerSubscriptionId,
      occurredAt: ev.processedAt || ev.receivedAt,
      note: ev.error || undefined
    });
  }

  return items.sort((a, b) => (Date.parse(b.occurredAt) || 0) - (Date.parse(a.occurredAt) || 0));
}

/**
 * Cancel ONLY the targeted workspace subscription (never touches sibling TG groups / DC servers).
 * NEVER claims Whop auto-renewal is stopped or irreversibly downgrades when the remote API call fails
 * or when WHOP_COMPANY_API_KEY is missing!
 */
export async function cancelScopedSubscription(params: {
  communityId: string;
  scopeKey?: string;
  ownerUserId: string;
  explicitEnv?: CloudflareEnv;
}): Promise<{
  success: boolean;
  cancelOutcome: 'whop_confirmed' | 'provider_failed' | 'no_api_key_pending_reconciliation' | 'local_only';
  subscription: CommunitySubscription;
  whopCanceledRemotely: boolean;
  message: string;
  error?: string;
}> {
  const env = getRuntimeEnv(params.explicitEnv);
  const parsed = parseBillingScopeKey(params.communityId, params.scopeKey);
  const sub = getCommunitySubscription(params.communityId, parsed.scopeKey);
  const apiKey = getWhopApiKey(env);
  const nowIso = new Date().toISOString();
  const periodEndFuture = Boolean(sub.currentPeriodEnd && new Date(sub.currentPeriodEnd) > new Date());

  if (sub.provider === 'whop' && sub.providerSubscriptionId) {
    if (!apiKey) {
      // Do NOT irreversibly claim cancellation completed remotely when no API key is configured!
      sub.cancelRequestedAt = nowIso;
      sub.lastVerifiedProviderState = 'cancel_requested_no_api_key';
      sub.updatedAt = nowIso;
      saveDatabase(getDatabase());
      return {
        success: false,
        cancelOutcome: 'no_api_key_pending_reconciliation',
        subscription: sub,
        whopCanceledRemotely: false,
        error: 'WHOP_COMPANY_API_KEY is not configured; remote auto-renewal could not be canceled automatically.',
        message:
          'Cancellation request recorded locally, but auto-renewal has NOT been stopped on Whop because WHOP_COMPANY_API_KEY is missing. Cancel in Whop Hub or configure the API key.'
      };
    }

    try {
      const client = new WhopClient({ token: apiKey });
      const membershipsApi = (client as any).memberships;
      if (!membershipsApi || typeof membershipsApi.cancel !== 'function') {
        throw new Error('Whop SDK memberships.cancel endpoint is unavailable');
      }
      await membershipsApi.cancel({
        id: sub.providerSubscriptionId,
        cancel_at_period_end: periodEndFuture
      });
    } catch (err: any) {
      const errMsg = err?.message || String(err);
      sub.cancelRequestedAt = nowIso;
      sub.lastVerifiedProviderState = `cancel_failed: ${errMsg}`;
      sub.updatedAt = nowIso;
      saveDatabase(getDatabase());
      return {
        success: false,
        cancelOutcome: 'provider_failed',
        subscription: sub,
        whopCanceledRemotely: false,
        error: errMsg,
        message: `Whop API cancellation failed (${errMsg}). Your subscription remains active on Whop — do not assume auto-renewal is stopped.`
      };
    }

    const updated = downgradeToFree(params.communityId, 'owner_requested_cancel', {
      cancelAtPeriodEnd: periodEndFuture && sub.tier === 'pro',
      currentPeriodEnd: sub.currentPeriodEnd,
      ownerUserId: params.ownerUserId,
      scopeKey: parsed.scopeKey,
      cancelRequestedAt: nowIso,
      providerCanceledAt: nowIso
    });
    return {
      success: true,
      cancelOutcome: 'whop_confirmed',
      subscription: updated,
      whopCanceledRemotely: true,
      message: `Subscription for ${parsed.canonicalKey} canceled on Whop${
        periodEndFuture ? ` (paid-through access until ${updated.currentPeriodEnd})` : ''
      } without affecting any other workspace.`
    };
  }

  // Non-Whop or local subscription without remote membership ID
  const updated = downgradeToFree(params.communityId, 'owner_requested_cancel', {
    cancelAtPeriodEnd: periodEndFuture && sub.tier === 'pro',
    currentPeriodEnd: sub.currentPeriodEnd,
    ownerUserId: params.ownerUserId,
    scopeKey: parsed.scopeKey,
    cancelRequestedAt: nowIso
  });

  return {
    success: true,
    cancelOutcome: 'local_only',
    subscription: updated,
    whopCanceledRemotely: false,
    message: `Subscription for ${parsed.canonicalKey} canceled locally without affecting any other workspace.`
  };
}

export function createOrGetReferral(params: {
  communityId?: string;
  referrerUserId: string;
  targetType: 'platform' | 'community' | 'challenge' | 'request' | 'task' | 'passport';
  targetId?: string;
}): ReferralRecord {
  const db = getDatabase();
  if (!db.referrals) db.referrals = [];
  const normalizedCommId = params.communityId?.trim() || 'platform';

  const existing = db.referrals.find(
    (r) =>
      r.communityId === normalizedCommId &&
      r.referrerUserId === params.referrerUserId &&
      r.targetType === params.targetType &&
      (r.targetId || '') === (params.targetId || '')
  );

  if (existing) return existing;

  const referralCode = `ref_${params.targetType.slice(0, 3)}_${Math.random().toString(36).substring(2, 9)}`;
  const record: ReferralRecord = {
    id: `rec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    referralCode,
    communityId: normalizedCommId,
    referrerUserId: params.referrerUserId,
    targetType: params.targetType,
    targetId: params.targetId,
    convertedUserIds: [],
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
): { success: boolean; referral?: ReferralRecord; duplicate?: boolean; selfReferral?: boolean } {
  const db = getDatabase();
  if (!db.referrals) db.referrals = [];

  const referral = db.referrals.find((r) => r.referralCode === referralCode);
  if (!referral) return { success: false };

  if (eventType === 'click') {
    referral.clicksCount += 1;
    referral.lastClickedAt = new Date().toISOString();
  } else if (eventType === 'conversion') {
    if (referredUserId && referredUserId === referral.referrerUserId) {
      return { success: false, referral, selfReferral: true };
    }
    if (!referral.convertedUserIds) referral.convertedUserIds = [];
    if (referredUserId && referral.convertedUserIds.includes(referredUserId)) {
      return { success: true, referral, duplicate: true };
    }
    referral.conversionsCount += 1;
    if (referredUserId) {
      referral.referredUserId = referredUserId;
      referral.convertedUserIds.push(referredUserId);
    }
  }

  saveDatabase(db);
  return { success: true, referral };
}
