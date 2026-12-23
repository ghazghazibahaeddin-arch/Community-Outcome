'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { PublicChallengeSummary } from '@/lib/services/publicDiscoveryService';
import { Language } from '@/lib/types';
import {
  ArrowLeft,
  CheckCircle2,
  Globe,
  Send,
  Share2,
  ShieldCheck,
  Trophy,
  Users
} from 'lucide-react';

export function ChallengePublicClient({
  challengeId,
  initialData
}: {
  challengeId: string;
  initialData: PublicChallengeSummary | null;
}) {
  const [lang, setLang] = useState<Language>('en');
  const [copied, setCopied] = useState(false);
  const [data] = useState<PublicChallengeSummary | null>(initialData);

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

  if (!data) {
    return (
      <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center space-y-4">
          <Trophy className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="text-lg font-bold">
            {isRtl ? 'التحدي غير متاح للعرض العام' : 'Challenge Not Publicly Listed'}
          </h1>
          <p className="text-xs text-slate-400 leading-relaxed">
            {isRtl
              ? `قد ينتمي هذا التحدي (${challengeId}) إلى مجتمع خاص أو غير موجود.`
              : `This challenge (${challengeId}) may belong to an invite-only community or does not exist.`}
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

  const title = isRtl && data.titleAr ? data.titleAr : data.title;
  const desc = isRtl && data.descriptionAr ? data.descriptionAr : data.description;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <Link
            href={`/community/${encodeURIComponent(data.communitySlug)}`}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            <span>{data.communityName}</span>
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
                  <span>{isRtl ? 'مشاركة التحدي' : 'Share Challenge'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 sm:p-8 space-y-5">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            <span className="rounded bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-amber-300 uppercase">
              {data.mode}
            </span>
            <span className="rounded bg-indigo-500/10 border border-indigo-500/30 px-2 py-0.5 text-indigo-300 uppercase">
              {data.schedule}
            </span>
            <span className="rounded bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-emerald-300 uppercase">
              {data.status}
            </span>
          </div>

          <div className="space-y-2">
            <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
              <Trophy className="h-6 w-6 text-amber-400 shrink-0" />
              <span>{title}</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{desc}</p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">{isRtl ? 'التقدم الحقيقي' : 'Real Progress'}</span>
              <span className="font-mono font-bold text-amber-300">
                {data.currentProgress} / {data.targetCount} ({data.progressPct}%)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-indigo-500 to-amber-400" style={{ width: `${data.progressPct}%` }} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-400">
              <span>{data.participantCount} {isRtl ? 'مشارك' : 'participants'}</span>
              <span>
                {new Date(data.startDate).toLocaleDateString()} — {new Date(data.endDate).toLocaleDateString()}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              href={data.joinUrl}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Users className="h-3.5 w-3.5" />
              <span>{isRtl ? 'انضم وشارك مجاناً' : 'Join & Participate Free'}</span>
            </Link>
            <a
              href={data.telegramDeepLink}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#229ED9]/40 bg-[#229ED9]/10 px-4 py-2 text-xs font-semibold text-[#54bbf0] hover:bg-[#229ED9]/20"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isRtl ? 'افتح في بوت Telegram' : 'Open in Telegram Bot'}</span>
            </a>
          </div>
        </section>

        {data.teamStandings.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white">{isRtl ? 'ترتيب الفرق' : 'Team Standings'}</h2>
            <div className="space-y-2">
              {data.teamStandings.map((t, idx) => (
                <div key={t.teamId} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 p-3">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono text-slate-400">#{idx + 1}</span>
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.color || '#6366f1' }} />
                    <span className="text-xs font-semibold text-white">{isRtl && t.nameAr ? t.nameAr : t.name}</span>
                    <span className="text-[11px] font-mono text-slate-500">({t.memberCount})</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-emerald-400">{t.score}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {data.topContributors.length > 0 && (
          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-3">
            <h2 className="text-sm font-bold text-white">{isRtl ? 'أبرز المساهمين' : 'Top Contributors'}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {data.topContributors.map((c, idx) => (
                <div key={idx} className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950 p-3">
                  {c.passportUrl ? (
                    <Link href={c.passportUrl} className="text-xs font-semibold text-indigo-300 hover:text-indigo-200">
                      #{idx + 1} {c.displayName}
                    </Link>
                  ) : (
                    <span className="text-xs font-semibold text-white">#{idx + 1} {c.displayName}</span>
                  )}
                  <span className="text-xs font-mono font-bold text-amber-300">{c.score}</span>
                </div>
              ))}
            </div>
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
