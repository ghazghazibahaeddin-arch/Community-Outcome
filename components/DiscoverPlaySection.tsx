'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Community,
  CommunityExperienceState,
  KudosCategory,
  KudosLinkedEntityType,
  Language,
  PlanEntitlements,
  User
} from '@/lib/types';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  Flame,
  HeartHandshake,
  HelpCircle,
  Loader2,
  MessageSquareHeart,
  Radar,
  RefreshCw,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  UserPlus,
  Users
} from 'lucide-react';

interface DiscoverPlaySectionProps {
  community: Community;
  currentUser: User;
  experienceState: CommunityExperienceState | null;
  entitlements?: PlanEntitlements | null;
  lang: Language;
  onRefresh: () => void;
  onSwitchSubTab: (subTab: 'feed' | 'tasks' | 'passport') => void;
}

export const DiscoverPlaySection: React.FC<DiscoverPlaySectionProps> = ({
  community,
  currentUser,
  experienceState,
  lang,
  onRefresh,
  onSwitchSubTab
}) => {
  const isRtl = lang === 'ar';

  const [busyKey, setBusyKey] = useState<string>('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [checkInNote, setCheckInNote] = useState<string>('');
  const [qotdAnswer, setQotdAnswer] = useState<string>('');
  const [leaderboardTab, setLeaderboardTab] = useState<'weekly' | 'allTime'>('weekly');
  const [copiedCardLink, setCopiedCardLink] = useState<boolean>(false);

  // Give Kudos Form State
  const linkableWork = experienceState?.kudosLinkableEntities || [];
  const firstWorkKey =
    linkableWork.length > 0
      ? `${linkableWork[0].type}::${linkableWork[0].id}::${linkableWork[0].recipientUserId}`
      : '';
  const [selectedWorkKey, setSelectedWorkKey] = useState<string>('');
  const effectiveWorkKey = selectedWorkKey || firstWorkKey;
  const [kudosCategory, setKudosCategory] = useState<KudosCategory>('helpful');
  const [kudosMessage, setKudosMessage] = useState<string>('');
  const [smallWinTitle, setSmallWinTitle] = useState<string>('');
  const [smallWinDomain, setSmallWinDomain] = useState<string>('progress');
  const [smallWinContext, setSmallWinContext] = useState<string>('');

  // Team picker per Team-vs-Team challenge
  const [selectedJoinTeamByChallenge, setSelectedJoinTeamByChallenge] = useState<Record<string, string>>({});

  React.useEffect(() => {
    setSelectedWorkKey('');
    setCheckInNote('');
    setQotdAnswer('');
    setKudosMessage('');
    setSmallWinTitle('');
    setSmallWinContext('');
    setSelectedJoinTeamByChallenge({});
    setFeedback(null);
  }, [community.id]);

  const callExperienceAction = async (
    key: string,
    action: string,
    payload: Record<string, any>,
    successMsg: string
  ) => {
    setBusyKey(key);
    setFeedback(null);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action, payload: { communityId: community.id, ...payload } })
      });
      const json = (await res.json()) as any;
      if (!res.ok || !json.success) {
        setFeedback({
          type: 'error',
          text: json.error || (isRtl ? 'تعذر إتمام الإجراء.' : 'Action could not be completed.')
        });
        return false;
      }
      setFeedback({ type: 'success', text: successMsg });
      onRefresh();
      return true;
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || (isRtl ? 'حدث خطأ في الاتصال بالخادم.' : 'Network error communicating with server.')
      });
      return false;
    } finally {
      setBusyKey('');
    }
  };

  if (!experienceState) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
        {isRtl
          ? 'جاري تحميل بيانات تجربة المجتمع... أو لم يتم تحديد مجتمع نشط بعد.'
          : 'Loading community experience state or waiting for an active community selection.'}
      </div>
    );
  }

  const {
    settings,
    myCheckInToday,
    myStreakCount,
    myLongestStreak,
    todaysQuest,
    weeklyRecap,
    leaderboard,
    challenges,
    teams,
    badgeCatalog,
    kudosWall,
    smallWins,
    communityMemory,
    qotd,
    impactCounter,
    skillOfTheWeek,
    contributionOfTheWeek,
    unclaimedTasks,
    helpRadar,
    memberMilestones,
    meetSomeone,
    myPreferences
  } = experienceState;

  if (!settings.enabled) {
    return (
      <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center space-y-2">
        <Sparkles className="h-6 w-6 text-slate-500 mx-auto" />
        <p className="text-sm font-semibold text-white">
          {isRtl ? 'قسم اكتشف والعب متوقف مؤقتاً' : 'Discover & Play is currently paused'}
        </p>
        <p className="text-xs text-slate-400">
          {isRtl
            ? 'يمكن لمالك المجتمع إعادة تفعيل تحديات المجتمع والحضور اليومي من إعدادات الإدارة.'
            : 'The community owner can re-enable daily check-ins, challenges, and QOTD anytime from Owner Settings.'}
        </p>
      </div>
    );
  }

  const handleCheckIn = async () => {
    const ok = await callExperienceAction(
      'checkin',
      'experience_check_in',
      { note: checkInNote.trim() || undefined },
      isRtl ? 'تم تسجيل حضورك اليومي!' : 'Daily check-in recorded!'
    );
    if (ok) setCheckInNote('');
  };

  const handleCompleteQuest = async () => {
    await callExperienceAction(
      'quest',
      'experience_complete_daily_quest',
      {},
      isRtl ? 'تم اعتماد إكمال مهمة اليوم!' : "Today's Mini Quest verified & completed!"
    );
  };

  const handleSubmitQotd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (qotdAnswer.trim().length < 4) {
      setFeedback({
        type: 'error',
        text: isRtl ? 'الرجاء كتابة إجابة لا تقل عن 4 أحرف.' : 'Please write at least 4 characters.'
      });
      return;
    }
    const ok = await callExperienceAction(
      'qotd',
      'experience_submit_qotd',
      { answer: qotdAnswer.trim() },
      isRtl ? 'تم حفظ إجابتك على سؤال اليوم!' : 'Question of the Day response saved!'
    );
    if (ok) setQotdAnswer('');
  };

  const handleGiveKudos = async (e: React.FormEvent) => {
    e.preventDefault();
    const [entityType, entityId, toUserId] = effectiveWorkKey.split('::');
    if (!entityType || !entityId || !toUserId) {
      setFeedback({
        type: 'error',
        text: isRtl
          ? 'اختر مساهمة أو مهمة أو عرضاً لربط الشكر بعمل حقيقي.'
          : 'Please select a verified contribution, task, offer, or outcome to link your Kudos.'
      });
      return;
    }
    if (kudosMessage.trim().length < 4) {
      setFeedback({
        type: 'error',
        text: isRtl ? 'أكتب رسالة شكر واضحة (4 أحرف على الأقل).' : 'Write a clear thank-you message (at least 4 characters).'
      });
      return;
    }
    const ok = await callExperienceAction(
      'kudos',
      'experience_give_kudos',
      {
        toUserId,
        linkedEntityType: entityType as KudosLinkedEntityType,
        linkedEntityId: entityId,
        category: kudosCategory,
        message: kudosMessage.trim()
      },
      isRtl ? 'تم إرسال الشكر وإضافته لحائط التقدير!' : 'Kudos sent and added to the Thank You Wall!'
    );
    if (ok) setKudosMessage('');
  };

  const handleRecordSmallWin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (smallWinTitle.trim().length < 4) {
      setFeedback({
        type: 'error',
        text: isRtl ? 'اكتب عنوان إنجازك الصغير (4 أحرف على الأقل).' : 'Enter a short small win title (at least 4 characters).'
      });
      return;
    }
    const ok = await callExperienceAction(
      'small_win',
      'experience_record_small_win',
      {
        title: smallWinTitle.trim(),
        domain: smallWinDomain,
        context: smallWinContext.trim() || undefined
      },
      isRtl ? 'تم تسجيل إنجازك الصغير وحفظه!' : 'Small win recorded and saved!'
    );
    if (ok) {
      setSmallWinTitle('');
      setSmallWinContext('');
    }
  };

  const handleJoinChallenge = async (challengeId: string) => {
    await callExperienceAction(
      `chl:${challengeId}`,
      'experience_join_challenge',
      { challengeId, teamId: selectedJoinTeamByChallenge[challengeId] || undefined },
      isRtl ? 'تم الانضمام للتحدي بنجاح!' : 'Joined challenge!'
    );
  };

  const handleClaimTaskQuick = async (taskId: string) => {
    await callExperienceAction(
      `claim:${taskId}`,
      'claim_task',
      { taskId },
      isRtl ? 'تم استلام المهمة بنجاح! انتقل إلى مهامي لتسليم الإثبات.' : 'Task claimed! Open My Tasks to submit your deliverable.'
    );
  };

  const handleTogglePref = async (field: 'leaderboardOptIn' | 'meetSomeoneOptIn' | 'publicCardsOptIn', value: boolean) => {
    await callExperienceAction(
      `pref:${field}`,
      'experience_update_member_prefs',
      { [field]: value },
      isRtl ? 'تم تحديث تفضيلات الخصوصية.' : 'Privacy preference updated.'
    );
  };

  const handleRequestMeetMatch = async () => {
    await callExperienceAction(
      'meet_find',
      'experience_request_meet_match',
      {},
      isRtl ? 'تم إيجاد مطابقة أسبوعية متوافقة!' : 'Weekly compatible match found!'
    );
  };

  const handleRespondMeet = async (matchId: string, decision: 'accepted' | 'declined') => {
    await callExperienceAction(
      `meet_resp:${matchId}`,
      'experience_respond_meet_match',
      { matchId, decision },
      decision === 'accepted'
        ? isRtl
          ? 'تم قبول التعارف. ستظهر وسائل التواصل فور موافقة الطرف الآخر.'
          : 'Match accepted! Contact handles unlock as soon as both sides accept.'
        : isRtl
        ? 'تم الاعتذار عن مطابقة هذا الأسبوع.'
        : 'Match declined for this week.'
    );
  };

  const handleCopyShareCard = async () => {
    try {
      const url = `${window.location.origin}/p/${encodeURIComponent(currentUser.id)}?card=experience`;
      await navigator.clipboard?.writeText(url);
      setCopiedCardLink(true);
      setTimeout(() => setCopiedCardLink(false), 2500);
    } catch {
      setFeedback({
        type: 'error',
        text: isRtl ? 'تعذر نسخ الرابط تلقائياً.' : 'Unable to copy link automatically.'
      });
    }
  };

  const visibleLeaderboard = leaderboardTab === 'weekly' ? leaderboard.weekly : leaderboard.allTime;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-2 ${
            feedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-white px-1 font-mono"
          >
            ✕
          </button>
        </div>
      )}

      {/* Top Hero Strip: Daily Check-In + Impact Counter + Skill of the Week + Contribution of the Week */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Daily Check-In Card */}
        {settings.enableCheckIn && (
          <div className="lg:col-span-5 rounded-xl border border-indigo-500/30 bg-slate-900/60 p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-300">
                  <Flame className="h-4 w-4 text-amber-400" />
                  <span>{isRtl ? 'الحضور اليومي الاختياري' : 'Optional Daily Check-In'}</span>
                </div>
                <h3 className="text-base font-bold text-white mt-1">
                  {myCheckInToday
                    ? isRtl
                      ? 'تم تسجيل حضورك اليوم'
                      : "You're checked in today"
                    : isRtl
                    ? 'سجّل حضورك لبدء اليوم'
                    : 'Check in once today'}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isRtl
                    ? 'مرة واحدة يومياً حسب توقيت المجتمع. لا تُمنح نقاط على كثرة الرسائل.'
                    : `Once per day (${settings.timezone}). Consistency only — never rewards chat spam.`}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-center shrink-0">
                <div className="text-[10px] text-slate-400">{isRtl ? 'السلسلة' : 'Streak'}</div>
                <div className="text-base font-bold text-amber-300 tabular-nums">{myStreakCount}d</div>
              </div>
            </div>

            {myCheckInToday ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    {myCheckInToday.note
                      ? myCheckInToday.note
                      : isRtl
                      ? 'أطول سلسلة مسجلة:'
                      : 'Best recorded streak:'}{' '}
                    <strong className="tabular-nums">{myLongestStreak}</strong>
                  </span>
                </span>
                <span className="font-mono text-[11px]">{myCheckInToday.dateKey}</span>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={checkInNote}
                  onChange={(e) => setCheckInNote(e.target.value)}
                  maxLength={140}
                  placeholder={isRtl ? 'ملاحظة قصيرة لتركيزك اليوم (اختياري)...' : 'Optional focus note for today...'}
                  className="flex-1 min-h-[44px] rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white placeholder:text-slate-500"
                />
                <button
                  type="button"
                  disabled={busyKey === 'checkin'}
                  onClick={handleCheckIn}
                  className="min-h-[44px] rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-4 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 shrink-0"
                >
                  {busyKey === 'checkin' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{isRtl ? 'تسجيل الحضور' : 'Check In Today'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Impact Counter & Spotlight Signals */}
        <div className={`${settings.enableCheckIn ? 'lg:col-span-7' : 'lg:col-span-12'} rounded-xl border border-slate-800 bg-slate-900/50 p-5 flex flex-col justify-between gap-4`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'عداد أثر المجتمع وإشارات الأسبوع' : 'Community Impact Counter & Weekly Spotlights'}</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              {community.name}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'مساهمات موثقة' : 'Verified Work'}</div>
              <div className="text-lg font-bold text-white tabular-nums mt-0.5">{impactCounter.verifiedContributions}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'مهام مكتملة' : 'Completed Tasks'}</div>
              <div className="text-lg font-bold text-white tabular-nums mt-0.5">{impactCounter.completedTasks}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'شكر متبادل' : 'Verified Kudos'}</div>
              <div className="text-lg font-bold text-rose-300 tabular-nums mt-0.5">{impactCounter.kudosExchanged}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'نقاط الأثر' : 'Verified Outcomes'}</div>
              <div className="text-lg font-bold text-emerald-300 tabular-nums mt-0.5">{impactCounter.verifiedOutcomes}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-3 space-y-1">
              <div className="text-[11px] font-semibold text-indigo-300 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isRtl ? 'مهارة الأسبوع' : 'Skill of the Week'}</span>
              </div>
              <div className="font-bold text-white">{skillOfTheWeek.skill}</div>
              {skillOfTheWeek.reason && <p className="text-[11px] text-slate-400 line-clamp-2">{skillOfTheWeek.reason}</p>}
            </div>

            <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 p-3 space-y-1">
              <div className="text-[11px] font-semibold text-amber-300 flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5" />
                <span>{isRtl ? 'مساهمة الأسبوع المميزة' : 'Contribution of the Week'}</span>
              </div>
              {contributionOfTheWeek ? (
                <>
                  <div className="font-bold text-white truncate">{contributionOfTheWeek.title}</div>
                  <div className="text-[11px] text-slate-400">
                    {isRtl ? 'بواسطة' : 'By'} {contributionOfTheWeek.memberName}
                  </div>
                </>
              ) : (
                <div className="text-[11px] text-slate-500">
                  {isRtl ? 'ستظهر هنا أول مساهمة معتمدة هذا الأسبوع.' : 'Top verified contribution appears here once reviewed.'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Core 8 Interactive Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* CARD 1: Today's Quest */}
        {settings.enableDailyQuest && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Target className="h-4 w-4 text-indigo-400" />
                  <span>{isRtl ? 'مهمة اليوم الصغيرة' : "Today's Mini Quest"}</span>
                </h3>
                <span
                  className={`rounded-md px-2 py-0.5 text-[10px] font-mono ${
                    todaysQuest.completed
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {todaysQuest.completed ? (isRtl ? 'مكتملة' : 'Completed') : isRtl ? 'جارية' : 'Active'}
                </span>
              </div>
              <div className="text-sm font-semibold text-slate-100">
                {isRtl ? todaysQuest.titleAr : todaysQuest.title}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isRtl ? todaysQuest.descriptionAr : todaysQuest.description}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!todaysQuest.completed && (
                <button
                  type="button"
                  disabled={busyKey === 'quest'}
                  onClick={handleCompleteQuest}
                  className="min-h-[40px] rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-3.5 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  {busyKey === 'quest' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  <span>{isRtl ? 'تحقق وأكمل المهمة' : 'Verify & Complete Quest'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onSwitchSubTab(todaysQuest.linkedEntityType === 'offer' ? 'feed' : 'tasks')}
                className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 text-xs text-slate-200"
              >
                {todaysQuest.linkedEntityType === 'offer'
                  ? isRtl
                    ? 'عرض الطلبات المفتوحة'
                    : 'Open Help Radar'
                  : isRtl
                  ? 'فتح المهام'
                  : 'Open Tasks'}
              </button>
            </div>
          </div>
        )}

        {/* CARD 2: Question of the Day (QOTD) */}
        {settings.enableQotd && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-sky-400" />
                <span>{isRtl ? 'سؤال اليوم التفاعلي' : 'Question of the Day'}</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {qotd.responses.length} {isRtl ? 'إجابة' : 'replies'}
              </span>
            </div>

            <p className="text-xs font-medium text-sky-100 rounded-lg border border-sky-500/20 bg-sky-950/20 p-3">
              {isRtl ? qotd.prompt.promptAr || qotd.prompt.prompt : qotd.prompt.prompt}
            </p>

            {qotd.myResponse ? (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs text-emerald-200">
                <span className="font-semibold">{isRtl ? 'إجابتك اليوم:' : 'Your answer today:'} </span>
                <span>{qotd.myResponse.answer}</span>
              </div>
            ) : (
              <form onSubmit={handleSubmitQotd} className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={qotdAnswer}
                  onChange={(e) => setQotdAnswer(e.target.value)}
                  maxLength={600}
                  placeholder={isRtl ? 'شارك إجابتك القصيرة...' : 'Share a thoughtful reply...'}
                  className="flex-1 min-h-[44px] rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  disabled={busyKey === 'qotd'}
                  className="min-h-[44px] rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 px-4 text-xs font-semibold text-white shrink-0"
                >
                  {busyKey === 'qotd' ? (isRtl ? 'جاري الحفظ...' : 'Saving...') : isRtl ? 'إرسال الإجابة' : 'Post Reply'}
                </button>
              </form>
            )}

            {qotd.responses.length > 0 && (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                {qotd.responses.slice(0, 4).map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs">
                    <span className="font-semibold text-white">{r.userName}: </span>
                    <span className="text-slate-300">{r.answer}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* CARD 3: Community Challenge & Team vs Team */}
        {settings.enableChallenges && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-400" />
                <span>{isRtl ? 'تحديات المجتمع والمنافسة' : 'Community Challenges & Team vs Team'}</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {challenges.length} {isRtl ? 'نشط' : 'active'}
              </span>
            </div>

            {challenges.length === 0 ? (
              <p className="text-xs text-slate-400 py-2">
                {isRtl
                  ? 'لا توجد تحديات نشطة حالياً. يمكن لمالك المجتمع إطلاق تحدٍ أسبوعي أو منافسة فرق.'
                  : 'No active challenges right now. Owners can launch individual, collective, or team competitions.'}
              </p>
            ) : (
              <div className="space-y-3">
                {challenges.map((entry) => {
                  const ch = entry.challenge;
                  const title = isRtl && ch.titleAr ? ch.titleAr : ch.title;
                  const desc = isRtl && ch.descriptionAr ? ch.descriptionAr : ch.description;
                  return (
                    <div key={ch.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-white">{title}</div>
                          <p className="text-[11px] text-slate-400">{desc}</p>
                        </div>
                        <span className="text-[10px] font-mono text-indigo-300 uppercase shrink-0">
                          {ch.mode} · {ch.schedule}
                        </span>
                      </div>

                      {/* Progress Bar */}
                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px] font-mono text-slate-300 tabular-nums">
                          <span>
                            {entry.currentProgress} / {ch.targetCount}
                          </span>
                          <span>{entry.progressPct}%</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-indigo-500 to-emerald-400 transition-all"
                            style={{ width: `${Math.min(100, entry.progressPct)}%` }}
                          />
                        </div>
                      </div>

                      {entry.teamStandings && entry.teamStandings.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {entry.teamStandings.map((ts) => (
                            <div
                              key={ts.teamId}
                              className="rounded border border-slate-800 bg-slate-900/80 px-2.5 py-1.5 flex items-center justify-between text-[11px]"
                            >
                              <span className="font-semibold text-white truncate">{ts.teamName}</span>
                              <span className="font-mono text-amber-300 tabular-nums">{ts.score}</span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {entry.participantCount} {isRtl ? 'مشارك' : 'participants'}
                        </span>
                        {entry.joined ? (
                          <span className="text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>{isRtl ? 'مشترك' : 'Joined'}</span>
                          </span>
                        ) : (
                          <div className="flex items-center gap-2">
                            {ch.mode === 'team' && teams.length > 0 && (
                              <select
                                value={selectedJoinTeamByChallenge[ch.id] || ''}
                                onChange={(e) =>
                                  setSelectedJoinTeamByChallenge((prev) => ({
                                    ...prev,
                                    [ch.id]: e.target.value
                                  }))
                                }
                                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                              >
                                <option value="">{isRtl ? 'اختر فريقاً...' : 'Select team...'}</option>
                                {teams.map((tm) => (
                                  <option key={tm.id} value={tm.id}>
                                    {isRtl && tm.nameAr ? tm.nameAr : tm.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              disabled={busyKey === `chl:${ch.id}`}
                              onClick={() => handleJoinChallenge(ch.id)}
                              className="min-h-[36px] rounded-md bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-3 text-[11px] font-semibold text-white"
                            >
                              {busyKey === `chl:${ch.id}` ? '...' : isRtl ? 'انضمام للتحدي' : 'Join Challenge'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* CARD 4: Weekly Recap, Progress & Privacy Controls */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'تقدمي والملخص الأسبوعي' : 'My Progress & Weekly Recap'}</span>
            </h3>
            <span className="text-[11px] font-mono text-slate-400">{weeklyRecap.weekKey}</span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-base font-bold text-white tabular-nums">{weeklyRecap.verifiedContributions}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'مساهمات معتمدة' : 'Verified Work'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-base font-bold text-white tabular-nums">{weeklyRecap.completedTasks}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'مهام منجزة' : 'Tasks Done'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-base font-bold text-rose-300 tabular-nums">{weeklyRecap.kudosReceived}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'شكر مستلم' : 'Kudos In'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-base font-bold text-white tabular-nums">{weeklyRecap.acceptedOffers}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'عروض مقبولة' : 'Offers Accepted'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-base font-bold text-amber-300 tabular-nums">{weeklyRecap.checkInsThisWeek}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'أيام حضور' : 'Check-Ins'}</div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5">
              <div className="text-base font-bold text-indigo-300 tabular-nums">{weeklyRecap.badgesEarnedTotal}</div>
              <div className="text-[10px] text-slate-400">{isRtl ? 'إجمالي الشارات' : 'Total Badges'}</div>
            </div>
          </div>

          {memberMilestones.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-300">
                {isRtl ? 'محطات الإنجاز الأخيرة' : 'Recent Member Milestones'}
              </div>
              {memberMilestones.slice(0, 3).map((m) => (
                <div key={m.id} className="text-[11px] text-slate-300 rounded border border-slate-800/80 bg-slate-950/50 px-2.5 py-1.5 flex items-center justify-between gap-2">
                  <span>{isRtl && m.titleAr ? m.titleAr : m.title}</span>
                  <span className="text-[10px] font-mono text-slate-500">{new Date(m.achievedAt).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Link
              href={`/achievement/${encodeURIComponent(currentUser.id)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/25 transition-colors"
            >
              <Award className="h-3.5 w-3.5" />
              <span>{isRtl ? 'بطاقات الإنجاز (Achievement Cards)' : 'Achievement Cards'}</span>
            </Link>
            <Link
              href={`/recap/${encodeURIComponent(currentUser.id)}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>{isRtl ? 'القصة الأسبوعية (Weekly Story)' : 'Weekly Story'}</span>
            </Link>
          </div>

          {/* Member Opt-In Controls */}
          <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 space-y-2 text-xs">
            <div className="text-[11px] font-semibold text-slate-300">
              {isRtl ? 'إعدادات الخصوصية والمشاركة' : 'Opt-In & Privacy Controls'}
            </div>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">{isRtl ? 'الظهور في لوحة الشرف' : 'Appear on community Leaderboard'}</span>
              <input
                type="checkbox"
                checked={myPreferences.leaderboardOptIn}
                onChange={(e) => handleTogglePref('leaderboardOptIn', e.target.checked)}
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-slate-300">{isRtl ? 'المشاركة في تعارف Meet Someone الأسبوعي' : 'Participate in weekly Meet Someone matching'}</span>
              <input
                type="checkbox"
                checked={myPreferences.meetSomeoneOptIn}
                onChange={(e) => handleTogglePref('meetSomeoneOptIn', e.target.checked)}
              />
            </label>
          </div>
        </div>

        {/* CARD 5: Verified Opt-In Leaderboard */}
        {settings.enableLeaderboard && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-400" />
                <span>{isRtl ? 'لوحة الشرف الموثقة (اختيارية)' : 'Verified Leaderboard (Opt-In)'}</span>
              </h3>
              <div className="flex rounded-lg border border-slate-800 bg-slate-950 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setLeaderboardTab('weekly')}
                  className={`px-2.5 py-1 rounded ${
                    leaderboardTab === 'weekly' ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400'
                  }`}
                >
                  {isRtl ? 'أسبوعي' : 'Weekly'}
                </button>
                <button
                  type="button"
                  onClick={() => setLeaderboardTab('allTime')}
                  className={`px-2.5 py-1 rounded ${
                    leaderboardTab === 'allTime' ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400'
                  }`}
                >
                  {isRtl ? 'الإجمالي' : 'All-Time'}
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              {isRtl
                ? 'تُحسب النقاط فقط من المساهمات المعتمدة والمهام المكتملة والشهادات والشكر المرتبط بعمل حقيقي.'
                : 'Weighted strictly by verified contributions, completed tasks, accepted offers & linked kudos.'}
            </p>

            {visibleLeaderboard.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-center text-xs text-slate-400">
                {isRtl
                  ? 'لا توجد نتائج موثقة لمشتركين في الترتيب لهذه الفترة بعد.'
                  : 'No opted-in members with verified outcomes in this window yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 overflow-hidden">
                {visibleLeaderboard.slice(0, 8).map((entry) => (
                  <div
                    key={entry.userId}
                    className={`px-3 py-2.5 flex items-center justify-between gap-2 text-xs ${
                      entry.userId === currentUser.id ? 'bg-indigo-950/35' : 'bg-slate-950/60'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="font-mono font-bold text-amber-400 w-6 tabular-nums">#{entry.rank}</span>
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {entry.userName} {entry.userId === currentUser.id ? (isRtl ? '(أنت)' : '(You)') : ''}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                          {entry.verifiedContributions}✓ · {entry.completedTasks} 📋 · {entry.kudosReceived} 🙏
                        </div>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-indigo-300 tabular-nums shrink-0">
                      {entry.score} {isRtl ? 'نقطة' : 'pts'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* CARD 6: Achievement Badges & Shareable Card */}
        {settings.enableBadges && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Award className="h-4 w-4 text-amber-400" />
                <span>{isRtl ? 'الشارات وبطاقة الإنجاز القابلة للمشاركة' : 'Achievement Badges & Shareable Card'}</span>
              </h3>
              <button
                type="button"
                onClick={handleCopyShareCard}
                className="min-h-[34px] inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 px-2.5 text-[11px] font-semibold text-indigo-200"
              >
                {copiedCardLink ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Share2 className="h-3.5 w-3.5" />}
                <span>{copiedCardLink ? (isRtl ? 'تم النسخ!' : 'Copied Card URL!') : isRtl ? 'مشاركة البطاقة' : 'Share Card'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {badgeCatalog
                .filter((b) => b.earned)
                .map((b) => (
                  <div key={b.badgeKey} className="rounded-lg border border-amber-500/35 bg-amber-950/20 p-3 flex items-start gap-2.5">
                    <div className="h-8 w-8 rounded-lg bg-amber-500/20 flex items-center justify-center shrink-0 text-amber-300">
                      <Award className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white truncate">{isRtl && b.titleAr ? b.titleAr : b.title}</div>
                      <div className="text-[11px] text-amber-200/80 line-clamp-2">{isRtl && b.descriptionAr ? b.descriptionAr : b.description}</div>
                    </div>
                  </div>
                ))}
              {badgeCatalog
                .filter((b) => !b.earned)
                .slice(0, 4)
                .map((b) => (
                  <div key={b.badgeKey} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 flex items-start gap-2.5 opacity-75">
                    <div className="h-8 w-8 rounded-lg bg-slate-800 flex items-center justify-center shrink-0 text-slate-500">
                      <Award className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-300 truncate">{isRtl && b.titleAr ? b.titleAr : b.title}</div>
                      <div className="text-[11px] text-slate-500 line-clamp-2">{isRtl && b.descriptionAr ? b.descriptionAr : b.description}</div>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* CARD 7: Give Kudos & Thank You Wall + Small Wins */}
        {settings.enableKudos && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <HeartHandshake className="h-4 w-4 text-rose-400" />
                <span>{isRtl ? 'إرسال شكر وحائط التقدير (Kudos)' : 'Give Kudos & Thank You Wall'}</span>
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                {isRtl ? 'مرتبط بعمل حقيقي' : 'Linked to real work'}
              </span>
            </div>

            {linkableWork.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs text-slate-400">
                {isRtl
                  ? 'عندما يشارك عضو آخر في مهمة أو مساهمة أو عرض في هذا المجتمع، سيظهر هنا لتوجيه الشكر له.'
                  : 'Once another community member participates in a contribution, task, offer, or outcome, you can send peer Kudos here.'}
              </div>
            ) : (
              <form onSubmit={handleGiveKudos} className="space-y-2.5">
                <select
                  value={effectiveWorkKey}
                  onChange={(e) => setSelectedWorkKey(e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white"
                >
                  {linkableWork.map((item) => (
                    <option
                      key={`${item.type}::${item.id}::${item.recipientUserId}`}
                      value={`${item.type}::${item.id}::${item.recipientUserId}`}
                    >
                      {item.recipientName} — {item.title} ({item.type})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={kudosCategory}
                    onChange={(e) => setKudosCategory(e.target.value as KudosCategory)}
                    className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-2.5 text-xs text-white"
                  >
                    <option value="helpful">{isRtl ? 'مساعدة سريعة' : 'Helpful'}</option>
                    <option value="builder">{isRtl ? 'إنجاز وتنفيذ' : 'Builder'}</option>
                    <option value="mentor">{isRtl ? 'إرشاد وتوجيه' : 'Mentor'}</option>
                    <option value="reviewer">{isRtl ? 'مراجعة دقيقة' : 'Reviewer'}</option>
                  </select>
                  <input
                    type="text"
                    value={kudosMessage}
                    onChange={(e) => setKudosMessage(e.target.value)}
                    maxLength={300}
                    placeholder={isRtl ? 'رسالة شكر محددة...' : 'Specific thank-you message...'}
                    className="sm:col-span-2 min-h-[40px] rounded-lg border border-slate-700 bg-slate-950 px-3 text-xs text-white placeholder:text-slate-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyKey === 'kudos'}
                  className="min-h-[40px] w-full rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-60 px-4 text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5"
                >
                  <MessageSquareHeart className="h-3.5 w-3.5" />
                  <span>{busyKey === 'kudos' ? (isRtl ? 'جاري الإرسال...' : 'Sending...') : isRtl ? 'إرسال الشكر' : 'Send Kudos'}</span>
                </button>
              </form>
            )}

            {/* Live Thank You Wall & Small Wins */}
            <div className="space-y-2.5 pt-2 border-t border-slate-800/80">
              <div className="text-[11px] font-semibold text-slate-300">
                {isRtl ? 'حائط الشكر والانتصارات الصغيرة' : 'Thank You Wall & Small Wins'}
              </div>
              <form onSubmit={handleRecordSmallWin} className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-2.5 space-y-2">
                <div className="text-[10px] font-semibold text-emerald-300">
                  {isRtl ? '🎉 سجّل إنجازاً صغيراً اليوم' : '🎉 Record a Small Win'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    value={smallWinTitle}
                    onChange={(e) => setSmallWinTitle(e.target.value)}
                    maxLength={140}
                    placeholder={isRtl ? 'مثال: أنهيت تصميم الشاشة الأولى' : 'e.g. Finished first screen draft'}
                    className="sm:col-span-2 min-h-[36px] rounded border border-slate-700 bg-slate-950 px-2.5 text-xs text-white placeholder:text-slate-500"
                  />
                  <select
                    value={smallWinDomain}
                    onChange={(e) => setSmallWinDomain(e.target.value)}
                    className="min-h-[36px] rounded border border-slate-700 bg-slate-950 px-2 text-xs text-white"
                  >
                    <option value="progress">{isRtl ? 'تقدّم' : 'Progress'}</option>
                    <option value="project">{isRtl ? 'مشروع' : 'Project'}</option>
                    <option value="learning">{isRtl ? 'تعلّم' : 'Learning'}</option>
                    <option value="helping">{isRtl ? 'مساعدة' : 'Helping'}</option>
                    <option value="goal">{isRtl ? 'هدف' : 'Goal'}</option>
                  </select>
                </div>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={smallWinContext}
                    onChange={(e) => setSmallWinContext(e.target.value)}
                    maxLength={280}
                    placeholder={isRtl ? 'سياق أو رابط اختياري...' : 'Optional context or note...'}
                    className="flex-1 min-h-[34px] rounded border border-slate-700 bg-slate-950 px-2.5 text-[11px] text-white placeholder:text-slate-500"
                  />
                  <button
                    type="submit"
                    disabled={busyKey === 'small_win'}
                    className="rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3 text-[11px] font-semibold text-white shrink-0"
                  >
                    {busyKey === 'small_win' ? (isRtl ? 'حفظ...' : 'Saving...') : isRtl ? 'تسجيل' : 'Log Win'}
                  </button>
                </div>
              </form>
              {kudosWall.length === 0 && smallWins.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  {isRtl ? 'لا توجد رسائل شكر أو إنجازات معتمدة بعد.' : 'No thank-you notes or verified small wins yet.'}
                </p>
              ) : (
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {kudosWall.slice(0, 4).map((k) => (
                    <div key={k.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-rose-200">
                          {k.fromUserName} → {k.toUserName}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">{k.category}</span>
                      </div>
                      <p className="text-slate-300">&ldquo;{k.message}&rdquo;</p>
                      <div className="text-[10px] text-slate-500 truncate">{k.linkedEntityTitle}</div>
                    </div>
                  ))}
                  {smallWins.slice(0, 6).map((w) => (
                    <div key={w.id} className="rounded-lg border border-emerald-500/20 bg-emerald-950/20 px-2.5 py-2 text-[11px] text-emerald-200 flex items-center justify-between gap-2">
                      <span className="truncate">
                        🎉 {isRtl && w.titleAr ? w.titleAr : w.title} — {w.userName}
                        {w.domain ? <span className="ms-1 text-[10px] text-emerald-400/80">({w.domain})</span> : null}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0">{new Date(w.timestamp).toLocaleDateString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* CARD 8: Meet Someone (Weekly Mutual Consent Match) */}
        {settings.enableMeetSomeone && (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-emerald-400" />
                  <span>{isRtl ? 'تعارف ومطابقة أسبوعية (Meet Someone)' : 'Meet Someone (Weekly Mutual Match)'}</span>
                </h3>
                <span className="text-[10px] font-mono text-slate-400">
                  {myPreferences.meetSomeoneOptIn ? (isRtl ? 'مفعّل' : 'Opted In') : isRtl ? 'غير مفعّل' : 'Opted Out'}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                {isRtl
                  ? 'اقتراح عضو متوافق للتعاون مرة أسبوعياً. لا تُكشف الحسابات إلا بموافقة الطرفين.'
                  : 'Weekly opt-in pairing with a compatible contributor. Discord/Telegram handles stay hidden until mutual acceptance.'}
              </p>

              {meetSomeone.currentMatch ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white">{meetSomeone.currentMatch.partnerName}</span>
                    <span className="text-[10px] font-mono uppercase text-indigo-300">
                      {meetSomeone.currentMatch.status}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400">{meetSomeone.currentMatch.reason}</p>
                  {meetSomeone.currentMatch.status === 'matched' && (
                    <div className="rounded border border-emerald-500/30 bg-emerald-950/30 p-2 text-[11px] text-emerald-200 space-y-0.5 font-mono">
                      <div className="font-sans font-semibold">
                        {isRtl ? '🎉 تم القبول من الطرفين! يمكنك التواصل عبر:' : '🎉 Mutual Match! Connect via:'}
                      </div>
                      {meetSomeone.currentMatch.partnerTelegram && (
                        <div>Telegram: @{meetSomeone.currentMatch.partnerTelegram}</div>
                      )}
                      {meetSomeone.currentMatch.partnerDiscord && (
                        <div>Discord: @{meetSomeone.currentMatch.partnerDiscord}</div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3 text-xs text-slate-400">
                  {isRtl ? 'لا توجد مطابقة نشطة لهذا الأسبوع بعد.' : 'No weekly pairing generated yet.'}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              {!meetSomeone.currentMatch && (
                <button
                  type="button"
                  disabled={busyKey === 'meet_find' || !myPreferences.meetSomeoneOptIn}
                  onClick={handleRequestMeetMatch}
                  className="min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 text-xs font-semibold text-white"
                >
                  {busyKey === 'meet_find'
                    ? isRtl
                      ? 'جاري البحث...'
                      : 'Matching...'
                    : isRtl
                    ? 'اقتراح شريك لهذا الأسبوع'
                    : 'Find Weekly Match'}
                </button>
              )}
              {meetSomeone.currentMatch &&
                !meetSomeone.currentMatch.iAccepted &&
                meetSomeone.currentMatch.status !== 'declined' && (
                  <>
                    <button
                      type="button"
                      disabled={busyKey === `meet_resp:${meetSomeone.currentMatch.id}`}
                      onClick={() => handleRespondMeet(meetSomeone.currentMatch!.id, 'accepted')}
                      className="min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 text-xs font-semibold text-white"
                    >
                      {isRtl ? 'موافقة على التعارف' : 'Accept Match'}
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `meet_resp:${meetSomeone.currentMatch.id}`}
                      onClick={() => handleRespondMeet(meetSomeone.currentMatch!.id, 'declined')}
                      className="min-h-[40px] rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3.5 text-xs text-slate-300"
                    >
                      {isRtl ? 'اعتذار' : 'Decline'}
                    </button>
                  </>
                )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Action & Memory Strip: Unclaimed Tasks + Help Radar + Community Memory */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Unclaimed Tasks */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-indigo-400" />
              <span>{isRtl ? 'مهام غير محجوزة' : 'Unclaimed Tasks'}</span>
            </h4>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">{unclaimedTasks.length}</span>
          </div>
          {unclaimedTasks.length === 0 ? (
            <p className="text-xs text-slate-500">{isRtl ? 'كل المهام الحالية مسندة.' : 'All open tasks currently have owners.'}</p>
          ) : (
            <div className="space-y-2">
              {unclaimedTasks.slice(0, 4).map((t) => (
                <div key={t.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{t.title}</div>
                    {t.deadline && <div className="text-[10px] text-slate-400">{new Date(t.deadline).toLocaleDateString()}</div>}
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === `claim:${t.id}`}
                    onClick={() => handleClaimTaskQuick(t.id)}
                    className="rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-2.5 py-1 text-[11px] font-semibold text-white shrink-0"
                  >
                    {busyKey === `claim:${t.id}` ? '...' : isRtl ? 'استلام' : 'Claim'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Help Radar */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Radar className="h-3.5 w-3.5 text-amber-400" />
              <span>{isRtl ? 'رادار المساعدة' : 'Help Radar'}</span>
            </h4>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">{helpRadar.length}</span>
          </div>
          {helpRadar.length === 0 ? (
            <p className="text-xs text-slate-500">{isRtl ? 'لا توجد طلبات مساعدة عاجلة حالياً.' : 'No open help requests need offers right now.'}</p>
          ) : (
            <div className="space-y-2">
              {helpRadar.slice(0, 4).map((r) => (
                <div key={r.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{r.title}</div>
                    <div className="text-[10px] text-amber-300 uppercase font-mono">
                      {r.priority} · {r.offersCount} {isRtl ? 'عروض' : 'offers'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSwitchSubTab('feed')}
                    className="rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 shrink-0"
                  >
                    {isRtl ? 'مساعدة' : 'Offer'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Community Memory */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
              <Copy className="h-3.5 w-3.5 text-emerald-400" />
              <span>{isRtl ? 'ذاكرة المجتمع' : 'Community Memory'}</span>
            </h4>
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">{communityMemory.length}</span>
          </div>
          {communityMemory.length === 0 ? (
            <p className="text-xs text-slate-500">{isRtl ? 'ستُحفظ هنا أبرز الإنجازات والأدلة الموثقة.' : 'Highlighted outcomes and verified knowledge milestones appear here.'}</p>
          ) : (
            <div className="space-y-2">
              {communityMemory.slice(0, 4).map((mem) => (
                <div key={mem.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-xs space-y-0.5">
                  <div className="font-semibold text-white truncate">{mem.title}</div>
                  <div className="text-[11px] text-slate-400 line-clamp-1">{mem.summary}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
