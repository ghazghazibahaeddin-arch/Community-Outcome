// Community OS — Community Experience & Gamification Domain Engine
import crypto from 'crypto';
import {
  BadgeCriteriaType,
  ChallengeMetric,
  ChallengeMode,
  ChallengeParticipant,
  ChallengeSchedule,
  Community,
  CommunityChallenge,
  CommunityExperienceSettings,
  CommunityExperienceState,
  CommunityTeam,
  CustomBadgeDefinition,
  DailyCheckIn,
  DailyQuestCompletion,
  EarnedBadge,
  KudosCategory,
  KudosLinkedEntityType,
  KudosRecord,
  LeaderboardEntrySummary,
  MeetMatch,
  MemberExperiencePreference,
  QuestionPrompt,
  QuestionResponse,
  SmallWinRecord,
  User
} from '@/lib/types';
import { getDatabase, isMembershipActive, saveDatabase } from '@/lib/db/store';
import { getCommunityEntitlements, verifyCommunityEntitlement } from '@/lib/services/subscriptionService';
import { getUserRoleInCommunity } from '@/lib/services/auth';

export interface CoreBadgeSpec {
  badgeKey: string;
  title: string;
  titleAr: string;
  description: string;
  descriptionAr: string;
  icon: string;
  criteriaType: BadgeCriteriaType;
}

export const CORE_BADGE_CATALOG: CoreBadgeSpec[] = [
  {
    badgeKey: 'first_checkin',
    title: 'Day One Show-Up',
    titleAr: 'الحضور الأول',
    description: 'Completed your first daily community check-in.',
    descriptionAr: 'أتممت أول تسجيل حضور يومي في المجتمع.',
    icon: 'CalendarCheck',
    criteriaType: 'first_checkin'
  },
  {
    badgeKey: 'streak_3',
    title: 'Steady Rhythm (3d)',
    titleAr: 'إيقاع ثابت (3 أيام)',
    description: 'Checked in 3 consecutive days in this community.',
    descriptionAr: 'سجلت حضورك 3 أيام متتالية في هذا المجتمع.',
    icon: 'Flame',
    criteriaType: 'streak_3'
  },
  {
    badgeKey: 'streak_7',
    title: 'Week Steward (7d)',
    titleAr: 'راعي الأسبوع (7 أيام)',
    description: 'Maintained a 7-day verified check-in streak.',
    descriptionAr: 'حافظت على سلسلة حضور لمدة 7 أيام متتالية.',
    icon: 'Zap',
    criteriaType: 'streak_7'
  },
  {
    badgeKey: 'first_verified_contribution',
    title: 'Verified Builder',
    titleAr: 'مساهم موثق',
    description: 'Had at least 1 contribution verified with evidence.',
    descriptionAr: 'تم توثيق واعتماد أول مساهمة لك بدليل فعلي.',
    icon: 'ShieldCheck',
    criteriaType: 'first_verified_contribution'
  },
  {
    badgeKey: 'five_verified_contributions',
    title: 'Outcome Pillar',
    titleAr: 'ركيزة المخرجات',
    description: 'Reached 5 peer-verified contributions in this community.',
    descriptionAr: 'أتممت 5 مساهمات موثقة في هذا المجتمع.',
    icon: 'Award',
    criteriaType: 'five_verified_contributions'
  },
  {
    badgeKey: 'task_finisher',
    title: 'Quest Finisher',
    titleAr: 'منجز المهام',
    description: 'Completed 2 assigned QuestLoop deliverables.',
    descriptionAr: 'أكملت مهمتين من مهام المجتمع بنجاح.',
    icon: 'CheckCircle2',
    criteriaType: 'task_finisher'
  },
  {
    badgeKey: 'helper_offers_3',
    title: 'Community Ally',
    titleAr: 'حليف المساعدة',
    description: 'Had 3 NeedSignal assistance offers accepted.',
    descriptionAr: 'تم قبول 3 عروض مساعدة قدمتها للأعضاء.',
    icon: 'HandHeart',
    criteriaType: 'helper_offers_3'
  },
  {
    badgeKey: 'kudos_giver_3',
    title: 'Gratitude Catalyst',
    titleAr: 'محفّز الامتنان',
    description: 'Sent 3 verified Kudos linked to real member contributions.',
    descriptionAr: 'أرسلت 3 بطاقات شكر مرتبطة بمساهمات حقيقية.',
    icon: 'Heart',
    criteriaType: 'kudos_giver_3'
  },
  {
    badgeKey: 'kudos_receiver_5',
    title: 'Trusted Peer',
    titleAr: 'شريك موثوق',
    description: 'Received 5 verified peer Kudos for helpful work.',
    descriptionAr: 'تلقيت 5 بطاقات شكر موثقة من أعضاء المجتمع.',
    icon: 'Sparkles',
    criteriaType: 'kudos_receiver_5'
  },
  {
    badgeKey: 'qotd_regular_5',
    title: 'Dialogue Contributor',
    titleAr: 'مشارك الحوار',
    description: 'Answered 5 Question of the Day prompts.',
    descriptionAr: 'شاركت في الإجابة عن 5 أسئلة يومية للمجتمع.',
    icon: 'MessageSquare',
    criteriaType: 'qotd_regular_5'
  }
];

const CURATED_QOTD_BANK: Array<{ prompt: string; promptAr: string }> = [
  {
    prompt: 'What bottleneck or small win did you unlock this week, and what helped most?',
    promptAr: 'ما التحدي أو الإنجاز الصغير الذي تجاوزته هذا الأسبوع وما الذي ساعدك أكثر؟'
  },
  {
    prompt: 'Which community workflow or guide could be simplified in 15 minutes today?',
    promptAr: 'ما الإجراء أو الدليل في المجتمع الذي يمكن تبسيطه في 15 دقيقة اليوم؟'
  },
  {
    prompt: 'What skill are you currently practicing that another member could pair with you on?',
    promptAr: 'ما المهارة التي تطورها حالياً ويمكن لعضو آخر التعاون معك فيها؟'
  },
  {
    prompt: 'Give a shout-out to one resource, tool, or peer feedback that improved your last deliverable.',
    promptAr: 'اذكر مصدراً أو أداة أو ملاحظة من زميل حسّنت من جودة عملك الأخير.'
  },
  {
    prompt: 'What concrete milestone do you want to finish before the end of this week?',
    promptAr: 'ما الإنجاز المحدد الذي تستهدف إنهاءه قبل نهاية هذا الأسبوع؟'
  },
  {
    prompt: 'Where could someone with 30 minutes of spare time help your current task today?',
    promptAr: 'كيف يمكن لعضو لديه 30 دقيقة أن يساعدك في مهمتك الحالية اليوم؟'
  },
  {
    prompt: 'What lesson from your recent project is worth saving in Community Memory?',
    promptAr: 'ما الدرس المستفاد من مشروعك الأخير والذي يستحق حفظه في ذاكرة المجتمع؟'
  }
];

function safeRandomId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function getCommunityExperienceSettings(communityId: string): CommunityExperienceSettings {
  const db = getDatabase();
  if (!db.experienceSettings) db.experienceSettings = [];
  const existing = db.experienceSettings.find((s) => s.communityId === communityId);
  if (existing) {
    return {
      ...existing,
      timezone: isValidTimeZone(existing.timezone) ? existing.timezone : 'UTC'
    };
  }
  return {
    id: `expset_${communityId}`,
    communityId,
    enabled: true,
    timezone: 'UTC',
    enableCheckIn: true,
    enableDailyQuest: true,
    enableLeaderboard: true,
    defaultLeaderboardOptIn: false,
    enableChallenges: true,
    enableBadges: true,
    enableTeamCompetitions: true,
    enableKudos: true,
    enableMeetSomeone: true,
    enableQotd: true,
    skillOfTheWeek: '',
    skillOfTheWeekReason: '',
    activeQotdPrompt: '',
    activeQotdPromptAr: '',
    featuredMemoryIds: [],
    updatedAt: new Date(0).toISOString()
  };
}

export function getCommunityDateKey(timezone = 'UTC', now: Date = new Date()): string {
  const tz = isValidTimeZone(timezone) ? timezone : 'UTC';
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(now);
    const y = parts.find((p) => p.type === 'year')?.value || String(now.getUTCFullYear());
    const m = parts.find((p) => p.type === 'month')?.value || String(now.getUTCMonth() + 1).padStart(2, '0');
    const d = parts.find((p) => p.type === 'day')?.value || String(now.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map((n) => Number(n));
  if (!y || !m || !d) return dateKey;
  const prevMs = Date.UTC(y, m - 1, d) - 86400_000;
  return new Date(prevMs).toISOString().slice(0, 10);
}

export function getCommunityWeekBounds(timezone = 'UTC', now: Date = new Date()): {
  weekKey: string;
  weekStartKey: string;
  weekStartMs: number;
} {
  const todayKey = getCommunityDateKey(timezone, now);
  const [y, m, d] = todayKey.split('-').map((n) => Number(n));
  const todayUtc = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = todayUtc.getUTCDay(); // 0=Sun .. 6=Sat
  const daysSinceMonday = (dayOfWeek + 6) % 7;
  const mondayUtc = new Date(todayUtc.getTime() - daysSinceMonday * 86400_000);
  const weekStartKey = mondayUtc.toISOString().slice(0, 10);
  // ISO week number from Thursday of current week
  const thursday = new Date(mondayUtc.getTime() + 3 * 86400_000);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86400_000 + 1) / 7);
  return {
    weekKey: `${thursday.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`,
    weekStartKey,
    weekStartMs: mondayUtc.getTime()
  };
}

function isCommunityActiveUser(communityId: string, userId: string): boolean {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  if (!comm) return false;
  if (comm.ownerId === userId) return true;
  const mem = (db.memberships || []).find((m) => m.communityId === communityId && m.userId === userId);
  return isMembershipActive(mem);
}

function getCommunityActiveUsers(communityId: string): User[] {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  if (!comm) return [];
  const activeIds = new Set<string>([comm.ownerId]);
  for (const m of db.memberships || []) {
    if (m.communityId === communityId && isMembershipActive(m)) {
      activeIds.add(m.userId);
    }
  }
  return (db.users || []).filter((u) => activeIds.has(u.id));
}

export function getMemberExperiencePref(communityId: string, userId: string): MemberExperiencePreference {
  const db = getDatabase();
  if (!db.memberExperiencePrefs) db.memberExperiencePrefs = [];
  const settings = getCommunityExperienceSettings(communityId);
  const existing = db.memberExperiencePrefs.find(
    (p) => p.communityId === communityId && p.userId === userId
  );
  if (existing) return existing;
  return {
    id: `mexp_${communityId}_${userId}`,
    communityId,
    userId,
    leaderboardOptIn: Boolean(settings.defaultLeaderboardOptIn),
    meetSomeoneOptIn: false,
    publicCardsOptIn: true,
    preferredTopics: [],
    updatedAt: new Date(0).toISOString()
  };
}

