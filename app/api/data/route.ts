// Community OS — Central Data & Actions API Route with Server-Side Authorization
import { NextRequest, NextResponse } from 'next/server';
import { dbOperations, ensureDatabaseHydrated, getDatabase, isMembershipActive, persistDatabaseNow, saveDatabase } from '@/lib/db/store';
import { CURRENT_PRIVACY_POLICY_VERSION, CURRENT_TERMS_VERSION } from '@/lib/constants/legal';
import { getDisplayEmail, isValidSocialHandle } from '@/lib/utils/identityDisplay';
import { computeCommunityAnalytics } from '@/lib/services/analytics';
import { runAllJourneyVerifications } from '@/lib/services/testingSuite';
import {
  canDeleteUserAccount,
  clearSessionCookie,
  deleteUserAccount,
  getAuthenticatedUserFromRequest,
  getUserRoleInCommunity
} from '@/lib/services/auth';
import {
  getCommunitySubscription,
  getCommunityEntitlements,
  getOwnerBillingWorkspace,
  getBillingWorkspaceSummary,
  getBillingTargetsForOwner,
  parseBillingScopeKey,
  getWhopPlanPricing,
  trackMonthlyActiveMemberForCommunity,
  verifyCommunityEntitlement,
  trackReferralEvent,
  countOwnerFreeWorkspaces,
  MAX_FREE_WORKSPACES_PER_OWNER,
  MEMBER_CAPACITY_MESSAGE
} from '@/lib/services/subscriptionService';
import {
  claimTaskAtomicInSupabase,
  redeemInviteAtomicInSupabase,
  acceptOfferAtomicInSupabase,
  deleteExternalAuthFromSupabase,
  deleteUserFromSupabase,
  deleteCommunityWorkspaceDataFromSupabase,
  isSupabaseConfigured
} from '@/lib/db/supabase';
import {
  DISCORD_DISCOVERY_COOKIE_NAME,
  verifyCookiePayload,
  verifyCsrfProtection
} from '@/lib/services/securityConfig';
import { checkRateLimitAsync, getClientIp } from '@/lib/services/rateLimit';
import { isValidHttpUrl, safeParseJsonBody, sanitizeUrlList, validateEvidenceUrl } from '@/lib/services/validation';
import {
  broadcastCommunityAlert,
  computeBotReadinessChecklist,
  sendDiscordDirectMessage,
  sendOwnerBotTestMessage,
  sendTelegramDirectMessage,
  syncDiscordMemberRoles
} from '@/lib/services/botDomainService';
import {
  awardCustomBadgeToMember,
  buildCommunityExperienceState,
  completeDailyQuest,
  createOwnerChallenge,
  createOwnerCommunityTeam,
  createOwnerCustomBadge,
  evaluateAndAwardBadges,
  exportCommunityExperienceCsv,
  getPublicAchievementCardSummary,
  giveMemberKudos,
  joinCommunityChallenge,
  performDailyCheckIn,
  recordMemberSmallWin,
  requestOrRefreshMeetMatch,
  respondMeetMatch,
  submitQotdAnswer,
  updateMemberExperiencePreferences,
  updateOwnerExperienceSettings
} from '@/lib/services/experienceService';
import { getPersonalShareLinkSlotSummary } from '@/lib/services/walletAndTrialsService';
import { resolveRuntimeEnvAsync } from '@/lib/env';
import { BotServiceSettings, Community, User, UserRole } from '@/lib/types';

