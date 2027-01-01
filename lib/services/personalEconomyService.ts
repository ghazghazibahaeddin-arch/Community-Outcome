// Community OS — Central Personal Limits, Credits Wallet, Boost & Referral Rewards Engine
// Strictly enforces 4-scope commercial separation:
//   A. Personal Space (editable free limits + Usage Ledger + UTC resets)
//   B. Public Platform (free discovery/viewing with rate limits)
//   C. Community Workspace (completely separate billing/MAM/Whop — NEVER modified by Credits or Personal Boost)
//   D. Credits & Rewards (non-cash, non-transferable, atomic reserve/commit/refund, idempotent, expiring promo credits)

import crypto from 'crypto';
import { getDatabase, saveDatabase } from '@/lib/db/store';
import { isValidHttpUrl } from '@/lib/services/validation';
import type {
  CreditPricingConfig,
  CreditPricingTier,
  CreditTransaction,
  PaidPersonalOperationKey,
  PersonalBoostRecord,
  PersonalLimitsConfig,
  PersonalStorageFileMeta,
  PersonalUsageLedgerEntry,
  PersonalUsageMetricKey,
  QualifiedReferralRecord,
  QuotaMetricSummary,
  User
} from '@/lib/types';

// ---------------------------------------------------------------------------
// 1. DEFAULT CENTRAL CONFIGS (Server-side single source of truth)
// ---------------------------------------------------------------------------
export const DEFAULT_PERSONAL_LIMITS_CONFIG: PersonalLimitsConfig = {
  id: 'default',
  activeOpenProjects: 3,
  newOpenRoomsPerMonth: 2,
  activeOpenRooms: 2,
  maxResponsesPerRoom: 30,
  challengesCreatedPerMonth: 2,
  challengeParticipationsPerMonth: 10,
  activeExchangeOffers: 1,
  activeExchangeNeeds: 1,
  newExchangeProposalsPerMonth: 5,
  skillProofSubmissionsPerMonth: 2,
  weeklyStoryPerWeek: 1,
  personalStorageBytes: 100 * 1024 * 1024, // 100 MB
  maxFileSizeBytes: 10 * 1024 * 1024, // 10 MB
  updatedAt: '2026-12-24T00:00:00.000Z'
};

export const DEFAULT_CREDIT_PRICING_CONFIG: CreditPricingConfig = {
  id: 'default',
  tiers: {
    light: 1,
    medium: 5,
    heavy: 10
  },
  operations: {
    project_deep_analytics: 'light',
    skill_proof_readiness_audit: 'medium',
    weekly_story_full_export: 'heavy'
  },
  boostDailySpendLimit: 20,
  referralRewardCredits: 100,
  referralRewardBoostDays: 7,
  referralCooldownDays: 60,
  qualifiedReferralsRequired: 5,
  updatedAt: '2026-12-24T00:00:00.000Z'
};

export const PAID_OPERATION_METADATA: Record<
  PaidPersonalOperationKey,
  { labelEn: string; labelAr: string; descEn: string; descAr: string }
