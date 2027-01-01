// Community OS — Plan Tier Constants and Entitlement Definitions (Universal / Client-Safe)
import { PlanTier, PlanEntitlements } from './types';
import { getRuntimeEnv, CloudflareEnv } from './env';

export function getWhopCheckoutUrl(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  return (
    env.WHOP_PURCHASE_URL ||
    env.NEXT_PUBLIC_WHOP_CHECKOUT_URL ||
    'https://whop.com/checkout/plan_EnLTk9EEABS5m'
  );
}

export function getWhopProPlanId(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  return env.WHOP_PRO_PLAN_ID || 'plan_EnLTk9EEABS5m';
}

export function getWhopApiKey(explicitEnv?: CloudflareEnv): string {
  const env = getRuntimeEnv(explicitEnv);
  return String(env.WHOP_COMPANY_API_KEY || env.WHOP_API_KEY || '').trim();
}

export const WHOP_PRO_CHECKOUT_URL =
  typeof process !== 'undefined' && process.env?.WHOP_PURCHASE_URL
    ? process.env.WHOP_PURCHASE_URL
    : 'https://whop.com/checkout/plan_EnLTk9EEABS5m';

export const WHOP_PRO_PRODUCT_URL =
  typeof process !== 'undefined' && process.env?.WHOP_PRODUCT_URL
    ? process.env.WHOP_PRODUCT_URL
    : 'https://whop.com/baha-1a44/community-os-pro';

/** Unverified fallback price used only when live Whop API credentials are absent. Never claimed as verified live Whop pricing. */
export const PRO_PLAN_PRICE_USD = 15;
/** Strict per-workspace billing: every paid or free subscription covers exactly 1 Workspace. */
export const MAX_FREE_WORKSPACES_PER_OWNER = 1;
export const MAX_COMMUNITIES_FREE = 1;
export const MAX_COMMUNITIES_PRO = 1;
/** Grace period length in days applied to an already-active Pro subscription experiencing a failed renewal payment. */
export const PAST_DUE_GRACE_PERIOD_DAYS = 7;

/** ISO 4217 minor-unit decimal precision for currency normalization without heuristic guessing. */
const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'
]);
const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

export function getCurrencyDecimals(currency?: string | null): number {
  const code = String(currency || 'USD').trim().toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(code)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(code)) return 3;
  return 2;
}

export function formatMoney(decimalAmount: number, currency: string = 'USD'): string {
  const code = String(currency || 'USD').trim().toUpperCase();
  const decimals = getCurrencyDecimals(code);
  const rounded = Number(decimalAmount.toFixed(decimals));
  if (code === 'USD' || code === 'WHOP_USD') {
    return `$${rounded.toFixed(decimals)}`;
  }
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(rounded);
  } catch {
    return `${rounded.toFixed(decimals)} ${code}`;
  }
}

export function formatBillingIntervalSuffix(
  billingType?: 'renewal' | 'one_time' | 'unknown',
  billingInterval?: 'month' | 'year' | 'one_time' | 'unknown',
  billingPeriodDays?: number | null
): string {
  if (billingType === 'one_time' || billingInterval === 'one_time') return ' one-time';
  if (billingInterval === 'year') return '/yr';
  if (billingInterval === 'month') return '/mo';
  if (typeof billingPeriodDays === 'number' && Number.isFinite(billingPeriodDays) && billingPeriodDays > 0) {
    if (billingPeriodDays >= 360 && billingPeriodDays <= 370) return '/yr';
    if (billingPeriodDays >= 28 && billingPeriodDays <= 31) return '/mo';
    return `/${billingPeriodDays}d`;
  }
  return '';
}

