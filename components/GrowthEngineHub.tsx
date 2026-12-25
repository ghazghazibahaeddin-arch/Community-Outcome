'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  Language,
  NextMoveItem,
  OpenProject,
  OpenRoom,
  OpenRoomType,
  PersonalIntentMode,
  PersonalPreferences,
  SkillDomain,
  SkillLabPrompt,
  SkillProofSubmission,
  TimeBudgetMinutes,
  User
} from '@/lib/types';
import { GrowthExchangeAndFocus } from './GrowthExchangeAndFocus';
import {
  CheckCircle2,
  Circle,
  Clock,
  Compass,
  ExternalLink,
  Flame,
  FolderKanban,
  GitFork,
  Lightbulb,
  MessageSquare,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Users,
  Vote,
  Award,
  Timer
} from 'lucide-react';

export type GrowthSubTab =
  | 'next'
  | 'rooms'
  | 'projects'
  | 'proofs'
  | 'exchange'
  | 'relay'
  | 'feedback'
  | 'ideas'
  | 'focus'
  | 'radar';

interface GrowthEngineHubProps {
  currentUser: User;
  lang: Language;
  onRefreshParent?: () => void;
}

const INTENT_OPTIONS: Array<{ id: PersonalIntentMode; en: string; ar: string }> = [
  { id: 'build', en: 'Build', ar: 'أبني مشاريع' },
  { id: 'learn', en: 'Learn', ar: 'أتعلم' },
  { id: 'help', en: 'Help', ar: 'أساعد الآخرين' },
  { id: 'discover', en: 'Discover', ar: 'أكتشف' },
  { id: 'connect', en: 'Connect', ar: 'أتعاون' },
  { id: 'play', en: 'Play', ar: 'تحديات ومتعة' }
];

const ROOM_TYPE_OPTIONS: Array<{ id: OpenRoomType; en: string; ar: string }> = [
  { id: 'help_decide', en: 'Help Me Decide', ar: 'ساعدني في القرار' },
  { id: 'review_work', en: 'Review My Work', ar: 'راجع عملي' },
  { id: 'improve_idea', en: 'Improve My Idea', ar: 'طوّر فكرتي' },
  { id: 'quick_vote', en: 'Quick Vote', ar: 'تصويت سريع' },
  { id: 'brainstorm', en: 'Brainstorm Together', ar: 'عصف ذهني جماعي' }
];