> = {
  project_deep_analytics: {
    labelEn: 'Project Deep Analytics',
    labelAr: 'تحليل متعمق للمشاريع',
    descEn: 'Computes real completion velocity, stalled steps, fork traction, and room response conversion from your database records.',
    descAr: 'يحسب سرعة الإنجاز الفعلية والخطوات المتوقفة وانتشار النسخ المشتقة ومعدل استجابة الغرف من بياناتك الحقيقية.'
  },
  skill_proof_readiness_audit: {
    labelEn: 'Skill Proof Readiness Audit',
    labelAr: 'فحص جاهزية إثبات المهارات',
    descEn: 'Audits your submitted proofs, evidence links, peer reviews, and verification gaps with actionable next steps.',
    descAr: 'يفحص أدلة مهاراتك وروابط الإثبات وتقييمات الأقران وفجوات التوثيق مع خطوات عملية جاهزة.'
  },
  weekly_story_full_export: {
    labelEn: 'Weekly Story Full Export',
    labelAr: 'تصدير القصة الأسبوعية الكاملة',
    descEn: 'Builds a complete downloadable JSON & Markdown summary of your personal projects, rooms, challenges, exchanges, and proofs.',
    descAr: 'يولّد ملخصاً كاملاً قابلاً للتصدير لمشاريعك وغرفك وتحدياتك وتبادلاتك وإثباتات مهاراتك.'
  }
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function ensureEconomyArrays(db: ReturnType<typeof getDatabase>) {
  if (!Array.isArray(db.personalLimitsConfigs)) db.personalLimitsConfigs = [];
  if (!Array.isArray(db.creditPricingConfigs)) db.creditPricingConfigs = [];
  if (!Array.isArray(db.personalUsageLedger)) db.personalUsageLedger = [];
  if (!Array.isArray(db.creditTransactions)) db.creditTransactions = [];
  if (!Array.isArray(db.personalBoosts)) db.personalBoosts = [];
  if (!Array.isArray(db.qualifiedReferrals)) db.qualifiedReferrals = [];
  if (!Array.isArray(db.personalStorageFiles)) db.personalStorageFiles = [];
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

// ---------------------------------------------------------------------------
// 2. UTC PERIOD HELPERS (Predictable calendar resets)
// ---------------------------------------------------------------------------
export function getUtcMonthKey(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function getMonthResetIso(date: Date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth();
  return new Date(Date.UTC(y, m + 1, 1, 0, 0, 0, 0)).toISOString();
}

export function getUtcWeekKey(date: Date = new Date()): string {
  // ISO-8601 week key in UTC: YYYY-Www
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getWeekResetIso(date: Date = new Date()): string {
  // Next Monday 00:00:00 UTC
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  const daysUntilNextMonday = 8 - dayNum;
  d.setUTCDate(d.getUTCDate() + daysUntilNextMonday);
  return d.toISOString();
}

export function getUtcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// 3. CONFIG GETTERS & PLATFORM_ADMIN UPDATERS
// ---------------------------------------------------------------------------
export function getPersonalLimitsConfig(): PersonalLimitsConfig {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const stored = db.personalLimitsConfigs!.find((c) => c.id === 'default');
  if (!stored) return { ...DEFAULT_PERSONAL_LIMITS_CONFIG };
  return {
    ...DEFAULT_PERSONAL_LIMITS_CONFIG,
    ...stored,
    id: 'default'
  };
}

export function updatePersonalLimitsConfig(
  adminUserId: string,
  patch: Partial<Omit<PersonalLimitsConfig, 'id' | 'updatedAt' | 'updatedBy'>>
): { ok: true; config: PersonalLimitsConfig } | { ok: false; error: string } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const admin = db.users.find((u) => u.id === adminUserId);
  if (!admin || admin.platformRole !== 'platform_admin') {
    return { ok: false, error: 'Only platform administrators can update personal limits.' };
  }
  const cur = getPersonalLimitsConfig();
  const next: PersonalLimitsConfig = {
    id: 'default',
    activeOpenProjects: clampInt(patch.activeOpenProjects, cur.activeOpenProjects, 0, 1000),
    newOpenRoomsPerMonth: clampInt(patch.newOpenRoomsPerMonth, cur.newOpenRoomsPerMonth, 0, 1000),
    activeOpenRooms: clampInt(patch.activeOpenRooms, cur.activeOpenRooms, 0, 1000),
    maxResponsesPerRoom: clampInt(patch.maxResponsesPerRoom, cur.maxResponsesPerRoom, 1, 10000),
    challengesCreatedPerMonth: clampInt(patch.challengesCreatedPerMonth, cur.challengesCreatedPerMonth, 0, 1000),
    challengeParticipationsPerMonth: clampInt(patch.challengeParticipationsPerMonth, cur.challengeParticipationsPerMonth, 0, 5000),
    activeExchangeOffers: clampInt(patch.activeExchangeOffers, cur.activeExchangeOffers, 0, 100),
    activeExchangeNeeds: clampInt(patch.activeExchangeNeeds, cur.activeExchangeNeeds, 0, 100),
    newExchangeProposalsPerMonth: clampInt(patch.newExchangeProposalsPerMonth, cur.newExchangeProposalsPerMonth, 0, 1000),
    skillProofSubmissionsPerMonth: clampInt(patch.skillProofSubmissionsPerMonth, cur.skillProofSubmissionsPerMonth, 0, 1000),
    weeklyStoryPerWeek: clampInt(patch.weeklyStoryPerWeek, cur.weeklyStoryPerWeek, 0, 100),
    personalStorageBytes: clampInt(patch.personalStorageBytes, cur.personalStorageBytes, 1024 * 1024, 50 * 1024 * 1024 * 1024),
    maxFileSizeBytes: clampInt(patch.maxFileSizeBytes, cur.maxFileSizeBytes, 1024 * 100, 1024 * 1024 * 1024),
    updatedAt: new Date().toISOString(),
    updatedBy: adminUserId
  };
  const idx = db.personalLimitsConfigs!.findIndex((c) => c.id === 'default');
  if (idx >= 0) db.personalLimitsConfigs![idx] = next;
  else db.personalLimitsConfigs!.push(next);
  saveDatabase(db);
  return { ok: true, config: next };
}

export function getCreditPricingConfig(): CreditPricingConfig {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const stored = db.creditPricingConfigs!.find((c) => c.id === 'default');
  if (!stored) {
    return {
      ...DEFAULT_CREDIT_PRICING_CONFIG,
      tiers: { ...DEFAULT_CREDIT_PRICING_CONFIG.tiers },
      operations: { ...DEFAULT_CREDIT_PRICING_CONFIG.operations }
    };
  }
  return {
    ...DEFAULT_CREDIT_PRICING_CONFIG,
    ...stored,
    id: 'default',
    tiers: { ...DEFAULT_CREDIT_PRICING_CONFIG.tiers, ...(stored.tiers || {}) },
    operations: { ...DEFAULT_CREDIT_PRICING_CONFIG.operations, ...(stored.operations || {}) }
  };
}

export function getOperationCreditCost(operation: PaidPersonalOperationKey): {
  tier: CreditPricingTier;
  cost: number;
} {
  const cfg = getCreditPricingConfig();
  const tier = cfg.operations[operation] || 'light';
  const cost = Math.max(0, Math.floor(cfg.tiers[tier] ?? DEFAULT_CREDIT_PRICING_CONFIG.tiers[tier]));
  return { tier, cost };
}

export function updateCreditPricingConfig(
  adminUserId: string,
  patch: Partial<{
    tiers: Partial<Record<CreditPricingTier, number>>;
    operations: Partial<Record<PaidPersonalOperationKey, CreditPricingTier>>;
    boostDailySpendLimit: number;
    referralRewardCredits: number;
    referralRewardBoostDays: number;
    referralCooldownDays: number;
    qualifiedReferralsRequired: number;
  }>
): { ok: true; config: CreditPricingConfig } | { ok: false; error: string } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const admin = db.users.find((u) => u.id === adminUserId);
  if (!admin || admin.platformRole !== 'platform_admin') {
    return { ok: false, error: 'Only platform administrators can update credit pricing.' };
  }
  const cur = getCreditPricingConfig();
  const validTiers = new Set<CreditPricingTier>(['light', 'medium', 'heavy']);
  const nextOps: Record<PaidPersonalOperationKey, CreditPricingTier> = { ...cur.operations };
  if (patch.operations && typeof patch.operations === 'object') {
    for (const opKey of Object.keys(DEFAULT_CREDIT_PRICING_CONFIG.operations) as PaidPersonalOperationKey[]) {
      const candidate = patch.operations[opKey];
      if (candidate && validTiers.has(candidate)) {
        nextOps[opKey] = candidate;
      }
    }
  }
  const next: CreditPricingConfig = {
    id: 'default',
    tiers: {
      light: clampInt(patch.tiers?.light, cur.tiers.light, 0, 1000),
      medium: clampInt(patch.tiers?.medium, cur.tiers.medium, 0, 1000),
      heavy: clampInt(patch.tiers?.heavy, cur.tiers.heavy, 0, 1000)
    },
    operations: nextOps,
    boostDailySpendLimit: clampInt(patch.boostDailySpendLimit, cur.boostDailySpendLimit, 1, 10000),
    referralRewardCredits: clampInt(patch.referralRewardCredits, cur.referralRewardCredits, 0, 10000),
    referralRewardBoostDays: clampInt(patch.referralRewardBoostDays, cur.referralRewardBoostDays, 1, 90),
    referralCooldownDays: clampInt(patch.referralCooldownDays, cur.referralCooldownDays, 1, 365),
    qualifiedReferralsRequired: clampInt(patch.qualifiedReferralsRequired, cur.qualifiedReferralsRequired, 1, 100),
    updatedAt: new Date().toISOString(),
    updatedBy: adminUserId
  };
  const idx = db.creditPricingConfigs!.findIndex((c) => c.id === 'default');
  if (idx >= 0) db.creditPricingConfigs![idx] = next;
  else db.creditPricingConfigs!.push(next);
  saveDatabase(db);
  return { ok: true, config: next };
}

// ---------------------------------------------------------------------------
// 4. PERSONAL BOOST LIFECYCLE (Strictly Personal — NEVER affects Workspace Pro)
// ---------------------------------------------------------------------------
export function getActivePersonalBoost(userId: string, now: Date = new Date()): PersonalBoostRecord | null {
  const db = getDatabase();
  ensureEconomyArrays(db);
  let mutated = false;
  let active: PersonalBoostRecord | null = null;
  for (const b of db.personalBoosts!) {
    if (b.userId !== userId) continue;
    if (b.status === 'active' && new Date(b.expiresAt).getTime() <= now.getTime()) {
      b.status = 'expired';
      mutated = true;
    } else if (b.status === 'active' && (!active || new Date(b.expiresAt).getTime() > new Date(active.expiresAt).getTime())) {
      active = b;
    }
  }
  if (mutated) saveDatabase(db);
  return active;
}

// ---------------------------------------------------------------------------
// 5. PERSONAL USAGE LEDGER & QUOTAS (Archive frees active slots; data kept!)
// ---------------------------------------------------------------------------
export function recordPersonalUsage(
  userId: string,
  metric: PersonalUsageMetricKey,
  opts: { entityId?: string; idempotencyKey?: string; periodKey?: string; bytes?: number; now?: Date } = {}
): PersonalUsageLedgerEntry {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const now = opts.now || new Date();
  const periodKey =
    opts.periodKey ||
    (metric === 'weekly_story_weekly'
      ? getUtcWeekKey(now)
      : metric.endsWith('_monthly')
        ? getUtcMonthKey(now)
        : 'lifetime');
  const idempotencyKey =
    opts.idempotencyKey || `${userId}:${metric}:${periodKey}:${opts.entityId || makeId('u')}`;
  const existing = db.personalUsageLedger!.find((e) => e.idempotencyKey === idempotencyKey);
  if (existing) return existing;

  const entry: PersonalUsageLedgerEntry = {
    id: makeId('pul'),
    userId,
    metric,
    periodKey,
    entityId: opts.entityId,
    idempotencyKey,
    bytes: opts.bytes,
    createdAt: now.toISOString()
  };
  db.personalUsageLedger!.unshift(entry);
  saveDatabase(db);
  return entry;
}

function makeQuotaSummary(
  used: number,
  limit: number,
  period: QuotaMetricSummary['period'],
  resetAt: string | null
): QuotaMetricSummary {
  const safeUsed = Math.max(0, used);
  const safeLimit = Math.max(0, limit);
  return {
    used: safeUsed,
    limit: safeLimit,
    remaining: Math.max(0, safeLimit - safeUsed),
    period,
    resetAt
  };
}

export function getPersonalUsageMetrics(userId: string, now: Date = new Date()): {
  activeOpenProjects: QuotaMetricSummary;
  newOpenRoomsMonthly: QuotaMetricSummary;
  activeOpenRooms: QuotaMetricSummary;
  challengesCreatedMonthly: QuotaMetricSummary;
  challengeParticipationsMonthly: QuotaMetricSummary;
  activeExchangeOffers: QuotaMetricSummary;
  activeExchangeNeeds: QuotaMetricSummary;
  newExchangeProposalsMonthly: QuotaMetricSummary;
  skillProofSubmissionsMonthly: QuotaMetricSummary;
  weeklyStoryWeekly: QuotaMetricSummary;
  storageBytes: QuotaMetricSummary;
  maxFileSizeBytes: number;
  maxResponsesPerRoom: number;
} {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const limits = getPersonalLimitsConfig();
  const monthKey = getUtcMonthKey(now);
  const monthResetAt = getMonthResetIso(now);
  const weekKey = getUtcWeekKey(now);
  const weekResetAt = getWeekResetIso(now);
  const monthStartIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();

  // Active counts come strictly from live records (so archiving frees a slot immediately while preserving data!)
  const activeOpenProjectsCount = (db.openProjects || []).filter(
    (p) => p.ownerId === userId && (p.status === 'active' || p.status === 'seeking_help')
  ).length;
  const activeOpenRoomsCount = (db.openRooms || []).filter(
    (r) => r.ownerId === userId && r.status === 'open'
  ).length;
  const activeExchangeOffersCount = (db.skillExchangeListings || []).filter(
    (l) => l.userId === userId && l.kind === 'offer' && (l.status === 'open' || l.status === 'matched' || l.status === 'in_progress')
  ).length;
  const activeExchangeNeedsCount = (db.skillExchangeListings || []).filter(
    (l) => l.userId === userId && l.kind === 'need' && (l.status === 'open' || l.status === 'matched' || l.status === 'in_progress')
  ).length;

  // Monthly ledger counts (anti-bypass: deleting an item created this month does NOT refund the monthly creation quota!)
  const ledgerCount = (metric: PersonalUsageMetricKey, pKey: string) =>
    db.personalUsageLedger!.filter((e) => e.userId === userId && e.metric === metric && e.periodKey === pKey).length;

  const fallbackRoomsMonth = (db.openRooms || []).filter((r) => r.ownerId === userId && r.createdAt >= monthStartIso).length;
  const fallbackChallengesMonth = (db.relayChallenges || []).filter((c) => c.creatorId === userId && c.createdAt >= monthStartIso).length;
  const fallbackParticipationsMonth = (db.relayChallenges || []).reduce((acc, c) => {
    const joined = c.submissions.filter((s) => s.userId === userId && s.createdAt >= monthStartIso).length;
    return acc + joined;
  }, 0);
  const fallbackProposalsMonth = (db.skillExchangeMatches || []).filter((m) => m.initiatorId === userId && m.createdAt >= monthStartIso).length;
  const fallbackProofsMonth = (db.skillProofs || []).filter((s) => s.userId === userId && s.createdAt >= monthStartIso).length;

  const newRoomsUsed = Math.max(ledgerCount('new_open_rooms_monthly', monthKey), fallbackRoomsMonth);
  const challengesCreatedUsed = Math.max(ledgerCount('challenges_created_monthly', monthKey), fallbackChallengesMonth);
  const challengeParticipationsUsed = Math.max(ledgerCount('challenge_participations_monthly', monthKey), fallbackParticipationsMonth);
  const proposalsUsed = Math.max(ledgerCount('new_exchange_proposals_monthly', monthKey), fallbackProposalsMonth);
  const proofsUsed = Math.max(ledgerCount('skill_proof_submissions_monthly', monthKey), fallbackProofsMonth);
  const weeklyStoryUsed = ledgerCount('weekly_story_weekly', weekKey);

  const storageBytesUsed = db.personalStorageFiles!
    .filter((f) => f.userId === userId && f.kind !== 'external_link')
    .reduce((sum, f) => sum + Math.max(0, Number(f.sizeBytes) || 0), 0);

  return {
    activeOpenProjects: makeQuotaSummary(activeOpenProjectsCount, limits.activeOpenProjects, 'active', null),
    newOpenRoomsMonthly: makeQuotaSummary(newRoomsUsed, limits.newOpenRoomsPerMonth, 'monthly', monthResetAt),
    activeOpenRooms: makeQuotaSummary(activeOpenRoomsCount, limits.activeOpenRooms, 'active', null),
    challengesCreatedMonthly: makeQuotaSummary(challengesCreatedUsed, limits.challengesCreatedPerMonth, 'monthly', monthResetAt),
    challengeParticipationsMonthly: makeQuotaSummary(challengeParticipationsUsed, limits.challengeParticipationsPerMonth, 'monthly', monthResetAt),
    activeExchangeOffers: makeQuotaSummary(activeExchangeOffersCount, limits.activeExchangeOffers, 'active', null),
    activeExchangeNeeds: makeQuotaSummary(activeExchangeNeedsCount, limits.activeExchangeNeeds, 'active', null),
    newExchangeProposalsMonthly: makeQuotaSummary(proposalsUsed, limits.newExchangeProposalsPerMonth, 'monthly', monthResetAt),
    skillProofSubmissionsMonthly: makeQuotaSummary(proofsUsed, limits.skillProofSubmissionsPerMonth, 'monthly', monthResetAt),
    weeklyStoryWeekly: makeQuotaSummary(weeklyStoryUsed, limits.weeklyStoryPerWeek, 'weekly', weekResetAt),
    storageBytes: makeQuotaSummary(storageBytesUsed, limits.personalStorageBytes, 'bytes', null),
    maxFileSizeBytes: limits.maxFileSizeBytes,
    maxResponsesPerRoom: limits.maxResponsesPerRoom
  };
}

export function checkPersonalQuota(
  userId: string,
  metric: PersonalUsageMetricKey,
  opts: { roomId?: string; bytesToAdd?: number; now?: Date } = {}
): { ok: true; summary: QuotaMetricSummary } | { ok: false; error: string; code: 'quota_exceeded'; metric: PersonalUsageMetricKey; summary: QuotaMetricSummary } {
  const db = getDatabase();
  const metrics = getPersonalUsageMetrics(userId, opts.now);

  if (metric === 'room_valid_responses') {
    const room = opts.roomId ? (db.openRooms || []).find((r) => r.id === opts.roomId) : undefined;
    const used = room ? room.responses.length : 0;
    const summary = makeQuotaSummary(used, metrics.maxResponsesPerRoom, 'active', null);
    if (used >= metrics.maxResponsesPerRoom) {
      return {
        ok: false,
        code: 'quota_exceeded',
        metric,
        summary,
        error: `This Open Room has reached the free limit of ${metrics.maxResponsesPerRoom} valid responses. Existing responses remain preserved.`
      };
    }
    return { ok: true, summary };
  }

  if (metric === 'personal_storage_bytes') {
    const add = Math.max(0, Number(opts.bytesToAdd) || 0);
    if (add > metrics.maxFileSizeBytes) {
      return {
        ok: false,
        code: 'quota_exceeded',
        metric,
        summary: metrics.storageBytes,
        error: `File exceeds the maximum allowed size of ${Math.round(metrics.maxFileSizeBytes / (1024 * 1024))} MB.`
      };
    }
    if (metrics.storageBytes.used + add > metrics.storageBytes.limit) {
      return {
        ok: false,
        code: 'quota_exceeded',
        metric,
        summary: metrics.storageBytes,
        error: `Personal storage limit (${Math.round(metrics.storageBytes.limit / (1024 * 1024))} MB) reached. Delete or free space without losing other data.`
      };
    }
    return { ok: true, summary: metrics.storageBytes };
  }

  const map: Record<Exclude<PersonalUsageMetricKey, 'room_valid_responses' | 'personal_storage_bytes'>, { summary: QuotaMetricSummary; message: string }> = {
    active_open_projects: {
      summary: metrics.activeOpenProjects,
      message: `Free limit reached: max ${metrics.activeOpenProjects.limit} active Open Projects. Archive a project to free a slot — your data is preserved.`
    },
    new_open_rooms_monthly: {
      summary: metrics.newOpenRoomsMonthly,
      message: `Monthly limit reached: ${metrics.newOpenRoomsMonthly.limit} new Open Rooms per month (resets ${metrics.newOpenRoomsMonthly.resetAt?.slice(0, 10)} UTC).`
    },
    active_open_rooms: {
      summary: metrics.activeOpenRooms,
      message: `Active limit reached: max ${metrics.activeOpenRooms.limit} open rooms at once. Close or archive an existing room to open a new one.`
    },
    challenges_created_monthly: {
      summary: metrics.challengesCreatedMonthly,
      message: `Monthly limit reached: ${metrics.challengesCreatedMonthly.limit} challenges created per month (resets ${metrics.challengesCreatedMonthly.resetAt?.slice(0, 10)} UTC).`
    },
    challenge_participations_monthly: {
      summary: metrics.challengeParticipationsMonthly,
      message: `Monthly limit reached: ${metrics.challengeParticipationsMonthly.limit} challenge participations per month (resets ${metrics.challengeParticipationsMonthly.resetAt?.slice(0, 10)} UTC).`
    },
    active_exchange_offers: {
      summary: metrics.activeExchangeOffers,
      message: `Active limit reached: max ${metrics.activeExchangeOffers.limit} active Skill Exchange offer. Close or complete your current offer to post another.`
    },
    active_exchange_needs: {
      summary: metrics.activeExchangeNeeds,
      message: `Active limit reached: max ${metrics.activeExchangeNeeds.limit} active Skill Exchange need. Close or complete your current need to post another.`
    },
    new_exchange_proposals_monthly: {
      summary: metrics.newExchangeProposalsMonthly,
      message: `Monthly limit reached: ${metrics.newExchangeProposalsMonthly.limit} new exchange proposals per month (resets ${metrics.newExchangeProposalsMonthly.resetAt?.slice(0, 10)} UTC).`
    },
    skill_proof_submissions_monthly: {
      summary: metrics.skillProofSubmissionsMonthly,
      message: `Monthly limit reached: ${metrics.skillProofSubmissionsMonthly.limit} Skill Proof submissions per month (resets ${metrics.skillProofSubmissionsMonthly.resetAt?.slice(0, 10)} UTC).`
    },
    weekly_story_weekly: {
      summary: metrics.weeklyStoryWeekly,
      message: `Weekly limit reached: ${metrics.weeklyStoryWeekly.limit} Weekly Story generation per week (resets ${metrics.weeklyStoryWeekly.resetAt?.slice(0, 10)} UTC).`
    }
  };

  const target = map[metric];
  if (target.summary.used >= target.summary.limit) {
    return {
      ok: false,
      code: 'quota_exceeded',
      metric,
      summary: target.summary,
      error: target.message
    };
  }
  return { ok: true, summary: target.summary };
}

// ---------------------------------------------------------------------------
// 6. PERSONAL STORAGE METADATA (10 MB / file, 100 MB / user)
// ---------------------------------------------------------------------------
export function isPersonalStorageBackendConfigured(): boolean {
  const bucket = typeof process !== 'undefined' ? String(process.env?.SUPABASE_STORAGE_BUCKET || '').trim() : '';
  const url = typeof process !== 'undefined' ? String(process.env?.NEXT_PUBLIC_SUPABASE_URL || process.env?.SUPABASE_URL || '').trim() : '';
  const key = typeof process !== 'undefined' ? String(process.env?.SUPABASE_SERVICE_ROLE_KEY || process.env?.SUPABASE_SECRET_KEY || '').trim() : '';
  return Boolean(bucket && url && key);
}

export function registerPersonalFileMeta(
  userId: string,
  input: {
    fileName: string;
    mimeType?: string;
    sizeBytes?: number;
    url?: string;
    projectId?: string;
    kind?: 'external_link' | 'uploaded_file';
  }
):
  | { ok: true; file: PersonalStorageFileMeta; storage: QuotaMetricSummary }
  | { ok: false; error: string; status: number; code?: string } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const fileName = String(input.fileName || '').trim().slice(0, 160);
  if (!fileName) return { ok: false, error: 'File name is required.', status: 400, code: 'invalid_file_name' };

  const kind: 'external_link' | 'uploaded_file' =
    input.kind || (input.url ? 'external_link' : 'uploaded_file');

  if (kind === 'external_link') {
    if (!input.url || !isValidHttpUrl(input.url)) {
      return { ok: false, error: 'External link must be a valid http/https URL.', status: 400, code: 'invalid_url' };
    }
    const file: PersonalStorageFileMeta = {
      id: makeId('pfile'),
      userId,
      projectId: input.projectId ? String(input.projectId).trim().slice(0, 100) : undefined,
      fileName,
      mimeType: String(input.mimeType || 'text/uri-list').trim().slice(0, 100),
      sizeBytes: 0,
      kind: 'external_link',
      storageBackend: 'external',
      url: String(input.url).trim().slice(0, 500),
      createdAt: new Date().toISOString()
    };
    db.personalStorageFiles!.unshift(file);
    saveDatabase(db);
    return { ok: true, file, storage: getPersonalUsageMetrics(userId).storageBytes };
  }

  // Binary upload metadata requires a configured object storage backend (never fake local/URL upload storage).
  if (!isPersonalStorageBackendConfigured()) {
    return {
      ok: false,
      code: 'storage_not_configured',
      status: 503,
      error: 'Binary file upload storage is not configured on this server. Save an external link (kind: "external_link") instead, or configure SUPABASE_STORAGE_BUCKET.'
    };
  }

  const sizeBytes = Math.floor(Number(input.sizeBytes));
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: 'File sizeBytes must be a positive integer.', status: 400, code: 'invalid_file_size' };
  }
  if (input.url && !isValidHttpUrl(input.url)) {
    return { ok: false, error: 'File URL must be a valid http/https URL.', status: 400, code: 'invalid_url' };
  }
  const quota = checkPersonalQuota(userId, 'personal_storage_bytes', { bytesToAdd: sizeBytes });
  if (!quota.ok) {
    return { ok: false, error: quota.error, status: 429, code: 'quota_exceeded' };
  }
  const file: PersonalStorageFileMeta = {
    id: makeId('pfile'),
    userId,
    projectId: input.projectId ? String(input.projectId).trim().slice(0, 100) : undefined,
    fileName,
    mimeType: String(input.mimeType || 'application/octet-stream').trim().slice(0, 100),
    sizeBytes,
    kind: 'uploaded_file',
    storageBackend: 'supabase_storage',
    url: input.url ? String(input.url).trim().slice(0, 500) : undefined,
    createdAt: new Date().toISOString()
  };
  db.personalStorageFiles!.unshift(file);
  saveDatabase(db);
  const updated = getPersonalUsageMetrics(userId).storageBytes;
  return { ok: true, file, storage: updated };
}

