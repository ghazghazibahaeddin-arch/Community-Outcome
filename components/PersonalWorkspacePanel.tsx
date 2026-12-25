'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Commitment,
  CommunityEvent,
  Contribution,
  Language,
  NeedSignalRequest,
  Offer,
  OutcomePortfolioItem,
  PersonalGoal,
  PlanTask,
  ReferralRecord,
  SavedItem,
  User
} from '@/lib/types';
import { PersonalActionHubSections } from './PersonalActionHubSections';
import { GrowthEngineHub } from './GrowthEngineHub';
import { PersonalEconomyPanel } from './PersonalEconomyPanel';
import { isValidHttpUrl } from '@/lib/services/validation';
import {
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FolderKanban,
  Megaphone,
  Plus,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Users
} from 'lucide-react';

interface PersonalWorkspacePanelProps {
  currentUser: User;
  personalGoals: PersonalGoal[];
  portfolioItems: OutcomePortfolioItem[];
  tasks?: PlanTask[];
  commitments?: Commitment[];
  requests?: NeedSignalRequest[];
  offers?: Offer[];
  events?: CommunityEvent[];
  contributions?: Contribution[];
  savedItems?: SavedItem[];
  lang: Language;
  onRefresh: () => void;
}

const PORTFOLIO_CATEGORIES: { value: NonNullable<OutcomePortfolioItem['category']>; en: string; ar: string }[] = [
  { value: 'project', en: 'Project', ar: 'مشروع' },
  { value: 'helped_someone', en: 'Helped Someone', ar: 'مساعدة شخص' },
  { value: 'community_contribution', en: 'Community Contribution', ar: 'مساهمة مجتمعية' },
  { value: 'event', en: 'Event', ar: 'فعالية' },
  { value: 'skill_applied', en: 'Skill Applied', ar: 'تطبيق مهارة' },
  { value: 'other', en: 'Other', ar: 'أخرى' }
];

