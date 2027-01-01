// Community OS — Authoritative Personal Value & Organic Growth Engine Service
// Implements strict scope separation (personal | public | community), honest verification states,
// fork/remix attribution lineage, duplicate-vote protection, and cross-module linking.

import crypto from 'crypto';
import { getDatabase, isMembershipActive, saveDatabase } from '@/lib/db/store';
import { isValidHttpUrl } from '@/lib/services/validation';
import {
  checkPersonalQuota,
  recordPersonalUsage,
  refreshReferralQualification
} from '@/lib/services/personalEconomyService';
import { getPersonalShareLinkSlotSummary } from '@/lib/services/walletAndTrialsService';
import { createSignedDeepLink } from '@/lib/services/deepLinkService';
import type {
  DiscoveryCategory,
  FeedbackRequest,
  FocusDuration,
  FocusSprint,
  GrowthFunnelEvent,
  IdeaEntry,
  IdeaEntryKind,
  NextMoveItem,
  OpenProject,
  OpenRoom,
  OpenRoomOption,
  OpenRoomResponse,
  OpenRoomType,
  OwnerIntegrationProposal,
  PersonalIntentMode,
  PersonalPreferences,
  ProjectLink,
  ProjectStep,
  RelayChallenge,
  RelayChallengeCategory,
  ResourceScope,
  SkillDomain,
  SkillExchangeListing,
  SkillExchangeMatch,
  SkillLabPrompt,
  SkillProofSubmission,
  TimeBudgetMinutes,
  User
} from '@/lib/types';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, maxLen);
}

function cleanUrl(val: unknown): string | undefined {
  const s = cleanStr(val, 500);
  if (!s) return undefined;
  return isValidHttpUrl(s) ? s : undefined;
}

function cleanTagList(val: unknown, maxItems = 12): string[] {
  const raw = Array.isArray(val)
    ? val
    : typeof val === 'string'
      ? val.split(',')
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const t = cleanStr(String(item || ''), 40);
    if (!t) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

function getSafeAuthorInfo(userId: string | undefined): { id: string; name: string; avatar?: string; isPublic: boolean } {
  const db = getDatabase();
  const u = userId ? db.users.find((x) => x.id === userId) : undefined;
  if (!u) return { id: userId || 'anon', name: 'Community Member', isPublic: false };
  const isPublic = u.passport?.isPublic !== false && u.privacy?.allowDiscovery !== false;
  return {
    id: u.id,
    name: u.passport?.displayName || u.name || 'Community Member',
    avatar: u.avatar,
    isPublic
  };
}

function ensureGrowthArrays(db: ReturnType<typeof getDatabase>) {
  if (!db.openProjects) db.openProjects = [];
  if (!db.openRooms) db.openRooms = [];
  if (!db.skillProofs) db.skillProofs = [];
  if (!db.skillExchangeListings) db.skillExchangeListings = [];
  if (!db.skillExchangeMatches) db.skillExchangeMatches = [];
  if (!db.relayChallenges) db.relayChallenges = [];
  if (!db.feedbackRequests) db.feedbackRequests = [];
  if (!db.ideaEntries) db.ideaEntries = [];
  if (!db.focusSprints) db.focusSprints = [];
  if (!db.ownerIntegrationProposals) db.ownerIntegrationProposals = [];
  if (!db.growthEvents) db.growthEvents = [];
}

export function trackGrowthEvent(
  event: GrowthFunnelEvent['event'],
  opts: { userId?: string; entityType?: string; entityId?: string; referrerUserId?: string } = {}
) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  if (opts.userId) {
    const alreadyHasFirst = db.growthEvents!.some(
      (e) => e.userId === opts.userId && e.event === 'first_meaningful_action'
    );
    if (!alreadyHasFirst && event !== 'room_visit' && event !== 'share_clicked' && event !== 'challenge_passed' && event !== 'referral_signup') {
      db.growthEvents!.unshift({
        id: makeId('gev'),
        userId: opts.userId,
        event: 'first_meaningful_action',
        entityType: opts.entityType,
        entityId: opts.entityId,
        referrerUserId: opts.referrerUserId,
        createdAt: new Date().toISOString()
      });
    }
  }
  db.growthEvents!.unshift({
    id: makeId('gev'),
    userId: opts.userId,
    event,
    entityType: opts.entityType,
    entityId: opts.entityId,
    referrerUserId: opts.referrerUserId,
    createdAt: new Date().toISOString()
  });
  if (db.growthEvents!.length > 2000) {
    db.growthEvents = db.growthEvents!.slice(0, 2000);
  }
}

function isInQuietHours(startHHMM?: string, endHHMM?: string, now: Date = new Date()): boolean {
  if (!startHHMM || !endHHMM) return false;
  const parseMin = (v: string) => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const mm = Number(m[2]);
    if (h < 0 || h > 23 || mm < 0 || mm > 59) return null;
    return h * 60 + mm;
  };
  const s = parseMin(startHHMM);
  const e = parseMin(endHHMM);
  if (s === null || e === null || s === e) return false;
  const cur = now.getUTCHours() * 60 + now.getUTCMinutes();
  return s < e ? cur >= s && cur < e : cur >= s || cur < e;
}

export function isLikelyCrawler(userAgent?: string | null): boolean {
  const ua = String(userAgent || '').toLowerCase();
  if (!ua) return false;
  return /bot|crawler|spider|preview|facebookexternalhit|twitterbot|slackbot|telegrambot|discordbot|whatsapp|linkedinbot|headless|curl\/|wget\//.test(ua);
}

function addUserNotification(userId: string, title: string, message: string, link?: string) {
  const db = getDatabase();
  if (!userId) return;
  const target = db.users.find((u) => u.id === userId);
  if (!target) return;
  const prefs = target.notificationPreferences;
  if (prefs?.digestFrequency === 'off') return;
  const now = new Date();
  const cleanTitle = title.slice(0, 100);
  const cleanMsg = message.slice(0, 300);
  const quiet = isInQuietHours(prefs?.quietHoursStart, prefs?.quietHoursEnd, now);
  if (prefs?.groupSimilarEvents) {
    const hourAgo = now.getTime() - 60 * 60_000;
    const existing = db.notifications.find(
      (n) =>
        n.userId === userId &&
        !n.read &&
        n.title === cleanTitle &&
        new Date(n.createdAt).getTime() >= hourAgo
    );
    if (existing) {
      existing.message = cleanMsg;
      existing.createdAt = now.toISOString();
      return;
    }
  }
  db.notifications.unshift({
    id: makeId('ntf'),
    userId,
    communityId: 'personal',
    type: 'request',
    title: cleanTitle,
    message: quiet ? `[Quiet hours digest] ${cleanMsg}`.slice(0, 300) : cleanMsg,
    read: false,
    linkUrl: link || '/',
    channelAttempts: { inApp: !quiet, discord: false, telegram: false },
    createdAt: now.toISOString()
  });
}

// ---------------------------------------------------------------------------
// CURATED SKILL LAB PROMPTS (8 Domains — Real Practical Prompts)
// ---------------------------------------------------------------------------
export const SKILL_LAB_PROMPTS: SkillLabPrompt[] = [
  {
    id: 'lab_design_01',
    domain: 'design',
    titleEn: 'Redesign a Confusing Onboarding Card',
    titleAr: 'أعد تصميم بطاقة ترحيب مربكة',
    briefEn: 'Take any mobile onboarding step and simplify it into one clear goal, concise copy, and a single primary CTA.',
    briefAr: 'اختر خطوة ترحيب على الهاتف وبسّطها إلى هدف واحد واضح ونص مختصر وزر إجراء رئيسي واحد.',
    difficulty: 'beginner',
    estimatedMinutes: 20,
    deliverableHintEn: 'Figma link, screenshot URL, or before/after write-up',
    deliverableHintAr: 'رابط Figma أو صورة قبل/بعد أو شرح مقارن'
  },
  {
    id: 'lab_coding_01',
    domain: 'coding',
    titleEn: 'Build a Reusable Rate-Limited Fetch Utility',
    titleAr: 'ابنِ دالة جلب بيانات محمية بمعدل طلبات',
    briefEn: 'Implement a tiny TypeScript helper that retries transient failures with jittered backoff and clean error typing.',
    briefAr: 'اكتب دالة TypeScript صغيرة تعيد المحاولة عند الأخطاء المؤقتة مع تأخير تدريجي وأنواع أخطاء واضحة.',
    difficulty: 'intermediate',
    estimatedMinutes: 30,
    deliverableHintEn: 'GitHub gist/repo URL and short explanation of edge cases',
    deliverableHintAr: 'رابط GitHub/Gist مع شرح مختصر للحالات الحدية'
  },
  {
    id: 'lab_writing_01',
    domain: 'writing',
    titleEn: 'Write a 120-Word Product Value Brief',
    titleAr: 'اكتب شرح قيمة المنتج في 120 كلمة',
    briefEn: 'Explain a complex technical tool to a non-technical reader without buzzwords or filler.',
    briefAr: 'اشرح أداة تقنية معقدة لقارئ غير تقني بدون مصطلحات جوفاء أو حشو.',
    difficulty: 'beginner',
    estimatedMinutes: 15,
    deliverableHintEn: 'Link to doc or paste full draft with audience note',
    deliverableHintAr: 'رابط مستند أو نص الشرح الكامل مع تحديد الجمهور'
  },
  {
    id: 'lab_research_01',
    domain: 'research',
    titleEn: 'Synthesize 3 Sources Into One Decision Memo',
    titleAr: 'لخّص 3 مصادر في مذكرة قرار واحدة',
    briefEn: 'Compare 3 real public sources on one question and highlight trade-offs, risks, and a clear recommendation.',
    briefAr: 'قارن 3 مصادر حقيقية حول سؤال واحد وأبرز المفاضلات والمخاطر والتوصية النهائية.',
    difficulty: 'intermediate',
    estimatedMinutes: 25,
    deliverableHintEn: 'Memo URL with citations and conclusion',
    deliverableHintAr: 'رابط المذكرة مع المصادر والاستنتاج'
  },
  {
    id: 'lab_marketing_01',
    domain: 'marketing',
    titleEn: 'Craft an Organic Sharing Hook Without Spam',
    titleAr: 'صمّم فكرة مشاركة عضوية بدون إزعاج',
    briefEn: 'Propose one shareable artifact that gives recipients immediate value before asking them to sign up.',
    briefAr: 'اقترح محتوى قابلاً للمشاركة يقدم قيمة فورية للزائر قبل طلب التسجيل.',
    difficulty: 'beginner',
    estimatedMinutes: 15,
    deliverableHintEn: 'Brief link or structured campaign outline',
    deliverableHintAr: 'رابط الخطة أو هيكل الفكرة الكامل'
  },
  {
    id: 'lab_problem_01',
    domain: 'problem_analysis',
    titleEn: 'Root-Cause Map for a User Drop-Off',
    titleAr: 'تحليل السبب الجذري لتسرب المستخدمين',
    briefEn: 'Pick a real funnel step, list 3 testable hypotheses, and define the smallest experiment to validate #1.',
    briefAr: 'اختر خطوة حقيقية يغادر عندها المستخدمون، واكتب 3 فرضيات قابلة للاختبار وأصغر تجربة للتحقق.',
    difficulty: 'intermediate',
    estimatedMinutes: 20,
    deliverableHintEn: 'Diagram/doc URL or crisp breakdown',
    deliverableHintAr: 'رابط مخطط أو تحليل مختصر ومنظم'
  },
  {
    id: 'lab_translation_01',
    domain: 'translation',
    titleEn: 'Localize a UI Flow Naturally (EN ↔ AR)',
    titleAr: 'عرّب أو ترجم تدفق واجهة بشكل طبيعي (EN ↔ AR)',
    briefEn: 'Translate 10 microcopy UI strings keeping tone natural, RTL-friendly, and culturally clear.',
    briefAr: 'ترجم 10 نصوص قصيرة لواجهة مستخدم بأسلوب طبيعي ومتوافق مع اتجاه القراءة العربي.',
    difficulty: 'beginner',
    estimatedMinutes: 15,
    deliverableHintEn: 'Table link or bilingual list with rationale',
    deliverableHintAr: 'جدول مقارنة مع تبرير الخيارات اللغوية'
  },
  {
    id: 'lab_pm_01',
    domain: 'project_management',
    titleEn: 'Turn a Vague Idea Into a 2-Week Milestone Plan',
    titleAr: 'حوّل فكرة غامضة إلى خطة معالم لأسبوعين',
    briefEn: 'Break one product idea into scoped milestones, clear owners, risks, and measurable done criteria.',
    briefAr: 'قسّم فكرة منتج إلى معالم محددة ومسؤوليات واضحة ومخاطر ومعايير إنجاز قابلة للقياس.',
    difficulty: 'intermediate',
    estimatedMinutes: 20,
    deliverableHintEn: 'Project board URL or structured plan',
    deliverableHintAr: 'رابط لوحة المشروع أو خطة منظمة'
  }
];

// ---------------------------------------------------------------------------
// 1. PERSONAL ONBOARDING & PREFERENCES
// ---------------------------------------------------------------------------
const VALID_INTENTS = new Set<PersonalIntentMode>(['build', 'learn', 'help', 'discover', 'connect', 'play']);
const VALID_DISCOVERY = new Set<DiscoveryCategory>([
  'people', 'projects', 'rooms', 'challenges', 'exchange', 'ideas', 'feedback', 'skills', 'resources'
]);

export function getPersonalPreferences(userId: string): PersonalPreferences {
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  const stored = user?.personalPreferences;
  if (stored) {
    return {
      ...stored,
      intents: Array.isArray(stored.intents) ? stored.intents : [],
      interests: Array.isArray(stored.interests) ? stored.interests : [],
      targetSkills: Array.isArray(stored.targetSkills) ? stored.targetSkills : [],
      timeBudget: stored.timeBudget === 5 || stored.timeBudget === 30 ? stored.timeBudget : 15,
      hiddenDiscoveryCategories: Array.isArray(stored.hiddenDiscoveryCategories) ? stored.hiddenDiscoveryCategories : [],
      updatedAt: stored.updatedAt || new Date().toISOString()
    };
  }
  return {
    intents: [],
    interests: [],
    targetSkills: [],
    timeBudget: 15,
    hiddenDiscoveryCategories: [],
    updatedAt: new Date().toISOString()
  };
}

export function savePersonalPreferences(
  userId: string,
  patch: Partial<PersonalPreferences> & { markOnboardingComplete?: boolean }
): PersonalPreferences | null {
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return null;
  const current = getPersonalPreferences(userId);
  const intents = Array.isArray(patch.intents)
    ? Array.from(new Set(patch.intents.filter((x) => VALID_INTENTS.has(x))))
    : current.intents;
  const timeBudget: TimeBudgetMinutes =
    patch.timeBudget === 5 || patch.timeBudget === 15 || patch.timeBudget === 30
      ? patch.timeBudget
      : current.timeBudget;
  const hiddenDiscoveryCategories = Array.isArray(patch.hiddenDiscoveryCategories)
    ? Array.from(new Set(patch.hiddenDiscoveryCategories.filter((x) => VALID_DISCOVERY.has(x))))
    : current.hiddenDiscoveryCategories;

  const next: PersonalPreferences = {
    intents,
    interests: patch.interests !== undefined ? cleanTagList(patch.interests, 15) : current.interests,
    targetSkills: patch.targetSkills !== undefined ? cleanTagList(patch.targetSkills, 15) : current.targetSkills,
    timeBudget,
    hiddenDiscoveryCategories,
    onboardingCompletedAt:
      current.onboardingCompletedAt || (patch.markOnboardingComplete || intents.length > 0 ? new Date().toISOString() : undefined),
    updatedAt: new Date().toISOString()
  };
  user.personalPreferences = next;
  saveDatabase(db);
  if (next.onboardingCompletedAt) {
    refreshReferralQualification(userId);
  }
  return next;
}

