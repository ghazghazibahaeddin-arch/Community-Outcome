// Community Outcome — Dual Wallets (Personal vs Workspace), One-Time Trials,
// Cumulative Recurring Referral Rewards (5 -> 100 Credits, 90d validity, no cooldown),
// Personal Share-Link Slots (5 free + 5 for 10 Credits / 30d),
// Workspace Pro Studio Trial (40 Credits / 7d) & Credit Operations,
// and Verified-Only Owner Promo Post Campaign (50 Workspace Promo Credits / 30d).

import crypto from 'crypto';
import { getDatabase, saveDatabase, isMembershipActive } from '@/lib/db/store';
import { isValidHttpUrl } from '@/lib/services/validation';
import type {
  CreditCategory,
  CreditPackOffer,
  CreditTransaction,
  PromoPostSubmission,
  QualifiedReferralRecord,
  ShareLinkSlotAddon,
  WalletScope,
  WorkspaceCreditOperationKey,
  WorkspaceProTrialRecord
} from '@/lib/types';

// ---------------------------------------------------------------------------
// 1. COMMERCIAL CONSTANTS (Explicitly separated from Whop subscriptions)
// ---------------------------------------------------------------------------
export const PERSONAL_TRIAL_CREDITS = 20;
export const PERSONAL_TRIAL_DAYS = 14;
export const WORKSPACE_TRIAL_CREDITS = 50;
export const WORKSPACE_TRIAL_DAYS = 14;

export const BASE_PERSONAL_SHARE_LINK_SLOTS = 5;
export const EXTRA_SHARE_LINK_SLOTS_PACK = 5;
export const EXTRA_SHARE_LINK_SLOTS_COST = 10;
export const EXTRA_SHARE_LINK_SLOTS_DAYS = 30;

export const RECURRING_REFERRAL_REQUIRED = 5;
export const RECURRING_REFERRAL_CREDITS = 100;
export const RECURRING_REFERRAL_VALIDITY_DAYS = 90;

export const PRO_STUDIO_TRIAL_COST = 40;
export const PRO_STUDIO_TRIAL_DAYS = 7;
export const PRO_STUDIO_TRIAL_LIMITS = {
  scheduledPostsLimit: 3,
  advancedReportsLimit: 2,
  automationRunsLimit: 5
} as const;

export const PROMO_POST_REWARD_CREDITS = 50;
export const PROMO_POST_VALIDITY_DAYS = 14;
export const PROMO_POST_COOLDOWN_DAYS = 30;

/** Proposed one-time credit packs — NOT live Whop subscription prices. */
export const CREDIT_PACK_CATALOG: CreditPackOffer[] = [
  {
    id: 'pack_250',
    credits: 250,
    proposedPriceUsd: 4.99,
    billingType: 'one_time',
    checkoutStatus: 'requires_whop_checkout_setup',
    allowedWalletScopes: ['personal', 'workspace']
  },
  {
    id: 'pack_600',
    credits: 600,
    proposedPriceUsd: 9.99,
    billingType: 'one_time',
    checkoutStatus: 'requires_whop_checkout_setup',
    allowedWalletScopes: ['personal', 'workspace']
  },
  {
    id: 'pack_1400',
    credits: 1400,
    proposedPriceUsd: 19.99,
    billingType: 'one_time',
    checkoutStatus: 'requires_whop_checkout_setup',
    allowedWalletScopes: ['personal', 'workspace']
  }
];

export const WORKSPACE_CREDIT_OPERATIONS: Record<
  WorkspaceCreditOperationKey,
  { cost: number; labelEn: string; labelAr: string; trialBucket?: 'scheduledPosts' | 'advancedReports' | 'automationRuns' }
> = {
  scheduled_announcement: {
    cost: 5,
    labelEn: 'Scheduled Announcement',
    labelAr: 'نشر إعلان مجدول واحد',
    trialBucket: 'scheduledPosts'
  },
  advanced_matching: {
    cost: 5,
    labelEn: 'Advanced Matching Run',
    labelAr: 'عملية مطابقة متقدمة'
  },
  contribution_verification_batch: {
    cost: 5,
    labelEn: 'Contribution Verification Batch',
    labelAr: 'دفعة مراجعة وتحقق مساهمات'
  },
  advanced_analytics_report: {
    cost: 10,
    labelEn: 'Advanced Analytics Report',
    labelAr: 'تقرير تحليلات متقدمة',
    trialBucket: 'advancedReports'
  },
  extra_automation_run: {
    cost: 5,
    labelEn: 'Extra Automation Run',
    labelAr: 'تشغيل أتمتة إضافية',
    trialBucket: 'automationRuns'
  },
  advanced_report_export: {
    cost: 10,
    labelEn: 'Advanced Report Export',
    labelAr: 'تصدير تقرير متقدم',
    trialBucket: 'advancedReports'
  }
};

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function ensureArrays(db: ReturnType<typeof getDatabase>) {
  if (!Array.isArray(db.creditTransactions)) db.creditTransactions = [];
  if (!Array.isArray(db.qualifiedReferrals)) db.qualifiedReferrals = [];
  if (!Array.isArray(db.workspaceProTrials)) db.workspaceProTrials = [];
  if (!Array.isArray(db.shareLinkSlotAddons)) db.shareLinkSlotAddons = [];
  if (!Array.isArray(db.promoPostSubmissions)) db.promoPostSubmissions = [];
}

function inferCategory(tx: CreditTransaction): CreditCategory {
  if (tx.creditCategory) return tx.creditCategory;
  if (tx.source === 'referral_reward' || tx.source === 'recurring_referral_reward') return 'referral';
  if (tx.source === 'personal_trial' || tx.source === 'workspace_trial') return 'trial';
  if (tx.source === 'purchased_pack') return 'purchased';
  return 'promotional';
}

