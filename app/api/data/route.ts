// Community OS — Central Data & Actions API Route with Server-Side Authorization
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { computeCommunityAnalytics } from '@/lib/services/analytics';
import { runAllJourneyVerifications } from '@/lib/services/testingSuite';
import {
  clearSessionCookie,
  deleteUserAccount,
  getAuthenticatedUserFromRequest,
  getUserRoleInCommunity
} from '@/lib/services/auth';
import {
  getCommunitySubscription,
  getCommunityEntitlements,
  verifyCommunityEntitlement,
  trackReferralEvent,
  WHOP_PRO_CHECKOUT_URL
} from '@/lib/services/subscriptionService';
import {
  claimTaskAtomicInSupabase,
  redeemInviteAtomicInSupabase,
  acceptOfferAtomicInSupabase,
  isSupabaseConfigured
} from '@/lib/db/supabase';
import { verifyCsrfProtection } from '@/lib/services/securityConfig';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { safeParseJsonBody, sanitizeUrlList, validateEvidenceUrl } from '@/lib/services/validation';
import {
  broadcastCommunityAlert,
  computeBotReadinessChecklist,
  sendOwnerBotTestMessage,
  sendTelegramDirectMessage
} from '@/lib/services/botDomainService';
import { getRuntimeEnv } from '@/lib/env';
import { BotServiceSettings, User, UserRole } from '@/lib/types';

function sanitizeCsvCell(val: unknown): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function redactUserForViewer(u: User, viewer: User | null, isStaffViewer: boolean): User {
  const isSelf = Boolean(viewer && viewer.id === u.id);
  if (isSelf || isStaffViewer) {
    return u;
  }
  const privacy = u.privacy || {
    showBio: true,
    showSkills: true,
    showVerifiedOnly: false,
    allowDiscovery: true,
    allowCrossCommunitySharing: false,
    shareableRecordIds: []
  };
  const visibleSkills = !privacy.showSkills
    ? []
    : privacy.showVerifiedOnly
    ? (u.passport?.skills || []).filter((s) => s.verified)
    : u.passport?.skills || [];

  return {
    ...u,
    email: '', // Redact private email address from non-owners and guests
    bio: privacy.showBio ? u.bio : '',
    passport: {
      ...u.passport,
      biography: privacy.showBio ? u.passport?.biography || '' : '',
      skills: visibleSkills
    }
  };
}

