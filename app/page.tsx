'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { Header, WorkspaceMode } from '@/components/Header';
import { AuthPortal } from '@/components/AuthPortal';
import { COMPANY_SUPPORT_EMAIL, buildSupportMailto } from '@/lib/constants/legal';
import type { MemberDiscoveryData } from '@/components/MemberWorkspace';

const SectionSkeleton = () => (
  <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
    <div className="h-32 rounded-xl border border-slate-800 bg-slate-900/40 animate-pulse" />
  </div>
);

const CommunityHero = dynamic(
  () => import('@/components/CommunityHero').then((m) => m.CommunityHero),
  { ssr: false }
);
const OwnerWorkspace = dynamic(
  () => import('@/components/OwnerWorkspace').then((m) => m.OwnerWorkspace),
  { ssr: false, loading: SectionSkeleton }
);
const MemberWorkspace = dynamic(
  () => import('@/components/MemberWorkspace').then((m) => m.MemberWorkspace),
  { ssr: false, loading: SectionSkeleton }
);
const CreateCommunityModal = dynamic(
  () => import('@/components/CreateCommunityModal').then((m) => m.CreateCommunityModal),
  { ssr: false }
);
const NeedSignalSection = dynamic(
  () => import('@/components/NeedSignalSection').then((m) => m.NeedSignalSection),
  { ssr: false, loading: SectionSkeleton }
);
const QuestLoopSection = dynamic(
  () => import('@/components/QuestLoopSection').then((m) => m.QuestLoopSection),
  { ssr: false, loading: SectionSkeleton }
);
const Poll2PlanSection = dynamic(
  () => import('@/components/Poll2PlanSection').then((m) => m.Poll2PlanSection),
  { ssr: false, loading: SectionSkeleton }
);
const ExpertsBookingSection = dynamic(
  () => import('@/components/ExpertsBookingSection').then((m) => m.ExpertsBookingSection),
  { ssr: false, loading: SectionSkeleton }
);
const TrustGraphSection = dynamic(
  () => import('@/components/TrustGraphSection').then((m) => m.TrustGraphSection),
  { ssr: false, loading: SectionSkeleton }
);
const PassportPortfolioSection = dynamic(
  () => import('@/components/PassportPortfolioSection').then((m) => m.PassportPortfolioSection),
  { ssr: false, loading: SectionSkeleton }
);
const LinkManagerSection = dynamic(
  () => import('@/components/LinkManagerSection').then((m) => m.LinkManagerSection),
  { ssr: false, loading: SectionSkeleton }
);
const KnowledgeSection = dynamic(
  () => import('@/components/KnowledgeSection').then((m) => m.KnowledgeSection),
  { ssr: false, loading: SectionSkeleton }
);
const OwnerAnalyticsSection = dynamic(
  () => import('@/components/OwnerAnalyticsSection').then((m) => m.OwnerAnalyticsSection),
  { ssr: false, loading: SectionSkeleton }
);
const AccountSettingsModal = dynamic(
  () => import('@/components/AccountSettingsModal').then((m) => m.AccountSettingsModal),
  { ssr: false }
);
const OnboardingChoiceModal = dynamic(
  () => import('@/components/OnboardingChoiceModal').then((m) => m.OnboardingChoiceModal),
  { ssr: false }
);
const PricingPlansSection = dynamic(
  () => import('@/components/PricingPlansSection').then((m) => m.PricingPlansSection),
  { ssr: false, loading: SectionSkeleton }
);
const PrivacyPoliciesSection = dynamic(
  () => import('@/components/PrivacyPoliciesSection').then((m) => m.PrivacyPoliciesSection),
  { ssr: false, loading: SectionSkeleton }
);
const CommandPalette = dynamic(
  () => import('@/components/CommandPalette').then((m) => m.CommandPalette),
  { ssr: false }
);
const FeatureDirectoryPanel = dynamic(
  () => import('@/components/FeatureDirectoryPanel').then((m) => m.FeatureDirectoryPanel),
  { ssr: false, loading: SectionSkeleton }
);

import { translations } from '@/lib/i18n';
import {
  Community,
  NeedSignalRequest,
  Offer,
  PlanTask,
  TaskHandoff,
  Intent,
  Poll,
  Commitment,
  Contribution,
  MutualAttestation,
  Dispute,
  OutcomePortfolioItem,
  PersonalGoal,
  SavedItem,
  OutcomeRecord,
  KnowledgeArticle,
  TrustedSourceCard,
  CommunityLink,
  AgentKitWorkflow,
  User,
  Language,
  OwnerActionItem,
  IdentityChallenge,
  NotificationItem,
  UserRole,
  CommunitySubscription,
  CommunityMembership,
  CommunityAnnouncement,
  CommunityInviteCode,
  ModerationAction,
  CommunityEvent,
  AuditLogItem,
  ScheduledPost,
  CommunityApiKey,
  OutboundWebhook,
  WebhookDelivery,
  BillingWorkspace,
  ExpertProfile,
  Appointment,
  WorkspaceSummary,
  BillingTargetSummary,
  CommunityExperienceState
} from '@/lib/types';
import { CommunityOutcomeAnalytics } from '@/lib/services/analytics';
import {
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  MessageSquare,
  LayoutGrid,
  CreditCard,
  Lock,
  Shield,
  Award,
  Link2,
  BookOpen,
  BarChart3,
  ListChecks,
  Compass,
  Vote,
  CalendarClock,
  UserCheck,
  Plus,
  Bell,
  X,
  FolderKanban,
  Timer,
  Lightbulb,
  MessageSquarePlus,
  Handshake,
  Trophy,
  Sparkles
} from 'lucide-react';

