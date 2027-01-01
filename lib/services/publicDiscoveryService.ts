// Community OS — Shared Public Discovery & Privacy-Safe Projection Helpers
// Used by /api/public/*, Server Component OG metadata layouts, /community, /challenge, /sitemap, and Telegram inline_query.

import type { DatabaseSchema } from '@/lib/db/store';
import type { Community, CommunityChallenge, Contribution, OutcomeRecord, User } from '@/lib/types';

export function isCommunityPubliclyDiscoverable(community: Community): boolean {
  return !community.settings?.requireInviteCode;
}

export function isPassportPubliclyVisible(user: User): boolean {
  return user.passport?.isPublic !== false && user.privacy?.allowDiscovery !== false;
}

export function isChallengeMetricCountable(
  db: DatabaseSchema,
  challenge: CommunityChallenge,
  userId?: string
): number {
  const startMs = Date.parse(challenge.startDate || '') || 0;
  const endMs = Date.parse(challenge.endDate || '') || Number.MAX_SAFE_INTEGER;
  const inRange = (iso?: string) => {
    const ms = Date.parse(iso || '');
    if (!Number.isFinite(ms)) return true;
    return ms >= startMs && ms <= endMs;
  };
  const matchUser = (uid?: string) => (!userId ? true : uid === userId);

  switch (challenge.metric) {
    case 'verified_contributions':
      return (db.contributions || []).filter(
        (c) =>
          c.communityId === challenge.communityId &&
          c.reviewStatus === 'verified' &&
          matchUser(c.memberId) &&
          inRange(c.createdAt)
      ).length;
    case 'completed_tasks':
      return (db.tasks || []).filter(
        (t) =>
          t.communityId === challenge.communityId &&
          t.status === 'completed' &&
          matchUser(t.assigneeId) &&
          inRange(t.createdAt)
      ).length;
    case 'accepted_offers':
      return (db.offers || []).filter(
        (o) =>
          o.communityId === challenge.communityId &&
          o.status === 'accepted' &&
          matchUser(o.memberId) &&
          inRange(o.createdAt)
      ).length;
    case 'kudos_given':
      return (db.kudosRecords || []).filter(
        (k) => k.communityId === challenge.communityId && matchUser(k.fromUserId) && inRange(k.createdAt)
      ).length;
    case 'check_ins':
      return (db.dailyCheckIns || []).filter(
        (ci) => ci.communityId === challenge.communityId && matchUser(ci.userId) && inRange(ci.createdAt)
      ).length;
    default:
      return 0;
  }
}

export interface PublicCommunitySummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  avatar: string;
  coverImage: string;
  rules: string[];
  welcomeMessage?: string;
  branding?: Community['branding'];
  isPublic: boolean;
  memberCount: number;
  verifiedOutcomesCount: number;
  verifiedContributionsCount: number;
  activeChallengesCount: number;
  upcomingEventsCount: number;
  openRequestsCount: number;
  platforms: { telegram: boolean; discord: boolean };
  joinUrl: string;
  telegramDeepLink: string;
  activeChallenges: {
    id: string;
    title: string;
    titleAr?: string;
    description: string;
    mode: CommunityChallenge['mode'];
    metric: CommunityChallenge['metric'];
    targetCount: number;
    currentProgress: number;
    progressPct: number;
    participantCount: number;
    startDate: string;
    endDate: string;
    shareUrl: string;
  }[];
  upcomingEvents: {
    id: string;
    title: string;
    description: string;
    date: string;
    location: string;
    rsvpCount: number;
  }[];
  openRequests: {
    id: string;
    title: string;
    category: string;
    priority: string;
    createdAt: string;
  }[];
  publicOutcomes: {
    id: string;
    objective: string;
    deliveredResult: string;
    date: string;
    confirmationStatus: OutcomeRecord['confirmationStatus'];
    shareUrl: string;
  }[];
}

