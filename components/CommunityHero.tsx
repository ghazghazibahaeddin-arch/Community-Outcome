'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { translations } from '@/lib/i18n';
import { Community, Language } from '@/lib/types';
import { CommunityOutcomeAnalytics } from '@/lib/services/analytics';
import {
  CheckCircle2,
  MessageSquare,
  ListTodo,
  Shield,
  Users,
  ExternalLink,
  Plus,
  Vote,
  ArrowLeft,
  Bot,
  UserCheck,
  BarChart3
} from 'lucide-react';

interface CommunityHeroProps {
  community: Community;
  analytics: CommunityOutcomeAnalytics;
  lang: Language;
  isOwnerOrAdmin?: boolean;
  activeScopeLabel?: string;
  activeScopeTier?: 'free' | 'pro';
  onOpenCreateRequest: () => void;
  onSelectTab: (tab: string) => void;
  onReturnWorkspace?: () => void;
  onOpenBots?: () => void;
}

export const CommunityHero: React.FC<CommunityHeroProps> = ({
  community,
  analytics,
  lang,
  isOwnerOrAdmin = false,
  activeScopeLabel,
  activeScopeTier,
  onOpenCreateRequest,
  onSelectTab,
  onReturnWorkspace,
  onOpenBots
}) => {
  const t = translations[lang];
  const isRtl = lang === 'ar';
  const [imgFailed, setImgFailed] = useState(false);

  const initials = community.name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || '')
    .join('')
    .toUpperCase();

  return (
    <section className="border-b border-slate-800/80 bg-[#0a0e17] py-8">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 space-y-7">
        {/* Community Identity Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="flex items-start gap-4 min-w-0">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-800 bg-[#101724] text-sm font-bold text-indigo-300">
              {community.avatar && !imgFailed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={community.avatar}
                  alt={community.name}
                  className="h-full w-full object-cover"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                />
              ) : (
                <span>{initials || 'CO'}</span>
              )}
            </div>
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                <span className="font-medium text-indigo-400">{community.category}</span>
                {activeScopeLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300">{activeScopeLabel}</span>
                  </>
                )}
                {isOwnerOrAdmin && activeScopeTier && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-300">{activeScopeTier === 'pro' ? 'Pro' : 'Free'}</span>
                  </>
                )}
                {community.discordConfig.connected && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300">
                      Discord{community.discordConfig.serverName ? ` (${community.discordConfig.serverName})` : ''}
                    </span>
                  </>
                )}
                {community.telegramConfig.connected && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-300">
                      Telegram{community.telegramConfig.groupTitle ? ` (${community.telegramConfig.groupTitle})` : ''}
                    </span>
                  </>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
                {community.name}
              </h1>
              <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
                {community.description}
              </p>

              {community.rules.length > 0 && (
                <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  {community.rules.map((rule, idx) => (
                    <React.Fragment key={idx}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span>{rule}</span>
                    </React.Fragment>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href={`/impact/${community.slug}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#101724] px-3.5 text-xs font-medium text-slate-200 hover:border-slate-600 transition-colors whitespace-nowrap"
            >
              <BarChart3 className="h-3.5 w-3.5 text-emerald-400" />
              <span>{isRtl ? 'صفحة الأثر العامة' : 'Public Impact'}</span>
            </Link>
            <button
              type="button"
              onClick={onOpenCreateRequest}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{t.needSignal.newRequest}</span>
            </button>
          </div>
        </div>

        {/* Single-Elevation KPI Row with Tabular Numerals */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x rtl:sm:divide-x-reverse divide-slate-800/80 rounded-xl border border-slate-800/80 bg-[#101724] overflow-hidden">
          {[
            {
              label: t.ownerAnalytics.requestsTotal,
              value: analytics.totalRequests,
              sub: `${analytics.requestsWithOffers} ${isRtl ? 'بعروض' : 'with offers'}`,
              icon: MessageSquare,
              tone: 'text-white'
            },
            {
              label: t.ownerAnalytics.offersAccepted,
              value: analytics.offersAccepted,
              sub: `${isRtl ? 'متوسط' : 'Avg'} ${analytics.avgHoursToFirstOffer}h`,
              icon: CheckCircle2,
              tone: 'text-indigo-300'
            },
            {
              label: t.ownerAnalytics.tasksCompleted,
              value: analytics.tasksCompleted,
              sub: `${isRtl ? 'من أصل' : 'Of'} ${analytics.tasksAssigned}`,
              icon: ListTodo,
              tone: 'text-white'
            },
            {
              label: t.ownerAnalytics.verifiedOutcomes,
              value: analytics.verifiedOutcomes,
              sub: isRtl ? 'توثيق مزدوج' : 'Dual verified',
              icon: Shield,
              tone: 'text-emerald-400'
            },
            {
              label: t.ownerAnalytics.activeParticipants,
              value: analytics.uniqueContributors,
              sub: `${analytics.firstMeaningfulActionsCount} ${isRtl ? 'نشط' : 'activated'}`,
              icon: Users,
              tone: 'text-white'
            }
          ].map((kpi, idx) => {
            const Icon = kpi.icon;
            return (
              <div
                key={kpi.label}
                className={`p-4 space-y-1.5 ${idx === 4 ? 'col-span-2 sm:col-span-1' : ''}`}
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="truncate">{kpi.label}</span>
                  <Icon className="h-3.5 w-3.5 text-slate-500 shrink-0" />
                </div>
                <div className={`text-2xl font-bold tracking-tight font-mono tabular-nums ${kpi.tone}`}>
                  {kpi.value}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">{kpi.sub}</div>
              </div>
            );
          })}
        </div>

        {/* Clean Secondary Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSelectTab('tasks')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#101724] px-3 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition-colors whitespace-nowrap"
            >
              <ListTodo className="h-3.5 w-3.5" />
              <span>{t.navigation.tasks}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('polls')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#101724] px-3 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition-colors whitespace-nowrap"
            >
              <Vote className="h-3.5 w-3.5" />
              <span>{isRtl ? 'التصويت والوعود' : 'Polls & Promises'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('links')}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#101724] px-3 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t.navigation.links}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isOwnerOrAdmin && onOpenBots && (
              <button
                type="button"
                onClick={onOpenBots}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#101724] px-3 text-xs font-medium text-amber-300 hover:border-amber-500/50 transition-colors whitespace-nowrap"
              >
                <Bot className="h-3.5 w-3.5" />
                <span>{isRtl ? 'إدارة البوتات' : 'Manage Bots'}</span>
              </button>
            )}
            {onReturnWorkspace && (
              <button
                type="button"
                onClick={onReturnWorkspace}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#101724] px-3 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition-colors whitespace-nowrap"
              >
                {isOwnerOrAdmin ? <Shield className="h-3.5 w-3.5 text-amber-400" /> : <UserCheck className="h-3.5 w-3.5 text-indigo-400" />}
                <ArrowLeft className="h-3 w-3" />
                <span>
                  {isOwnerOrAdmin
                    ? isRtl
                      ? 'مساحة المالك'
                      : 'Owner Workspace'
                    : isRtl
                    ? 'مساحة العضو'
                    : 'Member Space'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
