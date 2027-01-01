'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { Language } from '@/lib/types';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Gift,
  HardDrive,
  Lock,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Zap
} from 'lucide-react';

interface PersonalEconomyPanelProps {
  lang: Language;
  currentUserId: string;
}

interface QuotaRow {
  used: number;
  limit: number;
  remaining: number;
  period: 'active' | 'monthly' | 'weekly' | 'bytes';
  resetAt: string | null;
}

interface CreditBatchRow {
  id: string;
  source: string;
  bucket: 'promotional' | 'earned';
  grantedAmount: number;
  remainingAmount: number;
  expiresAt: string | null;
  status: 'active' | 'expired';
}

interface FeatureRegistryRow {
  key: string;
  scope: 'personal' | 'public' | 'community';
  accessRequirement: 'free' | 'public_free' | 'personal_advanced' | 'workspace_starter' | 'workspace_pro';
  usageLimitKey: string | null;
  creditOperationKey: string | null;
  creditCost: number;
  creditTier: 'light' | 'medium' | 'heavy' | null;
  permission: string;
  owner: string;
  labelEn: string;
  labelAr: string;
}

interface OperationPreview {
  operation: string;
  tier: 'light' | 'medium' | 'heavy' | null;
  cost: number;
  currentBalance: number;
  balanceAfterExecution: number;
  promoBalance: number;
  earnedBalance: number;
  promoSpentToday: number;
  promoDailyLimit: number;
  entitlementAllowed: boolean;
  entitlementSource: string | null;
  entitlementExpiresAt: string | null;
  sufficientCredits: boolean;
  withinDailyPromoLimit: boolean;
  canExecute: boolean;
  reasonCode: string | null;
  reason: string | null;
}

interface EconomyData {
  isAdmin: boolean;
  entitlements?: {
    personalAdvanced: {
      active: boolean;
      source: 'personal_boost' | 'platform_admin' | null;
      expiresAt: string | null;
    };
  };
  featureRegistry?: FeatureRegistryRow[];
  limits: Record<string, any>;
  creditPricing: {
    tiers: Record<'light' | 'medium' | 'heavy', number>;
    operations: Record<string, 'light' | 'medium' | 'heavy'>;
    boostDailySpendLimit: number;
    referralRewardCredits: number;
    referralRewardBoostDays: number;
    referralCooldownDays: number;
    qualifiedReferralsRequired: number;
  };
  operationCatalog: Array<{
    key: string;
    tier: 'light' | 'medium' | 'heavy';
    cost: number;
    accessRequirement?: string;
    entitlementAllowed?: boolean;
    labelEn: string;
    labelAr: string;
    descEn: string;
    descAr: string;
  }>;
  usage: {
    activeOpenProjects: QuotaRow;
    newOpenRoomsMonthly: QuotaRow;
    activeOpenRooms: QuotaRow;
    challengesCreatedMonthly: QuotaRow;
    challengeParticipationsMonthly: QuotaRow;
    activeExchangeOffers: QuotaRow;
    activeExchangeNeeds: QuotaRow;
    newExchangeProposalsMonthly: QuotaRow;
    skillProofSubmissionsMonthly: QuotaRow;
    weeklyStoryWeekly: QuotaRow;
    storageBytes: QuotaRow;
    maxFileSizeBytes: number;
    maxResponsesPerRoom: number;
  };
  wallet: {
    totalBalance: number;
    promoBalance: number;
    earnedBalance?: number;
    standardBalance: number;
    reservedAmount: number;
    promoSpentToday: number;
    promoDailyLimit: number;
    promoExpiresAt: string | null;
    boostActive: boolean;
    boostExpiresAt: string | null;
    personalAdvancedActive?: boolean;
    personalAdvancedSource?: string | null;
    batches?: CreditBatchRow[];
    transactions: Array<{
      id: string;
      amount: number;
      type: string;
      status: string;
      source: string;
      relatedAction?: string;
      expiresAt?: string;
      createdAt: string;
    }>;
  };
  referrals: {
    requiredCount: number;
    qualifiedCount: number;
    remainingToReward: number;
    rewardBoostDays: number;
    rewardCredits: number;
    boostDailyCreditLimit: number;
    cooldownDays: number;
    cooldownUntil: string | null;
    activeBoost: {
      id: string;
      startedAt: string;
      expiresAt: string;
      creditsGranted: number;
      dailyCreditLimit: number;
      status: string;
    } | null;
    pendingCount: number;
    disqualifiedCount: number;
    pendingDetails: Array<{ slot: number; missing: string[]; joinedDate: string }>;
    disqualifiedDetails: Array<{ slot: number; reason: string; joinedDate: string }>;
  };
  files: Array<{ id: string; fileName: string; sizeBytes: number; mimeType: string; createdAt: string }>;
}

const formatBytesMb = (bytes: number) => `${(Math.max(0, bytes) / (1024 * 1024)).toFixed(bytes >= 1024 * 1024 ? 1 : 2)} MB`;

const REASON_LABELS: Record<string, { en: string; ar: string }> = {
  needs_identity_verification: { en: 'Needs verified identity', ar: 'يحتاج توثيق الهوية' },
  needs_onboarding: { en: 'Needs onboarding completion', ar: 'يحتاج إكمال الإعداد الشخصي' },
  needs_meaningful_action: { en: 'Needs 1 meaningful action', ar: 'يحتاج إجراءً حقيقياً واحداً' },
  duplicate_identity: { en: 'Duplicate account identity', ar: 'هوية حساب مكررة' },
  self_referral: { en: 'Self-referral not allowed', ar: 'الإحالة الذاتية غير مسموحة' },
  ineligible: { en: 'Ineligible', ar: 'غير مؤهل' }
};