// ---------------------------------------------------------------------------
// 2. OPEN PROJECTS + FORK / REMIX + CROSS-MODULE PROMOTION
// ---------------------------------------------------------------------------
export function createOpenProject(
  ownerId: string,
  input: {
    title: string;
    summary?: string;
    goal?: string;
    scope?: ResourceScope;
    communityId?: string;
    tags?: string[] | string;
    steps?: Array<{ title: string; milestone?: string } | string>;
    links?: Array<{ label: string; url: string; kind?: ProjectLink['kind'] }>;
    helpRequestNote?: string;
    status?: 'draft' | 'active' | 'seeking_help';
    sourceIdeaId?: string;
    sourceRoomId?: string;
  }
): { ok: true; project: OpenProject } | { ok: false; error: string; status?: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const title = cleanStr(input.title, 120);
  if (title.length < 3) return { ok: false, error: 'Project title must be at least 3 characters.' };

  const scope: ResourceScope =
    input.scope === 'public' || input.scope === 'community' ? input.scope : 'personal';
  const communityId = scope === 'community' ? cleanStr(input.communityId, 100) || undefined : undefined;
  if (scope === 'community') {
    if (!communityId) {
      return { ok: false, error: 'A valid communityId is required for community-scoped projects.' };
    }
    const targetComm = (db.communities || []).find((c) => c.id === communityId);
    const isOwner = targetComm?.ownerId === ownerId;
    const isMember = (db.memberships || []).some(
      (m) => m.communityId === communityId && m.userId === ownerId && isMembershipActive(m)
    );
    if (!targetComm || (!isOwner && !isMember)) {
      return { ok: false, error: 'Forbidden: verified membership or ownership in the selected community is required.', status: 403 };
    }
  }
  const initialStatus: OpenProject['status'] =
    input.status === 'draft' ? 'draft' : input.helpRequestNote ? 'seeking_help' : 'active';
  if (scope !== 'community' && initialStatus !== 'draft') {
    const quota = checkPersonalQuota(ownerId, 'active_open_projects');
    if (!quota.ok) return { ok: false, error: quota.error, status: 429, code: quota.code };
    if (scope === 'public') {
      const slots = getPersonalShareLinkSlotSummary(ownerId);
      if (slots.remainingSlots <= 0) {
        return {
          ok: false,
          status: 429,
          code: 'share_link_slots_exhausted',
          error: `Active personal share-link slots reached (${slots.usedSlots}/${slots.totalSlots}). Set a link private/archived or unlock +${slots.addonPackSlots} slots for ${slots.addonPackCostCredits} Credits (${slots.addonPackDays} days).`
        };
      }
    }
  }
  const now = new Date().toISOString();

  const steps: ProjectStep[] = [];
  for (const s of (Array.isArray(input.steps) ? input.steps : []).slice(0, 25)) {
    const t = typeof s === 'string' ? cleanStr(s, 140) : cleanStr(s?.title, 140);
    if (!t) continue;
    const m = typeof s === 'object' && s?.milestone ? cleanStr(s.milestone, 80) : undefined;
    steps.push({ id: makeId('pst'), title: t, milestone: m, done: false });
  }

  const links: ProjectLink[] = [];
  for (const l of (Array.isArray(input.links) ? input.links : []).slice(0, 15)) {
    const url = cleanUrl(l?.url);
    if (!url) continue;
    links.push({
      id: makeId('plk'),
      label: cleanStr(l.label, 80) || url,
      url,
      kind: l.kind || 'other'
    });
  }

  const project: OpenProject = {
    id: makeId('prj'),
    ownerId,
    scope,
    communityId,
    title,
    summary: cleanStr(input.summary, 600),
    goal: cleanStr(input.goal, 400),
    tags: cleanTagList(input.tags, 10),
    status: initialStatus,
    steps,
    links,
    progressLog: [],
    collaboratorIds: [],
    helpRequestNote: cleanStr(input.helpRequestNote, 400) || undefined,
    sourceIdeaId: cleanStr(input.sourceIdeaId, 100) || undefined,
    sourceRoomId: cleanStr(input.sourceRoomId, 100) || undefined,
    forkCount: 0,
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  db.openProjects!.unshift(project);
  trackGrowthEvent('project_created', { userId: ownerId, entityType: 'project', entityId: project.id });
  saveDatabase(db);
  refreshReferralQualification(ownerId, { meaningfulActionType: 'project_created' });
  return { ok: true, project };
}

export function updateOpenProject(
  actorId: string,
  projectId: string,
  patch: {
    title?: string;
    summary?: string;
    goal?: string;
    scope?: ResourceScope;
    status?: OpenProject['status'];
    tags?: string[] | string;
    helpRequestNote?: string;
    addStep?: { title: string; milestone?: string };
    toggleStepId?: string;
    addLink?: { label: string; url: string; kind?: ProjectLink['kind'] };
    addProgressNote?: string;
    addCollaboratorId?: string;
    addCollaboratorIdentifier?: string;
  }
): { ok: true; project: OpenProject } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const project = db.openProjects!.find((p) => p.id === projectId);
  if (!project) return { ok: false, error: 'Project not found.', status: 404 };
  const isOwner = project.ownerId === actorId;
  const isCollab = project.collaboratorIds.includes(actorId);
  if (!isOwner && !isCollab) {
    return { ok: false, error: 'Forbidden: only owner or collaborator can update this project.', status: 403 };
  }

  if (isOwner) {
    if (patch.title !== undefined) {
      const t = cleanStr(patch.title, 120);
      if (t.length >= 3) project.title = t;
    }
    if (patch.summary !== undefined) project.summary = cleanStr(patch.summary, 600);
    if (patch.goal !== undefined) project.goal = cleanStr(patch.goal, 400);
    const prevWasPublicSlot = project.scope === 'public' && project.status !== 'archived' && project.status !== 'draft';
    if (patch.scope === 'personal' || patch.scope === 'public') {
      project.scope = patch.scope;
      project.communityId = undefined;
    } else if (patch.scope === 'community') {
      const targetCommunityId = project.communityId;
      if (!targetCommunityId) {
        return { ok: false, error: 'Cannot switch a personal/public project to community scope without a valid communityId.', status: 400 };
      }
      const targetComm = (db.communities || []).find((c) => c.id === targetCommunityId);
      const isCommOwner = targetComm?.ownerId === actorId;
      const isCommMember = (db.memberships || []).some(
        (m) => m.communityId === targetCommunityId && m.userId === actorId && isMembershipActive(m)
      );
      if (!targetComm || (!isCommOwner && !isCommMember)) {
        return { ok: false, error: 'Forbidden: verified membership or ownership in the community is required.', status: 403 };
      }
      project.scope = 'community';
    }
    const nextStatus =
      patch.status && ['draft', 'active', 'paused', 'seeking_help', 'completed', 'archived'].includes(patch.status)
        ? patch.status
        : project.status;
    const willBePublicSlot = project.scope === 'public' && nextStatus !== 'archived' && nextStatus !== 'draft';
    if (!prevWasPublicSlot && willBePublicSlot) {
      const slots = getPersonalShareLinkSlotSummary(project.ownerId);
      if (slots.remainingSlots <= 0) {
        return {
          ok: false,
          status: 429,
          code: 'share_link_slots_exhausted',
          error: `Active personal share-link slots reached (${slots.usedSlots}/${slots.totalSlots}). Set a link private/archived or unlock +${slots.addonPackSlots} slots for ${slots.addonPackCostCredits} Credits (${slots.addonPackDays} days).`
        };
      }
    }
    if (patch.status && ['draft', 'active', 'paused', 'seeking_help', 'completed', 'archived'].includes(patch.status)) {
      const wasActive = project.status === 'active' || project.status === 'seeking_help';
      const willBeActive = patch.status === 'active' || patch.status === 'seeking_help';
      if (!wasActive && willBeActive && project.scope !== 'community') {
        const quota = checkPersonalQuota(project.ownerId, 'active_open_projects');
        if (!quota.ok) {
          return { ok: false, error: quota.error, status: 429, code: quota.code };
        }
      }
      project.status = patch.status;
    }
    if (patch.tags !== undefined) project.tags = cleanTagList(patch.tags, 10);
    if (patch.helpRequestNote !== undefined) {
      project.helpRequestNote = cleanStr(patch.helpRequestNote, 400) || undefined;
    }
    const collabLookup = cleanStr(patch.addCollaboratorId || patch.addCollaboratorIdentifier, 160);
    if (collabLookup) {
      const lookupLower = collabLookup.toLowerCase();
      const targetUser = db.users.find(
        (u) =>
          u.id === collabLookup ||
          (u.email && u.email.toLowerCase() === lookupLower) ||
          (u.name && u.name.toLowerCase() === lookupLower)
      );
      if (!targetUser) {
        return { ok: false, error: 'Collaborator account not found (enter an exact user ID, email, or display name).', status: 404 };
      }
      if (targetUser.id === project.ownerId) {
        return { ok: false, error: 'You are already the owner of this project.', status: 400 };
      }
      if (!project.collaboratorIds.includes(targetUser.id)) {
        project.collaboratorIds.push(targetUser.id);
        addUserNotification(targetUser.id, 'Added to Open Project', `You were invited to collaborate on "${project.title}".`, `/project/${project.id}`);
      }
    }
  }

  if (patch.addStep?.title) {
    const stTitle = cleanStr(patch.addStep.title, 140);
    if (stTitle) {
      project.steps.push({
        id: makeId('pst'),
        title: stTitle,
        milestone: cleanStr(patch.addStep.milestone, 80) || undefined,
        done: false
      });
    }
  }
  if (patch.toggleStepId) {
    const step = project.steps.find((s) => s.id === patch.toggleStepId);
    if (step) {
      step.done = !step.done;
      step.completedAt = step.done ? new Date().toISOString() : undefined;
      trackGrowthEvent('project_progressed', { userId: actorId, entityType: 'project', entityId: project.id });
    }
  }
  if (patch.addLink?.url) {
    const u = cleanUrl(patch.addLink.url);
    if (!u) return { ok: false, error: 'Invalid URL. Use https:// or http://.', status: 400 };
    project.links.push({
      id: makeId('plk'),
      label: cleanStr(patch.addLink.label, 80) || u,
      url: u,
      kind: patch.addLink.kind || 'other'
    });
  }
  if (patch.addProgressNote) {
    const note = cleanStr(patch.addProgressNote, 500);
    if (note) {
      project.progressLog.unshift({
        id: makeId('prg'),
        authorId: actorId,
        note,
        createdAt: new Date().toISOString()
      });
      trackGrowthEvent('project_progressed', { userId: actorId, entityType: 'project', entityId: project.id });
    }
  }

  project.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, project };
}

export function forkOpenProject(
  actorId: string,
  projectId: string
): { ok: true; project: OpenProject } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const source = db.openProjects!.find((p) => p.id === projectId);
  if (!source) return { ok: false, error: 'Project not found.', status: 404 };
  if (source.scope !== 'public' && source.ownerId !== actorId) {
    return { ok: false, error: 'Private projects cannot be forked without owner permission.', status: 403 };
  }
  const quota = checkPersonalQuota(actorId, 'active_open_projects');
  if (!quota.ok) {
    return { ok: false, error: quota.error, status: 429, code: quota.code };
  }
  const now = new Date().toISOString();
  const fork: OpenProject = {
    id: makeId('prj'),
    ownerId: actorId,
    scope: source.scope === 'public' ? 'public' : 'personal',
    title: `${source.title} (Remix)`.slice(0, 120),
    summary: source.summary,
    goal: source.goal,
    tags: [...source.tags],
    status: 'active',
    steps: source.steps.map((s) => ({ id: makeId('pst'), title: s.title, milestone: s.milestone, done: false })),
    links: source.links.map((l) => ({ ...l, id: makeId('plk') })),
    progressLog: [
      {
        id: makeId('prg'),
        authorId: actorId,
        note: `Forked & remixed from "${source.title}".`,
        createdAt: now
      }
    ],
    collaboratorIds: [],
    parentProjectId: source.id,
    rootProjectId: source.rootProjectId || source.id,
    originalAuthorId: source.originalAuthorId || source.ownerId,
    forkCount: 0,
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  source.forkCount = (source.forkCount || 0) + 1;
  db.openProjects!.unshift(fork);
  trackGrowthEvent('project_forked', {
    userId: actorId,
    entityType: 'project',
    entityId: fork.id,
    referrerUserId: source.ownerId
  });
  if (source.ownerId !== actorId) {
    addUserNotification(source.ownerId, 'Project Remixed', `Someone forked your public project "${source.title}".`, `/project/${fork.id}`);
  }
  saveDatabase(db);
  return { ok: true, project: fork };
}

export function promoteProjectToPortfolio(
  actorId: string,
  projectId: string
): { ok: true; portfolioItemId: string } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const project = db.openProjects!.find((p) => p.id === projectId);
  if (!project) return { ok: false, error: 'Project not found.', status: 404 };
  if (project.ownerId !== actorId) return { ok: false, error: 'Only the project owner can add it to their Portfolio.', status: 403 };
  if (project.promotedToPortfolioId) {
    return { ok: true, portfolioItemId: project.promotedToPortfolioId };
  }
  const doneCount = project.steps.filter((s) => s.done).length;
  const item = {
    id: makeId('pf'),
    userId: actorId,
    title: project.title,
    communityName: 'Personal Open Project',
    role: 'Project Creator',
    verifiedDate: new Date().toISOString().slice(0, 10),
    summary: project.summary || project.goal || `Completed ${doneCount}/${project.steps.length} steps.`,
    tags: project.tags.length > 0 ? project.tags : ['project'],
    evidenceUrl: `/project/${project.id}`,
    isPublic: project.scope === 'public',
    verificationStatus: 'personal_entry' as const,
    sourceProjectId: project.id
  };
  db.portfolioItems.unshift(item as any);
  project.promotedToPortfolioId = item.id;
  project.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, portfolioItemId: item.id };
}

export function promoteProjectToChallenge(
  actorId: string,
  projectId: string
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const project = db.openProjects!.find((p) => p.id === projectId);
  if (!project) return { ok: false, error: 'Project not found.', status: 404 };
  if (project.ownerId !== actorId && project.scope !== 'public') {
    return { ok: false, error: 'Only public projects or your own project can become a Challenge Relay.', status: 403 };
  }
  if (project.promotedToChallengeId && project.ownerId === actorId) {
    const existing = db.relayChallenges!.find((c) => c.id === project.promotedToChallengeId);
    if (existing) return { ok: true, challenge: existing };
  }
  const created = createRelayChallenge(actorId, {
    title: `Build / Remix: ${project.title}`,
    description: project.goal || project.summary || `Create your own version or improvement of "${project.title}".`,
    rules: 'Share a link or short summary of what you built or improved. Credit stays linked to the source project.',
    category: 'project',
    difficulty: 'medium',
    skillTags: project.tags.length > 0 ? project.tags : ['project'],
    sourceProjectId: project.id
  });
  if (!created.ok) {
    const isQuota = /limit|quota/i.test(created.error || '');
    return { ok: false, error: created.error, status: isQuota ? 429 : 400 };
  }
  if (project.ownerId === actorId) {
    project.promotedToChallengeId = created.challenge.id;
    project.updatedAt = new Date().toISOString();
    saveDatabase(db);
  }
  return { ok: true, challenge: created.challenge };
}

// ---------------------------------------------------------------------------
// 3. OPEN ROOMS (Priority #1 Organic Growth Engine)
// ---------------------------------------------------------------------------
const VALID_ROOM_TYPES = new Set<OpenRoomType>([
  'help_decide', 'review_work', 'improve_idea', 'quick_vote', 'brainstorm'
]);

export function createOpenRoom(
  ownerId: string,
  input: {
    type: OpenRoomType;
    title: string;
    question: string;
    description?: string;
    materialUrl?: string;
    options?: Array<{ label: string; description?: string; url?: string } | string>;
    scope?: ResourceScope;
    communityId?: string;
    allowGuestVote?: boolean;
    allowGuestComment?: boolean;
    allowReason?: boolean;
    allowVoteChange?: boolean;
    resultsVisibility?: 'always' | 'after_vote' | 'after_close';
    expiresInDays?: number;
    status?: 'draft' | 'open';
  }
): { ok: true; room: OpenRoom } | { ok: false; error: string; status?: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const type: OpenRoomType = VALID_ROOM_TYPES.has(input.type) ? input.type : 'help_decide';
  const title = cleanStr(input.title, 120);
  const question = cleanStr(input.question, 300);
  if (title.length < 3 || question.length < 5) {
    return { ok: false, error: 'Room title (min 3 chars) and question (min 5 chars) are required.' };
  }
  const initialStatus: OpenRoom['status'] = input.status === 'draft' ? 'draft' : 'open';
  const roomScope: ResourceScope =
    input.scope === 'personal' || input.scope === 'community' ? input.scope : 'public';
  if (initialStatus === 'open') {
    const activeQuota = checkPersonalQuota(ownerId, 'active_open_rooms');
    if (!activeQuota.ok) return { ok: false, error: activeQuota.error, status: 429, code: activeQuota.code };
    const monthlyQuota = checkPersonalQuota(ownerId, 'new_open_rooms_monthly');
    if (!monthlyQuota.ok) return { ok: false, error: monthlyQuota.error, status: 429, code: monthlyQuota.code };
    if (roomScope !== 'personal') {
      const slots = getPersonalShareLinkSlotSummary(ownerId);
      if (slots.remainingSlots <= 0) {
        return {
          ok: false,
          status: 429,
          code: 'share_link_slots_exhausted',
          error: `Active personal share-link slots reached (${slots.usedSlots}/${slots.totalSlots}). Close/archive a room or unlock +${slots.addonPackSlots} slots for ${slots.addonPackCostCredits} Credits (${slots.addonPackDays} days).`
        };
      }
    }
  }

  const options: OpenRoomOption[] = [];
  for (const o of (Array.isArray(input.options) ? input.options : []).slice(0, 10)) {
    const label = typeof o === 'string' ? cleanStr(o, 120) : cleanStr(o?.label, 120);
    if (!label) continue;
    options.push({
      id: makeId('opt'),
      label,
      description: typeof o === 'object' ? cleanStr(o.description, 240) || undefined : undefined,
      url: typeof o === 'object' ? cleanUrl(o.url) : undefined,
      voteCount: 0
    });
  }

  if ((type === 'help_decide' || type === 'quick_vote') && options.length < 2) {
    return { ok: false, error: 'Decision and Quick Vote rooms require at least 2 options.' };
  }

  const days = Number(input.expiresInDays);
  const expiresAt =
    Number.isFinite(days) && days > 0 && days <= 90
      ? new Date(Date.now() + days * 86_400_000).toISOString()
      : undefined;

  let roomCommunityId: string | undefined;
  if (roomScope === 'community') {
    roomCommunityId = cleanStr(input.communityId, 100) || undefined;
    if (!roomCommunityId) {
      return { ok: false, error: 'A valid communityId is required for community-scoped rooms.' };
    }
    const targetComm = (db.communities || []).find((c) => c.id === roomCommunityId);
    const isOwner = targetComm?.ownerId === ownerId;
    const isMember = (db.memberships || []).some(
      (m) => m.communityId === roomCommunityId && m.userId === ownerId && isMembershipActive(m)
    );
    if (!targetComm || (!isOwner && !isMember)) {
      return { ok: false, error: 'Forbidden: verified membership or ownership in the selected community is required.', status: 403 };
    }
  }

  const now = new Date().toISOString();
  const room: OpenRoom = {
    id: makeId('rm'),
    ownerId,
    scope: roomScope,
    communityId: roomCommunityId,
    type,
    title,
    question,
    description: cleanStr(input.description, 1000) || undefined,
    materialUrl: cleanUrl(input.materialUrl),
    options,
    votes: [],
    responses: [],
    allowGuestVote: input.allowGuestVote !== false,
    allowGuestComment: input.allowGuestComment !== false,
    allowReason: input.allowReason !== false,
    allowVoteChange: Boolean(input.allowVoteChange),
    resultsVisibility:
      input.resultsVisibility === 'after_vote' || input.resultsVisibility === 'after_close'
        ? input.resultsVisibility
        : 'always',
    status: input.status === 'draft' ? 'draft' : 'open',
    expiresAt,
    viewCount: 0,
    shareClicks: 0,
    referredUserIds: [],
    createdAt: now,
    updatedAt: now
  };
  db.openRooms!.unshift(room);
  trackGrowthEvent('room_created', { userId: ownerId, entityType: 'room', entityId: room.id });
  saveDatabase(db);
  if (initialStatus === 'open') {
    recordPersonalUsage(ownerId, 'new_open_rooms_monthly', { entityId: room.id, idempotencyKey: `room_create:${room.id}` });
    refreshReferralQualification(ownerId, { meaningfulActionType: 'room_created' });
  }
  return { ok: true, room };
}

