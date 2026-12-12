'use client';

import React from 'react';
import { translations } from '@/lib/i18n';
import { Community, Language } from '@/lib/types';
import { CommunityOutcomeAnalytics } from '@/lib/services/analytics';
import Image from 'next/image';
import {
  CheckCircle2,
  MessageSquare,
  ListTodo,
  Shield,
  Users,
  ExternalLink,
  Play,
  Vote,
  ArrowLeft,
  Bot,
  UserCheck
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

  return (
    <section className="border-b border-slate-800 bg-gradient-to-b from-slate-900/60 to-transparent pb-8 pt-6">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        {/* Community Info Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-700 bg-slate-800">
              <Image
                src={community.avatar}
                alt={community.name}
                fill
                sizes="56px"
                className="object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  {community.name}
                </h1>
                <span className="text-xs text-slate-400">·</span>
                <span className="text-xs text-indigo-400 font-medium">
                  {community.category}
                </span>
                {activeScopeLabel && (
                  <>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="rounded-md border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-mono text-indigo-200">
                      {activeScopeLabel}
                      {isOwnerOrAdmin && activeScopeTier ? ` · ${activeScopeTier.toUpperCase()}` : ''}
                    </span>
                  </>
                )}
              </div>
              <p className="mt-1 text-sm text-slate-300 max-w-2xl leading-relaxed">
                {community.description}
              </p>
              {/* Rules summary */}
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                {community.rules.map((rule, idx) => (
                  <span key={idx} className="flex items-center gap-1.5">
                    <span className="h-1 w-1 rounded-full bg-slate-500" />
                    <span>{rule}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Connected Gateway Badges */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0 self-start md:self-center">
            {/* Discord */}
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs">
              <span className="font-medium text-slate-300">Discord:</span>
              <span className={`font-mono text-[11px] ${community.discordConfig.connected ? 'text-emerald-400' : 'text-slate-500'}`}>
                {community.discordConfig.connected ? community.discordConfig.serverName || t.common.connected : t.common.notConfigured}
              </span>
            </div>

            {/* Telegram */}
            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs">
              <span className="font-medium text-slate-300">Telegram:</span>
              <span className={`font-mono text-[11px] ${community.telegramConfig.connected ? 'text-sky-400' : 'text-slate-500'}`}>
                {community.telegramConfig.connected ? community.telegramConfig.groupTitle || t.common.connected : t.common.notConfigured}
              </span>
            </div>
          </div>
        </div>

        {/* Real KPI Metric Strip — True Calculation with Tabular Numerals */}
        <div className="mt-8 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3.5">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.ownerAnalytics.requestsTotal}</span>
              <MessageSquare className="h-4 w-4 text-slate-500" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
              {analytics.totalRequests}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              {analytics.requestsWithOffers} with offers
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3.5">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.ownerAnalytics.offersAccepted}</span>
              <CheckCircle2 className="h-4 w-4 text-indigo-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-indigo-300 font-mono tabular-nums">
              {analytics.offersAccepted}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Avg {analytics.avgHoursToFirstOffer}h response
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3.5">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.ownerAnalytics.tasksCompleted}</span>
              <ListTodo className="h-4 w-4 text-sky-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
              {analytics.tasksCompleted}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Of {analytics.tasksAssigned} assigned
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-3.5">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.ownerAnalytics.verifiedOutcomes}</span>
              <Shield className="h-4 w-4 text-emerald-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-emerald-400 font-mono tabular-nums">
              {analytics.verifiedOutcomes}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              Dual signoff verified
            </div>
          </div>

          <div className="col-span-2 sm:col-span-1 rounded-xl border border-slate-800 bg-slate-900/40 p-3.5">
            <div className="flex items-center justify-between text-slate-400 text-xs">
              <span>{t.ownerAnalytics.activeParticipants}</span>
              <Users className="h-4 w-4 text-slate-400" />
            </div>
            <div className="mt-2 text-2xl font-bold tracking-tight text-white font-mono tabular-nums">
              {analytics.uniqueContributors}
            </div>
            <div className="mt-1 text-[11px] text-slate-400">
              {analytics.firstMeaningfulActionsCount} first-action members
            </div>
          </div>
        </div>

        {/* Quick Launch & Workspace Interconnect Buttons */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenCreateRequest}
              className="flex h-9 items-center gap-2 rounded-lg bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors shadow-sm"
            >
              <Play className="h-3.5 w-3.5" />
              <span>{t.needSignal.newRequest}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('tasks')}
              className="flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-700 transition-colors"
            >
              <ListTodo className="h-3.5 w-3.5" />
              <span>{t.navigation.tasks}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('polls')}
              className="flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-700 transition-colors"
            >
              <Vote className="h-3.5 w-3.5 text-sky-400" />
              <span>{isRtl ? 'التصويت والوعود' : 'Polls & Promises'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('links')}
              className="flex h-9 items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3.5 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-700 transition-colors"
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
                className="flex h-9 items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/20 transition-colors"
              >
                <Bot className="h-3.5 w-3.5 text-amber-400" />
                <span>{isRtl ? 'بوتات Discord و Telegram' : 'Discord & Telegram Bots'}</span>
              </button>
            )}
            {onReturnWorkspace && (
              <button
                type="button"
                onClick={onReturnWorkspace}
                className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 text-xs font-semibold text-slate-200 hover:text-white hover:border-slate-600 transition-colors"
              >
                {isOwnerOrAdmin ? (
                  <Shield className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5 text-indigo-400" />
                )}
                <ArrowLeft className="h-3 w-3" />
                <span>
                  {isOwnerOrAdmin
                    ? isRtl
                      ? 'العودة لمساحة المالك'
                      : 'Owner Workspace'
                    : isRtl
                      ? 'العودة لمساحة العضو'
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
