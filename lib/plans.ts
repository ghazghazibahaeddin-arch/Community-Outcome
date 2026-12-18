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
export const MAX_COMMUNITIES_FREE = 1;
export const MAX_COMMUNITIES_PRO = 10;

/**
 * Static workspace plan definitions matching the exact specification:
 * 1. FREE ($0):
 *    - 100 Monthly Active Members (MAM) across owner workspace
 *    - 1 Telegram group, 1 Discord server, 1 community
 *    - Core platform & bot features, "Powered by Community OS" badge
 * 2. COMMUNITY PRO (live pricing fetched from Whop SDK @ plan_EnLTk9EEABS5m; fallback marked fallback_unverified):
 *    - 1,000 Monthly Active Members (MAM) across owner workspace
 *    - 5 Telegram groups, 5 Discord servers, up to 10 communities (unified or separate mode)
 *    - Scheduled publishing, automations, analytics/TrustGraph/Shield, custom branding (badge removed)
 *    - API keys, outbound webhooks, CSV exports, audit logs, advanced workflows/permissions
 * All members remain free. Only community owners pay.
 */
export const PLAN_DEFINITIONS: Record<PlanTier, PlanEntitlements> = {
  free: {
    tier: 'free',
    name: 'Free Starter',
    priceMonthlyUsd: 0,
    priceSource: 'fallback_unverified',
    currency: 'USD',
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
    maxMonthlyActiveMembers: 1000,
    maxDiscordServers: 5,
    maxTelegramGroups: 5,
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
