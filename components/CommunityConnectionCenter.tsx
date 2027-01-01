'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Community,
  Language,
  User,
  UserRole,
  IntegrationCheckResult,
  BotReadinessChecklist,
  BotServiceSettings,
  BotInteractionLog,
  WorkspaceSummary,
  BillingTargetSummary
} from '@/lib/types';
import {
  Bot,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  RefreshCw,
  Send,
  Unlink,
  Copy,
  Check,
  Pin,
  Sparkles,
  Terminal,
  Wrench,
  ShieldCheck,
  Activity,
  Sliders,
  MessageSquare,
  XCircle,
  Layers
} from 'lucide-react';

interface CommunityConnectionCenterProps {
  community: Community;
  currentUser: User;
  currentUserRole?: UserRole;
  workspaceSummary?: WorkspaceSummary;
  billingTargets?: BillingTargetSummary[];
  activeScopeKey?: string;
  onSelectScope?: (communityId: string, scopeKey?: string) => void;
  ownedCommunities?: Community[];
  lang: Language;
  onRefresh: () => void;
}

const DEFAULT_SERVICE_SETTINGS: BotServiceSettings = {
  autoBroadcastRequests: true,
  autoBroadcastTasks: true,
  autoBroadcastContributions: true,
  enableHelpRequests: true,
  enableTasks: true,
  enableContributions: true,
  enableEvents: true,
  allowedReviewerRoles: ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer']
};

