'use client';

import React, { useEffect, useState } from 'react';
import {
  BadgeCriteriaType,
  ChallengeMetric,
  ChallengeMode,
  ChallengeSchedule,
  Community,
  CommunityExperienceState,
  Language,
  User
} from '@/lib/types';
import { Award, Crown, Download, Loader2, Sparkles, Trophy, Users } from 'lucide-react';

interface OwnerExperiencePanelProps {
  community: Community;
  experienceState: CommunityExperienceState | null;
  activeMembers: User[];
  isPro: boolean;
  activeScopeKey?: string;
  lang: Language;
  onRefresh: () => void;
  onOpenBilling?: () => void;
}

export const OwnerExperiencePanel: React.FC<OwnerExperiencePanelProps> = ({
  community,
  experienceState,
  activeMembers,
  isPro,
  activeScopeKey = '',
  lang,
  onRefresh,
  onOpenBilling
}) => {
  const isRtl = lang === 'ar';
  const s = experienceState?.settings;

  const [enabled, setEnabled] = useState(true);
  const [timezone, setTimezone] = useState('UTC');
  const [enableCheckIn, setEnableCheckIn] = useState(true);
  const [enableDailyQuest, setEnableDailyQuest] = useState(true);
  const [enableLeaderboard, setEnableLeaderboard] = useState(true);
  const [defaultLeaderboardOptIn, setDefaultLeaderboardOptIn] = useState(true);
  const [enableChallenges, setEnableChallenges] = useState(true);
  const [enableBadges, setEnableBadges] = useState(true);
  const [enableTeamCompetitions, setEnableTeamCompetitions] = useState(true);
  const [enableKudos, setEnableKudos] = useState(true);
  const [enableMeetSomeone, setEnableMeetSomeone] = useState(true);
  const [enableQotd, setEnableQotd] = useState(true);
  const [skillOfTheWeek, setSkillOfTheWeek] = useState('');
  const [skillOfTheWeekReason, setSkillOfTheWeekReason] = useState('');
  const [activeQotdPrompt, setActiveQotdPrompt] = useState('');
  const [activeQotdPromptAr, setActiveQotdPromptAr] = useState('');

  // Create Challenge form
  const [chlTitle, setChlTitle] = useState('');
  const [chlMode, setChlMode] = useState<ChallengeMode>('individual');
  const [chlSchedule, setChlSchedule] = useState<ChallengeSchedule>('weekly');
  const [chlMetric, setChlMetric] = useState<ChallengeMetric>('verified_contributions');
  const [chlTarget, setChlTarget] = useState(5);

  // Create Team form (Pro)
  const [teamName, setTeamName] = useState('');
  const [teamMemberIds, setTeamMemberIds] = useState<string[]>([]);

  // Custom Badge & Award (Pro)
  const [badgeTitle, setBadgeTitle] = useState('');
  const [badgeDesc, setBadgeDesc] = useState('');
  const [badgeCriteria, setBadgeCriteria] = useState<BadgeCriteriaType>('manual_award');
  const [badgeThreshold, setBadgeThreshold] = useState(5);
  const [awardMemberId, setAwardMemberId] = useState('');
  const [awardBadgeKey, setAwardBadgeKey] = useState('');

  const [busyKey, setBusyKey] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!s) return;
    const timer = setTimeout(() => {
      setEnabled(s.enabled);
      setTimezone(s.timezone || 'UTC');
      setEnableCheckIn(s.enableCheckIn);
      setEnableDailyQuest(s.enableDailyQuest);
      setEnableLeaderboard(s.enableLeaderboard);
      setDefaultLeaderboardOptIn(s.defaultLeaderboardOptIn);
      setEnableChallenges(s.enableChallenges);
      setEnableBadges(s.enableBadges);
      setEnableTeamCompetitions(s.enableTeamCompetitions);
      setEnableKudos(s.enableKudos);
      setEnableMeetSomeone(s.enableMeetSomeone);
      setEnableQotd(s.enableQotd);
      setSkillOfTheWeek(s.skillOfTheWeek || '');
      setSkillOfTheWeekReason(s.skillOfTheWeekReason || '');
      setActiveQotdPrompt(s.activeQotdPrompt || '');
      setActiveQotdPromptAr(s.activeQotdPromptAr || '');
    }, 0);
    return () => clearTimeout(timer);
  }, [s]);

  const postAction = async (key: string, action: string, payload: Record<string, any>, successMsg: string) => {
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action,
          payload: {
            communityId: community.id,
            ...(activeScopeKey ? { scopeKey: activeScopeKey } : {}),
            ...payload
          }
        })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success) {
        setFeedback({ type: 'error', text: json.error || 'Action failed' });
        return null;
      }
      setFeedback({ type: 'success', text: successMsg });
      onRefresh();
      return json.result || json;
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Network error' });
      return null;
    } finally {
      setBusyKey('');
    }
  };

  const handleSaveSettings = async () => {
    await postAction(
      'save_exp',
      'experience_owner_update_settings',
      {
        patch: {
          enabled,
          timezone,
          enableCheckIn,
          enableDailyQuest,
          enableLeaderboard,
          defaultLeaderboardOptIn,
          enableChallenges,
          enableBadges,
          enableTeamCompetitions,
          enableKudos,
          enableMeetSomeone,
          enableQotd,
          skillOfTheWeek,
          skillOfTheWeekReason,
          activeQotdPrompt,
          activeQotdPromptAr
        }
      },
      isRtl ? 'تم حفظ إعدادات تجربة المجتمع والتحديات!' : 'Experience & Gamification settings saved!'
    );
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await postAction(
      'create_chl',
      'experience_owner_create_challenge',
      {
        title: chlTitle.trim(),
        mode: chlMode,
        schedule: chlSchedule,
        metric: chlMetric,
        targetCount: chlTarget
      },
      isRtl ? 'تم إنشاء التحدي الجديد!' : 'Community challenge launched!'
    );
    if (res) setChlTitle('');
  };

  const handleCreateTeam = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await postAction(
      'create_team',
      'experience_owner_create_team',
      { name: teamName.trim(), memberIds: teamMemberIds },
      isRtl ? 'تم إنشاء الفريق بنجاح!' : 'Team created!'
    );
    if (res) {
      setTeamName('');
      setTeamMemberIds([]);
    }
  };

  const handleCreateBadge = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await postAction(
      'create_badge',
      'experience_owner_create_badge',
      {
        title: badgeTitle.trim(),
        description: badgeDesc.trim() || badgeTitle.trim(),
        criteriaType: badgeCriteria,
        threshold: badgeThreshold
      },
      isRtl ? 'تم إنشاء الشارة المخصصة!' : 'Custom badge created!'
    );
    if (res) {
      setBadgeTitle('');
      setBadgeDesc('');
    }
  };

  const handleAwardBadge = async () => {
    if (!awardMemberId || !awardBadgeKey) return;
    await postAction(
      'award_badge',
      'experience_owner_award_badge',
      { targetUserId: awardMemberId, badgeKey: awardBadgeKey },
      isRtl ? 'تم منح الشارة للعضو!' : 'Badge awarded to member!'
    );
  };

  const handleExportCsv = async () => {
    const res = await postAction(
      'export_exp',
      'experience_export_report',
      {},
      isRtl ? 'تم تجهيز تقرير الأثر وتنزيله.' : 'Experience report generated.'
    );
    if (res?.csv) {
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename || 'experience-report.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  const analytics = experienceState?.ownerAnalytics;
  const customBadges = (experienceState?.badgeCatalog || []).filter((b) => b.tierSource === 'custom_pro');

  return (
    <div className="rounded-xl border border-indigo-500/30 bg-slate-900/50 p-5 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-amber-400" />
            <span>
              {isRtl
                ? 'إدارة تجربة المجتمع، التحديات والشارات (Discover & Play)'
                : 'Community Experience, Challenges & Badges Controls'}
            </span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {isRtl
              ? 'تحكم في التوقيت، التفاعل اليومي، الخصوصية، التحديات، والشارات. تبقى شارات الأعضاء محفوظة حتى عند انتهاء Pro.'
              : 'Configure timezone schedule, daily prompts, opt-in privacy defaults, challenges, teams & badges. Member history is preserved on downgrade.'}
          </p>
        </div>

        <button
          type="button"
          disabled={busyKey === 'export_exp'}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 shrink-0"
        >
          <Download className="h-3.5 w-3.5 text-indigo-400" />
          <span>{isRtl ? 'تصدير تقرير التفاعل CSV (Pro)' : 'Export Experience CSV (Pro)'}</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-lg border px-3 py-2 text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Pro Engagement & Retention Analytics Strip */}
      {analytics && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-200 flex items-center gap-1.5">
              <Crown className="h-3.5 w-3.5 text-amber-400" />
              <span>{isRtl ? 'تحليلات التفاعل والاحتفاظ' : 'Engagement & Retention Analytics'}</span>
            </span>
            {!isPro && onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline"
              >
                {isRtl ? 'ترقية إلى Pro للتحليلات التفصيلية والتصدير' : 'Upgrade to Pro for detailed insights & CSV'}
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="rounded border border-slate-800 bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">{isRtl ? 'حضور هذا الأسبوع' : 'Weekly Check-In Members'}</div>
              <div className="text-base font-bold text-white tabular-nums">{analytics.activeCheckInMembersThisWeek}</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">{isRtl ? 'معدل السلسلة (أيام)' : 'Avg Streak (days)'}</div>
              <div className="text-base font-bold text-emerald-300 tabular-nums">{analytics.avgStreakLength}</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">{isRtl ? 'نسبة مشاركة الشكر %' : 'Kudos Participation %'}</div>
              <div className="text-base font-bold text-rose-300 tabular-nums">{analytics.kudosParticipationRatePct}%</div>
            </div>
            <div className="rounded border border-slate-800 bg-slate-900 p-2.5">
              <div className="text-[10px] text-slate-400">{isRtl ? 'درجة الاحتفاظ بالتفاعل' : 'Retention Score'}</div>
              <div className="text-base font-bold text-indigo-300 tabular-nums">{analytics.proEngagementRetentionScore}%</div>
            </div>
          </div>
        </div>
      )}

      {/* Master Toggles, Timezone, Skill & QOTD */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs">
          <div className="font-bold text-slate-200">{isRtl ? 'التفعيل والجدولة والخصوصية' : 'Toggles, Timezone & Privacy Defaults'}</div>
          <label className="block space-y-1">
            <span className="text-[11px] text-slate-400">{isRtl ? 'المنطقة الزمنية للمجتمع (IANA Timezone)' : 'Community IANA Timezone'}</span>
            <input
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              placeholder="UTC, Asia/Riyadh, Europe/London..."
              className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
          </label>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {[
              { label: isRtl ? 'تفعيل القسم بالكامل' : 'Enable Discover & Play', val: enabled, set: setEnabled },
              { label: isRtl ? 'الحضور اليومي' : 'Daily Check-In', val: enableCheckIn, set: setEnableCheckIn },
              { label: isRtl ? 'مهمة اليوم' : 'Daily Mini Quest', val: enableDailyQuest, set: setEnableDailyQuest },
              { label: isRtl ? 'لوحة الشرف' : 'Leaderboard', val: enableLeaderboard, set: setEnableLeaderboard },
              { label: isRtl ? 'ظهور افتراضي (Opt-in)' : 'Default Leaderboard Opt-In', val: defaultLeaderboardOptIn, set: setDefaultLeaderboardOptIn },
              { label: isRtl ? 'التحديات' : 'Challenges', val: enableChallenges, set: setEnableChallenges },
              { label: isRtl ? 'الشارات' : 'Badges', val: enableBadges, set: setEnableBadges },
              { label: isRtl ? 'منافسة الفرق' : 'Team vs Team', val: enableTeamCompetitions, set: setEnableTeamCompetitions },
              { label: isRtl ? 'نظام الشكر Kudos' : 'Give Kudos', val: enableKudos, set: setEnableKudos },
              { label: isRtl ? 'التعارف الأسبوعي' : 'Meet Someone', val: enableMeetSomeone, set: setEnableMeetSomeone },
              { label: isRtl ? 'سؤال اليوم' : 'Question of the Day', val: enableQotd, set: setEnableQotd }
            ].map((item, idx) => (
              <label key={idx} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input type="checkbox" checked={item.val} onChange={(e) => item.set(e.target.checked)} />
                <span>{item.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-xs">
          <div className="font-bold text-slate-200">{isRtl ? 'مهارة الأسبوع وسؤال اليوم المخصص' : 'Skill of the Week & Custom QOTD Prompt'}</div>
          <input
            type="text"
            value={skillOfTheWeek}
            onChange={(e) => setSkillOfTheWeek(e.target.value)}
            placeholder={isRtl ? 'مهارة الأسبوع (مثال: TypeScript API Design)' : 'Skill of the Week (e.g. Verification & QA)'}
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={skillOfTheWeekReason}
            onChange={(e) => setSkillOfTheWeekReason(e.target.value)}
            placeholder={isRtl ? 'سبب اختيار المهارة...' : 'Why this skill matters this week...'}
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={activeQotdPrompt}
            onChange={(e) => setActiveQotdPrompt(e.target.value)}
            placeholder={isRtl ? 'سؤال اليوم (بالإنجليزية - اختياري)' : 'Custom Question of the Day (EN - optional)'}
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          />
          <input
            type="text"
            value={activeQotdPromptAr}
            onChange={(e) => setActiveQotdPromptAr(e.target.value)}
            placeholder={isRtl ? 'سؤال اليوم (بالعربية - اختياري)' : 'Custom Question of the Day (AR - optional)'}
            className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
          />
          <button
            type="button"
            disabled={busyKey === 'save_exp'}
            onClick={handleSaveSettings}
            className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 py-2 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
          >
            {busyKey === 'save_exp' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>{isRtl ? 'حفظ إعدادات تجربة المجتمع' : 'Save Experience Settings'}</span>
          </button>
        </div>
      </div>

      {/* Challenges + Teams + Custom Badges */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        {/* Create Challenge */}
        <form onSubmit={handleCreateChallenge} className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <div className="font-bold text-white flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span>{isRtl ? 'إطلاق تحدٍ جديد' : 'Create Challenge'}</span>
          </div>
          <input
            type="text"
            required
            value={chlTitle}
            onChange={(e) => setChlTitle(e.target.value)}
            placeholder={isRtl ? 'عنوان التحدي...' : 'Challenge title...'}
            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={chlMode}
              onChange={(e) => setChlMode(e.target.value as ChallengeMode)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
            >
              <option value="individual">Individual</option>
              <option value="collective">Collective</option>
              <option value="team">Team vs Team (Pro)</option>
            </select>
            <select
              value={chlSchedule}
              onChange={(e) => setChlSchedule(e.target.value as ChallengeSchedule)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly (Pro)</option>
              <option value="custom">Custom (Pro)</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={chlMetric}
              onChange={(e) => setChlMetric(e.target.value as ChallengeMetric)}
              className="col-span-2 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
            >
              <option value="verified_contributions">Verified Work</option>
              <option value="completed_tasks">Completed Tasks</option>
              <option value="accepted_offers">Accepted Offers</option>
              <option value="kudos_given">Kudos Given</option>
              <option value="check_ins">Check-Ins</option>
            </select>
            <input
              type="number"
              min={1}
              max={500}
              value={chlTarget}
              onChange={(e) => setChlTarget(Number(e.target.value) || 5)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white tabular-nums"
            />
          </div>
          <button
            type="submit"
            disabled={busyKey === 'create_chl'}
            className="w-full rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-50 py-1.5 font-semibold text-white"
          >
            {isRtl ? 'إنشاء التحدي' : 'Launch Challenge'}
          </button>
        </form>

        {/* Create Team (Pro) */}
        <form onSubmit={handleCreateTeam} className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <div className="font-bold text-white flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-indigo-400" />
              <span>{isRtl ? 'فرق المنافسة (Pro)' : 'Team vs Team (Pro)'}</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">{experienceState?.teams.length || 0}</span>
          </div>
          <input
            type="text"
            required
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            placeholder={isRtl ? 'اسم الفريق...' : 'Team name...'}
            className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
          />
          <div className="max-h-24 overflow-y-auto space-y-1 border border-slate-800 rounded p-2 bg-slate-900/60">
            {activeMembers.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={teamMemberIds.includes(m.id)}
                  onChange={(e) =>
                    setTeamMemberIds((prev) =>
                      e.target.checked ? [...prev, m.id] : prev.filter((id) => id !== m.id)
                    )
                  }
                />
                <span className="truncate">{m.name}</span>
              </label>
            ))}
          </div>
          <button
            type="submit"
            disabled={busyKey === 'create_team'}
            className="w-full rounded-lg border border-indigo-500/40 bg-indigo-500/20 hover:bg-indigo-500/30 py-1.5 font-semibold text-indigo-200"
          >
            {isRtl ? 'إنشاء فريق' : 'Create Team (Pro)'}
          </button>
        </form>

        {/* Custom Branded Badges & Award (Pro) */}
        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
          <div className="font-bold text-white flex items-center gap-1.5">
            <Award className="h-3.5 w-3.5 text-emerald-400" />
            <span>{isRtl ? 'شارات مخصصة ومنح يدوي (Pro)' : 'Custom Badges & Award (Pro)'}</span>
          </div>
          <form onSubmit={handleCreateBadge} className="space-y-2">
            <input
              type="text"
              required
              value={badgeTitle}
              onChange={(e) => setBadgeTitle(e.target.value)}
              placeholder={isRtl ? 'عنوان الشارة المخصصة...' : 'Custom badge title...'}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
            />
            <input
              type="text"
              value={badgeDesc}
              onChange={(e) => setBadgeDesc(e.target.value)}
              placeholder={isRtl ? 'وصف معيار الاستحقاق...' : 'Badge criteria description...'}
              className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-white"
            />
            <div className="grid grid-cols-3 gap-1.5">
              <select
                value={badgeCriteria}
                onChange={(e) => setBadgeCriteria(e.target.value as BadgeCriteriaType)}
                className="col-span-2 rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white"
              >
                <option value="manual_award">Owner Manual Award</option>
                <option value="five_verified_contributions">Verified Work Milestone</option>
                <option value="task_finisher">Tasks Milestone</option>
                <option value="kudos_receiver_5">Kudos Received Milestone</option>
                <option value="helper_offers_3">Accepted Offers Milestone</option>
                <option value="streak_7">Check-in Streak Milestone</option>
              </select>
              <input
                type="number"
                min={1}
                value={badgeThreshold}
                onChange={(e) => setBadgeThreshold(Number(e.target.value) || 5)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-white tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={busyKey === 'create_badge'}
              className="w-full rounded-lg border border-emerald-500/40 bg-emerald-500/20 hover:bg-emerald-500/30 py-1.5 font-semibold text-emerald-200"
            >
              {isRtl ? 'إضافة شارة مخصصة (Pro)' : 'Create Custom Badge (Pro)'}
            </button>
          </form>

          {customBadges.length > 0 && (
            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={awardMemberId}
                  onChange={(e) => setAwardMemberId(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                >
                  <option value="">{isRtl ? 'اختر عضواً...' : 'Member...'}</option>
                  {activeMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <select
                  value={awardBadgeKey}
                  onChange={(e) => setAwardBadgeKey(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                >
                  <option value="">{isRtl ? 'اختر شارة...' : 'Badge...'}</option>
                  {customBadges.map((b) => (
                    <option key={b.badgeKey} value={b.badgeKey}>
                      {b.title}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handleAwardBadge}
                disabled={!awardMemberId || !awardBadgeKey || busyKey === 'award_badge'}
                className="w-full rounded bg-slate-800 hover:bg-slate-700 disabled:opacity-50 py-1 text-[11px] font-semibold text-white"
              >
                {isRtl ? 'منح الشارة للعضو' : 'Award Badge Now'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