/**
 * Static workspace plan definitions (STRICT PER-WORKSPACE INDEPENDENT BILLING):
 * Every Telegram group, Discord server, and community operates as an independent workspace
 * with its own subscription, entitlements, MAM count, payment history, and renewal.
 * Each subscription covers exactly 1 Workspace (maxCommunities = 1, maxTelegramGroups = 1, maxDiscordServers = 1).
 * 1. FREE ($0):
 *    - 100 Monthly Active Members (MAM) per workspace
 *    - Core platform & bot features, "Powered by Community OS" badge
 * 2. COMMUNITY PRO (live pricing fetched from Whop SDK @ plan_EnLTk9EEABS5m; fallback marked fallback_unverified):
 *    - 1,000 Monthly Active Members (MAM) per workspace
 *    - Scheduled publishing, automations, analytics/TrustGraph/Shield, custom branding (badge removed)
 *    - API keys, outbound webhooks, CSV exports, audit logs, advanced workflows/permissions
 * All members remain free ($0). Only workspace owners pay when upgrading a specific workspace.
 */
export const PLAN_DEFINITIONS: Record<PlanTier, PlanEntitlements> = {
  free: {
    tier: 'free',
    name: 'Free Starter',
    priceMonthlyUsd: 0,
    priceSource: 'fixed_free',
    currency: 'USD',
    billingInterval: 'month',
    billingType: 'unknown',
    maxMonthlyActiveMembers: 100,
    maxDiscordServers: 1,
    maxTelegramGroups: 1,
    maxCommunities: MAX_COMMUNITIES_FREE,
    advancedAutomations: false,
    scheduledPublishing: false,
    advancedAnalytics: false,
    advancedTrustGraph: false,
    communityShieldAdvanced: false,
    customBranding: false,
    apiWebhooksAuditLogs: false,
    advancedWorkflowsPermissions: false,
    showPoweredByBadge: true,
    customChallenges: false,
    customBadges: false,
    advancedGamificationAnalytics: false
  },
  pro: {
    tier: 'pro',
    name: 'Community Pro',
    priceMonthlyUsd: PRO_PLAN_PRICE_USD,
    priceSource: 'fallback_unverified',
    currency: 'USD',
    billingInterval: 'unknown',
    billingType: 'unknown',
    maxMonthlyActiveMembers: 1000,
    maxDiscordServers: 1,
    maxTelegramGroups: 1,
    maxCommunities: MAX_COMMUNITIES_PRO,
    advancedAutomations: true,
    scheduledPublishing: true,
    advancedAnalytics: true,
    advancedTrustGraph: true,
    communityShieldAdvanced: true,
    customBranding: true,
    apiWebhooksAuditLogs: true,
    advancedWorkflowsPermissions: true,
    showPoweredByBadge: false,
    customChallenges: true,
    customBadges: true,
    advancedGamificationAnalytics: true
  }
};

export type PlanCatalogPlatform = 'community' | 'telegram' | 'discord';

export interface PlanCatalogEntry {
  catalogKey: `${PlanCatalogPlatform}_${PlanTier}`;
  platform: PlanCatalogPlatform;
  tier: PlanTier;
  planId: string | null;
  productId: string | null;
  variantId: string | null;
  amount: number | null;
  currency: string | null;
  billingType: 'renewal' | 'one_time' | 'unknown';
  billingInterval: 'month' | 'year' | 'one_time' | 'unknown';
  priceSource: 'fixed_free' | 'whop_live' | 'unavailable';
  checkoutAvailability: 'not_applicable' | 'requires_whop_api_key';
  entitlements: PlanEntitlements;
  quotas: {
    maxMonthlyActiveMembers: number;
    maxCommunitiesPerSubscription: number;
    maxFreeWorkspacesPerOwner: number;
    maxTelegramGroupsPerSubscription: number;
    maxDiscordServersPerSubscription: number;
  };
}

/**
 * Central Plan Catalog — Single source of truth for platform/tier metadata, entitlements, and quotas.
 * Paid Pro entries intentionally leave `amount`/`currency` as `null` until fetched live from Whop SDK;
 * hardcoded $15 fallback values are never advertised here as live purchasable prices.
 */
