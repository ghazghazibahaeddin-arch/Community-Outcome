'use client';

import React, { useState } from 'react';
import { Community, Language, User } from '@/lib/types';
import {
  ShieldCheck,
  Users,
  Bot,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Lock,
  Layers,
  Compass,
  AlertCircle,
  Send,
  RefreshCw,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  CheckSquare,
  Square
} from 'lucide-react';
import { TelegramLoginButton } from './TelegramLoginButton';

interface OwnerDiscordServerCandidate {
  serverId: string;
  name: string;
  isOwner: boolean;
  botPresent: boolean;
  linkedCommunityId: string | null;
  linkedCommunityName: string | null;
  ownedByCurrentUser: boolean;
}

interface OwnerTelegramGroupCandidate {
  groupId: string;
  title: string;
  isAdmin: boolean;
  botInGroup: boolean;
  botIsAdmin: boolean;
  linkedCommunityId: string | null;
  linkedCommunityName: string | null;
  ownedByCurrentUser: boolean;
}

interface OwnerDiscoveryPayload {
  persona: 'both' | 'telegram_only' | 'discord_only' | 'email_only';
  workspaceTier?: 'free' | 'pro';
  communityMode?: 'unified' | 'separate';
  limits?: {
    maxTelegramGroups: number;
    maxDiscordServers: number;
    maxCommunities: number;
    maxMonthlyActiveMembers: number;
  };
  telegramBotUsername: string;
  telegramStartGroupUrl: string;
  ownedCommunities: Array<{
    id: string;
    name: string;
    discordServerId: string | null;
    discordServerName: string | null;
    telegramGroupId: string | null;
    telegramGroupTitle: string | null;
  }>;
  discordServers: OwnerDiscordServerCandidate[];
  telegramGroups: OwnerTelegramGroupCandidate[];
}

interface VerifiedMemberCommunityEntry {
  community: {
    id: string;
    name: string;
    slug: string;
    category: string;
    description: string;
    avatar: string;
    ownerId: string;
    discordConnected?: boolean;
    discordServerId?: string | null;
    discordServerName?: string;
    telegramConnected?: boolean;
    telegramGroupId?: string | null;
    telegramGroupTitle?: string;
  };
  role: string;
  status: string;
  verificationMethod: string;
  platforms?: Array<'discord' | 'telegram' | 'web'>;
}

interface OnboardingChoiceModalProps {
  isOpen: boolean;
  user: User | null;
  lang: Language;
  initialPath?: 'owner' | 'member';
  mode?: 'auto' | 'select_target' | 'pick_owned' | 'pick_member';
  providerHint?: 'telegram' | 'discord' | 'email';
  onSelectRole: (
    role: 'owner' | 'member',
    details?: { communityName?: string; inviteCode?: string; communityId?: string }
  ) => void | Promise<void>;
  onTargetEntered?: (community: Community, scopeKey?: string) => void | Promise<void>;
  onMemberCommunitySelected?: (communityId: string) => void | Promise<void>;
  onClose: () => void;
}