export const PersonalEconomyPanel: React.FC<PersonalEconomyPanelProps> = ({ lang, currentUserId }) => {
  const isRtl = lang === 'ar';
  const [data, setData] = useState<EconomyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [opResult, setOpResult] = useState<{ operation: string; data: Record<string, any> } | null>(null);
  const [pendingPreview, setPendingPreview] = useState<OperationPreview | null>(null);
  const [activeTab, setActiveTab] = useState<'limits' | 'credits' | 'referrals' | 'admin'>('limits');
  const [adminLimitsDraft, setAdminLimitsDraft] = useState<Record<string, number>>({});
  const [adminPricingDraft, setAdminPricingDraft] = useState<{
    light: number;
    medium: number;
    heavy: number;
    boostDailySpendLimit: number;
    referralRewardCredits: number;
    referralRewardBoostDays: number;
    referralCooldownDays: number;
    qualifiedReferralsRequired: number;
  } | null>(null);

  const [extraMeta, setExtraMeta] = useState<{
    personalWalletV2?: { totalBalance: number; buckets: { purchased: number; trial: number; promotional: number; referral: number } };
    shareLinkSlots?: {
      baseSlots: number;
      extraSlots: number;
      totalSlots: number;
      usedSlots: number;
      remainingSlots: number;
      addonPackSlots: number;
      addonPackCostCredits: number;
      addonPackDays: number;
      breakdown?: {
        publicPassport: number;
        weeklyStory: number;
        publicProjects: number;
        openRooms: number;
        publicPortfolio: number;
      };
    };
    creditPackCatalog?: Array<{ id: string; credits: number; proposedPriceUsd: number; billingType: string; checkoutStatus: string }>;
    whopCreditPackReadiness?: Record<string, { configured: boolean; envVar: string }>;
    personalRecurringReferrals?: {
      requiredPerCycle: number;
      rewardCreditsPerCycle: number;
      validityDays: number;
      qualifiedTotal: number;
      pendingCount: number;
      cyclesCompleted: number;
      creditsEarnedTotal: number;
      carryoverCount: number;
      remainingToNextReward: number;
      activeReferralBalance: number;
      noCooldownBlockingCycles: boolean;
    };
  } | null>(null);

  const loadEconomy = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/economy', { credentials: 'include' });
      const json = (await res.json()) as any;
      if (res.ok && json.economy) {
        const eco = json.economy as EconomyData;
        setData(eco);
        setExtraMeta({
          personalWalletV2: json.personalWalletV2,
          shareLinkSlots: json.shareLinkSlots,
          creditPackCatalog: json.creditPackCatalog,
          whopCreditPackReadiness: json.whopCreditPackReadiness,
          personalRecurringReferrals: json.personalRecurringReferrals
        });
        setAdminLimitsDraft({
          activeOpenProjects: eco.limits.activeOpenProjects,
          newOpenRoomsPerMonth: eco.limits.newOpenRoomsPerMonth,
          activeOpenRooms: eco.limits.activeOpenRooms,
          maxResponsesPerRoom: eco.limits.maxResponsesPerRoom,
          challengesCreatedPerMonth: eco.limits.challengesCreatedPerMonth,
          challengeParticipationsPerMonth: eco.limits.challengeParticipationsPerMonth,
          activeExchangeOffers: eco.limits.activeExchangeOffers,
          activeExchangeNeeds: eco.limits.activeExchangeNeeds,
          newExchangeProposalsPerMonth: eco.limits.newExchangeProposalsPerMonth,
          skillProofSubmissionsPerMonth: eco.limits.skillProofSubmissionsPerMonth,
          weeklyStoryPerWeek: eco.limits.weeklyStoryPerWeek
        });
        setAdminPricingDraft({
          light: eco.creditPricing.tiers.light,
          medium: eco.creditPricing.tiers.medium,
          heavy: eco.creditPricing.tiers.heavy,
          boostDailySpendLimit: eco.creditPricing.boostDailySpendLimit,
          referralRewardCredits: eco.creditPricing.referralRewardCredits,
          referralRewardBoostDays: eco.creditPricing.referralRewardBoostDays,
          referralCooldownDays: eco.creditPricing.referralCooldownDays,
          qualifiedReferralsRequired: eco.creditPricing.qualifiedReferralsRequired
        });
      }
    } catch {
      // keep silent if offline
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadEconomy();
    });
    return () => {
      cancelled = true;
    };
  }, [loadEconomy, currentUserId]);

  const requestOperationPreview = async (operationKey: string) => {
    setBusyKey(`preview:${operationKey}`);
    setNotice(null);
    setPendingPreview(null);
    try {
      const res = await fetch('/api/economy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'preview_operation', operation: operationKey })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success || !json.preview) {
        setNotice({ type: 'err', text: json.error || (isRtl ? 'تعذر تحميل معاينة العملية.' : 'Failed to preview operation.') });
      } else {
        setPendingPreview(json.preview as OperationPreview);
      }
    } catch {
      setNotice({ type: 'err', text: isRtl ? 'خطأ في الاتصال بالخادم.' : 'Network error.' });
    } finally {
      setBusyKey(null);
    }
  };

  const runOperation = async (operationKey: string) => {
    setBusyKey(operationKey);
    setNotice(null);
    try {
      const idemKey = `${currentUserId}:ui:${operationKey}:${Date.now()}`;
      const res = await fetch('/api/economy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'run_operation', operation: operationKey, idempotencyKey: idemKey })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.error || (isRtl ? 'تعذر تنفيذ العملية.' : 'Operation failed.') });
      } else {
        setPendingPreview(null);
        setOpResult({ operation: operationKey, data: json.result });
        setNotice({
          type: 'ok',
          text: isRtl
            ? `تم تنفيذ العملية وخصم ${json.cost} رصيد من محفظتك الشخصية.`
            : `Completed operation and deducted ${json.cost} credit(s) from your personal wallet.`
        });
        await loadEconomy();
      }
    } catch {
      setNotice({ type: 'err', text: isRtl ? 'خطأ في الاتصال بالخادم.' : 'Network error.' });
    } finally {
      setBusyKey(null);
    }
  };

  const deleteFile = async (fileId: string) => {
    setBusyKey(fileId);
    try {
      const res = await fetch('/api/economy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'delete_file', fileId })
      });
      if (res.ok) await loadEconomy();
    } finally {
      setBusyKey(null);
    }
  };

  const saveAdminLimits = async () => {
    setBusyKey('save_limits');
    setNotice(null);
    try {
      const res = await fetch('/api/economy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action: 'admin_update_limits', limits: adminLimitsDraft })
      });
      const json = (await res.json()) as any;
      if (res.ok && json.success) {
        setNotice({ type: 'ok', text: isRtl ? 'تم تحديث الحدود المجانية بنجاح.' : 'Free limits config updated.' });
        await loadEconomy();
      } else {
        setNotice({ type: 'err', text: json.error || 'Update failed.' });
      }
    } finally {
      setBusyKey(null);
    }
  };

  const saveAdminPricing = async () => {
    if (!adminPricingDraft) return;
    setBusyKey('save_pricing');
    setNotice(null);
    try {
      const res = await fetch('/api/economy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'admin_update_credit_pricing',
          pricing: {
            tiers: {
              light: adminPricingDraft.light,
              medium: adminPricingDraft.medium,
              heavy: adminPricingDraft.heavy
            },
            boostDailySpendLimit: adminPricingDraft.boostDailySpendLimit,
            referralRewardCredits: adminPricingDraft.referralRewardCredits,
            referralRewardBoostDays: adminPricingDraft.referralRewardBoostDays,
            referralCooldownDays: adminPricingDraft.referralCooldownDays,
            qualifiedReferralsRequired: adminPricingDraft.qualifiedReferralsRequired
          }
        })
      });
      const json = (await res.json()) as any;
      if (res.ok && json.success) {
        setNotice({ type: 'ok', text: isRtl ? 'تم تحديث تسعير الرصيد وقواعد المكافآت.' : 'Credit pricing & reward rules updated.' });
        await loadEconomy();
      } else {
        setNotice({ type: 'err', text: json.error || 'Update failed.' });
      }
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-sm text-slate-400">
        {isRtl ? 'جاري تحميل الحدود الشخصية ومحفظة الرصيد...' : 'Loading personal limits & credits wallet...'}
      </div>
    );
  }
  if (!data) return null;

  const quotaRows: Array<{ key: string; labelEn: string; labelAr: string; row: QuotaRow }> = [
    { key: 'projects', labelEn: 'Active Open Projects', labelAr: 'المشاريع المفتوحة النشطة', row: data.usage.activeOpenProjects },
    { key: 'rooms_new', labelEn: 'New Open Rooms (Monthly)', labelAr: 'الغرف المفتوحة الجديدة (شهرياً)', row: data.usage.newOpenRoomsMonthly },
    { key: 'rooms_act', labelEn: 'Active Open Rooms', labelAr: 'الغرف المفتوحة النشطة', row: data.usage.activeOpenRooms },
    { key: 'ch_new', labelEn: 'Challenges Created (Monthly)', labelAr: 'التحديات المُنشأة (شهرياً)', row: data.usage.challengesCreatedMonthly },
    { key: 'ch_join', labelEn: 'Challenge Participations (Monthly)', labelAr: 'المشاركة في التحديات (شهرياً)', row: data.usage.challengeParticipationsMonthly },
    { key: 'ex_off', labelEn: 'Active Skill Exchange Offers', labelAr: 'عروض تبادل المهارات النشطة', row: data.usage.activeExchangeOffers },
    { key: 'ex_need', labelEn: 'Active Skill Exchange Needs', labelAr: 'طلبات تبادل المهارات النشطة', row: data.usage.activeExchangeNeeds },
    { key: 'ex_prop', labelEn: 'New Exchange Proposals (Monthly)', labelAr: 'مقترحات التبادل الجديدة (شهرياً)', row: data.usage.newExchangeProposalsMonthly },
    { key: 'proofs', labelEn: 'Skill Proof Submissions (Monthly)', labelAr: 'تقديمات إثبات المهارات (شهرياً)', row: data.usage.skillProofSubmissionsMonthly },
    { key: 'story', labelEn: 'Weekly Story (Weekly)', labelAr: 'القصة الأسبوعية (أسبوعياً)', row: data.usage.weeklyStoryWeekly }
  ];

  const refPct = data.referrals.requiredCount > 0
    ? Math.min(100, Math.round((data.referrals.qualifiedCount / data.referrals.requiredCount) * 100))
    : 0;

  return (
    <section
      dir={isRtl ? 'rtl' : 'ltr'}
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-white flex items-center gap-2">
            <Coins className="w-4 h-4 text-amber-400" />
            {isRtl ? 'الحدود الشخصية، محفظة الرصيد ومكافآت الإحالة' : 'Personal Limits, Credits Wallet & Referral Rewards'}
          </h3>
          <p className="text-xs text-slate-400 mt-1">
            {isRtl
              ? 'منفصلة تماماً عن اشتراكات مساحات المجتمعات (Whop) — الرصيد شخصي غير نقدي وغير قابل للتحويل.'
              : 'Strictly separated from Community Workspace billing (Whop) — personal, non-cash, non-transferable.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadEconomy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {isRtl ? 'تحديث' : 'Refresh'}
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: 'limits', en: 'Free Limits & Storage', ar: 'الحدود المجانية والتخزين', icon: HardDrive },
          { id: 'credits', en: `Credits (${data.wallet.totalBalance})`, ar: `الرصيد (${data.wallet.totalBalance})`, icon: Sparkles },
          { id: 'referrals', en: `Referral Boost (${data.referrals.qualifiedCount}/${data.referrals.requiredCount})`, ar: `مكافأة الإحالة (${data.referrals.qualifiedCount}/${data.referrals.requiredCount})`, icon: Gift },
          ...(data.isAdmin ? [{ id: 'admin', en: 'Admin Config', ar: 'إعدادات الإدارة', icon: Settings }] : [])
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-slate-950 text-slate-400 border border-slate-800 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {isRtl ? tab.ar : tab.en}
            </button>
          );
        })}
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
            notice.type === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* TAB 1: FREE LIMITS & STORAGE */}
      {activeTab === 'limits' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {quotaRows.map(({ key, labelEn, labelAr, row }) => {
              const pct = row.limit > 0 ? Math.min(100, Math.round((row.used / row.limit) * 100)) : 0;
              return (
                <div key={key} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-200">{isRtl ? labelAr : labelEn}</span>
                    <span className="font-mono text-slate-300">
                      {row.used} / {row.limit}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${pct >= 100 ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-500'}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{isRtl ? `المتبقي: ${row.remaining}` : `Remaining: ${row.remaining}`}</span>
                    {row.resetAt ? (
                      <span>{isRtl ? `يتجدد: ${row.resetAt.slice(0, 10)} UTC` : `Resets: ${row.resetAt.slice(0, 10)} UTC`}</span>
                    ) : (
                      <span>{isRtl ? 'الأرشفة تحرّر خانة دون حذف البيانات' : 'Archive to free slot (data kept)'}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                {isRtl ? 'المساحة التخزينية الشخصية' : 'Personal Storage'}
              </span>
              <span className="font-mono text-slate-300">
                {formatBytesMb(data.usage.storageBytes.used)} / {formatBytesMb(data.usage.storageBytes.limit)}
              </span>
            </div>
            <div className="text-[11px] text-slate-400">
              {isRtl
                ? `الحد الأقصى للملف الواحد: ${formatBytesMb(data.usage.maxFileSizeBytes)} · الحد الأقصى للردود لكل غرفة: ${data.usage.maxResponsesPerRoom}`
                : `Max file size: ${formatBytesMb(data.usage.maxFileSizeBytes)} · Max valid responses per Open Room: ${data.usage.maxResponsesPerRoom}`}
            </div>
            {data.files.length > 0 && (
              <div className="pt-2 space-y-1.5 border-t border-slate-800">
                {data.files.map((f) => (
                  <div key={f.id} className="flex items-center justify-between text-xs text-slate-300">
                    <span className="truncate">{f.fileName}</span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-slate-400">{formatBytesMb(f.sizeBytes)}</span>
                      <button
                        type="button"
                        disabled={busyKey === f.id}
                        onClick={() => void deleteFile(f.id)}
                        className="text-rose-400 hover:text-rose-300 disabled:opacity-50"
                        title={isRtl ? 'حذف' : 'Delete'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="text-[11px] text-emerald-300/90 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            {isRtl
              ? 'تصفح الغرف والتصويت والتعليق وجلسات التركيز المحلية (Focus Sprints) مجانية تماماً ولا تستهلك رصيداً.'
              : 'Viewing rooms, voting, commenting, and local Focus Sprints are always free and cost 0 Credits.'}
          </div>
        </div>
      )}

      {/* TAB 2: CREDITS WALLET & REAL OPERATIONS */}
      {activeTab === 'credits' && (
        <div className="space-y-4">
          {/* Pillar 1: Entitlement Status Banner (Credits ALONE never unlock personal_advanced) */}
          <div
            className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              data.entitlements?.personalAdvanced.active || data.wallet.personalAdvancedActive
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2">
              {data.entitlements?.personalAdvanced.active || data.wallet.personalAdvancedActive ? (
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span>
                {data.entitlements?.personalAdvanced.active || data.wallet.personalAdvancedActive
                  ? isRtl
                    ? `صلاحية personal_advanced مفعّلة (${data.entitlements?.personalAdvanced.source || data.wallet.personalAdvancedSource || 'active'})${data.entitlements?.personalAdvanced.expiresAt ? ` · حتى ${data.entitlements.personalAdvanced.expiresAt.slice(0, 10)} UTC` : ''}`
                    : `personal_advanced entitlement active (${data.entitlements?.personalAdvanced.source || data.wallet.personalAdvancedSource || 'active'})${data.entitlements?.personalAdvanced.expiresAt ? ` · until ${data.entitlements.personalAdvanced.expiresAt.slice(0, 10)} UTC` : ''}`
                  : isRtl
                    ? 'صلاحية personal_advanced مقفلة — الرصيد وحده لا يفتح الميزات المتقدمة (احصل على Personal Boost من 5 إحالات مؤهلة).'
                    : 'personal_advanced entitlement locked — Credits alone cannot unlock advanced features (earn Personal Boost from 5 qualified referrals).'}
              </span>
            </div>
            <span className="font-mono text-[10px] opacity-80">
              {isRtl ? 'فتح الصفحة = 0 رصيد' : 'Viewing = 0 Credits'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
              <div className="text-[11px] text-amber-200/80">{isRtl ? 'إجمالي الرصيد المتاح' : 'Total Available Balance'}</div>
              <div className="text-2xl font-bold text-white font-mono mt-0.5">{data.wallet.totalBalance}</div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'الرصيد الترويجي (مؤقت)' : 'Promotional Credits (Expiring)'}</div>
              <div className="text-lg font-bold text-emerald-300 font-mono mt-0.5">{data.wallet.promoBalance}</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                {isRtl
                  ? `الحد اليومي: ${data.wallet.promoSpentToday}/${data.wallet.promoDailyLimit}`
                  : `Daily cap: ${data.wallet.promoSpentToday}/${data.wallet.promoDailyLimit}`}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'الرصيد المكتسب / الأساسي' : 'Earned Credits'}</div>
              <div className="text-lg font-bold text-slate-200 font-mono mt-0.5">{data.wallet.earnedBalance ?? data.wallet.standardBalance}</div>
              {data.wallet.boostExpiresAt && (
                <div className="text-[11px] text-amber-300 mt-0.5">
                  {isRtl ? `ينتهي البوست: ${data.wallet.boostExpiresAt.slice(0, 10)}` : `Boost ends: ${data.wallet.boostExpiresAt.slice(0, 10)}`}
                </div>
              )}
            </div>
          </div>

          {/* 4-Bucket Ledger + First-Time Trial + Share-Link Slots + Proposed Credit Packs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  {isRtl ? 'تفصيل المحفظة الشخصية (4 مصادر)' : 'Personal Wallet Buckets (4 Sources)'}
                </h4>
                <button
                  type="button"
                  disabled={busyKey !== null}
                  onClick={async () => {
                    setBusyKey('claim_personal_trial');
                    setNotice(null);
                    try {
                      const res = await fetch('/api/economy', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ action: 'claim_personal_trial' })
                      });
                      const json = await res.json();
                      setNotice({
                        type: res.ok && json.success ? 'ok' : 'err',
                        text:
                          res.ok && json.success
                            ? isRtl
                              ? 'تم تفعيل 20 رصيداً تجريبياً لمدة 14 يوماً!'
                              : 'Claimed 20 Personal Trial Credits (14 days)!'
                            : json.error || (isRtl ? 'التجربة مستخدمة مسبقاً.' : 'Trial already claimed.')
                      });
                      await loadEconomy();
                    } finally {
                      setBusyKey(null);
                    }
                  }}
                  className="rounded-md border border-indigo-500/40 bg-indigo-600/20 hover:bg-indigo-600/30 px-2 py-1 text-[10px] font-semibold text-indigo-200 disabled:opacity-50"
                >
                  {isRtl ? 'تجربة 20 رصيداً (14 يوماً)' : 'Claim 20 Trial (14d)'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 flex justify-between">
                  <span className="text-slate-400">{isRtl ? 'مشتراة' : 'Purchased'}</span>
                  <span className="text-white">{extraMeta?.personalWalletV2?.buckets.purchased ?? 0}</span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 flex justify-between">
                  <span className="text-slate-400">{isRtl ? 'تجريبية' : 'Trial'}</span>
                  <span className="text-sky-300">{extraMeta?.personalWalletV2?.buckets.trial ?? 0}</span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 flex justify-between">
                  <span className="text-slate-400">{isRtl ? 'ترويجية' : 'Promo'}</span>
                  <span className="text-emerald-300">{extraMeta?.personalWalletV2?.buckets.promotional ?? 0}</span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 flex justify-between">
                  <span className="text-slate-400">{isRtl ? 'إحالات' : 'Referral'}</span>
                  <span className="text-amber-300">{extraMeta?.personalWalletV2?.buckets.referral ?? 0}</span>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  {isRtl ? 'خانات الروابط الشخصية النشطة' : 'Active Personal Share-Link Slots'}
                </h4>
                <span className="font-mono text-xs text-white">
                  {extraMeta?.shareLinkSlots?.usedSlots ?? 0} / {extraMeta?.shareLinkSlots?.totalSlots ?? 5}
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                {isRtl
                  ? 'المشاهدات والزيارات مجانية وغير محدودة. 5 خانات أساسية مجاناً، وتُفرض عند نشر روابط عامة جديدة.'
                  : 'Link views are free & unlimited. 5 active personal slots included free and enforced when publishing new public links.'}
              </p>
              {extraMeta?.shareLinkSlots?.breakdown && (
                <div className="flex flex-wrap gap-1.5 text-[10px] font-mono text-slate-300">
                  <span className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5">
                    {isRtl ? 'جواز' : 'Passport'}: {extraMeta.shareLinkSlots.breakdown.publicPassport}
                  </span>
                  <span className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5">
                    {isRtl ? 'قصة' : 'Story'}: {extraMeta.shareLinkSlots.breakdown.weeklyStory}
                  </span>
                  <span className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5">
                    {isRtl ? 'مشاريع' : 'Projects'}: {extraMeta.shareLinkSlots.breakdown.publicProjects}
                  </span>
                  <span className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5">
                    {isRtl ? 'غرف' : 'Rooms'}: {extraMeta.shareLinkSlots.breakdown.openRooms}
                  </span>
                  <span className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5">
                    {isRtl ? 'محفظة' : 'Portfolio'}: {extraMeta.shareLinkSlots.breakdown.publicPortfolio}
                  </span>
                </div>
              )}
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={async () => {
                  setBusyKey('buy_share_link_slots');
                  setNotice(null);
                  try {
                    const res = await fetch('/api/economy', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      credentials: 'include',
                      body: JSON.stringify({ action: 'buy_share_link_slots' })
                    });
                    const json = await res.json();
                    setNotice({
                      type: res.ok && json.success ? 'ok' : 'err',
                      text:
                        res.ok && json.success
                          ? isRtl
                            ? 'تمت إضافة 5 خانات روابط لمدة 30 يوماً (10 أرصدة).'
                            : 'Added +5 share-link slots for 30 days (10 Credits).'
                          : json.error || (isRtl ? 'الرصيد غير كافٍ.' : 'Insufficient credits.')
                    });
                    await loadEconomy();
                  } finally {
                    setBusyKey(null);
                  }
                }}
                className="w-full rounded-md border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 py-1.5 text-[11px] font-semibold text-emerald-200 disabled:opacity-50"
              >
                {isRtl ? '+5 خانات إضافية (30 يوماً) — 10 أرصدة' : '+5 Extra Slots (30 days) — 10 Credits'}
              </button>
            </div>
          </div>

          {extraMeta?.creditPackCatalog && extraMeta.creditPackCatalog.length > 0 && (
            <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  {isRtl ? 'باقات شراء أرصدة (لمرة واحدة — مقترحة)' : 'One-Time Credit Packs (Proposed)'}
                </h4>
                <span className="rounded border border-amber-500/40 bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {isRtl ? 'يتطلب إعداد Checkout على Whop' : 'Setup required on Whop Checkout'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                {extraMeta.creditPackCatalog.map((pack) => {
                  const readiness = extraMeta.whopCreditPackReadiness?.[pack.id];
                  const isReady = Boolean(readiness?.configured);
                  return (
                    <div key={pack.id} className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-white">{pack.credits.toLocaleString()} {isRtl ? 'رصيد' : 'Credits'}</span>
                        <span className="font-mono text-amber-300">${pack.proposedPriceUsd.toFixed(2)}</span>
                      </div>
                      <div className={`text-[10px] font-mono ${isReady ? 'text-emerald-300' : 'text-amber-300/80'}`}>
                        {isReady
                          ? isRtl ? 'خطة Whop مهيأة' : 'Whop plan configured'
                          : isRtl
                            ? `غير متاح للشراء (${readiness?.envVar || 'WHOP_CREDIT_PACK_*_PLAN_ID'} غير مضبوط)`
                            : `Unavailable (${readiness?.envVar || 'WHOP_CREDIT_PACK_*_PLAN_ID'} missing)`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Credit Batches (FIFO per-batch expiry tracking) */}
          {data.wallet.batches && data.wallet.batches.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {isRtl ? 'دفعات الرصيد وتواريخ الانتهاء (FIFO)' : 'Credit Batches & Expiry (FIFO)'}
              </h4>
              <div className="space-y-1.5">
                {data.wallet.batches.map((b) => (
                  <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-slate-800/60 last:border-0 pb-1.5 last:pb-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] border ${
                          b.bucket === 'promotional'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                            : 'bg-slate-800 border-slate-700 text-slate-300'
                        }`}
                      >
                        {b.bucket === 'promotional' ? (isRtl ? 'ترويجي' : 'promo') : (isRtl ? 'مكتسب' : 'earned')}
                      </span>
                      <span className="text-slate-300">{b.source}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono text-slate-400">
                      <span className={b.status === 'expired' ? 'line-through text-rose-400' : 'text-white'}>
                        {b.remainingAmount}/{b.grantedAmount}
                      </span>
                      <span>
                        {b.status === 'expired'
                          ? isRtl ? 'منتهي' : 'expired'
                          : b.expiresAt
                            ? isRtl ? `ينتهي ${b.expiresAt.slice(0, 10)}` : `exp ${b.expiresAt.slice(0, 10)}`
                            : isRtl ? 'بدون انتهاء' : 'no expiry'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {isRtl ? 'العمليات الشخصية المتقدمة (بيانات حقيقية من قاعدة البيانات)' : 'Personal Advanced Operations (Real DB Analytics)'}
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {data.operationCatalog.map((op) => {
                const locked = op.entitlementAllowed === false;
                return (
                  <div key={op.key} className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white flex items-center gap-1.5">
                          {locked && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                          {isRtl ? op.labelAr : op.labelEn}
                        </span>
                        <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                          {op.tier} · {op.cost}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1.5">{isRtl ? op.descAr : op.descEn}</p>
                      {locked && (
                        <p className="text-[10px] text-amber-300/90 mt-1.5">
                          {isRtl
                            ? 'تتطلب صلاحية personal_advanced — الرصيد وحده لا يفتح الميزة.'
                            : 'Requires personal_advanced entitlement — Credits alone cannot unlock.'}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyKey === `preview:${op.key}` || busyKey === op.key}
                      onClick={() => void requestOperationPreview(op.key)}
                      className={`w-full rounded-lg text-xs font-bold py-2 transition-colors disabled:opacity-50 ${
                        locked
                          ? 'bg-slate-800 hover:bg-slate-700 text-amber-200 border border-amber-500/30'
                          : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                      }`}
                    >
                      {busyKey === `preview:${op.key}`
                        ? isRtl ? 'جاري فحص التكلفة...' : 'Checking cost...'
                        : locked
                          ? isRtl ? 'معاينة الصلاحية والتكلفة (0 رصيد)' : 'Preview Access & Cost (0 Credits)'
                          : isRtl ? `معاينة وتأكيد (${op.cost} رصيد)` : `Preview & Confirm (${op.cost} credit${op.cost === 1 ? '' : 's'})`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pre-execution Cost & Entitlement Confirmation Box */}
          {pendingPreview && (
            <div className="rounded-xl border border-amber-500/40 bg-slate-950 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-amber-300">
                  {isRtl ? 'تأكيد قبل خصم الرصيد' : 'Pre-Execution Confirmation'} — {pendingPreview.operation}
                </div>
                <span className="font-mono text-[10px] text-slate-400">
                  {pendingPreview.tier ? `${pendingPreview.tier} tier` : ''}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                  <div className="text-[10px] text-slate-400">{isRtl ? 'تكلفة العملية' : 'Operation Cost'}</div>
                  <div className="text-sm font-bold font-mono text-amber-300">{pendingPreview.cost}</div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                  <div className="text-[10px] text-slate-400">{isRtl ? 'الرصيد الحالي' : 'Current Balance'}</div>
                  <div className="text-sm font-bold font-mono text-white">{pendingPreview.currentBalance}</div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-2">
                  <div className="text-[10px] text-slate-400">{isRtl ? 'الرصيد بعد التنفيذ' : 'After Execution'}</div>
                  <div className="text-sm font-bold font-mono text-emerald-300">{pendingPreview.balanceAfterExecution}</div>
                </div>
              </div>
              {!pendingPreview.canExecute && pendingPreview.reason && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                  {pendingPreview.reason}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!pendingPreview.canExecute || busyKey === pendingPreview.operation}
                  onClick={() => void runOperation(pendingPreview.operation)}
                  className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold px-4 py-1.5 disabled:opacity-40"
                >
                  {busyKey === pendingPreview.operation
                    ? isRtl ? 'جاري التنفيذ...' : 'Executing...'
                    : isRtl ? `تأكيد وخصم ${pendingPreview.cost} رصيد` : `Confirm & Deduct ${pendingPreview.cost} Credit(s)`}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingPreview(null)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          )}

          {opResult && (
            <div className="rounded-xl border border-emerald-500/30 bg-slate-950 p-3.5 space-y-2">
              <div className="text-xs font-bold text-emerald-300">
                {isRtl ? 'نتيجة العملية' : 'Operation Output'} — {opResult.operation}
              </div>
              <pre className="text-[11px] text-slate-200 whitespace-pre-wrap overflow-x-auto max-h-56">
                {opResult.data.markdown ? opResult.data.markdown : JSON.stringify(opResult.data, null, 2)}
              </pre>
            </div>
          )}

          {/* Compact Feature Access Matrix (Pillar 1/2/3 separation from server registry) */}
          {data.featureRegistry && data.featureRegistry.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 space-y-2">
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                {isRtl ? 'مصفوفة الوصول للميزات (Entitlements / Limits / Credits)' : 'Feature Access Matrix (Entitlements / Limits / Credits)'}
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] text-slate-300 border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 text-[10px]">
                      <th className="py-1.5 px-2 text-start">{isRtl ? 'الميزة' : 'Feature'}</th>
                      <th className="py-1.5 px-2 text-start">{isRtl ? 'النطاق' : 'Scope'}</th>
                      <th className="py-1.5 px-2 text-start">{isRtl ? 'متطلب الوصول' : 'Access'}</th>
                      <th className="py-1.5 px-2 text-start">{isRtl ? 'الحد' : 'Limit'}</th>
                      <th className="py-1.5 px-2 text-start">{isRtl ? 'الرصيد' : 'Credits'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {data.featureRegistry.map((f) => (
                      <tr key={f.key}>
                        <td className="py-1.5 px-2 font-medium text-white">{isRtl ? f.labelAr : f.labelEn}</td>
                        <td className="py-1.5 px-2 font-mono text-[10px] text-slate-400">{f.scope}</td>
                        <td className="py-1.5 px-2 font-mono text-[10px] text-amber-300">{f.accessRequirement}</td>
                        <td className="py-1.5 px-2 font-mono text-[10px] text-slate-400">{f.usageLimitKey || '—'}</td>
                        <td className="py-1.5 px-2 font-mono text-[10px] text-emerald-300">{f.creditCost > 0 ? f.creditCost : '0'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {isRtl ? 'سجل معاملات الرصيد' : 'Credit Transaction Ledger'}
            </h4>
            {data.wallet.transactions.length === 0 ? (
              <div className="text-xs text-slate-500">{isRtl ? 'لا توجد معاملات بعد.' : 'No transactions yet.'}</div>
            ) : (
              <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/80 bg-slate-950/60">
                {data.wallet.transactions.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <div className="text-slate-200 truncate">{tx.relatedAction || tx.source}</div>
                      <div className="text-[10px] text-slate-500">
                        {tx.type} · {tx.status} · {tx.createdAt.slice(0, 16).replace('T', ' ')} UTC
                      </div>
                    </div>
                    <span className={`font-mono font-bold shrink-0 ${tx.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {tx.amount > 0 ? `+${tx.amount}` : tx.amount}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: REFERRAL REWARDS */}
      {activeTab === 'referrals' && (
        <div className="space-y-4">
          {extraMeta?.personalRecurringReferrals && (() => {
            const rr = extraMeta.personalRecurringReferrals;
            const cyclePct = Math.min(100, Math.round(((rr.carryoverCount % rr.requiredPerCycle) / rr.requiredPerCycle) * 100));
            return (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-emerald-200 flex items-center gap-2">
                      <Zap className="w-4 h-4 text-emerald-400" />
                      {isRtl
                        ? `الإحالات المتكررة التراكمية: كل ${rr.requiredPerCycle} مؤهلين → ${rr.rewardCreditsPerCycle} رصيد`
                        : `Cumulative Recurring Referrals: every ${rr.requiredPerCycle} qualified → ${rr.rewardCreditsPerCycle} Credits`}
                    </div>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      {isRtl
                        ? `صلاحية ${rr.validityDays} يوماً · بدون فترة تبريد تمنع الدورات التالية · الفائض يُحفظ تلقائياً للدورة القادمة · مخصصة للمحفظة الشخصية فقط.`
                        : `${rr.validityDays}-day validity · No cooldown blocking next cycles · Overflow carries forward automatically · Personal Wallet only.`}
                    </p>
                  </div>
                  <span className="font-mono text-sm font-bold text-emerald-300">
                    {rr.carryoverCount % rr.requiredPerCycle} / {rr.requiredPerCycle}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full bg-emerald-400 transition-all" style={{ width: `${cyclePct}%` }} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <div className="text-slate-400">{isRtl ? 'إجمالي المؤهلين' : 'Qualified Total'}</div>
                    <div className="font-mono font-bold text-white">{rr.qualifiedTotal}</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <div className="text-slate-400">{isRtl ? 'الدورات المكتملة' : 'Cycles Completed'}</div>
                    <div className="font-mono font-bold text-emerald-300">{rr.cyclesCompleted}</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <div className="text-slate-400">{isRtl ? 'الرصيد المكتسب' : 'Credits Earned'}</div>
                    <div className="font-mono font-bold text-emerald-300">{rr.creditsEarnedTotal} Cr</div>
                  </div>
                  <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <div className="text-slate-400">{isRtl ? 'الرصيد المتاح حالياً' : 'Active Ref Balance'}</div>
                    <div className="font-mono font-bold text-white">{rr.activeReferralBalance} Cr</div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
                  <span>
                    {isRtl
                      ? `الفائض المحفوظ للدورة التالية: ${rr.carryoverCount} / ${rr.requiredPerCycle}`
                      : `Carryover preserved: ${rr.carryoverCount} / ${rr.requiredPerCycle}`}
                  </span>
                  <span>
                    {isRtl
                      ? `المتبقي للمكافأة القادمة: ${rr.remainingToNextReward}`
                      : `Remaining to next reward: ${rr.remainingToNextReward}`}
                  </span>
                  <span>
                    {isRtl
                      ? `قيد الانتظار: ${rr.pendingCount}`
                      : `Pending: ${rr.pendingCount}`}
                  </span>
                </div>
              </div>
            );
          })()}

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  {isRtl
                    ? 'حالة صلاحية Personal Boost (للميزات الشخصية المتقدمة)'
                    : 'Personal Boost Entitlement Status (for Advanced Personal Ops)'}
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {isRtl
                    ? `حد إنفاق ترويجي ${data.referrals.boostDailyCreditLimit} رصيد/يوم · لا يمنح اشتراك مجتمع Pro أبداً · الرصيد وحده لا يتجاوز متطلب الصلاحية.`
                    : `${data.referrals.boostDailyCreditLimit} promo credits/day cap · Never grants Workspace Pro · Credits alone do not bypass entitlement gating.`}
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-amber-300">
                {data.referrals.qualifiedCount} / {data.referrals.requiredCount}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-amber-400 transition-all" style={{ width: `${refPct}%` }} />
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-300">
              <span>{isRtl ? `المتبقي لتفعيل Boost: ${data.referrals.remainingToReward}` : `Remaining for Boost: ${data.referrals.remainingToReward}`}</span>
              {data.referrals.activeBoost && (
                <span className="text-emerald-300">
                  {isRtl
                    ? `Boost نشط حتى ${data.referrals.activeBoost.expiresAt.slice(0, 10)}`
                    : `Boost active until ${data.referrals.activeBoost.expiresAt.slice(0, 10)}`}
                </span>
              )}
            </div>
          </div>

          {data.referrals.pendingDetails.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-300">
                {isRtl ? `دعوات قيد التأهيل (${data.referrals.pendingDetails.length})` : `Pending Referrals (${data.referrals.pendingDetails.length})`}
              </div>
              <div className="space-y-1.5">
                {data.referrals.pendingDetails.map((p) => (
                  <div key={`pend-${p.slot}-${p.joinedDate}`} className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-300">{isRtl ? `دعوة #${p.slot} · ${p.joinedDate}` : `Invite #${p.slot} · ${p.joinedDate}`}</span>
                    <div className="flex flex-wrap gap-1.5">
                      {p.missing.map((m) => (
                        <span key={m} className="rounded bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-[10px] text-amber-200">
                          {isRtl ? REASON_LABELS[m]?.ar || m : REASON_LABELS[m]?.en || m}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.referrals.disqualifiedDetails.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-400">
                {isRtl ? `دعوات غير مؤهلة (${data.referrals.disqualifiedDetails.length})` : `Disqualified Invites (${data.referrals.disqualifiedDetails.length})`}
              </div>
              {data.referrals.disqualifiedDetails.map((d) => (
                <div key={`dq-${d.slot}-${d.joinedDate}`} className="rounded-lg border border-rose-500/20 bg-rose-500/5 px-3 py-2 text-xs flex items-center justify-between gap-2">
                  <span className="text-slate-300">{isRtl ? `دعوة #${d.slot}` : `Invite #${d.slot}`}</span>
                  <span className="text-rose-300 text-[11px]">
                    {isRtl ? REASON_LABELS[d.reason]?.ar || d.reason : REASON_LABELS[d.reason]?.en || d.reason}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PLATFORM_ADMIN LIVE CONFIG EDITOR */}
      {activeTab === 'admin' && data.isAdmin && adminPricingDraft && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <h4 className="text-xs font-bold text-white">{isRtl ? 'تعديل الحدود المجانية الشخصية' : 'Editable Personal Free Limits'}</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {Object.entries(adminLimitsDraft).map(([key, val]) => (
                <label key={key} className="block text-[11px] text-slate-400">
                  <span className="block truncate mb-1">{key}</span>
                  <input
                    type="number"
                    min={0}
                    value={val}
                    onChange={(e) => setAdminLimitsDraft((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              disabled={busyKey === 'save_limits'}
              onClick={() => void saveAdminLimits()}
              className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold px-4 py-2"
            >
              {isRtl ? 'حفظ الحدود' : 'Save Free Limits'}
            </button>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <h4 className="text-xs font-bold text-white">{isRtl ? 'تسعير فئات الرصيد وقواعد الإحالة' : 'Credit Tiers & Referral Reward Config'}</h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(Object.keys(adminPricingDraft) as Array<keyof typeof adminPricingDraft>).map((key) => (
                <label key={key} className="block text-[11px] text-slate-400">
                  <span className="block truncate mb-1">{key}</span>
                  <input
                    type="number"
                    min={0}
                    value={adminPricingDraft[key]}
                    onChange={(e) => setAdminPricingDraft((prev) => (prev ? { ...prev, [key]: Number(e.target.value) } : prev))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white font-mono"
                  />
                </label>
              ))}
            </div>
            <button
              type="button"
              disabled={busyKey === 'save_pricing'}
              onClick={() => void saveAdminPricing()}
              className="rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold px-4 py-2"
            >
              {isRtl ? 'حفظ التسعير' : 'Save Credit Pricing'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