export function deletePersonalFileMeta(userId: string, fileId: string): { ok: true; storage: QuotaMetricSummary } | { ok: false; error: string } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const idx = db.personalStorageFiles!.findIndex((f) => f.id === fileId && f.userId === userId);
  if (idx < 0) return { ok: false, error: 'File not found.' };
  db.personalStorageFiles!.splice(idx, 1);
  saveDatabase(db);
  return { ok: true, storage: getPersonalUsageMetrics(userId).storageBytes };
}

// ---------------------------------------------------------------------------
// 7. CENTRAL FEATURE ACCESS REGISTRY & ENTITLEMENTS (Subscription != Credits)
// ---------------------------------------------------------------------------
export type FeatureAccessRequirement =
  | 'free'
  | 'public_free'
  | 'personal_advanced'
  | 'workspace_starter'
  | 'workspace_pro';

export interface FeatureAccessDefinition {
  key: string;
  scope: 'personal' | 'public' | 'community';
  accessRequirement: FeatureAccessRequirement;
  usageLimitKey: string | null;
  creditOperationKey: PaidPersonalOperationKey | null;
  permission: 'public' | 'self' | 'community_owner_or_admin';
  owner: 'platform' | 'user' | 'workspace';
  labelEn: string;
  labelAr: string;
}