function isTxInScope(tx: CreditTransaction, scope: WalletScope, ownerId: string): boolean {
  const txScope: WalletScope = tx.walletScope === 'workspace' ? 'workspace' : 'personal';
  if (txScope !== scope) return false;
  if (scope === 'workspace') return tx.workspaceId === ownerId;
  return tx.userId === ownerId && !tx.workspaceId;
}

/**
 * Strict billing/ownership check: ONLY the verified workspace owner or platform_admin.
 * Moderators and delegated community admins CANNOT claim trials, spend on Pro Studio Trial,
 * submit promo campaign claims, change plans, or manage workspace billing.
 */
export function isWorkspaceBillingOwner(userId: string, workspaceId: string): boolean {
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return false;
  if (user.platformRole === 'platform_admin') return true;
  const comm = db.communities.find((c) => c.id === workspaceId);
  if (!comm) return false;
  return comm.ownerId === userId;
}

export function isWorkspaceManager(userId: string, workspaceId: string): boolean {
  if (isWorkspaceBillingOwner(userId, workspaceId)) return true;
  const db = getDatabase();
  return db.memberships.some(
    (m) =>
      m.communityId === workspaceId &&
      m.userId === userId &&
      isMembershipActive(m) &&
      (m.role === 'community_owner' || m.role === 'admin' || m.role === 'moderator')
  );
}

// Per-wallet promise chain mutex to serialize concurrent async wallet operations in-process
const walletLocks = new Map<string, Promise<unknown>>();
export async function withWalletLock<T>(walletKey: string, fn: () => Promise<T> | T): Promise<T> {
  const prev = walletLocks.get(walletKey) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => next, () => next);
  walletLocks.set(walletKey, chained);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (walletLocks.get(walletKey) === chained) {
      walletLocks.delete(walletKey);
    }
  }
}

// ---------------------------------------------------------------------------
// 2. DUAL-WALLET BUCKET COMPUTATION (Purchased / Trial / Promotional / Referral)
// ---------------------------------------------------------------------------
export function computeScopedWalletSummary(
  scope: WalletScope,
  targetId: string,
  now: Date = new Date()
) {
  const db = getDatabase();
  ensureArrays(db);
  const nowMs = now.getTime();
  const scopedTxs = db.creditTransactions!.filter((t) => isTxInScope(t, scope, targetId));

  // FIFO category buckets for grants still valid and not expired
  const categoryGranted: Record<CreditCategory, number> = {
    purchased: 0,
    trial: 0,
    promotional: 0,
    referral: 0
  };
  let expiredCredits = 0;

  // Track active non-expired grants sorted oldest-expiry first
  const grants = scopedTxs
    .filter((t) => t.type === 'grant' && t.status === 'granted' && t.amount > 0)
    .sort((a, b) => {
      const aExp = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
      const bExp = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
      return aExp - bExp;
    });

  let totalSpent = 0;
  for (const tx of scopedTxs) {
    if ((tx.type === 'reserve' || tx.type === 'commit') && tx.status !== 'refunded' && tx.amount < 0) {
      totalSpent += Math.abs(tx.amount);
    }
  }

  let remainingDebit = totalSpent;
  for (const g of grants) {
    const expMs = g.expiresAt ? new Date(g.expiresAt).getTime() : null;
    const isExpired = expMs !== null && expMs <= nowMs;
    const usable = Math.max(0, g.amount - Math.min(g.amount, remainingDebit));
    remainingDebit = Math.max(0, remainingDebit - g.amount);
    if (isExpired) {
      expiredCredits += usable;
    } else {
      const cat = inferCategory(g);
      categoryGranted[cat] += usable;
    }
  }

  const totalBalance =
    categoryGranted.purchased +
    categoryGranted.trial +
    categoryGranted.promotional +
    categoryGranted.referral;

  return {
    walletScope: scope,
    walletOwnerId: targetId,
    totalBalance,
    buckets: categoryGranted,
    expiredCredits,
    totalSpent,
    transferable: false as const,
    cashOutAllowed: false as const,
    crossWalletSpendAllowed: false as const,
    transactions: scopedTxs
      .slice()
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
      .slice(0, 50)
  };
}

export function grantScopedCredits(input: {
  walletScope: WalletScope;
  userId: string;
  workspaceId?: string;
  amount: number;
  creditCategory: CreditCategory;
  source: string;
  relatedAction?: string;
  idempotencyKey: string;
  expiresAt?: string;
  meta?: Record<string, any>;
  now?: Date;
}):
  | { ok: true; transaction: CreditTransaction; duplicate: boolean }
  | { ok: false; status: number; code: string; error: string } {
  const db = getDatabase();
  ensureArrays(db);
  const amt = Math.floor(Number(input.amount));
  if (!Number.isFinite(amt) || amt <= 0) {
    return { ok: false, status: 400, code: 'invalid_amount', error: 'Amount must be a positive integer.' };
  }
  if (input.walletScope === 'workspace' && !input.workspaceId) {
    return { ok: false, status: 400, code: 'workspace_required', error: 'workspaceId is required for Workspace Wallet.' };
  }
  if (input.walletScope === 'personal' && input.workspaceId) {
    return { ok: false, status: 400, code: 'wallet_isolation_violation', error: 'Personal credits cannot be bound to a workspace.' };
  }
  const existing = db.creditTransactions!.find((t) => t.idempotencyKey === input.idempotencyKey);
  if (existing) {
    const sameBinding =
      existing.type === 'grant' &&
      existing.amount === amt &&
      (existing.walletScope || 'personal') === input.walletScope &&
      (existing.workspaceId || '') === (input.workspaceId || '') &&
      existing.userId === input.userId;
    if (!sameBinding) {
      return { ok: false, status: 409, code: 'idempotency_conflict', error: 'Idempotency key already bound to another wallet or amount.' };
    }
    return { ok: true, transaction: existing, duplicate: true };
  }

  const nowIso = (input.now || new Date()).toISOString();
  const tx: CreditTransaction = {
    id: makeId('ctx'),
    userId: input.userId,
    walletScope: input.walletScope,
    workspaceId: input.walletScope === 'workspace' ? input.workspaceId : undefined,
    creditCategory: input.creditCategory,
    amount: amt,
    type: 'grant',
    status: 'granted',
    source: input.source,
    relatedAction: input.relatedAction,
    idempotencyKey: input.idempotencyKey,
    expiresAt: input.expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
    meta: {
      ...(input.meta || {}),
      isPromo: input.creditCategory !== 'purchased'
    }
  };
  db.creditTransactions!.unshift(tx);
  saveDatabase(db);
  return { ok: true, transaction: tx, duplicate: false };
}