export function updateMemberExperiencePreferences(params: {
  communityId: string;
  userId: string;
  leaderboardOptIn?: boolean;
  meetSomeoneOptIn?: boolean;
  publicCardsOptIn?: boolean;
  preferredTopics?: string[];
}): { ok: true; preferences: MemberExperiencePreference } | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.userId)) {
    return { ok: false, error: 'Active community membership is required.' };
  }
  const db = getDatabase();
  if (!db.memberExperiencePrefs) db.memberExperiencePrefs = [];
  const existingIdx = db.memberExperiencePrefs.findIndex(
    (p) => p.communityId === params.communityId && p.userId === params.userId
  );
  const current = getMemberExperiencePref(params.communityId, params.userId);
  const next: MemberExperiencePreference = {
    ...current,
    leaderboardOptIn:
      typeof params.leaderboardOptIn === 'boolean' ? params.leaderboardOptIn : current.leaderboardOptIn,
    meetSomeoneOptIn:
      typeof params.meetSomeoneOptIn === 'boolean' ? params.meetSomeoneOptIn : current.meetSomeoneOptIn,
    publicCardsOptIn:
      typeof params.publicCardsOptIn === 'boolean' ? params.publicCardsOptIn : current.publicCardsOptIn,
    preferredTopics: Array.isArray(params.preferredTopics)
      ? params.preferredTopics.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
      : current.preferredTopics,
    updatedAt: new Date().toISOString()
  };
  if (existingIdx >= 0) {
    db.memberExperiencePrefs[existingIdx] = next;
  } else {
    db.memberExperiencePrefs.push(next);
  }
  saveDatabase(db);
  return { ok: true, preferences: next };
}

export function getOrCreateTodaysQotd(communityId: string, now: Date = new Date()): QuestionPrompt {
  const db = getDatabase();
  if (!db.qotdPrompts) db.qotdPrompts = [];
  const settings = getCommunityExperienceSettings(communityId);
  const dateKey = getCommunityDateKey(settings.timezone, now);
  const existing = db.qotdPrompts.find((p) => p.communityId === communityId && p.dateKey === dateKey);

  // If owner configured a custom prompt, keep it in sync cleanly
  if (settings.activeQotdPrompt?.trim()) {
    if (existing) {
      if (
        existing.prompt !== settings.activeQotdPrompt.trim() ||
        (settings.activeQotdPromptAr || '') !== (existing.promptAr || '')
      ) {
        existing.prompt = settings.activeQotdPrompt.trim();
        existing.promptAr = settings.activeQotdPromptAr?.trim() || existing.promptAr;
        saveDatabase(db);
      }
      return existing;
    }
    const comm = db.communities.find((c) => c.id === communityId);
    const created: QuestionPrompt = {
      id: `qotd_${communityId}_${dateKey}`,
      communityId,
      dateKey,
      prompt: settings.activeQotdPrompt.trim(),
      promptAr: settings.activeQotdPromptAr?.trim() || undefined,
      createdBy: comm?.ownerId || 'system',
      createdAt: now.toISOString()
    };
    db.qotdPrompts.push(created);
    saveDatabase(db);
    return created;
  }

  if (existing) return existing;

  // Deterministic curated prompt selection by dateKey + communityId hash
  let hash = 0;
  const seedStr = `${communityId}:${dateKey}`;
  for (let i = 0; i < seedStr.length; i++) {
    hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  const picked = CURATED_QOTD_BANK[hash % CURATED_QOTD_BANK.length];
  const created: QuestionPrompt = {
    id: `qotd_${communityId}_${dateKey}`,
    communityId,
    dateKey,
    prompt: picked.prompt,
    promptAr: picked.promptAr,
    createdBy: 'system',
    createdAt: now.toISOString()
  };
  return created;
}

function getMemberVerifiedCountsForBadges(communityId: string, userId: string) {
  const db = getDatabase();
  const checkIns = (db.dailyCheckIns || []).filter(
    (c) => c.communityId === communityId && c.userId === userId
  );
  const maxStreak = checkIns.reduce((max, c) => Math.max(max, c.longestStreak || c.streakCount || 0), 0);
  const verifiedContribs = (db.contributions || []).filter(
    (c) => c.communityId === communityId && c.memberId === userId && c.reviewStatus === 'verified'
  ).length;
  const completedTasks = (db.tasks || []).filter(
    (t) => t.communityId === communityId && t.assigneeId === userId && t.status === 'completed'
  ).length;
  const acceptedOffers = (db.offers || []).filter((o) => {
    if (o.memberId !== userId || o.status !== 'accepted') return false;
    const req = (db.requests || []).find((r) => r.id === o.requestId);
    return req?.communityId === communityId;
  }).length;
  const kudosGiven = (db.kudosRecords || []).filter(
    (k) => k.communityId === communityId && k.fromUserId === userId
  ).length;
  const kudosReceived = (db.kudosRecords || []).filter(
    (k) => k.communityId === communityId && k.toUserId === userId
  ).length;
  const qotdAnswered = (db.qotdResponses || []).filter(
    (r) => r.communityId === communityId && r.userId === userId
  ).length;

  return {
    checkInsCount: checkIns.length,
    maxStreak,
    verifiedContribs,
    completedTasks,
    acceptedOffers,
    kudosGiven,
    kudosReceived,
    qotdAnswered
  };
}

function doesCriteriaQualify(
  criteriaType: BadgeCriteriaType,
  stats: ReturnType<typeof getMemberVerifiedCountsForBadges>,
  threshold?: number
): boolean {
  const th = typeof threshold === 'number' && threshold > 0 ? threshold : undefined;
  switch (criteriaType) {
    case 'first_checkin':
      return stats.checkInsCount >= (th || 1);
    case 'streak_3':
      return stats.maxStreak >= (th || 3);
    case 'streak_7':
      return stats.maxStreak >= (th || 7);
    case 'first_verified_contribution':
      return stats.verifiedContribs >= (th || 1);
    case 'five_verified_contributions':
      return stats.verifiedContribs >= (th || 5);
    case 'task_finisher':
      return stats.completedTasks >= (th || 2);
    case 'helper_offers_3':
      return stats.acceptedOffers >= (th || 3);
    case 'kudos_giver_3':
      return stats.kudosGiven >= (th || 3);
    case 'kudos_receiver_5':
      return stats.kudosReceived >= (th || 5);
    case 'qotd_regular_5':
      return stats.qotdAnswered >= (th || 5);
    default:
      return false;
  }
}

/**
 * Strictly idempotent badge evaluator. Never awards duplicate (communityId, userId, badgeKey).
 * Preserves all historical earned badges even after Pro downgrade.
 */
export function evaluateAndAwardBadges(communityId: string, userId: string): EarnedBadge[] {
  const settings = getCommunityExperienceSettings(communityId);
  if (!settings.enabled || !settings.enableBadges) return [];
  if (!isCommunityActiveUser(communityId, userId)) return [];

  const db = getDatabase();
  if (!db.earnedBadges) db.earnedBadges = [];
  if (!db.customBadges) db.customBadges = [];

  const stats = getMemberVerifiedCountsForBadges(communityId, userId);
  const existingKeys = new Set(
    db.earnedBadges
      .filter((b) => b.communityId === communityId && b.userId === userId)
      .map((b) => b.badgeKey)
  );

  const newlyAwarded: EarnedBadge[] = [];
  const nowIso = new Date().toISOString();

  for (const spec of CORE_BADGE_CATALOG) {
    if (existingKeys.has(spec.badgeKey)) continue;
    if (doesCriteriaQualify(spec.criteriaType, stats)) {
      const badge: EarnedBadge = {
        id: safeRandomId('ebdg'),
        communityId,
        userId,
        badgeKey: spec.badgeKey,
        title: spec.title,
        titleAr: spec.titleAr,
        description: spec.description,
        descriptionAr: spec.descriptionAr,
        icon: spec.icon,
        criteriaType: spec.criteriaType,
        tierSource: 'core',
        awardedAt: nowIso
      };
      db.earnedBadges.push(badge);
      existingKeys.add(spec.badgeKey);
      newlyAwarded.push(badge);
    }
  }

  // Evaluate active custom badges defined while Pro was active (never evaluates auto-award if manual)
  const customDefs = db.customBadges.filter((b) => b.communityId === communityId && b.isActive);
  for (const def of customDefs) {
    if (existingKeys.has(def.badgeKey)) continue;
    if (def.criteriaType !== 'manual_award' && doesCriteriaQualify(def.criteriaType, stats, def.threshold)) {
      const badge: EarnedBadge = {
        id: safeRandomId('ebdg'),
        communityId,
        userId,
        badgeKey: def.badgeKey,
        title: def.title,
        titleAr: def.titleAr,
        description: def.description,
        descriptionAr: def.descriptionAr,
        icon: def.icon,
        criteriaType: def.criteriaType,
        tierSource: 'custom_pro',
        awardedAt: nowIso
      };
      db.earnedBadges.push(badge);
      existingKeys.add(def.badgeKey);
      newlyAwarded.push(badge);
    }
  }

  if (newlyAwarded.length > 0) {
    if (!db.notifications) db.notifications = [];
    for (const badge of newlyAwarded) {
      db.notifications.unshift({
        id: safeRandomId('ntf_bdg'),
        userId,
        communityId,
        title: `Achievement Unlocked: ${badge.title}`,
        message: badge.description,
        linkUrl: '/?tab=member',
        type: 'review',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      });
    }
    saveDatabase(db);
  }

  return newlyAwarded;
}

export function performDailyCheckIn(params: {
  communityId: string;
  userId: string;
  note?: string;
  now?: Date;
}):
  | {
      ok: true;
      alreadyCheckedIn: boolean;
      checkIn: DailyCheckIn;
      newlyEarnedBadges: EarnedBadge[];
    }
  | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.userId)) {
    return { ok: false, error: 'Active verified membership in this community is required.' };
  }
  const settings = getCommunityExperienceSettings(params.communityId);
  if (!settings.enabled || !settings.enableCheckIn) {
    return { ok: false, error: 'Daily check-in is disabled for this community.' };
  }

  const db = getDatabase();
  if (!db.dailyCheckIns) db.dailyCheckIns = [];
  const now = params.now || new Date();
  const dateKey = getCommunityDateKey(settings.timezone, now);

  const existing = db.dailyCheckIns.find(
    (c) => c.communityId === params.communityId && c.userId === params.userId && c.dateKey === dateKey
  );
  if (existing) {
    return { ok: true, alreadyCheckedIn: true, checkIn: existing, newlyEarnedBadges: [] };
  }

  const prevDateKey = getPreviousDateKey(dateKey);
  const userCheckIns = db.dailyCheckIns
    .filter((c) => c.communityId === params.communityId && c.userId === params.userId)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));

  const yesterday = userCheckIns.find((c) => c.dateKey === prevDateKey);
  const prevLongest = userCheckIns.reduce((m, c) => Math.max(m, c.longestStreak || c.streakCount || 0), 0);
  const streakCount = yesterday ? (yesterday.streakCount || 1) + 1 : 1;
  const longestStreak = Math.max(prevLongest, streakCount);

  const cleanNote = params.note ? String(params.note).trim().slice(0, 180) : undefined;
  const checkIn: DailyCheckIn = {
    id: safeRandomId('chk'),
    communityId: params.communityId,
    userId: params.userId,
    dateKey,
    streakCount,
    longestStreak,
    note: cleanNote || undefined,
    createdAt: now.toISOString()
  };
  db.dailyCheckIns.push(checkIn);
  saveDatabase(db);

  const newlyEarnedBadges = evaluateAndAwardBadges(params.communityId, params.userId);
  return { ok: true, alreadyCheckedIn: false, checkIn, newlyEarnedBadges };
}

