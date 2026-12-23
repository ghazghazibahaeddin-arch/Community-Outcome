'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { translations } from '@/lib/i18n';
import {
  User,
  Community,
  CommunityMembership,
  CommunityAnnouncement,
  CommunityEvent,
  Poll,
  TaskHandoff,
  OutcomeRecord,
  NeedSignalRequest,
  Offer,
  PlanTask,
  Commitment,
  Contribution,
  OutcomePortfolioItem,
  PersonalGoal,
  SavedItem,
  NotificationItem,
  IdentityChallenge,
  Language,
  CommunityExperienceState,
  PlanEntitlements
} from '@/lib/types';
import { DiscoverPlaySection } from './DiscoverPlaySection';
import { PersonalWorkspacePanel } from './PersonalWorkspacePanel';
import {
  formatPlatformIdentityStatus,
  formatRoleLabel,
  formatSocialHandle,
  getDisplayEmail
} from '@/lib/utils/identityDisplay';
import {
  CheckCircle2,
  Shield,
  Key,
  Copy,
  Check,
  Send,
  ExternalLink,
  Plus,
  Circle,
  UserCheck,
  Bot,
  LogIn,
  Megaphone,
  Pin,
  Ticket,
  Calendar,
  MapPin,
  Vote,
  Award,
  ThumbsUp,
  ArrowRightLeft,
  Pencil,
  Globe,
  Sparkles,
  Trash2,
  Bell,
  Unlink,
  Crown,
  Terminal,
  Search,
  CalendarClock,
  Clock,
  AlertTriangle,
  RefreshCw,
  ArrowRight,
  Lock
} from 'lucide-react';
import { TelegramLoginButton } from './TelegramLoginButton';

export interface MemberDiscoveryData {
  userId: string;
  identities: {
    discordId: string | null;
    discordUsername: string | null;
    telegramId: string | null;
    telegramUsername: string | null;
  };
  routingHint: 'single_community' | 'select_community' | 'no_community';
  activeCommunityId: string | null;
  verifiedCommunities: Array<{
    community: {
      id: string;
      name: string;
      slug: string;
      category: string;
      description: string;
      avatar?: string;
      ownerId: string;
      discordConnected?: boolean;
      discordServerName?: string;
      telegramConnected?: boolean;
      telegramGroupTitle?: string;
    };
    role: string;
    status: string;
    verificationMethod: string;
    verifiedAt?: string;
    lastVerifiedAt?: string;
    platforms: Array<'discord' | 'telegram' | 'web'>;
  }>;
  inactiveMemberships: Array<{
    communityId: string;
    communityName: string;
    status: string;
    statusReason?: string;
    verificationMethod?: string;
    lastVerifiedAt?: string;
  }>;
  unintegratedDiscordGuilds: Array<{
    guildId: string;
    guildName: string;
    reason: 'not_linked' | 'bot_not_installed' | 'integration_inactive';
  }>;
  blockedOrRevokedNotices: Array<{
    communityId: string;
    communityName: string;
    status: string;
    reason: string;
  }>;
}

interface MemberWorkspaceProps {
  currentUser: User;
  users: User[];
  communities: Community[];
  currentCommunityId?: string;
  onSelectCommunity?: (communityId: string) => void;
  ownedCommunities?: Community[];
  onSwitchToOwnedCommunity?: (communityId: string) => void;
  memberships?: CommunityMembership[];
  announcements?: CommunityAnnouncement[];
  events?: CommunityEvent[];
  polls?: Poll[];
  handoffs?: TaskHandoff[];
  outcomes?: OutcomeRecord[];
  requests: NeedSignalRequest[];
  offers: Offer[];
  tasks: PlanTask[];
  commitments: Commitment[];
  contributions: Contribution[];
  portfolioItems: OutcomePortfolioItem[];
  personalGoals?: PersonalGoal[];
  savedItems?: SavedItem[];
  notifications: NotificationItem[];
  identityChallenges: IdentityChallenge[];
  lang: Language;
  onRefresh: () => void;
  onSelectUser: (user: User) => void;
  onSelectTab: (tab: string) => void;
  initialSubTab?: 'personal' | 'discover' | 'inbox' | 'feed' | 'communities' | 'events' | 'tasks' | 'commitments' | 'passport' | 'identity';
  initialInviteCode?: string;
  onClearInitialInvite?: () => void;
  onOpenAccountSettings?: () => void;
  discoveryData?: MemberDiscoveryData | null;
  discoveryNotice?: { status: string; provider?: string; communityName?: string } | null;
  onDismissDiscoveryNotice?: () => void;
  onOpenMemberTargetPicker?: () => void;
  entryTicket?: string;
  experienceState?: CommunityExperienceState | null;
  entitlements?: PlanEntitlements | null;
}

