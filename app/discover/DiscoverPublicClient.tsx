'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Compass,
  FolderKanban,
  Flame,
  GitFork,
  Lightbulb,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
  Vote,
  Award,
  Search,
  Globe,
  ArrowRight
} from 'lucide-react';
import { COMPANY_SUPPORT_EMAIL, buildSupportMailto } from '@/lib/constants/legal';

type DiscoverCat = 'all' | 'rooms' | 'projects' | 'challenges' | 'exchange' | 'feedback' | 'ideas' | 'proofs';

interface DiscoverPublicClientProps {
  catalog: {
    rooms: any[];
    projects: any[];
    challenges: any[];
    exchange: any[];
    feedback: any[];
    ideas: any[];
    proofs: any[];
    metrics: any;
  };
}

export function DiscoverPublicClient({ catalog }: DiscoverPublicClientProps) {
  const [cat, setCat] = useState<DiscoverCat>('all');
  const [query, setQuery] = useState('');
  const [lang, setLang] = useState<'en' | 'ar'>('ar');
  const isRtl = lang === 'ar';

  const tabs: Array<{ id: DiscoverCat; en: string; ar: string; count: number; icon: React.ReactNode }> = [
    {
      id: 'all',
      en: 'All Public',
      ar: 'الكل',
      count:
        catalog.rooms.length +
        catalog.projects.length +
        catalog.challenges.length +
        catalog.exchange.length +
        catalog.feedback.length +
        catalog.ideas.length +
        catalog.proofs.length,
      icon: <Compass className="h-3.5 w-3.5" />
    },
    { id: 'rooms', en: 'Open Rooms', ar: 'الغرف المفتوحة', count: catalog.rooms.length, icon: <Vote className="h-3.5 w-3.5" /> },
    { id: 'projects', en: 'Open Projects', ar: 'المشاريع المفتوحة', count: catalog.projects.length, icon: <FolderKanban className="h-3.5 w-3.5" /> },
    { id: 'challenges', en: 'Challenge Relay', ar: 'تحديات التتابع', count: catalog.challenges.length, icon: <Flame className="h-3.5 w-3.5" /> },
    { id: 'exchange', en: 'Skill Exchange', ar: 'تبادل المهارات', count: catalog.exchange.length, icon: <Users className="h-3.5 w-3.5" /> },
    { id: 'feedback', en: 'Feedback Links', ar: 'طلبات التقييم', count: catalog.feedback.length, icon: <MessageSquare className="h-3.5 w-3.5" /> },
    { id: 'ideas', en: 'Idea Garden', ar: 'حديقة الأفكار', count: catalog.ideas.length, icon: <Lightbulb className="h-3.5 w-3.5" /> },
    { id: 'proofs', en: 'Skill Proofs', ar: 'إثباتات المهارة', count: catalog.proofs.length, icon: <Award className="h-3.5 w-3.5" /> }
  ];

  const q = query.trim().toLowerCase();
  const match = (fields: Array<string | undefined>) =>
    !q || fields.some((f) => String(f || '').toLowerCase().includes(q));

  const filtered = useMemo(
    () => ({
      rooms: catalog.rooms.filter((r) => match([r.title, r.question, r.ownerName])),
      projects: catalog.projects.filter((p) => match([p.title, p.summary, p.ownerName, ...(p.tags || [])])),
      challenges: catalog.challenges.filter((c) => match([c.title, c.description, c.category, c.creatorName])),
      exchange: catalog.exchange.filter((l) => match([l.title, l.description, l.authorName, ...(l.skills || [])])),
      feedback: catalog.feedback.filter((f) => match([f.title, f.question, f.ownerName])),
      ideas: catalog.ideas.filter((i) => match([i.title, i.body, i.authorName, ...(i.interests || [])])),
      proofs: catalog.proofs.filter((p) => match([p.title, p.skillName, p.domain, p.ownerName]))
    }),
    [catalog, q]
  );

  const show = (id: DiscoverCat) => cat === 'all' || cat === id;

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col">
      <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#070b14]/95 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-4 h-14 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2 text-sm font-bold text-white whitespace-nowrap">
            <ShieldCheck className="h-5 w-5 text-indigo-400" />
            <span>Community Outcome</span>
          </Link>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang((p) => (p === 'ar' ? 'en' : 'ar'))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white"
            >
              <Globe className="h-3.5 w-3.5 text-indigo-400" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
            <Link
              href="/auth/signup"
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap"
            >
              <span>{isRtl ? 'ابدأ مجاناً' : 'Start Free'}</span>
              <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-8 space-y-6">
        <section className="rounded-2xl border border-indigo-500/25 bg-gradient-to-br from-slate-900 via-[#0d1424] to-emerald-950/20 p-6 sm:p-8 space-y-4">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
            <Sparkles className="h-4 w-4" />
            <span>{isRtl ? 'المنصة العامة المفتوحة — تصفح وتفاعل مجاناً بدون مجتمع' : 'Open Public Platform — Browse & Interact Free'}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-white">
            {isRtl ? 'اكتشف الغرف المفتوحة والمشاريع والتحديات وتبادل المهارات' : 'Discover Open Rooms, Projects, Challenges & Skill Exchange'}
          </h1>
          <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
            {isRtl
              ? 'كل عمل عام هنا قابل للمعاينة والمشاركة الفورية أو النسخ والتطوير مع حفظ نسبة الفضل للمؤلف الأصلي — بدون تسجيل إجباري للمشاهدة.'
              : 'Every public artifact here can be viewed immediately without forced login, interacted with, or remixed with attribution.'}
          </p>

          <div className="relative max-w-md pt-1">
            <Search className="h-4 w-4 text-slate-400 absolute top-3.5 start-3" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isRtl ? 'ابحث في الغرف، المشاريع، التحديات، المهارات...' : 'Search rooms, projects, challenges, skills...'}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 ps-9 pe-3 py-2 text-xs text-white focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCat(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
                  cat === t.id
                    ? 'border-indigo-500 bg-indigo-600/25 text-white'
                    : 'border-slate-800 bg-slate-950/70 text-slate-300 hover:text-white'
                }`}
              >
                {t.icon}
                <span>{isRtl ? t.ar : t.en}</span>
                <span className="font-mono text-[10px] text-slate-400">({t.count})</span>
              </button>
            ))}
          </div>
        </section>

        {/* Open Rooms */}
        {show('rooms') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Vote className="h-4 w-4 text-sky-400" />
              <span>{isRtl ? 'الغرف المفتوحة' : 'Open Rooms'} ({filtered.rooms.length})</span>
            </h2>
            {filtered.rooms.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد غرف مفتوحة مطابقة حالياً.' : 'No matching public Open Rooms yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.rooms.map((r) => (
                  <Link
                    key={r.id}
                    href={`/room/${encodeURIComponent(r.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-sky-500/50 p-4 space-y-2 transition"
                  >
                    <div className="text-[10px] font-mono uppercase text-sky-300">{String(r.type).replace('_', ' ')}</div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{r.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{r.question}</p>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                      <span>{r.ownerName}</span>
                      <span className="font-mono">{r.totalVotes}v · {r.responsesCount}r</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Open Projects */}
        {show('projects') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <FolderKanban className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'المشاريع المفتوحة' : 'Open Projects'} ({filtered.projects.length})</span>
            </h2>
            {filtered.projects.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد مشاريع مفتوحة مطابقة حالياً.' : 'No matching public Open Projects yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.projects.map((p) => (
                  <Link
                    key={p.id}
                    href={`/project/${encodeURIComponent(p.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-emerald-500/50 p-4 space-y-2 transition"
                  >
                    <div className="text-[10px] font-mono text-emerald-300">
                      {p.stepsDone}/{p.stepsTotal} {isRtl ? 'خطوات' : 'steps'}
                    </div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{p.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{p.summary}</p>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                      <span>{p.ownerName}</span>
                      <span className="inline-flex items-center gap-1 font-mono"><GitFork className="h-3 w-3" />{p.forkCount}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Challenge Relay */}
        {show('challenges') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-400" />
              <span>{isRtl ? 'تحديات التتابع' : 'Challenge Relay'} ({filtered.challenges.length})</span>
            </h2>
            {filtered.challenges.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد تحديات عامة مطابقة حالياً.' : 'No matching public Relay Challenges yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.challenges.map((c) => (
                  <Link
                    key={c.id}
                    href={`/relay/${encodeURIComponent(c.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-amber-500/50 p-4 space-y-2 transition"
                  >
                    <div className="text-[10px] font-mono uppercase text-amber-300">{c.category} · {c.difficulty}</div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{c.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{c.description}</p>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                      <span>{c.creatorName}</span>
                      <span className="font-mono">{c.submissionsCount} {isRtl ? 'نتيجة' : 'entries'}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Skill Exchange */}
        {show('exchange') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Users className="h-4 w-4 text-indigo-400" />
              <span>{isRtl ? 'تبادل المهارات' : 'Skill Exchange'} ({filtered.exchange.length})</span>
            </h2>
            {filtered.exchange.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد عروض أو طلبات مطابقة حالياً.' : 'No matching Skill Exchange listings yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.exchange.map((l) => (
                  <Link
                    key={l.id}
                    href={`/exchange/${encodeURIComponent(l.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-indigo-500/50 p-4 space-y-2 transition"
                  >
                    <div className="text-[10px] font-mono uppercase text-indigo-300">
                      {l.kind === 'offer' ? (isRtl ? 'أستطيع تقديم' : 'I Can Offer') : isRtl ? 'أحتاج' : 'I Need'}
                    </div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{l.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{l.description}</p>
                    <div className="text-[11px] text-slate-500">{l.authorName}</div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Feedback Requests */}
        {show('feedback') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-cyan-400" />
              <span>{isRtl ? 'طلبات المراجعة والتقييم' : 'Feedback Requests'} ({filtered.feedback.length})</span>
            </h2>
            {filtered.feedback.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد طلبات مراجعة مطابقة حالياً.' : 'No matching open Feedback Requests yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.feedback.map((f) => (
                  <Link
                    key={f.id}
                    href={`/feedback/${encodeURIComponent(f.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-cyan-500/50 p-4 space-y-2 transition"
                  >
                    <h3 className="text-sm font-bold text-white line-clamp-1">{f.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{f.question}</p>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                      <span>{f.ownerName}</span>
                      <span className="font-mono">{f.responsesCount} {isRtl ? 'رد' : 'replies'}</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Idea Garden */}
        {show('ideas') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-yellow-300" />
              <span>{isRtl ? 'حديقة الأفكار' : 'Idea Garden'} ({filtered.ideas.length})</span>
            </h2>
            {filtered.ideas.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد أفكار عامة مطابقة حالياً.' : 'No matching public ideas yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.ideas.map((i) => (
                  <Link
                    key={i.id}
                    href={`/idea/${encodeURIComponent(i.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-yellow-500/50 p-4 space-y-2 transition"
                  >
                    <div className="text-[10px] font-mono uppercase text-yellow-300">{i.kind}</div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{i.title}</h3>
                    <p className="text-xs text-slate-400 line-clamp-2">{i.body}</p>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                      <span>{i.authorName}</span>
                      <span className="font-mono">{i.lineageCount} updates · {i.forkCount} forks</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Skill Proofs */}
        {show('proofs') && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Award className="h-4 w-4 text-teal-400" />
              <span>{isRtl ? 'إثباتات المهارة' : 'Skill Proofs'} ({filtered.proofs.length})</span>
            </h2>
            {filtered.proofs.length === 0 ? (
              <p className="text-xs text-slate-500 rounded-xl border border-dashed border-slate-800 p-4">
                {isRtl ? 'لا توجد إثباتات مهارة عامة مطابقة حالياً.' : 'No matching public Skill Proofs yet.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.proofs.map((p) => (
                  <Link
                    key={p.id}
                    href={`/proof/${encodeURIComponent(p.id)}`}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 hover:border-teal-500/50 p-4 space-y-2 transition"
                  >
                    <div className="text-[10px] font-mono uppercase text-teal-300">
                      {p.domain} · {String(p.status).replace('_', ' ')}
                    </div>
                    <h3 className="text-sm font-bold text-white line-clamp-1">{p.title}</h3>
                    <div className="text-xs text-slate-400">{p.skillName}</div>
                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1">
                      <span>{p.ownerName}</span>
                      <span className="font-mono">{p.reviewsCount} reviews</span>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="border-t border-slate-800 bg-slate-950 py-5 px-4 text-xs text-slate-500">
        <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/privacy" className="hover:text-white">{isRtl ? 'الخصوصية' : 'Privacy'}</Link>
            <Link href="/terms" className="hover:text-white">{isRtl ? 'الشروط' : 'Terms'}</Link>
            <Link href="/support" className="hover:text-white">{isRtl ? 'الدعم' : 'Support'}</Link>
          </div>
          <a href={buildSupportMailto('Community Outcome Support')} className="font-mono hover:text-indigo-300">
            {COMPANY_SUPPORT_EMAIL}
          </a>
        </div>
      </footer>
    </div>
  );
}
