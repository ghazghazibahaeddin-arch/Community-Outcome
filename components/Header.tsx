'use client';

import React from 'react';
import Link from 'next/link';
import { translations } from '@/lib/i18n';
import {
  Community,
  CommunityMembership,
  Language,
  User,
  DataMode,
  UserRole,
  BillingTargetSummary
} from '@/lib/types';
import type { DeviceExperienceMode } from './DeviceAccessCenter';
import {
  ShieldCheck,
  Globe,
  Moon,
  Sun,
  Plus,
  RefreshCw,
  UserCheck,
  Shield,
  Database,
  LogIn,
  LogOut,
  Building2,
  Settings,
  Bot,
  Send,
  CreditCard,
  MonitorSmartphone,
  Lock,
  LayoutGrid,
  Search,
  ArrowRightLeft
} from 'lucide-react';

export type WorkspaceMode = 'owner' | 'member' | 'modules' | 'billing' | 'devices' | 'privacy';

interface HeaderProps {
  lang: Language;
  onToggleLang: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  communities: Community[];
  currentCommunityId: string;
  onSelectCommunity: (id: string) => void;
  billingTargets?: BillingTargetSummary[];
  activeScopeKey?: string;
  onSelectScope?: (communityId: string, scopeKey?: string) => void;
  activeTab: string;
  onSelectTab: (tab: string) => void;
  onOpenCreateRequest: () => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
  // Workspace integration
  workspaceMode: WorkspaceMode;
  onSelectWorkspaceMode: (mode: WorkspaceMode) => void;
  onSelectOwnerSection?: (section: 'operations' | 'connect' | 'pricing') => void;
  // Real authenticated user
  authUser: User | null;
  currentUserRole: UserRole;
  memberships?: CommunityMembership[];
  onSignOut: () => void;
  onOpenCreateCommunity: () => void;
  onOpenAccountSettings?: () => void;
  // Data mode
  dataMode: DataMode;
  onToggleDataMode: () => void;
  onOpenSearch?: () => void;
  onOpenTargetPicker?: (mode: 'pick_owned' | 'pick_member') => void;
  deviceMode?: DeviceExperienceMode;
}