export async function GET(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const publicPassportUserId = url.searchParams.get('publicPassportUserId');
    const publicOutcomeId = url.searchParams.get('publicOutcomeId');
    const requestedCommunityId = url.searchParams.get('communityId');

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);
    const db = getDatabase();

    // Scoped Public Passport View (/p/[userId])
    if (publicPassportUserId) {
      const target = db.users.find((u) => u.id === publicPassportUserId);
      if (!target) {
        return NextResponse.json({ success: false, error: 'Passport not found' }, { status: 404 });
      }
      const isSelf = Boolean(authUser && authUser.id === target.id);
      const isPlatformAdmin = authUser?.platformRole === 'platform_admin';
      const safeViewer = authUser ? redactUserForViewer(authUser, authUser, isPlatformAdmin) : null;
      const canView = isSelf || isPlatformAdmin || (target.passport?.isPublic !== false && target.privacy?.allowDiscovery !== false);
      if (!canView) {
        return NextResponse.json({
          success: true,
          data: {
            restricted: true,
            authUser: safeViewer,
            user: { id: target.id, name: target.name, avatar: target.avatar, passport: { isPublic: false, skills: [] } },
            contributions: [],
            outcomes: [],
            portfolioItems: [],
            communities: []
          }
        });
      }
      const safeUser = redactUserForViewer(target, authUser, isPlatformAdmin);
      const userContributions = db.contributions.filter(
        (c) => c.memberId === target.id && c.reviewStatus === 'verified'
      );
      const userOutcomes = db.outcomes.filter(
        (o) =>
          o.participatingMemberIds.includes(target.id) &&
          (isSelf || isPlatformAdmin || (o.shareable && o.confirmationStatus === 'verified'))
      );
      const userPortfolio = db.portfolioItems.filter((p) => p.userId === target.id && (isSelf || p.isPublic));
      const userCommunityIds = new Set(db.memberships.filter((m) => m.userId === target.id).map((m) => m.communityId));
      const primaryCommId = Array.from(userCommunityIds)[0] || db.communities[0]?.id;
      const primaryEnt = primaryCommId ? getCommunityEntitlements(primaryCommId) : null;
      const primaryComm = primaryCommId ? db.communities.find((c) => c.id === primaryCommId) : null;
      return NextResponse.json({
        success: true,
        data: {
          restricted: false,
          authUser: safeViewer,
          user: safeUser,
          contributions: userContributions,
          outcomes: userOutcomes,
          portfolioItems: userPortfolio,
          communities: db.communities
            .filter((c) => userCommunityIds.has(c.id) || c.ownerId === target.id)
            .map((c) => ({ id: c.id, name: c.name, slug: c.slug, avatar: c.avatar, branding: c.branding })),
          entitlements: primaryEnt,
          branding: primaryComm?.branding || null
        }
      });
    }

    // Scoped Public Outcome Certificate View (/outcome/[outcomeId])
    if (publicOutcomeId) {
      const outcome = db.outcomes.find((o) => o.id === publicOutcomeId);
      if (!outcome) {
        return NextResponse.json({ success: false, error: 'Outcome certificate not found' }, { status: 404 });
      }
      const role = authUser ? getUserRoleInCommunity(authUser.id, outcome.communityId) : 'guest';
      const isStaff = ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(role);
      const safeViewer = authUser ? redactUserForViewer(authUser, authUser, authUser.platformRole === 'platform_admin') : null;
      if (!outcome.shareable && !isStaff) {
        return NextResponse.json({ success: false, error: 'This outcome record is private.' }, { status: 403 });
      }
      const comm = db.communities.find((c) => c.id === outcome.communityId);
      const participants = db.users
        .filter((u) => outcome.participatingMemberIds.includes(u.id))
        .map((u) => redactUserForViewer(u, authUser, isStaff));
      const entitlements = comm ? getCommunityEntitlements(comm.id) : null;
      return NextResponse.json({
        success: true,
        data: {
          authUser: safeViewer,
          outcome,
          community: comm ? { id: comm.id, name: comm.name, slug: comm.slug, avatar: comm.avatar, branding: comm.branding } : null,
          participants,
          entitlements,
          branding: comm?.branding || null
        }
      });
    }

    // Multi-tenant scope enforcement for communityId=all
    if (requestedCommunityId === 'all') {
      if (!authUser) {
        return NextResponse.json(
          { success: false, error: 'Authentication required for cross-community queries.' },
          { status: 401 }
        );
      }
    }

    const communities = dbOperations.getCommunities();
    const communityId = requestedCommunityId || communities[0]?.id || 'comm_devforge';

    if (requestedCommunityId && requestedCommunityId !== 'all') {
      const exists = dbOperations.getCommunityById(requestedCommunityId);
      if (!exists) {
        return NextResponse.json(
          { success: false, error: `Community "${requestedCommunityId}" not found` },
          { status: 404 }
        );
      }
    }

    const isPlatformAdmin = authUser?.platformRole === 'platform_admin';
    const userTenantIds = authUser
      ? new Set([
          ...db.communities.filter((c) => c.ownerId === authUser.id).map((c) => c.id),
          ...db.memberships.filter((m) => m.userId === authUser.id).map((m) => m.communityId)
        ])
      : new Set<string>();

    const inTenantScope = (cId: string) => {
      if (communityId !== 'all') return cId === communityId;
      if (isPlatformAdmin) return true;
      return userTenantIds.has(cId);
    };

    const analytics = computeCommunityAnalytics(communityId);
    const currentCommunity =
      (communityId === 'all' ? communities[0] : dbOperations.getCommunityById(communityId)) || communities[0];

    const currentUserRole = authUser ? getUserRoleInCommunity(authUser.id, communityId) : 'guest';
    const isStaffViewer = Boolean(
      authUser &&
        (isPlatformAdmin ||
          ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(currentUserRole))
    );
    const isAdminOrOwner = Boolean(
      authUser &&
        (isPlatformAdmin || ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole))
    );

    const scopedMemberships = (db.memberships || []).filter((m) => inTenantScope(m.communityId));
    const scopedUserIds = new Set<string>(scopedMemberships.map((m) => m.userId));
    if (currentCommunity?.ownerId && communityId !== 'all') scopedUserIds.add(currentCommunity.ownerId);
    if (authUser) scopedUserIds.add(authUser.id);

    const rawUsers = dbOperations.getUsers().filter((u) => {
      if (communityId === 'all' && isPlatformAdmin) return true;
      return scopedUserIds.has(u.id);
    });
    const users = rawUsers.map((u) => redactUserForViewer(u, authUser, isStaffViewer));

    const requests = dbOperations.getRequests(communityId).filter((r) => inTenantScope(r.communityId));
    const offers = dbOperations.getOffers(undefined, communityId).filter((o) => inTenantScope(o.communityId));
    const tasks = dbOperations.getTasks(communityId).filter((t) => inTenantScope(t.communityId));
    const contributions = dbOperations.getContributions(communityId).filter((c) => inTenantScope(c.communityId));
    const expertProfiles = dbOperations.getExpertProfiles(communityId).filter((e) => inTenantScope(e.communityId));
    const polls = dbOperations.getPolls(communityId).filter((p) => inTenantScope(p.communityId));
    const links = dbOperations
      .getLinks(communityId)
      .filter((l) => inTenantScope(l.communityId) && (isStaffViewer || l.audience === 'public' || Boolean(authUser)));
    const knowledge = dbOperations.getKnowledge(communityId).filter((k) => inTenantScope(k.communityId));
    const disputes = dbOperations.getDisputes(communityId).filter((d) => inTenantScope(d.communityId));
    const agentKits = dbOperations.getAgentKits(communityId).filter((a) => inTenantScope(a.communityId));

    const auditLogs = isStaffViewer
      ? dbOperations.getAuditLogs(communityId).filter((a) => a.communityId === 'all' || inTenantScope(a.communityId))
      : [];
    const recoveryCandidates = isStaffViewer && communityId !== 'all' ? dbOperations.getMemberRecoveryCandidates(communityId) : [];
    const inviteCodes = isAdminOrOwner
      ? dbOperations.getInviteCodes(communityId).filter((i) => inTenantScope(i.communityId))
      : [];
    const moderationActions = isStaffViewer
      ? (db.moderationActions || []).filter((m) => inTenantScope(m.communityId))
      : [];
    const ownerActionItems = isStaffViewer ? dbOperations.getOwnerActionItems(communityId) : [];
    const notifications = authUser ? dbOperations.getNotifications(authUser.id) : [];
    const identityChallenges = authUser
      ? (db.identityChallenges || []).filter((c) => c.userId === authUser.id)
      : [];
    const referrals = !authUser
      ? []
      : isStaffViewer
      ? (db.referrals || []).filter((r) => inTenantScope(r.communityId))
      : (db.referrals || []).filter((r) => r.referrerUserId === authUser.id);

    const scheduledPosts = isAdminOrOwner && communityId !== 'all' ? dbOperations.getScheduledPosts(communityId) : [];
    const communityApiKeys = isAdminOrOwner && communityId !== 'all' ? dbOperations.getCommunityApiKeys(communityId) : [];
    const outboundWebhooks = isAdminOrOwner && communityId !== 'all' ? dbOperations.getOutboundWebhooks(communityId) : [];
    const webhookDeliveries = isAdminOrOwner && communityId !== 'all' ? dbOperations.getWebhookDeliveries(communityId) : [];

    const discordTests = dbOperations.getDiscordTests();
    const miniAppTests = dbOperations.getMiniAppTests();

    return NextResponse.json({
      success: true,
      data: {
        authUser,
        currentUserRole,
        communities,
        memberships: scopedMemberships,
        currentCommunity,
        requests,
        offers,
        tasks,
        contributions,
        expertProfiles,
        polls,
        links,
        knowledge,
        disputes,
        agentKits,
        users,
        auditLogs,
        analytics,
        recoveryCandidates,
        discordTests,
        miniAppTests,
        commitments: db.commitments.filter((c) => inTenantScope(c.communityId)),
        handoffs: db.handoffs.filter((h) => inTenantScope(h.communityId)),
        intents: db.intents.filter((i) => inTenantScope(i.communityId)),
        attestations: db.attestations.filter((a) => inTenantScope(a.communityId)),
        outcomes: db.outcomes.filter((o) => inTenantScope(o.communityId)),
        portfolioItems: db.portfolioItems,
        events: db.events.filter((e) => inTenantScope(e.communityId)),
        announcements: dbOperations.getAnnouncements(communityId).filter((a) => inTenantScope(a.communityId)),
        inviteCodes,
        moderationActions,
        notifications,
        ownerActionItems,
        dataMode: dbOperations.getDataMode(),
        identityChallenges,
        subscription: currentCommunity ? getCommunitySubscription(currentCommunity.id) : null,
        entitlements: currentCommunity ? getCommunityEntitlements(currentCommunity.id) : null,
        referrals,
        scheduledPosts,
        communityApiKeys,
        outboundWebhooks,
        webhookDeliveries,
        plans: (db.plans || []).filter((p) => inTenantScope(p.communityId)),
        appointments: authUser
          ? (db.appointments || []).filter(
              (a) =>
                inTenantScope(a.communityId) &&
                (isStaffViewer ||
                  a.memberId === authUser.id ||
                  expertProfiles.some((ep) => ep.id === a.expertProfileId && ep.memberId === authUser.id))
            )
          : []
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = getRuntimeEnv(_context?.env || _context);
  try {
    const csrf = verifyCsrfProtection(req, env);
    if (!csrf.valid) {
      return NextResponse.json({ success: false, error: csrf.reason || 'CSRF validation failed' }, { status: 403 });
    }

    const clientIp = getClientIp(req);
    const rl = await checkRateLimitAsync({ key: `api_data_post:${clientIp}`, limit: 120, windowMs: 60_000 }, env);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please slow down.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req);
    const parsedBody = await safeParseJsonBody<Record<string, any>>(req);
    if (!parsedBody.ok) {
      return NextResponse.json({ success: false, error: parsedBody.error }, { status: 400 });
    }
    const body = parsedBody.data;
    const action = body.action as string | undefined;
    const payload = (body.payload ?? body ?? {}) as any;
    const db = getDatabase();

    const PUBLIC_SAFE_ACTIONS = new Set(['record_link_event', 'resolve_action_link']);
    if (!action || (!authUser && !PUBLIC_SAFE_ACTIONS.has(action))) {
      return NextResponse.json(
        { success: false, error: 'Authentication required. Please sign in to perform this action.' },
        { status: 401 }
      );
    }

    const isUserSuspendedInCommunity = (userId: string, commId?: string) => {
      if (!userId || !commId) return false;
      const mem = (db.memberships || []).find(
        (m) => m.communityId === commId && m.userId === userId
      );
      return mem?.moderationStatus === 'suspended';
    };

    let result: any = null;

    switch (action) {
      case 'resolve_action_link': {
        const slug = String(payload.slug || '').trim();
        const resolved = dbOperations.resolveActionLinkAccess(slug, authUser);
        return NextResponse.json({ success: resolved.allowed, resolution: resolved }, { status: resolved.statusCode });
      }

      case 'record_link_event': {
        result = dbOperations.recordLinkEvent(payload.linkId, payload.eventType);
        if (!result) {
          return NextResponse.json({ success: false, error: 'Action link is inactive, expired, revoked, or reached max uses.' }, { status: 410 });
        }
        break;
      }

      case 'create_community': {
        const communityName = String(payload?.name || '').trim();
        if (!communityName) {
          return NextResponse.json({ success: false, error: 'Community name is required' }, { status: 400 });
        }
        const creatorId = authUser!.id;

        const existingOwnedCommunities = db.communities.filter((c) => c.ownerId === creatorId);
        if (existingOwnedCommunities.length >= 1) {
          const hasProSubscription = existingOwnedCommunities.some((c) => {
            const sub = getCommunitySubscription(c.id);
            return sub.tier === 'pro' && sub.status === 'active';
          });
          if (!hasProSubscription && authUser?.platformRole !== 'platform_admin') {
            return NextResponse.json(
              {
                success: false,
                error:
                  'Free plan includes 1 community. Upgrade to Community Pro ($15/month) to create and govern multiple communities.',
                upgradeUrl: `${WHOP_PRO_CHECKOUT_URL}?custom_community_id=${encodeURIComponent(existingOwnedCommunities[0].id)}`
              },
              { status: 403 }
            );
          }
        }

        result = dbOperations.createCommunity({
          name: communityName,
          slug: payload.slug || communityName.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
          description: payload.description || '',
          category: payload.category || 'General',
          avatar: payload.avatar || `https://picsum.photos/seed/${Date.now()}/200/200`,
          coverImage:
            payload.coverImage ||
            'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
          ownerId: creatorId,
          rules: payload.rules || ['Be respectful and transparent', 'Deliver on verified commitments'],
          discordConfig: { connected: false, status: 'not_configured' },
          telegramConfig: { connected: false, status: 'not_configured' },
          contributionCategories: [
            {
              id: 'cat_core',
              name: 'Core Deliverables',
              nameAr: 'المخرجات الأساسية',
              description: 'Major project milestones and deliverables',
              requiresReview: true
            },
            {
              id: 'cat_review',
              name: 'Quality & Audit',
              nameAr: 'الجودة والتدقيق',
              description: 'Peer reviews and test verifications',
              requiresReview: true
            }
          ]
        });
        break;
      }

      case 'join_community': {
        const userId = authUser!.id;
        if (!db.communities.some((c) => c.id === payload.communityId)) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        if (isUserSuspendedInCommunity(userId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Your membership in this community is currently suspended.' },
            { status: 403 }
          );
        }

        const memberLimitCheck = verifyCommunityEntitlement(payload.communityId, 'member_limit');
        if (!memberLimitCheck.allowed) {
          return NextResponse.json(
            {
              success: false,
              error: memberLimitCheck.reason,
              upgradeUrl: memberLimitCheck.upgradeUrl
            },
            { status: 403 }
          );
        }

        result = dbOperations.joinCommunity(payload.communityId, userId);

        if (payload.referralCode) {
          trackReferralEvent(payload.referralCode, 'conversion', userId);
        }
        break;
      }

      case 'leave_community': {
        const leaveRes = dbOperations.leaveCommunity(String(payload.communityId || ''), authUser!.id);
        if (!leaveRes.success) {
          return NextResponse.json({ success: false, error: leaveRes.error }, { status: 400 });
        }
        result = leaveRes;
        break;
      }

      case 'create_request': {
        const creatorId = authUser!.id;
        if (isUserSuspendedInCommunity(creatorId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot post requests in this community.' },
            { status: 403 }
          );
        }
        if (!String(payload.title || '').trim()) {
          return NextResponse.json({ success: false, error: 'Request title is required' }, { status: 400 });
        }
        result = dbOperations.createRequest({ ...payload, creatorId });
        {
          const reqComm = db.communities.find((c) => c.id === result.communityId);
          if (reqComm) {
            await broadcastCommunityAlert({
              community: reqComm,
              category: 'request',
              title: `🆘 New Help Request: ${result.title}`,
              body: `Priority: ${result.priority} | Posted by: ${authUser!.name}\n${String(result.description || '').slice(0, 260)}`,
              callbackDataTelegram: `req_view:${result.id}`,
              discordCustomId: `btn_offer_help:${result.id}`,
              discordButtonLabel: 'Offer Help',
              explicitEnv: env
            }).catch(() => {});
          }
        }
        break;
      }

      case 'update_request_status': {
        const actorId = authUser!.id;
        const targetReq = db.requests.find((r) => r.id === payload.requestId);
        if (!targetReq) {
          return NextResponse.json({ success: false, error: 'Request not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, targetReq.communityId);
        const canUpdate =
          targetReq.creatorId === actorId ||
          targetReq.assignedMemberId === actorId ||
          ['platform_admin', 'community_owner', 'admin', 'moderator', 'task_manager'].includes(role);
        if (!canUpdate) {
          return NextResponse.json({ success: false, error: 'Unauthorized to update request status' }, { status: 403 });
        }
        const validStatuses = ['open', 'receiving_offers', 'matched', 'in_progress', 'completed', 'closed', 'disputed'];
        if (!validStatuses.includes(payload.status)) {
          return NextResponse.json({ success: false, error: 'Invalid request status' }, { status: 400 });
        }
        result = dbOperations.updateRequestStatus(payload.requestId, payload.status, payload.notes);
        break;
      }

      case 'create_offer':
      case 'submit_offer': {
        const memberId = authUser!.id;
        if (isUserSuspendedInCommunity(memberId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot submit offers in this community.' },
            { status: 403 }
          );
        }
        if (payload.portfolioLinks) {
          const urlCheck = sanitizeUrlList(payload.portfolioLinks);
          if (!urlCheck.valid) {
            return NextResponse.json({ success: false, error: urlCheck.error }, { status: 400 });
          }
          payload.portfolioLinks = urlCheck.sanitized;
        }
        result = dbOperations.createOffer({ ...payload, memberId });
        break;
      }

      case 'accept_offer': {
        const actorId = authUser!.id;
        const targetOffer = db.offers.find((o) => o.id === payload.offerId);
        if (!targetOffer) {
          return NextResponse.json({ success: false, error: 'Offer not found' }, { status: 404 });
        }
        const targetRequest = db.requests.find((r) => r.id === targetOffer.requestId);
        const role = getUserRoleInCommunity(actorId, targetOffer.communityId);
        const canAccept =
          targetRequest?.creatorId === actorId ||
          ['platform_admin', 'community_owner', 'admin', 'task_manager'].includes(role);
        if (!canAccept) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only the request creator or community staff can accept offers' },
            { status: 403 }
          );
        }
        if (isSupabaseConfigured(env)) {
          const rpc = await acceptOfferAtomicInSupabase(payload.offerId, env);
          if (rpc && !rpc.accepted) {
            return NextResponse.json({ success: false, error: `Offer conflict (${rpc.reason})` }, { status: 409 });
          }
        }
        const acceptRes = dbOperations.acceptOffer(payload.offerId);
        if (acceptRes && (acceptRes as any).error) {
          return NextResponse.json({ success: false, error: (acceptRes as any).error }, { status: 409 });
        }
        result = acceptRes;
        break;
      }

      case 'update_checklist': {
        const actorId = authUser!.id;
        const targetTask = db.tasks.find((t) => t.id === payload.taskId);
        if (!targetTask) {
          return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
        }
        if (isUserSuspendedInCommunity(actorId, targetTask.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot update task checklists.' },
            { status: 403 }
          );
        }
        const role = getUserRoleInCommunity(actorId, targetTask.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'task_manager', 'moderator'].includes(role);
        if (targetTask.assigneeId && targetTask.assigneeId !== actorId && !isStaff) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only the assignee or community staff can update this checklist' },
            { status: 403 }
          );
        }
        result = dbOperations.updateTaskChecklist(payload.taskId, payload.checklistId, Boolean(payload.completed));
        break;
      }

      case 'complete_task': {
        const memberId = authUser!.id;
        const targetTask = db.tasks.find((t) => t.id === payload.taskId);
        if (!targetTask) {
          return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
        }
        if (targetTask.status === 'completed') {
          return NextResponse.json(
            { success: false, error: 'Task has already been completed and submitted for review.' },
            { status: 409 }
          );
        }
        if (isUserSuspendedInCommunity(memberId, targetTask.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot submit deliverables in this community.' },
            { status: 403 }
          );
        }
        const role = getUserRoleInCommunity(memberId, targetTask.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'task_manager'].includes(role);
        if (targetTask.assigneeId && targetTask.assigneeId !== memberId && !isStaff) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only the task assignee or community staff can complete this task.' },
            { status: 403 }
          );
        }
        const evCheck = validateEvidenceUrl(payload.evidenceUrl);
        if (!evCheck.valid || !evCheck.normalized) {
          return NextResponse.json({ success: false, error: evCheck.error }, { status: 400 });
        }
        const compRes = dbOperations.completeTaskWithEvidence(
          payload.taskId,
          evCheck.normalized,
          payload.description,
          memberId
        );
        if (compRes && (compRes as any).error) {
          return NextResponse.json({ success: false, error: (compRes as any).error }, { status: 400 });
        }
        result = compRes;
        break;
      }

      case 'submit_contribution': {
        const memberId = authUser!.id;
        if (isUserSuspendedInCommunity(memberId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot submit contributions in this community.' },
            { status: 403 }
          );
        }
        try {
          result = dbOperations.submitContribution({ ...payload, memberId });
          const cComm = db.communities.find((c) => c.id === result.communityId);
          if (cComm) {
            await broadcastCommunityAlert({
              community: cComm,
              category: 'contribution',
              title: `🏅 New Contribution Submitted: ${result.title}`,
              body: `Submitted by: ${authUser!.name}\nStatus: ${result.reviewStatus}`,
              callbackDataTelegram: `rev_ok:${result.id}`,
              discordCustomId: `btn_rev_approve:${result.id}`,
              discordButtonLabel: 'Approve',
              explicitEnv: env
            }).catch(() => {});
          }
        } catch (err: any) {
          return NextResponse.json({ success: false, error: err?.message || 'Invalid contribution data' }, { status: 400 });
        }
        break;
      }

      case 'resubmit_contribution': {
        const resub = dbOperations.resubmitContribution(
          String(payload.contributionId || ''),
          authUser!.id,
          String(payload.evidenceUrl || ''),
          payload.description
        );
        if (!resub.success) {
          return NextResponse.json({ success: false, error: resub.error }, { status: 400 });
        }
        result = resub.contribution;
        break;
      }

      case 'confirm_contribution_second_party': {
        const actorId = authUser!.id;
        const contrib = db.contributions.find((c) => c.id === payload.contributionId);
        if (!contrib) {
          return NextResponse.json({ success: false, error: 'Contribution not found' }, { status: 404 });
        }
        if (isUserSuspendedInCommunity(actorId, contrib.communityId)) {
          return NextResponse.json({ success: false, error: 'Suspended members cannot attest contributions.' }, { status: 403 });
        }
        const confRes = dbOperations.confirmContributionSecondParty(contrib.id, actorId, payload.note);
        if (!confRes.success) {
          return NextResponse.json({ success: false, error: confRes.error }, { status: 400 });
        }
        result = confRes.contribution;
        break;
      }

      case 'review_contribution': {
        const reviewerId = authUser!.id;
        const contrib = db.contributions.find((c) => c.id === payload.contributionId);
        if (!contrib) {
          return NextResponse.json({ success: false, error: 'Contribution not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(reviewerId, contrib.communityId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only appointed reviewers or owners can review contributions' },
            { status: 403 }
          );
        }
        const validDecisions = ['verified', 'rejected', 'revision_requested', 'disputed'];
        if (!validDecisions.includes(payload.decision)) {
          return NextResponse.json({ success: false, error: 'Invalid review decision' }, { status: 400 });
        }
        const revRes = dbOperations.reviewContribution(
          payload.contributionId,
          reviewerId,
          payload.decision,
          String(payload.reason || '')
        );
        if (revRes && (revRes as any).error) {
          return NextResponse.json({ success: false, error: (revRes as any).error }, { status: 400 });
        }
        result = revRes;
        if (revRes && contrib.memberId) {
          const contributor = db.users.find((u) => u.id === contrib.memberId);
          const revComm = db.communities.find((c) => c.id === contrib.communityId);
          if (contributor?.identities?.telegramId && revComm) {
            const label =
              payload.decision === 'verified'
                ? 'Approved & Verified'
                : payload.decision === 'rejected'
                ? 'Rejected'
                : 'Revision Requested';
            await sendTelegramDirectMessage(
              contributor.identities.telegramId,
              `📣 <b>Contribution ${label}</b>\n\n<b>${contrib.title}</b>\nCommunity: ${revComm.name}\nReviewer: ${authUser!.name}${payload.reason ? `\nNote: ${String(payload.reason)}` : ''}`,
              undefined,
              env
            ).catch(() => {});
          }
        }
        break;
      }

      case 'file_dispute': {
        const filedById = authUser!.id;
        if (isUserSuspendedInCommunity(filedById, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot file disputes in this community.' },
            { status: 403 }
          );
        }
        if (payload.evidenceLinks) {
          const urlCheck = sanitizeUrlList(payload.evidenceLinks);
          if (!urlCheck.valid) {
            return NextResponse.json({ success: false, error: urlCheck.error }, { status: 400 });
          }
          payload.evidenceLinks = urlCheck.sanitized;
        }
        result = dbOperations.fileDispute({ ...payload, filedById });
        break;
      }

      case 'appeal_dispute': {
        const appealRes = dbOperations.appealDispute(
          String(payload.disputeId || ''),
          authUser!.id,
          String(payload.appealNotes || payload.appealReason || payload.reason || ''),
          payload.evidenceLinks
        );
        if (!appealRes.success) {
          return NextResponse.json({ success: false, error: appealRes.error }, { status: 400 });
        }
        result = appealRes.dispute;
        break;
      }

      case 'resolve_dispute': {
        const resolverId = authUser!.id;
        const dispute = db.disputes.find((d) => d.id === payload.disputeId);
        if (!dispute) {
          return NextResponse.json({ success: false, error: 'Dispute not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(resolverId, dispute.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can resolve disputes' },
            { status: 403 }
          );
        }
        result = dbOperations.resolveDispute(payload.disputeId, resolverId, payload.resolution, payload.decision);
        break;
      }

      case 'create_poll': {
        const creatorId = authUser!.id;
        if (isUserSuspendedInCommunity(creatorId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot create polls in this community.' },
            { status: 403 }
          );
        }
        result = dbOperations.createPoll({ ...payload, creatorId });
        break;
      }

      case 'create_commitment': {
        const committedById = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        if (isUserSuspendedInCommunity(committedById, commId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot create commitments in this community.' },
            { status: 403 }
          );
        }
        if (!String(payload.agreedWhat || '').trim()) {
          return NextResponse.json({ success: false, error: 'Commitment agreement description is required.' }, { status: 400 });
        }
        result = dbOperations.createCommitment({
          communityId: commId,
          agreedWhat: String(payload.agreedWhat),
          committedById,
          expectingDeliveryId: payload.expectingDeliveryId || 'usr_sarah',
          deadline: payload.deadline,
          relatedRequestId: payload.relatedRequestId
        });
        break;
      }

      case 'cast_vote': {
        const voterId = authUser!.id;
        const poll = db.polls.find((p) => p.id === payload.pollId);
        if (!poll) {
          return NextResponse.json({ success: false, error: 'Poll not found' }, { status: 404 });
        }
        if (isUserSuspendedInCommunity(voterId, poll.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot vote in this community.' },
            { status: 403 }
          );
        }
        result = dbOperations.castVote(payload.pollId, payload.alternativeId, voterId);
        break;
      }

      case 'convert_poll_to_plan': {
        const leadOwnerId = authUser!.id;
        const poll = db.polls.find((p) => p.id === payload.pollId);
        const role = getUserRoleInCommunity(leadOwnerId, poll?.communityId || 'comm_devforge');
        if (!['platform_admin', 'community_owner', 'admin', 'task_manager'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community staff can convert polls to execution plans' },
            { status: 403 }
          );
        }
        result = dbOperations.convertPollToPlan(payload.pollId, leadOwnerId, payload.planTitle, payload.agreedOutcome);
        break;
      }

      case 'create_link': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or staff can create action links' },
            { status: 403 }
          );
        }
        if (!String(payload.title || '').trim() || !String(payload.slug || '').trim()) {
          return NextResponse.json({ success: false, error: 'Link title and slug are required' }, { status: 400 });
        }
        result = dbOperations.createLink({
          communityId: commId,
          linkType: payload.linkType || 'link_9_help_request',
          slug: String(payload.slug),
          title: String(payload.title).trim(),
          description: String(payload.description || '').trim(),
          audience: payload.audience || 'public',
          requiredRole: payload.requiredRole || undefined,
          expiresAt: payload.expiresAt || undefined,
          maxUses: payload.maxUses ? Number(payload.maxUses) : undefined,
          targetEntityId: payload.targetEntityId || undefined
        });
        break;
      }

      case 'revoke_link': {
        const actorId = authUser!.id;
        const targetLink = db.links.find((l) => l.id === payload.linkId);
        const role = getUserRoleInCommunity(actorId, targetLink?.communityId || 'comm_devforge');
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or staff can revoke action links' },
            { status: 403 }
          );
        }
        result = dbOperations.revokeLink(payload.linkId);
        break;
      }

      case 'publish_knowledge': {
        const authorId = authUser!.id;
        if (isUserSuspendedInCommunity(authorId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot publish knowledge articles.' },
            { status: 403 }
          );
        }
        if (Array.isArray(payload.sources)) {
          for (const src of payload.sources) {
            if (src?.url) {
              const check = validateEvidenceUrl(src.url);
              if (!check.valid) {
                return NextResponse.json({ success: false, error: check.error }, { status: 400 });
              }
            }
          }
        }
        result = dbOperations.publishKnowledge({ ...payload, authorId });
        break;
      }

      case 'supersede_knowledge': {
        const authorId = authUser!.id;
        const oldArt = db.knowledge.find((k) => k.id === payload.oldArticleId);
        const role = getUserRoleInCommunity(authorId, oldArt?.communityId || 'comm_devforge');
        if (
          oldArt &&
          oldArt.authorId !== authorId &&
          !['platform_admin', 'community_owner', 'admin', 'reviewer'].includes(role)
        ) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only the author or community staff can supersede knowledge articles' },
            { status: 403 }
          );
        }
        result = dbOperations.supersedeKnowledge(payload.oldArticleId, payload.newContent, authorId);
        break;
      }

      case 'update_passport': {
        const targetUserId = authUser!.id;
        if (payload.passport?.portfolioLinks) {
          const check = sanitizeUrlList(payload.passport.portfolioLinks);
          if (!check.valid) {
            return NextResponse.json({ success: false, error: check.error }, { status: 400 });
          }
          payload.passport.portfolioLinks = check.sanitized;
        }
        result = dbOperations.updatePassport(targetUserId, payload.passport);
        break;
      }

      case 'update_privacy': {
        const targetUserId = authUser!.id;
        result = dbOperations.updatePrivacy(targetUserId, payload.privacy);
        break;
      }

      case 'update_passport_and_privacy': {
        const targetUserId = authUser!.id;
        if (payload.passport?.portfolioLinks) {
          const check = sanitizeUrlList(payload.passport.portfolioLinks);
          if (!check.valid) {
            return NextResponse.json({ success: false, error: check.error }, { status: 400 });
          }
          payload.passport.portfolioLinks = check.sanitized;
        }
        if (payload.passport) dbOperations.updatePassport(targetUserId, payload.passport);
        if (payload.privacy) dbOperations.updatePrivacy(targetUserId, payload.privacy);
        result = dbOperations.getUserById(targetUserId);
        break;
      }

      case 'export_my_data': {
        result = dbOperations.exportUserPersonalData(authUser!.id);
        break;
      }

      case 'delete_account': {
        const delRes = deleteUserAccount(authUser!.id, env);
        if (!delRes.success) {
          return NextResponse.json({ success: false, error: delRes.error }, { status: 400 });
        }
        await persistDatabaseNow(env);
        const res = NextResponse.json({ success: true, result: { deleted: true } });
        clearSessionCookie(res, { req });
        return res;
      }

      case 'link_platform': {
        const targetUserId = authUser!.id;
        if (payload.platform !== 'discord' && payload.platform !== 'telegram') {
          return NextResponse.json({ success: false, error: 'Invalid platform specified' }, { status: 400 });
        }
        if (!String(payload.id || '').trim()) {
          return NextResponse.json({ success: false, error: 'Platform ID is required' }, { status: 400 });
        }
        const linkRes = dbOperations.linkPlatformIdentity(targetUserId, payload.platform, String(payload.id), String(payload.username || ''));
        if (linkRes && 'error' in linkRes) {
          return NextResponse.json({ success: false, error: linkRes.error }, { status: 409 });
        }
        result = linkRes;
        break;
      }

      case 'unlink_platform': {
        const targetUserId = authUser!.id;
        if (payload.platform !== 'discord' && payload.platform !== 'telegram') {
          return NextResponse.json({ success: false, error: 'Invalid platform specified' }, { status: 400 });
        }
        result = dbOperations.unlinkPlatformIdentity(targetUserId, payload.platform);
        break;
      }

      case 'create_handoff':
        result = dbOperations.createHandoff({ ...payload, previousOwnerId: authUser!.id });
        break;

      case 'accept_handoff': {
        const actorId = authUser!.id;
        const handoff = db.handoffs.find((h) => h.id === payload.handoffId);
        if (!handoff) {
          return NextResponse.json({ success: false, error: 'Handoff not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, handoff.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'task_manager'].includes(role);
        if (actorId !== handoff.nextOwnerId && !isStaff) {
          return NextResponse.json(
            {
              success: false,
              error: 'Unauthorized: only the incoming owner or community staff can accept this handoff'
            },
            { status: 403 }
          );
        }
        result = dbOperations.acceptHandoff(payload.handoffId);
        break;
      }

      case 'declare_intent': {
        const memberId = authUser!.id;
        result = dbOperations.declareIntent({ ...payload, memberId });
        break;
      }

      case 'book_appointment': {
        const commId = payload.communityId || 'comm_devforge';
        if (isUserSuspendedInCommunity(authUser!.id, commId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot book office hours in this community.' },
            { status: 403 }
          );
        }
        const expert = (db.expertProfiles || []).find((e) => e.id === payload.expertProfileId);
        if (!expert) {
          return NextResponse.json({ success: false, error: 'Expert profile not found' }, { status: 404 });
        }
        if (!String(payload.requestedSlot || '').trim() || !String(payload.topic || '').trim()) {
          return NextResponse.json({ success: false, error: 'Slot and session topic are required' }, { status: 400 });
        }
        result = dbOperations.bookAppointment({
          communityId: expert.communityId || commId,
          expertProfileId: expert.id,
          requestedSlot: String(payload.requestedSlot).trim(),
          topic: String(payload.topic).trim(),
          memberId: authUser!.id
        });
        break;
      }

      case 'upsert_expert_profile': {
        const commId = payload.communityId || 'comm_devforge';
        if (isUserSuspendedInCommunity(authUser!.id, commId)) {
          return NextResponse.json({ success: false, error: 'Suspended members cannot publish expert profiles' }, { status: 403 });
        }
        const skillsArr = Array.isArray(payload.declaredSkills)
          ? payload.declaredSkills
          : String(payload.declaredSkills || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        const slotsArr = Array.isArray(payload.availableSlots)
          ? payload.availableSlots
          : String(payload.availableSlots || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        const catsArr = Array.isArray(payload.assistanceCategories)
          ? payload.assistanceCategories
          : String(payload.assistanceCategories || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        result = dbOperations.upsertExpertProfile({
          communityId: commId,
          memberId: authUser!.id,
          declaredSkills: skillsArr,
          experienceBio: String(payload.experienceBio || '').trim(),
          availableHoursPerWeek: Number(payload.availableHoursPerWeek || 4),
          assistanceCategories: catsArr,
          availableSlots: slotsArr
        });
        break;
      }

      case 'update_appointment_status': {
        const apt = (db.appointments || []).find((a) => a.id === payload.appointmentId);
        if (!apt) {
          return NextResponse.json({ success: false, error: 'Appointment not found' }, { status: 404 });
        }
        const expert = (db.expertProfiles || []).find((e) => e.id === apt.expertProfileId);
        const role = getUserRoleInCommunity(authUser!.id, apt.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role);
        if (authUser!.id !== apt.memberId && authUser!.id !== expert?.memberId && !isStaff) {
          return NextResponse.json({ success: false, error: 'Unauthorized to modify this appointment' }, { status: 403 });
        }
        const validStatuses = ['requested', 'confirmed', 'completed', 'cancelled'];
        if (!validStatuses.includes(payload.status)) {
          return NextResponse.json({ success: false, error: 'Invalid appointment status' }, { status: 400 });
        }
        result = dbOperations.updateAppointmentStatus(apt.id, authUser!.id, payload.status);
        break;
      }

      case 'execute_agent_kit': {
        const actorId = authUser!.id;
        const kit = db.agentKits.find((a) => a.id === payload.agentKitId);
        if (!kit) {
          return NextResponse.json({ success: false, error: 'Agent workflow kit not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, kit.communityId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator', 'task_manager'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community staff can run automation kits' },
            { status: 403 }
          );
        }
        const proAutoCheck = verifyCommunityEntitlement(kit.communityId, 'advanced_automations');
        if (!proAutoCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proAutoCheck.reason, upgradeUrl: proAutoCheck.upgradeUrl },
            { status: 403 }
          );
        }
        result = dbOperations.executeAgentKit(payload.agentKitId, payload.outcomeDesc);
        break;
      }

      case 'send_recovery_prompt': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or moderators can send recovery prompts' },
            { status: 403 }
          );
        }
        if (!payload.targetUserId) {
          return NextResponse.json({ success: false, error: 'targetUserId is required' }, { status: 400 });
        }
        result = dbOperations.sendRecoveryPrompt(commId, payload.targetUserId, actorId);
        if (!result) {
          return NextResponse.json({ success: false, error: 'Target user not found' }, { status: 404 });
        }
        break;
      }

      case 'export_audit_logs': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or staff can export audit logs' },
            { status: 403 }
          );
        }
        const proExportCheck = verifyCommunityEntitlement(commId, 'api_webhooks');
        if (!proExportCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proExportCheck.reason, upgradeUrl: proExportCheck.upgradeUrl },
            { status: 403 }
          );
        }
        const logs = dbOperations.getAuditLogs(commId);
        const csvHeader = 'id,communityId,actorId,action,details,timestamp\n';
        const csvRows = logs
          .map((l) =>
            [
              sanitizeCsvCell(l.id),
              sanitizeCsvCell(l.communityId),
              sanitizeCsvCell(l.actorId),
              sanitizeCsvCell(l.action),
              sanitizeCsvCell(l.details),
              sanitizeCsvCell(l.timestamp)
            ].join(',')
          )
          .join('\n');
        const fullCsv = csvHeader + csvRows;
        result = {
          logs,
          csv: fullCsv,
          content: fullCsv,
          filename: `${commId}-audit-logs.csv`,
          exportedAt: new Date().toISOString()
        };
        break;
      }

      case 'simulate_discord_command': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: staff role required' }, { status: 403 });
        }
        result = dbOperations.runDiscordCommandSimulation(payload.commandName, payload.role, payload.inputParams);
        break;
      }

      case 'run_e2e_tests': {
        if (authUser!.platformRole !== 'platform_admin' && authUser!.platformRole !== 'community_owner') {
          const ownsAny = db.communities.some((c) => c.ownerId === authUser!.id);
          if (!ownsAny) {
            return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
          }
        }
        result = runAllJourneyVerifications();
        break;
      }

      case 'set_data_mode': {
        if (env.NODE_ENV === 'production') {
          return NextResponse.json({ success: false, error: 'Demo sandbox switching is disabled in production' }, { status: 403 });
        }
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        const isAnyOwner = db.communities.some((c) => c.ownerId === actorId);
        if (!isAnyOwner && !['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can change platform data mode' },
            { status: 403 }
          );
        }
        result = dbOperations.setDataMode(payload.mode);
        break;
      }

      case 'reset_to_clean_production': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        const isAnyOwner = db.communities.some((c) => c.ownerId === actorId);
        if (!isAnyOwner && !['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can reset workspace data' },
            { status: 403 }
          );
        }
        result = dbOperations.resetToCleanProduction(payload.communityId);
        break;
      }

      case 'restore_demo_seed': {
        if (env.NODE_ENV === 'production') {
          return NextResponse.json({ success: false, error: 'Restricted in production environment' }, { status: 403 });
        }
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        const isAnyOwner = db.communities.some((c) => c.ownerId === actorId);
        if (!isAnyOwner && !['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can restore demo seed' },
            { status: 403 }
          );
        }
        result = dbOperations.restoreDemoSeed();
        break;
      }

      case 'create_identity_challenge': {
        const targetUserId = authUser!.id;
        result = dbOperations.createIdentityChallenge(targetUserId, payload.platform);
        break;
      }

      case 'verify_identity_challenge':
        result = dbOperations.verifyIdentityChallenge(payload.code, payload.platformUserId, payload.platformUsername);
        break;

      case 'update_member_role': {
        const actorId = authUser!.id;
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can manage member roles' },
            { status: 403 }
          );
        }
        result = dbOperations.updateCommunityMemberRole(payload.communityId, payload.userId, payload.role, actorId);
        break;
      }

      case 'update_community_config': {
        const actorId = authUser!.id;
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can configure community settings' },
            { status: 403 }
          );
        }
        result = dbOperations.updateCommunityConfig(payload.communityId, payload.updates || payload.config || {});
        break;
      }

      case 'create_group_connection_challenge': {
        const actorId = authUser!.id;
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can connect bots and groups' },
            { status: 403 }
          );
        }
        result = dbOperations.createGroupConnectionChallenge(payload.communityId, actorId, payload.platform || 'telegram');
        break;
      }

      case 'connect_discord_guild': {
        const actorId = authUser!.id;
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can connect Discord servers' },
            { status: 403 }
          );
        }
        result = dbOperations.connectDiscordGuild(
          payload.communityId,
          payload.serverId,
          payload.serverName,
          payload.channelId,
          payload.permissions
        );
        break;
      }

      case 'verify_telegram_group': {
        const actorId = authUser!.id;
        if (payload.communityId) {
          const role = getUserRoleInCommunity(actorId, payload.communityId);
          if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
            return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
          }
        }
        result = dbOperations.verifyTelegramGroupConnection(
          payload.code,
          payload.chatId,
          payload.groupTitle,
          payload.senderId || actorId,
          payload.senderUsername || authUser!.name
        );
        break;
      }

      case 'disconnect_platform': {
        const actorId = authUser!.id;
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can disconnect integrations' },
            { status: 403 }
          );
        }
        result = dbOperations.disconnectPlatform(payload.communityId, payload.platform, payload.serverId || payload.groupId);
        break;
      }

      case 'save_menu_message': {
        const actorId = authUser!.id;
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can publish community menus' },
            { status: 403 }
          );
        }
        result = dbOperations.saveMenuMessage(payload.communityId, payload.platform, payload.messageId, payload.channelId);
        break;
      }

      case 'update_user_profile': {
        const targetUserId = authUser!.id;
        const targetUser = db.users.find((u) => u.id === targetUserId);
        if (!targetUser) {
          return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
        }
        if (payload.name) targetUser.name = payload.name;
        if (payload.bio !== undefined) {
          targetUser.bio = payload.bio;
          if (targetUser.passport) targetUser.passport.biography = payload.bio;
        }
        if (Array.isArray(payload.languages) && targetUser.passport) {
          targetUser.passport.languages = payload.languages;
        }
        saveDatabase(db);
        result = { success: true, user: targetUser };
        break;
      }

      case 'create_announcement': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community staff can publish announcements' },
            { status: 403 }
          );
        }
        if (!String(payload.title || '').trim() || !String(payload.message || '').trim()) {
          return NextResponse.json({ success: false, error: 'Announcement title and message are required' }, { status: 400 });
        }
        result = await dbOperations.createAnnouncement(
          {
            communityId: commId,
            authorId: actorId,
            title: payload.title,
            message: payload.message,
            category: payload.category || 'update',
            pinned: Boolean(payload.pinned),
            channels: payload.channels || { inApp: true, discord: false, telegram: false }
          },
          env
        );
        break;
      }

      case 'toggle_announcement_pin': {
        const actorId = authUser!.id;
        const ann = (db.announcements || []).find((a) => a.id === payload.announcementId);
        const role = getUserRoleInCommunity(actorId, ann?.communityId || payload.communityId || 'comm_devforge');
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community staff can pin announcements' },
            { status: 403 }
          );
        }
        result = dbOperations.toggleAnnouncementPin(payload.announcementId);
        break;
      }

      case 'create_invite_code': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can create invite codes' },
            { status: 403 }
          );
        }
        result = dbOperations.createInviteCode({
          communityId: commId,
          createdBy: actorId,
          roleAssigned: payload.roleAssigned || 'member',
          maxUses: Number(payload.maxUses || 25),
          expiresInDays: payload.expiresInDays ? Number(payload.expiresInDays) : undefined
        });
        break;
      }

      case 'revoke_invite_code': {
        const actorId = authUser!.id;
        const inv = (db.inviteCodes || []).find((i) => i.id === payload.inviteId);
        const role = getUserRoleInCommunity(actorId, inv?.communityId || payload.communityId || 'comm_devforge');
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can revoke invite codes' },
            { status: 403 }
          );
        }
        result = dbOperations.revokeInviteCode(payload.inviteId);
        break;
      }

      case 'redeem_invite_code': {
        const userId = authUser!.id;
        const normalizedCode = String(payload.code || '').trim().toUpperCase();
        const inv = (db.inviteCodes || []).find((i) => i.code.toUpperCase() === normalizedCode);
        if (inv) {
          if (isUserSuspendedInCommunity(userId, inv.communityId)) {
            return NextResponse.json(
              { success: false, error: 'Your membership in this community is currently suspended.' },
              { status: 403 }
            );
          }
          const alreadyMember = db.memberships?.some((m) => m.communityId === inv.communityId && m.userId === userId);
          if (!alreadyMember) {
            const limitCheck = verifyCommunityEntitlement(inv.communityId, 'member_limit');
            if (!limitCheck.allowed) {
              return NextResponse.json(
                {
                  success: false,
                  error: limitCheck.reason,
                  upgradeUrl: limitCheck.upgradeUrl
                },
                { status: 403 }
              );
            }
          }
        }
        if (isSupabaseConfigured(env)) {
          const rpc = await redeemInviteAtomicInSupabase(String(payload.code || ''), env);
          if (rpc && !rpc.redeemed) {
            return NextResponse.json(
              { success: false, error: `Invite code rejected (${rpc.reason})` },
              { status: 400 }
            );
          }
        }
        const redeemed = dbOperations.redeemInviteCode(String(payload.code || ''), userId);
        if (!redeemed.success) {
          return NextResponse.json(
            { success: false, error: redeemed.error || 'Failed to redeem invite code' },
            { status: 400 }
          );
        }
        result = redeemed;
        break;
      }

      case 'moderate_member': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: moderation requires admin or moderator role' },
            { status: 403 }
          );
        }
        const modAction = payload.modAction || payload.moderationAction || payload.actionType || payload.decision;
        if (!payload.targetUserId || !['warn', 'suspend', 'reinstate', 'remove'].includes(modAction)) {
          return NextResponse.json(
            {
              success: false,
              error: 'Valid targetUserId and moderation action (warn|suspend|reinstate|remove) are required'
            },
            { status: 400 }
          );
        }
        result = dbOperations.moderateMember({
          communityId: commId,
          targetUserId: payload.targetUserId,
          actorId,
          action: modAction,
          reason: String(payload.reason || 'Moderated by community staff')
        });
        break;
      }

      case 'create_task': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'task_manager', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community staff or task managers can create direct tasks' },
            { status: 403 }
          );
        }
        if (!String(payload.title || '').trim()) {
          return NextResponse.json({ success: false, error: 'Task title is required' }, { status: 400 });
        }
        result = dbOperations.createDirectTask({
          communityId: commId,
          creatorId: actorId,
          title: payload.title,
          description: payload.description || payload.title,
          expectedOutput: payload.expectedOutput,
          acceptanceCriteria: payload.acceptanceCriteria,
          assigneeId: payload.assigneeId || undefined,
          deadline: payload.deadline,
          checklistItems: Array.isArray(payload.checklistItems) ? payload.checklistItems : undefined,
          rewardRecognition: payload.rewardRecognition
        });
        {
          const taskComm = db.communities.find((c) => c.id === result.communityId);
          if (taskComm) {
            await broadcastCommunityAlert({
              community: taskComm,
              category: 'task',
              title: `🎯 New QuestLoop Task: ${result.title}`,
              body: `Expected: ${String(result.expectedOutput || '').slice(0, 220)}\nCreated by: ${authUser!.name}`,
              callbackDataTelegram: `tsk_view:${result.id}`,
              discordCustomId: `btn_task_claim:${result.id}`,
              discordButtonLabel: 'Claim / View Task',
              explicitEnv: env
            }).catch(() => {});
          }
        }
        break;
      }

      case 'claim_task': {
        const userId = authUser!.id;
        const taskForCheck = db.tasks.find((t) => t.id === payload.taskId);
        if (taskForCheck && isUserSuspendedInCommunity(userId, taskForCheck.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot claim tasks in this community.' },
            { status: 403 }
          );
        }
        if (isSupabaseConfigured(env)) {
          const rpc = await claimTaskAtomicInSupabase(payload.taskId, userId, env);
          if (rpc && !rpc.claimed) {
            return NextResponse.json(
              { success: false, error: 'Task is already assigned to another contributor.' },
              { status: 409 }
            );
          }
        }
        const claimed = dbOperations.claimTask(payload.taskId, userId);
        if (!claimed) {
          return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
        }
        if ((claimed as any).error) {
          return NextResponse.json({ success: false, error: (claimed as any).error }, { status: 409 });
        }
        result = claimed;
        break;
      }

      case 'decline_offer': {
        const actorId = authUser!.id;
        const offer = db.offers.find((o) => o.id === payload.offerId);
        if (!offer) {
          return NextResponse.json({ success: false, error: 'Offer not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, offer.communityId);
        if (!['platform_admin', 'community_owner', 'admin', 'task_manager'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or managers can decline offers' },
            { status: 403 }
          );
        }
        result = dbOperations.declineOffer(payload.offerId, actorId, payload.reason);
        break;
      }

      case 'create_event': {
        const actorId = authUser!.id;
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only organizers or admins can create events' },
            { status: 403 }
          );
        }
        if (!String(payload.title || '').trim() || !String(payload.date || '').trim()) {
          return NextResponse.json({ success: false, error: 'Event title and date are required' }, { status: 400 });
        }
        result = dbOperations.createEvent({
          communityId: commId,
          title: payload.title,
          description: payload.description || '',
          date: payload.date,
          location: payload.location || 'Community Hub',
          creatorId: actorId
        });
        break;
      }

      case 'rsvp_event': {
        const userId = authUser!.id;
        const evtForCheck = db.events.find((e) => e.id === payload.eventId);
        if (!evtForCheck) {
          return NextResponse.json({ success: false, error: 'Event not found' }, { status: 404 });
        }
        if (isUserSuspendedInCommunity(userId, evtForCheck.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Suspended members cannot RSVP to community events.' },
            { status: 403 }
          );
        }
        result = dbOperations.rsvpEvent(payload.eventId, userId);
        break;
      }

      case 'confirm_event_attendance': {
        const actorId = authUser!.id;
        const evt = db.events.find((e) => e.id === payload.eventId);
        const role = getUserRoleInCommunity(actorId, evt?.communityId || payload.communityId || 'comm_devforge');
        if (!['platform_admin', 'community_owner', 'admin', 'event_organizer', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only event organizers or admins can confirm attendance' },
            { status: 403 }
          );
        }
        result = dbOperations.confirmEventAttendance(payload.eventId, payload.userId, actorId, payload.evidenceNote);
        break;
      }

      case 'endorse_member_skill': {
        const actorId = authUser!.id;
        if (actorId === payload.targetUserId) {
          return NextResponse.json({ success: false, error: 'You cannot endorse your own skill' }, { status: 400 });
        }
        result = dbOperations.endorseMemberSkill(payload.targetUserId, payload.skillName, actorId, payload.communityId);
        break;
      }

      case 'mark_notification_read': {
        const notifId = payload.notificationId || payload.notifId;
        const notif = db.notifications.find((n) => n.id === notifId);
        if (notif && notif.userId !== authUser!.id && authUser!.platformRole !== 'platform_admin') {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: cannot mark another user notification read' },
            { status: 403 }
          );
        }
        result = dbOperations.markNotificationRead(notifId);
        break;
      }

      case 'mark_all_notifications_read': {
        result = dbOperations.markAllNotificationsRead(authUser!.id);
        break;
      }

      // --- PRO FEATURE ACTIONS ---
      case 'update_community_branding': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const proBrandCheck = verifyCommunityEntitlement(commId, 'custom_branding');
        if (!proBrandCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proBrandCheck.reason, upgradeUrl: proBrandCheck.upgradeUrl },
            { status: 403 }
          );
        }
        result = dbOperations.updateCommunityBranding(commId, payload.branding || payload);
        if (!result) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        break;
      }

      case 'create_scheduled_post': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: staff role required' }, { status: 403 });
        }
        const proSchedCheck = verifyCommunityEntitlement(commId, 'scheduled_publishing');
        if (!proSchedCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proSchedCheck.reason, upgradeUrl: proSchedCheck.upgradeUrl },
            { status: 403 }
          );
        }
        if (!String(payload.title || '').trim() || !String(payload.message || '').trim() || !payload.scheduledFor) {
          return NextResponse.json(
            { success: false, error: 'Title, message, and scheduledFor timestamp are required.' },
            { status: 400 }
          );
        }
        result = dbOperations.createScheduledPost({
          communityId: commId,
          authorId: authUser!.id,
          title: payload.title,
          message: payload.message,
          scheduledFor: payload.scheduledFor,
          channels: payload.channels
        });
        break;
      }

      case 'cancel_scheduled_post': {
        const post = (db.scheduledPosts || []).find((p) => p.id === payload.postId);
        if (!post) {
          return NextResponse.json({ success: false, error: 'Scheduled post not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, post.communityId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
        }
        result = dbOperations.cancelScheduledPost(post.id);
        break;
      }

      case 'run_scheduled_posts': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
        }
        const proSchedCheck = verifyCommunityEntitlement(commId, 'scheduled_publishing');
        if (!proSchedCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proSchedCheck.reason, upgradeUrl: proSchedCheck.upgradeUrl },
            { status: 403 }
          );
        }
        result = await dbOperations.processDueScheduledPosts(env, commId);
        break;
      }

      case 'create_api_key': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const proApiCheck = verifyCommunityEntitlement(commId, 'api_webhooks');
        if (!proApiCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proApiCheck.reason, upgradeUrl: proApiCheck.upgradeUrl },
            { status: 403 }
          );
        }
        if (!String(payload.name || '').trim()) {
          return NextResponse.json({ success: false, error: 'API key name is required' }, { status: 400 });
        }
        result = dbOperations.createCommunityApiKey({
          communityId: commId,
          name: payload.name,
          createdBy: authUser!.id,
          scopes: payload.scopes
        });
        break;
      }

      case 'revoke_api_key': {
        const keyRec = (db.communityApiKeys || []).find((k) => k.id === payload.keyId);
        if (!keyRec) {
          return NextResponse.json({ success: false, error: 'API key not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, keyRec.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
        }
        result = dbOperations.revokeCommunityApiKey(keyRec.id);
        break;
      }

      case 'create_outbound_webhook': {
        const commId = payload.communityId || 'comm_devforge';
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const proHookCheck = verifyCommunityEntitlement(commId, 'api_webhooks');
        if (!proHookCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proHookCheck.reason, upgradeUrl: proHookCheck.upgradeUrl },
            { status: 403 }
          );
        }
        if (!String(payload.name || '').trim() || !String(payload.url || '').trim()) {
          return NextResponse.json({ success: false, error: 'Webhook name and URL are required' }, { status: 400 });
        }
        const hookRes = dbOperations.createOutboundWebhook(
          {
            communityId: commId,
            name: payload.name,
            url: payload.url,
            events: payload.events,
            createdBy: authUser!.id
          },
          env
        );
        if (!hookRes.success) {
          return NextResponse.json({ success: false, error: hookRes.error }, { status: 400 });
        }
        result = hookRes;
        break;
      }

      case 'delete_outbound_webhook': {
        const hookRec = (db.outboundWebhooks || []).find((w) => w.id === payload.webhookId);
        if (!hookRec) {
          return NextResponse.json({ success: false, error: 'Outbound webhook not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, hookRec.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
        }
        result = dbOperations.deleteOutboundWebhook(hookRec.id, env);
        break;
      }

      case 'update_commitment_status': {
        const com = (db.commitments || []).find((c) => c.id === payload.commitmentId);
        if (!com) {
          return NextResponse.json({ success: false, error: 'Commitment not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, com.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'moderator', 'task_manager'].includes(role);
        if (authUser!.id !== com.committedById && authUser!.id !== com.expectingDeliveryId && !isStaff) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only commitment participants or community staff can update status' },
            { status: 403 }
          );
        }
        const allowedStatuses = ['active', 'fulfilled', 'disputed', 'rescheduled'];
        if (!allowedStatuses.includes(payload.status)) {
          return NextResponse.json({ success: false, error: 'Invalid commitment status' }, { status: 400 });
        }
        result = dbOperations.updateCommitmentStatus(com.id, authUser!.id, payload.status, payload.note);
        break;
      }

      case 'create_attestation': {
        const commId = payload.communityId || 'comm_devforge';
        if (isUserSuspendedInCommunity(authUser!.id, commId)) {
          return NextResponse.json({ success: false, error: 'Suspended members cannot create attestations' }, { status: 403 });
        }
        const objective = String(payload.relatedObjective || '').trim();
        const statement = String(payload.partyOneStatement || '').trim();
        const partyTwoId = String(payload.partyTwoId || '').trim();
        if (!objective || !statement || !partyTwoId) {
          return NextResponse.json(
            { success: false, error: 'Objective, counterparty user, and statement are required' },
            { status: 400 }
          );
        }
        if (partyTwoId === authUser!.id) {
          return NextResponse.json(
            { success: false, error: 'Mutual attestation requires a second community member' },
            { status: 400 }
          );
        }
        const rawLinks = Array.isArray(payload.evidenceLinks)
          ? payload.evidenceLinks
          : String(payload.evidenceLinks || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
        let safeEvidenceLinks: string[] = [];
        if (rawLinks.length > 0) {
          const evCheck = sanitizeUrlList(rawLinks);
          if (!evCheck.valid) {
            return NextResponse.json({ success: false, error: evCheck.error }, { status: 400 });
          }
          safeEvidenceLinks = evCheck.sanitized;
        }
        result = dbOperations.createMutualAttestation({
          communityId: commId,
          relatedObjective: objective,
          partyOneId: authUser!.id,
          partyOneStatement: statement,
          partyTwoId,
          evidenceLinks: safeEvidenceLinks
        });
        break;
      }

      case 'confirm_attestation': {
        const att = (db.attestations || []).find((a) => a.id === payload.attestationId);
        if (!att) {
          return NextResponse.json({ success: false, error: 'Mutual attestation not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, att.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role);
        if (authUser!.id !== att.partyTwoId && authUser!.id !== att.partyOneId && !isStaff) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only attestation parties or community moderators can sign' },
            { status: 403 }
          );
        }
        const decision = payload.decision === 'dispute' ? 'dispute' : 'agree';
        result = dbOperations.confirmMutualAttestation(att.id, authUser!.id, payload.statement, decision);
        break;
      }

      case 'update_bot_settings': {
        const commId = String(payload.communityId || '').trim();
        const platform = payload.platform === 'telegram' ? 'telegram' : payload.platform === 'discord' ? 'discord' : null;
        if (!commId || !platform) {
          return NextResponse.json(
            { success: false, error: 'communityId and platform (discord | telegram) are required' },
            { status: 400 }
          );
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can update bot settings' },
            { status: 403 }
          );
        }
        const comm = db.communities.find((c) => c.id === commId);
        if (!comm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }

        const validRoles = new Set<UserRole>([
          'platform_admin',
          'community_owner',
          'admin',
          'moderator',
          'reviewer',
          'event_organizer',
          'task_manager',
          'expert',
          'member'
        ]);
        const incomingSvc = (payload.serviceSettings || {}) as BotServiceSettings;
        const sanitizedSvc: BotServiceSettings = {
          ...(incomingSvc.autoBroadcastRequests !== undefined ? { autoBroadcastRequests: Boolean(incomingSvc.autoBroadcastRequests) } : {}),
          ...(incomingSvc.autoBroadcastTasks !== undefined ? { autoBroadcastTasks: Boolean(incomingSvc.autoBroadcastTasks) } : {}),
          ...(incomingSvc.autoBroadcastContributions !== undefined ? { autoBroadcastContributions: Boolean(incomingSvc.autoBroadcastContributions) } : {}),
          ...(incomingSvc.enableHelpRequests !== undefined ? { enableHelpRequests: Boolean(incomingSvc.enableHelpRequests) } : {}),
          ...(incomingSvc.enableTasks !== undefined ? { enableTasks: Boolean(incomingSvc.enableTasks) } : {}),
          ...(incomingSvc.enableContributions !== undefined ? { enableContributions: Boolean(incomingSvc.enableContributions) } : {}),
          ...(incomingSvc.enableEvents !== undefined ? { enableEvents: Boolean(incomingSvc.enableEvents) } : {}),
          ...(Array.isArray(incomingSvc.allowedCreatorRoles)
            ? { allowedCreatorRoles: incomingSvc.allowedCreatorRoles.filter((r) => validRoles.has(r)) }
            : {}),
          ...(Array.isArray(incomingSvc.allowedReviewerRoles)
            ? { allowedReviewerRoles: incomingSvc.allowedReviewerRoles.filter((r) => validRoles.has(r)) }
            : {})
        };

        const channelIdPatch = payload.channelId !== undefined ? String(payload.channelId || '').trim() : undefined;
        const channelNamePatch = payload.channelName !== undefined ? String(payload.channelName || '').trim() : undefined;

        const updatedComm = dbOperations.updateCommunityBotSettings(commId, platform, {
          ...(channelIdPatch !== undefined ? { channelId: channelIdPatch } : {}),
          ...(channelNamePatch !== undefined ? { channelName: channelNamePatch } : {}),
          serviceSettings: sanitizedSvc,
          readiness:
            platform === 'discord'
              ? {
                  mappingValid: Boolean(
                    comm.discordConfig?.connected &&
                      comm.discordConfig?.serverId &&
                      (channelIdPatch !== undefined ? channelIdPatch : comm.discordConfig?.channelId)
                  )
                }
              : {
                  mappingValid: Boolean(comm.telegramConfig?.connected && comm.telegramConfig?.groupId)
                }
        });

        db.auditLogs.unshift({
          id: `aud_botcfg_${Date.now()}`,
          communityId: commId,
          actorId: authUser!.id,
          action: 'bot_settings_updated',
          details: `Updated ${platform} bot settings & channel mapping for ${comm.name}`,
          timestamp: new Date().toISOString()
        });
        saveDatabase(db);

        result = {
          community: updatedComm,
          readiness: updatedComm ? computeBotReadinessChecklist(updatedComm, platform, env) : null
        };
        break;
      }

      case 'get_bot_diagnostics': {
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: staff role required' }, { status: 403 });
        }
        const comm = db.communities.find((c) => c.id === commId);
        if (!comm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const platformFilter =
          payload.platform === 'discord' || payload.platform === 'telegram' ? payload.platform : undefined;
        result = {
          discordReadiness: computeBotReadinessChecklist(comm, 'discord', env),
          telegramReadiness: computeBotReadinessChecklist(comm, 'telegram', env),
          logs: dbOperations.getBotInteractionLogs(commId, platformFilter, 40)
        };
        break;
      }

      case 'send_bot_test_message': {
        const commId = String(payload.communityId || '').trim();
        const platform = payload.platform === 'telegram' ? 'telegram' : payload.platform === 'discord' ? 'discord' : null;
        if (!commId || !platform) {
          return NextResponse.json(
            { success: false, error: 'communityId and platform (discord | telegram) are required' },
            { status: 400 }
          );
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can send test messages' },
            { status: 403 }
          );
        }
        const testRes = await sendOwnerBotTestMessage(commId, platform, authUser!.id, env);
        const refreshedComm = getDatabase().communities.find((c) => c.id === commId) || null;
        if (!testRes.ok) {
          return NextResponse.json(
            {
              success: false,
              error: testRes.message,
              testResult: testRes,
              readiness: refreshedComm ? computeBotReadinessChecklist(refreshedComm, platform, env) : null
            },
            { status: 400 }
          );
        }
        return NextResponse.json({
          success: true,
          result: {
            testResult: testRes,
            community: refreshedComm,
            readiness: refreshedComm ? computeBotReadinessChecklist(refreshedComm, platform, env) : null
          },
          item: testRes
        });
      }

      default:
        return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
    }

    await persistDatabaseNow(env);
    return NextResponse.json({ success: true, result, item: result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
