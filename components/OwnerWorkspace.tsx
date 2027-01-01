'use client';

import React, { useState, useEffect } from 'react';
import { translations } from '@/lib/i18n';
import {
  Community,
  CommunityMembership,
  NeedSignalRequest,
  Offer,
  PlanTask,
  Contribution,
  Dispute,
  KnowledgeArticle,
  CommunityLink,
  CommunityEvent,
  CommunityAnnouncement,
  CommunityInviteCode,
  ModerationAction,
  AuditLogItem,
  User,
  Language,
  OwnerActionItem,
  UserRole,
  BillingWorkspace,
  CommunitySubscription,
  PlanEntitlements,
  ScheduledPost,
  CommunityApiKey,
  OutboundWebhook,
  WebhookDelivery,
  WorkspaceSummary,
  BillingTargetSummary,
  CommunityExperienceState
} from '@/lib/types';
import { OwnerExperiencePanel } from './OwnerExperiencePanel';
import { GrowthKitCard } from './GrowthKitCard';
import { WorkspaceWalletPanel } from './WorkspaceWalletPanel';
import { ProStudioAdvancedPanels } from './ProStudioAdvancedPanels';
import { formatPlatformIdentityStatus, formatSocialHandle } from '@/lib/utils/identityDisplay';
import {
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Users,
  Settings,
  Bot,
  ArrowRight,
  Plus,
  ShieldCheck,
  Send,
  Sparkles,
  Megaphone,
  Pin,
  Ticket,
  Copy,
  Check,
  Calendar,
  MapPin,
  Search,
  Download,
  FileText,
  Scale,
  Ban,
  UserCheck,
  Trash2,
  ListTodo,
  XCircle,
  KeyRound,
  Webhook,
  Palette,
  Clock,
  Play,
  RefreshCw,
  Layers,
  Crown
} from 'lucide-react';
import dynamic from 'next/dynamic';

const CommunityConnectionCenter = dynamic(
  () => import('./CommunityConnectionCenter').then((m) => m.CommunityConnectionCenter),
  { ssr: false }
);

interface OwnerWorkspaceProps {
  community: Community;
  currentUser: User;
  currentUserRole?: UserRole;
  users: User[];
  memberships?: CommunityMembership[];
  requests: NeedSignalRequest[];
  offers: Offer[];
  tasks: PlanTask[];
  contributions: Contribution[];
  disputes: Dispute[];
  knowledge: KnowledgeArticle[];
  links: CommunityLink[];
  events?: CommunityEvent[];
  announcements?: CommunityAnnouncement[];
  inviteCodes?: CommunityInviteCode[];
  auditLogs?: AuditLogItem[];
  moderationActions?: ModerationAction[];
  scheduledPosts?: ScheduledPost[];
  communityApiKeys?: CommunityApiKey[];
  outboundWebhooks?: OutboundWebhook[];
  webhookDeliveries?: WebhookDelivery[];
  ownerActionItems: OwnerActionItem[];
  lang: Language;
  subscription?: CommunitySubscription;
  entitlements?: PlanEntitlements & {
    currentUsage: {
      membersCount: number;
      discordServersCount: number;
      telegramGroupsCount: number;
      communitiesCount?: number;
    };
  };
  billingWorkspace?: BillingWorkspace;
  workspaceSummary?: WorkspaceSummary;
  billingTargets?: BillingTargetSummary[];
  activeScopeKey?: string;
  onSelectScope?: (communityId: string, scopeKey?: string) => void;
  onSelectCommunity?: (id: string) => void;
  ownedCommunities?: Community[];
  checkoutNotice?: 'pending' | 'success' | null;
  onDismissCheckoutNotice?: () => void;
  onRefresh: () => void;
  onSelectTab: (tab: string) => void;
  onSwitchToMemberSpace?: () => void;
  onOpenPrivacy?: () => void;
  onOpenBilling?: () => void;
  onOpenCreateCommunity?: () => void;
  previewOutcomeId?: string;
  initialSection?:
    | 'operations'
    | 'announcements'
    | 'requests'
    | 'reviews'
    | 'disputes'
    | 'events'
    | 'roles'
    | 'config'
    | 'audit'
    | 'pro_studio'
    | 'connect';
  experienceState?: CommunityExperienceState | null;
}