export const PersonalWorkspacePanel: React.FC<PersonalWorkspacePanelProps> = ({
  currentUser,
  personalGoals,
  portfolioItems,
  tasks = [],
  commitments = [],
  requests = [],
  offers = [],
  events = [],
  contributions = [],
  savedItems = [],
  lang,
  onRefresh
}) => {
  const isRtl = lang === 'ar';
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Personal Goal creation form
  const [showGoalForm, setShowGoalForm] = useState(false);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalDesc, setGoalDesc] = useState('');
  const [goalDate, setGoalDate] = useState('');
  const [goalStepsText, setGoalStepsText] = useState('');
  const [goalNotes, setGoalNotes] = useState('');
  const [goalEvidence, setGoalEvidence] = useState('');

  // Personal Portfolio creation form
  const [showPortfolioForm, setShowPortfolioForm] = useState(false);
  const [pfTitle, setPfTitle] = useState('');
  const [pfRole, setPfRole] = useState('');
  const [pfDesc, setPfDesc] = useState('');
  const [pfCategory, setPfCategory] = useState<NonNullable<OutcomePortfolioItem['category']>>('project');
  const [pfEvidence, setPfEvidence] = useState('');
  const [pfDate, setPfDate] = useState('');
  const [pfPublic, setPfPublic] = useState(true);

  // Personal referral state
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [refStats, setRefStats] = useState({ totalLinks: 0, totalClicks: 0, totalConversions: 0 });
  const [platformRefUrl, setPlatformRefUrl] = useState('');

  const myPortfolio = portfolioItems.filter((item) => item.userId === currentUser.id);
  const activeGoals = personalGoals.filter((g) => g.status !== 'archived');

  const callDataAction = async (action: string, payload: Record<string, any>, successMsg: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, payload })
      });
      const json = (await res.json()) as any;
      if (!json.success) {
        setFeedback({ type: 'error', text: json.error || (isRtl ? 'تعذّر تنفيذ الإجراء.' : 'Action failed.') });
        return false;
      }
      setFeedback({ type: 'success', text: successMsg });
      onRefresh();
      return true;
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || (isRtl ? 'خطأ في الاتصال.' : 'Network error.') });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const loadMyReferrals = useCallback(async () => {
    try {
      const res = await fetch('/api/referrals?mine=1', { credentials: 'include', cache: 'no-store' });
      const json = (await res.json()) as any;
      if (json.success && json.data) {
        const list: ReferralRecord[] = json.data.referrals || [];
        setReferrals(list);
        setRefStats(json.data.summary || { totalLinks: 0, totalClicks: 0, totalConversions: 0 });
        const existingPlatform = list.find((r) => r.targetType === 'platform');
        if (existingPlatform && typeof window !== 'undefined') {
          setPlatformRefUrl(`${window.location.origin}/auth/signup?ref=${encodeURIComponent(existingPlatform.referralCode)}`);
        }
      }
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadMyReferrals();
  }, [loadMyReferrals]);

  const handleCopy = async (key: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2500);
      }
    } catch {
      setFeedback({ type: 'error', text: isRtl ? 'تعذّر النسخ تلقائياً.' : 'Clipboard copy unavailable.' });
    }
  };

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitle.trim()) return;
    const steps = goalStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await callDataAction(
      'create_personal_goal',
      {
        title: goalTitle.trim(),
        description: goalDesc.trim() || undefined,
        targetDate: goalDate || undefined,
        steps,
        notes: goalNotes.trim() || undefined,
        evidenceUrl: goalEvidence.trim() || undefined
      },
      isRtl ? 'تم إنشاء الهدف الشخصي!' : 'Personal goal created!'
    );
    if (ok) {
      setGoalTitle('');
      setGoalDesc('');
      setGoalDate('');
      setGoalStepsText('');
      setGoalNotes('');
      setGoalEvidence('');
      setShowGoalForm(false);
    }
  };

  const handleCreatePortfolio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pfTitle.trim()) return;
    const ok = await callDataAction(
      'create_portfolio_item',
      {
        title: pfTitle.trim(),
        roleDescription: pfRole.trim() || (isRtl ? 'إدخال شخصي' : 'Personal contributor'),
        description: pfDesc.trim() || undefined,
        category: pfCategory,
        evidenceUrl: pfEvidence.trim() || undefined,
        entryDate: pfDate || undefined,
        isPublic: pfPublic
      },
      isRtl
        ? 'تمت إضافة الإنجاز (إدخال شخصي — غير موثق بعد من مجتمع).'
        : 'Portfolio item added (Personal Entry — not community-verified).'
    );
    if (ok) {
      setPfTitle('');
      setPfRole('');
      setPfDesc('');
      setPfEvidence('');
      setPfDate('');
      setPfPublic(true);
      setShowPortfolioForm(false);
    }
  };

  const handleGenerateReferral = async (targetType: 'platform' | 'passport') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/referrals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          targetType,
          targetId: targetType === 'passport' ? currentUser.id : 'platform'
        })
      });
      const json = (await res.json()) as any;
      if (!json.success) {
        setFeedback({ type: 'error', text: json.error || (isRtl ? 'تعذّر إنشاء رابط الدعوة.' : 'Failed to create referral link.') });
        return;
      }
      const shareUrl: string = json.data?.shareUrl || '';
      if (targetType === 'platform' && shareUrl) {
        setPlatformRefUrl(shareUrl);
      }
      if (shareUrl) {
        await handleCopy(targetType === 'platform' ? 'ref_platform' : 'ref_passport', shareUrl);
      }
      setFeedback({
        type: 'success',
        text: isRtl ? 'تم إنشاء رابط الإحالة المجاني ونسخه!' : 'Free referral link created & copied!'
      });
      await loadMyReferrals();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Error' });
    } finally {
      setBusy(false);
    }
  };

  const passportUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/p/${encodeURIComponent(currentUser.id)}`
      : `/p/${encodeURIComponent(currentUser.id)}`;

  const ownerInvitePitch = isRtl
    ? `مرحباً! أستخدم Community OS لبناء جواز مساهماتي وأهدافي مجاناً. هل فكرت بربط مجموعتنا على Telegram أو خادم Discord بالبوت لتنظيم طلبات المساعدة والمهام والتحديات والفعاليات بمكان واحد؟\n${platformRefUrl || (typeof window !== 'undefined' ? window.location.origin : '')}`
    : `Hey! I'm using Community OS to track my goals and verified contributions for free. Have you considered connecting our Telegram group or Discord server to organize help requests, tasks, challenges, and events in one place?\n${platformRefUrl || (typeof window !== 'undefined' ? window.location.origin : '')}`;

  return (
    <div className="space-y-6">
      {/* Zero-Community Free Promise Banner */}
      <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-r from-emerald-950/30 via-slate-900/60 to-indigo-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{isRtl ? 'مجاني للأعضاء دائماً — يعمل بدون مجتمع' : 'Always Free for Members — Works with 0 Communities'}</span>
          </div>
          <h2 className="text-base sm:text-lg font-bold text-white">
            {isRtl ? 'مساحتي الشخصية وأهدافي ومحفظة إنجازاتي' : 'Personal Goals, Outcome Portfolio & Growth Hub'}
          </h2>
          <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">
            {isRtl
              ? 'نظّم أهدافك الشخصية، وثّق أعمالك كـ «إدخال شخصي» منفصل بوضوح عن السجلات «الموثقة»، وشارك جوازك أو اقترح المنصة لمالك مجتمعك.'
              : 'Track personal goals, build your portfolio with honest Personal Entry vs Verified badges, share your passport, and invite friends or community owners.'}
          </p>
        </div>
        <Link
          href={`/p/${encodeURIComponent(currentUser.id)}`}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 hover:bg-indigo-600/35 px-3.5 py-2 text-xs font-semibold text-indigo-200 whitespace-nowrap shrink-0"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{isRtl ? 'معاينة جوازي العام' : 'Open Public Passport'}</span>
        </Link>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="px-2">✕</button>
        </div>
      )}

      {/* PERSONAL VALUE & ORGANIC GROWTH ENGINE */}
      <GrowthEngineHub
        currentUser={currentUser}
        lang={lang}
        onRefreshParent={onRefresh}
      />

      {/* PERSONAL LIMITS, CREDITS WALLET & REFERRAL REWARDS */}
      <PersonalEconomyPanel
        lang={lang}
        currentUserId={currentUser.id}
      />

      {/* SECTION 1: PERSONAL GOALS */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white">
              {isRtl ? `أهدافي الشخصية (${activeGoals.length})` : `Personal Goals (${activeGoals.length})`}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowGoalForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showGoalForm ? (isRtl ? 'إغلاق' : 'Close') : isRtl ? 'هدف جديد' : 'New Goal'}</span>
          </button>
        </div>

        {showGoalForm && (
          <form onSubmit={handleCreateGoal} className="rounded-xl border border-slate-700/80 bg-slate-950/80 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">{isRtl ? 'عنوان الهدف *' : 'Goal Title *'}</label>
                <input
                  required
                  value={goalTitle}
                  onChange={(e) => setGoalTitle(e.target.value)}
                  placeholder={isRtl ? 'مثال: إطلاق أول مشروع مفتوح المصدر' : 'e.g. Ship my first open-source tool'}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-slate-300">{isRtl ? 'التاريخ المستهدف' : 'Target Date'}</label>
                <input
                  type="date"
                  value={goalDate}
                  onChange={(e) => setGoalDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300">{isRtl ? 'الوصف' : 'Description'}</label>
              <textarea
                rows={2}
                value={goalDesc}
                onChange={(e) => setGoalDesc(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-300">
                {isRtl ? 'الخطوات (خطوة في كل سطر)' : 'Steps (one per line)'}
              </label>
              <textarea
                rows={3}
                value={goalStepsText}
                onChange={(e) => setGoalStepsText(e.target.value)}
                placeholder={isRtl ? 'تصميم المعمارية\nبناء النسخة الأولى\nنشر رابط المعاينة' : 'Draft scope\nBuild MVP\nShare public link'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                value={goalNotes}
                onChange={(e) => setGoalNotes(e.target.value)}
                placeholder={isRtl ? 'ملاحظات اختيارية' : 'Optional notes'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                value={goalEvidence}
                onChange={(e) => setGoalEvidence(e.target.value)}
                placeholder={isRtl ? 'رابط دليل https://...' : 'Evidence URL https://...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
            >
              {isRtl ? 'حفظ الهدف' : 'Save Personal Goal'}
            </button>
          </form>
        )}

        {activeGoals.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            {isRtl
              ? 'لا توجد أهداف شخصية بعد. أضف أول هدف بخطوات قابلة للتتبع الآن!'
              : 'No personal goals yet. Create your first goal with actionable steps above.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {activeGoals.map((goal) => {
              const safeEv = goal.evidenceUrl && isValidHttpUrl(goal.evidenceUrl) ? goal.evidenceUrl : null;
              return (
                <div key={goal.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-xs font-bold text-white truncate">{goal.title}</h4>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            goal.status === 'completed'
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300'
                          }`}
                        >
                          {goal.progressPct}%
                        </span>
                      </div>
                      {goal.targetDate && (
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          {isRtl ? 'الموعد:' : 'Target:'} {goal.targetDate}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        callDataAction('delete_personal_goal', { goalId: goal.id }, isRtl ? 'تم حذف الهدف.' : 'Goal deleted.')
                      }
                      className="text-slate-500 hover:text-rose-400 p-1"
                      title={isRtl ? 'حذف الهدف' : 'Delete goal'}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {goal.description && <p className="text-[11px] text-slate-400">{goal.description}</p>}

                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${goal.status === 'completed' ? 'bg-emerald-400' : 'bg-indigo-500'}`}
                      style={{ width: `${goal.progressPct}%` }}
                    />
                  </div>

                  {goal.steps.length > 0 && (
                    <ul className="space-y-1.5">
                      {goal.steps.map((step) => (
                        <li key={step.id}>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              callDataAction(
                                'toggle_personal_goal_step',
                                { goalId: goal.id, stepId: step.id, done: !step.done },
                                step.done
                                  ? isRtl ? 'تم إلغاء تحديد الخطوة.' : 'Step unchecked.'
                                  : isRtl ? 'تم إنجاز الخطوة!' : 'Step completed!'
                              )
                            }
                            className="flex items-center gap-2 text-start text-[11px] text-slate-300 hover:text-white w-full"
                          >
                            {step.done ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="h-3.5 w-3.5 text-slate-600 shrink-0" />
                            )}
                            <span className={step.done ? 'line-through text-slate-500' : ''}>{step.title}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                    {safeEv ? (
                      <a
                        href={safeEv}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] font-mono text-indigo-400 hover:underline flex items-center gap-1"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>{isRtl ? 'رابط الدليل' : 'Evidence'}</span>
                      </a>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        callDataAction(
                          'update_personal_goal',
                          { goalId: goal.id, status: goal.status === 'completed' ? 'active' : 'completed' },
                          goal.status === 'completed'
                            ? isRtl ? 'تمت إعادة فتح الهدف.' : 'Goal reopened.'
                            : isRtl ? 'أحسنت! تم إكمال الهدف.' : 'Goal marked complete!'
                        )
                      }
                      className="text-[10px] font-semibold text-emerald-300 hover:text-emerald-200"
                    >
                      {goal.status === 'completed'
                        ? isRtl ? 'إعادة فتح' : 'Reopen'
                        : isRtl ? 'تعيين كمكتمل' : 'Mark Completed'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 2: PERSONAL OUTCOME PORTFOLIO (Honest Personal Entry vs Verified) */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-amber-400" />
              <span>{isRtl ? `محفظة إنجازاتي (${myPortfolio.length})` : `Outcome Portfolio (${myPortfolio.length})`}</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              {isRtl
                ? 'الإدخالات الشخصية تُوسم بوضوح كـ «إدخال شخصي» ولا تحصل على شارة «موثق» إلا بمراجعة مجتمع.'
                : 'Self-entered items are strictly labeled Personal Entry — only community-reviewed records carry the Verified badge.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPortfolioForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{showPortfolioForm ? (isRtl ? 'إغلاق' : 'Close') : isRtl ? 'إضافة إنجاز شخصي' : 'Add Personal Entry'}</span>
          </button>
        </div>

        {showPortfolioForm && (
          <form onSubmit={handleCreatePortfolio} className="rounded-xl border border-slate-700/80 bg-slate-950/80 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                value={pfTitle}
                onChange={(e) => setPfTitle(e.target.value)}
                placeholder={isRtl ? 'عنوان الإنجاز *' : 'Title *'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <input
                value={pfRole}
                onChange={(e) => setPfRole(e.target.value)}
                placeholder={isRtl ? 'دورك أو ملخص النتيجة' : 'Your role / result summary'}
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <textarea
              rows={2}
              value={pfDesc}
              onChange={(e) => setPfDesc(e.target.value)}
              placeholder={isRtl ? 'تفاصيل الإنجاز (اختياري)' : 'Description (optional)'}
              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={pfCategory}
                onChange={(e) => setPfCategory(e.target.value as any)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              >
                {PORTFOLIO_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>{isRtl ? c.ar : c.en}</option>
                ))}
              </select>
              <input
                type="date"
                value={pfDate}
                onChange={(e) => setPfDate(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <input
                type="url"
                value={pfEvidence}
                onChange={(e) => setPfEvidence(e.target.value)}
                placeholder={isRtl ? 'رابط إثبات https://...' : 'Evidence URL https://...'}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={pfPublic} onChange={(e) => setPfPublic(e.target.checked)} />
                <span>{isRtl ? 'إظهار في جواز السفر العام' : 'Show on public passport'}</span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white"
              >
                {isRtl ? 'حفظ كإدخال شخصي' : 'Save as Personal Entry'}
              </button>
            </div>
          </form>
        )}

        {myPortfolio.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            {isRtl
              ? 'محفظتك فارغة حالياً. أضف مشاريعك أو مساعداتك لإظهارها في جواز سفرك.'
              : 'No portfolio items yet. Add personal projects or help records to showcase on your passport.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {myPortfolio.map((item) => {
              const isVerified = item.verificationStatus === 'verified';
              const statusLabel = isVerified
                ? isRtl ? 'موثق' : 'Verified'
                : item.verificationStatus === 'submitted'
                ? isRtl ? 'قيد المراجعة' : 'Submitted'
                : item.verificationStatus === 'rejected'
                ? isRtl ? 'مرفوض' : 'Rejected'
                : isRtl ? 'إدخال شخصي' : 'Personal Entry';
              const safeEv = item.evidenceUrl && isValidHttpUrl(item.evidenceUrl) ? item.evidenceUrl : null;
              return (
                <div key={item.id} className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-white truncate">{item.title}</h4>
                      <div className="text-[11px] text-slate-400">{item.roleDescription}</div>
                    </div>
                    <span
                      className={`text-[10px] font-mono px-2 py-0.5 rounded border shrink-0 flex items-center gap-1 ${
                        isVerified
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      }`}
                    >
                      {isVerified && <ShieldCheck className="h-3 w-3" />}
                      <span>{statusLabel}</span>
                    </span>
                  </div>
                  {item.description && <p className="text-[11px] text-slate-400 line-clamp-2">{item.description}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[10px]">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          callDataAction(
                            'update_portfolio_item',
                            { itemId: item.id, isPublic: !item.isPublic },
                            item.isPublic
                              ? isRtl ? 'تم تحويل الإنجاز إلى خاص.' : 'Marked private.'
                              : isRtl ? 'تم نشر الإنجاز في الجواز العام.' : 'Made public on passport.'
                          )
                        }
                        className="flex items-center gap-1 text-slate-300 hover:text-white"
                      >
                        {item.isPublic ? <Eye className="h-3 w-3 text-emerald-400" /> : <EyeOff className="h-3 w-3 text-slate-500" />}
                        <span>{item.isPublic ? (isRtl ? 'عام' : 'Public') : isRtl ? 'خاص' : 'Private'}</span>
                      </button>
                      {safeEv && (
                        <a href={safeEv} target="_blank" rel="noopener noreferrer" className="text-indigo-400 hover:underline flex items-center gap-1">
                          <ExternalLink className="h-3 w-3" />
                          <span>{isRtl ? 'الدليل' : 'Link'}</span>
                        </a>
                      )}
                    </div>
                    {!isVerified && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          callDataAction('delete_portfolio_item', { itemId: item.id }, isRtl ? 'تم حذف الإدخال.' : 'Item deleted.')
                        }
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SECTION 3: ORGANIC GROWTH, REFERRALS & OWNER INVITE LOOP */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-sky-400" />
            <h3 className="text-sm font-bold text-white">
              {isRtl ? 'مشاركة جوازي ورابط الإحالة المجاني' : 'Share Passport & Free Referral Link'}
            </h3>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
              <div className="text-sm font-bold text-white">{refStats.totalLinks}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'الروابط' : 'Links'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
              <div className="text-sm font-bold text-sky-400">{refStats.totalClicks}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'النقرات' : 'Clicks'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950 p-2">
              <div className="text-sm font-bold text-emerald-400">{refStats.totalConversions}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'التسجيلات' : 'Signups'}</div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleCopy('passport_url', passportUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-white"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copiedKey === 'passport_url' ? (isRtl ? 'تم النسخ!' : 'Copied!') : isRtl ? 'نسخ رابط الجواز' : 'Copy Passport Link'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleGenerateReferral('platform')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-3 py-2 text-xs font-semibold text-white"
            >
              <Users className="h-3.5 w-3.5" />
              <span>{copiedKey === 'ref_platform' ? (isRtl ? 'تم النسخ!' : 'Copied!') : isRtl ? 'إنشاء ونسخ رابط دعوة' : 'Create & Copy Invite Link'}</span>
            </button>
          </div>
          {platformRefUrl && (
            <div className="text-[10px] font-mono text-slate-400 break-all rounded-lg bg-slate-950 border border-slate-800 p-2">
              {platformRefUrl}
            </div>
          )}
          {referrals.length > 0 && (
            <div className="text-[11px] text-slate-400">
              {isRtl ? `آخر كود دعوة نشط: ${referrals[0].referralCode}` : `Latest code: ${referrals[0].referralCode}`}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-indigo-500/30 bg-indigo-950/20 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white">
              {isRtl ? 'اقترح المنصة لمالك مجموعتك' : 'Suggest to Group / Server Owner'}
            </h3>
          </div>
          <p className="text-[11px] text-slate-300 leading-relaxed">
            {isRtl
              ? 'شارك هذه الرسالة الجاهزة مع مشرف مجموعة Telegram أو خادم Discord لربط المجتمع وتنظيم الطلبات والمهام والتحديات.'
              : 'Send this ready pitch to a Telegram group admin or Discord server owner to connect requests, tasks, challenges, and events.'}
          </p>
          <div className="rounded-lg border border-slate-800 bg-slate-950/80 p-3 text-[11px] text-slate-300 whitespace-pre-wrap">
            {ownerInvitePitch}
          </div>
          <button
            type="button"
            onClick={() => handleCopy('owner_pitch', ownerInvitePitch)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-semibold text-white"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>
              {copiedKey === 'owner_pitch'
                ? isRtl ? 'تم نسخ رسالة الاقتراح!' : 'Pitch Copied!'
                : isRtl ? 'نسخ رسالة الاقتراح للمالك' : 'Copy Message for Owner'}
            </span>
          </button>
        </section>
      </div>

      {/* PERSONAL ACTION HUB, PROOF CARDS, SKILL LOOP, GRANULAR PRIVACY & NOTIFICATION PREFERENCES */}
      <PersonalActionHubSections
        currentUser={currentUser}
        personalGoals={personalGoals}
        tasks={tasks}
        commitments={commitments}
        requests={requests}
        offers={offers}
        events={events}
        contributions={contributions}
        savedItems={savedItems}
        lang={lang}
        callDataAction={callDataAction}
        busy={busy}
      />
    </div>
  );
};