export const FEATURE_ACCESS_REGISTRY: Record<string, FeatureAccessDefinition> = {
  open_projects: {
    key: 'open_projects',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: 'activeOpenProjects',
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Open Projects',
    labelAr: 'المشاريع المفتوحة'
  },
  open_rooms: {
    key: 'open_rooms',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: 'newOpenRoomsPerMonth',
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Open Rooms',
    labelAr: 'الغرف المفتوحة'
  },
  challenge_relay: {
    key: 'challenge_relay',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: 'challengesCreatedPerMonth',
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Challenge Relay',
    labelAr: 'سلسلة التحديات'
  },
  skill_exchange: {
    key: 'skill_exchange',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: 'activeExchangeOffers',
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Skill Exchange',
    labelAr: 'تبادل المهارات'
  },
  skill_proof: {
    key: 'skill_proof',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: 'skillProofSubmissionsPerMonth',
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Skill Proof Lab',
    labelAr: 'مختبر إثبات المهارات'
  },
  weekly_story_free: {
    key: 'weekly_story_free',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: 'weeklyStoryPerWeek',
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Weekly Personal Story (Basic)',
    labelAr: 'القصة الأسبوعية (الأساسية)'
  },
  focus_sprints: {
    key: 'focus_sprints',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: null,
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Focus Sprints (Local)',
    labelAr: 'جلسات التركيز المحلية'
  },
  public_discovery: {
    key: 'public_discovery',
    scope: 'public',
    accessRequirement: 'public_free',
    usageLimitKey: null,
    creditOperationKey: null,
    permission: 'public',
    owner: 'platform',
    labelEn: 'Public Discovery & Viewing',
    labelAr: 'الاكتشاف والمشاهدة العامة'
  },
  advanced_personal_discovery: {
    key: 'advanced_personal_discovery',
    scope: 'personal',
    accessRequirement: 'personal_advanced',
    usageLimitKey: null,
    creditOperationKey: null,
    permission: 'self',
    owner: 'user',
    labelEn: 'Advanced Personal Discovery',
    labelAr: 'الاكتشاف الشخصي المتقدم'
  },
  project_deep_analytics: {
    key: 'project_deep_analytics',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: null,
    creditOperationKey: 'project_deep_analytics',
    permission: 'self',
    owner: 'user',
    labelEn: 'Project Deep Analytics',
    labelAr: 'تحليل متعمق للمشاريع'
  },
  skill_proof_readiness_audit: {
    key: 'skill_proof_readiness_audit',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: null,
    creditOperationKey: 'skill_proof_readiness_audit',
    permission: 'self',
    owner: 'user',
    labelEn: 'Skill Proof Readiness Audit',
    labelAr: 'فحص جاهزية إثبات المهارات'
  },
  weekly_story_full_export: {
    key: 'weekly_story_full_export',
    scope: 'personal',
    accessRequirement: 'free',
    usageLimitKey: null,
    creditOperationKey: 'weekly_story_full_export',
    permission: 'self',
    owner: 'user',
    labelEn: 'Weekly Story Full Export',
    labelAr: 'تصدير القصة الأسبوعية الكاملة'
  },
  workspace_starter_management: {
    key: 'workspace_starter_management',
    scope: 'community',
    accessRequirement: 'workspace_starter',
    usageLimitKey: 'workspace_mam_free',
    creditOperationKey: null,
    permission: 'community_owner_or_admin',
    owner: 'workspace',
    labelEn: 'Workspace Starter Management',
    labelAr: 'إدارة المساحة الأساسية'
  },
  workspace_pro_automation: {
    key: 'workspace_pro_automation',
    scope: 'community',
    accessRequirement: 'workspace_pro',
    usageLimitKey: 'workspace_mam_pro',
    creditOperationKey: null,
    permission: 'community_owner_or_admin',
    owner: 'workspace',
    labelEn: 'Workspace Pro Automation',
    labelAr: 'أتمتة مساحة العمل (Pro)'
  },
  workspace_pro_analytics: {
    key: 'workspace_pro_analytics',
    scope: 'community',
    accessRequirement: 'workspace_pro',
    usageLimitKey: 'workspace_mam_pro',
    creditOperationKey: null,
    permission: 'community_owner_or_admin',
    owner: 'workspace',
    labelEn: 'Workspace Pro Analytics',
    labelAr: 'تحليلات مساحة العمل (Pro)'
  },
  workspace_pro_api_webhooks: {
    key: 'workspace_pro_api_webhooks',
    scope: 'community',
    accessRequirement: 'workspace_pro',
    usageLimitKey: 'workspace_mam_pro',
    creditOperationKey: null,
    permission: 'community_owner_or_admin',
    owner: 'workspace',
    labelEn: 'Workspace API & Webhooks',
    labelAr: 'واجهات API وWebhooks للمساحة'
  }
};

export function hasPersonalAdvancedEntitlement(userId: string, now: Date = new Date()): {
  active: boolean;
  source: 'personal_boost' | 'platform_admin' | null;
  expiresAt: string | null;
} {
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return { active: false, source: null, expiresAt: null };
  if (user.platformRole === 'platform_admin') {
    return { active: true, source: 'platform_admin', expiresAt: null };
  }
  const boost = getActivePersonalBoost(userId, now);
  if (boost) {
    return { active: true, source: 'personal_boost', expiresAt: boost.expiresAt };
  }
  return { active: false, source: null, expiresAt: null };
}

export function checkFeatureAccess(
  userId: string,
  featureKey: string,
  opts: { now?: Date } = {}
): {
  allowed: boolean;
  feature: FeatureAccessDefinition | null;
  entitlementSource: string | null;
  expiresAt: string | null;
  creditCost: number;
  creditTier: CreditPricingTier | null;
  reasonCode: string | null;
  reason: string | null;
} {
  const now = opts.now || new Date();
  const feature = FEATURE_ACCESS_REGISTRY[featureKey] || null;
  if (!feature) {
    return {
      allowed: false,
      feature: null,
      entitlementSource: null,
      expiresAt: null,
      creditCost: 0,
      creditTier: null,
      reasonCode: 'unknown_feature',
      reason: `Unknown feature key: ${featureKey}`
    };
  }

  const creditMeta = feature.creditOperationKey
    ? getOperationCreditCost(feature.creditOperationKey)
    : { tier: null as CreditPricingTier | null, cost: 0 };

  if (feature.accessRequirement === 'free' || feature.accessRequirement === 'public_free') {
    return {
      allowed: true,
      feature,
      entitlementSource: feature.accessRequirement,
      expiresAt: null,
      creditCost: creditMeta.cost,
      creditTier: creditMeta.tier,
      reasonCode: null,
      reason: null
    };
  }

  if (feature.accessRequirement === 'personal_advanced') {
    const ent = hasPersonalAdvancedEntitlement(userId, now);
    if (!ent.active) {
      return {
        allowed: false,
        feature,
        entitlementSource: null,
        expiresAt: null,
        creditCost: creditMeta.cost,
        creditTier: creditMeta.tier,
        reasonCode: 'personal_advanced_entitlement_required',
        reason: 'Requires active personal_advanced entitlement (e.g. Personal Boost from 5 qualified referrals). Credits alone cannot unlock this feature.'
      };
    }
    return {
      allowed: true,
      feature,
      entitlementSource: ent.source,
      expiresAt: ent.expiresAt,
      creditCost: creditMeta.cost,
      creditTier: creditMeta.tier,
      reasonCode: null,
      reason: null
    };
  }

  // Community Workspace features MUST be checked via verifyCommunityEntitlement(communityId, ..., { scopeKey }).
  // Personal Boost and Personal Credits NEVER unlock Workspace Starter/Pro!
  return {
    allowed: false,
    feature,
    entitlementSource: null,
    expiresAt: null,
    creditCost: 0,
    creditTier: null,
    reasonCode: 'workspace_entitlement_required',
    reason: 'Community workspace features require an independent workspace entitlement and cannot be unlocked by Personal Boost or Personal Credits.'
  };
}

// ---------------------------------------------------------------------------
// 7B. CREDITS WALLET & ATOMIC LEDGER (Non-negative, Idempotent, Auto-Refund, FIFO Expiry)
// ---------------------------------------------------------------------------
export function expireStaleCredits(userId?: string, now: Date = new Date()): number {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const nowMs = now.getTime();
  let expiredCount = 0;

  for (const tx of db.creditTransactions!) {
    if (tx.walletScope === 'workspace' || tx.workspaceId) continue;
    if (userId && tx.userId !== userId) continue;
    if (tx.type !== 'grant' || tx.status !== 'granted') continue;
    if (!tx.expiresAt) continue;
    if (new Date(tx.expiresAt).getTime() <= nowMs) {
      tx.status = 'expired';
      tx.updatedAt = now.toISOString();
      const expKey = `expire:${tx.id}`;
      if (!db.creditTransactions!.some((t) => t.idempotencyKey === expKey)) {
        db.creditTransactions!.unshift({
          id: makeId('ctx'),
          userId: tx.userId,
          amount: 0,
          type: 'expire',
          status: 'expired',
          source: tx.source,
          relatedAction: `Expired grant ${tx.id}`,
          idempotencyKey: expKey,
          expiresAt: tx.expiresAt,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
          meta: {
            originalTxId: tx.id,
            originalAmount: tx.amount,
            isPromo: Boolean(tx.meta?.isPromo),
            bucket: tx.meta?.isPromo ? 'promotional' : 'earned'
          }
        });
      }
      expiredCount += 1;
    }
  }
  if (expiredCount > 0) saveDatabase(db);
  return expiredCount;
}

