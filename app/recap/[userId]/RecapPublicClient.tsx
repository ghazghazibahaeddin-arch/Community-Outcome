'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { PublicWeeklyRecapData } from '@/lib/services/publicDiscoveryService';
import type { Language } from '@/lib/types';
import {
  ArrowLeft,
  Award,
  Calendar,
  CheckCircle2,
  ExternalLink,
  Globe,
  Send,
  Share2,
  ShieldCheck,
  Sparkles,
  UserCheck
} from 'lucide-react';

export function RecapPublicClient({
  userId,
  initialData
}: {
  userId: string;
  initialData: PublicWeeklyRecapData | null;
}) {
  const [lang, setLang] = useState<Language>('en');
  const [copied, setCopied] = useState(false);
  const [data, setData] = useState<PublicWeeklyRecapData | null>(initialData);
  const [loadingSelf, setLoadingSelf] = useState(!initialData);

  const isRtl = lang === 'ar';

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      try {
        const saved = localStorage.getItem('cos_lang');
        if (saved === 'ar' || saved === 'en') setLang(saved);
      } catch {
        // ignore
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialData) return;
    let active = true;
    fetch(`/api/public/recap/${encodeURIComponent(userId)}`, { credentials: 'include' })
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
        Loading weekly recap...
      </div>
    );
  }

  if (!data) {
    return (
      <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 text-center space-y-4">
          <ShieldCheck className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="text-lg font-bold">
            {isRtl ? 'الملخص الأسبوعي خاص' : 'Weekly Impact Recap Is Private'}
          </h1>
          <p className="text-xs text-slate-400">
            {isRtl
              ? 'هذا العضو أخفى ملخصه الأسبوعي أو أن الملف غير موجود.'
              : 'This member has hidden their weekly recap or the account does not exist.'}
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
            <span>{isRtl ? 'العودة' : 'Return Home'}</span>
          </Link>
        </div>
      </div>
    );
  }

  const statItems = [
    { label: isRtl ? 'مساهمات موثقة' : 'Verified Contribs', value: data.metrics.verifiedContributions, color: 'text-emerald-400' },
    { label: isRtl ? 'مهام مكتملة' : 'Tasks Completed', value: data.metrics.completedTasks, color: 'text-white' },
    { label: isRtl ? 'مساعدات مقبولة' : 'Offers Accepted', value: data.metrics.acceptedOffersHelped, color: 'text-indigo-300' },
    { label: isRtl ? 'تسجيلات حضور' : 'Check-ins', value: data.metrics.checkIns, color: 'text-amber-300' },
    { label: isRtl ? 'إجابات QOTD' : 'QOTD Answered', value: data.metrics.qotdAnswered, color: 'text-cyan-300' },
    { label: isRtl ? 'تقديرات Kudos' : 'Kudos Received', value: data.metrics.kudosReceived, color: 'text-rose-300' },
    { label: isRtl ? 'شارات جديدة' : 'Badges Earned', value: data.metrics.badgesEarned, color: 'text-yellow-300' },
    { label: isRtl ? 'مجتمعات نشطة' : 'Active Communities', value: data.metrics.activeCommunitiesCount, color: 'text-violet-300' },
    { label: isRtl ? 'مشاريع مفتوحة' : 'Open Projects', value: data.metrics.openProjectsProgressed ?? 0, color: 'text-sky-300' },
    { label: isRtl ? 'إثباتات مهارة' : 'Skill Proofs', value: data.metrics.skillProofsSubmitted ?? 0, color: 'text-teal-300' },
    { label: isRtl ? 'مشاركات تحدي' : 'Relay Entries', value: data.metrics.relaySubmissions ?? 0, color: 'text-orange-300' },
    { label: isRtl ? 'تبادلات مكتملة' : 'Skill Exchanges', value: data.metrics.skillExchangesCompleted ?? 0, color: 'text-fuchsia-300' },
    { label: isRtl ? 'جلسات تركيز' : 'Focus Sprints', value: data.metrics.focusSprintsCompleted ?? 0, color: 'text-lime-300' }
  ];

  const shareText = isRtl
    ? `ملخص تأثيري الأسبوعي على Community OS (${data.metrics.verifiedContributions} مساهمة موثقة، ${data.metrics.completedTasks} مهمة مكتملة)`
    : `My Weekly Impact Recap on Community OS (${data.metrics.verifiedContributions} verified contribs, ${data.metrics.completedTasks} tasks completed)`;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100">
      <header className="border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md px-4 py-3 sticky top-0 z-50">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-2">
          <Link href="/" className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-white">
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
              className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              {copied ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Share2 className="h-3.5 w-3.5" />}
              <span>{copied ? (isRtl ? 'تم النسخ' : 'Copied') : isRtl ? 'مشاركة الملخص' : 'Share Recap'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <section className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-slate-900 via-slate-950 to-emerald-950/30 p-6 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[11px] font-mono text-emerald-400">
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  {new Date(data.periodStart).toLocaleDateString()} — {new Date(data.periodEnd).toLocaleDateString()}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-emerald-400" />
                <span>
                  {data.displayName} — {isRtl ? 'ملخص التأثير الأسبوعي' : 'Weekly Impact Recap'}
                </span>
              </h1>
              {!data.isPublic && (
                <span className="inline-block text-[10px] font-mono rounded bg-amber-500/20 border border-amber-500/40 px-2 py-0.5 text-amber-300">
                  {isRtl ? 'خاص — لك فقط' : 'Private (only you)'}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Link
                href={`/achievement/${encodeURIComponent(data.userId)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <Award className="h-3.5 w-3.5 text-amber-400" />
                <span>{isRtl ? 'بطاقة الإنجازات' : 'Achievement Card'}</span>
              </Link>
              <Link
                href={`/p/${encodeURIComponent(data.userId)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800"
              >
                <UserCheck className="h-3.5 w-3.5 text-indigo-400" />
                <span>{isRtl ? 'الجواز' : 'Passport'}</span>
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            {statItems.map((s) => (
              <div key={s.label} className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                <div className="text-[10px] text-slate-400">{s.label}</div>
                <div className={`text-xl font-bold mt-0.5 ${s.color}`}>{s.value}</div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 space-y-3">
          <h2 className="text-sm font-bold text-white">{isRtl ? 'أبرز إنجازات الأسبوع' : 'This Week Highlights'}</h2>
          {!data.hasActivity || data.highlights.length === 0 ? (
            <p className="text-xs text-slate-500">
              {isRtl
                ? 'لا يوجد نشاط مسجل خلال آخر 7 أيام. تُعرض الأرقام الحقيقية فقط.'
                : 'No recorded activity in the last 7 days. Only real verified counts are displayed.'}
            </p>
          ) : (
            <div className="space-y-2">
              {data.highlights.map((h, i) => (
                <div key={i} className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{h.title}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {h.kind.toUpperCase()} • {new Date(h.date).toLocaleDateString()}
                    </div>
                  </div>
                  {h.href && (
                    <Link href={h.href} className="text-emerald-400 hover:text-emerald-300 shrink-0">
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