export function spendScopedCredits(input: {
  walletScope: WalletScope;
  userId: string;
  workspaceId?: string;
  cost: number;
  source: string;
  relatedAction: string;
  idempotencyKey: string;
  meta?: Record<string, any>;
  now?: Date;
}):
  | { ok: true; transaction: CreditTransaction; duplicate: boolean }
  | { ok: false; status: number; code: string; error: string } {
  const db = getDatabase();
  ensureArrays(db);
  const now = input.now || new Date();
  const cost = Math.floor(Number(input.cost));
  if (!Number.isFinite(cost) || cost <= 0) {
    return { ok: false, status: 400, code: 'invalid_amount', error: 'Cost must be a positive integer.' };
  }
  const targetId = input.walletScope === 'workspace' ? String(input.workspaceId || '') : input.userId;
  if (!targetId) {
    return { ok: false, status: 400, code: 'workspace_required', error: 'Target wallet ID is required.' };
  }
  const existing = db.creditTransactions!.find((t) => t.idempotencyKey === input.idempotencyKey);
  if (existing) {
    const sameBinding =
      (existing.walletScope || 'personal') === input.walletScope &&
      (existing.workspaceId || '') === (input.walletScope === 'workspace' ? targetId : '') &&
      Math.abs(existing.amount) === cost &&
      existing.relatedAction === input.relatedAction;
    if (!sameBinding) {
      return { ok: false, status: 409, code: 'idempotency_conflict', error: 'Idempotency key conflict across wallet or operation.' };
    }
    return { ok: true, transaction: existing, duplicate: true };
  }

  // Strictly compute balance from the target wallet scope ONLY — NEVER cross-draw from Personal/other Workspace!
  const wallet = computeScopedWalletSummary(input.walletScope, targetId, now);
  if (wallet.totalBalance < cost) {
    return {
      ok: false,
      status: 402,
      code: 'insufficient_credits',
      error: `Insufficient ${input.walletScope} credits: requires ${cost}, available ${wallet.totalBalance}.`
    };
  }

  // FIFO earliest-expiry-first source bucket attribution for audit ledger
  const nowMs = now.getTime();
  const scopedTxs = db.creditTransactions!.filter((t) => isTxInScope(t, input.walletScope, targetId));
  const grants = scopedTxs
    .filter((t) => t.type === 'grant' && t.status === 'granted' && t.amount > 0)
    .sort((a, b) => {
      const aExp = a.expiresAt ? new Date(a.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
      const bExp = b.expiresAt ? new Date(b.expiresAt).getTime() : Number.MAX_SAFE_INTEGER;
      return aExp - bExp;
    });
  let priorSpent = 0;
  for (const t of scopedTxs) {
    if ((t.type === 'reserve' || t.type === 'commit') && t.status !== 'refunded' && t.amount < 0) {
      priorSpent += Math.abs(t.amount);
    }
  }
  const consumedFrom: Record<CreditCategory, number> = { purchased: 0, trial: 0, promotional: 0, referral: 0 };
  let need = cost;
  for (const g of grants) {
    if (need <= 0) break;
    const expMs = g.expiresAt ? new Date(g.expiresAt).getTime() : null;
    const usable = Math.max(0, g.amount - Math.min(g.amount, priorSpent));
    priorSpent = Math.max(0, priorSpent - g.amount);
    if (expMs !== null && expMs <= nowMs) continue;
    const take = Math.min(usable, need);
    if (take > 0) {
      consumedFrom[inferCategory(g)] += take;
      need -= take;
    }
  }

  const nowIso = now.toISOString();
  const tx: CreditTransaction = {
    id: makeId('ctx'),
    userId: input.userId,
    walletScope: input.walletScope,
    workspaceId: input.walletScope === 'workspace' ? targetId : undefined,
    amount: -cost,
    type: 'commit',
    status: 'committed',
    source: input.source,
    relatedAction: input.relatedAction,
    idempotencyKey: input.idempotencyKey,
    createdAt: nowIso,
    updatedAt: nowIso,
    meta: { ...(input.meta || {}), consumedFrom, consumptionPolicy: 'earliest_expiry_first' }
  };
  db.creditTransactions!.unshift(tx);
  saveDatabase(db);
  return { ok: true, transaction: tx, duplicate: false };
}

// ---------------------------------------------------------------------------
// 3. ONE-TIME FIRST TRIALS (20 Personal / 50 Workspace, 14 days, never repeats)
// ---------------------------------------------------------------------------
export function claimPersonalTrialCredits(userId: string, now: Date = new Date()) {
  const db = getDatabase();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return { ok: false as const, status: 404, code: 'user_not_found', error: 'User not found.' };
  const expiresAt = new Date(now.getTime() + PERSONAL_TRIAL_DAYS * 86_400_000).toISOString();
  const res = grantScopedCredits({
    walletScope: 'personal',
    userId,
    amount: PERSONAL_TRIAL_CREDITS,
    creditCategory: 'trial',
    source: 'personal_trial',
    relatedAction: 'One-time 14-day Personal Trial (20 Credits)',
    idempotencyKey: `personal_trial:${userId}`,
    expiresAt,
    now
  });
  if (!res.ok) return res;
  if (res.duplicate) {
    return {
      ok: false as const,
      status: 409,
      code: 'trial_already_claimed',
      error: 'Personal trial credits were already claimed once for this account.'
    };
  }
  return {
    ok: true as const,
    transaction: res.transaction,
    creditsGranted: PERSONAL_TRIAL_CREDITS,
    expiresAt,
    wallet: computeScopedWalletSummary('personal', userId, now)
  };
}

export function claimWorkspaceTrialCredits(userId: string, workspaceId: string, now: Date = new Date()) {
  const db = getDatabase();
  const comm = db.communities.find((c) => c.id === workspaceId);
  if (!comm) return { ok: false as const, status: 404, code: 'workspace_not_found', error: 'Workspace not found.' };
  if (!isWorkspaceBillingOwner(userId, workspaceId)) {
    return {
      ok: false as const,
      status: 403,
      code: 'forbidden',
      error: 'Only the verified workspace owner can claim the one-time Workspace Trial.'
    };
  }
  // Tied strictly to immutable workspaceId so disconnecting/reinstalling the bot NEVER resets the trial!
  const expiresAt = new Date(now.getTime() + WORKSPACE_TRIAL_DAYS * 86_400_000).toISOString();
  const res = grantScopedCredits({
    walletScope: 'workspace',
    userId,
    workspaceId,
    amount: WORKSPACE_TRIAL_CREDITS,
    creditCategory: 'trial',
    source: 'workspace_trial',
    relatedAction: 'One-time 14-day Workspace Trial (50 Credits)',
    idempotencyKey: `workspace_trial:${workspaceId}`,
    expiresAt,
    now
  });
  if (!res.ok) return res;
  if (res.duplicate) {
    return {
      ok: false as const,
      status: 409,
      code: 'trial_already_claimed',
      error: 'This workspace has already claimed its one-time 50 Trial Credits.'
    };
  }
  return {
    ok: true as const,
    transaction: res.transaction,
    creditsGranted: WORKSPACE_TRIAL_CREDITS,
    expiresAt,
    wallet: computeScopedWalletSummary('workspace', workspaceId, now)
  };
}

// ---------------------------------------------------------------------------
// 4. PERSONAL SHARE-LINK SLOTS (5 Free + 5 Extra for 10 Credits / 30 days)
// ---------------------------------------------------------------------------
export function getPersonalShareLinkSlotSummary(userId: string, now: Date = new Date()) {
  const db = getDatabase();
  ensureArrays(db);
  const nowMs = now.getTime();
  const activeAddons = db.shareLinkSlotAddons!.filter(
    (a) => a.userId === userId && new Date(a.expiresAt).getTime() > nowMs
  );
  const extraSlots = activeAddons.reduce((sum, a) => sum + a.extraSlots, 0);
  const totalSlots = BASE_PERSONAL_SHARE_LINK_SLOTS + extraSlots;

  // Count active shareable personal links (views remain free & unlimited!)
  const user = db.users.find((u) => u.id === userId);
  const publicPassportActive = user?.privacy?.allowDiscovery !== false ? 1 : 0;
  const weeklyStoryActive = user?.privacy?.showRecap === true ? 1 : 0;
  const activePublicProjects = (db.openProjects || []).filter(
    (p) => p.ownerId === userId && p.scope === 'public' && p.status !== 'archived' && p.status !== 'draft'
  ).length;
  const activePublicRooms = (db.openRooms || []).filter(
    (r) => r.ownerId === userId && r.scope !== 'personal' && r.status === 'open'
  ).length;
  const activePublicPortfolio = (db.portfolioItems || []).filter(
    (p) => p.userId === userId && p.isPublic
  ).length;

  const usedSlots =
    publicPassportActive + weeklyStoryActive + activePublicProjects + activePublicRooms + activePublicPortfolio;

  return {
    baseSlots: BASE_PERSONAL_SHARE_LINK_SLOTS,
    extraSlots,
    totalSlots,
    usedSlots,
    remainingSlots: Math.max(0, totalSlots - usedSlots),
    viewsUnlimitedFree: true as const,
    addonPackSlots: EXTRA_SHARE_LINK_SLOTS_PACK,
    addonPackCostCredits: EXTRA_SHARE_LINK_SLOTS_COST,
    addonPackDays: EXTRA_SHARE_LINK_SLOTS_DAYS,
    breakdown: {
      publicPassport: publicPassportActive,
      weeklyStory: weeklyStoryActive,
      publicProjects: activePublicProjects,
      openRooms: activePublicRooms,
      publicPortfolio: activePublicPortfolio
    },
    activeAddons
  };
}

export function purchaseExtraShareLinkSlots(
  userId: string,
  opts: { idempotencyKey?: string; now?: Date } = {}
) {
  const db = getDatabase();
  ensureArrays(db);
  const now = opts.now || new Date();
  const idempotencyKey = opts.idempotencyKey?.trim() || `share_slots:${userId}:${now.getTime()}`;

  const existingAddon = db.shareLinkSlotAddons!.find((a) => a.idempotencyKey === idempotencyKey);
  if (existingAddon) {
    return {
      ok: true as const,
      duplicate: true,
      addon: existingAddon,
      slots: getPersonalShareLinkSlotSummary(userId, now),
      wallet: computeScopedWalletSummary('personal', userId, now)
    };
  }

  const spend = spendScopedCredits({
    walletScope: 'personal',
    userId,
    cost: EXTRA_SHARE_LINK_SLOTS_COST,
    source: 'share_link_slots_addon',
    relatedAction: `+${EXTRA_SHARE_LINK_SLOTS_PACK} Personal Share-Link Slots (${EXTRA_SHARE_LINK_SLOTS_DAYS}d)`,
    idempotencyKey,
    now
  });
  if (!spend.ok) return spend;

  const addon: ShareLinkSlotAddon = {
    id: makeId('slslot'),
    userId,
    extraSlots: EXTRA_SHARE_LINK_SLOTS_PACK,
    costCredits: EXTRA_SHARE_LINK_SLOTS_COST,
    startedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + EXTRA_SHARE_LINK_SLOTS_DAYS * 86_400_000).toISOString(),
    idempotencyKey
  };
  db.shareLinkSlotAddons!.unshift(addon);
  saveDatabase(db);

  return {
    ok: true as const,
    duplicate: false,
    addon,
    slots: getPersonalShareLinkSlotSummary(userId, now),
    wallet: computeScopedWalletSummary('personal', userId, now)
  };
}

