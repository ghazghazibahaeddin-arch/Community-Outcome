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
  const [exMsgById, setExMsgById] = useState<Record<string, string>>({});

  // Challenge Relay state
  const [rlTitle, setRlTitle] = useState('');
  const [rlDesc, setRlDesc] = useState('');
  const [rlCat, setRlCat] = useState<RelayChallenge['category']>('skill');
  const [rlSkills, setRlSkills] = useState('');
  const [rlSubById, setRlSubById] = useState<Record<string, string>>({});

  // Feedback Link state
  const [fbTitle, setFbTitle] = useState('');
  const [fbQuestion, setFbQuestion] = useState('');
  const [fbUrl, setFbUrl] = useState('');
  const [fbGuidelines, setFbGuidelines] = useState('');

  // Idea Garden state
  const [idKind, setIdKind] = useState<IdeaEntry['kind']>('idea');
  const [idTitle, setIdTitle] = useState('');
  const [idBody, setIdBody] = useState('');
  const [idInterests, setIdInterests] = useState('');
  const [idRefineById, setIdRefineById] = useState<Record<string, string>>({});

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
              { kind: exKind, title: exTitle, description: exDesc, skills: exSkills, availability: exAvail },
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
          <input value={exAvail} onChange={(e) => setExAvail(e.target.value)} placeholder={isRtl ? 'التوافر' : 'Availability'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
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
                    <div className="flex gap-2">
                      <button type="button" onClick={() => callAction('respond_exchange_match', { matchId: m.id, decision: 'accept' }, 'Mutual exchange accepted!')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">Accept</button>
                      <button type="button" onClick={() => callAction('respond_exchange_match', { matchId: m.id, decision: 'decline' }, 'Proposal declined.')} className="rounded border border-slate-700 px-2.5 py-1 text-[11px] text-slate-300">Decline</button>
                    </div>
                  )}
                  {m.status === 'accepted' && (
                    <button
                      type="button"
                      onClick={() => callAction('respond_exchange_match', { matchId: m.id, decision: 'complete', outcome: { summary: 'Completed skill exchange successfully.', addToPortfolio: true } }, 'Completed & added to Portfolio!')}
                      className="rounded bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      {isRtl ? 'إنهاء وتسجيل النتيجة في Portfolio' : 'Complete & Add to Portfolio'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </form>

        <div className="lg:col-span-3 space-y-3">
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
            const ok = await callAction(
              'create_relay_challenge',
              { title: rlTitle, description: rlDesc, category: rlCat, skillTags: rlSkills },
              isRtl ? 'تم إطلاق التحدي العام بنجاح!' : 'Public Challenge Relay launched!'
            );
            if (ok) { setRlTitle(''); setRlDesc(''); setRlSkills(''); }
          }}
          className="lg:col-span-2 rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-3"
        >
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Flame className="h-4 w-4 text-amber-400" />
            <span>{isRtl ? 'أطلق تحدياً عاماً (Relay)' : 'Launch Challenge Relay'}</span>
          </h3>
          <select value={rlCat} onChange={(e) => setRlCat(e.target.value as any)} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white">
            {['creative', 'skill', 'educational', 'scientific', 'fun', 'project', 'group'].map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input required minLength={3} value={rlTitle} onChange={(e) => setRlTitle(e.target.value)} placeholder={isRtl ? 'عنوان التحدي' : 'Challenge title'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <textarea required minLength={10} rows={3} value={rlDesc} onChange={(e) => setRlDesc(e.target.value)} placeholder={isRtl ? 'وصف وقواعد التحدي' : 'Description & rules'} className="w-full rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-xs text-white" />
          <input value={rlSkills} onChange={(e) => setRlSkills(e.target.value)} placeholder={isRtl ? 'المهارات' : 'Skill tags'} className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white" />
          <button type="submit" disabled={busy} className="w-full rounded-lg bg-amber-600 hover:bg-amber-500 py-2 text-xs font-bold text-white">
            {isRtl ? 'نشر التحدي' : 'Launch Challenge'}
          </button>
        </form>
        <div className="lg:col-span-3 space-y-3">
          {relays.length === 0 ? (
            <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-6 text-xs text-slate-400">
              {isRtl ? 'لا توجد تحديات Relay بعد.' : 'No Challenge Relays yet.'}
            </div>
          ) : (
            relays.map((ch) => (
              <div key={ch.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span className="uppercase text-amber-300 font-semibold">{ch.category} · {ch.difficulty}</span>
                  <span className="font-mono">{ch.participantIds.length} joined · {ch.forkCount} remixes</span>
                </div>
                <div className="text-sm font-bold text-white">{ch.title}</div>
                <p className="text-xs text-slate-300">{ch.description}</p>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/relay/${ch.id}`} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-sky-300">
                    <ExternalLink className="h-3 w-3" /><span>Public Page</span>
                  </Link>
                  <button type="button" onClick={() => callAction('join_relay_challenge', { challengeId: ch.id }, 'Joined challenge!')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">Join</button>
                  <button type="button" onClick={() => callAction('fork_relay_challenge', { challengeId: ch.id }, 'Remixed with attribution!')} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-amber-300">
                    <GitFork className="h-3 w-3" /><span>Remix &amp; Pass</span>
                  </button>
                </div>
                <div className="flex gap-2 pt-2 border-t border-slate-800/80">
                  <input
                    value={rlSubById[ch.id] || ''}
                    onChange={(e) => setRlSubById((m) => ({ ...m, [ch.id]: e.target.value }))}
                    placeholder={isRtl ? 'ملخص نتيجتك (يُضاف لإثبات المهارة اختيارياً)...' : 'Submit result summary...'}
                    className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const s = (rlSubById[ch.id] || '').trim();
                      if (s.length < 10) return;
                      callAction('submit_relay_result', { challengeId: ch.id, summary: s, promoteToSkillProof: true }, 'Result submitted & linked to Skill Proof Lab!');
                      setRlSubById((m) => ({ ...m, [ch.id]: '' }));
                    }}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Submit + Proof
                  </button>
                </div>
              </div>
            ))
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
                    <button type="button" onClick={() => callAction('manage_feedback_request', { requestId: fb.id, close: true }, 'Feedback request closed.')} className="rounded border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300">Close</button>
                  )}
                </div>
                {fb.ownerId === currentUser.id && fb.responses.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-slate-800/80">
                    {fb.responses.slice(0, 3).map((r) => (
                      <div key={r.id} className="flex items-start justify-between gap-2 text-xs text-slate-300">
                        <span><strong>{r.authorName}:</strong> {r.body}</span>
                        {!r.isBest && (
                          <button type="button" onClick={() => callAction('manage_feedback_request', { requestId: fb.id, markBestResponseId: r.id }, 'Highlighted best feedback!')} className="text-[10px] text-emerald-300 shrink-0 hover:underline">
                            Mark Best
                          </button>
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
            ideas.map((ida) => (
              <div key={ida.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                <div className="flex justify-between text-[11px] text-slate-400">
                  <span className="uppercase text-amber-300 font-semibold">{ida.kind}</span>
                  <span className="font-mono">{ida.lineage.length} contributions · {ida.forkCount} forks</span>
                </div>
                <div className="text-sm font-bold text-white">{ida.title}</div>
                <p className="text-xs text-slate-300">{ida.body}</p>
                <div className="flex flex-wrap gap-2">
                  <Link href={`/idea/${ida.id}`} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-sky-300">
                    <ExternalLink className="h-3 w-3" /><span>Public Link</span>
                  </Link>
                  <button type="button" onClick={() => callAction('fork_idea', { ideaId: ida.id }, 'Idea forked with credit!')} className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-amber-300">
                    <GitFork className="h-3 w-3" /><span>Fork</span>
                  </button>
                  <button type="button" onClick={() => callAction('convert_idea_project', { ideaId: ida.id }, 'Converted to Open Project!')} className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
                    {isRtl ? 'تحويل لمشروع' : 'To Project'}
                  </button>
                </div>
                <div className="flex gap-2 pt-2 border-t border-slate-800/80">
                  <input
                    value={idRefineById[ida.id] || ''}
                    onChange={(e) => setIdRefineById((m) => ({ ...m, [ida.id]: e.target.value }))}
                    placeholder={isRtl ? 'أضف تطويراً لسلسلة المساهمات...' : 'Add refinement to lineage...'}
                    className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const b = (idRefineById[ida.id] || '').trim();
                      if (b.length < 5) return;
                      callAction('contribute_idea', { ideaId: ida.id, kind: 'refinement', body: b }, 'Refinement added!');
                      setIdRefineById((m) => ({ ...m, [ida.id]: '' }));
                    }}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Add
                  </button>
                </div>
              </div>
            ))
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
              const remainingSec = Math.max(0, Math.floor((new Date(sp.endsAt).getTime() - nowMs) / 1000));
              const mm = Math.floor(remainingSec / 60);
              const ss = String(remainingSec % 60).padStart(2, '0');
              const joined = sp.participantIds.includes(currentUser.id);
              const myOutcome = sp.outcomesByUser?.[currentUser.id];
              return (
                <div key={sp.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-bold text-white">{sp.title}</span>
                    <span className="font-mono text-emerald-400">{sp.status === 'completed' ? 'Done' : `${mm}:${ss}`}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {sp.scope} · {sp.durationMinutes}m · {sp.participantIds.length} joined
                  </div>
                  {!joined && sp.scope === 'public' && (
                    <button type="button" onClick={() => callAction('join_focus_sprint', { sprintId: sp.id }, 'Joined focus sprint!')} className="rounded bg-indigo-600 px-3 py-1 text-xs font-semibold text-white">Join</button>
                  )}
                  {joined && !myOutcome && (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={spDoneText[sp.id] || ''}
                        onChange={(e) => setSpDoneText((m) => ({ ...m, [sp.id]: e.target.value }))}
                        placeholder={isRtl ? 'ماذا أنجزت؟' : 'What did you finish?'}
                        className="flex-1 rounded border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                      />
                      <button
                        type="button"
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
