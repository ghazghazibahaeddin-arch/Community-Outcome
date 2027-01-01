'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type {
  DiscoveryCategory,
  FeedbackRequest,
  FocusDuration,
  FocusSprint,
  IdeaEntry,
  Language,
  OwnerIntegrationProposal,
  RelayChallenge,
  SkillExchangeListing,
  SkillExchangeMatch,
  User
} from '@/lib/types';
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Flame,
  GitFork,
  Lightbulb,
  MessageSquare,
  Plus,
  Send,
  Share2,
  Timer,
  Users
} from 'lucide-react';

interface Props {
  tab: 'exchange' | 'relay' | 'feedback' | 'ideas' | 'focus' | 'radar';
  currentUser: User;
  lang: Language;
  data: any;
  busy: boolean;
  callAction: (action: string, payload: Record<string, any>, successMsg: string) => Promise<boolean>;
  copyLink: (id: string, path: string) => void;
  copiedId: string | null;
  onNavigateTab: (t: any) => void;
}

export const GrowthExchangeAndFocus: React.FC<Props> = ({
  tab,
  currentUser,
  lang,
  data,
  busy,
  callAction,
  copyLink,
  copiedId,
  onNavigateTab
}) => {
  const isRtl = lang === 'ar';

  // Skill Exchange state
  const [exKind, setExKind] = useState<'offer' | 'need'>('offer');
  const [exTitle, setExTitle] = useState('');
  const [exDesc, setExDesc] = useState('');
  const [exSkills, setExSkills] = useState('');
  const [exAvail, setExAvail] = useState('Flexible');
  const [exHelpType, setExHelpType] = useState<SkillExchangeListing['helpType']>('skill');
  const [exLocationMode, setExLocationMode] = useState<SkillExchangeListing['locationMode']>('remote');
  const [exMsgById, setExMsgById] = useState<Record<string, string>>({});
  const [exOutcomeSummary, setExOutcomeSummary] = useState<Record<string, string>>({});
  const [exOutcomeUrl, setExOutcomeUrl] = useState<Record<string, string>>({});
  const [exAddToPortfolio, setExAddToPortfolio] = useState<Record<string, boolean>>({});
  const [exPortfolioPublic, setExPortfolioPublic] = useState<Record<string, boolean>>({});
  const [exDisputeReasonById, setExDisputeReasonById] = useState<Record<string, string>>({});
  const [copiedOutcomeId, setCopiedOutcomeId] = useState<string | null>(null);

  // Challenge Relay state
  const [rlTitle, setRlTitle] = useState('');
  const [rlDesc, setRlDesc] = useState('');
  const [rlRules, setRlRules] = useState('');
  const [rlGuide, setRlGuide] = useState('');
  const [rlCat, setRlCat] = useState<RelayChallenge['category']>('skill');
  const [rlDifficulty, setRlDifficulty] = useState<RelayChallenge['difficulty']>('medium');
  const [rlSkills, setRlSkills] = useState('');
  const [rlSubmissionMethod, setRlSubmissionMethod] = useState<NonNullable<RelayChallenge['submissionMethod']>>('mixed');
  const [rlDurationDays, setRlDurationDays] = useState('');
  const [rlSubById, setRlSubById] = useState<Record<string, string>>({});
  const [rlPromoteProofById, setRlPromoteProofById] = useState<Record<string, boolean>>({});
  const [rlReviewNoteBySub, setRlReviewNoteBySub] = useState<Record<string, string>>({});
  const [rlRemixNote, setRlRemixNote] = useState<string | null>(null);

  // Feedback Link state
  const [fbTitle, setFbTitle] = useState('');
  const [fbQuestion, setFbQuestion] = useState('');
  const [fbUrl, setFbUrl] = useState('');
  const [fbGuidelines, setFbGuidelines] = useState('');
  const [fbTargetCommunityId, setFbTargetCommunityId] = useState('');
  const [clarifyDraftByResp, setClarifyDraftByResp] = useState<Record<string, string>>({});
  const [clarifyReplyByResp, setClarifyReplyByResp] = useState<Record<string, string>>({});

  // Idea Garden state
  const [idKind, setIdKind] = useState<IdeaEntry['kind']>('idea');
  const [idTitle, setIdTitle] = useState('');
  const [idBody, setIdBody] = useState('');
  const [idInterests, setIdInterests] = useState('');
  const [idRefineById, setIdRefineById] = useState<Record<string, string>>({});
  const [idLineageKindById, setIdLineageKindById] = useState<Record<string, 'refinement' | 'solution' | 'question' | 'collab_offer'>>({});

  // Focus Sprint state + lightweight client countdown (no tracking)
  const [spTitle, setSpTitle] = useState('');
  const [spDuration, setSpDuration] = useState<FocusDuration>(25);
  const [spScope, setSpScope] = useState<'personal' | 'public'>('personal');
  const [spDoneText, setSpDoneText] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Member-to-Owner proposal
  const [propName, setPropName] = useState('');
  const [propPlatform, setPropPlatform] = useState<'telegram' | 'discord'>('telegram');

  useEffect(() => {
    if (tab !== 'focus') return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [tab]);

  const exchangeListings: SkillExchangeListing[] = data?.exchangeListings || [];
  const exchangeMatches: SkillExchangeMatch[] = data?.exchangeMatches || [];
  const exchangeSuggestions: Array<{
    sourceListingId: string;
    sourceListingTitle: string;
    listing: SkillExchangeListing;
    authorName: string;
    sharedSkills: string[];
    matchReasons?: string[];
    score: number;
  }> = data?.exchangeSuggestions || [];
  const relays: RelayChallenge[] = data?.relayChallenges || [];
  const feedbacks: FeedbackRequest[] = data?.feedbackRequests || [];
  const ideas: IdeaEntry[] = data?.ideas || [];
  const sprints: FocusSprint[] = data?.focusSprints || [];
  const proposals: OwnerIntegrationProposal[] = data?.ownerProposals || [];
  const metrics = data?.metrics || {};
  const discovery = data?.discovery || {};
  const hiddenSet = new Set<DiscoveryCategory>(discovery.hiddenCategories || []);

  const toggleDiscoveryCat = (cat: DiscoveryCategory) => {
    const next = new Set(hiddenSet);
    if (next.has(cat)) next.delete(cat);
    else next.add(cat);
    callAction(
      'save_personal_preferences',
      { hiddenDiscoveryCategories: Array.from(next) },
      isRtl ? 'تم تحديث رادار الاكتشاف.' : 'Discovery Radar preferences updated.'
    );
  };

  if (tab === 'exchange') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAction(
              'create_exchange_listing',
              {
                kind: exKind,
                title: exTitle,
                description: exDesc,
                skills: exSkills,
                availability: exAvail,
                helpType: exHelpType,
                locationMode: exLocationMode
              },
              isRtl ? 'تم نشر عرض/طلب تبادل المهارة!' : 'Skill Exchange listing published!'
            );
            if (ok) { setExTitle(''); setExDesc(''); setExSkills(''); }
          }}
          className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Users className="h-4 w-4 text-emerald-400" />
            <span>{isRtl ? 'نشر عرض أو طلب تبادل مهارة' : 'Post Skill Exchange'}</span>
          </h3>
          <div className="flex gap-2">
            {(['offer', 'need'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setExKind(k)}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold ${exKind === k ? 'bg-indigo-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'}`}
              >
                {k === 'offer' ? (isRtl ? 'أستطيع تقديم' : 'I Can Offer') : (isRtl ? 'أحتاج إلى' : 'I Need')}
              </button>
            ))}
          </div>
          <input required minLength={3} value={exTitle} onChange={(e) => setExTitle(e.target.value)} placeholder={isRtl ? 'العنوان' : 'Listing title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <textarea required minLength={10} rows={3} value={exDesc} onChange={(e) => setExDesc(e.target.value)} placeholder={isRtl ? 'اشرح المهارة أو المساعدة المطلوبة' : 'Describe what you offer or need'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
          <input value={exSkills} onChange={(e) => setExSkills(e.target.value)} placeholder={isRtl ? 'المهارات (مفصولة بفاصلة)' : 'Skills (comma-separated)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <div className="grid grid-cols-2 gap-2">
            <select value={exHelpType} onChange={(e) => setExHelpType(e.target.value as SkillExchangeListing['helpType'])} className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white">
              <option value="skill">{isRtl ? 'مهارة' : 'Skill'}</option>
              <option value="review">{isRtl ? 'مراجعة' : 'Review'}</option>
              <option value="mentoring">{isRtl ? 'توجيه' : 'Mentoring'}</option>
              <option value="consultation">{isRtl ? 'استشارة' : 'Consultation'}</option>
              <option value="partner">{isRtl ? 'شريك مشروع' : 'Partner'}</option>
              <option value="knowledge">{isRtl ? 'معرفة' : 'Knowledge'}</option>
            </select>
            <select value={exLocationMode} onChange={(e) => setExLocationMode(e.target.value as SkillExchangeListing['locationMode'])} className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-2 text-xs text-white">
              <option value="remote">{isRtl ? 'عن بُعد' : 'Remote'}</option>
              <option value="hybrid">{isRtl ? 'هجين' : 'Hybrid'}</option>
              <option value="local">{isRtl ? 'محلي' : 'Local'}</option>
            </select>
          </div>
          <input value={exAvail} onChange={(e) => setExAvail(e.target.value)} placeholder={isRtl ? 'التوافر (مثال: مرن، مسائي)' : 'Availability (e.g. Flexible, Evenings)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-bold text-white">
            {isRtl ? 'نشر مجاناً' : 'Publish Listing'}
          </button>

          {exchangeMatches.length > 0 && (
            <div className="pt-4 border-t border-slate-800 space-y-2">
              <div className="text-xs font-bold text-white">{isRtl ? 'طلبات التعاون الخاصة بك' : 'Active Proposals & Consents'}</div>
              {exchangeMatches.map((m) => (
                <div key={m.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1.5">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-indigo-300 font-semibold">{m.status}</span>
                  </div>
                  <p className="text-slate-300">{m.message}</p>
                  {m.recipientId === currentUser.id && m.status === 'pending' && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => callAction('respond_exchange_match', { matchId: m.id, decision: 'accept' }, 'Mutual exchange accepted!')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">Accept</button>
                      <button type="button" onClick={() => callAction('respond_exchange_match', { matchId: m.id, decision: 'decline' }, 'Proposal declined.')} className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300">Decline</button>
                    </div>
                  )}
                  {m.initiatorId === currentUser.id && m.status === 'pending' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => callAction('respond_exchange_match', { matchId: m.id, decision: 'cancel' }, isRtl ? 'تم إلغاء الطلب.' : 'Exchange proposal cancelled.')}
                      className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300"
                    >
                      {isRtl ? 'إلغاء الطلب' : 'Cancel Proposal'}
                    </button>
                  )}
                  {m.status === 'accepted' && (() => {
                    const alreadyConfirmed = Boolean(
                      (m.initiatorId === currentUser.id && m.initiatorCompletedAt) ||
                      (m.recipientId === currentUser.id && m.recipientCompletedAt)
                    );
                    if (alreadyConfirmed) {
                      return (
                        <div className="rounded border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-200">
                          {isRtl ? 'تم تأكيد إنهائك — بانتظار تأكيد الطرف الآخر.' : 'You confirmed completion — waiting for the other participant.'}
                        </div>
                      );
                    }
                    const summaryVal = (exOutcomeSummary[m.id] || '').trim();
                    const urlVal = (exOutcomeUrl[m.id] || '').trim();
                    const addPf = Boolean(exAddToPortfolio[m.id]);
                    const pfPublic = Boolean(exPortfolioPublic[m.id]);
                    return (
                      <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                        <input
                          value={exOutcomeSummary[m.id] || ''}
                          onChange={(e) => setExOutcomeSummary((s) => ({ ...s, [m.id]: e.target.value }))}
                          placeholder={isRtl ? 'سجّل نتيجة التعاون الفعلية...' : 'Record the real outcome summary...'}
                          className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-white"
                        />
                        <input
                          type="url"
                          value={exOutcomeUrl[m.id] || ''}
                          onChange={(e) => setExOutcomeUrl((s) => ({ ...s, [m.id]: e.target.value }))}
                          placeholder={isRtl ? 'رابط الدليل (اختياري)' : 'Evidence URL (optional)'}
                          className="w-full rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-white"
                        />
                        <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={addPf}
                            onChange={(e) => setExAddToPortfolio((s) => ({ ...s, [m.id]: e.target.checked }))}
                            className="accent-indigo-500"
                          />
                          <span>{isRtl ? 'أوافق على إضافة النتيجة إلى Portfolio الخاص بي' : 'Add this outcome to my Portfolio'}</span>
                        </label>
                        {addPf && (
                          <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer ps-4">
                            <input
                              type="checkbox"
                              checked={pfPublic}
                              onChange={(e) => setExPortfolioPublic((s) => ({ ...s, [m.id]: e.target.checked }))}
                              className="accent-emerald-500"
                            />
                            <span>{isRtl ? 'إظهار العنصر للعامة (خاص افتراضياً)' : 'Make Portfolio entry public (private by default)'}</span>
                          </label>
                        )}
                        <button
                          type="button"
                          disabled={busy || summaryVal.length < 5}
                          onClick={() =>
                            callAction(
                              'respond_exchange_match',
                              {
                                matchId: m.id,
                                decision: 'complete',
                                outcome: {
                                  summary: summaryVal,
                                  outcomeUrl: urlVal || undefined,
                                  addToPortfolio: addPf,
                                  portfolioIsPublic: addPf ? pfPublic : false
                                }
                              },
                              addPf
                                ? isRtl
                                  ? 'تم تسجيل النتيجة مع موافقة Portfolio.'
                                  : 'Completion recorded with Portfolio consent.'
                                : isRtl
                                  ? 'تم تسجيل نتيجة التبادل.'
                                  : 'Exchange completion recorded.'
                            )
                          }
                          className="rounded bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-white"
                        >
                          {isRtl ? 'تأكيد الإنهاء وتسجيل النتيجة' : 'Confirm Completion'}
                        </button>
                        <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800/70">
                          <input
                            value={exDisputeReasonById[m.id] || ''}
                            onChange={(e) => setExDisputeReasonById((s) => ({ ...s, [m.id]: e.target.value }))}
                            placeholder={isRtl ? 'سبب الاعتراض/الإلغاء...' : 'Reason for cancel or dispute...'}
                            className="flex-1 min-w-[130px] rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] text-white"
                          />
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              callAction(
                                'respond_exchange_match',
                                {
                                  matchId: m.id,
                                  decision: 'cancel',
                                  outcome: { reason: (exDisputeReasonById[m.id] || '').trim() || undefined }
                                },
                                isRtl ? 'تم إلغاء التعاون.' : 'Exchange cancelled.'
                              )
                            }
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] text-slate-300"
                          >
                            {isRtl ? 'إلغاء' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            disabled={busy || (exDisputeReasonById[m.id] || '').trim().length < 5}
                            onClick={async () => {
                              const ok = await callAction(
                                'respond_exchange_match',
                                {
                                  matchId: m.id,
                                  decision: 'dispute',
                                  outcome: { reason: (exDisputeReasonById[m.id] || '').trim() }
                                },
                                isRtl ? 'تم تسجيل النزاع للمراجعة.' : 'Dispute opened with reason.'
                              );
                              if (ok) setExDisputeReasonById((s) => ({ ...s, [m.id]: '' }));
                            }}
                            className="rounded border border-rose-500/40 bg-rose-950/30 disabled:opacity-50 px-2 py-1 text-[10px] font-semibold text-rose-300"
                          >
                            {isRtl ? 'نزاع' : 'Dispute'}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                  {m.status === 'cancelled' && (
                    <div className="rounded border border-slate-700 bg-slate-900/70 px-2.5 py-1.5 text-[11px] text-slate-300">
                      {isRtl ? 'تم إلغاء هذا التعاون.' : 'This exchange was cancelled.'}
                      {m.cancelReason ? ` — ${m.cancelReason}` : ''}
                    </div>
                  )}
                  {m.status === 'disputed' && (
                    <div className="rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-200">
                      {isRtl ? 'تم فتح نزاع: ' : 'Dispute opened: '}
                      {m.disputeReason || (isRtl ? 'قيد المراجعة.' : 'Under review.')}
                    </div>
                  )}
                  {m.status === 'completed' && (() => {
                    const myPortfolioId =
                      m.initiatorId === currentUser.id ? m.initiatorPortfolioItemId : m.recipientPortfolioItemId;
                    const outcomePath = `/exchange-outcome/${encodeURIComponent(m.id)}`;
                    const outcomeText = `Skill Exchange Completed — ${m.outcomeSummary || 'Mutual collaboration finished.'}${m.outcomeUrl ? ` (${m.outcomeUrl})` : ''}`;
                    return (
                      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-2.5 space-y-1.5 text-[11px]">
                        <div className="font-bold text-emerald-300">
                          {isRtl ? 'سجل النتيجة (Outcome Record)' : 'Outcome Record'}
                        </div>
                        <p className="text-slate-200">{m.outcomeSummary || 'Completed mutually.'}</p>
                        <div className="text-slate-400">
                          {myPortfolioId
                            ? isRtl ? '✓ أُضيف إلى Portfolio الخاص بك (حسب موافقتك).' : '✓ Added to your Portfolio (with your consent).'
                            : isRtl ? 'لم يُضف إلى Portfolio الخاص بك.' : 'Not added to your Portfolio.'}
                        </div>
                        <div className="flex flex-wrap items-center gap-3 pt-0.5">
                          <Link href={outcomePath} className="inline-flex items-center gap-1 text-emerald-300 font-semibold hover:underline">
                            <ExternalLink className="h-3 w-3" /><span>{isRtl ? 'بطاقة النتيجة العامة' : 'Public Outcome Card'}</span>
                          </Link>
                          <Link href={`/exchange/${m.offerListingId}`} className="inline-flex items-center gap-1 text-sky-300 hover:underline">
                            <ExternalLink className="h-3 w-3" /><span>{isRtl ? 'صفحة العرض' : 'Exchange Link'}</span>
                          </Link>
                          {m.outcomeUrl && (
                            <a href={m.outcomeUrl} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:underline">
                              {isRtl ? 'الدليل' : 'Evidence'}
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const abs = typeof window !== 'undefined' ? `${window.location.origin}${outcomePath}` : outcomePath;
                              navigator.clipboard?.writeText(`${outcomeText}\n${abs}`).catch(() => {});
                              setCopiedOutcomeId(m.id);
                              setTimeout(() => setCopiedOutcomeId((cur) => (cur === m.id ? null : cur)), 2000);
                            }}
                            className="inline-flex items-center gap-1 text-slate-300 hover:underline"
                          >
                            <Share2 className="h-3 w-3" />
                            <span>{copiedOutcomeId === m.id ? (isRtl ? 'تم النسخ!' : 'Copied!') : isRtl ? 'نسخ الرابط' : 'Copy Link'}</span>
                          </button>
                          {(() => {
                            const myStoryConsent =
                              m.initiatorId === currentUser.id
                                ? Boolean(m.initiatorWeeklyStoryConsent)
                                : Boolean(m.recipientWeeklyStoryConsent);
                            const bothStoryConsent = Boolean(m.initiatorWeeklyStoryConsent && m.recipientWeeklyStoryConsent);
                            return (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  callAction(
                                    'consent_outcome_weekly_story',
                                    { matchId: m.id, consent: !myStoryConsent },
                                    !myStoryConsent
                                      ? isRtl ? 'تم تسجيل موافقتك لمشاركة القصة الأسبوعية.' : 'Weekly Story consent recorded (requires both parties).'
                                      : isRtl ? 'تم سحب موافقة القصة الأسبوعية.' : 'Weekly Story consent withdrawn.'
                                  )
                                }
                                className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                  bothStoryConsent
                                    ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-300'
                                    : myStoryConsent
                                      ? 'border-amber-500/40 bg-amber-950/30 text-amber-200'
                                      : 'border-slate-700 bg-slate-900 text-slate-300'
                                }`}
                              >
                                {bothStoryConsent
                                  ? isRtl ? '✓ مشارَكة في القصة الأسبوعية' : '✓ Shared to Weekly Story'
                                  : myStoryConsent
                                    ? isRtl ? 'بانتظار موافقة الطرف الآخر' : 'Awaiting Partner Consent'
                                    : isRtl ? 'موافقة القصة الأسبوعية' : 'Weekly Story Consent'}
                              </button>
                            );
                          })()}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>
          )}
        </form>

        <div className="lg:col-span-3 space-y-3">
          {exchangeSuggestions.length > 0 && (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-4 space-y-2.5">
              <div className="text-xs font-bold text-emerald-300">
                {isRtl ? 'توافقات مقترحة لك (دون كشف بيانات تواصل خاصة)' : 'Suggested Matches For Your Listings'}
              </div>
              <p className="text-[11px] text-slate-400">
                {isRtl
                  ? 'مبنية على المهارات والتنسيق والتوافر فقط — وليست ضماناً موثقاً لجودة المهارة.'
                  : 'Matched from shared tags & preferences only — not a verified skill guarantee.'}
              </p>
              {exchangeSuggestions.map((sg) => (
                <div key={`${sg.sourceListingId}-${sg.listing.id}`} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-1.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-white">{sg.listing.title}</span>
                    <span className="text-slate-400">{sg.authorName} · {sg.listing.kind === 'offer' ? (isRtl ? 'يعرض' : 'Offers') : (isRtl ? 'يحتاج' : 'Needs')}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {isRtl ? 'مرتبط بـ: ' : 'Matches: '}<span className="text-slate-200">{sg.sourceListingTitle}</span>
                    {sg.matchReasons && sg.matchReasons.length > 0 ? (
                      <span> · {isRtl ? 'سبب التوافق: ' : 'Why: '}<span className="text-emerald-300">{sg.matchReasons.join(' · ')}</span></span>
                    ) : sg.sharedSkills.length > 0 ? (
                      <span> · {isRtl ? 'المهارات المشتركة: ' : 'Shared: '}<span className="text-emerald-300">{sg.sharedSkills.join(', ')}</span></span>
                    ) : null}
                  </div>
                  <div className="flex gap-2 pt-1">
                    <input
                      value={exMsgById[sg.listing.id] || ''}
                      onChange={(e) => setExMsgById((m) => ({ ...m, [sg.listing.id]: e.target.value }))}
                      placeholder={isRtl ? 'اقترح تعاوناً متبادلاً...' : 'Propose mutual exchange...'}
                      className="flex-1 rounded border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-white"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        const msg = (exMsgById[sg.listing.id] || '').trim();
                        if (msg.length < 5) return;
                        callAction(
                          'propose_exchange',
                          { listingId: sg.listing.id, counterListingId: sg.sourceListingId, message: msg },
                          isRtl ? 'تم إرسال طلب التعاون!' : 'Proposal sent — awaiting mutual consent.'
                        );
                        setExMsgById((m) => ({ ...m, [sg.listing.id]: '' }));
                      }}
                      className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      {isRtl ? 'اقترح' : 'Propose'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {exchangeListings.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
              {isRtl ? 'لا توجد عروض تبادل بعد.' : 'No Skill Exchange listings yet. Publish an Offer or Need to match with peers.'}
            </div>
          ) : (
            exchangeListings.map((ex) => (
              <div key={ex.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className={`font-semibold uppercase ${ex.kind === 'offer' ? 'text-emerald-300' : 'text-amber-300'}`}>{ex.kind === 'offer' ? 'I Can Offer' : 'I Need'}</span>
                  <span className="font-mono text-slate-400">{ex.status} · {ex.locationMode}</span>
                </div>
                <div className="text-sm font-bold text-white">{ex.title}</div>
                <p className="text-xs text-slate-300">{ex.description}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link href={`/exchange/${ex.id}`} className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline">
                    <ExternalLink className="h-3 w-3" /><span>Public Link</span>
                  </Link>
                  <button type="button" onClick={() => copyLink(ex.id, `/exchange/${ex.id}`)} className="inline-flex items-center gap-1 text-[11px] text-slate-300">
                    <Share2 className="h-3 w-3" /><span>{copiedId === ex.id ? 'Copied!' : 'Share'}</span>
                  </button>
                </div>
                {ex.userId !== currentUser.id && ex.status === 'open' && (
                  <div className="flex gap-2 pt-2 border-t border-slate-800/80">
                    <input
                      value={exMsgById[ex.id] || ''}
                      onChange={(e) => setExMsgById((m) => ({ ...m, [ex.id]: e.target.value }))}
                      placeholder={isRtl ? 'اقترح تعاوناً متبادلاً...' : 'Propose mutual exchange...'}
                      className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const msg = (exMsgById[ex.id] || '').trim();
                        if (msg.length < 5) return;
                        callAction('propose_exchange', { listingId: ex.id, message: msg }, 'Proposal sent — awaiting mutual consent.');
                        setExMsgById((m) => ({ ...m, [ex.id]: '' }));
                      }}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Propose
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (tab === 'relay') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const days = Number(rlDurationDays);
            const ok = await callAction(
              'create_relay_challenge',
              {
                title: rlTitle,
                description: rlDesc,
                rules: rlRules.trim() || undefined,
                submissionGuide: rlGuide.trim() || undefined,
                category: rlCat,
                difficulty: rlDifficulty,
                skillTags: rlSkills,
                requiredSkills: rlSkills,
                submissionMethod: rlSubmissionMethod,
                durationDays: Number.isFinite(days) && days > 0 ? days : undefined
              },
              isRtl ? 'تم إطلاق التحدي العام بنجاح!' : 'Public Challenge Relay launched!'
            );
            if (ok) { setRlTitle(''); setRlDesc(''); setRlRules(''); setRlGuide(''); setRlSkills(''); setRlDurationDays(''); }
          }}
          className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400" />
            <span>{isRtl ? 'أطلق تحدياً عاماً (Relay)' : 'Launch Challenge Relay'}</span>
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select value={rlCat} onChange={(e) => setRlCat(e.target.value as any)} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
              {['creative', 'skill', 'educational', 'quick', 'scientific', 'fun', 'project', 'group'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={rlDifficulty} onChange={(e) => setRlDifficulty(e.target.value as RelayChallenge['difficulty'])} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="easy">{isRtl ? 'سهل' : 'Easy'}</option>
              <option value="medium">{isRtl ? 'متوسط' : 'Medium'}</option>
              <option value="hard">{isRtl ? 'متقدم' : 'Hard'}</option>
            </select>
          </div>
          <input required minLength={3} value={rlTitle} onChange={(e) => setRlTitle(e.target.value)} placeholder={isRtl ? 'عنوان التحدي' : 'Challenge title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <textarea required minLength={10} rows={2} value={rlDesc} onChange={(e) => setRlDesc(e.target.value)} placeholder={isRtl ? 'وصف وهدف التحدي' : 'Challenge goal & description'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
          <textarea rows={2} value={rlRules} onChange={(e) => setRlRules(e.target.value)} placeholder={isRtl ? 'القواعد (اختياري)' : 'Rules (optional)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
          <div className="grid grid-cols-2 gap-2">
            <select value={rlSubmissionMethod} onChange={(e) => setRlSubmissionMethod(e.target.value as NonNullable<RelayChallenge['submissionMethod']>)} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
              <option value="mixed">{isRtl ? 'طريقة التسليم: مختلط' : 'Method: Mixed'}</option>
              <option value="link">{isRtl ? 'رابط' : 'Link'}</option>
              <option value="text">{isRtl ? 'نص' : 'Text'}</option>
              <option value="file">{isRtl ? 'ملف' : 'File'}</option>
            </select>
            <input type="number" min={1} max={90} value={rlDurationDays} onChange={(e) => setRlDurationDays(e.target.value)} placeholder={isRtl ? 'المدة بالأيام (اختياري)' : 'Duration days (opt.)'} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          </div>
          <input value={rlGuide} onChange={(e) => setRlGuide(e.target.value)} placeholder={isRtl ? 'ما الذي يجب تسليمه؟ (مثال: رابط مشروع أو ملخص)' : 'What to submit? (e.g. demo link or summary)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <input value={rlSkills} onChange={(e) => setRlSkills(e.target.value)} placeholder={isRtl ? 'المهارات المطلوبة (مفصولة بفاصلة)' : 'Required skills (comma-separated)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-amber-600 hover:bg-amber-500 py-2 text-xs font-bold text-white">
            {isRtl ? 'نشر التحدي' : 'Launch Challenge'}
          </button>
          {rlRemixNote && (
            <div className="rounded-lg border border-sky-500/30 bg-sky-950/30 px-2.5 py-1.5 text-[11px] text-sky-200 break-all">
              {rlRemixNote}
            </div>
          )}
        </form>
        <div className="lg:col-span-3 space-y-3">
          {relays.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
              {isRtl ? 'لا توجد تحديات Relay بعد.' : 'No Challenge Relays yet.'}
            </div>
          ) : (
            relays.map((ch) => {
              const isCreator = ch.creatorId === currentUser.id;
              const isActive = ch.status === 'active';
              const statusClass =
                ch.status === 'active'
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : ch.status === 'closed'
                    ? 'border-amber-500/40 bg-amber-950/40 text-amber-300'
                    : 'border-slate-700 bg-slate-900 text-slate-400';
              return (
                <div key={ch.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="uppercase text-amber-300 font-semibold">{ch.category} · {ch.difficulty}</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${statusClass}`}>
                        {ch.status}
                      </span>
                    </div>
                    <span className="font-mono">{ch.participantIds.length} joined · {ch.forkCount} remixes · {ch.invitePassCount || 0} passed</span>
                  </div>
                  <div className="text-sm font-bold text-white">{ch.title}</div>
                  <p className="text-xs text-slate-300">{ch.description}</p>
                  {(ch.rules || ch.submissionGuide) && (
                    <div className="rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-[11px] text-slate-400 space-y-0.5">
                      {ch.rules && <div><strong className="text-slate-300">{isRtl ? 'القواعد: ' : 'Rules: '}</strong>{ch.rules}</div>}
                      {ch.submissionGuide && <div><strong className="text-slate-300">{isRtl ? 'التسليم: ' : 'Submit: '}</strong>{ch.submissionGuide}</div>}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/relay/${ch.id}`} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-sky-300">
                      <ExternalLink className="h-3 w-3" /><span>Public Page</span>
                    </Link>
                    {isActive && (
                      <>
                        <button type="button" onClick={() => callAction('join_relay_challenge', { challengeId: ch.id }, 'Joined challenge!')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">Join</button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await callAction('pass_relay_challenge', { challengeId: ch.id }, isRtl ? 'تم تسجيل تمرير التحدي ونسخ الرابط!' : 'Challenge passed! Share link copied.');
                            if (ok) copyLink(ch.id, `/relay/${ch.id}`);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-slate-950 px-2.5 py-1 text-[11px] text-sky-300"
                        >
                          <Share2 className="h-3 w-3" /><span>{isRtl ? 'مرّر التحدي' : 'Pass Challenge'}</span>
                        </button>
                      </>
                    )}
                    <button type="button" onClick={() => callAction('fork_relay_challenge', { challengeId: ch.id }, 'Forked with attribution!')} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-amber-300">
                      <GitFork className="h-3 w-3" /><span>{isRtl ? 'نسخ (Fork)' : 'Fork'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        callAction(
                          'remix_relay_challenge',
                          { challengeId: ch.id },
                          isRtl ? 'تم إنشاء Remix مع حفظ النسب!' : 'Remixed with lineage preserved!'
                        )
                      }
                      className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-slate-950 px-2.5 py-1 text-[11px] text-amber-200"
                    >
                      <GitFork className="h-3 w-3" /><span>{isRtl ? 'تعديل (Remix)' : 'Remix'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          const res = await fetch('/api/growth', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'remix_and_pass_relay', payload: { challengeId: ch.id } })
                          });
                          const json = await res.json();
                          if (json?.success && json.result) {
                            const link = json.result.deepLinkPath || json.result.sharePath;
                            const abs = typeof window !== 'undefined' && link ? `${window.location.origin}${link}` : link;
                            if (abs) navigator.clipboard?.writeText(abs).catch(() => {});
                            setRlRemixNote(isRtl ? `تم النسخ والتمرير برابط موقّع: ${abs}` : `Remixed & passed! Signed link copied: ${abs}`);
                          } else {
                            setRlRemixNote(json?.error || 'Could not remix & pass challenge.');
                          }
                        } catch {
                          setRlRemixNote('Network error while remixing & passing.');
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-950/30 px-2.5 py-1 text-[11px] text-sky-200"
                    >
                      <Share2 className="h-3 w-3" /><span>{isRtl ? 'Remix ومرّر' : 'Remix & Pass'}</span>
                    </button>
                    {isCreator && isActive && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => callAction('close_relay_challenge', { challengeId: ch.id, status: 'closed' }, isRtl ? 'تم إغلاق التحدي.' : 'Challenge closed.')}
                        className="rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-1 text-[11px] text-amber-300"
                      >
                        {isRtl ? 'إغلاق التحدي' : 'Close'}
                      </button>
                    )}
                    {isCreator && ch.status === 'closed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => callAction('close_relay_challenge', { challengeId: ch.id, status: 'active' }, isRtl ? 'تمت إعادة فتح التحدي.' : 'Challenge reopened.')}
                        className="rounded border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-1 text-[11px] text-emerald-300"
                      >
                        {isRtl ? 'إعادة فتح' : 'Reopen'}
                      </button>
                    )}
                    {isCreator && ch.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => callAction('close_relay_challenge', { challengeId: ch.id, status: 'archived' }, isRtl ? 'تمت أرشفة التحدي.' : 'Challenge archived.')}
                        className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-400"
                      >
                        {isRtl ? 'أرشفة' : 'Archive'}
                      </button>
                    )}
                  </div>
                  {isActive && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      <div className="flex gap-2">
                        <input
                          value={rlSubById[ch.id] || ''}
                          onChange={(e) => setRlSubById((m) => ({ ...m, [ch.id]: e.target.value }))}
                          placeholder={isRtl ? 'ملخص نتيجتك (10 أحرف على الأقل)...' : 'Submit result summary (min 10 chars)...'}
                          className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const s = (rlSubById[ch.id] || '').trim();
                            if (s.length < 10) return;
                            const promote = Boolean(rlPromoteProofById[ch.id]);
                            callAction(
                              'submit_relay_result',
                              { challengeId: ch.id, summary: s, promoteToSkillProof: promote },
                              promote
                                ? isRtl ? 'تم التسليم والربط بمختبر إثبات المهارة!' : 'Result submitted & linked to Skill Proof Lab!'
                                : isRtl ? 'تم تسليم نتيجة التحدي!' : 'Challenge result submitted!'
                            );
                            setRlSubById((m) => ({ ...m, [ch.id]: '' }));
                          }}
                          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          {rlPromoteProofById[ch.id] ? (isRtl ? 'تسليم + إثبات' : 'Submit + Proof') : (isRtl ? 'تسليم النتيجة' : 'Submit Result')}
                        </button>
                      </div>
                      <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(rlPromoteProofById[ch.id])}
                          onChange={(e) => setRlPromoteProofById((m) => ({ ...m, [ch.id]: e.target.checked }))}
                          className="accent-indigo-500"
                        />
                        <span>{isRtl ? 'أضف النتيجة أيضاً إلى مختبر إثبات المهارة (اختياري)' : 'Also send to Skill Proof Lab for review (optional)'}</span>
                      </label>
                    </div>
                  )}
                  {ch.submissions && ch.submissions.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        {isRtl ? `التسليمات (${ch.submissions.length})` : `Submissions (${ch.submissions.length})`}
                      </div>
                      {ch.submissions.map((sub) => {
                        const rStatus = sub.reviewStatus || 'pending';
                        const rColor =
                          rStatus === 'verified'
                            ? 'text-emerald-300'
                            : rStatus === 'revision_requested'
                              ? 'text-amber-300'
                              : rStatus === 'rejected'
                                ? 'text-rose-300'
                                : 'text-slate-400';
                        return (
                          <div key={sub.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 text-[11px] space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white">{sub.userName}</span>
                              <span className={`font-mono uppercase text-[10px] ${rColor}`}>{rStatus.replace('_', ' ')}</span>
                            </div>
                            <p className="text-slate-300">{sub.summary}</p>
                            {sub.reviewerNote && (
                              <div className="text-[10px] text-amber-200/90">
                                {isRtl ? 'ملاحظة المراجع: ' : 'Reviewer note: '}{sub.reviewerNote}
                              </div>
                            )}
                            {sub.userId === currentUser.id && (
                              <div className="pt-0.5">
                                {sub.promotedToProofId ? (
                                  <Link href={`/proof/${sub.promotedToProofId}`} className="text-[10px] text-emerald-300 hover:underline">
                                    {isRtl ? '✓ مرتبط بإثبات المهارة' : '✓ Linked to Skill Evidence'}
                                  </Link>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      callAction(
                                        'promote_relay_submission_proof',
                                        { challengeId: ch.id, submissionId: sub.id },
                                        isRtl ? 'تم إرسال التسليم كدليل مهارة للمراجعة!' : 'Submission promoted as Skill Evidence for review!'
                                      )
                                    }
                                    className="rounded border border-indigo-500/40 bg-indigo-950/30 px-2 py-0.5 text-[10px] font-semibold text-indigo-300"
                                  >
                                    {isRtl ? 'استخدمه كدليل مهارة' : 'Use as Skill Evidence'}
                                  </button>
                                )}
                              </div>
                            )}
                            {isCreator && sub.userId !== currentUser.id && (
                              <div className="flex flex-wrap gap-1.5 pt-1">
                                <input
                                  value={rlReviewNoteBySub[sub.id] || ''}
                                  onChange={(e) => setRlReviewNoteBySub((m) => ({ ...m, [sub.id]: e.target.value }))}
                                  placeholder={isRtl ? 'ملاحظة اختيارية...' : 'Optional review note...'}
                                  className="flex-1 min-w-[120px] rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[10px] text-white"
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    callAction(
                                      'review_relay_submission',
                                      { challengeId: ch.id, submissionId: sub.id, decision: 'verified', note: (rlReviewNoteBySub[sub.id] || '').trim() || undefined },
                                      isRtl ? 'تم توثيق التسليم!' : 'Submission verified!'
                                    )
                                  }
                                  className="rounded bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white"
                                >
                                  {isRtl ? 'توثيق' : 'Verify'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    callAction(
                                      'review_relay_submission',
                                      { challengeId: ch.id, submissionId: sub.id, decision: 'revision_requested', note: (rlReviewNoteBySub[sub.id] || '').trim() || undefined },
                                      isRtl ? 'تم طلب تعديل.' : 'Revision requested.'
                                    )
                                  }
                                  className="rounded border border-amber-500/40 bg-amber-950/30 px-2 py-1 text-[10px] text-amber-300"
                                >
                                  {isRtl ? 'تعديل' : 'Revise'}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    callAction(
                                      'review_relay_submission',
                                      { challengeId: ch.id, submissionId: sub.id, decision: 'rejected', note: (rlReviewNoteBySub[sub.id] || '').trim() || undefined },
                                      isRtl ? 'تم رفض التسليم.' : 'Submission rejected.'
                                    )
                                  }
                                  className="rounded border border-rose-500/40 bg-rose-950/30 px-2 py-1 text-[10px] text-rose-300"
                                >
                                  {isRtl ? 'رفض' : 'Reject'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  if (tab === 'feedback') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAction(
              'create_feedback_request',
              { title: fbTitle, question: fbQuestion, workUrl: fbUrl || undefined, responseGuidelines: fbGuidelines || undefined },
              isRtl ? 'تم إنشاء رابط طلب المراجعة!' : 'Feedback Link created!'
            );
            if (ok) { setFbTitle(''); setFbQuestion(''); setFbUrl(''); setFbGuidelines(''); }
          }}
          className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <MessageSquare className="h-4 w-4 text-sky-400" />
            <span>{isRtl ? 'إنشاء رابط Feedback لعملك' : 'Create Feedback Link'}</span>
          </h3>
          <input required minLength={3} value={fbTitle} onChange={(e) => setFbTitle(e.target.value)} placeholder={isRtl ? 'عنوان العمل' : 'Work title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <input required minLength={5} value={fbQuestion} onChange={(e) => setFbQuestion(e.target.value)} placeholder={isRtl ? 'ما السؤال المحدد الذي تريد رأياً فيه؟' : 'Specific feedback question'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <input type="url" value={fbUrl} onChange={(e) => setFbUrl(e.target.value)} placeholder={isRtl ? 'رابط العمل (اختياري)' : 'Work URL (optional)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <input value={fbGuidelines} onChange={(e) => setFbGuidelines(e.target.value)} placeholder={isRtl ? 'إرشادات الرد' : 'Response guidelines (optional)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-sky-600 hover:bg-sky-500 py-2 text-xs font-bold text-white">
            {isRtl ? 'إنشاء الرابط العام' : 'Publish Feedback Link'}
          </button>
        </form>
        <div className="lg:col-span-3 space-y-3">
          {feedbacks.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
              {isRtl ? 'لا توجد طلبات مراجعة بعد.' : 'No feedback links yet.'}
            </div>
          ) : (
            feedbacks.map((fb) => (
              <div key={fb.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span className="text-sky-300 font-semibold">{fb.status}</span>
                  <span className="font-mono">{fb.responses.length} replies</span>
                </div>
                <div className="text-sm font-bold text-white">{fb.title}</div>
                <p className="text-xs text-slate-300">{fb.question}</p>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/feedback/${fb.id}`} className="inline-flex items-center gap-1 text-[11px] text-sky-300 hover:underline">
                    <ExternalLink className="h-3 w-3" /><span>Open Public Link</span>
                  </Link>
                  {fb.ownerId === currentUser.id && fb.status === 'open' && (
                    <button type="button" onClick={() => callAction('manage_feedback_request', { requestId: fb.id, close: true }, 'Feedback request closed.')} className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300">
                      {isRtl ? 'إغلاق' : 'Close'}
                    </button>
                  )}
                  {fb.ownerId === currentUser.id && fb.status === 'closed' && (
                    <button type="button" onClick={() => callAction('manage_feedback_request', { requestId: fb.id, reopen: true }, isRtl ? 'تمت إعادة فتح رابط المراجعة.' : 'Feedback request reopened.')} className="rounded border border-sky-500/40 bg-sky-950/30 px-2 py-0.5 text-[11px] text-sky-300">
                      {isRtl ? 'إعادة فتح' : 'Reopen'}
                    </button>
                  )}
                </div>
                {fb.responses.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-800/80">
                    {fb.responses.slice(0, 5).map((r) => (
                      <div key={r.id} className="rounded-lg border border-slate-800/70 bg-slate-950/60 p-2.5 space-y-1.5 text-xs text-slate-300">
                        <div className="flex items-start justify-between gap-2">
                          <span>
                            <strong>{r.authorName}:</strong> {r.body}
                            {r.isBest && <span className="ms-1.5 text-[10px] font-semibold text-emerald-300">★ Best</span>}
                          </span>
                          {fb.ownerId === currentUser.id && (() => {
                            const myComms: Array<{ id: string; name: string }> = Array.isArray(data?.myCommunities) ? data.myCommunities : [];
                            const activeCommId = fbTargetCommunityId || myComms[0]?.id || '';
                            return (
                              <div className="flex flex-wrap items-center justify-end gap-2 shrink-0">
                                {!r.isBest && (
                                  <button type="button" onClick={() => callAction('manage_feedback_request', { requestId: fb.id, markBestResponseId: r.id }, 'Highlighted best feedback!')} className="text-[10px] text-emerald-300 hover:underline">
                                    {isRtl ? 'الأفضل' : 'Mark Best'}
                                  </button>
                                )}
                                {fb.linkedProjectId && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      callAction(
                                        'promote_feedback_project_step',
                                        { requestId: fb.id, responseId: r.id },
                                        isRtl ? 'تمت إضافة الملاحظة كخطوة في المشروع!' : 'Added as a step in the linked project!'
                                      )
                                    }
                                    className="text-[10px] text-indigo-300 hover:underline"
                                  >
                                    {isRtl ? '+ خطوة بالمشروع' : '+ Project Step'}
                                  </button>
                                )}
                                {myComms.length > 0 && activeCommId && (
                                  <>
                                    {myComms.length > 1 && (
                                      <select
                                        value={activeCommId}
                                        onChange={(e) => setFbTargetCommunityId(e.target.value)}
                                        aria-label={isRtl ? 'المجتمع المستهدف' : 'Target community'}
                                        className="rounded border border-slate-700 bg-slate-900 px-1 py-0.5 text-[10px] text-slate-200"
                                      >
                                        {myComms.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                      </select>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        callAction(
                                          'promote_feedback_task',
                                          { requestId: fb.id, responseId: r.id, communityId: activeCommId },
                                          isRtl ? 'تم تحويل الملاحظة إلى مهمة!' : 'Converted feedback to Task!'
                                        )
                                      }
                                      className="text-[10px] text-sky-300 hover:underline"
                                    >
                                      {isRtl ? '+ مهمة' : '+ Task'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        callAction(
                                          'promote_feedback_contribution',
                                          { requestId: fb.id, responseId: r.id, communityId: activeCommId },
                                          isRtl ? 'تم تحويل الملاحظة إلى مساهمة قيد المراجعة!' : 'Converted feedback to pending Contribution!'
                                        )
                                      }
                                      className="text-[10px] text-amber-300 hover:underline"
                                    >
                                      {isRtl ? '+ مساهمة' : '+ Contribution'}
                                    </button>
                                  </>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        {r.clarificationRequest && (
                          <div className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200">
                            {isRtl ? 'طلب توضيح: ' : 'Clarification asked: '}{r.clarificationRequest}
                          </div>
                        )}
                        {r.clarificationReply && (
                          <div className="rounded border border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[11px] text-sky-200">
                            {isRtl ? 'توضيح المجيب: ' : 'Clarification reply: '}{r.clarificationReply}
                          </div>
                        )}
                        {fb.ownerId === currentUser.id && fb.status === 'open' && !r.clarificationRequest && (
                          <div className="flex gap-1.5 pt-1">
                            <input
                              value={clarifyDraftByResp[r.id] || ''}
                              onChange={(e) => setClarifyDraftByResp((m) => ({ ...m, [r.id]: e.target.value }))}
                              placeholder={isRtl ? 'اطلب توضيحاً محدداً...' : 'Ask for clarification...'}
                              className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-white"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const text = (clarifyDraftByResp[r.id] || '').trim();
                                if (text.length < 3) return;
                                callAction('manage_feedback_request', { requestId: fb.id, askClarification: { responseId: r.id, text } }, isRtl ? 'تم إرسال طلب التوضيح.' : 'Clarification requested.');
                                setClarifyDraftByResp((m) => ({ ...m, [r.id]: '' }));
                              }}
                              className="rounded border border-amber-500/40 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-amber-200"
                            >
                              {isRtl ? 'توضيح' : 'Ask'}
                            </button>
                          </div>
                        )}
                        {r.authorId === currentUser.id && r.clarificationRequest && !r.clarificationReply && (
                          <div className="flex gap-1.5 pt-1">
                            <input
                              value={clarifyReplyByResp[r.id] || ''}
                              onChange={(e) => setClarifyReplyByResp((m) => ({ ...m, [r.id]: e.target.value }))}
                              placeholder={isRtl ? 'أضف توضيحك...' : 'Reply to clarification...'}
                              className="flex-1 rounded border border-slate-800 bg-slate-950 px-2 py-1 text-[11px] text-white"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const text = (clarifyReplyByResp[r.id] || '').trim();
                                if (text.length < 3) return;
                                callAction('reply_feedback_clarification', { requestId: fb.id, responseId: r.id, text }, isRtl ? 'تم إرسال التوضيح!' : 'Clarification sent!');
                                setClarifyReplyByResp((m) => ({ ...m, [r.id]: '' }));
                              }}
                              className="rounded bg-sky-600 px-2 py-1 text-[10px] font-semibold text-white"
                            >
                              {isRtl ? 'رد' : 'Reply'}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (tab === 'ideas') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAction(
              'create_idea',
              { kind: idKind, title: idTitle, body: idBody, interests: idInterests, seekingCollaborators: true },
              isRtl ? 'تم نشر الفكرة في حديقة الأفكار!' : 'Added to Idea Garden!'
            );
            if (ok) { setIdTitle(''); setIdBody(''); setIdInterests(''); }
          }}
          className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-amber-300" />
            <span>{isRtl ? 'زراعة فكرة أو سؤال أو حل' : 'Share to Idea Garden'}</span>
          </h3>
          <select value={idKind} onChange={(e) => setIdKind(e.target.value as any)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
            <option value="idea">Idea</option>
            <option value="question">Question</option>
            <option value="solution">Solution</option>
          </select>
          <input required minLength={3} value={idTitle} onChange={(e) => setIdTitle(e.target.value)} placeholder={isRtl ? 'العنوان' : 'Title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <textarea required minLength={10} rows={3} value={idBody} onChange={(e) => setIdBody(e.target.value)} placeholder={isRtl ? 'اشرح الفكرة أو المشكلة' : 'Describe your idea, question, or solution'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
          <input value={idInterests} onChange={(e) => setIdInterests(e.target.value)} placeholder={isRtl ? 'الاهتمامات (مفصولة بفاصلة)' : 'Interests (comma-separated)'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-amber-600 hover:bg-amber-500 py-2 text-xs font-bold text-white">
            {isRtl ? 'نشر الفكرة' : 'Plant Idea'}
          </button>
        </form>
        <div className="lg:col-span-3 space-y-3">
          {ideas.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
              {isRtl ? 'لا توجد أفكار بعد.' : 'Idea Garden is quiet — plant the first idea!'}
            </div>
          ) : (
            ideas.map((ida) => {
              const isAuthor = ida.authorId === currentUser.id;
              const ideaStatus = ida.status || (ida.seekingCollaborators ? 'seeking_collaborator' : 'open');
              const isClosedOrArchived = ideaStatus === 'closed' || ideaStatus === 'archived';
              const statusBadge =
                ideaStatus === 'converted'
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : ideaStatus === 'seeking_collaborator'
                    ? 'border-indigo-500/40 bg-indigo-950/40 text-indigo-300'
                    : isClosedOrArchived
                      ? 'border-slate-700 bg-slate-900 text-slate-400'
                      : 'border-amber-500/40 bg-amber-950/40 text-amber-300';
              return (
                <div key={ida.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <div className="flex items-center gap-2">
                      <span className="uppercase text-amber-300 font-semibold">{ida.kind}</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${statusBadge}`}>
                        {ideaStatus.replace('_', ' ')}
                      </span>
                    </div>
                    <span className="font-mono">{ida.lineage.length} contributions · {ida.forkCount} forks</span>
                  </div>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="text-sm font-bold text-white">{ida.title}</div>
                    {isAuthor && (
                      <select
                        aria-label={isRtl ? 'حالة الفكرة' : 'Idea status'}
                        value={ideaStatus}
                        disabled={busy}
                        onChange={(e) =>
                          callAction(
                            'update_idea_status',
                            { ideaId: ida.id, status: e.target.value },
                            isRtl ? 'تم تحديث حالة الفكرة.' : 'Idea status updated.'
                          )
                        }
                        className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white"
                      >
                        <option value="open">{isRtl ? 'مفتوحة' : 'Open'}</option>
                        <option value="seeking_collaborator">{isRtl ? 'تبحث عن متعاون' : 'Seeking Collaborator'}</option>
                        <option value="converted">{isRtl ? 'محوّلة لمشروع' : 'Converted'}</option>
                        <option value="closed">{isRtl ? 'مغلقة' : 'Closed'}</option>
                        <option value="archived">{isRtl ? 'مؤرشفة' : 'Archived'}</option>
                      </select>
                    )}
                  </div>
                  <p className="text-xs text-slate-300">{ida.body}</p>
                  <div className="flex flex-wrap gap-2">
                    <Link href={`/idea/${ida.id}`} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-sky-300">
                      <ExternalLink className="h-3 w-3" /><span>Public Link</span>
                    </Link>
                    <button type="button" onClick={() => callAction('fork_idea', { ideaId: ida.id }, 'Idea forked with credit!')} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-amber-300">
                      <GitFork className="h-3 w-3" /><span>Fork</span>
                    </button>
                    {!isClosedOrArchived && (
                      <button type="button" onClick={() => callAction('convert_idea_project', { ideaId: ida.id }, 'Converted to Open Project!')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
                        {isRtl ? 'تحويل لمشروع' : 'To Project'}
                      </button>
                    )}
                    {isAuthor && !isClosedOrArchived && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          callAction(
                            'update_idea_status',
                            { ideaId: ida.id, seekingCollaborators: !ida.seekingCollaborators },
                            ida.seekingCollaborators
                              ? isRtl ? 'تم إيقاف طلب متعاون.' : 'Collaborator request paused.'
                              : isRtl ? 'تم تفعيل طلب متعاون!' : 'Now seeking collaborators!'
                          )
                        }
                        className="rounded border border-indigo-500/40 bg-indigo-950/30 px-2.5 py-1 text-[11px] text-indigo-300"
                      >
                        {ida.seekingCollaborators
                          ? isRtl ? 'إيقاف طلب متعاون' : 'Stop Seeking Collab'
                          : isRtl ? 'طلب متعاون' : 'Request Collaborator'}
                      </button>
                    )}
                  </div>
                  {ida.lineage && ida.lineage.length > 0 && (
                    <div className="space-y-1 pt-2 border-t border-slate-800/70">
                      <div className="text-[10px] font-semibold uppercase text-slate-400">
                        {isRtl ? `سلسلة المساهمات (${ida.lineage.length})` : `Contribution Lineage (${ida.lineage.length})`}
                      </div>
                      {ida.lineage.slice(-4).map((ln) => (
                        <div key={ln.id} className="rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-300">
                          <span className="font-semibold text-white">{ln.authorName}</span>
                          <span className="mx-1.5 text-[10px] uppercase text-indigo-300">[{ln.kind.replace('_', ' ')}]</span>
                          <span>{ln.body}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {!isClosedOrArchived && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800/80">
                      <select
                        value={idLineageKindById[ida.id] || 'refinement'}
                        onChange={(e) => setIdLineageKindById((m) => ({ ...m, [ida.id]: e.target.value as any }))}
                        className="rounded border border-slate-800 bg-slate-950 px-2 py-1.5 text-[11px] text-white"
                      >
                        <option value="refinement">{isRtl ? 'تحسين' : 'Refinement'}</option>
                        <option value="solution">{isRtl ? 'حل' : 'Solution'}</option>
                        <option value="question">{isRtl ? 'سؤال' : 'Question'}</option>
                        <option value="collab_offer">{isRtl ? 'عرض تعاون' : 'Offer to Collab'}</option>
                      </select>
                      <input
                        value={idRefineById[ida.id] || ''}
                        onChange={(e) => setIdRefineById((m) => ({ ...m, [ida.id]: e.target.value }))}
                        placeholder={isRtl ? 'أضف مساهمة لسلسلة الأفكار...' : 'Add contribution to lineage...'}
                        className="flex-1 min-w-[140px] rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const b = (idRefineById[ida.id] || '').trim();
                          if (b.length < 5) return;
                          callAction(
                            'contribute_idea',
                            { ideaId: ida.id, kind: idLineageKindById[ida.id] || 'refinement', body: b },
                            isRtl ? 'تمت إضافة المساهمة!' : 'Contribution added to lineage!'
                          );
                          setIdRefineById((m) => ({ ...m, [ida.id]: '' }));
                        }}
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        {isRtl ? 'إضافة' : 'Add'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  if (tab === 'focus') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAction(
              'start_focus_sprint',
              { title: spTitle, durationMinutes: spDuration, scope: spScope },
              isRtl ? 'بدأت جلسة التركيز! بدون أي تتبع أو كاميرا.' : 'Focus Sprint started — zero camera or device tracking.'
            );
            if (ok) setSpTitle('');
          }}
          className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Timer className="h-4 w-4 text-emerald-400" />
            <span>{isRtl ? 'ابدأ جلسة تركيز هادئة' : 'Start a Focus Sprint'}</span>
          </h3>
          <p className="text-[11px] text-slate-400">
            {isRtl ? '10 أو 25 أو 45 دقيقة. لا توجد كاميرا أو مراقبة للجهاز إطلاقاً.' : 'Optional 10, 25, or 45-min focus timer. Zero camera, screen, or device surveillance.'}
          </p>
          <input required minLength={3} value={spTitle} onChange={(e) => setSpTitle(e.target.value)} placeholder={isRtl ? 'المهمة التي ستنجزها' : 'What are you focusing on?'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <div className="flex gap-2">
            {([10, 25, 45] as FocusDuration[]).map((d) => (
              <button key={d} type="button" onClick={() => setSpDuration(d)} className={`flex-1 rounded-lg py-1.5 text-xs font-mono font-bold ${spDuration === d ? 'bg-emerald-600 text-white' : 'border border-slate-700 bg-slate-950 text-slate-300'}`}>
                {d}m
              </button>
            ))}
          </div>
          <select value={spScope} onChange={(e) => setSpScope(e.target.value as any)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
            <option value="personal">{isRtl ? 'جلسة فردية خاصة' : 'Solo (Personal)'}</option>
            <option value="public">{isRtl ? 'جلسة عامة مع الآخرين' : 'Public Co-Focus Session'}</option>
          </select>
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-bold text-white">
            {isRtl ? 'بدء الجلسة' : 'Start Focus Timer'}
          </button>
        </form>
        <div className="lg:col-span-3 space-y-3">
          {sprints.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
              {isRtl ? 'لا توجد جلسات تركيز نشطة حالياً.' : 'No active focus sprints yet.'}
            </div>
          ) : (
            sprints.map((sp) => {
              const endsMs = new Date(sp.endsAt).getTime();
              const remainingSec =
                sp.status === 'paused' && typeof sp.remainingSecondsOnPause === 'number'
                  ? Math.max(0, sp.remainingSecondsOnPause)
                  : Math.max(0, Math.floor((endsMs - nowMs) / 1000));
              const mm = Math.floor(remainingSec / 60);
              const ss = String(remainingSec % 60).padStart(2, '0');
              const isHost = sp.hostUserId === currentUser.id;
              const joined = sp.participantIds.includes(currentUser.id);
              const myOutcome = sp.outcomesByUser?.[currentUser.id];
              const isClosed = sp.status === 'completed' || sp.status === 'cancelled' || sp.status === 'expired';
              const badgeLabel =
                sp.status === 'completed'
                  ? isRtl ? 'مكتملة' : 'Completed'
                  : sp.status === 'paused'
                    ? `${isRtl ? 'متوقفة مؤقتاً' : 'Paused'} · ${mm}:${ss}`
                    : sp.status === 'cancelled'
                      ? isRtl ? 'متوقفة' : 'Stopped'
                      : sp.status === 'expired'
                        ? isRtl ? 'منتهية الصلاحية' : 'Expired'
                        : `${mm}:${ss}`;
              const badgeColor =
                sp.status === 'completed'
                  ? 'text-emerald-400'
                  : sp.status === 'paused'
                    ? 'text-amber-400'
                    : sp.status === 'cancelled' || sp.status === 'expired'
                      ? 'text-slate-400'
                      : 'text-sky-300';
              return (
                <div key={sp.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2.5">
                  <div className="flex justify-between gap-2 text-xs">
                    <span className="font-bold text-white">{sp.title}</span>
                    <span className={`font-mono shrink-0 ${badgeColor}`}>{badgeLabel}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {sp.scope} · {sp.durationMinutes}m · {sp.participantIds.length} joined
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!joined && sp.scope === 'public' && !isClosed && (
                      <button type="button" disabled={busy} onClick={() => callAction('join_focus_sprint', { sprintId: sp.id }, 'Joined focus sprint!')} className="rounded bg-indigo-600 px-3 py-1 text-xs font-semibold text-white">Join</button>
                    )}
                    {isHost && sp.status === 'active' && (
                      <button type="button" disabled={busy} onClick={() => callAction('pause_focus_sprint', { sprintId: sp.id }, isRtl ? 'تم إيقاف الجلسة مؤقتاً.' : 'Focus sprint paused.')} className="rounded border border-amber-600/50 bg-amber-950/30 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
                        {isRtl ? 'إيقاف مؤقت' : 'Pause'}
                      </button>
                    )}
                    {isHost && sp.status === 'paused' && (
                      <button type="button" disabled={busy} onClick={() => callAction('resume_focus_sprint', { sprintId: sp.id }, isRtl ? 'تم استئناف الجلسة!' : 'Focus sprint resumed!')} className="rounded border border-emerald-600/50 bg-emerald-950/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                        {isRtl ? 'استئناف' : 'Resume'}
                      </button>
                    )}
                    {isHost && (sp.status === 'active' || sp.status === 'paused') && (
                      <button type="button" disabled={busy} onClick={() => callAction('cancel_focus_sprint', { sprintId: sp.id }, isRtl ? 'تم إنهاء الجلسة.' : 'Focus sprint stopped.')} className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300">
                        {isRtl ? 'إيقاف' : 'Stop'}
                      </button>
                    )}
                  </div>
                  {joined && !myOutcome && sp.status !== 'cancelled' && (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={spDoneText[sp.id] || ''}
                        onChange={(e) => setSpDoneText((m) => ({ ...m, [sp.id]: e.target.value }))}
                        placeholder={isRtl ? 'ماذا أنجزت؟' : 'What did you finish?'}
                        className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          const s = (spDoneText[sp.id] || '').trim();
                          if (s.length < 3) return;
                          callAction('complete_focus_sprint', { sprintId: sp.id, summary: s }, 'Logged to your Weekly Story!');
                        }}
                        className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  {myOutcome && <div className="text-xs text-emerald-300">✓ {myOutcome.summary}</div>}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // TAB: PERSONAL DISCOVERY RADAR + MEMBER-TO-OWNER PROPOSAL + REAL METRICS
  const cats: DiscoveryCategory[] = ['people', 'projects', 'rooms', 'challenges', 'exchange', 'ideas', 'feedback', 'skills', 'resources'];
  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-white">
          <Compass className="h-4 w-4 text-indigo-400" />
          <span>{isRtl ? 'رادار الاكتشاف الشخصي (أخفِ ما لا يهمك)' : 'Personal Discovery Radar (Toggle Categories)'}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          {cats.map((c) => {
            const hidden = hiddenSet.has(c);
            return (
              <button
                key={c}
                type="button"
                onClick={() => toggleDiscoveryCat(c)}
                className={`rounded-lg px-3 py-1 text-xs font-medium ${hidden ? 'border border-slate-800 bg-slate-950 text-slate-500 line-through' : 'bg-indigo-600/20 border border-indigo-500/40 text-indigo-200'}`}
              >
                {c}
              </button>
            );
          })}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
            <div className="font-bold text-white">Open Rooms ({discovery.rooms?.length || 0})</div>
            {(discovery.rooms || []).slice(0, 3).map((r: any) => (
              <Link key={r.id} href={`/room/${r.id}`} className="block text-sky-300 hover:underline truncate">{r.title}</Link>
            ))}
            <button type="button" onClick={() => onNavigateTab('rooms')} className="text-[11px] text-slate-400 hover:text-white">Manage Rooms →</button>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
            <div className="font-bold text-white">Public Projects ({discovery.projects?.length || 0})</div>
            {(discovery.projects || []).slice(0, 3).map((p: any) => (
              <Link key={p.id} href={`/project/${p.id}`} className="block text-emerald-300 hover:underline truncate">{p.title}</Link>
            ))}
            <button type="button" onClick={() => onNavigateTab('projects')} className="text-[11px] text-slate-400 hover:text-white">Manage Projects →</button>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-1.5">
            <div className="font-bold text-white">Challenges &amp; Exchange ({(discovery.challenges?.length || 0) + (discovery.exchange?.length || 0)})</div>
            {(discovery.challenges || []).slice(0, 2).map((c: any) => (
              <Link key={c.id} href={`/relay/${c.id}`} className="block text-amber-300 hover:underline truncate">{c.title}</Link>
            ))}
            {(discovery.exchange || []).slice(0, 2).map((e: any) => (
              <Link key={e.id} href={`/exchange/${e.id}`} className="block text-indigo-300 hover:underline truncate">{e.title}</Link>
            ))}
          </div>
        </div>
        {(discovery.resources || []).length > 0 && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 space-y-2 text-xs">
            <div className="font-bold text-white">
              {isRtl ? `الموارد العامة القابلة للتطوير (${discovery.resources.length})` : `Public Resources (${discovery.resources.length})`}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(discovery.resources || []).slice(0, 4).map((res: any) => (
                <div key={res.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-900/60 px-3 py-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-100 truncate">{res.title}</div>
                    {res.summary && <div className="text-[11px] text-slate-400 truncate">{res.summary}</div>}
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      callAction(
                        'fork_resource',
                        { articleId: res.id },
                        isRtl ? 'تم نسخ المورد إلى حديقة الأفكار مع حفظ نسب المصدر!' : 'Resource remixed to Idea Garden with credit!'
                      )
                    }
                    className="shrink-0 inline-flex items-center gap-1 rounded border border-amber-500/40 bg-slate-950 px-2 py-1 text-[10px] font-semibold text-amber-300 hover:bg-slate-900"
                  >
                    <GitFork className="h-3 w-3" />
                    <span>{isRtl ? 'نسخ' : 'Remix'}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Member-to-Owner Suggestion Link */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Send className="h-4 w-4 text-emerald-400" />
          <span>{isRtl ? 'اقترح على مالك مجموعتك ربط المجتمع (بدون إرسال تلقائي)' : 'Suggest Community Integration to Your Group Owner'}</span>
        </h3>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await callAction('create_owner_proposal', { groupName: propName, platform: propPlatform }, 'Safe owner proposal link generated!');
            if (ok) setPropName('');
          }}
          className="flex flex-wrap gap-2"
        >
          <select value={propPlatform} onChange={(e) => setPropPlatform(e.target.value as any)} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
            <option value="telegram">Telegram Group</option>
            <option value="discord">Discord Server</option>
          </select>
          <input required value={propName} onChange={(e) => setPropName(e.target.value)} placeholder={isRtl ? 'اسم المجموعة أو الخادم' : 'Group / Server name'} className="flex-1 min-w-[200px] rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <button type="submit" disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white">
            <Plus className="h-3.5 w-3.5" /><span>Generate Proposal</span>
          </button>
        </form>
        {proposals.length > 0 && (
          <div className="space-y-1.5 text-xs">
            {proposals.slice(0, 3).map((pr) => (
              <div key={pr.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                <span className="text-slate-200">{pr.groupName} ({pr.platform}) · <span className="font-mono text-emerald-300">{pr.proposalCode}</span></span>
                <div className="flex items-center gap-3 text-[11px]">
                  <Link href={`/integrate/${encodeURIComponent(pr.proposalCode)}`} className="text-emerald-300 hover:underline">
                    {isRtl ? 'معاينة' : 'Preview'}
                  </Link>
                  <button type="button" onClick={() => copyLink(pr.id, `/integrate/${encodeURIComponent(pr.proposalCode)}`)} className="text-sky-300 hover:underline">
                    {copiedId === pr.id ? (isRtl ? 'تم النسخ!' : 'Copied!') : isRtl ? 'نسخ رابط المالك' : 'Copy Owner Link'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Real Value-Focused Growth Metrics */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
        <h3 className="text-sm font-bold text-white">{isRtl ? 'مؤشرات القيمة الفعلية (بدون أرقام وهمية)' : 'Real Value & Organic Growth Metrics'}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          {[
            { label: 'Weekly Value Users', val: metrics.weeklyValueProducers ?? 0 },
            { label: 'First Action Rate', val: `${metrics.firstActionCompletionPct ?? 0}%` },
            { label: 'Projects Progressed', val: `${metrics.projectsProgressed ?? 0}/${metrics.projectsStarted ?? 0}` },
            { label: 'Proofs Submitted', val: metrics.proofsSubmitted ?? 0 },
            { label: 'Feedback Answered', val: metrics.feedbackRequestsAnswered ?? 0 },
            { label: 'Active Open Rooms', val: metrics.openRoomsActive ?? 0 },
            { label: 'Forks & Remixes', val: metrics.totalForksAndRemixes ?? 0 },
            { label: 'Focus Completed', val: metrics.focusSprintsCompleted ?? 0 }
          ].map((m) => (
            <div key={m.label} className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
              <div className="text-[11px] text-slate-400">{m.label}</div>
              <div className="text-lg font-bold font-mono text-white mt-0.5 tabular-nums">{m.val}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