// ---------------------------------------------------------------------------
// 5. CUMULATIVE RECURRING REFERRAL REWARDS (5 -> 100 Credits, 90d, NO cooldown)
// ---------------------------------------------------------------------------
export function recordScopedQualifiedReferral(input: {
  referrerUserId: string;
  referredUserId: string;
  walletScope: WalletScope;
  workspaceId?: string;
  meaningfulActionType?: string;
  now?: Date;
}):
  | {
      ok: true;
      record: QualifiedReferralRecord;
      cyclesGranted: number;
      creditsGranted: number;
      remainingCarryover: number;
    }
  | { ok: false; status: number; code: string; error: string } {
  const db = getDatabase();
  ensureArrays(db);
  const now = input.now || new Date();

  if (input.referrerUserId === input.referredUserId) {
    return { ok: false, status: 400, code: 'self_referral', error: 'Self-referral is not allowed.' };
  }
  // Prevent counting the same referred user twice across Personal & Workspace wallets!
  const existing = db.qualifiedReferrals!.find((r) => r.referredUserId === input.referredUserId);
  if (existing) {
    return {
      ok: false,
      status: 409,
      code: 'referral_already_attributed',
      error: 'This referred user is already attributed and cannot be credited twice.'
    };
  }
  if (input.walletScope === 'workspace') {
    if (!input.workspaceId) {
      return { ok: false, status: 400, code: 'workspace_required', error: 'workspaceId is required for workspace referrals.' };
    }
    const isMember = db.memberships.some(
      (m) => m.communityId === input.workspaceId && m.userId === input.referredUserId && isMembershipActive(m)
    );
    if (!isMember) {
      return {
        ok: false,
        status: 400,
        code: 'workspace_membership_required',
        error: 'Referred user must be a verified active member of the target workspace before counting toward its reward.'
      };
    }
  }

  const nowIso = now.toISOString();
  const record: QualifiedReferralRecord = {
    id: makeId('qref'),
    referrerUserId: input.referrerUserId,
    referredUserId: input.referredUserId,
    walletScope: input.walletScope,
    workspaceId: input.walletScope === 'workspace' ? input.workspaceId : undefined,
    workspaceMembershipVerified: input.walletScope === 'workspace' ? true : undefined,
    identityVerified: true,
    onboardingCompleted: true,
    meaningfulActionCompleted: Boolean(input.meaningfulActionType),
    meaningfulActionType: input.meaningfulActionType,
    duplicateFlag: false,
    selfReferralFlag: false,
    status: input.meaningfulActionType ? 'qualified' : 'pending',
    createdAt: nowIso,
    qualifiedAt: input.meaningfulActionType ? nowIso : undefined,
    updatedAt: nowIso
  };
  db.qualifiedReferrals!.unshift(record);
  saveDatabase(db);

  const settle = tryGrantRecurringReferralCredits(input.referrerUserId, {
    walletScope: input.walletScope,
    workspaceId: input.workspaceId,
    now
  });
  return {
    ok: true,
    record,
    cyclesGranted: settle.cyclesGranted,
    creditsGranted: settle.creditsGranted,
    remainingCarryover: settle.remainingCarryover
  };
}

