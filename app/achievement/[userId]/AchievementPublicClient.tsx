'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { PublicAchievementCardData } from '@/lib/services/publicDiscoveryService';
import type { Language } from '@/lib/types';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  ExternalLink,
  Flame,
  Globe,
  HandHelping,
  Heart,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  UserCheck
} from 'lucide-react';

export function AchievementPublicClient({
  userId,
  initialData
}: {
  userId: string;
  initialData: PublicAchievementCardData | null;
}) {
  const [lang, setLang] = useState<Language>('en');
  const [copied, setCopied] = useState(false);
  const [data, setData] = useState<PublicAchievementCardData | null>(initialData);
  const [loadingSelf, setLoadingSelf] = useState(!initialData);

  const isRtl = lang === 'ar';

  useEffect(() => {
    try {
      const saved = localStorage.getItem('cos_lang');
      if (saved === 'ar' || saved === 'en') setLang(saved);
    } catch {
      // ignore
    }
  }, []);

  // If SSR returned null (private card), allow the owner themselves to view their own card via authenticated fetch
  useEffect(() => {
    if (initialData) return;
    let active = true;
    fetch(`/api/public/achievement/${encodeURIComponent(userId)}`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (active && json?.success && json.data) {
          setData(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSelf(false);
      });
    return () => {
      active = false;
    };
  }, [initialData, userId]);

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

  if (loadingSelf) {
    return (
      <div className="min-h-screen bg-[#070b14] text-slate-300 flex items-center justify-center p-4 text-xs">
        Loading achievement card...
      </div>
    );
  }

  if (!data) {
    return (
      <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center space-y-4">
          <ShieldCheck className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="text-lg font-bold">
            {isRtl ? 'بطاقة الإنجازات خاصة' : 'Achievement Card Is Private'}
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isRtl
              ? 'هذا العضو جعل ملفه العام خاصاً أو أن الحساب غير موجود.'
              : 'This member has set their passport to private, or the account does not exist.'}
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

  const shareText = isRtl
    ? `اطلع على بطاقة إنجازاتي الموثقة على Community OS (${data.verifiedContributionsCount} مساهمة موثقة)`
    : `Check out my verified Community OS Achievement Card (${data.verifiedContributionsCount} verified contributions)`;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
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
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              {copied ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'تم النسخ' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'نسخ الرابط' : 'Share Card'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <section className="rounded-3xl border border-indigo-500/30 bg-gradient-to-br from-slate-900 via-slate-950 to-indigo-950/40 p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="h-16 w-16 rounded-2xl bg-gradient-to-tr from-indigo-500 to-emerald-500 flex items-center justify-center text-2xl font-bold text-white shrink-0">
                {data.displayName.charAt(0).toUpperCase()}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-xl sm:text-2xl font-bold text-white">{data.displayName}</h1>
                  {!data.isPublic && (
                    <span className="text-[10px] font-mono rounded bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 text-amber-300">
                      {isRtl ? 'خاص — لك فقط' : 'Private (only you)'}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">
                  {isRtl ? 'بطاقة إنجازات حقيقية مبنية على النشاط الموثق' : 'Real Achievement Card backed by verified activity'}
                </p>
                {data.bio && <p className="text-xs text-slate-300 max-w-xl leading-relaxed pt-1">{data.bio}</p>}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                href={`/p/${encodeURIComponent(data.userId)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <UserCheck className="h-3.5 w-3.5 text-indigo-400" />
                <span>{isRtl ? 'جواز العضو' : 'Passport'}</span>
              </Link>
              <Link
                href={`/recap/${encodeURIComponent(data.userId)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                <span>{isRtl ? 'الملخص الأسبوعي' : 'Weekly Recap'}</span>
              </Link>
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(data.shareUrl)}&text=${encodeURIComponent(shareText)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#229ED9]/40 bg-[#229ED9]/10 px-3 py-1.5 text-xs font-semibold text-[#54bbf0] hover:bg-[#229ED9]/20"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Telegram</span>
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
              <div className="text-[10px] text-slate-400">{isRtl ? 'مساهمات موثقة' : 'Verified Contribs'}</div>
              <div className="text-xl font-bold text-emerald-400 mt-0.5">{data.verifiedContributionsCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
              <div className="text-[10px] text-slate-400">{isRtl ? 'مهام مكتملة' : 'Completed Tasks'}</div>
              <div className="text-xl font-bold text-white mt-0.5">{data.completedTasksCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                <HandHelping className="h-3 w-3 text-indigo-400" />
                <span>{isRtl ? 'مساعدات مقبولة' : 'Helped (Offers)'}</span>
              </div>
              <div className="text-xl font-bold text-indigo-300 mt-0.5">{data.acceptedOffersHelpedCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
              <div className="text-[10px] text-slate-400">{isRtl ? 'نتائج موثقة' : 'Outcomes'}</div>
              <div className="text-xl font-bold text-cyan-300 mt-0.5">{data.verifiedOutcomesCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                <Heart className="h-3 w-3 text-rose-400" />
                <span>Kudos</span>
              </div>
              <div className="text-xl font-bold text-rose-300 mt-0.5">{data.kudosReceivedCount}</div>
            </div>
            <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
              <div className="text-[10px] text-slate-400 flex items-center gap-1">
                <Flame className="h-3 w-3 text-amber-400" />
                <span>{isRtl ? 'أطول سلسلة' : 'Max Streak'}</span>
              </div>
              <div className="text-xl font-bold text-amber-300 mt-0.5">{data.maxStreak}</div>
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-4">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Award className="h-4 w-4 text-amber-400" />
            <span>{isRtl ? 'الشارات المكتسبة فعلياً' : 'Earned Badges'}</span>
            <span className="text-[11px] font-mono text-slate-400">({data.earnedBadges.length})</span>
          </h2>
          {data.earnedBadges.length === 0 ? (
            <p className="text-xs text-slate-500">
              {isRtl ? 'لم تُكتسب شارات بعد. لا تُعرض أي شارات وهمية.' : 'No badges earned yet. No placeholder or fake badges are shown.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {data.earnedBadges.map((b) => (
                <div key={b.id} className="rounded-xl border border-amber-500/20 bg-slate-950 p-3.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-300">{isRtl ? b.titleAr : b.title}</span>
                    <Award className="h-4 w-4 text-amber-400 shrink-0" />
                  </div>
                  {b.communityName && <div className="text-[11px] text-slate-400">{b.communityName}</div>}
                  <div className="text-[10px] font-mono text-slate-500">{new Date(b.awardedAt).toLocaleDateString()}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        {data.verifiedSkills.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'مهارات موثقة أو مزكاة فقط' : 'Verified & Endorsed Skills'}</span>
            </h2>
            <div className="flex flex-wrap gap-2">
              {data.verifiedSkills.map((sk) => (
                <span
                  key={sk.name}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-200"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{sk.name}</span>
                  <span className="text-[10px] font-mono text-emerald-400/80">
                    {sk.verificationSource === 'evidence_verified'
                      ? isRtl
                        ? 'موثقة بدليل'
                        : 'Evidence'
                      : isRtl
                        ? 'مزكاة'
                        : 'Endorsed'}
                  </span>
                </span>
              ))}
            </div>
          </section>
        )}

        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-3">
          <h2 className="text-sm font-bold text-white">{isRtl ? 'أحدث المحطات الموثقة' : 'Recent Verified Milestones'}</h2>
          {data.recentMilestones.length === 0 ? (
            <p className="text-xs text-slate-500">
              {isRtl ? 'لا توجد محطات موثقة مسجلة بعد.' : 'No verified milestones recorded yet.'}
            </p>
          ) : (
            <div className="space-y-2">
              {data.recentMilestones.map((m) => (
                <div key={`${m.kind}_${m.id}`} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{m.title}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {m.kind.toUpperCase()} • {new Date(m.date).toLocaleDateString()}
                    </div>
                  </div>
                  {m.href && (
                    <Link href={m.href} className="text-indigo-400 hover:text-indigo-300 shrink-0">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-indigo-500/20 bg-indigo-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-300">
            {isRtl
              ? 'أنشئ جواز عضويتك وبطاقة إنجازاتك الخاصة مجاناً على Community OS.'
              : 'Build your own free Member Passport and Achievement Card on Community OS.'}
          </div>
          <Link
            href="/auth/signup"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 shrink-0"
          >
            {isRtl ? 'ابدأ مجاناً' : 'Create Free Passport'}
          </Link>
        </section>
      </main>
    </div>
  );
}