function computeBalanceBuckets(userId: string, now: Date = new Date()): {
  totalBalance: number;
  promoBalance: number;
  earnedBalance: number;
  standardBalance: number;
  reservedAmount: number;
  promoSpentToday: number;
  promoDailyLimit: number;
  promoExpiresAt: string | null;
  batches: Array<{
    id: string;
    source: string;
    bucket: 'promotional' | 'earned';
    grantedAmount: number;
    remainingAmount: number;
    expiresAt: string | null;
    status: 'active' | 'expired';
  }>;
} {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const nowMs = now.getTime();
  const todayKey = getUtcDayKey(now);
  const cfg = getCreditPricingConfig();
  const activeBoost = getActivePersonalBoost(userId, now);

  const txTypeOrder = (type: string): number =>
    type === 'grant' ? 0 : type === 'reserve' || type === 'commit' ? 1 : 2;
  const userTxs = db.creditTransactions!
    .filter((t) => t.userId === userId && t.walletScope !== 'workspace' && !t.workspaceId)
    .slice()
    .sort((a, b) => {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
      return txTypeOrder(a.type) - txTypeOrder(b.type);
    });

  // Track each grant batch separately (FIFO by earliest expiry inside each bucket)
  const promoBatches: Array<{ id: string; source: string; grantedAmount: number; remaining: number; expiresAt: string | null; createdAt: string; expired: boolean }> = [];
  const earnedBatches: Array<{ id: string; source: string; grantedAmount: number; remaining: number; expiresAt: string | null; createdAt: string; expired: boolean }> = [];
  let reservedAmount = 0;
  let promoSpentToday = 0;

  for (const tx of userTxs) {
    const isPromo = Boolean(tx.meta?.isPromo || tx.meta?.bucket === 'promotional');
    if (tx.type === 'grant') {
      const expired = tx.status === 'expired' || Boolean(tx.expiresAt && new Date(tx.expiresAt).getTime() <= nowMs);
      const batch = {
        id: tx.id,
        source: tx.source,
        grantedAmount: Math.max(0, tx.amount),
        remaining: Math.max(0, tx.amount),
        expiresAt: tx.expiresAt || null,
        createdAt: tx.createdAt,
        expired
      };
      if (isPromo) promoBatches.push(batch);
      else earnedBatches.push(batch);
    } else if (
      (tx.type === 'commit' && tx.status === 'committed') ||
      (tx.type === 'reserve' && tx.status === 'reserved')
    ) {
      const pAmt = Math.max(0, Number(tx.meta?.promoUsed) || (isPromo ? Math.abs(tx.amount) : 0));
      const eAmt = Math.max(0, Number(tx.meta?.standardUsed) || Math.max(0, Math.abs(tx.amount) - pAmt));
      if (tx.type === 'reserve' && tx.status === 'reserved') {
        reservedAmount += pAmt + eAmt;
      }
      if (tx.createdAt.slice(0, 10) === todayKey) {
        promoSpentToday += pAmt;
      }

      const txMs = new Date(tx.createdAt).getTime();
      // Deduct chronologically from batches that existed and were unexpired at tx time (FIFO by expiry)
      const drainFrom = (
        batches: Array<{ remaining: number; expiresAt: string | null; createdAt: string }>,
        needed: number
      ) => {
        let left = needed;
        const eligible = batches
          .filter((b) => b.remaining > 0 && new Date(b.createdAt).getTime() <= txMs && (!b.expiresAt || new Date(b.expiresAt).getTime() > txMs))
          .sort((a, b) => {
            const ae = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
            const be = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
            return ae - be;
          });
        for (const b of eligible) {
          if (left <= 0) break;
          const take = Math.min(b.remaining, left);
          b.remaining -= take;
          left -= take;
        }
      };
      drainFrom(promoBatches, pAmt);
      drainFrom(earnedBatches, eAmt);
    }
  }

  // Zero out remaining balance of any batch that has expired as of `now`
  for (const b of promoBatches) {
    if (b.expired) b.remaining = 0;
  }
  for (const b of earnedBatches) {
    if (b.expired) b.remaining = 0;
  }

  const promoBalance = promoBatches.reduce((sum, b) => sum + Math.max(0, b.remaining), 0);
  const earnedBalance = earnedBatches.reduce((sum, b) => sum + Math.max(0, b.remaining), 0);
  const activePromoExpiries = promoBatches
    .filter((b) => b.remaining > 0 && b.expiresAt)
    .map((b) => b.expiresAt!)
    .sort();
  const promoExpiresAt = activePromoExpiries.length > 0 ? activePromoExpiries[0] : null;

  return {
    totalBalance: Math.max(0, promoBalance + earnedBalance),
    promoBalance,
    earnedBalance,
    standardBalance: earnedBalance,
    reservedAmount,
    promoSpentToday,
    promoDailyLimit: activeBoost?.dailyCreditLimit || cfg.boostDailySpendLimit,
    promoExpiresAt,
    batches: [
      ...promoBatches.map((b) => ({
        id: b.id,
        source: b.source,
        bucket: 'promotional' as const,
        grantedAmount: b.grantedAmount,
        remainingAmount: b.remaining,
        expiresAt: b.expiresAt,
        status: b.expired ? ('expired' as const) : ('active' as const)
      })),
      ...earnedBatches.map((b) => ({
        id: b.id,
        source: b.source,
        bucket: 'earned' as const,
        grantedAmount: b.grantedAmount,
        remainingAmount: b.remaining,
        expiresAt: b.expiresAt,
        status: b.expired ? ('expired' as const) : ('active' as const)
      }))
    ]
  };
}

export function getCreditWalletSummary(userId: string, now: Date = new Date()) {
  expireStaleCredits(userId, now);
  const db = getDatabase();
  ensureEconomyArrays(db);
  const buckets = computeBalanceBuckets(userId, now);
  const activeBoost = getActivePersonalBoost(userId, now);
  const ent = hasPersonalAdvancedEntitlement(userId, now);
  const recentTransactions = db.creditTransactions!
    .filter((t) => t.userId === userId && t.walletScope !== 'workspace' && !t.workspaceId)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
    .slice(0, 50);

  return {
    ...buckets,
    boostActive: Boolean(activeBoost),
    boostExpiresAt: activeBoost?.expiresAt || null,
    personalAdvancedActive: ent.active,
    personalAdvancedSource: ent.source,
    transferable: false as const,
    cashOutAllowed: false as const,
    workspaceBillingLinked: false as const,
    transactions: recentTransactions
  };
}

export function grantCredits(input: {
  userId: string;
  amount: number;
  source: string;
  idempotencyKey: string;
  expiresAt?: string;
  isPromo?: boolean;
  relatedAction?: string;
  meta?: Record<string, any>;
  now?: Date;
}): { ok: true; transaction: CreditTransaction; duplicate: boolean } | { ok: false; error: string; code?: 'invalid_amount' | 'idempotency_conflict' | 'user_not_found' } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const amt = Math.floor(Number(input.amount));
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false, code: 'invalid_amount', error: 'Credit grant amount must be a positive integer.' };
  }
  const existing = db.creditTransactions!.find((t) => t.idempotencyKey === input.idempotencyKey);
  if (existing) {
    const sameBinding =
      existing.userId === input.userId &&
      existing.type === 'grant' &&
      existing.amount === amt &&
      existing.source === input.source &&
      (existing.relatedAction || '') === (input.relatedAction || '');
    if (!sameBinding) {
      return {
        ok: false,
        code: 'idempotency_conflict',
        error: 'Idempotency key is already bound to a different user, amount, source, or action.'
      };
    }
    return { ok: true, transaction: existing, duplicate: true };
  }
  if (!db.users.some((u) => u.id === input.userId)) {
    return { ok: false, code: 'user_not_found', error: 'Recipient user not found.' };
  }
  const nowIso = (input.now || new Date()).toISOString();
  const tx: CreditTransaction = {
    id: makeId('ctx'),
    userId: input.userId,
    amount: amt,
    type: 'grant',
    status: 'granted',
    source: input.source,
    relatedAction: input.relatedAction,
    idempotencyKey: input.idempotencyKey,
    expiresAt: input.expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
    meta: { ...(input.meta || {}), isPromo: Boolean(input.isPromo) }
  };
  db.creditTransactions!.unshift(tx);
  saveDatabase(db);
  return { ok: true, transaction: tx, duplicate: false };
}