export const GrowthEngineHub: React.FC<GrowthEngineHubProps> = ({
  currentUser,
  lang,
  onRefreshParent
}) => {
  const isRtl = lang === 'ar';
  const [tab, setTab] = useState<GrowthSubTab>('next');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [timeBudget, setTimeBudget] = useState<TimeBudgetMinutes>(15);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Onboarding state
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [intents, setIntents] = useState<PersonalIntentMode[]>([]);
  const [interestsText, setInterestsText] = useState('');
  const [skillsText, setSkillsText] = useState('');

  // Open Room form
  const [roomType, setRoomType] = useState<OpenRoomType>('help_decide');
  const [roomTitle, setRoomTitle] = useState('');
  const [roomQuestion, setRoomQuestion] = useState('');
  const [roomDesc, setRoomDesc] = useState('');
  const [roomOptionsText, setRoomOptionsText] = useState('');
  const [roomMaterialUrl, setRoomMaterialUrl] = useState('');

  // Open Project form
  const [projTitle, setProjTitle] = useState('');
  const [projSummary, setProjSummary] = useState('');
  const [projGoal, setProjGoal] = useState('');
  const [projTags, setProjTags] = useState('');
  const [projStepsText, setProjStepsText] = useState('');
  const [projScope, setProjScope] = useState<'personal' | 'public'>('public');
  const [projHelpNote, setProjHelpNote] = useState('');
  const [newStepByProj, setNewStepByProj] = useState<Record<string, string>>({});
  const [newLogByProj, setNewLogByProj] = useState<Record<string, string>>({});

  // Skill Proof form
  const [proofPromptId, setProofPromptId] = useState('');
  const [proofDomain, setProofDomain] = useState<SkillDomain>('coding');
  const [proofSkill, setProofSkill] = useState('');
  const [proofTitle, setProofTitle] = useState('');
  const [proofEvidenceUrl, setProofEvidenceUrl] = useState('');
  const [proofExplanation, setProofExplanation] = useState('');
  const [reviewTextById, setReviewTextById] = useState<Record<string, string>>({});

  const loadDashboard = useCallback(async (budgetOverride?: TimeBudgetMinutes) => {
    setLoading(true);
    try {
      const q = budgetOverride ? `?timeBudget=${budgetOverride}` : '';
      const res = await fetch(`/api/growth${q}`, { credentials: 'include' });
      const json = await res.json();
      if (json.success && json.data) {
        setData(json.data);
        const prefs: PersonalPreferences = json.data.preferences;
        setIntents(prefs.intents || []);
        setInterestsText((prefs.interests || []).join(', '));
        setSkillsText((prefs.targetSkills || []).join(', '));
        if (!budgetOverride && prefs.timeBudget) setTimeBudget(prefs.timeBudget);
        if (!prefs.onboardingCompletedAt) setShowOnboarding(true);
      }
    } catch {
      // leave previous state
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const callAction = useCallback(
    async (action: string, payload: Record<string, any>, successMsg: string) => {
      setBusy(true);
      setNotice(null);
      try {
        const res = await fetch('/api/growth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ action, payload })
        });
        const json = await res.json();
        if (!res.ok || !json.success) {
          setNotice({ type: 'error', text: json.error || 'Action failed.' });
          return false;
        }
        setNotice({ type: 'success', text: successMsg });
        await loadDashboard(timeBudget);
        onRefreshParent?.();
        return true;
      } catch (err: any) {
        setNotice({ type: 'error', text: err?.message || 'Network error.' });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [loadDashboard, onRefreshParent, timeBudget]
  );

  const copyLink = async (id: string, path: string) => {
    try {
      const url = typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
      await navigator.clipboard?.writeText(url);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  const toggleIntent = (id: PersonalIntentMode) => {
    setIntents((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSaveOnboarding = async () => {
    const ok = await callAction(
      'save_personal_preferences',
      {
        intents,
        interests: interestsText,
        targetSkills: skillsText,
        timeBudget,
        markOnboardingComplete: true
      },
      isRtl ? 'تم تحديث تفضيلات مساحتك الشخصية.' : 'Personal workspace preferences saved.'
    );
    if (ok) setShowOnboarding(false);
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const opts = roomOptionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await callAction(
      'create_room',
      {
        type: roomType,
        title: roomTitle,
        question: roomQuestion,
        description: roomDesc || undefined,
        materialUrl: roomMaterialUrl || undefined,
        options: opts,
        scope: 'public'
      },
      isRtl ? 'تم إنشاء الغرفة المفتوحة ورابطها العام جاهز للمشاركة!' : 'Open Room created — your shareable link is live!'
    );
    if (ok) {
      setRoomTitle('');
      setRoomQuestion('');
      setRoomDesc('');
      setRoomOptionsText('');
      setRoomMaterialUrl('');
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const steps = projStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const ok = await callAction(
      'create_project',
      {
        title: projTitle,
        summary: projSummary,
        goal: projGoal,
        tags: projTags,
        steps,
        scope: projScope,
        helpRequestNote: projHelpNote || undefined
      },
      isRtl ? 'تم إنشاء المشروع بنجاح!' : 'Open Project created!'
    );
    if (ok) {
      setProjTitle('');
      setProjSummary('');
      setProjGoal('');
      setProjTags('');
      setProjStepsText('');
      setProjHelpNote('');
    }
  };

  const handleSubmitProof = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await callAction(
      'submit_skill_proof',
      {
        promptId: proofPromptId || undefined,
        domain: proofDomain,
        skillName: proofSkill,
        title: proofTitle,
        evidenceUrl: proofEvidenceUrl || undefined,
        explanation: proofExplanation,
        isPublic: true
      },
      isRtl ? 'تم حفظ دليل المهارة (بدون توثيق تلقائي — بانتظار المراجعة).' : 'Skill proof submitted honestly (awaiting peer review).'
    );
    if (ok) {
      setProofPromptId('');
      setProofSkill('');
      setProofTitle('');
      setProofEvidenceUrl('');
      setProofExplanation('');
    }
  };

  const nextMoves: NextMoveItem[] = data?.nextMoves || [];
  const projects: OpenProject[] = data?.projects || [];
  const rooms: OpenRoom[] = data?.rooms || [];
  const proofs: SkillProofSubmission[] = data?.skillProofs || [];
  const prompts: SkillLabPrompt[] = data?.skillLabPrompts || [];

  const subTabs: Array<{ id: GrowthSubTab; icon: any; en: string; ar: string }> = [
    { id: 'next', icon: Sparkles, en: 'My Next Move', ar: 'خطوتي القادمة' },
    { id: 'rooms', icon: Vote, en: 'Open Rooms', ar: 'الغرف المفتوحة' },
    { id: 'projects', icon: FolderKanban, en: 'Open Projects', ar: 'المشاريع المفتوحة' },
    { id: 'proofs', icon: Award, en: 'Skill Proof Lab', ar: 'مختبر إثبات المهارات' },
    { id: 'exchange', icon: Users, en: 'Skill Exchange', ar: 'تبادل المهارات' },
    { id: 'relay', icon: Flame, en: 'Challenge Relay', ar: 'سلسلة التحديات' },
    { id: 'feedback', icon: MessageSquare, en: 'Feedback Link', ar: 'روابط المراجعة' },
    { id: 'ideas', icon: Lightbulb, en: 'Idea Garden', ar: 'حديقة الأفكار' },
    { id: 'focus', icon: Timer, en: 'Focus Sprints', ar: 'جلسات التركيز' },
    { id: 'radar', icon: Compass, en: 'Discovery Radar', ar: 'رادار الاكتشاف' }
  ];

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-5">
      {/* Header & Personal Onboarding Toggle */}
      <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-indigo-950/30 via-slate-900/60 to-slate-950/80 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-indigo-400" />
              <span>{isRtl ? 'منصة الإنجاز والاكتشاف الشخصية (مجانية)' : 'Personal Action & Discovery Platform (Free)'}</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {isRtl
                ? 'ابنِ مشاريعك، شارك غرفاً مفتوحة، أثبت مهاراتك، وتبادل الخبرات دون الحاجة للانضمام إلى أي مجموعة أو دفع اشتراك.'
                : 'Build projects, launch Open Rooms, prove skills, and exchange expertise — no community or subscription required.'}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowOnboarding((p) => !p)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:text-white"
            >
              {showOnboarding ? (isRtl ? 'إخفاء التفضيلات' : 'Hide Goals') : (isRtl ? 'تخصيص اهتماماتي' : 'Personalize')}
            </button>
            <button
              type="button"
              onClick={() => loadDashboard(timeBudget)}
              className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white"
              title={isRtl ? 'تحديث' : 'Refresh'}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Concise Non-Intrusive Personal Onboarding */}
        {showOnboarding && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3">
            <div className="text-xs font-semibold text-white">
              {isRtl ? 'ماذا تريد أن تفعل في Community Outcome؟' : 'What would you like to do with Community Outcome?'}
            </div>
            <div className="flex flex-wrap gap-2">
              {INTENT_OPTIONS.map((opt) => {
                const active = intents.includes(opt.id);
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleIntent(opt.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                    }`}
                  >
                    {isRtl ? opt.ar : opt.en}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={interestsText}
                onChange={(e) => setInterestsText(e.target.value)}
                placeholder={isRtl ? 'اهتماماتك (مثال: تصميم، برمجة، ذكاء اصطناعي)' : 'Interests (e.g. design, coding, writing)'}
                className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
              <input
                type="text"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder={isRtl ? 'مهارات تريد تطويرها' : 'Skills to grow (comma-separated)'}
                className="rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveOnboarding}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
              >
                {isRtl ? 'حفظ وتخصيص اقتراحاتي' : 'Save & Personalize My Next Move'}
              </button>
            </div>
          </div>
        )}

        {/* Sub-navigation */}
        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/80">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600 text-white'
                    : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white hover:border-slate-700'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{isRtl ? t.ar : t.en}</span>
              </button>
            );
          })}
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl border p-3 text-xs ${
            notice.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/30 text-rose-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* TAB: MY NEXT MOVE */}
      {tab === 'next' && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">{isRtl ? 'خطوتك القادمة (مقترحات محدودة وذكية)' : 'My Next Move (Focused, No Infinite Scroll)'}</h3>
              <p className="text-xs text-slate-400">
                {isRtl ? 'اختر وقتك المتاح لنرشح لك حتى 5 إجراءات حقيقية مع سبب ظهور كل اقتراح.' : 'Pick your available time for up to 5 real actions — each showing why it appeared.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              {([5, 15, 30] as TimeBudgetMinutes[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setTimeBudget(m);
                    loadDashboard(m);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-mono font-semibold ${
                    timeBudget === m ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'
                  }`}
                >
                  {m === 30 ? '30m+' : `${m}m`}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {nextMoves.map((mv) => (
              <div key={mv.id} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="uppercase tracking-wider text-indigo-300">{mv.kind.replace('_', ' ')}</span>
                    <span className="font-mono">~{mv.estimatedMinutes}m</span>
                  </div>
                  <div className="text-sm font-semibold text-white">{mv.title}</div>
                  <p className="text-xs text-slate-300">{mv.subtitle}</p>
                  <p className="text-[11px] text-emerald-300/90">
                    {isRtl ? 'السبب: ' : 'Why this: '}
                    {mv.reason}
                  </p>
                </div>
                <div className="pt-2 flex items-center gap-2">
                  {mv.actionTab && (
                    <button
                      type="button"
                      onClick={() => setTab(mv.actionTab as GrowthSubTab)}
                      className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      {isRtl ? 'ابدأ الآن' : 'Open'}
                    </button>
                  )}
                  {mv.href && (
                    <Link href={mv.href} className="inline-flex items-center gap-1 text-xs text-sky-300 hover:underline">
                      <ExternalLink className="h-3 w-3" />
                      <span>{isRtl ? 'فتح الرابط العام' : 'View Link'}</span>
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* TAB: OPEN ROOMS (Priority #1 Organic Growth Engine) */}
      {tab === 'rooms' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <form onSubmit={handleCreateRoom} className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Plus className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'إنشاء غرفة مفتوحة جديدة' : 'Create an Open Room'}</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              {isRtl ? 'شارك الرابط مع أي شخص — يشاهد ويصوت دون تسجيل إجباري!' : 'Share with anyone outside the platform — viewing & voting work without forced signup.'}
            </p>
            <select
              value={roomType}
              onChange={(e) => setRoomType(e.target.value as OpenRoomType)}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
            >
              {ROOM_TYPE_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{isRtl ? o.ar : o.en}</option>
              ))}
            </select>
            <input
              required
              minLength={3}
              value={roomTitle}
              onChange={(e) => setRoomTitle(e.target.value)}
              placeholder={isRtl ? 'عنوان الغرفة' : 'Room title'}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <input
              required
              minLength={5}
              value={roomQuestion}
              onChange={(e) => setRoomQuestion(e.target.value)}
              placeholder={isRtl ? 'السؤال أو الهدف الواضح' : 'Clear question or goal'}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <textarea
              rows={2}
              value={roomDesc}
              onChange={(e) => setRoomDesc(e.target.value)}
              placeholder={isRtl ? 'تفاصيل اختيارية' : 'Context / details (optional)'}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white"
            />
            <textarea
              rows={3}
              value={roomOptionsText}
              onChange={(e) => setRoomOptionsText(e.target.value)}
              placeholder={isRtl ? 'الخيارات (خيار واحد في كل سطر للتصويت/القرار)' : 'Options (one per line for Decide / Quick Vote)'}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white"
            />
            <input
              type="url"
              value={roomMaterialUrl}
              onChange={(e) => setRoomMaterialUrl(e.target.value)}
              placeholder={isRtl ? 'رابط عمل للمراجعة (اختياري)' : 'Material URL (optional)'}
              className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              {isRtl ? 'نشر الغرفة وتوليد الرابط' : 'Launch Open Room'}
            </button>
          </form>

          <div className="lg:col-span-3 space-y-3">
            {rooms.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
                {isRtl ? 'لا توجد غرف مفتوحة بعد. أنشئ أول غرفة وشارك رابطها!' : 'No Open Rooms yet. Create one to gather fast votes, feedback, or brainstorms.'}
              </div>
            ) : (
              rooms.map((rm) => (
                <div key={rm.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span className="font-semibold text-indigo-300 uppercase">{rm.type.replace('_', ' ')}</span>
                    <span className="font-mono">{rm.votes.length} votes · {rm.responses.length} responses · {rm.status}</span>
                  </div>
                  <div className="text-sm font-bold text-white">{rm.title}</div>
                  <p className="text-xs text-slate-300">{rm.question}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link href={`/room/${rm.id}`} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white">
                      <ExternalLink className="h-3 w-3" />
                      <span>{isRtl ? 'فتح الغرفة' : 'Open'}</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => copyLink(rm.id, `/room/${rm.id}`)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                    >
                      <Share2 className="h-3 w-3 text-emerald-400" />
                      <span>{copiedId === rm.id ? 'Copied!' : isRtl ? 'نسخ الرابط' : 'Copy Link'}</span>
                    </button>
                    {rm.ownerId === currentUser.id && (
                      <>
                        <button
                          type="button"
                          onClick={() => callAction('promote_room_project', { roomId: rm.id }, 'Room converted to Open Project!')}
                          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-amber-300"
                        >
                          {isRtl ? 'تحويل لمشروع' : 'To Project'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            callAction(
                              'update_room_status',
                              { roomId: rm.id, status: rm.status === 'open' ? 'closed' : 'open' },
                              'Room status updated.'
                            )
                          }
                          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-[11px] text-slate-300"
                        >
                          {rm.status === 'open' ? (isRtl ? 'إغلاق' : 'Close') : (isRtl ? 'إعادة فتح' : 'Reopen')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB: OPEN PROJECTS */}
      {tab === 'projects' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
          <form onSubmit={handleCreateProject} className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Plus className="h-4 w-4 text-indigo-400" />
              <span>{isRtl ? 'إنشاء مشروع مفتوح أو خاص' : 'Create Open Project'}</span>
            </h3>
            <input required minLength={3} value={projTitle} onChange={(e) => setProjTitle(e.target.value)} placeholder={isRtl ? 'اسم المشروع' : 'Project title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
            <input value={projGoal} onChange={(e) => setProjGoal(e.target.value)} placeholder={isRtl ? 'الهدف الرئيسي' : 'Main goal'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
            <textarea rows={2} value={projSummary} onChange={(e) => setProjSummary(e.target.value)} placeholder={isRtl ? 'وصف المشروع' : 'Project summary'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
            <textarea rows={3} value={projStepsText} onChange={(e) => setProjStepsText(e.target.value)} placeholder={isRtl ? 'الخطوات (خطوة في كل سطر)' : 'Steps (one per line)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
            <input value={projTags} onChange={(e) => setProjTags(e.target.value)} placeholder={isRtl ? 'وسوم (مفصولة بفاصلة)' : 'Tags (comma-separated)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
            <input value={projHelpNote} onChange={(e) => setProjHelpNote(e.target.value)} placeholder={isRtl ? 'هل تحتاج مساعدة؟ (اختياري)' : 'Request help note (optional)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
            <select value={projScope} onChange={(e) => setProjScope(e.target.value as any)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="public">{isRtl ? 'عام (قابل للمشاركة والنسخ)' : 'Public (Shareable & Forkable)'}</option>
              <option value="personal">{isRtl ? 'خاص (لي فقط)' : 'Personal (Private)'}</option>
            </select>
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 py-2 text-xs font-bold text-white disabled:opacity-50">
              {isRtl ? 'حفظ المشروع' : 'Create Project'}
            </button>
          </form>

          <div className="lg:col-span-3 space-y-3">
            {projects.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
                {isRtl ? 'لا توجد مشاريع بعد.' : 'No projects yet — launch a personal or public project independent of any community.'}
              </div>
            ) : (
              projects.map((p) => {
                const isOwner = p.ownerId === currentUser.id;
                const done = p.steps.filter((s) => s.done).length;
                return (
                  <div key={p.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="uppercase text-indigo-300 font-semibold">{p.scope}</span>
                      <span className="font-mono">{done}/{p.steps.length} steps · {p.forkCount} forks</span>
                    </div>
                    <div className="text-sm font-bold text-white">{p.title}</div>
                    {p.summary && <p className="text-xs text-slate-300">{p.summary}</p>}
                    {p.steps.length > 0 && (
                      <div className="space-y-1">
                        {p.steps.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            disabled={!isOwner}
                            onClick={() => callAction('update_project', { projectId: p.id, toggleStepId: s.id }, 'Step updated.')}
                            className="flex items-center gap-2 text-xs text-left w-full text-slate-300 hover:text-white disabled:cursor-default"
                          >
                            {s.done ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" /> : <Circle className="h-3.5 w-3.5 text-slate-500 shrink-0" />}
                            <span className={s.done ? 'line-through text-slate-500' : ''}>{s.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {isOwner && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                        <div className="flex gap-1">
                          <input
                            value={newStepByProj[p.id] || ''}
                            onChange={(e) => setNewStepByProj((m) => ({ ...m, [p.id]: e.target.value }))}
                            placeholder={isRtl ? 'إضافة خطوة...' : 'Add step...'}
                            className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const t = (newStepByProj[p.id] || '').trim();
                              if (!t) return;
                              callAction('update_project', { projectId: p.id, addStep: { title: t } }, 'Step added.');
                              setNewStepByProj((m) => ({ ...m, [p.id]: '' }));
                            }}
                            className="rounded bg-slate-800 px-2 text-xs text-white"
                          >
                            +
                          </button>
                        </div>
                        <div className="flex gap-1">
                          <input
                            value={newLogByProj[p.id] || ''}
                            onChange={(e) => setNewLogByProj((m) => ({ ...m, [p.id]: e.target.value }))}
                            placeholder={isRtl ? 'تحديث تقدم...' : 'Log progress...'}
                            className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-white"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const n = (newLogByProj[p.id] || '').trim();
                              if (!n) return;
                              callAction('update_project', { projectId: p.id, addProgressNote: n }, 'Progress logged.');
                              setNewLogByProj((m) => ({ ...m, [p.id]: '' }));
                            }}
                            className="rounded bg-slate-800 px-2 text-[11px] text-emerald-300"
                          >
                            Log
                          </button>
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {p.scope === 'public' && (
                        <>
                          <Link href={`/project/${p.id}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-sky-300">
                            <ExternalLink className="h-3 w-3" />
                            <span>/project</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => callAction('fork_project', { projectId: p.id }, 'Project remixed with credit!')}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-amber-300"
                          >
                            <GitFork className="h-3 w-3" />
                            <span>Fork</span>
                          </button>
                        </>
                      )}
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => callAction('promote_project_portfolio', { projectId: p.id }, 'Added to Outcome Portfolio!')}
                            className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-2.5 py-1 text-[11px] text-emerald-300"
                          >
                            {isRtl ? 'أضف لملف الإنجازات' : 'Add to Portfolio'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              callAction(
                                'promote_project_challenge',
                                { projectId: p.id },
                                'Public challenge created from project!'
                              )
                            }
                            className="rounded-lg border border-indigo-500/30 bg-indigo-950/20 px-2.5 py-1 text-[11px] text-indigo-300"
                          >
                            {isRtl ? 'حوّله لتحدٍ' : 'Turn Into Challenge'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* TAB: SKILL PROOF LAB */}
      {tab === 'proofs' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {prompts.map((pr) => (
              <button
                key={pr.id}
                type="button"
                onClick={() => {
                  setProofPromptId(pr.id);
                  setProofDomain(pr.domain);
                  setProofTitle(isRtl ? pr.titleAr : pr.titleEn);
                }}
                className={`text-left rounded-xl border p-3.5 space-y-1 transition-colors ${
                  proofPromptId === pr.id ? 'border-emerald-500/60 bg-emerald-950/20' : 'border-slate-800 bg-slate-900/40 hover:border-slate-700'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider text-indigo-300">{pr.domain.replace('_', ' ')} · ~{pr.estimatedMinutes}m</div>
                <div className="text-xs font-bold text-white">{isRtl ? pr.titleAr : pr.titleEn}</div>
                <p className="text-[11px] text-slate-400 line-clamp-2">{isRtl ? pr.briefAr : pr.briefEn}</p>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <form onSubmit={handleSubmitProof} className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
              <h3 className="text-sm font-bold text-white">{isRtl ? 'تقديم دليل مهارة للمراجعة' : 'Submit Skill Proof'}</h3>
              <select value={proofDomain} onChange={(e) => setProofDomain(e.target.value as SkillDomain)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
                {['design', 'coding', 'writing', 'research', 'marketing', 'problem_analysis', 'translation', 'project_management'].map((d) => (
                  <option key={d} value={d}>{d.replace('_', ' ')}</option>
                ))}
              </select>
              <input required value={proofSkill} onChange={(e) => setProofSkill(e.target.value)} placeholder={isRtl ? 'المهارة (مثال: TypeScript)' : 'Skill name (e.g. TypeScript)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
              <input required minLength={3} value={proofTitle} onChange={(e) => setProofTitle(e.target.value)} placeholder={isRtl ? 'عنوان العمل' : 'Work title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
              <input type="url" value={proofEvidenceUrl} onChange={(e) => setProofEvidenceUrl(e.target.value)} placeholder={isRtl ? 'رابط الدليل (اختياري لكن مطلوب للتوثيق)' : 'Evidence URL (optional, required for Verified)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
              <textarea required minLength={15} rows={3} value={proofExplanation} onChange={(e) => setProofExplanation(e.target.value)} placeholder={isRtl ? 'اشرح كيف أنجزت العمل وماذا تعلمت' : 'Explain your approach and outcome'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
              <button type="submit" disabled={busy} className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-500 py-2 text-xs font-bold text-white disabled:opacity-50">
                {isRtl ? 'إرسال الدليل' : 'Submit Proof'}
              </button>
            </form>

            <div className="lg:col-span-3 space-y-3">
              {proofs.length === 0 ? (
                <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
                  {isRtl ? 'اختر تحدياً عملياً أعلاه وقدّم أول دليل لمهارتك.' : 'Pick a practical challenge above to submit your first verifiable proof.'}
                </div>
              ) : (
                proofs.map((pr) => (
                  <div key={pr.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-indigo-300">{pr.skillName} · {pr.domain}</span>
                      <span className={`font-mono font-semibold ${pr.status === 'verified' ? 'text-emerald-400' : pr.status === 'peer_reviewed' ? 'text-sky-300' : 'text-amber-300'}`}>
                        {pr.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-white">{pr.title}</div>
                    <p className="text-xs text-slate-300">{pr.explanation}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <Link href={`/proof/${pr.id}`} className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline">
                        <ExternalLink className="h-3 w-3" />
                        <span>{isRtl ? 'بطاقة الإثبات' : 'Proof Card'}</span>
                      </Link>
                      {pr.userId === currentUser.id && (
                        <button
                          type="button"
                          onClick={() => callAction('promote_proof_portfolio', { proofId: pr.id }, 'Proof added to Portfolio!')}
                          className="rounded border border-emerald-500/30 px-2 py-0.5 text-[11px] text-emerald-300"
                        >
                          {isRtl ? 'أضف لملف الإنجازات' : 'Add to Portfolio'}
                        </button>
                      )}
                    </div>
                    {pr.userId !== currentUser.id && (
                      <div className="flex gap-2 pt-2 border-t border-slate-800/80">
                        <input
                          value={reviewTextById[pr.id] || ''}
                          onChange={(e) => setReviewTextById((m) => ({ ...m, [pr.id]: e.target.value }))}
                          placeholder={isRtl ? 'اكتب مراجعة بناءة...' : 'Write peer review feedback...'}
                          className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const txt = (reviewTextById[pr.id] || '').trim();
                            if (txt.length < 10) return;
                            callAction('review_skill_proof', { proofId: pr.id, feedback: txt, rating: 5, recommendsVerify: true }, 'Review submitted!');
                            setReviewTextById((m) => ({ ...m, [pr.id]: '' }));
                          }}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Review
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Remaining Growth Engine Tabs (Exchange, Relay, Feedback, Ideas, Focus, Radar) */}
      {(tab === 'exchange' || tab === 'relay' || tab === 'feedback' || tab === 'ideas' || tab === 'focus' || tab === 'radar') && (
        <GrowthExchangeAndFocus
          tab={tab}
          currentUser={currentUser}
          lang={lang}
          data={data}
          busy={busy}
          callAction={callAction}
          copyLink={copyLink}
          copiedId={copiedId}
          onNavigateTab={(t) => setTab(t)}
        />
      )}
    </div>
  );
};