export function buildPublicCommunitySummary(
  db: DatabaseSchema,
  slugOrId: string,
  appUrl: string,
  botUsername = 'CommunityOutcomeBot'
): PublicCommunitySummary | null {
  const normalized = (slugOrId || '').trim().toLowerCase();
  const community = (db.communities || []).find(
    (c) => (c.slug || '').toLowerCase() === normalized || (c.id || '').toLowerCase() === normalized
  );
  if (!community) return null;
  if (!isCommunityPubliclyDiscoverable(community)) return null;

  const memberCount = (db.memberships || []).filter(
    (m) => m.communityId === community.id && (!m.status || m.status === 'verified')
  ).length;

  const publicOutcomes = (db.outcomes || [])
    .filter((o) => o.communityId === community.id && o.shareable && o.confirmationStatus === 'verified')
    .sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''))
    .slice(0, 6)
    .map((o) => ({
      id: o.id,
      objective: o.objective,
      deliveredResult: o.deliveredResult,
      date: o.date,
      confirmationStatus: o.confirmationStatus,
      shareUrl: `${appUrl}/outcome/${encodeURIComponent(o.id)}`
    }));

  const verifiedContributionsCount = (db.contributions || []).filter(
    (c) => c.communityId === community.id && c.reviewStatus === 'verified'
  ).length;

  const activeChallengesRaw = (db.communityChallenges || []).filter(
    (ch) => ch.communityId === community.id && ch.status === 'active'
  );

  const activeChallenges = activeChallengesRaw.slice(0, 6).map((ch) => {
    const participants = (db.challengeParticipants || []).filter((p) => p.challengeId === ch.id);
    const currentProgress = isChallengeMetricCountable(db, ch);
    const target = Math.max(1, ch.targetCount || 1);
    return {
      id: ch.id,
      title: ch.title,
      titleAr: ch.titleAr,
      description: ch.description,
      mode: ch.mode,
      metric: ch.metric,
      targetCount: target,
      currentProgress,
      progressPct: Math.min(100, Math.round((currentProgress / target) * 100)),
      participantCount: participants.length,
      startDate: ch.startDate,
      endDate: ch.endDate,
      shareUrl: `${appUrl}/challenge/${encodeURIComponent(ch.id)}`
    };
  });

  const nowMs = Date.now();
  const upcomingEventsRaw = (db.events || [])
    .filter((e) => e.communityId === community.id && (Date.parse(e.date || '') || 0) >= nowMs - 86400000)
    .sort((a, b) => Date.parse(a.date || '') - Date.parse(b.date || ''));

  const upcomingEvents = upcomingEventsRaw.slice(0, 6).map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    date: e.date,
    location: e.location,
    rsvpCount: e.rsvps?.length || 0
  }));

  // Strictly expose only requests explicitly marked visibility === 'public'
  const openRequestsRaw = (db.requests || [])
    .filter((r) => r.communityId === community.id && r.status === 'open' && r.visibility === 'public')
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

  const openRequests = openRequestsRaw.slice(0, 6).map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    priority: r.priority,
    createdAt: r.createdAt
  }));

  return {
    id: community.id,
    slug: community.slug,
    name: community.name,
    description: community.description,
    category: community.category,
    avatar: community.avatar,
    coverImage: community.coverImage,
    rules: (community.rules || []).slice(0, 10),
    welcomeMessage: community.welcomeMessage,
    branding: community.branding,
    isPublic: true,
    memberCount,
    verifiedOutcomesCount: (db.outcomes || []).filter(
      (o) => o.communityId === community.id && o.confirmationStatus === 'verified'
    ).length,
    verifiedContributionsCount,
    activeChallengesCount: activeChallengesRaw.length,
    upcomingEventsCount: upcomingEventsRaw.length,
    openRequestsCount: openRequestsRaw.length,
    platforms: {
      telegram: Boolean(community.telegramConfig?.connected),
      discord: Boolean(community.discordConfig?.connected)
    },
    joinUrl: `${appUrl}/auth/signup`,
    telegramDeepLink: `https://t.me/${botUsername}?start=com_${community.slug}`,
    activeChallenges,
    upcomingEvents,
    openRequests,
    publicOutcomes
  };
}