export default function HomePage() {
  const [lang, setLang] = useState<Language>('en');
  const [darkMode, setDarkMode] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<string>('hub');
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>('member');
  const [ownerSection, setOwnerSection] = useState<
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
  >('operations');
  const [memberSubTab, setMemberSubTab] = useState<
    'personal' | 'discover' | 'inbox' | 'feed' | 'communities' | 'events' | 'tasks' | 'commitments' | 'passport' | 'identity'
  >('personal');
  const explicitTabRef = React.useRef<boolean>(false);
  const explicitWorkspaceIntentRef = React.useRef<'owner' | 'member' | null>(null);
  const explicitDiscoveryRef = React.useRef<'auto' | 'select' | 'none' | null>(null);
  const explicitOnboardingModeRef = React.useRef<'auto' | 'select_target' | 'pick_owned' | 'pick_member' | null>(null);
  const explicitOnboardingProviderRef = React.useRef<'telegram' | 'discord' | 'email' | undefined>(undefined);
  const hasAppliedInitialRoleRef = React.useRef<boolean>(false);
  const fetchSeqRef = React.useRef<number>(0);
  const [currentCommunityId, setCurrentCommunityId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isCreateCommunityOpen, setIsCreateCommunityOpen] = useState<boolean>(false);
  const [mobileCreateOpen, setMobileCreateOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);
  const [initialInviteCode, setInitialInviteCode] = useState<string>('');
  const [pendingEntryTicket, setPendingEntryTicket] = useState<string>('');
  const [discoveryData, setDiscoveryData] = useState<MemberDiscoveryData | null>(null);
  const [discoveryNotice, setDiscoveryNotice] = useState<{
    status: string;
    provider?: string;
    communityName?: string;
  } | null>(null);

  // Real Authenticated User State
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [currentUserRole, setCurrentUserRole] = useState<UserRole>('guest');
  const [isAccountSettingsOpen, setIsAccountSettingsOpen] = useState<boolean>(false);
  const [isOnboardingOpen, setIsOnboardingOpen] = useState<boolean>(false);
  const [onboardingInitialPath, setOnboardingInitialPath] = useState<'owner' | 'member' | undefined>(undefined);
  const [onboardingMode, setOnboardingMode] = useState<'auto' | 'select_target' | 'pick_owned' | 'pick_member'>('auto');
  const [onboardingProviderHint, setOnboardingProviderHint] = useState<'telegram' | 'discord' | 'email' | undefined>(undefined);
  const [statusBanner, setStatusBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // App Data States
  const [communities, setCommunities] = useState<Community[]>([]);
  const [currentCommunity, setCurrentCommunity] = useState<Community | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [requests, setRequests] = useState<NeedSignalRequest[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [handoffs, setHandoffs] = useState<TaskHandoff[]>([]);
  const [intents, setIntents] = useState<Intent[]>([]);
  const [polls, setPolls] = useState<Poll[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [contributions, setContributions] = useState<Contribution[]>([]);
  const [attestations, setAttestations] = useState<MutualAttestation[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [portfolioItems, setPortfolioItems] = useState<OutcomePortfolioItem[]>([]);
  const [personalGoals, setPersonalGoals] = useState<PersonalGoal[]>([]);
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);
  const [outcomes, setOutcomes] = useState<OutcomeRecord[]>([]);
  const [links, setLinks] = useState<CommunityLink[]>([]);
  const [knowledge, setKnowledge] = useState<KnowledgeArticle[]>([]);
  const [sourceCards, setSourceCards] = useState<TrustedSourceCard[]>([]);
  const [agentKits, setAgentKits] = useState<AgentKitWorkflow[]>([]);
  const [recoveryCandidates, setRecoveryCandidates] = useState<any[]>([]);
  const [ownerActionItems, setOwnerActionItems] = useState<OwnerActionItem[]>([]);
  const [identityChallenges, setIdentityChallenges] = useState<IdentityChallenge[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [memberships, setMemberships] = useState<CommunityMembership[]>([]);
  const [announcements, setAnnouncements] = useState<CommunityAnnouncement[]>([]);
  const [inviteCodes, setInviteCodes] = useState<CommunityInviteCode[]>([]);
  const [moderationActions, setModerationActions] = useState<ModerationAction[]>([]);
  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [scheduledPosts, setScheduledPosts] = useState<ScheduledPost[]>([]);
  const [communityApiKeys, setCommunityApiKeys] = useState<CommunityApiKey[]>([]);
  const [outboundWebhooks, setOutboundWebhooks] = useState<OutboundWebhook[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<WebhookDelivery[]>([]);
  const [expertProfiles, setExpertProfiles] = useState<ExpertProfile[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [subscription, setSubscription] = useState<CommunitySubscription | undefined>(undefined);
  const [entitlements, setEntitlements] = useState<any>(undefined);
  const [analyticsRestricted, setAnalyticsRestricted] = useState<boolean>(false);
  const [billingWorkspace, setBillingWorkspace] = useState<BillingWorkspace | undefined>(undefined);
  const [workspaceSummary, setWorkspaceSummary] = useState<WorkspaceSummary | undefined>(undefined);
  const [ownedCommunities, setOwnedCommunities] = useState<Community[]>([]);
  const [billingTargets, setBillingTargets] = useState<BillingTargetSummary[]>([]);
  const [activeScopeKey, setActiveScopeKey] = useState<string>('');
  const [checkoutNotice, setCheckoutNotice] = useState<'pending' | 'success' | null>(null);
  const [experienceState, setExperienceState] = useState<CommunityExperienceState | null>(null);
  const [analytics, setAnalytics] = useState<CommunityOutcomeAnalytics>({
    totalRequests: 0,
    requestsWithOffers: 0,
    offersAccepted: 0,
    tasksAssigned: 0,
    tasksCompleted: 0,
    verifiedOutcomes: 0,
    disputedRecords: 0,
    uniqueContributors: 0,
    reviewBacklog: 0,
    firstMeaningfulActionsCount: 0,
    avgHoursToFirstOffer: 0,
    avgHoursToTaskCompletion: 0,
    categoryBreakdown: [],
    linkTotals: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
    eventAttendanceRate: 0
  });

  // Global Cmd/Ctrl + K Quick-Jump Shortcut, Theme & RTL Document Sync
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    document.documentElement.classList.toggle('cos-light-root', !darkMode);
  }, [darkMode]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
  }, [lang]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = setTimeout(() => {
      try {
        const savedTheme = localStorage.getItem('cos_theme');
        const savedLang = localStorage.getItem('cos_lang');
        if (savedTheme === 'light') {
          setDarkMode(false);
        }
        if (savedLang === 'ar' || savedLang === 'en') {
          setLang(savedLang);
        }
      } catch (err) {
        console.warn('[Home] failed reading preferences from localStorage:', err);
      }
    }, 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // Clean up any legacy localStorage tokens on load and handle OAuth / Invite callback URL parameters
  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.removeItem('community_os_session_token');
      const urlParams = new URLSearchParams(window.location.search);
      const tab = urlParams.get('tab');
      const section = urlParams.get('section');
      const onboarding = urlParams.get('onboarding');
      const subtab = urlParams.get('subtab');
      const communityIdParam = urlParams.get('communityId') || '';
      const scopeKeyParam = urlParams.get('scopeKey') || '';
      const discoveryParam = urlParams.get('discovery') as 'auto' | 'select' | 'none' | null;
      const entryStatusParam = urlParams.get('entry_status');
      const entryTicketParam = urlParams.get('entryTicket') || '';
      const authRequiredParam = urlParams.get('auth_required') || '';
      const communityNameParam = urlParams.get('community_name');
      const inviteParam = urlParams.get('invite');
      const savedInvite = sessionStorage.getItem('cos_pending_invite');
      const effectiveInvite = inviteParam || savedInvite || '';
      const connectedPlatform = urlParams.get('connected_platform');
      const guildId = urlParams.get('guild_id');
      const guildName = urlParams.get('guild_name');
      const loginSuccess = urlParams.get('login_success');
      const provider = urlParams.get('provider');
      const accountUpdated = urlParams.get('account_updated');
      const connected = urlParams.get('connected');
      const checkoutParam = urlParams.get('checkout');
      const refParam = urlParams.get('ref') || '';
      const requestIdParam = urlParams.get('requestId') || '';
      const taskIdParam = urlParams.get('taskId') || '';
      const returnToParam = urlParams.get('returnTo') || '';
      const oauthError = urlParams.get('discord_error') || urlParams.get('auth_error') || urlParams.get('error');

      if (refParam) {
        try {
          const seenKey = `cos_ref_clicked_${refParam}`;
          if (!sessionStorage.getItem(seenKey)) {
            sessionStorage.setItem(seenKey, '1');
            sessionStorage.setItem('cos_pending_ref', refParam);
            fetch(`/api/referrals?code=${encodeURIComponent(refParam)}`, { cache: 'no-store' }).catch(() => {});
          }
        } catch {
          // ignore storage errors
        }
      }

      if (inviteParam) {
        try {
          sessionStorage.setItem('cos_pending_invite', inviteParam);
        } catch (err) {
          console.warn('[Home] failed saving pending invite:', err);
        }
      }

      if (discoveryParam === 'auto' || discoveryParam === 'select' || discoveryParam === 'none') {
        explicitDiscoveryRef.current = discoveryParam;
      }

      const isDiscordGuildConnected = connectedPlatform === 'discord' && Boolean(guildId);
      const authMethodParam = urlParams.get('auth_method');
      const isIdentityLinkedRedirect =
        subtab === 'identity' ||
        authMethodParam === 'telegram_oidc' ||
        accountUpdated === 'discord_linked' ||
        connected === 'telegram' ||
        (Boolean(entryTicketParam) && authRequiredParam === 'telegram');

      const moduleTabs = [
        'hub',
        'requests',
        'tasks',
        'polls',
        'experts',
        'trust',
        'passport',
        'links',
        'knowledge',
        'analytics'
      ];
      const isModuleTab = Boolean(tab && moduleTabs.includes(tab));

      const isKnownTab =
        tab === 'member' ||
        tab === 'owner' ||
        tab === 'modules' ||
        tab === 'billing' ||
        tab === 'pricing' ||
        tab === 'integrations' ||
        tab === 'privacy' ||
        isModuleTab;

      if (provider === 'telegram' || provider === 'discord' || provider === 'email') {
        explicitOnboardingProviderRef.current = provider;
      }
      if (onboarding === 'owner' || onboarding === 'pick_owned' || onboarding === 'select_target') {
        explicitOnboardingModeRef.current = onboarding === 'owner' ? 'select_target' : onboarding;
      } else if (onboarding === 'pick_member') {
        explicitOnboardingModeRef.current = 'pick_member';
      }

      if (
        isKnownTab ||
        isDiscordGuildConnected ||
        isIdentityLinkedRedirect ||
        Boolean(onboarding) ||
        Boolean(effectiveInvite) ||
        Boolean(discoveryParam) ||
        Boolean(entryStatusParam) ||
        Boolean(entryTicketParam)
      ) {
        explicitTabRef.current = true;
        if (tab === 'owner' || isDiscordGuildConnected || onboarding === 'owner' || onboarding === 'pick_owned' || onboarding === 'select_target') {
          explicitWorkspaceIntentRef.current = 'owner';
        } else if (
          tab === 'member' ||
          onboarding === 'pick_member' ||
          Boolean(effectiveInvite) ||
          Boolean(discoveryParam) ||
          Boolean(entryStatusParam) ||
          Boolean(entryTicketParam)
        ) {
          explicitWorkspaceIntentRef.current = 'member';
        }
      }

      // Clean transient callback params from address bar without reload
      const transientKeys = [
        'session_token',
        'tab',
        'section',
        'onboarding',
        'subtab',
        'invite',
        'connected_platform',
        'guild_id',
        'guild_name',
        'status',
        'login_success',
        'provider',
        'account_updated',
        'connected',
        'discord_status',
        'discord_error',
        'auth_error',
        'discovery',
        'entry_status',
        'entryTicket',
        'auth_required',
        'auth_method',
        'community_name',
        'checkout',
        'ref',
        'requestId',
        'taskId',
        'error'
      ];
      let urlChanged = false;
      for (const k of transientKeys) {
        if (urlParams.has(k)) {
          urlParams.delete(k);
          urlChanged = true;
        }
      }
      if (urlChanged) {
        const cleanUrl = window.location.pathname + (urlParams.toString() ? `?${urlParams.toString()}` : '');
        window.history.replaceState({}, document.title, cleanUrl);
      }

      if (
        isKnownTab ||
        section ||
        onboarding ||
        isDiscordGuildConnected ||
        oauthError ||
        loginSuccess ||
        accountUpdated ||
        connected ||
        checkoutParam ||
        subtab === 'identity' ||
        Boolean(communityIdParam) ||
        Boolean(discoveryParam) ||
        Boolean(entryStatusParam) ||
        Boolean(effectiveInvite) ||
        Boolean(requestIdParam) ||
        Boolean(taskIdParam) ||
        Boolean(returnToParam)
      ) {
        const timer = setTimeout(() => {
          if (requestIdParam && !tab) {
            setWorkspaceMode('modules');
            setActiveTab('requests');
          } else if (taskIdParam && !tab) {
            setWorkspaceMode('modules');
            setActiveTab('tasks');
          }
          if (entryTicketParam) {
            setPendingEntryTicket(entryTicketParam);
          }

          if (communityIdParam && discoveryParam !== 'select' && discoveryParam !== 'none') {
            setCurrentCommunityId(communityIdParam);
            if (scopeKeyParam) setActiveScopeKey(scopeKeyParam);
          } else if (discoveryParam === 'select' || discoveryParam === 'none') {
            setCurrentCommunityId('');
            setActiveScopeKey('');
          }

          if (tab === 'owner' || tab === 'integrations' || isDiscordGuildConnected) {
            setWorkspaceMode('owner');
          } else if (
            tab === 'member' ||
            isIdentityLinkedRedirect ||
            Boolean(effectiveInvite) ||
            Boolean(discoveryParam) ||
            Boolean(entryStatusParam) ||
            Boolean(entryTicketParam)
          ) {
            setWorkspaceMode('member');
          } else if (tab === 'modules' || isModuleTab) {
            setWorkspaceMode('modules');
            if (isModuleTab && tab) {
              setActiveTab(tab);
            }
          } else if (tab === 'billing' || tab === 'pricing') {
            setWorkspaceMode('billing');
          } else if (tab === 'privacy') {
            setWorkspaceMode('privacy');
          }

          if (checkoutParam === 'pending' || checkoutParam === 'success') {
            setCheckoutNotice(checkoutParam);
          }

          if (section === 'connect' || tab === 'integrations' || isDiscordGuildConnected) {
            setOwnerSection('connect');
          } else if (section === 'pricing' || section === 'billing') {
            setWorkspaceMode('billing');
          }

          if (isIdentityLinkedRedirect) {
            setMemberSubTab('identity');
          } else if (
            effectiveInvite ||
            discoveryParam === 'select' ||
            discoveryParam === 'none' ||
            (entryStatusParam && entryStatusParam !== 'verified')
          ) {
            if (effectiveInvite) setInitialInviteCode(effectiveInvite);
            setMemberSubTab('communities');
          } else if (entryStatusParam === 'verified' || discoveryParam === 'auto') {
            setMemberSubTab('feed');
          }

          if ((entryTicketParam && authRequiredParam === 'telegram') || authMethodParam === 'telegram_oidc') {
            setStatusBanner({
              type: 'info',
              text: 'Sign in or link your Telegram account via Telegram OpenID Connect below to verify your group membership and enter the community.'
            });
          } else if (entryStatusParam && entryStatusParam !== 'verified') {
            setDiscoveryNotice({
              status: entryStatusParam,
              provider: provider || 'telegram',
              communityName: communityNameParam || undefined
            });
          } else if (discoveryParam === 'none') {
            setDiscoveryNotice({
              status: 'none',
              provider: provider || undefined
            });
          }

          if (provider === 'telegram' || provider === 'discord' || provider === 'email') {
            setOnboardingProviderHint(provider);
          }

          if (onboarding === 'owner' || onboarding === 'pick_owned' || onboarding === 'select_target') {
            setOnboardingInitialPath('owner');
            setOnboardingMode(onboarding === 'owner' ? 'select_target' : onboarding);
            setIsOnboardingOpen(true);
          } else if (onboarding === 'pick_member' || discoveryParam === 'select') {
            setOnboardingInitialPath('member');
            setOnboardingMode('pick_member');
            setIsOnboardingOpen(true);
          }

          if (isDiscordGuildConnected) {
            setStatusBanner({
              type: 'success',
              text: guildName
                ? `Discord server "${guildName}" linked to your community successfully!`
                : 'Discord server linked to your community successfully!'
            });
          } else if (entryStatusParam === 'verified') {
            setStatusBanner({
              type: 'success',
              text: communityNameParam
                ? `Verified live Telegram group membership for "${communityNameParam}".`
                : 'Verified live Telegram group membership!'
            });
          } else if (entryStatusParam && entryStatusParam !== 'verified') {
            setStatusBanner({
              type: 'error',
              text:
                entryStatusParam === 'pending'
                  ? 'Telegram group verification is pending admin bot permissions.'
                  : entryStatusParam === 'left'
                    ? 'You are not currently a member of that Telegram group.'
                    : entryStatusParam === 'removed'
                      ? 'Your membership in that community is removed or suspended.'
                      : entryStatusParam === 'mismatch'
                        ? 'Telegram account mismatch for this group entry ticket.'
                        : 'Group entry verification link expired or already used. Run /hub or /community inside the group again.'
            });
          } else if (oauthError) {
            setStatusBanner({ type: 'error', text: oauthError });
          } else if (accountUpdated === 'discord_linked') {
            setStatusBanner({ type: 'success', text: 'Your personal Discord account is now linked.' });
          } else if (connected === 'telegram') {
            setStatusBanner({ type: 'success', text: 'Your personal Telegram account is now linked.' });
          } else if (loginSuccess === 'true') {
            setStatusBanner({
              type: 'success',
              text:
                discoveryParam === 'select'
                  ? 'Signed in! Multiple verified communities matched — choose which community to open.'
                  : discoveryParam === 'none'
                    ? 'Signed in cleanly. No verified communities discovered yet — use /hub or /community in a Telegram group, sync Discord, or redeem an invite code.'
                    : provider === 'telegram'
                      ? 'Signed in cleanly with Telegram.'
                      : 'Signed in cleanly with Discord.'
            });
          }
        }, 0);
        return () => clearTimeout(timer);
      }
    } catch (err) {
      console.warn('[Home] failed parsing initial query params:', err);
    }
  }, []);

  const fetchData = React.useCallback(async (commId = currentCommunityId, silent = false, scopeKeyArg = activeScopeKey) => {
    const seq = ++fetchSeqRef.current;
    if (!silent) setIsRefreshing(true);
    try {
      // Credentials: 'include' sends the HttpOnly, Secure SameSite=Lax cookie automatically
      const query = new URLSearchParams({ communityId: commId });
      if (scopeKeyArg) query.set('scopeKey', scopeKeyArg);
      const res = await fetch(`/api/data?${query.toString()}`, {
        credentials: 'include',
        cache: 'no-store'
      });
      const json = (await res.json()) as any;
      if (seq !== fetchSeqRef.current) return;

      let discoveryJson: any = null;
      if (res.ok && json?.data?.authUser) {
        const discoveryRes = await fetch('/api/member/discovery', {
          credentials: 'include',
          cache: 'no-store'
        }).catch(() => null);
        if (seq !== fetchSeqRef.current) return;
        if (discoveryRes && discoveryRes.ok) {
          discoveryJson = await discoveryRes.json().catch(() => null);
        }
        if (discoveryJson?.success && discoveryJson.discovery) {
          setDiscoveryData(discoveryJson.discovery);
        }
      } else {
        setDiscoveryData(null);
      }

      if (!res.ok) {
        if (res.status === 403 && commId) {
          setStatusBanner({
            type: 'error',
            text: json?.error || 'Access denied: you do not hold an active verified membership in this community.'
          });
          setCurrentCommunity(null);
          setCurrentCommunityId('');
          setCurrentUserRole('guest');
          setWorkspaceMode('member');
          setMemberSubTab('communities');
          return;
        }
        setStatusBanner({ type: 'error', text: json?.error || 'Failed to load Community OS state.' });
        return;
      }

      if (json.success && json.data) {
        const d = json.data;
        const accessibleComms: Community[] = d.communities || [];
        setCommunities(accessibleComms);
        const foundComm = commId
          ? accessibleComms.find((c: Community) => c.id === commId) || d.currentCommunity || null
          : explicitDiscoveryRef.current === 'select' || explicitDiscoveryRef.current === 'none'
            ? null
            : d.currentCommunity || null;
        setCurrentCommunity(foundComm);
        if (foundComm && foundComm.id !== commId) {
          setCurrentCommunityId(foundComm.id);
        } else if (!foundComm && commId) {
          setCurrentCommunityId('');
        }
        setUsers(d.users || []);
        setRequests(d.requests || []);
        setOffers(d.offers || []);
        setTasks(d.tasks || []);
        setHandoffs(d.handoffs || []);
        setIntents(d.intents || []);
        setPolls(d.polls || []);
        setCommitments(d.commitments || []);
        setContributions(d.contributions || []);
        setAttestations(d.attestations || []);
        setDisputes(d.disputes || []);
        setPortfolioItems(d.portfolioItems || []);
        setPersonalGoals(d.personalGoals || []);
        setSavedItems(d.savedItems || []);
        setOutcomes(d.outcomes || []);
        setLinks(d.links || []);
        setKnowledge(d.knowledge || []);
        setSourceCards(d.sourceCards || []);
        setAgentKits(d.agentKits || []);
        setRecoveryCandidates(d.recoveryCandidates || []);
        setOwnerActionItems(d.ownerActionItems || []);
        setIdentityChallenges(d.identityChallenges || []);
        setMemberships(d.memberships || []);
        setAnnouncements(d.announcements || []);
        setInviteCodes(d.inviteCodes || []);
        setModerationActions(d.moderationActions || []);
        setEvents(d.events || []);
        setAuditLogs(d.auditLogs || []);
        setScheduledPosts(d.scheduledPosts || []);
        setCommunityApiKeys(d.communityApiKeys || []);
        setOutboundWebhooks(d.outboundWebhooks || []);
        setWebhookDeliveries(d.webhookDeliveries || []);
        setExpertProfiles(d.expertProfiles || []);
        setAppointments(d.appointments || []);
        setSubscription(d.subscription || undefined);
        setEntitlements(d.entitlements || undefined);
        setAnalyticsRestricted(Boolean(d.analyticsRestricted));
        setBillingWorkspace(d.billingWorkspace || undefined);
        setWorkspaceSummary(d.workspaceSummary || undefined);
        setOwnedCommunities(d.ownedCommunities || []);
        setBillingTargets(d.billingTargets || []);
        setExperienceState(d.experienceState || null);
        if (d.analytics) setAnalytics(d.analytics);

        // Authenticated user resolution via server session cookie
        if (d.authUser) {
          if (typeof window !== 'undefined') {
            const retParam = new URLSearchParams(window.location.search).get('returnTo') || '';
            if (retParam.startsWith('/') && !retParam.startsWith('//') && !retParam.startsWith('/\\')) {
              window.location.assign(retParam);
              return;
            }
          }
          const resolvedRole: UserRole = d.currentUserRole || 'guest';
          setAuthUser(d.authUser);
          setCurrentUserRole(resolvedRole);
          if (!hasAppliedInitialRoleRef.current) {
            hasAppliedInitialRoleRef.current = true;
            const ownedByAuthUser = accessibleComms.filter((c: Community) => c.ownerId === d.authUser.id);
            const firstOwned = ownedByAuthUser[0];
            const wantsOwner = explicitWorkspaceIntentRef.current === 'owner';
            const routingHint = discoveryJson?.discovery?.routingHint;
            const explicitModalMode = explicitOnboardingModeRef.current;

            if (explicitModalMode === 'pick_owned' || explicitModalMode === 'select_target') {
              setWorkspaceMode('owner');
              setOnboardingInitialPath('owner');
              setOnboardingMode(explicitModalMode);
              if (explicitOnboardingProviderRef.current) {
                setOnboardingProviderHint(explicitOnboardingProviderRef.current);
              }
              setIsOnboardingOpen(true);
            } else if (explicitModalMode === 'pick_member') {
              setWorkspaceMode('member');
              setMemberSubTab('communities');
              setOnboardingInitialPath('member');
              setOnboardingMode('pick_member');
              setIsOnboardingOpen(true);
            } else if (wantsOwner && firstOwned) {
              if (ownedByAuthUser.length > 1 && wantsOwner && !commId) {
                setWorkspaceMode('owner');
                setOnboardingInitialPath('owner');
                setOnboardingMode('pick_owned');
                setIsOnboardingOpen(true);
              } else {
                setCurrentCommunityId(firstOwned.id);
                setCurrentUserRole('community_owner');
                setWorkspaceMode('owner');
                setIsOnboardingOpen(false);
              }
            } else if (wantsOwner && ownedByAuthUser.length === 0) {
              setWorkspaceMode('owner');
              setOnboardingInitialPath('owner');
              setOnboardingMode('select_target');
              setIsOnboardingOpen(true);
            } else if (
              explicitWorkspaceIntentRef.current === 'member' ||
              (!explicitTabRef.current && !['platform_admin', 'community_owner', 'admin'].includes(resolvedRole))
            ) {
              setWorkspaceMode('member');
              if (routingHint === 'select_community') {
                setCurrentCommunityId('');
                setMemberSubTab('communities');
                setOnboardingInitialPath('member');
                setOnboardingMode('pick_member');
                setIsOnboardingOpen(true);
              } else if (routingHint === 'no_community') {
                setCurrentCommunityId('');
                setMemberSubTab('communities');
              } else if (!foundComm && (accessibleComms.length === 0 || accessibleComms.length > 1)) {
                setMemberSubTab('communities');
                if (accessibleComms.length > 1) {
                  setOnboardingInitialPath('member');
                  setOnboardingMode('pick_member');
                  setIsOnboardingOpen(true);
                }
              }
            }
          }
        } else {
          setAuthUser(null);
          setCurrentUserRole('guest');
        }

        const persistedNotifs: NotificationItem[] = Array.isArray(d.notifications) ? d.notifications : [];
        setNotifications(persistedNotifs);
      }
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Failed to load Community OS state.' });
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentCommunityId, activeScopeKey]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchData(currentCommunityId, false, activeScopeKey);
    }, 0);
    return () => clearTimeout(timer);
  }, [fetchData, currentCommunityId, activeScopeKey]);

  // Synchronize changes made in Telegram / Discord / Action Hubs automatically in real time
  useEffect(() => {
    if (!authUser?.id) return;
    const syncNow = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchData(currentCommunityId, true, activeScopeKey);
      }
    };
    const interval = setInterval(syncNow, 12000);
    document.addEventListener('visibilitychange', syncNow);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', syncNow);
    };
  }, [authUser?.id, currentCommunityId, activeScopeKey, fetchData]);

  const handleSelectCommunity = (id: string, nextScopeKey = '') => {
    explicitDiscoveryRef.current = null;
    setCurrentCommunityId(id);
    setActiveScopeKey(nextScopeKey);
    if (!id) {
      setCurrentCommunity(null);
      setCurrentUserRole('guest');
      return;
    }
    const targetComm = communities.find((c) => c.id === id);
    if (targetComm && authUser) {
      const mem = memberships.find((m) => m.communityId === id && m.userId === authUser.id);
      const isPlatformAdmin = authUser.platformRole === 'platform_admin';
      const isOwner = targetComm.ownerId === authUser.id || isPlatformAdmin;
      const newRole: UserRole = isPlatformAdmin
        ? 'platform_admin'
        : targetComm.ownerId === authUser.id
        ? 'community_owner'
        : mem?.role || 'guest';
      setCurrentUserRole(newRole);
      const isOwnerAdminRole = isOwner || newRole === 'admin';
      const hasGovernanceAccess = isOwnerAdminRole || ['moderator', 'reviewer', 'task_manager'].includes(newRole);
      if (!isOwnerAdminRole && activeTab === 'analytics') {
        setActiveTab('hub');
      }
      if (!hasGovernanceAccess && (workspaceMode === 'owner' || workspaceMode === 'billing')) {
        setWorkspaceMode('member');
        setStatusBanner({
          type: 'info',
          text:
            lang === 'ar'
              ? `تم الانتقال إلى مساحة العضو لأنك مشارك بدور عضو في "${targetComm.name}".`
              : `Switched to Member Space — you participate in "${targetComm.name}" as a ${newRole}.`
        });
      }
    }
  };

  const handleToggleLang = () => {
    setLang((prev) => {
      const next = prev === 'en' ? 'ar' : 'en';
      try {
        localStorage.setItem('cos_lang', next);
      } catch (err) {
        console.warn('[Home] failed saving language preference:', err);
      }
      return next;
    });
  };

  const handleToggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('cos_theme', next ? 'dark' : 'light');
        document.documentElement.classList.toggle('cos-light-root', !next);
      } catch (err) {
        console.warn('[Home] failed saving theme preference:', err);
      }
      return next;
    });
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include'
      });
      try {
        localStorage.removeItem('community_os_session_token');
      } catch (err) {
        console.warn('[Home] failed clearing legacy session token:', err);
      }
      setAuthUser(null);
      setCurrentUserRole('guest');
      setCurrentCommunityId('');
      setCurrentCommunity(null);
      setDiscoveryData(null);
      setDiscoveryNotice(null);
      setPendingEntryTicket('');
      setStatusBanner(null);
      hasAppliedInitialRoleRef.current = false;
      explicitTabRef.current = false;
      explicitWorkspaceIntentRef.current = null;
      explicitDiscoveryRef.current = null;
      explicitOnboardingModeRef.current = null;
      explicitOnboardingProviderRef.current = undefined;
      setWorkspaceMode('member');
      await fetchData('');
    } catch (err: any) {
      setStatusBanner({ type: 'error', text: err?.message || 'Failed to sign out cleanly.' });
    }
  };

  const handleOnboardingSelect = async (
    role: 'owner' | 'member',
    details?: { communityName?: string; inviteCode?: string }
  ) => {
    if (role === 'owner') {
      setWorkspaceMode('owner');
      setCurrentUserRole('community_owner');
      if (details?.communityName && authUser) {
        try {
          const res = await fetch('/api/data', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({
              action: 'create_community',
              payload: {
                name: details.communityName,
                description: `${details.communityName} community workspace.`,
                ownerId: authUser.id
              }
            })
          });
          const json = (await res.json()) as any;
          const created = json.result || json.community;
          if (!res.ok || !json.success) {
            setStatusBanner({ type: 'error', text: json.error || 'Failed to create initial community.' });
          } else if (created) {
            handleCommunityCreated(created);
            setStatusBanner({ type: 'success', text: `Community "${created.name}" created! You are the Community Owner.` });
            return;
          }
        } catch (e: any) {
          setStatusBanner({ type: 'error', text: e?.message || 'Failed to create community during onboarding.' });
        }
      }
    } else {
      setWorkspaceMode('member');
      setCurrentUserRole('member');
      if (details?.inviteCode && authUser) {
        try {
          const res = await fetch('/api/data', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({
              action: 'redeem_invite_code',
              payload: { code: details.inviteCode, userId: authUser.id }
            })
          });
          const json = (await res.json()) as any;
          if (!res.ok || !json.success) {
            setStatusBanner({ type: 'error', text: json.error || 'Could not redeem invite code.' });
          } else {
            const joinedComm = json.result?.community;
            if (joinedComm) setCurrentCommunityId(joinedComm.id);
            setStatusBanner({
              type: 'success',
              text: `Joined ${joinedComm?.name || 'community'} cleanly!`
            });
          }
        } catch (e: any) {
          setStatusBanner({ type: 'error', text: e?.message || 'Failed to redeem invite code.' });
        }
      }
    }
    await fetchData(currentCommunityId);
  };

  const handleCommunityCreated = (newComm: Community) => {
    setCommunities((prev) => [newComm, ...prev.filter((c) => c.id !== newComm.id)]);
    setCurrentCommunityId(newComm.id);
    setCurrentCommunity(newComm);
    setCurrentUserRole('community_owner');
    setWorkspaceMode('owner');
  };

  const currentUser = authUser || users[0] || {
    id: 'usr_guest',
    name: 'Guest Visitor',
    email: 'guest@communityos.org',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&h=256&q=80',
    bio: 'Community member exploring public outcomes.',
    platformRole: 'user' as const,
    createdAt: '2026-01-10T09:00:00Z',
    identities: {},
    passport: {
      displayName: 'Guest Visitor',
      biography: 'Exploring decentralized community outcomes.',
      skills: [],
      interests: [],
      languages: ['English'],
      collaborationPreferences: 'Open to learning and participating.',
      portfolioLinks: [],
      isPublic: true
    },
    privacy: {
      showBio: true,
      showSkills: true,
      showVerifiedOnly: false,
      allowDiscovery: true,
      allowCrossCommunitySharing: false,
      shareableRecordIds: []
    }
  };

  const t = translations[lang];
  const isActiveOwnerOrAdmin =
    ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole) ||
    Boolean(currentCommunity && authUser && currentCommunity.ownerId === authUser.id);
  const allOwnedComms = authUser
    ? ownedCommunities.length > 0
      ? ownedCommunities
      : communities.filter((c) => c.ownerId === authUser.id)
    : [];
  const canViewBilling = isActiveOwnerOrAdmin || allOwnedComms.length > 0;
  const matchedHeroTarget =
    billingTargets.find((bt) => bt.scopeKey === activeScopeKey) ||
    billingTargets.find((bt) => bt.communityId === currentCommunity?.id && bt.platform !== 'community') ||
    billingTargets.find((bt) => bt.communityId === currentCommunity?.id);

  if (isLoading) {
    return (
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="min-h-screen bg-[#070b14] flex items-center justify-center">
        <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
          <span className="h-2 w-2 rounded-full bg-indigo-500 animate-ping" />
          <span>{lang === 'ar' ? 'جاري تحميل حالة Community OS...' : 'Loading Community OS State...'}</span>
        </div>
      </div>
    );
  }

  // 1. AUTHENTICATION MUST BE THE ENTRY POINT
  if (!authUser) {
    const returnToParam =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('returnTo') || '' : '';
    const safeReturnTo =
      returnToParam.startsWith('/') && !returnToParam.startsWith('//') && !returnToParam.startsWith('/\\')
        ? returnToParam
        : '';

    return (
      <AuthPortal
        lang={lang}
        onToggleLang={handleToggleLang}
        returnTo={safeReturnTo || undefined}
        entryTicket={pendingEntryTicket || undefined}
        inviteCode={initialInviteCode || undefined}
        externalError={statusBanner?.type === 'error' ? statusBanner.text : null}
        onDismissExternalError={() => setStatusBanner(null)}
        onAuthenticated={(user, defaultWorkspace, isNewSignup, details) => {
          if (safeReturnTo && typeof window !== 'undefined') {
            window.location.assign(safeReturnTo);
            return;
          }
          explicitTabRef.current = true;
          explicitWorkspaceIntentRef.current = defaultWorkspace;
          explicitOnboardingProviderRef.current = details?.provider;
          setOnboardingProviderHint(details?.provider);
          hasAppliedInitialRoleRef.current = false;
          setAuthUser(user);
          setWorkspaceMode(defaultWorkspace);
          const ownedByUser = communities.filter((c) => c.ownerId === user.id);

          if (defaultWorkspace === 'owner' && ownedByUser.length === 1) {
            explicitOnboardingModeRef.current = null;
            setCurrentCommunityId(ownedByUser[0].id);
            setCurrentUserRole('community_owner');
            setOnboardingInitialPath(undefined);
            setOnboardingMode('auto');
            setIsOnboardingOpen(false);
            fetchData(ownedByUser[0].id);
            return;
          }
          if (defaultWorkspace === 'owner') {
            if (ownedByUser.length > 1) {
              explicitOnboardingModeRef.current = 'pick_owned';
              setOnboardingInitialPath('owner');
              setOnboardingMode('pick_owned');
              setIsOnboardingOpen(true);
            } else {
              // Wait for hydrated fetchData() to check owned communities before forcing target selector
              explicitOnboardingModeRef.current = null;
              setOnboardingInitialPath('owner');
              setOnboardingMode('auto');
              setIsOnboardingOpen(false);
            }
            setCurrentCommunityId('');
            fetchData('');
            return;
          }
          if (isNewSignup) {
            explicitOnboardingModeRef.current = 'auto';
            setOnboardingInitialPath(defaultWorkspace);
            setOnboardingMode('auto');
            setIsOnboardingOpen(true);
          } else {
            explicitOnboardingModeRef.current = null;
            setOnboardingInitialPath(undefined);
            setOnboardingMode('auto');
            setIsOnboardingOpen(false);
            setCurrentCommunityId('');
          }
          fetchData('');
        }}
      />
    );
  }

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className={`min-h-screen ${darkMode ? 'dark bg-[#090d16] text-slate-100' : 'cos-light bg-slate-50 text-slate-900'} font-sans transition-colors`}
    >
      {isRefreshing && (
        <div
          aria-hidden="true"
          className="fixed top-0 left-0 right-0 z-[60] h-0.5 bg-gradient-to-r from-indigo-500 via-sky-400 to-emerald-400"
        />
      )}
      {/* Top Header with Dual Workspace Selector & Zero-Fabrication Switch */}
      <Header
        lang={lang}
        onToggleLang={handleToggleLang}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        communities={communities}
        currentCommunityId={currentCommunityId}
        onSelectCommunity={(id) => handleSelectCommunity(id, '')}
        billingTargets={billingTargets}
        activeScopeKey={activeScopeKey}
        onSelectScope={(commId, sk) => handleSelectCommunity(commId, sk || '')}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenCreateRequest={() => {
          if (!currentCommunityId) {
            setWorkspaceMode('member');
            setMemberSubTab('communities');
          } else {
            setWorkspaceMode('modules');
            setActiveTab('requests');
          }
        }}
        onRefresh={() => fetchData(currentCommunityId)}
        isRefreshing={isRefreshing}
        workspaceMode={workspaceMode}
        onSelectWorkspaceMode={setWorkspaceMode}
        onOpenPersonalSpace={() => {
          setWorkspaceMode('member');
          setMemberSubTab('personal');
        }}
        onOpenMyCommunities={() => {
          setWorkspaceMode('member');
          setMemberSubTab('communities');
        }}
        activeMemberSubTab={memberSubTab}
        onSelectOwnerSection={(sec) => setOwnerSection(sec)}
        authUser={authUser}
        currentUserRole={currentUserRole}
        memberships={memberships}
        onSignOut={handleSignOut}
        onOpenCreateCommunity={() => setIsCreateCommunityOpen(true)}
        onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
        onOpenSearch={() => setIsCommandPaletteOpen(true)}
        onOpenTargetPicker={(targetMode) => {
          setOnboardingInitialPath(targetMode === 'pick_owned' ? 'owner' : 'member');
          setOnboardingMode(targetMode);
          setIsOnboardingOpen(true);
        }}
      />

      {/* Main Content Viewport (Fully Responsive Desktop, Tablet & Mobile) */}
      <div className="w-full">
      <main className="min-h-[calc(100vh-140px)] pb-24 lg:pb-8">
        {statusBanner && (
          <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
            <div
              className={`rounded-xl border p-3.5 text-xs flex items-center justify-between gap-3 ${
                statusBanner.type === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-300'
                  : statusBanner.type === 'error'
                  ? 'border-rose-500/40 bg-rose-950/40 text-rose-300'
                  : 'border-indigo-500/40 bg-indigo-950/40 text-indigo-300'
              }`}
            >
              <span>{statusBanner.text}</span>
              <button
                type="button"
                onClick={() => setStatusBanner(null)}
                className="text-slate-400 hover:text-white px-1"
              >
                ✕
              </button>
            </div>
          </div>
        )}

        {isLoading ? (
          <div className="flex h-96 items-center justify-center">
            <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
              <span className="h-2 w-2 rounded-full bg-indigo-500 animate-ping" />
              <span>{lang === 'ar' ? 'جاري تحميل حالة Community OS...' : 'Loading Community OS State...'}</span>
            </div>
          </div>
        ) : (
          <div>
            {/* WORKSPACE MODE 1: OWNER WORKSPACE */}
            {workspaceMode === 'owner' && !currentCommunity && (
              <div className="mx-auto max-w-2xl px-4 py-16 text-center space-y-4">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6 sm:p-8 space-y-4">
                  <h2 className="text-lg font-bold text-white">
                    {lang === 'ar' ? 'اختر خادماً أو مجموعة لبدء الإدارة' : 'No Community Selected Yet'}
                  </h2>
                  <p className="text-xs text-slate-400">
                    {lang === 'ar'
                      ? 'حدّد مجموعات تيلغرام أو خوادم ديسكورد التي تديرها وقرّر توحيدها أو فصلها، أو أنشئ مساحة عمل جديدة.'
                      : 'Select the Discord servers and Telegram groups you manage (unified or separate), or create a standalone workspace.'}
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setOnboardingInitialPath('owner');
                        setOnboardingMode('select_target');
                        setIsOnboardingOpen(true);
                      }}
                      className="min-h-[42px] rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      {lang === 'ar' ? 'اختيار مجموعات تيلغرام / خوادم ديسكورد' : 'Select Discord Servers / Telegram Groups'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsCreateCommunityOpen(true)}
                      className="min-h-[42px] rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
                    >
                      {lang === 'ar' ? '+ إنشاء مجتمع يدوياً' : '+ Create Community Manually'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {workspaceMode === 'owner' && currentCommunity && (
              <OwnerWorkspace
                community={currentCommunity}
                currentUser={currentUser}
                currentUserRole={currentUserRole}
                users={users}
                memberships={memberships}
                requests={requests}
                offers={offers}
                tasks={tasks}
                contributions={contributions}
                disputes={disputes}
                knowledge={knowledge}
                links={links}
                events={events}
                announcements={announcements}
                inviteCodes={inviteCodes}
                auditLogs={auditLogs}
                moderationActions={moderationActions}
                scheduledPosts={scheduledPosts}
                communityApiKeys={communityApiKeys}
                outboundWebhooks={outboundWebhooks}
                webhookDeliveries={webhookDeliveries}
                ownerActionItems={ownerActionItems}
                lang={lang}
                subscription={subscription}
                entitlements={entitlements}
                billingWorkspace={billingWorkspace}
                workspaceSummary={workspaceSummary}
                ownedCommunities={allOwnedComms}
                billingTargets={billingTargets}
                activeScopeKey={activeScopeKey}
                onSelectScope={(commId, sk) => handleSelectCommunity(commId, sk || '')}
                onSelectCommunity={(commId) => handleSelectCommunity(commId, '')}
                checkoutNotice={checkoutNotice}
                onDismissCheckoutNotice={() => setCheckoutNotice(null)}
                onRefresh={() => fetchData(currentCommunityId)}
                onSelectTab={(tab) => {
                  setWorkspaceMode('modules');
                  setActiveTab(tab);
                }}
                onSwitchToMemberSpace={() => setWorkspaceMode('member')}
                onOpenPrivacy={() => setWorkspaceMode('privacy')}
                onOpenBilling={() => setWorkspaceMode('billing')}
                onOpenCreateCommunity={() => setIsCreateCommunityOpen(true)}
                previewOutcomeId={outcomes.find((o) => o.shareable && o.confirmationStatus === 'verified')?.id}
                initialSection={ownerSection}
                experienceState={experienceState}
              />
            )}

            {/* WORKSPACE MODE 2: MEMBER WORKSPACE */}
            {workspaceMode === 'member' && (
              <MemberWorkspace
                currentUser={currentUser}
                users={users}
                communities={communities}
                currentCommunityId={currentCommunityId}
                onSelectCommunity={handleSelectCommunity}
                ownedCommunities={communities.filter((c) => authUser && c.ownerId === authUser.id)}
                onSwitchToOwnedCommunity={(commId) => {
                  handleSelectCommunity(commId);
                  setOwnerSection('operations');
                  setWorkspaceMode('owner');
                }}
                memberships={memberships}
                announcements={announcements}
                events={events}
                polls={polls}
                handoffs={handoffs}
                outcomes={outcomes}
                requests={requests}
                offers={offers}
                tasks={tasks}
                commitments={commitments}
                contributions={contributions}
                portfolioItems={portfolioItems}
                personalGoals={personalGoals}
                savedItems={savedItems}
                notifications={notifications}
                identityChallenges={identityChallenges}
                lang={lang}
                initialSubTab={memberSubTab}
                experienceState={experienceState}
                entitlements={entitlements}
                initialInviteCode={initialInviteCode}
                onClearInitialInvite={() => {
                  setInitialInviteCode('');
                  try {
                    sessionStorage.removeItem('cos_pending_invite');
                  } catch (err) {
                    console.warn('[Home] failed removing pending invite:', err);
                  }
                }}
                onOpenAccountSettings={() => setIsAccountSettingsOpen(true)}
                onRefresh={() => fetchData(currentCommunityId)}
                onSelectUser={() => {}}
                discoveryData={discoveryData}
                discoveryNotice={discoveryNotice}
                onDismissDiscoveryNotice={() => setDiscoveryNotice(null)}
                onOpenMemberTargetPicker={() => {
                  setOnboardingInitialPath('member');
                  setOnboardingMode('pick_member');
                  setIsOnboardingOpen(true);
                }}
                entryTicket={pendingEntryTicket || undefined}
                onSelectTab={(tab) => {
                  const normalized = tab.toLowerCase();
                  if (normalized === 'billing' || normalized === 'pricing') {
                    setWorkspaceMode('billing');
                  } else if (normalized === 'owner') {
                    setWorkspaceMode('owner');
                  } else if (normalized === 'member') {
                    setWorkspaceMode('member');
                  } else {
                    setWorkspaceMode('modules');
                    setActiveTab(tab);
                  }
                }}
              />
            )}

            {/* WORKSPACE MODE 3: ALL MODULES & SPECIFIC VIEWS */}
            {workspaceMode === 'modules' && (
              <div>
                {/* Community Hero Header */}
                {currentCommunity && (
                  <CommunityHero
                    community={currentCommunity}
                    analytics={analytics}
                    lang={lang}
                    isOwnerOrAdmin={isActiveOwnerOrAdmin}
                    activeScopeLabel={
                      matchedHeroTarget
                        ? `${matchedHeroTarget.platform.toUpperCase()}: ${matchedHeroTarget.label}`
                        : undefined
                    }
                    activeScopeTier={matchedHeroTarget?.tier}
                    onOpenCreateRequest={() => setActiveTab('requests')}
                    onSelectTab={setActiveTab}
                    onReturnWorkspace={() => setWorkspaceMode(isActiveOwnerOrAdmin ? 'owner' : 'member')}
                    onOpenBots={() => {
                      setOwnerSection('connect');
                      setWorkspaceMode('owner');
                    }}
                  />
                )}

                {/* Organized Role-Aware Feature Directory */}
                <div className="border-b border-slate-800/80 bg-slate-950/60">
                  <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-300">
                        {lang === 'ar'
                          ? isActiveOwnerOrAdmin
                            ? 'خريطة الميزات المنظمة — الإدارة والتنسيق والثقة والربط'
                            : 'ميزات العضو — الطلبات والمهام والتصويت والسجل الموثق'
                          : isActiveOwnerOrAdmin
                            ? 'Organized Feature Directory — Collaboration, Trust & Ops'
                            : 'Member Modules — Collaboration, Outcomes & Passport'}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab('directory')}
                          className={`rounded-md border px-3 py-1.5 text-[11px] font-semibold transition-colors ${
                            activeTab === 'directory'
                              ? 'border-indigo-400 bg-indigo-600/30 text-white'
                              : 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-900/40'
                          }`}
                        >
                          {lang === 'ar' ? 'دليل الميزات الكامل (بحث)' : 'Full Feature Directory'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setWorkspaceMode(isActiveOwnerOrAdmin ? 'owner' : 'member')}
                          className="rounded-md border border-indigo-500/35 bg-indigo-500/10 px-3 py-1.5 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-500/20 transition-colors"
                        >
                          {lang === 'ar' ? 'العودة لمساحة العمل' : 'Back to Workspace'}
                        </button>
                      </div>
                    </div>
                    <div className={`grid grid-cols-1 ${isActiveOwnerOrAdmin ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-2.5`}>
                      {[
                        {
                          groupTitle: lang === 'ar' ? '1. التعاون والطلبات' : '1. Collaboration',
                          items: [
                            { id: 'hub', label: t.navigation.hub, icon: Compass },
                            { id: 'requests', label: t.navigation.requests, icon: MessageSquare },
                            { id: 'tasks', label: t.navigation.tasks, icon: ListChecks },
                            { id: 'polls', label: lang === 'ar' ? 'التصويت والوعود' : 'Polls & Promises', icon: Vote },
                            { id: 'experts', label: lang === 'ar' ? 'الخبراء والمواعيد' : 'Experts & Hours', icon: CalendarClock }
                          ]
                        },
                        {
                          groupTitle: lang === 'ar' ? '2. الثقة والنمو' : '2. Trust & Growth',
                          items: [
                            { id: 'trust', label: t.navigation.contributions, icon: Shield },
                            { id: 'passport', label: t.navigation.passport, icon: Award },
                            { id: 'links', label: t.navigation.links, icon: Link2 },
                            { id: 'knowledge', label: t.navigation.knowledge, icon: BookOpen }
                          ]
                        },
                        ...(isActiveOwnerOrAdmin
                          ? [
                              {
                                groupTitle: lang === 'ar' ? '3. تحليلات المالك والمشرفين' : '3. Owner Analytics',
                                items: [
                                  { id: 'analytics', label: t.navigation.analytics, icon: BarChart3 }
                                ]
                              }
                            ]
                          : [])
                      ].map((group) => (
                        <div
                          key={group.groupTitle}
                          className="rounded-xl border border-slate-800/80 bg-slate-900/50 p-2.5 space-y-2"
                        >
                          <div className="text-[11px] font-mono uppercase tracking-wider text-slate-400 px-1">
                            {group.groupTitle}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {group.items.map((item) => {
                              const Icon = item.icon;
                              const isActive = activeTab === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => setActiveTab(item.id)}
                                  className={`min-h-[36px] flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                                    isActive
                                      ? 'bg-indigo-600/25 text-indigo-300 border border-indigo-500/40 font-semibold'
                                      : 'bg-slate-950/60 text-slate-300 border border-slate-800 hover:border-slate-700 hover:text-white'
                                  }`}
                                >
                                  <Icon className="h-3.5 w-3.5 shrink-0" />
                                  <span>{item.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Viewport Sections */}
                <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
                  {/* Tab: Hub Overview */}
                  {activeTab === 'hub' && (
                    <div className="space-y-8">
                      {/* Action Network Hub Banner */}
                      <div className="rounded-2xl border border-indigo-900/40 bg-gradient-to-r from-indigo-950/40 via-slate-900/60 to-slate-900/40 p-6 md:p-8">
                        <div className="max-w-3xl space-y-3">
                          <div className="flex items-center gap-2 text-xs font-mono text-indigo-400">
                            <ShieldCheck className="h-4 w-4" />
                            <span>
                              {lang === 'ar'
                                ? 'نظام الروابط الشاملة للمجتمع · بوابة متعددة المنصات'
                                : 'Universal Community Link System · Multi-Platform Gateway'}
                            </span>
                          </div>
                          <h2 className="text-xl md:text-2xl font-bold tracking-tight text-white">
                            {t.appTagline}
                          </h2>
                          <p className="text-xs md:text-sm text-slate-300 leading-relaxed">
                            {lang === 'ar'
                              ? 'يعمل بسلاسة عبر خوادم Discord ومجموعات Telegram والمنصة الإلكترونية. حوّل النقاشات اليومية إلى مخرجات موثقة وشهادات ثقة متبادلة وسجلات إنجاز قابلة للنقل.'
                              : 'Operating seamlessly across Discord servers, Telegram groups, and the web platform. Turn unstructured conversations into verified deliverables, mutual attestations, and portable contributor records.'}
                          </p>
                          <div className="pt-2 flex flex-wrap gap-3">
                            <button
                              onClick={() => setActiveTab('requests')}
                              className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors shadow-sm"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span>{t.needSignal.newRequest}</span>
                            </button>
                            <button
                              onClick={() => setActiveTab('polls')}
                              className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/20 px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-900/40 transition-colors"
                            >
                              <Vote className="h-3.5 w-3.5 text-sky-400" />
                              <span>{lang === 'ar' ? 'التصويت وسجل الوعود' : 'Polls & Promises'}</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* 2-Column Split: Active NeedSignals & Recent Verified Outcomes */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                        {/* Active Requests */}
                        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                              <MessageSquare className="h-4 w-4 text-indigo-400" />
                              <span>{lang === 'ar' ? 'طلبات المساعدة النشطة (NeedSignal)' : 'Active NeedSignal Requests'}</span>
                            </h3>
                            <button
                              onClick={() => setActiveTab('requests')}
                              className="text-xs font-semibold text-indigo-400 hover:text-indigo-300 flex items-center gap-1"
                            >
                              <span>{lang === 'ar' ? 'عرض الكل' : 'View All'}</span>
                              <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                            </button>
                          </div>

                          {requests.length === 0 ? (
                            <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500 font-mono">
                              {lang === 'ar' ? 'لا توجد طلبات مساعدة نشطة في هذا المجتمع حالياً.' : 'No active help requests in this community.'}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {requests.slice(0, 3).map((r) => (
                                <div
                                  key={r.id}
                                  onClick={() => setActiveTab('requests')}
                                  className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 hover:border-slate-700 transition-colors"
                                >
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-white line-clamp-1">{r.title}</span>
                                    <span className="font-mono text-[11px] capitalize text-indigo-400 bg-indigo-950/40 px-2 py-0.5 rounded">
                                      {r.priority}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs text-slate-400 line-clamp-2">
                                    {r.description}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Verified Outcomes */}
                        <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-5 space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-sm font-bold text-white flex items-center gap-2">
                              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                              <span>{lang === 'ar' ? 'أحدث النتائج الموثقة (SourceTrail)' : 'Recent Verified Outcomes (SourceTrail)'}</span>
                            </h3>
                            <button
                              onClick={() => setActiveTab('trust')}
                              className="text-xs font-semibold text-emerald-400 hover:text-emerald-300 flex items-center gap-1"
                            >
                              <span>{lang === 'ar' ? 'سجل المساهمات' : 'Contribution Ledger'}</span>
                              <ArrowRight className="h-3 w-3 rtl:rotate-180" />
                            </button>
                          </div>

                          {contributions.filter((c) => c.reviewStatus === 'verified').length === 0 ? (
                            <div className="rounded-lg border border-dashed border-slate-800 p-6 text-center text-xs text-slate-500 font-mono">
                              {lang === 'ar'
                                ? 'لا توجد نتائج موثقة بعد. أكمل مهمة مع إرفاق الدليل لتوثيق أول نتيجة.'
                                : 'Zero verified outcomes yet. Complete a task with evidence to mint the first record.'}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              {contributions.filter((c) => c.reviewStatus === 'verified').slice(0, 3).map((c) => (
                                <div
                                  key={c.id}
                                  onClick={() => setActiveTab('trust')}
                                  className="cursor-pointer rounded-lg border border-slate-800 bg-slate-900/60 p-3.5 hover:border-slate-700 transition-colors"
                                >
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-semibold text-white line-clamp-1">{c.title}</span>
                                    <span className="font-mono text-[11px] text-emerald-400">
                                      {lang === 'ar' ? `موثق بواسطة ${c.reviewerId}` : `Verified by ${c.reviewerId}`}
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs text-slate-400 line-clamp-2">
                                    {c.description}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Tab: NeedSignal & Match & Offer */}
                  {activeTab === 'requests' && currentCommunity && (
                    <NeedSignalSection
                      requests={requests}
                      offers={offers}
                      community={currentCommunity}
                      currentUser={currentUser}
                      currentUserRole={currentUserRole}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                      onRequestCreated={() => fetchData(currentCommunityId)}
                      onNavigateTab={setActiveTab}
                    />
                  )}

                  {/* Tab: QuestLoop Tasks, MoveSure Handoffs, IntentReady */}
                  {activeTab === 'tasks' && currentCommunity && (
                    <QuestLoopSection
                      tasks={tasks}
                      handoffs={handoffs}
                      intents={intents}
                      community={currentCommunity}
                      currentUser={currentUser}
                      currentUserRole={currentUserRole}
                      users={users}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                      onNavigateTab={setActiveTab}
                    />
                  )}

                  {/* Tab: Poll2Plan Decisions & PromiseGraph Commitments */}
                  {activeTab === 'polls' && currentCommunity && (
                    <Poll2PlanSection
                      polls={polls}
                      commitments={commitments}
                      community={currentCommunity}
                      currentUser={currentUser}
                      currentUserRole={currentUserRole}
                      users={users}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: Experts Directory & Office Hours Appointments */}
                  {activeTab === 'experts' && currentCommunity && (
                    <ExpertsBookingSection
                      expertProfiles={expertProfiles}
                      appointments={appointments}
                      community={currentCommunity}
                      currentUser={currentUser}
                      users={users}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: TrustGraph, Contribution Ledger, Community Shield */}
                  {activeTab === 'trust' && currentCommunity && (
                    <TrustGraphSection
                      contributions={contributions}
                      attestations={attestations}
                      disputes={disputes}
                      community={currentCommunity}
                      currentUser={currentUser}
                      currentUserRole={currentUserRole}
                      users={users}
                      entitlements={entitlements}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: Member Passport, Portfolio & Privacy */}
                  {activeTab === 'passport' && (
                    <PassportPortfolioSection
                      currentUser={currentUser}
                      portfolioItems={portfolioItems}
                      contributions={contributions}
                      outcomes={outcomes}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: Community Links Manager */}
                  {activeTab === 'links' && currentCommunity && (
                    <LinkManagerSection
                      links={links}
                      community={currentCommunity}
                      currentUser={currentUser}
                      currentUserRole={currentUserRole}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: Knowledge & SourceTrail */}
                  {activeTab === 'knowledge' && currentCommunity && (
                    <KnowledgeSection
                      knowledge={knowledge}
                      sourceCards={sourceCards}
                      community={currentCommunity}
                      currentUser={currentUser}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: Owner Analytics & Recovery & Agent Kits */}
                  {activeTab === 'analytics' && currentCommunity && (
                    <OwnerAnalyticsSection
                      analytics={analytics}
                      analyticsRestricted={analyticsRestricted}
                      recoveryCandidates={recoveryCandidates}
                      agentKits={agentKits}
                      community={currentCommunity}
                      currentUser={currentUser}
                      currentUserRole={currentUserRole}
                      entitlements={entitlements}
                      activeScopeKey={activeScopeKey}
                      lang={lang}
                      onRefresh={() => fetchData(currentCommunityId)}
                    />
                  )}

                  {/* Tab: Complete Searchable Feature Directory */}
                  {activeTab === 'directory' && (
                    <FeatureDirectoryPanel
                      lang={lang}
                      onNavigate={(dest) => {
                        if (dest.kind === 'owner_section' && dest.ownerSection) {
                          setOwnerSection(dest.ownerSection as typeof ownerSection);
                          setWorkspaceMode('owner');
                        } else if (dest.kind === 'member_subtab' && dest.memberSubTab) {
                          setMemberSubTab(dest.memberSubTab as any);
                          setWorkspaceMode('member');
                        } else if (dest.kind === 'module' && dest.tab) {
                          setActiveTab(dest.tab);
                          setWorkspaceMode('modules');
                        } else if (dest.mode) {
                          setWorkspaceMode(dest.mode);
                        }
                      }}
                    />
                  )}

                  {activeTab !== 'hub' && activeTab !== 'passport' && activeTab !== 'directory' && !currentCommunity && (
                    <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-8 text-center space-y-3">
                      <p className="text-xs text-slate-400">
                        {lang === 'ar' ? 'اختر أو أنشئ مجتمعاً أولاً لاستخدام هذا القسم.' : 'Select or create a community first to open this module.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsCreateCommunityOpen(true)}
                        className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        {lang === 'ar' ? '+ إنشاء مجتمع' : '+ Create Community'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* WORKSPACE MODE 4: BILLING, PRICING TIMING & QUOTA (OWNER-ONLY) */}
            {workspaceMode === 'billing' && (
              <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
                {!canViewBilling ? (
                  <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/15 p-8 text-center space-y-3">
                    <ShieldCheck className="h-8 w-8 text-emerald-400 mx-auto" />
                    <h2 className="text-base font-bold text-white">
                      {lang === 'ar' ? 'عضويتك مجانية بالكامل ($0 للأبد)' : 'Members Always Pay $0 Forever'}
                    </h2>
                    <p className="text-xs text-slate-300 max-w-xl mx-auto">
                      {lang === 'ar'
                        ? 'الفوترة والخطط تخص أصحاب الخوادم ومجموعات تيليغرام فقط. بصفتك عضواً، يمكنك المشاركة في المهام والطلبات والفعاليات مجاناً بالكامل.'
                        : 'Plans and billing are strictly for Discord server and Telegram group owners. As a member, all requests, tasks, events, and Passport tools remain $0 forever.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => setWorkspaceMode('member')}
                      className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
                    >
                      {lang === 'ar' ? 'العودة إلى مساحة العضو' : 'Return to Member Space'}
                    </button>
                  </div>
                ) : (
                  <PricingPlansSection
                    community={
                      (isActiveOwnerOrAdmin ? currentCommunity : allOwnedComms[0]) ||
                      currentCommunity || {
                        id: 'comm_preview',
                        name: lang === 'ar' ? 'معاينة خطط المنصة' : 'Platform Billing Overview',
                        slug: 'preview',
                        description: 'Free for members forever; each Telegram group and Discord server is an independent workspace with its own optional Pro subscription.',
                        category: 'Development',
                        avatar: '',
                        coverImage: '',
                        ownerId: currentUser.id,
                        rules: [],
                        discordConfig: { connected: false, status: 'not_configured' },
                        telegramConfig: { connected: false, status: 'not_configured' },
                        contributionCategories: [],
                        createdAt: new Date().toISOString()
                      }
                    }
                    subscription={subscription}
                    entitlements={entitlements}
                    billingWorkspace={billingWorkspace}
                    workspaceSummary={workspaceSummary}
                    ownedCommunities={allOwnedComms}
                    billingTargets={billingTargets}
                    activeScopeKey={activeScopeKey}
                    onSelectTarget={(commId, sk) => handleSelectCommunity(commId, sk || '')}
                    checkoutNotice={checkoutNotice}
                    onDismissCheckoutNotice={() => setCheckoutNotice(null)}
                    isOwner={canViewBilling}
                    lang={lang}
                    onRefresh={() => fetchData(currentCommunityId)}
                    onOpenCreateCommunity={() => setIsCreateCommunityOpen(true)}
                    onOpenPrivacy={() => setWorkspaceMode('privacy')}
                    previewPassportUserId={currentUser.id}
                    previewOutcomeId={outcomes.find((o) => o.shareable && o.confirmationStatus === 'verified')?.id}
                  />
                )}
              </div>
            )}

            {/* WORKSPACE MODE 6: PRIVACY & GOVERNANCE POLICIES */}
            {workspaceMode === 'privacy' && (
              <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
                <PrivacyPoliciesSection
                  currentUser={authUser}
                  lang={lang}
                  onRefresh={() => fetchData(currentCommunityId)}
                  onSignOut={handleSignOut}
                />
              </div>
            )}
          </div>
        )}
      </main>
      </div>

      {/* Create Community Onboarding Modal */}
      <CreateCommunityModal
        isOpen={isCreateCommunityOpen}
        onClose={() => setIsCreateCommunityOpen(false)}
        onCreated={handleCommunityCreated}
        onOpenBilling={() => setWorkspaceMode('billing')}
        lang={lang}
      />

      {/* Quick Jump Command Palette (Cmd/Ctrl + K) */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        lang={lang}
        communities={communities}
        requests={requests}
        tasks={tasks}
        isOwnerOrAdmin={canViewBilling}
        onSelectCommunity={(id) => handleSelectCommunity(id, '')}
        onNavigate={(mode, opts) => {
          if ((mode === 'owner' || mode === 'billing') && !isActiveOwnerOrAdmin && allOwnedComms.length > 0) {
            handleSelectCommunity(allOwnedComms[0].id, '');
          }
          if (opts?.tab) setActiveTab(opts.tab);
          if (opts?.ownerSection) setOwnerSection(opts.ownerSection);
          if (opts?.memberSubTab) setMemberSubTab(opts.memberSubTab as any);
          setWorkspaceMode(mode);
        }}
      />

      {/* Account Settings & Identity Modal */}
      {authUser && (
        <AccountSettingsModal
          isOpen={isAccountSettingsOpen}
          onClose={() => setIsAccountSettingsOpen(false)}
          user={authUser}
          lang={lang}
          onSignOut={handleSignOut}
          onRefresh={() => fetchData(currentCommunityId)}
        />
      )}

      {/* Post-Registration & Direct Server/Group Onboarding Selector */}
      <OnboardingChoiceModal
        isOpen={isOnboardingOpen}
        user={authUser}
        lang={lang}
        initialPath={onboardingInitialPath}
        mode={onboardingMode}
        providerHint={onboardingProviderHint}
        onSelectRole={handleOnboardingSelect}
        onTargetEntered={async (enteredComm, scopeKey) => {
          explicitOnboardingModeRef.current = null;
          handleCommunityCreated(enteredComm);
          if (scopeKey) {
            setActiveScopeKey(scopeKey);
          }
          setStatusBanner({
            type: 'success',
            text:
              lang === 'ar'
                ? `تم الدخول إلى "${enteredComm.name}" مباشرة.`
                : `Entered "${enteredComm.name}" workspace.`
          });
          await fetchData(enteredComm.id, false, scopeKey || '');
        }}
        onMemberCommunitySelected={async (chosenCommunityId) => {
          explicitOnboardingModeRef.current = null;
          explicitDiscoveryRef.current = null;
          handleSelectCommunity(chosenCommunityId, '');
          setWorkspaceMode('member');
          setMemberSubTab('feed');
          setIsOnboardingOpen(false);
          await fetchData(chosenCommunityId, false, '');
        }}
        onClose={() => {
          explicitOnboardingModeRef.current = null;
          setIsOnboardingOpen(false);
          if (workspaceMode === 'owner') {
            const hasGovernance =
              ['platform_admin', 'community_owner', 'admin'].includes(currentUserRole) ||
              Boolean(currentCommunity && authUser && currentCommunity.ownerId === authUser.id);
            if (!hasGovernance) {
              const firstOwned = communities.find((c) => authUser && c.ownerId === authUser.id);
              if (firstOwned) {
                handleSelectCommunity(firstOwned.id);
              } else {
                setWorkspaceMode('member');
              }
            }
          }
        }}
      />

      {/* Mobile Contextual Create Bottom Sheet */}
      {mobileCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-black/70 backdrop-blur-sm lg:hidden"
          onClick={() => setMobileCreateOpen(false)}
        >
          <div
            dir={lang === 'ar' ? 'rtl' : 'ltr'}
            className="w-full rounded-t-2xl border-t border-slate-800 bg-[#0b101d] p-5 pb-8 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                {lang === 'ar' ? 'إنشاء جديد أو انتقال سريع' : 'Create or Jump To'}
              </h3>
              <button
                type="button"
                onClick={() => setMobileCreateOpen(false)}
                className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-white"
                aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              {(
                [
                  { tab: 'rooms', icon: Vote, en: 'New Open Room', ar: 'غرفة مفتوحة جديدة', cls: 'text-sky-300' },
                  { tab: 'projects', icon: FolderKanban, en: 'New Project', ar: 'مشروع جديد', cls: 'text-indigo-300' },
                  { tab: 'relay', icon: Trophy, en: 'New Challenge', ar: 'تحدٍ جديد', cls: 'text-amber-300' },
                  { tab: 'feedback', icon: MessageSquarePlus, en: 'Ask for Feedback', ar: 'طلب مراجعة', cls: 'text-emerald-300' },
                  { tab: 'ideas', icon: Lightbulb, en: 'Share an Idea', ar: 'مشاركة فكرة', cls: 'text-yellow-300' },
                  { tab: 'exchange', icon: Handshake, en: 'Offer / Need Help', ar: 'عرض / طلب مساعدة', cls: 'text-rose-300' },
                  { tab: 'focus', icon: Timer, en: 'Focus Sprint', ar: 'جلسة تركيز', cls: 'text-cyan-300' },
                  { tab: 'proofs', icon: Award, en: 'Skill Proof', ar: 'إثبات مهارة', cls: 'text-purple-300' }
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => {
                      try {
                        sessionStorage.setItem('cos_growth_tab', item.tab);
                      } catch {
                        // ignore
                      }
                      setWorkspaceMode('member');
                      setMemberSubTab('personal');
                      setTimeout(() => {
                        window.dispatchEvent(new CustomEvent('cos:open-growth-tab', { detail: { tab: item.tab } }));
                      }, 40);
                      setMobileCreateOpen(false);
                    }}
                    className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-3 text-start font-semibold text-slate-100 hover:border-indigo-500/60 min-h-[46px]"
                  >
                    <Icon className={`h-4 w-4 shrink-0 ${item.cls}`} />
                    <span className="truncate">{lang === 'ar' ? item.ar : item.en}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMode('modules');
                  setMobileCreateOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-200"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-indigo-300" />
                <span>{lang === 'ar' ? 'الميزات' : 'Modules'}</span>
              </button>
              {authUser && (
                <Link
                  href={`/recap/${encodeURIComponent(authUser.id)}`}
                  onClick={() => setMobileCreateOpen(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-700/50 bg-emerald-950/30 px-3 py-2 text-emerald-300"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'القصة الأسبوعية' : 'Weekly Story'}</span>
                </Link>
              )}
              {canViewBilling && (
                <button
                  type="button"
                  onClick={() => {
                    if (!isActiveOwnerOrAdmin && allOwnedComms.length > 0) {
                      handleSelectCommunity(allOwnedComms[0].id, '');
                    }
                    setWorkspaceMode('billing');
                    setMobileCreateOpen(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-amber-700/50 bg-amber-950/30 px-3 py-2 text-amber-300"
                >
                  <CreditCard className="h-3.5 w-3.5" />
                  <span>{lang === 'ar' ? 'الدفع والاشتراك' : 'Billing'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setWorkspaceMode('privacy');
                  setMobileCreateOpen(false);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-300"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>{lang === 'ar' ? 'الخصوصية' : 'Privacy'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Thumb Navigation Bar (Home / Discover / Create / Inbox / Profile) */}
      <nav
        aria-label={lang === 'ar' ? 'تنقل الهاتف السريع' : 'Mobile quick navigation'}
        className="fixed bottom-0 left-0 right-0 z-40 h-16 border-t border-slate-800 bg-[#090d16]/95 backdrop-blur-md px-2 lg:hidden"
      >
        <div className="mx-auto grid h-full max-w-md grid-cols-5 items-center gap-1">
          <button
            type="button"
            onClick={() => setWorkspaceMode(isActiveOwnerOrAdmin ? 'owner' : 'member')}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold transition-colors ${
              workspaceMode === 'owner' || (workspaceMode === 'member' && memberSubTab === 'personal')
                ? 'bg-indigo-500/20 text-indigo-300'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            {isActiveOwnerOrAdmin ? <Shield className="h-4 w-4 shrink-0" /> : <UserCheck className="h-4 w-4 shrink-0" />}
            <span className="truncate max-w-full">{lang === 'ar' ? 'الرئيسية' : 'Home'}</span>
          </button>

          <Link
            href="/discover"
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold text-slate-400 hover:text-white transition-colors"
          >
            <Compass className="h-4 w-4 shrink-0" />
            <span className="truncate max-w-full">{lang === 'ar' ? 'اكتشف' : 'Discover'}</span>
          </Link>

          <button
            type="button"
            onClick={() => setMobileCreateOpen(true)}
            className="flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-bold text-white transition-colors"
            aria-label={lang === 'ar' ? 'إنشاء' : 'Create'}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-indigo-600 shadow-lg shadow-indigo-900/50">
              <Plus className="h-4 w-4" />
            </span>
            <span className="truncate max-w-full leading-none">{lang === 'ar' ? 'إنشاء' : 'Create'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWorkspaceMode('member');
              setMemberSubTab('inbox');
            }}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold transition-colors ${
              workspaceMode === 'member' && memberSubTab === 'inbox'
                ? 'bg-indigo-500/20 text-indigo-300'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Bell className="h-4 w-4 shrink-0" />
            <span className="truncate max-w-full">{lang === 'ar' ? 'الوارد' : 'Inbox'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setWorkspaceMode('member');
              setMemberSubTab('passport');
            }}
            className={`flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1 text-[10px] font-semibold transition-colors ${
              workspaceMode === 'member' && memberSubTab === 'passport'
                ? 'bg-indigo-500/20 text-indigo-300'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <UserCheck className="h-4 w-4 shrink-0" />
            <span className="truncate max-w-full">{lang === 'ar' ? 'حسابي' : 'Profile'}</span>
          </button>
        </div>
      </nav>

      {/* Quiet, Anti-Slop Footer */}
      <footer className="border-t border-slate-800 bg-[#090d16] pt-6 pb-24 lg:pb-6 text-xs text-slate-500">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-400">Community OS</span>
            <span>·</span>
            <span>
              {lang === 'ar'
                ? 'نظام تشغيل المخرجات لمجتمعات ديسكورد وتيلغرام والويب'
                : 'Outcome Operating System for Discord, Telegram & Web'}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 text-[11px] text-slate-400">
            {canViewBilling && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (!isActiveOwnerOrAdmin && allOwnedComms.length > 0) {
                      handleSelectCommunity(allOwnedComms[0].id, '');
                    }
                    setWorkspaceMode('billing');
                  }}
                  className="hover:text-amber-300 transition-colors"
                >
                  {lang === 'ar' ? 'الخطط والدفع' : 'Plans & Billing'}
                </button>
                <span>·</span>
              </>
            )}
            <Link href="/discover" className="text-sky-300 hover:text-sky-200 font-semibold transition-colors">
              {lang === 'ar' ? 'استكشف المنصة العامة' : 'Discover Public'}
            </Link>
            <span>·</span>
            <button
              type="button"
              onClick={() => setWorkspaceMode('privacy')}
              className="hover:text-emerald-300 transition-colors"
            >
              {lang === 'ar' ? 'الخصوصية والسياسات' : 'Privacy & Policies'}
            </button>
            <span>·</span>
            <Link href="/privacy" className="font-mono hover:text-emerald-300 transition-colors">
              /privacy
            </Link>
            <span>·</span>
            <Link href="/terms" className="hover:text-emerald-300 transition-colors">
              {lang === 'ar' ? 'الشروط' : 'Terms'}
            </Link>
            <span>·</span>
            <Link href="/support" className="hover:text-indigo-300 transition-colors">
              {lang === 'ar' ? 'الدعم والأخطاء' : 'Support & Bugs'}
            </Link>
            <span>·</span>
            <a
              href={buildSupportMailto('Community OS Support & Bug Report')}
              className="font-mono hover:text-indigo-300 transition-colors"
            >
              {COMPANY_SUPPORT_EMAIL}
            </a>
            <span>·</span>
            <span className="font-mono">2026 Community OS</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