/**
 * Cumulative recurring referral engine:
 * - Every 5 qualified referrals grants 100 referral Credits (90-day validity).
 * - NO global cooldown blocking subsequent cycles of 5.
 * - Overflow referrals (e.g. 12 total -> 2 cycles = 200 Credits, 2 kept) carry over automatically.
 * - Personal referrals reward Personal Wallet ONLY; Workspace referrals reward that Workspace Wallet ONLY.
 */
export function tryGrantRecurringReferralCredits(
  referrerUserId: string,
  opts: { walletScope: WalletScope; workspaceId?: string; now?: Date }
) {
  const db = getDatabase();
  ensureArrays(db);
  const now = opts.now || new Date();
  const targetId = opts.walletScope === 'workspace' ? String(opts.workspaceId || '') : referrerUserId;

  const eligible = db
    .qualifiedReferrals!.filter((r) => {
      if (r.referrerUserId !== referrerUserId) return false;
      if (r.status !== 'qualified' || r.rewardCycleId) return false;
      const rScope: WalletScope = r.walletScope === 'workspace' ? 'workspace' : 'personal';
      if (rScope !== opts.walletScope) return false;
      if (opts.walletScope === 'workspace') {
        return r.workspaceId === opts.workspaceId && r.workspaceMembershipVerified === true;
      }
      return !r.workspaceId;
    })
    .sort((a, b) => (a.qualifiedAt || a.createdAt).localeCompare(b.qualifiedAt || b.createdAt));

  let cyclesGranted = 0;
  let creditsGranted = 0;
  let idx = 0;

  while (eligible.length - idx >= RECURRING_REFERRAL_REQUIRED) {
    const batch = eligible.slice(idx, idx + RECURRING_REFERRAL_REQUIRED);
    idx += RECURRING_REFERRAL_REQUIRED;
    // Deterministic cycle key based on sorted referral IDs -> replay-safe & idempotent
    const batchHash = crypto
      .createHash('sha256')
      .update(batch.map((b) => b.id).sort().join('|'))
      .digest('hex')
      .slice(0, 12);
    const cycleId = `reccycle_${opts.walletScope}_${targetId}_${batchHash}`;
    const expiresAt = new Date(now.getTime() + RECURRING_REFERRAL_VALIDITY_DAYS * 86_400_000).toISOString();

    const grant = grantScopedCredits({
      walletScope: opts.walletScope,
      userId: referrerUserId,
      workspaceId: opts.walletScope === 'workspace' ? opts.workspaceId : undefined,
      amount: RECURRING_REFERRAL_CREDITS,
      creditCategory: 'referral',
      source: 'recurring_referral_reward',
      relatedAction: `Recurring Referral Reward (${RECURRING_REFERRAL_REQUIRED} qualified -> ${RECURRING_REFERRAL_CREDITS} Credits / ${RECURRING_REFERRAL_VALIDITY_DAYS}d)`,
      idempotencyKey: `recurring_ref:${cycleId}`,
      expiresAt,
      meta: { cycleId, batchIds: batch.map((b) => b.id) },
      now
    });
    if (!grant.ok) break;
    for (const r of batch) {
      r.rewardCycleId = cycleId;
      r.updatedAt = now.toISOString();
    }
    cyclesGranted += 1;
    creditsGranted += RECURRING_REFERRAL_CREDITS;
  }

  if (cyclesGranted > 0) saveDatabase(db);
  return {
    cyclesGranted,
    creditsGranted,
    remainingCarryover: eligible.length - idx
  };
}