export function voteInOpenRoom(
  roomId: string,
  input: {
    optionId: string;
    userId?: string;
    guestToken?: string;
    reason?: string;
    authorName?: string;
  }
): { ok: true; room: OpenRoom } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const room = db.openRooms!.find((r) => r.id === roomId);
  if (!room) return { ok: false, error: 'Open Room not found.', status: 404 };
  if (room.status === 'draft') return { ok: false, error: 'This Open Room is still a draft and not accepting votes yet.', status: 400 };
  if (room.status !== 'open') return { ok: false, error: 'This Open Room is closed.', status: 400 };
  if (room.expiresAt && new Date(room.expiresAt).getTime() < Date.now()) {
    return { ok: false, error: 'This Open Room has expired.', status: 400 };
  }
  if (!input.userId && !room.allowGuestVote) {
    return { ok: false, error: 'Please sign in to vote in this room.', status: 401 };
  }
  const option = room.options.find((o) => o.id === input.optionId);
  if (!option) return { ok: false, error: 'Selected option does not exist.', status: 400 };

  const voterKey = input.userId
    ? `user:${input.userId}`
    : `guest:${crypto.createHash('sha256').update(String(input.guestToken || '')).digest('hex').slice(0, 24)}`;

  if (!input.userId && !input.guestToken) {
    return { ok: false, error: 'Visitor verification token missing.', status: 400 };
  }
  const existingVote = room.votes.find((v) => v.voterKey === voterKey);
  if (existingVote && !room.allowVoteChange) {
    return { ok: false, error: 'You have already voted in this Open Room.', status: 409 };
  }

  const cleanedReason = room.allowReason === false ? '' : input.reason ? cleanStr(input.reason, 400) : '';
  if (cleanedReason) {
    const roomRespQuota = checkPersonalQuota(room.ownerId, 'room_valid_responses', { roomId: room.id });
    if (!roomRespQuota.ok) {
      return { ok: false, error: roomRespQuota.error, status: 429, code: roomRespQuota.code };
    }
  }

  const now = new Date().toISOString();
  if (existingVote) {
    const prevOpt = room.options.find((o) => o.id === existingVote.optionId);
    if (prevOpt && prevOpt.id !== option.id && prevOpt.voteCount > 0) prevOpt.voteCount -= 1;
    if (existingVote.optionId !== option.id) option.voteCount += 1;
    existingVote.optionId = option.id;
    existingVote.reason = cleanedReason || existingVote.reason;
    existingVote.createdAt = now;
  } else {
    room.votes.push({
      id: makeId('vt'),
      voterKey,
      userId: input.userId,
      optionId: option.id,
      reason: cleanedReason || undefined,
      createdAt: now
    });
    option.voteCount += 1;
  }
  if (cleanedReason) {
    const authorName = input.userId ? getSafeAuthorInfo(input.userId).name : cleanStr(input.authorName, 60) || 'Guest';
    room.responses.unshift({
      id: makeId('rsp'),
      authorId: input.userId,
      authorName,
      body: cleanedReason,
      kind: 'vote_note',
      createdAt: now
    });
  }
  room.updatedAt = now;
  trackGrowthEvent('room_response', {
    userId: input.userId,
    entityType: 'room',
    entityId: room.id,
    referrerUserId: room.ownerId
  });
  if (room.ownerId !== input.userId) {
    addUserNotification(room.ownerId, 'New Open Room Vote', `Someone voted "${option.label}" in "${room.title}".`, `/room/${room.id}`);
  }
  saveDatabase(db);
  return { ok: true, room };
}

export function respondInOpenRoom(
  roomId: string,
  input: {
    userId?: string;
    authorName?: string;
    body: string;
    kind?: OpenRoomResponse['kind'];
    resourceUrl?: string;
  }
): { ok: true; response: OpenRoomResponse; room: OpenRoom } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const room = db.openRooms!.find((r) => r.id === roomId);
  if (!room) return { ok: false, error: 'Open Room not found.', status: 404 };
  if (room.status === 'draft') return { ok: false, error: 'This Open Room is still a draft and not accepting responses yet.', status: 400 };
  if (room.status !== 'open') return { ok: false, error: 'This Open Room is closed.', status: 400 };
  if (room.expiresAt && new Date(room.expiresAt).getTime() < Date.now()) {
    return { ok: false, error: 'This Open Room has expired.', status: 400 };
  }
  if (!input.userId && !room.allowGuestComment) {
    return { ok: false, error: 'Please sign in to respond in this room.', status: 401 };
  }
  const body = cleanStr(input.body, 1000);
  if (body.length < 3) return { ok: false, error: 'Response must be at least 3 characters.', status: 400 };
  const roomRespQuota = checkPersonalQuota(room.ownerId, 'room_valid_responses', { roomId: room.id });
  if (!roomRespQuota.ok) return { ok: false, error: roomRespQuota.error, status: 429, code: roomRespQuota.code };

  const kind: OpenRoomResponse['kind'] =
    input.kind && ['feedback', 'suggestion', 'step', 'idea', 'collab_offer', 'vote_note'].includes(input.kind)
      ? input.kind
      : 'feedback';

  const authorName = input.userId ? getSafeAuthorInfo(input.userId).name : cleanStr(input.authorName, 60) || 'Guest';
  const resp: OpenRoomResponse = {
    id: makeId('rsp'),
    authorId: input.userId,
    authorName,
    body,
    kind,
    resourceUrl: cleanUrl(input.resourceUrl),
    createdAt: new Date().toISOString()
  };
  room.responses.unshift(resp);
  room.updatedAt = new Date().toISOString();
  trackGrowthEvent('room_response', {
    userId: input.userId,
    entityType: 'room',
    entityId: room.id,
    referrerUserId: room.ownerId
  });
  if (room.ownerId !== input.userId) {
    addUserNotification(room.ownerId, 'New Open Room Response', `${authorName} responded to "${room.title}".`, `/room/${room.id}`);
  }
  saveDatabase(db);
  if (input.userId) refreshReferralQualification(input.userId, { meaningfulActionType: 'room_response' });
  return { ok: true, response: resp, room };
}

export function updateOpenRoomStatus(
  actorId: string,
  roomId: string,
  status: OpenRoom['status']
): { ok: true; room: OpenRoom } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const room = db.openRooms!.find((r) => r.id === roomId);
  if (!room) return { ok: false, error: 'Room not found.', status: 404 };
  if (room.ownerId !== actorId) return { ok: false, error: 'Only the room owner can change its status.', status: 403 };
  if (!['draft', 'open', 'closed', 'archived'].includes(status)) {
    return { ok: false, error: 'Invalid status.', status: 400 };
  }
  if (room.status !== 'open' && status === 'open') {
    const activeQuota = checkPersonalQuota(room.ownerId, 'active_open_rooms');
    if (!activeQuota.ok) {
      return { ok: false, error: activeQuota.error, status: 429, code: activeQuota.code };
    }
    if (room.scope !== 'personal') {
      const slots = getPersonalShareLinkSlotSummary(room.ownerId);
      if (slots.remainingSlots <= 0) {
        return {
          ok: false,
          status: 429,
          code: 'share_link_slots_exhausted',
          error: `Active personal share-link slots reached (${slots.usedSlots}/${slots.totalSlots}). Close/archive a room or unlock +${slots.addonPackSlots} slots for ${slots.addonPackCostCredits} Credits (${slots.addonPackDays} days).`
        };
      }
    }
  }
  room.status = status;
  room.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, room };
}

export function promoteRoomToProject(
  actorId: string,
  roomId: string
): { ok: true; project: OpenProject } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const room = db.openRooms!.find((r) => r.id === roomId);
  if (!room) return { ok: false, error: 'Room not found.', status: 404 };
  if (room.ownerId !== actorId) return { ok: false, error: 'Only the room owner can convert it to a project.', status: 403 };
  const res = createOpenProject(actorId, {
    title: room.title,
    summary: room.description || room.question,
    goal: room.question,
    scope: 'public',
    tags: [room.type.replace('_', '-')],
    steps: room.responses.slice(0, 5).map((r) => ({ title: r.body.slice(0, 100) })),
    sourceRoomId: room.id
  });
  if (!res.ok) return { ok: false, error: res.error, status: res.status || 400, code: res.code };
  room.promotedToProjectId = res.project.id;
  room.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, project: res.project };
}

// ---------------------------------------------------------------------------
// 4. SKILL PROOF LAB (Honest 4-stage Verification + Peer Reviews)
// ---------------------------------------------------------------------------
const VALID_DOMAINS = new Set<SkillDomain>([
  'design', 'coding', 'writing', 'research', 'marketing', 'problem_analysis', 'translation', 'project_management'
]);

export function submitSkillProof(
  userId: string,
  input: {
    promptId?: string;
    sourceRelayChallengeId?: string;
    domain: SkillDomain;
    skillName: string;
    title: string;
    evidenceUrl?: string;
    explanation: string;
    isPublic?: boolean;
  }
): { ok: true; proof: SkillProofSubmission } | { ok: false; error: string; status?: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const domain: SkillDomain = VALID_DOMAINS.has(input.domain) ? input.domain : 'coding';
  const skillName = cleanStr(input.skillName, 60);
  const title = cleanStr(input.title, 120);
  const explanation = cleanStr(input.explanation, 1500);
  const evidenceUrl = cleanUrl(input.evidenceUrl);

  if (!skillName || title.length < 3 || explanation.length < 15) {
    return { ok: false, error: 'Skill name, title (min 3 chars), and explanation (min 15 chars) are required.' };
  }
  const proofQuota = checkPersonalQuota(userId, 'skill_proof_submissions_monthly');
  if (!proofQuota.ok) return { ok: false, error: proofQuota.error, status: 429, code: proofQuota.code };
  const now = new Date().toISOString();
  // STRICT HONESTY: self-declared without evidence stays self_declared; with evidence becomes evidence_submitted. Never auto-verified!
  const status = evidenceUrl ? 'evidence_submitted' : 'self_declared';
  const proof: SkillProofSubmission = {
    id: makeId('prf'),
    userId,
    promptId: cleanStr(input.promptId, 80) || undefined,
    sourceRelayChallengeId: cleanStr(input.sourceRelayChallengeId, 80) || undefined,
    domain,
    skillName,
    title,
    evidenceUrl,
    explanation,
    status,
    reviews: [],
    isPublic: input.isPublic === true,
    verificationHistory: [],
    createdAt: now,
    updatedAt: now
  };
  db.skillProofs!.unshift(proof);
  trackGrowthEvent('proof_submitted', { userId, entityType: 'proof', entityId: proof.id });
  saveDatabase(db);
  recordPersonalUsage(userId, 'skill_proof_submissions_monthly', { entityId: proof.id, idempotencyKey: `proof_submit:${proof.id}` });
  refreshReferralQualification(userId, { meaningfulActionType: 'skill_proof' });
  return { ok: true, proof };
}

export function reviewSkillProof(
  reviewerId: string,
  proofId: string,
  input: {
    rating: number;
    feedback: string;
    recommendsVerify?: boolean;
    decision?: 'peer_approve' | 'request_revision' | 'reject' | 'verify';
  }
): { ok: true; proof: SkillProofSubmission } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const proof = db.skillProofs!.find((p) => p.id === proofId);
  if (!proof) return { ok: false, error: 'Skill proof not found.', status: 404 };
  if (proof.userId === reviewerId) return { ok: false, error: 'You cannot review your own skill proof.', status: 403 };
  if (!proof.isPublic) return { ok: false, error: 'This skill proof is private.', status: 403 };
  if (proof.reviews.some((r) => r.reviewerId === reviewerId)) {
    return { ok: false, error: 'You have already reviewed this proof.', status: 409 };
  }
  const feedback = cleanStr(input.feedback, 800);
  if (feedback.length < 10) return { ok: false, error: 'Feedback must be at least 10 characters.', status: 400 };
  const rNum = Math.min(5, Math.max(1, Math.round(Number(input.rating) || 4))) as 1 | 2 | 3 | 4 | 5;
  const reviewerName = getSafeAuthorInfo(reviewerId).name;
  const now = new Date().toISOString();
  const reviewer = db.users.find((u) => u.id === reviewerId);
  const isAdmin = reviewer?.platformRole === 'platform_admin';
  const requestedDecision = input.decision || (input.recommendsVerify ? (isAdmin ? 'verify' : 'peer_approve') : 'peer_approve');
  if (requestedDecision === 'verify' && !isAdmin) {
    return { ok: false, error: 'Only a platform administrator can grant Verified status; peer reviews advance proofs to peer_reviewed.', status: 403 };
  }

  proof.reviews.push({
    id: makeId('prv'),
    reviewerId,
    reviewerName,
    rating: rNum,
    feedback,
    recommendsVerify: requestedDecision === 'verify' || Boolean(input.recommendsVerify),
    decision: requestedDecision,
    createdAt: now
  });

  // Honest anti-collusion status transition:
  // - Regular peer reviews ONLY advance status to 'peer_reviewed' or 'revision_requested' (never auto-verified by arbitrary accounts).
  // - 'verified' requires a platform_admin explicitly recommending verification WITH submitted evidenceUrl.
  const prevStatus = proof.status;
  if (!Array.isArray(proof.verificationHistory)) proof.verificationHistory = [];
  if (requestedDecision === 'request_revision' || requestedDecision === 'reject') {
    if (proof.status !== 'verified') {
      proof.status = 'revision_requested';
      proof.verificationHistory.push({
        actorId: reviewerId,
        fromStatus: prevStatus,
        toStatus: 'revision_requested',
        reason: requestedDecision === 'reject' ? 'peer_rejected_evidence' : 'revision_requested',
        at: now
      });
    }
  } else if (proof.evidenceUrl && isAdmin && (requestedDecision === 'verify' || input.recommendsVerify)) {
    proof.status = 'verified';
    proof.verifiedByUserId = reviewerId;
    proof.verifiedAt = now;
    proof.verificationHistory.push({
      actorId: reviewerId,
      fromStatus: prevStatus,
      toStatus: 'verified',
      reason: 'platform_admin_verified',
      at: now
    });
    // Reflect verified skill honestly inside Member Passport
    const owner = db.users.find((u) => u.id === proof.userId);
    if (owner) {
      if (!owner.passport.skills) owner.passport.skills = [];
      const existing = owner.passport.skills.find((s) => s.name.toLowerCase() === proof.skillName.toLowerCase());
      if (existing) {
        existing.verified = true;
        existing.verificationSource = 'evidence_verified';
        existing.endorsementsCount = (existing.endorsementsCount || 0) + 1;
      } else {
        owner.passport.skills.push({
          id: makeId('sk'),
          name: proof.skillName,
          level: 'Verified Proof',
          verified: true,
          verificationSource: 'evidence_verified',
          endorsementsCount: 1
        });
      }
    }
  } else if (proof.status === 'evidence_submitted' || proof.status === 'self_declared' || proof.status === 'revision_requested') {
    proof.status = 'peer_reviewed';
    proof.verificationHistory.push({
      actorId: reviewerId,
      fromStatus: prevStatus,
      toStatus: 'peer_reviewed',
      reason: 'peer_review',
      at: now
    });
  }
  proof.updatedAt = now;
  addUserNotification(proof.userId, 'Skill Proof Reviewed', `${reviewerName} reviewed "${proof.title}". Status: ${proof.status}.`, `/proof/${proof.id}`);
  saveDatabase(db);
  return { ok: true, proof };
}

export function promoteProofToPortfolio(
  actorId: string,
  proofId: string
): { ok: true; portfolioItemId: string } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const proof = db.skillProofs!.find((p) => p.id === proofId);
  if (!proof) return { ok: false, error: 'Skill proof not found.', status: 404 };
  if (proof.userId !== actorId) return { ok: false, error: 'Only the proof owner can add it to their Portfolio.', status: 403 };
  if (proof.promotedToPortfolioId) return { ok: true, portfolioItemId: proof.promotedToPortfolioId };
  const item = {
    id: makeId('pf'),
    userId: actorId,
    title: `${proof.skillName}: ${proof.title}`,
    communityName: 'Skill Proof Lab',
    role: proof.status === 'verified' ? 'Verified Skill Proof' : 'Evidence Submitted',
    verifiedDate: new Date().toISOString().slice(0, 10),
    summary: proof.explanation.slice(0, 300),
    tags: [proof.domain, proof.skillName],
    evidenceUrl: proof.evidenceUrl || `/proof/${proof.id}`,
    isPublic: proof.isPublic,
    verificationStatus: proof.status === 'verified' ? ('verified' as const) : ('personal_entry' as const)
  };
  db.portfolioItems.unshift(item as any);
  proof.promotedToPortfolioId = item.id;
  proof.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, portfolioItemId: item.id };
}