export const Header: React.FC<HeaderProps> = ({
  lang,
  onToggleLang,
  darkMode,
  onToggleDarkMode,
  communities,
  currentCommunityId,
  onSelectCommunity,
  billingTargets = [],
  activeScopeKey = '',
  onSelectScope,
  activeTab,
  onSelectTab,
  onOpenCreateRequest,
  onRefresh,
  isRefreshing = false,
  workspaceMode,
  onSelectWorkspaceMode,
  onSelectOwnerSection,
  authUser,
  currentUserRole,
  memberships,
  onSignOut,
  onOpenCreateCommunity,
  onOpenAccountSettings,
  dataMode,
  onToggleDataMode,
  onOpenSearch,
  onOpenTargetPicker,
  deviceMode = 'auto'
}) => {
  const t = translations[lang];
  const isRtl = lang === 'ar';

  const isOwnerOrAdmin = ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole);
  const ownedCommunities = authUser
    ? communities.filter((c) => c.ownerId === authUser.id)
    : [];
  const joinedCommunities = authUser
    ? communities.filter(
        (c) =>
          c.ownerId !== authUser.id &&
          (!memberships ||
            memberships.some(
              (m) =>
                m.communityId === c.id &&
                m.userId === authUser.id &&
                m.moderationStatus !== 'suspended' &&
                (!m.status || m.status === 'verified')
            ))
      )
    : [];
  const hasAnyOwnedCommunity = ownedCommunities.length > 0;
  const canOpenOwnerWorkspace = isOwnerOrAdmin || hasAnyOwnedCommunity;
  const serverGroupTargets = billingTargets.filter((bt) => bt.platform !== 'community');

  const handleOwnerWorkspaceClick = (targetSection?: 'operations' | 'connect' | 'pricing') => {
    if (isOwnerOrAdmin) {
      if (targetSection) onSelectOwnerSection?.(targetSection);
      onSelectWorkspaceMode('owner');
      return;
    }
    if (ownedCommunities.length > 0) {
      onSelectCommunity(ownedCommunities[0].id);
      if (targetSection) onSelectOwnerSection?.(targetSection);
      onSelectWorkspaceMode('owner');
      return;
    }
    onOpenCreateCommunity();
  };

  const handleBillingClick = () => {
    if (!isOwnerOrAdmin && ownedCommunities.length > 0) {
      onSelectCommunity(ownedCommunities[0].id);
    }
    onSelectWorkspaceMode('billing');
  };

  return (
    <header className="sticky top-0 z-50 border-b border-slate-800 bg-[#090d16]/95 backdrop-blur-md">
      {/* Top Utility Bar: Scoped Community/Server Switcher & Real Identity Strip */}
      <div className="border-b border-slate-800/80 bg-slate-950/90 px-4 py-1.5 text-xs text-slate-400">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
          {/* Left: Unified Community & Multi-Server / Multi-Group Context Switcher */}
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar min-w-0">
            <span className="text-[10px] font-mono text-slate-500 uppercase tracking-wider hidden md:inline shrink-0">
              {isRtl ? 'السياق:' : 'Context:'}
            </span>

            <select
              aria-label={isRtl ? 'تبديل المجتمع' : 'Switch community'}
              value={currentCommunityId}
              onChange={(e) => {
                if (onSelectScope) {
                  onSelectScope(e.target.value, '');
                } else {
                  onSelectCommunity(e.target.value);
                }
              }}
              className="h-7 rounded-md border border-slate-800 bg-slate-900 px-2 text-xs font-medium text-slate-200 focus:outline-none focus:border-indigo-500 max-w-[138px] sm:max-w-[190px] truncate shrink-0"
            >
              {!currentCommunityId && (
                <option value="" disabled>
                  {ownedCommunities.length + joinedCommunities.length === 0
                    ? isRtl
                      ? 'لا توجد مجتمعات'
                      : 'No communities'
                    : isRtl
                      ? 'اختر مجتمعاً...'
                      : 'Select community...'}
                </option>
              )}
              {ownedCommunities.length > 0 && (
                <optgroup label={isRtl ? 'المجموعات والخوادم التي أملكها' : 'My Owned Groups & Servers'}>
                  {ownedCommunities.map((c) => {
                    const srvTag = c.discordConfig?.connected && c.discordConfig.serverName ? ` · DC:${c.discordConfig.serverName}` : '';
                    const tgTag = c.telegramConfig?.connected && c.telegramConfig.groupTitle ? ` · TG:${c.telegramConfig.groupTitle}` : '';
                    return (
                      <option key={c.id} value={c.id}>
                        {isRtl ? `[مالك] ${c.name}${srvTag}${tgTag}` : `[Owner] ${c.name}${srvTag}${tgTag}`}
                      </option>
                    );
                  })}
                </optgroup>
              )}
              {joinedCommunities.length > 0 && (
                <optgroup label={isRtl ? 'مجتمعات منضم إليها كعضو' : 'Member Communities'}>
                  {joinedCommunities.map((c) => {
                    const srvTag = c.discordConfig?.connected && c.discordConfig.serverName ? ` · ${c.discordConfig.serverName}` : '';
                    const tgTag = c.telegramConfig?.connected && c.telegramConfig.groupTitle ? ` · ${c.telegramConfig.groupTitle}` : '';
                    return (
                      <option key={c.id} value={c.id}>
                        {isRtl ? `[عضو] ${c.name}${srvTag}${tgTag}` : `[Member] ${c.name}${srvTag}${tgTag}`}
                      </option>
                    );
                  })}
                </optgroup>
              )}
            </select>

            {/* Direct Discord Server / Telegram Group Scope Switcher when owner manages multiple targets */}
            {canOpenOwnerWorkspace && serverGroupTargets.length > 1 && onSelectScope && deviceMode !== 'mobile' && (
              <select
                aria-label={isRtl ? 'اختر الخادم أو الجروب' : 'Switch Discord server or Telegram group'}
                value={serverGroupTargets.some((t) => t.scopeKey === activeScopeKey) ? activeScopeKey : ''}
                onChange={(e) => {
                  const chosen = serverGroupTargets.find((t) => t.scopeKey === e.target.value);
                  if (chosen) {
                    onSelectScope(chosen.communityId, chosen.scopeKey);
                  } else if (currentCommunityId) {
                    onSelectScope(currentCommunityId, '');
                  }
                }}
                className="hidden md:block h-7 rounded-md border border-amber-500/40 bg-slate-900 px-2 text-xs font-medium text-amber-200 focus:outline-none focus:border-amber-400 max-w-[185px] truncate shrink-0"
              >
                <option value="">
                  {isRtl ? 'كل نطاقات المجتمع...' : 'All Server / Group Scopes...'}
                </option>
                {serverGroupTargets.map((target) => (
                  <option key={target.scopeKey} value={target.scopeKey}>
                    {target.platform === 'discord' ? '[Discord]' : '[Telegram]'} {target.label} ({target.tier.toUpperCase()})
                  </option>
                ))}
              </select>
            )}

            {authUser && onOpenTargetPicker && (
              <button
                type="button"
                onClick={() =>
                  onOpenTargetPicker(
                    workspaceMode !== 'member' && canOpenOwnerWorkspace && hasAnyOwnedCommunity
                      ? 'pick_owned'
                      : 'pick_member'
                  )
                }
                title={isRtl ? 'فتح نافذة اختيار الخادم أو المجموعة' : 'Choose Discord server or Telegram group'}
                className="flex h-7 items-center gap-1 rounded-md border border-indigo-500/40 bg-indigo-500/15 px-2 text-[11px] font-medium text-indigo-200 hover:bg-indigo-500/25 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowRightLeft className="h-3 w-3 text-indigo-400" />
                <span className={deviceMode === 'mobile' ? 'hidden' : 'hidden md:inline'}>
                  {isRtl ? 'اختيار الخادم / الجروب' : 'Choose Server / Group'}
                </span>
              </button>
            )}

            {deviceMode !== 'mobile' && (
              <button
                type="button"
                onClick={onOpenCreateCommunity}
                title={isRtl ? 'أنشئ مجتمعاً أو خادماً جديداً' : 'Create a new community and become its founding owner'}
                className="hidden md:flex h-7 items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 text-[11px] font-medium text-slate-300 hover:text-white hover:border-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Building2 className="h-3 w-3 text-indigo-400" />
                <span>{isRtl ? '+ مجتمع جديد' : '+ New Group'}</span>
              </button>
            )}
          </div>

          {/* Right Strip: Data Mode, Platform Identity, Account & Preferences */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {process.env.NODE_ENV !== 'production' && (
              <button
                type="button"
                onClick={onToggleDataMode}
                title="Toggle Demo Sandbox / Clean Production"
                className={`flex h-7 items-center gap-1 rounded px-2 text-[10px] font-mono border transition-colors whitespace-nowrap shrink-0 ${
                  dataMode === 'production'
                    ? 'bg-emerald-950/40 text-emerald-300 border-emerald-500/50 hover:bg-emerald-900/40'
                    : 'bg-amber-950/30 text-amber-300 border-amber-500/40 hover:bg-amber-900/40'
                }`}
              >
                <Database className="h-3 w-3" />
                <span className={deviceMode === 'mobile' ? 'hidden' : 'hidden sm:inline'}>
                  {dataMode === 'production' ? 'PROD' : 'DEMO'}
                </span>
              </button>
            )}

            {/* Authenticated Account & Quick Platform Links */}
            {authUser ? (
              <div className="flex items-center gap-1.5">
                {authUser.identities?.discordId && deviceMode !== 'mobile' && (
                  <button
                    type="button"
                    onClick={onOpenAccountSettings}
                    title={`Discord linked: @${authUser.identities.discordUsername || authUser.identities.discordId}`}
                    className="hidden xl:flex h-7 items-center gap-1 rounded-md border border-[#5865F2]/40 bg-[#5865F2]/15 px-2 text-[11px] font-medium text-[#a5b2ff] hover:bg-[#5865F2]/25 transition-colors whitespace-nowrap"
                  >
                    <Bot className="h-3 w-3" />
                    <span className="max-w-[85px] truncate">@{authUser.identities.discordUsername || 'Discord'}</span>
                  </button>
                )}

                {authUser.identities?.telegramId && deviceMode !== 'mobile' && (
                  <button
                    type="button"
                    onClick={onOpenAccountSettings}
                    title={`Telegram linked: @${authUser.identities.telegramUsername || authUser.identities.telegramId}`}
                    className="hidden xl:flex h-7 items-center gap-1 rounded-md border border-[#229ED9]/40 bg-[#229ED9]/15 px-2 text-[11px] font-medium text-[#6ecdf9] hover:bg-[#229ED9]/25 transition-colors whitespace-nowrap"
                  >
                    <Send className="h-3 w-3" />
                    <span className="max-w-[85px] truncate">@{authUser.identities.telegramUsername || 'Telegram'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onOpenAccountSettings}
                  title={isRtl ? 'إعدادات الحساب والربط' : 'Account & Linked Profiles Settings'}
                  className="flex h-7 items-center gap-1.5 bg-slate-900 hover:bg-slate-800 border border-slate-700/80 rounded-md px-2 transition-colors cursor-pointer"
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="font-medium text-slate-200 max-w-[80px] sm:max-w-[100px] truncate">{authUser.name}</span>
                  <span className={deviceMode === 'mobile' ? 'hidden' : 'hidden sm:inline text-[10px] font-mono uppercase bg-indigo-950/60 text-indigo-300 border border-indigo-700/50 px-1 rounded'}>
                    {currentUserRole === 'community_owner' ? 'OWNER' : currentUserRole}
                  </span>
                  <Settings className="h-3 w-3 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={onSignOut}
                  title={isRtl ? 'تسجيل الخروج' : 'Sign out'}
                  className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-slate-400 hover:text-rose-300 hover:bg-slate-900 transition-colors"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className={deviceMode === 'mobile' ? 'hidden' : 'hidden xl:inline'}>{isRtl ? 'خروج' : 'Sign Out'}</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/auth/login"
                  className="flex items-center gap-1 text-[11px] font-semibold text-indigo-400 hover:text-indigo-300 transition-colors"
                >
                  <LogIn className="h-3 w-3" />
                  <span>Sign In</span>
                </Link>
                <span className="text-slate-600">|</span>
                <Link
                  href="/auth/signup"
                  className="text-[11px] font-semibold text-slate-300 hover:text-white transition-colors"
                >
                  Sign Up
                </Link>
              </div>
            )}

            {/* Language & Theme Compact Toggles */}
            <div className="flex items-center gap-1 border-s border-slate-800 ps-1.5">
              <button
                type="button"
                onClick={onToggleLang}
                title={isRtl ? 'تغيير اللغة' : 'Switch language'}
                className="flex h-7 items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 text-[11px] font-medium text-slate-300 hover:text-white transition-colors"
              >
                <Globe className="h-3 w-3" />
                <span className="font-mono uppercase">{lang === 'en' ? 'AR' : 'EN'}</span>
              </button>
              <button
                type="button"
                onClick={onToggleDarkMode}
                title={darkMode ? t.common.light : t.common.dark}
                className="hidden sm:flex h-7 w-7 items-center justify-center rounded-md border border-slate-800 bg-slate-900 text-slate-300 hover:text-white transition-colors"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Header Row: Brand | Single Clean Navigation | Action Cluster */}
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
        {/* Zone 1: Brand Wordmark */}
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600/20 text-indigo-400 border border-indigo-500/30">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <span className="text-base font-bold tracking-tight text-white whitespace-nowrap block">
              {t.appName}
            </span>
            <span className="text-[10px] text-slate-400 font-mono hidden sm:block">
              Outcome OS
            </span>
          </div>
        </Link>

        {/* Zone 2: Clean Single-Row Role-Aware Navigation (Zero Overlap with Mobile Bar) */}
        <nav
          className={`${
            deviceMode === 'mobile' ? 'hidden' : deviceMode === 'desktop' ? 'flex' : 'hidden lg:flex'
          } items-center gap-1.5 rounded-xl border border-slate-800/80 bg-slate-900/50 p-1 text-xs font-medium text-slate-400`}
        >
          {canOpenOwnerWorkspace && (
            <button
              type="button"
              onClick={() => handleOwnerWorkspaceClick('operations')}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-3 whitespace-nowrap shrink-0 transition-all ${
                workspaceMode === 'owner'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                  : 'hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
              }`}
            >
              <Shield className="h-3.5 w-3.5 text-amber-400" />
              <span>{isRtl ? 'مساحة المالك' : 'Owner Workspace'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectWorkspaceMode('member')}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-3 whitespace-nowrap shrink-0 transition-all ${
              workspaceMode === 'member'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-semibold shadow-sm'
                : 'hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <UserCheck className="h-3.5 w-3.5 text-indigo-400" />
            <span>{isRtl ? 'مساحة العضو' : 'Member Space'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onSelectWorkspaceMode('modules');
              onSelectTab(activeTab || 'hub');
            }}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-3 whitespace-nowrap shrink-0 transition-all ${
              workspaceMode === 'modules'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-semibold shadow-sm'
                : 'hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>{isRtl ? 'الأقسام والميزات' : 'Modules'}</span>
          </button>

          {canOpenOwnerWorkspace && (
            <button
              type="button"
              onClick={handleBillingClick}
              className={`flex h-8 items-center gap-1.5 rounded-lg px-3 whitespace-nowrap shrink-0 transition-all ${
                workspaceMode === 'billing'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold shadow-sm'
                  : 'text-amber-300/85 hover:text-amber-200 hover:bg-amber-500/10 border border-transparent'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5 text-amber-400" />
              <span>{isRtl ? 'الخطط والدفع' : 'Plans & Billing'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onSelectWorkspaceMode('devices')}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 whitespace-nowrap shrink-0 transition-all ${
              workspaceMode === 'devices'
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 font-semibold shadow-sm'
                : 'hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <MonitorSmartphone className="h-3.5 w-3.5 text-sky-400" />
            <span>{isRtl ? 'الأجهزة' : 'Devices'}</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectWorkspaceMode('privacy')}
            className={`flex h-8 items-center gap-1.5 rounded-lg px-2.5 whitespace-nowrap shrink-0 transition-all ${
              workspaceMode === 'privacy'
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold shadow-sm'
                : 'hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
            }`}
          >
            <Lock className="h-3.5 w-3.5 text-emerald-400" />
            <span>{isRtl ? 'الخصوصية' : 'Privacy'}</span>
          </button>
        </nav>

        {/* Zone 3: Quick Search, Sync & Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              title={isRtl ? 'بحث وانتقال سريع (Ctrl+K)' : 'Quick Jump Search (⌘K / Ctrl+K)'}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900 px-2.5 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-600 transition-colors shrink-0"
            >
              <Search className="h-3.5 w-3.5 text-indigo-400" />
              <span className="hidden xl:inline">{isRtl ? 'بحث' : 'Search'}</span>
              <kbd className="hidden sm:inline rounded bg-slate-800 px-1 py-0.5 text-[10px] font-mono text-slate-400 border border-slate-700">
                ⌘K
              </kbd>
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            title={t.common.refresh}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/80 bg-slate-900 text-slate-300 hover:text-white hover:border-slate-600 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-indigo-400' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onOpenCreateRequest}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">
              {currentCommunityId ? t.needSignal.newRequest : isRtl ? 'اختر مجتمعاً' : 'Join / Select Group'}
            </span>
            <span className="sm:hidden">{t.common.create}</span>
          </button>
        </div>
      </div>
    </header>
  );
};