// ---------------------------------------------------------------------------
// 6. WORKSPACE PRO STUDIO TRIAL (40 Credits / 7 Days) & CREDIT OPERATIONS
// ---------------------------------------------------------------------------
export function getActiveWorkspaceProTrial(
  workspaceId: string,
  now: Date = new Date()
): WorkspaceProTrialRecord | null {
  const db = getDatabase();
  ensureArrays(db);
  const nowMs = now.getTime();
  let changed = false;
  let active: WorkspaceProTrialRecord | null = null;
  for (const t of db.workspaceProTrials!) {
    if (t.workspaceId !== workspaceId) continue;
    if (t.status === 'active' && new Date(t.expiresAt).getTime() <= nowMs) {
      t.status = 'expired';
      changed = true;
    } else if (t.status === 'active' && !active) {
      active = t;
    }
  }
  if (changed) saveDatabase(db);
  return active;
}

export function activateWorkspaceProStudioTrial(
  userId: string,
  workspaceId: string,
  opts: { idempotencyKey?: string; now?: Date } = {}
) {
  const db = getDatabase();
  ensureArrays(db);
  const now = opts.now || new Date();
  if (!isWorkspaceBillingOwner(userId, workspaceId)) {
    return { ok: false as const, status: 403, code: 'forbidden', error: 'Verified workspace owner access required for Pro Studio Trial.' };
  }
  const existingActive = getActiveWorkspaceProTrial(workspaceId, now);
  if (existingActive) {
    return {
      ok: false as const,
      status: 409,
      code: 'trial_already_active',
      error: 'A Pro Studio Trial is already active for this workspace.'
    };
  }
  const idempotencyKey = opts.idempotencyKey?.trim() || `pro_studio_trial:${workspaceId}:${now.getTime()}`;
  const spend = spendScopedCredits({
    walletScope: 'workspace',
    userId,
    workspaceId,
    cost: PRO_STUDIO_TRIAL_COST,
    source: 'pro_studio_trial',
    relatedAction: `Pro Studio Trial (${PRO_STUDIO_TRIAL_DAYS}d: 3 scheduled posts, 2 reports, 5 automations)`,
    idempotencyKey,
    now
  });
  if (!spend.ok) return spend;

  const trial: WorkspaceProTrialRecord = {
    id: makeId('wstrial'),
    workspaceId,
    activatedByUserId: userId,
    costCredits: PRO_STUDIO_TRIAL_COST,
    startedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + PRO_STUDIO_TRIAL_DAYS * 86_400_000).toISOString(),
    scheduledPostsLimit: PRO_STUDIO_TRIAL_LIMITS.scheduledPostsLimit,
    scheduledPostsUsed: 0,
    advancedReportsLimit: PRO_STUDIO_TRIAL_LIMITS.advancedReportsLimit,
    advancedReportsUsed: 0,
    automationRunsLimit: PRO_STUDIO_TRIAL_LIMITS.automationRunsLimit,
    automationRunsUsed: 0,
    status: 'active'
  };
  db.workspaceProTrials!.unshift(trial);
  saveDatabase(db);
  return {
    ok: true as const,
    trial,
    wallet: computeScopedWalletSummary('workspace', workspaceId, now)
  };
}

export function runWorkspaceCreditOperation(
  userId: string,
  workspaceId: string,
  operation: WorkspaceCreditOperationKey,
  opts: { idempotencyKey?: string; now?: Date } = {}
) {
  const db = getDatabase();
  ensureArrays(db);
  const now = opts.now || new Date();
  if (!isWorkspaceManager(userId, workspaceId)) {
    return { ok: false as const, status: 403, code: 'forbidden', error: 'Owner or admin access required.' };
  }
  const spec = WORKSPACE_CREDIT_OPERATIONS[operation];
  if (!spec) {
    return { ok: false as const, status: 400, code: 'unknown_operation', error: 'Unknown workspace credit operation.' };
  }

  // First consume from active Pro Studio Trial allowance if available!
  const activeTrial = getActiveWorkspaceProTrial(workspaceId, now);
  if (activeTrial && spec.trialBucket) {
    const usedKey = `${spec.trialBucket}Used` as 'scheduledPostsUsed' | 'advancedReportsUsed' | 'automationRunsUsed';
    const limitKey = `${spec.trialBucket}Limit` as 'scheduledPostsLimit' | 'advancedReportsLimit' | 'automationRunsLimit';
    if (activeTrial[usedKey] < activeTrial[limitKey]) {
      activeTrial[usedKey] += 1;
      saveDatabase(db);
      return {
        ok: true as const,
        operation,
        paidWith: 'pro_studio_trial' as const,
        cost: 0,
        trial: activeTrial,
        wallet: computeScopedWalletSummary('workspace', workspaceId, now)
      };
    }
  }

  const idempotencyKey = opts.idempotencyKey?.trim() || `wsop:${workspaceId}:${operation}:${now.getTime()}`;
  const spend = spendScopedCredits({
    walletScope: 'workspace',
    userId,
    workspaceId,
    cost: spec.cost,
    source: `workspace_op:${operation}`,
    relatedAction: `${spec.labelEn} (${spec.cost} Credits)`,
    idempotencyKey,
    now
  });
  if (!spend.ok) return spend;
  return {
    ok: true as const,
    operation,
    paidWith: 'workspace_wallet' as const,
    cost: spec.cost,
    duplicate: spend.duplicate,
    transaction: spend.transaction,
    wallet: computeScopedWalletSummary('workspace', workspaceId, now)
  };
}