// ---------------------------------------------------------------------------
// 5. SKILL EXCHANGE (Offer <-> Need Matching + Mutual Consent + Outcome)
// ---------------------------------------------------------------------------
export function createSkillExchangeListing(
  userId: string,
  input: {
    kind: 'offer' | 'need';
    title: string;
    description: string;
    skills?: string[] | string;
    interests?: string[] | string;
    helpType?: SkillExchangeListing['helpType'];
    availability?: string;
    locationMode?: SkillExchangeListing['locationMode'];
    location?: string;
  }
): { ok: true; listing: SkillExchangeListing } | { ok: false; error: string; status?: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const title = cleanStr(input.title, 120);
  const description = cleanStr(input.description, 800);
  if (title.length < 3 || description.length < 10) {
    return { ok: false, error: 'Title (min 3 chars) and description (min 10 chars) are required.' };
  }
  const exMetric = input.kind === 'need' ? 'active_exchange_needs' : 'active_exchange_offers';
  const exQuota = checkPersonalQuota(userId, exMetric);
  if (!exQuota.ok) return { ok: false, error: exQuota.error, status: 429, code: exQuota.code };
  const now = new Date().toISOString();
  const listing: SkillExchangeListing = {
    id: makeId('exc'),
    userId,
    scope: 'public',
    kind: input.kind === 'need' ? 'need' : 'offer',
    title,
    description,
    skills: cleanTagList(input.skills, 10),
    interests: cleanTagList(input.interests, 10),
    helpType: input.helpType || 'skill',
    availability: cleanStr(input.availability, 100) || 'Flexible',
    locationMode: input.locationMode || 'remote',
    location: cleanStr(input.location, 80) || undefined,
    status: 'open',
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  db.skillExchangeListings!.unshift(listing);
  trackGrowthEvent('exchange_listed', { userId, entityType: 'exchange', entityId: listing.id });
  saveDatabase(db);
  refreshReferralQualification(userId, { meaningfulActionType: 'exchange_listing' });
  return { ok: true, listing };
}

export function findSkillExchangeMatches(listingId: string): Array<{
  listing: SkillExchangeListing;
  authorName: string;
  sharedSkills: string[];
  matchReasons: string[];
  score: number;
}> {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const source = db.skillExchangeListings!.find((l) => l.id === listingId);
  if (!source) return [];
  const srcTokens = new Set([...source.skills, ...source.interests].map((s) => s.toLowerCase()));
  const targetKind = source.kind === 'offer' ? 'need' : 'offer';

  return db.skillExchangeListings!
    .filter((l) => l.id !== source.id && l.userId !== source.userId && l.scope === 'public' && l.kind === targetKind && l.status === 'open')
    .map((l) => {
      const sharedSkills = [...l.skills, ...l.interests].filter((t) => srcTokens.has(t.toLowerCase()));
      const uniqShared = Array.from(new Set(sharedSkills));
      const matchReasons: string[] = [];
      if (uniqShared.length > 0) {
        matchReasons.push(`Shared skills: ${uniqShared.join(', ')}`);
      }
      const sameHelpType = l.helpType === source.helpType;
      if (sameHelpType) {
        matchReasons.push(`Matching format: ${l.helpType}`);
      }
      const sameLocationMode = l.locationMode === source.locationMode;
      if (sameLocationMode) {
        matchReasons.push(`Mode: ${l.locationMode}`);
      }
      const sameAvailability =
        Boolean(source.availability && l.availability) &&
        source.availability.trim().toLowerCase() === l.availability.trim().toLowerCase();
      if (sameAvailability) {
        matchReasons.push(`Availability: ${l.availability}`);
      }
      return {
        listing: l,
        authorName: getSafeAuthorInfo(l.userId).name,
        sharedSkills: uniqShared,
        matchReasons,
        score:
          uniqShared.length * 10 +
          (sameHelpType ? 5 : 0) +
          (sameLocationMode ? 2 : 0) +
          (sameAvailability ? 2 : 0)
      };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

export function proposeSkillExchange(
  initiatorId: string,
  input: { listingId: string; message: string; counterListingId?: string }
): { ok: true; match: SkillExchangeMatch } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const target = db.skillExchangeListings!.find((l) => l.id === input.listingId);
  if (!target) return { ok: false, error: 'Listing not found.', status: 404 };
  if (target.scope !== 'public' && target.userId !== initiatorId) {
    return { ok: false, error: 'Forbidden: listing is not public.', status: 403 };
  }
  if (target.userId === initiatorId) return { ok: false, error: 'You cannot propose an exchange with yourself.', status: 400 };
  if (target.status !== 'open') return { ok: false, error: 'This listing is no longer open.', status: 400 };
  const counterId = cleanStr(input.counterListingId, 80) || undefined;
  if (counterId) {
    const counter = db.skillExchangeListings!.find((l) => l.id === counterId);
    if (!counter) return { ok: false, error: 'Counter listing not found.', status: 404 };
    if (counter.userId !== initiatorId) {
      return { ok: false, error: 'Forbidden: counter listing must belong to you.', status: 403 };
    }
    if (counter.status !== 'open') {
      return { ok: false, error: 'Counter listing must be open.', status: 400 };
    }
    if (counter.kind === target.kind) {
      return { ok: false, error: 'Exchange must pair an offer with a need.', status: 400 };
    }
  }
  const message = cleanStr(input.message, 600);
  if (message.length < 5) return { ok: false, error: 'Include a brief proposal message.', status: 400 };

  const duplicate = db.skillExchangeMatches!.find(
    (m) =>
      m.offerListingId === target.id &&
      m.initiatorId === initiatorId &&
      (m.status === 'pending' || m.status === 'accepted')
  );
  if (duplicate) return { ok: false, error: 'You already have an active proposal for this listing.', status: 409 };
  const propQuota = checkPersonalQuota(initiatorId, 'new_exchange_proposals_monthly');
  if (!propQuota.ok) return { ok: false, error: propQuota.error, status: 429 };

  const now = new Date().toISOString();
  const match: SkillExchangeMatch = {
    id: makeId('exm'),
    offerListingId: target.id,
    needListingId: cleanStr(input.counterListingId, 80) || undefined,
    initiatorId,
    recipientId: target.userId,
    message,
    status: 'pending',
    createdAt: now,
    updatedAt: now
  };
  db.skillExchangeMatches!.unshift(match);
  addUserNotification(target.userId, 'Skill Exchange Proposal', `New exchange proposal on "${target.title}".`, `/exchange/${target.id}`);
  saveDatabase(db);
  recordPersonalUsage(initiatorId, 'new_exchange_proposals_monthly', { entityId: match.id, idempotencyKey: `exchange_prop:${match.id}` });
  refreshReferralQualification(initiatorId, { meaningfulActionType: 'exchange_proposal' });
  return { ok: true, match };
}

export function respondSkillExchangeMatch(
  actorId: string,
  matchId: string,
  decision: 'accept' | 'decline' | 'complete' | 'cancel' | 'dispute',
  outcome?: { summary?: string; outcomeUrl?: string; reason?: string; addToPortfolio?: boolean; portfolioIsPublic?: boolean; recordInLedger?: boolean; communityId?: string }
): { ok: true; match: SkillExchangeMatch } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const match = db.skillExchangeMatches!.find((m) => m.id === matchId);
  if (!match) return { ok: false, error: 'Exchange match not found.', status: 404 };
  const isParticipant = actorId === match.initiatorId || actorId === match.recipientId;
  if (!isParticipant) return { ok: false, error: 'Forbidden.', status: 403 };

  const now = new Date().toISOString();
  const listing = db.skillExchangeListings!.find((l) => l.id === match.offerListingId);
  const otherParticipantId = actorId === match.initiatorId ? match.recipientId : match.initiatorId;

  if (decision === 'accept' || decision === 'decline') {
    if (actorId !== match.recipientId) {
      return { ok: false, error: 'Only the listing owner can accept or decline this proposal.', status: 403 };
    }
    if (match.status !== 'pending') return { ok: false, error: 'Match is not pending.', status: 400 };
    match.status = decision === 'accept' ? 'accepted' : 'declined';
    if (decision === 'accept') {
      match.mutualConsentAt = now;
      if (listing) listing.status = 'in_progress';
    }
    addUserNotification(
      match.initiatorId,
      decision === 'accept' ? 'Exchange Accepted' : 'Exchange Declined',
      `Your proposal for "${listing?.title || 'Skill Exchange'}" was ${decision}ed.`,
      listing ? `/exchange/${listing.id}` : undefined
    );
  } else if (decision === 'cancel') {
    if (match.status !== 'pending' && match.status !== 'accepted') {
      return { ok: false, error: 'Only pending or active exchanges can be cancelled.', status: 400 };
    }
    match.status = 'cancelled';
    match.cancelledByUserId = actorId;
    match.cancelReason = cleanStr(outcome?.reason || outcome?.summary, 400) || undefined;
    if (listing && listing.status === 'in_progress') listing.status = 'open';
    addUserNotification(
      otherParticipantId,
      'Skill Exchange Cancelled',
      `The exchange for "${listing?.title || 'Skill Exchange'}" was cancelled.`,
      listing ? `/exchange/${listing.id}` : undefined
    );
  } else if (decision === 'dispute') {
    if (match.status !== 'accepted') {
      return { ok: false, error: 'Only active accepted exchanges can be disputed.', status: 400 };
    }
    const reason = cleanStr(outcome?.reason || outcome?.summary, 600);
    if (reason.length < 5) {
      return { ok: false, error: 'Please explain the dispute reason (at least 5 characters).', status: 400 };
    }
    match.status = 'disputed';
    match.disputedByUserId = actorId;
    match.disputeReason = reason;
    match.disputedAt = now;
    addUserNotification(
      otherParticipantId,
      'Skill Exchange Disputed',
      `A dispute was opened on "${listing?.title || 'Skill Exchange'}": ${reason}`,
      listing ? `/exchange/${listing.id}` : undefined
    );
  } else {
    if (match.status !== 'accepted') return { ok: false, error: 'Only accepted exchanges can be completed.', status: 400 };
    if (actorId === match.initiatorId) {
      match.initiatorCompletedAt = match.initiatorCompletedAt || now;
      if (typeof outcome?.addToPortfolio === 'boolean') {
        match.initiatorAddToPortfolio = outcome.addToPortfolio;
        match.initiatorPortfolioIsPublic = Boolean(outcome.portfolioIsPublic);
      }
    } else {
      match.recipientCompletedAt = match.recipientCompletedAt || now;
      if (typeof outcome?.addToPortfolio === 'boolean') {
        match.recipientAddToPortfolio = outcome.addToPortfolio;
        match.recipientPortfolioIsPublic = Boolean(outcome.portfolioIsPublic);
      }
    }
    if (outcome?.summary) {
      match.outcomeSummary = cleanStr(outcome.summary, 500);
    }
    if (outcome?.outcomeUrl) {
      match.outcomeUrl = cleanUrl(outcome.outcomeUrl);
    }
    const bothConfirmed = Boolean(match.initiatorCompletedAt && match.recipientCompletedAt);
    if (bothConfirmed) {
      match.status = 'completed';
      match.outcomeSummary = match.outcomeSummary || 'Skill exchange completed mutually.';
      match.completedAt = now;
      if (listing) listing.status = 'completed';
      trackGrowthEvent('exchange_completed', {
        userId: actorId,
        entityType: 'exchange_match',
        entityId: match.id
      });
      const maybeAddPortfolio = (
        participantId: string,
        optedIn: boolean | undefined,
        isPublic: boolean | undefined
      ) => {
        if (!optedIn) return;
        const alreadyId =
          participantId === match.initiatorId
            ? match.initiatorPortfolioItemId
            : match.recipientPortfolioItemId;
        if (alreadyId) return;
        const pItem = {
          id: makeId('pf'),
          userId: participantId,
          title: `Skill Exchange: ${listing?.title || 'Collaboration'}`,
          communityName: 'Public Skill Exchange',
          role: 'Collaborator',
          verifiedDate: now.slice(0, 10),
          summary: match.outcomeSummary,
          tags: listing?.skills || ['collaboration'],
          evidenceUrl: match.outcomeUrl || (listing ? `/exchange/${listing.id}` : undefined),
          isPublic: Boolean(isPublic),
          verificationStatus: 'personal_entry' as const
        };
        db.portfolioItems.unshift(pItem as any);
        if (participantId === match.initiatorId) match.initiatorPortfolioItemId = pItem.id;
        else match.recipientPortfolioItemId = pItem.id;
      };
      maybeAddPortfolio(match.initiatorId, match.initiatorAddToPortfolio, match.initiatorPortfolioIsPublic);
      maybeAddPortfolio(match.recipientId, match.recipientAddToPortfolio, match.recipientPortfolioIsPublic);
      if (outcome?.recordInLedger) {
        if (!outcome.communityId) {
          return { ok: false, error: 'Select a community to record this exchange in the Contribution Ledger.', status: 400 };
        }
        const targetComm = (db.communities || []).find((c) => c.id === outcome.communityId);
        const hasMembership = Boolean(
          targetComm &&
            (db.memberships || []).some(
              (m) => m.communityId === outcome.communityId && m.userId === actorId && isMembershipActive(m)
            )
        );
        if (!hasMembership) {
          return { ok: false, error: 'Verified membership in the selected community is required to log in its ledger.', status: 403 };
        }
        const categoryId = targetComm?.contributionCategories?.[0]?.id || 'cat_core';
        db.contributions.unshift({
          id: makeId('cnt'),
          communityId: outcome.communityId,
          memberId: actorId,
          title: `Skill Exchange: ${listing?.title || 'Collaboration'}`,
          description: match.outcomeSummary,
          categoryId,
          evidence: match.outcomeUrl
            ? [{ id: makeId('ev'), type: 'link', url: match.outcomeUrl, label: 'Exchange outcome' }]
            : [],
          submissionDate: now,
          reviewStatus: 'pending',
          sharingValidity: false,
          createdAt: now
        } as any);
      }
    }
  }
  match.updatedAt = now;
  saveDatabase(db);
  return { ok: true, match };
}

// ---------------------------------------------------------------------------
// 6. CHALLENGE RELAY (Public Challenges + Fork/Remix & Pass)
// ---------------------------------------------------------------------------
export function createRelayChallenge(
  creatorId: string,
  input: {
    title: string;
    description: string;
    rules?: string;
    category?: RelayChallengeCategory;
    difficulty?: RelayChallenge['difficulty'];
    skillTags?: string[] | string;
    requiredSkills?: string[] | string;
    durationDays?: number;
    submissionMethod?: RelayChallenge['submissionMethod'];
    submissionGuide?: string;
    sourceProjectId?: string;
  }
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status?: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const title = cleanStr(input.title, 120);
  const description = cleanStr(input.description, 1000);
  if (title.length < 3 || description.length < 10) {
    return { ok: false, error: 'Title (min 3 chars) and description (min 10 chars) are required.' };
  }
  const chQuota = checkPersonalQuota(creatorId, 'challenges_created_monthly');
  if (!chQuota.ok) return { ok: false, error: chQuota.error, status: 429, code: chQuota.code };
  const now = new Date().toISOString();
  const challenge: RelayChallenge = {
    id: makeId('rly'),
    creatorId,
    scope: 'public',
    title,
    description,
    rules: cleanStr(input.rules, 600) || 'Share an original, honest submission with brief notes.',
    category: input.category || 'skill',
    difficulty: input.difficulty || 'medium',
    skillTags: cleanTagList(input.skillTags, 8),
    requiredSkills: cleanTagList(input.requiredSkills ?? input.skillTags, 8),
    durationDays: Number.isFinite(Number(input.durationDays)) && Number(input.durationDays) > 0
      ? Math.min(90, Math.round(Number(input.durationDays)))
      : undefined,
    submissionMethod:
      input.submissionMethod && ['link', 'text', 'file', 'mixed'].includes(input.submissionMethod)
        ? input.submissionMethod
        : 'mixed',
    submissionGuide: cleanStr(input.submissionGuide, 400) || 'Attach a link or concise summary of your result.',
    participantIds: [creatorId],
    submissions: [],
    contributorIds: [creatorId],
    isRemix: false,
    sourceProjectId: cleanStr(input.sourceProjectId, 80) || undefined,
    forkCount: 0,
    invitePassCount: 0,
    viewCount: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now
  };
  db.relayChallenges!.unshift(challenge);
  if (challenge.sourceProjectId) {
    const srcProj = db.openProjects!.find((p) => p.id === challenge.sourceProjectId && p.ownerId === creatorId);
    if (srcProj) srcProj.promotedToChallengeId = challenge.id;
  }
  trackGrowthEvent('challenge_created', { userId: creatorId, entityType: 'relay', entityId: challenge.id });
  saveDatabase(db);
  recordPersonalUsage(creatorId, 'challenges_created_monthly', { entityId: challenge.id, idempotencyKey: `challenge_create:${challenge.id}` });
  refreshReferralQualification(creatorId, { meaningfulActionType: 'challenge_created' });
  return { ok: true, challenge };
}

export function joinRelayChallenge(
  userId: string,
  challengeId: string
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const ch = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!ch) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (ch.scope !== 'public' && ch.creatorId !== userId) {
    return { ok: false, error: 'Forbidden: cannot join a private challenge.', status: 403 };
  }
  if (ch.status !== 'active') {
    return { ok: false, error: 'This challenge is closed and no longer accepting participants.', status: 400 };
  }
  if (ch.durationDays && ch.durationDays > 0) {
    const expiryMs = new Date(ch.createdAt).getTime() + ch.durationDays * 86_400_000;
    if (Number.isFinite(expiryMs) && Date.now() > expiryMs) {
      return { ok: false, error: 'This challenge has expired and is no longer accepting participants.', status: 400 };
    }
  }
  if (!ch.participantIds.includes(userId)) {
    const partQuota = checkPersonalQuota(userId, 'challenge_participations_monthly');
    if (!partQuota.ok) return { ok: false, error: partQuota.error, status: 429 };
    ch.participantIds.push(userId);
    ch.updatedAt = new Date().toISOString();
    saveDatabase(db);
    recordPersonalUsage(userId, 'challenge_participations_monthly', { entityId: ch.id, idempotencyKey: `challenge_join:${userId}:${ch.id}` });
    refreshReferralQualification(userId, { meaningfulActionType: 'challenge_joined' });
  }
  return { ok: true, challenge: ch };
}

export function submitRelayResult(
  userId: string,
  challengeId: string,
  input: { summary: string; evidenceUrl?: string; promoteToSkillProof?: boolean; domain?: SkillDomain }
): { ok: true; challenge: RelayChallenge; proofId?: string } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const ch = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!ch) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (ch.status !== 'active') return { ok: false, error: 'This challenge is closed.', status: 400 };
  if (ch.durationDays && ch.durationDays > 0) {
    const expiryMs = new Date(ch.createdAt).getTime() + ch.durationDays * 86_400_000;
    if (Number.isFinite(expiryMs) && Date.now() > expiryMs) {
      return { ok: false, error: 'This challenge has expired and is no longer accepting submissions.', status: 400 };
    }
  }
  const summary = cleanStr(input.summary, 1000);
  if (summary.length < 10) return { ok: false, error: 'Result summary must be at least 10 characters.', status: 400 };
  if (ch.submissions.some((s) => s.userId === userId)) {
    return { ok: false, error: 'You have already submitted a result for this challenge.', status: 409 };
  }
  const evUrl = cleanUrl(input.evidenceUrl);
  if (!ch.participantIds.includes(userId)) ch.participantIds.push(userId);
  let proofId: string | undefined;
  if (input.promoteToSkillProof) {
    const pRes = submitSkillProof(userId, {
      sourceRelayChallengeId: ch.id,
      domain: input.domain || 'problem_analysis',
      skillName: ch.skillTags[0] || ch.category,
      title: `Challenge: ${ch.title}`,
      evidenceUrl: evUrl,
      explanation: summary,
      isPublic: false
    });
    if (!pRes.ok) {
      return { ok: false, error: `Challenge submission aborted: could not create Skill Proof (${pRes.error})`, status: pRes.status || 400, code: pRes.code };
    }
    proofId = pRes.proof.id;
  }
  ch.submissions.unshift({
    id: makeId('rsub'),
    userId,
    userName: getSafeAuthorInfo(userId).name,
    summary,
    evidenceUrl: evUrl,
    promotedToProofId: proofId,
    reviewStatus: 'pending',
    createdAt: new Date().toISOString()
  });
  ch.updatedAt = new Date().toISOString();
  trackGrowthEvent('challenge_submitted', { userId, entityType: 'relay', entityId: ch.id });
  saveDatabase(db);
  refreshReferralQualification(userId, { meaningfulActionType: 'challenge_submitted' });
  return { ok: true, challenge: ch, proofId };
}