export interface PublicChallengeSummary {
  id: string;
  communityId: string;
  communityName: string;
  communitySlug: string;
  communityAvatar: string;
  title: string;
  titleAr?: string;
  description: string;
  descriptionAr?: string;
  mode: CommunityChallenge['mode'];
  schedule: CommunityChallenge['schedule'];
  metric: CommunityChallenge['metric'];
  targetCount: number;
  currentProgress: number;
  progressPct: number;
  participantCount: number;
  status: CommunityChallenge['status'];
  startDate: string;
  endDate: string;
  teamStandings: {
    teamId: string;
    name: string;
    nameAr?: string;
    color: string;
    memberCount: number;
    score: number;
  }[];
  topContributors: {
    displayName: string;
    score: number;
    passportUrl?: string;
  }[];
  shareUrl: string;
  communityUrl: string;
  telegramDeepLink: string;
  joinUrl: string;
}

export function buildPublicChallengeSummary(
  db: DatabaseSchema,
  challengeId: string,
  appUrl: string,
  botUsername = 'CommunityOutcomeBot'
): PublicChallengeSummary | null {
  const challenge = (db.communityChallenges || []).find((c) => c.id === challengeId);
  if (!challenge) return null;

  const community = (db.communities || []).find((c) => c.id === challenge.communityId);
  if (!community || !isCommunityPubliclyDiscoverable(community)) return null;

  const participants = (db.challengeParticipants || []).filter((p) => p.challengeId === challenge.id);
  const currentProgress = isChallengeMetricCountable(db, challenge);
  const targetCount = Math.max(1, challenge.targetCount || 1);

  const userScores = participants.map((p) => {
    const user = (db.users || []).find((u) => u.id === p.userId);
    const score = isChallengeMetricCountable(db, challenge, p.userId);
    const canLinkPassport = user ? isPassportPubliclyVisible(user) : false;
    return {
      userId: p.userId,
      teamId: p.teamId,
      displayName: user?.passport?.displayName || user?.name || 'Community Member',
      score,
      passportUrl: canLinkPassport && user ? `${appUrl}/p/${encodeURIComponent(user.id)}` : undefined
    };
  });

  const teams = (db.communityTeams || []).filter((t) => t.communityId === community.id);
  const teamStandings = teams
    .map((t) => {
      const membersInChallenge = userScores.filter(
        (us) => us.teamId === t.id || t.memberIds.includes(us.userId)
      );
      const score = membersInChallenge.reduce((sum, m) => sum + m.score, 0);
      return {
        teamId: t.id,
        name: t.name,
        nameAr: t.nameAr,
        color: t.color,
        memberCount: membersInChallenge.length,
        score
      };
    })
    .filter((t) => t.memberCount > 0 || t.score > 0)
    .sort((a, b) => b.score - a.score);

  const topContributors = userScores
    .filter((u) => u.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .map(({ displayName, score, passportUrl }) => ({ displayName, score, passportUrl }));

  return {
    id: challenge.id,
    communityId: community.id,
    communityName: community.name,
    communitySlug: community.slug,
    communityAvatar: community.avatar,
    title: challenge.title,
    titleAr: challenge.titleAr,
    description: challenge.description,
    descriptionAr: challenge.descriptionAr,
    mode: challenge.mode,
    schedule: challenge.schedule,
    metric: challenge.metric,
    targetCount,
    currentProgress,
    progressPct: Math.min(100, Math.round((currentProgress / targetCount) * 100)),
    participantCount: participants.length,
    status: challenge.status,
    startDate: challenge.startDate,
    endDate: challenge.endDate,
    teamStandings,
    topContributors,
    shareUrl: `${appUrl}/challenge/${encodeURIComponent(challenge.id)}`,
    communityUrl: `${appUrl}/community/${encodeURIComponent(community.slug)}`,
    telegramDeepLink: `https://t.me/${botUsername}?start=chl_${challenge.id}`,
    joinUrl: `${appUrl}/auth/signup`
  };
}

export function getPublicContributionMeta(db: DatabaseSchema, contributionId: string): {
  title: string;
  description: string;
  communityName?: string;
  isPublic: boolean;
} | null {
  const c: Contribution | undefined = (db.contributions || []).find((x) => x.id === contributionId);
  if (!c) return null;
  if (c.reviewStatus !== 'verified' || c.sharingValidity === false) {
    return { title: 'Private Contribution Record', description: 'This record is private or pending verification.', isPublic: false };
  }
  const comm = (db.communities || []).find((x) => x.id === c.communityId);
  return {
    title: `${c.title} — Verified Contribution`,
    description: c.description?.slice(0, 160) || `Verified contribution in ${comm?.name || 'Community OS'}.`,
    communityName: comm?.name,
    isPublic: true
  };
}

export function getPublicOutcomeMeta(db: DatabaseSchema, outcomeId: string): {
  title: string;
  description: string;
  communityName?: string;
  isPublic: boolean;
} | null {
  const o: OutcomeRecord | undefined = (db.outcomes || []).find((x) => x.id === outcomeId);
  if (!o) return null;
  if (!o.shareable) {
    return { title: 'Private Outcome Record', description: 'This outcome record is private.', isPublic: false };
  }
  const comm = (db.communities || []).find((x) => x.id === o.communityId);
  return {
    title: `${o.objective} — Verified Outcome`,
    description: o.deliveredResult?.slice(0, 160) || `Verified community outcome from ${comm?.name || 'Community OS'}.`,
    communityName: comm?.name,
    isPublic: true
  };
}

export function getPublicPassportMeta(db: DatabaseSchema, userId: string): {
  title: string;
  description: string;
  isPublic: boolean;
} | null {
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) return null;
  if (!isPassportPubliclyVisible(user)) {
    return { title: 'Private Member Passport', description: 'This member passport is set to private.', isPublic: false };
  }
  const verifiedCount = (db.contributions || []).filter(
    (c) => c.memberId === user.id && c.reviewStatus === 'verified' && c.sharingValidity !== false
  ).length;
  const displayName = user.passport?.displayName || user.name;
  const bio = user.privacy?.showBio && user.passport?.biography ? user.passport.biography.slice(0, 130) : '';
  return {
    title: `${displayName} — Member Passport | Community OS`,
    description: bio || `${verifiedCount} verified contribution(s) on Community OS.`,
    isPublic: true
  };
}