export function reserveCredits(input: {
  userId: string;
  cost: number;
  source: string;
  relatedAction: string;
  idempotencyKey: string;
  meta?: Record<string, any>;
  now?: Date;
}): { ok: true; reservation: CreditTransaction; duplicate: boolean } | { ok: false; error: string; code: 'insufficient_credits' | 'daily_promo_limit' | 'invalid_amount' | 'idempotency_conflict' | 'reservation_refunded' } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const now = input.now || new Date();
  const cost = Math.floor(Number(input.cost));
  if (!Number.isFinite(cost) || cost < 0) {
    return { ok: false, code: 'invalid_amount', error: 'Invalid credit cost.' };
  }

  // Strict idempotency binding: idempotencyKey is bound to (userId, relatedAction, cost).
  // Reusing a key for a different action/cost returns conflict (409).
  // Reusing a key whose reservation was refunded MUST NOT re-execute for free (409).
  const existing = db.creditTransactions!.find(
    (t) => t.idempotencyKey === input.idempotencyKey && t.userId === input.userId
  );
  if (existing) {
    if (
      (existing.type !== 'reserve' && existing.type !== 'commit') ||
      existing.relatedAction !== input.relatedAction ||
      Math.abs(existing.amount) !== cost
    ) {
      return {
        ok: false,
        code: 'idempotency_conflict',
        error: 'Idempotency key was already used for a different operation or cost.'
      };
    }
    if (existing.status === 'refunded') {
      return {
        ok: false,
        code: 'reservation_refunded',
        error: 'This idempotency key belongs to a refunded operation. Submit a new request with a fresh idempotencyKey.'
      };
    }
    return { ok: true, reservation: existing, duplicate: true };
  }

  expireStaleCredits(input.userId, now);
  const buckets = computeBalanceBuckets(input.userId, now);

  if (cost === 0) {
    const nowIso = now.toISOString();
    const zeroTx: CreditTransaction = {
      id: makeId('ctx'),
      userId: input.userId,
      amount: 0,
      type: 'reserve',
      status: 'reserved',
      source: input.source,
      relatedAction: input.relatedAction,
      idempotencyKey: input.idempotencyKey,
      createdAt: nowIso,
      updatedAt: nowIso,
      meta: { ...(input.meta || {}), promoUsed: 0, standardUsed: 0 }
    };
    db.creditTransactions!.unshift(zeroTx);
    saveDatabase(db);
    return { ok: true, reservation: zeroTx, duplicate: false };
  }

  if (buckets.totalBalance < cost) {
    return {
      ok: false,
      code: 'insufficient_credits',
      error: `Insufficient credits: requires ${cost}, available ${buckets.totalBalance}.`
    };
  }

  // Spend promotional (expiring) credits first, respecting daily promotional spend cap (default 20/day)
  const promoRemainingToday = Math.max(0, buckets.promoDailyLimit - buckets.promoSpentToday);
  const maxPromoUsable = Math.min(buckets.promoBalance, promoRemainingToday, cost);
  const neededFromStandard = cost - maxPromoUsable;

  if (buckets.standardBalance < neededFromStandard) {
    return {
      ok: false,
      code: 'daily_promo_limit',
      error: `Daily promotional credit spend limit (${buckets.promoDailyLimit}/day) reached. Spent today: ${buckets.promoSpentToday}/${buckets.promoDailyLimit}. Try again tomorrow (UTC).`
    };
  }

  const promoUsed = maxPromoUsable;
  const standardUsed = neededFromStandard;
  const nowIso = now.toISOString();

  const tx: CreditTransaction = {
    id: makeId('ctx'),
    userId: input.userId,
    amount: -cost,
    type: 'reserve',
    status: 'reserved',
    source: input.source,
    relatedAction: input.relatedAction,
    idempotencyKey: input.idempotencyKey,
    createdAt: nowIso,
    updatedAt: nowIso,
    meta: { ...(input.meta || {}), promoUsed, standardUsed, isPromo: promoUsed > 0 && standardUsed === 0 }
  };
  db.creditTransactions!.unshift(tx);
  saveDatabase(db);
  return { ok: true, reservation: tx, duplicate: false };
}

export function commitCreditReservation(reservationId: string, now: Date = new Date()): CreditTransaction | null {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const tx = db.creditTransactions!.find((t) => t.id === reservationId);
  if (!tx) return null;
  if (tx.type === 'commit' && tx.status === 'committed') return tx;
  // Never silently pretend a refunded, expired, or grant transaction was committed!
  if (tx.type !== 'reserve' || tx.status !== 'reserved') return null;
  tx.type = 'commit';
  tx.status = 'committed';
  tx.updatedAt = now.toISOString();
  saveDatabase(db);
  return tx;
}

export function refundCreditReservation(
  reservationId: string,
  reason: string,
  now: Date = new Date()
): CreditTransaction | null {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const tx = db.creditTransactions!.find((t) => t.id === reservationId);
  if (!tx) return null;
  // Only reserve/commit rows may be refunded; reject grants, expirations, and refund rows!
  if (tx.type !== 'reserve' && tx.type !== 'commit') return null;
  const refundKey = `refund:${tx.id}`;
  const existingRefund = db.creditTransactions!.find((t) => t.idempotencyKey === refundKey);
  if (existingRefund) return existingRefund;
  if (tx.status === 'refunded') return null;

  const nowIso = now.toISOString();
  const refundAmount = Math.abs(tx.amount);
  tx.status = 'refunded';
  tx.updatedAt = nowIso;
  tx.meta = { ...(tx.meta || {}), refundReason: reason };

  const refundEntry: CreditTransaction = {
    id: makeId('ctx'),
    userId: tx.userId,
    amount: refundAmount,
    type: 'refund',
    status: 'refunded',
    source: tx.source,
    relatedAction: `Refund: ${tx.relatedAction || ''} (${reason})`.trim(),
    idempotencyKey: refundKey,
    createdAt: nowIso,
    updatedAt: nowIso,
    meta: {
      originalReservationId: tx.id,
      reason,
      promoUsed: tx.meta?.promoUsed || 0,
      standardUsed: tx.meta?.standardUsed || 0
    }
  };
  db.creditTransactions!.unshift(refundEntry);
  saveDatabase(db);
  return refundEntry;
}

// ---------------------------------------------------------------------------
// 8. REAL DB-BACKED PAID PERSONAL OPERATIONS (Entitlement Gate + Preview + Credits)
// ---------------------------------------------------------------------------
export function previewPaidPersonalOperation(
  userId: string,
  operation: PaidPersonalOperationKey,
  now: Date = new Date()
) {
  const wallet = getCreditWalletSummary(userId, now);
  const access = checkFeatureAccess(userId, operation, { now });
  const cost = access.creditCost;
  const promoRemainingToday = Math.max(0, wallet.promoDailyLimit - wallet.promoSpentToday);
  const maxPromoUsable = Math.min(wallet.promoBalance, promoRemainingToday, cost);
  const neededFromEarned = Math.max(0, cost - maxPromoUsable);
  const sufficientCredits = wallet.totalBalance >= cost;
  const withinDailyPromoLimit = wallet.earnedBalance >= neededFromEarned;

  return {
    operation,
    feature: access.feature,
    tier: access.creditTier,
    cost,
    currentBalance: wallet.totalBalance,
    balanceAfterExecution: Math.max(0, wallet.totalBalance - cost),
    promoBalance: wallet.promoBalance,
    earnedBalance: wallet.earnedBalance,
    promoSpentToday: wallet.promoSpentToday,
    promoDailyLimit: wallet.promoDailyLimit,
    entitlementAllowed: access.allowed,
    entitlementSource: access.entitlementSource,
    entitlementExpiresAt: access.expiresAt,
    sufficientCredits,
    withinDailyPromoLimit,
    canExecute: access.allowed && sufficientCredits && withinDailyPromoLimit,
    reasonCode: !access.allowed
      ? access.reasonCode
      : !sufficientCredits
        ? 'insufficient_credits'
        : !withinDailyPromoLimit
          ? 'daily_promo_limit'
          : null,
    reason: !access.allowed
      ? access.reason
      : !sufficientCredits
        ? `Insufficient credits: requires ${cost}, available ${wallet.totalBalance}.`
        : !withinDailyPromoLimit
          ? `Daily promotional credit spend limit (${wallet.promoDailyLimit}/day) reached.`
          : null
  };
}