export const OwnerWorkspace: React.FC<OwnerWorkspaceProps> = ({
  community,
  currentUser,
  currentUserRole = 'community_owner',
  users,
  memberships = [],
  requests,
  offers,
  tasks,
  contributions,
  disputes,
  links,
  events = [],
  announcements = [],
  inviteCodes = [],
  auditLogs = [],
  moderationActions = [],
  scheduledPosts = [],
  communityApiKeys = [],
  outboundWebhooks = [],
  webhookDeliveries = [],
  ownerActionItems,
  lang,
  subscription,
  entitlements,
  billingWorkspace,
  workspaceSummary,
  billingTargets = [],
  activeScopeKey = '',
  onSelectScope,
  onSelectCommunity,
  ownedCommunities = [],
  checkoutNotice,
  onDismissCheckoutNotice,
  onRefresh,
  experienceState = null,
  onSelectTab,
  onSwitchToMemberSpace,
  onOpenPrivacy,
  onOpenBilling,
  onOpenCreateCommunity,
  previewOutcomeId,
  initialSection
}) => {
  const _t = translations[lang];

  const [activeSection, setActiveSection] = useState<
    | 'operations'
    | 'announcements'
    | 'requests'
    | 'reviews'
    | 'disputes'
    | 'events'
    | 'roles'
    | 'config'
    | 'audit'
    | 'pro_studio'
    | 'connect'
  >(initialSection || 'operations');

  useEffect(() => {
    if (!initialSection) return;
    const timer = setTimeout(() => setActiveSection(initialSection), 0);
    return () => clearTimeout(timer);
  }, [initialSection]);

  // General Action Feedback
  const [actionFeedback, setActionFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Role & Member Moderation State
  const [selectedUserForRole, setSelectedUserForRole] = useState<string>(
    users.find((u) => u.id !== community.ownerId)?.id || users[0]?.id || ''
  );
  const [selectedRole, setSelectedRole] = useState<UserRole>('reviewer');
  const [roleError, setRoleError] = useState<string | null>(null);
  const [roleSuccess, setRoleSuccess] = useState<string | null>(null);
  const [memberSearch, setMemberSearch] = useState<string>('');
  const [memberFilter, setMemberFilter] = useState<'in_community' | 'staff' | 'members' | 'linked' | 'moderated'>('in_community');
  const [moderatingUserId, setModeratingUserId] = useState<string | null>(null);
  const [moderationType, setModerationType] = useState<'warn' | 'suspend' | 'reinstate' | 'remove'>('warn');
  const [moderationReason, setModerationReason] = useState<string>('');

  // Invite Code Generator State
  const [inviteRole, setInviteRole] = useState<UserRole>('member');
  const [inviteMaxUses, setInviteMaxUses] = useState<number>(25);
  const [inviteExpiryDays, setInviteExpiryDays] = useState<number>(30);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);

  // Announcement Composer State
  const [annTitle, setAnnTitle] = useState<string>('');
  const [annMessage, setAnnMessage] = useState<string>('');
  const [annCategory, setAnnCategory] = useState<'update' | 'urgent' | 'bounty' | 'event'>('update');
  const [annPinned, setAnnPinned] = useState<boolean>(false);
  const [annChannels, setAnnChannels] = useState({
    inApp: true,
    discord: Boolean(community.discordConfig?.connected),
    telegram: Boolean(community.telegramConfig?.connected)
  });

  // Direct Task / Bounty Creator State
  const [showTaskForm, setShowTaskForm] = useState<boolean>(false);
  const [taskTitle, setTaskTitle] = useState<string>('');
  const [taskDescription, setTaskDescription] = useState<string>('');
  const [taskAssigneeId, setTaskAssigneeId] = useState<string>('');
  const [taskDeadline, setTaskDeadline] = useState<string>(() => {
    const d = new Date(Date.now() + 7 * 86400000);
    return d.toISOString().split('T')[0];
  });
  const [taskReward, setTaskReward] = useState<string>('Verified Contributor Badge');
  const [taskChecklistRaw, setTaskChecklistRaw] = useState<string>('Complete core deliverable\nAttach verifiable link or PR');

  // Review Drawer State
  const [reviewingContribId, setReviewingContribId] = useState<string | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'verified' | 'revision_requested' | 'rejected' | 'disputed'>('verified');
  const [reviewReason, setReviewReason] = useState<string>('');

  // Dispute Adjudication State
  const [resolvingDisputeId, setResolvingDisputeId] = useState<string | null>(null);
  const [disputeDecision, setDisputeDecision] = useState<'resolved' | 'appealed'>('resolved');
  const [disputeContributionOutcome, setDisputeContributionOutcome] = useState<'keep_disputed' | 'verified' | 'rejected'>('keep_disputed');
  const [disputeResolution, setDisputeResolution] = useState<string>('');

  const toLocalDateTimeInput = (d: Date) => {
    const offsetMs = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
  };

  // Event Creator State
  const [showEventForm, setShowEventForm] = useState<boolean>(false);
  const [eventTitle, setEventTitle] = useState<string>('');
  const [eventDescription, setEventDescription] = useState<string>('');
  const [eventDate, setEventDate] = useState<string>(() => toLocalDateTimeInput(new Date(Date.now() + 5 * 86400000)));
  const [eventLocation, setEventLocation] = useState<string>('Discord Stage / Web Hub');

  // Community Config Editor State
  const [configName, setConfigName] = useState<string>(community.name);
  const [configDesc, setConfigDesc] = useState<string>(community.description);
  const [configWelcome, setConfigWelcome] = useState<string>(community.welcomeMessage || '');
  const [configRules, setConfigRules] = useState<string[]>(community.rules || []);
  const [newRuleText, setNewRuleText] = useState<string>('');
  const [configCategories, setConfigCategories] = useState(community.contributionCategories || []);
  const [newCatName, setNewCatName] = useState<string>('');
  const [newCatDesc, setNewCatDesc] = useState<string>('');
  const [newCatReview, setNewCatReview] = useState<boolean>(true);
  const [autoAnnounceOutcomes, setAutoAnnounceOutcomes] = useState<boolean>(
    Boolean(community.settings?.autoAnnounceVerifiedOutcomes)
  );
  const [requireInviteCode, setRequireInviteCode] = useState<boolean>(
    Boolean(community.settings?.requireInviteCode)
  );

  const [brandAccent, setBrandAccent] = useState<string>(community.branding?.accentColor || '#6366f1');
  const [brandLogoUrl, setBrandLogoUrl] = useState<string>(community.branding?.logoUrl || '');
  const [brandHeaderText, setBrandHeaderText] = useState<string>(community.branding?.customHeaderText || '');
  const [brandHideBadge, setBrandHideBadge] = useState<boolean>(Boolean(community.branding?.hidePoweredByBadge));

  useEffect(() => {
    const timer = setTimeout(() => {
      setConfigName(community.name);
      setConfigDesc(community.description);
      setConfigWelcome(community.welcomeMessage || '');
      setConfigRules(community.rules || []);
      setConfigCategories(community.contributionCategories || []);
      setAutoAnnounceOutcomes(Boolean(community.settings?.autoAnnounceVerifiedOutcomes));
      setRequireInviteCode(Boolean(community.settings?.requireInviteCode));
      setBrandAccent(community.branding?.accentColor || '#6366f1');
      setBrandLogoUrl(community.branding?.logoUrl || '');
      setBrandHeaderText(community.branding?.customHeaderText || '');
      setBrandHideBadge(Boolean(community.branding?.hidePoweredByBadge));
    }, 0);
    return () => clearTimeout(timer);
  }, [community]);

  // Pro Studio States
  const [schedTitle, setSchedTitle] = useState<string>('');
  const [schedMessage, setSchedMessage] = useState<string>('');
  const [schedTime, setSchedTime] = useState<string>(() => toLocalDateTimeInput(new Date(Date.now() + 3600000)));
  const [schedChannels, setSchedChannels] = useState({
    inApp: true,
    discord: Boolean(community.discordConfig?.connected),
    telegram: Boolean(community.telegramConfig?.connected)
  });

  const [newApiKeyName, setNewApiKeyName] = useState<string>('');
  const [revealedApiKey, setRevealedApiKey] = useState<string | null>(null);

  const [hookName, setHookName] = useState<string>('');
  const [hookUrl, setHookUrl] = useState<string>('');
  const [hookEvents, setHookEvents] = useState<string>('contribution.verified,request.created,member.joined,task.completed');
  const [revealedHookSecret, setRevealedHookSecret] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      const hasDc = Boolean(community.discordConfig?.connected);
      const hasTg = Boolean(community.telegramConfig?.connected);
      setAnnChannels({ inApp: true, discord: hasDc, telegram: hasTg });
      setSchedChannels({ inApp: true, discord: hasDc, telegram: hasTg });
      setReviewingContribId(null);
      setResolvingDisputeId(null);
      setModeratingUserId(null);
      setShowTaskForm(false);
      setShowEventForm(false);
      setRevealedApiKey(null);
      setRevealedHookSecret(null);
      setActionFeedback(null);
      setRoleError(null);
      setRoleSuccess(null);
    }, 0);
    return () => clearTimeout(t);
  }, [community.id, community.discordConfig?.connected, community.telegramConfig?.connected]);

  // Audit Log Search
  const [auditSearch, setAuditSearch] = useState<string>('');

  const communityMembers = users.filter(
    (u) => u.id === community.ownerId || memberships.some((m) => m.communityId === community.id && m.userId === u.id)
  );
  const effectiveSelectedUserForRole = communityMembers.some((u) => u.id === selectedUserForRole)
    ? selectedUserForRole
    : (communityMembers.find((u) => u.id !== community.ownerId)?.id || communityMembers[0]?.id || '');

  const pendingContributions = contributions.filter((c) => c.reviewStatus === 'pending');
  const openDisputes = disputes.filter((d) => d.status === 'open' || d.status === 'investigating' || d.status === 'appealed');
  const pendingOffers = offers.filter((o) => o.status === 'pending');

  const isOwnerOrAdmin = ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole);

  if (!isOwnerOrAdmin) {
    const ar = lang === 'ar';
    return (
      <div className="mx-auto max-w-4xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-amber-800/80 bg-amber-950/30 p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-900/40 border border-amber-600/40 text-amber-400">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h2 className="text-xl font-bold text-white">
            {ar ? 'مساحة المالك غير متاحة لهذا المجتمع' : 'Owner Workspace Restricted'}
          </h2>
          <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
            {ar ? (
              <>
                دورك في <span className="text-amber-300 font-semibold">{community.name}</span> هو{' '}
                <span className="font-mono uppercase font-bold text-white">{currentUserRole}</span>. عمليات الإدارة وإعداد البوتات والفوترة مخصصة لمالكي المجتمع والمشرفين فقط.
              </>
            ) : (
              <>
                Your role in <span className="text-amber-300 font-semibold">{community.name}</span> is{' '}
                <span className="font-mono uppercase font-bold text-white">{currentUserRole}</span>. Owner operations,
                bot setup, and billing belong exclusively to Community Owners &amp; Admins.
              </>
            )}
          </p>

          {ownedCommunities.length > 0 && (onSelectScope || onSelectCommunity) && (
            <div className="mx-auto max-w-lg rounded-xl border border-amber-500/30 bg-slate-950/70 p-4 space-y-2.5 text-start">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                <Crown className="h-4 w-4 text-amber-400 shrink-0" />
                <span>
                  {ar
                    ? 'اختر أحد خوادمك أو مجموعاتك للانتقال إلى لوحة المالك الخاصة به:'
                    : 'Jump directly to one of your owned servers or groups:'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {ownedCommunities.map((oc) => (
                  <button
                    key={oc.id}
                    type="button"
                    onClick={() => {
                      if (onSelectScope) onSelectScope(oc.id, '');
                      else onSelectCommunity?.(oc.id);
                    }}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors"
                  >
                    {oc.name}
                    {oc.discordConfig?.serverName
                      ? ` · DC: ${oc.discordConfig.serverName}`
                      : oc.telegramConfig?.groupTitle
                        ? ` · TG: ${oc.telegramConfig.groupTitle}`
                        : ''}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            {onSwitchToMemberSpace && (
              <button
                onClick={onSwitchToMemberSpace}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
              >
                {ar ? 'الانتقال لمساحة العضو' : 'Go to Member Space'}
              </button>
            )}
            <button
              onClick={() => onSelectTab('hub')}
              className="rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white transition-colors"
            >
              {ar ? 'تصفح مركز المجتمع' : 'Browse Community Hub'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Helper to get user's real role & membership in this community
  const getMembershipForUser = (userId: string) =>
    memberships.find((m) => m.communityId === community.id && m.userId === userId);

  const getEffectiveRoleForUser = (user: User): UserRole => {
    if (user.id === community.ownerId) return 'community_owner';
    const mem = getMembershipForUser(user.id);
    if (mem) return mem.role;
    return user.platformRole === 'platform_admin' ? 'platform_admin' : 'guest';
  };

  // Generic POST helper (automatically scopes actions to the selected TG/DC workspace when set)
  const callApiAction = async (action: string, payload: Record<string, any>) => {
    const scopedPayload =
      activeScopeKey && payload.scopeKey === undefined
        ? { ...payload, scopeKey: activeScopeKey }
        : payload;
    const res = await fetch('/api/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ action, payload: scopedPayload })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Action "${action}" failed`);
    }
    return data;
  };

  // Handlers
  const handleUpdateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setRoleError(null);
    setRoleSuccess(null);
    if (!effectiveSelectedUserForRole) {
      setRoleError('No member selected.');
      return;
    }
    try {
      await callApiAction('update_member_role', {
        communityId: community.id,
        userId: effectiveSelectedUserForRole,
        role: selectedRole
      });
      setRoleSuccess(`Assigned role "${selectedRole}" successfully.`);
      onRefresh();
    } catch (err: any) {
      setRoleError(err?.message || 'Failed to update member role');
    }
  };

  const handleModerateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moderatingUserId) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('moderate_member', {
        communityId: community.id,
        targetUserId: moderatingUserId,
        modAction: moderationType,
        reason: moderationReason || `Moderation action: ${moderationType}`
      });
      setActionFeedback({ type: 'success', text: `Member moderation "${moderationType}" recorded and notified.` });
      setModeratingUserId(null);
      setModerationReason('');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to moderate member.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickMembershipStatus = async (
    targetUserId: string,
    apiAction: 'reverify_member' | 'revoke_member_access'
  ) => {
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction(apiAction, {
        communityId: community.id,
        targetUserId,
        reason:
          apiAction === 'reverify_member'
            ? 'Manually verified by community owner'
            : 'Access revoked by community owner'
      });
      setActionFeedback({
        type: 'success',
        text:
          apiAction === 'reverify_member'
            ? 'Member re-verified and active access restored.'
            : 'Member access revoked cleanly (historical records preserved).'
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed updating membership status.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      const data = await callApiAction('create_invite_code', {
        communityId: community.id,
        roleAssigned: inviteRole,
        maxUses: inviteMaxUses,
        expiresInDays: inviteExpiryDays
      });
      setActionFeedback({
        type: 'success',
        text: `Invite code ${data.result?.code || ''} generated for role "${inviteRole}".`
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to create invite code.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('revoke_invite_code', { communityId: community.id, inviteId });
      setActionFeedback({ type: 'success', text: 'Invite code revoked.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to revoke invite code.' });
    }
  };

  const handleCopyInvite = async (invite: CommunityInviteCode, asLink = false) => {
    try {
      const value =
        asLink && typeof window !== 'undefined'
          ? `${window.location.origin}/?invite=${encodeURIComponent(invite.code)}`
          : invite.code;
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        setCopiedInviteId(asLink ? `${invite.id}_link` : invite.id);
        setTimeout(() => setCopiedInviteId(null), 2000);
      }
    } catch (err) {
      console.warn('[OwnerWorkspace] invite clipboard copy failed:', err);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annTitle.trim() || !annMessage.trim()) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      const data = await callApiAction('create_announcement', {
        communityId: community.id,
        title: annTitle,
        message: annMessage,
        category: annCategory,
        pinned: annPinned,
        channels: annChannels
      });
      const ds = data.result?.deliveryStatus;
      setActionFeedback({
        type: 'success',
        text: `Announcement published · In-App: ${ds?.inApp || 'sent'} · Discord: ${ds?.discord || 'skipped'} · Telegram: ${ds?.telegram || 'skipped'}`
      });
      setAnnTitle('');
      setAnnMessage('');
      setAnnPinned(false);
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to publish announcement.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleTogglePinAnnouncement = async (announcementId: string) => {
    try {
      await callApiAction('toggle_announcement_pin', { communityId: community.id, announcementId });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to toggle pin.' });
    }
  };

  const handleCreateDirectTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('create_task', {
        communityId: community.id,
        title: taskTitle,
        description: taskDescription || taskTitle,
        assigneeId: taskAssigneeId || undefined,
        deadline: new Date(taskDeadline).toISOString(),
        rewardRecognition: taskReward,
        checklistItems: taskChecklistRaw.split('\n').map((s) => s.trim()).filter(Boolean)
      });
      setActionFeedback({
        type: 'success',
        text: taskAssigneeId ? 'Direct task assigned and contributor notified.' : 'Open bounty published to Member Opportunity Feed.'
      });
      setShowTaskForm(false);
      setTaskTitle('');
      setTaskDescription('');
      setTaskAssigneeId('');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to create task.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewingContribId || !reviewReason.trim() || isSubmitting) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('review_contribution', {
        contributionId: reviewingContribId,
        reviewerId: currentUser.id,
        decision: reviewDecision,
        reason: reviewReason
      });
      setReviewingContribId(null);
      setReviewReason('');
      setActionFeedback({ type: 'success', text: `Contribution marked as ${reviewDecision}.` });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to submit contribution review.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResolveDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvingDisputeId || !disputeResolution.trim() || isSubmitting) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('resolve_dispute', {
        disputeId: resolvingDisputeId,
        reviewerId: currentUser.id,
        decision: disputeDecision,
        contributionOutcome: disputeContributionOutcome,
        resolution: disputeResolution
      });
      setActionFeedback({
        type: 'success',
        text: lang === 'ar'
          ? `تم تسجيل قرار النزاع (${disputeDecision}) مع سجل تدقيق موثق.`
          : `Dispute marked as ${disputeDecision} with immutable audit trail.`
      });
      setResolvingDisputeId(null);
      setDisputeContributionOutcome('keep_disputed');
      setDisputeResolution('');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to resolve dispute.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAcceptOffer = async (offerId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('accept_offer', { offerId });
      setActionFeedback({ type: 'success', text: 'Offer accepted and QuestLoop deliverable task created.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to accept offer.' });
    }
  };

  const handleDeclineOffer = async (offerId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('decline_offer', { offerId, reason: 'Selected another candidate or adjusted scope.' });
      setActionFeedback({ type: 'success', text: 'Offer declined and contributor notified.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to decline offer.' });
    }
  };

  const handleCreateEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim() || !eventDate) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('create_event', {
        communityId: community.id,
        title: eventTitle,
        description: eventDescription,
        date: new Date(eventDate).toISOString(),
        location: eventLocation
      });
      setActionFeedback({ type: 'success', text: 'Community event scheduled and published.' });
      setShowEventForm(false);
      setEventTitle('');
      setEventDescription('');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to schedule event.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmAttendance = async (eventId: string, userId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('confirm_event_attendance', {
        eventId,
        userId,
        evidenceNote: `Checked in by ${currentUser.name}`
      });
      setActionFeedback({ type: 'success', text: 'Attendee check-in confirmed.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to confirm attendance.' });
    }
  };

  const handleSaveCommunityConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('update_community_config', {
        communityId: community.id,
        updates: {
          name: configName.trim() || community.name,
          description: configDesc.trim(),
          welcomeMessage: configWelcome.trim(),
          rules: configRules,
          contributionCategories: configCategories,
          settings: {
            autoAnnounceVerifiedOutcomes: autoAnnounceOutcomes,
            requireInviteCode: requireInviteCode,
            minPeerReviews: 1
          }
        }
      });
      setActionFeedback({ type: 'success', text: 'Community governance, rules, and taxonomy saved.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to save community configuration.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  // Pro Studio Handlers
  const handleCreateScheduledPost = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('create_scheduled_post', {
        communityId: community.id,
        title: schedTitle,
        message: schedMessage,
        scheduledFor: new Date(schedTime).toISOString(),
        channels: schedChannels
      });
      setSchedTitle('');
      setSchedMessage('');
      setActionFeedback({ type: 'success', text: 'Scheduled bot broadcast created.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to schedule post.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRunDueScheduledPosts = async () => {
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      const res = await callApiAction('run_scheduled_posts', { communityId: community.id });
      const processed = res?.result?.processed ?? res?.result?.processedCount ?? 0;
      const published = res?.result?.published ?? 0;
      const failed = res?.result?.failed ?? 0;
      setActionFeedback({
        type: failed > 0 && published === 0 ? 'error' : 'success',
        text:
          lang === 'ar'
            ? `تمت معالجة ${processed} منشور مجدول (${published} نُشر، ${failed} فشل).`
            : `Processed ${processed} due scheduled post(s): ${published} published, ${failed} failed.`
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to process scheduled posts.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelScheduledPost = async (postId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('cancel_scheduled_post', { postId });
      setActionFeedback({ type: 'success', text: 'Scheduled post canceled.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to cancel scheduled post.' });
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setRevealedApiKey(null);
    setIsSubmitting(true);
    try {
      const res = await callApiAction('create_api_key', {
        communityId: community.id,
        name: newApiKeyName,
        scopes: ['read', 'write', 'webhooks']
      });
      setNewApiKeyName('');
      if (res?.result?.rawKey) {
        setRevealedApiKey(res.result.rawKey);
      }
      setActionFeedback({ type: 'success', text: 'Community API key minted. Copy the secret now — it will not be shown again.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to create API key.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleRevokeApiKey = async (keyId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('revoke_api_key', { keyId });
      setActionFeedback({ type: 'success', text: 'API key revoked.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to revoke API key.' });
    }
  };

  const handleCreateOutboundWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setRevealedHookSecret(null);
    setIsSubmitting(true);
    try {
      const parsedEvents = hookEvents
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await callApiAction('create_outbound_webhook', {
        communityId: community.id,
        name: hookName,
        url: hookUrl,
        events: parsedEvents.length > 0 ? parsedEvents : ['*']
      });
      setHookName('');
      setHookUrl('');
      if (res?.result?.signingSecret) {
        setRevealedHookSecret(res.result.signingSecret);
      }
      setActionFeedback({ type: 'success', text: 'Signed outbound webhook registered. Save the signing secret securely.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to register outbound webhook.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteOutboundWebhook = async (webhookId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('delete_outbound_webhook', { webhookId });
      setActionFeedback({ type: 'success', text: 'Outbound webhook deleted.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to delete outbound webhook.' });
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('update_community_branding', {
        communityId: community.id,
        branding: {
          accentColor: brandAccent.trim(),
          logoUrl: brandLogoUrl.trim(),
          customHeaderText: brandHeaderText.trim(),
          hidePoweredByBadge: brandHideBadge
        }
      });
      setActionFeedback({ type: 'success', text: 'Custom Pro branding saved across shared pages.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to update branding.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const downloadServerCsv = (csvContent: string, filename: string) => {
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportMembersCsv = async () => {
    setActionFeedback(null);
    try {
      const data = await callApiAction('export_members_csv', { communityId: community.id });
      const res = data.result;
      if (typeof res?.csv === 'string') {
        downloadServerCsv(res.csv, res.filename || `${community.slug || community.id}-members.csv`);
      }
      setActionFeedback({
        type: 'success',
        text: lang === 'ar' ? 'تم تصدير سجل الأعضاء CSV بنجاح.' : 'Members CSV report exported cleanly.'
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to export members CSV.' });
    }
  };

  const handleExportOutcomesCsv = async () => {
    setActionFeedback(null);
    try {
      const data = await callApiAction('export_outcomes_csv', { communityId: community.id });
      const res = data.result;
      if (typeof res?.csv === 'string') {
        downloadServerCsv(res.csv, res.filename || `${community.slug || community.id}-outcomes.csv`);
      }
      setActionFeedback({
        type: 'success',
        text: lang === 'ar' ? 'تم تصدير سجل المخرجات CSV بنجاح.' : 'Outcomes CSV report exported cleanly.'
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to export outcomes CSV.' });
    }
  };

  const handleExportAuditLogs = async (format: 'json' | 'csv') => {
    setActionFeedback(null);
    try {
      const data = await callApiAction('export_audit_logs', {
        communityId: community.id,
        format
      });
      const res = data.result;
      if (format === 'csv' && typeof res?.content === 'string') {
        const blob = new Blob([res.content], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', res.filename || `${community.slug || community.id}-audit.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      } else {
        const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `${community.slug || community.id}-audit-logs.json`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
      }
      setActionFeedback({
        type: 'success',
        text: lang === 'ar' ? `تم تصدير سجل التدقيق بصيغة ${format.toUpperCase()}.` : `Audit log archive exported as ${format.toUpperCase()}.`
      });
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to export audit logs.' });
    }
  };

  // Count members belonging specifically to this community
  const communityMembersCount = communityMembers.length;

  // Filtered Members strictly isolated to this community (zero cross-tenant platform directory or email leak)
  const filteredMembers = communityMembers.filter((u) => {
    const mem = getMembershipForUser(u.id);
    const role = getEffectiveRoleForUser(u);
    const matchesSearch =
      !memberSearch.trim() ||
      u.name.toLowerCase().includes(memberSearch.toLowerCase()) ||
      (u.identities?.discordUsername || '').toLowerCase().includes(memberSearch.toLowerCase()) ||
      (u.identities?.telegramUsername || '').toLowerCase().includes(memberSearch.toLowerCase());
    if (!matchesSearch) return false;
    if (memberFilter === 'staff') return ['community_owner', 'admin', 'moderator', 'reviewer', 'task_manager'].includes(role);
    if (memberFilter === 'members') return role === 'member' || role === 'expert';
    if (memberFilter === 'linked') return Boolean(u.identities?.discordId || u.identities?.telegramId);
    if (memberFilter === 'moderated')
      return (
        mem?.moderationStatus === 'warned' ||
        mem?.moderationStatus === 'suspended' ||
        (mem?.status && mem.status !== 'verified')
      );
    return true;
  });

  const filteredAuditLogs = auditLogs.filter(
    (log) =>
      !auditSearch.trim() ||
      log.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
      log.details.toLowerCase().includes(auditSearch.toLowerCase()) ||
      log.actorId.toLowerCase().includes(auditSearch.toLowerCase())
  );

  const openBountiesCount = tasks.filter((t) => !t.assigneeId && t.status === 'todo').length;

  const activeTargetSummary =
    billingTargets.find((t) => t.scopeKey === activeScopeKey) ||
    billingTargets.find((t) => t.communityId === community.id && t.platform !== 'community') ||
    billingTargets.find((t) => t.communityId === community.id);
  const currentScopeTier = activeTargetSummary?.tier || workspaceSummary?.effectiveTier || subscription?.tier || 'free';

  const ownerTabGroups: Array<{
    groupLabel: string;
    items: Array<{ id: string; label: string; icon?: any; highlight?: 'indigo' | 'amber' }>;
  }> = [
    {
      groupLabel: lang === 'ar' ? 'العمليات والمهام' : 'Core Operations',
      items: [
        { id: 'operations', label: lang === 'ar' ? `قائمة الأولويات (${ownerActionItems.length})` : `Priority Queue (${ownerActionItems.length})` },
        { id: 'requests', label: lang === 'ar' ? `الطلبات والمهام (${requests.length}/${openBountiesCount})` : `Requests & Bounties (${requests.length}/${openBountiesCount})` },
        { id: 'reviews', label: lang === 'ar' ? `المراجعات (${pendingContributions.length})` : `Reviews (${pendingContributions.length})` },
        { id: 'announcements', label: lang === 'ar' ? `البث والإعلانات (${announcements.length})` : `Broadcasts (${announcements.length})`, icon: Megaphone }
      ]
    },
    {
      groupLabel: lang === 'ar' ? 'الحوكمة والأعضاء' : 'Safety, Members & Rules',
      items: [
        { id: 'disputes', label: lang === 'ar' ? `نزاعات الحماية (${openDisputes.length})` : `Shield Disputes (${openDisputes.length})` },
        { id: 'events', label: lang === 'ar' ? `الفعاليات (${events.length})` : `Events (${events.length})`, icon: Calendar },
        { id: 'roles', label: lang === 'ar' ? `الأعضاء والدعوات (${communityMembersCount})` : `Members & Invites (${communityMembersCount})` },
        { id: 'config', label: lang === 'ar' ? 'القوانين وتجربة المجتمع' : 'Rules, Experience & Gamification' }
      ]
    },
    {
      groupLabel: lang === 'ar' ? 'البوتات والتدقيق والاحترافية' : 'Bots, Audit & Studio',
      items: [
        { id: 'connect', label: lang === 'ar' ? 'بوتات Discord و Telegram' : 'Discord & Telegram Bots', icon: Bot, highlight: 'indigo' },
        { id: 'audit', label: lang === 'ar' ? 'السجل والتصدير' : 'Audit & Export' },
        { id: 'pro_studio', label: lang === 'ar' ? 'استوديو Pro' : 'Pro Studio', icon: Sparkles, highlight: 'indigo' }
      ]
    }
  ];

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Workspace Header & Multi-Server / Multi-Group Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-400">
              {lang === 'ar' ? 'مساحة مدير المجموعة والخادم' : 'Community & Server Owner Workspace'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-xs text-slate-300 font-mono">
              {activeTargetSummary ? `${activeTargetSummary.platform.toUpperCase()}: ${activeTargetSummary.label}` : community.name}
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-mono font-bold ${
                currentScopeTier === 'pro'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
              }`}
            >
              {currentScopeTier === 'pro' ? 'PRO' : 'FREE $0'}
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            {lang === 'ar' ? 'مركز عمليات وإدارة المجتمع' : 'Community Operations & Governance Center'}
          </h2>
        </div>

        {/* Owner Scope Switcher + Quick Role Switch */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {(billingTargets.length > 1 || ownedCommunities.length > 1) && (onSelectScope || onSelectCommunity) && (
            <div className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs">
              <Layers className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
              <select
                aria-label={lang === 'ar' ? 'تبديل الخادم أو المجموعة المملوكة' : 'Switch owned server or group'}
                value={activeScopeKey || (activeTargetSummary ? activeTargetSummary.scopeKey : `community:${community.id}`)}
                onChange={(e) => {
                  const sk = e.target.value;
                  const target = billingTargets.find((t) => t.scopeKey === sk);
                  if (target && onSelectScope) {
                    onSelectScope(target.communityId, target.scopeKey);
                  } else {
                    const commId = sk.startsWith('community:') ? sk.slice('community:'.length) : community.id;
                    if (onSelectScope) onSelectScope(commId, '');
                    else onSelectCommunity?.(commId);
                  }
                }}
                className="bg-transparent text-xs font-medium text-white focus:outline-none max-w-[220px]"
              >
                {billingTargets.length > 0
                  ? billingTargets.map((t) => (
                      <option key={t.scopeKey} value={t.scopeKey} className="bg-slate-950 text-white">
                        {t.platform === 'discord' ? 'Discord: ' : t.platform === 'telegram' ? 'Telegram: ' : 'Community: '}
                        {t.label} ({t.tier === 'pro' ? 'PRO' : 'FREE'})
                      </option>
                    ))
                  : ownedCommunities.map((oc) => (
                      <option key={oc.id} value={`community:${oc.id}`} className="bg-slate-950 text-white">
                        {oc.name}
                      </option>
                    ))}
              </select>
            </div>
          )}

          {onSwitchToMemberSpace && (
            <button
              type="button"
              onClick={onSwitchToMemberSpace}
              className="flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1.5 text-xs font-semibold text-indigo-300 transition-colors whitespace-nowrap"
            >
              <UserCheck className="h-3.5 w-3.5" />
              <span>{lang === 'ar' ? 'الانتقال لمساحة العضو' : 'Switch to Member Space'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Organized Owner Workspace Sub-Navigation Groups */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2.5 border-b border-slate-800/80 pb-3">
        {ownerTabGroups.map((group) => (
          <div
            key={group.groupLabel}
            className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-2 space-y-1.5"
          >
            <div className="px-1.5 text-[10px] font-mono uppercase tracking-wider text-slate-500">
              {group.groupLabel}
            </div>
            <div className="flex flex-wrap gap-1 text-xs font-medium text-slate-400">
              {group.items.map((tab) => {
                const Icon = tab.icon;
                const active = activeSection === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveSection(tab.id as any)}
                    className={`px-2.5 py-1.5 rounded-md whitespace-nowrap transition-colors flex items-center gap-1.5 ${
                      active
                        ? tab.highlight === 'amber'
                          ? 'bg-amber-500/20 text-amber-300 font-bold border border-amber-500/40'
                          : 'bg-indigo-600/25 text-indigo-300 font-bold border border-indigo-500/40'
                        : 'hover:text-slate-200 hover:bg-slate-800/60'
                    }`}
                  >
                    {Icon && <Icon className="h-3.5 w-3.5 shrink-0" />}
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {actionFeedback && (
        <div
          className={`rounded-xl border p-3 text-xs flex items-center justify-between gap-2 ${
            actionFeedback.type === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
              : 'border-rose-500/40 bg-rose-950/40 text-rose-300'
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-400 hover:text-white px-1"
          >
            ✕
          </button>
        </div>
      )}

      {isOwnerOrAdmin &&
        (workspaceSummary?.mamLimitReached || workspaceSummary?.mamWarningReached || workspaceSummary?.overFreeCap?.any) && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              {workspaceSummary.mamLimitReached
                ? lang === 'ar'
                  ? `تم بلوغ حد الأعضاء النشطين شهرياً (${workspaceSummary.mamUsed}/${workspaceSummary.mamLimit}). قم بالترقية إلى Pro لزيادة السعة.`
                  : `Workspace Monthly Active Members cap reached (${workspaceSummary.mamUsed}/${workspaceSummary.mamLimit}). Upgrade to Pro to expand capacity.`
                : workspaceSummary.overFreeCap?.any
                  ? lang === 'ar'
                    ? 'مساحة العمل تتجاوز حدود الباقة المجانية — تم إيقاف الاتصالات الإضافية بأمان حتى الترقية أو التبديل.'
                    : 'Workspace exceeds Free plan caps — extra connections are paused safely until upgraded or switched.'
                  : lang === 'ar'
                    ? `مساحة العمل تقترب من حد الأعضاء النشطين (${workspaceSummary.mamUsed}/${workspaceSummary.mamLimit} · ${workspaceSummary.mamPercentage}%).`
                    : `Workspace approaching MAM limit (${workspaceSummary.mamUsed}/${workspaceSummary.mamLimit} · ${workspaceSummary.mamPercentage}%).`}
            </span>
            {onOpenBilling && (
              <button
                type="button"
                onClick={onOpenBilling}
                className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 shrink-0"
              >
                {lang === 'ar' ? 'عرض الخطط والحدود' : 'View Plans & Limits'}
              </button>
            )}
          </div>
        )}

      {/* SECTION: CONNECT YOUR COMMUNITY */}
      {activeSection === 'connect' && (
        <CommunityConnectionCenter
          community={community}
          currentUser={currentUser}
          currentUserRole={currentUserRole}
          workspaceSummary={workspaceSummary}
          billingTargets={billingTargets}
          activeScopeKey={activeScopeKey}
          onSelectScope={onSelectScope}
          ownedCommunities={ownedCommunities}
          lang={lang}
          onRefresh={onRefresh}
        />
      )}

      {/* SECTION 1: OPERATIONS CENTER PRIORITY QUEUE */}
      {activeSection === 'operations' && (
        <div className="space-y-6">
          {/* Interactive KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: lang === 'ar' ? 'الأعضاء النشطون' : 'Active Members', value: communityMembersCount, tone: 'text-white', onClick: () => setActiveSection('roles') },
              { label: lang === 'ar' ? 'عروض معلقة' : 'Pending Offers', value: pendingOffers.length, tone: pendingOffers.length > 0 ? 'text-amber-300' : 'text-white', onClick: () => setActiveSection('requests') },
              { label: lang === 'ar' ? 'بانتظار المراجعة' : 'Review Backlog', value: pendingContributions.length, tone: pendingContributions.length > 0 ? 'text-indigo-300' : 'text-white', onClick: () => setActiveSection('reviews') },
              { label: lang === 'ar' ? 'النزاعات المفتوحة' : 'Open Disputes', value: openDisputes.length, tone: openDisputes.length > 0 ? 'text-rose-400' : 'text-emerald-400', onClick: () => setActiveSection('disputes') },
              { label: lang === 'ar' ? 'الروابط النشطة' : 'Active Links', value: links.filter(l => !l.isRevoked).length, tone: 'text-emerald-300', onClick: () => onSelectTab('links') }
            ].map((stat, idx) => (
              <button
                key={idx}
                type="button"
                onClick={stat.onClick}
                className="text-start rounded-xl border border-slate-800 bg-slate-900/50 hover:border-indigo-500/40 hover:bg-slate-900/80 p-3.5 transition-colors cursor-pointer"
              >
                <div className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">{stat.label}</div>
                <div className={`text-xl font-bold tabular-nums mt-1 ${stat.tone}`}>{stat.value}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-slate-800 bg-slate-900/35 px-3.5 py-2.5 text-xs">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              {lang === 'ar' ? 'وحدات المجتمع المتقدمة:' : 'Community Modules:'}
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { tab: 'tasks', label: lang === 'ar' ? 'مهام QuestLoop' : 'QuestLoop Tasks' },
                { tab: 'trust', label: lang === 'ar' ? 'سجل المساهمات والثقة' : 'Ledger & TrustGraph' },
                { tab: 'polls', label: lang === 'ar' ? 'التصويت والوعود' : 'Polls & Decisions' },
                { tab: 'knowledge', label: lang === 'ar' ? 'قاعدة المعرفة' : 'Knowledge Base' },
                { tab: 'analytics', label: lang === 'ar' ? 'التحليلات' : 'Analytics' },
                { tab: 'requests', label: lang === 'ar' ? 'الطلبات والعروض' : 'NeedSignal & Offers' }
              ].map((m) => (
                <button
                  key={m.tab}
                  type="button"
                  onClick={() => onSelectTab(m.tab)}
                  className="rounded-md border border-slate-700/80 bg-slate-950/70 px-2.5 py-1 text-[11px] font-semibold text-slate-300 hover:border-indigo-500/50 hover:text-indigo-200 transition-colors"
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <GrowthKitCard
            community={community}
            lang={lang}
            verifiedOutcomesCount={contributions.filter((c) => c.reviewStatus === 'verified').length}
            compact
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              {lang === 'ar'
                ? 'إجراءات عاجلة تتطلب قرار المالك أو المراجعة أو فض النزاعات.'
                : 'Urgent community actions requiring owner decision, review, or dispute resolution.'}
            </p>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveSection('announcements')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-3 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20 whitespace-nowrap transition-colors"
              >
                <Megaphone className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'إرسال إعلان' : 'Send Announcement'}</span>
              </button>
              <button
                type="button"
                onClick={() => { setActiveSection('requests'); setShowTaskForm(true); }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'مهمة / مكافأة جديدة' : 'New Task / Bounty'}</span>
              </button>
            </div>
          </div>

          {ownerActionItems.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-12 text-center space-y-2">
              <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">
                {lang === 'ar' ? 'قائمة العمليات مكتملة' : 'Operations Queue Clear'}
              </h3>
              <p className="text-xs text-slate-400">
                {lang === 'ar'
                  ? 'تمت معالجة جميع الطلبات والعروض والمساهمات والنزاعات الحالية.'
                  : 'All requests, offers, contributions, and disputes are currently resolved.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40 overflow-hidden">
              {ownerActionItems.map((item) => (
                <div
                  key={item.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-900/60 transition-colors"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold ${
                          item.priority === 'urgent'
                            ? 'bg-rose-950 text-rose-300 border border-rose-800/60'
                            : item.priority === 'high'
                            ? 'bg-amber-950 text-amber-300 border border-amber-800/60'
                            : 'bg-slate-800 text-slate-300'
                        }`}
                      >
                        {item.priority}
                      </span>
                      <h4 className="text-xs font-bold text-white">{item.title}</h4>
                    </div>
                    <p className="text-xs text-slate-400">{item.description}</p>
                  </div>

                  <div className="shrink-0 flex items-center gap-2">
                    {item.category === 'review' && (
                      <button
                        onClick={() => {
                          setReviewingContribId(item.targetId);
                          setActiveSection('reviews');
                        }}
                        className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'تدقيق المساهمة' : 'Perform Audit'}</span>
                      </button>
                    )}
                    {item.category === 'offer' && (
                      <button
                        onClick={() => setActiveSection('requests')}
                        className="flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'فرز العرض' : 'Triage Offer'}</span>
                      </button>
                    )}
                    {item.category === 'dispute' && (
                      <button
                        onClick={() => {
                          setResolvingDisputeId(item.targetId);
                          setActiveSection('disputes');
                        }}
                        className="flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 whitespace-nowrap"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        <span>{lang === 'ar' ? 'فصل النزاع' : 'Adjudicate'}</span>
                      </button>
                    )}
                    {item.category === 'task' && (
                      <button
                        onClick={() => onSelectTab('tasks')}
                        className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700 whitespace-nowrap"
                      >
                        <span>{lang === 'ar' ? 'عرض المهمة' : 'View Task'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION: ANNOUNCEMENTS & MULTI-CHANNEL BROADCASTS */}
      {activeSection === 'announcements' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handlePublishAnnouncement} className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-4 h-fit">
            <div className="flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-indigo-400" />
              <h3 className="text-sm font-bold text-white">
                {lang === 'ar' ? 'بث إعلان مجتمعي متعدد القنوات' : 'Broadcast Community Announcement'}
              </h3>
            </div>
            <p className="text-xs text-slate-400">
              {lang === 'ar'
                ? 'انشر التحديثات في نفس الوقت لصندوق الوارد داخل المنصة وقناة Discord ومجموعة Telegram المرتبطة.'
                : "Publish updates simultaneously to members' In-App Inbox, linked Discord channel, and Telegram group."}
            </p>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1">
                {lang === 'ar' ? 'عنوان الإعلان' : 'Announcement Title'}
              </label>
              <input
                type="text"
                required
                value={annTitle}
                onChange={(e) => setAnnTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: جلسة فرز المهام الأسبوعية...' : 'e.g., Weekly Bounty Triage Live in 30m'}
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">{lang === 'ar' ? 'التصنيف' : 'Category'}</label>
                <select
                  value={annCategory}
                  onChange={(e) => setAnnCategory(e.target.value as any)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="update">{lang === 'ar' ? 'تحديث عام' : 'General Update'}</option>
                  <option value="urgent">{lang === 'ar' ? 'تنبيه عاجل' : 'Urgent Notice'}</option>
                  <option value="bounty">{lang === 'ar' ? 'تنبيه مكافأة جديدة' : 'New Bounty Alert'}</option>
                  <option value="event">{lang === 'ar' ? 'تذكير بفعالية' : 'Event Reminder'}</option>
                </select>
              </div>
              <div className="flex items-end pb-1">
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={annPinned}
                    onChange={(e) => setAnnPinned(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900"
                  />
                  <span>{lang === 'ar' ? 'تثبيت في أعلى القائمة' : 'Pin to top of Feed'}</span>
                </label>
              </div>
            </div>

            <div>
              <label className="text-[11px] text-slate-300 block mb-1">{lang === 'ar' ? 'نص الرسالة' : 'Message Body'}</label>
              <textarea
                required
                rows={4}
                value={annMessage}
                onChange={(e) => setAnnMessage(e.target.value)}
                placeholder={lang === 'ar' ? 'اكتب التعليمات أو الروابط أو المواعيد النهائية...' : 'Write clear instructions, links, or deadlines...'}
                className="w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-xs text-white"
              />
            </div>

            <div className="space-y-2 border-t border-slate-800 pt-3">
              <span className="text-[11px] font-mono uppercase text-slate-400 block">
                {lang === 'ar' ? 'قنوات الإرسال المستهدفة' : 'Target Delivery Channels'}
              </span>
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>{lang === 'ar' ? 'صندوق الوارد والإشعارات داخل المنصة' : 'In-App Member Inbox & Notifications'}</span>
                <input
                  type="checkbox"
                  checked={annChannels.inApp}
                  onChange={(e) => setAnnChannels((p) => ({ ...p, inApp: e.target.checked }))}
                />
              </label>
              <label className={`flex items-center justify-between text-xs ${community.discordConfig?.connected ? 'text-slate-300 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}`}>
                <span>
                  {lang === 'ar' ? 'قناة Discord' : 'Discord Channel'} ({community.discordConfig?.connected ? `#${community.discordConfig.channelId || 'linked'}` : (lang === 'ar' ? 'غير مربوطة' : 'Not linked')})
                </span>
                <input
                  type="checkbox"
                  disabled={!community.discordConfig?.connected}
                  checked={annChannels.discord && Boolean(community.discordConfig?.connected)}
                  onChange={(e) => setAnnChannels((p) => ({ ...p, discord: e.target.checked }))}
                />
              </label>
              <label className={`flex items-center justify-between text-xs ${community.telegramConfig?.connected ? 'text-slate-300 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}`}>
                <span>
                  {lang === 'ar' ? 'مجموعة Telegram' : 'Telegram Group'} ({community.telegramConfig?.connected ? community.telegramConfig.groupTitle : (lang === 'ar' ? 'غير مربوطة' : 'Not linked')})
                </span>
                <input
                  type="checkbox"
                  disabled={!community.telegramConfig?.connected}
                  checked={annChannels.telegram && Boolean(community.telegramConfig?.connected)}
                  onChange={(e) => setAnnChannels((p) => ({ ...p, telegram: e.target.checked }))}
                />
              </label>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{isSubmitting ? (lang === 'ar' ? 'جاري النشر...' : 'Broadcasting...') : (lang === 'ar' ? 'نشر الإعلان' : 'Publish Announcement')}</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <h3 className="text-sm font-bold text-white">
              {lang === 'ar' ? `الإعلانات المنشورة (${announcements.length})` : `Published Announcements (${announcements.length})`}
            </h3>
            {announcements.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/30 p-10 text-center text-xs text-slate-400">
                {lang === 'ar' ? `لا توجد إعلانات منشورة في ${community.name} بعد.` : `No announcements broadcast in ${community.name} yet.`}
              </div>
            ) : (
              announcements.map((ann) => (
                <div key={ann.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {ann.pinned && <Pin className="h-3.5 w-3.5 text-amber-400" />}
                        <span className="text-xs font-bold text-white">{ann.title}</span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {ann.category}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">{ann.message}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleTogglePinAnnouncement(ann.id)}
                      className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white shrink-0"
                    >
                      {ann.pinned ? (lang === 'ar' ? 'إلغاء التثبيت' : 'Unpin') : (lang === 'ar' ? 'تثبيت' : 'Pin')}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-[11px] font-mono text-slate-400">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>In-App: {ann.deliveryStatus.inApp}</span>
                      <span>·</span>
                      <span>Discord: {ann.deliveryStatus.discord}</span>
                      <span>·</span>
                      <span>Telegram: {ann.deliveryStatus.telegram}</span>
                    </div>
                    <span>{new Date(ann.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: REQUEST PIPELINE, OFFERS TRIAGE & BOUNTY PUBLISHER */}
      {activeSection === 'requests' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white">
                {lang === 'ar' ? 'الطلبات والعروض والمكافآت المباشرة' : 'Requests, Offers & Direct Bounties'}
              </h3>
              <p className="text-xs text-slate-400">
                {lang === 'ar'
                  ? 'انشر مكافآت مفتوحة قابلة للمطالبة أو أسند مهاماً مباشرة أو افرز عروض الأعضاء المعلقة.'
                  : 'Publish claimable open bounties, assign tasks directly, or triage pending member offers.'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowTaskForm((p) => !p)}
                className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>
                  {showTaskForm
                    ? (lang === 'ar' ? 'إغلاق نموذج المهمة' : 'Close Bounty Form')
                    : (lang === 'ar' ? 'نشر مهمة / مكافأة مباشرة' : 'Publish Direct Task / Bounty')}
                </span>
              </button>
              <button
                onClick={() => onSelectTab('requests')}
                className="text-xs font-medium text-indigo-400 hover:text-indigo-300 flex items-center gap-1 whitespace-nowrap"
              >
                <span>{lang === 'ar' ? 'وحدة الطلبات NeedSignal' : 'NeedSignal Studio'}</span>
                <ArrowRight className="h-3 w-3 rtl:rotate-180" />
              </button>
            </div>
          </div>

          {showTaskForm && (
            <form onSubmit={handleCreateDirectTask} className="rounded-xl border border-indigo-500/40 bg-indigo-950/20 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ListTodo className="h-4 w-4 text-indigo-400" />
                <h4 className="text-xs font-bold text-white">
                  {lang === 'ar' ? 'إنشاء مهمة مباشرة أو مكافأة مفتوحة' : 'Create Direct Task or Open Claimable Bounty'}
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {lang === 'ar' ? 'عنوان المهمة / المكافأة' : 'Task / Bounty Title'}
                  </label>
                  <input
                    type="text"
                    required
                    value={taskTitle}
                    onChange={(e) => setTaskTitle(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: مراجعة توثيق التحقق...' : 'e.g., Audit Discord webhook signature verification'}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {lang === 'ar' ? 'المُكلّف (اتركه فارغاً لمكافأة مفتوحة)' : 'Assignee (leave blank for Open Claimable Bounty)'}
                  </label>
                  <select
                    value={taskAssigneeId}
                    onChange={(e) => setTaskAssigneeId(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="">{lang === 'ar' ? 'مكافأة مفتوحة (متاحة لأي عضو)' : 'Open Bounty (Any Member Can Claim)'}</option>
                    {communityMembers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                        {formatSocialHandle(u.identities?.discordUsername)
                          ? ` (${formatSocialHandle(u.identities?.discordUsername)})`
                          : formatSocialHandle(u.identities?.telegramUsername)
                            ? ` (${formatSocialHandle(u.identities?.telegramUsername)})`
                            : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">{lang === 'ar' ? 'الوصف والنطاق' : 'Description & Scope'}</label>
                <textarea
                  rows={2}
                  value={taskDescription}
                  onChange={(e) => setTaskDescription(e.target.value)}
                  placeholder={lang === 'ar' ? 'اشرح المخرجات المطلوبة والسياق...' : 'Explain deliverables and context...'}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">{lang === 'ar' ? 'الموعد النهائي' : 'Deadline'}</label>
                  <input
                    type="date"
                    value={taskDeadline}
                    onChange={(e) => setTaskDeadline(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">{lang === 'ar' ? 'التقدير / المكافأة' : 'Recognition / Bounty Reward'}</label>
                  <input
                    type="text"
                    value={taskReward}
                    onChange={(e) => setTaskReward(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {lang === 'ar' ? 'قائمة المراحل (سطر لكل مرحلة)' : 'Checklist Milestones (one per line)'}
                </label>
                <textarea
                  rows={2}
                  value={taskChecklistRaw}
                  onChange={(e) => setTaskChecklistRaw(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white font-mono"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTaskForm(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  {isSubmitting ? (lang === 'ar' ? 'جاري النشر...' : 'Publishing...') : (lang === 'ar' ? 'نشر المهمة' : 'Publish Task')}
                </button>
              </div>
            </form>
          )}

          {/* Pending Offers Inline Triage */}
          {pendingOffers.length > 0 && (
            <div className="rounded-xl border border-amber-800/50 bg-amber-950/15 p-4 space-y-3">
              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                {lang === 'ar'
                  ? `عروض المساعدة بانتظار القرار (${pendingOffers.length})`
                  : `Pending Assistance Offers Awaiting Decision (${pendingOffers.length})`}
              </h4>
              <div className="space-y-2">
                {pendingOffers.map((off) => {
                  const req = requests.find((r) => r.id === off.requestId);
                  const member = users.find((u) => u.id === off.memberId);
                  return (
                    <div key={off.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-xs font-semibold text-white">
                          {lang === 'ar'
                            ? `${member?.name || off.memberId} عرض ${off.estimatedHours} ساعة على "${req?.title || off.requestId}"`
                            : `${member?.name || off.memberId} offered ${off.estimatedHours}h on “${req?.title || off.requestId}”`}
                        </div>
                        <p className="text-xs text-slate-400">{off.proposedHelp}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => handleAcceptOffer(off.id)}
                          className="rounded-md bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                        >
                          {lang === 'ar' ? 'قبول وإسناد' : 'Accept & Assign'}
                        </button>
                        <button
                          onClick={() => handleDeclineOffer(off.id)}
                          className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-slate-300 hover:text-white whitespace-nowrap"
                        >
                          {lang === 'ar' ? 'رفض' : 'Decline'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-3">
            {requests.map((r) => {
              const reqOffers = offers.filter((o) => o.requestId === r.id);
              return (
                <div key={r.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">{r.title}</span>
                    <span className="text-[11px] font-mono capitalize px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                      {r.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 line-clamp-2">{r.description}</p>
                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-800/80">
                    <span>
                      {lang === 'ar' ? 'الأولوية:' : 'Priority:'} {r.priority} · {lang === 'ar' ? 'المهارات:' : 'Skills:'} {r.skillsRequired.join(', ')}
                    </span>
                    <span className="text-indigo-400 font-mono tabular-nums">
                      {lang === 'ar' ? `${reqOffers.length} عرض` : `${reqOffers.length} offer(s)`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* SECTION 3: CONTRIBUTION REVIEWS */}
      {activeSection === 'reviews' && (
        <div className="space-y-4">
          {reviewingContribId && (
            <form onSubmit={handleReviewContribution} className="rounded-xl border border-indigo-600/60 bg-indigo-950/20 p-5 space-y-4">
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-indigo-400" />
                <span>{lang === 'ar' ? 'تدقيق مراجعة المساهمة وتوثيقها' : 'Auditing Contribution Review & Verification'}</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Decision</label>
                  <select
                    value={reviewDecision}
                    onChange={(e) => setReviewDecision(e.target.value as any)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white capitalize"
                  >
                    <option value="verified">Verified (Approved with dual signoff)</option>
                    <option value="revision_requested">Request Revision (More evidence needed)</option>
                    <option value="rejected">Rejected (Insufficient evidence)</option>
                    <option value="disputed">Disputed (Contested claims)</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Reviewer Identity</label>
                  <input
                    type="text"
                    disabled
                    value={`${currentUser.name} (${currentUser.id})`}
                    className="w-full rounded-md border border-slate-700 bg-slate-900/60 px-2.5 py-1.5 text-xs text-slate-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  Mandatory Audit Rationale <span className="text-rose-400">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder="Detail the evidence verified, git commit or deliverables inspected..."
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewingContribId(null)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isSubmitting ? 'Submitting...' : 'Confirm Official Review Decision'}
                </button>
              </div>
            </form>
          )}

          <div className="space-y-3">
            {contributions.map((cnt) => (
              <div key={cnt.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white">{cnt.title}</span>
                  <span
                    className={`text-[11px] font-mono capitalize px-2 py-0.5 rounded ${
                      cnt.reviewStatus === 'verified'
                        ? 'bg-emerald-950 text-emerald-300'
                        : cnt.reviewStatus === 'disputed'
                        ? 'bg-rose-950 text-rose-300'
                        : 'bg-amber-950 text-amber-300'
                    }`}
                  >
                    {cnt.reviewStatus}
                  </span>
                </div>
                <p className="text-xs text-slate-300">{cnt.description}</p>
                {cnt.evidence.length > 0 && (
                  <div className="flex gap-2 text-xs">
                    <span className="text-slate-500">Evidence:</span>
                    <a
                      href={cnt.evidence[0].url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-indigo-400 hover:text-indigo-300 underline truncate"
                    >
                      {cnt.evidence[0].url}
                    </a>
                  </div>
                )}
                {(cnt.reviewStatus === 'pending' || cnt.reviewStatus === 'disputed') && (
                  <div className="flex justify-end pt-2 border-t border-slate-800">
                    <button
                      onClick={() => setReviewingContribId(cnt.id)}
                      className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      Audit & Verify
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION 4: COMMUNITY SHIELD DISPUTES (INTERACTIVE RESOLUTION) */}
      {activeSection === 'disputes' && (
        <div className="space-y-4">
          {entitlements && !entitlements.communityShieldAdvanced && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-200">
              <span>
                {lang === 'ar'
                  ? 'الإشراف الأساسي للأمان (التنبيهات، التعليق، الإزالة، رفع النزاعات) متاح على الباقة المجانية. الفصل الرسمي للنزاعات والاستئناف يتطلب باقة Community Pro.'
                  : 'Essential safety moderation (warnings, suspensions, removals, dispute filing) remains active on Free. Formal Shield Tribunal adjudication and appeals require Community Pro.'}
              </span>
              {onOpenBilling && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 shrink-0"
                >
                  {lang === 'ar' ? 'عرض باقة Pro' : 'View Pro Plan'}
                </button>
              )}
            </div>
          )}
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-400">
              {lang === 'ar'
                ? 'الفصل في المخرجات المتنازع عليها بسجل تدقيق غير قابل للتعديل وملاحظات حكم رسمية.'
                : 'Adjudicate contested deliverables with immutable audit trails and formal resolution notes.'}
            </p>
            <button
              onClick={() => onSelectTab('trust')}
              className="text-xs font-medium text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
            >
              <span>{lang === 'ar' ? 'فتح سجل الثقة' : 'Open TrustGraph'}</span>
              <ArrowRight className="h-3 w-3 rtl:rotate-180" />
            </button>
          </div>

          {resolvingDisputeId && (
            <form onSubmit={handleResolveDispute} className="rounded-xl border border-rose-600/50 bg-rose-950/20 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-rose-400" />
                <h4 className="text-xs font-bold text-white">
                  {lang === 'ar' ? 'الفصل في نزاعات درع المجتمع' : 'Community Shield Dispute Adjudication'}
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {lang === 'ar' ? 'حالة النزاع' : 'Adjudication Status'}
                  </label>
                  <select
                    value={disputeDecision}
                    onChange={(e) => setDisputeDecision(e.target.value as any)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="resolved">{lang === 'ar' ? 'محسوم (قرار ملزم)' : 'Resolved (Binding Decision)'}</option>
                    <option value="appealed">{lang === 'ar' ? 'تصعيد / استئناف' : 'Escalated / Appealed'}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {lang === 'ar' ? 'قرار المساهمة المرتبطة' : 'Contribution Outcome'}
                  </label>
                  <select
                    value={disputeContributionOutcome}
                    onChange={(e) => setDisputeContributionOutcome(e.target.value as any)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="keep_disputed">{lang === 'ar' ? 'إبقاء الحالة متنازع عليها' : 'Keep Disputed'}</option>
                    <option value="verified">{lang === 'ar' ? 'اعتماد وتوثيق المساهمة' : 'Verify Contribution'}</option>
                    <option value="rejected">{lang === 'ar' ? 'رفض المساهمة' : 'Reject Contribution'}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {lang === 'ar' ? 'مسؤول الفصل' : 'Adjudicating Officer'}
                  </label>
                  <input
                    type="text"
                    disabled
                    value={currentUser.name}
                    className="w-full rounded-md border border-slate-700 bg-slate-900/60 px-2.5 py-1.5 text-xs text-slate-400"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {lang === 'ar' ? 'ملاحظات الحكم الرسمية' : 'Formal Resolution Notes'}
                </label>
                <textarea
                  required
                  rows={3}
                  value={disputeResolution}
                  onChange={(e) => setDisputeResolution(e.target.value)}
                  placeholder={lang === 'ar' ? 'وثّق الأدلة التي تم فحصها والنتيجة النهائية...' : 'Document verified evidence, findings, and outcome...'}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResolvingDisputeId(null)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {lang === 'ar' ? 'تسجيل الحكم الرسمي' : 'Record Official Ruling'}
                </button>
              </div>
            </form>
          )}

          {disputes.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-8 text-center text-xs text-slate-400">
              {lang === 'ar' ? 'لا توجد نزاعات نشطة. جميع مخرجات المجتمع موثقة دون اعتراض.' : 'Zero active disputes. All community outcomes are uncontested.'}
            </div>
          ) : (
            disputes.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    {lang === 'ar' ? `نزاع على المساهمة ${d.contributionId}` : `Dispute on Contribution ${d.contributionId}`}
                  </span>
                  <span
                    className={`text-[11px] font-mono px-2 py-0.5 rounded capitalize ${
                      d.status === 'resolved'
                        ? 'bg-emerald-950 text-emerald-300'
                        : 'bg-rose-950 text-rose-300'
                    }`}
                  >
                    {d.status}
                  </span>
                </div>
                <p className="text-xs text-slate-300">{d.reason}</p>
                {d.resolutionNotes && (
                  <div className="rounded-lg border border-emerald-800/40 bg-emerald-950/20 p-3 text-xs text-emerald-200">
                    <span className="font-semibold">{lang === 'ar' ? 'القرار:' : 'Resolution:'}</span> {d.resolutionNotes}
                  </div>
                )}
                {d.auditTrail && d.auditTrail.length > 0 && (
                  <div className="space-y-1 pt-2 border-t border-slate-800/80">
                    <span className="text-[10px] font-mono uppercase text-slate-500 block">
                      {lang === 'ar' ? 'سجل التدقيق' : 'Audit Trail'}
                    </span>
                    {d.auditTrail.map((entry, idx) => (
                      <div key={idx} className="text-[11px] text-slate-400 font-mono flex items-center justify-between">
                        <span>{entry.action} ({entry.actorId})</span>
                        <span>{new Date(entry.timestamp).toLocaleDateString()}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-[11px] text-slate-500">
                  <span>{lang === 'ar' ? `رُفع بواسطة ${d.filedById} في` : `Filed by ${d.filedById} on`} {new Date(d.createdAt).toLocaleDateString()}</span>
                  {d.status !== 'resolved' && (
                    <button
                      onClick={() => setResolvingDisputeId(d.id)}
                      className="rounded-md bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      {lang === 'ar' ? 'حسم النزاع' : 'Resolve Dispute'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SECTION: EVENTS & ATTENDANCE CHECK-IN */}
      {activeSection === 'events' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-white">
                {lang === 'ar' ? 'فعاليات المجتمع وتوثيق الحضور' : 'Community Events & Verified Attendance'}
              </h3>
              <p className="text-xs text-slate-400">
                {lang === 'ar' ? 'جدول لقاءات Discord وورش العمل ووثّق حضور الأعضاء.' : 'Schedule Discord stages, workshops, or sprints and verify member attendance.'}
              </p>
            </div>
            <button
              onClick={() => setShowEventForm((p) => !p)}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showEventForm ? (lang === 'ar' ? 'إغلاق النموذج' : 'Close Form') : (lang === 'ar' ? 'جدولة فعالية' : 'Schedule Event')}</span>
            </button>
          </div>

          {showEventForm && (
            <form onSubmit={handleCreateEvent} className="rounded-xl border border-indigo-500/40 bg-indigo-950/20 p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Event Title</label>
                  <input
                    type="text"
                    required
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    placeholder="e.g., Community Townhall & Release Demo"
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Location / Channel</label>
                <input
                  type="text"
                  required
                  value={eventLocation}
                  onChange={(e) => setEventLocation(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Agenda / Description</label>
                <textarea
                  rows={2}
                  value={eventDescription}
                  onChange={(e) => setEventDescription(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowEventForm(false)} className="px-3 py-1.5 text-xs text-slate-400">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500">
                  Publish Event
                </button>
              </div>
            </form>
          )}

          {events.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-10 text-center text-xs text-slate-400">
              No events scheduled in {community.name} yet.
            </div>
          ) : (
            <div className="space-y-4">
              {events.map((evt) => (
                <div key={evt.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h4 className="text-sm font-bold text-white">{evt.title}</h4>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 mt-1">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3 text-indigo-400" />
                          {new Date(evt.date).toLocaleString()}
                        </span>
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-emerald-400" />
                          {evt.location}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                      <span className="rounded bg-indigo-950 px-2.5 py-1 text-indigo-300 border border-indigo-800/50">
                        {evt.rsvps.length} RSVPs
                      </span>
                      <span className="rounded bg-emerald-950 px-2.5 py-1 text-emerald-300 border border-emerald-800/50">
                        {evt.confirmedAttendees.length} Checked In
                      </span>
                    </div>
                  </div>
                  {evt.description && <p className="text-xs text-slate-300">{evt.description}</p>}

                  {evt.rsvps.length > 0 && (
                    <div className="pt-3 border-t border-slate-800/80 space-y-2">
                      <span className="text-[11px] font-mono uppercase text-slate-400 block">RSVP Roster & Check-In</span>
                      <div className="flex flex-wrap gap-2">
                        {evt.rsvps.map((r) => {
                          const attendee = users.find((u) => u.id === r.userId);
                          const isCheckedIn = evt.confirmedAttendees.some((a) => a.userId === r.userId);
                          return (
                            <div
                              key={r.userId}
                              className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs"
                            >
                              <span className="text-slate-200">{attendee?.name || r.userId}</span>
                              {isCheckedIn ? (
                                <span className="text-[10px] font-mono text-emerald-400 flex items-center gap-1">
                                  <CheckCircle2 className="h-3 w-3" /> Verified
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleConfirmAttendance(evt.id, r.userId)}
                                  className="text-[10px] font-mono bg-indigo-600 hover:bg-indigo-500 text-white px-2 py-0.5 rounded"
                                >
                                  Check In
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SECTION 5: MEMBER DIRECTORY, ROLES, MODERATION & INVITES */}
      {activeSection === 'roles' && (
        <div className="space-y-6">
          {/* Role Assignment */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Assign Granular Community Role
            </h3>
            {roleError && (
              <div className="rounded-lg bg-rose-950/40 border border-rose-800/50 p-3 text-xs text-rose-300 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
                <span>{roleError}</span>
              </div>
            )}
            {roleSuccess && (
              <div className="rounded-lg bg-emerald-950/40 border border-emerald-800/50 p-3 text-xs text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                <span>{roleSuccess}</span>
              </div>
            )}
            <form onSubmit={handleUpdateRole} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Select Member</label>
                <select
                  value={effectiveSelectedUserForRole}
                  onChange={(e) => setSelectedUserForRole(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-white"
                >
                  {communityMembers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                      {formatSocialHandle(u.identities?.discordUsername)
                        ? ` (${formatSocialHandle(u.identities?.discordUsername)})`
                        : formatSocialHandle(u.identities?.telegramUsername)
                          ? ` (${formatSocialHandle(u.identities?.telegramUsername)})`
                          : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">
                  {lang === 'ar' ? 'الدور المستهدف داخل المجتمع' : 'Target Community Role'}
                </label>
                <select
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as any)}
                  className="w-full rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-white capitalize"
                >
                  <option value="admin">{lang === 'ar' ? 'مدير (Admin)' : 'Administrator'}</option>
                  <option value="moderator">{lang === 'ar' ? 'مشرف (Moderator)' : 'Moderator'}</option>
                  <option value="reviewer">{lang === 'ar' ? 'مراجع / موثق (Reviewer)' : 'Reviewer / Verifier'}</option>
                  <option value="task_manager">{lang === 'ar' ? 'منسق مهام (Task Manager)' : 'Task Manager'}</option>
                  <option value="event_organizer">{lang === 'ar' ? 'منظم فعاليات (Event Organizer)' : 'Event Organizer'}</option>
                  <option value="expert">{lang === 'ar' ? 'خبير مجتمعي (Expert)' : 'Community Expert'}</option>
                  <option value="member">{lang === 'ar' ? 'عضو عادي (Member)' : 'Regular Member'}</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full rounded-md bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
                >
                  {lang === 'ar' ? 'تحديث دور العضو' : 'Update Member Role'}
                </button>
              </div>
            </form>
          </div>

          {/* Moderation Drawer */}
          {moderatingUserId && (
            <form onSubmit={handleModerateMember} className="rounded-xl border border-amber-600/50 bg-amber-950/20 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-400" />
                <h4 className="text-xs font-bold text-white">
                  {lang === 'ar' ? 'إجراء إشرافي للعضو:' : 'Moderate Member:'}{' '}
                  {users.find((u) => u.id === moderatingUserId)?.name || moderatingUserId}
                </h4>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">{lang === 'ar' ? 'الإجراء' : 'Moderation Action'}</label>
                  <select
                    value={moderationType}
                    onChange={(e) => setModerationType(e.target.value as any)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="warn">{lang === 'ar' ? 'توجيه تحذير رسمي' : 'Issue Formal Warning'}</option>
                    <option value="suspend">{lang === 'ar' ? 'تعليق المشاركة مؤقتاً' : 'Suspend Participation'}</option>
                    <option value="reinstate">{lang === 'ar' ? 'إعادة تفعيل العضوية' : 'Reinstate Active Standing'}</option>
                    <option value="remove">{lang === 'ar' ? 'إزالة من المجتمع' : 'Remove from Community'}</option>
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {lang === 'ar' ? 'سبب التدقيق (يصل للعضو)' : 'Audit Reason (sent to member)'}
                  </label>
                  <input
                    type="text"
                    required
                    value={moderationReason}
                    onChange={(e) => setModerationReason(e.target.value)}
                    placeholder={lang === 'ar' ? 'سبب التحذير أو التعليق أو إعادة التفعيل...' : 'Reason for warning/suspension/reinstatement...'}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setModeratingUserId(null)} className="px-3 py-1.5 text-xs text-slate-400">
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button type="submit" disabled={isSubmitting} className="rounded-md bg-amber-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-amber-500">
                  {lang === 'ar' ? 'تطبيق الإجراء' : 'Apply Moderation'}
                </button>
              </div>
            </form>
          )}

          {/* Member Directory with Real Roles, Platform Badges, Search & Moderation */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Users className="h-4 w-4 text-indigo-400" />
                <span>
                  {lang === 'ar'
                    ? `دليل الأعضاء والإشراف (${filteredMembers.length})`
                    : `Member Directory & Moderation (${filteredMembers.length})`}
                </span>
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-500 absolute start-2.5 top-2" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'ابحث بالاسم أو المعرّف...' : 'Search name or @handle...'}
                    className="rounded-md border border-slate-700 bg-slate-950 ps-8 pe-3 py-1 text-xs text-white"
                  />
                </div>
                <select
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value as any)}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200"
                >
                  <option value="in_community">
                    {lang === 'ar' ? `أعضاء المجتمع (${communityMembersCount})` : `Community Roster (${communityMembersCount})`}
                  </option>
                  <option value="staff">{lang === 'ar' ? 'الفريق والمراجعون' : 'Staff & Reviewers'}</option>
                  <option value="members">{lang === 'ar' ? 'الأعضاء والخبراء' : 'Members & Experts'}</option>
                  <option value="linked">{lang === 'ar' ? 'مربوط بـ Discord / Telegram' : 'Discord/TG Linked'}</option>
                  <option value="moderated">{lang === 'ar' ? 'معلّق / منتهي / إشراف' : 'Inactive / Revoked / Moderated'}</option>
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 overflow-hidden">
              {filteredMembers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  {lang === 'ar'
                    ? `لا يوجد أعضاء مطابقون للتصفية في ${community.name}.`
                    : `No members match the selected filter in ${community.name}.`}
                </div>
              ) : (
                filteredMembers.map((u) => {
                  const mem = getMembershipForUser(u.id);
                  const role = getEffectiveRoleForUser(u);
                  const modStatus = mem?.moderationStatus || 'active';
                  const memStatus = u.id === community.ownerId ? 'verified' : mem?.status || 'verified';
                  const isVerifiedActive = memStatus === 'verified' && modStatus !== 'suspended';
                  return (
                    <div key={u.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-slate-900/60 text-xs">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-white">{u.name}</span>
                          <span className="font-mono text-[10px] uppercase bg-indigo-950 text-indigo-300 px-2 py-0.5 rounded border border-indigo-800/50">
                            {role.replace('_', ' ')}
                          </span>
                          <span
                            className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded border ${
                              isVerifiedActive
                                ? 'bg-emerald-950/60 text-emerald-300 border-emerald-800/50'
                                : memStatus === 'pending'
                                  ? 'bg-amber-950/60 text-amber-300 border-amber-700/50'
                                  : 'bg-rose-950/60 text-rose-300 border-rose-800/50'
                            }`}
                          >
                            {memStatus.replace('_', ' ')}
                          </span>
                          {mem?.verificationMethod && (
                            <span className="font-mono text-[10px] text-slate-400 bg-slate-950 px-1.5 py-0.5 rounded border border-slate-800">
                              via {mem.verificationMethod}
                            </span>
                          )}
                          {modStatus !== 'active' && (
                            <span className={`font-mono text-[10px] uppercase px-2 py-0.5 rounded ${
                              modStatus === 'suspended' ? 'bg-rose-950 text-rose-300' : 'bg-amber-950 text-amber-300'
                            }`}>
                              {modStatus} ({mem?.warningsCount || 0} warn)
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2">
                          <span className={u.identities?.discordId ? 'text-indigo-300' : 'text-slate-500'}>
                            Discord: {formatPlatformIdentityStatus(u.identities?.discordId, u.identities?.discordUsername, lang).label}
                          </span>
                          <span>·</span>
                          <span className={u.identities?.telegramId ? 'text-sky-300' : 'text-slate-500'}>
                            Telegram: {formatPlatformIdentityStatus(u.identities?.telegramId, u.identities?.telegramUsername, lang).label}
                          </span>
                          {mem?.lastVerifiedAt && (
                            <>
                              <span>·</span>
                              <span className="text-slate-500">
                                {lang === 'ar' ? 'مُوثّق' : 'Verified'} {new Date(mem.lastVerifiedAt).toLocaleDateString()}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {u.id !== community.ownerId && (
                          <>
                            {!isVerifiedActive && (
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleQuickMembershipStatus(u.id, 'reverify_member')}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-700/50 bg-emerald-950/40 hover:bg-emerald-900/50 px-2.5 py-1 text-[11px] text-emerald-300 whitespace-nowrap disabled:opacity-50"
                              >
                                <RefreshCw className="h-3 w-3" />
                                <span>Re-verify</span>
                              </button>
                            )}
                            {isVerifiedActive && (
                              <button
                                type="button"
                                disabled={isSubmitting}
                                onClick={() => handleQuickMembershipStatus(u.id, 'revoke_member_access')}
                                className="inline-flex items-center gap-1 rounded-md border border-rose-800/50 bg-rose-950/30 hover:bg-rose-900/40 px-2.5 py-1 text-[11px] text-rose-300 whitespace-nowrap disabled:opacity-50"
                              >
                                <XCircle className="h-3 w-3" />
                                <span>Revoke</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setModeratingUserId(u.id);
                                setModerationType(modStatus === 'suspended' ? 'reinstate' : 'warn');
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200 whitespace-nowrap"
                            >
                              <Ban className="h-3 w-3 text-amber-400" />
                              <span>Moderate</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Invite Code Generator & Registry */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4 text-emerald-400" />
              <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Community Invite Codes & Role Onboarding Links
              </h3>
            </div>

            <form onSubmit={handleCreateInvite} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Role Assigned</label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as UserRole)}
                  className="w-full rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-white"
                >
                  <option value="member">Member</option>
                  <option value="expert">Expert</option>
                  <option value="reviewer">Reviewer</option>
                  <option value="moderator">Moderator</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Max Uses</label>
                <input
                  type="number"
                  min={1}
                  max={500}
                  value={inviteMaxUses}
                  onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-white tabular-nums"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Expires (Days)</label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={inviteExpiryDays}
                  onChange={(e) => setInviteExpiryDays(Number(e.target.value))}
                  className="w-full rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-white tabular-nums"
                />
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  Generate Invite Code
                </button>
              </div>
            </form>

            {inviteCodes.length > 0 && (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 overflow-hidden">
                {inviteCodes.map((inv) => (
                  <div key={inv.id} className="flex flex-wrap items-center justify-between gap-3 p-3 bg-slate-950/60 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-emerald-300 bg-emerald-950/60 px-2.5 py-1 rounded border border-emerald-800/50">
                        {inv.code}
                      </span>
                      <div className="text-[11px] text-slate-400">
                        Role: <span className="text-slate-200 font-mono">{inv.roleAssigned}</span> · Uses:{' '}
                        <span className="tabular-nums text-white">{inv.usesCount}/{inv.maxUses}</span>
                        {inv.isRevoked && <span className="ms-2 text-rose-400 font-mono">({lang === 'ar' ? 'ملغى' : 'REVOKED'})</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(inv, false)}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
                      >
                        {copiedInviteId === inv.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedInviteId === inv.id ? 'Copied' : 'Copy Code'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyInvite(inv, true)}
                        className="inline-flex items-center gap-1 rounded border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1 text-[11px] text-indigo-300 hover:bg-indigo-500/20"
                      >
                        {copiedInviteId === `${inv.id}_link` ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedInviteId === `${inv.id}_link` ? 'Link Copied' : 'Copy Invite Link'}</span>
                      </button>
                      {!inv.isRevoked && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.id)}
                          className="rounded border border-rose-800/50 bg-rose-950/30 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 6: INTERACTIVE COMMUNITY RULES, TAXONOMY & AUTOMATION */}
      {activeSection === 'config' && (
        <form onSubmit={handleSaveCommunityConfig} className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <Settings className="h-4 w-4 text-indigo-400" />
              <span>{lang === 'ar' ? 'ملف المجتمع والترحيب والأتمتة' : 'Community Profile, Welcome & Automation'}</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Community Name</label>
                <input
                  type="text"
                  value={configName}
                  onChange={(e) => setConfigName(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Member Onboarding Welcome Message</label>
                <input
                  type="text"
                  value={configWelcome}
                  onChange={(e) => setConfigWelcome(e.target.value)}
                  placeholder="Welcome! Link Discord or Telegram in Member Space to start."
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>
            <div>
              <label className="text-[11px] text-slate-300 block mb-1">Community Description</label>
              <textarea
                rows={2}
                value={configDesc}
                onChange={(e) => setConfigDesc(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-white"
              />
            </div>
            <div className="flex flex-wrap gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoAnnounceOutcomes}
                  onChange={(e) => setAutoAnnounceOutcomes(e.target.checked)}
                />
                <span>Auto-announce verified outcomes to connected Discord/Telegram</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireInviteCode}
                  onChange={(e) => setRequireInviteCode(e.target.checked)}
                />
                <span>Require invite code for new member onboarding</span>
              </label>
            </div>
          </div>

          {/* Community Rules Editor */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">Community Governance Rules</h3>
            <div className="space-y-2">
              {configRules.map((rule, idx) => (
                <div key={idx} className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-200">
                  <span>{idx + 1}. {rule}</span>
                  <button
                    type="button"
                    onClick={() => setConfigRules((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-slate-500 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-2 pt-1">
              <input
                type="text"
                value={newRuleText}
                onChange={(e) => setNewRuleText(e.target.value)}
                placeholder="Add new community rule..."
                className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => {
                  if (!newRuleText.trim()) return;
                  setConfigRules((prev) => [...prev, newRuleText.trim()]);
                  setNewRuleText('');
                }}
                className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700 whitespace-nowrap"
              >
                + Add Rule
              </button>
            </div>
          </div>

          {/* Contribution Categories Taxonomy Editor */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
            <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
              Contribution Taxonomy Rules (MOD-1)
            </h3>
            <div className="space-y-2">
              {configCategories.map((cat) => (
                <div key={cat.id} className="p-3 rounded-lg border border-slate-800 bg-slate-950/60 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-white">{cat.name}</span>
                    <p className="text-slate-400 text-[11px]">{cat.description}</p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cat.requiresReview}
                        onChange={(e) =>
                          setConfigCategories((prev) =>
                            prev.map((c) => (c.id === cat.id ? { ...c, requiresReview: e.target.checked } : c))
                          )
                        }
                      />
                      <span>Peer Review Required</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => setConfigCategories((prev) => prev.filter((c) => c.id !== cat.id))}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800/80">
              <input
                type="text"
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Category name..."
                className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <input
                type="text"
                value={newCatDesc}
                onChange={(e) => setNewCatDesc(e.target.value)}
                placeholder="Description..."
                className="sm:col-span-2 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={newCatReview}
                    onChange={(e) => setNewCatReview(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-950 text-indigo-500 focus:ring-indigo-500"
                  />
                  <span>{lang === 'ar' ? 'يتطلب مراجعة واعتماد المراجع' : 'Requires reviewer approval'}</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (!newCatName.trim()) return;
                    setConfigCategories((prev) => [
                      ...prev,
                      {
                        id: `cat_${Date.now()}`,
                        name: newCatName.trim(),
                        nameAr: newCatName.trim(),
                        description: newCatDesc.trim() || 'Custom community contribution category',
                        requiresReview: newCatReview
                      }
                    ]);
                    setNewCatName('');
                    setNewCatDesc('');
                    setNewCatReview(true);
                  }}
                  className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-white hover:bg-slate-700 whitespace-nowrap"
                >
                  + Add Category
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-indigo-600 px-5 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              {isSubmitting ? 'Saving Configuration...' : 'Save Community Configuration'}
            </button>
          </div>
        </form>
      )}

      {activeSection === 'config' && (
        <div className="mt-6">
          <OwnerExperiencePanel
            community={community}
            experienceState={experienceState}
            activeMembers={users.filter(
              (u) =>
                u.id === community.ownerId ||
                memberships.some(
                  (m) =>
                    m.userId === u.id &&
                    m.communityId === community.id &&
                    m.status !== 'suspended' &&
                    m.moderationStatus !== 'suspended'
                )
            )}
            isPro={currentScopeTier === 'pro'}
            activeScopeKey={activeScopeKey}
            lang={lang}
            onRefresh={onRefresh}
            onOpenBilling={onOpenBilling}
          />
        </div>
      )}

      {/* SECTION: AUDIT LOGS & CSV COMPLIANCE EXPORTS */}
      {activeSection === 'audit' && (
        <div className="space-y-5">
          {currentScopeTier !== 'pro' && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-200">
              <span>
                {lang === 'ar'
                  ? 'تصديرات الامتثال (ملفات CSV للأعضاء والمخرجات وسجل التدقيق) تتطلب باقة Community Pro ويتم التحقق منها على الخادم.'
                  : 'Compliance exports (Members CSV, Outcomes CSV, and Audit Trail CSV/JSON) require Community Pro and are enforced server-side.'}
              </span>
              {onOpenBilling && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="rounded-lg bg-amber-500 px-3 py-1 text-xs font-bold text-slate-950 hover:bg-amber-400 shrink-0"
                >
                  {lang === 'ar' ? 'الترقية إلى Pro' : 'Upgrade to Pro'}
                </button>
              )}
            </div>
          )}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FileText className="h-4 w-4 text-indigo-400" />
                <span>{lang === 'ar' ? 'سجل التدقيق غير القابل للتعديل وتصديرات الامتثال' : 'Immutable Audit Log & Compliance Exports'}</span>
              </h3>
              <p className="text-xs text-slate-400">
                {lang === 'ar'
                  ? 'افحص أحداث الإدارة والإشراف والتوثيق أو حمّل تقارير CSV و JSON.'
                  : 'Inspect administrative, moderation, and verification events or download CSV reports.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportMembersCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-emerald-400" />
                <span>{lang === 'ar' ? 'تصدير الأعضاء CSV' : 'Export Members CSV'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportOutcomesCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-indigo-400" />
                <span>{lang === 'ar' ? 'تصدير المخرجات CSV' : 'Export Outcomes CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportAuditLogs('csv')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-700/60 bg-sky-950/40 hover:bg-sky-900/50 px-3 py-1.5 text-xs font-medium text-sky-200 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                <span>{lang === 'ar' ? 'سجل التدقيق CSV' : 'Export Audit CSV'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleExportAuditLogs('json')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-700/60 bg-amber-950/40 hover:bg-amber-900/50 px-3 py-1.5 text-xs font-medium text-amber-200 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-amber-400" />
                <span>{lang === 'ar' ? 'سجل التدقيق JSON' : 'Export Audit JSON'}</span>
              </button>
            </div>
          </div>

          {moderationActions.length > 0 && (
            <div className="rounded-xl border border-amber-900/40 bg-amber-950/15 p-4 space-y-2">
              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">Recent Moderation Actions</h4>
              <div className="space-y-1.5">
                {moderationActions.slice(0, 5).map((m) => (
                  <div key={m.id} className="text-xs text-slate-300 flex items-center justify-between font-mono">
                    <span>[{m.action.toUpperCase()}] User {m.targetUserId}: {m.reason}</span>
                    <span className="text-slate-500">{new Date(m.createdAt).toLocaleDateString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
            <div className="relative max-w-sm">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute start-2.5 top-2" />
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Filter audit action, actor, details..."
                className="w-full rounded-md border border-slate-700 bg-slate-950 ps-8 pe-3 py-1.5 text-xs text-white"
              />
            </div>

            <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 overflow-hidden">
              {filteredAuditLogs.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">No audit records match your filter.</div>
              ) : (
                filteredAuditLogs.slice(0, 50).map((log) => (
                  <div key={log.id} className="p-3 bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] bg-slate-800 text-indigo-300 px-2 py-0.5 rounded">
                          {log.action}
                        </span>
                        <span className="text-slate-400 font-mono text-[11px]">Actor: {log.actorId}</span>
                      </div>
                      <p className="text-slate-200">{log.details}</p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 shrink-0">
                      {new Date(log.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION: PRO STUDIO (SCHEDULED PUBLISHING, API KEYS, OUTBOUND WEBHOOKS & CUSTOM BRANDING) */}
      {activeSection === 'pro_studio' && (
        <div className="space-y-6">
          {currentScopeTier !== 'pro' && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Sparkles className="h-4 w-4" />
                  <span>{lang === 'ar' ? 'مطلوب باقة Community Pro' : 'Community Pro Plan Required'}</span>
                </h3>
                <p className="text-xs text-slate-300">
                  {lang === 'ar'
                    ? 'النشر المجدول للبوتين، ومفاتيح API للمجتمع، وWebhooks الموقعة، والهوية المخصصة متاحة ضمن باقة Community Pro.'
                    : 'Scheduled bot publishing, community API keys, signed outbound webhooks, and white-label branding are unlocked on Community Pro.'}
                </p>
              </div>
              {onOpenBilling && (
                <button
                  type="button"
                  onClick={onOpenBilling}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                >
                  {lang === 'ar' ? 'عرض باقة Pro' : 'View Pro Plan'}
                </button>
              )}
            </div>
          )}

          {/* 0. Dual-Wallet Workspace Credits, Pro Studio Trial, Referrals & Promo Campaign */}
          <WorkspaceWalletPanel
            workspaceId={community.id}
            workspaceName={community.name}
            platform={
              activeTargetSummary?.platform ||
              (community.discordConfig?.connected && community.telegramConfig?.connected
                ? 'discord+telegram'
                : community.discordConfig?.connected
                  ? 'discord'
                  : community.telegramConfig?.connected
                    ? 'telegram'
                    : 'community')
            }
            lang={lang}
            isPlatformAdmin={currentUser?.platformRole === 'platform_admin' || currentUserRole === 'platform_admin'}
            currentTier={currentScopeTier === 'pro' ? 'pro' : 'free'}
            onOpenBilling={onOpenBilling}
          />

          {/* 0.5. Pro Studio Operational Suites: Matching Builder, TrustGraph Export, Disputes SLA, Audit Export */}
          <ProStudioAdvancedPanels
            communityId={community.id}
            lang={lang}
            onOpenBilling={onOpenBilling}
          />

          {/* 1. Scheduled Bot Publishing */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateScheduledPost} className="lg:col-span-5 rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3 h-fit">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Clock className="h-4 w-4 text-indigo-400" />
                  <span>{lang === 'ar' ? 'النشر المجدول عبر البوتين' : 'Scheduled Bot Publishing'}</span>
                </h3>
                <button
                  type="button"
                  onClick={handleRunDueScheduledPosts}
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/40"
                >
                  <Play className="h-3 w-3" />
                  <span>Run Due Now</span>
                </button>
              </div>
              <input
                type="text"
                required
                value={schedTitle}
                onChange={(e) => setSchedTitle(e.target.value)}
                placeholder="Scheduled broadcast title..."
                className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <textarea
                rows={3}
                required
                value={schedMessage}
                onChange={(e) => setSchedMessage(e.target.value)}
                placeholder="Message to publish to In-App, Discord & Telegram..."
                className="w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-white"
              />
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Scheduled Timestamp (Local)</label>
                <input
                  type="datetime-local"
                  required
                  value={schedTime}
                  onChange={(e) => setSchedTime(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono"
                />
              </div>
              <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schedChannels.inApp}
                    onChange={(e) => setSchedChannels((p) => ({ ...p, inApp: e.target.checked }))}
                  />
                  <span>In-App</span>
                </label>
                <label className={`flex items-center gap-1.5 ${community.discordConfig?.connected ? 'text-slate-300 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    disabled={!community.discordConfig?.connected}
                    checked={schedChannels.discord && Boolean(community.discordConfig?.connected)}
                    onChange={(e) => setSchedChannels((p) => ({ ...p, discord: e.target.checked }))}
                  />
                  <span>Discord</span>
                </label>
                <label className={`flex items-center gap-1.5 ${community.telegramConfig?.connected ? 'text-slate-300 cursor-pointer' : 'text-slate-500 cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    disabled={!community.telegramConfig?.connected}
                    checked={schedChannels.telegram && Boolean(community.telegramConfig?.connected)}
                    onChange={(e) => setSchedChannels((p) => ({ ...p, telegram: e.target.checked }))}
                  />
                  <span>Telegram</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                {isSubmitting ? 'Scheduling...' : 'Schedule Multi-Channel Post'}
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Scheduled Queue ({scheduledPosts.length})
              </h4>
              {scheduledPosts.length === 0 ? (
                <p className="text-xs text-slate-400">No scheduled bot posts yet.</p>
              ) : (
                <div className="space-y-2">
                  {scheduledPosts.map((sp) => (
                    <div key={sp.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 flex items-start justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{sp.title}</span>
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-slate-700 bg-slate-900 text-slate-300 uppercase">
                            {sp.status}
                          </span>
                          {sp.scopeKey && (
                            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded border border-indigo-500/30 bg-indigo-950/40 text-indigo-300">
                              {sp.scopeKey}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-400">{sp.message}</p>
                        <div className="text-[11px] font-mono text-slate-500">
                          Run at: {new Date(sp.scheduledFor).toLocaleString()}
                          {sp.error ? ` · ${sp.error}` : ''}
                        </div>
                      </div>
                      {sp.status === 'scheduled' && (
                        <button
                          type="button"
                          onClick={() => handleCancelScheduledPost(sp.id)}
                          className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950/40 shrink-0"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 2. Community-Scoped API Keys */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-amber-400" />
                  <span>Community Scoped API Keys (/api/v1/community)</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Authenticate external dashboards or scripts via Bearer cos_live_... token scoped strictly to {community.name}.
                </p>
              </div>
            </div>

            {revealedApiKey && (
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-emerald-300">Copy your new API Key (shown once):</div>
                  <code className="font-mono text-white break-all">{revealedApiKey}</code>
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(revealedApiKey)}
                  className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-900/40 px-2.5 py-1 text-emerald-200 hover:bg-emerald-800/40"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </button>
              </div>
            )}

            <form onSubmit={handleCreateApiKey} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                required
                value={newApiKeyName}
                onChange={(e) => setNewApiKeyName(e.target.value)}
                placeholder="Key name (e.g., Analytics Warehouse Sync)"
                className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 whitespace-nowrap"
              >
                + Mint Scoped API Key
              </button>
            </form>

            <div className="space-y-2">
              {communityApiKeys.length === 0 ? (
                <p className="text-xs text-slate-400">No API keys created for this community yet.</p>
              ) : (
                communityApiKeys.map((k) => (
                  <div key={k.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="font-bold text-white">{k.name}</div>
                      <div className="font-mono text-[11px] text-slate-400">
                        Prefix: {k.keyPrefix}*** · Scopes: {k.scopes.join(', ')}
                        {k.scopeKey ? ` · Scope: ${k.scopeKey}` : ''} · {k.revokedAt ? 'REVOKED' : 'ACTIVE'}
                      </div>
                    </div>
                    {!k.revokedAt && (
                      <button
                        type="button"
                        onClick={() => handleRevokeApiKey(k.id)}
                        className="rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-900/40"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* 3. Outbound Signed Webhooks + Delivery Logs */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Webhook className="h-4 w-4 text-sky-400" />
                <span>Outbound Signed Webhooks (HMAC-SHA256)</span>
              </h3>
              <p className="text-xs text-slate-400">
                Receive signed event notifications (X-CommunityOS-Signature) when outcomes, requests, tasks, or memberships update. Private/loopback IPs are blocked.
              </p>
            </div>

            {revealedHookSecret && (
              <div className="rounded-lg border border-sky-500/40 bg-sky-950/40 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-bold text-sky-300">Webhook Signing Secret (shown once):</div>
                  <code className="font-mono text-white break-all">{revealedHookSecret}</code>
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(revealedHookSecret)}
                  className="inline-flex items-center gap-1 rounded border border-sky-500/40 bg-sky-900/40 px-2.5 py-1 text-sky-200 hover:bg-sky-800/40"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </button>
              </div>
            )}

            <form onSubmit={handleCreateOutboundWebhook} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                required
                value={hookName}
                onChange={(e) => setHookName(e.target.value)}
                placeholder="Endpoint name..."
                className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
              />
              <input
                type="url"
                required
                value={hookUrl}
                onChange={(e) => setHookUrl(e.target.value)}
                placeholder="https://example.com/webhooks/community-os"
                className="rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono"
              />
              <div className="flex gap-2">
                <input
                  type="text"
                  value={hookEvents}
                  onChange={(e) => setHookEvents(e.target.value)}
                  placeholder="Comma-separated events or *"
                  className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono"
                />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 whitespace-nowrap"
                >
                  Add
                </button>
              </div>
            </form>

            {outboundWebhooks.length > 0 && (
              <div className="space-y-2">
                {outboundWebhooks.map((w) => (
                  <div key={w.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-white">{w.name}</div>
                      <div className="font-mono text-[11px] text-sky-400 truncate">{w.url}</div>
                      <div className="text-[11px] text-slate-400">
                        Events: {w.events.join(', ')}
                        {w.scopeKey ? ` · Scope: ${w.scopeKey}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteOutboundWebhook(w.id)}
                      className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-rose-300 hover:bg-rose-950/40 shrink-0"
                    >
                      Delete
                    </button>
                  </div>
                ))}
              </div>
            )}

            {webhookDeliveries.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-800">
                <div className="text-[11px] font-bold uppercase text-slate-400">Recent Webhook Deliveries</div>
                {webhookDeliveries.slice(0, 8).map((del) => (
                  <div key={del.id} className="flex items-center justify-between text-[11px] font-mono text-slate-300 bg-slate-950/40 px-2.5 py-1 rounded border border-slate-800/70">
                    <span>
                      {del.eventType} · {del.success ? `HTTP ${del.statusCode}` : `FAILED (${del.error || del.statusCode})`}
                    </span>
                    <span className="text-slate-500">{new Date(del.deliveredAt).toLocaleString()}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. Custom Community Branding */}
          <form onSubmit={handleSaveBranding} className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Palette className="h-4 w-4 text-emerald-400" />
              <span>Custom Branding &amp; White-Label Controls</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Accent Color (Hex)</label>
                <input
                  type="text"
                  value={brandAccent}
                  onChange={(e) => setBrandAccent(e.target.value)}
                  placeholder="#6366f1"
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Custom Logo URL (HTTPS)</label>
                <input
                  type="url"
                  value={brandLogoUrl}
                  onChange={(e) => setBrandLogoUrl(e.target.value)}
                  placeholder="https://example.org/logo.png"
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Custom Public Hub Banner Text</label>
                <input
                  type="text"
                  value={brandHeaderText}
                  onChange={(e) => setBrandHeaderText(e.target.value)}
                  placeholder="Official Partner Network"
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={brandHideBadge}
                onChange={(e) => setBrandHideBadge(e.target.checked)}
              />
              <span>Hide &ldquo;Powered by Community OS&rdquo; badge on public Action Links, Passports &amp; Outcome certificates</span>
            </label>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSubmitting}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                Save White-Label Branding
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
};
