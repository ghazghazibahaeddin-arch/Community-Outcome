'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PublicCommunitySummary } from '@/lib/services/publicDiscoveryService';
import { Language } from '@/lib/types';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Globe,
  HandHelping,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  Trophy,
  Users
} from 'lucide-react';

export function CommunityPublicClient({
  slug,
  initialData
}: {
  slug: string;
  initialData: PublicCommunitySummary | null;
}) {
  const [lang, setLang] = useState<Language>('en');
  const [copied, setCopied] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinStatus, setJoinStatus] = useState<'idle' | 'joined' | 'already' | 'pending' | 'error'>('idle');
  const [joinMsg, setJoinMsg] = useState<string>('');
  const [data] = useState<PublicCommunitySummary | null>(initialData);

  const isRtl = lang === 'ar';

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cos_lang');
      if (saved === 'ar' || saved === 'en') setLang(saved);
    } catch {
      // ignore
    }
  }, []);

  const toggleLang = () => {
    setLang((p) => {
      const next: Language = p === 'en' ? 'ar' : 'en';
      try {
        localStorage.setItem('cos_lang', next);
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleShare = async () => {
    try {
      if (typeof window !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      // ignore
    }
  };

  const handleJoin = async () => {
    if (!data || joining) return;
    setJoining(true);
    setJoinMsg('');
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'request_join_community',
          payload: { communityId: data.id, slug: data.slug }
        })
      });
      if (res.status === 401) {
        if (typeof window !== 'undefined') {
          window.location.href = `/auth/signup?next=${encodeURIComponent(`/community/${data.slug}`)}`;
        }
        return;
      }
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setJoinStatus('error');
        setJoinMsg(json?.error || (isRtl ? 'تعذر إرسال طلب الانضمام.' : 'Unable to join community.'));
        return;
      }
      const st = json.result?.status;
      if (st === 'already_member') {
        setJoinStatus('already');
        setJoinMsg(isRtl ? 'أنت عضو بالفعل في هذا المجتمع.' : 'You are already a member of this community.');
      } else if (st === 'pending') {
        setJoinStatus('pending');
        setJoinMsg(isRtl ? 'تم إرسال طلب الانضمام لمراجعة المالك.' : 'Join request submitted for owner approval.');
      } else {
        setJoinStatus('joined');
        setJoinMsg(isRtl ? 'تم انضمامك بنجاح! افتح لوحة التحكم للبدء.' : 'Joined successfully! Open your workspace to get started.');
      }
    } catch {
      setJoinStatus('error');
      setJoinMsg(isRtl ? 'خطأ في الاتصال بالخادم.' : 'Network error while joining.');
    } finally {
      setJoining(false);
    }
  };

  if (!data) {
    return (
      <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center space-y-4">
          <ShieldCheck className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="text-lg font-bold">
            {isRtl ? 'المجتمع غير متاح للعرض العام' : 'Community Not Publicly Listed'}
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isRtl
              ? `قد يكون هذا المجتمع (${slug}) خاصاً بدعوة فقط أو غير موجود.`
              : `This community (${slug}) may be invite-only or does not exist.`}
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{isRtl ? 'العودة إلى Community OS' : 'Return to Community OS'}</span>
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sticky top-0 z-50">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors">
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            <span>Community OS</span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLang}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <Globe className="h-3.5 w-3.5 text-indigo-400" />
              <span>{lang === 'en' ? 'العربية' : 'English'}</span>
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-400">{isRtl ? 'تم النسخ' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{isRtl ? 'مشاركة' : 'Share'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="flex items-start gap-4">
              <div className="h-16 w-16 rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-2xl font-bold text-white shrink-0">
                {data.name.charAt(0).toUpperCase()}
              </div>
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold text-white">{data.name}</h1>
                  <span className="text-[11px] font-mono rounded-md bg-indigo-500/10 border border-indigo-500/30 px-2 py-0.5 text-indigo-300">
                    {data.category}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">{data.description}</p>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-slate-400">
                  {data.platforms.telegram && (
                    <span className="rounded bg-[#229ED9]/10 border border-[#229ED9]/30 px-2 py-0.5 text-[#54bbf0]">
                      Telegram Connected
                    </span>
                  )}
                  {data.platforms.discord && (
                    <span className="rounded bg-[#5865F2]/10 border border-[#5865F2]/30 px-2 py-0.5 text-[#8ea1ff]">
                      Discord Connected
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap sm:flex-col gap-2 shrink-0">
              <button
                type="button"
                onClick={handleJoin}
                disabled={joining || joinStatus === 'joined' || joinStatus === 'pending' || joinStatus === 'already'}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
              >
                <Users className="h-3.5 w-3.5" />
                <span>
                  {joining
                    ? isRtl
                      ? 'جارٍ الانضمام...'
                      : 'Joining...'
                    : joinStatus === 'joined' || joinStatus === 'already'
                      ? isRtl
                        ? 'أنت عضو'
                        : 'Joined'
                      : joinStatus === 'pending'
                        ? isRtl
                          ? 'الطلب قيد المراجعة'
                          : 'Request Pending'
                        : isRtl
                          ? 'انضم للمجتمع مجاناً'
                          : 'Join / Request Access'}
                </span>
              </button>
              {joinMsg && (
                <div className={`text-[11px] max-w-[200px] ${joinStatus === 'error' ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {joinMsg}
                </div>
              )}
              <a
                href={data.telegramDeepLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#229ED9]/40 bg-[#229ED9]/10 px-4 py-2 text-xs font-semibold text-[#54bbf0] hover:bg-[#229ED9]/20"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isRtl ? 'فتح في Telegram' : 'Open in Telegram'}</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-slate-800/80">
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'الأعضاء الموثقون' : 'Verified Members'}</div>
              <div className="text-lg font-bold text-white mt-0.5">{data.memberCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'نتائج موثقة' : 'Verified Outcomes'}</div>
              <div className="text-lg font-bold text-emerald-400 mt-0.5">{data.verifiedOutcomesCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'تحديات نشطة' : 'Active Challenges'}</div>
              <div className="text-lg font-bold text-amber-400 mt-0.5">{data.activeChallengesCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
              <div className="text-[11px] text-slate-400">{isRtl ? 'فعاليات قادمة' : 'Upcoming Events'}</div>
              <div className="text-lg font-bold text-indigo-400 mt-0.5">{data.upcomingEventsCount}</div>
            </div>
          </div>
        </section>

        {data.activeChallenges.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Trophy className="h-4 w-4 text-amber-400" />
              <span>{isRtl ? 'التحديات النشطة' : 'Active Challenges'}</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.activeChallenges.map((ch) => (
                <Link
                  key={ch.id}
                  href={`/challenge/${encodeURIComponent(ch.id)}`}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5 hover:border-indigo-500/50 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-xs font-bold text-white">{isRtl && ch.titleAr ? ch.titleAr : ch.title}</h3>
                    <span className="text-[10px] font-mono text-amber-300 shrink-0">{ch.progressPct}%</span>
                  </div>
                  <p className="text-[11px] text-slate-400 line-clamp-2">{ch.description}</p>
                  <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-amber-400" style={{ width: `${ch.progressPct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                    <span>{ch.currentProgress}/{ch.targetCount}</span>
                    <span>{ch.participantCount} {isRtl ? 'مشارك' : 'participants'}</span>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Calendar className="h-4 w-4 text-indigo-400" />
              <span>{isRtl ? 'الفعاليات القادمة' : 'Upcoming Events'}</span>
            </h2>
            {data.upcomingEvents.length === 0 ? (
              <p className="text-xs text-slate-500">{isRtl ? 'لا توجد فعاليات قادمة معلنة حالياً.' : 'No upcoming public events scheduled right now.'}</p>
            ) : (
              <div className="space-y-2.5">
                {data.upcomingEvents.map((ev) => (
                  <div key={ev.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="text-xs font-semibold text-white">{ev.title}</div>
                    <div className="text-[11px] text-slate-400 flex flex-wrap gap-3 font-mono">
                      <span>{new Date(ev.date).toLocaleDateString()}</span>
                      <span>{ev.location}</span>
                      <span>{ev.rsvpCount} RSVP</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <HandHelping className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'طلبات مساعدة مفتوحة' : 'Open Public Help Requests'}</span>
            </h2>
            {data.openRequests.length === 0 ? (
              <p className="text-xs text-slate-500">{isRtl ? 'لا توجد طلبات عامة مفتوحة حالياً.' : 'No open public help requests right now.'}</p>
            ) : (
              <div className="space-y-2.5">
                {data.openRequests.map((req) => (
                  <div key={req.id} className="rounded-xl border border-slate-800 bg-slate-950 p-3 space-y-1">
                    <div className="text-xs font-semibold text-white">{req.title}</div>
                    <div className="text-[10px] text-slate-400 font-mono flex items-center gap-2">
                      <span>{req.category}</span>
                      <span>•</span>
                      <span className="uppercase">{req.priority}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {data.publicOutcomes.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'النتائج الموثقة' : 'Verified Public Outcomes'}</span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {data.publicOutcomes.map((o) => (
                <Link
                  key={o.id}
                  href={`/outcome/${encodeURIComponent(o.id)}`}
                  className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-1.5 hover:border-emerald-500/40 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{o.objective}</span>
                    <ExternalLink className="h-3 w-3 text-slate-500 shrink-0" />
                  </div>
                  <p className="text-[11px] text-slate-300 line-clamp-2">{o.deliveredResult}</p>
                </Link>
              ))}
            </div>
          </section>
        )}

        {data.rules.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-400" />
              <span>{isRtl ? 'قواعد المجتمع' : 'Community Guidelines'}</span>
            </h2>
            <ul className="space-y-1.5 text-xs text-slate-300 list-disc list-inside">
              {data.rules.map((rule, idx) => (
                <li key={idx}>{rule}</li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <footer className="border-t border-slate-800/80 bg-slate-950 py-6 text-center">
        <Link href="/" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-indigo-400 font-mono">
          <ShieldCheck className="h-4 w-4 text-indigo-400" />
          <span>Powered by <strong className="text-white">Community OS</strong></span>
        </Link>
      </footer>
    </div>
  );
}
