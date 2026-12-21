'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Send,
  ShieldCheck,
  Trophy,
  Users
} from 'lucide-react';

interface ImpactPayload {
  community: {
    id: string;
    name: string;
    slug: string;
    category: string;
    description: string;
    avatar: string | null;
    hubUrl: string;
    impactUrl: string;
    badgeUrl: string;
    telegramConnected: boolean;
    telegramGroupTitle: string | null;
    telegramBotUrl: string;
    discordConnected: boolean;
    discordServerName: string | null;
  };
  metrics: {
    verifiedOutcomes: number;
    weeklyVerifiedOutcomes: number;
    completedTasks: number;
    openRequests: number;
    activeMembers: number;
  };
  leaderboard: Array<{
    userId: string | null;
    name: string;
    avatar: string | null;
    verifiedCount: number;
    weeklyCount: number;
    passportUrl: string | null;
  }>;
  recentOutcomes: Array<{
    id: string;
    title: string;
    date: string;
    contributorName: string;
    proofUrl: string;
  }>;
  openRequests: Array<{
    id: string;
    title: string;
    priority: string;
    status: string;
    createdAt: string;
  }>;
  referralStats: {
    linksCreated: number;
    clicks: number;
    conversions: number;
  };
}

export default function CommunityImpactPage() {
  const params = useParams<{ slug: string }>();
  const slug = typeof params?.slug === 'string' ? params.slug : '';
  const [data, setData] = useState<ImpactPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lang, setLang] = useState<'en' | 'ar'>('en');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const isAr = lang === 'ar';

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('cos_lang');
      if (saved === 'ar' || saved === 'en') setLang(saved);
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleLang = () => {
    setLang((p) => {
      const next = p === 'en' ? 'ar' : 'en';
      try {
        window.localStorage.setItem('cos_lang', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/impact/${encodeURIComponent(slug)}`, { cache: 'no-store' })
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json?.success) {
          setError(json?.error || (isAr ? 'صفحة أثر المجتمع غير متوفرة.' : 'Community impact page not found.'));
          setData(null);
        } else {
          setData(json as ImpactPayload);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err?.message || (isAr ? 'تعذر تحميل تقرير الأثر.' : 'Failed to load impact report.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [slug, reloadNonce]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) {
          setCopiedKey(key);
          setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
        }
      } catch {
        // ignore fallback clipboard error
      }
    }
  };

  if (loading) {
    return (
      <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#0a0e17] text-slate-100 flex items-center justify-center p-6">
        <div className="text-sm text-slate-400">
          {isAr ? 'جاري تحميل تقرير الأثر الموثّق…' : 'Loading verified impact report…'}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#0a0e17] text-slate-100 flex flex-col items-center justify-center p-6 gap-4 text-center">
        <ShieldCheck className="h-10 w-10 text-slate-500" />
        <h1 className="text-xl font-bold text-white">
          {isAr ? 'تقرير المجتمع غير متاح' : 'Community report unavailable'}
        </h1>
        <p className="text-sm text-slate-400 max-w-md">
          {error || (isAr ? 'تعذر العثور على هذا المجتمع.' : 'This community could not be found.')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#101724] px-4 py-2 text-sm font-semibold text-slate-200 hover:border-slate-500"
          >
            <span>{isAr ? 'إعادة المحاولة' : 'Try Again'}</span>
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>{isAr ? 'العودة إلى Community OS' : 'Back to Community OS'}</span>
          </Link>
        </div>
      </div>
    );
  }

  const { community, metrics, leaderboard, recentOutcomes, openRequests } = data;
  const badgeMarkdown = `[![${community.name} Verified Outcomes](${community.badgeUrl})](${community.impactUrl})`;
  const telegramShareUrl = `https://t.me/share/url?url=${encodeURIComponent(community.impactUrl)}&text=${encodeURIComponent(
    `${community.name} — ${metrics.verifiedOutcomes} verified outcomes on Community OS`
  )}`;
  const xShareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(
    `${community.name} has logged ${metrics.verifiedOutcomes} verified community outcomes on Community OS.`
  )}&url=${encodeURIComponent(community.impactUrl)}`;

  return (
    <div dir={isAr ? 'rtl' : 'ltr'} className="min-h-screen bg-[#0a0e17] text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-[#0a0e17]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-5 py-3.5">
          <Link href="/" className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            Community OS
          </Link>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={toggleLang}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors"
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isAr ? 'EN' : 'العربية'}</span>
            </button>
            <a
              href={community.hubUrl}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
            >
              <span>{isAr ? 'انضم للمجتمع' : 'Join Community'}</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-10 space-y-10">
        {/* Hero */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-slate-800/80 pb-8">
          <div className="space-y-3 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span>{community.category}</span>
              <span aria-hidden="true">·</span>
              <span>{isAr ? 'تقرير أثر موثّق' : 'Verified Impact Report'}</span>
              {community.telegramConnected && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Telegram</span>
                </>
              )}
              {community.discordConnected && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Discord</span>
                </>
              )}
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white [text-wrap:balance]">
              {community.name}
            </h1>
            <p className="text-sm sm:text-base text-slate-400 leading-relaxed">{community.description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleCopy('page', community.impactUrl)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101724] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 transition-colors"
            >
              {copiedKey === 'page' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'page' ? (isAr ? 'تم النسخ' : 'Copied') : isAr ? 'نسخ الرابط' : 'Copy Link'}</span>
            </button>
            <a
              href={telegramShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101724] px-3.5 py-2 text-xs font-semibold text-sky-300 hover:border-sky-500/60 transition-colors"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isAr ? 'مشاركة تيليغرام' : 'Share Telegram'}</span>
            </a>
            <a
              href={xShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#101724] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{isAr ? 'مشاركة على X' : 'Share on X'}</span>
            </a>
          </div>
        </section>

        {/* Clean Single-Elevation Metric Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: isAr ? 'المخرجات الموثّقة' : 'Verified Outcomes', value: metrics.verifiedOutcomes, sub: isAr ? `${metrics.weeklyVerifiedOutcomes} خلال 7 أيام` : `${metrics.weeklyVerifiedOutcomes} in last 7 days` },
            { label: isAr ? 'المهام المكتملة' : 'Completed Tasks', value: metrics.completedTasks, sub: isAr ? 'إنجازات معتمدة' : 'Approved deliverables' },
            { label: isAr ? 'الأعضاء الموثّقون' : 'Verified Members', value: metrics.activeMembers, sub: isAr ? 'عبر جميع المنصات' : 'Across linked platforms' },
            { label: isAr ? 'طلبات مفتوحة للمساهمة' : 'Open Requests', value: metrics.openRequests, sub: isAr ? 'متاحة للتطوع الآن' : 'Ready for contributors' }
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-slate-800/80 bg-[#101724] p-5 space-y-2">
              <div className="text-xs text-slate-400">{stat.label}</div>
              <div className="text-3xl font-bold tracking-tight text-white tabular-nums font-mono">{stat.value}</div>
              <div className="text-xs text-slate-500">{stat.sub}</div>
            </div>
          ))}
        </section>

        {/* Two-Column Proof Content */}
        <div className="grid lg:grid-cols-[1.15fr_0.85fr] gap-8 items-start">
          {/* Recent Verified Outcomes */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                <Award className="h-4 w-4 text-emerald-400" />
                <span>{isAr ? 'أحدث المخرجات الموثّقة' : 'Recent Verified Outcomes'}</span>
              </h2>
            </div>

            {recentOutcomes.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
                {isAr ? 'لم تُنشر مخرجات موثّقة بعد.' : 'No verified outcomes published yet.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#101724]">
                {recentOutcomes.map((item) => (
                  <Link
                    key={item.id}
                    href={item.proofUrl}
                    className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-slate-800/30 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-medium text-white truncate">{item.title}</div>
                      <div className="text-xs text-slate-400">
                        {item.contributorName}
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">{new Date(item.date).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-slate-500 shrink-0" />
                  </Link>
                ))}
              </div>
            )}

            {openRequests.length > 0 && (
              <div className="pt-4 space-y-4">
                <h2 className="text-base font-semibold text-white">
                  {isAr ? 'طلبات مفتوحة للمساهمة' : 'Open Help Requests'}
                </h2>
                <div className="divide-y divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#101724]">
                  {openRequests.map((req) => (
                    <div key={req.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-200 truncate">{req.title}</div>
                        <div className="text-xs text-slate-500">
                          {req.priority}
                          <span aria-hidden="true"> · </span>
                          {req.status}
                        </div>
                      </div>
                      <a
                        href={community.hubUrl}
                        className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 whitespace-nowrap shrink-0"
                      >
                        {isAr ? 'تطوّع الآن' : 'Offer Help'}
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Leaderboard & Embeddable Badge */}
          <aside className="space-y-6">
            <section className="rounded-xl border border-slate-800/80 bg-[#101724] p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-white flex items-center gap-2">
                  <Trophy className="h-4 w-4 text-amber-400" />
                  <span>{isAr ? 'متصدرو الأثر' : 'Top Contributors'}</span>
                </h2>
                <span className="text-xs text-slate-500">{isAr ? 'مُرتّب حسب الأسبوع' : 'Weekly rank'}</span>
              </div>

              {leaderboard.length === 0 ? (
                <div className="text-xs text-slate-400 py-4 text-center">
                  {isAr ? 'لا يوجد مساهمون ظاهرون للعامة بعد.' : 'No public contributors ranked yet.'}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70">
                  {leaderboard.map((person, index) => (
                    <div key={`${person.name}-${index}`} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-5 text-xs font-mono tabular-nums text-slate-500 shrink-0">
                          {index + 1}.
                        </span>
                        <div className="min-w-0">
                          {person.passportUrl ? (
                            <Link href={person.passportUrl} className="text-sm font-medium text-white hover:text-indigo-300 truncate block">
                              {person.name}
                            </Link>
                          ) : (
                            <span className="text-sm font-medium text-slate-200 truncate block">{person.name}</span>
                          )}
                          <span className="text-xs text-slate-500 tabular-nums">
                            {person.weeklyCount} {isAr ? 'هذا الأسبوع' : 'this week'}
                          </span>
                        </div>
                      </div>
                      <span className="text-sm font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
                        {person.verifiedCount}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Embeddable Live README Badge */}
            <section className="rounded-xl border border-slate-800/80 bg-[#101724] p-5 space-y-3.5">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-white">
                  {isAr ? 'شارة README الحية (GitHub / المواقع)' : 'Embeddable Live Impact Badge'}
                </h2>
                <p className="text-xs text-slate-400">
                  {isAr
                    ? 'أضف شارة الأثر الموثّقة في ملف GitHub README أو موقعك لتحديث الأرقام تلقائياً.'
                    : 'Paste this live SVG badge into your GitHub README, docs, or website.'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0a0e17] p-3 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={community.badgeUrl}
                  alt={`${community.name} verified outcomes badge`}
                  className="h-[22px]"
                  referrerPolicy="no-referrer"
                />
              </div>
              <code className="block rounded-lg border border-slate-800 bg-[#0a0e17] p-3 text-[11px] font-mono text-slate-300 break-all">
                {badgeMarkdown}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('badge', badgeMarkdown)}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-semibold text-white transition-colors"
              >
                {copiedKey === 'badge' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>
                  {copiedKey === 'badge'
                    ? isAr
                      ? 'تم نسخ كود Markdown'
                      : 'Copied Markdown'
                    : isAr
                    ? 'نسخ كود Markdown'
                    : 'Copy README Markdown'}
                </span>
              </button>
            </section>

            {/* Launch Your Own Community CTA */}
            <section className="rounded-xl border border-slate-800/80 bg-[#101724] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Users className="h-4 w-4 text-indigo-400" />
                <span>{isAr ? 'ابنِ مجتمعك الموثّق مجاناً' : 'Launch Your Own Community'}</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {isAr
                  ? 'اربط بوت Telegram وDiscord ولوحة إدارة موحّدة وحوّل المحادثات إلى إنجازات موثّقة.'
                  : 'Connect Telegram, Discord, and a unified Outcome OS workspace to turn chat into verified work.'}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/auth/signup"
                  className="flex-1 text-center rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  {isAr ? 'ابدأ مجاناً' : 'Start Free'}
                </Link>
                {community.telegramConnected && (
                  <a
                    href={community.telegramBotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 text-center rounded-lg border border-slate-700 hover:border-sky-500/60 px-3 py-2 text-xs font-semibold text-sky-300 transition-colors whitespace-nowrap"
                  >
                    {isAr ? 'فتح البوت' : 'Open Bot'}
                  </a>
                )}
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}
