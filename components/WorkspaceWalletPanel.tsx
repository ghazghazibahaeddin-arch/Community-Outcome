'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type { Language } from '@/lib/types';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Copy,
  Gift,
  Lock,
  Megaphone,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet
} from 'lucide-react';

interface WorkspaceWalletPanelProps {
  workspaceId: string;
  workspaceName: string;
  platform: string;
  lang: Language;
  isPlatformAdmin?: boolean;
  currentTier?: 'free' | 'pro';
  onOpenBilling?: () => void;
}

interface WorkspaceSnapshot {
  workspaceId: string;
  workspaceName: string;
  platform: string;
  isBillingOwner: boolean;
  wallet: {
    totalBalance: number;
    buckets: { purchased: number; trial: number; promotional: number; referral: number };
    expiredCredits: number;
    totalSpent: number;
    transactions: Array<{
      id: string;
      amount: number;
      type: string;
      status: string;
      source: string;
      creditCategory?: string;
      relatedAction?: string;
      expiresAt?: string;
      createdAt: string;
      meta?: { consumedFrom?: Record<string, number> };
    }>;
  };
  trialClaimed: boolean;
  trialOfferCredits: number;
  trialOfferDays: number;
  proTrial: {
    id: string;
    expiresAt: string;
    scheduledPostsLimit: number;
    scheduledPostsUsed: number;
    advancedReportsLimit: number;
    advancedReportsUsed: number;
    automationRunsLimit: number;
    automationRunsUsed: number;
    status: string;
  } | null;
  proStudioTrialCostCredits: number;
  proStudioTrialDays: number;
  promoCampaign: {
    rewardCredits: number;
    validityDays: number;
    cooldownDays: number;
    campaignCode: string;
    submissions: Array<{
      id: string;
      platform: string;
      postUrl: string;
      campaignCode: string;
      status: 'pending_verification' | 'verified' | 'rejected';
      rewardCredits: number;
      reviewNote?: string;
      submittedAt: string;
      reviewedAt?: string;
    }>;
  };
  referrals: {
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
  };
  creditOperations: Record<
    string,
    { cost: number; labelEn: string; labelAr: string; trialBucket?: string }
  >;
  creditPackCatalog: Array<{
    id: string;
    credits: number;
    proposedPriceUsd: number;
    billingType: string;
    checkoutStatus: string;
  }>;
  whopCreditPackReadiness: {
    anyConfigured: boolean;
    pack_250: { configured: boolean; envVar: string };
    pack_600: { configured: boolean; envVar: string };
    pack_1400: { configured: boolean; envVar: string };
  };
}