// ---------------------------------------------------------------------------
// 7. OWNER PROMO POST CAMPAIGN (50 Workspace Credits, VERIFIED ONLY, 1 / 30d)
// ---------------------------------------------------------------------------
export function submitPromoPostClaim(
  userId: string,
  workspaceId: string,
  input: { postUrl: string; platform: PromoPostSubmission['platform']; campaignCode?: string; now?: Date }
) {
  const db = getDatabase();
  ensureArrays(db);
  const now = input.now || new Date();
  if (!isWorkspaceBillingOwner(userId, workspaceId)) {
    return { ok: false as const, status: 403, code: 'forbidden', error: 'Verified workspace owner access required to submit promo post claims.' };
  }
  const cleanUrl = String(input.postUrl || '').trim();
  if (!isValidHttpUrl(cleanUrl)) {
    return { ok: false as const, status: 400, code: 'invalid_url', error: 'A valid public HTTP/HTTPS post URL is required.' };
  }
  const normalizedUrl = cleanUrl.toLowerCase();
  if (db.promoPostSubmissions!.some((s) => s.postUrl.toLowerCase() === normalizedUrl && s.status !== 'rejected')) {
    return { ok: false as const, status: 409, code: 'duplicate_post_url', error: 'This promotional post URL was already submitted.' };
  }
  const cutoffMs = now.getTime() - PROMO_POST_COOLDOWN_DAYS * 86_400_000;
  const recentReward = db.promoPostSubmissions!.find(
    (s) => s.workspaceId === workspaceId && s.status === 'verified' && s.reviewedAt && new Date(s.reviewedAt).getTime() > cutoffMs
  );
  if (recentReward) {
    return {
      ok: false as const,
      status: 429,
      code: 'campaign_cooldown',
      error: `This workspace already received a promo post reward within the last ${PROMO_POST_COOLDOWN_DAYS} days.`
    };
  }

  const submission: PromoPostSubmission = {
    id: makeId('promo'),
    workspaceId,
    submittedByUserId: userId,
    platform: input.platform,
    postUrl: cleanUrl,
    campaignCode: (input.campaignCode || `COS-${workspaceId.slice(-6).toUpperCase()}`).slice(0, 40),
    status: 'pending_verification', // ZERO credits granted on submit!
    rewardCredits: 0,
    submittedAt: now.toISOString()
  };
  db.promoPostSubmissions!.unshift(submission);
  saveDatabase(db);
  return { ok: true as const, submission };
}

export function verifyPromoPostClaim(
  adminUserId: string,
  submissionId: string,
  input: { decision: 'approve' | 'reject'; reviewNote?: string; now?: Date }
) {
  const db = getDatabase();
  ensureArrays(db);
  const now = input.now || new Date();
  const admin = db.users.find((u) => u.id === adminUserId);
  if (!admin || admin.platformRole !== 'platform_admin') {
    return { ok: false as const, status: 403, code: 'admin_required', error: 'Platform administrator verification is required.' };
  }
  const submission = db.promoPostSubmissions!.find((s) => s.id === submissionId);
  if (!submission) {
    return { ok: false as const, status: 404, code: 'submission_not_found', error: 'Promo post submission not found.' };
  }
  if (submission.status !== 'pending_verification') {
    return { ok: false as const, status: 409, code: 'already_reviewed', error: 'This promo post submission was already reviewed.' };
  }

  submission.reviewedByUserId = adminUserId;
  submission.reviewedAt = now.toISOString();
  submission.reviewNote = input.reviewNote?.trim().slice(0, 300);

  if (input.decision === 'reject') {
    submission.status = 'rejected';
    saveDatabase(db);
    return { ok: true as const, submission };
  }

  // Enforce 1 verified reward per workspace per 30 days
  const cutoffMs = now.getTime() - PROMO_POST_COOLDOWN_DAYS * 86_400_000;
  const recentVerified = db.promoPostSubmissions!.find(
    (s) =>
      s.id !== submission.id &&
      s.workspaceId === submission.workspaceId &&
      s.status === 'verified' &&
      s.reviewedAt &&
      new Date(s.reviewedAt).getTime() > cutoffMs
  );
  if (recentVerified) {
    return {
      ok: false as const,
      status: 429,
      code: 'campaign_cooldown',
      error: `Workspace already received a promo reward within the last ${PROMO_POST_COOLDOWN_DAYS} days.`
    };
  }

  const expiresAt = new Date(now.getTime() + PROMO_POST_VALIDITY_DAYS * 86_400_000).toISOString();
  const grant = grantScopedCredits({
    walletScope: 'workspace',
    userId: submission.submittedByUserId,
    workspaceId: submission.workspaceId,
    amount: PROMO_POST_REWARD_CREDITS,
    creditCategory: 'promotional',
    source: 'owner_promo_post_campaign',
    relatedAction: `Verified Promo Post (${submission.campaignCode} -> ${PROMO_POST_REWARD_CREDITS} Credits / ${PROMO_POST_VALIDITY_DAYS}d)`,
    idempotencyKey: `promo_post_reward:${submission.id}`,
    expiresAt,
    meta: { submissionId: submission.id, postUrl: submission.postUrl, campaignCode: submission.campaignCode },
    now
  });
  if (!grant.ok) return grant;

  submission.status = 'verified';
  submission.rewardCredits = PROMO_POST_REWARD_CREDITS;
  submission.creditTransactionId = grant.transaction.id;
  saveDatabase(db);
  return {
    ok: true as const,
    submission,
    creditsGranted: PROMO_POST_REWARD_CREDITS,
    wallet: computeScopedWalletSummary('workspace', submission.workspaceId, now)
  };
}