export interface PublicAchievementCardData {
  userId: string;
  displayName: string;
  avatar: string;
  bio: string;
  isPublic: boolean;
  verifiedContributionsCount: number;
  completedTasksCount: number;
  acceptedOffersHelpedCount: number;
  verifiedOutcomesCount: number;
  kudosReceivedCount: number;
  maxStreak: number;
  personalPortfolioCount: number;
  earnedBadges: {
    id: string;
    badgeKey: string;
    title: string;
    titleAr: string;
    icon: string;
    awardedAt: string;
    communityName?: string;
  }[];
  verifiedSkills: {
    name: string;
    endorsementsCount: number;
    verificationSource: 'endorsed' | 'evidence_verified';
  }[];
  recentMilestones: {
    id: string;
    kind: 'contribution' | 'outcome' | 'badge';
    title: string;
    date: string;
    href?: string;
  }[];
  communities: { id: string; name: string; slug: string; avatar: string }[];
  passportUrl: string;
  recapUrl: string;
  shareUrl: string;
  telegramDeepLink: string;
}

export function buildPublicAchievementData(
  db: DatabaseSchema,
  userId: string,
  appUrl: string,
  options?: { isSelf?: boolean; botUsername?: string }
): PublicAchievementCardData | null {
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) return null;
  const isSelf = Boolean(options?.isSelf);
  const botUsername = options?.botUsername || 'CommunityOutcomeBot';
  const isPublic = isPassportPubliclyVisible(user);
  if (!isPublic && !isSelf) {
    return null;
  }

  const displayName = user.passport?.displayName || user.name;
  const bio = user.privacy?.showBio !== false ? user.passport?.biography || user.bio || '' : '';
  const showPortfolio = isSelf || user.privacy?.showPortfolio !== false;
  const showCommunities = isSelf || user.privacy?.showCommunities !== false;

  const verifiedContribs = (db.contributions || [])
    .filter((c) => c.memberId === user.id && c.reviewStatus === 'verified' && c.sharingValidity !== false)
    .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

  const completedTasksCount = (db.tasks || []).filter(
    (t) => t.assigneeId === user.id && t.status === 'completed'
  ).length;

  const acceptedOffersHelpedCount = (db.offers || []).filter(
    (o) => o.memberId === user.id && o.status === 'accepted'
  ).length;

  const verifiedOutcomes = (db.outcomes || [])
    .filter(
      (o) =>
        o.participatingMemberIds.includes(user.id) &&
        o.confirmationStatus === 'verified' &&
        (isSelf || o.shareable)
    )
    .sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''));

  const kudosReceivedCount = (db.kudosRecords || []).filter((k) => k.toUserId === user.id).length;

  const maxStreak = (db.dailyCheckIns || [])
    .filter((c) => c.userId === user.id)
    .reduce((m, c) => Math.max(m, c.longestStreak || c.streakCount || 0), 0);

  const personalPortfolioCount = showPortfolio
    ? (db.portfolioItems || []).filter((p) => p.userId === user.id && (isSelf || p.isPublic)).length
    : 0;

  const earnedBadgesRaw = (db.earnedBadges || [])
    .filter((b) => b.userId === user.id)
    .sort((a, b) => (b.awardedAt || '').localeCompare(a.awardedAt || ''));

  const earnedBadges = earnedBadgesRaw.slice(0, 12).map((b) => {
    const comm = (db.communities || []).find((c) => c.id === b.communityId);
    const customDef = (db.customBadges || []).find((d) => d.badgeKey === b.badgeKey && d.communityId === b.communityId);
    const readableTitle = customDef?.title || b.badgeKey.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
    return {
      id: b.id,
      badgeKey: b.badgeKey,
      title: readableTitle,
      titleAr: customDef?.titleAr || readableTitle,
      icon: customDef?.icon || 'Award',
      awardedAt: b.awardedAt,
      communityName: showCommunities ? comm?.name : undefined
    };
  });

  // Strict honesty: only genuinely verified/endorsed skills appear under verifiedSkills
  const verifiedSkills =
    isSelf || user.privacy?.showSkills !== false
      ? (user.passport?.skills || [])
          .filter((s) => s.verified)
          .map((s) => ({
            name: s.name,
            endorsementsCount: s.endorsementsCount || 0,
            verificationSource: (s.verifiedByCommunityId || s.verificationSource === 'evidence_verified'
              ? 'evidence_verified'
              : 'endorsed') as 'endorsed' | 'evidence_verified'
          }))
      : [];

  const recentMilestones: PublicAchievementCardData['recentMilestones'] = [
    ...verifiedContribs.slice(0, 4).map((c) => ({
      id: c.id,
      kind: 'contribution' as const,
      title: c.title,
      date: c.createdAt || '',
      href: `/c/${encodeURIComponent(c.id)}`
    })),
    ...verifiedOutcomes.slice(0, 3).map((o) => ({
      id: o.id,
      kind: 'outcome' as const,
      title: o.objective,
      date: o.date || '',
      href: `/outcome/${encodeURIComponent(o.id)}`
    })),
    ...earnedBadges.slice(0, 3).map((b) => ({
      id: b.id,
      kind: 'badge' as const,
      title: b.title,
      date: b.awardedAt || ''
    }))
  ]
    .sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''))
    .slice(0, 8);

  const memberCommIds = new Set(
    (db.memberships || [])
      .filter((m) => m.userId === user.id && (!m.status || m.status === 'verified'))
      .map((m) => m.communityId)
  );
  const communities = showCommunities
    ? (db.communities || [])
        .filter((c) => (memberCommIds.has(c.id) || c.ownerId === user.id) && (isSelf || isCommunityPubliclyDiscoverable(c)))
        .slice(0, 8)
        .map((c) => ({ id: c.id, name: c.name, slug: c.slug, avatar: c.avatar }))
    : [];

  return {
    userId: user.id,
    displayName,
    avatar: user.avatar,
    bio,
    isPublic,
    verifiedContributionsCount: verifiedContribs.length,
    completedTasksCount,
    acceptedOffersHelpedCount,
    verifiedOutcomesCount: verifiedOutcomes.length,
    kudosReceivedCount,
    maxStreak,
    personalPortfolioCount,
    earnedBadges,
    verifiedSkills,
    recentMilestones,
    communities,
    passportUrl: `${appUrl}/p/${encodeURIComponent(user.id)}`,
    recapUrl: `${appUrl}/recap/${encodeURIComponent(user.id)}`,
    shareUrl: `${appUrl}/achievement/${encodeURIComponent(user.id)}`,
    telegramDeepLink: `https://t.me/${botUsername}?start=p_${user.id}`
  };
}