export function forkRelayChallenge(
  actorId: string,
  challengeId: string
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const src = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!src) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (src.scope !== 'public' && src.creatorId !== actorId) {
    return { ok: false, error: 'Forbidden: cannot remix a private challenge.', status: 403 };
  }
  const chQuota = checkPersonalQuota(actorId, 'challenges_created_monthly');
  if (!chQuota.ok) return { ok: false, error: chQuota.error, status: 429, code: chQuota.code };
  const now = new Date().toISOString();
  const fork: RelayChallenge = {
    id: makeId('rly'),
    creatorId: actorId,
    scope: 'public',
    title: `${src.title} (Remix)`.slice(0, 120),
    description: src.description,
    rules: src.rules,
    category: src.category,
    difficulty: src.difficulty,
    skillTags: [...src.skillTags],
    requiredSkills: src.requiredSkills ? [...src.requiredSkills] : [...src.skillTags],
    durationDays: src.durationDays,
    submissionMethod: src.submissionMethod || 'mixed',
    submissionGuide: src.submissionGuide,
    participantIds: [actorId],
    submissions: [],
    parentChallengeId: src.id,
    rootChallengeId: src.rootChallengeId || src.id,
    originalAuthorId: src.originalAuthorId || src.creatorId,
    contributorIds: Array.from(new Set([...(src.contributorIds || [src.creatorId]), actorId])),
    isRemix: false,
    forkCount: 0,
    invitePassCount: 0,
    viewCount: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now
  };
  src.forkCount = (src.forkCount || 0) + 1;
  db.relayChallenges!.unshift(fork);
  trackGrowthEvent('challenge_forked', {
    userId: actorId,
    entityType: 'relay',
    entityId: fork.id,
    referrerUserId: src.creatorId
  });
  saveDatabase(db);
  recordPersonalUsage(actorId, 'challenges_created_monthly', {
    entityId: fork.id,
    idempotencyKey: `challenge_fork:${fork.id}`
  });
  return { ok: true, challenge: fork };
}

export function remixRelayChallenge(
  actorId: string,
  challengeId: string,
  patch: {
    title?: string;
    description?: string;
    rules?: string;
    category?: RelayChallengeCategory;
    difficulty?: RelayChallenge['difficulty'];
    requiredSkills?: string[] | string;
    durationDays?: number;
    submissionMethod?: RelayChallenge['submissionMethod'];
    submissionGuide?: string;
  } = {}
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const src = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!src) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (src.scope !== 'public' && src.creatorId !== actorId) {
    return { ok: false, error: 'Forbidden: cannot remix a private challenge.', status: 403 };
  }
  const chQuota = checkPersonalQuota(actorId, 'challenges_created_monthly');
  if (!chQuota.ok) return { ok: false, error: chQuota.error, status: 429, code: chQuota.code };
  const now = new Date().toISOString();
  const remix: RelayChallenge = {
    id: makeId('rly'),
    creatorId: actorId,
    scope: 'public',
    title: cleanStr(patch.title, 120) || `${src.title} (Remix)`.slice(0, 120),
    description: cleanStr(patch.description, 1000) || src.description,
    rules: cleanStr(patch.rules, 600) || src.rules,
    category: patch.category || src.category,
    difficulty: patch.difficulty || src.difficulty,
    skillTags: [...src.skillTags],
    requiredSkills: patch.requiredSkills ? cleanTagList(patch.requiredSkills, 8) : [...(src.requiredSkills || src.skillTags)],
    durationDays: Number.isFinite(Number(patch.durationDays)) && Number(patch.durationDays) > 0
      ? Math.min(90, Math.round(Number(patch.durationDays)))
      : src.durationDays,
    submissionMethod: patch.submissionMethod && ['link', 'text', 'file', 'mixed'].includes(patch.submissionMethod)
      ? patch.submissionMethod
      : src.submissionMethod || 'mixed',
    submissionGuide: cleanStr(patch.submissionGuide, 400) || src.submissionGuide,
    participantIds: [actorId],
    submissions: [],
    parentChallengeId: src.id,
    rootChallengeId: src.rootChallengeId || src.id,
    originalAuthorId: src.originalAuthorId || src.creatorId,
    contributorIds: Array.from(new Set([...(src.contributorIds || [src.creatorId]), actorId])),
    isRemix: true,
    forkCount: 0,
    invitePassCount: 0,
    viewCount: 0,
    status: 'active',
    createdAt: now,
    updatedAt: now
  };
  src.forkCount = (src.forkCount || 0) + 1;
  db.relayChallenges!.unshift(remix);
  trackGrowthEvent('challenge_forked', {
    userId: actorId,
    entityType: 'relay',
    entityId: remix.id,
    referrerUserId: src.originalAuthorId || src.creatorId
  });
  saveDatabase(db);
  recordPersonalUsage(actorId, 'challenges_created_monthly', {
    entityId: remix.id,
    idempotencyKey: `challenge_remix:${remix.id}`
  });
  return { ok: true, challenge: remix };
}

export function remixAndPassRelayChallenge(
  actorId: string,
  challengeId: string,
  patch: Parameters<typeof remixRelayChallenge>[2] = {}
): { ok: true; challenge: RelayChallenge; sharePath: string; deepLinkToken: string; deepLinkPath: string } | { ok: false; error: string; status: number; code?: string } {
  const r = remixRelayChallenge(actorId, challengeId, patch);
  if (!r.ok) return r;
  const p = passRelayChallenge(actorId, r.challenge.id);
  if (!p.ok) return { ok: false, error: p.error, status: p.status };
  const dl = createSignedDeepLink({
    purpose: 'challenge',
    targetPath: `/relay/${r.challenge.id}`,
    entityId: r.challenge.id,
    referrerUserId: actorId
  });
  return {
    ok: true,
    challenge: p.challenge,
    sharePath: p.sharePath,
    deepLinkToken: dl.ok ? dl.token : '',
    deepLinkPath: dl.ok ? dl.path : p.sharePath
  };
}

export function promoteRelaySubmissionToSkillProof(
  actorId: string,
  challengeId: string,
  submissionId: string,
  opts: { domain?: SkillDomain; isPublic?: boolean } = {}
): { ok: true; proofId: string; duplicate?: boolean } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const ch = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!ch) return { ok: false, error: 'Challenge not found.', status: 404 };
  const sub = ch.submissions.find((s) => s.id === submissionId);
  if (!sub) return { ok: false, error: 'Challenge submission not found.', status: 404 };
  if (sub.userId !== actorId) {
    return { ok: false, error: 'Only the submission owner can promote it as skill evidence.', status: 403 };
  }
  if (sub.promotedToProofId) {
    return { ok: true, proofId: sub.promotedToProofId, duplicate: true };
  }
  const pRes = submitSkillProof(actorId, {
    sourceRelayChallengeId: ch.id,
    domain: opts.domain || 'problem_analysis',
    skillName: (ch.requiredSkills && ch.requiredSkills[0]) || ch.skillTags[0] || ch.category,
    title: `Challenge Evidence: ${ch.title}`,
    evidenceUrl: sub.evidenceUrl,
    explanation: sub.summary,
    isPublic: Boolean(opts.isPublic)
  });
  if (!pRes.ok) {
    return { ok: false, error: pRes.error, status: pRes.status || 400, code: pRes.code };
  }
  sub.promotedToProofId = pRes.proof.id;
  ch.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, proofId: pRes.proof.id };
}

export function consentOutcomeForWeeklyStory(
  actorId: string,
  matchId: string,
  consent: boolean
): { ok: true; match: SkillExchangeMatch; shared: boolean } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const match = db.skillExchangeMatches!.find((m) => m.id === matchId);
  if (!match) return { ok: false, error: 'Exchange match not found.', status: 404 };
  if (actorId !== match.initiatorId && actorId !== match.recipientId) {
    return { ok: false, error: 'Forbidden: only exchange participants can consent to Weekly Story sharing.', status: 403 };
  }
  if (match.status !== 'completed') {
    return { ok: false, error: 'Both parties must confirm the outcome before sharing to Weekly Story.', status: 400 };
  }
  if (actorId === match.initiatorId) match.initiatorWeeklyStoryConsent = consent;
  else match.recipientWeeklyStoryConsent = consent;
  const bothConsented = Boolean(match.initiatorWeeklyStoryConsent && match.recipientWeeklyStoryConsent);
  if (bothConsented && !match.weeklyStorySharedAt) {
    match.weeklyStorySharedAt = new Date().toISOString();
  }
  if (!bothConsented) {
    match.weeklyStorySharedAt = undefined;
  }
  match.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, match, shared: bothConsented };
}

export function passRelayChallenge(
  actorId: string,
  challengeId: string
): { ok: true; challenge: RelayChallenge; sharePath: string } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const ch = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!ch) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (ch.scope !== 'public' && ch.creatorId !== actorId) {
    return { ok: false, error: 'Forbidden: cannot pass a private challenge.', status: 403 };
  }
  if (ch.status !== 'active') {
    return { ok: false, error: 'This challenge is closed and cannot be passed.', status: 400 };
  }
  if (ch.durationDays && ch.durationDays > 0) {
    const expiryMs = new Date(ch.createdAt).getTime() + ch.durationDays * 86_400_000;
    if (Number.isFinite(expiryMs) && Date.now() > expiryMs) {
      return { ok: false, error: 'This challenge has expired and cannot be passed.', status: 400 };
    }
  }
  ch.invitePassCount = (ch.invitePassCount || 0) + 1;
  ch.updatedAt = new Date().toISOString();
  trackGrowthEvent('challenge_passed', {
    userId: actorId,
    entityType: 'relay',
    entityId: ch.id,
    referrerUserId: ch.creatorId
  });
  saveDatabase(db);
  return { ok: true, challenge: ch, sharePath: `/relay/${ch.id}` };
}

export function closeRelayChallenge(
  ownerId: string,
  challengeId: string,
  status: 'active' | 'closed' | 'archived'
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const ch = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!ch) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (ch.creatorId !== ownerId) {
    return { ok: false, error: 'Only the challenge creator can change its status.', status: 403 };
  }
  if (!['active', 'closed', 'archived'].includes(status)) {
    return { ok: false, error: 'Invalid challenge status.', status: 400 };
  }
  ch.status = status;
  ch.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, challenge: ch };
}

export function reviewRelaySubmission(
  ownerId: string,
  challengeId: string,
  submissionId: string,
  decision: 'verified' | 'revision_requested' | 'rejected',
  note?: string
): { ok: true; challenge: RelayChallenge } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const ch = db.relayChallenges!.find((c) => c.id === challengeId);
  if (!ch) return { ok: false, error: 'Challenge not found.', status: 404 };
  if (ch.creatorId !== ownerId) {
    return { ok: false, error: 'Only the challenge creator can review submissions.', status: 403 };
  }
  if (!['verified', 'revision_requested', 'rejected'].includes(decision)) {
    return { ok: false, error: 'Invalid review decision.', status: 400 };
  }
  const sub = ch.submissions.find((s) => s.id === submissionId);
  if (!sub) return { ok: false, error: 'Submission not found.', status: 404 };
  if (sub.userId === ownerId && decision === 'verified') {
    return { ok: false, error: 'Challenge creators cannot self-verify their own submissions.', status: 403 };
  }
  const now = new Date().toISOString();
  sub.reviewStatus = decision;
  sub.reviewerNote = cleanStr(note, 400) || undefined;
  sub.reviewedByUserId = ownerId;
  sub.reviewedAt = now;
  ch.updatedAt = now;
  addUserNotification(
    sub.userId,
    'Challenge Submission Reviewed',
    `Your submission on "${ch.title}" was marked ${decision.replace('_', ' ')}.`,
    `/relay/${ch.id}`
  );
  saveDatabase(db);
  return { ok: true, challenge: ch };
}

// ---------------------------------------------------------------------------
// 7. FEEDBACK LINK (Structured reviews + mark best + clarification + close)
// ---------------------------------------------------------------------------
export function createFeedbackRequest(
  ownerId: string,
  input: {
    title: string;
    workUrl?: string;
    contextSummary?: string;
    question: string;
    responseGuidelines?: string;
    scope?: ResourceScope | 'private' | 'unlisted';
    visibility?: 'private' | 'unlisted' | 'public';
    linkedProjectId?: string;
    linkedRoomId?: string;
    linkedProofId?: string;
  }
): { ok: true; request: FeedbackRequest } | { ok: false; error: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const title = cleanStr(input.title, 120);
  const question = cleanStr(input.question, 300);
  if (title.length < 3 || question.length < 5) {
    return { ok: false, error: 'Title (min 3 chars) and specific feedback question (min 5 chars) are required.' };
  }

  const linkedProjectId = cleanStr(input.linkedProjectId, 80) || undefined;
  if (linkedProjectId) {
    const p = db.openProjects!.find((x) => x.id === linkedProjectId);
    if (!p || (p.ownerId !== ownerId && p.scope !== 'public')) {
      return { ok: false, error: 'Forbidden: linked project does not exist or is private.' };
    }
  }
  const linkedRoomId = cleanStr(input.linkedRoomId, 80) || undefined;
  if (linkedRoomId) {
    const r = db.openRooms!.find((x) => x.id === linkedRoomId);
    if (!r || (r.ownerId !== ownerId && r.scope !== 'public')) {
      return { ok: false, error: 'Forbidden: linked room does not exist or is private.' };
    }
  }
  const linkedProofId = cleanStr(input.linkedProofId, 80) || undefined;
  if (linkedProofId) {
    const pr = db.skillProofs!.find((x) => x.id === linkedProofId);
    if (!pr || (pr.userId !== ownerId && !pr.isPublic)) {
      return { ok: false, error: 'Forbidden: linked skill proof does not exist or is private.' };
    }
  }

  const requestedVis = input.visibility || (input.scope === 'public' ? 'public' : input.scope === 'unlisted' ? 'unlisted' : 'private');
  const resolvedScope: ResourceScope = requestedVis === 'public' ? 'public' : 'personal';
  const now = new Date().toISOString();
  const req: FeedbackRequest = {
    id: makeId('fbk'),
    ownerId,
    scope: resolvedScope,
    visibility: requestedVis,
    title,
    workUrl: cleanUrl(input.workUrl),
    contextSummary: cleanStr(input.contextSummary, 800),
    question,
    responseGuidelines: cleanStr(input.responseGuidelines, 400) || undefined,
    linkedProjectId,
    linkedRoomId,
    linkedProofId,
    status: 'open',
    responses: [],
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  db.feedbackRequests!.unshift(req);
  trackGrowthEvent('feedback_created', { userId: ownerId, entityType: 'feedback', entityId: req.id });
  saveDatabase(db);
  return { ok: true, request: req };
}

export function addFeedbackResponse(
  authorId: string,
  requestId: string,
  input: { body: string; rating?: number }
): { ok: true; request: FeedbackRequest } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const req = db.feedbackRequests!.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: 'Feedback request not found.', status: 404 };
  if (req.visibility === 'private' && req.ownerId !== authorId) {
    return { ok: false, error: 'Forbidden: this feedback request is private.', status: 403 };
  }
  if (req.status !== 'open') return { ok: false, error: 'This feedback request is closed.', status: 400 };
  const body = cleanStr(input.body, 1200);
  if (body.length < 8) return { ok: false, error: 'Please write helpful feedback (at least 8 characters).', status: 400 };
  const duplicate = req.responses.some(
    (r) => r.authorId === authorId && r.body.trim().toLowerCase() === body.trim().toLowerCase()
  );
  if (duplicate) {
    return { ok: false, error: 'Duplicate feedback response detected.', status: 409 };
  }
  const rating = input.rating ? (Math.min(5, Math.max(1, Math.round(Number(input.rating)))) as 1 | 2 | 3 | 4 | 5) : undefined;
  req.responses.unshift({
    id: makeId('fbr'),
    authorId,
    authorName: getSafeAuthorInfo(authorId).name,
    body,
    rating,
    createdAt: new Date().toISOString()
  });
  req.updatedAt = new Date().toISOString();
  trackGrowthEvent('feedback_replied', { userId: authorId, entityType: 'feedback', entityId: req.id });
  if (req.ownerId !== authorId) {
    addUserNotification(req.ownerId, 'New Feedback Received', `Someone reviewed "${req.title}".`, `/feedback/${req.id}`);
  }
  saveDatabase(db);
  refreshReferralQualification(authorId, { meaningfulActionType: 'feedback_replied' });
  return { ok: true, request: req };
}