export function getTodaysQuestSummary(communityId: string, userId: string, now: Date = new Date()) {
  const db = getDatabase();
  const settings = getCommunityExperienceSettings(communityId);
  const dateKey = getCommunityDateKey(settings.timezone, now);
  const existingCompletion = (db.dailyQuestCompletions || []).find(
    (q) => q.communityId === communityId && q.userId === userId && q.dateKey === dateKey
  );

  const openTask = (db.tasks || []).find(
    (t) => t.communityId === communityId && t.status === 'todo' && !t.assigneeId
  );
  const openRequest = (db.requests || []).find(
    (r) =>
      r.communityId === communityId &&
      (r.status === 'open' || r.status === 'receiving_offers') &&
      r.creatorId !== userId
  );

  const checkedInToday = (db.dailyCheckIns || []).some(
    (c) => c.communityId === communityId && c.userId === userId && c.dateKey === dateKey
  );
  const answeredQotdToday = (db.qotdResponses || []).some(
    (r) => r.communityId === communityId && r.userId === userId && r.dateKey === dateKey
  );
  const submittedContribToday = (db.contributions || []).find(
    (c) =>
      c.communityId === communityId &&
      c.memberId === userId &&
      getCommunityDateKey(settings.timezone, new Date(c.submissionDate)) === dateKey
  );
  const claimedOrDoneTaskToday = (db.tasks || []).find(
    (t) =>
      t.communityId === communityId &&
      t.assigneeId === userId &&
      (t.status === 'in_progress' || t.status === 'completed')
  );
  const offeredToday = (db.offers || []).find((o) => {
    if (o.memberId !== userId) return false;
    const req = (db.requests || []).find((r) => r.id === o.requestId);
    if (req?.communityId !== communityId) return false;
    return getCommunityDateKey(settings.timezone, new Date(o.createdAt)) === dateKey;
  });

  if (openTask) {
    const autoEligible = Boolean(submittedContribToday || claimedOrDoneTaskToday);
    return {
      questKey: `quest_task_${dateKey}`,
      title: `Claim or advance an open QuestLoop task: "${openTask.title}"`,
      titleAr: `احجز أو تقدّم في مهمة مفتوحة: "${openTask.title}"`,
      description: 'Pick an unclaimed task in QuestLoop or submit evidence for an active deliverable.',
      descriptionAr: 'تولَّ مهمة غير محجوزة في QuestLoop أو قدّم دليلاً لإنجاز مهمة نشطة.',
      linkedEntityType: 'task' as const,
      linkedEntityId: openTask.id,
      completed: Boolean(existingCompletion),
      verifiedAt: existingCompletion?.verifiedAt,
      autoEligible
    };
  }

  if (openRequest) {
    const autoEligible = Boolean(offeredToday || submittedContribToday);
    return {
      questKey: `quest_offer_${dateKey}`,
      title: `Support an open NeedSignal request: "${openRequest.title}"`,
      titleAr: `ساعد في طلب مفتوح: "${openRequest.title}"`,
      description: 'Submit a structured assistance offer on Help Radar or verify a peer deliverable.',
      descriptionAr: 'قدّم عرض مساعدة منظم في رادار المساعدة أو وثّق مساهمة.',
      linkedEntityType: 'offer' as const,
      linkedEntityId: openRequest.id,
      completed: Boolean(existingCompletion),
      verifiedAt: existingCompletion?.verifiedAt,
      autoEligible
    };
  }

  const autoEligible = checkedInToday && answeredQotdToday;
  return {
    questKey: `quest_reflect_${dateKey}`,
    title: 'Daily Check-In + Answer Question of the Day',
    titleAr: 'الحضور اليومي + إجابة سؤال اليوم',
    description: 'Check in once today and share one thoughtful answer to the community QOTD.',
    descriptionAr: 'سجّل حضورك اليوم وشارك بإجابة مفيدة على سؤال اليوم.',
    linkedEntityType: 'qotd' as const,
    linkedEntityId: undefined,
    completed: Boolean(existingCompletion),
    verifiedAt: existingCompletion?.verifiedAt,
    autoEligible
  };
}

export function completeDailyQuest(params: {
  communityId: string;
  userId: string;
  now?: Date;
}):
  | { ok: true; alreadyCompleted: boolean; completion: DailyQuestCompletion; newlyEarnedBadges: EarnedBadge[] }
  | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.userId)) {
    return { ok: false, error: 'Active community membership is required.' };
  }
  const settings = getCommunityExperienceSettings(params.communityId);
  if (!settings.enabled || !settings.enableDailyQuest) {
    return { ok: false, error: 'Daily Mini Quest is disabled for this community.' };
  }

  const db = getDatabase();
  if (!db.dailyQuestCompletions) db.dailyQuestCompletions = [];
  const now = params.now || new Date();
  const dateKey = getCommunityDateKey(settings.timezone, now);

  const existing = db.dailyQuestCompletions.find(
    (q) => q.communityId === params.communityId && q.userId === params.userId && q.dateKey === dateKey
  );
  if (existing) {
    return { ok: true, alreadyCompleted: true, completion: existing, newlyEarnedBadges: [] };
  }

  const summary = getTodaysQuestSummary(params.communityId, params.userId, now);
  if (!summary.autoEligible) {
    return {
      ok: false,
      error:
        summary.linkedEntityType === 'task'
          ? 'Complete the quest action first: claim a QuestLoop task or log a contribution today.'
          : summary.linkedEntityType === 'offer'
            ? 'Complete the quest action first: submit a Help Radar offer or log a contribution today.'
            : 'Complete both Daily Check-In and Question of the Day first to verify today’s mini quest.'
    };
  }

  const completion: DailyQuestCompletion = {
    id: safeRandomId('dqc'),
    communityId: params.communityId,
    userId: params.userId,
    dateKey,
    questKey: summary.questKey,
    questTitle: summary.title,
    questTitleAr: summary.titleAr,
    linkedEntityType: summary.linkedEntityType,
    linkedEntityId: summary.linkedEntityId,
    verifiedAt: now.toISOString()
  };
  db.dailyQuestCompletions.push(completion);
  saveDatabase(db);

  const newlyEarnedBadges = evaluateAndAwardBadges(params.communityId, params.userId);
  return { ok: true, alreadyCompleted: false, completion, newlyEarnedBadges };
}

export function submitQotdAnswer(params: {
  communityId: string;
  userId: string;
  answer: string;
  now?: Date;
}):
  | { ok: true; response: QuestionResponse; newlyEarnedBadges: EarnedBadge[] }
  | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.userId)) {
    return { ok: false, error: 'Active community membership is required.' };
  }
  const settings = getCommunityExperienceSettings(params.communityId);
  if (!settings.enabled || !settings.enableQotd) {
    return { ok: false, error: 'Question of the Day is disabled for this community.' };
  }
  const cleanAnswer = String(params.answer || '').trim();
  if (cleanAnswer.length < 4 || cleanAnswer.length > 600) {
    return { ok: false, error: 'Please write an answer between 4 and 600 characters.' };
  }

  const db = getDatabase();
  if (!db.qotdResponses) db.qotdResponses = [];
  if (!db.qotdPrompts) db.qotdPrompts = [];
  const now = params.now || new Date();
  const prompt = getOrCreateTodaysQotd(params.communityId, now);
  if (!db.qotdPrompts.some((p) => p.id === prompt.id)) {
    db.qotdPrompts.push(prompt);
  }

  const already = db.qotdResponses.find(
    (r) => r.communityId === params.communityId && r.userId === params.userId && r.dateKey === prompt.dateKey
  );
  if (already) {
    return { ok: false, error: 'You have already answered today’s Question of the Day.' };
  }

  const response: QuestionResponse = {
    id: safeRandomId('qans'),
    communityId: params.communityId,
    promptId: prompt.id,
    dateKey: prompt.dateKey,
    userId: params.userId,
    answer: cleanAnswer,
    createdAt: now.toISOString()
  };
  db.qotdResponses.unshift(response);
  saveDatabase(db);

  const newlyEarnedBadges = evaluateAndAwardBadges(params.communityId, params.userId);
  return { ok: true, response, newlyEarnedBadges };
}

export function resolveLinkableWorkEntity(params: {
  communityId: string;
  linkedEntityType: KudosLinkedEntityType;
  linkedEntityId: string;
}): { ok: true; title: string; participantIds: string[] } | { ok: false; error: string } {
  const db = getDatabase();
  const cid = params.communityId;
  const eid = params.linkedEntityId;

  switch (params.linkedEntityType) {
    case 'contribution': {
      const c = (db.contributions || []).find((x) => x.id === eid && x.communityId === cid);
      if (!c) return { ok: false, error: 'Linked contribution was not found in this community.' };
      return { ok: true, title: c.title, participantIds: [c.memberId, c.reviewerId || ''].filter(Boolean) };
    }
    case 'task': {
      const t = (db.tasks || []).find((x) => x.id === eid && x.communityId === cid);
      if (!t) return { ok: false, error: 'Linked task was not found in this community.' };
      const req = t.requestId ? (db.requests || []).find((r) => r.id === t.requestId && r.communityId === cid) : null;
      const ids = [t.assigneeId || '', req?.creatorId || ''].filter(Boolean);
      return { ok: true, title: t.title, participantIds: ids };
    }
    case 'request': {
      const r = (db.requests || []).find((x) => x.id === eid && x.communityId === cid);
      if (!r) return { ok: false, error: 'Linked request was not found in this community.' };
      const helperIds = (db.offers || [])
        .filter((o) => o.requestId === r.id)
        .map((o) => o.memberId);
      return { ok: true, title: r.title, participantIds: [r.creatorId, ...helperIds] };
    }
    case 'offer': {
      const o = (db.offers || []).find((x) => x.id === eid);
      const r = o ? (db.requests || []).find((req) => req.id === o.requestId && req.communityId === cid) : null;
      if (!o || !r) return { ok: false, error: 'Linked offer was not found in this community.' };
      return { ok: true, title: `Help on: ${r.title}`, participantIds: [o.memberId, r.creatorId] };
    }
    case 'outcome': {
      const out = (db.outcomes || []).find((x) => x.id === eid && x.communityId === cid);
      if (!out) return { ok: false, error: 'Linked outcome was not found in this community.' };
      return { ok: true, title: out.objective, participantIds: out.participatingMemberIds || [] };
    }
    default:
      return { ok: false, error: 'Unsupported entity type for Kudos.' };
  }
}

export function giveMemberKudos(params: {
  communityId: string;
  fromUserId: string;
  toUserId: string;
  linkedEntityType: KudosLinkedEntityType;
  linkedEntityId: string;
  category: KudosCategory;
  message: string;
  now?: Date;
}):
  | { ok: true; kudos: KudosRecord; newlyEarnedBadges: EarnedBadge[] }
  | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.fromUserId)) {
    return { ok: false, error: 'Active membership required to send Kudos.' };
  }
  if (!isCommunityActiveUser(params.communityId, params.toUserId)) {
    return { ok: false, error: 'Recipient must be an active verified member of this community.' };
  }
  if (params.fromUserId === params.toUserId) {
    return { ok: false, error: 'Self-kudos is not permitted.' };
  }
  const settings = getCommunityExperienceSettings(params.communityId);
  if (!settings.enabled || !settings.enableKudos) {
    return { ok: false, error: 'Kudos is disabled for this community.' };
  }

  const cleanMsg = String(params.message || '').trim();
  if (cleanMsg.length < 4 || cleanMsg.length > 300) {
    return { ok: false, error: 'Kudos message must be between 4 and 300 characters.' };
  }

  const entityRes = resolveLinkableWorkEntity({
    communityId: params.communityId,
    linkedEntityType: params.linkedEntityType,
    linkedEntityId: params.linkedEntityId
  });
  if (!entityRes.ok) {
    return entityRes;
  }
  if (entityRes.participantIds.length > 0 && !entityRes.participantIds.includes(params.toUserId)) {
    return {
      ok: false,
      error: 'The selected recipient must be involved in the linked contribution, task, offer, or outcome.'
    };
  }

  const db = getDatabase();
  if (!db.kudosRecords) db.kudosRecords = [];
  const now = params.now || new Date();
  const dateKey = getCommunityDateKey(settings.timezone, now);

  const duplicateSameWork = db.kudosRecords.some(
    (k) =>
      k.communityId === params.communityId &&
      k.fromUserId === params.fromUserId &&
      k.toUserId === params.toUserId &&
      k.linkedEntityType === params.linkedEntityType &&
      k.linkedEntityId === params.linkedEntityId
  );
  if (duplicateSameWork) {
    return { ok: false, error: 'You already sent Kudos to this member for this specific work item.' };
  }

  const sentTodayCount = db.kudosRecords.filter(
    (k) =>
      k.communityId === params.communityId &&
      k.fromUserId === params.fromUserId &&
      getCommunityDateKey(settings.timezone, new Date(k.createdAt)) === dateKey
  ).length;
  if (sentTodayCount >= 5) {
    return { ok: false, error: 'Daily Kudos limit reached (5 per day per community).' };
  }

  const validCat: KudosCategory = ['helpful', 'mentor', 'builder', 'reviewer'].includes(params.category)
    ? params.category
    : 'helpful';

  const kudos: KudosRecord = {
    id: safeRandomId('kud'),
    communityId: params.communityId,
    fromUserId: params.fromUserId,
    toUserId: params.toUserId,
    linkedEntityType: params.linkedEntityType,
    linkedEntityId: params.linkedEntityId,
    category: validCat,
    message: cleanMsg,
    createdAt: now.toISOString()
  };
  db.kudosRecords.unshift(kudos);

  const sender = (db.users || []).find((u) => u.id === params.fromUserId);
  if (!db.notifications) db.notifications = [];
  db.notifications.unshift({
    id: safeRandomId('ntf_kud'),
    userId: params.toUserId,
    communityId: params.communityId,
    title: `Kudos from ${sender?.name || 'a teammate'}`,
    message: `"${cleanMsg}" — linked to ${entityRes.title}`,
    linkUrl: '/?tab=member',
    type: 'review',
    read: false,
    channelAttempts: { inApp: true, discord: false, telegram: false },
    createdAt: now.toISOString()
  });

  saveDatabase(db);
  const giverBadges = evaluateAndAwardBadges(params.communityId, params.fromUserId);
  const receiverBadges = evaluateAndAwardBadges(params.communityId, params.toUserId);
  return { ok: true, kudos, newlyEarnedBadges: [...giverBadges, ...receiverBadges] };
}