export const CommunityConnectionCenter: React.FC<CommunityConnectionCenterProps> = ({
  community,
  currentUser,
  currentUserRole = 'community_owner',
  workspaceSummary,
  billingTargets = [],
  activeScopeKey = '',
  onSelectScope,
  ownedCommunities = [],
  lang,
  onRefresh
}) => {
  const isRtl = lang === 'ar';

  // Two completely non-overlapping platform hubs: 'discord' | 'telegram'
  const initialPlatformHub: 'discord' | 'telegram' =
    community.telegramConfig?.connected &&
    community.telegramConfig?.status !== 'disconnected' &&
    !(community.discordConfig?.connected && community.discordConfig?.status !== 'disconnected')
      ? 'telegram'
      : community.discordConfig?.connected &&
          community.discordConfig?.status !== 'disconnected' &&
          !(community.telegramConfig?.connected && community.telegramConfig?.status !== 'disconnected')
        ? 'discord'
        : currentUser.identities?.telegramId && !currentUser.identities?.discordId
          ? 'telegram'
          : 'discord';
  const [activeHub, setActiveHub] = useState<'discord' | 'telegram'>(initialPlatformHub);

  useEffect(() => {
    const dcOn = Boolean(community.discordConfig?.connected && community.discordConfig?.status !== 'disconnected');
    const tgOn = Boolean(community.telegramConfig?.connected && community.telegramConfig?.status !== 'disconnected');
    const nextHub: 'discord' | 'telegram' | null =
      tgOn && !dcOn
        ? 'telegram'
        : dcOn && !tgOn
          ? 'discord'
          : !dcOn && !tgOn && currentUser.identities?.telegramId && !currentUser.identities?.discordId
            ? 'telegram'
            : !dcOn && !tgOn && currentUser.identities?.discordId && !currentUser.identities?.telegramId
              ? 'discord'
              : null;
    if (!nextHub) return;
    const t = setTimeout(() => setActiveHub(nextHub), 0);
    return () => clearTimeout(t);
  }, [
    community.id,
    community.discordConfig?.connected,
    community.discordConfig?.status,
    community.telegramConfig?.connected,
    community.telegramConfig?.status,
    currentUser.identities?.discordId,
    currentUser.identities?.telegramId
  ]);

  // Discord Hub State
  const [isVerifyingDiscord, setIsVerifyingDiscord] = useState(false);
  const [isRegisteringDiscordCommands, setIsRegisteringDiscordCommands] = useState(false);
  const [isPublishingDiscordMenu, setIsPublishingDiscordMenu] = useState(false);
  const [isLoadingChannels, setIsLoadingChannels] = useState(false);
  const [discordChannels, setDiscordChannels] = useState<{ id: string; name: string; type: number }[]>([]);
  const [manageableGuilds, setManageableGuilds] = useState<Array<{
    id: string;
    name: string;
    isOwner: boolean;
    botPresent?: boolean;
    linkedCommunityId?: string | null;
    linkedCommunityName?: string | null;
  }>>([]);
  const [pendingDiscordGuild, setPendingDiscordGuild] = useState<{
    guildId: string;
    serverName: string;
    channelId?: string;
    channelName?: string;
    grantedPermissions: string[];
    missingPermissions: string[];
  } | null>(null);
  const [isConfirmingPendingDiscord, setIsConfirmingPendingDiscord] = useState(false);
  const [discordInstallUrl, setDiscordInstallUrl] = useState<string | null>(null);
  const [discordGuildInput, setDiscordGuildInput] = useState(community.discordConfig?.serverId || '');
  const [discordGuildNameInput, setDiscordGuildNameInput] = useState(community.discordConfig?.serverName || '');
  const [discordChannelInput, setDiscordChannelInput] = useState(community.discordConfig?.channelId || '');
  const [discordChannelNameInput, setDiscordChannelNameInput] = useState(community.discordConfig?.channelName || '');
  const [requestsChannelInput, setRequestsChannelInput] = useState(community.discordConfig?.requestsChannelId || '');
  const [requestsChannelNameInput, setRequestsChannelNameInput] = useState(community.discordConfig?.requestsChannelName || '');
  const [tasksChannelInput, setTasksChannelInput] = useState(community.discordConfig?.tasksChannelId || '');
  const [tasksChannelNameInput, setTasksChannelNameInput] = useState(community.discordConfig?.tasksChannelName || '');
  const [announcementsChannelInput, setAnnouncementsChannelInput] = useState(community.discordConfig?.announcementsChannelId || '');
  const [announcementsChannelNameInput, setAnnouncementsChannelNameInput] = useState(community.discordConfig?.announcementsChannelName || '');
  const [forumRequestsChannelInput, setForumRequestsChannelInput] = useState(community.discordConfig?.forumRequestsChannelId || '');
  const [forumTasksChannelInput, setForumTasksChannelInput] = useState(community.discordConfig?.forumTasksChannelId || '');
  const [autoThreadsForRequests, setAutoThreadsForRequests] = useState(Boolean(community.discordConfig?.autoThreadsForRequests));
  const [autoThreadsForTasks, setAutoThreadsForTasks] = useState(Boolean(community.discordConfig?.autoThreadsForTasks));
  const [autoRoleSync, setAutoRoleSync] = useState(community.discordConfig?.autoRoleSync ?? true);
  const [discordRoles, setDiscordRoles] = useState<Array<{ id: string; name: string; color: number }>>([]);
  const [isLoadingRoles, setIsLoadingRoles] = useState(false);
  const [isSyncingAllRoles, setIsSyncingAllRoles] = useState(false);
  const [roleMappings, setRoleMappings] = useState<Partial<Record<UserRole, string>>>(
    community.discordConfig?.roleMappings || {}
  );
  const [skillRoleMappings, setSkillRoleMappings] = useState<Record<string, string>>(
    community.discordConfig?.skillRoleMappings || {}
  );
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillRoleId, setNewSkillRoleId] = useState('');
  const [discordStatusMsg, setDiscordStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [discordLiveCheck, setDiscordLiveCheck] = useState<IntegrationCheckResult | null>(null);
  const [discordServiceSettings, setDiscordServiceSettings] = useState<BotServiceSettings>({
    ...DEFAULT_SERVICE_SETTINGS,
    ...(community.discordConfig?.serviceSettings || {})
  });

  // Telegram Hub State
  const [isVerifyingTelegram, setIsVerifyingTelegram] = useState(false);
  const [isSyncingTelegramWebhook, setIsSyncingTelegramWebhook] = useState(false);
  const [isPollingTelegramUpdates, setIsPollingTelegramUpdates] = useState(false);
  const [isPublishingTelegramMenu, setIsPublishingTelegramMenu] = useState(false);
  const [pinTelegramMenu, setPinTelegramMenu] = useState(true);
  const [tgChannelIdInput, setTgChannelIdInput] = useState(community.telegramConfig?.channelId || '');
  const [tgReqTopicInput, setTgReqTopicInput] = useState(
    community.telegramConfig?.requestsTopicId ? String(community.telegramConfig.requestsTopicId) : ''
  );
  const [tgTasksTopicInput, setTgTasksTopicInput] = useState(
    community.telegramConfig?.tasksTopicId ? String(community.telegramConfig.tasksTopicId) : ''
  );
  const [tgAnnTopicInput, setTgAnnTopicInput] = useState(
    community.telegramConfig?.announcementsTopicId ? String(community.telegramConfig.announcementsTopicId) : ''
  );
  const [tgPollsTopicInput, setTgPollsTopicInput] = useState(
    community.telegramConfig?.pollsTopicId ? String(community.telegramConfig.pollsTopicId) : ''
  );
  const [telegramWebhookUrl, setTelegramWebhookUrl] = useState<string | null>(null);
  const [telegramWebhookError, setTelegramWebhookError] = useState<string | null>(null);
  const [telegramPendingUpdates, setTelegramPendingUpdates] = useState<number | null>(null);
  const [telegramMissingAllowedUpdates, setTelegramMissingAllowedUpdates] = useState<string[]>([]);
  const [telegramChallenge, setTelegramChallenge] = useState<{
    code: string;
    command: string;
    expiresAt: string;
    botUsername: string;
    botLink: string;
    instructions: string[];
  } | null>(null);
  const [isGeneratingChallenge, setIsGeneratingChallenge] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [telegramStatusMsg, setTelegramStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [telegramPickerOwnerUrl, setTelegramPickerOwnerUrl] = useState<string>('https://t.me/CommunityOutcomeBot?start=pick_owner_group');
  const [isSendingTelegramPicker, setIsSendingTelegramPicker] = useState(false);
  const [isConfirmingPendingTelegram, setIsConfirmingPendingTelegram] = useState(false);
  const [pendingTelegramGroup, setPendingTelegramGroup] = useState<{
    groupChatId: string;
    groupTitle: string;
    botIsAdmin: boolean;
    permissions: string[];
    missingPermissions: string[];
    selectedAt?: string;
  } | null>(null);
  const [telegramPermissionReasons, setTelegramPermissionReasons] = useState<Array<{
    key: string;
    required: boolean;
    labelEn: string;
    labelAr: string;
    reasonEn: string;
    reasonAr: string;
  }>>([]);
  const [telegramLiveCheck, setTelegramLiveCheck] = useState<IntegrationCheckResult | null>(null);
  const [telegramServiceSettings, setTelegramServiceSettings] = useState<BotServiceSettings>({
    ...DEFAULT_SERVICE_SETTINGS,
    ...(community.telegramConfig?.serviceSettings || {})
  });

  // Shared Diagnostics, Settings Save & Test Delivery State
  const [discordReadiness, setDiscordReadiness] = useState<BotReadinessChecklist | null>(
    community.discordConfig?.readiness || null
  );
  const [telegramReadiness, setTelegramReadiness] = useState<BotReadinessChecklist | null>(
    community.telegramConfig?.readiness || null
  );
  const [botLogs, setBotLogs] = useState<BotInteractionLog[]>([]);
  const [isLoadingDiagnostics, setIsLoadingDiagnostics] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState<'discord' | 'telegram' | null>(null);
  const [isSendingTestMessage, setIsSendingTestMessage] = useState<'discord' | 'telegram' | null>(null);

  // Inline Disconnect State
  const [confirmDisconnect, setConfirmDisconnect] = useState<'discord' | 'telegram' | null>(null);
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [moveTargetCommId, setMoveTargetCommId] = useState<string>('');
  const [isMovingConnection, setIsMovingConnection] = useState<'discord' | 'telegram' | null>(null);

  const isOwnerOrAdmin = ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole);
  const isDiscordPaused = Boolean(
    community.discordConfig?.serverId &&
      workspaceSummary?.pausedDiscordServerIds?.includes(community.discordConfig.serverId)
  );
  const isTelegramPaused = Boolean(
    community.telegramConfig?.groupId &&
      workspaceSummary?.pausedTelegramGroupIds?.includes(community.telegramConfig.groupId)
  );
  const movableTargets = ownedCommunities.filter((c) => c.id !== community.id);
  const [isSwitchingTarget, setIsSwitchingTarget] = useState<string | null>(null);

  const discordTargetChoices = React.useMemo(() => {
    const fromBilling = billingTargets.filter((t) => t.platform === 'discord');
    if (fromBilling.length > 0) return fromBilling;
    const list: BillingTargetSummary[] = [];
    for (const s of community.connectedDiscordServers || []) {
      if (s.serverId && s.status !== 'disconnected') {
        list.push({
          scopeKey: `discord:${s.serverId}`,
          platform: 'discord',
          externalId: s.serverId,
          label: s.serverName || s.serverId,
          communityId: community.id,
          communityName: community.name,
          tier: 'free',
          status: 'active',
          priceMonthlyUsd: 0,
          currency: 'USD',
          mamUsed: 0,
          mamLimit: 100,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: ''
        });
      }
    }
    return list;
  }, [billingTargets, community.connectedDiscordServers, community.id, community.name]);

  const telegramTargetChoices = React.useMemo(() => {
    const fromBilling = billingTargets.filter((t) => t.platform === 'telegram');
    if (fromBilling.length > 0) return fromBilling;
    const list: BillingTargetSummary[] = [];
    for (const g of community.connectedTelegramGroups || []) {
      if (g.groupId && g.status !== 'disconnected') {
        list.push({
          scopeKey: `telegram:${g.groupId}`,
          platform: 'telegram',
          externalId: g.groupId,
          label: g.groupTitle || g.groupId,
          communityId: community.id,
          communityName: community.name,
          tier: 'free',
          status: 'active',
          priceMonthlyUsd: 0,
          currency: 'USD',
          mamUsed: 0,
          mamLimit: 100,
          cancelAtPeriodEnd: false,
          currentPeriodEnd: ''
        });
      }
    }
    return list;
  }, [billingTargets, community.connectedTelegramGroups, community.id, community.name]);

  const handleSelectPlatformTarget = async (target: BillingTargetSummary) => {
    setIsSwitchingTarget(target.scopeKey);
    try {
      const currentExtId =
        target.platform === 'discord' ? community.discordConfig?.serverId : community.telegramConfig?.groupId;
      if (target.communityId === community.id && target.externalId && target.externalId !== currentExtId) {
        await fetch('/api/data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            action: 'select_primary_connection',
            payload: {
              communityId: community.id,
              platform: target.platform,
              externalId: target.externalId
            }
          })
        });
      }
      onSelectScope?.(target.communityId, target.scopeKey);
      onRefresh();
    } catch {
      // ignore switch network warning
    } finally {
      setIsSwitchingTarget(null);
    }
  };

  const handleMoveConnection = async (platform: 'discord' | 'telegram', externalId?: string) => {
    const targetId = moveTargetCommId || movableTargets[0]?.id;
    if (!externalId || !targetId) return;
    setIsMovingConnection(platform);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'move_connection_to_community',
          payload: {
            platform,
            externalId,
            fromCommunityId: community.id,
            toCommunityId: targetId
          }
        })
      });
      const data = await res.json();
      if (res.ok && data?.success) {
        const msg = `Moved ${platform === 'discord' ? 'Discord server' : 'Telegram group'} to target community.`;
        if (platform === 'discord') setDiscordStatusMsg({ type: 'success', text: msg });
        else setTelegramStatusMsg({ type: 'success', text: msg });
        onRefresh();
      } else {
        const err = data?.error || `Failed moving ${platform} connection.`;
        if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: err });
        else setTelegramStatusMsg({ type: 'error', text: err });
      }
    } catch (err: any) {
      const msg = err?.message || `Failed moving ${platform} connection.`;
      if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: msg });
      else setTelegramStatusMsg({ type: 'error', text: msg });
    } finally {
      setIsMovingConnection(null);
    }
  };

  const loadDiagnostics = useCallback(async () => {
    if (!isOwnerOrAdmin) return;
    setIsLoadingDiagnostics(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'get_bot_diagnostics',
          payload: { communityId: community.id }
        })
      });
      const data = await res.json();
      if (data.success && data.result) {
        if (data.result.discordReadiness) setDiscordReadiness(data.result.discordReadiness);
        if (data.result.telegramReadiness) setTelegramReadiness(data.result.telegramReadiness);
        if (Array.isArray(data.result.logs)) setBotLogs(data.result.logs);
      }
    } catch (err) {
      console.warn('[CommunityConnectionCenter] failed loading bot diagnostics:', err);
    } finally {
      setIsLoadingDiagnostics(false);
    }
  }, [community.id, isOwnerOrAdmin]);

  // Sync manual server inputs & settings when selected community changes
  useEffect(() => {
    const timer = setTimeout(() => {
      setDiscordGuildInput(community.discordConfig?.serverId || '');
      setDiscordGuildNameInput(community.discordConfig?.serverName || '');
      setDiscordChannelInput(community.discordConfig?.channelId || '');
      setDiscordChannelNameInput(community.discordConfig?.channelName || '');
      setRequestsChannelInput(community.discordConfig?.requestsChannelId || '');
      setRequestsChannelNameInput(community.discordConfig?.requestsChannelName || '');
      setTasksChannelInput(community.discordConfig?.tasksChannelId || '');
      setTasksChannelNameInput(community.discordConfig?.tasksChannelName || '');
      setAnnouncementsChannelInput(community.discordConfig?.announcementsChannelId || '');
      setAnnouncementsChannelNameInput(community.discordConfig?.announcementsChannelName || '');
      setForumRequestsChannelInput(community.discordConfig?.forumRequestsChannelId || '');
      setForumTasksChannelInput(community.discordConfig?.forumTasksChannelId || '');
      setAutoThreadsForRequests(Boolean(community.discordConfig?.autoThreadsForRequests));
      setAutoThreadsForTasks(Boolean(community.discordConfig?.autoThreadsForTasks));
      setAutoRoleSync(community.discordConfig?.autoRoleSync ?? true);
      setRoleMappings(community.discordConfig?.roleMappings || {});
      setSkillRoleMappings(community.discordConfig?.skillRoleMappings || {});
      setTgChannelIdInput(community.telegramConfig?.channelId || '');
      setTgReqTopicInput(community.telegramConfig?.requestsTopicId ? String(community.telegramConfig.requestsTopicId) : '');
      setTgTasksTopicInput(community.telegramConfig?.tasksTopicId ? String(community.telegramConfig.tasksTopicId) : '');
      setTgAnnTopicInput(community.telegramConfig?.announcementsTopicId ? String(community.telegramConfig.announcementsTopicId) : '');
      setTgPollsTopicInput(community.telegramConfig?.pollsTopicId ? String(community.telegramConfig.pollsTopicId) : '');
      setDiscordServiceSettings({ ...DEFAULT_SERVICE_SETTINGS, ...(community.discordConfig?.serviceSettings || {}) });
      setTelegramServiceSettings({ ...DEFAULT_SERVICE_SETTINGS, ...(community.telegramConfig?.serviceSettings || {}) });
      setDiscordReadiness(community.discordConfig?.readiness || null);
      setTelegramReadiness(community.telegramConfig?.readiness || null);
      setConfirmDisconnect(null);
      setTelegramChallenge(null);
      setDiscordStatusMsg(null);
      setTelegramStatusMsg(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [
    community.id,
    community.discordConfig?.serverId,
    community.discordConfig?.serverName,
    community.discordConfig?.channelId,
    community.discordConfig?.channelName,
    community.discordConfig?.requestsChannelId,
    community.discordConfig?.requestsChannelName,
    community.discordConfig?.tasksChannelId,
    community.discordConfig?.tasksChannelName,
    community.discordConfig?.announcementsChannelId,
    community.discordConfig?.announcementsChannelName,
    community.discordConfig?.forumRequestsChannelId,
    community.discordConfig?.forumTasksChannelId,
    community.discordConfig?.autoThreadsForRequests,
    community.discordConfig?.autoThreadsForTasks,
    community.discordConfig?.autoRoleSync,
    community.discordConfig?.roleMappings,
    community.discordConfig?.skillRoleMappings,
    community.discordConfig?.serviceSettings,
    community.discordConfig?.readiness,
    community.telegramConfig?.channelId,
    community.telegramConfig?.requestsTopicId,
    community.telegramConfig?.tasksTopicId,
    community.telegramConfig?.announcementsTopicId,
    community.telegramConfig?.pollsTopicId,
    community.telegramConfig?.serviceSettings,
    community.telegramConfig?.readiness
  ]);

  // Load Discord install URL, manageable servers, channels, Telegram webhook info & diagnostics on mount
  useEffect(() => {
    let active = true;
    const fetchInitialInfo = async () => {
      try {
        const initialGuild = (community.discordConfig?.serverId || '').trim();
        const res = await fetch(`/api/discord/connect?communityId=${community.id}${initialGuild ? `&guildId=${encodeURIComponent(initialGuild)}` : ''}`);
        const data = await res.json();
        if (active && data.success && data.installUrl) {
          setDiscordInstallUrl(data.installUrl);
        }
      } catch (err) {
        console.warn('[CommunityConnectionCenter] failed loading discord connect url:', err);
      }
      try {
        const discRes = await fetch('/api/member/discovery', { credentials: 'include' });
        const discData = await discRes.json();
        if (active && discData?.success) {
          const ownerServers: Array<{
            serverId: string;
            name: string;
            isOwner: boolean;
            botPresent?: boolean;
            linkedCommunityId?: string | null;
            linkedCommunityName?: string | null;
          }> = Array.isArray(discData.ownerDiscovery?.discordServers) ? discData.ownerDiscovery.discordServers : [];
          const cookieGuilds: Array<{ id: string; name: string; isOwner: boolean }> =
            Array.isArray(discData.discovery?.manageableDiscordGuilds) ? discData.discovery.manageableDiscordGuilds : [];
          const merged = new Map<string, {
            id: string;
            name: string;
            isOwner: boolean;
            botPresent?: boolean;
            linkedCommunityId?: string | null;
            linkedCommunityName?: string | null;
          }>();
          for (const s of ownerServers) {
            merged.set(s.serverId, {
              id: s.serverId,
              name: s.name,
              isOwner: s.isOwner,
              botPresent: s.botPresent,
              linkedCommunityId: s.linkedCommunityId,
              linkedCommunityName: s.linkedCommunityName
            });
          }
          for (const g of cookieGuilds) {
            if (!merged.has(g.id)) {
              merged.set(g.id, { id: g.id, name: g.name, isOwner: g.isOwner });
            }
          }
          setManageableGuilds(Array.from(merged.values()));
          if (discData.ownerDiscovery?.telegramPickerOwnerUrl) {
            setTelegramPickerOwnerUrl(discData.ownerDiscovery.telegramPickerOwnerUrl);
          }
          setPendingTelegramGroup(discData.ownerDiscovery?.pendingTelegramGroup || null);
          setPendingDiscordGuild(discData.ownerDiscovery?.pendingDiscordGuild || null);
        }
      } catch {
        // ignore if discovery unavailable
      }
      try {
        const pickRes = await fetch('/api/telegram/chat-picker', { credentials: 'include' });
        const pickData = await pickRes.json();
        if (active && pickData?.success) {
          if (pickData.fallbackOwnerUrl) setTelegramPickerOwnerUrl(pickData.fallbackOwnerUrl);
          if (Array.isArray(pickData.permissionReasons)) setTelegramPermissionReasons(pickData.permissionReasons);
          setPendingTelegramGroup(pickData.pendingSelection || null);
        }
      } catch {
        // ignore
      }
      if (community.discordConfig?.serverId) {
        try {
          const chRes = await fetch(`/api/discord/channels?communityId=${community.id}`, { credentials: 'include' });
          const chData = await chRes.json();
          if (active && chData.success && Array.isArray(chData.channels)) {
            setDiscordChannels(chData.channels);
          }
        } catch {
          // ignore if bot token not configured
        }
        try {
          const rRes = await fetch(`/api/discord/roles?communityId=${community.id}`, { credentials: 'include' });
          const rData = await rRes.json();
          if (active && rData.success && Array.isArray(rData.roles)) {
            setDiscordRoles(rData.roles);
          }
        } catch {
          // ignore if bot token not configured
        }
      }
      try {
        const tgRes = await fetch('/api/telegram/register-webhook');
        const tgData = await tgRes.json();
        if (active && tgData.success && tgData.webhookInfo) {
          setTelegramWebhookUrl(tgData.webhookInfo.url || null);
          setTelegramWebhookError(tgData.webhookInfo.last_error_message || null);
          if (typeof tgData.webhookInfo.pending_update_count === 'number') {
            setTelegramPendingUpdates(tgData.webhookInfo.pending_update_count);
          }
          const allowed = Array.isArray(tgData.webhookInfo.allowed_updates)
            ? tgData.webhookInfo.allowed_updates.map(String)
            : [];
          const missing = !tgData.webhookInfo.url
            ? []
            : Array.isArray(tgData.webhookInfo.allowed_updates)
            ? ['my_chat_member', 'chat_member'].filter((u) => !allowed.includes(u))
            : ['chat_member'];
          setTelegramMissingAllowedUpdates(missing);
        }
      } catch (err) {
        console.warn('[CommunityConnectionCenter] failed loading telegram webhook info:', err);
      }
      if (active) {
        await loadDiagnostics();
      }
    };
    if (isOwnerOrAdmin) {
      fetchInitialInfo();
    }
    return () => {
      active = false;
    };
  }, [community.id, community.discordConfig?.serverId, isOwnerOrAdmin, loadDiagnostics]);

  // Handle Discord Live Verification (checks bot token, server membership, permissions & channels)
  const handleVerifyDiscord = async () => {
    setIsVerifyingDiscord(true);
    setDiscordStatusMsg(null);
    try {
      const res = await fetch('/api/integrations/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          platform: 'discord',
          communityId: community.id,
          serverId: discordGuildInput.trim() || undefined
        })
      });
      const data = await res.json();
      if (data.success && data.result) {
        setDiscordLiveCheck(data.result);
        if (data.result.readiness) setDiscordReadiness(data.result.readiness);
        if (Array.isArray(data.result.channels) && data.result.channels.length > 0) {
          setDiscordChannels(data.result.channels);
        }
        setDiscordStatusMsg({
          type:
            data.result.status === 'connected'
              ? 'success'
              : data.result.status === 'error'
              ? 'error'
              : 'info',
          text: data.result.details || 'Discord bot verification completed.'
        });
        await loadDiagnostics();
        onRefresh();
      } else if (!data.success) {
        setDiscordStatusMsg({ type: 'error', text: data.error || 'Discord verification failed.' });
      }
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Verification failed: ${err.message}` });
    } finally {
      setIsVerifyingDiscord(false);
    }
  };

  // Discover live Discord text channels in linked guild
  const handleFetchDiscordChannels = async () => {
    setIsLoadingChannels(true);
    setDiscordStatusMsg(null);
    try {
      const targetSrv = discordGuildInput.trim() || community.discordConfig?.serverId || '';
      const res = await fetch(
        `/api/discord/channels?communityId=${community.id}${targetSrv ? `&serverId=${encodeURIComponent(targetSrv)}` : ''}`,
        { credentials: 'include' }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDiscordStatusMsg({ type: 'error', text: data.error || 'Failed to fetch Discord channels.' });
        return;
      }
      setDiscordChannels(Array.isArray(data.channels) ? data.channels : []);
      if (data.channels?.length > 0 && !discordChannelInput) {
        setDiscordChannelInput(data.channels[0].id);
        setDiscordChannelNameInput(data.channels[0].name);
      }
      setDiscordStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم جلب ${data.channels?.length || 0} قناة نصية من خادم ديسكورد.`
          : `Loaded ${data.channels?.length || 0} text channels from your Discord server.`
      });
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Failed fetching channels: ${err.message}` });
    } finally {
      setIsLoadingChannels(false);
    }
  };

  const handleFetchDiscordRoles = async () => {
    setIsLoadingRoles(true);
    setDiscordStatusMsg(null);
    try {
      const targetSrv = discordGuildInput.trim() || community.discordConfig?.serverId || '';
      const res = await fetch(
        `/api/discord/roles?communityId=${community.id}${targetSrv ? `&serverId=${encodeURIComponent(targetSrv)}` : ''}`,
        { credentials: 'include' }
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDiscordStatusMsg({ type: 'error', text: data.error || 'Failed to fetch Discord server roles.' });
        return;
      }
      setDiscordRoles(Array.isArray(data.roles) ? data.roles : []);
      setDiscordStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم جلب ${data.roles?.length || 0} دور من خادم Discord.`
          : `Loaded ${data.roles?.length || 0} assignable roles from your Discord server.`
      });
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Failed loading roles: ${err.message}` });
    } finally {
      setIsLoadingRoles(false);
    }
  };

  const handleSyncAllDiscordRoles = async () => {
    setIsSyncingAllRoles(true);
    setDiscordStatusMsg(null);
    try {
      const res = await fetch('/api/discord/roles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: community.id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDiscordStatusMsg({ type: 'error', text: data.error || 'Discord role sync failed.' });
        return;
      }
      setDiscordStatusMsg({
        type: 'success',
        text: isRtl
          ? `تمت مزامنة أدوار ${data.syncedCount} عضو على Discord (فشل: ${data.failedCount}).`
          : `Synchronized Discord roles for ${data.syncedCount} linked member(s) (${data.failedCount} failed, ${data.totalChecked} checked).`
      });
      await loadDiagnostics();
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Role sync error: ${err.message}` });
    } finally {
      setIsSyncingAllRoles(false);
    }
  };

  // Register Discord Slash Commands (17 global + optional guild sync)
  const handleRegisterDiscordCommands = async () => {
    setIsRegisteringDiscordCommands(true);
    setDiscordStatusMsg(null);
    try {
      const targetGuild = discordGuildInput.trim() || community.discordConfig?.serverId || undefined;
      const res = await fetch('/api/discord/register-commands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          communityId: community.id,
          guildId: targetGuild
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDiscordStatusMsg({
          type: 'error',
          text: data.error || 'Failed to register Discord slash commands.'
        });
        return;
      }
      setDiscordStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم تسجيل وتحديث ${data.registeredCount || 17} أوامر Slash لبوت Discord بنجاح!`
          : `Successfully registered & synced ${data.registeredCount || 17} Discord Slash Commands!`
      });
      await loadDiagnostics();
      onRefresh();
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Command registration failed: ${err.message}` });
    } finally {
      setIsRegisteringDiscordCommands(false);
    }
  };

  // Handle Discord Manual Guild Link
  const handleConnectDiscordGuild = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!discordGuildInput.trim()) return;
    setDiscordStatusMsg(null);
    try {
      const res = await fetch('/api/discord/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          communityId: community.id,
          serverId: discordGuildInput.trim(),
          serverName: discordGuildNameInput.trim() || undefined,
          channelId: discordChannelInput.trim() || undefined,
          channelName: discordChannelNameInput.trim() || undefined,
          requestsChannelId: requestsChannelInput.trim() || undefined,
          requestsChannelName: requestsChannelNameInput.trim() || undefined,
          tasksChannelId: tasksChannelInput.trim() || undefined,
          tasksChannelName: tasksChannelNameInput.trim() || undefined,
          announcementsChannelId: announcementsChannelInput.trim() || undefined,
          announcementsChannelName: announcementsChannelNameInput.trim() || undefined,
          forumRequestsChannelId: forumRequestsChannelInput.trim() || undefined,
          forumTasksChannelId: forumTasksChannelInput.trim() || undefined,
          autoThreadsForRequests,
          autoThreadsForTasks,
          autoRoleSync
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDiscordStatusMsg({ type: 'error', text: data.error || 'Failed to connect Discord server' });
        return;
      }
      setDiscordStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم ربط خادم Discord "${data.server?.name || discordGuildInput}" بالمجتمع بنجاح!`
          : `Linked Discord server "${data.server?.name || discordGuildInput}" to ${community.name}.`
      });
      await loadDiagnostics();
      onRefresh();
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Connection error: ${err.message}` });
    }
  };

  const handleConfirmPendingDiscordGuild = async (target: 'link' | 'create', targetCommId?: string) => {
    if (!pendingDiscordGuild) return;
    setIsConfirmingPendingDiscord(true);
    setDiscordStatusMsg(null);
    try {
      const res = await fetch('/api/discord/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          ...(target === 'create'
            ? { createNew: true, newCommunityName: pendingDiscordGuild.serverName }
            : { communityId: targetCommId || community.id }),
          serverId: pendingDiscordGuild.guildId,
          serverName: pendingDiscordGuild.serverName,
          channelId: pendingDiscordGuild.channelId,
          channelName: pendingDiscordGuild.channelName
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setDiscordStatusMsg({ type: 'error', text: data.error || 'Failed to finalize Discord server link.' });
        return;
      }
      setPendingDiscordGuild(null);
      setDiscordStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم التحقق وربط خادم Discord "${data.server?.name || pendingDiscordGuild.serverName}" بنجاح!`
          : `Verified and connected Discord server "${data.server?.name || pendingDiscordGuild.serverName}"!`
      });
      onRefresh();
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Connection error: ${err.message}` });
    } finally {
      setIsConfirmingPendingDiscord(false);
    }
  };

  const handleSendTelegramPickerToDm = async () => {
    setIsSendingTelegramPicker(true);
    setTelegramStatusMsg(null);
    try {
      const res = await fetch('/api/telegram/chat-picker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode: 'owner', action: 'send_to_dm', lang })
      });
      const data = await res.json();
      if (data.fallbackBotUrl) setTelegramPickerOwnerUrl(data.fallbackBotUrl);
      if (res.ok && data.success && data.dmSent) {
        setTelegramStatusMsg({
          type: 'success',
          text: isRtl
            ? 'تم إرسال زر اختيار المجموعة الرسمي إلى محادثتك الخاصة مع البوت في تيليغرام. افتح المحادثة واختر مجموعتك.'
            : 'Sent the official Telegram Group Picker button to your bot DM. Open Telegram and tap it to pick your group.'
        });
      } else {
        setTelegramStatusMsg({
          type: 'info',
          text:
            data.error ||
            (isRtl
              ? 'افتح البوت مباشرة عبر زر "فتح البوت لاختيار المجموعة" لإطلاق الاختيار الرسمي.'
              : 'Tap "Open Bot Picker" to launch the official Telegram group selector directly inside Telegram.')
        });
      }
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: err.message });
    } finally {
      setIsSendingTelegramPicker(false);
    }
  };

  const handleConfirmPendingTelegramGroup = async (target: 'link' | 'create', targetCommId?: string) => {
    if (!pendingTelegramGroup) return;
    setIsConfirmingPendingTelegram(true);
    setTelegramStatusMsg(null);
    try {
      const res = await fetch('/api/telegram/chat-picker', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(
          target === 'create'
            ? { createNew: true, name: pendingTelegramGroup.groupTitle }
            : { communityId: targetCommId || community.id }
        )
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTelegramStatusMsg({
          type: 'error',
          text: (isRtl ? data.errorAr || data.error : data.error) || 'Failed to finalize Telegram group link.'
        });
        return;
      }
      setPendingTelegramGroup(null);
      setTelegramStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم التحقق وربط مجموعة تيليغرام "${data.group?.title || pendingTelegramGroup.groupTitle}" بنجاح!`
          : `Verified and connected Telegram group "${data.group?.title || pendingTelegramGroup.groupTitle}"!`
      });
      onRefresh();
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: err.message });
    } finally {
      setIsConfirmingPendingTelegram(false);
    }
  };

  const handleCancelPendingTelegramGroup = async () => {
    try {
      await fetch('/api/telegram/chat-picker', { method: 'DELETE', credentials: 'include' });
      setPendingTelegramGroup(null);
    } catch {
      // ignore
    }
  };

  // Publish Interactive Menu to Discord
  const handlePublishDiscordMenu = async () => {
    setIsPublishingDiscordMenu(true);
    setDiscordStatusMsg(null);
    try {
      const res = await fetch('/api/discord/publish-menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: community.id })
      });
      const data = await res.json();
      if (data.success) {
        setDiscordStatusMsg({
          type: 'success',
          text: data.details || 'Published interactive action hub menu to your Discord channel!'
        });
        onRefresh();
      } else {
        setDiscordStatusMsg({
          type: 'error',
          text: data.error || 'Failed to publish interactive menu to Discord.'
        });
      }
    } catch (err: any) {
      setDiscordStatusMsg({ type: 'error', text: `Publish error: ${err.message}` });
    } finally {
      setIsPublishingDiscordMenu(false);
    }
  };

  // Handle Telegram Live Verification, Group Membership Check & Webhook Info
  const handleVerifyTelegram = async () => {
    setIsVerifyingTelegram(true);
    setTelegramStatusMsg(null);
    try {
      const [verifyRes, whRes] = await Promise.all([
        fetch('/api/integrations/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            platform: 'telegram',
            communityId: community.id,
            groupId: community.telegramConfig?.groupId || undefined
          })
        }),
        fetch('/api/telegram/register-webhook')
      ]);
      const data = await verifyRes.json();
      const whData = await whRes.json();
      const whUrl = whData?.webhookInfo?.url || data?.result?.webhookUrl || null;
      const whError = whData?.webhookInfo?.last_error_message || data?.result?.lastErrorMessage || null;
      const whPending =
        typeof whData?.webhookInfo?.pending_update_count === 'number'
          ? whData.webhookInfo.pending_update_count
          : typeof data?.result?.pendingUpdateCount === 'number'
          ? data.result.pendingUpdateCount
          : null;

      setTelegramWebhookUrl(whUrl);
      setTelegramWebhookError(whError);
      if (whPending !== null) setTelegramPendingUpdates(whPending);
      if (Array.isArray(data?.result?.missingAllowedUpdates)) {
        setTelegramMissingAllowedUpdates(data.result.missingAllowedUpdates);
      } else if (whData?.webhookInfo) {
        const allowed = Array.isArray(whData.webhookInfo.allowed_updates)
          ? whData.webhookInfo.allowed_updates.map(String)
          : [];
        setTelegramMissingAllowedUpdates(
          !whUrl
            ? []
            : Array.isArray(whData.webhookInfo.allowed_updates)
            ? ['my_chat_member', 'chat_member'].filter((u) => !allowed.includes(u))
            : ['chat_member']
        );
      }

      if (data.success && data.result) {
        setTelegramLiveCheck(data.result);
        if (data.result.readiness) setTelegramReadiness(data.result.readiness);
        setTelegramStatusMsg({
          type:
            whError || data.result.status === 'error'
              ? 'error'
              : data.result.status === 'connected'
              ? 'success'
              : 'info',
          text: data.result.details || 'Telegram verification completed.'
        });
        await loadDiagnostics();
        onRefresh();
      } else if (!data.success) {
        setTelegramStatusMsg({ type: 'error', text: data.error || 'Telegram verification failed.' });
      }
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: `Verification failed: ${err.message}` });
    } finally {
      setIsVerifyingTelegram(false);
    }
  };

  // Sync / Register Telegram Webhook & Bot Commands
  const handleSyncTelegramWebhook = async () => {
    setIsSyncingTelegramWebhook(true);
    setTelegramStatusMsg(null);
    try {
      const res = await fetch('/api/telegram/register-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: community.id })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTelegramStatusMsg({
          type: 'error',
          text: data.error || 'Failed to sync Telegram webhook.'
        });
        return;
      }
      setTelegramWebhookUrl(data.webhookUrl || null);
      setTelegramWebhookError(data.webhookInfo?.last_error_message || null);
      setTelegramMissingAllowedUpdates([]);
      if (typeof data.webhookInfo?.pending_update_count === 'number') {
        setTelegramPendingUpdates(data.webhookInfo.pending_update_count);
      }
      setTelegramStatusMsg({
        type: 'success',
        text: isRtl
          ? `تم مزامنة Webhook والأوامر لبوت تيلغرام بنجاح: ${data.webhookUrl}`
          : `Telegram Webhook & commands synced successfully: ${data.webhookUrl}`
      });
      await loadDiagnostics();
      onRefresh();
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: `Webhook sync failed: ${err.message}` });
    } finally {
      setIsSyncingTelegramWebhook(false);
    }
  };

  // Sync Telegram "/" Command Menu cleanly (or pull updates only when no webhook is active in dev)
  const handleSyncTelegramCommands = async (commandsOnly = true) => {
    setIsPollingTelegramUpdates(true);
    setTelegramStatusMsg(null);
    try {
      const res = await fetch('/api/telegram/poll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ syncCommands: true, commandsOnly, limit: 25 })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setTelegramStatusMsg({
          type: 'error',
          text: data.error || 'Failed to sync Telegram commands.'
        });
        return;
      }
      if (!commandsOnly) setTelegramPendingUpdates(0);
      setTelegramStatusMsg({
        type: 'success',
        text: data.message || (isRtl ? 'تمت مزامنة أوامر تيلغرام بنجاح!' : 'Telegram bot command menus synced!')
      });
      if (data.processedCount > 0) onRefresh();
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: `Command sync error: ${err.message}` });
    } finally {
      setIsPollingTelegramUpdates(false);
    }
  };

  // Save per-platform service toggles, broadcast settings, and Discord channel mapping
  const handleSaveBotSettings = async (platform: 'discord' | 'telegram') => {
    setIsSavingSettings(platform);
    if (platform === 'discord') setDiscordStatusMsg(null);
    else setTelegramStatusMsg(null);

    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'update_bot_settings',
          payload: {
            communityId: community.id,
            platform,
            ...(platform === 'discord'
              ? {
                  channelId: discordChannelInput.trim(),
                  channelName: discordChannelNameInput.trim(),
                  requestsChannelId: requestsChannelInput.trim(),
                  requestsChannelName: requestsChannelNameInput.trim(),
                  tasksChannelId: tasksChannelInput.trim(),
                  tasksChannelName: tasksChannelNameInput.trim(),
                  announcementsChannelId: announcementsChannelInput.trim(),
                  announcementsChannelName: announcementsChannelNameInput.trim(),
                  forumRequestsChannelId: forumRequestsChannelInput.trim(),
                  forumTasksChannelId: forumTasksChannelInput.trim(),
                  autoThreadsForRequests,
                  autoThreadsForTasks,
                  autoRoleSync,
                  roleMappings,
                  skillRoleMappings
                }
              : {
                  channelId: tgChannelIdInput.trim(),
                  requestsTopicId: tgReqTopicInput.trim() ? Number(tgReqTopicInput.trim()) : null,
                  tasksTopicId: tgTasksTopicInput.trim() ? Number(tgTasksTopicInput.trim()) : null,
                  announcementsTopicId: tgAnnTopicInput.trim() ? Number(tgAnnTopicInput.trim()) : null,
                  pollsTopicId: tgPollsTopicInput.trim() ? Number(tgPollsTopicInput.trim()) : null
                }),
            serviceSettings: platform === 'discord' ? discordServiceSettings : telegramServiceSettings
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        const errMsg = data.error || `Failed to save ${platform} settings`;
        if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: errMsg });
        else setTelegramStatusMsg({ type: 'error', text: errMsg });
        return;
      }
      if (data.result?.readiness) {
        if (platform === 'discord') setDiscordReadiness(data.result.readiness);
        else setTelegramReadiness(data.result.readiness);
      }
      const okMsg = isRtl ? 'تم حفظ إعدادات البوت في قاعدة البيانات.' : `Saved ${platform} bot settings & channel mapping.`;
      if (platform === 'discord') setDiscordStatusMsg({ type: 'success', text: okMsg });
      else setTelegramStatusMsg({ type: 'success', text: okMsg });
      onRefresh();
    } catch (err: any) {
      const errMsg = err?.message || `Error saving ${platform} settings`;
      if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: errMsg });
      else setTelegramStatusMsg({ type: 'error', text: errMsg });
    } finally {
      setIsSavingSettings(null);
    }
  };

  // Explicit owner-approved test message delivery (records real E2E status)
  const handleSendTestMessage = async (platform: 'discord' | 'telegram') => {
    setIsSendingTestMessage(platform);
    if (platform === 'discord') setDiscordStatusMsg(null);
    else setTelegramStatusMsg(null);

    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'send_bot_test_message',
          payload: { communityId: community.id, platform }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        const msg = data.error || `Test delivery failed for ${platform}.`;
        if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: msg });
        else setTelegramStatusMsg({ type: 'error', text: msg });
        await loadDiagnostics();
        return;
      }
      if (data.result?.readiness) {
        if (platform === 'discord') setDiscordReadiness(data.result.readiness);
        else setTelegramReadiness(data.result.readiness);
      }
      const successMsg = data.result?.testResult?.message || `Test message delivered to ${platform}!`;
      if (platform === 'discord') setDiscordStatusMsg({ type: 'success', text: successMsg });
      else setTelegramStatusMsg({ type: 'success', text: successMsg });
      await loadDiagnostics();
      onRefresh();
    } catch (err: any) {
      const msg = err?.message || `Failed sending test message to ${platform}`;
      if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: msg });
      else setTelegramStatusMsg({ type: 'error', text: msg });
    } finally {
      setIsSendingTestMessage(null);
    }
  };

  // Generate Telegram Group Challenge
  const handleGenerateTelegramChallenge = async () => {
    setIsGeneratingChallenge(true);
    setTelegramStatusMsg(null);
    try {
      const res = await fetch('/api/telegram/challenge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: community.id })
      });
      const data = await res.json();
      if (data.success && data.challenge) {
        setTelegramChallenge(data.challenge);
      } else {
        setTelegramStatusMsg({ type: 'error', text: data.error || 'Failed to generate connection challenge' });
      }
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: `Network error: ${err.message}` });
    } finally {
      setIsGeneratingChallenge(false);
    }
  };

  // Publish Interactive Menu to Telegram
  const handlePublishTelegramMenu = async () => {
    setIsPublishingTelegramMenu(true);
    setTelegramStatusMsg(null);
    try {
      const res = await fetch('/api/telegram/publish-menu', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ communityId: community.id, pinMessage: pinTelegramMenu })
      });
      const data = await res.json();
      if (data.success) {
        setTelegramStatusMsg({
          type: 'success',
          text: data.details || 'Interactive hub menu published to your Telegram group!'
        });
        onRefresh();
      } else {
        setTelegramStatusMsg({
          type: 'error',
          text: data.error || 'Failed to publish interactive menu to Telegram.'
        });
      }
    } catch (err: any) {
      setTelegramStatusMsg({ type: 'error', text: `Publish error: ${err.message}` });
    } finally {
      setIsPublishingTelegramMenu(false);
    }
  };

  // Handle Disconnect via inline confirmation
  const handleDisconnect = async (platform: 'discord' | 'telegram') => {
    setIsDisconnecting(true);
    try {
      const res = await fetch('/api/data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          action: 'disconnect_platform',
          payload: {
            communityId: community.id,
            platform,
            actorId: currentUser.id
          }
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        const msg = data.error || `Failed to disconnect ${platform}`;
        if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: msg });
        else setTelegramStatusMsg({ type: 'error', text: msg });
        return;
      }
      setConfirmDisconnect(null);
      if (platform === 'discord') {
        setDiscordStatusMsg({ type: 'info', text: 'Discord server disconnected.' });
      } else {
        setTelegramStatusMsg({ type: 'info', text: 'Telegram group disconnected.' });
      }
      onRefresh();
    } catch (err: any) {
      const msg = err?.message || `Failed to disconnect ${platform}`;
      if (platform === 'discord') setDiscordStatusMsg({ type: 'error', text: msg });
      else setTelegramStatusMsg({ type: 'error', text: msg });
    } finally {
      setIsDisconnecting(false);
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2500);
      }
    } catch (err) {
      console.warn('[CommunityConnectionCenter] clipboard copy failed:', err);
    }
  };

  const isDiscordConnected = community.discordConfig?.connected && community.discordConfig?.status !== 'disconnected';
  const isTelegramConnected = community.telegramConfig?.connected && community.telegramConfig?.status !== 'disconnected';

  const isChecklistReady = (c: BotReadinessChecklist | null) =>
    Boolean(c && c.credentialsValid && c.botInGroup && c.permissionsValid && c.webhookActive && c.mappingValid);

  const renderReadinessChecklist = (platform: 'discord' | 'telegram', checklist: BotReadinessChecklist | null) => {
    const items = [
      {
        key: 'creds',
        ok: Boolean(checklist?.credentialsValid),
        label:
          platform === 'discord'
            ? isRtl ? 'رمز البوت ومفتاح Ed25519 العام' : 'Bot Token & Ed25519 Public Key'
            : isRtl ? 'رمز البوت وسر Webhook' : 'Bot Token & Webhook Secret'
      },
      {
        key: 'presence',
        ok: Boolean(checklist?.botInGroup),
        label:
          platform === 'discord'
            ? isRtl ? 'البوت موجود داخل خادم ديسكورد' : 'Bot Present in Discord Server'
            : isRtl ? 'البوت موجود داخل مجموعة تيلغرام' : 'Bot Present in Telegram Group'
      },
      {
        key: 'perms',
        ok: Boolean(checklist?.permissionsValid),
        label:
          platform === 'discord'
            ? isRtl ? 'صلاحيات القنوات وأوامر Slash المطلوبة' : 'Required Channel & Slash Permissions'
            : isRtl ? 'صلاحية الإشراف وتثبيت الرسائل' : 'Group Admin & Pin Permissions'
      },
      {
        key: 'webhook',
        ok: Boolean(checklist?.webhookActive),
        label:
          platform === 'discord'
            ? isRtl
              ? `تم تسجيل أوامر Slash (${community.discordConfig?.slashCommandsRegistered || 17})`
              : `Slash Commands Registered (${community.discordConfig?.slashCommandsRegistered || 17})`
            : isRtl ? 'تمت مزامنة Webhook والأوامر عبر HTTPS' : 'HTTPS Webhook & Commands Synced'
      },
      {
        key: 'mapping',
        ok: Boolean(checklist?.mappingValid),
        label:
          platform === 'discord'
            ? isRtl ? 'تم ربط الخادم والقناة النصية' : 'Guild + Text Channel Mapped'
            : isRtl ? 'تم ربط معرّف المجموعة بالمجتمع' : 'Group Chat ID Linked to Community'
      },
      {
        key: 'e2e',
        ok: Boolean(checklist?.e2eTested),
        label: checklist?.lastE2eTestedAt
          ? isRtl
            ? `تم تسليم اختبار حي (${new Date(checklist.lastE2eTestedAt).toLocaleDateString()})`
            : `Live Test Delivered (${new Date(checklist.lastE2eTestedAt).toLocaleDateString()})`
          : isRtl ? 'إرسال رسالة اختبار حية من المالك' : 'Owner End-to-End Test Message Sent'
      }
    ];
    const passCount = items.filter((i) => i.ok).length;
    const missingPerms =
      platform === 'discord'
        ? discordLiveCheck?.missingPermissions || community.discordConfig?.missingPermissions || []
        : telegramLiveCheck?.missingPermissions || community.telegramConfig?.missingPermissions || [];

    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className={`h-4 w-4 ${passCount >= 5 ? 'text-emerald-400' : 'text-amber-400'}`} />
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
              {isRtl ? 'قائمة الجاهزية الفعلية للبوت (6 خطوات)' : 'Real 6-Step Bot Readiness Verification'}
            </h4>
            <span
              className={`rounded px-2 py-0.5 text-[10px] font-mono font-bold ${
                passCount === 6
                  ? 'bg-emerald-500/20 text-emerald-300'
                  : passCount >= 4
                  ? 'bg-sky-500/20 text-sky-300'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {passCount}/6 PASS
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleSendTestMessage(platform)}
            disabled={isSendingTestMessage === platform}
            className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold text-white transition-colors whitespace-nowrap disabled:opacity-50 ${
              platform === 'discord' ? 'bg-[#5865F2] hover:bg-[#4956e0]' : 'bg-sky-600 hover:bg-sky-500'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>
              {isSendingTestMessage === platform
                ? isRtl ? 'جاري الإرسال...' : 'Sending Test...'
                : isRtl ? 'إرسال رسالة اختبار حية' : 'Send Test Message'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {items.map((it) => (
            <div
              key={it.key}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
                it.ok
                  ? 'border-emerald-500/30 bg-emerald-950/25 text-emerald-200'
                  : 'border-slate-800 bg-slate-950/60 text-slate-400'
              }`}
            >
              {it.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
              ) : (
                <XCircle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
              )}
              <span className="truncate">{it.label}</span>
            </div>
          ))}
        </div>

        {missingPerms.length > 0 && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-xs text-amber-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span>
              {isRtl ? 'الصلاحيات الناقصة المطلوبة للبوت:' : 'Missing required bot permissions:'}{' '}
              <strong className="font-mono">{missingPerms.join(', ')}</strong>
            </span>
          </div>
        )}
      </div>
    );
  };

  const renderServiceControlsAndLogs = (platform: 'discord' | 'telegram') => {
    const svc = platform === 'discord' ? discordServiceSettings : telegramServiceSettings;
    const setSvc = platform === 'discord' ? setDiscordServiceSettings : setTelegramServiceSettings;
    const platformLogs = botLogs.filter((l) => l.platform === platform).slice(0, 12);
    const reviewerRoleChoices: UserRole[] = ['moderator', 'reviewer', 'admin', 'task_manager'];

    const toggleSvc = (key: keyof BotServiceSettings) => {
      setSvc((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
    };

    const toggleReviewerRole = (roleName: UserRole) => {
      setSvc((prev) => {
        const current = prev.allowedReviewerRoles || ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer'];
        const has = current.includes(roleName);
        const next = has ? current.filter((r) => r !== roleName) : [...current, roleName];
        return { ...prev, allowedReviewerRoles: next };
      });
    };

    return (
      <div className="space-y-6">
        {/* Service Toggles & Role Permissions */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Sliders className="h-4 w-4 text-indigo-400" />
                <span>{isRtl ? 'إعدادات الخدمات والإشعارات التلقائية والصلاحيات' : 'Bot Feature Toggles, Broadcasts & Reviewer Roles'}</span>
              </h4>
              <p className="text-xs text-slate-400 mt-0.5">
                {isRtl
                  ? 'تحكم في الأوامر المفعّلة والإشعارات التلقائية عند إنشاء طلبات أو مهام أو مساهمات.'
                  : 'Control which bot workflows run in this chat and which community events auto-broadcast from the Web Hub.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleSaveBotSettings(platform)}
              disabled={isSavingSettings === platform}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {isSavingSettings === platform
                ? isRtl ? 'جاري الحفظ...' : 'Saving...'
                : isRtl ? 'حفظ إعدادات البوت' : 'Save Bot Settings'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {[
              { key: 'enableHelpRequests' as const, label: isRtl ? 'طلبات المساعدة (/help_request والعروض)' : 'Help Requests (/help_request & Offers)' },
              { key: 'enableTasks' as const, label: isRtl ? 'مهام QuestLoop (/tasks والاستلام والتطوع)' : 'QuestLoop Tasks (/tasks, Claim & Volunteer)' },
              { key: 'enableContributions' as const, label: isRtl ? 'المساهمات ومراجعة الأقران (/contribution)' : 'Contributions & Peer Review (/contribution)' },
              { key: 'enableEvents' as const, label: isRtl ? 'الفعاليات وتأكيد الحضور (/events)' : 'Events & RSVP (/events)' },
              { key: 'autoBroadcastRequests' as const, label: isRtl ? 'بث الطلبات الجديدة تلقائياً' : 'Auto-Broadcast New Requests' },
              { key: 'autoBroadcastTasks' as const, label: isRtl ? 'بث المهام الجديدة تلقائياً' : 'Auto-Broadcast New Tasks' },
              { key: 'autoBroadcastContributions' as const, label: isRtl ? 'بث المساهمات الجديدة تلقائياً' : 'Auto-Broadcast New Contributions' }
            ].map((opt) => (
              <label
                key={opt.key}
                className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 cursor-pointer text-slate-300 hover:border-slate-700"
              >
                <input
                  type="checkbox"
                  checked={svc[opt.key] !== false}
                  onChange={() => toggleSvc(opt.key)}
                  className="rounded border-slate-700 bg-slate-900 text-indigo-500 focus:ring-0"
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-800/80 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-slate-400 font-semibold">
              {isRtl ? 'المراجعون المسموح لهم عبر البوت (المالكون مشمولون دائماً):' : 'Allowed Bot Reviewers (Owners always included):'}
            </span>
            {reviewerRoleChoices.map((r) => {
              const checked = (svc.allowedReviewerRoles || []).includes(r);
              return (
                <label
                  key={r}
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 cursor-pointer font-mono text-[11px] ${
                    checked
                      ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleReviewerRole(r)}
                    className="sr-only"
                  />
                  <span>{r}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Recent Bot Interaction Logs */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/30 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
              <Activity className="h-4 w-4 text-emerald-400" />
              <span>{isRtl ? 'سجل تفاعلات البوت والأخطاء الحديثة' : `Recent ${platform === 'discord' ? 'Discord' : 'Telegram'} Interaction Logs`}</span>
            </h4>
            <button
              type="button"
              onClick={loadDiagnostics}
              disabled={isLoadingDiagnostics}
              className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${isLoadingDiagnostics ? 'animate-spin' : ''}`} />
              <span>{isRtl ? 'تحديث السجل' : 'Refresh Logs'}</span>
            </button>
          </div>

          {platformLogs.length === 0 ? (
            <p className="text-xs text-slate-500">
              {isRtl
                ? 'لا توجد سجلات تفاعل مسجلة لهذا المجتمع بعد. ستظهر هنا أوامر Slash والنقرات ورسائل الاختبار.'
                : 'No interaction logs recorded yet for this community. Slash commands, button clicks, and test messages appear here.'}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-56 overflow-y-auto pe-1">
              {platformLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 rounded-lg border border-slate-800/80 bg-slate-950/70 px-3 py-2 text-[11px]"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono font-bold uppercase ${
                        log.status === 'ok'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : log.status === 'rejected'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-rose-500/20 text-rose-300'
                      }`}
                    >
                      {log.status}
                    </span>
                    <span className="font-mono text-slate-300">{log.interactionType}</span>
                    <span className="font-mono font-semibold text-white truncate">{log.actionName}</span>
                    {log.errorMessage && <span className="text-rose-300 truncate">— {log.errorMessage}</span>}
                  </div>
                  <span className="font-mono text-slate-500 shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-r from-indigo-950/40 via-slate-900/60 to-sky-950/30 p-6 backdrop-blur-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-indigo-500/40 bg-indigo-500/20 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isRtl ? 'مركز ربط البوتات للمالك' : 'Owner Bot & Platform Hubs'}</span>
              </span>
              <span className="text-xs font-mono text-slate-400">· {community.name}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
              {isRtl ? 'إدارة منفصلة ومنظمة لبوت ديسكورد وبوت تيلغرام' : 'Dedicated Discord Server & Telegram Group Hubs'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
              {isRtl
                ? 'كل منصة لها مساحتها المستقلة بالكامل: ربط الخادم أو المجموعة، فحص صحة البوت، تسجيل الأوامر والـ Webhook، ونشر القائمة التفاعلية.'
                : 'Each platform has its own clean, non-overlapping control hub: connect your server or group, verify live bot health, sync commands/webhooks, and publish interactive menus.'}
            </p>
          </div>

          {/* Passive Platform Status Indicators (No Duplicate Switcher Buttons) */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
            {(isDiscordConnected || (!isTelegramConnected && Boolean(currentUser.identities?.discordId))) && (
              <div
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-start ${
                  activeHub === 'discord'
                    ? 'border-[#5865F2]/50 bg-[#5865F2]/10'
                    : 'border-slate-800 bg-slate-900/70'
                }`}
              >
                <Bot className="h-4 w-4 text-[#9aa8ff] shrink-0" />
                <div>
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">Discord Server</span>
                  <span className="text-xs font-bold text-white block max-w-[140px] truncate">
                    {isDiscordConnected ? community.discordConfig.serverName || 'Connected' : isRtl ? 'غير مربوط' : 'Not Connected'}
                  </span>
                </div>
              </div>
            )}

            {(isTelegramConnected || (!isDiscordConnected && Boolean(currentUser.identities?.telegramId))) && (
              <div
                className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-start ${
                  activeHub === 'telegram'
                    ? 'border-[#229ED9]/50 bg-[#229ED9]/10'
                    : 'border-slate-800 bg-slate-900/70'
                }`}
              >
                <Send className="h-4 w-4 text-[#5dc5f7] shrink-0" />
                <div>
                  <span className="text-[10px] font-mono uppercase text-slate-400 block">Telegram Group</span>
                  <span className="text-xs font-bold text-white block max-w-[140px] truncate">
                    {isTelegramConnected ? community.telegramConfig.groupTitle || 'Connected' : isRtl ? 'غير مربوط' : 'Not Connected'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Single Clean Hub Switcher (Respects Single-Platform vs Dual-Platform Communities) */}
      {isDiscordConnected && !isTelegramConnected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-2">
          <button
            type="button"
            onClick={() => setActiveHub('discord')}
            className={`flex items-center gap-2 rounded-lg py-2 px-4 text-xs sm:text-sm font-bold transition-all ${
              activeHub === 'discord'
                ? 'bg-[#5865F2]/25 text-[#a5b2ff] border border-[#5865F2]/50'
                : 'text-slate-300 hover:bg-slate-900'
            }`}
          >
            <Bot className="h-4 w-4 shrink-0" />
            <span>{isRtl ? 'مركز ديسكورد الأساسي' : 'Discord Server Hub'}</span>
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300">ON</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveHub(activeHub === 'telegram' ? 'discord' : 'telegram')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              activeHub === 'telegram'
                ? 'border border-[#229ED9]/50 bg-[#229ED9]/15 text-[#6ecdf9]'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            <Send className="h-3.5 w-3.5 text-[#5dc5f7]" />
            <span>
              {activeHub === 'telegram'
                ? isRtl
                  ? 'العودة لمركز ديسكورد'
                  : 'Back to Discord Hub'
                : isRtl
                  ? '+ ربط تيلغرام أيضاً (اختياري)'
                  : '+ Connect Telegram (Optional)'}
            </span>
          </button>
        </div>
      ) : isTelegramConnected && !isDiscordConnected ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-2">
          <button
            type="button"
            onClick={() => setActiveHub('telegram')}
            className={`flex items-center gap-2 rounded-lg py-2 px-4 text-xs sm:text-sm font-bold transition-all ${
              activeHub === 'telegram'
                ? 'bg-[#229ED9]/25 text-[#6ecdf9] border border-[#229ED9]/50'
                : 'text-slate-300 hover:bg-slate-900'
            }`}
          >
            <Send className="h-4 w-4 shrink-0" />
            <span>{isRtl ? 'مركز تيلغرام الأساسي' : 'Telegram Group Hub'}</span>
            <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-mono text-sky-300">ON</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveHub(activeHub === 'discord' ? 'telegram' : 'discord')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
              activeHub === 'discord'
                ? 'border border-[#5865F2]/50 bg-[#5865F2]/15 text-[#a5b2ff]'
                : 'border border-slate-800 bg-slate-900 text-slate-300 hover:text-white'
            }`}
          >
            <Bot className="h-3.5 w-3.5 text-[#9aa8ff]" />
            <span>
              {activeHub === 'discord'
                ? isRtl
                  ? 'العودة لمركز تيلغرام'
                  : 'Back to Telegram Hub'
                : isRtl
                  ? '+ ربط ديسكورد أيضاً (اختياري)'
                  : '+ Connect Discord (Optional)'}
            </span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 p-1.5 rounded-xl bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => setActiveHub('discord')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-4 text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
              activeHub === 'discord'
                ? 'bg-[#5865F2]/25 text-[#a5b2ff] border border-[#5865F2]/50 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-900/60'
            }`}
          >
            <Bot className="h-4 w-4 shrink-0" />
            <span>{isRtl ? 'مركز ديسكورد (خادم & بوت)' : 'Discord Server Hub'}</span>
            {isDiscordConnected && (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-mono text-emerald-300">
                ON
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveHub('telegram')}
            className={`flex items-center justify-center gap-2 rounded-lg py-2.5 px-4 text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
              activeHub === 'telegram'
                ? 'bg-[#229ED9]/25 text-[#6ecdf9] border border-[#229ED9]/50 shadow-sm'
                : 'text-slate-400 hover:text-white hover:bg-slate-900/60'
            }`}
          >
            <Send className="h-4 w-4 shrink-0" />
            <span>{isRtl ? 'مركز تيلغرام (مجموعة & بوت)' : 'Telegram Group Hub'}</span>
            {isTelegramConnected && (
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-mono text-sky-300">
                ON
              </span>
            )}
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* HUB 1: DISCORD SERVER & BOT (100% SELF-CONTAINED)                         */}
      {/* ========================================================================= */}
      {activeHub === 'discord' && (
        <div className="space-y-6">
          {/* Multi-Discord Server Switcher */}
          {discordTargetChoices.length > 1 && (
            <div className="rounded-xl border border-[#5865F2]/30 bg-[#5865F2]/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#c1c9ff]">
                  <Layers className="h-4 w-4 shrink-0" />
                  <span>
                    {isRtl
                      ? `خوادم Discord المملوكة لك (${discordTargetChoices.length}) — اختر خادماً لإدارته وتسعيره`
                      : `Your Discord Servers (${discordTargetChoices.length}) — Switch Active Server & Plan`}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {discordTargetChoices.map((srv) => {
                  const isActive =
                    activeScopeKey === srv.scopeKey ||
                    (!activeScopeKey && srv.communityId === community.id && srv.externalId === community.discordConfig?.serverId);
                  return (
                    <button
                      key={srv.scopeKey}
                      type="button"
                      disabled={isSwitchingTarget === srv.scopeKey}
                      onClick={() => handleSelectPlatformTarget(srv)}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'border-[#5865F2] bg-[#5865F2]/30 text-white'
                          : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span>{srv.label}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                          srv.tier === 'pro' ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {srv.tier === 'pro' ? 'PRO' : 'FREE'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Status Diagnostic Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-1">
              <span className="text-[11px] font-mono text-slate-500 uppercase block">Discord Bot Identity</span>
              <span className="text-sm font-bold text-white block">
                {discordLiveCheck?.botName || '@Community Outcome'}
              </span>
              <span className={`text-[11px] font-mono block ${discordReadiness?.credentialsValid ? 'text-emerald-400' : 'text-amber-400'}`}>
                {discordReadiness?.credentialsValid
                  ? 'Credentials & Ed25519 Key Valid'
                  : discordLiveCheck?.status === 'error'
                  ? 'Credentials / Public Key Error'
                  : 'Ed25519 Verification Pending Check'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-slate-500 uppercase">Connected Discord Server</span>
                {isDiscordPaused && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                    PAUSED (FREE CAP)
                  </span>
                )}
              </div>
              <span className="text-sm font-bold text-white font-mono block truncate">
                {community.discordConfig?.serverName || 'No Server Linked'}
              </span>
              <span className="text-[11px] text-slate-400 font-mono block">
                Guild ID: {community.discordConfig?.serverId || 'None'} · {discordReadiness?.botInGroup ? 'Bot In Server' : 'Presence Unverified'}
              </span>
              {isDiscordConnected && movableTargets.length > 0 && community.discordConfig?.serverId && (
                <div className="pt-2 flex items-center gap-1.5">
                  <select
                    value={moveTargetCommId || movableTargets[0]?.id || ''}
                    onChange={(e) => setMoveTargetCommId(e.target.value)}
                    className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-slate-200"
                  >
                    {movableTargets.map((c) => (
                      <option key={c.id} value={c.id}>
                        Move to: {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isMovingConnection === 'discord'}
                    onClick={() => handleMoveConnection('discord', community.discordConfig?.serverId)}
                    className="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[10px] font-semibold text-indigo-300 hover:text-white disabled:opacity-50"
                  >
                    {isMovingConnection === 'discord' ? 'Moving...' : 'Move'}
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-1">
              <span className="text-[11px] font-mono text-slate-500 uppercase block">Readiness & Target Channel</span>
              <span
                className={`text-sm font-bold font-mono block ${
                  isChecklistReady(discordReadiness)
                    ? 'text-emerald-400'
                    : isDiscordConnected
                    ? 'text-sky-400'
                    : 'text-amber-400'
                }`}
              >
                {isChecklistReady(discordReadiness)
                  ? 'ready_and_verified'
                  : community.discordConfig?.status || 'not_connected'}
              </span>
              <span className="text-[11px] text-slate-400 font-mono block truncate">
                Channel: {community.discordConfig?.channelName ? `#${community.discordConfig.channelName}` : community.discordConfig?.channelId || 'Select Channel'}
              </span>
            </div>
          </div>

          {renderReadinessChecklist('discord', discordReadiness)}

          {discordStatusMsg && (
            <div
              className={`p-4 rounded-xl border text-xs leading-relaxed flex items-center justify-between gap-3 ${
                discordStatusMsg.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : discordStatusMsg.type === 'error'
                  ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                  : 'bg-indigo-950/40 border-indigo-500/40 text-indigo-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {discordStatusMsg.type === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                {discordStatusMsg.type === 'error' && <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />}
                <span>{discordStatusMsg.text}</span>
              </div>
              <button type="button" onClick={() => setDiscordStatusMsg(null)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
          )}

          {/* Discord Installation, Verification & Slash Commands Sync */}
          <div className="rounded-2xl border border-[#5865F2]/30 bg-slate-900/40 p-6 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Bot className="h-5 w-5 text-[#9aa8ff]" />
                  <span>{isRtl ? 'تثبيت وتفعيل بوت ديسكورد في خادمك' : 'Discord Bot Installation & Live Sync'}</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {isRtl
                    ? 'أضف البوت إلى خادمك، ثم سجّل أوامر Slash الـ 17 وتحقق من وجود البوت وصلاحياته وقنواته.'
                    : 'Invite the bot into your server, sync the 17 slash commands, and verify live guild membership & permissions.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={discordInstallUrl || `/api/discord/connect?communityId=${community.id}&redirect=true`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-lg bg-[#5865F2] px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-[#4956e0] transition-all whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'إضافة البوت للخادم' : 'Install Bot into Server'}</span>
                </a>

                <button
                  type="button"
                  onClick={handleRegisterDiscordCommands}
                  disabled={isRegisteringDiscordCommands}
                  className="flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-500/25 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Wrench className={`h-3.5 w-3.5 ${isRegisteringDiscordCommands ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'تحديث أوامر Slash (17)' : 'Sync 17 Slash Commands'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleVerifyDiscord}
                  disabled={isVerifyingDiscord}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isVerifyingDiscord ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'فحص البوت والصلاحيات' : 'Verify Bot & Permissions'}</span>
                </button>

                {isDiscordConnected && (
                  <>
                    {community.discordConfig?.serverId && (
                      <a
                        href={`https://discord.com/channels/${community.discordConfig.serverId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-300 hover:text-white whitespace-nowrap"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'فتح الخادم' : 'Open Server'}</span>
                      </a>
                    )}
                    {confirmDisconnect === 'discord' ? (
                      <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-xs">
                        <span className="text-rose-200 font-medium">{isRtl ? 'تأكيد الفصل؟' : 'Disconnect?'}</span>
                        <button
                          type="button"
                          onClick={() => handleDisconnect('discord')}
                          disabled={isDisconnecting}
                          className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          {isDisconnecting ? '...' : isRtl ? 'تأكيد' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDisconnect(null)}
                          className="rounded bg-slate-800 px-2 py-0.5 text-slate-300 hover:text-white"
                        >
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDisconnect('discord')}
                        className="flex items-center gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-900/50 hover:text-rose-200 transition-colors whitespace-nowrap"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'فصل الخادم' : 'Disconnect'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Server Verification & Channel Selector Form */}
            <form onSubmit={handleConnectDiscordGuild} className="border-t border-slate-800 pt-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                  {isRtl ? 'اختيار خادم Discord وتخصيص قنوات الطلبات والمهام والإعلانات' : 'Select Discord Server & Designate Workflow Channels'}
                </h4>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/discord/connect?mode=user&redirect=true&intent=owner&returnTo=${encodeURIComponent(`/?tab=owner&section=connect`)}`}
                    className="flex items-center gap-1.5 rounded-md border border-[#5865F2]/40 bg-[#5865F2]/15 px-2.5 py-1 text-[11px] font-semibold text-[#b4beff] hover:bg-[#5865F2]/25"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>{isRtl ? 'ربط Discord لجلب خوادمك' : 'Connect Discord to List Your Servers'}</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleFetchDiscordChannels}
                    disabled={isLoadingChannels || (!discordGuildInput.trim() && !community.discordConfig?.serverId)}
                    className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${isLoadingChannels ? 'animate-spin' : ''}`} />
                    <span>{isRtl ? 'جلب قنوات الخادم' : 'Load Text Channels'}</span>
                  </button>
                </div>
              </div>

              {pendingDiscordGuild && (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/25 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-emerald-200 flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>
                        {isRtl
                          ? `تم التحقق من تثبيت البوت في "${pendingDiscordGuild.serverName}" (${pendingDiscordGuild.guildId})`
                          : `Bot Verified in "${pendingDiscordGuild.serverName}" (${pendingDiscordGuild.guildId})`}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-300">
                    {isRtl
                      ? 'اختر الآن: ربط هذا الخادم بمجتمع موجود أو إنشاء مجتمع جديد له.'
                      : 'Choose whether to link this Discord server to an existing community or create a new community:'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isConfirmingPendingDiscord}
                      onClick={() => handleConfirmPendingDiscordGuild('link', community.id)}
                      className="rounded-lg bg-[#5865F2] hover:bg-[#4752c4] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      {isRtl ? `ربط بـ ${community.name}` : `Link to ${community.name}`}
                    </button>
                    <button
                      type="button"
                      disabled={isConfirmingPendingDiscord}
                      onClick={() => handleConfirmPendingDiscordGuild('create')}
                      className="rounded-lg border border-emerald-500/40 bg-emerald-500/20 hover:bg-emerald-500/30 px-3 py-1.5 text-xs font-semibold text-emerald-100 disabled:opacity-50"
                    >
                      {isRtl ? 'إنشاء مجتمع جديد لهذا الخادم' : 'Create New Community'}
                    </button>
                  </div>
                </div>
              )}

              {manageableGuilds.length > 0 && (
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono font-bold text-indigo-300 uppercase">
                      {isRtl ? `خوادم Discord التي تملك صلاحية إدارتها (${manageableGuilds.length})` : `Your Manageable Discord Servers (${manageableGuilds.length})`}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {isRtl ? 'اختر خادماً لتثبيت البوت وربطه دون إدخال Guild ID يدوياً' : 'Select a server to install bot & link without typing Guild ID'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {manageableGuilds.map((g) => {
                      const selected = discordGuildInput.trim() === g.id;
                      return (
                        <div
                          key={g.id}
                          className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 transition-colors ${
                            selected
                              ? 'border-[#5865F2] bg-[#5865F2]/20'
                              : 'border-slate-700 bg-slate-900/70'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {g.name} {g.isOwner ? '★' : ''}
                            </div>
                            <div className="text-[10px] font-mono text-slate-400 flex flex-wrap items-center gap-1.5">
                              <span>{g.botPresent ? (isRtl ? 'البوت مثبت' : 'Bot installed') : (isRtl ? 'البوت غير مثبت' : 'Bot not installed')}</span>
                              {g.linkedCommunityName && (
                                <span className="text-emerald-300">· {g.linkedCommunityName}</span>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              setDiscordGuildInput(g.id);
                              setDiscordGuildNameInput(g.name);
                              try {
                                const r = await fetch(`/api/discord/connect?communityId=${community.id}&guildId=${encodeURIComponent(g.id)}`);
                                const d = await r.json();
                                if (d?.success && d.installUrl) {
                                  setDiscordInstallUrl(d.installUrl);
                                  if (!g.botPresent) {
                                    setDiscordStatusMsg({
                                      type: 'info',
                                      text: isRtl
                                        ? `تم اختيار "${g.name}". اضغط "تثبيت البوت في Discord" لإكمال إضافة البوت ثم الربط.`
                                        : `Selected "${g.name}". Click "Install Bot on Discord" to authorize the bot before linking.`
                                    });
                                  }
                                }
                              } catch {
                                // ignore
                              }
                            }}
                            className="shrink-0 rounded-md border border-[#5865F2]/40 bg-[#5865F2]/20 hover:bg-[#5865F2]/35 px-2.5 py-1 text-[11px] font-semibold text-indigo-100"
                          >
                            {selected ? (isRtl ? 'محدد ✓' : 'Selected ✓') : (isRtl ? 'اختيار' : 'Select')}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="rounded-lg border border-slate-800/80 bg-slate-950/50 px-3 py-2 text-[11px] text-slate-400">
                {isRtl
                  ? 'المسار الأساسي: اضغط "ربط Discord لجلب خوادمك" بالأعلى لاختيار الخادم تلقائياً. الحقول أدناه كبديل يدوي متقدم فقط.'
                  : 'Primary path: click "Connect Discord to List Your Servers" above to pick a server via OAuth2. Manual Guild ID entry below is fallback only.'}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isRtl ? 'معرّف خادم ديسكورد (Guild ID) *' : 'Discord Server ID (Guild ID) *'}
                  </label>
                  <input
                    type="text"
                    value={discordGuildInput}
                    onChange={(e) => setDiscordGuildInput(e.target.value)}
                    placeholder="e.g. 11983029102938129"
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                    required
                  />
                </div>

                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isRtl ? 'اسم العرض للخادم (اختياري)' : 'Server Display Name (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={discordGuildNameInput}
                    onChange={(e) => setDiscordGuildNameInput(e.target.value)}
                    placeholder={isRtl ? 'مثال: خادم المجتمع' : 'e.g. Acme Community Discord'}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isRtl ? 'القناة الافتراضية للمركز' : 'Default Hub / Fallback Channel'}
                  </label>
                  {discordChannels.length > 0 ? (
                    <select
                      value={discordChannelInput}
                      onChange={(e) => {
                        const selected = discordChannels.find((c) => c.id === e.target.value);
                        setDiscordChannelInput(e.target.value);
                        setDiscordChannelNameInput(selected?.name || '');
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">{isRtl ? '-- اختر القناة الافتراضية --' : '-- Select Default Channel --'}</option>
                      {discordChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          #{ch.name} ({ch.id})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={discordChannelInput}
                      onChange={(e) => setDiscordChannelInput(e.target.value)}
                      placeholder={isRtl ? 'معرّف القناة (أو اضغط جلب قنوات الخادم)' : 'Channel ID (or click Load Text Channels)'}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>
              </div>

              {/* Dedicated Channels for Requests, Tasks & Announcements */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isRtl ? 'قناة الطلبات (Requests Channel)' : 'Help Requests Channel (Optional)'}
                  </label>
                  {discordChannels.length > 0 ? (
                    <select
                      value={requestsChannelInput}
                      onChange={(e) => {
                        const selected = discordChannels.find((c) => c.id === e.target.value);
                        setRequestsChannelInput(e.target.value);
                        setRequestsChannelNameInput(selected?.name || '');
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">Same as Default Channel</option>
                      {discordChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          #{ch.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={requestsChannelInput}
                      onChange={(e) => setRequestsChannelInput(e.target.value)}
                      placeholder="Defaults to Default Channel"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isRtl ? 'قناة المهام والمساهمات (Tasks Channel)' : 'Tasks & Contributions Channel (Optional)'}
                  </label>
                  {discordChannels.length > 0 ? (
                    <select
                      value={tasksChannelInput}
                      onChange={(e) => {
                        const selected = discordChannels.find((c) => c.id === e.target.value);
                        setTasksChannelInput(e.target.value);
                        setTasksChannelNameInput(selected?.name || '');
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">Same as Default Channel</option>
                      {discordChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          #{ch.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={tasksChannelInput}
                      onChange={(e) => setTasksChannelInput(e.target.value)}
                      placeholder="Defaults to Default Channel"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>

                <div>
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isRtl ? 'قناة الإعلانات والفعاليات (Announcements)' : 'Announcements & Events Channel (Optional)'}
                  </label>
                  {discordChannels.length > 0 ? (
                    <select
                      value={announcementsChannelInput}
                      onChange={(e) => {
                        const selected = discordChannels.find((c) => c.id === e.target.value);
                        setAnnouncementsChannelInput(e.target.value);
                        setAnnouncementsChannelNameInput(selected?.name || '');
                      }}
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
                    >
                      <option value="">Same as Default Channel</option>
                      {discordChannels.map((ch) => (
                        <option key={ch.id} value={ch.id}>
                          #{ch.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={announcementsChannelInput}
                      onChange={(e) => setAnnouncementsChannelInput(e.target.value)}
                      placeholder="Defaults to Default Channel"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white placeholder-slate-600 focus:outline-none focus:border-indigo-500"
                    />
                  )}
                </div>
              </div>

              {/* Forum Channels & Auto-Threads Configuration */}
              <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-200">
                    {isRtl ? 'قنوات المنتدى (Forum Channels) وخيوط النقاش التلقائية (Threads)' : 'Forum Channels & Automatic Threads'}
                  </span>
                  <div className="flex flex-wrap gap-3 text-xs text-slate-300">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoThreadsForRequests}
                        onChange={(e) => setAutoThreadsForRequests(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                      />
                      <span>{isRtl ? 'خيط تلقائي للطلبات' : 'Auto-Thread Requests'}</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoThreadsForTasks}
                        onChange={(e) => setAutoThreadsForTasks(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                      />
                      <span>{isRtl ? 'خيط تلقائي للمهام' : 'Auto-Thread Tasks'}</span>
                    </label>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-mono text-slate-400 block mb-1">
                      {isRtl ? 'قناة منتدى للطلبات (Forum ID - اختياري)' : 'Requests Forum Channel (Optional)'}
                    </label>
                    {discordChannels.some((c) => c.type === 15) ? (
                      <select
                        value={forumRequestsChannelInput}
                        onChange={(e) => setForumRequestsChannelInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                      >
                        <option value="">None (Use text channel + optional auto-thread)</option>
                        {discordChannels
                          .filter((c) => c.type === 15)
                          .map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              [Forum] #{ch.name}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={forumRequestsChannelInput}
                        onChange={(e) => setForumRequestsChannelInput(e.target.value)}
                        placeholder="Discord Forum Channel ID"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                      />
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] font-mono text-slate-400 block mb-1">
                      {isRtl ? 'قناة منتدى للمهام (Forum ID - اختياري)' : 'Tasks Forum Channel (Optional)'}
                    </label>
                    {discordChannels.some((c) => c.type === 15) ? (
                      <select
                        value={forumTasksChannelInput}
                        onChange={(e) => setForumTasksChannelInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                      >
                        <option value="">None (Use text channel + optional auto-thread)</option>
                        {discordChannels
                          .filter((c) => c.type === 15)
                          .map((ch) => (
                            <option key={ch.id} value={ch.id}>
                              [Forum] #{ch.name}
                            </option>
                          ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={forumTasksChannelInput}
                        onChange={(e) => setForumTasksChannelInput(e.target.value)}
                        placeholder="Discord Forum Channel ID"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs font-mono text-white"
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-slate-500">
                  {isRtl
                    ? 'تلميح: اربط ديسكورد لعرض الخوادم التي تديرها تلقائياً أو أدخل Guild ID ثم اضغط «جلب قنوات الخادم» لتوجيه الطلبات والمهام والإعلانات.'
                    : 'Tip: Connect Discord to auto-list servers you manage, or paste Guild ID, then click Load Text Channels to route Requests, Tasks & Announcements.'}
                </span>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 transition-colors whitespace-nowrap"
                >
                  {isRtl ? 'حفظ وربط الخادم' : 'Verify & Save Server Connection'}
                </button>
              </div>
            </form>
          </div>

          {/* Automatic Discord Role & Verified Skill Synchronization */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  <span>{isRtl ? 'مزامنة أدوار Discord والمهارات الموثقة تلقائياً' : 'Automatic Discord Role & Verified Skill Synchronization'}</span>
                </h4>
                <p className="text-xs text-slate-400 mt-1">
                  {isRtl
                    ? 'اربط أدوار Community OS والمهارات الموثقة بأدوار خادم Discord ليتم منحها وسحبها تلقائياً عند التغيير أو التعليق.'
                    : 'Map Community OS roles and verified Passport skills to Discord server roles. Automatically grants or revokes roles on role updates, endorsements, and suspensions.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleFetchDiscordRoles}
                  disabled={isLoadingRoles || (!discordGuildInput.trim() && !community.discordConfig?.serverId)}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isLoadingRoles ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'جلب أدوار الخادم' : 'Load Guild Roles'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSyncAllDiscordRoles}
                  disabled={isSyncingAllRoles || !isDiscordConnected}
                  className="flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncingAllRoles ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'مزامنة كل الأعضاء الآن' : 'Sync All Member Roles'}</span>
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRoleSync}
                onChange={(e) => setAutoRoleSync(e.target.checked)}
                className="rounded border-slate-700 bg-slate-900 text-emerald-500"
              />
              <span>{isRtl ? 'مزامنة تلقائية فورية عند تعديل الدور أو توثيق مهارة أو إيقاف العضو' : 'Enable automatic real-time sync on role changes, skill endorsements, and suspensions'}</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(['community_owner', 'admin', 'moderator', 'reviewer', 'task_manager', 'event_organizer', 'expert', 'member'] as UserRole[]).map((osRole) => (
                <div key={osRole} className="space-y-1">
                  <label className="text-[11px] font-mono text-slate-400 block">{osRole}</label>
                  {discordRoles.length > 0 ? (
                    <select
                      value={roleMappings[osRole] || ''}
                      onChange={(e) =>
                        setRoleMappings((prev) => ({
                          ...prev,
                          [osRole]: e.target.value
                        }))
                      }
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-white"
                    >
                      <option value="">-- Unmapped --</option>
                      {discordRoles.map((r) => (
                        <option key={r.id} value={r.id}>
                          @{r.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={roleMappings[osRole] || ''}
                      onChange={(e) =>
                        setRoleMappings((prev) => ({
                          ...prev,
                          [osRole]: e.target.value
                        }))
                      }
                      placeholder="Discord Role ID"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-white"
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-2.5">
              <span className="text-xs font-semibold text-slate-300 block">
                {isRtl ? 'ربط المهارات الموثقة بأدوار Discord' : 'Verified Skill → Discord Role Mappings'}
              </span>
              {Object.entries(skillRoleMappings).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Object.entries(skillRoleMappings).map(([sk, rid]) => {
                    const roleObj = discordRoles.find((r) => r.id === rid);
                    return (
                      <span
                        key={sk}
                        className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1 text-xs text-emerald-200"
                      >
                        <span className="font-semibold">{sk}</span>
                        <span className="font-mono text-emerald-400">→ @{roleObj?.name || rid}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setSkillRoleMappings((prev) => {
                              const next = { ...prev };
                              delete next[sk];
                              return next;
                            })
                          }
                          className="text-slate-400 hover:text-white"
                        >
                          ✕
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                  placeholder={isRtl ? 'اسم المهارة الموثقة (مثل TypeScript)' : 'Verified skill name (e.g. TypeScript)'}
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                />
                {discordRoles.length > 0 ? (
                  <select
                    value={newSkillRoleId}
                    onChange={(e) => setNewSkillRoleId(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                  >
                    <option value="">-- Select Discord Role --</option>
                    {discordRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        @{r.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={newSkillRoleId}
                    onChange={(e) => setNewSkillRoleId(e.target.value)}
                    placeholder="Discord Role ID"
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                  />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (newSkillName.trim() && newSkillRoleId.trim()) {
                      setSkillRoleMappings((prev) => ({
                        ...prev,
                        [newSkillName.trim()]: newSkillRoleId.trim()
                      }));
                      setNewSkillName('');
                      setNewSkillRoleId('');
                    }
                  }}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                >
                  {isRtl ? 'إضافة ربط مهارة' : 'Add Skill Mapping'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                {isRtl ? 'اضغط "حفظ إعدادات البوت" بالأسفل لحفظ تغييرات ربط الأدوار والمهارات.' : 'Click "Save Bot Settings" below to persist role & skill mappings.'}
              </p>
            </div>
          </div>

          {/* Discord Interactive Menu Publisher */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Pin className="h-4 w-4 text-amber-400" />
                  <span>{isRtl ? 'نشر القائمة التفاعلية داخل قناة ديسكورد' : 'Publish Persistent Interactive Hub to Discord Channel'}</span>
                </h4>
                <p className="text-xs text-slate-400 mt-1">
                  {isRtl
                    ? 'يرسل بطاقة تفاعلية إلى قناة ديسكورد بأزرار مباشرة للطلبات، والمهام، والتصويتات، وصندوق الوارد، وجواز السفر.'
                    : 'Sends a rich Discord embed with interactive buttons (Help Requests, QuestLoop Tasks, Polls, Inbox, Passport).'}
                </p>
              </div>
              <button
                type="button"
                onClick={handlePublishDiscordMenu}
                disabled={isPublishingDiscordMenu}
                className="flex items-center gap-2 rounded-lg bg-[#5865F2] px-4 py-2 text-xs font-bold text-white hover:bg-[#4956e0] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Pin className="h-3.5 w-3.5" />
                <span>
                  {isPublishingDiscordMenu
                    ? isRtl ? 'جاري النشر...' : 'Publishing...'
                    : isRtl ? 'نشر القائمة في Discord' : 'Publish Discord Menu'}
                </span>
              </button>
            </div>
          </div>

          {renderServiceControlsAndLogs('discord')}

          {/* Discord Slash Commands Reference (All 17 Commands) */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-5 space-y-3">
            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#9aa8ff]" />
              <span>Discord Bot Slash Commands (17 Active Commands · AR/EN)</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {[
                { cmd: '/help', desc: 'Display full interactive command index (AR/EN)' },
                { cmd: '/hub', desc: 'Direct link & action buttons for Community Hub' },
                { cmd: '/requests', desc: 'Browse open NeedSignal requests + Offer Help modal' },
                { cmd: '/help-request', desc: 'Open guided modal or create request with priority' },
                { cmd: '/tasks', desc: 'Browse QuestLoop tasks with Select Menu & actions' },
                { cmd: '/mytasks', desc: 'Ephemeral private view of your assigned tasks' },
                { cmd: '/mycontributions', desc: 'Ephemeral private view of requests, offers & proof' },
                { cmd: '/passport', desc: 'Ephemeral private view of verified skills & outcomes' },
                { cmd: '/contribution', desc: 'Submit deliverable proof modal or HTTPS URL' },
                { cmd: '/polls & /poll', desc: 'Vote, close, convert Poll2Plan, or create polls' },
                { cmd: '/events', desc: 'View upcoming events & toggle live RSVP' },
                { cmd: '/notifications', desc: 'Ephemeral private inbox notifications & mark read' },
                { cmd: '/sync-roles', desc: 'Sync your Discord roles from OS role & verified skills' },
                { cmd: '/info', desc: 'Community overview, rules, & real stats' },
                { cmd: '/connect [code]', desc: 'Link Discord profile via OS-XXXX challenge' },
                { cmd: '/status', desc: 'Check Discord gateway, permissions & readiness' }
              ].map((c) => (
                <div key={c.cmd} className="p-2.5 rounded-lg border border-slate-800/80 bg-slate-950/60 text-xs">
                  <span className="font-mono font-bold text-[#9aa8ff]">{c.cmd}</span>
                  <p className="text-[11px] text-slate-400 mt-0.5">{c.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* HUB 2: TELEGRAM GROUP & BOT (100% SELF-CONTAINED)                         */}
      {/* ========================================================================= */}
      {activeHub === 'telegram' && (
        <div className="space-y-6">
          {/* Multi-Telegram Group Switcher */}
          {telegramTargetChoices.length > 1 && (
            <div className="rounded-xl border border-[#229ED9]/30 bg-[#229ED9]/10 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-[#8fd9fb]">
                  <Layers className="h-4 w-4 shrink-0" />
                  <span>
                    {isRtl
                      ? `مجموعات Telegram المملوكة لك (${telegramTargetChoices.length}) — اختر مجموعة لإدارتها وتسعيرها`
                      : `Your Telegram Groups (${telegramTargetChoices.length}) — Switch Active Group & Plan`}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {telegramTargetChoices.map((grp) => {
                  const isActive =
                    activeScopeKey === grp.scopeKey ||
                    (!activeScopeKey && grp.communityId === community.id && grp.externalId === community.telegramConfig?.groupId);
                  return (
                    <button
                      key={grp.scopeKey}
                      type="button"
                      disabled={isSwitchingTarget === grp.scopeKey}
                      onClick={() => handleSelectPlatformTarget(grp)}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        isActive
                          ? 'border-[#229ED9] bg-[#229ED9]/30 text-white'
                          : 'border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <span>{grp.label}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                          grp.tier === 'pro' ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {grp.tier === 'pro' ? 'PRO' : 'FREE'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Status Diagnostic Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-1">
              <span className="text-[11px] font-mono text-slate-500 uppercase block">Telegram Bot Identity</span>
              <span className="text-sm font-bold text-white block">
                @{telegramLiveCheck?.botUsername || 'CommunityOutcomeBot'}
              </span>
              <span className={`text-[11px] font-mono block truncate ${telegramWebhookUrl && !telegramWebhookError ? 'text-emerald-400' : 'text-amber-400'}`}>
                {telegramWebhookUrl ? `Webhook: ${telegramWebhookUrl}` : 'Webhook: Not Registered'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono text-slate-500 uppercase">Connected Telegram Group</span>
                {isTelegramPaused && (
                  <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-300">
                    PAUSED (FREE CAP)
                  </span>
                )}
              </div>
              <span className="text-sm font-bold text-white font-mono block truncate">
                {community.telegramConfig?.groupTitle || 'No Group Linked'}
              </span>
              <span className="text-[11px] text-slate-400 font-mono block">
                Chat ID: {community.telegramConfig?.groupId || 'None'} · {telegramReadiness?.botInGroup ? 'Bot Present' : 'Membership Unverified'}
              </span>
              {isTelegramConnected && movableTargets.length > 0 && community.telegramConfig?.groupId && (
                <div className="pt-2 flex items-center gap-1.5">
                  <select
                    value={moveTargetCommId || movableTargets[0]?.id || ''}
                    onChange={(e) => setMoveTargetCommId(e.target.value)}
                    className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[10px] text-slate-200"
                  >
                    {movableTargets.map((c) => (
                      <option key={c.id} value={c.id}>
                        Move to: {c.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={isMovingConnection === 'telegram'}
                    onClick={() => handleMoveConnection('telegram', community.telegramConfig?.groupId)}
                    className="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-[10px] font-semibold text-sky-300 hover:text-white disabled:opacity-50"
                  >
                    {isMovingConnection === 'telegram' ? 'Moving...' : 'Move'}
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-1">
              <span className="text-[11px] font-mono text-slate-500 uppercase block">Readiness & Admin State</span>
              <span
                className={`text-sm font-bold font-mono block ${
                  telegramWebhookError
                    ? 'text-rose-400'
                    : isChecklistReady(telegramReadiness)
                    ? 'text-emerald-400'
                    : telegramWebhookUrl
                    ? 'text-sky-400'
                    : 'text-amber-400'
                }`}
              >
                {telegramWebhookError
                  ? 'webhook_error'
                  : isChecklistReady(telegramReadiness)
                  ? 'ready_and_verified'
                  : community.telegramConfig?.status || (telegramWebhookUrl ? 'webhook_active' : 'webhook_unset')}
              </span>
              <span className="text-[11px] text-slate-400 font-mono block truncate">
                {telegramWebhookError
                  ? `Err: ${telegramWebhookError}`
                  : telegramPendingUpdates !== null
                  ? `Pending Queue: ${telegramPendingUpdates}`
                  : isTelegramConnected
                  ? community.telegramConfig?.botIsAdmin
                    ? 'Group Admin: Active'
                    : 'Needs Group Admin Check'
                  : 'Pending Verification'}
              </span>
            </div>
          </div>

          {renderReadinessChecklist('telegram', telegramReadiness)}

          {(!telegramWebhookUrl || telegramWebhookError || telegramMissingAllowedUpdates.length > 0) && (
            <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-950/30 text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {telegramWebhookError
                      ? isRtl ? 'تم اكتشاف خطأ في Webhook تيلغرام' : 'Telegram Webhook Error Detected'
                      : !telegramWebhookUrl
                      ? isRtl ? 'الـ Webhook غير مسجّل على تيلغرام حالياً' : 'Telegram Webhook Not Registered'
                      : isRtl ? 'تحديثات العضوية غير مفعّلة في Webhook تيلغرام' : 'Telegram Webhook Missing Membership Events'}
                  </div>
                  <div className="text-amber-200/80 mt-0.5">
                    {telegramWebhookError
                      ? telegramWebhookError
                      : !telegramWebhookUrl
                      ? isRtl
                        ? 'لن يرد البوت تلقائياً على الأوامر في تيلغرام حتى تضغط "تفعيل Webhook الآن" لربطه بـ Cloudflare.'
                        : 'The bot will not auto-reply in Telegram until you click "Sync Telegram Webhook" to bind Telegram to your Cloudflare API.'
                      : isRtl
                      ? `التحديثات (${telegramMissingAllowedUpdates.join(', ')}) غير مدرجة في Webhook. اضغط إعادة المزامنة لتتبع صلاحيات البوت وخروج/دخول الأعضاء تلقائياً.`
                      : `Missing allowed_updates (${telegramMissingAllowedUpdates.join(', ')}). Re-sync the webhook to track live bot admin changes and member joins/leaves.`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSyncTelegramWebhook}
                disabled={isSyncingTelegramWebhook}
                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Wrench className={`h-3.5 w-3.5 ${isSyncingTelegramWebhook ? 'animate-spin' : ''}`} />
                <span>
                  {!telegramWebhookUrl
                    ? isRtl ? 'تفعيل Webhook الآن' : 'Activate Webhook Now'
                    : isRtl ? 'مزامنة Webhook + الأوامر' : 'Resync Webhook Events'}
                </span>
              </button>
            </div>
          )}

          {telegramStatusMsg && (
            <div
              className={`p-4 rounded-xl border text-xs leading-relaxed flex items-center justify-between gap-3 ${
                telegramStatusMsg.type === 'success'
                  ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                  : telegramStatusMsg.type === 'error'
                  ? 'bg-rose-950/40 border-rose-500/40 text-rose-300'
                  : 'bg-sky-950/40 border-sky-500/40 text-sky-300'
              }`}
            >
              <div className="flex items-center gap-2">
                {telegramStatusMsg.type === 'success' && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                {telegramStatusMsg.type === 'error' && <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />}
                <span>{telegramStatusMsg.text}</span>
              </div>
              <button type="button" onClick={() => setTelegramStatusMsg(null)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
          )}

          {/* Primary: Official Native Telegram Group Selection (request_chat / chat_shared) */}
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-950/15 p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Send className="h-5 w-5 text-emerald-400" />
                  <span>{isRtl ? 'ربط مجموعة تيليغرام (الاختيار الرسمي التلقائي)' : 'Connect Telegram Group (Official Native Picker)'}</span>
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  {isRtl
                    ? 'اختر مجموعتك مباشرة من واجهة تيليغرام الرسمية دون كتابة الاسم أو المعرّف أو نسخ أكواد. يتحقق الخادم من صلاحيتك كمشرف ومن صلاحيات البوت قبل اعتماد الربط.'
                    : 'Pick your group straight from Telegram’s official selector — no manual names, IDs, or codes. Our server verifies your admin rights and bot permissions before finalizing.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleSendTelegramPickerToDm}
                  disabled={isSendingTelegramPicker}
                  className="flex items-center gap-1.5 rounded-lg bg-[#229ED9] hover:bg-[#1e8ec3] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <Send className={`h-3.5 w-3.5 ${isSendingTelegramPicker ? 'animate-pulse' : ''}`} />
                  <span>{isRtl ? 'إرسال زر الاختيار لحسابي' : 'Send Picker to Telegram DM'}</span>
                </button>
                <a
                  href={telegramPickerOwnerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 px-3.5 py-2 text-xs font-semibold text-sky-200"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'فتح البوت لاختيار المجموعة' : 'Open Bot Picker'}</span>
                </a>
              </div>
            </div>

            {pendingTelegramGroup && (
              <div className="rounded-xl border border-emerald-500/40 bg-slate-950/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      {isRtl
                        ? `تم التحقق من المجموعة: "${pendingTelegramGroup.groupTitle}" (${pendingTelegramGroup.groupChatId})`
                        : `Verified Group Ready: "${pendingTelegramGroup.groupTitle}" (${pendingTelegramGroup.groupChatId})`}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCancelPendingTelegramGroup}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    {isRtl ? 'إلغاء الاختيار' : 'Cancel'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-300">
                  {isRtl
                    ? 'اختر الخطوة النهائية: ربط المجموعة بمجتمع موجود أو إنشاء مجتمع جديد لها.'
                    : 'Choose whether to link this verified group to an existing community or create a new community:'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isConfirmingPendingTelegram}
                    onClick={() => handleConfirmPendingTelegramGroup('link', community.id)}
                    className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                  >
                    {isRtl ? `ربط بـ ${community.name}` : `Link to ${community.name}`}
                  </button>
                  {(ownedCommunities || [])
                    .filter((c) => c.id !== community.id)
                    .slice(0, 3)
                    .map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        disabled={isConfirmingPendingTelegram}
                        onClick={() => handleConfirmPendingTelegramGroup('link', c.id)}
                        className="rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-200 disabled:opacity-50"
                      >
                        {isRtl ? `ربط بـ ${c.name}` : `Link to ${c.name}`}
                      </button>
                    ))}
                  <button
                    type="button"
                    disabled={isConfirmingPendingTelegram}
                    onClick={() => handleConfirmPendingTelegramGroup('create')}
                    className="rounded-lg border border-emerald-500/40 bg-emerald-500/20 hover:bg-emerald-500/30 px-3 py-1.5 text-xs font-semibold text-emerald-100 disabled:opacity-50"
                  >
                    {isRtl ? 'إنشاء مجتمع جديد' : 'Create New Community'}
                  </button>
                </div>
              </div>
            )}

            {telegramPermissionReasons.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                {telegramPermissionReasons.map((perm) => (
                  <div key={perm.key} className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-white">
                      <span>{isRtl ? perm.labelAr : perm.labelEn}</span>
                      <span className={`text-[10px] font-mono ${perm.required ? 'text-amber-300' : 'text-slate-400'}`}>
                        {perm.required ? (isRtl ? 'مطلوب' : 'Required') : (isRtl ? 'اختياري' : 'Optional')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {isRtl ? perm.reasonAr : perm.reasonEn}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fallback Manual Group Code & Webhook Sync */}
          <div className="rounded-2xl border border-[#229ED9]/30 bg-slate-900/40 p-6 space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Send className="h-5 w-5 text-[#5dc5f7]" />
                  <span>{isRtl ? 'البديل اليدوي (كود الربط) ومزامنة Webhook' : 'Fallback Manual Code & Webhook Sync'}</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {isRtl
                    ? 'إذا تعذر استخدام منتقي تيليغرام الرسمي، أنشئ كود ربط خاصاً للمجموعة ثم أرسله داخل الجروب بعد إضافة البوت كمشرف، واضغط مزامنة Webhook.'
                    : 'Fallback when the native picker is unavailable: generate a single-use code, send it inside your Telegram group with the bot as admin, and sync the webhook.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateTelegramChallenge}
                  disabled={isGeneratingChallenge}
                  className="flex items-center gap-1.5 rounded-lg bg-[#229ED9] px-3.5 py-2 text-xs font-bold text-white shadow hover:bg-[#1e8ec3] transition-all whitespace-nowrap disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    {telegramChallenge
                      ? isRtl ? 'توليد كود جديد' : 'Regenerate Group Code'
                      : isRtl ? 'توليد كود ربط المجموعة' : 'Generate Group Code'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSyncTelegramWebhook}
                  disabled={isSyncingTelegramWebhook}
                  className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Wrench className={`h-3.5 w-3.5 ${isSyncingTelegramWebhook ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'مزامنة Webhook + الأوامر' : 'Sync Webhook & Commands'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleSyncTelegramCommands(true)}
                  disabled={isPollingTelegramUpdates}
                  className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <Terminal className={`h-3.5 w-3.5 ${isPollingTelegramUpdates ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'مزامنة قائمة الأوامر /' : 'Sync / Commands'}</span>
                </button>

                {!telegramWebhookUrl && (
                  <button
                    type="button"
                    onClick={() => handleSyncTelegramCommands(false)}
                    disabled={isPollingTelegramUpdates}
                    className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isPollingTelegramUpdates ? 'animate-spin' : ''}`} />
                    <span>{isRtl ? 'سحب التحديثات (محلي فقط)' : 'Pull Dev Updates'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleVerifyTelegram}
                  disabled={isVerifyingTelegram}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 hover:text-white transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isVerifyingTelegram ? 'animate-spin' : ''}`} />
                  <span>{isRtl ? 'فحص البوت والمجموعة' : 'Verify Bot & Group'}</span>
                </button>

                {isTelegramConnected && (
                  confirmDisconnect === 'telegram' ? (
                    <div className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-xs">
                      <span className="text-rose-200 font-medium">Disconnect?</span>
                      <button
                        type="button"
                        onClick={() => handleDisconnect('telegram')}
                        disabled={isDisconnecting}
                        className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                      >
                        {isDisconnecting ? '...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDisconnect(null)}
                        className="rounded bg-slate-800 px-2 py-0.5 text-slate-300 hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnect('telegram')}
                      className="flex items-center gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-900/50 hover:text-rose-200 transition-colors whitespace-nowrap"
                    >
                      <Unlink className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'فصل المجموعة' : 'Disconnect'}</span>
                    </button>
                  )
                )}
              </div>
            </div>

            {telegramChallenge && (
              <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-sky-300 uppercase tracking-wider">
                    {isRtl ? 'أمر ربط المجموعة (للاستخدام مرة واحدة)' : 'Single-Use Group Connection Command'}
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">
                    {isRtl ? 'ينتهي خلال 15 دقيقة' : 'Expires in 15 minutes'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 p-3 rounded-lg">
                  <div className="font-mono text-sm sm:text-base font-bold text-white tracking-wide" dir="ltr">
                    {telegramChallenge.command}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => copyToClipboard(telegramChallenge.command)}
                      className="flex items-center gap-1.5 rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 transition-colors"
                    >
                      {copiedCode ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedCode ? (isRtl ? 'تم النسخ!' : 'Copied!') : (isRtl ? 'نسخ الأمر' : 'Copy Command')}</span>
                    </button>
                    <a
                      href={telegramChallenge.botLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:text-white"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'فتح البوت في تيلغرام' : 'Open Bot in Telegram'}</span>
                    </a>
                  </div>
                </div>

                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-300">
                  {telegramChallenge.instructions.map((step, idx) => (
                    <li key={idx} className="leading-relaxed">{step}</li>
                  ))}
                </ol>
              </div>
            )}

            <div className="border-t border-slate-800 pt-5 space-y-3">
              <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Required Telegram Bot Permissions
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 space-y-1">
                  <span className="font-bold text-white">Send Messages</span>
                  <p className="text-slate-400 text-[11px]">Responds to interactive wizards, requests, tasks, and events inside group chat.</p>
                </div>
                <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 space-y-1">
                  <span className="font-bold text-white">Pin Messages</span>
                  <p className="text-slate-400 text-[11px]">Pins the interactive inline keyboard hub menu to the top of your Telegram group.</p>
                </div>
                <div className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 space-y-1">
                  <span className="font-bold text-white">Group Admin</span>
                  <p className="text-slate-400 text-[11px]">Required by Telegram Bot API so only genuine group admins can link a community.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Telegram Linked Channel, Forum Topics Routing & Mini App */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-white">
                  {isRtl ? 'توجيه القناة ومواضيع المنتدى (Forum Topics) والتطبيق المصغر (Mini App)' : 'Telegram Channel Posts, Forum Topics & Mini App'}
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isRtl
                    ? 'اربط قناة تيلغرام أو حدّد أرقام Forum Topic ID لتوجيه الطلبات والمهام والتصويتات تلقائياً.'
                    : 'Link a Telegram broadcast channel (where bot is admin) or Forum Topic thread IDs for requests, tasks, announcements, and polls.'}
                </p>
              </div>
              <a
                href={`/miniapp?comm=${encodeURIComponent(community.id)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{isRtl ? 'معاينة Mini App' : 'Open Mini App View'}</span>
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
              <div className="rounded-lg border border-sky-500/30 bg-sky-950/25 px-3 py-2 text-sky-200">
                <span className="font-bold block">
                  {isRtl ? 'مجموعة / Supergroup (تفاعلي)' : 'Telegram Group / Supergroup (Interactive)'}
                </span>
                <span className="text-slate-300">
                  {isRtl
                    ? 'يدعم الأوامر، الطلبات، المهام، التصويتات، مواضيع المنتدى (Forum Topics)، والحماية (Shield).'
                    : 'Supports bot commands, requests, tasks, polls, Forum Topics, and Community Shield moderation.'}
                </span>
              </div>
              <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-amber-200">
                <span className="font-bold block">
                  {isRtl ? 'قناة بث (Broadcast Channel)' : 'Telegram Broadcast Channel (One-Way)'}
                </span>
                <span className="text-slate-300">
                  {isRtl
                    ? 'مخصصة لبث الإعلانات والمنشورات فقط ولا تعمل كمساحة أوامر تفاعلية أو نقاش.'
                    : 'Used strictly for one-way announcement broadcasts; not an interactive command or moderation group.'}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  {isRtl ? 'معرّف القناة (Channel ID)' : 'Linked Channel ID'}
                </label>
                <input
                  type="text"
                  value={tgChannelIdInput}
                  onChange={(e) => setTgChannelIdInput(e.target.value)}
                  placeholder="-100..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  Requests Topic ID
                </label>
                <input
                  type="number"
                  min={1}
                  value={tgReqTopicInput}
                  onChange={(e) => setTgReqTopicInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  Tasks Topic ID
                </label>
                <input
                  type="number"
                  min={1}
                  value={tgTasksTopicInput}
                  onChange={(e) => setTgTasksTopicInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  Announcements Topic
                </label>
                <input
                  type="number"
                  min={1}
                  value={tgAnnTopicInput}
                  onChange={(e) => setTgAnnTopicInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-mono text-slate-400 block mb-1">
                  Polls Topic ID
                </label>
                <input
                  type="number"
                  min={1}
                  value={tgPollsTopicInput}
                  onChange={(e) => setTgPollsTopicInput(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-mono text-white"
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {isRtl
                  ? 'اضغط "حفظ إعدادات البوت" أدناه لحفظ معرف القناة وأرقام Forum Topics.'
                  : 'Click "Save Bot Settings" below to save Channel ID & Forum Topic routing.'}
              </span>
            </div>
          </div>

          {/* Telegram Interactive Menu Publisher */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Pin className="h-4 w-4 text-amber-400" />
                  <span>{isRtl ? 'نشر وتثبيت القائمة التفاعلية في مجموعة تيلغرام' : 'Publish & Pin Interactive Menu in Telegram Group'}</span>
                </h4>
                <p className="text-xs text-slate-400">
                  {isRtl
                    ? 'يرسل رسالة قائمة أزرار تفاعلية مباشرة إلى مجموعة تيلغرام المربوطة.'
                    : 'Sends an inline keyboard hub message directly to your connected Telegram group.'}
                </p>
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={pinTelegramMenu}
                    onChange={(e) => setPinTelegramMenu(e.target.checked)}
                    className="rounded border-slate-700 bg-slate-900 text-sky-600 focus:ring-0"
                  />
                  <span>{isRtl ? 'تثبيت الرسالة في أعلى المجموعة' : 'Pin menu message to group header'}</span>
                </label>
              </div>
              <button
                type="button"
                onClick={handlePublishTelegramMenu}
                disabled={isPublishingTelegramMenu}
                className="flex items-center gap-2 rounded-lg bg-[#229ED9] px-4 py-2 text-xs font-bold text-white hover:bg-[#1e8ec3] transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Pin className="h-3.5 w-3.5" />
                <span>
                  {isPublishingTelegramMenu
                    ? isRtl ? 'جاري النشر...' : 'Publishing...'
                    : isRtl ? 'نشر القائمة في Telegram' : 'Publish Telegram Menu'}
                </span>
              </button>
            </div>
          </div>

          {renderServiceControlsAndLogs('telegram')}

          {/* Telegram Bot Commands Reference */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-5 space-y-3">
            <h4 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[#5dc5f7]" />
              <span>Telegram Bot Commands, Mini App & Forum Topics</span>
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {[
                { cmd: '/start & /hub', desc: 'Welcome hub + Mini App button in private DM' },
                { cmd: '/connect CONNECT-TG-XXXX', desc: 'Admin command to link a Telegram group' },
                { cmd: '/connect OS-XXXX', desc: 'Member command to bind personal Telegram account' },
                { cmd: '/requests & /help_request', desc: 'Browse requests or launch 4-step request wizard' },
                { cmd: '/offers', desc: 'Review & accept/decline incoming helper offers' },
                { cmd: '/tasks', desc: 'Inspect tasks, claim, volunteer & submit evidence' },
                { cmd: '/mytasks & /mycontributions', desc: 'Private DM view of tasks & contribution statuses' },
                { cmd: '/commitments', desc: 'View & fulfill PromiseGraph commitments in DM' },
                { cmd: '/polls & /poll', desc: 'Vote, close, convert Poll2Plan, or launch a poll' },
                { cmd: '/notifications', desc: 'Private DM inbox & mark-all-read' },
                { cmd: '/passport', desc: 'Private DM view of verified skills & outcomes' },
                { cmd: '/contribution', desc: 'Guided SourceTrail proof submission & peer review' },
                { cmd: '/events & /info', desc: 'View community events (RSVP) and rules/stats' },
                { cmd: '/status & /cancel', desc: 'Check gateway readiness or cancel active wizard' }
              ].map((c) => (
                <div key={c.cmd} className="p-2.5 rounded-lg border border-slate-800/80 bg-slate-950/60 text-xs">
                  <span className="font-mono font-bold text-[#5dc5f7]">{c.cmd}</span>
                  <p className="text-[11px] text-slate-400 mt-0.5">{c.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
