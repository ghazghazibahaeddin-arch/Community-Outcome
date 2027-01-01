'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Commitment,
  CommunityEvent,
  Contribution,
  Language,
  NeedSignalRequest,
  NotificationPreferences,
  Offer,
  PersonalGoal,
  PlanTask,
  PrivacySettings,
  SavedItem,
  User
} from '@/lib/types';
import {
  Award,
  Bell,
  Bookmark,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  HandHelping,
  Handshake,
  Lock,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  X
} from 'lucide-react';

interface PersonalActionHubSectionsProps {
  currentUser: User;
  personalGoals: PersonalGoal[];
  tasks: PlanTask[];
  commitments: Commitment[];
  requests: NeedSignalRequest[];
  offers: Offer[];
  events: CommunityEvent[];
  contributions: Contribution[];
  savedItems: SavedItem[];
  lang: Language;
  callDataAction: (action: string, payload: Record<string, any>, successMsg: string) => Promise<boolean>;
  busy: boolean;
}

export const PersonalActionHubSections: React.FC<PersonalActionHubSectionsProps> = ({
  currentUser,
  personalGoals,
  tasks,
  commitments,
  requests,
  offers,
  events,
  contributions,
  savedItems,
  lang,
  callDataAction,
  busy
}) => {
  const isRtl = lang === 'ar';
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Personal Commitment form
  const [showCommitForm, setShowCommitForm] = useState(false);
  const [commitWhat, setCommitWhat] = useState('');
  const [commitDeadline, setCommitDeadline] = useState('');

  // Quick Save Opportunity form
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [saveType, setSaveType] = useState<SavedItem['itemType']>('request');
  const [saveUrl, setSaveUrl] = useState('');

  // Can Help With / Needs Help With quick editors
  const [canHelpInput, setCanHelpInput] = useState('');
  const [needsHelpInput, setNeedsHelpInput] = useState('');

  // Notification preferences state (synced from currentUser)
  const defaultPrefs: NotificationPreferences = {
    replies: currentUser.notificationPreferences?.replies ?? true,
    offerAccepted: currentUser.notificationPreferences?.offerAccepted ?? true,
    contributionVerified: currentUser.notificationPreferences?.contributionVerified ?? true,
    taskAssigned: currentUser.notificationPreferences?.taskAssigned ?? true,
    eventChanges: currentUser.notificationPreferences?.eventChanges ?? true,
    skillMatches: currentUser.notificationPreferences?.skillMatches ?? true,
    digestFrequency: currentUser.notificationPreferences?.digestFrequency ?? 'instant',
    quietHoursStart: currentUser.notificationPreferences?.quietHoursStart ?? '',
    quietHoursEnd: currentUser.notificationPreferences?.quietHoursEnd ?? '',
    groupSimilarEvents: currentUser.notificationPreferences?.groupSimilarEvents ?? true,
    remindersEnabled: currentUser.notificationPreferences?.remindersEnabled ?? true
  };
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferences>(defaultPrefs);

  // Granular privacy settings
  const defaultPrivacy: PrivacySettings = {
    showBio: currentUser.privacy?.showBio ?? true,
    showSkills: currentUser.privacy?.showSkills ?? true,
    showVerifiedOnly: currentUser.privacy?.showVerifiedOnly ?? false,
    allowDiscovery: currentUser.privacy?.allowDiscovery ?? true,
    allowCrossCommunitySharing: currentUser.privacy?.allowCrossCommunitySharing ?? false,
    shareableRecordIds: currentUser.privacy?.shareableRecordIds ?? [],
    showPortfolio: currentUser.privacy?.showPortfolio ?? true,
    showCommunities: currentUser.privacy?.showCommunities ?? true,
    showActivity: currentUser.privacy?.showActivity ?? true,
    showContact: currentUser.privacy?.showContact ?? true,
    showRecap: currentUser.privacy?.showRecap ?? true
  };
  const [privacyState, setPrivacyState] = useState<PrivacySettings>(defaultPrivacy);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const achievementUrl = `${origin}/achievement/${encodeURIComponent(currentUser.id)}`;
  const recapUrl = `${origin}/recap/${encodeURIComponent(currentUser.id)}`;
  const passportUrl = `${origin}/p/${encodeURIComponent(currentUser.id)}`;

  const myOpenTasks = tasks.filter((t) => t.assigneeId === currentUser.id && t.status !== 'completed');
  const myRequests = requests.filter((r) => r.creatorId === currentUser.id);
  const myOffers = offers.filter((o) => o.memberId === currentUser.id);
  const myCommitments = commitments.filter(
    (c) => c.committedById === currentUser.id || c.expectingDeliveryId === currentUser.id
  );
  const personalCommitments = myCommitments.filter((c) => c.communityId === 'personal');
  const communityCommitments = myCommitments.filter((c) => c.communityId !== 'personal');
  const myRsvps = events.filter((e) => (e.rsvps || []).some((rv) => rv.userId === currentUser.id));
  const myVerifiedContribs = contributions.filter(
    (c) => c.memberId === currentUser.id && c.reviewStatus === 'verified'
  );
  const activeGoals = personalGoals.filter((g) => g.status === 'active');

  // Open community requests where member can help (not authored by self)
  const openHelpOpportunities = requests
    .filter((r) => r.status === 'open' && r.creatorId !== currentUser.id)
    .slice(0, 4);

  const canHelpList = currentUser.passport?.canHelpWith || [];
  const needsHelpList = currentUser.passport?.needsHelpWith || [];

  const handleCopy = async (key: string, text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedKey(key);
        setTimeout(() => setCopiedKey(null), 2000);
      }
    } catch {
      // ignore
    }
  };

  const handleCreatePersonalCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (commitWhat.trim().length < 3) return;
    const ok = await callDataAction(
      'create_personal_commitment',
      { agreedWhat: commitWhat.trim(), deadline: commitDeadline || undefined },
      isRtl ? 'تم إضافة الالتزام الشخصي.' : 'Personal commitment created.'
    );
    if (ok) {
      setCommitWhat('');
      setCommitDeadline('');
      setShowCommitForm(false);
    }
  };

  const handleQuickSaveOpportunity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveTitle.trim()) return;
    const ok = await callDataAction(
      'save_opportunity',
      {
        itemType: saveType,
        itemId: `manual_${Date.now()}`,
        title: saveTitle.trim(),
        url: saveUrl.trim() || undefined
      },
      isRtl ? 'تم حفظ الفرصة في قائمتك.' : 'Opportunity saved.'
    );
    if (ok) {
      setSaveTitle('');
      setSaveUrl('');
      setShowSaveForm(false);
    }
  };

  const handleAddSkillLoop = async (mode: 'can_help' | 'needs_help') => {
    const raw = mode === 'can_help' ? canHelpInput : needsHelpInput;
    if (raw.trim().length < 2) return;
    const ok = await callDataAction(
      'add_passport_skill_offer',
      { skill: raw.trim(), mode },
      mode === 'can_help'
        ? isRtl
          ? 'تمت إضافة المهارة إلى "أستطيع المساعدة في".'
          : 'Added to "I can help with".'
        : isRtl
          ? 'تمت إضافة الموضوع إلى "أحتاج مساعدة في".'
          : 'Added to "I need help with".'
    );
    if (ok) {
      if (mode === 'can_help') setCanHelpInput('');
      else setNeedsHelpInput('');
    }
  };

  const handleRemoveSkillTag = async (mode: 'can_help' | 'needs_help', value: string) => {
    const current = mode === 'can_help' ? canHelpList : needsHelpList;
    const next = current.filter((x) => x !== value);
    await callDataAction(
      'update_passport',
      {
        passport: mode === 'can_help' ? { canHelpWith: next } : { needsHelpWith: next }
      },
      isRtl ? 'تم تحديث جواز العضو.' : 'Passport updated.'
    );
  };

  const handleSaveNotifPrefs = async (next: NotificationPreferences) => {
    setNotifPrefs(next);
    await callDataAction(
      'update_notification_preferences',
      { preferences: next },
      isRtl ? 'تم حفظ تفضيلات الإشعارات.' : 'Notification preferences saved.'
    );
  };

  const handleSavePrivacy = async (patch: Partial<PrivacySettings>) => {
    const next = { ...privacyState, ...patch };
    setPrivacyState(next);
    await callDataAction(
      'update_privacy',
      { privacy: next },
      isRtl ? 'تم حفظ إعدادات الخصوصية.' : 'Privacy settings saved.'
    );
  };

  return (
    <div className="space-y-5">
      {/* 1. SHAREABLE ACHIEVEMENT CARD & WEEKLY IMPACT RECAP */}
      <section className="rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-slate-900/90 to-indigo-950/30 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Award className="h-4 w-4 text-amber-400" />
              <span>{isRtl ? 'بطاقة الإنجازات والملخص الأسبوعي' : 'Shareable Proof Cards (Real Data Only)'}</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              {isRtl
                ? 'مجانية دائماً وتعتمد حصراً على نشاطك الموثق دون أي أرقام وهمية.'
                : 'Always free. Generated strictly from your real verified activity — zero fabricated metrics.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-indigo-400" />
                <span>{isRtl ? 'جواز العضو' : 'Member Passport'}</span>
              </span>
              <span className="text-[10px] font-mono text-emerald-400">{myVerifiedContribs.length} verified</span>
            </div>
            <div className="flex gap-2">
              <Link href={`/p/${encodeURIComponent(currentUser.id)}`} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-white">
                <ExternalLink className="h-3 w-3" />
                <span>{isRtl ? 'عرض' : 'Open'}</span>
              </Link>
              <button type="button" onClick={() => handleCopy('pp', passportUrl)} className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200">
                <Copy className="h-3 w-3" />
                <span>{copiedKey === 'pp' ? (isRtl ? 'تم' : 'Copied') : isRtl ? 'نسخ' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-slate-950/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <Award className="h-3.5 w-3.5 text-amber-400" />
                <span>{isRtl ? 'بطاقة الإنجازات' : 'Achievement Card'}</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">{isRtl ? 'عامة/خاصة' : 'OG Card'}</span>
            </div>
            <div className="flex gap-2">
              <Link href={`/achievement/${encodeURIComponent(currentUser.id)}`} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-amber-600/20 border border-amber-500/40 hover:bg-amber-600/30 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200">
                <ExternalLink className="h-3 w-3" />
                <span>{isRtl ? 'عرض' : 'Open'}</span>
              </Link>
              <button type="button" onClick={() => handleCopy('ach', achievementUrl)} className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200">
                <Copy className="h-3 w-3" />
                <span>{copiedKey === 'ach' ? (isRtl ? 'تم' : 'Copied') : isRtl ? 'نسخ' : 'Copy'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-500/25 bg-slate-950/80 p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                <span>{isRtl ? 'الملخص الأسبوعي' : 'Weekly Impact Recap'}</span>
              </span>
              <span className="text-[10px] font-mono text-slate-400">7d</span>
            </div>
            <div className="flex gap-2">
              <Link href={`/recap/${encodeURIComponent(currentUser.id)}`} className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-200">
                <ExternalLink className="h-3 w-3" />
                <span>{isRtl ? 'عرض' : 'Open'}</span>
              </Link>
              <button type="button" onClick={() => handleCopy('rec', recapUrl)} className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] text-slate-200">
                <Copy className="h-3 w-3" />
                <span>{copiedKey === 'rec' ? (isRtl ? 'تم' : 'Copied') : isRtl ? 'نسخ' : 'Copy'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. PERSONAL ACTION HUB */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-sky-400" />
              <span>{isRtl ? 'مركز العمل الشخصي' : 'Personal Action Hub'}</span>
            </h3>
            <p className="text-[11px] text-slate-400">
              {isRtl
                ? 'ما الذي ينتظرك؟ أهدافك، مهامك، التزاماتك الشخصية والمجتمعية، طلباتك وعروضك وفعالياتك في مكان واحد.'
                : 'What waits for you? Goals, assigned tasks, personal vs community commitments, requests, offers, RSVPs, and bookmarks.'}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowCommitForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600/20 border border-sky-500/40 hover:bg-sky-600/30 px-2.5 py-1.5 text-[11px] font-semibold text-sky-200"
            >
              <Plus className="h-3 w-3" />
              <span>{isRtl ? 'التزام شخصي' : 'Personal Commitment'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSaveForm((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 border border-slate-700 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200"
            >
              <Bookmark className="h-3 w-3" />
              <span>{isRtl ? 'حفظ فرصة' : 'Save Opportunity'}</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {[
            { label: isRtl ? 'أهداف نشطة' : 'Active Goals', val: activeGoals.length, color: 'text-indigo-300' },
            { label: isRtl ? 'مهام مسندة' : 'Open Tasks', val: myOpenTasks.length, color: 'text-white' },
            { label: isRtl ? 'التزاماتي' : 'Commitments', val: myCommitments.length, color: 'text-sky-300' },
            { label: isRtl ? 'طلباتي' : 'My Requests', val: myRequests.length, color: 'text-amber-300' },
            { label: isRtl ? 'عروضي' : 'My Offers', val: myOffers.length, color: 'text-emerald-300' },
            { label: isRtl ? 'محفوظات' : 'Saved', val: savedItems.length, color: 'text-pink-300' }
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 text-center">
              <div className={`text-lg font-bold ${k.color}`}>{k.val}</div>
              <div className="text-[10px] text-slate-400">{k.label}</div>
            </div>
          ))}
        </div>

        {showCommitForm && (
          <form onSubmit={handleCreatePersonalCommitment} className="rounded-xl border border-sky-500/30 bg-slate-950 p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-sky-300">
              {isRtl ? 'إضافة التزام شخصي مستقل (بدون مجتمع)' : 'Add Personal Commitment (Independent of Communities)'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                minLength={3}
                value={commitWhat}
                onChange={(e) => setCommitWhat(e.target.value)}
                placeholder={isRtl ? 'بماذا تلتزم؟' : 'What are you committing to?'}
                className="sm:col-span-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <input
                type="date"
                value={commitDeadline}
                onChange={(e) => setCommitDeadline(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setShowCommitForm(false)} className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white">
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-sky-600 hover:bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                {isRtl ? 'حفظ الالتزام' : 'Save Commitment'}
              </button>
            </div>
          </form>
        )}

        {showSaveForm && (
          <form onSubmit={handleQuickSaveOpportunity} className="rounded-xl border border-slate-700 bg-slate-950 p-3.5 space-y-2.5">
            <div className="text-xs font-semibold text-slate-200">{isRtl ? 'حفظ فرصة للمتابعة لاحقاً' : 'Bookmark an Opportunity'}</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                placeholder={isRtl ? 'عنوان الفرصة' : 'Opportunity title'}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
              <select
                value={saveType}
                onChange={(e) => setSaveType(e.target.value as SavedItem['itemType'])}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              >
                <option value="request">{isRtl ? 'طلب مساعدة' : 'Request'}</option>
                <option value="task">{isRtl ? 'مهمة' : 'Task'}</option>
                <option value="event">{isRtl ? 'فعالية' : 'Event'}</option>
                <option value="challenge">{isRtl ? 'تحدي' : 'Challenge'}</option>
                <option value="community">{isRtl ? 'مجتمع' : 'Community'}</option>
                <option value="knowledge">{isRtl ? 'معرفة' : 'Knowledge'}</option>
              </select>
              <input
                type="text"
                value={saveUrl}
                onChange={(e) => setSaveUrl(e.target.value)}
                placeholder={isRtl ? 'رابط اختياري (https://...)' : 'Optional URL'}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setShowSaveForm(false)} className="rounded-lg px-3 py-1.5 text-xs text-slate-400 hover:text-white">
                {isRtl ? 'إلغاء' : 'Cancel'}
              </button>
              <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                {isRtl ? 'حفظ' : 'Bookmark'}
              </button>
            </div>
          </form>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Commitments split: Personal vs Community */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Handshake className="h-3.5 w-3.5 text-sky-400" />
              <span>{isRtl ? `الالتزامات (شخصية: ${personalCommitments.length} • مجتمعية: ${communityCommitments.length})` : `Commitments (Personal: ${personalCommitments.length} • Community: ${communityCommitments.length})`}</span>
            </div>
            {myCommitments.length === 0 ? (
              <p className="text-[11px] text-slate-500">{isRtl ? 'لا توجد التزامات مسجلة حالياً.' : 'No active commitments yet.'}</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {myCommitments.slice(0, 6).map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-2.5 py-2 text-[11px]">
                    <div className="min-w-0">
                      <div className="text-slate-200 truncate">{c.agreedWhat}</div>
                      <div className="text-[10px] font-mono text-slate-500">
                        {c.communityId === 'personal' ? (isRtl ? 'شخصي' : 'PERSONAL') : (isRtl ? 'مجتمعي' : 'COMMUNITY')} • {c.status}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400 shrink-0">
                      {c.deadline ? new Date(c.deadline).toLocaleDateString() : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Saved Opportunities */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-white flex items-center gap-1.5">
              <Bookmark className="h-3.5 w-3.5 text-pink-400" />
              <span>{isRtl ? `الفرص المحفوظة (${savedItems.length})` : `Saved Opportunities (${savedItems.length})`}</span>
            </div>
            {savedItems.length === 0 ? (
              <p className="text-[11px] text-slate-500">{isRtl ? 'احفظ أي طلب أو تحدٍ أو فعالية للعودة إليها لاحقاً.' : 'Save requests, tasks, challenges, or events to revisit anytime.'}</p>
            ) : (
              <div className="space-y-1.5 max-h-48 overflow-y-auto">
                {savedItems.slice(0, 8).map((s) => (
                  <div key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-2.5 py-2 text-[11px]">
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-200 truncate">{s.title}</div>
                      <div className="text-[10px] font-mono text-slate-500 uppercase">{s.itemType}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {s.url && (
                        <a href={s.url} target={s.url.startsWith('/') ? undefined : '_blank'} rel="noreferrer" className="text-sky-400 hover:text-sky-300">
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => callDataAction('unsave_opportunity', { savedId: s.id }, isRtl ? 'تم الحذف من المحفوظات.' : 'Removed from saved.')}
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RSVP'd Events & Open Tasks */}
        {(myRsvps.length > 0 || myOpenTasks.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                <span>{isRtl ? `مهامي النشطة (${myOpenTasks.length})` : `My Active Tasks (${myOpenTasks.length})`}</span>
              </div>
              <div className="space-y-1.5">
                {myOpenTasks.slice(0, 4).map((t) => (
                  <div key={t.id} className="text-[11px] flex justify-between gap-2 rounded bg-slate-900/60 px-2.5 py-1.5">
                    <span className="text-slate-200 truncate">{t.title}</span>
                    <span className="font-mono text-[10px] text-amber-300 shrink-0">{t.status}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2">
              <div className="text-xs font-bold text-white flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-indigo-400" />
                <span>{isRtl ? `الفعاليات المسجل بها (${myRsvps.length})` : `My RSVP'd Events (${myRsvps.length})`}</span>
              </div>
              <div className="space-y-1.5">
                {myRsvps.slice(0, 4).map((ev) => (
                  <div key={ev.id} className="text-[11px] flex justify-between gap-2 rounded bg-slate-900/60 px-2.5 py-1.5">
                    <span className="text-slate-200 truncate">{ev.title}</span>
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">{new Date(ev.date).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 3. HELP & SKILL DISCOVERY LOOP (I Can Help / I Need Help / Let's Collaborate / Offer My Skill) */}
      <section className="rounded-2xl border border-emerald-500/25 bg-slate-900/50 p-5 space-y-4">
        <div>
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <HandHelping className="h-4 w-4 text-emerald-400" />
            <span>{isRtl ? 'حلقة المساعدة وتبادل المهارات' : 'Help & Skill Discovery Loop'}</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            {isRtl
              ? 'وضّح ما يمكنك المساعدة فيه وما تحتاج مساعدة فيه ليجدك الآخرون وتتعاونوا فعلياً.'
              : 'Declare what you can help with and what you need help with — visible on your Member Passport and ready for real collaboration.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-xl border border-emerald-500/20 bg-slate-950/70 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-emerald-300">{isRtl ? 'أستطيع المساعدة في (Offer My Skill)' : 'I Can Help With (Offer My Skill)'}</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={canHelpInput}
                onChange={(e) => setCanHelpInput(e.target.value)}
                placeholder={isRtl ? 'مثال: تصميم واجهات، Next.js' : 'e.g. UI Design, Next.js'}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAddSkillLoop('can_help')}
                className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {isRtl ? 'إضافة' : 'Offer'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {canHelpList.length === 0 ? (
                <span className="text-[11px] text-slate-500">{isRtl ? 'لا توجد مهارات معروضة بعد.' : 'No skills offered yet.'}</span>
              ) : (
                canHelpList.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200">
                    <span>{s}</span>
                    <button type="button" onClick={() => handleRemoveSkillTag('can_help', s)} className="hover:text-white"><X className="h-3 w-3" /></button>
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/20 bg-slate-950/70 p-3.5 space-y-2.5">
            <div className="text-xs font-bold text-amber-300">{isRtl ? 'أحتاج مساعدة في (I Need Help)' : 'I Need Help With'}</div>
            <div className="flex gap-2">
              <input
                type="text"
                value={needsHelpInput}
                onChange={(e) => setNeedsHelpInput(e.target.value)}
                placeholder={isRtl ? 'مثال: مراجعة تسعير، SEO' : 'e.g. Pricing review, SEO'}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => handleAddSkillLoop('needs_help')}
                className="rounded-lg bg-amber-600 hover:bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {isRtl ? 'إضافة' : 'Add'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {needsHelpList.length === 0 ? (
                <span className="text-[11px] text-slate-500">{isRtl ? 'لم تضف احتياجات حالياً.' : 'No help topics listed yet.'}</span>
              ) : (
                needsHelpList.map((s) => (
                  <span key={s} className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200">
                    <span>{s}</span>
                    <button type="button" onClick={() => handleRemoveSkillTag('needs_help', s)} className="hover:text-white"><X className="h-3 w-3" /></button>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {openHelpOpportunities.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="text-xs font-bold text-slate-200">{isRtl ? 'طلبات مفتوحة يمكنك المساعدة فيها الآن' : 'Open Opportunities You Can Act On'}</div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {openHelpOpportunities.map((req) => (
                <div key={req.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-2">
                  <div className="text-xs font-semibold text-white truncate">{req.title}</div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        callDataAction(
                          'create_offer',
                          {
                            communityId: req.communityId,
                            requestId: req.id,
                            message: isRtl ? `أستطيع المساعدة في: ${req.title}` : `I can help with: ${req.title}`
                          },
                          isRtl ? 'تم إرسال عرض المساعدة!' : 'Help offer sent!'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 hover:bg-emerald-600/30 px-2 py-1 text-[10px] font-semibold text-emerald-200"
                    >
                      <HandHelping className="h-3 w-3" />
                      <span>{isRtl ? 'أستطيع المساعدة' : 'I Can Help'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        callDataAction(
                          'create_personal_commitment',
                          {
                            agreedWhat: isRtl ? `التعاون في: ${req.title}` : `Collaborate on: ${req.title}`,
                            relatedRequestId: req.id
                          },
                          isRtl ? 'تم تسجيل التزام تعاون شخصي.' : 'Collaboration commitment added.'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-600/20 border border-sky-500/40 hover:bg-sky-600/30 px-2 py-1 text-[10px] font-semibold text-sky-200"
                    >
                      <Send className="h-3 w-3" />
                      <span>{isRtl ? 'لنتعاون' : "Let's Collaborate"}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        callDataAction(
                          'save_opportunity',
                          {
                            itemType: 'request',
                            itemId: req.id,
                            communityId: req.communityId,
                            title: req.title
                          },
                          isRtl ? 'تم حفظ الطلب.' : 'Request bookmarked.'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-[10px] text-slate-300"
                    >
                      <Bookmark className="h-3 w-3" />
                      <span>{isRtl ? 'حفظ' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 4. GRANULAR PRIVACY & NOTIFICATION PREFERENCES */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Lock className="h-4 w-4 text-indigo-400" />
            <span>{isRtl ? 'تحكم تفصيلي بالخصوصية' : 'Granular Passport Privacy'}</span>
          </h3>
          <div className="space-y-2 text-xs">
            {(
              [
                ['showPortfolio', isRtl ? 'إظهار المحفظة في الملف العام' : 'Show Portfolio publicly'],
                ['showCommunities', isRtl ? 'إظهار المجتمعات العامة' : 'Show Public Communities'],
                ['showActivity', isRtl ? 'إظهار سجل النشاط' : 'Show Activity timeline'],
                ['showContact', isRtl ? 'إظهار معرفات التواصل المربوطة' : 'Show linked handles'],
                ['showRecap', isRtl ? 'إتاحة الملخص الأسبوعي للمشاركة' : 'Allow public Weekly Recap']
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 cursor-pointer">
                <span className="text-slate-300">{label}</span>
                <input
                  type="checkbox"
                  checked={privacyState[key] !== false}
                  onChange={(e) => handleSavePrivacy({ [key]: e.target.checked })}
                  className="accent-indigo-500 h-4 w-4"
                />
              </label>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Bell className="h-4 w-4 text-sky-400" />
            <span>{isRtl ? 'تفضيلات الإشعارات حسب النوع' : 'Notification Preferences'}</span>
          </h3>
          <div className="space-y-2 text-xs">
            {(
              [
                ['replies', isRtl ? 'الردود على طلباتي' : 'Replies on my requests'],
                ['offerAccepted', isRtl ? 'قبول عرض المساعدة' : 'Offer accepted'],
                ['contributionVerified', isRtl ? 'توثيق المساهمة' : 'Contribution verified'],
                ['taskAssigned', isRtl ? 'إسناد مهمة جديدة' : 'Task assigned'],
                ['eventChanges', isRtl ? 'تحديثات الفعاليات' : 'Event changes'],
                ['skillMatches', isRtl ? 'تطابق المهارات وفرص المساعدة' : 'Skill matches']
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 cursor-pointer">
                <span className="text-slate-300">{label}</span>
                <input
                  type="checkbox"
                  checked={notifPrefs[key]}
                  onChange={(e) => handleSaveNotifPrefs({ ...notifPrefs, [key]: e.target.checked })}
                  className="accent-sky-500 h-4 w-4"
                />
              </label>
            ))}
            <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2">
              <span className="text-slate-300">{isRtl ? 'معدل التلخيص' : 'Digest frequency'}</span>
              <select
                value={notifPrefs.digestFrequency}
                onChange={(e) =>
                  handleSaveNotifPrefs({
                    ...notifPrefs,
                    digestFrequency: e.target.value as NotificationPreferences['digestFrequency']
                  })
                }
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
              >
                <option value="instant">{isRtl ? 'فوري' : 'Instant'}</option>
                <option value="daily">{isRtl ? 'يومي' : 'Daily'}</option>
                <option value="weekly">{isRtl ? 'أسبوعي' : 'Weekly'}</option>
                <option value="off">{isRtl ? 'إيقاف' : 'Off'}</option>
              </select>
            </div>
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 cursor-pointer">
              <span className="text-slate-300">{isRtl ? 'تجميع الإشعارات المتشابهة' : 'Group similar events (60m)'}</span>
              <input
                type="checkbox"
                checked={notifPrefs.groupSimilarEvents ?? true}
                onChange={(e) => handleSaveNotifPrefs({ ...notifPrefs, groupSimilarEvents: e.target.checked })}
                className="accent-sky-500 h-4 w-4"
              />
            </label>
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 cursor-pointer">
              <span className="text-slate-300">{isRtl ? 'تذكيرات اختيارية هادئة' : 'Opt-in gentle reminders'}</span>
              <input
                type="checkbox"
                checked={notifPrefs.remindersEnabled ?? true}
                onChange={(e) => handleSaveNotifPrefs({ ...notifPrefs, remindersEnabled: e.target.checked })}
                className="accent-sky-500 h-4 w-4"
              />
            </label>
            <div className="rounded-lg border border-slate-800 bg-slate-950/70 px-3 py-2 space-y-1.5">
              <div className="text-slate-300">{isRtl ? 'ساعات الهدوء (اختياري)' : 'Quiet hours (optional)'}</div>
              <div className="flex items-center gap-2">
                <input
                  type="time"
                  aria-label={isRtl ? 'بداية الهدوء' : 'Quiet hours start'}
                  value={notifPrefs.quietHoursStart || ''}
                  onChange={(e) => handleSaveNotifPrefs({ ...notifPrefs, quietHoursStart: e.target.value })}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                />
                <span className="text-slate-500">→</span>
                <input
                  type="time"
                  aria-label={isRtl ? 'نهاية الهدوء' : 'Quiet hours end'}
                  value={notifPrefs.quietHoursEnd || ''}
                  onChange={(e) => handleSaveNotifPrefs({ ...notifPrefs, quietHoursEnd: e.target.value })}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