export function manageFeedbackRequest(
  ownerId: string,
  requestId: string,
  action: { close?: boolean; reopen?: boolean; markBestResponseId?: string; askClarification?: { responseId: string; text: string } }
): { ok: true; request: FeedbackRequest } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const req = db.feedbackRequests!.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: 'Feedback request not found.', status: 404 };
  if (req.ownerId !== ownerId) return { ok: false, error: 'Only the owner can manage this feedback request.', status: 403 };
  if (action.close) req.status = 'closed';
  if (action.reopen) req.status = 'open';
  if (action.markBestResponseId) {
    for (const r of req.responses) r.isBest = r.id === action.markBestResponseId;
  }
  if (action.askClarification?.responseId && action.askClarification.text) {
    const target = req.responses.find((r) => r.id === action.askClarification!.responseId);
    if (target) target.clarificationRequest = cleanStr(action.askClarification.text, 400);
  }
  req.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, request: req };
}

export function promoteFeedbackResponseToProjectStep(
  ownerId: string,
  requestId: string,
  responseId: string
): { ok: true; project: OpenProject; stepId: string; duplicate?: boolean } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const req = db.feedbackRequests!.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: 'Feedback request not found.', status: 404 };
  if (req.ownerId !== ownerId) return { ok: false, error: 'Only the feedback owner can convert responses.', status: 403 };
  if (!req.linkedProjectId) {
    return { ok: false, error: 'This feedback request is not linked to an Open Project.', status: 400 };
  }
  const project = db.openProjects!.find((p) => p.id === req.linkedProjectId);
  if (!project) return { ok: false, error: 'Linked Open Project not found.', status: 404 };
  if (project.ownerId !== ownerId) {
    return { ok: false, error: 'Only the project owner can add steps from feedback.', status: 403 };
  }
  const resp = req.responses.find((r) => r.id === responseId);
  if (!resp) return { ok: false, error: 'Feedback response not found.', status: 404 };

  const marker = `fb_step:${requestId}:${responseId}`;
  const existing = project.steps.find((s) => s.id === marker);
  if (existing) return { ok: true, project, stepId: existing.id, duplicate: true };

  const now = new Date().toISOString();
  const title = cleanStr(`Feedback (${resp.authorName}): ${resp.body}`, 140);
  project.steps.push({
    id: marker,
    title,
    done: false,
    milestone: `feedback:${req.id}`
  });
  project.progressLog.unshift({
    id: makeId('plog'),
    authorId: ownerId,
    note: `Added step from feedback by ${resp.authorName} on "${req.title}".`,
    createdAt: now
  });
  project.updatedAt = now;
  saveDatabase(db);
  return { ok: true, project, stepId: marker };
}

export function promoteFeedbackResponseToTask(
  ownerId: string,
  requestId: string,
  responseId: string,
  communityId: string
): { ok: true; taskId: string; duplicate?: boolean } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const req = db.feedbackRequests!.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: 'Feedback request not found.', status: 404 };
  if (req.ownerId !== ownerId) return { ok: false, error: 'Only the feedback owner can convert responses.', status: 403 };
  const resp = req.responses.find((r) => r.id === responseId);
  if (!resp) return { ok: false, error: 'Feedback response not found.', status: 404 };
  const comm = (db.communities || []).find((c) => c.id === communityId);
  if (!comm) return { ok: false, error: 'Community not found.', status: 404 };
  const isMember = comm.ownerId === ownerId || (db.memberships || []).some((m) => m.communityId === communityId && m.userId === ownerId && isMembershipActive(m));
  if (!isMember) return { ok: false, error: 'Forbidden: verified community membership required.', status: 403 };

  const taskId = `tsk_fb_${requestId.slice(-8)}_${responseId.slice(-8)}`;
  if ((db.tasks || []).some((t) => t.id === taskId)) {
    return { ok: true, taskId, duplicate: true };
  }
  const now = new Date().toISOString();
  const due = new Date(Date.now() + 7 * 86_400_000).toISOString();
  db.tasks.unshift({
    id: taskId,
    communityId,
    title: cleanStr(`Feedback Action: ${resp.body}`, 120),
    description: `Converted from feedback by ${resp.authorName} on "${req.title}" (/feedback/${req.id}).`,
    expectedOutput: 'Applied improvement or documented decision.',
    acceptanceCriteria: 'Marked completed by owner after review.',
    assigneeId: ownerId,
    deadline: due,
    status: 'todo',
    checklist: [],
    evidenceIds: [],
    deliverableUrl: `/feedback/${req.id}`,
    createdAt: now
  });
  saveDatabase(db);
  return { ok: true, taskId };
}

export function promoteFeedbackResponseToContribution(
  ownerId: string,
  requestId: string,
  responseId: string,
  communityId: string
): { ok: true; contributionId: string; duplicate?: boolean } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const req = db.feedbackRequests!.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: 'Feedback request not found.', status: 404 };
  if (req.ownerId !== ownerId) return { ok: false, error: 'Only the feedback owner can credit responses.', status: 403 };
  const resp = req.responses.find((r) => r.id === responseId);
  if (!resp) return { ok: false, error: 'Feedback response not found.', status: 404 };
  const comm = (db.communities || []).find((c) => c.id === communityId);
  if (!comm) return { ok: false, error: 'Community not found.', status: 404 };
  const isMember = comm.ownerId === ownerId || (db.memberships || []).some((m) => m.communityId === communityId && m.userId === ownerId && isMembershipActive(m));
  if (!isMember) return { ok: false, error: 'Forbidden: verified community membership required.', status: 403 };

  const contributionId = `cnt_fb_${requestId.slice(-8)}_${responseId.slice(-8)}`;
  if ((db.contributions || []).some((c) => c.id === contributionId)) {
    return { ok: true, contributionId, duplicate: true };
  }
  const now = new Date().toISOString();
  db.contributions.unshift({
    id: contributionId,
    communityId,
    memberId: resp.authorId,
    categoryId: 'review',
    title: cleanStr(`Helpful Feedback on "${req.title}"`, 120),
    description: resp.body.slice(0, 500),
    evidence: [
      {
        id: `ev_${contributionId}`,
        type: 'link',
        url: `/feedback/${req.id}`,
        description: `Feedback response #${resp.id}`,
        submittedAt: now
      }
    ],
    submissionDate: now,
    createdAt: now,
    reviewStatus: 'pending',
    firstPartyConfirmed: true,
    secondPartyConfirmed: false,
    secondPartyId: ownerId,
    sharingValidity: false
  });
  saveDatabase(db);
  return { ok: true, contributionId };
}

export function replyFeedbackClarification(
  authorId: string,
  requestId: string,
  responseId: string,
  text: string
): { ok: true; request: FeedbackRequest } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const req = db.feedbackRequests!.find((r) => r.id === requestId);
  if (!req) return { ok: false, error: 'Feedback request not found.', status: 404 };
  const target = req.responses.find((r) => r.id === responseId);
  if (!target) return { ok: false, error: 'Response not found.', status: 404 };
  if (target.authorId !== authorId) {
    return { ok: false, error: 'Only the original responder can reply to this clarification request.', status: 403 };
  }
  const reply = cleanStr(text, 600);
  if (reply.length < 3) return { ok: false, error: 'Clarification reply is too short.', status: 400 };
  target.clarificationReply = reply;
  req.updatedAt = new Date().toISOString();
  addUserNotification(req.ownerId, 'Clarification Reply', `New clarification on "${req.title}".`, `/feedback/${req.id}`);
  saveDatabase(db);
  return { ok: true, request: req };
}

// ---------------------------------------------------------------------------
// 8. IDEA GARDEN (Contribution Lineage + Fork/Remix + Convert to Open Project)
// ---------------------------------------------------------------------------
export function createIdeaEntry(
  authorId: string,
  input: {
    kind?: IdeaEntryKind;
    title: string;
    body: string;
    scope?: ResourceScope | 'private' | 'unlisted';
    visibility?: 'private' | 'unlisted' | 'public';
    interests?: string[] | string;
    seekingCollaborators?: boolean;
    sourceRoomId?: string;
  }
): { ok: true; idea: IdeaEntry } | { ok: false; error: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const title = cleanStr(input.title, 120);
  const body = cleanStr(input.body, 1200);
  if (title.length < 3 || body.length < 10) {
    return { ok: false, error: 'Idea title (min 3 chars) and description (min 10 chars) are required.' };
  }
  const requestedVis = input.visibility || (input.scope === 'public' ? 'public' : input.scope === 'unlisted' ? 'unlisted' : 'private');
  const resolvedScope: ResourceScope = requestedVis === 'public' ? 'public' : 'personal';
  const now = new Date().toISOString();
  const idea: IdeaEntry = {
    id: makeId('ida'),
    authorId,
    scope: resolvedScope,
    visibility: requestedVis,
    status: input.seekingCollaborators ? 'seeking_collaborator' : 'open',
    kind: input.kind === 'question' || input.kind === 'solution' ? input.kind : 'idea',
    title,
    body,
    interests: cleanTagList(input.interests, 10),
    seekingCollaborators: Boolean(input.seekingCollaborators),
    lineage: [],
    sourceRoomId: cleanStr(input.sourceRoomId, 80) || undefined,
    forkCount: 0,
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  db.ideaEntries!.unshift(idea);
  trackGrowthEvent('idea_created', { userId: authorId, entityType: 'idea', entityId: idea.id });
  saveDatabase(db);
  return { ok: true, idea };
}

export function updateIdeaStatus(
  actorId: string,
  ideaId: string,
  patch: { status?: IdeaEntry['status']; seekingCollaborators?: boolean }
): { ok: true; idea: IdeaEntry } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const idea = db.ideaEntries!.find((i) => i.id === ideaId);
  if (!idea) return { ok: false, error: 'Idea not found.', status: 404 };
  if (idea.authorId !== actorId) {
    return { ok: false, error: 'Only the idea author can update its status.', status: 403 };
  }
  if (patch.status && ['open', 'seeking_collaborator', 'converted', 'closed', 'archived'].includes(patch.status)) {
    idea.status = patch.status;
    if (patch.status === 'seeking_collaborator') idea.seekingCollaborators = true;
    if (patch.status === 'closed' || patch.status === 'archived') idea.seekingCollaborators = false;
  }
  if (typeof patch.seekingCollaborators === 'boolean') {
    idea.seekingCollaborators = patch.seekingCollaborators;
    if (idea.status !== 'closed' && idea.status !== 'archived' && idea.status !== 'converted') {
      idea.status = patch.seekingCollaborators ? 'seeking_collaborator' : 'open';
    }
  }
  idea.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, idea };
}

export function contributeToIdea(
  authorId: string,
  ideaId: string,
  input: { kind: 'refinement' | 'solution' | 'question' | 'collab_offer'; body: string }
): { ok: true; idea: IdeaEntry } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const idea = db.ideaEntries!.find((i) => i.id === ideaId);
  if (!idea) return { ok: false, error: 'Idea not found.', status: 404 };
  if (idea.scope !== 'public' && idea.authorId !== authorId) {
    return { ok: false, error: 'Forbidden: this idea is private.', status: 403 };
  }
  if (idea.status === 'closed' || idea.status === 'archived') {
    return { ok: false, error: 'This idea is closed or archived and cannot accept new contributions.', status: 400 };
  }
  const body = cleanStr(input.body, 800);
  if (body.length < 5) return { ok: false, error: 'Contribution must be at least 5 characters.', status: 400 };
  idea.lineage.push({
    id: makeId('iln'),
    authorId,
    authorName: getSafeAuthorInfo(authorId).name,
    kind: input.kind,
    body,
    createdAt: new Date().toISOString()
  });
  idea.updatedAt = new Date().toISOString();
  saveDatabase(db);
  return { ok: true, idea };
}

export function forkIdeaEntry(
  actorId: string,
  ideaId: string
): { ok: true; idea: IdeaEntry } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const src = db.ideaEntries!.find((i) => i.id === ideaId);
  if (!src) return { ok: false, error: 'Idea not found.', status: 404 };
  if (src.scope !== 'public' && src.authorId !== actorId) {
    return { ok: false, error: 'Forbidden: cannot fork a private idea.', status: 403 };
  }
  const now = new Date().toISOString();
  const fork: IdeaEntry = {
    id: makeId('ida'),
    authorId: actorId,
    scope: src.scope === 'public' ? 'public' : 'personal',
    visibility: src.visibility || (src.scope === 'public' ? 'public' : 'private'),
    kind: src.kind,
    title: `${src.title} (Remix)`.slice(0, 120),
    body: src.body,
    interests: [...src.interests],
    seekingCollaborators: src.seekingCollaborators,
    lineage: [
      {
        id: makeId('iln'),
        authorId: actorId,
        authorName: getSafeAuthorInfo(actorId).name,
        kind: 'fork',
        body: `Remixed from "${src.title}" with full attribution.`,
        createdAt: now
      }
    ],
    parentIdeaId: src.id,
    rootIdeaId: src.rootIdeaId || src.id,
    originalAuthorId: src.originalAuthorId || src.authorId,
    forkCount: 0,
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  src.forkCount = (src.forkCount || 0) + 1;
  db.ideaEntries!.unshift(fork);
  trackGrowthEvent('idea_forked', { userId: actorId, entityType: 'idea', entityId: fork.id, referrerUserId: src.authorId });
  saveDatabase(db);
  return { ok: true, idea: fork };
}

export function convertIdeaToProject(
  actorId: string,
  ideaId: string
): { ok: true; project: OpenProject } | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const idea = db.ideaEntries!.find((i) => i.id === ideaId);
  if (!idea) return { ok: false, error: 'Idea not found.', status: 404 };
  if (idea.scope !== 'public' && idea.authorId !== actorId) {
    return { ok: false, error: 'Forbidden: cannot convert a private idea.', status: 403 };
  }
  const res = createOpenProject(actorId, {
    title: idea.title,
    summary: idea.body,
    goal: `Build out idea from Idea Garden: ${idea.title}`,
    scope: idea.scope === 'public' ? 'public' : 'personal',
    tags: idea.interests,
    steps: idea.lineage.filter((l) => l.kind === 'solution' || l.kind === 'refinement').slice(0, 5).map((l) => ({ title: l.body.slice(0, 100) })),
    sourceIdeaId: idea.id
  });
  if (!res.ok) return { ok: false, error: res.error, status: res.status || 400, code: res.code };
  if (idea.authorId === actorId) {
    idea.convertedToProjectId = res.project.id;
    idea.status = 'converted';
    idea.updatedAt = new Date().toISOString();
    saveDatabase(db);
  }
  return { ok: true, project: res.project };
}

function isKnowledgeArticleAccessible(
  db: ReturnType<typeof getDatabase>,
  article: { communityId?: string; status?: string },
  userId: string
): boolean {
  if (!article.communityId || article.status === 'superseded') return false;
  const comm = (db.communities || []).find((c) => c.id === article.communityId);
  if (!comm) return false;
  if (!comm.settings?.requireInviteCode) return true;
  if (comm.ownerId === userId) return true;
  return (db.memberships || []).some(
    (m) => m.communityId === comm.id && m.userId === userId && isMembershipActive(m)
  );
}

export function forkKnowledgeResource(
  actorId: string,
  articleId: string
): { ok: true; idea: IdeaEntry } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const article = (db.knowledge || []).find((k) => k.id === articleId);
  if (!article) return { ok: false, error: 'Resource not found.', status: 404 };
  if (article.status === 'superseded') {
    return { ok: false, error: 'This resource has been superseded and cannot be remixed.', status: 400 };
  }
  const comm = (db.communities || []).find((c) => c.id === article.communityId);
  if (!comm) return { ok: false, error: 'Source community not found.', status: 404 };
  if (!isKnowledgeArticleAccessible(db, article, actorId)) {
    return { ok: false, error: 'Forbidden: invite-only community resource cannot be remixed without verified membership.', status: 403 };
  }
  const isPublicCommunity = !comm.settings?.requireInviteCode;
  const now = new Date().toISOString();
  const fork: IdeaEntry = {
    id: makeId('ida'),
    authorId: actorId,
    scope: isPublicCommunity ? 'public' : 'personal',
    visibility: isPublicCommunity ? 'public' : 'private',
    kind: 'idea',
    title: `${article.title} (Remix)`.slice(0, 120),
    body: cleanStr(article.content || article.title, 2000),
    interests: cleanTagList([article.category], 6),
    seekingCollaborators: false,
    lineage: [
      {
        id: makeId('iln'),
        authorId: actorId,
        authorName: getSafeAuthorInfo(actorId).name,
        kind: 'fork',
        body: `Remixed from community resource "${article.title}" (${comm.name}) with full source credit.`,
        createdAt: now
      }
    ],
    originalAuthorId: article.authorId,
    forkCount: 0,
    viewCount: 0,
    createdAt: now,
    updatedAt: now
  };
  db.ideaEntries!.unshift(fork);
  trackGrowthEvent('idea_forked', {
    userId: actorId,
    entityType: 'idea',
    entityId: fork.id,
    referrerUserId: article.authorId
  });
  saveDatabase(db);
  return { ok: true, idea: fork };
}

// ---------------------------------------------------------------------------
// 9. FOCUS SPRINTS (10 / 25 / 45 min, Solo or Public — zero camera tracking)
// ---------------------------------------------------------------------------
const FOCUS_RELIABILITY_WINDOW_MS = 24 * 60 * 60_000;

function syncFocusSprintExpiry(sprint: FocusSprint, nowMs = Date.now()): boolean {
  if (sprint.status === 'active') {
    const endsMs = Date.parse(sprint.endsAt || '');
    if (Number.isFinite(endsMs) && nowMs > endsMs + FOCUS_RELIABILITY_WINDOW_MS) {
      sprint.status = sprint.outcomesByUser?.[sprint.hostUserId] ? 'completed' : 'expired';
      return true;
    }
  }
  return false;
}