export function recordMemberSmallWin(params: {
  communityId: string;
  userId: string;
  title: string;
  domain?: string;
  context?: string;
  linkedUrl?: string;
}): { ok: true; smallWin: SmallWinRecord } | { ok: false; error: string } {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === params.communityId);
  if (!comm) return { ok: false, error: 'Community not found.' };

  const title = String(params.title || '').trim().slice(0, 140);
  if (title.length < 4) {
    return { ok: false, error: 'Small win title must be at least 4 characters.' };
  }
  const domain = String(params.domain || 'progress').trim().slice(0, 50) || 'progress';
  const context = params.context ? String(params.context).trim().slice(0, 280) : undefined;
  let linkedUrl: string | undefined;
  if (params.linkedUrl && String(params.linkedUrl).trim()) {
    const rawUrl = String(params.linkedUrl).trim();
    if (!/^https?:\/\//i.test(rawUrl)) {
      return { ok: false, error: 'Optional link must start with http:// or https://.' };
    }
    linkedUrl = rawUrl.slice(0, 500);
  }

  if (!db.smallWinRecords) db.smallWinRecords = [];
  const todayKey = new Date().toISOString().slice(0, 10);
  const dup = db.smallWinRecords.some(
    (w) =>
      w.communityId === params.communityId &&
      w.userId === params.userId &&
      w.title.trim().toLowerCase() === title.toLowerCase() &&
      w.createdAt.slice(0, 10) === todayKey
  );
  if (dup) {
    return { ok: false, error: 'You already recorded this exact small win today.' };
  }
  const sentToday = db.smallWinRecords.filter(
    (w) => w.communityId === params.communityId && w.userId === params.userId && w.createdAt.slice(0, 10) === todayKey
  ).length;
  if (sentToday >= 5) {
    return { ok: false, error: 'Daily small wins limit reached (5 per day per community).' };
  }

  const smallWin: SmallWinRecord = {
    id: safeRandomId('win'),
    communityId: params.communityId,
    userId: params.userId,
    title,
    domain,
    context: context || undefined,
    linkedUrl,
    createdAt: new Date().toISOString()
  };
  db.smallWinRecords.unshift(smallWin);
  saveDatabase(db);
  return { ok: true, smallWin };
}

function countMetricForUserInWindow(
  communityId: string,
  userId: string,
  metric: ChallengeMetric,
  startMs: number,
  endMs: number
): number {
  const db = getDatabase();
  const inRange = (iso?: string) => {
    const t = Date.parse(iso || '');
    return Number.isFinite(t) && t >= startMs && t <= endMs;
  };
  switch (metric) {
    case 'verified_contributions':
      return (db.contributions || []).filter(
        (c) =>
          c.communityId === communityId &&
          c.memberId === userId &&
          c.reviewStatus === 'verified' &&
          inRange(c.submissionDate)
      ).length;
    case 'completed_tasks':
      return (db.tasks || []).filter(
        (t) =>
          t.communityId === communityId &&
          t.assigneeId === userId &&
          t.status === 'completed' &&
          inRange(t.createdAt)
      ).length;
    case 'accepted_offers':
      return (db.offers || []).filter((o) => {
        if (o.memberId !== userId || o.status !== 'accepted') return false;
        const req = (db.requests || []).find((r) => r.id === o.requestId);
        return req?.communityId === communityId && inRange(o.createdAt);
      }).length;
    case 'kudos_given':
      return (db.kudosRecords || []).filter(
        (k) => k.communityId === communityId && k.fromUserId === userId && inRange(k.createdAt)
      ).length;
    case 'check_ins':
      return (db.dailyCheckIns || []).filter(
        (c) => c.communityId === communityId && c.userId === userId && inRange(c.createdAt)
      ).length;
    default:
      return 0;
  }
}

export function joinCommunityChallenge(params: {
  communityId: string;
  challengeId: string;
  userId: string;
  teamId?: string;
}):
  | { ok: true; participant: ChallengeParticipant }
  | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.userId)) {
    return { ok: false, error: 'Active community membership is required.' };
  }
  const db = getDatabase();
  const challenge = (db.communityChallenges || []).find(
    (c) => c.id === params.challengeId && c.communityId === params.communityId
  );
  if (!challenge || challenge.status === 'archived') {
    return { ok: false, error: 'Challenge not found or archived.' };
  }
  if (!db.challengeParticipants) db.challengeParticipants = [];
  const existing = db.challengeParticipants.find(
    (p) => p.challengeId === challenge.id && p.userId === params.userId
  );

  let resolvedTeamId = params.teamId;
  if (challenge.mode === 'team') {
    const teams = (db.communityTeams || []).filter((t) => t.communityId === params.communityId);
    const assignedTeam = teams.find((t) => t.memberIds.includes(params.userId));
    if (resolvedTeamId) {
      const targetTeam = teams.find((t) => t.id === resolvedTeamId);
      if (!targetTeam) return { ok: false, error: 'Selected team not found in this community.' };
      for (const t of teams) {
        if (t.id !== targetTeam.id && t.memberIds.includes(params.userId)) {
          t.memberIds = t.memberIds.filter((id) => id !== params.userId);
        }
      }
      if (!targetTeam.memberIds.includes(params.userId)) {
        targetTeam.memberIds.push(params.userId);
      }
    } else if (assignedTeam) {
      resolvedTeamId = assignedTeam.id;
    }
  }

  if (existing) {
    if (resolvedTeamId && existing.teamId !== resolvedTeamId) {
      existing.teamId = resolvedTeamId;
      saveDatabase(db);
    }
    return { ok: true, participant: existing };
  }

  const participant: ChallengeParticipant = {
    id: safeRandomId('chp'),
    challengeId: challenge.id,
    communityId: params.communityId,
    userId: params.userId,
    teamId: resolvedTeamId,
    joinedAt: new Date().toISOString()
  };
  db.challengeParticipants.push(participant);
  saveDatabase(db);
  return { ok: true, participant };
}

export function computeLeaderboards(
  communityId: string,
  options?: { weekStartMs?: number }
): {
  weekly: LeaderboardEntrySummary[];
  allTime: LeaderboardEntrySummary[];
  optedInCount: number;
} {
  const db = getDatabase();
  const settings = getCommunityExperienceSettings(communityId);
  const weekStartMs = options?.weekStartMs ?? getCommunityWeekBounds(settings.timezone).weekStartMs;
  const activeUsers = getCommunityActiveUsers(communityId);
  const teams = (db.communityTeams || []).filter((t) => t.communityId === communityId);

  const optedInUsers = activeUsers.filter((u) => {
    if (u.privacy?.allowDiscovery === false) return false;
    const pref = getMemberExperiencePref(communityId, u.id);
    return pref.leaderboardOptIn === true;
  });

  const scoreUser = (u: User, sinceMs: number): LeaderboardEntrySummary => {
    const inWin = (iso?: string) => (sinceMs <= 0 ? true : (Date.parse(iso || '') || 0) >= sinceMs);
    const verifiedContributions = (db.contributions || []).filter(
      (c) => c.communityId === communityId && c.memberId === u.id && c.reviewStatus === 'verified' && inWin(c.submissionDate)
    ).length;
    const completedTasks = (db.tasks || []).filter(
      (t) => t.communityId === communityId && t.assigneeId === u.id && t.status === 'completed' && inWin(t.createdAt)
    ).length;
    const acceptedOffers = (db.offers || []).filter((o) => {
      if (o.memberId !== u.id || o.status !== 'accepted' || !inWin(o.createdAt)) return false;
      const req = (db.requests || []).find((r) => r.id === o.requestId);
      return req?.communityId === communityId;
    }).length;
    const agreedAttestations = (db.attestations || []).filter(
      (a) =>
        a.communityId === communityId &&
        a.status === 'agreed' &&
        (a.partyOneId === u.id || a.partyTwoId === u.id) &&
        inWin(a.createdAt)
    ).length;
    const kudosReceived = (db.kudosRecords || []).filter(
      (k) => k.communityId === communityId && k.toUserId === u.id && inWin(k.createdAt)
    ).length;
    const dailyQuestsCompleted = (db.dailyQuestCompletions || []).filter(
      (q) => kWithinCommunityUser(q, communityId, u.id) && inWin(q.verifiedAt)
    ).length;

    const score =
      verifiedContributions * 15 +
      completedTasks * 12 +
      agreedAttestations * 12 +
      acceptedOffers * 10 +
      kudosReceived * 5 +
      dailyQuestsCompleted * 4;

    const userTeam = teams.find((t) => t.memberIds.includes(u.id));
    return {
      userId: u.id,
      userName: u.name,
      avatar: u.avatar,
      rank: 0,
      score,
      verifiedContributions,
      completedTasks,
      acceptedOffers,
      agreedAttestations,
      kudosReceived,
      dailyQuestsCompleted,
      teamId: userTeam?.id,
      teamName: userTeam?.name,
      skills: (u.passport?.skills || [])
        .filter((s) => !u.privacy?.showVerifiedOnly || s.verified)
        .map((s) => s.name)
        .slice(0, 4)
    };
  };

  const rankList = (rows: LeaderboardEntrySummary[]): LeaderboardEntrySummary[] =>
    rows
      .sort((a, b) => b.score - a.score || b.verifiedContributions - a.verifiedContributions || a.userName.localeCompare(b.userName))
      .map((item, idx) => ({ ...item, rank: idx + 1 }));

  return {
    weekly: rankList(optedInUsers.map((u) => scoreUser(u, weekStartMs))),
    allTime: rankList(optedInUsers.map((u) => scoreUser(u, 0))),
    optedInCount: optedInUsers.length
  };
}

function kWithinCommunityUser(q: { communityId: string; userId: string }, communityId: string, userId: string): boolean {
  return q.communityId === communityId && q.userId === userId;
}

