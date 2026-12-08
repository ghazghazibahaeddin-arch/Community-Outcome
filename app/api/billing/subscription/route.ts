import { NextRequest, NextResponse } from 'next/server';
import {
  getCommunitySubscription,
  getCommunityEntitlements,
  getBillingWorkspaceSummary,
  getWhopPlanPricing,
  createWhopCheckoutSession,
  verifyCommunityEntitlement,
  PLAN_DEFINITIONS
} from '@/lib/services/subscriptionService';
import {
  getWhopApiKey,
  getWhopCheckoutUrl,
  getWhopProPlanId,
  WHOP_PRO_PRODUCT_URL
} from '@/lib/plans';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { safeParseJsonBody } from '@/lib/services/validation';
import { resolveRuntimeEnvAsync } from '@/lib/env';

/**
 * GET /api/billing/subscription?communityId=comm_devforge
 * Returns live Whop pricing (via @whop/sdk when configured), workspace summary,
 * active subscription tier, limits, entitlement breakdown, and Whop checkout URL.
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const requestedCommunityId = String(url.searchParams.get('communityId') || '').trim();

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    const pricing = await getWhopPlanPricing(env);
    const baseCheckoutUrl = pricing.checkoutUrl || getWhopCheckoutUrl(env);
    const providerConfigured = Boolean(getWhopApiKey(env) || env.WHOP_WEBHOOK_SECRET);

    const dynamicPlans = {
      free: { ...PLAN_DEFINITIONS.free, priceSource: 'fixed_free' as const },
      pro: {
        ...PLAN_DEFINITIONS.pro,
        priceMonthlyUsd: pricing.priceMonthlyUsd,
        currency: pricing.currency,
        priceSource: pricing.priceSource
      }
    };

    if (requestedCommunityId === 'comm_preview') {
      return NextResponse.json({
        success: true,
        communityId: 'comm_preview',
        isOwner: false,
        userRole: 'guest',
        subscription: null,
        entitlements: null,
        pricing,
        workspaceSummary: null,
        ownedCommunities: [],
        plans: dynamicPlans,
        checkout: {
          provider: 'whop',
          planId: pricing.planId,
          priceMonthlyUsd: pricing.priceMonthlyUsd,
          currency: pricing.currency,
          formattedPrice: pricing.formattedPrice,
          priceSource: pricing.priceSource,
          productName: 'Community OS Pro',
          productUrl: WHOP_PRO_PRODUCT_URL,
          checkoutUrl: baseCheckoutUrl,
          providerConfigured
        }
      });
    }

    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const db = getDatabase();
    const ownedCommunities = (db.communities || []).filter((c) => c.ownerId === authUser.id);
    const resolvedCommunityId =
      requestedCommunityId && requestedCommunityId !== 'workspace'
        ? requestedCommunityId
        : ownedCommunities[0]?.id || '';

    if (!resolvedCommunityId) {
      const workspaceSummary = getBillingWorkspaceSummary(authUser.id);
      return NextResponse.json({
        success: true,
        communityId: null,
        isOwner: true,
        userRole: 'community_owner',
        subscription: null,
        entitlements: null,
        pricing,
        workspaceSummary,
        ownedCommunities: [],
        plans: dynamicPlans,
        checkout: {
          provider: 'whop',
          planId: pricing.planId,
          priceMonthlyUsd: pricing.priceMonthlyUsd,
          currency: pricing.currency,
          formattedPrice: pricing.formattedPrice,
          priceSource: pricing.priceSource,
          productName: 'Community OS Pro',
          productUrl: WHOP_PRO_PRODUCT_URL,
          checkoutUrl: `${baseCheckoutUrl}?custom_owner_id=${encodeURIComponent(authUser.id)}&email=${encodeURIComponent(authUser.email || '')}`,
          providerConfigured
        }
      });
    }

    const community = dbOperations.getCommunityById(resolvedCommunityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const userRole = getUserRoleInCommunity(authUser.id, resolvedCommunityId);
    if (userRole === 'guest' && authUser.platformRole !== 'platform_admin') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: active community membership required' },
        { status: 403 }
      );
    }

    const isOwner = ['platform_admin', 'community_owner', 'admin'].includes(userRole);
    const ownerId = community.ownerId || authUser.id;
    const subscription = getCommunitySubscription(resolvedCommunityId);
    const rawEntitlements = getCommunityEntitlements(resolvedCommunityId);
    const entitlements = {
      ...rawEntitlements,
      priceMonthlyUsd: rawEntitlements.tier === 'pro' ? pricing.priceMonthlyUsd : 0,
      currency: pricing.currency,
      priceSource: rawEntitlements.tier === 'pro' ? pricing.priceSource : ('fixed_free' as const)
    };
    const workspaceSummary = getBillingWorkspaceSummary(ownerId);
    const ownerCommunities = (db.communities || []).filter((c) => c.ownerId === ownerId);
    const checkoutUrl = `${baseCheckoutUrl}?custom_community_id=${encodeURIComponent(resolvedCommunityId)}&custom_owner_id=${encodeURIComponent(ownerId)}&email=${encodeURIComponent(authUser.email || '')}`;

    return NextResponse.json({
      success: true,
      communityId: resolvedCommunityId,
      isOwner,
      userRole,
      subscription,
      entitlements,
      pricing,
      workspaceSummary,
      ownedCommunities: isOwner ? ownerCommunities : [],
      plans: dynamicPlans,
      checkout: {
        provider: 'whop',
        planId: getWhopProPlanId(env),
        priceMonthlyUsd: pricing.priceMonthlyUsd,
        currency: pricing.currency,
        formattedPrice: pricing.formattedPrice,
        priceSource: pricing.priceSource,
        productName: 'Community OS Pro',
        productUrl: WHOP_PRO_PRODUCT_URL,
        checkoutUrl,
        providerConfigured
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/billing/subscription
 * Actions:
 * - 'create_checkout' (default): Create tracked PendingCheckout & @whop/sdk checkout configuration
 * - 'set_community_mode': Toggle 'unified' vs 'separate' communities in Owner Workspace
 * - 'select_active_connections': Choose which Telegram groups / Discord servers stay active within plan caps
 */