export function startFocusSprint(
  hostUserId: string,
  input: {
    title: string;
    taskNote?: string;
    durationMinutes?: FocusDuration;
    scope?: 'personal' | 'public';
    projectId?: string;
    goalId?: string;
  }
): { ok: true; sprint: FocusSprint } | { ok: false; error: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const duration: FocusDuration =
    input.durationMinutes === 10 || input.durationMinutes === 45 ? input.durationMinutes : 25;
  const title = cleanStr(input.title, 100);
  if (title.length < 3) return { ok: false, error: 'Sprint focus title must be at least 3 characters.' };
  const startedAt = new Date();
  const endsAt = new Date(startedAt.getTime() + duration * 60_000);
  const sprint: FocusSprint = {
    id: makeId('spr'),
    hostUserId,
    hostName: getSafeAuthorInfo(hostUserId).name,
    scope: input.scope === 'public' ? 'public' : 'personal',
    title,
    taskNote: cleanStr(input.taskNote, 240),
    durationMinutes: duration,
    participantIds: [hostUserId],
    status: 'active',
    startedAt: startedAt.toISOString(),
    endsAt: endsAt.toISOString(),
    projectId: cleanStr(input.projectId, 100) || undefined,
    goalId: cleanStr(input.goalId, 100) || undefined,
    outcomesByUser: {}
  };
  db.focusSprints!.unshift(sprint);
  saveDatabase(db);
  return { ok: true, sprint };
}

export function joinFocusSprint(
  userId: string,
  sprintId: string
): { ok: true; sprint: FocusSprint } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const sprint = db.focusSprints!.find((s) => s.id === sprintId);
  if (!sprint) return { ok: false, error: 'Focus sprint not found.', status: 404 };
  if (syncFocusSprintExpiry(sprint)) saveDatabase(db);
  if (sprint.status === 'expired' || sprint.status === 'cancelled' || sprint.status === 'completed') {
    return { ok: false, error: `This focus sprint is ${sprint.status} and cannot be joined.`, status: 400 };
  }
  if (sprint.scope !== 'public' && sprint.hostUserId !== userId) {
    return { ok: false, error: 'This focus sprint is private.', status: 403 };
  }
  if (!sprint.participantIds.includes(userId)) {
    sprint.participantIds.push(userId);
    saveDatabase(db);
  }
  return { ok: true, sprint };
}

export function pauseFocusSprint(
  userId: string,
  sprintId: string
): { ok: true; sprint: FocusSprint } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const sprint = db.focusSprints!.find((s) => s.id === sprintId);
  if (!sprint) return { ok: false, error: 'Focus sprint not found.', status: 404 };
  if (sprint.hostUserId !== userId) {
    return { ok: false, error: 'Only the sprint host can pause this session.', status: 403 };
  }
  if (syncFocusSprintExpiry(sprint)) {
    saveDatabase(db);
    return { ok: false, error: 'This focus sprint has already expired.', status: 400 };
  }
  if (sprint.status !== 'active') {
    return { ok: false, error: `Cannot pause a ${sprint.status} focus sprint.`, status: 400 };
  }
  const nowMs = Date.now();
  const remSec = Math.max(10, Math.floor((Date.parse(sprint.endsAt) - nowMs) / 1000));
  sprint.status = 'paused';
  sprint.pausedAt = new Date(nowMs).toISOString();
  sprint.remainingSecondsOnPause = remSec;
  saveDatabase(db);
  return { ok: true, sprint };
}

export function resumeFocusSprint(
  userId: string,
  sprintId: string
): { ok: true; sprint: FocusSprint } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const sprint = db.focusSprints!.find((s) => s.id === sprintId);
  if (!sprint) return { ok: false, error: 'Focus sprint not found.', status: 404 };
  if (sprint.hostUserId !== userId) {
    return { ok: false, error: 'Only the sprint host can resume this session.', status: 403 };
  }
  if (sprint.status !== 'paused') {
    return { ok: false, error: `Cannot resume a ${sprint.status} focus sprint.`, status: 400 };
  }
  const nowMs = Date.now();
  const remSec = Math.max(10, sprint.remainingSecondsOnPause ?? sprint.durationMinutes * 60);
  sprint.status = 'active';
  sprint.pausedAt = undefined;
  sprint.remainingSecondsOnPause = undefined;
  sprint.endsAt = new Date(nowMs + remSec * 1000).toISOString();
  saveDatabase(db);
  return { ok: true, sprint };
}

export function cancelFocusSprint(
  userId: string,
  sprintId: string
): { ok: true; sprint: FocusSprint } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const sprint = db.focusSprints!.find((s) => s.id === sprintId);
  if (!sprint) return { ok: false, error: 'Focus sprint not found.', status: 404 };
  if (sprint.hostUserId !== userId) {
    return { ok: false, error: 'Only the sprint host can stop this session.', status: 403 };
  }
  if (sprint.status === 'completed' || sprint.status === 'cancelled') {
    return { ok: true, sprint };
  }
  sprint.status = 'cancelled';
  sprint.pausedAt = undefined;
  sprint.remainingSecondsOnPause = undefined;
  saveDatabase(db);
  return { ok: true, sprint };
}

export function completeFocusSprint(
  userId: string,
  sprintId: string,
  summary: string
): { ok: true; sprint: FocusSprint } | { ok: false; error: string; status: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const sprint = db.focusSprints!.find((s) => s.id === sprintId);
  if (!sprint) return { ok: false, error: 'Focus sprint not found.', status: 404 };
  if (syncFocusSprintExpiry(sprint)) saveDatabase(db);
  if (!sprint.participantIds.includes(userId)) {
    return { ok: false, error: 'Join this sprint before recording completion.', status: 403 };
  }
  if (sprint.status === 'cancelled') {
    return { ok: false, error: 'This focus sprint was stopped.', status: 400 };
  }
  const cleanSum = cleanStr(summary, 400);
  if (cleanSum.length < 3) return { ok: false, error: 'Record a brief summary of what you completed.', status: 400 };
  sprint.outcomesByUser[userId] = { summary: cleanSum, completedAt: new Date().toISOString() };
  if (userId === sprint.hostUserId) {
    sprint.status = 'completed';
    sprint.pausedAt = undefined;
    sprint.remainingSecondsOnPause = undefined;
  }
  trackGrowthEvent('focus_completed', { userId, entityType: 'focus_sprint', entityId: sprint.id });
  saveDatabase(db);
  refreshReferralQualification(userId, { meaningfulActionType: 'focus_sprint' });
  return { ok: true, sprint };
}

