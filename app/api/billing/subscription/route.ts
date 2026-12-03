import { NextRequest, NextResponse } from 'next/server';
import {
  getCommunitySubscription,
  getCommunityEntitlements,
  PRO_PLAN_PRICE_USD,
  PLAN_DEFINITIONS
} from '@/lib/services/subscriptionService';
import { getWhopCheckoutUrl, getWhopProPlanId, WHOP_PRO_PRODUCT_URL } from '@/lib/plans';
import { dbOperations, ensureDatabaseHydrated, persistDatabaseNow } from '@/lib/db/store';
import { getAuthenticatedUserFromRequest, getUserRoleInCommunity } from '@/lib/services/auth';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { getRuntimeEnv } from '@/lib/env';

/**
 * GET /api/billing/subscription?communityId=comm_devforge
 * Returns active subscription tier, limits, entitlement breakdown and Whop checkout URL
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const communityId = String(url.searchParams.get('communityId') || '').trim();
    if (!communityId) {
      return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);
    const baseCheckoutUrl = getWhopCheckoutUrl(env);

    if (communityId === 'comm_preview') {
      return NextResponse.json({
        success: true,
        communityId,
        isOwner: false,
        userRole: 'guest',
        subscription: null,
        entitlements: null,
        plans: PLAN_DEFINITIONS,
        checkout: {
          provider: 'whop',
          planId: getWhopProPlanId(env),
          priceMonthlyUsd: PRO_PLAN_PRICE_USD,
          productName: 'Community Pro',
          productUrl: WHOP_PRO_PRODUCT_URL,
          checkoutUrl: baseCheckoutUrl,
          providerConfigured: Boolean(env.WHOP_COMPANY_API_KEY || env.WHOP_API_KEY || env.WHOP_WEBHOOK_SECRET)
        }
      });
    }

    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const community = dbOperations.getCommunityById(communityId);
    if (!community) {
      return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const userRole = getUserRoleInCommunity(authUser.id, communityId);
    if (userRole === 'guest' && authUser.platformRole !== 'platform_admin') {
      return NextResponse.json(
        { success: false, error: 'Forbidden: active community membership required' },
        { status: 403 }
      );
    }

    const isOwner = ['platform_admin', 'community_owner', 'admin'].includes(userRole);
    const subscription = getCommunitySubscription(communityId);
    const entitlements = getCommunityEntitlements(communityId);
    const checkoutUrl = `${baseCheckoutUrl}?custom_community_id=${encodeURIComponent(communityId)}&email=${encodeURIComponent(authUser.email || '')}`;

    return NextResponse.json({
      success: true,
      communityId,
      isOwner,
      userRole,
      subscription,
      entitlements,
      plans: PLAN_DEFINITIONS,
      checkout: {
        provider: 'whop',
        planId: getWhopProPlanId(env),
        priceMonthlyUsd: PRO_PLAN_PRICE_USD,
        productName: 'Community Pro',
        productUrl: WHOP_PRO_PRODUCT_URL,
        checkoutUrl,
        providerConfigured: Boolean(env.WHOP_COMPANY_API_KEY || env.WHOP_API_KEY || env.WHOP_WEBHOOK_SECRET)
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/billing/subscription
 * Creates a tracked PendingCheckout record before redirecting an authenticated owner to Whop Checkout
 */
export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF protection failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);
    if (!authUser) {
      return NextResponse.json({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const body = ((await req.json().catch(() => ({}))) || {}) as { communityId?: string };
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

    const baseCheckoutUrl = getWhopCheckoutUrl(env);
    const planId = getWhopProPlanId(env);
    const provisionalUrl = `${baseCheckoutUrl}?custom_community_id=${encodeURIComponent(communityId)}&email=${encodeURIComponent(authUser.email)}`;
    const checkout = dbOperations.createPendingCheckout({
      communityId,
      userId: authUser.id,
      planId,
      checkoutUrl: provisionalUrl
    });
    const trackedUrl = `${baseCheckoutUrl}?custom_community_id=${encodeURIComponent(communityId)}&checkout_id=${encodeURIComponent(checkout.id)}&email=${encodeURIComponent(authUser.email)}`;
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Persistent database sync failed' },
        { status: 503 }
      );
    }

    return NextResponse.json({
      success: true,
      checkoutId: checkout.id,
      planId,
      checkoutUrl: trackedUrl,
      expiresAt: checkout.expiresAt
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