export interface PublicWeeklyRecapData {
  userId: string;
  displayName: string;
  avatar: string;
  periodStart: string;
  periodEnd: string;
  isPublic: boolean;
  metrics: {
    completedTasks: number;
    verifiedContributions: number;
    acceptedOffersHelped: number;
    checkIns: number;
    qotdAnswered: number;
    kudosReceived: number;
    badgesEarned: number;
    personalGoalsCompleted: number;
    activeCommunitiesCount: number;
    openProjectsProgressed?: number;
    skillProofsSubmitted?: number;
    relaySubmissions?: number;
    skillExchangesCompleted?: number;
    focusSprintsCompleted?: number;
  };
  highlights: {
    key: string;
    kind: 'contribution' | 'task' | 'badge' | 'goal' | 'project' | 'proof' | 'relay' | 'exchange' | 'sprint';
    title: string;
    date: string;
    href?: string;
    hiddenFromPublic?: boolean;
  }[];
  storyNote?: string;
  hiddenKeys?: string[];
  hasActivity: boolean;
  passportUrl: string;
  achievementUrl: string;
  shareUrl: string;
}

export function buildPublicWeeklyRecapData(
  db: DatabaseSchema,
  userId: string,
  appUrl: string,
  options?: { isSelf?: boolean }
): PublicWeeklyRecapData | null {
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) return null;
  const isSelf = Boolean(options?.isSelf);
  const isPublic = isPassportPubliclyVisible(user) && user.privacy?.showRecap !== false;
  if (!isPublic && !isSelf) return null;

  const endMs = Date.now();
  const startMs = endMs - 7 * 86400000;
  const inWeek = (iso?: string) => {
    const ms = Date.parse(iso || '');
    return Number.isFinite(ms) && ms >= startMs && ms <= endMs;
  };

  const weekContribs = (db.contributions || []).filter(
    (c) => c.memberId === user.id && c.reviewStatus === 'verified' && c.sharingValidity !== false && inWeek(c.createdAt)
  );
  const weekTasks = (db.tasks || []).filter(
    (t) => t.assigneeId === user.id && t.status === 'completed' && inWeek(t.createdAt)
  );
  const weekAcceptedOffers = (db.offers || []).filter(
    (o) => o.memberId === user.id && o.status === 'accepted' && inWeek(o.createdAt)
  );
  const weekCheckIns = (db.dailyCheckIns || []).filter((ci) => ci.userId === user.id && inWeek(ci.createdAt));
  const weekQotd = (db.qotdResponses || []).filter((q) => q.userId === user.id && inWeek(q.createdAt));
  const weekKudos = (db.kudosRecords || []).filter((k) => k.toUserId === user.id && inWeek(k.createdAt));
  const weekBadges = (db.earnedBadges || []).filter((b) => b.userId === user.id && inWeek(b.awardedAt));
  const weekGoalsDone = (db.personalGoals || []).filter(
    (g) => g.userId === user.id && g.status === 'completed' && inWeek(g.completedAt || g.updatedAt)
  );

  // Growth engine real weekly counts (strict privacy: non-self only sees public/non-private records)
  const weekProjects = (db.openProjects || []).filter(
    (p) =>
      p.ownerId === user.id &&
      (isSelf || p.scope === 'public') &&
      inWeek(p.updatedAt || p.createdAt)
  );
  const weekProofs = (db.skillProofs || []).filter(
    (sp) =>
      sp.userId === user.id &&
      (isSelf || sp.isPublic) &&
      inWeek(sp.updatedAt || sp.createdAt)
  );
  const weekRelaySubs = (db.relayChallenges || []).flatMap((ch) =>
    (ch.submissions || [])
      .filter((s) => s.userId === user.id && (isSelf || ch.scope === 'public') && inWeek(s.createdAt))
      .map((s) => ({ challengeId: ch.id, subId: s.id, title: ch.title, summary: s.summary, date: s.createdAt }))
  );
  const weekExchangesDone = (db.skillExchangeMatches || []).filter(
    (m) =>
      (m.initiatorId === user.id || m.recipientId === user.id) &&
      m.status === 'completed' &&
      inWeek(m.completedAt || m.updatedAt)
  );
  const weekFocusSprints = (db.focusSprints || []).filter(
    (fs) =>
      (fs.hostUserId === user.id || fs.participantIds.includes(user.id)) &&
      fs.status === 'completed' &&
      (isSelf || fs.scope === 'public') &&
      inWeek(fs.outcomesByUser?.[user.id]?.completedAt || fs.startedAt)
  );

  const activeCommIds = new Set<string>();
  weekContribs.forEach((c) => activeCommIds.add(c.communityId));
  weekTasks.forEach((t) => activeCommIds.add(t.communityId));
  weekCheckIns.forEach((ci) => activeCommIds.add(ci.communityId));
  weekQotd.forEach((q) => activeCommIds.add(q.communityId));
  weekAcceptedOffers.forEach((o) => activeCommIds.add(o.communityId));

  const hiddenSet = new Set<string>(
    Array.isArray(user.privacy?.weeklyStoryHiddenKeys) ? user.privacy!.weeklyStoryHiddenKeys! : []
  );

  const showCommunities = isSelf || user.privacy?.showCommunities !== false;
  const rawHighlights: PublicWeeklyRecapData['highlights'] = [
    ...weekContribs.slice(0, 4).map((c) => ({
      key: `contribution:${c.id}`,
      kind: 'contribution' as const,
      title: c.title,
      date: c.createdAt || '',
      href: `/c/${encodeURIComponent(c.id)}`
    })),
    ...weekTasks.slice(0, 3).map((t) => ({
      key: `task:${t.id}`,
      kind: 'task' as const,
      title: t.title,
      date: t.createdAt || ''
    })),
    ...weekBadges.slice(0, 3).map((b) => ({
      key: `badge:${b.id || b.badgeKey}`,
      kind: 'badge' as const,
      title: b.badgeKey.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase()),
      date: b.awardedAt || ''
    })),
    ...weekProjects.slice(0, 3).map((p) => ({
      key: `project:${p.id}`,
      kind: 'project' as const,
      title: p.title,
      date: p.updatedAt || p.createdAt || '',
      href: p.scope === 'public' ? `/project/${encodeURIComponent(p.id)}` : undefined
    })),
    ...weekProofs.slice(0, 3).map((sp) => ({
      key: `proof:${sp.id}`,
      kind: 'proof' as const,
      title: sp.title,
      date: sp.updatedAt || sp.createdAt || '',
      href: sp.isPublic ? `/proof/${encodeURIComponent(sp.id)}` : undefined
    })),
    ...weekRelaySubs.slice(0, 2).map((rs) => ({
      key: `relay:${rs.challengeId}:${rs.subId || rs.date}`,
      kind: 'relay' as const,
      title: rs.title,
      date: rs.date || '',
      href: `/relay/${encodeURIComponent(rs.challengeId)}`
    })),
    ...weekFocusSprints.slice(0, 2).map((fs) => ({
      key: `sprint:${fs.id}`,
      kind: 'sprint' as const,
      title: fs.title,
      date: fs.outcomesByUser?.[user.id]?.completedAt || fs.startedAt || ''
    })),
    ...(isSelf
      ? weekGoalsDone.slice(0, 3).map((g) => ({
          key: `goal:${g.id}`,
          kind: 'goal' as const,
          title: g.title,
          date: g.completedAt || g.updatedAt || ''
        }))
      : [])
  ];

  const highlights = rawHighlights
    .filter((h) => isSelf || !hiddenSet.has(h.key))
    .map((h) => (isSelf ? { ...h, hiddenFromPublic: hiddenSet.has(h.key) } : h))
    .sort((a, b) => Date.parse(b.date || '') - Date.parse(a.date || ''))
    .slice(0, 16);

  const totalActions =
    weekTasks.length +
    weekContribs.length +
    weekAcceptedOffers.length +
    weekCheckIns.length +
    weekQotd.length +
    weekKudos.length +
    weekBadges.length +
    weekProjects.length +
    weekProofs.length +
    weekRelaySubs.length +
    weekExchangesDone.length +
    weekFocusSprints.length +
    (isSelf ? weekGoalsDone.length : 0);

  const rawNote = typeof user.privacy?.weeklyStoryNote === 'string' ? user.privacy.weeklyStoryNote.trim() : '';

  return {
    userId: user.id,
    displayName: user.passport?.displayName || user.name,
    avatar: user.avatar,
    periodStart: new Date(startMs).toISOString(),
    periodEnd: new Date(endMs).toISOString(),
    isPublic,
    metrics: {
      completedTasks: weekTasks.length,
      verifiedContributions: weekContribs.length,
      acceptedOffersHelped: weekAcceptedOffers.length,
      checkIns: weekCheckIns.length,
      qotdAnswered: weekQotd.length,
      kudosReceived: weekKudos.length,
      badgesEarned: weekBadges.length,
      personalGoalsCompleted: isSelf ? weekGoalsDone.length : 0,
      activeCommunitiesCount: showCommunities ? activeCommIds.size : 0,
      openProjectsProgressed: weekProjects.length,
      skillProofsSubmitted: weekProofs.length,
      relaySubmissions: weekRelaySubs.length,
      skillExchangesCompleted: weekExchangesDone.length,
      focusSprintsCompleted: weekFocusSprints.length
    },
    highlights,
    ...(rawNote ? { storyNote: rawNote } : {}),
    ...(isSelf ? { hiddenKeys: Array.from(hiddenSet) } : {}),
    hasActivity: totalActions > 0,
    passportUrl: `${appUrl}/p/${encodeURIComponent(user.id)}`,
    achievementUrl: `${appUrl}/achievement/${encodeURIComponent(user.id)}`,
    shareUrl: `${appUrl}/recap/${encodeURIComponent(user.id)}`
  };
}