export function runPaidPersonalOperation(
  userId: string,
  operation: PaidPersonalOperationKey,
  opts: { idempotencyKey?: string; forceFailForTest?: boolean; now?: Date } = {}
): {
  ok: true;
  operation: PaidPersonalOperationKey;
  tier: CreditPricingTier;
  cost: number;
  idempotencyKey: string;
  duplicate: boolean;
  result: Record<string, any>;
  wallet: ReturnType<typeof getCreditWalletSummary>;
} | {
  ok: false;
  error: string;
  code: string;
  status: number;
  wallet: ReturnType<typeof getCreditWalletSummary>;
} {
  const now = opts.now || new Date();
  if (!(operation in DEFAULT_CREDIT_PRICING_CONFIG.operations)) {
    return { ok: false, code: 'invalid_operation', error: 'Unknown paid operation.', status: 400, wallet: getCreditWalletSummary(userId, now) };
  }
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  if (!user) {
    return { ok: false, code: 'user_not_found', error: 'User not found.', status: 404, wallet: getCreditWalletSummary(userId, now) };
  }

  // MANDATORY PILLAR 1 GATE: Check Entitlement FIRST (Credits ALONE NEVER unlock personal_advanced!)
  const access = checkFeatureAccess(userId, operation, { now });
  if (!access.allowed) {
    return {
      ok: false,
      code: access.reasonCode || 'personal_advanced_entitlement_required',
      error: access.reason || 'Active personal_advanced entitlement required to execute this operation.',
      status: 403,
      wallet: getCreditWalletSummary(userId, now)
    };
  }

  const idempotencyKey = opts.idempotencyKey?.trim() || `${userId}:op:${operation}:${now.toISOString().slice(0, 16)}:${crypto.randomBytes(3).toString('hex')}`;
  const { tier, cost } = getOperationCreditCost(operation);

  const reserve = reserveCredits({
    userId,
    cost,
    source: 'personal_operation',
    relatedAction: operation,
    idempotencyKey,
    meta: { tier, operation },
    now
  });
  if (!reserve.ok) {
    const httpStatus = reserve.code === 'idempotency_conflict' || reserve.code === 'reservation_refunded' ? 409 : 402;
    return {
      ok: false,
      code: reserve.code,
      error: reserve.error,
      status: httpStatus,
      wallet: getCreditWalletSummary(userId, now)
    };
  }

  // Return cached committed result cleanly without re-executing or double-charging
  if (reserve.duplicate && reserve.reservation.status === 'committed') {
    return {
      ok: true,
      operation,
      tier,
      cost,
      idempotencyKey,
      duplicate: true,
      result: (reserve.reservation.meta?.cachedResult as Record<string, any>) || {},
      wallet: getCreditWalletSummary(userId, now)
    };
  }

  try {
    if (opts.forceFailForTest) {
      throw new Error('Simulated operation failure for refund verification');
    }

    let result: Record<string, any> = {};
    if (operation === 'project_deep_analytics') {
      const projects = (db.openProjects || []).filter((p) => p.ownerId === userId);
      const totalSteps = projects.reduce((s, p) => s + p.steps.length, 0);
      const doneSteps = projects.reduce((s, p) => s + p.steps.filter((st) => st.done).length, 0);
      const totalForks = projects.reduce((s, p) => s + (p.forkCount || 0), 0);
      const totalViews = projects.reduce((s, p) => s + (p.viewCount || 0), 0);
      const stalledProjects = projects
        .filter((p) => (p.status === 'active' || p.status === 'seeking_help') && p.steps.some((st) => !st.done))
        .map((p) => ({
          id: p.id,
          title: p.title,
          pendingSteps: p.steps.filter((st) => !st.done).length,
          daysSinceUpdate: Math.max(0, Math.floor((now.getTime() - new Date(p.updatedAt).getTime()) / 86400000))
        }));
      const myRooms = (db.openRooms || []).filter((r) => r.ownerId === userId);
      const totalRoomViews = myRooms.reduce((s, r) => s + (r.viewCount || 0), 0);
      const totalRoomResponses = myRooms.reduce((s, r) => s + r.responses.length + r.votes.length, 0);
      result = {
        generatedAt: now.toISOString(),
        projectCount: projects.length,
        activeCount: projects.filter((p) => p.status === 'active' || p.status === 'seeking_help').length,
        completedCount: projects.filter((p) => p.status === 'completed').length,
        stepCompletionRate: totalSteps > 0 ? Math.round((doneSteps / totalSteps) * 100) : 0,
        totalForks,
        totalViews,
        roomResponseConversionPct: totalRoomViews > 0 ? Math.round((totalRoomResponses / totalRoomViews) * 100) : 0,
        stalledProjects
      };
    } else if (operation === 'skill_proof_readiness_audit') {
      const proofs = (db.skillProofs || []).filter((p) => p.userId === userId);
      const withEvidence = proofs.filter((p) => Boolean(p.evidenceUrl)).length;
      const peerReviewed = proofs.filter((p) => p.status === 'peer_reviewed' || p.status === 'verified').length;
      const verified = proofs.filter((p) => p.status === 'verified').length;
      const gaps = proofs
        .filter((p) => p.status !== 'verified')
        .map((p) => ({
          id: p.id,
          skillName: p.skillName,
          status: p.status,
          missing: [
            ...(!p.evidenceUrl ? ['Attach a verifiable evidence URL'] : []),
            ...(p.reviews.length === 0 ? ['Request at least one peer review'] : []),
            ...(p.explanation.length < 40 ? ['Expand proof explanation to 40+ characters'] : [])
          ]
        }));
      result = {
        generatedAt: now.toISOString(),
        totalProofs: proofs.length,
        withEvidence,
        peerReviewed,
        verified,
        readinessScore: proofs.length > 0 ? Math.round(((withEvidence + peerReviewed + verified) / (proofs.length * 3)) * 100) : 0,
        gaps
      };
    } else if (operation === 'weekly_story_full_export') {
      const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
      const projects = (db.openProjects || []).filter((p) => p.ownerId === userId);
      const rooms = (db.openRooms || []).filter((r) => r.ownerId === userId);
      const challenges = (db.relayChallenges || []).filter((c) => c.creatorId === userId || c.participantIds.includes(userId));
      const exchanges = (db.skillExchangeMatches || []).filter((m) => m.initiatorId === userId || m.recipientId === userId);
      const proofs = (db.skillProofs || []).filter((p) => p.userId === userId);
      const markdownLines = [
        `# Weekly Personal Story — ${user.name}`,
        `Generated: ${now.toISOString()}`,
        `- Projects: ${projects.length} (${projects.filter((p) => p.updatedAt >= weekAgo).length} updated this week)`,
        `- Open Rooms: ${rooms.length} (${rooms.reduce((s, r) => s + r.votes.length + r.responses.length, 0)} total interactions)`,
        `- Challenge Relays: ${challenges.length}`,
        `- Skill Exchanges: ${exchanges.length} (${exchanges.filter((m) => m.status === 'completed').length} completed)`,
        `- Skill Proofs: ${proofs.length} (${proofs.filter((p) => p.status === 'verified').length} verified)`
      ];
      result = {
        generatedAt: now.toISOString(),
        periodStart: weekAgo,
        counts: {
          projects: projects.length,
          rooms: rooms.length,
          challenges: challenges.length,
          exchanges: exchanges.length,
          proofs: proofs.length
        },
        markdown: markdownLines.join('\n')
      };
    }

    const committed = commitCreditReservation(reserve.reservation.id, now);
    if (!committed) {
      return {
        ok: false,
        code: 'reservation_commit_failed',
        error: 'Could not finalize credit reservation because it is no longer in a reserved state.',
        status: 409,
        wallet: getCreditWalletSummary(userId, now)
      };
    }
    committed.meta = { ...(committed.meta || {}), cachedResult: result };
    saveDatabase(getDatabase());
    return {
      ok: true,
      operation,
      tier,
      cost,
      idempotencyKey,
      duplicate: reserve.duplicate,
      result,
      wallet: getCreditWalletSummary(userId, now)
    };
  } catch (err) {
    refundCreditReservation(reserve.reservation.id, err instanceof Error ? err.message : 'operation_failed', now);
    return {
      ok: false,
      code: 'operation_failed_refunded',
      error: 'Operation failed and your reserved credits were automatically refunded.',
      status: 500,
      wallet: getCreditWalletSummary(userId, now)
    };
  }
}

// ---------------------------------------------------------------------------
// 9. REFERRAL REWARDS: 5 Qualified Friends -> 7d Personal Boost + 100 Promo Credits
//    (60-day cooldown, non-stacking, immutable 1:1 attribution, zero Workspace Pro bleed)
// ---------------------------------------------------------------------------
function hasVerifiedIdentity(user: User): boolean {
  const db = getDatabase();
  const auth = (db.authAccounts || []).find((a) => a.id === user.id);
  if (auth?.emailVerified) return true;
  if (user.identities?.telegramId || user.identities?.discordId) return true;
  const ext = (db.externalAuthAccounts || []).some((e) => e.userId === user.id);
  return ext;
}

function findDuplicateIdentity(user: User, excludeUserId: string): boolean {
  const db = getDatabase();
  const normEmail = (user.email || '').trim().toLowerCase();
  const tgId = user.identities?.telegramId;
  const dcId = user.identities?.discordId;
  return db.users.some((other) => {
    if (other.id === excludeUserId) return false;
    if (normEmail && (other.email || '').trim().toLowerCase() === normEmail) return true;
    if (tgId && other.identities?.telegramId === tgId) return true;
    if (dcId && other.identities?.discordId === dcId) return true;
    return false;
  });
}

function hasMeaningfulAction(userId: string): { done: boolean; actionType?: string } {
  const db = getDatabase();
  if ((db.openProjects || []).some((p) => p.ownerId === userId)) return { done: true, actionType: 'project_created' };
  if ((db.openRooms || []).some((r) => r.ownerId === userId)) return { done: true, actionType: 'room_created' };
  if ((db.openRooms || []).some((r) => r.responses.some((res) => res.authorId === userId))) return { done: true, actionType: 'room_response' };
  if ((db.relayChallenges || []).some((c) => c.creatorId === userId || c.participantIds.includes(userId))) return { done: true, actionType: 'challenge_action' };
  if ((db.skillExchangeListings || []).some((l) => l.userId === userId)) return { done: true, actionType: 'exchange_listing' };
  if ((db.skillProofs || []).some((s) => s.userId === userId)) return { done: true, actionType: 'skill_proof' };
  if ((db.focusSprints || []).some((s) => (s.hostUserId === userId || s.participantIds.includes(userId)) && s.status === 'completed')) return { done: true, actionType: 'focus_sprint' };
  if ((db.growthEvents || []).some((e) => e.userId === userId && e.event === 'first_meaningful_action')) return { done: true, actionType: 'first_meaningful_action' };
  return { done: false };
}

export function attributeReferralSignup(input: {
  referrerUserId?: string;
  referredUserId: string;
  roomId?: string;
  deviceSignalHash?: string;
  now?: Date;
}): { ok: boolean; record?: QualifiedReferralRecord; reason?: string } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const referred = db.users.find((u) => u.id === input.referredUserId);
  if (!referred) return { ok: false, reason: 'referred_user_not_found' };

  // Resolve referrer from explicit ref or room owner
  let referrerId = input.referrerUserId?.trim() || '';
  if (!referrerId && input.roomId) {
    const room = (db.openRooms || []).find((r) => r.id === input.roomId);
    if (room) referrerId = room.ownerId;
  }
  if (!referrerId) return { ok: false, reason: 'no_referrer' };

  // Immutable 1:1 attribution: never overwrite an existing attribution for this referred account
  const existing = db.qualifiedReferrals!.find((r) => r.referredUserId === referred.id);
  if (existing) return { ok: true, record: existing, reason: 'already_attributed' };

  const nowIso = (input.now || new Date()).toISOString();
  const selfReferralFlag = referrerId === referred.id;
  const referrerExists = db.users.some((u) => u.id === referrerId);
  if (!referrerExists && !selfReferralFlag) {
    return { ok: false, reason: 'referrer_not_found' };
  }

  // Note: NEVER auto-reject purely based on shared IP / deviceSignalHash.
  // Only reject duplicate email / Telegram / Discord identity or self-referral.
  const duplicateFlag = findDuplicateIdentity(referred, referred.id);
  const identityVerified = hasVerifiedIdentity(referred);
  const onboardingCompleted = Boolean(referred.personalPreferences?.onboardingCompletedAt);
  const meaningful = hasMeaningfulAction(referred.id);

  let status: QualifiedReferralRecord['status'] = 'pending';
  let disqualificationReason: string | undefined;
  if (selfReferralFlag) {
    status = 'disqualified';
    disqualificationReason = 'self_referral';
  } else if (duplicateFlag) {
    status = 'disqualified';
    disqualificationReason = 'duplicate_identity';
  }

  const record: QualifiedReferralRecord = {
    id: makeId('qref'),
    referrerUserId: referrerId,
    referredUserId: referred.id,
    roomId: input.roomId,
    emailNormalized: (referred.email || '').trim().toLowerCase() || undefined,
    identityVerified,
    onboardingCompleted,
    meaningfulActionCompleted: meaningful.done,
    meaningfulActionType: meaningful.actionType,
    deviceSignalHash: input.deviceSignalHash,
    duplicateFlag,
    selfReferralFlag,
    status,
    disqualificationReason,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  db.qualifiedReferrals!.unshift(record);
  saveDatabase(db);

  if (status === 'pending' && identityVerified && onboardingCompleted && meaningful.done) {
    refreshReferralQualification(referred.id, { now: input.now });
  }
  return { ok: true, record };
}

