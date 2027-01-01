'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ALLOWED_FEATURE_STATUSES,
  FEATURE_CATEGORIES,
  FEATURE_REGISTRY,
  type FeatureCategoryId,
  type FeatureDestination,
  type FeatureStatus
} from '@/lib/featureRegistry';
import type { Language } from '@/lib/types';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  Search,
  Sparkles,
  XCircle
} from 'lucide-react';

interface FeatureDirectoryPanelProps {
  lang: Language;
  onNavigate: (dest: FeatureDestination) => void;
}

const STATUS_STYLE: Record<FeatureStatus, { cls: string; icon: React.ComponentType<{ className?: string }> }> = {
  'Implemented & Working': { cls: 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300', icon: CheckCircle2 },
  'Partially Implemented': { cls: 'border-amber-500/40 bg-amber-950/40 text-amber-300', icon: Clock },
  'UI Only': { cls: 'border-sky-500/40 bg-sky-950/40 text-sky-300', icon: AlertTriangle },
  'Backend Only': { cls: 'border-indigo-500/40 bg-indigo-950/40 text-indigo-300', icon: AlertTriangle },
  Missing: { cls: 'border-rose-500/40 bg-rose-950/40 text-rose-300', icon: XCircle },
  'Present but Logically Incorrect': { cls: 'border-rose-500/40 bg-rose-950/40 text-rose-300', icon: XCircle },
  'Requires External Configuration': { cls: 'border-amber-500/40 bg-amber-950/30 text-amber-200', icon: AlertTriangle }
};

export const FeatureDirectoryPanel: React.FC<FeatureDirectoryPanelProps> = ({ lang, onNavigate }) => {
  const isRtl = lang === 'ar';
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | FeatureCategoryId>('all');
  const [selectedStatus, setSelectedStatus] = useState<'all' | FeatureStatus>('all');

  const counts = useMemo(() => {
    const working = FEATURE_REGISTRY.filter((f) => f.status === 'Implemented & Working').length;
    const external = FEATURE_REGISTRY.filter((f) => f.status === 'Requires External Configuration').length;
    const missing = FEATURE_REGISTRY.filter(
      (f) => f.status === 'Missing' || f.status === 'Present but Logically Incorrect'
    ).length;
    return { total: FEATURE_REGISTRY.length, working, external, missing };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FEATURE_REGISTRY.filter((item) => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (selectedStatus !== 'all' && item.status !== selectedStatus) return false;
      if (!q) return true;
      return (
        item.id.toLowerCase().includes(q) ||
        item.nameEn.toLowerCase().includes(q) ||
        item.nameAr.toLowerCase().includes(q) ||
        item.summaryEn.toLowerCase().includes(q) ||
        item.summaryAr.toLowerCase().includes(q) ||
        item.evidence.toLowerCase().includes(q)
      );
    });
  }, [query, selectedCategory, selectedStatus]);

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-5">
      {/* Header & Summary */}
      <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/40 via-slate-900/70 to-slate-900/40 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-indigo-400" />
              <span>{isRtl ? 'دليل الميزات الكامل وسجل الحالة الفعلي' : 'Complete Feature Directory & Live Registry'}</span>
            </h2>
            <p className="text-xs text-slate-300">
              {isRtl
                ? 'جميع الميزات المطلوبة مع مكانها الحقيقي وصلاحياتها وحالتها الفعلية دون إخفاء أي ميزة أو اختراع أسعار أو معرّفات.'
                : 'Every feature mapped to its real surface, roles, cost/entitlement, and honest status — nothing hidden or fabricated.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-2.5">
            <div className="text-slate-400">{isRtl ? 'إجمالي الميزات المسجّلة' : 'Total Registered'}</div>
            <div className="font-mono text-lg font-bold text-white">{counts.total}</div>
          </div>
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 px-3 py-2.5">
            <div className="text-emerald-300/80">{isRtl ? 'منفذة وتعمل' : 'Implemented & Working'}</div>
            <div className="font-mono text-lg font-bold text-emerald-300">{counts.working}</div>
          </div>
          <div className="rounded-xl border border-amber-500/30 bg-amber-950/25 px-3 py-2.5">
            <div className="text-amber-300/80">{isRtl ? 'تتطلب إعداداً خارجياً' : 'Requires External Setup'}</div>
            <div className="font-mono text-lg font-bold text-amber-300">{counts.external}</div>
          </div>
          <div className="rounded-xl border border-rose-500/30 bg-rose-950/25 px-3 py-2.5">
            <div className="text-rose-300/80">{isRtl ? 'غير محسوم / ناقص' : 'Missing / Unresolved'}</div>
            <div className="font-mono text-lg font-bold text-rose-300">{counts.missing}</div>
          </div>
        </div>

        {/* Search & Status Filter */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-8 relative">
            <Search className="h-4 w-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isRtl
                  ? 'ابحث عن ميزة أو أمر (/tasks) أو رابط (link_12_rsvp)...'
                  : 'Search feature, bot command (/tasks), or link (link_12_rsvp)...'
              }
              className="w-full rounded-lg border border-slate-700 bg-slate-950 ps-9 pe-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div className="sm:col-span-4">
            <select
              aria-label={isRtl ? 'تصفية حسب الحالة' : 'Filter by status'}
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value as 'all' | FeatureStatus)}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
            >
              <option value="all">{isRtl ? 'كل الحالات' : 'All Statuses'}</option>
              {ALLOWED_FEATURE_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category Filter Strip */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`rounded-md px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
              selectedCategory === 'all'
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-800 bg-slate-950/70 text-slate-300 hover:text-white'
            }`}
          >
            {isRtl ? `الكل (${FEATURE_REGISTRY.length})` : `All (${FEATURE_REGISTRY.length})`}
          </button>
          {FEATURE_CATEGORIES.map((cat) => {
            const catCount = FEATURE_REGISTRY.filter((f) => f.category === cat.id).length;
            const active = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`rounded-md px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-indigo-600/30 border border-indigo-400/50 text-indigo-200 font-semibold'
                    : 'border border-slate-800 bg-slate-950/70 text-slate-300 hover:text-white'
                }`}
              >
                {isRtl ? `${cat.labelAr} (${catCount})` : `${cat.labelEn} (${catCount})`}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results */}
      <div className="text-xs text-slate-400">
        {isRtl ? `عرض ${filtered.length} من ${FEATURE_REGISTRY.length} ميزة` : `Showing ${filtered.length} of ${FEATURE_REGISTRY.length} features`}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-8 text-center text-xs text-slate-400">
          {isRtl ? 'لا توجد نتائج مطابقة للبحث الحالي.' : 'No features match your current search or filter.'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((item) => {
            const style = STATUS_STYLE[item.status];
            const StatusIcon = style.icon;
            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-800 bg-slate-900/55 p-4 flex flex-col justify-between gap-3 hover:border-slate-700 transition-colors"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-[10px] text-slate-500">{item.id}</span>
                    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold shrink-0 ${style.cls}`}>
                      <StatusIcon className="h-3 w-3 shrink-0" />
                      <span>{item.status}</span>
                    </span>
                  </div>

                  <div>
                    <h3 className="text-xs font-bold text-white leading-snug">
                      {isRtl ? item.nameAr : item.nameEn}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      {isRtl ? item.summaryAr : item.summaryEn}
                    </p>
                  </div>

                  {(item.statusNoteEn || item.statusNoteAr) && (
                    <div className="rounded-lg border border-amber-500/25 bg-amber-950/20 px-2.5 py-1.5 text-[10px] text-amber-200/90">
                      {isRtl ? item.statusNoteAr || item.statusNoteEn : item.statusNoteEn || item.statusNoteAr}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-1 pt-0.5 text-[10px]">
                    <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-slate-300">
                      {isRtl ? item.costAr : item.costEn}
                    </span>
                    {item.roles.slice(0, 3).map((r) => (
                      <span key={r} className="rounded border border-slate-800 px-1.5 py-0.5 text-slate-400">
                        {r}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-500 truncate" title={item.evidence}>
                    {item.surfaces.join(' · ')}
                  </span>
                  {item.destination.kind === 'href' && item.destination.href ? (
                    <Link
                      href={item.destination.href}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/25 shrink-0"
                    >
                      <span>{isRtl ? item.destination.labelAr : item.destination.labelEn}</span>
                      <ExternalLink className="h-3 w-3" />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate(item.destination)}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-200 hover:bg-indigo-500/25 shrink-0"
                    >
                      <span>{isRtl ? item.destination.labelAr : item.destination.labelEn}</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