export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF protection failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const parsedBody = await safeParseJsonBody<{
      action?: string;
      communityId?: string;
      communityMode?: 'unified' | 'separate';
      activeTelegramGroupIds?: string[];
      activeDiscordServerIds?: string[];
      returnUrl?: string;
    }>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.data;
    const action = String(body.action || 'create_checkout').trim();

    if (action === 'set_community_mode') {
      const requestedMode = body.communityMode === 'separate' ? 'separate' : 'unified';
      const db = getDatabase();
      const owned = (db.communities || []).filter((c) => c.ownerId === authUser.id);
      if (requestedMode === 'separate' && owned.length > 1) {
        const entitlement = verifyCommunityEntitlement(owned[0].id, 'create_community');
        const wsSummary = getBillingWorkspaceSummary(authUser.id);
        if (wsSummary.effectiveTier !== 'pro' && !entitlement.allowed) {
          return NextResponse.json(
            {
              success: false,
              error: 'Multiple separate communities require Community Pro.',
              upgradeUrl: entitlement.upgradeUrl
            },
            { status: 403 }
          );
        }
      }
      const res = dbOperations.setWorkspaceCommunityMode(authUser.id, requestedMode);
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        return NextResponse.json(
          { success: false, error: persistRes.error || 'Persistent database sync failed' },
          { status: 503 }
        );
      }
      return NextResponse.json({
        success: true,
        workspace: res.workspace,
        workspaceSummary: getBillingWorkspaceSummary(authUser.id),
        ownedCommunities: res.ownerCommunities
      });
    }

    if (action === 'select_active_connections') {
      const updateRes = dbOperations.setWorkspaceActiveConnections(authUser.id, {
        activeTelegramGroupIds: Array.isArray(body.activeTelegramGroupIds) ? body.activeTelegramGroupIds : undefined,
        activeDiscordServerIds: Array.isArray(body.activeDiscordServerIds) ? body.activeDiscordServerIds : undefined
      });
      if (!updateRes.success) {
        return NextResponse.json({ success: false, error: updateRes.error || 'Failed to update active connections' }, { status: 400 });
      }
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        return NextResponse.json(
          { success: false, error: persistRes.error || 'Persistent database sync failed' },
          { status: 503 }
        );
      }
      return NextResponse.json({
        success: true,
        workspace: updateRes.workspace,
        workspaceSummary: getBillingWorkspaceSummary(authUser.id)
      });
    }

    // Default action: 'create_checkout'
    const communityId = String(body.communityId || '').trim();
    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    const community = dbOperations.getCommunityById(communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const role = getUserRoleInCommunity(authUser.id, communityId);
    if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
      return NextResponse.json(
        { success: false, error: 'Only community owners or admins can initiate Pro checkout' },
        { status: 403 }
      );
    }

    const sessionRes = await createWhopCheckoutSession({
      ownerUserId: community.ownerId || authUser.id,
      communityId,
      email: authUser.email,
      returnUrl: body.returnUrl,
      explicitEnv: env
    });
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Persistent database sync failed' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      checkoutId: sessionRes.checkoutId,
      planId: sessionRes.planId,
      checkoutUrl: sessionRes.checkoutUrl,
      expiresAt: sessionRes.expiresAt,
      whopCheckoutConfigId: sessionRes.whopCheckoutConfigId
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
