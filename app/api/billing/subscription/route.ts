import { NextRequest, NextResponse } from 'next/server';
import {
  getCommunitySubscription,
  getCommunityEntitlements,
  getBillingWorkspaceSummary,
  getBillingTargetsForOwner,
  getScopedPaymentHistory,
  cancelScopedSubscription,
  parseBillingScopeKey,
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

function jsonNoStore(body: unknown, init?: { status?: number }): NextResponse {
  return NextResponse.json(body, {
    status: init?.status ?? 200,
    headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate' }
  });
}

function appendCheckoutParams(baseUrl: string, params: Record<string, string | undefined>): string {
  try {
    const parsed = new URL(baseUrl);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') parsed.searchParams.set(k, v);
    }
    return parsed.toString();
  } catch {
    const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as Array<[string, string]>;
    if (entries.length === 0) return baseUrl;
    const sep = baseUrl.includes('?') ? '&' : '?';
    return `${baseUrl}${sep}${entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;
  }
}

/**
 * GET /api/billing/subscription?communityId=comm_devforge
 * Returns live Whop pricing (via @whop/sdk when configured), workspace summary,
 * active subscription tier, limits, entitlement breakdown, and owner-only Whop checkout URL.
 */
export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const requestedCommunityId = String(url.searchParams.get('communityId') || '').trim();
    const requestedScopeKey = String(url.searchParams.get('scopeKey') || '').trim();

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
      return jsonNoStore({
        success: true,
        communityId: 'comm_preview',
        scopeKey: null,
        isOwner: false,
        userRole: 'guest',
        subscription: null,
        entitlements: null,
        pricing,
        workspaceSummary: null,
        targets: [],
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
      return jsonNoStore({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const db = getDatabase();
    const ownedCommunities = (db.communities || []).filter((c) => c.ownerId === authUser.id);
    const resolvedCommunityId =
      requestedCommunityId && requestedCommunityId !== 'workspace'
        ? requestedCommunityId
        : ownedCommunities[0]?.id || '';

    if (!resolvedCommunityId) {
      const canProvisionOwnerBilling =
        authUser.platformRole === 'community_owner' || authUser.platformRole === 'platform_admin';
      if (!canProvisionOwnerBilling) {
        return jsonNoStore({
          success: true,
          communityId: null,
          scopeKey: null,
          isOwner: false,
          userRole: 'member',
          subscription: null,
          entitlements: null,
          pricing: {
            ...pricing,
            tier: 'free',
            priceMonthlyUsd: 0
          },
          workspaceSummary: null,
          targets: [],
          ownedCommunities: [],
          plans: dynamicPlans,
          checkout: null,
          memberSafeNotice: 'Community membership is always free ($0). Billing and Pro upgrades are restricted to community owners.'
        });
      }

      const workspaceSummary = getBillingWorkspaceSummary(authUser.id);
      const targets = getBillingTargetsForOwner(authUser.id, pricing.priceMonthlyUsd, pricing.currency);
      return jsonNoStore({
        success: true,
        communityId: null,
        scopeKey: null,
        isOwner: true,
        userRole: 'community_owner',
        subscription: null,
        entitlements: null,
        pricing,
        workspaceSummary,
        targets,
        ownedCommunities: [],
        plans: dynamicPlans,
        checkout: null,
        setupRequiredNotice: 'Create your first community before upgrading to Community Pro.'
      });
    }

    const community = dbOperations.getCommunityById(resolvedCommunityId);
    if (!community) {
      return jsonNoStore({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const userRole = getUserRoleInCommunity(authUser.id, resolvedCommunityId);
    if (userRole === 'guest' && authUser.platformRole !== 'platform_admin') {
      return jsonNoStore(
        { success: false, error: 'Forbidden: active community membership required' },
        { status: 403 }
      );
    }

    const isOwner = community.ownerId === authUser.id;
    const isPlatformAdminViewer = authUser.platformRole === 'platform_admin';
    if (!isOwner && !isPlatformAdminViewer) {
      return jsonNoStore({
        success: true,
        communityId: resolvedCommunityId,
        scopeKey: null,
        isOwner: false,
        userRole,
        subscription: null,
        entitlements: null,
        pricing: {
          ...pricing,
          tier: 'free',
          priceMonthlyUsd: 0
        },
        workspaceSummary: null,
        targets: [],
        ownedCommunities: [],
        plans: dynamicPlans,
        checkout: null,
        memberSafeNotice: 'Community membership is always free ($0). Billing and Pro upgrades are restricted to community owners.'
      });
    }

    const parsedScope = parseBillingScopeKey(resolvedCommunityId, requestedScopeKey || undefined);
    if (parsedScope.scopeKey) {
      const extId = parsedScope.externalId || '';
      const validOnCommunity =
        parsedScope.platform === 'discord'
          ? community.discordConfig?.serverId === extId ||
            Boolean(community.connectedDiscordServers?.some((s) => s.serverId === extId)) ||
            Boolean(
              (db.communityConnections || []).some(
                (cc) => cc.communityId === resolvedCommunityId && cc.platform === 'discord' && cc.externalChatId === extId
              )
            )
          : community.telegramConfig?.groupId === extId ||
            Boolean(community.connectedTelegramGroups?.some((g) => g.groupId === extId)) ||
            Boolean(
              (db.communityConnections || []).some(
                (cc) => cc.communityId === resolvedCommunityId && cc.platform === 'telegram' && cc.externalChatId === extId
              )
            );
      if (!validOnCommunity) {
        return jsonNoStore(
          { success: false, error: 'Selected Discord server or Telegram group does not belong to this community' },
          { status: 403 }
        );
      }
    }

    const ownerId = community.ownerId || authUser.id;
    const subscription = getCommunitySubscription(resolvedCommunityId, parsedScope.scopeKey);
    const rawEntitlements = getCommunityEntitlements(resolvedCommunityId, parsedScope.scopeKey);
    const entitlements = {
      ...rawEntitlements,
      priceMonthlyUsd: rawEntitlements.tier === 'pro' ? pricing.priceMonthlyUsd : 0,
      currency: pricing.currency,
      priceSource: rawEntitlements.tier === 'pro' ? pricing.priceSource : ('fixed_free' as const)
    };
    const workspaceSummary = getBillingWorkspaceSummary(ownerId, {
      communityId: resolvedCommunityId,
      scopeKey: parsedScope.scopeKey
    });
    const targets = getBillingTargetsForOwner(ownerId, pricing.priceMonthlyUsd, pricing.currency);
    const paymentHistory = getScopedPaymentHistory(resolvedCommunityId, parsedScope.scopeKey);
    const ownerCommunities = (db.communities || []).filter((c) => c.ownerId === ownerId);

    // Stage 1 readiness verification for checkout
    let connectionReady = true;
    let connectionReadyReason: string | undefined;
    if (parsedScope.platform === 'discord' && parsedScope.externalId) {
      const extId = parsedScope.externalId;
      const connectedMatch =
        (community.discordConfig?.serverId === extId && community.discordConfig.connected) ||
        Boolean(
          community.connectedDiscordServers?.some(
            (s) => s.serverId === extId && s.status !== 'disconnected'
          )
        );
      if (!connectedMatch) {
        connectionReady = false;
        connectionReadyReason = 'Discord server must be connected and verified before purchasing Pro for this workspace.';
      }
    } else if (parsedScope.platform === 'telegram' && parsedScope.externalId) {
      const extId = parsedScope.externalId;
      const connectedMatch =
        (community.telegramConfig?.groupId === extId && community.telegramConfig.connected) ||
        Boolean(
          community.connectedTelegramGroups?.some(
            (g) => g.groupId === extId && g.status !== 'disconnected'
          )
        );
      if (!connectedMatch) {
        connectionReady = false;
        connectionReadyReason = 'Telegram group must be connected and verified before purchasing Pro for this workspace.';
      }
    }

    const checkoutUrl = isOwner
      ? appendCheckoutParams(baseCheckoutUrl, {
          custom_community_id: resolvedCommunityId,
          custom_scope_key: parsedScope.canonicalKey,
          custom_owner_id: ownerId,
          email: authUser.email || ''
        })
      : '';

    return jsonNoStore({
      success: true,
      communityId: resolvedCommunityId,
      scopeKey: parsedScope.canonicalKey,
      isOwner,
      userRole,
      subscription,
      entitlements,
      pricing,
      workspaceSummary,
      targets,
      paymentHistory,
      connectionReady,
      connectionReadyReason: connectionReadyReason || null,
      ownedCommunities: ownerCommunities,
      plans: dynamicPlans,
      checkout: isOwner
        ? {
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
        : null
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonNoStore({ success: false, error: message }, { status: 500 });
  }
}

/**
 * POST /api/billing/subscription
 * Owner-only billing actions:
 * - 'create_checkout' (default): Create tracked PendingCheckout & @whop/sdk checkout configuration
 * - 'set_community_mode': Toggle 'unified' vs 'separate' communities in Owner Workspace
 * - 'select_active_connections': Choose which Telegram groups / Discord servers stay active within plan caps
 */
export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return jsonNoStore({ success: false, error: csrf.reason || 'CSRF protection failed' }, { status: 403 });
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    if (!authUser) {
      return jsonNoStore({ success: false, error: 'Authentication required' }, { status: 401 });
    }

    const parsedBody = await safeParseJsonBody<{
      action?: string;
      communityId?: string;
      scopeKey?: string;
      communityMode?: 'unified' | 'separate';
      activeTelegramGroupIds?: string[];
      activeDiscordServerIds?: string[];
      returnUrl?: string;
    }>(req);
    if (!parsedBody.ok) {
      return jsonNoStore({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.data;
    const action = String(body.action || 'create_checkout').trim();

    if (action === 'set_community_mode') {
      const db = getDatabase();
      const owned = (db.communities || []).filter((c) => c.ownerId === authUser.id);
      if (owned.length === 0 && authUser.platformRole !== 'community_owner' && authUser.platformRole !== 'platform_admin') {
        return jsonNoStore({ success: false, error: 'Only community owners can manage workspace billing mode' }, { status: 403 });
      }
      const requestedMode = body.communityMode === 'separate' ? 'separate' : 'unified';
      const res = dbOperations.setWorkspaceCommunityMode(authUser.id, requestedMode);
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        return jsonNoStore(
          { success: false, error: persistRes.error || 'Persistent database sync failed' },
          { status: 503 }
        );
      }
      return jsonNoStore({
        success: true,
        workspace: res.workspace,
        workspaceSummary: getBillingWorkspaceSummary(authUser.id),
        ownedCommunities: res.ownerCommunities
      });
    }

    if (action === 'select_active_connections') {
      const db = getDatabase();
      const owned = (db.communities || []).filter((c) => c.ownerId === authUser.id);
      if (owned.length === 0 && authUser.platformRole !== 'community_owner' && authUser.platformRole !== 'platform_admin') {
        return jsonNoStore({ success: false, error: 'Only community owners can manage active platform connections' }, { status: 403 });
      }
      const updateRes = dbOperations.setWorkspaceActiveConnections(authUser.id, {
        activeTelegramGroupIds: Array.isArray(body.activeTelegramGroupIds) ? body.activeTelegramGroupIds : undefined,
        activeDiscordServerIds: Array.isArray(body.activeDiscordServerIds) ? body.activeDiscordServerIds : undefined
      });
      if (!updateRes.success) {
        return jsonNoStore({ success: false, error: updateRes.error || 'Failed to update active connections' }, { status: 400 });
      }
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        return jsonNoStore(
          { success: false, error: persistRes.error || 'Persistent database sync failed' },
          { status: 503 }
        );
      }
      return jsonNoStore({
        success: true,
        workspace: updateRes.workspace,
        workspaceSummary: getBillingWorkspaceSummary(authUser.id)
      });
    }

    if (action === 'cancel_subscription') {
      const communityId = String(body.communityId || '').trim();
      if (!communityId) {
        return jsonNoStore({ success: false, error: 'communityId is required' }, { status: 400 });
      }
      const community = dbOperations.getCommunityById(communityId);
      if (!community) {
        return jsonNoStore({ success: false, error: 'Community not found' }, { status: 404 });
      }
      const isActualOwner = authUser.platformRole === 'platform_admin' || community.ownerId === authUser.id;
      if (!isActualOwner) {
        return jsonNoStore(
          { success: false, error: 'Only the workspace owner can cancel this subscription' },
          { status: 403 }
        );
      }
      const parsedScope = parseBillingScopeKey(communityId, body.scopeKey ? String(body.scopeKey).trim() : undefined);
      const cancelRes = await cancelScopedSubscription({
        communityId,
        scopeKey: parsedScope.scopeKey,
        ownerUserId: community.ownerId || authUser.id,
        explicitEnv: env
      });
      const persistRes = await persistDatabaseNow(env);
      if (!persistRes.ok) {
        return jsonNoStore(
          { success: false, error: persistRes.error || 'Persistent database sync failed' },
          { status: 503 }
        );
      }
      return jsonNoStore({
        success: true,
        scopeKey: parsedScope.canonicalKey,
        subscription: cancelRes.subscription,
        whopCanceledRemotely: cancelRes.whopCanceledRemotely,
        message: cancelRes.message,
        workspaceSummary: getBillingWorkspaceSummary(community.ownerId || authUser.id, {
          communityId,
          scopeKey: parsedScope.scopeKey
        }),
        paymentHistory: getScopedPaymentHistory(communityId, parsedScope.scopeKey)
      });
    }

    // Default action: 'create_checkout' — Owner-only
    const communityId = String(body.communityId || '').trim();
    if (!communityId) {
      return jsonNoStore({ success: false, error: 'communityId is required' }, { status: 400 });
    }

    const community = dbOperations.getCommunityById(communityId);
    if (!community) {
      return jsonNoStore({ success: false, error: 'Community not found' }, { status: 404 });
    }

    const isActualOwner = authUser.platformRole === 'platform_admin' || community.ownerId === authUser.id;
    if (!isActualOwner) {
      return jsonNoStore(
        { success: false, error: 'Only the community owner can initiate Pro checkout' },
        { status: 403 }
      );
    }

    const parsedScope = parseBillingScopeKey(communityId, body.scopeKey ? String(body.scopeKey).trim() : undefined);
    if (parsedScope.scopeKey) {
      const db = getDatabase();
      const extId = parsedScope.externalId || '';
      const validOnCommunity =
        parsedScope.platform === 'discord'
          ? community.discordConfig?.serverId === extId ||
            Boolean(community.connectedDiscordServers?.some((s) => s.serverId === extId)) ||
            Boolean(
              (db.communityConnections || []).some(
                (cc) => cc.communityId === communityId && cc.platform === 'discord' && cc.externalChatId === extId
              )
            )
          : community.telegramConfig?.groupId === extId ||
            Boolean(community.connectedTelegramGroups?.some((g) => g.groupId === extId)) ||
            Boolean(
              (db.communityConnections || []).some(
                (cc) => cc.communityId === communityId && cc.platform === 'telegram' && cc.externalChatId === extId
              )
            );
      if (!validOnCommunity) {
        return jsonNoStore(
          { success: false, error: 'Selected Discord server or Telegram group does not belong to this community' },
          { status: 403 }
        );
      }
      // Stage 1 Readiness Gate: never allow checkout before bot connection is verified!
      const isConnected =
        parsedScope.platform === 'discord'
          ? (community.discordConfig?.serverId === extId && community.discordConfig.connected) ||
            Boolean(community.connectedDiscordServers?.some((s) => s.serverId === extId && s.status !== 'disconnected'))
          : (community.telegramConfig?.groupId === extId && community.telegramConfig.connected) ||
            Boolean(community.connectedTelegramGroups?.some((g) => g.groupId === extId && g.status !== 'disconnected'));
      if (!isConnected) {
        return jsonNoStore(
          {
            success: false,
            error: `Cannot start checkout before the ${parsedScope.platform === 'discord' ? 'Discord server' : 'Telegram group'} connection is verified and active.`
          },
          { status: 400 }
        );
      }
    }

    const verifiedAppUrl = (env.APP_URL || '').trim().replace(/\/$/, '');
    let safeReturnUrl: string | undefined;
    if (body.returnUrl && typeof body.returnUrl === 'string') {
      const candidate = body.returnUrl.trim();
      if (candidate.startsWith('/') && !candidate.startsWith('//') && !candidate.startsWith('/\\')) {
        safeReturnUrl = verifiedAppUrl ? `${verifiedAppUrl}${candidate}` : undefined;
      } else if (verifiedAppUrl) {
        try {
          const parsedRet = new URL(candidate);
          const parsedApp = new URL(verifiedAppUrl);
          if (parsedRet.origin === parsedApp.origin) {
            safeReturnUrl = parsedRet.toString();
          }
        } catch {
          safeReturnUrl = undefined;
        }
      }
    }

    const sessionRes = await createWhopCheckoutSession({
      ownerUserId: community.ownerId || authUser.id,
      communityId,
      scopeKey: parsedScope.scopeKey,
      email: authUser.email,
      returnUrl: safeReturnUrl,
      explicitEnv: env
    });
    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return jsonNoStore(
        { success: false, error: persistRes.error || 'Persistent database sync failed' },
        { status: 503 }
      );
    }

    return jsonNoStore({
      success: true,
      scopeKey: parsedScope.canonicalKey,
      checkoutId: sessionRes.checkoutId,
      planId: sessionRes.planId,
      checkoutUrl: sessionRes.checkoutUrl,
      expiresAt: sessionRes.expiresAt,
      whopCheckoutConfigId: sessionRes.whopCheckoutConfigId
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return jsonNoStore({ success: false, error: message }, { status: 500 });
  }
}