export function refreshReferralQualification(
  referredUserId: string,
  opts: { meaningfulActionType?: string; now?: Date } = {}
): { updated: boolean; record?: QualifiedReferralRecord; rewardGranted?: boolean } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const record = db.qualifiedReferrals!.find((r) => r.referredUserId === referredUserId);
  if (!record) return { updated: false };
  if (record.status === 'disqualified' || record.status === 'qualified') {
    return { updated: false, record };
  }
  const user = db.users.find((u) => u.id === referredUserId);
  if (!user) return { updated: false, record };

  const now = opts.now || new Date();
  record.duplicateFlag = findDuplicateIdentity(user, user.id);
  record.identityVerified = hasVerifiedIdentity(user);
  record.onboardingCompleted = Boolean(user.personalPreferences?.onboardingCompletedAt);
  const meaningful = hasMeaningfulAction(user.id);
  if (opts.meaningfulActionType) {
    record.meaningfulActionCompleted = true;
    record.meaningfulActionType = opts.meaningfulActionType;
  } else if (meaningful.done) {
    record.meaningfulActionCompleted = true;
    record.meaningfulActionType = record.meaningfulActionType || meaningful.actionType;
  }
  record.updatedAt = now.toISOString();

  if (record.selfReferralFlag) {
    record.status = 'disqualified';
    record.disqualificationReason = 'self_referral';
    saveDatabase(db);
    return { updated: true, record };
  }
  if (record.duplicateFlag) {
    record.status = 'disqualified';
    record.disqualificationReason = 'duplicate_identity';
    saveDatabase(db);
    return { updated: true, record };
  }

  let rewardGranted = false;
  if (record.identityVerified && record.onboardingCompleted && record.meaningfulActionCompleted) {
    record.status = 'qualified';
    record.qualifiedAt = now.toISOString();
    record.disqualificationReason = undefined;
    saveDatabase(db);
    const grantRes = tryGrantReferralBoost(record.referrerUserId, now);
    rewardGranted = grantRes.granted;
  } else {
    saveDatabase(db);
  }
  return { updated: true, record, rewardGranted };
}

export function tryGrantReferralBoost(
  referrerUserId: string,
  now: Date = new Date()
): { granted: boolean; reason?: string; boost?: PersonalBoostRecord; cooldownUntil?: string } {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const cfg = getCreditPricingConfig();
  const required = cfg.qualifiedReferralsRequired;

  // Non-stacking: cannot grant a second active Personal Boost
  const activeBoost = getActivePersonalBoost(referrerUserId, now);
  if (activeBoost) {
    return { granted: false, reason: 'boost_already_active', boost: activeBoost };
  }

  // 60-day cooldown check after last referral reward cycle
  const pastReferralBoosts = db.personalBoosts!
    .filter((b) => b.userId === referrerUserId && b.source === 'referral_reward')
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  if (pastReferralBoosts.length > 0) {
    const lastStart = new Date(pastReferralBoosts[0].startedAt).getTime();
    const cooldownEnd = lastStart + cfg.referralCooldownDays * 86400000;
    if (now.getTime() < cooldownEnd) {
      return {
        granted: false,
        reason: 'cooldown_active',
        cooldownUntil: new Date(cooldownEnd).toISOString()
      };
    }
  }

  // Collect unconsumed qualified referrals
  const unconsumed = db.qualifiedReferrals!.filter(
    (r) =>
      r.referrerUserId === referrerUserId &&
      r.status === 'qualified' &&
      !r.rewardCycleId &&
      r.walletScope !== 'workspace' &&
      !r.workspaceId
  );
  if (unconsumed.length < required) {
    return { granted: false, reason: 'not_enough_qualified_referrals' };
  }

  const cycleId = `rcycle_${referrerUserId}_${Math.floor(now.getTime() / 1000)}`;
  const selected = unconsumed.slice(0, required);
  const expiresAt = new Date(now.getTime() + cfg.referralRewardBoostDays * 86400000).toISOString();

  const boost: PersonalBoostRecord = {
    id: makeId('pboost'),
    userId: referrerUserId,
    source: 'referral_reward',
    startedAt: now.toISOString(),
    expiresAt,
    creditsGranted: cfg.referralRewardCredits,
    dailyCreditLimit: cfg.boostDailySpendLimit,
    status: 'active',
    rewardCycleId: cycleId
  };

  // Atomically verify & grant promotional credits BEFORE finalizing referral consumption and boost activation!
  if (cfg.referralRewardCredits > 0) {
    const grantRes = grantCredits({
      userId: referrerUserId,
      amount: cfg.referralRewardCredits,
      source: 'referral_reward',
      relatedAction: `Referral Reward (${required} qualified friends -> ${cfg.referralRewardBoostDays}d Personal Boost)`,
      idempotencyKey: `referral_boost_credits:${cycleId}`,
      expiresAt,
      isPromo: true,
      meta: { boostId: boost.id, cycleId, dailyCreditLimit: cfg.boostDailySpendLimit },
      now
    });
    if (!grantRes.ok) {
      return { granted: false, reason: `credit_grant_failed:${grantRes.code || grantRes.error}` };
    }
  }

  if (!db.personalBoosts!.some((b) => b.rewardCycleId === cycleId)) {
    db.personalBoosts!.unshift(boost);
  }
  for (const r of selected) {
    r.rewardCycleId = cycleId;
    r.updatedAt = now.toISOString();
  }
  saveDatabase(db);
  return { granted: true, boost };
}

export function getReferralRewardSummary(userId: string, now: Date = new Date()) {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const cfg = getCreditPricingConfig();
  const activeBoost = getActivePersonalBoost(userId, now);

  const all = db.qualifiedReferrals!.filter(
    (r) => r.referrerUserId === userId && r.walletScope !== 'workspace' && !r.workspaceId
  );
  const qualifiedUnconsumed = all.filter((r) => r.status === 'qualified' && !r.rewardCycleId);
  const qualifiedTotal = all.filter((r) => r.status === 'qualified').length;
  const pending = all.filter((r) => r.status === 'pending');
  const disqualified = all.filter((r) => r.status === 'disqualified');

  const pastReferralBoosts = db.personalBoosts!
    .filter((b) => b.userId === userId && b.source === 'referral_reward')
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
  let cooldownUntil: string | null = null;
  if (pastReferralBoosts.length > 0) {
    const cdMs = new Date(pastReferralBoosts[0].startedAt).getTime() + cfg.referralCooldownDays * 86400000;
    if (cdMs > now.getTime()) {
      cooldownUntil = new Date(cdMs).toISOString();
    }
  }

  // Non-PII pending reasons (NEVER exposes emails, IPs, tokens, or raw IDs!)
  const pendingReasons = pending.map((r, idx) => {
    const missing: string[] = [];
    if (!r.identityVerified) missing.push('needs_identity_verification');
    if (!r.onboardingCompleted) missing.push('needs_onboarding');
    if (!r.meaningfulActionCompleted) missing.push('needs_meaningful_action');
    return {
      slot: idx + 1,
      status: 'pending' as const,
      missing,
      joinedDate: r.createdAt.slice(0, 10)
    };
  });

  const disqualifiedReasons = disqualified.map((r, idx) => ({
    slot: idx + 1,
    status: 'disqualified' as const,
    reason: r.disqualificationReason || 'ineligible',
    joinedDate: r.createdAt.slice(0, 10)
  }));

  return {
    requiredCount: cfg.qualifiedReferralsRequired,
    qualifiedCount: Math.min(cfg.qualifiedReferralsRequired, qualifiedUnconsumed.length),
    qualifiedUnconsumedCount: qualifiedUnconsumed.length,
    qualifiedTotal,
    remainingToReward: Math.max(0, cfg.qualifiedReferralsRequired - qualifiedUnconsumed.length),
    rewardBoostDays: cfg.referralRewardBoostDays,
    rewardCredits: cfg.referralRewardCredits,
    boostDailyCreditLimit: cfg.boostDailySpendLimit,
    cooldownDays: cfg.referralCooldownDays,
    cooldownUntil,
    activeBoost: activeBoost
      ? {
          id: activeBoost.id,
          startedAt: activeBoost.startedAt,
          expiresAt: activeBoost.expiresAt,
          creditsGranted: activeBoost.creditsGranted,
          dailyCreditLimit: activeBoost.dailyCreditLimit,
          status: activeBoost.status
        }
      : null,
    grantsWorkspacePro: false as const,
    cardRequired: false as const,
    pendingCount: pending.length,
    disqualifiedCount: disqualified.length,
    pendingDetails: pendingReasons,
    disqualifiedDetails: disqualifiedReasons
  };
}

// ---------------------------------------------------------------------------
// 10. UNIFIED SNAPSHOT FOR UI & API
// ---------------------------------------------------------------------------
export function getPersonalEconomySnapshot(userId: string, now: Date = new Date()) {
  const db = getDatabase();
  ensureEconomyArrays(db);
  const user = db.users.find((u) => u.id === userId);
  const limits = getPersonalLimitsConfig();
  const creditPricing = getCreditPricingConfig();
  const usage = getPersonalUsageMetrics(userId, now);
  const wallet = getCreditWalletSummary(userId, now);
  const referrals = getReferralRewardSummary(userId, now);
  const files = db.personalStorageFiles!.filter((f) => f.userId === userId).slice(0, 50);

  const ent = hasPersonalAdvancedEntitlement(userId, now);

  return {
    isAdmin: user?.platformRole === 'platform_admin',
    entitlements: {
      personalAdvanced: ent
    },
    featureRegistry: Object.values(FEATURE_ACCESS_REGISTRY).map((feat) => ({
      ...feat,
      creditCost: feat.creditOperationKey ? getOperationCreditCost(feat.creditOperationKey).cost : 0,
      creditTier: feat.creditOperationKey ? getOperationCreditCost(feat.creditOperationKey).tier : null
    })),
    limits,
    creditPricing,
    operationCatalog: (Object.keys(DEFAULT_CREDIT_PRICING_CONFIG.operations) as PaidPersonalOperationKey[]).map((key) => {
      const tier = creditPricing.operations[key] || 'light';
      return {
        key,
        tier,
        cost: creditPricing.tiers[tier] ?? 0,
        accessRequirement: FEATURE_ACCESS_REGISTRY[key]?.accessRequirement || 'personal_advanced',
        entitlementAllowed: ent.active,
        ...PAID_OPERATION_METADATA[key]
      };
    }),
    usage,
    wallet,
    referrals,
    files,
    storageBackendConfigured: isPersonalStorageBackendConfigured(),
    scopes: {
      personal: 'personal_space_free_with_editable_limits',
      public: 'public_platform_free_with_rate_limits',
      community: 'independent_workspace_per_group_or_server',
      credits: 'separate_personal_wallet_never_pays_workspace_billing'
    }
  };
}