// ---------------------------------------------------------------------------
// 10. MEMBER-TO-OWNER INTEGRATION PROPOSAL (Zero spam, Owner verifies)
// ---------------------------------------------------------------------------
export function createOwnerIntegrationProposal(
  proposerUserId: string,
  input: { groupName: string; platform: 'telegram' | 'discord'; note?: string }
): { ok: true; proposal: OwnerIntegrationProposal } | { ok: false; error: string } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const groupName = cleanStr(input.groupName, 120);
  if (groupName.length < 2) return { ok: false, error: 'Group or server name is required.' };
  const proposal: OwnerIntegrationProposal = {
    id: makeId('prp'),
    proposerUserId,
    proposerName: getSafeAuthorInfo(proposerUserId).name,
    groupName,
    platform: input.platform === 'discord' ? 'discord' : 'telegram',
    note: cleanStr(input.note, 400) || undefined,
    proposalCode: `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    status: 'shared',
    createdAt: new Date().toISOString()
  };
  db.ownerIntegrationProposals!.unshift(proposal);
  saveDatabase(db);
  return { ok: true, proposal };
}

// ---------------------------------------------------------------------------
// 11. MY NEXT MOVE ENGINE (Deterministic, time-budget filtered, explainable)
// ---------------------------------------------------------------------------
export function buildMyNextMoves(
  userId: string,
  timeBudgetOverride?: TimeBudgetMinutes
): NextMoveItem[] {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const prefs = getPersonalPreferences(userId);
  const budget = timeBudgetOverride || prefs.timeBudget || 15;
  const interestSet = new Set(
    [...prefs.interests, ...prefs.targetSkills].map((s) => s.toLowerCase())
  );
  const moves: NextMoveItem[] = [];

  // 1) Incomplete personal project step
  const myProject = db.openProjects!.find(
    (p) => p.ownerId === userId && p.status === 'active' && p.steps.some((s) => !s.done)
  );
  if (myProject) {
    const step = myProject.steps.find((s) => !s.done)!;
    moves.push({
      id: `mv_prj_${step.id}`,
      kind: 'project_step',
      title: `Next step in "${myProject.title}"`,
      subtitle: step.title,
      reason: 'Continues an open project you already started.',
      estimatedMinutes: 15,
      actionTab: 'projects',
      targetId: myProject.id
    });
  }

  // 2) Incomplete personal goal step
  const myGoal = (db.personalGoals || []).find(
    (g) => g.userId === userId && g.status !== 'completed' && g.steps.some((s) => !s.done)
  );
  if (myGoal) {
    const st = myGoal.steps.find((s) => !s.done)!;
    moves.push({
      id: `mv_gol_${st.id}`,
      kind: 'goal_step',
      title: `Advance goal: ${myGoal.title}`,
      subtitle: st.title,
      reason: 'Matches an active personal goal.',
      estimatedMinutes: 5,
      actionTab: 'hub',
      targetId: myGoal.id
    });
  }

  // 3) Pending Skill Exchange match waiting on user
  const pendingEx = db.skillExchangeMatches!.find(
    (m) => m.recipientId === userId && m.status === 'pending'
  );
  if (pendingEx) {
    moves.push({
      id: `mv_ex_${pendingEx.id}`,
      kind: 'exchange_match',
      title: 'Respond to a Skill Exchange proposal',
      subtitle: pendingEx.message.slice(0, 90),
      reason: 'Someone offered to collaborate with you.',
      estimatedMinutes: 5,
      actionTab: 'exchange',
      targetId: pendingEx.offerListingId
    });
  }

  // 4) Practical Skill Proof Lab prompt matching interest or intent
  const completedPromptIds = new Set(db.skillProofs!.filter((p) => p.userId === userId).map((p) => p.promptId));
  const labPrompt =
    SKILL_LAB_PROMPTS.find((p) => !completedPromptIds.has(p.id) && interestSet.has(p.domain)) ||
    SKILL_LAB_PROMPTS.find((p) => !completedPromptIds.has(p.id) && p.estimatedMinutes <= budget + 5);
  if (labPrompt) {
    moves.push({
      id: `mv_lab_${labPrompt.id}`,
      kind: 'skill_proof',
      title: labPrompt.titleEn,
      subtitle: labPrompt.briefEn.slice(0, 100),
      reason: interestSet.has(labPrompt.domain)
        ? `Matches your "${labPrompt.domain}" interest.`
        : `Fits your ${budget}-minute session.`,
      estimatedMinutes: labPrompt.estimatedMinutes <= 15 ? 15 : 30,
      actionTab: 'proofs',
      targetId: labPrompt.id
    });
  }

  // 5) Open public Feedback Request needing help
  const openFeedback = db.feedbackRequests!.find(
    (f) => f.status === 'open' && f.ownerId !== userId && !f.responses.some((r) => r.authorId === userId)
  );
  if (openFeedback) {
    moves.push({
      id: `mv_fbk_${openFeedback.id}`,
      kind: 'feedback',
      title: `Give feedback: ${openFeedback.title}`,
      subtitle: openFeedback.question,
      reason: 'Help a peer sharpen their work in a few minutes.',
      estimatedMinutes: 5,
      href: `/feedback/${openFeedback.id}`,
      actionTab: 'feedback',
      targetId: openFeedback.id
    });
  }

  // 6) Active public Relay Challenge
  const relay = db.relayChallenges!.find(
    (c) => c.status === 'active' && !c.submissions.some((s) => s.userId === userId)
  );
  if (relay) {
    moves.push({
      id: `mv_rly_${relay.id}`,
      kind: 'challenge',
      title: `Join challenge: ${relay.title}`,
      subtitle: relay.description.slice(0, 100),
      reason: 'Active public challenge you can remix or complete.',
      estimatedMinutes: 30,
      href: `/relay/${relay.id}`,
      actionTab: 'challenges',
      targetId: relay.id
    });
  }

  // 7) Live public focus sprint or quick solo sprint
  const liveSprint = db.focusSprints!.find((s) => s.scope === 'public' && s.status === 'active');
  moves.push({
    id: liveSprint ? `mv_spr_${liveSprint.id}` : 'mv_spr_solo',
    kind: 'focus_sprint',
    title: liveSprint ? `Join Focus Sprint: ${liveSprint.title}` : `Start a ${budget === 5 ? 10 : budget === 15 ? 25 : 45}-minute Focus Sprint`,
    subtitle: liveSprint ? `${liveSprint.participantIds.length} working now` : 'Quiet solo timer — zero tracking.',
    reason: 'Helps turn an idea into finished work today.',
    estimatedMinutes: budget,
    actionTab: 'focus'
  });

  // 8) Open community help request (only if user is an active verified member)
  const myCommIds = new Set(db.memberships.filter((m) => m.userId === userId && isMembershipActive(m)).map((m) => m.communityId));
  const openReq = db.requests.find((r) => myCommIds.has(r.communityId) && r.status === 'open' && r.creatorId !== userId);
  if (openReq) {
    moves.push({
      id: `mv_req_${openReq.id}`,
      kind: 'help_request',
      title: `Help in community: ${openReq.title}`,
      subtitle: openReq.description.slice(0, 100),
      reason: 'Open request in a community you belong to.',
      estimatedMinutes: 15,
      targetId: openReq.id
    });
  }

  // Filter strictly by chosen budget (keep 5m items always eligible for 15/30) and cap at 3 crisp moves
  const filtered = moves.filter((m) => m.estimatedMinutes <= budget);
  return (filtered.length >= 2 ? filtered : moves).slice(0, 3);
}

// ---------------------------------------------------------------------------
// 12. PERSONAL DISCOVERY RADAR (Privacy & Hidden Category Controls)
// ---------------------------------------------------------------------------
export function buildDiscoveryRadar(userId: string) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const prefs = getPersonalPreferences(userId);
  const hidden = new Set(prefs.hiddenDiscoveryCategories || []);

  return {
    hiddenCategories: Array.from(hidden),
    people: hidden.has('people')
      ? []
      : db.users
          .filter((u) => u.id !== userId && u.passport?.isPublic !== false && u.privacy?.allowDiscovery !== false)
          .slice(0, 6)
          .map((u) => ({
            id: u.id,
            name: u.passport?.displayName || u.name,
            skills: (u.passport?.skills || []).slice(0, 3).map((s) => s.name),
            canHelpWith: (u.passport?.canHelpWith || []).slice(0, 2)
          })),
    projects: hidden.has('projects')
      ? []
      : db.openProjects!
          .filter((p) => p.scope === 'public')
          .slice(0, 6)
          .map((p) => ({ ...p, ownerName: getSafeAuthorInfo(p.ownerId).name })),
    rooms: hidden.has('rooms')
      ? []
      : db.openRooms!
          .filter((r) => r.scope === 'public' && r.status === 'open')
          .slice(0, 6)
          .map((r) => ({ id: r.id, type: r.type, title: r.title, question: r.question, voteCount: r.votes.length, responseCount: r.responses.length, ownerName: getSafeAuthorInfo(r.ownerId).name })),
    challenges: hidden.has('challenges')
      ? []
      : db.relayChallenges!
          .filter((c) => c.scope === 'public' && c.status === 'active')
          .slice(0, 6)
          .map((c) => ({ ...c, creatorName: getSafeAuthorInfo(c.creatorId).name })),
    exchange: hidden.has('exchange')
      ? []
      : db.skillExchangeListings!
          .filter((e) => e.scope === 'public' && e.status === 'open')
          .slice(0, 6)
          .map((e) => ({ ...e, authorName: getSafeAuthorInfo(e.userId).name })),
    ideas: hidden.has('ideas')
      ? []
      : db.ideaEntries!
          .filter((i) => i.scope === 'public')
          .slice(0, 6)
          .map((i) => ({ ...i, authorName: getSafeAuthorInfo(i.authorId).name })),
    feedback: hidden.has('feedback')
      ? []
      : db.feedbackRequests!
          .filter((f) => f.scope === 'public' && f.status === 'open')
          .slice(0, 6)
          .map((f) => ({ ...f, ownerName: getSafeAuthorInfo(f.ownerId).name })),
    skills: hidden.has('skills') ? [] : SKILL_LAB_PROMPTS.slice(0, 6),
    resources: hidden.has('resources')
      ? []
      : db.knowledge
          .filter((k) => isKnowledgeArticleAccessible(db, k, userId))
          .slice(0, 6)
          .map((k) => ({ id: k.id, title: k.title, summary: (k.content || '').slice(0, 140) }))
  };
}

// ---------------------------------------------------------------------------
// 13. REAL GROWTH & RETENTION METRICS (Zero vanity/fake counts)
// ---------------------------------------------------------------------------
export function computeGrowthMetrics() {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const nowMs = Date.now();
  const weekAgo = nowMs - 7 * 86_400_000;
  const activeEvents = db.growthEvents!.filter((e) => new Date(e.createdAt).getTime() >= weekAgo);
  const weeklyValueUsers = new Set(
    activeEvents
      .filter((e) => e.userId && e.event !== 'room_visit' && e.event !== 'share_clicked')
      .map((e) => e.userId!)
  );
  const totalUsers = Math.max(1, db.users.length);
  const firstActionEvents = new Map<string, number>();
  for (const e of db.growthEvents!) {
    if (e.event === 'first_meaningful_action' && e.userId) {
      const ts = new Date(e.createdAt).getTime();
      const prev = firstActionEvents.get(e.userId);
      if (prev === undefined || ts < prev) firstActionEvents.set(e.userId, ts);
    }
  }
  const firstActionUsers = new Set(firstActionEvents.keys());

  // Time to first outcome (hours) — average across users with completed/submitted outcome after signup
  const outcomeDeltasHours: number[] = [];
  for (const u of db.users) {
    const signupMs = new Date(u.createdAt || '').getTime();
    const firstMs = firstActionEvents.get(u.id);
    if (Number.isFinite(signupMs) && firstMs !== undefined && firstMs >= signupMs) {
      outcomeDeltasHours.push((firstMs - signupMs) / 3_600_000);
    }
  }
  const avgTimeToFirstOutcomeHours =
    outcomeDeltasHours.length > 0
      ? Number((outcomeDeltasHours.reduce((a, b) => a + b, 0) / outcomeDeltasHours.length).toFixed(2))
      : null;

  // Return retention D1 / D7 / D30 based on real distinct user activity events after signup
  const retentionForDays = (days: number) => {
    const eligible = db.users.filter((u) => {
      const s = new Date(u.createdAt || '').getTime();
      return Number.isFinite(s) && nowMs - s >= days * 86_400_000;
    });
    if (eligible.length === 0) return null;
    let returned = 0;
    for (const u of eligible) {
      const signupMs = new Date(u.createdAt || '').getTime();
      const targetMs = signupMs + days * 86_400_000;
      const didReturn = db.growthEvents!.some(
        (e) =>
          e.userId === u.id &&
          e.event !== 'room_visit' &&
          new Date(e.createdAt).getTime() >= targetMs
      );
      if (didReturn) returned += 1;
    }
    return Math.round((returned / eligible.length) * 100);
  };

  const totalProjects = db.openProjects!.length;
  const progressedProjects = db.openProjects!.filter(
    (p) => p.steps.some((s) => s.done) || p.progressLog.length > 0
  ).length;
  const feedbackAnswered = db.feedbackRequests!.filter((f) => f.responses.length > 0).length;
  const totalForks =
    db.openProjects!.reduce((a, b) => a + (b.forkCount || 0), 0) +
    db.relayChallenges!.reduce((a, b) => a + (b.forkCount || 0), 0) +
    db.ideaEntries!.reduce((a, b) => a + (b.forkCount || 0), 0);

  const shareLinkVisits = db.growthEvents!.filter((e) => e.event === 'room_visit' || e.event === 'share_clicked').length;
  const signupEvents = db.growthEvents!.filter((e) => e.event === 'referral_signup' && e.userId);
  const referralSignupUsers = new Set(signupEvents.map((e) => e.userId!));
  const visitorToSignupConversionPct =
    shareLinkVisits > 0 ? Math.min(100, Math.round((referralSignupUsers.size / shareLinkVisits) * 100)) : 0;
  const firstUsefulActionAfterSignup = Array.from(referralSignupUsers).filter((uid) => firstActionUsers.has(uid)).length;
  const firstUsefulActionAfterSignupPct =
    referralSignupUsers.size > 0
      ? Math.round((firstUsefulActionAfterSignup / referralSignupUsers.size) * 100)
      : 0;

  return {
    weeklyValueProducers: weeklyValueUsers.size,
    firstUsefulActionUsers: firstActionUsers.size,
    firstActionCompletionPct: Math.round((firstActionUsers.size / totalUsers) * 100),
    avgTimeToFirstOutcomeHours,
    retentionD1Pct: retentionForDays(1),
    retentionD7Pct: retentionForDays(7),
    retentionD30Pct: retentionForDays(30),
    projectsStarted: totalProjects,
    projectsProgressed: progressedProjects,
    proofsSubmitted: db.skillProofs!.length,
    feedbackRequestsAnswered: feedbackAnswered,
    usefulContributions: (db.contributions || []).filter((c) => c.reviewStatus === 'verified').length,
    shareLinkVisits,
    visitorToSignupConversionPct,
    firstUsefulActionAfterSignupPct,
    openRoomsActive: db.openRooms!.filter((r) => r.status === 'open').length,
    totalForksAndRemixes: totalForks,
    relayChallengesActive: db.relayChallenges!.filter((c) => c.status === 'active').length,
    skillExchangesCompleted: db.skillExchangeMatches!.filter((m) => m.status === 'completed').length,
    focusSprintsCompleted: db.focusSprints!.filter((s) => Object.keys(s.outcomesByUser).length > 0).length
  };
}

// ---------------------------------------------------------------------------
// 14. PUBLIC READ-ONLY VIEW BUILDERS (Privacy-safe, unauthenticated OG pages)
// ---------------------------------------------------------------------------
export function getPublicRoomView(
  roomId: string,
  opts?: { trackView?: boolean; hasVoted?: boolean; userAgent?: string | null; viewerKey?: string }
) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const room = db.openRooms!.find((r) => r.id === roomId && r.scope === 'public' && r.status !== 'draft');
  if (!room) return null;
  const isBot = isLikelyCrawler(opts?.userAgent);
  if (opts?.trackView !== false && !isBot) {
    room.viewCount = (room.viewCount || 0) + 1;
    trackGrowthEvent('room_visit', { entityType: 'room', entityId: room.id, referrerUserId: room.ownerId });
    saveDatabase(db);
  }
  const owner = getSafeAuthorInfo(room.ownerId);
  const visibility = room.resultsVisibility || 'always';
  const resultsHidden =
    (visibility === 'after_close' && room.status === 'open') ||
    (visibility === 'after_vote' && room.status === 'open' && !opts?.hasVoted);
  return {
    id: room.id,
    type: room.type,
    title: room.title,
    question: room.question,
    description: room.description,
    materialUrl: room.materialUrl,
    options: resultsHidden ? room.options.map((o) => ({ ...o, voteCount: 0 })) : room.options,
    totalVotes: resultsHidden ? 0 : room.votes.length,
    resultsHidden,
    resultsVisibility: visibility,
    responses: room.responses.slice(0, 50).map((r) => ({
      id: r.id,
      authorName: r.authorName,
      body: r.body,
      kind: r.kind,
      resourceUrl: r.resourceUrl,
      isHighlighted: r.isHighlighted,
      createdAt: r.createdAt
    })),
    allowGuestVote: room.allowGuestVote,
    allowGuestComment: room.allowGuestComment,
    allowReason: room.allowReason !== false,
    allowVoteChange: Boolean(room.allowVoteChange),
    status: room.status,
    expiresAt: room.expiresAt,
    ownerId: owner.id,
    ownerName: owner.name,
    viewCount: room.viewCount,
    createdAt: room.createdAt
  };
}

export function getPublicProjectView(projectId: string, opts?: { trackView?: boolean }) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const p = db.openProjects!.find((x) => x.id === projectId && x.scope === 'public' && x.status !== 'draft');
  if (!p) return null;
  if (opts?.trackView !== false) {
    p.viewCount = (p.viewCount || 0) + 1;
    saveDatabase(db);
  }
  const owner = getSafeAuthorInfo(p.ownerId);
  const originalAuthor = p.originalAuthorId ? getSafeAuthorInfo(p.originalAuthorId) : null;
  return {
    ...p,
    ownerName: owner.name,
    originalAuthorName: originalAuthor?.name
  };
}

export function getPublicRelayView(challengeId: string, opts?: { trackView?: boolean }) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const c = db.relayChallenges!.find((x) => x.id === challengeId && x.scope === 'public');
  if (!c) return null;
  if (opts?.trackView !== false) {
    c.viewCount = (c.viewCount || 0) + 1;
    saveDatabase(db);
  }
  return {
    ...c,
    creatorName: getSafeAuthorInfo(c.creatorId).name,
    originalAuthorName: c.originalAuthorId ? getSafeAuthorInfo(c.originalAuthorId).name : undefined
  };
}

export function getPublicExchangeView(listingId: string, opts?: { trackView?: boolean }) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const l = db.skillExchangeListings!.find((x) => x.id === listingId && x.scope === 'public');
  if (!l) return null;
  if (opts?.trackView !== false) {
    l.viewCount = (l.viewCount || 0) + 1;
    saveDatabase(db);
  }
  return {
    ...l,
    authorName: getSafeAuthorInfo(l.userId).name,
    matches: findSkillExchangeMatches(l.id).slice(0, 4)
  };
}

export function getPublicOutcomeView(matchId: string) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const match = db.skillExchangeMatches!.find((m) => m.id === matchId && m.status === 'completed');
  if (!match) return null;
  const listing = db.skillExchangeListings!.find(
    (l) => l.id === match.offerListingId && l.scope === 'public'
  );
  if (!listing) return null;
  return {
    id: match.id,
    offerListingId: listing.id,
    listingTitle: listing.title,
    listingKind: listing.kind,
    skills: listing.skills.slice(0, 8),
    initiatorName: getSafeAuthorInfo(match.initiatorId).name,
    recipientName: getSafeAuthorInfo(match.recipientId).name,
    outcomeSummary: match.outcomeSummary || 'Completed mutual skill exchange.',
    outcomeUrl: match.outcomeUrl,
    completedAt: match.completedAt || match.updatedAt,
    initiatorAddedToPortfolio: Boolean(match.initiatorPortfolioItemId),
    recipientAddedToPortfolio: Boolean(match.recipientPortfolioItemId)
  };
}

export function getPublicFeedbackView(requestId: string, opts?: { trackView?: boolean }) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const f = db.feedbackRequests!.find((x) => x.id === requestId && x.scope === 'public');
  if (!f) return null;
  if (opts?.trackView !== false) {
    f.viewCount = (f.viewCount || 0) + 1;
    saveDatabase(db);
  }
  return {
    ...f,
    ownerName: getSafeAuthorInfo(f.ownerId).name
  };
}

export function getPublicIdeaView(ideaId: string, opts?: { trackView?: boolean }) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const i = db.ideaEntries!.find((x) => x.id === ideaId && x.scope === 'public');
  if (!i) return null;
  if (opts?.trackView !== false) {
    i.viewCount = (i.viewCount || 0) + 1;
    saveDatabase(db);
  }
  return {
    ...i,
    authorName: getSafeAuthorInfo(i.authorId).name,
    originalAuthorName: i.originalAuthorId ? getSafeAuthorInfo(i.originalAuthorId).name : undefined
  };
}

export function getPublicProofView(proofId: string) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const p = db.skillProofs!.find((x) => x.id === proofId && x.isPublic);
  if (!p) return null;
  const owner = getSafeAuthorInfo(p.userId);
  if (!owner.isPublic) return null;
  return {
    ...p,
    ownerName: owner.name
  };
}

export function getGrowthDashboardForUser(userId: string) {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const myOpenListings = db.skillExchangeListings!.filter(
    (l) => l.userId === userId && l.status === 'open'
  );
  const suggestionMap = new Map<
    string,
    {
      sourceListingId: string;
      sourceListingTitle: string;
      listing: SkillExchangeListing;
      authorName: string;
      sharedSkills: string[];
      matchReasons: string[];
      score: number;
    }
  >();
  for (const mine of myOpenListings) {
    for (const cand of findSkillExchangeMatches(mine.id)) {
      const existing = suggestionMap.get(cand.listing.id);
      if (!existing || cand.score > existing.score) {
        suggestionMap.set(cand.listing.id, {
          sourceListingId: mine.id,
          sourceListingTitle: mine.title,
          ...cand
        });
      }
    }
  }
  const exchangeSuggestions = Array.from(suggestionMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, 6);

  return {
    preferences: getPersonalPreferences(userId),
    nextMoves: buildMyNextMoves(userId),
    discovery: buildDiscoveryRadar(userId),
    skillLabPrompts: SKILL_LAB_PROMPTS,
    projects: db.openProjects!.filter(
      (p) => p.ownerId === userId || p.collaboratorIds.includes(userId) || p.scope === 'public'
    ).slice(0, 40),
    rooms: db.openRooms!.filter((r) => r.ownerId === userId || r.scope === 'public').slice(0, 40),
    skillProofs: db.skillProofs!.filter((p) => p.userId === userId || p.isPublic).slice(0, 40),
    exchangeListings: db.skillExchangeListings!.filter((l) => l.userId === userId || l.scope === 'public').slice(0, 40),
    exchangeMatches: db.skillExchangeMatches!.filter(
      (m) => m.initiatorId === userId || m.recipientId === userId
    ).slice(0, 40),
    exchangeSuggestions,
    relayChallenges: db.relayChallenges!.filter((c) => c.creatorId === userId || c.scope === 'public').slice(0, 40),
    feedbackRequests: db.feedbackRequests!.filter((f) => f.ownerId === userId || f.scope === 'public').slice(0, 40),
    ideas: db.ideaEntries!.filter((i) => i.authorId === userId || i.scope === 'public').slice(0, 40),
    focusSprints: db.focusSprints!.filter((s) => s.hostUserId === userId || s.scope === 'public').slice(0, 30),
    ownerProposals: db.ownerIntegrationProposals!.filter((o) => o.proposerUserId === userId).slice(0, 20),
    myCommunities: (db.communities || [])
      .filter((c) => c.ownerId === userId || (db.memberships || []).some((m) => m.communityId === c.id && m.userId === userId && isMembershipActive(m)))
      .map((c) => ({ id: c.id, name: c.name })),
    metrics: computeGrowthMetrics()
  };
}

export function trackRoomShareClick(roomId: string): { ok: boolean; shareClicks?: number } {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const room = db.openRooms!.find((r) => r.id === roomId && r.scope === 'public');
  if (!room) return { ok: false };
  room.shareClicks = (room.shareClicks || 0) + 1;
  trackGrowthEvent('share_clicked', { entityType: 'room', entityId: room.id, referrerUserId: room.ownerId });
  saveDatabase(db);
  return { ok: true, shareClicks: room.shareClicks };
}

export function recordRoomReferralSignup(roomId: string, newUserId: string, referrerUserId?: string): boolean {
  const db = getDatabase();
  ensureGrowthArrays(db);
  if (!roomId || !newUserId) return false;
  const room = db.openRooms!.find((r) => r.id === roomId);
  if (!room || room.ownerId === newUserId) return false;
  if (!room.referredUserIds.includes(newUserId)) {
    room.referredUserIds.push(newUserId);
    trackGrowthEvent('referral_signup', {
      userId: newUserId,
      entityType: 'room',
      entityId: room.id,
      referrerUserId: referrerUserId || room.ownerId
    });
    saveDatabase(db);
    return true;
  }
  return false;
}

export function getOwnerProposalByCode(
  proposalCode: string,
  opts?: { markViewed?: boolean }
): OwnerIntegrationProposal | null {
  const db = getDatabase();
  ensureGrowthArrays(db);
  const clean = cleanStr(proposalCode, 40).toUpperCase();
  if (!clean) return null;
  const prop = db.ownerIntegrationProposals!.find((p) => p.proposalCode.toUpperCase() === clean);
  if (!prop) return null;
  if (opts?.markViewed !== false && prop.status === 'shared') {
    prop.status = 'viewed';
    saveDatabase(db);
  }
  return {
    id: prop.id,
    proposerUserId: '', // Do not leak proposer internal user ID publicly
    proposerName: prop.proposerName,
    groupName: prop.groupName,
    platform: prop.platform,
    note: prop.note,
    proposalCode: prop.proposalCode,
    status: prop.status,
    createdAt: prop.createdAt
  };
}

export function getPublicDiscoveryCatalog() {
  const db = getDatabase();
  ensureGrowthArrays(db);
  return {
    rooms: db.openRooms!
      .filter((r) => r.scope === 'public' && r.status === 'open')
      .slice(0, 30)
      .map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        question: r.question,
        totalVotes: r.votes.length,
        responsesCount: r.responses.length,
        ownerName: getSafeAuthorInfo(r.ownerId).name,
        createdAt: r.createdAt
      })),
    projects: db.openProjects!
      .filter((p) => p.scope === 'public' && p.status !== 'draft')
      .slice(0, 30)
      .map((p) => ({
        id: p.id,
        title: p.title,
        summary: p.summary || p.goal,
        tags: p.tags,
        status: p.status,
        forkCount: p.forkCount,
        stepsDone: p.steps.filter((s) => s.done).length,
        stepsTotal: p.steps.length,
        ownerName: getSafeAuthorInfo(p.ownerId).name,
        createdAt: p.createdAt
      })),
    challenges: db.relayChallenges!
      .filter((c) => c.scope === 'public' && c.status === 'active')
      .slice(0, 30)
      .map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        category: c.category,
        difficulty: c.difficulty,
        participantsCount: c.participantIds.length,
        submissionsCount: c.submissions.length,
        forkCount: c.forkCount,
        creatorName: getSafeAuthorInfo(c.creatorId).name,
        createdAt: c.createdAt
      })),
    exchange: db.skillExchangeListings!
      .filter((l) => l.scope === 'public' && l.status === 'open')
      .slice(0, 30)
      .map((l) => ({
        id: l.id,
        kind: l.kind,
        title: l.title,
        description: l.description,
        skills: l.skills,
        helpType: l.helpType,
        authorName: getSafeAuthorInfo(l.userId).name,
        createdAt: l.createdAt
      })),
    feedback: db.feedbackRequests!
      .filter((f) => f.scope === 'public' && f.status === 'open')
      .slice(0, 24)
      .map((f) => ({
        id: f.id,
        title: f.title,
        question: f.question,
        responsesCount: f.responses.length,
        ownerName: getSafeAuthorInfo(f.ownerId).name,
        createdAt: f.createdAt
      })),
    ideas: db.ideaEntries!
      .filter((i) => i.scope === 'public' && i.status !== 'archived')
      .slice(0, 24)
      .map((i) => ({
        id: i.id,
        kind: i.kind,
        title: i.title,
        body: i.body,
        interests: i.interests,
        lineageCount: i.lineage.length,
        forkCount: i.forkCount,
        authorName: getSafeAuthorInfo(i.authorId).name,
        createdAt: i.createdAt
      })),
    proofs: db.skillProofs!
      .filter((p) => p.isPublic)
      .slice(0, 24)
      .map((p) => ({
        id: p.id,
        title: p.title,
        skillName: p.skillName,
        domain: p.domain,
        status: p.status,
        reviewsCount: p.reviews.length,
        ownerName: getSafeAuthorInfo(p.userId).name,
        createdAt: p.createdAt
      })),
    metrics: computeGrowthMetrics()
  };
}
