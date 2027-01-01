// Community OS — Robust Server-Side Database & Store
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  isSupabaseConfigured,
  syncDatabaseToSupabase,
  hydrateDatabaseFromSupabase,
  HydrationScope,
  markHydratedCollectionDigests,
  deleteWebhookFromSupabase,
  deleteCommunityConnectionFromSupabase,
  consumeMembershipEntryTicketInSupabase,
  recordBotWebhookDedupeInSupabase,
  releaseBotWebhookDedupeInSupabase,
  deleteBotConversationStateFromSupabase
} from './supabase';
import { getCloudflareExecutionContext, getRuntimeEnv, resolveRuntimeEnvAsync, resolveSupabaseCredentials, CloudflareEnv } from '../env';
import { isValidHttpUrl, sanitizeSlug, sanitizeUrlList, validateEvidenceUrl } from '../services/validation';
import {
  encryptWebhookSecret,
  deliverSignedWebhook,
  validateOutboundWebhookUrl
} from '../services/outboundWebhooks';
import {
  User,
  Community,
  CommunityMembership,
  MembershipStatus,
  VerificationMethod,
  ExternalAuthAccount,
  CommunityConnection,
  ExternalMembership,
  MembershipEntryTicket,
  NeedSignalRequest,
  Offer,
  ExpertProfile,
  Appointment,
  Poll,
  ExecutionPlan,
  PlanTask,
  Commitment,
  TaskHandoff,
  Intent,
  Contribution,
  MutualAttestation,
  Dispute,
  OutcomeRecord,
  OutcomePortfolioItem,
  PersonalGoal,
  PersonalGoalStep,
  KnowledgeArticle,
  TrustedSourceCard,
  CommunityLink,
  CommunityEvent,
  AgentKitWorkflow,
  MiniAppTestRun,
  DiscordCommandTest,
  NotificationItem,
  AuditLogItem,
  UserRole,
  IdentityChallenge,
  GroupConnectionChallenge,
  DataMode,
  OwnerActionItem,
  AuthAccount,
  AuthSession,
  DevEmail,
  CommunitySubscription,
  PaymentWebhookEvent,
  ReferralRecord,
  CommunityAnnouncement,
  CommunityInviteCode,
  ModerationAction,
  AnnouncementDeliveryState,
  PendingCheckout,
  ScheduledPost,
  CommunityApiKey,
  OutboundWebhook,
  WebhookDelivery,
  BotConversationState,
  BotInteractionLog,
  BotServiceSettings,
  BotReadinessChecklist,
  BillingWorkspace,
  MonthlyActiveMemberEntry,
  MonthlyActiveWarning,
  CommunityExperienceSettings,
  DailyCheckIn,
  DailyQuestCompletion,
  QuestionPrompt,
  QuestionResponse,
  KudosRecord,
  SmallWinRecord,
  CommunityChallenge,
  ChallengeParticipant,
  CommunityTeam,
  CustomBadgeDefinition,
  EarnedBadge,
  MemberExperiencePreference,
  MeetMatch,
  SavedItem,
  NotificationPreferences,
  SupportTicket,
  SupportTicketCategory,
  PolicyConsent,
  OpenProject,
  OpenRoom,
  SkillProofSubmission,
  SkillExchangeListing,
  SkillExchangeMatch,
  RelayChallenge,
  FeedbackRequest,
  IdeaEntry,
  FocusSprint,
  OwnerIntegrationProposal,
  GrowthFunnelEvent,
  PersonalLimitsConfig,
  CreditPricingConfig,
  PersonalUsageLedgerEntry,
  CreditTransaction,
  PersonalBoostRecord,
  QualifiedReferralRecord,
  PersonalStorageFileMeta,
  WorkspaceProTrialRecord,
  ShareLinkSlotAddon,
  PromoPostSubmission
} from '../types';

export interface DatabaseSchema {
  users: User[];
  authAccounts?: AuthAccount[];
  externalAuthAccounts?: ExternalAuthAccount[];
  sessions?: AuthSession[];
  devEmails?: DevEmail[];
  communities: Community[];
  communityConnections?: CommunityConnection[];
  memberships: CommunityMembership[];
  externalMemberships?: ExternalMembership[];
  membershipEntryTickets?: MembershipEntryTicket[];
  requests: NeedSignalRequest[];
  offers: Offer[];
  expertProfiles: ExpertProfile[];
  appointments: Appointment[];
  polls: Poll[];
  plans: ExecutionPlan[];
  tasks: PlanTask[];
  commitments: Commitment[];
  handoffs: TaskHandoff[];
  intents: Intent[];
  contributions: Contribution[];
  attestations: MutualAttestation[];
  disputes: Dispute[];
  outcomes: OutcomeRecord[];
  portfolioItems: OutcomePortfolioItem[];
  personalGoals?: PersonalGoal[];
  savedItems?: SavedItem[];
  supportTickets?: SupportTicket[];
  openProjects?: OpenProject[];
  openRooms?: OpenRoom[];
  skillProofs?: SkillProofSubmission[];
  skillExchangeListings?: SkillExchangeListing[];
  skillExchangeMatches?: SkillExchangeMatch[];
  relayChallenges?: RelayChallenge[];
  feedbackRequests?: FeedbackRequest[];
  ideaEntries?: IdeaEntry[];
  focusSprints?: FocusSprint[];
  ownerIntegrationProposals?: OwnerIntegrationProposal[];
  growthEvents?: GrowthFunnelEvent[];
  personalLimitsConfigs?: PersonalLimitsConfig[];
  creditPricingConfigs?: CreditPricingConfig[];
  personalUsageLedger?: PersonalUsageLedgerEntry[];
  creditTransactions?: CreditTransaction[];
  personalBoosts?: PersonalBoostRecord[];
  qualifiedReferrals?: QualifiedReferralRecord[];
  personalStorageFiles?: PersonalStorageFileMeta[];
  workspaceProTrials?: WorkspaceProTrialRecord[];
  shareLinkSlotAddons?: ShareLinkSlotAddon[];
  promoPostSubmissions?: PromoPostSubmission[];
  knowledge: KnowledgeArticle[];
  sourceCards: TrustedSourceCard[];
  links: CommunityLink[];
  events: CommunityEvent[];
  agentKits: AgentKitWorkflow[];
  miniAppTests: MiniAppTestRun[];
  discordTests: DiscordCommandTest[];
  notifications: NotificationItem[];
  auditLogs: AuditLogItem[];
  announcements?: CommunityAnnouncement[];
  inviteCodes?: CommunityInviteCode[];
  moderationActions?: ModerationAction[];
  identityChallenges?: IdentityChallenge[];
  groupConnectionChallenges?: GroupConnectionChallenge[];
  subscriptions?: CommunitySubscription[];
  billingWorkspaces?: BillingWorkspace[];
  monthlyActiveMembersLedger?: MonthlyActiveMemberEntry[];
  monthlyActiveWarnings?: MonthlyActiveWarning[];
  webhookEvents?: PaymentWebhookEvent[];
  referrals?: ReferralRecord[];
  pendingCheckouts?: PendingCheckout[];
  scheduledPosts?: ScheduledPost[];
  communityApiKeys?: CommunityApiKey[];
  outboundWebhooks?: OutboundWebhook[];
  webhookDeliveries?: WebhookDelivery[];
  botConversationStates?: BotConversationState[];
  botInteractionLogs?: BotInteractionLog[];
  experienceSettings?: CommunityExperienceSettings[];
  dailyCheckIns?: DailyCheckIn[];
  dailyQuestCompletions?: DailyQuestCompletion[];
  qotdPrompts?: QuestionPrompt[];
  qotdResponses?: QuestionResponse[];
  kudosRecords?: KudosRecord[];
  smallWinRecords?: SmallWinRecord[];
  communityChallenges?: CommunityChallenge[];
  challengeParticipants?: ChallengeParticipant[];
  proMatchingRules?: Array<{
    id: string;
    communityId: string;
    name: string;
    minScore: number;
    requiredTags: string[];
    preferredHelpTypes: string[];
    autoPrioritizeUrgent: boolean;
    maxSuggestions: number;
    active: boolean;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
  }>;
  proDisputeSlaItems?: Array<{
    id: string;
    communityId: string;
    sourceType: 'contribution_dispute' | 'exchange_dispute' | 'manual';
    sourceId: string;
    title: string;
    summary: string;
    severity: 'normal' | 'high' | 'critical';
    status: 'open' | 'investigating' | 'escalated' | 'resolved';
    slaHours: number;
    dueAt: string;
    assignedReviewerId?: string;
    resolutionNote?: string;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
    resolvedAt?: string;
    history: Array<{ timestamp: string; actorId: string; action: string; note?: string }>;
  }>;
  proExports?: Array<{
    id: string;
    communityId: string;
    exportType: 'trustgraph' | 'audit_compliance';
    format: 'json' | 'csv';
    recordCount: number;
    checksumSha256: string;
    filters?: Record<string, string>;
    createdBy: string;
    createdAt: string;
  }>;
  communityTeams?: CommunityTeam[];
  customBadges?: CustomBadgeDefinition[];
  earnedBadges?: EarnedBadge[];
  memberExperiencePrefs?: MemberExperiencePreference[];
  meetMatches?: MeetMatch[];
  processedInteractionIds?: string[];
  dataMode?: DataMode;
}

export function normalizeExternalUserId(
  platform: 'discord' | 'telegram',
  rawId: string | number | undefined | null
): string {
  const s = String(rawId || '').trim();
  if (!s) return '';
  if (platform === 'telegram') {
    const stripped = s.replace(/^tg_/i, '');
    return /^\d+$/.test(stripped) ? stripped : s;
  }
  const stripped = s.replace(/^discord_/i, '');
  return /^\d+$/.test(stripped) ? stripped : s;
}

export function isMembershipActive(m: Pick<CommunityMembership, 'status' | 'moderationStatus'> | undefined | null): boolean {
  if (!m) return false;
  if (m.moderationStatus === 'suspended') return false;
  const st = m.status || 'verified';
  return st === 'verified';
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'community_os_db.json');

function getInitialSeedData(): DatabaseSchema {
  const users: User[] = [
    {
      id: 'usr_sarah',
      name: 'Sarah Al-Mansoor',
      email: 'sarah@communityos.org',
      avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=256&h=256&q=80',
      bio: 'Systems Architect & Open-Source Community Steward.',
      platformRole: 'platform_admin',
      createdAt: '2026-01-10T09:00:00Z',
      identities: {
        discordId: 'discord_8941029381',
        discordUsername: 'sarah_arch#1029',
        telegramId: 'tg_77182910',
        telegramUsername: 'sarah_steward',
        linkedAt: '2026-01-12T14:30:00Z'
      },
      passport: {
        displayName: 'Sarah Al-Mansoor',
        biography: 'Distributed systems architect with 10 years experience building community-driven protocols and high-throughput backends.',
        skills: [
          { name: 'TypeScript Architecture', verified: true, verifiedByCommunityId: 'comm_devforge' },
          { name: 'PostgreSQL Optimization', verified: true, verifiedByCommunityId: 'comm_devforge' },
          { name: 'Community Governance', verified: true, verifiedByCommunityId: 'comm_civic' },
          { name: 'Kubernetes', verified: false }
        ],
        interests: ['Decentralized Systems', 'Open Knowledge', 'Mentorship'],
        languages: ['English', 'Arabic'],
        collaborationPreferences: 'Available for technical reviews and architectural consultations.',
        portfolioLinks: ['https://github.com/sarah-arch', 'https://sarah-systems.io'],
        isPublic: true
      },
      privacy: {
        showBio: true,
        showSkills: true,
        showVerifiedOnly: false,
        allowDiscovery: true,
        allowCrossCommunitySharing: true,
        shareableRecordIds: ['cnt_01', 'out_01']
      }
    },
    {
      id: 'usr_alex',
      name: 'Alex Chen',
      email: 'alex@devforge.dev',
      avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=256&h=256&q=80',
      bio: 'Fullstack Next.js & Discord Bot Engineer.',
      platformRole: 'user',
      createdAt: '2026-02-01T10:00:00Z',
      identities: {
        discordId: 'discord_449102931',
        discordUsername: 'alex_chen#3341',
        telegramId: 'tg_99210492',
        telegramUsername: 'alexchen_dev',
        linkedAt: '2026-02-03T11:20:00Z'
      },
      passport: {
        displayName: 'Alex Chen',
        biography: 'Specialized in Discord bot architectures, interactive slash commands, and real-time community tools.',
        skills: [
          { name: 'discord.js API', verified: true, verifiedByCommunityId: 'comm_devforge' },
          { name: 'Next.js 15', verified: true, verifiedByCommunityId: 'comm_aicreators' },
          { name: 'Tailwind CSS', verified: true, verifiedByCommunityId: 'comm_devforge' }
        ],
        interests: ['Bot Relays', 'Automated Workflows', 'Developer Tooling'],
        languages: ['English', 'Mandarin'],
        collaborationPreferences: 'Available for short-turnaround bug fixes and bot migrations.',
        portfolioLinks: ['https://github.com/alexchen-dev'],
        isPublic: true
      },
      privacy: {
        showBio: true,
        showSkills: true,
        showVerifiedOnly: false,
        allowDiscovery: true,
        allowCrossCommunitySharing: true,
        shareableRecordIds: ['cnt_02']
      }
    },
    {
      id: 'usr_tariq',
      name: 'Tariq Nour',
      email: 'tariq@aifoundry.io',
      avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=256&h=256&q=80',
      bio: 'AI Safety Researcher & Telegram Mini App Developer.',
      platformRole: 'user',
      createdAt: '2026-02-15T12:00:00Z',
      identities: {
        telegramId: 'tg_66190241',
        telegramUsername: 'tariq_nour',
        linkedAt: '2026-02-16T15:00:00Z'
      },
      passport: {
        displayName: 'Tariq Nour',
        biography: 'Building privacy-respecting LLM evaluations and Telegram Mini App frameworks.',
        skills: [
          { name: 'Telegram Bot API & Webapps', verified: true, verifiedByCommunityId: 'comm_aicreators' },
          { name: 'Prompt Reliability Audits', verified: true, verifiedByCommunityId: 'comm_aicreators' },
          { name: 'Arabic NLP', verified: false }
        ],
        interests: ['Telegram Mini Apps', 'AI Tool Evaluation', 'Security Boundaries'],
        languages: ['Arabic', 'English'],
        collaborationPreferences: 'Active on Telegram ChannelFlow and Mini App security verification.',
        portfolioLinks: ['https://tariq-ai.dev'],
        isPublic: true
      },
      privacy: {
        showBio: true,
        showSkills: true,
        showVerifiedOnly: true,
        allowDiscovery: true,
        allowCrossCommunitySharing: true,
        shareableRecordIds: ['cnt_03']
      }
    },
    {
      id: 'usr_maya',
      name: 'Maya Lin',
      email: 'maya@civicaction.org',
      avatar: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=256&h=256&q=80',
      bio: 'Civic Coordinator & Community Facilitator.',
      platformRole: 'user',
      createdAt: '2026-02-20T08:00:00Z',
      identities: {
        discordId: 'discord_77201934',
        discordUsername: 'maya_coordinator',
        linkedAt: '2026-02-22T09:15:00Z'
      },
      passport: {
        displayName: 'Maya Lin',
        biography: 'Passionate about non-profit community organizing, volunteer retention, and knowledge preservation.',
        skills: [
          { name: 'Volunteer Coordination', verified: true, verifiedByCommunityId: 'comm_civic' },
          { name: 'Event Management', verified: true, verifiedByCommunityId: 'comm_civic' },
          { name: 'Conflict Resolution', verified: true, verifiedByCommunityId: 'comm_civic' }
        ],
        interests: ['Civic Tech', 'Mutual Aid', 'Knowledge Base Maintenance'],
        languages: ['English', 'Spanish'],
        collaborationPreferences: 'Coordinating events and moderating disputes.',
        portfolioLinks: ['https://civicaction.org/maya'],
        isPublic: true
      },
      privacy: {
        showBio: true,
        showSkills: true,
        showVerifiedOnly: false,
        allowDiscovery: true,
        allowCrossCommunitySharing: true,
        shareableRecordIds: []
      }
    }
  ];

  const communities: Community[] = [
    {
      id: 'comm_devforge',
      slug: 'devforge-builders',
      name: 'DevForge Builders',
      description: 'Engineering guild focused on robust open-source tools, high-scale APIs, and automated bots.',
      category: 'Developer & Open Source',
      avatar: 'https://images.unsplash.com/photo-1522071820081-009f0129c71c?auto=format&fit=crop&w=256&h=256&q=80',
      coverImage: 'https://images.unsplash.com/photo-1526374965328-7f61d4dc18c5?auto=format&fit=crop&w=1200&h=400&q=80',
      ownerId: 'usr_sarah',
      createdAt: '2026-01-10T10:00:00Z',
      rules: [
        'All work must include verifiable reproducible evidence before review.',
        'Silence does not imply outcome acceptance; mutual signoff required.',
        'Respect contributor privacy and consent settings.'
      ],
      discordConfig: {
        connected: true,
        serverId: 'discord_guild_devforge',
        serverName: 'DevForge Builders Discord',
        channelId: 'ch_devforge_ops',
        status: 'connected',
        lastChecked: '2026-10-30T11:00:00Z'
      },
      telegramConfig: {
        connected: true,
        groupId: 'tg_group_devforge',
        groupTitle: 'DevForge Builders Telegram',
        channelId: 'tg_ch_devforge_updates',
        status: 'connected',
        lastChecked: '2026-10-30T11:05:00Z'
      },
      connectedDiscordServers: [
        {
          serverId: 'discord_guild_devforge',
          serverName: 'DevForge Builders Discord',
          channelId: 'ch_devforge_ops',
          status: 'connected',
          connectedAt: '2026-01-12T10:00:00Z'
        }
      ],
      connectedTelegramGroups: [
        {
          groupId: 'tg_group_devforge',
          groupTitle: 'DevForge Builders Telegram',
          status: 'connected',
          connectedAt: '2026-01-12T10:05:00Z'
        }
      ],
      contributionCategories: [
        { id: 'cat_tech', name: 'Technical Assistance', nameAr: 'المساعدة البرمجية والتقنية', description: 'Code contributions, PR reviews, bug triage, architecture audits.', requiresReview: true },
        { id: 'cat_mentor', name: 'Mentoring & Sessions', nameAr: 'الإرشاد والجلسات التوجيهية', description: '1-on-1 consultations and technical mentorship hours.', requiresReview: true },
        { id: 'cat_docs', name: 'Documentation & Knowledge', nameAr: 'التوثيق وإدارة المعرفة', description: 'Writing guides, API references, SourceTrail verification.', requiresReview: true },
        { id: 'cat_bot', name: 'Bot & Integration Delivery', nameAr: 'تطوير البوتات والتكاملات', description: 'Discord and Telegram bot slash commands and relay hooks.', requiresReview: true }
      ]
    },
    {
      id: 'comm_aicreators',
      slug: 'global-ai-creators',
      name: 'Global AI Creators',
      description: 'Collaborative collective building AI agents, Telegram Mini Apps, and benchmark evaluation suites.',
      category: 'AI & Machine Learning',
      avatar: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=256&h=256&q=80',
      coverImage: 'https://images.unsplash.com/photo-1620712943543-bcc4688e7485?auto=format&fit=crop&w=1200&h=400&q=80',
      ownerId: 'usr_tariq',
      createdAt: '2026-02-15T12:30:00Z',
      rules: [
        'Document model version and prompt evaluation constraints in all reviews.',
        'Distinguish self-declared capabilities from empirical test results.',
        'No deceptive benchmarks or unverified production claims.'
      ],
      discordConfig: {
        connected: true,
        serverId: 'discord_guild_aicreators',
        serverName: 'AI Creators Hub',
        channelId: 'ch_bounties_88',
        status: 'connected',
        lastChecked: '2026-10-30T09:30:00Z'
      },
      telegramConfig: {
        connected: true,
        groupId: 'tg_group_ai_creators',
        groupTitle: 'AI Creators Telegram Community',
        channelId: 'tg_ch_ai_news',
        status: 'connected',
        lastChecked: '2026-10-30T10:15:00Z'
      },
      contributionCategories: [
        { id: 'cat_agent', name: 'Agent Kit Workflows', nameAr: 'سير عمل وكلاء الذكاء الاصطناعي', description: 'Configured and tested community automation agent kits.', requiresReview: true },
        { id: 'cat_miniapp', name: 'MiniApp TrustCheck Tests', nameAr: 'اختبارات تطبيقات تيليجرام المصغرة', description: 'Systematic testing of Telegram Mini Apps in mobile environments.', requiresReview: true },
        { id: 'cat_eval', name: 'Safety & Benchmark Audits', nameAr: 'تدقيق أمان وتقييم النماذج', description: 'Empirical testing with reproducible test logs.', requiresReview: true }
      ]
    },
    {
      id: 'comm_civic',
      slug: 'civic-relief-collective',
      name: 'Civic Relief Collective',
      description: 'Volunteer network mobilizing emergency aid, community tutoring, and local civic initiatives.',
      category: 'Volunteering & Civic Support',
      avatar: 'https://images.unsplash.com/photo-1559027615-cd4628902d4a?auto=format&fit=crop&w=256&h=256&q=80',
      coverImage: 'https://images.unsplash.com/photo-1469571486292-0ba58a3f068b?auto=format&fit=crop&w=1200&h=400&q=80',
      ownerId: 'usr_maya',
      createdAt: '2026-02-20T08:30:00Z',
      rules: [
        'Direct beneficiary safety and privacy are paramount.',
        'Verify attendance and material distribution with dual confirmations.',
        'Escalate disputes immediately to the Community Shield center.'
      ],
      discordConfig: {
        connected: false,
        status: 'not_configured'
      },
      telegramConfig: {
        connected: true,
        groupId: 'tg_group_civic_support',
        groupTitle: 'Civic Aid Volunteers',
        channelId: 'tg_ch_civic_broadcast',
        status: 'connected',
        lastChecked: '2026-10-30T08:00:00Z'
      },
      contributionCategories: [
        { id: 'cat_aid', name: 'Field Relief Assistance', nameAr: 'المساعدات الميدانية والإغاثة', description: 'On-ground logistics, food drives, medical supplies routing.', requiresReview: true },
        { id: 'cat_tutor', name: 'Educational Tutoring', nameAr: 'التعليم والدروس المساندة', description: 'Free student tutoring and digital literacy workshops.', requiresReview: true },
        { id: 'cat_org', name: 'Event & Group Activation', nameAr: 'تنظيم الفعاليات وتفعيل المجموعات', description: 'Volunteers recruitment and onboarding facilitation.', requiresReview: false }
      ]
    }
  ];

  const memberships: CommunityMembership[] = [
    {
      id: 'mem_01',
      userId: 'usr_sarah',
      communityId: 'comm_devforge',
      role: 'community_owner',
      joinedAt: '2026-01-10T10:00:00Z',
      firstMeaningfulActionAt: '2026-01-10T10:30:00Z',
      onboardingStatus: 'first_action_completed'
    },
    {
      id: 'mem_02',
      userId: 'usr_alex',
      communityId: 'comm_devforge',
      role: 'reviewer',
      joinedAt: '2026-02-01T10:30:00Z',
      firstMeaningfulActionAt: '2026-02-02T14:00:00Z',
      onboardingStatus: 'first_action_completed'
    },
    {
      id: 'mem_03',
      userId: 'usr_tariq',
      communityId: 'comm_aicreators',
      role: 'community_owner',
      joinedAt: '2026-02-15T12:30:00Z',
      firstMeaningfulActionAt: '2026-02-15T13:00:00Z',
      onboardingStatus: 'first_action_completed'
    },
    {
      id: 'mem_04',
      userId: 'usr_alex',
      communityId: 'comm_aicreators',
      role: 'member',
      joinedAt: '2026-02-18T16:00:00Z',
      firstMeaningfulActionAt: '2026-02-19T11:00:00Z',
      onboardingStatus: 'first_action_completed'
    },
    {
      id: 'mem_05',
      userId: 'usr_maya',
      communityId: 'comm_civic',
      role: 'community_owner',
      joinedAt: '2026-02-20T08:30:00Z',
      firstMeaningfulActionAt: '2026-02-20T09:00:00Z',
      onboardingStatus: 'first_action_completed'
    },
    {
      id: 'mem_06',
      userId: 'usr_sarah',
      communityId: 'comm_civic',
      role: 'moderator',
      joinedAt: '2026-02-22T10:00:00Z',
      firstMeaningfulActionAt: '2026-02-23T15:30:00Z',
      onboardingStatus: 'first_action_completed'
    }
  ];

  const requests: NeedSignalRequest[] = [
    {
      id: 'req_01',
      communityId: 'comm_devforge',
      creatorId: 'usr_sarah',
      title: 'Fix Discord Slash Command Latency and Signature Verifier',
      description: 'Our Discord interactions endpoint experiences intermittent timeouts on command /status. We need an engineer to optimize the ed25519 signature validation and make command acknowledgement respond in under 2 seconds.',
      category: 'cat_tech',
      skillsRequired: ['TypeScript', 'Discord Interactions API', 'Ed25519 Cryptography'],
      priority: 'high',
      deadline: '2026-11-15T23:59:59Z',
      status: 'in_progress',
      visibility: 'community',
      assignedMemberId: 'usr_alex',
      assignedOfferId: 'off_01',
      createdAt: '2026-10-20T14:00:00Z',
      updatedAt: '2026-10-22T09:00:00Z',
      statusNotes: 'Offer from Alex Chen accepted. Task underway.'
    },
    {
      id: 'req_02',
      communityId: 'comm_devforge',
      creatorId: 'usr_alex',
      title: 'Arabic Translation & RTL Layout Audit for Documentation Site',
      description: 'Verify and align our developer documentation for right-to-left layout compliance, typography scaling, and proper terminology translation.',
      category: 'cat_docs',
      skillsRequired: ['Arabic Translation', 'CSS RTL', 'Next.js'],
      priority: 'medium',
      deadline: '2026-11-20T23:59:59Z',
      status: 'open',
      visibility: 'cross_community',
      allowedCommunityIds: ['comm_devforge', 'comm_aicreators', 'comm_civic'],
      createdAt: '2026-10-25T11:00:00Z',
      updatedAt: '2026-10-25T11:00:00Z'
    },
    {
      id: 'req_03',
      communityId: 'comm_aicreators',
      creatorId: 'usr_tariq',
      title: 'Audit Telegram Mini App Permission Boundaries',
      description: 'Test what user details and chat metadata are accessible upon initData unpacking, ensuring strict compliance with Telegram privacy policies.',
      category: 'cat_miniapp',
      skillsRequired: ['Telegram Web Apps API', 'Security Boundaries', 'React'],
      priority: 'urgent',
      deadline: '2026-11-05T18:00:00Z',
      status: 'completed',
      visibility: 'community',
      assignedMemberId: 'usr_tariq',
      createdAt: '2026-10-10T09:00:00Z',
      updatedAt: '2026-10-18T17:00:00Z',
      statusNotes: 'Audit successfully concluded and verified into outcome record.'
    },
    {
      id: 'req_04',
      communityId: 'comm_civic',
      creatorId: 'usr_maya',
      title: 'Coordinate Food Drive Logistics for District 4 Center',
      description: 'Need a logistics lead to schedule delivery slots, coordinate 12 volunteers, and provide verified delivery confirmations.',
      category: 'cat_aid',
      skillsRequired: ['Logistics Management', 'Team Coordination', 'Field Communication'],
      priority: 'high',
      deadline: '2026-11-10T12:00:00Z',
      status: 'receiving_offers',
      visibility: 'community',
      createdAt: '2026-10-28T08:30:00Z',
      updatedAt: '2026-10-29T10:00:00Z'
    }
  ];

  const offers: Offer[] = [
    {
      id: 'off_01',
      requestId: 'req_01',
      communityId: 'comm_devforge',
      memberId: 'usr_alex',
      proposedHelp: 'I will refactor the interaction handler to defer response with type 5 (DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE) immediately, then run signature verification asynchronously with crypto cache.',
      skills: ['Discord Interactions API', 'TypeScript', 'Crypto'],
      experienceDescription: 'Built 4 production Discord bots serving 80k+ users.',
      availability: 'Weekdays after 6pm UTC (15 hrs/week)',
      estimatedHours: 6,
      portfolioLinks: ['https://github.com/alexchen-dev/discord-verify-fast'],
      status: 'accepted',
      createdAt: '2026-10-21T10:00:00Z'
    },
    {
      id: 'off_02',
      requestId: 'req_04',
      communityId: 'comm_civic',
      memberId: 'usr_sarah',
      proposedHelp: 'Can coordinate dispatch schedule and set up digital attendance checklists for all 12 volunteer slots.',
      skills: ['Volunteer Coordination', 'Checklists'],
      experienceDescription: 'Chaired 5 community relief drives in 2025.',
      availability: 'Saturday and Sunday full days',
      estimatedHours: 8,
      portfolioLinks: [],
      status: 'pending',
      createdAt: '2026-10-29T14:30:00Z'
    }
  ];

  const expertProfiles: ExpertProfile[] = [
    {
      id: 'exp_01',
      communityId: 'comm_devforge',
      memberId: 'usr_sarah',
      declaredSkills: ['Database Schema Design', 'Distributed Consistency', 'System Architecture'],
      verifiedSpecialties: ['PostgreSQL Index Optimization', 'TypeScript Monorepo Structure'],
      experienceBio: 'Architected high-reliability systems and open-source infrastructure for over a decade.',
      availableHoursPerWeek: 4,
      assistanceCategories: ['Architecture Reviews', 'Performance Tuning'],
      availableSlots: ['Tuesdays 14:00-16:00 UTC', 'Thursdays 10:00-12:00 UTC'],
      totalConsultations: 14
    },
    {
      id: 'exp_02',
      communityId: 'comm_aicreators',
      memberId: 'usr_tariq',
      declaredSkills: ['Telegram Mini Apps', 'BotRelay Integrations', 'AI Safety Audits'],
      verifiedSpecialties: ['Telegram Web Apps API', 'InitData Validation'],
      experienceBio: 'Building cross-platform Telegram community utilities and security audits.',
      availableHoursPerWeek: 6,
      assistanceCategories: ['Mini App Architecture', 'Bot Security Consultation'],
      availableSlots: ['Mondays 15:00-17:00 UTC', 'Wednesdays 13:00-15:00 UTC'],
      totalConsultations: 9
    }
  ];

  const appointments: Appointment[] = [
    {
      id: 'app_01',
      communityId: 'comm_devforge',
      expertProfileId: 'exp_01',
      memberId: 'usr_alex',
      requestedSlot: 'Tuesdays 14:00-16:00 UTC',
      topic: 'Review multi-tenant tenant isolation for Discord bot relay.',
      status: 'confirmed',
      createdAt: '2026-10-24T16:00:00Z'
    }
  ];

  const polls: Poll[] = [
    {
      id: 'pol_01',
      communityId: 'comm_devforge',
      creatorId: 'usr_sarah',
      question: 'Should we standardize on Webhook Architecture vs Gateway WebSocket for bot events?',
      questionAr: 'هل نعتمد معمارية الويب هوك (Webhooks) أم اتصالات الويب سوكت للبوتات؟',
      alternatives: [
        { id: 'alt_01', text: 'Webhook Architecture (Serverless, lower idle cost, high reliability)', votes: ['usr_sarah', 'usr_alex', 'usr_tariq'] },
        { id: 'alt_02', text: 'Persistent WebSocket Gateway (Instantaneous raw events, persistent daemon)', votes: [] }
      ],
      status: 'closed',
      winningAlternativeId: 'alt_01',
      createdAt: '2026-10-01T10:00:00Z',
      executionPlanId: 'pln_01'
    }
  ];

  const plans: ExecutionPlan[] = [
    {
      id: 'pln_01',
      communityId: 'comm_devforge',
      sourcePollId: 'pol_01',
      title: 'Webhook Architecture Standardization Migration',
      agreedOutcome: 'Fully migrate bot integrations to HTTP webhook endpoints with cryptographic signature validation, verified fallback queues, and zero downtime.',
      leadOwnerId: 'usr_sarah',
      deadline: '2026-11-30T23:59:59Z',
      status: 'in_progress',
      tasks: [],
      createdAt: '2026-10-05T12:00:00Z'
    }
  ];

  const tasks: PlanTask[] = [
    {
      id: 'tsk_01',
      planId: 'pln_01',
      communityId: 'comm_devforge',
      title: 'Implement Ed25519 Interaction Endpoint for Discord',
      description: 'Implement /api/discord/interactions accepting POST requests, validating X-Signature-Ed25519 and X-Signature-Timestamp.',
      expectedOutput: 'Working API route returning 200 PONG for type 1 PING and handling type 2 APPLICATION_COMMAND.',
      outputExpected: 'Working API route returning 200 PONG for type 1 PING and handling type 2 APPLICATION_COMMAND.',
      acceptanceCriteria: 'Passes Discord verification check without timeouts; verified with test payload.',
      assigneeId: 'usr_alex',
      deadline: '2026-11-12T23:59:59Z',
      status: 'in_progress',
      checklist: [
        { id: 'chk_01', item: 'Verify header signatures with public key', completed: true },
        { id: 'chk_02', item: 'Handle PING challenge response', completed: true },
        { id: 'chk_03', item: 'Route slash commands to store actions', completed: false }
      ],
      evidenceIds: [],
      rewardRecognition: 'DevForge Core Contributor Badge',
      createdAt: '2026-10-06T10:00:00Z'
    },
    {
      id: 'tsk_02',
      communityId: 'comm_aicreators',
      title: 'Run TG-5 MiniApp TrustCheck Suite on Demo App',
      description: 'Execute automated boundary test suite for Telegram Mini App auth flow and verify no unauthorized token leakage.',
      expectedOutput: 'Test report with 5 verified checks and zero critical permission violations.',
      outputExpected: 'Test report with 5 verified checks and zero critical permission violations.',
      acceptanceCriteria: 'Comprehensive log showing test device, tested version, and assertion results.',
      assigneeId: 'usr_tariq',
      deadline: '2026-11-08T18:00:00Z',
      status: 'completed',
      checklist: [
        { id: 'chk_04', item: 'Verify initData hash with bot token secret', completed: true },
        { id: 'chk_05', item: 'Check auth date staleness (<24h)', completed: true },
        { id: 'chk_06', item: 'Confirm no raw cookies transmitted to untrusted hosts', completed: true }
      ],
      evidenceIds: ['cnt_03'],
      rewardRecognition: 'AI Safety Auditor Attestation',
      createdAt: '2026-10-12T11:00:00Z'
    },
    {
      id: 'tsk_03',
      communityId: 'comm_devforge',
      title: 'Publish Multilingual Onboarding Quickstart Guide',
      description: 'Create an interactive Discord & Telegram quickstart guide helping new contributors link accounts and pick up their first bounty.',
      expectedOutput: 'Published Markdown guide with annotated screenshots and bot command examples.',
      outputExpected: 'Published Markdown guide with annotated screenshots and bot command examples.',
      acceptanceCriteria: 'Reviewed by community maintainer and merged into Knowledge Hub.',
      deadline: '2026-12-05T23:59:59Z',
      status: 'todo',
      checklist: [
        { id: 'chk_07', item: 'Document /connect flow for Discord & Telegram', completed: false },
        { id: 'chk_08', item: 'Include example of submitting deliverable evidence', completed: false }
      ],
      evidenceIds: [],
      rewardRecognition: 'Community Educator Outcome Badge',
      createdAt: '2026-11-01T10:00:00Z'
    }
  ];

  const commitments: Commitment[] = [
    {
      id: 'com_01',
      communityId: 'comm_devforge',
      agreedWhat: 'Deliver the ed25519 Discord webhook handler by Nov 12 with comprehensive unit tests and documentation.',
      committedById: 'usr_alex',
      expectingDeliveryId: 'usr_sarah',
      relatedRequestId: 'req_01',
      deadline: '2026-11-12T23:59:59Z',
      status: 'active',
      history: [
        { timestamp: '2026-10-22T09:30:00Z', note: 'Commitment initiated following offer acceptance.', authorId: 'usr_alex' },
        { timestamp: '2026-10-28T16:00:00Z', note: 'Midpoint progress check: crypto verification passed.', authorId: 'usr_alex' }
      ],
      createdAt: '2026-10-22T09:30:00Z'
    }
  ];

  const handoffs: TaskHandoff[] = [
    {
      id: 'hnd_01',
      communityId: 'comm_devforge',
      taskId: 'tsk_01',
      previousOwnerId: 'usr_sarah',
      nextOwnerId: 'usr_alex',
      contextNotes: 'Initial scaffold in place; handing over the cryptographic validation and command dispatcher implementation.',
      transferredEvidence: ['https://github.com/devforge/discord-relay/pull/14'],
      accepted: true,
      transferredAt: '2026-10-21T11:00:00Z'
    }
  ];

  const intents: Intent[] = [
    {
      id: 'int_01',
      communityId: 'comm_devforge',
      memberId: 'usr_tariq',
      intentType: 'volunteer',
      targetTitle: 'Arabic Documentation Translation Project',
      targetId: 'req_02',
      status: 'declared',
      createdAt: '2026-10-26T14:00:00Z'
    }
  ];

  const contributions: Contribution[] = [
    {
      id: 'cnt_01',
      communityId: 'comm_devforge',
      memberId: 'usr_sarah',
      categoryId: 'cat_tech',
      title: 'Database Schema & Multi-Tenant Isolation Architecture',
      description: 'Authored foundational tenant isolation models ensuring zero cross-community leakage across all Community OS entities.',
      submissionDate: '2026-02-10T14:00:00Z',
      evidence: [
        { id: 'evi_01', type: 'link', url: 'https://github.com/devforge/community-os/commit/9f81a7b', description: 'PR #1: Tenant Isolation & Schema constraints', submittedAt: '2026-02-10T14:10:00Z' }
      ],
      reviewStatus: 'verified',
      reviewerId: 'usr_alex',
      decisionReason: 'Thoroughly audited schema constraints and isolation tests. Code meets all acceptance criteria.',
      firstPartyConfirmed: true,
      secondPartyConfirmed: true,
      secondPartyId: 'usr_alex',
      sharingValidity: true
    },
    {
      id: 'cnt_02',
      communityId: 'comm_devforge',
      memberId: 'usr_alex',
      categoryId: 'cat_bot',
      title: 'Discord Slash Command Test Engine (DC-3 GuildTest)',
      description: 'Implemented simulated interaction test suite executing /help-request, /task, and /passport commands with permission checks.',
      submissionDate: '2026-03-05T16:00:00Z',
      evidence: [
        { id: 'evi_02', type: 'link', url: 'https://github.com/devforge/guildtest/commit/331a98e', description: 'GuildTest Command runner', submittedAt: '2026-03-05T16:05:00Z' }
      ],
      reviewStatus: 'verified',
      reviewerId: 'usr_sarah',
      decisionReason: 'Validated against test server with 100% command assertions passing.',
      firstPartyConfirmed: true,
      secondPartyConfirmed: true,
      secondPartyId: 'usr_sarah',
      sharingValidity: true
    },
    {
      id: 'cnt_03',
      communityId: 'comm_aicreators',
      memberId: 'usr_tariq',
      categoryId: 'cat_miniapp',
      title: 'Telegram MiniApp Privacy & Boundary Verification Report',
      description: 'Comprehensive audit analyzing initData integrity, secret hash verification, and data exposure boundaries.',
      submissionDate: '2026-10-18T16:00:00Z',
      evidence: [
        { id: 'evi_03', type: 'link', url: 'https://tariq-ai.dev/audits/telegram-miniapp-boundary-2026.pdf', description: 'Full 14-page audit document with reproducible test vectors', submittedAt: '2026-10-18T16:15:00Z' }
      ],
      reviewStatus: 'verified',
      reviewerId: 'usr_sarah',
      decisionReason: 'Independent reviewer confirmed test reproducibility and empirical verification.',
      firstPartyConfirmed: true,
      secondPartyConfirmed: true,
      secondPartyId: 'usr_sarah',
      sharingValidity: true
    }
  ];

  const attestations: MutualAttestation[] = [
    {
      id: 'att_01',
      communityId: 'comm_devforge',
      relatedObjective: 'Review and verify multi-tenant isolation schema constraints',
      partyOneId: 'usr_sarah',
      partyOneConfirmed: true,
      partyOneStatement: 'Delivered schema with foreign key isolation, tenant scoping on all queries, and zero-leakage unit tests.',
      partyTwoId: 'usr_alex',
      partyTwoConfirmed: true,
      partyTwoStatement: 'Tested schema with unauthorized cross-tenant queries; confirmed access properly rejected.',
      evidenceLinks: ['https://github.com/devforge/community-os/commit/9f81a7b'],
      status: 'agreed',
      resolutionNotes: 'Mutual attestation achieved on 2026-02-12.',
      createdAt: '2026-02-10T14:30:00Z'
    }
  ];

  const disputes: Dispute[] = [];

  const outcomes: OutcomeRecord[] = [
    {
      id: 'out_01',
      communityId: 'comm_devforge',
      objective: 'Build multi-tenant foundation and Discord/Telegram adapters for Community OS',
      participatingMemberIds: ['usr_sarah', 'usr_alex'],
      deliveredResult: 'Production-ready Next.js platform with live tenant isolation, NeedSignal, and verified cross-platform links.',
      confirmationStatus: 'verified',
      evidenceUrls: ['https://github.com/devforge/community-os/releases/tag/v1.0.0'],
      date: '2026-03-01',
      shareable: true
    },
    {
      id: 'out_02',
      communityId: 'comm_aicreators',
      objective: 'Establish Telegram MiniApp TrustCheck and boundary verification guidelines',
      participatingMemberIds: ['usr_tariq', 'usr_sarah'],
      deliveredResult: 'Published open benchmark guidelines and tested 5 common Mini App frameworks.',
      confirmationStatus: 'verified',
      evidenceUrls: ['https://tariq-ai.dev/audits/telegram-miniapp-boundary-2026.pdf'],
      date: '2026-10-18',
      shareable: true
    }
  ];

  const portfolioItems: OutcomePortfolioItem[] = [
    {
      id: 'port_01',
      userId: 'usr_sarah',
      outcomeRecordId: 'out_01',
      title: 'Community OS Core Architecture & Multi-Tenant Core',
      roleDescription: 'Lead Systems Architect & Core Maintainer',
      communityName: 'DevForge Builders',
      featured: true,
      isPublic: true
    },
    {
      id: 'port_02',
      userId: 'usr_alex',
      outcomeRecordId: 'out_01',
      title: 'Discord Slash Commands & GuildTest Infrastructure',
      roleDescription: 'Integration Engineer & Bot Developer',
      communityName: 'DevForge Builders',
      featured: true,
      isPublic: true
    },
    {
      id: 'port_03',
      userId: 'usr_tariq',
      outcomeRecordId: 'out_02',
      title: 'Telegram MiniApp Security & TrustCheck Framework',
      roleDescription: 'Security Auditor & Framework Author',
      communityName: 'Global AI Creators',
      featured: true,
      isPublic: true
    }
  ];

  const knowledge: KnowledgeArticle[] = [
    {
      id: 'knw_01',
      communityId: 'comm_devforge',
      title: 'Community OS Tenant Isolation Standards',
      titleAr: 'معايير عزل بيانات المجتمعات في نظام تشغيل المجتمع',
      content: 'Every query executed against Community OS must explicitly include communityId as a mandatory predicate. Cross-community sharing is strictly opt-in through permitted NeedSignal or Action Network channels.',
      category: 'Architecture',
      authorId: 'usr_sarah',
      createdAt: '2026-02-15T09:00:00Z',
      lastReviewedDate: '2026-10-25T10:00:00Z',
      reviewDueIntervalDays: 90,
      version: 2,
      status: 'current',
      sources: [
        { title: 'OWASP Multi-Tenant Security Guidance', url: 'https://owasp.org/www-project-top-ten/', context: 'Section 4: Broken Access Control mitigations.' }
      ]
    },
    {
      id: 'knw_02',
      communityId: 'comm_aicreators',
      title: 'Telegram Mini App Initialization Data Verification',
      titleAr: 'التحقق من بيانات تشغيل تطبيقات تيليجرام المصغرة (InitData)',
      content: 'Never trust raw query string values from Telegram WebApp initData without computing HMAC-SHA256 with the bot token secret. Check auth_date to reject replays older than 86400 seconds.',
      category: 'Security',
      authorId: 'usr_tariq',
      createdAt: '2026-03-01T11:00:00Z',
      lastReviewedDate: '2026-10-20T14:00:00Z',
      reviewDueIntervalDays: 60,
      version: 1,
      status: 'current',
      sources: [
        { title: 'Official Telegram Bot API Webapps Documentation', url: 'https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app', context: 'Cryptographic hash calculation formula.' }
      ]
    }
  ];

  const sourceCards: TrustedSourceCard[] = [
    {
      id: 'src_01',
      communityId: 'comm_devforge',
      factualClaim: 'Discord Interaction endpoints must return HTTP 200 within 3000ms or Discord marks the command failed.',
      primarySource: 'https://discord.com/developers/docs/interactions/receiving-and-responding#responding-to-an-interaction',
      sourceContext: 'Discord Developer Documentation on ACK timeouts.',
      reviewerId: 'usr_alex',
      reviewedDate: '2026-10-28',
      uncertaintyNotes: 'Acknowledged via deferred channel message type 5 if async processing is required.',
      isCurrent: true
    }
  ];

  const links: CommunityLink[] = [
    {
      id: 'lnk_01',
      communityId: 'comm_devforge',
      linkType: 'hub_multipurpose',
      slug: 'devforge-hub',
      title: 'DevForge Main Community Action Hub',
      description: 'Single multipurpose access point for members, experts, and visitors.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 184, starts: 72, submissions: 39, completions: 26, verifiedOutcomes: 18 },
      createdAt: '2026-02-01T10:00:00Z'
    },
    {
      id: 'lnk_02',
      communityId: 'comm_devforge',
      linkType: 'link_9_help_request',
      slug: 'devforge-request-help',
      title: 'Submit Structured NeedSignal Request',
      description: 'Quick link to open structured request form from Discord or Telegram.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 96, starts: 48, submissions: 22, completions: 15, verifiedOutcomes: 11 },
      createdAt: '2026-02-05T12:00:00Z'
    },
    {
      id: 'lnk_03',
      communityId: 'comm_devforge',
      linkType: 'link_1_ranking',
      slug: 'devforge-contribution-ranking',
      title: 'Verified Contribution Directory & Taxonomy',
      description: 'Transparent view of community contribution categories and verified records.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 210, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
      createdAt: '2026-02-10T09:00:00Z'
    },
    {
      id: 'lnk_04',
      communityId: 'comm_aicreators',
      linkType: 'hub_multipurpose',
      slug: 'aicreators-action-hub',
      title: 'AI Creators Action & Evaluation Hub',
      description: 'Action hub connecting Telegram channel broadcasts to active benchmark tasks.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 142, starts: 55, submissions: 28, completions: 19, verifiedOutcomes: 14 },
      createdAt: '2026-02-20T10:00:00Z'
    },
    {
      id: 'lnk_05',
      communityId: 'comm_civic',
      linkType: 'link_12_rsvp',
      slug: 'civic-relief-rsvp',
      title: 'Community Aid Volunteer Registration',
      description: 'RSVP link for upcoming field food drive in District 4.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 88, starts: 42, submissions: 31, completions: 20, verifiedOutcomes: 15 },
      createdAt: '2026-02-25T11:00:00Z'
    },
    {
      id: 'lnk_06',
      communityId: 'comm_devforge',
      linkType: 'link_10_service_offer',
      slug: 'devforge-offer-service',
      title: 'Expert Assistance Offer Link',
      description: 'Submit an offer to help with open community requests and initiatives.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 45, starts: 20, submissions: 12, completions: 9, verifiedOutcomes: 7 },
      createdAt: '2026-03-01T10:00:00Z'
    },
    {
      id: 'lnk_07',
      communityId: 'comm_devforge',
      linkType: 'link_18_task_card',
      slug: 'devforge-task-milestones',
      title: 'QuestLoop Task Milestones Card',
      description: 'Direct inspectable task deliverable status and checklist verification link.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 60, starts: 35, submissions: 18, completions: 14, verifiedOutcomes: 10 },
      createdAt: '2026-03-02T10:00:00Z'
    },
    {
      id: 'lnk_08',
      communityId: 'comm_devforge',
      linkType: 'link_12_rsvp',
      slug: 'devforge-community-event',
      title: 'DevForge Architecture Roundtable RSVP',
      description: 'RSVP link for bi-weekly engineering design and review session.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 72, starts: 40, submissions: 25, completions: 18, verifiedOutcomes: 12 },
      createdAt: '2026-03-03T10:00:00Z'
    },
    {
      id: 'lnk_09',
      communityId: 'comm_devforge',
      linkType: 'link_4_confirmable',
      slug: 'devforge-confirm-contribution',
      title: 'Peer Confirmation & Review Link',
      description: 'Independent verification link for second-party deliverable attestation.',
      audience: 'members_only',
      requiredRole: 'reviewer',
      isRevoked: false,
      stats: { visits: 38, starts: 22, submissions: 15, completions: 12, verifiedOutcomes: 11 },
      createdAt: '2026-03-04T10:00:00Z'
    },
    {
      id: 'lnk_10',
      communityId: 'comm_devforge',
      linkType: 'link_5_portable_card',
      slug: 'devforge-portable-passport',
      title: 'Member Portable Skills Passport Link',
      description: 'Public verifiable passport credentials card and outcome portfolio.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 110, starts: 65, submissions: 40, completions: 30, verifiedOutcomes: 25 },
      createdAt: '2026-03-05T10:00:00Z'
    },
    {
      id: 'lnk_11',
      communityId: 'comm_devforge',
      linkType: 'link_26_outcome_report',
      slug: 'devforge-outcome-showcase',
      title: 'Verified Outcome Card Link',
      description: 'Showcase card linking to authentic verifiable milestones and released artifacts.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 95, starts: 50, submissions: 28, completions: 20, verifiedOutcomes: 16 },
      createdAt: '2026-03-06T10:00:00Z'
    },
    {
      id: 'lnk_12',
      communityId: 'comm_devforge',
      linkType: 'link_16_knowledge_source',
      slug: 'devforge-knowledge-standards',
      title: 'Verified Standards Knowledge Link',
      description: 'Peer-reviewed architecture benchmarks and source reference card.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 82, starts: 30, submissions: 10, completions: 8, verifiedOutcomes: 6 },
      createdAt: '2026-03-07T10:00:00Z'
    },
    {
      id: 'lnk_13',
      communityId: 'comm_devforge',
      linkType: 'link_7_bounties',
      slug: 'devforge-bounties',
      title: 'Community Contribution Recognition Bounties',
      description: 'Reputation credit and recognition opportunities without financial transactions.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 54, starts: 28, submissions: 16, completions: 11, verifiedOutcomes: 8 },
      createdAt: '2026-03-08T10:00:00Z'
    },
    {
      id: 'lnk_14',
      communityId: 'comm_devforge',
      linkType: 'link_17_onboarding',
      slug: 'devforge-join-community',
      title: 'Community Onboarding & Join Link',
      description: 'Onboarding invitation link to join DevForge Builders as a member.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 130, starts: 80, submissions: 55, completions: 42, verifiedOutcomes: 35 },
      createdAt: '2026-03-09T10:00:00Z'
    },
    {
      id: 'lnk_15',
      communityId: 'comm_devforge',
      linkType: 'link_20_multi_community',
      slug: 'devforge-cross-community-help',
      title: 'Multi-Community Cross-Pollination Request',
      description: 'Shared NeedSignal request broadcast across partner technical communities.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 66, starts: 32, submissions: 19, completions: 14, verifiedOutcomes: 10 },
      createdAt: '2026-03-10T10:00:00Z'
    },
    {
      id: 'lnk_16',
      communityId: 'comm_devforge',
      linkType: 'link_24_issue_report',
      slug: 'devforge-issue-report',
      title: 'Issue & Discrepancy Reporting Link',
      description: 'Private report link for submitting delivery issues or dispute escalation.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 25, starts: 12, submissions: 4, completions: 3, verifiedOutcomes: 2 },
      createdAt: '2026-03-11T10:00:00Z'
    },
    {
      id: 'lnk_17',
      communityId: 'comm_devforge',
      linkType: 'link_23_referral',
      slug: 'devforge-referral-invite',
      title: 'Contributor Referral Invitation',
      description: 'Peer-to-peer invitation link with member referral attribution code.',
      audience: 'public',
      referralCode: 'DEVFORGE-ALEX',
      isRevoked: false,
      stats: { visits: 40, starts: 25, submissions: 14, completions: 10, verifiedOutcomes: 8 },
      createdAt: '2026-03-12T10:00:00Z'
    },
    {
      id: 'lnk_18',
      communityId: 'comm_civic',
      linkType: 'hub_multipurpose',
      slug: 'civic-relief-hub',
      title: 'Civic Relief Collective Action Hub',
      description: 'Unified hub for District 4 relief requests, volunteer coordination, and verified attendance.',
      audience: 'public',
      isRevoked: false,
      stats: { visits: 74, starts: 31, submissions: 19, completions: 14, verifiedOutcomes: 11 },
      createdAt: '2026-02-26T10:00:00Z'
    }
  ];

  const events: CommunityEvent[] = [
    {
      id: 'evt_01',
      communityId: 'comm_civic',
      title: 'District 4 Community Relief Distribution',
      description: 'Field distribution of essential supplies and digital literacy enrollment for local families.',
      date: '2026-11-14T09:00:00Z',
      location: 'District 4 Civic Hall & Telegram Live Dispatch',
      rsvps: [
        { userId: 'usr_maya', timestamp: '2026-10-25T10:00:00Z' },
        { userId: 'usr_sarah', timestamp: '2026-10-26T14:00:00Z' }
      ],
      confirmedAttendees: [
        { userId: 'usr_maya', confirmedAt: '2026-10-26T14:30:00Z', evidenceNote: 'Onsite coordinator badge logged.' }
      ]
    },
    {
      id: 'evt_02',
      communityId: 'comm_devforge',
      title: 'DevForge Weekly Architecture & Bounty Triage',
      description: 'Live engineering sync reviewing open NeedSignal bounties, webhook latency targets, and peer verification backlog.',
      date: '2026-12-02T17:00:00Z',
      location: 'Discord Stage #architecture-sync',
      rsvps: [
        { userId: 'usr_sarah', timestamp: '2026-11-02T09:00:00Z' },
        { userId: 'usr_alex', timestamp: '2026-11-02T10:15:00Z' }
      ],
      confirmedAttendees: []
    }
  ];

  const agentKits: AgentKitWorkflow[] = [
    {
      id: 'agt_01',
      communityId: 'comm_devforge',
      name: 'Structured Request Triage Agent',
      nameAr: 'وكيل فرز طلبات المساعدة المنظمة',
      trigger: 'new_request',
      conditions: 'When a new request is created with high or urgent priority',
      allowedActions: ['Post summary to Discord #actions channel', 'Match with top 2 available expert profiles', 'Notify community reviewer'],
      requiresHumanApproval: true,
      status: 'active',
      executionCount: 18,
      lastExecutedAt: '2026-10-28T14:20:00Z',
      actionLog: [
        { timestamp: '2026-10-28T14:20:00Z', action: 'Matched req_04 with 2 expert volunteers', outcome: 'Notification queued for owner review' },
        { timestamp: '2026-10-25T11:05:00Z', action: 'Broadcast req_02 cross-community request', outcome: 'Shared to AI Creators partner hub' }
      ]
    },
    {
      id: 'agt_02',
      communityId: 'comm_devforge',
      name: 'Contribution Review Dispatcher',
      nameAr: 'وكيل توزيع مراجعات المساهمات',
      trigger: 'evidence_submitted',
      conditions: 'When evidence is submitted with verifiable URL',
      allowedActions: ['Assign qualified peer reviewer', 'Generate 48-hour review reminder', 'Check for conflict of interest'],
      requiresHumanApproval: false,
      status: 'active',
      executionCount: 24,
      lastExecutedAt: '2026-10-26T09:10:00Z',
      actionLog: [
        { timestamp: '2026-10-26T09:10:00Z', action: 'Assigned reviewer usr_alex for cnt_01', outcome: 'Review alert sent to Discord DM' }
      ]
    }
  ];

  const miniAppTests: MiniAppTestRun[] = [
    {
      id: 'mat_01',
      appName: 'DevForge Community Hub Mini App',
      appVersion: 'v1.4.2',
      testedAt: '2026-10-28T12:00:00Z',
      testerId: 'usr_tariq',
      testEnvironment: 'telegram_mobile_android',
      checks: [
        { name: 'Telegram WebApp InitData cryptographic hash check', passed: true, evidence: 'HMAC-SHA256 valid with bot secret.' },
        { name: 'Viewport expand & safe area insets compliance', passed: true, evidence: 'Expanded to 100vh with correct bottom nav bar padding.' },
        { name: 'No unauthorized access to chat message history', passed: true, evidence: 'Only current user context is provided; chat history inaccessible as designed.' },
        { name: 'Offline and reconnect state handling', passed: true, evidence: 'Network disconnection banner triggers gracefully without data loss.' }
      ],
      knownLimitations: ['Telegram Desktop does not support biometrics API.'],
      status: 'passed'
    }
  ];

  const discordTests: DiscordCommandTest[] = [
    {
      id: 'dct_01',
      commandName: '/help-request',
      testedRole: 'member',
      simulationInput: 'title="Refactor auth" priority="high"',
      expectedResult: 'Returns interactive embed with link to NeedSignal request form.',
      actualResult: 'HTTP 200 with Type 4 interaction response containing action button.',
      passed: true,
      executedAt: '2026-10-29T10:00:00Z'
    },
    {
      id: 'dct_02',
      commandName: '/my-tasks',
      testedRole: 'member',
      simulationInput: 'userId="usr_alex"',
      expectedResult: 'Lists active QuestLoop tasks assigned to member with completion status.',
      actualResult: 'Embed listing tsk_01 with 2/3 checklist items completed.',
      passed: true,
      executedAt: '2026-10-29T10:05:00Z'
    },
    {
      id: 'dct_03',
      commandName: '/passport',
      testedRole: 'member',
      simulationInput: 'userId="usr_sarah"',
      expectedResult: 'Displays verified skills and portfolio links without exposing private chat data.',
      actualResult: 'Passport card rendered showing 3 verified skills and 2 external portfolio links.',
      passed: true,
      executedAt: '2026-10-29T10:10:00Z'
    }
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif_01',
      userId: 'usr_alex',
      communityId: 'comm_devforge',
      title: 'Offer Accepted on NeedSignal Request',
      message: 'Sarah Al-Mansoor accepted your offer for "Fix Discord Slash Command Latency". QuestLoop task has been created.',
      linkUrl: '/?tab=requests',
      type: 'request',
      read: false,
      channelAttempts: { inApp: true, discord: true, telegram: false },
      createdAt: '2026-10-22T09:05:00Z'
    },
    {
      id: 'notif_02',
      userId: 'usr_sarah',
      communityId: 'comm_devforge',
      title: 'Contribution Verified',
      message: 'Your contribution "Database Schema & Multi-Tenant Isolation" was verified and added to your Portable Outcome Record.',
      linkUrl: '/?tab=trust',
      type: 'review',
      read: true,
      channelAttempts: { inApp: true, discord: true, telegram: true },
      createdAt: '2026-10-20T11:00:00Z'
    }
  ];

  const auditLogs: AuditLogItem[] = [
    {
      id: 'aud_01',
      communityId: 'comm_devforge',
      actorId: 'usr_sarah',
      action: 'community_initialized',
      details: 'Community DevForge Builders initialized with 4 contribution categories.',
      timestamp: '2026-01-10T10:05:00Z'
    },
    {
      id: 'aud_02',
      communityId: 'comm_devforge',
      actorId: 'usr_alex',
      action: 'contribution_verified',
      details: 'Verified contribution cnt_01 after examining git commit evidence.',
      timestamp: '2026-02-10T15:00:00Z'
    },
    {
      id: 'aud_03',
      communityId: 'comm_devforge',
      actorId: 'usr_alex',
      action: 'task_handoff_accepted',
      details: 'Accepted task tsk_01 handoff from Sarah Al-Mansoor.',
      timestamp: '2026-10-21T11:05:00Z'
    }
  ];

  const seedSalt = 'a1b2c3d4e5f67890123456789abcdef0';
  const seedHash = '8a5d00ae33044ab78df5670127dcb11564f87cb6b5f36991fdb23eb6a45f152d392a61253d60aa8b1e8b8207ec73f336fa57fa155844a73e1fd3846cebaa5579';

  const authAccounts: AuthAccount[] = [
    {
      id: 'usr_sarah',
      email: 'sarah@communityos.org',
      passwordHash: seedHash,
      salt: seedSalt,
      emailVerified: true,
      createdAt: '2026-01-10T09:00:00Z',
      updatedAt: '2026-01-10T09:00:00Z'
    },
    {
      id: 'usr_alex',
      email: 'alex@communityos.org',
      passwordHash: seedHash,
      salt: seedSalt,
      emailVerified: true,
      createdAt: '2026-01-12T10:00:00Z',
      updatedAt: '2026-01-12T10:00:00Z'
    },
    {
      id: 'usr_tariq',
      email: 'tariq@communityos.org',
      passwordHash: seedHash,
      salt: seedSalt,
      emailVerified: true,
      createdAt: '2026-01-15T11:00:00Z',
      updatedAt: '2026-01-15T11:00:00Z'
    },
    {
      id: 'usr_maya',
      email: 'maya@communityos.org',
      passwordHash: seedHash,
      salt: seedSalt,
      emailVerified: true,
      createdAt: '2026-01-18T12:00:00Z',
      updatedAt: '2026-01-18T12:00:00Z'
    }
  ];

  return {
    users,
    authAccounts,
    sessions: [],
    devEmails: [],
    communities,
    memberships,
    requests,
    offers,
    expertProfiles,
    appointments,
    polls,
    plans,
    tasks,
    commitments,
    handoffs,
    intents,
    contributions,
    attestations,
    disputes,
    outcomes,
    portfolioItems,
    personalGoals: [],
    savedItems: [],
    supportTickets: [],
    openProjects: [],
    openRooms: [],
    skillProofs: [],
    skillExchangeListings: [],
    skillExchangeMatches: [],
    relayChallenges: [],
    feedbackRequests: [],
    ideaEntries: [],
    focusSprints: [],
    ownerIntegrationProposals: [],
    growthEvents: [],
    personalLimitsConfigs: [],
    creditPricingConfigs: [],
    personalUsageLedger: [],
    creditTransactions: [],
    personalBoosts: [],
    qualifiedReferrals: [],
    personalStorageFiles: [],
    workspaceProTrials: [],
    shareLinkSlotAddons: [],
    promoPostSubmissions: [],
    knowledge,
    sourceCards,
    links,
    events,
    agentKits,
    miniAppTests,
    discordTests,
    notifications,
    auditLogs,
    announcements: [
      {
        id: 'ann_01',
        communityId: 'comm_devforge',
        authorId: 'usr_sarah',
        title: 'Q4 Webhook Reliability Sprint & Open Bounties',
        message: 'We have opened new claimable bounties in Member Space covering multilingual onboarding and Ed25519 bot relay hardening. Link Discord or Telegram to sync deliverables automatically.',
        category: 'bounty',
        pinned: true,
        channels: { inApp: true, discord: true, telegram: true },
        deliveryStatus: { inApp: 'sent', discord: 'sent', telegram: 'skipped_not_configured' },
        createdAt: '2026-11-01T12:00:00Z'
      }
    ],
    inviteCodes: [
      {
        id: 'inv_01',
        communityId: 'comm_devforge',
        code: 'DEVFORGE-2026',
        createdBy: 'usr_sarah',
        roleAssigned: 'member',
        maxUses: 50,
        usesCount: 3,
        isRevoked: false,
        createdAt: '2026-10-15T10:00:00Z'
      }
    ],
    moderationActions: [],
    identityChallenges: [],
    experienceSettings: [],
    dailyCheckIns: [],
    dailyQuestCompletions: [],
    qotdPrompts: [],
    qotdResponses: [],
    kudosRecords: [],
    smallWinRecords: [],
    communityChallenges: [],
    challengeParticipants: [],
    communityTeams: [],
    customBadges: [],
    earnedBadges: [],
    memberExperiencePrefs: [],
    meetMatches: [],
    dataMode: 'demo'
  };
}

export function isProductionRuntime(explicitEnv?: CloudflareEnv): boolean {
  const env = getRuntimeEnv(explicitEnv);
  return env.NODE_ENV === 'production';
}

export function getEmptyProductionSchema(): DatabaseSchema {
  return {
    users: [],
    authAccounts: [],
    externalAuthAccounts: [],
    sessions: [],
    devEmails: [],
    communities: [],
    communityConnections: [],
    memberships: [],
    externalMemberships: [],
    membershipEntryTickets: [],
    requests: [],
    offers: [],
    expertProfiles: [],
    appointments: [],
    polls: [],
    plans: [],
    tasks: [],
    commitments: [],
    handoffs: [],
    intents: [],
    contributions: [],
    attestations: [],
    disputes: [],
    outcomes: [],
    portfolioItems: [],
    personalGoals: [],
    savedItems: [],
    supportTickets: [],
    openProjects: [],
    openRooms: [],
    skillProofs: [],
    skillExchangeListings: [],
    skillExchangeMatches: [],
    relayChallenges: [],
    feedbackRequests: [],
    ideaEntries: [],
    focusSprints: [],
    ownerIntegrationProposals: [],
    growthEvents: [],
    personalLimitsConfigs: [],
    creditPricingConfigs: [],
    personalUsageLedger: [],
    creditTransactions: [],
    personalBoosts: [],
    qualifiedReferrals: [],
    personalStorageFiles: [],
    workspaceProTrials: [],
    shareLinkSlotAddons: [],
    promoPostSubmissions: [],
    knowledge: [],
    sourceCards: [],
    links: [],
    events: [],
    agentKits: [],
    miniAppTests: [],
    discordTests: [],
    notifications: [],
    auditLogs: [],
    announcements: [],
    inviteCodes: [],
    moderationActions: [],
    identityChallenges: [],
    groupConnectionChallenges: [],
    subscriptions: [],
    billingWorkspaces: [],
    monthlyActiveMembersLedger: [],
    monthlyActiveWarnings: [],
    webhookEvents: [],
    referrals: [],
    pendingCheckouts: [],
    scheduledPosts: [],
    communityApiKeys: [],
    outboundWebhooks: [],
    webhookDeliveries: [],
    botConversationStates: [],
    botInteractionLogs: [],
    experienceSettings: [],
    dailyCheckIns: [],
    dailyQuestCompletions: [],
    qotdPrompts: [],
    qotdResponses: [],
    kudosRecords: [],
    smallWinRecords: [],
    communityChallenges: [],
    challengeParticipants: [],
    communityTeams: [],
    customBadges: [],
    earnedBadges: [],
    memberExperiencePrefs: [],
    meetMatches: [],
    processedInteractionIds: [],
    dataMode: 'production'
  };
}

function isWorkspaceProActive(db: DatabaseSchema, ownerUserId: string): boolean {
  const ws = (db.billingWorkspaces || []).find((w) => w.ownerUserId === ownerUserId);
  if (!ws || ws.tier !== 'pro') return false;
  const activeStatus = ws.status === 'active' || (ws.status === 'canceled' && Boolean(ws.cancelAtPeriodEnd));
  if (!activeStatus) return false;
  if (ws.currentPeriodEnd && new Date(ws.currentPeriodEnd) < new Date()) return false;
  return true;
}

function hasAnyOwnerProSubscription(db: DatabaseSchema, ownerUserId: string): boolean {
  if (!ownerUserId) return false;
  if (isWorkspaceProActive(db, ownerUserId)) return true;
  const ownedCommIds = new Set(
    (db.communities || []).filter((c) => c.ownerId === ownerUserId).map((c) => c.id)
  );
  return (db.subscriptions || []).some((s) => {
    if (!ownedCommIds.has(s.communityId) || s.tier !== 'pro') return false;
    const activeStatus = s.status === 'active' || (s.status === 'canceled' && Boolean(s.cancelAtPeriodEnd));
    if (!activeStatus) return false;
    if (s.currentPeriodEnd && new Date(s.currentPeriodEnd) < new Date()) return false;
    return true;
  });
}

function isCommunityProActive(db: DatabaseSchema, communityId: string, scopeKey?: string): boolean {
  const cleanScope = scopeKey?.trim();
  const matchingSub = cleanScope
    ? (db.subscriptions || []).find((s) => s.communityId === communityId && s.scopeKey === cleanScope)
    : (db.subscriptions || []).find(
        (s) => s.communityId === communityId && (!s.scopeKey || s.scopeKey === `community:${communityId}`)
      );

  if (matchingSub && matchingSub.tier === 'pro') {
    const activeStatus =
      matchingSub.status === 'active' ||
      (matchingSub.status === 'canceled' && Boolean(matchingSub.cancelAtPeriodEnd));
    if (activeStatus && (!matchingSub.currentPeriodEnd || new Date(matchingSub.currentPeriodEnd) >= new Date())) {
      return true;
    }
  }

  // Strict per-workspace isolation: never inherit Pro from owner workspace or sibling communities/groups/servers.
  return false;
}

// In-memory cache + file sync + Supabase hydration state
let cachedDb: DatabaseSchema | null = null;
let lastAuthHydratedAt = 0;
let lastFullHydratedAt = 0;
let authHydrationInFlight: Promise<DatabaseSchema> | null = null;
let fullHydrationInFlight: Promise<DatabaseSchema> | null = null;
const AUTH_HYDRATION_TTL_MS = 3000;
const FULL_HYDRATION_TTL_MS = 10000;

const SPARSE_ARRAY_KEYS = new Set(['checklist', 'evidenceIds', 'rules']);
const SPARSE_SCALAR_KEYS = new Set([
  'assignedOfferId',
  'assignedMemberId',
  'statusNotes',
  'allowedCommunityIds',
  'moderationStatus',
  'moderationNote',
  'warningsCount',
  'onboardingStatus',
  'category',
  'expectedOutput',
  'outputExpected',
  'acceptanceCriteria',
  'rewardRecognition',
  'experienceDescription',
  'availability',
  'estimatedHours',
  'requestId'
]);

function mergeById<T>(existing: T[] = [], incoming: T[] = [], idKey: string = 'id'): T[] {
  if (!Array.isArray(incoming) || incoming.length === 0) return existing;
  const map = new Map<string, T>();
  for (const item of existing) {
    const key = String((item as any)?.[idKey] ?? '');
    if (key) map.set(key, item);
  }
  for (const item of incoming) {
    const key = String((item as any)?.[idKey] ?? '');
    if (!key) continue;
    const prev = map.get(key) as Record<string, any> | undefined;
    if (!prev) {
      map.set(key, item);
      continue;
    }
    const merged: Record<string, any> = { ...prev, ...(item as Record<string, any>) };
    for (const k of SPARSE_ARRAY_KEYS) {
      if (Array.isArray(prev[k]) && prev[k].length > 0 && (!Array.isArray(merged[k]) || merged[k].length === 0)) {
        merged[k] = prev[k];
      }
    }
    for (const k of SPARSE_SCALAR_KEYS) {
      const incVal = (item as Record<string, any>)[k];
      if (
        prev[k] !== undefined &&
        prev[k] !== null &&
        (incVal === undefined ||
          incVal === null ||
          (k === 'onboardingStatus' && incVal === 'first_action_completed') ||
          (k === 'category' && incVal === 'General') ||
          (k === 'experienceDescription' && incVal === 'Synced from Community OS repository'))
      ) {
        merged[k] = prev[k];
      }
    }
    map.set(key, merged as T);
  }
  return Array.from(map.values());
}

function triggerEventAutomationsAndWebhooks(
  communityId: string,
  trigger: AgentKitWorkflow['trigger'],
  eventName: string,
  summary: string,
  data: Record<string, any>,
  explicitEnv?: CloudflareEnv,
  scopeKey?: string
): void {
  const db = getDatabase();
  const nowIso = new Date().toISOString();
  const kits = (db.agentKits || []).filter(
    (k) =>
      k.communityId === communityId &&
      k.status === 'active' &&
      k.trigger === trigger &&
      isCommunityProActive(db, communityId, k.scopeKey || scopeKey)
  );
  for (const kit of kits) {
    kit.executionCount = (kit.executionCount || 0) + 1;
    kit.lastExecutedAt = nowIso;
    if (!kit.actionLog) kit.actionLog = [];
    kit.actionLog.unshift({
      timestamp: nowIso,
      action: `Auto-triggered (${trigger})`,
      outcome: summary
    });
    if (kit.actionLog.length > 50) kit.actionLog = kit.actionLog.slice(0, 50);
  }

  const hooks = (db.outboundWebhooks || []).filter(
    (w) =>
      w.communityId === communityId &&
      w.active &&
      (w.events.length === 0 || w.events.includes('*') || w.events.includes(eventName)) &&
      isCommunityProActive(db, communityId, w.scopeKey || scopeKey)
  );
  if (hooks.length > 0) {
    if (!db.webhookDeliveries) db.webhookDeliveries = [];
    const dispatchAll = Promise.all(
      hooks.map(async (hook) => {
        const res = await deliverSignedWebhook({
          webhookId: hook.id,
          url: hook.url,
          encryptedOrPlainSecret: (hook as any).secretEncrypted || hook.secretHash,
          eventType: eventName,
          data: { communityId, ...data },
          explicitEnv
        });
        hook.lastTriggeredAt = new Date().toISOString();
        db.webhookDeliveries!.unshift({
          id: `whd_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          webhookId: hook.id,
          communityId,
          eventType: eventName,
          statusCode: res.statusCode,
          success: res.success,
          error: res.error,
          deliveredAt: new Date().toISOString()
        });
        if (db.webhookDeliveries!.length > 200) {
          db.webhookDeliveries = db.webhookDeliveries!.slice(0, 200);
        }
      })
    )
      .then(() => saveDatabase(db))
      .catch(() => {});
    const cfCtx = getCloudflareExecutionContext();
    if (cfCtx?.waitUntil) {
      cfCtx.waitUntil(dispatchAll);
    }
  }
}

/**
 * Hydrate in-memory database from Supabase on Cloudflare Workers cold start (or TTL refresh).
 * Supports scope = 'auth' (10 core tables) or scope = 'full' (10 core tables + snapshot fast-path).
 * In production, Supabase is authoritative for state without leaking demo fixtures.
 */
export async function ensureDatabaseHydrated(
  explicitEnv?: CloudflareEnv,
  forceOrOpts: boolean | { force?: boolean; scope?: HydrationScope } = false
): Promise<DatabaseSchema> {
  await resolveRuntimeEnvAsync(explicitEnv);
  const db = getDatabase();
  if (!isSupabaseConfigured(explicitEnv)) {
    return db;
  }

  const scope: HydrationScope =
    typeof forceOrOpts === 'object' && forceOrOpts?.scope ? forceOrOpts.scope : 'full';
  const force = typeof forceOrOpts === 'boolean' ? forceOrOpts : Boolean(forceOrOpts?.force);

  const now = Date.now();
  if (!force) {
    if (scope === 'auth') {
      const authFresh = lastAuthHydratedAt > 0 && now - lastAuthHydratedAt < AUTH_HYDRATION_TTL_MS;
      const fullFresh = lastFullHydratedAt > 0 && now - lastFullHydratedAt < FULL_HYDRATION_TTL_MS;
      if (authFresh || fullFresh) {
        return db;
      }
      if (fullHydrationInFlight) {
        return fullHydrationInFlight;
      }
      if (authHydrationInFlight) {
        return authHydrationInFlight;
      }
    } else {
      if (lastFullHydratedAt > 0 && now - lastFullHydratedAt < FULL_HYDRATION_TTL_MS) {
        return db;
      }
      if (fullHydrationInFlight) {
        return fullHydrationInFlight;
      }
    }
  }

  const runHydration = (async () => {
    try {
      const remote = await hydrateDatabaseFromSupabase(explicitEnv, scope);
      if (remote) {
        if (remote.users?.length) db.users = mergeById(db.users, remote.users, 'id');
        if (remote.authAccounts?.length) db.authAccounts = mergeById(db.authAccounts || [], remote.authAccounts, 'id');
        if (remote.sessionsLoaded && Array.isArray(remote.sessions)) {
          db.sessions = remote.sessions;
        } else if (remote.sessions?.length) {
          db.sessions = mergeById(db.sessions || [], remote.sessions, 'id');
        }
        if (remote.communities?.length) db.communities = mergeById(db.communities, remote.communities, 'id');
        if (remote.memberships?.length) db.memberships = mergeById(db.memberships, remote.memberships, 'id');
        if (remote.requests?.length) db.requests = mergeById(db.requests, remote.requests, 'id');
        if (remote.offers?.length) db.offers = mergeById(db.offers, remote.offers, 'id');
        if (remote.tasks?.length) db.tasks = mergeById(db.tasks, remote.tasks, 'id');
        if (remote.contributions?.length) db.contributions = mergeById(db.contributions, remote.contributions, 'id');
        if (remote.subscriptions?.length) db.subscriptions = mergeById(db.subscriptions || [], remote.subscriptions, 'id');
        if (remote.billingWorkspaces?.length) db.billingWorkspaces = mergeById(db.billingWorkspaces || [], remote.billingWorkspaces, 'id');
        if (remote.monthlyActiveMembersLedger?.length) {
          const combined = mergeById(
            db.monthlyActiveMembersLedger || [],
            remote.monthlyActiveMembersLedger,
            'id'
          );
          const mamMap = new Map<string, (typeof combined)[number]>();
          for (const entry of combined) {
            const k = `${entry.workspaceId}:${entry.monthKey}:${entry.identityKey}:${entry.scopeKey || ''}`;
            const prev = mamMap.get(k);
            if (!prev || (Date.parse(entry.lastSeenAt || '') || 0) >= (Date.parse(prev.lastSeenAt || '') || 0)) {
              mamMap.set(k, entry);
            }
          }
          db.monthlyActiveMembersLedger = Array.from(mamMap.values());
        }
        if (remote.monthlyActiveWarnings?.length) {
          const combinedWarn = mergeById(db.monthlyActiveWarnings || [], remote.monthlyActiveWarnings, 'id');
          const warnMap = new Map<string, (typeof combinedWarn)[number]>();
          for (const w of combinedWarn) {
            warnMap.set(`${w.workspaceId}:${w.monthKey}:${w.thresholdPct}`, w);
          }
          db.monthlyActiveWarnings = Array.from(warnMap.values());
        }
        if (remote.referrals?.length) db.referrals = mergeById(db.referrals || [], remote.referrals, 'id');
        if (remote.identityChallenges?.length) db.identityChallenges = mergeById(db.identityChallenges || [], remote.identityChallenges, 'id');
        if (remote.groupConnectionChallenges?.length) {
          db.groupConnectionChallenges = mergeById(db.groupConnectionChallenges || [], remote.groupConnectionChallenges, 'id');
        }
        if (remote.auditLogs?.length) db.auditLogs = mergeById(db.auditLogs || [], remote.auditLogs, 'id');
        if (remote.polls?.length) db.polls = mergeById(db.polls, remote.polls, 'id');
        if (remote.plans?.length) db.plans = mergeById(db.plans, remote.plans, 'id');
        if (remote.expertProfiles?.length) db.expertProfiles = mergeById(db.expertProfiles, remote.expertProfiles, 'id');
        if (remote.appointments?.length) db.appointments = mergeById(db.appointments, remote.appointments, 'id');
        if (remote.handoffs?.length) db.handoffs = mergeById(db.handoffs, remote.handoffs, 'id');
        if (remote.intents?.length) db.intents = mergeById(db.intents, remote.intents, 'id');
        if (remote.attestations?.length) db.attestations = mergeById(db.attestations, remote.attestations, 'id');
        if (remote.disputes?.length) db.disputes = mergeById(db.disputes, remote.disputes, 'id');
        if (remote.outcomes?.length) db.outcomes = mergeById(db.outcomes, remote.outcomes, 'id');
        if (remote.portfolioItems?.length) db.portfolioItems = mergeById(db.portfolioItems, remote.portfolioItems, 'id');
        if (remote.personalGoals?.length) db.personalGoals = mergeById(db.personalGoals || [], remote.personalGoals, 'id');
        if (remote.savedItems?.length) db.savedItems = mergeById(db.savedItems || [], remote.savedItems, 'id');
        if (remote.supportTickets?.length) db.supportTickets = mergeById(db.supportTickets || [], remote.supportTickets, 'id');
        if (remote.openProjects?.length) db.openProjects = mergeById(db.openProjects || [], remote.openProjects, 'id');
        if (remote.openRooms?.length) db.openRooms = mergeById(db.openRooms || [], remote.openRooms, 'id');
        if (remote.skillProofs?.length) db.skillProofs = mergeById(db.skillProofs || [], remote.skillProofs, 'id');
        if (remote.skillExchangeListings?.length) db.skillExchangeListings = mergeById(db.skillExchangeListings || [], remote.skillExchangeListings, 'id');
        if (remote.skillExchangeMatches?.length) db.skillExchangeMatches = mergeById(db.skillExchangeMatches || [], remote.skillExchangeMatches, 'id');
        if (remote.relayChallenges?.length) db.relayChallenges = mergeById(db.relayChallenges || [], remote.relayChallenges, 'id');
        if (remote.feedbackRequests?.length) db.feedbackRequests = mergeById(db.feedbackRequests || [], remote.feedbackRequests, 'id');
        if (remote.ideaEntries?.length) db.ideaEntries = mergeById(db.ideaEntries || [], remote.ideaEntries, 'id');
        if (remote.focusSprints?.length) db.focusSprints = mergeById(db.focusSprints || [], remote.focusSprints, 'id');
        if (remote.ownerIntegrationProposals?.length) db.ownerIntegrationProposals = mergeById(db.ownerIntegrationProposals || [], remote.ownerIntegrationProposals, 'id');
        if (remote.growthEvents?.length) db.growthEvents = mergeById(db.growthEvents || [], remote.growthEvents, 'id');
        if (remote.personalLimitsConfigs?.length) db.personalLimitsConfigs = mergeById(db.personalLimitsConfigs || [], remote.personalLimitsConfigs, 'id');
        if (remote.creditPricingConfigs?.length) db.creditPricingConfigs = mergeById(db.creditPricingConfigs || [], remote.creditPricingConfigs, 'id');
        if (remote.personalUsageLedger?.length) db.personalUsageLedger = mergeById(db.personalUsageLedger || [], remote.personalUsageLedger, 'id');
        if (remote.creditTransactions?.length) db.creditTransactions = mergeById(db.creditTransactions || [], remote.creditTransactions, 'id');
        if (remote.personalBoosts?.length) db.personalBoosts = mergeById(db.personalBoosts || [], remote.personalBoosts, 'id');
        if (remote.qualifiedReferrals?.length) db.qualifiedReferrals = mergeById(db.qualifiedReferrals || [], remote.qualifiedReferrals, 'id');
        if (remote.personalStorageFiles?.length) db.personalStorageFiles = mergeById(db.personalStorageFiles || [], remote.personalStorageFiles, 'id');
        if (remote.workspaceProTrials?.length) db.workspaceProTrials = mergeById(db.workspaceProTrials || [], remote.workspaceProTrials, 'id');
        if (remote.shareLinkSlotAddons?.length) db.shareLinkSlotAddons = mergeById(db.shareLinkSlotAddons || [], remote.shareLinkSlotAddons, 'id');
        if (remote.promoPostSubmissions?.length) db.promoPostSubmissions = mergeById(db.promoPostSubmissions || [], remote.promoPostSubmissions, 'id');
        if (remote.knowledge?.length) db.knowledge = mergeById(db.knowledge, remote.knowledge, 'id');
        if (remote.sourceCards?.length) db.sourceCards = mergeById(db.sourceCards, remote.sourceCards, 'id');
        if (remote.links?.length) db.links = mergeById(db.links, remote.links, 'id');
        if (remote.events?.length) db.events = mergeById(db.events, remote.events, 'id');
        if (remote.agentKits?.length) db.agentKits = mergeById(db.agentKits, remote.agentKits, 'id');
        if (remote.notifications?.length) db.notifications = mergeById(db.notifications, remote.notifications, 'id');
        if (remote.announcements?.length) db.announcements = mergeById(db.announcements || [], remote.announcements, 'id');
        if (remote.inviteCodes?.length) db.inviteCodes = mergeById(db.inviteCodes || [], remote.inviteCodes, 'id');
        if (remote.moderationActions?.length) db.moderationActions = mergeById(db.moderationActions || [], remote.moderationActions, 'id');
        if (remote.pendingCheckouts?.length) db.pendingCheckouts = mergeById(db.pendingCheckouts || [], remote.pendingCheckouts, 'id');
        if (remote.scheduledPosts?.length) db.scheduledPosts = mergeById(db.scheduledPosts || [], remote.scheduledPosts, 'id');
        if (remote.communityApiKeys?.length) db.communityApiKeys = mergeById(db.communityApiKeys || [], remote.communityApiKeys, 'id');
        if (remote.outboundWebhooks?.length) db.outboundWebhooks = mergeById(db.outboundWebhooks || [], remote.outboundWebhooks, 'id');
        if (remote.webhookDeliveries?.length) db.webhookDeliveries = mergeById(db.webhookDeliveries || [], remote.webhookDeliveries, 'id');
        if (remote.webhookEvents?.length) db.webhookEvents = mergeById(db.webhookEvents || [], remote.webhookEvents, 'id');
        if (remote.botConversationStates?.length) {
          db.botConversationStates = mergeById(db.botConversationStates || [], remote.botConversationStates, 'id');
        }
        if (remote.botInteractionLogs?.length) {
          db.botInteractionLogs = mergeById(db.botInteractionLogs || [], remote.botInteractionLogs, 'id');
        }
        if (remote.externalAuthAccounts?.length) {
          db.externalAuthAccounts = mergeById(db.externalAuthAccounts || [], remote.externalAuthAccounts, 'id');
        }
        if (remote.communityConnections?.length) {
          db.communityConnections = mergeById(db.communityConnections || [], remote.communityConnections, 'id');
        }
        if (remote.externalMemberships?.length) {
          db.externalMemberships = mergeById(db.externalMemberships || [], remote.externalMemberships, 'id');
        }
        if (remote.membershipEntryTickets?.length) {
          db.membershipEntryTickets = mergeById(db.membershipEntryTickets || [], remote.membershipEntryTickets, 'id');
        }
        if (remote.experienceSettings?.length) {
          db.experienceSettings = mergeById(db.experienceSettings || [], remote.experienceSettings, 'id');
        }
        if (remote.dailyCheckIns?.length) {
          db.dailyCheckIns = mergeById(db.dailyCheckIns || [], remote.dailyCheckIns, 'id');
        }
        if (remote.dailyQuestCompletions?.length) {
          db.dailyQuestCompletions = mergeById(db.dailyQuestCompletions || [], remote.dailyQuestCompletions, 'id');
        }
        if (remote.qotdPrompts?.length) {
          db.qotdPrompts = mergeById(db.qotdPrompts || [], remote.qotdPrompts, 'id');
        }
        if (remote.qotdResponses?.length) {
          db.qotdResponses = mergeById(db.qotdResponses || [], remote.qotdResponses, 'id');
        }
        if (remote.kudosRecords?.length) {
          db.kudosRecords = mergeById(db.kudosRecords || [], remote.kudosRecords, 'id');
        }
        if (remote.communityChallenges?.length) {
          db.communityChallenges = mergeById(db.communityChallenges || [], remote.communityChallenges, 'id');
        }
        if (remote.challengeParticipants?.length) {
          db.challengeParticipants = mergeById(db.challengeParticipants || [], remote.challengeParticipants, 'id');
        }
        if (remote.communityTeams?.length) {
          db.communityTeams = mergeById(db.communityTeams || [], remote.communityTeams, 'id');
        }
        if (remote.customBadges?.length) {
          db.customBadges = mergeById(db.customBadges || [], remote.customBadges, 'id');
        }
        if (remote.earnedBadges?.length) {
          db.earnedBadges = mergeById(db.earnedBadges || [], remote.earnedBadges, 'id');
        }
        if (remote.memberExperiencePrefs?.length) {
          db.memberExperiencePrefs = mergeById(db.memberExperiencePrefs || [], remote.memberExperiencePrefs, 'id');
        }
        if (remote.meetMatches?.length) {
          db.meetMatches = mergeById(db.meetMatches || [], remote.meetMatches, 'id');
        }
        if (Array.isArray(remote.processedInteractionIds) && remote.processedInteractionIds.length > 0) {
          db.processedInteractionIds = Array.from(
            new Set([...(remote.processedInteractionIds || []), ...(db.processedInteractionIds || [])])
          ).slice(0, 500);
        }
        if (isProductionRuntime(explicitEnv)) {
          db.dataMode = 'production';
        } else if (remote.dataMode) {
          db.dataMode = remote.dataMode;
        }
        const hydratedNow = Date.now();
        lastAuthHydratedAt = hydratedNow;
        if (scope === 'full') {
          lastFullHydratedAt = hydratedNow;
        }
        markHydratedCollectionDigests(db, scope, explicitEnv, Boolean(remote.usedSnapshotFastPath));
      }
    } catch (err: any) {
      console.warn('[Supabase Hydration Warning]:', err?.message || err);
    } finally {
      if (scope === 'auth') {
        authHydrationInFlight = null;
      } else {
        fullHydrationInFlight = null;
      }
    }
    return db;
  })();

  if (scope === 'auth') {
    authHydrationInFlight = runHydration;
  } else {
    fullHydrationInFlight = runHydration;
  }
  return runHydration;
}

function canUseLocalFileSystem(explicitEnv?: CloudflareEnv): boolean {
  if (isCloudflareWorkerRuntime()) return false;
  if (isProductionRuntime(explicitEnv)) return false;
  return typeof process !== 'undefined' && typeof fs?.existsSync === 'function';
}

function ensureDataFile(): void {
  if (!canUseLocalFileSystem()) return;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(DB_FILE)) {
      const seed = isProductionRuntime() ? getEmptyProductionSchema() : getInitialSeedData();
      fs.writeFileSync(DB_FILE, JSON.stringify(seed, null, 2), 'utf-8');
      cachedDb = seed;
    }
  } catch {
    // Ephemeral Workers filesystem: operate cleanly in memory + Supabase
  }
}

export function getDatabase(): DatabaseSchema {
  const isProd = isProductionRuntime();
  const normalizeDb = (db: DatabaseSchema): DatabaseSchema => {
    if (!db.authAccounts) db.authAccounts = [];
    if (!db.externalAuthAccounts) db.externalAuthAccounts = [];
    if (!db.sessions) db.sessions = [];
    if (!db.devEmails) db.devEmails = [];
    if (!db.communityConnections) db.communityConnections = [];
    if (!db.externalMemberships) db.externalMemberships = [];
    if (!db.membershipEntryTickets) db.membershipEntryTickets = [];
    if (!db.announcements) db.announcements = [];
    if (!db.inviteCodes) db.inviteCodes = [];
    if (!db.moderationActions) db.moderationActions = [];
    if (!db.notifications) db.notifications = [];
    if (!db.events) db.events = [];
    if (!db.auditLogs) db.auditLogs = [];
    if (!db.pendingCheckouts) db.pendingCheckouts = [];
    if (!db.billingWorkspaces) db.billingWorkspaces = [];
    if (!db.monthlyActiveMembersLedger) db.monthlyActiveMembersLedger = [];
    if (!db.monthlyActiveWarnings) db.monthlyActiveWarnings = [];
    if (!db.scheduledPosts) db.scheduledPosts = [];
    if (!db.communityApiKeys) db.communityApiKeys = [];
    if (!db.outboundWebhooks) db.outboundWebhooks = [];
    if (!db.webhookDeliveries) db.webhookDeliveries = [];
    if (!db.botConversationStates) db.botConversationStates = [];
    if (!db.botInteractionLogs) db.botInteractionLogs = [];
    if (!db.experienceSettings) db.experienceSettings = [];
    if (!db.dailyCheckIns) db.dailyCheckIns = [];
    if (!db.dailyQuestCompletions) db.dailyQuestCompletions = [];
    if (!db.qotdPrompts) db.qotdPrompts = [];
    if (!db.qotdResponses) db.qotdResponses = [];
    if (!db.kudosRecords) db.kudosRecords = [];
    if (!db.smallWinRecords) db.smallWinRecords = [];
    if (!db.communityChallenges) db.communityChallenges = [];
    if (!db.challengeParticipants) db.challengeParticipants = [];
    if (!db.communityTeams) db.communityTeams = [];
    if (!db.customBadges) db.customBadges = [];
    if (!db.earnedBadges) db.earnedBadges = [];
    if (!db.memberExperiencePrefs) db.memberExperiencePrefs = [];
    if (!db.meetMatches) db.meetMatches = [];

    // Backfill membership lifecycle fields non-destructively
    for (const m of db.memberships || []) {
      if (!m.status) {
        m.status = m.moderationStatus === 'suspended' ? 'suspended' : 'verified';
      }
      if (!m.verificationMethod) {
        const ownerMatch = (db.communities || []).some((c) => c.id === m.communityId && c.ownerId === m.userId);
        m.verificationMethod = ownerMatch ? 'owner_created' : 'manual';
      }
      if (m.status === 'verified' && !m.verifiedAt) {
        m.verifiedAt = m.joinedAt;
      }
      if (!m.lastVerifiedAt) {
        m.lastVerifiedAt = m.joinedAt;
      }
    }

    // Backfill externalAuthAccounts from users.identities (unique by provider + normalized providerUserId)
    for (const u of db.users || []) {
      const dcId = normalizeExternalUserId('discord', u.identities?.discordId);
      if (dcId && !db.externalAuthAccounts.some((a) => a.provider === 'discord' && a.providerUserId === dcId)) {
        db.externalAuthAccounts.push({
          id: `ext_dc_${dcId}`,
          userId: u.id,
          provider: 'discord',
          providerUserId: dcId,
          providerUsername: u.identities?.discordUsername,
          linkedAt: u.identities?.linkedAt || u.createdAt
        });
      }
      const tgId = normalizeExternalUserId('telegram', u.identities?.telegramId);
      if (tgId && !db.externalAuthAccounts.some((a) => a.provider === 'telegram' && a.providerUserId === tgId)) {
        db.externalAuthAccounts.push({
          id: `ext_tg_${tgId}`,
          userId: u.id,
          provider: 'telegram',
          providerUserId: tgId,
          providerUsername: u.identities?.telegramUsername,
          linkedAt: u.identities?.linkedAt || u.createdAt
        });
      }
    }

    // Backfill communityConnections from community discordConfig / telegramConfig without creating duplicates
    for (const c of db.communities || []) {
      if (c.discordConfig?.connected && c.discordConfig.serverId) {
        const sid = String(c.discordConfig.serverId).trim();
        if (sid && !db.communityConnections.some((cc) => cc.platform === 'discord' && cc.externalChatId === sid)) {
          db.communityConnections.push({
            id: `cc_dc_${sid}`,
            communityId: c.id,
            platform: 'discord',
            externalChatId: sid,
            externalChatName: c.discordConfig.serverName || c.name,
            connectionStatus: c.discordConfig.status || 'connected_and_verified',
            botInstalled: c.discordConfig.botPresence !== false,
            permissionsVerified: (c.discordConfig.missingPermissions || []).length === 0,
            connectedBy: c.ownerId,
            connectedAt: c.createdAt,
            lastVerifiedAt: c.discordConfig.lastChecked || c.createdAt
          });
        }
      }
      if (c.telegramConfig?.connected && c.telegramConfig.groupId) {
        const gid = String(c.telegramConfig.groupId).trim();
        if (gid && !db.communityConnections.some((cc) => cc.platform === 'telegram' && cc.externalChatId === gid)) {
          db.communityConnections.push({
            id: `cc_tg_${gid}`,
            communityId: c.id,
            platform: 'telegram',
            externalChatId: gid,
            externalChatName: c.telegramConfig.groupTitle || c.name,
            connectionStatus: c.telegramConfig.status || 'connected_and_verified',
            botInstalled: c.telegramConfig.botMembership !== false,
            permissionsVerified: Boolean(c.telegramConfig.botIsAdmin ?? true),
            connectedBy: c.ownerId,
            connectedAt: c.createdAt,
            lastVerifiedAt: c.telegramConfig.lastChecked || c.createdAt
          });
        }
      }
    }

    if (isProd) {
      db.dataMode = 'production';
      return db;
    }
    if ((db.dataMode || 'demo') === 'demo') {
      if (db.announcements.length === 0 || db.inviteCodes.length === 0 || db.events.length === 0) {
        const seed = getInitialSeedData();
        if (db.announcements.length === 0 && seed.announcements) db.announcements = seed.announcements;
        if (db.inviteCodes.length === 0 && seed.inviteCodes) db.inviteCodes = seed.inviteCodes;
        if (db.events.length === 0 && seed.events) db.events = seed.events;
      }
    }
    return db;
  };

  if (cachedDb) {
    return normalizeDb(cachedDb);
  }
  if (canUseLocalFileSystem()) {
    ensureDataFile();
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        cachedDb = normalizeDb(JSON.parse(raw));
        if (!isProd) {
          if (cachedDb.authAccounts!.length === 0) {
            const seed = getInitialSeedData();
            cachedDb.authAccounts = seed.authAccounts;
            saveDatabase(cachedDb);
          }
          if (cachedDb.links && cachedDb.links.length < 18) {
            const seed = getInitialSeedData();
            for (const seedLink of seed.links) {
              if (!cachedDb.links.some(l => l.slug === seedLink.slug)) {
                cachedDb.links.push(seedLink);
              }
            }
            saveDatabase(cachedDb);
          }
        }
        return cachedDb;
      }
    } catch {
      // Ephemeral Workers runtime: initialize clean state in memory
    }
  }
  cachedDb = normalizeDb(isProd ? getEmptyProductionSchema() : getInitialSeedData());
  return cachedDb;
}

export function getCommunityHubSlug(
  community: Pick<Community, 'id' | 'slug'> | undefined,
  linksList?: CommunityLink[]
): string {
  if (!community) return '';
  const links = linksList || getDatabase().links || [];
  const activeHub = links.find(
    (l) => l.communityId === community.id && l.linkType === 'hub_multipurpose' && !l.isRevoked
  );
  if (activeHub?.slug) return activeHub.slug;
  return `${community.slug || community.id}-hub`;
}

export function isCloudflareWorkerRuntime(): boolean {
  try {
    const ctx = (globalThis as any)[Symbol.for('__cloudflare-context__')];
    return Boolean(ctx && typeof ctx === 'object');
  } catch {
    return false;
  }
}

export async function persistDatabaseNow(
  explicitEnv?: CloudflareEnv,
  options?: { scope?: HydrationScope }
): Promise<{ ok: boolean; error?: string }> {
  if (!cachedDb) return { ok: true };
  await resolveRuntimeEnvAsync(explicitEnv);
  if (isSupabaseConfigured(explicitEnv)) {
    try {
      const res = await syncDatabaseToSupabase(cachedDb, explicitEnv, options);
      if (res.success) {
        const now = Date.now();
        lastAuthHydratedAt = now;
        return { ok: true };
      }
      return { ok: false, error: res.error || 'Supabase sync failed' };
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.warn('[Supabase Immediate Sync Warning]:', msg);
      return { ok: false, error: msg };
    }
  }
  if (isProductionRuntime(explicitEnv) && isCloudflareWorkerRuntime()) {
    const creds = resolveSupabaseCredentials(explicitEnv);
    return {
      ok: false,
      error:
        creds.keyError ||
        creds.urlError ||
        'Production persistence unavailable: SUPABASE_URL and SUPABASE_SECRET_KEY are required in Cloudflare Workers.'
    };
  }
  return { ok: true };
}

export function saveDatabase(db: DatabaseSchema): void {
  cachedDb = db;

  // All mutating API routes explicitly await persistDatabaseNow(env) once at completion.
  // Do NOT trigger redundant cfCtx.waitUntil(syncDatabaseToSupabase(db)) inside intermediate helper
  // mutations, which would multiply Cloudflare Worker subrequests and breach the 50-subrequest limit.

  // Local filesystem persistence (Node.js & local development ONLY; skipped in Cloudflare Workers & production)
  if (!canUseLocalFileSystem()) return;
  try {
    ensureDataFile();
    const tempFile = `${DB_FILE}.tmp.${Date.now()}`;
    fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf-8');
    fs.renameSync(tempFile, DB_FILE);
  } catch {
    // Ephemeral serverless/Workers filesystem: gracefully fallback to Supabase & memory
  }
}

// Database Operations
export const dbOperations = {
  // Communities
  getCommunities: () => getDatabase().communities,
  getCommunityById: (id: string) => getDatabase().communities.find(c => c.id === id || c.slug === id),
  createCommunity: (comm: Omit<Community, 'id' | 'createdAt'>) => {
    const db = getDatabase();
    const newCommunity: Community = {
      ...comm,
      id: `comm_${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    db.communities.push(newCommunity);

    // Create owner membership
    const nowIso = new Date().toISOString();
    const ownerMembership: CommunityMembership = {
      id: `mem_${Date.now()}_owner`,
      userId: comm.ownerId,
      communityId: newCommunity.id,
      role: 'community_owner',
      status: 'verified',
      verificationMethod: 'owner_created',
      verifiedAt: nowIso,
      lastVerifiedAt: nowIso,
      joinedAt: nowIso,
      onboardingStatus: 'first_action_completed',
      moderationStatus: 'active'
    };
    if (!db.memberships) db.memberships = [];
    db.memberships.push(ownerMembership);

    // Create initial community hub link
    if (!db.links) db.links = [];
    db.links.push({
      id: `lnk_${Date.now()}_hub`,
      communityId: newCommunity.id,
      linkType: 'hub_multipurpose',
      slug: `${newCommunity.slug || newCommunity.id}-hub`,
      title: `${newCommunity.name} Action Hub`,
      description: `Universal access hub for ${newCommunity.name}`,
      audience: 'public',
      isRevoked: false,
      stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
      createdAt: nowIso
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: newCommunity.id,
      actorId: comm.ownerId,
      action: 'community_created',
      details: `Created community ${newCommunity.name}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return newCommunity;
  },

  joinCommunity: (
    communityId: string,
    userId: string,
    options?: { verificationMethod?: VerificationMethod; role?: UserRole }
  ) => {
    const db = getDatabase();
    if (!db.memberships) db.memberships = [];
    const nowIso = new Date().toISOString();
    const method: VerificationMethod = options?.verificationMethod || 'manual';
    let mem = db.memberships.find(m => m.communityId === communityId && m.userId === userId);
    if (!mem) {
      mem = {
        id: `mem_${Date.now()}_${userId}`,
        userId,
        communityId,
        role: options?.role || 'member',
        status: 'verified',
        verificationMethod: method,
        verifiedAt: nowIso,
        lastVerifiedAt: nowIso,
        joinedAt: nowIso,
        onboardingStatus: 'first_action_completed',
        moderationStatus: 'active'
      };
      db.memberships.push(mem);
      db.auditLogs.unshift({
        id: `aud_${Date.now()}`,
        communityId,
        actorId: userId,
        action: 'community_joined',
        details: `User ${userId} joined community ${communityId} (${method})`,
        timestamp: nowIso
      });
      triggerEventAutomationsAndWebhooks(
        communityId,
        'new_member',
        'member.joined',
        `Member ${userId} joined community`,
        { userId, role: mem.role }
      );
      saveDatabase(db);
    } else if (mem.status === 'left' || mem.status === 'verification_expired' || mem.status === 'pending') {
      mem.status = 'verified';
      mem.verificationMethod = method;
      mem.verifiedAt = mem.verifiedAt || nowIso;
      mem.lastVerifiedAt = nowIso;
      mem.revokedAt = undefined;
      mem.revocationReason = undefined;
      if (options?.role && mem.role === 'member') mem.role = options.role;
      saveDatabase(db);
    }
    return mem;
  },

  leaveCommunity: (communityId: string, userId: string): { success: boolean; error?: string } => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) {
      return { success: false, error: 'Community not found' };
    }
    if (comm.ownerId === userId) {
      return {
        success: false,
        error: 'Community owners cannot leave their own community before transferring ownership.'
      };
    }
    const mem = db.memberships.find(m => m.communityId === communityId && m.userId === userId && m.status !== 'left' && m.status !== 'removed');
    if (!mem) {
      return { success: false, error: 'Active membership record not found' };
    }
    const nowIso = new Date().toISOString();
    // Preserve membership record & historical contributions while revoking active access
    mem.status = 'left';
    mem.revokedAt = nowIso;
    mem.revocationReason = 'Voluntarily left community';
    if (db.externalMemberships) {
      for (const em of db.externalMemberships) {
        if (em.communityId === communityId && em.userId === userId && em.status === 'verified') {
          em.status = 'left';
          em.lastVerifiedAt = nowIso;
        }
      }
    }
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId,
      actorId: userId,
      action: 'community_left',
      details: `User ${userId} voluntarily left community ${communityId} (historical deliverables preserved)`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return { success: true };
  },

  exportUserPersonalData: (userId: string) => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId);
    if (!user) return null;
    return {
      exportedAt: new Date().toISOString(),
      schemaVersion: '1.0',
      profile: {
        id: user.id,
        name: user.name,
        email: user.email,
        bio: user.bio,
        platformRole: user.platformRole,
        createdAt: user.createdAt,
        identities: user.identities,
        passport: user.passport,
        privacy: user.privacy,
        notificationPreferences: user.notificationPreferences,
        policyConsent: user.policyConsent,
        personalPreferences: user.personalPreferences
      },
      memberships: db.memberships.filter(m => m.userId === userId),
      requestsCreated: db.requests.filter(r => r.creatorId === userId),
      offersSubmitted: db.offers.filter(o => o.memberId === userId),
      tasksAssigned: db.tasks.filter(t => t.assigneeId === userId),
      commitments: db.commitments.filter(c => c.committedById === userId || c.expectingDeliveryId === userId),
      contributions: db.contributions.filter(c => c.memberId === userId),
      outcomes: db.outcomes.filter(o => o.participatingMemberIds.includes(userId)),
      portfolioItems: db.portfolioItems.filter(p => p.userId === userId),
      personalGoals: (db.personalGoals || []).filter(g => g.userId === userId),
      savedItems: (db.savedItems || []).filter(s => s.userId === userId),
      supportTickets: (db.supportTickets || []).filter(t => t.userId === userId),
      openProjects: (db.openProjects || []).filter(p => p.ownerId === userId),
      openRooms: (db.openRooms || []).filter(r => r.ownerId === userId),
      skillProofs: (db.skillProofs || []).filter(s => s.userId === userId),
      skillExchangeListings: (db.skillExchangeListings || []).filter(l => l.userId === userId),
      skillExchangeMatches: (db.skillExchangeMatches || []).filter(m => m.initiatorId === userId || m.recipientId === userId),
      relayChallenges: (db.relayChallenges || []).filter(c => c.creatorId === userId),
      feedbackRequests: (db.feedbackRequests || []).filter(f => f.ownerId === userId),
      ideaEntries: (db.ideaEntries || []).filter(i => i.authorId === userId),
      focusSprints: (db.focusSprints || []).filter(s => s.participantIds.includes(userId)),
      personalUsageLedger: (db.personalUsageLedger || []).filter(e => e.userId === userId),
      creditTransactions: (db.creditTransactions || []).filter(t => t.userId === userId),
      personalBoosts: (db.personalBoosts || []).filter(b => b.userId === userId),
      personalStorageFiles: (db.personalStorageFiles || []).filter(f => f.userId === userId),
      disputes: db.disputes.filter(d => d.filedById === userId),
      notifications: db.notifications.filter(n => n.userId === userId)
    };
  },

  // Users & Passports
  getUsers: () => getDatabase().users,
  getUserById: (id: string) => getDatabase().users.find(u => u.id === id),
  updatePassport: (userId: string, passport: Partial<User['passport']>) => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId);
    if (!user) return null;
    const prevSkills = user.passport?.skills || [];
    const nextPatch: Partial<User['passport']> = { ...passport };
    if (Array.isArray(passport.skills)) {
      nextPatch.skills = passport.skills
        .filter((s) => s && typeof s.name === 'string' && s.name.trim())
        .slice(0, 40)
        .map((s) => {
          const cleanName = s.name.trim().slice(0, 60);
          const existing = prevSkills.find((p) => p.name.trim().toLowerCase() === cleanName.toLowerCase());
          // Strict honesty rule: client edits can NEVER self-verify or spoof evidence_verified
          const preservedVerified = Boolean(existing?.verified);
          const preservedSource: 'self' | 'endorsed' | 'evidence_verified' = existing?.verified
            ? (existing.verificationSource || (existing.verifiedByCommunityId ? 'evidence_verified' : 'endorsed'))
            : 'self';
          return {
            id: existing?.id || s.id || `sk_${crypto.randomBytes(3).toString('hex')}`,
            name: cleanName,
            level: s.level ? String(s.level).slice(0, 30) : existing?.level,
            verified: preservedVerified,
            verificationSource: preservedSource,
            endorsementsCount: existing?.endorsementsCount ?? 0,
            verifiedByCommunityId: existing?.verifiedByCommunityId
          };
        });
    }
    if (Array.isArray(passport.canHelpWith)) {
      nextPatch.canHelpWith = Array.from(
        new Set(passport.canHelpWith.map((x) => String(x || '').trim().slice(0, 80)).filter(Boolean))
      ).slice(0, 20);
    }
    if (Array.isArray(passport.needsHelpWith)) {
      nextPatch.needsHelpWith = Array.from(
        new Set(passport.needsHelpWith.map((x) => String(x || '').trim().slice(0, 80)).filter(Boolean))
      ).slice(0, 20);
    }
    user.passport = { ...user.passport, ...nextPatch };
    saveDatabase(db);
    return user;
  },
  updatePrivacy: (userId: string, privacy: Partial<User['privacy']>) => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId);
    if (!user) return null;
    user.privacy = { ...user.privacy, ...privacy };
    saveDatabase(db);
    return user;
  },
  updateNotificationPreferences: (userId: string, prefs: Partial<NotificationPreferences>): NotificationPreferences | null => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId);
    if (!user) return null;
    const defaults: NotificationPreferences = {
      replies: true,
      offerAccepted: true,
      contributionVerified: true,
      taskAssigned: true,
      eventChanges: true,
      skillMatches: true,
      digestFrequency: 'instant'
    };
    const allowedDigest = ['instant', 'daily', 'weekly', 'off'];
    const hhmm = /^([01]\d|2[0-3]):[0-5]\d$/;
    const merged: NotificationPreferences = {
      replies: typeof prefs.replies === 'boolean' ? prefs.replies : (user.notificationPreferences?.replies ?? defaults.replies),
      offerAccepted: typeof prefs.offerAccepted === 'boolean' ? prefs.offerAccepted : (user.notificationPreferences?.offerAccepted ?? defaults.offerAccepted),
      contributionVerified: typeof prefs.contributionVerified === 'boolean' ? prefs.contributionVerified : (user.notificationPreferences?.contributionVerified ?? defaults.contributionVerified),
      taskAssigned: typeof prefs.taskAssigned === 'boolean' ? prefs.taskAssigned : (user.notificationPreferences?.taskAssigned ?? defaults.taskAssigned),
      eventChanges: typeof prefs.eventChanges === 'boolean' ? prefs.eventChanges : (user.notificationPreferences?.eventChanges ?? defaults.eventChanges),
      skillMatches: typeof prefs.skillMatches === 'boolean' ? prefs.skillMatches : (user.notificationPreferences?.skillMatches ?? defaults.skillMatches),
      digestFrequency: prefs.digestFrequency && allowedDigest.includes(prefs.digestFrequency)
        ? prefs.digestFrequency
        : (user.notificationPreferences?.digestFrequency ?? defaults.digestFrequency),
      quietHoursStart: prefs.quietHoursStart === ''
        ? undefined
        : (typeof prefs.quietHoursStart === 'string' && hhmm.test(prefs.quietHoursStart)
            ? prefs.quietHoursStart
            : user.notificationPreferences?.quietHoursStart),
      quietHoursEnd: prefs.quietHoursEnd === ''
        ? undefined
        : (typeof prefs.quietHoursEnd === 'string' && hhmm.test(prefs.quietHoursEnd)
            ? prefs.quietHoursEnd
            : user.notificationPreferences?.quietHoursEnd),
      groupSimilarEvents: typeof prefs.groupSimilarEvents === 'boolean'
        ? prefs.groupSimilarEvents
        : (user.notificationPreferences?.groupSimilarEvents ?? true),
      remindersEnabled: typeof prefs.remindersEnabled === 'boolean'
        ? prefs.remindersEnabled
        : (user.notificationPreferences?.remindersEnabled ?? true)
    };
    user.notificationPreferences = merged;
    saveDatabase(db);
    return merged;
  },
  linkPlatformIdentity: (
    userId: string,
    platform: 'discord' | 'telegram',
    id: string,
    username: string,
    options?: { email?: string; verifiedEmail?: boolean }
  ) => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId);
    if (!user) return null;
    if (!user.identities) user.identities = {};
    if (!db.externalAuthAccounts) db.externalAuthAccounts = [];

    const rawId = String(id).trim();
    const cleanId = normalizeExternalUserId(platform, rawId);
    const conflictExt = db.externalAuthAccounts.find(
      a => a.provider === platform && a.providerUserId === cleanId && a.userId !== userId
    );
    const conflictUser =
      (conflictExt ? db.users.find(u => u.id === conflictExt.userId) : undefined) ||
      db.users.find(
        u =>
          u.id !== userId &&
          (platform === 'discord'
            ? normalizeExternalUserId('discord', u.identities?.discordId) === cleanId
            : normalizeExternalUserId('telegram', u.identities?.telegramId) === cleanId)
      );

    if (conflictUser) {
      const hasActivity =
        db.communities.some(c => c.ownerId === conflictUser.id) ||
        db.memberships.some(m => m.userId === conflictUser.id && isMembershipActive(m)) ||
        db.contributions.some(c => c.memberId === conflictUser.id) ||
        db.offers.some(o => o.memberId === conflictUser.id) ||
        db.requests.some(r => r.creatorId === conflictUser.id) ||
        db.tasks.some(t => t.assigneeId === conflictUser.id);
      if (hasActivity) {
        return {
          error: `This ${platform} account is already linked to another active member profile (${conflictUser.name}). Unlink it there first.`
        };
      }
      if (!conflictUser.identities) conflictUser.identities = {};
      if (platform === 'discord') {
        delete conflictUser.identities.discordId;
        delete conflictUser.identities.discordUsername;
      } else {
        delete conflictUser.identities.telegramId;
        delete conflictUser.identities.telegramUsername;
      }
      db.externalAuthAccounts = db.externalAuthAccounts.filter(
        a => !(a.provider === platform && a.providerUserId === cleanId && a.userId === conflictUser.id)
      );
    }

    const nowIso = new Date().toISOString();
    if (platform === 'discord') {
      user.identities.discordId = cleanId;
      user.identities.discordUsername = username;
    } else {
      user.identities.telegramId = cleanId;
      user.identities.telegramUsername = username;
    }
    user.identities.linkedAt = nowIso;

    const existingAccount = db.externalAuthAccounts.find(
      a => a.provider === platform && a.providerUserId === cleanId
    );
    if (existingAccount) {
      existingAccount.userId = userId;
      existingAccount.providerUsername = username;
      if (options?.email) existingAccount.providerEmail = options.email;
      if (options?.verifiedEmail !== undefined) existingAccount.verifiedEmail = options.verifiedEmail;
      existingAccount.lastAuthenticatedAt = nowIso;
    } else {
      db.externalAuthAccounts.push({
        id: `ext_${platform}_${cleanId}`,
        userId,
        provider: platform,
        providerUserId: cleanId,
        providerUsername: username,
        providerEmail: options?.email,
        verifiedEmail: options?.verifiedEmail,
        linkedAt: nowIso,
        lastAuthenticatedAt: nowIso
      });
    }

    // Merge any unlinked external MAM ledger rows (e.g. tg:<id> / discord:<id>) for the current month
    // into canonical user:<userId> so linked Telegram + Discord under 1 account never double-count.
    if (Array.isArray(db.monthlyActiveMembersLedger) && db.monthlyActiveMembersLedger.length > 0) {
      const ledger = db.monthlyActiveMembersLedger;
      const extKey = `${platform === 'telegram' ? 'tg' : 'discord'}:${cleanId}`;
      const canonicalKey = `user:${userId}`;
      const nowD = new Date();
      const currentMonthKey = `${nowD.getUTCFullYear()}-${String(nowD.getUTCMonth() + 1).padStart(2, '0')}`;
      const affectedWorkspaces = new Set(
        ledger
          .filter((e) => e.monthKey === currentMonthKey && e.identityKey === extKey)
          .map((e) => e.workspaceId)
      );
      const removeIds = new Set<string>();
      for (const wsId of affectedWorkspaces) {
        const extEntry = ledger.find(
          (e) => e.workspaceId === wsId && e.monthKey === currentMonthKey && e.identityKey === extKey
        );
        if (!extEntry) continue;
        const userEntry = ledger.find(
          (e) =>
            e.workspaceId === wsId &&
            e.monthKey === currentMonthKey &&
            (e.identityKey === canonicalKey || e.userId === userId)
        );
        if (userEntry) {
          userEntry.identityKey = canonicalKey;
          userEntry.userId = userId;
          if (extEntry.firstSeenAt < userEntry.firstSeenAt) userEntry.firstSeenAt = extEntry.firstSeenAt;
          if (extEntry.lastSeenAt > userEntry.lastSeenAt) userEntry.lastSeenAt = extEntry.lastSeenAt;
          removeIds.add(extEntry.id);
        } else {
          extEntry.identityKey = canonicalKey;
          extEntry.userId = userId;
          extEntry.lastSeenAt = nowIso;
        }
      }
      if (removeIds.size > 0) {
        db.monthlyActiveMembersLedger = ledger.filter((e) => !removeIds.has(e.id));
      }
    }

    saveDatabase(db);
    return user;
  },
  unlinkPlatformIdentity: (userId: string, platform: 'discord' | 'telegram') => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId);
    if (!user) return null;
    if (!user.identities) user.identities = {};
    if (platform === 'discord') {
      delete user.identities.discordId;
      delete user.identities.discordUsername;
    } else {
      delete user.identities.telegramId;
      delete user.identities.telegramUsername;
    }
    if (db.externalAuthAccounts) {
      db.externalAuthAccounts = db.externalAuthAccounts.filter(
        a => !(a.userId === userId && a.provider === platform)
      );
    }
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: 'all',
      actorId: user.id,
      action: `${platform}_identity_unlinked`,
      details: `Unlinked personal ${platform} account from user profile`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return user;
  },

  // NeedSignal Requests
  getRequests: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.requests;
    return db.requests.filter(r => r.communityId === communityId || (r.visibility === 'cross_community' && r.allowedCommunityIds?.includes(communityId)));
  },
  createRequest: (req: Omit<NeedSignalRequest, 'id' | 'createdAt' | 'updatedAt'>) => {
    const db = getDatabase();
    const newReq: NeedSignalRequest = {
      ...req,
      status: req.status || 'open',
      priority: req.priority || 'medium',
      id: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.requests.unshift(newReq);
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: req.communityId,
      actorId: req.creatorId,
      action: 'request_created',
      details: `Created NeedSignal request: "${newReq.title}"`,
      timestamp: new Date().toISOString()
    });
    triggerEventAutomationsAndWebhooks(
      req.communityId,
      'new_request',
      'request.created',
      `NeedSignal request "${newReq.title}" created`,
      { requestId: newReq.id, title: newReq.title, creatorId: req.creatorId }
    );
    saveDatabase(db);
    return newReq;
  },
  updateRequestStatus: (requestId: string, status: NeedSignalRequest['status'], notes?: string) => {
    const db = getDatabase();
    const req = db.requests.find(r => r.id === requestId);
    if (!req) return null;
    req.status = status;
    req.updatedAt = new Date().toISOString();
    if (notes) req.statusNotes = notes;
    saveDatabase(db);
    return req;
  },

  // Offers
  getOffers: (requestId?: string, communityId?: string) => {
    const db = getDatabase();
    return db.offers.filter(o => {
      if (requestId && o.requestId !== requestId) return false;
      if (communityId && communityId !== 'all' && o.communityId !== communityId) return false;
      return true;
    });
  },
  createOffer: (off: Omit<Offer, 'id' | 'createdAt' | 'status'>) => {
    const db = getDatabase();
    const newOffer: Offer = {
      ...off,
      id: `off_${Date.now()}`,
      status: 'pending',
      createdAt: new Date().toISOString()
    };
    db.offers.unshift(newOffer);
    
    // Update request state if it was open
    const req = db.requests.find(r => r.id === off.requestId);
    if (req && req.status === 'open') {
      req.status = 'receiving_offers';
      req.updatedAt = new Date().toISOString();
    }
    saveDatabase(db);
    return newOffer;
  },
  acceptOffer: (offerId: string) => {
    const db = getDatabase();
    const offer = db.offers.find(o => o.id === offerId);
    if (!offer) return null;
    if (offer.status !== 'pending') {
      return { error: `Offer is already ${offer.status} and cannot be accepted again.` };
    }

    // Assign on request
    const req = db.requests.find(r => r.id === offer.requestId);
    if (req && (req.status === 'in_progress' || req.status === 'completed' || req.status === 'closed')) {
      return { error: `Request is already ${req.status} and has an assigned deliverable.` };
    }

    offer.status = 'accepted';
    db.offers.forEach(o => {
      if (o.requestId === offer.requestId && o.id !== offer.id && o.status === 'pending') {
        o.status = 'declined';
      }
    });

    if (req) {
      req.status = 'in_progress';
      req.assignedOfferId = offer.id;
      req.assignedMemberId = offer.memberId;
      req.updatedAt = new Date().toISOString();
    }

    // Auto create QuestLoop task for this deliverable
    const newTask: PlanTask = {
      id: `tsk_${Date.now()}`,
      communityId: offer.communityId,
      requestId: req?.id,
      title: req ? `Deliver: ${req.title}` : 'Accepted Assistance Deliverable',
      description: offer.proposedHelp,
      expectedOutput: 'Completed work with attached verifiable evidence.',
      outputExpected: 'Completed work with attached verifiable evidence.',
      acceptanceCriteria: 'Meets agreed parameters and peer review signoff.',
      assigneeId: offer.memberId,
      deadline: req?.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
      status: 'in_progress',
      checklist: [
        { id: `chk_1_${Date.now()}`, item: 'Execute initial milestone', completed: false },
        { id: `chk_2_${Date.now()}`, item: 'Submit evidence URL for peer review', completed: false }
      ],
      evidenceIds: [],
      rewardRecognition: 'Verified Peer Outcome Certificate',
      createdAt: new Date().toISOString()
    };
    db.tasks.unshift(newTask);

    // Create explicit Commitment in PromiseGraph
    const newCommitment: Commitment = {
      id: `com_${Date.now()}`,
      communityId: offer.communityId,
      agreedWhat: `Deliver outcome for "${req?.title || 'Help Request'}"`,
      committedById: offer.memberId,
      expectingDeliveryId: req?.creatorId || 'usr_sarah',
      relatedRequestId: req?.id,
      deadline: newTask.deadline,
      status: 'active',
      history: [
        { timestamp: new Date().toISOString(), note: 'Offer accepted; commitment formalized.', authorId: offer.memberId }
      ],
      createdAt: new Date().toISOString()
    };
    db.commitments.unshift(newCommitment);

    // Notify helper whose offer was accepted (and record audit log)
    db.notifications.unshift({
      id: `notif_${Date.now()}`,
      userId: offer.memberId,
      communityId: offer.communityId,
      title: 'Offer Accepted & Task Assigned',
      message: `Your offer for "${req?.title || 'Help Request'}" was accepted! Task ${newTask.id} is now in your active tasks.`,
      linkUrl: '/?tab=tasks',
      type: 'task',
      read: false,
      channelAttempts: { inApp: true, discord: true, telegram: true },
      createdAt: new Date().toISOString()
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: offer.communityId,
      actorId: req?.creatorId || offer.memberId,
      action: 'offer_accepted',
      details: `Accepted offer ${offer.id} from ${offer.memberId}; created task ${newTask.id}`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return { offer, task: newTask, commitment: newCommitment };
  },

  // Expert Profiles & Bookings
  getExpertProfiles: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.expertProfiles;
    return db.expertProfiles.filter(e => e.communityId === communityId);
  },
  bookAppointment: (apt: Omit<Appointment, 'id' | 'createdAt' | 'status'>) => {
    const db = getDatabase();
    const newApt: Appointment = {
      ...apt,
      id: `app_${Date.now()}`,
      status: 'confirmed',
      createdAt: new Date().toISOString()
    };
    db.appointments.unshift(newApt);
    const expert = db.expertProfiles.find(e => e.id === apt.expertProfileId);
    if (expert && expert.memberId && expert.memberId !== apt.memberId) {
      db.notifications.unshift({
        id: `ntf_apt_${Date.now()}`,
        userId: expert.memberId,
        communityId: apt.communityId,
        title: 'New Office Hours Booking',
        message: `A member booked "${apt.topic}" for slot ${apt.requestedSlot}.`,
        linkUrl: '/?tab=experts',
        type: 'event',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: new Date().toISOString()
      });
    }
    saveDatabase(db);
    return newApt;
  },
  upsertExpertProfile: (input: {
    communityId: string;
    memberId: string;
    declaredSkills: string[];
    verifiedSpecialties?: string[];
    experienceBio: string;
    availableHoursPerWeek: number;
    assistanceCategories?: string[];
    availableSlots?: string[];
  }) => {
    const db = getDatabase();
    let existing = db.expertProfiles.find(
      e => e.communityId === input.communityId && e.memberId === input.memberId
    );
    const cleanSkills = (input.declaredSkills || []).map(s => String(s).trim()).filter(Boolean).slice(0, 12);
    const cleanSlots = (input.availableSlots || []).map(s => String(s).trim()).filter(Boolean).slice(0, 10);
    const cleanCats = (input.assistanceCategories || []).map(s => String(s).trim()).filter(Boolean).slice(0, 8);
    if (existing) {
      existing.declaredSkills = cleanSkills.length > 0 ? cleanSkills : existing.declaredSkills;
      if (input.verifiedSpecialties) {
        existing.verifiedSpecialties = input.verifiedSpecialties.map(s => String(s).trim()).filter(Boolean);
      }
      existing.experienceBio = String(input.experienceBio || existing.experienceBio).trim();
      existing.availableHoursPerWeek = Math.max(1, Math.min(80, Number(input.availableHoursPerWeek || existing.availableHoursPerWeek || 4)));
      existing.assistanceCategories = cleanCats.length > 0 ? cleanCats : existing.assistanceCategories;
      existing.availableSlots = cleanSlots.length > 0 ? cleanSlots : existing.availableSlots;
    } else {
      existing = {
        id: `exp_${Date.now()}`,
        communityId: input.communityId,
        memberId: input.memberId,
        declaredSkills: cleanSkills.length > 0 ? cleanSkills : ['Architecture & Delivery'],
        verifiedSpecialties: input.verifiedSpecialties || [],
        experienceBio: String(input.experienceBio || '').trim() || 'Verified community contributor available for office hours.',
        availableHoursPerWeek: Math.max(1, Math.min(80, Number(input.availableHoursPerWeek || 4))),
        assistanceCategories: cleanCats.length > 0 ? cleanCats : ['Technical', 'Architecture'],
        availableSlots: cleanSlots.length > 0 ? cleanSlots : ['Wed 15:00 UTC', 'Fri 17:00 UTC'],
        totalConsultations: 0
      };
      db.expertProfiles.unshift(existing);
    }
    db.auditLogs.unshift({
      id: `aud_exp_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.memberId,
      action: 'expert_profile_upserted',
      details: `Updated Office Hours expert profile (${existing.id})`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return existing;
  },
  updateAppointmentStatus: (
    appointmentId: string,
    actorId: string,
    status: Appointment['status']
  ) => {
    const db = getDatabase();
    const apt = db.appointments.find(a => a.id === appointmentId);
    if (!apt) return null;
    const prevStatus = apt.status;
    apt.status = status;
    const expert = db.expertProfiles.find(e => e.id === apt.expertProfileId);
    if (status === 'completed' && prevStatus !== 'completed' && expert) {
      expert.totalConsultations = (expert.totalConsultations || 0) + 1;
    }
    const targetNotifUser = actorId === apt.memberId ? expert?.memberId : apt.memberId;
    if (targetNotifUser && targetNotifUser !== actorId) {
      db.notifications.unshift({
        id: `ntf_apts_${Date.now()}`,
        userId: targetNotifUser,
        communityId: apt.communityId,
        title: `Office Hours Session ${status.toUpperCase()}`,
        message: `Session "${apt.topic}" (${apt.requestedSlot}) status updated to ${status}.`,
        linkUrl: '/?tab=experts',
        type: 'event',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: new Date().toISOString()
      });
    }
    db.auditLogs.unshift({
      id: `aud_apt_${Date.now()}`,
      communityId: apt.communityId,
      actorId,
      action: 'appointment_status_updated',
      details: `Appointment ${apt.id} updated from ${prevStatus} to ${status}`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return apt;
  },

  // Poll2Plan
  getPolls: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.polls;
    return db.polls.filter(p => p.communityId === communityId);
  },
  createPoll: (poll: {
    communityId: string;
    creatorId: string;
    question: string;
    questionAr?: string;
    alternatives: Array<{ id?: string; text: string; votes?: string[] }>;
  }) => {
    const db = getDatabase();
    const now = Date.now();
    const newPoll: Poll = {
      id: `pol_${now}`,
      communityId: poll.communityId,
      creatorId: poll.creatorId,
      question: poll.question,
      ...(poll.questionAr ? { questionAr: poll.questionAr } : {}),
      alternatives: (poll.alternatives || []).map((a, idx) => ({
        id: a.id || `alt_${now}_${idx}`,
        text: String(a.text || `Option ${idx + 1}`).trim(),
        votes: Array.isArray(a.votes) ? a.votes : []
      })),
      status: 'open',
      createdAt: new Date().toISOString()
    };
    db.polls.unshift(newPoll);
    saveDatabase(db);
    return newPoll;
  },
  castVote: (pollId: string, alternativeId: string, userId: string) => {
    const db = getDatabase();
    const poll = db.polls.find(p => p.id === pollId);
    if (!poll || poll.status === 'closed') return null;

    const target = poll.alternatives.find(a => a.id === alternativeId);
    if (!target) return null;

    // Remove prior votes from this user on this poll only after confirming target alternative exists
    poll.alternatives.forEach(alt => {
      alt.votes = (alt.votes || []).filter(v => v !== userId);
    });
    target.votes = Array.isArray(target.votes) ? target.votes : [];
    target.votes.push(userId);
    saveDatabase(db);
    return poll;
  },
  closePoll: (pollId: string, actorId: string) => {
    const db = getDatabase();
    const poll = db.polls.find(p => p.id === pollId);
    if (!poll) return null;
    if (poll.status === 'closed') return poll;

    let maxVotes = -1;
    let winningAlt = poll.alternatives[0]?.id;
    poll.alternatives.forEach(alt => {
      if (alt.votes.length > maxVotes) {
        maxVotes = alt.votes.length;
        winningAlt = alt.id;
      }
    });

    poll.status = 'closed';
    if (winningAlt) {
      poll.winningAlternativeId = winningAlt;
    }
    db.auditLogs.unshift({
      id: `aud_poll_close_${Date.now()}`,
      communityId: poll.communityId,
      actorId,
      action: 'poll_closed',
      details: `Closed poll "${poll.question}" (${poll.id}); winning option: ${winningAlt || 'none'}`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return poll;
  },
  convertPollToPlan: (pollId: string, leadOwnerId: string, planTitle: string, agreedOutcome: string) => {
    const db = getDatabase();
    const poll = db.polls.find(p => p.id === pollId);
    if (!poll) return null;

    // Determine winner
    let maxVotes = -1;
    let winningAlt = poll.alternatives[0]?.id;
    poll.alternatives.forEach(alt => {
      if (alt.votes.length > maxVotes) {
        maxVotes = alt.votes.length;
        winningAlt = alt.id;
      }
    });

    poll.status = 'closed';
    poll.winningAlternativeId = winningAlt;

    const newPlan: ExecutionPlan = {
      id: `pln_${Date.now()}`,
      communityId: poll.communityId,
      sourcePollId: poll.id,
      title: planTitle,
      agreedOutcome: agreedOutcome,
      leadOwnerId,
      deadline: new Date(Date.now() + 14 * 86400000).toISOString(),
      status: 'in_progress',
      tasks: [],
      createdAt: new Date().toISOString()
    };
    db.plans.unshift(newPlan);
    poll.executionPlanId = newPlan.id;

    // Create 2 initial tasks for the plan
    const task1: PlanTask = {
      id: `tsk_p1_${Date.now()}`,
      planId: newPlan.id,
      communityId: poll.communityId,
      title: `Draft Execution Specs for "${planTitle}"`,
      description: 'Detail concrete technical or operational milestones derived from the winning community preference.',
      expectedOutput: 'Structured checklist of deliverables with assignees.',
      outputExpected: 'Structured checklist of deliverables with assignees.',
      acceptanceCriteria: 'Validated with lead owner and published to hub.',
      assigneeId: leadOwnerId,
      deadline: new Date(Date.now() + 4 * 86400000).toISOString(),
      status: 'todo',
      checklist: [
        { id: `c_1_${Date.now()}`, item: 'Draft milestone breakdown', completed: false },
        { id: `c_2_${Date.now()}`, item: 'Assign responsible contributors', completed: false }
      ],
      evidenceIds: [],
      createdAt: new Date().toISOString()
    };
    newPlan.tasks = [task1];
    db.tasks.unshift(task1);

    saveDatabase(db);
    return { poll, plan: newPlan, tasks: [task1] };
  },

  // QuestLoop & Tasks
  getTasks: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.tasks;
    return db.tasks.filter(t => t.communityId === communityId);
  },
  updateTaskChecklist: (taskId: string, checklistId: string, completed: boolean) => {
    const db = getDatabase();
    const task = db.tasks.find(t => t.id === taskId);
    if (!task) return null;
    const item = task.checklist.find(c => c.id === checklistId);
    if (item) {
      item.completed = completed;
    }
    // Check if all done
    const allDone = task.checklist.every(c => c.completed);
    if (allDone && task.status === 'in_progress') {
      task.status = 'under_review';
    }
    saveDatabase(db);
    return task;
  },
  completeTaskWithEvidence: (taskId: string, evidenceUrl: string, description: string, memberId: string) => {
    const db = getDatabase();
    const task = db.tasks.find(t => t.id === taskId);
    if (!task || task.status === 'completed' || task.status === 'under_review') return null;

    const urlCheck = validateEvidenceUrl(evidenceUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return { error: urlCheck.error || 'Invalid evidence URL' };
    }

    const existingActiveContrib = db.contributions.find(
      c => c.relatedTaskId === taskId && (c.reviewStatus === 'pending' || c.reviewStatus === 'verified')
    );
    if (existingActiveContrib) {
      return { error: 'An active or verified contribution already exists for this task.' };
    }

    task.status = 'under_review';
    task.deliverableUrl = urlCheck.normalized;

    // Create contribution in Contribution Ledger
    const newContribution: Contribution = {
      id: `cnt_${Date.now()}`,
      communityId: task.communityId,
      memberId: memberId,
      categoryId: 'cat_tech',
      title: `Completed Task: ${task.title}`,
      description: description || task.description,
      relatedTaskId: task.id,
      evidence: [
        {
          id: `evi_${Date.now()}`,
          type: 'link',
          url: urlCheck.normalized,
          description: 'Task completion deliverable link',
          submittedAt: new Date().toISOString()
        }
      ],
      submissionDate: new Date().toISOString(),
      reviewStatus: 'pending',
      firstPartyConfirmed: true,
      secondPartyConfirmed: false,
      sharingValidity: true
    };
    db.contributions.unshift(newContribution);
    task.evidenceIds.push(newContribution.id);

    // Record deliverable submission on matching commitment (remains active until peer review verifies)
    const commitment =
      db.commitments.find(
        c =>
          c.committedById === memberId &&
          c.status === 'active' &&
          ((task.requestId && c.relatedRequestId === task.requestId) ||
            task.title.toLowerCase().includes(c.agreedWhat.toLowerCase()) ||
            c.agreedWhat.toLowerCase().includes(task.title.replace(/^Deliver:\s*/i, '').toLowerCase()))
      ) ||
      db.commitments.find(c => c.committedById === memberId && c.communityId === task.communityId && c.status === 'active');
    if (commitment) {
      commitment.history.push({
        timestamp: new Date().toISOString(),
        note: `Deliverable submitted for review (${newContribution.id})`,
        authorId: memberId
      });
    }

    // Notify community owner when a member completes a deliverable
    const comm = db.communities.find(c => c.id === task.communityId);
    if (comm?.ownerId && comm.ownerId !== memberId) {
      db.notifications.unshift({
        id: `notif_${Date.now()}`,
        userId: comm.ownerId,
        communityId: task.communityId,
        title: 'Task Deliverable Ready for Review',
        message: `Task "${task.title}" was marked completed with evidence (${newContribution.id}).`,
        linkUrl: '/?tab=trust',
        type: 'review',
        read: false,
        channelAttempts: { inApp: true, discord: true, telegram: true },
        createdAt: new Date().toISOString()
      });
    }

    triggerEventAutomationsAndWebhooks(
      task.communityId,
      'evidence_submitted',
      'contribution.submitted',
      `Deliverable submitted for "${task.title}"`,
      { taskId: task.id, contributionId: newContribution.id, memberId }
    );

    saveDatabase(db);
    return { task, contribution: newContribution };
  },

  // MoveSure Handoffs
  createHandoff: (handoff: Omit<TaskHandoff, 'id' | 'transferredAt' | 'accepted'>) => {
    const db = getDatabase();
    const newHandoff: TaskHandoff = {
      ...handoff,
      id: `hnd_${Date.now()}`,
      accepted: false,
      transferredAt: new Date().toISOString()
    };
    db.handoffs.unshift(newHandoff);
    saveDatabase(db);
    return newHandoff;
  },
  acceptHandoff: (handoffId: string) => {
    const db = getDatabase();
    const handoff = db.handoffs.find(h => h.id === handoffId);
    if (!handoff) return null;
    handoff.accepted = true;

    // Update task assignee
    const task = db.tasks.find(t => t.id === handoff.taskId);
    if (task) {
      task.assigneeId = handoff.nextOwnerId;
    }
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: handoff.communityId,
      actorId: handoff.nextOwnerId,
      action: 'task_handoff_accepted',
      details: `Accepted task ${handoff.taskId} handoff from ${handoff.previousOwnerId}`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return handoff;
  },

  // IntentReady
  declareIntent: (intent: Omit<Intent, 'id' | 'createdAt' | 'status'>) => {
    const db = getDatabase();
    const newIntent: Intent = {
      ...intent,
      id: `int_${Date.now()}`,
      status: 'declared',
      createdAt: new Date().toISOString()
    };
    db.intents.unshift(newIntent);
    saveDatabase(db);
    return newIntent;
  },

  // Contribution Ledger & TrustGraph
  getContributions: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.contributions;
    return db.contributions.filter(c => c.communityId === communityId);
  },
  submitContribution: (cnt: Omit<Contribution, 'id' | 'submissionDate' | 'reviewStatus' | 'firstPartyConfirmed' | 'secondPartyConfirmed' | 'sharingValidity'>) => {
    const db = getDatabase();
    const sanitizedEvidence = (cnt.evidence || []).map((ev) => {
      const check = validateEvidenceUrl(ev.url);
      if (!check.valid || !check.normalized) {
        throw new Error(check.error || 'Invalid evidence URL');
      }
      return { ...ev, url: check.normalized };
    });
    if (sanitizedEvidence.length === 0) {
      throw new Error('At least one valid evidence URL is required.');
    }

    if (cnt.relatedTaskId) {
      const dup = db.contributions.find(
        c => c.relatedTaskId === cnt.relatedTaskId && (c.reviewStatus === 'pending' || c.reviewStatus === 'verified')
      );
      if (dup) {
        throw new Error('A pending or verified contribution already exists for this task.');
      }
    }

    const now = new Date().toISOString();
    const newContribution: Contribution = {
      ...cnt,
      evidence: sanitizedEvidence,
      id: `cnt_${Date.now()}`,
      submissionDate: now,
      reviewStatus: 'pending',
      revisionHistory: [
        {
          timestamp: now,
          actorId: cnt.memberId,
          status: 'pending',
          note: 'Initial contribution submitted with evidence.',
          evidenceUrls: sanitizedEvidence.map(e => e.url)
        }
      ],
      firstPartyConfirmed: true,
      secondPartyConfirmed: false,
      sharingValidity: true
    };
    db.contributions.unshift(newContribution);
    triggerEventAutomationsAndWebhooks(
      cnt.communityId,
      'evidence_submitted',
      'contribution.submitted',
      `Evidence submitted for "${newContribution.title}"`,
      { contributionId: newContribution.id, memberId: cnt.memberId, title: newContribution.title }
    );
    saveDatabase(db);
    return newContribution;
  },
  resubmitContribution: (
    contributionId: string,
    memberId: string,
    evidenceUrl: string,
    description?: string
  ): { success: boolean; contribution?: Contribution; error?: string } => {
    const db = getDatabase();
    const contribution = db.contributions.find(c => c.id === contributionId);
    if (!contribution) {
      return { success: false, error: 'Contribution not found' };
    }
    if (contribution.memberId !== memberId) {
      return { success: false, error: 'Unauthorized: only the contributor can resubmit this contribution' };
    }
    if (contribution.reviewStatus === 'verified') {
      return { success: false, error: 'Verified contributions are locked and cannot be altered silently.' };
    }
    if (contribution.reviewStatus !== 'revision_requested' && contribution.reviewStatus !== 'rejected') {
      return { success: false, error: `Contribution in status "${contribution.reviewStatus}" cannot be resubmitted.` };
    }

    const urlCheck = validateEvidenceUrl(evidenceUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return { success: false, error: urlCheck.error || 'Invalid evidence URL' };
    }

    const now = new Date().toISOString();
    contribution.evidence.push({
      id: `evi_${Date.now()}`,
      type: 'link',
      url: urlCheck.normalized,
      description: description?.trim() || 'Updated deliverable evidence after review feedback',
      submittedAt: now
    });
    if (description && description.trim()) {
      contribution.description = description.trim();
    }
    contribution.reviewStatus = 'pending';
    contribution.secondPartyConfirmed = false;
    if (!contribution.revisionHistory) contribution.revisionHistory = [];
    contribution.revisionHistory.push({
      timestamp: now,
      actorId: memberId,
      status: 'pending',
      note: description?.trim() || 'Resubmitted updated evidence for review.',
      evidenceUrls: [urlCheck.normalized]
    });

    if (contribution.relatedTaskId) {
      const task = db.tasks.find(t => t.id === contribution.relatedTaskId);
      if (task) {
        task.status = 'under_review';
        task.deliverableUrl = urlCheck.normalized;
      }
    }

    const comm = db.communities.find(c => c.id === contribution.communityId);
    if (comm?.ownerId && comm.ownerId !== memberId) {
      db.notifications.unshift({
        id: `ntf_resub_${Date.now()}`,
        userId: comm.ownerId,
        communityId: contribution.communityId,
        title: `Revision Resubmitted: ${contribution.title}`,
        message: `${memberId} uploaded updated evidence for review.`,
        linkUrl: '/?tab=trust',
        type: 'review',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: now
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: contribution.communityId,
      actorId: memberId,
      action: 'contribution_resubmitted',
      details: `Member ${memberId} resubmitted contribution "${contribution.title}"`,
      timestamp: now
    });

    saveDatabase(db);
    return { success: true, contribution };
  },
  reviewContribution: (
    contributionId: string,
    reviewerId: string,
    decision: 'verified' | 'rejected' | 'revision_requested' | 'disputed',
    reason: string
  ) => {
    const db = getDatabase();
    const contribution = db.contributions.find(c => c.id === contributionId);
    if (!contribution) return null;

    if (!String(reason || '').trim()) {
      return { error: 'A clear reviewer reason or feedback note is required.' };
    }
    if (contribution.reviewStatus === 'verified' && decision !== 'disputed') {
      return { error: 'Verified contribution evidence is locked; open a Community Shield dispute instead.' };
    }

    const now = new Date().toISOString();
    contribution.reviewStatus = decision;
    contribution.reviewerId = reviewerId;
    contribution.decisionReason = reason.trim();
    if (!contribution.revisionHistory) contribution.revisionHistory = [];
    contribution.revisionHistory.push({
      timestamp: now,
      actorId: reviewerId,
      status: decision,
      note: reason.trim()
    });

    if (decision === 'verified') {
      contribution.secondPartyConfirmed = true;
      contribution.lockedAt = now;

      if (contribution.relatedTaskId) {
        const linkedTask = db.tasks.find(t => t.id === contribution.relatedTaskId);
        if (linkedTask) {
          linkedTask.status = 'completed';
          const linkedCommitment =
            db.commitments.find(
              c =>
                c.committedById === contribution.memberId &&
                c.status === 'active' &&
                ((linkedTask.requestId && c.relatedRequestId === linkedTask.requestId) ||
                  linkedTask.title.toLowerCase().includes(c.agreedWhat.toLowerCase()) ||
                  c.agreedWhat.toLowerCase().includes(linkedTask.title.replace(/^Deliver:\s*/i, '').toLowerCase()))
            ) ||
            db.commitments.find(
              c => c.committedById === contribution.memberId && c.communityId === contribution.communityId && c.status === 'active'
            );
          if (linkedCommitment) {
            linkedCommitment.status = 'fulfilled';
            linkedCommitment.history.push({
              timestamp: now,
              note: `Verified by reviewer ${reviewerId} via contribution ${contribution.id}`,
              authorId: reviewerId
            });
          }
          if (linkedTask.requestId) {
            const reqTasks = db.tasks.filter(t => t.requestId === linkedTask.requestId);
            if (reqTasks.length > 0 && reqTasks.every(t => t.status === 'completed')) {
              const req = db.requests.find(r => r.id === linkedTask.requestId);
              if (req && req.status === 'in_progress') {
                req.status = 'completed';
                req.updatedAt = now;
              }
            }
          }
        }
      }

      // Respect member privacy preference for cross-community sharing if set
      const memberUser = db.users.find(u => u.id === contribution.memberId);
      const allowCross = Boolean(memberUser?.privacy?.allowCrossCommunitySharing);

      // Auto-create Portable Outcome Record (avoid duplicates if already minted)
      const alreadyHasOutcome = db.outcomes.some(
        o => o.communityId === contribution.communityId && o.objective === contribution.title && o.participatingMemberIds.includes(contribution.memberId)
      );
      if (!alreadyHasOutcome) {
        const newOutcome: OutcomeRecord = {
          id: `out_${Date.now()}`,
          communityId: contribution.communityId,
          objective: contribution.title,
          participatingMemberIds: [contribution.memberId, reviewerId],
          deliveredResult: contribution.description,
          confirmationStatus: 'verified',
          evidenceUrls: contribution.evidence.map(e => e.url),
          date: now.split('T')[0],
          shareable: true
        };
        db.outcomes.unshift(newOutcome);

        // Add to member's portfolio items
        const newPortfolioItem: OutcomePortfolioItem = {
          id: `port_${Date.now()}`,
          userId: contribution.memberId,
          outcomeRecordId: newOutcome.id,
          title: contribution.title,
          roleDescription: 'Verified Contributor',
          communityName: db.communities.find(c => c.id === contribution.communityId)?.name || 'Community OS',
          featured: true,
          isPublic: allowCross || Boolean(memberUser?.passport?.isPublic)
        };
        db.portfolioItems.unshift(newPortfolioItem);
      }

      // Audit Log
      db.auditLogs.unshift({
        id: `aud_${Date.now()}`,
        communityId: contribution.communityId,
        actorId: reviewerId,
        action: 'contribution_verified',
        details: `Verified contribution "${contribution.title}" for member ${contribution.memberId}`,
        timestamp: now
      });
    } else if (decision === 'revision_requested') {
      contribution.secondPartyConfirmed = false;
      if (contribution.relatedTaskId) {
        const linkedTask = db.tasks.find(t => t.id === contribution.relatedTaskId);
        if (linkedTask) linkedTask.status = 'in_progress';
      }
      db.auditLogs.unshift({
        id: `aud_${Date.now()}`,
        communityId: contribution.communityId,
        actorId: reviewerId,
        action: 'contribution_revision_requested',
        details: `Requested revision on "${contribution.title}": ${reason.trim()}`,
        timestamp: now
      });
    } else if (decision === 'rejected') {
      contribution.secondPartyConfirmed = false;
      if (contribution.relatedTaskId) {
        const linkedTask = db.tasks.find(t => t.id === contribution.relatedTaskId);
        if (linkedTask && linkedTask.status === 'under_review') {
          linkedTask.status = 'in_progress';
        }
      }
      db.auditLogs.unshift({
        id: `aud_${Date.now()}`,
        communityId: contribution.communityId,
        actorId: reviewerId,
        action: 'contribution_rejected',
        details: `Rejected contribution "${contribution.title}": ${reason.trim()}`,
        timestamp: now
      });
    } else if (decision === 'disputed') {
      const hasOpenDispute = db.disputes.some(
        d => d.contributionId === contribution.id && d.status === 'open'
      );
      if (!hasOpenDispute) {
        db.disputes.unshift({
          id: `disp_${Date.now()}`,
          communityId: contribution.communityId,
          contributionId: contribution.id,
          filedById: reviewerId,
          reason: reason || 'Reviewer flagged contribution for Community Shield audit',
          evidenceLinks: contribution.evidence.map(e => e.url),
          status: 'open',
          auditTrail: [
            {
              timestamp: now,
              action: 'Dispute opened during contribution review.',
              actorId: reviewerId
            }
          ],
          createdAt: now
        });
      }
      db.auditLogs.unshift({
        id: `aud_${Date.now()}`,
        communityId: contribution.communityId,
        actorId: reviewerId,
        action: 'contribution_disputed',
        details: `Flagged contribution "${contribution.title}" for dispute audit`,
        timestamp: now
      });
    }

    // Notify contributor of review outcome
    if (!db.notifications) db.notifications = [];
    db.notifications.unshift({
      id: `ntf_rev_${Date.now()}`,
      userId: contribution.memberId,
      communityId: contribution.communityId,
      title:
        decision === 'verified'
          ? `Outcome Verified: ${contribution.title}`
          : decision === 'revision_requested'
          ? `Revision Requested: ${contribution.title}`
          : decision === 'rejected'
          ? `Submission Rejected: ${contribution.title}`
          : `Dispute Opened: ${contribution.title}`,
      message: reason || `Your deliverable was marked as ${decision}.`,
      linkUrl: '/?tab=passport',
      type: 'review',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: now
    });

    saveDatabase(db);
    return contribution;
  },

  // Community Shield Disputes
  getDisputes: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.disputes;
    return db.disputes.filter(d => d.communityId === communityId);
  },
  fileDispute: (disp: Omit<Dispute, 'id' | 'createdAt' | 'status' | 'auditTrail'>) => {
    const db = getDatabase();
    const newDispute: Dispute = {
      ...disp,
      id: `disp_${Date.now()}`,
      status: 'open',
      auditTrail: [
        { timestamp: new Date().toISOString(), action: 'Dispute filed with evidence.', actorId: disp.filedById }
      ],
      createdAt: new Date().toISOString()
    };
    db.disputes.unshift(newDispute);

    // Mark contribution as disputed
    const cnt = db.contributions.find(c => c.id === disp.contributionId);
    if (cnt) {
      cnt.reviewStatus = 'disputed';
    }

    const comm = db.communities.find(c => c.id === disp.communityId);
    if (!db.notifications) db.notifications = [];
    if (comm?.ownerId && comm.ownerId !== disp.filedById) {
      db.notifications.unshift({
        id: `ntf_dsp_new_${Date.now()}`,
        userId: comm.ownerId,
        communityId: disp.communityId,
        title: 'New Community Shield Dispute Filed',
        message: `Dispute opened on contribution ${disp.contributionId}: ${disp.reason}`,
        linkUrl: '/?tab=trust',
        type: 'dispute',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: newDispute.createdAt
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: disp.communityId,
      actorId: disp.filedById,
      action: 'dispute_filed',
      details: `Filed dispute ${newDispute.id} on contribution ${disp.contributionId}`,
      timestamp: newDispute.createdAt
    });

    saveDatabase(db);
    return newDispute;
  },
  resolveDispute: (
    disputeId: string,
    reviewerId: string,
    resolution: string,
    decision: 'resolved' | 'appealed',
    contributionOutcome?: 'verified' | 'rejected' | 'keep_disputed'
  ) => {
    const db = getDatabase();
    const disp = db.disputes.find(d => d.id === disputeId);
    if (!disp) return null;
    const now = new Date().toISOString();
    disp.status = decision;
    disp.resolutionNotes = resolution;
    disp.assignedReviewerId = reviewerId;
    disp.auditTrail.push({
      timestamp: now,
      action: `Dispute ${decision}: ${resolution}`,
      actorId: reviewerId
    });

    // Synchronize linked Contribution & Task status when dispute resolves
    const cnt = db.contributions.find(c => c.id === disp.contributionId);
    if (cnt && decision === 'resolved' && cnt.reviewStatus === 'disputed' && contributionOutcome !== 'keep_disputed') {
      const lowerRes = (resolution || '').toLowerCase();
      const shouldReject = contributionOutcome
        ? contributionOutcome === 'rejected'
        : lowerRes.includes('reject') || lowerRes.includes('upheld rejection') || lowerRes.includes('invalid');
      cnt.reviewStatus = shouldReject ? 'rejected' : 'verified';
      cnt.reviewerId = reviewerId;
      cnt.decisionReason = resolution;
      if (cnt.relatedTaskId) {
        const linkedTask = db.tasks.find(t => t.id === cnt.relatedTaskId);
        if (linkedTask) {
          linkedTask.status = shouldReject ? 'in_progress' : 'completed';
        }
      }
      if (!shouldReject) {
        cnt.secondPartyConfirmed = true;
        cnt.lockedAt = now;
        const memberUser = db.users.find(u => u.id === cnt.memberId);
        const allowCross = Boolean(memberUser?.privacy?.allowCrossCommunitySharing);
        const alreadyHasOutcome = db.outcomes.some(
          o => o.communityId === cnt.communityId && o.objective === cnt.title && o.participatingMemberIds.includes(cnt.memberId)
        );
        if (!alreadyHasOutcome) {
          const newOutcome: OutcomeRecord = {
            id: `out_${Date.now()}`,
            communityId: cnt.communityId,
            objective: cnt.title,
            participatingMemberIds: [cnt.memberId, reviewerId],
            deliveredResult: cnt.description,
            confirmationStatus: 'verified',
            evidenceUrls: cnt.evidence.map(e => e.url),
            date: now.split('T')[0],
            shareable: true
          };
          db.outcomes.unshift(newOutcome);
          db.portfolioItems.unshift({
            id: `port_${Date.now()}`,
            userId: cnt.memberId,
            outcomeRecordId: newOutcome.id,
            title: cnt.title,
            roleDescription: 'Verified Contributor',
            communityName: db.communities.find(c => c.id === cnt.communityId)?.name || 'Community OS',
            featured: true,
            isPublic: allowCross || Boolean(memberUser?.passport?.isPublic)
          });
        }
      } else {
        cnt.secondPartyConfirmed = false;
      }
    }

    if (!db.notifications) db.notifications = [];
    const recipientIds = Array.from(new Set([disp.filedById, cnt?.memberId].filter(Boolean) as string[]));
    recipientIds.forEach((uid, idx) => {
      db.notifications.unshift({
        id: `ntf_dsp_res_${Date.now()}_${idx}`,
        userId: uid,
        communityId: disp.communityId,
        title: `Dispute ${decision === 'resolved' ? 'Resolved' : 'Appealed'}`,
        message: resolution || `Dispute ${disp.id} has been marked as ${decision}.`,
        linkUrl: '/?tab=trust',
        type: 'dispute',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: new Date().toISOString()
      });
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: disp.communityId,
      actorId: reviewerId,
      action: `dispute_${decision}`,
      details: `Dispute ${disp.id} marked ${decision}: ${resolution}`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return disp;
  },
  appealDispute: (
    disputeId: string,
    actorId: string,
    appealNotes: string,
    evidenceLinks?: string[]
  ): { success: boolean; dispute?: Dispute; error?: string } => {
    const db = getDatabase();
    const disp = db.disputes.find(d => d.id === disputeId);
    if (!disp) {
      return { success: false, error: 'Dispute not found' };
    }
    if (!String(appealNotes || '').trim()) {
      return { success: false, error: 'Appeal statement is required.' };
    }
    const urlCheck = sanitizeUrlList(evidenceLinks || []);
    if (!urlCheck.valid) {
      return { success: false, error: urlCheck.error || 'Invalid appeal evidence link' };
    }

    const now = new Date().toISOString();
    disp.status = 'appealed';
    if (urlCheck.sanitized.length > 0) {
      disp.evidenceLinks = Array.from(new Set([...disp.evidenceLinks, ...urlCheck.sanitized]));
    }
    disp.auditTrail.push({
      timestamp: now,
      action: `Appeal submitted: ${appealNotes.trim()}`,
      actorId
    });

    const cnt = db.contributions.find(c => c.id === disp.contributionId);
    if (cnt) {
      cnt.reviewStatus = 'disputed';
    }

    const comm = db.communities.find(c => c.id === disp.communityId);
    if (comm?.ownerId && comm.ownerId !== actorId) {
      db.notifications.unshift({
        id: `ntf_app_${Date.now()}`,
        userId: comm.ownerId,
        communityId: disp.communityId,
        title: `Dispute Appeal Filed (${disp.id})`,
        message: appealNotes.trim(),
        linkUrl: '/?tab=trust',
        type: 'dispute',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: now
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: disp.communityId,
      actorId,
      action: 'dispute_appealed',
      details: `Dispute ${disp.id} appealed by ${actorId}: ${appealNotes.trim()}`,
      timestamp: now
    });

    saveDatabase(db);
    return { success: true, dispute: disp };
  },

  // Knowledge & Freshness
  getKnowledge: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.knowledge;
    return db.knowledge.filter(k => k.communityId === communityId);
  },
  publishKnowledge: (article: Omit<KnowledgeArticle, 'id' | 'createdAt' | 'lastReviewedDate' | 'version' | 'status'>) => {
    const db = getDatabase();
    const newArticle: KnowledgeArticle = {
      ...article,
      id: `knw_${Date.now()}`,
      createdAt: new Date().toISOString(),
      lastReviewedDate: new Date().toISOString(),
      version: 1,
      status: 'current'
    };
    db.knowledge.unshift(newArticle);
    saveDatabase(db);
    return newArticle;
  },
  supersedeKnowledge: (oldArticleId: string, newArticleContent: string, authorId: string) => {
    const db = getDatabase();
    const oldArticle = db.knowledge.find(k => k.id === oldArticleId);
    if (!oldArticle) return null;

    oldArticle.status = 'superseded';

    const newVersion: KnowledgeArticle = {
      id: `knw_${Date.now()}`,
      communityId: oldArticle.communityId,
      title: oldArticle.title,
      titleAr: oldArticle.titleAr,
      content: newArticleContent,
      category: oldArticle.category,
      authorId: authorId,
      createdAt: new Date().toISOString(),
      lastReviewedDate: new Date().toISOString(),
      reviewDueIntervalDays: oldArticle.reviewDueIntervalDays,
      version: oldArticle.version + 1,
      status: 'current',
      sources: oldArticle.sources
    };
    oldArticle.supersededById = newVersion.id;
    db.knowledge.unshift(newVersion);
    saveDatabase(db);
    return newVersion;
  },

  // Community Links Manager
  getLinks: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.links;
    return db.links.filter(l => l.communityId === communityId);
  },
  createLink: (link: Omit<CommunityLink, 'id' | 'createdAt' | 'stats' | 'isRevoked'>) => {
    const db = getDatabase();
    const baseSlug = sanitizeSlug(link.slug || '') || `link-${Date.now()}`;
    const hasCollision = db.links.some(l => l.slug.toLowerCase() === baseSlug && !l.isRevoked);
    const finalSlug = hasCollision ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
    const newLink: CommunityLink = {
      ...link,
      slug: finalSlug,
      id: `lnk_${Date.now()}`,
      isRevoked: false,
      maxUses: link.maxUses && Number(link.maxUses) > 0 ? Number(link.maxUses) : undefined,
      stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
      createdAt: new Date().toISOString()
    };
    db.links.unshift(newLink);
    saveDatabase(db);
    return newLink;
  },
  resolveActionLinkAccess: (slug: string, user?: User | null) => {
    const db = getDatabase();
    const slugLower = String(slug || '').trim().toLowerCase();
    let link = db.links.find(l => l.slug.toLowerCase() === slugLower) || null;
    let community = link ? db.communities.find(c => c.id === link!.communityId) || null : null;

    if (!link && slugLower) {
      const normalized = slugLower.replace(/-(action-)?hub$/, '');
      community =
        db.communities.find(c => {
          const cSlug = (c.slug || '').toLowerCase();
          const cId = c.id.toLowerCase();
          return (
            cSlug === slugLower ||
            cSlug === normalized ||
            cId === slugLower ||
            cId === normalized ||
            `${cSlug}-hub` === slugLower ||
            `${cSlug}-action-hub` === slugLower ||
            `${cId}-hub` === slugLower
          );
        }) || null;

      if (community) {
        const requiresMembership = Boolean(community.settings?.requireInviteCode);
        link =
          db.links.find(
            l => l.communityId === community!.id && l.linkType === 'hub_multipurpose' && !l.isRevoked
          ) || {
            id: `virtual_hub_${community.id}`,
            communityId: community.id,
            linkType: 'hub_multipurpose',
            slug,
            title: `${community.name} Action Hub`,
            description:
              community.description ||
              'Central synchronized Action Hub for NeedSignal help requests, QuestLoop tasks, and verified outcomes.',
            audience: requiresMembership ? 'members_only' : 'public',
            stats: { visits: 0, starts: 0, submissions: 0, completions: 0, verifiedOutcomes: 0 },
            createdAt: community.createdAt,
            isRevoked: false
          };
      }
    }

    if (!link || !community) {
      return { found: false as const, allowed: false, reason: 'Link not found', statusCode: 404 };
    }
    if (link.isRevoked) {
      return { found: true as const, link, community, allowed: false, reason: 'revoked', statusCode: 410 };
    }
    if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) {
      return { found: true as const, link, community, allowed: false, reason: 'expired', statusCode: 410 };
    }
    if (link.maxUses && link.stats.completions >= link.maxUses) {
      return { found: true as const, link, community, allowed: false, reason: 'max_uses_reached', statusCode: 410 };
    }
    if (link.audience === 'members_only') {
      if (!user) {
        return { found: true as const, link, community, allowed: false, requiresAuth: true, reason: 'auth_required', statusCode: 401 };
      }
      const isMember =
        user.platformRole === 'platform_admin' ||
        community.ownerId === user.id ||
        db.memberships.some(m => m.communityId === link!.communityId && m.userId === user.id && isMembershipActive(m));
      if (!isMember) {
        return { found: true as const, link, community, allowed: false, reason: 'membership_required', statusCode: 403 };
      }
    }
    if (link.audience === 'role_restricted') {
      if (!user) {
        return { found: true as const, link, community, allowed: false, requiresAuth: true, reason: 'auth_required', statusCode: 401 };
      }
      const mem = db.memberships.find(m => m.communityId === link!.communityId && m.userId === user.id && isMembershipActive(m));
      const isOwner = community.ownerId === user.id || user.platformRole === 'platform_admin';
      const required = link.requiredRole || 'community_owner';
      const roleHierarchy = ['platform_admin', 'community_owner', 'admin', 'moderator', 'reviewer', 'task_manager', 'event_organizer', 'expert', 'member'];
      const userEffectiveRole = isOwner ? 'community_owner' : mem?.role || 'guest';
      const reqIdx = roleHierarchy.indexOf(required);
      const usrIdx = roleHierarchy.indexOf(userEffectiveRole);
      const hasRole = usrIdx !== -1 && (reqIdx === -1 || usrIdx <= reqIdx);
      if (!hasRole) {
        return { found: true as const, link, community, allowed: false, reason: 'role_restricted', statusCode: 403 };
      }
    }
    return { found: true as const, link, community, allowed: true, statusCode: 200 };
  },
  confirmContributionSecondParty: (
    contributionId: string,
    actorId: string,
    note?: string
  ): { success: boolean; contribution?: Contribution; error?: string } => {
    const db = getDatabase();
    const contribution = db.contributions.find(c => c.id === contributionId);
    if (!contribution) {
      return { success: false, error: 'Contribution not found' };
    }
    if (contribution.memberId === actorId) {
      return { success: false, error: 'The original contributor cannot provide second-party confirmation for their own work.' };
    }
    const now = new Date().toISOString();
    contribution.secondPartyConfirmed = true;
    contribution.secondPartyId = actorId;
    if (!contribution.revisionHistory) contribution.revisionHistory = [];
    contribution.revisionHistory.push({
      timestamp: now,
      actorId,
      status: contribution.reviewStatus,
      note: note?.trim() || 'Second-party outcome confirmation recorded.'
    });
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: contribution.communityId,
      actorId,
      action: 'contribution_second_party_confirmed',
      details: `Second-party confirmation added to "${contribution.title}" by ${actorId}`,
      timestamp: now
    });
    saveDatabase(db);
    return { success: true, contribution };
  },
  recordLinkEvent: (linkId: string, eventType: 'visit' | 'start' | 'submission' | 'completion' | 'verifiedOutcome') => {
    const db = getDatabase();
    const target = String(linkId || '').toLowerCase();
    const link = db.links.find(l => l.id === linkId || l.slug.toLowerCase() === target);
    if (!link || link.isRevoked) return null;
    if (link.expiresAt && new Date(link.expiresAt).getTime() <= Date.now()) return null;

    if (eventType === 'visit') link.stats.visits += 1;
    if (eventType === 'start') link.stats.starts += 1;
    if (eventType === 'submission') link.stats.submissions += 1;
    if (eventType === 'completion') {
      if (link.maxUses && link.stats.completions >= link.maxUses) return null;
      link.stats.completions += 1;
    }
    if (eventType === 'verifiedOutcome') link.stats.verifiedOutcomes += 1;

    saveDatabase(db);
    return link;
  },
  revokeLink: (linkId: string) => {
    const db = getDatabase();
    const link = db.links.find(l => l.id === linkId);
    if (!link) return null;
    link.isRevoked = true;
    saveDatabase(db);
    return link;
  },
  recordWebhookInteractionId: (interactionId: string): boolean => {
    if (!interactionId) return true;
    const db = getDatabase();
    if (!db.processedInteractionIds) db.processedInteractionIds = [];
    if (db.processedInteractionIds.includes(interactionId)) {
      return false; // Duplicate
    }
    db.processedInteractionIds.unshift(interactionId);
    if (db.processedInteractionIds.length > 500) {
      db.processedInteractionIds = db.processedInteractionIds.slice(0, 500);
    }
    saveDatabase(db);
    return true;
  },
  recordWebhookInteractionIdAsync: async (
    interactionId: string,
    platform: 'discord' | 'telegram' | 'whop',
    explicitEnv?: CloudflareEnv
  ): Promise<boolean> => {
    if (!interactionId) return true;
    const db = getDatabase();
    if (!db.processedInteractionIds) db.processedInteractionIds = [];
    if (db.processedInteractionIds.includes(interactionId)) {
      return false;
    }
    if (isSupabaseConfigured(explicitEnv)) {
      const remoteInserted = await recordBotWebhookDedupeInSupabase(interactionId, platform, explicitEnv);
      if (remoteInserted === false) {
        return false;
      }
    }
    db.processedInteractionIds.unshift(interactionId);
    if (db.processedInteractionIds.length > 500) {
      db.processedInteractionIds = db.processedInteractionIds.slice(0, 500);
    }
    saveDatabase(db);
    return true;
  },
  releaseWebhookInteractionIdAsync: async (
    interactionId: string,
    explicitEnv?: CloudflareEnv
  ): Promise<void> => {
    if (!interactionId) return;
    const db = getDatabase();
    if (Array.isArray(db.processedInteractionIds)) {
      db.processedInteractionIds = db.processedInteractionIds.filter(id => id !== interactionId);
    }
    if (isSupabaseConfigured(explicitEnv)) {
      await releaseBotWebhookDedupeInSupabase(interactionId, explicitEnv);
    }
    saveDatabase(db);
  },

  // Bot Conversation State (TTL-backed multi-step wizards) & Bot Interaction Logs
  getBotConversationState: (
    platform: 'discord' | 'telegram',
    externalUserId: string,
    chatId: string
  ): BotConversationState | null => {
    const db = getDatabase();
    const nowMs = Date.now();
    const list = db.botConversationStates || [];
    // Prune expired states opportunistically
    const active = list.filter(s => s.expiresAt && new Date(s.expiresAt).getTime() > nowMs);
    if (active.length !== list.length) {
      db.botConversationStates = active;
      saveDatabase(db);
    }
    const cleanUid = String(externalUserId || '').trim();
    const cleanChat = String(chatId || '').trim();
    return (
      active.find(
        s => s.platform === platform && s.externalUserId === cleanUid && s.chatId === cleanChat
      ) || null
    );
  },
  setBotConversationState: (input: {
    platform: 'discord' | 'telegram';
    externalUserId: string;
    chatId: string;
    communityId?: string;
    flow: string;
    step: string;
    payload: Record<string, any>;
    ttlMinutes?: number;
  }): BotConversationState => {
    const db = getDatabase();
    if (!db.botConversationStates) db.botConversationStates = [];
    const nowMs = Date.now();
    const cleanUid = String(input.externalUserId || '').trim();
    const cleanChat = String(input.chatId || '').trim();
    const id = `botst_${input.platform}_${cleanUid}_${cleanChat}`;
    const existingIdx = db.botConversationStates.findIndex(
      s => s.id === id || (s.platform === input.platform && s.externalUserId === cleanUid && s.chatId === cleanChat)
    );
    const createdAt = existingIdx >= 0 ? db.botConversationStates[existingIdx].createdAt : new Date(nowMs).toISOString();
    const state: BotConversationState = {
      id,
      platform: input.platform,
      externalUserId: cleanUid,
      chatId: cleanChat,
      communityId: input.communityId,
      flow: input.flow,
      step: input.step,
      payload: input.payload || {},
      createdAt,
      updatedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + (input.ttlMinutes || 30) * 60 * 1000).toISOString()
    };
    if (existingIdx >= 0) {
      db.botConversationStates[existingIdx] = state;
    } else {
      db.botConversationStates.unshift(state);
      if (db.botConversationStates.length > 300) {
        db.botConversationStates = db.botConversationStates.slice(0, 300);
      }
    }
    saveDatabase(db);
    return state;
  },
  clearBotConversationState: (
    platform: 'discord' | 'telegram',
    externalUserId: string,
    chatId: string,
    explicitEnv?: CloudflareEnv
  ): void => {
    const db = getDatabase();
    const cleanUid = String(externalUserId || '').trim();
    const cleanChat = String(chatId || '').trim();
    const list = db.botConversationStates || [];
    const removed = list.filter(
      s => s.platform === platform && s.externalUserId === cleanUid && s.chatId === cleanChat
    );
    if (removed.length > 0) {
      db.botConversationStates = list.filter(
        s => !(s.platform === platform && s.externalUserId === cleanUid && s.chatId === cleanChat)
      );
      if (isSupabaseConfigured(explicitEnv)) {
        for (const r of removed) {
          const p = deleteBotConversationStateFromSupabase(r.id, explicitEnv)
            .then((res) => {
              if (!res.ok) console.warn('[clearBotConversationState] remote delete failed:', r.id, res.error);
            })
            .catch((err) => {
              console.warn('[clearBotConversationState] remote delete threw:', r.id, err?.message || err);
            });
          const cfCtx = getCloudflareExecutionContext();
          if (cfCtx?.waitUntil) cfCtx.waitUntil(p);
        }
      }
      saveDatabase(db);
    }
  },
  addBotInteractionLog: (entry: Omit<BotInteractionLog, 'id' | 'createdAt'>): BotInteractionLog => {
    const db = getDatabase();
    if (!db.botInteractionLogs) db.botInteractionLogs = [];
    const record: BotInteractionLog = {
      ...entry,
      id: `blog_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      createdAt: new Date().toISOString()
    };
    db.botInteractionLogs.unshift(record);
    if (db.botInteractionLogs.length > 300) {
      db.botInteractionLogs = db.botInteractionLogs.slice(0, 300);
    }
    saveDatabase(db);
    return record;
  },
  getBotInteractionLogs: (communityId?: string, platform?: 'discord' | 'telegram', limit = 40): BotInteractionLog[] => {
    const db = getDatabase();
    return (db.botInteractionLogs || [])
      .filter(l => (!communityId || communityId === 'all' || l.communityId === communityId))
      .filter(l => (!platform || l.platform === platform))
      .slice(0, limit);
  },
  recordDiscoveredBotChat: (input: {
    platform: 'discord' | 'telegram';
    chatId: string;
    title?: string;
    inGroup: boolean;
    isAdmin: boolean;
    actorExternalUserId?: string;
    preserveAdminIfUnset?: boolean;
  }): void => {
    const cleanChat = String(input.chatId || '').trim();
    if (!cleanChat) return;
    const db = getDatabase();
    if (!db.botConversationStates) db.botConversationStates = [];
    const id = `botst_${input.platform}___discovered_chat___${cleanChat}`;
    if (!input.inGroup) {
      db.botConversationStates = db.botConversationStates.filter(
        s => !(s.id === id || (s.platform === input.platform && s.externalUserId === '__discovered_chat__' && s.chatId === cleanChat))
      );
      saveDatabase(db);
      return;
    }
    const existingIdx = db.botConversationStates.findIndex(s => s.id === id);
    const prevPayload = existingIdx >= 0 ? db.botConversationStates[existingIdx].payload || {} : {};
    const nowMs = Date.now();
    const state: BotConversationState = {
      id,
      platform: input.platform,
      externalUserId: '__discovered_chat__',
      chatId: cleanChat,
      flow: 'discovered_chat',
      step: 'active',
      payload: {
        title:
          input.title ||
          prevPayload.title ||
          `${input.platform === 'telegram' ? 'Telegram Group' : 'Discord Server'} (${cleanChat})`,
        inGroup: true,
        isAdmin: input.preserveAdminIfUnset && existingIdx >= 0 ? Boolean(prevPayload.isAdmin) : input.isAdmin,
        actorExternalUserId: input.actorExternalUserId || prevPayload.actorExternalUserId || undefined
      },
      createdAt: existingIdx >= 0 ? db.botConversationStates[existingIdx].createdAt : new Date(nowMs).toISOString(),
      updatedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + 90 * 24 * 60 * 60 * 1000).toISOString()
    };
    if (existingIdx >= 0) {
      db.botConversationStates[existingIdx] = state;
    } else {
      db.botConversationStates.unshift(state);
    }
    saveDatabase(db);
  },
  updateBotMembershipState: (input: {
    platform: 'discord' | 'telegram';
    chatOrServerId: string;
    title?: string;
    inGroup: boolean;
    isAdmin: boolean;
    permissions?: string[];
    missingPermissions?: string[];
    errorMessage?: string;
    actorExternalUserId?: string;
  }): number => {
    const db = getDatabase();
    const target = String(input.chatOrServerId || '').trim();
    if (!target) return 0;
    const nowIso = new Date().toISOString();
    let updatedCount = 0;

    for (const comm of db.communities) {
      if (input.platform === 'telegram') {
        const matchesMain = comm.telegramConfig?.groupId === target;
        const matchesList = (comm.connectedTelegramGroups || []).some(g => g.groupId === target);
        if (matchesMain || matchesList) {
          comm.telegramConfig.botMembership = input.inGroup;
          comm.telegramConfig.botIsAdmin = input.isAdmin;
          comm.telegramConfig.permissions = input.permissions || [];
          comm.telegramConfig.missingPermissions = input.missingPermissions || [];
          comm.telegramConfig.connected = input.inGroup;
          comm.telegramConfig.lastChecked = nowIso;
          comm.telegramConfig.lastError = input.errorMessage;
          if (input.title) comm.telegramConfig.groupTitle = input.title;
          comm.telegramConfig.status = !input.inGroup
            ? 'bot_not_installed'
            : input.isAdmin
              ? 'connected_and_verified'
              : 'connected_with_restricted_permissions';
          if (comm.telegramConfig.readiness) {
            comm.telegramConfig.readiness.botInGroup = input.inGroup;
            comm.telegramConfig.readiness.permissionsValid = input.inGroup && input.isAdmin;
            comm.telegramConfig.readiness.mappingValid = Boolean(comm.telegramConfig.groupId);
          }
          updatedCount += 1;
        }
      } else {
        const matchesMain = comm.discordConfig?.serverId === target;
        const matchesList = (comm.connectedDiscordServers || []).some(s => s.serverId === target);
        if (matchesMain || matchesList) {
          comm.discordConfig.botPresence = input.inGroup;
          comm.discordConfig.connected = input.inGroup;
          comm.discordConfig.permissions = input.permissions || [];
          comm.discordConfig.missingPermissions = input.missingPermissions || [];
          comm.discordConfig.lastChecked = nowIso;
          comm.discordConfig.lastError = input.errorMessage;
          if (input.title) comm.discordConfig.serverName = input.title;
          comm.discordConfig.status = !input.inGroup
            ? 'bot_not_installed'
            : (input.missingPermissions || []).length === 0
              ? 'connected_and_verified'
              : 'connected_with_restricted_permissions';
          if (comm.discordConfig.readiness) {
            comm.discordConfig.readiness.botInGroup = input.inGroup;
            comm.discordConfig.readiness.permissionsValid = input.inGroup && (input.missingPermissions || []).length === 0;
            comm.discordConfig.readiness.mappingValid = Boolean(comm.discordConfig.serverId && comm.discordConfig.channelId);
          }
          updatedCount += 1;
        }
      }
    }
    if (db.communityConnections) {
      for (const cc of db.communityConnections) {
        if (cc.platform === input.platform && cc.externalChatId === target) {
          cc.botInstalled = input.inGroup;
          cc.permissions = input.permissions || [];
          cc.lastCheckedAt = nowIso;
          if (input.title) cc.externalChatTitle = input.title;
          cc.connectionStatus = !input.inGroup
            ? 'bot_not_installed'
            : (input.platform === 'telegram' ? input.isAdmin : (input.missingPermissions || []).length === 0)
              ? 'connected_and_verified'
              : 'connected_with_restricted_permissions';
          updatedCount = Math.max(updatedCount, 1);
        }
      }
    }
    if (input.platform !== 'telegram' || Number(target) < 0) {
      dbOperations.recordDiscoveredBotChat({
        platform: input.platform,
        chatId: target,
        title: input.title,
        inGroup: input.inGroup,
        isAdmin: input.isAdmin,
        actorExternalUserId: input.actorExternalUserId
      });
    } else if (updatedCount > 0) {
      saveDatabase(db);
    }
    return updatedCount;
  },
  updateCommunityBotSettings: (
    communityId: string,
    platform: 'discord' | 'telegram',
    patch: {
      channelId?: string;
      channelName?: string;
      requestsChannelId?: string;
      requestsChannelName?: string;
      tasksChannelId?: string;
      tasksChannelName?: string;
      announcementsChannelId?: string;
      announcementsChannelName?: string;
      forumRequestsChannelId?: string;
      forumTasksChannelId?: string;
      autoThreadsForRequests?: boolean;
      autoThreadsForTasks?: boolean;
      autoRoleSync?: boolean;
      roleMappings?: Partial<Record<UserRole, string>>;
      skillRoleMappings?: Record<string, string>;
      requestsTopicId?: number | null;
      tasksTopicId?: number | null;
      announcementsTopicId?: number | null;
      pollsTopicId?: number | null;
      serviceSettings?: BotServiceSettings;
      readiness?: Partial<BotReadinessChecklist>;
      lastE2eTestedAt?: string;
    }
  ): Community | null => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return null;
    if (platform === 'discord') {
      if (patch.channelId !== undefined) comm.discordConfig.channelId = patch.channelId || undefined;
      if (patch.channelName !== undefined) comm.discordConfig.channelName = patch.channelName || undefined;
      if (patch.requestsChannelId !== undefined) comm.discordConfig.requestsChannelId = patch.requestsChannelId || undefined;
      if (patch.requestsChannelName !== undefined) comm.discordConfig.requestsChannelName = patch.requestsChannelName || undefined;
      if (patch.tasksChannelId !== undefined) comm.discordConfig.tasksChannelId = patch.tasksChannelId || undefined;
      if (patch.tasksChannelName !== undefined) comm.discordConfig.tasksChannelName = patch.tasksChannelName || undefined;
      if (patch.announcementsChannelId !== undefined) comm.discordConfig.announcementsChannelId = patch.announcementsChannelId || undefined;
      if (patch.announcementsChannelName !== undefined) comm.discordConfig.announcementsChannelName = patch.announcementsChannelName || undefined;
      if (patch.forumRequestsChannelId !== undefined) comm.discordConfig.forumRequestsChannelId = patch.forumRequestsChannelId || undefined;
      if (patch.forumTasksChannelId !== undefined) comm.discordConfig.forumTasksChannelId = patch.forumTasksChannelId || undefined;
      if (patch.autoThreadsForRequests !== undefined) comm.discordConfig.autoThreadsForRequests = Boolean(patch.autoThreadsForRequests);
      if (patch.autoThreadsForTasks !== undefined) comm.discordConfig.autoThreadsForTasks = Boolean(patch.autoThreadsForTasks);
      if (patch.autoRoleSync !== undefined) comm.discordConfig.autoRoleSync = Boolean(patch.autoRoleSync);
      if (patch.roleMappings !== undefined) comm.discordConfig.roleMappings = patch.roleMappings;
      if (patch.skillRoleMappings !== undefined) comm.discordConfig.skillRoleMappings = patch.skillRoleMappings;
      if (patch.serviceSettings) {
        comm.discordConfig.serviceSettings = {
          ...(comm.discordConfig.serviceSettings || {}),
          ...patch.serviceSettings
        };
      }
      if (patch.lastE2eTestedAt) {
        comm.discordConfig.lastE2eTestedAt = patch.lastE2eTestedAt;
      }
      if (patch.readiness) {
        comm.discordConfig.readiness = {
          credentialsValid: comm.discordConfig.readiness?.credentialsValid ?? false,
          botInGroup: comm.discordConfig.readiness?.botInGroup ?? Boolean(comm.discordConfig.botPresence),
          permissionsValid: comm.discordConfig.readiness?.permissionsValid ?? (comm.discordConfig.missingPermissions || []).length === 0,
          webhookActive: comm.discordConfig.readiness?.webhookActive ?? false,
          mappingValid: Boolean(comm.discordConfig.serverId && comm.discordConfig.channelId),
          e2eTested: comm.discordConfig.readiness?.e2eTested ?? false,
          ...patch.readiness
        };
      }
      if (comm.discordConfig.serverId && comm.connectedDiscordServers) {
        const srv = comm.connectedDiscordServers.find(s => s.serverId === comm.discordConfig.serverId);
        if (srv && patch.channelId !== undefined) {
          srv.channelId = patch.channelId || undefined;
          if (patch.channelName !== undefined) srv.channelName = patch.channelName || undefined;
        }
      }
    } else {
      if (patch.channelId !== undefined) comm.telegramConfig.channelId = patch.channelId || undefined;
      if (patch.requestsTopicId !== undefined) {
        comm.telegramConfig.requestsTopicId = patch.requestsTopicId && Number(patch.requestsTopicId) > 0 ? Number(patch.requestsTopicId) : undefined;
      }
      if (patch.tasksTopicId !== undefined) {
        comm.telegramConfig.tasksTopicId = patch.tasksTopicId && Number(patch.tasksTopicId) > 0 ? Number(patch.tasksTopicId) : undefined;
      }
      if (patch.announcementsTopicId !== undefined) {
        comm.telegramConfig.announcementsTopicId = patch.announcementsTopicId && Number(patch.announcementsTopicId) > 0 ? Number(patch.announcementsTopicId) : undefined;
      }
      if (patch.pollsTopicId !== undefined) {
        comm.telegramConfig.pollsTopicId = patch.pollsTopicId && Number(patch.pollsTopicId) > 0 ? Number(patch.pollsTopicId) : undefined;
      }
      if (patch.serviceSettings) {
        comm.telegramConfig.serviceSettings = {
          ...(comm.telegramConfig.serviceSettings || {}),
          ...patch.serviceSettings
        };
      }
      if (patch.lastE2eTestedAt) {
        comm.telegramConfig.lastE2eTestedAt = patch.lastE2eTestedAt;
      }
      if (patch.readiness) {
        comm.telegramConfig.readiness = {
          credentialsValid: comm.telegramConfig.readiness?.credentialsValid ?? false,
          botInGroup: comm.telegramConfig.readiness?.botInGroup ?? Boolean(comm.telegramConfig.botMembership),
          permissionsValid: comm.telegramConfig.readiness?.permissionsValid ?? Boolean(comm.telegramConfig.botIsAdmin),
          webhookActive: comm.telegramConfig.readiness?.webhookActive ?? Boolean(comm.telegramConfig.webhookActive),
          mappingValid: Boolean(comm.telegramConfig.groupId),
          e2eTested: comm.telegramConfig.readiness?.e2eTested ?? false,
          ...patch.readiness
        };
      }
    }
    saveDatabase(db);
    return comm;
  },

  // Agent Kits
  getAgentKits: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.agentKits;
    return db.agentKits.filter(a => a.communityId === communityId);
  },
  executeAgentKit: (
    agentKitId: string,
    outcomeDesc: string,
    options?: { approvedByHuman?: boolean; actorId?: string }
  ) => {
    const db = getDatabase();
    const kit = db.agentKits.find(a => a.id === agentKitId);
    if (!kit) return null;
    if (kit.status === 'paused') return null;
    if (kit.requiresHumanApproval && options?.approvedByHuman !== true) {
      return null;
    }
    const nowIso = new Date().toISOString();
    kit.executionCount += 1;
    kit.lastExecutedAt = nowIso;
    if (!kit.actionLog) kit.actionLog = [];
    const safeDesc = String(outcomeDesc || '').trim() || 'Recorded execution event';
    kit.actionLog.unshift({
      timestamp: nowIso,
      action: `Executed workflow: ${kit.name}${kit.requiresHumanApproval ? ' (human-approved)' : ''}`,
      outcome: safeDesc
    });
    const comm = db.communities.find(c => c.id === kit.communityId);
    if (comm?.ownerId) {
      db.notifications.unshift({
        id: `ntf_kit_${Date.now()}`,
        userId: comm.ownerId,
        communityId: kit.communityId,
        title: `Workflow Executed: ${kit.name}`,
        message: safeDesc,
        linkUrl: '/?tab=owner',
        type: 'task',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      });
    }
    db.auditLogs.unshift({
      id: `aud_kit_${Date.now()}`,
      communityId: kit.communityId,
      actorId: options?.actorId || comm?.ownerId || 'system',
      action: 'agent_kit_executed',
      details: `${kit.name}: ${safeDesc}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return kit;
  },

  // Discord & Telegram Testing Suite
  getDiscordTests: () => getDatabase().discordTests,
  getMiniAppTests: () => getDatabase().miniAppTests,
  runDiscordCommandSimulation: (
    commandName: string,
    role: UserRole,
    inputParams: string,
    communityId?: string,
    actorUserId?: string
  ) => {
    const db = getDatabase();
    const targetComm = communityId ? db.communities.find(c => c.id === communityId) : db.communities[0];
    const cid = targetComm?.id || 'all';
    const actor = actorUserId ? db.users.find(u => u.id === actorUserId) : undefined;
    const appUrl = (getRuntimeEnv().APP_URL || '').replace(/\/$/, '');

    let resultMessage = '';
    const passed = Boolean(targetComm);

    if (!targetComm) {
      resultMessage = `[Discord Diagnostic] Target community (${communityId || 'none'}) was not found.`;
    } else if (commandName === '/help-request') {
      const openReqs = db.requests.filter(r => r.communityId === cid && r.status !== 'closed' && r.status !== 'completed').length;
      const hubSlug = getCommunityHubSlug(targetComm, db.links);
      resultMessage = `[Discord Bot] Community "${targetComm.name}" currently tracks ${openReqs} active NeedSignal request(s). Target channel: ${targetComm.discordConfig.requestsChannelId || targetComm.discordConfig.channelId || 'unconfigured'}. Hub Link: ${appUrl ? `${appUrl}/l/${hubSlug}` : `/l/${hubSlug}`}`;
    } else if (commandName === '/my-tasks') {
      const activeTasks = db.tasks.filter(t => t.communityId === cid && t.status !== 'completed').length;
      const userTasks = actor ? db.tasks.filter(t => t.communityId === cid && t.assigneeId === actor.id && t.status !== 'completed').length : 0;
      resultMessage = `[Discord Bot] "${targetComm.name}" QuestLoop has ${activeTasks} active task(s) (${userTasks} assigned to ${actor?.name || 'current operator'}).`;
    } else if (commandName === '/passport') {
      const skillCount = actor?.passport?.skills?.length ?? 0;
      const verifiedCount = actor ? db.contributions.filter(c => c.communityId === cid && c.memberId === actor.id && c.reviewStatus === 'verified').length : 0;
      const cardPath = `/p/${actor?.id || 'guest'}`;
      resultMessage = `[Discord Bot] Passport preview for ${actor?.name || 'member'}: ${skillCount} declared skill(s), ${verifiedCount} verified outcome(s) in ${targetComm.name}. Card: ${appUrl ? `${appUrl}${cardPath}` : cardPath}`;
    } else if (commandName === '/status') {
      const connectedGuilds = db.communities.filter(c => c.discordConfig?.connected).length;
      const guildName = targetComm.discordConfig.serverName || targetComm.discordConfig.serverId || 'Not Linked';
      resultMessage = `[Discord Bot] Guild="${guildName}" | BotStatus="${targetComm.discordConfig.status}" | Total Linked Discord Communities=${connectedGuilds} | Polls=${db.polls.filter(p => p.communityId === cid && p.status === 'open').length} open.`;
    } else {
      resultMessage = `[Discord Bot] Diagnostic check for ${commandName} on "${targetComm.name}" (${inputParams || 'no params'}) completed against live database.`;
    }

    const testItem: DiscordCommandTest = {
      id: `dct_${Date.now()}`,
      commandName,
      testedRole: role,
      simulationInput: inputParams,
      expectedResult: 'Diagnostic inspects live community configuration and persisted entities.',
      actualResult: resultMessage,
      passed,
      executedAt: new Date().toISOString()
    };
    db.discordTests.unshift(testItem);
    saveDatabase(db);
    return testItem;
  },

  // Member Recovery Signals
  getMemberRecoveryCandidates: (communityId: string) => {
    const db = getDatabase();
    // Real calculation: members scoped strictly to target community
    const communityMembers = db.memberships.filter(m => m.communityId === communityId && isMembershipActive(m));
    return communityMembers.map(m => {
      const user = db.users.find(u => u.id === m.userId);
      const userTasks = db.tasks.filter(t => t.communityId === communityId && t.assigneeId === m.userId);
      const userContributions = db.contributions.filter(c => c.communityId === communityId && c.memberId === m.userId);
      const lastActive = userContributions[0]?.submissionDate || m.joinedAt;
      return {
        user,
        role: m.role,
        lastActive,
        totalContributions: userContributions.length,
        pendingTasks: userTasks.filter(t => t.status !== 'completed').length
      };
    });
  },

  // Audit Logs & Notifications
  getAuditLogs: (communityId?: string) => {
    const db = getDatabase();
    if (!communityId || communityId === 'all') return db.auditLogs;
    return db.auditLogs.filter(a => a.communityId === communityId);
  },
  getNotifications: (userId: string) => {
    const db = getDatabase();
    return db.notifications.filter(n => n.userId === userId);
  },
  markNotificationRead: (notifId: string) => {
    const db = getDatabase();
    const notif = db.notifications.find(n => n.id === notifId);
    if (notif) {
      notif.read = true;
      saveDatabase(db);
    }
    return notif;
  },

  // Zero-Fabrication Mode Controls
  getDataMode: () => {
    if (isProductionRuntime()) return 'production';
    return getDatabase().dataMode || 'demo';
  },
  setDataMode: (mode: DataMode) => {
    if (isProductionRuntime() && mode === 'demo') {
      throw new Error('Demo sandbox mode is disabled in production.');
    }
    const db = getDatabase();
    db.dataMode = mode;
    saveDatabase(db);
    return db.dataMode;
  },
  resetToCleanProduction: (communityId?: string) => {
    const targetId = String(communityId || '').trim();
    if (!targetId || targetId.toLowerCase() === 'all') {
      throw new Error('A specific non-empty communityId is required and cannot be "all".');
    }
    const db = getDatabase();
    if (!db.communities.some((c) => c.id === targetId)) {
      throw new Error('Community not found.');
    }
    const removedOutcomeIds = new Set(
      db.outcomes.filter((o) => o.communityId === targetId).map((o) => o.id)
    );
    db.requests = db.requests.filter((r) => r.communityId !== targetId);
    db.offers = db.offers.filter((o) => o.communityId !== targetId);
    db.tasks = db.tasks.filter((t) => t.communityId !== targetId);
    db.contributions = db.contributions.filter((c) => c.communityId !== targetId);
    db.commitments = db.commitments.filter((c) => c.communityId !== targetId);
    db.attestations = db.attestations.filter((a) => a.communityId !== targetId);
    db.disputes = db.disputes.filter((d) => d.communityId !== targetId);
    db.outcomes = db.outcomes.filter((o) => o.communityId !== targetId);
    db.portfolioItems = db.portfolioItems.filter(
      (p) => !(p.outcomeRecordId && removedOutcomeIds.has(p.outcomeRecordId))
    );
    db.plans = db.plans.filter((p) => p.communityId !== targetId);
    db.expertProfiles = db.expertProfiles.filter((e) => e.communityId !== targetId);
    db.appointments = db.appointments.filter((a) => a.communityId !== targetId);
    db.handoffs = db.handoffs.filter((h) => h.communityId !== targetId);
    db.intents = db.intents.filter((i) => i.communityId !== targetId);
    db.knowledge = db.knowledge.filter((k) => k.communityId !== targetId);
    db.sourceCards = db.sourceCards.filter((s) => s.communityId !== targetId);
    db.polls = db.polls.filter((p) => p.communityId !== targetId);
    db.events = db.events.filter((e) => e.communityId !== targetId);
    db.announcements = (db.announcements || []).filter((a) => a.communityId !== targetId);
    db.inviteCodes = (db.inviteCodes || []).filter((i) => i.communityId !== targetId);
    db.moderationActions = (db.moderationActions || []).filter((m) => m.communityId !== targetId);
    db.notifications = (db.notifications || []).filter((n) => n.communityId !== targetId);
    db.scheduledPosts = (db.scheduledPosts || []).filter((sp) => sp.communityId !== targetId);
    db.dailyCheckIns = (db.dailyCheckIns || []).filter((d) => d.communityId !== targetId);
    db.dailyQuestCompletions = (db.dailyQuestCompletions || []).filter((d) => d.communityId !== targetId);
    db.qotdPrompts = (db.qotdPrompts || []).filter((q) => q.communityId !== targetId);
    db.qotdResponses = (db.qotdResponses || []).filter((q) => q.communityId !== targetId);
    db.kudosRecords = (db.kudosRecords || []).filter((k) => k.communityId !== targetId);
    db.smallWinRecords = (db.smallWinRecords || []).filter((w) => w.communityId !== targetId);
    db.communityChallenges = (db.communityChallenges || []).filter((c) => c.communityId !== targetId);
    db.challengeParticipants = (db.challengeParticipants || []).filter((c) => c.communityId !== targetId);
    db.communityTeams = (db.communityTeams || []).filter((t) => t.communityId !== targetId);
    db.earnedBadges = (db.earnedBadges || []).filter((b) => b.communityId !== targetId);
    db.meetMatches = (db.meetMatches || []).filter((m) => m.communityId !== targetId);
    saveDatabase(db);
    return { communityId: targetId, removedOutcomeIds: Array.from(removedOutcomeIds) };
  },
  restoreDemoSeed: () => {
    if (isProductionRuntime()) {
      throw new Error('Restoring demo seed is strictly forbidden in production.');
    }
    const seed = getInitialSeedData();
    seed.dataMode = 'demo';
    saveDatabase(seed);
    return seed;
  },

  // One-Time Identity Verification Challenges (Part 7)
  createIdentityChallenge: (userId: string, platform: 'discord' | 'telegram') => {
    const db = getDatabase();
    if (!db.identityChallenges) db.identityChallenges = [];
    const randomHex = Math.random().toString(36).substring(2, 6).toUpperCase();
    const code = `OS-${randomHex}`;
    const challenge: IdentityChallenge = {
      id: `chl_${Date.now()}`,
      code,
      userId,
      platform,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      isUsed: false
    };
    db.identityChallenges.unshift(challenge);
    saveDatabase(db);
    return challenge;
  },
  verifyIdentityChallenge: (code: string, platformUserId: string, platformUsername: string) => {
    const db = getDatabase();
    if (!db.identityChallenges) return { success: false, message: 'No active challenges' };
    const now = new Date().toISOString();
    const challenge = db.identityChallenges.find(
      c => c.code.trim().toUpperCase() === code.trim().toUpperCase() && !c.isUsed && c.expiresAt > now
    );
    if (!challenge) {
      return { success: false, message: 'Invalid or expired challenge code' };
    }
    challenge.isUsed = true;
    const user = db.users.find(u => u.id === challenge.userId);
    if (!user) {
      return { success: false, message: 'User not found' };
    }
    const rawPlatId = String(platformUserId).trim();
    const cleanPlatId =
      challenge.platform === 'telegram' ? rawPlatId.replace(/^tg_/i, '') : rawPlatId.replace(/^discord_/i, '');
    const conflictUser = db.users.find(
      u =>
        u.id !== user.id &&
        (challenge.platform === 'discord'
          ? String(u.identities?.discordId || '').replace(/^discord_/i, '') === cleanPlatId
          : String(u.identities?.telegramId || '').replace(/^tg_/i, '') === cleanPlatId)
    );
    if (conflictUser) {
      const hasActivity =
        db.communities.some(c => c.ownerId === conflictUser.id) ||
        db.contributions.some(c => c.memberId === conflictUser.id) ||
        db.offers.some(o => o.memberId === conflictUser.id) ||
        db.requests.some(r => r.creatorId === conflictUser.id) ||
        db.tasks.some(t => t.assigneeId === conflictUser.id);
      if (hasActivity) {
        challenge.isUsed = false; // Allow retry once unlinked
        return {
          success: false,
          message: `This ${challenge.platform} account is already linked to another active profile (${conflictUser.name}).`
        };
      }
      if (!conflictUser.identities) conflictUser.identities = {};
      if (challenge.platform === 'discord') {
        delete conflictUser.identities.discordId;
        delete conflictUser.identities.discordUsername;
      } else {
        delete conflictUser.identities.telegramId;
        delete conflictUser.identities.telegramUsername;
      }
    }

    const cleanUsernameRaw = String(platformUsername || '').trim().replace(/^@+/, '');
    const isSyntheticHandle =
      !cleanUsernameRaw ||
      /^\d+$/.test(cleanUsernameRaw) ||
      /^(tg|telegram|discord|usr|user)[_-]?\d+$/i.test(cleanUsernameRaw) ||
      ['discord', 'telegram', 'discord_user', 'telegram_user', 'connected', 'linked'].includes(cleanUsernameRaw.toLowerCase());
    const safeUsername = isSyntheticHandle ? undefined : cleanUsernameRaw;

    if (!user.identities) user.identities = {};
    const linkedAt = new Date().toISOString();
    if (challenge.platform === 'discord') {
      user.identities.discordId = cleanPlatId;
      if (safeUsername) user.identities.discordUsername = safeUsername;
      else delete user.identities.discordUsername;
    } else {
      user.identities.telegramId = cleanPlatId;
      if (safeUsername) user.identities.telegramUsername = safeUsername;
      else delete user.identities.telegramUsername;
    }
    user.identities.linkedAt = linkedAt;

    if (!db.externalAuthAccounts) db.externalAuthAccounts = [];
    const extProvider = challenge.platform === 'discord' ? 'discord' : 'telegram';
    const existingExt = db.externalAuthAccounts.find(
      a => a.provider === extProvider && a.providerUserId === cleanPlatId
    );
    if (existingExt) {
      existingExt.userId = user.id;
      existingExt.providerUsername = safeUsername;
      existingExt.lastAuthenticatedAt = linkedAt;
    } else {
      db.externalAuthAccounts.push({
        id: `ext_${extProvider}_${cleanPlatId}`,
        userId: user.id,
        provider: extProvider,
        providerUserId: cleanPlatId,
        providerUsername: safeUsername,
        linkedAt,
        lastAuthenticatedAt: linkedAt
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: 'all',
      actorId: user.id,
      action: 'identity_linked',
      details: `Linked verified ${challenge.platform} account (@${platformUsername}) via one-time challenge`,
      timestamp: linkedAt
    });
    saveDatabase(db);
    return { success: true, user, platform: challenge.platform };
  },

  // Owner Operations Center Prioritized Action Queue (Part 3.1)
  getOwnerActionItems: (communityId: string): OwnerActionItem[] => {
    const db = getDatabase();
    const items: OwnerActionItem[] = [];

    // 1. Pending contributions awaiting review
    const pendingContribs = db.contributions.filter(c => (communityId === 'all' || c.communityId === communityId) && c.reviewStatus === 'pending');
    pendingContribs.forEach(c => {
      items.push({
        id: `act_cnt_${c.id}`,
        priority: 'urgent',
        title: `Review Contribution: "${c.title}"`,
        description: `Member ${c.memberId} submitted verifiable deliverable evidence awaiting peer review.`,
        category: 'review',
        actionType: 'open_review',
        targetId: c.id,
        createdAt: c.submissionDate
      });
    });

    // 2. Open disputes requiring investigation
    const openDisputes = db.disputes.filter(d => (communityId === 'all' || d.communityId === communityId) && d.status === 'open');
    openDisputes.forEach(d => {
      items.push({
        id: `act_dsp_${d.id}`,
        priority: 'urgent',
        title: `Investigate Community Shield Dispute on ${d.contributionId}`,
        description: `Contested deliverable filed by ${d.filedById}: "${d.reason}"`,
        category: 'dispute',
        actionType: 'open_dispute',
        targetId: d.id,
        createdAt: d.createdAt
      });
    });

    // 3. NeedSignal requests with pending offers awaiting owner decision
    const pendingOffers = db.offers.filter(o => (communityId === 'all' || o.communityId === communityId) && o.status === 'pending');
    pendingOffers.forEach(o => {
      const req = db.requests.find(r => r.id === o.requestId);
      items.push({
        id: `act_off_${o.id}`,
        priority: 'high',
        title: `Decide on Assistance Offer for "${req?.title || 'Help Request'}"`,
        description: `Offer from ${o.memberId} proposing ${o.estimatedHours}h with approach ready for review.`,
        category: 'offer',
        actionType: 'review_offer',
        targetId: o.requestId,
        createdAt: o.createdAt
      });
    });

    // 4. Overdue or pending tasks approaching deadline
    const now = Date.now();
    const urgentTasks = db.tasks.filter(t => (communityId === 'all' || t.communityId === communityId) && t.status === 'in_progress');
    urgentTasks.forEach(t => {
      const deadlineMs = new Date(t.deadline).getTime();
      if (deadlineMs - now < 3 * 86400000) {
        items.push({
          id: `act_tsk_${t.id}`,
          priority: 'high',
          title: `Milestone Follow-Up: "${t.title}"`,
          description: `Deliverable assigned to ${t.assigneeId || 'contributor'} is approaching deadline.`,
          category: 'task',
          actionType: 'inspect_task',
          targetId: t.id,
          createdAt: t.createdAt
        });
      }
    });

    // 5. Outdated knowledge requiring scheduled review (MOD-4)
    const outdatedKnowledge = db.knowledge.filter(k => (communityId === 'all' || k.communityId === communityId) && k.status === 'needs_review');
    outdatedKnowledge.forEach(k => {
      items.push({
        id: `act_knw_${k.id}`,
        priority: 'medium',
        title: `Scheduled Review Due: "${k.title}"`,
        description: `Last reviewed ${k.lastReviewedDate}. Verify SourceTrail accuracy or supersede.`,
        category: 'knowledge',
        actionType: 'review_knowledge',
        targetId: k.id,
        createdAt: k.lastReviewedDate
      });
    });

    return items.sort((a, b) => {
      const pOrder = { urgent: 0, high: 1, medium: 2 };
      return pOrder[a.priority] - pOrder[b.priority];
    });
  },

  // Community Role Management (Part 3.1)
  updateCommunityMemberRole: (communityId: string, userId: string, role: UserRole, actorId = 'usr_sarah') => {
    const ALLOWED_COMMUNITY_ROLES: readonly string[] = [
      'community_owner',
      'admin',
      'moderator',
      'reviewer',
      'task_manager',
      'member'
    ];
    if (!ALLOWED_COMMUNITY_ROLES.includes(String(role || ''))) {
      throw new Error(`Invalid community role: ${String(role || '')}`);
    }
    const db = getDatabase();
    const userExists = (db.users || []).some(u => u.id === userId);
    if (!userExists) {
      throw new Error(`Cannot assign role: user ${userId} not found`);
    }
    const nowIso = new Date().toISOString();
    let membership = db.memberships.find(m => m.communityId === communityId && m.userId === userId);
    if (!membership) {
      membership = {
        id: `mem_${Date.now()}_${userId}`,
        userId,
        communityId,
        role,
        status: 'verified',
        verificationMethod: 'manual',
        verifiedAt: nowIso,
        lastVerifiedAt: nowIso,
        joinedAt: nowIso,
        onboardingStatus: 'first_action_completed',
        moderationStatus: 'active'
      };
      db.memberships.push(membership);
    } else {
      membership.role = role;
      if (!membership.status) membership.status = 'verified';
    }
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId,
      actorId,
      action: 'role_updated',
      details: `Updated role for user ${userId} to ${role}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return membership;
  },

  setMembershipStatus: (input: {
    communityId: string;
    userId: string;
    status: MembershipStatus;
    actorId: string;
    reason?: string;
    verificationMethod?: VerificationMethod;
  }) => {
    const db = getDatabase();
    const nowIso = new Date().toISOString();
    const mem = db.memberships.find(m => m.communityId === input.communityId && m.userId === input.userId);
    if (!mem) return null;
    mem.status = input.status;
    mem.lastVerifiedAt = nowIso;
    if (input.verificationMethod) mem.verificationMethod = input.verificationMethod;
    if (input.status === 'verified') {
      mem.verifiedAt = mem.verifiedAt || nowIso;
      mem.revokedAt = undefined;
      mem.revocationReason = undefined;
      mem.moderationStatus = 'active';
    } else if (input.status === 'suspended') {
      mem.moderationStatus = 'suspended';
      mem.revokedAt = nowIso;
      mem.revocationReason = input.reason || 'Suspended by community governance';
    } else {
      mem.revokedAt = input.status === 'pending' ? undefined : nowIso;
      mem.revocationReason = input.reason || `Status changed to ${input.status}`;
    }
    if (db.externalMemberships) {
      for (const em of db.externalMemberships) {
        if (em.communityId === input.communityId && em.userId === input.userId) {
          em.status = input.status;
          em.lastVerifiedAt = nowIso;
        }
      }
    }
    db.auditLogs.unshift({
      id: `aud_mstat_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.actorId,
      action: `membership_${input.status}`,
      details: `Set membership status for ${input.userId} to ${input.status}${input.reason ? `: ${input.reason}` : ''}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return mem;
  },

  updateCommunityConfig: (communityId: string, updates: Partial<Community>) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return null;
    const isSafeHttpUrl = (val: string) => {
      try {
        const parsed = new URL(val);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
      } catch {
        return false;
      }
    };
    if (typeof updates.name === 'string' && updates.name.trim()) {
      comm.name = updates.name.trim().slice(0, 100);
    }
    if (typeof updates.description === 'string') {
      comm.description = updates.description.trim().slice(0, 1000);
    }
    if (typeof updates.category === 'string' && updates.category.trim()) {
      comm.category = updates.category.trim().slice(0, 80);
    }
    if (typeof updates.welcomeMessage === 'string') {
      comm.welcomeMessage = updates.welcomeMessage.trim().slice(0, 1000);
    }
    if (typeof updates.slug === 'string' && /^[a-z0-9-]{2,64}$/.test(updates.slug.trim().toLowerCase())) {
      const nextSlug = updates.slug.trim().toLowerCase();
      if (!db.communities.some(c => c.id !== communityId && c.slug === nextSlug)) {
        comm.slug = nextSlug;
      }
    }
    if (typeof updates.avatar === 'string' && updates.avatar.trim() && isSafeHttpUrl(updates.avatar.trim())) {
      comm.avatar = updates.avatar.trim();
    }
    if (typeof updates.coverImage === 'string' && updates.coverImage.trim() && isSafeHttpUrl(updates.coverImage.trim())) {
      comm.coverImage = updates.coverImage.trim();
    }
    if (Array.isArray(updates.rules)) {
      comm.rules = updates.rules.map(r => String(r || '').trim()).filter(Boolean).slice(0, 20);
    }
    if (updates.settings && typeof updates.settings === 'object' && !Array.isArray(updates.settings)) {
      comm.settings = {
        ...comm.settings,
        ...(typeof updates.settings.autoAnnounceVerifiedOutcomes === 'boolean'
          ? { autoAnnounceVerifiedOutcomes: updates.settings.autoAnnounceVerifiedOutcomes }
          : {}),
        ...(typeof updates.settings.requireInviteCode === 'boolean'
          ? { requireInviteCode: updates.settings.requireInviteCode }
          : {}),
        ...(typeof updates.settings.minPeerReviews === 'number' && Number.isFinite(updates.settings.minPeerReviews)
          ? { minPeerReviews: Math.max(1, Math.min(5, Math.floor(updates.settings.minPeerReviews))) }
          : {})
      };
    }
    if (Array.isArray(updates.contributionCategories) && updates.contributionCategories.length > 0) {
      comm.contributionCategories = updates.contributionCategories
        .filter(cat => cat && typeof cat.name === 'string' && cat.name.trim())
        .slice(0, 15);
    }
    if (updates.branding && typeof updates.branding === 'object' && !Array.isArray(updates.branding)) {
      comm.branding = {
        ...comm.branding,
        ...(typeof updates.branding.accentColor === 'string' ? { accentColor: updates.branding.accentColor.trim().slice(0, 32) } : {}),
        ...(typeof updates.branding.customHeaderText === 'string' ? { customHeaderText: updates.branding.customHeaderText.trim().slice(0, 160) } : {}),
        ...(typeof updates.branding.logoUrl === 'string' && (!updates.branding.logoUrl.trim() || isSafeHttpUrl(updates.branding.logoUrl.trim()))
          ? { logoUrl: updates.branding.logoUrl.trim() }
          : {}),
        ...(typeof updates.branding.hidePoweredByBadge === 'boolean' ? { hidePoweredByBadge: updates.branding.hidePoweredByBadge } : {})
      };
    }
    saveDatabase(db);
    return comm;
  },

  // Direct Community Connection Challenges (Telegram / Discord)
  createGroupConnectionChallenge: (communityId: string, createdBy: string, platform: 'discord' | 'telegram') => {
    const db = getDatabase();
    if (!db.groupConnectionChallenges) db.groupConnectionChallenges = [];
    const randomHex = Math.random().toString(36).substring(2, 6).toUpperCase();
    const prefix = platform === 'telegram' ? 'TG' : 'DC';
    const code = `CONNECT-${prefix}-${randomHex}`;
    const challenge: GroupConnectionChallenge = {
      id: `gchl_${Date.now()}`,
      code,
      communityId,
      createdBy,
      platform,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      isUsed: false
    };
    db.groupConnectionChallenges.unshift(challenge);
    saveDatabase(db);
    return challenge;
  },

  verifyTelegramGroupConnection: (code: string, chatId: string, groupTitle: string, senderId: string, senderUsername: string) => {
    if (!code || typeof code !== 'string' || !code.trim()) {
      return { success: false, message: 'Telegram connection challenge code is required' };
    }
    if (!chatId || !String(chatId).trim()) {
      return { success: false, message: 'Telegram chatId is required' };
    }
    const db = getDatabase();
    if (!db.groupConnectionChallenges) return { success: false, message: 'No active connection challenges' };
    const now = new Date().toISOString();
    const challenge = db.groupConnectionChallenges.find(
      c => c.code.trim().toUpperCase() === code.trim().toUpperCase() && !c.isUsed && c.expiresAt > now && c.platform === 'telegram'
    );
    if (!challenge) {
      return { success: false, message: 'Invalid or expired connection challenge code' };
    }
    const comm = db.communities.find(c => c.id === challenge.communityId);
    if (!comm) {
      return { success: false, message: 'Associated community not found' };
    }

    const cleanChatId = String(chatId).trim();
    const conflictComm = db.communities.find(
      c =>
        c.id !== comm.id &&
        ((c.telegramConfig?.connected && c.telegramConfig.groupId === cleanChatId) ||
          (c.connectedTelegramGroups || []).some(g => g.groupId === cleanChatId))
    ) || (() => {
      const conn = (db.communityConnections || []).find(
        cc => cc.platform === 'telegram' && cc.externalChatId === cleanChatId && cc.communityId !== comm.id && cc.connectionStatus !== 'disconnected'
      );
      return conn ? db.communities.find(c => c.id === conn.communityId) : undefined;
    })();
    if (conflictComm) {
      return {
        success: false,
        conflict: true,
        message: `Telegram group (${cleanChatId}) is already linked to another community ("${conflictComm.name}"). Disconnect it there before re-binding.`
      };
    }

    challenge.isUsed = true;
    comm.telegramConfig = {
      connected: true,
      groupId: cleanChatId,
      groupTitle: groupTitle || 'Verified Telegram Community',
      status: 'connected_and_verified',
      botMembership: true,
      botIsAdmin: true,
      webhookActive: true,
      lastChecked: now
    };

    if (!comm.connectedTelegramGroups) comm.connectedTelegramGroups = [];
    if (!comm.connectedTelegramGroups.find(g => g.groupId === cleanChatId)) {
      comm.connectedTelegramGroups.push({
        groupId: cleanChatId,
        groupTitle: groupTitle || 'Verified Telegram Community',
        status: 'connected_and_verified',
        connectedAt: now
      });
    }

    if (!db.communityConnections) db.communityConnections = [];
    const existingConn = db.communityConnections.find(
      cc => cc.platform === 'telegram' && cc.externalChatId === cleanChatId
    );
    if (existingConn) {
      existingConn.communityId = comm.id;
      existingConn.externalChatName = groupTitle || 'Verified Telegram Community';
      existingConn.connectionStatus = 'connected_and_verified';
      existingConn.botInstalled = true;
      existingConn.permissionsVerified = true;
      existingConn.connectedBy = challenge.createdBy || senderId;
      existingConn.lastVerifiedAt = now;
    } else {
      db.communityConnections.push({
        id: `cc_tg_${cleanChatId}`,
        communityId: comm.id,
        platform: 'telegram',
        externalChatId: cleanChatId,
        externalChatName: groupTitle || 'Verified Telegram Community',
        connectionStatus: 'connected_and_verified',
        botInstalled: true,
        permissionsVerified: true,
        connectedBy: challenge.createdBy || senderId,
        connectedAt: now,
        lastVerifiedAt: now
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: comm.id,
      actorId: challenge.createdBy || senderId,
      action: 'telegram_group_connected',
      details: `Connected Telegram group "${groupTitle}" (ID: ${cleanChatId}) by @${senderUsername} via challenge code`,
      timestamp: now
    });

    saveDatabase(db);
    return { success: true, community: comm };
  },

  connectDiscordGuild: (
    communityId: string,
    serverId: string,
    serverName: string,
    channelId?: string,
    permissions?: string[],
    connectedBy?: string
  ) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return { success: false, message: 'Community not found' };
    const now = new Date().toISOString();
    const cleanServerId = String(serverId).trim();

    const conflictComm = db.communities.find(
      c =>
        c.id !== communityId &&
        ((c.discordConfig?.connected && c.discordConfig.serverId === cleanServerId) ||
          (c.connectedDiscordServers || []).some(s => s.serverId === cleanServerId))
    ) || (() => {
      const conn = (db.communityConnections || []).find(
        cc => cc.platform === 'discord' && cc.externalChatId === cleanServerId && cc.communityId !== communityId && cc.connectionStatus !== 'disconnected'
      );
      return conn ? db.communities.find(c => c.id === conn.communityId) : undefined;
    })();
    if (conflictComm) {
      return {
        success: false,
        conflict: true,
        message: `Discord server (${cleanServerId}) is already linked to another community ("${conflictComm.name}"). Disconnect it there before re-binding.`
      };
    }

    comm.discordConfig = {
      connected: true,
      serverId: cleanServerId,
      serverName: serverName || 'Verified Discord Guild',
      channelId: channelId || 'default',
      status: 'connected_and_verified',
      botPresence: true,
      permissions: permissions || ['View Channels', 'Send Messages', 'Embed Links', 'Slash Commands', 'Manage Messages'],
      slashCommandsRegistered: 10,
      lastChecked: now
    };

    if (!comm.connectedDiscordServers) comm.connectedDiscordServers = [];
    if (!comm.connectedDiscordServers.find(s => s.serverId === cleanServerId)) {
      comm.connectedDiscordServers.push({
        serverId: cleanServerId,
        serverName: serverName || 'Verified Discord Guild',
        channelId,
        status: 'connected_and_verified',
        connectedAt: now
      });
    }

    if (!db.communityConnections) db.communityConnections = [];
    const existingConn = db.communityConnections.find(
      cc => cc.platform === 'discord' && cc.externalChatId === cleanServerId
    );
    if (existingConn) {
      existingConn.communityId = comm.id;
      existingConn.externalChatName = serverName || 'Verified Discord Guild';
      existingConn.connectionStatus = 'connected_and_verified';
      existingConn.botInstalled = true;
      existingConn.permissionsVerified = true;
      existingConn.connectedBy = connectedBy || comm.ownerId;
      existingConn.lastVerifiedAt = now;
    } else {
      db.communityConnections.push({
        id: `cc_dc_${cleanServerId}`,
        communityId: comm.id,
        platform: 'discord',
        externalChatId: cleanServerId,
        externalChatName: serverName || 'Verified Discord Guild',
        connectionStatus: 'connected_and_verified',
        botInstalled: true,
        permissionsVerified: true,
        connectedBy: connectedBy || comm.ownerId,
        connectedAt: now,
        lastVerifiedAt: now
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: comm.id,
      actorId: connectedBy || comm.ownerId,
      action: 'discord_server_connected',
      details: `Connected Discord server "${serverName}" (ID: ${cleanServerId}) with verified bot presence`,
      timestamp: now
    });

    saveDatabase(db);
    return { success: true, community: comm };
  },

  connectTelegramGroup: (
    communityId: string,
    groupId: string,
    groupTitle: string,
    connectedBy?: string,
    options?: { botIsAdmin?: boolean; permissions?: string[] }
  ) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return { success: false, message: 'Community not found' };
    const now = new Date().toISOString();
    const cleanGroupId = String(groupId || '').trim();
    if (!cleanGroupId) return { success: false, message: 'Telegram group ID is required' };

    const conflictComm =
      db.communities.find(
        c =>
          c.id !== communityId &&
          ((c.telegramConfig?.connected && c.telegramConfig.groupId === cleanGroupId) ||
            (c.connectedTelegramGroups || []).some(g => g.groupId === cleanGroupId))
      ) ||
      (() => {
        const conn = (db.communityConnections || []).find(
          cc =>
            cc.platform === 'telegram' &&
            cc.externalChatId === cleanGroupId &&
            cc.communityId !== communityId &&
            cc.connectionStatus !== 'disconnected'
        );
        return conn ? db.communities.find(c => c.id === conn.communityId) : undefined;
      })();

    if (conflictComm) {
      return {
        success: false,
        conflict: true,
        message: `Telegram group (${cleanGroupId}) is already linked to another community ("${conflictComm.name}").`
      };
    }

    const botIsAdmin = options?.botIsAdmin !== false;
    comm.telegramConfig = {
      ...(comm.telegramConfig || {}),
      connected: true,
      groupId: cleanGroupId,
      groupTitle: groupTitle || `Telegram Group (${cleanGroupId})`,
      botMembership: true,
      botIsAdmin,
      permissions: options?.permissions || (botIsAdmin ? ['can_delete_messages', 'can_pin_messages'] : []),
      status: botIsAdmin ? 'connected_and_verified' : 'connected_with_restricted_permissions',
      lastChecked: now
    };

    if (!comm.connectedTelegramGroups) comm.connectedTelegramGroups = [];
    const existingEntry = comm.connectedTelegramGroups.find(g => g.groupId === cleanGroupId);
    if (!existingEntry) {
      comm.connectedTelegramGroups.push({
        groupId: cleanGroupId,
        groupTitle: groupTitle || `Telegram Group (${cleanGroupId})`,
        status: botIsAdmin ? 'connected_and_verified' : 'connected_with_restricted_permissions',
        connectedAt: now
      });
    } else {
      existingEntry.groupTitle = groupTitle || existingEntry.groupTitle;
      existingEntry.status = botIsAdmin ? 'connected_and_verified' : 'connected_with_restricted_permissions';
    }

    if (!db.communityConnections) db.communityConnections = [];
    const existingConn = db.communityConnections.find(
      cc => cc.platform === 'telegram' && cc.externalChatId === cleanGroupId
    );
    if (existingConn) {
      existingConn.communityId = comm.id;
      existingConn.externalChatName = groupTitle || `Telegram Group (${cleanGroupId})`;
      existingConn.externalChatTitle = groupTitle || `Telegram Group (${cleanGroupId})`;
      existingConn.connectionStatus = botIsAdmin ? 'connected_and_verified' : 'connected_with_restricted_permissions';
      existingConn.botInstalled = true;
      existingConn.permissionsVerified = botIsAdmin;
      existingConn.connectedBy = connectedBy || comm.ownerId;
      existingConn.lastVerifiedAt = now;
    } else {
      db.communityConnections.push({
        id: `cc_tg_${cleanGroupId}`,
        communityId: comm.id,
        platform: 'telegram',
        externalChatId: cleanGroupId,
        externalChatName: groupTitle || `Telegram Group (${cleanGroupId})`,
        externalChatTitle: groupTitle || `Telegram Group (${cleanGroupId})`,
        connectionStatus: botIsAdmin ? 'connected_and_verified' : 'connected_with_restricted_permissions',
        botInstalled: true,
        permissionsVerified: botIsAdmin,
        connectedBy: connectedBy || comm.ownerId,
        connectedAt: now,
        lastVerifiedAt: now
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: comm.id,
      actorId: connectedBy || comm.ownerId,
      action: 'telegram_group_connected',
      details: `Connected Telegram group "${groupTitle}" (ID: ${cleanGroupId})`,
      timestamp: now
    });

    saveDatabase(db);
    return { success: true, community: comm };
  },

  disconnectPlatform: (communityId: string, platform: 'discord' | 'telegram', serverOrGroupId?: string) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return { success: false, message: 'Community not found' };
    const now = new Date().toISOString();
    const removedIds: string[] = [];

    if (platform === 'discord') {
      const targetId = serverOrGroupId || comm.discordConfig?.serverId;
      if (targetId) removedIds.push(targetId);
      if (comm.connectedDiscordServers) {
        if (!targetId) removedIds.push(...comm.connectedDiscordServers.map(s => s.serverId));
        comm.connectedDiscordServers = targetId
          ? comm.connectedDiscordServers.filter(s => s.serverId !== targetId)
          : [];
      }
      const nextServer = comm.connectedDiscordServers?.[0];
      comm.discordConfig = nextServer
        ? {
            connected: true,
            serverId: nextServer.serverId,
            serverName: nextServer.serverName,
            channelId: nextServer.channelId,
            status: 'connected',
            lastChecked: now
          }
        : {
            connected: false,
            serverId: '',
            serverName: '',
            channelId: '',
            status: 'disconnected',
            lastChecked: now
          };
    } else {
      const targetId = serverOrGroupId || comm.telegramConfig?.groupId;
      if (targetId) removedIds.push(targetId);
      if (comm.connectedTelegramGroups) {
        if (!targetId) removedIds.push(...comm.connectedTelegramGroups.map(g => g.groupId));
        comm.connectedTelegramGroups = targetId
          ? comm.connectedTelegramGroups.filter(g => g.groupId !== targetId)
          : [];
      }
      const nextGroup = comm.connectedTelegramGroups?.[0];
      comm.telegramConfig = nextGroup
        ? {
            connected: true,
            groupId: nextGroup.groupId,
            groupTitle: nextGroup.groupTitle,
            status: 'connected',
            lastChecked: now
          }
        : {
            connected: false,
            groupId: '',
            groupTitle: '',
            channelId: '',
            status: 'disconnected',
            lastChecked: now
          };
    }

    if (db.communityConnections && removedIds.length > 0) {
      db.communityConnections = db.communityConnections.filter(
        cc => !(cc.communityId === communityId && cc.platform === platform && removedIds.includes(cc.externalChatId))
      );
      if (isSupabaseConfigured()) {
        for (const remId of removedIds) {
          const p = deleteCommunityConnectionFromSupabase(platform, remId)
            .then((res) => {
              if (!res.ok) console.warn('[disconnectPlatform] remote delete failed:', platform, remId, res.error);
            })
            .catch((err) => {
              console.warn('[disconnectPlatform] remote delete threw:', platform, remId, err?.message || err);
            });
          const cfCtx = getCloudflareExecutionContext();
          if (cfCtx?.waitUntil) cfCtx.waitUntil(p);
        }
      }
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: comm.id,
      actorId: comm.ownerId,
      action: `${platform}_disconnected`,
      details: `Disconnected ${platform} integration for community "${comm.name}"`,
      timestamp: now
    });

    saveDatabase(db);
    return { success: true, community: comm };
  },

  saveMenuMessage: (communityId: string, platform: 'discord' | 'telegram', messageId: string, channelId?: string) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return { success: false, message: 'Community not found' };

    if (platform === 'discord') {
      comm.discordConfig.menuMessageId = messageId;
      if (channelId) comm.discordConfig.channelId = channelId;
    } else {
      comm.telegramConfig.menuMessageId = messageId;
      if (channelId) comm.telegramConfig.channelId = channelId;
    }
    saveDatabase(db);
    return { success: true, community: comm };
  },

  // --- Announcements & Cross-Platform Broadcasts ---
  getAnnouncements: (communityId?: string) => {
    const db = getDatabase();
    const list = db.announcements || [];
    if (!communityId || communityId === 'all') return list;
    return list.filter(a => a.communityId === communityId);
  },

  createAnnouncement: async (
    input: {
      communityId: string;
      scopeKey?: string;
      authorId: string;
      title: string;
      message: string;
      category?: CommunityAnnouncement['category'];
      pinned?: boolean;
      channels?: { inApp?: boolean; discord?: boolean; telegram?: boolean };
    },
    explicitEnv?: CloudflareEnv
  ) => {
    const db = getDatabase();
    if (!db.announcements) db.announcements = [];
    const comm = db.communities.find(c => c.id === input.communityId);
    const env = getRuntimeEnv(explicitEnv);

    const scopedDiscordId = input.scopeKey?.startsWith('discord:') ? input.scopeKey.slice('discord:'.length).trim() : null;
    const scopedTelegramId = input.scopeKey?.startsWith('telegram:') ? input.scopeKey.slice('telegram:'.length).trim() : null;

    const channels = {
      inApp: input.channels?.inApp ?? true,
      discord: scopedTelegramId ? false : Boolean(input.channels?.discord),
      telegram: scopedDiscordId ? false : Boolean(input.channels?.telegram)
    };

    const deliveryStatus: CommunityAnnouncement['deliveryStatus'] = {
      inApp: channels.inApp ? 'sent' : 'skipped_not_configured',
      discord: 'skipped_not_configured',
      telegram: 'skipped_not_configured'
    };

    const { isExternalConnectionPausedForCommunity } = await import('../services/subscriptionService');

    // Real Discord broadcast across active non-paused connected servers (scoped strictly when scopeKey is set)
    if (channels.discord) {
      const dcToken = env.DISCORD_BOT_TOKEN?.trim();
      const dcBase = (env.DISCORD_API_BASE_URL || 'https://discord.com/api/v10').replace(/\/$/, '');
      const dcTargets = new Map<string, string>();
      if (comm?.discordConfig?.serverId) {
        const ch = (comm.discordConfig.announcementsChannelId || comm.discordConfig.channelId || '').trim();
        if (ch && /^\d{17,20}$/.test(ch)) dcTargets.set(comm.discordConfig.serverId, ch);
      }
      for (const srv of comm?.connectedDiscordServers || []) {
        if (srv.status !== 'disconnected') {
          const ch = (srv.channelId || comm?.discordConfig?.announcementsChannelId || comm?.discordConfig?.channelId || '').trim();
          if (ch && /^\d{17,20}$/.test(ch) && !dcTargets.has(srv.serverId)) {
            dcTargets.set(srv.serverId, ch);
          }
        }
      }
      if (scopedDiscordId) {
        for (const key of Array.from(dcTargets.keys())) {
          if (key !== scopedDiscordId) dcTargets.delete(key);
        }
      }
      if (dcToken && dcTargets.size > 0) {
        let anySent = false;
        let lastErr = '';
        for (const [serverId, dcChannelId] of dcTargets.entries()) {
          if (isExternalConnectionPausedForCommunity(input.communityId, 'discord', serverId)) continue;
          try {
            const dcRes = await fetch(`${dcBase}/channels/${dcChannelId}/messages`, {
              method: 'POST',
              headers: {
                Authorization: `Bot ${dcToken}`,
                'Content-Type': 'application/json',
                'User-Agent': 'CommunityOS/1.0'
              },
              body: JSON.stringify({
                embeds: [
                  {
                    title: `📢 ${input.title}`,
                    description: input.message,
                    color: input.category === 'urgent' ? 0xef4444 : 0x6366f1,
                    footer: { text: `${comm?.name || 'Community OS'} · Announcement` },
                    timestamp: new Date().toISOString()
                  }
                ]
              })
            });
            if (dcRes.ok) {
              anySent = true;
            } else {
              const errJson = ((await dcRes.json().catch(() => ({}))) || {}) as any;
              lastErr = errJson.message || `HTTP ${dcRes.status}`;
            }
          } catch (err: any) {
            lastErr = err?.message || 'Discord network error';
          }
        }
        if (anySent) {
          deliveryStatus.discord = 'sent';
        } else if (lastErr) {
          deliveryStatus.discord = 'error';
          deliveryStatus.discordError = lastErr;
        }
      }
    }

    // Real Telegram broadcast across all active non-paused connected groups (honoring announcementsTopicId)
    if (channels.telegram) {
      const tgToken = env.TELEGRAM_BOT_TOKEN?.trim();
      const tgBase = (env.TELEGRAM_API_BASE_URL || 'https://api.telegram.org').replace(/\/$/, '');
      const tgGroupIds = new Set<string>();
      if (comm?.telegramConfig?.groupId?.trim()) tgGroupIds.add(comm.telegramConfig.groupId.trim());
      for (const grp of comm?.connectedTelegramGroups || []) {
        if (grp.status !== 'disconnected' && grp.groupId?.trim()) tgGroupIds.add(grp.groupId.trim());
      }
      if (scopedTelegramId) {
        for (const key of Array.from(tgGroupIds)) {
          if (key !== scopedTelegramId) tgGroupIds.delete(key);
        }
      }
      if (tgToken && tgGroupIds.size > 0) {
        const escapeTgHtml = (val: string) =>
          String(val)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;');
        let anySent = false;
        let lastErr = '';
        for (const tgGroupId of tgGroupIds) {
          if (!/^-?\d+$/.test(tgGroupId)) continue;
          if (isExternalConnectionPausedForCommunity(input.communityId, 'telegram', tgGroupId)) continue;
          const topicId =
            comm?.telegramConfig?.groupId === tgGroupId && comm?.telegramConfig?.announcementsTopicId
              ? comm.telegramConfig.announcementsTopicId
              : undefined;
          try {
            const tgRes = await fetch(`${tgBase}/bot${tgToken}/sendMessage`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                chat_id: tgGroupId,
                ...(topicId ? { message_thread_id: topicId } : {}),
                text: `📢 <b>${escapeTgHtml(input.title)}</b>\n\n${escapeTgHtml(input.message)}`,
                parse_mode: 'HTML'
              })
            });
            const tgJson = (await tgRes.json().catch(() => ({}))) as any;
            if (tgRes.ok && tgJson.ok) {
              anySent = true;
            } else {
              lastErr = tgJson.description || `HTTP ${tgRes.status}`;
            }
          } catch (err: any) {
            lastErr = err?.message || 'Telegram network error';
          }
        }
        if (anySent) {
          deliveryStatus.telegram = 'sent';
        } else if (lastErr) {
          deliveryStatus.telegram = 'error';
          deliveryStatus.telegramError = lastErr;
        }
      }
    }

    const announcement: CommunityAnnouncement = {
      id: `ann_${Date.now()}`,
      communityId: input.communityId,
      authorId: input.authorId,
      title: input.title.trim(),
      message: input.message.trim(),
      category: input.category || 'update',
      pinned: Boolean(input.pinned),
      channels,
      deliveryStatus,
      createdAt: new Date().toISOString()
    };

    db.announcements.unshift(announcement);

    // Push in-app notification to all active community members
    if (channels.inApp) {
      const memberIds = Array.from(
        new Set(
          db.memberships
            .filter(m => m.communityId === input.communityId && isMembershipActive(m))
            .map(m => m.userId)
        )
      );
      if (comm?.ownerId && !memberIds.includes(comm.ownerId)) {
        memberIds.push(comm.ownerId);
      }
      memberIds.forEach((uid, idx) => {
        db.notifications.unshift({
          id: `ntf_ann_${Date.now()}_${idx}`,
          userId: uid,
          communityId: input.communityId,
          title: `Announcement: ${announcement.title}`,
          message: announcement.message,
          linkUrl: '/?tab=hub',
          type: 'event',
          read: uid === input.authorId,
          channelAttempts: {
            inApp: true,
            discord: deliveryStatus.discord === 'sent',
            telegram: deliveryStatus.telegram === 'sent'
          },
          createdAt: announcement.createdAt
        });
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.authorId,
      action: 'announcement_published',
      details: `Published announcement "${announcement.title}" (Discord: ${deliveryStatus.discord}, Telegram: ${deliveryStatus.telegram})`,
      timestamp: announcement.createdAt
    });

    saveDatabase(db);
    return announcement;
  },

  toggleAnnouncementPin: (announcementId: string) => {
    const db = getDatabase();
    const ann = (db.announcements || []).find(a => a.id === announcementId);
    if (!ann) return null;
    ann.pinned = !ann.pinned;
    saveDatabase(db);
    return ann;
  },

  // --- Invite Codes ---
  getInviteCodes: (communityId?: string) => {
    const db = getDatabase();
    const codes = db.inviteCodes || [];
    if (!communityId || communityId === 'all') return codes;
    return codes.filter(c => c.communityId === communityId);
  },

  createInviteCode: (input: {
    communityId: string;
    createdBy: string;
    roleAssigned?: UserRole;
    maxUses?: number;
    expiresInDays?: number;
    requireGroupVerification?: boolean;
  }) => {
    const db = getDatabase();
    if (!db.inviteCodes) db.inviteCodes = [];
    const comm = db.communities.find(c => c.id === input.communityId);
    const prefix = (comm?.slug || 'COMM').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase();
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    const code = `${prefix}-${rand}`;
    const now = Date.now();
    const safeInviteRoles: UserRole[] = [
      'member',
      'expert',
      'event_organizer',
      'task_manager',
      'reviewer',
      'moderator',
      'admin'
    ];
    const assignedRole: UserRole =
      input.roleAssigned && safeInviteRoles.includes(input.roleAssigned) ? input.roleAssigned : 'member';
    const invite: CommunityInviteCode = {
      id: `inv_${now}`,
      communityId: input.communityId,
      code,
      createdBy: input.createdBy,
      roleAssigned: assignedRole,
      maxUses: Math.max(1, Number(input.maxUses || 25)),
      usesCount: 0,
      expiresAt: input.expiresInDays ? new Date(now + input.expiresInDays * 86400000).toISOString() : undefined,
      requireGroupVerification: Boolean(input.requireGroupVerification),
      isRevoked: false,
      createdAt: new Date(now).toISOString()
    };
    db.inviteCodes.unshift(invite);
    db.auditLogs.unshift({
      id: `aud_${now}`,
      communityId: input.communityId,
      actorId: input.createdBy,
      action: 'invite_code_created',
      details: `Generated invite code ${code} (${invite.roleAssigned}, max ${invite.maxUses} uses${invite.requireGroupVerification ? ', group verification required' : ''})`,
      timestamp: invite.createdAt
    });
    saveDatabase(db);
    return invite;
  },

  validateInviteCode: (code: string) => {
    const db = getDatabase();
    const normalized = code.trim().toUpperCase();
    if (!normalized) {
      return { valid: false as const, reason: 'missing', error: 'Invite code is required.' };
    }
    const invite = (db.inviteCodes || []).find(i => i.code.toUpperCase() === normalized);
    if (!invite) {
      return { valid: false as const, reason: 'not_found', error: 'Invite code not found.' };
    }
    const community = db.communities.find(c => c.id === invite.communityId) || null;
    if (invite.isRevoked) {
      return { valid: false as const, reason: 'revoked', error: 'Invite code has been revoked.', invite, community };
    }
    if (invite.expiresAt && invite.expiresAt < new Date().toISOString()) {
      return { valid: false as const, reason: 'expired', error: 'Invite code has expired.', invite, community };
    }
    if (invite.usesCount >= invite.maxUses) {
      return { valid: false as const, reason: 'exhausted', error: 'Invite code has reached its maximum uses.', invite, community };
    }
    return { valid: true as const, invite, community };
  },

  revokeInviteCode: (inviteId: string) => {
    const db = getDatabase();
    const invite = (db.inviteCodes || []).find(i => i.id === inviteId);
    if (!invite) return null;
    invite.isRevoked = true;
    saveDatabase(db);
    return invite;
  },

  redeemInviteCode: (
    code: string,
    userId: string,
    verifiedExternal?: {
      platform?: 'telegram' | 'discord' | 'web';
      externalUserId?: string;
      externalChatId?: string;
    }
  ) => {
    const db = getDatabase();
    const normalized = code.trim().toUpperCase();
    const invite = (db.inviteCodes || []).find(i => i.code.toUpperCase() === normalized);
    if (!invite) return { success: false, error: 'Invite code not found.' };
    if (invite.isRevoked) return { success: false, error: 'Invite code has been revoked.' };
    if (invite.expiresAt && invite.expiresAt < new Date().toISOString()) {
      return { success: false, error: 'Invite code has expired.' };
    }
    if (invite.usesCount >= invite.maxUses) {
      return { success: false, error: 'Invite code has reached its maximum uses.' };
    }

    const nowIso = new Date().toISOString();
    let mem = db.memberships.find(m => m.communityId === invite.communityId && m.userId === userId);
    if (!mem) {
      mem = {
        id: `mem_${Date.now()}_${userId}`,
        userId,
        communityId: invite.communityId,
        role: invite.roleAssigned || 'member',
        status: 'verified',
        verificationMethod: 'invite_code',
        platform: verifiedExternal?.platform || 'web',
        externalUserId: verifiedExternal?.externalUserId,
        externalChatId: verifiedExternal?.externalChatId,
        verifiedAt: nowIso,
        lastVerifiedAt: nowIso,
        joinedAt: nowIso,
        onboardingStatus: 'first_action_completed',
        moderationStatus: 'active'
      };
      db.memberships.push(mem);
    } else {
      if (mem.moderationStatus === 'suspended' || mem.status === 'removed' || mem.status === 'suspended') {
        return { success: false, error: 'Your membership in this community was suspended or removed by an administrator.' };
      }
      mem.status = 'verified';
      mem.verificationMethod = 'invite_code';
      if (verifiedExternal?.platform) mem.platform = verifiedExternal.platform;
      if (verifiedExternal?.externalUserId) mem.externalUserId = verifiedExternal.externalUserId;
      if (verifiedExternal?.externalChatId) mem.externalChatId = verifiedExternal.externalChatId;
      mem.verifiedAt = mem.verifiedAt || nowIso;
      mem.lastVerifiedAt = nowIso;
      mem.revokedAt = undefined;
      mem.revocationReason = undefined;
      if (invite.roleAssigned && invite.roleAssigned !== 'member') {
        mem.role = invite.roleAssigned;
      }
    }

    invite.usesCount += 1;
    const comm = db.communities.find(c => c.id === invite.communityId);

    db.notifications.unshift({
      id: `ntf_inv_${Date.now()}`,
      userId,
      communityId: invite.communityId,
      title: `Joined ${comm?.name || 'Community'} via Invite`,
      message: comm?.welcomeMessage || `Welcome! Your membership role is ${mem.role}.`,
      linkUrl: '/?tab=hub',
      type: 'event',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: invite.communityId,
      actorId: userId,
      action: 'invite_redeemed',
      details: `User ${userId} redeemed invite code ${invite.code} (role: ${mem.role})`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return { success: true, membership: mem, community: comm };
  },

  // --- Member Moderation ---
  moderateMember: (input: {
    communityId: string;
    targetUserId: string;
    actorId: string;
    action: ModerationAction['action'];
    reason: string;
  }) => {
    const db = getDatabase();
    if (!db.moderationActions) db.moderationActions = [];
    let mem = db.memberships.find(m => m.communityId === input.communityId && m.userId === input.targetUserId);
    const nowIso = new Date().toISOString();

    if (input.action === 'remove') {
      // Preserve historical contribution/outcome links while revoking active access
      if (mem) {
        mem.status = 'removed';
        mem.revokedAt = nowIso;
        mem.revocationReason = input.reason || 'Removed by administrator';
      }
      if (db.externalMemberships) {
        for (const em of db.externalMemberships) {
          if (em.communityId === input.communityId && em.userId === input.targetUserId) {
            em.status = 'removed';
            em.lastVerifiedAt = nowIso;
          }
        }
      }
    } else {
      if (!mem) {
        mem = {
          id: `mem_${Date.now()}_${input.targetUserId}`,
          userId: input.targetUserId,
          communityId: input.communityId,
          role: 'member',
          status: 'verified',
          verificationMethod: 'manual',
          verifiedAt: nowIso,
          lastVerifiedAt: nowIso,
          joinedAt: nowIso,
          onboardingStatus: 'first_action_completed',
          moderationStatus: 'active',
          warningsCount: 0
        };
        db.memberships.push(mem);
      }
      if (input.action === 'warn') {
        mem.moderationStatus = 'warned';
        mem.warningsCount = (mem.warningsCount || 0) + 1;
        mem.moderationNote = input.reason;
      } else if (input.action === 'suspend') {
        mem.moderationStatus = 'suspended';
        mem.status = 'suspended';
        mem.revokedAt = nowIso;
        mem.revocationReason = input.reason;
        mem.moderationNote = input.reason;
      } else if (input.action === 'reinstate') {
        mem.moderationStatus = 'active';
        mem.status = 'verified';
        mem.revokedAt = undefined;
        mem.revocationReason = undefined;
        mem.lastVerifiedAt = nowIso;
        mem.moderationNote = input.reason || 'Reinstated by administrator';
      }
    }

    const record: ModerationAction = {
      id: `mod_${Date.now()}`,
      communityId: input.communityId,
      targetUserId: input.targetUserId,
      actorId: input.actorId,
      action: input.action,
      reason: input.reason,
      createdAt: new Date().toISOString()
    };
    db.moderationActions.unshift(record);

    db.notifications.unshift({
      id: `ntf_mod_${Date.now()}`,
      userId: input.targetUserId,
      communityId: input.communityId,
      title: `Moderation Notice: ${input.action.toUpperCase()}`,
      message: input.reason || `Your membership status was updated (${input.action}).`,
      linkUrl: '/?tab=member',
      type: 'dispute',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: record.createdAt
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.actorId,
      action: `member_${input.action}`,
      details: `Moderation (${input.action}) applied to ${input.targetUserId}: ${input.reason}`,
      timestamp: record.createdAt
    });

    saveDatabase(db);
    return { actionRecord: record, membership: mem || null };
  },

  // --- Direct Task / Bounty Publisher, Claiming & Offer Decline ---
  createDirectTask: (input: {
    communityId: string;
    creatorId: string;
    title: string;
    description: string;
    expectedOutput?: string;
    acceptanceCriteria?: string;
    assigneeId?: string;
    deadline?: string;
    checklistItems?: string[];
    rewardRecognition?: string;
  }) => {
    const db = getDatabase();
    const now = Date.now();
    const checklist = (input.checklistItems || ['Complete main deliverable', 'Attach verifiable evidence URL'])
      .filter(s => s.trim().length > 0)
      .map((item, idx) => ({
        id: `chk_${now}_${idx}`,
        item: item.trim(),
        completed: false
      }));

    const task: PlanTask = {
      id: `tsk_${now}`,
      communityId: input.communityId,
      title: input.title.trim(),
      description: input.description.trim(),
      expectedOutput: input.expectedOutput?.trim() || 'Deliverable link & completion summary.',
      outputExpected: input.expectedOutput?.trim() || 'Deliverable link & completion summary.',
      acceptanceCriteria: input.acceptanceCriteria?.trim() || 'Verified by community reviewer.',
      assigneeId: input.assigneeId?.trim() || undefined,
      deadline: input.deadline || new Date(now + 7 * 86400000).toISOString(),
      status: input.assigneeId ? 'in_progress' : 'todo',
      checklist,
      evidenceIds: [],
      rewardRecognition: input.rewardRecognition?.trim() || 'Verified Outcome Badge',
      createdAt: new Date(now).toISOString()
    };
    db.tasks.unshift(task);

    if (task.assigneeId) {
      db.notifications.unshift({
        id: `ntf_tsk_${now}`,
        userId: task.assigneeId,
        communityId: input.communityId,
        title: `New Task Assigned: ${task.title}`,
        message: `You were assigned a deliverable due ${new Date(task.deadline).toLocaleDateString()}.`,
        linkUrl: '/?tab=tasks',
        type: 'task',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: task.createdAt
      });
    }

    db.auditLogs.unshift({
      id: `aud_${now}`,
      communityId: input.communityId,
      actorId: input.creatorId,
      action: 'task_created',
      details: `Created ${task.assigneeId ? 'assigned task' : 'open bounty'} "${task.title}"`,
      timestamp: task.createdAt
    });

    saveDatabase(db);
    return task;
  },

  claimTask: (taskId: string, userId: string) => {
    const db = getDatabase();
    const task = db.tasks.find(t => t.id === taskId);
    if (!task) return null;
    if (task.assigneeId && task.assigneeId !== userId) {
      return { error: 'Task is already assigned to another contributor.' };
    }
    task.assigneeId = userId;
    if (task.status === 'todo') task.status = 'in_progress';

    const existingCommitment = db.commitments.find(
      c => c.committedById === userId && c.agreedWhat.includes(task.title) && c.status === 'active'
    );
    if (!existingCommitment) {
      db.commitments.unshift({
        id: `com_${Date.now()}`,
        communityId: task.communityId,
        agreedWhat: `Deliver claimed bounty: "${task.title}"`,
        committedById: userId,
        expectingDeliveryId: db.communities.find(c => c.id === task.communityId)?.ownerId || 'usr_sarah',
        deadline: task.deadline,
        status: 'active',
        history: [{ timestamp: new Date().toISOString(), note: 'Member claimed open task bounty.', authorId: userId }],
        createdAt: new Date().toISOString()
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: task.communityId,
      actorId: userId,
      action: 'task_claimed',
      details: `User ${userId} claimed open task "${task.title}"`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return task;
  },

  declineOffer: (offerId: string, actorId: string, reason?: string) => {
    const db = getDatabase();
    const offer = db.offers.find(o => o.id === offerId);
    if (!offer) return null;
    offer.status = 'declined';

    db.notifications.unshift({
      id: `ntf_off_${Date.now()}`,
      userId: offer.memberId,
      communityId: offer.communityId,
      title: 'Offer Update',
      message: reason ? `Your assistance offer was declined: ${reason}` : 'Your assistance offer was declined by the community admin.',
      linkUrl: '/?tab=requests',
      type: 'offer',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: offer.communityId,
      actorId,
      action: 'offer_declined',
      details: `Declined offer ${offer.id} from ${offer.memberId}${reason ? `: ${reason}` : ''}`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return offer;
  },

  // --- Community Events & Attendance ---
  createEvent: (input: {
    communityId: string;
    title: string;
    description: string;
    date: string;
    location: string;
    creatorId: string;
  }) => {
    const db = getDatabase();
    const evt: CommunityEvent = {
      id: `evt_${Date.now()}`,
      communityId: input.communityId,
      title: input.title.trim(),
      description: input.description.trim(),
      date: input.date,
      location: input.location.trim(),
      rsvps: [{ userId: input.creatorId, timestamp: new Date().toISOString() }],
      confirmedAttendees: []
    };
    db.events.unshift(evt);

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.creatorId,
      action: 'event_created',
      details: `Scheduled event "${evt.title}" at ${evt.location}`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return evt;
  },

  rsvpEvent: (eventId: string, userId: string, desiredStatus?: 'going' | 'not_going') => {
    const db = getDatabase();
    const evt = db.events.find(e => e.id === eventId);
    if (!evt) return null;
    const exists = evt.rsvps.some(r => r.userId === userId);
    const shouldAttend = desiredStatus === 'going' ? true : desiredStatus === 'not_going' ? false : !exists;
    if (shouldAttend && !exists) {
      evt.rsvps.push({ userId, timestamp: new Date().toISOString() });
    } else if (!shouldAttend && exists) {
      evt.rsvps = evt.rsvps.filter(r => r.userId !== userId);
    }
    saveDatabase(db);
    return evt;
  },

  confirmEventAttendance: (eventId: string, userId: string, actorId: string, evidenceNote?: string) => {
    const db = getDatabase();
    const evt = db.events.find(e => e.id === eventId);
    if (!evt) return null;
    if (!evt.rsvps.some(r => r.userId === userId)) {
      evt.rsvps.push({ userId, timestamp: new Date().toISOString() });
    }
    if (!evt.confirmedAttendees.some(a => a.userId === userId)) {
      evt.confirmedAttendees.push({
        userId,
        confirmedAt: new Date().toISOString(),
        evidenceNote: evidenceNote || 'Checked in by organizer'
      });
    }
    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: evt.communityId,
      actorId,
      action: 'event_attendance_confirmed',
      details: `Confirmed attendance for ${userId} at "${evt.title}"`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return evt;
  },

  // --- Peer Kudos & Skill Endorsements ---
  endorseMemberSkill: (targetUserId: string, skillName: string, endorserId: string, communityId?: string) => {
    const db = getDatabase();
    const targetUser = db.users.find(u => u.id === targetUserId);
    if (!targetUser) return null;
    const endorser = db.users.find(u => u.id === endorserId);
    let skill = targetUser.passport.skills.find(
      s => s.name.toLowerCase() === skillName.trim().toLowerCase()
    );
    if (!skill) {
      skill = { name: skillName.trim(), verified: false, endorsementsCount: 1 };
      targetUser.passport.skills.push(skill);
    } else {
      skill.endorsementsCount = (skill.endorsementsCount || 0) + 1;
    }

    db.notifications.unshift({
      id: `ntf_end_${Date.now()}`,
      userId: targetUserId,
      communityId: communityId || '',
      title: `Skill Endorsed: ${skill.name}`,
      message: `${endorser?.name || endorserId} endorsed your skill "${skill.name}".`,
      linkUrl: '/?tab=member',
      type: 'review',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: new Date().toISOString()
    });

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: communityId || 'all',
      actorId: endorserId,
      action: 'skill_endorsed',
      details: `Endorsed ${targetUser.name}'s skill "${skill.name}"`,
      timestamp: new Date().toISOString()
    });

    saveDatabase(db);
    return targetUser;
  },

  markAllNotificationsRead: (userId: string) => {
    const db = getDatabase();
    let updated = 0;
    db.notifications.forEach(n => {
      if (n.userId === userId && !n.read) {
        n.read = true;
        updated += 1;
      }
    });
    saveDatabase(db);
    return { updated };
  },

  createCommitment: (input: {
    communityId: string;
    agreedWhat: string;
    committedById: string;
    expectingDeliveryId: string;
    deadline?: string;
    relatedRequestId?: string;
  }) => {
    const db = getDatabase();
    const nowIso = new Date().toISOString();
    const newCommitment: Commitment = {
      id: `com_${Date.now()}`,
      communityId: input.communityId,
      agreedWhat: input.agreedWhat.trim(),
      committedById: input.committedById,
      expectingDeliveryId: input.expectingDeliveryId,
      relatedRequestId: input.relatedRequestId,
      deadline: input.deadline || new Date(Date.now() + 7 * 86400000).toISOString(),
      status: 'active',
      history: [
        { timestamp: nowIso, note: 'Formal commitment logged.', authorId: input.committedById }
      ],
      createdAt: nowIso
    };
    db.commitments.unshift(newCommitment);

    if (input.expectingDeliveryId && input.expectingDeliveryId !== input.committedById) {
      db.notifications.unshift({
        id: `ntf_com_${Date.now()}`,
        userId: input.expectingDeliveryId,
        communityId: input.communityId,
        title: 'New PromiseGraph Commitment Logged',
        message: `${input.committedById} committed to: "${newCommitment.agreedWhat}"`,
        linkUrl: '/?tab=polls',
        type: 'task',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      });
    }

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.committedById,
      action: 'commitment_created',
      details: `Logged explicit commitment: "${newCommitment.agreedWhat}"`,
      timestamp: nowIso
    });

    saveDatabase(db);
    return newCommitment;
  },

  sendRecoveryPrompt: (communityId: string, targetUserId: string, actorId: string) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    const targetUser = db.users.find(u => u.id === targetUserId);
    if (!targetUser) return null;
    const nowIso = new Date().toISOString();
    const notif: NotificationItem = {
      id: `ntf_rec_${Date.now()}`,
      userId: targetUserId,
      communityId,
      title: `We'd love your help in ${comm?.name || 'the community'}`,
      message: 'A community organizer shared open NeedSignal requests and QuestLoop bounties matching your verified skills.',
      linkUrl: '/?tab=requests',
      type: 'request',
      read: false,
      channelAttempts: { inApp: true, discord: false, telegram: false },
      createdAt: nowIso
    };
    db.notifications.unshift(notif);

    db.auditLogs.unshift({
      id: `aud_${Date.now()}`,
      communityId,
      actorId,
      action: 'recovery_prompt_sent',
      details: `Sent gentle re-engagement prompt to ${targetUser.name} (${targetUserId})`,
      timestamp: nowIso
    });

    saveDatabase(db);
    return notif;
  },

  // --- Pro Features: Custom Branding, Pending Checkouts, Scheduled Publishing, API Keys & Outbound Webhooks ---
  updateCommunityBranding: (
    communityId: string,
    branding: {
      accentColor?: string;
      logoUrl?: string;
      hidePoweredByBadge?: boolean;
      customHeaderText?: string;
    }
  ) => {
    const db = getDatabase();
    const comm = db.communities.find(c => c.id === communityId);
    if (!comm) return null;
    const safeAccent =
      branding.accentColor && /^#[0-9a-fA-F]{6}$/.test(branding.accentColor.trim())
        ? branding.accentColor.trim()
        : comm.branding?.accentColor;
    const safeLogo =
      branding.logoUrl && isValidHttpUrl(branding.logoUrl.trim())
        ? branding.logoUrl.trim()
        : branding.logoUrl === ''
        ? undefined
        : comm.branding?.logoUrl;
    comm.branding = {
      ...comm.branding,
      accentColor: safeAccent,
      logoUrl: safeLogo,
      hidePoweredByBadge:
        branding.hidePoweredByBadge !== undefined
          ? Boolean(branding.hidePoweredByBadge)
          : comm.branding?.hidePoweredByBadge,
      customHeaderText:
        branding.customHeaderText !== undefined
          ? String(branding.customHeaderText).slice(0, 80)
          : comm.branding?.customHeaderText
    };
    db.auditLogs.unshift({
      id: `aud_brand_${Date.now()}`,
      communityId,
      actorId: comm.ownerId,
      action: 'community_branding_updated',
      details: `Updated custom branding settings for ${comm.name}`,
      timestamp: new Date().toISOString()
    });
    saveDatabase(db);
    return comm;
  },

  createPendingCheckout: (input: {
    communityId: string;
    scopeKey?: string;
    scopePlatform?: 'community' | 'discord' | 'telegram';
    scopeExternalId?: string;
    billingWorkspaceId?: string;
    ownerUserId?: string;
    userId: string;
    planId: string;
    checkoutUrl: string;
    whopCheckoutConfigId?: string;
  }): PendingCheckout => {
    const db = getDatabase();
    if (!db.pendingCheckouts) db.pendingCheckouts = [];
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const canonicalScope = (input.scopeKey || `community:${input.communityId}`).trim();

    // Supersede any existing unexpired pending checkout for the exact same target & plan
    // so webhook correlation never faces ambiguous duplicate pending checkouts.
    for (const existing of db.pendingCheckouts) {
      const existingScope = (existing.scopeKey || `community:${existing.communityId}`).trim();
      if (
        existing.status === 'pending' &&
        existing.communityId === input.communityId &&
        existingScope === canonicalScope &&
        existing.planId === input.planId &&
        (!input.ownerUserId || !existing.ownerUserId || existing.ownerUserId === input.ownerUserId)
      ) {
        existing.status = existing.expiresAt <= nowIso ? 'expired' : 'invalidated';
        existing.invalidatedReason =
          existing.expiresAt <= nowIso ? 'expired_before_new_checkout' : 'superseded_by_new_checkout';
      }
    }

    const checkout: PendingCheckout = {
      id: `chk_${now}_${crypto.randomBytes(4).toString('hex')}`,
      communityId: input.communityId,
      scopeKey: canonicalScope,
      scopePlatform: input.scopePlatform || 'community',
      scopeExternalId: input.scopeExternalId,
      billingWorkspaceId: input.billingWorkspaceId,
      ownerUserId: input.ownerUserId,
      userId: input.userId,
      planId: input.planId,
      provider: 'whop',
      checkoutUrl: input.checkoutUrl,
      whopCheckoutConfigId: input.whopCheckoutConfigId,
      status: 'pending',
      createdAt: nowIso,
      expiresAt: new Date(now + 24 * 60 * 60 * 1000).toISOString()
    };
    db.pendingCheckouts.unshift(checkout);
    if (db.pendingCheckouts.length > 200) db.pendingCheckouts = db.pendingCheckouts.slice(0, 200);
    saveDatabase(db);
    return checkout;
  },

  invalidatePendingCheckoutsForConnection: (
    platform: 'telegram' | 'discord',
    externalId: string,
    reason: string,
    communityId?: string
  ): number => {
    const db = getDatabase();
    if (!db.pendingCheckouts) return 0;
    const scopeKey = `${platform}:${String(externalId || '').trim()}`;
    let count = 0;
    for (const c of db.pendingCheckouts) {
      if (
        c.status === 'pending' &&
        c.scopeKey === scopeKey &&
        (!communityId || c.communityId === communityId)
      ) {
        c.status = 'invalidated';
        c.invalidatedReason = reason;
        count += 1;
      }
    }
    if (count > 0) saveDatabase(db);
    return count;
  },

  findPendingCheckoutForWebhookDetailed: (params: {
    checkoutId?: string;
    whopCheckoutConfigId?: string;
    billingWorkspaceId?: string;
    communityId?: string;
    scopeKey?: string;
    userId?: string;
    ownerUserId?: string;
    planId?: string;
  }): { checkout: PendingCheckout | null; ambiguous: boolean; conflict?: string } => {
    const db = getDatabase();
    const nowIso = new Date().toISOString();
    const list = (db.pendingCheckouts || []).filter(
      (c) => c.status === 'pending' && c.expiresAt > nowIso
    );
    const tenantOk = (c: PendingCheckout): boolean => {
      if (params.communityId && c.communityId !== params.communityId) return false;
      if (params.scopeKey && (c.scopeKey || `community:${c.communityId}`) !== params.scopeKey) return false;
      if (params.ownerUserId && c.ownerUserId && c.ownerUserId !== params.ownerUserId) return false;
      if (params.planId && c.planId && c.planId !== params.planId) return false;
      return true;
    };

    if (params.whopCheckoutConfigId) {
      const cfgMatches = list.filter((c) => c.whopCheckoutConfigId === params.whopCheckoutConfigId);
      if (cfgMatches.length > 1) {
        return { checkout: null, ambiguous: true, conflict: 'Multiple pending checkouts match whopCheckoutConfigId' };
      }
      if (cfgMatches.length === 1) {
        if (!tenantOk(cfgMatches[0])) {
          return { checkout: null, ambiguous: false, conflict: 'Pending checkout tenant mismatch for whopCheckoutConfigId' };
        }
        return { checkout: cfgMatches[0], ambiguous: false };
      }
    }

    if (params.checkoutId) {
      const idMatches = list.filter((c) => c.id === params.checkoutId);
      if (idMatches.length > 1) {
        return { checkout: null, ambiguous: true, conflict: 'Multiple pending checkouts match checkoutId' };
      }
      if (idMatches.length === 1) {
        if (!tenantOk(idMatches[0])) {
          return { checkout: null, ambiguous: false, conflict: 'Pending checkout tenant mismatch for checkoutId' };
        }
        return { checkout: idMatches[0], ambiguous: false };
      }
    }

    if (params.scopeKey) {
      const scopeMatches = list.filter(
        (c) => (c.scopeKey || `community:${c.communityId}`) === params.scopeKey && tenantOk(c)
      );
      if (scopeMatches.length === 1) return { checkout: scopeMatches[0], ambiguous: false };
      if (scopeMatches.length > 1) {
        return { checkout: null, ambiguous: true, conflict: `Multiple pending checkouts match scopeKey ${params.scopeKey}` };
      }
      return { checkout: null, ambiguous: false };
    }

    if (params.communityId) {
      const commMatches = list.filter((c) => c.communityId === params.communityId && tenantOk(c));
      if (commMatches.length === 1) return { checkout: commMatches[0], ambiguous: false };
      if (commMatches.length > 1) {
        return { checkout: null, ambiguous: true, conflict: `Multiple pending checkouts match communityId ${params.communityId}` };
      }
      return { checkout: null, ambiguous: false };
    }

    // Only fall back to workspace/user lookup when NO scopeKey/communityId was specified AND strictly 1 candidate exists
    if (params.billingWorkspaceId) {
      const wsMatches = list.filter((c) => c.billingWorkspaceId === params.billingWorkspaceId && tenantOk(c));
      if (wsMatches.length === 1) return { checkout: wsMatches[0], ambiguous: false };
      if (wsMatches.length > 1) {
        return { checkout: null, ambiguous: true, conflict: 'Multiple pending checkouts match billingWorkspaceId' };
      }
    }
    if (params.userId) {
      const userMatches = list.filter(
        (c) => (c.userId === params.userId || c.ownerUserId === params.userId) && tenantOk(c)
      );
      if (userMatches.length === 1) return { checkout: userMatches[0], ambiguous: false };
      if (userMatches.length > 1) {
        return { checkout: null, ambiguous: true, conflict: 'Multiple pending checkouts match buyer userId' };
      }
    }
    return { checkout: null, ambiguous: false };
  },

  findPendingCheckoutForWebhook: (params: {
    checkoutId?: string;
    whopCheckoutConfigId?: string;
    billingWorkspaceId?: string;
    communityId?: string;
    scopeKey?: string;
    userId?: string;
    ownerUserId?: string;
    planId?: string;
  }): PendingCheckout | null => {
    const res = dbOperations.findPendingCheckoutForWebhookDetailed(params);
    return res.ambiguous ? null : res.checkout;
  },

  completePendingCheckout: (communityId: string, checkoutId?: string, billingWorkspaceId?: string, scopeKey?: string): { completedCount: number; completedId?: string } => {
    const db = getDatabase();
    if (!db.pendingCheckouts) return { completedCount: 0 };
    const nowIso = new Date().toISOString();

    if (checkoutId) {
      const exact = db.pendingCheckouts.find(
        (c) =>
          c.id === checkoutId &&
          c.communityId === communityId &&
          c.status === 'pending' &&
          (!scopeKey || (c.scopeKey || `community:${c.communityId}`) === scopeKey)
      );
      if (!exact) return { completedCount: 0 };
      exact.status = 'completed';
      exact.completedAt = nowIso;
      saveDatabase(db);
      return { completedCount: 1, completedId: exact.id };
    }

    // Never mass-complete all rows sharing scopeKey or billingWorkspaceId!
    // Complete only when strictly ONE unexpired pending checkout matches the exact tenant+scope.
    const candidates = db.pendingCheckouts.filter((c) => {
      if (c.status !== 'pending' || c.expiresAt <= nowIso) return false;
      if (c.communityId !== communityId) return false;
      if (scopeKey) {
        return (c.scopeKey || `community:${c.communityId}`) === scopeKey;
      }
      if (billingWorkspaceId && c.billingWorkspaceId && c.billingWorkspaceId !== billingWorkspaceId) {
        return false;
      }
      return !c.scopeKey || c.scopeKey === `community:${communityId}`;
    });

    if (candidates.length === 1) {
      candidates[0].status = 'completed';
      candidates[0].completedAt = nowIso;
      saveDatabase(db);
      return { completedCount: 1, completedId: candidates[0].id };
    }
    return { completedCount: 0 };
  },

  getOrCreateBillingWorkspace: (ownerUserId: string): BillingWorkspace => {
    const db = getDatabase();
    if (!db.billingWorkspaces) db.billingWorkspaces = [];
    let ws = db.billingWorkspaces.find((w) => w.ownerUserId === ownerUserId);
    const nowIso = new Date().toISOString();
    if (ws) {
      if (ws.tier === 'pro' && ws.currentPeriodEnd && new Date() > new Date(ws.currentPeriodEnd)) {
        if (ws.status === 'active' || (ws.status === 'canceled' && ws.cancelAtPeriodEnd)) {
          ws.tier = 'free';
          ws.status = ws.cancelAtPeriodEnd ? 'canceled' : 'expired';
          ws.cancelAtPeriodEnd = false;
          ws.amountUsd = 0;
          ws.updatedAt = nowIso;
          saveDatabase(db);
        }
      }
      return ws;
    }

    // Backfill from owner's existing subscription if any
    const ownedComms = (db.communities || []).filter((c) => c.ownerId === ownerUserId);
    const ownedCommIds = new Set(ownedComms.map((c) => c.id));
    const existingProSub = (db.subscriptions || []).find(
      (s) =>
        ownedCommIds.has(s.communityId) &&
        s.tier === 'pro' &&
        (s.status === 'active' || s.status === 'past_due' || (s.status === 'canceled' && s.cancelAtPeriodEnd))
    );
    const periodEnd = existingProSub?.currentPeriodEnd || new Date(Date.now() + 365 * 86400000).toISOString();
    ws = {
      id: `ws_${ownerUserId}`,
      ownerUserId,
      tier: existingProSub?.tier || 'free',
      status: existingProSub?.status || 'active',
      provider: existingProSub?.provider || 'manual',
      providerCustomerId: existingProSub?.providerCustomerId,
      providerSubscriptionId: existingProSub?.providerSubscriptionId,
      providerPlanId: existingProSub?.providerPlanId,
      amountUsd: existingProSub?.amountUsd ?? 0,
      currency: existingProSub?.currency || 'USD',
      billingInterval: existingProSub?.billingInterval || 'unknown',
      currentPeriodStart: existingProSub?.currentPeriodStart || nowIso,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: existingProSub?.cancelAtPeriodEnd ?? false,
      canceledAt: existingProSub?.canceledAt,
      lastPaymentEventId: existingProSub?.lastPaymentEventId,
      lastPaymentAt: existingProSub?.lastPaymentAt,
      communityMode: ownedComms.length > 1 ? 'separate' : 'unified',
      activeTelegramGroupIds: [],
      activeDiscordServerIds: [],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.billingWorkspaces.push(ws);
    saveDatabase(db);
    return ws;
  },

  setWorkspaceCommunityMode: (
    ownerUserId: string,
    mode: 'unified' | 'separate'
  ): { workspace: BillingWorkspace; ownerCommunities: Community[] } => {
    const db = getDatabase();
    const ws = dbOperations.getOrCreateBillingWorkspace(ownerUserId);
    ws.communityMode = mode === 'separate' ? 'separate' : 'unified';
    ws.updatedAt = new Date().toISOString();
    db.auditLogs.unshift({
      id: `aud_mode_${Date.now()}`,
      communityId: db.communities.find((c) => c.ownerId === ownerUserId)?.id || 'all',
      actorId: ownerUserId,
      action: 'workspace_community_mode_updated',
      details: `Set owner workspace community mode to ${ws.communityMode}`,
      timestamp: ws.updatedAt
    });
    saveDatabase(db);
    return {
      workspace: ws,
      ownerCommunities: (db.communities || []).filter((c) => c.ownerId === ownerUserId)
    };
  },

  moveConnectionToCommunity: (
    actorOwnerId: string,
    params: {
      platform: 'telegram' | 'discord';
      externalId: string;
      targetCommunityId: string;
      allowPaidSubscriptionDetach?: boolean;
    }
  ): {
    success: boolean;
    error?: string;
    code?: string;
    community?: Community | null;
    invalidatedCheckouts?: number;
    detachedSubscriptionId?: string;
  } => {
    const db = getDatabase();
    const targetComm = (db.communities || []).find((c) => c.id === params.targetCommunityId);
    if (!targetComm) return { success: false, code: 'target_not_found', error: 'Target community not found' };
    if (!targetComm.ownerId || targetComm.ownerId !== actorOwnerId) {
      return { success: false, code: 'forbidden', error: 'Forbidden: Target community belongs to a different owner' };
    }

    const extId = String(params.externalId || '').trim();
    if (!extId) return { success: false, code: 'invalid_external_id', error: 'Missing external chat or guild ID' };
    const scopeKey = `${params.platform}:${extId}`;
    const nowIso = new Date().toISOString();

    // PRE-MUTATION VALIDATION: Find all source communities across config, connected arrays, AND communityConnections
    const connCommunityIds = new Set(
      (db.communityConnections || [])
        .filter((cc) => cc.platform === params.platform && cc.externalChatId === extId)
        .map((cc) => cc.communityId)
    );
    const sourceComms = (db.communities || []).filter((c) => {
      if (connCommunityIds.has(c.id)) return true;
      if (params.platform === 'telegram') {
        return (
          c.telegramConfig?.groupId === extId ||
          (c.connectedTelegramGroups || []).some((g) => g.groupId === extId)
        );
      }
      return (
        c.discordConfig?.serverId === extId ||
        (c.connectedDiscordServers || []).some((s) => s.serverId === extId)
      );
    });

    // Reject if ANY source community has missing/empty or mismatched ownerId (fail closed!)
    if (sourceComms.some((c) => !c.ownerId || c.ownerId !== actorOwnerId)) {
      return {
        success: false,
        code: 'forbidden_source_owner',
        error: `Forbidden: ${params.platform === 'telegram' ? 'Telegram group' : 'Discord server'} belongs to a different or unverified owner`
      };
    }

    const movingFromOtherCommunities = sourceComms.filter((c) => c.id !== targetComm.id);
    const existingScopedSubs = (db.subscriptions || []).filter(
      (s) =>
        (s.scopeKey === scopeKey ||
          (s.scopePlatform === params.platform && s.scopeExternalId === extId)) &&
        s.communityId !== targetComm.id
    );
    const activePaidSub = existingScopedSubs.find(
      (s) =>
        s.tier === 'pro' &&
        (s.status === 'active' ||
          s.status === 'past_due' ||
          (s.status === 'canceled' && Boolean(s.cancelAtPeriodEnd))) &&
        (!s.currentPeriodEnd || new Date(s.currentPeriodEnd) > new Date())
    );

    if (activePaidSub && !params.allowPaidSubscriptionDetach) {
      return {
        success: false,
        code: 'active_paid_subscription',
        error: `Cannot move ${scopeKey} while an active paid Pro subscription (${activePaidSub.id}) is attached to community ${activePaidSub.communityId}. Cancel or explicitly detach the subscription first.`
      };
    }

    // No-op safe check when already strictly on target community only
    if (movingFromOtherCommunities.length === 0 && existingScopedSubs.length === 0) {
      // Ensure connection is registered on targetComm below without touching billing history
    }

    // ALL VALIDATIONS PASSED — perform coordinated state updates atomically in memory before single saveDatabase()
    let invalidatedCheckouts = 0;
    let detachedSubscriptionId: string | undefined;

    // 1. Invalidate any pending checkouts tied to the old community for this connection
    if (db.pendingCheckouts && movingFromOtherCommunities.length > 0) {
      for (const c of db.pendingCheckouts) {
        if (c.status === 'pending' && c.scopeKey === scopeKey && c.communityId !== targetComm.id) {
          c.status = 'invalidated';
          c.invalidatedReason = `connection_moved_to_${targetComm.id}`;
          invalidatedCheckouts += 1;
        }
      }
    }

    // 2. Preserve old tenant's paid subscription & payment history cleanly (NEVER silently transfer a paid sub!)
    for (const oldSub of existingScopedSubs) {
      if (oldSub.tier === 'pro' && oldSub === activePaidSub) {
        oldSub.status = 'suspended';
        oldSub.lastVerifiedProviderState = `detached_connection_moved_to_${targetComm.id}`;
        oldSub.updatedAt = nowIso;
        detachedSubscriptionId = oldSub.id;
      } else {
        // Free/expired old mapping gets detached/archived under old community without deleting records
        oldSub.scopeLabel = `${oldSub.scopeLabel || scopeKey} (moved to ${targetComm.id})`;
        oldSub.updatedAt = nowIso;
      }
    }

    // 3. Move connection metadata from source communities to target community
    if (params.platform === 'telegram') {
      let movedMeta: { groupTitle?: string; channelId?: string; status?: any; permissions?: string[]; botIsAdmin?: boolean; botMembership?: boolean; connectedAt?: string } = {};
      for (const sc of movingFromOtherCommunities) {
        const entry = (sc.connectedTelegramGroups || []).find((g) => g.groupId === extId);
        if (entry) {
          movedMeta = {
            groupTitle: entry.groupTitle,
            channelId: entry.channelId,
            status: entry.status,
            permissions: entry.permissions,
            botIsAdmin: entry.botIsAdmin,
            botMembership: entry.botMembership,
            connectedAt: entry.connectedAt
          };
        } else if (sc.telegramConfig?.groupId === extId) {
          movedMeta = {
            groupTitle: sc.telegramConfig.groupTitle,
            channelId: sc.telegramConfig.channelId,
            status: sc.telegramConfig.status,
            permissions: sc.telegramConfig.permissions,
            botIsAdmin: sc.telegramConfig.botIsAdmin,
            botMembership: sc.telegramConfig.botMembership,
            connectedAt: sc.createdAt
          };
        }
        sc.connectedTelegramGroups = (sc.connectedTelegramGroups || []).filter((g) => g.groupId !== extId);
        if (sc.telegramConfig?.groupId === extId) {
          const nextPrimary = sc.connectedTelegramGroups[0];
          sc.telegramConfig = nextPrimary
            ? {
                connected: true,
                groupId: nextPrimary.groupId,
                groupTitle: nextPrimary.groupTitle,
                channelId: nextPrimary.channelId,
                status: (nextPrimary.status || 'connected') as Community['telegramConfig']['status'],
                lastChecked: nowIso,
                permissions: nextPrimary.permissions,
                botIsAdmin: nextPrimary.botIsAdmin,
                botMembership: nextPrimary.botMembership
              }
            : { connected: false, status: 'not_configured' };
        }
      }

      if (!targetComm.connectedTelegramGroups) targetComm.connectedTelegramGroups = [];
      if (!targetComm.connectedTelegramGroups.some((g) => g.groupId === extId)) {
        targetComm.connectedTelegramGroups.push({
          groupId: extId,
          groupTitle: movedMeta.groupTitle || `Telegram Group (${extId})`,
          channelId: movedMeta.channelId,
          status: movedMeta.status || 'connected',
          connectedAt: movedMeta.connectedAt || nowIso,
          permissions: movedMeta.permissions,
          botIsAdmin: movedMeta.botIsAdmin,
          botMembership: movedMeta.botMembership
        });
      }
      if (!targetComm.telegramConfig?.connected || !targetComm.telegramConfig?.groupId) {
        targetComm.telegramConfig = {
          connected: true,
          groupId: extId,
          groupTitle: movedMeta.groupTitle || `Telegram Group (${extId})`,
          channelId: movedMeta.channelId,
          status: (movedMeta.status || 'connected') as Community['telegramConfig']['status'],
          lastChecked: nowIso,
          permissions: movedMeta.permissions,
          botIsAdmin: movedMeta.botIsAdmin,
          botMembership: movedMeta.botMembership
        };
      }
    } else {
      let movedMeta: { serverName?: string; channelId?: string; status?: any; permissions?: string[]; missingPermissions?: string[]; botPresence?: boolean; connectedAt?: string } = {};
      for (const sc of movingFromOtherCommunities) {
        const entry = (sc.connectedDiscordServers || []).find((s) => s.serverId === extId);
        if (entry) {
          movedMeta = {
            serverName: entry.serverName,
            channelId: entry.channelId,
            status: entry.status,
            permissions: entry.permissions,
            missingPermissions: entry.missingPermissions,
            botPresence: entry.botPresence,
            connectedAt: entry.connectedAt
          };
        } else if (sc.discordConfig?.serverId === extId) {
          movedMeta = {
            serverName: sc.discordConfig.serverName,
            channelId: sc.discordConfig.channelId,
            status: sc.discordConfig.status,
            permissions: sc.discordConfig.permissions,
            missingPermissions: sc.discordConfig.missingPermissions,
            botPresence: sc.discordConfig.botPresence,
            connectedAt: sc.createdAt
          };
        }
        sc.connectedDiscordServers = (sc.connectedDiscordServers || []).filter((s) => s.serverId !== extId);
        if (sc.discordConfig?.serverId === extId) {
          const nextPrimary = sc.connectedDiscordServers[0];
          sc.discordConfig = nextPrimary
            ? {
                connected: true,
                serverId: nextPrimary.serverId,
                serverName: nextPrimary.serverName,
                channelId: nextPrimary.channelId,
                status: (nextPrimary.status || 'connected') as Community['discordConfig']['status'],
                lastChecked: nowIso,
                permissions: nextPrimary.permissions,
                missingPermissions: nextPrimary.missingPermissions,
                botPresence: nextPrimary.botPresence
              }
            : { connected: false, status: 'not_configured' };
        }
      }

      if (!targetComm.connectedDiscordServers) targetComm.connectedDiscordServers = [];
      if (!targetComm.connectedDiscordServers.some((s) => s.serverId === extId)) {
        targetComm.connectedDiscordServers.push({
          serverId: extId,
          serverName: movedMeta.serverName || `Discord Server (${extId})`,
          channelId: movedMeta.channelId,
          status: movedMeta.status || 'connected',
          connectedAt: movedMeta.connectedAt || nowIso,
          permissions: movedMeta.permissions,
          missingPermissions: movedMeta.missingPermissions,
          botPresence: movedMeta.botPresence
        });
      }
      if (!targetComm.discordConfig?.connected || !targetComm.discordConfig?.serverId) {
        targetComm.discordConfig = {
          connected: true,
          serverId: extId,
          serverName: movedMeta.serverName || `Discord Server (${extId})`,
          channelId: movedMeta.channelId,
          status: (movedMeta.status || 'connected') as Community['discordConfig']['status'],
          lastChecked: nowIso,
          permissions: movedMeta.permissions,
          missingPermissions: movedMeta.missingPermissions,
          botPresence: movedMeta.botPresence
        };
      }
    }

    // 4. Update authoritative communityConnections & externalMemberships
    if (db.communityConnections) {
      for (const cc of db.communityConnections) {
        if (cc.platform === params.platform && cc.externalChatId === extId) {
          cc.communityId = targetComm.id;
          cc.lastVerifiedAt = nowIso;
        }
      }
    }
    if (db.externalMemberships) {
      for (const em of db.externalMemberships) {
        if (em.platform === params.platform && em.externalChatId === extId) {
          em.communityId = targetComm.id;
        }
      }
    }

    // 5. Re-associate active MAM ledger rows strictly scoped to this connection's scopeKey
    // (preserves historical payment webhookEvents under the old communityId!)
    if (db.monthlyActiveMembersLedger && movingFromOtherCommunities.length > 0) {
      const sourceIdSet = new Set(movingFromOtherCommunities.map((c) => c.id));
      for (const mam of db.monthlyActiveMembersLedger) {
        if (mam.scopeKey === scopeKey && (!mam.communityId || sourceIdSet.has(mam.communityId))) {
          mam.communityId = targetComm.id;
        }
      }
    }

    db.auditLogs.unshift({
      id: `aud_move_${Date.now()}`,
      communityId: targetComm.id,
      actorId: actorOwnerId,
      action: 'connection_moved_community',
      details: `Moved ${params.platform} connection ${extId} to community ${targetComm.name}${
        invalidatedCheckouts > 0 ? ` (invalidated ${invalidatedCheckouts} pending checkouts)` : ''
      }${detachedSubscriptionId ? ` (detached paid subscription ${detachedSubscriptionId} on old community)` : ''}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return {
      success: true,
      community: targetComm,
      invalidatedCheckouts,
      detachedSubscriptionId
    };
  },

  setWorkspaceActiveConnections: (
    ownerUserId: string,
    params: {
      activeTelegramGroupIds?: string[];
      activeDiscordServerIds?: string[];
    }
  ): { success: boolean; workspace: BillingWorkspace; error?: string; limits?: { freeSlots: number; proSlots: number; totalNonProSelected: number } } => {
    const db = getDatabase();
    const ws = dbOperations.getOrCreateBillingWorkspace(ownerUserId);
    const ownedComms = (db.communities || []).filter((c) => c.ownerId === ownerUserId);
    const ownedCommIds = new Set(ownedComms.map((c) => c.id));

    // Gather all owned active connections from config, connected arrays, AND communityConnections
    const tgCommMap = new Map<string, string>();
    const dcCommMap = new Map<string, string>();
    for (const c of ownedComms) {
      if (c.telegramConfig?.connected && c.telegramConfig.groupId) tgCommMap.set(c.telegramConfig.groupId, c.id);
      for (const g of c.connectedTelegramGroups || []) {
        if (g.groupId && g.status !== 'disconnected') tgCommMap.set(g.groupId, c.id);
      }
      if (c.discordConfig?.connected && c.discordConfig.serverId) dcCommMap.set(c.discordConfig.serverId, c.id);
      for (const s of c.connectedDiscordServers || []) {
        if (s.serverId && s.status !== 'disconnected') dcCommMap.set(s.serverId, c.id);
      }
    }
    for (const cc of db.communityConnections || []) {
      if (!ownedCommIds.has(cc.communityId) || cc.connectionStatus === 'disconnected') continue;
      if (cc.platform === 'telegram' && cc.externalChatId && !tgCommMap.has(cc.externalChatId)) {
        tgCommMap.set(cc.externalChatId, cc.communityId);
      } else if (cc.platform === 'discord' && cc.externalChatId && !dcCommMap.has(cc.externalChatId)) {
        dcCommMap.set(cc.externalChatId, cc.communityId);
      }
    }

    const isScopeProActive = (communityId: string, scopeKey: string): boolean => {
      const sub = (db.subscriptions || []).find(
        (s) => s.communityId === communityId && s.scopeKey === scopeKey
      );
      if (!sub || sub.tier !== 'pro') return false;
      const validStatus =
        sub.status === 'active' ||
        (sub.status === 'canceled' && Boolean(sub.cancelAtPeriodEnd)) ||
        (sub.status === 'past_due' && Boolean(sub.gracePeriodEnd) && new Date(sub.gracePeriodEnd!) > new Date());
      if (!validStatus) return false;
      if (sub.currentPeriodEnd && new Date() > new Date(sub.currentPeriodEnd)) {
        if (sub.status === 'past_due' && sub.gracePeriodEnd && new Date(sub.gracePeriodEnd) > new Date()) {
          return true;
        }
        return false;
      }
      return true;
    };

    const nextTg =
      params.activeTelegramGroupIds !== undefined
        ? Array.from(new Set(params.activeTelegramGroupIds.map((x) => String(x).trim()).filter(Boolean)))
        : [...(ws.activeTelegramGroupIds || [])];
    const nextDc =
      params.activeDiscordServerIds !== undefined
        ? Array.from(new Set(params.activeDiscordServerIds.map((x) => String(x).trim()).filter(Boolean)))
        : [...(ws.activeDiscordServerIds || [])];

    for (const id of nextTg) {
      if (!tgCommMap.has(id)) {
        return { success: false, workspace: ws, error: `Telegram group ${id} is not connected to your workspace` };
      }
    }
    for (const id of nextDc) {
      if (!dcCommMap.has(id)) {
        return { success: false, workspace: ws, error: `Discord server ${id} is not connected to your workspace` };
      }
    }

    // Real plan-derived cap: at most MAX_FREE_WORKSPACES_PER_OWNER (1) non-Pro active connection across TG+DC,
    // plus every connection with its own independent active Pro subscription keeps its own slot.
    const freeSlots = 1;
    let proSlots = 0;
    let totalNonProSelected = 0;
    for (const id of nextTg) {
      const cId = tgCommMap.get(id)!;
      if (isScopeProActive(cId, `telegram:${id}`)) proSlots += 1;
      else totalNonProSelected += 1;
    }
    for (const id of nextDc) {
      const cId = dcCommMap.get(id)!;
      if (isScopeProActive(cId, `discord:${id}`)) proSlots += 1;
      else totalNonProSelected += 1;
    }

    if (totalNonProSelected > freeSlots) {
      return {
        success: false,
        workspace: ws,
        limits: { freeSlots, proSlots, totalNonProSelected },
        error: `Free plan limit allows at most ${freeSlots} active Free workspace connection across Telegram and Discord (${totalNonProSelected} selected without an active Pro subscription). Upgrade extra workspaces to Community Pro or keep them paused without deleting data.`
      };
    }

    ws.activeTelegramGroupIds = nextTg;
    ws.activeDiscordServerIds = nextDc;
    ws.updatedAt = new Date().toISOString();
    db.auditLogs.unshift({
      id: `aud_wsconn_${Date.now()}`,
      communityId: ownedComms[0]?.id || 'all',
      actorId: ownerUserId,
      action: 'workspace_active_connections_updated',
      details: `Updated active workspace connections (TG: ${ws.activeTelegramGroupIds.length}, DC: ${ws.activeDiscordServerIds.length}, nonPro: ${totalNonProSelected}/${freeSlots}, pro: ${proSlots})`,
      timestamp: ws.updatedAt
    });
    saveDatabase(db);
    return { success: true, workspace: ws, limits: { freeSlots, proSlots, totalNonProSelected } };
  },

  getScheduledPosts: (communityId?: string): ScheduledPost[] => {
    const db = getDatabase();
    const posts = db.scheduledPosts || [];
    if (!communityId || communityId === 'all') return posts;
    return posts.filter(p => p.communityId === communityId);
  },

  createScheduledPost: (input: {
    communityId: string;
    scopeKey?: string;
    authorId: string;
    title: string;
    message: string;
    scheduledFor: string;
    channels?: { inApp?: boolean; discord?: boolean; telegram?: boolean };
  }): ScheduledPost => {
    const db = getDatabase();
    if (!db.scheduledPosts) db.scheduledPosts = [];
    const post: ScheduledPost = {
      id: `sch_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      communityId: input.communityId,
      scopeKey: input.scopeKey?.trim() || undefined,
      authorId: input.authorId,
      title: input.title.trim(),
      message: input.message.trim(),
      channels: {
        inApp: input.channels?.inApp ?? true,
        discord: Boolean(input.channels?.discord),
        telegram: Boolean(input.channels?.telegram)
      },
      scheduledFor: new Date(input.scheduledFor).toISOString(),
      status: 'scheduled',
      createdAt: new Date().toISOString()
    };
    db.scheduledPosts.unshift(post);
    db.auditLogs.unshift({
      id: `aud_sch_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.authorId,
      action: 'scheduled_post_created',
      details: `Scheduled post "${post.title}" for ${post.scheduledFor}`,
      timestamp: post.createdAt
    });
    saveDatabase(db);
    return post;
  },

  cancelScheduledPost: (postId: string) => {
    const db = getDatabase();
    const post = (db.scheduledPosts || []).find(p => p.id === postId);
    if (!post) return null;
    if (post.status === 'scheduled') {
      post.status = 'canceled';
      saveDatabase(db);
    }
    return post;
  },

  processDueScheduledPosts: async (
    explicitEnv?: CloudflareEnv,
    onlyCommunityId?: string
  ): Promise<{
    processed: number;
    published: number;
    partiallyPublished: number;
    retryScheduled: number;
    failed: number;
    results: any[];
  }> => {
    const db = getDatabase();
    const nowMs = Date.now();
    const LEASE_MS = 120_000;
    const claimId = `claim_${nowMs}_${crypto.randomBytes(4).toString('hex')}`;

    // 1. Atomically claim due posts so concurrent workers cannot double-publish the same post
    const claimed: ScheduledPost[] = [];
    for (const p of db.scheduledPosts || []) {
      if (onlyCommunityId && p.communityId !== onlyCommunityId) continue;
      const isDueScheduled =
        p.status === 'scheduled' && new Date(p.scheduledFor).getTime() <= nowMs;
      const isDueRetry =
        p.status === 'retry_scheduled' &&
        (!p.nextRetryAt || new Date(p.nextRetryAt).getTime() <= nowMs);
      const isStaleLease =
        p.status === 'processing' &&
        p.processingStartedAt &&
        nowMs - new Date(p.processingStartedAt).getTime() > LEASE_MS;

      if (isDueScheduled || isDueRetry || isStaleLease) {
        p.status = 'processing';
        p.processingStartedAt = new Date(nowMs).toISOString();
        p.claimId = claimId;
        p.attempts = (p.attempts || 0) + 1;
        p.maxAttempts = p.maxAttempts || 3;
        claimed.push(p);
      }
    }
    if (claimed.length > 0) {
      saveDatabase(db);
    }

    let published = 0;
    let partiallyPublished = 0;
    let retryScheduled = 0;
    let failed = 0;
    const results: any[] = [];

    for (const post of claimed) {
      // Ensure this worker still owns the claim before dispatching
      if (post.claimId !== claimId) continue;

      if (!isCommunityProActive(db, post.communityId, post.scopeKey)) {
        post.status = 'failed';
        post.error = 'Community Pro subscription inactive for this workspace';
        post.claimId = undefined;
        post.processingStartedAt = undefined;
        failed++;
        db.auditLogs.unshift({
          id: `aud_sch_fail_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          communityId: post.communityId,
          actorId: post.authorId,
          action: 'scheduled_post_failed',
          details: `Scheduled post "${post.title}" failed: ${post.error}`,
          timestamp: new Date().toISOString()
        });
        results.push({ id: post.id, status: 'failed', error: post.error });
        continue;
      }

      try {
        const scopedChannels = {
          inApp: Boolean(post.channels?.inApp ?? true),
          discord: post.scopeKey?.startsWith('telegram:') ? false : Boolean(post.channels?.discord),
          telegram: post.scopeKey?.startsWith('discord:') ? false : Boolean(post.channels?.telegram)
        };
        const ann = await dbOperations.createAnnouncement(
          {
            communityId: post.communityId,
            scopeKey: post.scopeKey,
            authorId: post.authorId,
            title: post.title,
            message: post.message,
            category: 'update',
            pinned: false,
            channels: scopedChannels
          },
          explicitEnv
        );
        const ds = ann.deliveryStatus || {};
        post.deliveryStatus = ds;
        post.claimId = undefined;
        post.processingStartedAt = undefined;

        const requested: Array<'inApp' | 'discord' | 'telegram'> = [];
        if (scopedChannels.inApp) requested.push('inApp');
        if (scopedChannels.discord) requested.push('discord');
        if (scopedChannels.telegram) requested.push('telegram');

        const sentCount = requested.filter((ch) => ds[ch] === 'sent').length;
        const errChannels = requested.filter((ch) => ds[ch] === 'error');
        const errMsg = [
          ds.discordError ? `Discord: ${ds.discordError}` : '',
          ds.telegramError ? `Telegram: ${ds.telegramError}` : ''
        ]
          .filter(Boolean)
          .join('; ');

        if (errChannels.length === 0) {
          post.status = 'published';
          post.publishedAt = new Date().toISOString();
          post.error = undefined;
          published++;
          db.auditLogs.unshift({
            id: `aud_sch_pub_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
            communityId: post.communityId,
            actorId: post.authorId,
            action: 'scheduled_post_published',
            details: `Published scheduled post "${post.title}" (${sentCount}/${requested.length} channels sent)`,
            timestamp: post.publishedAt
          });
          results.push({ id: post.id, status: 'published', announcementId: ann.id, deliveryStatus: ds });
        } else if (sentCount > 0) {
          post.status = 'partially_published';
          post.publishedAt = new Date().toISOString();
          post.error = errMsg || 'One or more target channels failed to deliver';
          partiallyPublished++;
          db.auditLogs.unshift({
            id: `aud_sch_part_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
            communityId: post.communityId,
            actorId: post.authorId,
            action: 'scheduled_post_partial',
            details: `Partially published "${post.title}" (${sentCount}/${requested.length}): ${post.error}`,
            timestamp: post.publishedAt
          });
          results.push({
            id: post.id,
            status: 'partially_published',
            announcementId: ann.id,
            deliveryStatus: ds,
            error: post.error
          });
        } else if ((post.attempts || 1) < (post.maxAttempts || 3)) {
          const backoffMs = Math.min(30 * 60_000, 60_000 * Math.pow(2, (post.attempts || 1) - 1));
          post.status = 'retry_scheduled';
          post.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
          post.error = errMsg || 'Delivery failed; retry scheduled';
          retryScheduled++;
          results.push({
            id: post.id,
            status: 'retry_scheduled',
            nextRetryAt: post.nextRetryAt,
            deliveryStatus: ds,
            error: post.error
          });
        } else {
          post.status = 'failed';
          post.error = errMsg || 'All delivery attempts failed';
          failed++;
          db.auditLogs.unshift({
            id: `aud_sch_fail_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
            communityId: post.communityId,
            actorId: post.authorId,
            action: 'scheduled_post_failed',
            details: `Scheduled post "${post.title}" failed after ${post.attempts} attempts: ${post.error}`,
            timestamp: new Date().toISOString()
          });
          results.push({ id: post.id, status: 'failed', deliveryStatus: ds, error: post.error });
        }
      } catch (err: any) {
        post.claimId = undefined;
        post.processingStartedAt = undefined;
        post.error = err?.message || 'Publish error';
        if ((post.attempts || 1) < (post.maxAttempts || 3)) {
          const backoffMs = Math.min(30 * 60_000, 60_000 * Math.pow(2, (post.attempts || 1) - 1));
          post.status = 'retry_scheduled';
          post.nextRetryAt = new Date(Date.now() + backoffMs).toISOString();
          retryScheduled++;
          results.push({ id: post.id, status: 'retry_scheduled', nextRetryAt: post.nextRetryAt, error: post.error });
        } else {
          post.status = 'failed';
          failed++;
          results.push({ id: post.id, status: 'failed', error: post.error });
        }
      }
    }
    if (claimed.length > 0) saveDatabase(db);
    return { processed: claimed.length, published, partiallyPublished, retryScheduled, failed, results };
  },

  getCommunityApiKeys: (communityId: string) => {
    const db = getDatabase();
    return (db.communityApiKeys || [])
      .filter(k => k.communityId === communityId)
      .map(({ keyHash: _hash, ...safe }) => safe);
  },

  createCommunityApiKey: (input: {
    communityId: string;
    scopeKey?: string;
    name: string;
    createdBy: string;
    scopes?: ('read' | 'write' | 'webhooks')[];
  }): { apiKey: Omit<CommunityApiKey, 'keyHash'>; rawKey: string } => {
    const db = getDatabase();
    if (!db.communityApiKeys) db.communityApiKeys = [];
    const rawKey = `cos_live_${crypto.randomBytes(24).toString('hex')}`;
    const keyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const keyPrefix = rawKey.slice(0, 14);
    const record: CommunityApiKey = {
      id: `key_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      communityId: input.communityId,
      scopeKey: input.scopeKey?.trim() || undefined,
      name: input.name.trim(),
      keyPrefix,
      keyHash,
      scopes: input.scopes && input.scopes.length > 0 ? input.scopes : ['read'],
      createdBy: input.createdBy,
      createdAt: new Date().toISOString()
    };
    db.communityApiKeys.unshift(record);
    db.auditLogs.unshift({
      id: `aud_key_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.createdBy,
      action: 'api_key_created',
      details: `Issued API key "${record.name}" (${keyPrefix}...)`,
      timestamp: record.createdAt
    });
    saveDatabase(db);
    const { keyHash: _hash, ...safe } = record;
    return { apiKey: safe, rawKey };
  },

  revokeCommunityApiKey: (keyId: string) => {
    const db = getDatabase();
    const record = (db.communityApiKeys || []).find(k => k.id === keyId);
    if (!record) return null;
    record.revokedAt = new Date().toISOString();
    db.auditLogs.unshift({
      id: `aud_key_rev_${Date.now()}`,
      communityId: record.communityId,
      actorId: record.createdBy,
      action: 'api_key_revoked',
      details: `Revoked API key "${record.name}" (${record.keyPrefix}...)`,
      timestamp: record.revokedAt
    });
    saveDatabase(db);
    const { keyHash: _hash, ...safe } = record;
    return safe;
  },

  verifyCommunityApiKey: (rawKey: string): CommunityApiKey | null => {
    const trimmed = String(rawKey || '').trim();
    if (!trimmed) return null;
    const keyHash = crypto.createHash('sha256').update(trimmed).digest('hex');
    const db = getDatabase();
    const record = (db.communityApiKeys || []).find(k => k.keyHash === keyHash && !k.revokedAt);
    if (!record) return null;
    record.lastUsedAt = new Date().toISOString();
    saveDatabase(db);
    return record;
  },

  getOutboundWebhooks: (communityId: string) => {
    const db = getDatabase();
    return (db.outboundWebhooks || [])
      .filter(w => w.communityId === communityId)
      .map((w: any) => {
        const { secretHash: _sh, secretEncrypted: _se, ...safe } = w;
        return safe;
      });
  },

  getWebhookDeliveries: (communityId: string) => {
    const db = getDatabase();
    return (db.webhookDeliveries || []).filter(d => d.communityId === communityId).slice(0, 50);
  },

  createOutboundWebhook: (
    input: {
      communityId: string;
      scopeKey?: string;
      name: string;
      url: string;
      events?: string[];
      createdBy: string;
    },
    explicitEnv?: CloudflareEnv
  ): { success: boolean; webhook?: any; signingSecret?: string; error?: string } => {
    const urlCheck = validateOutboundWebhookUrl(input.url, explicitEnv);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return { success: false, error: urlCheck.error || 'Invalid webhook URL' };
    }
    const db = getDatabase();
    if (!db.outboundWebhooks) db.outboundWebhooks = [];
    const signingSecret = `whsec_${crypto.randomBytes(24).toString('hex')}`;
    const secretHash = crypto.createHash('sha256').update(signingSecret).digest('hex');
    const webhook: OutboundWebhook & { secretEncrypted?: string } = {
      id: `whk_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      communityId: input.communityId,
      scopeKey: input.scopeKey?.trim() || undefined,
      name: input.name.trim(),
      url: urlCheck.normalized,
      secretHash,
      secretEncrypted: encryptWebhookSecret(signingSecret, explicitEnv),
      events: input.events && input.events.length > 0 ? input.events : ['*'],
      active: true,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString()
    };
    db.outboundWebhooks.unshift(webhook);
    db.auditLogs.unshift({
      id: `aud_whk_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.createdBy,
      action: 'outbound_webhook_created',
      details: `Registered signed webhook "${webhook.name}"`,
      timestamp: webhook.createdAt
    });
    saveDatabase(db);
    const { secretHash: _sh, secretEncrypted: _se, ...safe } = webhook;
    return { success: true, webhook: safe, signingSecret };
  },

  deleteOutboundWebhook: (webhookId: string, explicitEnv?: CloudflareEnv) => {
    const db = getDatabase();
    const list = db.outboundWebhooks || [];
    const idx = list.findIndex(w => w.id === webhookId);
    if (idx === -1) return null;
    const [removed] = list.splice(idx, 1);
    db.outboundWebhooks = list;
    if (isSupabaseConfigured(explicitEnv)) {
      const p = deleteWebhookFromSupabase(webhookId, explicitEnv)
        .then((res) => {
          if (!res.ok) console.warn('[deleteOutboundWebhook] remote delete failed:', webhookId, res.error);
        })
        .catch((err) => {
          console.warn('[deleteOutboundWebhook] remote delete threw:', webhookId, err?.message || err);
        });
      const cfCtx = getCloudflareExecutionContext();
      if (cfCtx?.waitUntil) cfCtx.waitUntil(p);
    }
    saveDatabase(db);
    return removed;
  },

  attachOrUpdateTaskEvidence: (
    taskId: string,
    evidenceUrl: string,
    description: string,
    memberId: string
  ): { task: PlanTask; contribution: Contribution; updated: boolean } | { error: string } | null => {
    const db = getDatabase();
    const task = db.tasks.find(t => t.id === taskId);
    if (!task) return null;

    if (task.status !== 'completed') {
      const created = dbOperations.completeTaskWithEvidence(taskId, evidenceUrl, description, memberId);
      if (!created) return null;
      if ('error' in created && typeof created.error === 'string') {
        return { error: created.error };
      }
      if ('task' in created && 'contribution' in created) {
        return { task: created.task, contribution: created.contribution, updated: false };
      }
      return null;
    }

    const urlCheck = validateEvidenceUrl(evidenceUrl);
    if (!urlCheck.valid || !urlCheck.normalized) {
      return { error: urlCheck.error || 'Invalid evidence URL' };
    }

    const verifiedContrib = db.contributions.find(
      c => c.relatedTaskId === taskId && c.reviewStatus === 'verified'
    );
    if (verifiedContrib) {
      return { error: 'This task already has a verified contribution and cannot be modified.' };
    }

    const comm = db.communities.find(c => c.id === task.communityId);
    const existingContrib = db.contributions.find(
      c =>
        c.relatedTaskId === taskId &&
        (c.reviewStatus === 'pending' || c.reviewStatus === 'revision_requested') &&
        (c.memberId === memberId || task.assigneeId === memberId || comm?.ownerId === memberId)
    );
    if (!existingContrib) {
      return { error: 'Task is already completed with an existing deliverable.' };
    }

    const nowIso = new Date().toISOString();
    if (!existingContrib.evidence) existingContrib.evidence = [];
    if (existingContrib.evidence.length > 0) {
      existingContrib.evidence[0].url = urlCheck.normalized;
      existingContrib.evidence[0].description = 'Updated verifiable deliverable proof URL';
      existingContrib.evidence[0].submittedAt = nowIso;
    } else {
      existingContrib.evidence.push({
        id: `evi_${Date.now()}`,
        type: 'link',
        url: urlCheck.normalized,
        description: 'Updated verifiable deliverable proof URL',
        submittedAt: nowIso
      });
    }
    if (description && description.trim()) {
      existingContrib.description = description.trim();
    }
    if (existingContrib.reviewStatus === 'revision_requested') {
      existingContrib.reviewStatus = 'pending';
    }

    db.auditLogs.unshift({
      id: `aud_evi_${Date.now()}`,
      communityId: task.communityId,
      actorId: memberId,
      action: 'task_evidence_updated',
      details: `Attached updated evidence URL on deliverable "${task.title}" (${existingContrib.id})`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return { task, contribution: existingContrib, updated: true };
  },

  migrateTelegramGroupChatId: (oldChatId: string, newChatId: string) => {
    const db = getDatabase();
    const oldStr = String(oldChatId).trim();
    const newStr = String(newChatId).trim();
    if (!oldStr || !newStr || oldStr === newStr) return { migrated: 0, communityIds: [] as string[] };
    const nowIso = new Date().toISOString();
    const communityIds: string[] = [];

    db.communities.forEach(comm => {
      let touched = false;
      if (comm.telegramConfig?.groupId === oldStr) {
        comm.telegramConfig.groupId = newStr;
        comm.telegramConfig.lastChecked = nowIso;
        touched = true;
      }
      if (comm.connectedTelegramGroups) {
        comm.connectedTelegramGroups.forEach(g => {
          if (g.groupId === oldStr) {
            g.groupId = newStr;
            touched = true;
          }
        });
      }
      if (touched) {
        communityIds.push(comm.id);
        db.auditLogs.unshift({
          id: `aud_tgmig_${Date.now()}`,
          communityId: comm.id,
          actorId: comm.ownerId,
          action: 'telegram_group_migrated',
          details: `Auto-migrated Telegram group chat ID from ${oldStr} to supergroup ${newStr}`,
          timestamp: nowIso
        });
      }
    });

    if (db.communityConnections) {
      db.communityConnections.forEach(cc => {
        if (cc.platform === 'telegram' && cc.externalChatId === oldStr) {
          cc.externalChatId = newStr;
          cc.lastCheckedAt = nowIso;
        }
      });
    }
    if (db.externalMemberships) {
      db.externalMemberships.forEach(em => {
        if (em.platform === 'telegram' && em.externalChatId === oldStr) {
          em.externalChatId = newStr;
        }
      });
    }

    if (communityIds.length > 0) saveDatabase(db);
    return { migrated: communityIds.length, communityIds };
  },

  updateCommitmentStatus: (
    commitmentId: string,
    actorId: string,
    status: Commitment['status'],
    note?: string
  ) => {
    const db = getDatabase();
    const com = db.commitments.find(c => c.id === commitmentId);
    if (!com) return null;
    const nowIso = new Date().toISOString();
    com.status = status;
    com.history.push({
      timestamp: nowIso,
      note: (note && note.trim()) || `Commitment status updated to ${status}.`,
      authorId: actorId
    });
    const notifyTarget = actorId === com.committedById ? com.expectingDeliveryId : com.committedById;
    if (notifyTarget && notifyTarget !== actorId) {
      db.notifications.unshift({
        id: `ntf_coms_${Date.now()}`,
        userId: notifyTarget,
        communityId: com.communityId,
        title: `Commitment Marked ${status.toUpperCase()}`,
        message: `"${com.agreedWhat}" was updated to ${status}.`,
        linkUrl: '/?tab=polls',
        type: 'task',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      });
    }
    db.auditLogs.unshift({
      id: `aud_com_${Date.now()}`,
      communityId: com.communityId,
      actorId,
      action: 'commitment_status_updated',
      details: `Updated commitment ${com.id} to ${status}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return com;
  },

  createMutualAttestation: (input: {
    communityId: string;
    relatedObjective: string;
    partyOneId: string;
    partyOneStatement: string;
    partyTwoId: string;
    evidenceLinks?: string[];
  }) => {
    const db = getDatabase();
    const nowIso = new Date().toISOString();
    const newAtt: MutualAttestation = {
      id: `att_${Date.now()}`,
      communityId: input.communityId,
      relatedObjective: input.relatedObjective.trim(),
      partyOneId: input.partyOneId,
      partyOneConfirmed: true,
      partyOneStatement: input.partyOneStatement.trim(),
      partyTwoId: input.partyTwoId,
      partyTwoConfirmed: false,
      partyTwoStatement: '',
      evidenceLinks: (input.evidenceLinks || []).map(l => l.trim()).filter(Boolean),
      status: 'pending',
      createdAt: nowIso
    };
    db.attestations.unshift(newAtt);
    if (input.partyTwoId && input.partyTwoId !== input.partyOneId) {
      db.notifications.unshift({
        id: `ntf_att_${Date.now()}`,
        userId: input.partyTwoId,
        communityId: input.communityId,
        title: 'Mutual Attestation Signature Requested',
        message: `Counter-sign attestation for "${newAtt.relatedObjective}".`,
        linkUrl: '/?tab=trust',
        type: 'review',
        read: false,
        channelAttempts: { inApp: true, discord: false, telegram: false },
        createdAt: nowIso
      });
    }
    db.auditLogs.unshift({
      id: `aud_att_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.partyOneId,
      action: 'mutual_attestation_created',
      details: `Initiated mutual attestation "${newAtt.relatedObjective}" with ${input.partyTwoId}`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return newAtt;
  },

  confirmMutualAttestation: (
    attestationId: string,
    actorId: string,
    statement?: string,
    action: 'agree' | 'dispute' = 'agree'
  ) => {
    const db = getDatabase();
    const att = db.attestations.find(a => a.id === attestationId);
    if (!att) return null;
    const nowIso = new Date().toISOString();
    if (actorId === att.partyTwoId) {
      att.partyTwoConfirmed = action === 'agree';
      if (statement && statement.trim()) att.partyTwoStatement = statement.trim();
    } else if (actorId === att.partyOneId) {
      att.partyOneConfirmed = action === 'agree';
      if (statement && statement.trim()) att.partyOneStatement = statement.trim();
    } else {
      // Community admin/owner co-sign
      att.partyTwoConfirmed = action === 'agree';
      if (statement && statement.trim()) att.resolutionNotes = statement.trim();
    }
    att.status = action === 'dispute' ? 'disputed' : att.partyOneConfirmed && att.partyTwoConfirmed ? 'agreed' : 'pending';
    db.auditLogs.unshift({
      id: `aud_attc_${Date.now()}`,
      communityId: att.communityId,
      actorId,
      action: 'mutual_attestation_signed',
      details: `Signed mutual attestation ${att.id} (${att.status})`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return att;
  },

  // --- Member Identity, Discovery, External Memberships & Entry Tickets ---
  findUserByExternalIdentity: (platform: 'discord' | 'telegram', externalUserId: string): User | null => {
    const db = getDatabase();
    const cleanId = normalizeExternalUserId(platform, externalUserId);
    if (!cleanId) return null;
    const ext = (db.externalAuthAccounts || []).find(
      a => a.provider === platform && a.providerUserId === cleanId
    );
    if (ext) {
      const matched = db.users.find(u => u.id === ext.userId);
      if (matched) return matched;
    }
    return (
      db.users.find(u =>
        platform === 'discord'
          ? normalizeExternalUserId('discord', u.identities?.discordId) === cleanId
          : normalizeExternalUserId('telegram', u.identities?.telegramId) === cleanId
      ) || null
    );
  },

  createMembershipEntryTicket: (input: {
    platform: 'telegram' | 'discord';
    externalUserId: string;
    externalChatId: string;
    communityId: string;
    userId?: string;
    ttlSeconds?: number;
  }): { rawToken: string; ticket: MembershipEntryTicket } => {
    const db = getDatabase();
    if (!db.membershipEntryTickets) db.membershipEntryTickets = [];
    const nowMs = Date.now();
    const ttlMs = Math.max(30, input.ttlSeconds ?? 300) * 1000;
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    // Prune stale tickets
    const staleCutoff = new Date(nowMs - 24 * 3600 * 1000).toISOString();
    db.membershipEntryTickets = db.membershipEntryTickets
      .filter(t => t.createdAt > staleCutoff)
      .slice(0, 240);

    const ticket: MembershipEntryTicket = {
      id: `tkt_${nowMs}_${crypto.randomBytes(4).toString('hex')}`,
      tokenHash,
      platform: input.platform,
      externalUserId: normalizeExternalUserId(input.platform, input.externalUserId),
      externalChatId: String(input.externalChatId).trim(),
      communityId: input.communityId,
      userId: input.userId,
      status: 'active',
      createdAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + ttlMs).toISOString()
    };

    db.membershipEntryTickets.unshift(ticket);
    saveDatabase(db);
    return { rawToken, ticket };
  },

  inspectMembershipEntryTicket: (rawToken: string): {
    valid: boolean;
    ticket?: MembershipEntryTicket;
    reason?: 'missing' | 'not_found' | 'already_used' | 'expired';
  } => {
    const cleanToken = String(rawToken || '').trim();
    if (!cleanToken) return { valid: false, reason: 'missing' };
    const db = getDatabase();
    const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
    const ticket = (db.membershipEntryTickets || []).find(t => t.tokenHash === tokenHash);
    if (!ticket) return { valid: false, reason: 'not_found' };
    if (ticket.usedAt || ticket.status !== 'active') {
      return { valid: false, ticket, reason: 'already_used' };
    }
    if (ticket.expiresAt <= new Date().toISOString()) {
      ticket.status = 'expired';
      saveDatabase(db);
      return { valid: false, ticket, reason: 'expired' };
    }
    return { valid: true, ticket };
  },

  consumeMembershipEntryTicket: async (
    rawToken: string,
    expectedExternalUserId: string,
    explicitEnv?: CloudflareEnv
  ): Promise<{
    consumed: boolean;
    ticket?: MembershipEntryTicket;
    reason: 'ok' | 'missing' | 'not_found' | 'already_used' | 'expired' | 'external_user_mismatch';
  }> => {
    const cleanToken = String(rawToken || '').trim();
    if (!cleanToken) return { consumed: false, reason: 'missing' };
    const db = getDatabase();
    const tokenHash = crypto.createHash('sha256').update(cleanToken).digest('hex');
    const ticket = (db.membershipEntryTickets || []).find(t => t.tokenHash === tokenHash);
    if (!ticket) return { consumed: false, reason: 'not_found' };
    if (ticket.usedAt || ticket.status !== 'active') {
      return { consumed: false, ticket, reason: 'already_used' };
    }
    const nowIso = new Date().toISOString();
    if (ticket.expiresAt <= nowIso) {
      ticket.status = 'expired';
      saveDatabase(db);
      return { consumed: false, ticket, reason: 'expired' };
    }
    const cleanExpected = normalizeExternalUserId(ticket.platform, expectedExternalUserId);
    const cleanTicketUid = normalizeExternalUserId(ticket.platform, ticket.externalUserId);
    if (!cleanExpected || cleanExpected !== cleanTicketUid) {
      return { consumed: false, ticket, reason: 'external_user_mismatch' };
    }

    if (isSupabaseConfigured(explicitEnv)) {
      const remote = await consumeMembershipEntryTicketInSupabase(tokenHash, cleanExpected, explicitEnv);
      if (remote && !remote.consumed) {
        return {
          consumed: false,
          ticket,
          reason: (remote.reason as any) || 'already_used'
        };
      }
    }

    ticket.status = 'used';
    ticket.usedAt = nowIso;
    saveDatabase(db);
    return { consumed: true, ticket, reason: 'ok' };
  },

  upsertVerifiedGroupMembership: (input: {
    userId: string;
    communityId: string;
    platform: 'discord' | 'telegram';
    externalChatId: string;
    externalUserId: string;
    status: MembershipStatus;
    verificationMethod: VerificationMethod;
    reason?: string;
  }): { membership?: CommunityMembership; externalMembership: ExternalMembership; denied?: boolean } => {
    const db = getDatabase();
    if (!db.memberships) db.memberships = [];
    if (!db.externalMemberships) db.externalMemberships = [];
    const nowIso = new Date().toISOString();
    const cleanExtUid = normalizeExternalUserId(input.platform, input.externalUserId);
    const cleanChatId = String(input.externalChatId).trim();

    let extMem = db.externalMemberships.find(
      em => em.platform === input.platform && em.externalChatId === cleanChatId && em.externalUserId === cleanExtUid
    );
    if (!extMem) {
      extMem = {
        id: `exm_${input.platform}_${cleanChatId}_${cleanExtUid}`,
        platform: input.platform,
        externalChatId: cleanChatId,
        externalUserId: cleanExtUid,
        communityId: input.communityId,
        userId: input.userId,
        status: input.status,
        verificationMethod: input.verificationMethod,
        lastVerifiedAt: nowIso
      };
      db.externalMemberships.push(extMem);
    } else {
      extMem.userId = input.userId;
      extMem.status = input.status;
      extMem.verificationMethod = input.verificationMethod;
      extMem.lastVerifiedAt = nowIso;
    }

    let mem = db.memberships.find(m => m.communityId === input.communityId && m.userId === input.userId);
    if (mem?.moderationStatus === 'suspended' || mem?.status === 'suspended' || mem?.status === 'removed') {
      saveDatabase(db);
      return { membership: mem, externalMembership: extMem, denied: true };
    }

    if (!mem) {
      mem = {
        id: `mem_${Date.now()}_${input.userId}`,
        userId: input.userId,
        communityId: input.communityId,
        role: 'member',
        status: input.status,
        verificationMethod: input.verificationMethod,
        platform: input.platform,
        externalUserId: cleanExtUid,
        externalChatId: cleanChatId,
        verifiedAt: input.status === 'verified' ? nowIso : undefined,
        lastVerifiedAt: nowIso,
        revokedAt: ['left', 'removed', 'suspended', 'verification_expired'].includes(input.status) ? nowIso : undefined,
        revocationReason: input.reason,
        joinedAt: nowIso,
        onboardingStatus: 'first_action_completed',
        moderationStatus: 'active'
      };
      db.memberships.push(mem);
    } else {
      mem.status = input.status;
      mem.verificationMethod = input.verificationMethod;
      mem.platform = input.platform;
      mem.externalUserId = cleanExtUid;
      mem.externalChatId = cleanChatId;
      mem.lastVerifiedAt = nowIso;
      if (input.status === 'verified') {
        mem.verifiedAt = mem.verifiedAt || nowIso;
        mem.revokedAt = undefined;
        mem.revocationReason = undefined;
      } else if (['left', 'removed', 'verification_expired', 'pending'].includes(input.status)) {
        if (input.status !== 'pending') mem.revokedAt = nowIso;
        if (input.reason) mem.revocationReason = input.reason;
      }
    }

    db.auditLogs.unshift({
      id: `aud_vmem_${Date.now()}`,
      communityId: input.communityId,
      actorId: input.userId,
      action: `membership_${input.status}`,
      details: `Membership status=${input.status} via ${input.verificationMethod} (${input.platform}:${cleanChatId})`,
      timestamp: nowIso
    });
    saveDatabase(db);
    return { membership: mem, externalMembership: extMem };
  },

  syncDiscordUserGuildMemberships: (
    userId: string,
    discordUserId: string,
    userGuilds: Array<{ id: string; name?: string; owner?: boolean; permissions?: string }>,
    options?: { mamBlockedCommunityIds?: Map<string, string> }
  ) => {
    const db = getDatabase();
    if (!db.memberships) db.memberships = [];
    if (!db.externalMemberships) db.externalMemberships = [];
    const nowIso = new Date().toISOString();
    const cleanDcId = normalizeExternalUserId('discord', discordUserId);
    const guildMap = new Map<string, { id: string; name?: string }>();
    const manageableGuilds: Array<{ id: string; name: string; isOwner: boolean }> = [];
    for (const g of userGuilds) {
      if (g?.id) {
        const gid = String(g.id).trim();
        const gName = String(g.name || `Discord Server (${gid})`);
        guildMap.set(gid, { id: gid, name: gName });
        let canManage = Boolean(g.owner);
        if (!canManage && g.permissions) {
          try {
            const perms = BigInt(g.permissions);
            // ADMINISTRATOR (0x8) or MANAGE_GUILD (0x20)
            canManage = (perms & BigInt(0x28)) !== BigInt(0);
          } catch {
            // ignore malformed permissions string
          }
        }
        if (canManage) {
          manageableGuilds.push({ id: gid, name: gName, isOwner: Boolean(g.owner) });
        }
      }
    }

    const eligibleCommunities: Community[] = [];
    const blockedOrRevoked: Array<{ community: Community; status: MembershipStatus; reason: string }> = [];
    const unintegratedGuilds: Array<{
      guildId: string;
      guildName: string;
      reason: 'not_linked' | 'bot_not_installed' | 'integration_inactive';
    }> = [];

    // 1. Inspect every active integrated Discord community vs user's real Discord guild list
    const linkedGuildIds = new Set<string>();
    for (const comm of db.communities) {
      const guildCandidates = new Set<string>();
      if (comm.discordConfig?.serverId) guildCandidates.add(String(comm.discordConfig.serverId).trim());
      for (const s of comm.connectedDiscordServers || []) {
        if (s.serverId) guildCandidates.add(String(s.serverId).trim());
      }
      for (const cc of db.communityConnections || []) {
        if (cc.communityId === comm.id && cc.platform === 'discord' && cc.externalChatId) {
          guildCandidates.add(String(cc.externalChatId).trim());
        }
      }

      if (guildCandidates.size === 0) continue;

      let matchedGuildId: string | null = null;
      let integrationActive = false;
      let botInstalled = false;

      for (const gid of guildCandidates) {
        linkedGuildIds.add(gid);
        if (guildMap.has(gid)) {
          matchedGuildId = gid;
          const cc = (db.communityConnections || []).find(
            c => c.communityId === comm.id && c.platform === 'discord' && c.externalChatId === gid
          );
          integrationActive = Boolean(
            comm.discordConfig?.connected &&
              (comm.discordConfig.serverId === gid || (comm.connectedDiscordServers || []).some(s => s.serverId === gid)) &&
              comm.discordConfig.status !== 'disconnected'
          );
          botInstalled = Boolean(
            cc ? cc.botInstalled && cc.connectionStatus !== 'bot_not_installed' : comm.discordConfig?.botPresence !== false
          );
          if (comm.discordConfig?.status === 'bot_not_installed') botInstalled = false;
          break;
        }
      }

      if (matchedGuildId) {
        if (!integrationActive || !botInstalled) {
          const gName = guildMap.get(matchedGuildId)?.name || comm.discordConfig?.serverName || comm.name;
          unintegratedGuilds.push({
            guildId: matchedGuildId,
            guildName: gName,
            reason: !botInstalled ? 'bot_not_installed' : 'integration_inactive'
          });
          continue;
        }

        const mamBlockedReason = options?.mamBlockedCommunityIds?.get(comm.id);
        if (mamBlockedReason) {
          blockedOrRevoked.push({
            community: comm,
            status: 'pending',
            reason: mamBlockedReason
          });
          continue;
        }

        // Verify membership & ensure suspended/removed users remain blocked
        const res = dbOperations.upsertVerifiedGroupMembership({
          userId,
          communityId: comm.id,
          platform: 'discord',
          externalChatId: matchedGuildId,
          externalUserId: cleanDcId,
          status: 'verified',
          verificationMethod: 'discord_oauth_guilds'
        });

        if (res.denied && res.membership) {
          blockedOrRevoked.push({
            community: comm,
            status: res.membership.status || 'suspended',
            reason: res.membership.revocationReason || 'Your membership in this community is suspended or removed.'
          });
        } else {
          eligibleCommunities.push(comm);
        }
      } else {
        // User is NOT in this community's Discord server anymore:
        // If they previously had a Discord-derived membership, revoke/mark 'left'
        const prevMem = db.memberships.find(
          m =>
            m.communityId === comm.id &&
            m.userId === userId &&
            (m.verificationMethod === 'discord_oauth_guilds' || m.verificationMethod === 'discord_guild_check')
        );
        if (prevMem && comm.ownerId !== userId && prevMem.status === 'verified') {
          prevMem.status = 'left';
          prevMem.revokedAt = nowIso;
          prevMem.revocationReason = 'No longer a member of the linked Discord server';
          prevMem.lastVerifiedAt = nowIso;
        }
        for (const gid of guildCandidates) {
          const prevExt = db.externalMemberships.find(
            em =>
              em.platform === 'discord' &&
              em.externalChatId === gid &&
              em.externalUserId === cleanDcId &&
              em.status === 'verified'
          );
          if (prevExt) {
            prevExt.status = 'left';
            prevExt.lastVerifiedAt = nowIso;
          }
        }
      }
    }

    // Also include communities the user owns or holds active non-Discord verified memberships in (e.g. invite/TG)
    for (const comm of db.communities) {
      if (eligibleCommunities.some(c => c.id === comm.id)) continue;
      if (blockedOrRevoked.some(b => b.community.id === comm.id)) continue;
      if (comm.ownerId === userId) {
        eligibleCommunities.push(comm);
        continue;
      }
      const mem = db.memberships.find(m => m.communityId === comm.id && m.userId === userId);
      if (mem && isMembershipActive(mem)) {
        eligibleCommunities.push(comm);
      }
    }

    // Record user's Discord guilds that have NO Community OS integration
    for (const [gid, gInfo] of guildMap.entries()) {
      if (!linkedGuildIds.has(gid)) {
        unintegratedGuilds.push({
          guildId: gid,
          guildName: gInfo.name || `Discord Server (${gid})`,
          reason: 'not_linked'
        });
      }
    }

    if (!db.botConversationStates) db.botConversationStates = [];
    const mgStateId = `botst_discord_${userId}___manageable_guilds__`;
    const existingMgIdx = db.botConversationStates.findIndex(s => s.id === mgStateId);
    const mgState: BotConversationState = {
      id: mgStateId,
      platform: 'discord',
      externalUserId: userId,
      chatId: '__manageable_guilds__',
      flow: 'manageable_guilds',
      step: 'synced',
      payload: {
        discordUserId: cleanDcId,
        guilds: manageableGuilds
      },
      createdAt: existingMgIdx >= 0 ? db.botConversationStates[existingMgIdx].createdAt : nowIso,
      updatedAt: nowIso,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    };
    if (existingMgIdx >= 0) {
      db.botConversationStates[existingMgIdx] = mgState;
    } else {
      db.botConversationStates.unshift(mgState);
    }

    saveDatabase(db);
    return {
      eligibleCommunities,
      blockedOrRevoked,
      unintegratedGuilds,
      manageableGuilds
    };
  },

  revokeExternalMembershipByChatUser: (
    platform: 'discord' | 'telegram',
    externalChatId: string,
    externalUserId: string,
    newStatus: 'left' | 'removed',
    reason?: string
  ): number => {
    const db = getDatabase();
    const nowIso = new Date().toISOString();
    const cleanChatId = String(externalChatId).trim();
    const cleanExtUid = normalizeExternalUserId(platform, externalUserId);
    if (!cleanChatId || !cleanExtUid) return 0;

    let updated = 0;
    const matchedUser = dbOperations.findUserByExternalIdentity(platform, cleanExtUid);

    for (const comm of db.communities) {
      const matchesTg =
        platform === 'telegram' &&
        (comm.telegramConfig?.groupId === cleanChatId ||
          (comm.connectedTelegramGroups || []).some(g => g.groupId === cleanChatId));
      const matchesDc =
        platform === 'discord' &&
        (comm.discordConfig?.serverId === cleanChatId ||
          (comm.connectedDiscordServers || []).some(s => s.serverId === cleanChatId));
      if (!matchesTg && !matchesDc) continue;

      if (!db.externalMemberships) db.externalMemberships = [];
      let extMem = db.externalMemberships.find(
        em => em.platform === platform && em.externalChatId === cleanChatId && em.externalUserId === cleanExtUid
      );
      if (!extMem) {
        db.externalMemberships.push({
          id: `exm_${platform}_${cleanChatId}_${cleanExtUid}`,
          platform,
          externalChatId: cleanChatId,
          externalUserId: cleanExtUid,
          communityId: comm.id,
          userId: matchedUser?.id,
          status: newStatus,
          verificationMethod: platform === 'telegram' ? 'telegram_group_check' : 'discord_guild_check',
          lastVerifiedAt: nowIso
        });
      } else {
        extMem.status = newStatus;
        extMem.lastVerifiedAt = nowIso;
      }

      if (matchedUser && comm.ownerId !== matchedUser.id) {
        const mem = db.memberships.find(m => m.communityId === comm.id && m.userId === matchedUser.id);
        if (mem) {
          mem.status = newStatus;
          mem.revokedAt = nowIso;
          mem.revocationReason =
            reason || (newStatus === 'removed' ? `Removed/kicked from ${platform} group` : `Left ${platform} group`);
          mem.lastVerifiedAt = nowIso;
          updated += 1;
        }
      }
    }

    if (updated > 0 || matchedUser) {
      saveDatabase(db);
    }
    return updated;
  },

  getMemberDiscoveryContext: (userId: string) => {
    const db = getDatabase();
    const user = db.users.find(u => u.id === userId) || null;
    const verifiedCommunities: Array<{
      community: Community;
      role: UserRole;
      status: MembershipStatus;
      verificationMethod: VerificationMethod;
      verifiedAt?: string;
      lastVerifiedAt?: string;
      platforms: ('discord' | 'telegram' | 'web')[];
    }> = [];
    const inactiveMemberships: Array<{
      communityId: string;
      communityName: string;
      status: MembershipStatus;
      verificationMethod?: VerificationMethod;
      revocationReason?: string;
      lastVerifiedAt?: string;
    }> = [];

    for (const comm of db.communities) {
      const mem = db.memberships.find(m => m.communityId === comm.id && m.userId === userId);
      const isOwner = comm.ownerId === userId;
      const platforms: ('discord' | 'telegram' | 'web')[] = [];
      if (comm.discordConfig?.connected) platforms.push('discord');
      if (comm.telegramConfig?.connected) platforms.push('telegram');
      if (platforms.length === 0) platforms.push('web');

      if (isOwner || (mem && isMembershipActive(mem))) {
        verifiedCommunities.push({
          community: comm,
          role: isOwner ? 'community_owner' : mem!.role,
          status: 'verified',
          verificationMethod: mem?.verificationMethod || (isOwner ? 'owner_created' : 'manual'),
          verifiedAt: mem?.verifiedAt || mem?.joinedAt || comm.createdAt,
          lastVerifiedAt: mem?.lastVerifiedAt || mem?.joinedAt || comm.createdAt,
          platforms
        });
      } else if (mem) {
        inactiveMemberships.push({
          communityId: comm.id,
          communityName: comm.name,
          status: mem.status || (mem.moderationStatus === 'suspended' ? 'suspended' : 'verification_expired'),
          verificationMethod: mem.verificationMethod,
          revocationReason: mem.revocationReason || mem.moderationNote,
          lastVerifiedAt: mem.lastVerifiedAt
        });
      }
    }

    return {
      user,
      verifiedCommunities,
      inactiveMemberships
    };
  },

  getPersonalGoalsForUser: (userId: string): PersonalGoal[] => {
    const db = getDatabase();
    return (db.personalGoals || [])
      .filter((g) => g.userId === userId)
      .sort((a, b) => Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt));
  },

  createPersonalGoal: (input: {
    userId: string;
    title: string;
    description?: string;
    targetDate?: string;
    steps?: string[];
    notes?: string;
    evidenceUrl?: string;
  }): PersonalGoal => {
    const db = getDatabase();
    if (!db.personalGoals) db.personalGoals = [];
    const nowIso = new Date().toISOString();
    const steps: PersonalGoalStep[] = (input.steps || [])
      .map((s) => String(s || '').trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((title, idx) => ({
        id: `stp_${Date.now()}_${idx}_${crypto.randomBytes(2).toString('hex')}`,
        title: title.slice(0, 140),
        done: false
      }));
    const goal: PersonalGoal = {
      id: `goal_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: input.userId,
      title: String(input.title || '').trim().slice(0, 140),
      description: input.description ? String(input.description).trim().slice(0, 600) : undefined,
      targetDate:
        input.targetDate && Number.isFinite(Date.parse(input.targetDate))
          ? new Date(input.targetDate).toISOString()
          : undefined,
      status: 'active',
      steps,
      progressPct: 0,
      notes: input.notes ? String(input.notes).trim().slice(0, 1000) : undefined,
      evidenceUrl: input.evidenceUrl ? String(input.evidenceUrl).trim().slice(0, 500) : undefined,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    db.personalGoals.unshift(goal);
    saveDatabase(db);
    return goal;
  },

  togglePersonalGoalStep: (
    userId: string,
    goalId: string,
    stepId: string,
    explicitDone?: boolean
  ): PersonalGoal | null => {
    const db = getDatabase();
    const goal = (db.personalGoals || []).find((g) => g.id === goalId && g.userId === userId);
    if (!goal) return null;
    const step = goal.steps.find((s) => s.id === stepId);
    if (!step) return null;
    const nowIso = new Date().toISOString();
    step.done = typeof explicitDone === 'boolean' ? explicitDone : !step.done;
    step.completedAt = step.done ? nowIso : undefined;
    const doneCount = goal.steps.filter((s) => s.done).length;
    goal.progressPct = goal.steps.length > 0 ? Math.round((doneCount / goal.steps.length) * 100) : goal.progressPct;
    if (goal.steps.length > 0 && doneCount === goal.steps.length) {
      goal.status = 'completed';
      goal.completedAt = nowIso;
    } else if (goal.status === 'completed') {
      goal.status = 'active';
      goal.completedAt = undefined;
    }
    goal.updatedAt = nowIso;
    saveDatabase(db);
    return goal;
  },

  updatePersonalGoal: (
    userId: string,
    goalId: string,
    patch: {
      title?: string;
      description?: string;
      targetDate?: string;
      status?: 'active' | 'completed' | 'archived';
      progressPct?: number;
      notes?: string;
      evidenceUrl?: string;
      addStepTitle?: string;
    }
  ): PersonalGoal | null => {
    const db = getDatabase();
    const goal = (db.personalGoals || []).find((g) => g.id === goalId && g.userId === userId);
    if (!goal) return null;
    const nowIso = new Date().toISOString();
    if (typeof patch.title === 'string' && patch.title.trim()) {
      goal.title = patch.title.trim().slice(0, 140);
    }
    if (typeof patch.description === 'string') {
      goal.description = patch.description.trim().slice(0, 600) || undefined;
    }
    if (typeof patch.notes === 'string') {
      goal.notes = patch.notes.trim().slice(0, 1000) || undefined;
    }
    if (typeof patch.evidenceUrl === 'string') {
      goal.evidenceUrl = patch.evidenceUrl.trim().slice(0, 500) || undefined;
    }
    if (typeof patch.targetDate === 'string') {
      goal.targetDate = patch.targetDate && Number.isFinite(Date.parse(patch.targetDate))
        ? new Date(patch.targetDate).toISOString()
        : undefined;
    }
    if (typeof patch.addStepTitle === 'string' && patch.addStepTitle.trim() && goal.steps.length < 25) {
      goal.steps.push({
        id: `stp_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        title: patch.addStepTitle.trim().slice(0, 140),
        done: false
      });
      const doneCount = goal.steps.filter((s) => s.done).length;
      goal.progressPct = Math.round((doneCount / goal.steps.length) * 100);
    }
    if (typeof patch.progressPct === 'number' && Number.isFinite(patch.progressPct)) {
      goal.progressPct = Math.max(0, Math.min(100, Math.round(patch.progressPct)));
    }
    if (patch.status && ['active', 'completed', 'archived'].includes(patch.status)) {
      goal.status = patch.status;
      if (patch.status === 'completed') {
        goal.progressPct = 100;
        goal.completedAt = goal.completedAt || nowIso;
      } else {
        goal.completedAt = undefined;
      }
    }
    goal.updatedAt = nowIso;
    saveDatabase(db);
    return goal;
  },

  deletePersonalGoal: (userId: string, goalId: string): boolean => {
    const db = getDatabase();
    if (!db.personalGoals) return false;
    const before = db.personalGoals.length;
    db.personalGoals = db.personalGoals.filter((g) => !(g.id === goalId && g.userId === userId));
    if (db.personalGoals.length === before) return false;
    saveDatabase(db);
    return true;
  },

  createPersonalPortfolioItem: (input: {
    userId: string;
    title: string;
    description?: string;
    roleDescription?: string;
    communityName?: string;
    category?: OutcomePortfolioItem['category'];
    evidenceUrl?: string;
    entryDate?: string;
    isPublic?: boolean;
  }): OutcomePortfolioItem => {
    const db = getDatabase();
    if (!db.portfolioItems) db.portfolioItems = [];
    const nowIso = new Date().toISOString();
    // Strict honesty rule: self-entered portfolio items are ALWAYS personal_entry, never verified.
    const item: OutcomePortfolioItem = {
      id: `pf_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: input.userId,
      outcomeRecordId: '',
      title: String(input.title || '').trim().slice(0, 140),
      roleDescription: String(input.roleDescription || '').trim().slice(0, 300),
      description: input.description ? String(input.description).trim().slice(0, 1000) : undefined,
      communityName: String(input.communityName || 'Personal Portfolio').trim().slice(0, 100),
      category: input.category || 'project',
      evidenceUrl: input.evidenceUrl ? String(input.evidenceUrl).trim().slice(0, 500) : undefined,
      entryDate:
        input.entryDate && Number.isFinite(Date.parse(input.entryDate))
          ? new Date(input.entryDate).toISOString()
          : nowIso,
      featured: false,
      isPublic: input.isPublic !== false,
      verificationStatus: 'personal_entry',
      createdAt: nowIso
    };
    db.portfolioItems.unshift(item);
    saveDatabase(db);
    return item;
  },

  updatePersonalPortfolioItem: (
    userId: string,
    itemId: string,
    patch: {
      title?: string;
      description?: string;
      roleDescription?: string;
      evidenceUrl?: string;
      isPublic?: boolean;
      featured?: boolean;
    }
  ): OutcomePortfolioItem | null => {
    const db = getDatabase();
    const item = (db.portfolioItems || []).find((p) => p.id === itemId && p.userId === userId);
    if (!item) return null;
    if (typeof patch.title === 'string' && patch.title.trim()) item.title = patch.title.trim().slice(0, 140);
    if (typeof patch.description === 'string') item.description = patch.description.trim().slice(0, 1000) || undefined;
    if (typeof patch.roleDescription === 'string') item.roleDescription = patch.roleDescription.trim().slice(0, 300);
    if (typeof patch.evidenceUrl === 'string') item.evidenceUrl = patch.evidenceUrl.trim().slice(0, 500) || undefined;
    if (typeof patch.isPublic === 'boolean') item.isPublic = patch.isPublic;
    if (typeof patch.featured === 'boolean') item.featured = patch.featured;
    // Never allow client edit to spoof verificationStatus to 'verified'
    saveDatabase(db);
    return item;
  },

  deletePersonalPortfolioItem: (userId: string, itemId: string): boolean => {
    const db = getDatabase();
    const item = (db.portfolioItems || []).find((p) => p.id === itemId && p.userId === userId);
    if (!item) return false;
    db.portfolioItems = db.portfolioItems.filter((p) => !(p.id === itemId && p.userId === userId));
    saveDatabase(db);
    return true;
  },

  // --- Saved Opportunities / Bookmarks (Zero-community capable) ---
  getSavedItemsForUser: (userId: string): SavedItem[] => {
    const db = getDatabase();
    return (db.savedItems || [])
      .filter((s) => s.userId === userId)
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  },

  saveItem: (input: {
    userId: string;
    itemType: SavedItem['itemType'];
    itemId: string;
    communityId?: string;
    title: string;
    url?: string;
    note?: string;
  }): SavedItem => {
    const db = getDatabase();
    if (!db.savedItems) db.savedItems = [];
    const existing = db.savedItems.find(
      (s) => s.userId === input.userId && s.itemType === input.itemType && s.itemId === input.itemId
    );
    if (existing) {
      existing.title = String(input.title || existing.title).trim().slice(0, 140);
      if (input.url !== undefined) existing.url = input.url ? String(input.url).trim().slice(0, 500) : undefined;
      if (input.note !== undefined) existing.note = input.note ? String(input.note).trim().slice(0, 400) : undefined;
      saveDatabase(db);
      return existing;
    }
    const item: SavedItem = {
      id: `sav_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      userId: input.userId,
      itemType: input.itemType,
      itemId: String(input.itemId).trim().slice(0, 120),
      communityId: input.communityId ? String(input.communityId).trim().slice(0, 120) : undefined,
      title: String(input.title || 'Saved item').trim().slice(0, 140),
      url: input.url ? String(input.url).trim().slice(0, 500) : undefined,
      note: input.note ? String(input.note).trim().slice(0, 400) : undefined,
      createdAt: new Date().toISOString()
    };
    db.savedItems.unshift(item);
    saveDatabase(db);
    return item;
  },

  removeSavedItem: (userId: string, savedIdOrItemId: string, itemType?: SavedItem['itemType']): boolean => {
    const db = getDatabase();
    if (!db.savedItems) return false;
    const before = db.savedItems.length;
    db.savedItems = db.savedItems.filter((s) => {
      if (s.userId !== userId) return true;
      if (s.id === savedIdOrItemId) return false;
      if (itemType && s.itemType === itemType && s.itemId === savedIdOrItemId) return false;
      return true;
    });
    if (db.savedItems.length === before) return false;
    saveDatabase(db);
    return true;
  },

  // --- Personal Commitments (Independent from communities, communityId = 'personal') ---
  createPersonalCommitment: (input: {
    userId: string;
    agreedWhat: string;
    expectingDeliveryId?: string;
    deadline?: string;
    relatedRequestId?: string;
  }): Commitment => {
    const db = getDatabase();
    if (!db.commitments) db.commitments = [];
    const nowIso = new Date().toISOString();
    const defaultDeadline = new Date(Date.now() + 7 * 86400000).toISOString();
    const c: Commitment = {
      id: `cmt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      communityId: 'personal',
      agreedWhat: String(input.agreedWhat || '').trim().slice(0, 300),
      committedById: input.userId,
      expectingDeliveryId: input.expectingDeliveryId ? String(input.expectingDeliveryId).trim() : input.userId,
      relatedRequestId: input.relatedRequestId ? String(input.relatedRequestId).trim() : undefined,
      deadline:
        input.deadline && Number.isFinite(Date.parse(input.deadline))
          ? new Date(input.deadline).toISOString()
          : defaultDeadline,
      status: 'active',
      history: [{ timestamp: nowIso, note: 'Personal commitment created', authorId: input.userId }],
      createdAt: nowIso
    };
    db.commitments.unshift(c);
    saveDatabase(db);
    return c;
  },

  addPassportSkillOffer: (userId: string, skillName: string, mode: 'can_help' | 'needs_help' = 'can_help'): User | null => {
    const db = getDatabase();
    const user = db.users.find((u) => u.id === userId);
    if (!user) return null;
    const clean = String(skillName || '').trim().slice(0, 80);
    if (!clean) return user;
    if (!user.passport) {
      user.passport = {
        displayName: user.name,
        biography: user.bio || '',
        skills: [],
        interests: [],
        languages: [],
        collaborationPreferences: '',
        portfolioLinks: [],
        isPublic: true,
        canHelpWith: [],
        needsHelpWith: []
      };
    }
    const key = mode === 'needs_help' ? 'needsHelpWith' : 'canHelpWith';
    const current = Array.isArray(user.passport[key]) ? user.passport[key]! : [];
    if (!current.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      user.passport[key] = [...current, clean].slice(0, 20);
      saveDatabase(db);
    }
    return user;
  },

  recordPolicyConsent: (
    userId: string,
    input: {
      privacyVersion: string;
      termsVersion: string;
      source?: PolicyConsent['source'];
    }
  ): PolicyConsent | null => {
    const db = getDatabase();
    const user = db.users.find((u) => u.id === userId);
    if (!user) return null;
    const consent: PolicyConsent = {
      privacyVersion: input.privacyVersion,
      termsVersion: input.termsVersion,
      acceptedAt: new Date().toISOString(),
      source: input.source || 'privacy_page'
    };
    user.policyConsent = consent;
    saveDatabase(db);
    return consent;
  },

  getSupportTicketsForUser: (userId: string, isPlatformAdmin = false): SupportTicket[] => {
    const db = getDatabase();
    const list = db.supportTickets || [];
    const filtered = isPlatformAdmin ? list : list.filter((t) => t.userId === userId);
    return [...filtered].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  },

  createSupportTicket: (input: {
    userId?: string;
    name?: string;
    email: string;
    category: SupportTicketCategory;
    subject: string;
    message: string;
    pageUrl?: string;
    emailDelivered: boolean;
    emailError?: string;
  }): SupportTicket => {
    const db = getDatabase();
    if (!db.supportTickets) db.supportTickets = [];
    const refSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const ticket: SupportTicket = {
      id: `sup_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      referenceCode: `SUP-${refSuffix}`,
      userId: input.userId,
      name: input.name ? String(input.name).trim().slice(0, 120) : undefined,
      email: String(input.email).trim().toLowerCase().slice(0, 180),
      category: input.category,
      subject: String(input.subject).trim().slice(0, 160),
      message: String(input.message).trim().slice(0, 4000),
      pageUrl: input.pageUrl ? String(input.pageUrl).trim().slice(0, 300) : undefined,
      status: 'open',
      emailDelivered: Boolean(input.emailDelivered),
      emailError: input.emailError ? String(input.emailError).slice(0, 200) : undefined,
      createdAt: new Date().toISOString()
    };
    db.supportTickets.unshift(ticket);
    if (db.supportTickets.length > 500) {
      db.supportTickets = db.supportTickets.slice(0, 500);
    }
    saveDatabase(db);
    return ticket;
  }
};