function computeCompatibilityScore(u1: User, u2: User, communityId: string): {
  score: number;
  sharedSkills: string[];
  reason: string;
  reasonAr: string;
} {
  const skills1 = (u1.passport?.skills || []).map((s) => s.name);
  const skills2 = (u2.passport?.skills || []).map((s) => s.name);
  const set2 = new Set(skills2.map((s) => s.toLowerCase()));
  const sharedSkills = skills1.filter((s) => set2.has(s.toLowerCase()));

  const ints1 = new Set((u1.passport?.interests || []).map((x) => x.toLowerCase()));
  const sharedInterests = (u2.passport?.interests || []).filter((x) => ints1.has(x.toLowerCase()));

  const langs1 = new Set((u1.passport?.languages || []).map((x) => x.toLowerCase()));
  const sharedLangs = (u2.passport?.languages || []).filter((x) => langs1.has(x.toLowerCase()));

  const db = getDatabase();
  const pref1 = getMemberExperiencePref(communityId, u1.id);
  const pref2 = getMemberExperiencePref(communityId, u2.id);
  const topics1 = new Set((pref1.preferredTopics || []).map((x) => x.toLowerCase()));
  const sharedTopics = (pref2.preferredTopics || []).filter((x) => topics1.has(x.toLowerCase()));

  const openRequestsBy1 = (db.requests || []).filter(
    (r) => r.communityId === communityId && r.creatorId === u1.id && r.status === 'open'
  );
  const complementsNeed = openRequestsBy1.some((r) =>
    (r.skillsRequired || []).some((reqSk) => set2.has(reqSk.toLowerCase()))
  );

  const score =
    sharedSkills.length * 4 +
    sharedInterests.length * 2 +
    sharedTopics.length * 3 +
    sharedLangs.length * 2 +
    (complementsNeed ? 5 : 1);

  const sharedCombined = Array.from(new Set([...sharedSkills, ...sharedTopics, ...sharedInterests])).slice(0, 4);
  const reason = sharedCombined.length > 0
    ? `Shared focus on ${sharedCombined.join(', ')}${sharedLangs.length > 0 ? ` · Languages: ${sharedLangs.join(', ')}` : ''}`
    : complementsNeed
      ? 'Complementary skills aligned with open community requests this week'
      : 'Active opt-in community peer available for weekly collaboration';

  const reasonAr = sharedCombined.length > 0
    ? `اهتمامات ومهارات مشتركة: ${sharedCombined.join('، ')}`
    : complementsNeed
      ? 'مهارات متكاملة مع طلبات المساعدة المفتوحة هذا الأسبوع'
      : 'عضو نشط متاح للتعاون المتبادل هذا الأسبوع';

  return { score, sharedSkills: sharedCombined, reason, reasonAr };
}

export function requestOrRefreshMeetMatch(params: {
  communityId: string;
  userId: string;
  now?: Date;
}): { ok: true; match: MeetMatch | null; reasonIfEmpty?: string } | { ok: false; error: string } {
  if (!isCommunityActiveUser(params.communityId, params.userId)) {
    return { ok: false, error: 'Active community membership is required.' };
  }
  const settings = getCommunityExperienceSettings(params.communityId);
  if (!settings.enabled || !settings.enableMeetSomeone) {
    return { ok: false, error: 'Meet Someone is disabled for this community.' };
  }
  const myPref = getMemberExperiencePref(params.communityId, params.userId);
  const db = getDatabase();
  const me = (db.users || []).find((u) => u.id === params.userId);
  if (!me || !myPref.meetSomeoneOptIn || me.privacy?.allowDiscovery === false) {
    return {
      ok: false,
      error: 'Opt in to Meet Someone (and keep profile discovery enabled) before requesting a weekly match.'
    };
  }

  if (!db.meetMatches) db.meetMatches = [];
  const { weekKey } = getCommunityWeekBounds(settings.timezone, params.now || new Date());

  const existing = db.meetMatches.find(
    (m) =>
      m.communityId === params.communityId &&
      m.weekKey === weekKey &&
      m.status !== 'declined' &&
      (m.userOneId === params.userId || m.userTwoId === params.userId)
  );
  if (existing) {
    return { ok: true, match: existing };
  }

  const eligiblePartners = getCommunityActiveUsers(params.communityId).filter((u) => {
    if (u.id === params.userId) return false;
    if (u.privacy?.allowDiscovery === false) return false;
    const p = getMemberExperiencePref(params.communityId, u.id);
    if (!p.meetSomeoneOptIn) return false;
    const alreadyMatchedOrDeclinedThisWeek = db.meetMatches!.some(
      (m) =>
        m.communityId === params.communityId &&
        m.weekKey === weekKey &&
        ((m.userOneId === params.userId && m.userTwoId === u.id) ||
          (m.userOneId === u.id && m.userTwoId === params.userId) ||
          (m.status === 'matched' && (m.userOneId === u.id || m.userTwoId === u.id)))
    );
    return !alreadyMatchedOrDeclinedThisWeek;
  });

  if (eligiblePartners.length === 0) {
    return {
      ok: true,
      match: null,
      reasonIfEmpty: 'No other opted-in members are currently unmatched this week.'
    };
  }

  const scored = eligiblePartners
    .map((partner) => ({
      partner,
      ...computeCompatibilityScore(me, partner, params.communityId)
    }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];
  const newMatch: MeetMatch = {
    id: safeRandomId('meet'),
    communityId: params.communityId,
    weekKey,
    userOneId: params.userId,
    userTwoId: best.partner.id,
    sharedSkills: best.sharedSkills,
    reason: best.reason,
    reasonAr: best.reasonAr,
    userOneAccepted: false,
    userTwoAccepted: false,
    status: 'suggested',
    createdAt: (params.now || new Date()).toISOString()
  };
  db.meetMatches.unshift(newMatch);
  saveDatabase(db);
  return { ok: true, match: newMatch };
}

export function respondMeetMatch(params: {
  communityId: string;
  matchId: string;
  userId: string;
  decision: 'accept' | 'decline';
}): { ok: true; match: MeetMatch } | { ok: false; error: string } {
  const db = getDatabase();
  if (!db.meetMatches) db.meetMatches = [];
  const match = db.meetMatches.find(
    (m) => m.id === params.matchId && m.communityId === params.communityId
  );
  if (!match) return { ok: false, error: 'Weekly match suggestion not found.' };
  if (match.userOneId !== params.userId && match.userTwoId !== params.userId) {
    return { ok: false, error: 'Unauthorized: you are not part of this match.' };
  }

  const nowIso = new Date().toISOString();
  if (params.decision === 'decline') {
    match.status = 'declined';
    saveDatabase(db);
    return { ok: true, match };
  }

  if (match.userOneId === params.userId) match.userOneAccepted = true;
  if (match.userTwoId === params.userId) match.userTwoAccepted = true;

  if (match.userOneAccepted && match.userTwoAccepted) {
    match.status = 'matched';
    match.matchedAt = nowIso;
    const u1 = (db.users || []).find((u) => u.id === match.userOneId);
    const u2 = (db.users || []).find((u) => u.id === match.userTwoId);
    if (!db.notifications) db.notifications = [];
    db.notifications.unshift(
      {
        id: safeRandomId('ntf_meet'),
        userId: match.userOneId,
        communityId: params.communityId,
        title: `Meet Someone Match Confirmed: ${u2?.name || 'Teammate'}`,
        message: `Both of you opted in and accepted! Collaboration details are now unlocked in Discover & Play.`,
        linkUrl: '/?tab=member',
        type: 'event',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      },
      {
        id: safeRandomId('ntf_meet'),
        userId: match.userTwoId,
        communityId: params.communityId,
        title: `Meet Someone Match Confirmed: ${u1?.name || 'Teammate'}`,
        message: `Both of you opted in and accepted! Collaboration details are now unlocked in Discover & Play.`,
        linkUrl: '/?tab=member',
        type: 'event',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      }
    );
  } else {
    match.status = 'awaiting_partner';
  }

  saveDatabase(db);
  return { ok: true, match };
}

// ---------------------------------------------------------------------------
// Owner Admin Operations
// ---------------------------------------------------------------------------

export function updateOwnerExperienceSettings(params: {
  communityId: string;
  actorId: string;
  patch: Partial<Omit<CommunityExperienceSettings, 'id' | 'communityId' | 'updatedAt'>>;
}): { ok: true; settings: CommunityExperienceSettings } | { ok: false; error: string } {
  const role = getUserRoleInCommunity(params.actorId, params.communityId);
  if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
    return { ok: false, error: 'Unauthorized: community owner or admin required.' };
  }
  const db = getDatabase();
  if (!db.experienceSettings) db.experienceSettings = [];
  const current = getCommunityExperienceSettings(params.communityId);
  if (params.patch.timezone && !isValidTimeZone(params.patch.timezone)) {
    return { ok: false, error: 'Invalid IANA timezone (examples: UTC, Asia/Riyadh, Europe/London).' };
  }
  const next: CommunityExperienceSettings = {
    ...current,
    enabled: typeof params.patch.enabled === 'boolean' ? params.patch.enabled : current.enabled,
    timezone: params.patch.timezone ? params.patch.timezone.trim() : current.timezone,
    enableCheckIn: typeof params.patch.enableCheckIn === 'boolean' ? params.patch.enableCheckIn : current.enableCheckIn,
    enableDailyQuest:
      typeof params.patch.enableDailyQuest === 'boolean' ? params.patch.enableDailyQuest : current.enableDailyQuest,
    enableLeaderboard:
      typeof params.patch.enableLeaderboard === 'boolean' ? params.patch.enableLeaderboard : current.enableLeaderboard,
    defaultLeaderboardOptIn:
      typeof params.patch.defaultLeaderboardOptIn === 'boolean'
        ? params.patch.defaultLeaderboardOptIn
        : current.defaultLeaderboardOptIn,
    enableChallenges:
      typeof params.patch.enableChallenges === 'boolean' ? params.patch.enableChallenges : current.enableChallenges,
    enableBadges: typeof params.patch.enableBadges === 'boolean' ? params.patch.enableBadges : current.enableBadges,
    enableTeamCompetitions:
      typeof params.patch.enableTeamCompetitions === 'boolean'
        ? params.patch.enableTeamCompetitions
        : current.enableTeamCompetitions,
    enableKudos: typeof params.patch.enableKudos === 'boolean' ? params.patch.enableKudos : current.enableKudos,
    enableMeetSomeone:
      typeof params.patch.enableMeetSomeone === 'boolean' ? params.patch.enableMeetSomeone : current.enableMeetSomeone,
    enableQotd: typeof params.patch.enableQotd === 'boolean' ? params.patch.enableQotd : current.enableQotd,
    skillOfTheWeek:
      typeof params.patch.skillOfTheWeek === 'string' ? params.patch.skillOfTheWeek.trim().slice(0, 80) : current.skillOfTheWeek,
    skillOfTheWeekReason:
      typeof params.patch.skillOfTheWeekReason === 'string'
        ? params.patch.skillOfTheWeekReason.trim().slice(0, 240)
        : current.skillOfTheWeekReason,
    activeQotdPrompt:
      typeof params.patch.activeQotdPrompt === 'string'
        ? params.patch.activeQotdPrompt.trim().slice(0, 300)
        : current.activeQotdPrompt,
    activeQotdPromptAr:
      typeof params.patch.activeQotdPromptAr === 'string'
        ? params.patch.activeQotdPromptAr.trim().slice(0, 300)
        : current.activeQotdPromptAr,
    featuredMemoryIds: Array.isArray(params.patch.featuredMemoryIds)
      ? params.patch.featuredMemoryIds.slice(0, 12)
      : current.featuredMemoryIds,
    updatedAt: new Date().toISOString()
  };

  const idx = db.experienceSettings.findIndex((s) => s.communityId === params.communityId);
  if (idx >= 0) db.experienceSettings[idx] = next;
  else db.experienceSettings.push(next);
  saveDatabase(db);
  return { ok: true, settings: next };
}