// ---------------------------------------------------------------------------
// 8. RECURRING REFERRAL SUMMARY & WORKSPACE ECONOMY SNAPSHOT FOR UI
// ---------------------------------------------------------------------------
export function getScopedRecurringReferralSummary(
  scope: WalletScope,
  targetId: string,
  now: Date = new Date()
) {
  const db = getDatabase();
  ensureArrays(db);
  const matching = db.qualifiedReferrals!.filter((r) => {
    const rScope: WalletScope = r.walletScope === 'workspace' ? 'workspace' : 'personal';
    if (rScope !== scope) return false;
    if (scope === 'workspace') return r.workspaceId === targetId;
    return r.referrerUserId === targetId && !r.workspaceId;
  });
  const qualified = matching.filter((r) => r.status === 'qualified');
  const pending = matching.filter((r) => r.status === 'pending');
  const carryoverCount = qualified.filter((r) => !r.rewardCycleId).length;
  const distinctCycles = new Set(qualified.map((r) => r.rewardCycleId).filter(Boolean)).size;
  const wallet = computeScopedWalletSummary(scope, targetId, now);
  return {
    walletScope: scope,
    walletOwnerId: targetId,
    requiredPerCycle: RECURRING_REFERRAL_REQUIRED,
    rewardCreditsPerCycle: RECURRING_REFERRAL_CREDITS,
    validityDays: RECURRING_REFERRAL_VALIDITY_DAYS,
    qualifiedTotal: qualified.length,
    pendingCount: pending.length,
    cyclesCompleted: distinctCycles,
    creditsEarnedTotal: distinctCycles * RECURRING_REFERRAL_CREDITS,
    carryoverCount,
    remainingToNextReward: Math.max(0, RECURRING_REFERRAL_REQUIRED - (carryoverCount % RECURRING_REFERRAL_REQUIRED)),
    activeReferralBalance: wallet.buckets.referral,
    noCooldownBlockingCycles: true as const
  };
}

export function getWhopCreditPackReadiness(env: Record<string, any> = {}) {
  const pack250PlanId = String(env.WHOP_CREDIT_PACK_250_PLAN_ID || process.env?.WHOP_CREDIT_PACK_250_PLAN_ID || '').trim();
  const pack600PlanId = String(env.WHOP_CREDIT_PACK_600_PLAN_ID || process.env?.WHOP_CREDIT_PACK_600_PLAN_ID || '').trim();
  const pack1400PlanId = String(env.WHOP_CREDIT_PACK_1400_PLAN_ID || process.env?.WHOP_CREDIT_PACK_1400_PLAN_ID || '').trim();
  return {
    pack_250: { configured: Boolean(pack250PlanId), envVar: 'WHOP_CREDIT_PACK_250_PLAN_ID' },
    pack_600: { configured: Boolean(pack600PlanId), envVar: 'WHOP_CREDIT_PACK_600_PLAN_ID' },
    pack_1400: { configured: Boolean(pack1400PlanId), envVar: 'WHOP_CREDIT_PACK_1400_PLAN_ID' },
    anyConfigured: Boolean(pack250PlanId || pack600PlanId || pack1400PlanId)
  };
}

export function getWorkspaceEconomySnapshot(
  userId: string,
  workspaceId: string,
  now: Date = new Date(),
  env: Record<string, any> = {}
) {
  const db = getDatabase();
  ensureArrays(db);
  const comm = db.communities.find((c) => c.id === workspaceId);
  const isBillingOwner = isWorkspaceBillingOwner(userId, workspaceId);
  const wallet = computeScopedWalletSummary('workspace', workspaceId, now);
  const trialClaimed = db.creditTransactions!.some(
    (t) => t.idempotencyKey === `workspace_trial:${workspaceId}`
  );
  const proTrial = getActiveWorkspaceProTrial(workspaceId, now);
  const promoSubmissions = db.promoPostSubmissions!
    .filter((s) => s.workspaceId === workspaceId)
    .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));
  const referrals = getScopedRecurringReferralSummary('workspace', workspaceId, now);

  return {
    workspaceId,
    workspaceName: comm?.name || workspaceId,
    platform:
      comm?.discordConfig?.connected && comm?.telegramConfig?.connected
        ? 'discord+telegram'
        : comm?.discordConfig?.connected
          ? 'discord'
          : comm?.telegramConfig?.connected
            ? 'telegram'
            : 'community',
    isBillingOwner,
    wallet,
    trialClaimed,
    trialOfferCredits: WORKSPACE_TRIAL_CREDITS,
    trialOfferDays: WORKSPACE_TRIAL_DAYS,
    proTrial,
    proStudioTrialCostCredits: PRO_STUDIO_TRIAL_COST,
    proStudioTrialDays: PRO_STUDIO_TRIAL_DAYS,
    proStudioTrialLimits: PRO_STUDIO_TRIAL_LIMITS,
    promoCampaign: {
      rewardCredits: PROMO_POST_REWARD_CREDITS,
      validityDays: PROMO_POST_VALIDITY_DAYS,
      cooldownDays: PROMO_POST_COOLDOWN_DAYS,
      campaignCode: `COS-${workspaceId.slice(-6).toUpperCase()}`,
      submissions: promoSubmissions
    },
    referrals,
    creditOperations: WORKSPACE_CREDIT_OPERATIONS,
    creditPackCatalog: CREDIT_PACK_CATALOG,
    whopCreditPackReadiness: getWhopCreditPackReadiness(env)
  };
}