export const WorkspaceWalletPanel: React.FC<WorkspaceWalletPanelProps> = ({
  workspaceId,
  workspaceName,
  platform,
  lang,
  isPlatformAdmin = false,
  currentTier = 'free',
  onOpenBilling
}) => {
  const isRtl = lang === 'ar';
  const [snap, setSnap] = useState<WorkspaceSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [promoUrl, setPromoUrl] = useState('');
  const [promoPlatform, setPromoPlatform] = useState<'x' | 'telegram' | 'discord' | 'linkedin' | 'youtube' | 'other'>('x');
  const [rejectNoteBySub, setRejectNoteBySub] = useState<Record<string, string>>({});
  const [copiedTracking, setCopiedTracking] = useState(false);

  const loadSnapshot = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/economy?workspaceId=${encodeURIComponent(workspaceId)}`, {
        credentials: 'include',
        cache: 'no-store'
      });
      const json = await res.json();
      if (res.ok && json.workspaceSnapshot) {
        setSnap(json.workspaceSnapshot as WorkspaceSnapshot);
      } else if (!res.ok) {
        setNotice({ type: 'err', text: json.error || (isRtl ? 'تعذر تحميل محفظة المساحة.' : 'Could not load workspace wallet.') });
      }
    } catch {
      setNotice({ type: 'err', text: isRtl ? 'خطأ في الاتصال بالخادم.' : 'Network error loading workspace wallet.' });
    } finally {
      setLoading(false);
    }
  }, [workspaceId, isRtl]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadSnapshot();
    });
    return () => {
      cancelled = true;
    };
  }, [loadSnapshot]);

  const callEconomy = async (key: string, body: Record<string, unknown>, successMsg: string) => {
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await fetch('/api/economy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ ...body, workspaceId })
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.error || (isRtl ? 'تعذّر تنفيذ العملية.' : 'Action failed.') });
        return false;
      }
      setNotice({ type: 'ok', text: successMsg });
      await loadSnapshot();
      return true;
    } catch {
      setNotice({ type: 'err', text: isRtl ? 'فشل الاتصال بالخادم.' : 'Request failed.' });
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !snap) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 text-xs text-slate-400">
        {isRtl ? 'جارٍ تحميل محفظة مساحة العمل المستقلة...' : 'Loading isolated Workspace Wallet...'}
      </div>
    );
  }

  if (!snap) return null;

  const trackingUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${encodeURIComponent(snap.promoCampaign.campaignCode)}&workspace=${encodeURIComponent(workspaceId)}`
      : `/?ref=${encodeURIComponent(snap.promoCampaign.campaignCode)}`;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="rounded-2xl border border-indigo-500/30 bg-[#0d1422] p-5 space-y-5">
      {/* Header: Active Workspace Identity & Isolation Guarantee */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Wallet className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white">
              {isRtl ? 'محفظة مساحة العمل المستقلة' : 'Isolated Workspace Wallet'}
            </h3>
            <span className="rounded border border-sky-500/40 bg-sky-950/50 px-2 py-0.5 text-[10px] font-mono uppercase text-sky-300">
              {platform}: {workspaceName}
            </span>
            <span
              className={`rounded border px-2 py-0.5 text-[10px] font-bold uppercase ${
                currentTier === 'pro'
                  ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-300'
              }`}
            >
              {currentTier === 'pro' ? 'PRO' : 'FREE'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400">
            {isRtl
              ? `معرّف المساحة: ${workspaceId} — منفصلة تماماً عن المحفظة الشخصية وأي مساحة أخرى.`
              : `Workspace ID: ${workspaceId} — strictly isolated from Personal Wallet and every other group/server.`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {onOpenBilling && snap.isBillingOwner && (
            <button
              type="button"
              onClick={onOpenBilling}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-200 hover:border-indigo-500/50"
            >
              {isRtl ? 'اشتراك هذه المساحة' : 'Workspace Billing'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            disabled={loading}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* RBAC Notice for Moderators / Delegated Admins */}
      {!snap.isBillingOwner && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">
          <Lock className="h-4 w-4 shrink-0" />
          <span>
            {isRtl
              ? 'صلاحيتك إدارية للمحتوى فقط — التجارب المجانية، الفوترة، والحملة الترويجية متاحة لمالك المساحة الموثّق فقط.'
              : 'Read-only billing view: Trials, Pro Studio Trial activation, Promo Campaigns, and Billing are restricted to the verified Workspace Owner.'}
          </span>
        </div>
      )}

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
            notice.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
          }`}
        >
          {notice.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* 4-Bucket Wallet Balances */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        <div className="rounded-xl border border-indigo-500/40 bg-indigo-950/30 p-3">
          <div className="text-[10px] text-indigo-200/80">{isRtl ? 'الإجمالي المتاح' : 'Total Balance'}</div>
          <div className="text-xl font-bold font-mono text-white mt-0.5">{snap.wallet.totalBalance}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[10px] text-slate-400">{isRtl ? 'مشتراة' : 'Purchased'}</div>
          <div className="text-lg font-bold font-mono text-white mt-0.5">{snap.wallet.buckets.purchased}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[10px] text-slate-400">{isRtl ? 'تجريبية' : 'Trial'}</div>
          <div className="text-lg font-bold font-mono text-sky-300 mt-0.5">{snap.wallet.buckets.trial}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[10px] text-slate-400">{isRtl ? 'ترويجية' : 'Promo'}</div>
          <div className="text-lg font-bold font-mono text-emerald-300 mt-0.5">{snap.wallet.buckets.promotional}</div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-[10px] text-slate-400">{isRtl ? 'إحالات' : 'Referral'}</div>
          <div className="text-lg font-bold font-mono text-amber-300 mt-0.5">{snap.wallet.buckets.referral}</div>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-[10px] font-mono text-slate-400">
        <span>{isRtl ? 'المصروف الإجمالي:' : 'Total spent:'} <strong className="text-slate-200">{snap.wallet.totalSpent}</strong></span>
        <span>{isRtl ? 'المنتهي الصلاحية:' : 'Expired:'} <strong className="text-slate-200">{snap.wallet.expiredCredits}</strong></span>
      </div>

      {/* Trials Row: 50 Workspace Trial (14d) + Pro Studio Trial (40 Credits / 7d) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Gift className="h-3.5 w-3.5 text-sky-400" />
              <span>{isRtl ? `التجربة الأولى للمساحة (${snap.trialOfferCredits} رصيداً)` : `One-Time Workspace Trial (${snap.trialOfferCredits} Credits)`}</span>
            </h4>
            <span className="text-[10px] font-mono text-slate-400">{snap.trialOfferDays}d</span>
          </div>
          <p className="text-[11px] text-slate-400">
            {isRtl
              ? 'تُمنح مرة واحدة فقط لهذا المعرّف الدائم ولا تتكرر عند إعادة ربط البوت.'
              : 'Granted once per permanent workspaceId. Never repeats if you disconnect or reinstall the bot.'}
          </p>
          <button
            type="button"
            disabled={!snap.isBillingOwner || snap.trialClaimed || busyKey !== null}
            onClick={() =>
              void callEconomy(
                'claim_workspace_trial',
                { action: 'claim_workspace_trial' },
                isRtl ? 'تم تفعيل 50 رصيداً تجريبياً لهذه المساحة لمدة 14 يوماً!' : 'Claimed 50 Workspace Trial Credits (14 days)!'
              )
            }
            className="w-full rounded-lg bg-sky-600 hover:bg-sky-500 disabled:bg-slate-800 disabled:text-slate-500 py-2 text-xs font-bold text-white"
          >
            {snap.trialClaimed
              ? isRtl
                ? 'تم استخدام التجربة الأولى'
                : 'Workspace Trial Already Claimed'
              : isRtl
                ? `تفعيل ${snap.trialOfferCredits} رصيداً تجريبياً`
                : `Claim ${snap.trialOfferCredits} Trial Credits`}
          </button>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              <span>{isRtl ? `تجربة Pro Studio (${snap.proStudioTrialDays} أيام)` : `Pro Studio Trial (${snap.proStudioTrialDays} days)`}</span>
            </h4>
            <span className="text-[10px] font-mono text-amber-300">{snap.proStudioTrialCostCredits} Credits</span>
          </div>
          {snap.proTrial ? (
            <div className="space-y-2 text-[11px]">
              <div className="text-emerald-300 font-semibold">
                {isRtl
                  ? `مفعّلة حتى ${snap.proTrial.expiresAt.slice(0, 10)}`
                  : `Active until ${snap.proTrial.expiresAt.slice(0, 10)}`}
              </div>
              <div className="grid grid-cols-3 gap-2 font-mono text-[10px]">
                <div className="rounded border border-slate-800 bg-slate-900/60 p-1.5 text-center">
                  <div className="text-slate-400">{isRtl ? 'مجدول' : 'Posts'}</div>
                  <div className="text-white">{snap.proTrial.scheduledPostsUsed}/{snap.proTrial.scheduledPostsLimit}</div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/60 p-1.5 text-center">
                  <div className="text-slate-400">{isRtl ? 'تقارير' : 'Reports'}</div>
                  <div className="text-white">{snap.proTrial.advancedReportsUsed}/{snap.proTrial.advancedReportsLimit}</div>
                </div>
                <div className="rounded border border-slate-800 bg-slate-900/60 p-1.5 text-center">
                  <div className="text-slate-400">{isRtl ? 'أتمتة' : 'Auto'}</div>
                  <div className="text-white">{snap.proTrial.automationRunsUsed}/{snap.proTrial.automationRunsLimit}</div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <p className="text-[11px] text-slate-400">
                {isRtl
                  ? '3 منشورات مجدولة، تقريران متقدمان، 5 أتمتة. عند الانتهاء تبقى بياناتك محفوظة.'
                  : 'Includes 3 scheduled posts, 2 advanced reports, 5 automations. Data is preserved on expiry.'}
              </p>
              <button
                type="button"
                disabled={!snap.isBillingOwner || busyKey !== null || snap.wallet.totalBalance < snap.proStudioTrialCostCredits}
                onClick={() =>
                  void callEconomy(
                    'activate_workspace_pro_trial',
                    { action: 'activate_workspace_pro_trial' },
                    isRtl ? 'تم تفعيل تجربة Pro Studio لمدة 7 أيام!' : 'Pro Studio Trial activated for 7 days!'
                  )
                }
                className="w-full rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 py-2 text-xs font-bold text-slate-950"
              >
                {isRtl
                  ? `تشغيل التجربة (${snap.proStudioTrialCostCredits} رصيداً)`
                  : `Activate Trial (${snap.proStudioTrialCostCredits} Credits)`}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 6 Paid Workspace Credit Operations */}
      <div className="space-y-2.5">
        <h4 className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
          <Coins className="h-3.5 w-3.5 text-emerald-400" />
          <span>{isRtl ? 'تشغيل عمليات Pro بالـ Credits (تُخصم من هذه المساحة فقط)' : 'Run Credit-Metered Studio Operations'}</span>
        </h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {Object.entries(snap.creditOperations).map(([opKey, spec]) => (
            <div key={opKey} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex flex-col justify-between gap-2">
              <div className="flex items-start justify-between gap-2">
                <span className="text-[11px] font-semibold text-white">{isRtl ? spec.labelAr : spec.labelEn}</span>
                <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-mono text-amber-300 shrink-0">
                  {spec.cost} Cr
                </span>
              </div>
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  void callEconomy(
                    `wsop:${opKey}`,
                    { action: 'run_workspace_credit_op', operation: opKey },
                    isRtl ? `تم تنفيذ العملية: ${spec.labelAr}` : `Executed: ${spec.labelEn}`
                  )
                }
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:border-emerald-500/50 py-1.5 text-[11px] font-semibold text-slate-200 disabled:opacity-50"
              >
                <Play className="h-3 w-3 text-emerald-400" />
                <span>{isRtl ? 'تنفيذ' : 'Run Now'}</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Recurring Workspace Referral Tracker + Promo Post Campaign */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Recurring Referrals */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            <span>{isRtl ? 'إحالات المساحة التراكمية (5 ← 100 رصيد)' : 'Recurring Workspace Referrals (5 → 100 Credits)'}</span>
          </h4>
          <p className="text-[11px] text-slate-400">
            {isRtl
              ? `كل ${snap.referrals.requiredPerCycle} أعضاء مؤهلين وموثقين في هذه المساحة يمنحون ${snap.referrals.rewardCreditsPerCycle} رصيداً (صالح ${snap.referrals.validityDays} يوماً). الفائض محفوظ للدورة التالية.`
              : `Every ${snap.referrals.requiredPerCycle} verified active members grants ${snap.referrals.rewardCreditsPerCycle} Credits (${snap.referrals.validityDays}d validity). Overflow stays saved for the next cycle.`}
          </p>
          <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 text-center">
              <div className="text-[10px] text-slate-400">{isRtl ? 'مؤهل' : 'Qualified'}</div>
              <div className="text-white font-bold">{snap.referrals.qualifiedTotal}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 text-center">
              <div className="text-[10px] text-slate-400">{isRtl ? 'محفوظ' : 'Carryover'}</div>
              <div className="text-amber-300 font-bold">{snap.referrals.carryoverCount}/{snap.referrals.requiredPerCycle}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-2 text-center">
              <div className="text-[10px] text-slate-400">{isRtl ? 'مكتسب' : 'Earned'}</div>
              <div className="text-emerald-300 font-bold">{snap.referrals.creditsEarnedTotal}</div>
            </div>
          </div>
        </div>

        {/* Owner Promo Post Campaign */}
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
              <Megaphone className="h-3.5 w-3.5 text-emerald-400" />
              <span>{isRtl ? `حملة المنشور الترويجي (${snap.promoCampaign.rewardCredits} رصيداً)` : `Promo Post Campaign (${snap.promoCampaign.rewardCredits} Credits)`}</span>
            </h4>
            <span className="text-[10px] font-mono text-slate-400">1 / {snap.promoCampaign.cooldownDays}d</span>
          </div>
          <p className="text-[11px] text-slate-400">
            {isRtl
              ? `انشر منشوراً عاماً يحتوي رابط التتبع الخاص بالمساحة. لا تُمنح المكافأة إلا بعد المراجعة (صالحة ${snap.promoCampaign.validityDays} يوماً).`
              : `Publish a public post with your tracking link below. Credits are granted strictly after verification (${snap.promoCampaign.validityDays}d validity).`}
          </p>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={trackingUrl}
              className="flex-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] font-mono text-slate-300"
            />
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(trackingUrl).catch(() => {});
                setCopiedTracking(true);
                setTimeout(() => setCopiedTracking(false), 1800);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[10px] text-slate-200"
            >
              <Copy className="h-3 w-3" />
              <span>{copiedTracking ? (isRtl ? 'نُسخ!' : 'Copied!') : isRtl ? 'نسخ' : 'Copy'}</span>
            </button>
          </div>
          {snap.isBillingOwner && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const ok = await callEconomy(
                  'submit_promo_post',
                  {
                    action: 'submit_promo_post',
                    postUrl: promoUrl,
                    platform: promoPlatform,
                    campaignCode: snap.promoCampaign.campaignCode
                  },
                  isRtl ? 'تم إرسال المنشور للمراجعة (Pending Verification).' : 'Submitted for verification (Pending Review).'
                );
                if (ok) setPromoUrl('');
              }}
              className="flex flex-wrap gap-2"
            >
              <select
                value={promoPlatform}
                onChange={(e) => setPromoPlatform(e.target.value as any)}
                className="rounded-md border border-slate-800 bg-slate-900 px-2 py-1.5 text-[11px] text-white"
              >
                <option value="x">X</option>
                <option value="telegram">Telegram</option>
                <option value="discord">Discord</option>
                <option value="linkedin">LinkedIn</option>
                <option value="youtube">YouTube</option>
                <option value="other">Other</option>
              </select>
              <input
                type="url"
                required
                value={promoUrl}
                onChange={(e) => setPromoUrl(e.target.value)}
                placeholder="https://..."
                className="flex-1 min-w-[160px] rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-[11px] text-white"
              />
              <button
                type="submit"
                disabled={busyKey !== null}
                className="rounded-md bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-50"
              >
                {isRtl ? 'إرسال للمراجعة' : 'Submit'}
              </button>
            </form>
          )}
          {snap.promoCampaign.submissions.length > 0 && (() => {
            const acceptedCount = snap.promoCampaign.submissions.filter((s) => s.status === 'verified').length;
            const pendingCount = snap.promoCampaign.submissions.filter((s) => s.status === 'pending_verification').length;
            const rejectedCount = snap.promoCampaign.submissions.filter((s) => s.status === 'rejected').length;
            return (
              <div className="space-y-1.5 pt-1">
                <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                  <span className="text-emerald-300">{isRtl ? `مقبولة: ${acceptedCount}` : `Accepted: ${acceptedCount}`}</span>
                  <span className="text-amber-300">{isRtl ? `قيد المراجعة: ${pendingCount}` : `Pending: ${pendingCount}`}</span>
                  <span className="text-rose-300">{isRtl ? `مرفوضة: ${rejectedCount}` : `Rejected: ${rejectedCount}`}</span>
                </div>
                {snap.promoCampaign.submissions.slice(0, 8).map((sub) => (
                  <div key={sub.id} className="rounded-lg border border-slate-800 bg-slate-900/50 px-2.5 py-1.5 text-[10px] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-slate-300 truncate max-w-[200px]">{sub.postUrl}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-bold uppercase ${
                          sub.status === 'verified'
                            ? 'bg-emerald-950/60 text-emerald-300'
                            : sub.status === 'rejected'
                              ? 'bg-rose-950/60 text-rose-300'
                              : 'bg-amber-950/60 text-amber-300'
                        }`}
                      >
                        {sub.status.replace('_', ' ')}
                      </span>
                    </div>
                    {(sub.reviewNote || sub.reviewedAt) && (
                      <div className="text-[10px] text-slate-400">
                        {sub.reviewedAt ? `${sub.reviewedAt.slice(0, 10)} · ` : ''}
                        {sub.reviewNote || ''}
                      </div>
                    )}
                    {isPlatformAdmin && sub.status === 'pending_verification' && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <input
                          value={rejectNoteBySub[sub.id] || ''}
                          onChange={(e) => setRejectNoteBySub((m) => ({ ...m, [sub.id]: e.target.value }))}
                          placeholder={isRtl ? 'ملاحظة المراجعة/الرفض...' : 'Review/reject note...'}
                          className="flex-1 min-w-[120px] rounded border border-slate-700 bg-slate-950 px-2 py-0.5 text-[10px] text-white"
                        />
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() =>
                            void callEconomy(
                              `approve:${sub.id}`,
                              { action: 'admin_verify_promo_post', submissionId: sub.id, decision: 'approve', reviewNote: rejectNoteBySub[sub.id] || undefined },
                              'Approved & awarded 50 Workspace Promo Credits!'
                            )
                          }
                          className="rounded bg-emerald-600 px-2 py-0.5 font-semibold text-white"
                        >
                          Approve (+50)
                        </button>
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() =>
                            void callEconomy(
                              `reject:${sub.id}`,
                              { action: 'admin_verify_promo_post', submissionId: sub.id, decision: 'reject', reviewNote: rejectNoteBySub[sub.id] || undefined },
                              'Promo submission rejected.'
                            )
                          }
                          className="rounded bg-rose-700 px-2 py-0.5 font-semibold text-white"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </div>

      {/* One-Time Credit Packs Catalog (No Fake Checkout!) */}
      <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/40 p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
            {isRtl ? 'باقات شراء أرصدة للمساحة (لمرة واحدة — مقترحة)' : 'Workspace One-Time Credit Packs (Proposed)'}
          </h4>
          <span className="rounded border border-amber-500/40 bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
            {snap.whopCreditPackReadiness.anyConfigured
              ? isRtl
                ? 'تم إعداد Whop جزئياً'
                : 'Whop Partially Configured'
              : isRtl
                ? 'الشراء غير متاح — يتطلب ربط خطط Whop لمرة واحدة'
                : 'Purchase unavailable — requires Whop one-time Plan IDs'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
          {snap.creditPackCatalog.map((pack) => (
            <div key={pack.id} className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5 flex items-center justify-between">
              <span className="font-bold text-white">{pack.credits.toLocaleString()} {isRtl ? 'رصيد' : 'Credits'}</span>
              <span className="font-mono text-amber-300">${pack.proposedPriceUsd.toFixed(2)}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Workspace Transaction Ledger */}
      {snap.wallet.transactions.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-3.5 space-y-2">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            {isRtl ? 'سجل معاملات محفظة المساحة' : 'Workspace Wallet Transaction Ledger'}
          </h4>
          <div className="space-y-1.5 max-h-48 overflow-y-auto">
            {snap.wallet.transactions.slice(0, 12).map((tx) => (
              <div key={tx.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-slate-800/60 last:border-0 pb-1.5">
                <div className="min-w-0">
                  <div className="text-slate-200 truncate">{tx.relatedAction || tx.source}</div>
                  <div className="text-[10px] font-mono text-slate-500">
                    {tx.creditCategory || tx.source} · {tx.createdAt.slice(0, 10)}
                    {tx.expiresAt ? ` · exp ${tx.expiresAt.slice(0, 10)}` : ''}
                  </div>
                </div>
                <span className={`font-mono font-bold ${tx.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