function sanitizeCsvCell(val: unknown): string {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

function redactUserForViewer(
  u: User,
  viewer: User | null,
  isStaffViewer: boolean,
  includePrivateEmail = false
): User {
  const isSelf = Boolean(viewer && viewer.id === u.id);
  const canSeeEmail = isSelf || viewer?.platformRole === 'platform_admin' || includePrivateEmail;
  if (isSelf || isStaffViewer) {
    return canSeeEmail ? u : { ...u, email: '' };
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
    identities: privacy.showContact === false ? {} : u.identities,
    passport: {
      ...u.passport,
      biography: privacy.showBio ? u.passport?.biography || '' : '',
      skills: visibleSkills,
      portfolioLinks: privacy.showPortfolio === false ? [] : u.passport?.portfolioLinks || []
    }
  };
}

export async function GET(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
  try {
    const url = new URL(req.url);
    const publicPassportUserId = url.searchParams.get('publicPassportUserId');
    const publicOutcomeId = url.searchParams.get('publicOutcomeId');
    const publicContributionId = url.searchParams.get('publicContributionId');
    const validateInviteCodeParam = url.searchParams.get('validateInvite');
    const requestedCommunityId = url.searchParams.get('communityId');
    const requestedScopeKey = String(url.searchParams.get('scopeKey') || '').trim();

    await ensureDatabaseHydrated(env);
    const authUser = await getAuthenticatedUserFromRequest(req, env);
    const db = getDatabase();

    // Scoped Public Invite Pre-Check (?validateInvite=CODE)
    if (validateInviteCodeParam !== null) {
      const check = dbOperations.validateInviteCode(validateInviteCodeParam);
      return NextResponse.json({
        success: true,
        inviteValidation: {
          valid: check.valid,
          reason: check.valid ? 'valid' : check.reason,
          error: check.valid ? undefined : check.error,
          code: check.invite?.code || validateInviteCodeParam.trim().toUpperCase(),
          communityId: check.community?.id || null,
          communityName: check.community?.name || null,
          communityAvatar: check.community?.avatar || null,
          roleAssigned: check.invite?.roleAssigned || 'member',
          requireGroupVerification: Boolean(check.invite?.requireGroupVerification),
          telegramConnected: Boolean(check.community?.telegramConfig?.connected),
          discordConnected: Boolean(check.community?.discordConfig?.connected)
        }
      });
    }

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
        (c) => c.memberId === target.id && c.reviewStatus === 'verified' && c.sharingValidity !== false
      );
      const userOutcomes = db.outcomes.filter(
        (o) =>
          o.participatingMemberIds.includes(target.id) &&
          (isSelf || isPlatformAdmin || (o.shareable && o.confirmationStatus === 'verified'))
      );
      const userPortfolio =
        isSelf || isPlatformAdmin || target.privacy?.showPortfolio !== false
          ? db.portfolioItems.filter((p) => p.userId === target.id && (isSelf || p.isPublic))
          : [];
      const showCommunities = isSelf || isPlatformAdmin || target.privacy?.showCommunities !== false;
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
          communities: showCommunities
            ? db.communities
                .filter((c) => userCommunityIds.has(c.id) || c.ownerId === target.id)
                .map((c) => ({ id: c.id, name: c.name, slug: c.slug, avatar: c.avatar, branding: c.branding }))
            : [],
          entitlements: primaryEnt,
          branding: primaryComm?.branding || null,
          achievementSummary: getPublicAchievementCardSummary(target.id)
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

    // Scoped Public Portable Contribution Card View (/c/[contributionId])
    if (publicContributionId) {
      const contrib = db.contributions.find((c) => c.id === publicContributionId);
      if (!contrib) {
        return NextResponse.json({ success: false, error: 'Contribution card not found' }, { status: 404 });
      }
      const contributor = db.users.find((u) => u.id === contrib.memberId) || null;
      const role = authUser ? getUserRoleInCommunity(authUser.id, contrib.communityId) : 'guest';
      const isSelf = Boolean(authUser && authUser.id === contrib.memberId);
      const isStaff = ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(role);
      const safeViewer = authUser
        ? redactUserForViewer(authUser, authUser, authUser.platformRole === 'platform_admin')
        : null;
      const isPubliclyVisible =
        contrib.reviewStatus === 'verified' &&
        contrib.sharingValidity !== false &&
        (!contributor || (contributor.passport?.isPublic !== false && contributor.privacy?.allowDiscovery !== false));
      if (!isPubliclyVisible && !isSelf && !isStaff) {
        return NextResponse.json(
          { success: false, error: 'This contribution card is private or pending verification.' },
          { status: 403 }
        );
      }
      const comm = db.communities.find((c) => c.id === contrib.communityId) || null;
      const safeContributor = contributor ? redactUserForViewer(contributor, authUser, isStaff) : null;
      const entitlements = comm ? getCommunityEntitlements(comm.id) : null;
      return NextResponse.json({
        success: true,
        data: {
          authUser: safeViewer,
          contribution: contrib,
          contributor: safeContributor,
          community: comm ? { id: comm.id, name: comm.name, slug: comm.slug, avatar: comm.avatar, branding: comm.branding } : null,
          entitlements,
          branding: comm?.branding || null
        }
      });
    }

    const communities = dbOperations.getCommunities();

    // Unauthenticated callers never receive private tenant data, member rosters, or emails
    if (!authUser) {
      return NextResponse.json({
        success: true,
        data: {
          authUser: null,
          currentUserRole: 'guest',
          communities: [],
          memberships: [],
          currentCommunity: null,
          requests: [],
          offers: [],
          tasks: [],
          contributions: [],
          expertProfiles: [],
          polls: [],
          links: [],
          knowledge: [],
          disputes: [],
          agentKits: [],
          users: [],
          auditLogs: [],
          analytics: computeCommunityAnalytics(''),
          recoveryCandidates: [],
          discordTests: [],
          miniAppTests: [],
          commitments: [],
          handoffs: [],
          intents: [],
          attestations: [],
          outcomes: [],
          portfolioItems: [],
          events: [],
          announcements: [],
          inviteCodes: [],
          moderationActions: [],
          notifications: [],
          ownerActionItems: [],
          dataMode: dbOperations.getDataMode(),
          identityChallenges: [],
          subscription: null,
          entitlements: null,
          billingWorkspace: null,
          workspaceSummary: null,
          ownedCommunities: [],
          referrals: [],
          scheduledPosts: [],
          communityApiKeys: [],
          outboundWebhooks: [],
          webhookDeliveries: [],
          plans: [],
          appointments: [],
          billingTargets: [],
          activeScopeKey: null,
          experienceState: null
        }
      });
    }

    // Strict Multi-Tenant Membership Boundary: only communities owned or holding an active verified membership
    const userActiveTenantIds = new Set<string>([
      ...db.communities.filter((c) => c.ownerId === authUser.id).map((c) => c.id),
      ...db.memberships.filter((m) => m.userId === authUser.id && isMembershipActive(m)).map((m) => m.communityId)
    ]);
    const accessibleCommunities = communities.filter((c) => userActiveTenantIds.has(c.id));

    if (requestedCommunityId && requestedCommunityId !== 'all') {
      const exists = dbOperations.getCommunityById(requestedCommunityId);
      if (!exists) {
        return NextResponse.json(
          { success: false, error: `Community "${requestedCommunityId}" not found` },
          { status: 404 }
        );
      }
      if (!userActiveTenantIds.has(requestedCommunityId)) {
        const memRecord = db.memberships.find(
          (m) => m.communityId === requestedCommunityId && m.userId === authUser.id
        );
        return NextResponse.json(
          {
            success: false,
            error: memRecord
              ? `Access denied: your membership in "${exists.name}" is ${memRecord.status || memRecord.moderationStatus || 'inactive'}.`
              : `Access denied: you do not hold a verified membership in "${exists.name}".`,
            membershipStatus: memRecord?.status || (memRecord?.moderationStatus === 'suspended' ? 'suspended' : 'none')
          },
          { status: 403 }
        );
      }
    }

    // Never guess or silently fall back to 'comm_devforge' or communities[0] for unjoined/multi-community users
    const communityId =
      requestedCommunityId === 'all'
        ? 'all'
        : requestedCommunityId
          ? requestedCommunityId
          : accessibleCommunities.length === 1
            ? accessibleCommunities[0].id
            : '';

    const inTenantScope = (cId: string) => {
      if (!communityId) return false;
      if (communityId === 'all') return userActiveTenantIds.has(cId);
      return cId === communityId && userActiveTenantIds.has(cId);
    };

    const currentCommunity =
      communityId && communityId !== 'all' ? dbOperations.getCommunityById(communityId) || null : null;
    const parsedRequestedScope = currentCommunity
      ? parseBillingScopeKey(currentCommunity.id, requestedScopeKey || undefined)
      : { scopeKey: undefined, canonicalKey: '' };
    const activeScopeKey = (() => {
      if (!currentCommunity || !parsedRequestedScope.scopeKey) return undefined;
      const extId = parsedRequestedScope.externalId || '';
      const valid =
        parsedRequestedScope.platform === 'discord'
          ? currentCommunity.discordConfig?.serverId === extId ||
            Boolean(currentCommunity.connectedDiscordServers?.some((s) => s.serverId === extId)) ||
            Boolean(
              (db.communityConnections || []).some(
                (cc) => cc.communityId === currentCommunity.id && cc.platform === 'discord' && cc.externalChatId === extId
              )
            )
          : currentCommunity.telegramConfig?.groupId === extId ||
            Boolean(currentCommunity.connectedTelegramGroups?.some((g) => g.groupId === extId)) ||
            Boolean(
              (db.communityConnections || []).some(
                (cc) => cc.communityId === currentCommunity.id && cc.platform === 'telegram' && cc.externalChatId === extId
              )
            );
      return valid ? parsedRequestedScope.scopeKey : undefined;
    })();

    const rawEntitlements = currentCommunity ? getCommunityEntitlements(currentCommunity.id, activeScopeKey) : null;
    const currentUserRole =
      communityId && communityId !== 'all' ? getUserRoleInCommunity(authUser.id, communityId) : 'guest';
    const isStaffViewer = Boolean(
      communityId &&
        communityId !== 'all' &&
        ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(currentUserRole)
    );
    const isAdminOrOwner = Boolean(
      communityId &&
        communityId !== 'all' &&
        ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole)
    );

    const hasAdvancedAnalytics = currentCommunity
      ? Boolean(rawEntitlements?.advancedAnalytics)
      : communityId === 'all'
        ? getBillingWorkspaceSummary(authUser.id).effectiveTier === 'pro'
        : false;
    const analyticsRestricted = Boolean(communityId && (!hasAdvancedAnalytics || !isStaffViewer));

    const rawAnalytics = computeCommunityAnalytics(currentCommunity ? currentCommunity.id : '');
    const analytics = analyticsRestricted
      ? {
          ...rawAnalytics,
          avgHoursToFirstOffer: 0,
          avgHoursToTaskCompletion: 0,
          categoryBreakdown: [],
          linkTotals: {
            visits: 0,
            starts: 0,
            submissions: 0,
            completions: 0,
            verifiedOutcomes: 0
          },
          eventAttendanceRate: 0
        }
      : rawAnalytics;

    const scopedMemberships = !communityId
      ? (db.memberships || []).filter((m) => m.userId === authUser.id)
      : isStaffViewer
        ? (db.memberships || []).filter((m) => inTenantScope(m.communityId))
        : (db.memberships || []).filter((m) => inTenantScope(m.communityId) && isMembershipActive(m));

    const scopedUserIds = new Set<string>([authUser.id]);
    if (communityId) {
      scopedMemberships.forEach((m) => scopedUserIds.add(m.userId));
      if (currentCommunity?.ownerId) scopedUserIds.add(currentCommunity.ownerId);
    }

    const rawUsers = dbOperations.getUsers().filter((u) => scopedUserIds.has(u.id));
    const users = rawUsers.map((u) => redactUserForViewer(u, authUser, isStaffViewer, isAdminOrOwner));

    const requests = communityId ? dbOperations.getRequests(communityId).filter((r) => inTenantScope(r.communityId)) : [];
    const offers = communityId ? dbOperations.getOffers(undefined, communityId).filter((o) => inTenantScope(o.communityId)) : [];
    const tasks = communityId ? dbOperations.getTasks(communityId).filter((t) => inTenantScope(t.communityId)) : [];
    const contributions = communityId ? dbOperations.getContributions(communityId).filter((c) => inTenantScope(c.communityId)) : [];
    const expertProfiles = communityId ? dbOperations.getExpertProfiles(communityId).filter((e) => inTenantScope(e.communityId)) : [];
    const polls = communityId ? dbOperations.getPolls(communityId).filter((p) => inTenantScope(p.communityId)) : [];
    const links = communityId
      ? dbOperations.getLinks(communityId).filter((l) => inTenantScope(l.communityId) && (isStaffViewer || l.audience === 'public' || Boolean(authUser)))
      : [];
    const knowledge = communityId ? dbOperations.getKnowledge(communityId).filter((k) => inTenantScope(k.communityId)) : [];
    const disputes = communityId ? dbOperations.getDisputes(communityId).filter((d) => inTenantScope(d.communityId)) : [];
    const agentKits =
      communityId && isStaffViewer
        ? dbOperations.getAgentKits(communityId).filter((a) => inTenantScope(a.communityId))
        : [];

    const auditLogs = isStaffViewer
      ? dbOperations.getAuditLogs(communityId).filter((a) => inTenantScope(a.communityId))
      : [];
    const recoveryCandidates =
      isStaffViewer && communityId !== 'all' && hasAdvancedAnalytics
        ? dbOperations.getMemberRecoveryCandidates(communityId)
        : [];
    const inviteCodes = isAdminOrOwner
      ? dbOperations.getInviteCodes(communityId).filter((i) => inTenantScope(i.communityId))
      : [];
    const moderationActions = isStaffViewer
      ? (db.moderationActions || []).filter((m) => inTenantScope(m.communityId))
      : [];
    const ownerActionItems = isStaffViewer ? dbOperations.getOwnerActionItems(communityId) : [];
    const notifications = dbOperations.getNotifications(authUser.id);
    const identityChallenges = (db.identityChallenges || []).filter((c) => c.userId === authUser.id);
    const referrals = !communityId
      ? []
      : isStaffViewer
        ? (db.referrals || []).filter((r) => inTenantScope(r.communityId))
        : (db.referrals || []).filter((r) => inTenantScope(r.communityId) && r.referrerUserId === authUser.id);

    const scheduledPosts = isAdminOrOwner && communityId !== 'all' ? dbOperations.getScheduledPosts(communityId) : [];
    const communityApiKeys = isAdminOrOwner && communityId !== 'all' ? dbOperations.getCommunityApiKeys(communityId) : [];
    const outboundWebhooks = isAdminOrOwner && communityId !== 'all' ? dbOperations.getOutboundWebhooks(communityId) : [];
    const webhookDeliveries = isAdminOrOwner && communityId !== 'all' ? dbOperations.getWebhookDeliveries(communityId) : [];

    const discordTests: typeof db.discordTests = [];
    const miniAppTests: typeof db.miniAppTests = [];
    const ownedCommunities = accessibleCommunities.filter((c) => c.ownerId === authUser.id);
    const hasAnyOwnedCommunity = ownedCommunities.length > 0;
    const pricing = isAdminOrOwner || hasAnyOwnedCommunity ? await getWhopPlanPricing(env) : null;

    return NextResponse.json({
      success: true,
      data: {
        authUser,
        currentUserRole,
        communities: accessibleCommunities,
        memberships: scopedMemberships,
        currentCommunity,
        activeScopeKey: currentCommunity ? activeScopeKey || `community:${currentCommunity.id}` : null,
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
        analyticsRestricted,
        recoveryCandidates,
        discordTests,
        miniAppTests,
        commitments: [
          ...db.commitments.filter((c) => inTenantScope(c.communityId)),
          ...db.commitments.filter(
            (c) =>
              c.communityId === 'personal' &&
              (c.committedById === authUser.id || c.expectingDeliveryId === authUser.id)
          )
        ],
        handoffs: db.handoffs.filter((h) => inTenantScope(h.communityId)),
        intents: db.intents.filter((i) => inTenantScope(i.communityId)),
        attestations: db.attestations.filter((a) => inTenantScope(a.communityId)),
        outcomes: db.outcomes.filter((o) => inTenantScope(o.communityId)),
        portfolioItems: (db.portfolioItems || []).filter(
          (p) => p.userId === authUser.id || (scopedUserIds.has(p.userId) && p.isPublic)
        ),
        personalGoals: dbOperations.getPersonalGoalsForUser(authUser.id),
        savedItems: dbOperations.getSavedItemsForUser(authUser.id),
        events: db.events.filter((e) => inTenantScope(e.communityId)),
        announcements: communityId ? dbOperations.getAnnouncements(communityId).filter((a) => inTenantScope(a.communityId)) : [],
        inviteCodes,
        moderationActions,
        notifications,
        ownerActionItems,
        dataMode: dbOperations.getDataMode(),
        identityChallenges,
        subscription: isAdminOrOwner && currentCommunity ? getCommunitySubscription(currentCommunity.id, activeScopeKey) : null,
        entitlements:
          currentCommunity && rawEntitlements
            ? isAdminOrOwner && pricing
              ? {
                  ...rawEntitlements,
                  priceMonthlyUsd: rawEntitlements.tier === 'pro' ? pricing.priceMonthlyUsd : 0,
                  currency: pricing.currency,
                  priceSource: rawEntitlements.tier === 'pro' ? pricing.priceSource : ('fixed_free' as const)
                }
              : {
                  ...rawEntitlements,
                  subscription: undefined,
                  priceMonthlyUsd: 0,
                  currency: 'USD',
                  priceSource: 'fixed_free' as const
                }
            : null,
        billingWorkspace: isAdminOrOwner || hasAnyOwnedCommunity ? getOwnerBillingWorkspace(authUser.id) : null,
        workspaceSummary: isAdminOrOwner
          ? getBillingWorkspaceSummary(currentCommunity?.ownerId || authUser.id, currentCommunity ? { communityId: currentCommunity.id, scopeKey: activeScopeKey } : undefined)
          : null,
        billingTargets: hasAnyOwnedCommunity && pricing
          ? getBillingTargetsForOwner(authUser.id, pricing.priceMonthlyUsd, pricing.currency ?? undefined, {
              billingInterval: pricing.billingInterval,
              billingType: pricing.billingType
            })
          : [],
        ownedCommunities,
        referrals,
        scheduledPosts,
        communityApiKeys,
        outboundWebhooks,
        webhookDeliveries,
        plans: (db.plans || []).filter((p) => inTenantScope(p.communityId)),
        appointments: (db.appointments || []).filter(
          (a) =>
            inTenantScope(a.communityId) &&
            (isStaffViewer ||
              a.memberId === authUser.id ||
              expertProfiles.some((ep) => ep.id === a.expertProfileId && ep.memberId === authUser.id))
        ),
        experienceState: currentCommunity
          ? buildCommunityExperienceState(currentCommunity.id, authUser.id, {
              includeOwnerAnalytics: isAdminOrOwner
            })
          : null
      }
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest, _context?: any) {
  const env = await resolveRuntimeEnvAsync(_context?.env || _context);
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
    const authUser = await getAuthenticatedUserFromRequest(req, env);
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
      return mem?.moderationStatus === 'suspended' || mem?.status === 'suspended' || mem?.status === 'removed';
    };

    const requireActiveMember = (
      rawCommunityId: unknown
    ): { ok: true; communityId: string; role: UserRole } | { ok: false; res: NextResponse } => {
      const cid = String(rawCommunityId || '').trim();
      if (!cid) {
        return {
          ok: false,
          res: NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 })
        };
      }
      const comm = db.communities.find((c) => c.id === cid);
      if (!comm) {
        return {
          ok: false,
          res: NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 })
        };
      }
      if (isUserSuspendedInCommunity(authUser!.id, cid)) {
        return {
          ok: false,
          res: NextResponse.json(
            { success: false, error: 'Your membership in this community is suspended or removed.' },
            { status: 403 }
          )
        };
      }
      const role = getUserRoleInCommunity(authUser!.id, cid);
      if (role === 'guest') {
        return {
          ok: false,
          res: NextResponse.json(
            { success: false, error: 'Active verified membership in this community is required.' },
            { status: 403 }
          )
        };
      }
      return { ok: true, communityId: cid, role };
    };

    const enforceMamForMemberAction = async (commId: string, scopeKey?: string): Promise<NextResponse | null> => {
      const targetComm = db.communities.find((c) => c.id === commId);
      if (!targetComm || targetComm.ownerId === authUser!.id) {
        return null;
      }
      let resolvedScopeKey: string | undefined;
      const rawSk = String(scopeKey || payload?.scopeKey || '').trim();
      if (rawSk.startsWith('discord:')) {
        const ext = rawSk.slice('discord:'.length).trim();
        const valid =
          targetComm.discordConfig?.serverId === ext ||
          Boolean(targetComm.connectedDiscordServers?.some((s) => s.serverId === ext));
        if (valid) resolvedScopeKey = `discord:${ext}`;
      } else if (rawSk.startsWith('telegram:')) {
        const ext = rawSk.slice('telegram:'.length).trim();
        const valid =
          targetComm.telegramConfig?.groupId === ext ||
          Boolean(targetComm.connectedTelegramGroups?.some((g) => g.groupId === ext));
        if (valid) resolvedScopeKey = `telegram:${ext}`;
      }
      const mamRes = await trackMonthlyActiveMemberForCommunity({
        communityId: commId,
        scopeKey: resolvedScopeKey,
        userId: authUser!.id,
        platform: 'web',
        explicitEnv: env
      });
      if (!mamRes.allowed) {
        const statusCode = mamRes.reasonCode === 'rpc_error' ? 503 : 403;
        return NextResponse.json(
          { success: false, error: mamRes.memberMessage || MEMBER_CAPACITY_MESSAGE },
          { status: statusCode }
        );
      }
      return null;
    };

    let result: any = null;

    switch (action) {
      case 'resolve_action_link': {
        const slug = String(payload.slug || '').trim();
        const resolved = dbOperations.resolveActionLinkAccess(slug, authUser);
        return NextResponse.json({ success: resolved.allowed, resolution: resolved }, { status: resolved.statusCode });
      }

      case 'record_link_event': {
        const evtType = String(payload.eventType || '').trim();
        if (!['visit', 'start', 'submission', 'completion', 'verifiedOutcome'].includes(evtType)) {
          return NextResponse.json({ success: false, error: 'Invalid link eventType.' }, { status: 400 });
        }
        // Only authenticated users may record state-advancing / maxUses-consuming events
        if (!authUser && (evtType === 'completion' || evtType === 'verifiedOutcome' || evtType === 'submission')) {
          return NextResponse.json(
            { success: false, error: 'Authentication required to record this action link event.' },
            { status: 401 }
          );
        }
        const targetLinkForEvent = db.links.find((l) => l.id === payload.linkId || l.slug.toLowerCase() === String(payload.linkId || '').toLowerCase());
        if (targetLinkForEvent && payload.communityId && String(payload.communityId).trim() !== targetLinkForEvent.communityId) {
          return NextResponse.json(
            { success: false, error: 'Action link does not belong to this community.' },
            { status: 403 }
          );
        }
        if (targetLinkForEvent && (evtType === 'submission' || evtType === 'completion')) {
          const accessCheck = dbOperations.resolveActionLinkAccess(targetLinkForEvent.slug, authUser);
          if (!accessCheck.allowed) {
            return NextResponse.json(
              { success: false, error: accessCheck.reason || 'Access denied for this action link.' },
              { status: accessCheck.statusCode }
            );
          }
        }
        if (evtType === 'verifiedOutcome') {
          const actorRole = targetLinkForEvent ? getUserRoleInCommunity(authUser!.id, targetLinkForEvent.communityId) : 'guest';
          if (!['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(actorRole)) {
            return NextResponse.json(
              { success: false, error: 'Staff role required to record verifiedOutcome events.' },
              { status: 403 }
            );
          }
        }
        result = dbOperations.recordLinkEvent(payload.linkId, evtType as 'visit' | 'start' | 'submission' | 'completion' | 'verifiedOutcome');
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
          const capCheck = verifyCommunityEntitlement(existingOwnedCommunities[0].id, 'create_community');
          if (!capCheck.allowed) {
            return NextResponse.json(
              {
                success: false,
                error: capCheck.reason,
                upgradeUrl: capCheck.upgradeUrl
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

      case 'onboard_platform_target': {
        const targetPlatform =
          payload?.platform === 'discord' ? 'discord' : payload?.platform === 'telegram' ? 'telegram' : null;
        const externalId = String(payload?.externalId || '').trim();
        const requestedName = String(payload?.name || '').trim();
        if (!targetPlatform || !externalId) {
          return NextResponse.json(
            { success: false, error: 'platform and externalId are required.' },
            { status: 400 }
          );
        }

        const existingLinkedComm =
          targetPlatform === 'discord'
            ? db.communities.find(
                (c) =>
                  (c.discordConfig?.connected && c.discordConfig.serverId === externalId) ||
                  (c.connectedDiscordServers || []).some((s) => s.serverId === externalId)
              ) ||
              (() => {
                const cc = (db.communityConnections || []).find(
                  (conn) =>
                    conn.platform === 'discord' &&
                    conn.externalChatId === externalId &&
                    conn.connectionStatus !== 'disconnected'
                );
                return cc ? db.communities.find((c) => c.id === cc.communityId) : undefined;
              })()
            : db.communities.find(
                (c) =>
                  (c.telegramConfig?.connected && c.telegramConfig.groupId === externalId) ||
                  (c.connectedTelegramGroups || []).some((g) => g.groupId === externalId)
              ) ||
              (() => {
                const cc = (db.communityConnections || []).find(
                  (conn) =>
                    conn.platform === 'telegram' &&
                    conn.externalChatId === externalId &&
                    conn.connectionStatus !== 'disconnected'
                );
                return cc ? db.communities.find((c) => c.id === cc.communityId) : undefined;
              })();

        if (existingLinkedComm) {
          if (existingLinkedComm.ownerId !== authUser!.id) {
            return NextResponse.json(
              {
                success: false,
                error: `This ${targetPlatform === 'discord' ? 'Discord server' : 'Telegram group'} is already linked to another owner.`
              },
              { status: 409 }
            );
          }
          result = {
            community: existingLinkedComm,
            scopeKey: `${targetPlatform}:${externalId}`,
            alreadyOwned: true,
            needsBotInstall: false
          };
          break;
        }

        const existingOwnedCommunities = db.communities.filter((c) => c.ownerId === authUser!.id);
        if (existingOwnedCommunities.length >= 1) {
          const capCheck = verifyCommunityEntitlement(existingOwnedCommunities[0].id, 'create_community');
          if (!capCheck.allowed) {
            return NextResponse.json(
              {
                success: false,
                error: capCheck.reason,
                upgradeUrl: capCheck.upgradeUrl
              },
              { status: 403 }
            );
          }
        }

        const defaultCategories = [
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
        ];

        if (targetPlatform === 'discord') {
          if (!authUser!.identities?.discordId) {
            return NextResponse.json(
              { success: false, error: 'Discord account identity is required to onboard a Discord server.' },
              { status: 403 }
            );
          }
          const verifiedGuilds = new Map<string, { id: string; name: string }>();
          const cookieRaw = req.cookies.get(DISCORD_DISCOVERY_COOKIE_NAME)?.value;
          const cookiePayload = verifyCookiePayload<{
            userId?: string;
            manageableGuilds?: Array<{ id?: string; name?: string }>;
            createdAt?: number;
          }>(cookieRaw, env);
          if (
            cookiePayload &&
            (!cookiePayload.userId || cookiePayload.userId === authUser!.id) &&
            (!cookiePayload.createdAt || Date.now() - cookiePayload.createdAt < 30 * 60 * 1000)
          ) {
            for (const g of cookiePayload.manageableGuilds || []) {
              if (g?.id) {
                verifiedGuilds.set(String(g.id), { id: String(g.id), name: String(g.name || `Discord Server (${g.id})`) });
              }
            }
          }
          const persistedGuildState = (db.botConversationStates || []).find(
            (s) => s.platform === 'discord' && s.externalUserId === authUser!.id && s.chatId === '__manageable_guilds__'
          );
          const savedGuilds = Array.isArray(persistedGuildState?.payload?.guilds)
            ? (persistedGuildState!.payload!.guilds as Array<{ id?: string; name?: string }>)
            : [];
          for (const g of savedGuilds) {
            if (g?.id && !verifiedGuilds.has(String(g.id))) {
              verifiedGuilds.set(String(g.id), { id: String(g.id), name: String(g.name || `Discord Server (${g.id})`) });
            }
          }

          const matchedGuild = verifiedGuilds.get(externalId);
          if (!matchedGuild) {
            return NextResponse.json(
              {
                success: false,
                error: 'Discord server ownership or Manage Server permission could not be verified for your account.'
              },
              { status: 403 }
            );
          }

          const resolvedName = requestedName || matchedGuild.name || `Discord Server (${externalId})`;
          const created = dbOperations.createCommunity({
            name: resolvedName,
            slug: resolvedName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `dc-${externalId}`,
            description: `${resolvedName} community workspace`,
            category: 'General',
            avatar: `https://picsum.photos/seed/dc_${externalId}/200/200`,
            coverImage: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
            ownerId: authUser!.id,
            rules: ['Be respectful and transparent', 'Deliver on verified commitments'],
            discordConfig: { connected: false, status: 'not_configured' },
            telegramConfig: { connected: false, status: 'not_configured' },
            contributionCategories: defaultCategories
          });

          let botPresent = false;
          const dcToken = String(env.DISCORD_BOT_TOKEN || '').trim();
          const dcApiBase = String(env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');
          if (dcToken) {
            try {
              const gRes = await fetch(`${dcApiBase}/guilds/${encodeURIComponent(externalId)}`, {
                headers: { Authorization: `Bot ${dcToken}` },
                signal: AbortSignal.timeout(3000)
              });
              botPresent = gRes.ok;
            } catch {
              botPresent = false;
            }
          }

          if (botPresent) {
            const connRes = dbOperations.connectDiscordGuild(
              created.id,
              externalId,
              resolvedName,
              'default',
              undefined,
              authUser!.id
            );
            result = {
              community: connRes.community || created,
              scopeKey: `discord:${externalId}`,
              needsBotInstall: false
            };
          } else {
            result = {
              community: created,
              scopeKey: `discord:${externalId}`,
              needsBotInstall: true,
              botInstallUrl: `/api/discord/connect?communityId=${encodeURIComponent(created.id)}&guildId=${encodeURIComponent(externalId)}&redirect=true`
            };
          }
          break;
        }

        // Telegram target onboarding (fail-closed admin check)
        if (!authUser!.identities?.telegramId) {
          return NextResponse.json(
            { success: false, error: 'Telegram account identity is required to onboard a Telegram group.' },
            { status: 403 }
          );
        }
        const cleanUserTgId = String(authUser!.identities.telegramId).replace(/^tg_/, '').trim();
        const discoveredState = (db.botConversationStates || []).find(
          (s) => s.platform === 'telegram' && s.externalUserId === '__discovered_chat__' && s.chatId === externalId
        );
        const tgToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
        const tgApiBase = String(env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
        let userIsTgAdmin = false;
        if (tgToken && cleanUserTgId) {
          try {
            const cmRes = await fetch(
              `${tgApiBase}/bot${tgToken}/getChatMember?chat_id=${encodeURIComponent(
                externalId
              )}&user_id=${encodeURIComponent(cleanUserTgId)}`,
              { signal: AbortSignal.timeout(3500) }
            );
            if (cmRes.ok) {
              const cmJson = (await cmRes.json()) as { ok?: boolean; result?: { status?: string } };
              const status = cmJson?.result?.status;
              userIsTgAdmin = Boolean(cmJson?.ok && (status === 'creator' || status === 'administrator'));
            }
          } catch {
            userIsTgAdmin = false;
          }
        } else if (discoveredState) {
          const cleanActor = String(discoveredState.payload?.actorExternalUserId || '').replace(/^tg_/, '').trim();
          userIsTgAdmin = Boolean(cleanActor && cleanActor === cleanUserTgId);
        }

        if (!userIsTgAdmin) {
          return NextResponse.json(
            {
              success: false,
              error: 'Telegram group administrator or creator permission could not be verified for your account.'
            },
            { status: 403 }
          );
        }

        const resolvedGroupTitle =
          requestedName || String(discoveredState?.payload?.title || `Telegram Group (${externalId})`);
        const createdTgComm = dbOperations.createCommunity({
          name: resolvedGroupTitle,
          slug: resolvedGroupTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || `tg-${externalId.replace(/^-/, '')}`,
          description: `${resolvedGroupTitle} community workspace`,
          category: 'General',
          avatar: `https://picsum.photos/seed/tg_${externalId}/200/200`,
          coverImage: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
          ownerId: authUser!.id,
          rules: ['Be respectful and transparent', 'Deliver on verified commitments'],
          discordConfig: { connected: false, status: 'not_configured' },
          telegramConfig: { connected: false, status: 'not_configured' },
          contributionCategories: defaultCategories
        });

        const tgConnRes = dbOperations.connectTelegramGroup(
          createdTgComm.id,
          externalId,
          resolvedGroupTitle,
          authUser!.id,
          { botIsAdmin: Boolean(discoveredState?.payload?.isAdmin ?? true) }
        );
        if (!tgConnRes.success) {
          return NextResponse.json(
            { success: false, error: tgConnRes.message || 'Failed to bind Telegram group.' },
            { status: tgConnRes.conflict ? 409 : 400 }
          );
        }

        result = {
          community: tgConnRes.community || createdTgComm,
          scopeKey: `telegram:${externalId}`,
          needsBotInstall: false
        };
        break;
      }

      case 'onboard_owner_workspace_targets': {
        const actorId = authUser!.id;
        const communityMode: 'unified' | 'separate' = payload?.communityMode === 'separate' ? 'separate' : 'unified';
        const requestedCommunityName = String(payload?.communityName || '').trim().slice(0, 80);
        const requestedTgIds = Array.from(
          new Set(
            (Array.isArray(payload?.telegramGroupIds) ? payload.telegramGroupIds : [])
              .map((x: unknown) => String(x || '').trim())
              .filter(Boolean)
          )
        ) as string[];
        const requestedDcIds = Array.from(
          new Set(
            (Array.isArray(payload?.discordServerIds) ? payload.discordServerIds : [])
              .map((x: unknown) => String(x || '').trim())
              .filter(Boolean)
          )
        ) as string[];
        const targetNames: Record<string, string> =
          payload?.targetNames && typeof payload.targetNames === 'object' ? payload.targetNames : {};

        if (requestedTgIds.length === 0 && requestedDcIds.length === 0) {
          return NextResponse.json(
            { success: false, error: 'Select at least one Telegram group or Discord server.' },
            { status: 400 }
          );
        }

        // Gather existing owned communities & verified Discord/Telegram targets.
        // Strict Per-Workspace Billing Rule: every verified Telegram group and Discord server
        // may be connected as its own independent Free workspace without requiring or borrowing
        // Pro from any other workspace. No global owner isPro cap is applied here.
        const existingOwnedCommunities = db.communities.filter((c) => c.ownerId === actorId);

        // Helper to locate where a server or group is currently linked
        const findHostCommunity = (platform: 'discord' | 'telegram', extId: string) =>
          platform === 'discord'
            ? db.communities.find(
                (c) =>
                  (c.discordConfig?.connected && c.discordConfig.serverId === extId) ||
                  (c.connectedDiscordServers || []).some((s) => s.serverId === extId)
              ) ||
              (() => {
                const cc = (db.communityConnections || []).find(
                  (conn) =>
                    conn.platform === 'discord' &&
                    conn.externalChatId === extId &&
                    conn.connectionStatus !== 'disconnected'
                );
                return cc ? db.communities.find((c) => c.id === cc.communityId) : undefined;
              })()
            : db.communities.find(
                (c) =>
                  (c.telegramConfig?.connected && c.telegramConfig.groupId === extId) ||
                  (c.connectedTelegramGroups || []).some((g) => g.groupId === extId)
              ) ||
              (() => {
                const cc = (db.communityConnections || []).find(
                  (conn) =>
                    conn.platform === 'telegram' &&
                    conn.externalChatId === extId &&
                    conn.connectionStatus !== 'disconnected'
                );
                return cc ? db.communities.find((c) => c.id === cc.communityId) : undefined;
              })();

        // Hard safety ceiling against abuse only (not a paid tier gate)
        const totalSelectedAfterCheck = new Set<string>([...requestedTgIds, ...requestedDcIds]);
        if (totalSelectedAfterCheck.size > 100) {
          return NextResponse.json(
            {
              success: false,
              error: 'Cannot connect more than 100 workspaces in a single request.'
            },
            { status: 400 }
          );
        }

        // Verify ownership / admin permissions and detect cross-owner conflicts up front (fail closed)
        const verifiedDcMeta = new Map<string, { id: string; name: string; botPresent: boolean }>();
        if (requestedDcIds.length > 0) {
          const verifiedGuilds = new Map<string, { id: string; name: string }>();
          const cookieRaw = req.cookies.get(DISCORD_DISCOVERY_COOKIE_NAME)?.value;
          const cookiePayload = verifyCookiePayload<{
            userId?: string;
            manageableGuilds?: Array<{ id?: string; name?: string }>;
            createdAt?: number;
          }>(cookieRaw, env);
          if (
            cookiePayload &&
            (!cookiePayload.userId || cookiePayload.userId === actorId) &&
            (!cookiePayload.createdAt || Date.now() - cookiePayload.createdAt < 30 * 60 * 1000)
          ) {
            for (const g of cookiePayload.manageableGuilds || []) {
              if (g?.id) {
                verifiedGuilds.set(String(g.id), { id: String(g.id), name: String(g.name || `Discord Server (${g.id})`) });
              }
            }
          }
          const persistedGuildState = (db.botConversationStates || []).find(
            (s) => s.platform === 'discord' && s.externalUserId === actorId && s.chatId === '__manageable_guilds__'
          );
          const savedGuilds = Array.isArray(persistedGuildState?.payload?.guilds)
            ? (persistedGuildState!.payload!.guilds as Array<{ id?: string; name?: string }>)
            : [];
          for (const g of savedGuilds) {
            if (g?.id && !verifiedGuilds.has(String(g.id))) {
              verifiedGuilds.set(String(g.id), { id: String(g.id), name: String(g.name || `Discord Server (${g.id})`) });
            }
          }

          const dcToken = String(env.DISCORD_BOT_TOKEN || '').trim();
          const dcApiBase = String(env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').trim().replace(/\/$/, '');

          for (const dcId of requestedDcIds) {
            const hostComm = findHostCommunity('discord', dcId);
            if (hostComm && hostComm.ownerId !== actorId) {
              return NextResponse.json(
                { success: false, error: `Discord server (${dcId}) is already linked to another owner.` },
                { status: 409 }
              );
            }
            const matchedGuild = verifiedGuilds.get(dcId);
            if (!hostComm && !matchedGuild) {
              if (!authUser!.identities?.discordId) {
                return NextResponse.json(
                  { success: false, error: 'Discord account identity is required to connect a Discord server.' },
                  { status: 403 }
                );
              }
              return NextResponse.json(
                {
                  success: false,
                  error: `Discord server ownership or Manage Server permission could not be verified for server ${dcId}.`
                },
                { status: 403 }
              );
            }
            let botPresent = Boolean(hostComm?.discordConfig?.connected && hostComm.discordConfig.serverId === dcId);
            if (!botPresent && dcToken) {
              try {
                const gRes = await fetch(`${dcApiBase}/guilds/${encodeURIComponent(dcId)}`, {
                  headers: { Authorization: `Bot ${dcToken}` },
                  signal: AbortSignal.timeout(3000)
                });
                botPresent = gRes.ok;
              } catch {
                botPresent = false;
              }
            }
            const resolvedDcName =
              String(targetNames[`discord:${dcId}`] || '').trim() ||
              matchedGuild?.name ||
              hostComm?.discordConfig?.serverName ||
              `Discord Server (${dcId})`;
            verifiedDcMeta.set(dcId, { id: dcId, name: resolvedDcName, botPresent });
          }
        }

        const verifiedTgMeta = new Map<string, { id: string; title: string; botIsAdmin: boolean }>();
        if (requestedTgIds.length > 0) {
          const cleanUserTgId = String(authUser!.identities?.telegramId || '').replace(/^tg_/, '').trim();
          const tgToken = String(env.TELEGRAM_BOT_TOKEN || '').trim();
          const tgApiBase = String(env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');

          for (const tgId of requestedTgIds) {
            const hostComm = findHostCommunity('telegram', tgId);
            if (hostComm && hostComm.ownerId !== actorId) {
              return NextResponse.json(
                { success: false, error: `Telegram group (${tgId}) is already linked to another owner.` },
                { status: 409 }
              );
            }
            const discoveredState = (db.botConversationStates || []).find(
              (s) => s.platform === 'telegram' && s.externalUserId === '__discovered_chat__' && s.chatId === tgId
            );
            let userIsTgAdmin = Boolean(hostComm && hostComm.ownerId === actorId);
            if (!userIsTgAdmin) {
              if (!cleanUserTgId) {
                return NextResponse.json(
                  { success: false, error: 'Telegram account identity is required to connect a Telegram group.' },
                  { status: 403 }
                );
              }
              if (tgToken) {
                try {
                  const cmRes = await fetch(
                    `${tgApiBase}/bot${tgToken}/getChatMember?chat_id=${encodeURIComponent(tgId)}&user_id=${encodeURIComponent(cleanUserTgId)}`,
                    { signal: AbortSignal.timeout(3500) }
                  );
                  if (cmRes.ok) {
                    const cmJson = (await cmRes.json()) as { ok?: boolean; result?: { status?: string } };
                    const status = cmJson?.result?.status;
                    userIsTgAdmin = Boolean(cmJson?.ok && (status === 'creator' || status === 'administrator'));
                  }
                } catch {
                  userIsTgAdmin = false;
                }
              } else if (discoveredState) {
                const cleanActor = String(discoveredState.payload?.actorExternalUserId || '').replace(/^tg_/, '').trim();
                userIsTgAdmin = Boolean(cleanActor && cleanActor === cleanUserTgId);
              }
            }
            if (!userIsTgAdmin) {
              return NextResponse.json(
                {
                  success: false,
                  error: `Telegram group administrator or creator permission could not be verified for group ${tgId}.`
                },
                { status: 403 }
              );
            }
            const resolvedTgTitle =
              String(targetNames[`telegram:${tgId}`] || '').trim() ||
              String(discoveredState?.payload?.title || '').trim() ||
              hostComm?.telegramConfig?.groupTitle ||
              `Telegram Group (${tgId})`;
            verifiedTgMeta.set(tgId, {
              id: tgId,
              title: resolvedTgTitle,
              botIsAdmin: Boolean(discoveredState?.payload?.isAdmin ?? true)
            });
          }
        }

        // Compute community count cap before mutating
        const totalSelectedTargets = requestedTgIds.length + requestedDcIds.length;
        if (communityMode === 'unified') {
          // Unified mode binds selected verified targets under one shared workspace.
          // Workspace subscription & MAM cap apply independently per workspace.
        } else {
          // Separate mode: calculate how many dedicated communities will exist for selected targets
          const occupiedCommIds = new Set<string>();
          let newNeeded = 0;
          const emptyReusable = existingOwnedCommunities.filter(
            (c) =>
              !(c.telegramConfig?.connected && c.telegramConfig.groupId) &&
              !(c.discordConfig?.connected && c.discordConfig.serverId) &&
              (c.connectedTelegramGroups || []).length === 0 &&
              (c.connectedDiscordServers || []).length === 0
          );
          let reusableIdx = 0;
          for (const tgId of requestedTgIds) {
            const host = findHostCommunity('telegram', tgId);
            if (host && host.ownerId === actorId && !occupiedCommIds.has(host.id)) {
              occupiedCommIds.add(host.id);
            } else if (reusableIdx < emptyReusable.length) {
              occupiedCommIds.add(emptyReusable[reusableIdx++].id);
            } else {
              newNeeded += 1;
            }
          }
          for (const dcId of requestedDcIds) {
            const host = findHostCommunity('discord', dcId);
            if (host && host.ownerId === actorId && !occupiedCommIds.has(host.id)) {
              occupiedCommIds.add(host.id);
            } else if (reusableIdx < emptyReusable.length) {
              occupiedCommIds.add(emptyReusable[reusableIdx++].id);
            } else {
              newNeeded += 1;
            }
          }
          // Strict Policy: Max 1 Free Community Workspace per owner account.
          // Additional separate workspaces require their own independent paid subscription
          // (never borrowed from another workspace's Pro plan).
          if (newNeeded > 0) {
            const { freeCount } = countOwnerFreeWorkspaces(actorId);
            const createAsDraft = Boolean(payload?.createAsDraft || payload?.asDraft);
            if (!createAsDraft && freeCount + newNeeded > MAX_FREE_WORKSPACES_PER_OWNER) {
              const targetParam = requestedTgIds[0]
                ? `&scopeKey=${encodeURIComponent(`telegram:${requestedTgIds[0]}`)}`
                : requestedDcIds[0]
                  ? `&scopeKey=${encodeURIComponent(`discord:${requestedDcIds[0]}`)}`
                  : '';
              return NextResponse.json(
                {
                  success: false,
                  code: 'free_workspace_limit_reached',
                  error: `Free accounts can run at most ${MAX_FREE_WORKSPACES_PER_OWNER} Free Community Workspace. Each additional Telegram group, Discord server, or separate community requires its own independent Community Pro subscription. Pass createAsDraft: true to save as pending_payment first.`,
                  canCreateAsDraft: true,
                  upgradeUrl: `/?tab=owner&section=pricing${targetParam}`
                },
                { status: 402 }
              );
            }
          }
        }

        const defaultCategories = [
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
        ];

        const createAsDraft = Boolean(payload?.createAsDraft || payload?.asDraft);
        const makeFreshCommunity = (name: string, seedPrefix: string) => {
          const cleanName = name.trim() || 'Community Workspace';
          const slugBase = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || seedPrefix;
          const willExceedFreeLimit = createAsDraft && countOwnerFreeWorkspaces(actorId).freeCount >= MAX_FREE_WORKSPACES_PER_OWNER;
          const created = dbOperations.createCommunity({
            name: cleanName,
            slug: `${slugBase}-${Date.now().toString(36).slice(-4)}`,
            description: `${cleanName} community workspace`,
            category: 'General',
            avatar: `https://picsum.photos/seed/${encodeURIComponent(seedPrefix)}/200/200`,
            coverImage: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=1200&q=80',
            ownerId: actorId,
            rules: ['Be respectful and transparent', 'Deliver on verified commitments'],
            discordConfig: { connected: false, status: 'not_configured' },
            telegramConfig: { connected: false, status: 'not_configured' },
            contributionCategories: defaultCategories
          });
          if (willExceedFreeLimit) {
            const nowIso = new Date().toISOString();
            if (!db.subscriptions) db.subscriptions = [];
            db.subscriptions.push({
              id: `sub_draft_${created.id}`,
              communityId: created.id,
              scopeKey: `community:${created.id}`,
              scopePlatform: 'community',
              scopeLabel: created.name,
              tier: 'free',
              status: 'pending_payment',
              provider: 'whop',
              currentPeriodStart: nowIso,
              currentPeriodEnd: nowIso,
              cancelAtPeriodEnd: false,
              amountUsd: 0,
              currency: '',
              billingInterval: 'unknown',
              createdAt: nowIso,
              updatedAt: nowIso
            });
            saveDatabase(db);
          }
          return created;
        };

        let primaryCommunity: Community | null = null;
        let primaryScopeKey = '';
        let pendingBotInstallUrl: string | undefined;
        const dcTokenConfigured = Boolean(String(env.DISCORD_BOT_TOKEN || '').trim());

        if (communityMode === 'unified') {
          const firstTargetLabel =
            requestedCommunityName ||
            (requestedTgIds[0] ? verifiedTgMeta.get(requestedTgIds[0])?.title : undefined) ||
            (requestedDcIds[0] ? verifiedDcMeta.get(requestedDcIds[0])?.name : undefined) ||
            'Unified Community Workspace';

          primaryCommunity = existingOwnedCommunities[0] || makeFreshCommunity(firstTargetLabel, `uni_${actorId}`);

          for (const tgId of requestedTgIds) {
            const meta = verifiedTgMeta.get(tgId)!;
            const host = findHostCommunity('telegram', tgId);
            if (host && host.id !== primaryCommunity.id) {
              dbOperations.moveConnectionToCommunity(actorId, {
                platform: 'telegram',
                externalId: tgId,
                targetCommunityId: primaryCommunity.id
              });
            } else if (!host) {
              dbOperations.connectTelegramGroup(primaryCommunity.id, tgId, meta.title, actorId, {
                botIsAdmin: meta.botIsAdmin
              });
            }
          }

          for (const dcId of requestedDcIds) {
            const meta = verifiedDcMeta.get(dcId)!;
            const host = findHostCommunity('discord', dcId);
            if (host && host.id !== primaryCommunity.id) {
              dbOperations.moveConnectionToCommunity(actorId, {
                platform: 'discord',
                externalId: dcId,
                targetCommunityId: primaryCommunity.id
              });
            } else if (!host) {
              if (!dcTokenConfigured || meta.botPresent) {
                dbOperations.connectDiscordGuild(primaryCommunity.id, dcId, meta.name, 'default', undefined, actorId);
              } else if (!pendingBotInstallUrl) {
                pendingBotInstallUrl = `/api/discord/connect?communityId=${encodeURIComponent(primaryCommunity.id)}&guildId=${encodeURIComponent(dcId)}&redirect=true`;
              }
            }
          }

          primaryScopeKey = requestedTgIds[0]
            ? `telegram:${requestedTgIds[0]}`
            : requestedDcIds[0]
              ? `discord:${requestedDcIds[0]}`
              : `community:${primaryCommunity.id}`;
        } else {
          // Separate mode: dedicated community per target
          const assignedCommIds = new Set<string>();
          const emptyReusable = existingOwnedCommunities.filter(
            (c) =>
              !(c.telegramConfig?.connected && c.telegramConfig.groupId) &&
              !(c.discordConfig?.connected && c.discordConfig.serverId) &&
              (c.connectedTelegramGroups || []).length === 0 &&
              (c.connectedDiscordServers || []).length === 0
          );
          let emptyIdx = 0;

          for (const tgId of requestedTgIds) {
            const meta = verifiedTgMeta.get(tgId)!;
            const host = findHostCommunity('telegram', tgId);
            let targetComm: Community;
            if (host && host.ownerId === actorId && !assignedCommIds.has(host.id)) {
              targetComm = host;
            } else if (emptyIdx < emptyReusable.length) {
              targetComm = emptyReusable[emptyIdx++];
              if (host) {
                dbOperations.moveConnectionToCommunity(actorId, {
                  platform: 'telegram',
                  externalId: tgId,
                  targetCommunityId: targetComm.id
                });
              } else {
                dbOperations.connectTelegramGroup(targetComm.id, tgId, meta.title, actorId, {
                  botIsAdmin: meta.botIsAdmin
                });
              }
            } else {
              targetComm = makeFreshCommunity(meta.title, `tg_${tgId.replace(/^-/, '')}`);
              if (host) {
                dbOperations.moveConnectionToCommunity(actorId, {
                  platform: 'telegram',
                  externalId: tgId,
                  targetCommunityId: targetComm.id
                });
              } else {
                dbOperations.connectTelegramGroup(targetComm.id, tgId, meta.title, actorId, {
                  botIsAdmin: meta.botIsAdmin
                });
              }
            }
            assignedCommIds.add(targetComm.id);
            if (!primaryCommunity) {
              primaryCommunity = targetComm;
              primaryScopeKey = `telegram:${tgId}`;
            }
          }

          for (const dcId of requestedDcIds) {
            const meta = verifiedDcMeta.get(dcId)!;
            const host = findHostCommunity('discord', dcId);
            let targetComm: Community;
            if (host && host.ownerId === actorId && !assignedCommIds.has(host.id)) {
              targetComm = host;
            } else if (emptyIdx < emptyReusable.length) {
              targetComm = emptyReusable[emptyIdx++];
              if (host) {
                dbOperations.moveConnectionToCommunity(actorId, {
                  platform: 'discord',
                  externalId: dcId,
                  targetCommunityId: targetComm.id
                });
              } else if (!dcTokenConfigured || meta.botPresent) {
                dbOperations.connectDiscordGuild(targetComm.id, dcId, meta.name, 'default', undefined, actorId);
              } else if (!pendingBotInstallUrl) {
                pendingBotInstallUrl = `/api/discord/connect?communityId=${encodeURIComponent(targetComm.id)}&guildId=${encodeURIComponent(dcId)}&redirect=true`;
              }
            } else {
              targetComm = makeFreshCommunity(meta.name, `dc_${dcId}`);
              if (host) {
                dbOperations.moveConnectionToCommunity(actorId, {
                  platform: 'discord',
                  externalId: dcId,
                  targetCommunityId: targetComm.id
                });
              } else if (!dcTokenConfigured || meta.botPresent) {
                dbOperations.connectDiscordGuild(targetComm.id, dcId, meta.name, 'default', undefined, actorId);
              } else if (!pendingBotInstallUrl) {
                pendingBotInstallUrl = `/api/discord/connect?communityId=${encodeURIComponent(targetComm.id)}&guildId=${encodeURIComponent(dcId)}&redirect=true`;
              }
            }
            assignedCommIds.add(targetComm.id);
            if (!primaryCommunity) {
              primaryCommunity = targetComm;
              primaryScopeKey = `discord:${dcId}`;
            }
          }
        }

        dbOperations.setWorkspaceCommunityMode(actorId, communityMode);
        const finalOwnedComms = db.communities.filter((c) => c.ownerId === actorId);
        const activeTg = Array.from(
          new Set(
            requestedTgIds.length > 0
              ? requestedTgIds
              : finalOwnedComms.flatMap((c) =>
                  [c.telegramConfig?.groupId, ...(c.connectedTelegramGroups || []).map((g) => g.groupId)].filter(Boolean) as string[]
                )
          )
        );
        const activeDc = Array.from(
          new Set(
            requestedDcIds.length > 0
              ? requestedDcIds
              : finalOwnedComms.flatMap((c) =>
                  [c.discordConfig?.serverId, ...(c.connectedDiscordServers || []).map((s) => s.serverId)].filter(Boolean) as string[]
                )
          )
        );
        dbOperations.setWorkspaceActiveConnections(actorId, {
          activeTelegramGroupIds: activeTg,
          activeDiscordServerIds: activeDc
        });

        result = {
          community: primaryCommunity ? db.communities.find((c) => c.id === primaryCommunity!.id) || primaryCommunity : null,
          communities: finalOwnedComms,
          communityMode,
          scopeKey: primaryScopeKey,
          needsBotInstall: Boolean(pendingBotInstallUrl && requestedTgIds.length === 0 && requestedDcIds.length === 1),
          botInstallUrl: pendingBotInstallUrl,
          workspaceSummary: getBillingWorkspaceSummary(actorId)
        };
        break;
      }

      case 'join_community': {
        const userId = authUser!.id;
        const targetComm = db.communities.find((c) => c.id === payload.communityId);
        if (!targetComm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        if (targetComm.settings?.requireInviteCode) {
          return NextResponse.json(
            {
              success: false,
              error: 'This community requires an invite code or verified Discord/Telegram group entry.'
            },
            { status: 403 }
          );
        }
        if (isUserSuspendedInCommunity(userId, payload.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Your membership in this community is currently suspended or removed.' },
            { status: 403 }
          );
        }

        const memberLimitCheck = verifyCommunityEntitlement(payload.communityId, 'member_limit', undefined, {
          userId,
          platform: 'web'
        });
        if (!memberLimitCheck.allowed) {
          return NextResponse.json(
            {
              success: false,
              error:
                targetComm.ownerId === userId
                  ? memberLimitCheck.reason
                  : memberLimitCheck.memberMessage || MEMBER_CAPACITY_MESSAGE,
              ...(targetComm.ownerId === userId ? { upgradeUrl: memberLimitCheck.upgradeUrl } : {})
            },
            { status: 403 }
          );
        }
        const mamJoinGuard = await enforceMamForMemberAction(payload.communityId);
        if (mamJoinGuard) return mamJoinGuard;

        result = dbOperations.joinCommunity(payload.communityId, userId, {
          verificationMethod: 'manual'
        });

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
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamReqGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamReqGuard) return mamReqGuard;
        if (!String(payload.title || '').trim()) {
          return NextResponse.json({ success: false, error: 'Request title is required' }, { status: 400 });
        }
        result = dbOperations.createRequest({ ...payload, communityId: guard.communityId, creatorId });
        {
          const reqComm = db.communities.find((c) => c.id === result.communityId);
          if (reqComm) {
            await broadcastCommunityAlert({
              community: reqComm,
              category: 'request',
              title: `🆘 New Help Request: ${result.title}`,
              body: `Priority: ${result.priority} | Posted by: ${authUser!.name}\n${String(result.description || '').slice(0, 260)}`,
              callbackDataTelegram: `req_view:${result.id}`,
              discordCustomId: `offer_req:${result.id}`,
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
          role !== 'guest' &&
          (targetReq.creatorId === actorId ||
            targetReq.assignedMemberId === actorId ||
            ['platform_admin', 'community_owner', 'admin', 'moderator', 'task_manager'].includes(role));
        if (!canUpdate) {
          return NextResponse.json({ success: false, error: 'Unauthorized to update request status' }, { status: 403 });
        }
        const validStatuses = ['open', 'receiving_offers', 'matched', 'in_progress', 'completed', 'closed', 'disputed'];
        if (!validStatuses.includes(payload.status)) {
          return NextResponse.json({ success: false, error: 'Invalid request status' }, { status: 400 });
        }
        result = dbOperations.updateRequestStatus(payload.requestId, payload.status, payload.notes);
        if (result && targetReq.creatorId && targetReq.creatorId !== actorId) {
          const reqCreator = db.users.find((u) => u.id === targetReq.creatorId);
          const reqComm = db.communities.find((c) => c.id === targetReq.communityId);
          if (reqCreator?.identities?.telegramId && reqComm) {
            const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            await sendTelegramDirectMessage(
              reqCreator.identities.telegramId,
              `📌 <b>Help Request Status Updated</b>\n\n<b>${esc(targetReq.title)}</b>\nCommunity: ${esc(reqComm.name)}\nNew Status: <code>${esc(payload.status)}</code>${payload.notes ? `\nNote: ${esc(String(payload.notes))}` : ''}`,
              [[{ text: '🆘 Open Requests', callback_data: `menu_requests:${reqComm.id}` }]],
              env
            ).catch(() => {});
          }
          if (reqCreator?.identities?.discordId && reqComm) {
            await sendDiscordDirectMessage(
              reqCreator.identities.discordId,
              {
                embeds: [
                  {
                    title: '📌 Help Request Status Updated',
                    description:
                      `**${targetReq.title}**\nCommunity: ${reqComm.name}\nNew Status: \`${payload.status}\`` +
                      (payload.notes ? `\nNote: ${String(payload.notes)}` : ''),
                    color: 0x3b82f6
                  }
                ]
              },
              env
            ).catch(() => {});
          }
        }
        break;
      }

      case 'create_offer':
      case 'submit_offer': {
        const memberId = authUser!.id;
        const targetReqForOffer = db.requests.find((r) => r.id === payload.requestId);
        if (!targetReqForOffer) {
          return NextResponse.json({ success: false, error: 'Help request not found' }, { status: 404 });
        }
        if (targetReqForOffer.creatorId === memberId) {
          return NextResponse.json({ success: false, error: 'You cannot submit a help offer on your own request' }, { status: 400 });
        }
        if (['completed', 'closed'].includes(targetReqForOffer.status)) {
          return NextResponse.json(
            { success: false, error: `Cannot submit an offer because this request is already ${targetReqForOffer.status}` },
            { status: 409 }
          );
        }
        const duplicatePendingOffer = db.offers.find(
          (o) => o.requestId === targetReqForOffer.id && o.memberId === memberId && o.status === 'pending'
        );
        if (duplicatePendingOffer) {
          return NextResponse.json(
            { success: false, error: 'You already have a pending offer on this request' },
            { status: 409 }
          );
        }
        const proposedHelp = String(payload.proposedHelp || '').trim();
        if (proposedHelp.length < 4) {
          return NextResponse.json(
            { success: false, error: 'Please describe how you can help (at least 4 characters)' },
            { status: 400 }
          );
        }
        if (payload.communityId && String(payload.communityId).trim() !== targetReqForOffer.communityId) {
          return NextResponse.json(
            { success: false, error: 'Help request does not belong to this community.' },
            { status: 403 }
          );
        }
        const targetCommId = targetReqForOffer.communityId;
        const guard = requireActiveMember(targetCommId);
        if (!guard.ok) return guard.res;
        const mamOfferGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamOfferGuard) return mamOfferGuard;
        if (payload.portfolioLinks) {
          const urlCheck = sanitizeUrlList(payload.portfolioLinks);
          if (!urlCheck.valid) {
            return NextResponse.json({ success: false, error: urlCheck.error }, { status: 400 });
          }
          payload.portfolioLinks = urlCheck.sanitized;
        }
        result = dbOperations.createOffer({ ...payload, proposedHelp, communityId: guard.communityId, memberId });
        if (result && targetReqForOffer?.creatorId && targetReqForOffer.creatorId !== memberId) {
          const reqCreator = db.users.find((u) => u.id === targetReqForOffer.creatorId);
          const offerComm = db.communities.find((c) => c.id === guard.communityId);
          if (reqCreator?.identities?.telegramId && offerComm) {
            const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            await sendTelegramDirectMessage(
              reqCreator.identities.telegramId,
              `🤝 <b>New Help Offer Received</b>\n\n<b>Request:</b> ${esc(targetReqForOffer.title)}\n<b>Community:</b> ${esc(offerComm.name)}\n<b>Helper:</b> ${esc(authUser!.name)}\n<b>Proposal:</b> ${esc(String(result.proposedHelp || '').slice(0, 240))}`,
              [
                [
                  { text: '✅ Accept Offer', callback_data: `offer_acc:${result.id}` },
                  { text: '❌ Decline', callback_data: `offer_dec:${result.id}` }
                ]
              ],
              env
            ).catch(() => {});
          }
          if (reqCreator?.identities?.discordId && offerComm) {
            await sendDiscordDirectMessage(
              reqCreator.identities.discordId,
              {
                embeds: [
                  {
                    title: `🤝 New Help Offer on "${targetReqForOffer.title}"`,
                    description:
                      `**Community:** ${offerComm.name}\n` +
                      `**Helper:** ${authUser!.name}\n` +
                      `**Proposal:** ${String(result.proposedHelp || '').slice(0, 320)}`,
                    color: 0x3b82f6
                  }
                ],
                components: [
                  {
                    type: 1,
                    components: [
                      { type: 2, style: 3, label: '✅ Accept Offer', custom_id: `offer_acc:${result.id}` },
                      { type: 2, style: 4, label: '❌ Decline', custom_id: `offer_dec:${result.id}` }
                    ]
                  }
                ]
              },
              env
            ).catch(() => {});
          }
        }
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
        if (acceptRes && targetOffer.memberId && targetOffer.memberId !== actorId) {
          const helperUser = db.users.find((u) => u.id === targetOffer.memberId);
          const offerComm = db.communities.find((c) => c.id === targetOffer.communityId);
          const createdTask = (acceptRes as any).task;
          if (helperUser?.identities?.telegramId && offerComm) {
            const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            await sendTelegramDirectMessage(
              helperUser.identities.telegramId,
              `✅ <b>Your Help Offer Was Accepted!</b>\n\n<b>Request:</b> ${esc(targetRequest?.title || targetOffer.requestId)}\n<b>Community:</b> ${esc(offerComm.name)}\n<b>Accepted by:</b> ${esc(authUser!.name)}`,
              createdTask?.id ? [[{ text: '📌 Open Task Details', callback_data: `task_detail:${createdTask.id}` }]] : undefined,
              env
            ).catch(() => {});
          }
          if (helperUser?.identities?.discordId && offerComm) {
            await sendDiscordDirectMessage(
              helperUser.identities.discordId,
              {
                embeds: [
                  {
                    title: '✅ Your Help Offer Was Accepted!',
                    description:
                      `**Request:** ${targetRequest?.title || targetOffer.requestId}\n` +
                      `**Community:** ${offerComm.name}\n` +
                      `**Accepted by:** ${authUser!.name}`,
                    color: 0x10b981
                  }
                ],
                components: createdTask?.id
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
              env
            ).catch(() => {});
          }
          if (offerComm && targetOffer.memberId) {
            evaluateAndAwardBadges(offerComm.id, targetOffer.memberId);
          }
        }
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
        if (targetTask.status === 'completed' || targetTask.status === 'under_review') {
          return NextResponse.json(
            { success: false, error: 'Task has already been completed or submitted for review.' },
            { status: 409 }
          );
        }
        const role = getUserRoleInCommunity(memberId, targetTask.communityId);
        if (role === 'guest') {
          return NextResponse.json(
            { success: false, error: 'Active verified membership in this community is required.' },
            { status: 403 }
          );
        }
        const mamCompleteGuard = await enforceMamForMemberAction(targetTask.communityId);
        if (mamCompleteGuard) return mamCompleteGuard;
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
        if (compRes) {
          const taskComm = db.communities.find((c) => c.id === targetTask.communityId);
          const createdContrib = (compRes as any).contribution;
          if (taskComm) {
            await broadcastCommunityAlert({
              community: taskComm,
              category: 'contribution',
              title: `🏅 Task Deliverable Submitted: ${targetTask.title}`,
              body: `Submitted by: ${authUser!.name}\nEvidence: ${evCheck.normalized}`,
              callbackDataTelegram: createdContrib?.id ? `rev_open:${createdContrib.id}` : `task_detail:${targetTask.id}`,
              discordCustomId: createdContrib?.id ? `review_contrib:verify:${createdContrib.id}` : `task_status:${targetTask.id}`,
              discordButtonLabel: 'Review Deliverable',
              explicitEnv: env
            }).catch(() => {});
          }
          evaluateAndAwardBadges(targetTask.communityId, memberId);
        }
        break;
      }

      case 'submit_contribution': {
        const memberId = authUser!.id;
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamCntGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamCntGuard) return mamCntGuard;
        try {
          result = dbOperations.submitContribution({ ...payload, communityId: guard.communityId, memberId });
          const cComm = db.communities.find((c) => c.id === result.communityId);
          if (cComm) {
            await broadcastCommunityAlert({
              community: cComm,
              category: 'contribution',
              title: `🏅 New Contribution Submitted: ${result.title}`,
              body: `Submitted by: ${authUser!.name}\nStatus: ${result.reviewStatus}`,
              callbackDataTelegram: `rev_open:${result.id}`,
              discordCustomId: `review_contrib:verify:${result.id}`,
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
        const targetContrib = db.contributions.find((c) => c.id === payload.contributionId);
        if (targetContrib) {
          if (payload.communityId && String(payload.communityId).trim() !== targetContrib.communityId) {
            return NextResponse.json(
              { success: false, error: 'Contribution does not belong to this community.' },
              { status: 403 }
            );
          }
          if (getUserRoleInCommunity(authUser!.id, targetContrib.communityId) === 'guest') {
            return NextResponse.json({ success: false, error: 'Active membership required.' }, { status: 403 });
          }
          const mamResubGuard = await enforceMamForMemberAction(targetContrib.communityId);
          if (mamResubGuard) return mamResubGuard;
        }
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
        if (resub.contribution) {
          const resubContrib = resub.contribution;
          const resubComm = db.communities.find((c) => c.id === resubContrib.communityId);
          if (resubComm) {
            await broadcastCommunityAlert({
              community: resubComm,
              category: 'contribution',
              title: `🔄 Contribution Resubmitted: ${resubContrib.title}`,
              body: `Updated by: ${authUser!.name}\nReady for reviewer re-verification.`,
              callbackDataTelegram: `rev_open:${resubContrib.id}`,
              discordCustomId: `review_contrib:verify:${resubContrib.id}`,
              discordButtonLabel: 'Review Revision',
              explicitEnv: env
            }).catch(() => {});
          }
        }
        break;
      }

      case 'confirm_contribution_second_party': {
        const actorId = authUser!.id;
        const contrib = db.contributions.find((c) => c.id === payload.contributionId);
        if (!contrib) {
          return NextResponse.json({ success: false, error: 'Contribution not found' }, { status: 404 });
        }
        if (getUserRoleInCommunity(actorId, contrib.communityId) === 'guest') {
          return NextResponse.json({ success: false, error: 'Active verified membership required to attest contributions.' }, { status: 403 });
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
          const label =
            payload.decision === 'verified'
              ? 'Approved & Verified'
              : payload.decision === 'rejected'
              ? 'Rejected'
              : 'Revision Requested';
          if (contributor?.identities?.telegramId && revComm) {
            const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            await sendTelegramDirectMessage(
              contributor.identities.telegramId,
              `📣 <b>Contribution ${label}</b>\n\n<b>${esc(contrib.title)}</b>\nCommunity: ${esc(revComm.name)}\nReviewer: ${esc(authUser!.name)}${payload.reason ? `\nNote: ${esc(String(payload.reason))}` : ''}`,
              [[{ text: '📜 My Contributions', callback_data: 'menu_mycontributions' }]],
              env
            ).catch(() => {});
          }
          if (contributor?.identities?.discordId && revComm) {
            await sendDiscordDirectMessage(
              contributor.identities.discordId,
              {
                embeds: [
                  {
                    title: `📣 Contribution ${label}`,
                    description:
                      `**${contrib.title}**\nCommunity: ${revComm.name}\nReviewer: ${authUser!.name}` +
                      (payload.reason ? `\nNote: ${String(payload.reason)}` : ''),
                    color: payload.decision === 'verified' ? 0x10b981 : payload.decision === 'rejected' ? 0xef4444 : 0xf59e0b
                  }
                ]
              },
              env
            ).catch(() => {});
          }
          if (payload.decision === 'verified') {
            evaluateAndAwardBadges(contrib.communityId, contrib.memberId);
          }
        }
        break;
      }

      case 'file_dispute': {
        const filedById = authUser!.id;
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamDisputeGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamDisputeGuard) return mamDisputeGuard;
        const disputeReason = String(payload.reason || '').trim();
        if (disputeReason.length < 4) {
          return NextResponse.json(
            { success: false, error: 'Please provide a clear dispute reason (at least 4 characters).' },
            { status: 400 }
          );
        }
        const contribId = String(payload.contributionId || '').trim() || 'cnt_general';
        if (contribId !== 'cnt_general') {
          const targetContrib = db.contributions.find((c) => c.id === contribId && c.communityId === guard.communityId);
          if (!targetContrib) {
            return NextResponse.json(
              { success: false, error: 'Referenced contribution was not found in this community.' },
              { status: 404 }
            );
          }
        }
        if (payload.evidenceLinks) {
          const urlCheck = sanitizeUrlList(payload.evidenceLinks);
          if (!urlCheck.valid) {
            return NextResponse.json({ success: false, error: urlCheck.error }, { status: 400 });
          }
          payload.evidenceLinks = urlCheck.sanitized;
        }
        result = dbOperations.fileDispute({
          ...payload,
          contributionId: contribId,
          reason: disputeReason,
          communityId: guard.communityId,
          filedById
        });
        break;
      }

      case 'appeal_dispute': {
        const targetDisp = db.disputes.find((d) => d.id === payload.disputeId);
        if (!targetDisp) {
          return NextResponse.json({ success: false, error: 'Dispute not found' }, { status: 404 });
        }
        if (getUserRoleInCommunity(authUser!.id, targetDisp.communityId) === 'guest') {
          return NextResponse.json({ success: false, error: 'Active membership required.' }, { status: 403 });
        }
        const proShieldCheck = verifyCommunityEntitlement(
          targetDisp.communityId,
          'community_shield_advanced',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proShieldCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proShieldCheck.reason, upgradeUrl: proShieldCheck.upgradeUrl },
            { status: 403 }
          );
        }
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
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners, admins, or moderators can resolve disputes' },
            { status: 403 }
          );
        }
        const proShieldCheck = verifyCommunityEntitlement(
          dispute.communityId,
          'community_shield_advanced',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proShieldCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proShieldCheck.reason, upgradeUrl: proShieldCheck.upgradeUrl },
            { status: 403 }
          );
        }
        const outcomeParam =
          payload.contributionOutcome === 'verified' ||
          payload.contributionOutcome === 'rejected' ||
          payload.contributionOutcome === 'keep_disputed'
            ? payload.contributionOutcome
            : undefined;
        result = dbOperations.resolveDispute(
          payload.disputeId,
          resolverId,
          payload.resolution,
          payload.decision,
          outcomeParam
        );
        break;
      }

      case 'create_poll': {
        const creatorId = authUser!.id;
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamPollGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamPollGuard) return mamPollGuard;
        const question = String(payload.question || '').trim();
        const alternatives = Array.isArray(payload.alternatives)
          ? payload.alternatives
              .map((a: any) => ({
                id: typeof a?.id === 'string' && a.id.trim() ? a.id.trim() : undefined,
                text: String(typeof a === 'string' ? a : a?.text || '').trim()
              }))
              .filter((a: { text: string }) => a.text.length > 0)
              .slice(0, 8)
          : [];
        if (question.length < 3 || alternatives.length < 2) {
          return NextResponse.json(
            { success: false, error: 'Poll question (>= 3 chars) and at least 2 options are required.' },
            { status: 400 }
          );
        }
        result = dbOperations.createPoll({
          communityId: guard.communityId,
          creatorId,
          question,
          questionAr: typeof payload.questionAr === 'string' && payload.questionAr.trim() ? payload.questionAr.trim() : undefined,
          alternatives
        });
        break;
      }

      case 'create_commitment': {
        const committedById = authUser!.id;
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamCommitGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamCommitGuard) return mamCommitGuard;
        if (!String(payload.agreedWhat || '').trim()) {
          return NextResponse.json({ success: false, error: 'Commitment agreement description is required.' }, { status: 400 });
        }
        const commObj = db.communities.find((c) => c.id === guard.communityId);
        result = dbOperations.createCommitment({
          communityId: guard.communityId,
          agreedWhat: String(payload.agreedWhat),
          committedById,
          expectingDeliveryId: payload.expectingDeliveryId || commObj?.ownerId || committedById,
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
        if (payload.communityId && String(payload.communityId).trim() !== poll.communityId) {
          return NextResponse.json(
            { success: false, error: 'Poll does not belong to this community.' },
            { status: 403 }
          );
        }
        if (getUserRoleInCommunity(voterId, poll.communityId) === 'guest') {
          return NextResponse.json(
            { success: false, error: 'Active verified membership required to vote in this community.' },
            { status: 403 }
          );
        }
        if (poll.status === 'closed') {
          return NextResponse.json({ success: false, error: 'This poll is already closed.' }, { status: 409 });
        }
        const altExists = poll.alternatives.some((a) => a.id === payload.alternativeId);
        if (!altExists) {
          return NextResponse.json({ success: false, error: 'Invalid poll option selected.' }, { status: 400 });
        }
        const mamVoteGuard = await enforceMamForMemberAction(poll.communityId);
        if (mamVoteGuard) return mamVoteGuard;
        result = dbOperations.castVote(payload.pollId, payload.alternativeId, voterId);
        if (!result) {
          return NextResponse.json({ success: false, error: 'Unable to record vote on poll.' }, { status: 400 });
        }
        break;
      }

      case 'close_poll': {
        const actorId = authUser!.id;
        const poll = db.polls.find((p) => p.id === payload.pollId);
        if (!poll) {
          return NextResponse.json({ success: false, error: 'Poll not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, poll.communityId);
        if (!['platform_admin', 'community_owner', 'admin', 'task_manager', 'moderator'].includes(role) && poll.creatorId !== actorId) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community staff or the poll creator can close this poll' },
            { status: 403 }
          );
        }
        result = dbOperations.closePoll(payload.pollId, actorId);
        break;
      }

      case 'convert_poll_to_plan': {
        const leadOwnerId = authUser!.id;
        const poll = db.polls.find((p) => p.id === payload.pollId);
        if (!poll) {
          return NextResponse.json({ success: false, error: 'Poll not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(leadOwnerId, poll.communityId);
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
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
        if (!targetLink) {
          return NextResponse.json({ success: false, error: 'Action link not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, targetLink.communityId);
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
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamKnowGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamKnowGuard) return mamKnowGuard;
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
        result = dbOperations.publishKnowledge({ ...payload, communityId: guard.communityId, authorId });
        break;
      }

      case 'supersede_knowledge': {
        const authorId = authUser!.id;
        const oldArt = db.knowledge.find((k) => k.id === payload.oldArticleId);
        if (!oldArt) {
          return NextResponse.json({ success: false, error: 'Knowledge article not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authorId, oldArt.communityId);
        if (
          role === 'guest' ||
          (oldArt.authorId !== authorId && !['platform_admin', 'community_owner', 'admin', 'reviewer'].includes(role))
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

      case 'accept_policies': {
        const srcRaw = String(payload?.source || 'privacy_page');
        const source =
          srcRaw === 'signup' || srcRaw === 'settings' || srcRaw === 'miniapp'
            ? srcRaw
            : 'privacy_page';
        const consent = dbOperations.recordPolicyConsent(authUser!.id, {
          privacyVersion: CURRENT_PRIVACY_POLICY_VERSION,
          termsVersion: CURRENT_TERMS_VERSION,
          source
        });
        db.auditLogs.unshift({
          id: `aud_${Date.now()}_${authUser!.id.slice(0, 6)}`,
          communityId: 'platform',
          actorId: authUser!.id,
          action: 'policy_consent_accepted',
          details: `Privacy v${CURRENT_PRIVACY_POLICY_VERSION} & Terms v${CURRENT_TERMS_VERSION} (${source})`,
          timestamp: new Date().toISOString()
        });
        saveDatabase(db);
        result = { policyConsent: consent };
        break;
      }

      case 'delete_account': {
        const preCheck = canDeleteUserAccount(authUser!.id);
        if (!preCheck.success) {
          return NextResponse.json({ success: false, error: preCheck.error }, { status: 400 });
        }
        if (isSupabaseConfigured(env)) {
          const remoteDel = await deleteUserFromSupabase(authUser!.id, env);
          if (!remoteDel.ok) {
            return NextResponse.json(
              { success: false, error: remoteDel.error || 'Failed to delete account from production database.' },
              { status: 503 }
            );
          }
        }
        const delRes = deleteUserAccount(authUser!.id, env, { skipRemoteDelete: true });
        if (!delRes.success) {
          return NextResponse.json({ success: false, error: delRes.error }, { status: 400 });
        }
        const persistRes = await persistDatabaseNow(env);
        if (!persistRes.ok) {
          return NextResponse.json(
            { success: false, error: persistRes.error || 'Failed to persist account deletion to production database.' },
            { status: 503 }
          );
        }
        const res = NextResponse.json({ success: true, result: { deleted: true } });
        clearSessionCookie(res, { req });
        return res;
      }

      case 'link_platform': {
        return NextResponse.json(
          {
            success: false,
            error:
              'Direct unverified platform linking is disabled. Connect Discord via OAuth (/api/discord/connect) or Telegram via verified OIDC/Mini App sign-in.'
          },
          { status: 403 }
        );
      }

      case 'unlink_platform': {
        const targetUserId = authUser!.id;
        if (payload.platform !== 'discord' && payload.platform !== 'telegram') {
          return NextResponse.json({ success: false, error: 'Invalid platform specified' }, { status: 400 });
        }
        if (isSupabaseConfigured(env)) {
          const remoteDel = await deleteExternalAuthFromSupabase(targetUserId, payload.platform, env);
          if (!remoteDel.ok) {
            return NextResponse.json(
              { success: false, error: remoteDel.error || 'Failed to remove linked identity from production database.' },
              { status: 503 }
            );
          }
        }
        result = dbOperations.unlinkPlatformIdentity(targetUserId, payload.platform);
        break;
      }

      case 'create_handoff': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        result = dbOperations.createHandoff({ ...payload, communityId: guard.communityId, previousOwnerId: authUser!.id });
        break;
      }

      case 'accept_handoff': {
        const actorId = authUser!.id;
        const handoff = db.handoffs.find((h) => h.id === payload.handoffId);
        if (!handoff) {
          return NextResponse.json({ success: false, error: 'Handoff not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, handoff.communityId);
        const isStaff = ['platform_admin', 'community_owner', 'admin', 'task_manager'].includes(role);
        if (role === 'guest' || (actorId !== handoff.nextOwnerId && !isStaff)) {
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
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        result = dbOperations.declareIntent({ ...payload, communityId: guard.communityId, memberId });
        break;
      }

      case 'book_appointment': {
        const expert = (db.expertProfiles || []).find((e) => e.id === payload.expertProfileId);
        if (!expert) {
          return NextResponse.json({ success: false, error: 'Expert profile not found' }, { status: 404 });
        }
        if (payload.communityId && String(payload.communityId).trim() !== expert.communityId) {
          return NextResponse.json({ success: false, error: 'Expert profile does not belong to this community' }, { status: 403 });
        }
        const guard = requireActiveMember(expert.communityId);
        if (!guard.ok) return guard.res;
        if (expert.memberId === authUser!.id) {
          return NextResponse.json({ success: false, error: 'You cannot book a session with yourself.' }, { status: 400 });
        }
        const mamAptGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamAptGuard) return mamAptGuard;
        const reqSlot = String(payload.requestedSlot || '').trim();
        const reqTopic = String(payload.topic || '').trim();
        if (!reqSlot || !reqTopic) {
          return NextResponse.json({ success: false, error: 'Slot and session topic are required' }, { status: 400 });
        }
        if (Array.isArray(expert.availableSlots) && expert.availableSlots.length > 0 && !expert.availableSlots.includes(reqSlot)) {
          return NextResponse.json({ success: false, error: 'Selected slot is not available for this expert.' }, { status: 400 });
        }
        const slotConflict = (db.appointments || []).some(
          (a) =>
            a.expertProfileId === expert.id &&
            a.requestedSlot === reqSlot &&
            (a.status === 'requested' || a.status === 'confirmed')
        );
        if (slotConflict) {
          return NextResponse.json({ success: false, error: 'This time slot has already been booked.' }, { status: 409 });
        }
        result = dbOperations.bookAppointment({
          communityId: guard.communityId,
          expertProfileId: expert.id,
          requestedSlot: reqSlot,
          topic: reqTopic,
          memberId: authUser!.id
        });
        break;
      }

      case 'upsert_expert_profile': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamExpGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamExpGuard) return mamExpGuard;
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
          communityId: guard.communityId,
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
        const proAutoCheck = verifyCommunityEntitlement(
          kit.communityId,
          'advanced_automations',
          undefined,
          (payload?.scopeKey || kit.scopeKey) ? { scopeKey: String(payload?.scopeKey || kit.scopeKey) } : undefined
        );
        if (!proAutoCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proAutoCheck.reason, upgradeUrl: proAutoCheck.upgradeUrl },
            { status: 403 }
          );
        }
        if (kit.status === 'paused') {
          return NextResponse.json(
            { success: false, error: 'This Agent Kit is paused and cannot be executed.' },
            { status: 409 }
          );
        }
        if (kit.requiresHumanApproval && payload.approvedByHuman !== true) {
          return NextResponse.json(
            {
              success: false,
              code: 'human_approval_required',
              error: 'This Agent Kit requires explicit human approval (approvedByHuman: true) before executing.'
            },
            { status: 409 }
          );
        }
        result = dbOperations.executeAgentKit(payload.agentKitId, payload.outcomeDesc, {
          approvedByHuman: payload.approvedByHuman === true,
          actorId
        });
        break;
      }

      case 'send_recovery_prompt': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or moderators can send recovery prompts' },
            { status: 403 }
          );
        }
        const proAnalyticsCheck = verifyCommunityEntitlement(
          commId,
          'advanced_analytics',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proAnalyticsCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proAnalyticsCheck.reason, upgradeUrl: proAnalyticsCheck.upgradeUrl },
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

      case 'export_members_csv': {
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const comm = db.communities.find((c) => c.id === commId);
        if (!comm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or staff can export members' },
            { status: 403 }
          );
        }
        const proAnalyticsCheck = verifyCommunityEntitlement(
          commId,
          'advanced_analytics',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proAnalyticsCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proAnalyticsCheck.reason, upgradeUrl: proAnalyticsCheck.upgradeUrl },
            { status: 403 }
          );
        }
        const commMemberships = (db.memberships || []).filter((m) => m.communityId === commId);
        const memberUserIds = new Set<string>([comm.ownerId, ...commMemberships.map((m) => m.userId)]);
        const scopedMembers = (db.users || []).filter((u) => memberUserIds.has(u.id));
        const headers = [
          'User ID',
          'Name',
          'Email',
          'Community Role',
          'Moderation Status',
          'Discord Linked',
          'Telegram Linked',
          'Verified Contributions'
        ];
        const rows = scopedMembers.map((u) => {
          const mem = commMemberships.find((m) => m.userId === u.id);
          const effectiveRole = u.id === comm.ownerId ? 'community_owner' : mem?.role || 'member';
          const contribCount = (db.contributions || []).filter(
            (c) => c.communityId === commId && c.memberId === u.id && c.reviewStatus === 'verified'
          ).length;
          return [
            u.id,
            u.name,
            getDisplayEmail(u.email) || '',
            effectiveRole,
            mem?.moderationStatus || 'active',
            isValidSocialHandle(u.identities?.discordUsername)
              ? u.identities?.discordUsername
              : u.identities?.discordId
                ? 'Connected'
                : 'No',
            isValidSocialHandle(u.identities?.telegramUsername)
              ? u.identities?.telegramUsername
              : u.identities?.telegramId
                ? 'Connected'
                : 'No',
            contribCount
          ]
            .map(sanitizeCsvCell)
            .join(',');
        });
        const csvContent = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\n');
        result = {
          csv: csvContent,
          content: csvContent,
          filename: `${comm.slug || comm.id}-members.csv`,
          count: scopedMembers.length,
          exportedAt: new Date().toISOString()
        };
        break;
      }

      case 'export_outcomes_csv': {
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const comm = db.communities.find((c) => c.id === commId);
        if (!comm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or staff can export outcomes' },
            { status: 403 }
          );
        }
        const proAnalyticsCheck = verifyCommunityEntitlement(
          commId,
          'advanced_analytics',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proAnalyticsCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proAnalyticsCheck.reason, upgradeUrl: proAnalyticsCheck.upgradeUrl },
            { status: 403 }
          );
        }
        const scopedContribs = (db.contributions || []).filter((c) => c.communityId === commId);
        const headers = ['Contribution ID', 'Title', 'Contributor ID', 'Status', 'Evidence URL', 'Reviewer', 'Submitted Date'];
        const rows = scopedContribs.map((c) =>
          [c.id, c.title, c.memberId, c.reviewStatus, c.evidence?.[0]?.url || '', c.reviewerId || '', c.submissionDate]
            .map(sanitizeCsvCell)
            .join(',')
        );
        const csvContent = [headers.map(sanitizeCsvCell).join(','), ...rows].join('\n');
        result = {
          csv: csvContent,
          content: csvContent,
          filename: `${comm.slug || comm.id}-outcomes.csv`,
          count: scopedContribs.length,
          exportedAt: new Date().toISOString()
        };
        break;
      }

      case 'export_audit_logs': {
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or staff can export audit logs' },
            { status: 403 }
          );
        }
        const proExportCheck = verifyCommunityEntitlement(
          commId,
          'api_webhooks',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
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
        if (env.NODE_ENV === 'production' || authUser!.platformRole !== 'platform_admin') {
          return NextResponse.json({ success: false, error: 'QA command simulation is restricted to non-production platform admins' }, { status: 403 });
        }
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        result = dbOperations.runDiscordCommandSimulation(
          payload.commandName,
          payload.role || role,
          String(payload.inputParams || ''),
          commId,
          authUser!.id
        );
        break;
      }

      case 'run_e2e_tests': {
        if (env.NODE_ENV === 'production' || authUser!.platformRole !== 'platform_admin') {
          return NextResponse.json({ success: false, error: 'Internal QA runner is restricted to non-production platform admins' }, { status: 403 });
        }
        result = runAllJourneyVerifications();
        break;
      }

      case 'set_data_mode': {
        if (env.NODE_ENV === 'production' || authUser!.platformRole !== 'platform_admin') {
          return NextResponse.json({ success: false, error: 'Sandbox switching is disabled in production' }, { status: 403 });
        }
        result = dbOperations.setDataMode(payload.mode);
        break;
      }

      case 'reset_to_clean_production': {
        const actorId = authUser!.id;
        const commId = String(payload?.communityId || '').trim();
        if (!commId || commId.toLowerCase() === 'all') {
          return NextResponse.json(
            { success: false, error: 'A specific communityId is required and cannot be "all".' },
            { status: 400 }
          );
        }
        const targetComm = db.communities.find((c) => c.id === commId);
        if (!targetComm) {
          return NextResponse.json(
            { success: false, error: 'Community not found.' },
            { status: 404 }
          );
        }
        if (targetComm.ownerId !== actorId) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only the owner of this community can reset its workspace data.' },
            { status: 403 }
          );
        }
        const confirmName = String(payload?.confirmCommunityName || '').trim();
        if (!confirmName || confirmName !== targetComm.name.trim()) {
          return NextResponse.json(
            { success: false, error: 'Confirmation failed: send the exact community name in confirmCommunityName.' },
            { status: 400 }
          );
        }
        const resetRes = dbOperations.resetToCleanProduction(commId);
        if (isSupabaseConfigured(env)) {
          const delRes = await deleteCommunityWorkspaceDataFromSupabase(commId, resetRes.removedOutcomeIds, env);
          if (!delRes.ok) {
            console.error('[reset_to_clean_production] Supabase delete errors:', delRes.errors);
            return NextResponse.json(
              { success: false, error: 'Failed to delete community records from Supabase database.' },
              { status: 503 }
            );
          }
        }
        result = {
          reset: true,
          communityId: resetRes.communityId,
          removedOutcomesCount: resetRes.removedOutcomeIds.length
        };
        break;
      }

      case 'restore_demo_seed': {
        if (env.NODE_ENV === 'production' || authUser!.platformRole !== 'platform_admin') {
          return NextResponse.json({ success: false, error: 'Demo seed restore is restricted in production' }, { status: 403 });
        }
        result = dbOperations.restoreDemoSeed();
        break;
      }

      case 'create_identity_challenge': {
        const targetUserId = authUser!.id;
        result = dbOperations.createIdentityChallenge(targetUserId, payload.platform);
        break;
      }

      case 'verify_identity_challenge': {
        return NextResponse.json(
          {
            success: false,
            error:
              'Identity challenges must be verified directly inside the Telegram or Discord bot (/connect OS-XXXX), or via official Telegram/Discord login.'
          },
          { status: 403 }
        );
      }

      case 'update_member_role': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        const targetUserId = String(payload.userId || '').trim();
        const requestedRole = String(payload.role || '').trim();
        if (!commId || !targetUserId) {
          return NextResponse.json({ success: false, error: 'communityId and userId are required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can manage member roles' },
            { status: 403 }
          );
        }
        if (requestedRole === 'platform_admin') {
          return NextResponse.json(
            { success: false, error: 'platform_admin role cannot be assigned through community role management.' },
            { status: 403 }
          );
        }
        const ALLOWED_COMMUNITY_ROLES = ['community_owner', 'admin', 'moderator', 'reviewer', 'task_manager', 'member'];
        if (!ALLOWED_COMMUNITY_ROLES.includes(requestedRole)) {
          return NextResponse.json({ success: false, error: 'Invalid community role.' }, { status: 400 });
        }
        if (requestedRole === 'community_owner' && role !== 'platform_admin') {
          return NextResponse.json(
            { success: false, error: 'Only platform administrators can assign the community_owner role directly.' },
            { status: 403 }
          );
        }
        const targetCurrentRole = getUserRoleInCommunity(targetUserId, commId);
        if ((targetCurrentRole === 'community_owner' || targetCurrentRole === 'platform_admin') && role !== 'platform_admin') {
          return NextResponse.json(
            { success: false, error: 'Cannot modify the role of a community owner or platform administrator.' },
            { status: 403 }
          );
        }
        const targetUserExists = (db.users || []).some((u) => u.id === targetUserId);
        if (!targetUserExists) {
          return NextResponse.json({ success: false, error: 'Target user not found' }, { status: 404 });
        }
        result = dbOperations.updateCommunityMemberRole(commId, targetUserId, requestedRole as any, actorId);
        {
          const comm = db.communities.find((c) => c.id === commId);
          const targetUser = db.users.find((u) => u.id === targetUserId);
          if (comm && targetUser && comm.discordConfig?.autoRoleSync !== false) {
            await syncDiscordMemberRoles({ community: comm, user: targetUser, explicitEnv: env }).catch((err) => {
              console.warn('[update_member_role] Discord role sync warning:', err?.message || err);
            });
          }
        }
        break;
      }

      case 'revoke_member_access':
      case 'reverify_member':
      case 'set_membership_status': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId || !payload.targetUserId) {
          return NextResponse.json({ success: false, error: 'communityId and targetUserId are required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or moderator required' }, { status: 403 });
        }
        const targetStatus =
          action === 'reverify_member'
            ? 'verified'
            : action === 'revoke_member_access'
              ? (payload.status || 'removed')
              : payload.status;
        if (!['verified', 'pending', 'left', 'removed', 'suspended', 'verification_expired'].includes(targetStatus)) {
          return NextResponse.json({ success: false, error: 'Invalid membership status' }, { status: 400 });
        }
        const updatedMem = dbOperations.setMembershipStatus({
          communityId: commId,
          userId: String(payload.targetUserId),
          status: targetStatus,
          actorId,
          reason: payload.reason ? String(payload.reason) : undefined,
          verificationMethod: action === 'reverify_member' ? 'manual' : undefined
        });
        if (!updatedMem) {
          return NextResponse.json({ success: false, error: 'Membership record not found in this community' }, { status: 404 });
        }
        {
          const comm = db.communities.find((c) => c.id === commId);
          const targetUser = db.users.find((u) => u.id === String(payload.targetUserId));
          if (comm && targetUser && comm.discordConfig?.autoRoleSync !== false) {
            await syncDiscordMemberRoles({ community: comm, user: targetUser, explicitEnv: env }).catch(() => {});
          }
        }
        result = updatedMem;
        break;
      }

      case 'update_community_config': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const targetComm = db.communities.find((c) => c.id === commId);
        if (!targetComm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can configure community settings' },
            { status: 403 }
          );
        }
        const incomingUpdates = (payload.updates || payload.config || {}) as Record<string, any>;
        if (incomingUpdates.branding !== undefined) {
          const proBrandCheck = verifyCommunityEntitlement(
            commId,
            'custom_branding',
            undefined,
            payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
          );
          if (!proBrandCheck.allowed) {
            return NextResponse.json(
              { success: false, error: proBrandCheck.reason, upgradeUrl: proBrandCheck.upgradeUrl },
              { status: 403 }
            );
          }
        }
        const safeUpdates: Partial<Community> = {};
        if (typeof incomingUpdates.name === 'string') safeUpdates.name = incomingUpdates.name;
        if (typeof incomingUpdates.description === 'string') safeUpdates.description = incomingUpdates.description;
        if (typeof incomingUpdates.category === 'string') safeUpdates.category = incomingUpdates.category;
        if (typeof incomingUpdates.welcomeMessage === 'string') safeUpdates.welcomeMessage = incomingUpdates.welcomeMessage;
        if (typeof incomingUpdates.slug === 'string') safeUpdates.slug = incomingUpdates.slug;
        if (typeof incomingUpdates.avatar === 'string') safeUpdates.avatar = incomingUpdates.avatar;
        if (typeof incomingUpdates.coverImage === 'string') safeUpdates.coverImage = incomingUpdates.coverImage;
        if (Array.isArray(incomingUpdates.rules)) safeUpdates.rules = incomingUpdates.rules;
        if (incomingUpdates.settings && typeof incomingUpdates.settings === 'object') {
          safeUpdates.settings = incomingUpdates.settings;
        }
        if (Array.isArray(incomingUpdates.contributionCategories)) {
          safeUpdates.contributionCategories = incomingUpdates.contributionCategories;
        }
        if (incomingUpdates.branding && typeof incomingUpdates.branding === 'object') {
          safeUpdates.branding = incomingUpdates.branding;
        }
        result = dbOperations.updateCommunityConfig(commId, safeUpdates);
        break;
      }

      case 'create_group_connection_challenge': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can connect bots and groups' },
            { status: 403 }
          );
        }
        const targetPlatform = payload.platform === 'discord' ? 'discord' : 'telegram';
        if (targetPlatform === 'telegram' && !payload.reconnect) {
          const tgCapCheck = verifyCommunityEntitlement(
            commId,
            'telegram_group_connect',
            payload.chatId ? String(payload.chatId) : undefined
          );
          if (!tgCapCheck.allowed) {
            return NextResponse.json(
              { success: false, error: tgCapCheck.reason, upgradeUrl: tgCapCheck.upgradeUrl },
              { status: 403 }
            );
          }
        }
        result = dbOperations.createGroupConnectionChallenge(commId, actorId, targetPlatform);
        break;
      }

      case 'connect_discord_guild': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners can connect Discord servers' },
            { status: 403 }
          );
        }
        const dcCapCheck = verifyCommunityEntitlement(commId, 'discord_server_connect', String(payload.serverId || '').trim());
        if (!dcCapCheck.allowed) {
          return NextResponse.json(
            { success: false, error: dcCapCheck.reason, upgradeUrl: dcCapCheck.upgradeUrl },
            { status: 403 }
          );
        }
        const dcConnectRes = dbOperations.connectDiscordGuild(
          commId,
          payload.serverId,
          payload.serverName,
          payload.channelId,
          payload.permissions,
          actorId
        );
        if (!dcConnectRes.success) {
          return NextResponse.json(
            { success: false, error: dcConnectRes.message || 'Failed to connect Discord server' },
            { status: dcConnectRes.conflict ? 409 : 400 }
          );
        }
        result = dcConnectRes;
        break;
      }

      case 'verify_telegram_group': {
        const actorId = authUser!.id;
        if (!payload.communityId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(actorId, payload.communityId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
        }
        const tgCapCheck = verifyCommunityEntitlement(
          String(payload.communityId),
          'telegram_group_connect',
          String(payload.chatId || '').trim()
        );
        if (!tgCapCheck.allowed) {
          return NextResponse.json(
            { success: false, error: tgCapCheck.reason, upgradeUrl: tgCapCheck.upgradeUrl },
            { status: 403 }
          );
        }
        const tgVerifyRes = dbOperations.verifyTelegramGroupConnection(
          payload.code,
          payload.chatId,
          payload.groupTitle,
          payload.senderId || actorId,
          payload.senderUsername || authUser!.name
        );
        if (!tgVerifyRes.success) {
          return NextResponse.json(
            { success: false, error: tgVerifyRes.message },
            { status: tgVerifyRes.conflict ? 409 : 400 }
          );
        }
        result = tgVerifyRes;
        break;
      }

      case 'move_connection_to_community': {
        const actorId = authUser!.id;
        const platform = payload.platform === 'discord' ? 'discord' : payload.platform === 'telegram' ? 'telegram' : null;
        const externalId = String(payload.externalId || '').trim();
        const targetCommunityId = String(payload.targetCommunityId || '').trim();
        if (!platform || !externalId || !targetCommunityId) {
          return NextResponse.json(
            { success: false, error: 'platform, externalId, and targetCommunityId are required' },
            { status: 400 }
          );
        }
        const moveRes = dbOperations.moveConnectionToCommunity(actorId, {
          platform,
          externalId,
          targetCommunityId
        });
        if (!moveRes.success) {
          return NextResponse.json(
            { success: false, error: moveRes.error || 'Unable to move connection' },
            { status: moveRes.error?.startsWith('Forbidden') ? 403 : 400 }
          );
        }
        result = {
          ...moveRes,
          workspaceSummary: getBillingWorkspaceSummary(actorId)
        };
        break;
      }

      case 'set_workspace_community_mode': {
        const actorId = authUser!.id;
        const mode = payload.communityMode === 'separate' ? 'separate' : 'unified';
        const owned = db.communities.filter((c) => c.ownerId === actorId);
        if (mode === 'separate' && owned.length > 1) {
          const { freeCount } = countOwnerFreeWorkspaces(actorId);
          if (freeCount > MAX_FREE_WORKSPACES_PER_OWNER) {
            return NextResponse.json(
              {
                success: false,
                code: 'free_workspace_limit_reached',
                error: `Free accounts can run at most ${MAX_FREE_WORKSPACES_PER_OWNER} Free Community Workspace. Each additional separate community requires its own independent Community Pro subscription.`,
                upgradeUrl: `/?tab=owner&section=pricing&communityId=${encodeURIComponent(owned[0]?.id || '')}`
              },
              { status: 402 }
            );
          }
        }
        const modeRes = dbOperations.setWorkspaceCommunityMode(actorId, mode);
        result = {
          ...modeRes,
          workspaceSummary: getBillingWorkspaceSummary(actorId)
        };
        break;
      }

      case 'select_workspace_active_connections': {
        const actorId = authUser!.id;
        const selRes = dbOperations.setWorkspaceActiveConnections(actorId, {
          activeTelegramGroupIds: Array.isArray(payload.activeTelegramGroupIds)
            ? payload.activeTelegramGroupIds
            : undefined,
          activeDiscordServerIds: Array.isArray(payload.activeDiscordServerIds)
            ? payload.activeDiscordServerIds
            : undefined
        });
        if (!selRes.success) {
          return NextResponse.json({ success: false, error: selRes.error }, { status: 400 });
        }
        result = {
          ...selRes,
          workspaceSummary: getBillingWorkspaceSummary(actorId)
        };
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
        if (payload.name !== undefined) {
          const trimmedName = String(payload.name || '').trim();
          if (trimmedName.length < 2) {
            return NextResponse.json({ success: false, error: 'Display name must be at least 2 characters.' }, { status: 400 });
          }
          targetUser.name = trimmedName.slice(0, 80);
          if (targetUser.passport) {
            targetUser.passport.displayName = targetUser.name;
          }
        }
        if (payload.bio !== undefined) {
          const trimmedBio = String(payload.bio || '').trim().slice(0, 600);
          targetUser.bio = trimmedBio;
          if (targetUser.passport) targetUser.passport.biography = trimmedBio;
        }
        if (Array.isArray(payload.languages) && targetUser.passport) {
          targetUser.passport.languages = payload.languages
            .map((l: unknown) => String(l || '').trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 10);
        }
        saveDatabase(db);
        result = { success: true, user: targetUser };
        break;
      }

      case 'create_announcement': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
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
        if (!ann) {
          return NextResponse.json({ success: false, error: 'Announcement not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, ann.communityId);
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only community owners or admins can create invite codes' },
            { status: 403 }
          );
        }
        const requestedRole = String(payload.roleAssigned || 'member').trim();
        const allowedForOwner = new Set([
          'member',
          'expert',
          'event_organizer',
          'task_manager',
          'reviewer',
          'moderator',
          'admin'
        ]);
        const allowedForAdmin = new Set(['member', 'expert', 'event_organizer', 'task_manager', 'reviewer', 'moderator']);
        const isOwnerOrPlatformAdmin = role === 'community_owner' || role === 'platform_admin';
        const allowedSet = isOwnerOrPlatformAdmin ? allowedForOwner : allowedForAdmin;
        if (!allowedSet.has(requestedRole)) {
          return NextResponse.json(
            { success: false, error: `Invalid or unauthorized invite role "${requestedRole}".` },
            { status: 403 }
          );
        }
        result = dbOperations.createInviteCode({
          communityId: commId,
          createdBy: actorId,
          roleAssigned: requestedRole as UserRole,
          maxUses: Number(payload.maxUses || 25),
          expiresInDays: payload.expiresInDays ? Number(payload.expiresInDays) : undefined,
          requireGroupVerification: Boolean(payload.requireGroupVerification)
        });
        break;
      }

      case 'revoke_invite_code': {
        const actorId = authUser!.id;
        const inv = (db.inviteCodes || []).find((i) => i.id === payload.inviteId);
        if (!inv) {
          return NextResponse.json({ success: false, error: 'Invite code not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, inv.communityId);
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
        const validation = dbOperations.validateInviteCode(normalizedCode);
        if (!validation.valid || !validation.invite) {
          return NextResponse.json(
            { success: false, error: validation.error || 'Invalid invite code.' },
            { status: 400 }
          );
        }

        const inv = validation.invite;
        if (payload.communityId && String(payload.communityId).trim() !== inv.communityId) {
          return NextResponse.json(
            { success: false, error: 'This invite code belongs to a different community.' },
            { status: 403 }
          );
        }
        if (isUserSuspendedInCommunity(userId, inv.communityId)) {
          return NextResponse.json(
            { success: false, error: 'Your membership in this community is currently suspended or removed.' },
            { status: 403 }
          );
        }

        const alreadyMember = db.memberships?.some(
          (m) => m.communityId === inv.communityId && m.userId === userId && isMembershipActive(m)
        );
        if (!alreadyMember) {
          const limitCheck = verifyCommunityEntitlement(inv.communityId, 'member_limit', undefined, {
            userId,
            platform: 'web'
          });
          if (!limitCheck.allowed) {
            return NextResponse.json(
              {
                success: false,
                error:
                  validation.community?.ownerId === userId
                    ? limitCheck.reason
                    : limitCheck.memberMessage || MEMBER_CAPACITY_MESSAGE,
                ...(validation.community?.ownerId === userId ? { upgradeUrl: limitCheck.upgradeUrl } : {})
              },
              { status: 403 }
            );
          }
          const mamInviteGuard = await enforceMamForMemberAction(inv.communityId);
          if (mamInviteGuard) return mamInviteGuard;
        }

        let verifiedExternal:
          | { platform?: 'telegram' | 'discord' | 'web'; externalUserId?: string; externalChatId?: string }
          | undefined;

        if (inv.requireGroupVerification) {
          const comm = validation.community;
          const tgGroupId =
            comm?.telegramConfig?.connected && comm?.telegramConfig?.groupId
              ? String(comm.telegramConfig.groupId).trim()
              : (comm?.connectedTelegramGroups || []).find((g) => g.groupId)?.groupId;

          if (tgGroupId) {
            const tgUserId = authUser?.identities?.telegramId ? String(authUser.identities.telegramId).trim() : '';
            if (!tgUserId) {
              return NextResponse.json(
                {
                  success: false,
                  error: 'This invite requires verifying your Telegram group membership. Sign in or link your Telegram account first.'
                },
                { status: 400 }
              );
            }
            const botToken = (env.TELEGRAM_BOT_TOKEN || '').trim();
            const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').trim().replace(/\/$/, '');
            if (!botToken) {
              return NextResponse.json(
                {
                  success: false,
                  error: 'Live Telegram group verification is required for this invite, but TELEGRAM_BOT_TOKEN is not configured.'
                },
                { status: 503 }
              );
            }

            try {
              const checkRes = await fetch(
                `${tgBase}/bot${botToken}/getChatMember?chat_id=${encodeURIComponent(tgGroupId)}&user_id=${encodeURIComponent(tgUserId)}`
              );
              const checkJson = (await checkRes.json().catch(() => ({}))) as any;
              if (!checkRes.ok || !checkJson?.ok || !checkJson?.result) {
                return NextResponse.json(
                  {
                    success: false,
                    error: checkJson?.description || 'Unable to verify your Telegram group membership via the bot.'
                  },
                  { status: 403 }
                );
              }
              const memberStatus = String(checkJson.result.status || '');
              const isActiveInGroup =
                ['creator', 'administrator', 'member'].includes(memberStatus) ||
                (memberStatus === 'restricted' && checkJson.result.is_member !== false);
              if (!isActiveInGroup) {
                return NextResponse.json(
                  {
                    success: false,
                    error: 'Access denied: you must be an active member of the linked Telegram group to redeem this invite.'
                  },
                  { status: 403 }
                );
              }
              verifiedExternal = {
                platform: 'telegram',
                externalUserId: tgUserId,
                externalChatId: tgGroupId
              };
            } catch (err: any) {
              return NextResponse.json(
                {
                  success: false,
                  error: `Telegram group verification failed: ${err?.message || 'network error'}`
                },
                { status: 502 }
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
        const redeemed = dbOperations.redeemInviteCode(String(payload.code || ''), userId, verifiedExternal);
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const comm = db.communities.find((c) => c.id === commId);
        if (!comm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: moderation requires admin or moderator role' },
            { status: 403 }
          );
        }
        const modAction = payload.modAction || payload.moderationAction || payload.actionType || payload.decision;
        const targetUserId = String(payload.targetUserId || '').trim();
        if (!targetUserId || !['warn', 'suspend', 'reinstate', 'remove'].includes(modAction)) {
          return NextResponse.json(
            {
              success: false,
              error: 'Valid targetUserId and moderation action (warn|suspend|reinstate|remove) are required'
            },
            { status: 400 }
          );
        }
        if (targetUserId === comm.ownerId) {
          return NextResponse.json(
            { success: false, error: 'Cannot run moderation action against the community owner' },
            { status: 403 }
          );
        }
        if (targetUserId === actorId && modAction !== 'reinstate') {
          return NextResponse.json(
            { success: false, error: 'You cannot moderate your own account' },
            { status: 400 }
          );
        }
        const targetUser = db.users.find((u) => u.id === targetUserId);
        const targetMem = (db.memberships || []).find((m) => m.communityId === commId && m.userId === targetUserId);
        if (!targetUser || !targetMem) {
          return NextResponse.json(
            { success: false, error: 'Target user does not belong to this community' },
            { status: 404 }
          );
        }
        if (role === 'moderator' && ['admin', 'community_owner'].includes(targetMem.role)) {
          return NextResponse.json(
            { success: false, error: 'Moderators cannot run moderation actions against admins or owners' },
            { status: 403 }
          );
        }
        result = dbOperations.moderateMember({
          communityId: commId,
          targetUserId,
          actorId,
          action: modAction,
          reason: String(payload.reason || 'Moderated by community staff')
        });
        if (comm.discordConfig?.autoRoleSync !== false) {
          await syncDiscordMemberRoles({ community: comm, user: targetUser, explicitEnv: env }).catch(() => {});
        }
        break;
      }

      case 'create_task': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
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
              discordCustomId: `claim_task:${result.id}`,
              discordButtonLabel: 'Claim / View Task',
              explicitEnv: env
            }).catch(() => {});
            if (result.assigneeId && result.assigneeId !== actorId) {
              const assigneeUser = db.users.find((u) => u.id === result.assigneeId);
              if (assigneeUser?.identities?.telegramId) {
                const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                await sendTelegramDirectMessage(
                  assigneeUser.identities.telegramId,
                  `🎯 <b>New Task Assigned to You</b>\n\n<b>${esc(result.title)}</b>\nCommunity: ${esc(taskComm.name)}\nAssigned by: ${esc(authUser!.name)}`,
                  [[{ text: '📌 Open Task Details', callback_data: `task_detail:${result.id}` }]],
                  env
                ).catch(() => {});
              }
              if (assigneeUser?.identities?.discordId) {
                await sendDiscordDirectMessage(
                  assigneeUser.identities.discordId,
                  {
                    embeds: [
                      {
                        title: '🎯 New Task Assigned to You',
                        description: `**${result.title}**\nCommunity: ${taskComm.name}\nAssigned by: ${authUser!.name}`,
                        color: 0x10b981
                      }
                    ],
                    components: [
                      {
                        type: 1,
                        components: [
                          { type: 2, style: 3, label: '📤 Submit Evidence', custom_id: `open_evidence_modal:${result.id}` },
                          { type: 2, style: 2, label: '📊 Task Status', custom_id: `task_status:${result.id}` }
                        ]
                      }
                    ]
                  },
                  env
                ).catch(() => {});
              }
            }
          }
        }
        break;
      }

      case 'claim_task': {
        const userId = authUser!.id;
        const taskForCheck = db.tasks.find((t) => t.id === payload.taskId);
        if (!taskForCheck) {
          return NextResponse.json({ success: false, error: 'Task not found' }, { status: 404 });
        }
        if (payload.communityId && String(payload.communityId).trim() !== taskForCheck.communityId) {
          return NextResponse.json(
            { success: false, error: 'Task does not belong to this community.' },
            { status: 403 }
          );
        }
        if (getUserRoleInCommunity(userId, taskForCheck.communityId) === 'guest') {
          return NextResponse.json(
            { success: false, error: 'Active verified membership required to claim tasks in this community.' },
            { status: 403 }
          );
        }
        const mamClaimGuard = await enforceMamForMemberAction(taskForCheck.communityId);
        if (mamClaimGuard) return mamClaimGuard;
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
        if (result && offer.memberId && offer.memberId !== actorId) {
          const helperUser = db.users.find((u) => u.id === offer.memberId);
          const offerComm = db.communities.find((c) => c.id === offer.communityId);
          const reqObj = db.requests.find((r) => r.id === offer.requestId);
          if (helperUser?.identities?.telegramId && offerComm) {
            const esc = (s: string) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            await sendTelegramDirectMessage(
              helperUser.identities.telegramId,
              `ℹ️ <b>Offer Update</b>\n\nYour offer on <b>${esc(reqObj?.title || offer.requestId)}</b> in <b>${esc(offerComm.name)}</b> was declined.${payload.reason ? `\nNote: ${esc(String(payload.reason))}` : ''}`,
              undefined,
              env
            ).catch(() => {});
          }
          if (helperUser?.identities?.discordId && offerComm) {
            await sendDiscordDirectMessage(
              helperUser.identities.discordId,
              {
                embeds: [
                  {
                    title: 'ℹ️ Help Offer Update',
                    description:
                      `Your offer on **${reqObj?.title || offer.requestId}** in **${offerComm.name}** was declined.` +
                      (payload.reason ? `\nNote: ${String(payload.reason)}` : ''),
                    color: 0xf59e0b
                  }
                ]
              },
              env
            ).catch(() => {});
          }
        }
        break;
      }

      case 'create_event': {
        const actorId = authUser!.id;
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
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
        {
          const evtComm = db.communities.find((c) => c.id === commId);
          if (evtComm && result) {
            await broadcastCommunityAlert({
              community: evtComm,
              category: 'event',
              title: `📅 New Community Event: ${result.title}`,
              body: `When: ${String(result.date).slice(0, 16).replace('T', ' ')} | Where: ${result.location}\n${String(result.description || '').slice(0, 220)}`,
              callbackDataTelegram: `rsvp_evt:${result.id}`,
              discordCustomId: `rsvp_event:${result.id}`,
              discordButtonLabel: 'RSVP',
              explicitEnv: env
            }).catch(() => {});
          }
        }
        break;
      }

      case 'rsvp_event': {
        const userId = authUser!.id;
        const evtForCheck = db.events.find((e) => e.id === payload.eventId);
        if (!evtForCheck) {
          return NextResponse.json({ success: false, error: 'Event not found' }, { status: 404 });
        }
        if (payload.communityId && String(payload.communityId).trim() !== evtForCheck.communityId) {
          return NextResponse.json(
            { success: false, error: 'Event does not belong to this community.' },
            { status: 403 }
          );
        }
        if (getUserRoleInCommunity(userId, evtForCheck.communityId) === 'guest') {
          return NextResponse.json(
            { success: false, error: 'Active verified membership required to RSVP to events.' },
            { status: 403 }
          );
        }
        const mamRsvpGuard = await enforceMamForMemberAction(evtForCheck.communityId);
        if (mamRsvpGuard) return mamRsvpGuard;
        const desiredRsvpStatus =
          payload.status === 'going' ? 'going' : payload.status === 'not_going' ? 'not_going' : undefined;
        result = dbOperations.rsvpEvent(payload.eventId, userId, desiredRsvpStatus);
        break;
      }

      case 'confirm_event_attendance': {
        const actorId = authUser!.id;
        const evt = db.events.find((e) => e.id === payload.eventId);
        if (!evt) {
          return NextResponse.json({ success: false, error: 'Event not found' }, { status: 404 });
        }
        const role = getUserRoleInCommunity(actorId, evt.communityId);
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
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamEndorseGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamEndorseGuard) return mamEndorseGuard;
        const actorId = authUser!.id;
        const targetUserId = String(payload.targetUserId || '').trim();
        const skillName = String(payload.skillName || '').trim();
        if (!targetUserId || !skillName) {
          return NextResponse.json({ success: false, error: 'targetUserId and skillName are required' }, { status: 400 });
        }
        if (actorId === targetUserId) {
          return NextResponse.json({ success: false, error: 'You cannot endorse your own skill' }, { status: 400 });
        }
        const comm = db.communities.find((c) => c.id === guard.communityId);
        const targetUser = db.users.find((u) => u.id === targetUserId);
        const targetIsActiveMember =
          Boolean(comm && comm.ownerId === targetUserId) ||
          (db.memberships || []).some(
            (m) =>
              m.communityId === guard.communityId &&
              m.userId === targetUserId &&
              m.moderationStatus !== 'suspended' &&
              (!m.status || m.status === 'verified')
          );
        if (!targetUser || !targetIsActiveMember) {
          return NextResponse.json(
            { success: false, error: 'Target user must be an active verified member of this community' },
            { status: 404 }
          );
        }
        result = dbOperations.endorseMemberSkill(targetUserId, skillName, actorId, guard.communityId);
        if (comm && comm.discordConfig?.autoRoleSync !== false) {
          await syncDiscordMemberRoles({ community: comm, user: targetUser, explicitEnv: env }).catch(() => {});
        }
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const proBrandCheck = verifyCommunityEntitlement(
          commId,
          'custom_branding',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin', 'moderator'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: staff role required' }, { status: 403 });
        }
        const proSchedCheck = verifyCommunityEntitlement(
          commId,
          'scheduled_publishing',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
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
          scopeKey: payload?.scopeKey ? String(payload.scopeKey) : undefined,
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 403 });
        }
        const proSchedCheck = verifyCommunityEntitlement(
          commId,
          'scheduled_publishing',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const proApiCheck = verifyCommunityEntitlement(
          commId,
          'api_webhooks',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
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
          scopeKey: payload?.scopeKey ? String(payload.scopeKey) : undefined,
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
        const commId = String(payload.communityId || '').trim();
        if (!commId) {
          return NextResponse.json({ success: false, error: 'communityId is required' }, { status: 400 });
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const proHookCheck = verifyCommunityEntitlement(
          commId,
          'api_webhooks',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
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
            scopeKey: payload?.scopeKey ? String(payload.scopeKey) : undefined,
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
        if (role === 'guest' || (authUser!.id !== com.committedById && authUser!.id !== com.expectingDeliveryId && !isStaff)) {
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
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamAttGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamAttGuard) return mamAttGuard;
        const proTrustCheck = verifyCommunityEntitlement(
          guard.communityId,
          'advanced_trustgraph',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proTrustCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proTrustCheck.reason, upgradeUrl: proTrustCheck.upgradeUrl },
            { status: 403 }
          );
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
        const commObj = db.communities.find((c) => c.id === guard.communityId);
        const partyTwoIsMember =
          Boolean(commObj && commObj.ownerId === partyTwoId) ||
          (db.memberships || []).some(
            (m) =>
              m.communityId === guard.communityId &&
              m.userId === partyTwoId &&
              m.moderationStatus !== 'suspended' &&
              (!m.status || m.status === 'verified')
          );
        if (!partyTwoIsMember || !db.users.some((u) => u.id === partyTwoId)) {
          return NextResponse.json(
            { success: false, error: 'Counterparty user must be an active verified member of this community' },
            { status: 404 }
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
          communityId: guard.communityId,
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
        if (role === 'guest' || (authUser!.id !== att.partyTwoId && authUser!.id !== att.partyOneId && !isStaff)) {
          return NextResponse.json(
            { success: false, error: 'Unauthorized: only attestation parties or community moderators can sign' },
            { status: 403 }
          );
        }
        const proTrustCheck = verifyCommunityEntitlement(
          att.communityId,
          'advanced_trustgraph',
          undefined,
          payload?.scopeKey ? { scopeKey: String(payload.scopeKey) } : undefined
        );
        if (!proTrustCheck.allowed) {
          return NextResponse.json(
            { success: false, error: proTrustCheck.reason, upgradeUrl: proTrustCheck.upgradeUrl },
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
        const reqChannelIdPatch = payload.requestsChannelId !== undefined ? String(payload.requestsChannelId || '').trim() : undefined;
        const reqChannelNamePatch = payload.requestsChannelName !== undefined ? String(payload.requestsChannelName || '').trim() : undefined;
        const tasksChannelIdPatch = payload.tasksChannelId !== undefined ? String(payload.tasksChannelId || '').trim() : undefined;
        const tasksChannelNamePatch = payload.tasksChannelName !== undefined ? String(payload.tasksChannelName || '').trim() : undefined;
        const annChannelIdPatch = payload.announcementsChannelId !== undefined ? String(payload.announcementsChannelId || '').trim() : undefined;
        const annChannelNamePatch = payload.announcementsChannelName !== undefined ? String(payload.announcementsChannelName || '').trim() : undefined;

        const forumRequestsChannelIdPatch =
          payload.forumRequestsChannelId !== undefined ? String(payload.forumRequestsChannelId || '').trim() : undefined;
        const forumTasksChannelIdPatch =
          payload.forumTasksChannelId !== undefined ? String(payload.forumTasksChannelId || '').trim() : undefined;
        const autoThreadsForRequestsPatch =
          payload.autoThreadsForRequests !== undefined ? Boolean(payload.autoThreadsForRequests) : undefined;
        const autoThreadsForTasksPatch =
          payload.autoThreadsForTasks !== undefined ? Boolean(payload.autoThreadsForTasks) : undefined;
        const autoRoleSyncPatch =
          payload.autoRoleSync !== undefined ? Boolean(payload.autoRoleSync) : undefined;

        let roleMappingsPatch: Partial<Record<UserRole, string>> | undefined;
        if (payload.roleMappings && typeof payload.roleMappings === 'object' && !Array.isArray(payload.roleMappings)) {
          roleMappingsPatch = {};
          for (const [rk, rv] of Object.entries(payload.roleMappings)) {
            if (validRoles.has(rk as UserRole) && typeof rv === 'string' && rv.trim()) {
              roleMappingsPatch[rk as UserRole] = rv.trim();
            }
          }
        }

        let skillRoleMappingsPatch: Record<string, string> | undefined;
        if (payload.skillRoleMappings && typeof payload.skillRoleMappings === 'object' && !Array.isArray(payload.skillRoleMappings)) {
          skillRoleMappingsPatch = {};
          for (const [sk, rv] of Object.entries(payload.skillRoleMappings)) {
            const cleanSk = String(sk || '').trim();
            if (cleanSk && typeof rv === 'string' && rv.trim()) {
              skillRoleMappingsPatch[cleanSk] = rv.trim();
            }
          }
        }

        const parseTopicId = (v: unknown): number | null | undefined => {
          if (v === undefined) return undefined;
          if (v === null || v === '') return null;
          const n = Number(v);
          return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
        };
        const requestsTopicIdPatch = parseTopicId(payload.requestsTopicId);
        const tasksTopicIdPatch = parseTopicId(payload.tasksTopicId);
        const announcementsTopicIdPatch = parseTopicId(payload.announcementsTopicId);
        const pollsTopicIdPatch = parseTopicId(payload.pollsTopicId);

        const updatedComm = dbOperations.updateCommunityBotSettings(commId, platform, {
          ...(channelIdPatch !== undefined ? { channelId: channelIdPatch } : {}),
          ...(channelNamePatch !== undefined ? { channelName: channelNamePatch } : {}),
          ...(reqChannelIdPatch !== undefined ? { requestsChannelId: reqChannelIdPatch } : {}),
          ...(reqChannelNamePatch !== undefined ? { requestsChannelName: reqChannelNamePatch } : {}),
          ...(tasksChannelIdPatch !== undefined ? { tasksChannelId: tasksChannelIdPatch } : {}),
          ...(tasksChannelNamePatch !== undefined ? { tasksChannelName: tasksChannelNamePatch } : {}),
          ...(annChannelIdPatch !== undefined ? { announcementsChannelId: annChannelIdPatch } : {}),
          ...(annChannelNamePatch !== undefined ? { announcementsChannelName: annChannelNamePatch } : {}),
          ...(forumRequestsChannelIdPatch !== undefined ? { forumRequestsChannelId: forumRequestsChannelIdPatch } : {}),
          ...(forumTasksChannelIdPatch !== undefined ? { forumTasksChannelId: forumTasksChannelIdPatch } : {}),
          ...(autoThreadsForRequestsPatch !== undefined ? { autoThreadsForRequests: autoThreadsForRequestsPatch } : {}),
          ...(autoThreadsForTasksPatch !== undefined ? { autoThreadsForTasks: autoThreadsForTasksPatch } : {}),
          ...(autoRoleSyncPatch !== undefined ? { autoRoleSync: autoRoleSyncPatch } : {}),
          ...(roleMappingsPatch !== undefined ? { roleMappings: roleMappingsPatch } : {}),
          ...(skillRoleMappingsPatch !== undefined ? { skillRoleMappings: skillRoleMappingsPatch } : {}),
          ...(requestsTopicIdPatch !== undefined ? { requestsTopicId: requestsTopicIdPatch } : {}),
          ...(tasksTopicIdPatch !== undefined ? { tasksTopicId: tasksTopicIdPatch } : {}),
          ...(announcementsTopicIdPatch !== undefined ? { announcementsTopicId: announcementsTopicIdPatch } : {}),
          ...(pollsTopicIdPatch !== undefined ? { pollsTopicId: pollsTopicIdPatch } : {}),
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

      case 'select_primary_connection': {
        const commId = String(payload.communityId || '').trim();
        const platform = payload.platform === 'telegram' ? 'telegram' : payload.platform === 'discord' ? 'discord' : null;
        const targetExtId = String(payload.externalId || '').trim();
        if (!commId || !platform || !targetExtId) {
          return NextResponse.json(
            { success: false, error: 'communityId, platform, and externalId are required' },
            { status: 400 }
          );
        }
        const role = getUserRoleInCommunity(authUser!.id, commId);
        if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
          return NextResponse.json({ success: false, error: 'Unauthorized: owner or admin required' }, { status: 403 });
        }
        const comm = db.communities.find((c) => c.id === commId);
        if (!comm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const nowIso = new Date().toISOString();
        if (platform === 'discord') {
          const found =
            (comm.connectedDiscordServers || []).find((s) => s.serverId === targetExtId) ||
            (comm.discordConfig?.serverId === targetExtId
              ? {
                  serverId: comm.discordConfig.serverId,
                  serverName: comm.discordConfig.serverName || 'Discord Server',
                  channelId: comm.discordConfig.channelId,
                  channelName: comm.discordConfig.channelName,
                  status: comm.discordConfig.status
                }
              : null);
          if (!found) {
            return NextResponse.json({ success: false, error: 'Discord server not linked to this community' }, { status: 404 });
          }
          comm.discordConfig = {
            ...comm.discordConfig,
            connected: true,
            serverId: found.serverId,
            serverName: found.serverName,
            channelId: found.channelId || comm.discordConfig.channelId,
            channelName: found.channelName || comm.discordConfig.channelName,
            status: 'connected_and_verified',
            lastChecked: nowIso
          };
        } else {
          const found =
            (comm.connectedTelegramGroups || []).find((g) => g.groupId === targetExtId) ||
            (comm.telegramConfig?.groupId === targetExtId
              ? {
                  groupId: comm.telegramConfig.groupId,
                  groupTitle: comm.telegramConfig.groupTitle || 'Telegram Group',
                  channelId: comm.telegramConfig.channelId,
                  status: comm.telegramConfig.status
                }
              : null);
          if (!found) {
            return NextResponse.json({ success: false, error: 'Telegram group not linked to this community' }, { status: 404 });
          }
          comm.telegramConfig = {
            ...comm.telegramConfig,
            connected: true,
            groupId: found.groupId,
            groupTitle: found.groupTitle,
            channelId: found.channelId || comm.telegramConfig.channelId,
            status: 'connected_and_verified',
            lastChecked: nowIso
          };
        }
        saveDatabase(db);
        result = { community: comm };
        break;
      }

      case 'experience_check_in': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = performDailyCheckIn({
          communityId: guard.communityId,
          userId: authUser!.id,
          note: typeof payload.note === 'string' ? payload.note : undefined
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_complete_daily_quest': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = completeDailyQuest({
          communityId: guard.communityId,
          userId: authUser!.id
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_submit_qotd': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = submitQotdAnswer({
          communityId: guard.communityId,
          userId: authUser!.id,
          answer: String(payload.answer || '')
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_give_kudos': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = giveMemberKudos({
          communityId: guard.communityId,
          fromUserId: authUser!.id,
          toUserId: String(payload.toUserId || ''),
          linkedEntityType: payload.linkedEntityType,
          linkedEntityId: String(payload.linkedEntityId || ''),
          category: payload.category || 'helpful',
          message: String(payload.message || '')
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_record_small_win': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = recordMemberSmallWin({
          communityId: guard.communityId,
          userId: authUser!.id,
          title: String(payload.title || ''),
          domain: payload.domain ? String(payload.domain) : undefined,
          context: payload.context ? String(payload.context) : undefined,
          linkedUrl: payload.linkedUrl ? String(payload.linkedUrl) : undefined
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_join_challenge': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = joinCommunityChallenge({
          communityId: guard.communityId,
          challengeId: String(payload.challengeId || ''),
          userId: authUser!.id,
          teamId: payload.teamId ? String(payload.teamId) : undefined
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_update_member_prefs': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const pref = updateMemberExperiencePreferences({
          communityId: guard.communityId,
          userId: authUser!.id,
          leaderboardOptIn:
            typeof payload.leaderboardOptIn === 'boolean' ? payload.leaderboardOptIn : undefined,
          meetSomeoneOptIn:
            typeof payload.meetSomeoneOptIn === 'boolean' ? payload.meetSomeoneOptIn : undefined,
          publicCardsOptIn:
            typeof payload.publicCardsOptIn === 'boolean' ? payload.publicCardsOptIn : undefined,
          preferredTopics: Array.isArray(payload.preferredTopics)
            ? payload.preferredTopics.map((x: unknown) => String(x).trim()).filter(Boolean)
            : undefined
        });
        result = { preference: pref };
        break;
      }

      case 'experience_request_meet_match': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const mamGuard = await enforceMamForMemberAction(guard.communityId);
        if (mamGuard) return mamGuard;
        const res = requestOrRefreshMeetMatch({
          communityId: guard.communityId,
          userId: authUser!.id
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_respond_meet_match': {
        const guard = requireActiveMember(payload.communityId);
        if (!guard.ok) return guard.res;
        const res = respondMeetMatch({
          communityId: guard.communityId,
          userId: authUser!.id,
          matchId: String(payload.matchId || ''),
          decision: payload.decision === 'accept' || payload.decision === 'accepted' ? 'accept' : 'decline'
        });
        if (!res.ok) {
          return NextResponse.json({ success: false, error: res.error }, { status: 400 });
        }
        result = res;
        break;
      }

      case 'experience_owner_update_settings': {
        const cid = String(payload.communityId || '').trim();
        const res = updateOwnerExperienceSettings({
          communityId: cid,
          actorId: authUser!.id,
          patch: payload.patch || payload
        });
        if (!res.ok) {
          return NextResponse.json(
            { success: false, error: res.error },
            { status: res.error.startsWith('Unauthorized') ? 403 : 400 }
          );
        }
        result = res;
        break;
      }

      case 'experience_owner_create_challenge': {
        const res = createOwnerChallenge({
          communityId: String(payload.communityId || ''),
          scopeKey: payload?.scopeKey ? String(payload.scopeKey) : undefined,
          actorId: authUser!.id,
          title: String(payload.title || ''),
          titleAr: payload.titleAr ? String(payload.titleAr) : undefined,
          description: payload.description ? String(payload.description) : undefined,
          descriptionAr: payload.descriptionAr ? String(payload.descriptionAr) : undefined,
          mode: payload.mode || 'individual',
          schedule: payload.schedule || 'weekly',
          metric: payload.metric || 'verified_contributions',
          targetCount: Number(payload.targetCount) || 5,
          startDate: payload.startDate ? String(payload.startDate) : undefined,
          endDate: payload.endDate ? String(payload.endDate) : undefined
        });
        if (!res.ok) {
          return NextResponse.json(
            { success: false, error: res.error, upgradeUrl: res.upgradeUrl },
            { status: res.upgradeUrl || res.error.startsWith('Unauthorized') ? 403 : 400 }
          );
        }
        result = res;
        break;
      }

      case 'experience_owner_create_team': {
        const res = createOwnerCommunityTeam({
          communityId: String(payload.communityId || ''),
          scopeKey: payload?.scopeKey ? String(payload.scopeKey) : undefined,
          actorId: authUser!.id,
          name: String(payload.name || ''),
          nameAr: payload.nameAr ? String(payload.nameAr) : undefined,
          color: payload.color ? String(payload.color) : undefined,
          memberIds: Array.isArray(payload.memberIds) ? payload.memberIds : undefined
        });
        if (!res.ok) {
          return NextResponse.json(
            { success: false, error: res.error, upgradeUrl: res.upgradeUrl },
            { status: res.upgradeUrl || res.error.startsWith('Unauthorized') ? 403 : 400 }
          );
        }
        result = res;
        break;
      }

      case 'experience_owner_create_badge': {
        const res = createOwnerCustomBadge({
          communityId: String(payload.communityId || ''),
          scopeKey: payload?.scopeKey ? String(payload.scopeKey) : undefined,
          actorId: authUser!.id,
          title: String(payload.title || ''),
          titleAr: payload.titleAr ? String(payload.titleAr) : undefined,
          description: String(payload.description || ''),
          icon: payload.icon ? String(payload.icon) : undefined,
          criteriaType: payload.criteriaType || 'manual_award',
          threshold: payload.threshold ? Number(payload.threshold) : undefined
        });
        if (!res.ok) {
          return NextResponse.json(
            { success: false, error: res.error, upgradeUrl: res.upgradeUrl },
            { status: res.upgradeUrl || res.error.startsWith('Unauthorized') ? 403 : 400 }
          );
        }
        result = res;
        break;
      }

      case 'experience_owner_award_badge': {
        const res = awardCustomBadgeToMember({
          communityId: String(payload.communityId || ''),
          actorId: authUser!.id,
          targetUserId: String(payload.targetUserId || ''),
          badgeKey: String(payload.badgeKey || '')
        });
        if (!res.ok) {
          return NextResponse.json(
            { success: false, error: res.error },
            { status: res.error.startsWith('Unauthorized') ? 403 : 400 }
          );
        }
        result = res;
        break;
      }

      case 'experience_export_report': {
        const res = exportCommunityExperienceCsv(
          String(payload.communityId || ''),
          authUser!.id,
          payload?.scopeKey ? String(payload.scopeKey) : undefined
        );
        if (!res.ok) {
          return NextResponse.json(
            { success: false, error: res.error, upgradeUrl: res.upgradeUrl },
            { status: 403 }
          );
        }
        result = res;
        break;
      }

      // --- FREE PERSONAL WORKSPACE: GOALS & PORTFOLIO (NO COMMUNITY REQUIRED) ---
      case 'create_personal_goal': {
        const title = String(payload.title || '').trim();
        if (title.length < 2) {
          return NextResponse.json({ success: false, error: 'Goal title is required (min 2 chars).' }, { status: 400 });
        }
        const safeEvidence =
          payload.evidenceUrl && isValidHttpUrl(String(payload.evidenceUrl))
            ? String(payload.evidenceUrl).trim()
            : undefined;
        result = dbOperations.createPersonalGoal({
          userId: authUser!.id,
          title,
          description: payload.description ? String(payload.description) : undefined,
          targetDate: payload.targetDate ? String(payload.targetDate) : undefined,
          steps: Array.isArray(payload.steps) ? payload.steps.map(String) : undefined,
          notes: payload.notes ? String(payload.notes) : undefined,
          evidenceUrl: safeEvidence
        });
        break;
      }

      case 'toggle_personal_goal_step': {
        const goal = dbOperations.togglePersonalGoalStep(
          authUser!.id,
          String(payload.goalId || ''),
          String(payload.stepId || ''),
          typeof payload.done === 'boolean' ? payload.done : undefined
        );
        if (!goal) {
          return NextResponse.json({ success: false, error: 'Goal or step not found' }, { status: 404 });
        }
        result = goal;
        break;
      }

      case 'update_personal_goal': {
        const safeEvidence =
          payload.evidenceUrl === ''
            ? ''
            : payload.evidenceUrl && isValidHttpUrl(String(payload.evidenceUrl))
              ? String(payload.evidenceUrl).trim()
              : undefined;
        const goal = dbOperations.updatePersonalGoal(authUser!.id, String(payload.goalId || ''), {
          title: typeof payload.title === 'string' ? payload.title : undefined,
          description: typeof payload.description === 'string' ? payload.description : undefined,
          targetDate: typeof payload.targetDate === 'string' ? payload.targetDate : undefined,
          status: ['active', 'completed', 'archived'].includes(payload.status) ? payload.status : undefined,
          progressPct: typeof payload.progressPct === 'number' ? payload.progressPct : undefined,
          notes: typeof payload.notes === 'string' ? payload.notes : undefined,
          evidenceUrl: safeEvidence,
          addStepTitle: typeof payload.addStepTitle === 'string' ? payload.addStepTitle : undefined
        });
        if (!goal) {
          return NextResponse.json({ success: false, error: 'Personal goal not found' }, { status: 404 });
        }
        result = goal;
        break;
      }

      case 'delete_personal_goal': {
        const ok = dbOperations.deletePersonalGoal(authUser!.id, String(payload.goalId || ''));
        if (!ok) {
          return NextResponse.json({ success: false, error: 'Personal goal not found' }, { status: 404 });
        }
        result = { deleted: true, goalId: String(payload.goalId || '') };
        break;
      }

      case 'create_portfolio_item': {
        const title = String(payload.title || '').trim();
        if (title.length < 2) {
          return NextResponse.json({ success: false, error: 'Portfolio entry title is required (min 2 chars).' }, { status: 400 });
        }
        const willBePublic = payload.isPublic !== false;
        if (willBePublic) {
          const slots = getPersonalShareLinkSlotSummary(authUser!.id);
          if (slots.remainingSlots <= 0) {
            return NextResponse.json(
              {
                success: false,
                code: 'share_link_slots_exhausted',
                error: `Active personal share-link slots reached (${slots.usedSlots}/${slots.totalSlots}). Save as private or unlock +${slots.addonPackSlots} slots for ${slots.addonPackCostCredits} Credits (${slots.addonPackDays} days).`
              },
              { status: 429 }
            );
          }
        }
        const safeEvidence =
          payload.evidenceUrl && isValidHttpUrl(String(payload.evidenceUrl))
            ? String(payload.evidenceUrl).trim()
            : undefined;
        const allowedCats = ['project', 'helped_someone', 'event', 'community_contribution', 'skill_applied', 'other'];
        result = dbOperations.createPersonalPortfolioItem({
          userId: authUser!.id,
          title,
          description: payload.description ? String(payload.description) : undefined,
          roleDescription: payload.roleDescription ? String(payload.roleDescription) : undefined,
          communityName: payload.communityName ? String(payload.communityName) : undefined,
          category: allowedCats.includes(payload.category) ? payload.category : 'project',
          evidenceUrl: safeEvidence,
          entryDate: payload.entryDate ? String(payload.entryDate) : undefined,
          isPublic: willBePublic
        });
        break;
      }

      case 'update_portfolio_item': {
        const itemId = String(payload.itemId || '');
        if (payload.isPublic === true) {
          const existing = (getDatabase().portfolioItems || []).find(
            (p) => p.id === itemId && p.userId === authUser!.id
          );
          if (existing && !existing.isPublic) {
            const slots = getPersonalShareLinkSlotSummary(authUser!.id);
            if (slots.remainingSlots <= 0) {
              return NextResponse.json(
                {
                  success: false,
                  code: 'share_link_slots_exhausted',
                  error: `Active personal share-link slots reached (${slots.usedSlots}/${slots.totalSlots}). Make another item private or unlock +${slots.addonPackSlots} slots for ${slots.addonPackCostCredits} Credits (${slots.addonPackDays} days).`
                },
                { status: 429 }
              );
            }
          }
        }
        const safeEvidence =
          payload.evidenceUrl === ''
            ? ''
            : payload.evidenceUrl && isValidHttpUrl(String(payload.evidenceUrl))
              ? String(payload.evidenceUrl).trim()
              : undefined;
        const updated = dbOperations.updatePersonalPortfolioItem(authUser!.id, itemId, {
          title: typeof payload.title === 'string' ? payload.title : undefined,
          description: typeof payload.description === 'string' ? payload.description : undefined,
          roleDescription: typeof payload.roleDescription === 'string' ? payload.roleDescription : undefined,
          evidenceUrl: safeEvidence,
          isPublic: typeof payload.isPublic === 'boolean' ? payload.isPublic : undefined,
          featured: typeof payload.featured === 'boolean' ? payload.featured : undefined
        });
        if (!updated) {
          return NextResponse.json({ success: false, error: 'Portfolio item not found' }, { status: 404 });
        }
        result = updated;
        break;
      }

      case 'delete_portfolio_item': {
        const ok = dbOperations.deletePersonalPortfolioItem(authUser!.id, String(payload.itemId || ''));
        if (!ok) {
          return NextResponse.json({ success: false, error: 'Portfolio item not found' }, { status: 404 });
        }
        result = { deleted: true, itemId: String(payload.itemId || '') };
        break;
      }

      // --- FREE PERSONAL ACTION HUB: SAVED ITEMS, NOTIF PREFS, PERSONAL COMMITMENTS, SKILL OFFERS, JOIN COMMUNITY ---
      case 'save_opportunity': {
        const allowedTypes = ['request', 'task', 'event', 'challenge', 'community', 'knowledge'] as const;
        const rawType = String(payload.itemType || '');
        if (!allowedTypes.includes(rawType as (typeof allowedTypes)[number])) {
          return NextResponse.json({ success: false, error: 'Invalid itemType.' }, { status: 400 });
        }
        const itemId = String(payload.itemId || '').trim();
        if (!itemId) {
          return NextResponse.json({ success: false, error: 'itemId is required.' }, { status: 400 });
        }
        const safeUrl =
          payload.url && (String(payload.url).startsWith('/') || isValidHttpUrl(String(payload.url)))
            ? String(payload.url).trim()
            : undefined;
        result = dbOperations.saveItem({
          userId: authUser!.id,
          itemType: rawType as (typeof allowedTypes)[number],
          itemId,
          communityId: payload.communityId ? String(payload.communityId) : undefined,
          title: String(payload.title || 'Saved opportunity'),
          url: safeUrl,
          note: payload.note ? String(payload.note) : undefined
        });
        break;
      }

      case 'unsave_opportunity': {
        const allowedTypes = ['request', 'task', 'event', 'challenge', 'community', 'knowledge'] as const;
        const rawType = payload.itemType && allowedTypes.includes(payload.itemType) ? payload.itemType : undefined;
        const ok = dbOperations.removeSavedItem(
          authUser!.id,
          String(payload.savedId || payload.itemId || ''),
          rawType
        );
        if (!ok) {
          return NextResponse.json({ success: false, error: 'Saved item not found' }, { status: 404 });
        }
        result = { deleted: true, id: String(payload.savedId || payload.itemId || '') };
        break;
      }

      case 'update_notification_preferences': {
        const prefs = dbOperations.updateNotificationPreferences(authUser!.id, payload.preferences || payload || {});
        if (!prefs) {
          return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
        }
        result = prefs;
        break;
      }

      case 'create_personal_commitment': {
        const agreedWhat = String(payload.agreedWhat || '').trim();
        if (agreedWhat.length < 3) {
          return NextResponse.json({ success: false, error: 'Commitment description is required (min 3 chars).' }, { status: 400 });
        }
        result = dbOperations.createPersonalCommitment({
          userId: authUser!.id,
          agreedWhat,
          expectingDeliveryId: payload.expectingDeliveryId ? String(payload.expectingDeliveryId) : undefined,
          deadline: payload.deadline ? String(payload.deadline) : undefined,
          relatedRequestId: payload.relatedRequestId ? String(payload.relatedRequestId) : undefined
        });
        break;
      }

      case 'add_passport_skill_offer': {
        const skill = String(payload.skill || payload.skillName || '').trim();
        if (skill.length < 2) {
          return NextResponse.json({ success: false, error: 'Skill name is required (min 2 chars).' }, { status: 400 });
        }
        const mode = payload.mode === 'needs_help' ? 'needs_help' : 'can_help';
        const updatedUser = dbOperations.addPassportSkillOffer(authUser!.id, skill, mode);
        if (!updatedUser) {
          return NextResponse.json({ success: false, error: 'User not found' }, { status: 404 });
        }
        result = {
          canHelpWith: updatedUser.passport?.canHelpWith || [],
          needsHelpWith: updatedUser.passport?.needsHelpWith || []
        };
        break;
      }

      case 'request_join_community': {
        const slugOrId = String(payload.communityId || payload.slug || '').trim().toLowerCase();
        const targetComm = db.communities.find(
          (c) => (c.id || '').toLowerCase() === slugOrId || (c.slug || '').toLowerCase() === slugOrId
        );
        if (!targetComm) {
          return NextResponse.json({ success: false, error: 'Community not found' }, { status: 404 });
        }
        const existing = db.memberships.find(
          (m) => m.communityId === targetComm.id && m.userId === authUser!.id
        );
        if (existing && (!existing.status || existing.status === 'verified')) {
          result = { status: 'already_member', membership: existing, communityId: targetComm.id, communitySlug: targetComm.slug };
          break;
        }
        if (existing && existing.status === 'suspended') {
          return NextResponse.json({ success: false, error: 'Your membership in this community is suspended.' }, { status: 403 });
        }
        const nowIso = new Date().toISOString();
        const needsApproval = Boolean(targetComm.settings?.requireInviteCode);
        const targetStatus = needsApproval ? 'pending' : 'verified';
        if (existing) {
          existing.status = targetStatus;
          existing.lastVerifiedAt = needsApproval ? existing.lastVerifiedAt : nowIso;
          if (!needsApproval) existing.verifiedAt = nowIso;
          result = { status: targetStatus, membership: existing, communityId: targetComm.id, communitySlug: targetComm.slug };
        } else {
          const newMem = {
            id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            userId: authUser!.id,
            communityId: targetComm.id,
            role: 'member' as UserRole,
            platform: 'web' as const,
            status: targetStatus as 'verified' | 'pending',
            verificationMethod: needsApproval ? ('manual' as const) : ('invite_code' as const),
            verifiedAt: needsApproval ? undefined : nowIso,
            joinedAt: nowIso,
            onboardingStatus: 'started' as const
          };
          db.memberships.push(newMem);
          if (!db.notifications) db.notifications = [];
          db.notifications.unshift({
            id: `ntf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            userId: targetComm.ownerId,
            communityId: targetComm.id,
            title: needsApproval ? 'New Join Request' : 'New Member Joined',
            message: `${authUser!.name} ${needsApproval ? 'requested to join' : 'joined'} ${targetComm.name} via the public community page.`,
            linkUrl: `/community/${encodeURIComponent(targetComm.slug)}`,
            type: 'request',
            read: false,
            channelAttempts: { inApp: true, discord: false, telegram: false },
            createdAt: nowIso
          });
          saveDatabase(db);
          result = { status: targetStatus, membership: newMem, communityId: targetComm.id, communitySlug: targetComm.slug };
        }
        break;
      }

      default:
        return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
    }

    const persistRes = await persistDatabaseNow(env);
    if (!persistRes.ok) {
      return NextResponse.json(
        { success: false, error: persistRes.error || 'Unable to persist changes to production database.' },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: true, result, item: result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