export function createOwnerChallenge(params: {
  communityId: string;
  scopeKey?: string;
  actorId: string;
  title: string;
  titleAr?: string;
  description?: string;
  descriptionAr?: string;
  mode: ChallengeMode;
  schedule: ChallengeSchedule;
  metric: ChallengeMetric;
  targetCount: number;
  startDate?: string;
  endDate?: string;
}): { ok: true; challenge: CommunityChallenge } | { ok: false; error: string; upgradeUrl?: string } {
  const role = getUserRoleInCommunity(params.actorId, params.communityId);
  if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
    return { ok: false, error: 'Unauthorized: community owner or admin required.' };
  }
  const cleanTitle = String(params.title || '').trim();
  if (cleanTitle.length < 3 || cleanTitle.length > 140) {
    return { ok: false, error: 'Challenge title must be between 3 and 140 characters.' };
  }

  const requiresPro =
    params.mode === 'team' || params.schedule === 'custom' || params.schedule === 'monthly';
  if (requiresPro) {
    const entCheck = verifyCommunityEntitlement(
      params.communityId,
      params.mode === 'team' ? 'experience_team_competitions' : 'experience_custom_challenges',
      undefined,
      params.scopeKey ? { scopeKey: params.scopeKey } : undefined
    );
    if (!entCheck.allowed) {
      return { ok: false, error: entCheck.reason || 'Pro plan required', upgradeUrl: entCheck.upgradeUrl };
    }
  }

  const now = new Date();
  const startIso = params.startDate && Number.isFinite(Date.parse(params.startDate))
    ? new Date(params.startDate).toISOString()
    : now.toISOString();
  const defaultDays = params.schedule === 'daily' ? 1 : params.schedule === 'monthly' ? 30 : 7;
  const endIso = params.endDate && Number.isFinite(Date.parse(params.endDate))
    ? new Date(params.endDate).toISOString()
    : new Date(Date.parse(startIso) + defaultDays * 86400_000).toISOString();

  if (Date.parse(endIso) <= Date.parse(startIso)) {
    return { ok: false, error: 'Challenge endDate must be after startDate.' };
  }

  const db = getDatabase();
  if (!db.communityChallenges) db.communityChallenges = [];
  const challenge: CommunityChallenge = {
    id: safeRandomId('chl'),
    communityId: params.communityId,
    title: cleanTitle,
    titleAr: params.titleAr?.trim() || undefined,
    description: String(params.description || cleanTitle).trim().slice(0, 400),
    descriptionAr: params.descriptionAr?.trim() || undefined,
    mode: params.mode,
    schedule: params.schedule,
    metric: params.metric,
    targetCount: Math.max(1, Math.min(500, Number(params.targetCount) || 5)),
    startDate: startIso,
    endDate: endIso,
    status: 'active',
    isProFeature: requiresPro,
    createdBy: params.actorId,
    createdAt: now.toISOString()
  };
  db.communityChallenges.unshift(challenge);
  saveDatabase(db);
  return { ok: true, challenge };
}

export function createOwnerCommunityTeam(params: {
  communityId: string;
  scopeKey?: string;
  actorId: string;
  name: string;
  nameAr?: string;
  color?: string;
  memberIds?: string[];
}): { ok: true; team: CommunityTeam } | { ok: false; error: string; upgradeUrl?: string } {
  const role = getUserRoleInCommunity(params.actorId, params.communityId);
  if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
    return { ok: false, error: 'Unauthorized: community owner or admin required.' };
  }
  const entCheck = verifyCommunityEntitlement(
    params.communityId,
    'experience_team_competitions',
    undefined,
    params.scopeKey ? { scopeKey: params.scopeKey } : undefined
  );
  if (!entCheck.allowed) {
    return { ok: false, error: entCheck.reason || 'Pro plan required', upgradeUrl: entCheck.upgradeUrl };
  }
  const cleanName = String(params.name || '').trim();
  if (cleanName.length < 2 || cleanName.length > 60) {
    return { ok: false, error: 'Team name must be between 2 and 60 characters.' };
  }

  const db = getDatabase();
  if (!db.communityTeams) db.communityTeams = [];
  const validMembers = (Array.isArray(params.memberIds) ? params.memberIds : []).filter((uid) =>
    isCommunityActiveUser(params.communityId, uid)
  );
  const team: CommunityTeam = {
    id: safeRandomId('team'),
    communityId: params.communityId,
    name: cleanName,
    nameAr: params.nameAr?.trim() || undefined,
    color: /^#[0-9a-fA-F]{6}$/.test(String(params.color || '')) ? String(params.color) : '#6366f1',
    memberIds: Array.from(new Set(validMembers)),
    createdBy: params.actorId,
    createdAt: new Date().toISOString()
  };
  db.communityTeams.push(team);
  saveDatabase(db);
  return { ok: true, team };
}

export function createOwnerCustomBadge(params: {
  communityId: string;
  scopeKey?: string;
  actorId: string;
  title: string;
  titleAr?: string;
  description: string;
  icon?: string;
  criteriaType: BadgeCriteriaType;
  threshold?: number;
}): { ok: true; badgeDefinition: CustomBadgeDefinition } | { ok: false; error: string; upgradeUrl?: string } {
  const role = getUserRoleInCommunity(params.actorId, params.communityId);
  if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
    return { ok: false, error: 'Unauthorized: community owner or admin required.' };
  }
  const entCheck = verifyCommunityEntitlement(
    params.communityId,
    'experience_custom_badges',
    undefined,
    params.scopeKey ? { scopeKey: params.scopeKey } : undefined
  );
  if (!entCheck.allowed) {
    return { ok: false, error: entCheck.reason || 'Pro plan required', upgradeUrl: entCheck.upgradeUrl };
  }
  const cleanTitle = String(params.title || '').trim();
  if (cleanTitle.length < 2 || cleanTitle.length > 80) {
    return { ok: false, error: 'Badge title must be between 2 and 80 characters.' };
  }
  const slug = cleanTitle.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom_badge';
  const badgeKey = `custom_${slug}_${Date.now().toString(36)}`;
  const db = getDatabase();
  if (!db.customBadges) db.customBadges = [];
  const def: CustomBadgeDefinition = {
    id: safeRandomId('cbg'),
    communityId: params.communityId,
    badgeKey,
    title: cleanTitle,
    titleAr: params.titleAr?.trim() || undefined,
    description: String(params.description || cleanTitle).trim().slice(0, 240),
    icon: String(params.icon || 'Award').trim().slice(0, 32),
    criteriaType: params.criteriaType,
    threshold: typeof params.threshold === 'number' && params.threshold > 0 ? params.threshold : undefined,
    isActive: true,
    createdBy: params.actorId,
    createdAt: new Date().toISOString()
  };
  db.customBadges.push(def);
  saveDatabase(db);
  return { ok: true, badgeDefinition: def };
}

export function awardCustomBadgeToMember(params: {
  communityId: string;
  actorId: string;
  targetUserId: string;
  badgeKey: string;
}): { ok: true; earnedBadge: EarnedBadge } | { ok: false; error: string } {
  const role = getUserRoleInCommunity(params.actorId, params.communityId);
  if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
    return { ok: false, error: 'Unauthorized: community owner or admin required.' };
  }
  if (!isCommunityActiveUser(params.communityId, params.targetUserId)) {
    return { ok: false, error: 'Target user must be an active member of this community.' };
  }
  const db = getDatabase();
  if (!db.earnedBadges) db.earnedBadges = [];
  const existing = db.earnedBadges.find(
    (b) => b.communityId === params.communityId && b.userId === params.targetUserId && b.badgeKey === params.badgeKey
  );
  if (existing) {
    return { ok: true, earnedBadge: existing };
  }
  const customDef = (db.customBadges || []).find(
    (b) => b.communityId === params.communityId && b.badgeKey === params.badgeKey
  );
  const coreDef = CORE_BADGE_CATALOG.find((b) => b.badgeKey === params.badgeKey);
  const def = customDef || coreDef;
  if (!def) {
    return { ok: false, error: 'Badge definition not found.' };
  }
  const badge: EarnedBadge = {
    id: safeRandomId('ebdg'),
    communityId: params.communityId,
    userId: params.targetUserId,
    badgeKey: def.badgeKey,
    title: def.title,
    titleAr: def.titleAr,
    description: def.description,
    descriptionAr: 'descriptionAr' in def ? def.descriptionAr : undefined,
    icon: def.icon,
    criteriaType: def.criteriaType,
    tierSource: customDef ? 'custom_pro' : 'core',
    awardedAt: new Date().toISOString()
  };
  db.earnedBadges.push(badge);
  saveDatabase(db);
  return { ok: true, earnedBadge: badge };
}

// ---------------------------------------------------------------------------
// Unified Builder for Member Discover & Play + Owner Controls
// ---------------------------------------------------------------------------