export function getPlanCatalog(explicitEnv?: CloudflareEnv): Record<`${PlanCatalogPlatform}_${PlanTier}`, PlanCatalogEntry> {
  const env = getRuntimeEnv(explicitEnv);
  const envAny = env as Record<string, string | undefined>;
  const communityProPlanId = String(env.WHOP_PRO_PLAN_ID || '').trim() || getWhopProPlanId(env) || null;
  const communityProProductId = String(env.WHOP_PRO_PRODUCT_ID || '').trim() || null;
  // Separate platform products must ONLY be reported when explicitly configured in env.
  // Do NOT fabricate independent Telegram/Discord Whop products from community-os-pro.
  const telegramProPlanId = String(envAny.WHOP_TELEGRAM_PRO_PLAN_ID || '').trim() || null;
  const discordProPlanId = String(envAny.WHOP_DISCORD_PRO_PLAN_ID || '').trim() || null;
  const telegramProProductId = String(envAny.WHOP_TELEGRAM_PRO_PRODUCT_ID || '').trim() || null;
  const discordProProductId = String(envAny.WHOP_DISCORD_PRO_PRODUCT_ID || '').trim() || null;

  const makeEntry = (platform: PlanCatalogPlatform, tier: PlanTier): PlanCatalogEntry => {
    const ent = PLAN_DEFINITIONS[tier];
    const isFree = tier === 'free';
    const planId = isFree
      ? null
      : platform === 'telegram'
        ? telegramProPlanId
        : platform === 'discord'
          ? discordProPlanId
          : communityProPlanId;
    const productId = isFree
      ? null
      : platform === 'telegram'
        ? telegramProProductId
        : platform === 'discord'
          ? discordProProductId
          : communityProProductId;
    return {
      catalogKey: `${platform}_${tier}`,
      platform,
      tier,
      planId,
      productId,
      variantId: planId,
      amount: isFree ? 0 : null,
      currency: isFree ? 'USD' : null,
      billingType: isFree ? 'unknown' : 'unknown',
      billingInterval: isFree ? 'month' : 'unknown',
      priceSource: isFree ? 'fixed_free' : 'unavailable',
      checkoutAvailability: isFree ? 'not_applicable' : 'requires_whop_api_key',
      entitlements: isFree
        ? { ...ent, priceSource: 'fixed_free' }
        : { ...ent, priceMonthlyUsd: 0, priceSource: 'unavailable' },
      quotas: {
        maxMonthlyActiveMembers: ent.maxMonthlyActiveMembers,
        maxCommunitiesPerSubscription: ent.maxCommunities,
        maxFreeWorkspacesPerOwner: MAX_FREE_WORKSPACES_PER_OWNER,
        maxTelegramGroupsPerSubscription: ent.maxTelegramGroups,
        maxDiscordServersPerSubscription: ent.maxDiscordServers
      }
    };
  };

  return {
    community_free: makeEntry('community', 'free'),
    community_pro: makeEntry('community', 'pro'),
    telegram_free: makeEntry('telegram', 'free'),
    telegram_pro: makeEntry('telegram', 'pro'),
    discord_free: makeEntry('discord', 'free'),
    discord_pro: makeEntry('discord', 'pro')
  };
}

export function getPlanCatalogEntry(
  platform: PlanCatalogPlatform,
  tier: PlanTier,
  explicitEnv?: CloudflareEnv
): PlanCatalogEntry {
  const catalog = getPlanCatalog(explicitEnv);
  return catalog[`${platform}_${tier}`];
}

export function getHonestWhopCatalogMapping(explicitEnv?: CloudflareEnv) {
  const catalog = getPlanCatalog(explicitEnv);
  return (Object.values(catalog) as PlanCatalogEntry[]).map((entry) => ({
    catalogKey: entry.catalogKey,
    platform: entry.platform,
    tier: entry.tier,
    planId: entry.planId,
    productId: entry.productId,
    status:
      entry.tier === 'free'
        ? 'free_active'
        : entry.planId
          ? 'plan_id_set_price_requires_whop_api'
          : 'not_configured',
    priceSource: entry.priceSource,
    amount: entry.amount
  }));
}