export const MemberWorkspace: React.FC<MemberWorkspaceProps> = ({
  currentUser,
  users,
  communities,
  currentCommunityId,
  onSelectCommunity,
  ownedCommunities = [],
  onSwitchToOwnedCommunity,
  memberships = [],
  announcements = [],
  events = [],
  polls = [],
  handoffs = [],
  outcomes: _outcomes = [],
  requests,
  offers,
  tasks,
  commitments,
  contributions,
  portfolioItems,
  personalGoals = [],
  savedItems = [],
  notifications,
  lang,
  onRefresh,
  onSelectTab,
  initialSubTab,
  initialInviteCode,
  onClearInitialInvite,
  onOpenAccountSettings: _onOpenAccountSettings,
  discoveryData = null,
  discoveryNotice = null,
  onDismissDiscoveryNotice,
  onOpenMemberTargetPicker,
  entryTicket,
  experienceState = null,
  entitlements = null
}) => {
  const _t = translations[lang];
  const isRtl = lang === 'ar';

  const [activeSubTab, setActiveSubTab] = useState<
    'personal' | 'discover' | 'inbox' | 'feed' | 'communities' | 'events' | 'tasks' | 'commitments' | 'passport' | 'identity'
  >(initialSubTab || 'inbox');

  useEffect(() => {
    if (!initialSubTab) return;
    const timer = setTimeout(() => setActiveSubTab(initialSubTab), 0);
    return () => clearTimeout(timer);
  }, [initialSubTab]);

  const [nowMs, setNowMs] = useState<number>(0);

  useEffect(() => {
    const timer = setTimeout(() => setNowMs(Date.now()), 0);
    return () => clearTimeout(timer);
  }, []);

  // General UI Feedback & Optimistic Overrides
  const [actionFeedback, setActionFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [optimisticReadIds, setOptimisticReadIds] = useState<string[]>([]);
  const [optimisticAllRead, setOptimisticAllRead] = useState<boolean>(false);
  const [optimisticVotes, setOptimisticVotes] = useState<Record<string, string>>({});
  const [optimisticRsvps, setOptimisticRsvps] = useState<Record<string, boolean>>({});
  const [optimisticChecklist, setOptimisticChecklist] = useState<Record<string, boolean>>({});
  const [feedSearch, setFeedSearch] = useState<string>('');
  const [scopeFilter, setScopeFilter] = useState<'current' | 'all'>('current');
  const [memberPlatformFilter, setMemberPlatformFilter] = useState<'all' | 'telegram' | 'discord'>('all');

  // New Member Commitment state
  const [isCreatingCommitment, setIsCreatingCommitment] = useState<boolean>(false);
  const [newCommitmentText, setNewCommitmentText] = useState<string>('');
  const [newCommitmentCounterparty, setNewCommitmentCounterparty] = useState<string>(
    users.find((u) => u.id !== currentUser.id)?.id || currentUser.id
  );
  const [newCommitmentDeadline, setNewCommitmentDeadline] = useState<string>(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );

  // Inbox filter
  const [inboxFilter, setInboxFilter] = useState<'all' | 'unread'>('all');

  // Inline Offer Submission state
  const [offeringRequestId, setOfferingRequestId] = useState<string | null>(null);
  const [offerProposal, setOfferProposal] = useState<string>('');
  const [offerHours, setOfferHours] = useState<number>(4);
  const [offerAvailability, setOfferAvailability] = useState<string>('Available this week');

  // Invite Code Redemption state
  const [inviteCodeInput, setInviteCodeInput] = useState<string>(initialInviteCode || '');
  const inviteInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!initialInviteCode) return;
    const timer = setTimeout(() => {
      setInviteCodeInput(initialInviteCode);
      setActiveSubTab('communities');
    }, 0);
    return () => clearTimeout(timer);
  }, [initialInviteCode]);

  // Task Handoff Request state
  const [handoffTaskId, setHandoffTaskId] = useState<string | null>(null);
  const [handoffTargetUserId, setHandoffTargetUserId] = useState<string>('');
  const [handoffNotes, setHandoffNotes] = useState<string>('');

  // Passport & Privacy Editor state
  const [isEditingPassport, setIsEditingPassport] = useState<boolean>(false);
  const [editBio, setEditBio] = useState<string>(currentUser.passport.biography || '');
  const [editSkills, setEditSkills] = useState(currentUser.passport.skills || []);
  const [newSkillName, setNewSkillName] = useState<string>('');
  const [editPortfolioLinks, setEditPortfolioLinks] = useState<string[]>(currentUser.passport.portfolioLinks || []);
  const [newPortfolioUrl, setNewPortfolioUrl] = useState<string>('');
  const [editIsPublic, setEditIsPublic] = useState<boolean>(currentUser.passport.isPublic);
  const [editPrivacy, setEditPrivacy] = useState(currentUser.privacy);

  useEffect(() => {
    const timer = setTimeout(() => {
      setEditBio(currentUser.passport.biography || '');
      setEditSkills(currentUser.passport.skills || []);
      setEditPortfolioLinks(currentUser.passport.portfolioLinks || []);
      setEditIsPublic(currentUser.passport.isPublic);
      setEditPrivacy(currentUser.privacy);
    }, 0);
    return () => clearTimeout(timer);
  }, [currentUser]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setOfferingRequestId(null);
      setHandoffTaskId(null);
      setHandoffTargetUserId('');
      setCompletingTaskId(null);
      setResubmittingContribId(null);
      setActionFeedback(null);
    }, 0);
    return () => clearTimeout(timer);
  }, [currentCommunityId]);

  // Per-platform One-Time Challenge & Unlink state
  const [generatingPlatform, setGeneratingPlatform] = useState<'discord' | 'telegram' | null>(null);
  const [discordChallengeCode, setDiscordChallengeCode] = useState<string | null>(null);
  const [telegramChallengeCode, setTelegramChallengeCode] = useState<string | null>(null);
  const [copiedPlatformCode, setCopiedPlatformCode] = useState<'discord' | 'telegram' | null>(null);
  const [confirmUnlinkPlatform, setConfirmUnlinkPlatform] = useState<'discord' | 'telegram' | null>(null);
  const [unlinkingPlatform, setUnlinkingPlatform] = useState<'discord' | 'telegram' | null>(null);

  // Community leave inline confirmation state
  const [confirmLeaveCommId, setConfirmLeaveCommId] = useState<string | null>(null);
  const [leavingCommId, setLeavingCommId] = useState<string | null>(null);

  // Evidence submission & revision resubmission state
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [evidenceUrl, setEvidenceUrl] = useState<string>('');
  const [evidenceNotes, setEvidenceNotes] = useState<string>('');
  const [resubmittingContribId, setResubmittingContribId] = useState<string | null>(null);
  const [revisionUrl, setRevisionUrl] = useState<string>('');
  const [revisionNotes, setRevisionNotes] = useState<string>('');

  // Derived collections (strict tenant scope when 'current' is selected)
  const activeSearch = feedSearch.trim().toLowerCase();
  const inScopeComm = (commId?: string) =>
    scopeFilter === 'all' ? true : Boolean(currentCommunityId && commId === currentCommunityId);
  const userSkillNames = currentUser.passport.skills.map((s) => s.name.toLowerCase());
  const opportunityFeed = requests.filter((r) => {
    if (!inScopeComm(r.communityId)) return false;
    if (r.creatorId === currentUser.id) return false;
    if (r.status !== 'open' && r.status !== 'receiving_offers') return false;
    const hasSkillMatch = r.skillsRequired.some((sk) =>
      userSkillNames.some((uSk) => sk.toLowerCase().includes(uSk) || uSk.includes(sk.toLowerCase()))
    );
    const matchesRelevance = hasSkillMatch || r.priority === 'urgent' || userSkillNames.length === 0;
    if (!matchesRelevance) return false;
    if (!activeSearch) return true;
    return (
      r.title.toLowerCase().includes(activeSearch) ||
      r.description.toLowerCase().includes(activeSearch) ||
      r.skillsRequired.some((sk) => sk.toLowerCase().includes(activeSearch))
    );
  });

  const openBounties = tasks.filter((t) => {
    if (!inScopeComm(t.communityId)) return false;
    if (t.assigneeId || t.status !== 'todo') return false;
    if (!activeSearch) return true;
    return (
      t.title.toLowerCase().includes(activeSearch) ||
      t.description.toLowerCase().includes(activeSearch)
    );
  });
  const myOffers = offers.filter((o) => o.memberId === currentUser.id);
  const myTasks = tasks.filter((t) => {
    if (!inScopeComm(t.communityId)) return false;
    if (t.assigneeId !== currentUser.id) return false;
    if (!activeSearch) return true;
    return t.title.toLowerCase().includes(activeSearch) || t.description.toLowerCase().includes(activeSearch);
  });
  const myCommitments = commitments.filter(
    (c) =>
      inScopeComm(c.communityId) &&
      (c.committedById === currentUser.id || c.expectingDeliveryId === currentUser.id)
  );
  const incomingHandoffs = handoffs.filter((h) => h.nextOwnerId === currentUser.id && !h.accepted);
  const myNotifications = notifications
    .filter((n) => n.userId === currentUser.id)
    .map((n) => ({
      ...n,
      read: optimisticAllRead || n.read || optimisticReadIds.includes(n.id)
    }));
  const unreadCount = myNotifications.filter((n) => !n.read).length;
  const visibleNotifications = inboxFilter === 'unread' ? myNotifications.filter((n) => !n.read) : myNotifications;

  const isMemActiveClient = (m: CommunityMembership) =>
    m.moderationStatus !== 'suspended' && (!m.status || m.status === 'verified');

  const joinedCommunityIds = new Set(
    memberships
      .filter((m) => m.userId === currentUser.id && isMemActiveClient(m))
      .map((m) => m.communityId)
  );

  const activeCommunityObj = communities.find((c) => c.id === currentCommunityId);
  const communityTeammates = users.filter((u) => {
    if (u.id === currentUser.id) return false;
    if (!currentCommunityId) return false;
    if (activeCommunityObj?.ownerId === u.id) return true;
    return memberships.some(
      (m) => m.communityId === currentCommunityId && m.userId === u.id && isMemActiveClient(m)
    );
  });
  const endorsableTeammates = communityTeammates.filter((u) => u.privacy?.allowDiscovery !== false);

  const callApiAction = async (action: string, payload: Record<string, any>) => {
    const res = await fetch('/api/data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ action, payload })
    });
    const data = await res.json();
    if (!res.ok || !data.success) {
      throw new Error(data.error || `Action "${action}" failed`);
    }
    return data;
  };

  // Handlers with optimistic responsiveness & rollback on error
  const handleMarkNotificationRead = async (notificationId: string) => {
    setOptimisticReadIds((prev) => (prev.includes(notificationId) ? prev : [...prev, notificationId]));
    try {
      await callApiAction('mark_notification_read', { notificationId });
      onRefresh();
    } catch (err: any) {
      setOptimisticReadIds((prev) => prev.filter((id) => id !== notificationId));
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to mark notification as read.' });
    }
  };

  const handleMarkAllRead = async () => {
    setOptimisticAllRead(true);
    try {
      await callApiAction('mark_all_notifications_read', { userId: currentUser.id });
      setActionFeedback({ type: 'success', text: 'All notifications marked as read.' });
      onRefresh();
    } catch (err: any) {
      setOptimisticAllRead(false);
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to mark notifications read.' });
    }
  };

  const handleSubmitQuickOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offeringRequestId || !offerProposal.trim()) return;
    const req = requests.find((r) => r.id === offeringRequestId);
    const targetCommId = req?.communityId || currentCommunityId;
    if (!targetCommId) {
      setActionFeedback({ type: 'error', text: 'Select a verified community first before submitting an offer.' });
      return;
    }
    setIsSubmitting(true);
    setActionFeedback(null);
    try {
      await callApiAction('submit_offer', {
        requestId: offeringRequestId,
        communityId: targetCommId,
        memberId: currentUser.id,
        proposedHelp: offerProposal.trim(),
        skills: currentUser.passport.skills.map((s) => s.name),
        experienceDescription: currentUser.passport.biography,
        availability: offerAvailability,
        estimatedHours: Number(offerHours) || 4,
        portfolioLinks: currentUser.passport.portfolioLinks
      });
      setActionFeedback({ type: 'success', text: 'Assistance offer submitted! The community owner can now review and assign it.' });
      setOfferingRequestId(null);
      setOfferProposal('');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to submit assistance offer.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleClaimBounty = async (taskId: string) => {
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('claim_task', { taskId, userId: currentUser.id });
      setActionFeedback({ type: 'success', text: 'Bounty claimed! It is now active inside My Tasks & Milestones.' });
      setActiveSubTab('tasks');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to claim open bounty.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLeaveCommunity = async (communityId: string) => {
    setActionFeedback(null);
    setLeavingCommId(communityId);
    try {
      await callApiAction('leave_community', { communityId });
      setConfirmLeaveCommId(null);
      setActionFeedback({
        type: 'success',
        text: isRtl ? 'تمت مغادرة المجتمع بنجاح.' : 'Left community cleanly.'
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to leave community.' });
    } finally {
      setLeavingCommId(null);
    }
  };

  const handleRedeemInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteCodeInput.trim()) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      const data = await callApiAction('redeem_invite_code', { code: inviteCodeInput.trim(), userId: currentUser.id });
      setActionFeedback({
        type: 'success',
        text: `Invite redeemed! Joined ${data.result?.community?.name || 'community'} as ${data.result?.membership?.role || 'member'}.`
      });
      setInviteCodeInput('');
      onClearInitialInvite?.();
      if (data.result?.community?.id && onSelectCommunity) {
        onSelectCommunity(data.result.community.id);
      }
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Invalid or expired invite code.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCastVote = async (pollId: string, alternativeId: string) => {
    setActionFeedback(null);
    const prevVote = optimisticVotes[pollId];
    setOptimisticVotes((prev) => ({ ...prev, [pollId]: alternativeId }));
    try {
      await callApiAction('cast_vote', { pollId, alternativeId, userId: currentUser.id });
      setActionFeedback({ type: 'success', text: 'Vote recorded cleanly.' });
      onRefresh();
    } catch (err: any) {
      setOptimisticVotes((prev) => {
        const next = { ...prev };
        if (prevVote) next[pollId] = prevVote;
        else delete next[pollId];
        return next;
      });
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to cast vote.' });
    }
  };

  const handleToggleRsvp = async (eventId: string, currentHasRsvp: boolean) => {
    setActionFeedback(null);
    setOptimisticRsvps((prev) => ({ ...prev, [eventId]: !currentHasRsvp }));
    try {
      await callApiAction('rsvp_event', { eventId, userId: currentUser.id });
      onRefresh();
    } catch (err: any) {
      setOptimisticRsvps((prev) => {
        const next = { ...prev };
        delete next[eventId];
        return next;
      });
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to update RSVP.' });
    }
  };

  const handleAcceptHandoff = async (handoffId: string) => {
    setActionFeedback(null);
    try {
      await callApiAction('accept_handoff', { handoffId });
      setActionFeedback({ type: 'success', text: 'Task handoff accepted and transferred to your queue.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to accept handoff.' });
    }
  };

  const handleCreateHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoffTaskId || !handoffTargetUserId) return;
    const tsk = myTasks.find((t) => t.id === handoffTaskId);
    const targetCommId = tsk?.communityId || currentCommunityId;
    if (!targetCommId) {
      setActionFeedback({ type: 'error', text: 'Select a verified community first.' });
      return;
    }
    setIsSubmitting(true);
    setActionFeedback(null);
    try {
      await callApiAction('create_handoff', {
        communityId: targetCommId,
        taskId: handoffTaskId,
        previousOwnerId: currentUser.id,
        nextOwnerId: handoffTargetUserId,
        contextNotes: handoffNotes || 'Handing over milestone context.',
        transferredEvidence: []
      });
      setActionFeedback({ type: 'success', text: 'Task handoff request sent to teammate.' });
      setHandoffTaskId(null);
      setHandoffNotes('');
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to initiate handoff.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSavePassport = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setActionFeedback(null);
    try {
      await callApiAction('update_passport_and_privacy', {
        userId: currentUser.id,
        passport: {
          biography: editBio,
          skills: editSkills,
          portfolioLinks: editPortfolioLinks,
          isPublic: editIsPublic
        },
        privacy: editPrivacy
      });
      setActionFeedback({ type: 'success', text: 'Member Passport & Privacy settings updated.' });
      setIsEditingPassport(false);
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to save passport.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEndorsePeer = async (targetUserId: string, skillName: string) => {
    if (!currentCommunityId) {
      setActionFeedback({ type: 'error', text: 'Select a verified community first before endorsing a peer.' });
      return;
    }
    setActionFeedback(null);
    try {
      await callApiAction('endorse_member_skill', {
        targetUserId,
        skillName,
        endorserId: currentUser.id,
        communityId: currentCommunityId
      });
      setActionFeedback({ type: 'success', text: `Endorsed "${skillName}"!` });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to send endorsement.' });
    }
  };

  const handleGeneratePlatformChallenge = async (platform: 'discord' | 'telegram') => {
    setGeneratingPlatform(platform);
    setActionFeedback(null);
    try {
      const data = await callApiAction('create_identity_challenge', {
        userId: currentUser.id,
        platform
      });
      if (platform === 'discord') {
        setDiscordChallengeCode(data.result.code);
      } else {
        setTelegramChallengeCode(data.result.code);
      }
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Network error generating challenge.' });
    } finally {
      setGeneratingPlatform(null);
    }
  };

  const handleCopyPlatformCode = async (platform: 'discord' | 'telegram', code: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        setCopiedPlatformCode(platform);
        setTimeout(() => setCopiedPlatformCode(null), 2500);
      }
    } catch (err) {
      console.warn('[MemberWorkspace] clipboard copy failed:', err);
    }
  };

  const handleUnlinkPlatform = async (platform: 'discord' | 'telegram') => {
    setUnlinkingPlatform(platform);
    setActionFeedback(null);
    try {
      await callApiAction('unlink_platform', {
        userId: currentUser.id,
        platform
      });
      setConfirmUnlinkPlatform(null);
      setActionFeedback({
        type: 'success',
        text: isRtl
          ? `تم فك ربط ${platform === 'discord' ? 'ديسكورد' : 'تيلغرام'} بنجاح. يمكنك إعادة ربطه في أي وقت.`
          : `${platform === 'discord' ? 'Discord' : 'Telegram'} unlinked cleanly. You can re-link anytime.`
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || `Failed to unlink ${platform}.` });
    } finally {
      setUnlinkingPlatform(null);
    }
  };

  const handleToggleChecklist = async (taskId: string, checklistId: string, completed: boolean) => {
    setActionFeedback(null);
    const key = `${taskId}:${checklistId}`;
    setOptimisticChecklist((prev) => ({ ...prev, [key]: completed }));
    try {
      await callApiAction('update_checklist', { taskId, checklistId, completed });
      onRefresh();
    } catch (err: any) {
      setOptimisticChecklist((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      setActionFeedback({ type: 'error', text: err?.message || 'Connection error updating checklist.' });
    }
  };

  const handleSubmitDeliverable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completingTaskId || !evidenceUrl.trim() || isSubmitting) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('complete_task', {
        taskId: completingTaskId,
        evidenceUrl,
        description: evidenceNotes,
        memberId: currentUser.id
      });
      setCompletingTaskId(null);
      setEvidenceUrl('');
      setEvidenceNotes('');
      setActionFeedback({ type: 'success', text: isRtl ? 'تم إرسال العمل والدليل إلى سجل المساهمات للمراجعة.' : 'Deliverable submitted to the Contribution Ledger for verification.' });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Connection error submitting deliverable.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResubmitContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resubmittingContribId || !revisionUrl.trim() || isSubmitting) return;
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('resubmit_contribution', {
        contributionId: resubmittingContribId,
        evidenceUrl: revisionUrl.trim(),
        description: revisionNotes.trim()
      });
      setResubmittingContribId(null);
      setRevisionUrl('');
      setRevisionNotes('');
      setActionFeedback({
        type: 'success',
        text: isRtl ? 'تمت إعادة إرسال المساهمة بالأدلة المعدلة للمراجعة.' : 'Contribution resubmitted with revised evidence for review.'
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to resubmit contribution.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateMemberCommitment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCommitmentText.trim() || isSubmitting) return;
    if (!currentCommunityId) {
      setActionFeedback({ type: 'error', text: 'Select a verified community first before logging a commitment.' });
      return;
    }
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('create_commitment', {
        communityId: currentCommunityId,
        agreedWhat: newCommitmentText.trim(),
        committedById: currentUser.id,
        expectingDeliveryId: newCommitmentCounterparty || currentUser.id,
        deadline: new Date(newCommitmentDeadline).toISOString()
      });
      setIsCreatingCommitment(false);
      setNewCommitmentText('');
      setActionFeedback({
        type: 'success',
        text: isRtl ? 'تم توثيق التزامك الجديد في PromiseGraph!' : 'Commitment logged cleanly in PromiseGraph!'
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to record commitment.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateMemberCommitment = async (commitmentId: string, status: 'fulfilled' | 'disputed') => {
    setActionFeedback(null);
    setIsSubmitting(true);
    try {
      await callApiAction('update_commitment_status', { commitmentId, status });
      setActionFeedback({
        type: 'success',
        text:
          status === 'fulfilled'
            ? isRtl
              ? 'تم تأكيد الوفاء بالالتزام.'
              : 'Commitment marked fulfilled.'
            : isRtl
            ? 'تم تسجيل الاعتراض على الالتزام.'
            : 'Commitment marked as disputed.'
      });
      onRefresh();
    } catch (err: any) {
      setActionFeedback({ type: 'error', text: err?.message || 'Failed to update commitment.' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const myRevisionRequests = contributions.filter(
    (c) => c.memberId === currentUser.id && c.reviewStatus === 'revision_requested'
  );

  return (
    <div dir={isRtl ? 'rtl' : 'ltr'} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
      {/* Persona Bar & Active Member Identity */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold uppercase tracking-wider text-indigo-400">
              {isRtl ? 'مساحة العضو الشخصية' : 'Member Workspace & Personal Space'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-xs text-slate-400 font-mono">
              {isRtl ? 'العضو النشط:' : 'Active Member:'} {currentUser.name}
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-white mt-1">
            {isRtl ? 'مركز المهام، الفعاليات، والإنجازات الموثقة' : 'Personal Action Hub & Portable Records'}
          </h2>
        </div>

        {/* Multi-Role Owner Switcher + Real Member Profile Badge */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {ownedCommunities.length === 1 && onSwitchToOwnedCommunity && (
            <button
              type="button"
              onClick={() => onSwitchToOwnedCommunity(ownedCommunities[0].id)}
              className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 hover:bg-amber-500/25 px-3.5 py-2 text-xs font-bold text-amber-300 transition-colors whitespace-nowrap"
            >
              <Crown className="h-4 w-4 text-amber-400" />
              <span>
                {isRtl
                  ? `الانتقال لإدارة مجموعتي (${ownedCommunities[0].name})`
                  : `Manage My Group (${ownedCommunities[0].name})`}
              </span>
            </button>
          )}
          {ownedCommunities.length > 1 && onSwitchToOwnedCommunity && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs">
              <Crown className="h-4 w-4 text-amber-400 shrink-0" />
              <select
                aria-label={isRtl ? 'اختر خادماً أو مجموعة لإدارتها' : 'Select owned server or group to manage'}
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) onSwitchToOwnedCommunity(e.target.value);
                }}
                className="bg-transparent text-xs font-bold text-amber-200 focus:outline-none max-w-[230px]"
              >
                <option value="" disabled className="bg-slate-950 text-slate-300">
                  {isRtl
                    ? `إدارة مجموعاتي (${ownedCommunities.length})...`
                    : `Manage My Groups (${ownedCommunities.length})...`}
                </option>
                {ownedCommunities.map((oc) => {
                  const tag =
                    oc.discordConfig?.serverName
                      ? `DC: ${oc.discordConfig.serverName}`
                      : oc.telegramConfig?.groupTitle
                        ? `TG: ${oc.telegramConfig.groupTitle}`
                        : '';
                  return (
                    <option key={oc.id} value={oc.id} className="bg-slate-950 text-white">
                      {oc.name}{tag ? ` · ${tag}` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="flex items-center gap-3 bg-slate-900/80 border border-slate-800 px-3.5 py-2 rounded-xl text-xs shrink-0">
            <div className="flex items-center gap-2">
              <div className="h-8 w-8 rounded-full bg-gradient-to-tr from-indigo-500 to-violet-500 flex items-center justify-center font-bold text-white text-xs shadow">
                {currentUser.name.charAt(0)}
              </div>
              <div>
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <span>{currentUser.name}</span>
                  <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 text-[10px] font-mono text-indigo-400 border border-indigo-500/20">
                    {formatRoleLabel(currentUser.platformRole, lang)}
                  </span>
                </div>
                {getDisplayEmail(currentUser.email) && (
                  <div className="text-[11px] text-slate-400 font-mono">{getDisplayEmail(currentUser.email)}</div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Compact Member Connected Platforms Summary Strip */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="text-slate-400 font-medium flex items-center gap-1.5">
            <UserCheck className="h-4 w-4 text-indigo-400" />
            <span>{isRtl ? 'الحسابات المربوطة:' : 'Linked Accounts:'}</span>
          </span>

          {currentUser.identities?.discordId && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300">
              <Bot className="h-3.5 w-3.5" />
              <span>
                Discord: {formatPlatformIdentityStatus(currentUser.identities.discordId, currentUser.identities.discordUsername, lang).label}
              </span>
            </span>
          )}

          {currentUser.identities?.telegramId && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-300">
              <Send className="h-3.5 w-3.5" />
              <span>
                Telegram: {formatPlatformIdentityStatus(currentUser.identities.telegramId, currentUser.identities.telegramUsername, lang).label}
              </span>
            </span>
          )}

          {!currentUser.identities?.discordId && !currentUser.identities?.telegramId && (
            <span className="text-slate-400">
              {isRtl ? 'بريد إلكتروني فقط — اربط تيلغرام أو ديسكورد لاكتشاف مجتمعاتك' : 'Email only — connect Telegram or Discord to auto-discover'}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab('identity')}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 hover:bg-indigo-500/20 px-3 py-1.5 text-xs font-semibold text-indigo-300 transition-colors whitespace-nowrap"
          >
            <Key className="h-3.5 w-3.5" />
            <span>{isRtl ? 'إدارة الحسابات المربوطة' : 'Connected Accounts'}</span>
          </button>
        </div>
      </div>

      {/* Member Navigation Tabs */}
      <div className="flex overflow-x-auto gap-1.5 border-b border-slate-800/80 pb-2.5 text-xs font-medium text-slate-400 no-scrollbar">
        {[
          { id: 'inbox', label: isRtl ? `الوارد والإشعارات (${unreadCount > 0 ? `${unreadCount} جديد` : myNotifications.length})` : `Inbox & Notices (${unreadCount > 0 ? `${unreadCount} new` : myNotifications.length})` },
          { id: 'personal', label: isRtl ? `🎯 أهدافي ومحفظتي (${personalGoals.length})` : `🎯 Goals & Portfolio (${personalGoals.length})` },
          { id: 'discover', label: isRtl ? '✨ اكتشف والعب' : '✨ Discover & Play' },
          { id: 'feed', label: isRtl ? `الفرص والمكافآت (${opportunityFeed.length + openBounties.length})` : `Opportunities & Bounties (${opportunityFeed.length + openBounties.length})` },
          { id: 'communities', label: isRtl ? `المجتمعات والدعوات (${joinedCommunityIds.size})` : `Communities & Invites (${joinedCommunityIds.size})` },
          { id: 'events', label: isRtl ? `الفعاليات والتصويت (${events.length + polls.length})` : `Events & Polls (${events.length + polls.length})` },
          { id: 'tasks', label: isRtl ? `مهامي (${myTasks.length})` : `My Tasks (${myTasks.length})` },
          { id: 'commitments', label: isRtl ? `الالتزامات (${myCommitments.length})` : `Commitments (${myCommitments.length})` },
          { id: 'passport', label: isRtl ? 'جواز المهارات والترتيب' : 'Passport, Privacy & Ranks' },
          { id: 'identity', label: isRtl ? 'ربط Discord و Telegram' : 'Connected Accounts' }
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveSubTab(tab.id as any)}
            className={`px-3 py-1.5 rounded-md whitespace-nowrap shrink-0 transition-colors ${
              activeSubTab === tab.id
                ? 'bg-indigo-600/25 text-indigo-300 font-bold border border-indigo-500/40'
                : 'hover:text-slate-200 hover:bg-slate-800/40'
            }`}
          >
            {tab.label}
          </button>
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
          <button type="button" onClick={() => setActionFeedback(null)} className="text-slate-400 hover:text-white px-1">
            ✕
          </button>
        </div>
      )}

      {/* Quick-Launch Bar for Polls, Experts & Scope Filter */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <button
          type="button"
          onClick={() => onSelectTab('polls')}
          className="rounded-xl border border-indigo-500/30 bg-indigo-950/20 hover:bg-indigo-950/35 p-3.5 text-start flex items-center justify-between gap-3 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-300 shrink-0">
              <Vote className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-white">
                {isRtl ? 'استطلاعات Poll2Plan وخطط التنفيذ' : 'Poll2Plan Decisions & Votes'}
              </div>
              <div className="text-[11px] text-slate-400">
                {isRtl ? `${polls.length} استطلاعات نشطة · صوّت وتابع القرارات` : `${polls.length} community polls · Vote & inspect plans`}
              </div>
            </div>
          </div>
          <ExternalLink className="h-3.5 w-3.5 text-indigo-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('experts')}
          className="rounded-xl border border-sky-500/30 bg-sky-950/20 hover:bg-sky-950/35 p-3.5 text-start flex items-center justify-between gap-3 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-sky-600/20 border border-sky-500/30 flex items-center justify-center text-sky-300 shrink-0">
              <CalendarClock className="h-4 w-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-white">
                {isRtl ? 'الخبراء وحجز الساعات المكتبية' : 'Experts Directory & Office Hours'}
              </div>
              <div className="text-[11px] text-slate-400">
                {isRtl ? 'احجز جلسات إرشاد 1:1 أو اعرض ساعاتك كخبير' : 'Book 1:1 advisory slots or publish mentor hours'}
              </div>
            </div>
          </div>
          <ExternalLink className="h-3.5 w-3.5 text-sky-400 shrink-0" />
        </button>
      </div>

      {/* PERSONAL GOALS, PORTFOLIO & GROWTH HUB (FREE, WORKS WITH 0 COMMUNITIES) */}
      {activeSubTab === 'personal' && (
        <PersonalWorkspacePanel
          currentUser={currentUser}
          personalGoals={personalGoals}
          portfolioItems={portfolioItems}
          tasks={tasks}
          commitments={commitments}
          requests={requests}
          offers={offers}
          events={events}
          contributions={contributions}
          savedItems={savedItems}
          lang={lang}
          onRefresh={onRefresh}
        />
      )}

      {/* UNIFIED DISCOVER & PLAY SUBTAB */}
      {activeSubTab === 'discover' && (() => {
        const targetComm = communities.find((c) => c.id === currentCommunityId) || communities[0] || null;
        if (!targetComm) {
          return (
            <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
              {isRtl ? 'انضم إلى مجتمع أو اختر مجتمعاً نشطاً لعرض اكتشف والعب.' : 'Join or select an active community to open Discover & Play.'}
            </div>
          );
        }
        return (
          <DiscoverPlaySection
            community={targetComm}
            currentUser={currentUser}
            experienceState={experienceState}
            entitlements={entitlements}
            lang={lang}
            onRefresh={onRefresh}
            onSwitchSubTab={(sub) => setActiveSubTab(sub)}
          />
        );
      })()}

      {/* SUBTAB 1: COMMUNITY INBOX & PINNED ANNOUNCEMENTS */}
      {activeSubTab === 'inbox' && (
        <div className="space-y-6">
          {/* Pinned & Recent Announcements */}
          {announcements.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
                <Megaphone className="h-3.5 w-3.5" />
                <span>{isRtl ? 'إعلانات المجتمع' : 'Community Announcements'}</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {announcements.slice(0, 4).map((ann) => (
                  <div key={ann.id} className="rounded-xl border border-amber-800/40 bg-amber-950/15 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {ann.pinned && <Pin className="h-3.5 w-3.5 text-amber-400" />}
                        <span className="text-xs font-bold text-white">{ann.title}</span>
                      </div>
                      <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                        {ann.category}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{ann.message}</p>
                    <div className="text-[10px] font-mono text-slate-500">
                      {new Date(ann.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Actionable Notifications */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-indigo-400" />
                <h3 className="text-xs font-bold text-white uppercase tracking-wider">
                  Personal Notifications ({visibleNotifications.length})
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setInboxFilter(inboxFilter === 'all' ? 'unread' : 'all')}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
                >
                  {inboxFilter === 'all' ? 'Show Unread Only' : 'Show All'}
                </button>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="rounded-md bg-indigo-600/20 border border-indigo-500/40 px-2.5 py-1 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-600/30"
                  >
                    Mark All Read ({unreadCount})
                  </button>
                )}
              </div>
            </div>

            {visibleNotifications.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-8 text-center text-xs text-slate-400">
                Inbox is clean. No {inboxFilter === 'unread' ? 'unread ' : ''}alerts pending.
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleNotifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`rounded-xl border p-4 transition-colors ${
                      notif.read ? 'border-slate-800 bg-slate-900/30' : 'border-indigo-600/50 bg-indigo-950/20'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-white">{notif.title}</span>
                          {!notif.read && (
                            <span className="text-[10px] font-mono bg-indigo-500/20 text-indigo-300 px-1.5 py-0.5 rounded">
                              NEW
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-300">{notif.message}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!notif.read && (
                          <button
                            type="button"
                            onClick={() => handleMarkNotificationRead(notif.id)}
                            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:text-white whitespace-nowrap"
                          >
                            Mark Read
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              notif.communityId &&
                              notif.communityId !== currentCommunityId &&
                              communities.some((c) => c.id === notif.communityId)
                            ) {
                              onSelectCommunity?.(notif.communityId);
                            }
                            const raw = (notif.linkUrl || '/?tab=requests').trim();
                            let pathname = raw;
                            let tabParam = '';
                            let subtabParam = '';
                            let sectionParam = '';
                            try {
                              const parsed = new URL(raw, 'https://community-os.local');
                              pathname = parsed.pathname;
                              tabParam = (parsed.searchParams.get('tab') || '').toLowerCase();
                              subtabParam = (parsed.searchParams.get('subtab') || '').toLowerCase();
                              sectionParam = (parsed.searchParams.get('section') || '').toLowerCase();
                            } catch {
                              pathname = raw.split('?')[0];
                            }
                            const clean = pathname.replace(/^\/+/, '').toLowerCase();
                            if (sectionParam === 'pricing' || sectionParam === 'billing' || tabParam === 'pricing' || tabParam === 'billing') {
                              onSelectTab('billing');
                            } else if (subtabParam === 'tasks' || clean === 'member/tasks' || clean === 'my-tasks') {
                              setActiveSubTab('tasks');
                            } else if (subtabParam === 'communities' || clean === 'member/communities' || clean === 'communities' || clean === 'invites') {
                              setActiveSubTab('communities');
                            } else if (subtabParam === 'events' || clean === 'member/events' || clean === 'events') {
                              setActiveSubTab('events');
                            } else if (subtabParam === 'commitments' || clean === 'member/commitments' || clean === 'commitments') {
                              setActiveSubTab('commitments');
                            } else if (subtabParam === 'identity' || clean === 'member/identity' || clean === 'identity') {
                              setActiveSubTab('identity');
                            } else if (subtabParam === 'discover' || clean === 'member/discover') {
                              setActiveSubTab('discover');
                            } else if (tabParam === 'member' || clean === 'member') {
                              setActiveSubTab('feed');
                            } else if (tabParam === 'hub' || clean === 'hub') {
                              onSelectTab('hub');
                            } else if (tabParam) {
                              onSelectTab(tabParam);
                            } else if (clean.includes('task')) {
                              onSelectTab('tasks');
                            } else if (clean.includes('poll')) {
                              onSelectTab('polls');
                            } else if (clean.includes('expert') || clean.includes('book')) {
                              onSelectTab('experts');
                            } else if (clean.includes('trust') || clean.includes('contrib') || clean.includes('review') || clean.includes('dispute')) {
                              onSelectTab('trust');
                            } else if (clean.includes('passport')) {
                              onSelectTab('passport');
                            } else if (clean.includes('link')) {
                              onSelectTab('links');
                            } else if (clean.includes('knowledge')) {
                              onSelectTab('knowledge');
                            } else {
                              onSelectTab('requests');
                            }
                          }}
                          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-white hover:bg-slate-700 whitespace-nowrap"
                        >
                          <span>{isRtl ? 'فتح' : 'Open'}</span>
                          <ExternalLink className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 pt-2 border-t border-slate-800/60 text-[11px] text-slate-500 font-mono flex items-center justify-between">
                      <span>Community: {notif.communityId || 'Global'}</span>
                      <span>{new Date(notif.createdAt).toLocaleDateString()}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: OPPORTUNITY FEED, CLAIMABLE BOUNTIES & INLINE QUICK OFFER */}
      {activeSubTab === 'feed' && (
        <div className="space-y-6">
          {/* Quick Search + Community Scope Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/40 p-3">
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute start-3 top-2.5" />
              <input
                type="text"
                value={feedSearch}
                onChange={(e) => setFeedSearch(e.target.value)}
                placeholder={isRtl ? 'ابحث في المهام والفرص بالمهارة أو العنوان...' : 'Filter bounties & requests by skill or title...'}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 ps-9 pe-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setScopeFilter((prev) => (prev === 'all' ? 'current' : 'all'))}
                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 hover:border-indigo-500"
              >
                {scopeFilter === 'all'
                  ? isRtl ? 'النطاق: جميع مجتمعاتي' : 'Scope: All My Communities'
                  : isRtl ? 'النطاق: المجتمع الحالي فقط' : 'Scope: Current Community Only'}
              </button>
              {feedSearch && (
                <button
                  type="button"
                  onClick={() => setFeedSearch('')}
                  className="text-xs text-slate-400 hover:text-white px-2"
                >
                  {isRtl ? 'مسح البحث' : 'Clear'}
                </button>
              )}
            </div>
          </div>

          {/* Claimable Open Bounties */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  <span>Open Claimable Bounties & Tasks ({openBounties.length})</span>
                </h3>
                <p className="text-xs text-slate-400">
                  Unassigned tasks ready for immediate pickup — claim one to begin earning verified credentials.
                </p>
              </div>
            </div>

            {openBounties.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-6 text-center text-xs text-slate-400">
                No unassigned open bounties right now. Check matched requests below!
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {openBounties.map((bounty) => (
                  <div key={bounty.id} className="rounded-xl border border-emerald-800/40 bg-emerald-950/15 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-white">{bounty.title}</h4>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Due {new Date(bounty.deadline).toLocaleDateString()} · {bounty.rewardRecognition || 'Verified Badge'}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded border border-emerald-700/50">
                        OPEN BOUNTY
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{bounty.description}</p>
                    <div className="flex justify-end pt-2 border-t border-slate-800/80">
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => handleClaimBounty(bounty.id)}
                        className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        Claim Bounty Task
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inline Offer Submission Drawer */}
          {offeringRequestId && (
            <form onSubmit={handleSubmitQuickOffer} className="rounded-xl border border-indigo-500/50 bg-indigo-950/25 p-5 space-y-4">
              <h4 className="text-xs font-bold text-white">
                Submit Assistance Offer for: {requests.find((r) => r.id === offeringRequestId)?.title}
              </h4>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Proposed Approach & Deliverable Plan</label>
                <textarea
                  required
                  rows={3}
                  value={offerProposal}
                  onChange={(e) => setOfferProposal(e.target.value)}
                  placeholder="Describe how you will solve this need and what evidence you will provide..."
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2.5 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Estimated Hours</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={offerHours}
                    onChange={(e) => setOfferHours(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Availability</label>
                  <input
                    type="text"
                    value={offerAvailability}
                    onChange={(e) => setOfferAvailability(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setOfferingRequestId(null)} className="px-3 py-1.5 text-xs text-slate-400">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500">
                  {isSubmitting ? 'Submitting...' : 'Submit Offer'}
                </button>
              </div>
            </form>
          )}

          {/* Matched Help Requests */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white">Matched NeedSignal Opportunities ({opportunityFeed.length})</h3>
            {opportunityFeed.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-8 text-center text-xs text-slate-400">
                No matching open opportunities currently.
              </div>
            ) : (
              <div className="space-y-3">
                {opportunityFeed.map((req) => {
                  const alreadyOffered = myOffers.some((o) => o.requestId === req.id);
                  return (
                    <div key={req.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold text-white">{req.title}</h4>
                          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-400">
                            <span>Community: {req.communityId}</span>
                            <span>·</span>
                            <span>Deadline: {new Date(req.deadline).toLocaleDateString()}</span>
                          </div>
                        </div>
                        <span className="text-[11px] font-mono text-amber-400 bg-amber-950/60 px-2 py-0.5 rounded capitalize">
                          {req.priority}
                        </span>
                      </div>

                      <p className="text-xs text-slate-300">{req.description}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                        <div className="flex flex-wrap gap-1.5">
                          {req.skillsRequired.map((sk, idx) => (
                            <span key={idx} className="text-[10px] font-mono text-indigo-300 bg-indigo-950/60 px-2 py-0.5 rounded">
                              {sk}
                            </span>
                          ))}
                        </div>

                        {alreadyOffered ? (
                          <span className="text-[11px] font-mono text-emerald-400">Offer Submitted</span>
                        ) : (
                          <button
                            onClick={() => setOfferingRequestId(req.id)}
                            className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
                          >
                            <Plus className="h-3 w-3" />
                            <span>Submit Assistance Offer</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB: VERIFIED COMMUNITY SELECTOR, DISCOVERY & INVITE REDEMPTION */}
      {activeSubTab === 'communities' && (() => {
        const verifiedEntries = discoveryData?.verifiedCommunities?.length
          ? discoveryData.verifiedCommunities
          : communities
              .filter((c) => c.ownerId === currentUser.id || joinedCommunityIds.has(c.id))
              .map((c) => {
                const mem = memberships.find((m) => m.communityId === c.id && m.userId === currentUser.id);
                const platforms: Array<'discord' | 'telegram' | 'web'> = [];
                if (c.discordConfig?.connected) platforms.push('discord');
                if (c.telegramConfig?.connected) platforms.push('telegram');
                return {
                  community: {
                    id: c.id,
                    name: c.name,
                    slug: c.slug,
                    category: c.category,
                    description: c.description,
                    avatar: c.avatar,
                    ownerId: c.ownerId,
                    discordConnected: Boolean(c.discordConfig?.connected),
                    discordServerName: c.discordConfig?.serverName,
                    telegramConnected: Boolean(c.telegramConfig?.connected),
                    telegramGroupTitle: c.telegramConfig?.groupTitle
                  },
                  role: c.ownerId === currentUser.id ? 'community_owner' : mem?.role || 'member',
                  status: mem?.status || 'verified',
                  verificationMethod: mem?.verificationMethod || (c.ownerId === currentUser.id ? 'owner' : 'manual'),
                  verifiedAt: mem?.verifiedAt || mem?.joinedAt,
                  lastVerifiedAt: mem?.lastVerifiedAt || mem?.joinedAt,
                  platforms
                };
              });

        const inactiveEntries =
          discoveryData?.inactiveMemberships ||
          memberships
            .filter((m) => m.userId === currentUser.id && !isMemActiveClient(m))
            .map((m) => {
              const comm = communities.find((c) => c.id === m.communityId);
              return {
                communityId: m.communityId,
                communityName: comm?.name || m.communityId,
                status: m.moderationStatus === 'suspended' ? 'suspended' : m.status || 'left',
                statusReason: m.statusReason,
                verificationMethod: m.verificationMethod,
                lastVerifiedAt: m.lastVerifiedAt
              };
            });

        const unintegratedGuilds = discoveryData?.unintegratedDiscordGuilds || [];
        const blockedNotices = discoveryData?.blockedOrRevokedNotices || [];

        return (
          <div className="space-y-6">
            {/* Contextual Entry / Discovery Notice */}
            {discoveryNotice && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 p-4 text-xs text-amber-200 flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-bold text-white">
                      {discoveryNotice.status === 'pending' && 'Group Bot Verification Pending Admin Permission'}
                      {discoveryNotice.status === 'left' && 'Group Membership Not Active (Left Group)'}
                      {discoveryNotice.status === 'removed' && 'Community Access Removed / Suspended'}
                      {discoveryNotice.status === 'mismatch' && 'Telegram Account Mismatch'}
                      {(discoveryNotice.status === 'expired' || discoveryNotice.status === 'already_used') && 'Group Entry Link Expired or Already Used'}
                      {discoveryNotice.status === 'none' && 'No Verified Communities Discovered Yet'}
                      {!['pending', 'left', 'removed', 'mismatch', 'expired', 'already_used', 'none'].includes(discoveryNotice.status) &&
                        'Community Verification Status'}
                    </div>
                    <p className="text-amber-200/90 leading-relaxed">
                      {discoveryNotice.status === 'pending' &&
                        `Your verification request${discoveryNotice.communityName ? ` for "${discoveryNotice.communityName}"` : ''} is pending because the bot needs group admin/read-member permission in Telegram. Ask the group owner to grant bot permissions and run /hub again.`}
                      {discoveryNotice.status === 'left' &&
                        `Live Telegram check showed you are no longer a member of${discoveryNotice.communityName ? ` "${discoveryNotice.communityName}"` : ' this group'}. Rejoin the Telegram group and run /hub inside it to verify again.`}
                      {discoveryNotice.status === 'removed' &&
                        `Your membership in${discoveryNotice.communityName ? ` "${discoveryNotice.communityName}"` : ' this community'} was revoked or suspended. Contact the community owner to reinstate your access.`}
                      {discoveryNotice.status === 'mismatch' &&
                        'This one-time /hub entry link belongs to a different Telegram account. Sign in with the exact Telegram account that requested /hub inside the group.'}
                      {(discoveryNotice.status === 'expired' || discoveryNotice.status === 'already_used') &&
                        'Group entry links are single-use and expire after 10 minutes for security. Return to your Telegram group and send /hub or /community to get a fresh link.'}
                      {discoveryNotice.status === 'none' &&
                        'Direct Telegram login verifies your personal Telegram identity. To verify membership in a Telegram group, open that group and run /hub or /community — or sign in with Discord to discover linked Discord servers, or redeem an invite code below.'}
                    </p>
                  </div>
                </div>
                {onDismissDiscoveryNotice && (
                  <button
                    type="button"
                    onClick={onDismissDiscoveryNotice}
                    className="text-amber-300 hover:text-white px-1"
                  >
                    ✕
                  </button>
                )}
              </div>
            )}

            {/* Verified Communities Selector */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <Shield className="h-4 w-4 text-emerald-400" />
                    <span>
                      {isRtl
                        ? `اختر المجتمع الذي تريد الدخول إليه (${verifiedEntries.length})`
                        : `Choose the Community You Want to Enter (${verifiedEntries.length})`}
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {isRtl
                      ? 'تظهر هنا فقط المجتمعات التي تم التحقق من عضويتك فيها فعلياً عبر Telegram أو Discord أو رمز دعوة صالح.'
                      : 'Only communities verified via Discord OAuth guild check, live Telegram group verification, or a valid invite appear here.'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="https://t.me/CommunityOutcomeBot?start=pick_group"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg bg-[#229ED9]/20 border border-[#229ED9]/45 hover:bg-[#229ED9]/30 px-3 py-1.5 text-xs font-semibold text-[#79d4ff]"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'اختر مجموعة تيليغرام' : 'Choose Telegram Group'}</span>
                  </a>
                  <a
                    href={`/api/discord/connect?mode=user&redirect=true&intent=member&returnTo=${encodeURIComponent('/?tab=member')}`}
                    target="_top"
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-[#5865F2]/40 bg-[#5865F2]/15 hover:bg-[#5865F2]/25 px-3 py-1.5 text-xs font-semibold text-[#a5b2ff]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'اختر خادم Discord' : 'Choose Discord Server'}</span>
                  </a>
                  {onOpenMemberTargetPicker && (
                    <button
                      type="button"
                      onClick={onOpenMemberTargetPicker}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/15 hover:bg-indigo-500/25 px-3 py-1.5 text-xs font-semibold text-indigo-200"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'تبديل المجتمع' : 'Switch Community'}</span>
                    </button>
                  )}
                </div>
              </div>

              {verifiedEntries.length > 1 &&
                verifiedEntries.some((e) => e.community.telegramConnected || e.platforms?.includes('telegram')) &&
                verifiedEntries.some((e) => e.community.discordConnected || e.platforms?.includes('discord')) && (
                  <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-2">
                    <span className="text-[11px] font-mono text-slate-400 px-1.5">
                      {isRtl ? 'تصفية حسب المنصة:' : 'Filter by Platform:'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMemberPlatformFilter('all')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        memberPlatformFilter === 'all'
                          ? 'bg-indigo-600/25 text-white border border-indigo-500/40'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {isRtl ? `الكل (${verifiedEntries.length})` : `All (${verifiedEntries.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMemberPlatformFilter('telegram')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                        memberPlatformFilter === 'telegram'
                          ? 'bg-[#229ED9]/20 text-[#6ecdf9] border border-[#229ED9]/40'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'تيلغرام' : 'Telegram'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setMemberPlatformFilter('discord')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 ${
                        memberPlatformFilter === 'discord'
                          ? 'bg-[#5865F2]/20 text-[#a5b2ff] border border-[#5865F2]/40'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'ديسكورد' : 'Discord'}</span>
                    </button>
                  </div>
                )}

              {verifiedEntries.length === 0 ? (
                <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 space-y-4">
                  <div className="flex items-start gap-3">
                    <Lock className="h-5 w-5 text-indigo-400 shrink-0 mt-0.5" />
                    <div className="space-y-3 w-full">
                      <div>
                        <h4 className="text-sm font-bold text-white">
                          {isRtl ? 'لا توجد مجتمعات موثقة لحسابك بعد' : 'No Verified Communities Connected Yet'}
                        </h4>
                        <p className="text-xs text-slate-300 leading-relaxed mt-1">
                          {isRtl
                            ? 'لحماية خصوصية المجتمعات، لا تخمن المنصة مجموعتك. اختر مجموعتك أو خادمك رسمياً أدناه ليتم التحقق من عضويتك تلقائياً دون كتابة أكواد:'
                            : 'To protect multi-tenant communities, Community OS never guesses your group. Pick your group or server officially below for automatic verification:'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <a
                          href="https://t.me/CommunityOutcomeBot?start=pick_group"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#229ED9] hover:bg-[#1e8ec3] px-3.5 py-2 text-xs font-bold text-white"
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>{isRtl ? 'اختر مجموعة تيليغرام' : 'Choose Telegram Group'}</span>
                        </a>
                        <a
                          href={`/api/discord/connect?mode=user&redirect=true&intent=member&returnTo=${encodeURIComponent('/?tab=member')}`}
                          target="_top"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#5865F2] hover:bg-[#4752c4] px-3.5 py-2 text-xs font-bold text-white"
                        >
                          <Bot className="h-3.5 w-3.5" />
                          <span>{isRtl ? 'اكتشف خوادم Discord' : 'Discover Discord Servers'}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => inviteInputRef.current?.focus()}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-600/20 hover:bg-emerald-600/30 px-3.5 py-2 text-xs font-semibold text-emerald-200"
                        >
                          <Ticket className="h-3.5 w-3.5" />
                          <span>{isRtl ? 'البديل: رمز دعوة' : 'Fallback: Invite Code'}</span>
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-400">
                        {isRtl
                          ? 'البديل اليدوي: يمكنك أيضاً إرسال /hub أو /community داخل مجموعة تيليغرام المربوطة، أو استخدام رمز الدعوة بالأسفل.'
                          : 'Fallback: you can also run /hub or /community inside a linked Telegram group, or redeem an invite code below.'}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {verifiedEntries
                    .filter((entry) => {
                      if (memberPlatformFilter === 'telegram') {
                        return Boolean(entry.community.telegramConnected || entry.platforms?.includes('telegram'));
                      }
                      if (memberPlatformFilter === 'discord') {
                        return Boolean(entry.community.discordConnected || entry.platforms?.includes('discord'));
                      }
                      return true;
                    })
                    .map((entry) => {
                    const comm = entry.community;
                    const isActiveSelected = currentCommunityId === comm.id;
                    const isOwner = entry.role === 'community_owner' || comm.ownerId === currentUser.id;
                    const canUseNextImage = Boolean(
                      comm.avatar &&
                        (comm.avatar.startsWith('/') ||
                          comm.avatar.startsWith('https://picsum.photos/') ||
                          comm.avatar.startsWith('https://images.unsplash.com/'))
                    );
                    const platformBadges = entry.platforms?.length
                      ? entry.platforms
                      : (['web'] as Array<'discord' | 'telegram' | 'web'>);
                    return (
                      <div
                        key={comm.id}
                        data-testid={`community-selector-card-${comm.id}`}
                        className={`rounded-xl border p-5 flex flex-col justify-between gap-4 transition-colors ${
                          isActiveSelected
                            ? 'border-indigo-500/70 bg-indigo-950/20'
                            : 'border-slate-800 bg-slate-900/40'
                        }`}
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2.5">
                            <div className="flex items-center gap-3 min-w-0">
                              {canUseNextImage && comm.avatar ? (
                                <Image
                                  src={comm.avatar}
                                  alt={comm.name}
                                  width={40}
                                  height={40}
                                  referrerPolicy="no-referrer"
                                  className="h-10 w-10 rounded-lg object-cover border border-slate-700 shrink-0"
                                />
                              ) : (
                                <div className="h-10 w-10 rounded-lg border border-slate-700 bg-slate-800/80 flex items-center justify-center text-xs font-bold text-indigo-300 shrink-0">
                                  {comm.name.slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div className="min-w-0">
                                <h4 className="text-sm font-bold text-white truncate">{comm.name}</h4>
                                <div className="text-[11px] text-slate-400 truncate">{comm.category}</div>
                              </div>
                            </div>
                            <span className="text-[10px] font-mono bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded border border-emerald-700/40 shrink-0">
                              {isOwner ? 'OWNER' : entry.role.toUpperCase()}
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">{comm.description}</p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono bg-emerald-500/10 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>{isRtl ? 'موثق' : 'Verified'}</span>
                            </span>
                            {platformBadges.map((plat) => (
                              <span
                                key={plat}
                                className={`inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                                  plat === 'telegram'
                                    ? 'bg-sky-500/10 text-sky-300 border-sky-500/30'
                                    : plat === 'discord'
                                      ? 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30'
                                      : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                              >
                                {plat === 'telegram' ? 'Telegram' : plat === 'discord' ? 'Discord' : 'Web'}
                              </span>
                            ))}
                          </div>
                          {(comm.discordServerName || comm.telegramGroupTitle) && (
                            <div className="text-[11px] text-slate-400 truncate">
                              {comm.telegramGroupTitle && <span>TG: {comm.telegramGroupTitle}</span>}
                              {comm.telegramGroupTitle && comm.discordServerName && <span> · </span>}
                              {comm.discordServerName && <span>DC: {comm.discordServerName}</span>}
                            </div>
                          )}
                          <div className="text-[10px] font-mono text-slate-500 flex flex-wrap items-center gap-1.5">
                            <span>Verified via {entry.verificationMethod}</span>
                            {entry.lastVerifiedAt && (
                              <span>· {new Date(entry.lastVerifiedAt).toLocaleDateString()}</span>
                            )}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCommunity?.(comm.id);
                              setActiveSubTab('feed');
                            }}
                            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                              isActiveSelected
                                ? 'bg-emerald-600/20 border border-emerald-500/40 text-emerald-300'
                                : 'bg-indigo-600 text-white hover:bg-indigo-500'
                            }`}
                          >
                            <span>
                              {isActiveSelected
                                ? isRtl
                                  ? 'المجتمع النشط'
                                  : 'Active Community'
                                : isRtl
                                  ? 'دخول المجتمع'
                                  : 'Enter Community'}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                          </button>

                          {!isOwner && (
                            confirmLeaveCommId === comm.id ? (
                              <div className="inline-flex items-center gap-1.5 text-[11px]">
                                <button
                                  type="button"
                                  disabled={leavingCommId === comm.id}
                                  onClick={() => handleLeaveCommunity(comm.id)}
                                  className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                                >
                                  {leavingCommId === comm.id ? '...' : (isRtl ? 'تأكيد' : 'Confirm')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmLeaveCommId(null)}
                                  className="rounded bg-slate-800 px-2 py-0.5 text-slate-300"
                                >
                                  {isRtl ? 'إلغاء' : 'Cancel'}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmLeaveCommId(comm.id)}
                                className="rounded-md border border-rose-800/40 bg-rose-950/20 px-2.5 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-950/50"
                              >
                                {isRtl ? 'مغادرة' : 'Leave'}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Inactive / Revoked / Pending Memberships Notice */}
            {(inactiveEntries.length > 0 || blockedNotices.length > 0) && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  <span>Inactive, Pending or Revoked Memberships</span>
                </h4>
                <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 overflow-hidden">
                  {inactiveEntries.map((item) => (
                    <div key={item.communityId} className="p-3.5 bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{item.communityName}</span>
                          <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded border border-rose-800/50 bg-rose-950/40 text-rose-300">
                            {item.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {item.statusReason ||
                            (item.status === 'pending'
                              ? 'Awaiting live bot admin verification in the Telegram group.'
                              : item.status === 'left'
                                ? 'You left the linked Discord server or Telegram group.'
                                : item.status === 'removed' || item.status === 'suspended'
                                  ? 'Access revoked or suspended by community moderation.'
                                  : 'Verification expired — please re-verify membership.')}
                        </p>
                      </div>
                      {(item.status === 'left' || item.status === 'verification_expired') && (
                        <a
                          href={`/api/discord/connect?mode=user&redirect=true&intent=member&returnTo=${encodeURIComponent('/?tab=member')}`}
                          target="_top"
                          className="rounded-md border border-indigo-600/40 bg-indigo-950/40 px-2.5 py-1 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-900/40 whitespace-nowrap"
                        >
                          Re-verify via Discord / Group /hub
                        </a>
                      )}
                    </div>
                  ))}
                  {blockedNotices
                    .filter((b) => !inactiveEntries.some((i) => i.communityId === b.communityId))
                    .map((notice) => (
                      <div key={notice.communityId} className="p-3.5 bg-slate-950/50 text-xs space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">{notice.communityName}</span>
                          <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded border border-rose-800/50 bg-rose-950/40 text-rose-300">
                            {notice.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400">{notice.reason}</p>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Unintegrated Discord Guilds Discovery Notice */}
            {unintegratedGuilds.length > 0 && (
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-indigo-300 flex items-center gap-2">
                  <Bot className="h-4 w-4" />
                  <span>Your Discord Servers Without Active Community OS Integration ({unintegratedGuilds.length})</span>
                </h4>
                <p className="text-xs text-slate-400">
                  We detected these Discord servers on your account, but they cannot be opened until their owner links the server and ensures the Community OS bot is active:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {unintegratedGuilds.map((g) => (
                    <div key={g.guildId} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs space-y-1">
                      <div className="font-semibold text-slate-200 truncate">{g.guildName}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {g.reason === 'not_linked' && 'Not linked to any Community OS workspace'}
                        {g.reason === 'bot_not_installed' && 'Bot not installed or disconnected in server'}
                        {g.reason === 'integration_inactive' && 'Integration paused / inactive'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Invite Code Redemption */}
            <form onSubmit={handleRedeemInvite} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">Redeem Community Invite Code</h3>
              </div>
              <p className="text-xs text-slate-400">
                Have an invite code from a group owner or Discord/Telegram admin? Enter it below to join immediately.
              </p>
              <div className="flex flex-col sm:flex-row gap-2 max-w-lg">
                <input
                  ref={inviteInputRef}
                  type="text"
                  required
                  value={inviteCodeInput}
                  onChange={(e) => setInviteCodeInput(e.target.value)}
                  placeholder="e.g., DEVFORGE-2026"
                  className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white font-mono uppercase"
                />
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 whitespace-nowrap"
                >
                  Redeem &amp; Join
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* SUBTAB: EVENTS RSVP & LIVE POLLS VOTING HUB */}
      {activeSubTab === 'events' && (
        <div className="space-y-6">
          {/* Active Polls */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Vote className="h-4 w-4 text-indigo-400" />
              <span>Community Polls & Governance Votes ({polls.length})</span>
            </h3>
            {polls.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-6 text-center text-xs text-slate-400">
                No active community polls right now.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {polls.map((poll) => {
                  const optimisticChoice = optimisticVotes[poll.id];
                  const adjustedAlts = poll.alternatives.map((alt) => {
                    if (!optimisticChoice) return alt;
                    const cleaned = alt.votes.filter((uid) => uid !== currentUser.id);
                    return alt.id === optimisticChoice ? { ...alt, votes: [...cleaned, currentUser.id] } : { ...alt, votes: cleaned };
                  });
                  const totalVotes = adjustedAlts.reduce((acc, a) => acc + a.votes.length, 0);
                  return (
                    <div key={poll.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-bold text-white">{poll.question}</h4>
                        <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded ${
                          poll.status === 'open' ? 'bg-indigo-950 text-indigo-300' : 'bg-slate-800 text-slate-400'
                        }`}>
                          {poll.status}
                        </span>
                      </div>
                      <div className="space-y-2">
                        {adjustedAlts.map((alt) => {
                          const voted = alt.votes.includes(currentUser.id);
                          const pct = totalVotes > 0 ? Math.round((alt.votes.length / totalVotes) * 100) : 0;
                          return (
                            <button
                              key={alt.id}
                              type="button"
                              disabled={poll.status === 'closed'}
                              onClick={() => handleCastVote(poll.id, alt.id)}
                              className={`w-full text-start rounded-lg border p-2.5 text-xs transition-colors ${
                                voted
                                  ? 'border-indigo-500/60 bg-indigo-950/40 text-white'
                                  : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-700'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium">{alt.text}</span>
                                <span className="font-mono text-[11px] tabular-nums text-slate-400">
                                  {alt.votes.length} ({pct}%)
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                        Total Votes: {totalVotes}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Events */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Calendar className="h-4 w-4 text-emerald-400" />
              <span>Upcoming Community Events ({events.length})</span>
            </h3>
            {events.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-6 text-center text-xs text-slate-400">
                No scheduled events yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {events.map((evt) => {
                  const serverHasRsvp = evt.rsvps.some((r) => r.userId === currentUser.id);
                  const hasRsvp = evt.id in optimisticRsvps ? optimisticRsvps[evt.id] : serverHasRsvp;
                  const rsvpCount = evt.rsvps.length + (hasRsvp === serverHasRsvp ? 0 : hasRsvp ? 1 : -1);
                  const isConfirmed = evt.confirmedAttendees.some((a) => a.userId === currentUser.id);
                  return (
                    <div key={evt.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold text-white">{evt.title}</h4>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-1">
                            <span>{new Date(evt.date).toLocaleString()}</span>
                            <span>·</span>
                            <span className="flex items-center gap-1">
                              <MapPin className="h-3 w-3 text-emerald-400" />
                              {evt.location}
                            </span>
                          </div>
                        </div>
                        {isConfirmed && (
                          <span className="text-[10px] font-mono bg-emerald-950 text-emerald-300 px-2 py-0.5 rounded">
                            ATTENDED
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300">{evt.description}</p>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {Math.max(0, rsvpCount)} RSVPs · {evt.confirmedAttendees.length} Confirmed
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleRsvp(evt.id, hasRsvp)}
                          className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                            hasRsvp
                              ? 'border border-emerald-500/40 bg-emerald-950/40 text-emerald-300 hover:bg-emerald-950'
                              : 'bg-indigo-600 text-white hover:bg-indigo-500'
                          }`}
                        >
                          {hasRsvp ? 'Going (Cancel RSVP)' : 'RSVP Now'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: MY TASKS, MILESTONES & HANDOFFS */}
      {activeSubTab === 'tasks' && (
        <div className="space-y-4">
          <p className="text-xs text-slate-400">
            Active deliverables assigned to you in QuestLoop. Toggle checklists, hand off tasks to teammates, and attach verifiable evidence URLs.
          </p>

          {/* Incoming Task Handoffs */}
          {incomingHandoffs.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 space-y-2.5">
              <h4 className="text-xs font-bold text-amber-300 flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4" />
                <span>Incoming Task Handoff Requests ({incomingHandoffs.length})</span>
              </h4>
              {incomingHandoffs.map((h) => (
                <div key={h.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-3 text-xs">
                  <div>
                    <div className="font-semibold text-white">Task ID: {h.taskId} (from {h.previousOwnerId})</div>
                    <p className="text-slate-300 text-[11px]">{h.contextNotes}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAcceptHandoff(h.id)}
                    className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 shrink-0"
                  >
                    Accept Handoff
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Request Handoff Drawer */}
          {handoffTaskId && (
            <form onSubmit={handleCreateHandoff} className="rounded-xl border border-slate-700 bg-slate-900/70 p-5 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                <ArrowRightLeft className="h-4 w-4 text-indigo-400" />
                <span>Request MoveSure Task Handoff</span>
              </h4>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Select Next Owner</label>
                <select
                  required
                  value={handoffTargetUserId}
                  onChange={(e) => setHandoffTargetUserId(e.target.value)}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
                >
                  <option value="">{isRtl ? 'اختر زميلاً في المجتمع...' : 'Choose teammate...'}</option>
                  {communityTeammates.map((u) => (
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
                <label className="text-[11px] text-slate-300 block mb-1">Handoff Context & Progress Notes</label>
                <textarea
                  rows={2}
                  required
                  value={handoffNotes}
                  onChange={(e) => setHandoffNotes(e.target.value)}
                  placeholder="Share branch links, current status, and remaining blockers..."
                  className="w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setHandoffTaskId(null)} className="px-3 py-1.5 text-xs text-slate-400">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="rounded-md bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500">
                  Send Handoff Request
                </button>
              </div>
            </form>
          )}

          {/* Evidence Submit Drawer */}
          {completingTaskId && (
            <form onSubmit={handleSubmitDeliverable} className="rounded-xl border border-indigo-600/60 bg-indigo-950/20 p-5 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-2">
                <Shield className="h-4 w-4 text-indigo-400" />
                <span>Submit Deliverable for Official Verification</span>
              </h4>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Verifiable Evidence URL (PR, Document, or Audit Report)</label>
                <input
                  type="url"
                  required
                  value={evidenceUrl}
                  onChange={(e) => setEvidenceUrl(e.target.value)}
                  placeholder="https://github.com/... or https://docs..."
                  className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">Completion Notes</label>
                <textarea
                  rows={2}
                  value={evidenceNotes}
                  onChange={(e) => setEvidenceNotes(e.target.value)}
                  placeholder="Explain how deliverable fulfills acceptance criteria..."
                  className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setCompletingTaskId(null)} className="px-3 py-1.5 text-xs text-slate-400 hover:text-white">
                  Cancel
                </button>
                <button type="submit" disabled={isSubmitting} className="rounded-md bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-50">
                  {isSubmitting ? (isRtl ? 'جاري الإرسال...' : 'Submitting...') : (isRtl ? 'إرسال للسجل الموثق' : 'Submit to Contribution Ledger')}
                </button>
              </div>
            </form>
          )}

          {/* Revision Requested Contributions Banner & Resubmit Drawer */}
          {myRevisionRequests.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-amber-300">
                  {isRtl
                    ? `مساهمات تتطلب تعديل أو أدلة إضافية (${myRevisionRequests.length})`
                    : `Contributions Requesting Revision (${myRevisionRequests.length})`}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectTab('trust')}
                  className="text-[11px] font-semibold text-indigo-300 hover:underline"
                >
                  {isRtl ? 'فتح سجل النزاعات والمراجعات' : 'Open Contribution Ledger & Shield'}
                </button>
              </div>
              {myRevisionRequests.map((rc) => (
                <div key={rc.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{rc.title}</span>
                    <span className="font-mono text-[10px] text-amber-300 bg-amber-950/60 px-2 py-0.5 rounded">
                      revision_requested
                    </span>
                  </div>
                  {rc.decisionReason && (
                    <p className="text-slate-300 text-[11px]">
                      <strong>{isRtl ? 'ملاحظة المراجع:' : 'Reviewer note:'}</strong> {rc.decisionReason}
                    </p>
                  )}
                  {resubmittingContribId === rc.id ? (
                    <form onSubmit={handleResubmitContribution} className="space-y-2 pt-2 border-t border-slate-800">
                      <input
                        type="url"
                        required
                        value={revisionUrl}
                        onChange={(e) => setRevisionUrl(e.target.value)}
                        placeholder="https://github.com/..."
                        className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                      />
                      <textarea
                        rows={2}
                        value={revisionNotes}
                        onChange={(e) => setRevisionNotes(e.target.value)}
                        placeholder={isRtl ? 'تفاصيل التعديل...' : 'Explain updated evidence...'}
                        className="w-full rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-white"
                      />
                      <div className="flex justify-end gap-2">
                        <button type="button" onClick={() => setResubmittingContribId(null)} className="px-2.5 py-1 text-xs text-slate-400">
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </button>
                        <button type="submit" disabled={isSubmitting} className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50">
                          {isSubmitting ? '...' : (isRtl ? 'إعادة الإرسال' : 'Resubmit Revision')}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setResubmittingContribId(rc.id);
                          setRevisionUrl(rc.evidence?.[0]?.url || '');
                          setRevisionNotes(rc.description || '');
                        }}
                        className="rounded-md bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-500"
                      >
                        {isRtl ? 'تعديل وإعادة إرسال الأدلة' : 'Update & Resubmit Evidence'}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {myTasks.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-8 text-center text-xs text-slate-400 space-y-2">
              <p>{isRtl ? 'لا توجد مهام مسندة لحسابك حالياً.' : 'No tasks currently assigned to your account.'}</p>
              {openBounties.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveSubTab('feed')}
                  className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                >
                  {isRtl ? `تصفح ${openBounties.length} مكافآت متاحة` : `Browse ${openBounties.length} Open Bounties`}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {myTasks.map((task) => {
                const isOverdue = task.status !== 'completed' && nowMs > 0 && Boolean(task.deadline) && new Date(task.deadline).getTime() < nowMs;
                return (
                <div key={task.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">{task.title}</span>
                    <div className="flex items-center gap-1.5">
                      {isOverdue && (
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-rose-950 text-rose-300 border border-rose-700/50">
                          {isRtl ? 'متأخرة' : 'OVERDUE'}
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-mono capitalize px-2 py-0.5 rounded ${
                          task.status === 'completed' ? 'bg-emerald-950 text-emerald-300' : 'bg-indigo-950 text-indigo-300'
                        }`}
                      >
                        {task.status.replace('_', ' ')}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-300">{task.description}</p>

                  <div className="space-y-1.5">
                    {task.checklist.map((c) => {
                      const key = `${task.id}:${c.id}`;
                      const isDone = key in optimisticChecklist ? optimisticChecklist[key] : c.completed;
                      return (
                        <div
                          key={c.id}
                          onClick={() => handleToggleChecklist(task.id, c.id, !isDone)}
                          className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer p-1 rounded hover:bg-slate-800/40"
                        >
                          {isDone ? (
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Circle className="h-3.5 w-3.5 text-slate-500" />
                          )}
                          <span className={isDone ? 'line-through text-slate-500' : ''}>{c.item}</span>
                        </div>
                      );
                    })}
                  </div>

                  {task.status !== 'completed' && (
                    <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => setHandoffTaskId(task.id)}
                        className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'تسليم المهمة لعضو آخر' : 'Hand Off Task'}</span>
                      </button>
                      <button
                        onClick={() => setCompletingTaskId(task.id)}
                        className="flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        <Shield className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'إرسال العمل مع الدليل' : 'Submit Work with Evidence'}</span>
                      </button>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 4: MY COMMITMENTS (PromiseGraph) */}
      {activeSubTab === 'commitments' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              {isRtl
                ? 'يفصل PromiseGraph الوعود والالتزامات الصريحة بمواعيد تسليم وسجل تدقيق عن النقاشات العابرة.'
                : 'PromiseGraph isolates explicit member promises with delivery dates and audit histories from casual conversation.'}
            </p>
            <button
              type="button"
              onClick={() => setIsCreatingCommitment((v) => !v)}
              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 shrink-0 self-start sm:self-auto"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{isRtl ? 'تسجيل التزام جديد' : 'Record New Commitment'}</span>
            </button>
          </div>

          {isCreatingCommitment && (
            <form onSubmit={handleCreateMemberCommitment} className="rounded-xl border border-indigo-500/40 bg-slate-900/70 p-4 space-y-3">
              <h4 className="text-xs font-bold text-white">
                {isRtl ? 'توثيق وعد / التزام تسليم رسمي' : 'Log Formal Delivery Commitment'}
              </h4>
              <div>
                <label className="text-[11px] text-slate-300 block mb-1">
                  {isRtl ? 'تفاصيل المخرج المتفق عليه' : 'Agreed Deliverable / Promise'} <span className="text-rose-400">*</span>
                </label>
                <textarea
                  required
                  rows={2}
                  value={newCommitmentText}
                  onChange={(e) => setNewCommitmentText(e.target.value)}
                  placeholder={isRtl ? 'اكتب الالتزام المحدد والنتيجة المتوقعة...' : 'State what you commit to deliver...'}
                  className="w-full rounded-md border border-slate-700 bg-slate-950 p-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {isRtl ? 'الطرف المنتظر للتسليم' : 'Expecting Delivery'}
                  </label>
                  <select
                    value={newCommitmentCounterparty}
                    onChange={(e) => setNewCommitmentCounterparty(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value={currentUser.id}>{currentUser.name} ({isRtl ? 'التزام ذاتي' : 'Self'})</option>
                    {communityTeammates.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">
                    {isRtl ? 'الموعد النهائي' : 'Deadline'}
                  </label>
                  <input
                    type="date"
                    value={newCommitmentDeadline}
                    onChange={(e) => setNewCommitmentDeadline(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingCommitment(false)}
                  className="px-3 py-1 text-xs text-slate-400 hover:text-white"
                >
                  {isRtl ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="rounded-md bg-indigo-600 px-3.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  {isSubmitting ? '...' : (isRtl ? 'حفظ الالتزام' : 'Save Commitment')}
                </button>
              </div>
            </form>
          )}

          {myCommitments.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-900/20 p-8 text-center text-xs text-slate-400">
              {isRtl ? 'لا توجد التزامات مسجلة لحسابك حالياً.' : 'No active commitments logged for your account.'}
            </div>
          ) : (
            <div className="space-y-3">
              {myCommitments.map((com) => {
                const counterpartyName = users.find((u) => u.id === com.expectingDeliveryId)?.name || com.expectingDeliveryId;
                const promisorName = users.find((u) => u.id === com.committedById)?.name || com.committedById;
                return (
                  <div key={com.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-white">
                        {com.committedById === currentUser.id
                          ? isRtl ? `التزامك تجاه ${counterpartyName}` : `You committed to ${counterpartyName}`
                          : isRtl ? `التزام من ${promisorName} تجاهك` : `${promisorName} committed to you`}
                      </span>
                      <span
                        className={`font-mono capitalize px-2 py-0.5 rounded text-[11px] ${
                          com.status === 'fulfilled'
                            ? 'bg-emerald-950 text-emerald-300'
                            : com.status === 'active'
                            ? 'bg-indigo-950 text-indigo-300'
                            : 'bg-rose-950 text-rose-300'
                        }`}
                      >
                        {com.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300">{com.agreedWhat}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-2 border-t border-slate-800/80">
                      <span className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        <span>
                          {isRtl ? 'الموعد النهائي:' : 'Deadline:'} {new Date(com.deadline).toLocaleDateString()}
                        </span>
                      </span>
                      {com.status === 'active' && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleUpdateMemberCommitment(com.id, 'fulfilled')}
                            className="rounded border border-emerald-600/40 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/50"
                          >
                            {isRtl ? 'تم التنفيذ' : 'Mark Fulfilled'}
                          </button>
                          <button
                            type="button"
                            disabled={isSubmitting}
                            onClick={() => handleUpdateMemberCommitment(com.id, 'disputed')}
                            className="rounded border border-rose-600/40 bg-rose-950/40 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-900/50"
                          >
                            {isRtl ? 'نزاع' : 'Dispute'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 5: MEMBER PASSPORT, PRIVACY EDITOR & PEER LEADERBOARD */}
      {activeSubTab === 'passport' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="relative h-16 w-16 overflow-hidden rounded-full border-2 border-indigo-500/40 bg-slate-800 shrink-0">
                  <Image
                    src={currentUser.avatar}
                    alt={currentUser.name}
                    fill
                    sizes="64px"
                    className="object-cover"
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">{currentUser.passport.displayName}</h3>
                  {getDisplayEmail(currentUser.email) && (
                    <span className="text-xs text-slate-400 font-mono">{getDisplayEmail(currentUser.email)}</span>
                  )}
                  <p className="text-xs text-slate-300 mt-1">{currentUser.passport.biography}</p>
                </div>
              </div>

              <div className="shrink-0 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingPassport((p) => !p)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Pencil className="h-3.5 w-3.5 text-indigo-400" />
                  <span>{isEditingPassport ? 'Cancel Edit' : 'Edit Passport & Privacy'}</span>
                </button>
                <a
                  href={`/p/${currentUser.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/10 hover:bg-indigo-600/20 px-3 py-1.5 text-xs font-semibold text-indigo-400 transition-all font-mono"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Public Passport</span>
                </a>
              </div>
            </div>

            {isEditingPassport ? (
              <form onSubmit={handleSavePassport} className="space-y-4 pt-4 border-t border-slate-800">
                <div>
                  <label className="text-[11px] text-slate-300 block mb-1">Member Biography</label>
                  <textarea
                    rows={2}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 p-2.5 text-xs text-white"
                  />
                </div>

                {/* Skills editor */}
                <div className="space-y-2">
                  <label className="text-[11px] text-slate-300 block">Declared Skills</label>
                  <div className="flex flex-wrap gap-2">
                    {editSkills.map((sk, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-200">
                        <span>{sk.name}</span>
                        {!sk.verified && (
                          <button
                            type="button"
                            onClick={() => setEditSkills((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-500 hover:text-rose-400"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2 max-w-md">
                    <input
                      type="text"
                      value={newSkillName}
                      onChange={(e) => setNewSkillName(e.target.value)}
                      placeholder="Add skill (e.g., Rust, Smart Contracts)..."
                      className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newSkillName.trim()) return;
                        setEditSkills((prev) => [...prev, { name: newSkillName.trim(), verified: false }]);
                        setNewSkillName('');
                      }}
                      className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700"
                    >
                      + Add Skill
                    </button>
                  </div>
                </div>

                {/* Portfolio Links editor */}
                <div className="space-y-2">
                  <label className="text-[11px] text-slate-300 block">Portfolio Links</label>
                  <div className="space-y-1">
                    {editPortfolioLinks.map((url, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2 text-xs bg-slate-950 px-3 py-1.5 rounded border border-slate-800">
                        <span className="truncate text-indigo-300">{url}</span>
                        <button
                          type="button"
                          onClick={() => setEditPortfolioLinks((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2 max-w-md">
                    <input
                      type="url"
                      value={newPortfolioUrl}
                      onChange={(e) => setNewPortfolioUrl(e.target.value)}
                      placeholder="https://github.com/..."
                      className="flex-1 rounded-md border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newPortfolioUrl.trim()) return;
                        setEditPortfolioLinks((prev) => [...prev, newPortfolioUrl.trim()]);
                        setNewPortfolioUrl('');
                      }}
                      className="rounded-md border border-slate-700 bg-slate-800 px-3 py-1 text-xs text-white hover:bg-slate-700"
                    >
                      + Add Link
                    </button>
                  </div>
                </div>

                {/* Privacy Switches */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input type="checkbox" checked={editIsPublic} onChange={(e) => setEditIsPublic(e.target.checked)} />
                    <span>Make Public Passport Page Accessible</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editPrivacy.showVerifiedOnly}
                      onChange={(e) => setEditPrivacy((p) => ({ ...p, showVerifiedOnly: e.target.checked }))}
                    />
                    <span>Show Verified Achievements Only</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editPrivacy.allowDiscovery}
                      onChange={(e) => setEditPrivacy((p) => ({ ...p, allowDiscovery: e.target.checked }))}
                    />
                    <span>Allow Opportunity Matching Discovery</span>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editPrivacy.allowCrossCommunitySharing}
                      onChange={(e) => setEditPrivacy((p) => ({ ...p, allowCrossCommunitySharing: e.target.checked }))}
                    />
                    <span>Allow Cross-Community Record Portability</span>
                  </label>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingPassport(false)}
                    className="px-3 py-1.5 text-xs text-slate-400"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="rounded-md bg-indigo-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    {isSubmitting ? 'Saving...' : 'Save Passport & Privacy'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="pt-3 border-t border-slate-800 space-y-2">
                <span className="text-xs font-bold text-slate-300 uppercase tracking-wider block">Skills Taxonomy</span>
                <div className="flex flex-wrap gap-2">
                  {currentUser.passport.skills.map((s, idx) => (
                    <span
                      key={idx}
                      className={`text-xs px-2.5 py-1 rounded-md border font-medium flex items-center gap-1.5 ${
                        s.verified
                          ? 'border-emerald-600/40 bg-emerald-950/20 text-emerald-300'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      {s.verified && <CheckCircle2 className="h-3 w-3 text-emerald-400" />}
                      <span>{s.name}</span>
                      {s.verified && <span className="text-[10px] text-emerald-400 font-mono">(Verified)</span>}
                      {(s.endorsementsCount || 0) > 0 && (
                        <span className="text-[10px] text-amber-300 font-mono tabular-nums">· {s.endorsementsCount} kudos</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Community Opt-In Leaderboard Redirect + Peer Skill Endorsements */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Award className="h-4 w-4 text-amber-400" />
                  <span>
                    {isRtl
                      ? 'تقدير مهارات الزملاء في المجتمع ولوحة المتصدرين'
                      : 'Community Peer Endorsements & Opt-In Leaderboard'}
                  </span>
                </h3>
                <p className="text-xs text-slate-400">
                  {isRtl
                    ? 'الترتيب الرسمي والشارات والسلاسل محصور داخل مجتمعك النشط في تبويب "اكتشف والعب" وفق إعدادات الخصوصية.'
                    : 'Community-scoped rankings, streaks, and badges live inside Discover & Play with full opt-in privacy.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('discover')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-600/20 hover:bg-indigo-600/30 px-3 py-1.5 text-xs font-semibold text-indigo-200"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{isRtl ? 'فتح اكتشف والعب والترتيب' : 'Open Discover & Leaderboard'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('passport')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  <Globe className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{isRtl ? 'سجل الإنجازات الكامل' : 'Full Outcomes Portfolio'}</span>
                </button>
              </div>
            </div>

            {endorsableTeammates.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-xs text-slate-400">
                {isRtl
                  ? 'اختر مجتمعاً نشطاً لتتمكن من تزكية مهارات زملائك داخل المجتمع.'
                  : 'Select an active community to endorse teammates in that community.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-800 rounded-lg border border-slate-800 overflow-hidden">
                {endorsableTeammates.map((peer) => (
                  <div key={peer.id} className="p-3.5 bg-slate-950/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1.5">
                      <span className="font-semibold text-white block">{peer.name}</span>
                      <div className="flex flex-wrap gap-1.5">
                        {peer.passport.skills.slice(0, 4).map((sk, sIdx) => (
                          <span key={sIdx} className="inline-flex items-center gap-1 rounded bg-slate-900 border border-slate-800 px-2 py-0.5 text-[11px] text-slate-300">
                            <span>{sk.name}</span>
                            <button
                              type="button"
                              onClick={() => handleEndorsePeer(peer.id, sk.name)}
                              title={`Endorse ${peer.name} for ${sk.name}`}
                              className="text-indigo-400 hover:text-indigo-300 inline-flex items-center gap-0.5 ms-1"
                            >
                              <ThumbsUp className="h-2.5 w-2.5" />
                              <span className="text-[10px] font-mono">+1</span>
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                    <Link
                      href={`/p/${peer.id}`}
                      className="text-[11px] font-mono text-indigo-300 hover:underline text-end shrink-0"
                    >
                      {isRtl ? 'عرض الجواز' : 'View Passport'}
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 6: DEDICATED DISCORD & TELEGRAM MEMBER SECTIONS (ZERO OVERLAP) */}
      {activeSubTab === 'identity' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">
                {isRtl ? 'ربط وإدارة حسابات ديسكورد وتيلغرام بشكل منفصل' : 'Dedicated Discord & Telegram Member Sections'}
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {isRtl
                  ? 'يمكنك البدء بمنصة واحدة فقط ثم إضافة المنصة الأخرى في أي وقت، أو توليد كود ربط مخصص لكل بوت.'
                  : 'Start with one platform and add the other anytime. Each platform has its own linking, unlink, and in-chat /connect verification flow.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* ============================================================== */}
            {/* DISCORD MEMBER SECTION                                         */}
            {/* ============================================================== */}
            <div className="rounded-2xl border border-[#5865F2]/35 bg-slate-900/50 p-5 space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-[#5865F2]/20 border border-[#5865F2]/40 flex items-center justify-center text-[#9aa8ff]">
                    <Bot className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">
                      {isRtl ? 'قسم ديسكورد للعضو' : 'Discord Member Account'}
                    </h4>
                    <span className="text-[11px] text-slate-400 font-mono">
                      OAuth2 & Slash Commands
                    </span>
                  </div>
                </div>
                {currentUser.identities?.discordId ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-mono text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'متصل' : 'Connected'}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 border border-slate-700 px-2.5 py-1 text-[11px] font-mono text-slate-400">
                    <span>{isRtl ? 'غير مربوط' : 'Not Linked'}</span>
                  </span>
                )}
              </div>

              {/* Linked Identity or OAuth CTA */}
              {currentUser.identities?.discordId ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-1 text-xs font-mono">
                    <div className="text-white font-semibold">
                      {formatSocialHandle(currentUser.identities.discordUsername) ||
                        (isRtl ? 'حساب Discord مرتبط' : 'Discord Connected')}
                    </div>
                    <div className="text-[11px] text-slate-500">Discord ID: {currentUser.identities.discordId}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`/api/discord/connect?mode=user&redirect=true&intent=member&returnTo=${encodeURIComponent('/?tab=member&subtab=identity')}`}
                      target="_top"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#5865F2]/40 bg-[#5865F2]/15 hover:bg-[#5865F2]/25 px-3 py-1.5 text-xs font-semibold text-[#9aa8ff] transition-all"
                    >
                      <Bot className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'تبديل / إعادة ربط Discord' : 'Re-link / Switch Discord'}</span>
                    </a>

                    {confirmUnlinkPlatform === 'discord' ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1 text-xs">
                        <span className="text-rose-200">{isRtl ? 'تأكيد؟' : 'Confirm?'}</span>
                        <button
                          type="button"
                          disabled={unlinkingPlatform === 'discord'}
                          onClick={() => handleUnlinkPlatform('discord')}
                          className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500"
                        >
                          {unlinkingPlatform === 'discord' ? '...' : (isRtl ? 'نعم' : 'Yes')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUnlinkPlatform(null)}
                          className="rounded bg-slate-800 px-2 py-0.5 text-slate-300"
                        >
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUnlinkPlatform('discord')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/30 hover:bg-rose-950/60 px-3 py-1.5 text-xs font-semibold text-rose-300 transition-colors"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'فك ربط Discord' : 'Unlink Discord'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isRtl
                      ? 'اربط حسابك في ديسكورد لاستلام المهام وتوثيق المساهمات واستخدام أوامر البوت.'
                      : 'Link your Discord account to claim bounties, verify contributions, and run slash commands.'}
                  </p>
                  <a
                    href={`/api/discord/connect?mode=user&redirect=true&intent=member&returnTo=${encodeURIComponent('/?tab=member&subtab=identity')}`}
                    target="_top"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#5865F2] hover:bg-[#4956e0] px-4 py-2 text-xs font-bold text-white transition-all shadow"
                  >
                    <Bot className="h-4 w-4" />
                    <span>{isRtl ? 'ربط ديسكورد عبر OAuth2' : 'Connect Discord via OAuth'}</span>
                  </a>
                </div>
              )}

              {/* Dedicated Discord /connect Verification Code */}
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Key className="h-3.5 w-3.5 text-[#9aa8ff]" />
                    <span>{isRtl ? 'ربط عبر كود داخل ديسكورد' : 'Link in Discord Chat (/connect)'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGeneratePlatformChallenge('discord')}
                    disabled={generatingPlatform === 'discord'}
                    className="rounded-lg border border-[#5865F2]/40 bg-[#5865F2]/15 hover:bg-[#5865F2]/25 px-3 py-1.5 text-[11px] font-semibold text-[#a5b2ff] disabled:opacity-50 whitespace-nowrap"
                  >
                    {generatingPlatform === 'discord'
                      ? isRtl ? 'جاري التوليد...' : 'Generating...'
                      : isRtl ? 'توليد كود Discord' : 'Generate Discord Code'}
                  </button>
                </div>

                {discordChallengeCode && (
                  <div className="rounded-xl border border-[#5865F2]/40 bg-slate-950 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <code className="text-sm font-mono font-bold text-white tracking-wider">
                        /connect code:{discordChallengeCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyPlatformCode('discord', `/connect ${discordChallengeCode}`)}
                        className="inline-flex items-center gap-1 rounded bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200 border border-slate-700"
                      >
                        {copiedPlatformCode === 'discord' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedPlatformCode === 'discord' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {isRtl
                        ? `شغّل الأمر /connect واختر code: ${discordChallengeCode} داخل أي قناة فيها بوت Community Outcome.`
                        : `Run /connect with code: ${discordChallengeCode} inside any Discord channel where the bot is installed.`}
                    </p>
                  </div>
                )}

                <div className="rounded-lg bg-slate-950/60 border border-slate-800/80 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 uppercase">
                    <Terminal className="h-3 w-3 text-[#9aa8ff]" />
                    <span>{isRtl ? 'أوامر العضو في ديسكورد' : 'Discord Member Commands'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-300">
                    <span>/hub · Action Hub</span>
                    <span>/requests · Open Needs</span>
                    <span>/tasks · Open Tasks</span>
                    <span>/mytasks · My Assigned</span>
                    <span>/passport · My Passport</span>
                    <span>/connect · Bind Profile</span>
                  </div>
                </div>
              </div>
            </div>

            {/* ============================================================== */}
            {/* TELEGRAM MEMBER SECTION                                        */}
            {/* ============================================================== */}
            <div id="telegram-connect" className="rounded-2xl border border-[#229ED9]/35 bg-slate-900/50 p-5 space-y-5">
              <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-[#229ED9]/20 border border-[#229ED9]/40 flex items-center justify-center text-[#5dc5f7]">
                    <Send className="h-5 w-5" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-white">
                      {isRtl ? 'قسم تيلغرام للعضو' : 'Telegram Member Account'}
                    </h4>
                    <span className="text-[11px] text-slate-400 font-mono">
                      Telegram OIDC &amp; @CommunityOutcomeBot
                    </span>
                  </div>
                </div>
                {currentUser.identities?.telegramId ? (
                  <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-500/30 px-2.5 py-1 text-[11px] font-mono text-sky-300">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{isRtl ? 'متصل' : 'Connected'}</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-800 border border-slate-700 px-2.5 py-1 text-[11px] font-mono text-slate-400">
                    <span>{isRtl ? 'غير مربوط' : 'Not Linked'}</span>
                  </span>
                )}
              </div>

              {/* Linked Identity or Telegram OIDC CTA */}
              {currentUser.identities?.telegramId ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 space-y-1 text-xs font-mono">
                    <div className="text-white font-semibold">
                      {formatSocialHandle(currentUser.identities.telegramUsername) ||
                        (isRtl ? 'حساب Telegram مرتبط' : 'Telegram Connected')}
                    </div>
                    <div className="text-[11px] text-slate-500">Telegram ID: {currentUser.identities.telegramId}</div>
                  </div>
                  <div className="space-y-2.5">
                    <TelegramLoginButton
                      mode="link"
                      size="medium"
                      intent="member"
                      entryTicket={entryTicket}
                      returnTo="/?tab=member&subtab=identity"
                      isRtl={isRtl}
                      onSuccess={(res) => {
                        if (entryTicket && res.nextUrl) {
                          window.location.assign(res.nextUrl);
                        } else {
                          onRefresh();
                        }
                      }}
                    />

                    {confirmUnlinkPlatform === 'telegram' ? (
                      <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/60 px-2.5 py-1 text-xs">
                        <span className="text-rose-200">{isRtl ? 'تأكيد؟' : 'Confirm?'}</span>
                        <button
                          type="button"
                          disabled={unlinkingPlatform === 'telegram'}
                          onClick={() => handleUnlinkPlatform('telegram')}
                          className="rounded bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-500"
                        >
                          {unlinkingPlatform === 'telegram' ? '...' : (isRtl ? 'نعم' : 'Yes')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmUnlinkPlatform(null)}
                          className="rounded bg-slate-800 px-2 py-0.5 text-slate-300"
                        >
                          {isRtl ? 'إلغاء' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUnlinkPlatform('telegram')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-900/50 bg-rose-950/30 hover:bg-rose-950/60 px-3 py-1.5 text-xs font-semibold text-rose-300 transition-colors"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                        <span>{isRtl ? 'فك ربط Telegram' : 'Unlink Telegram'}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {isRtl
                      ? 'اربط حسابك في تيليغرام عبر بوابة Telegram OpenID Connect الرسمية لاستعلام مهامك والتحقق من مجموعاتك واستلام التنبيهات.'
                      : 'Link your Telegram account via official Telegram OpenID Connect (OIDC) to verify group memberships, query tasks, and receive alerts.'}
                  </p>
                  <div className="space-y-2">
                    <TelegramLoginButton
                      mode="link"
                      size="medium"
                      intent="member"
                      entryTicket={entryTicket}
                      returnTo="/?tab=member&subtab=identity"
                      isRtl={isRtl}
                      onSuccess={(res) => {
                        if (entryTicket && res.nextUrl) {
                          window.location.assign(res.nextUrl);
                        } else {
                          onRefresh();
                        }
                      }}
                    />
                    <a
                      href="https://t.me/CommunityOutcomeBot?start=connect"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs text-slate-200 transition-all"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>{isRtl ? 'فتح @Bot' : 'Open @Bot'}</span>
                    </a>
                  </div>
                </div>
              )}

              {/* Dedicated Telegram /connect Verification Code */}
              <div className="border-t border-slate-800 pt-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                    <Key className="h-3.5 w-3.5 text-[#5dc5f7]" />
                    <span>{isRtl ? 'ربط عبر كود لبوت تيلغرام' : 'Link in Telegram Chat (/connect)'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGeneratePlatformChallenge('telegram')}
                    disabled={generatingPlatform === 'telegram'}
                    className="rounded-lg border border-[#229ED9]/40 bg-[#229ED9]/15 hover:bg-[#229ED9]/25 px-3 py-1.5 text-[11px] font-semibold text-[#6ecdf9] disabled:opacity-50 whitespace-nowrap"
                  >
                    {generatingPlatform === 'telegram'
                      ? isRtl ? 'جاري التوليد...' : 'Generating...'
                      : isRtl ? 'توليد كود Telegram' : 'Generate Telegram Code'}
                  </button>
                </div>

                {telegramChallengeCode && (
                  <div className="rounded-xl border border-[#229ED9]/40 bg-slate-950 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <code className="text-sm font-mono font-bold text-white tracking-wider">
                        /connect {telegramChallengeCode}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopyPlatformCode('telegram', `/connect ${telegramChallengeCode}`)}
                        className="inline-flex items-center gap-1 rounded bg-slate-800 hover:bg-slate-700 px-2.5 py-1 text-[11px] text-slate-200 border border-slate-700"
                      >
                        {copiedPlatformCode === 'telegram' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedPlatformCode === 'telegram' ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {isRtl
                        ? `أرسل الأمر /connect ${telegramChallengeCode} إلى @CommunityOutcomeBot في المحادثة الخاصة أو داخل الجروب.`
                        : `Send /connect ${telegramChallengeCode} directly to @CommunityOutcomeBot in DM or group chat.`}
                    </p>
                  </div>
                )}

                <div className="rounded-lg bg-slate-950/60 border border-slate-800/80 p-3 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 uppercase">
                    <Terminal className="h-3 w-3 text-[#5dc5f7]" />
                    <span>{isRtl ? 'أوامر العضو في تيلغرام' : 'Telegram Member Commands'}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] font-mono text-slate-300">
                    <span>/start · Welcome Menu</span>
                    <span>/requests · Open Needs</span>
                    <span>/tasks · Open Tasks</span>
                    <span>/mytasks · My Assigned</span>
                    <span>/passport · My Passport</span>
                    <span>/connect OS-XXXX · Bind</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