export const OnboardingChoiceModal: React.FC<OnboardingChoiceModalProps> = ({
  isOpen,
  user,
  lang,
  initialPath,
  mode = 'auto',
  providerHint,
  onSelectRole,
  onTargetEntered,
  onMemberCommunitySelected,
  onClose
}) => {
  const isRtl = lang === 'ar';
  const [selectedPath, setSelectedPath] = useState<'owner' | 'member' | null>(initialPath || null);
  const [communityName, setCommunityName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [enteringTargetKey, setEnteringTargetKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [ownerDiscovery, setOwnerDiscovery] = useState<OwnerDiscoveryPayload | null>(null);
  const [memberCommunities, setMemberCommunities] = useState<VerifiedMemberCommunityEntry[]>([]);
  const [memberPlatformFilter, setMemberPlatformFilter] = useState<'all' | 'telegram' | 'discord'>('all');
  const [platformTab, setPlatformTab] = useState<'discord' | 'telegram'>(
    providerHint === 'discord' ? 'discord' : 'telegram'
  );
  const [showManualFallback, setShowManualFallback] = useState(false);

  const [selectedTgIds, setSelectedTgIds] = useState<string[]>([]);
  const [selectedDcIds, setSelectedDcIds] = useState<string[]>([]);
  const [selectedCommunityMode, setSelectedCommunityMode] = useState<'unified' | 'separate'>('unified');
  const [isConfirmingTargets, setIsConfirmingTargets] = useState(false);

  const fetchDiscovery = React.useCallback(async (withRefresh = false) => {
    setDiscoveryLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/member/discovery${withRefresh ? '?refresh=1' : ''}`, {
        credentials: 'include'
      });
      const json = await res.json();
      const od: OwnerDiscoveryPayload | undefined = json?.discovery?.ownerDiscovery || json?.ownerDiscovery;
      const verifiedList: VerifiedMemberCommunityEntry[] = Array.isArray(json?.discovery?.verifiedCommunities)
        ? json.discovery.verifiedCommunities
        : [];
      setMemberCommunities(verifiedList);

      if (json?.success && od) {
        setOwnerDiscovery(od);
        if (od.communityMode === 'separate' || od.communityMode === 'unified') {
          setSelectedCommunityMode(od.communityMode);
        }
        const preTg = (od.telegramGroups || []).filter((g) => g.ownedByCurrentUser).map((g) => g.groupId);
        const preDc = (od.discordServers || []).filter((s) => s.ownedByCurrentUser).map((s) => s.serverId);
        setSelectedTgIds((prev) =>
          prev.length > 0
            ? prev
            : preTg.length > 0
              ? preTg
              : (od.telegramGroups || []).slice(0, 1).map((g) => g.groupId)
        );
        setSelectedDcIds((prev) =>
          prev.length > 0
            ? prev
            : preDc.length > 0
              ? preDc
              : (od.discordServers || []).slice(0, 1).map((s) => s.serverId)
        );

        if (od.persona === 'discord_only') {
          setPlatformTab('discord');
        } else if (od.persona === 'telegram_only') {
          setPlatformTab('telegram');
        } else if (providerHint === 'discord' || providerHint === 'telegram') {
          setPlatformTab(providerHint);
        }
      }
    } catch {
      // Non-fatal fallback
    } finally {
      setDiscoveryLoading(false);
    }
  }, [providerHint]);

  React.useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled) return;
      if (initialPath) {
        setSelectedPath(initialPath);
      } else if (mode === 'pick_owned' || mode === 'select_target') {
        setSelectedPath('owner');
      } else if (mode === 'pick_member') {
        setSelectedPath('member');
      }
      setError(null);
      setShowManualFallback(false);
      setMemberPlatformFilter('all');
      void fetchDiscovery(true);
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, initialPath, mode, fetchDiscovery]);

  if (!isOpen) return null;

  const isOwnerFlow =
    selectedPath === 'owner' ||
    ((mode === 'pick_owned' || mode === 'select_target') && selectedPath !== 'member');
  const isMemberFlow =
    selectedPath === 'member' || (mode === 'pick_member' && selectedPath !== 'owner');

  const fallbackPersona: 'both' | 'telegram_only' | 'discord_only' | 'email_only' =
    user?.identities?.discordId && user?.identities?.telegramId
      ? 'both'
      : user?.identities?.telegramId
        ? 'telegram_only'
        : user?.identities?.discordId
          ? 'discord_only'
          : 'email_only';

  const persona = ownerDiscovery?.persona || fallbackPersona;
  const discordServers = ownerDiscovery?.discordServers || [];
  const telegramGroups = ownerDiscovery?.telegramGroups || [];
  const showDiscordList = persona === 'discord_only' || (persona === 'both' && platformTab === 'discord');
  const showTelegramList = persona === 'telegram_only' || (persona === 'both' && platformTab === 'telegram');

  const isProPlan = ownerDiscovery?.workspaceTier === 'pro';
  const maxTgLimit = ownerDiscovery?.limits?.maxTelegramGroups ?? (isProPlan ? 5 : 1);
  const maxDcLimit = ownerDiscovery?.limits?.maxDiscordServers ?? (isProPlan ? 5 : 1);
  const maxCommLimit = ownerDiscovery?.limits?.maxCommunities ?? (isProPlan ? 10 : 1);

  const visibleSelectedTg = persona === 'discord_only' ? [] : selectedTgIds;
  const visibleSelectedDc = persona === 'telegram_only' ? [] : selectedDcIds;
  const totalSelectedCount = visibleSelectedTg.length + visibleSelectedDc.length;

  const hasMemberDiscord = memberCommunities.some(
    (m) => m.community.discordConnected || (m.platforms || []).includes('discord')
  );
  const hasMemberTelegram = memberCommunities.some(
    (m) => m.community.telegramConnected || (m.platforms || []).includes('telegram')
  );
  const filteredMemberCommunities = memberCommunities.filter((entry) => {
    if (memberPlatformFilter === 'discord') {
      return Boolean(entry.community.discordConnected || (entry.platforms || []).includes('discord'));
    }
    if (memberPlatformFilter === 'telegram') {
      return Boolean(entry.community.telegramConnected || (entry.platforms || []).includes('telegram'));
    }
    return true;
  });

  const toggleTgSelection = (groupId: string) => {
    setError(null);
    setSelectedTgIds((prev) => {
      if (prev.includes(groupId)) return prev.filter((id) => id !== groupId);
      if (prev.length >= maxTgLimit) {
        setError(
          isRtl
            ? `حد خطتك الحالية هو ${maxTgLimit} ${maxTgLimit > 1 ? 'مجموعات تيلغرام' : 'مجموعة تيلغرام فقط'}.`
            : `Your current plan allows selecting up to ${maxTgLimit} Telegram group${maxTgLimit > 1 ? 's' : ''}.`
        );
        return prev;
      }
      return [...prev, groupId];
    });
  };

  const toggleDcSelection = (serverId: string) => {
    setError(null);
    setSelectedDcIds((prev) => {
      if (prev.includes(serverId)) return prev.filter((id) => id !== serverId);
      if (prev.length >= maxDcLimit) {
        setError(
          isRtl
            ? `حد خطتك الحالية هو ${maxDcLimit} ${maxDcLimit > 1 ? 'خوادم ديسكورد' : 'خادم ديسكورد فقط'}.`
            : `Your current plan allows selecting up to ${maxDcLimit} Discord server${maxDcLimit > 1 ? 's' : ''}.`
        );
        return prev;
      }
      return [...prev, serverId];
    });
  };

  const handleConfirmSelectedTargets = async () => {
    setError(null);
    if (totalSelectedCount === 0) {
      setError(
        isRtl
          ? 'اختر مجموعة تيلغرام أو خادم ديسكورد واحداً على الأقل للمتابعة.'
          : 'Select at least one Telegram group or Discord server to continue.'
      );
      return;
    }
    if (selectedCommunityMode === 'separate' && totalSelectedCount > maxCommLimit) {
      setError(
        isRtl
          ? `الوضع المنفصل لأكثر من مجتمع يتطلب باقة Community Pro (الحد المجاني مجتمع واحد فقط). اختر التوحيد في مجتمع واحد أو قم بالترقية.`
          : `Separate communities for multiple targets requires Community Pro (Free plan allows 1 community). Use Unified Mode or upgrade to Pro.`
      );
      return;
    }

    const targetNames: Record<string, string> = {};
    for (const grp of telegramGroups) {
      if (visibleSelectedTg.includes(grp.groupId)) {
        targetNames[`telegram:${grp.groupId}`] = grp.title;
      }
    }
    for (const srv of discordServers) {
      if (visibleSelectedDc.includes(srv.serverId)) {
        targetNames[`discord:${srv.serverId}`] = srv.name;
      }
    }

    setIsConfirmingTargets(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'onboard_owner_workspace_targets',
          payload: {
            telegramGroupIds: visibleSelectedTg,
            discordServerIds: visibleSelectedDc,
            communityMode: selectedCommunityMode,
            communityName: communityName.trim() || undefined,
            targetNames
          }
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setError(json?.error || (isRtl ? 'تعذر ربط الأهداف المحددة.' : 'Unable to apply selected servers/groups.'));
        return;
      }
      const resPayload = json.result as {
        community?: Community;
        scopeKey?: string;
        needsBotInstall?: boolean;
        botInstallUrl?: string;
      };
      if (resPayload?.needsBotInstall && resPayload.botInstallUrl) {
        window.location.assign(resPayload.botInstallUrl);
        return;
      }
      if (resPayload?.community) {
        await onTargetEntered?.(resPayload.community, resPayload.scopeKey);
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg || (isRtl ? 'حدث خطأ في الاتصال بالخادم.' : 'Network error applying workspace targets.'));
    } finally {
      setIsConfirmingTargets(false);
    }
  };

  const handleEnterSingleTarget = async (
    platform: 'discord' | 'telegram',
    externalId: string,
    displayName: string
  ) => {
    setError(null);
    const key = `${platform}:${externalId}`;
    setEnteringTargetKey(key);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'onboard_platform_target',
          payload: {
            platform,
            externalId,
            name: displayName
          }
        })
      });
      const json = await res.json();
      if (!res.ok || !json?.success) {
        setError(json?.error || (isRtl ? 'تعذر الدخول إلى هذا الهدف.' : 'Unable to enter selected server/group.'));
        return;
      }
      const resPayload = json.result as {
        community?: Community;
        scopeKey?: string;
        needsBotInstall?: boolean;
        botInstallUrl?: string;
      };
      if (resPayload?.needsBotInstall && resPayload.botInstallUrl) {
        window.location.assign(resPayload.botInstallUrl);
        return;
      }
      if (resPayload?.community) {
        await onTargetEntered?.(resPayload.community, resPayload.scopeKey);
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg || (isRtl ? 'حدث خطأ في الاتصال بالخادم.' : 'Network error onboarding selected target.'));
    } finally {
      setEnteringTargetKey(null);
    }
  };

  const handleManualProceed = async () => {
    setError(null);
    const targetPath = selectedPath || (isOwnerFlow ? 'owner' : null);
    if (!targetPath) {
      setError(isRtl ? 'يرجى اختيار مسارك للبدء' : 'Please choose your primary path to get started.');
      return;
    }

    if (targetPath === 'owner' && !communityName.trim()) {
      setError(
        isRtl
          ? 'اختر خادماً أو مجموعة أعلاه أو أدخل اسماً يدوياً'
          : 'Select a server/group above or enter a manual community name.'
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await onSelectRole(targetPath, {
        communityName: communityName.trim() || undefined,
        inviteCode: inviteCode.trim() || undefined
      });
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      setError(msg || (isRtl ? 'حدث خطأ أثناء الإعداد' : 'Setup failed. Please try again.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const botStartGroupUrl =
    ownerDiscovery?.telegramStartGroupUrl ||
    `https://t.me/${ownerDiscovery?.telegramBotUsername || 'CommunityOutcomeBot'}?startgroup=owner_${user?.id || 'me'}`;

  return (
    <div
      dir={isRtl ? 'rtl' : 'ltr'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-3 sm:p-4 overflow-y-auto"
    >
      <div className="relative w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-7 shadow-2xl shadow-indigo-950/40 my-4 max-h-[92dvh] overflow-y-auto">
        {/* Header */}
        <div className="text-center space-y-2 mb-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-semibold text-indigo-400">
            <Sparkles className="h-3.5 w-3.5" />
            <span>{isRtl ? 'اختيار الخادم أو المجموعة' : 'Community & Target Selector'}</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {isOwnerFlow
              ? persona === 'telegram_only'
                ? isRtl
                  ? 'اختر مجموعات تيلغرام الخاصة بك'
                  : 'Select Your Telegram Groups'
                : persona === 'discord_only'
                  ? isRtl
                    ? 'اختر خوادم ديسكورد الخاصة بك'
                    : 'Select Your Discord Servers'
                  : isRtl
                    ? 'اختر مجموعات تيلغرام وخوادم ديسكورد'
                    : 'Select Telegram Groups & Discord Servers'
              : isMemberFlow
                ? isRtl
                  ? 'اختر المجتمع الموثق للدخول كعضو'
                  : 'Choose Your Verified Community'
                : isRtl
                  ? 'اختر مسار انضمامك إلى المنظومة'
                  : 'Choose Your Onboarding Path'}
          </h2>
          <p className="text-xs text-slate-400 max-w-lg mx-auto leading-relaxed">
            {isOwnerFlow
              ? isRtl
                ? 'حدّد المجموعات والخوادم التي تديرها وقرّر دمجها في مجتمع واحد موحد أو فصل كل منها في مجتمع مستقل — دون كتابة أسماء يدوياً.'
                : 'Check the groups/servers you manage and choose whether to unify them in 1 community or keep each one separate.'
              : isMemberFlow
                ? isRtl
                  ? 'تظهر هنا فقط المجتمعات التي ثبتت عضويتك فيها فعلياً، أو فعّل رمز دعوة صالحاً للانضمام.'
                  : 'Only communities where your membership is verified appear here, or redeem an invite code below.'
                : isRtl
                  ? 'تحدد هذه الخطوة مساحة العمل الافتراضية وصلاحياتك.'
                  : 'Select how you intend to engage. Workspaces and permissions are strictly isolated.'}
          </p>
          {(isOwnerFlow || isMemberFlow) && (
            <div className="pt-1 flex items-center justify-center">
              <button
                type="button"
                onClick={() => setSelectedPath(isOwnerFlow ? 'member' : 'owner')}
                className="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 underline underline-offset-4"
              >
                {isOwnerFlow
                  ? isRtl
                    ? 'التبديل إلى اختيار مجتمعاتي كعضو ←'
                    : 'Switch to My Member Servers / Groups →'
                  : isRtl
                    ? 'التبديل إلى إدارة مجموعاتي وخوادمي كمالك ←'
                    : 'Switch to My Owned Servers / Groups →'}
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Role Selector — ONLY shown when caller did NOT already choose Owner or Member */}
        {!isOwnerFlow && !isMemberFlow && (
          <div
            className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6"
            role="radiogroup"
            aria-label={isRtl ? 'مسار الانضمام' : 'Onboarding Path'}
          >
            <button
              type="button"
              role="radio"
              aria-checked={false}
              onClick={() => setSelectedPath('owner')}
              className="cursor-pointer rounded-xl border p-4 transition-all text-start relative flex flex-col justify-between border-slate-800 bg-slate-950 hover:border-slate-700"
            >
              <div className="space-y-2.5">
                <div className="h-9 w-9 rounded-lg bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">
                    {isRtl ? 'إدارة خادم ديسكورد أو مجموعة تيلغرام' : 'Manage a Discord Server or Telegram Group'}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isRtl
                      ? 'اختر المجموعات أو الخوادم المرتبطة بحسابك وحدد توحيدها أو فصلها.'
                      : 'Select your verified servers/groups and unify or separate them cleanly.'}
                  </p>
                </div>
              </div>
              <div className="mt-3 pt-2.5 text-[11px] font-mono text-indigo-300 flex items-center gap-1">
                <span>{isRtl ? 'اختيار الخوادم والمجموعات' : 'Select Servers / Groups'}</span>
                <ArrowRight className="h-3 w-3 rtl:rotate-180" />
              </div>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={selectedPath === 'member'}
              onClick={() => setSelectedPath('member')}
              className={`cursor-pointer rounded-xl border p-4 transition-all text-start relative flex flex-col justify-between ${
                selectedPath === 'member'
                  ? 'border-violet-500 bg-violet-950/20 shadow-lg shadow-violet-900/30 ring-1 ring-violet-500'
                  : 'border-slate-800 bg-slate-950 hover:border-slate-700'
              }`}
            >
              {selectedPath === 'member' && (
                <div className="absolute top-3 end-3 text-violet-400">
                  <CheckCircle2 className="h-5 w-5" />
                </div>
              )}
              <div className="space-y-2.5">
                <div className="h-9 w-9 rounded-lg bg-violet-500/10 border border-violet-500/30 flex items-center justify-center text-violet-400">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">
                    {isRtl ? 'أنا عضو مساهم في المجتمع' : 'I am a Community Member'}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isRtl
                      ? 'المساهمة في المهام، تقديم العروض، وبناء جواز السفر المعتمد.'
                      : 'Contribute to deliverables, respond to requests, and build your verified passport.'}
                  </p>
                </div>
              </div>
              <div className="mt-3 pt-2.5 text-[11px] font-mono text-violet-300 flex items-center gap-1">
                <span>{isRtl ? 'تفعيل مساحة العضو' : 'Access Member Space'}</span>
                <ArrowRight className="h-3 w-3 rtl:rotate-180" />
              </div>
            </button>
          </div>
        )}

        {/* OWNER FLOW: Persona-Isolated Multi-Select + Unified vs Separate Decision */}
        {isOwnerFlow && (
          <div className="space-y-4 mb-5">
            {/* Live Plan Limits Summary Bar */}
            {persona !== 'email_only' && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 text-slate-300">
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono font-bold text-[10px] ${
                      isProPlan
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    }`}
                  >
                    {isProPlan ? 'PRO' : 'FREE'}
                  </span>
                  <span>
                    {isRtl
                      ? `المحدد: ${visibleSelectedTg.length}/${maxTgLimit} تيلغرام · ${visibleSelectedDc.length}/${maxDcLimit} ديسكورد`
                      : `Selected: ${visibleSelectedTg.length}/${maxTgLimit} TG · ${visibleSelectedDc.length}/${maxDcLimit} DC · Max ${maxCommLimit} comm`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void fetchDiscovery(true)}
                  disabled={discoveryLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${discoveryLoading ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'تحديث القائمة' : 'Refresh'}</span>
                </button>
              </div>
            )}

            {/* Community Architecture Mode Toggle (Unified vs Separate) */}
            {persona !== 'email_only' && (telegramGroups.length > 0 || discordServers.length > 0) && (
              <div className="rounded-xl border border-indigo-500/25 bg-slate-950/75 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-indigo-400" />
                    <span>
                      {isRtl
                        ? 'تنظيم المجموعات والخوادم (توحيد أم فصل؟)'
                        : 'Community Layout (Unified or Separate?)'}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSelectedCommunityMode('unified');
                    }}
                    className={`min-h-[44px] rounded-lg border p-2.5 text-start transition-all ${
                      selectedCommunityMode === 'unified'
                        ? 'border-indigo-500 bg-indigo-600/20 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold">
                      {isRtl ? 'توحيد في مجتمع واحد مشترك' : 'Unified (1 Shared Community)'}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {isRtl
                        ? 'كل الأهداف المحددة تعمل معاً داخل مجتمع واحد ومزامنة واحدة.'
                        : 'All selected groups/servers sync into one community hub.'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSelectedCommunityMode('separate');
                    }}
                    className={`min-h-[44px] rounded-lg border p-2.5 text-start transition-all ${
                      selectedCommunityMode === 'separate'
                        ? 'border-amber-500 bg-amber-500/15 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-bold flex items-center justify-between gap-1">
                      <span>{isRtl ? 'مجتمع مستقل لكل مجموعة/خادم' : 'Separate Communities'}</span>
                      {!isProPlan && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-mono text-amber-300">
                          PRO &gt;1
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {isRtl
                        ? 'لكل خادم أو مجموعة بياناته وأعضاؤه وإعداداته المنفصلة.'
                        : 'Each selected group/server gets its own isolated community.'}
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Dual-platform switcher ONLY if user genuinely linked BOTH accounts */}
            {persona === 'both' && (
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-950 p-1.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setPlatformTab('telegram')}
                  className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-all ${
                    platformTab === 'telegram'
                      ? 'bg-[#229ED9]/20 text-[#6ecdf9] border border-[#229ED9]/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>
                    {isRtl
                      ? `تيلغرام (${visibleSelectedTg.length}/${telegramGroups.length})`
                      : `Telegram (${visibleSelectedTg.length}/${telegramGroups.length})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlatformTab('discord')}
                  className={`min-h-[42px] flex items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-all ${
                    platformTab === 'discord'
                      ? 'bg-[#5865F2]/20 text-[#a5b2ff] border border-[#5865F2]/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" />
                  <span>
                    {isRtl
                      ? `ديسكورد (${visibleSelectedDc.length}/${discordServers.length})`
                      : `Discord (${visibleSelectedDc.length}/${discordServers.length})`}
                  </span>
                </button>
              </div>
            )}

            {/* DISCORD SERVERS MULTI-SELECT LIST */}
            {showDiscordList && (
              <div className="space-y-2.5">
                {discoveryLoading && discordServers.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-[#9aa8ff]" />
                    <span>{isRtl ? 'جاري فحص خوادم ديسكورد المرتبطة بحسابك...' : 'Scanning your Discord servers...'}</span>
                  </div>
                ) : discordServers.length > 0 ? (
                  <div className="space-y-2 max-h-[240px] overflow-y-auto pe-1">
                    {discordServers.map((srv) => {
                      const key = `discord:${srv.serverId}`;
                      const busy = enteringTargetKey === key;
                      const isChecked = selectedDcIds.includes(srv.serverId);
                      return (
                        <div
                          key={srv.serverId}
                          className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isChecked
                              ? 'border-[#5865F2] bg-[#5865F2]/10'
                              : 'border-[#5865F2]/25 bg-slate-950/90'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleDcSelection(srv.serverId)}
                            className="flex items-start gap-3 text-start min-w-0 flex-1"
                          >
                            <span className="mt-0.5 text-[#9aa8ff] shrink-0">
                              {isChecked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-500" />}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-white truncate">{srv.name}</span>
                                {srv.isOwner && (
                                  <span className="rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                    {isRtl ? 'مالك الخادم' : 'Owner'}
                                  </span>
                                )}
                                {srv.ownedByCurrentUser ? (
                                  <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    {isRtl ? 'مربوط مسبقاً' : 'Linked'}
                                  </span>
                                ) : srv.botPresent ? (
                                  <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                    {isRtl ? 'البوت موجود' : 'Bot Installed'}
                                  </span>
                                ) : (
                                  <span className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-medium text-slate-300">
                                    {isRtl ? 'يتطلب إضافة البوت' : 'Needs Bot Install'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 mt-0.5">ID: {srv.serverId}</p>
                            </div>
                          </button>

                          {srv.ownedByCurrentUser && (
                            <button
                              type="button"
                              disabled={Boolean(enteringTargetKey) || isConfirmingTargets}
                              onClick={() => void handleEnterSingleTarget('discord', srv.serverId, srv.name)}
                              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#5865F2]/50 bg-[#5865F2]/20 hover:bg-[#5865F2]/30 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50 shrink-0"
                            >
                              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span>{isRtl ? 'دخول سريع' : 'Quick Enter'}</span>}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300 space-y-3">
                    <p>
                      {isRtl
                        ? 'لم يظهر خادم ديسكورد بصلاحية إدارة في حسابك حالياً. أعد المصادقة مع منح صلاحية الخوادم.'
                        : 'No Discord server with Manage Server permission was found on this account yet.'}
                    </p>
                    <a
                      href="/api/discord/connect?mode=user&intent=owner&redirect=true"
                      target="_top"
                      className="min-h-[40px] inline-flex items-center gap-2 rounded-lg border border-[#5865F2]/50 bg-[#5865F2]/15 hover:bg-[#5865F2]/25 px-3 py-2 text-xs font-semibold text-[#a5b2ff]"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'إعادة جلب خوادم ديسكورد' : 'Refresh Discord OAuth Servers'}</span>
                    </a>
                  </div>
                )}
              </div>
            )}

            {/* TELEGRAM GROUPS MULTI-SELECT LIST */}
            {showTelegramList && (
              <div className="space-y-2.5">
                {discoveryLoading && telegramGroups.length === 0 ? (
                  <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                    <span>{isRtl ? 'جاري البحث عن مجموعات تيلغرام...' : 'Checking your Telegram groups...'}</span>
                  </div>
                ) : telegramGroups.length > 0 ? (
                  <div className="space-y-2 max-h-[240px] overflow-y-auto pe-1">
                    {telegramGroups.map((grp) => {
                      const key = `telegram:${grp.groupId}`;
                      const busy = enteringTargetKey === key;
                      const isChecked = selectedTgIds.includes(grp.groupId);
                      return (
                        <div
                          key={grp.groupId}
                          className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                            isChecked
                              ? 'border-[#229ED9] bg-[#229ED9]/10'
                              : 'border-[#229ED9]/25 bg-slate-950/90'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleTgSelection(grp.groupId)}
                            className="flex items-start gap-3 text-start min-w-0 flex-1"
                          >
                            <span className="mt-0.5 text-sky-400 shrink-0">
                              {isChecked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4 text-slate-500" />}
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-white truncate">{grp.title}</span>
                                {grp.ownedByCurrentUser ? (
                                  <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                    {isRtl ? 'مربوط مسبقاً' : 'Linked'}
                                  </span>
                                ) : (
                                  <span className="rounded bg-sky-500/15 border border-sky-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                    {isRtl ? 'أنت مشرف والبوت مضاف' : 'Admin Verified · Bot Added'}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] font-mono text-slate-500 mt-0.5">Group ID: {grp.groupId}</p>
                            </div>
                          </button>

                          {grp.ownedByCurrentUser && (
                            <button
                              type="button"
                              disabled={Boolean(enteringTargetKey) || isConfirmingTargets}
                              onClick={() => void handleEnterSingleTarget('telegram', grp.groupId, grp.title)}
                              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-400/50 bg-[#119AF5]/20 hover:bg-[#119AF5]/30 px-3 py-1.5 text-xs font-semibold text-white transition-colors disabled:opacity-50 shrink-0"
                            >
                              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span>{isRtl ? 'دخول سريع' : 'Quick Enter'}</span>}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                {/* Add Bot to Telegram Group Callout */}
                <div className="rounded-xl border border-sky-500/25 bg-sky-500/5 p-3.5 space-y-2">
                  <div className="text-xs font-semibold text-white">
                    {telegramGroups.length === 0
                      ? isRtl
                        ? 'أضف البوت إلى مجموعة تيلغرام الخاصة بك ثم اضغط تحديث'
                        : 'Add our bot to your Telegram group, then click Refresh'
                      : isRtl
                        ? 'إضافة مجموعة تيلغرام أخرى'
                        : 'Connect another Telegram group'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={botStartGroupUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] inline-flex items-center gap-2 rounded-lg bg-[#119AF5] hover:bg-[#1089da] px-3.5 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'إضافة البوت إلى مجموعة تيلغرام' : 'Add Bot to Telegram Group'}</span>
                      <ExternalLink className="h-3 w-3 opacity-80" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void fetchDiscovery(true)}
                      disabled={discoveryLoading}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-slate-950 hover:bg-slate-800 px-3 py-2 text-xs font-medium text-sky-200 transition-colors"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${discoveryLoading ? 'animate-spin' : ''}`} />
                      <span>{isRtl ? 'تمت الإضافة · تحديث' : 'I Added It · Refresh'}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Primary Confirm Multi-Select Action Button */}
            {persona !== 'email_only' && (telegramGroups.length > 0 || discordServers.length > 0) && (
              <button
                type="button"
                disabled={isConfirmingTargets || totalSelectedCount === 0}
                onClick={() => void handleConfirmSelectedTargets()}
                className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-indigo-600/30 transition-all disabled:opacity-50"
              >
                {isConfirmingTargets ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{isRtl ? 'جاري التجهيز والدخول...' : 'Configuring & Entering Workspace...'}</span>
                  </>
                ) : (
                  <>
                    <span>
                      {isRtl
                        ? `اعتماد الاختيار (${totalSelectedCount}) ودخول مساحة العمل (${selectedCommunityMode === 'unified' ? 'موحدة' : 'منفصلة'})`
                        : `Confirm ${totalSelectedCount} Selected (${selectedCommunityMode === 'unified' ? 'Unified' : 'Separate'}) & Enter`}
                    </span>
                    <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                  </>
                )}
              </button>
            )}

            {/* Email-only OR collapsed manual fallback */}
            {persona === 'email_only' ? (
              <div className="rounded-xl border border-indigo-500/25 bg-slate-950 p-4 space-y-3">
                <label className="block text-xs font-semibold text-slate-200">
                  {isRtl ? 'اسم المجتمع الجديد' : 'Community Name'} <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={communityName}
                  onChange={(e) => setCommunityName(e.target.value)}
                  placeholder="e.g. AI Builders Collective"
                  className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <p className="text-[11px] text-slate-400">
                  {isRtl
                    ? 'يمكنك أيضاً ربط حساب ديسكورد أو تيلغرام لاحقاً لاختيار خادمك أو مجموعتك تلقائياً.'
                    : 'Or link Discord/Telegram later from inside to pick your server or group automatically.'}
                </p>
              </div>
            ) : (
              <div className="border-t border-slate-800/80 pt-3">
                <button
                  type="button"
                  onClick={() => setShowManualFallback((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
                >
                  {showManualFallback ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  <span>
                    {isRtl ? 'أو إنشاء مساحة جديدة باسم يدوي (اختياري)' : 'Or create a standalone workspace by manual name'}
                  </span>
                </button>
                {showManualFallback && (
                  <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950 p-3.5 space-y-2.5">
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={communityName}
                        onChange={(e) => setCommunityName(e.target.value)}
                        placeholder={isRtl ? 'اسم المجتمع...' : 'Enter workspace name...'}
                        className="flex-1 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => void handleManualProceed()}
                        disabled={isSubmitting || !communityName.trim()}
                        className="min-h-[40px] rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {isSubmitting ? (isRtl ? 'جاري الإنشاء...' : 'Creating...') : isRtl ? 'إنشاء ودخول' : 'Create & Enter'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* MEMBER FLOW: Direct Multi-Server / Multi-Group Picker + Invite Redemption */}
        {isMemberFlow && (
          <div className="space-y-4 mb-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-violet-400" />
                <span>
                  {isRtl
                    ? `الخوادم والمجموعات الموثقة لديك (${memberCommunities.length})`
                    : `Your Verified Servers & Groups (${memberCommunities.length})`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void fetchDiscovery(true)}
                disabled={discoveryLoading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${discoveryLoading ? 'animate-spin' : ''}`} />
                <span>{isRtl ? 'تحديث' : 'Refresh'}</span>
              </button>
            </div>

            {memberCommunities.length > 1 && hasMemberDiscord && hasMemberTelegram && (
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-950 p-1.5 border border-slate-800">
                <button
                  type="button"
                  onClick={() => setMemberPlatformFilter('all')}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all ${
                    memberPlatformFilter === 'all'
                      ? 'bg-indigo-600/25 text-white border border-indigo-500/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {isRtl ? `الكل (${memberCommunities.length})` : `All (${memberCommunities.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => setMemberPlatformFilter('telegram')}
                  className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all ${
                    memberPlatformFilter === 'telegram'
                      ? 'bg-[#229ED9]/20 text-[#6ecdf9] border border-[#229ED9]/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'تيلغرام' : 'Telegram'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemberPlatformFilter('discord')}
                  className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold transition-all ${
                    memberPlatformFilter === 'discord'
                      ? 'bg-[#5865F2]/20 text-[#a5b2ff] border border-[#5865F2]/40'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Bot className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'ديسكورد' : 'Discord'}</span>
                </button>
              </div>
            )}

            {discoveryLoading && memberCommunities.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-6 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-violet-400" />
                <span>{isRtl ? 'جاري البحث عن خوادمك ومجموعاتك...' : 'Loading your verified servers & groups...'}</span>
              </div>
            ) : filteredMemberCommunities.length > 0 ? (
              <div className="space-y-2 max-h-[280px] overflow-y-auto pe-1">
                {filteredMemberCommunities.map((entry) => {
                  const c = entry.community;
                  const tgLabel = c.telegramGroupTitle ? `Telegram: ${c.telegramGroupTitle}` : null;
                  const dcLabel = c.discordServerName ? `Discord: ${c.discordServerName}` : null;
                  const subline = [tgLabel, dcLabel].filter(Boolean).join(' · ') || c.category;
                  return (
                    <div
                      key={c.id}
                      className="rounded-xl border border-slate-800 bg-slate-950/90 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-white truncate">{c.name}</span>
                          <span className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[10px] font-mono text-slate-300 uppercase">
                            {entry.role === 'community_owner' ? (isRtl ? 'مالك' : 'OWNER') : entry.role}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate mt-0.5">{subline}</p>
                      </div>

                      <button
                        type="button"
                        onClick={async () => {
                          if (onMemberCommunitySelected) {
                            await onMemberCommunitySelected(c.id);
                          } else {
                            await onSelectRole('member', { communityId: c.id });
                          }
                          onClose();
                        }}
                        className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-semibold text-white transition-colors shrink-0"
                      >
                        <span>
                          {c.telegramConnected && !c.discordConnected
                            ? isRtl
                              ? 'دخول المجموعة'
                              : 'Enter Group'
                            : c.discordConnected && !c.telegramConnected
                              ? isRtl
                                ? 'دخول الخادم'
                                : 'Enter Server'
                              : isRtl
                                ? 'دخول المجتمع'
                                : 'Enter Community'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs text-slate-300 space-y-2">
                <p>
                  {isRtl
                    ? 'لم يتم العثور على مجتمعات موثقة مطابقة بعد. يمكنك إدخال رمز الدعوة بالأسفل أو تشغيل /hub داخل مجموعة تيليغرام أو ربط ديسكورد.'
                    : 'No matching verified servers or groups found yet. Enter an invite code below, run /hub in a Telegram group, or sync Discord.'}
                </p>
              </div>
            )}

            <div className="rounded-xl border border-violet-500/20 bg-slate-950 p-4 space-y-3">
              <label className="block text-xs font-semibold text-slate-200">
                {isRtl ? 'الانضمام برمز دعوة (اختياري)' : 'Join with Community Invite Code (Optional)'}
              </label>
              <input
                type="text"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value)}
                placeholder="e.g. DEVFORGE-2026 or INV-9821"
                className="w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500"
              />
            </div>

            {(!user?.identities?.discordId || !user?.identities?.telegramId) && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                    <Compass className="h-3.5 w-3.5 text-violet-400" />
                    <span>{isRtl ? 'ربط حساب لاكتشاف المزيد من المجتمعات' : 'Link Account to Discover More Servers / Groups'}</span>
                  </span>
                  <Layers className="h-3.5 w-3.5 text-slate-500" />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {!user?.identities?.discordId && (
                    <a
                      href="/api/discord/connect?mode=user&intent=member&redirect=true"
                      target="_top"
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#5865F2]/50 bg-[#5865F2]/15 hover:bg-[#5865F2]/25 px-3 py-2 text-xs font-semibold text-[#9aa8ff] transition-all"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'ربط Discord' : 'Link Discord'}</span>
                    </a>
                  )}
                  {!user?.identities?.telegramId && (
                    <TelegramLoginButton
                      mode="link"
                      size="small"
                      isRtl={isRtl}
                      returnTo="/?tab=member&discovery=select"
                      onSuccess={() => {
                        window.location.reload();
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg px-4 py-2 text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors"
          >
            {isRtl ? 'إغلاق / لاحقاً' : 'Close'}
          </button>

          {(!isOwnerFlow || persona === 'email_only') &&
            (!isMemberFlow || Boolean(inviteCode.trim()) || memberCommunities.length === 0) && (
              <button
                type="button"
                onClick={() => void handleManualProceed()}
                disabled={(!isOwnerFlow && !selectedPath) || isSubmitting}
                className="min-h-[44px] flex items-center gap-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/30 transition-all disabled:opacity-50"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{isRtl ? 'جاري التجهيز...' : 'Configuring...'}</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5 opacity-80" />
                    <span>
                      {isMemberFlow && inviteCode.trim()
                        ? isRtl
                          ? 'تفعيل رمز الدعوة والدخول'
                          : 'Redeem Code & Enter'
                        : isRtl
                          ? 'المتابعة إلى مساحة العمل'
                          : 'Continue to Workspace'}
                    </span>
                    <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                  </>
                )}
              </button>
            )}
        </div>
      </div>
    </div>
  );
};