export function buildCommunityExperienceState(
  communityId: string,
  viewerUserId: string,
  options?: { includeOwnerAnalytics?: boolean }
): CommunityExperienceState | null {
  const db = getDatabase();
  const comm = (db.communities || []).find((c) => c.id === communityId);
  if (!comm) return null;

  const settings = getCommunityExperienceSettings(communityId);
  const now = new Date();
  const dateKey = getCommunityDateKey(settings.timezone, now);
  const { weekKey, weekStartMs } = getCommunityWeekBounds(settings.timezone, now);
  const ent = getCommunityEntitlements(communityId);
  const isPro = ent.tier === 'pro';

  const activeUsers = getCommunityActiveUsers(communityId);
  const userMap = new Map<string, User>(activeUsers.map((u) => [u.id, u]));
  const lookupUserName = (uid: string) =>
    userMap.get(uid)?.name || (db.users || []).find((u) => u.id === uid)?.name || 'Member';

  const myCheckIns = (db.dailyCheckIns || [])
    .filter((c) => c.communityId === communityId && c.userId === viewerUserId)
    .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  const myCheckInToday = myCheckIns.find((c) => c.dateKey === dateKey) || null;
  const prevKey = getPreviousDateKey(dateKey);
  const latestStreakSource = myCheckInToday || myCheckIns.find((c) => c.dateKey === prevKey);
  const myStreakCount = latestStreakSource ? latestStreakSource.streakCount : 0;
  const myLongestStreak = myCheckIns.reduce((m, c) => Math.max(m, c.longestStreak || c.streakCount || 0), 0);

  const todaysQuest = getTodaysQuestSummary(communityId, viewerUserId, now);
  const myPreferences = getMemberExperiencePref(communityId, viewerUserId);

  const inWeek = (iso?: string) => (Date.parse(iso || '') || 0) >= weekStartMs;
  const verifiedContribsAll = (db.contributions || []).filter(
    (c) => c.communityId === communityId && c.reviewStatus === 'verified'
  );
  const completedTasksAll = (db.tasks || []).filter(
    (t) => t.communityId === communityId && t.status === 'completed'
  );
  const acceptedOffersAll = (db.offers || []).filter((o) => {
    if (o.status !== 'accepted') return false;
    const req = (db.requests || []).find((r) => r.id === o.requestId);
    return req?.communityId === communityId;
  });
  const kudosAll = (db.kudosRecords || []).filter((k) => k.communityId === communityId);
  const earnedBadgesAll = (db.earnedBadges || []).filter((b) => b.communityId === communityId);

  const myEarnedBadges = earnedBadgesAll
    .filter((b) => b.userId === viewerUserId)
    .sort((a, b) => b.awardedAt.localeCompare(a.awardedAt));

  const weeklyRecap = {
    weekKey,
    verifiedContributions: verifiedContribsAll.filter(
      (c) => c.memberId === viewerUserId && inWeek(c.submissionDate)
    ).length,
    completedTasks: completedTasksAll.filter(
      (t) => t.assigneeId === viewerUserId && inWeek(t.createdAt)
    ).length,
    acceptedOffers: acceptedOffersAll.filter(
      (o) => o.memberId === viewerUserId && inWeek(o.createdAt)
    ).length,
    kudosReceived: kudosAll.filter((k) => k.toUserId === viewerUserId && inWeek(k.createdAt)).length,
    kudosGiven: kudosAll.filter((k) => k.fromUserId === viewerUserId && inWeek(k.createdAt)).length,
    checkInsThisWeek: myCheckIns.filter((c) => inWeek(c.createdAt)).length,
    dailyQuestsCompleted: (db.dailyQuestCompletions || []).filter(
      (q) => q.communityId === communityId && q.userId === viewerUserId && inWeek(q.verifiedAt)
    ).length,
    qotdAnswered: (db.qotdResponses || []).filter(
      (r) => r.communityId === communityId && r.userId === viewerUserId && inWeek(r.createdAt)
    ).length,
    badgesEarnedTotal: myEarnedBadges.length
  };

  const activeChallenges = (db.communityChallenges || []).filter(
    (ch) => ch.communityId === communityId && ch.status !== 'archived'
  );

  const impactCounter = {
    verifiedOutcomes: (db.outcomes || []).filter(
      (o) => o.communityId === communityId && o.confirmationStatus === 'verified'
    ).length,
    verifiedContributions: verifiedContribsAll.length,
    completedTasks: completedTasksAll.length,
    acceptedHelpOffers: acceptedOffersAll.length,
    kudosExchanged: kudosAll.length,
    activeChallengesCount: activeChallenges.filter((c) => c.status === 'active').length,
    totalBadgesAwarded: earnedBadgesAll.length
  };

  // Skill of the Week: Owner configured OR inferred from open requests
  const openRequests = (db.requests || []).filter(
    (r) => r.communityId === communityId && (r.status === 'open' || r.status === 'receiving_offers')
  );
  const skillFreq = new Map<string, number>();
  for (const r of openRequests) {
    for (const sk of r.skillsRequired || []) {
      const clean = sk.trim();
      if (clean) skillFreq.set(clean, (skillFreq.get(clean) || 0) + 1);
    }
  }
  const topInferredSkill = Array.from(skillFreq.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const skillName = settings.skillOfTheWeek?.trim() || topInferredSkill || 'Peer Verification & Documentation';
  const skillLower = skillName.toLowerCase();
  const skillOfTheWeek = {
    skill: skillName,
    reason:
      settings.skillOfTheWeekReason?.trim() ||
      (topInferredSkill
        ? 'Highlighted from active open NeedSignal requests in this community.'
        : 'Core community strength driving verified deliverable quality.'),
    openRequestsCount: openRequests.filter((r) =>
      (r.skillsRequired || []).some((s) => s.toLowerCase().includes(skillLower))
    ).length,
    matchingExpertsCount: activeUsers.filter((u) =>
      (u.passport?.skills || []).some((s) => s.name.toLowerCase().includes(skillLower))
    ).length
  };

  // Contribution of the Week
  const weeklyContribs = verifiedContribsAll
    .filter((c) => inWeek(c.submissionDate))
    .sort((a, b) => b.submissionDate.localeCompare(a.submissionDate));
  const pickedContrib = weeklyContribs[0] || verifiedContribsAll[0] || null;
  const catMap = new Map((comm.contributionCategories || []).map((c) => [c.id, c.name]));
  const contributionOfTheWeek = pickedContrib
    ? {
        id: pickedContrib.id,
        title: pickedContrib.title,
        description: pickedContrib.description,
        memberId: pickedContrib.memberId,
        memberName: lookupUserName(pickedContrib.memberId),
        submissionDate: pickedContrib.submissionDate,
        categoryName: catMap.get(pickedContrib.categoryId) || 'Verified Contribution'
      }
    : null;

  // Small Wins feed (from real verified events)
  const smallWinsRaw: CommunityExperienceState['smallWins'] = [];
  for (const c of verifiedContribsAll.slice(0, 6)) {
    const uname = lookupUserName(c.memberId);
    smallWinsRaw.push({
      id: `win_cnt_${c.id}`,
      kind: 'contribution',
      title: `Verified Deliverable: ${c.title}`,
      titleAr: `إنجاز موثق: ${c.title}`,
      subtitle: `${uname} shipped a peer-verified deliverable`,
      subtitleAr: `أنجز ${uname} مساهمة موثقة بدليل`,
      userId: c.memberId,
      userName: uname,
      timestamp: c.submissionDate
    });
  }
  for (const b of earnedBadgesAll.slice(0, 6)) {
    const uname = lookupUserName(b.userId);
    smallWinsRaw.push({
      id: `win_bdg_${b.id}`,
      kind: 'badge',
      title: `Badge Earned: ${b.title}`,
      titleAr: `شارة جديدة: ${b.titleAr || b.title}`,
      subtitle: `${uname} unlocked ${b.title}`,
      subtitleAr: `حصل ${uname} على شارة ${b.titleAr || b.title}`,
      userId: b.userId,
      userName: uname,
      timestamp: b.awardedAt
    });
  }
  for (const t of completedTasksAll.slice(0, 4)) {
    const uid = t.assigneeId || comm.ownerId;
    const uname = lookupUserName(uid);
    smallWinsRaw.push({
      id: `win_tsk_${t.id}`,
      kind: 'task',
      title: `Task Completed: ${t.title}`,
      titleAr: `مهمة منجزة: ${t.title}`,
      subtitle: `${uname} finished QuestLoop deliverable`,
      subtitleAr: `أنهى ${uname} مهمة في QuestLoop`,
      userId: uid,
      userName: uname,
      timestamp: t.createdAt
    });
  }
  const memberRecordedWins = (db.smallWinRecords || [])
    .filter((w) => w.communityId === communityId)
    .slice(0, 12);
  for (const w of memberRecordedWins) {
    const uname = lookupUserName(w.userId);
    smallWinsRaw.push({
      id: w.id,
      kind: 'member_win',
      title: w.title,
      titleAr: w.title,
      subtitle: w.context || `${uname} logged a small win (${w.domain})`,
      subtitleAr: w.context || `سجّل ${uname} إنجازاً صغيراً (${w.domain})`,
      userId: w.userId,
      userName: uname,
      domain: w.domain,
      linkedUrl: w.linkedUrl,
      timestamp: w.createdAt
    });
  }
  const smallWins = smallWinsRaw
    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
    .slice(0, 12);

  // Community Memory (Knowledge + Verified Outcomes)
  const communityMemory: CommunityExperienceState['communityMemory'] = [
    ...(db.outcomes || [])
      .filter((o) => o.communityId === communityId && o.confirmationStatus === 'verified')
      .slice(0, 4)
      .map((o) => ({
        id: o.id,
        kind: 'outcome' as const,
        title: o.objective,
        summary: o.deliveredResult,
        date: o.date,
        authorOrParticipants: (o.participatingMemberIds || []).map(lookupUserName).join(', ')
      })),
    ...(db.knowledge || [])
      .filter((k) => k.communityId === communityId && k.status === 'current')
      .slice(0, 4)
      .map((k) => ({
        id: k.id,
        kind: 'knowledge' as const,
        title: k.title,
        summary: k.content.slice(0, 180),
        date: k.lastReviewedDate || k.createdAt,
        authorOrParticipants: lookupUserName(k.authorId)
      }))
  ].slice(0, 6);

  // Personal Member Milestones
  const memberMilestones: CommunityExperienceState['memberMilestones'] = [
    ...myEarnedBadges.slice(0, 6).map((b) => ({
      id: `ms_b_${b.id}`,
      title: `Earned Badge: ${b.title}`,
      titleAr: `نلت شارة: ${b.titleAr || b.title}`,
      achievedAt: b.awardedAt,
      category: 'badge' as const
    })),
    ...verifiedContribsAll
      .filter((c) => c.memberId === viewerUserId)
      .slice(0, 4)
      .map((c) => ({
        id: `ms_c_${c.id}`,
        title: `Verified Outcome: ${c.title}`,
        titleAr: `مساهمة موثقة: ${c.title}`,
        achievedAt: c.submissionDate,
        category: 'outcome' as const
      }))
  ]
    .sort((a, b) => (Date.parse(b.achievedAt) || 0) - (Date.parse(a.achievedAt) || 0))
    .slice(0, 8);

  const unclaimedTasks = (db.tasks || [])
    .filter((t) => t.communityId === communityId && t.status === 'todo' && !t.assigneeId)
    .slice(0, 6)
    .map((t) => ({
      id: t.id,
      title: t.title,
      description: t.description,
      deadline: t.deadline,
      rewardRecognition: t.rewardRecognition
    }));

  const helpRadar = openRequests.slice(0, 6).map((r) => ({
    id: r.id,
    title: r.title,
    priority: r.priority,
    skillsRequired: r.skillsRequired || [],
    offersCount: (db.offers || []).filter((o) => o.requestId === r.id).length,
    createdAt: r.createdAt
  }));

  const leaderboardData = computeLeaderboards(communityId, { weekStartMs });
  const myWeeklyEntry = leaderboardData.weekly.find((e) => e.userId === viewerUserId);

  // Challenges + Teams
  const teams = (db.communityTeams || []).filter((t) => t.communityId === communityId);
  const challenges = activeChallenges.map((ch) => {
    const participants = (db.challengeParticipants || []).filter((p) => p.challengeId === ch.id);
    const myPart = participants.find((p) => p.userId === viewerUserId);
    const startMs = Date.parse(ch.startDate) || 0;
    const endMs = Date.parse(ch.endDate) || Date.now() + 86400_000;

    const myProgress = countMetricForUserInWindow(communityId, viewerUserId, ch.metric, startMs, endMs);

    let currentProgress = 0;
    let teamStandings:
      | Array<{ teamId: string; teamName: string; teamColor: string; score: number; memberCount: number }>
      | undefined;

    if (ch.mode === 'individual') {
      currentProgress = myProgress;
    } else if (ch.mode === 'collective') {
      currentProgress = activeUsers.reduce(
        (sum, u) => sum + countMetricForUserInWindow(communityId, u.id, ch.metric, startMs, endMs),
        0
      );
    } else if (ch.mode === 'team') {
      teamStandings = teams
        .map((tm) => {
          const teamScore = tm.memberIds.reduce(
            (sum, uid) => sum + countMetricForUserInWindow(communityId, uid, ch.metric, startMs, endMs),
            0
          );
          return {
            teamId: tm.id,
            teamName: tm.name,
            teamColor: tm.color,
            score: teamScore,
            memberCount: tm.memberIds.length
          };
        })
        .sort((a, b) => b.score - a.score);
      currentProgress = teamStandings.reduce((s, x) => Math.max(s, x.score), 0);
    }

    const progressPct = Math.min(100, Math.round((currentProgress / Math.max(1, ch.targetCount)) * 100));
    return {
      challenge: ch,
      participantCount: participants.length,
      joined: Boolean(myPart),
      myTeamId: myPart?.teamId || teams.find((t) => t.memberIds.includes(viewerUserId))?.id,
      currentProgress,
      myProgress,
      progressPct,
      teamStandings
    };
  });

  // Badge Catalog (Core + Custom Pro)
  const customDefs = (db.customBadges || []).filter((b) => b.communityId === communityId && b.isActive);
  const myBadgeMap = new Map(myEarnedBadges.map((b) => [b.badgeKey, b]));
  const badgeCatalog = [
    ...CORE_BADGE_CATALOG.map((spec) => ({
      badgeKey: spec.badgeKey,
      title: spec.title,
      titleAr: spec.titleAr,
      description: spec.description,
      descriptionAr: spec.descriptionAr,
      icon: spec.icon,
      criteriaType: spec.criteriaType,
      tierSource: 'core' as const,
      earned: myBadgeMap.has(spec.badgeKey),
      awardedAt: myBadgeMap.get(spec.badgeKey)?.awardedAt,
      earnedCountInCommunity: earnedBadgesAll.filter((b) => b.badgeKey === spec.badgeKey).length
    })),
    ...customDefs.map((def) => ({
      badgeKey: def.badgeKey,
      title: def.title,
      titleAr: def.titleAr || def.title,
      description: def.description,
      descriptionAr: def.descriptionAr || def.description,
      icon: def.icon,
      criteriaType: def.criteriaType,
      tierSource: 'custom_pro' as const,
      earned: myBadgeMap.has(def.badgeKey),
      awardedAt: myBadgeMap.get(def.badgeKey)?.awardedAt,
      earnedCountInCommunity: earnedBadgesAll.filter((b) => b.badgeKey === def.badgeKey).length
    }))
  ];

  // Linkable entities for Give Kudos (excluding self-authored items)
  const kudosLinkableEntities: CommunityExperienceState['kudosLinkableEntities'] = [];
  for (const c of (db.contributions || []).filter((x) => x.communityId === communityId && x.memberId !== viewerUserId).slice(0, 12)) {
    kudosLinkableEntities.push({
      type: 'contribution',
      id: c.id,
      title: `Contribution: ${c.title}`,
      recipientUserId: c.memberId,
      recipientName: lookupUserName(c.memberId)
    });
  }
  for (const t of (db.tasks || []).filter((x) => x.communityId === communityId && x.assigneeId && x.assigneeId !== viewerUserId).slice(0, 12)) {
    kudosLinkableEntities.push({
      type: 'task',
      id: t.id,
      title: `Task: ${t.title}`,
      recipientUserId: t.assigneeId!,
      recipientName: lookupUserName(t.assigneeId!)
    });
  }
  for (const o of (db.offers || []).filter((x) => x.memberId !== viewerUserId).slice(0, 12)) {
    const req = (db.requests || []).find((r) => r.id === o.requestId && r.communityId === communityId);
    if (req) {
      kudosLinkableEntities.push({
        type: 'offer',
        id: o.id,
        title: `Help Offer: ${req.title}`,
        recipientUserId: o.memberId,
        recipientName: lookupUserName(o.memberId)
      });
    }
  }

  const kudosWall = kudosAll.slice(0, 20).map((k) => {
    const resolved = resolveLinkableWorkEntity({
      communityId,
      linkedEntityType: k.linkedEntityType,
      linkedEntityId: k.linkedEntityId
    });
    return {
      ...k,
      fromUserName: lookupUserName(k.fromUserId),
      toUserName: lookupUserName(k.toUserId),
      linkedEntityTitle: resolved.ok ? resolved.title : k.linkedEntityType
    };
  });

  // QOTD state
  const prompt = getOrCreateTodaysQotd(communityId, now);
  const todaysResponses = (db.qotdResponses || []).filter(
    (r) => r.communityId === communityId && r.dateKey === dateKey
  );
  const myResponse = todaysResponses.find((r) => r.userId === viewerUserId) || null;

  // Meet Someone state (strictly two-sided mutual consent before contact details reveal)
  const meetMatchesThisWeek = (db.meetMatches || []).filter(
    (m) =>
      m.communityId === communityId &&
      m.weekKey === weekKey &&
      m.status !== 'declined' &&
      (m.userOneId === viewerUserId || m.userTwoId === viewerUserId)
  );
  const activeMatch = meetMatchesThisWeek[0] || null;
  let currentMatch: CommunityExperienceState['meetSomeone']['currentMatch'] = null;
  if (activeMatch) {
    const iAmOne = activeMatch.userOneId === viewerUserId;
    const partnerId = iAmOne ? activeMatch.userTwoId : activeMatch.userOneId;
    const partner = userMap.get(partnerId) || (db.users || []).find((u) => u.id === partnerId);
    const mutualConfirmed = activeMatch.status === 'matched' && activeMatch.userOneAccepted && activeMatch.userTwoAccepted;
    currentMatch = {
      id: activeMatch.id,
      weekKey: activeMatch.weekKey,
      status: activeMatch.status,
      sharedSkills: activeMatch.sharedSkills,
      reason: activeMatch.reason,
      reasonAr: activeMatch.reasonAr,
      iAccepted: iAmOne ? activeMatch.userOneAccepted : activeMatch.userTwoAccepted,
      partnerAccepted: iAmOne ? activeMatch.userTwoAccepted : activeMatch.userOneAccepted,
      partnerId,
      partnerName: partner?.name || 'Community Member',
      partnerBio: partner?.privacy?.showBio !== false ? partner?.passport?.biography : undefined,
      partnerSkills: (partner?.passport?.skills || [])
        .filter((s) => !partner?.privacy?.showVerifiedOnly || s.verified)
        .map((s) => s.name)
        .slice(0, 4),
      partnerDiscord: mutualConfirmed ? partner?.identities?.discordUsername : undefined,
      partnerTelegram: mutualConfirmed ? partner?.identities?.telegramUsername : undefined
    };
  }

  const optInMeetSomeoneCount = activeUsers.filter(
    (u) => u.privacy?.allowDiscovery !== false && getMemberExperiencePref(communityId, u.id).meetSomeoneOptIn
  ).length;

  const ownerAnalytics =
    options?.includeOwnerAnalytics && isPro
      ? (() => {
          const weeklyCheckIns = (db.dailyCheckIns || []).filter(
            (c) => c.communityId === communityId && inWeek(c.createdAt)
          );
          const uniqueCheckInUsers = new Set(weeklyCheckIns.map((c) => c.userId)).size;
          const avgStreakLength =
            weeklyCheckIns.length > 0
              ? Math.round(
                  (weeklyCheckIns.reduce((s, c) => s + (c.streakCount || 1), 0) / weeklyCheckIns.length) * 10
                ) / 10
              : 0;
          const kudosSenders = new Set(kudosAll.map((k) => k.fromUserId)).size;
          const kudosParticipationRatePct =
            activeUsers.length > 0 ? Math.round((kudosSenders / activeUsers.length) * 100) : 0;
          const qotdParticipationCountThisWeek = (db.qotdResponses || []).filter(
            (r) => r.communityId === communityId && inWeek(r.createdAt)
          ).length;
          const challengeCompletionCount = challenges.filter((c) => c.progressPct >= 100).length;
          const proEngagementRetentionScore = Math.min(
            100,
            Math.round(
              (uniqueCheckInUsers * 20 +
                kudosSenders * 15 +
                qotdParticipationCountThisWeek * 10 +
                verifiedContribsAll.filter((c) => inWeek(c.submissionDate)).length * 25) /
                Math.max(1, activeUsers.length)
            )
          );
          return {
            activeCheckInMembersThisWeek: uniqueCheckInUsers,
            avgStreakLength,
            kudosParticipationRatePct,
            qotdParticipationCountThisWeek,
            challengeCompletionCount,
            optInLeaderboardCount: leaderboardData.optedInCount,
            optInMeetSomeoneCount,
            proEngagementRetentionScore
          };
        })()
      : undefined;

  return {
    communityId,
    dateKey,
    weekKey,
    isPro,
    settings,
    myCheckInToday,
    myStreakCount,
    myLongestStreak,
    totalCheckInsAllTime: myCheckIns.length,
    todaysQuest,
    myPreferences,
    weeklyRecap,
    impactCounter,
    skillOfTheWeek,
    contributionOfTheWeek,
    smallWins,
    communityMemory,
    memberMilestones,
    unclaimedTasks,
    helpRadar,
    leaderboard: {
      weekly: leaderboardData.weekly.slice(0, 20),
      allTime: leaderboardData.allTime.slice(0, 20),
      optedInCount: leaderboardData.optedInCount,
      myRankWeekly: myWeeklyEntry ? myWeeklyEntry.rank : null
    },
    challenges,
    teams,
    badgeCatalog,
    myEarnedBadges,
    recentEarnedBadges: earnedBadgesAll
      .slice()
      .sort((a, b) => b.awardedAt.localeCompare(a.awardedAt))
      .slice(0, 12)
      .map((b) => ({ ...b, userName: lookupUserName(b.userId) })),
    kudosWall,
    kudosLinkableEntities,
    qotd: {
      prompt,
      myResponse,
      responses: todaysResponses.slice(0, 25).map((r) => ({ ...r, userName: lookupUserName(r.userId) }))
    },
    meetSomeone: {
      optedIn: myPreferences.meetSomeoneOptIn,
      optInMembersCount: optInMeetSomeoneCount,
      currentMatch
    },
    ownerAnalytics
  };
}

export function getPublicAchievementCardSummary(userId: string) {
  const db = getDatabase();
  const user = (db.users || []).find((u) => u.id === userId);
  if (!user) return null;

  const earnedBadges = (db.earnedBadges || [])
    .filter((b) => b.userId === userId)
    .sort((a, b) => b.awardedAt.localeCompare(a.awardedAt));
  const kudosReceivedCount = (db.kudosRecords || []).filter((k) => k.toUserId === userId).length;
  const maxStreak = (db.dailyCheckIns || [])
    .filter((c) => c.userId === userId)
    .reduce((m, c) => Math.max(m, c.longestStreak || c.streakCount || 0), 0);
  const completedTasksCount = (db.tasks || []).filter(
    (t) => t.assigneeId === userId && t.status === 'completed'
  ).length;
  const verifiedContribsCount = (db.contributions || []).filter(
    (c) => c.memberId === userId && c.reviewStatus === 'verified'
  ).length;

  return {
    earnedBadges: earnedBadges.slice(0, 12),
    kudosReceivedCount,
    maxStreak,
    completedTasksCount,
    verifiedContribsCount
  };
}

export function exportCommunityExperienceCsv(communityId: string, actorId: string, scopeKey?: string):
  | { ok: true; csv: string; filename: string }
  | { ok: false; error: string; upgradeUrl?: string } {
  const role = getUserRoleInCommunity(actorId, communityId);
  if (!['platform_admin', 'community_owner', 'admin'].includes(role)) {
    return { ok: false, error: 'Unauthorized: community owner or admin required.' };
  }
  const entCheck = verifyCommunityEntitlement(
    communityId,
    'experience_export_reports',
    undefined,
    scopeKey ? { scopeKey } : undefined
  );
  if (!entCheck.allowed) {
    return { ok: false, error: entCheck.reason || 'Pro plan required', upgradeUrl: entCheck.upgradeUrl };
  }

  const db = getDatabase();
  const comm = db.communities.find((c) => c.id === communityId);
  const users = getCommunityActiveUsers(communityId);
  const escapeCsv = (val: unknown) => {
    const raw = String(val ?? '');
    const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const lines: string[] = [
    ['UserId', 'Name', 'CheckIns', 'MaxStreak', 'VerifiedContributions', 'CompletedTasks', 'KudosReceived', 'BadgesEarned']
      .map(escapeCsv)
      .join(',')
  ];

  for (const u of users) {
    const s = getMemberVerifiedCountsForBadges(communityId, u.id);
    const badgesCount = (db.earnedBadges || []).filter(
      (b) => b.communityId === communityId && b.userId === u.id
    ).length;
    lines.push(
      [
        u.id,
        u.name,
        s.checkInsCount,
        s.maxStreak,
        s.verifiedContribs,
        s.completedTasks,
        s.kudosReceived,
        badgesCount
      ]
        .map(escapeCsv)
        .join(',')
    );
  }

  return {
    ok: true,
    csv: lines.join('\n'),
    filename: `${comm?.slug || communityId}-experience-report.csv`
  };
}
