'use client';

import React, { useState } from 'react';
import { translations } from '@/lib/i18n';
import { CommunityOutcomeAnalytics } from '@/lib/services/analytics';
import { AgentKitWorkflow, Community, User, Language, PlanEntitlements, UserRole } from '@/lib/types';
import Image from 'next/image';
import { BarChart3, Bot, Users, HeartHandshake, Play, Shield, Clock, TrendingUp, Lock } from 'lucide-react';

interface OwnerAnalyticsSectionProps {
  analytics: CommunityOutcomeAnalytics;
  analyticsRestricted?: boolean;
  recoveryCandidates: any[];
  agentKits: AgentKitWorkflow[];
  community: Community;
  currentUser: User;
  currentUserRole?: UserRole;
  entitlements?: PlanEntitlements | null;
  activeScopeKey?: string;
  lang: Language;
  onRefresh: () => void;
}

export const OwnerAnalyticsSection: React.FC<OwnerAnalyticsSectionProps> = ({
  analytics,
  analyticsRestricted = false,
  recoveryCandidates,
  agentKits,
  community,
  currentUser,
  currentUserRole = 'member',
  entitlements,
  activeScopeKey = '',
  lang,
  onRefresh
}) => {
  const t = translations[lang];
  const isAr = lang === 'ar';
  const isStaffOrOwner =
    ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'].includes(currentUserRole) ||
    community.ownerId === currentUser.id;
  const hasAdvancedAnalytics = entitlements ? Boolean(entitlements.advancedAnalytics) : !analyticsRestricted;
  const hasAdvancedAutomations = Boolean(entitlements?.advancedAutomations);

  const [activeSubTab, setActiveSubTab] = useState<'analytics' | 'recovery' | 'agentKits'>('analytics');
  const [executingAgentId, setExecutingAgentId] = useState<string | null>(null);
  const [sendingRecoveryId, setSendingRecoveryId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  if (!isStaffOrOwner) {
    return (
      <div dir={isAr ? 'rtl' : 'ltr'} className="rounded-xl border border-amber-500/30 bg-amber-950/20 p-6 text-center space-y-2">
        <Lock className="h-6 w-6 text-amber-400 mx-auto" />
        <h3 className="text-sm font-bold text-amber-300">
          {isAr ? 'لوحة التحليلات متاحة لصاحب المجموعة والمشرفين فقط' : 'Owner & Staff Analytics Only'}
        </h3>
        <p className="text-xs text-slate-400">
          {isAr
            ? 'يمكنك متابعة مهامك وطلباتك ومساهماتك الموثقة من مساحة العضو.'
            : 'Track your personal requests, tasks, and verified outcomes from your Member Space.'}
        </p>
      </div>
    );
  }

  const handleRunAgentKit = async (agentKitId: string) => {
    setExecutingAgentId(agentKitId);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'execute_agent_kit',
          payload: {
            agentKitId,
            ...(activeScopeKey ? { scopeKey: activeScopeKey } : {}),
            outcomeDesc: 'Trigger evaluated: processed active records with human-in-the-loop audit.'
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isAr ? 'تعذر تشغيل سير العمل.' : 'Failed to execute workflow kit.') });
        return;
      }
      setFeedback({
        type: 'success',
        text: isAr
          ? 'تم تقييم وتشغيل سير العمل وتحديث سجل التدقيق.'
          : 'Automation workflow evaluated and audit log updated.'
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || (isAr ? 'خطأ شبكة أثناء تشغيل سير العمل.' : 'Network error running workflow kit.') });
    } finally {
      setExecutingAgentId(null);
    }
  };

  const handleSendRecoveryPrompt = async (targetUserId: string, targetName: string) => {
    setSendingRecoveryId(targetUserId);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'send_recovery_prompt',
          payload: {
            communityId: community.id,
            ...(activeScopeKey ? { scopeKey: activeScopeKey } : {}),
            targetUserId
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.error || (isAr ? 'تعذر إرسال دعوة استعادة التفاعل.' : 'Failed to send re-engagement prompt.') });
        return;
      }
      setFeedback({
        type: 'success',
        text: isAr
          ? `تم إرسال دعوة تفاعل لطيفة وإشعار بالموارد المفتوحة إلى ${targetName}.`
          : `Sent gentle re-engagement invitation and open resource notification to ${targetName}.`
      });
      onRefresh();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || (isAr ? 'خطأ شبكة أثناء إرسال الدعوة.' : 'Network error sending recovery prompt.') });
    } finally {
      setSendingRecoveryId(null);
    }
  };

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="space-y-6">
      {feedback && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="text-slate-400 hover:text-white px-1">✕</button>
        </div>
      )}

      {/* Subnav */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-3">
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setActiveSubTab('analytics')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'analytics' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isAr ? 'تحليلات النتائج' : 'Outcome Analytics (Owner-4)'}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('recovery')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'recovery' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isAr ? `استعادة تفاعل الأعضاء (${recoveryCandidates.length})` : `Member Recovery (Owner-6) (${recoveryCandidates.length})`}
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('agentKits')}
            className={`pb-2 transition-colors ${
              activeSubTab === 'agentKits' ? 'border-b-2 border-indigo-500 text-indigo-400' : 'text-slate-400 hover:text-white'
            }`}
          >
            {isAr ? `أتمتة سير العمل (${agentKits.length})` : `Community Agent Kits (Owner-8) (${agentKits.length})`}
          </button>
        </div>
      </div>

      {/* SubTab 1: Outcome Analytics */}
      {activeSubTab === 'analytics' && (
        <div className="space-y-6">
          <p className="text-xs text-slate-400">
            {isAr
              ? 'أرقام حقيقية 100%: يُحسب كل مؤشر ديناميكياً من العمليات المسجلة في قاعدة البيانات دون أي أرقام وهمية.'
              : 'Zero fake numbers. Every metric is computed dynamically from persisted transactions, avoiding opaque global scoreboards.'}
          </p>

          {/* Metric Grids */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <span className="text-[11px] text-slate-400 block mb-1">
                {isAr ? 'معدل مطابقة العروض' : 'Offer Match Rate'}
              </span>
              <span className="text-2xl font-bold font-mono text-white tabular-nums">
                {analytics.totalRequests > 0
                  ? Math.round((analytics.requestsWithOffers / analytics.totalRequests) * 100)
                  : 0}
                %
              </span>
              <span className="text-[11px] text-slate-500 block mt-1">
                {isAr
                  ? `${analytics.requestsWithOffers} من ${analytics.totalRequests} طلب`
                  : `${analytics.requestsWithOffers} of ${analytics.totalRequests} requests`}
              </span>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <span className="text-[11px] text-slate-400 block mb-1">
                {isAr ? 'نسبة إنجاز المهام' : 'Task Completion Rate'}
              </span>
              <span className="text-2xl font-bold font-mono text-indigo-400 tabular-nums">
                {analytics.tasksAssigned > 0
                  ? Math.round((analytics.tasksCompleted / analytics.tasksAssigned) * 100)
                  : 0}
                %
              </span>
              <span className="text-[11px] text-slate-500 block mt-1">
                {isAr
                  ? `${analytics.tasksCompleted} من ${analytics.tasksAssigned} مخرجات`
                  : `${analytics.tasksCompleted} of ${analytics.tasksAssigned} deliverables`}
              </span>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <span className="text-[11px] text-slate-400 block mb-1">
                {isAr ? 'متوسط سرعة الاستجابة' : 'Response Time (Avg)'}
              </span>
              <span className="text-2xl font-bold font-mono text-sky-400 tabular-nums">
                {hasAdvancedAnalytics ? `${analytics.avgHoursToFirstOffer}h` : 'Pro'}
              </span>
              <span className="text-[11px] text-slate-500 block mt-1">
                {hasAdvancedAnalytics
                  ? isAr
                    ? 'من نشر الطلب لأول عرض'
                    : 'From NeedSignal to first offer'
                  : isAr
                    ? 'تحليلات زمن الاستجابة في Pro'
                    : 'Pro SLA response metrics'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <span className="text-[11px] text-slate-400 block mb-1">
                {isAr ? 'قائمة انتظار المراجعة' : 'Review Backlog'}
              </span>
              <span className="text-2xl font-bold font-mono text-amber-400 tabular-nums">
                {analytics.reviewBacklog}
              </span>
              <span className="text-[11px] text-slate-500 block mt-1">
                {isAr ? 'مساهمات بانتظار التدقيق' : 'Submissions awaiting audit'}
              </span>
            </div>
          </div>

          {!hasAdvancedAnalytics ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-5 flex items-start gap-3 text-xs text-amber-200">
              <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {isAr ? 'التحليلات المتقدمة واستعادة الأعضاء تتطلب باقة Community Pro' : 'Deep Analytics, Link Attribution & Recovery Insights Require Community Pro'}
                </div>
                <p className="text-amber-200/80">
                  {isAr
                    ? 'يتم عرض المؤشرات التشغيلية الأساسية مجاناً، بينما تخضع تحليلات التصنيفات وأداء الروابط واستعادة التفاعل وتصدير CSV للترقية إلى Pro عبر الخادم.'
                    : 'Core operational counters remain available on Free. Category breakdowns, link funnel attribution, response SLA averages, recovery outreach, and CSV exports are server-enforced for Community Pro.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Category Breakdown */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  {isAr ? 'حجم المساهمات حسب التصنيف' : 'Contribution Category Volume'}
                </h4>
                <div className="space-y-2">
                  {analytics.categoryBreakdown.map((cat) => (
                    <div key={cat.categoryId} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-800/60">
                      <span className="text-slate-300">{cat.name}</span>
                      <span className="font-mono text-indigo-400 font-semibold tabular-nums">
                        {cat.count} {isAr ? 'سجل' : 'records'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Link System Aggregations */}
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  {isAr ? 'أداء روابط الإجراءات التراكمي' : 'Community Links Cumulative Attribution'}
                </h4>
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded bg-slate-950/40">
                    <span className="text-slate-500 text-[11px] block">
                      {isAr ? 'إجمالي الزيارات الواردة' : 'Total Inbound Visits'}
                    </span>
                    <span className="text-lg font-bold font-mono text-white tabular-nums">{analytics.linkTotals.visits}</span>
                  </div>
                  <div className="p-3 rounded bg-slate-950/40">
                    <span className="text-slate-500 text-[11px] block">
                      {isAr ? 'بدء الإجراءات' : 'Action Initiations'}
                    </span>
                    <span className="text-lg font-bold font-mono text-slate-300 tabular-nums">{analytics.linkTotals.starts}</span>
                  </div>
                  <div className="p-3 rounded bg-slate-950/40">
                    <span className="text-slate-500 text-[11px] block">
                      {isAr ? 'الإرسالات المكتملة' : 'Form Submissions'}
                    </span>
                    <span className="text-lg font-bold font-mono text-indigo-400 tabular-nums">{analytics.linkTotals.submissions}</span>
                  </div>
                  <div className="p-3 rounded bg-slate-950/40">
                    <span className="text-slate-500 text-[11px] block">
                      {isAr ? 'النتائج المعتمدة' : 'Verified Results'}
                    </span>
                    <span className="text-lg font-bold font-mono text-emerald-400 tabular-nums">{analytics.linkTotals.verifiedOutcomes}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SubTab 2: Member Recovery */}
      {activeSubTab === 'recovery' && (
        <div className="space-y-4">
          {!hasAdvancedAnalytics ? (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-5 flex items-start gap-3 text-xs text-amber-200">
              <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-bold">
                  {isAr ? 'استعادة تفاعل الأعضاء متاحة في Community Pro' : 'Member Recovery Insights Require Community Pro'}
                </div>
                <p className="text-amber-200/80">
                  {isAr
                    ? 'مؤشرات الأعضاء الأقل تفاعلاً وإرسال دعوات الاستعادة متاحة حصرياً لأصحاب باقة Pro.'
                    : 'Privacy-respecting re-engagement detection and recovery prompts are enabled on Community Pro.'}
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="rounded-lg border border-slate-800 bg-slate-900/30 p-4">
                <h4 className="text-xs font-bold text-white mb-1">
                  {isAr ? 'مؤشرات التفاعل المحترمة للخصوصية' : 'Privacy-Respecting Engagement Signals (Owner-6)'}
                </h4>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {isAr
                    ? 'يرصد الأعضاء ذوي التفاعل المنخفض بناءً على التفاعلات المصرح بها داخل المنصة فقط، لتمكين المالك من إرسال دعوة لطيفة للدعم دون أي تجسس.'
                    : 'Detects members with decreasing activity using only authorized on-platform interactions. Enables community owners to offer targeted support without intrusive surveillance.'}
                </p>
              </div>

              <div className="space-y-3">
            {recoveryCandidates.map((cand, idx) => (
              <div key={idx} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="relative h-10 w-10 overflow-hidden rounded-full border border-slate-700 bg-slate-800 shrink-0">
                    <Image
                      src={cand.user?.avatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&h=256&q=80'}
                      alt={cand.user?.name || 'User Avatar'}
                      fill
                      sizes="40px"
                      className="object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div>
                    <span className="text-xs font-bold text-white block">
                      {cand.user?.name}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {isAr ? 'الدور:' : 'Role:'} {cand.role} · {isAr ? 'آخر نشاط:' : 'Last Active:'}{' '}
                      {new Date(cand.lastActive).toLocaleDateString()}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-4 text-xs font-mono">
                  <div className={isAr ? 'text-left' : 'text-right'}>
                    <span className="text-slate-400 text-[11px] block">
                      {isAr ? 'المساهمات' : 'Contributions'}
                    </span>
                    <span className="text-white">
                      {cand.totalContributions} {isAr ? 'موثقة' : 'verified'}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!cand.user?.id || sendingRecoveryId === cand.user?.id}
                    onClick={() => cand.user?.id && handleSendRecoveryPrompt(cand.user.id, cand.user.name || 'member')}
                    className="flex items-center gap-1.5 rounded-md border border-indigo-700 bg-indigo-950/40 px-3 py-1.5 text-xs font-semibold text-indigo-300 hover:bg-indigo-900/60 disabled:opacity-50"
                  >
                    <HeartHandshake className="h-3.5 w-3.5" />
                    <span>
                      {sendingRecoveryId === cand.user?.id
                        ? isAr ? 'جارٍ الإرسال...' : 'Sending...'
                        : isAr ? 'إرسال دعوة استعادة تفاعل' : 'Send Re-engagement Prompt'}
                    </span>
                  </button>
                </div>
              </div>
            ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* SubTab 3: Community Agent Kits */}
      {activeSubTab === 'agentKits' && (
        <div className="space-y-4">
          {!hasAdvancedAutomations && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 flex items-start gap-3 text-xs text-amber-200">
              <Lock className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              <span>
                {isAr
                  ? 'تشغيل حزم الأتمتة التلقائية يتطلب باقة Community Pro.'
                  : 'Running Community Agent automation kits is server-gated to Community Pro.'}
              </span>
            </div>
          )}
          <div className="rounded-lg border border-slate-800 bg-slate-900/30 p-4">
            <h4 className="text-xs font-bold text-white mb-1">
              {isAr ? 'حزم الأتمتة وسير العمل للمجتمع' : 'Community Agent Kits & Automation Workflows (Owner-8)'}
            </h4>
            <p className="text-xs text-slate-400 leading-relaxed">
              {isAr
                ? 'قوالب سير عمل قابلة لإعادة الاستخدام لفرز الطلبات وتوزيع المراجعات ومتابعة الفعاليات، مع ضمان الرقابة البشرية المباشرة.'
                : 'Configurable, reusable workflow templates for common operations (request triage, review dispatching, event follow-ups). All agents enforce human-in-the-loop approvals.'}
            </p>
          </div>

          <div className="space-y-4">
            {agentKits.map((kit) => (
              <div key={kit.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400">
                      <Bot className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-white">
                        {lang === 'ar' && kit.nameAr ? kit.nameAr : kit.name}
                      </h4>
                      <span className="text-xs text-slate-500 font-mono">
                        {isAr ? 'المشغل:' : 'Trigger:'} {kit.trigger} · {isAr ? 'مرات التنفيذ:' : 'Executions:'} {kit.executionCount}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRunAgentKit(kit.id)}
                    disabled={executingAgentId === kit.id}
                    className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                  >
                    <Play className="h-3 w-3" />
                    <span>
                      {executingAgentId === kit.id
                        ? isAr ? 'جارٍ التقييم...' : 'Evaluating...'
                        : isAr ? 'تشغيل سير العمل' : 'Run Workflow'}
                    </span>
                  </button>
                </div>

                <div className="text-xs text-slate-300 space-y-1">
                  <div>
                    <span className="text-slate-500">{isAr ? 'الشروط:' : 'Conditions:'}</span> {kit.conditions}
                  </div>
                  <div>
                    <span className="text-slate-500">{isAr ? 'الإجراءات المسموحة:' : 'Allowed Actions:'}</span> {kit.allowedActions.join(' · ')}
                  </div>
                </div>

                {/* Action log */}
                {kit.actionLog.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1.5 text-[11px] font-mono">
                    <span className="text-slate-500 block uppercase">
                      {isAr ? 'سجل التدقيق:' : 'Audit History:'}
                    </span>
                    {kit.actionLog.slice(0, 2).map((log, idx) => (
                      <div key={idx} className="text-slate-400">
                        [{new Date(log.timestamp).toLocaleTimeString()}] {log.action} →{' '}
                        <span className="text-emerald-400">{log.outcome}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
